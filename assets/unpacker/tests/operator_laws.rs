use serde_json::{Value, json};
use std::collections::HashMap;

use unpacker::export::avg_effect::{operator_counted, operator_emit_laws, operator_sheet};
use unpacker::export::particles::{
    ParticleData, fixed_stops, gradient_off_table, lower_gradient, mmscalar, operator_colour_marks,
};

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
fn a_constant_rate_over_distance_takes_the_count() {
    let (mut sys, mut ps) = system(10.0);
    ps["EmissionModule"]["rateOverDistance"] = json!({ "minMaxState": 0, "scalar": 2.0 });
    sys["rateOverDistance"] = json!({ "mode": "const", "v": 0.02 });
    assert!(operator_counted(&sys, &ps));
    ps["emitterVelocityMode"] = json!(2);
    assert!(
        !operator_counted(&sys, &ps),
        "a velocity the script sets is not the node's travel"
    );
}

fn record(sys: Value) -> ParticleData {
    ParticleData {
        json: sys,
        go_pid: 1,
        tex_val: None,
        alpha_val: None,
        tex_pid: None,
        tex_st: [1.0, 1.0, 0.0, 0.0],
        mat_tex_slots: None,
        trail_tex_val: None,
        trail_alpha_val: None,
        trail_tex_pid: None,
        trail_tex_st: [1.0, 1.0, 0.0, 0.0],
        ram: None,
        trail_ram: None,
        story_texs: Vec::new(),
        story: false,
    }
}

#[test]
fn a_counted_rate_over_distance_carries_the_px_of_a_world_unit() {
    let (mut sys, mut ps) = system(10.0);
    ps["m_GameObject"] = json!({ "m_FileID": 0, "m_PathID": 1 });
    let plain = HashMap::from([(10, (198, ps.clone()))]);
    let mut still = vec![record(sys.clone())];
    operator_emit_laws(&plain, &mut still, 100.0);
    assert_eq!(still[0].json["emitLaw"], json!(true));
    assert!(
        still[0].json.get("emitterUnit").is_none(),
        "no rate over distance, no unit"
    );

    ps["EmissionModule"]["rateOverDistance"] = json!({ "minMaxState": 0, "scalar": 2.0 });
    sys["rateOverDistance"] = json!({ "mode": "const", "v": 0.02 });
    let roaming = HashMap::from([(10, (198, ps))]);
    let mut moved = vec![record(sys)];
    operator_emit_laws(&roaming, &mut moved, 100.0);
    assert_eq!(moved[0].json["emitLaw"], json!(true));
    assert_eq!(moved[0].json["emitterUnit"], json!(100.0));
}

