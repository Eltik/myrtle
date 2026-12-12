//! Resolve a material's **external** shader reference to the shader's name.
//!
//! Particle materials in dynchar bundles reference their shader by an external
//! `PPtr` (`m_Shader = {m_FileID, m_PathID}`) into the shared `[uc]shaders.ab`
//! bundle, so the name isn't present in the dynchar bundle. We pre-scan the
//! shader bundles once into a `(CAB, path_id) -> name` map, then resolve each
//! material's ref via its `SerializedFile`'s `externals` table.
//!
//! Needed to tell apart the HG "flow" shaders that share one pathID: e.g.
//! `Torappu/Particles-L2D/Ram/VertexDisturb(CustomData)` drives both `SilverAsh`
//! the Reignfrost's procedural targeting-ring reticles (external `_MainTex`) and
//! ordinary slash sprites (in-bundle `_MainTex`).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use crate::unity::serialized_file::SerializedFile;

pub type ShaderMap = HashMap<(String, i64), String>;

/// `shader_name -> set of property names its property block DECLARES`.
///
/// A material's `m_SavedProperties` is not evidence that its shader reads a
/// property: Unity keeps every value the material ever carried, so a slot left
/// over from the shader the asset was authored against survives as residue.
/// Only the shader's own property block says what is live. Measured across the
/// dynchar corpus, **630 materials carry a `_MainColor` their shader does not
/// declare** — enough to steal whole families onto the wrong tint
/// (`legacy_tint_scale`).
pub type ShaderPropMap = HashMap<String, HashSet<String>>;

static SHADER_PROPS: OnceLock<ShaderPropMap> = OnceLock::new();

/// `(shader_name, prop_name) -> (min, max)` for every property `ShaderLab` declares as
/// `Range(min, max)`.
///
/// Unity CLAMPS a Range property to its declared limits, so an animation curve driving one
/// out of range is clamped in the game and must be clamped at export too. `_Amount`, the
/// dissolve threshold, is `Range(0, 1)`: 266 of the 511 exported `ramDissolveCurve`s dip
/// BELOW zero, and a negative threshold stops the mask carving entirely.
pub type ShaderRangeMap = HashMap<(String, String), (f32, f32)>;

static SHADER_RANGES: OnceLock<ShaderRangeMap> = OnceLock::new();

/// The parsed property block: a byte scan misses names over 47 chars.
static SHADER_PROP_LISTS: OnceLock<ShaderPropMap> = OnceLock::new();

pub fn set_shader_prop_lists(map: ShaderPropMap) {
    let _ = SHADER_PROP_LISTS.set(map);
}

#[must_use]
pub fn shader_lists(shader: &str, prop: &str) -> Option<bool> {
    SHADER_PROP_LISTS
        .get()?
        .get(shader)
        .map(|ps| ps.contains(prop))
}

/// Does any name `shader` carries, in its property block or its compiled programs, with or without `_ST`, satisfy `hit`?
#[must_use]
pub fn shader_names_any(shader: &str, hit: impl Fn(&str) -> bool) -> Option<bool> {
    let scanned = SHADER_PROPS.get()?.get(shader)?;
    let listed = SHADER_PROP_LISTS.get().and_then(|m| m.get(shader));
    Some(
        scanned
            .iter()
            .chain(listed.into_iter().flatten())
            .any(|n| hit(n) || hit(&format!("{n}_ST"))),
    )
}

/// Publish the declared Range limits for the process. Called once from `main`.
pub fn set_shader_ranges(map: ShaderRangeMap) {
    let _ = SHADER_RANGES.set(map);
}

/// The `Range(min, max)` limits `shader` declares for `prop`, or `None` when the shader is
/// unknown, the property is not declared, or it is not a Range. Callers must leave the value
/// untouched on `None` so an under-staged export cannot silently start clamping.
#[must_use]
pub fn shader_range(shader: &str, prop: &str) -> Option<(f32, f32)> {
    SHADER_RANGES
        .get()?
        .get(&(shader.to_string(), prop.to_string()))
        .copied()
}

