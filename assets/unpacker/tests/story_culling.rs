use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    CULL_BOUNDS_NEED, CULLING_NEED, StoryCulling, culls_by_particles, curve_largest, curve_range,
    particle_box_growth, settle_culling, story_culling,
};

const EXECUTED: &str =
    include_str!("../../../frontend/src/components/story/reader/effectCull.fixture.json");

fn executed() -> Value {
    serde_json::from_str(EXECUTED).expect("fixture parses")
}

fn keys(rows: &Value) -> Value {
    let keys: Vec<Value> = rows
        .as_array()
        .into_iter()
        .flatten()
        .map(|k| json!({ "time": k[0], "value": k[1], "inSlope": k[2], "outSlope": k[3], "weightedMode": 0 }))
        .collect();
    json!({ "m_Curve": keys, "m_PreInfinity": 2, "m_PostInfinity": 2 })
}

fn bits(v: f32) -> u32 {
    v.to_bits()
}

fn system(culling: i64, extra: &Value) -> Value {
    let mut ps = json!({
        "cullingMode": culling,
        "looping": true,
        "moveWithTransform": 0,
        "stopAction": 0,
        "InitialModule": {
            "enabled": true,
            "size3D": false,
            "startSize": { "minMaxState": 3, "minScalar": 0.8, "scalar": 1.0 },
            "startLifetime": { "minMaxState": 3, "minScalar": 6.5, "scalar": 7.0 },
            "gravityModifier": { "minMaxState": 0, "scalar": 0.0 }
        },
        "SizeModule": { "enabled": false },
        "ClampVelocityModule": { "enabled": true },
        "EmissionModule": { "rateOverDistance": { "minMaxState": 0, "scalar": 0.0 } }
    });
    for (k, v) in extra.as_object().into_iter().flatten() {
        ps[k] = v.clone();
    }
    ps
}

fn billboard(pivot_y: f64) -> Value {
    json!({ "m_RenderMode": 0, "m_Pivot": { "x": 0.0, "y": pivot_y, "z": 0.0 } })
}

#[test]
fn the_curve_range_is_the_engines_on_every_executed_key_set() {
    let fx = executed();
    let rows = fx["curves"].as_array().expect("curves");
    assert!(rows.len() >= 50);
    for row in rows {
        let (lo, hi) = curve_range(&keys(&row["keys"]));
        let want = (
            row["range"][0].as_f64().unwrap() as f32,
            row["range"][1].as_f64().unwrap() as f32,
        );
        assert_eq!(
            (bits(lo), bits(hi)),
            (bits(want.0), bits(want.1)),
            "{}",
            row["keys"]
        );
    }
}

#[test]
fn the_particle_box_grows_by_the_engines_amount_on_every_non_procedural_culling_system_and_each_size_mode()
 {
    let fx = executed();
    let rows = fx["systems"].as_array().expect("systems");
    assert_eq!(rows.len(), 45);
    let mut shrunk = 0;
    for row in rows {
        let raw = &row["raw"];
        let grow = particle_box_growth(raw, &raw["renderer"]).expect("growth forms");
        let start = curve_largest(raw.pointer("/InitialModule/startSize"));
        if start * curve_largest(raw.pointer("/SizeModule/curve")) < start {
            shrunk += 1;
        }
        let lo = (0.0f32 - grow[0]) - grow[1];
        let hi = (0.0f32 + grow[0]) + grow[1];
        let want = (
            row["min"].as_f64().unwrap() as f32,
            row["max"].as_f64().unwrap() as f32,
        );
        assert_eq!(
            (bits(lo), bits(hi)),
            (bits(want.0), bits(want.1)),
            "{}",
            row["name"]
        );
    }
    assert_eq!(shrunk, 15);
}

#[test]
fn an_empty_curve_keeps_the_open_range_and_a_single_key_is_its_own_range() {
    assert_eq!(
        curve_range(&json!({ "m_Curve": [] })),
        (f32::INFINITY, f32::NEG_INFINITY)
    );
    assert_eq!(
        curve_range(&keys(&json!([[0.3, 2.5, 0.0, 0.0]]))),
        (2.5, 2.5)
    );
    let step = keys(&json!([[0.0, 1.0, 0.0, "inf"], [1.0, 3.0, "inf", 0.0]]));
    assert_eq!(curve_range(&step), (1.0, 1.0));
    let down = keys(&json!([[0.0, 1.0, 0.0, "-inf"], [1.0, 3.0, 0.0, 0.0]]));
    assert_eq!(curve_range(&down), (1.0, 3.0));
}

