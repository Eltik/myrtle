use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    EngineTrs, Summary, engine_words, hold_and_count, settle_noise_law, stage_law_basis,
    stage_law_words, story_depth,
};

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": v })
}

fn two(lo: f64, hi: f64) -> Value {
    json!({ "minMaxState": 3, "scalar": hi, "minScalar": lo })
}

fn key(time: f64, value: f64, slope: f64, weighted: i64) -> Value {
    json!({ "time": time, "value": value, "inSlope": slope, "outSlope": slope, "weightedMode": weighted })
}

fn curve(scalar: f64, weighted: i64) -> Value {
    json!({
        "minMaxState": 1,
        "scalar": scalar,
        "minScalar": 0.0,
        "maxCurve": { "m_Curve": [key(0.0, 1.0, -2.0, weighted), key(1.0, 0.0, 0.0, weighted)] },
        "minCurve": { "m_Curve": [] },
    })
}

fn two_curves(scalar: f64) -> Value {
    let mut c = curve(scalar, 0);
    c["minMaxState"] = json!(2);
    c["minCurve"] = json!({ "m_Curve": [key(0.0, 0.5, 0.0, 0), key(1.0, 0.0, 0.0, 0)] });
    c
}

/// A Local system in every form the law covers: High quality noise on one constant strength with damping, one octave and a constant scroll speed; Velocity over Lifetime between two constants on y; Limit Velocity on a magnitude curve with no drag.
fn covered() -> Value {
    json!({
        "moveWithTransform": 0,
        "autoRandomSeed": true,
        "randomSeed": 12,
        "InitialModule": { "startSpeed": constant(1.0), "gravityModifier": constant(0.0) },
        "NoiseModule": {
            "enabled": true,
            "quality": 2,
            "separateAxes": false,
            "damping": true,
            "remapEnabled": false,
            "octaves": 1,
            "octaveMultiplier": 0.5,
            "octaveScale": 2.0,
            "frequency": 0.4,
            "strength": constant(0.5),
            "strengthY": constant(1.0),
            "strengthZ": constant(1.0),
            "scrollSpeed": constant(0.25),
            "positionAmount": constant(1.0),
            "rotationAmount": constant(0.0),
            "sizeAmount": constant(0.0),
        },
        "VelocityModule": {
            "enabled": true,
            "inWorldSpace": false,
            "x": constant(0.0),
            "y": two(0.25, 0.5),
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
            "magnitude": curve(2.0, 0),
            "drag": constant(0.0),
            "multiplyDragByParticleSize": true,
            "multiplyDragByParticleVelocity": true,
            "x": constant(1.0),
            "y": constant(1.0),
            "z": constant(1.0),
        },
    })
}

fn depth_of(ps: &Value) -> Value {
    let mut sys = json!({ "name": "dust", "renderMode": "billboard" });
    story_depth(&mut sys, ps, 100.0);
    sys
}

