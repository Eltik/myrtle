use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    UI_SPRITE_PROGRAM, adapt_systems, hdr_start_colour, story_colour_draws, story_renderer,
    story_rotation3, sub_catch_up, ui_bake_holds, ui_flat, ui_head_holds, ui_lane, ui_lane_counted,
    ui_level, ui_sheet_sampled, ui_stretch_unit, ui_vertex_streams,
};

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

fn held(s: &Value, what: &str) -> bool {
    needs(s).iter().any(|n| n == what)
}

#[test]
fn a_freeform_stretched_renderer_is_held_and_a_plain_one_is_not() {
    let run = |mode: &str, renderer: Value| {
        let mut s = json!({ "renderMode": mode });
        story_renderer(&mut s, &json!({}), &renderer, 0, false);
        held(&s, "stretchFreeform")
    };
    assert!(run("stretch", json!({ "m_FreeformStretching": true })));
    assert!(!run("stretch", json!({ "m_FreeformStretching": false })));
    assert!(!run("stretch", json!({})));
    assert!(!run("billboard", json!({ "m_FreeformStretching": true })));
}

#[test]
fn each_by_speed_module_holds_its_system_by_its_own_name() {
    let names = [
        ("SizeBySpeedModule", "sizeBySpeed"),
        ("RotationBySpeedModule", "rotationBySpeed"),
        ("ColorBySpeedModule", "colorBySpeed"),
    ];
    for (module, what) in names {
        for on in [true, false] {
            let mut s = json!({ "renderMode": "billboard" });
            let mut ps = json!({});
            ps[module] = json!({ "enabled": on });
            story_renderer(&mut s, &ps, &json!({}), 0, false);
            for (_, other) in names {
                assert_eq!(
                    held(&s, other),
                    on && other == what,
                    "{module} {on} {other}"
                );
            }
        }
    }
}

#[test]
fn a_childs_child_is_held_whatever_its_parents_owe() {
    let mut meta = json!({ "systems": [
        { "subLinks": [{ "childId": 0 }] },
        { "subId": 0, "subLinks": [{ "childId": 1 }] },
        { "subId": 1 },
        { "subLinks": [{ "childId": 2 }] },
        { "subId": 2 },
        {},
    ] });
    sub_catch_up(&mut meta);
    let got: Vec<bool> = (0..6)
        .map(|i| held(&meta["systems"][i], "subEmitterNested"))
        .collect();
    assert_eq!(got, [false, false, true, false, false, false]);
    assert!(!held(&meta["systems"][2], "subEmitterCatchUp"));
}

#[test]
fn a_ui_stretched_system_takes_its_unit_from_its_own_size_in_the_world() {
    let scales = json!({ "lengthScale": 2.0, "velocityScale": 0.5, "cameraVelocityScale": 0.0 });
    let sized = |px: f64| json!({ "renderMode": "stretch", "stretch": scales, "startSize": { "mode": "const", "v": px } });
    let mut known = sized(30.0);
    ui_stretch_unit(&mut known, Some(0.125));
    assert_eq!(known["stretchUnit"], json!(240.0));
    let mut ranged = json!({ "renderMode": "stretch", "stretch": scales, "startSize": { "mode": "range", "min": 5.0, "max": 40.0 } });
    ui_stretch_unit(&mut ranged, Some(0.5));
    assert_eq!(ranged["stretchUnit"], json!(80.0));
    for world in [None, Some(0.0), Some(1e-13)] {
        let mut lost = sized(30.0);
        ui_stretch_unit(&mut lost, world);
        assert!(lost.get("stretchUnit").is_none() && held(&lost, "uiStretchUnit"));
    }
    let mut flat = sized(0.0);
    ui_stretch_unit(&mut flat, Some(0.125));
    assert!(held(&flat, "uiStretchUnit"));
    let mut meta = json!({ "systems": [known, sized(30.0), { "renderMode": "billboard", "stretchUnit": 7.0 }] });
    adapt_systems(&mut meta);
    assert_eq!(meta["systems"][0]["stretch"]["unit"], json!(240.0));
    assert_eq!(meta["systems"][1]["stretch"]["unit"], json!(100.0));
    for i in 0..3 {
        assert!(meta["systems"][i].get("stretchUnit").is_none());
    }
    assert!(meta["systems"][2]["stretch"].get("unit").is_none());
    assert!(held(&meta["systems"][0], "stretchEst") && !held(&meta["systems"][2], "stretchEst"));
}

#[test]
fn a_ui_stretched_system_is_held_only_off_the_run_stretched_law_and_a_velocity_aligned_one_always()
{
    let run = |mut s: Value| {
        ui_bake_holds(&mut s, &json!({}), true, false, false, false, true);
        (held(&s, "uiStretchBake"), held(&s, "uiVelocityBake"))
    };
    assert_eq!(run(json!({ "renderMode": "stretch" })), (true, false));
    let scales = |camera: Value| json!({ "renderMode": "stretch", "stretch": { "lengthScale": 1.0, "velocityScale": 0.05, "cameraVelocityScale": camera } });
    assert_eq!(run(scales(json!(0.0))), (false, false));
    assert_eq!(run(scales(json!(-0.0))), (false, false));
    for camera in [json!(0.5), json!(-1e-9), json!("0"), json!(null)] {
        assert_eq!(run(scales(camera.clone())), (true, false), "{camera}");
    }
    let mut pivoted = scales(json!(0.0));
    ui_bake_holds(&mut pivoted, &json!({}), true, false, false, true, true);
    assert!(held(&pivoted, "uiStretchBake"));
    let mut sheeted = scales(json!(0.0));
    let sheet = json!({ "UVModule": { "enabled": true, "tilesX": 2, "tilesY": 2 } });
    ui_bake_holds(&mut sheeted, &sheet, true, false, false, false, true);
    assert!(held(&sheeted, "uiStretchBake"));
    let mut off = scales(json!(0.0));
    let unsheeted = json!({ "UVModule": { "enabled": false, "tilesX": 2, "tilesY": 2 } });
    ui_bake_holds(&mut off, &unsheeted, true, false, false, false, true);
    assert!(!held(&off, "uiStretchBake"));
    assert_eq!(
        run(json!({ "renderMode": "billboard", "alignVelocity": true })),
        (false, true)
    );
    assert_eq!(
        run(json!({ "renderMode": "billboard", "alignVelocity": false })),
        (false, false)
    );
    assert_eq!(run(json!({ "renderMode": "mesh" })), (false, false));
    let mut plain = json!({ "renderMode": "billboard", "blend": "additive" });
    ui_bake_holds(&mut plain, &still(), true, false, false, false, true);
    assert!(plain.get("storyNeeds").is_none());
}

fn still() -> Value {
    json!({
        "moveWithTransform": 0,
        "InitialModule": {
            "startSpeed": { "minMaxState": 0, "scalar": 0.0, "minScalar": 5.0 },
            "maxNumParticles": 6
        },
        "ShapeModule": { "enabled": false, "type": 4 },
        "VelocityModule": {
            "enabled": true,
            "x": { "minMaxState": 0, "scalar": 2.0, "minScalar": 0.0 },
            "y": { "minMaxState": 3, "scalar": -1.0, "minScalar": 1.0 },
            "z": { "minMaxState": 1, "scalar": 0.0, "minScalar": 0.0 },
            "orbitalZ": { "minMaxState": 0, "scalar": 3.0, "minScalar": 0.0 }
        },
        "NoiseModule": { "enabled": false },
        "RotationModule": { "enabled": false, "separateAxes": true }
    })
}

fn with(mut v: Value, path: &str, to: Value) -> Value {
    *v.pointer_mut(path).unwrap() = to;
    v
}

fn sorted(sys: Value, ps: &Value, planar: bool) -> (Value, bool, bool) {
    sorted_in(sys, ps, planar, false)
}

const DEPTH_HOLDS: [&str; 7] = [
    "uiDepthPivot",
    "uiDepthStep",
    "uiDepthShape",
    "uiDepthModule",
    "uiDepthTurn",
    "uiDepthTilt",
    "uiDepthChain",
];

fn depth_holds(s: &Value) -> Vec<&'static str> {
    DEPTH_HOLDS.into_iter().filter(|n| held(s, n)).collect()
}

fn sorted_in(sys: Value, ps: &Value, planar: bool, squashed: bool) -> (Value, bool, bool) {
    let mut s = sys;
    ui_bake_holds(&mut s, ps, planar, squashed, false, false, true);
    let (lifted, deep) = (held(&s, "uiSort"), !depth_holds(&s).is_empty());
    assert_eq!(lifted, !s["uiSort"].is_null());
    assert!(depth_holds(&s).len() <= 1);
    assert!(!(lifted && deep) && !held(&s, "uiSortBake") && !held(&s, "uiSortDepth"));
    (s, lifted, deep)
}

#[test]
fn a_local_ui_system_whose_chain_scales_depth_to_nothing_is_drawn_in_the_bakes_order_and_the_rest_are_held_by_what_splits_the_keys()
 {
    let sys = || json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30 });
    let deep = with(
        with(still(), "/ShapeModule/enabled", json!(true)),
        "/InitialModule/startSpeed/scalar",
        json!(1.0),
    );
    assert!(!ui_flat(&deep) && !ui_level(&deep));
    let (s, lifted, _) = sorted_in(sys(), &deep, true, true);
    assert!(lifted && s["uiSort"] == json!(0) && held(&s, "arrayOrder"));
    assert_eq!(
        depth_holds(&sorted_in(sys(), &deep, true, false).0),
        ["uiDepthStep"]
    );
    for space in [1, 2] {
        let ps = with(deep.clone(), "/moveWithTransform", json!(space));
        assert_eq!(
            depth_holds(&sorted_in(sys(), &ps, true, true).0),
            ["uiDepthStep"],
            "{space}"
        );
    }
    let mut three = deep.clone();
    three["InitialModule"]["rotation3D"] = json!(true);
    assert_eq!(
        depth_holds(&sorted_in(sys(), &three, true, true).0),
        ["uiDepthTilt"]
    );
    assert_eq!(
        depth_holds(&sorted_in(sys(), &three, false, true).0),
        ["uiDepthChain"]
    );
    let mut level = sys();
    level["alignScale"] = json!([1.0, 1.0, 0.0]);
    assert!(sorted_in(level, &three, true, true).1);
    assert_eq!(
        depth_holds(&sorted_in(sys(), &deep, false, true).0),
        ["uiDepthChain"]
    );
    for mode in ["mesh", "none"] {
        let other = json!({ "renderMode": mode, "blend": "normal", "maxParticles": 30 });
        assert_eq!(
            depth_holds(&sorted_in(other, &deep, true, true).0),
            ["uiDepthChain"],
            "{mode}"
        );
    }
    let mut aged = sys();
    aged["sortMode"] = json!(3);
    assert!(sorted_in(aged, &deep, true, false).1);
}

fn cone() -> Value {
    let mut ps = still();
    ps["ShapeModule"] = json!({
        "enabled": true, "type": 4, "angle": 25.0, "radius": { "value": 0.2 },
        "m_Position": { "x": -0.2, "y": 0.0, "z": 0.0 }, "m_Rotation": { "x": 0.0, "y": 0.0, "z": 30.0 },
        "randomPositionAmount": 0.0, "alignToDirection": false
    });
    ps
}

fn held_as(ps: &Value, still: bool, tilt: bool) -> (bool, Vec<&'static str>) {
    let mut s = json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30 });
    let mut ps = ps.clone();
    ps["InitialModule"]["rotation3D"] = json!(tilt);
    ui_bake_holds(&mut s, &ps, true, false, still, false, true);
    assert_eq!(s["arrayOrder"].is_null(), s["uiSort"].is_null());
    (
        held(&s, "uiSort") && s["uiSort"] == json!(0),
        depth_holds(&s),
    )
}

#[test]
fn a_ui_system_born_on_a_cone_base_without_speed_ties_every_key_while_no_clip_moves_its_depth() {
    let level = cone();
    assert!(ui_level(&level) && !ui_flat(&level) && ui_level(&still()));
    for space in [0, 1] {
        let ps = with(level.clone(), "/moveWithTransform", json!(space));
        assert_eq!(held_as(&ps, true, false), (true, vec![]), "{space}");
        assert_eq!(
            held_as(&ps, false, false),
            (false, vec!["uiDepthStep"]),
            "{space}"
        );
        assert_eq!(
            held_as(&ps, true, true),
            (false, vec!["uiDepthTurn"]),
            "{space}"
        );
    }
    assert_eq!(
        held_as(
            &with(level.clone(), "/moveWithTransform", json!(2)),
            true,
            false
        )
        .1,
        ["uiDepthStep"]
    );
    for (path, to) in [
        ("/ShapeModule/type", json!(8)),
        ("/ShapeModule/type", json!(10)),
        ("/ShapeModule/m_Rotation/x", json!(0.001)),
        ("/ShapeModule/m_Rotation/y", json!(-90.0)),
        ("/ShapeModule/m_Position/z", json!(0.1)),
        ("/ShapeModule/randomPositionAmount", json!(0.01)),
        ("/ShapeModule/alignToDirection", json!(true)),
        ("/InitialModule/startSpeed/scalar", json!(0.5)),
        ("/VelocityModule/z/scalar", json!(0.25)),
    ] {
        let ps = with(level.clone(), path, to);
        assert!(!ui_level(&ps), "{path}");
        let aligned = path.ends_with("alignToDirection");
        let circle = ps["ShapeModule"]["type"] == json!(10);
        assert_eq!(
            held_as(&ps, true, false),
            (
                false,
                vec![if aligned {
                    "uiDepthTilt"
                } else if circle {
                    "uiDepthShape"
                } else {
                    "uiDepthStep"
                }]
            ),
            "{path}"
        );
        assert_eq!(
            held_as(&ps, true, true),
            (false, vec!["uiDepthTilt"]),
            "{path}"
        );
    }
    let mut noisy = level.clone();
    noisy["NoiseModule"] = json!({ "enabled": true, "separateAxes": false, "strength": { "minMaxState": 0, "scalar": 0.3 } });
    assert!(!ui_level(&noisy));
    assert_eq!(held_as(&noisy, true, false).1, ["uiDepthModule"]);
    noisy["NoiseModule"]["separateAxes"] = json!(true);
    noisy["NoiseModule"]["strengthZ"] = json!({ "minMaxState": 0, "scalar": 0.0 });
    assert_eq!(held_as(&noisy, true, false).1, ["uiDepthStep"]);
    noisy["NoiseModule"]["strengthZ"] =
        json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": -0.1 });
    assert_eq!(held_as(&noisy, true, false).1, ["uiDepthModule"]);
    for module in ["InheritVelocityModule", "SubModule"] {
        let mut ps = level.clone();
        ps[module] = json!({ "enabled": true });
        assert_eq!(held_as(&ps, true, false).1, ["uiDepthModule"], "{module}");
    }
    let mut limited = level.clone();
    limited["ClampVelocityModule"] = json!({ "enabled": true });
    assert_eq!(held_as(&limited, true, false), (true, vec![]));
    limited["InitialModule"]["startSpeed"]["scalar"] = json!(1.0);
    assert_eq!(held_as(&limited, true, false).1, ["uiDepthModule"]);
    let mut radial = level;
    radial["VelocityModule"]["radial"] = json!({ "minMaxState": 0, "scalar": 0.2 });
    assert_eq!(held_as(&radial, true, false).1, ["uiDepthModule"]);
    radial["VelocityModule"]["radial"]["scalar"] = json!(0.0);
    assert_eq!(held_as(&radial, true, false), (true, vec![]));
}

