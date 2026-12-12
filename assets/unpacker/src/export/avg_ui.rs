//! UGUI prefabs the story reader draws on a canvas: `AVG/AnimatedKV/{name}` displayables.
//! One `<stem>[ui].json` per prefab: the RectTransform tree, its graphics with their materials,
//! the legacy clips as Hermite keys, and every element the reader cannot draw exactly, named.

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde_json::{Value, json};

use super::spine::get_path_id;

type Objects = HashMap<i64, (i32, Value)>;

/// GameObject, Transform, Material, Texture2D, Shader, TextAsset, AnimationClip, Animation, MonoBehaviour,
/// Sprite, Canvas, RectTransform, CanvasGroup, ParticleSystem, ParticleSystemRenderer.
pub const CLASS_IDS: &[i32] = &[
    1, 4, 21, 28, 48, 49, 74, 111, 114, 198, 199, 213, 223, 224, 225,
];

pub const UI_ROOT: &str = "spine/avg/animatedkv";

/// The `SceneCanvas` `CanvasScaler` of the 2.8.01 AVG scene: ScaleWithScreenSize, 1280x720, match width.
pub const REFERENCE: [f64; 2] = [1280.0, 720.0];

/// One pass's colour blend, `[src, dst]` in Unity's `BlendMode` numbering.
pub type Blend = [i64; 2];

/// Built-in `UI/Default` as this client compiles it: `Blend One OneMinusSrcAlpha`, its fragment premultiplying. The shader ships outside the staged shader bundles.
pub const DEFAULT_UI_BLEND: Blend = [1, 10];

/// Shaders whose fragment the reader ports.
pub const PORTED: &[&str] = &[
    "UI/Default",
    "Torappu/UI/UI-Fx-Common",
    "Torappu/UI/AlphaBlend",
    "Torappu/UI/Disturb/DisturbDissolve-CustomDirection",
];

#[derive(Debug, Clone, PartialEq)]
pub enum BlendFactor {
    Fixed(i64),
    Prop(String),
}

type StateMap = HashMap<String, [BlendFactor; 2]>;
static UI_SHADER_STATES: OnceLock<StateMap> = OnceLock::new();

pub fn set_ui_shader_states(map: StateMap) {
    let _ = UI_SHADER_STATES.set(map);
}

fn factor(v: Option<&Value>) -> Option<BlendFactor> {
    let v = v?;
    let name = v.get("name").and_then(Value::as_str).unwrap_or("");
    if !name.is_empty() && name != "<noninit>" {
        return Some(BlendFactor::Prop(name.to_string()));
    }
    v.get("val")
        .and_then(Value::as_f64)
        .map(|x| BlendFactor::Fixed(x as i64))
}

fn each_shader_form(files: &[PathBuf], mut visit: impl FnMut(&str, &Value)) {
    for path in files.iter().filter(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|n| n.to_ascii_lowercase().contains("shaders"))
    }) {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
            continue;
        };
        for entry in &bundle.files {
            let Ok(sf) = crate::unity::serialized_file::SerializedFile::parse(entry.data.clone())
            else {
                continue;
            };
            for obj in sf.objects.iter().filter(|o| o.class_id == 48) {
                let Ok(v) = crate::unity::object_reader::read_object(&sf, obj) else {
                    continue;
                };
                let Some(form) = v.get("m_ParsedForm") else {
                    continue;
                };
                if let Some(name) = form.get("m_Name").and_then(Value::as_str) {
                    visit(name, form);
                }
            }
        }
    }
}

/// First-pass colour blend of every shader in the shader bundles among `files`.
#[must_use]
pub fn build_ui_shader_states(files: &[PathBuf]) -> StateMap {
    let mut out = StateMap::new();
    each_shader_form(files, |name, form| {
        let Some(rt) = form.pointer("/m_SubShaders/0/m_Passes/0/m_State/rtBlend0") else {
            return;
        };
        if let (Some(s), Some(d)) = (factor(rt.get("srcBlend")), factor(rt.get("destBlend"))) {
            out.insert(name.to_string(), [s, d]);
        }
    });
    out
}

static UI_CLIP_SHADERS: OnceLock<HashSet<String>> = OnceLock::new();

pub fn set_ui_clip_shaders(set: HashSet<String>) {
    let _ = UI_CLIP_SHADERS.set(set);
}

/// Shaders with a `UNITY_UI_CLIP_RECT` variant, the keyword the canvas turns on under a RectMask2D.
#[must_use]
pub fn build_ui_clip_shaders(files: &[PathBuf]) -> HashSet<String> {
    let mut out = HashSet::new();
    each_shader_form(files, |name, form| {
        let mut names = form
            .get("m_KeywordNames")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str);
        if names.any(|k| k == "UNITY_UI_CLIP_RECT") {
            out.insert(name.to_string());
        }
    });
    out
}

/// A material's blend: fixed factors as they are, property factors from its floats.
#[must_use]
pub fn material_blend(states: &StateMap, shader: &str, mat: &Value) -> Option<Blend> {
    let [s, d] = states.get(shader)?;
    let pick = |f: &BlendFactor| match f {
        BlendFactor::Fixed(x) => Some(*x),
        BlendFactor::Prop(p) => mat
            .pointer(&format!("/m_SavedProperties/m_Floats/{p}"))
            .and_then(Value::as_f64)
            .filter(|x| x.fract() == 0.0)
            .map(|x| x as i64),
    };
    Some([pick(s)?, pick(d)?])
}

/// A graphic material's blend: [`material_blend`], or `UI/Default`'s own pass when the staged states do not carry it.
#[must_use]
pub fn graphic_blend(states: &StateMap, shader: &str, mat: &Value) -> Option<Blend> {
    material_blend(states, shader, mat).or_else(|| {
        (shader == "UI/Default" && !states.contains_key(shader)).then_some(DEFAULT_UI_BLEND)
    })
}

#[must_use]
pub fn ui_material_blend(mat: &Value) -> Option<Blend> {
    let shader = mat.get("_shaderName").and_then(Value::as_str)?;
    material_blend(UI_SHADER_STATES.get_or_init(StateMap::new), shader, mat)
}

fn num(v: Option<&Value>, k: &str, d: f64) -> f64 {
    v.and_then(|v| v.get(k))
        .and_then(Value::as_f64)
        .unwrap_or(d)
}

fn v2(v: Option<&Value>, d: f64) -> [f64; 2] {
    [num(v, "x", d), num(v, "y", d)]
}

fn flag(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        n => n.as_i64().map(|n| n != 0),
    }
}

fn go_of(v: &Value) -> i64 {
    v.get("m_GameObject").and_then(get_path_id).unwrap_or(0)
}

/// Which UGUI behaviour a MonoBehaviour is, read from the fields it serializes.
#[must_use]
pub fn behaviour_kind(v: &Value) -> &'static str {
    if v.get("m_Sprite").is_some() && v.get("m_Type").is_some() {
        "Image"
    } else if v.get("m_Texture").is_some() && v.get("m_UVRect").is_some() {
        "RawImage"
    } else if v.get("_particles").is_some() {
        "UIParticle"
    } else if v.get("m_Padding").is_some() && v.get("m_Softness").is_some() {
        "RectMask2D"
    } else if v.get("m_ShowMaskGraphic").is_some() {
        "Mask"
    } else if v.get("m_FontData").is_some() {
        "Text"
    } else if v.get("skeletonDataAsset").is_some() {
        "SkeletonGraphic"
    } else if v.get("_entries").is_some() {
        "AVGAnimatedKV"
    } else if v.get("m_text").is_some() && v.get("m_fontAsset").is_some() {
        "TMP"
    } else {
        "other"
    }
}

/// Behaviours that change nothing a frame shows.
fn inert(kind: &str) -> bool {
    matches!(kind, "AVGAnimatedKV" | "other")
}

struct Pool<'a> {
    objects: &'a Objects,
    resources: &'a HashMap<String, Vec<u8>>,
    dir: PathBuf,
    rel: String,
    index: HashMap<(i64, i64), usize>,
    names: Vec<String>,
    sizes: Vec<[u32; 2]>,
    wraps: Vec<[i64; 2]>,
}

impl Pool<'_> {
    fn get(&mut self, pid: i64, alpha: i64) -> Option<usize> {
        if let Some(&i) = self.index.get(&(pid, alpha)) {
            return Some(i);
        }
        let objects = self.objects;
        let (28, val) = objects.get(&pid)? else {
            return None;
        };
        let mut tex = super::texture::decode_texture_object(val, self.resources).ok()??;
        if let Some((28, a)) = objects.get(&alpha)
            && let Ok(Some(a)) = super::texture::decode_texture_object(a, self.resources)
        {
            tex = super::alpha_merge::combine_with_alpha(&tex, &a);
        }
        let i = self.names.len();
        std::fs::create_dir_all(&self.dir).ok()?;
        super::texture::write_png(
            &self.dir.join(format!("{i}.png")),
            &tex.rgba,
            tex.width,
            tex.height,
        )
        .ok()?;
        self.names.push(format!("{}/{i}.png", self.rel));
        self.sizes.push([tex.width, tex.height]);
        let wrap = |k: &str| {
            val.pointer(&format!("/m_TextureSettings/{k}"))
                .and_then(Value::as_i64)
                .unwrap_or(0)
        };
        self.wraps.push([wrap("m_WrapU"), wrap("m_WrapV")]);
        self.index.insert((pid, alpha), i);
        Some(i)
    }
}

/// What the export could not carry exactly, by kind, each entry naming its node.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct UiUnhonoured(pub BTreeMap<String, Vec<String>>);

impl UiUnhonoured {
    fn add(&mut self, kind: &str, what: impl Into<String>) {
        self.0
            .entry(kind.to_string())
            .or_default()
            .push(what.into());
    }

    #[must_use]
    pub fn count(&self) -> usize {
        self.0.values().map(Vec::len).sum()
    }
}

impl std::fmt::Display for UiUnhonoured {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let parts: Vec<String> = self
            .0
            .iter()
            .map(|(k, v)| format!("{k} {} ({})", v.len(), v.join(", ")))
            .collect();
        write!(f, "{}", parts.join("; "))
    }
}

#[derive(Debug, Default)]
pub struct UiSummary {
    pub nodes: usize,
    pub graphics: usize,
    pub clips: usize,
    pub files: usize,
    pub unhonoured: UiUnhonoured,
    pub withheld: Option<&'static str>,
    pub held: Option<(&'static str, String)>,
}

/// Why a node is left out of the drawn prefab, by name: the reader counts each.
pub const TRACK_NEED: &str = "uiTrack";
pub const MASK_NEED: &str = "uiMask";
/// A prefab held whole: its doc carries this and no nodes.
pub const PREFAB_NEED: &str = "uiPrefabSubset";
/// A node a Transform-class (`classID` 4) `m_LocalPosition` curve binds: the Transform's own position binding was not run.
pub const LOCAL_POSITION_NEED: &str = "uiLocalPosition";
/// A curve with a key time or value that is not finite, or a NaN slope.
pub const KEY_VALUE_NEED: &str = "uiKeyValue";
/// A prefab with a clip whose keys do not start at 0, or that carries events or sprite curves: its range is not the last key time.
pub const CLIP_RANGE_NEED: &str = "uiClipRange";
/// A prefab with a clip in a wrap mode the reader's clock does not run.
pub const CLIP_WRAP_NEED: &str = "uiClipWrap";
/// A prefab with an Animation that plays on its own and is not a steady loop writing properties no other clip writes.
pub const AUTOPLAY_NEED: &str = "uiAutoplay";
/// A prefab whose entries sample more than one clip: the client keeps what an earlier entry's clip last wrote, the reader poses one clip over rest.
pub const ENTRY_CLIPS_NEED: &str = "uiEntryClips";
/// A prefab with a Canvas component: under the story canvas it is a nested canvas, whose own alpha byte, sorting and batch the reader does not form.
pub const NESTED_CANVAS_NEED: &str = "uiNestedCanvas";
/// A node whose first CanvasGroup is enabled with a serialized alpha outside [0, 1]: whether loading clamps it was not run.
pub const GROUP_ALPHA_NEED: &str = "uiGroupAlpha";
/// A UIParticle whose mesh sharing hands its draw to `UIParticleUpdater`'s grouping, which the reader does not form.
pub const MESH_SHARING_NEED: &str = "uiMeshSharing";
/// A UIParticle turned under a scale whose x and y may not stay positive, or under two turns with an uneven scale between them: there the renderer's rotation-aware lossy scale can be zero where the product of the scales is not.
pub const SCALE_TURN_NEED: &str = "uiScaleTurn";
/// A UIParticle whose chain or `_scale3D` can bring a product of scales within 2^40 of single precision's underflow or overflow, or near zero without reaching it, for any canvas factor in [2^-12, 2^4]: there the renderer's zero test turns on the device's canvas and on rounding the reader does not share.
pub const SCALE_RANGE_NEED: &str = "uiScaleRange";

/// Whether the renderer draws a UIParticle's own mesh as one alone: `_meshSharing` None (0), or Auto (1) and Primary (2) with no group or as the only member of their group in the prefab. PrimarySimulator (3) does not render, Replica (4) draws another's mesh.
#[must_use]
pub fn ui_mesh_sharing_drawn(mode: i64, group: i64, members: usize) -> bool {
    match mode {
        0 => true,
        1 | 2 => group == 0 || members <= 1,
        _ => false,
    }
}

fn node_tracks<'a>(clips: &'a [Value], k: usize) -> impl Iterator<Item = &'a Value> + 'a {
    clips
        .iter()
        .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
        .filter(move |t| t["node"].as_u64() == Some(k as u64))
}