fn needs(sys: &Value) -> Vec<String> {
    sys["storyNeeds"]
        .as_array()
        .map(|l| {
            l.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default()
}

fn has(sys: &Value, need: &str) -> bool {
    needs(sys).iter().any(|n| n == need)
}

fn settled(sys: Value) -> Value {
    let mut meta = json!({ "systems": [sys] });
    settle_noise_law(&mut meta);
    meta["systems"][0].take()
}

fn forms_of(sys: &Value) -> Vec<String> {
    sys["depth"]["noiseForms"]
        .as_array()
        .map(|l| {
            l.iter()
                .filter_map(Value::as_str)
                .map(String::from)
                .collect()
        })
        .unwrap_or_default()
}

#[test]
fn a_system_in_the_covered_forms_carries_the_raw_modules_and_needs_the_law() {
    let sys = depth_of(&covered());
    assert_eq!(
        sys["depth"]["law"],
        json!({
            "seed": null,
            "gravity": null,
            "velocity": { "lin": [[0.0, 0.0], [0.25, 0.5], [0.0, 0.0]], "orbital": [0.0, 0.0, 0.0], "offset": [0.0, 0.0, 0.0], "radial": 0.0 },
            "noise": {
                "frequency": 0.4,
                "damping": true,
                "octaves": 1,
                "octaveScale": 2.0,
                "octaveMultiplier": 0.5,
                "strength": ["const", 0.5],
                "positionAmount": ["const", 1.0],
                "scrollSpeed": ["const", 0.25],
            },
            "limit": {
                "magnitude": ["curve", 2.0, [[0.0, 1.0, -2.0, -2.0], [1.0, 0.0, 0.0, 0.0]]],
                "dampen": 0.1,
                "drag": 0.0,
                "byArea": true,
                "bySpeed": true,
            },
        })
    );
    assert!(sys["depth"].get("noiseForms").is_none());
    let sys = settled(sys);
    assert!(sys["depth"]["law"].is_object());
    assert!(sys["depth"].get("noiseForms").is_none());
    assert!(has(&sys, "noiseLaw"));
    assert!(!has(&sys, "noiseForm"));
}

#[test]
fn a_fixed_seed_is_carried_as_its_32_bit_word_and_three_octaves_stay_covered() {
    let mut ps = covered();
    ps["autoRandomSeed"] = json!(false);
    ps["randomSeed"] = json!(-5);
    ps["NoiseModule"]["octaves"] = json!(3);
    let sys = depth_of(&ps);
    assert_eq!(sys["depth"]["law"]["seed"], json!(4_294_967_291_u64));
    assert_eq!(sys["depth"]["law"]["noise"]["octaves"], json!(3));
    ps["NoiseModule"]["octaves"] = json!(4);
    assert_eq!(depth_of(&ps)["depth"]["law"]["noise"]["octaves"], json!(4));
}

/// `covered` with every Velocity axis between two constants: the axes of a wide system share one MinMaxCurve state.
fn wide_base() -> Value {
    let mut ps = covered();
    ps["VelocityModule"]["x"] = two(0.0, 0.0);
    ps["VelocityModule"]["z"] = two(0.0, 0.0);
    ps
}

fn wide_of(sys: &Value) -> &Value {
    &sys["depth"]["law"]["wide"]
}

fn held(ps: &Value) -> Vec<String> {
    forms_of(&depth_of(ps))
}

#[test]
fn the_export_end_marks_the_law_and_the_form_hold() {
    let mut ps = wide_base();
    ps["moveWithTransform"] = json!(1);
    ps["InheritVelocityModule"] = json!({ "enabled": true });
    let mut meta = json!({ "anim": { "nodes": [], "clips": [] }, "systems": [depth_of(&covered()), depth_of(&ps)] });
    hold_and_count(&mut meta, "avg_test_01", &[], &mut Summary::default());
    assert!(meta["systems"][0]["depth"]["law"].is_object());
    assert!(has(&meta["systems"][0], "noiseLaw"));
    assert!(!has(&meta["systems"][0], "noiseForm"));
    assert_eq!(forms_of(&meta["systems"][1]), ["inherit velocity"]);
    assert!(has(&meta["systems"][1], "noiseForm"));
    assert!(!has(&meta["systems"][1], "noiseLaw"));
}

#[test]
fn each_form_of_the_wide_law_gives_a_wide_block_and_needs_the_law() {
    let cases = [
        ("/moveWithTransform", json!(1)),
        ("/NoiseModule/quality", json!(1)),
        ("/NoiseModule/quality", json!(0)),
        ("/NoiseModule/separateAxes", json!(true)),
        ("/NoiseModule/strength", two(0.25, 0.5)),
        ("/NoiseModule/strength", curve(1.0, 0)),
        ("/NoiseModule/strength", two_curves(1.0)),
        ("/NoiseModule/damping", json!(false)),
        ("/NoiseModule/scrollSpeed", curve(1.0, 0)),
        ("/NoiseModule/scrollSpeed", two(0.0, 1.0)),
        ("/NoiseModule/rotationAmount", constant(0.5)),
        ("/NoiseModule/sizeAmount", constant(0.5)),
        ("/InitialModule/gravityModifier", two(0.0, 0.5)),
        ("/InitialModule/gravityModifier", curve(1.0, 0)),
        ("/InitialModule/gravityModifier", constant(1.0)),
        ("/ClampVelocityModule/magnitude", two_curves(1.0)),
        (
            "/ForceModule",
            json!({ "enabled": true, "x": two(0.0, 1.0), "y": two(0.0, 0.0), "z": two(0.0, 0.0) }),
        ),
    ];
    for (path, value) in cases {
        let mut ps = wide_base();
        if path == "/ForceModule" {
            ps["ForceModule"] = value.clone();
        } else {
            *ps.pointer_mut(path).expect("field") = value.clone();
        }
        let sys = depth_of(&ps);
        assert!(wide_of(&sys).is_object(), "{path} {value}");
        assert!(sys["depth"].get("noiseForms").is_none(), "{path} {value}");
        assert!(wide_of(&sys).get("basis").is_none(), "{path} {value}");
        let sys = settled(sys);
        assert!(has(&sys, "noiseLaw"), "{path} {value}");
        assert!(!has(&sys, "noiseForm"), "{path} {value}");
    }
    let mut ps = wide_base();
    for axis in ["x", "y", "z"] {
        ps["VelocityModule"][axis] = curve(1.0, 0);
    }
    assert!(wide_of(&depth_of(&ps)).is_object());
}

#[test]
fn the_wide_block_carries_the_modules_in_the_lanes_the_references_read() {
    let mut ps = wide_base();
    ps["autoRandomSeed"] = json!(false);
    ps["randomSeed"] = json!(7);
    ps["moveWithTransform"] = json!(1);
    ps["NoiseModule"]["quality"] = json!(1);
    ps["NoiseModule"]["separateAxes"] = json!(true);
    ps["NoiseModule"]["strengthY"] = two(0.5, 1.5);
    ps["NoiseModule"]["strengthZ"] = curve(2.0, 0);
    ps["NoiseModule"]["damping"] = json!(false);
    ps["NoiseModule"]["rotationAmount"] = constant(0.25);
    ps["NoiseModule"]["sizeAmount"] = constant(0.5);
    ps["InitialModule"]["gravityModifier"] = constant(1.0);
    ps["VelocityModule"]["x"] = curve(1.0, 0);
    ps["VelocityModule"]["y"] = curve(1.0, 0);
    ps["VelocityModule"]["z"] = curve(1.0, 0);
    ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": false, "randomizePerFrame": false, "x": two(1.0, 2.0), "y": two(0.0, 0.0), "z": two(0.0, 0.0) });
    ps["ClampVelocityModule"]["magnitude"] = two_curves(3.0);
    let sys = depth_of(&ps);
    assert_eq!(sys["depth"]["law"]["seed"], json!(7));
    let key = |t: f64, v: f64, s: f64| json!([t, v, s, s]);
    let ramp = json!(["curve", 1.0, [key(0.0, 1.0, -2.0), key(1.0, 0.0, 0.0)]]);
    assert_eq!(
        *wide_of(&sys),
        json!({
            "world": true,
            "gravity": ["const", 1.0],
            "velocity": [ramp, ramp, ramp],
            "force": [["two", 1.0, 2.0], ["two", 0.0, 0.0], ["two", 0.0, 0.0]],
            "noise": {
                "frequency": 0.4,
                "damping": false,
                "octaves": 1,
                "octaveScale": 2.0,
                "octaveMultiplier": 0.5,
                "quality": 1,
                "separate": true,
                "strength": ["const", 0.5],
                "strengthY": ["two", 0.5, 1.5],
                "strengthZ": ["curve", 2.0, [key(0.0, 1.0, -2.0), key(1.0, 0.0, 0.0)]],
                "scrollSpeed": ["const", 0.25],
                "positionAmount": ["const", 1.0],
                "rotation": 0.25,
                "size": 0.5,
            },
            "limit": {
                "magnitude": ["twocurves", 3.0, [key(0.0, 1.0, -2.0), key(1.0, 0.0, 0.0)], [key(0.0, 0.5, 0.0), key(1.0, 0.0, 0.0)]],
                "dampen": 0.1,
            },
            "inherit": null,
        })
    );
    ps["autoRandomSeed"] = json!(true);
    let plain = depth_of(&ps);
    assert!(plain["depth"]["law"]["seed"].is_null());
    ps["NoiseModule"]["separateAxes"] = json!(false);
    ps["NoiseModule"]["sizeAmount"] = constant(0.0);
    ps["VelocityModule"]["enabled"] = json!(false);
    ps["ForceModule"]["enabled"] = json!(false);
    ps["ClampVelocityModule"]["enabled"] = json!(false);
    ps["InitialModule"]["gravityModifier"] = constant(0.0);
    let quiet = depth_of(&ps);
    let w = wide_of(&quiet);
    assert_eq!(w["noise"]["strengthY"], json!(["const", 0.0]));
    assert!(w["noise"]["size"].is_null());
    assert!(
        w["gravity"].is_null()
            && w["velocity"].is_null()
            && w["force"].is_null()
            && w["limit"].is_null()
    );
}

#[test]
fn the_axes_of_the_system_are_added_row_major_as_spawn_lays_them_out() {
    let mut ps = wide_base();
    ps["moveWithTransform"] = json!(1);
    let mut sys = depth_of(&ps);
    stage_law_basis(
        &mut sys,
        [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]],
    );
    assert_eq!(
        wide_of(&sys)["basis"],
        json!([1.0, 4.0, 7.0, 2.0, 5.0, 8.0, 3.0, 6.0, 9.0])
    );
    let mut first = depth_of(&covered());
    stage_law_basis(
        &mut first,
        [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
    );
    assert!(first["depth"]["law"].get("wide").is_none());
    assert!(first["depth"]["law"].get("basis").is_none());
}

#[test]
fn each_form_the_wide_law_was_not_run_over_is_named_and_needs_the_form_hold_that_still_draws() {
    let cases = [
        ("/moveWithTransform", json!(2), "custom space"),
        ("/NoiseModule/quality", json!(3), "noise quality other"),
        ("/NoiseModule/remapEnabled", json!(true), "noise remap"),
        (
            "/NoiseModule/rotationAmount",
            curve(0.5, 0),
            "noise rotation amount",
        ),
        (
            "/NoiseModule/rotationAmount",
            two(0.0, 0.5),
            "noise rotation amount",
        ),
        (
            "/NoiseModule/sizeAmount",
            curve(0.0, 0),
            "noise size amount",
        ),
        (
            "/NoiseModule/sizeAmount",
            two(0.0, 0.5),
            "noise size amount",
        ),
        ("/NoiseModule/octaves", json!(5), "noise octaves"),
        ("/NoiseModule/octaves", json!(0), "noise octaves"),
        (
            "/InitialModule/gravityModifier",
            two_curves(1.0),
            "gravity two curves",
        ),
        (
            "/VelocityModule/inWorldSpace",
            json!(true),
            "velocity in world space",
        ),
        (
            "/VelocityModule/radial",
            curve(1.0, 0),
            "orbit not constant",
        ),
        (
            "/VelocityModule/radial",
            curve(0.5, 0),
            "orbit not constant",
        ),
        (
            "/VelocityModule/orbitalOffsetY",
            curve(0.5, 0),
            "orbit not constant",
        ),
        (
            "/VelocityModule/speedModifier",
            constant(2.0),
            "speed modifier",
        ),
        (
            "/ClampVelocityModule/inWorldSpace",
            json!(true),
            "limit in world space",
        ),
        (
            "/ClampVelocityModule/separateAxis",
            json!(true),
            "limit separate axes",
        ),
        ("/ClampVelocityModule/drag", constant(0.5), "limit drag"),
    ];
    for (path, value, want) in cases {
        let mut ps = wide_base();
        *ps.pointer_mut(path).expect("field") = value.clone();
        let sys = depth_of(&ps);
        assert!(sys["depth"].get("law").is_none(), "{path} {value}");
        assert_eq!(forms_of(&sys), [want], "{path} {value}");
        let sys = settled(sys);
        assert!(sys["depth"].get("law").is_none(), "{path} {value}");
        assert_eq!(forms_of(&sys), [want], "{path} {value}");
        assert!(has(&sys, "noiseForm"), "{path} {value}");
        assert!(!has(&sys, "noiseLaw"), "{path} {value}");
    }
}

#[test]
fn medium_and_low_quality_on_more_octaves_and_a_size_amount_on_a_3d_size_are_held() {
    let mut ps = wide_base();
    ps["NoiseModule"]["quality"] = json!(1);
    ps["NoiseModule"]["octaves"] = json!(2);
    assert_eq!(held(&ps), ["noise quality octaves"]);
    ps["NoiseModule"]["quality"] = json!(0);
    assert_eq!(held(&ps), ["noise quality octaves"]);
    ps["NoiseModule"]["quality"] = json!(2);
    assert!(wide_of(&depth_of(&ps)).is_null());
    assert!(depth_of(&ps)["depth"]["law"].is_object());
    let mut size = wide_base();
    size["NoiseModule"]["sizeAmount"] = constant(0.5);
    size["InitialModule"]["size3D"] = json!(true);
    assert_eq!(held(&size), ["noise size 3D"]);
    size["InitialModule"]["size3D"] = json!(false);
    assert!(wide_of(&depth_of(&size)).is_object());
}

#[test]
fn force_on_axes_in_different_states_drawn_anew_or_in_world_space_is_held() {
    let mut ps = wide_base();
    ps["ForceModule"] =
        json!({ "enabled": true, "x": two(0.0, 1.0), "y": constant(0.0), "z": constant(0.0) });
    assert_eq!(held(&ps), ["force axes"]);
    ps["ForceModule"] = json!({ "enabled": true, "randomizePerFrame": true, "x": constant(1.0), "y": constant(0.0), "z": constant(0.0) });
    assert_eq!(held(&ps), ["force randomized"]);
    ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": true, "x": constant(1.0), "y": constant(0.0), "z": constant(0.0) });
    assert_eq!(held(&ps), ["force in world space"]);
    let mut vel = wide_base();
    vel["VelocityModule"]["z"] = curve(1.0, 0);
    assert_eq!(held(&vel), ["velocity axes"]);
}

#[test]
fn a_module_the_law_does_not_carry_is_named_and_a_world_system_s_inherited_velocity_too() {
    for (module, want) in [
        ("ExternalForcesModule", vec!["external forces"]),
        ("CollisionModule", vec!["collision"]),
        ("TriggerModule", vec!["trigger"]),
        ("InheritVelocityModule", vec![]),
    ] {
        let mut ps = wide_base();
        ps[module] = json!({ "enabled": true });
        let sys = depth_of(&ps);
        assert_eq!(forms_of(&sys), want, "{module}");
        assert_eq!(sys["depth"]["law"].is_object(), want.is_empty(), "{module}");
        ps[module] = json!({ "enabled": false });
        assert!(depth_of(&ps)["depth"]["law"].is_object(), "{module} off");
    }
    let mut ps = wide_base();
    ps["moveWithTransform"] = json!(1);
    ps["InheritVelocityModule"] = json!({ "enabled": true });
    assert_eq!(forms_of(&depth_of(&ps)), ["inherit velocity"]);
    let mut local = covered();
    local["InheritVelocityModule"] = inherit(0, constant(0.1));
    let sys = depth_of(&local);
    assert!(sys["depth"]["law"].is_object());
    assert!(wide_of(&sys).is_null());
}

#[test]
fn every_form_a_system_needs_is_named_in_order() {
    let mut ps = wide_base();
    ps["moveWithTransform"] = json!(1);
    ps["InheritVelocityModule"] = json!({ "enabled": true });
    ps["ExternalForcesModule"] = json!({ "enabled": true });
    ps["VelocityModule"]["inWorldSpace"] = json!(true);
    ps["VelocityModule"]["radial"] = constant(0.5);
    ps["ClampVelocityModule"]["drag"] = constant(0.5);
    assert_eq!(
        forms_of(&depth_of(&ps)),
        [
            "inherit velocity",
            "external forces",
            "velocity in world space",
            "orbit not constant",
            "limit drag",
        ]
    );
}

#[test]
fn a_key_the_lane_cannot_read_leaves_the_form_unread() {
    let mut ps = covered();
    ps["NoiseModule"]["positionAmount"] = curve(1.0, 1);
    let sys = depth_of(&ps);
    assert_eq!(forms_of(&sys), ["unread form"]);
    assert!(sys["depth"].get("law").is_none());
    let mut ps = wide_base();
    ps["NoiseModule"]["positionAmount"] = curve(1.0, 1);
    ps["NoiseModule"]["quality"] = json!(1);
    assert_eq!(held(&ps), ["noise curve unread"]);
    let mut axes = wide_base();
    axes["NoiseModule"]["separateAxes"] = json!(true);
    axes["NoiseModule"]["strengthZ"] = curve(1.0, 1);
    assert_eq!(held(&axes), ["noise curve unread"]);
    axes["NoiseModule"]["separateAxes"] = json!(false);
    assert!(wide_of(&depth_of(&axes)).is_null());
    let mut limit = wide_base();
    limit["moveWithTransform"] = json!(1);
    limit["ClampVelocityModule"]["magnitude"] = curve(1.0, 1);
    assert_eq!(held(&limit), ["limit magnitude unread"]);
    let mut gravity = wide_base();
    gravity["InitialModule"]["gravityModifier"] = curve(1.0, 1);
    assert_eq!(held(&gravity), ["gravity unread"]);
}

#[test]
fn a_world_sub_emitter_s_child_and_a_stretched_system_its_box_follows_ride_the_law_and_a_local_child_stays_named()
 {
    let mut world = wide_base();
    world["moveWithTransform"] = json!(1);
    let mut local = wide_base();
    local["moveWithTransform"] = json!(0);
    for ps in [covered(), local.clone()] {
        let mut boxed = depth_of(&ps);
        boxed["culling"] = json!({ "pause": false, "anim": { "seed": null } });
        let boxed = settled(boxed);
        assert!(boxed["depth"]["law"].is_object());
        assert!(boxed["depth"].get("noiseForms").is_none());
        assert!(has(&boxed, "noiseLaw") && !has(&boxed, "noiseForm"));
    }
    let mut boxed = depth_of(&world);
    boxed["culling"] = json!({ "pause": false, "anim": { "seed": null } });
    let boxed = settled(boxed);
    assert!(boxed["depth"].get("law").is_none());
    assert_eq!(
        forms_of(&boxed),
        ["stretched box with noise in World space"]
    );
    for ps in [covered(), local] {
        let mut kid = depth_of(&ps);
        kid["subEmitterOf"] = json!("parent");
        let kid = settled(kid);
        assert!(kid["depth"].get("law").is_none());
        assert_eq!(forms_of(&kid), ["sub-emitter child in Local space"]);
        assert!(has(&kid, "noiseForm"));
    }
    let mut kid = depth_of(&world);
    kid["subEmitterOf"] = json!("parent");
    let kid = settled(kid);
    assert_eq!(kid["depth"]["law"]["wide"]["world"], json!(true));
    assert!(has(&kid, "noiseLaw") && !has(&kid, "noiseForm"));
    world["InheritVelocityModule"] = json!({ "enabled": true });
    let mut both = depth_of(&world);
    both["subEmitterOf"] = json!("parent");
    assert_eq!(forms_of(&settled(both)), ["inherit velocity"]);
    world["InheritVelocityModule"] = inherit(0, two(0.1, 0.15));
    let mut led = depth_of(&world);
    led["subEmitterOf"] = json!("parent");
    let led = settled(led);
    assert_eq!(wide_of(&led)["inherit"], json!(["two", 0.1, 0.15]));
    assert!(led["depth"].get("noiseForms").is_none());
    assert!(has(&led, "noiseLaw"));
}

fn inherit(mode: i64, m: Value) -> Value {
    json!({ "enabled": true, "m_Mode": mode, "m_Curve": m })
}

#[test]
fn a_world_system_s_initial_inherited_velocity_on_one_or_two_constants_rides_the_wide_law() {
    let mut ps = wide_base();
    ps["moveWithTransform"] = json!(1);
    ps["emitterVelocityMode"] = json!(1);
    for (m, want) in [
        (constant(0.1), json!(["const", 0.1])),
        (two(0.1, 0.15), json!(["two", 0.1, 0.15])),
        (two(-0.15, -0.1), json!(["two", -0.15, -0.1])),
    ] {
        ps["InheritVelocityModule"] = inherit(0, m);
        let sys = settled(depth_of(&ps));
        assert_eq!(wide_of(&sys)["inherit"], want);
        assert!(has(&sys, "noiseLaw") && !has(&sys, "noiseForm"));
    }
    for m in [curve(1.0, 0), two_curves(1.0)] {
        ps["InheritVelocityModule"] = inherit(0, m);
        assert_eq!(held(&ps), ["inherit velocity"]);
    }
    ps["InheritVelocityModule"] = inherit(1, constant(0.1));
    assert_eq!(held(&ps), ["inherit velocity"]);
    ps["InheritVelocityModule"] = inherit(0, constant(0.1));
    ps["emitterVelocityMode"] = json!(2);
    assert_eq!(held(&ps), ["inherit velocity"]);
    ps["emitterVelocityMode"] = json!(0);
    assert!(wide_of(&depth_of(&ps))["inherit"].is_array());
    ps["moveWithTransform"] = json!(0);
    assert!(wide_of(&depth_of(&ps))["inherit"].is_null());
    ps["moveWithTransform"] = json!(1);
    ps["InheritVelocityModule"]["enabled"] = json!(false);
    assert!(wide_of(&depth_of(&ps))["inherit"].is_null());
    let mut local = wide_base();
    local["NoiseModule"]["quality"] = json!(1);
    local["InheritVelocityModule"] = inherit(0, constant(0.1));
    let sys = depth_of(&local);
    assert!(wide_of(&sys).is_object());
    assert!(wide_of(&sys)["inherit"].is_null());
    local["moveWithTransform"] = json!(1);
    assert!(wide_of(&depth_of(&local))["inherit"].is_array());
}

const ENGINE_FIXTURE: &str =
    include_str!("../../../frontend/src/lib/story/transformLaw.engine.fixture.json");

/// Single words written as 8 hex digits each.
fn hex_words(hex: &str) -> Vec<u32> {
    (0..hex.len() / 8)
        .map(|k| u32::from_str_radix(&hex[8 * k..8 * k + 8], 16).expect("hex word"))
        .collect()
}

#[test]
fn the_engine_words_of_every_real_chain_and_of_random_ones_are_the_transform_routine_s() {
    let fixture: Value = serde_json::from_str(ENGINE_FIXTURE).expect("fixture");
    let nodes: Vec<EngineTrs> = fixture["nodes"]
        .as_array()
        .expect("nodes")
        .iter()
        .map(|n| {
            let w: Vec<f32> = hex_words(n.as_str().expect("node"))
                .into_iter()
                .map(f32::from_bits)
                .collect();
            (
                [w[0], w[1], w[2]],
                [w[3], w[4], w[5], w[6]],
                [w[7], w[8], w[9]],
            )
        })
        .collect();
    let (mut real, mut synthetic) = (0, 0);
    for row in fixture["rows"].as_array().expect("rows") {
        let mut chain: Vec<EngineTrs> = row[0]
            .as_array()
            .expect("chain")
            .iter()
            .map(|i| nodes[usize::try_from(i.as_u64().expect("index")).expect("index")])
            .collect();
        chain.reverse();
        let mode = row[1].as_i64().expect("mode");
        let w = engine_words(&chain, mode).expect("words");
        let got: Vec<u32> = [
            &w.l2w[..],
            &w.pos[..],
            &w.w2l[..],
            &w.wpos[..],
            &w.scale[..],
        ]
        .concat()
        .iter()
        .map(|x| x.to_bits())
        .collect();
        assert_eq!(
            got,
            hex_words(row[2].as_str().expect("words")),
            "{} mode {mode}",
            row[0]
        );
        if row[3] == json!(1) {
            real += 1;
        } else {
            synthetic += 1;
        }
    }
    assert_eq!((real, synthetic), (1501, 80));
}

#[test]
fn a_wide_block_carries_the_engine_s_module_words_and_a_mode_without_them_none() {
    let chain: Vec<EngineTrs> = vec![
        (
            [254.0, -331.0, -40.0],
            [-0.5, 0.5, 0.5, 0.5],
            [0.5, 0.5, 0.5],
        ),
        ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0], [2.0, 2.0, 2.0]),
        ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0]),
    ];
    let mut ps = wide_base();
    ps["moveWithTransform"] = json!(1);
    for mode in [0, 1] {
        let mut sys = depth_of(&ps);
        stage_law_words(&mut sys, &chain, mode);
        let w = engine_words(&chain, mode).expect("words");
        let list = |v: &[f32]| v.iter().map(|&x| f64::from(x)).collect::<Vec<f64>>();
        let mut want = json!({ "l2w": list(&w.l2w), "w2l": list(&w.w2l), "scale": list(&w.scale) });
        if mode == 1 && wide_of(&sys)["world"] == json!(true) {
            want["rot"] = json!(list(&chain[0].1));
        }
        assert_eq!(wide_of(&sys)["words"], want);
    }
    let local = engine_words(&chain, 1).expect("local");
    let hierarchy = engine_words(&chain, 0).expect("hierarchy");
    assert_eq!(local.scale, [0.5, 0.5, 0.5]);
    assert_ne!(local.l2w, hierarchy.l2w);
    let mut shape = depth_of(&ps);
    stage_law_words(&mut shape, &chain, 2);
    assert!(wide_of(&shape).get("words").is_none());
    assert!(engine_words(&[], 0).is_none());
    let mut first = depth_of(&covered());
    stage_law_words(&mut first, &chain, 1);
    assert!(first["depth"]["law"].get("wide").is_none());
    assert!(first["depth"]["law"].get("words").is_none());
    let flat = [([1.0, 2.0, 3.0], [0.0, 0.0, 0.0, 1.0], [1.0, 0.0, 1.0])];
    let w = engine_words(&flat, 1).expect("flat");
    assert_eq!((w.w2l, w.wpos), ([0.0; 9], [0.0; 3]));
}