/// Publish the declared-property map for the process. Called once from `main`.
pub fn set_shader_props(map: ShaderPropMap) {
    let _ = SHADER_PROPS.set(map);
}

/// Does `shader` DECLARE `prop`?
///
/// `None` when the shader is unknown (no shader bundle staged, or an unresolved
/// name) so callers can fall back to their previous heuristic rather than
/// silently flipping behaviour on an incomplete export.
#[must_use]
pub fn shader_declares(shader: &str, prop: &str) -> Option<bool> {
    SHADER_PROPS.get()?.get(shader).map(|ps| ps.contains(prop))
}

/// Scan a Shader object's bytes for its property-block names.
///
/// `SerializedProperty` is `m_Name, m_Description, m_Attributes, m_Type,
/// m_Flags, m_DefValue[4], m_DefTexture{…}` — we only need `m_Name`, so this
/// walks the segment for length-prefixed `_`-leading ASCII identifiers. Names
/// also recur in the compiled constant buffers, which is harmless: a property
/// appearing in a cbuffer is one the program genuinely binds.
fn scan_shader_props(data: &[u8], start: usize, size: usize) -> HashSet<String> {
    let mut out = HashSet::new();
    let end = (start + size).min(data.len());
    if start >= end {
        return out;
    }
    let seg = &data[start..end];
    let mut i = 0usize;
    while i + 4 < seg.len() {
        let len = u32::from_le_bytes([seg[i], seg[i + 1], seg[i + 2], seg[i + 3]]) as usize;
        if (2..=48).contains(&len) && i + 4 + len <= seg.len() && seg[i + 4] == b'_' {
            let sl = &seg[i + 4..i + 4 + len];
            if sl.iter().all(|&b| b.is_ascii_alphanumeric() || b == b'_') {
                out.insert(String::from_utf8_lossy(sl).to_string());
                i += 4 + len;
                continue;
            }
        }
        i += 1;
    }
    out
}

/// Build `shader_name -> declared property names` from every shader bundle among
/// `files`. Empty when none are staged, which leaves `shader_declares` at `None`
/// and every caller on its previous behaviour.
#[must_use]
pub fn build_shader_props(files: &[PathBuf]) -> (ShaderPropMap, ShaderRangeMap, ShaderPropMap) {
    let mut map = ShaderPropMap::new();
    let mut ranges = ShaderRangeMap::new();
    let mut lists = ShaderPropMap::new();
    for path in files.iter().filter(|p| is_shader_bundle(p)) {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
            continue;
        };
        for entry in &bundle.files {
            let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
                continue;
            };
            for obj in &sf.objects {
                if obj.class_id != 48 {
                    continue;
                }
                if let Some(name) =
                    scan_shader_name(&sf.data, obj.byte_start as usize, obj.byte_size as usize)
                {
                    let props = scan_shader_props(
                        &sf.data,
                        obj.byte_start as usize,
                        obj.byte_size as usize,
                    );
                    map.entry(name).or_default().extend(props);
                }
                // RANGE LIMITS need the STRUCTURED property block, which the byte scan above
                // cannot give: the limits live in `m_DefValue[1]`/`[2]` of each
                // `SerializedProperty`, not in its name. Only 176 shaders are staged, so the
                // extra parse is one-time and cheap.
                if let Ok(v) = crate::unity::object_reader::read_object(&sf, obj)
                    && let Some(sname) = v
                        .get("m_ParsedForm")
                        .and_then(|p| p.get("m_Name"))
                        .and_then(serde_json::Value::as_str)
                    && let Some(props) = v
                        .get("m_ParsedForm")
                        .and_then(|p| p.get("m_PropInfo"))
                        .and_then(|p| p.get("m_Props"))
                        .and_then(serde_json::Value::as_array)
                {
                    lists.entry(sname.to_string()).or_default().extend(
                        props
                            .iter()
                            .filter_map(|pr| pr.get("m_Name").and_then(serde_json::Value::as_str))
                            .map(str::to_string),
                    );
                    for pr in props {
                        // `m_Type` 3 is ShaderLab's Range kind.
                        if pr.get("m_Type").and_then(serde_json::Value::as_i64) != Some(3) {
                            continue;
                        }
                        let (Some(pname), Some(lo), Some(hi)) = (
                            pr.get("m_Name").and_then(serde_json::Value::as_str),
                            pr.get("m_DefValue[1]").and_then(serde_json::Value::as_f64),
                            pr.get("m_DefValue[2]").and_then(serde_json::Value::as_f64),
                        ) else {
                            continue;
                        };
                        if hi > lo {
                            ranges.insert(
                                (sname.to_string(), pname.to_string()),
                                (lo as f32, hi as f32),
                            );
                        }
                    }
                }
            }
        }
    }
    (map, ranges, lists)
}