fn slope(v: &Value) -> Option<f64> {
    match v {
        Value::Null => Some(f64::INFINITY),
        Value::String(s) if s == "-inf" => Some(f64::NEG_INFINITY),
        _ => v.as_f64(),
    }
}

/// Bounds of one scale axis of a node at rest and along every clip curve keying it: a Hermite segment strays at most 4/27 of its span times each slope past its keys, a weighted one stays inside its control values, a segment with an infinite slope holds its keys. `None` when a key or slope gives no finite bound.
#[must_use]
pub fn ui_scale_span(
    nodes: &[Value],
    clips: &[Value],
    k: usize,
    axis: usize,
) -> Option<(f64, f64)> {
    let rest = nodes[k]["scale"][axis].as_f64().unwrap_or(1.0);
    let prop = ["localScale.x", "localScale.y", "localScale.z"][axis];
    let (mut lo, mut hi) = (rest, rest);
    for t in node_tracks(clips, k).filter(|t| t["prop"].as_str() == Some(prop)) {
        let keys = t["keys"].as_array()?;
        for key in keys {
            let v = key[1].as_f64()?;
            (lo, hi) = (lo.min(v), hi.max(v));
        }
        for pair in keys.windows(2) {
            let (a, b) = (&pair[0], &pair[1]);
            let (v0, v1, m0, m1) = (a[1].as_f64()?, b[1].as_f64()?, slope(&a[3])?, slope(&b[2])?);
            if m0.is_infinite() || m1.is_infinite() {
                continue;
            }
            let dt = (b[0].as_f64()? - a[0].as_f64()?).abs();
            let (l, h) = if a.get(4).is_some() || b.get(4).is_some() {
                let w0 = if a[4].as_i64().unwrap_or(0) & 2 != 0 {
                    a[6].as_f64()?
                } else {
                    1.0 / 3.0
                };
                let w1 = if b[4].as_i64().unwrap_or(0) & 1 != 0 {
                    b[5].as_f64()?
                } else {
                    1.0 / 3.0
                };
                let (c0, c1) = (v0 + m0 * w0 * dt, v1 - m1 * w1 * dt);
                (v0.min(v1).min(c0).min(c1), v0.max(v1).max(c0).max(c1))
            } else {
                let d = 4.0 / 27.0 * dt * (m0.abs() + m1.abs());
                (v0.min(v1) - d, v0.max(v1) + d)
            };
            (lo, hi) = (lo.min(l), hi.max(h));
        }
    }
    (lo.is_finite() && hi.is_finite()).then_some((lo, hi))
}

#[must_use]
pub fn ui_scale_turn_held(nodes: &[Value], clips: &[Value], chain: &[usize]) -> bool {
    let turned = |k: usize| {
        nodes[k]["rot"][2].as_f64().is_some_and(|q| q != 0.0)
            || node_tracks(clips, k).any(|t| {
                t["prop"]
                    .as_str()
                    .is_some_and(|p| p.starts_with("rot") || p.contains("uler"))
            })
    };
    let positive = |k: usize| {
        (0..2).all(|a| ui_scale_span(nodes, clips, k, a).is_some_and(|(lo, _)| lo > 0.0))
    };
    let even = |k: usize| {
        nodes[k]["scale"][0].as_f64() == nodes[k]["scale"][1].as_f64()
            && !node_tracks(clips, k)
                .any(|t| matches!(t["prop"].as_str(), Some("localScale.x" | "localScale.y")))
    };
    let tilted = |k: usize| {
        (0..2).any(|a| nodes[k]["rot"][a].as_f64().is_some_and(|q| q != 0.0))
            || node_tracks(clips, k).any(|t| {
                t["prop"].as_str().is_some_and(|p| {
                    matches!(p, "rot.x" | "rot.y") || (p.contains("uler") && !p.ends_with(".z"))
                })
            })
    };
    let zeroable = |k: usize| {
        (0..3).any(|a| {
            ui_scale_span(nodes, clips, k, a).is_none_or(|(lo, hi)| lo <= 0.0 && 0.0 <= hi)
        })
    };
    if (0..chain.len()).any(|j| tilted(chain[j]) && chain[j + 1..].iter().any(|&k| zeroable(k))) {
        return true;
    }
    let turns: Vec<usize> = (0..chain.len()).filter(|&j| turned(chain[j])).collect();
    let (Some(&low), Some(&high)) = (turns.first(), turns.last()) else {
        return false;
    };
    chain[low + 1..].iter().any(|&k| !positive(k))
        || chain[low + 1..=high].iter().any(|&k| !even(k))
}

#[must_use]
pub fn ui_scale_out_of_range(
    nodes: &[Value],
    clips: &[Value],
    chain: &[usize],
    scale3d: [f64; 3],
) -> bool {
    let (floor, ceiling) = (2f64.powi(-40), 2f64.powi(40));
    (0..3).any(|a| {
        let mut spans: Vec<Option<(f64, f64)>> = chain
            .iter()
            .map(|&k| ui_scale_span(nodes, clips, k, a))
            .collect();
        spans.push(Some((2f64.powi(-12), 2f64.powi(4))));
        spans.push(scale3d[a].is_finite().then_some((scale3d[a], scale3d[a])));
        if spans.contains(&Some((0.0, 0.0))) {
            return false;
        }
        let (mut least, mut most) = (1.0_f64, 1.0_f64);
        for span in spans {
            let Some((lo, hi)) = span else {
                return true;
            };
            if (lo..=hi).contains(&0.0) {
                return true;
            }
            least *= lo.abs().min(hi.abs()).min(1.0);
            most *= lo.abs().max(hi.abs()).max(1.0);
        }
        least < floor || most > ceiling
    })
}

/// The groups of a doc's UIParticles that join `UIParticleUpdater`'s mesh sharing, whatever their node draws.
#[must_use]
pub fn ui_share_groups(doc: &Value) -> Vec<i64> {
    let mut groups: Vec<i64> = doc["nodes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|n| n["meshShare"][1].as_i64())
        .collect();
    groups.sort_unstable();
    groups.dedup();
    groups
}
pub const HELD_WHY: &str =
    "a legacy clip in it is outside what the reader plays as the client does";
const WRAP_MODES: [i64; 5] = [0, 1, 2, 4, 8];

/// `groups` are the held prefab's mesh-sharing groups, which its UIParticles still join in the client.
#[must_use]
pub fn held_doc(name: &Value, need: &str, groups: &[i64]) -> Value {
    let mut doc = json!({
        "version": 1,
        "name": name,
        "reference": REFERENCE,
        "textures": [],
        "textureWrap": [],
        "nodes": [],
        "clips": [],
        "entries": [],
        "autoplay": [],
        "unhonoured": {},
        "held": need,
    });
    if !groups.is_empty() {
        doc["meshGroups"] = json!(groups);
    }
    doc
}

/// Prefabs whose drawable subset leaves out what the scene shows, so a drawn fragment would mislead: no `[ui].json` is written for them.
pub const WITHHELD: &[(&str, &str)] = &[(
    "act4mainss_01",
    "the fisheye background plate, its red overlay and the frame are not drawn",
)];

#[must_use]
pub fn withheld(stem: &str) -> Option<&'static str> {
    WITHHELD
        .iter()
        .find(|(s, _)| *s == stem)
        .map(|(_, why)| *why)
}

struct Rect {
    go: i64,
    name: String,
    parent: Option<usize>,
    v: Value,
}

/// The RectTransform tree under `root_go`, parents first, children in `m_Children` order.
fn rect_tree(objects: &Objects, root_go: i64) -> Vec<Rect> {
    let mut by_go: HashMap<i64, (i64, &Value)> = HashMap::new();
    for (pid, (cid, v)) in objects {
        if matches!(cid, 4 | 224) {
            by_go.insert(go_of(v), (*pid, v));
        }
    }
    let by_tf: HashMap<i64, i64> = by_go.iter().map(|(g, (t, _))| (*t, *g)).collect();
    let name = |go: i64| {
        objects
            .get(&go)
            .and_then(|(_, g)| g.get("m_Name"))
            .and_then(Value::as_str)
            .unwrap_or("?")
            .to_string()
    };
    let mut out = Vec::new();
    let mut stack = vec![(root_go, None::<usize>)];
    while let Some((go, parent)) = stack.pop() {
        let Some(&(_, v)) = by_go.get(&go) else {
            continue;
        };
        out.push(Rect {
            go,
            name: name(go),
            parent,
            v: v.clone(),
        });
        let me = out.len() - 1;
        let kids: Vec<i64> = v
            .get("m_Children")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(get_path_id)
                    .filter_map(|t| by_tf.get(&t).copied())
                    .collect()
            })
            .unwrap_or_default();
        for k in kids.into_iter().rev() {
            stack.push((k, Some(me)));
        }
        if out.len() > 4096 {
            break;
        }
    }
    out
}

fn color(v: Option<&Value>) -> [f64; 4] {
    [
        num(v, "r", 1.0),
        num(v, "g", 1.0),
        num(v, "b", 1.0),
        num(v, "a", 1.0),
    ]
}

fn material_json(
    objects: &Objects,
    pool: &mut Pool,
    mat_pid: i64,
    node: &str,
    un: &mut UiUnhonoured,
) -> Value {
    let Some((21, mat)) = objects.get(&mat_pid) else {
        un.add("material unresolved", node);
        return Value::Null;
    };
    let shader = mat
        .get("_shaderName")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    if !PORTED.contains(&shader.as_str()) && !PARTICLE_PORTED.contains(&shader.as_str()) {
        un.add("shader not ported", format!("{node}:{shader}"));
    }
    let states = UI_SHADER_STATES.get_or_init(StateMap::new);
    let blend = graphic_blend(states, &shader, mat);
    if blend.is_none() {
        un.add("blend unread", format!("{node}:{shader}"));
    }
    let props = mat.get("m_SavedProperties");
    let floats = props
        .and_then(|p| p.get("m_Floats"))
        .cloned()
        .unwrap_or_else(|| json!({}));
    let colors: serde_json::Map<String, Value> = props
        .and_then(|p| p.get("m_Colors"))
        .and_then(Value::as_object)
        .map(|m| {
            m.iter()
                .map(|(k, c)| (k.clone(), json!(color(Some(c)))))
                .collect()
        })
        .unwrap_or_default();
    let mut textures = serde_json::Map::new();
    if let Some(envs) = props
        .and_then(|p| p.get("m_TexEnvs"))
        .and_then(Value::as_object)
    {
        for (k, env) in envs {
            let st = [
                num(env.get("m_Scale"), "x", 1.0),
                num(env.get("m_Scale"), "y", 1.0),
                num(env.get("m_Offset"), "x", 0.0),
                num(env.get("m_Offset"), "y", 0.0),
            ];
            let pid = env
                .get("m_Texture")
                .and_then(get_path_id)
                .filter(|&p| p != 0);
            let tex = pid.and_then(|p| pool.get(p, 0));
            if pid.is_some() && tex.is_none() {
                un.add("material texture unresolved", format!("{node}:{k}"));
            }
            let default = super::shader_map::shader_tex_default(&shader, k);
            textures.insert(
                k.clone(),
                json!({ "tex": tex, "st": st, "default": default }),
            );
        }
    }
    let mut keywords: Vec<String> = mat
        .get("m_ValidKeywords")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect();
    if let Some(s) = mat.get("m_ShaderKeywords").and_then(Value::as_str) {
        keywords.extend(s.split_whitespace().map(str::to_string));
    }
    keywords.sort();
    keywords.dedup();
    json!({
        "name": mat.get("m_Name").and_then(Value::as_str).unwrap_or(""),
        "shader": shader,
        "keywords": keywords,
        "blend": blend,
        "floats": floats,
        "colors": colors,
        "textures": textures,
    })
}