#[test]
fn a_ui_system_and_a_system_without_noise_carry_neither_mark() {
    let mut wide = wide_base();
    wide["moveWithTransform"] = json!(1);
    for ps in [covered(), wide] {
        let mut ui = depth_of(&ps);
        ui["uiNode"] = json!(3);
        let ui = settled(ui);
        assert!(ui["depth"].get("law").is_none());
        assert!(ui["depth"].get("noiseForms").is_none());
        assert!(!has(&ui, "noiseLaw") && !has(&ui, "noiseForm"));
    }
    let mut ps = covered();
    ps["NoiseModule"]["enabled"] = json!(false);
    let quiet = settled(depth_of(&ps));
    assert!(quiet["depth"].get("law").is_none());
    assert!(quiet["depth"].get("noiseForms").is_none());
    assert!(!has(&quiet, "noiseLaw") && !has(&quiet, "noiseForm"));
}

#[test]
fn limit_velocity_in_world_space_leaves_both_laws_and_only_while_the_module_is_on() {
    let mut moving = wide_base();
    moving["moveWithTransform"] = json!(1);
    let bases = [
        (covered(), vec!["velocity axes", "limit in world space"]),
        (wide_base(), vec!["limit in world space"]),
        (moving, vec!["limit in world space"]),
    ];
    for (base, forms) in bases {
        let mut ps = base;
        ps["ClampVelocityModule"]["inWorldSpace"] = json!(true);
        let sys = depth_of(&ps);
        assert!(sys["depth"].get("law").is_none());
        assert_eq!(forms_of(&sys), forms);
        let sys = settled(sys);
        assert!(has(&sys, "noiseForm") && !has(&sys, "noiseLaw"));
        assert_eq!(forms_of(&sys), forms);
        assert!(!sys["velocityClamp"]["magnitude"].is_null());

        ps["ClampVelocityModule"]["enabled"] = json!(false);
        let off = settled(depth_of(&ps));
        assert!(off["depth"]["law"].is_object());
        assert!(has(&off, "noiseLaw") && !has(&off, "noiseForm"));

        ps["ClampVelocityModule"]["enabled"] = json!(true);
        ps["ClampVelocityModule"]["inWorldSpace"] = json!(false);
        let local = settled(depth_of(&ps));
        assert!(local["depth"]["law"].is_object());
        assert!(has(&local, "noiseLaw"));
    }
}
