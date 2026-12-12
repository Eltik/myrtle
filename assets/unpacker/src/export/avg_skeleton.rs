//! `SkeletonGraphic`s inside story UI prefabs: the skeleton text, its atlas, the page texture and the
//! component fields the reader poses and shades it from (spine-unity 3.8, one canvas renderer).

use std::collections::HashMap;
use std::path::Path;

use serde_json::{Value, json};

use super::spine::get_path_id;

type Objects = HashMap<i64, (i32, Value)>;

pub const SHADER: &str = "Spine/SkeletonGraphic";

/// `Blend One OneMinusSrcAlpha`, the shader's only pass.
pub const BLEND: [i64; 2] = [1, 10];

/// Keyword sets with a compiled `Spine/SkeletonGraphic` variant in the client: straight-alpha input
/// and canvas-group compatibility only ever together, alpha clip with or without them.
const VARIANTS: &[&[&str]] = &[
    &[],
    &["_CANVAS_GROUP_COMPATIBLE", "_STRAIGHT_ALPHA_INPUT"],
    &["UNITY_UI_ALPHACLIP"],
    &[
        "UNITY_UI_ALPHACLIP",
        "_CANVAS_GROUP_COMPATIBLE",
        "_STRAIGHT_ALPHA_INPUT",
    ],
];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AtlasPage {
    pub name: String,
    pub size: [u32; 2],
}

/// Pages of a spine 3.8 atlas: a header line followed by its `size:` line.
#[must_use]
pub fn atlas_pages(text: &str) -> Vec<AtlasPage> {
    let lines: Vec<&str> = text.lines().map(str::trim_end).collect();
    let mut out = Vec::new();
    for w in lines.windows(2) {
        let (head, next) = (w[0], w[1].trim_start());
        if head.is_empty() || head.starts_with(char::is_whitespace) {
            continue;
        }
        let Some(size) = next.strip_prefix("size:") else {
            continue;
        };
        let mut it = size.split(',').map(|s| s.trim().parse::<u32>());
        if let (Some(Ok(w)), Some(Ok(h))) = (it.next(), it.next()) {
            out.push(AtlasPage {
                name: head.to_string(),
                size: [w, h],
            });
        }
    }
    out
}

fn obj<'a>(objects: &'a Objects, v: Option<&Value>, class: i32) -> Option<&'a Value> {
    let pid = v.and_then(get_path_id).filter(|&p| p != 0)?;
    match objects.get(&pid) {
        Some((c, o)) if *c == class => Some(o),
        _ => None,
    }
}

fn on(v: &Value, k: &str) -> bool {
    match v.get(k) {
        Some(Value::Bool(b)) => *b,
        Some(n) => n.as_i64().is_some_and(|n| n != 0),
        None => false,
    }
}

fn rgba(v: Option<&Value>) -> [f64; 4] {
    let c = |k: &str| {
        v.and_then(|v| v.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(1.0)
    };
    [c("r"), c("g"), c("b"), c("a")]
}

fn keywords(mat: &Value) -> Vec<String> {
    let mut k: Vec<String> = mat
        .get("m_ValidKeywords")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect();
    if let Some(s) = mat.get("m_ShaderKeywords").and_then(Value::as_str) {
        k.extend(s.split_whitespace().map(str::to_string));
    }
    k.sort();
    k.dedup();
    k
}

fn inline_blend(form: &Value) -> Option<[i64; 2]> {
    let rt = form.pointer("/m_SubShaders/0/m_Passes/0/m_State/rtBlend0")?;
    let fixed = |k: &str| {
        let f = rt.get(k)?;
        let name = f.get("name").and_then(Value::as_str).unwrap_or("");
        (name.is_empty() || name == "<noninit>")
            .then(|| f.get("val").and_then(Value::as_f64))
            .flatten()
            .map(|v| v as i64)
    };
    Some([fixed("srcBlend")?, fixed("destBlend")?])
}

pub struct SkeletonFiles<'a> {
    pub dir: &'a Path,
    pub rel: &'a str,
    pub stem: String,
}

