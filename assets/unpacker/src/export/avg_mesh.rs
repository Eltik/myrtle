//! The mesh half of AVG effect prefabs: each `MeshRenderer` under a prefab root with its mesh,
//! material and shader family, the transforms above it, and the Animator controllers and clips
//! that move them, written as the `anim` block of the effect's `[particles].json`.

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde_json::{Value, json};

use super::spine::get_path_id;

type Objects = HashMap<i64, (i32, Value)>;

fn go_name(objects: &Objects, go: i64) -> String {
    objects
        .get(&go)
        .and_then(|(_, v)| v.get("m_Name"))
        .and_then(Value::as_str)
        .unwrap_or("?")
        .to_string()
}

fn go_of(v: &Value) -> i64 {
    v.get("m_GameObject").and_then(get_path_id).unwrap_or(0)
}

fn f(v: Option<&Value>, k: &str, d: f64) -> f64 {
    v.and_then(|v| v.get(k))
        .and_then(Value::as_f64)
        .unwrap_or(d)
}

fn flag(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        n => n.as_i64().map(|n| n != 0),
    }
}

/// One Transform below (and including) a prefab root, parents before children.
#[derive(Debug, Clone)]
pub struct Node {
    pub go: i64,
    pub name: String,
    pub parent: Option<usize>,
    pub pos: [f64; 3],
    pub rot: [f64; 4],
    pub scale: [f64; 3],
    pub active: bool,
    /// Place among its parent's children, as `m_Children` lists them.
    pub sibling: usize,
}

/// The Transform tree under `root_go`, breadth first so a parent always precedes its children.
#[must_use]
pub fn hierarchy(objects: &Objects, root_go: i64) -> Vec<Node> {
    let mut tf_of: HashMap<i64, (i64, &Value)> = HashMap::new();
    let mut children: HashMap<i64, Vec<i64>> = HashMap::new();
    for (pid, (cid, v)) in objects {
        if *cid != 4 {
            continue;
        }
        tf_of.insert(go_of(v), (*pid, v));
        if let Some(fa) = v.get("m_Father").and_then(get_path_id).filter(|&p| p != 0) {
            children.entry(fa).or_default().push(*pid);
        }
    }
    let go_by_tf: HashMap<i64, i64> = tf_of.iter().map(|(g, (t, _))| (*t, *g)).collect();
    for kids in children.values_mut() {
        kids.sort_unstable();
    }
    let Some(&(root_tf, _)) = tf_of.get(&root_go) else {
        return Vec::new();
    };
    let listed: HashMap<i64, usize> = objects
        .values()
        .filter(|(cid, _)| *cid == 4)
        .filter_map(|(_, v)| v.get("m_Children").and_then(Value::as_array))
        .flat_map(|kids| kids.iter().filter_map(get_path_id).enumerate())
        .map(|(i, tf)| (tf, i))
        .collect();
    let mut nodes: Vec<Node> = Vec::new();
    let mut queue = std::collections::VecDeque::from([(root_tf, None::<usize>)]);
    let mut seen = HashSet::new();
    while let Some((tf, parent)) = queue.pop_front() {
        if !seen.insert(tf) || nodes.len() > 4096 {
            continue;
        }
        let go = go_by_tf.get(&tf).copied().unwrap_or(0);
        let Some((_, v)) = tf_of.get(&go) else {
            continue;
        };
        let p = v.get("m_LocalPosition");
        let r = v.get("m_LocalRotation");
        let s = v.get("m_LocalScale");
        let active = objects
            .get(&go)
            .and_then(|(_, g)| flag(g.get("m_IsActive")))
            .unwrap_or(true);
        nodes.push(Node {
            go,
            name: go_name(objects, go),
            parent,
            pos: [f(p, "x", 0.0), f(p, "y", 0.0), f(p, "z", 0.0)],
            rot: [
                f(r, "x", 0.0),
                f(r, "y", 0.0),
                f(r, "z", 0.0),
                f(r, "w", 1.0),
            ],
            scale: [f(s, "x", 1.0), f(s, "y", 1.0), f(s, "z", 1.0)],
            active,
            sibling: listed.get(&tf).copied().unwrap_or(usize::MAX),
        });
        let me = nodes.len() - 1;
        for &k in children.get(&tf).map_or(&[][..], Vec::as_slice) {
            queue.push_back((k, Some(me)));
        }
    }
    nodes
}

/// Which `Torappu/Particles/...` program a material runs, read from its shader name. The pass
/// blend each fixes (`Blend SrcAlpha One` and the like) was read from the shader objects' pass
/// state; `None` there means the pass takes the factor from the material's `_SrcBlend` /
/// `_DstBlend`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Family {
    /// `Dissolve/Dissolve Add|AB[ Double| UVTween]`: `2 tint vc tex`, alpha times one or two
    /// dissolve masks.
    Dissolve {
        add: bool,
        double: bool,
        tween: bool,
    },
    /// `Additive` / `AlphaBlend`: `2 tint vc tex[channel]`.
    Plain { add: bool },
    /// `Ram/Disturb(CustomData)`: a ramp times the main texture, both warped by a disturb map,
    /// one dissolve mask; `Disturb/Disturb(CustomData)` is the same with a weight map and no ramp.
    /// `ui` is `UI/Ram/Disturb(CustomData)`: no channel selectors, the main warp always whole,
    /// and an alpha that is not doubled.
    Ram { weight: bool, ui: bool },
    /// `Dissolve/Dissolve(CustomData)`: the Ram program with no ramp and no warp, colour from
    /// `_MainColor`, the mask only under `_UseDissolveTex`.
    DissolveCd,
    /// `Disturb/Disturb Anchor` and `Disturb Origin`: the main texture warped by an anchored
    /// disturb sample, colour scaled by `_MainColor.a`.
    Anchor { origin: bool },
    /// `Disturb/Disturb GrabPass`: the camera target as it stands when the draw is reached, sampled at the pixel moved
    /// by a disturb map and a mask; it carries no main texture and no colour of its own.
    Grab,
}

impl Family {
    #[must_use]
    pub fn of(shader: &str) -> Option<Self> {
        let port = shader.rsplit('/').next().unwrap_or("");
        if shader.contains("/Dissolve/") {
            if port == "Dissolve(CustomData)" {
                return Some(Self::DissolveCd);
            }
            if port.contains("VertexColor")
                || port.contains("Cutout")
                || port.contains("CustomData")
            {
                return None;
            }
            let add = port.starts_with("Dissolve Add");
            let ab = port.starts_with("Dissolve AB");
            return (add || ab).then_some(Self::Dissolve {
                add,
                double: port.ends_with("Double"),
                tween: port.ends_with("UVTween"),
            });
        }
        if shader.ends_with("Particles/Ram/Disturb(CustomData)") {
            return Some(Self::Ram {
                weight: false,
                ui: false,
            });
        }
        if shader.ends_with("/UI/Ram/Disturb(CustomData)") {
            return Some(Self::Ram {
                weight: false,
                ui: true,
            });
        }
        if shader.ends_with("Particles/Disturb/Disturb(CustomData)") {
            return Some(Self::Ram {
                weight: true,
                ui: false,
            });
        }
        if port.starts_with("Disturb Anchor") {
            return Some(Self::Anchor { origin: false });
        }
        if port == "Disturb Origin" {
            return Some(Self::Anchor { origin: true });
        }
        if GRAB_PASS_SHADERS.contains(&shader) {
            return Some(Self::Grab);
        }
        match shader
            .strip_prefix("Torappu/Particles/")
            .or_else(|| shader.strip_prefix("Torappu/Particles-L2D/"))
        {
            Some("Additive") => Some(Self::Plain { add: true }),
            Some("AlphaBlend") => Some(Self::Plain { add: false }),
            _ => None,
        }
    }

    const fn name(self) -> &'static str {
        match self {
            Self::Dissolve { .. } => "dissolve",
            Self::Plain { .. } => "plain",
            Self::Ram { weight: false, .. } | Self::DissolveCd => "ram",
            Self::Ram { weight: true, .. } => "disturb",
            Self::Anchor { .. } => "anchor",
            Self::Grab => "grab",
        }
    }

    /// `[src, dst]` as Unity `BlendMode` values (1 One, 5 SrcAlpha, 10 OneMinusSrcAlpha).
    fn blend(self, mat: &Value) -> [i64; 2] {
        let prop = |k: &str, d: i64| {
            mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
                .and_then(Value::as_f64)
                .map_or(d, |v| v.round() as i64)
        };
        match self {
            Self::Dissolve { add, .. } | Self::Plain { add } => [5, if add { 1 } else { 10 }],
            Self::Ram { .. } | Self::DissolveCd => [5, prop("_DstBlend", 10)],
            Self::Anchor { .. } => [prop("_SrcBlend", 5), prop("_DstBlend", 10)],
            Self::Grab => GRAB_BLEND,
        }
    }
}

/// The shaders of the grab family, whose passes blend `One Zero`. Two shader objects share the name `Torappu/Particles/Disturb/Disturb GrabPass`, so the program is told by the object, see `grab_kind`.
pub const GRAB_PASS_SHADERS: [&str; 4] = [
    "Torappu/Particles/Disturb/Disturb GrabPass",
    "Torappu/Particles/Disturb/Disturb GrabPassOnce",
    "Torappu/Particles-L2D/Disturb/Disturb GrabPass",
    "Torappu/Particles-L2D/Disturb/Disturb GrabPassOnce",
];
pub const GRAB_BLEND: [i64; 2] = [1, 0];
/// Path ids in `[uc]shaders.ab` of the programs the stage draws: `texture(_DisturTex).xyw` moves the grab by `_Intensity` ("simple"), the named-grab `GrabPassOnce` with its direction modes, mask and scrolled noise ("once"), and `Particles-L2D/Disturb/Disturb GrabPass` ("l2d": the once fragment on a grab per draw, its centre `_DisturbCenter + _ParticleSystemPositionWS`, a Properties vector the material holds).
const GRAB_SIMPLE_PID: i64 = -1_758_258_675_629_777_672;
const GRAB_ONCE_PID: i64 = 4_399_242_718_276_132_190;
const GRAB_L2D_PID: i64 = 3_236_814_351_434_404_707;
/// A grab material on a program the stage does not draw: the other `GrabPass` objects.
pub const GRAB_PROGRAM_NEED: &str = "grabProgram";

/// The grab program a material runs, from the path id its `_shaderRef` carries.
#[must_use]
pub fn grab_kind(mat: &Value) -> Option<&'static str> {
    let pid: i64 = mat
        .get("_shaderRef")
        .and_then(Value::as_str)?
        .rsplit(':')
        .next()?
        .parse()
        .ok()?;
    match pid {
        GRAB_SIMPLE_PID => Some("simple"),
        GRAB_ONCE_PID => Some("once"),
        GRAB_L2D_PID => Some("l2d"),
        _ => None,
    }
}

/// The client program a material runs, what it reads and the keyword variants ported; an L2D spelling only where its text is the same.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MeshProgram {
    pub name: &'static str,
    pub values: &'static [&'static str],
    pub textures: &'static [&'static str],
    pub keywords: &'static [&'static str],
}

const RAM_SPEEDS: [&str; 6] = [
    "_MainUSpeed",
    "_MainVSpeed",
    "_DissolveUSpeed",
    "_DissolveVSpeed",
    "_DisturbUSpeed",
    "_DisturbVSpeed",
];

const fn mesh_program(
    name: &'static str,
    values: &'static [&'static str],
    textures: &'static [&'static str],
) -> MeshProgram {
    MeshProgram {
        name,
        values,
        textures,
        keywords: &[],
    }
}

#[must_use]
pub fn mesh_program_of(shader: &str) -> Option<MeshProgram> {
    let l2d = shader.starts_with("Torappu/Particles-L2D/");
    let program = shader
        .strip_prefix("Torappu/Particles/")
        .or_else(|| shader.strip_prefix("Torappu/Particles-L2D/"))
        .or_else(|| (shader == "Torappu/UI/Ram/Disturb(CustomData)").then_some("UI Ram"))?;
    Some(match program {
        "Additive" | "AlphaBlend" => {
            mesh_program("plain", &["_TintColor", "_MainTexChannel"], &["_MainTex"])
        }
        "Dissolve/Dissolve AB" | "Dissolve/Dissolve Add" => mesh_program(
            "dissolve",
            &["_TintColor", "_Amount", "_BorderWidth"],
            &["_MainTex", "_DissolveTex"],
        ),
        "Dissolve/Dissolve AB Double" | "Dissolve/Dissolve Add Double" => mesh_program(
            "dissolveDouble",
            &[
                "_TintColor",
                "_Amount_01",
                "_Amount_02",
                "_BorderWidth_01",
                "_BorderWidth_02",
            ],
            &["_MainTex", "_DissolveTex_01", "_DissolveTex_02"],
        ),
        "Dissolve/Dissolve AB UVTween" | "Dissolve/Dissolve Add UVTween" => mesh_program(
            "dissolveTween",
            &["_TintColor", "_Amount", "_BorderWidth", "_UVTween"],
            &["_MainTex", "_DissolveTex"],
        ),
        "Dissolve/Dissolve(CustomData)" if !l2d => mesh_program(
            "dissolveCd",
            &[
                "_MainColor",
                "_MainTexChannel",
                "_DissolvTexChannel",
                "_Opacity",
                "_UseDissolveTex",
                "_DissolveIntensity",
                "_BorderWidth",
                "_MainUSpeed",
                "_MainVSpeed",
                "_DissolveUSpeed",
                "_DissolveVSpeed",
            ],
            &["_MainTex", "_DissolveTex"],
        ),
        "Ram/Disturb(CustomData)" if !l2d => mesh_program(
            "ram",
            &[
                "_MainColor",
                "_Opacity",
                "_Amount",
                "_BorderWidth",
                "_IntensityU",
                "_IntensityV",
                "_DisturbInfluenceMainUV",
                "_DisturbInfluenceDissolveUV",
                "_MainTexChannel",
                "_DisturbTexChannel",
                "_DissolvTexChannel",
                "_RamTexChannel",
                RAM_SPEEDS[0],
                RAM_SPEEDS[1],
                RAM_SPEEDS[2],
                RAM_SPEEDS[3],
                RAM_SPEEDS[4],
                RAM_SPEEDS[5],
            ],
            &["_MainTex", "_DissolveTex", "_DisturbTex", "_RamTex"],
        ),
        "UI Ram" => mesh_program(
            "ramUi",
            &[
                "_MainColor",
                "_Opacity",
                "_Amount",
                "_BorderWidth",
                "_IntensityU",
                "_IntensityV",
                "_DisturbInfluenceDissolveUV",
                RAM_SPEEDS[0],
                RAM_SPEEDS[1],
                RAM_SPEEDS[2],
                RAM_SPEEDS[3],
                RAM_SPEEDS[4],
                RAM_SPEEDS[5],
            ],
            &["_MainTex", "_DissolveTex", "_DisturbTex", "_RamTex"],
        ),
        "Disturb/Disturb(CustomData)" if !l2d => mesh_program(
            "disturb",
            &[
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
                RAM_SPEEDS[0],
                RAM_SPEEDS[1],
                RAM_SPEEDS[2],
                RAM_SPEEDS[3],
                RAM_SPEEDS[4],
                RAM_SPEEDS[5],
            ],
            &["_MainTex", "_DissolveTex", "_DisturbTex", "_WeightTex"],
        ),
        "Disturb/Disturb Anchor"
        | "Disturb/Disturb Anchor (Add)"
        | "Disturb/Disturb Anchor (AlphaBlend)" => MeshProgram {
            name: "anchor",
            values: &[
                "_MainColor",
                "_MainColorACtrl",
                "_IntensityU",
                "_IntensityV",
                "_AnchorU",
                "_AnchorV",
                "_UVTween",
                "_ToggleUseDisturb2",
                "_ToggleUseDissolve",
            ],
            textures: &["_MainTex", "_DisturTex"],
            keywords: &["_WEIGHT_ON"],
        },
        "Disturb/Disturb GrabPass" | "Disturb/Disturb GrabPassOnce" => {
            mesh_program("grab", &[], &["_DisturTex", "_MaskTex"])
        }
        "Disturb/Disturb Origin" if !l2d => mesh_program(
            "origin",
            &["_MainColor", "_IntensityU", "_IntensityV"],
            &["_MainTex", "_DisturTex"],
        ),
        _ => return None,
    })
}

