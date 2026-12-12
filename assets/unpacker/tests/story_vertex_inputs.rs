use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    adapt_systems, custom_stream_gaps, mesh_choice, ram_mesh_coloured,
};

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn ram_mesh(col: Option<Vec<f64>>) -> Value {
    let mut s = json!({
        "name": "flow",
        "renderMode": "mesh",
        "ram": { "kind": "disturb", "mainTex": 0 },
        "mesh": { "pos": [0.0, 0.0, 1.0, 0.0, 0.0, 1.0], "uv": [0.0, 0.0, 1.0, 0.0, 0.0, 1.0], "idx": [0, 1, 2] },
    });
    if let Some(c) = col {
        s["mesh"]["col"] = json!(c);
    }
    s
}

fn needs(meta: &Value, i: usize) -> Vec<String> {
    serde_json::from_value(meta["systems"][i]["storyNeeds"].clone()).unwrap_or_default()
}

#[test]
fn a_story_ram_mesh_with_vertex_colour_needs_the_mesh_colour_product() {
    let edge = vec![1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.5];
    let mut plain_mesh = ram_mesh(Some(edge.clone()));
    plain_mesh.as_object_mut().unwrap().remove("ram");
    let mut quad = ram_mesh(Some(edge.clone()));
    quad["renderMode"] = json!("billboard");
    let mut meta = json!({
        "textures": [],
        "systems": [ram_mesh(Some(edge)), ram_mesh(None), plain_mesh, quad],
    });
    assert!(ram_mesh_coloured(&meta["systems"][0]));
    adapt_systems(&mut meta);
    assert!(needs(&meta, 0).contains(&"ramMeshColor".to_string()));
    for i in 1..4 {
        assert!(
            !needs(&meta, i).contains(&"ramMeshColor".to_string()),
            "system {i}"
        );
    }
}

#[test]
fn a_mesh_renderer_with_several_meshes_is_a_per_particle_choice() {
    let one =
        json!({ "m_Mesh": pptr(5), "m_Mesh1": pptr(0), "m_Mesh2": pptr(0), "m_Mesh3": pptr(0) });
    let three =
        json!({ "m_Mesh": pptr(5), "m_Mesh1": pptr(6), "m_Mesh2": pptr(7), "m_Mesh3": pptr(0) });
    assert!(!mesh_choice(&one));
    assert!(mesh_choice(&three));
    assert!(!mesh_choice(&json!({ "m_Mesh": pptr(5) })));
}

fn renderer_with(
    keywords: &str,
    custom: bool,
    streams: &[i64],
) -> (HashMap<i64, (i32, Value)>, Value) {
    let mut o = HashMap::new();
    o.insert(
        9,
        (21, json!({ "_shaderName": "Torappu/Particles/Ram/Disturb(CustomData)", "m_ShaderKeywords": keywords })),
    );
    let r = json!({ "m_Materials": [pptr(9)], "m_UseCustomVertexStreams": custom, "m_VertexStreams": streams });
    (o, r)
}

#[test]
fn a_program_reading_the_custom_stream_is_held_when_the_renderer_does_not_send_it() {
    let full = [0, 1, 3, 4, 34, 38];
    let cases: [(&str, bool, &[i64], &[&str]); 6] = [
        ("_HGCUSTOMVERTEXSTREAM_ON", true, &full, &[]),
        ("_HGCUSTOMVERTEXSTREAM_ON", true, &[0, 1, 3, 4, 34, 36], &[]),
        (
            "_HGCUSTOMVERTEXSTREAM_ON",
            false,
            &full,
            &["customStreamUnsent"],
        ),
        (
            "_HGCUSTOMVERTEXSTREAM_ON",
            true,
            &[0, 1, 3, 4],
            &["customStreamUnsent"],
        ),
        (
            "_HGCUSTOMVERTEXSTREAM_ON",
            true,
            &[0, 1, 3, 4, 34, 36, 5],
            &["uv2Stream"],
        ),
        ("", false, &[0, 1, 3, 4], &[]),
    ];
    for (kw, custom, streams, want) in cases {
        let (o, r) = renderer_with(kw, custom, streams);
        assert_eq!(
            custom_stream_gaps(&o, &r),
            want.to_vec(),
            "{kw:?} custom={custom} {streams:?}"
        );
    }
}