/// `m_DefTexture.m_DefaultName`: what the GPU samples when a material leaves the slot unbound.
pub type ShaderTexDefaultMap = HashMap<(String, String), String>;

static SHADER_TEX_DEFAULTS: OnceLock<ShaderTexDefaultMap> = OnceLock::new();

pub fn set_shader_tex_defaults(map: ShaderTexDefaultMap) {
    let _ = SHADER_TEX_DEFAULTS.set(map);
}

#[must_use]
pub fn shader_tex_default(shader: &str, prop: &str) -> Option<&'static str> {
    SHADER_TEX_DEFAULTS
        .get()?
        .get(&(shader.to_string(), prop.to_string()))
        .map(String::as_str)
}

#[must_use]
pub fn build_shader_tex_defaults(files: &[PathBuf]) -> ShaderTexDefaultMap {
    let mut out = ShaderTexDefaultMap::new();
    for path in files.iter().filter(|p| is_shader_bundle(p)) {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
            continue;
        };
        for entry in &bundle.files {
            let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
                continue;
            };
            for obj in sf.objects.iter().filter(|o| o.class_id == 48) {
                let Ok(v) = crate::unity::object_reader::read_object(&sf, obj) else {
                    continue;
                };
                let form = v.get("m_ParsedForm");
                let (Some(sname), Some(props)) = (
                    form.and_then(|p| p.get("m_Name"))
                        .and_then(serde_json::Value::as_str),
                    form.and_then(|p| p.pointer("/m_PropInfo/m_Props"))
                        .and_then(serde_json::Value::as_array),
                ) else {
                    continue;
                };
                for pr in props {
                    // `m_Type` 4 is ShaderLab's Texture kind.
                    if pr.get("m_Type").and_then(serde_json::Value::as_i64) != Some(4) {
                        continue;
                    }
                    if let (Some(pname), Some(def)) = (
                        pr.get("m_Name").and_then(serde_json::Value::as_str),
                        pr.pointer("/m_DefTexture/m_DefaultName")
                            .and_then(serde_json::Value::as_str),
                    ) {
                        out.insert((sname.to_string(), pname.to_string()), def.to_string());
                    }
                }
            }
        }
    }
    out
}

/// Extract a Shader's name (`m_ParsedForm.m_Name`) by scanning the object bytes.
/// `read_object` overreads on a compiled-shader blob, but the name is a plain
/// early string of the form `Torappu/...`, `Hidden/...` or `Custom/...`.
fn scan_shader_name(data: &[u8], start: usize, size: usize) -> Option<String> {
    let end = (start + size).min(data.len());
    if start >= end {
        return None;
    }
    let seg = &data[start..end];
    let is_name = |b: u8| b.is_ascii_graphic() || b == b' ';
    let mut i = 0usize;
    while i < seg.len() {
        if seg[i].is_ascii_uppercase() {
            let s = &seg[i..];
            let e = s.iter().position(|&b| !is_name(b)).unwrap_or(s.len());
            let run = &s[..e];
            if run.len() >= 10
                && run.contains(&b'/')
                && (run.starts_with(b"Torappu")
                    || run.starts_with(b"Hidden")
                    || run.starts_with(b"Custom"))
            {
                return Some(String::from_utf8_lossy(run).to_string());
            }
            i += e.max(1);
        } else {
            i += 1;
        }
    }
    None
}