const ANCHOR_DISTURB2: (&[&str], &str) = (
    &[
        "_AnchorU_02",
        "_AnchorV_02",
        "_IntensityU_02",
        "_IntensityV_02",
    ],
    "_DisturTex_02",
);
const ANCHOR_DISSOLVE: (&[&str], &str) = (&["_Amount", "_BorderWidth"], "_DissolveTex");

/// `Disturb Anchor`'s toggles are `int` uniforms: a value that is not a whole number is held, as its conversion was not read.
fn anchor_toggle(mat: &Value, k: &str) -> Option<i64> {
    let v = mat_value(mat, k)?.as_f64()?;
    (v.fract() == 0.0 && v.abs() < 1e9).then_some(v as i64)
}

fn mat_value<'a>(mat: &'a Value, k: &str) -> Option<&'a Value> {
    mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
        .or_else(|| mat.pointer(&format!("/m_SavedProperties/m_Ints/{k}")))
}

/// A keyword beside the ported variants, a read value absent or no number (an `int` toggle: no whole number), a bound `_AlphaTex`,
/// or a UI Ram pass that masks a channel or tests the stencil.
#[must_use]
pub fn mesh_material_hold(mat: &Value, program: &MeshProgram) -> Option<&'static str> {
    let keywords = super::particles::material_keywords(mat);
    if keywords.iter().any(|k| !program.keywords.contains(k)) {
        return Some("materialVariant");
    }
    let saved = |part: &str, k: &str| mat.pointer(&format!("/m_SavedProperties/{part}/{k}"));
    let numbers =
        |v: &Value, keys: &[&str]| keys.iter().all(|k| v.get(*k).is_some_and(Value::is_number));
    let mut values: Vec<&str> = program.values.to_vec();
    let mut textures: Vec<&str> = program.textures.to_vec();
    if program.name == "anchor" {
        let (Some(disturb2), Some(dissolve)) = (
            anchor_toggle(mat, "_ToggleUseDisturb2"),
            anchor_toggle(mat, "_ToggleUseDissolve"),
        ) else {
            return Some("materialValue");
        };
        for (on, (more, tex)) in [
            (disturb2 > 0, ANCHOR_DISTURB2),
            (dissolve != 0, ANCHOR_DISSOLVE),
        ] {
            if on {
                values.extend_from_slice(more);
                textures.push(tex);
            }
        }
        if keywords.contains(&"_WEIGHT_ON") {
            textures.push("_WeightTex");
        }
    }
    let values_read = values.iter().all(|&k| {
        if let Some(c) = saved("m_Colors", k) {
            numbers(c, &["r", "g", "b", "a"])
        } else {
            mat_value(mat, k).is_some_and(Value::is_number)
        }
    });
    let tiling_read = textures.iter().all(|&k| {
        saved("m_TexEnvs", k).is_none_or(|env| {
            env.get("m_Scale").is_some_and(|s| numbers(s, &["x", "y"]))
                && env.get("m_Offset").is_some_and(|o| numbers(o, &["x", "y"]))
        })
    });
    if !values_read || !tiling_read {
        return Some("materialValue");
    }
    if saved("m_TexEnvs", "_AlphaTex")
        .and_then(|env| env.get("m_Texture"))
        .and_then(get_path_id)
        .is_some_and(|pid| pid != 0)
    {
        return Some("alphaTex");
    }
    let state = |k: &str, d: f64| mat_value(mat, k).map_or(Some(d), Value::as_f64);
    let writes_all = state("_ColorMask", 15.0) == Some(15.0)
        && state("_StencilComp", 8.0) == Some(8.0)
        && state("_StencilOp", 0.0) == Some(0.0);
    (program.name == "ramUi" && !writes_all).then_some("meshPassState")
}

/// The staged pass state's `[src, dst]` (`None` when unreadable), else the family's reading of the material.
fn pass_blend(mat: &Value, family: Family) -> Option<[i64; 2]> {
    match super::shader_map::material_draw(mat) {
        Some((_, blend)) => blend,
        None => Some(family.blend(mat)),
    }
}

pub const MESH_BLENDS: [[i64; 2]; 4] = [[5, 1], [5, 10], [1, 1], [1, 10]];

/// A renderer on a sorting layer other than the default, which the stage does not order by.
pub const SORTING_LAYER_NEED: &str = "sortingLayer";

fn sorting_layer_hold(renderer: &Value) -> Option<&'static str> {
    ["m_SortingLayerID", "m_SortingLayer"]
        .iter()
        .any(|k| renderer.get(*k).is_some_and(|v| v.as_i64() != Some(0)))
        .then_some(SORTING_LAYER_NEED)
}

fn mat_floats(mat: &Value) -> Option<&serde_json::Map<String, Value>> {
    mat.pointer("/m_SavedProperties/m_Floats")
        .and_then(Value::as_object)
}

fn mat_float(mat: &Value, k: &str, d: f64) -> f64 {
    mat_floats(mat)
        .and_then(|m| m.get(k))
        .and_then(Value::as_f64)
        .or_else(|| {
            mat.pointer(&format!("/m_SavedProperties/m_Ints/{k}"))
                .and_then(Value::as_f64)
        })
        .unwrap_or(d)
}

fn mat_color(mat: &Value, k: &str, d: [f64; 4]) -> [f64; 4] {
    let c = mat.pointer(&format!("/m_SavedProperties/m_Colors/{k}"));
    [
        f(c, "r", d[0]),
        f(c, "g", d[1]),
        f(c, "b", d[2]),
        f(c, "a", d[3]),
    ]
}

/// What a grab program reads, each property as the material holds it or as the program's shader declares it (`once` and `l2d`: `_DirMode` 3, `_DisturbDir` (1, 1, 1), `_DisturbCenter` (0.5, 0.5, 1), `_DisturbDirUV` (1, 1), `_DisturbCenterUV` (0.5, 0.5), `_MaskIntensity` 1, `_PolarRadius` 1, every other one 0, `l2d`'s `_ParticleSystemPositionWS` too). The `simple` program reads `_Intensity` alone.
#[must_use]
pub fn grab_values(mat: &Value, kind: &str) -> Value {
    if kind == "simple" {
        return json!({ "kind": kind, "intensity": mat_float(mat, "_Intensity", 0.0) });
    }
    let vec = |k: &str, d: [f64; 4]| mat_color(mat, k, d);
    let xyz = |k: &str, d: [f64; 3]| {
        let c = vec(k, [d[0], d[1], d[2], 0.0]);
        [c[0], c[1], c[2]]
    };
    let xy = |k: &str, d: [f64; 2]| {
        let c = vec(k, [d[0], d[1], 0.0, 0.0]);
        [c[0], c[1]]
    };
    let mut out = json!({
        "kind": kind,
        "intensity": mat_float(mat, "_Intensity", 0.0),
        "dirMode": mat_float(mat, "_DirMode", 3.0),
        "dir": xyz("_DisturbDir", [1.0, 1.0, 1.0]),
        "center": xyz("_DisturbCenter", [0.5, 0.5, 1.0]),
        "dirUV": xy("_DisturbDirUV", [1.0, 1.0]),
        "centerUV": xy("_DisturbCenterUV", [0.5, 0.5]),
        "invert": mat_float(mat, "_DisturbInvert", 0.0),
        "mask": mat_float(mat, "_Mask", 0.0),
        "maskIntensity": mat_float(mat, "_MaskIntensity", 1.0),
        "polar": mat_float(mat, "_PolarCoord", 0.0),
        "polarRadius": mat_float(mat, "_PolarRadius", 1.0),
        "showMask": mat_float(mat, "_ShowMask", 0.0),
        "showNoise": mat_float(mat, "_ShowNoise", 0.0),
        "maskSpeed": vec("_MaskSpeed", [0.0; 4]),
        "noiseSpeed": vec("_NoiseSpeed", [0.0; 4]),
    });
    if kind == "l2d" {
        out["posWS"] = json!(xyz("_ParticleSystemPositionWS", [0.0; 3]));
    }
    out
}

/// A texture slot: the texture's path id (when it is in this bundle) and its `_ST`.
fn slot(objects: &Objects, mat: &Value, k: &str) -> (Option<i64>, [f64; 4]) {
    let env = mat.pointer(&format!("/m_SavedProperties/m_TexEnvs/{k}"));
    let sc = env.and_then(|e| e.get("m_Scale"));
    let of = env.and_then(|e| e.get("m_Offset"));
    let pid = env
        .and_then(|e| e.get("m_Texture"))
        .and_then(get_path_id)
        .filter(|p| matches!(objects.get(p), Some((28, _))));
    (
        pid,
        [
            f(sc, "x", 1.0),
            f(sc, "y", 1.0),
            f(of, "x", 0.0),
            f(of, "y", 0.0),
        ],
    )
}

/// Textures written for the `anim` block, deduped by source path id.
pub struct TexturePool<'a> {
    objects: &'a Objects,
    resources: &'a HashMap<String, Vec<u8>>,
    tex_dir: &'a Path,
    dir: &'a Path,
    first_index: usize,
    index: HashMap<i64, usize>,
    pub names: Vec<String>,
    pub wrap: Vec<i64>,
    pub wrap_v: Vec<i64>,
    sampler: Vec<Option<&'static str>>,
}

impl<'a> TexturePool<'a> {
    #[must_use]
    pub fn new(
        objects: &'a Objects,
        resources: &'a HashMap<String, Vec<u8>>,
        tex_dir: &'a Path,
        dir: &'a Path,
        first_index: usize,
    ) -> Self {
        Self {
            objects,
            resources,
            tex_dir,
            dir,
            first_index,
            index: HashMap::new(),
            names: Vec::new(),
            wrap: Vec::new(),
            wrap_v: Vec::new(),
            sampler: Vec::new(),
        }
    }

    fn get(&mut self, pid: Option<i64>) -> Option<usize> {
        let pid = pid?;
        if let Some(&i) = self.index.get(&pid) {
            return Some(i);
        }
        let (_, val) = self.objects.get(&pid)?;
        let tex = super::texture::decode_texture_object(val, self.resources).ok()??;
        let i = self.names.len();
        let (rel, _) = super::spine::save_tex(
            self.tex_dir,
            self.dir,
            self.first_index + i,
            &tex.rgba,
            tex.width,
            tex.height,
        );
        self.names.push(rel);
        let wrap = |k: &str| {
            val.pointer(&format!("/m_TextureSettings/{k}"))
                .and_then(Value::as_i64)
        };
        let wrap_u = wrap("m_WrapU").unwrap_or(0);
        let wrap_v = wrap("m_WrapV").unwrap_or(wrap_u);
        self.wrap.push(wrap_u);
        self.wrap_v.push(wrap_v);
        let mips = val.get("m_MipCount").and_then(Value::as_i64).unwrap_or(1);
        let drawn_wrap = |w: i64| (0..=2).contains(&w);
        self.sampler.push(if mips != 1 {
            Some("textureMips")
        } else if wrap("m_Aniso").unwrap_or(1) > 1 {
            Some("textureAniso")
        } else if wrap("m_FilterMode").unwrap_or(1) == 0 {
            Some("textureFilter")
        } else if !drawn_wrap(wrap_u) || !drawn_wrap(wrap_v) {
            Some("textureWrap")
        } else {
            None
        });
        self.index.insert(pid, i);
        Some(i)
    }

    /// Its sampler's hold, or `wrapAxes` for split axes other than a main texture repeating U and clamping V.
    fn slot_hold(&self, i: usize, main: bool) -> Option<&'static str> {
        let own = self.sampler.get(i).copied().flatten();
        let (u, v) = (self.wrap.get(i)?, self.wrap_v.get(i)?);
        own.or_else(|| (u != v && !(main && (*u, *v) == (0, 1))).then_some("wrapAxes"))
    }
}

/// The UV-rotation behaviour's script, as `spine::uv_rotation_of_go` reads it.
const UV_ROTATION_SCRIPT: i64 = 7_163_214_010_000_414_217;

/// The `FxUVTweenerAdvance` and `FxUVTweener` scripts, as `avg_effect::uv_scroll` reads them.
const UV_SCROLL_SCRIPTS: [i64; 2] = [1_369_540_917_083_035_942, 568_963_171_123_803_239];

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

/// Whether a switched-on UV-rotation behaviour sits on this `GameObject`: it turns the program's rotation flag on.
fn uv_rotation_on(objects: &Objects, go: i64) -> bool {
    objects.values().any(|(cid, v)| {
        *cid == 114
            && v.get("m_Script").and_then(get_path_id) == Some(UV_ROTATION_SCRIPT)
            && go_of(v) == go
            && switched_on(v) != Some(false)
    })
}