#[test]
fn a_counted_world_law_system_moved_in_depth_by_its_modules_sorts_by_world_z() {
    let mut noisy = with(cone(), "/moveWithTransform", json!(1));
    noisy["NoiseModule"] = json!({ "enabled": true, "separateAxes": false, "strength": { "minMaxState": 0, "scalar": 0.3 } });
    let base = json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30, "simulationSpace": "world", "emitLaw": true, "emitterUnit": 100.0, "depth": { "law": { "wide": { "world": true } } } });
    let run = |sys: &Value| {
        let mut s = sys.clone();
        ui_bake_holds(&mut s, &noisy, true, false, true, false, true);
        (
            s["uiSort"].clone(),
            s["uiWorldDepth"].clone(),
            depth_holds(&s),
            held(&s, "uiWorldDepth"),
            s["arrayOrder"].is_null(),
        )
    };
    assert_eq!(run(&base), (json!(0), json!(true), vec![], true, false));
    for (path, v) in [
        ("/simulationSpace", json!("local")),
        ("/emitLaw", Value::Null),
        ("/emitterUnit", Value::Null),
        ("/depth/law/wide/world", json!(false)),
    ] {
        let off = with(base.clone(), path, v);
        assert_eq!(
            run(&off),
            (Value::Null, Value::Null, vec!["uiDepthModule"], false, true),
            "{path}"
        );
    }
    let mut capped = base.clone();
    let mut big = noisy.clone();
    big["InitialModule"]["maxNumParticles"] = json!(20_000);
    ui_bake_holds(&mut capped, &big, true, false, true, false, true);
    assert!(
        held(&capped, "uiVertexLimit")
            && held(&capped, "uiDepthModule")
            && capped["uiWorldDepth"].is_null()
    );
}

fn turned_as(ps: &Value, still: bool) -> (bool, Vec<&'static str>) {
    let mut s = json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30 });
    ui_bake_holds(&mut s, ps, true, false, still, false, true);
    assert_eq!(s["arrayOrder"].is_null(), s["uiSort"].is_null());
    (
        held(&s, "uiSort") && s["uiSort"] == json!(0),
        depth_holds(&s),
    )
}