/// Blends a ported particle material may use: src SrcAlpha, dst One or OneMinusSrcAlpha. A UIParticle clears its mesh while its inherited alpha is at most 1e-5, where a src One blend would still add the unscaled colour.
pub const PARTICLE_BLENDS: &[Blend] = &[[5, 1], [5, 10]];

pub const DISTURB_CUSTOM_DATA: &str = "Torappu/UI/Disturb(CustomData)";

/// `Blend [_SrcFactor] [_DstFactor]` with `BlendOp [_Opp]`, its fragment `(tex + _TextureSampleAdd) x (vertex colour x _Color)` with no discard; the staged materials set OneMinusDstColor, One and Add.
pub const ADVANCE_UNITY_BLEND: &str = "Torappu/UI/BlendMode/AdvanceUnityBlend";

/// The one blend [`ADVANCE_UNITY_BLEND`] is ported on: OneMinusDstColor, One.
pub const SCREEN_BLEND: Blend = [4, 1];

fn particle_blends(shader: &str) -> &'static [Blend] {
    if shader == ADVANCE_UNITY_BLEND {
        &[SCREEN_BLEND]
    } else {
        PARTICLE_BLENDS
    }
}

/// Ported UI shaders whose fragment reads only the baked particle's UV and vertex colour.
pub const PARTICLE_PORTED: &[&str] = &[
    "Torappu/UI/UI-Fx-Common",
    "Torappu/UI/Disturb/DisturbDissolve-CustomDirection",
    DISTURB_CUSTOM_DATA,
    ADVANCE_UNITY_BLEND,
];

/// Ported particle shaders whose `UNITY_UI_CLIP_RECT` variant the reader's hard scissor does not reproduce: Fx-Common ramps alpha over about a pixel at the clip edge, and AdvanceUnityBlend clips only the alpha its blend never reads, so the client does not cut it at all.
pub const PARTICLE_CLIP_RAMP: &[&str] = &["Torappu/UI/UI-Fx-Common", ADVANCE_UNITY_BLEND];
pub const CLIP_RAMP_NEED: &str = "uiClipRamp";
pub const MATERIAL_STATE_NEED: &str = "uiMaterialState";
pub const TEXTURE_FILTER_NEED: &str = "uiTextureFilter";
pub const TEXTURE_WRAP_NEED: &str = "uiTextureWrap";
pub const TEXTURE_FORMAT_NEED: &str = "uiTextureFormat";
pub const MATERIAL_VALUE_NEED: &str = "uiMaterialValue";
pub const IMAGE_TYPE_NEED: &str = "uiImageType";
pub const IMAGE_TEXTURE_NEED: &str = "uiImageTexture";
pub const MATERIAL_NEED: &str = "uiMaterial";

/// Blends the reader draws a graphic's material with: src One or SrcAlpha, dst One or OneMinusSrcAlpha.
pub const GRAPHIC_BLENDS: &[Blend] = &[[1, 1], [1, 10], [5, 1], [5, 10]];

/// The floats, colours and texture slots (their `_ST`) each ported program reads, from its GLES3 vertex and fragment programs.
pub type ProgramReads = (
    &'static str,
    &'static [&'static str],
    &'static [&'static str],
    &'static [&'static str],
);

pub const PROGRAM_READS: &[ProgramReads] = &[
    ("UI/Default", &[], &["_Color"], &["_MainTex"]),
    ("Torappu/UI/AlphaBlend", &[], &["_TintColor"], &[]),
    (
        "Torappu/UI/UI-Fx-Common",
        &[
            "_BaseTex_SpeedU",
            "_BaseTex_SpeedV",
            "_RgbCtrl",
            "_BaseTex_Channel",
            "_Intensity",
            "_ClampV",
            "_Distortion",
            "_Distortion_IntensityU",
            "_Distortion_IntensityV",
            "_Distortion_Dir",
            "_Distortion_SpeedU",
            "_Distortion_SpeedV",
            "_Dissolve",
            "_Dissolve1_Threshold",
            "_Dissolve1_Smoothness",
            "_Dissolve1_Invert",
            "_Dissolve1_Distortion",
            "_Dissolve2_Threshold",
            "_Dissolve2_Smoothness",
            "_Dissolve2_Invert",
            "_Dissolve2_Distortion",
            "_Mask",
            "_Mask_Invert",
        ],
        &["_Color", "_Dissolve_Speed"],
        &[
            "_BaseTex",
            "_Distortion_Tex",
            "_Dissolve1_Tex",
            "_Dissolve2_Tex",
            "_Mask_Tex",
        ],
    ),
    (
        "Torappu/UI/Disturb/DisturbDissolve-CustomDirection",
        &[
            "_RgbCtrl",
            "_DisturbUSpeed",
            "_DisturbVSpeed",
            "_DisturbIntensity",
            "_DisturbModeCtrl",
            "_DissolveSoftness",
            "_DissolveMaskRotate",
            "_DissolveSpeedU",
            "_DissolveSpeedV",
            "_DissolveIntensity",
            "_MainIntensity",
        ],
        &["_Color", "_MainColor"],
        &[
            "_ParticleTex",
            "_DisturbTex",
            "_DisturbMask",
            "_DissolveMask",
            "_DissolveTex",
        ],
    ),
    (ADVANCE_UNITY_BLEND, &["_Opp"], &["_Color"], &["_MainTex"]),
    (
        DISTURB_CUSTOM_DATA,
        &[
            "_MainUSpeed",
            "_MainVSpeed",
            "_DissolveUSpeed",
            "_DissolveVSpeed",
            "_DisturbUSpeed",
            "_DisturbVSpeed",
            "_Opacity",
            "_DisturbInfluenceDissolveUV",
            "_Amount",
            "_BorderWidth",
            "_IntensityU",
            "_IntensityV",
        ],
        &["_MainColor"],
        &["_MainTex", "_DissolveTex", "_DisturbTex", "_WeightTex"],
    ),
];

fn numbers(v: Option<&Value>, keys: &[&str]) -> bool {
    keys.iter()
        .all(|k| v.and_then(|v| v.get(*k)).and_then(Value::as_f64).is_some())
}

/// `uiMaterialValue` when a value the material's program reads is left out (Unity would take the shader's own default) or is not a number.
#[must_use]
pub fn material_value_need(mat: &Value) -> Option<&'static str> {
    let shader = mat.get("_shaderName").and_then(Value::as_str).unwrap_or("");
    let (_, floats, colors, textures) = PROGRAM_READS.iter().find(|r| r.0 == shader)?;
    let props = mat.get("m_SavedProperties");
    let map = |k: &str| props.and_then(|p| p.get(k));
    let complete = numbers(map("m_Floats"), floats)
        && colors.iter().all(|k| {
            numbers(
                map("m_Colors").and_then(|c| c.get(*k)),
                &["r", "g", "b", "a"],
            )
        })
        && textures.iter().all(|k| {
            let env = map("m_TexEnvs").and_then(|t| t.get(*k));
            numbers(env.and_then(|e| e.get("m_Scale")), &["x", "y"])
                && numbers(env.and_then(|e| e.get("m_Offset")), &["x", "y"])
        });
    (!complete).then_some(MATERIAL_VALUE_NEED)
}

fn keyed_beyond_alpha_clip(mat: &Value, alpha_clip: bool) -> bool {
    let ported = |k: &str| alpha_clip && k == "UNITY_UI_ALPHACLIP";
    mat.get("m_ValidKeywords")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .any(|k| !k.as_str().is_some_and(ported))
        || mat
            .get("m_ShaderKeywords")
            .and_then(Value::as_str)
            .is_some_and(|k| k.split_whitespace().any(|k| !ported(k)))
}

fn material_float(mat: &Value, k: &str) -> Option<f64> {
    mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
        .and_then(Value::as_f64)
}

/// AdvanceUnityBlend's pass reads its blend operation from `_Opp` and its vertex stage tiles `_MainTex`: the port is Add on an untiled map.
fn advance_state_held(mat: &Value) -> bool {
    let pair = |k: &str| {
        let v = mat.pointer(&format!("/m_SavedProperties/m_TexEnvs/_MainTex/{k}"));
        (
            v.and_then(|v| v.get("x")).and_then(Value::as_f64),
            v.and_then(|v| v.get("y")).and_then(Value::as_f64),
        )
    };
    material_float(mat, "_Opp").is_some_and(|op| op != 0.0)
        || pair("m_Scale") != (Some(1.0), Some(1.0))
        || pair("m_Offset") != (Some(0.0), Some(0.0))
}

/// Fx-Common's pass reads `_ZTest`: only LessEqual (the canvas' own GUI test) and Always draw as the canvas does; the others read the canvas' test.
fn ztest_held(shader: &str, mat: &Value) -> bool {
    shader == "Torappu/UI/UI-Fx-Common"
        && !material_float(mat, "_ZTest").is_some_and(|z| z == 4.0 || z == 8.0)
}

fn stencil_set(mat: &Value) -> bool {
    material_float(mat, "_ColorMask") != Some(15.0)
        || material_float(mat, "_StencilComp") != Some(8.0)
        || material_float(mat, "_StencilOp") != Some(0.0)
}

/// Why the reader's sampler of a bound texture is not the client's: more than one mip, a filter other than Bilinear or Trilinear, anisotropy, wraps unlike or outside Repeat and Clamp, or `Alpha8` texels (decoded white) where the program adds no `_TextureSampleAdd`.
fn texture_need(tex: &Value, sample_add: bool) -> Option<&'static str> {
    let setting = |k: &str| {
        tex.pointer(&format!("/m_TextureSettings/{k}"))
            .and_then(Value::as_i64)
    };
    if tex.get("m_MipCount").and_then(Value::as_i64) != Some(1) {
        return Some(super::avg_effect::UI_TEXTURE_MIPS_NEED);
    }
    if !matches!(setting("m_FilterMode"), Some(1 | 2)) || setting("m_Aniso").is_some_and(|a| a > 1)
    {
        return Some(TEXTURE_FILTER_NEED);
    }
    let wrap = setting("m_WrapU");
    if !matches!(wrap, Some(0 | 1)) || wrap != setting("m_WrapV") {
        return Some(TEXTURE_WRAP_NEED);
    }
    if !sample_add && tex.get("m_TextureFormat").and_then(Value::as_i64) == Some(1) {
        return Some(TEXTURE_FORMAT_NEED);
    }
    None
}