/// The `mat` tiling key a scroll behaviour's map lands on in a program; `None` for a map it does not read.
fn scroll_key(program: &str, map: &str) -> Option<&'static str> {
    Some(match (program, map) {
        (_, "_MainTex") => "mainST",
        ("dissolveDouble", "_DissolveTex_01") => "dissST",
        ("dissolveDouble", "_DissolveTex_02") => "diss2ST",
        (
            "dissolve" | "dissolveTween" | "dissolveCd" | "ram" | "ramUi" | "disturb" | "anchor",
            "_DissolveTex",
        ) => "dissST",
        ("ram" | "ramUi" | "disturb", "_DisturbTex") | ("anchor" | "origin", "_DisturTex") => {
            "distST"
        }
        ("ram" | "ramUi", "_RamTex") | ("disturb" | "anchor", "_WeightTex") => "auxST",
        ("anchor", "_DisturTex_02") => "dist2ST",
        _ => return None,
    })
}

/// Each offset the scroll behaviour moves (main map first), or the hold: several movers, an unknown script, a shared material
/// without `keepInitOffset` or drawn by another renderer of the prefab, extra maps, an unread field, the main texture as second
/// map, or a late wake. A shared material's blocks carry `shared`: the scene's one managed copy keeps the offset between showings.
fn mesh_scroll(
    objects: &Objects,
    go: i64,
    mat: &Value,
    program: &str,
    late: bool,
) -> Result<Vec<Value>, &'static str> {
    const HELD: &str = super::avg_effect::UV_SCROLL_NEED;
    let movers: Vec<&Value> = objects
        .values()
        .filter(|(cid, v)| {
            *cid == 114 && go_of(v) == go && super::avg_effect::uv_scroll_moves(v, Some(mat))
        })
        .map(|(_, v)| v)
        .collect();
    if program == "grab" && !movers.is_empty() {
        return Err(HELD);
    }
    let [v] = movers.as_slice() else {
        return if movers.is_empty() {
            Ok(Vec::new())
        } else {
            Err(HELD)
        };
    };
    let script = v.get("m_Script").and_then(get_path_id);
    let advance = script == Some(UV_SCROLL_SCRIPTS[0]);
    if late || (!advance && script != Some(UV_SCROLL_SCRIPTS[1])) || switched_on(v) != Some(true) {
        return Err(HELD);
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
    let no_extra = v
        .get("extraMapSettings")
        .is_none_or(|x| x.as_array().is_some_and(Vec::is_empty));
    let keep = flag("keepInitOffset").ok_or(HELD)?;
    let shared = flag("useSharedMaterial").ok_or(HELD)?;
    if (shared && !(keep && super::avg_effect::material_alone(objects, Some(mat)))) || !no_extra {
        return Err(HELD);
    }
    let (repeat, stop_after) = if advance {
        let repeat = flag("tweenRepeat").ok_or(HELD)?;
        let stop = if repeat {
            Value::Null
        } else {
            json!(number("tweenAnmTime").ok_or(HELD)?)
        };
        (Some(repeat), stop)
    } else {
        (None, Value::Null)
    };
    let mut out = Vec::new();
    let main = [number("xspeed").ok_or(HELD)?, number("yspeed").ok_or(HELD)?];
    if main != [0.0, 0.0] {
        let fract = repeat.or_else(|| flag("protectMainUV")).ok_or(HELD)?;
        out.push(json!({ "key": "mainST", "speed": main, "fract": fract, "keep": keep, "stopAfter": stop_after }));
    }
    if flag("useSecondMap").ok_or(HELD)? {
        let second = [
            number("secondXSpeed").ok_or(HELD)?,
            number("secondYSpeed").ok_or(HELD)?,
        ];
        let name = v.get("secondMapName").and_then(Value::as_str).ok_or(HELD)?;
        if name == "_MainTex" {
            return Err(HELD);
        }
        if let Some(key) = scroll_key(program, name).filter(|_| second != [0.0, 0.0]) {
            let fract = repeat.or_else(|| flag("protectSecondUV")).ok_or(HELD)?;
            out.push(json!({ "key": key, "speed": second, "fract": fract, "keep": keep, "stopAfter": stop_after }));
        }
    }
    if shared {
        for b in &mut out {
            b["shared"] = json!(true);
        }
    }
    Ok(out)
}

/// Node `ni` or one above it starts inactive or under a switched-on `_delayTime` activator.
fn wakes_late(objects: &Objects, nodes: &[Node], ni: usize) -> bool {
    let mut at = Some(ni);
    while let Some(i) = at {
        let go = nodes[i].go;
        let activator = objects.values().any(|(cid, v)| {
            *cid == 114
                && go_of(v) == go
                && v.get("_delayTime").is_some()
                && switched_on(v) != Some(false)
        });
        if !nodes[i].active || activator {
            return true;
        }
        at = nodes[i].parent;
    }
    false
}

const fn prop_class(kind: u32) -> u8 {
    if kind <= super::anim::BINDING_KIND_VECTOR_MAX {
        0
    } else if kind == super::anim::BINDING_KIND_FLOAT {
        2
    } else {
        1
    }
}

/// Every property a material carries: tilings `<texture>_ST` (0), colours (1), floats (2).
fn material_prop_names(mat: &Value) -> Vec<(String, u8)> {
    let sp = mat.get("m_SavedProperties");
    let names = |part: &str| -> Vec<String> {
        sp.and_then(|p| p.get(part))
            .and_then(Value::as_object)
            .into_iter()
            .flat_map(|o| o.keys().cloned())
            .collect()
    };
    let mut out: Vec<(String, u8)> = names("m_TexEnvs")
        .into_iter()
        .map(|k| (format!("{k}_ST"), 0))
        .collect();
    out.extend(names("m_Colors").into_iter().map(|k| (k, 1)));
    out.extend(names("m_Floats").into_iter().map(|k| (k, 2)));
    out
}

/// A material property an Animator clip may drive, and the uniform it lands on.
struct PropTarget {
    name: String,
    key: &'static str,
    /// Component of `key` the property's component 0 lands on.
    offset: usize,
}

/// The `mat` block of a mesh and the properties a clip can reach on it.
fn material_block(
    objects: &Objects,
    mat: &Value,
    family: Family,
    pool: &mut TexturePool<'_>,
    go: i64,
) -> (Value, Vec<PropTarget>) {
    let mut props: Vec<PropTarget> = Vec::new();
    let mut add = |name: &str, key: &'static str, offset: usize| {
        props.push(PropTarget {
            name: name.to_string(),
            key,
            offset,
        });
    };
    let (main, main_st) = slot(objects, mat, "_MainTex");
    let main_tex = pool.get(main);
    add("_MainTex_ST", "mainST", 0);
    let ch = |k: &str| mat_float(mat, k, 0.0);
    let mut out = json!({
        "main": main_tex,
        "mainST": main_st,
        "mainCh": ch("_MainTexChannel"),
    });
    match family {
        Family::Dissolve { double, tween, .. } => {
            out["color"] = json!(mat_color(mat, "_TintColor", [0.5; 4]));
            add("_TintColor", "color", 0);
            let names: &[(&str, &str, &str)] = if double {
                &[
                    ("_DissolveTex_01", "_Amount_01", "_BorderWidth_01"),
                    ("_DissolveTex_02", "_Amount_02", "_BorderWidth_02"),
                ]
            } else {
                &[("_DissolveTex", "_Amount", "_BorderWidth")]
            };
            let keys: [(&'static str, &'static str, &'static str, &'static str); 2] = [
                ("diss", "dissST", "amount", "border"),
                ("diss2", "diss2ST", "amount2", "border2"),
            ];
            for (i, (t, a, b)) in names.iter().enumerate() {
                let (tex, st) = slot(objects, mat, t);
                let (kt, kst, ka, kb) = keys[i];
                out[kt] = json!(pool.get(tex));
                out[kst] = json!(st);
                out[ka] = json!(mat_float(mat, a, 0.5));
                out[kb] = json!(mat_float(mat, b, 0.1));
                add(&format!("{t}_ST"), kst, 0);
                add(a, ka, 0);
                add(b, kb, 0);
            }
            if tween {
                out["tween"] = json!(mat_color(mat, "_UVTween", [0.0; 4]));
                add("_UVTween", "tween", 0);
            }
        }
        Family::Plain { .. } => {
            out["color"] = json!(mat_color(mat, "_TintColor", [0.5; 4]));
            add("_TintColor", "color", 0);
        }
        Family::DissolveCd => {
            out["color"] = json!(mat_color(mat, "_MainColor", [1.0; 4]));
            add("_MainColor", "color", 0);
            let (diss, diss_st) = slot(objects, mat, "_DissolveTex");
            out["diss"] = json!(pool.get(diss));
            out["useDiss"] = json!(mat_float(mat, "_UseDissolveTex", 0.0));
            out["dissST"] = json!(diss_st);
            out["dissCh"] = json!(ch("_DissolvTexChannel"));
            out["amount"] = json!(mat_float(mat, "_DissolveIntensity", 0.5));
            out["border"] = json!(mat_float(mat, "_BorderWidth", 0.1));
            out["opacity"] = json!(mat_float(mat, "_Opacity", 1.0));
            out["intensity"] = json!([0.0, 0.0]);
            out["infMain"] = json!(1.0);
            out["infDiss"] = json!(0.0);
            out["speed"] = json!([
                mat_float(mat, "_MainUSpeed", 0.0),
                mat_float(mat, "_MainVSpeed", 0.0),
                mat_float(mat, "_DissolveUSpeed", 0.0),
                mat_float(mat, "_DissolveVSpeed", 0.0),
                0.0,
                0.0,
            ]);
            out["uvRot"] = json!([0.0, 0.0, 0.0, 0.0]);
            add("_DissolveTex_ST", "dissST", 0);
            add("_DissolveIntensity", "amount", 0);
            add("_BorderWidth", "border", 0);
            add("_Opacity", "opacity", 0);
        }
        Family::Ram { weight, ui } => {
            out["color"] = json!(mat_color(mat, "_MainColor", [0.5; 4]));
            add("_MainColor", "color", 0);
            let (ram, ram_st) = slot(objects, mat, if weight { "_WeightTex" } else { "_RamTex" });
            let (dist, dist_st) = slot(objects, mat, "_DisturbTex");
            let (diss, diss_st) = slot(objects, mat, "_DissolveTex");
            out["aux"] = json!(pool.get(ram));
            out["auxST"] = json!(ram_st);
            out["auxCh"] = json!(if weight { -1.0 } else { ch("_RamTexChannel") });
            out["dist"] = json!(pool.get(dist));
            out["distST"] = json!(dist_st);
            out["distCh"] = json!(ch("_DisturbTexChannel"));
            out["diss"] = json!(pool.get(diss));
            out["dissST"] = json!(diss_st);
            out["dissCh"] = json!(ch("_DissolvTexChannel"));
            out["amount"] = json!(mat_float(mat, "_Amount", 0.5));
            out["border"] = json!(mat_float(mat, "_BorderWidth", 0.1));
            out["opacity"] = json!(mat_float(mat, "_Opacity", 1.0));
            out["intensity"] = json!([
                mat_float(mat, "_IntensityU", 0.0),
                mat_float(mat, "_IntensityV", 0.0)
            ]);
            out["infMain"] = json!(if weight || ui {
                1.0
            } else {
                mat_float(mat, "_DisturbInfluenceMainUV", 1.0)
            });
            out["infDiss"] = json!(mat_float(mat, "_DisturbInfluenceDissolveUV", 0.0));
            out["speed"] = json!([
                mat_float(mat, "_MainUSpeed", 0.0),
                mat_float(mat, "_MainVSpeed", 0.0),
                mat_float(mat, "_DissolveUSpeed", 0.0),
                mat_float(mat, "_DissolveVSpeed", 0.0),
                mat_float(mat, "_DisturbUSpeed", 0.0),
                mat_float(mat, "_DisturbVSpeed", 0.0),
            ]);
            out["uvRot"] = json!(super::spine::uv_rotation_of_go(objects, go));
            out["uvRotOn"] = json!(uv_rotation_on(objects, go));
            add(
                if weight {
                    "_WeightTex_ST"
                } else {
                    "_RamTex_ST"
                },
                "auxST",
                0,
            );
            add("_DisturbTex_ST", "distST", 0);
            add("_DissolveTex_ST", "dissST", 0);
            add("_Amount", "amount", 0);
            add("_BorderWidth", "border", 0);
            add("_Opacity", "opacity", 0);
            add("_IntensityU", "intensity", 0);
            add("_IntensityV", "intensity", 1);
            if ui {
                for k in ["mainCh", "distCh", "dissCh", "auxCh"] {
                    out[k] = json!(0.0);
                }
                out["alphaGain"] = json!(1.0);
            }
        }
        Family::Anchor { origin } => {
            out["color"] = json!(mat_color(mat, "_MainColor", [0.5; 4]));
            add("_MainColor", "color", 0);
            let (dist, dist_st) = slot(objects, mat, "_DisturTex");
            out["dist"] = json!(pool.get(dist));
            out["distST"] = json!(dist_st);
            out["intensity"] = json!([
                mat_float(mat, "_IntensityU", 0.0),
                mat_float(mat, "_IntensityV", 0.0)
            ]);
            add("_DisturTex_ST", "distST", 0);
            add("_IntensityU", "intensity", 0);
            add("_IntensityV", "intensity", 1);
            if origin {
                out["anchor"] = json!([0.0, 0.0]);
                out["colorACtrl"] = json!(1.0);
            } else {
                out["anchor"] = json!([
                    mat_float(mat, "_AnchorU", 0.0),
                    mat_float(mat, "_AnchorV", 0.0)
                ]);
                out["colorACtrl"] = json!(mat_float(mat, "_MainColorACtrl", 0.0));
                out["tween"] = json!(mat_color(mat, "_UVTween", [0.0; 4]));
                add("_UVTween", "tween", 0);
                add("_MainColorACtrl", "colorACtrl", 0);
                if super::particles::material_keywords(mat).contains(&"_WEIGHT_ON") {
                    let (weight, weight_st) = slot(objects, mat, "_WeightTex");
                    out["aux"] = json!(pool.get(weight));
                    out["auxST"] = json!(weight_st);
                    out["weighted"] = json!(true);
                    add("_WeightTex_ST", "auxST", 0);
                }
                if anchor_toggle(mat, "_ToggleUseDisturb2").unwrap_or(0) > 0 {
                    let (d2, d2_st) = slot(objects, mat, "_DisturTex_02");
                    out["dist2"] = json!(pool.get(d2));
                    out["dist2ST"] = json!(d2_st);
                    out["anchor2"] = json!([
                        mat_float(mat, "_AnchorU_02", 0.0),
                        mat_float(mat, "_AnchorV_02", 0.0)
                    ]);
                    out["intensity2"] = json!([
                        mat_float(mat, "_IntensityU_02", 0.0),
                        mat_float(mat, "_IntensityV_02", 0.0)
                    ]);
                }
                if anchor_toggle(mat, "_ToggleUseDissolve").unwrap_or(0) != 0 {
                    let (diss, diss_st) = slot(objects, mat, "_DissolveTex");
                    out["diss"] = json!(pool.get(diss));
                    out["dissST"] = json!(diss_st);
                    out["amount"] = json!(mat_float(mat, "_Amount", 0.5));
                    out["border"] = json!(mat_float(mat, "_BorderWidth", 0.1));
                    add("_DissolveTex_ST", "dissST", 0);
                    add("_Amount", "amount", 0);
                    add("_BorderWidth", "border", 0);
                }
            }
        }
        Family::Grab => {
            let (dist, dist_st) = slot(objects, mat, "_DisturTex");
            let (mask, mask_st) = slot(objects, mat, "_MaskTex");
            out["dist"] = json!(pool.get(dist));
            out["distST"] = json!(dist_st);
            out["aux"] = json!(pool.get(mask));
            out["auxST"] = json!(mask_st);
            out["grab"] = grab_values(mat, grab_kind(mat).unwrap_or("simple"));
            add("_DisturTex_ST", "distST", 0);
            add("_MaskTex_ST", "auxST", 0);
        }
    }
    (out, props)
}