#[test]
fn a_ui_system_whose_x_and_y_turn_lanes_are_zero_keeps_every_corner_at_its_particles_depth() {
    let zero = json!({ "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 });
    let mut level = cone();
    level["InitialModule"]["rotation3D"] = json!(true);
    level["InitialModule"]["startRotationX"] = zero.clone();
    level["InitialModule"]["startRotationY"] =
        json!({ "minMaxState": 3, "scalar": -0.0, "minScalar": 0.0 });
    assert_eq!(turned_as(&level, true), (true, vec![]));
    assert_eq!(turned_as(&level, false), (false, vec!["uiDepthStep"]));
    let sped = with(
        level.clone(),
        "/InitialModule/startSpeed/scalar",
        json!(1.0),
    );
    assert_eq!(turned_as(&sped, true), (false, vec!["uiDepthStep"]));
    for (path, to) in [
        ("/InitialModule/startRotationX/scalar", json!(0.5)),
        ("/InitialModule/startRotationY/minScalar", json!(-0.1)),
        (
            "/InitialModule/startRotationX",
            json!({ "minMaxState": 1, "scalar": 1.0 }),
        ),
        ("/ShapeModule/alignToDirection", json!(true)),
    ] {
        let ps = with(level.clone(), path, to.clone());
        let tilt = if ui_level(&ps) {
            "uiDepthTurn"
        } else {
            "uiDepthTilt"
        };
        assert_eq!(turned_as(&ps, true), (false, vec![tilt]), "{path}");
        let ps = with(sped.clone(), path, to);
        assert_eq!(turned_as(&ps, true), (false, vec!["uiDepthTilt"]), "{path}");
    }
    let mut absent = level.clone();
    absent["InitialModule"]
        .as_object_mut()
        .unwrap()
        .remove("startRotationY");
    assert_eq!(turned_as(&absent, true), (false, vec!["uiDepthTurn"]));
    let mut flat = with(
        level.clone(),
        "/InitialModule/startRotationX/scalar",
        json!(0.5),
    );
    flat["InitialModule"]["rotation3D"] = json!(false);
    assert_eq!(turned_as(&flat, true), (true, vec![]));
    for module in ["RotationModule", "RotationBySpeedModule"] {
        let mut ps = level.clone();
        ps[module] = json!({ "enabled": true, "separateAxes": true, "x": zero, "y": zero });
        assert_eq!(turned_as(&ps, true), (true, vec![]), "{module}");
        ps[module]["y"]["scalar"] = json!(0.2);
        assert_eq!(
            turned_as(&ps, true),
            (false, vec!["uiDepthTurn"]),
            "{module}"
        );
        ps[module]["separateAxes"] = json!(false);
        assert_eq!(turned_as(&ps, true), (true, vec![]), "{module}");
        ps[module]["separateAxes"] = json!(true);
        ps[module]["enabled"] = json!(false);
        assert_eq!(turned_as(&ps, true), (true, vec![]), "{module}");
    }
}

#[test]
fn a_ui_system_whose_order_is_nothing_is_neither_sorted_nor_held() {
    for (blend, max) in [
        (json!("additive"), json!(1000)),
        (json!("additive"), Value::Null),
        (json!("normal"), json!(1)),
    ] {
        let sys = json!({ "renderMode": "billboard", "blend": blend, "maxParticles": max });
        let (s, lifted, deep) = sorted(sys, &still(), true);
        assert!(!lifted && !deep && s.get("storyNeeds").is_none() && s["arrayOrder"].is_null());
    }
}

#[test]
fn a_ui_sheet_is_held_unless_it_is_a_whole_grid_of_constants_with_exact_cells() {
    let run = |patch: Value| {
        let mut uv = json!({
            "enabled": true, "mode": 0, "animationType": 0, "tilesX": 4, "tilesY": 2,
            "frameOverTime": { "minMaxState": 3 }, "startFrame": { "minMaxState": 0 }
        });
        for (k, v) in patch.as_object().unwrap() {
            uv[k] = v.clone();
        }
        let mut s = json!({ "renderMode": "billboard", "blend": "additive" });
        ui_bake_holds(
            &mut s,
            &json!({ "UVModule": uv }),
            true,
            false,
            false,
            false,
            true,
        );
        (held(&s, "uiSheetForm"), held(&s, "uiSheetCells"))
    };
    assert_eq!(run(json!({})), (false, false));
    assert_eq!(
        run(json!({ "enabled": false, "mode": 1, "tilesX": 3 })),
        (false, false)
    );
    for patch in [
        json!({ "mode": 1 }),
        json!({ "animationType": 1 }),
        json!({ "frameOverTime": { "minMaxState": 1 } }),
        json!({ "frameOverTime": { "minMaxState": 2 } }),
        json!({ "startFrame": { "minMaxState": 1 } }),
        json!({ "startFrame": {} }),
    ] {
        assert_eq!(run(patch.clone()), (true, false), "{patch}");
    }
    for patch in [
        json!({ "tilesX": 3 }),
        json!({ "tilesY": 6 }),
        json!({ "tilesX": 0 }),
        json!({ "tilesY": null }),
    ] {
        assert_eq!(run(patch.clone()), (false, true), "{patch}");
    }
    assert_eq!(run(json!({ "tilesX": 1, "tilesY": 1 })), (false, false));
    assert_eq!(
        run(json!({ "tilesX": 5, "animationType": 1 })),
        (true, true)
    );
}

#[test]
fn a_ui_colour_over_lifetime_the_bake_draws_for_is_held_and_one_gradient_is_not() {
    let run = |col: Value| {
        let mut s = json!({ "renderMode": "billboard", "blend": "additive", "colorOverLife": col });
        ui_bake_holds(&mut s, &still(), true, false, false, false, true);
        held(&s, "uiColorDraw")
    };
    let keys = json!({ "c": [[0, 1.0, 1.0, 1.0], [65535, 0.5, 0.25, 1.0]], "a": [[0, 0.0], [65535, 1.0]] });
    let one = json!({ "mode": "gradient", "keys": keys, "stops": [] });
    assert!(!run(one.clone()) && !run(Value::Null));
    let mut fixed = one.clone();
    fixed["keys"]["fixed"] = json!(true);
    assert!(!run(fixed));
    for (key, to) in [
        ("keysMin", keys.clone()),
        (
            "stopsMin",
            json!([{ "t": 0.0, "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 }]),
        ),
        ("pick", json!(true)),
        ("mode", json!("color")),
        ("mode", json!("twoColors")),
        ("keys", Value::Null),
    ] {
        let mut col = one.clone();
        col[key] = to;
        assert!(run(col), "{key}");
    }
    let mut unpicked = one;
    unpicked["pick"] = json!(false);
    assert!(!run(unpicked));
}

fn paired() -> (Value, Value) {
    let keys = json!({ "c": [[0, 1.0, 1.0, 1.0], [65535, 1.0, 1.0, 1.0]], "a": [[0, 0.0], [7710, 1.0], [40478, 1.0], [65535, 0.0]] });
    let low = json!({ "c": [[0, 1.0, 1.0, 1.0], [65535, 1.0, 1.0, 1.0]], "a": [[0, 0.0], [28913, 1.0], [58211, 1.0], [65535, 0.0]] });
    let mut ps = still();
    ps["ColorModule"] = json!({ "enabled": true, "gradient": { "minMaxState": 3 } });
    (
        json!({ "mode": "gradient", "keys": keys, "keysMin": low, "stops": [], "stopsMin": [] }),
        ps,
    )
}

fn spaced(n: u64, width: usize) -> Value {
    let key = |i: u64| {
        let mut k = vec![json!(i * 65535 / (n.max(2) - 1))];
        k.extend((1..width).map(|_| json!(0.5)));
        Value::from(k)
    };
    Value::from((0..n).map(key).collect::<Vec<_>>())
}

#[test]
fn two_blend_gradients_of_ui_colour_are_drawn_by_the_bakes_pair_read_and_any_other_pair_held() {
    let run = |col: &Value, ps: &Value| {
        let mut s = json!({ "renderMode": "billboard", "blend": "additive", "colorOverLife": col });
        ui_bake_holds(&mut s, ps, true, false, false, false, true);
        let pair = s["colorOverLife"]["bakePair"] == json!(true);
        assert_eq!(pair, held(&s, "uiColorPair"), "{col}");
        assert_eq!(pair, !held(&s, "uiColorDraw"), "{col}");
        pair
    };
    let (col, ps) = paired();
    assert!(run(&col, &ps));
    let picked = |to: Value| {
        let mut c = col.clone();
        c["pick"] = to;
        c
    };
    let mut inside = vec![
        picked(json!(false)),
        with(col.clone(), "/keys/a/1", json!([7710, 1])),
        with(col.clone(), "/keys/a/1", json!([0, 0.0])),
        with(col.clone(), "/keys/a/2", json!([65535, 1.0])),
        with(col.clone(), "/keysMin/c/0", json!([0, 0.0, 0.0, 0.0])),
        with(
            with(
                col.clone(),
                "/keys",
                json!({ "c": [[0, 0.0, 0.0, 0.0], [31349, 1.0, 1.0, 1.0], [65535, 0.0, 0.0, 0.0]], "a": [[0, 0.0], [30262, 1.0], [65535, 0.0]] }),
            ),
            "/keysMin",
            json!({ "c": [[0, 1.0, 1.0, 1.0], [65535, 1.0, 1.0, 1.0]], "a": [[0, 0.0], [23130, 0.6274510025978088], [43754, 0.0]] }),
        ),
    ];
    let mut outside = vec![
        with(col.clone(), "/mode", json!("color")),
        with(col.clone(), "/mode", json!("twoColors")),
        picked(json!(true)),
        with(col.clone(), "/keysMin", Value::Null),
        with(col.clone(), "/keys", Value::Null),
        with(col.clone(), "/keys/a/3", json!([65536, 0.0])),
        with(col.clone(), "/keys/a/0", json!([-1, 0.0])),
        with(col.clone(), "/keys/a/1", json!([7710.5, 1.0])),
        with(col.clone(), "/keys/a/1", json!(["7710", 1.0])),
        with(col.clone(), "/keysMin/a/1", json!([Value::Null, 1.0])),
        with(col.clone(), "/keys/a/1", json!([7710, 1.0001])),
        with(col.clone(), "/keysMin/a/1", json!([28913, -0.0001])),
        with(col.clone(), "/keysMin/c/1", json!([65535, 1.0, "1", 1.0])),
        with(
            col.clone(),
            "/keys/c/1",
            json!([65535, 1.0, Value::Null, 1.0]),
        ),
        with(col.clone(), "/keys/a/2", json!([7709, 1.0])),
        with(col.clone(), "/keysMin/a/2", json!([28912, 1.0])),
        with(col.clone(), "/keys/c/1", json!([65535, 1.0, 1.0])),
        with(
            col.clone(),
            "/keysMin/c/1",
            json!([65535, 1.0, 1.0, 1.0, 1.0]),
        ),
        with(col.clone(), "/keys/a/1", json!([7710, 1.0, 1.0])),
        with(col.clone(), "/keysMin/a/1", json!([28913])),
        with(col.clone(), "/keys/c/0", json!(0)),
    ];
    for (field, track, width) in [
        ("keys", "c", 4),
        ("keys", "a", 2),
        ("keysMin", "c", 4),
        ("keysMin", "a", 2),
    ] {
        let at = format!("/{field}/{track}");
        inside.push(with(col.clone(), &at, spaced(2, width)));
        inside.push(with(col.clone(), &at, spaced(8, width)));
        outside.push(with(col.clone(), &at, spaced(1, width)));
        outside.push(with(col.clone(), &at, spaced(9, width)));
        outside.push(with(col.clone(), &at, json!({})));
    }
    for (field, extra) in [
        ("keys", json!(true)),
        ("keysMin", json!(true)),
        ("keysMin", json!(false)),
    ] {
        let mut c = col.clone();
        c[field]["fixed"] = extra;
        outside.push(c);
    }
    for c in &inside {
        assert!(run(c, &ps), "{c}");
    }
    for c in &outside {
        assert!(!run(c, &ps), "{c}");
    }
    for state in [json!(1), json!(2), json!(4), json!(3.0), Value::Null] {
        assert!(
            !run(
                &col,
                &with(
                    ps.clone(),
                    "/ColorModule/gradient/minMaxState",
                    state.clone()
                )
            ),
            "{state}"
        );
    }
    assert!(!run(
        &col,
        &with(ps.clone(), "/ColorModule/enabled", json!(false))
    ));
    assert!(!run(&col, &still()));
}

#[test]
fn a_flat_ui_system_under_no_sort_mode_is_drawn_in_the_bakes_order_and_any_depth_holds_it() {
    let sys = || json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30 });
    let (s, lifted, _) = sorted(sys(), &still(), true);
    assert!(lifted && s["uiSort"] == json!(0) && held(&s, "arrayOrder"));
    assert!(s["arrayOrder"].as_f64().is_some_and(|v| v > 0.0) && !held(&s, "arrayRing"));
    assert!(ui_flat(&still()));
    for blend in [json!("multiply"), Value::Null] {
        let any = json!({ "renderMode": "billboard", "blend": blend, "maxParticles": Value::Null });
        assert!(sorted(any, &still(), true).1);
    }
    assert!(sorted(sys(), &still(), false).2);
    for mode in ["mesh", "none"] {
        let other = json!({ "renderMode": mode, "blend": "normal", "maxParticles": 30 });
        assert!(sorted(other, &still(), true).2, "{mode}");
    }
    let on = json!(true);
    let one = json!(1.0);
    for (path, to) in [
        ("/InitialModule/startSpeed/scalar", json!(0.5)),
        ("/InitialModule/startSpeed/minMaxState", json!(3)),
        ("/ShapeModule/enabled", on.clone()),
        ("/VelocityModule/z/scalar", json!(-0.25)),
        ("/NoiseModule/enabled", on.clone()),
        ("/moveWithTransform", json!(2)),
    ] {
        let ps = with(still(), path, to);
        assert!(!ui_flat(&ps), "{path}");
        let (s, lifted, deep) = sorted(sys(), &ps, true);
        assert!(!lifted && deep && s["arrayOrder"].is_null(), "{path}");
    }
    for module in [
        "InheritVelocityModule",
        "ExternalForcesModule",
        "CollisionModule",
        "TriggerModule",
        "SubModule",
    ] {
        let mut ps = still();
        ps[module] = json!({ "enabled": true });
        assert!(!ui_flat(&ps), "{module}");
        ps[module]["enabled"] = json!(false);
        assert!(ui_flat(&ps), "{module} off");
    }
    for key in ["orbitalX", "orbitalY", "radial"] {
        let mut ps = still();
        ps["VelocityModule"][key] = json!({ "minMaxState": 0, "scalar": one, "minScalar": 0.0 });
        assert!(!ui_flat(&ps), "{key}");
    }
    let mut pushed = still();
    pushed["ForceModule"] =
        json!({ "enabled": true, "z": { "minMaxState": 3, "scalar": 0.0, "minScalar": 0.1 } });
    assert!(!ui_flat(&pushed));
    pushed["ForceModule"]["z"]["minMaxState"] = json!(0);
    assert!(ui_flat(&pushed));
    pushed["ForceModule"] = json!({ "enabled": false, "z": { "minMaxState": 0, "scalar": 9.0 } });
    assert!(ui_flat(&pushed));
    let world = with(still(), "/moveWithTransform", json!(1));
    assert!(ui_flat(&world) && !ui_flat(&json!({})));
    let ring = with(still(), "/moveWithTransform", json!(1));
    let mut ringed = ring.clone();
    ringed["ringBufferMode"] = json!(1);
    assert!(held(&sorted(sys(), &ringed, true).0, "arrayRing"));
    assert!(!held(&sorted(sys(), &ring, true).0, "arrayRing"));
}

#[test]
fn a_ui_quad_turned_out_of_the_plane_is_held_unless_its_depth_scale_is_nothing() {
    let sys = |extra: Value| {
        let mut s = json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30 });
        for (k, v) in extra.as_object().unwrap() {
            s[k] = v.clone();
        }
        s
    };
    let turned = with(still(), "/RotationModule/enabled", json!(true));
    let mut three = still();
    three["InitialModule"]["rotation3D"] = json!(true);
    let flat_scale = json!({ "alignScale": [60.0, 60.0, 0.0] });
    let deep_scale = json!({ "alignScale": [60.0, 60.0, 1.0] });
    for ps in [&turned, &three] {
        assert!(sorted(sys(json!({})), ps, true).2);
        assert!(sorted(sys(deep_scale.clone()), ps, true).2);
        assert!(sorted(sys(flat_scale.clone()), ps, true).1);
    }
    let field = json!({ "foldFrame": [1, 0, 0, 0, 1, 0, 0, 0, 1] });
    assert!(sorted(sys(field.clone()), &still(), true).2);
    let mut both = field;
    both["alignScale"] = json!([1.0, 1.0, 0.0]);
    assert!(sorted(sys(both), &still(), true).1);
    assert!(sorted(sys(json!({ "turn3D": true })), &still(), true).1);
    assert!(
        sorted(
            sys(json!({ "turn3D": false, "foldFrame": null })),
            &still(),
            true
        )
        .1
    );
    let unset = with(still(), "/RotationModule/separateAxes", json!(false));
    assert!(
        sorted(
            sys(json!({})),
            &with(unset, "/RotationModule/enabled", json!(true)),
            true
        )
        .1
    );
}

#[test]
fn a_ui_system_sorted_by_age_is_drawn_whatever_its_depth_and_a_depth_mode_is_held() {
    let deep = with(still(), "/ShapeModule/enabled", json!(true));
    let sys = |mode: i64, render: &str| json!({ "renderMode": render, "blend": "normal", "maxParticles": 15, "sortMode": mode, "arrayOrder": 0.25 });
    for mode in [2, 3] {
        let (s, lifted, _) = sorted(sys(mode, "billboard"), &deep, true);
        assert!(lifted && s["uiSort"] == json!(mode) && s["arrayOrder"] == json!(0.25));
        assert!(!held(&s, "arrayOrder"));
        assert!(sorted(sys(mode, "billboard"), &deep, false).2);
        assert!(sorted(sys(mode, "stretch"), &deep, true).2);
        let mut three = deep.clone();
        three["InitialModule"]["rotation3D"] = json!(true);
        assert!(sorted(sys(mode, "billboard"), &three, true).2);
    }
    for mode in [1, 4] {
        assert!(sorted(sys(mode, "billboard"), &deep, true).2);
        assert!(sorted(sys(mode, "billboard"), &still(), true).2);
    }
    let (stretched, lifted, deep_held) = sorted(sys(0, "stretch"), &still(), true);
    assert!(lifted && !deep_held && held(&stretched, "uiStretchBake"));
    assert!(sorted(sys(0, "stretch"), &deep, true).2);
}

#[test]
fn a_velocity_aligned_billboard_with_no_3d_turn_is_held() {
    let turned = |ps: Value, velocity: bool| {
        let mut s = json!({ "renderMode": "billboard" });
        if velocity {
            s["alignVelocity"] = json!(true);
        }
        story_rotation3(&mut s, &ps, if velocity { 4 } else { 0 });
        (held(&s, "velocityPlain"), s["turn3D"] == json!(true))
    };
    assert_eq!(turned(json!({}), true), (true, false));
    assert_eq!(turned(json!({}), false), (false, false));
    let start = json!({ "InitialModule": { "rotation3D": true } });
    assert_eq!(turned(start.clone(), true), (false, true));
    assert_eq!(turned(start, false), (false, true));
    for module in ["RotationModule", "RotationBySpeedModule"] {
        let mut ps = json!({});
        ps[module] = json!({ "enabled": true, "separateAxes": true });
        assert_eq!(turned(ps.clone(), true), (false, true), "{module}");
        ps[module]["enabled"] = json!(false);
        assert_eq!(turned(ps, true), (true, false), "{module} off");
    }
    let shape = json!({ "ShapeModule": { "enabled": true, "alignToDirection": true } });
    assert_eq!(turned(shape, true), (false, true));
}

fn lane_ps() -> Value {
    json!({
        "moveWithTransform": 0,
        "scalingMode": 0,
        "looping": true,
        "lengthInSec": 3.0,
        "InitialModule": {
            "startSpeed": { "minMaxState": 0, "scalar": 1.0, "minScalar": 5.0 },
            "startLifetime": { "minMaxState": 3, "scalar": 2.0, "minScalar": 5.0 },
            "gravityModifier": { "minMaxState": 0, "scalar": 0.0 },
            "maxNumParticles": 6
        },
        "ShapeModule": {
            "enabled": true, "type": 4, "angle": 0.0, "radius": { "value": 0.61 }, "length": 5.0,
            "radiusThickness": 1.0, "m_Scale": { "x": 1.0, "y": 1.0, "z": 1.0 },
            "arc": { "mode": 0, "spread": 0.0, "value": 360.0 },
            "m_Position": { "x": 0.0, "y": 0.0, "z": 0.0 }, "m_Rotation": { "x": -62.74, "y": -90.0, "z": 0.0 },
            "randomDirectionAmount": 0.0, "sphericalDirectionAmount": 0.0, "randomPositionAmount": 0.0,
            "alignToDirection": false, "m_Texture": { "m_FileID": 0, "m_PathID": 0 }
        },
        "VelocityModule": {
            "enabled": true,
            "x": { "minMaxState": 3, "scalar": -0.6, "minScalar": -0.2 },
            "z": { "minMaxState": 3, "scalar": 0.0, "minScalar": 0.0 },
            "orbitalX": { "minMaxState": 0, "scalar": 0.0 },
            "orbitalY": { "minMaxState": 0, "scalar": 0.0 },
            "orbitalZ": { "minMaxState": 0, "scalar": 0.0 },
            "radial": { "minMaxState": 0, "scalar": 0.0 },
            "speedModifier": { "minMaxState": 0, "scalar": 0.1 }
        },
        "NoiseModule": { "enabled": false }
    })
}

fn lane_as(ps: &Value, still: bool, sys: Value) -> (Value, Vec<&'static str>) {
    lane_pivoted(ps, still, sys, false)
}

fn lane_pivoted(
    ps: &Value,
    still: bool,
    mut sys: Value,
    pivot_z: bool,
) -> (Value, Vec<&'static str>) {
    for (k, v) in [
        ("renderMode", json!("billboard")),
        ("blend", json!("normal")),
        ("maxParticles", json!(4)),
    ] {
        if sys.get(k).is_none() {
            sys[k] = v;
        }
    }
    ui_bake_holds(&mut sys, ps, true, false, still, pivot_z, true);
    let holds = depth_holds(&sys);
    assert_eq!(
        sys["uiSort"].is_null(),
        !holds.is_empty() || sys["uiLane"].is_null()
    );
    (sys, holds)
}

#[test]
fn a_ui_cone_whose_depth_the_reader_follows_is_drawn_by_its_own_keys_and_every_other_mover_keeps_it_held()
 {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    let ps = lane_ps();
    assert_eq!(
        ui_lane(&ps),
        Some(json!({ "turn": [-62.74, -90.0, 0.0], "speed": { "mode": "const", "v": 1.0 } }))
    );
    let (s, holds) = lane_as(&ps, true, deep());
    assert!(holds.is_empty() && held(&s, "uiLane") && held(&s, "uiSort") && held(&s, "arrayOrder"));
    assert_eq!(
        (&s["uiSort"], &s["uiLane"]),
        (&json!(0), &ui_lane(&ps).unwrap())
    );
    assert!(!held(&s, "uiDepthStep") && s["arrayOrder"].as_f64().is_some_and(|v| v > 0.0));
    assert_eq!(lane_as(&ps, false, deep()).1, ["uiDepthStep"]);
    for gone in ["depth", "spawn3"] {
        let mut sys = deep();
        sys.as_object_mut().unwrap().remove(gone);
        assert_eq!(lane_as(&ps, true, sys).1, ["uiDepthStep"], "{gone}");
    }
    let mut sorted = deep();
    sorted["sortMode"] = json!(1);
    assert_eq!(lane_as(&ps, true, sorted).1, ["uiDepthStep"]);
    let mut volume = with(ps.clone(), "/ShapeModule/type", json!(8));
    volume["InitialModule"]["startSpeed"] =
        json!({ "minMaxState": 3, "scalar": 0.4, "minScalar": 1.0 });
    volume["NoiseModule"] = json!({ "enabled": true, "separateAxes": true, "strengthZ": { "minMaxState": 0, "scalar": 0.0 } });
    assert_eq!(
        ui_lane(&volume).unwrap()["speed"],
        json!({ "mode": "range", "min": 1.0, "max": 0.4 })
    );
    assert!(lane_as(&volume, true, deep()).1.is_empty());
    let paced = with(
        ps.clone(),
        "/VelocityModule/speedModifier",
        json!({ "minMaxState": 3, "scalar": 0.05, "minScalar": 0.2 }),
    );
    assert!(ui_lane(&paced).is_some());
    for (path, to, hold) in [
        (
            "/NoiseModule",
            json!({ "enabled": true, "separateAxes": true, "strengthZ": { "minMaxState": 0, "scalar": 0.2 } }),
            "uiDepthModule",
        ),
        (
            "/NoiseModule",
            json!({ "enabled": true, "separateAxes": false, "strength": { "minMaxState": 0, "scalar": 0.2 } }),
            "uiDepthModule",
        ),
        ("/ShapeModule/type", json!(5), "uiDepthShape"),
        ("/ShapeModule/type", json!(15), "uiDepthShape"),
        (
            "/ShapeModule/randomDirectionAmount",
            json!(0.05),
            "uiDepthStep",
        ),
        (
            "/ShapeModule/sphericalDirectionAmount",
            json!(0.02),
            "uiDepthStep",
        ),
        (
            "/ShapeModule/randomPositionAmount",
            json!(0.03),
            "uiDepthStep",
        ),
        ("/ShapeModule/arc/mode", json!(1), "uiDepthStep"),
        ("/ShapeModule/arc/spread", json!(0.25), "uiDepthStep"),
        ("/ShapeModule/m_Texture/m_PathID", json!(77), "uiDepthStep"),
        (
            "/InitialModule/startSpeed/minMaxState",
            json!(1),
            "uiDepthStep",
        ),
        (
            "/InitialModule/gravityModifier/scalar",
            json!(0.5),
            "uiDepthStep",
        ),
        (
            "/VelocityModule/speedModifier/minMaxState",
            json!(1),
            "uiDepthStep",
        ),
        ("/moveWithTransform", json!(1), "uiDepthStep"),
        ("/scalingMode", json!(1), "uiDepthStep"),
    ] {
        let other = with(ps.clone(), path, to);
        assert!(ui_lane(&other).is_none(), "{path}");
        assert_eq!(lane_as(&other, true, deep()).1, [hold], "{path}");
    }
    for path in [
        "/VelocityModule/z/scalar",
        "/VelocityModule/orbitalZ/scalar",
        "/VelocityModule/orbitalX/scalar",
        "/VelocityModule/orbitalY/scalar",
        "/VelocityModule/radial/scalar",
    ] {
        let moved = with(ps.clone(), path, json!(0.25));
        let lane = ui_lane(&moved).unwrap();
        assert!(lane["mods"]["velocity"].is_object(), "{path}");
        let (s, holds) = lane_as(&moved, true, deep());
        assert!(holds.is_empty() && s["uiLane"] == lane, "{path}");
    }
    for module in [
        "ForceModule",
        "ClampVelocityModule",
        "InheritVelocityModule",
        "ExternalForcesModule",
        "CollisionModule",
        "TriggerModule",
        "SubModule",
    ] {
        let mut other = ps.clone();
        other[module] = json!({ "enabled": true });
        assert!(ui_lane(&other).is_none(), "{module}");
        assert!(!lane_as(&other, true, deep()).1.is_empty(), "{module}");
    }
    let aligned = with(ps.clone(), "/ShapeModule/alignToDirection", json!(true));
    let mut level = deep();
    level["alignScale"] = json!([1.0, 1.0, 0.0]);
    assert!(ui_lane(&aligned).is_none());
    assert_eq!(lane_as(&aligned, true, level).1, ["uiDepthStep"]);
    assert_eq!(lane_as(&aligned, true, deep()).1, ["uiDepthTilt"]);
    let mut add = deep();
    add["blend"] = json!("additive");
    let (s, holds) = lane_as(&ps, true, add);
    assert!(holds.is_empty() && s["uiLane"].is_null() && s["uiSort"].is_null());
}

fn box_ps() -> Value {
    let mut ps = lane_ps();
    let shape = &mut ps["ShapeModule"];
    shape["type"] = json!(5);
    shape["boxThickness"] = json!({ "x": 0.0, "y": 0.0, "z": 0.0 });
    shape["m_Scale"] = json!({ "x": 8.06, "y": 2.9, "z": 1.0 });
    shape["m_Position"] = json!({ "x": 0.1, "y": -0.2, "z": 0.25 });
    shape["m_Rotation"] = json!({ "x": 0.0, "y": 0.0, "z": 15.0 });
    ps["VelocityModule"]["speedModifier"] = json!({ "minMaxState": 0, "scalar": 1.0 });
    ps
}

#[test]
fn a_ui_box_laid_out_flat_is_drawn_on_the_lane_with_its_scale_and_place_and_anything_the_box_law_was_not_run_on_keeps_its_hold()
 {
    let flat = || json!({ "shape": { "type": "box" } });
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 5 } });
    let ps = box_ps();
    let lane = json!({
        "turn": [0.0, 0.0, 15.0],
        "speed": { "mode": "const", "v": 1.0 },
        "box": { "scale": [8.06, 2.9, 1.0], "pos": [0.1, -0.2, 0.25] }
    });
    assert_eq!(ui_lane(&ps), Some(lane.clone()));
    let (s, holds) = lane_as(&ps, true, flat());
    assert!(holds.is_empty() && held(&s, "uiLane") && held(&s, "uiSort") && held(&s, "arrayOrder"));
    assert_eq!((&s["uiSort"], &s["uiLane"]), (&json!(0), &lane));
    assert_eq!(lane_as(&ps, false, flat()).1, ["uiDepthShape"]);
    assert_eq!(lane_as(&ps, true, deep()).1, ["uiDepthShape"]);
    assert_eq!(
        lane_as(&ps, true, json!({ "shape": { "type": "circle" } })).1,
        ["uiDepthShape"]
    );
    assert_eq!(lane_as(&lane_ps(), true, flat()).1, ["uiDepthStep"]);
    let mut off_range = with(ps.clone(), "/ShapeModule/radius/value", json!(0.0));
    off_range["ShapeModule"]["angle"] = json!(120.0);
    assert_eq!(ui_lane(&off_range), Some(lane.clone()));
    let mut unpaced = ps.clone();
    unpaced["VelocityModule"]
        .as_object_mut()
        .unwrap()
        .remove("speedModifier");
    assert!(ui_lane(&unpaced).is_some());
    let mut still_box = ps.clone();
    still_box["VelocityModule"]["enabled"] = json!(false);
    still_box["VelocityModule"]["speedModifier"]["scalar"] = json!(0.5);
    assert!(ui_lane(&still_box).is_some());
    let mut moved_box = with(ps.clone(), "/VelocityModule/z/scalar", json!(0.25));
    moved_box["VelocityModule"]["speedModifier"]["scalar"] = json!(0.5);
    assert!(ui_lane(&moved_box).is_some_and(|l| l["box"].is_object() && l["mods"].is_object()));
    for (path, to) in [
        ("/ShapeModule/boxThickness/x", json!(0.1)),
        ("/ShapeModule/boxThickness/z", json!(1e-9)),
        ("/ShapeModule/type", json!(15)),
        ("/ShapeModule/type", json!(16)),
        ("/VelocityModule/speedModifier/scalar", json!(0.5)),
        ("/VelocityModule/speedModifier/minMaxState", json!(3)),
        ("/ShapeModule/randomDirectionAmount", json!(0.05)),
        ("/ShapeModule/sphericalDirectionAmount", json!(0.05)),
        ("/ShapeModule/randomPositionAmount", json!(0.05)),
        ("/ShapeModule/alignToDirection", json!(true)),
        ("/ShapeModule/m_Texture/m_PathID", json!(77)),
        ("/ShapeModule/m_Scale/x", json!(2e6)),
        ("/InitialModule/gravityModifier/scalar", json!(0.5)),
        ("/moveWithTransform", json!(1)),
        ("/looping", json!(false)),
    ] {
        let other = with(ps.clone(), path, to);
        assert!(ui_lane(&other).is_none(), "{path}");
        let (s, holds) = lane_as(&other, true, flat());
        assert!(s["uiLane"].is_null() && !holds.is_empty(), "{path}");
    }
    for (path, hold) in [
        ("/VelocityModule/z/scalar", "uiDepthShape"),
        ("/VelocityModule/radial/scalar", "uiDepthModule"),
    ] {
        let moved = with(ps.clone(), path, json!(0.25));
        let lane = ui_lane(&moved).unwrap();
        assert!(
            lane["mods"].is_object() && lane["box"].is_object(),
            "{path}"
        );
        let (s, holds) = lane_as(&moved, true, flat());
        assert!(s["uiLane"].is_null() && holds == [hold], "{path}");
        let (s, holds) = lane_as(&moved, true, deep());
        assert!(holds.is_empty() && s["uiLane"] == lane, "{path}");
    }
    let mut noisy = ps.clone();
    noisy["NoiseModule"] = json!({ "enabled": true, "separateAxes": false, "strength": { "minMaxState": 0, "scalar": 0.4 } });
    assert!(ui_lane(&noisy).is_none());
    assert_eq!(lane_as(&noisy, true, flat()).1, ["uiDepthModule"]);
}