/// The first need of a texture the program samples (`_MainTex` or a slot of [`PROGRAM_READS`]) and the material binds, `_MainTex` left to the caller when `skip_main`.
fn bound_texture_need(
    objects: &Objects,
    mat: &Value,
    shader: &str,
    skip_main: bool,
) -> Option<&'static str> {
    let sampled = |k: &str| {
        k == "_MainTex"
            || PROGRAM_READS
                .iter()
                .any(|r| r.0 == shader && r.3.contains(&k))
    };
    let envs = mat
        .pointer("/m_SavedProperties/m_TexEnvs")
        .and_then(Value::as_object);
    for (k, env) in envs.into_iter().flatten() {
        let Some(pid) = env
            .get("m_Texture")
            .and_then(get_path_id)
            .filter(|&p| p != 0)
        else {
            continue;
        };
        if (skip_main && k == "_MainTex") || !sampled(k) {
            continue;
        }
        let Some((28, tex)) = objects.get(&pid) else {
            return Some(MATERIAL_STATE_NEED);
        };
        if let Some(need) = texture_need(tex, shader == "UI/Default") {
            return Some(need);
        }
    }
    None
}

/// Why the reader's port of a particle material is not exact (`None` when it is): `_MainTex` bound (judged with the other textures) or unbound on a white default, a src SrcAlpha blend, colour mask 15, stencil Always and Keep, Fx-Common's `_ZTest` LessEqual (the canvas' own GUI test) or Always, no keyword but `UNITY_UI_ALPHACLIP` on a program with that variant,
/// every value the program reads present and a number, and every texture the program declares and the material binds on one mip level, Bilinear or Trilinear, not anisotropic, not `Alpha8`, its wraps alike and Repeat or Clamp.
#[must_use]
pub fn particle_material_need(objects: &Objects, mat_pid: i64) -> Option<&'static str> {
    let Some((21, mat)) = objects.get(&mat_pid) else {
        return Some(super::avg_effect::UI_HEAD_PROGRAM_NEED);
    };
    let shader = mat.get("_shaderName").and_then(Value::as_str).unwrap_or("");
    let main_unbound = mat
        .pointer("/m_SavedProperties/m_TexEnvs/_MainTex/m_Texture")
        .and_then(get_path_id)
        .is_none_or(|p| p == 0);
    let states = UI_SHADER_STATES.get_or_init(StateMap::new);
    let program = PARTICLE_PORTED.contains(&shader)
        && (!main_unbound
            || super::shader_map::shader_tex_default(shader, "_MainTex") == Some("white"))
        && material_blend(states, shader, mat)
            .is_some_and(|b| particle_blends(shader).contains(&b));
    if !program {
        return Some(super::avg_effect::UI_HEAD_PROGRAM_NEED);
    }
    if keyed_beyond_alpha_clip(
        mat,
        shader != DISTURB_CUSTOM_DATA && shader != ADVANCE_UNITY_BLEND,
    ) || stencil_set(mat)
        || ztest_held(shader, mat)
        || (shader == ADVANCE_UNITY_BLEND && advance_state_held(mat))
    {
        return Some(MATERIAL_STATE_NEED);
    }
    material_value_need(mat).or_else(|| bound_texture_need(objects, mat, shader, false))
}

/// A particle material the reader draws exactly through its UI shader port: see [`particle_material_need`].
#[must_use]
pub fn particle_material_ported(objects: &Objects, mat_pid: i64) -> bool {
    particle_material_need(objects, mat_pid).is_none()
}

/// Why the reader cannot draw an Image's or RawImage's material exactly on any route (`None` when it can): a material that does not resolve, a shader it does not port, a blend it cannot read or reproduce, a keyword but `UNITY_UI_ALPHACLIP` on a program whose clip variant it ports,
/// Fx-Common's `_ZTest` other than LessEqual or Always, a value the program reads left out or not a number, or a bound texture (but `_MainTex`, the graphic's own) its sampler cannot draw. Stencil and colour mask belong to the route: see [`hold_stenciled_graphics`].
#[must_use]
pub fn graphic_material_need(objects: &Objects, mat_pid: i64) -> Option<&'static str> {
    graphic_material_need_in(
        UI_SHADER_STATES.get_or_init(StateMap::new),
        objects,
        mat_pid,
    )
}

/// [`graphic_material_need`] under the given pass states.
#[must_use]
pub fn graphic_material_need_in(
    states: &StateMap,
    objects: &Objects,
    mat_pid: i64,
) -> Option<&'static str> {
    let Some((21, mat)) = objects.get(&mat_pid) else {
        return Some(MATERIAL_NEED);
    };
    let shader = mat.get("_shaderName").and_then(Value::as_str).unwrap_or("");
    if !PORTED.contains(&shader)
        || !graphic_blend(states, shader, mat).is_some_and(|b| GRAPHIC_BLENDS.contains(&b))
    {
        return Some(MATERIAL_NEED);
    }
    if keyed_beyond_alpha_clip(mat, shader != "UI/Default") || ztest_held(shader, mat) {
        return Some(MATERIAL_STATE_NEED);
    }
    material_value_need(mat).or_else(|| bound_texture_need(objects, mat, shader, true))
}

/// The texture an Image or RawImage draws as `_MainTex` (`Image.mainTexture`): its own when set, else its material's bound `_MainTex`; `None` for white.
fn main_texture_pid(objects: &Objects, own: Option<i64>, mat_pid: Option<i64>) -> Option<i64> {
    own.or_else(|| {
        let (_, mat) = objects.get(&mat_pid?)?;
        mat.pointer("/m_SavedProperties/m_TexEnvs/_MainTex/m_Texture")
            .and_then(get_path_id)
            .filter(|&p| p != 0)
    })
}

/// Why the reader cannot draw a graphic's main texture exactly: one that does not resolve, or one its sampler cannot draw (`Alpha8` only where the program adds no `_TextureSampleAdd`, i.e. off `UI/Default`).
fn main_texture_need(
    objects: &Objects,
    pid: Option<i64>,
    sample_add: bool,
) -> Option<&'static str> {
    let pid = pid?;
    let Some((28, tex)) = objects.get(&pid) else {
        return Some(IMAGE_TEXTURE_NEED);
    };
    texture_need(tex, sample_add)
}

/// Holds, on the animated-KV route, every graphic whose material sets a colour mask other than 15 or a stencil test other than Always and Keep (or leaves one out): the reader draws no stencil there. Returns how many it held.
pub fn hold_stenciled_graphics(doc: &mut Value) -> usize {
    let Some(nodes) = doc.get_mut("nodes").and_then(Value::as_array_mut) else {
        return 0;
    };
    let mut held = 0;
    for node in nodes {
        let Some(floats) = node.pointer("/graphic/material/floats") else {
            continue;
        };
        let float = |k: &str| floats.get(k).and_then(Value::as_f64);
        if float("_ColorMask") == Some(15.0)
            && float("_StencilComp") == Some(8.0)
            && float("_StencilOp") == Some(0.0)
        {
            continue;
        }
        hold_graphic(node, MATERIAL_STATE_NEED);
        held += 1;
    }
    held
}

/// Marks a node's graphic held by `need`, and the node too unless it already carries a name.
fn hold_graphic(node: &mut Value, need: &'static str) {
    if node["graphic"].get("held").is_none() {
        node["graphic"]["held"] = json!(need);
    }
    if node.get("held").is_none() {
        node["held"] = json!(need);
    }
}