fn raw_curves(track: &mut Value, clip: &Value, first: usize, n: usize) {
    let raw: Vec<Value> = (first..first + n)
        .map(|i| match super::anim::decode_curve_raw(clip, i) {
            Some(Ok(segs)) => json!(segs),
            Some(Err(name)) => json!(name),
            None => Value::Null,
        })
        .collect();
    if let Some(name) = raw.iter().find_map(Value::as_str) {
        track["held"] = json!(name);
    } else {
        track["segs"] = json!(raw);
    }
}

/// The rotation order the reader turns an Euler curve by (Z, then X, then Y), as an Euler binding's `customType` names it.
const EULER_ORDER: i64 = 4;
pub const EULER_ORDER_NEED: &str = "eulerOrder";

fn round6(v: f64) -> f64 {
    (v * 1e6).round() / 1e6
}

/// Mecanim's state machine of one controller, as indices into its own clip list.
fn controller_json(
    objects: &Objects,
    ctrl: &Value,
    clip_index: &mut dyn FnMut(i64) -> Option<usize>,
) -> Value {
    let tos: HashMap<u64, String> = ctrl
        .get("m_TOS")
        .and_then(Value::as_object)
        .map(|m| {
            m.iter()
                .filter_map(|(k, v)| Some((k.parse().ok()?, v.as_str()?.to_string())))
                .collect()
        })
        .unwrap_or_default();
    let name = |id: Option<&Value>| {
        id.and_then(Value::as_u64)
            .and_then(|i| tos.get(&i).cloned())
            .unwrap_or_default()
    };
    let clips: Vec<Option<usize>> = ctrl
        .get("m_AnimationClips")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .map(|c| {
                    get_path_id(c)
                        .filter(|p| objects.contains_key(p))
                        .and_then(&mut *clip_index)
                })
                .collect()
        })
        .unwrap_or_default();
    let sm = ctrl.pointer("/m_Controller/m_StateMachineArray/0/data");
    let transitions = |arr: Option<&Value>| -> Vec<Value> {
        arr.and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|t| t.get("data"))
                    .map(|t| {
                        let conds: Vec<Value> = t
                            .get("m_ConditionConstantArray")
                            .and_then(Value::as_array)
                            .map(|cs| {
                                cs.iter()
                                    .filter_map(|c| c.get("data"))
                                    .map(|c| {
                                        json!({
                                            "param": name(c.get("m_EventID")),
                                            "mode": c.get("m_ConditionMode"),
                                            "threshold": c.get("m_EventThreshold"),
                                        })
                                    })
                                    .collect()
                            })
                            .unwrap_or_default();
                        json!({
                            "to": t.get("m_DestinationState"),
                            "conds": conds,
                            "hasExit": flag(t.get("m_HasExitTime")).unwrap_or(false),
                            "exitTime": t.get("m_ExitTime"),
                            "duration": t.get("m_TransitionDuration"),
                            "fixed": flag(t.get("m_HasFixedDuration")).unwrap_or(true),
                            "offset": t.get("m_TransitionOffset"),
                            "toSelf": flag(t.get("m_CanTransitionToSelf")).unwrap_or(false),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default()
    };
    let states: Vec<Value> = sm
        .and_then(|s| s.get("m_StateConstantArray"))
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|s| s.get("data"))
                .map(|s| {
                    let clip_id = s
                        .pointer("/m_BlendTreeConstantArray/0/data/m_NodeArray/0/data/m_ClipID")
                        .and_then(Value::as_u64);
                    let clip = clip_id
                        .and_then(|i| usize::try_from(i).ok())
                        .and_then(|i| clips.get(i).copied().flatten());
                    let mut state = json!({
                        "name": name(s.get("m_NameID")),
                        "clip": clip,
                        "loop": flag(s.get("m_Loop")).unwrap_or(false),
                        "speed": s.get("m_Speed"),
                        "transitions": transitions(s.get("m_TransitionConstantArray")),
                    });
                    if flag(s.get("m_WriteDefaultValues")) == Some(false) {
                        state["keeps"] = json!(true);
                    }
                    state
                })
                .collect()
        })
        .unwrap_or_default();
    let defaults = ctrl.pointer("/m_Controller/m_DefaultValues/data/m_BoolValues");
    let params: Vec<Value> = ctrl
        .pointer("/m_Controller/m_Values/data/m_ValueArray")
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .map(|p| {
                    let idx = p.get("m_Index").and_then(Value::as_u64).unwrap_or(0) as usize;
                    json!({
                        "name": name(p.get("m_ID")),
                        "type": p.get("m_Type"),
                        "default": defaults.and_then(|d| d.get(idx)).and_then(|v| flag(Some(v))).unwrap_or(false),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let mut out = json!({
        "default": sm.and_then(|s| s.get("m_DefaultState")),
        "states": states,
        "any": transitions(sm.and_then(|s| s.get("m_AnyStateTransitionConstantArray"))),
        "params": params,
    });
    if let Some(name) = controller_hold(ctrl, &out) {
        out["held"] = json!(name);
    }
    out
}

const BODY_MASK_ALL: [u64; 3] = [0xFFFF_FFFF, 0xFFFF_FFFF, 0x7_FFFF];

/// The first part of a controller the reader's state machine does not follow, by name.
fn controller_hold(ctrl: &Value, parsed: &Value) -> Option<&'static str> {
    let len = |p: &str| {
        ctrl.pointer(p)
            .and_then(Value::as_array)
            .map_or(0, Vec::len)
    };
    let sm = ctrl.pointer("/m_Controller/m_StateMachineArray/0/data");
    let arr = |v: Option<&Value>, k: &str| -> Vec<Value> {
        v.and_then(|v| v.get(k))
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|x| x.get("data")).cloned().collect())
            .unwrap_or_default()
    };
    let num = |v: &Value, k: &str| v.get(k).and_then(Value::as_f64).unwrap_or(0.0);
    let on = |v: &Value, k: &str| flag(v.get(k)).unwrap_or(false);
    let states = arr(sm, "m_StateConstantArray");
    let transitions: Vec<Value> = states
        .iter()
        .flat_map(|s| arr(Some(s), "m_TransitionConstantArray"))
        .collect();
    let param_type = |name: &str| {
        parsed["params"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|p| p["name"].as_str() == Some(name))
            .and_then(|p| p["type"].as_i64())
    };
    let conds = || {
        parsed["states"]
            .as_array()
            .into_iter()
            .flatten()
            .flat_map(|s| s["transitions"].as_array().into_iter().flatten())
            .flat_map(|t| t["conds"].as_array().into_iter().flatten())
    };
    let trees: Vec<Value> = states
        .iter()
        .flat_map(|s| arr(Some(s), "m_BlendTreeConstantArray"))
        .collect();
    let nodes: Vec<Value> = trees
        .iter()
        .flat_map(|t| arr(Some(t), "m_NodeArray"))
        .collect();
    let params = [
        "m_SpeedParamID",
        "m_MirrorParamID",
        "m_CycleOffsetParamID",
        "m_TimeParamID",
    ];
    let base = ctrl.pointer("/m_Controller/m_LayerArray/0/data");
    let word = |k: &str| {
        base.and_then(|l| l.pointer(&format!("/m_BodyMask/{k}")))
            .and_then(Value::as_u64)
    };
    let body_masked = base.and_then(|l| l.get("m_BodyMask")).is_some()
        && [word("word0"), word("word1"), word("word2")] != BODY_MASK_ALL.map(Some);
    let skeleton_masked = base
        .and_then(|l| l.pointer("/m_SkeletonMask/data/m_Data"))
        .and_then(Value::as_array)
        .is_some_and(|d| !d.is_empty());
    let checks: [(&'static str, bool); 11] = [
        (
            "ctrlBehaviour",
            ctrl.get("m_StateMachineBehaviours")
                .and_then(Value::as_array)
                .is_some_and(|b| !b.is_empty()),
        ),
        ("ctrlMask", body_masked || skeleton_masked),
        (
            "ctrlLayers",
            len("/m_Controller/m_LayerArray") > 1 || len("/m_Controller/m_StateMachineArray") > 1,
        ),
        (
            "ctrlAnyState",
            !arr(sm, "m_AnyStateTransitionConstantArray").is_empty(),
        ),
        (
            "ctrlSelector",
            transitions
                .iter()
                .any(|t| num(t, "m_DestinationState") >= 30000.0),
        ),
        (
            "ctrlParam",
            states
                .iter()
                .any(|s| params.iter().any(|k| num(s, k) != 0.0)),
        ),
        ("ctrlMirror", states.iter().any(|s| on(s, "m_Mirror"))),
        (
            "ctrlCycle",
            states.iter().any(|s| num(s, "m_CycleOffset") != 0.0),
        ),
        (
            "ctrlBlendTree",
            states
                .iter()
                .any(|s| arr(Some(s), "m_BlendTreeConstantArray").len() > 1)
                || trees.iter().any(|t| arr(Some(t), "m_NodeArray").len() != 1)
                || nodes.iter().any(|n| {
                    n.get("m_Duration").and_then(Value::as_f64).unwrap_or(1.0) != 1.0
                        || num(n, "m_CycleOffset") != 0.0
                        || on(n, "m_Mirror")
                }),
        ),
        (
            "ctrlInterrupt",
            transitions
                .iter()
                .any(|t| num(t, "m_InterruptionSource") != 0.0),
        ),
        (
            "ctrlCondition",
            conds().any(|c| {
                !matches!(c["mode"].as_i64(), Some(1 | 2))
                    || !matches!(param_type(c["param"].as_str().unwrap_or("")), Some(4 | 9))
            }),
        ),
    ];
    checks.iter().find(|(_, hit)| *hit).map(|(name, _)| *name)
}

/// Whether a cross-fade of this controller mixes two clips of which one turns a node.
fn blends_rotations(animator: &Value, clips: &[Value]) -> bool {
    let states = animator["states"].as_array().map_or(&[][..], Vec::as_slice);
    let clip_turns = |state: &Value| {
        state["clip"]
            .as_u64()
            .and_then(|c| clips.get(c as usize))
            .and_then(|c| c["tracks"].as_array())
            .map(|tracks| {
                tracks
                    .iter()
                    .any(|t| matches!(t["prop"].as_str(), Some("rot" | "euler")))
            })
    };
    let any_turns = states.iter().any(|s| clip_turns(s) == Some(true));
    let turns = |state: &Value| {
        let keeps = state["keeps"] == json!(true);
        match clip_turns(state) {
            Some(own) => Some(own || (keeps && any_turns)),
            None => keeps.then_some(any_turns),
        }
    };
    states.iter().any(|from| {
        from["transitions"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|t| {
                let to = t["to"].as_u64().and_then(|i| states.get(i as usize));
                t["duration"].as_f64().unwrap_or(0.0) > 0.0
                    && matches!(
                        (turns(from), to.and_then(turns)),
                        (Some(a), Some(b)) if a || b
                    )
            })
    })
}

/// Every path from any node down to another node of these prefabs (`a/b/c` from `a`), by CRC32:
/// a binding whose path is none of them names no node of the prefab.
fn node_paths(nodes: &[Node]) -> std::collections::HashSet<u32> {
    let mut out = std::collections::HashSet::new();
    for (i, n) in nodes.iter().enumerate() {
        let mut names = vec![n.name.as_str()];
        let mut cur = nodes[i].parent;
        while let Some(p) = cur {
            names.push(nodes[p].name.as_str());
            cur = nodes[p].parent;
        }
        names.reverse();
        for start in 0..names.len() {
            out.insert(super::avg_effect::crc32(
                names[start..].join("/").as_bytes(),
            ));
        }
    }
    out
}

/// The paths a clip binding can name relative to the Animator on `anchor`, by CRC32, and those among them that more than one node spells. Unity walks a path one name at a time and takes the first child of that name in sibling order, so a later twin and everything under it is never bound.
fn relative_paths(nodes: &[Node], anchor: usize) -> (HashMap<u32, usize>, HashSet<u32>) {
    let mut kids: HashMap<usize, Vec<usize>> = HashMap::new();
    for (i, n) in nodes.iter().enumerate() {
        if let Some(p) = n.parent {
            kids.entry(p).or_default().push(i);
        }
    }
    for list in kids.values_mut() {
        list.sort_by_key(|&i| nodes[i].sibling);
    }
    let mut out = HashMap::new();
    let mut twins = HashSet::new();
    out.insert(super::avg_effect::crc32(b""), anchor);
    let mut stack = vec![(anchor, String::new(), true)];
    while let Some((at, path, found)) = stack.pop() {
        let mut seen: HashSet<&str> = HashSet::new();
        for &k in kids.get(&at).map_or(&[][..], Vec::as_slice) {
            let name = nodes[k].name.as_str();
            let first = found && seen.insert(name);
            let p = if path.is_empty() {
                name.to_string()
            } else {
                format!("{path}/{name}")
            };
            let crc = super::avg_effect::crc32(p.as_bytes());
            if first {
                out.entry(crc).or_insert(k);
            } else {
                twins.insert(crc);
            }
            stack.push((k, p, first));
        }
    }
    (out, twins)
}

/// Whether a binding names a node property, a mesh's renderer, or one of its material's.
enum Target {
    Node(usize, &'static str),
    Renderer(usize, &'static str),
    Material(usize, &'static str, usize),
    /// A particle renderer's material colour: its node, the property, the component.
    System(usize, String, usize),
    /// A particle renderer's `_Amount`, by node.
    Amount(usize),
    /// A `ParticleSystem` property by its attribute path, on the systems of a node.
    Particle(usize, String),
}

/// The `ParticleSystem` attribute paths a clip may drive; any other is carried as `?<crc>` and holds its systems.
pub const PARTICLE_TRACKS: [&str; 13] = [
    "simulationSpeed",
    "InitialModule.startSize.scalar",
    "InitialModule.startSize.minScalar",
    "InitialModule.startLifetime.scalar",
    "InitialModule.startLifetime.minScalar",
    "InitialModule.startSpeed.scalar",
    "InitialModule.startSpeed.minScalar",
    "ShapeModule.radius.value",
    "ShapeModule.m_Scale.x",
    "ShapeModule.m_Scale.y",
    "ShapeModule.m_Scale.z",
    "EmissionModule.rateOverDistance.scalar",
    "NoiseModule.strength.scalar",
];

pub const AMOUNT_TOLERANCE: f64 = 1e-3;

/// The one tiling a clip may drive on a particle renderer's material.
pub const MAIN_ST: &str = "_MainTex_ST";

/// The exported systems a node's particle renderer draws, and its material's colours.
type NodeSystems = (Vec<usize>, Vec<(String, [f32; 4])>);

/// What [`export_anim`] counted and could not carry.
#[derive(Debug, Default, Clone)]
pub struct AnimSummary {
    pub meshes: usize,
    pub skipped_shaders: Vec<String>,
    /// Bindings no target here takes, by `typeID:customType`.
    pub dropped_bindings: std::collections::BTreeMap<String, usize>,
    pub clips: usize,
    pub animators: usize,
    /// The `nodes` index of each exported system's `GameObject`, in system order.
    pub system_nodes: Vec<Option<usize>>,
    /// `GameObject.m_IsActive` bindings no node takes: an activator the export cannot see.
    pub dropped_active: usize,
    /// Material properties a clip animates on a renderer the export carries no track for, by name
    /// (`?<crc>` when the material declares none matching).
    pub dropped_material_props: Vec<String>,
    /// Each dropped property with the node and `GameObject` of the renderer it sits on.
    pub dropped_material_targets: Vec<(String, usize, i64)>,
    /// A clip-written particle renderer property its trail's second material carries too, with node and `GameObject`.
    pub trail_material_targets: Vec<(String, usize, i64)>,
    pub undrawn_meshes: Vec<String>,
    pub held_renderers: Vec<String>,
    /// Bindings whose path more than one node spells: each binds the first in sibling order.
    pub twin_bindings: usize,
}

const UNITY_BUILTIN_QUAD_PATH_ID: i64 = 10210;
const UNITY_BUILTIN_PLANE_PATH_ID: i64 = 10209;

#[derive(Debug, PartialEq, Eq)]
pub enum MeshSource {
    Bundle(i64),
    BuiltinQuad,
    BuiltinPlane,
    OtherBuiltin(i64),
    Null,
}

/// The built-in `Plane`: 10 x 10 units in XZ, normal +Y, `uv = ((5 - x) / 10, (5 - z) / 10)`.
#[must_use]
pub fn builtin_plane() -> super::mesh::MeshData {
    let corners = [[-5.0f32, -5.0], [5.0, -5.0], [5.0, 5.0], [-5.0, 5.0]];
    super::mesh::MeshData {
        positions: corners.iter().map(|&[x, z]| [x, 0.0, z]).collect(),
        uvs: corners
            .iter()
            .map(|&[x, z]| [(5.0 - x) / 10.0, (5.0 - z) / 10.0])
            .collect(),
        uvs2: Vec::new(),
        colors: vec![[1.0; 4]; 4],
        indices: vec![0, 2, 1, 0, 3, 2],
    }
}

/// Each unbound texture property of `mat` with the shader's `m_DefTexture` name, which is what Unity samples for it.
#[must_use]
pub fn unbound_defaults(mat: &Value) -> Value {
    let shader = mat.get("_shaderName").and_then(Value::as_str).unwrap_or("");
    let envs = mat
        .pointer("/m_SavedProperties/m_TexEnvs")
        .and_then(Value::as_object);
    let mut out = serde_json::Map::new();
    for (k, e) in envs.into_iter().flatten() {
        if e.get("m_Texture").and_then(get_path_id).unwrap_or(0) == 0 {
            out.insert(
                k.clone(),
                json!(super::shader_map::shader_tex_default(shader, k)),
            );
        }
    }
    Value::Object(out)
}

/// A mesh's stored local box, centre then extent: what a mesh renderer's bounds are made from.
#[must_use]
pub fn local_aabb(mesh: &Value) -> Option<[f64; 6]> {
    let b = mesh.get("m_LocalAABB")?;
    let mut out = [0.0; 6];
    for (i, (part, axis)) in ["m_Center", "m_Extent"]
        .iter()
        .flat_map(|part| ["x", "y", "z"].map(|axis| (*part, axis)))
        .enumerate()
    {
        out[i] = b.get(part)?.get(axis)?.as_f64()?;
    }
    Some(out)
}

/// What a `MeshFilter.m_Mesh` reference points at; a missing filter is a null mesh.
#[must_use]
pub fn mesh_source(mesh_ref: Option<&Value>) -> MeshSource {
    let pid = mesh_ref.and_then(get_path_id).unwrap_or(0);
    let external = mesh_ref
        .and_then(|m| m.get("m_FileID"))
        .and_then(Value::as_i64)
        .is_some_and(|f| f != 0);
    match (external, pid) {
        (_, 0) => MeshSource::Null,
        (true, UNITY_BUILTIN_QUAD_PATH_ID) => MeshSource::BuiltinQuad,
        (true, UNITY_BUILTIN_PLANE_PATH_ID) => MeshSource::BuiltinPlane,
        (true, p) => MeshSource::OtherBuiltin(p),
        (false, p) => MeshSource::Bundle(p),
    }
}

/// The `anim` block for the prefabs under `roots`, or `None` when it has neither a drawable
/// mesh nor an Animator. Textures go into `tex_dir`/the pool beside `dir`, numbered from
/// `first_texture` when the pool is off so they never collide with the particles' own.
/// `root_relative` drops the root's own position, as the particles are rebased.
#[must_use]
pub fn export_anim(
    objects: &Objects,
    resources: &HashMap<String, Vec<u8>>,
    roots: &[i64],
    root_relative: bool,
    tex_dir: &Path,
    dir: &Path,
    first_texture: usize,
) -> (Option<Value>, AnimSummary) {
    export_anim_with_systems(
        objects,
        resources,
        roots,
        root_relative,
        tex_dir,
        dir,
        first_texture,
        &[],
    )
}

/// [`export_anim`], with `system_gos[i]` the `GameObject` of exported particle system `i`: a
/// clip binding a `ParticleSystemRenderer`'s material colour becomes a track on those systems,
/// keyed by the property and carrying its serialized value as `rest`.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn export_anim_with_systems(
    objects: &Objects,
    resources: &HashMap<String, Vec<u8>>,
    roots: &[i64],
    root_relative: bool,
    tex_dir: &Path,
    dir: &Path,
    first_texture: usize,
    system_gos: &[i64],
) -> (Option<Value>, AnimSummary) {
    let mut summary = AnimSummary::default();
    let mut nodes: Vec<Node> = Vec::new();
    for &root in roots {
        let base = nodes.len();
        let mut tree = hierarchy(objects, root);
        for n in &mut tree {
            n.parent = n.parent.map(|p| p + base);
        }
        if root_relative && let Some(r) = tree.first_mut() {
            r.pos = [0.0; 3];
        }
        nodes.extend(tree);
    }
    if nodes.is_empty() {
        return (None, summary);
    }
    let node_of: HashMap<i64, usize> = nodes.iter().enumerate().map(|(i, n)| (n.go, i)).collect();
    let by_go = |cid: i32| -> HashMap<i64, &Value> {
        objects
            .values()
            .filter(|(c, _)| *c == cid)
            .map(|(_, v)| (go_of(v), v))
            .collect()
    };
    let renderers = by_go(23);
    let scripted: std::collections::HashSet<i64> = objects
        .values()
        .filter(|(c, _)| *c == 114)
        .filter_map(|(_, v)| v.get("_meshRenderers").and_then(Value::as_array))
        .flatten()
        .filter_map(get_path_id)
        .filter_map(|p| {
            objects
                .get(&p)
                .filter(|(c, _)| *c == 23)
                .map(|(_, r)| go_of(r))
        })
        .collect();
    let filters = by_go(33);
    let animators = by_go(95);

    let mut pool = TexturePool::new(objects, resources, tex_dir, dir, first_texture);
    let mut meshes: Vec<Value> = Vec::new();
    let mut mesh_props: Vec<Vec<PropTarget>> = Vec::new();
    let mut mesh_of_node: HashMap<usize, usize> = HashMap::new();
    let mut shader_holds: Vec<usize> = Vec::new();
    let mut material_holds: Vec<usize> = Vec::new();
    for (ni, n) in nodes.iter().enumerate() {
        let Some(r) = renderers.get(&n.go) else {
            continue;
        };
        let listed = r.get("m_Materials").and_then(Value::as_array);
        let Some((_, mat)) = listed
            .and_then(|m| m.first())
            .and_then(get_path_id)
            .and_then(|p| objects.get(&p))
            .filter(|(c, _)| *c == 21)
        else {
            if listed.is_some_and(|m| !m.is_empty()) {
                material_holds.push(ni);
            }
            continue;
        };
        let shader = mat
            .get("_shaderName")
            .and_then(Value::as_str)
            .unwrap_or("?");
        let (Some(family), Some(program)) = (Family::of(shader), mesh_program_of(shader)) else {
            summary.skipped_shaders.push(shader.to_string());
            shader_holds.push(ni);
            continue;
        };
        let mesh_ref = filters.get(&n.go).and_then(|mf| mf.get("m_Mesh"));
        let data = match mesh_source(mesh_ref) {
            MeshSource::Bundle(p) => objects
                .get(&p)
                .filter(|(c, _)| *c == 43)
                .and_then(|(_, m)| super::mesh::parse_mesh(m, resources)),
            MeshSource::BuiltinQuad => None,
            MeshSource::BuiltinPlane => Some(builtin_plane()),
            MeshSource::Null | MeshSource::OtherBuiltin(_) => {
                summary.undrawn_meshes.push(n.name.clone());
                continue;
            }
        };
        let aabb = match mesh_source(mesh_ref) {
            MeshSource::Bundle(p) => objects.get(&p).and_then(|(_, m)| local_aabb(m)),
            MeshSource::BuiltinQuad => Some([0.0, 0.0, 0.0, 0.5, 0.5, 0.0]),
            MeshSource::BuiltinPlane => Some([0.0, 0.0, 0.0, 5.0, 0.0, 5.0]),
            MeshSource::Null | MeshSource::OtherBuiltin(_) => None,
        };
        let submeshes = match mesh_source(mesh_ref) {
            MeshSource::Bundle(p) => objects
                .get(&p)
                .and_then(|(_, m)| m.get("m_SubMeshes"))
                .and_then(Value::as_array)
                .filter(|s| {
                    s.iter()
                        .all(|m| m.get("topology").and_then(Value::as_i64).unwrap_or(0) == 0)
                })
                .map_or(0, Vec::len),
            _ => 1,
        };
        let builtin = data.is_none();
        let unsound = data.as_ref().is_some_and(|d| !d.sound());
        let data = data
            .filter(super::mesh::MeshData::sound)
            .unwrap_or_else(super::mesh::unit_quad);
        let (mut mat_json, props) = material_block(objects, mat, family, &mut pool, n.go);
        let unbound = mat
            .pointer("/m_SavedProperties/m_TexEnvs/_MainTex/m_Texture")
            .is_none_or(|t| get_path_id(t).unwrap_or(0) == 0);
        if scripted.contains(&n.go) && unbound {
            // `_GenImgEffect` puts the command's picture into this renderer's `mainTexture`.
            mat_json["mainFromCommand"] = json!(true);
        }
        let white = data
            .colors
            .iter()
            .all(|c| c.iter().all(|&v| (v - 1.0).abs() < 1e-6));
        let mut m = json!({
            "node": ni,
            "name": n.name,
            "sort": r.get("m_SortingOrder").and_then(Value::as_i64).unwrap_or(0),
            "queue": draw_queue(mat),
            "enabled": flag(r.get("m_Enabled")).unwrap_or(true),
            "family": family.name(),
            "program": program.name,
            "blend": pass_blend(mat, family).unwrap_or_else(|| family.blend(mat)),
            "pos": data.positions.iter().flat_map(|p| p.iter().map(|&v| round6(f64::from(v)))).collect::<Vec<_>>(),
            "uv": data.uvs.iter().flat_map(|p| p.iter().map(|&v| round6(f64::from(v)))).collect::<Vec<_>>(),
            "idx": data.indices,
            "mat": mat_json,
        });
        let cull = super::shader_map::material_cull(mat).filter(|c| *c != 0);
        if let Some(c) = cull {
            m["cull"] = json!(c);
        }
        if let Some(pass) = super::shader_map::material_pass(mat) {
            m["pass"] = pass.to_json();
        }
        if builtin {
            m["builtinQuad"] = json!(true);
        }
        if let Some(b) = aabb {
            m["aabb"] = json!(b);
        }
        let extra = extra_draws(r, submeshes);
        let scroll = mesh_scroll(
            objects,
            n.go,
            mat,
            program.name,
            wakes_late(objects, &nodes, ni),
        );
        let hold = if unsound {
            Some(MESH_DECODE_NEED)
        } else {
            cull_hold(cull, chain_mirrored(&nodes, ni))
                .or_else(|| draw_hold(&pool, r, mat, family, &program, &m["mat"]))
                .or_else(|| extra.err())
                .or_else(|| scroll.as_ref().err().copied())
        };
        if let Some(name) = hold {
            m["held"] = json!(name);
        }
        if let Ok(k @ 1..) = extra {
            m["extraDraws"] = json!(k);
        }
        if let Ok(blocks) = scroll
            && !blocks.is_empty()
        {
            m["scroll"] = json!(blocks);
        }
        if !white {
            m["col"] = json!(
                data.colors
                    .iter()
                    .flat_map(|c| c.iter().map(|&v| round6(f64::from(v))))
                    .collect::<Vec<_>>()
            );
        }
        super::avg_effect::draw_keys(&mut m, r, Some(mat));
        mesh_of_node.insert(ni, meshes.len());
        meshes.push(m);
        mesh_props.push(props);
    }

    let trails = by_go(96);
    let mut trail_holds: HashMap<i64, &'static str> = HashMap::new();
    for (ni, n) in nodes.iter().enumerate() {
        let Some(t) = trails.get(&n.go) else {
            continue;
        };
        if flag(t.get("m_Enabled")) == Some(false) {
            continue;
        }
        let mat = t
            .get("m_Materials")
            .and_then(Value::as_array)
            .and_then(|m| m.first())
            .and_then(get_path_id)
            .and_then(|p| objects.get(&p))
            .filter(|(c, _)| *c == 21)
            .map(|(_, m)| m);
        let shader = mat
            .and_then(|m| m.get("_shaderName"))
            .and_then(Value::as_str)
            .unwrap_or("");
        let family = Family::of(shader).zip(mesh_program_of(shader));
        let drawn = match (mat, family, trail_block(t)) {
            _ if mesh_of_node.contains_key(&ni) => Err(TRAIL_RENDERER_NEED),
            (None, _, _) => Err("trailRendererMaterial"),
            (_, None, _) => Err("trailRendererShader"),
            (_, _, Err(need)) => Err(need),
            (Some(mat), Some((family, program)), Ok(block)) => Ok((mat, family, program, block)),
        };
        let (mat, family, program, mut block) = match drawn {
            Ok(d) => d,
            Err(need) => {
                trail_holds.insert(n.go, need);
                continue;
            }
        };
        let (mut mat_json, props) = material_block(objects, mat, family, &mut pool, n.go);
        let moved = (!mesh_scroll(objects, n.go, mat, program.name, false)
            .is_ok_and(|b| b.is_empty()))
        .then_some(super::avg_effect::UV_SCROLL_NEED);
        let extra = extra_draws(t, 1);
        if let Some(need) = draw_hold(&pool, t, mat, family, &program, &mat_json)
            .or_else(|| extra.err())
            .or(moved)
        {
            trail_holds.insert(n.go, need);
            continue;
        }
        block["unit"] = json!(1.0 / super::avg_effect::SKELETON_SCALE);
        block["eye"] = json!(super::avg_effect::TRAIL_EYE_UNITS);
        mat_json["trailTime"] = json!(f(Some(t), "m_Time", 0.0));
        mat_json["trailWidth"] = json!(f(t.get("m_Parameters"), "widthMultiplier", 1.0));
        mesh_of_node.insert(ni, meshes.len());
        let mut trail = json!({
            "node": ni,
            "name": n.name,
            "sort": t.get("m_SortingOrder").and_then(Value::as_i64).unwrap_or(0),
            "queue": draw_queue(mat),
            "enabled": true,
            "family": family.name(),
            "program": program.name,
            "blend": pass_blend(mat, family).unwrap_or_else(|| family.blend(mat)),
            "pos": [],
            "uv": [],
            "idx": [],
            "mat": mat_json,
            "trail": block,
        });
        if let Ok(k @ 1..) = extra {
            trail["extraDraws"] = json!(k);
        }
        if let Some(pass) = super::shader_map::material_pass(mat) {
            trail["pass"] = pass.to_json();
        }
        super::avg_effect::draw_keys(&mut trail, t, Some(mat));
        meshes.push(trail);
        mesh_props.push(props);
    }

    let particle_renderers = by_go(199);
    let particle_systems = by_go(198);
    let mut systems_of_node: HashMap<usize, NodeSystems> = HashMap::new();
    let mut trail_props: HashMap<usize, Vec<(String, u8)>> = HashMap::new();
    for (ni, n) in nodes.iter().enumerate() {
        let sys: Vec<usize> = (0..system_gos.len())
            .filter(|&i| system_gos[i] == n.go)
            .collect();
        if sys.is_empty() {
            continue;
        }
        let slot_mat = |slot: usize| {
            particle_renderers
                .get(&n.go)
                .and_then(|r| r.get("m_Materials"))
                .and_then(Value::as_array)
                .and_then(|m| m.get(slot))
                .and_then(get_path_id)
                .and_then(|p| objects.get(&p))
                .filter(|(c, _)| *c == 21)
                .map(|(_, m)| m)
        };
        let trailed = particle_systems
            .get(&n.go)
            .and_then(|ps| ps.get("TrailModule"))
            .and_then(|t| flag(t.get("enabled")))
            == Some(true);
        if let Some(trail) = slot_mat(1).filter(|_| trailed) {
            trail_props.insert(ni, material_prop_names(trail));
        }
        let Some(mat) = slot_mat(0) else {
            continue;
        };
        let mut props = super::spine::material_color_props(mat).0;
        if let Some(env) = mat.pointer("/m_SavedProperties/m_TexEnvs/_MainTex") {
            let at = |k: &str| env.pointer(k).and_then(Value::as_f64).map(|v| v as f32);
            props.push((
                MAIN_ST.to_string(),
                [
                    at("/m_Scale/x").unwrap_or(1.0),
                    at("/m_Scale/y").unwrap_or(1.0),
                    at("/m_Offset/x").unwrap_or(0.0),
                    at("/m_Offset/y").unwrap_or(0.0),
                ],
            ));
        }
        systems_of_node.insert(ni, (sys, props));
    }

    let mut clip_pids: Vec<i64> = Vec::new();
    let mut clip_index_of: HashMap<i64, usize> = HashMap::new();
    let mut clip_anchor: Vec<usize> = Vec::new();
    let mut animator_json: Vec<Value> = Vec::new();
    let legacy = by_go(111);
    let unplayed = |ni: usize, need: &str| json!({ "node": ni, "enabled": true, "default": null, "states": [], "any": [], "params": [], "held": need });
    for (ni, n) in nodes.iter().enumerate() {
        if legacy
            .get(&n.go)
            .is_some_and(|l| flag(l.get("m_Enabled")) != Some(false))
        {
            animator_json.push(unplayed(ni, LEGACY_ANIMATION_NEED));
        }
        let Some(a) = animators.get(&n.go) else {
            continue;
        };
        let controller = a
            .get("m_Controller")
            .and_then(get_path_id)
            .and_then(|p| objects.get(&p));
        if matches!(controller, Some((221, _))) {
            animator_json.push(unplayed(ni, CTRL_OVERRIDE_NEED));
            continue;
        }
        let Some((_, ctrl)) = controller.filter(|(c, _)| *c == 91) else {
            continue;
        };
        let mut idx = |pid: i64| -> Option<usize> {
            if let Some(&i) = clip_index_of.get(&pid) {
                return Some(i);
            }
            matches!(objects.get(&pid), Some((74, _))).then(|| {
                clip_pids.push(pid);
                clip_anchor.push(ni);
                clip_index_of.insert(pid, clip_pids.len() - 1);
                clip_pids.len() - 1
            })
        };
        let mut c = controller_json(objects, ctrl, &mut idx);
        c["node"] = json!(ni);
        c["enabled"] = json!(flag(a.get("m_Enabled")).unwrap_or(true));
        let mode = |k: &str| a.get(k).and_then(Value::as_i64).unwrap_or(0);
        if c.get("held").is_none() {
            if mode("m_CullingMode") == 2 {
                c["held"] = json!("animatorCull");
            } else if mode("m_UpdateMode") != 0 {
                c["held"] = json!("animatorUpdate");
            }
        }
        animator_json.push(c);
    }

    let attrs: HashMap<i64, &'static str> = [("m_IsActive", "active"), ("m_Enabled", "enabled")]
        .into_iter()
        .map(|(a, k)| (i64::from(super::avg_effect::crc32(a.as_bytes())), k))
        .collect();
    let prefab_paths = node_paths(&nodes);
    let mut clips: Vec<Value> = Vec::new();
    let mut clip_holds: Vec<Option<&'static str>> = vec![None; clip_pids.len()];
    for (ci, &pid) in clip_pids.iter().enumerate() {
        let Some((_, clip)) = objects.get(&pid) else {
            continue;
        };
        let (paths, twins) = relative_paths(&nodes, clip_anchor[ci]);
        let bindings = clip
            .pointer("/m_ClipBindingConstant/genericBindings")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();
        let mut tracks: Vec<Value> = Vec::new();
        let mut at = 0usize;
        if clip
            .get("m_Events")
            .and_then(Value::as_array)
            .is_some_and(|e| !e.is_empty())
        {
            clip_holds[ci].get_or_insert(CLIP_EVENT_NEED);
        }
        for b in &bindings {
            let type_id = b
                .get("typeID")
                .or_else(|| b.get("classID"))
                .and_then(Value::as_i64)
                .unwrap_or(-1);
            let attr = b.get("attribute").and_then(Value::as_i64).unwrap_or(-1);
            let custom = b.get("customType").and_then(Value::as_i64).unwrap_or(0);
            let n = super::avg_effect::binding_curves(type_id, attr);
            let first = at;
            at += n;
            if flag(b.get("isPPtrCurve")).unwrap_or(false) {
                at = first;
                clip_holds[ci].get_or_insert(CLIP_PPTR_NEED);
                continue;
            }
            let path = b.get("path").and_then(Value::as_i64).map(|p| p as u32);
            if path.is_some_and(|p| twins.contains(&p)) {
                summary.twin_bindings += 1;
            }
            let node = path.and_then(|p| paths.get(&p).copied());
            if type_id == 4
                && matches!(attr, 2 | 4)
                && node.is_some_and(|i| i == clip_anchor[ci] && nodes[i].parent.is_none())
            {
                clip_holds[ci].get_or_insert(ROOT_TRACK_NEED);
            }
            let target = node.and_then(|ni| match (type_id, custom) {
                (1, _) if attrs.get(&attr) == Some(&"active") => Some(Target::Node(ni, "active")),
                (4, _) => match attr {
                    1 => Some(Target::Node(ni, "pos")),
                    2 => Some(Target::Node(ni, "rot")),
                    3 => Some(Target::Node(ni, "scale")),
                    4 => Some(Target::Node(ni, "euler")),
                    _ => None,
                },
                (96, 0 | 30) => {
                    let mi = *mesh_of_node.get(&ni)?;
                    TRAIL_TRACKS.iter().find_map(|(name, key)| {
                        (i64::from(super::avg_effect::crc32(name.as_bytes())) == attr)
                            .then_some(Target::Material(mi, key, 0))
                    })
                }
                (23 | 96, 22) => {
                    let mi = *mesh_of_node.get(&ni)?;
                    let crc = (attr as u64 & 0x0FFF_FFFF) as u32;
                    let kind = super::anim::binding_kind(attr);
                    let comp = (kind & 3) as usize;
                    let suffix_st = kind <= super::anim::BINDING_KIND_VECTOR_MAX;
                    mesh_props[mi].iter().find_map(|p| {
                        let base = if suffix_st || !p.name.ends_with("_ST") {
                            p.name.as_str()
                        } else {
                            return None;
                        };
                        (super::avg_effect::crc32(base.as_bytes()) & 0x0FFF_FFFF == crc).then_some(
                            Target::Material(
                                mi,
                                p.key,
                                p.offset
                                    + if kind == super::anim::BINDING_KIND_FLOAT {
                                        0
                                    } else {
                                        comp
                                    },
                            ),
                        )
                    })
                }
                (199, 22) => {
                    let kind = super::anim::binding_kind(attr);
                    let crc = (attr as u64 & 0x0FFF_FFFF) as u32;
                    let on_trail = trail_props.get(&ni).and_then(|names| {
                        names.iter().find(|(name, class)| {
                            *class == prop_class(kind)
                                && super::avg_effect::crc32(name.as_bytes()) & 0x0FFF_FFFF == crc
                        })
                    });
                    if let Some((name, _)) = on_trail.filter(|_| systems_of_node.contains_key(&ni))
                    {
                        let target = (name.clone(), ni, nodes[ni].go);
                        if !summary.trail_material_targets.contains(&target) {
                            summary.trail_material_targets.push(target);
                        }
                    }
                    if kind == super::anim::BINDING_KIND_FLOAT {
                        let amount = super::avg_effect::crc32(b"_Amount") & 0x0FFF_FFFF;
                        return (crc == amount && systems_of_node.contains_key(&ni))
                            .then_some(Target::Amount(ni));
                    }
                    let st = kind <= super::anim::BINDING_KIND_VECTOR_MAX;
                    if !st
                        && !(super::anim::BINDING_KIND_COLOR_MIN
                            ..=super::anim::BINDING_KIND_COLOR_MAX)
                            .contains(&kind)
                    {
                        return None;
                    }
                    systems_of_node.get(&ni)?.1.iter().find_map(|(name, _)| {
                        ((name == MAIN_ST) == st
                            && super::avg_effect::crc32(name.as_bytes()) & 0x0FFF_FFFF == crc)
                            .then(|| Target::System(ni, name.clone(), (kind & 3) as usize))
                    })
                }
                (23 | 96, _) if attrs.get(&attr) == Some(&"enabled") => mesh_of_node
                    .get(&ni)
                    .map(|&mi| Target::Renderer(mi, "enabled")),
                (198, _) if system_gos.contains(&nodes[ni].go) => {
                    let crc = attr as u32;
                    let name = PARTICLE_TRACKS
                        .iter()
                        .find(|n| super::avg_effect::crc32(n.as_bytes()) == crc)
                        .map_or_else(|| format!("?{crc:08x}"), ToString::to_string);
                    Some(Target::Particle(ni, name))
                }
                _ => None,
            });
            let Some(target) = target else {
                let path = b.get("path").and_then(Value::as_i64).map(|p| p as u32);
                let why = if node.is_none() && path.is_some_and(|p| prefab_paths.contains(&p)) {
                    format!("unresolved:off-anchor:{type_id}:{custom}")
                } else if node.is_none() {
                    "unresolved:no-node".to_string()
                } else {
                    format!("{type_id}:{custom}")
                };
                let material = node
                    .and_then(|i| match type_id {
                        23 => renderers.get(&nodes[i].go),
                        96 => trails.get(&nodes[i].go),
                        199 => particle_renderers.get(&nodes[i].go),
                        _ => None,
                    })
                    .and_then(|r| r.pointer("/m_Materials/0"))
                    .and_then(get_path_id)
                    .and_then(|p| objects.get(&p))
                    .map(|(_, m)| m);
                let props = material.and_then(|m| m.get("m_SavedProperties"));
                let crc = (attr as u64 & 0x0FFF_FFFF) as u32;
                let prop = props
                    .into_iter()
                    .flat_map(|sp| ["m_Floats", "m_Colors", "m_TexEnvs"].map(|k| sp.get(k)))
                    .flatten()
                    .filter_map(Value::as_object)
                    .flat_map(|o| o.keys())
                    .flat_map(|k| [k.clone(), format!("{k}_ST")])
                    .find(|k| super::avg_effect::crc32(k.as_bytes()) & 0x0FFF_FFFF == crc);
                // A property the shader's property block does not list is residue: animating it changes nothing.
                let declared = prop
                    .as_deref()
                    .zip(
                        material
                            .and_then(|m| m.get("_shaderName"))
                            .and_then(Value::as_str),
                    )
                    .and_then(|(p, sh)| {
                        super::shader_map::shader_lists(sh, p.strip_suffix("_ST").unwrap_or(p))
                    })
                    .or_else(|| {
                        let sh = material?.get("_shaderName")?.as_str()?;
                        prop.is_none()
                            .then(|| {
                                super::shader_map::shader_names_any(sh, |n| {
                                    super::avg_effect::crc32(n.as_bytes()) & 0x0FFF_FFFF == crc
                                })
                            })
                            .flatten()
                    });
                if node.is_some()
                    && custom == 22
                    && matches!(type_id, 23 | 96 | 199)
                    && declared != Some(false)
                {
                    let name = prop.clone().unwrap_or_else(|| format!("?{crc:07x}"));
                    if let Some(i) = node {
                        let target = (name.clone(), i, nodes[i].go);
                        if !summary.dropped_material_targets.contains(&target) {
                            summary.dropped_material_targets.push(target);
                        }
                    }
                    if !summary.dropped_material_props.contains(&name) {
                        summary.dropped_material_props.push(name);
                    }
                }
                if std::env::var("AVG_ANIM_DROPS").is_ok() {
                    let node_name = node.map_or("?", |i| nodes[i].name.as_str());
                    let span = super::anim::decode_curve_any(clip, first).map(|pts| {
                        pts.iter().fold((f32::MAX, f32::MIN), |(lo, hi), (_, v)| {
                            (lo.min(*v), hi.max(*v))
                        })
                    });
                    eprintln!(
                        "ANIMDROP {why} root={} clip={} node={node_name} attr={attr} kind={} prop={prop:?} shader={:?} declared={declared:?} span={span:?} mesh={}",
                        nodes[0].name,
                        clip.get("m_Name").and_then(Value::as_str).unwrap_or("?"),
                        super::anim::binding_kind(attr),
                        material
                            .and_then(|m| m.get("_shaderName"))
                            .and_then(Value::as_str),
                        node.is_some_and(|i| mesh_of_node.contains_key(&i)),
                    );
                }
                if type_id == 1 && why != "unresolved:no-node" {
                    summary.dropped_active += 1;
                }
                let material_binding = custom == 22 && matches!(type_id, 23 | 96 | 199);
                let post_weight = type_id == 114
                    && i64::from(super::avg_effect::crc32(b"weight")) == attr
                    && node.is_some_and(|i| {
                        objects.values().any(|(c, v)| {
                            *c == 114
                                && go_of(v) == nodes[i].go
                                && v.get("sharedProfile").is_some()
                                && v.get("weight").is_some()
                        })
                    });
                if node.is_some() && !material_binding && !post_weight {
                    clip_holds[ci].get_or_insert(CLIP_BINDING_NEED);
                }
                *summary.dropped_bindings.entry(why).or_default() += 1;
                continue;
            };
            if let Target::Amount(ni) = target {
                let keys: Vec<[f64; 2]> =
                    super::anim::decode_curve_linear(clip, first, AMOUNT_TOLERANCE)
                        .unwrap_or_default()
                        .into_iter()
                        .map(|(t, v)| [round6(t), round6(v)])
                        .collect();
                let rest = particle_renderers
                    .get(&nodes[ni].go)
                    .and_then(|r| r.pointer("/m_Materials/0"))
                    .and_then(get_path_id)
                    .and_then(|p| objects.get(&p))
                    .and_then(|(_, m)| m.pointer("/m_SavedProperties/m_Floats/_Amount"))
                    .and_then(Value::as_f64)
                    .unwrap_or(0.5);
                let mut t = json!({
                    "sys": systems_of_node[&ni].0,
                    "prop": "mat",
                    "key": "_Amount",
                    "at": 0,
                    "rest": [rest],
                    "keys": [keys],
                });
                raw_curves(&mut t, clip, first, 1);
                tracks.push(t);
                continue;
            }
            let keys: Vec<Value> = (first..first + n)
                .map(|i| {
                    super::anim::decode_curve_any(clip, i).map_or(Value::Null, |pts| {
                        json!(
                            pts.iter()
                                .filter(|(t, v)| t.is_finite() && v.is_finite())
                                .map(|(t, v)| [round6(f64::from(*t)), round6(f64::from(*v))])
                                .collect::<Vec<_>>()
                        )
                    })
                })
                .collect();
            let mut t = match target {
                Target::Node(i, p) => json!({ "node": i, "prop": p }),
                Target::Renderer(i, p) => json!({ "mesh": i, "prop": p }),
                Target::Material(i, k, c) => json!({ "mesh": i, "prop": "mat", "key": k, "at": c }),
                Target::System(ni, name, c) => {
                    let (sys, props) = &systems_of_node[&ni];
                    let rest = props
                        .iter()
                        .find(|(n, _)| *n == name)
                        .map_or([1.0; 4], |(_, v)| *v)
                        .map(f64::from);
                    json!({ "sys": sys, "prop": "mat", "key": name, "at": c, "rest": rest })
                }
                Target::Particle(ni, name) => {
                    let go = nodes[ni].go;
                    let sys: Vec<usize> = (0..system_gos.len())
                        .filter(|&i| system_gos[i] == go)
                        .collect();
                    let rest = particle_systems.get(&go).and_then(|ps| {
                        ps.pointer(&format!("/{}", name.replace('.', "/")))
                            .and_then(Value::as_f64)
                    });
                    let waits = particle_systems
                        .get(&go)
                        .is_some_and(|ps| super::avg_effect::start_delay_ends(ps).1 > 0.0);
                    json!({ "sys": sys, "prop": "ps", "key": name, "at": 0, "rest": [rest], "waits": waits })
                }
                Target::Amount(_) => continue,
            };
            t["keys"] = json!(keys);
            raw_curves(&mut t, clip, first, n);
            if t["prop"] == "euler" && custom != EULER_ORDER && t.get("held").is_none() {
                t["held"] = json!(EULER_ORDER_NEED);
            }
            tracks.push(t);
        }
        clips.push(json!({
            "name": clip.get("m_Name"),
            "length": clip.pointer("/m_MuscleClip/m_StopTime"),
            "loop": flag(clip.pointer("/m_MuscleClip/m_LoopTime")).unwrap_or(false),
            "cycle": clip.pointer("/m_MuscleClip/m_CycleOffset").and_then(Value::as_f64).unwrap_or(0.0),
            "tracks": tracks,
        }));
    }
    for a in &mut animator_json {
        if a.get("held").is_none() && blends_rotations(a, &clips) {
            a["held"] = json!("ctrlBlendRot");
        }
        let ni = a["node"].as_u64().and_then(|i| usize::try_from(i).ok());
        let played: Vec<usize> = a["states"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|s| s["clip"].as_u64().and_then(|c| usize::try_from(c).ok()))
            .collect();
        let need = played
            .iter()
            .find_map(|&c| clip_holds.get(c).copied().flatten())
            .or_else(|| {
                animator_hold(
                    ni.and_then(|i| animators.get(&nodes[i].go).copied()),
                    ni,
                    &nodes,
                    &played,
                    &clips,
                )
            });
        if let Some(need) = need.filter(|_| a.get("held").is_none()) {
            a["held"] = json!(need);
        }
    }
    for (mi, m) in meshes.iter_mut().enumerate() {
        let keys: Vec<Value> = m["scroll"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|b| b["key"].clone())
            .collect();
        if keys.is_empty() {
            continue;
        }
        let mut chain = Vec::new();
        let mut at = m["node"].as_u64().and_then(|i| usize::try_from(i).ok());
        while let Some(i) = at {
            chain.push(i);
            at = nodes.get(i).and_then(|n| n.parent);
        }
        let tracked = clips
            .iter()
            .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
            .any(|t| {
                let node = t["node"].as_u64().and_then(|n| usize::try_from(n).ok());
                (t["prop"] == "active" && node.is_some_and(|n| chain.contains(&n)))
                    || (t["prop"] == "mat"
                        && t["mesh"].as_u64() == Some(mi as u64)
                        && keys.contains(&t["key"]))
            });
        if tracked || m.get("extraDraws").is_some() {
            if let Some(o) = m.as_object_mut() {
                o.remove("scroll");
            }
            if m.get("held").is_none() {
                m["held"] = json!(super::avg_effect::UV_SCROLL_NEED);
            }
        }
    }
    summary.meshes = meshes.len();
    summary.clips = clips.len();
    summary.animators = animator_json.len();
    let mut held = held_renderers(objects, &node_of, &mesh_of_node, &trail_holds);
    held.extend(shader_holds.iter().map(|&ni| {
        json!({ "node": ni, "name": nodes[ni].name, "class": "MeshRenderer", "need": MESH_SHADER_NEED })
    }));
    held.extend(material_holds.iter().map(|&ni| {
        json!({ "node": ni, "name": nodes[ni].name, "class": "MeshRenderer", "need": MESH_MATERIAL_NEED })
    }));
    summary.held_renderers = held
        .iter()
        .filter_map(|h| h["name"].as_str().map(str::to_string))
        .collect();
    if meshes.is_empty() && animator_json.is_empty() && held.is_empty() {
        return (None, summary);
    }
    let wakes = super::avg_effect::activation_delays(objects);
    let node_json: Vec<Value> = nodes
        .iter()
        .map(|n| {
            let mut node = json!({
                "name": n.name,
                "parent": n.parent,
                "pos": n.pos,
                "rot": n.rot,
                "scale": n.scale,
                "active": n.active,
            });
            if let Some(sec) = wakes.get(&n.go) {
                node["wake"] = json!(sec);
            }
            node
        })
        .collect();
    summary.system_nodes = system_gos
        .iter()
        .map(|go| node_of.get(go).copied())
        .collect();
    let mut anim = json!({
        "textures": pool.names,
        "textureWrap": pool.wrap,
        "textureWrapV": pool.wrap_v,
        "nodes": node_json,
        "meshes": meshes,
        "clips": clips,
        "animators": animator_json,
    });
    if !held.is_empty() {
        anim["held"] = json!(held);
    }
    (Some(anim), summary)
}

/// The material against its program, a blend the stage has no mode for, a sorting layer, or a slot it cannot sample.
fn draw_hold(
    pool: &TexturePool<'_>,
    renderer: &Value,
    mat: &Value,
    family: Family,
    program: &MeshProgram,
    block: &Value,
) -> Option<&'static str> {
    let blend = pass_blend(mat, family);
    mesh_material_hold(mat, program)
        .or_else(|| {
            (!blend.is_some_and(|b| {
                MESH_BLENDS.contains(&b) || (family == Family::Grab && b == GRAB_BLEND)
            }))
            .then_some(super::avg_effect::BLEND_FACTORS_NEED)
        })
        .or_else(|| sorting_layer_hold(renderer))
        .or_else(|| {
            (family == Family::Grab)
                .then(|| {
                    grab_kind(mat)
                        .is_none()
                        .then_some(GRAB_PROGRAM_NEED)
                        .or_else(|| grab_texture_hold(mat, block))
                })
                .flatten()
        })
        .or_else(|| {
            ["main", "diss", "diss2", "dist", "dist2", "aux"]
                .iter()
                .find_map(|k| {
                    let i = usize::try_from(block[*k].as_u64()?).ok()?;
                    pool.slot_hold(i, *k == "main")
                })
        })
}

/// A map the material binds that is in no staged bundle: the client samples it, the stage would draw the shader's default.
pub const GRAB_TEXTURE_NEED: &str = "grabTexture";

fn grab_texture_hold(mat: &Value, block: &Value) -> Option<&'static str> {
    [("_DisturTex", "dist"), ("_MaskTex", "aux")]
        .iter()
        .any(|(slot, key)| {
            mat.pointer(&format!("/m_SavedProperties/m_TexEnvs/{slot}/m_Texture"))
                .and_then(get_path_id)
                .is_some_and(|p| p != 0)
                && block[*key].is_null()
        })
        .then_some(GRAB_TEXTURE_NEED)
}

/// Unity draws the last submesh again for each material listed past the submesh count; only one-submesh triangle meshes
/// repeating their first material are drawn.
fn extra_draws(renderer: &Value, submeshes: usize) -> Result<usize, &'static str> {
    if submeshes != 1 {
        return Err("meshSubmeshes");
    }
    let listed = renderer
        .get("m_Materials")
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    let Some((first, extra)) = listed.split_first() else {
        return Ok(0);
    };
    let same = |m: &Value| {
        get_path_id(m).is_some_and(|p| p != 0)
            && m.get("m_FileID") == first.get("m_FileID")
            && get_path_id(m) == get_path_id(first)
    };
    if extra.iter().all(same) {
        Ok(extra.len())
    } else {
        Err("extraMaterial")
    }
}

