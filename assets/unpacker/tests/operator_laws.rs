use serde_json::{Value, json};
use unpacker::export::avg_effect::operator_counted;
use unpacker::export::particles::{gradient_off_table, mmscalar};

fn flat(v: f64) -> Value {
    let key = |t: f64| json!({ "time": t, "value": v, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 });
    json!({ "m_Curve": [key(0.0), key(1.0)], "m_PreInfinity": 2, "m_PostInfinity": 2 })
}

fn gradient(mode: i64, colours: i64, alphas: i64) -> Value {
    json!({ "minMaxState": 1, "maxGradient": { "m_Mode": mode, "m_NumColorKeys": colours, "m_NumAlphaKeys": alphas } })
}

#[test]
fn an_operator_two_curve_range_scales_both_curves_by_scalar() {
    let raw = json!({ "minMaxState": 2, "scalar": 2.0, "minScalar": 0.1, "minCurve": flat(0.5), "maxCurve": flat(0.75) });
    let out = mmscalar(&raw, 1.0, false);
    assert_eq!(out["mode"], "rangeCurve");
    for (side, want) in [("min", 1.0), ("max", 1.5)] {
        let samples = out[side].as_array().unwrap();
        assert!(!samples.is_empty());
        for s in samples {
            assert_eq!(s["v"].as_f64().unwrap(), want, "{side}");
        }
    }
}

#[test]
fn two_constants_still_take_min_scalar() {
    let raw = json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": 0.1 });
    let out = mmscalar(&raw, 1.0, false);
    assert_eq!(out["min"].as_f64().unwrap(), 0.1);
    assert_eq!(out["max"].as_f64().unwrap(), 2.0);
}

#[test]
fn a_blend_gradient_of_two_to_eight_keys_is_on_the_table() {
    assert!(!gradient_off_table(&gradient(0, 2, 2)));
    assert!(!gradient_off_table(&gradient(0, 8, 8)));
    assert!(!gradient_off_table(&json!({ "minMaxState": 0 })));
    assert!(!gradient_off_table(&json!({ "minMaxState": 2 })));
}

#[test]
fn fixed_mode_odd_counts_and_second_gradients_are_off_the_table() {
    assert!(gradient_off_table(&gradient(1, 2, 2)));
    assert!(gradient_off_table(&gradient(0, 1, 2)));
    assert!(gradient_off_table(&gradient(0, 2, 9)));
    assert!(gradient_off_table(&json!({ "minMaxState": 1 })));
    assert!(gradient_off_table(&json!({ "minMaxState": 3 })));
    assert!(gradient_off_table(&json!({ "minMaxState": 4 })));
}

fn system(rate: f64) -> (Value, Value) {
    let sys = json!({ "emission": { "enabled": true, "rate": { "mode": "const", "v": rate } }, "duration": 5.0, "looping": true, "maxParticles": 100 });
    let ps = json!({
        "looping": true,
        "prewarm": false,
        "simulationSpeed": 1.0,
        "startDelay": { "minMaxState": 0, "scalar": 0.0 },
        "EmissionModule": { "rateOverTime": { "minMaxState": 0, "scalar": rate }, "m_Bursts": [] },
    });
    (sys, ps)
}

#[test]
fn a_constant_rate_operator_system_takes_the_count() {
    let (sys, ps) = system(10.0);
    assert!(operator_counted(&sys, &ps));
}

#[test]
fn a_rate_over_distance_is_left_on_the_old_count() {
    let (sys, mut ps) = system(10.0);
    ps["EmissionModule"]["rateOverDistance"] = json!({ "minMaxState": 0, "scalar": 2.0 });
    assert!(!operator_counted(&sys, &ps));
}

#[test]
fn a_rate_unity_would_load_differently_is_left_alone() {
    let (sys, ps) = system(-1.0);
    assert!(!operator_counted(&sys, &ps));
}

#[test]
fn a_looping_prewarm_system_needs_its_pre_roll_length() {
    let (mut sys, mut ps) = system(10.0);
    ps["prewarm"] = json!(true);
    sys["prewarm"] = json!(true);
    assert!(!operator_counted(&sys, &ps));
    sys["prewarmSec"] = json!(2.0);
    assert!(operator_counted(&sys, &ps));
}