#[test]
fn a_pausing_system_with_a_particle_mover_is_ported_with_its_growth_and_lifetime() {
    let ps = system(1, &json!({}));
    let got = story_culling(&ps, Some(&billboard(-0.2)));
    let StoryCulling::Port(block) = got else {
        panic!("expected a port");
    };
    assert_eq!(block["pause"], json!(false));
    assert_eq!(block["grow"][0].as_f64().map(|v| v as f32), Some(0.2f32));
    assert_eq!(block["grow"][1].as_f64().map(|v| v as f32), Some(0.71f32));
    assert_eq!(block["life"].as_f64().map(|v| v as f32), Some(7.0));
    let pause = story_culling(&system(2, &json!({})), Some(&billboard(0.0)));
    assert!(matches!(pause, StoryCulling::Port(ref b) if b["pause"] == json!(true)));
}

#[test]
fn automatic_always_simulate_a_procedural_system_and_one_without_a_renderer_are_never_culled_by_particles()
 {
    let r = billboard(0.0);
    assert_eq!(
        story_culling(&system(0, &json!({})), Some(&r)),
        StoryCulling::Never
    );
    assert_eq!(
        story_culling(&system(3, &json!({})), Some(&r)),
        StoryCulling::Never
    );
    assert_eq!(
        story_culling(&system(1, &json!({})), None),
        StoryCulling::Never
    );
    let quiet = system(1, &json!({ "ClampVelocityModule": { "enabled": false } }));
    assert!(!culls_by_particles(&quiet));
    assert_eq!(story_culling(&quiet, Some(&r)), StoryCulling::Never);
}

#[test]
fn each_early_procedural_gate_alone_makes_a_system_cull_by_its_particles() {
    let base = system(1, &json!({ "ClampVelocityModule": { "enabled": false } }));
    assert!(!culls_by_particles(&base));
    let flips = [
        json!({ "moveWithTransform": 1 }),
        json!({ "stopAction": 1 }),
        json!({ "EmissionModule": { "rateOverDistance": { "minMaxState": 0, "scalar": 2.0 } } }),
        json!({ "NoiseModule": { "enabled": true } }),
        json!({ "ExternalForcesModule": { "enabled": true } }),
        json!({ "RotationBySpeedModule": { "enabled": true } }),
        json!({ "CollisionModule": { "enabled": true } }),
        json!({ "TriggerModule": { "enabled": true } }),
        json!({ "SubModule": { "enabled": true } }),
        json!({ "TrailModule": { "enabled": true, "mode": 0 } }),
        json!({ "ShapeModule": { "enabled": true, "type": 4, "arc": { "mode": 1 }, "radius": { "mode": 0 } } }),
        json!({ "ShapeModule": { "enabled": true, "type": 12, "arc": { "mode": 0 }, "radius": { "mode": 2 } } }),
    ];
    for f in &flips {
        let mut ps = base.clone();
        for (k, v) in f.as_object().into_iter().flatten() {
            ps[k] = v.clone();
        }
        assert!(culls_by_particles(&ps), "{f}");
    }
    let mut ps = base.clone();
    ps["InitialModule"]["gravityModifier"]["minMaxState"] = json!(1);
    assert!(culls_by_particles(&ps));
    let mut ps = base.clone();
    ps["InitialModule"]["startLifetime"]["scalar"] = json!("inf");
    assert!(culls_by_particles(&ps));
    let ribbon = system(
        1,
        &json!({ "ClampVelocityModule": { "enabled": false }, "TrailModule": { "enabled": true, "mode": 1 } }),
    );
    assert!(!culls_by_particles(&ribbon));
}