#[must_use]
pub fn draw_queue(mat: &Value) -> Option<i64> {
    let own = mat
        .get("m_CustomRenderQueue")
        .and_then(Value::as_i64)
        .filter(|&q| q >= 0);
    super::shader_map::material_draw(mat).map_or(own, |(queue, _)| queue)
}

pub const MESH_DECODE_NEED: &str = "meshDecode";
pub const MESH_CULL_FRONT_NEED: &str = "meshCullFront";

#[must_use]
pub fn cull_hold(cull: Option<i64>, mirrored: bool) -> Option<&'static str> {
    (cull == Some(1) && mirrored).then_some(MESH_CULL_FRONT_NEED)
}

fn chain_mirrored(nodes: &[Node], node: usize) -> bool {
    let mut at = Some(node);
    let mut odd = false;
    while let Some(n) = at.and_then(|i| nodes.get(i)) {
        odd ^= n.scale.iter().filter(|s| **s < 0.0).count() % 2 == 1;
        at = n.parent;
    }
    odd
}
/// A `MeshRenderer` whose shader the stage has no program for.
pub const MESH_SHADER_NEED: &str = "meshShader";
/// A `MeshRenderer` whose first listed material is missing or not a material, which the stage cannot draw as the client does.
pub const MESH_MATERIAL_NEED: &str = "meshMaterial";
/// A legacy `Animation` component on a stage prefab, which the stage does not play.
pub const LEGACY_ANIMATION_NEED: &str = "legacyAnimation";
/// An Animator playing an `AnimatorOverrideController`, whose clip substitution the stage does not resolve.
pub const CTRL_OVERRIDE_NEED: &str = "ctrlOverride";
/// A played clip with animation events, which the stage does not fire.
pub const CLIP_EVENT_NEED: &str = "clipEvent";
/// A played clip with an object-reference curve, which the stage does not sample.
pub const CLIP_PPTR_NEED: &str = "clipPPtr";
/// A played clip turning the prefab root's own Transform, which the stage replaces with the cue's turn.
pub const ROOT_TRACK_NEED: &str = "rootTrack";
/// A clip binding no track carries, on a node, that is not residue.
pub const CLIP_BINDING_NEED: &str = "clipBindingOther";
/// A system whose renderer's second material, which draws its trail, carries a property a clip writes.
pub const TRAIL_MATERIAL_TRACK_NEED: &str = "trailMaterialTrack";

