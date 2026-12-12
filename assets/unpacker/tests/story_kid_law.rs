use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    EngineTrs, settle_noise_law, stage_law_basis, stage_law_speed, stage_law_words, story_depth,
};

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": v })
}

fn curve() -> Value {
    json!({
        "minMaxState": 1,
        "scalar": 1.0,
        "minScalar": 1.0,
        "maxCurve": { "m_Curve": [
            { "time": 0.0, "value": 1.0, "inSlope": -1.935_152, "outSlope": -1.935_152, "weightedMode": 0 },
            { "time": 1.0, "value": 0.296_294_4, "inSlope": -0.059_536, "outSlope": -0.059_536, "weightedMode": 0 },
        ] },
        "minCurve": { "m_Curve": [] },
    })
}

/// slashscreen ctrl_01 as serialized: Local, no shape, start speed 0, Velocity over Lifetime (140, 0, 0) Local, Limit Velocity 5 with dampen 0.1.
fn ctrl() -> Value {
    json!({
        "moveWithTransform": 0,
        "autoRandomSeed": true,
        "randomSeed": 0,
        "InitialModule": { "startSpeed": constant(0.0), "gravityModifier": constant(0.0) },
        "ShapeModule": { "enabled": false },
        "NoiseModule": { "enabled": false },
        "VelocityModule": {
            "enabled": true,
            "inWorldSpace": false,
            "x": constant(140.0),
            "y": constant(0.0),
            "z": constant(0.0),
            "orbitalX": constant(0.0),
            "orbitalY": constant(0.0),
            "orbitalZ": constant(0.0),
            "orbitalOffsetX": constant(0.0),
            "orbitalOffsetY": constant(0.0),
            "orbitalOffsetZ": constant(0.0),
            "radial": constant(0.0),
            "speedModifier": constant(1.0),
        },
        "ClampVelocityModule": {
            "enabled": true,
            "separateAxis": false,
            "inWorldSpace": false,
            "dampen": 0.1,
            "magnitude": constant(5.0),
            "drag": constant(0.0),
            "multiplyDragByParticleSize": true,
            "multiplyDragByParticleVelocity": true,
        },
    })
}

/// arrow 01 as serialized: start speed 65, no Velocity module, Limit Velocity on a two-key curve.
fn arrow() -> Value {
    let mut ps = ctrl();
    ps["InitialModule"]["startSpeed"] = constant(65.0);
    ps["VelocityModule"]["enabled"] = json!(false);
    ps["ClampVelocityModule"]["magnitude"] = curve();
    ps
}

fn depth_of(ps: &Value) -> Value {
    let mut sys = json!({ "name": "arrow 01", "renderMode": "mesh" });
    story_depth(&mut sys, ps, 56.25);
    sys
}