/// True for a filename that looks like a shader bundle (`[uc]shaders.ab`,
/// `[uc]uishaders.ab`, `shaders/other.ab`, …).
// `name` is already lowercased below, so this is case-insensitive by construction.
#[allow(clippy::case_sensitive_file_extension_comparisons)]
fn is_shader_bundle(path: &Path) -> bool {
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !name.ends_with(".ab") {
        return false;
    }
    name.contains("shaders")
        || path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .is_some_and(|d| d.eq_ignore_ascii_case("shaders"))
}

/// One drawn pass (`m_Type` 0) of a shader's first sub-shader: its fixed `CullMode`, the name of the material float that sets it instead (empty or `<noninit>` for none) and that float's default.
pub type PassCull = (f64, String, Option<f64>);

pub type ShaderCullMap = HashMap<String, Vec<PassCull>>;

static SHADER_CULLS: OnceLock<ShaderCullMap> = OnceLock::new();

pub fn set_shader_culls(map: ShaderCullMap) {
    let _ = SHADER_CULLS.set(map);
}

#[must_use]
pub fn parsed_culls(shader: &serde_json::Value) -> Option<(String, Vec<PassCull>)> {
    let form = shader.get("m_ParsedForm")?;
    let name = form.get("m_Name")?.as_str()?.to_string();
    let default = |prop: &str| {
        form.pointer("/m_PropInfo/m_Props")?
            .as_array()?
            .iter()
            .find(|p| p.get("m_Name").and_then(serde_json::Value::as_str) == Some(prop))?
            .get("m_DefValue[0]")?
            .as_f64()
    };
    let passes = form.pointer("/m_SubShaders/0/m_Passes")?.as_array()?;
    let culls = passes
        .iter()
        .filter(|p| p.get("m_Type").and_then(serde_json::Value::as_i64) == Some(0))
        .filter_map(|p| {
            let c = p.pointer("/m_State/culling")?;
            let by = c.get("name")?.as_str()?.to_string();
            let d = default(&by);
            Some((c.get("val")?.as_f64()?, by, d))
        })
        .collect();
    Some((name, culls))
}

/// Unity `CullMode` (0 Off, 1 Front, 2 Back) over a shader's drawn passes: each pass's fixed value, or its named float as `float` gives it, else the shader's default. `None` when a float is unknown or the passes disagree.
#[must_use]
pub fn cull_of(passes: &[PassCull], float: impl Fn(&str) -> Option<f64>) -> Option<i64> {
    let mut found: Option<i64> = None;
    for (val, name, default) in passes {
        let v = if name.is_empty() || name == "<noninit>" {
            *val
        } else {
            float(name).or(*default)?
        };
        let c = v.round() as i64;
        if found.is_some_and(|f| f != c) {
            return None;
        }
        found = Some(c);
    }
    found
}

/// The cull a material draws with, by its shader name (`_shaderName`) and its saved floats; `None` for a shader no staged bundle holds.
#[must_use]
pub fn material_cull(mat: &serde_json::Value) -> Option<i64> {
    let shader = mat.get("_shaderName")?.as_str()?;
    let passes = SHADER_CULLS.get()?.get(shader)?;
    cull_of(passes, |k| {
        mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
            .and_then(serde_json::Value::as_f64)
    })
}