/// Root motion over a clip writing the Animator's own Transform, or a kept state under a clip switching its chain.
fn animator_hold(
    animator: Option<&Value>,
    node: Option<usize>,
    nodes: &[Node],
    played: &[usize],
    clips: &[Value],
) -> Option<&'static str> {
    let (animator, node) = (animator?, node?);
    let on = |k: &str| flag(animator.get(k)) == Some(true);
    let mut chain = Vec::new();
    let mut at = Some(node);
    while let Some(i) = at {
        chain.push(i);
        at = nodes.get(i).and_then(|n| n.parent);
    }
    let writes = |hit: &dyn Fn(&Value) -> bool| {
        played
            .iter()
            .filter_map(|&c| clips.get(c))
            .flat_map(|c| c["tracks"].as_array().into_iter().flatten())
            .any(hit)
    };
    let own_transform = |t: &Value| {
        t["node"].as_u64() == Some(node as u64)
            && matches!(t["prop"].as_str(), Some("pos" | "rot" | "scale" | "euler"))
    };
    let switches = |t: &Value| {
        t["prop"] == "active"
            && t["node"]
                .as_u64()
                .and_then(|n| usize::try_from(n).ok())
                .is_some_and(|n| chain.contains(&n))
    };
    if on("m_ApplyRootMotion") && writes(&own_transform) {
        Some("ctrlRootMotion")
    } else if on("m_KeepAnimatorStateOnDisable") && writes(&switches) {
        Some("ctrlKeepState")
    } else {
        None
    }
}