#[test]
fn a_box_the_exporter_does_not_form_is_held() {
    let r = billboard(0.0);
    let held = |extra: Value, rend: &Value| story_culling(&system(1, &extra), Some(rend));
    assert_eq!(
        held(json!({ "moveWithTransform": 1 }), &r),
        StoryCulling::Held
    );
    assert_eq!(
        held(json!({ "LightsModule": { "enabled": true } }), &r),
        StoryCulling::Held
    );
    assert_eq!(
        held(json!({ "SubModule": { "enabled": true } }), &r),
        StoryCulling::Held
    );
    assert_eq!(
        held(json!({ "UVModule": { "enabled": true, "mode": 1 } }), &r),
        StoryCulling::Held
    );
    assert_eq!(
        held(json!({ "TrailModule": { "enabled": true, "mode": 0 } }), &r),
        StoryCulling::Held
    );
    let stretched = json!({ "m_RenderMode": 1, "m_Pivot": { "x": 0.0, "y": 0.0, "z": 0.0 } });
    assert_eq!(
        held(json!({ "NoiseModule": { "enabled": true } }), &stretched),
        StoryCulling::Held
    );
    assert!(matches!(held(json!({}), &stretched), StoryCulling::Port(_)));
    let mesh = json!({ "m_RenderMode": 4 });
    assert_eq!(held(json!({}), &mesh), StoryCulling::Held);
    let shrinking =
        json!({ "SizeModule": { "enabled": true, "curve": { "minMaxState": 0, "scalar": 0.5 } } });
    assert!(
        matches!(held(shrinking, &r), StoryCulling::Port(ref b) if b["grow"][1].as_f64().map(|v| v as f32) == Some(0.5f32 * 0.71))
    );
    let grid = json!({ "UVModule": { "enabled": true, "mode": 0 } });
    assert!(matches!(held(grid, &r), StoryCulling::Port(_)));
}

#[test]
fn a_stretched_box_under_a_noise_module_carries_the_animated_velocitys_settings_and_the_start_size()
{
    let stretched = json!({ "m_RenderMode": 1, "m_VelocityScale": 0.0, "m_LengthScale": 1.0, "m_Pivot": { "x": 0.0, "y": 0.0, "z": 0.0 } });
    let constant = |v: f64| json!({ "minMaxState": 0, "scalar": v });
    let noisy = json!({
        "autoRandomSeed": false,
        "randomSeed": 1234,
        "ClampVelocityModule": { "enabled": false },
        "NoiseModule": {
            "enabled": true, "quality": 2, "separateAxes": false, "damping": true, "remapEnabled": false,
            "frequency": 0.2, "octaves": 1, "octaveScale": 2.0, "octaveMultiplier": 0.5,
            "strength": constant(0.2), "positionAmount": constant(1.0), "scrollSpeed": constant(0.2),
            "rotationAmount": constant(0.0), "sizeAmount": constant(0.0)
        },
        "VelocityModule": {
            "enabled": true, "inWorldSpace": false,
            "x": constant(0.0), "y": { "minMaxState": 3, "scalar": -0.1, "minScalar": 0.1 }, "z": constant(0.0),
            "radial": constant(0.0), "speedModifier": constant(1.0)
        }
    });
    let ps = system(2, &noisy);
    let StoryCulling::Port(block) = story_culling(&ps, Some(&stretched)) else {
        panic!("expected a port");
    };
    assert_eq!(block["stretch"], json!([0.0, 1.0]));
    assert_eq!(
        block["anim"],
        json!({
            "seed": 1234,
            "velocity": { "lin": [[0.0, 0.0], [0.1, -0.1], [0.0, 0.0]], "orbital": [0.0, 0.0, 0.0], "offset": [0.0, 0.0, 0.0], "radial": 0.0 },
            "speed": 1.0,
            "noise": {
                "frequency": 0.2, "damping": true, "octaves": 1, "octaveScale": 2.0, "octaveMultiplier": 0.5,
                "strength": ["const", 0.2], "positionAmount": ["const", 1.0], "scrollSpeed": ["const", 0.2]
            },
            "size": ["two", 0.8, 1.0]
        })
    );
    let mut quiet = noisy.clone();
    quiet["NoiseModule"]["enabled"] = json!(false);
    quiet["ClampVelocityModule"]["enabled"] = json!(true);
    assert!(
        matches!(story_culling(&system(2, &quiet), Some(&stretched)), StoryCulling::Port(ref b) if b.get("anim").is_none())
    );
    let unseeded = system(
        2,
        &json!({ "autoRandomSeed": true, "NoiseModule": noisy["NoiseModule"], "VelocityModule": noisy["VelocityModule"], "ClampVelocityModule": { "enabled": false } }),
    );
    assert!(
        matches!(story_culling(&unseeded, Some(&stretched)), StoryCulling::Port(ref b) if b["anim"]["seed"].is_null())
    );
    let mut lowly = noisy.clone();
    lowly["NoiseModule"]["quality"] = json!(1);
    let mut worldly = noisy.clone();
    worldly["VelocityModule"]["inWorldSpace"] = json!(true);
    let mut limited = noisy.clone();
    limited["ClampVelocityModule"] = json!({ "enabled": true });
    for extra in [lowly, worldly, limited] {
        assert_eq!(
            story_culling(&system(2, &extra), Some(&stretched)),
            StoryCulling::Held,
            "{extra}"
        );
    }
    let mut deep = system(2, &noisy);
    deep["InitialModule"]["size3D"] = json!(true);
    assert_eq!(story_culling(&deep, Some(&stretched)), StoryCulling::Held);
    let mut curved = system(2, &noisy);
    curved["InitialModule"]["startSize"]["minMaxState"] = json!(1);
    assert_eq!(story_culling(&curved, Some(&stretched)), StoryCulling::Held);
    let ramp = keys(&json!([[0.0, 0.5, 0.0, 0.0], [1.0, 1.0, 0.0, 0.0]]));
    for state in [1, 2] {
        let mut full = system(2, &noisy);
        full["InitialModule"]["startSize"] = json!({
            "minMaxState": state, "scalar": 1.0, "minScalar": 0.0,
            "maxCurve": ramp.clone(), "minCurve": ramp.clone()
        });
        assert_eq!(
            story_culling(&full, Some(&stretched)),
            StoryCulling::Held,
            "{state}"
        );
    }
}