#[must_use]
pub fn build_shader_culls(files: &[PathBuf]) -> ShaderCullMap {
    let mut map = ShaderCullMap::new();
    for path in files.iter().filter(|p| is_shader_bundle(p)) {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
            continue;
        };
        for entry in &bundle.files {
            let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
                continue;
            };
            for obj in sf.objects.iter().filter(|o| o.class_id == 48) {
                if let Ok(v) = crate::unity::object_reader::read_object(&sf, obj)
                    && let Some((name, culls)) = parsed_culls(&v)
                {
                    map.insert(name, culls);
                }
            }
        }
    }
    map
}

/// One colour blend factor of a drawn pass: its fixed `BlendMode`, the material float that sets it instead and that float's default.
pub type PassFactor = (f64, String, Option<f64>);

/// Everything a drawn pass fixes beside its queue: the colour and alpha factors, both blend ops, the colour mask, the depth test and write, and the cull, each fixed or read from its named material float.
#[derive(Clone, Debug, PartialEq)]
pub struct PassFactors {
    pub src: PassFactor,
    pub dst: PassFactor,
    pub src_a: PassFactor,
    pub dst_a: PassFactor,
    pub op: PassFactor,
    pub op_a: PassFactor,
    pub mask: PassFactor,
    pub z_test: PassFactor,
    pub z_write: PassFactor,
    pub cull: PassFactor,
}

/// A shader's own render queue (the `QUEUE` tag of its first sub-shader, Geometry without one), the `[src, dst]` factors of each drawn pass and the rest of each pass's state.
#[derive(Clone, Debug, PartialEq)]
pub struct ShaderDraw {
    pub queue: Option<i64>,
    pub blends: Vec<[PassFactor; 2]>,
    pub states: Vec<PassFactors>,
}

pub type ShaderDrawMap = HashMap<String, ShaderDraw>;

static SHADER_DRAWS: OnceLock<ShaderDrawMap> = OnceLock::new();

pub fn set_shader_draws(map: ShaderDrawMap) {
    let _ = SHADER_DRAWS.set(map);
}

/// Unity's queue for a `QUEUE` tag: a named base with an optional signed offset.
#[must_use]
pub fn queue_of_tag(tag: &str) -> Option<i64> {
    let split = tag.find(['+', '-']).unwrap_or(tag.len());
    let base = match tag[..split].trim().to_ascii_lowercase().as_str() {
        "background" => 1000,
        "geometry" => 2000,
        "alphatest" => 2450,
        "geometrylast" => 2500,
        "transparent" => 3000,
        "overlay" => 4000,
        _ => return None,
    };
    let offset = match tag[split..].trim() {
        "" => 0,
        o => o.parse::<i64>().ok()?,
    };
    Some(base + offset)
}

#[must_use]
pub fn parsed_draw(shader: &serde_json::Value) -> Option<(String, ShaderDraw)> {
    let form = shader.get("m_ParsedForm")?;
    let name = form.get("m_Name")?.as_str()?.to_string();
    let default = |prop: &str| {
        form.pointer("/m_PropInfo/m_Props")?
            .as_array()?
            .iter()
            .find(|p| p.get("m_Name").and_then(serde_json::Value::as_str) == Some(prop))?
            .get("m_DefValue[0]")?
            .as_f64()
    };
    let sub = form.pointer("/m_SubShaders/0")?;
    let queue = match sub.pointer("/m_Tags/tags/QUEUE") {
        Some(tag) => queue_of_tag(tag.as_str()?),
        None => Some(2000),
    };
    let factor = |f: Option<&serde_json::Value>| {
        let by = f?.get("name")?.as_str()?.to_string();
        let d = default(&by);
        Some((f?.get("val")?.as_f64()?, by, d))
    };
    let passes = sub.get("m_Passes")?.as_array()?;
    let drawn = || {
        passes
            .iter()
            .filter(|p| p.get("m_Type").and_then(serde_json::Value::as_i64) == Some(0))
    };
    let blends = drawn()
        .filter_map(|p| {
            let rt = p.pointer("/m_State/rtBlend0")?;
            Some([factor(rt.get("srcBlend"))?, factor(rt.get("destBlend"))?])
        })
        .collect();
    let states = drawn()
        .filter_map(|p| {
            let state = p.get("m_State")?;
            let rt = state.get("rtBlend0")?;
            let src = factor(rt.get("srcBlend"))?;
            let dst = factor(rt.get("destBlend"))?;
            let op = factor(rt.get("blendOp"))?;
            Some(PassFactors {
                src_a: factor(rt.get("srcBlendAlpha")).unwrap_or_else(|| src.clone()),
                dst_a: factor(rt.get("destBlendAlpha")).unwrap_or_else(|| dst.clone()),
                op_a: factor(rt.get("blendOpAlpha")).unwrap_or_else(|| op.clone()),
                mask: factor(rt.get("colMask"))?,
                z_test: factor(state.get("zTest"))?,
                z_write: factor(state.get("zWrite"))?,
                cull: factor(state.get("culling"))?,
                src,
                dst,
                op,
            })
        })
        .collect();
    Some((
        name,
        ShaderDraw {
            queue,
            blends,
            states,
        },
    ))
}