/// The texture a sprite draws from, `None` when the reader cannot draw it as the client does: an unresolved sprite or texture, a packed sprite turned or tight, or an alpha texture beside it.
fn sprite_texture(objects: &Objects, pid: i64) -> Option<i64> {
    let Some((213, sp)) = objects.get(&pid) else {
        return None;
    };
    let rd = sp.get("m_RD");
    let settings = rd
        .and_then(|r| r.get("settingsRaw"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let packed = settings & 1 != 0;
    let pid_of = |k: &str| {
        rd.and_then(|r| r.get(k))
            .and_then(get_path_id)
            .filter(|&p| p != 0)
    };
    if (packed && ((settings >> 2) & 0xF != 0 || (settings >> 1) & 1 == 0))
        || pid_of("alphaTexture").is_some()
    {
        return None;
    }
    pid_of("texture")
}

/// Sprite rect in its texture as `[u0, v0, u1, v1]` (V up, Unity's), the padding the packer
/// trimmed as fractions of the sprite rect `[left, bottom, right, top]`, and the texture.
fn sprite_json(
    objects: &Objects,
    pool: &mut Pool,
    pid: i64,
    node: &str,
    un: &mut UiUnhonoured,
) -> Value {
    let Some((213, sp)) = objects.get(&pid) else {
        un.add("sprite unresolved", node);
        return Value::Null;
    };
    let rd = sp.get("m_RD");
    let settings = rd
        .and_then(|r| r.get("settingsRaw"))
        .and_then(Value::as_i64)
        .unwrap_or(0);
    if settings & 1 != 0 && (settings >> 2) & 0xF != 0 {
        un.add("rotated atlas sprite", node);
    }
    if settings & 1 != 0 && (settings >> 1) & 1 == 0 {
        un.add("tight-packed sprite", node);
    }
    let tex_pid = rd
        .and_then(|r| r.get("texture"))
        .and_then(get_path_id)
        .unwrap_or(0);
    let alpha_pid = rd
        .and_then(|r| r.get("alphaTexture"))
        .and_then(get_path_id)
        .unwrap_or(0);
    let Some(tex) = pool.get(tex_pid, alpha_pid) else {
        un.add("sprite texture unresolved", node);
        return Value::Null;
    };
    let [tw, th] = pool.sizes[tex];
    let tr = rd.and_then(|r| r.get("textureRect"));
    let (x, y, w, h) = (
        num(tr, "x", 0.0),
        num(tr, "y", 0.0),
        num(tr, "width", 0.0),
        num(tr, "height", 0.0),
    );
    let rect = sp.get("m_Rect");
    let (rw, rh) = (num(rect, "width", w), num(rect, "height", h));
    let off = rd.and_then(|r| r.get("textureRectOffset"));
    let (ox, oy) = (num(off, "x", 0.0), num(off, "y", 0.0));
    let frac = |a: f64, b: f64| if b > 0.0 { a / b } else { 0.0 };
    let border = sp.get("m_Border");
    json!({
        "tex": tex,
        "uv": [x / f64::from(tw), y / f64::from(th), (x + w) / f64::from(tw), (y + h) / f64::from(th)],
        "size": [rw, rh],
        "padding": [frac(ox, rw), frac(oy, rh), frac(rw - w - ox, rw), frac(rh - h - oy, rh)],
        "border": [num(border, "x", 0.0), num(border, "y", 0.0), num(border, "z", 0.0), num(border, "w", 0.0)],
        "inner": [
            (x + num(border, "x", 0.0)) / f64::from(tw),
            (y + num(border, "y", 0.0)) / f64::from(th),
            (x + w - num(border, "z", 0.0)) / f64::from(tw),
            (y + h - num(border, "w", 0.0)) / f64::from(th),
        ],
        "ppu": sp.get("m_PixelsToUnits").and_then(Value::as_f64).unwrap_or(100.0),
    })
}

/// A key number as the signed reader leaves it: a float, or `inf`, `-inf`, `nan` by name. Anything else reads as NaN.
fn key_num(v: Option<&Value>) -> f64 {
    match v {
        Some(Value::String(s)) if s == "inf" => f64::INFINITY,
        Some(Value::String(s)) if s == "-inf" => f64::NEG_INFINITY,
        Some(n) => n.as_f64().unwrap_or(f64::NAN),
        None => f64::NAN,
    }
}

fn slope_json(s: f64) -> Value {
    if s == f64::INFINITY {
        Value::Null
    } else if s == f64::NEG_INFINITY {
        json!("-inf")
    } else {
        json!(s)
    }
}

fn scalar_key(time: f64, value: f64, in_slope: f64, out_slope: f64) -> Option<Value> {
    (time.is_finite() && value.is_finite() && !in_slope.is_nan() && !out_slope.is_nan())
        .then(|| json!([time, value, slope_json(in_slope), slope_json(out_slope)]))
}

/// A key of a curve the client reads through its weighted form: the weighted mode's two bits and the in and out weights follow the slopes.
fn weigh(key: Value, k: &Value, w_in: f64, w_out: f64) -> Option<Value> {
    let Value::Array(mut key) = key else {
        return None;
    };
    let mode = k.get("weightedMode").and_then(Value::as_i64).unwrap_or(0) & 3;
    (w_in.is_finite() && w_out.is_finite()).then(|| {
        key.extend([json!(mode), json!(w_in), json!(w_out)]);
        Value::Array(key)
    })
}

fn key_json(k: &Value, weighted: bool) -> Option<Value> {
    let key = scalar_key(
        key_num(k.get("time")),
        key_num(k.get("value")),
        key_num(k.get("inSlope")),
        key_num(k.get("outSlope")),
    )?;
    if !weighted {
        return Some(key);
    }
    weigh(
        key,
        k,
        key_num(k.get("inWeight")),
        key_num(k.get("outWeight")),
    )
}

fn key_span(keys: &[&Value]) -> Option<(f64, f64)> {
    Some((
        key_num(keys.first()?.get("time")),
        key_num(keys.last()?.get("time")),
    ))
}

fn track_prop(class: i64, attr: &str, behaviour: Option<&str>) -> Option<String> {
    let rect = [
        "m_AnchoredPosition",
        "m_SizeDelta",
        "m_AnchorMin",
        "m_AnchorMax",
        "m_Pivot",
        "m_LocalScale",
    ];
    match class {
        1 if attr == "m_IsActive" => Some("active".into()),
        4 | 224 if attr.starts_with("m_LocalPosition.") => {
            attr.strip_prefix("m_").map(|a| format!("l{}", &a[1..]))
        }
        224 => {
            let (base, axis) = attr.split_once('.')?;
            rect.contains(&base).then(|| {
                let p = base.trim_start_matches("m_");
                let p = format!("{}{}", p[..1].to_ascii_lowercase(), &p[1..]);
                format!("{p}.{axis}")
            })
        }
        225 if attr == "m_Alpha" => Some("alpha".into()),
        114 if matches!(
            behaviour,
            Some("Image" | "RawImage" | "Text" | "SkeletonGraphic")
        ) =>
        {
            if let Some(ch) = attr.strip_prefix("m_Color.") {
                Some(format!("color.{ch}"))
            } else if attr == "m_Enabled" {
                Some("enabled".into())
            } else {
                None
            }
        }
        _ => None,
    }
}

/// One axis of a vector key (`m_ScaleCurves`, `m_RotationCurves`) as a scalar key.
fn axis_key_json(k: &Value, axis: &str, weighted: bool) -> Option<Value> {
    let key = scalar_key(
        key_num(k.get("time")),
        key_num(k.pointer(&format!("/value/{axis}"))),
        key_num(k.pointer(&format!("/inSlope/{axis}"))),
        key_num(k.pointer(&format!("/outSlope/{axis}"))),
    )?;
    if !weighted {
        return Some(key);
    }
    weigh(
        key,
        k,
        key_num(k.pointer(&format!("/inWeight/{axis}"))),
        key_num(k.pointer(&format!("/outWeight/{axis}"))),
    )
}

/// Whether the client reads any segment of the curve through its weighted (Bezier) form: it does for a key whose weighted mode is set, whatever the weights.
fn weighted(keys: &[&Value]) -> bool {
    keys.iter()
        .any(|k| k.get("weightedMode").and_then(Value::as_i64).unwrap_or(0) & 3 != 0)
}

/// Node paths relative to `base`, the GameObject an Animation sits on, as legacy clips bind them: a path is walked one name at a time and takes the first child of that name, so a later twin and everything under it is never bound. `rects` lists children in sibling order.
fn paths_under(rects: &[Rect], base: usize) -> HashMap<String, usize> {
    let mut out = HashMap::new();
    let mut found: HashSet<usize> = HashSet::from([base]);
    for i in 0..rects.len() {
        let mut parts = Vec::new();
        let mut at = Some(i);
        while let Some(k) = at {
            if k == base {
                parts.reverse();
                let path = parts.join("/");
                let reached = rects[i].parent.is_none_or(|p| found.contains(&p));
                if i != base && reached && !out.contains_key(&path) {
                    out.insert(path, i);
                    found.insert(i);
                } else if i == base {
                    out.insert(path, i);
                }
                break;
            }
            parts.push(rects[k].name.as_str());
            at = rects[k].parent;
        }
    }
    out
}

fn vector_tracks(
    clip: &Value,
    name: &str,
    by_path: &HashMap<String, usize>,
    tracks: &mut Vec<Value>,
    spans: &mut Vec<(f64, f64)>,
    un: &mut UiUnhonoured,
    omit: &mut BTreeMap<usize, &'static str>,
) {
    for (field, prop, axes) in [
        ("m_ScaleCurves", "localScale", &["x", "y", "z"][..]),
        ("m_RotationCurves", "rot", &["x", "y", "z", "w"][..]),
    ] {
        for c in clip
            .get(field)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let path = c.get("path").and_then(Value::as_str).unwrap_or("");
            let what = format!("{name}:{path}");
            let keys: Vec<&Value> = c
                .pointer("/curve/m_Curve")
                .and_then(Value::as_array)
                .map(|a| a.iter().collect())
                .unwrap_or_default();
            spans.extend(key_span(&keys));
            let Some(&node) = by_path.get(path) else {
                un.add("track on a missing node", what);
                continue;
            };
            let bent = weighted(&keys);
            let per_axis: Option<Vec<Vec<Value>>> = axes
                .iter()
                .map(|axis| keys.iter().map(|k| axis_key_json(k, axis, bent)).collect())
                .collect();
            let Some(per_axis) = per_axis else {
                un.add("key not finite", what);
                omit.entry(node).or_insert(KEY_VALUE_NEED);
                continue;
            };
            for (axis, keys) in axes.iter().zip(per_axis) {
                tracks
                    .push(json!({ "node": node, "prop": format!("{prop}.{axis}"), "keys": keys }));
            }
        }
    }
}

type PrefabHold = Option<(&'static str, String)>;

type Components<'a, 'b> = (
    &'a HashMap<i64, Vec<(&'static str, &'b Value)>>,
    &'a HashMap<i64, &'b Value>,
);

fn clip_json(
    clip: &Value,
    rects: &[Rect],
    base: usize,
    (behaviours, groups): Components<'_, '_>,
    component_wrap: i64,
    un: &mut UiUnhonoured,
    omit: &mut BTreeMap<usize, &'static str>,
) -> (Value, PrefabHold) {
    let mut hold: PrefabHold = None;
    let name = clip.get("m_Name").and_then(Value::as_str).unwrap_or("?");
    let by_path = paths_under(rects, base);
    let mut tracks = Vec::new();
    let mut spans: Vec<(f64, f64)> = Vec::new();
    for c in clip
        .get("m_FloatCurves")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
    {
        let path = c.get("path").and_then(Value::as_str).unwrap_or("");
        let attr = c.get("attribute").and_then(Value::as_str).unwrap_or("");
        let class = c.get("classID").and_then(Value::as_i64).unwrap_or(0);
        let keys: Vec<&Value> = c
            .pointer("/curve/m_Curve")
            .and_then(Value::as_array)
            .map(|a| a.iter().collect())
            .unwrap_or_default();
        spans.extend(key_span(&keys));
        let what = format!("{name}:{path}:{attr}");
        let Some(&node) = by_path.get(path) else {
            un.add("track on a missing node", what);
            continue;
        };
        if class == 225
            && attr == "m_Alpha"
            && !groups
                .get(&rects[node].go)
                .is_some_and(|g| flag(g.get("m_Enabled")).unwrap_or(true))
        {
            un.add("alpha track on no enabled CanvasGroup", what);
            continue;
        }
        let behaviour = (class == 114).then(|| {
            behaviours
                .get(&rects[node].go)
                .and_then(|bs| bs.iter().map(|b| b.0).find(|k| !inert(k)))
                .unwrap_or("other")
        });
        let Some(prop) = track_prop(class, attr, behaviour) else {
            un.add("track not carried", what);
            omit.entry(node).or_insert(TRACK_NEED);
            continue;
        };
        if class == 4 && prop.starts_with("localPosition.") {
            un.add("local position curve", what);
            omit.entry(node).or_insert(LOCAL_POSITION_NEED);
            continue;
        }
        if matches!(prop.as_str(), "localPosition.x" | "localPosition.y") {
            un.add("inert local position curve", what);
            continue;
        }
        let bent = weighted(&keys);
        let Some(keys) = keys
            .iter()
            .map(|k| key_json(k, bent))
            .collect::<Option<Vec<_>>>()
        else {
            un.add("key not finite", what);
            omit.entry(node).or_insert(KEY_VALUE_NEED);
            continue;
        };
        tracks.push(json!({ "node": node, "prop": prop, "keys": keys }));
    }
    vector_tracks(clip, name, &by_path, &mut tracks, &mut spans, un, omit);
    for (field, kind) in [
        ("m_PositionCurves", "position"),
        ("m_EulerCurves", "euler"),
        ("m_PPtrCurves", "sprite swap"),
    ] {
        for c in clip
            .get(field)
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let path = c.get("path").and_then(Value::as_str).unwrap_or("");
            un.add(&format!("{kind} curve"), format!("{name}:{path}"));
            let keys: Vec<&Value> = c
                .pointer("/curve/m_Curve")
                .and_then(Value::as_array)
                .map(|a| a.iter().collect())
                .unwrap_or_default();
            spans.extend(key_span(&keys));
            if field == "m_PPtrCurves" {
                hold.get_or_insert((CLIP_RANGE_NEED, format!("{name}: sprite curve")));
            } else if let Some(&node) = by_path.get(path) {
                omit.entry(node).or_insert(TRACK_NEED);
            }
        }
    }
    if !clip
        .get("m_Events")
        .and_then(Value::as_array)
        .is_none_or(Vec::is_empty)
    {
        un.add("clip event", name);
        hold.get_or_insert((CLIP_RANGE_NEED, format!("{name}: clip event")));
    }
    let first = spans.iter().map(|s| s.0).fold(f64::INFINITY, f64::min);
    let last = spans.iter().map(|s| s.1).fold(f64::NEG_INFINITY, f64::max);
    if !spans.is_empty() && (first != 0.0 || !last.is_finite()) {
        hold.get_or_insert((CLIP_RANGE_NEED, format!("{name}: keys from {first}")));
    }
    let wrap = clip.get("m_WrapMode").and_then(Value::as_i64).unwrap_or(0);
    let play = if wrap == 0 { component_wrap } else { wrap };
    if (matches!(wrap, 2 | 4) || matches!(play, 2 | 4)) && !spans.is_empty() && last <= first {
        hold.get_or_insert((CLIP_RANGE_NEED, format!("{name}: a loop of no length")));
    }
    if !WRAP_MODES.contains(&wrap) || !WRAP_MODES.contains(&play) {
        hold.get_or_insert((
            CLIP_WRAP_NEED,
            format!("{name}: wrap {wrap}, played {play}"),
        ));
    }
    let doc = json!({
        "name": name,
        "length": if spans.is_empty() { 1.0 } else { last },
        "wrap": wrap,
        "play": play,
        "tracks": tracks,
    });
    (doc, hold)
}

fn writes_overlap(a: &Value, b: &Value) -> bool {
    let writes = |c: &Value| -> BTreeSet<(u64, String)> {
        c["tracks"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|t| {
                let prop = t["prop"].as_str()?;
                let prop = if prop.starts_with("rot.") {
                    "rot"
                } else {
                    prop
                };
                Some((t["node"].as_u64()?, prop.to_string()))
            })
            .collect()
    };
    !writes(a).is_disjoint(&writes(b))
}

/// Whether `node` can change activation: it or an ancestor starts inactive, or a clip switches one.
fn toggled(rects: &[Rect], nodes: &[Value], clips: &[Value], node: usize) -> bool {
    let mut chain = Vec::new();
    let mut at = Some(node);
    while let Some(k) = at {
        chain.push(k);
        at = rects[k].parent;
    }
    chain.iter().any(|&k| nodes[k]["active"] == json!(false))
        || clips.iter().any(|c| {
            c["tracks"].as_array().into_iter().flatten().any(|t| {
                t["prop"] == "active"
                    && t["node"]
                        .as_u64()
                        .is_some_and(|n| chain.contains(&(n as usize)))
            })
        })
}

/// Nodes any clip of the prefab drives beyond activation, whether or not the clip export carries the binding.
fn animated_nodes(
    objects: &Objects,
    rects: &[Rect],
    animations: &HashMap<i64, &Value>,
    node_of_go: &HashMap<i64, usize>,
) -> BTreeSet<usize> {
    let mut out = BTreeSet::new();
    for (go, anim) in animations {
        let Some(&base) = node_of_go.get(go) else {
            continue;
        };
        let by_path = paths_under(rects, base);
        for cp in anim
            .get("m_Animations")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(get_path_id)
        {
            let Some((74, clip)) = objects.get(&cp) else {
                continue;
            };
            for list in [
                "m_RotationCurves",
                "m_CompressedRotationCurves",
                "m_EulerCurves",
                "m_PositionCurves",
                "m_ScaleCurves",
                "m_FloatCurves",
                "m_PPtrCurves",
            ] {
                for c in clip
                    .get(list)
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                {
                    if c.get("attribute").and_then(Value::as_str) == Some("m_IsActive") {
                        continue;
                    }
                    let path = c.get("path").and_then(Value::as_str).unwrap_or("");
                    if let Some(&n) = by_path.get(path) {
                        out.insert(n);
                    }
                }
            }
        }
    }
    out
}

#[must_use]
pub fn planar_chain(nodes: &[Value], clips: &[Value], chain: &[usize]) -> bool {
    chain.iter().all(|&k| {
        (0..2).all(|a| nodes[k]["rot"][a].as_f64() == Some(0.0))
            && !clips
                .iter()
                .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
                .filter(|t| {
                    t["node"].as_u64() == Some(k as u64)
                        && matches!(
                            t["prop"].as_str(),
                            Some("rot.x" | "rot.y" | "localPosition.z")
                        )
                })
                .flat_map(|t| t["keys"].as_array().into_iter().flatten())
                .any(|key| (1..4).any(|i| key[i].as_f64().is_some_and(|v| v != 0.0)))
    })
}

#[must_use]
pub fn depth_keyed(clips: &[Value], gos: &[i64]) -> HashSet<i64> {
    keyed_on(clips, gos, &["localScale.z"])
}

#[must_use]
pub fn depth_moved(clips: &[Value], gos: &[i64]) -> HashSet<i64> {
    keyed_on(clips, gos, &["localPosition.z", "rot.x", "rot.y"])
}

fn keyed_on(clips: &[Value], gos: &[i64], props: &[&str]) -> HashSet<i64> {
    clips
        .iter()
        .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
        .filter(|t| t["prop"].as_str().is_some_and(|p| props.contains(&p)))
        .filter_map(|t| gos.get(usize::try_from(t["node"].as_u64()?).ok()?).copied())
        .collect()
}

/// Whether world-unit gravity reads as a plain downward pull on `chain`'s frame: no turn, no mirror, x and y scaled alike, at rest and in every clip.
fn even_chain(nodes: &[Value], clips: &[Value], chain: &[usize]) -> bool {
    let rest_ok = chain.iter().all(|&k| {
        let n = &nodes[k];
        let f = |v: &Value, i: usize| v[i].as_f64().unwrap_or(0.0);
        let (sx, sy) = (f(&n["scale"], 0), f(&n["scale"], 1));
        f(&n["rot"], 2).abs() < 1e-6 && sx > 0.0 && (sx - sy).abs() < 1e-6
    });
    rest_ok
        && clips.iter().all(|c| {
            let tracks: Vec<&Value> = c["tracks"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|t| {
                    t["node"]
                        .as_u64()
                        .is_some_and(|n| chain.contains(&(n as usize)))
                })
                .collect();
            let keys = |n: &Value, prop: &str| {
                tracks
                    .iter()
                    .find(|t| &t["node"] == n && t["prop"] == prop)
                    .map(|t| t["keys"].clone())
            };
            tracks.iter().all(|t| {
                let prop = t["prop"].as_str().unwrap_or("");
                if prop.starts_with("rot") || prop.contains("uler") {
                    return false;
                }
                if prop != "localScale.x" && prop != "localScale.y" {
                    return true;
                }
                let positive = t["keys"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .all(|k| k[1].as_f64().is_some_and(|v| v > 0.0));
                positive && keys(&t["node"], "localScale.x") == keys(&t["node"], "localScale.y")
            })
        })
}

/// The CanvasGroup the engine reads on `go`: its group walk and a clip's binding both take the first in `m_Component` order.
fn first_group<'a>(
    objects: &Objects,
    go: i64,
    mut list: Vec<(i64, &'a Value)>,
) -> Option<&'a Value> {
    let order: Vec<i64> = objects
        .get(&go)
        .and_then(|(_, g)| g.get("m_Component"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|c| c.get("component").and_then(get_path_id))
        .collect();
    list.sort_by_key(|&(pid, _)| {
        (
            order.iter().position(|&p| p == pid).unwrap_or(usize::MAX),
            pid,
        )
    });
    list.first().map(|&(_, v)| v)
}

/// The doc node of `go`, or of its nearest RectTransform ancestor.
fn node_at_or_above(objects: &Objects, node_of_go: &HashMap<i64, usize>, go: i64) -> Option<usize> {
    let mut at = go;
    for _ in 0..256 {
        if let Some(&n) = node_of_go.get(&at) {
            return Some(n);
        }
        let tf = objects
            .values()
            .find(|(c, v)| matches!(c, 4 | 224) && go_of(v) == at)?;
        let father =
            tf.1.get("m_Father")
                .and_then(get_path_id)
                .filter(|&f| f != 0)?;
        at = go_of(&objects.get(&father)?.1);
    }
    None
}

/// Each node's rest pivot in its parent's rect, origin at the parent's pivot, the root in the reference canvas.
/// A build keeps `m_AnchoredPosition` but may leave `m_LocalPosition` stale; the canvas places by the anchors.
#[must_use]
pub fn rest_local_positions(nodes: &[Value]) -> Vec<[f64; 2]> {
    let mut rects: Vec<[f64; 4]> = Vec::with_capacity(nodes.len());
    let mut out = Vec::with_capacity(nodes.len());
    for n in nodes {
        let pr = n["parent"]
            .as_u64()
            .and_then(|p| rects.get(p as usize).copied())
            .unwrap_or([
                -REFERENCE[0] / 2.0,
                -REFERENCE[1] / 2.0,
                REFERENCE[0],
                REFERENCE[1],
            ]);
        let f = |k: &str, i: usize| n[k][i].as_f64().unwrap_or(0.0);
        let axis = |i: usize| {
            let a0 = pr[i] + f("anchorMin", i) * pr[i + 2];
            let a1 = pr[i] + f("anchorMax", i) * pr[i + 2];
            let size = a1 - a0 + f("sizeDelta", i);
            (
                a0 + (a1 - a0) * f("pivot", i) + f("anchoredPosition", i),
                size,
            )
        };
        let ((x, w), (y, h)) = (axis(0), axis(1));
        rects.push([-f("pivot", 0) * w, -f("pivot", 1) * h, w, h]);
        out.push([x, y]);
    }
    out
}

/// Fatherless RectTransform roots, by path id.
#[must_use]
pub fn ui_roots(objects: &Objects) -> Vec<i64> {
    let mut roots: Vec<i64> = objects
        .values()
        .filter(|(c, v)| *c == 224 && v.get("m_Father").and_then(get_path_id).unwrap_or(0) == 0)
        .map(|(_, v)| go_of(v))
        .collect();
    roots.sort_unstable();
    roots
}

/// The `[ui].json` document for the prefab under `root_go`; textures land in `tex_dir`, named relative as `tex_rel/<i>.png`.
#[must_use]
pub fn build_ui(
    objects: &Objects,
    resources: &HashMap<String, Vec<u8>>,
    root_go: i64,
    tex_dir: &Path,
    tex_rel: &str,
) -> (Value, UiSummary) {
    let mut summary = UiSummary::default();
    let mut un = UiUnhonoured::default();
    let rects = rect_tree(objects, root_go);
    let mut behaviours: HashMap<i64, Vec<(&'static str, &Value)>> = HashMap::new();
    let mut group_lists: HashMap<i64, Vec<(i64, &Value)>> = HashMap::new();
    let mut animations: HashMap<i64, &Value> = HashMap::new();
    for (pid, (cid, v)) in objects {
        match cid {
            114 => behaviours
                .entry(go_of(v))
                .or_default()
                .push((behaviour_kind(v), v)),
            225 => group_lists.entry(go_of(v)).or_default().push((*pid, v)),
            111 => {
                animations.insert(go_of(v), v);
            }
            _ => {}
        }
    }
    let groups: HashMap<i64, &Value> = group_lists
        .into_iter()
        .filter_map(|(go, list)| Some((go, first_group(objects, go, list)?)))
        .collect();
    let mut pool = Pool {
        objects,
        resources,
        dir: tex_dir.to_path_buf(),
        rel: tex_rel.to_string(),
        index: HashMap::new(),
        names: Vec::new(),
        sizes: Vec::new(),
        wraps: Vec::new(),
    };
    let mut nodes = Vec::new();
    let mut omit: BTreeMap<usize, &'static str> = BTreeMap::new();
    let mut uiparticles: Vec<(usize, i64, &Value, bool)> = Vec::new();
    for r in &rects {
        let v = &r.v;
        let active = objects
            .get(&r.go)
            .and_then(|(_, g)| flag(g.get("m_IsActive")))
            .unwrap_or(true);
        let rot = v.get("m_LocalRotation");
        let sc = v.get("m_LocalScale");
        let mut node = json!({
            "name": r.name,
            "parent": r.parent,
            "active": active,
            "anchorMin": v2(v.get("m_AnchorMin"), 0.5),
            "anchorMax": v2(v.get("m_AnchorMax"), 0.5),
            "pivot": v2(v.get("m_Pivot"), 0.5),
            "sizeDelta": v2(v.get("m_SizeDelta"), 0.0),
            "anchoredPosition": v2(v.get("m_AnchoredPosition"), 0.0),
            "scale": [num(sc, "x", 1.0), num(sc, "y", 1.0), num(sc, "z", 1.0)],
            "rot": [num(rot, "x", 0.0), num(rot, "y", 0.0), num(rot, "z", 0.0), num(rot, "w", 1.0)],
        });
        if num(v.get("m_LocalPosition"), "z", 0.0).abs() > 1e-6 {
            node["z"] = json!(num(v.get("m_LocalPosition"), "z", 0.0));
        }
        if let Some(g) = groups.get(&r.go)
            && flag(g.get("m_Enabled")).unwrap_or(true)
        {
            let alpha = g.get("m_Alpha").and_then(Value::as_f64);
            if !alpha.is_some_and(|a| (0.0..=1.0).contains(&a)) {
                un.add("CanvasGroup alpha outside [0, 1]", &r.name);
                omit.entry(nodes.len()).or_insert(GROUP_ALPHA_NEED);
            }
            node["alpha"] = json!(alpha.unwrap_or(1.0));
            if flag(g.get("m_IgnoreParentGroups")) == Some(true) {
                node["ignoreParentGroups"] = json!(true);
            }
        }
        for &(kind, b) in behaviours.get(&r.go).map_or(&[][..], Vec::as_slice) {
            let enabled = flag(b.get("m_Enabled")).unwrap_or(true);
            match kind {
                "RectMask2D" if enabled => {
                    let p = b.get("m_Padding");
                    node["clip"] = json!({
                        "padding": [num(p, "x", 0.0), num(p, "y", 0.0), num(p, "z", 0.0), num(p, "w", 0.0)],
                        "softness": v2(b.get("m_Softness"), 0.0),
                    });
                }
                "Image" | "RawImage" => {
                    summary.graphics += 1;
                    let mut g = json!({
                        "kind": if kind == "Image" { "image" } else { "rawImage" },
                        "enabled": enabled,
                        "color": color(b.get("m_Color")),
                        "maskable": flag(b.get("m_Maskable")).unwrap_or(true),
                    });
                    let mut need = None;
                    let mut own = None;
                    if kind == "Image" {
                        let ty = b.get("m_Type").and_then(Value::as_i64).unwrap_or(0);
                        let aspect = flag(b.get("m_PreserveAspect")).unwrap_or(false);
                        g["type"] = json!(ty);
                        g["preserveAspect"] = json!(aspect);
                        g["fillCenter"] = json!(flag(b.get("m_FillCenter")).unwrap_or(true));
                        g["ppuMultiplier"] = json!(num(Some(b), "m_PixelsPerUnitMultiplier", 1.0));
                        let sprite_mesh = flag(b.get("m_UseSpriteMesh")) == Some(true);
                        if sprite_mesh {
                            un.add("sprite mesh", &r.name);
                        }
                        let sp = b.get("m_Sprite").and_then(get_path_id).filter(|&p| p != 0);
                        g["sprite"] = sp.map_or(Value::Null, |p| {
                            sprite_json(objects, &mut pool, p, &r.name, &mut un)
                        });
                        let trimmed = g["sprite"]["padding"]
                            .as_array()
                            .is_some_and(|a| a.iter().any(|v| v.as_f64() != Some(0.0)));
                        let typed = ty > 1 || (ty == 1 && trimmed);
                        if typed {
                            un.add("image type", format!("{}:{ty}", r.name));
                        }
                        if typed || aspect || sprite_mesh {
                            need = Some(IMAGE_TYPE_NEED);
                        }
                        if let Some(p) = sp {
                            match sprite_texture(objects, p) {
                                Some(t) if !g["sprite"].is_null() => own = Some(t),
                                _ => need = need.or(Some(IMAGE_TEXTURE_NEED)),
                            }
                        }
                    } else {
                        let tp = b.get("m_Texture").and_then(get_path_id).filter(|&p| p != 0);
                        g["tex"] = json!(tp.and_then(|p| pool.get(p, 0)));
                        if tp.is_some() && g["tex"].is_null() {
                            need = Some(IMAGE_TEXTURE_NEED);
                        }
                        own = tp;
                        let uv = b.get("m_UVRect");
                        g["uvRect"] = json!([
                            num(uv, "x", 0.0),
                            num(uv, "y", 0.0),
                            num(uv, "width", 1.0),
                            num(uv, "height", 1.0)
                        ]);
                    }
                    let mp = b
                        .get("m_Material")
                        .and_then(get_path_id)
                        .filter(|&p| p != 0);
                    g["material"] = mp.map_or(Value::Null, |p| {
                        material_json(objects, &mut pool, p, &r.name, &mut un)
                    });
                    let sample_add =
                        g["material"].is_null() || g["material"]["shader"] == "UI/Default";
                    let need = need
                        .or_else(|| {
                            let main = main_texture_pid(objects, own, mp);
                            main_texture_need(objects, main, sample_add)
                        })
                        .or_else(|| mp.and_then(|p| graphic_material_need(objects, p)));
                    node["graphic"] = g;
                    if let Some(need) = need {
                        hold_graphic(&mut node, need);
                    }
                }
                "UIParticle" => uiparticles.push((nodes.len(), r.go, b, enabled)),
                "SkeletonGraphic" => {
                    let blend = objects
                        .get(&b.get("m_Material").and_then(get_path_id).unwrap_or(0))
                        .and_then(|(_, m)| {
                            let shader = m.get("_shaderName").and_then(Value::as_str)?;
                            material_blend(UI_SHADER_STATES.get_or_init(StateMap::new), shader, m)
                        });
                    let files = super::avg_skeleton::SkeletonFiles {
                        dir: tex_dir,
                        rel: tex_rel,
                        stem: format!("skel{}", nodes.len()),
                    };
                    let mut page = |pid: i64| pool.get(pid, 0).map(|i| (i, pool.sizes[i]));
                    match super::avg_skeleton::skeleton_json(objects, b, blend, &mut page, &files) {
                        Ok(s) => {
                            summary.graphics += 1;
                            node["skeleton"] = s;
                        }
                        Err(why) => un.add(kind, format!("{}: {why}", r.name)),
                    }
                }
                "Mask" | "Text" | "TMP" => {
                    if kind == "Mask" && enabled {
                        omit.entry(nodes.len()).or_insert(MASK_NEED);
                    }
                    un.add(kind, r.name.clone());
                }
                _ => {}
            }
        }
        nodes.push(node);
    }
    summary.nodes = nodes.len();
    let mut clips = Vec::new();
    let mut hold: PrefabHold = None;
    let canvas_gos: HashSet<i64> = objects
        .values()
        .filter(|(c, _)| *c == 223)
        .map(|(_, v)| go_of(v))
        .collect();
    for r in rects.iter().filter(|r| canvas_gos.contains(&r.go)) {
        un.add("Canvas", &r.name);
        hold.get_or_insert((NESTED_CANVAS_NEED, format!("Canvas on {}", r.name)));
    }
    let mut clip_index: HashMap<(i64, String), usize> = HashMap::new();
    let mut entries = Vec::new();
    let mut autoplay = Vec::new();
    let node_of_go: HashMap<i64, usize> =
        rects.iter().enumerate().map(|(i, r)| (r.go, i)).collect();
    let mut anim_gos: Vec<i64> = animations
        .keys()
        .copied()
        .filter(|g| node_of_go.contains_key(g))
        .collect();
    anim_gos.sort_by_key(|g| node_of_go[g]);
    for go in &anim_gos {
        let anim = animations[go];
        let base = node_of_go[go];
        for cp in anim
            .get("m_Animations")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(get_path_id)
        {
            if let Some((74, clip)) = objects.get(&cp) {
                let wrap = anim.get("m_WrapMode").and_then(Value::as_i64).unwrap_or(0);
                let (cj, held) = clip_json(
                    clip,
                    &rects,
                    base,
                    (&behaviours, &groups),
                    wrap,
                    &mut un,
                    &mut omit,
                );
                hold = hold.or(held);
                clip_index.insert(
                    (*go, cj["name"].as_str().unwrap_or("").to_string()),
                    clips.len(),
                );
                clips.push(cj);
            }
        }
    }
    for go in &anim_gos {
        let anim = animations[go];
        if flag(anim.get("m_PlayAutomatically")) != Some(true)
            || flag(anim.get("m_Enabled")) == Some(false)
        {
            continue;
        }
        let base = node_of_go[go];
        let default = anim
            .get("m_Animation")
            .and_then(get_path_id)
            .and_then(|p| objects.get(&p))
            .and_then(|(_, c)| c.get("m_Name"))
            .and_then(Value::as_str)
            .and_then(|n| clip_index.get(&(*go, n.to_string())).copied());
        let Some(c) = default else {
            continue;
        };
        let looped = matches!(clips[c]["wrap"].as_i64(), Some(2 | 4));
        let culled = anim
            .get("m_CullingType")
            .and_then(Value::as_i64)
            .unwrap_or(0)
            != 0
            || flag(anim.get("m_AnimatePhysics")) == Some(true);
        let shared = (0..clips.len()).any(|k| k != c && writes_overlap(&clips[c], &clips[k]));
        if !looped || culled || shared || toggled(&rects, &nodes, &clips, base) {
            un.add("autoplaying Animation", &rects[base].name);
            hold.get_or_insert((AUTOPLAY_NEED, rects[base].name.clone()));
            continue;
        }
        autoplay.push(json!({ "node": base, "clip": c }));
    }
    for (&i, &need) in &omit {
        nodes[i]["omit"] = json!(true);
        nodes[i]["held"] = json!(need);
    }
    let animated = animated_nodes(objects, &rects, &animations, &node_of_go);
    let rest_pos = rest_local_positions(&nodes);
    let sharing = |b: &Value| {
        (
            b.get("_meshSharing").and_then(Value::as_i64).unwrap_or(0),
            b.get("_groupId").and_then(Value::as_i64).unwrap_or(0),
        )
    };
    let mut group_members: HashMap<i64, usize> = HashMap::new();
    for &(_, _, b, _) in &uiparticles {
        let (mode, group) = sharing(b);
        if mode != 0 && group != 0 {
            *group_members.entry(group).or_default() += 1;
        }
    }
    for (i, go, b, enabled) in uiparticles {
        let systems: Vec<i64> = b
            .get("_particles")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(get_path_id)
            .filter(|&pid| pid != 0) // UIParticle.RefreshParticles skips a null entry and gives it no renderer
            .collect();
        let name = &rects[i].name;
        let (mode, group) = sharing(b);
        if enabled && mode != 0 && group != 0 {
            nodes[i]["meshShare"] = json!([mode, group]);
        }
        let chain: Vec<usize> = std::iter::successors(Some(i), |&k| rects[k].parent).collect();
        let below =
            |k: usize| std::iter::successors(rects[k].parent, |&p| rects[p].parent).any(|p| p == i);
        let masks: Vec<&Value> = chain.iter().filter_map(|&k| nodes[k].get("clip")).collect();
        let soft = masks.iter().any(|m| {
            m["softness"]
                .as_array()
                .into_iter()
                .flatten()
                .any(|v| v.as_f64().unwrap_or(0.0) != 0.0)
        });
        let tilted = |k: usize| {
            (0..2).any(|a| nodes[k]["rot"][a].as_f64().is_some_and(|q| q.abs() > 1e-6))
                || clips
                    .iter()
                    .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
                    .filter(|t| {
                        t["node"].as_u64() == Some(k as u64)
                            && matches!(t["prop"].as_str(), Some("rot.x" | "rot.y"))
                    })
                    .flat_map(|t| t["keys"].as_array().into_iter().flatten())
                    .any(|key| (1..4).any(|i| key[i].as_f64().is_some_and(|v| v.abs() > 1e-6)))
        };
        let blocked = if !enabled {
            Some("UIParticle disabled")
        } else if chain.iter().any(|&k| tilted(k)) {
            Some("billboards under a tilted node face the camera, not the node")
        } else if soft {
            Some("under a RectMask2D with softness")
        } else if animated.iter().any(|&k| below(k)) {
            Some("a clip drives a node below the UIParticle beyond activation")
        } else {
            None
        };
        if let Some(why) = blocked {
            let n = systems.len();
            un.add("UIParticle", format!("{name} ({n} systems): {why}"));
            continue;
        }
        let members = group_members.get(&group).copied().unwrap_or(0);
        let s3 = b.get("_scale3D");
        let scale3d = [num(s3, "x", 1.0), num(s3, "y", 1.0), num(s3, "z", 1.0)];
        let held = if !ui_mesh_sharing_drawn(mode, group, members) {
            Some((
                MESH_SHARING_NEED,
                format!("mesh sharing {mode}, group {group} of {members}"),
            ))
        } else if ui_scale_turn_held(&nodes, &clips, &chain) {
            Some((
                SCALE_TURN_NEED,
                "turned under a scale that is not one positive value".to_string(),
            ))
        } else if ui_scale_out_of_range(&nodes, &clips, &chain, scale3d) {
            Some((
                SCALE_RANGE_NEED,
                "a product of scales near zero or past single precision".to_string(),
            ))
        } else {
            None
        };
        if let Some((need, why)) = held {
            let n = systems.len();
            un.add("UIParticle", format!("{name} ({n} systems): {need}: {why}"));
            nodes[i]["held"] = json!(need);
            continue;
        }
        let outer: f64 = chain
            .iter()
            .map(|&k| {
                let s = &nodes[k]["scale"];
                let rest = s[0]
                    .as_f64()
                    .unwrap_or(1.0)
                    .abs()
                    .max(s[1].as_f64().unwrap_or(1.0).abs());
                clips
                    .iter()
                    .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
                    .filter(|t| {
                        t["node"].as_u64() == Some(k as u64)
                            && matches!(t["prop"].as_str(), Some("localScale.x" | "localScale.y"))
                    })
                    .flat_map(|t| t["keys"].as_array().into_iter().flatten())
                    .filter_map(|key| key[1].as_f64())
                    .fold(rest, |m, v| m.max(v.abs()))
            })
            .product();
        let rect_gos: Vec<i64> = rects.iter().map(|r| r.go).collect();
        let keyed_gos = depth_keyed(&clips, &rect_gos);
        let moved_gos = depth_moved(&clips, &rect_gos);
        let placed: HashMap<i64, [f64; 2]> = rects
            .iter()
            .zip(&rest_pos)
            .map(|(r, p)| (r.go, *p))
            .collect();
        let owners: HashMap<i64, usize> = systems
            .iter()
            .filter_map(|pid| objects.get(pid).map(|(_, v)| go_of(v)))
            .filter_map(|g| Some((g, node_at_or_above(objects, &node_of_go, g)?)))
            .collect();
        let set = super::avg_effect::export_ui_particles(
            objects,
            resources,
            go,
            &systems,
            scale3d,
            outer,
            &super::avg_effect::UiParticleFrame {
                clip_shaders: (!masks.is_empty())
                    .then(|| UI_CLIP_SHADERS.get_or_init(HashSet::new)),
                gravity_world: even_chain(&nodes, &clips, &chain),
                world_follow: !chain.iter().skip(1).any(|k| animated.contains(k)),
                owners: &owners,
                local_pos: &placed,
                ported_material: Some(particle_material_ported),
                planar: planar_chain(&nodes, &clips, &chain),
                depth_keyed: &keyed_gos,
                depth_moved: &moved_gos,
            },
            tex_dir,
            &format!("p{i}"),
        );
        for (sys, why) in &set.left_out {
            un.add("UIParticle system", format!("{name}/{sys}: {why}"));
        }
        if let Some(file) = set.file {
            nodes[i]["particles"] = json!({
                "file": format!("{tex_rel}/{file}"),
                "systems": set.drawn,
                "meshSharing": mode,
                "groupId": group,
                "scale3D": scale3d,
            });
            let materials: serde_json::Map<String, Value> = set
                .shaded
                .iter()
                .map(|&(k, m)| {
                    (
                        k.to_string(),
                        material_json(objects, &mut pool, m, name, &mut un),
                    )
                })
                .collect();
            if !materials.is_empty() {
                nodes[i]["particles"]["materials"] = Value::Object(materials);
            }
        }
    }
    if objects.values().any(|(c, _)| *c == 95) {
        un.add("Animator", "prefab");
    }
    for &(kind, b) in behaviours.get(&root_go).map_or(&[][..], Vec::as_slice) {
        if kind != "AVGAnimatedKV" {
            continue;
        }
        for e in b
            .get("_entries")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
        {
            let n = e.get("animationName").and_then(Value::as_str).unwrap_or("");
            let go = e
                .get("animationWrapper")
                .and_then(get_path_id)
                .and_then(|p| objects.get(&p))
                .map_or(root_go, |(_, w)| go_of(w));
            let clip = clip_index.get(&(go, n.to_string()));
            entries.push(json!(clip));
            if clip.is_none() {
                un.add("entry clip missing", n);
            }
        }
    }
    let sampled: BTreeSet<u64> = entries.iter().filter_map(Value::as_u64).collect();
    if sampled.len() > 1 {
        hold.get_or_insert((ENTRY_CLIPS_NEED, format!("{} entry clips", sampled.len())));
    }
    summary.clips = clips.len();
    summary.held = hold;
    summary.unhonoured = un.clone();
    let doc = json!({
        "version": 1,
        "name": rects.first().map_or("", |r| r.name.as_str()),
        "reference": REFERENCE,
        "textures": pool.names,
        "textureWrap": pool.wraps,
        "nodes": nodes,
        "clips": clips,
        "entries": entries,
        "autoplay": autoplay,
        "unhonoured": un.0,
    });
    (doc, summary)
}

/// Export the first UGUI root of a bundle as `<out>/<UI_ROOT>/<stem>/<stem>[ui].json`.
pub fn export_ui(
    objects: &Objects,
    resources: &HashMap<String, Vec<u8>>,
    out_root: &Path,
    stem: &str,
) -> UiSummary {
    let Some(&root) = ui_roots(objects).first() else {
        return UiSummary::default();
    };
    let tex_rel = format!("{stem}[ui]");
    let dir = out_root.join(UI_ROOT).join(stem);
    let stub = |probe: &Value, need: &str| {
        std::fs::create_dir_all(&dir).is_ok()
            && serde_json::to_string(&held_doc(&probe["name"], need, &ui_share_groups(probe)))
                .is_ok_and(|text| {
                    super::failures::write(dir.join(format!("{stem}[ui].json")), text).is_ok()
                })
    };
    let scratch =
        std::env::temp_dir().join(format!("avg_ui_withheld_{}_{stem}", std::process::id()));
    let (probe, mut held) = build_ui(objects, resources, root, &scratch, &tex_rel);
    let _ = std::fs::remove_dir_all(&scratch);
    let need = match (withheld(stem), &held.held) {
        (Some(why), _) => Some((PREFAB_NEED, why)),
        (None, Some((need, _))) => Some((*need, HELD_WHY)),
        (None, None) => None,
    };
    if let Some((need, why)) = need {
        held.withheld = Some(why);
        held.files = usize::from(stub(&probe, need));
        return held;
    }
    let (mut doc, mut summary) = build_ui(objects, resources, root, &dir.join(&tex_rel), &tex_rel);
    hold_stenciled_graphics(&mut doc);
    if std::fs::create_dir_all(&dir).is_ok()
        && let Ok(text) = serde_json::to_string(&doc)
        && super::failures::write(dir.join(format!("{stem}[ui].json")), text).is_ok()
    {
        summary.files = 1 + doc["textures"].as_array().map_or(0, Vec::len);
    }
    summary
}

/// Objects a prefab can reference across bundles: Materials, Texture2Ds and Sprites.
const LINKED: &[i32] = &[21, 28, 213];

struct DepFile {
    objects: HashMap<i64, (i32, Value)>,
    externals: Vec<String>,
    bundle: usize,
}

/// The dependency bundles a prefab's `m_FileID != 0` references point into, by CAB name.
#[derive(Default)]
pub struct UiDeps {
    files: HashMap<String, DepFile>,
    resources: Vec<HashMap<String, Vec<u8>>>,
}

impl UiDeps {
    /// Index every bundle in `files`, resolving material shader names through `shader_map`.
    #[must_use]
    pub fn build(files: &[PathBuf], shader_map: &super::shader_map::ShaderMap) -> Self {
        let mut deps = Self::default();
        for path in files {
            let Ok(bytes) = std::fs::read(path) else {
                continue;
            };
            let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
                continue;
            };
            let index = deps.resources.len();
            let mut resources = HashMap::new();
            for entry in &bundle.files {
                let leaf = entry.path.rsplit('/').next().unwrap_or(&entry.path);
                if leaf.ends_with(".resS") || leaf.ends_with(".resource") {
                    resources.insert(leaf.to_string(), entry.data.clone());
                    continue;
                }
                let Ok(sf) =
                    crate::unity::serialized_file::SerializedFile::parse(entry.data.clone())
                else {
                    continue;
                };
                let mut objects = HashMap::new();
                for obj in sf.objects.iter().filter(|o| LINKED.contains(&o.class_id)) {
                    let Ok(mut v) = crate::unity::object_reader::read_object(&sf, obj) else {
                        continue;
                    };
                    if obj.class_id == 21
                        && let Some((fid, pid)) = v.get("m_Shader").and_then(pptr_of)
                        && let Some(name) =
                            super::shader_map::resolve_shader(&sf.externals, fid, pid, shader_map)
                    {
                        v["_shaderName"] = Value::String(name.to_string());
                    }
                    objects.insert(obj.path_id, (obj.class_id, v));
                }
                let externals = sf
                    .externals
                    .iter()
                    .map(|e| e.cab_name().to_string())
                    .collect();
                deps.files.insert(
                    leaf.to_string(),
                    DepFile {
                        objects,
                        externals,
                        bundle: index,
                    },
                );
            }
            deps.resources.push(resources);
        }
        deps
    }

    /// Add one serialized file's objects under `cab`, with its dependency table and no resources.
    pub fn insert(&mut self, cab: &str, objects: Objects, externals: Vec<String>) {
        self.resources.push(HashMap::new());
        let bundle = self.resources.len() - 1;
        self.files.insert(
            cab.to_string(),
            DepFile {
                objects,
                externals,
                bundle,
            },
        );
    }

    #[must_use]
    pub fn len(&self) -> usize {
        self.files.len()
    }

    #[must_use]
    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }
}

fn pptr_of(v: &Value) -> Option<(i64, i64)> {
    let m = v.as_object()?;
    if m.len() != 2 {
        return None;
    }
    Some((m.get("m_FileID")?.as_i64()?, m.get("m_PathID")?.as_i64()?))
}

/// A path id for `(cab, pid)` that no object of the prefab uses.
fn fresh_pid(objects: &Objects, cab: &str, pid: i64) -> i64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in cab.bytes() {
        h = (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3);
    }
    let mut key = i64::from_ne_bytes(h.to_ne_bytes()) ^ pid;
    while key == 0 || objects.contains_key(&key) {
        key = key.wrapping_add(1);
    }
    key
}

