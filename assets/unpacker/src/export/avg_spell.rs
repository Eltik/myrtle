//! `[spellsticker]` prefabs (`avg/spellsticker`): the `[ui].json` of `avg_ui` plus what its Texts and layout groups serialize.
use std::collections::HashMap;
use std::path::Path;

use serde_json::{Value, json};

use super::avg_ui;

type Objects = HashMap<i64, (i32, Value)>;

pub const SPELL_ROOT: &str = "spine/avg/spellsticker";

fn pid(v: Option<&Value>) -> i64 {
    v.and_then(|p| p.get("m_PathID"))
        .and_then(Value::as_i64)
        .unwrap_or(0)
}

fn f(v: &Value, k: &str) -> Value {
    v.get(k).cloned().unwrap_or(Value::Null)
}

fn go_name(objects: &Objects, go: i64) -> String {
    objects
        .get(&go)
        .and_then(|(_, g)| g.get("m_Name"))
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string()
}

/// `a/b/c` names of every GameObject that carries a RectTransform, keyed by GameObject.
fn go_paths(objects: &Objects) -> HashMap<i64, String> {
    let mut rt_go: HashMap<i64, (i64, i64)> = HashMap::new();
    for (p, (c, v)) in objects {
        if *c == 224 {
            rt_go.insert(*p, (pid(v.get("m_GameObject")), pid(v.get("m_Father"))));
        }
    }
    let mut out = HashMap::new();
    for (go, father) in rt_go.values() {
        let mut parts = vec![go_name(objects, *go)];
        let mut up = *father;
        while let Some((g, fa)) = rt_go.get(&up) {
            parts.push(go_name(objects, *g));
            up = *fa;
        }
        parts.reverse();
        out.insert(*go, parts.join("/"));
    }
    out
}

fn node_path(nodes: &[Value], mut i: usize) -> String {
    let mut parts = Vec::new();
    loop {
        parts.push(nodes[i]["name"].as_str().unwrap_or("").to_string());
        match nodes[i]["parent"]
            .as_u64()
            .and_then(|p| usize::try_from(p).ok())
        {
            Some(p) => i = p,
            None => break,
        }
    }
    parts.reverse();
    parts.join("/")
}

/// The serialized layout and text inputs of one GameObject's behaviours, by the fields each one has.
fn extras(behaviours: &[&Value]) -> serde_json::Map<String, Value> {
    let mut out = serde_json::Map::new();
    let font = behaviours
        .iter()
        .find_map(|b| b.get("_fontName").and_then(Value::as_str));
    for b in behaviours {
        if flag(b.get("m_Enabled")) == Some(false) {
            continue;
        }
        if let Some(fd) = b.get("m_FontData") {
            out.insert(
                "text".into(),
                json!({
                    "font": font,
                    "size": f(fd, "m_FontSize"),
                    "minSize": f(fd, "m_MinSize"),
                    "maxSize": f(fd, "m_MaxSize"),
                    "bestFit": flag(fd.get("m_BestFit")) == Some(true),
                    "style": f(fd, "m_FontStyle"),
                    "alignment": f(fd, "m_Alignment"),
                    "alignByGeometry": flag(fd.get("m_AlignByGeometry")) == Some(true),
                    "lineSpacing": f(fd, "m_LineSpacing"),
                    "richText": flag(fd.get("m_RichText")) == Some(true),
                    "hOverflow": f(fd, "m_HorizontalOverflow"),
                    "vOverflow": f(fd, "m_VerticalOverflow"),
                    "color": color(b.get("m_Color")),
                    "input": f(b, "m_InputText"),
                }),
            );
        } else if b.get("m_ChildControlWidth").is_some() {
            let p = b.get("m_Padding").cloned().unwrap_or(Value::Null);
            out.insert(
                "layoutGroup".into(),
                json!({
                    "padding": [f(&p, "m_Left"), f(&p, "m_Right"), f(&p, "m_Top"), f(&p, "m_Bottom")],
                    "spacing": f(b, "m_Spacing"),
                    "childAlignment": f(b, "m_ChildAlignment"),
                    "reverse": flag(b.get("m_ReverseArrangement")) == Some(true),
                    "control": [flag(b.get("m_ChildControlWidth")) == Some(true), flag(b.get("m_ChildControlHeight")) == Some(true)],
                    "forceExpand": [flag(b.get("m_ChildForceExpandWidth")) == Some(true), flag(b.get("m_ChildForceExpandHeight")) == Some(true)],
                    "useScale": [flag(b.get("m_ChildScaleWidth")) == Some(true), flag(b.get("m_ChildScaleHeight")) == Some(true)],
                }),
            );
        } else if b.get("m_HorizontalFit").is_some() {
            out.insert(
                "fitter".into(),
                json!([f(b, "m_HorizontalFit"), f(b, "m_VerticalFit")]),
            );
        } else if b.get("m_IgnoreLayout").is_some() {
            let mut le = json!({
                "ignore": flag(b.get("m_IgnoreLayout")) == Some(true),
                "min": [f(b, "m_MinWidth"), f(b, "m_MinHeight")],
                "preferred": [f(b, "m_PreferredWidth"), f(b, "m_PreferredHeight")],
                "flexible": [f(b, "m_FlexibleWidth"), f(b, "m_FlexibleHeight")],
                "priority": f(b, "m_LayoutPriority"),
            });
            if b.get("useMaxWidth").is_some() {
                le["max"] = json!([
                    if flag(b.get("useMaxWidth")) == Some(true) {
                        f(b, "maxWidth")
                    } else {
                        Value::Null
                    },
                    if flag(b.get("useMaxHeight")) == Some(true) {
                        f(b, "maxHeight")
                    } else {
                        Value::Null
                    },
                ]);
            }
            out.insert("layoutElement".into(), le);
        } else if b.get("_writeChannel").is_some() {
            out.insert(
                "stencil".into(),
                json!({
                    "read": f(b, "_readChannel"),
                    "write": f(b, "_writeChannel"),
                    "comp": f(b, "_comp"),
                    "op": f(b, "_opt"),
                    "colorMask": f(b, "_colorMask"),
                }),
            );
        }
    }
    out
}