/// A factor's value: fixed, or its named material float (the shader's default without one); `None` when the float is unknown.
fn factor_value(
    (val, name, default): &PassFactor,
    float: &impl Fn(&str) -> Option<f64>,
) -> Option<i64> {
    let v = if name.is_empty() || name == "<noninit>" {
        *val
    } else {
        float(name).or(*default)?
    };
    Some(v.round() as i64)
}

/// `[src, dst]` over a shader's drawn passes, each factor fixed or read from its named float; `None` when a float is unknown, the passes disagree or there is none.
#[must_use]
pub fn blend_of(
    blends: &[[PassFactor; 2]],
    float: impl Fn(&str) -> Option<f64>,
) -> Option<[i64; 2]> {
    let mut found: Option<[i64; 2]> = None;
    for [src, dst] in blends {
        let b = [factor_value(src, &float)?, factor_value(dst, &float)?];
        if found.is_some_and(|f| f != b) {
            return None;
        }
        found = Some(b);
    }
    found
}

/// A pass's state as Unity's enums give it: `BlendMode` factors, `BlendOp` (0 Add), the colour mask bits, `CompareFunction` for the depth test (0 Disabled, 4 LEqual, 8 Always), the depth write flag and `CullMode`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct PassState {
    pub src_rgb: i64,
    pub dst_rgb: i64,
    pub src_a: i64,
    pub dst_a: i64,
    pub op_rgb: i64,
    pub op_a: i64,
    pub color_mask: i64,
    pub z_test: i64,
    pub z_write: i64,
    pub cull: i64,
}

impl PassState {
    #[must_use]
    pub fn to_json(self) -> serde_json::Value {
        serde_json::json!({
            "srcRGB": self.src_rgb,
            "dstRGB": self.dst_rgb,
            "srcA": self.src_a,
            "dstA": self.dst_a,
            "opRGB": self.op_rgb,
            "opA": self.op_a,
            "colorMask": self.color_mask,
            "zTest": self.z_test,
            "zWrite": self.z_write,
            "cull": self.cull,
        })
    }
}

/// The state of a shader's drawn passes with each factor resolved through `float`; `None` when a float is unknown, the passes disagree or there is none.
#[must_use]
pub fn pass_of(passes: &[PassFactors], float: impl Fn(&str) -> Option<f64>) -> Option<PassState> {
    let mut found: Option<PassState> = None;
    for p in passes {
        let state = PassState {
            src_rgb: factor_value(&p.src, &float)?,
            dst_rgb: factor_value(&p.dst, &float)?,
            src_a: factor_value(&p.src_a, &float)?,
            dst_a: factor_value(&p.dst_a, &float)?,
            op_rgb: factor_value(&p.op, &float)?,
            op_a: factor_value(&p.op_a, &float)?,
            color_mask: factor_value(&p.mask, &float)?,
            z_test: factor_value(&p.z_test, &float)?,
            z_write: factor_value(&p.z_write, &float)?,
            cull: factor_value(&p.cull, &float)?,
        };
        if found.is_some_and(|f| f != state) {
            return None;
        }
        found = Some(state);
    }
    found
}

