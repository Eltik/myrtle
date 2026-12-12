use serde_json::{Value, json};
use std::collections::HashMap;
use unpacker::export::avg_effect::{
    PASS_STATE_NEED, Summary, hold_and_count, pass_needs_depth, settle_pass_state, trail_pass,
};
use unpacker::export::shader_map::{
    PassFactors, PassState, ShaderDraw, material_pass, parsed_draw, pass_of, set_shader_draws,
};

fn fixed(v: f64) -> (f64, String, Option<f64>) {
    (v, "<noninit>".to_string(), None)
}

fn named(v: f64, name: &str, default: Option<f64>) -> (f64, String, Option<f64>) {
    (v, name.to_string(), default)
}

fn factors() -> PassFactors {
    PassFactors {
        src: fixed(5.0),
        dst: fixed(1.0),
        src_a: fixed(5.0),
        dst_a: fixed(1.0),
        op: fixed(0.0),
        op_a: fixed(0.0),
        mask: fixed(15.0),
        z_test: named(4.0, "_ZTest", Some(4.0)),
        z_write: fixed(0.0),
        cull: fixed(0.0),
    }
}

fn f(v: f64, name: &str) -> Value {
    json!({ "val": v, "name": name })
}

fn pass_json() -> Value {
    json!({ "m_Type": 0, "m_State": {
        "rtBlend0": {
            "srcBlend": f(5.0, "<noninit>"),
            "destBlend": f(1.0, "<noninit>"),
            "blendOp": f(0.0, "<noninit>"),
            "colMask": f(15.0, "<noninit>"),
        },
        "zTest": f(4.0, "_ZTest"),
        "zWrite": f(0.0, "<noninit>"),
        "culling": f(0.0, "<noninit>"),
    } })
}

fn shader(passes: Vec<Value>) -> Value {
    json!({ "m_ParsedForm": {
        "m_Name": "S",
        "m_PropInfo": { "m_Props": [{ "m_Name": "_ZTest", "m_DefValue[0]": 4.0 }] },
        "m_SubShaders": [{ "m_Tags": { "tags": {} }, "m_Passes": passes }],
    } })
}

#[test]
fn a_drawn_pass_carries_its_whole_state_and_the_alpha_factors_default_to_the_colour_ones() {
    let (_, draw) = parsed_draw(&shader(vec![pass_json()])).unwrap();
    assert_eq!(draw.states, vec![factors()]);
    assert_eq!(draw.blends, vec![[fixed(5.0), fixed(1.0)]]);

    let mut split = pass_json();
    split["m_State"]["rtBlend0"]["srcBlendAlpha"] = f(0.0, "<noninit>");
    split["m_State"]["rtBlend0"]["destBlendAlpha"] = f(10.0, "_DstBlend");
    split["m_State"]["rtBlend0"]["blendOpAlpha"] = f(2.0, "<noninit>");
    split["m_State"]["rtBlend0"]["blendOp"] = f(4.0, "<noninit>");
    split["m_State"]["zWrite"] = f(1.0, "_ZWrite");
    split["m_State"]["rtBlend0"]["colMask"] = f(14.0, "<noninit>");
    let (_, draw) = parsed_draw(&shader(vec![split])).unwrap();
    let state = &draw.states[0];
    assert_eq!(state.mask, fixed(14.0));
    assert_eq!(
        (&state.src_a, &state.dst_a, &state.op, &state.op_a),
        (
            &fixed(0.0),
            &named(10.0, "_DstBlend", None),
            &fixed(4.0),
            &fixed(2.0)
        )
    );
    assert_eq!(state.z_write, named(1.0, "_ZWrite", None));
}

