use std::collections::HashMap;
use std::f64::consts::FRAC_1_SQRT_2;

use serde_json::{Value, json};
use unpacker::export::avg_ui::{
    AUTOPLAY_NEED, BlendFactor, CLIP_RANGE_NEED, CLIP_WRAP_NEED, DEFAULT_UI_BLEND,
    ENTRY_CLIPS_NEED, GROUP_ALPHA_NEED, IMAGE_TEXTURE_NEED, IMAGE_TYPE_NEED, MATERIAL_NEED,
    MATERIAL_STATE_NEED, MATERIAL_VALUE_NEED, MESH_SHARING_NEED, NESTED_CANVAS_NEED, PROGRAM_READS,
    SCALE_RANGE_NEED, SCALE_TURN_NEED, TEXTURE_FILTER_NEED, TEXTURE_FORMAT_NEED, TEXTURE_WRAP_NEED,
    UiDeps, behaviour_kind, build_ui, export_ui, graphic_blend, graphic_material_need,
    graphic_material_need_in, held_doc, hold_stenciled_graphics, link_externals, material_blend,
    ui_mesh_sharing_drawn, ui_roots, ui_scale_out_of_range, ui_scale_turn_held, ui_share_groups,
    withheld,
};

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn rect(o: &mut Objects, tf: i64, go: i64, name: &str, father: i64, kids: &[i64], extra: Value) {
    o.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
    let mut v = json!({
        "m_GameObject": pptr(go),
        "m_Father": pptr(father),
        "m_Children": kids.iter().map(|&k| pptr(k)).collect::<Vec<_>>(),
        "m_AnchorMin": { "x": 0.5, "y": 0.5 }, "m_AnchorMax": { "x": 0.5, "y": 0.5 },
        "m_Pivot": { "x": 0.5, "y": 0.5 }, "m_SizeDelta": { "x": 100.0, "y": 50.0 },
        "m_AnchoredPosition": { "x": 0.0, "y": 0.0 },
        "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 },
        "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
    });
    if let (Some(m), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, x) in e {
            m.insert(k.clone(), x.clone());
        }
    }
    o.insert(tf, (224, v));
}

fn curve(path: &str, attr: &str, class: i64, keys: Value) -> Value {
    json!({ "path": path, "attribute": attr, "classID": class, "curve": { "m_Curve": keys } })
}