fn moved_ps() -> Value {
    let mut ps = lane_ps();
    ps["autoRandomSeed"] = json!(false);
    ps["randomSeed"] = json!(3_947_422_588_u64);
    ps["ShapeModule"]["type"] = json!(8);
    ps["InitialModule"]["gravityModifier"] =
        json!({ "minMaxState": 3, "scalar": 0.05, "minScalar": 0.02 });
    ps["VelocityModule"]["y"] = json!({ "minMaxState": 3, "scalar": 0.7, "minScalar": 2.0 });
    ps["NoiseModule"] = json!({
        "enabled": true, "quality": 2, "separateAxes": false, "damping": true, "remapEnabled": false,
        "frequency": 2.0, "octaves": 3, "octaveScale": 2.0, "octaveMultiplier": 0.5,
        "strength": { "minMaxState": 0, "scalar": 0.5, "minScalar": 1.0 },
        "positionAmount": {
            "minMaxState": 2, "scalar": 1.0, "minScalar": 1.0,
            "maxCurve": { "m_Curve": [
                { "time": 0.0, "value": 0.25, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 },
                { "time": 1.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 }
            ] },
            "minCurve": { "m_Curve": [
                { "time": 0.0, "value": 0.0, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 }
            ] }
        },
        "scrollSpeed": { "minMaxState": 0, "scalar": 0.18 },
        "rotationAmount": { "minMaxState": 0, "scalar": 0.0 },
        "sizeAmount": { "minMaxState": 0, "scalar": 0.0 }
    });
    ps["ClampVelocityModule"] = json!({
        "enabled": true, "separateAxis": false, "dampen": 0.4,
        "magnitude": { "minMaxState": 3, "scalar": 1.0, "minScalar": 0.0 },
        "drag": { "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 },
        "multiplyDragByParticleSize": true, "multiplyDragByParticleVelocity": true
    });
    ps
}

#[test]
fn a_ui_lane_system_moved_by_the_ported_modules_is_drawn_with_their_settings_and_any_other_form_keeps_it_held()
 {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 8 } });
    let ps = moved_ps();
    let mods = json!({
        "seed": 3_947_422_588_u64,
        "gravity": { "g": [0.0, -9.81, 0.0], "modifier": [0.02, 0.05], "scalar": 0.05 },
        "velocity": { "lin": [[-0.2, -0.6], [2.0, 0.7], [0.0, 0.0]], "orbital": [0.0, 0.0, 0.0], "offset": [0.0, 0.0, 0.0], "radial": 0.0 },
        "noise": {
            "frequency": 2.0, "damping": true, "octaves": 3, "octaveScale": 2.0, "octaveMultiplier": 0.5,
            "strength": ["const", 0.5],
            "positionAmount": ["twocurves", 1.0, [[0.0, 0.25, 0.0, 0.0], [1.0, 1.0, 0.0, 0.0]], [[0.0, 0.0, 0.0, 0.0]]],
            "scrollSpeed": ["const", 0.18]
        },
        "limit": { "magnitude": ["two", 0.0, 1.0], "dampen": 0.4, "drag": 0.0, "byArea": true, "bySpeed": true }
    });
    let lane = json!({ "turn": [-62.74, -90.0, 0.0], "speed": { "mode": "const", "v": 1.0 }, "mods": mods });
    assert_eq!(ui_lane(&ps), Some(lane.clone()));
    let (s, holds) = lane_as(&ps, true, deep());
    assert!(holds.is_empty() && held(&s, "uiLane") && held(&s, "uiSort"));
    assert_eq!(s["uiLane"], lane);
    assert_eq!(lane_as(&ps, false, deep()).1, ["uiDepthModule"]);
    assert_eq!(
        lane_as(
            &ps,
            true,
            json!({ "depth": { "cam": 10000.0, "unit": 100.0 } })
        )
        .1,
        ["uiDepthModule"]
    );
    let signed = with(ps.clone(), "/randomSeed", json!(-347_544_708));
    assert_eq!(
        ui_lane(&signed).unwrap()["mods"]["seed"],
        json!(3_947_422_588_u64)
    );
    let mut unseeded = ps.clone();
    unseeded.as_object_mut().unwrap().remove("randomSeed");
    assert!(ui_lane(&unseeded).unwrap()["mods"]["seed"].is_null());
    let auto = with(ps.clone(), "/autoRandomSeed", json!(true));
    assert!(ui_lane(&auto).unwrap()["mods"]["seed"].is_null());
    let mut white = ps.clone();
    white["InitialModule"]["gravityModifier"] =
        json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": -0.05 });
    assert_eq!(
        ui_lane(&white).unwrap()["mods"]["gravity"],
        json!({ "g": [0.0, -9.81, 0.0], "modifier": [-0.05, 0.0], "scalar": 0.0 })
    );
    let mut quiet = ps.clone();
    quiet["InitialModule"]["gravityModifier"] = json!({ "minMaxState": 0, "scalar": 0.0 });
    assert!(ui_lane(&quiet).unwrap()["mods"]["gravity"].is_null());
    for (path, to) in [
        ("/NoiseModule/quality", json!(1)),
        ("/NoiseModule/separateAxes", json!(true)),
        ("/NoiseModule/damping", json!(false)),
        ("/NoiseModule/remapEnabled", json!(true)),
        ("/NoiseModule/rotationAmount/scalar", json!(0.1)),
        ("/NoiseModule/sizeAmount/minMaxState", json!(3)),
        ("/NoiseModule/octaves", json!(5)),
        ("/NoiseModule/octaves", json!(0)),
        ("/NoiseModule/strength/minMaxState", json!(3)),
        ("/NoiseModule/scrollSpeed/minMaxState", json!(1)),
        (
            "/NoiseModule/positionAmount/maxCurve/m_Curve/0/weightedMode",
            json!(1),
        ),
        (
            "/NoiseModule/positionAmount/maxCurve/m_Curve/1/inSlope",
            json!("inf"),
        ),
        ("/ClampVelocityModule/separateAxis", json!(true)),
        ("/ClampVelocityModule/drag/minMaxState", json!(3)),
        ("/ClampVelocityModule/drag/scalar", json!(0.8)),
        ("/ClampVelocityModule/magnitude/minMaxState", json!(2)),
        ("/VelocityModule/orbitalX/minMaxState", json!(3)),
        ("/VelocityModule/radial/minMaxState", json!(1)),
        ("/VelocityModule/speedModifier/minMaxState", json!(3)),
        ("/VelocityModule/x/minMaxState", json!(1)),
        ("/InitialModule/gravityModifier/minMaxState", json!(0)),
        ("/InitialModule/gravityModifier/minMaxState", json!(2)),
        ("/moveWithTransform", json!(1)),
    ] {
        let other = with(ps.clone(), path, to);
        assert!(ui_lane(&other).is_none(), "{path}");
        assert_eq!(lane_as(&other, true, deep()).1, ["uiDepthModule"], "{path}");
    }
    let mut world_velocity = ps.clone();
    world_velocity["VelocityModule"]["inWorldSpace"] = json!(true);
    assert!(ui_lane(&world_velocity).is_none());
    let mut no_drag = ps.clone();
    no_drag["ClampVelocityModule"]
        .as_object_mut()
        .unwrap()
        .remove("drag");
    assert!(ui_lane(&no_drag).is_none());
    let one_key = |v: f64| json!({ "m_Curve": [{ "time": 0.0, "value": v, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 }] });
    let mut curved_limit = ps.clone();
    curved_limit["ClampVelocityModule"]["magnitude"] = json!({
        "minMaxState": 1, "scalar": 1.0, "minScalar": 0.0,
        "maxCurve": one_key(1.0), "minCurve": one_key(0.0)
    });
    assert_eq!(
        ui_lane(&curved_limit).unwrap()["mods"]["limit"]["magnitude"],
        json!(["curve", 1.0, [[0.0, 1.0, 0.0, 0.0]]])
    );
    curved_limit["ClampVelocityModule"]["magnitude"]["minMaxState"] = json!(2);
    assert!(ui_lane(&curved_limit).is_none());
    assert_eq!(lane_as(&curved_limit, true, deep()).1, ["uiDepthModule"]);
    let mut unsized_drag = with(ps.clone(), "/ClampVelocityModule/drag/scalar", json!(0.8));
    unsized_drag["ClampVelocityModule"]["multiplyDragByParticleSize"] = json!(false);
    assert_eq!(
        ui_lane(&unsized_drag).unwrap()["mods"]["limit"]["drag"],
        json!(0.8)
    );
    let mut flat_noise = lane_ps();
    flat_noise["NoiseModule"] = json!({ "enabled": true, "separateAxes": true, "strengthZ": { "minMaxState": 0, "scalar": 0.0 } });
    assert!(ui_lane(&flat_noise).unwrap()["mods"].is_null());
    flat_noise["ClampVelocityModule"] = ps["ClampVelocityModule"].clone();
    assert!(ui_lane(&flat_noise).is_none());
}

#[test]
fn a_ui_lane_drag_scaled_by_size_carries_the_start_size_and_the_size_curve_and_other_size_forms_stay_held()
 {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 8 } });
    let mut ps = with(moved_ps(), "/ClampVelocityModule/drag/scalar", json!(0.8));
    ps["InitialModule"]["startSize"] = json!({ "minMaxState": 3, "scalar": 0.8, "minScalar": 0.3 });
    ps["InitialModule"]["size3D"] = json!(false);
    ps["SizeModule"] = json!({
        "enabled": true, "separateAxes": false,
        "curve": { "minMaxState": 1, "scalar": 2.0, "maxCurve": { "m_Curve": [
            { "time": 0.0, "value": 0.394, "inSlope": 2.6926, "outSlope": 2.6926, "weightedMode": 0 },
            { "time": 0.408, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 },
            { "time": 1.0, "value": 0.6525, "inSlope": -0.945, "outSlope": -0.945, "weightedMode": 0 }
        ] } }
    });
    let lane = ui_lane(&ps).expect("a lane");
    assert_eq!(
        lane["mods"]["limit"],
        json!({
            "magnitude": ["two", 0.0, 1.0], "dampen": 0.4, "drag": 0.8, "byArea": true, "bySpeed": true,
            "size": {
                "start": ["two", 0.3, 0.8],
                "curve": ["curve", 2.0, [[0.0, 0.394, 2.6926, 2.6926], [0.408, 1.0, 0.0, 0.0], [1.0, 0.6525, -0.945, -0.945]]]
            }
        })
    );
    let (s, holds) = lane_as(&ps, true, deep());
    assert!(holds.is_empty() && s["uiLane"] == lane);
    let unsized_life = with(ps.clone(), "/SizeModule/enabled", json!(false));
    assert_eq!(
        ui_lane(&unsized_life).unwrap()["mods"]["limit"]["size"],
        json!({ "start": ["two", 0.3, 0.8], "curve": null })
    );
    let fixed = with(
        ps.clone(),
        "/InitialModule/startSize",
        json!({ "minMaxState": 0, "scalar": 0.5 }),
    );
    assert_eq!(
        ui_lane(&fixed).unwrap()["mods"]["limit"]["size"]["start"],
        json!(["const", 0.5])
    );
    let unsized_drag = with(
        ps.clone(),
        "/ClampVelocityModule/multiplyDragByParticleSize",
        json!(false),
    );
    assert!(ui_lane(&unsized_drag).unwrap()["mods"]["limit"]["size"].is_null());
    let mut by_speed = ps.clone();
    by_speed["SizeBySpeedModule"] = json!({ "enabled": true });
    let mut unstarted = ps.clone();
    unstarted["InitialModule"]
        .as_object_mut()
        .unwrap()
        .remove("startSize");
    let mut random_curves = ps.clone();
    random_curves["SizeModule"]["curve"]["minMaxState"] = json!(2);
    random_curves["SizeModule"]["curve"]["minCurve"] =
        ps["SizeModule"]["curve"]["maxCurve"].clone();
    let mut random_constants = ps.clone();
    random_constants["SizeModule"]["curve"]["minMaxState"] = json!(3);
    random_constants["SizeModule"]["curve"]["minScalar"] = json!(1.0);
    for other in [
        by_speed,
        unstarted,
        random_curves,
        random_constants,
        with(ps.clone(), "/InitialModule/size3D", json!(true)),
        with(ps.clone(), "/SizeModule/separateAxes", json!(true)),
        with(ps.clone(), "/SizeModule/curve/minMaxState", json!(2)),
        with(ps.clone(), "/SizeModule/curve/minMaxState", json!(3)),
        with(ps.clone(), "/InitialModule/startSize/minMaxState", json!(1)),
        with(
            ps.clone(),
            "/SizeModule/curve/maxCurve/m_Curve/1/weightedMode",
            json!(2),
        ),
    ] {
        assert!(ui_lane(&other).is_none(), "{other}");
        assert_eq!(
            lane_as(&other, true, deep()).1,
            ["uiDepthModule"],
            "{other}"
        );
    }
}