#[test]
fn a_pass_missing_a_state_field_or_not_drawn_has_no_state() {
    for field in ["blendOp", "colMask"] {
        let mut p = pass_json();
        p["m_State"]["rtBlend0"]
            .as_object_mut()
            .unwrap()
            .remove(field);
        let (_, draw) = parsed_draw(&shader(vec![p])).unwrap();
        assert!(draw.states.is_empty(), "{field}");
    }
    for field in ["zTest", "zWrite", "culling"] {
        let mut p = pass_json();
        p["m_State"].as_object_mut().unwrap().remove(field);
        let (_, draw) = parsed_draw(&shader(vec![p])).unwrap();
        assert!(draw.states.is_empty(), "{field}");
        assert_eq!(draw.blends.len(), 1, "{field}");
    }
    let mut grab = pass_json();
    grab["m_Type"] = json!(2);
    let (_, draw) = parsed_draw(&shader(vec![grab, pass_json()])).unwrap();
    assert_eq!(draw.states.len(), 1);
}

#[test]
fn a_state_is_each_field_fixed_or_from_the_material_s_float_and_every_pass_must_agree() {
    let by = |k: &str| (k == "_ZTest").then_some(8.0);
    let none = |_: &str| None;
    let all = PassState {
        src_rgb: 5,
        dst_rgb: 1,
        src_a: 5,
        dst_a: 1,
        op_rgb: 0,
        op_a: 0,
        color_mask: 15,
        z_test: 8,
        z_write: 0,
        cull: 0,
    };
    assert_eq!(pass_of(&[factors()], by), Some(all));
    assert_eq!(
        pass_of(&[factors()], none),
        Some(PassState { z_test: 4, ..all })
    );
    let mut lost = factors();
    lost.z_test = named(4.0, "_ZTest", None);
    assert_eq!(pass_of(&[lost], none), None);
    let mut rounded = factors();
    rounded.z_test = named(4.0, "_ZTest", None);
    assert_eq!(
        pass_of(&[rounded], |_| Some(7.6)),
        Some(PassState { z_test: 8, ..all })
    );
    assert_eq!(pass_of(&[factors(), factors()], by), Some(all));
    let mut writes = factors();
    writes.z_write = fixed(1.0);
    assert_eq!(pass_of(&[factors(), writes], by), None);
    let mut alpha = factors();
    alpha.dst_a = fixed(10.0);
    assert_eq!(pass_of(&[factors(), alpha], by), None);
    assert_eq!(pass_of(&[], by), None);
}

#[test]
fn a_material_s_pass_reads_its_shader_s_state_through_its_floats_and_the_json_keys_are_the_contract()
 {
    let mut extra = factors();
    extra.op = named(0.0, "_BlendOp", Some(0.0));
    set_shader_draws(HashMap::from([
        (
            "Staged".to_string(),
            ShaderDraw {
                queue: None,
                blends: vec![],
                states: vec![extra],
            },
        ),
        (
            "Bare".to_string(),
            ShaderDraw {
                queue: None,
                blends: vec![],
                states: vec![],
            },
        ),
    ]));
    let mat = |shader: &str, floats: Value| json!({ "_shaderName": shader, "m_SavedProperties": { "m_Floats": floats } });
    let pass = material_pass(&mat("Staged", json!({ "_BlendOp": 4.0, "_ZTest": 0.0 }))).unwrap();
    assert_eq!((pass.op_rgb, pass.op_a, pass.z_test), (4, 0, 0));
    assert_eq!(
        pass.to_json(),
        json!({
            "srcRGB": 5, "dstRGB": 1, "srcA": 5, "dstA": 1, "opRGB": 4, "opA": 0,
            "colorMask": 15, "zTest": 0, "zWrite": 0, "cull": 0,
        })
    );
    assert_eq!(material_pass(&mat("Staged", json!({}))).unwrap().z_test, 4);
    assert_eq!(material_pass(&mat("Bare", json!({}))), None);
    assert_eq!(material_pass(&mat("Unstaged", json!({}))), None);
    assert_eq!(material_pass(&json!({ "m_SavedProperties": {} })), None);

    let objects: HashMap<i64, (i32, Value)> = HashMap::from([
        (1, (21, mat("Staged", json!({})))),
        (
            2,
            (21, mat("Staged", json!({ "_BlendOp": 4.0, "_ZTest": 8.0 }))),
        ),
        (3, (21, mat("Unstaged", json!({})))),
        (4, (83, json!({}))),
    ]);
    let at = |ids: &[i64]| json!({ "m_Materials": ids.iter().map(|i| json!({ "m_FileID": 0, "m_PathID": i })).collect::<Vec<_>>() });
    let trail = trail_pass(&objects, &at(&[1, 2])).unwrap();
    let head = material_pass(&objects[&1].1).unwrap();
    assert_eq!((trail.op_rgb, trail.z_test), (4, 8));
    assert_ne!(trail, head);
    assert_eq!(trail_pass(&objects, &at(&[2, 1])).unwrap(), head);
    assert_eq!(trail_pass(&objects, &at(&[1])), None);
    assert_eq!(trail_pass(&objects, &at(&[1, 3])), None);
    assert_eq!(trail_pass(&objects, &at(&[1, 4])), None);
    assert_eq!(trail_pass(&objects, &at(&[1, 9])), None);
    assert_eq!(trail_pass(&objects, &json!({})), None);
}

