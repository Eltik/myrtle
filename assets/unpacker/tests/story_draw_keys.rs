use serde_json::{Value, json};
use std::collections::HashMap;
use unpacker::export::avg_effect::{draw_keys, mention_ranks, object_ref, stash_draw_keys};
use unpacker::unity::serialized_file::ObjectInfo;

fn pptr(file: i64, path: i64) -> Value {
    json!({ "m_FileID": file, "m_PathID": path })
}

#[test]
fn own_objects_rank_by_first_mention_in_the_preload_table() {
    let bundle = json!({ "m_PreloadTable": [
        pptr(1, 40), pptr(2, -7), pptr(0, 30), pptr(0, -9), pptr(1, 30), pptr(0, 30), pptr(0, 12), pptr(0, -9), pptr(0, 5)
    ] });
    let ranks = mention_ranks(&bundle);
    let mut got: Vec<(i64, usize)> = ranks.into_iter().collect();
    got.sort_by_key(|&(_, rank)| rank);
    assert_eq!(got, vec![(30, 0), (-9, 1), (12, 2), (5, 3)]);
}

#[test]
fn a_bundle_object_without_a_preload_table_ranks_nothing() {
    assert!(mention_ranks(&json!({})).is_empty());
    assert!(mention_ranks(&json!({ "m_PreloadTable": [] })).is_empty());
    assert!(mention_ranks(&json!({ "m_PreloadTable": [pptr(3, 8)] })).is_empty());
    assert!(mention_ranks(&json!({ "m_PreloadTable": [{ "m_PathID": 8 }] })).is_empty());
}

#[test]
fn an_object_is_named_by_its_file_and_path_id() {
    assert_eq!(object_ref("CAB-a", -12), "CAB-a:-12");
    assert_ne!(object_ref("CAB-a", 12), object_ref("CAB-b", 12));
}

#[test]
fn a_member_carries_its_renderer_s_rank_and_its_material_s_two_names() {
    let renderer = json!({ "_entry": 7, "_ref": "no", "_shaderRef": "no" });
    let mat = json!({ "_ref": "CAB-a:3", "_shaderRef": "CAB-s:9", "_entry": 99 });
    let mut member = json!({ "name": "glow" });
    draw_keys(&mut member, &renderer, Some(&mat));
    assert_eq!(
        member,
        json!({ "name": "glow", "entry": 7, "materialKey": "CAB-a:3", "shaderKey": "CAB-s:9" })
    );
    let mut bare = json!({ "name": "glow" });
    draw_keys(&mut bare, &json!({}), None);
    assert_eq!(bare, json!({ "name": "glow" }));
    let mut half = json!({});
    draw_keys(
        &mut half,
        &json!({ "_entry": 0 }),
        Some(&json!({ "_shaderRef": "s" })),
    );
    assert_eq!(half, json!({ "entry": 0, "shaderKey": "s" }));
}

fn info(class_id: i32, path_id: i64) -> ObjectInfo {
    ObjectInfo {
        path_id,
        byte_start: 0,
        byte_size: 0,
        type_index: 0,
        class_id,
    }
}

#[test]
fn renderers_and_systems_are_stashed_their_rank_and_nothing_else_is() {
    let ranks = HashMap::from([(7, 3), (8, 0)]);
    let cab_of = |_: i64| "CAB-x".to_string();
    for class_id in [23, 96, 120, 198, 199] {
        let mut val = json!({});
        stash_draw_keys(&mut val, &info(class_id, 7), "CAB-a", &ranks, &cab_of);
        assert_eq!(val, json!({ "_entry": 3 }), "{class_id}");
        let mut unranked = json!({});
        stash_draw_keys(&mut unranked, &info(class_id, 9), "CAB-a", &ranks, &cab_of);
        assert_eq!(unranked, json!({}), "{class_id}");
    }
    for class_id in [1, 4, 33, 43, 95, 114] {
        let mut val = json!({});
        stash_draw_keys(&mut val, &info(class_id, 8), "CAB-a", &ranks, &cab_of);
        assert_eq!(val, json!({}), "{class_id}");
    }
}

#[test]
fn a_material_is_stashed_its_own_name_and_its_shader_s_by_file() {
    let ranks = HashMap::from([(5, 2)]);
    let cab_of = |fid: i64| format!("CAB-ext{fid}");
    let mut outer = json!({ "m_Shader": pptr(2, 40) });
    stash_draw_keys(&mut outer, &info(21, 5), "CAB-a", &ranks, &cab_of);
    assert_eq!(
        outer,
        json!({ "m_Shader": pptr(2, 40), "_ref": "CAB-a:5", "_shaderRef": "CAB-ext2:40" })
    );
    let mut inner = json!({ "m_Shader": pptr(0, -4) });
    stash_draw_keys(&mut inner, &info(21, 6), "CAB-a", &ranks, &cab_of);
    assert_eq!(
        inner,
        json!({ "m_Shader": pptr(0, -4), "_ref": "CAB-a:6", "_shaderRef": "CAB-a:-4" })
    );
    let mut bare = json!({ "m_Shader": { "m_PathID": 4 } });
    stash_draw_keys(&mut bare, &info(21, 6), "CAB-a", &ranks, &cab_of);
    assert_eq!(
        bare,
        json!({ "m_Shader": { "m_PathID": 4 }, "_ref": "CAB-a:6" })
    );
}