#[test]
fn a_ui_circle_rides_the_lane_only_with_its_modules_and_a_random_arc_and_radius() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 10 } });
    let mut ps = moved_ps();
    ps["ShapeModule"]["type"] = json!(10);
    ps["ShapeModule"]["radius"] = json!({ "value": 1.03, "mode": 0, "spread": 0.0 });
    ps["ShapeModule"]["radiusThickness"] = json!(0.0);
    ps["ShapeModule"]["arc"]["value"] = json!(180.0);
    let lane = ui_lane(&ps).unwrap();
    assert_eq!(
        lane["mods"]["circle"],
        json!({ "radius": 1.03, "thickness": 0.0, "arc": 180.0 })
    );
    assert!(lane_as(&ps, true, deep()).1.is_empty());
    for (path, to) in [
        ("/ShapeModule/arc/spread", json!(0.25)),
        ("/ShapeModule/arc/mode", json!(1)),
        ("/ShapeModule/radius/spread", json!(0.1)),
        ("/ShapeModule/radius/mode", json!(2)),
        ("/ShapeModule/randomDirectionAmount", json!(0.05)),
    ] {
        assert!(ui_lane(&with(ps.clone(), path, to)).is_none(), "{path}");
    }
    let mut still = lane_ps();
    still["ShapeModule"]["type"] = json!(10);
    assert!(ui_lane(&still).is_none());
    assert!(
        moved_ps()["ShapeModule"]["type"] == json!(8)
            && ui_lane(&moved_ps()).unwrap()["mods"]["circle"].is_null()
    );
}

#[test]
fn a_moved_ui_lane_system_the_count_law_counts_keeps_the_laws_clock_and_one_without_it_stays_held()
{
    let deep = |law: bool| json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 8 }, "emitLaw": law });
    let mut ps = moved_ps();
    ps["simulationSpeed"] = json!(0.3);
    assert!(ui_lane(&ps).is_none());
    assert!(ui_lane_counted(&ps, true).is_some_and(|l| l["mods"].is_object()));
    let (s, holds) = lane_as(&ps, true, deep(true));
    assert!(holds.is_empty() && s["uiLane"]["mods"].is_object());
    assert_eq!(lane_as(&ps, true, deep(false)).1, ["uiDepthModule"]);
    let mut plain = lane_ps();
    plain["simulationSpeed"] = json!(0.3);
    assert!(ui_lane_counted(&plain, true).is_none());
    let (s, holds) = lane_as(&plain, true, deep(true));
    assert!(s["uiLane"].is_null() && holds == ["uiDepthStep"]);
}

#[test]
fn a_ui_cone_whose_clock_or_births_the_lane_does_not_count_keeps_its_hold() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    let mut ps = lane_ps();
    ps["simulationSpeed"] = json!(1.0);
    ps["useUnscaledTime"] = json!(true);
    ps["emitterVelocityMode"] = json!(1);
    ps["startDelay"] = json!({ "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 });
    ps["EmissionModule"] = json!({
        "enabled": true, "m_BurstCount": 0, "m_Bursts": [],
        "rateOverTime": { "minMaxState": 0, "scalar": 1.0, "minScalar": 10.0 },
        "rateOverDistance": { "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 }
    });
    assert!(ui_lane(&ps).is_some());
    assert!(lane_as(&ps, true, deep()).1.is_empty());
    let burst = json!([{ "time": 0.5, "countCurve": { "minMaxState": 0, "scalar": 3.0 } }]);
    for (path, to) in [
        ("/EmissionModule/rateOverDistance/scalar", json!(2.0)),
        ("/EmissionModule/m_Bursts", burst.clone()),
        ("/EmissionModule/rateOverTime/minMaxState", json!(3)),
        ("/EmissionModule/rateOverTime/minMaxState", json!(1)),
        ("/startDelay/scalar", json!(0.5)),
        (
            "/startDelay",
            json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": 0.2 }),
        ),
        ("/looping", json!(false)),
        ("/simulationSpeed", json!(0.5)),
        ("/simulationSpeed", json!(2.0)),
        ("/lengthInSec", json!(0.0)),
        ("/lengthInSec", json!(0.049)),
        ("/lengthInSec", json!(100000.5)),
    ] {
        let other = with(ps.clone(), path, to);
        assert!(ui_lane(&other).is_none(), "{path}");
        assert_eq!(lane_as(&other, true, deep()).1, ["uiDepthStep"], "{path}");
    }
    for length in [0.05, 100000.0] {
        let kept = with(ps.clone(), "/lengthInSec", json!(length));
        assert!(ui_lane(&kept).is_some(), "{length}");
        assert!(lane_as(&kept, true, deep()).1.is_empty(), "{length}");
    }
    let mut by_speed = ps.clone();
    by_speed["LifetimeByEmitterSpeedModule"] = json!({ "enabled": true });
    assert!(ui_lane(&by_speed).is_none());
    assert_eq!(lane_as(&by_speed, true, deep()).1, ["uiDepthStep"]);
    by_speed["LifetimeByEmitterSpeedModule"]["enabled"] = json!(false);
    assert!(ui_lane(&by_speed).is_some());
    assert!(lane_as(&by_speed, true, deep()).1.is_empty());
    let (deep_pivot, holds) = lane_pivoted(&ps, true, deep(), true);
    assert_eq!(holds, ["uiDepthPivot"]);
    assert!(deep_pivot["uiLane"].is_null());
    let mut sideways = deep();
    sideways["pivot"] = json!([0.5, -0.25]);
    let (s, holds) = lane_pivoted(&ps, true, sideways, false);
    assert!(holds.is_empty() && s["uiLane"].is_object());
    let mut silent = with(ps.clone(), "/EmissionModule/m_Bursts", burst);
    silent["EmissionModule"]["enabled"] = json!(false);
    assert!(ui_lane(&silent).is_some());
    let mut bare = ps;
    for k in ["simulationSpeed", "startDelay", "EmissionModule"] {
        bare.as_object_mut().unwrap().remove(k);
    }
    assert!(ui_lane(&bare).is_some());
    bare.as_object_mut().unwrap().remove("looping");
    assert!(ui_lane(&bare).is_none());
}

#[test]
fn a_ui_cone_is_drawn_only_under_a_start_lifetime_the_lane_draws_and_reads() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    let ps = lane_ps();
    let life = |to: Value| with(ps.clone(), "/InitialModule/startLifetime", to);
    let curve = json!({ "m_Curve": [{ "time": 0.0, "value": 1.0 }] });
    let released = [
        json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": 5.0 }),
        json!({ "minMaxState": 0, "scalar": 5.0, "minScalar": 0.3 }),
        json!({ "scalar": 0.5 }),
        json!({ "minMaxState": 0, "scalar": 5.0, "minScalar": "nan" }),
    ];
    for to in released {
        let kept = life(to.clone());
        assert!(ui_lane(&kept).is_some(), "{to}");
        assert!(lane_as(&kept, true, deep()).1.is_empty(), "{to}");
    }
    let one_curve = life(json!({ "minMaxState": 1, "scalar": 5.0, "maxCurve": curve.clone() }));
    assert_eq!(lane_as(&one_curve, true, deep()).1, ["uiDepthStep"]);
    let two_curves = life(
        json!({ "minMaxState": 2, "scalar": 5.0, "minCurve": curve.clone(), "maxCurve": curve }),
    );
    assert_eq!(lane_as(&two_curves, true, deep()).1, ["uiDepthStep"]);
    let unread = life(json!({ "minMaxState": 0, "scalar": "inf" }));
    assert_eq!(lane_as(&unread, true, deep()).1, ["uiDepthStep"]);
    let low_unread = life(json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": null }));
    assert_eq!(lane_as(&low_unread, true, deep()).1, ["uiDepthStep"]);
    let mut absent = ps.clone();
    absent["InitialModule"]
        .as_object_mut()
        .unwrap()
        .remove("startLifetime");
    assert_eq!(lane_as(&absent, true, deep()).1, ["uiDepthStep"]);
}

#[test]
fn a_ui_cone_is_drawn_only_under_a_start_lifetime_of_at_most_1e30() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    let life = |to: Value| with(lane_ps(), "/InitialModule/startLifetime", to);
    for to in [
        json!({ "minMaxState": 0, "scalar": 1e30 }),
        json!({ "minMaxState": 0, "scalar": -1e30 }),
        json!({ "minMaxState": 3, "scalar": 1e30, "minScalar": 1e30 }),
        json!({ "minMaxState": 3, "scalar": 1e30, "minScalar": -1e30 }),
        json!({ "minMaxState": 0, "scalar": 5.0, "minScalar": 1.1e30 }),
        json!({ "minMaxState": 0, "scalar": 5.0, "minScalar": 1e300 }),
    ] {
        let kept = life(to.clone());
        assert!(ui_lane(&kept).is_some(), "{to}");
        assert!(lane_as(&kept, true, deep()).1.is_empty(), "{to}");
    }
    for to in [
        json!({ "minMaxState": 0, "scalar": 1.1e30 }),
        json!({ "minMaxState": 0, "scalar": -1.1e30 }),
        json!({ "minMaxState": 0, "scalar": 3e38 }),
        json!({ "minMaxState": 3, "scalar": 1.1e30, "minScalar": 5.0 }),
        json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": 1.1e30 }),
        json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": -1.1e30 }),
        json!({ "minMaxState": 3, "scalar": 1.1e30, "minScalar": 1.1e30 }),
    ] {
        let huge = life(to.clone());
        assert!(ui_lane(&huge).is_none(), "{to}");
        assert_eq!(lane_as(&huge, true, deep()).1, ["uiDepthStep"], "{to}");
    }
}

#[test]
fn a_ui_cone_is_drawn_only_while_every_number_the_lane_reads_is_in_range() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    let mut ps = lane_ps();
    ps["EmissionModule"] = json!({
        "enabled": true, "m_BurstCount": 0, "m_Bursts": [],
        "rateOverTime": { "minMaxState": 0, "scalar": 15.0 },
        "rateOverDistance": { "minMaxState": 0, "scalar": 0.0 }
    });
    let two = |lo: f64, hi: f64| json!({ "minMaxState": 3, "scalar": hi, "minScalar": lo });
    let volume = with(ps.clone(), "/ShapeModule/type", json!(8));
    let cases = [
        ("/ShapeModule/radius/value", json!(1e-4), json!(0.0)),
        ("/ShapeModule/radius/value", json!(1e6), json!(-2.0)),
        ("/ShapeModule/radius/value", json!(1e6), json!(1.1e6)),
        ("/ShapeModule/radius/value", json!(1.0), json!("nan")),
        ("/ShapeModule/angle", json!(0.0), json!(-1.0)),
        ("/ShapeModule/angle", json!(90.0), json!(120.0)),
        ("/ShapeModule/angle", json!(90.0), json!(null)),
        ("/ShapeModule/arc/value", json!(0.0), json!(-1.0)),
        ("/ShapeModule/arc/value", json!(360.0), json!(720.0)),
        ("/ShapeModule/arc/value", json!(360.0), json!("nan")),
        ("/ShapeModule/radiusThickness", json!(0.0), json!(-0.5)),
        ("/ShapeModule/radiusThickness", json!(1.0), json!(1.5)),
        ("/ShapeModule/radiusThickness", json!(1.0), json!("inf")),
        ("/ShapeModule/length", json!(0.0), json!(-1.0)),
        ("/ShapeModule/length", json!(1e6), json!(1.1e6)),
        ("/ShapeModule/length", json!(1.0), json!("nan")),
        ("/ShapeModule/m_Scale/z", json!(-1e6), json!(2e19)),
        ("/ShapeModule/m_Scale/x", json!(1e6), json!(-2e19)),
        ("/ShapeModule/m_Scale/y", json!(1.0), json!("inf")),
        ("/ShapeModule/m_Position/y", json!(1e6), json!(2e6)),
        ("/ShapeModule/m_Position/x", json!(-1e6), json!(-2e6)),
        ("/ShapeModule/m_Position/z", json!(0.0), json!(null)),
        ("/ShapeModule/m_Rotation/x", json!(-1e6), json!(2e6)),
        ("/ShapeModule/m_Rotation/z", json!(0.0), json!("nan")),
        (
            "/InitialModule/startSpeed",
            two(-1e6, 1e6),
            two(-3e38, 3e38),
        ),
        ("/InitialModule/startSpeed", two(-1e6, 1e6), two(-3e38, 1.0)),
        ("/InitialModule/startSpeed", two(-1e6, 1e6), two(-1.0, 3e38)),
        (
            "/InitialModule/startSpeed",
            two(-1e6, 1e6),
            two(-1.0, 1.1e6),
        ),
        (
            "/InitialModule/startSpeed",
            two(-1e6, 1e6),
            two(-1.1e6, 1.0),
        ),
        (
            "/InitialModule/startSpeed",
            json!({ "minMaxState": 0, "scalar": 1e6 }),
            json!({ "minMaxState": 0, "scalar": 3.4e38 }),
        ),
        (
            "/InitialModule/startSpeed",
            json!({ "minMaxState": 0, "scalar": -1e6 }),
            json!({ "minMaxState": 0, "scalar": -3.4e38 }),
        ),
        (
            "/InitialModule/startSpeed",
            json!({ "minMaxState": 0, "scalar": 1.0 }),
            json!({ "minMaxState": 0, "scalar": "inf" }),
        ),
        (
            "/InitialModule/startSpeed",
            two(0.0, 1.0),
            json!({ "minMaxState": 3, "scalar": 1.0, "minScalar": null }),
        ),
        (
            "/VelocityModule/speedModifier",
            two(-1e6, 1e6),
            two(-1.0, 3e38),
        ),
        (
            "/VelocityModule/speedModifier",
            two(-1e6, 1e6),
            two(-3e38, 1.0),
        ),
        (
            "/VelocityModule/speedModifier",
            json!({ "minMaxState": 0, "scalar": 1e6 }),
            json!({ "minMaxState": 0, "scalar": 3e38 }),
        ),
        (
            "/VelocityModule/speedModifier",
            json!({ "minMaxState": 0, "scalar": 1.0 }),
            json!({ "minMaxState": 0, "scalar": "nan" }),
        ),
        (
            "/EmissionModule/rateOverTime/scalar",
            json!(1e5),
            json!(6e17),
        ),
        (
            "/EmissionModule/rateOverTime/scalar",
            json!(0.0),
            json!(-1.0),
        ),
        (
            "/EmissionModule/rateOverTime/scalar",
            json!(15.0),
            json!("inf"),
        ),
        ("/InitialModule/maxNumParticles", json!(1), json!(0)),
        (
            "/InitialModule/maxNumParticles",
            json!(16_383),
            json!(16_384),
        ),
        ("/ShapeModule/radius/value", json!(1.0001e-4), json!(5e-5)),
        ("/ShapeModule/radius/value", json!(1.0001e-4), json!(9.9e-5)),
        ("/ShapeModule/radius/value", json!(1e6), json!(1_000_001.0)),
        ("/ShapeModule/angle", json!(90.0), json!(90.001)),
        ("/ShapeModule/angle", json!(0.0), json!(-0.001)),
        ("/ShapeModule/arc/value", json!(360.0), json!(360.001)),
        ("/ShapeModule/arc/value", json!(0.0), json!(-0.001)),
        ("/ShapeModule/radiusThickness", json!(0.0), json!(-0.001)),
        ("/ShapeModule/radiusThickness", json!(1.0), json!(1.001)),
        ("/ShapeModule/length", json!(0.0), json!(-0.001)),
        ("/ShapeModule/length", json!(1e6), json!(1_000_001.0)),
        ("/ShapeModule/m_Scale/z", json!(1e6), json!(1_000_001.0)),
        (
            "/ShapeModule/m_Position/y",
            json!(-1e6),
            json!(-1_000_001.0),
        ),
        ("/ShapeModule/m_Rotation/x", json!(1e6), json!(1_000_001.0)),
        (
            "/InitialModule/startSpeed",
            two(-1e6, 1e6),
            two(-1.0, 1_000_001.0),
        ),
        (
            "/VelocityModule/speedModifier",
            two(-1e6, 1e6),
            two(-1.0, 1_000_001.0),
        ),
        (
            "/EmissionModule/rateOverTime/scalar",
            json!(1e5),
            json!(100_000.5),
        ),
        (
            "/EmissionModule/rateOverTime/scalar",
            json!(0.0),
            json!(-0.001),
        ),
        ("/InitialModule/maxNumParticles", json!(6), json!(-3)),
        ("/InitialModule/maxNumParticles", json!(6), json!("nan")),
        ("/InitialModule/maxNumParticles", json!(6), json!(6.5)),
        (
            "/InitialModule/startSpeed",
            json!({ "minMaxState": 0, "scalar": 1.0, "minScalar": 3e38 }),
            json!({ "minMaxState": 0, "scalar": 3e38, "minScalar": 3e38 }),
        ),
    ];
    for (path, inside, outside) in cases {
        for base in [&ps, &volume] {
            let kept = with(base.clone(), path, inside.clone());
            assert!(ui_lane(&kept).is_some(), "{path} {inside}");
            assert!(lane_as(&kept, true, deep()).1.is_empty(), "{path} {inside}");
            let other = with(base.clone(), path, outside.clone());
            assert!(ui_lane(&other).is_none(), "{path} {outside}");
            assert_eq!(
                lane_as(&other, true, deep()).1,
                ["uiDepthStep"],
                "{path} {outside}"
            );
        }
    }
}

