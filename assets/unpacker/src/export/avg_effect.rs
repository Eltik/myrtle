//! AVG scene effects (`avg/effects/background|image/*.ab`) exported to the dynchar `[particles].json` format.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::particles::{
    EntranceCtx, ParticleData, ParticleSkips, RootScope, collect_dynchar_particles,
    export_particles,
};
use super::spine::{BgParticleHost, get_path_id};

/// The AVG canvas is 100 px per Unity unit.
pub const SKELETON_SCALE: f64 = 0.01;

pub const EFFECTS_ROOT: &str = "spine/avg/effects";

/// The dynchar class set plus `TrailRenderer` (96), `LineRenderer` (120) and `RectTransform` (224).
pub const CLASS_IDS: &[i32] = &[
    1, 4, 20, 21, 23, 28, 33, 43, 49, 74, 91, 95, 96, 114, 120, 198, 199, 224,
];

/// What to do with a prefab root whose `GameObject` ships `m_IsActive = 0`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum InactiveRoots {
    /// Export it: the game activates the effect prefab when the story plays it.
    #[default]
    Export,
    Skip,
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Options {
    pub inactive_roots: InactiveRoots,
}

#[derive(Debug, Clone)]
pub struct RootInfo {
    pub go: i64,
    pub name: String,
    pub active: bool,
    pub pos_px: [f64; 2],
    pub systems: usize,
    pub exported: usize,
    pub skipped_root: bool,
}

/// The `AVGEffectItem` fields, read off any `MonoBehaviour` that carries them.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct EffectItem {
    pub duration: Option<f64>,
    pub fade_type: Option<i64>,
}

pub struct Collected {
    pub particles: Vec<ParticleData>,
    pub roots: Vec<RootInfo>,
    /// Per-gate skip tally, cross-root drops excluded.
    pub skips: String,
    pub unmatched: Vec<String>,
    /// The prefab root `GameObject` of each of `particles`.
    pub owners: Vec<i64>,
    pub sub_emitters: Vec<SubEmitterNote>,
}

#[derive(Debug, Clone, Default)]
pub struct Summary {
    pub files: usize,
    pub systems: usize,
    pub roots: Vec<RootInfo>,
    pub skips: String,
    pub unmatched: Vec<String>,
    pub unturned: Vec<String>,
    pub effect_item: Option<EffectItem>,
    pub camera_ortho_size: Option<f64>,
    pub type_trees: bool,
    /// Written even when the prefab has no particle system.
    pub post: Option<Value>,
    pub anim: super::avg_mesh::AnimSummary,
    pub sub_emitters: Vec<SubEmitterNote>,
    pub unhonoured: Unhonoured,
    pub orders: Vec<i64>,
}

/// External texture and material references no loaded bundle answers, with the bundle CAB each points into.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExternalMisses {
    pub textures: usize,
    pub materials: usize,
    pub cabs: std::collections::BTreeMap<String, usize>,
}

impl ExternalMisses {
    pub fn texture(&mut self, cab: &str) {
        self.textures += 1;
        *self.cabs.entry(cab.to_string()).or_default() += 1;
    }

    pub fn material(&mut self, cab: &str) {
        self.materials += 1;
        *self.cabs.entry(cab.to_string()).or_default() += 1;
    }

    pub fn add(&mut self, o: &Self) {
        self.textures += o.textures;
        self.materials += o.materials;
        for (k, n) in &o.cabs {
            *self.cabs.entry(k.clone()).or_default() += n;
        }
    }

    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.textures == 0 && self.materials == 0
    }
}

impl std::fmt::Display for ExternalMisses {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "textures {}, materials {}",
            self.textures, self.materials
        )?;
        if !self.cabs.is_empty() {
            let cabs: Vec<String> = self.cabs.iter().map(|(k, n)| format!("{k} x{n}")).collect();
            write!(f, " (in {})", cabs.join(", "))?;
        }
        Ok(())
    }
}

/// The nearest ancestor's `refs/fx` bundles, skipped when inside `input`, whose walk loads them already.
#[must_use]
pub fn shared_fx_files(input: &Path) -> Vec<PathBuf> {
    let start = input.canonicalize().unwrap_or_else(|_| input.to_path_buf());
    let Some(refs) = start
        .ancestors()
        .map(|a| a.join("refs").join("fx"))
        .find(|r| r.is_dir())
    else {
        return Vec::new();
    };
    if start.is_dir() && refs.starts_with(&start) {
        return Vec::new();
    }
    let mut files: Vec<PathBuf> = walkdir::WalkDir::new(&refs)
        .into_iter()
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .map(walkdir::DirEntry::into_path)
        .filter(|p| super::fx_textures::is_fx_bundle(p))
        .collect();
    files.sort();
    files
}

/// On the story path an additive material's `_MainTex` skips the opacity gate: an additive draw adds its black field as nothing.
#[must_use]
pub fn external_main_ungated(story: bool, mat: &Value) -> bool {
    story && super::spine::is_additive(mat)
}

#[must_use]
pub fn effect_rel_dir(bundle_path: &Path) -> Option<PathBuf> {
    let name = bundle_path.file_name()?.to_str()?;
    let stem = name.strip_suffix(".ab").unwrap_or(name);
    let parts: Vec<String> = bundle_path
        .parent()?
        .components()
        .filter_map(|c| c.as_os_str().to_str().map(str::to_ascii_lowercase))
        .collect();
    let n = parts.len();
    if n < 3 || parts[n - 3] != "avg" || parts[n - 2] != "effects" {
        return None;
    }
    let kind = parts[n - 1].as_str();
    matches!(kind, "background" | "image").then(|| Path::new(EFFECTS_ROOT).join(kind).join(stem))
}

/// `avg/fx/battle.ab` holds every `[effect]` prefab in one bundle, so each root gets its own directory.
#[must_use]
pub fn fx_kind_dir(bundle_path: &Path) -> Option<PathBuf> {
    let parts: Vec<String> = bundle_path
        .parent()?
        .components()
        .filter_map(|c| c.as_os_str().to_str().map(str::to_ascii_lowercase))
        .collect();
    let n = parts.len();
    (n >= 2 && parts[n - 2] == "avg" && parts[n - 1] == "fx")
        .then(|| Path::new(EFFECTS_ROOT).join("fx"))
}

/// `RectTransform` (224) is a Transform subclass with the same fields, and the scene-graph host maps class 4 only.
pub fn normalize_transforms(objects: &mut HashMap<i64, (i32, Value)>) {
    for (cid, _) in objects.values_mut() {
        if *cid == 224 {
            *cid = 4;
        }
    }
}

#[must_use]
pub fn prefab_roots(objects: &HashMap<i64, (i32, Value)>) -> Vec<i64> {
    let mut roots: Vec<i64> = objects
        .values()
        .filter(|(cid, _)| *cid == 4)
        .filter(|(_, tf)| {
            tf.get("m_Father")
                .and_then(get_path_id)
                .filter(|&f| f != 0 && objects.contains_key(&f))
                .is_none()
        })
        .filter_map(|(_, tf)| tf.get("m_GameObject").and_then(get_path_id))
        .filter(|go| matches!(objects.get(go), Some((1, _))))
        .collect();
    roots.sort_unstable();
    roots.dedup();
    roots
}

/// The reader yields `m_IsActive` as a bool, an int on older trees.
#[must_use]
pub fn go_active(objects: &HashMap<i64, (i32, Value)>, go: i64) -> bool {
    let Some((1, v)) = objects.get(&go) else {
        return true;
    };
    match v.get("m_IsActive") {
        Some(Value::Bool(b)) => *b,
        Some(n) => n.as_i64().is_none_or(|n| n != 0),
        None => true,
    }
}

fn go_name(objects: &HashMap<i64, (i32, Value)>, go: i64) -> String {
    objects
        .get(&go)
        .and_then(|(_, v)| v.get("m_Name"))
        .and_then(Value::as_str)
        .unwrap_or("?")
        .to_string()
}

#[must_use]
pub fn find_effect_item(objects: &HashMap<i64, (i32, Value)>) -> Option<EffectItem> {
    effect_item_where(objects, |_| true)
}

#[must_use]
pub fn effect_item_of_root(objects: &HashMap<i64, (i32, Value)>, root: i64) -> Option<EffectItem> {
    let go_tf = go_to_transform(objects);
    effect_item_where(objects, |v| {
        v.get("m_GameObject")
            .and_then(get_path_id)
            .is_some_and(|go| root_of(objects, &go_tf, go) == root)
    })
}

fn effect_item_where(
    objects: &HashMap<i64, (i32, Value)>,
    keep: impl Fn(&Value) -> bool,
) -> Option<EffectItem> {
    let mut mbs: Vec<(&i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, v))| {
            *cid == 114
                && (v.get("_effectDuration").is_some() || v.get("_fadeType").is_some())
                && keep(v)
        })
        .map(|(pid, (_, v))| (pid, v))
        .collect();
    mbs.sort_unstable_by_key(|(pid, _)| **pid);
    mbs.first().map(|(_, v)| EffectItem {
        duration: v.get("_effectDuration").and_then(Value::as_f64),
        fade_type: v.get("_fadeType").and_then(Value::as_i64),
    })
}

/// A `MonoBehaviour` deserialized past its base fields means the bundle has type trees.
#[must_use]
pub fn has_script_fields(objects: &HashMap<i64, (i32, Value)>) -> bool {
    objects.values().any(|(cid, v)| {
        *cid == 114
            && v.as_object()
                .is_some_and(|m| m.keys().any(|k| !k.starts_with("m_")))
    })
}

#[must_use]
pub fn camera_ortho_size(objects: &HashMap<i64, (i32, Value)>) -> Option<f64> {
    let mut cams: Vec<(&i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 20)
        .map(|(pid, (_, v))| (pid, v))
        .collect();
    cams.sort_unstable_by_key(|(pid, _)| **pid);
    cams.into_iter().find_map(|(_, v)| {
        let ortho = match v.get("orthographic") {
            Some(Value::Bool(b)) => *b,
            Some(n) => n.as_i64().unwrap_or(0) != 0,
            None => false,
        };
        ortho
            .then(|| v.get("orthographic size").and_then(Value::as_f64))
            .flatten()
    })
}

fn root_of(objects: &HashMap<i64, (i32, Value)>, go_to_tf: &HashMap<i64, i64>, go: i64) -> i64 {
    let mut cur = go;
    for _ in 0..256 {
        let father_go = go_to_tf
            .get(&cur)
            .and_then(|tf| objects.get(tf))
            .and_then(|(_, tf)| tf.get("m_Father"))
            .and_then(get_path_id)
            .filter(|&f| f != 0)
            .and_then(|f| objects.get(&f))
            .and_then(|(_, ftf)| ftf.get("m_GameObject"))
            .and_then(get_path_id);
        match father_go {
            Some(g) => cur = g,
            None => break,
        }
    }
    cur
}

const RENDERER_CLASSES: [i32; 6] = [23, 96, 120, 137, 199, 212];

/// Ascending distinct sorting orders of every renderer under `root`, or of the whole file: the client ranks an effect's renderers among these, switched-off ones included.
#[must_use]
pub fn renderer_orders(objects: &HashMap<i64, (i32, Value)>, root: Option<i64>) -> Vec<i64> {
    let go_tf = go_to_transform(objects);
    let under = |r: &Value| {
        root.is_none_or(|want| {
            r.get("m_GameObject")
                .and_then(get_path_id)
                .is_some_and(|go| root_of(objects, &go_tf, go) == want)
        })
    };
    let mut orders: Vec<i64> = objects
        .values()
        .filter(|(cid, r)| RENDERER_CLASSES.contains(cid) && under(r))
        .filter_map(|(_, r)| r.get("m_SortingOrder").and_then(Value::as_i64))
        .collect();
    orders.sort_unstable();
    orders.dedup();
    orders
}

pub const BLEND_FACTORS_NEED: &str = "blendFactors";
/// A `Disturb GrabPass` system the stage draws: the runtime lists it. One it cannot draw carries `grabPassHeld`, which no runtime lists.
pub const GRAB_PASS_NEED: &str = "grabPass";

/// Rank of a file's own objects by first mention in its bundle object's preload table: the order their instance ids ascend in.
#[must_use]
pub fn mention_ranks(bundle_object: &Value) -> HashMap<i64, usize> {
    let mut ranks = HashMap::new();
    let own = bundle_object
        .get("m_PreloadTable")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|p| p.get("m_FileID").and_then(Value::as_i64) == Some(0))
        .filter_map(get_path_id);
    for pid in own {
        let next = ranks.len();
        ranks.entry(pid).or_insert(next);
    }
    ranks
}

#[must_use]
pub fn object_ref(cab: &str, path_id: i64) -> String {
    format!("{cab}:{path_id}")
}

/// What `draw_keys` reads, put on an object as it is read from its file: a renderer's or a system's rank, a material's own name and its shader's.
pub fn stash_draw_keys(
    val: &mut Value,
    obj: &crate::unity::serialized_file::ObjectInfo,
    cab: &str,
    ranks: &HashMap<i64, usize>,
    cab_of: &dyn Fn(i64) -> String,
) {
    if matches!(obj.class_id, 23 | 96 | 120 | 198 | 199)
        && let Some(rank) = ranks.get(&obj.path_id)
    {
        val["_entry"] = json!(rank);
    }
    if obj.class_id != 21 {
        return;
    }
    val["_ref"] = object_ref(cab, obj.path_id).into();
    let shader = val.get("m_Shader");
    let file = shader
        .and_then(|s| s.get("m_FileID"))
        .and_then(Value::as_i64);
    if let Some((fid, pid)) = file.zip(shader.and_then(get_path_id)) {
        let named = if fid == 0 {
            cab.to_string()
        } else {
            cab_of(fid)
        };
        val["_shaderRef"] = object_ref(&named, pid).into();
    }
}

/// A member's rank among its file's objects (its renderer's; a system's own goes beside it), and the material and shader the draw order compares before it.
pub fn draw_keys(member: &mut Value, renderer: &Value, mat: Option<&Value>) {
    let keys = [
        ("entry", "_entry", Some(renderer)),
        ("materialKey", "_ref", mat),
        ("shaderKey", "_shaderRef", mat),
    ];
    for (key, from, src) in keys {
        if let Some(v) = src.and_then(|s| s.get(from)) {
            member[key] = v.clone();
        }
    }
}

/// The queue and the colour blend a system's head material draws with, where its shader is staged: the pass's own factors name the blend, and a pair the runtime has no mode for is a need.
pub fn draw_state(sys: &mut Value, queue: Option<i64>, blend: Option<[i64; 2]>) {
    if let Some(q) = queue {
        sys["renderQueue"] = json!(q);
    }
    if let Some(b) = blend {
        sys["blendOps"] = json!(b);
        match b {
            [5, 1] => sys["blend"] = json!("additive"),
            [5, 10] => sys["blend"] = json!("normal"),
            super::avg_mesh::GRAB_BLEND if sys.get("grab").is_some() => {}
            _ => need(sys, BLEND_FACTORS_NEED),
        }
    }
}

/// A pass the stage cannot draw by order alone.
pub const PASS_STATE_NEED: &str = "passState";

/// Whether an exported `pass` needs more than the draw order gives: a blend op other than Add on either channel; a depth test other than Disabled, LEqual or Always, which an empty depth buffer passes alike; or a depth write under an active test while another member draws after it.
#[must_use]
pub fn pass_needs_depth(pass: &Value, drawn_after: bool) -> bool {
    let at = |k: &str| pass[k].as_i64().unwrap_or(0);
    let tests = !matches!(at("zTest"), 0 | 8);
    at("opRGB") != 0
        || at("opA") != 0
        || !matches!(at("zTest"), 0 | 4 | 8)
        || (at("zWrite") != 0 && tests && drawn_after)
}

struct PassMember<'a> {
    drawn: bool,
    rank: (i64, i64),
    entry: Option<i64>,
    json: &'a Value,
}

impl<'a> PassMember<'a> {
    fn of(json: &'a Value, queue: &str, drawn: bool) -> Self {
        PassMember {
            drawn,
            rank: (
                json[queue].as_i64().unwrap_or(3000),
                json["sort"].as_i64().unwrap_or(0),
            ),
            entry: json["entry"].as_i64(),
            json,
        }
    }

    /// `other` draws at or after this member: a later queue or sort, or the same with no entry rank to say otherwise.
    fn precedes(&self, other: &Self) -> bool {
        other.rank > self.rank
            || (other.rank == self.rank
                && !matches!((self.entry, other.entry), (Some(a), Some(b)) if b < a))
    }
}

/// Holds as `passState` each stage system (its head or trail pass) and mesh whose pass `pass_needs_depth` says the order cannot draw, a mesh by its `held` name when it has none.
pub fn settle_pass_state(meta: &mut Value) {
    let (flagged, systems) = {
        let systems = meta["systems"].as_array().map_or(&[][..], Vec::as_slice);
        let meshes = meta["anim"]["meshes"]
            .as_array()
            .map_or(&[][..], Vec::as_slice);
        let members: Vec<PassMember> = systems
            .iter()
            .map(|s| PassMember::of(s, "renderQueue", s["renderMode"] != "none"))
            .chain(meshes.iter().map(|m| {
                let drawn = m["enabled"].as_bool() != Some(false) && m["held"].is_null();
                PassMember::of(m, "queue", drawn)
            }))
            .collect();
        let flagged: Vec<usize> = (0..members.len())
            .filter(|&i| {
                let after = members
                    .iter()
                    .enumerate()
                    .any(|(j, o)| j != i && o.drawn && members[i].precedes(o));
                [&members[i].json["pass"], &members[i].json["trail"]["pass"]]
                    .into_iter()
                    .any(|p| p.is_object() && pass_needs_depth(p, after))
            })
            .collect();
        (flagged, systems.len())
    };
    for i in flagged {
        if i < systems {
            need(&mut meta["systems"][i], PASS_STATE_NEED);
        } else if let Some(m) = meta["anim"]["meshes"].get_mut(i - systems)
            && m["held"].is_null()
        {
            m["held"] = json!(PASS_STATE_NEED);
        }
    }
}

fn go_to_transform(objects: &HashMap<i64, (i32, Value)>) -> HashMap<i64, i64> {
    objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 4)
        .filter_map(|(pid, (_, v))| {
            v.get("m_GameObject")
                .and_then(get_path_id)
                .map(|g| (g, *pid))
        })
        .collect()
}

/// The effect root script's `_subFXDelayConfigs`: in a battle its coroutine switches each listed `GameObject` off as the effect is enabled and back on `delayTime` seconds later. The coroutine is hosted on the battle controller, a singleton nothing creates outside a battle scene; a story plays in its own scene, loaded alone, where the script's `OnEnable` raises on the missing host before the first coroutine starts and every object stays on. The export therefore applies none of these delays.
#[must_use]
pub fn sub_fx_delays(objects: &HashMap<i64, (i32, Value)>) -> Vec<(i64, f64)> {
    let mut out: Vec<(i64, f64)> = objects
        .values()
        .filter(|(cid, _)| *cid == 114)
        .filter_map(|(_, v)| v.get("_subFXDelayConfigs").and_then(Value::as_array))
        .flatten()
        .filter_map(|c| {
            let sec = c.get("delayTime").and_then(Value::as_f64)?;
            let go = c
                .get("transform")
                .and_then(get_path_id)
                .and_then(|t| objects.get(&t))
                .filter(|(cid, _)| matches!(*cid, 4 | 224))
                .and_then(|(_, tf)| tf.get("m_GameObject"))
                .and_then(get_path_id)?;
            (sec > 0.0).then_some((go, sec))
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    out
}

/// The client's default frame rate. `Invoke` fires on the first frame whose time has reached the call time, so a delay activator's wait is a whole number of frames.
pub const STORY_FRAME_HZ: f64 = 60.0;

/// A delay as `Invoke` plays it. The call time counts from the fixed clock, which stands up to two frames behind the frame clock, so the wait is the delay rounded up to a frame or one or two frames less. One less is the case no other outnumbers; a delay still waits a frame.
#[must_use]
pub fn on_frame(sec: f64, hz: f64) -> f64 {
    let frames = (sec * hz - 1e-6).ceil().max(0.0);
    (frames - 1.0).max(frames.min(1.0)) / hz
}

/// What a system's activator delay stands past its frame: the runtime sums its clock a frame at a time, and a sum that reaches the delay on the frame itself would wake the system a frame early with nothing to step.
pub const FRAME_CLEAR: f64 = 1e-9;

/// Seconds each `GameObject` stays switched off after its prefab wakes: a `_delayTime` activator turns its own object off as it is enabled and on again that much later, on a frame. Everything under the object waits with it: systems, clips, meshes and trails.
#[must_use]
pub fn activation_delays(objects: &HashMap<i64, (i32, Value)>) -> HashMap<i64, f64> {
    let mut out: HashMap<i64, f64> = HashMap::new();
    let own = objects
        .values()
        .filter(|(cid, v)| *cid == 114 && switched_on(v) != Some(false))
        .filter_map(|(_, v)| {
            let sec = v.get("_delayTime").and_then(Value::as_f64)?;
            Some((v.get("m_GameObject").and_then(get_path_id)?, sec))
        });
    for (go, sec) in own {
        if sec > 0.0 {
            let e = out.entry(go).or_insert(0.0);
            *e = e.max(on_frame(sec, STORY_FRAME_HZ));
        }
    }
    out
}

/// The client's activator acts in `OnEnable` alone, which Unity never sends to a disabled behaviour. `None` for an `m_Enabled` in neither form the reader writes (a bool, or an integer 0 or 1).
fn switched_on(v: &Value) -> Option<bool> {
    match v.get("m_Enabled") {
        None => Some(true),
        Some(Value::Bool(on)) => Some(*on),
        Some(e) => match e.as_i64() {
            Some(0) => Some(false),
            Some(1) => Some(true),
            _ => None,
        },
    }
}

/// Path ids of the `FxUVTweenerAdvance` and `FxUVTweener` scripts, which move texture offsets of their renderer's first material every frame.
const UV_SCROLL_SCRIPTS: [i64; 2] = [1_369_540_917_083_035_942, 568_963_171_123_803_239];

/// The need a story system takes when a behaviour on its `GameObject` moves a texture offset the reader does not advance.
pub const UV_SCROLL_NEED: &str = "uvScrollScript";

/// The need of a story system whose scroll behaviour the reader advances, with the system's `uvScroll` block.
pub const UV_SCROLL_PORT_NEED: &str = "uvScroll";

/// Whether a behaviour on this `GameObject` moves a texture offset of `material` (the renderer's first): see `uv_scroll_moves`.
#[must_use]
pub fn uv_scroll_held(
    objects: &HashMap<i64, (i32, Value)>,
    go: i64,
    material: Option<&Value>,
) -> bool {
    uv_scroll(objects, go, material) != UvScroll::Still
}

/// What the story exporter makes of the scroll behaviours on a system's `GameObject`.
#[derive(Debug, PartialEq)]
pub enum UvScroll {
    Still,
    Held,
    Port(Value),
}

/// One switched-on `FxUVTweener` or `FxUVTweenerAdvance` whose only motion is the bound `_DisturTex` offset of its renderer's own copy of the material, on an object that wakes with its prefab (active, no `_delayTime` activator on it or above it but one of exactly 0 s, which wakes it in the same frame's delayed calls, before its first `Update`), is ported; any other mover is held.
#[must_use]
pub fn uv_scroll(
    objects: &HashMap<i64, (i32, Value)>,
    go: i64,
    material: Option<&Value>,
) -> UvScroll {
    let movers: Vec<&Value> = objects
        .values()
        .filter(|(cid, v)| {
            *cid == 114
                && v.get("m_GameObject").and_then(get_path_id) == Some(go)
                && uv_scroll_moves(v, material)
        })
        .map(|(_, v)| v)
        .collect();
    let [one] = movers.as_slice() else {
        return if movers.is_empty() {
            UvScroll::Still
        } else {
            UvScroll::Held
        };
    };
    let mut chain = vec![go];
    chain.extend(ancestors_of(objects, &go_to_transform(objects), go));
    let woken_late = chain.iter().any(|&g| {
        !go_active(objects, g)
            || objects.values().any(|(cid, v)| {
                *cid == 114
                    && v.get("m_GameObject").and_then(get_path_id) == Some(g)
                    && v.get("_delayTime").is_some_and(|d| d.as_f64() != Some(0.0))
                    && switched_on(v) != Some(false)
            })
    });
    match uv_scroll_block(one, material_alone(objects, material)) {
        Some(block) if !woken_late => UvScroll::Port(block),
        _ => UvScroll::Held,
    }
}

/// Whether exactly one renderer of the prefab draws `material`: the scene's managed copy then has one writer.
#[must_use]
pub fn material_alone(objects: &HashMap<i64, (i32, Value)>, material: Option<&Value>) -> bool {
    let Some(m) = material else {
        return false;
    };
    let pids: Vec<i64> = objects
        .iter()
        .filter(|(_, (cid, v))| *cid == 21 && v == m)
        .map(|(pid, _)| *pid)
        .collect();
    objects
        .values()
        .filter(|(cid, v)| {
            matches!(*cid, 23 | 96 | 120 | 199)
                && v.get("m_Materials")
                    .and_then(Value::as_array)
                    .is_some_and(|list| {
                        list.iter()
                            .filter_map(get_path_id)
                            .any(|p| pids.contains(&p))
                    })
        })
        .count()
        == 1
}

/// `{ speed, fract, keep, stopAfter }` for a scroll behaviour of the two known scripts that moves only the bound `_DisturTex`; `None` for anything else. A shared managed material (`shared`) is the scene's one copy, which keeps its offset from showing to showing: read only with `keepInitOffset` and a material one renderer draws (`alone`).
fn uv_scroll_block(v: &Value, alone: bool) -> Option<Value> {
    let script = v.get("m_Script").and_then(get_path_id)?;
    let advance = script == UV_SCROLL_SCRIPTS[0];
    if (!advance && script != UV_SCROLL_SCRIPTS[1]) || switched_on(v) != Some(true) {
        return None;
    }
    let flag = |k: &str| match v.get(k)? {
        Value::Bool(b) => Some(*b),
        n => match n.as_i64()? {
            0 => Some(false),
            1 => Some(true),
            _ => None,
        },
    };
    let number = |k: &str| v.get(k).and_then(Value::as_f64).filter(|x| x.is_finite());
    let main_still = number("xspeed") == Some(0.0) && number("yspeed") == Some(0.0);
    let no_extra = v
        .get("extraMapSettings")
        .is_none_or(|x| x.as_array().is_some_and(Vec::is_empty));
    let shared = flag("useSharedMaterial")?;
    if (shared && !(alone && flag("keepInitOffset")?))
        || !flag("useSecondMap")?
        || !main_still
        || !no_extra
    {
        return None;
    }
    if v.get("secondMapName").and_then(Value::as_str) != Some("_DisturTex") {
        return None;
    }
    let speed = [number("secondXSpeed")?, number("secondYSpeed")?];
    let keep = flag("keepInitOffset")?;
    let (fract, stop_after) = if advance {
        let repeat = flag("tweenRepeat")?;
        let stop = if repeat {
            Value::Null
        } else {
            json!(number("tweenAnmTime")?)
        };
        (repeat, stop)
    } else {
        (flag("protectSecondUV")?, Value::Null)
    };
    let mut block =
        json!({ "speed": speed, "fract": fract, "keep": keep, "stopAfter": stop_after });
    if shared {
        block["shared"] = json!(true);
    }
    Some(block)
}

/// Gives a ported scroll back to `uvScrollScript` when its system does not draw through the `Disturb Origin` or `Disturb Anchor` port with a disturb texture, or sits on a chain a clip switches.
pub fn settle_uv_scroll(meta: &mut Value) {
    let switched = switched_systems(meta);
    for (i, s) in meta["systems"]
        .as_array_mut()
        .into_iter()
        .flatten()
        .enumerate()
    {
        if s.get("uvScroll").is_none() {
            continue;
        }
        let drawn = (s["ram"]["kind"] == "origin" || s["ram"]["kind"] == "anchor")
            && s["ram"]["disturbTex"].is_u64()
            && !switched.contains(&i);
        if drawn {
            continue;
        }
        if let Some(o) = s.as_object_mut() {
            o.remove("uvScroll");
        }
        if let Some(list) = s["storyNeeds"].as_array_mut() {
            list.retain(|n| n.as_str() != Some(UV_SCROLL_PORT_NEED));
        }
        need(s, UV_SCROLL_NEED);
    }
}

/// A switched-on scroll behaviour that moves the main offset of a bound `_MainTex`, or a bound named map's `_ST`, or carries extra maps or a shared managed material; an unknown script carrying the scroll fields, and a field or switch in a form the exporter does not read, count as moving.
#[must_use]
pub fn uv_scroll_moves(v: &Value, material: Option<&Value>) -> bool {
    let known = v
        .get("m_Script")
        .and_then(get_path_id)
        .is_some_and(|s| UV_SCROLL_SCRIPTS.contains(&s));
    if !known && v.get("secondMapName").is_none() {
        return false;
    }
    match switched_on(v) {
        Some(false) => return false,
        Some(true) if known => {}
        _ => return true,
    }
    let switch = |k: &str| match v.get(k) {
        None => Some(false),
        Some(Value::Bool(on)) => Some(*on),
        Some(n) => match n.as_i64() {
            Some(0) => Some(false),
            Some(1) => Some(true),
            _ => None,
        },
    };
    let speed = |k: &str| v.get(k).map_or(Some(0.0), Value::as_f64);
    let moving = |a: &str, b: &str| match (speed(a), speed(b)) {
        (Some(x), Some(y)) => x != 0.0 || y != 0.0,
        _ => true,
    };
    let bound = |name: &str| {
        material
            .and_then(|m| m.pointer("/m_SavedProperties/m_TexEnvs"))
            .and_then(|t| t.get(name))
            .and_then(|e| e.get("m_Texture"))
            .and_then(get_path_id)
            .is_some_and(|p| p != 0)
    };
    let map = match switch("useSecondMap") {
        Some(false) => false,
        Some(true) => {
            moving("secondXSpeed", "secondYSpeed")
                && v.get("secondMapName")
                    .and_then(Value::as_str)
                    .is_none_or(&bound)
        }
        None => true,
    };
    let extra = v
        .get("extraMapSettings")
        .is_some_and(|x| x.as_array().is_none_or(|a| !a.is_empty()));
    (moving("xspeed", "yspeed") && bound("_MainTex"))
        || map
        || extra
        || switch("useSharedMaterial") != Some(false)
}

/// `objects` with the delay of every switched-off activator taken out, for the delay lookup; `None` when no activator is switched off.
fn awake_activators(objects: &HashMap<i64, (i32, Value)>) -> Option<HashMap<i64, (i32, Value)>> {
    let off: Vec<i64> = objects
        .iter()
        .filter(|(_, (cid, v))| {
            *cid == 114 && v.get("_delayTime").is_some() && switched_on(v) == Some(false)
        })
        .map(|(pid, _)| *pid)
        .collect();
    if off.is_empty() {
        return None;
    }
    let mut awake = objects.clone();
    for pid in off {
        if let Some(fields) = awake.get_mut(&pid).and_then(|(_, v)| v.as_object_mut()) {
            fields.remove("_delayTime");
        }
    }
    Some(awake)
}

/// Each root is scoped against the others so a system lands under exactly one root.
#[must_use]
pub fn collect(
    objects: &HashMap<i64, (i32, Value)>,
    resources: &HashMap<String, Vec<u8>>,
    opts: Options,
) -> Collected {
    let roots = prefab_roots(objects);
    let root_set: HashSet<i64> = roots.iter().copied().collect();
    let awake = awake_activators(objects);
    let host = BgParticleHost::new(awake.as_ref().unwrap_or(objects)).on_frames(STORY_FRAME_HZ);
    let go_tf = go_to_transform(objects);

    let mut per_root: HashMap<i64, usize> = HashMap::new();
    for (cid, v) in objects.values() {
        if *cid == 198
            && let Some(go) = v.get("m_GameObject").and_then(get_path_id)
        {
            *per_root.entry(root_of(objects, &go_tf, go)).or_default() += 1;
        }
    }

    let (windows, rate_curves, transform_curves, color_channels) = (
        HashMap::new(),
        HashMap::new(),
        HashMap::new(),
        HashMap::new(),
    );
    let event_rate_gos = HashSet::new();
    let ctx = EntranceCtx {
        windows: &windows,
        rate_curves: &rate_curves,
        event_rate_gos: &event_rate_gos,
        transform_curves: &transform_curves,
        color_channels: &color_channels,
        is_entrance: false,
        emit_dir_directional: true,
        story_fx: true,
    };

    let mut particles = Vec::new();
    let mut owners = Vec::new();
    let mut infos = Vec::new();
    let mut skips = ParticleSkips::default();
    for &root in &roots {
        let name = go_name(objects, root);
        let active = go_active(objects, root);
        let origin = host.world_of_go(objects, root).point([0.0, 0.0, 0.0]);
        let systems = per_root.get(&root).copied().unwrap_or(0);
        let mut info = RootInfo {
            go: root,
            name: name.clone(),
            active,
            pos_px: [f64::from(origin[0]), f64::from(origin[1])],
            systems,
            exported: 0,
            skipped_root: false,
        };
        if systems == 0 {
            infos.push(info);
            continue;
        }
        if !active && opts.inactive_roots == InactiveRoots::Skip {
            info.skipped_root = true;
            infos.push(info);
            continue;
        }
        let (mut got, sk) = collect_dynchar_particles(
            objects,
            1.0 / SKELETON_SCALE,
            resources,
            &host,
            &ctx,
            &RootScope {
                own: Some(root),
                skeleton_roots: &root_set,
            },
        );
        for p in &mut got {
            p.json["root"] = json!(name);
        }
        info.exported = got.len();
        skips.no_gameobject += sk.no_gameobject;
        skips.inactive_group += sk.inactive_group;
        skips.initial_disabled += sk.initial_disabled;
        skips.never_emits += sk.never_emits;
        skips.event_rate_no_burst += sk.event_rate_no_burst;
        skips.renderer_disabled += sk.renderer_disabled;
        owners.extend(std::iter::repeat_n(root, got.len()));
        particles.extend(got);
        infos.push(info);
    }
    let unmatched = fit_systems(objects, &mut particles);
    hold_unhonoured(objects, &mut particles);
    let sub_emitters = hold_sub_emitters(objects, &mut particles);
    emit_laws(objects, &mut particles);
    Collected {
        particles,
        roots: infos,
        skips: skips.to_string(),
        unmatched,
        owners,
        sub_emitters,
    }
}

/// A mesh system on a grab program the stage draws gets its `grab` block (the material's values, `unit` the px of one position unit) and its two maps; one with a keyword, a map in no staged bundle or with mips, anisotropy, a point filter or a wrap the stage has no mode for, or a turn in 3D keeps none and is held as `grabPassHeld`.
fn attach_grab(
    objects: &HashMap<i64, (i32, Value)>,
    renderer: Option<&Value>,
    p: &mut ParticleData,
    unit: f64,
) {
    let Some(mat) = renderer
        .and_then(|r| r.pointer("/m_Materials/0"))
        .and_then(get_path_id)
        .and_then(|pid| objects.get(&pid))
        .filter(|(c, _)| *c == 21)
        .map(|(_, m)| m)
    else {
        return;
    };
    let Some(kind) = super::avg_mesh::grab_kind(mat) else {
        return;
    };
    if p.json["renderMode"].as_str() != Some("mesh")
        || !super::particles::material_keywords(mat).is_empty()
        || turns_in_3d(&p.json)
    {
        return;
    }
    let slot = |name: &str| {
        let env = mat.pointer(&format!("/m_SavedProperties/m_TexEnvs/{name}"));
        let bound = env
            .and_then(|e| e.get("m_Texture"))
            .and_then(get_path_id)
            .filter(|&pid| pid != 0);
        let at = |part: &str, axis: &str, d: f64| {
            env.and_then(|e| e.pointer(&format!("/{part}/{axis}")))
                .and_then(Value::as_f64)
                .unwrap_or(d)
        };
        let st = [
            at("m_Scale", "x", 1.0),
            at("m_Scale", "y", 1.0),
            at("m_Offset", "x", 0.0),
            at("m_Offset", "y", 0.0),
        ];
        (bound, st)
    };
    let (dist, dist_st) = slot("_DisturTex");
    let (mask, mask_st) = slot("_MaskTex");
    let mut texs = Vec::new();
    for (key, bound) in [
        (super::particles::STORY_TEXTURE_POINTERS[2], dist),
        (super::particles::STORY_TEXTURE_POINTERS[3], mask),
    ] {
        let val = bound
            .and_then(|pid| objects.get(&pid))
            .filter(|(c, _)| *c == 28);
        if bound.is_some() && val.is_none() {
            return;
        }
        if let Some((_, tex)) = val {
            let entry = super::particles::texture_sampler_entry(tex);
            let wrap = |i: usize| entry[i].as_i64().is_some_and(|w| (0..=2).contains(&w));
            if entry.len() != 3 || entry[0].as_i64() != Some(1) || !wrap(1) || !wrap(2) {
                return;
            }
        }
        texs.push((key, bound, val.map(|(_, v)| v.clone())));
    }
    let mut block = super::avg_mesh::grab_values(mat, kind);
    block["distST"] = json!(dist_st);
    block["maskST"] = json!(mask_st);
    block["unit"] = json!(unit);
    block["disturTex"] = Value::Null;
    block["maskTex"] = Value::Null;
    p.json["grab"] = block;
    p.story_texs.extend(texs);
}

/// Systems with no `ParticleSystem` keep the collector's screen-basis sizes.
pub fn fit_systems(
    objects: &HashMap<i64, (i32, Value)>,
    particles: &mut [ParticleData],
) -> Vec<String> {
    let host = BgParticleHost::new(objects).on_frames(STORY_FRAME_HZ);
    let ps_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 198)
        .filter_map(|(_, ps)| Some((ps.get("m_GameObject").and_then(get_path_id)?, ps)))
        .collect();
    let local_aligned: HashSet<i64> = objects
        .values()
        .filter(|(cid, r)| {
            *cid == 199 && r.get("m_RenderAlignment").and_then(Value::as_i64) == Some(2)
        })
        .filter_map(|(_, r)| r.get("m_GameObject").and_then(get_path_id))
        .collect();
    let renderer_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 199)
        .filter_map(|(_, r)| Some((r.get("m_GameObject").and_then(get_path_id)?, r)))
        .collect();
    let go_tf = go_to_transform(objects);
    let unreadable = fx_delay_form_gos(objects, &go_tf);
    let rolled = camera_rolled(objects);
    let led_systems: HashSet<i64> = objects
        .values()
        .filter(|(cid, ps)| *cid == 198 && module_on(ps, "SubModule").is_some())
        .flat_map(|(_, ps)| {
            ps.pointer("/SubModule/subEmitters")
                .and_then(Value::as_array)
        })
        .flatten()
        .filter_map(|sub| objects.get(&sub.get("emitter").and_then(get_path_id)?))
        .filter(|(cid, _)| *cid == 198)
        .filter_map(|(_, child)| child.get("m_GameObject").and_then(get_path_id))
        .collect();
    let mut unmatched = Vec::new();
    for p in particles {
        let Some(ps) = ps_of.get(&p.go_pid) else {
            unmatched.push(p.json["name"].as_str().unwrap_or("?").to_string());
            continue;
        };
        let own = host
            .local_scale_pos_of_go(objects, p.go_pid)
            .map_or([1.0; 3], |(s, _)| s.map(f64::from));
        let world = host.world_of_go(objects, p.go_pid);
        let align = renderer_of
            .get(&p.go_pid)
            .and_then(|r| r.get("m_RenderAlignment"))
            .and_then(Value::as_i64)
            .unwrap_or(0);
        if align == ALIGN_VELOCITY && p.json["renderMode"].as_str() == Some("billboard") {
            p.json["alignVelocity"] = json!(true);
        }
        let turn = world_turn(objects, &go_tf, p.go_pid);
        let led = led_systems.contains(&p.go_pid);
        fit_to_unity_led(&mut p.json, &world, own, ps, Some(turn), led);
        stage_law_words(
            &mut p.json,
            &engine_chain(objects, &go_tf, p.go_pid),
            ps.get("scalingMode").and_then(Value::as_i64).unwrap_or(0),
        );
        stage_law_speed(&mut p.json, ps);
        story_rotation3(&mut p.json, ps, align);
        attach_grab(
            objects,
            renderer_of.get(&p.go_pid).copied(),
            p,
            unit_px(&world, own, ps),
        );
        clockwise_quad(&mut p.json);
        if local_aligned.contains(&p.go_pid) && !turns_in_3d(&p.json) && folds_flat(&world) {
            if fold_keeps(&p.json, &world) && !fold_leans_uneven(ps, &world, turn, own) {
                fold_local_quad(&mut p.json, &world);
                fold_scale(&mut p.json, ps, &world, turn, own);
            } else {
                p.json["foldLost"] = json!(true);
            }
        }
        story_size3(&mut p.json, ps);
        let drawn = matches!(
            p.json["renderMode"].as_str(),
            Some("billboard" | "stretch" | "mesh")
        );
        if local_aligned.contains(&p.go_pid) && drawn && p.json["renderMode"] != "stretch" {
            p.json["turnChain"] = json!(turn_chain(objects, &go_tf, p.go_pid));
        }
        let head = renderer_of
            .get(&p.go_pid)
            .and_then(|r| r.get("m_Materials"))
            .and_then(Value::as_array)
            .and_then(|m| m.first())
            .and_then(get_path_id)
            .and_then(|pid| objects.get(&pid));
        let cull = head.and_then(|(_, m)| super::shader_map::material_cull(m));
        if let Some(c) = cull.filter(|c| drawn && *c != 0) {
            p.json["cull"] = json!(c);
            if chain_mirrors(objects, &go_tf, p.go_pid) {
                need(&mut p.json, CULL_MIRROR_NEED);
            }
        }
        if let Some((queue, blend)) = head.and_then(|(_, m)| super::shader_map::material_draw(m)) {
            draw_state(&mut p.json, queue, blend);
        }
        if let Some(pass) = head.and_then(|(_, m)| super::shader_map::material_pass(m)) {
            p.json["pass"] = pass.to_json();
        }
        if let Some(r) = renderer_of.get(&p.go_pid) {
            draw_keys(&mut p.json, r, head.map(|(_, m)| m));
        }
        if let Some(rank) = ps.get("_entry") {
            p.json["systemEntry"] = rank.clone();
        }
        fold_noise_amounts(&mut p.json, ps);
        story_colour_draws(&mut p.json, ps);
        if unreadable.contains(&p.go_pid) {
            need(&mut p.json, "fxDelayForm");
        }
        if rolled {
            need(&mut p.json, "cameraRoll");
        }
        for (flagged, held) in [("burstCurve", "burstCurve"), ("delayCurve", "delayCurve")] {
            if p.json
                .as_object_mut()
                .and_then(|o| o.remove(flagged))
                .is_some()
            {
                need(&mut p.json, held);
            }
        }
        let randomly = p.json["delayMin"].is_number()
            || p.json["emission"]["bursts"]
                .as_array()
                .is_some_and(|b| b.iter().any(|b| b["draws"].is_array()))
            || matches!(
                p.json["emission"]["rate"]["mode"].as_str(),
                Some("range" | "rangeCurve")
            );
        if randomly {
            need(&mut p.json, "emitDraws");
        }
        if p.ram
            .as_ref()
            .is_some_and(|r| r.json["kind"] == json!("dissolveCd"))
            && !p.json["customData"][5].is_null()
        {
            need(&mut p.json, "dissolveBorderData");
        }
        if matches!(ps.get("playOnAwake"), Some(Value::Bool(false)))
            || ps.get("playOnAwake").and_then(Value::as_i64) == Some(0)
        {
            p.json["playOnAwake"] = json!(false);
        }
        if world_simulation(ps)
            && let Some(iv) = module_on(ps, "InheritVelocityModule")
        {
            match inherit_exact(iv) {
                Some((k, None)) => p.json["inheritVelocity"] = json!({ "mode": "initial", "k": k }),
                Some((k, Some(k_min))) => {
                    p.json["inheritVelocity"] = json!({ "mode": "initial", "k": k, "kMin": k_min });
                    need(&mut p.json, "inheritRange");
                }
                None => need(&mut p.json, "inheritVelocity"),
            }
        }
        if p.ram.is_some() && p.json["velocityOverLife"]["curve"].is_array() {
            need(&mut p.json, "volCurveRam");
        }
        if ring_buffer(ps) {
            need(&mut p.json, "arrayRing");
        }
        if let Some(r) = renderer_of.get(&p.go_pid) {
            if let Some(mode) = r
                .get("m_SortMode")
                .and_then(Value::as_i64)
                .filter(|m| (SORT_DISTANCE..=SORT_DEPTH).contains(m))
            {
                p.json["sortMode"] = json!(mode);
                array_order(&mut p.json, ps);
                let by_depth = mode == SORT_DISTANCE || mode == SORT_DEPTH;
                if by_depth && r.get("m_RenderMode").and_then(Value::as_i64) == Some(4) {
                    need(&mut p.json, "sortDistanceMesh");
                }
            }
            if let Some(mode) = ps
                .get("scalingMode")
                .and_then(Value::as_i64)
                .filter(|&m| m != 0)
            {
                p.json["scalingMode"] = json!(mode);
            }
            if p.ram.is_none() && anchor_program(objects, r) {
                p.json["displayTex"] = json!(true);
                need(&mut p.json, "anchorRam");
            }
            if p.ram.is_some() && p.json["renderMode"].as_str() == Some("stretch") {
                need(&mut p.json, "stretchRam");
            }
            if dissolve_inputs_held(objects, r, &p.json, p.ram.is_some()) {
                need(&mut p.json, "dissolveInputs");
            }
            if p.json["renderMode"] != json!("none")
                && head_shader(objects, r)
                    .is_some_and(super::particles::vertex_alpha_dissolve_program)
            {
                need(&mut p.json, "vertexAlphaDissolve");
                let cells = p.json["sheet"]["tilesX"].as_i64().unwrap_or(1)
                    * p.json["sheet"]["tilesY"].as_i64().unwrap_or(1);
                if p.json["renderMode"] == json!("stretch")
                    || (cells > 1 && p.json["renderMode"] != json!("billboard"))
                {
                    need(&mut p.json, "vertexDissolveShape");
                }
            }
            if p.json["renderMode"] == json!("mesh") && mesh_choice(r) {
                let drawn = p.ram.is_some()
                    && p.json["meshes"]
                        .as_array()
                        .is_some_and(|m| m.len() > 1 && m.iter().all(|x| x["idx"].is_array()));
                need(
                    &mut p.json,
                    if drawn {
                        "meshChoice"
                    } else {
                        "meshChoiceOpen"
                    },
                );
            }
            if p.json["renderMode"] != json!("none") {
                for gap in custom_stream_gaps(objects, r) {
                    let fed = p.ram.is_some() && p.json["mesh"]["uv2At"].is_i64();
                    need(
                        &mut p.json,
                        if gap == "uv2Stream" && !fed {
                            "uv2StreamOpen"
                        } else {
                            gap
                        },
                    );
                }
            }
            if p.json["trail"]["sizeAffectsWidth"] == json!(false) {
                need(&mut p.json, "trailUnitWidth");
            }
            if matches!(p.json["trail"]["textureMode"].as_i64(), Some(2 | 3)) {
                need(&mut p.json, "trailSegmentUV");
                if p.json["trail"]["textureMode"] == json!(3)
                    && p.json["trail"]["mode"] != json!("ribbon")
                {
                    need(&mut p.json, "trailRepeatUV");
                }
                if p.json["trail"]["dieWithParticles"] == json!(false) {
                    need(&mut p.json, "trailSegmentOutlive");
                }
            }
            if p.json["trail"]["dieWithParticles"] == json!(false) {
                need(&mut p.json, "trailOutlive");
            }
            if p.json["trail"].is_object() && !ram_trail(objects, r) {
                need(&mut p.json, "trailColor");
                if !p.json["trail"]["tint"].is_array() {
                    need(&mut p.json, "trailMaterial");
                }
                if p.json["trail"]["vertexDissolve"].is_object() {
                    need(&mut p.json, "vertexAlphaDissolve");
                }
            }
            if p.json["trail"].is_object() && ram_trail(objects, r) {
                need(&mut p.json, "ramTrail");
                for gap in trail_ram_gaps(objects, r, p.trail_ram.is_some()) {
                    need(&mut p.json, gap);
                }
            }
            if p.json["trail"].is_object() {
                if let Some(pass) = trail_pass(objects, r) {
                    p.json["trail"]["pass"] = pass.to_json();
                }
                for gap in trail_module_gaps(ps) {
                    need(&mut p.json, gap);
                }
                trail_size_unit(&mut p.json, ps);
            }
            bake_builtin_plane(&mut p.json, r, p.ram.is_some());
            story_renderer(&mut p.json, ps, r, align, p.ram.is_some());
        }
        let (lossy, mirrored) = lossy_turn(objects, &go_tf, p.go_pid);
        let framed = if align == 2 { turn } else { lossy };
        align_frame(&mut p.json, ps, align, &world, framed, own);
        if mirrored && align == 2 && !p.json["alignFrame"].is_null() {
            need(&mut p.json, "alignMirrored");
        }
        trail_joints(&mut p.json, ps, &world, lossy, own);
    }
    unmatched
}

const VIEW_WIDTH_PX: f64 = 1280.0;
const ALIGN_FACING: i64 = 3;
const ALIGN_VELOCITY: i64 = 4;

/// Renderer and module inputs the collector does not carry: UV flips, the size limit, and the ones held until the runtime draws them.
pub fn story_renderer(sys: &mut Value, ps: &Value, renderer: &Value, align: i64, ram: bool) {
    let mode = sys["renderMode"].as_str().unwrap_or("").to_string();
    let quad = mode == "billboard" || mode == "stretch";
    if mode == "stretch"
        && renderer
            .get("m_FreeformStretching")
            .and_then(Value::as_bool)
            == Some(true)
    {
        need(sys, "stretchFreeform");
    }
    let switch_off = |k: &str| {
        renderer
            .get(k)
            .is_some_and(|v| v.as_bool() != Some(true) && v.as_i64() != Some(1))
    };
    if mode == "stretch" && switch_off("m_RotateWithStretchDirection") {
        need(sys, "stretchRotate");
    }
    let nonzero = |k: &str| renderer.get(k).is_some_and(|v| v.as_i64() != Some(0));
    if nonzero("m_MaskInteraction") {
        need(sys, "maskInteraction");
    }
    if nonzero("m_SortingLayerID") || nonzero("m_SortingLayer") {
        need(sys, "sortingLayer");
    }
    for (module, what) in [
        ("SizeBySpeedModule", "sizeBySpeed"),
        ("RotationBySpeedModule", "rotationBySpeed"),
        ("ColorBySpeedModule", "colorBySpeed"),
        ("LifetimeByEmitterSpeedModule", "lifetimeByEmitterSpeed"),
        ("CollisionModule", "collision"),
        ("TriggerModule", "trigger"),
        ("ExternalForcesModule", "externalForces"),
    ] {
        if module_on(ps, module).is_some() {
            need(sys, what);
        }
    }
    let flip = vec3_of(renderer.get("m_Flip"), 0.0);
    if flip.iter().any(|f| *f > 0.0) && mode != "none" {
        if quad && flip[2] == 0.0 && !ram && sys.get("vertexDissolve").is_none() {
            sys["flip"] = json!([flip[0], flip[1]]);
            need(sys, "flipUV");
        } else {
            need(sys, "flipOther");
        }
    }
    if mode == "billboard" && align == ALIGN_FACING {
        need(sys, "facingAlign");
    }
    if sys["alignVelocity"].as_bool() == Some(true) {
        need(sys, "velocityAlign");
    }
    let turned_back = ps
        .pointer("/InitialModule/randomizeRotationDirection")
        .and_then(Value::as_f64)
        .is_some_and(|f| f > 0.0);
    if turned_back && mode != "none" {
        sys["flipRotation"] = ps["InitialModule"]["randomizeRotationDirection"].clone();
        need(sys, "flipRotation");
    }
    if module_on(ps, "ClampVelocityModule").is_some_and(|c| mm_nonzero(c.get("drag"))) {
        need(sys, "velocityDrag");
    }
    if renderer
        .get("m_MinParticleSize")
        .and_then(Value::as_f64)
        .is_some_and(|m| m > 0.0)
        && quad
    {
        need(sys, "minParticleSize");
    }
    let limit = renderer
        .get("m_MaxParticleSize")
        .and_then(Value::as_f64)
        .unwrap_or(0.5)
        * VIEW_WIDTH_PX;
    let over_life = ["sizeOverLife", "sizeOverLifeMin"]
        .iter()
        .map(|k| json_max_abs(&sys[*k]))
        .fold(0.0, f64::max);
    let grown = if over_life > 0.0 { over_life } else { 1.0 };
    let largest = if sys["sizeAxes"].is_object() {
        let side = if sys["startSizeY"].is_null() {
            "startSize"
        } else {
            "startSizeY"
        };
        (json_max_abs(&sys["startSize"]) * grown)
            .max(json_max_abs(&sys[side]) * json_max_abs(&sys["sizeAxes"]["y"]))
    } else {
        json_max_abs(&sys["startSize"]).max(json_max_abs(&sys["startSizeY"])) * grown
    };
    if sys["sizeAxes"].is_object() {
        if matches!(renderer["m_RenderMode"].as_i64(), Some(2 | 3)) {
            need(sys, "sizeAxesMode");
        }
        if sys["velocityClamp"]["dragSize"] == json!(true) {
            need(sys, "dragSizeAxes");
        }
        if !sys["depth"]["noise"]["size"].is_null() {
            need(sys, "noiseSize3");
        }
    }
    if quad && largest > limit && sys.get("maxWorldSize").is_none_or(Value::is_null) {
        sys["maxWorldSize"] = json!(limit);
        need(sys, "maxWorldSize");
    }
}

/// A Mesh-mode renderer with more than one mesh gives each particle one of them; the export carries `m_Mesh` only.
#[must_use]
pub fn mesh_choice(renderer: &Value) -> bool {
    ["m_Mesh1", "m_Mesh2", "m_Mesh3"].iter().any(|k| {
        renderer
            .get(*k)
            .and_then(get_path_id)
            .is_some_and(|p| p != 0)
    })
}

/// `InheritVelocityModule` acts in World simulation only.
fn world_simulation(ps: &Value) -> bool {
    ps.get("moveWithTransform").and_then(Value::as_i64) == Some(1)
}

/// Initial mode with a constant, or a range sampled once per particle at birth (`kMin`); Current or a curve is not drawn.
fn inherit_exact(iv: &Value) -> Option<(f64, Option<f64>)> {
    let curve = iv.get("m_Curve")?;
    if iv.get("m_Mode").and_then(Value::as_i64).unwrap_or(0) != 0 {
        return None;
    }
    let scalar = |k: &str| curve.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    match curve
        .get("minMaxState")
        .and_then(Value::as_i64)
        .unwrap_or(0)
    {
        0 => Some((scalar("scalar"), None)),
        3 => Some((scalar("scalar"), Some(scalar("minScalar")))),
        _ => None,
    }
}

/// Unity `ParticleSystemSortMode`: None 0, Distance 1, OldestInFront 2, YoungestInFront 3, Depth 4.
const SORT_DISTANCE: i64 = 1;
const SORT_YOUNGEST_IN_FRONT: i64 = 3;
const SORT_DEPTH: i64 = 4;

/// Logged so a bundle that starts using an unmodelled setting shows up instead of drawing as the default.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Unhonoured {
    /// The runtime keeps no per-particle depth, so Distance sorting is not exported and the pool's order draws.
    pub sort_distance: Vec<String>,
    pub arc_ping_pong: Vec<String>,
    /// ConeShell or ConeVolumeShell (shape types 7 and 9), exported as a filled cone.
    pub cone_shell: Vec<String>,
    /// Unity restarts the system with its `GameObject`; the runtime has no handle to do that from the reader.
    pub active_track: Vec<String>,
    /// `scalingMode` Shape under a scale track scales the shape only, which a whole-emitter follow cannot say.
    pub shape_scale: Vec<String>,
    /// Prefabs whose systems could not be tied to their nodes, so no system follows its clip.
    pub follow_lost: Vec<String>,
    /// Under a node a clip mirrors: the follow keeps a positive in-plane scale and loses the flip.
    pub mirror: Vec<String>,
    /// An uneven x/y scale with a turned node between it and the system: the follow cannot hold the shear.
    pub shear: Vec<String>,
    /// A 3D cone under a turning, unevenly scaled chain is re-aimed before the container scales it.
    pub cone_scale: Vec<String>,
    /// `GrabPass` programs the stage does not draw (a keyword, a map in no staged bundle, a 3D turn): they would draw a displaced copy of the screen.
    pub grab_pass: Vec<String>,
    /// `Dissolve(CustomData)` custom-stream or channel-selector variants the Ram port does not read, left as plain sprites.
    pub dissolve_cd: Vec<String>,
    /// A sprite of the flow map is not the warped picture; the runtime draws them only when it lists `anchorRam`.
    pub anchor_sprite: Vec<String>,
    /// The trail's material runs a Ram-family program; the runtime draws it only when it lists `ramTrail`.
    pub ram_trail: Vec<String>,
    /// Each `storyNeeds` name with the systems that carry it: held by a runtime that does not list it, drawn by one that does.
    pub needs: BTreeMap<String, Vec<String>>,
    /// Inactive in the prefab (or `playOnAwake` off) and switched on by no clip: never drawn.
    pub never_drawn: Vec<String>,
    /// Never drawn, in a prefab whose `m_IsActive` binding names no node, which might be its activator.
    pub never_drawn_unresolved: Vec<String>,
    /// Material properties a clip animates that no exported track carries, `<prefab>:<property>`.
    pub material_prop: Vec<String>,
    /// Unverified assumption: a system switched off and on again restarts from t = 0 with its old
    /// particles cleared (Unity's docs are silent on SetActive and live particles).
    pub restart_assumed: Vec<String>,
    /// A renderer pivot the runtime cannot place as Unity does: a mesh, a HorizontalBillboard or a mirrored emitter.
    pub pivot: Vec<String>,
    /// World-space `InheritVelocityModule` in Current mode or with a curve multiplier: the runtime samples the multiplier at birth only.
    pub inherit_velocity: Vec<String>,
}

impl Unhonoured {
    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.sort_distance.is_empty()
            && self.arc_ping_pong.is_empty()
            && self.cone_shell.is_empty()
            && self.active_track.is_empty()
            && self.shape_scale.is_empty()
            && self.follow_lost.is_empty()
            && self.mirror.is_empty()
            && self.shear.is_empty()
            && self.cone_scale.is_empty()
            && self.grab_pass.is_empty()
            && self.dissolve_cd.is_empty()
            && self.anchor_sprite.is_empty()
            && self.ram_trail.is_empty()
            && self.needs.is_empty()
            && self.never_drawn.is_empty()
            && self.never_drawn_unresolved.is_empty()
            && self.material_prop.is_empty()
            && self.restart_assumed.is_empty()
            && self.pivot.is_empty()
            && self.inherit_velocity.is_empty()
    }

    #[must_use]
    pub fn parts(&self) -> [(&'static str, &Vec<String>); 17] {
        [
            ("sortMode Distance", &self.sort_distance),
            ("cone arc PingPong", &self.arc_ping_pong),
            ("cone shell", &self.cone_shell),
            ("animated active", &self.active_track),
            ("Shape-scaled under a scale track", &self.shape_scale),
            ("follow lost", &self.follow_lost),
            ("mirrored by a clip", &self.mirror),
            ("sheared by a clip", &self.shear),
            ("cone under uneven scale", &self.cone_scale),
            ("GrabPass", &self.grab_pass),
            ("Dissolve(CustomData) as a sprite", &self.dissolve_cd),
            ("never drawn", &self.never_drawn),
            (
                "never drawn unless an unresolved m_IsActive binding activates it",
                &self.never_drawn_unresolved,
            ),
            ("animated material property dropped", &self.material_prop),
            ("assumed restart on re-activation", &self.restart_assumed),
            ("pivot", &self.pivot),
            (
                "inherit velocity not constant at birth",
                &self.inherit_velocity,
            ),
        ]
    }
}

impl Unhonoured {
    /// A difference stays listed as drawn only while no system it names carries its hold.
    pub fn drop_held(&mut self, meta: &Value, stem: &str) {
        let systems = meta["systems"].as_array().cloned().unwrap_or_default();
        let lists: [(&str, &mut Vec<String>); 14] = [
            ("sortDistance", &mut self.sort_distance),
            ("arcPingPong", &mut self.arc_ping_pong),
            ("coneShell", &mut self.cone_shell),
            ("activeTrack", &mut self.active_track),
            ("shapeScale", &mut self.shape_scale),
            ("followLost", &mut self.follow_lost),
            ("clipMirror", &mut self.mirror),
            ("clipShear", &mut self.shear),
            ("coneScale", &mut self.cone_scale),
            ("grabPassHeld", &mut self.grab_pass),
            ("dissolveChannel", &mut self.dissolve_cd),
            ("reactivated", &mut self.restart_assumed),
            ("pivotOther", &mut self.pivot),
            ("inheritVelocity", &mut self.inherit_velocity),
        ];
        let holds = |s: &Value, held: &str| {
            s["storyNeeds"]
                .as_array()
                .is_some_and(|n| n.iter().any(|v| v.as_str() == Some(held)))
        };
        for (held, list) in lists {
            list.retain(|name| {
                !systems.iter().any(|s| {
                    (name == stem || s["name"].as_str() == Some(name.as_str())) && holds(s, held)
                })
            });
        }
    }

    /// The parts split into what the export leaves out (never drawn, a `GrabPass` mesh) and what it
    /// still draws with the stated difference, kept because dropping those systems would lose more.
    #[must_use]
    pub fn split(&self) -> [Vec<(&'static str, Vec<String>)>; 2] {
        let mut out: [Vec<(&'static str, Vec<String>)>; 2] = [Vec::new(), Vec::new()];
        for (kind, names) in self.parts() {
            let (gone, drawn): (Vec<String>, Vec<String>) =
                names.iter().cloned().partition(|n| match kind {
                    "never drawn" => true,
                    "GrabPass" => n.ends_with(" mesh"),
                    _ => kind.starts_with("never drawn"),
                });
            for (i, list) in [gone, drawn].into_iter().enumerate() {
                if !list.is_empty() {
                    out[i].push((kind, list));
                }
            }
        }
        out
    }
}

impl std::fmt::Display for Unhonoured {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let [gone, drawn] = self.split();
        let show = |parts: &[(&str, Vec<String>)]| {
            parts
                .iter()
                .map(|(k, v)| format!("{k} {} ({})", v.len(), v.join(", ")))
                .collect::<Vec<_>>()
                .join("; ")
        };
        let mut groups = Vec::new();
        if !gone.is_empty() {
            groups.push(format!("left out by the exporter: {}", show(&gone)));
        }
        for (need, names) in &self.needs {
            groups.push(format!(
                "needs runtime feature {need} ({} systems: {})",
                names.len(),
                names.join(", ")
            ));
        }
        if !drawn.is_empty() {
            groups.push(format!("drawn with a stated difference: {}", show(&drawn)));
        }
        write!(f, "{}", groups.join(" | "))
    }
}

/// Each difference `unhonoured` finds on a system becomes a `storyNeeds` hold on that system.
pub fn hold_unhonoured(objects: &HashMap<i64, (i32, Value)>, particles: &mut [ParticleData]) {
    for p in particles.iter_mut() {
        let u = unhonoured(objects, std::slice::from_ref(p));
        for (held, list) in [
            ("sortDistance", &u.sort_distance),
            ("arcPingPong", &u.arc_ping_pong),
            ("coneShell", &u.cone_shell),
            ("grabPassHeld", &u.grab_pass),
            ("dissolveChannel", &u.dissolve_cd),
            ("pivotOther", &u.pivot),
        ] {
            if !list.is_empty() {
                need(&mut p.json, held);
            }
        }
        if p.json.get("grab").is_some() {
            need(&mut p.json, GRAB_PASS_NEED);
        }
    }
}

#[must_use]
pub fn unhonoured(objects: &HashMap<i64, (i32, Value)>, particles: &[ParticleData]) -> Unhonoured {
    let on_go = |cid: i32| -> HashMap<i64, &Value> {
        objects
            .values()
            .filter(|(c, _)| *c == cid)
            .filter_map(|(_, v)| Some((v.get("m_GameObject").and_then(get_path_id)?, v)))
            .collect()
    };
    let (ps_of, renderer_of) = (on_go(198), on_go(199));
    let mut out = Unhonoured::default();
    let mut seen = HashSet::new();
    for p in particles {
        if !seen.insert(p.go_pid) {
            continue;
        }
        let name = p.json["name"].as_str().unwrap_or("?").to_string();
        if p.json["trail"].is_object()
            && renderer_of
                .get(&p.go_pid)
                .is_some_and(|r| ram_trail(objects, r))
        {
            out.ram_trail.push(name.clone());
        }
        if let Some(shader) = renderer_of
            .get(&p.go_pid)
            .and_then(|r| r.get("m_Materials"))
            .and_then(Value::as_array)
            .and_then(|m| m.first())
            .and_then(get_path_id)
            .and_then(|pid| objects.get(&pid))
            .filter(|(c, _)| *c == 21)
            .and_then(|(_, m)| Some((m, m.get("_shaderName").and_then(Value::as_str)?)))
        {
            if shader.1.contains("GrabPass") && p.json.get("grab").is_none() {
                out.grab_pass.push(name.clone());
            }
            let port = shader.1.rsplit('/').next().unwrap_or("");
            if p.ram.is_none() && (port == "Disturb Origin" || port.starts_with("Disturb Anchor")) {
                out.anchor_sprite.push(name.clone());
            }
            if shader.1.ends_with("/Dissolve/Dissolve(CustomData)")
                && !super::particles::dissolve_cd_ported(shader.0, shader.1)
            {
                out.dissolve_cd.push(name.clone());
            }
        }
        let drawn_head = !matches!(p.json["renderMode"].as_str(), Some("stretch" | "none"));
        if drawn_head && p.json.get("pivot").is_some() && p.json.get("pivotUnity").is_none() {
            out.pivot.push(name.clone());
        }
        if let Some(ps) = ps_of.get(&p.go_pid)
            && world_simulation(ps)
            && module_on(ps, "InheritVelocityModule").is_some_and(|iv| inherit_exact(iv).is_none())
        {
            out.inherit_velocity.push(name.clone());
        }
        let sort = renderer_of
            .get(&p.go_pid)
            .and_then(|r| r.get("m_SortMode"))
            .and_then(Value::as_i64)
            .unwrap_or(0);
        if sort == SORT_DISTANCE || sort > SORT_YOUNGEST_IN_FRONT {
            out.sort_distance.push(name.clone());
        }
        let Some(shape) = ps_of
            .get(&p.go_pid)
            .and_then(|ps| module_on(ps, "ShapeModule"))
        else {
            continue;
        };
        let kind = shape.get("type").and_then(Value::as_i64).unwrap_or(-1);
        if !matches!(kind, 4 | 7 | 8 | 9) {
            continue;
        }
        if matches!(kind, 7 | 9) {
            out.cone_shell.push(name.clone());
        }
        if shape.pointer("/arc/mode").and_then(Value::as_i64) == Some(ARC_PING_PONG) {
            out.arc_ping_pong.push(name);
        }
    }
    out
}

fn head_shader<'a>(objects: &'a HashMap<i64, (i32, Value)>, renderer: &Value) -> Option<&'a str> {
    renderer
        .pointer("/m_Materials/0")
        .and_then(get_path_id)
        .and_then(|p| objects.get(&p))
        .and_then(|(c, m)| (*c == 21).then_some(m))
        .and_then(|m| m.get("_shaderName").and_then(Value::as_str))
}

#[must_use]
pub fn dissolve_inputs_held(
    objects: &HashMap<i64, (i32, Value)>,
    renderer: &Value,
    sys: &Value,
    ram: bool,
) -> bool {
    let material = |slot: usize| {
        renderer
            .get("m_Materials")
            .and_then(|m| m.get(slot))
            .and_then(get_path_id)
            .and_then(|p| objects.get(&p))
            .and_then(|(c, m)| (*c == 21).then_some(m))
    };
    let runs = |m: &Value, program: fn(&str) -> bool| {
        m.get("_shaderName")
            .and_then(Value::as_str)
            .is_some_and(program)
    };
    let head = material(0).filter(|_| sys["renderMode"] != json!("none"));
    let single = head.is_some_and(|m| {
        runs(m, super::particles::single_dissolve_program)
            && (!ram || sys["mesh"]["uv2At"].is_i64())
    });
    let trail = material(1).filter(|_| sys["trail"]["vertexDissolve"].is_object());
    single
        || [head, trail].into_iter().flatten().any(|m| {
            runs(m, super::particles::vertex_alpha_dissolve_program)
                && !super::particles::vertex_dissolve_ported(objects, m)
        })
}

/// A stage program the runtime ports: the colour and float properties it reads off its material, the texture slots whose `_ST` it reads, and the keywords of the variants the runtime draws. The engine sets `_Rotation0..3` and `_HG_UV_ROTATION` at run time; `AlphaBlend` reads `_HGExternalCtrl` and `_HGSpriteSheetParam` only in its keyword variants.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct StageProgram {
    pub values: &'static [&'static str],
    pub textures: &'static [&'static str],
    pub keywords: &'static [&'static str],
}

const STREAM_VARIANT: &[&str] = &["_HGCUSTOMVERTEXSTREAM_ON"];
const DISTURB_VALUES: [&str; 16] = [
    "_MainColor",
    "_Opacity",
    "_Amount",
    "_BorderWidth",
    "_IntensityU",
    "_IntensityV",
    "_DisturbInfluenceDissolveUV",
    "_MainTexChannel",
    "_DisturbTexChannel",
    "_DissolvTexChannel",
    "_MainUSpeed",
    "_MainVSpeed",
    "_DissolveUSpeed",
    "_DissolveVSpeed",
    "_DisturbUSpeed",
    "_DisturbVSpeed",
];
const L2D_DISTURB_VALUES: [&str; 17] = [
    "_MainColor",
    "_Opacity",
    "_Amount",
    "_BorderWidth",
    "_IntensityU",
    "_IntensityV",
    "_DisturbInfluenceDissolveUV",
    "_MainTexChannel",
    "_DisturbTexChannel",
    "_DissolvTexChannel",
    "_MainUSpeed",
    "_MainVSpeed",
    "_DissolveUSpeed",
    "_DissolveVSpeed",
    "_DisturbUSpeed",
    "_DisturbVSpeed",
    "_DisturbScale",
];
const RAM_VALUES: [&str; 18] = [
    "_MainColor",
    "_Opacity",
    "_Amount",
    "_BorderWidth",
    "_IntensityU",
    "_IntensityV",
    "_DisturbInfluenceDissolveUV",
    "_MainTexChannel",
    "_DisturbTexChannel",
    "_DissolvTexChannel",
    "_MainUSpeed",
    "_MainVSpeed",
    "_DissolveUSpeed",
    "_DissolveVSpeed",
    "_DisturbUSpeed",
    "_DisturbVSpeed",
    "_DisturbInfluenceMainUV",
    "_RamTexChannel",
];

const fn plain_program(
    values: &'static [&'static str],
    textures: &'static [&'static str],
) -> StageProgram {
    StageProgram {
        values,
        textures,
        keywords: &[],
    }
}

#[must_use]
pub fn stage_program(shader: &str) -> Option<StageProgram> {
    let l2d = shader.starts_with("Torappu/Particles-L2D/");
    let program = shader
        .strip_prefix("Torappu/Particles/")
        .or_else(|| shader.strip_prefix("Torappu/Particles-L2D/"))?;
    Some(match program {
        "Additive" | "AlphaBlend" => {
            plain_program(&["_TintColor", "_MainTexChannel"], &["_MainTex"])
        }
        "Dissolve/Dissolve AB" | "Dissolve/Dissolve Add" => plain_program(
            &["_TintColor", "_Amount", "_BorderWidth"],
            &["_MainTex", "_DissolveTex"],
        ),
        "Dissolve/Dissolve AB (VertexColor Major)"
        | "Dissolve/Dissolve Add (VertexColor Major)" => plain_program(
            &["_TintColor", "_BorderWidth"],
            &["_MainTex", "_DissolveTex"],
        ),
        "Dissolve/Dissolve AB UVTween" | "Dissolve/Dissolve Add UVTween" if !l2d => plain_program(
            &["_TintColor", "_Amount", "_BorderWidth", "_UVTween"],
            &["_MainTex", "_DissolveTex"],
        ),
        "Dissolve/Dissolve Add Double" if !l2d => plain_program(
            &[
                "_TintColor",
                "_Amount_01",
                "_Amount_02",
                "_BorderWidth_01",
                "_BorderWidth_02",
            ],
            &["_MainTex", "_DissolveTex_01", "_DissolveTex_02"],
        ),
        "Dissolve/Dissolve(CustomData)" if !l2d => StageProgram {
            values: &[
                "_MainColor",
                "_Opacity",
                "_BorderWidth",
                "_DissolveIntensity",
                "_UseDissolveTex",
                "_MainTexChannel",
                "_DissolvTexChannel",
                "_MainUSpeed",
                "_MainVSpeed",
                "_DissolveUSpeed",
                "_DissolveVSpeed",
            ],
            textures: &["_MainTex", "_DissolveTex"],
            keywords: STREAM_VARIANT,
        },
        "Disturb/Disturb(CustomData)" if l2d => StageProgram {
            values: &L2D_DISTURB_VALUES,
            textures: &["_MainTex", "_DisturbTex", "_DissolveTex", "_WeightTex"],
            keywords: STREAM_VARIANT,
        },
        "Disturb/Disturb(CustomData)" => StageProgram {
            values: &DISTURB_VALUES,
            textures: &["_MainTex", "_DisturbTex", "_DissolveTex", "_WeightTex"],
            keywords: STREAM_VARIANT,
        },
        "Ram/Disturb(CustomData)" if !l2d => StageProgram {
            values: &RAM_VALUES,
            textures: &["_MainTex", "_RamTex", "_DisturbTex", "_DissolveTex"],
            keywords: STREAM_VARIANT,
        },
        "Disturb/Disturb Anchor" if !l2d => StageProgram {
            values: &[
                "_MainColor",
                "_MainColorACtrl",
                "_Amount",
                "_BorderWidth",
                "_AnchorU",
                "_AnchorV",
                "_AnchorU_02",
                "_AnchorV_02",
                "_IntensityU",
                "_IntensityV",
                "_IntensityU_02",
                "_IntensityV_02",
                "_ToggleUseDissolve",
                "_ToggleUseDisturb2",
                "_UVTween",
            ],
            textures: &[
                "_MainTex",
                "_DisturTex",
                "_DisturTex_02",
                "_DissolveTex",
                "_WeightTex",
            ],
            keywords: &["_WEIGHT_ON"],
        },
        "Disturb/Disturb Origin" if !l2d => plain_program(
            &["_MainColor", "_IntensityU", "_IntensityV"],
            &["_MainTex", "_DisturTex"],
        ),
        _ => return None,
    })
}

/// What a story head (`trail` false) or trail material asks of its program that the runtime does not draw: a program it does not port (a `GrabPass` is held by name elsewhere), a keyword beside the ported variants, a property the program reads that the material leaves out (Unity takes the shader's own default) or holds as no number (the reader writes a float that is not finite as null or a string), on a head, a texture channel other than the whole texel, or a bound `_AlphaTex`, which the export merges into the main texture and no ported program reads.
#[must_use]
pub fn material_gaps(mat: &Value, trail: bool) -> Vec<&'static str> {
    let shader = mat.get("_shaderName").and_then(Value::as_str).unwrap_or("");
    let [program, variant, value] = if trail {
        ["trailProgram", "trailVariant", "trailMaterialValue"]
    } else {
        ["headProgram", "materialVariant", "materialValue"]
    };
    if shader.contains("GrabPass") {
        return Vec::new();
    }
    let Some(p) = stage_program(shader) else {
        return vec![program];
    };
    let mut gaps = Vec::new();
    if super::particles::material_keywords(mat)
        .iter()
        .any(|k| !p.keywords.contains(k))
    {
        gaps.push(variant);
    }
    let saved = |part: &str, k: &str| mat.pointer(&format!("/m_SavedProperties/{part}/{k}"));
    let numbers =
        |v: &Value, keys: &[&str]| keys.iter().all(|k| v.get(*k).is_some_and(Value::is_number));
    let values_read = p.values.iter().all(|&k| {
        if let Some(c) = saved("m_Colors", k) {
            numbers(c, &["r", "g", "b", "a"])
        } else {
            saved("m_Floats", k)
                .or_else(|| saved("m_Ints", k))
                .is_some_and(Value::is_number)
        }
    });
    let tiling_read = p.textures.iter().all(|&k| {
        saved("m_TexEnvs", k).is_none_or(|env| {
            env.get("m_Scale").is_some_and(|s| numbers(s, &["x", "y"]))
                && env.get("m_Offset").is_some_and(|o| numbers(o, &["x", "y"]))
        })
    });
    if !values_read || !tiling_read {
        gaps.push(value);
    }
    let whole_texel = p
        .values
        .iter()
        .filter(|k| k.ends_with("Channel"))
        .all(|&k| saved("m_Floats", k).is_none_or(|c| c.as_f64().is_none_or(|v| v == 0.0)));
    if !trail && !whole_texel {
        gaps.push("texChannel");
    }
    if saved("m_TexEnvs", "_AlphaTex")
        .and_then(|env| env.get("m_Texture"))
        .and_then(get_path_id)
        .is_some_and(|pid| pid != 0)
    {
        gaps.push(if trail { "trailAlphaTex" } else { "alphaTex" });
    }
    gaps
}

/// A plain story head's `_MainTex` tiling, any that is not the identity in single precision: a mesh or vertex-dissolve head takes it whole; a billboard or stretched head without a UV flip or a trail draws it through `exactST`, each corner's texcoord formed as the vertex program forms it on the untouched texture; any other billboard or stretched head is held.
pub fn main_st_gaps(
    objects: &HashMap<i64, (i32, Value)>,
    sys: &mut Value,
    mat: &Value,
    ram: bool,
) -> Option<&'static str> {
    let (_, _, st) = super::particles::mat_texenv(objects, mat, "_MainTex");
    let single = st.map(|v| v as f32);
    if ram || single == [1.0, 1.0, 0.0, 0.0] {
        return None;
    }
    let mode = sys["renderMode"].as_str().unwrap_or("").to_string();
    if mode == "mesh" || sys["vertexDissolve"].is_object() {
        sys["mainST"] = json!(st);
        return None;
    }
    let quad = mode == "billboard" || mode == "stretch";
    if quad && sys["flip"].is_null() && sys["trail"].is_null() {
        sys["mainST"] = json!(single.map(f64::from));
        sys["exactST"] = json!(true);
        return Some("exactST");
    }
    match mode.as_str() {
        "billboard" => Some("mainSTCrop"),
        "stretch" => Some("stretchCut"),
        _ => None,
    }
}

/// Whether a renderer hands a head program reading `in_TEXCOORD0.xy` as its uv the particle's uv there: the default streams, or a custom list sending position and colour whose first texcoord stream is the uv.
#[must_use]
pub fn plain_streams(renderer: &Value) -> bool {
    let custom = renderer.get("m_UseCustomVertexStreams");
    let on = custom.and_then(Value::as_bool) == Some(true)
        || custom.and_then(Value::as_i64).is_some_and(|v| v != 0);
    if !on {
        return true;
    }
    let sent: Vec<i64> = renderer
        .get("m_VertexStreams")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_i64).collect())
        .unwrap_or_default();
    sent.contains(&0) && sent.contains(&3) && sent.iter().find(|&&id| id >= 4) == Some(&4)
}

/// `material_gaps` on every stage system's drawn head and its trail, `main_st_gaps` and `plain_streams` on the head.
pub fn hold_stage_materials(objects: &HashMap<i64, (i32, Value)>, particles: &mut [ParticleData]) {
    let renderer_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 199)
        .filter_map(|(_, r)| Some((r.get("m_GameObject").and_then(get_path_id)?, r)))
        .collect();
    for p in particles.iter_mut() {
        let Some(r) = renderer_of.get(&p.go_pid) else {
            continue;
        };
        let material = |slot: usize| {
            r.get("m_Materials")
                .and_then(|m| m.get(slot))
                .and_then(get_path_id)
                .and_then(|pid| objects.get(&pid))
                .and_then(|(c, m)| (*c == 21).then_some(m))
        };
        let ram = p.ram.is_some();
        let mut gaps = Vec::new();
        if p.json["renderMode"] != json!("none")
            && let Some(m) = material(0)
        {
            gaps.extend(material_gaps(m, false));
            gaps.extend(main_st_gaps(objects, &mut p.json, m, ram));
            if !ram && !plain_streams(r) {
                gaps.push("plainStreams");
            }
        }
        if p.json["trail"].is_object()
            && let Some(m) = material(1)
        {
            gaps.extend(material_gaps(m, true));
        }
        for g in gaps {
            need(&mut p.json, g);
        }
    }
}

/// What a head program that reads the custom stream (`_HGCUSTOMVERTEXSTREAM_ON`) gets from a renderer that does not send it in full.
#[must_use]
pub fn custom_stream_gaps(
    objects: &HashMap<i64, (i32, Value)>,
    renderer: &Value,
) -> Vec<&'static str> {
    let reads = renderer
        .pointer("/m_Materials/0")
        .and_then(get_path_id)
        .and_then(|p| objects.get(&p))
        .is_some_and(|(c, m)| {
            *c == 21 && super::particles::material_keywords(m).contains(&"_HGCUSTOMVERTEXSTREAM_ON")
        });
    if !reads {
        return Vec::new();
    }
    let custom = renderer
        .get("m_UseCustomVertexStreams")
        .and_then(Value::as_bool)
        == Some(true)
        || renderer
            .get("m_UseCustomVertexStreams")
            .and_then(Value::as_i64)
            == Some(1);
    let sent: Vec<i64> = if custom {
        renderer
            .get("m_VertexStreams")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(Value::as_i64).collect())
            .unwrap_or_default()
    } else {
        vec![0, 1, 3, 4]
    };
    let floats: i64 = sent
        .iter()
        .map(|&id| match id {
            4..=7 => 2,
            31..=34 => id - 30,
            35..=38 => id - 34,
            _ => 0,
        })
        .sum();
    let mut gaps = Vec::new();
    if floats < 8 {
        gaps.push("customStreamUnsent");
    }
    if sent.iter().any(|id| (5..=7).contains(id)) {
        gaps.push("uv2Stream");
    }
    gaps
}

/// Unity draws the trail with the renderer's second material.
fn ram_trail(objects: &HashMap<i64, (i32, Value)>, renderer: &Value) -> bool {
    renderer
        .pointer("/m_Materials/1")
        .and_then(get_path_id)
        .and_then(|p| objects.get(&p))
        .and_then(|(c, m)| (*c == 21).then_some(m))
        .and_then(|m| Some((m, m.get("_shaderName").and_then(Value::as_str)?)))
        .is_some_and(|(m, shader)| super::particles::ram_family(objects, m, shader, true))
}

/// The pass of the trail material (the renderer's second material), read as a head's is.
pub fn trail_pass(
    objects: &HashMap<i64, (i32, Value)>,
    renderer: &Value,
) -> Option<super::shader_map::PassState> {
    renderer
        .pointer("/m_Materials/1")
        .and_then(get_path_id)
        .and_then(|p| objects.get(&p))
        .and_then(|(c, m)| (*c == 21).then_some(m))
        .and_then(super::shader_map::material_pass)
}

/// What a Ram-family trail needs that the runtime's trail route does not supply.
fn trail_ram_gaps(
    objects: &HashMap<i64, (i32, Value)>,
    renderer: &Value,
    resolved: bool,
) -> Vec<&'static str> {
    let mut gaps = Vec::new();
    if !resolved {
        gaps.push("trailRamBlock");
    }
    if let Some(m) = renderer
        .pointer("/m_Materials/1")
        .and_then(get_path_id)
        .and_then(|p| objects.get(&p))
        .map(|(_, m)| m)
    {
        if super::particles::material_keywords(m).contains(&"_HGCUSTOMVERTEXSTREAM_ON") {
            gaps.push("trailCustomStream");
        }
        if [
            "_MainTexChannel",
            "_DisturbTexChannel",
            "_DissolvTexChannel",
        ]
        .iter()
        .any(|k| super::particles::mat_float(m, k, 0.0) != 0.0)
        {
            gaps.push("trailChannel");
        }
    }
    gaps
}

/// Trail module switches no trail route of the runtime plays, Ram or plain.
fn trail_module_gaps(ps: &Value) -> Vec<&'static str> {
    let mut gaps = Vec::new();
    let tm = ps.get("TrailModule");
    let flag = |k: &str| {
        tm.and_then(|t| t.get(k))
            .is_some_and(|v| v.as_bool() == Some(true) || v.as_i64().is_some_and(|n| n != 0))
    };
    if flag("sizeAffectsLifetime") {
        gaps.push("trailSizeLifetime");
    }
    if flag("attachRibbonsToTransform")
        && tm.and_then(|t| t.get("mode")).and_then(Value::as_i64) == Some(1)
    {
        gaps.push("ribbonAttach");
    }
    if matches!(
        tm.and_then(|t| t.pointer("/lifetime/minMaxState"))
            .and_then(Value::as_i64),
        Some(1 | 2)
    ) {
        gaps.push("trailLifetimeCurve");
    }
    gaps
}

/// Colour over Lifetime between two gradients keeps the lower one beside the upper, and a Random Color start colour is marked so each particle reads the gradient at a draw of its own, a start colour between two gradients is held; the base export keeps the upper gradient read on the clock.
pub fn story_colour_draws(sys: &mut Value, ps: &Value) {
    let state = |v: Option<&Value>| v.and_then(|g| g.get("minMaxState")).and_then(Value::as_i64);
    let life = module_on(ps, "ColorModule").and_then(|m| m.get("gradient"));
    colour_keys(sys, life);
    if state(life) == Some(3)
        && sys["colorOverLife"]["mode"] == "gradient"
        && let Some(min) = life.and_then(|g| g.get("minGradient"))
    {
        sys["colorOverLife"]["stopsMin"] = json!(super::particles::decode_gradient(min));
        need(sys, "colorTwoGradients");
    }
    if state(ps.pointer("/InitialModule/startColor")) == Some(4)
        && sys["startColor"]["mode"] == "gradient"
    {
        sys["startColor"]["pick"] = json!(true);
        need(sys, "startColorRandom");
    }
    let start = ps.pointer("/InitialModule/startColor");
    if state(start) == Some(3) {
        need(sys, "startTwoGradients");
    }
    if state(start).is_some_and(|s| !(0..=4).contains(&s)) {
        need(sys, "startColorState");
    }
    if gradient_form_held(ps) {
        need(sys, "gradientForm");
    }
    if matches!(state(start), Some(1 | 4))
        && sys["startColor"]["mode"] == "gradient"
        && let Some(tracks) = start
            .and_then(|s| s.get("maxGradient"))
            .and_then(tint_tracks)
    {
        sys["startColor"]["keys"] = tracks;
    }
}

/// Whether a gradient the story export draws has a key count outside 2 to 8, a mode other than 0 or 1, or either field not an integer.
fn gradient_form_held(ps: &Value) -> bool {
    let odd = |g: &Value| {
        let bad =
            |k: &str, ok: fn(i64) -> bool| g.get(k).is_some_and(|v| !v.as_i64().is_some_and(ok));
        bad("m_NumColorKeys", |n| (2..=8).contains(&n))
            || bad("m_NumAlphaKeys", |n| (2..=8).contains(&n))
            || bad("m_Mode", |m| m == 0 || m == 1)
    };
    let read = |mm: Option<&Value>| {
        let Some(mm) = mm else { return false };
        let keys: &[&str] = match mm.get("minMaxState").and_then(Value::as_i64) {
            Some(1 | 4) => &["maxGradient"],
            Some(3) => &["minGradient", "maxGradient"],
            _ => &[],
        };
        keys.iter().filter_map(|k| mm.get(*k)).any(odd)
    };
    let trail = module_on(ps, "TrailModule");
    read(ps.pointer("/InitialModule/startColor"))
        || read(module_on(ps, "ColorModule").and_then(|m| m.get("gradient")))
        || ["colorOverLifetime", "colorOverTrail"]
            .iter()
            .any(|k| read(trail.and_then(|t| t.get(*k))))
}

/// The raw key tracks of Colour over Lifetime (`keys`, `keysMin`), which the renderer's byte table is built from, or a hold: the module's other states (one colour, two colours, a random colour), 13 or more distinct key times in a gradient (the engine's table writes over its own count there), and a Fixed gradient between two.
fn colour_keys(sys: &mut Value, life: Option<&Value>) {
    let Some(life) = life else { return };
    let state = life.get("minMaxState").and_then(Value::as_i64).unwrap_or(0);
    if state != 1 && state != 3 {
        need(sys, "colorState");
        return;
    }
    let fields: &[(&str, &str)] = if state == 3 {
        &[("keys", "maxGradient"), ("keysMin", "minGradient")]
    } else {
        &[("keys", "maxGradient")]
    };
    for (field, key) in fields {
        let Some(tracks) = life.get(*key).and_then(tint_tracks) else {
            need(sys, "colorState");
            continue;
        };
        let mut times: Vec<i64> = ["c", "a"]
            .iter()
            .filter_map(|k| tracks[*k].as_array())
            .flatten()
            .filter_map(|k| k[0].as_i64())
            .collect();
        times.sort_unstable();
        times.dedup();
        if times.len() >= 13 {
            need(sys, "colorKeyTimes");
        }
        if state == 3 && tracks["fixed"] == json!(true) {
            need(sys, "colorFixedPair");
        }
        if sys["colorOverLife"]["mode"] == "gradient" {
            sys["colorOverLife"][*field] = tracks;
        }
    }
}

/// A camera inside the prefab that is rolled about its own view axis: Unity adds that roll to every billboard's turn through an arctangent of its own, which the runtime does not carry.
#[must_use]
pub fn camera_rolled(objects: &HashMap<i64, (i32, Value)>) -> bool {
    let go_tf = go_to_transform(objects);
    objects
        .values()
        .filter(|(cid, _)| *cid == 20)
        .filter_map(|(_, cam)| cam.get("m_GameObject").and_then(get_path_id))
        .any(|go| world_turn(objects, &go_tf, go)[1][0].abs() > 1e-6)
}

/// Size Affects Lifetime multiplies a trail vertex's lifetime by the particle's size in system units: the px one unit of start size became, or a hold where the size is not the start size alone.
fn trail_size_unit(sys: &mut Value, ps: &Value) {
    let on = |v: Option<&Value>| {
        v.is_some_and(|v| v.as_bool() == Some(true) || v.as_i64().is_some_and(|n| n != 0))
    };
    if !on(ps.pointer("/TrailModule/sizeAffectsLifetime")) {
        return;
    }
    let size = ps.pointer("/InitialModule/startSize");
    let state = size
        .and_then(|s| s.get("minMaxState"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let raw = ["scalar", "minScalar"]
        .iter()
        .filter(|k| state == 3 || **k == "scalar")
        .filter_map(|k| size.and_then(|s| s.get(*k)).and_then(Value::as_f64))
        .fold(0.0, |a: f64, b| a.max(b.abs()));
    let live = ["SizeModule", "SizeBySpeedModule"]
        .iter()
        .any(|m| on(ps.pointer(&format!("/{m}/enabled"))))
        || on(ps.pointer("/InitialModule/size3D"))
        || json_max_abs(&sys["noise"]["sizeAmount"]) > 0.0
        || !matches!(state, 0 | 3)
        || raw <= 0.0;
    if live {
        need(sys, "trailSizeLive");
    } else {
        sys["trail"]["sizeUnits"] = json!(raw);
    }
}

fn inverse3(m: [f64; 9]) -> Option<[f64; 9]> {
    let [a, b, c, d, e, f, g, h, i] = m;
    let det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
    (det.abs() > 1e-12).then(|| {
        [
            e * i - f * h,
            c * h - b * i,
            b * f - c * e,
            f * g - d * i,
            a * i - c * g,
            c * d - a * f,
            d * h - e * g,
            b * g - a * h,
            a * e - b * d,
        ]
        .map(|v| v / det)
    })
}

/// The draw order of a sorted system and the threading of a ribbon come out of Unity's particle array, so the runtime keeps that array's order and its single-precision ages and sorts with Unity's sorter. The value is the story camera's near plane, where the depth key starts. A ring buffer rewrites the array in a way the runtime does not play and is held by name.
fn array_order(sys: &mut Value, ps: &Value) {
    sys["arrayOrder"] = json!(STORY_CAMERA_NEAR);
    need(sys, "arrayOrder");
    if ring_buffer(ps) {
        need(sys, "arrayRing");
    }
}

/// Unity's ring buffer mode, 0 (off) by default: on, a full system replaces its oldest particle instead of refusing the birth, and keeps each particle past its lifetime or loops it, sorted or not.
fn ring_buffer(ps: &Value) -> bool {
    ps.get("ringBufferMode")
        .or_else(|| ps.pointer("/InitialModule/ringBufferMode"))
        .and_then(Value::as_i64)
        .is_some_and(|m| m != 0)
}

/// What Unity's trail geometry reads beside the points: the px a unit of trail width takes (the cube root of the scaling mode's three scales), the start size a unit of particle size stands for, the minimum vertex distance in the units of the space the points are laid in with the matrix that takes px there, the story camera, and for a ribbon the width its short-segment test measures against. Switches the strip does not play are held by name.
pub fn trail_joints(
    sys: &mut Value,
    ps: &Value,
    world: &super::mesh::Mat4,
    turn: [[f64; 3]; 3],
    own: [f64; 3],
) {
    if !sys["trail"].is_object() {
        return;
    }
    let tm = &ps["TrailModule"];
    let on = |k: &str| {
        tm.get(k)
            .is_some_and(|v| v.as_bool() == Some(true) || v.as_i64().is_some_and(|n| n != 0))
    };
    let m = world.0;
    let cols: [[f64; 3]; 3] = std::array::from_fn(|j| std::array::from_fn(|i| f64::from(m[i][j])));
    let ppu: [f64; 3] = match ps.get("scalingMode").and_then(Value::as_i64) {
        Some(1) => own.map(|s| s * WORLD_UNIT_PX),
        Some(2) => [WORLD_UNIT_PX; 3],
        _ => std::array::from_fn(|i| (0..3).map(|k| turn[k][i] * cols[i][k]).sum()),
    };
    let width = (ppu[0] * ppu[1] * ppu[2]).abs().cbrt();
    let ribbon = sys["trail"]["mode"] == json!("ribbon");
    let sized = sys["trail"]["sizeAffectsWidth"] != json!(false);
    let size = ps.pointer("/InitialModule/startSize");
    let state = size
        .and_then(|s| s.get("minMaxState"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let raw = ["scalar", "minScalar"]
        .iter()
        .filter(|k| state == 3 || **k == "scalar")
        .filter_map(|k| size.and_then(|s| s.get(*k)).and_then(Value::as_f64))
        .fold(0.0, f64::max);
    let far = on("worldSpace") && !world_simulation(ps);
    let authored = tm
        .get("minVertexDistance")
        .and_then(Value::as_f64)
        .unwrap_or(0.0);
    let mut joints = json!({ "width": width, "min": authored, "far": far || world_simulation(ps), "cam": CAMERA_PX, "unit": WORLD_UNIT_PX });
    if sized {
        joints["sizeUnits"] = json!(raw);
    }
    if ribbon {
        let peak = tm
            .pointer("/widthOverTrail/scalar")
            .and_then(Value::as_f64)
            .unwrap_or(1.0);
        joints["full"] = json!(2.0 * width * peak * if sized { raw } else { 1.0 });
    }
    sys["trail"]["joints"] = joints;
    need(sys, "trailJoints");
    for (field, key) in [("life", "colorOverLifetime"), ("band", "colorOverTrail")] {
        match tm.get(key).map(trail_tint) {
            Some(Some(v)) => sys["trail"]["joints"][field] = v,
            Some(None) => need(sys, "trailTintState"),
            None => {}
        }
    }
    if sys["trail"]["inheritParticleColor"] == json!(true) {
        match trail_own(ps) {
            Some(v) => sys["trail"]["joints"]["own"] = v,
            None => need(sys, "trailOwnState"),
        }
    }
    let three = ps
        .pointer("/InitialModule/size3D")
        .is_some_and(|v| v.as_bool() == Some(true) || v.as_i64() == Some(1));
    if sized && (three || raw <= 0.0) {
        need(sys, "trailSize3D");
    }
    if on("generateLightingData") {
        need(sys, "trailLighting");
    }
    if ribbon && on("splitSubEmitterRibbons") {
        need(sys, "ribbonSplit");
    }
    if ribbon {
        array_order(sys, ps);
    } else if !sys["arrayOrder"].is_null() && sys["trail"]["dieWithParticles"] == json!(false) {
        need(sys, "arrayOutlive");
    }
    if far && sys["trail"]["dieWithParticles"] == json!(false) {
        need(sys, "trailWorldOutlive");
    }
}

/// A trail gradient as Unity's trail job reads it: a constant colour, or a gradient's colour keys `[time, r, g, b]` and alpha keys `[time, a]` with the times on their 16-bit grid, marked `fixed` in Fixed mode. None for the states the strip does not play: two colours, two gradients, a random colour.
fn trail_tint(g: &Value) -> Option<Value> {
    let rgba =
        |c: &Value| ["r", "g", "b", "a"].map(|k| c.get(k).and_then(Value::as_f64).unwrap_or(1.0));
    match g.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
        0 => Some(json!({ "color": rgba(g.get("maxColor")?) })),
        1 => tint_tracks(g.get("maxGradient")?),
        _ => None,
    }
}

fn tint_tracks(m: &Value) -> Option<Value> {
    let rgba =
        |c: &Value| ["r", "g", "b", "a"].map(|k| c.get(k).and_then(Value::as_f64).unwrap_or(1.0));
    let mode = m.get("m_Mode").and_then(Value::as_i64).unwrap_or(0);
    if mode != 0 && mode != 1 {
        return None;
    }
    let count = |k: &str| m.get(k).and_then(Value::as_i64).unwrap_or(2).clamp(0, 8);
    let time = |k: &str, i: i64| {
        m.get(format!("{k}{i}"))
            .and_then(Value::as_i64)
            .unwrap_or(0)
    };
    let key = |i: i64| rgba(m.get(format!("key{i}")).unwrap_or(&Value::Null));
    let c: Vec<Value> = (0..count("m_NumColorKeys"))
        .map(|i| {
            let k = key(i);
            json!([time("ctime", i), k[0], k[1], k[2]])
        })
        .collect();
    let a: Vec<Value> = (0..count("m_NumAlphaKeys"))
        .map(|i| json!([time("atime", i), key(i)[3]]))
        .collect();
    let mut tracks = json!({ "c": c, "a": a });
    if mode == 1 {
        tracks["fixed"] = json!(true);
    }
    Some(tracks)
}

/// The particle colour a trail inherits, as Unity holds it in bytes. `start` is the start colour: a constant, two colours (`lo` and `color`) mixed at the particle's draw, or a blended gradient read at that draw (`pick`). `life` is Colour over Lifetime when the module is on. None for what the strip does not play: a start gradient on the clock, two gradients, a Colour over Lifetime that is not one constant or one gradient, Colour by Speed.
fn trail_own(ps: &Value) -> Option<Value> {
    let rgba =
        |c: &Value| ["r", "g", "b", "a"].map(|k| c.get(k).and_then(Value::as_f64).unwrap_or(1.0));
    let start = ps.pointer("/InitialModule/startColor")?;
    let keys = match start
        .get("minMaxState")
        .and_then(Value::as_i64)
        .unwrap_or(0)
    {
        0 => json!({ "color": rgba(start.get("maxColor")?) }),
        2 => json!({ "lo": rgba(start.get("minColor")?), "color": rgba(start.get("maxColor")?) }),
        4 => {
            let mut v = tint_tracks(start.get("maxGradient")?)?;
            v["pick"] = json!(true);
            v
        }
        _ => return None,
    };
    if module_on(ps, "ColorBySpeedModule").is_some() {
        return None;
    }
    let mut own = json!({ "start": keys });
    if let Some(m) = module_on(ps, "ColorModule") {
        own["life"] = trail_tint(m.get("gradient")?)?;
    }
    Some(own)
}

fn scalar_span(v: &Value) -> (f64, f64) {
    match v {
        Value::Number(n) => {
            let x = n.as_f64().unwrap_or(0.0);
            (x, x)
        }
        Value::Object(o) => o
            .iter()
            .filter(|(k, _)| !matches!(k.as_str(), "t" | "mode" | "k"))
            .map(|(_, x)| scalar_span(x))
            .fold((f64::MAX, f64::MIN), |a, b| (a.0.min(b.0), a.1.max(b.1))),
        Value::Array(a) => a
            .iter()
            .map(scalar_span)
            .fold((f64::MAX, f64::MIN), |a, b| (a.0.min(b.0), a.1.max(b.1))),
        _ => (f64::MAX, f64::MIN),
    }
}

/// Unity keys a Local system's depth sort in the system's own frame through the inverse of its matrix. Where the matrix, scaled to unit mean columns, has no determinant the runtime builds no such frame, and the system is held.
pub fn array_flat(meta: &mut Value) {
    for sys in meta["systems"].as_array_mut().into_iter().flatten() {
        let depth_sort = matches!(sys["sortMode"].as_i64(), Some(1 | 4));
        if sys["arrayOrder"].is_null() || !depth_sort || sys["depth"]["world"] != json!(false) {
            continue;
        }
        let lin: Vec<f64> = sys["spawn3"]["lin"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_f64)
            .collect();
        if lin.len() != 9 {
            continue;
        }
        let mean = lin.iter().map(|v| v * v).sum::<f64>() / 3.0;
        if mean < 1e-30 {
            continue;
        }
        let m: Vec<f64> = lin.iter().map(|v| v / mean.sqrt()).collect();
        let det = m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6])
            + m[2] * (m[3] * m[7] - m[4] * m[6]);
        if det.abs() <= 2e-6 {
            need(sys, "arrayFlat");
        }
    }
}

/// Unity's start routine kills a newborn that is past its lifetime after the share of the step it was born in, and overwrites it with the last lane of the batch padded to four: an extra particle the runtime does not make. A batch of one leaves nothing either way. Held where a system whose order is kept can lose a newborn in a batch of two or more: a lifetime that can fall below its longest step while the rate or a burst can bear two.
pub fn array_stillborn(meta: &mut Value) {
    for sys in meta["systems"].as_array_mut().into_iter().flatten() {
        if sys["arrayOrder"].is_null() {
            continue;
        }
        let speed = sys["simSpeed"].as_f64().unwrap_or(1.0).abs();
        let warm = sys["prewarmSec"]
            .as_f64()
            .filter(|_| sys["prewarm"] == json!(true));
        let coarse = warm.map_or(0.0, |w| {
            if w > 10.0 {
                1.0
            } else if w > 5.0 {
                0.2
            } else {
                f64::from(0.033_333_3_f32)
            }
        });
        let step = (speed / STORY_FRAME_HZ).max(coarse);
        let duration = sys["duration"].as_f64().unwrap_or(0.0).max(1e-6);
        let life = &sys["lifetime"];
        let short: Vec<f64> = match life["curve"].as_array() {
            Some(keys) if life["mode"] == json!("curve") => (0..=64)
                .map(|i| f64::from(i) / 64.0)
                .filter(|t| {
                    let at = |k: &Value, f: &str| k[f].as_f64().unwrap_or(0.0);
                    let hi = keys
                        .iter()
                        .position(|k| at(k, "t") >= *t)
                        .unwrap_or(keys.len() - 1);
                    let (a, b) = (&keys[hi.saturating_sub(1)], &keys[hi]);
                    let w = at(b, "t") - at(a, "t");
                    let f = if w > 0.0 {
                        ((t - at(a, "t")) / w).clamp(0.0, 1.0)
                    } else {
                        1.0
                    };
                    at(a, "v") + (at(b, "v") - at(a, "v")) * f < step
                })
                .collect(),
            _ if scalar_span(life).0 < step => vec![0.0, 1.0],
            _ => vec![],
        };
        let Some((from, to)) = short.first().zip(short.last()) else {
            continue;
        };
        let (from, to) = (
            (from - 1.0 / 64.0) * duration - step,
            (to + 1.0 / 64.0) * duration,
        );
        let whole = sys["lifetime"]["mode"] != json!("curve");
        let rate = scalar_span(&sys["emission"]["rate"]).1.max(0.0);
        let burst = sys["emission"]["bursts"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|b| whole || b["t"].as_f64().is_some_and(|t| (from..=to).contains(&t)))
            .map(|b| b["count"].as_f64().unwrap_or(0.0))
            .fold(0.0, f64::max);
        if rate * step >= 1.0 || burst >= 2.0 || (burst >= 1.0 && rate > 0.0) || coarse > 0.1 {
            need(sys, "arrayStillborn");
        }
    }
}

/// The time manager's Maximum Particle Timestep in the player's settings.
pub const PARTICLE_STEP: f32 = 0.033_333_3;

/// What a pre-roll of `sec` leaves for the first frame, the reader's `storyWarmSteps` at speed 1: steps of a second, or of a fifth of a second, or of the system's duration where that is shorter, while more than ten or five seconds are owed, and of the particle step after. None for a duration under the 0.05 s the count's own test asks of a system.
#[must_use]
pub fn warm_leftover(sec: f64, duration: f64) -> Option<f32> {
    if duration.partial_cmp(&0.05) == Some(std::cmp::Ordering::Less) || duration.is_nan() {
        return None;
    }
    let mut left = sec as f32;
    let mut step = PARTICLE_STEP;
    while left >= step {
        let coarse = if left > 10.0 {
            1.0_f32
        } else if left > 5.0 {
            0.2
        } else {
            0.0
        };
        step = if coarse == 0.0 {
            left.min(PARTICLE_STEP)
        } else if step > coarse {
            step
        } else {
            duration.min(f64::from(coarse)) as f32
        };
        left -= step;
    }
    Some(left)
}

/// A parent pre-rolled past five seconds still steps its child as Unity does when the child's start lifetime scalar is five seconds or less: a command bears nothing while the parent owes that lifetime or more, so every birth falls where both step by the particle step, and the leftover plus a frame must stay under one.
#[must_use]
pub fn born_in_fine_steps(sec: f64, duration: f64, life: f64) -> bool {
    (sec as f32) > 5.0
        && (life as f32) <= 5.0
        && warm_leftover(sec, duration)
            .is_some_and(|left| f64::from(left) + 1.0 / STORY_FRAME_HZ < f64::from(PARTICLE_STEP))
}

/// Whether stepping a child with its parent is Unity's own catch-up of its newborns: the parent owes five seconds or less of pre-roll, and a frame with the pre-roll's leftover stays under a fixed step. The frame is the game's own at 60 a second, whatever rate the reader steps at.
#[must_use]
pub fn steps_with_parent(warm: Option<f64>, speed: f64) -> bool {
    let fixed = PARTICLE_STEP;
    let pace = speed as f32;
    let mut owed = warm.map_or(0.0, |w| (w as f32 / pace.max(0.001)) * pace);
    if owed > 5.0 {
        return false;
    }
    while owed >= fixed {
        owed -= fixed;
    }
    f64::from(owed) + speed / STORY_FRAME_HZ < f64::from(fixed)
}

/// Unity simulates a sub-emitter's newborn for the time its parent still owes, in fixed steps of the child's own choosing. The runtime steps a child with its parent, which is the same thing while the parent owes five seconds or less at the child's speed and a frame with the pre-roll's leftover stays under a fixed step; a child outside that is held, and so is a child's child under a pre-rolled system.
pub fn sub_catch_up(meta: &mut Value) {
    let mut held = Vec::new();
    let mut nested = Vec::new();
    let systems = meta["systems"].as_array().map_or(&[][..], Vec::as_slice);
    let kids = |s: &Value| -> Vec<usize> {
        let ids = s["subLinks"].as_array().into_iter().flatten();
        ids.filter(|l| l["childId"].is_i64())
            .filter_map(|l| systems.iter().position(|c| c["subId"] == l["childId"]))
            .collect()
    };
    let speed_of = |s: &Value| s["simSpeed"].as_f64().unwrap_or(1.0);
    for parent in systems {
        let speed = speed_of(parent);
        let warm = parent["prewarmSec"]
            .as_f64()
            .filter(|_| parent["prewarm"] == json!(true));
        let apart = !steps_with_parent(warm, speed);
        for k in kids(parent) {
            nested.extend(kids(&systems[k]));
            if apart || (warm.is_some() && speed_of(&systems[k]) != speed) {
                held.push(k);
            }
            if warm.is_some() {
                held.extend(kids(&systems[k]));
            }
        }
    }
    for k in held {
        need(&mut meta["systems"][k], "subEmitterCatchUp");
    }
    for k in nested {
        need(&mut meta["systems"][k], "subEmitterNested");
    }
}

/// Once every pass has scaled the start size: the px one unit of it became, for the trail lifetime that follows the size.
pub fn trail_size_px(meta: &mut Value) {
    for sys in meta["systems"].as_array_mut().into_iter().flatten() {
        if sys["trail"]["joints"].is_object() {
            let px = json_max_abs(&sys["startSize"]);
            let lin: Vec<f64> = sys["spawn3"]["lin"]
                .as_array()
                .map(|a| a.iter().filter_map(Value::as_f64).collect())
                .unwrap_or_default();
            if let Some(j) = sys["trail"]["joints"].as_object_mut() {
                if let Some(raw) = j
                    .remove("sizeUnits")
                    .and_then(|v| v.as_f64())
                    .filter(|r| *r > 0.0)
                {
                    j.insert("size".into(), json!(px / raw));
                }
                let far = j.remove("far") == Some(json!(true));
                let flat = j
                    .get("size")
                    .or_else(|| j.get("width"))
                    .and_then(Value::as_f64)
                    .filter(|u| *u > 0.0)
                    .unwrap_or(WORLD_UNIT_PX);
                let unit = if far { WORLD_UNIT_PX } else { flat };
                let inv = match <[f64; 9]>::try_from(lin) {
                    Ok(m) if !far => inverse3(m),
                    _ => None,
                }
                .unwrap_or([
                    1.0 / unit,
                    0.0,
                    0.0,
                    0.0,
                    1.0 / unit,
                    0.0,
                    0.0,
                    0.0,
                    1.0 / unit,
                ]);
                j.insert("inv".into(), json!(inv));
            }
        }
        let Some(raw) = sys["trail"]["sizeUnits"].as_f64() else {
            continue;
        };
        let px = json_max_abs(&sys["startSize"]);
        if let Some(t) = sys["trail"].as_object_mut() {
            t.remove("sizeUnits");
            t.insert("sizeLifetime".into(), json!(px / raw));
        }
    }
}

/// A `Disturb Anchor` / `Disturb Origin` `_MainTex` is the picture drawn (the disturb map only offsets it), never a discardable flow input.
fn anchor_program(objects: &HashMap<i64, (i32, Value)>, renderer: &Value) -> bool {
    renderer
        .pointer("/m_Materials/0")
        .and_then(get_path_id)
        .and_then(|p| objects.get(&p))
        .and_then(|(c, m)| (*c == 21).then_some(m))
        .and_then(|m| m.get("_shaderName").and_then(Value::as_str))
        .and_then(super::avg_mesh::Family::of)
        .is_some_and(|f| matches!(f, super::avg_mesh::Family::Anchor { .. }))
}

const NOISE_STRENGTHS: [&str; 4] = [
    "/noise/strength",
    "/noise/strengthY",
    "/noise/strengthCurve",
    "/noise/strengthYCurve",
];

/// Unity's `NoiseModule` scales its position displacement by `positionAmount` (default 1) on both axes.
pub fn fold_noise_amounts(sys: &mut Value, ps: &Value) {
    let Some(nm) = module_on(ps, "NoiseModule") else {
        return;
    };
    if sys.get("noise").is_none_or(Value::is_null) {
        return;
    }
    let amount = nm.get("positionAmount").map_or(1.0, minmax_repr);
    if (amount - 1.0).abs() > 1e-9 {
        for key in NOISE_STRENGTHS {
            if let Some(v) = sys.pointer_mut(key) {
                scale_mm(v, amount);
            }
        }
    }
}

/// The max endpoint, as the collector flattens a `MinMaxCurve`.
fn minmax_repr(v: &Value) -> f64 {
    let scalar = v.get("scalar").and_then(Value::as_f64).unwrap_or(0.0);
    match v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
        1 | 2 => {
            let curve = v.get("maxCurve").unwrap_or(&Value::Null);
            let peak = (0..=LIFE_SAMPLES)
                .map(|i| eval_curve(curve, f64::from(i) / f64::from(LIFE_SAMPLES)))
                .fold(
                    f64::NEG_INFINITY,
                    |a, b| if b.abs() > a.abs() { b } else { a },
                );
            if peak.is_finite() {
                scalar * peak
            } else {
                scalar
            }
        }
        _ => scalar,
    }
}

/// Path id of Unity's built-in `Plane` primitive in `unity default resources`.
pub const UNITY_BUILTIN_PLANE_PATH_ID: i64 = 10209;

fn mm_max_abs(v: Option<&Value>) -> f64 {
    v.map_or(0.0, |v| {
        let s = v.get("scalar").and_then(Value::as_f64).unwrap_or(0.0).abs();
        match v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
            3 => s.max(
                v.get("minScalar")
                    .and_then(Value::as_f64)
                    .unwrap_or(0.0)
                    .abs(),
            ),
            1 | 2 => s * minmax_repr(v).abs().max(1.0),
            _ => s,
        }
    })
}

/// The built-in `Plane` ships in no bundle: 10 x 10 units in XZ, normal +Y, `uv = ((5 - x) / 10, (5 - z) / 10)`; `alignFrame` and the particle's turn pose it.
pub fn bake_builtin_plane(sys: &mut Value, renderer: &Value, has_ram: bool) {
    if sys["renderMode"].as_str() != Some("mesh") || sys.get("mesh").is_some_and(|m| !m.is_null()) {
        return;
    }
    let mesh_ref = renderer.get("m_Mesh");
    let external = mesh_ref
        .and_then(|m| m.get("m_FileID"))
        .and_then(Value::as_i64)
        .is_some_and(|f| f != 0);
    if !external || mesh_ref.and_then(get_path_id) != Some(UNITY_BUILTIN_PLANE_PATH_ID) {
        return;
    }
    let carried = has_ram || sys["displayTex"] == json!(true);
    if !carried
        || !matches!(
            renderer.get("m_RenderAlignment").and_then(Value::as_i64),
            Some(0..=2) | None
        )
    {
        return;
    }
    let corners = [[-5.0, -5.0], [5.0, -5.0], [5.0, 5.0], [-5.0, 5.0]];
    let pos: Vec<f64> = corners.iter().flat_map(|c| [c[0], 0.0]).collect();
    let z: Vec<f64> = corners.iter().map(|c| c[1]).collect();
    let uv: Vec<f64> = corners
        .iter()
        .flat_map(|c| [(5.0 - c[0]) / 10.0, (5.0 - c[1]) / 10.0])
        .collect();
    sys["mesh"] = json!({ "pos": pos, "z": z, "uv": uv, "idx": [0, 1, 2, 0, 2, 3] });
    sys["builtinPlane"] = json!(true);
}

/// A `SubModule` entry: the child carries the need, the parent the link.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SubEmitterNote {
    pub parent: String,
    pub child: String,
    pub kind: &'static str,
}

impl std::fmt::Display for SubEmitterNote {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} <- {} {} need: {SUB_NEED}",
            self.child, self.parent, self.kind
        )
    }
}

pub const SUB_NEED: &str = "subEmitter";

/// Past this much owed time Unity steps a system a fifth of a second or a second at a go.
pub const PREWARM_FINE_SEC: f64 = 5.0;

/// A start delay's two ends in the system's own seconds: a random delay lies between the two constants, whichever is the larger.
#[must_use]
pub fn start_delay_ends(ps: &Value) -> (f64, f64) {
    let sd = ps.get("startDelay");
    let at = |k: &str| {
        sd.and_then(|s| s.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .max(0.0)
    };
    let top = at("scalar");
    if sd
        .and_then(|s| s.get("minMaxState"))
        .and_then(Value::as_i64)
        == Some(3)
    {
        let low = at("minScalar");
        (low.min(top), low.max(top))
    } else {
        (top, top)
    }
}

/// The speed the runtime steps a system at: `simulationSpeed` where the export carries it.
#[must_use]
pub fn carried_sim_speed(ps: &Value) -> f64 {
    let s = ps
        .get("simulationSpeed")
        .and_then(Value::as_f64)
        .unwrap_or(1.0);
    if (s - 1.0).abs() > 1e-3 && s > 0.0 {
        s
    } else {
        1.0
    }
}

/// Unity counts a start delay down in the system's scaled time, so it ends after delay / speed real seconds.
#[must_use]
pub fn start_delay_span(ps: &Value) -> (f64, f64) {
    let (low, top) = start_delay_ends(ps);
    let speed = carried_sim_speed(ps);
    (low / speed, top / speed)
}

/// Unity keeps an emission remainder per parent particle for a parent's first two Birth links only.
pub const STORED_REMAINDERS: usize = 2;

/// A link after an empty `SubModule` entry: whether the engine's list keeps the hole (and so which links keep their remainder) was not read.
pub const SUB_HOLE_NEED: &str = "subEmitterHole";

fn remainder_read(ps: &Value) -> bool {
    mm_set(ps.pointer("/EmissionModule/rateOverTime"))
        || mm_set(ps.pointer("/EmissionModule/rateOverDistance"))
}

/// A later link's remainder is rebuilt each step from the particle's clock at the scalars of the child's rate over time and over distance (per px here); a rate between two values has no single scalar.
#[must_use]
pub fn sub_tally(ps: &Value) -> Option<[f64; 2]> {
    let scalar = |k: &str| {
        let c = ps.pointer(&format!("/EmissionModule/{k}"))?;
        matches!(c.get("minMaxState").and_then(Value::as_i64), Some(0 | 1))
            .then(|| c.get("scalar").and_then(Value::as_f64))
            .flatten()
    };
    Some([
        scalar("rateOverTime")?,
        scalar("rateOverDistance")? * SKELETON_SCALE,
    ])
}

/// A sub-emitter's delay runs on the parent particle's age, unscaled by the child's own speed. Between two constants, `subDelay` keeps them in Unity's order, `minScalar` then `scalar`, whichever is larger: the parent particle's delay word lands on the first at 0.
pub fn parent_clock_delay(child: &mut Value, ps: &Value) {
    let (low, top) = start_delay_ends(ps);
    let gate = (child["delay"].as_f64().unwrap_or(0.0) - start_delay_span(ps).1).max(0.0);
    let raw = |k: &str| {
        ps.get("startDelay")
            .and_then(|s| s.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
    };
    let Some(o) = child.as_object_mut() else {
        return;
    };
    o.remove("delay");
    o.remove("delayMin");
    o.remove("subDelay");
    if gate + top > 0.0 {
        o.insert("delay".into(), json!(gate + top));
    }
    if low < top {
        o.insert("delayMin".into(), json!(gate + low));
        if gate == 0.0 {
            o.insert("subDelay".into(), json!([raw("minScalar"), raw("scalar")]));
        }
        need(child, "emitDraws");
    }
}

/// Unity never plays a system listed in a live `SubModule` on its own: it emits only from the parent's particles. The parent lists each link by the child's `subId`; a child is held when its parent is not exported, when two parents share it, when the link is not a plain Birth, or when it has a shape or a start speed and no frame to turn along the parent particle's velocity.
pub fn hold_sub_emitters(
    objects: &HashMap<i64, (i32, Value)>,
    particles: &mut [ParticleData],
) -> Vec<SubEmitterNote> {
    let mut notes = Vec::new();
    let mut ids: HashMap<i64, usize> = HashMap::new();
    let mut parents: Vec<(i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, ps))| *cid == 198 && module_on(ps, "SubModule").is_some())
        .map(|(pid, (_, ps))| (*pid, ps))
        .collect();
    parents.sort_unstable_by_key(|(pid, _)| *pid);
    for (_, ps) in parents {
        let Some(pgo) = ps.get("m_GameObject").and_then(get_path_id) else {
            continue;
        };
        let parent_name = go_name(objects, pgo);
        let mut entry = 0usize;
        let mut hole = false;
        for sub in ps
            .pointer("/SubModule/subEmitters")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let kind = match sub.get("type").and_then(Value::as_i64) {
                Some(0) => "birth",
                Some(1) => "collision",
                Some(2) => "death",
                Some(3) => "trigger",
                _ => "manual",
            };
            let Some((cgo, cps)) = sub
                .get("emitter")
                .and_then(get_path_id)
                .filter(|&p| p != 0)
                .and_then(|p| objects.get(&p))
                .filter(|(cid, _)| *cid == 198)
                .and_then(|(_, cps)| Some((cps.get("m_GameObject").and_then(get_path_id)?, cps)))
            else {
                hole = true;
                continue;
            };
            let child_name = go_name(objects, cgo);
            let link = entry;
            entry += 1;
            let played = particles.iter().any(|p| p.go_pid == pgo);
            let inherit = sub.get("properties").and_then(Value::as_i64).unwrap_or(0);
            let id = ids.len();
            let id = *ids.entry(cgo).or_insert(id);
            for child in particles.iter_mut().filter(|p| p.go_pid == cgo) {
                if !child.json["subEmitterOf"].is_null() {
                    need(&mut child.json, "subEmitterShared");
                }
                child.json["subEmitterOf"] = json!(parent_name);
                if !child.json["arrayOrder"].is_null() {
                    need(&mut child.json, "arrayChild");
                }
                child.json["subId"] = json!(id);
                parent_clock_delay(&mut child.json, cps);
                if let Some(life) = cps.pointer("/InitialModule/startLifetime/scalar") {
                    child.json["subLife"] = life.clone();
                }
                if link >= STORED_REMAINDERS {
                    match sub_tally(cps) {
                        Some(t) => child.json["subTally"] = json!(t),
                        None => need(&mut child.json, "subEmitterTally"),
                    }
                }
                if hole && remainder_read(cps) {
                    need(&mut child.json, SUB_HOLE_NEED);
                }
                need(&mut child.json, SUB_NEED);
                if !played {
                    need(&mut child.json, "subEmitterOrphan");
                }
                if kind != "birth" || inherit != 0 {
                    need(&mut child.json, "subEmitterKind");
                }
                if child.json["spawn3"].is_null()
                    && (child.json["shape"]["type"].as_str().unwrap_or("none") != "none"
                        || json_max_abs(&child.json["startSpeed"]) > 1e-9)
                {
                    need(&mut child.json, "subEmitterFlat");
                }
            }
            for parent in particles.iter_mut().filter(|p| p.go_pid == pgo) {
                let list = &mut parent.json["subLinks"];
                if !list.is_array() {
                    *list = json!([]);
                }
                if let Some(a) = list.as_array_mut() {
                    a.push(json!({
                        "child": child_name,
                        "childId": id,
                        "type": kind,
                        "probability": sub.get("emitProbability").and_then(Value::as_f64).unwrap_or(1.0),
                        "inherit": inherit,
                    }));
                }
            }
            notes.push(SubEmitterNote {
                parent: parent_name.clone(),
                child: child_name,
                kind,
            });
        }
    }
    notes
}

fn unit_axes(world: &super::mesh::Mat4) -> [[f64; 3]; 3] {
    let m = world.0;
    std::array::from_fn(|j| {
        let c = [f64::from(m[0][j]), f64::from(m[1][j]), f64::from(m[2][j])];
        let n = c[0].hypot(c[1]).hypot(c[2]);
        if n > 1e-12 {
            [c[0] / n, c[1] / n, c[2] / n]
        } else {
            [0.0; 3]
        }
    })
}

/// Carries a table's keys through an affine change of its values.
pub fn retune(points: &mut Value, f: &dyn Fn(f64) -> f64) {
    let Some(k) = points.get_mut(0).and_then(|p| p.get_mut("k")) else {
        return;
    };
    let (zero, gain) = (f(0.0), f(1.0) - f(0.0));
    let num = |v: &Value, d: f64| v.as_f64().unwrap_or(d);
    if k.get("b").is_some() {
        for cell in k["b"].as_array_mut().into_iter().flatten() {
            for v in cell.as_array_mut().into_iter().flatten() {
                *v = json!(num(v, 0.0) * gain);
            }
        }
        return;
    }
    let (m, a) = (num(&k["m"], 1.0), num(&k["a"], 0.0));
    k["m"] = json!(m * gain);
    if a * gain + zero != 0.0 || k.get("a").is_some() {
        k["a"] = json!(a * gain + zero);
    }
}

fn offset_mm(v: &mut Value, d: f64) {
    let add = |x: &mut Value| {
        if let Some(f) = x.as_f64() {
            *x = json!(f + d);
        }
    };
    let add_curve = |c: &mut Value| {
        if let Some(pts) = c.as_array_mut() {
            for p in pts {
                if let Some(v) = p.get_mut("v") {
                    add(v);
                }
            }
        }
        retune(c, &|x| x + d);
    };
    if v.is_number() {
        add(v);
        return;
    }
    match v.get("mode").and_then(Value::as_str) {
        Some("const") => v.get_mut("v").into_iter().for_each(add),
        Some("range") => {
            for key in ["min", "max"] {
                v.get_mut(key).into_iter().for_each(add);
            }
        }
        Some("curve") => v.get_mut("curve").into_iter().for_each(add_curve),
        Some("rangeCurve") => {
            for key in ["min", "max"] {
                v.get_mut(key).into_iter().for_each(add_curve);
            }
        }
        _ => {}
    }
}

/// Whether a transform's x and y axes stay perpendicular and unmirrored on screen: a turn and two sizes then say all of a Local-aligned quad.
#[must_use]
pub fn folds_flat(world: &super::mesh::Mat4) -> bool {
    let [u, v, _] = unit_axes(world);
    let (cross, dot) = (u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]);
    u[0].hypot(u[1]) > 1e-9 && cross > -1e-9 && dot.abs() < 1e-6
}

/// Whether a fold would lean out of the screen plane under a scale that is not one number: two sizes cannot carry that scale, so the quad keeps its frame.
#[must_use]
pub fn fold_leans_uneven(
    ps: &Value,
    world: &super::mesh::Mat4,
    turn: [[f64; 3]; 3],
    own: [f64; 3],
) -> bool {
    let [u, v, _] = unit_axes(world);
    let (fu, fv) = (u[0].hypot(u[1]), v[0].hypot(v[1]));
    let flat = (fu - 1.0).abs() <= 1e-6 && (fv - fu).abs() <= 1e-6;
    !flat
        && scale_ratio(ps, world, turn, own)
            .is_some_and(|r| r.iter().any(|v| (v - 1.0).abs() > 1e-6))
}

/// Unity draws each axis of a 3D Start Size on its own: the flag tells the runtime, and a drawn x size without a y size gets one to draw.
pub fn story_size3(sys: &mut Value, ps: &Value) {
    if !flag(ps.get("InitialModule"), "size3D") {
        return;
    }
    sys["startSize3"] = json!(true);
    let drawn = matches!(
        sys["startSize"]["mode"].as_str(),
        Some("range" | "rangeCurve")
    );
    if drawn && sys.get("startSizeY").is_none_or(Value::is_null) {
        sys["startSizeY"] = sys["startSize"].clone();
    }
}

/// A culled renderer whose transform chain mirrors (an odd count of negative scale components, Unity's odd-negative-scale transform) flips the client's winding flag by a rule not run.
pub const CULL_MIRROR_NEED: &str = "cullMirror";

/// A culled renderer the reader draws as quads, which it cannot cull face by face.
pub const CULL_QUAD_NEED: &str = "cullQuad";

/// Whether the transforms from `go` up to its root mirror: an odd count of negative scale components among them.
#[must_use]
pub fn chain_mirrors(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> bool {
    turn_chain(objects, go_tf, go)
        .iter()
        .flat_map(|n| n[4..7].iter())
        .filter(|s| **s < 0.0)
        .count()
        % 2
        == 1
}

/// Holds a culled head the reader does not draw as a mesh, unless it is a Cull Back quad that always faces the camera.
pub fn settle_cull_faces(meta: &mut Value) {
    let set = |v: &Value| !(v.is_null() || *v == json!(false) || *v == json!(0) || *v == json!(""));
    for s in meta["systems"].as_array_mut().into_iter().flatten() {
        let cull = s["cull"].as_i64().unwrap_or(0);
        if s["renderMode"] == json!("mesh") || !matches!(cull, 1 | 2) {
            continue;
        }
        let turned = [
            "alignFrame",
            "alignLocal",
            "alignVelocity",
            "foldFrame",
            "startRotation3",
            "rotOverLife3",
            "turn3D",
        ]
        .iter()
        .any(|k| set(&s[*k]))
            || set(&s["cue"]["localQuad"]);
        if cull == 1 || s["renderMode"] != json!("billboard") || turned {
            need(s, CULL_QUAD_NEED);
        }
    }
}

/// A transform's chain as the engine composes it, own first and the root last: each local rotation `(x, y, z, w)`, then the local scale.
#[must_use]
pub fn turn_chain(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> Vec<[f64; 7]> {
    let mut out = Vec::new();
    let mut cur = go_tf.get(&go).copied();
    for _ in 0..256 {
        let Some((4, tf)) = cur.and_then(|t| objects.get(&t)) else {
            break;
        };
        let c = |field: &str, k: &str, d: f64| {
            tf.get(field)
                .and_then(|r| r.get(k))
                .and_then(Value::as_f64)
                .unwrap_or(d)
        };
        out.push([
            c("m_LocalRotation", "x", 0.0),
            c("m_LocalRotation", "y", 0.0),
            c("m_LocalRotation", "z", 0.0),
            c("m_LocalRotation", "w", 1.0),
            c("m_LocalScale", "x", 1.0),
            c("m_LocalScale", "y", 1.0),
            c("m_LocalScale", "z", 1.0),
        ]);
        cur = tf.get("m_Father").and_then(get_path_id).filter(|&f| f != 0);
    }
    out
}

/// Whether the fold keeps Unity's product `frame . turn . corner` for a flat Local quad: its two axes are as long on screen, so the turn passes through the sizes, or the particle never turns.
#[must_use]
pub fn fold_keeps(sys: &Value, world: &super::mesh::Mat4) -> bool {
    let [u, v, _] = unit_axes(world);
    let (fu, fv) = (u[0].hypot(u[1]), v[0].hypot(v[1]));
    let still = |k: &str| json_max_abs(&sys[k]) <= 1e-9;
    (fv - fu).abs() <= 1e-6 || (still("startRotation") && still("rotOverLifeDegPerSec"))
}

/// A Local-aligned billboard (`m_RenderAlignment` 2) lies in its transform's x-y plane, so it turns and foreshortens with the transform.
pub fn fold_local_quad(sys: &mut Value, world: &super::mesh::Mat4) {
    if sys["renderMode"].as_str() != Some("billboard") {
        return;
    }
    let [u, v, _] = unit_axes(world);
    let (fu, fv) = (u[0].hypot(u[1]), v[0].hypot(v[1]));
    if fu < 1e-9 {
        return;
    }
    let angle = u[1].atan2(u[0]).to_degrees();
    if angle.abs() > 1e-6 {
        match sys.get_mut("startRotation") {
            Some(r) if !r.is_null() => offset_mm(r, angle),
            _ => sys["startRotation"] = json!({ "mode": "const", "v": angle }),
        }
    }
    if (fu - 1.0).abs() <= 1e-6 && (fv - fu).abs() <= 1e-6 {
        let axes = unit_axes(world);
        let frame: Vec<f64> = (0..9).map(|k| axes[k % 3][k / 3]).collect();
        sys["foldFrame"] = json!(frame);
        sys["foldTurn"] = json!(angle);
    }
    if (fu - 1.0).abs() > 1e-6 || (fv - fu).abs() > 1e-6 {
        if sys.get("startSizeY").is_none_or(Value::is_null) {
            sys["startSizeY"] = sys["startSize"].clone();
        }
        scale_mm(&mut sys["startSize"], fu);
        scale_mm(&mut sys["startSizeY"], fv);
    }
}

fn map_mm(v: &mut Value, f: &dyn Fn(f64) -> f64) {
    let one = |x: &mut Value| {
        if let Some(n) = x.as_f64() {
            *x = json!(f(n));
        }
    };
    let curve = |c: &mut Value| {
        for p in c.as_array_mut().into_iter().flatten() {
            p.get_mut("v").into_iter().for_each(one);
        }
        retune(c, f);
    };
    if v.is_number() {
        one(v);
        return;
    }
    match v.get("mode").and_then(Value::as_str) {
        Some("const") => v.get_mut("v").into_iter().for_each(one),
        Some("range") => ["min", "max"]
            .iter()
            .for_each(|k| v.get_mut(*k).into_iter().for_each(one)),
        Some("curve") => v.get_mut("curve").into_iter().for_each(curve),
        Some("rangeCurve") => ["min", "max"]
            .iter()
            .for_each(|k| v.get_mut(*k).into_iter().for_each(curve)),
        _ => {}
    }
}

fn flag(m: Option<&Value>, k: &str) -> bool {
    match m.and_then(|m| m.get(k)) {
        Some(Value::Bool(b)) => *b,
        Some(n) => n.as_i64().unwrap_or(0) != 0,
        None => false,
    }
}

/// A positive rotation turns a billboard clockwise on screen (Torappu `ParticleGeometryUtils._ParticleGeomBillboardFixed` negates it into `Quaternion.Euler`), the runtime's angle counter-clockwise.
pub fn clockwise_quad(sys: &mut Value) {
    if sys["renderMode"].as_str() != Some("billboard") {
        return;
    }
    for key in ["startRotation", "rotOverLifeDegPerSec"] {
        if let Some(v) = sys.get_mut(key).filter(|v| !v.is_null()) {
            map_mm(v, &|n| 0.0 - n);
        }
    }
}

/// Unity's X and Y turns (`rotation3D` start rotations, separate-axes rotation over lifetime); Velocity and Facing alignment are not drawn, so their systems keep the flat turn.
pub fn story_rotation3(sys: &mut Value, ps: &Value, align: i64) {
    let framed = matches!(align, 0..=2) || sys["alignVelocity"].as_bool() == Some(true);
    if !framed || !matches!(sys["renderMode"].as_str(), Some("billboard" | "mesh")) {
        return;
    }
    let im = ps.get("InitialModule");
    let deg = 180.0 / std::f64::consts::PI;
    let pair = |m: Option<&Value>, x: &str, y: &str| {
        let (vx, vy) = (m.and_then(|m| m.get(x)), m.and_then(|m| m.get(y)));
        (mm_nonzero(vx) || mm_nonzero(vy)).then(|| {
            json!({
                "x": vx.map_or(Value::Null, |v| super::particles::story_scalar(v, deg)),
                "y": vy.map_or(Value::Null, |v| super::particles::story_scalar(v, deg)),
            })
        })
    };
    let mut turned = false;
    if flag(im, "rotation3D")
        && let Some(v) = pair(im, "startRotationX", "startRotationY")
    {
        sys["startRotation3"] = v;
        turned = true;
    }
    let rm = module_on(ps, "RotationModule");
    if flag(rm, "separateAxes")
        && let Some(v) = pair(rm, "x", "y")
    {
        sys["rotOverLife3"] = v;
        turned = true;
    }
    if flag(im, "rotation3D")
        || flag(module_on(ps, "ShapeModule"), "alignToDirection")
        || flag(rm, "separateAxes")
        || flag(module_on(ps, "RotationBySpeedModule"), "separateAxes")
    {
        sys["turn3D"] = json!(true);
    }
    if sys["alignVelocity"].as_bool() == Some(true) && sys["turn3D"].as_bool() != Some(true) {
        need(sys, "velocityPlain");
    }
    if turned {
        need(sys, "rotation3D");
    }
}

fn turns_in_3d(sys: &Value) -> bool {
    sys["startRotation3"].is_object() || sys["rotOverLife3"].is_object()
}

fn quat_mul(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    ]
}

/// `Transform.rotation`: the local rotations up the chain, scale left out.
fn world_turn(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> [[f64; 3]; 3] {
    chain_turn(objects, go_tf, go, false).0
}

/// The rotation Unity measures a Hierarchy system's scale against, and whether an ancestor's scale has a negative part: at each step up the chain the turn so far is mirrored by the signs of the parent's scale before the parent's rotation goes on.
#[must_use]
pub fn lossy_turn(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> ([[f64; 3]; 3], bool) {
    chain_turn(objects, go_tf, go, true)
}

fn chain_turn(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
    signed: bool,
) -> ([[f64; 3]; 3], bool) {
    let mut q = [0.0, 0.0, 0.0, 1.0];
    let mut mirrored = false;
    let mut cur = go_tf.get(&go).copied();
    for depth in 0..256 {
        let Some((4, tf)) = cur.and_then(|t| objects.get(&t)) else {
            break;
        };
        let r = tf.get("m_LocalRotation");
        let c = |k: &str, d: f64| {
            r.and_then(|r| r.get(k))
                .and_then(Value::as_f64)
                .unwrap_or(d)
        };
        let sign = |k: &str| -> f64 {
            let s = tf.get("m_LocalScale").and_then(|s| s.get(k));
            if s.and_then(Value::as_f64).unwrap_or(1.0) < 0.0 {
                -1.0
            } else {
                1.0
            }
        };
        let (sx, sy, sz) = (sign("x"), sign("y"), sign("z"));
        if depth > 0 && sx.min(sy).min(sz) < 0.0 {
            mirrored = true;
            if signed {
                q = [q[0] * sy * sz, q[1] * sx * sz, q[2] * sx * sy, q[3]];
            }
        }
        q = quat_mul([c("x", 0.0), c("y", 0.0), c("z", 0.0), c("w", 1.0)], q);
        cur = tf.get("m_Father").and_then(get_path_id).filter(|&f| f != 0);
    }
    let n = q.iter().map(|v| v * v).sum::<f64>().sqrt().max(1e-12);
    let [x, y, z, w] = q.map(|v| v / n);
    let turn = [
        [
            1.0 - 2.0 * (y * y + z * z),
            2.0 * (x * y - z * w),
            2.0 * (x * z + y * w),
        ],
        [
            2.0 * (x * y + z * w),
            1.0 - 2.0 * (x * x + z * z),
            2.0 * (y * z - x * w),
        ],
        [
            2.0 * (x * z - y * w),
            2.0 * (y * z + x * w),
            1.0 - 2.0 * (x * x + y * y),
        ],
    ];
    (turn, mirrored)
}

/// The scaling mode's scale over the mean of x and y that a system's sizes carry: what `align_frame` writes as `alignScale` for a quad.
#[must_use]
pub fn scale_ratio(
    ps: &Value,
    world: &super::mesh::Mat4,
    turn: [[f64; 3]; 3],
    own: [f64; 3],
) -> Option<[f64; 3]> {
    let m = world.0;
    let cols: [[f64; 3]; 3] = std::array::from_fn(|j| std::array::from_fn(|i| f64::from(m[i][j])));
    let len3 = |c: [f64; 3]| c[0].hypot(c[1]).hypot(c[2]);
    let px = 1.0 / SKELETON_SCALE;
    let world_mean = f64::midpoint(len3(cols[0]), len3(cols[1]));
    let (ppu, bar): ([f64; 3], f64) = match ps.get("scalingMode").and_then(Value::as_i64) {
        Some(1) => (
            own.map(|s| s * px),
            f64::midpoint(own[0].abs(), own[1].abs()) * px,
        ),
        Some(2) => ([px; 3], world_mean),
        _ => (
            std::array::from_fn(|i| (0..3).map(|k| turn[k][i] * cols[i][k]).sum()),
            world_mean,
        ),
    };
    (bar >= 1e-9).then(|| ppu.map(|v| v / bar))
}

/// Unity scales a billboard frame's rows by the scale's x, z and y, and a folded quad's sizes carry only the mean of x and y: an uneven scale rides on a fold in the screen plane as `alignScale`, and holds a leaning fold, which has no frame to carry it.
pub fn fold_scale(
    sys: &mut Value,
    ps: &Value,
    world: &super::mesh::Mat4,
    turn: [[f64; 3]; 3],
    own: [f64; 3],
) {
    if sys["renderMode"].as_str() != Some("billboard") {
        return;
    }
    let Some(ratio) = scale_ratio(ps, world, turn, own) else {
        return;
    };
    if ratio.iter().all(|v| (v - 1.0).abs() <= 1e-6) {
        return;
    }
    if !sys.get("foldFrame").is_some_and(Value::is_array) {
        need(sys, "foldScale");
        return;
    }
    sys["alignScale"] = json!(ratio);
    need(sys, "alignScale");
    if sys.get("maxWorldSize").is_some_and(|v| !v.is_null()) {
        need(sys, "maxSizeFramed");
    }
}

/// Unity draws a mesh particle at `A · R · diag(σ) · size · v` (Torappu `ParticleGeometryUtils._DrawMeshParticles`): `A` the alignment frame (View and World: the unturned story camera, Local: `Transform.rotation`), `σ` the scaling mode's scale; `alignFrame` is `A · diag(σ)` over what `startSize` already carries, row-major, Y-up.
pub fn align_frame(
    sys: &mut Value,
    ps: &Value,
    align: i64,
    world: &super::mesh::Mat4,
    turn: [[f64; 3]; 3],
    own: [f64; 3],
) {
    let mesh = sys["renderMode"].as_str() == Some("mesh") && sys["mesh"].is_object();
    let along = sys["alignVelocity"].as_bool() == Some(true);
    let quad = sys["renderMode"].as_str() == Some("billboard")
        && (turns_in_3d(sys)
            || along
            || (align == 2 && (!folds_flat(world) || sys["foldLost"] == true)));
    if !mesh && !quad {
        return;
    }
    let a = match align {
        0 | 1 => unity_euler([0.0; 3]),
        2 => turn,
        ALIGN_VELOCITY if along => unity_euler([0.0; 3]),
        _ => {
            need(sys, "meshAlign");
            return;
        }
    };
    let m = world.0;
    let cols: [[f64; 3]; 3] = std::array::from_fn(|j| std::array::from_fn(|i| f64::from(m[i][j])));
    let len3 = |c: [f64; 3]| c[0].hypot(c[1]).hypot(c[2]);
    let px = 1.0 / SKELETON_SCALE;
    let world_mean = f64::midpoint(len3(cols[0]), len3(cols[1]));
    let (ppu, bar): ([f64; 3], f64) = match ps.get("scalingMode").and_then(Value::as_i64) {
        Some(1) => (
            own.map(|s| s * px),
            f64::midpoint(own[0].abs(), own[1].abs()) * px,
        ),
        Some(2) => ([px; 3], world_mean),
        _ => (
            std::array::from_fn(|i| (0..3).map(|k| turn[k][i] * cols[i][k]).sum()),
            world_mean,
        ),
    };
    let origin = world.point([0.0, 0.0, 0.0]);
    let screen = |p: [f32; 3]| f64::from(p[0] - origin[0]).hypot(f64::from(p[1] - origin[1]));
    let (ax, ay) = (
        screen(world.point([1.0, 0.0, 0.0])),
        screen(world.point([0.0, 1.0, 0.0])),
    );
    if bar < 1e-9 || f64::midpoint(ax, ay) < 1e-9 {
        return;
    }
    let (fx, fy) = if mesh && ax > 1e-6 && ay > 1e-6 && (ax - ay).abs() > 5e-3 * ax.max(ay) {
        let mean = f64::midpoint(ax, ay);
        (f64::from((ax / mean) as f32), f64::from((ay / mean) as f32))
    } else {
        (1.0, 1.0)
    };
    let fold = [fx, fy, fx];
    sys["alignFrame"] = json!(a.iter().flatten().collect::<Vec<_>>());
    sys["alignScale"] = json!([0, 1, 2].map(|j| ppu[j] / bar / fold[j]));
    if align == 2 {
        sys["alignLocal"] = json!(true);
    }
    need(sys, "alignFrame");
    need(sys, "alignScale");
    let scaled = sys["alignScale"].as_array().is_some_and(|a| {
        a.iter()
            .any(|v| (v.as_f64().unwrap_or(1.0) - 1.0).abs() > 1e-6)
    });
    if quad && scaled && sys.get("maxWorldSize").is_some_and(|v| !v.is_null()) {
        need(sys, "maxSizeFramed");
    }
    let im = ps.get("InitialModule");
    if mesh
        && flag(im, "size3D")
        && let Some(z) = im.and_then(|m| m.get("startSizeZ"))
    {
        sys["startSizeZ"] = super::particles::story_scalar(z, bar * fx);
    }
}

/// Y-up px; `angle_deg` from screen +X, `center` from the emitter origin.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SpawnRect {
    pub size: [f64; 2],
    pub angle_deg: f64,
    pub center: [f64; 2],
}

/// `Quaternion.Euler(x, y, z)` as a rotation matrix: Z first, then X, then Y.
#[must_use]
pub fn unity_euler(deg: [f64; 3]) -> [[f64; 3]; 3] {
    let (sx, cx) = deg[0].to_radians().sin_cos();
    let (sy, cy) = deg[1].to_radians().sin_cos();
    let (sz, cz) = deg[2].to_radians().sin_cos();
    let rx = [[1.0, 0.0, 0.0], [0.0, cx, -sx], [0.0, sx, cx]];
    let ry = [[cy, 0.0, sy], [0.0, 1.0, 0.0], [-sy, 0.0, cy]];
    let rz = [[cz, -sz, 0.0], [sz, cz, 0.0], [0.0, 0.0, 1.0]];
    mat3_mul(&mat3_mul(&ry, &rx), &rz)
}

fn mat3_mul(a: &[[f64; 3]; 3], b: &[[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let mut m = [[0.0; 3]; 3];
    for (i, row) in m.iter_mut().enumerate() {
        for (j, cell) in row.iter_mut().enumerate() {
            *cell = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    m
}

/// Unity's box projects to a parallelogram or hexagon; this is the smallest-area rectangle around it with a side along one projected box axis.
#[must_use]
pub fn project_box(
    lin: [[f64; 3]; 2],
    shape_pos: [f64; 3],
    rot_deg: [f64; 3],
    scale: [f64; 3],
) -> SpawnRect {
    let r = unity_euler(rot_deg);
    let apply = |v: [f64; 3]| -> [f64; 2] {
        [
            lin[0][0] * v[0] + lin[0][1] * v[1] + lin[0][2] * v[2],
            lin[1][0] * v[0] + lin[1][1] * v[1] + lin[1][2] * v[2],
        ]
    };
    let mut gens: Vec<[f64; 2]> = (0..3)
        .map(|j| apply([r[0][j] * scale[j], r[1][j] * scale[j], r[2][j] * scale[j]]))
        .filter(|g| g[0].hypot(g[1]) > 1e-9)
        .collect();
    gens.sort_by(|a, b| b[0].hypot(b[1]).total_cmp(&a[0].hypot(a[1])));
    let mut best: Option<(f64, f64, [f64; 2])> = None;
    for g in &gens {
        let theta = g[1].atan2(g[0]);
        let (s, c) = theta.sin_cos();
        let eu: f64 = gens.iter().map(|h| (h[0] * c + h[1] * s).abs()).sum();
        let ev: f64 = gens.iter().map(|h| (-h[0] * s + h[1] * c).abs()).sum();
        if best.is_none_or(|(area, _, _)| eu * ev < area - 1e-9 * area.max(1.0)) {
            best = Some((eu * ev, theta, [eu, ev]));
        }
    }
    let (theta, size) = best.map_or((0.0, [0.0, 0.0]), |(_, t, s)| (t, s));
    let mut angle = theta.to_degrees();
    if angle > 90.0 + 1e-9 {
        angle -= 180.0;
    } else if angle <= -90.0 + 1e-9 {
        angle += 180.0;
    }
    SpawnRect {
        size,
        angle_deg: angle,
        center: apply(shape_pos),
    }
}

fn vec3_of(v: Option<&Value>, d: f64) -> [f64; 3] {
    let g = |k: &str| {
        v.and_then(|v| v.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(d)
    };
    [g("x"), g("y"), g("z")]
}

fn scale_mm(v: &mut Value, k: f64) {
    let mul = |x: &mut Value| {
        if let Some(f) = x.as_f64() {
            *x = json!(f * k);
        }
    };
    let mul_curve = |c: &mut Value| {
        if let Some(pts) = c.as_array_mut() {
            for p in pts {
                if let Some(v) = p.get_mut("v") {
                    mul(v);
                }
            }
        }
        retune(c, &|x| x * k);
    };
    if v.is_number() {
        mul(v);
        return;
    }
    match v.get("mode").and_then(Value::as_str) {
        Some("const") => v.get_mut("v").into_iter().for_each(mul),
        Some("range") => {
            for key in ["min", "max"] {
                v.get_mut(key).into_iter().for_each(mul);
            }
        }
        Some("curve") => v.get_mut("curve").into_iter().for_each(mul_curve),
        Some("rangeCurve") => {
            for key in ["min", "max"] {
                v.get_mut(key).into_iter().for_each(mul_curve);
            }
        }
        _ => {}
    }
}

const LIFE_SAMPLES: u32 = 16;

/// Unity's `AnimationCurve`: Hermite between keys, a stepped segment held, flat past the ends, 0 when empty.
#[must_use]
pub fn eval_curve(curve: &Value, t: f64) -> f64 {
    super::particles::curve_at(curve, t)
}

/// A `MinMaxCurve`'s lower and upper end at `t`; Unity lerps between them by a per-particle random.
#[must_use]
pub fn minmax_ends(v: &Value, t: f64) -> (f64, f64) {
    let f = |k: &str| v.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let curve = |k: &str| v.get(k).map_or(0.0, |c| eval_curve(c, t));
    match v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
        1 => (
            f("scalar") * curve("maxCurve"),
            f("scalar") * curve("maxCurve"),
        ),
        2 => (
            f("scalar") * curve("minCurve"),
            f("scalar") * curve("maxCurve"),
        ),
        3 => (f("minScalar"), f("scalar")),
        _ => (f("scalar"), f("scalar")),
    }
}

/// A stepped table puts two points one double apart, and a text round trip can move either by that much.
const STEP_EDGE: f64 = 1e-9;

fn keyed_axis(k: &Value, t: f64) -> Option<f64> {
    k.get("c")
        .and_then(Value::as_f64)
        .or_else(|| super::particles::keys_at(k, t))
}

fn table_agrees(points: &[Value]) -> bool {
    let k = &points[0]["k"];
    let near = |a: f64, b: f64| (a - b).abs() <= 1e-6 * a.abs().max(b.abs()).max(1.0);
    points.iter().all(|p| {
        let Some(t) = p["t"].as_f64() else {
            return false;
        };
        if let Some(b) = k["b"].as_array() {
            let axes: Vec<f64> = k["ax"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|a| keyed_axis(a, t))
                .collect();
            axes.len() == 3
                && ["x", "y"].iter().zip(b).all(|(axis, row)| {
                    let got: f64 = (0..3)
                        .map(|n| row[n].as_f64().unwrap_or(0.0) * axes[n])
                        .sum();
                    p[*axis].as_f64().is_some_and(|v| near(v, got))
                })
        } else {
            [t, t - STEP_EDGE, t + STEP_EDGE].iter().any(|at| {
                super::particles::keys_at(k, *at)
                    .zip(p["v"].as_f64())
                    .is_some_and(|(got, v)| near(v, got))
            })
        }
    })
}

fn audit_tables(v: &mut Value, held: &mut BTreeSet<String>, keyed: &mut bool) {
    match v {
        Value::Array(list) if list.first().is_some_and(|p| p.get("k").is_some()) => {
            let k = &list[0]["k"];
            let mut names: Vec<&Value> = vec![&k["held"]];
            names.extend(k["ax"].as_array().into_iter().flatten().map(|a| &a["held"]));
            let name = names.iter().find_map(|n| n.as_str()).map(str::to_string);
            let drift = name.is_none() && !table_agrees(list);
            if let Some(name) = name.or_else(|| drift.then(|| "curveKeyDrift".to_string())) {
                held.insert(name);
                if let Some(o) = list[0].as_object_mut() {
                    o.remove("k");
                }
            } else {
                *keyed = true;
            }
        }
        Value::Array(list) => list.iter_mut().for_each(|x| audit_tables(x, held, keyed)),
        Value::Object(map) => map.values_mut().for_each(|x| audit_tables(x, held, keyed)),
        _ => {}
    }
}

/// Keys ride beside their table only while the two agree: a table a later pass rewrote without its keys loses them and holds its system. A trail that takes its particle's start colour is held where a mesh's colours tint that start.
pub fn audit_curve_keys(meta: &mut Value) {
    for sys in meta["systems"].as_array_mut().into_iter().flatten() {
        if let Some(o) = sys.as_object_mut() {
            o.remove("ramDisturbIntensityKeys");
        }
        let (mut held, mut keyed) = (BTreeSet::new(), false);
        audit_tables(sys, &mut held, &mut keyed);
        if keyed {
            need(sys, "curveKeys");
        }
        for name in held {
            need(sys, &name);
        }
        let tinted = sys["storyNeeds"]
            .as_array()
            .is_some_and(|n| n.contains(&json!("shapeMeshColor")));
        if tinted && sys["trail"]["joints"]["own"].is_object() {
            need(sys, "trailOwnTint");
        }
    }
}

/// The reader draws a system only once the particle runtime lists every one of its `storyNeeds`.
pub fn need(sys: &mut Value, what: &str) {
    if !sys["storyNeeds"].is_array() {
        sys["storyNeeds"] = json!([]);
    }
    if let Some(list) = sys["storyNeeds"].as_array_mut()
        && !list.iter().any(|v| v.as_str() == Some(what))
    {
        list.push(json!(what));
    }
}

fn module_on<'a>(ps: &'a Value, name: &str) -> Option<&'a Value> {
    ps.get(name)
        .filter(|m| m.get("enabled").and_then(Value::as_bool) == Some(true))
}

/// A Velocity or Force over Lifetime module cut over the particle's life: each sample's lower and upper vector in the frame's three rows.
struct AxisCut {
    ends: Vec<(f64, [f64; 3], [f64; 3])>,
    rows: [[f64; 3]; 3],
    world: bool,
    ranged: bool,
    rep: [f64; 3],
    mixed: bool,
}

impl AxisCut {
    fn of(module: &Value, lin: [[f64; 3]; 3]) -> Option<(Self, [&Value; 3])> {
        let axes = [module.get("x")?, module.get("y")?, module.get("z")?];
        let world = flag(Some(module), "inWorldSpace");
        let px = 1.0 / SKELETON_SCALE;
        let rows = if world {
            [[px, 0.0, 0.0], [0.0, px, 0.0], [0.0, 0.0, px]]
        } else {
            lin
        };
        let project = |v: [f64; 3]| rows.map(|r| r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
        let ends: Vec<(f64, [f64; 3], [f64; 3])> = (0..=LIFE_SAMPLES)
            .map(|i| {
                let t = f64::from(i) / f64::from(LIFE_SAMPLES);
                let e = axes.map(|a| minmax_ends(a, t));
                (t, project(e.map(|v| v.0)), project(e.map(|v| v.1)))
            })
            .collect();
        let ranged = ends
            .iter()
            .any(|(_, lo, hi)| (lo[0] - hi[0]).abs() > 1e-9 || (lo[1] - hi[1]).abs() > 1e-9);
        let rep = ends
            .iter()
            .flat_map(|e| [e.2, e.1])
            .fold([0.0; 3], |best: [f64; 3], v| {
                if v[0].hypot(v[1]) > best[0].hypot(best[1]) {
                    v
                } else {
                    best
                }
            });
        let state = |a: &Value| a.get("minMaxState").and_then(Value::as_i64).unwrap_or(0);
        let mixed = axes.iter().any(|a| state(a) != state(axes[0]));
        Some((
            Self {
                ends,
                rows,
                world,
                ranged,
                rep,
                mixed,
            },
            axes,
        ))
    }

    fn varies(&self, by: f64) -> bool {
        let first = self.ends[0].2;
        self.ranged
            || self
                .ends
                .iter()
                .any(|(_, _, p)| (p[0] - first[0]).abs() > by || (p[1] - first[1]).abs() > by)
    }

    fn table(&self, axes: [&Value; 3], low: bool) -> Value {
        let mut out: Vec<Value> = self
            .ends
            .iter()
            .map(|e| {
                let v = if low { e.1 } else { e.2 };
                json!({ "t": e.0, "x": v[0], "y": v[1], "z": v[2] })
            })
            .collect();
        let mut ax = axes.map(|a| axis_keys(a, low));
        let mut both: Vec<Value> = axes.iter().map(|a| axis_keys(a, !low)).collect();
        let mut all: Vec<&mut Value> = ax.iter_mut().chain(both.iter_mut()).collect();
        super::particles::module_form(&mut all);
        out[0]["k"] = json!({ "ax": ax, "b": self.rows });
        json!(out)
    }

    fn space(&self) -> &'static str {
        if self.world { "world" } else { "screen" }
    }
}

/// The collector keeps only each axis's `scalar`, which left every `AVG_rain_02` streak drifting 200 px/s right.
fn refit_velocity(sys: &mut Value, ps: &Value, lin: [[f64; 3]; 3]) -> bool {
    let Some((cut, axes)) = module_on(ps, "VelocityModule").and_then(|m| AxisCut::of(m, lin))
    else {
        return false;
    };
    let (ranged, varies) = (cut.ranged, cut.varies(1.0));
    sys["velocityOverLife"] = if cut.rep[0] == 0.0 && cut.rep[1] == 0.0 {
        Value::Null
    } else {
        let mut vol =
            json!({ "space": cut.space(), "x": cut.rep[0], "y": cut.rep[1], "v3": cut.rep });
        if varies {
            vol["curve"] = cut.table(axes, false);
        }
        if ranged {
            vol["curveMin"] = cut.table(axes, true);
        }
        vol
    };
    if ranged {
        need(sys, "volRange");
        need(sys, "volAxes");
    }
    if cut.mixed {
        need(sys, "axisStates");
    }
    if varies && (sys["renderMode"].as_str() == Some("stretch") || !sys["trail"].is_null()) {
        sys["volStretch"] = json!(true);
        need(sys, "volStretch");
    }
    true
}

/// The collector keeps one constant of Force over Lifetime; Unity reads each axis's curve over the particle's life and draws each ranged axis per particle.
fn refit_force(sys: &mut Value, ps: &Value, lin: [[f64; 3]; 3]) -> bool {
    let Some((cut, axes)) = module_on(ps, "ForceModule").and_then(|m| AxisCut::of(m, lin)) else {
        return false;
    };
    if !sys["forceOverLife"].is_object() {
        return false;
    }
    let mut force =
        json!({ "space": cut.space(), "x": cut.rep[0], "y": cut.rep[1], "v3": cut.rep });
    if cut.varies(1e-9) {
        force["curve"] = cut.table(axes, false);
        need(sys, "forceCurve");
    }
    if cut.ranged {
        force["curveMin"] = cut.table(axes, true);
    }
    if cut.mixed {
        need(sys, "axisStates");
    }
    sys["forceOverLife"] = force;
    true
}

/// Size over Lifetime with Separate Axes: a quad's y side grows on the module's own y curve, a mesh's y and z axes on theirs, at the draw the x side takes.
fn size_axes(sys: &mut Value, ps: &Value) {
    let Some(module) = module_on(ps, "SizeModule").filter(|m| flag(Some(m), "separateAxes")) else {
        return;
    };
    let Some(y) = module.get("y") else {
        return;
    };
    let ranged = |v: &Value| matches!(v.get("minMaxState").and_then(Value::as_i64), Some(2 | 3));
    let mut wide = ranged(y);
    match sys["renderMode"].as_str() {
        Some("billboard" | "stretch") => {
            sys["sizeAxes"] = json!({ "y": super::particles::story_scalar(y, 1.0) });
            need(sys, "sizeAxes");
        }
        Some("mesh") => {
            let Some(z) = module.get("z") else {
                return need(sys, "sizeAxesShape");
            };
            sys["sizeAxes"] = json!({
                "y": super::particles::story_scalar(y, 1.0),
                "z": super::particles::story_scalar(z, 1.0),
            });
            need(sys, "sizeAxesMesh");
            wide |= ranged(z);
        }
        _ => return,
    }
    if wide {
        need(sys, "sizeRange");
    }
}

/// Unity draws a random-between gravity modifier once per particle and reads a curve one at the system's cycle position; the runtime's own read is the midpoint.
fn mark_gravity_range(sys: &mut Value) {
    if matches!(
        sys["gravity"]["mode"].as_str(),
        Some("range" | "rangeCurve" | "curve")
    ) {
        sys["gravityPerParticle"] = json!(true);
        need(sys, "gravityRange");
    }
}

/// Unity evaluates a limit-velocity, noise-strength or trail-width curve with each particle's own random, and the width along the trail.
fn mark_per_particle_curves(sys: &mut Value, ps: &Value) {
    let random = |v: &Value| matches!(v["mode"].as_str(), Some("range" | "rangeCurve"));
    if random(&sys["velocityClamp"]["magnitude"]) {
        sys["clampPerParticle"] = json!(true);
        need(sys, "clampRange");
    }
    if let Some(nm) = module_on(ps, "NoiseModule")
        && sys["noise"].is_object()
    {
        for key in ["strength", "strengthY"] {
            let (Some(v), Some(got)) = (nm.get(key), sys["noise"][key].as_f64()) else {
                continue;
            };
            let top = v.get("scalar").and_then(Value::as_f64).unwrap_or(0.0);
            if v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) == 0 || top.abs() < 1e-12 {
                continue;
            }
            sys["noise"][format!("{key}Curve")] = super::particles::story_scalar(v, got / top);
            need(sys, "noiseRange");
        }
    }
    if matches!(
        sys["trail"]["widthOverTrail"]["mode"].as_str(),
        Some("curve" | "rangeCurve")
    ) {
        sys["trail"]["taper"] = json!(true);
        need(sys, "trailTaper");
    }
}

/// The collector keeps one end of a random-between `SizeModule` curve; Unity draws each particle between both ends.
fn refit_size_over_life(sys: &mut Value, ps: &Value) {
    let Some(curve) = module_on(ps, "SizeModule").and_then(|m| m.get("curve")) else {
        return;
    };
    if !matches!(
        curve.get("minMaxState").and_then(Value::as_i64),
        Some(2 | 3)
    ) {
        return;
    }
    let ends: Vec<(f64, (f64, f64))> = (0..=LIFE_SAMPLES)
        .map(|i| {
            let t = f64::from(i) / f64::from(LIFE_SAMPLES);
            (t, minmax_ends(curve, t))
        })
        .collect();
    let two = curve["minMaxState"].as_i64() == Some(2);
    let scalar = curve["scalar"].as_f64().unwrap_or(0.0);
    let table = |side: fn(&(f64, f64)) -> f64, keys: &str| -> Vec<Value> {
        let mut out: Vec<Value> = ends
            .iter()
            .map(|(t, e)| json!({ "t": t, "v": side(e) }))
            .collect();
        if two {
            out[0]["k"] = super::particles::curve_keys(&curve[keys], scalar, 1.0);
        }
        out
    };
    let (mut low, mut high) = (table(|e| e.0, "minCurve"), table(|e| e.1, "maxCurve"));
    super::particles::pair_form(&mut low, &mut high);
    sys["sizeOverLife"] = json!(high);
    if ends.iter().any(|(_, e)| (e.0 - e.1).abs() > 1e-9) {
        sys["sizeOverLifeMin"] = json!(low);
        need(sys, "sizeRange");
    }
}

/// One axis of a velocity or force curve as Unity reads it: keys in a curve state, the constant otherwise. The module settles the form.
fn axis_keys(v: &Value, low: bool) -> Value {
    let f = |k: &str| v.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    match v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
        1 => super::particles::curve_keys(&v["maxCurve"], f("scalar"), 1.0),
        2 if low => super::particles::curve_keys(&v["minCurve"], f("scalar"), 1.0),
        2 => super::particles::curve_keys(&v["maxCurve"], f("scalar"), 1.0),
        3 if low => json!({ "c": f("minScalar") }),
        _ => json!({ "c": f("scalar") }),
    }
}

/// The collector reads the box off the screen-projected basis: `AVG_rain_02`'s box turned 90 degrees about X spans 1550 x 200 px, not 775 x 50.
pub fn fit_to_unity(sys: &mut Value, world: &super::mesh::Mat4, own_scale: [f64; 3], ps: &Value) {
    fit_to_unity_turned(sys, world, own_scale, ps, None);
}

/// The px one position unit of a system's own space spans: the game parents the prefab under a 0.01 scale, so a Hierarchy system's is its prefab-world scale and a Local one's its own x100.
#[must_use]
pub fn unit_px(world: &super::mesh::Mat4, own_scale: [f64; 3], ps: &Value) -> f64 {
    let m = world.0;
    let len3 = |j: usize| {
        f64::from(m[0][j])
            .hypot(f64::from(m[1][j]))
            .hypot(f64::from(m[2][j]))
    };
    if ps.get("scalingMode").and_then(Value::as_i64) == Some(1) {
        f64::midpoint(own_scale[0].abs(), own_scale[1].abs()) * (1.0 / SKELETON_SCALE)
    } else {
        f64::midpoint(len3(0), len3(1))
    }
}

/// `fit_to_unity` with `Transform.rotation` given: a Local-scaled emitter's matrix is that rotation times its own scale, whatever shear or mirror the chain above it adds to the world matrix.
pub fn fit_to_unity_turned(
    sys: &mut Value,
    world: &super::mesh::Mat4,
    own_scale: [f64; 3],
    ps: &Value,
    turn: Option<[[f64; 3]; 3]>,
) {
    fit_to_unity_led(sys, world, own_scale, ps, turn, false);
}

/// `fit_to_unity_turned` for a system a parent's particles may lead (`led`): Unity turns such a child's shape and speed along the parent particle's velocity, which only the 3D spawn can follow, so a led system with a shape or a speed takes it even when it would lie flat.
pub fn fit_to_unity_led(
    sys: &mut Value,
    world: &super::mesh::Mat4,
    own_scale: [f64; 3],
    ps: &Value,
    turn: Option<[[f64; 3]; 3]>,
    led: bool,
) {
    let m = world.0;
    let col = |j: usize| [f64::from(m[0][j]), f64::from(m[1][j]), f64::from(m[2][j])];
    let len3 = |c: [f64; 3]| c[0].hypot(c[1]).hypot(c[2]);
    let cols = [col(0), col(1), col(2)];
    let (cx, cy) = (cols[0], cols[1]);
    let screen_mean = f64::midpoint(cx[0].hypot(cx[1]), cy[0].hypot(cy[1]));
    let world_mean = f64::midpoint(len3(cx), len3(cy));
    let px = 1.0 / SKELETON_SCALE;
    let local_mode = ps.get("scalingMode").and_then(Value::as_i64) == Some(1);
    let px_per_unit = unit_px(world, own_scale, ps);
    let ratio = |d: f64| if d > 1e-9 { px_per_unit / d } else { 1.0 };
    let k = ratio(screen_mean * px);
    let kv = ratio(world_mean * px);
    let axis = |j: usize| -> [f64; 3] {
        let c = cols[j];
        let n = len3(c);
        if !local_mode {
            c
        } else if let Some(t) = turn {
            std::array::from_fn(|i| t[i][j] * own_scale[j] * px)
        } else if n > 1e-12 {
            let f = own_scale[j].abs() * px / n;
            [c[0] * f, c[1] * f, c[2] * f]
        } else {
            [0.0; 3]
        }
    };
    let (ax, ay, az) = (axis(0), axis(1), axis(2));
    let lin3 = [
        [ax[0], ay[0], az[0]],
        [ax[1], ay[1], az[1]],
        [ax[2], ay[2], az[2]],
    ];
    let lin = [lin3[0], lin3[1]];
    let vol_refit = refit_velocity(sys, ps, lin3);
    let force_refit = refit_force(sys, ps, lin3);
    refit_size_over_life(sys, ps);
    size_axes(sys, ps);
    mark_gravity_range(sys);
    mark_per_particle_curves(sys, ps);
    story_sheet(sys, ps);
    if (kv - 1.0).abs() > 1e-6 {
        for key in ["velocityOverLife", "forceOverLife"] {
            if (vol_refit && key == "velocityOverLife")
                || (force_refit && key == "forceOverLife")
                || sys[key]["space"].as_str() != Some("screen")
            {
                continue;
            }
            for axis in ["x", "y"] {
                if let Some(v) = sys[key].get_mut(axis) {
                    scale_mm(v, kv);
                }
            }
            if let Some(curve) = sys[key].get_mut("curve") {
                for p in curve.as_array_mut().into_iter().flatten() {
                    for axis in ["x", "y"] {
                        if let Some(v) = p.get_mut(axis) {
                            scale_mm(v, kv);
                        }
                    }
                }
                retune(curve, &|x| x * kv);
            }
        }
    }

    let shape_mod = ps.get("ShapeModule");
    let unity_type = sys["shape"]["unityType"].as_i64();
    let mesh_quad = sys["shape"]["meshQuad"].as_bool() == Some(true);
    let is_box = sys["shape"]["type"].as_str() == Some("box")
        && (matches!(unity_type, Some(5 | 15 | 16 | 18)) || (unity_type == Some(6) && mesh_quad));

    if (k - 1.0).abs() > 1e-6 {
        for key in ["startSpeed", "startSize", "startSizeY"] {
            if let Some(v) = sys.get_mut(key) {
                scale_mm(v, k);
            }
        }
        if let Some(r) = sys.pointer_mut("/shape/radius") {
            scale_mm(r, k);
        }
        let mesh_box = !is_box && unity_type == Some(6);
        for key in ["/shape/posOffset", "/shape/box"] {
            if (key == "/shape/box" && !mesh_box) || is_box {
                continue;
            }
            if let Some(po) = sys.pointer_mut(key).and_then(Value::as_array_mut) {
                po.iter_mut().for_each(|v| scale_mm(v, k));
            }
        }
        let clamp_local = ps
            .pointer("/ClampVelocityModule/inWorldSpace")
            .and_then(Value::as_bool)
            != Some(true);
        if clamp_local && let Some(v) = sys.pointer_mut("/velocityClamp/magnitude") {
            scale_mm(v, k);
        }
        for key in NOISE_STRENGTHS {
            if let Some(v) = sys.pointer_mut(key) {
                scale_mm(v, k);
            }
        }
        if let Some(v) = sys.pointer_mut("/trail/minVertexDistance") {
            scale_mm(v, k);
        }
    }

    let axes = [ax, ay, az];
    let stretched = sys["renderMode"].as_str() == Some("stretch");
    let mut deep = sys["alignVelocity"].as_bool() == Some(true) && leaves_the_plane(ps, axes);
    if stretched {
        sys["stretchHead"] = json!(true);
        need(sys, "stretchHead");
        if uneven(axes) {
            need(sys, "stretchScale");
        }
        deep = leaves_the_plane(ps, axes);
    }
    deep |= limits_or_wanders(ps) || orbits_or_paces(ps);
    unsimulated(sys, ps, axes);
    story_drag(sys, ps, px_per_unit);
    let turned = led
        && !deep
        && (module_on(ps, "ShapeModule").is_some()
            || mm_nonzero(ps.pointer("/InitialModule/startSpeed")));
    let flat = turned.then(|| sys.clone());
    let mut spawned = story_spawn(sys, ps, axes, px_per_unit, deep);
    if let Some(flat) = flat.filter(|_| !spawned) {
        *sys = flat;
        deep = true;
        spawned = story_spawn(sys, ps, axes, px_per_unit, true);
    }
    if spawned {
        if deep {
            story_depth(sys, ps, px_per_unit);
            stage_law_basis(sys, axes);
            story_orbit(sys, ps);
            if sys["velocityClamp"].is_object() && limit_is_local(ps) && uneven(axes) {
                sys["velocityClamp"]["local"] = json!(true);
                sys["velocityClamp"]["unit"] = json!(px_per_unit);
            }
            let det = ax[0] * (ay[1] * az[2] - ay[2] * az[1])
                - ay[0] * (ax[1] * az[2] - ax[2] * az[1])
                + az[0] * (ax[1] * ay[2] - ax[2] * ay[1]);
            if det.abs() < 1e-6 * px_per_unit.powi(3) && !keep_dropped_axis(sys, ps, axes) {
                need(sys, "depthFlat");
            }
        }
        return;
    }
    if deep {
        need(
            sys,
            if stretched {
                "stretchDepth"
            } else {
                "depthShape"
            },
        );
    }
    aim_straight(sys, ps, axes, px_per_unit);
    if !is_box {
        return;
    }
    let mut scale = vec3_of(shape_mod.and_then(|s| s.get("m_Scale")), 1.0);
    if matches!(unity_type, Some(6 | 18)) {
        scale[2] = 0.0;
    }
    let rot_deg = vec3_of(shape_mod.and_then(|s| s.get("m_Rotation")), 0.0);
    let rect = project_box(
        lin,
        vec3_of(shape_mod.and_then(|s| s.get("m_Position")), 0.0),
        rot_deg,
        scale,
    );
    let rot = sys["rot"].as_f64().unwrap_or(0.0);
    let (s, c) = rect.angle_deg.to_radians().sin_cos();
    let center = rect.center;
    sys["shape"]["box"] = json!(rect.size);
    sys["shape"]["rotDeg"] = json!(rect.angle_deg - rot);
    sys["shape"]["posOffset"] = json!([
        center[0] * c + center[1] * s,
        -center[0] * s + center[1] * c
    ]);
}

/// A Local system under a scale with a zero axis: Unity simulates it in the emitter's own space and the matrix to the screen drops one local direction. A quad that faces the camera never shows that direction, so the simulation keeps it along the depth axis, at the scale of the widest kept axis.
fn keep_dropped_axis(sys: &mut Value, ps: &Value, axes: [[f64; 3]; 3]) -> bool {
    let rows: [[f64; 3]; 3] = std::array::from_fn(|r| std::array::from_fn(|c| axes[c][r]));
    let wide = axes.map(col_len).into_iter().fold(0.0, f64::max);
    let n = [
        rows[0][1] * rows[1][2] - rows[0][2] * rows[1][1],
        rows[0][2] * rows[1][0] - rows[0][0] * rows[1][2],
        rows[0][0] * rows[1][1] - rows[0][1] * rows[1][0],
    ];
    let len = col_len(n);
    let facing = sys["renderMode"].as_str() == Some("billboard")
        && sys["alignVelocity"].as_bool() != Some(true)
        && sys.get("alignFrame").is_none_or(Value::is_null);
    let in_plane = rows[2].iter().all(|v| v.abs() < 1e-9 * wide.max(1e-9));
    if world_simulation(ps) || !facing || !in_plane || len < 1e-9 * wide * wide {
        return false;
    }
    for (c, v) in n.iter().enumerate() {
        sys["spawn3"]["lin"][6 + c] = json!(v / len * wide);
    }
    true
}

const SHAPE_NONE: i64 = -1;
const SHAPE_MESH: i64 = 6;
const MESH_PLACE_TRIANGLE: i64 = 2;
/// Unity turns a particle by half its noise rotation amount (degrees) and sizes it by half its size amount.
const NOISE_HALF: f64 = 0.5;
const SHAPE_SPHERE: i64 = 0;
const SHAPE_HEMISPHERE: i64 = 2;
const SHAPE_CONE: i64 = 4;
const SHAPE_BOX: i64 = 5;
const SHAPE_CONE_VOLUME: i64 = 8;
const SHAPE_CIRCLE: i64 = 10;
const SHAPE_EDGE: i64 = 12;
const SHAPE_BOX_SHELL: i64 = 15;
const SHAPE_BOX_EDGE: i64 = 16;
const WORLD_UNIT_PX: f64 = 100.0;
/// `EffectCanvas` is a Screen Space Camera canvas with `m_PlaneDistance` 100: the effect plane lies 100 units before `AVGCamera_Scene`.
const EFFECT_PLANE_UNITS: f64 = 100.0;
const CAMERA_PX: f64 = EFFECT_PLANE_UNITS * WORLD_UNIT_PX;
/// `AVGCamera_Scene`'s near clip plane. Unity's line builder moves an orthographic camera's space back by it before it turns a ribbon to the eye, so a trail's eye stands this much short of the effect plane.
const STORY_CAMERA_NEAR: f64 = 0.3;
pub const TRAIL_EYE_UNITS: f64 = EFFECT_PLANE_UNITS - STORY_CAMERA_NEAR;
const BOX_FIT_PX: f64 = 0.5;

fn col_len(c: [f64; 3]) -> f64 {
    c[0].hypot(c[1]).hypot(c[2])
}

fn shape_frame(shape: &Value) -> ([[f64; 3]; 3], [f64; 3], [f64; 3]) {
    (
        unity_euler(vec3_of(shape.get("m_Rotation"), 0.0)),
        vec3_of(shape.get("m_Scale"), 1.0),
        vec3_of(shape.get("m_Position"), 0.0),
    )
}

/// How far a corner of the fitted rectangle lies outside the box's true screen outline, px.
#[must_use]
pub fn box_fit_error(axes: [[f64; 3]; 3], rot_deg: [f64; 3], scale: [f64; 3]) -> f64 {
    let r = unity_euler(rot_deg);
    let gens: Vec<[f64; 2]> = (0..3)
        .map(|j| {
            let v: [f64; 3] = std::array::from_fn(|i| r[i][j] * scale[j]);
            std::array::from_fn(|row| (0..3).map(|c| axes[c][row] * v[c]).sum())
        })
        .filter(|g: &[f64; 2]| g[0].hypot(g[1]) > 1e-9)
        .collect();
    let lin = [
        [axes[0][0], axes[1][0], axes[2][0]],
        [axes[0][1], axes[1][1], axes[2][1]],
    ];
    let rect = project_box(lin, [0.0; 3], rot_deg, scale);
    let (s, c) = rect.angle_deg.to_radians().sin_cos();
    let mut worst: f64 = 0.0;
    for (sx, sy) in [(0.5, 0.5), (0.5, -0.5)] {
        let (u, v) = (sx * rect.size[0], sy * rect.size[1]);
        let p = [u * c - v * s, u * s + v * c];
        for g in &gens {
            let n = [-g[1], g[0]];
            let len = n[0].hypot(n[1]);
            let reach: f64 = gens.iter().map(|h| (h[0] * n[0] + h[1] * n[1]).abs()).sum();
            worst = worst.max(((p[0] * n[0] + p[1] * n[1]).abs() - reach / 2.0) / len);
        }
    }
    worst
}

/// Unity's limit drag, in the system's units: `unit` is their size in px.
fn story_drag(sys: &mut Value, ps: &Value, unit_px: f64) {
    let Some(c) = module_on(ps, "ClampVelocityModule").filter(|c| mm_nonzero(c.get("drag"))) else {
        return;
    };
    if !sys["velocityClamp"].is_object() {
        sys["velocityClamp"] = json!({ "dampen": 0.0, "magnitude": { "mode": "const", "v": 0.0 } });
    }
    let clamp = &mut sys["velocityClamp"];
    clamp["drag"] = super::particles::story_mmscalar(&c["drag"]);
    clamp["dragSize"] = json!(flag(Some(c), "multiplyDragByParticleSize"));
    clamp["dragSpeed"] = json!(flag(Some(c), "multiplyDragByParticleVelocity"));
    clamp["unit"] = json!(unit_px);
}

const ORBIT_RATES: [&str; 3] = ["orbitalX", "orbitalY", "orbitalZ"];
const ORBIT_CENTRE: [&str; 3] = ["orbitalOffsetX", "orbitalOffsetY", "orbitalOffsetZ"];

fn paced(vm: &Value) -> bool {
    vm.get("speedModifier").is_some_and(|s| {
        s["minMaxState"].as_i64().unwrap_or(0) != 0
            || (s["scalar"].as_f64().unwrap_or(1.0) - 1.0).abs() > 1e-9
    })
}

fn orbits(vm: &Value) -> bool {
    ORBIT_RATES
        .iter()
        .chain(&["radial"])
        .any(|k| mm_nonzero(vm.get(*k)))
}

/// An orbit, a radial pull or a speed modifier is simulated in depth.
#[must_use]
pub fn orbits_or_paces(ps: &Value) -> bool {
    module_on(ps, "VelocityModule").is_some_and(|vm| paced(vm) || orbits(vm))
}

/// Unity turns each particle about the orbit's centre by `rate x dt` (radians, Y then X then Z applied last to first), pushes it `radial x dt` outward, and scales the whole step by the speed modifier.
pub fn story_orbit(sys: &mut Value, ps: &Value) {
    let Some(vm) = module_on(ps, "VelocityModule") else {
        return;
    };
    if paced(vm) {
        let fixed = matches!(vm["speedModifier"]["minMaxState"].as_i64(), Some(0 | 3));
        if fixed && sys["renderMode"].as_str() != Some("stretch") {
            sys["depth"]["pace"] = super::particles::story_mmscalar(&vm["speedModifier"]);
            need(sys, "velocityPace");
        } else {
            need(sys, "paceOther");
        }
    }
    if orbits(vm) {
        let fixed = ORBIT_RATES
            .iter()
            .chain(&ORBIT_CENTRE)
            .chain(&["radial"])
            .all(|k| vm[*k]["minMaxState"].as_i64().unwrap_or(0) == 0);
        if fixed && !flag(Some(vm), "inWorldSpace") && !world_simulation(ps) {
            let v = |k: &&str| vm[*k]["scalar"].as_f64().unwrap_or(0.0);
            sys["depth"]["orbit"] = json!({
                "rate": ORBIT_RATES.iter().map(v).collect::<Vec<_>>(),
                "centre": ORBIT_CENTRE.iter().map(v).collect::<Vec<_>>(),
                "radial": vm["radial"]["scalar"].as_f64().unwrap_or(0.0),
            });
            need(sys, "velocityOrbit");
        } else {
            need(sys, "orbitOther");
        }
    }
}

/// Module inputs the simulation does not carry: a force redrawn every frame, a Local limit under a scale that differs by axis.
fn unsimulated(sys: &mut Value, ps: &Value, axes: [[f64; 3]; 3]) {
    if module_on(ps, "ForceModule").is_some_and(|m| flag(Some(m), "randomizePerFrame")) {
        need(sys, "forceJitter");
    }
    let dragged = module_on(ps, "ClampVelocityModule").is_some_and(|c| mm_nonzero(c.get("drag")));
    if dragged && limit_is_local(ps) && uneven(axes) {
        need(sys, "clampUneven");
    }
}

/// A Local system's Local limit is measured in the emitter's own unscaled frame.
fn limit_is_local(ps: &Value) -> bool {
    !world_simulation(ps)
        && module_on(ps, "ClampVelocityModule").is_some_and(|c| !flag(Some(c), "inWorldSpace"))
}

/// Limit Velocity and Noise act on the 3D velocity and place, so their systems are simulated in depth.
#[must_use]
pub fn limits_or_wanders(ps: &Value) -> bool {
    let limited = module_on(ps, "ClampVelocityModule")
        .is_some_and(|c| c["dampen"].as_f64().unwrap_or(0.0) > 0.0 || mm_nonzero(c.get("drag")));
    let wanders = module_on(ps, "NoiseModule").is_some_and(|n| {
        let keys: &[&str] = if flag(Some(n), "separateAxes") {
            &["strength", "strengthY", "strengthZ"]
        } else {
            &["strength"]
        };
        keys.iter().any(|k| mm_nonzero(n.get(*k)))
    });
    limited || wanders
}

/// What Unity simulates along the camera's axis, in the emitter's own units: the runtime carries each vector through `spawn3.lin`, a World one by `unit`.
pub fn story_depth(sys: &mut Value, ps: &Value, unit_px: f64) {
    let mm = |v: Option<&Value>| v.map_or(Value::Null, super::particles::story_mmscalar);
    let mut depth =
        json!({ "cam": CAMERA_PX, "unit": WORLD_UNIT_PX, "world": world_simulation(ps) });
    for (key, name) in [("vol", "VelocityModule"), ("force", "ForceModule")] {
        let Some(m) = module_on(ps, name) else {
            continue;
        };
        let mut axes: Vec<Value> = ["x", "y", "z"].iter().map(|a| mm(m.get(*a))).collect();
        let mut keys: Vec<&mut Value> = axes
            .iter_mut()
            .flat_map(super::particles::scalar_keys)
            .collect();
        super::particles::module_form(&mut keys);
        let state = |a: &str| m[a]["minMaxState"].as_i64().unwrap_or(0);
        if state("y") != state("x") || state("z") != state("x") {
            need(sys, "axisStates");
        }
        if axes.iter().any(|a| !a.is_null()) {
            depth[key] = json!({ "axes": axes, "world": flag(Some(m), "inWorldSpace") });
        }
    }
    if let Some(c) = module_on(ps, "ClampVelocityModule") {
        if flag(Some(c), "separateAxis") {
            need(sys, "depthClampAxes");
        } else {
            let mut limit = mm(c.get("magnitude"));
            if limit.is_null() {
                limit = json!({ "mode": "const", "v": 0.0 });
            }
            scale_mm(
                &mut limit,
                if flag(Some(c), "inWorldSpace") {
                    WORLD_UNIT_PX
                } else {
                    unit_px
                },
            );
            sys["velocityClamp"]["magnitude"] = limit;
            sys["velocityClamp"]["dampen"] = json!(c["dampen"].as_f64().unwrap_or(0.0));
        }
    }
    if let Some(nm) = module_on(ps, "NoiseModule") {
        let keys: &[&str] = if flag(Some(nm), "separateAxes") {
            &["strength", "strengthY", "strengthZ"]
        } else {
            &["strength"]
        };
        let mut noise = json!({
            "strength": keys.iter().map(|k| mm(nm.get(*k))).collect::<Vec<_>>(),
            "frequency": nm["frequency"].as_f64().unwrap_or(0.5),
            "scroll": mm(nm.get("scrollSpeed")),
            "damping": flag(Some(nm), "damping"),
        });
        let amount = |key: &str, k: f64| {
            let mut v = mm(nm.get(key));
            if v.is_null() {
                v = json!({ "mode": "const", "v": 0.0 });
            }
            scale_mm(&mut v, k);
            v
        };
        let quality = nm["quality"].as_i64().unwrap_or(2);
        if quality != 2 {
            noise["quality"] = json!(quality);
        }
        let octaves = nm["octaves"].as_i64().unwrap_or(1);
        if octaves > 1 {
            noise["octaves"] = json!(octaves);
            noise["octaveMultiplier"] = json!(nm["octaveMultiplier"].as_f64().unwrap_or(0.5));
            noise["octaveScale"] = json!(nm["octaveScale"].as_f64().unwrap_or(2.0));
        }
        let position = &nm["positionAmount"];
        let whole = position["minMaxState"].as_i64().unwrap_or(0) == 0
            && (position["scalar"].as_f64().unwrap_or(1.0) - 1.0).abs() < 1e-9;
        if !whole {
            noise["position"] = amount("positionAmount", 1.0);
        }
        if mm_nonzero(nm.get("rotationAmount")) {
            noise["turn"] = amount("rotationAmount", NOISE_HALF);
            if matches!(sys["renderMode"].as_str(), Some("billboard" | "stretch")) {
                noise["turnSign"] = json!(-1);
            }
        }
        if mm_nonzero(nm.get("sizeAmount")) {
            noise["size"] = amount("sizeAmount", NOISE_HALF);
            if flag(ps.get("InitialModule"), "size3D") {
                need(sys, "noiseSize3");
            }
        }
        if flag(Some(nm), "remapEnabled") {
            need(sys, "noiseRemap");
        }
        if octaves > 1
            || quality != 2
            || !whole
            || noise.get("turn").is_some()
            || noise.get("size").is_some()
        {
            need(sys, "noiseKinds");
        }
        depth["noise"] = noise;
        match stage_noise_law(ps) {
            Ok(law) => depth["law"] = law,
            Err(forms) => depth["noiseForms"] = json!(forms),
        }
    } else if let Some(law) = stage_kid_law(ps) {
        depth["kidLaw"] = law;
    }
    sys["depth"] = depth;
    need(sys, "depth");
}

/// Every form of a stage system's motion under a Noise module that the engine's noise law was not run over: a World or Custom simulation; a quality other than High, separate axes, a strength or scroll speed that is not one constant, damping off, remap, a rotation or size amount, more than four octaves; Force, gravity, a World system's inherited velocity, external forces, collision, trigger; Velocity over Lifetime in World space, on curves, with an orbit, offset or radial curve, or a speed modifier other than one; Limit Velocity in World space, per axis, on two curves or with a drag.
fn stage_noise_forms(ps: &Value) -> Vec<&'static str> {
    let state = |v: Option<&Value>| v.and_then(|v| v["minMaxState"].as_i64()).unwrap_or(0);
    let mut out = Vec::new();
    let space = ps
        .get("moveWithTransform")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    match space {
        0 => {}
        1 => out.push("world space"),
        _ => out.push("custom space"),
    }
    if let Some(n) = module_on(ps, "NoiseModule") {
        match n["quality"].as_i64().unwrap_or(2) {
            2 => {}
            0 => out.push("noise quality 0"),
            1 => out.push("noise quality 1"),
            _ => out.push("noise quality other"),
        }
        if flag(Some(n), "separateAxes") {
            out.push("noise separate axes");
        } else if state(n.get("strength")) != 0 {
            out.push(match state(n.get("strength")) {
                1 => "noise strength curve",
                2 => "noise strength two curves",
                3 => "noise strength two constants",
                _ => "noise strength other",
            });
        }
        if !flag(Some(n), "damping") {
            out.push("noise damping off");
        }
        if flag(Some(n), "remapEnabled") {
            out.push("noise remap");
        }
        if state(n.get("scrollSpeed")) != 0 {
            out.push(match state(n.get("scrollSpeed")) {
                1 => "noise scroll speed curve",
                2 => "noise scroll speed two curves",
                3 => "noise scroll speed two constants",
                _ => "noise scroll speed other",
            });
        }
        for (key, form) in [
            ("rotationAmount", "noise rotation amount"),
            ("sizeAmount", "noise size amount"),
        ] {
            if mm_set(n.get(key)) || state(n.get(key)) != 0 {
                out.push(form);
            }
        }
        if !(1..=4).contains(&n["octaves"].as_i64().unwrap_or(1)) {
            out.push("noise octaves");
        }
    }
    if module_on(ps, "ForceModule").is_some() {
        out.push("force");
    }
    if mm_set(ps.pointer("/InitialModule/gravityModifier")) {
        out.push("gravity");
    }
    if space == 1 && module_on(ps, "InheritVelocityModule").is_some() {
        out.push("inherit velocity");
    }
    for (name, form) in [
        ("ExternalForcesModule", "external forces"),
        ("CollisionModule", "collision"),
        ("TriggerModule", "trigger"),
    ] {
        if module_on(ps, name).is_some() {
            out.push(form);
        }
    }
    if let Some(v) = module_on(ps, "VelocityModule") {
        if flag(Some(v), "inWorldSpace") {
            out.push("velocity in world space");
        }
        if ["x", "y", "z"]
            .iter()
            .any(|k| !matches!(state(v.get(*k)), 0 | 3))
        {
            out.push("velocity over lifetime curve");
        }
        if ORBIT_RATES
            .iter()
            .chain(&ORBIT_CENTRE)
            .chain(&["radial"])
            .any(|k| state(v.get(*k)) != 0)
        {
            out.push("orbit not constant");
        }
        if v.get("speedModifier")
            .is_some_and(|s| state(Some(s)) != 0 || s["scalar"].as_f64().unwrap_or(0.0) != 1.0)
        {
            out.push("speed modifier");
        }
    }
    if let Some(c) = module_on(ps, "ClampVelocityModule") {
        if flag(Some(c), "inWorldSpace") {
            out.push("limit in world space");
        }
        if flag(Some(c), "separateAxis") {
            out.push("limit separate axes");
        }
        if state(c.get("magnitude")) == 2 {
            out.push("limit magnitude two curves");
        }
        if mm_set(c.get("drag")) || state(c.get("drag")) != 0 {
            out.push("limit drag");
        }
    }
    out
}

/// The modules a stage system under a Noise module runs through on the engine's law: `lane_mods`' block where the first law's forms hold, the wide block where the forms of the second do, or every form of the second the system leaves.
fn stage_noise_law(ps: &Value) -> Result<Value, Vec<&'static str>> {
    if stage_noise_forms(ps).is_empty() {
        return match lane_mods(ps) {
            Some(Some(mods)) => Ok(mods),
            _ => Err(vec!["unread form"]),
        };
    }
    let forms = stage_wide_forms(ps);
    if !forms.is_empty() {
        return Err(forms);
    }
    stage_wide_law(ps).ok_or_else(|| vec!["unread form"])
}

/// A Velocity or Force over Lifetime module's three axes as lane curves, every axis in one MinMaxCurve state (the engine logs and does nothing otherwise).
fn wide_axes(m: &Value) -> Option<Value> {
    let state = |k: &str| {
        m.get(k)
            .and_then(|v| v["minMaxState"].as_i64())
            .unwrap_or(0)
    };
    if state("y") != state("x") || state("z") != state("x") {
        return None;
    }
    ["x", "y", "z"]
        .iter()
        .map(|k| match m.get(*k) {
            None => Some(json!(["const", 0.0])),
            Some(v) => lane_curve(v),
        })
        .collect::<Option<Vec<Value>>>()
        .map(Value::from)
}

/// Every form of a stage system's motion under a Noise module that the wide law was not run over: a Custom simulation; a noise quality other than High, Medium or Low, Medium or Low on more than one octave, more than four octaves, remap, a strength, scroll speed or position amount that cannot be read, a rotation or size amount that is not one constant, a size amount on a 3D size; Force drawn anew each frame, in World space or on axes in different states; gravity on two curves; a World system's inherited velocity other than Initial on one or two constants, or on a velocity the script sets; external forces, collision, trigger; Velocity over Lifetime in World space, on axes in different states, with an orbit, offset or radial, or a speed modifier other than one; Limit Velocity in World space, per axis, with a drag or on a magnitude that cannot be read.
fn stage_wide_forms(ps: &Value) -> Vec<&'static str> {
    let state = |v: Option<&Value>| v.and_then(|v| v["minMaxState"].as_i64()).unwrap_or(0);
    let mut out = Vec::new();
    let space = ps
        .get("moveWithTransform")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    if !matches!(space, 0 | 1) {
        out.push("custom space");
    }
    if let Some(n) = module_on(ps, "NoiseModule") {
        let quality = n["quality"].as_i64().unwrap_or(2);
        let octaves = n["octaves"].as_i64().unwrap_or(1);
        if !matches!(quality, 0..=2) {
            out.push("noise quality other");
        }
        if !(1..=4).contains(&octaves) {
            out.push("noise octaves");
        } else if matches!(quality, 0 | 1) && octaves != 1 {
            out.push("noise quality octaves");
        }
        if flag(Some(n), "remapEnabled") {
            out.push("noise remap");
        }
        let used: &[&str] = if flag(Some(n), "separateAxes") {
            &[
                "strength",
                "scrollSpeed",
                "positionAmount",
                "strengthY",
                "strengthZ",
            ]
        } else {
            &["strength", "scrollSpeed", "positionAmount"]
        };
        if used
            .iter()
            .any(|k| n.get(*k).and_then(lane_curve).is_none())
        {
            out.push("noise curve unread");
        }
        if state(n.get("rotationAmount")) != 0 {
            out.push("noise rotation amount");
        }
        if state(n.get("sizeAmount")) != 0 {
            out.push("noise size amount");
        } else if mm_set(n.get("sizeAmount")) && flag(ps.get("InitialModule"), "size3D") {
            out.push("noise size 3D");
        }
    }
    if let Some(f) = module_on(ps, "ForceModule") {
        if flag(Some(f), "randomizePerFrame") {
            out.push("force randomized");
        }
        if flag(Some(f), "inWorldSpace") {
            out.push("force in world space");
        }
        if wide_axes(f).is_none() {
            out.push("force axes");
        }
    }
    let gravity = ps.pointer("/InitialModule/gravityModifier");
    if mm_set(gravity) {
        if state(gravity) == 2 {
            out.push("gravity two curves");
        } else if gravity.and_then(lane_curve).is_none() {
            out.push("gravity unread");
        }
    }
    if space == 1
        && module_on(ps, "InheritVelocityModule").is_some_and(|iv| {
            wide_inherit(iv).is_none()
                || ps.get("emitterVelocityMode").and_then(Value::as_i64) == Some(2)
        })
    {
        out.push("inherit velocity");
    }
    for (name, form) in [
        ("ExternalForcesModule", "external forces"),
        ("CollisionModule", "collision"),
        ("TriggerModule", "trigger"),
    ] {
        if module_on(ps, name).is_some() {
            out.push(form);
        }
    }
    if let Some(v) = module_on(ps, "VelocityModule") {
        if flag(Some(v), "inWorldSpace") {
            out.push("velocity in world space");
        }
        if wide_axes(v).is_none() {
            out.push("velocity axes");
        }
        if ORBIT_RATES
            .iter()
            .chain(&ORBIT_CENTRE)
            .chain(&["radial"])
            .any(|k| {
                v.get(*k).is_some_and(|m| {
                    state(Some(m)) != 0 || m["scalar"].as_f64().unwrap_or(0.0) != 0.0
                })
            })
        {
            out.push("orbit not constant");
        }
        if v.get("speedModifier")
            .is_some_and(|s| state(Some(s)) != 0 || s["scalar"].as_f64().unwrap_or(0.0) != 1.0)
        {
            out.push("speed modifier");
        }
    }
    if let Some(c) = module_on(ps, "ClampVelocityModule") {
        if flag(Some(c), "inWorldSpace") {
            out.push("limit in world space");
        }
        if flag(Some(c), "separateAxis") {
            out.push("limit separate axes");
        }
        if c.get("drag")
            .is_some_and(|d| mm_set(Some(d)) || state(Some(d)) != 0)
        {
            out.push("limit drag");
        }
        if c.get("magnitude").and_then(lane_curve).is_none() {
            out.push("limit magnitude unread");
        }
    }
    out
}

/// The wide block of a system the second law covers: the modules in the lanes the references read (the noise in every strength, scroll, quality and amount form, Velocity and Force over Lifetime on their axes, gravity, Limit Velocity's magnitude, a World system's Initial inherited velocity), with the system's seed. `stage_law_basis` adds the system's axes and `stage_law_words` the engine's transform words.
fn stage_wide_law(ps: &Value) -> Option<Value> {
    module_on(ps, "NoiseModule")?;
    stage_wide_block(ps)
}

/// A Local system off the noise law that the wide law carries whole once it is born: no shape (the start routine sends every newborn along the identity frame's +Z, unit length to the word), one constant start speed, no gravity or Force, and the wide law's forms otherwise. Its block carries no noise and the start speed word; `settle_noise_law` keeps it only for a sub-emitter parent whose children ride the law.
fn stage_kid_law(ps: &Value) -> Option<Value> {
    let speed = ps.pointer("/InitialModule/startSpeed")?;
    let plain = ps
        .get("moveWithTransform")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        == 0
        && module_on(ps, "NoiseModule").is_none()
        && module_on(ps, "ShapeModule").is_none()
        && module_on(ps, "ForceModule").is_none()
        && !mm_set(ps.pointer("/InitialModule/gravityModifier"))
        && speed["minMaxState"].as_i64().unwrap_or(0) == 0
        && stage_wide_forms(ps).is_empty();
    let start = speed["scalar"]
        .as_f64()
        .filter(|s| plain && s.is_finite())?;
    let mut law = stage_wide_block(ps)?;
    law["wide"]["start"] = json!(start);
    Some(law)
}

fn wide_noise(ps: &Value) -> Option<Value> {
    let Some(n) = module_on(ps, "NoiseModule") else {
        return Some(Value::Null);
    };
    let num = |v: Option<&Value>, k: &str| v.and_then(|v| v[k].as_f64()).unwrap_or(0.0);
    let separate = flag(Some(n), "separateAxes");
    let axis = |k: &str| -> Option<Value> {
        if separate {
            lane_curve(n.get(k)?)
        } else {
            Some(json!(["const", 0.0]))
        }
    };
    let sized = mm_set(n.get("sizeAmount"));
    Some(json!({
        "frequency": num(Some(n), "frequency"),
        "damping": flag(Some(n), "damping"),
        "octaves": n["octaves"].as_i64().unwrap_or(1),
        "octaveScale": num(Some(n), "octaveScale"),
        "octaveMultiplier": num(Some(n), "octaveMultiplier"),
        "quality": n["quality"].as_i64().unwrap_or(2),
        "separate": separate,
        "strength": lane_curve(n.get("strength")?)?,
        "strengthY": axis("strengthY")?,
        "strengthZ": axis("strengthZ")?,
        "scrollSpeed": lane_curve(n.get("scrollSpeed")?)?,
        "positionAmount": lane_curve(n.get("positionAmount")?)?,
        "rotation": num(n.get("rotationAmount"), "scalar"),
        "size": if sized { json!(num(n.get("sizeAmount"), "scalar")) } else { Value::Null },
    }))
}

fn stage_wide_block(ps: &Value) -> Option<Value> {
    let num = |v: Option<&Value>, k: &str| v.and_then(|v| v[k].as_f64()).unwrap_or(0.0);
    let noise = wide_noise(ps)?;
    let axes_of = |name: &str| match module_on(ps, name) {
        None => Some(Value::Null),
        Some(m) => wide_axes(m),
    };
    let gravity = ps.pointer("/InitialModule/gravityModifier");
    let limit = match module_on(ps, "ClampVelocityModule") {
        None => Value::Null,
        Some(l) => json!({
            "magnitude": lane_curve(l.get("magnitude")?)?,
            "dampen": num(Some(l), "dampen"),
        }),
    };
    let world = ps.get("moveWithTransform").and_then(Value::as_i64) == Some(1);
    let inherit = match module_on(ps, "InheritVelocityModule").filter(|_| world) {
        None => Value::Null,
        Some(iv) => wide_inherit(iv)?,
    };
    let wide = json!({
        "world": world,
        "gravity": if mm_set(gravity) { lane_curve(gravity?)? } else { Value::Null },
        "velocity": axes_of("VelocityModule")?,
        "force": axes_of("ForceModule")?,
        "noise": noise,
        "limit": limit,
        "inherit": inherit,
    });
    let mut law = json!({ "seed": Value::Null, "wide": wide });
    if !flag(Some(ps), "autoRandomSeed") {
        law["seed"] = json!(
            ps.get("randomSeed")
                .and_then(Value::as_i64)
                .and_then(|v| u64::try_from(v.rem_euclid(1 << 32)).ok())
        );
    }
    Some(law)
}

/// The wide block a system carries, settled or (a kid law parent's) still waiting on `settle_noise_law`.
fn law_wide(sys: &mut Value) -> Option<&mut Value> {
    let key = if sys.pointer("/depth/law/wide").is_some() {
        "/depth/law/wide"
    } else {
        "/depth/kidLaw/wide"
    };
    sys.pointer_mut(key)
}

/// The system's own axes in px per unit, row-major as `spawn3.lin` lays them out, in a wide block: the runtime builds the transform words the modules read from them (a World system's spawn replaces the z column of `spawn3.lin`, so the block carries the axes themselves).
pub fn stage_law_basis(sys: &mut Value, axes: [[f64; 3]; 3]) {
    if let Some(wide) = law_wide(sys) {
        wide["basis"] = json!((0..9).map(|k| axes[k % 3][k / 3]).collect::<Vec<f64>>());
    }
}

/// Initial inherited velocity on a constant or two constants, the multiplier the wide law adds at birth.
fn wide_inherit(iv: &Value) -> Option<Value> {
    if iv.get("m_Mode").and_then(Value::as_i64).unwrap_or(0) != 0 {
        return None;
    }
    let m = lane_curve(iv.get("m_Curve")?)?;
    matches!(m[0].as_str(), Some("const" | "two")).then_some(m)
}

/// One transform as the engine stores it: place, rotation (x, y, z, w) and scale, single words.
pub type EngineTrs = ([f32; 3], [f32; 4], [f32; 3]);

const ENGINE_CANVAS: EngineTrs = ([0.0, 0.0, 90.0], [0.0, 0.0, 0.0, 1.0], [0.01, 0.01, 0.01]);

/// What the particle system's transform routine writes, single words: the local-to-world columns (column j at 3j to 3j + 2) and the world place, their inverse's, and the scale triple.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct EngineWords {
    pub l2w: [f32; 9],
    pub pos: [f32; 3],
    pub w2l: [f32; 9],
    pub wpos: [f32; 3],
    pub scale: [f32; 3],
}

fn engine_quat_rows([x, y, z, w]: [f32; 4]) -> [f32; 9] {
    let (x2, y2, z2) = (2.0 * x, 2.0 * y, 2.0 * z);
    let diag = |a: f32, a2: f32, b: f32, b2: f32| (a * -a2 + b * -b2) + 1.0;
    let off = |a: f32, a2: f32, b: f32, b2: f32| (a * a2 + b * b2) + 0.0;
    [
        diag(y, y2, z, z2),
        off(w, -z2, y, x2),
        off(z, x2, w, y2),
        off(x, y2, w, z2),
        diag(z, z2, x, x2),
        off(w, -x2, z, y2),
        off(w, -y2, x, z2),
        off(y, z2, w, x2),
        diag(x, x2, y, y2),
    ]
}

fn engine_chain_quat(nodes: &[EngineTrs]) -> [f32; 4] {
    let mut c = nodes[0].1;
    for &(_, [px, py, pz, pw], s) in &nodes[1..] {
        let flip = |v: f32, a: f32, b: f32| {
            if a.is_sign_negative() == b.is_sign_negative() {
                v
            } else {
                -v
            }
        };
        let (cx, cy, cz, cw) = (
            flip(c[0], s[1], s[2]),
            flip(c[1], s[0], s[2]),
            flip(c[2], s[0], s[1]),
            c[3],
        );
        c = [
            -(((pz * cy - py * cz) - pw * cx) - px * cw),
            -(((px * cz - pz * cx) - pw * cy) - py * cw),
            -(((py * cx - pw * cz) - pz * cw) - px * cy),
            ((pw * cw - px * cx) - pz * cz) - py * cy,
        ];
    }
    c
}

/// `u + (R - 1) u` with the routine's own terms: row i is `(u_i + a_i0 u_x) + (a_i1 u_y + a_i2 u_z)`.
fn engine_turn_point([x, y, z, w]: [f32; 4], u: [f32; 3]) -> [f32; 3] {
    let (x2, y2, z2) = (2.0 * x, 2.0 * y, 2.0 * z);
    let d = |a: f32, b: f32, c: f32, e: f32| a * b - c * e;
    let a = [
        [d(y, -y2, z, z2), d(w, -z2, y, -x2), d(z, x2, w, -y2)],
        [d(x, y2, w, -z2), d(z, -z2, x, x2), d(w, -x2, z, -y2)],
        [d(w, -y2, x, -z2), d(y, z2, w, -x2), d(x, -x2, y, y2)],
    ];
    std::array::from_fn(|i| (u[i] + a[i][0] * u[0]) + (a[i][1] * u[1] + a[i][2] * u[2]))
}

/// The inverse of `[cols | t]`: cross products of the columns over the determinant (third term added last), each times its reciprocal, the place last; all zero when the determinant's square, widened, is under 1e-25.
fn engine_inverse(cols: &[f32; 9], t: [f32; 3]) -> ([f32; 9], [f32; 3]) {
    let a = [cols[0], cols[1], cols[2]];
    let b = [cols[3], cols[4], cols[5]];
    let d = [cols[6], cols[7], cols[8]];
    let e0 = a[0] * b[1] * d[2] - a[0] * b[2] * d[1];
    let e1 = a[1] * b[2] * d[0] - a[1] * b[0] * d[2];
    let e2 = a[2] * b[0] * d[1] - a[2] * b[1] * d[0];
    let det = e2 + (e0 + e1);
    if f64::from(det * det) < 1e-25 {
        return ([0.0; 9], [0.0; 3]);
    }
    let r = 1.0 / det;
    let x = |p: [f32; 3], i: usize, j: usize, q: [f32; 3]| p[i] * q[j] - p[j] * q[i];
    let rows = [
        [x(b, 1, 2, d) * r, x(b, 0, 2, d) * -r, x(b, 0, 1, d) * r],
        [
            -(x(a, 1, 2, d) * r),
            -(x(a, 0, 2, d) * -r),
            -(x(a, 0, 1, d) * r),
        ],
        [x(a, 1, 2, b) * r, x(a, 0, 2, b) * -r, x(a, 0, 1, b) * r],
    ];
    let inv: [f32; 9] = std::array::from_fn(|k| rows[k % 3][k / 3]);
    let wpos = std::array::from_fn(|i| -(inv[6 + i] * t[2] + (inv[i] * t[0] + inv[3 + i] * t[1])));
    (inv, wpos)
}

/// The particle system's transform routine on a chain (own first, the prefab root last) under the story canvas: Hierarchy scaling (0) the world matrix and its lossy scale, Local (1) the world place and rotation with the system's own scale. None for another mode or an empty chain.
#[must_use]
pub fn engine_words(chain: &[EngineTrs], scaling: i64) -> Option<EngineWords> {
    if chain.is_empty() || !matches!(scaling, 0 | 1) {
        return None;
    }
    let mut nodes = chain.to_vec();
    nodes.push(ENGINE_CANVAS);
    let q = engine_chain_quat(&nodes);
    let (l2w, pos, scale) = if scaling == 1 {
        let r = engine_quat_rows(q);
        let own = nodes[0].2;
        let l2w: [f32; 9] = std::array::from_fn(|k| own[k / 3] * r[3 * (k % 3) + k / 3]);
        let mut u = nodes[0].0;
        for &(p, rot, s) in &nodes[1..] {
            let turned = engine_turn_point(rot, std::array::from_fn(|i| u[i] * s[i]));
            u = std::array::from_fn(|i| p[i] + turned[i]);
        }
        (l2w, u, own)
    } else {
        let rows = |t: &EngineTrs| -> [[f32; 4]; 3] {
            let r = engine_quat_rows(t.1);
            std::array::from_fn(|i| {
                [
                    r[3 * i] * t.2[0],
                    r[3 * i + 1] * t.2[1],
                    r[3 * i + 2] * t.2[2],
                    t.0[i],
                ]
            })
        };
        let mut m = rows(&nodes[0]);
        for t in &nodes[1..] {
            let p = rows(t);
            m = std::array::from_fn(|i| {
                std::array::from_fn(|j| {
                    let v = p[i][0] * m[0][j] + (p[i][1] * m[1][j] + p[i][2] * m[2][j]);
                    if j == 3 { p[i][3] + v } else { v }
                })
            });
        }
        let l2w: [f32; 9] = std::array::from_fn(|k| m[k % 3][k / 3]);
        let r = engine_quat_rows([-q[0], -q[1], -q[2], q[3]]);
        let scale = std::array::from_fn(|j| {
            r[3 * j] * l2w[3 * j] + (r[3 * j + 1] * l2w[3 * j + 1] + r[3 * j + 2] * l2w[3 * j + 2])
        });
        (l2w, [m[0][3], m[1][3], m[2][3]], scale)
    };
    let (w2l, wpos) = engine_inverse(&l2w, pos);
    Some(EngineWords {
        l2w,
        pos,
        w2l,
        wpos,
        scale,
    })
}

/// A game object's transform chain as the engine stores it, own first and the root last.
#[must_use]
pub fn engine_chain(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> Vec<EngineTrs> {
    let mut out = Vec::new();
    let mut cur = go_tf.get(&go).copied();
    for _ in 0..256 {
        let Some((4, tf)) = cur.and_then(|t| objects.get(&t)) else {
            break;
        };
        let c = |field: &str, k: &str, d: f64| {
            tf.get(field)
                .and_then(|r| r.get(k))
                .and_then(Value::as_f64)
                .unwrap_or(d) as f32
        };
        out.push((
            ["x", "y", "z"].map(|k| c("m_LocalPosition", k, 0.0)),
            [("x", 0.0), ("y", 0.0), ("z", 0.0), ("w", 1.0)]
                .map(|(k, d)| c("m_LocalRotation", k, d)),
            ["x", "y", "z"].map(|k| c("m_LocalScale", k, 1.0)),
        ));
        cur = tf.get("m_Father").and_then(get_path_id).filter(|&f| f != 0);
    }
    out
}

/// The transform words a wide block's modules read, as the engine writes them for the system's chain in its scaling mode: the local-to-world columns, their inverse's and the scale triple. The place follows the stage, so only a kid law block (`start`) carries it, at the prefab's own root: the Birth record adds it to its particles' places. A World block under Local scaling also carries the node's own rotation words, which state +0x10c turns a kid's shape by.
pub fn stage_law_words(sys: &mut Value, chain: &[EngineTrs], scaling: i64) {
    let Some(w) = engine_words(chain, scaling) else {
        return;
    };
    if let Some(wide) = law_wide(sys) {
        let list = |v: &[f32]| v.iter().map(|&x| f64::from(x)).collect::<Vec<f64>>();
        wide["words"] =
            json!({ "l2w": list(&w.l2w), "w2l": list(&w.w2l), "scale": list(&w.scale) });
        if wide["start"].is_number() {
            wide["words"]["pos"] = json!(list(&w.pos));
        }
        if wide["world"] == true && scaling == 1 {
            wide["words"]["rot"] = json!(list(&chain[0].1));
        }
    }
}

/// A block with the node's rotation words also carries the start speed words, a constant or two (`lane_curve`'s form): a World kid's start velocity is that word times the shape's direction (0x7ea58c).
pub fn stage_law_speed(sys: &mut Value, ps: &Value) {
    let Some(speed) = ps
        .pointer("/InitialModule/startSpeed")
        .filter(|s| matches!(s["minMaxState"].as_i64().unwrap_or(0), 0 | 3))
        .and_then(lane_curve)
    else {
        return;
    };
    if let Some(wide) = law_wide(sys).filter(|w| w["words"]["rot"].is_array()) {
        wide["words"]["speed"] = speed;
    }
}

/// A stage system under a Noise module needs `noiseLaw` while its law block stands and `noiseForm` otherwise. A World sub-emitter's child rides the law (its births inherit the parent particle's velocity word as the engine carries it) and a Local stretched system's cull box reads the law's own words; a Local child and a World stretched box keep the depth path, named (the child's law body would stand about the birth point, not its system, and the box reads Local bodies only); a UI system carries neither. A kid law block stands (`kidLaw`) only on a Local parent, itself no child, UI system or cull box, with a child on the law in World space: the Birth record turns that parent's own velocity words.
pub fn settle_noise_law(meta: &mut Value) {
    for s in meta["systems"].as_array_mut().into_iter().flatten() {
        if !s["depth"]["noise"].is_object() {
            continue;
        }
        let ui = s.get("uiNode").is_some();
        let kid = !s["subEmitterOf"].is_null();
        let boxed = s["culling"]["anim"].is_object();
        let Some(depth) = s.get_mut("depth").and_then(Value::as_object_mut) else {
            continue;
        };
        if ui {
            depth.remove("law");
            depth.remove("noiseForms");
            continue;
        }
        let mut forms: Vec<Value> = depth
            .get("noiseForms")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let law = depth.get("law").filter(|l| l.is_object());
        let world = law
            .and_then(|l| l.pointer("/wide/world"))
            .and_then(Value::as_bool)
            == Some(true);
        if law.is_some() && kid && !world {
            forms.push(json!("sub-emitter child in Local space"));
        }
        if law.is_some() && boxed && world {
            forms.push(json!("stretched box with noise in World space"));
        }
        let law = forms.is_empty() && depth.get("law").is_some_and(Value::is_object);
        if law {
            depth.remove("noiseForms");
        } else {
            depth.remove("law");
            depth.insert("noiseForms".to_string(), Value::from(forms));
        }
        need(s, if law { "noiseLaw" } else { "noiseForm" });
    }
    let riders: Vec<Value> = meta["systems"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| s["depth"].pointer("/law/wide/world") == Some(&json!(true)))
        .map(|s| s["subId"].clone())
        .filter(|id| !id.is_null())
        .collect();
    for s in meta["systems"].as_array_mut().into_iter().flatten() {
        let Some(block) = s
            .get_mut("depth")
            .and_then(Value::as_object_mut)
            .and_then(|d| d.remove("kidLaw"))
        else {
            continue;
        };
        let parent = s.get("uiNode").is_none()
            && s["subEmitterOf"].is_null()
            && !s["culling"]["anim"].is_object()
            && s["subLinks"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|l| riders.contains(&l["childId"]));
        if parent {
            s["depth"]["law"] = block;
            need(s, "kidLaw");
        }
    }
}

/// A counted child past the second link that emits over distance rebuilds its remainder from its parent particle's own-space speed, which only a kid law parent's words carry; under any other parent it keeps the old count.
pub fn settle_kid_tally(meta: &mut Value) {
    let worded: Vec<Value> = meta["systems"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| s["depth"]["law"]["wide"]["start"].is_number())
        .flat_map(|s| s["subLinks"].as_array().cloned().unwrap_or_default())
        .map(|l| l["childId"].clone())
        .collect();
    for s in meta["systems"].as_array_mut().into_iter().flatten() {
        let tallied = s[EMIT_LAW] == json!(true)
            && s["subTally"].is_array()
            && !s["rateOverDistance"].is_null();
        if tallied && !worded.contains(&s["subId"]) {
            unmark_emit_law(s, true);
        }
    }
}

/// A shapeless emitter simulated in depth: every particle leaves the origin along +Z of the emitter's matrix, a World one along the unit +Z.
fn spawn_point(sys: &mut Value, ps: &Value, axes: [[f64; 3]; 3], unit_px: f64) -> bool {
    let mut cols = axes;
    if world_simulation(ps) {
        if col_len(cols[2]) < 1e-12 {
            return false;
        }
        cols[2] = norm3(cols[2]).map(|v| v * WORLD_UNIT_PX);
    }
    sys["spawn3"] = json!({
        "type": SHAPE_NONE,
        "lin": (0..9).map(|k| cols[k % 3][k / 3]).collect::<Vec<f64>>(),
        "unit": unit_px,
        "rot": unity_euler([0.0; 3]).iter().flatten().collect::<Vec<_>>(),
        "scale": [1.0, 1.0, 1.0],
        "pos": [0.0, 0.0, 0.0],
        "radius": 0.0,
        "thickness": 1.0,
        "arc": 360.0,
        "boxThickness": [0.0, 0.0, 0.0],
        "randomDir": 0.0,
        "spherical": 0.0,
        "randomPos": 0.0,
    });
    if let Some(o) = sys.as_object_mut() {
        o.remove("emitDir");
    }
    need(sys, "spawn3");
    true
}

const MESH_PLACE_VERTEX: i64 = 0;

/// A Mesh shape placed at random and left at rest: a vertex of the mesh, each as likely, or a point of its surface, each triangle as likely as its area. Unity's Loop and PingPong modes walk vertices and edges only; a triangle is drawn at random whatever the mode.
fn mesh_spawn(
    sys: &mut Value,
    ps: &Value,
    shape: &Value,
    axes: [[f64; 3]; 3],
    unit_px: f64,
    about_axis: bool,
) -> bool {
    let points = sys["shape"]["meshPoints"].take();
    let triangles = sys["shape"]["meshTriangles"].take();
    let tinted = sys["shape"]["meshTinted"].take().as_bool() == Some(true);
    let colors = sys["shape"]["meshColors"].take();
    if let Some(o) = sys["shape"].as_object_mut() {
        o.retain(|k, _| !k.starts_with("mesh") || k == "meshQuad" || k == "meshShapeType");
    }
    let place = shape
        .get("placementMode")
        .and_then(Value::as_i64)
        .unwrap_or(-1);
    let spawn = |k: &str| {
        shape
            .pointer(&format!("/m_MeshSpawn/{k}"))
            .and_then(Value::as_f64)
    };
    let tint = flag(Some(shape), "m_UseMeshColors") && tinted;
    let looped = place != MESH_PLACE_TRIANGLE
        && (spawn("mode").unwrap_or(0.0) != 0.0 || spawn("spread").unwrap_or(0.0) != 0.0);
    let plain = !mm_nonzero(ps.pointer("/InitialModule/startSpeed"))
        && !flag(Some(shape), "m_UseMeshMaterialIndex")
        && shape["m_MeshNormalOffset"].as_f64().unwrap_or(0.0) == 0.0
        && !about_axis
        && points.is_array()
        && matches!(place, MESH_PLACE_VERTEX | MESH_PLACE_TRIANGLE)
        && unit_px >= 1e-9;
    if looped || !plain || (tint && !colors.is_array()) {
        need(
            sys,
            if looped {
                "shapeMeshLoop"
            } else {
                "shapeMeshOther"
            },
        );
        return false;
    }
    let (rot, scale, pos) = shape_frame(shape);
    let num = |k: &str| shape.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    sys["spawn3"] = json!({
        "type": SHAPE_MESH,
        "lin": (0..9).map(|k| axes[k % 3][k / 3]).collect::<Vec<f64>>(),
        "unit": unit_px,
        "rot": rot.iter().flatten().collect::<Vec<_>>(),
        "scale": scale,
        "pos": pos,
        "radius": 0.0,
        "thickness": 1.0,
        "arc": 360.0,
        "boxThickness": [0.0, 0.0, 0.0],
        "randomDir": 0.0,
        "spherical": 0.0,
        "randomPos": num("randomPositionAmount"),
        "points": points.as_array().into_iter().flatten().flat_map(|p| p.as_array().cloned().unwrap_or_default()).collect::<Vec<_>>(),
    });
    if place == MESH_PLACE_TRIANGLE {
        sys["spawn3"]["triangles"] = triangles;
    }
    if tint {
        sys["spawn3"]["colors"] = colors;
        need(sys, "shapeMeshColor");
    }
    if let Some(o) = sys.as_object_mut() {
        o.remove("emitDir");
    }
    need(sys, "shapeMesh");
    need(sys, "spawn3");
    true
}

/// A Mesh shape the flat box draws exactly: the built-in Quad, a random point of its surface, particles left at rest.
fn mesh_shape_is_box(sys: &Value, ps: &Value, shape: &Value) -> bool {
    let random = shape
        .pointer("/m_MeshSpawn/mode")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        == 0;
    sys["shape"]["meshQuad"].as_bool() == Some(true)
        && shape.get("placementMode").and_then(Value::as_i64) == Some(MESH_PLACE_TRIANGLE)
        && random
        && !mm_nonzero(ps.pointer("/InitialModule/startSpeed"))
}

/// Unity draws a point and a direction in the shape's own 3D frame and carries both through the emitter's matrix; shapes the flat emitter cannot lay out take `spawn3`, and so does every shape of a system simulated in depth. A shape type outside the ten the runtime lays out (the shells, donut, rectangle and the renderer and sprite shapes) is held as `shapeType`.
pub fn story_spawn(
    sys: &mut Value,
    ps: &Value,
    axes: [[f64; 3]; 3],
    unit_px: f64,
    deep: bool,
) -> bool {
    let Some(shape) = module_on(ps, "ShapeModule") else {
        return deep && unit_px >= 1e-9 && spawn_point(sys, ps, axes, unit_px);
    };
    let ty = shape.get("type").and_then(Value::as_i64).unwrap_or(-1);
    if !matches!(
        ty,
        SHAPE_SPHERE
            | SHAPE_HEMISPHERE
            | SHAPE_CONE
            | SHAPE_BOX
            | SHAPE_MESH
            | SHAPE_CONE_VOLUME
            | SHAPE_CIRCLE
            | SHAPE_EDGE
            | SHAPE_BOX_SHELL
            | SHAPE_BOX_EDGE
    ) {
        need(sys, "shapeType");
    }
    let (rot, scale, pos) = shape_frame(shape);
    let rot_deg = vec3_of(shape.get("m_Rotation"), 0.0);
    let moving = mm_nonzero(ps.pointer("/InitialModule/startSpeed"));
    let im = ps.get("InitialModule");
    let rm = module_on(ps, "RotationModule");
    let turns = mm_nonzero(im.and_then(|m| m.get("startRotation")))
        || rm.is_some_and(|m| mm_nonzero(m.get("curve")));
    let about_axis = sys["renderMode"].as_str() == Some("mesh")
        && turns
        && !flag(im, "rotation3D")
        && !flag(rm, "separateAxes");
    if ty == SHAPE_MESH && !mesh_shape_is_box(sys, ps, shape) {
        return mesh_spawn(sys, ps, shape, axes, unit_px, about_axis);
    }
    let cone = matches!(ty, SHAPE_CONE | SHAPE_CONE_VOLUME);
    let drawn = cone
        || matches!(
            ty,
            SHAPE_SPHERE
                | SHAPE_HEMISPHERE
                | SHAPE_BOX
                | SHAPE_CIRCLE
                | SHAPE_EDGE
                | SHAPE_BOX_SHELL
                | SHAPE_BOX_EDGE
        );
    if about_axis && (!drawn || cone || ty == SHAPE_EDGE || world_simulation(ps) || uneven(axes)) {
        need(sys, "turnAxisShape");
    }
    let num = |k: &str, d: f64| shape.get(k).and_then(Value::as_f64).unwrap_or(d);
    let scattered = num("randomPositionAmount", 0.0) != 0.0
        || (ty == SHAPE_CONE && num("randomDirectionAmount", 0.0) != 0.0);
    let wanted = match ty {
        SHAPE_SPHERE | SHAPE_HEMISPHERE | SHAPE_BOX_SHELL | SHAPE_BOX_EDGE => true,
        SHAPE_BOX => deep || about_axis || box_fit_error(axes, rot_deg, scale) > BOX_FIT_PX,
        SHAPE_CIRCLE => deep || about_axis || (uneven(axes) && moving),
        SHAPE_CONE | SHAPE_CONE_VOLUME => (deep || scattered) && !about_axis,
        SHAPE_EDGE => deep && !about_axis,
        _ => false,
    };
    if !wanted || unit_px < 1e-9 {
        if num("randomPositionAmount", 0.0) != 0.0 {
            need(sys, "shapeRandomPos");
        }
        if ty == SHAPE_CONE && num("randomDirectionAmount", 0.0) != 0.0 {
            need(sys, "coneRandomDir");
        }
        return false;
    }
    let arc = |k: &str| shape.pointer(&format!("/arc/{k}")).and_then(Value::as_f64);
    let spread = arc("mode").unwrap_or(0.0) == ARC_BURST_SPREAD as f64;
    let turning = arc("mode").unwrap_or(0.0) == ARC_LOOP as f64;
    let pace = shape
        .pointer("/arc/speed")
        .filter(|s| turning && s.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) == 0);
    if arc("mode").unwrap_or(0.0) != 0.0 && !spread {
        need(
            sys,
            if pace.is_some() {
                "spawnArc"
            } else {
                "spawnArcOther"
            },
        );
    }
    sys["spawn3"] = json!({
        "type": ty,
        "lin": (0..9).map(|k| axes[k % 3][k / 3]).collect::<Vec<f64>>(),
        "unit": unit_px,
        "rot": rot.iter().flatten().collect::<Vec<_>>(),
        "scale": scale,
        "pos": pos,
        "radius": shape.pointer("/radius/value").and_then(Value::as_f64).unwrap_or(0.0),
        "thickness": num("radiusThickness", 1.0),
        "arc": arc("value").unwrap_or(360.0),
        "boxThickness": vec3_of(shape.get("boxThickness"), 0.0),
        "randomDir": num("randomDirectionAmount", 0.0),
        "spherical": num("sphericalDirectionAmount", 0.0),
        "randomPos": num("randomPositionAmount", 0.0),
    });
    if cone {
        sys["spawn3"]["angle"] = json!(num("angle", 0.0));
        sys["spawn3"]["length"] = json!(num("length", 0.0));
    }
    if ty == SHAPE_EDGE {
        let along = |k: &str| {
            shape
                .pointer(&format!("/radius/{k}"))
                .and_then(Value::as_f64)
        };
        if along("mode").unwrap_or(0.0) != 0.0 {
            need(sys, "spawnArcOther");
        }
        if along("spread").unwrap_or(0.0) > 0.0 {
            sys["spawn3"]["radiusSpread"] = json!(along("spread"));
        }
    }
    if spread {
        sys["spawn3"]["arcMode"] = json!(ARC_BURST_SPREAD);
    }
    if let Some(speed) = pace {
        sys["spawn3"]["arcMode"] = json!(ARC_LOOP);
        sys["spawn3"]["arcSpeed"] = speed["scalar"].clone();
    }
    if arc("spread").unwrap_or(0.0) > 0.0 {
        sys["spawn3"]["arcSpread"] = json!(arc("spread"));
    }
    if about_axis {
        sys["spawn3"]["axis"] = json!(true);
        need(sys, "turnAxis");
    }
    if let Some(o) = sys.as_object_mut() {
        o.remove("emitDir");
    }
    need(sys, "spawn3");
    true
}

/// Whether a particle can move toward or away from the story camera: Unity shortens and skews a stretched quad by that depth velocity, which the runtime's in-plane simulation does not carry.
#[must_use]
pub fn leaves_the_plane(ps: &Value, axes: [[f64; 3]; 3]) -> bool {
    let deep = |v: [f64; 3]| {
        let w: [f64; 3] = std::array::from_fn(|row| (0..3).map(|c| axes[c][row] * v[c]).sum());
        w[2].abs() > 1e-6 * col_len(w).max(1e-12)
    };
    let unit = |j: usize| -> [f64; 3] { std::array::from_fn(|i| if i == j { 1.0 } else { 0.0 }) };
    let emitted = mm_nonzero(ps.pointer("/InitialModule/startSpeed"))
        && match module_on(ps, "ShapeModule") {
            None => deep(unit(2)),
            Some(shape) => {
                let (rot, scale, _) = shape_frame(shape);
                let axis = |j: usize| -> [f64; 3] { std::array::from_fn(|i| rot[i][j] * scale[j]) };
                let num = |k: &str| shape.get(k).and_then(Value::as_f64).unwrap_or(0.0);
                let scattered =
                    num("randomDirectionAmount") != 0.0 || num("sphericalDirectionAmount") != 0.0;
                let along = if scale[2].abs() < 1e-30 {
                    unit(2)
                } else {
                    axis(2)
                };
                scattered
                    || match shape.get("type").and_then(Value::as_i64).unwrap_or(-1) {
                        SHAPE_SPHERE | SHAPE_HEMISPHERE => true,
                        SHAPE_BOX | SHAPE_BOX_SHELL | SHAPE_BOX_EDGE => deep(along),
                        SHAPE_CIRCLE => deep(axis(0)) || deep(axis(1)),
                        SHAPE_EDGE => deep(axis(1)),
                        SHAPE_CONE | SHAPE_CONE_VOLUME => {
                            deep(along) || (num("angle") > 1e-6 && (deep(axis(0)) || deep(axis(1))))
                        }
                        // No stretched story system has another shape type; one that appears is held.
                        _ => true,
                    }
            }
        };
    let pushed = ["VelocityModule", "ForceModule"].iter().any(|name| {
        module_on(ps, name).is_some_and(|m| {
            let world = m.get("inWorldSpace").and_then(Value::as_bool) == Some(true);
            (0..3).any(|j| {
                mm_nonzero(m.get(["x", "y", "z"][j])) && if world { j == 2 } else { deep(unit(j)) }
            })
        })
    });
    emitted || pushed
}

fn uneven(axes: [[f64; 3]; 3]) -> bool {
    let lens = axes.map(col_len);
    let (lo, hi) = (
        lens.iter().copied().fold(f64::MAX, f64::min),
        lens.iter().copied().fold(0.0, f64::max),
    );
    hi > 1e-9 && (hi - lo) / hi > 1e-3
}

/// A shapeless emitter and a box send every particle one way: the shape's +Z through the emitter's matrix, +Z of the matrix itself for a World system with no shape.
pub fn aim_straight(sys: &mut Value, ps: &Value, axes: [[f64; 3]; 3], unit_px: f64) {
    let through = |z: [f64; 3]| -> [f64; 3] {
        std::array::from_fn(|row| (0..3).map(|c| axes[c][row] * z[c]).sum())
    };
    let d = match module_on(ps, "ShapeModule") {
        None if world_simulation(ps) => norm3(through([0.0, 0.0, 1.0])).map(|v| v * WORLD_UNIT_PX),
        None => through([0.0, 0.0, 1.0]),
        Some(shape) if shape.get("type").and_then(Value::as_i64) == Some(SHAPE_BOX) => {
            let (rot, scale, _) = shape_frame(shape);
            let z = if scale[2].abs() < 1e-30 {
                [0.0, 0.0, 1.0]
            } else {
                [0, 1, 2].map(|i| rot[i][2] * scale[2].signum())
            };
            through(z)
        }
        Some(_) => return,
    };
    let screen = d[0].hypot(d[1]);
    if col_len(d) < 1e-9 || unit_px < 1e-9 {
        return;
    }
    if screen > 1e-6 {
        sys["emitDir"] = json!([d[0] / screen, d[1] / screen]);
    } else if let Some(o) = sys.as_object_mut() {
        o.remove("emitDir");
    }
    if let Some(v) = sys.get_mut("startSpeed") {
        scale_mm(v, screen / unit_px);
    }
}

pub fn mark_client_prefab(dir: &Path, stem: &str) {
    if std::fs::create_dir_all(dir).is_ok() {
        let _ = super::failures::write(dir.join(format!("{stem}{CLIENT_SUFFIX}")), "{}");
    }
}

pub const CLIENT_SUFFIX: &str = "[client].json";

/// Marks a bundle's prefabs before any object is read: by path for a one-prefab bundle, by container for `fx`.
pub fn mark_client_bundle(out_root: &Path, bundle_rel: &Path, container: &[String]) -> usize {
    if let Some(rel) = effect_rel_dir(bundle_rel) {
        let stem = rel.file_name().and_then(|s| s.to_str()).unwrap_or_default();
        mark_client_prefab(&out_root.join(&rel), stem);
        return 1;
    }
    let Some(kind) = fx_kind_dir(bundle_rel) else {
        return 0;
    };
    let mut n = 0;
    for path in container
        .iter()
        .filter(|p| p.to_ascii_lowercase().ends_with(".prefab"))
    {
        let Some(stem) = Path::new(path).file_stem().and_then(|s| s.to_str()) else {
            continue;
        };
        let stem = stem.to_ascii_lowercase();
        mark_client_prefab(&out_root.join(&kind).join(&stem), &stem);
        n += 1;
    }
    n
}

/// A prefab with no exportable system still gets a header, so the reader knows the client has it.
#[must_use]
pub fn export_effect(
    objects: &HashMap<i64, (i32, Value)>,
    resources: &HashMap<String, Vec<u8>>,
    out_root: &Path,
    rel_dir: &Path,
    opts: Options,
) -> Summary {
    if let Some(stem) = rel_dir.file_name().and_then(|s| s.to_str()) {
        mark_client_prefab(&out_root.join(rel_dir), stem);
    }
    let mut objects = objects.clone();
    normalize_transforms(&mut objects);
    let stem = rel_dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("effect")
        .to_string();
    let mut collected = collect(&objects, resources, opts);
    hold_stage_materials(&objects, &mut collected.particles);
    add_cue_frames(&objects, &mut collected.particles, &collected.owners);
    let effect_item = find_effect_item(&objects);
    let camera = camera_ortho_size(&objects);
    let type_trees = has_script_fields(&objects);
    let mut summary = Summary {
        files: 0,
        systems: collected.particles.len(),
        roots: collected.roots.clone(),
        skips: collected.skips.clone(),
        unmatched: collected.unmatched.clone(),
        unturned: Vec::new(),
        effect_item,
        camera_ortho_size: camera,
        type_trees,
        post: post_blur(&objects),
        anim: super::avg_mesh::AnimSummary::default(),
        sub_emitters: collected.sub_emitters.clone(),
        unhonoured: unhonoured(&objects, &collected.particles),
        orders: renderer_orders(&objects, None),
    };
    let dir = out_root.join(rel_dir);
    let tex_dir = dir.join(format!("{stem}[particles]"));
    let roots = prefab_roots(&objects);
    let image = rel_dir
        .parent()
        .and_then(Path::file_name)
        .is_some_and(|k| k == "image");
    if collected.particles.is_empty() {
        let (mut anim, anim_summary) =
            super::avg_mesh::export_anim(&objects, resources, &roots, false, &tex_dir, &dir, 0);
        if let Some(a) = anim.as_mut().filter(|_| image) {
            hold_unlisted_image_meshes(a);
        }
        summary.unhonoured.add_anim(&stem, &anim_summary);
        summary.anim = anim_summary;
        // A prefab with nothing to draw still loads on the client, so its callback still lands.
        if anim.is_some() || summary.post.is_some() || !roots.is_empty() {
            summary.files = write_header_only(&dir, &stem, &summary, anim);
        }
        return summary;
    }
    if let Err(e) = std::fs::create_dir_all(&dir) {
        super::failures::write_failed(&dir, &e);
        return summary;
    }
    summary.files = export_particles(
        &stem,
        &collected.particles,
        &dir,
        SKELETON_SCALE,
        camera,
        None,
        &[],
        resources,
    );
    let json_path = dir.join(format!("{stem}[particles].json"));
    let Some(mut meta) = std::fs::read(&json_path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
    else {
        return summary;
    };
    adapt_systems(&mut meta);
    let gos: Vec<i64> = collected.particles.iter().map(|p| p.go_pid).collect();
    let stamped = stamp_system_gos(&mut meta, &gos);
    let system_gos = if stamped {
        take_system_gos(&mut meta)
    } else {
        Vec::new()
    };
    summary.unturned = turn_stretch_textures(&mut meta, &dir);
    meta["coordinateSystem"] = json!(
        "AVG effect pixels, Y-up, origin at the prefab's world origin; positions are world values as px, local sizes and speeds Unity units x100"
    );
    let first = meta["textureCount"].as_u64().unwrap_or(0) as usize;
    let (anim, anim_summary) = super::avg_mesh::export_anim_with_systems(
        &objects,
        resources,
        &roots,
        false,
        &tex_dir,
        &dir,
        first,
        &system_gos,
    );
    summary.unhonoured.add_anim(&stem, &anim_summary);
    summary.anim = anim_summary;
    stamp_system_activity(&mut meta, &objects, &system_gos);
    if let Some(anim) = anim {
        meta["anim"] = anim;
        let notes = follow_animated_nodes(&mut meta, &summary.anim.system_nodes);
        summary.unhonoured.add_follow(&stem, notes);
        mark_moving_distance(&mut meta);
    }
    hold_and_count(&mut meta, &stem, &system_gos, &mut summary);
    if image {
        hold_unlisted_image_meshes(&mut meta["anim"]);
    }
    meta["effect"] = effect_header(&stem, &summary);
    audit_curve_keys(&mut meta);
    if let Ok(text) = serde_json::to_string(&meta) {
        let _ = super::failures::write(&json_path, text);
    }
    summary
}

/// World systems that emit by distance under a follow or a scale track: the emitter moves, so the frame's spawns belong along its path.
pub fn mark_moving_distance(meta: &mut Value) -> Vec<String> {
    let mut out = Vec::new();
    for s in meta["systems"].as_array_mut().into_iter().flatten() {
        let moves = !s["followBone"].is_null() || !s["scaleCurve"].is_null();
        if moves && mark_distance_path(s) {
            out.push(s["name"].as_str().unwrap_or("?").to_string());
        }
    }
    out
}

/// A World system emitting by distance spawns along the emitter's path over each frame, as Unity does.
pub fn mark_distance_path(sys: &mut Value) -> bool {
    if sys["simulationSpace"] != "world" || json_max_abs(&sys["rateOverDistance"]) <= 1e-9 {
        return false;
    }
    sys["distancePath"] = json!(true);
    need(sys, "distancePath");
    true
}

pub const PARTICLE_TRACK_NEED: &str = "particleTrack";
pub const PARTICLE_TRACK_HELD: &str = "particleTrackOther";

fn rescaled(out: &mut Vec<Value>, s: &Value, path: &str, rest: f64) {
    if s.pointer(path).is_some_and(|v| !v.is_null()) {
        out.push(json!({ "path": path, "by": rest }));
    }
}

/// One end of a `MinMaxCurve`: the constant it is, or the factor on the curves it scales. `None` when the export carries nothing the clip's value could reach.
fn curve_writes(s: &Value, at: &str, lower: bool, rest: f64) -> Option<Vec<Value>> {
    let mut out = Vec::new();
    match (s.pointer(at)?["mode"].as_str()?, lower) {
        ("const" | "curve" | "rangeCurve", true) => {}
        ("const", false) => rescaled(&mut out, s, &format!("{at}/v"), rest),
        ("range", lower) => rescaled(
            &mut out,
            s,
            &format!("{at}/{}", if lower { "min" } else { "max" }),
            rest,
        ),
        ("curve", false) => rescaled(&mut out, s, &format!("{at}/curve"), rest),
        ("rangeCurve", false) => {
            rescaled(&mut out, s, &format!("{at}/min"), rest);
            rescaled(&mut out, s, &format!("{at}/max"), rest);
        }
        _ => return None,
    }
    Some(out)
}

/// The system fields one animated `ParticleSystem` attribute writes, each as the exported value times the clip's value over `by` (the serialized one), or as the clip's value times `k`. `None` when a field it changes is not carried as a multiple of it.
#[must_use]
pub fn particle_writes(s: &Value, key: &str, rest: Option<f64>, waits: bool) -> Option<Vec<Value>> {
    let rest = rest?;
    if key == "simulationSpeed" {
        return (!waits && s["subId"].is_null())
            .then(|| vec![json!({ "path": "/simSpeed", "k": 1.0 })]);
    }
    if rest.abs() < 1e-12 {
        return None;
    }
    let (module, field) = key.split_once('.')?;
    let lower = field.ends_with(".minScalar");
    let mut out = Vec::new();
    match (module, field) {
        ("InitialModule", "startSize.scalar" | "startSize.minScalar") => {
            return curve_writes(s, "/startSize", lower, rest);
        }
        ("InitialModule", "startLifetime.scalar" | "startLifetime.minScalar") => {
            return curve_writes(s, "/lifetime", lower, rest);
        }
        ("InitialModule", "startSpeed.scalar" | "startSpeed.minScalar") => {
            return curve_writes(s, "/startSpeed", lower, rest);
        }
        ("EmissionModule", "rateOverDistance.scalar") => {
            return curve_writes(s, "/rateOverDistance", false, rest);
        }
        ("ShapeModule", "radius.value") => {
            let clamped = !s["cue"]["cone"]["clamp"].is_null()
                && s["cue"]["cone"]["spherize"].as_f64().unwrap_or(0.0) > 0.0;
            if clamped {
                return None;
            }
            for path in [
                "/shape/radius",
                "/spawn3/radius",
                "/shape/cone3d/radius",
                "/cue/cone/radius",
            ] {
                rescaled(&mut out, s, path, rest);
            }
        }
        ("ShapeModule", "m_Scale.x" | "m_Scale.y" | "m_Scale.z")
            if s["cue"]["cone"]["scale3"].is_array() =>
        {
            let i = usize::from(field.ends_with('y')) + 2 * usize::from(field.ends_with('z'));
            if !s["cue"]["cone"]["clamp"].is_null() {
                return None;
            }
            rescaled(&mut out, s, &format!("/cue/cone/scale3/{i}"), rest);
            rescaled(&mut out, s, &format!("/shape/cone3d/scale3/{i}"), rest);
            if i < 2 {
                rescaled(&mut out, s, &format!("/shape/scale/{i}"), rest);
                rescaled(&mut out, s, &format!("/cue/cone/disc3/{i}"), rest);
                rescaled(&mut out, s, &format!("/shape/cone3d/disc/0/{i}"), rest);
                rescaled(&mut out, s, &format!("/shape/cone3d/disc/1/{i}"), rest);
            }
        }
        ("NoiseModule", "strength.scalar") => {
            let axes = !s["noise"]["strengthY"].is_null()
                || !s["noise"]["strengthYCurve"].is_null()
                || s["depth"]["noise"]["strength"]
                    .as_array()
                    .is_some_and(|a| a.len() > 1);
            if axes {
                return None;
            }
            rescaled(&mut out, s, "/noise/strength", rest);
            if !s["noise"]["strengthCurve"].is_null() {
                out.extend(curve_writes(s, "/noise/strengthCurve", false, rest)?);
            }
            if !s["depth"]["noise"]["strength"][0].is_null() {
                out.extend(curve_writes(s, "/depth/noise/strength/0", false, rest)?);
            }
        }
        _ => return None,
    }
    Some(out)
}

/// A clip that drives a `ParticleSystem` property: each track gains the fields it writes on its systems, and a property with no exact write holds them.
pub fn bind_particle_tracks(meta: &mut Value) -> Vec<String> {
    let systems = meta["systems"].clone();
    let mut bound: Vec<(usize, bool)> = Vec::new();
    for clip in meta
        .pointer_mut("/anim/clips")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        for t in clip["tracks"].as_array_mut().into_iter().flatten() {
            if t["prop"] != "ps" {
                continue;
            }
            let key = t["key"].as_str().unwrap_or("").to_string();
            let rest = t["rest"][0].as_f64();
            let waits = t["waits"] == json!(true);
            let mut to = Vec::new();
            for i in t["sys"].as_array().into_iter().flatten() {
                let Some(i) = i.as_u64().map(|i| i as usize) else {
                    continue;
                };
                let writes = particle_writes(&systems[i], &key, rest, waits);
                bound.push((i, writes.is_some()));
                for mut w in writes.unwrap_or_default() {
                    w["sys"] = json!(i);
                    to.push(w);
                }
            }
            t["to"] = json!(to);
            if let Some(o) = t.as_object_mut() {
                o.remove("waits");
            }
        }
    }
    let mut held = Vec::new();
    for (i, exact) in bound {
        let s = &mut meta["systems"][i];
        need(
            s,
            if exact {
                PARTICLE_TRACK_NEED
            } else {
                PARTICLE_TRACK_HELD
            },
        );
        if !exact {
            held.push(s["name"].as_str().unwrap_or("?").to_string());
        }
    }
    for i in clip_unpaced(meta) {
        unmark_emit_law(&mut meta["systems"][i], true);
    }
    held
}

/// The counted systems a clip can take off the law the count was run against: a simulation speed it writes outside the bounds the count holds for (finite, a sixtieth of a second of at least 1e-5 s, at most 10, every key and the cubic between keys), a speed or start lifetime it writes on a looping prewarm system that does not wake with its prefab (`wakes_with_prefab`), and a start lifetime on a shader emitter whose engine cap passes its vertex room. A node the clip switches leaves its systems counted: activation plays a fresh system, and the runtime plays a fresh copy that frame.
fn clip_unpaced(meta: &Value) -> BTreeSet<usize> {
    let systems = meta["systems"].as_array().map_or(&[][..], Vec::as_slice);
    let opening = wakes_with_prefab(meta);
    let counted = |i: usize| systems.get(i).is_some_and(|s| s[EMIT_LAW] == json!(true));
    let mut out = BTreeSet::new();
    for clip in meta["anim"]["clips"].as_array().into_iter().flatten() {
        let length = clip["length"].as_f64().unwrap_or(0.0);
        for t in clip["tracks"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|t| t["prop"] == "ps")
        {
            let key = t["key"].as_str().unwrap_or("");
            let speed = key == "simulationSpeed";
            let life = matches!(
                key,
                "InitialModule.startLifetime.scalar" | "InitialModule.startLifetime.minScalar"
            );
            if !speed && !life {
                continue;
            }
            let paced = !speed
                || track_span(t, length).is_some_and(|(lo, hi)| {
                    (1.0_f32 / 60.0) * lo as f32 >= STEP_MIN && hi <= SPEED_MAX
                });
            for i in t["sys"].as_array().into_iter().flatten() {
                let Some(i) = i.as_u64().map(|i| i as usize).filter(|&i| counted(i)) else {
                    continue;
                };
                let Some(s) = systems.get(i) else {
                    continue;
                };
                let warmed = s["prewarm"] == json!(true) && s["looping"] == json!(true);
                let roomy = !s["ram"].is_object()
                    || s["maxParticles"]
                        .as_u64()
                        .is_some_and(|n| n <= vertex_room(s) as u64);
                if !paced || (warmed && !opening.contains(&i)) || (life && !roomy) {
                    out.insert(i);
                }
            }
        }
    }
    out
}

/// The value ranges a clip track's first channel passes through: one per streamed key, from its time to the next key's (or the clip's end), at both ends and its turning points, widened by a millionth of its terms for single precision (a segment of one constant is exact and not widened when `pad_flat` is off), and one per key. `None` when a number is missing.
fn track_pieces(t: &Value, length: f64, pad_flat: bool) -> Option<Vec<(f64, f64)>> {
    let segs = t["segs"]
        .get(0)
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let mut pieces = Vec::new();
    for (k, seg) in segs.iter().enumerate() {
        let at = |j: usize| seg.get(j).and_then(Value::as_f64);
        let (t0, c0, c1, c2, v) = (at(0)?, at(1)?, at(2)?, at(3)?, at(4)?);
        let next = match segs.get(k + 1) {
            Some(n) => n.get(0).and_then(Value::as_f64)?,
            None => length,
        };
        let end = next.min(length).max(0.0);
        let (x0, x1) = (t0.max(0.0).min(end) - t0, end - t0);
        let mut xs = vec![x0, x1];
        let (p, q) = (3.0 * c0, 2.0 * c1);
        if p != 0.0 {
            let disc = q * q - 4.0 * p * c2;
            if disc >= 0.0 {
                xs.push((-q - disc.sqrt()) / (2.0 * p));
                xs.push((-q + disc.sqrt()) / (2.0 * p));
            }
        } else if q != 0.0 {
            xs.push(-c2 / q);
        }
        let flat = c0 == 0.0 && c1 == 0.0 && c2 == 0.0 && !pad_flat;
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for x in xs.into_iter().filter(|x| (x0..=x1).contains(x)) {
            let y = ((c0 * x + c1) * x + c2) * x + v;
            let slack = if flat {
                0.0
            } else {
                1e-6 * ((c0 * x * x * x).abs() + (c1 * x * x).abs() + (c2 * x).abs() + v.abs())
            };
            (lo, hi) = (lo.min(y - slack), hi.max(y + slack));
        }
        pieces.push((lo, hi));
    }
    for key in t["keys"]
        .get(0)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let v = key.get(1).and_then(Value::as_f64)?;
        pieces.push((v, v));
    }
    Some(pieces)
}

/// Bounds of a clip track's first channel over the clip, every piece of `track_pieces`. `None` when a number is missing or a bound is not finite.
fn track_span(t: &Value, length: f64) -> Option<(f64, f64)> {
    t["segs"].get(0)?.as_array()?;
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for (a, b) in track_pieces(t, length, true)? {
        (lo, hi) = (lo.min(a), hi.max(b));
    }
    (lo.is_finite() && hi.is_finite()).then_some((lo, hi))
}

const SWITCH_EDGE: f32 = 0.001;

/// Whether a piece of a switch's curve can bring its node to the other state. A crossfade's sum of rounded products can carry a value within a millionth of the edge across it, and a node on at rest reaches the off band from any value at or under the edge, a negative one through a fade with its rest fill of 1.
fn reaches_other_state(&(lo, hi): &(f64, f64), rest_on: bool) -> bool {
    let edge = f64::from(SWITCH_EDGE);
    if rest_on {
        lo <= edge * (1.0 + 1e-6)
    } else {
        hi >= edge * (1.0 - 1e-6) || lo <= -edge * (1.0 - 1e-6)
    }
}

/// Systems Instantiate plays as their prefab wakes: on a listed node whose chain is serialized active and that no clip switches. Their pre-roll runs inside the awake pass before any Animator work (particle systems wake in queue 0x10, the Animator in 0x12), so it reads the serialized speed and start lifetime.
fn wakes_with_prefab(meta: &Value) -> HashSet<usize> {
    let nodes = meta["anim"]["nodes"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let switched: HashSet<usize> = switched_systems(meta).into_iter().collect();
    let woken = |start: u64| {
        let mut at = Some(start);
        for _ in 0..256 {
            let Some(n) = at else {
                return true;
            };
            let Some(node) = usize::try_from(n).ok().and_then(|n| nodes.get(n)) else {
                return false;
            };
            if node["active"] != json!(true) {
                return false;
            }
            at = node["parent"].as_u64();
        }
        false
    };
    meta["systems"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(i, s)| !switched.contains(i) && s["node"].as_u64().is_some_and(woken))
        .map(|(i, _)| i)
        .collect()
}

/// Systems on or under a node a clip switches off or on as the client writes it (a mixed float, on outside +-0.001, over every key and the curve between keys): deactivation clears a system and activation plays it again from zero.
fn switched_systems(meta: &Value) -> Vec<usize> {
    let nodes = meta["anim"]["nodes"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let rest = |n: usize| {
        nodes
            .get(n)
            .is_none_or(|v| v["active"].as_bool() != Some(false))
    };
    let toggled: HashSet<usize> = meta["anim"]["clips"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|c| {
            let length = c["length"].as_f64().unwrap_or(0.0);
            c["tracks"]
                .as_array()
                .into_iter()
                .flatten()
                .map(move |t| (length, t))
        })
        .filter(|(_, t)| t["prop"] == "active")
        .filter_map(|(length, t)| {
            let n = t["node"].as_u64()? as usize;
            track_pieces(t, length, false)
                .is_none_or(|pieces| {
                    pieces
                        .iter()
                        .any(|piece| reaches_other_state(piece, rest(n)))
                })
                .then_some(n)
        })
        .collect();
    if toggled.is_empty() {
        return Vec::new();
    }
    let parent = |n: usize| {
        nodes
            .get(n)
            .and_then(|v| v["parent"].as_u64())
            .map(|p| p as usize)
            .filter(|&p| p != n)
    };
    meta["systems"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(_, s)| {
            let mut at = s["node"].as_u64().map(|n| n as usize);
            for _ in 0..256 {
                let Some(n) = at else {
                    return false;
                };
                if toggled.contains(&n) {
                    return true;
                }
                at = parent(n);
            }
            false
        })
        .map(|(i, _)| i)
        .collect()
}

/// Every system's `storyNeeds`, by need name.
pub fn count_needs(meta: &Value, out: &mut Unhonoured) {
    for s in meta["systems"].as_array().into_iter().flatten() {
        let name = s["name"].as_str().unwrap_or("?");
        for n in s["storyNeeds"].as_array().into_iter().flatten() {
            if let Some(n) = n.as_str() {
                out.needs
                    .entry(n.to_string())
                    .or_default()
                    .push(name.to_string());
            }
        }
    }
}

/// The end of both export pipelines: every difference still drawn becomes a hold, then the needs are counted.
pub fn hold_and_count(meta: &mut Value, stem: &str, system_gos: &[i64], summary: &mut Summary) {
    hold_material_tracks(
        meta,
        stem,
        system_gos,
        &summary.anim.dropped_material_targets,
        &mut summary.unhonoured,
    );
    super::avg_mesh::hold_trail_material_tracks(
        meta,
        system_gos,
        &summary.anim.trail_material_targets,
    );
    summary.unhonoured.drop_held(meta, stem);
    trail_size_px(meta);
    array_stillborn(meta);
    array_flat(meta);
    sub_catch_up(meta);
    bind_particle_tracks(meta);
    settle_uv_scroll(meta);
    settle_culling(meta);
    settle_cull_faces(meta);
    settle_noise_law(meta);
    settle_kid_tally(meta);
    settle_pass_state(meta);
    count_needs(meta, &mut summary.unhonoured);
    summary
        .unhonoured
        .add_never_drawn(never_drawn(meta), summary.anim.dropped_active > 0);
}

/// An `[imgeffect]` prefab takes its picture from the command, and only through the renderers its item lists: a mesh with no main texture that the list leaves out has no picture to show.
pub fn hold_unlisted_image_meshes(anim: &mut Value) {
    for m in anim["meshes"].as_array_mut().into_iter().flatten() {
        if m["mat"]["main"].is_null()
            && m["mat"]["mainFromCommand"] != json!(true)
            && m["held"].is_null()
        {
            m["held"] = json!("imageUnlisted");
        }
    }
}

/// A clip animates a material property no exported track carries: the systems on that node are held as `materialTrack`, a mesh there is not drawn; what resolves to neither stays listed.
pub fn hold_material_tracks(
    meta: &mut Value,
    stem: &str,
    system_gos: &[i64],
    targets: &[(String, usize, i64)],
    out: &mut Unhonoured,
) {
    let unread: Vec<usize> = {
        let reads = |i: usize| {
            meta["systems"]
                .get(i)
                .is_some_and(|s| s["ram"].is_object() && s["ram"]["kind"] != json!("dissolveCd"))
        };
        meta["anim"]["clips"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
            .filter(|t| t["key"] == "_Amount")
            .flat_map(|t| t["sys"].as_array().into_iter().flatten())
            .filter_map(|i| i.as_u64().map(|i| i as usize))
            .filter(|&i| !reads(i))
            .collect()
    };
    for i in unread {
        need(&mut meta["systems"][i], "materialTrack");
    }
    out.material_prop
        .retain(|n| n != &format!("{stem}:_Amount"));
    for (i, inside) in main_st_tracks(meta) {
        let s = &mut meta["systems"][i];
        let plain = s["ram"].is_null()
            && s["renderMode"] == "billboard"
            && s["trail"].is_null()
            && s["mainST"].is_null()
            && !s["storyNeeds"]
                .as_array()
                .is_some_and(|n| n.iter().any(|n| n == "vertexAlphaDissolve"));
        need(
            s,
            if plain && inside {
                "mainSTTrack"
            } else {
                "materialTrack"
            },
        );
    }
    for (prop, node, go) in targets {
        for (i, _) in system_gos.iter().enumerate().filter(|(_, g)| *g == go) {
            if let Some(s) = meta["systems"].get_mut(i) {
                need(s, "materialTrack");
            }
        }
        for m in meta["anim"]["meshes"].as_array_mut().into_iter().flatten() {
            if m["node"].as_u64() == Some(*node as u64) {
                m["held"] = json!("materialTrack");
            }
        }
        // A node with neither a system nor an exported mesh draws nothing the property could change.
        out.material_prop.retain(|n| n != &format!("{stem}:{prop}"));
    }
}

/// Systems whose main tiling a clip drives, and whether every keyed tiling keeps the lookup inside the texture.
fn main_st_tracks(meta: &Value) -> Vec<(usize, bool)> {
    let mut reach: std::collections::BTreeMap<usize, [f64; 4]> = std::collections::BTreeMap::new();
    let mut inside: std::collections::BTreeMap<usize, bool> = std::collections::BTreeMap::new();
    let tracks = meta["anim"]["clips"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
        .filter(|t| t["key"] == super::avg_mesh::MAIN_ST);
    for t in tracks {
        let at = t["at"].as_u64().unwrap_or(0) as usize;
        let values = || {
            t["keys"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
                .flat_map(|(k, keys)| {
                    keys.as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(move |p| Some((at + k, p.get(1)?.as_f64()?)))
                })
        };
        for i in t["sys"].as_array().into_iter().flatten() {
            let i = i.as_u64().unwrap_or(0) as usize;
            let r = reach.entry(i).or_insert_with(|| {
                let rest = |k: usize| {
                    t["rest"][k]
                        .as_f64()
                        .unwrap_or(if k < 2 { 1.0 } else { 0.0 })
                };
                [rest(0), rest(1), rest(2), rest(3)]
            });
            let ok = inside.entry(i).or_insert(true);
            for (slot, v) in values().filter(|(slot, _)| *slot < 4) {
                *ok &= v >= 0.0;
                r[slot] = r[slot].max(v);
            }
        }
    }
    reach
        .into_iter()
        .map(|(i, r)| (i, inside[&i] && r[0] + r[2] <= 1.0 && r[1] + r[3] <= 1.0))
        .collect()
}

/// The Ram port reads `_Amount` as its threshold except in `Dissolve(CustomData)`, which reads `_DissolveIntensity`.
pub fn count_unread_amount(meta: &Value, stem: &str, out: &mut Unhonoured) {
    let reads = |i: &Value| {
        i.as_u64()
            .and_then(|i| meta["systems"].get(i as usize))
            .is_some_and(|s| s["ram"].is_object() && s["ram"]["kind"] != json!("dissolveCd"))
    };
    let unread = meta["anim"]["clips"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
        .filter(|t| t["key"] == "_Amount" && t["sys"].is_array())
        .any(|t| t["sys"].as_array().into_iter().flatten().any(|i| !reads(i)));
    let name = format!("{stem}:_Amount");
    if unread && !out.material_prop.contains(&name) {
        out.material_prop.push(name);
    }
}

/// Unity moves a system with every Transform above it; all systems follow or none, so none falls to the runtime's nearest-bone rule.
pub fn follow_animated_nodes(meta: &mut Value, system_nodes: &[Option<usize>]) -> FollowNotes {
    let mut notes = FollowNotes::default();
    let Some(anim) = meta.get("anim") else {
        return notes;
    };
    let parents: Vec<Option<usize>> = anim["nodes"]
        .as_array()
        .map(|n| {
            n.iter()
                .map(|n| n["parent"].as_u64().map(|p| p as usize))
                .collect()
        })
        .unwrap_or_default();
    let tracked = |props: &[&str]| -> HashSet<usize> {
        anim["clips"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
            .filter(|t| t["prop"].as_str().is_some_and(|p| props.contains(&p)))
            .filter_map(|t| t["node"].as_u64().map(|n| n as usize))
            .collect()
    };
    let moved = tracked(&MOVING_PROPS);
    let scaled = tracked(&["scale"]);
    let toggled = tracked(&["active"]);
    let under = |set: &HashSet<usize>, mut n: usize| loop {
        if set.contains(&n) {
            return true;
        }
        match parents.get(n).copied().flatten() {
            Some(p) if p != n => n = p,
            _ => return false,
        }
    };
    let shapes = NodeShapes::of(anim);
    let Some(systems) = meta.get_mut("systems").and_then(Value::as_array_mut) else {
        return notes;
    };
    if systems.len() != system_nodes.len() || system_nodes.iter().any(Option::is_none) {
        notes.lost = !systems.is_empty() && !(moved.is_empty() && toggled.is_empty());
        if !toggled.is_empty() {
            notes.active = systems
                .iter()
                .map(|s| s["name"].as_str().unwrap_or("?").to_string())
                .collect();
        }
        for s in systems.iter_mut() {
            if notes.lost {
                need(s, "followLost");
            }
            if !toggled.is_empty() {
                need(s, "activeTrack");
            }
        }
        return notes;
    }
    let nodes: Vec<usize> = system_nodes.iter().flatten().copied().collect();
    let follows = nodes.iter().any(|&n| under(&moved, n));
    let mut still: Vec<String> = Vec::new();
    for (s, &n) in systems.iter_mut().zip(&nodes) {
        s["node"] = json!(n);
        let name = s["name"].as_str().unwrap_or("?").to_string();
        if under(&scaled, n) && s["scalingMode"].as_i64() == Some(SCALING_SHAPE) {
            notes.shape_scale.push(name.clone());
            need(s, "shapeScale");
        }
        if (s.get("alignFrame").is_some() || s.get("spawn3").is_some())
            && shapes.chain(n).iter().any(|&k| shapes.rot_tracked[k])
        {
            need(s, "frameTurned");
            if s.get("spawn3").is_some() && s["simulationSpace"].as_str() != Some("world") {
                if s["depth"].is_object() {
                    s["localSpun"] = json!(true);
                    need(s, "localSpun");
                } else {
                    need(s, "localSpunFlat");
                }
            }
        }
        if !follows {
            continue;
        }
        let chain = shapes.chain(n);
        if chain.iter().any(|&k| shapes.mirrored[k]) {
            let faced_only = !chain.iter().any(|&k| shapes.flipped[k]);
            if faced_only && still_point(s) && !chain.iter().any(|&k| shapes.scale_tracked[k]) {
                still.push(name.clone());
            } else if !(faced_only && simulated_whole(s)) {
                notes.mirror.push(name.clone());
                need(s, "clipMirror");
            }
        }
        let sheared = chain.iter().enumerate().any(|(i, &p)| {
            shapes.uneven[p]
                && chain[..i].iter().any(|&c| {
                    shapes.turned[c] && (shapes.scale_tracked[p] || shapes.rot_tracked[c])
                })
        });
        if sheared {
            notes.shear.push(name.clone());
            need(s, "clipShear");
        }
        if s.pointer("/shape/cone3d").is_some()
            && chain.iter().any(|&k| shapes.uneven[k])
            && chain.iter().any(|&k| shapes.rot_tracked[k])
        {
            notes.cone_scale.push(name);
            need(s, "coneScale");
        }
    }
    if !follows {
        return notes;
    }
    for (s, n) in systems.iter_mut().zip(&nodes) {
        s["followBone"] = json!(format!("#{n}"));
        let turns = !still.iter().any(|k| s["name"] == k.as_str()) || !still_point(s);
        s["followBoneRot"] = json!(turns);
    }
    notes
}

/// A camera-facing system whose particles never leave the emitter's own point: only the node's place reaches the picture.
fn still_point(s: &Value) -> bool {
    let rests = |k: &str| json_max_abs(&s[k]) <= 1e-9;
    let none = |k: &str| s.get(k).is_none_or(Value::is_null);
    let extent = json_max_abs(&s["shape"]["radius"])
        .max(json_max_abs(&s["shape"]["posOffset"]))
        .max(if s["shape"]["type"] == "box" {
            json_max_abs(&s["shape"]["box"])
        } else {
            0.0
        });
    s["renderMode"] == "billboard"
        && s["simulationSpace"] != "world"
        && rests("startSpeed")
        && rests("gravity")
        && extent <= BOX_FIT_PX
        && [
            "spawn3",
            "alignFrame",
            "velocityOverLife",
            "forceOverLife",
            "noise",
            "inheritVelocity",
            "rateOverDistance",
            "trail",
            "velocityClamp",
            "subEmitters",
        ]
        .iter()
        .all(|k| none(k))
}

/// A stretched system placed and stepped in three dimensions: the stage turns its whole frame, so a node that turns to face away mirrors nothing.
fn simulated_whole(s: &Value) -> bool {
    s["spawn3"].is_object()
        && s["depth"].is_object()
        && s["renderMode"] == "stretch"
        && s["simulationSpace"] != "world"
}

/// Whether every key and stored segment of a switch track holds exactly `rest`: the reader gates any other track's node (`toggledNodes`).
fn holds_rest(t: &Value, rest: f64) -> bool {
    let rows = |field: &str| {
        t[field]
            .get(0)
            .and_then(Value::as_array)
            .map_or(&[][..], Vec::as_slice)
    };
    rows("keys")
        .iter()
        .all(|k| k.get(1).and_then(Value::as_f64) == Some(rest))
        && rows("segs").iter().all(|s| {
            let at = |j: usize| s.get(j).and_then(Value::as_f64);
            at(1) == Some(0.0) && at(2) == Some(0.0) && at(3) == Some(0.0) && at(4) == Some(rest)
        })
}

/// Systems the reader never creates (`gateSplit`): `playOnAwake` off, or inactive below the root with no clip track that can switch them on.
#[must_use]
pub fn never_drawn(meta: &Value) -> Vec<String> {
    let anim = meta.get("anim");
    let nodes = anim
        .and_then(|a| a["nodes"].as_array())
        .cloned()
        .unwrap_or_default();
    let tracks: Vec<&Value> = anim
        .and_then(|a| a["clips"].as_array())
        .into_iter()
        .flatten()
        .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
        .filter(|t| t["prop"] == "active")
        .collect();
    let rest = |n: usize| {
        nodes
            .get(n)
            .is_none_or(|v| v["active"].as_bool() != Some(false))
    };
    let toggled: HashSet<usize> = tracks
        .iter()
        .filter_map(|t| {
            let n = t["node"].as_u64()? as usize;
            (!holds_rest(t, if rest(n) { 1.0 } else { 0.0 })).then_some(n)
        })
        .collect();
    let parent = |n: usize| {
        nodes
            .get(n)
            .and_then(|v| v["parent"].as_u64())
            .map(|p| p as usize)
    };
    meta["systems"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|s| {
            if s["playOnAwake"] == json!(false) {
                return true;
            }
            let Some(n) = s["node"]
                .as_u64()
                .map(|n| n as usize)
                .filter(|&n| n < nodes.len())
            else {
                return s["restActive"] == json!(false) && tracks.is_empty();
            };
            let mut k = Some(n);
            let mut off = false;
            while let Some(c) = k {
                let Some(p) = parent(c) else { break };
                if !toggled.contains(&c) && !rest(c) {
                    off = true;
                }
                k = Some(p);
            }
            off
        })
        .map(|s| s["name"].as_str().unwrap_or("?").to_string())
        .collect()
}

pub const MOVING_PROPS: [&str; 4] = ["pos", "rot", "euler", "scale"];

/// Unity `ParticleSystemScalingMode.Shape`: the transform scales the shape, never the particles.
const SCALING_SHAPE: i64 = 2;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct FollowNotes {
    pub lost: bool,
    pub active: Vec<String>,
    pub shape_scale: Vec<String>,
    pub mirror: Vec<String>,
    pub shear: Vec<String>,
    pub cone_scale: Vec<String>,
}

struct NodeShapes {
    parents: Vec<Option<usize>>,
    mirrored: Vec<bool>,
    flipped: Vec<bool>,
    uneven: Vec<bool>,
    turned: Vec<bool>,
    scale_tracked: Vec<bool>,
    rot_tracked: Vec<bool>,
}

impl NodeShapes {
    fn of(anim: &Value) -> Self {
        let nodes = anim["nodes"].as_array().cloned().unwrap_or_default();
        let n = nodes.len();
        let vec_of = |v: &Value, d: &[f64]| -> Vec<f64> {
            (0..d.len())
                .map(|i| v.get(i).and_then(Value::as_f64).unwrap_or(d[i]))
                .collect()
        };
        let rest_scale: Vec<Vec<f64>> = nodes
            .iter()
            .map(|v| vec_of(&v["scale"], &[1.0, 1.0, 1.0]))
            .collect();
        let rest_rot: Vec<Vec<f64>> = nodes
            .iter()
            .map(|v| vec_of(&v["rot"], &[0.0, 0.0, 0.0, 1.0]))
            .collect();
        let mut scales: Vec<Vec<Vec<f64>>> = rest_scale.iter().map(|s| vec![s.clone()]).collect();
        let mut rots: Vec<Vec<Vec<f64>>> = rest_rot.iter().map(|r| vec![r.clone()]).collect();
        let mut out = Self {
            parents: nodes
                .iter()
                .map(|v| v["parent"].as_u64().map(|p| p as usize))
                .collect(),
            mirrored: vec![false; n],
            flipped: vec![false; n],
            uneven: vec![false; n],
            turned: vec![false; n],
            scale_tracked: vec![false; n],
            rot_tracked: vec![false; n],
        };
        for t in anim["clips"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
        {
            let Some(k) = t["node"].as_u64().map(|k| k as usize).filter(|&k| k < n) else {
                continue;
            };
            let prop = t["prop"].as_str().unwrap_or("");
            let rest: Vec<f64> = match prop {
                "scale" => rest_scale[k].clone(),
                "rot" => rest_rot[k].clone(),
                "euler" => quat_euler(&rest_rot[k]).to_vec(),
                _ => continue,
            };
            let samples = track_samples(t, &rest);
            match prop {
                "scale" => {
                    out.scale_tracked[k] = true;
                    scales[k].extend(samples);
                }
                "rot" => {
                    out.rot_tracked[k] = true;
                    rots[k].extend(samples);
                }
                _ => {
                    out.rot_tracked[k] = true;
                    rots[k].extend(
                        samples
                            .iter()
                            .map(|e| euler_quat([e[0], e[1], e[2]]).to_vec()),
                    );
                }
            }
        }
        for k in 0..n {
            let r22 = |q: &[f64]| 1.0 - 2.0 * (q[0] * q[0] + q[1] * q[1]);
            let rest_side = r22(&rest_rot[k]) < 0.0;
            let sign = |s: &[f64]| (s[0] < 0.0) != (s[1] < 0.0);
            let rest_sign = sign(&rest_scale[k]);
            out.flipped[k] = scales[k].iter().any(|s| sign(s) != rest_sign);
            out.mirrored[k] = out.flipped[k] || rots[k].iter().any(|q| (r22(q) < 0.0) != rest_side);
            out.uneven[k] = scales[k]
                .iter()
                .any(|s| (s[0].abs() - s[1].abs()).abs() > 1e-6 * s[0].abs().max(s[1].abs()));
            out.turned[k] = rots[k].iter().any(|q| {
                let a = (2.0 * (q[0] * q[1] + q[3] * q[2]))
                    .atan2(1.0 - 2.0 * (q[1] * q[1] + q[2] * q[2]));
                let r = a.rem_euclid(std::f64::consts::FRAC_PI_2);
                r > 1e-6 && std::f64::consts::FRAC_PI_2 - r > 1e-6
            });
        }
        out
    }

    /// Nearest first, the root left out.
    fn chain(&self, n: usize) -> Vec<usize> {
        let mut out = Vec::new();
        let mut cur = Some(n);
        while let Some(k) = cur {
            let parent = self.parents.get(k).copied().flatten();
            if parent.is_none() || out.contains(&k) {
                break;
            }
            out.push(k);
            cur = parent;
        }
        out
    }
}

/// Components without keys hold at rest.
fn track_samples(t: &Value, rest: &[f64]) -> Vec<Vec<f64>> {
    let at = t["at"].as_u64().unwrap_or(0) as usize;
    let comps: Vec<Vec<(f64, f64)>> = t["keys"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|k| {
            k.as_array()
                .into_iter()
                .flatten()
                .filter_map(|p| Some((p.get(0)?.as_f64()?, p.get(1)?.as_f64()?)))
                .collect()
        })
        .collect();
    let mut times: Vec<f64> = comps.iter().flatten().map(|&(t, _)| t).collect();
    times.sort_by(f64::total_cmp);
    times.dedup();
    let sample = |keys: &[(f64, f64)], x: f64| -> f64 {
        if x <= keys[0].0 {
            return keys[0].1;
        }
        for w in keys.windows(2) {
            if x <= w[1].0 {
                let span = w[1].0 - w[0].0;
                return if span > 0.0 {
                    w[0].1 + (w[1].1 - w[0].1) * (x - w[0].0) / span
                } else {
                    w[1].1
                };
            }
        }
        keys[keys.len() - 1].1
    };
    times
        .iter()
        .map(|&x| {
            let mut v = rest.to_vec();
            for (i, keys) in comps.iter().enumerate() {
                if !keys.is_empty() && at + i < v.len() {
                    v[at + i] = sample(keys, x);
                }
            }
            v
        })
        .collect()
}

/// `Quaternion.Euler` (Z, then X, then Y) as `[x, y, z, w]`.
fn euler_quat([x, y, z]: [f64; 3]) -> [f64; 4] {
    let r = std::f64::consts::PI / 360.0;
    let (sx, cx, sy, cy, sz, cz) = (
        (x * r).sin(),
        (x * r).cos(),
        (y * r).sin(),
        (y * r).cos(),
        (z * r).sin(),
        (z * r).cos(),
    );
    [
        cy * sx * cz + sy * cx * sz,
        sy * cx * cz - cy * sx * sz,
        cy * cx * sz - sy * sx * cz,
        cy * cx * cz + sy * sx * sz,
    ]
}

fn quat_euler(q: &[f64]) -> [f64; 3] {
    let (x, y, z, w) = (q[0], q[1], q[2], q[3]);
    let d = 180.0 / std::f64::consts::PI;
    let sx = (2.0 * (w * x - y * z)).clamp(-1.0, 1.0);
    [
        sx.asin() * d,
        (2.0 * (x * z + w * y)).atan2(1.0 - 2.0 * (x * x + y * y)) * d,
        (2.0 * (x * y + w * z)).atan2(1.0 - 2.0 * (x * x + z * z)) * d,
    ]
}

impl Unhonoured {
    pub fn add_follow(&mut self, stem: &str, notes: FollowNotes) {
        if notes.lost {
            self.follow_lost.push(stem.to_string());
        }
        self.active_track.extend(notes.active);
        self.shape_scale.extend(notes.shape_scale);
        self.mirror.extend(notes.mirror);
        self.shear.extend(notes.shear);
        self.cone_scale.extend(notes.cone_scale);
    }

    /// Kept out of every other counter, as nothing of them shows.
    pub fn add_never_drawn(&mut self, names: Vec<String>, unresolved: bool) {
        for list in [
            &mut self.anchor_sprite,
            &mut self.ram_trail,
            &mut self.dissolve_cd,
            &mut self.grab_pass,
            &mut self.sort_distance,
            &mut self.pivot,
        ] {
            list.retain(|n| !names.contains(n));
        }
        for list in self.needs.values_mut() {
            list.retain(|n| !names.contains(n));
        }
        self.needs.retain(|_, list| !list.is_empty());
        if unresolved {
            self.never_drawn_unresolved.extend(names);
        } else {
            self.never_drawn.extend(names);
        }
    }

    pub fn add_anim(&mut self, stem: &str, anim: &super::avg_mesh::AnimSummary) {
        self.material_prop.extend(
            anim.dropped_material_props
                .iter()
                .map(|p| format!("{stem}:{p}")),
        );
        for sh in &anim.skipped_shaders {
            if sh.contains("GrabPass") {
                self.grab_pass.push(format!("{stem} mesh"));
            }
        }
        self.never_drawn.extend(
            anim.undrawn_meshes
                .iter()
                .map(|m| format!("{stem}:{m} (no mesh)")),
        );
    }
}

/// Unity never plays a system under an inactive `GameObject` until a clip activates it; the root is left to the client's own `SetActive`.
pub fn stamp_system_activity(
    meta: &mut Value,
    objects: &HashMap<i64, (i32, Value)>,
    system_gos: &[i64],
) {
    let Some(systems) = meta.get_mut("systems").and_then(Value::as_array_mut) else {
        return;
    };
    if systems.len() != system_gos.len() {
        return;
    }
    let go_tf = go_to_transform(objects);
    for (s, &go) in systems.iter_mut().zip(system_gos) {
        if !chain_active_below_root(objects, &go_tf, go) {
            s["restActive"] = json!(false);
        }
    }
}

fn chain_active_below_root(
    objects: &HashMap<i64, (i32, Value)>,
    go_to_tf: &HashMap<i64, i64>,
    go: i64,
) -> bool {
    let mut cur = go;
    for _ in 0..256 {
        let father_go = go_to_tf
            .get(&cur)
            .and_then(|tf| objects.get(tf))
            .and_then(|(_, tf)| tf.get("m_Father"))
            .and_then(get_path_id)
            .filter(|&f| f != 0)
            .and_then(|f| objects.get(&f))
            .and_then(|(_, ftf)| ftf.get("m_GameObject"))
            .and_then(get_path_id);
        let Some(parent) = father_go else {
            return true;
        };
        if !go_active(objects, cur) {
            return false;
        }
        cur = parent;
    }
    true
}

const GO_STAMP: &str = "_go";

/// So a split copy keeps its `GameObject`; false when the export does not list one system per collected one.
pub fn stamp_system_gos(meta: &mut Value, gos: &[i64]) -> bool {
    let Some(systems) = meta.get_mut("systems").and_then(Value::as_array_mut) else {
        return false;
    };
    if systems.len() != gos.len() {
        return false;
    }
    for (s, &go) in systems.iter_mut().zip(gos) {
        s[GO_STAMP] = json!(go);
    }
    true
}

pub fn take_system_gos(meta: &mut Value) -> Vec<i64> {
    meta.get_mut("systems")
        .and_then(Value::as_array_mut)
        .map(|systems| {
            systems
                .iter_mut()
                .map(|s| {
                    s.as_object_mut()
                        .and_then(|o| o.remove(GO_STAMP))
                        .and_then(|v| v.as_i64())
                        .unwrap_or(0)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// A prefab with no particle system can still draw a post process or an `anim` block, or nothing.
fn write_header_only(dir: &Path, stem: &str, summary: &Summary, anim: Option<Value>) -> usize {
    if let Err(e) = std::fs::create_dir_all(dir) {
        super::failures::write_failed(dir, &e);
        return 0;
    }
    let mut meta = json!({
        "systems": [],
        "textures": [],
        "textureWrap": [],
        "textureCount": 0,
        "skeletonScale": SKELETON_SCALE,
        "effect": effect_header(stem, summary),
    });
    if let Some(anim) = anim {
        meta["anim"] = anim;
    }
    audit_curve_keys(&mut meta);
    let written = serde_json::to_string(&meta).ok().is_some_and(|text| {
        super::failures::write(dir.join(format!("{stem}[particles].json")), text).is_ok()
    });
    usize::from(written)
}

fn norm3(v: [f64; 3]) -> [f64; 3] {
    let n = v[0].hypot(v[1]).hypot(v[2]);
    if n > 1e-12 {
        [v[0] / n, v[1] / n, v[2] / n]
    } else {
        [0.0; 3]
    }
}

fn blend_dir(d: [f64; 3], to: [f64; 3], t: f64) -> [f64; 3] {
    let b = norm3(std::array::from_fn(|i| d[i] + (to[i] - d[i]) * t));
    if b == [0.0; 3] { d } else { b }
}

fn mat3_vec(m: &[[f32; 4]; 4], v: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|row| (0..3).map(|j| f64::from(m[row][j]) * v[j]).sum())
}

fn mat3_apply(m: &[[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    std::array::from_fn(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2])
}

fn vec3(v: &Value) -> [f64; 3] {
    std::array::from_fn(|i| v[i].as_f64().unwrap_or(0.0))
}

const SHARE_RADIAL: usize = 24;
const SHARE_AZIMUTH: usize = 72;
const SHARE_LENGTH: usize = 8;
const SHARE_RANDOM: usize = 32;

/// Mean screen share of a cone particle's speed on a fixed quadrature of `particles.ts` `coneSpawn`: Unity limits the 3D speed, the runtime the screen one.
#[must_use]
pub fn cone_mean_share(cone: &Value, axes: [[f64; 3]; 2]) -> f64 {
    let num = |k: &str, d: f64| cone[k].as_f64().unwrap_or(d);
    let inner = 1.0 - num("radiusThickness", 1.0).clamp(0.0, 1.0);
    let (sa, ca) = num("angleDeg", 0.0).clamp(0.0, 90.0).to_radians().sin_cos();
    let (radius, volume) = (num("radius", 0.0), num("volume", 0.0));
    let (spherize, random) = (num("spherize", 0.0), num("randomDirection", 0.0));
    let arc = num("arcDeg", 360.0).to_radians();
    let golden = std::f64::consts::PI * (3.0 - 5f64.sqrt());
    let randoms: Vec<[f64; 3]> = if random > 0.0 {
        (0..SHARE_RANDOM)
            .map(|k| {
                let z = 1.0 - 2.0 * (k as f64 + 0.5) / SHARE_RANDOM as f64;
                let r = (1.0 - z * z).sqrt();
                let t = golden * k as f64;
                [r * t.cos(), r * t.sin(), z]
            })
            .collect()
    } else {
        vec![[0.0; 3]]
    };
    let lengths = if volume > 0.0 && spherize > 0.0 {
        SHARE_LENGTH
    } else {
        1
    };
    let (mut total, mut n) = (0.0, 0.0);
    for i in 0..SHARE_RADIAL {
        let f =
            (inner * inner + (1.0 - inner * inner) * (i as f64 + 0.5) / SHARE_RADIAL as f64).sqrt();
        for j in 0..SHARE_AZIMUTH {
            let (sp, cp) = (arc * (j as f64 + 0.5) / SHARE_AZIMUTH as f64).sin_cos();
            let d0 = norm3([f * sa * cp, f * sa * sp, ca]);
            let d0 = if d0 == [0.0; 3] { [0.0, 0.0, 1.0] } else { d0 };
            for l in 0..lengths {
                let h = if volume > 0.0 {
                    volume * (l as f64 + 0.5) / lengths as f64
                } else {
                    0.0
                };
                let k = h / if d0[2] > 1e-6 { d0[2] } else { 1.0 };
                let mut d = d0;
                if spherize > 0.0 {
                    let p = norm3([
                        radius * f * cp + d0[0] * k,
                        radius * f * sp + d0[1] * k,
                        d0[2] * k,
                    ]);
                    d = blend_dir(d0, if p == [0.0; 3] { d0 } else { p }, spherize);
                }
                for &r in &randoms {
                    let e = if random > 0.0 {
                        blend_dir(d, r, random)
                    } else {
                        d
                    };
                    let row = |m: [f64; 3]| m[0] * e[0] + m[1] * e[1] + m[2] * e[2];
                    total += row(axes[0]).hypot(row(axes[1]));
                    n += 1.0;
                }
            }
        }
    }
    total / n
}

/// Unity `ParticleSystemShapeMultiModeValue`: Random 0, Loop 1, PingPong 2, BurstSpread 3.
const ARC_LOOP: i64 = 1;
const ARC_PING_PONG: i64 = 2;
const ARC_BURST_SPREAD: i64 = 3;

/// A flat cone whose shape is scaled: Unity scales the point along the cone and the direction by the shape's scale before the emitter's matrix, the direction normalised again (`scale3`). Under a speed limit the mean share is not refit, which holds the system.
pub const CONE_SCALE_NEED: &str = "coneShapeScale";

/// The orthographic camera projects by dropping z; twin of `bgeffect.ts` `aimCone`.
pub fn aim_cone(s: &mut Value, turn: &[[f64; 3]; 3]) {
    let cone = s["cue"]["cone"].clone();
    let frame: [[f64; 3]; 3] = std::array::from_fn(|i| mat3_apply(turn, vec3(&cone["frame3"][i])));
    let disc: [[f64; 3]; 2] = std::array::from_fn(|i| mat3_apply(turn, vec3(&cone["disc3"][i])));
    let origin = mat3_apply(turn, vec3(&cone["offset3"]));
    let axes: [[f64; 3]; 2] = std::array::from_fn(|r| [frame[0][r], frame[1][r], frame[2][r]]);
    let num = |k: &str, d: f64| cone[k].as_f64().unwrap_or(d);
    let length = num("volume", 0.0);
    s["shape"]["cone3d"] = json!({
        "angleDeg": num("angleDeg", 0.0),
        "radius": num("radius", 0.0),
        "radiusThickness": num("radiusThickness", 1.0),
        "arcDeg": num("arcDeg", 360.0),
        "length": length,
        "emitFrom": if length > 0.0 { "volume" } else { "base" },
        "randomDirection": num("randomDirection", 0.0),
        "spherize": num("spherize", 0.0),
        "disc": [[disc[0][0], disc[1][0]], [disc[0][1], disc[1][1]]],
        "axes": axes,
        "origin": [origin[0], origin[1]],
    });
    if cone["scale3"].is_array() {
        s["shape"]["cone3d"]["scale3"] = cone["scale3"].clone();
    }
    match cone["arcMode"].as_i64() {
        Some(ARC_LOOP) => {
            s["shape"]["cone3d"]["arcMode"] = json!("loop");
            s["shape"]["cone3d"]["arcSpeed"] = json!(num("arcSpeed", 1.0));
        }
        Some(ARC_BURST_SPREAD) => s["shape"]["cone3d"]["arcMode"] = json!("burstSpread"),
        _ => {}
    }
    if num("arcSpread", 0.0) > 0.0 {
        s["shape"]["cone3d"]["arcSpread"] = json!(num("arcSpread", 0.0));
    }
    if let Some(m) = cone.get("clamp").filter(|c| !c.is_null()) {
        let mut m = m.clone();
        scale_mm(&mut m, cone_mean_share(&cone, axes));
        s["velocityClamp"]["magnitude"] = m;
    }
}

/// Modules that can carry a particle off the plane it was born on, or stand in for its own motion.
const PLANE_BREAKERS: [&str; 10] = [
    "VelocityModule",
    "ForceModule",
    "NoiseModule",
    "ClampVelocityModule",
    "InheritVelocityModule",
    "ExternalForcesModule",
    "CollisionModule",
    "SubModule",
    "TrailModule",
    "TriggerModule",
];

/// A constant of zero, or two constants of zero.
fn mm_still(v: Option<&Value>) -> bool {
    let num = |k: &str| v.and_then(|v| v.get(k)).and_then(Value::as_f64);
    match v.and_then(|v| v.get("minMaxState")).and_then(Value::as_i64) {
        Some(0) => num("scalar") == Some(0.0),
        Some(3) => num("scalar") == Some(0.0) && num("minScalar") == Some(0.0),
        _ => false,
    }
}

/// Where every particle of a system stays, when that is on the system's own xy plane: a Local system with no start speed, no gravity and none of the modules that move particles, emitting from its origin (`point`, no Shape module) or from a flat shape (`plane`: a cone base, a circle or a box of no depth, unturned about x and y, at z 0, with no random position).
#[must_use]
pub fn shape_reach(ps: Option<&Value>) -> Option<&'static str> {
    let ps = ps?;
    let local = ps.get("moveWithTransform").and_then(Value::as_i64) == Some(0);
    let still = mm_still(ps.pointer("/InitialModule/startSpeed"))
        && mm_still(ps.pointer("/InitialModule/gravityModifier"));
    if !local || !still || PLANE_BREAKERS.iter().any(|m| module_on(ps, m).is_some()) {
        return None;
    }
    let Some(shape) = module_on(ps, "ShapeModule") else {
        return Some("point");
    };
    let at = |k: &str, axis: &str| {
        shape
            .get(k)
            .and_then(|v| v.get(axis))
            .and_then(Value::as_f64)
    };
    let thin = match shape.get("type").and_then(Value::as_i64) {
        Some(SHAPE_CONE | SHAPE_CIRCLE) => true,
        Some(SHAPE_BOX | SHAPE_BOX_SHELL | SHAPE_BOX_EDGE) => at("m_Scale", "z") == Some(0.0),
        _ => false,
    };
    let level = thin
        && at("m_Position", "z") == Some(0.0)
        && at("m_Rotation", "x") == Some(0.0)
        && at("m_Rotation", "y") == Some(0.0)
        && shape.get("randomPositionAmount").and_then(Value::as_f64) == Some(0.0);
    level.then_some("plane")
}

/// A cue turns the prefab root about its origin: `Quaternion.Euler(rox, roy, roz)` for `[effect]`, `flip` alone for `[bgeffect]`.
pub fn add_cue_frames(
    objects: &HashMap<i64, (i32, Value)>,
    particles: &mut [ParticleData],
    owners: &[i64],
) {
    let host = BgParticleHost::new(objects).on_frames(STORY_FRAME_HZ);
    let ps_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 198)
        .filter_map(|(_, ps)| Some((ps.get("m_GameObject").and_then(get_path_id)?, ps)))
        .collect();
    let local_aligned: HashSet<i64> = objects
        .values()
        .filter(|(cid, r)| {
            *cid == 199 && r.get("m_RenderAlignment").and_then(Value::as_i64) == Some(2)
        })
        .filter_map(|(_, r)| r.get("m_GameObject").and_then(get_path_id))
        .collect();
    let fudges: HashMap<i64, f64> = objects
        .values()
        .filter(|(cid, _)| *cid == 199)
        .filter_map(|(_, r)| {
            let fudge = r.get("m_SortingFudge").and_then(Value::as_f64)?;
            Some((r.get("m_GameObject").and_then(get_path_id)?, fudge))
        })
        .collect();
    let ident = unity_euler([0.0; 3]);
    for (p, &root) in particles.iter_mut().zip(owners) {
        if let Some(reach) = shape_reach(ps_of.get(&p.go_pid).copied()) {
            p.json["shapeReach"] = json!(reach);
        }
        if let Some(fudge) = fudges.get(&p.go_pid) {
            p.json["sortingFudge"] = json!(fudge);
        }
        let origin = host.world_of_go(objects, root).point([0.0, 0.0, 0.0]);
        let world = host.world_of_go(objects, p.go_pid);
        let at = world.point([0.0, 0.0, 0.0]);
        let pos3: [f64; 3] = std::array::from_fn(|i| f64::from(at[i] - origin[i]));
        let [u, v, _] = unit_axes(&world);
        let shape = ps_of.get(&p.go_pid).and_then(|ps| ps.get("ShapeModule"));
        let aimed = p.json.get("emitDir").is_some_and(Value::is_array);
        let cone = p.json.pointer("/shape/type").and_then(Value::as_str) == Some("cone")
            && p.json.get("spawn3").is_none();
        if p.json["depth"].is_object() {
            p.json["depth"]["z"] = json!(pos3[2]);
        }
        let m = world.0;
        let rs = unity_euler(vec3_of(shape.and_then(|s| s.get("m_Rotation")), 0.0));
        let local = |j: usize| mat3_vec(&m, [rs[0][j], rs[1][j], rs[2][j]]);
        let dir3 = (aimed || cone)
            .then(|| norm3(local(2)))
            .filter(|d| d != &[0.0; 3]);
        let mut aim = Value::Null;
        if let (true, Some(d)) = (cone, dir3) {
            let ps = ps_of.get(&p.go_pid);
            let px = 1.0 / SKELETON_SCALE;
            let len3 = |c: [f64; 3]| c[0].hypot(c[1]).hypot(c[2]);
            let own = host
                .local_scale_pos_of_go(objects, p.go_pid)
                .map_or([1.0; 3], |(s, _)| s.map(|v| f64::from(v).abs()));
            let local_mode = ps
                .and_then(|ps| ps.get("scalingMode"))
                .and_then(Value::as_i64)
                == Some(1);
            let cols: [[f64; 3]; 3] = std::array::from_fn(|j| {
                let c = [f64::from(m[0][j]), f64::from(m[1][j]), f64::from(m[2][j])];
                if local_mode {
                    norm3(c).map(|x| x * own[j] * px)
                } else {
                    c
                }
            });
            let unit = if local_mode {
                f64::midpoint(own[0], own[1]) * px
            } else {
                f64::midpoint(len3(cols[0]), len3(cols[1]))
            }
            .max(1e-9);
            let shaped = |j: usize| -> [f64; 3] {
                std::array::from_fn(|k| (0..3).map(|i| cols[i][k] * rs[i][j]).sum())
            };
            let sh = &p.json["shape"];
            let num = |v: &Value, d: f64| v.as_f64().unwrap_or(d);
            let field = |k: &str| num(shape.and_then(|s| s.get(k)).unwrap_or(&Value::Null), 0.0);
            let scale = [num(&sh["scale"][0], 1.0), num(&sh["scale"][1], 1.0)];
            let frame = [norm3(shaped(0)), norm3(shaped(1)), d];
            let disc: [[f64; 3]; 2] =
                std::array::from_fn(|j| shaped(j).map(|x| x * scale[j] / unit));
            let volume = if matches!(sh["unityType"].as_i64(), Some(8 | 9)) {
                field("length") * unit
            } else {
                0.0
            };
            let at = vec3_of(shape.and_then(|s| s.get("m_Position")), 0.0);
            let offset3: [f64; 3] =
                std::array::from_fn(|k| (0..3).map(|j| cols[j][k] * at[j]).sum());
            aim = json!({
                "angleDeg": num(&sh["angleDeg"], 0.0),
                "clamp": p.json.pointer("/velocityClamp/magnitude").cloned().unwrap_or(Value::Null),
                "frame3": frame,
                "disc3": disc,
                "radius": num(&sh["radius"], 0.0),
                "volume": volume,
                "offset3": offset3,
                "radiusThickness": num(&sh["radiusThickness"], 1.0),
                "arcDeg": num(&sh["arcDeg"], 360.0),
                "randomDirection": field("randomDirectionAmount"),
                "spherize": field("sphericalDirectionAmount"),
                "arcMode": shape.and_then(|s| s.pointer("/arc/mode")).and_then(Value::as_i64).unwrap_or(0),
                "arcSpeed": shape.and_then(|s| s.pointer("/arc/speed")).map_or(1.0, minmax_repr),
                "arcSpread": shape.and_then(|s| s.pointer("/arc/spread")).and_then(Value::as_f64).unwrap_or(0.0),
            });
            let scale3 = vec3_of(shape.and_then(|s| s.get("m_Scale")), 1.0);
            if scale3.iter().any(|v| (v - 1.0).abs() > 1e-6) {
                aim["scale3"] = json!(scale3);
                need(
                    &mut p.json,
                    if aim["clamp"].is_null() {
                        CONE_SCALE_NEED
                    } else {
                        "coneShapeClamp"
                    },
                );
            }
        }
        let local_quad =
            local_aligned.contains(&p.go_pid) && p.json["renderMode"].as_str() == Some("billboard");
        p.json["cue"] = json!({
            "pos3": pos3,
            "axes3": [u, v],
            "dir3": if aimed || aim.is_object() { json!(dir3) } else { Value::Null },
            "localQuad": local_quad,
        });
        if aim.is_object() {
            p.json["cue"]["cone"] = aim;
            aim_cone(&mut p.json, &ident);
        }
        if p.ram.is_some()
            && p.json["emitDir"].is_array()
            && p.json.pointer("/shape/cone3d").is_none()
        {
            need(&mut p.json, "ramEmitDir");
        }
    }
}

/// The game puts the root at the cue's (x, y), replacing the offset the prefab saved on it (`AVG_spotlight` sits at x -188).
pub fn rebase_systems(meta: &mut Value, origin: [f64; 2]) {
    let Some(systems) = meta.get_mut("systems").and_then(Value::as_array_mut) else {
        return;
    };
    for s in systems {
        if let Some(pos) = s.get_mut("pos").and_then(Value::as_array_mut) {
            for (v, o) in pos.iter_mut().zip(origin) {
                if let Some(f) = v.as_f64() {
                    *v = json!(f - o);
                }
            }
        }
        if let Some(at) = s.pointer_mut("/culling/at").and_then(Value::as_array_mut) {
            for (v, o) in at.iter_mut().zip(origin) {
                if let Some(f) = v.as_f64() {
                    *v = json!(f - o);
                }
            }
        }
    }
}

/// Root names are lowercased; a root with no exportable system writes nothing.
#[must_use]
pub fn export_fx_roots(
    objects: &HashMap<i64, (i32, Value)>,
    resources: &HashMap<String, Vec<u8>>,
    out_root: &Path,
    kind_dir: &Path,
    opts: Options,
) -> Vec<(String, Summary)> {
    let mut objects = objects.clone();
    normalize_transforms(&mut objects);
    let Collected {
        mut particles,
        roots,
        skips,
        unmatched,
        owners,
        sub_emitters,
    } = collect(&objects, resources, opts);
    hold_stage_materials(&objects, &mut particles);
    add_cue_frames(&objects, &mut particles, &owners);
    let type_trees = has_script_fields(&objects);
    let mut groups: HashMap<i64, Vec<ParticleData>> = HashMap::new();
    for (p, root) in particles.into_iter().zip(owners) {
        groups.entry(root).or_default().push(p);
    }
    let mut out = Vec::new();
    for info in &roots {
        let stem = info.name.to_ascii_lowercase();
        mark_client_prefab(&out_root.join(kind_dir).join(&stem), &stem);
        let group = groups.remove(&info.go).unwrap_or_default();
        let names: HashSet<String> = group
            .iter()
            .filter_map(|p| p.json["name"].as_str().map(str::to_string))
            .collect();
        let mut summary = Summary {
            files: 0,
            systems: group.len(),
            roots: vec![info.clone()],
            skips: skips.clone(),
            unmatched: unmatched
                .iter()
                .filter(|n| names.contains(*n))
                .cloned()
                .collect(),
            unturned: Vec::new(),
            effect_item: effect_item_of_root(&objects, info.go),
            camera_ortho_size: None,
            type_trees,
            post: None,
            anim: super::avg_mesh::AnimSummary::default(),
            sub_emitters: sub_emitters
                .iter()
                .filter(|n| names.contains(&n.child))
                .cloned()
                .collect(),
            unhonoured: unhonoured(&objects, &group),
            orders: renderer_orders(&objects, Some(info.go)),
        };
        let dir = out_root.join(kind_dir).join(&stem);
        let tex_dir = dir.join(format!("{stem}[particles]"));
        if group.is_empty() {
            let (anim, anim_summary) = super::avg_mesh::export_anim(
                &objects,
                resources,
                &[info.go],
                true,
                &tex_dir,
                &dir,
                0,
            );
            summary.unhonoured.add_anim(&stem, &anim_summary);
            summary.anim = anim_summary;
            summary.files = write_header_only(&dir, &stem, &summary, anim);
            out.push((stem, summary));
            continue;
        }
        if let Err(e) = std::fs::create_dir_all(&dir) {
            super::failures::write_failed(&dir, &e);
            out.push((stem, summary));
            continue;
        }
        summary.files = export_particles(
            &stem,
            &group,
            &dir,
            SKELETON_SCALE,
            None,
            None,
            &[],
            resources,
        );
        let json_path = dir.join(format!("{stem}[particles].json"));
        if let Some(mut meta) = std::fs::read(&json_path)
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        {
            adapt_systems(&mut meta);
            rebase_systems(&mut meta, info.pos_px);
            let gos: Vec<i64> = group.iter().map(|p| p.go_pid).collect();
            let stamped = stamp_system_gos(&mut meta, &gos);
            let system_gos = if stamped {
                take_system_gos(&mut meta)
            } else {
                Vec::new()
            };
            summary.unturned = turn_stretch_textures(&mut meta, &dir);
            meta["coordinateSystem"] = json!(
                "AVG effect pixels, Y-up, origin at the prefab root; local sizes and speeds Unity units x100; cue = the root-relative frame a cue's turn applies to"
            );
            let first = meta["textureCount"].as_u64().unwrap_or(0) as usize;
            let (anim, anim_summary) = super::avg_mesh::export_anim_with_systems(
                &objects,
                resources,
                &[info.go],
                true,
                &tex_dir,
                &dir,
                first,
                &system_gos,
            );
            summary.unhonoured.add_anim(&stem, &anim_summary);
            summary.anim = anim_summary;
            stamp_system_activity(&mut meta, &objects, &system_gos);
            if let Some(anim) = anim {
                meta["anim"] = anim;
                let notes = follow_animated_nodes(&mut meta, &summary.anim.system_nodes);
                summary.unhonoured.add_follow(&stem, notes);
                mark_moving_distance(&mut meta);
            }
            hold_and_count(&mut meta, &stem, &system_gos, &mut summary);
            meta["effect"] = effect_header(&stem, &summary);
            audit_curve_keys(&mut meta);
            if let Ok(text) = serde_json::to_string(&meta) {
                let _ = super::failures::write(&json_path, text);
            }
        }
        out.push((stem, summary));
    }
    out
}

/// Effect prefabs place emitters in canvas px already (`AVG_rain_02` spawns at y 462, above the 360 px top edge).
pub fn adapt_systems(meta: &mut Value) {
    meta["textureIndexFields"] = json!(super::particles::texture_index_fields());
    let sampler = meta["textureSampler"].clone();
    let Some(systems) = meta.get_mut("systems").and_then(Value::as_array_mut) else {
        return;
    };
    for s in systems.iter_mut() {
        // The long-life velocity gate and blanked grey sheet cells are dynamic-illustration rules Unity never applies.
        s["storyExact"] = json!(true);
        s["birthSpread"] = json!(true);
        s["stepAge"] = json!(true);
        need(s, "stepAge");
        let unit = s
            .as_object_mut()
            .and_then(|o| o.remove("stretchUnit"))
            .and_then(|v| v.as_f64());
        if s["renderMode"] == json!("stretch") && s["stretch"].is_object() {
            s["stretch"]["unit"] = json!(unit.unwrap_or(WORLD_UNIT_PX));
            need(s, "stretchEst");
        }
        if s.pointer("/ram/kind")
            .and_then(Value::as_str)
            .is_some_and(|k| k == "dissolveCd")
            && let Some(o) = s.as_object_mut()
        {
            // These programs read no custom vertex stream.
            for k in [
                "ramDissolveCurve",
                "ramDissolveUVCurve",
                "ramMainUVCurve",
                "ramDisturbIntensityCurve",
                "customData",
            ] {
                o.remove(k);
            }
        }
        if s.get("customData").is_some() {
            if s.get("ram").is_some_and(|r| !r.is_null()) {
                need(s, "customData");
            } else if let Some(o) = s.as_object_mut() {
                o.remove("customData");
            }
        }
        for gap in wrap_gaps(s, &sampler) {
            need(s, gap);
        }
        if let Some(gap) = mip_gaps(s, &sampler) {
            need(s, gap);
        }
        if let Some(gap) = aniso_gaps(s, &sampler) {
            need(s, gap);
        }
        if let Some(pos) = s.get_mut("pos").and_then(Value::as_array_mut) {
            for v in pos.iter_mut() {
                if let Some(f) = v.as_f64() {
                    *v = json!(f * SKELETON_SCALE);
                }
            }
        }
        // The cull box's origin was written beside `pos`, in the same 100x units.
        if let Some(at) = s.pointer_mut("/culling/at").and_then(Value::as_array_mut) {
            for v in at.iter_mut() {
                if let Some(f) = v.as_f64() {
                    *v = json!(f * SKELETON_SCALE);
                }
            }
        }
        // A box emits straight along +Z; its `angleDeg` is a stale serialized cone field.
        let aimed_box = s.get("emitDir").is_some_and(Value::is_array)
            && s["shape"]["type"].as_str() == Some("box");
        if aimed_box {
            s["shape"]["angleDeg"] = json!(0.0);
        }
        // The alpha-blend half of x2 `_TintColor`, unclamped as the shader clamps the product: without it `AVG_rain_02` draws at a quarter alpha.
        if s.get("tint").is_none_or(Value::is_null)
            && let Some(ab) = s.get("abTint").and_then(Value::as_array)
            && let [r, g, b, a] = ab.iter().filter_map(Value::as_f64).collect::<Vec<_>>()[..]
        {
            s["tint"] = json!([r * 2.0, g * 2.0, b * 2.0, a * 2.0]);
        }
        if hdr_colour(s) {
            need(s, "hdrTint");
        }
        if s.pointer("/ram/disturbInfluenceDissolveUVxy").is_some() {
            need(s, "dissolveXY");
        }
        if straight_sampled(s, &sampler) {
            need(s, "straightSample");
        }
        if ram_mesh_coloured(s) {
            need(s, "ramMeshColor");
        }
        let keys = s
            .as_object_mut()
            .and_then(|o| o.remove("ramDisturbIntensityKeys"));
        if let Some(c) = s.get_mut("ramDisturbIntensityCurve")
            && let Some(points) = c.as_array()
        {
            *c = json!(
                points
                    .iter()
                    .filter_map(|p| Some(
                        json!({ "t": p.get(0)?.as_f64()?, "v": p.get(1)?.as_f64()? })
                    ))
                    .collect::<Vec<_>>()
            );
            if let (Some(k), Some(first)) = (keys, c.get_mut(0)) {
                first["k"] = k;
            }
        }
        if custom_payload(s) {
            need(s, "customPayload");
        }
        if disturb_v_live(s) {
            need(s, "disturbV");
        }
        if s.get("prewarm").and_then(Value::as_bool) == Some(true)
            && s.get("looping").and_then(Value::as_bool) == Some(true)
        {
            need(s, "storyPrewarm");
            if let Some(sec) = s.get("prewarmSec").and_then(Value::as_f64) {
                need(s, "prewarmLife");
                if sec > PREWARM_FINE_SEC {
                    need(s, "prewarmCoarse");
                }
            }
        }
        if s.pointer("/ram/uvRot")
            .and_then(Value::as_array)
            .is_some_and(|r| r.iter().any(|x| x.as_f64().is_some_and(|f| f != 0.0)))
        {
            need(s, "uvRotation");
        }
        if unsent_streams_moot(s, &sampler)
            && let Some(o) = s.as_object_mut()
            && let Some(list) = o.get_mut("storyNeeds").and_then(Value::as_array_mut)
        {
            list.retain(|n| n.as_str() != Some("customStreamUnsent"));
            if list.is_empty() {
                o.remove("storyNeeds");
            }
        }
    }
}

const WRAP_REPEAT: i64 = 0;
const WRAP_CLAMP: i64 = 1;
const WRAP_MIRROR: i64 = 2;
const SAMPLER_MIPS: usize = 3;
const SAMPLER_ANISO: usize = 4;

/// A texture that repeats along U and clamps along V is drawn in a Ram main or dissolve slot (`wrapV`); any other split of the two axes, and any split on a stage system's plain head or trail texture, is not; an `exactST` head's texcoords leave the texture only under a wrap the reader's sampler has (`mainSTWrap` otherwise).
#[must_use]
pub fn wrap_gaps(s: &Value, sampler: &Value) -> Vec<&'static str> {
    let split = |v: &Value| -> Option<(i64, i64)> {
        let t = sampler.get(usize::try_from(v.as_u64()?).ok()?)?;
        let (u, w) = (t.get(1)?.as_i64()?, t.get(2)?.as_i64()?);
        (u != w).then_some((u, w))
    };
    let mut out = Vec::new();
    let mut note = |drawn: bool, v: &Value| {
        if let Some(axes) = split(v) {
            let gap = if drawn && axes == (WRAP_REPEAT, WRAP_CLAMP) {
                "wrapV"
            } else {
                "wrapAxes"
            };
            if !out.contains(&gap) {
                out.push(gap);
            }
        }
    };
    for ram in [&s["ram"], &s["trail"]["ram"]] {
        if let Some(r) = ram.as_object() {
            for (k, v) in r.iter().filter(|(k, _)| k.ends_with("Tex")) {
                note(k == "mainTex" || k == "dissolveTex", v);
            }
        }
    }
    let stage = s.get("uiNode").is_none();
    if stage && s["ram"].is_null() && s["renderMode"] != json!("none") {
        note(false, &s["tex"]);
    }
    if stage && s["trail"]["ram"].is_null() {
        note(false, &s["trail"]["tex"]);
    }
    let wrap_u = s["tex"]
        .as_u64()
        .and_then(|t| sampler.get(usize::try_from(t).ok()?)?.get(1)?.as_i64());
    if s["exactST"] == json!(true)
        && !matches!(wrap_u, Some(WRAP_REPEAT | WRAP_CLAMP | WRAP_MIRROR))
    {
        out.push("mainSTWrap");
    }
    out
}

/// A stage system with a texture slot whose sampler entry has a value at `slot` that `held` refuses.
fn sampler_slot_held(
    s: &Value,
    sampler: &Value,
    slot: usize,
    held: impl Fn(&Value) -> bool,
) -> bool {
    if s.get("uiNode").is_some() {
        return false;
    }
    super::particles::texture_index_fields()
        .iter()
        .any(|field| {
            s.pointer(&format!("/{}", field.replace('.', "/")))
                .and_then(Value::as_u64)
                .and_then(|t| sampler.get(usize::try_from(t).ok()?)?.get(slot))
                .is_some_and(&held)
        })
}

/// A stage system drawing a texture whose mip count is not one: the reader samples the one level, the client picks a level by the footprint on screen.
#[must_use]
pub fn mip_gaps(s: &Value, sampler: &Value) -> Option<&'static str> {
    sampler_slot_held(s, sampler, SAMPLER_MIPS, |m| m.as_i64() != Some(1)).then_some("textureMips")
}

/// A stage system drawing a texture whose anisotropy level is above one (the sampler's fifth number, written only then): the reader filters bilinear.
#[must_use]
pub fn aniso_gaps(s: &Value, sampler: &Value) -> Option<&'static str> {
    sampler_slot_held(s, sampler, SAMPLER_ANISO, |a| {
        a.as_i64().is_none_or(|a| a > 1)
    })
    .then_some("textureAniso")
}

#[must_use]
pub fn disturb_v_live(s: &Value) -> bool {
    let f = |p: &str| s.pointer(p).and_then(Value::as_f64).unwrap_or(0.0);
    let kind = s.pointer("/ram/kind").and_then(Value::as_str).unwrap_or("");
    let v_part = f("/ram/intensityV") != 0.0
        || s["ramDisturbIntensityCurve"]
            .as_array()
            .is_some_and(|c| c.iter().any(|p| p["v"].as_f64().is_some_and(|v| v != 0.0)));
    let reaches = f("/ram/disturbInfluenceMainUV") != 0.0
        || f("/ram/disturbInfluenceDissolveUV") != 0.0
        || s.pointer("/ram/disturbInfluenceDissolveUVxy")
            .and_then(Value::as_array)
            .is_some_and(|xy| xy.iter().any(|x| x.as_f64().is_some_and(|v| v != 0.0)));
    ["disturb", "plainDisturb", "vertexDisturb"].contains(&kind)
        && s.pointer("/ram/disturbTex").is_some_and(|t| !t.is_null())
        && v_part
        && reaches
}

/// An unsent custom stream reads 0 or, in a `.w`, 1: the main `v` offset is moot under Repeat and the disturb intensity is moot with the black default disturb texture or with both disturb influences 0.
#[must_use]
pub fn unsent_streams_moot(s: &Value, sampler: &Value) -> bool {
    let held = s["storyNeeds"]
        .as_array()
        .is_some_and(|l| l.iter().any(|n| n.as_str() == Some("customStreamUnsent")));
    let main_repeats_v = s
        .pointer("/ram/mainTex")
        .and_then(Value::as_u64)
        .and_then(|t| sampler.get(usize::try_from(t).ok()?)?.get(2)?.as_i64())
        == Some(0);
    let zero = |p: &str| s.pointer(p).and_then(Value::as_f64) == Some(0.0);
    let uninfluenced = zero("/ram/disturbInfluenceMainUV")
        && zero("/ram/disturbInfluenceDissolveUV")
        && s.pointer("/ram/disturbInfluenceDissolveUVxy")
            .is_none_or(Value::is_null);
    held && main_repeats_v
        && (s.pointer("/ram/disturbTex").is_some_and(Value::is_null) || uninfluenced)
}

/// A Ram head whose custom stream offsets the main or disturb lookup, drives the disturb intensity, or offsets a rotated dissolve lookup.
#[must_use]
pub fn custom_payload(s: &Value) -> bool {
    let moves = |k: &str| {
        s[k].as_array().is_some_and(|c| {
            c.iter().any(|p| {
                p.as_array().map_or_else(
                    || p["v"].as_f64().is_some_and(|f| f.abs() > 1e-6),
                    |v| {
                        v.iter()
                            .skip(1)
                            .any(|x| x.as_f64().is_some_and(|f| f.abs() > 1e-6))
                    },
                )
            })
        })
    };
    let dissolve_turned = s
        .pointer("/ram/uvRot/1")
        .and_then(Value::as_f64)
        .is_some_and(|r| r != 0.0);
    s.get("ram").is_some_and(|r| !r.is_null())
        && (moves("ramMainUVCurve")
            || moves("ramDisturbUVCurve")
            || moves("ramDisturbIntensityCurve")
            || (dissolve_turned && moves("ramDissolveUVCurve"))
            || s["mesh"]["uv2At"].is_i64())
}

/// A Ram mesh particle's vertex colour is the particle colour times the mesh's own vertex colour.
#[must_use]
pub fn ram_mesh_coloured(s: &Value) -> bool {
    s.get("ram").is_some_and(|r| !r.is_null())
        && s["renderMode"] == json!("mesh")
        && s["mesh"]["idx"].as_array().is_some_and(|i| i.len() >= 3)
        && s["mesh"]["col"].as_array().is_some_and(|c| !c.is_empty())
}

/// Sprite and mesh heads, and Ram heads with a Point texture, sample straight, unmipmapped textures under `straightSample`.
#[must_use]
pub fn straight_sampled(s: &Value, sampler: &Value) -> bool {
    if !sampler.is_array() || !s["tex"].is_u64() || s.get("vertexDissolve").is_some() {
        return false;
    }
    let Some(ram) = s.get("ram").and_then(Value::as_object) else {
        return s["renderMode"].as_str() != Some("none");
    };
    ram.iter().any(|(k, v)| {
        k.ends_with("Tex")
            && v.as_u64()
                .is_some_and(|i| sampler[usize::try_from(i).unwrap_or(usize::MAX)][0] == json!(0))
    })
}

fn over_one(v: &Value) -> bool {
    v.as_f64().is_some_and(|f| f > 1.0 + 1.5 / 255.0)
}

/// Unity clamps a particle's colour only in the 8-bit target, after the float material colour has multiplied the 8-bit vertex colour.
#[must_use]
pub fn hdr_colour(s: &Value) -> bool {
    let tint = s
        .get("tint")
        .and_then(Value::as_array)
        .is_some_and(|t| t.iter().any(over_one));
    let curve = s
        .get("colorCurve")
        .and_then(Value::as_array)
        .is_some_and(|ks| {
            ks.iter()
                .any(|k| k.as_array().is_some_and(|k| k.iter().skip(1).any(over_one)))
        });
    tint || curve || hdr_start_colour(s)
}

/// A start colour with a channel past what the 8-bit target holds, in any of its modes.
#[must_use]
pub fn hdr_start_colour(s: &Value) -> bool {
    s.get("startColor").is_some_and(|c| {
        let colours: Vec<&Value> = match c["mode"].as_str() {
            Some("color") => vec![c],
            Some("twoColors") => vec![&c["min"], &c["max"]],
            Some("gradient") => c["stops"]
                .as_array()
                .map(|v| v.iter().collect())
                .unwrap_or_default(),
            _ => Vec::new(),
        };
        colours
            .iter()
            .any(|c| ["r", "g", "b", "a"].iter().any(|k| over_one(&c[*k])))
    })
}

/// An operator system's per-particle sheet picks: a frame between two constants, a start frame, a Single Row sheet's row. A mode the viewer does not read leaves the sheet as it was.
pub fn operator_sheet(sheet: &mut Value, uv: &Value) {
    let i = |k: &str| uv.get(k).and_then(Value::as_i64).unwrap_or(0);
    let state = |k: &str| {
        uv.get(k)
            .and_then(|f| f.get("minMaxState"))
            .and_then(Value::as_i64)
            .unwrap_or(0)
    };
    let flipped = ["flipU", "flipV"]
        .iter()
        .any(|k| uv.get(*k).is_some_and(|f| f.as_f64() != Some(0.0)));
    let uv0_left = uv
        .get("uvChannelMask")
        .is_some_and(|m| m.as_i64().is_none_or(|m| m & 1 == 0));
    let single_row = i("animationType") == 1;
    if !sheet.is_object()
        || flipped
        || uv0_left
        || i("mode") != 0
        || i("timeMode") != 0
        || i("animationType") > 1
        || (single_row && i("rowMode") > 1)
        || state("frameOverTime") == 2
        || matches!(state("startFrame"), 1 | 2)
    {
        return;
    }
    let read = |k: &str| {
        uv.get(k)
            .map_or(Value::Null, super::particles::story_mmscalar)
    };
    let (frame, start) = (read("frameOverTime"), read("startFrame"));
    if single_row {
        sheet["row"] = if i("rowMode") == 1 {
            json!("random")
        } else {
            json!(i("rowIndex"))
        };
    }
    if frame["mode"] == "range" {
        let min = frame["min"].as_f64().unwrap_or(0.0);
        sheet["frameMin"] = json!([{ "t": 0.0, "v": min }, { "t": 1.0, "v": min }]);
    }
    let cycled = state("frameOverTime") == 1
        || (state("frameOverTime") == 0
            && !single_row
            && (state("startFrame") == 0 || start.is_null()));
    if !start.is_null() {
        sheet["startFrame"] = start;
    }
    if !cycled && sheet["cycles"].as_f64().is_some_and(|c| c != 1.0) {
        sheet["noCycles"] = json!(true);
    }
}

/// Unity picks a sheet cell per particle: `frameOverTime` and `startFrame` each with a random of their own, a Single Row sheet's row at random.
pub fn story_sheet(sys: &mut Value, ps: &Value) {
    let Some(uv) = module_on(ps, "UVModule") else {
        return;
    };
    let flipped = ["flipU", "flipV"]
        .iter()
        .any(|k| uv.get(*k).is_some_and(|f| f.as_f64() != Some(0.0)));
    let uv0_left = uv
        .get("uvChannelMask")
        .is_some_and(|m| m.as_i64().is_none_or(|m| m & 1 == 0));
    if flipped || uv0_left {
        need(sys, "sheetMode");
        return;
    }
    if !sys["sheet"].is_object() {
        return;
    }
    let i = |k: &str| uv.get(k).and_then(Value::as_i64).unwrap_or(0);
    let single_row = i("animationType") == 1;
    if i("mode") != 0
        || i("timeMode") != 0
        || i("animationType") > 1
        || (single_row && i("rowMode") > 1)
    {
        need(sys, "sheetMode");
        return;
    }
    let mut random = single_row;
    if single_row {
        sys["sheet"]["row"] = if i("rowMode") == 1 {
            json!("random")
        } else {
            json!(i("rowIndex"))
        };
    }
    if let Some(f) = uv.get("frameOverTime") {
        let m = super::particles::story_mmscalar(f);
        let flat = |v: f64| json!([{ "t": 0.0, "v": v }, { "t": 1.0, "v": v }]);
        match m["mode"].as_str() {
            Some("range") => {
                sys["sheet"]["frameOverTime"] = flat(m["max"].as_f64().unwrap_or(0.0));
                sys["sheet"]["frameMin"] = flat(m["min"].as_f64().unwrap_or(0.0));
                random = true;
            }
            Some("rangeCurve") => {
                sys["sheet"]["frameOverTime"] = m["max"].clone();
                sys["sheet"]["frameMin"] = m["min"].clone();
                random = true;
            }
            Some("curve") => sys["sheet"]["frameOverTime"] = m["curve"].clone(),
            _ => {}
        }
    }
    let start = uv
        .get("startFrame")
        .map_or(Value::Null, super::particles::story_mmscalar);
    if !start.is_null() {
        sys["sheet"]["startFrame"] = start;
        random = true;
    }
    if random {
        need(sys, "sheetRandom");
    }
}

/// Each cell turned a quarter counter-clockwise in place, keeping frame order; `None` when the sheet does not divide into whole cells.
#[must_use]
pub fn turn_cells(
    rgba: &[u8],
    w: u32,
    h: u32,
    tiles_x: u32,
    tiles_y: u32,
) -> Option<(Vec<u8>, u32, u32)> {
    if tiles_x == 0 || tiles_y == 0 || !w.is_multiple_of(tiles_x) || !h.is_multiple_of(tiles_y) {
        return None;
    }
    if rgba.len() != (w as usize) * (h as usize) * 4 {
        return None;
    }
    let (cw, ch) = (w / tiles_x, h / tiles_y);
    let (nw, nh) = (tiles_x * ch, tiles_y * cw);
    let at = |stride: u32, x: u32, y: u32| ((y as usize) * (stride as usize) + x as usize) * 4;
    let mut out = vec![0u8; rgba.len()];
    for ty in 0..tiles_y {
        for tx in 0..tiles_x {
            for y in 0..cw {
                for x in 0..ch {
                    let src = at(w, tx * cw + cw - 1 - y, ty * ch + x);
                    let dst = at(nw, tx * ch + x, ty * cw + y);
                    out[dst..dst + 4].copy_from_slice(&rgba[src..src + 4]);
                }
            }
        }
    }
    Some((out, nw, nh))
}

/// The part of a texture a material's `_MainTex_ST` shows, texel for texel: `uv x scale + offset`, wrapped or clamped per axis. `None` when it tiles past one period.
#[must_use]
pub fn bake_st(
    rgba: &[u8],
    w: u32,
    h: u32,
    st: [f64; 4],
    clamp: [bool; 2],
) -> Option<(Vec<u8>, u32, u32)> {
    if st[0].abs() > 1.0 + 1e-6 || st[1].abs() > 1.0 + 1e-6 || st[0] == 0.0 || st[1] == 0.0 {
        return None;
    }
    let cut = |scale: f64, size: u32| ((scale.abs() * f64::from(size)).round() as u32).max(1);
    let (nw, nh) = (cut(st[0], w), cut(st[1], h));
    let pick = |i: u32, n: u32, scale: f64, offset: f64, size: u32, clamp: bool| -> usize {
        let at = (((f64::from(i) + 0.5) / f64::from(n)) * scale + offset) * f64::from(size);
        let last = f64::from(size - 1);
        (if clamp {
            at.floor().clamp(0.0, last)
        } else {
            at.floor().rem_euclid(f64::from(size))
        }) as usize
    };
    let mut out = vec![0u8; (nw as usize) * (nh as usize) * 4];
    for y in 0..nh {
        let row = h as usize - 1 - pick(nh - 1 - y, nh, st[1], st[3], h, clamp[1]);
        for x in 0..nw {
            let src = (row * w as usize + pick(x, nw, st[0], st[2], w, clamp[0])) * 4;
            let dst = ((y * nw + x) as usize) * 4;
            out[dst..dst + 4].copy_from_slice(&rgba[src..src + 4]);
        }
    }
    Some((out, nw, nh))
}

fn shown_part(sys: &Value) -> Option<[f64; 4]> {
    let st: Vec<f64> = sys["mainST"]
        .as_array()?
        .iter()
        .filter_map(Value::as_f64)
        .collect();
    let st: [f64; 4] = st.try_into().ok()?;
    let plain = (st[0] - 1.0).abs() < 1e-4
        && (st[1] - 1.0).abs() < 1e-4
        && st[2].abs() < 1e-4
        && st[3].abs() < 1e-4;
    (!plain).then_some(st)
}

/// Unity lays a stretched billboard's U axis along the velocity, U = 0 leading (`AVG_trail_06`'s opaque end); the viewer lays +Y, so the material's own tiling is cut into the texture before the turn; an `exactST` head keeps its texture and lays its own texcoords.
pub fn turn_stretch_textures(meta: &mut Value, dir: &Path) -> Vec<String> {
    type Key = (usize, u32, u32, [u64; 4]);
    let mut turned: HashMap<Key, Option<usize>> = HashMap::new();
    let mut unturned = Vec::new();
    let n = meta["systems"].as_array().map_or(0, Vec::len);
    for i in 0..n {
        let sys = &meta["systems"][i];
        if sys["renderMode"].as_str() != Some("stretch")
            || sys["ram"].is_object()
            || sys["exactST"] == json!(true)
        {
            continue;
        }
        let Some(tex) = sys["tex"].as_u64().and_then(|t| usize::try_from(t).ok()) else {
            continue;
        };
        let tiles = |k: &str| {
            sys["sheet"][k]
                .as_u64()
                .and_then(|v| u32::try_from(v).ok())
                .unwrap_or(1)
        };
        let part = shown_part(sys);
        let key = (
            tex,
            tiles("tilesX"),
            tiles("tilesY"),
            part.unwrap_or([1.0, 1.0, 0.0, 0.0]).map(f64::to_bits),
        );
        let name = sys["name"].as_str().unwrap_or("?").to_string();
        let clamp = [1, 2].map(|k| meta["textureSampler"][tex][k].as_i64() == Some(1));
        let found = if let Some(&found) = turned.get(&key) {
            found
        } else {
            let written = meta["textures"][tex]
                .as_str()
                .and_then(|rel| image::open(dir.join(rel)).ok())
                .map(|im| im.to_rgba8())
                .and_then(|im| {
                    let (w, h) = im.dimensions();
                    match part {
                        Some(st) => bake_st(im.as_raw(), w, h, st, clamp),
                        None => Some((im.into_raw(), w, h)),
                    }
                })
                .and_then(|(px, w, h)| turn_cells(&px, w, h, key.1, key.2))
                .and_then(|(px, w, h)| super::spine::pool_write_png(dir, &px, w, h));
            let placed = written.map(|rel| {
                let wrap = meta["textureWrap"][tex].clone();
                let sampler = meta["textureSampler"][tex]
                    .as_array()
                    .map(|v| json!([v[0], v[2], v[1]]));
                if let Some(t) = meta["textures"].as_array_mut() {
                    t.push(json!(rel));
                }
                if let Some(t) = meta["textureWrap"].as_array_mut() {
                    t.push(wrap);
                }
                if let (Some(t), Some(v)) = (meta["textureSampler"].as_array_mut(), sampler) {
                    t.push(v);
                }
                meta["textures"].as_array().map_or(0, Vec::len) - 1
            });
            turned.insert(key, placed);
            placed
        };
        let Some(j) = found else {
            if part.is_some() {
                need(&mut meta["systems"][i], "stretchTiling");
            }
            unturned.push(name);
            continue;
        };
        let s = &mut meta["systems"][i];
        s["tex"] = json!(j);
        if part.is_some() {
            s["mainST"] = Value::Null;
        }
    }
    if let Some(t) = meta["textures"].as_array() {
        meta["textureCount"] = json!(t.len());
    }
    unturned
}

/// One `Torappu.UI.UIParticle`'s systems as written, and the ones left out with why.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct UiParticleSet {
    pub file: Option<String>,
    pub drawn: Vec<String>,
    pub left_out: Vec<(String, String)>,
    /// `(index in the written systems, material path id)` of systems the prefab draws through its own port of their material.
    pub shaded: Vec<(usize, i64)>,
}

/// Whether the prefab renderer ports a particle material (objects, material path id) exactly.
pub type MaterialPort = fn(&HashMap<i64, (i32, Value)>, i64) -> bool;

/// What the UIParticle's place in the prefab allows.
#[derive(Debug, Clone, Copy)]
pub struct UiParticleFrame<'a> {
    /// Under a RectMask2D: the shaders that clip per pixel there; any other system is culled whole by its bounds.
    pub clip_shaders: Option<&'a HashSet<String>>,
    /// The node's frame is unturned, unmirrored and evenly scaled, so gravity is a downward pull divided by its scale.
    pub gravity_world: bool,
    /// No clip drives a node above the UIParticle, so a World-space system's world is the node's still parent frame.
    pub world_follow: bool,
    /// The prefab node each system's GameObject is, or sits under, written as its `uiNode` for the reader's activation gate.
    pub owners: &'a HashMap<i64, usize>,
    /// RectTransform GameObjects' rest positions from the canvas layout, which replace their serialized `m_LocalPosition`.
    pub local_pos: &'a HashMap<i64, [f64; 2]>,
    /// Materials whose art sits off `_MainTex` that the prefab renderer ports exactly, drawn over the runtime's white sheet cells.
    pub ported_material: Option<MaterialPort>,
    /// No node from the UIParticle up is turned out of the plane or moved along z, at rest or by a clip, by any amount.
    pub planar: bool,
    /// GameObjects whose z scale a clip keys.
    pub depth_keyed: &'a HashSet<i64>,
    /// GameObjects a clip moves along z or turns about x or y.
    pub depth_moved: &'a HashSet<i64>,
}

fn pptr_null() -> Value {
    json!({"m_FileID": 0, "m_PathID": 0})
}

fn mm_nonzero(v: Option<&Value>) -> bool {
    mm_max_abs(v) > 1e-9
}

fn ancestors_of(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> Vec<i64> {
    let mut out = Vec::new();
    let mut tf = go_tf.get(&go).copied();
    while let Some(t) = tf {
        let Some((_, v)) = objects.get(&t) else { break };
        let Some(f) = v.get("m_Father").and_then(get_path_id).filter(|&f| f != 0) else {
            break;
        };
        if let Some(g) = objects
            .get(&f)
            .and_then(|(_, fv)| fv.get("m_GameObject"))
            .and_then(get_path_id)
        {
            out.push(g);
        }
        tf = Some(f);
    }
    out
}

/// Why the client's UIParticle bake of `ps` cannot be drawn exactly through the story-effect path, if it cannot.
#[must_use]
pub fn ui_particle_blocker(
    ps: &Value,
    renderer: Option<&Value>,
    scale3d: [f64; 3],
    gravity_world: bool,
    world_ok: bool,
) -> Option<&'static str> {
    match ps
        .get("moveWithTransform")
        .and_then(Value::as_i64)
        .unwrap_or(0)
    {
        0 => {}
        1 if world_ok => {}
        1 => return Some("world simulation space under a moving node or beside local systems"),
        _ => return Some("custom simulation space"),
    }
    if ps.get("scalingMode").and_then(Value::as_i64).unwrap_or(0) != 0 {
        return Some("Local or Shape scaling mode");
    }
    if !ps
        .get("playOnAwake")
        .and_then(Value::as_bool)
        .unwrap_or(true)
    {
        return Some("playOnAwake off");
    }
    // The bake is world space under the renderer's worldToLocal (`GetWorldMatrix` has no caller); scale3D only moves a World-space emitter to pos / scale3D while it simulates.
    let world = ps.get("moveWithTransform").and_then(Value::as_i64) == Some(1);
    if world && scale3d.iter().any(|s| (s - 1.0).abs() > 1e-9) {
        return Some("world simulation space under a scale3D other than 1");
    }
    if !gravity_world && mm_nonzero(ps.pointer("/InitialModule/gravityModifier")) {
        return Some("gravity under a turned, mirrored or unevenly scaled node");
    }
    for m in ["ForceModule", "VelocityModule", "ClampVelocityModule"] {
        if module_on(ps, m)
            .is_some_and(|m| m.get("inWorldSpace").and_then(Value::as_bool) == Some(true))
        {
            return Some("a world-space velocity or force module");
        }
    }
    for m in [
        "ExternalForcesModule",
        "CollisionModule",
        "TriggerModule",
        "LightsModule",
        "TrailModule",
        "SubModule",
    ] {
        if module_on(ps, m).is_some() {
            return Some(
                "an external-forces, collision, trigger, lights, trail or sub-emitter module",
            );
        }
    }
    let r = renderer?;
    if r.get("m_MinParticleSize")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        > 0.0
    {
        return Some("minParticleSize clamp");
    }
    None
}

fn json_max_abs(v: &Value) -> f64 {
    match v {
        Value::Number(n) => n.as_f64().map_or(0.0, f64::abs),
        Value::Array(a) => a.iter().map(json_max_abs).fold(0.0, f64::max),
        Value::Object(o) => o
            .iter()
            .filter(|(k, _)| *k != "t" && *k != "k")
            .map(|(_, v)| json_max_abs(v))
            .fold(0.0, f64::max),
        _ => 0.0,
    }
}

/// A UIParticle's stretched system reads its velocity in world units: the px its start size became over that size in the world. Held where the size cannot say.
pub fn ui_stretch_unit(sys: &mut Value, world: Option<f64>) {
    let px = json_max_abs(&sys["startSize"]);
    match world {
        Some(w) if w > 1e-12 && px > 0.0 => sys["stretchUnit"] = json!(px / w),
        _ => need(sys, "uiStretchUnit"),
    }
}

/// Whether every particle of a UI system keeps the depth of its emitter: born at the origin with no speed, and moved by no module that pushes along z or reads another system.
#[must_use]
pub fn ui_flat(ps: &Value) -> bool {
    keeps_depth(ps) && module_on(ps, "ShapeModule").is_none()
}

/// `ui_flat` with a cone shape that emits from its base in the emitter's plane: every particle is born at the emitter's depth, and with no speed stays there.
#[must_use]
pub fn ui_level(ps: &Value) -> bool {
    let num = |v: &Value, k: &str| v[k].as_f64().unwrap_or(0.0);
    keeps_depth(ps)
        && module_on(ps, "ShapeModule").is_none_or(|s| {
            s["type"].as_i64() == Some(4)
                && num(&s["m_Rotation"], "x") == 0.0
                && num(&s["m_Rotation"], "y") == 0.0
                && num(&s["m_Position"], "z") == 0.0
                && num(s, "randomPositionAmount") == 0.0
                && !flag(Some(s), "alignToDirection")
        })
}

fn mm_set(v: Option<&Value>) -> bool {
    v.is_some_and(|v| {
        let on = |k: &str| v.get(k).and_then(Value::as_f64).unwrap_or(0.0) != 0.0;
        let two = v.get("minMaxState").and_then(Value::as_i64) == Some(3);
        on("scalar") || (two && on("minScalar"))
    })
}

fn ui_turned(ps: &Value) -> bool {
    let set = |m: &Value, k: &str| m.get(k).is_none() || mm_set(m.get(k));
    let lanes = |m: &Value, x: &str, y: &str| set(m, x) || set(m, y);
    let im = ps.get("InitialModule");
    let start = im.is_some_and(|m| lanes(m, "startRotationX", "startRotationY"));
    let over = |k: &str| {
        module_on(ps, k).is_some_and(|m| flag(Some(m), "separateAxes") && lanes(m, "x", "y"))
    };
    (flag(im, "rotation3D") && start)
        || over("RotationModule")
        || over("RotationBySpeedModule")
        || flag(module_on(ps, "ShapeModule"), "alignToDirection")
}

fn keeps_depth(ps: &Value) -> bool {
    let pushed = ["VelocityModule", "ForceModule"]
        .iter()
        .any(|m| module_on(ps, m).is_some_and(|m| mm_set(m.get("z"))))
        || module_on(ps, "VelocityModule").is_some_and(|m| {
            ["orbitalX", "orbitalY", "radial"]
                .iter()
                .any(|k| mm_set(m.get(*k)))
        });
    let other = [
        "NoiseModule",
        "InheritVelocityModule",
        "ExternalForcesModule",
        "CollisionModule",
        "TriggerModule",
        "SubModule",
    ]
    .iter()
    .any(|m| module_on(ps, m).is_some());
    let space = ps.get("moveWithTransform").and_then(Value::as_i64);
    !mm_set(ps.pointer("/InitialModule/startSpeed"))
        && !pushed
        && !other
        && matches!(space, Some(0 | 1))
}

fn depth_module(ps: &Value) -> bool {
    let noise_z = module_on(ps, "NoiseModule").is_some_and(|n| {
        if flag(Some(n), "separateAxes") {
            mm_set(n.get("strengthZ"))
        } else {
            mm_set(n.get("strength"))
        }
    });
    noise_z
        || module_on(ps, "VelocityModule").is_some_and(|m| {
            ["orbitalX", "orbitalY", "radial"]
                .iter()
                .any(|k| mm_set(m.get(*k)))
        })
        || [
            "ClampVelocityModule",
            "InheritVelocityModule",
            "ExternalForcesModule",
            "CollisionModule",
            "TriggerModule",
            "SubModule",
        ]
        .iter()
        .any(|m| module_on(ps, m).is_some())
}

/// The reader's lane counts this system's clock and births as Unity does: looping, no start delay, simulation speed 1, a duration the engine does not clamp (0.05 to 100000 s), and a constant rate over time with no bursts and no rate over distance.
fn lane_clocked(ps: &Value) -> bool {
    let counted = module_on(ps, "EmissionModule").is_none_or(|m| {
        !mm_set(m.get("rateOverDistance"))
            && m.get("m_Bursts")
                .and_then(Value::as_array)
                .is_none_or(Vec::is_empty)
            && m["rateOverTime"]["minMaxState"].as_i64().unwrap_or(0) == 0
    });
    counted
        && flag(Some(ps), "looping")
        && start_delay_ends(ps).1 == 0.0
        && ps
            .get("simulationSpeed")
            .and_then(Value::as_f64)
            .unwrap_or(1.0)
            == 1.0
        && ps
            .get("lengthInSec")
            .map_or(Some(1.0), Value::as_f64)
            .is_some_and(|len| (0.05..=100_000.0).contains(&len))
}

const LANE_SHAPE_RANGES: [(&str, f64, f64, f64); 5] = [
    ("/radius/value", 0.0, 1e-4, 1e6),
    ("/angle", 0.0, 0.0, 90.0),
    ("/arc/value", 360.0, 0.0, 360.0),
    ("/radiusThickness", 1.0, 0.0, 1.0),
    ("/length", 0.0, 0.0, 1e6),
];
const LANE_REACH: f64 = 1e6;
const LANE_RATE_MAX: f64 = 1e5;
const LANE_PARTICLES_MAX: i64 = 16_383;

fn within(v: Option<&Value>, default: f64, lo: f64, hi: f64) -> bool {
    v.map_or(Some(default), Value::as_f64)
        .is_some_and(|v| (lo..=hi).contains(&v))
}

const UI_VERTICES_MAX: i64 = 65_534;

/// The client's UI renderer draws nothing once a frame's mesh reaches 65,535 vertices, 4 per particle. The engine reads a cap below 0 as 0.
fn ui_cap_drawn(ps: &Value) -> bool {
    ps.pointer("/InitialModule/maxNumParticles")
        .and_then(Value::as_i64)
        .is_some_and(|n| (1..=LANE_PARTICLES_MAX).contains(&n))
}

/// A mesh system bakes its mesh's vertices per particle; the count is known only from the exported mesh, not for the built-in plane.
fn ui_mesh_vertices(sys: &Value) -> Option<i64> {
    if sys["builtinPlane"] == json!(true) {
        return None;
    }
    let pos = sys.pointer("/mesh/pos")?.as_array()?;
    i64::try_from(pos.len() / 2).ok().filter(|&v| v > 0)
}

fn ui_vertices_drawn(sys: &Value, ps: &Value) -> bool {
    if !ui_cap_drawn(ps) {
        return false;
    }
    if sys["renderMode"] != json!("mesh") {
        return true;
    }
    let cap = ps
        .pointer("/InitialModule/maxNumParticles")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    ui_mesh_vertices(sys).is_some_and(|v| cap * v <= UI_VERTICES_MAX)
}

/// A MinMaxCurve as the lane reads it: `["const", v]`, `["two", min, max]`, `["curve", scalar, keys]` or `["twocurves", scalar, max keys, min keys]`, each key `[time, value, in slope, out slope]`; none for a weighted key or a slope that is not a number.
fn lane_curve(v: &Value) -> Option<Value> {
    let keys = |side: &str| -> Option<Value> {
        v.get(side)?
            .get("m_Curve")?
            .as_array()?
            .iter()
            .map(|k| {
                let n = |key: &str| k.get(key).and_then(Value::as_f64);
                (k.get("weightedMode").and_then(Value::as_i64).unwrap_or(0) == 0).then_some(())?;
                Some(json!([
                    n("time")?,
                    n("value")?,
                    n("inSlope")?,
                    n("outSlope")?
                ]))
            })
            .collect::<Option<Vec<Value>>>()
            .map(Value::from)
    };
    let s = v.get("scalar")?.as_f64()?;
    match v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
        0 => Some(json!(["const", s])),
        3 => Some(json!(["two", v.get("minScalar")?.as_f64()?, s])),
        1 => Some(json!(["curve", s, keys("maxCurve")?])),
        2 => Some(json!([
            "twocurves",
            s,
            keys("maxCurve")?,
            keys("minCurve")?
        ])),
        _ => None,
    }
}

/// The size a drag scaled by size reads: the start size (a constant or two) and, with Size over Lifetime on one shared constant or curve, that curve, which the lane applies after each step; none with Size by Speed, a 3D start size, split size axes or a random size curve.
fn lane_drag_size(ps: &Value) -> Option<Value> {
    let start = ps.pointer("/InitialModule/startSize")?;
    let shared = |v: &Value| matches!(v["minMaxState"].as_i64().unwrap_or(0), 0 | 1);
    (matches!(start["minMaxState"].as_i64().unwrap_or(0), 0 | 3)
        && !flag(ps.get("InitialModule"), "size3D")
        && module_on(ps, "SizeBySpeedModule").is_none())
    .then_some(())?;
    let curve = match module_on(ps, "SizeModule") {
        None => Value::Null,
        Some(m) => {
            let c = m.get("curve")?;
            (!flag(Some(m), "separateAxes") && shared(c)).then_some(())?;
            lane_curve(c)?
        }
    };
    Some(json!({ "start": lane_curve(start)?, "curve": curve }))
}

/// The modules a lane particle runs through in all three axes, in the forms the port was run over: Noise at High quality with shared strength (a constant), damping on, no remap and no rotation or size amount, one to four octaves and a constant scroll speed; Limit Velocity on its magnitude path with a constant drag, one scaled by size only in `lane_drag_size`'s forms; Velocity over Lifetime in Local space, constant or two-constant axes and constant orbit, offset, radial and speed modifier; a two-constant gravity modifier. `Some(None)` where none of them moves the particle off the start speed's line, `None` where one is in a form the port was not run over.
fn lane_mods(ps: &Value) -> Option<Option<Value>> {
    let state = |v: Option<&Value>| v.and_then(|v| v["minMaxState"].as_i64()).unwrap_or(0);
    let fixed = |v: Option<&Value>| state(v) == 0;
    let num = |v: &Value, k: &str| v[k].as_f64().unwrap_or(0.0);
    let vel = module_on(ps, "VelocityModule");
    let pushed = vel.is_some_and(|m| {
        ["z", "orbitalX", "orbitalY", "orbitalZ", "radial"]
            .iter()
            .any(|k| mm_set(m.get(*k)))
    });
    let noise = module_on(ps, "NoiseModule");
    let limit = module_on(ps, "ClampVelocityModule");
    let gravity = ps.pointer("/InitialModule/gravityModifier");
    let pulled = mm_set(gravity);
    let flat_noise =
        noise.is_some_and(|n| flag(Some(n), "separateAxes") && !mm_set(n.get("strengthZ")));
    if !(pushed || (noise.is_some() && !flat_noise) || limit.is_some() || pulled) {
        return Some(None);
    }
    let mut mods = json!({ "seed": Value::Null, "gravity": Value::Null, "velocity": Value::Null, "noise": Value::Null, "limit": Value::Null });
    if !flag(Some(ps), "autoRandomSeed") {
        mods["seed"] = json!(
            ps.get("randomSeed")
                .and_then(Value::as_i64)
                .and_then(|v| u64::try_from(v.rem_euclid(1 << 32)).ok())
        );
    }
    if pulled {
        let g = gravity?;
        (state(Some(g)) == 3).then_some(())?;
        mods["gravity"] = json!({ "g": [0.0, -9.81, 0.0], "modifier": [num(g, "minScalar"), num(g, "scalar")], "scalar": num(g, "scalar") });
    }
    if let Some(m) = vel {
        let axes = ["x", "y", "z"].iter().map(|k| match m.get(*k) {
            None => Some(json!([0.0, 0.0])),
            Some(v) => match state(Some(v)) {
                0 => Some(json!([num(v, "scalar"), num(v, "scalar")])),
                3 => Some(json!([num(v, "minScalar"), num(v, "scalar")])),
                _ => None,
            },
        });
        let held = [
            "orbitalX",
            "orbitalY",
            "orbitalZ",
            "orbitalOffsetX",
            "orbitalOffsetY",
            "orbitalOffsetZ",
            "radial",
            "speedModifier",
        ]
        .iter()
        .any(|k| !fixed(m.get(*k)));
        (!held && !flag(Some(m), "inWorldSpace")).then_some(())?;
        let c = |k: &str| m.get(k).map_or(0.0, |v| num(v, "scalar"));
        mods["velocity"] = json!({
            "lin": axes.collect::<Option<Vec<Value>>>()?,
            "orbital": [c("orbitalX"), c("orbitalY"), c("orbitalZ")],
            "offset": [c("orbitalOffsetX"), c("orbitalOffsetY"), c("orbitalOffsetZ")],
            "radial": c("radial"),
        });
    }
    if let Some(n) = noise {
        let octaves = n["octaves"].as_i64().unwrap_or(1);
        let zero = |k: &str| fixed(n.get(k)) && n.get(k).is_none_or(|v| num(v, "scalar") == 0.0);
        let run = n["quality"].as_i64() == Some(2)
            && !flag(Some(n), "separateAxes")
            && flag(Some(n), "damping")
            && !flag(Some(n), "remapEnabled")
            && zero("rotationAmount")
            && zero("sizeAmount")
            && (1..=4).contains(&octaves)
            && fixed(n.get("strength"))
            && fixed(n.get("scrollSpeed"))
            && n["frequency"].as_f64().is_some_and(f64::is_finite);
        run.then_some(())?;
        mods["noise"] = json!({
            "frequency": num(n, "frequency"),
            "damping": true,
            "octaves": octaves,
            "octaveScale": num(n, "octaveScale"),
            "octaveMultiplier": num(n, "octaveMultiplier"),
            "strength": lane_curve(n.get("strength")?)?,
            "positionAmount": lane_curve(n.get("positionAmount")?)?,
            "scrollSpeed": lane_curve(n.get("scrollSpeed")?)?,
        });
    }
    if let Some(l) = limit {
        let drag = l.get("drag")?;
        let sized = num(drag, "scalar") != 0.0 && flag(Some(l), "multiplyDragByParticleSize");
        (!flag(Some(l), "separateAxis") && fixed(Some(drag)) && state(l.get("magnitude")) != 2)
            .then_some(())?;
        mods["limit"] = json!({
            "magnitude": lane_curve(l.get("magnitude")?)?,
            "dampen": num(l, "dampen"),
            "drag": num(drag, "scalar"),
            "byArea": flag(Some(l), "multiplyDragByParticleSize"),
            "bySpeed": flag(Some(l), "multiplyDragByParticleVelocity"),
        });
        if sized {
            mods["limit"]["size"] = lane_drag_size(ps)?;
        }
    }
    Some(Some(mods))
}

/// A Local cone, cone-volume or box system whose particle depth the reader follows as Unity takes it: a shape that draws arc, radius and length alone (a box: x, y and z, with no thickness and a speed modifier of one), a constant or two-constant start speed and speed modifier, a constant or two-constant start lifetime of at most 1e30 s, every number it reads inside the range the port was run over (the shape fields the engine clamps, placement and speed magnitudes, the rate and the particle cap), and nothing else that moves a particle along z. With the modules of `lane_mods` the lane follows every axis, a box takes any constant speed modifier and a circle (its random arc, no spread) joins the shapes. Gives the shape's Euler turn and the start speed in the system's own units, a box's scale and position, and the modules.
#[must_use]
pub fn ui_lane(ps: &Value) -> Option<Value> {
    ui_lane_counted(ps, false)
}

/// `ui_lane` for a system whose births Unity's count law already counts (`counted`): a lane with modules then takes the law's clock, start delay, bursts and simulation speed instead of its own.
#[must_use]
pub fn ui_lane_counted(ps: &Value, counted: bool) -> Option<Value> {
    let num = |v: &Value, k: &str| v[k].as_f64().unwrap_or(0.0);
    let fixed = |v: &Value| matches!(v["minMaxState"].as_i64().unwrap_or(0), 0 | 3);
    let s = module_on(ps, "ShapeModule")?;
    let mods = lane_mods(ps)?;
    let moved = mods.is_some();
    let plain = [
        "randomDirectionAmount",
        "sphericalDirectionAmount",
        "randomPositionAmount",
    ]
    .iter()
    .all(|k| num(s, k) == 0.0)
        && !flag(Some(s), "alignToDirection")
        && s.get("m_Texture").and_then(get_path_id).unwrap_or(0) == 0;
    let cone = matches!(s["type"].as_i64(), Some(4 | 8))
        && plain
        && s["arc"]["mode"].as_i64().unwrap_or(0) == 0
        && num(&s["arc"], "spread") == 0.0;
    let boxed = s["type"].as_i64() == Some(5)
        && plain
        && vec3_of(s.get("boxThickness"), 0.0) == [0.0; 3]
        && module_on(ps, "VelocityModule")
            .and_then(|m| m.get("speedModifier"))
            .is_none_or(|v| {
                v["minMaxState"].as_i64().unwrap_or(0) == 0 && (moved || num(v, "scalar") == 1.0)
            });
    let circle = s["type"].as_i64() == Some(10)
        && plain
        && moved
        && ["arc", "radius"]
            .iter()
            .all(|k| s[*k]["mode"].as_i64().unwrap_or(0) == 0 && num(&s[*k], "spread") == 0.0);
    let pushed = module_on(ps, "VelocityModule").is_some_and(|m| {
        ["z", "orbitalX", "orbitalY", "orbitalZ", "radial"]
            .iter()
            .any(|k| mm_set(m.get(*k)))
            || m.get("speedModifier").is_some_and(|v| !fixed(v))
    });
    let noise_z = module_on(ps, "NoiseModule")
        .is_some_and(|n| !flag(Some(n), "separateAxes") || mm_set(n.get("strengthZ")));
    let other = [
        "ForceModule",
        "InheritVelocityModule",
        "LifetimeByEmitterSpeedModule",
        "ExternalForcesModule",
        "CollisionModule",
        "TriggerModule",
        "SubModule",
    ]
    .iter()
    .any(|m| module_on(ps, m).is_some());
    let local = ps.get("moveWithTransform").and_then(Value::as_i64) == Some(0)
        && ps.get("scalingMode").and_then(Value::as_i64).unwrap_or(0) == 0;
    let speed = ps.pointer("/InitialModule/startSpeed")?;
    let life = ps.pointer("/InitialModule/startLifetime")?;
    let read = |k: &str| {
        life.get(k)
            .and_then(Value::as_f64)
            .is_some_and(|v| v.abs() <= 1e30)
    };
    let lived = fixed(life) && read("scalar") && (life["minMaxState"] != 3 || read("minScalar"));
    let reach = |v: Option<&Value>| within(v, 0.0, -LANE_REACH, LANE_REACH);
    let ends =
        |v: &Value| reach(v.get("scalar")) && (v["minMaxState"] != 3 || reach(v.get("minScalar")));
    let ranged = (boxed
        || LANE_SHAPE_RANGES
            .iter()
            .all(|&(k, d, lo, hi)| within(s.pointer(k), d, lo, hi)))
        && ["m_Scale", "m_Position", "m_Rotation"].iter().all(|m| {
            ["x", "y", "z"]
                .iter()
                .all(|a| reach(s.pointer(&format!("/{m}/{a}"))))
        })
        && ends(speed)
        && module_on(ps, "VelocityModule")
            .and_then(|m| m.get("speedModifier"))
            .is_none_or(ends)
        && module_on(ps, "EmissionModule")
            .is_none_or(|m| within(m.pointer("/rateOverTime/scalar"), 0.0, 0.0, LANE_RATE_MAX))
        && ps
            .pointer("/InitialModule/maxNumParticles")
            .is_some_and(|v| {
                v.as_i64()
                    .is_some_and(|n| (1..=LANE_PARTICLES_MAX).contains(&n))
            });
    if !(cone || boxed || circle)
        || (pushed && !moved)
        || (noise_z && !moved)
        || other
        || !local
        || !(lane_clocked(ps) || (counted && moved))
        || !fixed(speed)
        || !lived
        || !ranged
        || (mm_set(ps.pointer("/InitialModule/gravityModifier")) && !moved)
    {
        return None;
    }
    let speed = if speed["minMaxState"].as_i64() == Some(3) {
        json!({ "mode": "range", "min": num(speed, "minScalar"), "max": num(speed, "scalar") })
    } else {
        json!({ "mode": "const", "v": num(speed, "scalar") })
    };
    let turn = ["x", "y", "z"].map(|a| num(&s["m_Rotation"], a));
    let mut lane = json!({ "turn": turn, "speed": speed });
    if boxed {
        let (_, scale, pos) = shape_frame(s);
        lane["box"] = json!({ "scale": scale, "pos": pos });
    }
    if let Some(mut m) = mods {
        if circle {
            m["circle"] = json!({ "radius": num(&s["radius"], "value"), "thickness": num(s, "radiusThickness"), "arc": num(&s["arc"], "value") });
        }
        lane["mods"] = m;
    }
    Some(lane)
}

/// Colour over Lifetime between two Blend gradients as the bake reads it, the one two-gradient form the runtime ports: the raw module in state 3, both key tracks of two to eight keys, each key a whole time in 0..=65535 (in order) and values in 0..=1.
fn ui_colour_pair(col: &Value, ps: &Value) -> bool {
    let track = |t: &Value, width: usize| {
        t.as_array().is_some_and(|keys| {
            (2..=8).contains(&keys.len())
                && keys.iter().all(|k| {
                    k.as_array().is_some_and(|k| {
                        k.len() == width
                            && k[0].as_u64().is_some_and(|t| t <= 65_535)
                            && k[1..]
                                .iter()
                                .all(|v| v.as_f64().is_some_and(|v| (0.0..=1.0).contains(&v)))
                    })
                })
                && keys
                    .windows(2)
                    .all(|w| w[0][0].as_u64() <= w[1][0].as_u64())
        })
    };
    let blend = |g: &Value| {
        g.as_object().is_some_and(|o| o.len() == 2) && track(&g["c"], 4) && track(&g["a"], 2)
    };
    col["mode"] == json!("gradient")
        && col["pick"] != json!(true)
        && blend(&col["keys"])
        && blend(&col["keysMin"])
        && module_on(ps, "ColorModule")
            .and_then(|m| m.pointer("/gradient/minMaxState"))
            .and_then(Value::as_i64)
            == Some(3)
}

/// A texture sheet whose cell the runtime takes from the bake's own frame index: a grid on the lifetime clock over the whole sheet or one row at random, 1 to 16 tiles each way, a cycle count of 0 to 16 (the bake keeps its whole part), the frame and the start frame each one constant or two inside 0..=1, no flip, and the first texcoord channel in the mask, on a plain billboard.
fn ui_sheet_cells(uv: &Value, sys: &Value) -> bool {
    let int = |k: &str| uv.get(k).and_then(Value::as_i64);
    let unit = |v: Option<&Value>| {
        v.and_then(Value::as_f64)
            .is_some_and(|v| (0.0..=1.0).contains(&v))
    };
    let constant = |k: &str| match uv
        .pointer(&format!("/{k}/minMaxState"))
        .and_then(Value::as_i64)
    {
        Some(0) => unit(uv[k].get("scalar")),
        Some(3) => unit(uv[k].get("scalar")) && unit(uv[k].get("minScalar")),
        _ => false,
    };
    let tiles = |k: &str| int(k).is_some_and(|n| (1..=16).contains(&n));
    let rows = match int("animationType") {
        Some(0) => true,
        Some(1) => int("rowMode") == Some(1) && sys["sheet"]["row"] == json!("random"),
        _ => false,
    };
    int("mode") == Some(0)
        && int("timeMode") == Some(0)
        && rows
        && tiles("tilesX")
        && tiles("tilesY")
        && int("tilesX")
            .zip(int("tilesY"))
            .is_some_and(|(x, y)| x * y >= 2)
        && uv
            .get("cycles")
            .and_then(Value::as_f64)
            .is_some_and(|c| (0.0..=16.0).contains(&c))
        && constant("frameOverTime")
        && constant("startFrame")
        && ["flipU", "flipV"]
            .iter()
            .all(|k| uv.get(*k).and_then(Value::as_f64) == Some(0.0))
        && int("uvChannelMask").is_some_and(|m| m & 1 != 0)
        && sys["sheet"].is_object()
        && sys["flip"].is_null()
        && sys["renderMode"] == json!("billboard")
        && sys["ram"].is_null()
        && sys["mainST"].is_null()
}

/// The UI particle program the sprite path reproduces: it reads the position, the colour and the first texcoord pair only (no second set or blend fraction for the bake's sheet texcoords) and draws the texel there times the colour times `_TintColor`, doubled in colour, under the pass blend `[SrcAlpha, _DstBlend]`; a head on it is the sprite where the tint is (0.5, 0.5, 0.5, 1), drawn in the blend its `_DstBlend` names, and its sheet texcoords read the same texels where the texture wraps both axes alike, Repeat or Clamp, as the one wrap the reader gives a texture does.
pub const UI_SPRITE_PROGRAM: &str = "Torappu/UI/AlphaBlend";

#[must_use]
pub fn ui_sheet_sampled(shader: Option<&str>, sampler: Option<&Value>) -> bool {
    let wrap = |k: usize| sampler.and_then(|s| s.get(k)).and_then(Value::as_i64);
    shader == Some(UI_SPRITE_PROGRAM)
        && matches!(wrap(1), Some(WRAP_REPEAT | WRAP_CLAMP))
        && wrap(1) == wrap(2)
}

pub const UI_HEAD_PROGRAM_NEED: &str = "uiHeadProgram";
pub const UI_HEAD_MATERIAL: &str = "uiHeadMaterial";
pub const UI_UV_ROTATION_NEED: &str = "uiUvRotation";
pub const UI_TEXTURE_MIPS_NEED: &str = "uiTextureMips";

/// A head on `UI_SPRITE_PROGRAM` drawn exactly, as its blend class and whether it takes the prefab's port of the program; `None` holds it.
#[must_use]
pub fn ui_head_route(
    sys: &Value,
    mat: &Value,
    blend: Option<[i64; 2]>,
    sampler: Option<&Value>,
) -> Option<(&'static str, bool)> {
    let class = match blend {
        Some([5, 1]) => "additive",
        Some([5, 10]) => "normal",
        _ => return None,
    };
    let float = |k: &str| {
        mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
            .and_then(Value::as_f64)
    };
    let unkeyed = mat
        .get("m_ValidKeywords")
        .and_then(Value::as_array)
        .is_none_or(Vec::is_empty)
        && mat
            .get("m_ShaderKeywords")
            .and_then(Value::as_str)
            .is_none_or(|k| k.trim().is_empty());
    let alpha_split = mat
        .pointer("/m_SavedProperties/m_TexEnvs/_AlphaTex/m_Texture")
        .and_then(get_path_id)
        .is_some_and(|p| p != 0);
    let state = unkeyed
        && !alpha_split
        && float("_ColorMask") == Some(15.0)
        && float("_StencilComp") == Some(8.0)
        && float("_StencilOp") == Some(0.0)
        && ["colorCurve", "ram", "vertexDissolve"]
            .iter()
            .all(|k| sys[*k].is_null());
    if !state {
        return None;
    }
    let tint = mat.pointer("/m_SavedProperties/m_Colors/_TintColor");
    let channel = |k: &str| tint.and_then(|t| t.get(k)).and_then(Value::as_f64);
    let neutral = ["r", "g", "b", "a"]
        .iter()
        .zip([0.5, 0.5, 0.5, 1.0])
        .all(|(k, v)| channel(k) == Some(v));
    let sprite = matches!(sys["renderMode"].as_str(), Some("billboard" | "stretch"));
    if neutral
        && sprite
        && ["tint", "abTint", "mainST"]
            .iter()
            .all(|k| sys[*k].is_null())
    {
        return Some((class, false));
    }
    let wrap = |k: usize| sampler.and_then(|s| s.get(k)).and_then(Value::as_i64);
    let sampled = matches!(wrap(0), Some(1 | 2))
        && matches!(wrap(1), Some(WRAP_REPEAT | WRAP_CLAMP))
        && wrap(1) == wrap(2);
    let tinted = ["r", "g", "b", "a"].iter().all(|k| channel(k).is_some());
    (sampled && sprite && tinted && sys["trail"].is_null()).then_some((class, true))
}

/// A textured head draws its material's program: the plain sprite under `uiHeadBlend` (held `wrapAxes` where its texture wraps the two axes differently), the prefab's port (marked `uiHeadPort`, held until the port takes it), or a hold naming the program.
pub fn ui_head_holds(
    sys: &mut Value,
    mat: Option<&Value>,
    blend: Option<[i64; 2]>,
    sampler: Option<&Value>,
) {
    if sys["tex"].is_null() {
        return;
    }
    if sampler
        .and_then(|s| s.get(3))
        .is_some_and(|m| m.as_i64() != Some(1))
    {
        need(sys, UI_TEXTURE_MIPS_NEED);
    }
    if sampler
        .and_then(|s| s.get(SAMPLER_ANISO))
        .is_some_and(|a| a.as_i64().is_none_or(|a| a > 1))
    {
        need(sys, super::avg_ui::TEXTURE_FILTER_NEED);
    }
    let shader = mat
        .and_then(|m| m.get("_shaderName"))
        .and_then(Value::as_str);
    let Some(mat) = mat.filter(|_| shader == Some(UI_SPRITE_PROGRAM)) else {
        sys["uiHeadProgram"] = json!(shader.unwrap_or(""));
        need(sys, UI_HEAD_PROGRAM_NEED);
        if shader.is_some_and(|s| super::avg_ui::PARTICLE_PORTED.contains(&s)) {
            sys[UI_HEAD_MATERIAL] = json!(true);
            start_clamped(sys);
        }
        return;
    };
    match ui_head_route(sys, mat, blend, sampler) {
        Some((class, false)) => {
            sys["blend"] = json!(class);
            need(sys, "uiHeadBlend");
            start_clamped(sys);
            let wrap = |k: usize| sampler.and_then(|s| s.get(k)).and_then(Value::as_i64);
            if wrap(1) != wrap(2) {
                need(sys, "wrapAxes");
            }
        }
        Some((class, true)) => {
            sys["blend"] = json!(class);
            sys["uiHeadPort"] = json!(true);
            need(sys, "uiAlphaBlend");
            start_clamped(sys);
        }
        None => need(sys, "uiAlphaBlend"),
    }
}

pub const UI_START_HDR_NEED: &str = "uiStartHdr";
pub const UI_PREWARM_NEED: &str = "uiPrewarm";
pub const UI_WARM_NEED: &str = "uiWarm";

pub const EMIT_LAW: &str = "emitLaw";
pub const EMIT_COUNT_NEED: &str = "emitCount";
pub const EMIT_DELAY: &str = "emitDelay";
pub const EMIT_REPEAT: &str = "emitRepeat";
pub const EMITTER_UNIT: &str = "emitterUnit";
pub const EMITTER_VELOCITY_NEED: &str = "emitterVelocity";
pub const SUB_UNIT: &str = "subUnit";
const EMIT_VALUE_MAX: f64 = 1e5;
const RATE_LOADED_MAX: f64 = 1e7;
const BURSTS_MAX: usize = 8;
const DELAY_MAX: f64 = 60.0;
const SPEED_MAX: f64 = 10.0;
const STEP_MIN: f32 = 1e-5;
const WARM_MAX: f64 = 300.0;

/// Marks each system whose births the reader counts on Unity's own single-precision clock; any other one is held.
pub fn emit_laws(objects: &HashMap<i64, (i32, Value)>, particles: &mut [ParticleData]) {
    let ps_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 198)
        .filter_map(|(_, ps)| Some((ps.get("m_GameObject").and_then(get_path_id)?, ps)))
        .collect();
    let unreadable = fx_delay_form_gos(objects, &go_to_transform(objects));
    for p in particles {
        let kid = !p.json["subEmitterOf"].is_null();
        if let Some(ps) = ps_of.get(&p.go_pid).filter(|ps| {
            (if kid {
                kid_counted(&p.json, ps)
            } else {
                emit_counted(&p.json, ps)
            }) && sub_chain_plain(objects, ps, 0)
                && !unreadable.contains(&p.go_pid)
                && (p.ram.is_none() || ram_room(&p.json, ps))
        }) {
            p.json[EMIT_LAW] = json!(true);
            if let Some(rate) = p.json.pointer_mut("/emission/rate") {
                loaded_rate(rate);
            }
            if let Some(ends) = emit_delay(ps).filter(|e| !kid && !e.is_empty()) {
                p.json[EMIT_DELAY] = json!(ends);
            }
            if let Some(repeats) = emit_repeat(ps) {
                p.json[EMIT_REPEAT] = repeats;
            }
            if kid && mm_set(ps.pointer("/EmissionModule/rateOverDistance")) {
                p.json[SUB_UNIT] = json!(1.0 / SKELETON_SCALE);
            }
        } else {
            need(&mut p.json, EMIT_COUNT_NEED);
        }
        if let Some(ps) = ps_of.get(&p.go_pid) {
            emitter_reads(&mut p.json, ps);
        }
    }
}

/// The count as run, on a system whose rate Unity loads unchanged; a rate over distance is one constant on the emitter's own travel.
#[must_use]
pub fn operator_counted(sys: &Value, ps: &Value) -> bool {
    let mut rate = sys["emission"]["rate"].clone();
    loaded_rate(&mut rate);
    // An operator `delay` holds the start delay in real seconds; the count's own test wants it on the system clock.
    let held = ps
        .pointer("/startDelay/scalar")
        .and_then(Value::as_f64)
        .unwrap_or(0.0)
        .max(0.0);
    let speed = sys["simSpeed"].as_f64().unwrap_or(1.0);
    let mut clocked = sys.clone();
    if held > 0.0 && speed > 0.0 && std::env::var("DYNCHAR_SLOW_DELAY").as_deref() != Ok("0") {
        clocked["delay"] = json!(sys["delay"].as_f64().unwrap_or(0.0) - held + held / speed);
    }
    emit_counted(&clocked, ps)
        && (!mm_set(ps.pointer("/EmissionModule/rateOverDistance"))
            || std::env::var("DYNCHAR_OP_ROAM").as_deref() != Ok("0"))
        && rate == sys["emission"]["rate"]
}

/// The same count on a dynamic illustration's systems: only one that plays on its own (no sub-emitter names it) and holds a rate Unity loads unchanged, so the mark alone moves it and the reader without the mark runs as before. One that counts a rate over distance also takes `inv_scale`, the px a world unit stands for, to read its emitter's travel in.
pub fn operator_emit_laws(
    objects: &HashMap<i64, (i32, Value)>,
    particles: &mut [ParticleData],
    inv_scale: f64,
) {
    let go_of = |ps: &Value| ps.get("m_GameObject").and_then(get_path_id);
    let ps_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 198)
        .filter_map(|(_, ps)| Some((go_of(ps)?, ps)))
        .collect();
    let kids: HashSet<i64> = ps_of
        .values()
        .flat_map(|ps| {
            ps.pointer("/SubModule/subEmitters")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(|sub| sub.get("emitter").and_then(get_path_id))
                .filter_map(|pid| objects.get(&pid))
                .filter(|(cid, child)| *cid == 198 && !std::ptr::eq(child, *ps))
                .filter_map(|(_, child)| go_of(child))
        })
        .collect();
    let unreadable = fx_delay_form_gos(objects, &go_to_transform(objects));
    for p in particles {
        let Some(ps) = ps_of.get(&p.go_pid) else {
            continue;
        };
        let keyed = ps
            .pointer("/EmissionModule/rateOverTime")
            .filter(|_| p.json["emission"]["rate"]["mode"] == json!("curve"))
            .map(|r| super::particles::story_scalar(r, 1.0)["curve"][0]["k"].take())
            .filter(Value::is_object);
        if let Some(k) = &keyed {
            p.json["emission"]["rate"]["curve"][0]["k"] = k.clone(); // the count reads a curve rate from its keys
        }
        // The operator `delay` holds the start delay's `scalar` in real seconds; the reader takes it back out, so it must be the longest end Play can draw.
        let held = ps
            .pointer("/startDelay/scalar")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            .max(0.0);
        let longest = emit_delay(ps).is_some_and(|e| e.iter().all(|&v| v <= held));
        let counted = longest
            && operator_counted(&p.json, ps)
            && sub_chain_plain(objects, ps, 0)
            && !kids.contains(&p.go_pid)
            && !unreadable.contains(&p.go_pid)
            && (p.ram.is_none() || ram_room(&p.json, ps));
        if !counted
            && keyed.is_some()
            && let Some(first) = p.json["emission"]["rate"]["curve"][0].as_object_mut()
        {
            first.remove("k");
        }
        if counted {
            p.json[EMIT_LAW] = json!(true);
            if mm_set(ps.pointer("/EmissionModule/rateOverDistance")) {
                p.json[EMITTER_UNIT] = json!(inv_scale);
            }
            if let Some(ends) = emit_delay(ps).filter(|e| !e.is_empty()) {
                p.json[EMIT_DELAY] = json!(ends);
                p.json["warmDelay"] = json!(p.json["delay"].as_f64().unwrap_or(0.0) - held);
            }
            if let Some(repeats) = emit_repeat(ps) {
                p.json[EMIT_REPEAT] = repeats;
            }
            let raw = ps
                .pointer("/EmissionModule/m_Bursts")
                .and_then(Value::as_array)
                .filter(|raw| {
                    !raw.iter()
                        .any(|bu| matches!(bu["countCurve"]["minMaxState"].as_i64(), Some(1 | 2)))
                });
            if let Some(raw) = raw
                && std::env::var("DYNCHAR_BURST_LAW").as_deref() != Ok("0")
            {
                let law = json!(super::particles::unroll_bursts_by_source(
                    raw,
                    ps["lengthInSec"].as_f64().unwrap_or(0.0)
                ));
                if law != p.json["emission"]["bursts"] {
                    p.json["emission"]["lawBursts"] = law; // each firing with its own draw and source, as the count fires them
                }
            }
        }
    }
}

/// A dynamic illustration's Birth sub-emitter, as Unity runs it: the child emits only from its parent's particles. The parent takes `subLinks` and the child `subId`, `subEmitterOf` and its start lifetime scalar; a child with a shape or a start speed also takes `spawn3`, the frame the reader turns along the parent particle's velocity, built from its own rotation and Local scale at `inv_scale` px a unit. Nothing else of either system moves, so the reader without the fields runs as before. A link is left alone unless it is a plain Birth among a parent's first two, with no empty entry before it, between two systems exported once each on the sprite path, the child named by this link only, with no start delay or pre-roll of its own, a parent whose pre-roll `steps_with_parent` or `born_in_fine_steps` carries, an inherited velocity that is none, inert (Local space) or one constant in Initial mode (written as `inheritVelocity`), mesh renderer, clip-driven emission or bone of its own to ride, a rate of one constant over time and over distance, bursts that fire once at a whole constant count, a parent free of noise, both at simulation speed 1 with no ring buffer, and a frame `story_spawn` lays out whole. `DYNCHAR_OP_KIDS=0` writes none. Returns the links written.
pub fn operator_sub_emitters(
    objects: &HashMap<i64, (i32, Value)>,
    particles: &mut [ParticleData],
    inv_scale: f64,
    own_scale: &dyn Fn(i64) -> [f64; 3],
) -> usize {
    if std::env::var("DYNCHAR_OP_KIDS").as_deref() == Ok("0") {
        return 0;
    }
    let go_tf = go_to_transform(objects);
    let go_of = |ps: &Value| ps.get("m_GameObject").and_then(get_path_id);
    let mut parents: Vec<(i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, ps))| *cid == 198 && module_on(ps, "SubModule").is_some())
        .map(|(pid, (_, ps))| (*pid, ps))
        .collect();
    parents.sort_unstable_by_key(|(pid, _)| *pid);
    let mut links = Vec::new();
    let mut named: HashMap<i64, usize> = HashMap::new();
    for (_, ps) in parents {
        let Some(pgo) = go_of(ps) else {
            continue;
        };
        let mut hole = false;
        let mut entry = 0usize;
        for sub in ps
            .pointer("/SubModule/subEmitters")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let child = sub
                .get("emitter")
                .and_then(get_path_id)
                .and_then(|p| objects.get(&p))
                .filter(|(cid, _)| *cid == 198)
                .and_then(|(_, cps)| Some((go_of(cps)?, cps)));
            let Some((cgo, cps)) = child else {
                hole = true;
                continue;
            };
            *named.entry(cgo).or_default() += 1;
            links.push((pgo, ps, cgo, cps, sub, entry, hole));
            entry += 1;
        }
    }
    let only = |particles: &[ParticleData], go: i64| {
        let mut found = particles.iter().enumerate().filter(|(_, p)| p.go_pid == go);
        found
            .next()
            .filter(|_| found.next().is_none())
            .map(|(i, _)| i)
    };
    let warm = |ps: &Value| ps.get("prewarm").and_then(Value::as_bool) == Some(true);
    let quiet = |ps: &Value| carried_sim_speed(ps) == 1.0 && !ring_buffer(ps);
    let constant = |ps: &Value, k: &str| {
        ps.pointer(k)
            .and_then(|c| c.get("minMaxState"))
            .and_then(Value::as_i64)
            .unwrap_or(0)
            == 0
    };
    // The operator export keeps a burst's time and rounded count alone.
    let single_bursts = |ps: &Value| {
        ps.pointer("/EmissionModule/m_Bursts")
            .and_then(Value::as_array)
            .is_none_or(|bursts| {
                bursts.iter().all(|b| {
                    b["cycleCount"].as_i64() == Some(1)
                        && b["probability"].as_f64() == Some(1.0)
                        && b["countCurve"]["minMaxState"].as_i64() == Some(0)
                        && b["countCurve"]["scalar"]
                            .as_f64()
                            .is_some_and(|n| n.fract() == 0.0)
                })
            })
    };
    let mut written = 0;
    for (pgo, ps, cgo, cps, sub, entry, hole) in links {
        // Inherit Velocity does nothing in Local space; in World space, Initial with one constant is the share of the parent particle's velocity a birth takes. Custom space is left alone.
        let inherits = module_on(cps, "InheritVelocityModule")
            .filter(|_| cps.get("moveWithTransform").and_then(Value::as_i64) != Some(0))
            .map(|iv| {
                inherit_exact(iv)
                    .filter(|(_, range)| range.is_none() && world_simulation(cps))
                    .map(|(k, _)| k)
            });
        let life = cps.pointer("/InitialModule/startLifetime/scalar");
        let plain = sub.get("type").and_then(Value::as_i64) == Some(0)
            && sub.get("properties").and_then(Value::as_i64).unwrap_or(0) == 0
            && entry < STORED_REMAINDERS
            && !hole
            && sub
                .get("emitProbability")
                .and_then(Value::as_f64)
                .is_some_and(|p| (0.0..=1.0).contains(&p))
            && named.get(&cgo) == Some(&1)
            && !named.contains_key(&pgo)
            && module_on(cps, "SubModule").is_none()
            && inherits.is_none_or(|k| k.is_some())
            && start_delay_ends(cps) == (0.0, 0.0)
            && quiet(ps)
            && quiet(cps)
            && !warm(cps)
            && constant(cps, "/EmissionModule/rateOverTime")
            && constant(cps, "/EmissionModule/rateOverDistance")
            && single_bursts(cps)
            && plain_numbers(cps);
        let (Some(pi), Some(ci)) = (only(particles, pgo), only(particles, cgo)) else {
            continue;
        };
        let child = &particles[ci];
        if !plain
            || particles[pi].ram.is_some()
            || child.ram.is_some()
            || !child.json["mesh"].is_null()
            || child.json["renderMode"].as_str() == Some("mesh")
            || child.json["delay"].as_f64().unwrap_or(0.0) != 0.0
            || child.json["emission"]["enabled"] != json!(true)
            || child.json["maxParticles"].as_i64().is_none_or(|n| n < 1)
            || !particles[pi].json["noise"].is_null()
            || (warm(ps)
                && !particles[pi].json["prewarmSec"]
                    .as_f64()
                    .is_some_and(|sec| {
                        steps_with_parent(Some(sec), 1.0)
                            || life.and_then(Value::as_f64).is_some_and(|life| {
                                born_in_fine_steps(
                                    sec,
                                    ps["lengthInSec"].as_f64().unwrap_or(0.0),
                                    life,
                                )
                            })
                    }))
            || ["rateCurve", "delayCurve", "burstCurve", "followBone"]
                .iter()
                .any(|k| !child.json[*k].is_null())
        {
            continue;
        }
        let framed = module_on(cps, "ShapeModule").is_some()
            || mm_nonzero(cps.pointer("/InitialModule/startSpeed"));
        let mut frame = None;
        if framed {
            let own = own_scale(cgo);
            let unit = f64::midpoint(own[0].abs(), own[1].abs()) * inv_scale;
            let turn = world_turn(objects, &go_tf, cgo);
            let axes: [[f64; 3]; 3] =
                std::array::from_fn(|j| std::array::from_fn(|i| turn[i][j] * own[j] * inv_scale));
            let mut laid = child.json.clone();
            let whole = cps.get("scalingMode").and_then(Value::as_i64) == Some(1)
                && story_spawn(&mut laid, cps, axes, unit, true)
                && laid["storyNeeds"] == json!(["spawn3"]);
            if !whole {
                continue;
            }
            frame = Some(laid["spawn3"].take()); // every other change `story_spawn` makes names a need
        }
        let parent_name = go_name(objects, pgo);
        let child = &mut particles[ci].json;
        child["subEmitterOf"] = json!(parent_name);
        child["subId"] = json!(written);
        if let Some(life) = life {
            child["subLife"] = life.clone();
        }
        if let Some(Some(k)) = inherits {
            child["inheritVelocity"] = json!({ "mode": "initial", "k": k });
        }
        if let Some(spawn) = frame {
            child["spawn3"] = spawn;
        }
        let list = &mut particles[pi].json["subLinks"];
        if !list.is_array() {
            *list = json!([]);
        }
        if let Some(a) = list.as_array_mut() {
            a.push(json!({
                "child": go_name(objects, cgo),
                "childId": written,
                "type": "birth",
                "probability": sub.get("emitProbability").and_then(Value::as_f64).unwrap_or(1.0),
                "inherit": 0,
            }));
        }
        written += 1;
    }
    written
}

/// A system that reads its emitter's velocity (a rate over distance, or Initial inherited velocity in World space) and is no sub-emitter's child takes it from its node's travel at the px a unit stands for; a velocity the script sets (mode 2) is held.
pub fn emitter_reads(sys: &mut Value, ps: &Value) {
    let reads = mm_set(ps.pointer("/EmissionModule/rateOverDistance"))
        || sys["inheritVelocity"]["mode"] == json!("initial");
    if !reads || !sys["subEmitterOf"].is_null() {
        return;
    }
    if ps.get("emitterVelocityMode").and_then(Value::as_i64) == Some(2) {
        need(sys, EMITTER_VELOCITY_NEED);
    }
    sys[EMITTER_UNIT] = json!(1.0 / SKELETON_SCALE);
}

/// A rate over distance of none, one constant, or one curve in the optimised form the count was run on (exported per px, no offset, a scalar and every key value times it within 1e5, outside a looping prewarm system), on the emitter's own travel.
fn distance_counted(sys: &Value, ps: &Value) -> bool {
    let rod = ps.pointer("/EmissionModule/rateOverDistance");
    let keyed = |k: &Value| {
        let scalar = k["s"].as_f64().unwrap_or(f64::NAN);
        k["p"] == json!(true)
            && k["m"].as_f64() == Some(SKELETON_SCALE)
            && (0.0..=EMIT_VALUE_MAX).contains(&scalar)
            && k["a"].as_f64().unwrap_or(0.0) == 0.0
            && k.get("held").is_none()
            && k["keys"].as_array().is_some_and(|ks| {
                ks.iter().all(|q| {
                    q[1].as_f64()
                        .is_some_and(|v| (v * scalar).abs() <= EMIT_VALUE_MAX)
                })
            })
            && !(sys["prewarm"] == json!(true) && sys["looping"] == json!(true))
    };
    let formed = match rod
        .and_then(|c| c.get("minMaxState"))
        .and_then(Value::as_i64)
        .unwrap_or(0)
    {
        0 => true,
        1 => sys["rateOverDistance"]["curve"]
            .as_array()
            .is_some_and(|c| !c.is_empty() && keyed(&c[0]["k"])),
        _ => false,
    };
    !mm_set(rod) || (formed && ps.get("emitterVelocityMode").and_then(Value::as_i64) != Some(2))
}

/// The count the reader was run against: an enabled emission on its own clock (a start delay it counts down, playing on awake, not a sub-emitter's child; an activator's delay only wakes it on its frame), a rate of one or two constants up to 1e5 as Unity holds them once loaded (an end below 0 read as 0; nothing while the second is not above 0), or of one curve whose keys the reader reads in the rate's own unit, a scalar of at most 1e7 and every key value times it within 1e5, a rate over distance `distance_counted` reads on the emitter's own travel (a pre-roll counts none: Play resets the emitter's last place before it), at most 8 bursts (all of them read) at a time of 0 to 1e5 s with counts of one or two constants of 0 to 1e5 (truncated, as Unity counts them) that fire once a cycle, or 0 to 1e5 times at least 0.01 s apart, a duration of 0.05 to 1e5 s, at least one particle and no ring buffer, and a simulation speed of at most 10 whose sixtieth of a second is at least 1e-5 s (speed 1 exactly, or the exported speed). A looping prewarm system pre-rolls for 1e-5 to 300 s over a duration of 0.05 to 99 s.
#[must_use]
pub fn emit_counted(sys: &Value, ps: &Value) -> bool {
    if !plain_numbers(ps) {
        return false;
    }
    let num = |v: &Value, k: &str| v.get(k).and_then(Value::as_f64);
    let m = &ps["EmissionModule"];
    let rate = &m["rateOverTime"];
    let (hi, lo) = (
        num(rate, "scalar").unwrap_or(0.0),
        num(rate, "minScalar").unwrap_or(0.0),
    );
    let rated = match rate["minMaxState"].as_i64().unwrap_or(0) {
        0 => loaded(hi) <= EMIT_VALUE_MAX,
        1 => {
            hi <= RATE_LOADED_MAX
                && keyed_rate(&sys["emission"]["rate"]["curve"][0]["k"], loaded(hi))
        }
        3 => loaded(hi) <= EMIT_VALUE_MAX && loaded(lo) <= EMIT_VALUE_MAX,
        _ => false,
    };
    let speed = num(ps, "simulationSpeed").unwrap_or(1.0);
    let step = (1.0_f32 / 60.0) * speed as f32;
    let paced = (speed == 1.0 || sys["simSpeed"].as_f64() == Some(speed))
        && step >= STEP_MIN
        && speed <= SPEED_MAX;
    let duration = sys["duration"].as_f64().unwrap_or(0.0);
    let woken = |ends: Vec<f64>| {
        let top = ends.iter().copied().fold(0.0_f64, f64::max);
        sys["delay"].as_f64().unwrap_or(0.0) - top / sys["simSpeed"].as_f64().unwrap_or(1.0) >= 0.0
            && (ends.len() == 2 || sys["delayMin"].is_null())
    };
    let warmed = sys["prewarm"] != json!(true)
        || sys["looping"] != json!(true)
        || (sys["prewarmSec"]
            .as_f64()
            .is_some_and(|s| (f64::from(1e-5_f32)..=WARM_MAX).contains(&s))
            && (0.05..=99.0).contains(&duration));
    rated
        && bursts_counted(m)
        && paced
        && warmed
        && sys["emission"]["enabled"] == json!(true)
        && distance_counted(sys, ps)
        && sys["rateCurve"].is_null()
        && emit_delay(ps).is_some_and(woken)
        && sys["playOnAwake"] != json!(false)
        && sys["subEmitterOf"].is_null()
        && (0.05..=1e5).contains(&duration)
        && sys["maxParticles"].as_i64().is_some_and(|n| n >= 1)
        && !ring_buffer(ps)
}

/// At most 8 bursts, all of them read, at a time of 0 to 1e5 s with counts of one or two constants of 0 to 1e5 that fire once a cycle, or 0 to 1e5 times at least 0.01 s apart.
fn bursts_counted(m: &Value) -> bool {
    let num = |v: &Value, k: &str| v.get(k).and_then(Value::as_f64);
    let within = |v: f64| (0.0..=EMIT_VALUE_MAX).contains(&v);
    let listed = m["m_Bursts"].as_array().map_or(0, Vec::len);
    let read = listed <= BURSTS_MAX
        && m["m_BurstCount"]
            .as_i64()
            .is_none_or(|n| usize::try_from(n) == Ok(listed));
    let fired = m["m_Bursts"].as_array().is_none_or(|bursts| {
        bursts.iter().all(|b| {
            let c = &b["countCurve"];
            let (top, low) = (
                num(c, "scalar").unwrap_or(0.0),
                num(c, "minScalar").unwrap_or(0.0),
            );
            let counted = match c["minMaxState"].as_i64().unwrap_or(0) {
                0 => within(top),
                3 => within(top) && within(low),
                _ => false,
            };
            let cycled = match b["cycleCount"].as_i64().unwrap_or(1) {
                1 => true,
                n => {
                    within(n as f64)
                        && num(b, "repeatInterval")
                            .is_some_and(|g| (f64::from(0.01_f32)..=EMIT_VALUE_MAX).contains(&g))
                }
            };
            counted
                && cycled
                && within(num(b, "time").unwrap_or(0.0))
                && num(b, "probability").is_none_or(f64::is_finite)
        })
    });
    read && fired
}

/// The count the reader runs on a sub-emitter child's parent particle's clock: an enabled emission at a rate of one constant up to 1e5, the bursts the count reads, a rate over distance of none, or of one constant or one curve (a later link rebuilds its remainder from its scalars and the particle's speed in the parent's space, which only a kid law parent's words carry: `settle_kid_tally`), no empty entry before the link, a start delay of one or two constants of at least 0 with no activator's wait on top, at least one particle and no ring buffer, and a duration of 0.05 to 1e5 s unless it loops.
#[must_use]
pub fn kid_counted(sys: &Value, ps: &Value) -> bool {
    if !plain_numbers(ps) || sys["subEmitterOf"].is_null() {
        return false;
    }
    let m = &ps["EmissionModule"];
    let state = |v: Option<&Value>| {
        v.and_then(|c| c.get("minMaxState"))
            .and_then(Value::as_i64)
            .unwrap_or(0)
    };
    let rate = m.get("rateOverTime");
    let rated = state(rate) == 0
        && loaded(
            rate.and_then(|r| r.get("scalar"))
                .and_then(Value::as_f64)
                .unwrap_or(0.0),
        ) <= EMIT_VALUE_MAX;
    let rod = m.get("rateOverDistance");
    let rod_read = !mm_set(rod) || matches!(state(rod), 0 | 1);
    let tallied = !sys["storyNeeds"].as_array().is_some_and(|l| {
        l.iter()
            .any(|n| matches!(n.as_str(), Some("subEmitterTally" | SUB_HOLE_NEED)))
    });
    let delay = ps.get("startDelay");
    let at = |k: &str| {
        delay
            .and_then(|s| s.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
    };
    let delayed = match state(delay) {
        0 => at("scalar") >= 0.0,
        3 => at("scalar") >= 0.0 && at("minScalar") >= 0.0,
        _ => false,
    };
    let ungated = (sys["delay"].as_f64().unwrap_or(0.0) - start_delay_ends(ps).1).abs() < 1e-9;
    let duration = sys["duration"].as_f64().unwrap_or(0.0);
    rated
        && bursts_counted(m)
        && rod_read
        && tallied
        && delayed
        && ungated
        && sys["emission"]["enabled"] == json!(true)
        && (sys["looping"] == json!(true) || (0.05..=1e5).contains(&duration))
        && sys["maxParticles"].as_i64().is_some_and(|n| n >= 1)
        && !ring_buffer(ps)
}

/// The reader writes a float that is not finite as null, or as the string "inf", "-inf" or "nan", and every read of the count takes such a field for an absent one. A field the count reads must be a JSON number where it is present (a JSON bool for a switch), or the system is held; only a curve key's slope may be "inf" or "-inf", the step the curve evaluator reads.
fn plain_numbers(ps: &Value) -> bool {
    let number = |v: &Value, k: &str| v.get(k).is_none_or(Value::is_number);
    let boolean = |v: &Value, k: &str| v.get(k).is_none_or(Value::is_boolean);
    let step = |v: &Value, k: &str| {
        v.get(k)
            .is_none_or(|s| s.is_number() || matches!(s.as_str(), Some("inf" | "-inf")))
    };
    let mm = |v: Option<&Value>, keys: &[&str], slopes: &[&str]| {
        v.is_none_or(|c| {
            c.is_object()
                && ["minMaxState", "scalar", "minScalar"]
                    .iter()
                    .all(|k| number(c, k))
                && ["maxCurve", "minCurve"].iter().all(|side| {
                    c.get(*side)
                        .and_then(|s| s.get("m_Curve"))
                        .is_none_or(|ks| {
                            ks.as_array().is_some_and(|ks| {
                                ks.iter().all(|kf| {
                                    keys.iter().all(|k| number(kf, k))
                                        && slopes.iter().all(|k| step(kf, k))
                                })
                            })
                        })
                })
        })
    };
    let (initial, emission) = (ps.get("InitialModule"), ps.get("EmissionModule"));
    let bursts = |m: &Value| {
        m.get("m_Bursts").is_none_or(|list| {
            list.as_array().is_some_and(|list| {
                list.iter().all(|b| {
                    ["time", "cycleCount", "repeatInterval", "probability"]
                        .iter()
                        .all(|k| number(b, k))
                        && mm(b.get("countCurve"), &[], &[])
                })
            })
        })
    };
    ["lengthInSec", "simulationSpeed", "ringBufferMode"]
        .iter()
        .all(|k| number(ps, k))
        && ["looping", "prewarm"].iter().all(|k| boolean(ps, k))
        && ps
            .get("playOnAwake")
            .is_none_or(|v| v.is_boolean() || matches!(v.as_i64(), Some(0 | 1)))
        && mm(ps.get("startDelay"), &[], &[])
        && ps
            .get("LifetimeByEmitterSpeedModule")
            .is_none_or(|m| boolean(m, "enabled"))
        && initial.is_none_or(|m| {
            number(m, "maxNumParticles")
                && number(m, "ringBufferMode")
                && mm(m.get("startLifetime"), &["value"], &[])
        })
        && emission.is_none_or(|m| {
            boolean(m, "enabled")
                && number(m, "m_BurstCount")
                && mm(
                    m.get("rateOverTime"),
                    &["time", "value", "weightedMode"],
                    &["inSlope", "outSlope"],
                )
                && mm(m.get("rateOverDistance"), &[], &[])
                && bursts(m)
        })
}

/// The pre-roll of a looping prewarm system takes each sub-emitter child's start lifetime and duration, down the chain the exporter walks; a child field that is present must be a JSON number, as for the system itself.
fn sub_chain_plain(objects: &HashMap<i64, (i32, Value)>, ps: &Value, depth: usize) -> bool {
    if depth > 8
        || !ps
            .pointer("/SubModule/enabled")
            .is_some_and(|e| e.as_bool() == Some(true) || e.as_i64() == Some(1))
    {
        return true;
    }
    let number = |v: &Value, k: &str| v.get(k).is_none_or(Value::is_number);
    let lifetime = |child: &Value| {
        number(child, "lengthInSec")
            && child
                .pointer("/InitialModule/startLifetime")
                .is_none_or(|c| {
                    c.is_object()
                        && ["minMaxState", "scalar", "minScalar"]
                            .iter()
                            .all(|k| number(c, k))
                        && ["maxCurve", "minCurve"].iter().all(|side| {
                            c.pointer(&format!("/{side}/m_Curve")).is_none_or(|ks| {
                                ks.as_array()
                                    .is_some_and(|ks| ks.iter().all(|kf| number(kf, "value")))
                            })
                        })
                })
    };
    ps.pointer("/SubModule/subEmitters")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .all(|sub| {
            let Some((198, child)) = sub
                .get("emitter")
                .and_then(get_path_id)
                .filter(|&p| p != 0)
                .and_then(|p| objects.get(&p))
                .map(|(c, v)| (*c, v))
            else {
                return true;
            };
            std::ptr::eq(child, ps)
                || (lifetime(child) && sub_chain_plain(objects, child, depth + 1))
        })
}

/// The `GameObject`s whose wake delay the exporter cannot read: a `_delayTime` activator on the object or an ancestor (up to the spine root, as the delay lookup walks) that is switched on and holds a value that is present and not a JSON number, or whose `m_Enabled` is in neither form the reader writes. The client switches such an object off and calls it on again after that delay, so an infinite or undefined one is never drawn.
fn fx_delay_form_gos(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
) -> HashSet<i64> {
    let bad: HashSet<i64> = objects
        .values()
        .filter(|(cid, v)| {
            *cid == 114
                && v.get("_delayTime")
                    .is_some_and(|d| switched_on(v).is_none_or(|on| on && !d.is_number()))
        })
        .filter_map(|(_, v)| v.get("m_GameObject").and_then(get_path_id))
        .collect();
    if bad.is_empty() {
        return bad;
    }
    let spine: HashSet<i64> = objects
        .values()
        .filter(|(cid, v)| *cid == 114 && v.get("skeletonDataAsset").is_some())
        .filter_map(|(_, v)| v.get("m_GameObject").and_then(get_path_id))
        .collect();
    let father = |tf: &Value| tf.get("m_Father").and_then(get_path_id).filter(|&p| p != 0);
    let under = |go: i64| {
        if bad.contains(&go) {
            return true;
        }
        let mut cur = go_tf
            .get(&go)
            .and_then(|tf| objects.get(tf))
            .and_then(|(_, tf)| father(tf));
        for _ in 0..256 {
            let Some((4, tf)) = cur.and_then(|p| objects.get(&p)) else {
                break;
            };
            let owner = tf.get("m_GameObject").and_then(get_path_id);
            if owner.is_some_and(|g| spine.contains(&g)) {
                break;
            }
            if owner.is_some_and(|g| bad.contains(&g)) {
                return true;
            }
            cur = father(tf);
        }
        false
    };
    go_tf.keys().copied().filter(|&go| under(go)).collect()
}

/// The reader's shader emitter indexes its vertices in 16 bits, so it keeps at most 65535 over the vertices of a particle alive (4 for a quad, else its largest mesh). An engine cap within that is the engine's; past it, the live count must never reach it.
#[must_use]
pub fn ram_room(sys: &Value, ps: &Value) -> bool {
    let room = vertex_room(sys);
    ps["InitialModule"]["maxNumParticles"]
        .as_u64()
        .is_some_and(|n| n <= room as u64)
        || (!mm_set(ps.pointer("/EmissionModule/rateOverDistance"))
            && live_bound(ps).is_some_and(|n| n <= room as f64))
}

fn vertex_room(sys: &Value) -> usize {
    let vertices = std::iter::once(&sys["mesh"])
        .chain(sys["meshes"].as_array().into_iter().flatten())
        .filter(|m| m["idx"].as_array().is_some_and(|i| i.len() >= 3))
        .filter_map(|m| m["pos"].as_array().map(|p| p.len() / 2))
        .fold(4, usize::max);
    65535 / vertices
}

/// The most particles alive at once: every birth within the longest life plus 1.1 s (the longest step, pre-roll steps included, and a frame), from the top rate (times 1.001, plus 0.02 a second of single-precision drift, plus 2) and from each burst at its top count once a loop, or once a repeat. `None` where a life or a count is a curve, or a module stretches a life.
fn live_bound(ps: &Value) -> Option<f64> {
    let top = |c: &Value| {
        let (hi, lo) = (
            c["scalar"].as_f64().unwrap_or(0.0),
            c["minScalar"].as_f64().unwrap_or(0.0),
        );
        match c["minMaxState"].as_i64().unwrap_or(0) {
            0 => Some(hi),
            3 => Some(hi.max(lo)),
            _ => None,
        }
    };
    if module_on(ps, "LifetimeByEmitterSpeedModule").is_some() {
        return None;
    }
    let life = top(&ps["InitialModule"]["startLifetime"]).filter(|l| l.is_finite())?;
    let window = life.max(0.0) + 1.1;
    let duration = ps["lengthInSec"].as_f64().filter(|&d| d > 0.0)?;
    let loops = if ps["looping"].as_bool() == Some(false) {
        1.0
    } else {
        (window / duration).ceil() + 1.0
    };
    let m = &ps["EmissionModule"];
    let rate = top(&m["rateOverTime"])?.max(0.0);
    let mut n = (rate * window * 1.001 + 0.02 * window).ceil() + 2.0;
    for b in m["m_Bursts"].as_array().into_iter().flatten() {
        let count = top(&b["countCurve"])?.max(0.0).trunc();
        let repeats = match b["cycleCount"].as_i64().unwrap_or(1) {
            c if c > 0 => c as f64,
            _ => (duration / b["repeatInterval"].as_f64().filter(|&g| g > 0.0)?).ceil() + 1.0,
        };
        n += count * repeats * loops;
    }
    Some(n).filter(|n| n.is_finite())
}

fn loaded(v: f64) -> f64 {
    v.clamp(0.0, RATE_LOADED_MAX)
}

fn loaded_rate(rate: &mut Value) {
    let ends: &[&str] = match rate["mode"].as_str() {
        Some("const") => &["v"],
        Some("range") => &["min", "max"],
        _ => &[],
    };
    for &k in ends {
        if let Some(v) = rate[k].as_f64() {
            rate[k] = json!(loaded(v));
        }
    }
    if let Some(s) = rate.pointer_mut("/curve/0/k/s")
        && let Some(v) = s.as_f64()
    {
        *s = json!(loaded(v));
    }
}

fn keyed_rate(keyed: &Value, scalar: f64) -> bool {
    keyed["m"].as_f64() == Some(1.0)
        && keyed["a"].as_f64().unwrap_or(0.0) == 0.0
        && keyed.get("held").is_none()
        && keyed["keys"].as_array().is_some_and(|ks| {
            ks.iter().all(|q| {
                q[1].as_f64()
                    .is_some_and(|v| (v * scalar).abs() <= EMIT_VALUE_MAX)
            })
        })
}

/// Each burst's time, cycle count and interval as Unity reads them, for a system with a burst that repeats: the reader fires each one on the engine's own repeat clock.
#[must_use]
pub fn emit_repeat(ps: &Value) -> Option<Value> {
    let bursts = ps["EmissionModule"]["m_Bursts"].as_array()?;
    let cycles = |b: &Value| b["cycleCount"].as_i64().unwrap_or(1);
    bursts.iter().any(|b| cycles(b) != 1).then(|| {
        bursts
            .iter()
            .map(|b| {
                let at = |k: &str| b[k].as_f64().unwrap_or(0.0);
                json!([at("time"), cycles(b), at("repeatInterval")])
            })
            .collect()
    })
}

/// The start delay Play draws, as the reader counts it down on the system's own clock: one constant, or two in their order with one draw between them. Empty when Play draws none (no delay, or a prewarm system, whose exported wait leaves it out when looping); `None` for a curve, an end below 0 or past 60 s, or a one-shot prewarm system.
#[must_use]
pub fn emit_delay(ps: &Value) -> Option<Vec<f64>> {
    let sd = ps.get("startDelay");
    let at = |k: &str| {
        sd.and_then(|s| s.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
    };
    let (low, top) = (at("minScalar"), at("scalar"));
    let ends = match sd
        .and_then(|s| s.get("minMaxState"))
        .and_then(Value::as_i64)
        .unwrap_or(0)
    {
        3 if low != top => vec![low, top],
        0 | 3 => vec![top],
        _ => return None,
    };
    if !ends.iter().all(|v| (0.0..=DELAY_MAX).contains(v)) {
        return None;
    }
    if ends.iter().all(|&v| v == 0.0) {
        return Some(Vec::new());
    }
    match ps.get("prewarm") {
        None | Some(Value::Bool(false)) => Some(ends),
        Some(Value::Bool(true)) if ps["looping"] == json!(true) => Some(Vec::new()),
        Some(_) => None,
    }
}

/// The lane route counts its births itself; a canvas prewarm system neither it nor the counted start (looping, no host delay) runs is held.
fn unmark_emit_law(sys: &mut Value, held: bool) {
    if let Some(o) = sys.as_object_mut() {
        o.remove(EMIT_LAW);
        o.remove(EMIT_DELAY);
        o.remove(EMIT_REPEAT);
        o.remove(SUB_UNIT);
    }
    if let Some(list) = sys["storyNeeds"].as_array_mut() {
        list.retain(|n| n.as_str() != Some(EMIT_COUNT_NEED));
    }
    if held {
        need(sys, EMIT_COUNT_NEED);
    }
}

/// The canvas route feeds the emitter place of a counted system whose node sits right under its UIParticle (`direct`): a Local prewarm one off the lane and the place the UIParticle's Set stored, a counted World one that does not prewarm off its node's place each frame (its first canvas frame takes no travel, and the story command that shows it runs in the Update step, so that place is the show clip's first sample). Any other canvas system emitting over distance stays on the old count and reads no emitter velocity.
pub fn ui_distance(sys: &mut Value, direct: bool) {
    let counted =
        direct && sys[EMITTER_UNIT].is_number() && json_max_abs(&sys["rateOverDistance"]) > 1e-9;
    let placed = counted
        && sys["simulationSpace"] == json!("local")
        && sys["prewarm"] == json!(true)
        && law_warm(sys);
    let world = counted
        && sys["simulationSpace"] == json!("world")
        && sys["prewarm"] != json!(true)
        && sys[EMIT_LAW] == json!(true);
    if placed || world {
        return;
    }
    if let Some(o) = sys.as_object_mut() {
        o.remove(EMITTER_UNIT);
    }
    if sys[EMIT_LAW] == json!(true) && json_max_abs(&sys["rateOverDistance"]) > 1e-9 {
        unmark_emit_law(sys, true);
    }
}

fn ui_warm(sys: &Value) -> bool {
    sys["uiLane"].is_object()
        && sys["looping"] == json!(true)
        && sys["delay"].as_f64().unwrap_or(0.0) == 0.0
        && sys["trail"].is_null()
        && sys["prewarmSec"]
            .as_f64()
            .is_some_and(|s| (f64::from(1e-5_f32)..=12.0).contains(&s))
        && sys["duration"]
            .as_f64()
            .is_some_and(|d| (0.05..=99.0).contains(&d))
}

fn law_warm(sys: &Value) -> bool {
    sys[EMIT_LAW] == json!(true)
        && sys["looping"] == json!(true)
        && sys["delay"].as_f64().unwrap_or(0.0) == 0.0
}

/// The client clamps a particle's start colour into bytes, so a head whose start colour passes one has no exact draw on either route.
fn start_clamped(sys: &mut Value) {
    if hdr_start_colour(sys) {
        need(sys, UI_START_HDR_NEED);
    }
}

/// After the port: a head it did not take keeps its hold, and a system left with no texture (the port gives one) has no program the reader draws.
pub fn ui_head_leftovers(meta: &mut Value) {
    let list = meta.get_mut("systems").and_then(Value::as_array_mut);
    for sys in list.into_iter().flatten() {
        if let Some(o) = sys.as_object_mut() {
            o.remove("uiHeadPort");
            o.remove(UI_HEAD_MATERIAL);
        }
        if sys["tex"].is_null() {
            need(sys, UI_HEAD_PROGRAM_NEED);
        }
    }
}

/// The UIParticle bake fills the mesh's texcoords itself (the sheet cell, then the next cell and the blend), so a renderer that asks for vertex streams past Unity's default position, normal, colour and first texcoord does not get them.
#[must_use]
pub fn ui_vertex_streams(renderer: &Value) -> bool {
    let custom = renderer.get("m_UseCustomVertexStreams");
    let on = custom.and_then(Value::as_bool) == Some(true)
        || custom.and_then(Value::as_i64).is_some_and(|v| v != 0);
    on && renderer
        .get("m_VertexStreams")
        .and_then(Value::as_array)
        .is_none_or(|l| {
            l.iter()
                .any(|v| !v.as_i64().is_some_and(|id| [0, 1, 3, 4].contains(&id)))
        })
}

pub const UI_WORLD_DEPTH: &str = "uiWorldDepth";

/// A World system counted on the emission law right under its UIParticle whose modules the stage law runs in World (`depth.law.wide.world`): the reader poses its bodies in the canvas's world, and each particle's world z is the depth the bake sorts by.
fn ui_world_law(sys: &Value) -> bool {
    sys["simulationSpace"] == json!("world")
        && sys[EMIT_LAW] == json!(true)
        && sys[EMITTER_UNIT].is_number()
        && sys.pointer("/depth/law/wide/world") == Some(&json!(true))
}

/// The bake sorts a system's triangles with an unstable sort: by depth alone under no sort mode, by age then particle under the two age modes. The order is the runtime's where every triangle ties on depth (a flat system under a chain that stays in the plane) or where depth only splits a quad's own pair, which ties while the quad is not tilted. Anything else is held, named by what puts the particles at distinct depths (`still`: no clip moves the emitter's depth; a World system reaches here only under a still parent frame). So is a Colour over Lifetime the bake reads through a per-particle draw: the runtime ports its read of one gradient.
pub fn ui_bake_holds(
    sys: &mut Value,
    ps: &Value,
    planar: bool,
    squashed: bool,
    still: bool,
    pivot_z: bool,
    sampled: bool,
) {
    let drawn = ui_vertices_drawn(sys, ps);
    if !drawn {
        need(sys, "uiVertexLimit");
    }
    if !sys["meshes"].is_null() {
        need(sys, "uiMeshChoice");
    }
    let stretched = sys["renderMode"] == json!("stretch");
    let camera_term = sys
        .pointer("/stretch/cameraVelocityScale")
        .and_then(Value::as_f64)
        != Some(0.0);
    if stretched && (camera_term || pivot_z || module_on(ps, "UVModule").is_some()) {
        need(sys, "uiStretchBake");
    }
    if sys["alignVelocity"].as_bool() == Some(true) {
        need(sys, "uiVelocityBake");
    }
    let col = &sys["colorOverLife"];
    let one_gradient = col["mode"] == json!("gradient")
        && col["keys"].is_object()
        && col["keysMin"].is_null()
        && col["stopsMin"].is_null()
        && col["pick"] != json!(true);
    let pair = ui_colour_pair(col, ps);
    if col.is_object() && !one_gradient && !pair {
        need(sys, "uiColorDraw");
    }
    if pair {
        sys["colorOverLife"]["bakePair"] = json!(true);
        need(sys, "uiColorPair");
    }
    if let Some(uv) = module_on(ps, "UVModule") {
        let mode = |k: &str| uv[k].as_i64().unwrap_or(0);
        let constant = |k: &str| matches!(uv[k]["minMaxState"].as_i64(), Some(0 | 3));
        let form = mode("mode") != 0
            || mode("animationType") != 0
            || !constant("frameOverTime")
            || !constant("startFrame");
        let whole = |k: &str| uv[k].as_u64().is_some_and(u64::is_power_of_two);
        let cells = !whole("tilesX") || !whole("tilesY");
        if (form || cells) && sampled && ui_sheet_cells(uv, sys) {
            sys["sheet"]["bakeCells"] = json!(true);
            need(sys, "uiSheetCell");
        } else {
            if form {
                need(sys, "uiSheetForm");
            }
            if cells {
                need(sys, "uiSheetCells");
            }
        }
    }
    if sys["blend"] != json!("additive") && sys["maxParticles"].as_u64() != Some(1) {
        let turned = ui_turned(ps) || !sys["foldFrame"].is_null();
        let tilted = turned && sys["alignScale"][2].as_f64().unwrap_or(1.0) != 0.0;
        let mode = sys["sortMode"].as_i64().unwrap_or(0);
        let by_age = matches!(mode, 2 | 3) && !stretched;
        let quads = matches!(sys["renderMode"].as_str(), Some("billboard" | "stretch"));
        let local = ps.get("moveWithTransform").and_then(Value::as_i64) == Some(0);
        let tied = ui_flat(ps) || (squashed && local) || (still && ui_level(ps));
        let spawned = sys["depth"].is_object() && sys["spawn3"].is_object();
        let flat_box = sys["spawn3"].is_null() && sys["shape"]["type"] == json!("box");
        let lane = (mode == 0 && still && (spawned || flat_box) && sys["ram"].is_null())
            .then(|| ui_lane_counted(ps, sys[EMIT_LAW] == json!(true)))
            .flatten()
            .filter(|l| {
                if l["mods"].is_object() {
                    spawned
                } else {
                    l["box"].is_object() == flat_box
                }
            });
        if quads
            && planar
            && !tilted
            && sys["ram"].is_null()
            && (by_age || (mode == 0 && tied && !pivot_z))
        {
            if drawn {
                sys["uiSort"] = json!(mode);
                need(sys, "uiSort");
                if sys["arrayOrder"].is_null() {
                    array_order(sys, ps);
                }
            }
        } else if !quads || !planar {
            need(sys, "uiDepthChain");
        } else if tilted {
            need(
                sys,
                if ui_level(ps) {
                    "uiDepthTurn"
                } else {
                    "uiDepthTilt"
                },
            );
        } else if pivot_z && ((mode == 0 && tied) || lane.is_some()) {
            need(sys, "uiDepthPivot");
        } else if let Some(lane) = lane {
            sys["uiSort"] = json!(0);
            need(sys, "uiSort");
            if sys["arrayOrder"].is_null() {
                array_order(sys, ps);
            }
            sys["uiLane"] = lane;
            need(sys, "uiLane");
        } else if drawn && mode == 0 && depth_module(ps) && ui_world_law(sys) {
            sys["uiSort"] = json!(0);
            need(sys, "uiSort");
            if sys["arrayOrder"].is_null() {
                array_order(sys, ps);
            }
            sys[UI_WORLD_DEPTH] = json!(true);
            need(sys, UI_WORLD_DEPTH);
        } else {
            let cone = module_on(ps, "ShapeModule")
                .is_none_or(|s| matches!(s["type"].as_i64(), Some(4 | 8)));
            need(
                sys,
                if depth_module(ps) {
                    "uiDepthModule"
                } else if cone {
                    "uiDepthStep"
                } else {
                    "uiDepthShape"
                },
            );
        }
    }
}

/// The size `_GenerateParticleGeometry` holds a particle's larger side to, taken on its own size before the transform's scale, when this system can reach it.
#[must_use]
pub fn ui_size_clamp(ps: &Value, renderer: Option<&Value>) -> Option<f64> {
    let r = renderer?;
    let start = ["startSize", "startSizeY", "startSizeZ"]
        .iter()
        .map(|k| mm_max_abs(ps.pointer(&format!("/InitialModule/{k}"))))
        .fold(0.0, f64::max);
    let over_life = module_on(ps, "SizeModule").map_or(1.0, |m| {
        ["curve", "y", "z"]
            .iter()
            .map(|k| mm_max_abs(m.get(*k)))
            .fold(0.0, f64::max)
    });
    // An orthographic `_PrepareData` clamps to maxParticleSize times the far-plane viewport width: 12.8 units for the reader's fixed 16:9 stage.
    let limit = r
        .get("m_MaxParticleSize")
        .and_then(Value::as_f64)
        .unwrap_or(0.5)
        * 12.8;
    (start * over_life > limit).then_some(limit)
}

/// `ParticleContext.ShouldRenderMain`: false for a render mode of None or no main material, so the client draws nothing.
#[must_use]
pub fn renders_main(renderer: Option<&Value>) -> bool {
    renderer.is_none_or(|r| {
        r.get("m_RenderMode").and_then(Value::as_i64) != Some(5)
            && r.pointer("/m_Materials/0")
                .and_then(get_path_id)
                .is_some_and(|m| m != 0)
    })
}

/// `systems` (the UIParticle's `_particles`, in draw order) as a story-effect `[particles].json` in `dir`, positions and sizes
/// in the node's local px, Y up, origin at its pivot. `outer` is the node's rest scale times its ancestors'.
#[must_use]
#[allow(clippy::too_many_arguments, clippy::too_many_lines)]
pub fn export_ui_particles(
    objects: &HashMap<i64, (i32, Value)>,
    resources: &HashMap<String, Vec<u8>>,
    node_go: i64,
    systems: &[i64],
    scale3d: [f64; 3],
    outer: f64,
    frame: &UiParticleFrame,
    dir: &Path,
    stem: &str,
) -> UiParticleSet {
    let mut out = UiParticleSet::default();
    let mut sub = objects.clone();
    for (_, v) in sub.values_mut().filter(|(c, _)| *c == 224) {
        let go = v.get("m_GameObject").and_then(get_path_id).unwrap_or(0);
        if let Some(&[x, y]) = frame.local_pos.get(&go) {
            v["m_LocalPosition"]["x"] = json!(x);
            v["m_LocalPosition"]["y"] = json!(y);
        }
    }
    normalize_transforms(&mut sub);
    let go_tf = go_to_transform(&sub);
    let name_of = |pid: i64| -> String {
        objects
            .get(&pid)
            .and_then(|(_, ps)| ps.get("m_GameObject"))
            .and_then(get_path_id)
            .map_or_else(|| "?".to_string(), |g| go_name(objects, g))
    };
    let Some(&node_tf) = go_tf.get(&node_go) else {
        return out;
    };
    let ps_go = |pid: i64| -> Option<i64> {
        objects
            .get(&pid)
            .filter(|(c, _)| *c == 198)
            .and_then(|(_, ps)| ps.get("m_GameObject"))
            .and_then(get_path_id)
    };
    let renderer_of: HashMap<i64, i64> = sub
        .iter()
        .filter(|(_, (c, _))| *c == 199)
        .filter_map(|(pid, (_, v))| Some((v.get("m_GameObject").and_then(get_path_id)?, *pid)))
        .collect();
    let mut keep: Vec<i64> = Vec::new();
    let mut clamp_at: HashMap<i64, (f64, f64)> = HashMap::new();
    let mut world_size: HashMap<i64, f64> = HashMap::new();
    let host = BgParticleHost::new(&sub).on_frames(STORY_FRAME_HZ);
    let all_world = systems
        .iter()
        .filter_map(|p| sub.get(p))
        .filter(|(c, ps)| *c == 198 && module_on(ps, "EmissionModule").is_some())
        .all(|(_, ps)| ps.get("moveWithTransform").and_then(Value::as_i64) == Some(1));
    for &pid in systems {
        let name = name_of(pid);
        let Some(go) = ps_go(pid) else {
            out.left_out.push((name, "missing system".into()));
            continue;
        };
        let up = ancestors_of(&sub, &go_tf, go);
        if go != node_go && !up.contains(&node_go) {
            out.left_out.push((name, "outside its UIParticle".into()));
            continue;
        }
        let world = host.world_of_go(&sub, go).0;
        let lossy = (0..2)
            .map(|j| f64::from(world[0][j]).hypot(f64::from(world[1][j])))
            .fold(0.0, f64::max);
        let node_world = host.world_of_go(&sub, node_go).0;
        let node_lossy = f64::from(node_world[0][0]).hypot(f64::from(node_world[1][0]));
        let lossy_world = if node_lossy > 1e-12 {
            lossy / node_lossy * SKELETON_SCALE * outer
        } else {
            0.0
        };
        let ps = &sub[&pid].1;
        if module_on(ps, "EmissionModule").is_none() {
            continue;
        }
        let renderer = renderer_of.get(&go).map(|r| &sub[r].1);
        if !renders_main(renderer) {
            continue;
        }
        if let Some(why) = ui_particle_blocker(
            ps,
            renderer,
            scale3d,
            frame.gravity_world,
            frame.world_follow && all_world,
        ) {
            out.left_out.push((name, why.into()));
            continue;
        }
        world_size.insert(
            go,
            mm_max_abs(ps.pointer("/InitialModule/startSize")) * lossy_world,
        );
        if let Some(limit) = ui_size_clamp(ps, renderer) {
            let start = mm_max_abs(ps.pointer("/InitialModule/startSize"));
            clamp_at.insert(go, (limit, start));
        }
        if let Some(clipping) = frame.clip_shaders {
            let shader = renderer
                .and_then(|r| r.pointer("/m_Materials/0"))
                .and_then(get_path_id)
                .and_then(|m| sub.get(&m))
                .and_then(|(_, m)| m.get("_shaderName"))
                .and_then(Value::as_str);
            if !shader.is_some_and(|s| clipping.contains(s)) {
                out.left_out.push((
                    name,
                    "under a RectMask2D, its shader has no UNITY_UI_CLIP_RECT variant".into(),
                ));
                continue;
            }
        }
        keep.push(pid);
    }
    // Activation below the node is the reader's to gate, per system, from the clip.
    let below_node: Vec<i64> = keep
        .iter()
        .filter_map(|&p| ps_go(p))
        .flat_map(|go| {
            let up = ancestors_of(&sub, &go_tf, go);
            let end = up.iter().position(|&g| g == node_go).unwrap_or(0);
            std::iter::once(go).chain(up.into_iter().take(end))
        })
        .collect();
    for go in below_node {
        if let Some((_, g)) = sub.get_mut(&go) {
            g["m_IsActive"] = json!(true);
        }
    }
    sub.retain(|pid, (c, _)| *c != 198 || keep.contains(pid));
    if let Some((_, tf)) = sub.get_mut(&node_tf) {
        tf["m_Father"] = pptr_null();
        tf["m_LocalPosition"] = json!({"x": 0.0, "y": 0.0, "z": 0.0});
        tf["m_LocalRotation"] = json!({"x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0});
        tf["m_LocalScale"] = json!({"x": 1.0, "y": 1.0, "z": 1.0});
    }
    if let Some((_, g)) = sub.get_mut(&node_go) {
        g["m_IsActive"] = json!(true);
    }
    // The UIParticle bakes through its own renderer; the system's `ParticleSystemRenderer` ships disabled.
    for pid in &keep {
        if let Some(go) = ps_go(*pid)
            && let Some(r) = renderer_of.get(&go)
            && let Some((_, rv)) = sub.get_mut(r)
        {
            rv["m_Enabled"] = json!(true);
        }
    }
    let collected = collect(&sub, resources, Options::default());
    let mut got: Vec<ParticleData> = collected
        .particles
        .into_iter()
        .zip(collected.owners)
        .filter(|(_, o)| *o == node_go)
        .map(|(p, _)| p)
        .collect();
    let flagged = unhonoured(&sub, &got);
    let mut why_of: HashMap<String, &'static str> = HashMap::new();
    let held = [
        ("Disturb Anchor/Origin held", &flagged.anchor_sprite),
        ("Ram-family trail held", &flagged.ram_trail),
    ];
    for (kind, names) in flagged.parts().into_iter().chain(held) {
        for n in names {
            why_of.entry(n.clone()).or_insert(kind);
        }
    }
    let order = |go: i64| {
        keep.iter()
            .position(|&p| ps_go(p) == Some(go))
            .unwrap_or(usize::MAX)
    };
    got.sort_by_key(|p| order(p.go_pid));
    let got_gos: HashSet<i64> = got.iter().map(|p| p.go_pid).collect();
    for &pid in &keep {
        if let Some(go) = ps_go(pid)
            && !got_gos.contains(&go)
        {
            out.left_out
                .push((name_of(pid), "dropped by the collector".into()));
        }
    }
    got.retain(|p| {
        let name = p.json["name"].as_str().unwrap_or("?").to_string();
        match why_of.get(&name) {
            Some(why) => {
                out.left_out.push((name, (*why).to_string()));
                false
            }
            None => true,
        }
    });
    if got.is_empty() || std::fs::create_dir_all(dir).is_err() {
        return out;
    }
    if export_particles(stem, &got, dir, SKELETON_SCALE, None, None, &[], resources) == 0 {
        return out;
    }
    let file = format!("{stem}[particles].json");
    let path = dir.join(&file);
    let Some(mut meta) = std::fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
    else {
        return out;
    };
    let sampler = meta["textureSampler"].clone();
    let Some(list) = meta
        .get_mut("systems")
        .and_then(Value::as_array_mut)
        .filter(|l| l.len() == got.len())
    else {
        for p in &got {
            let name = p.json["name"].as_str().unwrap_or("?").to_string();
            out.left_out
                .push((name, "not matched to its node by the export".into()));
        }
        return out;
    };
    let go_of_tf: HashMap<i64, i64> = objects
        .iter()
        .filter(|(_, (c, _))| matches!(c, 4 | 224))
        .filter_map(|(k, (_, v))| Some((v.get("m_GameObject").and_then(get_path_id)?, *k)))
        .collect();
    let ps_of: HashMap<i64, (i64, &Value)> = objects
        .iter()
        .filter(|(_, (c, _))| *c == 198)
        .filter_map(|(k, (_, v))| Some((v.get("m_GameObject").and_then(get_path_id)?, (*k, v))))
        .collect();
    let sub_fed: HashSet<i64> = ps_of
        .values()
        .flat_map(|(_, v)| {
            v.pointer("/SubModule/subEmitters")
                .and_then(Value::as_array)
        })
        .flatten()
        .filter_map(|e| e.get("emitter").and_then(get_path_id))
        .collect();
    for (k, (sys, p)) in list.iter_mut().zip(&got).enumerate() {
        sys["uiSys"] = json!(k);
        mark_distance_path(sys);
        let direct = ancestors_of(objects, &go_of_tf, p.go_pid).first() == Some(&node_go)
            && ps_of
                .get(&p.go_pid)
                .is_some_and(|(_, ps)| ui_lane_counted(ps, true).is_none());
        ui_distance(sys, direct);
        if sys["depth"].is_object() && sys["stretchHead"] == json!(true) {
            need(sys, "uiStretchDepth");
        }
        if sys["renderMode"] == json!("stretch") {
            ui_stretch_unit(sys, world_size.get(&p.go_pid).copied());
        }
        let own_chain = std::iter::once(p.go_pid)
            .chain(ancestors_of(objects, &go_of_tf, p.go_pid))
            .all(|g| {
                go_of_tf
                    .get(&g)
                    .and_then(|t| objects.get(t))
                    .is_some_and(|(_, t)| {
                        ["x", "y"]
                            .iter()
                            .all(|a| t["m_LocalRotation"][*a].as_f64() == Some(0.0))
                    })
            });
        let (ps_pid, ps) = ps_of
            .get(&p.go_pid)
            .map_or((0, &Value::Null), |(k, v)| (*k, *v));
        let planar = frame.planar && own_chain && !sub_fed.contains(&ps_pid);
        let squashed = std::iter::once(p.go_pid)
            .chain(ancestors_of(objects, &go_of_tf, p.go_pid))
            .any(|g| {
                !frame.depth_keyed.contains(&g)
                    && go_of_tf
                        .get(&g)
                        .and_then(|t| objects.get(t))
                        .is_some_and(|(_, t)| t["m_LocalScale"]["z"].as_f64() == Some(0.0))
            });
        let chain: Vec<i64> = std::iter::once(p.go_pid)
            .chain(ancestors_of(objects, &go_of_tf, p.go_pid))
            .collect();
        let world = ps.get("moveWithTransform").and_then(Value::as_i64) == Some(1);
        let still = !chain.iter().any(|g| frame.depth_moved.contains(g))
            && (!world || !chain.iter().any(|g| frame.depth_keyed.contains(g)));
        let renderer = renderer_of
            .get(&p.go_pid)
            .and_then(|r| sub.get(r))
            .map(|(_, r)| r);
        let pivot_z = renderer
            .and_then(|r| r.pointer("/m_Pivot/z"))
            .is_some_and(|z| z.as_f64() != Some(0.0));
        let mat = renderer
            .and_then(|r| r.pointer("/m_Materials/0"))
            .and_then(get_path_id)
            .and_then(|m| sub.get(&m))
            .filter(|(c, _)| *c == 21)
            .map(|(_, m)| m);
        let sampled = ui_sheet_sampled(
            mat.and_then(|m| m.get("_shaderName"))
                .and_then(Value::as_str),
            sys["tex"]
                .as_u64()
                .and_then(|t| sampler.get(usize::try_from(t).ok()?)),
        );
        ui_bake_holds(sys, ps, planar, squashed, still, pivot_z, sampled);
        if sys["uiLane"].is_object() && lane_clocked(ps) {
            unmark_emit_law(sys, false);
        }
        let head_sampler = sys["tex"]
            .as_u64()
            .and_then(|t| sampler.get(usize::try_from(t).ok()?))
            .cloned();
        ui_head_holds(
            sys,
            mat,
            mat.and_then(super::avg_ui::ui_material_blend),
            head_sampler.as_ref(),
        );
        if renderer.is_some_and(ui_vertex_streams) {
            need(sys, "uiVertexStreams");
        }
        if sys["prewarm"] == json!(true) {
            if ui_warm(sys) || law_warm(sys) {
                sys["uiWarm"] = json!(true);
                need(sys, UI_WARM_NEED);
            } else {
                need(sys, UI_PREWARM_NEED);
                if !sys["uiLane"].is_object() || sys[EMIT_LAW] == json!(true) {
                    unmark_emit_law(sys, true);
                }
            }
        }
        if let Some(n) = frame.owners.get(&p.go_pid) {
            sys["uiNode"] = json!(n);
        }
        drop_stage_culling(sys);
        if let Some(&(limit, own)) = clamp_at.get(&p.go_pid) {
            let px = json_max_abs(&sys["startSize"]);
            if own > 1e-12 && px > 0.0 {
                sys["maxWorldSize"] = json!(limit * px / own);
                need(sys, "maxWorldSize");
            } else {
                need(sys, "maxWorldSizeUnknown");
            }
        }
    }
    adapt_systems(&mut meta);
    array_stillborn(&mut meta);
    let unturned = turn_stretch_textures(&mut meta, dir);
    if let Some(list) = meta.get_mut("systems").and_then(Value::as_array_mut) {
        list.retain(|s| {
            !unturned
                .iter()
                .any(|n| s["name"].as_str() == Some(n.as_str()))
        });
    }
    for name in unturned {
        out.left_out
            .push((name, "stretch texture not turned".into()));
    }
    meta["coordinateSystem"] = json!(
        "UIParticle node px, Y-up, origin at the node's pivot; draw order is the UIParticle's list"
    );
    port_off_main_systems(&mut meta, &got, &renderer_of, &sub, frame, dir);
    ui_head_leftovers(&mut meta);
    let mut unread: BTreeMap<usize, String> = BTreeMap::new();
    let mut drawn: BTreeSet<usize> = BTreeSet::new();
    if let Some(list) = meta.get_mut("systems").and_then(Value::as_array_mut) {
        // A material that binds its art to slots other than the main texture is a shader the particle runtime does not port.
        list.retain_mut(|sys| {
            let k = sys["uiSys"].as_u64().unwrap_or(0) as usize;
            let bound: Vec<String> = sys["matTexSlots"]["bound"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect();
            if sys["tex"].is_null() && !bound.is_empty() {
                unread.insert(k, bound.join(", "));
                return false;
            }
            drawn.insert(k);
            if let Some(o) = sys.as_object_mut() {
                o.remove("uiSys");
            }
            if sys.get("gravity").is_some() {
                sys["gravityWorld"] = json!(true);
            }
            true
        });
    }
    for (k, slots) in unread.iter().filter(|(k, _)| !drawn.contains(k)) {
        let name = got[*k].json["name"].as_str().unwrap_or("?").to_string();
        out.left_out.push((
            name,
            format!("material art on slots the particle runtime does not read: {slots}"),
        ));
    }
    out.drawn = drawn
        .iter()
        .map(|&k| got[k].json["name"].as_str().unwrap_or("?").to_string())
        .collect();
    if out.drawn.is_empty() {
        return out;
    }
    if let Some(list) = meta.get_mut("systems").and_then(Value::as_array_mut) {
        for (i, sys) in list.iter_mut().enumerate() {
            if let Some(m) = sys
                .as_object_mut()
                .and_then(|o| o.remove("uiMaterial"))
                .and_then(|m| m.as_i64())
            {
                out.shaded.push((i, m));
            }
        }
    }
    audit_curve_keys(&mut meta);
    if let Ok(text) = serde_json::to_string(&meta) {
        let _ = super::failures::write(&path, text);
    }
    out.file = Some(file);
    out
}

fn particle_shader_in(objects: &HashMap<i64, (i32, Value)>, mat: i64, list: &[&str]) -> bool {
    objects
        .get(&mat)
        .and_then(|(_, m)| m.get("_shaderName"))
        .and_then(Value::as_str)
        .is_some_and(|s| list.contains(&s))
}

/// Off-`_MainTex` systems the prefab ports, and heads marked `uiHeadPort` (released from `uiAlphaBlend`), get a white sheet (exact cell UVs), no runtime material colour, and `uiMaterial`; an off-main system the port refuses, or one under a RectMask2D whose program ramps its clip edge, takes the hold that names why.
pub fn port_off_main_systems(
    meta: &mut Value,
    got: &[ParticleData],
    renderer_of: &HashMap<i64, i64>,
    sub: &HashMap<i64, (i32, Value)>,
    frame: &UiParticleFrame,
    dir: &Path,
) {
    let Some(port) = frame.ported_material else {
        return;
    };
    let count = meta["systems"].as_array().map_or(0, Vec::len);
    let mut white: HashMap<(u32, u32), usize> = HashMap::new();
    for i in 0..count {
        let sys = &meta["systems"][i];
        let head = sys["uiHeadPort"] == json!(true);
        let shaded = sys[UI_HEAD_MATERIAL] == json!(true);
        let unbound = sys["matTexSlots"]["bound"]
            .as_array()
            .is_none_or(Vec::is_empty);
        if !head && !shaded && (!sys["tex"].is_null() || unbound) {
            continue;
        }
        let Some(go) = sys["uiSys"]
            .as_u64()
            .and_then(|k| got.get(usize::try_from(k).ok()?))
            .map(|p| p.go_pid)
        else {
            continue;
        };
        let Some(mat) = renderer_of
            .get(&go)
            .and_then(|r| sub.get(r))
            .and_then(|(_, r)| r.pointer("/m_Materials/0"))
            .and_then(get_path_id)
            .filter(|&m| m != 0)
        else {
            continue;
        };
        if !head {
            let refused = if !port(sub, mat) {
                Some(
                    super::avg_ui::particle_material_need(sub, mat).unwrap_or(UI_HEAD_PROGRAM_NEED),
                )
            } else if frame.clip_shaders.is_some()
                && particle_shader_in(sub, mat, super::avg_ui::PARTICLE_CLIP_RAMP)
            {
                Some(super::avg_ui::CLIP_RAMP_NEED)
            } else if particle_shader_in(sub, mat, &[super::avg_ui::DISTURB_CUSTOM_DATA])
                && go_scripted(sub, go)
            {
                Some(UI_UV_ROTATION_NEED)
            } else {
                None
            };
            if let Some(n) = refused {
                need(&mut meta["systems"][i], n);
                continue;
            }
        }
        let tiles = |k: &str| {
            sys["sheet"][k]
                .as_u64()
                .and_then(|v| u32::try_from(v).ok())
                .unwrap_or(1)
                .max(1)
        };
        let key = (tiles("tilesX"), tiles("tilesY"));
        let tex = if let Some(&t) = white.get(&key) {
            t
        } else {
            let (w, h) = (16 * key.0, 16 * key.1);
            let Some(rel) =
                super::spine::pool_write_png(dir, &vec![255; (w * h * 4) as usize], w, h)
            else {
                continue;
            };
            for (k, v) in [
                ("textures", json!(rel)),
                ("textureWrap", json!(1)),
                ("textureSampler", json!([1, 1, 1])),
            ] {
                if let Some(t) = meta[k].as_array_mut() {
                    t.push(v);
                }
            }
            let t = meta["textures"].as_array().map_or(1, Vec::len) - 1;
            meta["textureCount"] = json!(t + 1);
            white.insert(key, t);
            t
        };
        let sys = &mut meta["systems"][i];
        sys["tex"] = json!(tex);
        sys["uiMaterial"] = json!(mat);
        sys["displayTex"] = json!(true);
        if let Some(o) = sys.as_object_mut() {
            for k in [
                "tint",
                "abTint",
                "colorCurve",
                "mainST",
                "matTexSlots",
                "uiHeadPort",
                "uiHeadProgram",
            ] {
                o.remove(k);
            }
        }
        if let Some(list) = sys["storyNeeds"].as_array_mut() {
            list.retain(|n| !matches!(n.as_str(), Some("uiAlphaBlend" | UI_HEAD_PROGRAM_NEED)));
        }
    }
}

/// Whether a GameObject carries a script, or does not resolve: `_HG_UV_ROTATION` and `_Rotation0..3` of `Torappu/UI/Disturb(CustomData)` are set only by a script (`FxUVRotation`), never serialized, so they read 0 without one.
fn go_scripted(sub: &HashMap<i64, (i32, Value)>, go: i64) -> bool {
    let Some((_, g)) = sub.get(&go) else {
        return true;
    };
    g.get("m_Component")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .any(|c| {
            c.get("component")
                .and_then(get_path_id)
                .and_then(|p| sub.get(&p))
                .is_none_or(|(class, _)| *class == 114)
        })
}

fn effect_header(stem: &str, s: &Summary) -> Value {
    json!({
        "stem": stem,
        "pxPerUnit": 1.0 / SKELETON_SCALE,
        "cameraOrthoSize": s.camera_ortho_size,
        "effectDuration": s.effect_item.and_then(|e| e.duration),
        "fadeType": s.effect_item.and_then(|e| e.fade_type),
        "orders": s.orders,
        "typeTrees": s.type_trees,
        "post": s.post,
        "unmatched": s.unmatched,
        "unturned": s.unturned,
        "animSkippedShaders": s.anim.skipped_shaders,
        "animDroppedBindings": s.anim.dropped_bindings,
        "animTwinBindings": s.anim.twin_bindings,
        "roots": s.roots.iter().map(|r| json!({
            "name": r.name,
            "active": r.active,
            "posPx": r.pos_px,
            "systems": r.systems,
            "exported": r.exported,
        })).collect::<Vec<_>>(),
    })
}

/// Modules `collect_dynchar_particles` reads; any other enabled module is dropped on export.
pub const PARSED_MODULES: &[&str] = &[
    "InitialModule",
    "EmissionModule",
    "ShapeModule",
    "SizeModule",
    "ColorModule",
    "RotationModule",
    "VelocityModule",
    "ClampVelocityModule",
    "ForceModule",
    "NoiseModule",
    "TrailModule",
    "UVModule",
    "CustomDataModule",
];

fn minmax(v: Option<&Value>) -> Value {
    let Some(v) = v else {
        return Value::Null;
    };
    let state = v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0);
    let scalar = v.get("scalar").and_then(Value::as_f64);
    match state {
        0 => json!(scalar),
        3 => json!([v.get("minScalar").and_then(Value::as_f64), scalar]),
        s => json!({ "state": s, "scalar": scalar }),
    }
}

fn minmax_nonzero(v: Option<&Value>) -> bool {
    v.is_some_and(|v| {
        let state = v.get("minMaxState").and_then(Value::as_i64).unwrap_or(0);
        let scalar = v.get("scalar").and_then(Value::as_f64).unwrap_or(0.0);
        let min = v.get("minScalar").and_then(Value::as_f64).unwrap_or(0.0);
        scalar != 0.0 || (state == 3 && min != 0.0)
    })
}

fn transform_chain(
    objects: &HashMap<i64, (i32, Value)>,
    go_tf: &HashMap<i64, i64>,
    go: i64,
) -> Vec<Value> {
    let mut out = Vec::new();
    let mut cur = go_tf.get(&go).copied();
    while let Some(tf_pid) = cur {
        if out.len() >= 256 {
            break;
        }
        let Some((4, tf)) = objects.get(&tf_pid) else {
            break;
        };
        let g = tf.get("m_GameObject").and_then(get_path_id).unwrap_or(0);
        out.push(json!({
            "name": go_name(objects, g),
            "position": tf.get("m_LocalPosition"),
            "rotation": tf.get("m_LocalRotation"),
            "scale": tf.get("m_LocalScale"),
        }));
        cur = tf.get("m_Father").and_then(get_path_id).filter(|&f| f != 0);
    }
    out
}

pub(crate) fn crc32(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

/// Transform position, scale and euler bindings expand to 3 curves, rotation to 4.
pub(crate) const fn binding_curves(type_id: i64, attribute: i64) -> usize {
    if type_id == 4 {
        match attribute {
            1 | 3 | 4 => 3,
            2 => 4,
            _ => 1,
        }
    } else {
        1
    }
}

/// A clip binding names its target by the CRC32 of its `GameObject` path.
fn path_names(objects: &HashMap<i64, (i32, Value)>) -> HashMap<u32, String> {
    let go_tf = go_to_transform(objects);
    let mut out = HashMap::new();
    out.insert(crc32(b""), String::new());
    for (&go, &tf) in &go_tf {
        let mut names = vec![go_name(objects, go)];
        let mut cur = tf;
        for _ in 0..64 {
            let Some(father) = objects
                .get(&cur)
                .and_then(|(_, t)| t.get("m_Father"))
                .and_then(get_path_id)
                .filter(|&f| f != 0 && objects.contains_key(&f))
            else {
                break;
            };
            let fgo = objects
                .get(&father)
                .and_then(|(_, t)| t.get("m_GameObject"))
                .and_then(get_path_id)
                .unwrap_or(0);
            names.push(go_name(objects, fgo));
            cur = father;
        }
        names.reverse();
        for start in 1..names.len() {
            let p = names[start..].join("/");
            out.insert(crc32(p.as_bytes()), p);
        }
    }
    out
}

const KNOWN_ATTRIBUTES: &[&str] = &[
    "m_IsActive",
    "m_Enabled",
    "weight",
    "m_Weight",
    "m_Color.r",
    "m_Color.g",
    "m_Color.b",
    "m_Color.a",
    "m_FieldOfView",
    "orthographic size",
    "InitialModule.startColor.maxColor.a",
    "InitialModule.startSize.scalar",
    "EmissionModule.rateOverTime.scalar",
    "material._TintColor.a",
    "material._Color.a",
    "material._MainColor.a",
    "material._Amount",
];

/// Eye effects (`AVG_mohu_zhengyan_01`) drive an `HGMobileBlur` volume instead of particles; `blur` keeps only the profile's overrides.
#[must_use]
pub fn post_blur(objects: &HashMap<i64, (i32, Value)>) -> Option<Value> {
    let mb = |pid: i64| match objects.get(&pid) {
        Some((114, v)) => Some(v),
        _ => None,
    };
    let mut volumes: Vec<(&i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, v))| {
            *cid == 114 && v.get("sharedProfile").is_some() && v.get("weight").is_some()
        })
        .map(|(pid, (_, v))| (pid, v))
        .collect();
    volumes.sort_unstable_by_key(|(pid, _)| **pid);
    volumes.into_iter().find_map(|(_, volume)| {
        let profile = volume
            .get("sharedProfile")
            .and_then(get_path_id)
            .and_then(mb)?;
        let settings = profile
            .get("settings")
            .and_then(Value::as_array)?
            .iter()
            .filter_map(|s| get_path_id(s).and_then(mb))
            .find(|s| s.get("m_Name").and_then(Value::as_str) == Some("HGMobileBlur"))?;
        let mut blur = serde_json::Map::new();
        for key in ["enabled", "blurDegree", "blurSpread", "resMode", "quality"] {
            let p = settings.get(key);
            let on = p
                .and_then(|p| p.get("overrideState"))
                .and_then(Value::as_i64)
                .unwrap_or(0)
                != 0;
            if let Some(v) = p.and_then(|p| p.get("value")).filter(|_| on) {
                blur.insert(key.to_string(), v.clone());
            }
        }
        let go = volume
            .get("m_GameObject")
            .and_then(get_path_id)
            .unwrap_or(0);
        let clip = clip_census(objects).into_iter().find_map(|c| {
            let (keys, raw) = c["bindings"].as_array()?.iter().find_map(|b| {
                (b["typeID"] == json!(114)
                    && b["attribute"] == json!("weight")
                    && b["path"]
                        .as_str()
                        .is_some_and(|p| p.rsplit('/').next() == Some(&go_name(objects, go))))
                .then(|| (b["keys"][0].clone(), b["raw"][0].clone()))
                .filter(|(k, _)| k.is_array())
            })?;
            let mut clip = json!({ "keys": keys, "length": c["stop"], "loop": c["loop"] });
            let field = if raw.is_array() { "segs" } else { "held" };
            clip[field] = raw;
            Some(clip)
        });
        Some(json!({
            "blur": blur,
            "weight": volume.get("weight"),
            "clip": clip,
        }))
    })
}

#[must_use]
pub fn clip_census(objects: &HashMap<i64, (i32, Value)>) -> Vec<Value> {
    let paths = path_names(objects);
    let attrs: HashMap<i64, &str> = KNOWN_ATTRIBUTES
        .iter()
        .map(|a| (i64::from(crc32(a.as_bytes())), *a))
        .collect();
    let mut clips: Vec<(&i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 74)
        .map(|(pid, (_, v))| (pid, v))
        .collect();
    clips.sort_unstable_by_key(|(pid, _)| **pid);
    clips
        .into_iter()
        .map(|(_, clip)| {
            let bindings = clip
                .pointer("/m_ClipBindingConstant/genericBindings")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let mut idx = 0usize;
            let rows: Vec<Value> = bindings
                .iter()
                .map(|b| {
                    let type_id = b
                        .get("typeID")
                        .or_else(|| b.get("classID"))
                        .and_then(Value::as_i64)
                        .unwrap_or(-1);
                    let attr = b.get("attribute").and_then(Value::as_i64).unwrap_or(-1);
                    let path = b.get("path").and_then(Value::as_i64).unwrap_or(0) as u32;
                    let n = binding_curves(type_id, attr);
                    let keys: Vec<Value> = (idx..idx + n)
                        .map(|i| {
                            super::anim::decode_curve_any(clip, i).map_or(Value::Null, |pts| {
                                json!(pts.iter().map(|(t, v)| [t, v]).collect::<Vec<_>>())
                            })
                        })
                        .collect();
                    let raw: Vec<Value> = (idx..idx + n)
                        .map(|i| match super::anim::decode_curve_raw(clip, i) {
                            Some(Ok(segs)) => json!(segs),
                            Some(Err(name)) => json!(name),
                            None => Value::Null,
                        })
                        .collect();
                    idx += n;
                    json!({
                        "path": paths.get(&path).cloned().unwrap_or_else(|| format!("#{path:08x}")),
                        "typeID": type_id,
                        "attribute": attrs.get(&attr).map_or_else(|| json!(attr), |a| json!(a)),
                        "customType": b.get("customType"),
                        "keys": keys,
                        "raw": raw,
                    })
                })
                .collect();
            json!({
                "name": clip.get("m_Name"),
                "stop": clip.pointer("/m_MuscleClip/m_StopTime"),
                "loop": clip.pointer("/m_MuscleClip/m_LoopTime"),
                "bindings": rows,
            })
        })
        .collect()
}

fn behaviour_census(objects: &HashMap<i64, (i32, Value)>) -> Vec<Value> {
    let mut mbs: Vec<(&i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 114)
        .map(|(pid, (_, v))| (pid, v))
        .collect();
    mbs.sort_unstable_by_key(|(pid, _)| **pid);
    mbs.into_iter()
        .map(|(pid, v)| {
            let own: serde_json::Map<String, Value> = v
                .as_object()
                .map(|m| {
                    m.iter()
                        .filter(|(k, _)| !k.starts_with("m_") || *k == "m_Name")
                        .map(|(k, v)| (k.clone(), v.clone()))
                        .collect()
                })
                .unwrap_or_default();
            let go = v.get("m_GameObject").and_then(get_path_id).unwrap_or(0);
            json!({ "pathId": pid, "gameObject": go_name(objects, go), "fields": own })
        })
        .collect()
}

#[must_use]
pub fn census(objects: &HashMap<i64, (i32, Value)>) -> Value {
    let rect_transforms = objects.values().filter(|(cid, _)| *cid == 224).count();
    let mut objects = objects.clone();
    normalize_transforms(&mut objects);
    let objects = &objects;
    let go_tf = go_to_transform(objects);
    let renderer_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 199)
        .filter_map(|(_, v)| v.get("m_GameObject").and_then(get_path_id).map(|g| (g, v)))
        .collect();
    let mut systems: Vec<(i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 198)
        .map(|(pid, (_, v))| (*pid, v))
        .collect();
    systems.sort_unstable_by_key(|(pid, _)| *pid);

    let inactive_chain = |go: i64| -> Vec<String> {
        let mut out = Vec::new();
        let mut cur = Some(go);
        for _ in 0..256 {
            let Some(g) = cur else { break };
            if !go_active(objects, g) {
                out.push(go_name(objects, g));
            }
            cur = go_tf
                .get(&g)
                .and_then(|tf| objects.get(tf))
                .and_then(|(_, tf)| tf.get("m_Father"))
                .and_then(get_path_id)
                .filter(|&f| f != 0)
                .and_then(|f| objects.get(&f))
                .and_then(|(_, ftf)| ftf.get("m_GameObject"))
                .and_then(get_path_id);
        }
        out
    };

    let rows: Vec<Value> = systems
        .iter()
        .map(|(_, ps)| {
            let go = ps.get("m_GameObject").and_then(get_path_id).unwrap_or(0);
            let r = renderer_of.get(&go).copied();
            let mat = r
                .and_then(|r| r.get("m_Materials"))
                .and_then(Value::as_array)
                .and_then(|m| m.first())
                .and_then(get_path_id)
                .and_then(|pid| objects.get(&pid))
                .map(|(_, m)| m);
            let tex_name = mat
                .and_then(|m| m.pointer("/m_SavedProperties/m_TexEnvs/_MainTex/m_Texture"))
                .and_then(get_path_id)
                .and_then(|pid| objects.get(&pid))
                .and_then(|(_, t)| t.get("m_Name"))
                .and_then(Value::as_str);
            let mat_float = |k: &str| {
                mat.and_then(|m| m.pointer(&format!("/m_SavedProperties/m_Floats/{k}")))
                    .and_then(Value::as_f64)
            };
            let module_on = |k: &str| {
                ps.get(k)
                    .and_then(|m| m.get("enabled"))
                    .and_then(Value::as_bool)
                    .unwrap_or(false)
            };
            let mut enabled: Vec<String> = ps
                .as_object()
                .map(|m| {
                    m.keys()
                        .filter(|k| k.ends_with("Module") && module_on(k))
                        .cloned()
                        .collect()
                })
                .unwrap_or_default();
            enabled.sort();
            let mut dropped: Vec<String> = enabled
                .iter()
                .filter(|m| !PARSED_MODULES.contains(&m.as_str()))
                .cloned()
                .collect();
            let vel = ps.get("VelocityModule");
            if module_on("VelocityModule") {
                for k in ["orbitalX", "orbitalY", "orbitalZ", "radial"] {
                    if minmax_nonzero(vel.and_then(|v| v.get(k))) {
                        dropped.push(format!("VelocityModule.{k}"));
                    }
                }
                let sm = vel.and_then(|v| v.get("speedModifier"));
                if sm.is_some_and(|s| {
                    s.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) != 0
                        || (s.get("scalar").and_then(Value::as_f64).unwrap_or(1.0) - 1.0).abs()
                            > 1e-6
                }) {
                    dropped.push("VelocityModule.speedModifier".into());
                }
            }
            if let Some(sm) = r.and_then(|r| r.get("m_SortMode")).and_then(Value::as_i64)
                && sm != 0
            {
                dropped.push(format!("Renderer.sortMode={sm}"));
            }
            let sub_emitters = ps
                .pointer("/SubModule/subEmitters")
                .and_then(Value::as_array)
                .map_or(0, Vec::len);
            let initial = ps.get("InitialModule");
            let emission = ps.get("EmissionModule");
            let shape = ps.get("ShapeModule");
            json!({
                "name": go_name(objects, go),
                "layer": objects.get(&go).and_then(|(_, g)| g.get("m_Layer")),
                "root": go_name(objects, root_of(objects, &go_tf, go)),
                "inactive": inactive_chain(go),
                "renderMode": r.and_then(|r| r.get("m_RenderMode")).and_then(Value::as_i64),
                "rendererEnabled": r.and_then(|r| r.get("m_Enabled")).and_then(Value::as_bool),
                "sortingOrder": r.and_then(|r| r.get("m_SortingOrder")).and_then(Value::as_i64),
                "shader": mat.and_then(|m| m.get("_shaderName")).and_then(Value::as_str),
                "material": mat.and_then(|m| m.get("m_Name")).and_then(Value::as_str),
                "srcBlend": mat_float("_SrcBlend"),
                "dstBlend": mat_float("_DstBlend"),
                "texture": tex_name,
                "maxParticles": initial.and_then(|m| m.get("maxNumParticles")).and_then(Value::as_i64),
                "lifetime": minmax(initial.and_then(|m| m.get("startLifetime"))),
                "startSpeed": minmax(initial.and_then(|m| m.get("startSpeed"))),
                "startSize": minmax(initial.and_then(|m| m.get("startSize"))),
                "emissionOn": module_on("EmissionModule"),
                "rate": minmax(emission.and_then(|m| m.get("rateOverTime"))),
                "rateOverDistance": minmax(emission.and_then(|m| m.get("rateOverDistance"))),
                "bursts": emission.and_then(|m| m.get("m_Bursts")).and_then(Value::as_array).map_or(0, Vec::len),
                "shape": module_on("ShapeModule").then(|| json!({
                    "type": shape.and_then(|m| m.get("type")).and_then(Value::as_i64),
                    "radius": shape.and_then(|m| m.pointer("/radius/value")).and_then(Value::as_f64),
                    "angle": shape.and_then(|m| m.get("angle")).and_then(Value::as_f64),
                    "scale": shape.and_then(|m| m.get("m_Scale")),
                })),
                "shapeTransform": shape.map(|s| json!({
                    "position": s.get("m_Position"),
                    "rotation": s.get("m_Rotation"),
                    "scale": s.get("m_Scale"),
                })),
                "chain": transform_chain(objects, &go_tf, go),
                "scalingMode": ps.get("scalingMode").and_then(Value::as_i64),
                "velocity": vel.filter(|_| module_on("VelocityModule")).map(|v| json!({
                    "x": minmax(v.get("x")),
                    "y": minmax(v.get("y")),
                    "z": minmax(v.get("z")),
                    "inWorldSpace": v.get("inWorldSpace"),
                })),
                "duration": ps.get("lengthInSec").and_then(Value::as_f64),
                "looping": ps.get("looping").and_then(Value::as_bool),
                "prewarm": ps.get("prewarm").and_then(Value::as_bool),
                "simulationSpace": ps.get("moveWithTransform").and_then(Value::as_i64),
                "simulationSpeed": ps.get("simulationSpeed").and_then(Value::as_f64),
                "subEmitters": sub_emitters,
                "modules": enabled,
                "dropped": dropped,
                "meshSubMeshes": r
                    .and_then(|r| r.get("m_Mesh"))
                    .and_then(get_path_id)
                    .and_then(|p| objects.get(&p))
                    .and_then(|(_, m)| m.get("m_SubMeshes"))
                    .and_then(Value::as_array)
                    .map(Vec::len),
                "keywords": mat.map(super::particles::material_keywords),
                "unboundDefaults": mat.map(super::avg_mesh::unbound_defaults),
                "raw": {
                    "particleSystem": ps,
                    "renderer": r,
                    "materialProperties": mat.and_then(|m| m.get("m_SavedProperties")),
                },
            })
        })
        .collect();

    let count = |c: i32| objects.values().filter(|(cid, _)| *cid == c).count();
    let mut clips: Vec<&str> = objects
        .values()
        .filter(|(cid, _)| *cid == 74)
        .filter_map(|(_, v)| v.get("m_Name").and_then(Value::as_str))
        .collect();
    clips.sort_unstable();
    let mut meshes: Vec<String> = objects
        .values()
        .filter(|(cid, _)| *cid == 23)
        .filter_map(|(_, v)| v.get("m_GameObject").and_then(get_path_id))
        .map(|g| {
            format!(
                "{}/{}",
                go_name(objects, root_of(objects, &go_tf, g)),
                go_name(objects, g)
            )
        })
        .collect();
    meshes.sort();
    json!({
        "systems": rows,
        "trailRenderers": count(96),
        "lineRenderers": count(120),
        "animators": count(95),
        "animatorControllers": count(91),
        "clips": clips,
        "clipCurves": clip_census(objects),
        "behaviours": behaviour_census(objects),
        "meshRenderers": meshes,
        "meshes": super::avg_mesh::mesh_census(objects),
        "controllers": super::avg_mesh::controller_census(objects),
        "cameras": count(20),
        "rectTransforms": rect_transforms,
    })
}

/// The need of a story system whose renderer culling the reader runs, with the system's `culling` block.
pub const CULLING_NEED: &str = "culling";

/// The need of a story system under a pausing culling mode whose renderer box the exporter does not form.
pub const CULL_BOUNDS_NEED: &str = "cullBounds";

/// What the story exporter makes of a system's culling mode.
#[derive(Debug, PartialEq)]
pub enum StoryCulling {
    Never,
    Port(Value),
    Held,
}

fn raw_f32(v: Option<&Value>) -> f32 {
    match v {
        Some(Value::String(s)) if s == "inf" => f32::INFINITY,
        Some(Value::String(s)) if s == "-inf" => f32::NEG_INFINITY,
        Some(Value::String(_)) => f32::NAN,
        Some(x) => x.as_f64().map_or(0.0, |x| x as f32),
        None => 0.0,
    }
}

fn lane_min(a: f32, b: f32) -> f32 {
    if a.is_nan() || b.is_nan() {
        f32::NAN
    } else if a < b || (a == b && a.is_sign_negative()) {
        a
    } else {
        b
    }
}

fn lane_max(a: f32, b: f32) -> f32 {
    if a.is_nan() || b.is_nan() {
        f32::NAN
    } else if a > b || (a == b && a.is_sign_positive()) {
        a
    } else {
        b
    }
}

/// Unity's Hermite segment between two keys as `(t0, t1, [a, b, c, d])` for `((a r + b) r + c) r + d`, in its own operation order; an infinite slope makes the segment a step.
fn hermite_segment(k0: &Value, k1: &Value) -> (f32, f32, [f32; 4]) {
    let g = |k: &Value, f: &str| raw_f32(k.get(f));
    let (t0, t1, v0, v1) = (g(k0, "time"), g(k1, "time"), g(k0, "value"), g(k1, "value"));
    let (m0, m1) = (g(k0, "outSlope"), g(k1, "inSlope"));
    if m0 == f32::INFINITY || m1 == f32::INFINITY {
        return (t0, t1, [0.0, 0.0, 0.0, v0]);
    }
    if m0 == f32::NEG_INFINITY || m1 == f32::NEG_INFINITY {
        return (t0, t1, [0.0, 0.0, 0.0, v1]);
    }
    let span = t1 - t0;
    let dx = if span.is_nan() { span } else { span.max(1e-4) };
    let dy = v1 - v0;
    let inv = 1.0 / dx;
    let lead = m0 * dx;
    let tail = dx * m1;
    let b = ((dy + (dy + dy)) - lead) - lead - tail;
    let a = ((lead + tail) - dy) - dy;
    let inv2 = inv * inv;
    (t0, t1, [inv * (inv2 * a), inv2 * b, m0, v0])
}

fn hermite_at(c: &[f32; 4], r: f32) -> f32 {
    ((c[0] * r + c[1]) * r + c[2]) * r + c[3]
}

/// The smallest and largest value Unity finds for a curve's keys: the first key, every segment's end, and every turning point inside a segment.
#[must_use]
pub fn curve_range(curve: &Value) -> (f32, f32) {
    let keys = curve
        .get("m_Curve")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let (mut lo, mut hi) = (f32::INFINITY, f32::NEG_INFINITY);
    let Some(first) = keys.first() else {
        return (lo, hi);
    };
    let mut take = |y: f32| {
        lo = lane_min(lo, y);
        hi = lane_max(hi, y);
    };
    take(raw_f32(first.get("value")));
    for pair in keys.windows(2) {
        let (t0, t1, c) = hermite_segment(&pair[0], &pair[1]);
        let a3 = c[0] * 3.0;
        let b2 = c[1] + c[1];
        let roots: Vec<f32> = if a3.abs() >= 1e-5 || a3.is_nan() {
            let disc = b2 * b2 + (a3 * -4.0) * c[2];
            if disc < 0.0 {
                Vec::new()
            } else {
                let root = disc.sqrt();
                let half = 0.5 / a3;
                vec![half * (root - b2), half * (-root - b2)]
            }
        } else if b2.abs() > 1e-5 || b2.is_nan() {
            vec![-c[2] / b2]
        } else {
            Vec::new()
        };
        for r in roots {
            if r >= 0.0 && t0 + r < t1 {
                take(hermite_at(&c, r));
            }
        }
        take(hermite_at(&c, t1 - t0));
    }
    (lo, hi)
}

/// The largest value a `MinMaxCurve` allows as the bounds routine reads it: a constant's positive part, the larger of two constants, a curve's (or both curves') largest key value times the scalar.
#[must_use]
pub fn curve_largest(mm: Option<&Value>) -> f32 {
    let Some(mm) = mm else {
        return 0.0;
    };
    let scalar = raw_f32(mm.get("scalar"));
    match mm.get("minMaxState").and_then(Value::as_i64).unwrap_or(0) {
        0 => {
            if scalar <= 0.0 {
                0.0
            } else {
                scalar
            }
        }
        3 => {
            let low = raw_f32(mm.get("minScalar"));
            if scalar > low { scalar } else { low }
        }
        state => {
            let mut high = curve_range(mm.get("maxCurve").unwrap_or(&Value::Null)).1;
            if state == 2 {
                high = lane_max(
                    high,
                    curve_range(mm.get("minCurve").unwrap_or(&Value::Null)).1,
                );
            }
            high * scalar
        }
    }
}

fn cull_module_on(ps: &Value, module: &str) -> bool {
    match ps.pointer(&format!("/{module}/enabled")) {
        Some(Value::Bool(b)) => *b,
        Some(v) => v.as_i64().unwrap_or(0) != 0,
        None => false,
    }
}

fn raw_int(v: &Value, path: &str) -> i64 {
    match v.pointer(path) {
        Some(Value::Bool(b)) => i64::from(*b),
        Some(x) => x.as_i64().unwrap_or(0),
        None => 0,
    }
}

/// Whether a system fails one of the procedural flag's gates read before its curve tests (Local space, no stop action, no rate over distance, none of the modules that move particles one by one, a constant gravity, a finite lifetime, random arcs and edges).
#[must_use]
pub fn culls_by_particles(ps: &Value) -> bool {
    let movers = [
        "ExternalForcesModule",
        "ClampVelocityModule",
        "RotationBySpeedModule",
        "CollisionModule",
        "TriggerModule",
        "SubModule",
        "NoiseModule",
    ];
    let shape = raw_int(ps, "/ShapeModule/type");
    raw_int(ps, "/moveWithTransform") != 0
        || raw_int(ps, "/stopAction") != 0
        || raw_f32(ps.pointer("/EmissionModule/rateOverDistance/scalar")) != 0.0
        || movers.iter().any(|m| cull_module_on(ps, m))
        || (cull_module_on(ps, "TrailModule") && raw_int(ps, "/TrailModule/mode") == 0)
        || raw_int(ps, "/InitialModule/gravityModifier/minMaxState") != 0
        || raw_f32(ps.pointer("/InitialModule/startLifetime/scalar")) == f32::INFINITY
        || (cull_module_on(ps, "ShapeModule")
            && ((matches!(shape, 4 | 8 | 10 | 17) && raw_int(ps, "/ShapeModule/arc/mode") != 0)
                || (shape == 12 && raw_int(ps, "/ShapeModule/radius/mode") != 0)))
}

/// `[growth by the pivot, growth by 0.71 x size]` of a particle box in the system's units: the largest start size times the size curves over each axis drawn (the engine's running start-size maximum stays 0: only script emission writes it), or `None` when a size is not a number.
#[must_use]
pub fn particle_box_growth(ps: &Value, renderer: &Value) -> Option<[f32; 2]> {
    let axes: &[(&str, &str)] = if raw_int(ps, "/InitialModule/size3D") != 0 {
        &[
            ("startSize", "curve"),
            ("startSizeY", "y"),
            ("startSizeZ", "z"),
        ]
    } else {
        &[("startSize", "curve")]
    };
    let (sol, sbs) = (
        cull_module_on(ps, "SizeModule"),
        cull_module_on(ps, "SizeBySpeedModule"),
    );
    let mut size = 0.0f32;
    for (start, curve) in axes {
        let begin = curve_largest(ps.pointer(&format!("/InitialModule/{start}")));
        let mut most = begin;
        if sol {
            most *= curve_largest(ps.pointer(&format!("/SizeModule/{curve}")));
        }
        if sbs {
            most *= curve_largest(ps.pointer(&format!("/SizeBySpeedModule/{curve}")));
        }
        if most.is_nan() || begin.is_nan() {
            return None;
        }
        if size < most {
            size = most;
        }
    }
    let pivot = ["x", "y", "z"]
        .iter()
        .map(|k| raw_f32(renderer.pointer(&format!("/m_Pivot/{k}"))).abs())
        .fold(0.0f32, f32::max);
    Some([size * pivot, size * 0.71])
}

/// A system under Pause or PauseAndCatchup that fails the procedural flag's early gates is culled by its live particles' box: ported for a Local billboard (a stretched one with its scales for the velocity tail; with a Noise module too, `cull_anim`'s block) with no lights, sprite sheet frames or sub emitters, held otherwise; every other system is never culled by that box.
#[must_use]
pub fn story_culling(ps: &Value, renderer: Option<&Value>) -> StoryCulling {
    let mode = raw_int(ps, "/cullingMode");
    let Some(renderer) = renderer else {
        return StoryCulling::Never;
    };
    if !matches!(mode, 1 | 2) || !culls_by_particles(ps) {
        return StoryCulling::Never;
    }
    let stretched = raw_int(renderer, "/m_RenderMode") == 1;
    let anim = (stretched && cull_module_on(ps, "NoiseModule")).then(|| cull_anim(ps));
    let plain = raw_int(ps, "/moveWithTransform") == 0
        && matches!(raw_int(renderer, "/m_RenderMode"), 0..=3)
        && !matches!(anim, Some(None))
        && !cull_module_on(ps, "LightsModule")
        && !cull_module_on(ps, "SubModule")
        && !(cull_module_on(ps, "UVModule") && raw_int(ps, "/UVModule/mode") == 1)
        && !(cull_module_on(ps, "TrailModule") && raw_int(ps, "/TrailModule/mode") == 0);
    match particle_box_growth(ps, renderer) {
        Some(grow) if plain => {
            let mut block = json!({
                "pause": mode == 2,
                "grow": grow.map(f64::from),
                "life": f64::from(raw_f32(ps.pointer("/InitialModule/startLifetime/scalar"))),
                "align": matches!(raw_int(renderer, "/m_RenderAlignment"), 0 | 1 | 3),
            });
            if stretched {
                block["stretch"] = json!([
                    f64::from(raw_f32(renderer.get("m_VelocityScale"))),
                    f64::from(raw_f32(renderer.get("m_LengthScale"))),
                ]);
            }
            if let Some(Some(a)) = anim {
                block["anim"] = a;
            }
            StoryCulling::Port(block)
        }
        _ => StoryCulling::Held,
    }
}

/// What a stretched box's tail reads under a Noise module, the last step's animated velocity (Velocity over Lifetime from zero, then the noise push) and the start size: the system seed, the velocity and noise in the lane's forms, the speed modifier and the start size; `None` when a module is outside those forms, the start size is not one or two constants, or the size is 3D.
fn cull_anim(ps: &Value) -> Option<Value> {
    let mods = lane_mods(ps)??;
    let size = ps.pointer("/InitialModule/startSize")?;
    (mods["noise"].is_object()
        && matches!(size["minMaxState"].as_i64().unwrap_or(0), 0 | 3)
        && !flag(ps.get("InitialModule"), "size3D"))
    .then_some(())?;
    let speed = module_on(ps, "VelocityModule")
        .and_then(|m| m.pointer("/speedModifier/scalar"))
        .and_then(Value::as_f64)
        .unwrap_or(1.0);
    Some(json!({
        "seed": mods["seed"],
        "velocity": mods["velocity"],
        "speed": speed,
        "noise": mods["noise"],
        "size": lane_curve(size)?,
    }))
}

/// Gives a ported culling back to `cullBounds` when its system has no local frame (`spawn3.lin`, or the procedural box's own `frame`) to form the box in.
pub fn settle_culling(meta: &mut Value) {
    for s in meta["systems"].as_array_mut().into_iter().flatten() {
        if s.get("culling").is_none()
            || s["culling"]["frame"]
                .as_array()
                .is_some_and(|l| l.len() == 9)
            || s["spawn3"]["lin"].as_array().is_some_and(|l| l.len() == 9)
        {
            continue;
        }
        if let Some(o) = s.as_object_mut() {
            o.remove("culling");
        }
        if let Some(list) = s["storyNeeds"].as_array_mut() {
            list.retain(|n| n.as_str() != Some(CULLING_NEED));
        }
        need(s, CULL_BOUNDS_NEED);
    }
}

/// The meshes a procedural cull box reads: the renderer's meshes folded to `[min, max]`, and a mesh shape's `[centre, extent]`.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct CullMeshes {
    pub renderer: Option<[[f32; 3]; 2]>,
    pub shape: Option<[[f32; 3]; 2]>,
}

/// What a procedural system's cull box is formed and placed with: its meshes, the world-to-local columns (four words a column, the fourth unused), the local frame in px per unit (`spawn3.lin`'s layout), its origin in px, y up, and its scale (own under Local scaling, lossy otherwise); `reach` is false when a mesh it needs is out of reach.
#[derive(Debug, Clone, PartialEq)]
pub struct CullFrame {
    pub meshes: CullMeshes,
    pub to_local: [f32; 12],
    pub lin: [f64; 9],
    pub at: [f64; 3],
    pub scale: [f64; 3],
    pub reach: bool,
}

fn pbox_min(a: f32, b: f32) -> f32 {
    if b < a { b } else { a }
}

fn pbox_max(a: f32, b: f32) -> f32 {
    if b > a { b } else { a }
}

fn pbox_fmin(a: f32, b: f32) -> f32 {
    if a.is_nan() {
        b
    } else if b.is_nan() || a < b || (a == b && a.is_sign_negative()) {
        a
    } else {
        b
    }
}

fn pbox_fmax(a: f32, b: f32) -> f32 {
    if a.is_nan() {
        b
    } else if b.is_nan() || a > b || (a == b && a.is_sign_positive()) {
        a
    } else {
        b
    }
}

/// A `MinMaxCurve`'s `(low, high)` as the bounds routine reads it: a constant with 0, two constants in order, a curve's range times the scalar.
fn pbox_range(mm: Option<&Value>) -> (f32, f32) {
    let Some(mm) = mm else {
        return (0.0, 0.0);
    };
    let s = raw_f32(mm.get("scalar"));
    let ms = raw_f32(mm.get("minScalar"));
    match raw_int(mm, "/minMaxState") {
        0 => {
            if s > 0.0 {
                (0.0, s)
            } else {
                (s, 0.0)
            }
        }
        3 => {
            if s > ms {
                (ms, s)
            } else {
                (s, ms)
            }
        }
        state => {
            let (mut lo, mut hi) = curve_range(mm.get("maxCurve").unwrap_or(&Value::Null));
            if state == 2 {
                let (l2, h2) = curve_range(mm.get("minCurve").unwrap_or(&Value::Null));
                lo = pbox_min(lo, l2);
                hi = pbox_max(hi, h2);
            }
            (lo * s, hi * s)
        }
    }
}

/// Half of a force constant's range with 0, or of two constants in order; `None` for a curve, which `force_curve_range` takes.
fn pbox_force(mm: Option<&Value>) -> Option<(f32, f32)> {
    let Some(mm) = mm else {
        return Some((0.0, 0.0));
    };
    let s = raw_f32(mm.get("scalar"));
    let ms = raw_f32(mm.get("minScalar"));
    match raw_int(mm, "/minMaxState") {
        0 => {
            let v = s * 0.5;
            Some(if s > 0.0 { (0.0, v) } else { (v, 0.0) })
        }
        3 => Some(if s > ms {
            (ms * 0.5, s * 0.5)
        } else {
            (s * 0.5, ms * 0.5)
        }),
        _ => None,
    }
}

/// The shape's turn from its Euler degrees as the shape routine forms it: half angles in turns through its own sine polynomial, the Z X Y product, normalised.
fn pbox_turn(deg: [f32; 3]) -> [f32; 4] {
    let half = |v: f32| ((v * f32::from_bits(0x3c8e_fa35)) * 0.5) * f32::from_bits(0x3e22_f983);
    let magic = |v: f32| {
        if v.is_sign_negative() {
            -8_388_608.0f32
        } else {
            8_388_608.0f32
        }
    };
    let lane = |v: f32| -> (f32, f32) {
        let m2 = magic(v);
        let v19 = v + -0.25;
        let v16 = v + m2;
        let m1 = magic(v19);
        let r2 = v16 - m2;
        let x = (v - r2).abs();
        let t2 = v19 + m1;
        let r1 = t2 - m1;
        let y = (v19 - r1).abs();
        (0.25 - x, 0.25 - y)
    };
    let poly = |z: f32| -> f32 {
        let z2 = z * z;
        let a = z2 * f32::from_bits(0xc299_2322) + f32::from_bits(0x42a3_3422);
        let b = z2 * f32::from_bits(0xc225_5ddc) + f32::from_bits(0x40c9_0fda);
        let z4 = z2 * z2;
        let a = z4 * a;
        let z8 = z4 * z4;
        let a = b + a;
        let z8 = z8 * f32::from_bits(0x421e_a0cd);
        let a = z8 + a;
        z * a
    };
    let (mut c, mut s) = ([0.0f32; 3], [0.0f32; 3]);
    for i in 0..3 {
        let (x, y) = lane(half(deg[i]));
        c[i] = poly(x);
        s[i] = poly(y);
    }
    let v4 = [-s[1], s[1], -s[1], s[1]];
    let v3 = [c[2] * s[0], s[2] * s[0], s[2] * c[0], c[2] * c[0]];
    let v2 = [s[2] * c[0], c[2] * c[0], c[2] * s[0], s[2] * s[0]];
    let q: [f32; 4] = std::array::from_fn(|i| v3[i] * c[1] + v4[i] * v2[i]);
    let sq = q.map(|v| v * v);
    let n = (sq[0] + sq[1]) + (sq[2] + sq[3]);
    if n > f32::from_bits(0x0da2_4260) {
        let r = n.sqrt();
        q.map(|v| v / r)
    } else {
        [0.0, 0.0, 0.0, 1.0]
    }
}

/// The columns and translation of a position, turn and scale, in the transform routine's order.
fn pbox_trs(pos: [f32; 3], q: [f32; 4], scale: [f32; 3]) -> [[f32; 3]; 4] {
    let [x, y, z, w] = q;
    let (x2, y2, z2) = (x + x, y + y, z + z);
    let (xx, yy, zz) = (x * x2, y * y2, z * z2);
    let (xy, yz) = (x * y2, y * z2);
    let (wx, wy, wz) = (x2 * w, y2 * w, w * z2);
    let xz = x * z2;
    let m00 = 1.0 - (yy + zz);
    let (m10, m01) = (xy + wz, xy - wz);
    let m11 = 1.0 - (xx + zz);
    let (m21, m12) = (yz + wx, yz - wx);
    let m22 = 1.0 - (xx + yy);
    let (m20, m02) = (xz - wy, xz + wy);
    let [sx, sy, sz] = scale;
    [
        [m00 * sx, m10 * sx, m20 * sx],
        [m01 * sy, m11 * sy, m21 * sy],
        [m02 * sz, m12 * sz, m22 * sz],
        pos,
    ]
}

/// A box's eight corners through a matrix, folded to `[min, max]`.
fn pbox_through(b: [f32; 6], m: &[[f32; 3]; 4]) -> [f32; 6] {
    let [nx, ny, nz, xx, xy, xz] = b;
    let corners = [
        [nx, ny, nz],
        [xx, ny, nz],
        [xx, xy, nz],
        [nx, xy, nz],
        [nx, ny, xz],
        [xx, ny, xz],
        [xx, xy, xz],
        [nx, xy, xz],
    ];
    let mut out = [
        f32::INFINITY,
        f32::INFINITY,
        f32::INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
        f32::NEG_INFINITY,
    ];
    for [cx, cy, cz] in corners {
        for a in 0..3 {
            let p = m[3][a] + ((m[0][a] * cx + m[1][a] * cy) + m[2][a] * cz);
            if p < out[a] {
                out[a] = p;
            }
            if out[a + 3] < p {
                out[a + 3] = p;
            }
        }
    }
    out
}

fn pbox_vec3(v: Option<&Value>) -> [f32; 3] {
    ["x", "y", "z"].map(|k| raw_f32(v.and_then(|v| v.get(k))))
}

fn pbox_cone_dir(sh: &Value) -> ([f32; 3], [f32; 3]) {
    let a = raw_f32(sh.get("angle")) * f32::from_bits(0x3c8e_fa35);
    let s = f64::from(a).sin() as f32;
    ([-s, -s, 0.0], [s, s, 1.0])
}

/// The shape routine: the extent by type through the shape's own matrix, then the start directions times the travel; `None` for a type it has no case for.
fn pbox_shape(
    sh: &Value,
    travel: [f32; 6],
    (low, high): (f32, f32),
    mesh: Option<[[f32; 3]; 2]>,
) -> Option<[f32; 6]> {
    let ty = raw_int(sh, "/type");
    let r = raw_f32(sh.pointer("/radius/value"));
    let tenth = f32::from_bits(0x3dcc_cccd);
    let b = match ty {
        0 => [-r, -r, -r, r, r, r],
        2 => [-r, -r, 0.0, r, r, r],
        4 => [-r, -r, -0.0, r, r, 0.0],
        5 | 15 | 16 => [-0.5, -0.5, -0.5, 0.5, 0.5, 0.5],
        8 => {
            let a = raw_f32(sh.get("angle")) * f32::from_bits(0x3c8e_fa35);
            let (sn, cs) = (f64::from(a).sin() as f32, f64::from(a).cos() as f32);
            let length = raw_f32(sh.get("length"));
            let s0 = r + length * sn;
            [-s0, -s0, -0.0, s0, s0, length * cs]
        }
        10 => [-r, -r, -tenth, r, r, tenth],
        12 => [-r, -tenth, -tenth, r, tenth, tenth],
        17 => {
            let d = raw_f32(sh.get("donutRadius"));
            let s0 = r + d;
            [-s0, -s0, -d, s0, s0, d]
        }
        18 => [-0.5, -0.5, -0.0, 0.5, 0.5, 0.0],
        6 | 13 | 14 | 19 | 20 => {
            let [c, e] = mesh.unwrap_or([[0.0; 3]; 2]);
            [
                c[0] - e[0],
                c[1] - e[1],
                c[2] - e[2],
                c[0] + e[0],
                c[1] + e[1],
                c[2] + e[2],
            ]
        }
        1 | 3 | 7 | 9 | 11 => travel,
        _ => return None,
    };
    let q = pbox_turn(pbox_vec3(sh.get("m_Rotation")));
    let b = pbox_through(
        b,
        &pbox_trs(
            pbox_vec3(sh.get("m_Position")),
            q,
            pbox_vec3(sh.get("m_Scale")),
        ),
    );
    let (mut lo, mut hi) = (low, high);
    let one = ([-1.0f32; 3], [1.0f32; 3]);
    let empty = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    let (dmin, dmax) = if raw_f32(sh.get("randomDirectionAmount")) > 0.0 {
        match ty {
            4 => pbox_cone_dir(sh),
            7 => empty,
            _ => {
                if lo < 0.0 {
                    lo = -lo;
                }
                if hi < 0.0 {
                    hi = -hi;
                }
                one
            }
        }
    } else {
        match ty {
            0 | 6 | 10 | 13 | 14 | 17 => one,
            4 | 8 => pbox_cone_dir(sh),
            5 | 15 | 16 | 18 | 19 | 20 => ([0.0; 3], [0.0, 0.0, 1.0]),
            2 => ([-1.0, -1.0, 0.0], [1.0; 3]),
            12 => ([0.0; 3], [0.0, 1.0, 0.0]),
            _ => empty,
        }
    };
    let d = pbox_through(
        [dmin[0], dmin[1], dmin[2], dmax[0], dmax[1], dmax[2]],
        &pbox_trs([0.0; 3], q, [1.0; 3]),
    );
    let mut out = b;
    for a in 0..3 {
        let c = hi * d[a] + out[a];
        if c < out[a] {
            out[a] = c;
        }
        let c = hi * d[a + 3] + out[a + 3];
        if out[a + 3] < c {
            out[a + 3] = c;
        }
    }
    for a in 0..3 {
        let (p, q2) = (d[a] * lo, d[a + 3] * lo);
        let small = if q2 < p { q2 } else { p };
        let big = if p < q2 { q2 } else { p };
        if small < out[a] {
            out[a] = small;
        }
        if out[a + 3] < big {
            out[a + 3] = big;
        }
    }
    Some(out)
}

fn pbox_add(b: &mut [f32; 6], lo: [f32; 3], hi: [f32; 3]) {
    for a in 0..3 {
        let c = b[a] + lo[a];
        if c < b[a] {
            b[a] = c;
        }
        let c = b[a + 3] + hi[a];
        if b[a + 3] < c {
            b[a + 3] = c;
        }
    }
}

const VCURVE_INTEGRAL: [f32; 4] = [0.25, 1.0 / 3.0, 0.5, 1.0];
const VCURVE_SLOPE: [f32; 4] = [4.0, 3.0, 2.0, 1.0];

/// The roots of `a t^3 + b t^2 + c t + d` as the curve routines solve them: the cubic's real root in double precision, then the quadratic left over in single.
fn vcurve_solve(a: f64, b: f64, c: f64, d: f64) -> Vec<f32> {
    let third = 1.0f64 / 3.0;
    let two_pi = f64::from(std::f32::consts::TAU);
    if a.abs() < 1e-4 {
        let (s1, s0, s2) = (b as f32, c as f32, d as f32);
        if s1.abs() >= 1e-5 {
            let disc = s0 * s0 + (s1 * -4.0) * s2;
            if disc >= 0.0 {
                let sq = disc.sqrt();
                let h = 0.5 / s1;
                return vec![h * (sq - s0), h * (-sq - s0)];
            }
            return Vec::new();
        }
        if s0.abs() <= 1e-5 {
            return Vec::new();
        }
        return vec![-s2 / s0];
    }
    let bb = b / a;
    let cc = c / a;
    let dd = d / a;
    let d14 = bb * third;
    let d0 = dd * 0.5;
    let d2 = cc * third;
    let d4 = d14 * d14;
    let d1 = d14 * cc;
    let d5 = d14 * d4;
    let d1 = d1 * 0.5;
    let q = d2 - d4;
    let d1 = d5 - d1;
    let r = d0 + d1;
    let q3 = q * (q * q);
    let disc = q3 + r * r;
    let root = if disc > 0.0 {
        let sq = disc.sqrt();
        let t = sq - r;
        let s = if t > 0.0 {
            t.powf(third)
        } else {
            -(-t).powf(third)
        };
        s + (-d14 - q / s)
    } else {
        let s = (-q3).sqrt();
        let th = (-r / s).acos();
        let p = s.powf(third);
        let k = p - q / p;
        let r1 = k * (th * third).cos() - d14;
        let r2 = k * ((th + two_pi) * third).cos() - d14;
        let r3 = k * ((th + two_pi * 2.0) * third).cos() - d14;
        let m = if r2 < r3 { r3 } else { r2 };
        if r1 < m { m } else { r1 }
    };
    let r0 = root as f32;
    let mut out = vec![r0];
    let rd = f64::from(r0);
    let af = a as f32;
    let q2 = rd * a;
    let c2 = (((rd * b) + c) + q2 * rd) as f32;
    let b2 = (q2 + b) as f32;
    if af.abs() < 1e-5 {
        if b2.abs() <= 1e-5 {
            return out;
        }
        out.push(-c2 / b2);
        return out;
    }
    let disc = b2 * b2 + (af * -4.0) * c2;
    if disc < 0.0 {
        return out;
    }
    let sq = disc.sqrt();
    let h = 0.5 / af;
    out.push(h * (sq - b2));
    out.push(h * (-sq - b2));
    out
}

/// Whether the curve optimiser fits a velocity curve in two segments: at most three keys, from 0 to 1 within 1e-4, unweighted, no infinite slope into a changing last key.
fn vcurve_fits(keys: &[Value]) -> bool {
    let n = keys.len();
    if n > 3 {
        return false;
    }
    if n < 2 {
        return true;
    }
    let (a, b) = (&keys[n - 2], &keys[n - 1]);
    if (raw_f32(a.get("value")) - raw_f32(b.get("value"))).abs() > 1e-9 {
        let (o, i) = (raw_f32(a.get("outSlope")), raw_f32(b.get("inSlope")));
        if o.is_infinite() || i.is_infinite() {
            return false;
        }
    }
    if keys.iter().any(|k| raw_int(k, "/weightedMode") != 0) {
        return false;
    }
    let t0 = raw_f32(keys[0].get("time")).abs();
    if t0.is_nan() || t0 > 1e-4 {
        return false;
    }
    (raw_f32(keys[n - 1].get("time")) + -1.0).abs() <= 1e-4
}

type VcurveTwo = ([f32; 4], [f32; 4], f32);

fn vcurve_two(keys: &[Value], scale: f32) -> VcurveTwo {
    match keys {
        [] => ([0.0; 4], [0.0; 4], 1.0),
        [k] => {
            let v = raw_f32(k.get("value")) * scale;
            ([0.0, 0.0, 0.0, v], [0.0, 0.0, 0.0, v], 1.0)
        }
        [k0, k1, rest @ ..] => {
            let s0 = hermite_segment(k0, k1).2;
            let (s1, split) = match rest.first() {
                Some(k2) => (hermite_segment(k1, k2).2, raw_f32(k1.get("time"))),
                None => (s0, 1.0),
            };
            (s0.map(|v| v * scale), s1.map(|v| v * scale), split)
        }
    }
}

/// The range of a two-segment curve's integral over `[0, 1]` from 0: every turning point inside a segment and each segment's end.
fn vcurve_two_range((s0, s1, split): VcurveTwo) -> (f32, f32) {
    let s0: [f32; 4] = std::array::from_fn(|k| s0[k] * VCURVE_INTEGRAL[k]);
    let s1: [f32; 4] = std::array::from_fn(|k| s1[k] * VCURVE_INTEGRAL[k]);
    let val = |t: f32| -> f32 {
        let u = pbox_fmin(t, split);
        let w = pbox_fmax(t - split, 0.0);
        let mut v0 = u * s0[0];
        v0 += s0[1];
        v0 *= u;
        v0 += s0[2];
        v0 *= u;
        v0 += s0[3];
        v0 *= u;
        let mut v1 = w * s1[0];
        v1 += s1[1];
        v1 *= w;
        v1 += s1[2];
        v1 *= w;
        v1 += s1[3];
        v1 *= w;
        v0 + v1
    };
    let (mut lo, mut hi) = (0.0f32, 0.0f32);
    let (starts, ends) = ([0.0, split], [split, 1.0f32]);
    for (i, sg) in [s0, s1].iter().enumerate() {
        let d: [f32; 4] = std::array::from_fn(|k| sg[k] * VCURVE_SLOPE[k]);
        let roots = vcurve_solve(
            f64::from(d[0]),
            f64::from(d[1]),
            f64::from(d[2]),
            f64::from(d[3]),
        );
        for r in roots {
            let t = r + starts[i];
            if t.is_nan() || t < starts[i] || t >= ends[i] {
                continue;
            }
            let v = val(t);
            hi = pbox_fmax(hi, v);
            lo = pbox_fmin(lo, v);
        }
        let v = val(ends[i]);
        hi = pbox_fmax(hi, v);
        lo = pbox_fmin(lo, v);
    }
    (lo, hi)
}

type VcurveMany = (Vec<[f32; 4]>, Vec<f32>);

/// The general form: a segment between each pair of keys, a constant one before a first key past 0 and after a last key short of 1, the last ending at 1.01; `None` past the routine's eight segments.
fn vcurve_many(keys: &[Value], scale: f32) -> Option<VcurveMany> {
    let end = 1.01f32;
    let (first, last) = match keys {
        [] => return Some((vec![[0.0, 0.0, 0.0, scale]], vec![end])),
        [k] => {
            let v = raw_f32(k.get("value")) * scale;
            return Some((vec![[0.0, 0.0, 0.0, v]], vec![end]));
        }
        [first, .., last] => (first, last),
    };
    let mut segs = Vec::new();
    let mut ends = Vec::new();
    let t0 = raw_f32(first.get("time"));
    if t0 != 0.0 {
        segs.push([0.0, 0.0, 0.0, raw_f32(first.get("value"))]);
        ends.push(t0);
    }
    for pair in keys.windows(2) {
        segs.push(hermite_segment(&pair[0], &pair[1]).2);
        ends.push(raw_f32(pair[1].get("time")));
    }
    if raw_f32(last.get("time")) != 1.0 {
        segs.push([0.0, 0.0, 0.0, raw_f32(last.get("value"))]);
        ends.push(0.0);
    }
    if segs.len() > 8 {
        return None;
    }
    if let Some(e) = ends.last_mut() {
        *e = end;
    }
    Some((
        segs.into_iter().map(|s| s.map(|v| scale * v)).collect(),
        ends,
    ))
}

fn vcurve_many_range((segs, ends): VcurveMany) -> (f32, f32) {
    let n = segs.len().min(ends.len());
    let mut offs = vec![0.0f32; n + 1];
    let (mut acc, mut prev) = (0.0f32, 0.0f32);
    for i in 0..n.saturating_sub(1) {
        let q: [f32; 4] = std::array::from_fn(|k| segs[i][k] * VCURVE_INTEGRAL[k]);
        let dt = ends[i] - prev;
        let mut s3 = dt * q[0];
        s3 += q[1];
        s3 *= dt;
        s3 += q[2];
        s3 *= dt;
        s3 += q[3];
        acc += dt * s3;
        offs[i + 1] = acc;
        prev = ends[i];
    }
    let segs: Vec<[f32; 4]> = segs
        .iter()
        .map(|s| std::array::from_fn(|k| s[k] * VCURVE_INTEGRAL[k]))
        .collect();
    let val = |t: f32| -> f32 {
        let mut k = 0;
        while k < n && t > ends[k] {
            k += 1;
        }
        if k >= n {
            return 1.0;
        }
        let st = if k > 0 { ends[k - 1] } else { 0.0 };
        let x = t - st;
        let [a, b, c, d] = segs[k];
        let mut v = x * a;
        v += b;
        v *= x;
        v += c;
        v *= x;
        v += d;
        v *= x;
        offs[k] + v
    };
    let (mut lo, mut hi) = (0.0f32, 0.0f32);
    let mut start = 0.0f32;
    for i in 0..n {
        let d: [f32; 4] = std::array::from_fn(|k| segs[i][k] * VCURVE_SLOPE[k]);
        let roots = vcurve_solve(
            f64::from(d[0]),
            f64::from(d[1]),
            f64::from(d[2]),
            f64::from(d[3]),
        );
        for r in roots {
            let t = start + r;
            if t.is_nan() || t < start || t >= ends[i] {
                continue;
            }
            let v = val(t);
            hi = pbox_fmax(hi, v);
            lo = pbox_fmin(lo, v);
        }
        start = ends[i];
        let v = val(start);
        hi = pbox_fmax(hi, v);
        lo = pbox_fmin(lo, v);
    }
    (lo, hi)
}

fn vcurve_keys<'a>(mm: &'a Value, side: &str) -> &'a [Value] {
    mm.get(side)
        .and_then(|c| c.get("m_Curve"))
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice)
}

/// The range of a velocity curve's integral over the normalised lifetime, from 0, on the optimiser's two-segment path or the general one; `None` when the general path would overflow its eight segments.
fn vcurve_range(mm: &Value) -> Option<(f32, f32)> {
    let state = raw_int(mm, "/minMaxState");
    let sc = raw_f32(mm.get("scalar"));
    let a = vcurve_keys(mm, "maxCurve");
    let b = if state == 2 {
        vcurve_keys(mm, "minCurve")
    } else {
        a
    };
    let (ra, rb) = if vcurve_fits(a) && (state != 2 || vcurve_fits(b)) {
        (
            vcurve_two_range(vcurve_two(a, sc)),
            vcurve_two_range(vcurve_two(b, sc)),
        )
    } else {
        (
            vcurve_many_range(vcurve_many(a, sc)?),
            vcurve_many_range(vcurve_many(b, sc)?),
        )
    };
    let lo = if rb.0 > ra.0 { ra.0 } else { rb.0 };
    let hi = if ra.1 > rb.1 { ra.1 } else { rb.1 };
    Some((lo, hi))
}

const FCURVE_DOUBLE: [f32; 4] = [0.05, 1.0 / 12.0, 1.0 / 6.0, 0.5];
const FCURVE_FIRST: [f32; 4] = [0.05, 0.1, 0.15, 0.2];

fn fcurve_lo(a: f32, b: f32) -> f32 {
    if a < b {
        a
    } else if b < a || !a.is_sign_negative() {
        b
    } else {
        a
    }
}

fn fcurve_hi(a: f32, b: f32) -> f32 {
    if a > b {
        a
    } else if b > a || a.is_sign_negative() {
        b
    } else {
        a
    }
}

/// A segment's double integral from its start: `x (x (s3 + x (s2 + x (s1 + x s0))))` on coefficients already divided down.
fn fcurve_poly(s: &[f32; 4], x: f32) -> f32 {
    let mut v = x * s[0];
    v += s[1];
    v *= x;
    v += s[2];
    v *= x;
    v += s[3];
    v *= x;
    x * v
}

/// The range from 0 over twenty fixed times, 0.05 to 0.2 in four lanes and then 0.2 more a group in single precision.
fn fcurve_samples(mut val: impl FnMut(f32) -> f32) -> (f32, f32) {
    let mut t = FCURVE_FIRST;
    let (mut lo, mut hi) = (0.0f32, 0.0f32);
    for _ in 0..5 {
        let v = t.map(&mut val);
        let a = fcurve_lo(fcurve_lo(v[0], v[1]), fcurve_lo(v[2], v[3]));
        let b = fcurve_hi(fcurve_hi(v[0], v[1]), fcurve_hi(v[2], v[3]));
        lo = fcurve_lo(lo, a);
        hi = fcurve_hi(hi, b);
        t = t.map(|x| x + 0.2f32);
    }
    (lo, hi)
}

fn fcurve_two_range((s0, s1, split): VcurveTwo) -> (f32, f32) {
    let q: [f32; 4] = std::array::from_fn(|k| s0[k] * VCURVE_INTEGRAL[k]);
    let mut v = split * q[0];
    v += q[1];
    v *= split;
    v += q[2];
    v *= split;
    v += q[3];
    let at_split = split * v;
    let a: [f32; 4] = std::array::from_fn(|k| s0[k] * FCURVE_DOUBLE[k]);
    let b: [f32; 4] = std::array::from_fn(|k| s1[k] * FCURVE_DOUBLE[k]);
    fcurve_samples(|t| {
        let u = pbox_fmin(t, split);
        let w = pbox_fmax(t - split, 0.0);
        w * at_split + (fcurve_poly(&a, u) + fcurve_poly(&b, w))
    })
}

fn fcurve_many_range((segs, ends): VcurveMany) -> (f32, f32) {
    let n = segs.len().min(ends.len());
    let mut vel = vec![0.0f32; n.max(1)];
    let (mut acc, mut prev) = (0.0f32, 0.0f32);
    for i in 0..n.saturating_sub(1) {
        let q: [f32; 4] = std::array::from_fn(|k| segs[i][k] * VCURVE_INTEGRAL[k]);
        let dt = ends[i] - prev;
        let mut s = dt * q[0];
        s += q[1];
        s *= dt;
        s += q[2];
        s *= dt;
        s += q[3];
        s *= dt;
        acc += s;
        vel[i + 1] = acc;
        prev = ends[i];
    }
    let sg: Vec<[f32; 4]> = segs
        .iter()
        .take(n)
        .map(|s| std::array::from_fn(|k| s[k] * FCURVE_DOUBLE[k]))
        .collect();
    let mut pos_at = vec![0.0f32; n.max(1)];
    let (mut pos, mut prev) = (0.0f32, 0.0f32);
    for (i, (seg, &end)) in sg.iter().zip(&ends).enumerate() {
        pos_at[i] = pos;
        let dt = pbox_fmax(end - prev, 0.0);
        pos += vel[i] * dt + fcurve_poly(seg, dt);
        prev = end;
    }
    fcurve_samples(|t| {
        let mut k = 0;
        while k < n
            && matches!(
                ends[k].partial_cmp(&t),
                None | Some(std::cmp::Ordering::Less)
            )
        {
            k += 1;
        }
        if k >= n {
            return 1.0;
        }
        let x = t - if k > 0 { ends[k - 1] } else { 0.0 };
        (pos_at[k] + x * vel[k]) + fcurve_poly(&sg[k], x)
    })
}

/// The range of a force curve's double integral over the normalised lifetime, from 0, as the force block samples it (no turning points solved): the optimiser's two-segment path or the general one, the two curves of a random pair folded. `None` for a curve with more than seven keys or a weighted key, which the sampled law was not run on, and where the general path would overflow its eight segments.
#[must_use]
pub fn force_curve_range(mm: &Value) -> Option<(f32, f32)> {
    let state = raw_int(mm, "/minMaxState");
    let sc = raw_f32(mm.get("scalar"));
    let a = vcurve_keys(mm, "maxCurve");
    let b = if state == 2 {
        vcurve_keys(mm, "minCurve")
    } else {
        a
    };
    let covered =
        |keys: &[Value]| keys.len() <= 7 && keys.iter().all(|k| raw_int(k, "/weightedMode") == 0);
    if !(covered(a) && covered(b)) {
        return None;
    }
    let (ra, rb) = if vcurve_fits(a) && (state != 2 || vcurve_fits(b)) {
        (
            fcurve_two_range(vcurve_two(a, sc)),
            fcurve_two_range(vcurve_two(b, sc)),
        )
    } else {
        (
            fcurve_many_range(vcurve_many(a, sc)?),
            fcurve_many_range(vcurve_many(b, sc)?),
        )
    };
    let lo = if ra.0 > rb.0 { rb.0 } else { ra.0 };
    let hi = if rb.1 > ra.1 { rb.1 } else { ra.1 };
    Some((lo, hi))
}

/// The size tail: the largest drawn size (times the mesh dimensions for mesh particles) grows every side by its pivot share, then by 0.71 of itself; `None` with lights or sprite-mode sheet frames.
fn pbox_tail(
    ps: &Value,
    renderer: &Value,
    mesh: Option<[[f32; 3]; 2]>,
    mut b: [f32; 6],
) -> Option<[f32; 6]> {
    let ini = ps.get("InitialModule").unwrap_or(&Value::Null);
    let size3d = raw_int(ini, "/size3D") != 0;
    let mut dims = [1.0f32; 3];
    if let Some([lo, hi]) = mesh {
        for a in 0..3 {
            let (am, ax) = (lo[a].abs(), hi[a].abs());
            dims[a] = (if am < ax { ax } else { am }) * 2.0;
        }
        if !size3d {
            let i = if dims[1] < dims[2] { 2 } else { 1 };
            if dims[0] < dims[i] {
                dims[0] = dims[i];
            }
        }
    }
    let axes: &[(&str, &str)] = if size3d {
        &[
            ("startSize", "curve"),
            ("startSizeY", "y"),
            ("startSizeZ", "z"),
        ]
    } else {
        &[("startSize", "curve")]
    };
    let mesh_mode = raw_int(renderer, "/m_RenderMode") == 4;
    let (sol, sbs) = (
        cull_module_on(ps, "SizeModule"),
        cull_module_on(ps, "SizeBySpeedModule"),
    );
    let mut most = 0.0f32;
    for (a, (start, curve)) in axes.iter().enumerate() {
        let mut size = pbox_range(ini.get(*start)).1;
        if sol {
            size *= pbox_range(ps.pointer(&format!("/SizeModule/{curve}"))).1;
        }
        if sbs {
            size *= pbox_range(ps.pointer(&format!("/SizeBySpeedModule/{curve}"))).1;
        }
        if mesh_mode {
            size *= dims[a];
        }
        if most < size {
            most = size;
        }
    }
    let pv = ["x", "y", "z"].map(|k| raw_f32(renderer.pointer(&format!("/m_Pivot/{k}"))).abs());
    let g1 = most * pbox_max(pbox_max(pv[0], pv[1]), pv[2]);
    for a in 0..3 {
        b[a] -= g1;
        b[a + 3] += g1;
    }
    if cull_module_on(ps, "LightsModule") {
        return None;
    }
    let g = most * f32::from_bits(0x3f35_c28f);
    if cull_module_on(ps, "UVModule") && raw_int(ps, "/UVModule/mode") == 1 {
        return None;
    }
    for a in 0..3 {
        b[a] -= g;
        b[a + 3] += g;
    }
    Some(b)
}

/// The box Unity's bounds routine gives a procedural system in its local units, `[min x, y, z, max x, y, z]`, in single precision and the routine's order: travel at the fastest start speed over the longest lifetime, the shape and its start directions, gravity turned into local space, the velocity and force ranges, the stretched growth and the size tail. `None` for settings outside what the routine was run on (a force curve `force_curve_range` refuses, world-space velocity or force, a velocity curve past eight segments, a gravity curve, a shape type with no case, lights, sprite-mode sheet frames).
#[must_use]
pub fn procedural_cull_box(
    ps: &Value,
    renderer: &Value,
    meshes: &CullMeshes,
    to_local: &[f32; 12],
) -> Option<[f32; 6]> {
    let ini = ps.get("InitialModule").unwrap_or(&Value::Null);
    let t = pbox_range(ini.get("startLifetime")).1;
    let (s0, s1) = pbox_range(ini.get("startSpeed"));
    let (tlo, thi) = (s0 * t, s1 * t);
    let low = if tlo < 0.0 { tlo } else { 0.0 };
    let zmin = if thi < low { thi } else { low };
    let s4 = if tlo > 0.0 { tlo } else { 0.0 };
    let zmax = if s4 < thi { thi } else { s4 };
    let mut b = [0.0, 0.0, zmin, 0.0, 0.0, zmax];
    if cull_module_on(ps, "ShapeModule") {
        b = pbox_shape(&ps["ShapeModule"], b, (tlo, thi), meshes.shape)?;
    }
    if raw_int(ini, "/gravityModifier/minMaxState") != 0 {
        return None;
    }
    let modifier = raw_f32(ini.pointer("/gravityModifier/scalar"));
    let g = if modifier == 0.0 {
        [0.0f32; 3]
    } else {
        [0.0, -9.81, 0.0]
    };
    let v0 = g.map(|x| ((t * x) * t) * 0.5);
    let (v5x, v5y) = (v0[0] * modifier, v0[1] * modifier);
    let s1g = modifier * v0[2];
    let col = |j: usize, a: usize| to_local[4 * j + a];
    let mut d = [0.0f32; 3];
    for (a, slot) in d.iter_mut().enumerate().take(2) {
        *slot = (col(0, a) * v5x + col(1, a) * v5y) + col(2, a) * s1g;
    }
    d[2] = (col(0, 2) * v5x + col(1, 2) * v5y) + s1g * col(2, 2);
    for a in 0..3 {
        let up = if 0.0 > d[a] { 0.0 } else { d[a] };
        let dn = if d[a] > 0.0 { 0.0 } else { d[a] };
        b[a + 3] += up;
        b[a] += dn;
    }
    if cull_module_on(ps, "VelocityModule") {
        let ve = &ps["VelocityModule"];
        if raw_int(ve, "/inWorldSpace") != 0 {
            return None;
        }
        let (mut lo, mut hi) = ([0.0f32; 3], [0.0f32; 3]);
        for (a, k) in ["x", "y", "z"].iter().enumerate() {
            let mm = ve.get(*k);
            let (l, h) = match mm {
                Some(m) if matches!(raw_int(m, "/minMaxState"), 1 | 2) => vcurve_range(m)?,
                _ => pbox_range(mm),
            };
            lo[a] = l;
            hi[a] = h;
        }
        pbox_add(
            &mut b,
            [t * lo[0], t * lo[1], lo[2] * t],
            [hi[0] * t, hi[1] * t, hi[2] * t],
        );
    }
    if cull_module_on(ps, "ForceModule") {
        let fo = &ps["ForceModule"];
        if raw_int(fo, "/inWorldSpace") != 0 {
            return None;
        }
        let (mut lo, mut hi) = ([0.0f32; 3], [0.0f32; 3]);
        for (a, k) in ["x", "y", "z"].iter().enumerate() {
            let mm = fo.get(*k);
            (lo[a], hi[a]) = match mm {
                Some(m) if matches!(raw_int(m, "/minMaxState"), 1 | 2) => force_curve_range(m)?,
                _ => pbox_force(mm)?,
            };
        }
        pbox_add(&mut b, lo.map(|v| (v * t) * t), hi.map(|v| (v * t) * t));
    }
    if raw_int(renderer, "/m_RenderMode") == 1 {
        let size = if raw_int(ini, "/size3D") != 0 {
            ini.get("startSizeY")
        } else {
            ini.get("startSize")
        };
        let sz = pbox_range(size).1;
        let mut vs = raw_f32(renderer.get("m_VelocityScale")).abs();
        if s1 > f32::from_bits(0x3586_37bd) {
            let ls = raw_f32(renderer.get("m_LengthScale")).abs();
            vs += (ls * sz) / s1;
        }
        let g = s1 * vs;
        b[4] += g;
        b[5] += g;
        for v in b.iter_mut().take(3) {
            *v -= g;
        }
        b[3] += g;
    }
    pbox_tail(ps, renderer, meshes.renderer, b)
}

fn cull_mesh_aabb(
    objects: &HashMap<i64, (i32, Value)>,
    mesh_ref: Option<&Value>,
) -> Result<Option<[[f32; 3]; 2]>, ()> {
    use super::avg_mesh::MeshSource;
    match super::avg_mesh::mesh_source(mesh_ref) {
        MeshSource::Null => Ok(None),
        MeshSource::BuiltinQuad => Ok(Some([[0.0; 3], [0.5, 0.5, f32::from_bits(0x240d_3131)]])),
        MeshSource::BuiltinPlane => Ok(Some([[0.0; 3], [5.0, f32::from_bits(0x2500_0000), 5.0]])),
        MeshSource::OtherBuiltin(_) => Err(()),
        MeshSource::Bundle(pid) => {
            let b = objects
                .get(&pid)
                .filter(|(cid, _)| *cid == 43)
                .and_then(|(_, m)| super::avg_mesh::local_aabb(m))
                .ok_or(())?;
            Ok(Some([
                [b[0] as f32, b[1] as f32, b[2] as f32],
                [b[3] as f32, b[4] as f32, b[5] as f32],
            ]))
        }
    }
}

/// A system's frame for its procedural cull box: the meshes (a mesh renderer's four slots folded centre -+ extent in single precision, the empty marker when it lists none; no other render mode reads them; a mesh shape's stored box), the inverse of its local-to-world turned to world-to-local columns, its local frame in px per unit as the spawn takes it, and its origin.
#[must_use]
pub fn cull_frame(
    objects: &HashMap<i64, (i32, Value)>,
    go: i64,
    ps: &Value,
    renderer: &Value,
    world: &super::mesh::Mat4,
    own: [f64; 3],
    inv_scale: f64,
) -> CullFrame {
    let mut reach = true;
    let mut fold: Option<[[f32; 3]; 2]> = None;
    let mesh_mode = raw_int(renderer, "/m_RenderMode") == 4;
    for slot in ["m_Mesh", "m_Mesh1", "m_Mesh2", "m_Mesh3"]
        .into_iter()
        .filter(|_| mesh_mode)
    {
        match cull_mesh_aabb(objects, renderer.get(slot)) {
            Ok(Some([c, e])) => {
                let [mut lo, mut hi] = fold.unwrap_or([[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]]);
                for a in 0..3 {
                    let (n, x) = (c[a] - e[a], c[a] + e[a]);
                    if n < lo[a] {
                        lo[a] = n;
                    }
                    if hi[a] < x {
                        hi[a] = x;
                    }
                }
                fold = Some([lo, hi]);
            }
            Ok(None) => {}
            Err(()) => reach = false,
        }
    }
    if fold.is_none() && mesh_mode {
        fold = Some([[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]]);
    }
    let shape = if cull_module_on(ps, "ShapeModule") && raw_int(ps, "/ShapeModule/type") == 6 {
        cull_mesh_aabb(objects, ps.pointer("/ShapeModule/m_Mesh")).unwrap_or_else(|()| {
            reach = false;
            None
        })
    } else {
        None
    };
    let m = world.0;
    let local_mode = raw_int(ps, "/scalingMode") == 1;
    let turn = world_turn(objects, &go_to_transform(objects), go);
    let px = 1.0 / SKELETON_SCALE;
    let axes: [[f64; 3]; 3] = std::array::from_fn(|j| {
        if local_mode {
            std::array::from_fn(|i| turn[i][j] * own[j] * px)
        } else {
            [f64::from(m[0][j]), f64::from(m[1][j]), f64::from(m[2][j])]
        }
    });
    let w: [[f64; 3]; 3] =
        std::array::from_fn(|i| std::array::from_fn(|j| axes[j][i] * SKELETON_SCALE));
    let det = w[0][0] * (w[1][1] * w[2][2] - w[1][2] * w[2][1])
        - w[0][1] * (w[1][0] * w[2][2] - w[1][2] * w[2][0])
        + w[0][2] * (w[1][0] * w[2][1] - w[1][1] * w[2][0]);
    let scale = if local_mode {
        own
    } else {
        let lossy = lossy_turn(objects, &go_to_transform(objects), go).0;
        std::array::from_fn(|j| (0..3).map(|i| lossy[i][j] * w[i][j]).sum::<f64>())
    };
    let mut to_local = [0.0f32; 12];
    if det != 0.0 && det.is_finite() {
        let cof = |r: usize, c: usize| {
            let (r1, r2) = ((r + 1) % 3, (r + 2) % 3);
            let (c1, c2) = ((c + 1) % 3, (c + 2) % 3);
            w[r1][c1] * w[r2][c2] - w[r1][c2] * w[r2][c1]
        };
        for j in 0..3 {
            for i in 0..3 {
                to_local[4 * j + i] = (cof(j, i) / det) as f32;
            }
        }
    }
    CullFrame {
        meshes: CullMeshes {
            renderer: fold,
            shape,
        },
        to_local,
        lin: std::array::from_fn(|k| axes[k % 3][k / 3]),
        at: world.point([0.0; 3]).map(|v| f64::from(v) * inv_scale),
        scale,
        reach,
    }
}

/// Whether the procedural flag's curve tests pass on curves they were run on: every Rotation, Velocity and Force over Lifetime curve of one to eight keys, no orbital or radial velocity, force not drawn anew each frame.
fn procedural_settled(ps: &Value) -> bool {
    let fields: [(&str, &[&str]); 3] = [
        ("RotationModule", &["x", "y", "curve"]),
        (
            "VelocityModule",
            &[
                "x",
                "y",
                "z",
                "orbitalX",
                "orbitalY",
                "orbitalZ",
                "orbitalOffsetX",
                "orbitalOffsetY",
                "orbitalOffsetZ",
                "radial",
                "speedModifier",
            ],
        ),
        ("ForceModule", &["x", "y", "z"]),
    ];
    for (module, keys) in fields {
        for k in keys {
            let Some(mm) = ps.get(module).and_then(|m| m.get(*k)) else {
                continue;
            };
            let state = raw_int(mm, "/minMaxState");
            let sides: &[&str] = match state {
                1 => &["maxCurve"],
                2 => &["maxCurve", "minCurve"],
                _ => &[],
            };
            if sides
                .iter()
                .any(|s| !(1..=8).contains(&vcurve_keys(mm, s).len()))
            {
                return false;
            }
        }
    }
    let orbits = ["orbitalX", "orbitalY", "orbitalZ", "radial"]
        .iter()
        .any(|k| {
            ps.pointer(&format!("/VelocityModule/{k}"))
                .is_some_and(|mm| {
                    raw_int(mm, "/minMaxState") != 0 || raw_f32(mm.get("scalar")) != 0.0
                })
        });
    !orbits && raw_int(ps, "/ForceModule/randomizePerFrame") == 0
}

/// A system the procedural flag's early gates pass, under a written Pause, PauseAndCatchup or looping Automatic culling mode, is culled by its static procedural box: ported with the box, its frame and its render alignment when the flag's curve tests are settled, the box forms and its meshes are in reach; held otherwise. Every other system is left to `story_culling`.
#[must_use]
pub fn procedural_culling(
    ps: &Value,
    renderer: &Value,
    frame: impl FnOnce() -> CullFrame,
) -> StoryCulling {
    let Some(mode) = ps.get("cullingMode").and_then(Value::as_i64) else {
        return StoryCulling::Never;
    };
    let looping = raw_int(ps, "/looping") != 0;
    if culls_by_particles(ps) || !(matches!(mode, 1 | 2) || (mode == 0 && looping)) {
        return StoryCulling::Never;
    }
    let shape_cached = cull_module_on(ps, "ShapeModule")
        && matches!(raw_int(ps, "/ShapeModule/type"), 13 | 14 | 19 | 20);
    if !procedural_settled(ps) || shape_cached {
        return StoryCulling::Held;
    }
    let frame = frame();
    if !frame.reach {
        return StoryCulling::Held;
    }
    match procedural_cull_box(ps, renderer, &frame.meshes, &frame.to_local) {
        Some(b) => StoryCulling::Port(json!({
            "pause": mode != 1,
            "life": f64::from(raw_f32(ps.pointer("/InitialModule/startLifetime/scalar"))),
            "box": b.map(f64::from),
            "frame": frame.lin,
            "at": frame.at,
            "scale": frame.scale,
            "align": matches!(raw_int(renderer, "/m_RenderAlignment"), 0 | 1 | 3),
        })),
        None => StoryCulling::Held,
    }
}

/// A canvas system's renderer is off under its UIParticle, so the scene never culls it: no culling block and no culling hold.
pub fn drop_stage_culling(sys: &mut Value) {
    if let Some(o) = sys.as_object_mut() {
        o.remove("culling");
    }
    if let Some(list) = sys["storyNeeds"].as_array_mut() {
        list.retain(|n| n.as_str() != Some(CULLING_NEED) && n.as_str() != Some(CULL_BOUNDS_NEED));
    }
}