fn pj(op: i64, op_a: i64, z_test: i64, z_write: i64) -> Value {
    json!({
        "srcRGB": 5, "dstRGB": 1, "srcA": 5, "dstA": 1, "opRGB": op, "opA": op_a,
        "colorMask": 15, "zTest": z_test, "zWrite": z_write, "cull": 0,
    })
}

#[test]
fn a_pass_needs_more_than_the_order_for_an_op_a_depth_test_the_empty_buffer_fails_or_a_write_with_something_after_it()
 {
    for after in [false, true] {
        assert!(!pass_needs_depth(&pj(0, 0, 4, 0), after));
        assert!(!pass_needs_depth(&pj(0, 0, 0, 0), after));
        assert!(!pass_needs_depth(&pj(0, 0, 8, 0), after));
        for op in 1..=4 {
            assert!(pass_needs_depth(&pj(op, 0, 4, 0), after), "op {op}");
            assert!(pass_needs_depth(&pj(0, op, 4, 0), after), "opA {op}");
        }
        for z in [1, 2, 3, 5, 6, 7] {
            assert!(pass_needs_depth(&pj(0, 0, z, 0), after), "zTest {z}");
        }
        assert!(!pass_needs_depth(&pj(0, 0, 0, 1), after));
        assert!(!pass_needs_depth(&pj(0, 0, 8, 1), after));
    }
    assert!(!pass_needs_depth(&pj(0, 0, 4, 1), false));
    assert!(pass_needs_depth(&pj(0, 0, 4, 1), true));
}

fn sys(queue: Option<i64>, sort: i64, pass: Value) -> Value {
    let mut s = json!({ "name": "s", "renderMode": "billboard", "sort": sort, "pass": pass });
    if let Some(q) = queue {
        s["renderQueue"] = json!(q);
    }
    s
}

fn mesh(queue: i64, sort: i64, pass: Value) -> Value {
    json!({ "name": "m", "enabled": true, "queue": queue, "sort": sort, "pass": pass })
}

fn meta(systems: Vec<Value>, meshes: Vec<Value>) -> Value {
    json!({ "systems": systems, "anim": { "meshes": meshes } })
}