#[test]
fn a_ui_system_whose_particle_cap_reaches_the_clients_vertex_limit_is_held_by_it_on_every_release()
{
    let sys = |mode: i64| json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30, "sortMode": mode });
    let deep = with(still(), "/ShapeModule/enabled", json!(true));
    let ways = [
        ("tied", 0, still(), false),
        ("level", 0, cone(), true),
        ("age", 2, deep.clone(), false),
        ("age by lifetime", 3, deep, false),
    ];
    for (tag, mode, ps, still) in ways {
        let run = |cap: Option<Value>| {
            let mut ps = ps.clone();
            match cap {
                Some(cap) => ps["InitialModule"]["maxNumParticles"] = cap,
                None => {
                    ps["InitialModule"]
                        .as_object_mut()
                        .unwrap()
                        .remove("maxNumParticles");
                }
            }
            let mut s = sys(mode);
            ui_bake_holds(&mut s, &ps, true, false, still, false, true);
            s
        };
        for cap in [json!(1), json!(6), json!(16_383)] {
            let s = run(Some(cap.clone()));
            assert!(
                s["uiSort"] == json!(mode) && held(&s, "uiSort"),
                "{tag} {cap}"
            );
            assert!(
                !s["arrayOrder"].is_null() && !held(&s, "uiVertexLimit"),
                "{tag} {cap}"
            );
            assert!(depth_holds(&s).is_empty(), "{tag} {cap}");
        }
        let unset = [
            None,
            Some(Value::Null),
            Some(json!("nan")),
            Some(json!(6.5)),
        ];
        let over = [
            Some(json!(0)),
            Some(json!(-3)),
            Some(json!(16_384)),
            Some(json!(1_000_000)),
        ];
        for cap in over.into_iter().chain(unset) {
            let s = run(cap.clone());
            assert!(held(&s, "uiVertexLimit"), "{tag} {cap:?}");
            assert!(
                s["uiSort"].is_null() && s["arrayOrder"].is_null(),
                "{tag} {cap:?}"
            );
            assert!(
                !held(&s, "uiSort") && depth_holds(&s).is_empty(),
                "{tag} {cap:?}"
            );
        }
    }
}

#[test]
fn a_ui_cone_whose_particle_cap_reaches_the_clients_vertex_limit_keeps_its_depth_hold() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    let drawn = with(lane_ps(), "/InitialModule/maxNumParticles", json!(16_383));
    let (s, holds) = lane_as(&drawn, true, deep());
    assert!(holds.is_empty() && held(&s, "uiLane") && !held(&s, "uiVertexLimit"));
    let over = with(lane_ps(), "/InitialModule/maxNumParticles", json!(16_384));
    let (s, holds) = lane_as(&over, true, deep());
    assert_eq!(holds, ["uiDepthStep"]);
    assert!(s["uiLane"].is_null() && s["uiSort"].is_null() && held(&s, "uiVertexLimit"));
    let mut uncapped = lane_ps();
    uncapped["InitialModule"]
        .as_object_mut()
        .unwrap()
        .remove("maxNumParticles");
    assert!(ui_lane(&uncapped).is_none());
    let (s, holds) = lane_as(&uncapped, true, deep());
    assert_eq!(holds, ["uiDepthStep"]);
    assert!(held(&s, "uiVertexLimit"));
}

fn capped(cap: Value) -> Value {
    with(still(), "/InitialModule/maxNumParticles", cap)
}

fn limit_run(mut sys: Value, ps: &Value) -> Value {
    ui_bake_holds(&mut sys, ps, true, false, true, false, true);
    sys
}

fn released(s: &Value) -> bool {
    !s["uiSort"].is_null() || !s["arrayOrder"].is_null() || !s["uiLane"].is_null()
}

#[test]
fn an_additive_ui_system_is_held_by_the_vertex_limit_from_a_cap_of_16384_and_not_below() {
    let sys = || json!({ "renderMode": "billboard", "blend": "additive", "maxParticles": 30 });
    for cap in [1, 6, 16_383] {
        let s = limit_run(sys(), &capped(json!(cap)));
        assert!(s.get("storyNeeds").is_none() && !released(&s), "{cap}");
    }
    for cap in [16_384, 1_000_000, 0, -3] {
        let s = limit_run(sys(), &capped(json!(cap)));
        assert_eq!(needs(&s), ["uiVertexLimit"], "{cap}");
        assert!(!released(&s), "{cap}");
    }
    for cap in [json!(null), json!("nan"), json!(6.5)] {
        let s = limit_run(sys(), &capped(cap.clone()));
        assert_eq!(needs(&s), ["uiVertexLimit"], "{cap}");
    }
    let s = limit_run(sys(), &json!({}));
    assert_eq!(needs(&s), ["uiVertexLimit"]);
}

#[test]
fn a_single_particle_ui_system_is_held_by_the_vertex_limit_from_a_cap_of_16384_and_not_below() {
    let sys = || json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 1 });
    for cap in [1, 16_383] {
        let s = limit_run(sys(), &capped(json!(cap)));
        assert!(s.get("storyNeeds").is_none() && !released(&s), "{cap}");
    }
    for cap in [16_384, 0, -3] {
        let s = limit_run(sys(), &capped(json!(cap)));
        assert_eq!(needs(&s), ["uiVertexLimit"], "{cap}");
        assert!(!released(&s), "{cap}");
    }
}

#[test]
fn a_ui_system_released_to_a_baked_order_is_held_by_the_vertex_limit_at_a_cap_of_0_or_below_and_not_at_1()
 {
    let deep = with(still(), "/ShapeModule/enabled", json!(true));
    for (mode, ps) in [(0, still()), (2, deep.clone()), (3, deep)] {
        let sys = || json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30, "sortMode": mode });
        for cap in [0, -3] {
            let s = limit_run(
                sys(),
                &with(ps.clone(), "/InitialModule/maxNumParticles", json!(cap)),
            );
            assert_eq!(needs(&s), ["uiVertexLimit"], "{mode} {cap}");
            assert!(!released(&s), "{mode} {cap}");
        }
        let s = limit_run(
            sys(),
            &with(ps.clone(), "/InitialModule/maxNumParticles", json!(1)),
        );
        assert!(held(&s, "uiSort") && !held(&s, "uiVertexLimit"), "{mode}");
    }
}

#[test]
fn a_ui_mesh_system_is_held_by_the_vertex_limit_where_its_vertices_times_its_cap_reach_65535() {
    let mesh = |vertices: usize, blend: &str| {
        json!({
            "renderMode": "mesh", "blend": blend, "maxParticles": 30,
            "mesh": { "pos": vec![0.0; vertices * 2], "idx": [0, 1, 2] }
        })
    };
    for (vertices, cap, over) in [
        (100, 655, false),
        (100, 656, true),
        (1000, 65, false),
        (1000, 66, true),
        (151, 434, false),
        (255, 257, true),
        (4, 16_383, false),
        (4, 16_384, true),
    ] {
        let s = limit_run(mesh(vertices, "additive"), &capped(json!(cap)));
        assert_eq!(held(&s, "uiVertexLimit"), over, "{vertices} x {cap}");
    }
    let s = limit_run(mesh(100, "normal"), &capped(json!(655)));
    assert_eq!(needs(&s), ["uiDepthChain"]);
    let s = limit_run(mesh(100, "normal"), &capped(json!(656)));
    assert!(held(&s, "uiVertexLimit") && held(&s, "uiDepthChain"));
}

#[test]
fn a_ui_mesh_system_whose_vertex_count_is_not_exported_is_held_by_the_vertex_limit_at_every_cap() {
    let unknown = [
        json!({ "renderMode": "mesh", "blend": "additive", "mesh": null }),
        json!({ "renderMode": "mesh", "blend": "additive" }),
        json!({ "renderMode": "mesh", "blend": "additive", "mesh": { "pos": [] } }),
        json!({ "renderMode": "mesh", "blend": "additive", "builtinPlane": true, "mesh": { "pos": vec![0.0; 8] } }),
    ];
    for sys in unknown {
        for cap in [1, 2, 6] {
            let s = limit_run(sys.clone(), &capped(json!(cap)));
            assert_eq!(needs(&s), ["uiVertexLimit"], "{sys} {cap}");
        }
    }
}

#[test]
fn a_ui_system_that_picks_among_several_meshes_is_held_for_the_pick() {
    let one = json!({
        "renderMode": "mesh", "blend": "additive",
        "mesh": { "pos": vec![0.0; 8], "idx": [0, 1, 2] }
    });
    let s = limit_run(one.clone(), &capped(json!(6)));
    assert!(s.get("storyNeeds").is_none());
    let mut many = one;
    many["meshes"] = json!([{ "pos": vec![0.0; 8], "idx": [0, 1, 2] }]);
    let s = limit_run(many, &capped(json!(6)));
    assert_eq!(needs(&s), ["uiMeshChoice"]);
}

#[test]
fn a_ui_cone_with_a_ram_block_is_held_and_one_with_a_null_ram_block_is_drawn() {
    let lane_sys = |ram: Value| json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 }, "ram": ram });
    let ps = lane_ps();
    for ram in [json!({ "kind": "plain" }), json!({})] {
        let (s, holds) = lane_as(&ps, true, lane_sys(ram.clone()));
        assert_eq!(holds, ["uiDepthStep"], "{ram}");
        assert!(s["uiLane"].is_null() && s["uiSort"].is_null(), "{ram}");
        assert!(!held(&s, "uiLane") && !held(&s, "uiSort"), "{ram}");
    }
    let (s, holds) = lane_as(&ps, true, lane_sys(Value::Null));
    assert!(holds.is_empty() && s["uiLane"].is_object() && held(&s, "uiLane"));
}

#[test]
fn a_ui_system_with_a_ram_block_is_not_released_to_a_tied_or_age_sort() {
    let sys = |mode: i64, ram: Value| json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30, "sortMode": mode, "ram": ram });
    let tied = {
        let mut s = sys(0, json!({ "kind": "plain" }));
        ui_bake_holds(&mut s, &cone(), true, false, true, false, true);
        s
    };
    assert_eq!(depth_holds(&tied), ["uiDepthStep"]);
    assert!(tied["uiSort"].is_null() && !held(&tied, "uiSort"));
    let aged = {
        let mut s = sys(2, json!({ "kind": "plain" }));
        ui_bake_holds(&mut s, &cone(), true, false, false, false, true);
        s
    };
    assert_eq!(depth_holds(&aged), ["uiDepthStep"]);
    assert!(aged["uiSort"].is_null() && !held(&aged, "uiSort"));
    for (mode, still) in [(0, true), (2, false)] {
        let mut s = sys(mode, Value::Null);
        ui_bake_holds(&mut s, &cone(), true, false, still, false, true);
        assert!(
            depth_holds(&s).is_empty() && s["uiSort"] == json!(mode),
            "{mode}"
        );
    }
}

#[test]
fn a_ui_cone_whose_duration_does_not_read_as_a_number_keeps_its_hold() {
    let deep = || json!({ "depth": { "cam": 10000.0, "unit": 100.0 }, "spawn3": { "type": 4 } });
    for to in [json!("inf"), json!("nan"), Value::Null] {
        let other = with(lane_ps(), "/lengthInSec", to.clone());
        assert!(ui_lane(&other).is_none(), "{to}");
        assert_eq!(lane_as(&other, true, deep()).1, ["uiDepthStep"], "{to}");
    }
    let mut unset = lane_ps();
    unset.as_object_mut().unwrap().remove("lengthInSec");
    assert!(lane_as(&unset, true, deep()).1.is_empty());
}

fn pivot_holds(sys: Value, ps: &Value, squashed: bool, still: bool, pivot_z: bool) -> Value {
    let mut s = sys;
    ui_bake_holds(&mut s, ps, true, squashed, still, pivot_z, true);
    assert_eq!(s["uiSort"].is_null(), s["arrayOrder"].is_null());
    assert!(depth_holds(&s).len() <= 1);
    s
}

#[test]
fn a_renderer_pivot_off_the_plane_holds_every_order_the_bake_keys_by_depth_and_leaves_the_age_modes_drawn()
 {
    let sys = |mode: i64| json!({ "renderMode": "billboard", "blend": "normal", "maxParticles": 30, "sortMode": mode });
    let deep = with(
        with(still(), "/ShapeModule/enabled", json!(true)),
        "/InitialModule/startSpeed/scalar",
        json!(1.0),
    );
    let tied = [
        ("flat", still(), false, false),
        ("level", cone(), false, true),
        ("squashed", deep.clone(), true, false),
    ];
    for (tag, ps, squashed, still) in tied {
        let drawn = pivot_holds(sys(0), &ps, squashed, still, false);
        assert!(
            depth_holds(&drawn).is_empty() && drawn["uiSort"] == json!(0),
            "{tag}"
        );
        let pivoted = pivot_holds(sys(0), &ps, squashed, still, true);
        assert_eq!(depth_holds(&pivoted), ["uiDepthPivot"], "{tag}");
        assert!(
            pivoted["uiSort"].is_null() && !held(&pivoted, "uiSort"),
            "{tag}"
        );
    }
    let lane_sys = || {
        let mut s = sys(0);
        s["maxParticles"] = json!(4);
        s["depth"] = json!({ "cam": 10000.0, "unit": 100.0 });
        s["spawn3"] = json!({ "type": 4 });
        s
    };
    let laned = pivot_holds(lane_sys(), &lane_ps(), false, true, false);
    assert!(laned["uiLane"].is_object());
    let held_lane = pivot_holds(lane_sys(), &lane_ps(), false, true, true);
    assert_eq!(depth_holds(&held_lane), ["uiDepthPivot"]);
    assert!(held_lane["uiLane"].is_null() && held_lane["uiSort"].is_null());
    for mode in [2, 3] {
        let aged = pivot_holds(sys(mode), &deep, false, false, true);
        assert!(
            depth_holds(&aged).is_empty() && aged["uiSort"] == json!(mode),
            "{mode}"
        );
    }
    for mode in [1, 4] {
        let ranked = pivot_holds(sys(mode), &still(), false, true, true);
        assert_eq!(depth_holds(&ranked), ["uiDepthStep"], "{mode}");
    }
    let moving = pivot_holds(sys(0), &deep, false, true, true);
    assert_eq!(depth_holds(&moving), ["uiDepthStep"]);
    let mut three = still();
    three["InitialModule"]["rotation3D"] = json!(true);
    let turned = pivot_holds(sys(0), &three, false, true, true);
    assert_eq!(depth_holds(&turned), ["uiDepthTurn"]);
}

#[test]
fn a_start_colour_between_two_gradients_is_held_and_no_other_start_colour_is() {
    let run = |ps: Value| {
        let mut s = json!({ "startColor": { "mode": "gradient", "stops": [] } });
        story_colour_draws(&mut s, &ps);
        held(&s, "startTwoGradients")
    };
    let start =
        |state: Value| json!({ "InitialModule": { "startColor": { "minMaxState": state } } });
    for state in 0..=4 {
        assert_eq!(run(start(json!(state))), state == 3, "state {state}");
    }
    assert!(!run(json!({ "InitialModule": { "startColor": {} } })));
    assert!(!run(json!({ "InitialModule": {} })));
    assert!(!run(json!({})));
    for state in [json!(3.0), json!("3"), json!(null), json!(true)] {
        assert!(!run(start(state.clone())), "{state}");
    }
}