#[test]
fn a_curve_or_two_constant_rate_over_distance_is_left_on_the_old_count() {
    let (mut sys, mut ps) = system(10.0);
    ps["EmissionModule"]["rateOverDistance"] = json!({ "minMaxState": 1, "scalar": 2.0 });
    sys["rateOverDistance"] = json!({ "mode": "curve", "curve": [{ "t": 0.0, "v": 0.02 }] });
    assert!(
        !operator_counted(&sys, &ps),
        "the operator export carries no raw keys"
    );
    ps["EmissionModule"]["rateOverDistance"] =
        json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": 1.0 });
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

fn sheet_of(uv: Value, cycles: f64) -> Value {
    let mut sheet = json!({ "tilesX": 2, "tilesY": 2, "cycles": cycles, "frameOverTime": [{ "t": 0.0, "v": 0.9 }, { "t": 1.0, "v": 0.9 }] });
    let mut module = json!({ "mode": 0, "timeMode": 0, "animationType": 0, "rowMode": 1, "rowIndex": 0, "flipU": 0.0, "flipV": 0.0, "uvChannelMask": -1,
        "frameOverTime": { "minMaxState": 0, "scalar": 0.9, "minScalar": 0.0 }, "startFrame": { "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 } });
    for (k, v) in uv.as_object().unwrap() {
        module[k] = v.clone();
    }
    operator_sheet(&mut sheet, &module);
    sheet
}

#[test]
fn a_frame_between_two_constants_keeps_its_lower_end_and_takes_no_cycles() {
    let sheet = sheet_of(
        json!({ "frameOverTime": { "minMaxState": 3, "scalar": 0.9, "minScalar": 0.25 } }),
        3.0,
    );
    assert_eq!(sheet["frameMin"][0]["v"], 0.25);
    assert_eq!(sheet["frameMin"][1]["v"], 0.25);
    assert_eq!(sheet["noCycles"], true);
    assert_eq!(sheet["cycles"], 3.0);
    assert!(sheet["startFrame"].is_null() && sheet["row"].is_null());
}

#[test]
fn a_start_frame_and_a_single_row_are_carried() {
    let sheet = sheet_of(
        json!({ "animationType": 1, "startFrame": { "minMaxState": 3, "scalar": 1.0, "minScalar": 0.0 } }),
        1.0,
    );
    assert_eq!(sheet["row"], "random");
    assert_eq!(
        sheet["startFrame"],
        json!({ "mode": "range", "min": 0.0, "max": 1.0 })
    );
    assert!(sheet["noCycles"].is_null() && sheet["frameMin"].is_null());
    assert_eq!(
        sheet_of(
            json!({ "animationType": 1, "rowMode": 0, "rowIndex": 1 }),
            1.0
        )["row"],
        1
    );
}

#[test]
fn a_constant_frame_on_a_whole_sheet_keeps_its_cycles() {
    let sheet = sheet_of(
        json!({ "startFrame": { "minMaxState": 0, "scalar": 0.5, "minScalar": 0.0 } }),
        2.0,
    );
    assert_eq!(sheet["startFrame"], json!({ "mode": "const", "v": 0.5 }));
    assert!(sheet["noCycles"].is_null());
    let unset = sheet_of(
        json!({ "startFrame": { "minMaxState": 3, "scalar": 0.0, "minScalar": 0.0 } }),
        2.0,
    );
    assert!(
        unset["noCycles"].is_null() && unset["startFrame"].is_null(),
        "a start frame of nothing is a constant one"
    );
}

#[test]
fn a_sheet_mode_the_viewer_does_not_read_is_left_alone() {
    let plain = sheet_of(json!({}), 1.0);
    for uv in [
        json!({ "flipU": 1.0 }),
        json!({ "uvChannelMask": 2 }),
        json!({ "mode": 1 }),
        json!({ "timeMode": 1 }),
        json!({ "animationType": 1, "rowMode": 2 }),
        json!({ "frameOverTime": { "minMaxState": 2, "scalar": 1.0, "minScalar": 0.0 } }),
    ] {
        let mut uv = uv;
        uv["startFrame"] = json!({ "minMaxState": 3, "scalar": 1.0, "minScalar": 0.0 });
        if uv["frameOverTime"].is_null() {
            uv["frameOverTime"] = json!({ "minMaxState": 3, "scalar": 0.9, "minScalar": 0.1 });
        }
        assert_eq!(sheet_of(uv, 1.0), plain);
    }
}

#[test]
fn a_slowed_system_with_a_start_delay_takes_the_count() {
    let (mut sys, mut ps) = system(10.0);
    ps["simulationSpeed"] = json!(0.5);
    ps["startDelay"] = json!({ "minMaxState": 0, "scalar": 4.0 });
    sys["simSpeed"] = json!(0.5);
    sys["delay"] = json!(4.0);
    assert!(operator_counted(&sys, &ps));
    sys["delay"] = json!(3.0);
    assert!(
        !operator_counted(&sys, &ps),
        "a delay shorter than the start delay is not this system's own"
    );
}

#[test]
fn two_blend_gradients_keep_the_lower_one() {
    let pair = |state: i64, lo: i64, hi: i64| json!({ "minMaxState": state, "minGradient": { "m_Mode": lo, "m_NumColorKeys": 2 }, "maxGradient": { "m_Mode": hi, "m_NumColorKeys": 3 } });
    assert_eq!(lower_gradient(&pair(3, 0, 0)).unwrap()["m_NumColorKeys"], 2);
    assert!(lower_gradient(&pair(1, 0, 0)).is_none());
    assert!(lower_gradient(&pair(3, 1, 0)).is_none() && lower_gradient(&pair(3, 0, 1)).is_none());
}

fn keyed(mode: i64) -> Value {
    let key = |r: f64, a: f64| json!({ "r": r, "g": 0.0, "b": 0.0, "a": a });
    json!({
        "m_Mode": mode, "m_NumColorKeys": 3, "m_NumAlphaKeys": 2,
        "key0": key(0.25, 0.5), "key1": key(0.5, 1.0), "key2": key(1.0, 0.0),
        "ctime0": 0, "ctime1": 32768, "ctime2": 65535,
        "atime0": 13107, "atime1": 65535,
    })
}

#[test]
fn a_fixed_gradient_steps_each_track_to_the_first_key_at_or_past_the_time() {
    let stops = fixed_stops(&keyed(1)).unwrap();
    let read = |n: usize, k: &str| stops[n][k].as_f64().unwrap();
    assert_eq!(stops.len(), 4);
    assert_eq!((read(0, "t"), read(0, "r"), read(0, "a")), (0.0, 0.25, 0.5));
    assert_eq!((read(1, "r"), read(1, "a")), (0.5, 0.5));
    assert_eq!((read(2, "r"), read(2, "a")), (0.5, 1.0));
    assert_eq!((read(3, "t"), read(3, "r"), read(3, "a")), (1.0, 1.0, 1.0));
}

#[test]
fn a_blend_gradient_or_an_odd_key_count_has_no_fixed_stops() {
    assert!(fixed_stops(&keyed(0)).is_none());
    assert!(fixed_stops(&keyed(2)).is_none());
    let mut one = keyed(1);
    one["m_NumAlphaKeys"] = json!(1);
    assert!(fixed_stops(&one).is_none());
    one["m_NumAlphaKeys"] = json!(9);
    assert!(fixed_stops(&one).is_none());
}

#[test]
fn an_operator_colour_keeps_its_blended_stops_beside_the_fixed_ones() {
    let raw = json!({ "minMaxState": 1, "maxGradient": keyed(1) });
    let blended = json!([{ "t": 0.0, "r": 0.25, "g": 0.0, "b": 0.0, "a": 0.5 }]);
    let mut col = json!({ "mode": "gradient", "stops": blended });
    operator_colour_marks(&mut col, &raw, false);
    assert_eq!(col["stops"], blended);
    assert_eq!(col["stopsFixed"].as_array().unwrap().len(), 4);
    assert!(col.get("pick").is_none());
}

#[test]
fn only_a_random_colour_start_is_read_at_the_particles_draw() {
    let mark = |state: i64, start: bool| {
        let mut col = json!({ "mode": "gradient", "stops": [] });
        operator_colour_marks(
            &mut col,
            &json!({ "minMaxState": state, "maxGradient": keyed(0) }),
            start,
        );
        col
    };
    assert_eq!(mark(4, true)["pick"], json!(true));
    assert!(mark(4, true).get("stopsFixed").is_none());
    assert!(mark(4, false).get("pick").is_none());
    assert!(mark(1, true).get("pick").is_none());
    assert!(mark(3, true).get("pick").is_none());
}

#[test]
fn a_constant_colour_takes_no_mark() {
    let mut col = json!({ "mode": "color", "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 });
    let before = col.clone();
    operator_colour_marks(
        &mut col,
        &json!({ "minMaxState": 4, "maxGradient": keyed(1) }),
        true,
    );
    assert_eq!(col, before);
}