/// The pass a material draws with, by its shader name (`_shaderName`) and its saved floats; `None` for a shader no staged bundle holds.
#[must_use]
pub fn material_pass(mat: &serde_json::Value) -> Option<PassState> {
    let draw = SHADER_DRAWS.get()?.get(mat.get("_shaderName")?.as_str()?)?;
    pass_of(&draw.states, |k| {
        mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
            .and_then(serde_json::Value::as_f64)
    })
}

/// The queue a material draws in (its own when set, else its shader's) and its colour blend; `None` for a shader no staged bundle holds.
#[must_use]
pub fn material_draw(mat: &serde_json::Value) -> Option<(Option<i64>, Option<[i64; 2]>)> {
    let draw = SHADER_DRAWS.get()?.get(mat.get("_shaderName")?.as_str()?)?;
    let own = mat
        .get("m_CustomRenderQueue")
        .and_then(serde_json::Value::as_i64)
        .filter(|&q| q >= 0);
    let blend = blend_of(&draw.blends, |k| {
        mat.pointer(&format!("/m_SavedProperties/m_Floats/{k}"))
            .and_then(serde_json::Value::as_f64)
    });
    Some((own.or(draw.queue), blend))
}

#[must_use]
pub fn build_shader_draws(files: &[PathBuf]) -> ShaderDrawMap {
    let mut map = ShaderDrawMap::new();
    for path in files.iter().filter(|p| is_shader_bundle(p)) {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
            continue;
        };
        for entry in &bundle.files {
            let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
                continue;
            };
            for obj in sf.objects.iter().filter(|o| o.class_id == 48) {
                if let Ok(v) = crate::unity::object_reader::read_object(&sf, obj)
                    && let Some((name, draw)) = parsed_draw(&v)
                {
                    map.insert(name, draw);
                }
            }
        }
    }
    map
}

/// Build a `(CAB, path_id) -> shader_name` map from every shader bundle among
/// `files`. Empty when none are present (reticle detection then just stays off).
#[must_use]
pub fn build_shader_map(files: &[PathBuf]) -> ShaderMap {
    let mut map = ShaderMap::new();
    for path in files.iter().filter(|p| is_shader_bundle(p)) {
        let Ok(bytes) = std::fs::read(path) else {
            continue;
        };
        let Ok(bundle) = crate::unity::bundle::BundleFile::parse(bytes) else {
            continue;
        };
        for entry in &bundle.files {
            let cab = entry.path.clone();
            let Ok(sf) = SerializedFile::parse(entry.data.clone()) else {
                continue;
            };
            for obj in &sf.objects {
                if obj.class_id != 48 {
                    continue;
                }
                if let Some(name) =
                    scan_shader_name(&sf.data, obj.byte_start as usize, obj.byte_size as usize)
                {
                    map.insert((cab.clone(), obj.path_id), name);
                }
            }
        }
    }
    map
}

/// Resolve a material's `m_Shader` `PPtr` (`file_id`, `path_id`) to a shader name,
/// following the `SerializedFile`'s `externals` table. `file_id == 0` means the
/// shader is in this same file (dynchars never inline shaders, so unresolved).
#[must_use]
pub fn resolve_shader<'a>(
    externals: &[crate::unity::serialized_file::FileIdentifier],
    file_id: i64,
    path_id: i64,
    map: &'a ShaderMap,
) -> Option<&'a str> {
    if file_id <= 0 {
        return None;
    }
    let dep = externals.get((file_id - 1) as usize)?;
    map.get(&(dep.cab_name().to_string(), path_id))
        .map(String::as_str)
}