#[test]
fn a_start_colour_between_two_gradients_is_held_whatever_mode_its_export_took() {
    for mode in ["color", "twoColors", "gradient"] {
        let mut s = json!({ "startColor": { "mode": mode } });
        let ps = json!({ "InitialModule": { "startColor": { "minMaxState": 3 } } });
        story_colour_draws(&mut s, &ps);
        assert_eq!(needs(&s), ["startTwoGradients"], "{mode}");
    }
}

#[test]
fn a_start_colour_in_a_state_unity_does_not_define_is_held() {
    for state in [-1, 0, 1, 2, 3, 4, 5, 7, 255] {
        let mut s = json!({ "startColor": { "mode": "color" } });
        let ps = json!({ "InitialModule": { "startColor": { "minMaxState": state } } });
        story_colour_draws(&mut s, &ps);
        assert_eq!(
            held(&s, "startColorState"),
            !(0..=4).contains(&state),
            "{state}"
        );
    }
}

fn gradient_with(colour: Value, alpha: Value, mode: Value) -> Value {
    json!({ "m_Mode": mode, "m_NumColorKeys": colour, "m_NumAlphaKeys": alpha })
}

fn mm_with(state: i64, field: &str, g: Value) -> Value {
    let mut mm = json!({ "minMaxState": state });
    mm[field] = g;
    mm
}

type Place = Box<dyn Fn(Value) -> Value>;

fn gradient_places() -> Vec<(&'static str, Place)> {
    let start = |state: i64, field: &'static str| -> Place {
        Box::new(move |g| json!({ "InitialModule": { "startColor": mm_with(state, field, g) } }))
    };
    let life = |state: i64, field: &'static str| -> Place {
        Box::new(
            move |g| json!({ "ColorModule": { "enabled": true, "gradient": mm_with(state, field, g) } }),
        )
    };
    let trail = |key: &'static str, state: i64| -> Place {
        Box::new(move |g| {
            let mut module = json!({ "enabled": true });
            module[key] = mm_with(state, "maxGradient", g);
            json!({ "TrailModule": module })
        })
    };
    vec![
        ("start 1", start(1, "maxGradient")),
        ("start 4", start(4, "maxGradient")),
        ("start 3 min", start(3, "minGradient")),
        ("start 3 max", start(3, "maxGradient")),
        ("life 1", life(1, "maxGradient")),
        ("life 3 min", life(3, "minGradient")),
        ("life 3 max", life(3, "maxGradient")),
        ("trail life 1", trail("colorOverLifetime", 1)),
        ("trail band 4", trail("colorOverTrail", 4)),
    ]
}

fn gradient_form_held(ps: &Value) -> bool {
    let mut s = json!({});
    story_colour_draws(&mut s, ps);
    held(&s, "gradientForm")
}

#[test]
fn a_gradient_whose_key_counts_are_not_two_to_eight_is_held_in_every_place_it_is_read() {
    for (name, place) in gradient_places() {
        for n in [2, 8] {
            let g = gradient_with(n.into(), n.into(), 0.into());
            assert!(!gradient_form_held(&place(g)), "{name} {n}");
        }
        for n in [0, 1, 9, 255] {
            let colour = gradient_with(n.into(), 2.into(), 0.into());
            assert!(gradient_form_held(&place(colour)), "{name} colour {n}");
            let alpha = gradient_with(2.into(), n.into(), 0.into());
            assert!(gradient_form_held(&place(alpha)), "{name} alpha {n}");
        }
    }
}

#[test]
fn a_gradient_mode_other_than_blend_or_fixed_is_held_in_every_place_it_is_read() {
    for (name, place) in gradient_places() {
        for mode in [0, 1] {
            let g = gradient_with(2.into(), 2.into(), mode.into());
            assert!(!gradient_form_held(&place(g)), "{name} {mode}");
        }
        for mode in [2, 7] {
            let g = gradient_with(2.into(), 2.into(), mode.into());
            assert!(gradient_form_held(&place(g)), "{name} {mode}");
        }
    }
}

#[test]
fn a_gradient_count_or_mode_that_is_not_an_integer_is_held() {
    let (two, zero) = (json!(2), json!(0));
    for (name, place) in gradient_places() {
        for odd in [json!(2.5), json!(2.0), json!("2"), json!(null), json!(true)] {
            for g in [
                gradient_with(odd.clone(), two.clone(), zero.clone()),
                gradient_with(two.clone(), odd.clone(), zero.clone()),
                gradient_with(two.clone(), two.clone(), odd.clone()),
            ] {
                assert!(gradient_form_held(&place(g)), "{name} {odd}");
            }
        }
    }
}

#[test]
fn a_gradient_without_count_or_mode_fields_is_not_held() {
    for (name, place) in gradient_places() {
        assert!(!gradient_form_held(&place(json!({}))), "{name}");
    }
}

#[test]
fn a_malformed_gradient_that_is_not_read_is_not_held() {
    let bad = || gradient_with(1.into(), 9.into(), 7.into());
    for state in [0, 2] {
        for field in ["minGradient", "maxGradient"] {
            let start = json!({ "InitialModule": { "startColor": mm_with(state, field, bad()) } });
            assert!(!gradient_form_held(&start), "start {state} {field}");
            let life = json!({ "ColorModule": { "enabled": true, "gradient": mm_with(state, field, bad()) } });
            assert!(!gradient_form_held(&life), "life {state} {field}");
        }
    }
    let beside = |state: i64, field: &str| json!({ "InitialModule": { "startColor": mm_with(state, field, bad()) } });
    assert!(!gradient_form_held(&beside(1, "minGradient")));
    assert!(!gradient_form_held(&beside(4, "minGradient")));
    for (name, place) in gradient_places() {
        if name.starts_with("start") {
            continue;
        }
        let mut ps = place(bad());
        for module in ["ColorModule", "TrailModule"] {
            if ps.get(module).is_some() {
                ps[module]["enabled"] = json!(false);
            }
        }
        assert!(!gradient_form_held(&ps), "{name} module off");
    }
    assert!(!gradient_form_held(&json!({
        "ColorModule": { "gradient": mm_with(1, "maxGradient", bad()) },
        "TrailModule": { "colorOverLifetime": mm_with(1, "maxGradient", bad()) },
    })));
}

#[test]
fn a_held_gradient_form_names_gradient_form_and_a_sound_gradient_names_nothing() {
    let place = gradient_places().remove(0).1;
    let mut odd = json!({});
    story_colour_draws(
        &mut odd,
        &place(gradient_with(1.into(), 2.into(), 0.into())),
    );
    assert_eq!(needs(&odd), ["gradientForm"]);
    let mut sound = json!({});
    story_colour_draws(
        &mut sound,
        &place(gradient_with(2.into(), 2.into(), 1.into())),
    );
    assert!(needs(&sound).is_empty());
}

fn sheet_marks(patch: &Value, sys_patch: &Value) -> (bool, bool, bool, bool) {
    sheet_marks_read(patch, sys_patch, true)
}

fn sheet_marks_read(patch: &Value, sys_patch: &Value, sampled: bool) -> (bool, bool, bool, bool) {
    let mut uv = json!({
        "enabled": true, "mode": 0, "animationType": 0, "rowMode": 1, "rowIndex": 0, "timeMode": 0,
        "tilesX": 3, "tilesY": 3, "cycles": 1.0, "flipU": 0.0, "flipV": 0.0, "uvChannelMask": -1,
        "frameOverTime": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.9999 },
        "startFrame": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.9999 }
    });
    for (k, v) in patch.as_object().unwrap() {
        if v.is_null() {
            uv.as_object_mut().unwrap().remove(k);
        } else {
            uv[k] = v.clone();
        }
    }
    let mut s = json!({ "renderMode": "billboard", "blend": "additive", "sheet": { "tilesX": 3, "tilesY": 3 } });
    for (k, v) in sys_patch.as_object().unwrap() {
        if v.is_null() {
            s.as_object_mut().unwrap().remove(k);
        } else {
            s[k] = v.clone();
        }
    }
    ui_bake_holds(
        &mut s,
        &json!({ "UVModule": uv }),
        true,
        false,
        false,
        false,
        sampled,
    );
    (
        s["sheet"]["bakeCells"] == json!(true),
        held(&s, "uiSheetCell"),
        held(&s, "uiSheetForm"),
        held(&s, "uiSheetCells"),
    )
}

#[test]
fn a_ui_sheet_whose_cell_the_bake_takes_from_its_frame_index_is_marked_and_released() {
    let none = json!({});
    let released = (true, true, false, false);
    let cells = (false, false, false, true);
    let form = (false, false, true, false);
    let both = (false, false, true, true);
    let row = json!({ "sheet": { "tilesX": 4, "tilesY": 2, "row": "random" } });
    let row_uv = |extra: Value| {
        let mut p = json!({ "animationType": 1, "tilesX": 4, "tilesY": 2 });
        for (k, v) in extra.as_object().unwrap() {
            p[k] = v.clone();
        }
        p
    };
    assert_eq!(sheet_marks(&none, &none), released);
    assert_eq!(sheet_marks(&row_uv(json!({})), &row), released);
    assert_eq!(
        sheet_marks(&json!({ "tilesX": 4, "tilesY": 2 }), &none),
        (false, false, false, false)
    );
    for patch in [
        json!({ "tilesX": 1 }),
        json!({ "tilesX": 16 }),
        json!({ "tilesY": 16 }),
        json!({ "tilesX": 1, "tilesY": 5 }),
        json!({ "cycles": 0.0 }),
        json!({ "cycles": 0.5 }),
        json!({ "cycles": 16.0 }),
        json!({ "frameOverTime": { "minMaxState": 0, "scalar": 0.0 } }),
        json!({ "frameOverTime": { "minMaxState": 0, "scalar": 1.0 } }),
        json!({ "frameOverTime": { "minMaxState": 3, "minScalar": 1.0, "scalar": 1.0 } }),
        json!({ "startFrame": { "minMaxState": 0, "scalar": 1.0 } }),
        json!({ "startFrame": { "minMaxState": 3, "minScalar": 0.0, "scalar": 1.0 } }),
        json!({ "uvChannelMask": 1 }),
        json!({ "uvChannelMask": 3 }),
        json!({ "flipU": -0.0 }),
    ] {
        assert_eq!(sheet_marks(&patch, &none), released, "{patch}");
    }
    for patch in [
        json!({ "mode": null }),
        json!({ "mode": "0" }),
        json!({ "timeMode": 1 }),
        json!({ "timeMode": null }),
        json!({ "tilesX": 17 }),
        json!({ "tilesY": 17 }),
        json!({ "tilesX": 0 }),
        json!({ "tilesY": 3.5 }),
        json!({ "cycles": -0.5 }),
        json!({ "cycles": 16.5 }),
        json!({ "cycles": null }),
        json!({ "cycles": "1" }),
        json!({ "frameOverTime": { "minMaxState": 3, "minScalar": -0.01, "scalar": 0.5 } }),
        json!({ "frameOverTime": { "minMaxState": 3, "minScalar": 0.0, "scalar": 1.01 } }),
        json!({ "frameOverTime": { "minMaxState": 3, "scalar": 0.5 } }),
        json!({ "frameOverTime": { "minMaxState": 0, "scalar": 1.0001 } }),
        json!({ "frameOverTime": { "minMaxState": 0 } }),
        json!({ "startFrame": { "minMaxState": 3, "minScalar": -0.01, "scalar": 0.5 } }),
        json!({ "startFrame": { "minMaxState": 3, "minScalar": 0.0, "scalar": 1.01 } }),
        json!({ "startFrame": { "minMaxState": 3, "minScalar": "0", "scalar": 0.5 } }),
        json!({ "startFrame": { "minMaxState": 0, "scalar": -0.0001 } }),
        json!({ "flipU": 0.5 }),
        json!({ "flipU": null }),
        json!({ "flipV": 1.0 }),
        json!({ "flipV": null }),
        json!({ "uvChannelMask": 0 }),
        json!({ "uvChannelMask": 2 }),
        json!({ "uvChannelMask": -2 }),
        json!({ "uvChannelMask": null }),
    ] {
        assert_eq!(sheet_marks(&patch, &none), cells, "{patch}");
    }
    for patch in [
        json!({ "mode": 1 }),
        json!({ "animationType": 2 }),
        json!({ "frameOverTime": { "minMaxState": 1, "scalar": 0.5 } }),
        json!({ "startFrame": { "minMaxState": 2, "scalar": 0.5 } }),
    ] {
        assert_eq!(sheet_marks(&patch, &none), both, "{patch}");
    }
    for sys in [
        json!({ "flip": [1.0, 0.0] }),
        json!({ "renderMode": "mesh" }),
        json!({ "ram": {} }),
        json!({ "mainST": [1.0, 1.0, 0.0, 0.0] }),
        json!({ "sheet": null }),
    ] {
        assert_eq!(sheet_marks(&none, &sys), cells, "{sys}");
    }
    for (uv, sys) in [
        (row_uv(json!({ "rowMode": 0 })), row.clone()),
        (row_uv(json!({ "rowMode": 2 })), row.clone()),
        (row_uv(json!({ "rowMode": null })), row.clone()),
        (row_uv(json!({})), json!({ "sheet": { "row": 0 } })),
        (row_uv(json!({})), json!({ "sheet": { "tilesX": 4 } })),
    ] {
        assert_eq!(sheet_marks(&uv, &sys), form, "{uv} {sys}");
    }
}

#[test]
fn a_ui_sheet_of_one_cell_keeps_its_hold_while_one_row_or_one_column_of_two_is_released() {
    let released = (true, true, false, false);
    let form = (false, false, true, false);
    let row = json!({ "sheet": { "tilesX": 1, "tilesY": 1, "row": "random" } });
    let uv = |x: i64, y: i64| json!({ "animationType": 1, "tilesX": x, "tilesY": y });
    assert_eq!(sheet_marks(&uv(1, 1), &row), form);
    assert_eq!(sheet_marks(&uv(1, 2), &row), released);
    assert_eq!(sheet_marks(&uv(2, 1), &row), released);
    assert_eq!(
        sheet_marks(&json!({ "tilesX": 1, "tilesY": 1 }), &json!({})),
        (false, false, false, false)
    );
}

#[test]
fn a_ui_sheet_the_head_program_or_wrap_reads_otherwise_than_the_sprite_keeps_its_hold() {
    let row = json!({ "sheet": { "tilesX": 4, "tilesY": 2, "row": "random" } });
    let row_uv = json!({ "animationType": 1, "tilesX": 4, "tilesY": 2 });
    assert_eq!(
        sheet_marks_read(&json!({}), &json!({}), false),
        (false, false, false, true)
    );
    assert_eq!(
        sheet_marks_read(&row_uv, &row, false),
        (false, false, true, false)
    );
    let program = Some(UI_SPRITE_PROGRAM);
    for wrap in [json!([1, 0, 0]), json!([1, 1, 1]), json!([0, 0, 0])] {
        assert!(ui_sheet_sampled(program, Some(&wrap)), "{wrap}");
    }
    for wrap in [
        json!([1, 0, 1]),
        json!([1, 1, 0]),
        json!([1, 2, 2]),
        json!([1, 3, 3]),
        json!([1, 0]),
        json!([1, "0", "0"]),
        json!([1, 0.0, 0.0]),
        json!(null),
    ] {
        assert!(!ui_sheet_sampled(program, Some(&wrap)), "{wrap}");
    }
    assert!(!ui_sheet_sampled(program, None));
    for shader in [
        None,
        Some("Torappu/Particles/AlphaBlend"),
        Some("Torappu/UI/AlphaBlendZWrite"),
        Some("Torappu/UI/UI-Fx-Common"),
        Some("Particles/Standard Unlit"),
    ] {
        assert!(
            !ui_sheet_sampled(shader, Some(&json!([1, 0, 0]))),
            "{shader:?}"
        );
    }
}