/// The binding writes the renderer's property sheet, which its trail's material reads too: a clip track of the trail program's colour (`_MainColor` or `_Amount` on a Ram trail, `_TintColor` on a plain story trail) is marked `trail` on the system's head track; any other property, or one with no head track, holds `trailMaterialTrack`.
pub fn hold_trail_material_tracks(
    meta: &mut Value,
    system_gos: &[i64],
    targets: &[(String, usize, i64)],
) {
    for (name, _, go) in targets {
        for i in (0..system_gos.len()).filter(|&i| system_gos[i] == *go) {
            let drawn = meta["systems"].get(i).is_some_and(|s| {
                let trail = &s["trail"];
                match name.as_str() {
                    "_MainColor" | "_Amount" => trail["ram"].is_object(),
                    "_TintColor" => trail["ram"].is_null() && trail["tint"].is_array(),
                    _ => false,
                }
            });
            if drawn && mark_trail_tracks(meta, i, name) {
                continue;
            }
            if let Some(s) = meta["systems"].get_mut(i) {
                super::avg_effect::need(s, TRAIL_MATERIAL_TRACK_NEED);
            }
        }
    }
}

/// Marks each clip track writing `name` on system `i` as reaching its trail; false when none does.
fn mark_trail_tracks(meta: &mut Value, i: usize, name: &str) -> bool {
    let mut hit = false;
    let clips = meta
        .get_mut("anim")
        .and_then(|a| a.get_mut("clips"))
        .and_then(Value::as_array_mut);
    for clip in clips.into_iter().flatten() {
        let tracks = clip.get_mut("tracks").and_then(Value::as_array_mut);
        for t in tracks.into_iter().flatten() {
            let on = t["prop"] == "mat"
                && t["key"] == name
                && t["sys"]
                    .as_array()
                    .is_some_and(|s| s.iter().any(|x| x.as_u64() == Some(i as u64)));
            if on {
                t["trail"] = json!(true);
                hit = true;
            }
        }
    }
    hit
}