/// The `skeleton` entry of a `SkeletonGraphic` node, or why it cannot be drawn exactly. `blend` is the
/// material shader's pass blend; `page` exports a texture and returns its doc index and size.
///
/// # Errors
/// Names the first field the reader would not reproduce.
pub fn skeleton_json(
    objects: &Objects,
    sg: &Value,
    blend: Option<[i64; 2]>,
    page: &mut dyn FnMut(i64) -> Option<(usize, [u32; 2])>,
    files: &SkeletonFiles,
) -> Result<Value, String> {
    for (k, why) in [
        ("allowMultipleCanvasRenderers", "several canvas renderers"),
        ("freeze", "frozen"),
        ("enableSeparatorSlots", "separator slots"),
    ] {
        if on(sg, k) {
            return Err(why.into());
        }
    }
    let settings = sg
        .pointer("/meshGenerator/settings")
        .cloned()
        .unwrap_or(json!({}));
    if on(&settings, "tintBlack") {
        return Err("tint black".into());
    }
    let data = obj(objects, sg.get("skeletonDataAsset"), 114).ok_or("skeleton data unresolved")?;
    if data
        .get("skeletonDataModifiers")
        .and_then(Value::as_array)
        .is_some_and(|a| !a.is_empty())
    {
        return Err("skeleton data modifiers".into());
    }
    let text = obj(objects, data.get("skeletonJSON"), 49)
        .and_then(|t| t.get("m_Script"))
        .and_then(Value::as_str)
        .ok_or("skeleton text unresolved")?;
    let parsed: Value = serde_json::from_str(text.trim_start_matches('\u{feff}'))
        .map_err(|_| "binary skeleton".to_string())?;
    let version = parsed
        .pointer("/skeleton/spine")
        .and_then(Value::as_str)
        .unwrap_or("");
    if !version.starts_with("3.8.") {
        return Err(format!("spine {version}"));
    }
    let atlases: Vec<&Value> = data
        .get("atlasAssets")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|a| obj(objects, Some(a), 114))
        .collect();
    let [atlas] = atlases.as_slice() else {
        return Err(format!("{} atlases", atlases.len()));
    };
    let atlas_text = obj(objects, atlas.get("atlasFile"), 49)
        .and_then(|t| t.get("m_Script"))
        .and_then(Value::as_str)
        .ok_or("atlas text unresolved")?;
    let pages = atlas_pages(atlas_text);
    let [declared] = pages.as_slice() else {
        return Err(format!("{} atlas pages", pages.len()));
    };
    let primary = atlas
        .get("materials")
        .and_then(Value::as_array)
        .and_then(|m| m.first())
        .and_then(|m| obj(objects, Some(m), 21))
        .ok_or("atlas material unresolved")?;
    let tex_pid = primary
        .pointer("/m_SavedProperties/m_TexEnvs/_MainTex/m_Texture")
        .and_then(get_path_id)
        .filter(|&p| p != 0)
        .ok_or("page texture unbound")?;
    let (tex, size) = page(tex_pid).ok_or("page texture unresolved")?;
    if size != declared.size {
        return Err(format!(
            "page {}x{} declared {}x{}",
            size[0], size[1], declared.size[0], declared.size[1]
        ));
    }
    let mat = obj(objects, sg.get("m_Material"), 21).ok_or("material unresolved")?;
    let inline = obj(objects, mat.get("m_Shader"), 48).and_then(|s| s.get("m_ParsedForm"));
    let shader = mat
        .get("_shaderName")
        .or_else(|| inline?.get("m_Name"))
        .and_then(Value::as_str)
        .unwrap_or("");
    let blend = blend.or_else(|| inline_blend(inline?));
    if shader != SHADER {
        return Err(format!("shader {shader}"));
    }
    if blend != Some(BLEND) {
        return Err(format!("blend {blend:?}"));
    }
    let kw = keywords(mat);
    if !VARIANTS
        .iter()
        .any(|v| v.len() == kw.len() && v.iter().zip(&kw).all(|(a, b)| a == b))
    {
        return Err(format!("keywords {}", kw.join(" ")));
    }
    let has = |k: &str| kw.iter().any(|x| x == k);
    std::fs::create_dir_all(files.dir).map_err(|e| e.to_string())?;
    let json_name = format!("{}.json", files.stem);
    let atlas_name = format!("{}.atlas", files.stem);
    std::fs::write(files.dir.join(&json_name), text).map_err(|e| e.to_string())?;
    std::fs::write(files.dir.join(&atlas_name), atlas_text).map_err(|e| e.to_string())?;
    let s = |k: &str| sg.get(k).and_then(Value::as_str).unwrap_or("");
    Ok(json!({
        "json": format!("{}/{json_name}", files.rel),
        "atlas": format!("{}/{atlas_name}", files.rel),
        "page": tex,
        "pageName": declared.name,
        "scale": data.get("scale").and_then(Value::as_f64).unwrap_or(0.01),
        "animation": s("startingAnimation"),
        "loop": on(sg, "startingLoop"),
        "timeScale": sg.get("timeScale").and_then(Value::as_f64).unwrap_or(1.0),
        "skin": s("initialSkinName"),
        "flip": [on(sg, "initialFlipX"), on(sg, "initialFlipY")],
        "color": rgba(sg.get("m_Color")),
        "enabled": sg.get("m_Enabled").is_none_or(|_| on(sg, "m_Enabled")),
        "maskable": sg.get("m_Maskable").is_none_or(|_| on(sg, "m_Maskable")),
        "pma": on(&settings, "pmaVertexColors"),
        "clipping": on(&settings, "useClipping"),
        "straight": has("_STRAIGHT_ALPHA_INPUT"),
        "canvasGroup": has("_CANVAS_GROUP_COMPATIBLE"),
        "alphaClip": has("UNITY_UI_ALPHACLIP"),
        "tint": rgba(mat.pointer("/m_SavedProperties/m_Colors/_Color")),
    }))
}