fn needs(sys: &Value) -> Vec<&str> {
    sys["storyNeeds"]
        .as_array()
        .map(|l| l.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default()
}

fn rider(world: bool) -> Value {
    json!({ "name": "dot 01", "subId": 7, "subEmitterOf": "arrow 01", "depth": { "law": { "seed": null, "wide": { "world": world } } } })
}

fn settled(parent: Value, kid: Value) -> Value {
    let mut meta = json!({ "systems": [parent, kid] });
    settle_noise_law(&mut meta);
    meta["systems"][0].take()
}

#[test]
fn a_plain_local_parent_carries_the_wide_block_with_no_noise_and_its_start_speed_word() {
    let sys = depth_of(&ctrl());
    let law = &sys["depth"]["kidLaw"];
    assert!(sys["depth"].get("law").is_none());
    assert_eq!(law["seed"], Value::Null);
    assert_eq!(law["wide"]["start"], json!(0.0));
    assert_eq!(law["wide"]["noise"], Value::Null);
    assert_eq!(law["wide"]["world"], json!(false));
    assert_eq!(law["wide"]["gravity"], Value::Null);
    assert_eq!(law["wide"]["force"], Value::Null);
    assert_eq!(
        law["wide"]["velocity"],
        json!([["const", 140.0], ["const", 0.0], ["const", 0.0]])
    );
    assert_eq!(
        law["wide"]["limit"],
        json!({ "magnitude": ["const", 5.0], "dampen": 0.1 })
    );
    let a = depth_of(&arrow());
    assert_eq!(a["depth"]["kidLaw"]["wide"]["start"], json!(65.0));
    assert_eq!(a["depth"]["kidLaw"]["wide"]["velocity"], Value::Null);
    assert_eq!(
        a["depth"]["kidLaw"]["wide"]["limit"]["magnitude"][0],
        json!("curve")
    );
}

#[test]
fn the_basis_and_the_engine_words_land_in_the_waiting_block() {
    let mut sys = depth_of(&arrow());
    stage_law_basis(
        &mut sys,
        [[56.25, 0.0, 0.0], [0.0, 7.03, 0.0], [0.0, 0.0, 56.25]],
    );
    stage_law_words(
        &mut sys,
        &[([0.0; 3], [0.0, 0.0, 0.0, 1.0], [100.0, 12.5, 100.0])],
        0,
    );
    let wide = &sys["depth"]["kidLaw"]["wide"];
    assert_eq!(wide["basis"].as_array().map(Vec::len), Some(9));
    let word = |k: usize| wide["words"]["l2w"][k].as_f64().unwrap_or(f64::NAN);
    assert!((word(0) - 1.0).abs() < 1e-6 && (word(4) - 0.125).abs() < 1e-6);
}

/// The place word the Birth record adds (transform block +0x6c), as xform9 gives it for each real parent's chain under the story canvas (bZ5/out/place5.json).
#[test]
fn a_kid_law_block_carries_the_place_word_of_each_real_parent_and_a_noise_block_does_not() {
    let id = [0.0, 0.0, 0.0, 1.0];
    let one = [1.0; 3];
    let parents: [(Value, Vec<EngineTrs>, i64, [u32; 3]); 3] = [
        (
            ctrl(),
            vec![
                ([0.0; 3], [-0.0, -0.0, -0.0, 1.0], one),
                (
                    [-882.0, 413.0, 0.035_091_937],
                    [-0.0, -0.0, -0.222_272_04, 0.974_984_7],
                    [0.999_773_4, 0.999_773_4, 0.999_773_3],
                ),
                ([0.0; 3], [-0.0, -0.0, 0.049_701_6, 0.998_764_16], one),
                ([0.0; 3], id, one),
                ([0.0, -0.0, 0.0], id, one),
                ([0.0; 3], id, one),
            ],
            1,
            [0xc112_fbb6, 0x404e_f8eb, 0x42b4_002e],
        ),
        (
            arrow(),
            vec![
                (
                    [-709.061_65, 366.0, 332.145_66],
                    [0.114_998_34, 0.824_250_04, -0.180_858_58, 0.524_096_8],
                    [100.0, 12.500_002, 99.999_98],
                ),
                ([0.0; 3], id, one),
                ([0.0; 3], id, one),
                ([0.0; 3], id, one),
            ],
            0,
            [0xc0e2_e654, 0x406a_3d70, 0x42ba_a496],
        ),
        (
            arrow(),
            vec![
                (
                    [-424.544_34, -692.296_2, 0.0],
                    [-0.645_342_4, -0.289_021_28, -0.645_342_3, 0.289_021_4],
                    [100.000_02, 23.368_752, 148.250_02],
                ),
                ([0.0; 3], id, one),
                ([0.0; 3], id, one),
                ([0.0; 3], id, one),
            ],
            0,
            [0xc087_daac, 0xc0dd_88e7, 0x42b4_0000],
        ),
    ];
    for (ps, chain, scaling, want) in parents {
        let mut sys = depth_of(&ps);
        stage_law_words(&mut sys, &chain, scaling);
        let pos = &sys["depth"]["kidLaw"]["wide"]["words"]["pos"];
        let got: Vec<u32> = (0..3)
            .map(|k| (pos[k].as_f64().unwrap_or(f64::NAN) as f32).to_bits())
            .collect();
        assert_eq!(got, want);
    }
    let mut noisy =
        json!({ "depth": { "law": { "seed": null, "wide": { "world": false, "start": null } } } });
    stage_law_words(&mut noisy, &[([1.0, 2.0, 3.0], id, one)], 0);
    assert!(noisy["depth"]["law"]["wide"]["words"]["l2w"].is_array());
    assert!(noisy["depth"]["law"]["wide"]["words"].get("pos").is_none());
}

/// The real kids' start speeds as serialized (arrow star01 0 to 0.2, dot 01 0.1): the words land bit for bit beside the rotation words, and nowhere else.
#[test]
fn a_block_with_rotation_words_carries_the_start_speed_words_and_no_other_block_does() {
    let one = [1.0; 3];
    let chain = [([0.0; 3], [0.0, 0.0, 0.0, 1.0], one)];
    let block = |world: bool| json!({ "depth": { "law": { "seed": null, "wide": { "world": world, "start": null } } } });
    let two = json!({ "InitialModule": { "startSpeed": { "minMaxState": 3, "scalar": f64::from(0.2_f32), "minScalar": 0.0 } } });
    let mut sys = block(true);
    stage_law_words(&mut sys, &chain, 1);
    stage_law_speed(&mut sys, &two);
    let sp = &sys["depth"]["law"]["wide"]["words"]["speed"];
    assert_eq!(sp[0], "two");
    assert_eq!(
        (sp[2].as_f64().unwrap_or(f64::NAN) as f32).to_bits(),
        0x3e4c_cccd
    );
    assert_eq!(sp[1].as_f64(), Some(0.0));
    let one_speed = json!({ "InitialModule": { "startSpeed": constant(f64::from(0.1_f32)) } });
    let mut sys = block(true);
    stage_law_words(&mut sys, &chain, 1);
    stage_law_speed(&mut sys, &one_speed);
    let sp = &sys["depth"]["law"]["wide"]["words"]["speed"];
    assert_eq!(sp[0], "const");
    assert_eq!(
        (sp[1].as_f64().unwrap_or(f64::NAN) as f32).to_bits(),
        0x3dcc_cccd
    );
    let curved = json!({ "InitialModule": { "startSpeed": curve() } });
    let mut sys = block(true);
    stage_law_words(&mut sys, &chain, 1);
    stage_law_speed(&mut sys, &curved);
    assert!(sys["depth"]["law"]["wide"]["words"].get("speed").is_none());
    for (world, scaling) in [(true, 0), (false, 1)] {
        let mut other = block(world);
        stage_law_words(&mut other, &chain, scaling);
        stage_law_speed(&mut other, &two);
        assert!(
            other["depth"]["law"]["wide"]["words"]
                .get("speed")
                .is_none()
        );
    }
}

/// The four real World law kids' own local rotation words, serialized (bE5/out/kidfull.json): state +0x10c turns the shape by them.
#[test]
fn a_world_block_under_local_scaling_carries_its_node_rotation_words_and_no_other_block_does() {
    let one = [1.0; 3];
    let kids: [[u32; 4]; 4] = [
        [0xb33f_fffc, 0xbf38_575b, 0x32ff_fffa, 0x3f31_a2a5],
        [0x8000_0000, 0x3e5e_812a, 0x8000_0000, 0x3f79_e229],
        [0x30de_812a, 0x3e5e_812a, 0x31f9_e229, 0x3f79_e229],
        [0x3e01_5ac4, 0x3e35_0a65, 0x3f11_4583, 0x3f4b_5138],
    ];
    let block = |world: bool| json!({ "depth": { "law": { "seed": null, "wide": { "world": world, "start": null } } } });
    for q in kids {
        let rot = q.map(f32::from_bits);
        let chain = [
            ([0.5, -2.0, 7.0], rot, one),
            ([0.0; 3], [0.0, 0.0, 0.3, 0.953_939_2], one),
        ];
        let mut sys = block(true);
        stage_law_words(&mut sys, &chain, 1);
        let got: Vec<u32> = (0..4)
            .map(|k| {
                (sys["depth"]["law"]["wide"]["words"]["rot"][k]
                    .as_f64()
                    .unwrap_or(f64::NAN) as f32)
                    .to_bits()
            })
            .collect();
        assert_eq!(got, q);
        let mut hier = block(true);
        stage_law_words(&mut hier, &chain, 0);
        assert!(hier["depth"]["law"]["wide"]["words"].get("rot").is_none());
        let mut local = block(false);
        stage_law_words(&mut local, &chain, 1);
        assert!(local["depth"]["law"]["wide"]["words"].get("rot").is_none());
    }
}

#[test]
fn settle_keeps_the_block_only_on_a_parent_whose_child_rides_the_law_in_world_space() {
    let mut parent = depth_of(&arrow());
    parent["subLinks"] = json!([{ "child": "dot 01", "childId": 7, "type": "birth" }]);
    parent["subEmitterOf"] = Value::Null;
    let on = settled(parent.clone(), rider(true));
    assert!(on["depth"].get("kidLaw").is_none());
    assert_eq!(on["depth"]["law"]["wide"]["start"], json!(65.0));
    assert!(needs(&on).contains(&"kidLaw"));
    for kid in [
        rider(false),
        json!({ "name": "dot 01", "subId": 7, "depth": {} }),
        json!({ "name": "x", "subId": 8, "depth": { "law": { "wide": { "world": true } } } }),
    ] {
        let off = settled(parent.clone(), kid);
        assert!(off["depth"].get("kidLaw").is_none());
        assert!(off["depth"].get("law").is_none());
        assert!(!needs(&off).contains(&"kidLaw"));
    }
    for (key, value) in [
        ("uiNode", json!(3)),
        ("subEmitterOf", json!("top")),
        ("culling", json!({ "anim": {} })),
    ] {
        let mut p = parent.clone();
        p[key] = value;
        let off = settled(p, rider(true));
        assert!(off["depth"].get("law").is_none(), "{key}");
        assert!(off["depth"].get("kidLaw").is_none(), "{key}");
    }
}

#[test]
fn every_form_the_start_word_or_the_wide_law_was_not_run_over_keeps_the_block_off() {
    let cases = [
        ("/ShapeModule", json!({ "enabled": true })),
        (
            "/NoiseModule",
            json!({ "enabled": true, "strength": constant(1.0) }),
        ),
        ("/moveWithTransform", json!(1)),
        (
            "/InitialModule/startSpeed",
            json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": 1.0 }),
        ),
        ("/InitialModule/startSpeed", curve()),
        ("/InitialModule/gravityModifier", constant(0.5)),
        (
            "/ForceModule",
            json!({ "enabled": true, "x": constant(1.0), "y": constant(0.0), "z": constant(0.0) }),
        ),
        ("/VelocityModule/inWorldSpace", json!(true)),
        ("/VelocityModule/orbitalZ", constant(1.0)),
        ("/VelocityModule/speedModifier", constant(2.0)),
        ("/ClampVelocityModule/inWorldSpace", json!(true)),
        ("/ClampVelocityModule/separateAxis", json!(true)),
        ("/ClampVelocityModule/drag", constant(0.3)),
        ("/CollisionModule", json!({ "enabled": true })),
    ];
    assert!(depth_of(&ctrl())["depth"]["kidLaw"].is_object());
    for (path, value) in cases {
        let mut ps = ctrl();
        if let Some(slot) = ps.pointer_mut(path) {
            *slot = value;
        } else {
            ps[&path[1..]] = value;
        }
        assert!(depth_of(&ps)["depth"].get("kidLaw").is_none(), "{path}");
    }
}