pub const TRAIL_RENDERER_NEED: &str = "trailRenderer";
pub const LINE_RENDERER_NEED: &str = "lineRenderer";

/// A clip reaches a `TrailRenderer`'s lifetime and width multiplier through these, as it reaches a material property.
const TRAIL_TRACKS: [(&str, &str); 2] = [
    ("m_Time", "trailTime"),
    ("m_Parameters.widthMultiplier", "trailWidth"),
];

/// A `TrailRenderer`'s ribbon as data: the width curve's keys as `[time, value, inSlope, outSlope]` and its largest key (`peak`, which the line builder's short-segment test measures against), the gradient's keys, and the distance a point is added at, all in world units. A setting the stage ribbon does not draw names its own hold: a weighted key, a slope that is not finite, two keys at one time or an end that does not hold its key is `trailRendererCurve`.
pub fn trail_block(t: &Value) -> Result<Value, &'static str> {
    let p = t.get("m_Parameters");
    let int = |k: &str| {
        p.and_then(|p| p.get(k))
            .and_then(Value::as_i64)
            .unwrap_or(0)
    };
    if int("textureMode") != 0 {
        return Err("trailRendererTexture");
    }
    if int("alignment") != 0 {
        return Err("trailRendererAlign");
    }
    if int("numCornerVertices") > 0 || int("numCapVertices") > 0 {
        return Err("trailRendererCaps");
    }
    if flag(p.and_then(|p| p.get("generateLightingData"))) == Some(true) {
        return Err("trailRendererLit");
    }
    let g = p.and_then(|p| p.get("colorGradient"));
    let gi = |k: &str| {
        g.and_then(|g| g.get(k))
            .and_then(Value::as_i64)
            .unwrap_or(0)
    };
    let counted = |k: &str| (2..=8).contains(&gi(k));
    if gi("m_Mode") != 0 || !counted("m_NumColorKeys") || !counted("m_NumAlphaKeys") {
        return Err("trailRendererGradient");
    }
    let key = |i: i64| g.and_then(|g| g.get(format!("key{i}")));
    let at = |k: &str, i: i64| round6(gi(&format!("{k}{i}")) as f64 / 65535.0);
    let colors: Vec<Value> = (0..gi("m_NumColorKeys").clamp(0, 8))
        .map(|i| {
            json!([
                at("ctime", i),
                f(key(i), "r", 1.0),
                f(key(i), "g", 1.0),
                f(key(i), "b", 1.0)
            ])
        })
        .collect();
    let alphas: Vec<Value> = (0..gi("m_NumAlphaKeys").clamp(0, 8))
        .map(|i| json!([at("atime", i), f(key(i), "a", 1.0)]))
        .collect();
    const KEY_FIELDS: [&str; 4] = ["time", "value", "inSlope", "outSlope"];
    const ENDS_HOLD: i64 = 2;
    let curve = p.and_then(|p| p.get("widthCurve"));
    let keys: Vec<&Value> = curve
        .and_then(|c| c.get("m_Curve"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .collect();
    let width: Vec<[f64; 4]> = keys
        .iter()
        .map(|k| KEY_FIELDS.map(|n| f(Some(k), n, f64::NAN)))
        .collect();
    let ends_hold = ["m_PreInfinity", "m_PostInfinity"]
        .iter()
        .all(|n| curve.and_then(|c| c.get(*n)).and_then(Value::as_i64) == Some(ENDS_HOLD));
    let unbounded = width.iter().flatten().any(|v| !v.is_finite());
    let unordered = width.windows(2).any(|w| w[0][0] >= w[1][0]);
    let weighted = keys.iter().any(|k| f(Some(k), "weightedMode", 0.0) != 0.0);
    if unbounded || unordered || weighted || (width.len() > 1 && !ends_hold) {
        return Err("trailRendererCurve");
    }
    let peak = width.iter().map(|k| k[1]).fold(0.0, f64::max);
    Ok(json!({
        "minVertexDistance": f(Some(t), "m_MinVertexDistance", 0.1),
        "emitting": flag(t.get("m_Emitting")).unwrap_or(true),
        "width": width,
        "peak": peak,
        "colors": colors,
        "alphas": alphas,
    }))
}

/// A `TrailRenderer` or `LineRenderer` the export carries no ribbon for: each live one is listed by node and held by name, a trail under the name of what stopped it.
#[must_use]
pub fn held_renderers(
    objects: &Objects,
    node_of: &HashMap<i64, usize>,
    mesh_of_node: &HashMap<usize, usize>,
    trail_holds: &HashMap<i64, &'static str>,
) -> Vec<Value> {
    let mut out: Vec<(usize, Value)> = objects
        .values()
        .filter_map(|(c, v)| {
            let go = go_of(v);
            let (class, need) = match c {
                96 => (
                    "TrailRenderer",
                    trail_holds.get(&go).copied().unwrap_or(TRAIL_RENDERER_NEED),
                ),
                120 => ("LineRenderer", LINE_RENDERER_NEED),
                _ => return None,
            };
            if flag(v.get("m_Enabled")) == Some(false) {
                return None;
            }
            let node = *node_of.get(&go)?;
            if *c == 96 && !trail_holds.contains_key(&go) && mesh_of_node.contains_key(&node) {
                return None;
            }
            let name = objects
                .get(&go)
                .and_then(|(_, g)| g.get("m_Name"))
                .and_then(Value::as_str)
                .unwrap_or("?");
            Some((
                node,
                json!({ "node": node, "name": name, "class": class, "need": need }),
            ))
        })
        .collect();
    out.sort_by_key(|(n, v)| (*n, v["class"].as_str().map(str::to_string)));
    out.into_iter().map(|(_, v)| v).collect()
}

fn root_of_go(objects: &Objects, go: i64) -> i64 {
    let tf_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(c, _)| *c == 4)
        .map(|(_, v)| (go_of(v), v))
        .collect();
    let mut cur = go;
    for _ in 0..256 {
        let father = tf_of
            .get(&cur)
            .and_then(|t| t.get("m_Father"))
            .and_then(get_path_id)
            .filter(|&p| p != 0)
            .and_then(|p| objects.get(&p))
            .map(|(_, t)| go_of(t));
        match father {
            Some(g) if g != 0 => cur = g,
            _ => break,
        }
    }
    cur
}

/// Every `MeshRenderer`: its root, object, material and mesh as authored.
#[must_use]
pub fn mesh_census(objects: &Objects) -> Vec<Value> {
    let filter_of: HashMap<i64, &Value> = objects
        .values()
        .filter(|(cid, _)| *cid == 33)
        .map(|(_, v)| (go_of(v), v))
        .collect();
    let mut rows: Vec<(i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 23)
        .map(|(pid, (_, v))| (*pid, v))
        .collect();
    rows.sort_unstable_by_key(|(pid, _)| *pid);
    rows.into_iter()
        .map(|(_, r)| {
            let go = go_of(r);
            let mats: Vec<Value> = r
                .get("m_Materials")
                .and_then(Value::as_array)
                .map(|ms| {
                    ms.iter()
                        .filter_map(get_path_id)
                        .filter_map(|pid| objects.get(&pid))
                        .map(|(_, m)| {
                            let props = m.get("m_SavedProperties");
                            let shader = m.get("_shaderName").and_then(Value::as_str).unwrap_or("");
                            json!({
                                "name": m.get("m_Name"),
                                "shader": shader,
                                "family": Family::of(shader).map(Family::name),
                                "blend": Family::of(shader).map(|fam| fam.blend(m)),
                                "queue": m.get("m_CustomRenderQueue"),
                                "unboundDefaults": unbound_defaults(m),
                                "floats": props.and_then(|p| p.get("m_Floats")),
                                "colors": props.and_then(|p| p.get("m_Colors")),
                                "textures": props.and_then(|p| p.get("m_TexEnvs")).and_then(Value::as_object).map(|t| {
                                    t.iter().map(|(k, e)| {
                                        let tex = e.get("m_Texture").and_then(get_path_id).and_then(|p| objects.get(&p)).and_then(|(_, t)| t.get("m_Name")).cloned();
                                        (k.clone(), json!({ "tex": tex, "scale": e.get("m_Scale"), "offset": e.get("m_Offset") }))
                                    }).collect::<serde_json::Map<_, _>>()
                                }),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            let mesh = filter_of
                .get(&go)
                .and_then(|f| f.get("m_Mesh"))
                .and_then(get_path_id)
                .and_then(|p| objects.get(&p))
                .map(|(_, m)| {
                    json!({
                        "name": m.get("m_Name"),
                        "vertices": m.pointer("/m_VertexData/m_VertexCount"),
                        "aabb": m.get("m_LocalAABB"),
                    })
                });
            json!({
                "root": go_name(objects, root_of_go(objects, go)),
                "go": go_name(objects, go),
                "enabled": r.get("m_Enabled"),
                "sortingOrder": r.get("m_SortingOrder"),
                "sortingLayer": r.get("m_SortingLayerID"),
                "layer": objects.get(&go).and_then(|(_, g)| g.get("m_Layer")),
                "active": objects.get(&go).and_then(|(_, g)| g.get("m_IsActive")),
                "meshRef": filter_of.get(&go).and_then(|f| f.get("m_Mesh")),
                "materials": mats,
                "mesh": mesh,
            })
        })
        .collect()
}

/// Every Animator: its root, object and parsed controller.
#[must_use]
pub fn controller_census(objects: &Objects) -> Vec<Value> {
    let mut rows: Vec<(i64, &Value)> = objects
        .iter()
        .filter(|(_, (cid, _))| *cid == 95)
        .map(|(pid, (_, v))| (*pid, v))
        .collect();
    rows.sort_unstable_by_key(|(pid, _)| *pid);
    rows.into_iter()
        .map(|(_, a)| {
            let go = go_of(a);
            let mut names: Vec<String> = Vec::new();
            let ctrl = a
                .get("m_Controller")
                .and_then(get_path_id)
                .and_then(|p| objects.get(&p))
                .filter(|(c, _)| *c == 91)
                .map(|(_, c)| {
                    let mut idx = |pid: i64| -> Option<usize> {
                        let n = objects.get(&pid)?.1.get("m_Name")?.as_str()?.to_string();
                        names.push(n);
                        Some(names.len() - 1)
                    };
                    controller_json(objects, c, &mut idx)
                });
            json!({
                "root": go_name(objects, root_of_go(objects, go)),
                "go": go_name(objects, go),
                "enabled": a.get("m_Enabled"),
                "controller": ctrl,
                "clipNames": names,
            })
        })
        .collect()
}