/// Root (tf 11) with an Image child `img` (tf 12), a CanvasGroup on the root, a Text child (tf 13),
/// and a legacy clip on the root's Animation.
fn prefab() -> Objects {
    let mut o = Objects::new();
    rect(
        &mut o,
        11,
        1,
        "kv",
        0,
        &[12, 13],
        json!({ "m_SizeDelta": { "x": 1280.0, "y": 720.0 } }),
    );
    rect(
        &mut o,
        12,
        2,
        "img",
        11,
        &[],
        json!({ "m_AnchoredPosition": { "x": 10.0, "y": -5.0 } }),
    );
    rect(&mut o, 13, 3, "label", 11, &[], json!({}));
    o.insert(
        40,
        (
            225,
            json!({ "m_GameObject": pptr(1), "m_Alpha": 0.5, "m_Enabled": 1 }),
        ),
    );
    o.insert(41, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Sprite": pptr(0), "m_Type": 0, "m_Color": { "r": 1.0, "g": 0.5, "b": 0.25, "a": 1.0 }, "m_Material": pptr(0), "m_Maskable": 1 })));
    o.insert(
        42,
        (
            114,
            json!({ "m_GameObject": pptr(3), "m_Enabled": 1, "m_FontData": {}, "m_Text": "x" }),
        ),
    );
    o.insert(43, (114, json!({ "m_GameObject": pptr(1), "m_Enabled": 1, "_entries": [{ "animationName": "show" }] })));
    let inf = json!("inf");
    o.insert(
        50,
        (
            74,
            json!({
                "m_Name": "show", "m_Legacy": true, "m_WrapMode": 0, "m_Events": [],
                "m_FloatCurves": [
                    curve("img", "m_Color.r", 114, json!([{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }, { "time": 0.5, "value": 0.25, "inSlope": 0.0, "outSlope": 0.0 }])),
                    curve("img", "m_IsActive", 1, json!([{ "time": 0.0, "value": 0.0, "inSlope": inf, "outSlope": inf }, { "time": 0.25, "value": 1.0, "inSlope": inf, "outSlope": inf }])),
                    curve("", "m_Alpha", 225, json!([{ "time": 0.0, "value": 0.0, "inSlope": 0.0, "outSlope": 0.0 }, { "time": 1.5, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }])),
                    curve("img", "m_AnchoredPosition.y", 224, json!([{ "time": 0.0, "value": 3.0, "inSlope": 0.0, "outSlope": 0.0 }])),
                    curve("missing", "m_Alpha", 225, json!([{ "time": 0.0, "value": 1.0 }])),
                ],
                "m_PositionCurves": [], "m_RotationCurves": [], "m_EulerCurves": [],
                "m_ScaleCurves": [], "m_PPtrCurves": [],
            }),
        ),
    );
    o.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    o
}

/// A legacy clip path takes the first child of each name: with two children called `img`, every `img` curve drives the one listed first.
#[test]
fn a_path_two_children_spell_drives_the_first_listed() {
    let mut o = prefab();
    rect(&mut o, 14, 4, "img", 11, &[], json!({}));
    o.get_mut(&11).unwrap().1["m_Children"] = json!([pptr(14), pptr(12), pptr(13)]);
    let dir = std::env::temp_dir().join("avg_ui_test_twin");
    let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    let names: Vec<&str> = doc["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["kv", "img", "img", "label"]);
    let driven: Vec<u64> = doc["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| t["prop"] != "alpha")
        .map(|t| t["node"].as_u64().unwrap())
        .collect();
    assert_eq!(driven, [1, 1]);
}

#[test]
fn a_prefab_exports_its_rect_tree_graphics_groups_and_clip_tracks() {
    let o = prefab();
    assert_eq!(ui_roots(&o), vec![1]);
    let dir = std::env::temp_dir().join("avg_ui_test_tree");
    let (doc, summary) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    let names: Vec<&str> = doc["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["kv", "img", "label"]);
    assert_eq!(doc["nodes"][1]["parent"], 0);
    assert_eq!(doc["nodes"][1]["anchoredPosition"], json!([10.0, -5.0]));
    assert_eq!(doc["nodes"][0]["alpha"], 0.5);
    assert_eq!(
        doc["nodes"][1]["graphic"]["color"],
        json!([1.0, 0.5, 0.25, 1.0])
    );
    assert!(doc["nodes"][1]["graphic"]["material"].is_null());
    assert_eq!(doc["entries"], json!([0]));
    let clip = &doc["clips"][0];
    assert_eq!(clip["length"], 1.5);
    assert_eq!((&clip["wrap"], &clip["play"]), (&json!(0), &json!(0)));
    assert!(summary.held.is_none());
    let props: Vec<(u64, &str)> = clip["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| (t["node"].as_u64().unwrap(), t["prop"].as_str().unwrap()))
        .collect();
    assert_eq!(
        props,
        [
            (1, "color.r"),
            (1, "active"),
            (0, "alpha"),
            (1, "anchoredPosition.y")
        ]
    );
    assert_eq!(
        clip["tracks"][1]["keys"][1],
        json!([0.25, 1.0, null, null]),
        "a stepped key keeps no slope"
    );
    assert_eq!(summary.graphics, 1);
    let un = &doc["unhonoured"];
    assert_eq!(un["Text"], json!(["label"]));
    assert!(un.get("sprite swap curve").is_none());
    assert_eq!(
        un["track on a missing node"],
        json!(["show:missing:m_Alpha"])
    );
}

#[test]
fn behaviours_are_told_apart_by_their_fields() {
    for (v, kind) in [
        (json!({ "m_Sprite": {}, "m_Type": 0 }), "Image"),
        (json!({ "m_Texture": {}, "m_UVRect": {} }), "RawImage"),
        (json!({ "_particles": [] }), "UIParticle"),
        (json!({ "m_Padding": {}, "m_Softness": {} }), "RectMask2D"),
        (json!({ "m_ShowMaskGraphic": 1 }), "Mask"),
        (json!({ "m_FontData": {} }), "Text"),
        (json!({ "skeletonDataAsset": {} }), "SkeletonGraphic"),
        (json!({ "_entries": [] }), "AVGAnimatedKV"),
        (json!({ "m_Foo": 1 }), "other"),
    ] {
        assert_eq!(behaviour_kind(&v), kind);
    }
}

#[test]
fn a_property_blend_factor_reads_the_material_float() {
    let mut states = HashMap::new();
    states.insert(
        "Torappu/UI/UI-Fx-Common".to_string(),
        [BlendFactor::Fixed(5), BlendFactor::Prop("_Dst".into())],
    );
    let mat = json!({ "m_SavedProperties": { "m_Floats": { "_Dst": 1.0 } } });
    assert_eq!(
        material_blend(&states, "Torappu/UI/UI-Fx-Common", &mat),
        Some([5, 1])
    );
    assert_eq!(
        material_blend(&states, "Torappu/UI/UI-Fx-Common", &json!({})),
        None
    );
    assert_eq!(material_blend(&states, "Other", &mat), None);
}

fn vkey(t: f64, v: [f64; 4], weighted: Option<(i64, f64)>) -> Value {
    let xyzw = |a: [f64; 4]| json!({ "x": a[0], "y": a[1], "z": a[2], "w": a[3] });
    let (mode, w) = weighted.unwrap_or((0, 1.0 / 3.0));
    json!({
        "time": t, "value": xyzw(v), "inSlope": xyzw([0.0; 4]), "outSlope": xyzw([0.0, 0.0, 0.5, 0.0]),
        "weightedMode": mode, "inWeight": xyzw([0.3, 0.4, 0.5, 0.6]), "outWeight": xyzw([1.0 / 3.0, w, 1.0 / 3.0, 1.0 / 3.0]),
    })
}

/// Root `kv` (tf 11) with `a` (tf 12) under it and `b` (tf 13) under `a`; `a` carries its own Animation.
fn nested() -> Objects {
    let mut o = Objects::new();
    rect(&mut o, 11, 1, "kv", 0, &[12], json!({}));
    rect(&mut o, 12, 2, "a", 11, &[13], json!({}));
    rect(&mut o, 13, 3, "b", 12, &[], json!({}));
    o
}

fn clip(name: &str, wrap: i64, rot: Value, scale: Value, floats: Value) -> Value {
    json!({
        "m_Name": name, "m_Legacy": true, "m_WrapMode": wrap, "m_Events": [],
        "m_FloatCurves": floats, "m_PositionCurves": [], "m_EulerCurves": [], "m_PPtrCurves": [],
        "m_RotationCurves": rot, "m_ScaleCurves": scale,
    })
}

#[test]
fn an_entry_plays_the_clip_on_its_wrappers_animation_with_paths_from_that_node() {
    let mut o = nested();
    let rot = json!([{ "path": "b", "curve": { "m_Curve": [vkey(0.0, [0.0, 0.0, 0.0, 1.0], None), vkey(2.0, [0.0, 0.0, 0.5, 0.8], None)] } }]);
    o.insert(50, (74, clip("show", 0, rot, json!([]), json!([]))));
    o.insert(51, (111, json!({ "m_GameObject": pptr(2), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    o.insert(
        52,
        (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1 })),
    );
    o.insert(53, (114, json!({ "m_GameObject": pptr(1), "m_Enabled": 1, "_entries": [{ "animationName": "show", "animationWrapper": pptr(52) }] })));
    let (doc, _) = build_ui(
        &o,
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_nested"),
        "kv[ui]",
    );
    assert_eq!(doc["entries"], json!([0]));
    let tracks = doc["clips"][0]["tracks"].as_array().unwrap();
    let props: Vec<(u64, &str)> = tracks
        .iter()
        .map(|t| (t["node"].as_u64().unwrap(), t["prop"].as_str().unwrap()))
        .collect();
    assert_eq!(
        props,
        [(2, "rot.x"), (2, "rot.y"), (2, "rot.z"), (2, "rot.w")],
        "a quaternion curve carries all four axes on the node its path names under `a`"
    );
    assert_eq!(tracks[0]["keys"][1], json!([2.0, 0.0, 0.0, 0.0]));
    assert_eq!(tracks[2]["keys"][1], json!([2.0, 0.5, 0.0, 0.5]));
    assert_eq!(doc["clips"][0]["length"], 2.0);
    assert!(doc["unhonoured"].get("entry clip missing").is_none());
}

#[test]
fn a_tilting_rotation_carries_all_four_axes_and_a_weighted_curve_carries_its_mode_and_weights() {
    let mut o = nested();
    let rot =
        json!([{ "path": "a", "curve": { "m_Curve": [vkey(0.0, [0.1, 0.0, 0.0, 0.99], None)] } }]);
    let scale = json!([
        { "path": "a/b", "curve": { "m_Curve": [vkey(0.0, [1.0; 4], Some((2, 0.2))), vkey(1.0, [2.0; 4], None)] } },
        { "path": "a", "curve": { "m_Curve": [vkey(0.0, [1.0; 4], Some((3, 1.0 / 3.0))), vkey(1.0, [2.0; 4], None)] } },
    ]);
    o.insert(50, (74, clip("show", 0, rot, scale, json!([]))));
    o.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    let (doc, _) = build_ui(
        &o,
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_omit"),
        "kv[ui]",
    );
    let un = &doc["unhonoured"];
    assert!(un.get("out-of-plane rotation curve").is_none());
    assert!(un.get("weighted key").is_none());
    for node in 0..3 {
        assert!(doc["nodes"][node].get("omit").is_none(), "{node}");
        assert!(doc["nodes"][node].get("held").is_none(), "{node}");
    }
    let tracks = doc["clips"][0]["tracks"].as_array().unwrap();
    let keys = |node: u64, prop: &str| {
        tracks
            .iter()
            .find(|t| t["node"] == node && t["prop"] == prop)
            .map(|t| t["keys"].clone())
            .unwrap_or_default()
    };
    let third = 1.0 / 3.0;
    assert_eq!(
        keys(2, "localScale.y"),
        json!([
            [0.0, 1.0, 0.0, 0.0, 2, 0.4, 0.2],
            [1.0, 2.0, 0.0, 0.0, 0, 0.4, third]
        ]),
        "every key of a curve with a weighted one carries its mode and its own axis's weights"
    );
    assert_eq!(
        keys(1, "localScale.z"),
        json!([
            [0.0, 1.0, 0.0, 0.5, 3, 0.5, third],
            [1.0, 2.0, 0.0, 0.5, 0, 0.5, third]
        ]),
        "a weighted mode is carried whatever the weights: the client reads the segment through its weighted form"
    );
    assert_eq!(keys(1, "rot.x"), json!([[0.0, 0.1, 0.0, 0.0]]));
    assert_eq!(tracks.len(), 4 + 3 + 3);
}

#[test]
fn a_transform_class_local_position_curve_holds_its_node_and_a_uiparticle_under_a_tilted_node_is_left_out()
 {
    let mut o = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    o.get_mut(&12).unwrap().1["m_LocalRotation"] =
        json!({ "x": 0.0, "y": 0.5, "z": 0.0, "w": 0.866 });
    let floats = json!([
        curve(
            "fx/a",
            "m_LocalPosition.x",
            4,
            json!([{ "time": 0.0, "value": 3.0, "inSlope": 0.0, "outSlope": 0.0 }])
        ),
        curve(
            "fx/a",
            "m_LocalPosition.z",
            4,
            json!([{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }])
        ),
    ]);
    o.insert(50, (74, clip("move", 0, json!([]), json!([]), floats)));
    o.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    let doc = ui_doc(&o);
    let props: Vec<(u64, &str)> = doc["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| (t["node"].as_u64().unwrap(), t["prop"].as_str().unwrap()))
        .collect();
    assert_eq!(props, []);
    assert_eq!(doc["nodes"][2]["omit"], true);
    assert_eq!(doc["nodes"][2]["held"], "uiLocalPosition");
    assert_eq!(
        doc["unhonoured"]["local position curve"],
        json!(["move:fx/a:m_LocalPosition.x", "move:fx/a:m_LocalPosition.z"])
    );
    assert!(doc["nodes"][1].get("omit").is_none());
    assert!(doc["nodes"][1].get("particles").is_none());
    assert!(
        doc["unhonoured"]["UIParticle"][0]
            .as_str()
            .unwrap()
            .contains("tilted node")
    );
}

#[test]
fn a_skeleton_graphic_it_cannot_resolve_is_named_with_the_reason() {
    let mut o = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    o.insert(70, (114, json!({ "m_GameObject": pptr(3), "m_Enabled": 1, "skeletonDataAsset": pptr(71), "freeze": 0 })));
    let doc = ui_doc(&o);
    assert_eq!(
        doc["unhonoured"]["SkeletonGraphic"],
        json!(["a: skeleton data unresolved"])
    );
    assert!(doc["nodes"][2].get("skeleton").is_none());
}

#[test]
fn a_looping_autoplay_animation_on_a_steady_node_is_carried_and_one_that_runs_once_holds_the_prefab()
 {
    let mut o = nested();
    let floats = json!([curve(
        "",
        "m_AnchoredPosition.x",
        224,
        json!([{ "time": 0.0, "value": 0.0, "inSlope": 0.0, "outSlope": 0.0 }, { "time": 4.0, "value": 9.0, "inSlope": 0.0, "outSlope": 0.0 }])
    )]);
    o.insert(
        50,
        (74, clip("loop", 2, json!([]), json!([]), floats.clone())),
    );
    o.insert(51, (111, json!({ "m_GameObject": pptr(2), "m_Animations": [pptr(50)], "m_Animation": pptr(50), "m_PlayAutomatically": true, "m_Enabled": 1 })));
    o.insert(60, (74, clip("once", 0, json!([]), json!([]), floats)));
    o.insert(61, (111, json!({ "m_GameObject": pptr(3), "m_Animations": [pptr(60)], "m_Animation": pptr(60), "m_PlayAutomatically": true, "m_Enabled": 1 })));
    let dir = std::env::temp_dir().join("avg_ui_auto");
    let (doc, summary) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    assert_eq!(doc["autoplay"], json!([{ "node": 1, "clip": 0 }]));
    assert_eq!(doc["unhonoured"]["autoplaying Animation"], json!(["b"]));
    assert_eq!(AUTOPLAY_NEED, "uiAutoplay");
    assert_eq!(
        summary.held,
        Some((AUTOPLAY_NEED, "b".to_string())),
        "a clip that does not loop meets the wrapper's end event"
    );
    o.remove(&61);
    let (doc, summary) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    assert!(summary.held.is_none());
    assert_eq!(doc["autoplay"], json!([{ "node": 1, "clip": 0 }]));
    assert_eq!(doc["clips"][0]["play"], 2);
    for (field, value, held) in [
        ("m_CullingType", json!(1), true),
        ("m_AnimatePhysics", json!(true), true),
        ("m_Enabled", json!(0), false),
        ("m_PlayAutomatically", json!(false), false),
    ] {
        let mut v = o.clone();
        v.get_mut(&51).unwrap().1[field] = value;
        let (doc, summary) = build_ui(&v, &HashMap::new(), 1, &dir, "kv[ui]");
        assert_eq!(summary.held.is_some(), held, "{field}");
        assert_eq!(doc["autoplay"].as_array().unwrap().len(), 0, "{field}");
    }
    let mut ping = o.clone();
    ping.get_mut(&50).unwrap().1["m_WrapMode"] = json!(4);
    assert!(
        build_ui(&ping, &HashMap::new(), 1, &dir, "kv[ui]")
            .1
            .held
            .is_none()
    );
    let mut by_component = o.clone();
    by_component.get_mut(&50).unwrap().1["m_WrapMode"] = json!(0);
    by_component.get_mut(&51).unwrap().1["m_WrapMode"] = json!(2);
    let (doc, summary) = build_ui(&by_component, &HashMap::new(), 1, &dir, "kv[ui]");
    assert_eq!(
        (&doc["clips"][0]["wrap"], &doc["clips"][0]["play"]),
        (&json!(0), &json!(2)),
        "a clip with no wrap mode of its own plays in the component's"
    );
    assert_eq!(
        summary.held,
        Some((AUTOPLAY_NEED, "a".to_string())),
        "and takes the wrapper's end event, which stops it"
    );
    let mut toggled = o.clone();
    toggled.get_mut(&2).unwrap().1["m_IsActive"] = json!(false);
    assert_eq!(
        build_ui(&toggled, &HashMap::new(), 1, &dir, "kv[ui]")
            .1
            .held,
        Some((AUTOPLAY_NEED, "a".to_string()))
    );
    let mut shared = o.clone();
    let same = json!([curve(
        "a",
        "m_AnchoredPosition.x",
        224,
        json!([{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }])
    )]);
    shared.insert(70, (74, clip("entry", 0, json!([]), json!([]), same)));
    shared.insert(71, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(70)], "m_PlayAutomatically": false })));
    assert_eq!(
        build_ui(&shared, &HashMap::new(), 1, &dir, "kv[ui]").1.held,
        Some((AUTOPLAY_NEED, "a".to_string())),
        "another clip writes the property the loop writes"
    );
}

#[test]
fn either_weighted_mode_bit_carries_the_weights_and_a_rect_transforms_local_x_and_y_are_dropped() {
    let dir = std::env::temp_dir().join("avg_ui_bits");
    let colour = |doc: &Value| doc["clips"][0]["tracks"][0]["keys"].clone();
    for mode in 0..=5 {
        let o = with_clip(|c| {
            for (k, w) in [(0, 0.25), (1, 0.75)] {
                let key = &mut c["m_FloatCurves"][0]["curve"]["m_Curve"][k];
                key["inWeight"] = json!(w);
                key["outWeight"] = json!(1.0 - w);
            }
            c["m_FloatCurves"][0]["curve"]["m_Curve"][1]["weightedMode"] = json!(mode)
        });
        let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
        assert!(
            doc["nodes"][1].get("held").is_none(),
            "weighted mode {mode}"
        );
        let want = if mode & 3 == 0 {
            json!([[0.0, 1.0, 0.0, 0.0], [0.5, 0.25, 0.0, 0.0]])
        } else {
            json!([
                [0.0, 1.0, 0.0, 0.0, 0, 0.25, 0.75],
                [0.5, 0.25, 0.0, 0.0, mode & 3, 0.75, 0.25]
            ])
        };
        assert_eq!(colour(&doc), want, "weighted mode {mode}");
    }
    for missing in ["inWeight", "outWeight"] {
        let bare = with_clip(|c| {
            let keys = &mut c["m_FloatCurves"][0]["curve"]["m_Curve"];
            for k in 0..2 {
                keys[k]["inWeight"] = json!(0.5);
                keys[k]["outWeight"] = json!(0.5);
            }
            keys[1]["weightedMode"] = json!(1);
            keys[0].as_object_mut().unwrap().remove(missing);
        });
        assert_eq!(
            build_ui(&bare, &HashMap::new(), 1, &dir, "kv[ui]").0["nodes"][1]["held"],
            "uiKeyValue",
            "a weighted curve with a key that has no {missing} is not one the reader can take"
        );
    }
    for (axis, carried) in [("x", false), ("y", false), ("z", true)] {
        let o = with_clip(|c| {
            c["m_FloatCurves"][3]["attribute"] = json!(format!("m_LocalPosition.{axis}"));
        });
        let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
        assert!(doc["nodes"][1].get("held").is_none(), "{axis}");
        let found = doc["clips"][0]["tracks"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["prop"] == format!("localPosition.{axis}"));
        assert_eq!(found, carried, "{axis}");
        assert_eq!(
            doc["unhonoured"]
                .get("inert local position curve")
                .is_some(),
            !carried,
            "{axis}"
        );
        let o = with_clip(|c| {
            c["m_FloatCurves"][3]["attribute"] = json!(format!("m_LocalPosition.{axis}"));
            c["m_FloatCurves"][3]["classID"] = json!(4);
        });
        let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
        assert_eq!(doc["nodes"][1]["held"], "uiLocalPosition", "class 4 {axis}");
    }
}

#[test]
fn a_uiparticle_under_a_node_a_clip_tilts_is_left_out_and_under_one_it_only_spins_is_not() {
    let turn = |x: f64, y: f64, slope_x: f64| {
        let mut key = vkey(0.0, [x, y, 0.3, 0.9], None);
        key["inSlope"]["x"] = json!(slope_x);
        let mut o = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
        let rot = json!([{ "path": "", "curve": { "m_Curve": [key] } }]);
        o.insert(50, (74, clip("turn", 0, rot, json!([]), json!([]))));
        o.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
        let doc = ui_doc(&o);
        doc["unhonoured"]["UIParticle"][0]
            .as_str()
            .is_some_and(|w| w.contains("tilted node"))
    };
    assert!(!turn(0.0, 0.0, 0.0));
    assert!(turn(0.2, 0.0, 0.0));
    assert!(turn(0.0, 0.2, 0.0));
    assert!(turn(0.0, 0.0, 0.5));
    assert!(!turn(1e-7, 0.0, 0.0));
}

fn held_by(o: &Objects) -> Option<&'static str> {
    let dir = std::env::temp_dir().join("avg_ui_hold");
    build_ui(o, &HashMap::new(), 1, &dir, "kv[ui]")
        .1
        .held
        .map(|h| h.0)
}

fn with_clip(edit: impl FnOnce(&mut Value)) -> Objects {
    let mut o = prefab();
    edit(&mut o.get_mut(&50).unwrap().1);
    o
}

#[test]
fn a_clip_whose_range_is_not_its_last_key_time_holds_the_prefab() {
    assert_eq!(held_by(&prefab()), None);
    let late = with_clip(|c| {
        for curve in c["m_FloatCurves"].as_array_mut().unwrap() {
            for k in curve["curve"]["m_Curve"].as_array_mut().unwrap() {
                k["time"] = json!(k["time"].as_f64().unwrap() + 0.25);
            }
        }
    });
    assert_eq!(held_by(&late), Some(CLIP_RANGE_NEED));
    let sprite = with_clip(|c| c["m_PPtrCurves"] = json!([{ "path": "img" }]));
    assert_eq!(held_by(&sprite), Some(CLIP_RANGE_NEED));
    let event = with_clip(|c| c["m_Events"] = json!([{ "time": 0.5 }]));
    assert_eq!(held_by(&event), Some(CLIP_RANGE_NEED));
    let endless =
        with_clip(|c| c["m_FloatCurves"][0]["curve"]["m_Curve"][1]["time"] = json!("inf"));
    assert_eq!(held_by(&endless), Some(CLIP_RANGE_NEED));
    let still = |wrap: i64| {
        with_clip(|c| {
            c["m_WrapMode"] = json!(wrap);
            c["m_FloatCurves"] = json!([curve(
                "img",
                "m_Color.r",
                114,
                json!([{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }])
            )]);
        })
    };
    assert_eq!(held_by(&still(2)), Some(CLIP_RANGE_NEED));
    assert_eq!(held_by(&still(4)), Some(CLIP_RANGE_NEED));
    assert_eq!(held_by(&still(0)), None);
    let (doc, _) = build_ui(
        &still(0),
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_hold"),
        "kv[ui]",
    );
    assert_eq!(doc["clips"][0]["length"], 0.0);
    let empty = with_clip(|c| c["m_FloatCurves"] = json!([]));
    let (doc, summary) = build_ui(
        &empty,
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_hold"),
        "kv[ui]",
    );
    assert!(summary.held.is_none());
    assert_eq!(
        doc["clips"][0]["length"], 1.0,
        "a clip with no curve spans 0 to 1"
    );
    let missing = with_clip(|c| {
        c["m_FloatCurves"][4]["curve"]["m_Curve"] =
            json!([{ "time": 0.0, "value": 1.0 }, { "time": 9.0, "value": 1.0 }])
    });
    let (doc, _) = build_ui(
        &missing,
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_hold"),
        "kv[ui]",
    );
    assert_eq!(
        doc["clips"][0]["length"], 9.0,
        "a curve that binds nothing still counts in the range"
    );
}

#[test]
fn entries_that_sample_two_clips_hold_the_prefab_and_two_entries_on_one_clip_do_not() {
    let mut o = prefab();
    let mut second = o[&50].1.clone();
    second["m_Name"] = json!("hide");
    second["m_FloatCurves"] = json!([curve(
        "label",
        "m_IsActive",
        1,
        json!([{ "time": 0.0, "value": 0.0, "inSlope": 0.0, "outSlope": 0.0 }])
    )]);
    o.insert(52, (74, second));
    o.get_mut(&51).unwrap().1["m_Animations"] = json!([pptr(50), pptr(52)]);
    let entries = |names: &[&str]| {
        let mut v = o.clone();
        v.get_mut(&43).unwrap().1["_entries"] = names
            .iter()
            .map(|n| json!({ "animationName": n }))
            .collect();
        held_by(&v)
    };
    assert_eq!(entries(&["show", "hide"]), Some(ENTRY_CLIPS_NEED));
    assert_eq!(entries(&["show", "show"]), None);
    assert_eq!(entries(&["hide"]), None);
    assert_eq!(entries(&["show", "gone"]), None);
    assert_eq!(ENTRY_CLIPS_NEED, "uiEntryClips");
}

#[test]
fn a_wrap_mode_the_client_has_no_branch_for_holds_the_prefab() {
    for wrap in [0, 1, 2, 4, 8] {
        assert_eq!(
            held_by(&with_clip(|c| c["m_WrapMode"] = json!(wrap))),
            None,
            "{wrap}"
        );
    }
    for wrap in [3, 5, 16] {
        assert_eq!(
            held_by(&with_clip(|c| c["m_WrapMode"] = json!(wrap))),
            Some(CLIP_WRAP_NEED),
            "{wrap}"
        );
    }
    let mut by_component = prefab();
    by_component.get_mut(&51).unwrap().1["m_WrapMode"] = json!(3);
    assert_eq!(held_by(&by_component), Some(CLIP_WRAP_NEED));
}

#[test]
fn a_key_number_the_reader_has_no_rule_for_omits_its_node_and_a_signed_infinite_slope_is_carried() {
    let dir = std::env::temp_dir().join("avg_ui_keys");
    let slopes = with_clip(|c| {
        c["m_FloatCurves"][0]["curve"]["m_Curve"][0]["outSlope"] = json!("-inf");
        c["m_FloatCurves"][0]["curve"]["m_Curve"][1]["inSlope"] = json!("inf");
    });
    let (doc, _) = build_ui(&slopes, &HashMap::new(), 1, &dir, "kv[ui]");
    assert_eq!(
        doc["clips"][0]["tracks"][0]["keys"],
        json!([[0.0, 1.0, 0.0, "-inf"], [0.5, 0.25, null, 0.0]])
    );
    assert!(doc["nodes"][1].get("held").is_none());
    for (field, bad) in [
        ("value", json!("nan")),
        ("value", json!("inf")),
        ("time", json!("nan")),
        ("inSlope", json!("nan")),
        ("outSlope", Value::Null),
        ("outSlope", json!({})),
    ] {
        let o = with_clip(|c| {
            let key = &mut c["m_FloatCurves"][3]["curve"]["m_Curve"][0];
            if bad.is_object() {
                key.as_object_mut().unwrap().remove(field);
            } else {
                key[field] = bad.clone();
            }
        });
        let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
        assert_eq!(doc["nodes"][1]["held"], "uiKeyValue", "{field} {bad}");
        assert_eq!(doc["nodes"][1]["omit"], true);
        assert_eq!(
            doc["unhonoured"]["key not finite"],
            json!(["show:img:m_AnchoredPosition.y"])
        );
        assert!(
            doc["clips"][0]["tracks"]
                .as_array()
                .unwrap()
                .iter()
                .all(|t| t["prop"] != "anchoredPosition.y")
        );
    }
    let mut o = nested();
    let mut key = vkey(0.0, [0.0, 0.0, 0.0, 1.0], None);
    key["outSlope"]["y"] = json!("inf");
    key["inSlope"]["w"] = json!("-inf");
    let rot = json!([{ "path": "a", "curve": { "m_Curve": [key.clone()] } }]);
    o.insert(50, (74, clip("turn", 0, rot, json!([]), json!([]))));
    o.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    let keys: Vec<&Value> = doc["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .map(|t| &t["keys"][0])
        .collect();
    assert_eq!(
        keys,
        [
            &json!([0.0, 0.0, 0.0, 0.0]),
            &json!([0.0, 0.0, 0.0, null]),
            &json!([0.0, 0.0, 0.0, 0.5]),
            &json!([0.0, 1.0, "-inf", 0.0])
        ],
        "each axis keeps its own tangent: the reader joins a quaternion's"
    );
    key["value"]["z"] = json!("nan");
    o.get_mut(&50).unwrap().1["m_RotationCurves"][0]["curve"]["m_Curve"] = json!([key]);
    let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    assert_eq!(doc["nodes"][1]["held"], "uiKeyValue");
    assert_eq!(doc["clips"][0]["tracks"], json!([]));
}

#[test]
fn a_position_or_euler_curve_omits_the_node_it_binds() {
    let dir = std::env::temp_dir().join("avg_ui_vec");
    for field in ["m_PositionCurves", "m_EulerCurves"] {
        let o = with_clip(|c| {
            c[field] = json!([{ "path": "img", "curve": { "m_Curve": [{ "time": 0.0 }, { "time": 4.0 }] } }, { "path": "nowhere", "curve": { "m_Curve": [] } }]);
        });
        let (doc, summary) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
        assert_eq!(doc["nodes"][1]["held"], "uiTrack", "{field}");
        assert!(summary.held.is_none());
        assert_eq!(
            doc["clips"][0]["length"], 4.0,
            "its keys count in the clip's range"
        );
    }
}

#[test]
fn a_prefab_with_legacy_clips_is_written_whole_and_one_with_a_held_clip_is_a_stub_by_name() {
    let o = prefab();
    let out = std::env::temp_dir().join(format!("avg_ui_legacy_{}", std::process::id()));
    let whole = export_ui(&o, &HashMap::new(), &out, "act47side_01");
    assert_eq!(whole.files, 1);
    assert!(whole.clips > 0);
    assert!(whole.withheld.is_none());
    let dir = out.join("spine/avg/animatedkv/act47side_01");
    let doc: Value =
        serde_json::from_slice(&std::fs::read(dir.join("act47side_01[ui].json")).unwrap()).unwrap();
    assert!(doc.get("held").is_none());
    assert_eq!(doc["nodes"].as_array().unwrap().len(), 3);
    assert_eq!(doc["clips"][0]["tracks"].as_array().unwrap().len(), 4);
    let held = export_ui(
        &with_clip(|c| c["m_WrapMode"] = json!(3)),
        &HashMap::new(),
        &out,
        "act49side_02",
    );
    assert_eq!(held.files, 1);
    assert!(held.withheld.is_some_and(|w| w.contains("legacy clip")));
    let dir = out.join("spine/avg/animatedkv/act49side_02");
    let stub: Value =
        serde_json::from_slice(&std::fs::read(dir.join("act49side_02[ui].json")).unwrap()).unwrap();
    assert_eq!(stub["held"], "uiClipWrap");
    assert_eq!(stub["nodes"], json!([]));
    assert_eq!(stub["clips"], json!([]));
    assert_eq!(stub["autoplay"], json!([]));
    assert_eq!(stub["textures"], json!([]));
    assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 1);
    let named = export_ui(
        &with_clip(|c| c["m_WrapMode"] = json!(3)),
        &HashMap::new(),
        &out,
        "act4mainss_01",
    );
    assert!(
        named
            .withheld
            .is_some_and(|w| w.contains("background plate"))
    );
    let stub: Value = serde_json::from_slice(
        &std::fs::read(out.join("spine/avg/animatedkv/act4mainss_01/act4mainss_01[ui].json"))
            .unwrap(),
    )
    .unwrap();
    assert_eq!(
        stub["held"], "uiPrefabSubset",
        "a prefab held by its own name keeps that name"
    );
    let _ = std::fs::remove_dir_all(&out);
}

#[test]
fn a_spell_sticker_is_written_whole_unless_its_clip_is_held_or_takes_the_end_event_outside_mode_0()
{
    use unpacker::export::avg_spell::{SPELL_ROOT, export_spell};
    let out = std::env::temp_dir().join(format!("avg_spell_legacy_{}", std::process::id()));
    let read = |stem: &str| -> Value {
        let dir = out.join(SPELL_ROOT).join(stem);
        serde_json::from_slice(&std::fs::read(dir.join(format!("{stem}[ui].json"))).unwrap())
            .unwrap()
    };
    let whole = export_spell(&prefab(), &HashMap::new(), &out, "sticker_a");
    assert!(whole.withheld.is_none());
    assert!(whole.clips > 0);
    assert!(read("sticker_a").get("held").is_none());
    assert_eq!(read("sticker_a")["clips"][0]["play"], 0);
    for (stem, wrap, need) in [
        ("sticker_b", 1, Some("uiClipWrap")),
        ("sticker_c", 8, Some("uiClipWrap")),
        ("sticker_d", 2, None),
        ("sticker_e", 4, None),
        ("sticker_f", 3, Some("uiClipWrap")),
    ] {
        let o = with_clip(|c| c["m_WrapMode"] = json!(wrap));
        let s = export_spell(&o, &HashMap::new(), &out, stem);
        assert_eq!(s.withheld.is_some(), need.is_some(), "{stem}");
        let doc = read(stem);
        assert_eq!(doc.get("held").and_then(Value::as_str), need, "{stem}");
        assert_eq!(doc["nodes"].as_array().unwrap().is_empty(), need.is_some());
        assert_eq!(
            std::fs::read_dir(out.join(SPELL_ROOT).join(stem))
                .unwrap()
                .count(),
            1
        );
    }
    let mut by_component = prefab();
    by_component.get_mut(&51).unwrap().1["m_WrapMode"] = json!(2);
    export_spell(&by_component, &HashMap::new(), &out, "sticker_h");
    assert_eq!(read("sticker_h")["held"], "uiClipWrap");
    let ranged = export_spell(
        &with_clip(|c| c["m_Events"] = json!([{ "time": 0.5 }])),
        &HashMap::new(),
        &out,
        "sticker_g",
    );
    assert!(ranged.withheld.is_some_and(|w| w.contains("legacy clip")));
    assert_eq!(read("sticker_g")["held"], "uiClipRange");
    let _ = std::fs::remove_dir_all(&out);
}

#[test]
fn a_sliced_image_carries_its_inner_uv_and_fill_settings() {
    let mut o = nested();
    let px: Vec<u8> = vec![255; 10 * 8 * 4];
    o.insert(70, (28, json!({ "m_Name": "t", "m_Width": 10, "m_Height": 8, "_decodedRGBA": base64_encode(&px) })));
    o.insert(71, (213, json!({
        "m_Rect": { "x": 0.0, "y": 0.0, "width": 10.0, "height": 8.0 },
        "m_Border": { "x": 2.0, "y": 1.0, "z": 3.0, "w": 4.0 }, "m_PixelsToUnits": 100.0,
        "m_RD": { "texture": pptr(70), "alphaTexture": pptr(0), "settingsRaw": 0, "textureRect": { "x": 0.0, "y": 0.0, "width": 10.0, "height": 8.0 }, "textureRectOffset": { "x": 0.0, "y": 0.0 } },
    })));
    o.insert(72, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Sprite": pptr(71), "m_Type": 1, "m_FillCenter": 0, "m_PixelsPerUnitMultiplier": 2.0, "m_Material": pptr(0) })));
    let (doc, _) = build_ui(
        &o,
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_sliced"),
        "kv[ui]",
    );
    let g = &doc["nodes"][1]["graphic"];
    assert_eq!(g["sprite"]["inner"], json!([0.2, 0.125, 0.7, 0.5]));
    assert_eq!(g["fillCenter"], false);
    assert_eq!(g["ppuMultiplier"], 2.0);
    assert!(doc["unhonoured"].get("image type").is_none());
}

fn base64_encode(b: &[u8]) -> String {
    base64::Engine::encode(&base64::engine::general_purpose::STANDARD, b)
}

#[test]
fn linking_without_dependencies_leaves_external_references_alone() {
    let mut o = nested();
    let ext = json!({ "m_FileID": 1, "m_PathID": 99 });
    o.insert(80, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Sprite": ext.clone(), "m_Type": 0, "m_Material": pptr(0) })));
    let copied = link_externals(&mut o, &["CAB-x".to_string()], &UiDeps::default());
    assert_eq!(copied, 0);
    assert_eq!(o[&80].1["m_Sprite"], ext);
}

#[test]
fn linking_copies_a_sprite_its_texture_and_a_material_chain_from_their_bundles() {
    let mut o = nested();
    o.insert(80, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Sprite": { "m_FileID": 1, "m_PathID": 99 }, "m_Type": 0, "m_Material": { "m_FileID": 1, "m_PathID": 97 }, "m_Script": { "m_FileID": 2, "m_PathID": 5 } })));
    let mut deps = UiDeps::default();
    let mut x = Objects::new();
    x.insert(
        99,
        (
            213,
            json!({ "m_RD": { "texture": pptr(98), "alphaTexture": pptr(0) } }),
        ),
    );
    x.insert(98, (28, json!({ "m_Name": "atlas", "m_Width": 1, "m_Height": 1, "_decodedRGBA": base64_encode(&[1, 2, 3, 4]) })));
    x.insert(97, (21, json!({ "_shaderName": "UI/Default", "m_SavedProperties": { "m_TexEnvs": { "_DissolveTex": { "m_Texture": { "m_FileID": 1, "m_PathID": 7 } } } } })));
    deps.insert("CAB-x", x, vec!["CAB-y".to_string()]);
    let mut y = Objects::new();
    y.insert(7, (28, json!({ "m_Name": "noise", "m_Width": 1, "m_Height": 1, "_decodedRGBA": base64_encode(&[9, 9, 9, 9]) })));
    deps.insert("CAB-y", y, vec![]);
    let copied = link_externals(
        &mut o,
        &["CAB-x".to_string(), "CAB-scripts".to_string()],
        &deps,
    );
    assert_eq!(copied, 4);
    let img = &o[&80].1;
    assert_eq!(
        img["m_Script"],
        json!({ "m_FileID": 2, "m_PathID": 5 }),
        "a reference into an unindexed bundle stays"
    );
    let sp = img["m_Sprite"]["m_PathID"].as_i64().unwrap();
    assert_eq!(img["m_Sprite"]["m_FileID"], 0);
    let tex = o[&sp].1["m_RD"]["texture"]["m_PathID"].as_i64().unwrap();
    assert_eq!(o[&tex].0, 28);
    assert_eq!(o[&tex].1["m_Name"], "atlas");
    assert_eq!(o[&sp].1["m_RD"]["alphaTexture"], pptr(0));
    let mat = img["m_Material"]["m_PathID"].as_i64().unwrap();
    let noise =
        o[&mat].1["m_SavedProperties"]["m_TexEnvs"]["_DissolveTex"]["m_Texture"]["m_PathID"]
            .as_i64()
            .unwrap();
    assert_eq!(o[&noise].1["m_Name"], "noise");
}

#[test]
fn a_withheld_prefab_writes_a_doc_that_holds_it_by_name_and_says_why() {
    let o = prefab();
    let out = std::env::temp_dir().join(format!("avg_ui_withheld_{}", std::process::id()));
    let held = export_ui(&o, &HashMap::new(), &out, "act4mainss_01");
    assert_eq!(held.files, 1);
    assert!(
        held.withheld
            .is_some_and(|w| w.contains("background plate"))
    );
    assert!(held.nodes > 0);
    let stub: Value = serde_json::from_slice(
        &std::fs::read(out.join("spine/avg/animatedkv/act4mainss_01/act4mainss_01[ui].json"))
            .unwrap(),
    )
    .unwrap();
    assert_eq!(stub["held"], "uiPrefabSubset");
    assert_eq!(stub["nodes"], json!([]));
    assert_eq!(stub["textures"], json!([]));
    assert!(stub.get("meshGroups").is_none());
    let mut grouped = prefab();
    rect(&mut grouped, 14, 4, "fx", 11, &[], json!({}));
    grouped.get_mut(&11).unwrap().1["m_Children"] = json!([pptr(12), pptr(13), pptr(14)]);
    grouped.insert(990, (114, json!({ "m_GameObject": pptr(4), "m_Enabled": 1, "_particles": [], "_meshSharing": 1, "_groupId": 7 })));
    assert_eq!(
        export_ui(&grouped, &HashMap::new(), &out, "act4mainss_01").files,
        1
    );
    let grouped_stub: Value = serde_json::from_slice(
        &std::fs::read(out.join("spine/avg/animatedkv/act4mainss_01/act4mainss_01[ui].json"))
            .unwrap(),
    )
    .unwrap();
    assert_eq!(grouped_stub["meshGroups"], json!([7]));
    assert!(withheld("act49side_01").is_none());
    assert!(withheld("act3mainss_01").is_none());
    let mut still = prefab();
    still.retain(|_, (class, _)| *class != 111);
    let kept = export_ui(&still, &HashMap::new(), &out, "act47side_01");
    assert!(kept.withheld.is_none());
    assert_eq!(kept.clips, 0);
    assert!(kept.files >= 1);
    let whole: Value = serde_json::from_slice(
        &std::fs::read(out.join("spine/avg/animatedkv/act47side_01/act47side_01[ui].json"))
            .unwrap(),
    )
    .unwrap();
    assert!(whole.get("held").is_none());
    assert!(!whole["nodes"].as_array().unwrap().is_empty());
    let _ = std::fs::remove_dir_all(&out);
}

/// Root `kv` (tf 11) holding a UIParticle node `fx` (tf 12) whose two systems sit on `fx/a` (tf 13) and `fx/b` (tf 14).
fn with_uiparticle(a: Value, b: Value, scale3d: f64) -> Objects {
    let mut o = Objects::new();
    rect(
        &mut o,
        11,
        1,
        "kv",
        0,
        &[12],
        json!({ "m_SizeDelta": { "x": 1280.0, "y": 720.0 } }),
    );
    rect(&mut o, 12, 2, "fx", 11, &[13, 14], json!({}));
    rect(&mut o, 13, 3, "a", 12, &[], json!({}));
    rect(&mut o, 14, 4, "b", 12, &[], json!({}));
    o.insert(60, (198, a));
    o.insert(61, (198, b));
    let s = json!({ "x": scale3d, "y": scale3d, "z": scale3d });
    o.insert(62, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "_particles": [pptr(60), pptr(61)], "_scale3D": s })));
    o
}

fn system(go: i64, extra: Value) -> Value {
    let mut v = json!({
        "m_GameObject": pptr(go), "moveWithTransform": 0, "scalingMode": 0, "playOnAwake": true,
        "InitialModule": { "gravityModifier": { "minMaxState": 0, "scalar": 0.0 } },
        "EmissionModule": { "enabled": true },
    });
    if let (Some(m), Some(e)) = (v.as_object_mut(), extra.as_object()) {
        for (k, x) in e {
            m.insert(k.clone(), x.clone());
        }
    }
    v
}

fn ui_doc(o: &Objects) -> Value {
    let dir = std::env::temp_dir().join(format!("avg_ui_particles_doc_{}", std::process::id()));
    let (doc, _) = build_ui(o, &HashMap::new(), 1, &dir, "kv[ui]");
    let _ = std::fs::remove_dir_all(&dir);
    doc
}

fn gravity(go: i64) -> Value {
    system(
        go,
        json!({ "InitialModule": { "gravityModifier": { "minMaxState": 0, "scalar": 0.2 } } }),
    )
}

fn ui_unhonoured(o: &Objects) -> Value {
    let dir = std::env::temp_dir().join(format!("avg_ui_particles_{}", std::process::id()));
    let (doc, _) = build_ui(o, &HashMap::new(), 1, &dir, "kv[ui]");
    let _ = std::fs::remove_dir_all(&dir);
    assert!(doc["nodes"][1].get("particles").is_none());
    doc["unhonoured"].clone()
}

#[test]
fn uiparticle_systems_the_client_bakes_differently_are_named_and_left_out() {
    let mut o = with_uiparticle(
        system(3, json!({ "moveWithTransform": 1 })),
        gravity(4),
        1.0,
    );
    o.get_mut(&12).unwrap().1["m_LocalRotation"] =
        json!({ "x": 0.0, "y": 0.0, "z": 0.38, "w": 0.92 });
    let un = ui_unhonoured(&o);
    assert_eq!(
        un["UIParticle system"],
        json!([
            "fx/a: world simulation space under a moving node or beside local systems",
            "fx/b: gravity under a turned, mirrored or unevenly scaled node"
        ])
    );
    assert!(un.get("UIParticle").is_none());
    let scaled = with_uiparticle(
        system(3, json!({ "moveWithTransform": 1 })),
        system(4, json!({ "moveWithTransform": 1, "scalingMode": 1 })),
        10.0,
    );
    assert_eq!(
        ui_unhonoured(&scaled)["UIParticle system"],
        json!([
            "fx/a: world simulation space under a scale3D other than 1",
            "fx/b: Local or Shape scaling mode"
        ])
    );
}

fn named_for(o: &Objects, sys: &str, why: &str) -> bool {
    ui_doc(o)["unhonoured"]["UIParticle system"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|v| {
            v.as_str()
                .is_some_and(|s| s.starts_with(sys) && s.contains(why))
        })
}

fn named(o: &Objects, sys: &str) -> bool {
    named_for(o, sys, "")
}

#[test]
fn a_null_particles_entry_is_dropped_and_a_dangling_one_is_named() {
    let mut o = with_uiparticle(
        system(3, json!({ "moveWithTransform": 1 })),
        gravity(4),
        1.0,
    );
    let with = |o: &mut Objects, list: Value| o.get_mut(&62).unwrap().1["_particles"] = list;
    let missing = |o: &Objects| {
        ui_doc(o)["unhonoured"]["UIParticle system"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|v| v.as_str().is_some_and(|s| s.ends_with("missing system")))
            .count()
    };
    with(&mut o, json!([pptr(60), pptr(0), pptr(61)]));
    assert_eq!(missing(&o), 0);
    assert!(named(&o, "fx/a") && named(&o, "fx/b"));
    with(&mut o, json!([pptr(60), pptr(99), pptr(61)]));
    assert_eq!(missing(&o), 1);
}

#[test]
fn scale3d_leaves_a_local_space_system_where_the_world_bake_puts_it() {
    let scaled = with_uiparticle(system(3, json!({})), system(4, json!({})), 10.0);
    assert!(!named_for(&scaled, "fx/a", "scale3D"));
    assert!(!named_for(&scaled, "fx/b", "scale3D"));
    let world = with_uiparticle(
        system(3, json!({ "moveWithTransform": 1 })),
        system(4, json!({ "moveWithTransform": 1 })),
        10.0,
    );
    assert!(named_for(&world, "fx/a", "scale3D"));
    assert!(named_for(&world, "fx/b", "scale3D"));
}

#[test]
fn a_system_without_a_main_material_or_with_render_mode_none_draws_nothing_and_is_not_named() {
    let mut o = with_uiparticle(
        system(3, json!({ "scalingMode": 1 })),
        system(4, json!({ "scalingMode": 1 })),
        1.0,
    );
    o.insert(
        70,
        (
            199,
            json!({ "m_GameObject": pptr(3), "m_RenderMode": 0, "m_Materials": [pptr(0)] }),
        ),
    );
    o.insert(
        71,
        (
            199,
            json!({ "m_GameObject": pptr(4), "m_RenderMode": 5, "m_Materials": [pptr(99)] }),
        ),
    );
    assert!(!named(&o, "fx/a"));
    assert!(!named(&o, "fx/b"));
    o.get_mut(&70).unwrap().1["m_Materials"] = json!([pptr(99)]);
    assert!(named(&o, "fx/a"));
}

#[test]
fn renders_main_reads_the_render_mode_and_the_first_material() {
    use unpacker::export::avg_effect::renders_main;
    assert!(renders_main(None));
    assert!(renders_main(Some(
        &json!({ "m_RenderMode": 0, "m_Materials": [pptr(5)] })
    )));
    assert!(!renders_main(Some(
        &json!({ "m_RenderMode": 0, "m_Materials": [pptr(0)] })
    )));
    assert!(!renders_main(Some(
        &json!({ "m_RenderMode": 0, "m_Materials": [] })
    )));
    assert!(!renders_main(Some(
        &json!({ "m_RenderMode": 5, "m_Materials": [pptr(5)] })
    )));
}

fn gravity_named(o: &Objects) -> bool {
    ui_doc(o)["unhonoured"]["UIParticle system"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|v| v.as_str().is_some_and(|s| s.contains("gravity")))
}

#[test]
fn gravity_is_left_out_only_where_a_turn_mirror_or_uneven_scale_bends_it() {
    let even = with_uiparticle(system(3, json!({})), gravity(4), 1.0);
    assert!(!gravity_named(&even));
    let mut uneven = with_uiparticle(system(3, json!({})), gravity(4), 1.0);
    uneven.insert(
        50,
        (
            74,
            clip(
                "breathe",
                0,
                json!([]),
                json!([{ "path": "fx", "curve": { "m_Curve": [vkey(0.0, [1.0, 1.0, 1.0, 0.0], None), vkey(1.0, [1.2, 1.1, 1.0, 0.0], None)] } }]),
                json!([]),
            ),
        ),
    );
    uneven.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    assert!(gravity_named(&uneven));
    let mut mirrored = with_uiparticle(system(3, json!({})), gravity(4), 1.0);
    mirrored.get_mut(&11).unwrap().1["m_LocalScale"] = json!({ "x": -1.0, "y": -1.0, "z": 1.0 });
    assert!(gravity_named(&mirrored));
}

#[test]
fn rest_positions_come_from_the_anchors_not_the_serialized_local_position() {
    let node = |parent: Value, amin: [f64; 2], amax: [f64; 2], size: [f64; 2], pos: [f64; 2]| json!({ "parent": parent, "anchorMin": amin, "anchorMax": amax, "pivot": [0.5, 0.5], "sizeDelta": size, "anchoredPosition": pos });
    let nodes = [
        node(Value::Null, [0.0, 0.0], [1.0, 1.0], [0.0, 0.0], [0.0, 0.0]),
        node(
            json!(0),
            [0.5, 0.5],
            [0.5, 0.5],
            [30.0, 30.0],
            [29.2, 228.7],
        ),
        node(json!(1), [1.0, 1.0], [1.0, 1.0], [0.1, 0.1], [2.9, -9.0]),
        node(json!(0), [0.0, 0.0], [0.0, 0.0], [0.0, 0.0], [10.0, 20.0]),
    ];
    let got = unpacker::export::avg_ui::rest_local_positions(&nodes);
    let want = [[0.0, 0.0], [29.2, 228.7], [17.9, 6.0], [-630.0, -340.0]];
    for (g, w) in got.iter().zip(want) {
        assert!(
            (g[0] - w[0]).abs() < 1e-9 && (g[1] - w[1]).abs() < 1e-9,
            "{g:?} vs {w:?}"
        );
    }
}

#[test]
fn a_uiparticle_under_a_rect_mask_keeps_only_systems_whose_shader_clips() {
    let mut masked = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    masked.insert(63, (114, json!({ "m_GameObject": pptr(1), "m_Enabled": 1, "m_Padding": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 0.0 }, "m_Softness": { "x": 0, "y": 0 } })));
    let why = "under a RectMask2D, its shader has no UNITY_UI_CLIP_RECT variant";
    assert_eq!(
        ui_unhonoured(&masked)["UIParticle system"],
        json!([format!("fx/a: {why}"), format!("fx/b: {why}")])
    );
    let mut soft = masked.clone();
    soft.get_mut(&63).unwrap().1["m_Softness"] = json!({ "x": 4, "y": 0 });
    assert_eq!(
        ui_unhonoured(&soft)["UIParticle"],
        json!(["fx (2 systems): under a RectMask2D with softness"])
    );
}

#[test]
fn a_uiparticle_child_a_clip_only_switches_is_drawn_but_one_it_moves_is_left_out() {
    let mut switched = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    switched.insert(
        50,
        (74, json!({ "m_Name": "show", "m_FloatCurves": [{ "path": "fx/a", "attribute": "m_IsActive", "classID": 1 }], "m_PositionCurves": [] })),
    );
    switched.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    assert!(ui_doc(&switched)["unhonoured"].get("UIParticle").is_none());
    let mut moved = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    moved.insert(
        50,
        (74, json!({ "m_Name": "show", "m_FloatCurves": [], "m_PositionCurves": [{ "path": "fx/a" }] })),
    );
    moved.insert(51, (111, json!({ "m_GameObject": pptr(1), "m_Animations": [pptr(50)], "m_PlayAutomatically": false })));
    assert_eq!(
        ui_unhonoured(&moved)["UIParticle"],
        json!(["fx (2 systems): a clip drives a node below the UIParticle beyond activation"])
    );
}

#[test]
fn the_gameobjects_whose_depth_scale_a_clip_keys_are_seen_and_no_other_track_counts() {
    use std::collections::HashSet;
    use unpacker::export::avg_ui::depth_keyed;
    let clip = |node: u64, prop: &str| json!({ "tracks": [{ "node": node, "prop": prop, "keys": [[0.0, 0.0, 0.0, 0.0]] }] });
    let gos = [70, 71, 72, 73, 74];
    assert!(depth_keyed(&[], &gos).is_empty());
    assert_eq!(
        depth_keyed(&[clip(1, "localScale.z")], &gos),
        HashSet::from([71])
    );
    for prop in ["localScale.x", "localScale.y", "localPosition.z", "rot.z"] {
        assert!(depth_keyed(&[clip(1, prop)], &gos).is_empty(), "{prop}");
    }
    assert_eq!(
        depth_keyed(
            &[
                clip(0, "rot.z"),
                clip(2, "localScale.z"),
                clip(4, "localScale.z")
            ],
            &gos
        ),
        HashSet::from([72, 74])
    );
    assert!(depth_keyed(&[clip(5, "localScale.z")], &gos).is_empty());
}

#[test]
fn the_gameobjects_a_clip_moves_in_depth_or_turns_out_of_the_plane_are_seen_by_any_key() {
    use std::collections::HashSet;
    use unpacker::export::avg_ui::depth_moved;
    let clip = |node: u64, prop: &str| json!({ "tracks": [{ "node": node, "prop": prop, "keys": [[0.0, 0.0, 0.0, 0.0]] }] });
    let gos = [70, 71, 72, 73, 74];
    assert!(depth_moved(&[], &gos).is_empty());
    for (prop, node, go) in [
        ("localPosition.z", 1, 71),
        ("rot.x", 2, 72),
        ("rot.y", 3, 73),
    ] {
        assert_eq!(
            depth_moved(&[clip(node, prop)], &gos),
            HashSet::from([go]),
            "{prop}"
        );
    }
    for prop in [
        "localPosition.x",
        "localScale.z",
        "rot.z",
        "rot.w",
        "anchoredPosition.y",
    ] {
        assert!(depth_moved(&[clip(1, prop)], &gos).is_empty(), "{prop}");
    }
    assert_eq!(
        depth_moved(
            &[
                clip(0, "rot.z"),
                clip(4, "rot.x"),
                clip(2, "localPosition.z")
            ],
            &gos
        ),
        HashSet::from([72, 74])
    );
    assert!(depth_moved(&[clip(5, "rot.y")], &gos).is_empty());
}

#[test]
fn a_chain_is_planar_until_a_node_of_it_turns_about_x_or_y_or_moves_along_z() {
    use unpacker::export::avg_ui::planar_chain;
    let node = |rot: [f64; 4]| json!({ "rot": rot, "scale": [1.0, 1.0, 1.0] });
    let flat = [0.0, 0.0, 0.0, 1.0];
    let about_z = [0.0, 0.0, 0.6, 0.8];
    let rest = |rots: &[[f64; 4]]| rots.iter().map(|r| node(*r)).collect::<Vec<_>>();
    let nodes = rest(&[flat, about_z, flat]);
    assert!(planar_chain(&nodes, &[], &[0, 1, 2]));
    assert!(planar_chain(&nodes, &[], &[]));
    for (k, rot) in [
        (0, [1e-9, 0.0, 0.0, 1.0]),
        (1, [0.0, 1e-9, 0.0, 1.0]),
        (2, [0.3, 0.0, 0.0, 0.95]),
    ] {
        let mut turned = rest(&[flat, about_z, flat]);
        turned[k] = node(rot);
        assert!(!planar_chain(&turned, &[], &[0, 1, 2]), "node {k}");
        let off: Vec<usize> = (0..3).filter(|&n| n != k).collect();
        assert!(planar_chain(&turned, &[], &off), "node {k} off the chain");
    }
    let clip = |node: u64, prop: &str, keys: Value| json!({ "tracks": [{ "node": node, "prop": prop, "keys": keys }] });
    let moved = json!([[0.0, 0.0, 0.0, 0.0], [1.0, 0.25, 0.0, 0.0]]);
    let still = json!([[0.0, 0.0, 0.0, 0.0], [1.0, 0.0, 0.0, 0.0]]);
    for prop in ["rot.x", "rot.y", "localPosition.z"] {
        assert!(
            !planar_chain(&nodes, &[clip(1, prop, moved.clone())], &[0, 1, 2]),
            "{prop}"
        );
        assert!(
            planar_chain(&nodes, &[clip(1, prop, still.clone())], &[0, 1, 2]),
            "{prop} still"
        );
        assert!(
            planar_chain(&nodes, &[clip(1, prop, moved.clone())], &[0, 2]),
            "{prop} off the chain"
        );
        assert!(
            !planar_chain(
                &nodes,
                &[
                    clip(0, "rot.z", moved.clone()),
                    clip(2, prop, moved.clone())
                ],
                &[0, 1, 2]
            ),
            "{prop} second clip"
        );
    }
    for prop in [
        "rot.z",
        "localPosition.x",
        "localPosition.y",
        "localScale.x",
    ] {
        assert!(
            planar_chain(&nodes, &[clip(1, prop, moved.clone())], &[0, 1, 2]),
            "{prop}"
        );
    }
    let slope = json!([[0.0, 0.0, 0.5, 0.0], [1.0, 0.0, 0.0, 0.0]]);
    let tangent = json!([[0.0, 0.0, 0.0, 0.5]]);
    assert!(!planar_chain(&nodes, &[clip(1, "rot.x", slope)], &[1]));
    assert!(!planar_chain(&nodes, &[clip(1, "rot.y", tangent)], &[1]));
    assert!(planar_chain(
        &nodes,
        &[clip(1, "rot.x", json!([[5.0, 0.0, 0.0, 0.0]]))],
        &[1]
    ));
}

fn group_doc(o: &Objects) -> Value {
    build_ui(
        o,
        &HashMap::new(),
        1,
        &std::env::temp_dir().join("avg_ui_groups"),
        "kv[ui]",
    )
    .0
}

fn root_alpha_tracks(doc: &Value) -> usize {
    doc["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| t["prop"] == "alpha")
        .count()
}

/// A second CanvasGroup 44 (alpha 0.25) beside the root's group 40 (alpha 0.5), listed in `order` on the root GameObject.
fn two_groups(order: &[i64], first_enabled: bool, second_enabled: bool) -> Objects {
    let mut o = prefab();
    o.get_mut(&40).unwrap().1["m_Enabled"] = json!(i64::from(first_enabled));
    o.insert(
        44,
        (
            225,
            json!({ "m_GameObject": pptr(1), "m_Alpha": 0.25, "m_Enabled": i64::from(second_enabled) }),
        ),
    );
    o.get_mut(&1).unwrap().1["m_Component"] = order
        .iter()
        .map(|&c| json!({ "component": pptr(c) }))
        .collect();
    o
}

#[test]
fn the_canvas_group_read_is_the_first_in_component_order_and_a_disabled_first_one_reads_as_none() {
    let doc = group_doc(&two_groups(&[11, 40, 44, 43, 51], true, true));
    assert_eq!(doc["nodes"][0]["alpha"], 0.5);
    assert_eq!(root_alpha_tracks(&doc), 1);
    let doc = group_doc(&two_groups(&[11, 44, 40, 43, 51], true, true));
    assert_eq!(doc["nodes"][0]["alpha"], 0.25);
    assert_eq!(root_alpha_tracks(&doc), 1);
    let doc = group_doc(&two_groups(&[11, 40, 44, 43, 51], false, true));
    assert!(
        doc["nodes"][0].get("alpha").is_none(),
        "the walk reads the disabled first group and passes over the node"
    );
    assert_eq!(root_alpha_tracks(&doc), 0, "the clip binds the first group");
    assert_eq!(
        doc["unhonoured"]["alpha track on no enabled CanvasGroup"],
        json!(["show::m_Alpha"])
    );
    let doc = group_doc(&two_groups(&[11, 44, 40, 43, 51], false, true));
    assert_eq!(doc["nodes"][0]["alpha"], 0.25);
    let doc = group_doc(&two_groups(&[11, 40, 44, 43, 51], true, false));
    assert_eq!(doc["nodes"][0]["alpha"], 0.5);
}

#[test]
fn a_disabled_group_writes_no_alpha_and_its_alpha_track_is_dropped_by_name() {
    let mut o = prefab();
    o.get_mut(&40).unwrap().1["m_Enabled"] = json!(0);
    o.get_mut(&40).unwrap().1["m_IgnoreParentGroups"] = json!(1);
    let doc = group_doc(&o);
    assert!(doc["nodes"][0].get("alpha").is_none());
    assert!(doc["nodes"][0].get("ignoreParentGroups").is_none());
    assert_eq!(root_alpha_tracks(&doc), 0);
    assert_eq!(
        doc["unhonoured"]["alpha track on no enabled CanvasGroup"],
        json!(["show::m_Alpha"])
    );
    assert!(doc["nodes"][0].get("omit").is_none());
}

#[test]
fn a_group_that_ignores_its_parents_says_so_and_one_that_does_not_carries_no_flag() {
    let doc = group_doc(&prefab());
    assert!(doc["nodes"][0].get("ignoreParentGroups").is_none());
    let mut o = prefab();
    o.get_mut(&40).unwrap().1["m_IgnoreParentGroups"] = json!(1);
    let doc = group_doc(&o);
    assert_eq!(doc["nodes"][0]["ignoreParentGroups"], true);
    assert_eq!(doc["nodes"][0]["alpha"], 0.5);
}

#[test]
fn an_alpha_track_on_a_node_without_a_canvas_group_is_dropped_by_name() {
    let o = with_clip(|c| {
        c["m_FloatCurves"].as_array_mut().unwrap().push(curve(
            "img",
            "m_Alpha",
            225,
            json!([{ "time": 0.0, "value": 0.5, "inSlope": 0.0, "outSlope": 0.0 }]),
        ));
    });
    let doc = group_doc(&o);
    let on_img = doc["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t["prop"] == "alpha" && t["node"] == 1);
    assert!(!on_img);
    assert_eq!(root_alpha_tracks(&doc), 1);
    assert_eq!(
        doc["unhonoured"]["alpha track on no enabled CanvasGroup"],
        json!(["show:img:m_Alpha"])
    );
}

#[test]
fn a_rest_group_alpha_outside_zero_to_one_holds_its_node_by_name() {
    for (alpha, held) in [
        (json!(1.5), true),
        (json!(-0.25), true),
        (Value::Null, true),
        (json!(0.0), false),
        (json!(1.0), false),
    ] {
        let mut o = prefab();
        o.get_mut(&40).unwrap().1["m_Alpha"] = alpha.clone();
        let doc = group_doc(&o);
        let node = &doc["nodes"][0];
        assert_eq!(node.get("omit").is_some(), held, "{alpha}");
        if held {
            assert_eq!(node["held"], GROUP_ALPHA_NEED, "{alpha}");
        }
    }
}

#[test]
fn a_canvas_anywhere_in_the_prefab_holds_it_whole_and_one_outside_it_does_not() {
    for (go, held) in [(2, true), (1, true), (99, false)] {
        let mut o = prefab();
        o.insert(
            60,
            (
                223,
                json!({ "m_GameObject": pptr(go), "m_Enabled": 1, "m_OverrideSorting": 0 }),
            ),
        );
        assert_eq!(
            held_by(&o),
            held.then_some(NESTED_CANVAS_NEED),
            "Canvas on {go}"
        );
    }
    let mut o = prefab();
    o.insert(
        60,
        (223, json!({ "m_GameObject": pptr(2), "m_Enabled": 0 })),
    );
    assert_eq!(
        held_by(&o),
        Some(NESTED_CANVAS_NEED),
        "a disabled Canvas too"
    );
    let out = std::env::temp_dir().join(format!("avg_ui_canvas_{}", std::process::id()));
    let summary = export_ui(&o, &HashMap::new(), &out, "act47side_01");
    assert_eq!(summary.files, 1);
    let stub: Value = serde_json::from_slice(
        &std::fs::read(out.join("spine/avg/animatedkv/act47side_01/act47side_01[ui].json"))
            .unwrap(),
    )
    .unwrap();
    assert_eq!(stub["held"], "uiNestedCanvas");
    assert_eq!(stub["nodes"], json!([]));
    let _ = std::fs::remove_dir_all(&out);
}

/// The root's group 40 (alpha 0.5) beside a clip that animates `attr` of the group on the root GameObject.
fn group_attr_curve(attr: &str, group_enabled: i64) -> Objects {
    let mut o = with_clip(|c| {
        c["m_FloatCurves"].as_array_mut().unwrap().push(curve(
            "",
            attr,
            225,
            json!([{ "time": 0.0, "value": 0.0, "inSlope": 0.0, "outSlope": 0.0 }, { "time": 1.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }]),
        ));
    });
    o.get_mut(&40).unwrap().1["m_Enabled"] = json!(group_enabled);
    o
}

#[test]
fn a_group_enabled_or_ignore_parents_curve_holds_its_node_for_a_group_on_or_off() {
    for attr in ["m_Enabled", "m_IgnoreParentGroups"] {
        for group_enabled in [1, 0] {
            let doc = group_doc(&group_attr_curve(attr, group_enabled));
            let what = format!("{attr} on a group enabled {group_enabled}");
            assert_eq!(doc["nodes"][0]["held"], "uiTrack", "{what}");
            assert!(doc["nodes"][0].get("omit").is_some(), "{what}");
            assert_eq!(
                doc["unhonoured"]["track not carried"],
                json!([format!("show::{attr}")]),
                "{what}"
            );
            let on_root = doc["clips"][0]["tracks"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|t| t["node"] == 0 && t["prop"] != "alpha")
                .count();
            assert_eq!(on_root, 0, "{what}: the curve is not written as a track");
            let dropped = doc["unhonoured"].get("alpha track on no enabled CanvasGroup");
            assert_eq!(
                dropped.is_some(),
                group_enabled == 0,
                "{what}: only the m_Alpha curve is dropped, and only for a disabled group"
            );
            if group_enabled == 0 {
                assert_eq!(dropped.unwrap(), &json!(["show::m_Alpha"]), "{what}");
            }
        }
    }
}

/// `prefab()` with a grandchild `leaf` (tf 14) under `img`, and an enabled CanvasGroup 45 of the given alpha on GameObject `go`.
fn group_below_root(go: i64, alpha: Value) -> Objects {
    let mut o = prefab();
    rect(&mut o, 14, 4, "leaf", 12, &[], json!({}));
    o.get_mut(&12).unwrap().1["m_Children"] = json!([pptr(14)]);
    o.insert(
        45,
        (
            225,
            json!({ "m_GameObject": pptr(go), "m_Alpha": alpha, "m_Enabled": 1 }),
        ),
    );
    o
}

fn omitted_names(doc: &Value) -> Vec<String> {
    doc["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|n| n.get("omit").is_some())
        .map(|n| n["name"].as_str().unwrap().to_string())
        .collect()
}

fn node_named<'a>(doc: &'a Value, name: &str) -> &'a Value {
    doc["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["name"] == name)
        .unwrap()
}

#[test]
fn a_rest_group_alpha_outside_zero_to_one_on_a_child_or_grandchild_holds_that_node_and_no_other() {
    for (go, name) in [(2, "img"), (4, "leaf")] {
        for alpha in [json!(1.5), json!(-0.25), Value::Null] {
            let doc = group_doc(&group_below_root(go, alpha.clone()));
            assert_eq!(omitted_names(&doc), [name], "{name} {alpha}");
            assert_eq!(
                node_named(&doc, name)["held"],
                GROUP_ALPHA_NEED,
                "{name} {alpha}"
            );
            assert_eq!(
                doc["unhonoured"]["CanvasGroup alpha outside [0, 1]"],
                json!([name]),
                "{name} {alpha}"
            );
        }
        let doc = group_doc(&group_below_root(go, json!(0.5)));
        assert!(omitted_names(&doc).is_empty(), "{name} at 0.5");
        assert_eq!(node_named(&doc, name)["alpha"], 0.5, "{name} at 0.5");
    }
}

#[test]
fn a_uiparticle_draws_alone_without_sharing_or_as_the_only_auto_or_primary_in_its_group() {
    for (mode, group, members, drawn) in [
        (0, 0, 0, true),
        (0, 7, 3, true),
        (1, 0, 1, true),
        (1, 0, 4, true),
        (1, -527_973_074, 1, true),
        (2, 7, 1, true),
        (1, 7, 2, false),
        (2, 7, 2, false),
        (3, 0, 1, false),
        (3, 7, 1, false),
        (4, 0, 1, false),
        (4, 7, 1, false),
        (5, 0, 0, false),
        (-1, 0, 0, false),
    ] {
        assert_eq!(
            ui_mesh_sharing_drawn(mode, group, members),
            drawn,
            "{mode} {group} {members}"
        );
    }
}

#[test]
fn a_uiparticle_whose_mesh_the_updater_shares_is_held_by_name_on_its_node() {
    let base = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    let shared = |o: &mut Objects, b: i64, mode: i64, group: i64| {
        let v = &mut o.get_mut(&b).unwrap().1;
        v["_meshSharing"] = json!(mode);
        v["_groupId"] = json!(group);
    };
    let held = |o: &Objects, k: usize| ui_doc(o)["nodes"][k]["held"].clone();
    for (mode, group) in [(4, 7), (4, 0), (3, 7), (3, 0), (6, 0)] {
        let mut o = base.clone();
        shared(&mut o, 62, mode, group);
        let doc = ui_doc(&o);
        assert_eq!(
            doc["nodes"][1]["held"],
            json!(MESH_SHARING_NEED),
            "{mode} {group}"
        );
        assert!(doc["nodes"][1].get("particles").is_none());
        assert_eq!(
            doc["unhonoured"]["UIParticle"],
            json!([format!(
                "fx (2 systems): uiMeshSharing: mesh sharing {mode}, group {group} of {}",
                usize::from(group != 0)
            )])
        );
    }
    for (mode, group) in [(0, 0), (0, 7), (1, 0), (1, -527_973_074), (2, 7)] {
        let mut o = base.clone();
        shared(&mut o, 62, mode, group);
        assert!(held(&o, 1).is_null(), "{mode} {group}");
    }
    let mut two = base.clone();
    shared(&mut two, 62, 1, 7);
    two.insert(63, (114, json!({ "m_GameObject": pptr(3), "m_Enabled": 1, "_particles": [pptr(60)], "_meshSharing": 2, "_groupId": 7 })));
    assert_eq!(held(&two, 1), json!(MESH_SHARING_NEED));
    assert_eq!(held(&two, 2), json!(MESH_SHARING_NEED));
    two.get_mut(&63).unwrap().1["_groupId"] = json!(8);
    assert!(held(&two, 1).is_null());
    two.get_mut(&63).unwrap().1["_groupId"] = json!(7);
    two.get_mut(&63).unwrap().1["_meshSharing"] = json!(0);
    assert!(held(&two, 1).is_null(), "a None UIParticle is no member");
    assert!(held(&two, 2).is_null());
    for other in [3, 4] {
        two.get_mut(&63).unwrap().1["_meshSharing"] = json!(other);
        assert_eq!(
            held(&two, 1),
            json!(MESH_SHARING_NEED),
            "an Auto beside a member of mode {other}"
        );
    }
    assert_eq!(ui_share_groups(&ui_doc(&two)), vec![7]);
}

#[test]
fn a_uiparticle_turned_under_a_scale_that_can_reach_zero_is_held_but_not_one_turned_above() {
    let turned = json!({ "x": 0.0, "y": 0.0, "z": 0.38, "w": 0.92 });
    let mut o = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    o.get_mut(&12).unwrap().1["m_LocalRotation"] = turned.clone();
    o.get_mut(&11).unwrap().1["m_LocalScale"] = json!({ "x": 0.0, "y": 1.0, "z": 1.0 });
    let doc = ui_doc(&o);
    assert_eq!(doc["nodes"][1]["held"], json!(SCALE_TURN_NEED));
    assert!(doc["nodes"][1].get("particles").is_none());
    o.get_mut(&12).unwrap().1["m_LocalRotation"] =
        json!({ "x": 0.0, "y": 0.0, "z": -0.38, "w": 0.92 });
    assert_eq!(ui_doc(&o)["nodes"][1]["held"], json!(SCALE_TURN_NEED));
    let mut above = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    above.get_mut(&11).unwrap().1["m_LocalRotation"] = turned;
    above.get_mut(&12).unwrap().1["m_LocalScale"] = json!({ "x": 0.0, "y": 1.0, "z": 1.0 });
    assert!(ui_doc(&above)["nodes"][1]["held"].is_null());
    let node = |rot: [f64; 4], scale: [f64; 3]| json!({ "rot": rot, "scale": scale });
    let flat = node([0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0]);
    let spun = node([0.0, 0.0, 0.38, 0.92], [1.0, 1.0, 1.0]);
    let squashed = node([0.0, 0.0, 0.0, 1.0], [1.0, 0.0, 1.0]);
    let flat_z = node([0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 0.0]);
    let chain = [0, 1];
    assert!(ui_scale_turn_held(
        &[spun.clone(), squashed.clone()],
        &[],
        &chain
    ));
    assert!(ui_scale_turn_held(
        &[
            node([0.0, 0.0, -0.38, 0.92], [1.0, 1.0, 1.0]),
            squashed.clone()
        ],
        &[],
        &chain
    ));
    assert!(ui_scale_turn_held(
        &[spun.clone(), node([0.0, 0.0, 0.0, 1.0], [-1.0, 1.0, 1.0])],
        &[],
        &chain
    ));
    assert!(!ui_scale_turn_held(
        &[squashed.clone(), spun.clone()],
        &[],
        &chain
    ));
    assert!(!ui_scale_turn_held(&[spun.clone(), flat_z], &[], &chain));
    assert!(!ui_scale_turn_held(
        &[spun.clone(), flat.clone()],
        &[],
        &chain
    ));
    let keyed = |prop: &str, values: &[f64]| json!([{ "tracks": [{ "node": 1, "prop": prop, "keys": values.iter().enumerate().map(|(i, v)| json!([i as f64, v, 0.0, 0.0])).collect::<Vec<_>>() }] }]);
    let nodes = [spun, flat.clone()];
    assert!(ui_scale_turn_held(
        &nodes,
        keyed("localScale.x", &[1.0, 0.0]).as_array().unwrap(),
        &chain
    ));
    assert!(ui_scale_turn_held(
        &nodes,
        keyed("localScale.y", &[1.0, -2.0]).as_array().unwrap(),
        &chain
    ));
    assert!(!ui_scale_turn_held(
        &nodes,
        keyed("localScale.x", &[1.0, 0.5]).as_array().unwrap(),
        &chain
    ));
    assert!(!ui_scale_turn_held(
        &nodes,
        keyed("localScale.z", &[1.0, 0.0]).as_array().unwrap(),
        &chain
    ));
    let rot_keyed =
        json!([{ "tracks": [{ "node": 0, "prop": "rot.z", "keys": [[0.0, 0.0, 0.0, 0.0]] }] }]);
    assert!(ui_scale_turn_held(
        &[flat, squashed],
        rot_keyed.as_array().unwrap(),
        &chain
    ));
}

#[test]
fn a_turn_is_held_under_a_curve_that_overshoots_past_zero_or_an_uneven_scale_between_two_turns() {
    let node = |rot: [f64; 4], scale: [f64; 3]| json!({ "rot": rot, "scale": scale });
    let flat = node([0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0]);
    let spun = node([0.0, 0.0, 0.38, 0.92], [1.0, 1.0, 1.0]);
    let uneven = node([0.0, 0.0, 0.0, 1.0], [0.5, 1.0, 1.0]);
    let spun_uneven = node([0.0, 0.0, 0.38, 0.92], [0.5, 1.0, 1.0]);
    let x_keys =
        |keys: Value| json!([{ "tracks": [{ "node": 1, "prop": "localScale.x", "keys": keys }] }]);
    let nodes = [spun.clone(), flat.clone()];
    let held = |keys: Value| ui_scale_turn_held(&nodes, x_keys(keys).as_array().unwrap(), &[0, 1]);
    assert!(held(json!([
        [0.0, 1.0, 0.0, -30.0],
        [1.0, 1.0, -30.0, 0.0]
    ])));
    assert!(!held(json!([[0.0, 1.0, 0.0, -0.3], [1.0, 1.0, -0.3, 0.0]])));
    assert!(!held(json!([[0.0, 1.0, 0.0, null], [1.0, 0.5, null, 0.0]])));
    assert!(!held(json!([
        [0.0, 1.0, 0.0, "-inf"],
        [1.0, 0.5, 0.0, 0.0]
    ])));
    assert!(held(json!([
        [0.0, 1.0, 0.0, -9.0, 2, 0.0, 0.5],
        [1.0, 1.0, 0.0, 0.0, 0, 0.0, 0.0]
    ])));
    assert!(!held(json!([
        [0.0, 1.0, 0.0, -9.0, 2, 0.0, 0.05],
        [1.0, 1.0, 0.0, 0.0, 0, 0.0, 0.0]
    ])));
    assert!(held(json!([
        [0.0, 1.0, 0.0, -9.0, 0, 0.0, 0.05],
        [1.0, 1.0, 0.0, 0.0, 0, 0.0, 0.0]
    ])));
    let spun_flat_x = node([0.0, 0.0, 0.38, 0.92], [0.0, 1.0, 1.0]);
    assert!(!ui_scale_turn_held(
        &[spun_flat_x, flat.clone()],
        &[],
        &[0, 1]
    ));
    let three = [0, 1, 2];
    assert!(!ui_scale_turn_held(
        &[spun.clone(), uneven.clone()],
        &[],
        &[0, 1]
    ));
    assert!(ui_scale_turn_held(
        &[spun.clone(), uneven.clone(), spun.clone()],
        &[],
        &three
    ));
    assert!(!ui_scale_turn_held(
        &[spun.clone(), flat.clone(), spun.clone()],
        &[],
        &three
    ));
    assert!(ui_scale_turn_held(
        &[spun.clone(), flat.clone(), spun_uneven.clone()],
        &[],
        &three
    ));
    assert!(!ui_scale_turn_held(
        &[spun.clone(), spun.clone(), uneven],
        &[],
        &three
    ));
    assert!(!ui_scale_turn_held(
        &[spun_uneven, spun.clone(), flat.clone()],
        &[],
        &three
    ));
    let y_keyed = json!([{ "tracks": [{ "node": 1, "prop": "localScale.y", "keys": [[0.0, 1.0, 0.0, 0.0]] }] }]);
    assert!(ui_scale_turn_held(
        &[spun.clone(), flat.clone(), spun],
        y_keyed.as_array().unwrap(),
        &three
    ));
}

#[test]
fn a_tilt_however_small_below_a_scale_that_can_be_zero_on_any_axis_is_held() {
    let node = |rot: [f64; 4], scale: [f64; 3]| json!({ "rot": rot, "scale": scale });
    let rest = [0.0, 0.0, 0.0, 1.0];
    let tiny_x = [4.37e-8, 0.0, 0.0, 1.0];
    let tiny_y = [0.0, -4.37e-8, 0.0, 1.0];
    let tiny_z = [0.0, 0.0, 4.37e-8, 1.0];
    let one = [1.0, 1.0, 1.0];
    let flat_z = [1.0, 1.0, 0.0];
    let held = |nodes: &[Value], clips: &Value| {
        ui_scale_turn_held(
            nodes,
            clips.as_array().unwrap(),
            &(0..nodes.len()).collect::<Vec<_>>(),
        )
    };
    let none = json!([]);
    assert!(held(&[node(tiny_x, one), node(rest, flat_z)], &none));
    assert!(held(&[node(tiny_y, one), node(rest, flat_z)], &none));
    assert!(held(
        &[node(tiny_x, one), node(rest, [0.0, 1.0, 1.0])],
        &none
    ));
    assert!(held(
        &[node(tiny_x, one), node(rest, one), node(rest, flat_z)],
        &none
    ));
    assert!(held(
        &[node(rest, one), node(tiny_x, one), node(rest, flat_z)],
        &none
    ));
    assert!(!held(&[node(tiny_x, one), node(rest, one)], &none));
    assert!(!held(&[node(rest, one), node(rest, flat_z)], &none));
    assert!(!held(&[node(tiny_z, one), node(rest, flat_z)], &none));
    assert!(!held(&[node(tiny_x, flat_z), node(rest, one)], &none));
    assert!(!held(&[node(rest, flat_z), node(tiny_x, one)], &none));
    assert!(!held(
        &[node(tiny_x, one), node(rest, [1.0, 1.0, -1.0])],
        &none
    ));
    let z_through_zero = json!([{ "tracks": [{ "node": 1, "prop": "localScale.z", "keys": [[0.0, 1.0, 0.0, 0.0], [1.0, 0.0, 0.0, 0.0]] }] }]);
    assert!(held(&[node(tiny_x, one), node(rest, one)], &z_through_zero));
    assert!(!held(&[node(rest, one), node(rest, one)], &z_through_zero));
    let keyed = |prop: &str| json!([{ "tracks": [{ "node": 0, "prop": prop, "keys": [[0.0, 1e-9, 0.0, 0.0]] }] }]);
    assert!(held(
        &[node(rest, one), node(rest, flat_z)],
        &keyed("rot.x")
    ));
    assert!(held(
        &[node(rest, one), node(rest, flat_z)],
        &keyed("rot.y")
    ));
    assert!(!held(
        &[node(rest, one), node(rest, flat_z)],
        &keyed("rot.z")
    ));
    assert!(!held(&[node(rest, one), node(rest, one)], &keyed("rot.x")));
}

#[test]
fn a_product_of_scales_that_can_near_zero_or_leave_single_precision_is_out_of_range() {
    let node = |scale: [f64; 3]| json!({ "rot": [0.0, 0.0, 0.0, 1.0], "scale": scale });
    let spun = json!({ "rot": [0.0, 0.0, FRAC_1_SQRT_2, FRAC_1_SQRT_2], "scale": [1.0, 1.0, 1.0] });
    let out = |nodes: &[Value], s3: [f64; 3]| {
        ui_scale_out_of_range(nodes, &[], &(0..nodes.len()).collect::<Vec<_>>(), s3)
    };
    let one = node([1.0, 1.0, 1.0]);
    assert!(!out(&[one.clone(), one.clone()], [10.0; 3]));
    assert!(out(
        &[node([1e30, 1.0, 1.0]), node([1e10, 1.0, 1.0])],
        [1.0; 3]
    ));
    assert!(out(
        &[spun, node([1e-30, 1.0, 1.0]), node([1e-20, 1.0, 1.0])],
        [1.0; 3]
    ));
    assert!(!out(std::slice::from_ref(&one), [1.0, 0.0, 1.0]));
    assert!(!out(&[node([0.0, 1.0, 1.0]), one.clone()], [1.0; 3]));
    assert!(out(std::slice::from_ref(&one), [1e-13, 1.0, 1.0]));
    assert!(!out(std::slice::from_ref(&one), [1e-7, 1.0, 1.0]));
    assert!(out(std::slice::from_ref(&one), [-1e-13, 1.0, 1.0]));
    assert!(out(std::slice::from_ref(&one), [1.0, f64::NAN, 1.0]));
    assert!(out(&[node([1e13, 1.0, 1.0])], [1.0; 3]));
    assert!(!out(&vec![node([100.0, 1.0, 1.0]); 5], [1.0; 3]));
    assert!(out(&vec![node([100.0, 1.0, 1.0]); 6], [1.0; 3]));
    assert!(!out(&vec![node([1.0, 1.0, 0.01]); 4], [1.0; 3]));
    assert!(out(&vec![node([1.0, 1.0, 0.01]); 5], [1.0; 3]));
    let keyed = |keys: Value| {
        let clips = json!([{ "tracks": [{ "node": 0, "prop": "localScale.y", "keys": keys }] }]);
        ui_scale_out_of_range(
            std::slice::from_ref(&one),
            clips.as_array().unwrap(),
            &[0],
            [1.0; 3],
        )
    };
    assert!(keyed(json!([[0.0, 0.0, 0.0, 0.0], [1.0, 1.0, 0.0, 0.0]])));
    assert!(keyed(json!([
        [0.0, 1.0, 0.0, -30.0],
        [1.0, 1.0, -30.0, 0.0]
    ])));
    assert!(!keyed(json!([
        [0.0, 1.0, 0.0, -0.3],
        [1.0, 1.0, -0.3, 0.0]
    ])));
}

#[test]
fn a_uiparticle_whose_scale3d_or_chain_leaves_the_range_is_held_by_name_on_its_node() {
    let tiny = with_uiparticle(system(3, json!({})), system(4, json!({})), 1e-13);
    let doc = ui_doc(&tiny);
    assert_eq!(doc["nodes"][1]["held"], json!(SCALE_RANGE_NEED));
    assert!(doc["nodes"][1].get("particles").is_none());
    let mut huge = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    huge.get_mut(&11).unwrap().1["m_LocalScale"] = json!({ "x": 1e30, "y": 1.0, "z": 1.0 });
    huge.get_mut(&12).unwrap().1["m_LocalScale"] = json!({ "x": 1e10, "y": 1.0, "z": 1.0 });
    assert_eq!(ui_doc(&huge)["nodes"][1]["held"], json!(SCALE_RANGE_NEED));
    let mut turned = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    turned.get_mut(&12).unwrap().1["m_LocalRotation"] =
        json!({ "x": 0.0, "y": 0.0, "z": FRAC_1_SQRT_2, "w": FRAC_1_SQRT_2 });
    turned.get_mut(&11).unwrap().1["m_LocalScale"] = json!({ "x": 1e-30, "y": 1.0, "z": 1.0 });
    assert_eq!(ui_doc(&turned)["nodes"][1]["held"], json!(SCALE_RANGE_NEED));
    let ten = with_uiparticle(system(3, json!({})), system(4, json!({})), 10.0);
    assert!(ui_doc(&ten)["nodes"][1]["held"].is_null());
}

#[test]
fn every_enabled_uiparticle_of_a_group_names_it_whether_its_node_draws_or_not() {
    let base = with_uiparticle(system(3, json!({})), system(4, json!({})), 1.0);
    let with = |mode: i64, group: i64, edit: &dyn Fn(&mut Objects)| {
        let mut o = base.clone();
        o.get_mut(&62).unwrap().1["_meshSharing"] = json!(mode);
        o.get_mut(&62).unwrap().1["_groupId"] = json!(group);
        edit(&mut o);
        ui_doc(&o)
    };
    let keep = |_: &mut Objects| {};
    for (mode, group) in [(1, 7), (2, -527_973_074), (3, 7), (4, 7)] {
        let doc = with(mode, group, &keep);
        assert_eq!(
            doc["nodes"][1]["meshShare"],
            json!([mode, group]),
            "{mode} {group}"
        );
        assert_eq!(ui_share_groups(&doc), vec![group]);
    }
    assert_eq!(
        with(3, 7, &keep)["nodes"][1]["held"],
        json!(MESH_SHARING_NEED)
    );
    let tilted = with(2, 7, &|o: &mut Objects| {
        o.get_mut(&12).unwrap().1["m_LocalRotation"] =
            json!({ "x": 0.38, "y": 0.0, "z": 0.0, "w": 0.92 });
    });
    assert_eq!(tilted["nodes"][1]["meshShare"], json!([2, 7]));
    for (mode, group) in [(0, 7), (1, 0), (0, 0)] {
        let doc = with(mode, group, &keep);
        assert!(doc["nodes"][1].get("meshShare").is_none(), "{mode} {group}");
        assert!(ui_share_groups(&doc).is_empty());
    }
    let off = with(1, 7, &|o: &mut Objects| {
        o.get_mut(&62).unwrap().1["m_Enabled"] = json!(0)
    });
    assert!(off["nodes"][1].get("meshShare").is_none());
    let stub = held_doc(&json!("kv"), "uiPrefabSubset", &[-3, 7]);
    assert_eq!(stub["meshGroups"], json!([-3, 7]));
    assert_eq!(stub["held"], "uiPrefabSubset");
    assert!(
        held_doc(&json!("kv"), "uiPrefabSubset", &[])
            .get("meshGroups")
            .is_none()
    );
}

#[test]
fn a_drawn_uiparticle_node_carries_its_scale3d_for_the_readers_scale_test() {
    let path = format!(
        "{}/tests/assets/ui_particle_node.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let all: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let cut = all["cuts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["prefab"] == "act3mainss_01")
        .unwrap();
    let o: Objects = cut["objects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| {
            (
                v["pid"].as_i64().unwrap(),
                (
                    i32::try_from(v["class"].as_i64().unwrap()).unwrap(),
                    v["v"].clone(),
                ),
            )
        })
        .collect();
    let root = o
        .values()
        .find(|(class, v)| *class == 224 && v["m_Father"]["m_PathID"] == 0)
        .and_then(|(_, v)| v["m_GameObject"]["m_PathID"].as_i64())
        .unwrap();
    let dir = std::env::temp_dir().join(format!("avg_ui_scale3d_{}", std::process::id()));
    let (doc, _) = build_ui(&o, &HashMap::new(), root, &dir, "kv[ui]");
    let _ = std::fs::remove_dir_all(&dir);
    let node = doc["nodes"]
        .as_array()
        .unwrap()
        .iter()
        .find(|n| n["name"] == "scene02_ui_particle_back")
        .unwrap();
    assert_eq!(node["particles"]["systems"], json!(["smoke_1"]));
    assert_eq!(node["particles"]["scale3D"], json!([10.0, 10.0, 10.0]));
    assert!(node.get("meshShare").is_none());
    assert!(node.get("held").is_none());
}

const FX_COMMON: &str = "Torappu/UI/UI-Fx-Common";
const DISSOLVE: &str = "Torappu/UI/Disturb/DisturbDissolve-CustomDirection";
const ALPHA_BLEND: &str = "Torappu/UI/AlphaBlend";

/// The staged pass states of the three Torappu programs; `UI/Default` is left out, as the shader bundles leave it out.
fn graphic_states() -> HashMap<String, [BlendFactor; 2]> {
    let mut states = HashMap::new();
    for s in [FX_COMMON, DISSOLVE] {
        states.insert(
            s.to_string(),
            [BlendFactor::Fixed(5), BlendFactor::Prop("_Dst".into())],
        );
    }
    states.insert(
        ALPHA_BLEND.to_string(),
        [BlendFactor::Fixed(5), BlendFactor::Prop("_DstBlend".into())],
    );
    states
}

/// A material on `shader` with every value its program reads, the canvas' neutral pass state and `_Dst` / `_DstBlend` = `dst`.
fn graphic_material(shader: &str, dst: f64) -> Value {
    let st = json!({ "m_Texture": pptr(0), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
    let mut floats = json!({ "_Dst": dst, "_DstBlend": dst, "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0, "_ZTest": 4.0 });
    let mut colors = json!({});
    let mut envs = json!({ "_MainTex": st.clone() });
    if let Some((_, fs, cs, ts)) = PROGRAM_READS.iter().find(|r| r.0 == shader) {
        for k in *fs {
            floats[*k] = json!(0.25);
        }
        for k in *cs {
            colors[*k] = json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 });
        }
        for k in *ts {
            envs[*k] = st.clone();
        }
    }
    json!({ "m_Name": "m", "_shaderName": shader, "m_SavedProperties": { "m_TexEnvs": envs, "m_Floats": floats, "m_Colors": colors } })
}

fn sampled(mips: i64, filter: i64, wrap: [i64; 2], format: i64) -> (i32, Value) {
    let px: Vec<u8> = vec![255; 4 * 4 * 4];
    (
        28,
        json!({
            "m_Name": "t", "m_Width": 4, "m_Height": 4, "_decodedRGBA": base64_encode(&px),
            "m_MipCount": mips, "m_TextureFormat": format,
            "m_TextureSettings": { "m_FilterMode": filter, "m_WrapU": wrap[0], "m_WrapV": wrap[1], "m_Aniso": 0 },
        }),
    )
}

/// `nested()` with a Simple Image on `a` drawing sprite 71 (texture 70, one mip, Bilinear, Clamp) on the default material, edited, then exported.
fn image_doc(tag: &str, edit: impl FnOnce(&mut Objects)) -> Value {
    let mut o = nested();
    o.insert(70, sampled(1, 1, [1, 1], 4));
    o.insert(71, (213, json!({
        "m_Rect": { "x": 0.0, "y": 0.0, "width": 4.0, "height": 4.0 },
        "m_Border": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 0.0 }, "m_PixelsToUnits": 100.0,
        "m_RD": { "texture": pptr(70), "alphaTexture": pptr(0), "settingsRaw": 0, "textureRect": { "x": 0.0, "y": 0.0, "width": 4.0, "height": 4.0 }, "textureRectOffset": { "x": 0.0, "y": 0.0 } },
    })));
    o.insert(72, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Sprite": pptr(71), "m_Type": 0, "m_Material": pptr(0), "m_Color": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 } })));
    edit(&mut o);
    let dir = std::env::temp_dir().join(format!("avg_ui_graphic_{tag}_{}", std::process::id()));
    let (doc, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    let _ = std::fs::remove_dir_all(&dir);
    doc
}

type Edit = Box<dyn FnOnce(&mut Objects)>;

fn edit(f: impl FnOnce(&mut Objects) + 'static) -> Edit {
    Box::new(f)
}

/// The name the graphic on `a` is held by, checked to be its node's too.
fn graphic_held(doc: &Value) -> Option<String> {
    let node = &doc["nodes"][1];
    assert_eq!(node["held"], node["graphic"]["held"]);
    node["graphic"]["held"].as_str().map(str::to_string)
}

#[test]
fn a_graphic_the_reader_cannot_lay_out_is_held_on_its_graphic_and_node_by_name() {
    assert_eq!(graphic_held(&image_doc("plain", |_| {})), None);
    for (field, v) in [
        ("m_Type", json!(2)),
        ("m_Type", json!(3)),
        ("m_PreserveAspect", json!(1)),
        ("m_UseSpriteMesh", json!(1)),
    ] {
        let doc = image_doc(&format!("layout_{field}_{v}"), |o| {
            o.get_mut(&72).unwrap().1[field] = v.clone();
        });
        assert_eq!(
            graphic_held(&doc).as_deref(),
            Some(IMAGE_TYPE_NEED),
            "{field} {v}"
        );
    }
    for (ty, want) in [(1, Some(IMAGE_TYPE_NEED)), (0, None)] {
        let doc = image_doc(&format!("trimmed_{ty}"), |o| {
            o.get_mut(&71).unwrap().1["m_RD"]["textureRect"]["width"] = json!(3.0);
            o.get_mut(&72).unwrap().1["m_Type"] = json!(ty);
        });
        assert_eq!(
            graphic_held(&doc).as_deref(),
            want,
            "a trimmed sprite, type {ty}"
        );
    }
}

#[test]
fn a_sprite_or_main_texture_the_reader_cannot_sample_as_the_client_holds_its_graphic() {
    let rd =
        |k: &'static str, v: Value| move |o: &mut Objects| o.get_mut(&71).unwrap().1["m_RD"][k] = v;
    let texture = |t: (i32, Value)| move |o: &mut Objects| drop(o.insert(70, t));
    let mips = Some("uiTextureMips");
    let raw = |tex: i64| {
        move |o: &mut Objects| {
            let img = json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Texture": pptr(tex), "m_UVRect": { "x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0 }, "m_Material": pptr(0) });
            o.insert(72, (114, img));
        }
    };
    let on_material = |shader: &'static str, main: i64, sprite: bool, format: i64| {
        move |o: &mut Objects| {
            o.insert(70, sampled(1, 1, [1, 1], format));
            o.insert(75, sampled(2, 1, [1, 1], 4));
            let mut m = graphic_material(shader, 1.0);
            m["m_SavedProperties"]["m_TexEnvs"]["_MainTex"]["m_Texture"] = pptr(main);
            o.insert(74, (21, m));
            let img = &mut o.get_mut(&72).unwrap().1;
            img["m_Material"] = pptr(74);
            if !sprite {
                img["m_Sprite"] = pptr(0);
            }
        }
    };
    let cases: Vec<(&str, Edit, Option<&str>)> = vec![
        (
            "unresolved_sprite",
            edit(|o| drop(o.remove(&71))),
            Some(IMAGE_TEXTURE_NEED),
        ),
        (
            "unresolved_texture",
            edit(|o| drop(o.remove(&70))),
            Some(IMAGE_TEXTURE_NEED),
        ),
        (
            "turned",
            edit(rd("settingsRaw", json!(1 | 2 | (1 << 2)))),
            Some(IMAGE_TEXTURE_NEED),
        ),
        (
            "tight",
            edit(rd("settingsRaw", json!(1))),
            Some(IMAGE_TEXTURE_NEED),
        ),
        (
            "packed_full_rect",
            edit(rd("settingsRaw", json!(1 | 2))),
            None,
        ),
        (
            "alpha_texture",
            edit(rd("alphaTexture", pptr(70))),
            Some(IMAGE_TEXTURE_NEED),
        ),
        ("mips", edit(texture(sampled(2, 1, [1, 1], 4))), mips),
        (
            "point",
            edit(texture(sampled(1, 0, [1, 1], 4))),
            Some(TEXTURE_FILTER_NEED),
        ),
        ("trilinear", edit(texture(sampled(1, 2, [1, 1], 4))), None),
        (
            "split_wrap",
            edit(texture(sampled(1, 1, [0, 1], 4))),
            Some(TEXTURE_WRAP_NEED),
        ),
        (
            "mirror",
            edit(texture(sampled(1, 1, [2, 2], 4))),
            Some(TEXTURE_WRAP_NEED),
        ),
        ("repeat", edit(texture(sampled(1, 1, [0, 0], 4))), None),
        (
            "alpha8_default",
            edit(texture(sampled(1, 1, [1, 1], 1))),
            None,
        ),
        (
            "alpha8_fx",
            edit(on_material(FX_COMMON, 0, true, 1)),
            Some(TEXTURE_FORMAT_NEED),
        ),
        (
            "material_main_without_sprite",
            edit(on_material(FX_COMMON, 75, false, 4)),
            mips,
        ),
        (
            "material_main_beside_a_sprite",
            edit(on_material("UI/Default", 75, true, 4)),
            None,
        ),
        (
            "raw_texture_unresolved",
            edit(raw(99)),
            Some(IMAGE_TEXTURE_NEED),
        ),
        (
            "raw_texture_undecodable",
            edit(|o| {
                o.insert(77, sampled(1, 1, [1, 1], 4));
                o.get_mut(&77).unwrap().1["m_Width"] = json!(5);
                let img = json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Texture": pptr(77), "m_UVRect": { "x": 0.0, "y": 0.0, "width": 1.0, "height": 1.0 }, "m_Material": pptr(0) });
                o.insert(72, (114, img));
            }),
            Some(IMAGE_TEXTURE_NEED),
        ),
        (
            "material_main_unresolved",
            edit(on_material(FX_COMMON, 76, false, 4)),
            Some(IMAGE_TEXTURE_NEED),
        ),
        ("raw_texture", edit(raw(70)), None),
    ];
    for (tag, edit, want) in cases {
        assert_eq!(
            graphic_held(&image_doc(tag, edit)).as_deref(),
            want,
            "{tag}"
        );
    }
}

#[test]
fn a_graphic_material_is_drawn_only_on_a_ported_program_and_blend_with_every_value_it_reads() {
    let states = graphic_states();
    let one = |m: Value| {
        let mut o = Objects::new();
        o.insert(1, (21, m));
        o
    };
    let need = |shader: &str, edit: &dyn Fn(&mut Value)| {
        let mut m = graphic_material(shader, 10.0);
        edit(&mut m);
        graphic_material_need_in(&states, &one(m), 1)
    };
    for shader in [FX_COMMON, DISSOLVE, ALPHA_BLEND] {
        for dst in [1.0, 10.0] {
            let m = graphic_material(shader, dst);
            let got = graphic_material_need_in(&states, &one(m), 1);
            assert_eq!(got, None, "{shader} {dst}");
        }
    }
    assert_eq!(
        need("UI/Default", &|_| {}),
        None,
        "UI/Default on its own pass"
    );
    assert_eq!(
        graphic_material_need(&Objects::new(), 1),
        Some(MATERIAL_NEED)
    );
    assert_eq!(need("Torappu/UI/Other", &|_| {}), Some(MATERIAL_NEED));
    for dst in [json!(5.0), json!(1.5), Value::Null] {
        let refused = need(FX_COMMON, &|m| {
            m["m_SavedProperties"]["m_Floats"]["_Dst"] = dst.clone();
        });
        assert_eq!(refused, Some(MATERIAL_NEED), "_Dst {dst}");
    }
    let state = Some(MATERIAL_STATE_NEED);
    for (shader, k, v, want) in [
        (
            FX_COMMON,
            "m_ValidKeywords",
            json!(["UNITY_UI_ALPHACLIP"]),
            None,
        ),
        (
            DISSOLVE,
            "m_ShaderKeywords",
            json!("UNITY_UI_ALPHACLIP"),
            None,
        ),
        (
            "UI/Default",
            "m_ValidKeywords",
            json!(["UNITY_UI_ALPHACLIP"]),
            state,
        ),
        (FX_COMMON, "m_ValidKeywords", json!(["_GLOW"]), state),
        (
            FX_COMMON,
            "m_ShaderKeywords",
            json!("UNITY_UI_CLIP_RECT"),
            state,
        ),
    ] {
        assert_eq!(
            need(shader, &|m| m[k] = v.clone()),
            want,
            "{shader} {k} {v}"
        );
    }
    let float = |k: &'static str, v: f64| {
        move |m: &mut Value| m["m_SavedProperties"]["m_Floats"][k] = json!(v)
    };
    assert_eq!(need(FX_COMMON, &float("_ZTest", 2.0)), state);
    assert_eq!(need(DISSOLVE, &float("_ZTest", 2.0)), None, "the GUI test");
    assert_eq!(
        need(FX_COMMON, &float("_StencilComp", 3.0)),
        None,
        "the stencil is the route's"
    );
    let value = Some(MATERIAL_VALUE_NEED);
    for (shader, floats, colors, textures) in PROGRAM_READS {
        let shader: &str = shader;
        if need(shader, &|_| {}).is_some() {
            continue;
        }
        for k in floats.iter() {
            let gone = need(shader, &|m| {
                m["m_SavedProperties"]["m_Floats"]
                    .as_object_mut()
                    .unwrap()
                    .remove(*k);
            });
            assert_eq!(gone, value, "{shader} {k} left out");
            let nan = need(shader, &|m| {
                m["m_SavedProperties"]["m_Floats"][*k] = json!("nan")
            });
            assert_eq!(nan, value, "{shader} {k}");
        }
        for k in colors.iter() {
            let gone = need(shader, &|m| {
                m["m_SavedProperties"]["m_Colors"][*k]
                    .as_object_mut()
                    .unwrap()
                    .remove("g");
            });
            assert_eq!(gone, value, "{shader} {k}.g left out");
        }
        for k in textures.iter() {
            let bad = need(shader, &|m| {
                m["m_SavedProperties"]["m_TexEnvs"][*k]["m_Offset"]["y"] = json!("inf");
            });
            assert_eq!(bad, value, "{shader} {k} offset");
            let gone = need(shader, &|m| {
                m["m_SavedProperties"]["m_TexEnvs"]
                    .as_object_mut()
                    .unwrap()
                    .remove(*k);
            });
            assert_eq!(gone, value, "{shader} {k} left out");
        }
    }
    let bound = |shader: &str, slot: &str, t: (i32, Value)| {
        let mut m = graphic_material(shader, 10.0);
        m["m_SavedProperties"]["m_TexEnvs"][slot]["m_Texture"] = pptr(2);
        let mut o = one(m);
        o.insert(2, t);
        graphic_material_need_in(&states, &o, 1)
    };
    assert_eq!(
        bound(FX_COMMON, "_BaseTex", sampled(2, 1, [1, 1], 4)),
        Some("uiTextureMips")
    );
    assert_eq!(
        bound(FX_COMMON, "_BaseTex", sampled(1, 1, [1, 1], 1)),
        Some(TEXTURE_FORMAT_NEED)
    );
    assert_eq!(
        bound(DISSOLVE, "_DissolveTex", sampled(1, 1, [1, 0], 4)),
        Some(TEXTURE_WRAP_NEED)
    );
    assert_eq!(bound(FX_COMMON, "_BaseTex", sampled(1, 1, [1, 1], 4)), None);
    assert_eq!(
        bound("UI/Default", "_MainTex", sampled(2, 1, [1, 1], 4)),
        None,
        "the graphic draws its own main texture"
    );
}

#[test]
fn ui_default_blends_one_and_one_minus_src_alpha_from_its_own_pass_where_the_staged_states_lack_it()
{
    assert_eq!(DEFAULT_UI_BLEND, [1, 10]);
    let empty = HashMap::new();
    assert_eq!(
        graphic_blend(&empty, "UI/Default", &json!({})),
        Some([1, 10])
    );
    assert_eq!(graphic_blend(&empty, FX_COMMON, &json!({})), None);
    let mut states = HashMap::new();
    states.insert(
        "UI/Default".to_string(),
        [BlendFactor::Fixed(5), BlendFactor::Fixed(10)],
    );
    assert_eq!(
        graphic_blend(&states, "UI/Default", &json!({})),
        Some([5, 10]),
        "a staged state wins"
    );
}

#[test]
fn the_animated_kv_route_holds_a_graphic_whose_material_sets_a_stencil_or_colour_mask_and_build_ui_does_not()
 {
    let floats = |comp: f64| json!({ "_ColorMask": 15.0, "_StencilComp": comp, "_StencilOp": 0.0 });
    let mut doc = json!({ "nodes": [
        { "name": "plain", "graphic": { "material": { "floats": floats(8.0) } } },
        { "name": "stencil", "graphic": { "material": { "floats": floats(3.0) } } },
        { "name": "mask", "graphic": { "material": { "floats": { "_StencilComp": 8.0, "_StencilOp": 0.0 } } } },
        { "name": "default", "graphic": { "material": null } },
        { "name": "named", "held": "uiTrack", "graphic": { "material": { "floats": floats(6.0) } } },
        { "name": "bare" },
    ] });
    assert_eq!(hold_stenciled_graphics(&mut doc), 3);
    let held = |k: usize| {
        (
            doc["nodes"][k]["held"].clone(),
            doc["nodes"][k]["graphic"]["held"].clone(),
        )
    };
    let state = json!(MATERIAL_STATE_NEED);
    assert_eq!(held(0), (Value::Null, Value::Null));
    assert_eq!(held(1), (state.clone(), state.clone()));
    assert_eq!(
        held(2),
        (state.clone(), state.clone()),
        "a colour mask left out"
    );
    assert_eq!(held(3), (Value::Null, Value::Null));
    assert_eq!(
        held(4),
        (json!("uiTrack"), state.clone()),
        "the node keeps its name"
    );
    assert!(doc["nodes"][5].get("held").is_none());
    let mut o = nested();
    let mut m = graphic_material("UI/Default", 10.0);
    m["m_SavedProperties"]["m_Floats"]["_StencilComp"] = json!(3.0);
    o.insert(74, (21, m));
    o.insert(72, (114, json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Sprite": pptr(0), "m_Type": 0, "m_Material": pptr(74) })));
    let dir = std::env::temp_dir().join(format!("avg_ui_stencil_{}", std::process::id()));
    let (built, _) = build_ui(&o, &HashMap::new(), 1, &dir, "kv[ui]");
    assert!(
        built["nodes"][1].get("held").is_none(),
        "build_ui serves the sticker route too"
    );
    let out = std::env::temp_dir().join(format!("avg_ui_stencil_out_{}", std::process::id()));
    assert_eq!(export_ui(&o, &HashMap::new(), &out, "kv_stencil").files, 1);
    let file = out.join("spine/avg/animatedkv/kv_stencil/kv_stencil[ui].json");
    let written: Value = serde_json::from_slice(&std::fs::read(file).unwrap()).unwrap();
    assert_eq!(written["nodes"][1]["graphic"]["held"], state);
    assert_eq!(written["nodes"][1]["held"], state);
    let _ = std::fs::remove_dir_all(&dir);
    let _ = std::fs::remove_dir_all(&out);
}