fn head_mat(tint: Value) -> Value {
    json!({
        "_shaderName": UI_SPRITE_PROGRAM,
        "m_SavedProperties": {
            "m_Colors": { "_TintColor": tint },
            "m_Floats": { "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0 },
        },
    })
}

fn plain_head() -> Value {
    json!({ "tex": 0, "blend": "normal", "renderMode": "billboard" })
}

#[test]
fn a_ui_head_on_the_sprite_program_with_a_neutral_tint_draws_plain_in_its_materials_blend() {
    let m = head_mat(json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 }));
    let run = |mut s: Value, blend: Option<[i64; 2]>| {
        ui_head_holds(&mut s, Some(&m), blend, Some(&json!([1, 1, 1])));
        s
    };
    let s = run(plain_head(), Some([5, 1]));
    assert_eq!(s["blend"], "additive");
    assert!(held(&s, "uiHeadBlend") && !held(&s, "uiAlphaBlend"));
    assert!(s.get("uiHeadPort").is_none());
    let mut lit = plain_head();
    lit["blend"] = json!("additive");
    let s = run(lit, Some([5, 10]));
    assert_eq!(s["blend"], "normal");
    assert!(held(&s, "uiHeadBlend") && !held(&s, "uiAlphaBlend"));
    for blend in [
        Some([1, 10]),
        Some([5, 0]),
        Some([1, 1]),
        Some([5, 5]),
        None,
    ] {
        let s = run(plain_head(), blend);
        assert!(
            held(&s, "uiAlphaBlend") && !held(&s, "uiHeadBlend"),
            "{blend:?}"
        );
        assert_eq!(s["blend"], "normal", "{blend:?}");
    }
    let off = run(json!({ "tex": null, "blend": "normal" }), Some([5, 1]));
    assert!(needs(&off).is_empty() && off["blend"] == "normal");
}

#[test]
fn a_ui_head_on_the_sprite_program_whose_pass_state_keywords_or_alpha_split_the_reader_does_not_draw_is_held()
 {
    let neutral = json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 });
    let outcome = |patch: &dyn Fn(&mut Value), mut s: Value| {
        let mut m = head_mat(neutral.clone());
        patch(&mut m);
        ui_head_holds(&mut s, Some(&m), Some([5, 10]), Some(&json!([1, 1, 1])));
        (
            held(&s, "uiHeadBlend"),
            held(&s, "uiAlphaBlend"),
            s["uiHeadPort"] == true,
        )
    };
    let plain = (true, false, false);
    let alpha = (false, true, false);
    let port = (false, true, true);
    assert_eq!(outcome(&|_: &mut Value| {}, plain_head()), plain);
    for (k, v) in [
        ("_ColorMask", 14.0),
        ("_StencilComp", 3.0),
        ("_StencilOp", 2.0),
    ] {
        let set = |m: &mut Value| m["m_SavedProperties"]["m_Floats"][k] = json!(v);
        assert_eq!(outcome(&set, plain_head()), alpha, "{k}");
        let gone = |m: &mut Value| {
            m["m_SavedProperties"]["m_Floats"]
                .as_object_mut()
                .unwrap()
                .remove(k);
        };
        assert_eq!(outcome(&gone, plain_head()), alpha, "{k} missing");
    }
    let keyed = |m: &mut Value| m["m_ValidKeywords"] = json!(["UNITY_UI_CLIP_RECT"]);
    assert_eq!(outcome(&keyed, plain_head()), alpha);
    let unkeyed = |m: &mut Value| m["m_ValidKeywords"] = json!([]);
    assert_eq!(outcome(&unkeyed, plain_head()), plain);
    let legacy = |m: &mut Value| m["m_ShaderKeywords"] = json!("UNITY_UI_ALPHACLIP");
    assert_eq!(outcome(&legacy, plain_head()), alpha);
    let blank = |m: &mut Value| m["m_ShaderKeywords"] = json!(" ");
    assert_eq!(outcome(&blank, plain_head()), plain);
    let split = |pid: i64| {
        move |m: &mut Value| {
            m["m_SavedProperties"]["m_TexEnvs"] =
                json!({ "_AlphaTex": { "m_Texture": { "m_FileID": 0, "m_PathID": pid } } });
        }
    };
    assert_eq!(outcome(&split(5), plain_head()), alpha);
    assert_eq!(outcome(&split(0), plain_head()), plain);
    for k in ["colorCurve", "ram", "vertexDissolve"] {
        let mut s = plain_head();
        s[k] = json!({ "tex": 1 });
        assert_eq!(outcome(&|_: &mut Value| {}, s), alpha, "{k}");
    }
    for (mode, want) in [("stretch", plain), ("mesh", alpha), ("none", alpha)] {
        let mut s = plain_head();
        s["renderMode"] = json!(mode);
        assert_eq!(outcome(&|_: &mut Value| {}, s), want, "{mode}");
    }
    for k in ["tint", "abTint", "mainST"] {
        let mut s = plain_head();
        s[k] = json!([1.0, 1.0, 0.0, 0.0]);
        assert_eq!(outcome(&|_: &mut Value| {}, s), port, "{k}");
    }
}

#[test]
fn a_tinted_ui_head_on_the_sprite_program_is_marked_for_the_prefabs_port_where_its_sampler_and_quads_allow()
 {
    let tint = json!({ "r": 0.411, "g": 0.411, "b": 0.411, "a": 1.0 });
    let run = |mut s: Value, sampler: Value, tint: &Value| {
        ui_head_holds(
            &mut s,
            Some(&head_mat(tint.clone())),
            Some([5, 1]),
            Some(&sampler),
        );
        s
    };
    let marked = |s: &Value| s["uiHeadPort"] == true && held(s, "uiAlphaBlend");
    let s = run(plain_head(), json!([1, 1, 1]), &tint);
    assert!(marked(&s) && !held(&s, "uiHeadBlend"));
    assert_eq!(s["blend"], "additive");
    for sampler in [json!([1, 0, 0]), json!([2, 1, 1])] {
        assert!(
            marked(&run(plain_head(), sampler.clone(), &tint)),
            "{sampler}"
        );
    }
    for sampler in [
        json!([0, 1, 1]),
        json!([3, 1, 1]),
        json!([1, 0, 1]),
        json!([1, 1, 0]),
        json!([1, 2, 2]),
        json!([1, 3, 3]),
        json!([1, 1]),
        json!(null),
    ] {
        let s = run(plain_head(), sampler.clone(), &tint);
        assert!(
            s.get("uiHeadPort").is_none() && held(&s, "uiAlphaBlend"),
            "{sampler}"
        );
    }
    for mode in ["mesh", "none"] {
        let mut s = plain_head();
        s["renderMode"] = json!(mode);
        assert!(!marked(&run(s, json!([1, 1, 1]), &tint)), "{mode}");
    }
    let mut stretched = plain_head();
    stretched["renderMode"] = json!("stretch");
    assert!(marked(&run(stretched, json!([1, 1, 1]), &tint)));
    let mut trailed = plain_head();
    trailed["trail"] = json!({ "mode": "particles" });
    assert!(!marked(&run(trailed, json!([1, 1, 1]), &tint)));
    let half = json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 0.5 });
    assert!(marked(&run(plain_head(), json!([1, 1, 1]), &half)));
    for partial in [json!({ "r": 0.5, "g": 0.5, "b": 0.5 }), json!(null)] {
        assert!(
            !marked(&run(plain_head(), json!([1, 1, 1]), &partial)),
            "{partial}"
        );
    }
}

#[test]
fn a_ui_head_one_single_precision_step_off_the_neutral_tint_takes_the_port_not_the_plain_sprite() {
    let step = |v: f32, by: i32| f64::from(f32::from_bits(v.to_bits().wrapping_add_signed(by)));
    let (up, down, below_one) = (step(0.5, 1), step(0.5, -1), step(1.0, -1));
    assert!(up > 0.5 && down < 0.5 && below_one < 1.0);
    let route = |tint: Value| {
        let mut s = plain_head();
        ui_head_holds(
            &mut s,
            Some(&head_mat(tint)),
            Some([5, 10]),
            Some(&json!([1, 1, 1])),
        );
        (held(&s, "uiHeadBlend"), s["uiHeadPort"] == true)
    };
    assert_eq!(
        route(json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 })),
        (true, false)
    );
    for k in ["r", "g", "b"] {
        for v in [up, down] {
            let mut tint = json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 });
            tint[k] = json!(v);
            assert_eq!(route(tint), (false, true), "{k} {v}");
        }
    }
    assert_eq!(
        route(json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": below_one })),
        (false, true)
    );
}

#[test]
fn a_ui_head_whose_texture_has_more_than_one_mip_level_or_an_unread_count_is_held_on_every_route() {
    let neutral = json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 });
    let tint = json!({ "r": 0.411, "g": 0.411, "b": 0.411, "a": 1.0 });
    let run = |m: &Value, sampler: Value| {
        let mut s = plain_head();
        ui_head_holds(&mut s, Some(m), Some([5, 10]), Some(&sampler));
        s
    };
    for m in [head_mat(neutral.clone()), head_mat(tint.clone())] {
        for sampler in [json!([1, 1, 1]), json!([1, 1, 1, 1])] {
            assert!(
                !held(&run(&m, sampler.clone()), "uiTextureMips"),
                "{sampler}"
            );
        }
        for sampler in [
            json!([1, 1, 1, 2]),
            json!([1, 1, 1, 7]),
            json!([1, 1, 1, null]),
            json!([1, 1, 1, 1.5]),
        ] {
            assert!(
                held(&run(&m, sampler.clone()), "uiTextureMips"),
                "{sampler}"
            );
        }
    }
    let other = run(
        &json!({ "_shaderName": "Torappu/UI/Disturb(CustomData)" }),
        json!([1, 1, 1, 7]),
    );
    assert!(held(&other, "uiTextureMips") && held(&other, "uiHeadProgram"));
    let mut off = json!({ "tex": null });
    ui_head_holds(
        &mut off,
        Some(&head_mat(neutral)),
        Some([5, 10]),
        Some(&json!([1, 1, 1, 7])),
    );
    assert!(needs(&off).is_empty());
}

#[test]
fn a_ui_head_on_any_other_program_or_none_is_held_naming_it() {
    let run = |m: Option<&Value>| {
        let mut s = plain_head();
        ui_head_holds(&mut s, m, Some([5, 10]), Some(&json!([1, 1, 1])));
        s
    };
    for shader in [
        "Torappu/UI/Disturb(CustomData)",
        "Torappu/UI/BlendMode/AdvanceUnityBlend",
        "Torappu/UI/Disturb/DisturbDissolve-CustomDirection",
        "Torappu/UI/UI-Fx-Common",
        "Torappu/UI/AlphaBlendZWrite",
        "Torappu/Particles/AlphaBlend",
    ] {
        let s = run(Some(&json!({ "_shaderName": shader })));
        assert!(
            held(&s, "uiHeadProgram") && !held(&s, "uiAlphaBlend") && !held(&s, "uiHeadBlend"),
            "{shader}"
        );
        assert_eq!(s["uiHeadProgram"], shader);
        assert_eq!(s["blend"], "normal");
    }
    for m in [None, Some(json!({}))] {
        let s = run(m.as_ref());
        assert!(held(&s, "uiHeadProgram"));
        assert_eq!(s["uiHeadProgram"], "");
    }
    let mut off = json!({ "tex": null });
    ui_head_holds(
        &mut off,
        Some(&json!({ "_shaderName": "Torappu/UI/UI-Fx-Common" })),
        None,
        None,
    );
    assert!(needs(&off).is_empty() && off.get("uiHeadProgram").is_none());
}

#[test]
fn a_ui_renderer_asking_for_streams_past_position_normal_colour_and_uv_is_held_by_the_bake() {
    let r = |custom: Value, streams: Value| {
        ui_vertex_streams(
            &json!({ "m_UseCustomVertexStreams": custom, "m_VertexStreams": streams }),
        )
    };
    assert!(!ui_vertex_streams(&json!({})));
    assert!(!r(json!(false), json!([0, 1, 3, 4, 31, 32, 33, 34])));
    assert!(!r(json!(0), json!([8])));
    assert!(!r(json!(true), json!([0, 1, 3, 4])));
    assert!(!r(json!(1), json!([0, 3, 4])));
    assert!(r(json!(true), json!([0, 1, 3, 4, 31, 32, 33, 34])));
    assert!(r(json!(1), json!([0, 1, 3, 4, 5])));
    assert!(r(json!(true), json!([0, 1, 2, 3, 4])));
    assert!(r(json!(true), json!([0, 1, 3, 4, 8])));
    assert!(r(json!(true), json!(["0"])));
    assert!(r(json!(true), json!(null)));
}

#[test]
fn a_ui_head_whose_start_colour_passes_what_the_byte_target_holds_is_held_on_both_routes() {
    let edge: f64 = 1.0 + 1.5 / 255.0;
    let above = f64::from_bits(edge.to_bits() + 1);
    let rgba = |r: f64, a: f64| json!({ "r": r, "g": 1.0, "b": 1.0, "a": a });
    let starts = |c: Value| {
        [
            json!({ "mode": "color", "r": c["r"], "g": c["g"], "b": c["b"], "a": c["a"] }),
            json!({ "mode": "twoColors", "min": rgba(1.0, 1.0), "max": c.clone() }),
            json!({ "mode": "twoColors", "min": c.clone(), "max": rgba(1.0, 1.0) }),
            json!({ "mode": "gradient", "stops": [rgba(1.0, 1.0), c.clone()] }),
            json!({ "mode": "gradient", "stops": [c.clone(), rgba(1.0, 1.0)] }),
            json!({ "mode": "gradient", "stops": [rgba(1.0, 1.0), c, rgba(0.5, 1.0)] }),
        ]
    };
    let neutral = json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 });
    let tinted = json!({ "r": 0.411, "g": 0.411, "b": 0.411, "a": 1.0 });
    let run = |tint: &Value, start: Value| {
        let mut s = plain_head();
        s["startColor"] = start;
        ui_head_holds(
            &mut s,
            Some(&head_mat(tint.clone())),
            Some([5, 10]),
            Some(&json!([1, 1, 1])),
        );
        s
    };
    for (tint, route, port) in [
        (&neutral, "uiHeadBlend", false),
        (&tinted, "uiAlphaBlend", true),
    ] {
        for c in [
            rgba(1.0, 1.0),
            rgba(edge, 1.0),
            rgba(0.2, 1.0),
            rgba(1.0, edge),
        ] {
            for start in starts(c) {
                let s = run(tint, start.clone());
                assert!(held(&s, route) && !held(&s, "uiStartHdr"), "{start}");
                assert_eq!(s["uiHeadPort"] == true, port, "{start}");
            }
        }
        for c in [
            rgba(above, 1.0),
            rgba(2.0, 1.0),
            rgba(1.0, above),
            rgba(1.0, 4.0),
        ] {
            for start in starts(c) {
                let s = run(tint, start.clone());
                assert!(held(&s, route) && held(&s, "uiStartHdr"), "{start}");
                assert_eq!(s["uiHeadPort"] == true, port, "{start}");
            }
        }
    }
    let mut none = plain_head();
    ui_head_holds(
        &mut none,
        Some(&head_mat(neutral.clone())),
        Some([5, 10]),
        Some(&json!([1, 1, 1])),
    );
    assert!(!held(&none, "uiStartHdr"), "no start colour");
    let mut off = json!({ "tex": null, "startColor": rgba(2.0, 1.0) });
    ui_head_holds(&mut off, Some(&head_mat(neutral)), Some([5, 10]), None);
    assert!(
        needs(&off).is_empty(),
        "a head with no texture is not judged"
    );
}

#[test]
fn start_colour_threshold_is_one_and_a_half_bytes_past_one_like_the_readers_hdr_sprite() {
    let edge: f64 = 1.0 + 1.5 / 255.0;
    let above = f64::from_bits(edge.to_bits() + 1);
    for (k, form) in ["r", "g", "b", "a"]
        .iter()
        .zip(["color", "twoColors", "gradient", "color"])
    {
        let start = |v: f64| {
            let mut c = json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 });
            c[*k] = json!(v);
            let one = json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 });
            let colour = match form {
                "twoColors" => json!({ "mode": "twoColors", "min": c, "max": one }),
                "gradient" => json!({ "mode": "gradient", "stops": [c, one] }),
                _ => {
                    c["mode"] = json!("color");
                    c
                }
            };
            json!({ "startColor": colour })
        };
        assert!(!hdr_start_colour(&start(edge)), "{k} {form} at the edge");
        assert!(hdr_start_colour(&start(above)), "{k} {form} above the edge");
    }
}
