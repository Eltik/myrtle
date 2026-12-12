use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};
use unpacker::export::particles::head_streams_off;
use unpacker::export::shader_map::set_shader_props;

const DISTURB_CD: &str = "Torappu/Particles/Disturb/Disturb(CustomData)";
const PLAIN: &str = "Torappu/Particles/Additive";

fn objects(shader: &str, keywords: Value) -> (HashMap<i64, (i32, Value)>, Value) {
    let mut o = HashMap::new();
    o.insert(
        30,
        (
            21,
            json!({ "m_Name": "m", "_shaderName": shader, "m_ValidKeywords": keywords }),
        ),
    );
    (
        o,
        json!({ "m_Materials": [{ "m_FileID": 0, "m_PathID": 30 }] }),
    )
}

#[test]
fn a_toggled_program_reads_custom_streams_only_with_the_keyword() {
    set_shader_props(HashMap::from([
        (
            DISTURB_CD.to_string(),
            HashSet::from(["_HGCustomVertexStream".to_string()]),
        ),
        (PLAIN.to_string(), HashSet::new()),
    ]));
    let (o, r) = objects(DISTURB_CD, json!([]));
    assert!(head_streams_off(&o, Some(&r)));
    let (o, r) = objects(DISTURB_CD, json!(["_HGCUSTOMVERTEXSTREAM_ON"]));
    assert!(!head_streams_off(&o, Some(&r)));
    let (o, r) = objects(PLAIN, json!([]));
    assert!(!head_streams_off(&o, Some(&r)));
    let (o, r) = objects("Unknown/Shader", json!([]));
    assert!(!head_streams_off(&o, Some(&r)));
    assert!(!head_streams_off(&o, None));
}