#[test]
fn a_curve_range_counts_a_turning_point_only_while_its_key_time_sum_stays_below_the_segment_end() {
    let late = keys(&json!([
        [16_777_216.0, 0.0, 0.0, 0.0],
        [16_777_218.0, 1.0, -3.0, 0.0]
    ]));
    assert_eq!(curve_range(&late), (0.0, 1.0));
    let early = keys(&json!([[0.0, 0.0, 0.0, 0.0], [2.0, 1.0, -3.0, 0.0]]));
    let (lo, hi) = curve_range(&early);
    assert_eq!(lo, 0.0);
    assert!((hi - 1.6875).abs() < 1e-6, "{hi}");
}

#[test]
fn a_cubic_with_a_small_leading_coefficient_still_solves_its_turning_point_as_a_quadratic() {
    let (lo, hi) = curve_range(&keys(&json!([
        [0.0, 0.0, 0.0, 0.0],
        [1.0, 0.0, 0.0002, 0.0]
    ])));
    assert!(lo < -2.9e-5 && lo > -3.0e-5, "{lo}");
    assert_eq!(hi, 0.0);
}

#[test]
fn a_constant_curve_bound_is_its_positive_part() {
    let constant = |v: f64| json!({ "minMaxState": 0, "scalar": v });
    assert_eq!(curve_largest(Some(&constant(-2.0))), 0.0);
    assert_eq!(curve_largest(Some(&constant(2.0))), 2.0);
    assert_eq!(curve_largest(Some(&constant(0.0))), 0.0);
}

#[test]
fn a_ported_culling_without_a_local_frame_is_given_back_to_the_bounds_hold() {
    let block = json!({ "pause": false, "grow": [0.0, 0.71], "life": 7.0 });
    let mut meta = json!({ "systems": [
        { "name": "framed", "culling": block, "storyNeeds": ["stepAge", CULLING_NEED], "spawn3": { "lin": [100.0, 0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 0.0, 100.0] } },
        { "name": "flat", "culling": block, "storyNeeds": ["stepAge", CULLING_NEED] },
        { "name": "plain", "storyNeeds": ["stepAge"] }
    ] });
    settle_culling(&mut meta);
    let s = &meta["systems"];
    assert_eq!(s[0]["culling"], block);
    assert_eq!(s[0]["storyNeeds"], json!(["stepAge", CULLING_NEED]));
    assert!(s[1].get("culling").is_none());
    assert_eq!(s[1]["storyNeeds"], json!(["stepAge", CULL_BOUNDS_NEED]));
    assert_eq!(s[2], json!({ "name": "plain", "storyNeeds": ["stepAge"] }));
}