struct Linker<'a> {
    deps: &'a UiDeps,
    done: HashMap<(String, i64), i64>,
}

impl Linker<'_> {
    fn import(&mut self, objects: &mut Objects, cab: &str, pid: i64) -> Option<i64> {
        if let Some(&k) = self.done.get(&(cab.to_string(), pid)) {
            return Some(k);
        }
        let deps = self.deps;
        let file = deps.files.get(cab)?;
        let (class, v) = file.objects.get(&pid)?;
        let key = fresh_pid(objects, cab, pid);
        self.done.insert((cab.to_string(), pid), key);
        objects.insert(key, (*class, Value::Null));
        let mut v = v.clone();
        self.rewrite(objects, &mut v, Some(cab), &file.externals);
        if *class == 28
            && let Ok(Some(tex)) =
                super::texture::decode_texture_object(&v, &deps.resources[file.bundle])
        {
            v["m_Width"] = json!(tex.width);
            v["m_Height"] = json!(tex.height);
            v["_decodedRGBA"] = json!(base64::Engine::encode(
                &base64::engine::general_purpose::STANDARD,
                &tex.rgba
            ));
        }
        objects.insert(key, (*class, v));
        Some(key)
    }

    /// Point every reference in `v` that resolves into a dependency at its imported copy;
    /// `own` is the CAB `v` was read from (`None` for the prefab, whose own references stay).
    fn rewrite(&mut self, objects: &mut Objects, v: &mut Value, own: Option<&str>, ext: &[String]) {
        if let Some((fid, pid)) = pptr_of(v) {
            let target = if fid == 0 {
                own.map(str::to_string)
            } else {
                usize::try_from(fid - 1)
                    .ok()
                    .and_then(|i| ext.get(i))
                    .cloned()
            };
            if pid != 0
                && let Some(t) = target
                && let Some(k) = self.import(objects, &t, pid)
            {
                *v = json!({ "m_FileID": 0, "m_PathID": k });
            }
            return;
        }
        match v {
            Value::Object(m) => {
                for x in m.values_mut() {
                    self.rewrite(objects, x, own, ext);
                }
            }
            Value::Array(a) => {
                for x in a {
                    self.rewrite(objects, x, own, ext);
                }
            }
            _ => {}
        }
    }
}

/// Copy every Material, Texture2D and Sprite the prefab references in another bundle into
/// `objects`, rewriting those references to the copies; `externals` is the prefab file's
/// dependency table in `m_FileID` order. Returns how many objects were copied.
pub fn link_externals(objects: &mut Objects, externals: &[String], deps: &UiDeps) -> usize {
    let mut linker = Linker {
        deps,
        done: HashMap::new(),
    };
    let mut pids: Vec<i64> = objects
        .iter()
        .filter(|(_, (c, _))| matches!(c, 21 | 114 | 213))
        .map(|(p, _)| *p)
        .collect();
    pids.sort_unstable();
    for pid in pids {
        let Some((class, mut v)) = objects.get(&pid).cloned() else {
            continue;
        };
        let before = v.clone();
        linker.rewrite(objects, &mut v, None, externals);
        if v != before {
            objects.insert(pid, (class, v));
        }
    }
    linker.done.len()
}