fn flag(v: Option<&Value>) -> Option<bool> {
    match v? {
        Value::Bool(b) => Some(*b),
        n => n.as_i64().map(|n| n != 0),
    }
}

fn color(v: Option<&Value>) -> Value {
    let c = |k: &str| {
        v.and_then(|x| x.get(k))
            .and_then(Value::as_f64)
            .unwrap_or(1.0)
    };
    json!([c("r"), c("g"), c("b"), c("a")])
}

/// Attach each node's `text`, `layoutGroup`, `fitter`, `layoutElement` and `stencil` inputs, matched by GameObject path.
pub fn annotate(doc: &mut Value, objects: &Objects) {
    let paths = go_paths(objects);
    let mut by_path: HashMap<&str, Vec<&Value>> = HashMap::new();
    for (c, v) in objects.values() {
        if *c == 114
            && let Some(p) = paths.get(&pid(v.get("m_GameObject")))
        {
            by_path.entry(p.as_str()).or_default().push(v);
        }
    }
    let Some(nodes) = doc.get_mut("nodes").and_then(Value::as_array_mut) else {
        return;
    };
    let keyed: Vec<String> = (0..nodes.len()).map(|i| node_path(nodes, i)).collect();
    for (i, key) in keyed.iter().enumerate() {
        if let Some(bs) = by_path.get(key.as_str()) {
            for (k, v) in extras(bs) {
                nodes[i][k] = v;
            }
        }
    }
}

/// Export a spell sticker bundle's prefab as `<out>/<SPELL_ROOT>/<stem>/<stem>[ui].json`, its texts and layout annotated.
pub fn export_spell(
    objects: &Objects,
    resources: &HashMap<String, Vec<u8>>,
    out_root: &Path,
    stem: &str,
) -> avg_ui::UiSummary {
    let Some(&root) = avg_ui::ui_roots(objects).first() else {
        return avg_ui::UiSummary::default();
    };
    let tex_rel = format!("{stem}[ui]");
    let dir = out_root.join(SPELL_ROOT).join(stem);
    let scratch =
        std::env::temp_dir().join(format!("avg_spell_held_{}_{stem}", std::process::id()));
    let (probe, mut held) = avg_ui::build_ui(objects, resources, root, &scratch, &tex_rel);
    let _ = std::fs::remove_dir_all(&scratch);
    let evented = probe["clips"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|c| !matches!(c["wrap"].as_i64(), Some(2 | 4)) && c["play"].as_i64() != Some(0));
    let need = held
        .held
        .as_ref()
        .map(|h| h.0)
        .or(evented.then_some(avg_ui::CLIP_WRAP_NEED));
    if let Some(need) = need {
        held.withheld = Some(avg_ui::HELD_WHY);
        held.files = usize::from(
            std::fs::create_dir_all(&dir).is_ok()
                && serde_json::to_string(&avg_ui::held_doc(
                    &probe["name"],
                    need,
                    &avg_ui::ui_share_groups(&probe),
                ))
                .is_ok_and(|text| {
                    super::failures::write(dir.join(format!("{stem}[ui].json")), text).is_ok()
                }),
        );
        return held;
    }
    let (mut doc, mut summary) =
        avg_ui::build_ui(objects, resources, root, &dir.join(&tex_rel), &tex_rel);
    annotate(&mut doc, objects);
    if std::fs::create_dir_all(&dir).is_ok()
        && let Ok(text) = serde_json::to_string(&doc)
        && super::failures::write(dir.join(format!("{stem}[ui].json")), text).is_ok()
    {
        summary.files = 1 + doc["textures"].as_array().map_or(0, Vec::len);
    }
    summary
}