fn held(m: &Value) -> (Vec<bool>, Vec<Value>) {
    let systems = m["systems"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| {
            s["storyNeeds"]
                .as_array()
                .is_some_and(|n| n.contains(&json!(PASS_STATE_NEED)))
        })
        .collect();
    let meshes = m["anim"]["meshes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| x["held"].clone())
        .collect();
    (systems, meshes)
}

fn settled(mut m: Value) -> (Vec<bool>, Vec<Value>) {
    settle_pass_state(&mut m);
    held(&m)
}

fn writer() -> Value {
    pj(0, 0, 4, 1)
}

fn plain() -> Value {
    pj(0, 0, 4, 0)
}

#[test]
fn a_depth_write_is_held_when_another_member_draws_after_it_and_not_when_it_draws_last() {
    let (s, _) = settled(meta(
        vec![
            sys(Some(3000), 0, writer()),
            sys(Some(3100), 0, plain()),
            sys(Some(3000), 5, plain()),
        ],
        vec![],
    ));
    assert_eq!(s, [true, false, false]);
    let (s, _) = settled(meta(
        vec![sys(Some(3100), 0, writer()), sys(Some(3000), 9, plain())],
        vec![],
    ));
    assert_eq!(s, [false, false]);
    let (s, m) = settled(meta(
        vec![sys(Some(3000), 0, plain())],
        vec![mesh(3000, 1, writer())],
    ));
    assert_eq!((s, m), (vec![false], vec![Value::Null]));
    let (_, m) = settled(meta(
        vec![sys(Some(3000), 2, plain())],
        vec![mesh(3000, 1, writer())],
    ));
    assert_eq!(m, [json!(PASS_STATE_NEED)]);
}

#[test]
fn a_member_with_no_pass_still_draws_after_and_one_that_draws_nothing_does_not() {
    let after =
        |later: Value| settled(meta(vec![sys(Some(3000), 0, writer()), later], vec![])).0[0];
    let mut bare = sys(Some(3100), 0, Value::Null);
    bare.as_object_mut().unwrap().remove("pass");
    assert!(after(bare));
    let mut none = sys(Some(3100), 0, plain());
    none["renderMode"] = json!("none");
    assert!(!after(none));
    let (s, m) = settled(meta(
        vec![sys(Some(3000), 0, writer())],
        vec![{
            let mut off = mesh(3100, 0, plain());
            off["enabled"] = json!(false);
            off
        }],
    ));
    assert_eq!(s, [false]);
    assert_eq!(m, [Value::Null]);
    let (s, _) = settled(meta(
        vec![sys(Some(3000), 0, writer())],
        vec![{
            let mut gone = mesh(3100, 0, plain());
            gone["held"] = json!("meshCullFront");
            gone
        }],
    ));
    assert_eq!(s, [false]);
}

#[test]
fn equal_queue_and_sort_count_as_after_unless_the_entry_ranks_say_the_other_comes_first() {
    let with_entry = |e: i64, pass: Value| {
        let mut s = sys(Some(3000), 0, pass);
        s["entry"] = json!(e);
        s
    };
    let (s, _) = settled(meta(
        vec![with_entry(1, writer()), with_entry(2, plain())],
        vec![],
    ));
    assert_eq!(s, [true, false]);
    let (s, _) = settled(meta(
        vec![with_entry(2, writer()), with_entry(1, plain())],
        vec![],
    ));
    assert_eq!(s, [false, false]);
    let (s, _) = settled(meta(
        vec![sys(Some(3000), 0, writer()), sys(None, 0, plain())],
        vec![],
    ));
    assert_eq!(s, [true, false]);
    let (s, _) = settled(meta(
        vec![with_entry(2, writer()), sys(Some(3000), 0, plain())],
        vec![],
    ));
    assert_eq!(s, [true, false]);
}

#[test]
fn a_blend_op_or_a_depth_test_the_empty_buffer_fails_is_held_wherever_the_member_sits() {
    let (s, m) = settled(meta(
        vec![
            sys(Some(3000), 0, pj(4, 0, 4, 0)),
            sys(Some(3000), 0, pj(0, 1, 4, 0)),
            sys(Some(3000), 0, pj(0, 0, 5, 0)),
            sys(Some(3000), 0, plain()),
        ],
        vec![mesh(3000, 0, pj(2, 2, 4, 0)), mesh(3000, 0, plain())],
    ));
    assert_eq!(s, [true, true, true, false]);
    assert_eq!(m, [json!(PASS_STATE_NEED), Value::Null]);
}

fn with_trail(mut s: Value, trail: Value) -> Value {
    s["trail"] = json!({ "mode": "ribbon", "pass": trail });
    s
}

#[test]
fn a_trail_pass_is_held_like_a_head_pass_and_counts_as_the_system_s_own() {
    let (s, _) = settled(meta(
        vec![
            with_trail(sys(Some(3000), 0, plain()), pj(4, 0, 4, 0)),
            with_trail(sys(Some(3000), 0, plain()), pj(0, 0, 2, 0)),
            with_trail(sys(Some(3000), 0, plain()), writer()),
            with_trail(sys(Some(3100), 1, plain()), writer()),
            with_trail(sys(Some(3000), 0, plain()), plain()),
        ],
        vec![],
    ));
    assert_eq!(s, [true, true, true, false, false]);
}

#[test]
fn a_trail_pass_alone_holds_a_system_with_no_head_pass_and_a_null_trail_holds_nothing() {
    let mut no_head =
        json!({ "name": "s", "renderMode": "billboard", "sort": 0, "renderQueue": 3000 });
    no_head["trail"] = json!({ "pass": pj(4, 0, 4, 0) });
    let mut none =
        json!({ "name": "s", "renderMode": "billboard", "sort": 0, "renderQueue": 3000 });
    none["trail"] = Value::Null;
    let (s, _) = settled(meta(vec![no_head, none], vec![]));
    assert_eq!(s, [true, false]);
}

#[test]
fn a_trail_pass_survives_the_export_end_and_counts_the_need_once() {
    let mut m = meta(
        vec![with_trail(sys(Some(3000), 0, plain()), pj(4, 0, 4, 0))],
        vec![],
    );
    m["anim"]["nodes"] = json!([]);
    m["anim"]["clips"] = json!([]);
    let mut summary = Summary::default();
    hold_and_count(&mut m, "avg_test_02", &[], &mut summary);
    assert_eq!(m["systems"][0]["storyNeeds"], json!([PASS_STATE_NEED]));
    assert_eq!(m["systems"][0]["trail"]["pass"], pj(4, 0, 4, 0));
    assert_eq!(
        summary.unhonoured.needs.get(PASS_STATE_NEED),
        Some(&vec!["s".to_string()])
    );
}

#[test]
fn a_mesh_keeps_the_hold_it_already_has_and_a_system_lists_the_need_once() {
    let mut m = meta(
        vec![sys(Some(3000), 0, pj(4, 0, 4, 0))],
        vec![{
            let mut mesh = mesh(3000, 0, pj(4, 0, 4, 0));
            mesh["held"] = json!("blendFactors");
            mesh
        }],
    );
    settle_pass_state(&mut m);
    settle_pass_state(&mut m);
    assert_eq!(m["anim"]["meshes"][0]["held"], json!("blendFactors"));
    assert_eq!(m["systems"][0]["storyNeeds"], json!([PASS_STATE_NEED]));
}

#[test]
fn the_export_end_holds_the_pass_and_counts_the_need() {
    let mut m = meta(
        vec![sys(Some(3000), 0, pj(4, 0, 4, 0))],
        vec![mesh(3000, 0, pj(0, 0, 4, 1)), mesh(3100, 0, plain())],
    );
    m["anim"]["nodes"] = json!([]);
    m["anim"]["clips"] = json!([]);
    let mut summary = Summary::default();
    hold_and_count(&mut m, "avg_test_01", &[], &mut summary);
    assert_eq!(held(&m).0, [true]);
    assert_eq!(held(&m).1, [json!(PASS_STATE_NEED), Value::Null]);
    assert_eq!(
        summary.unhonoured.needs.get(PASS_STATE_NEED),
        Some(&vec!["s".to_string()])
    );
}

#[test]
fn a_meta_without_systems_or_meshes_is_left_as_it_was() {
    let mut bare = json!({ "systems": [sys(Some(3000), 0, writer())] });
    settle_pass_state(&mut bare);
    assert!(bare.get("anim").is_none());
    assert!(bare["systems"][0].get("storyNeeds").is_none());
    let mut empty = json!({});
    settle_pass_state(&mut empty);
    assert_eq!(empty, json!({}));
}
