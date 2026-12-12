use serde_json::{Value, json};
use unpacker::export::avg_effect::{audit_curve_keys, eval_curve, fit_to_unity};
use unpacker::export::mesh::Mat4;
use unpacker::export::particles::{curve_keys, keys_at, pair_form, polynomial_curve, story_scalar};
use unpacker::unity::endian_reader::EndianReader;
use unpacker::unity::object_reader::read_value;
use unpacker::unity::type_tree::TypeTreeNode;

const EXECUTED: &str = include_str!(
    "../../../frontend/src/components/operators/detail/impl/components/dynillust/particles.curveKeys.fixture.json"
);
const UNIT: [[f64; 3]; 3] = [[100.0, 0.0, 0.0], [0.0, 100.0, 0.0], [0.0, 0.0, 100.0]];

fn key(t: f64, v: f64, slope_in: Value, slope_out: Value) -> Value {
    json!({ "time": t, "value": v, "inSlope": slope_in, "outSlope": slope_out, "weightedMode": 0 })
}

fn curve(keys: Vec<Value>) -> Value {
    json!({ "m_Curve": keys, "m_PreInfinity": 2, "m_PostInfinity": 2 })
}

fn smooth() -> Value {
    curve(vec![
        key(0.0, 0.2, json!(0.0), json!(1.5)),
        key(1.0, 1.0, json!(-0.5), json!(0.0)),
    ])
}

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

fn mat4(cols: [[f64; 3]; 3]) -> Mat4 {
    let mut m = [[0.0f32; 4]; 4];
    for (j, c) in cols.iter().enumerate() {
        for i in 0..3 {
            m[i][j] = c[i] as f32;
        }
    }
    m[3][3] = 1.0;
    Mat4(m)
}

fn raw(rows: &Value, weighted: bool) -> Value {
    let slope = |v: &Value| match v.as_f64() {
        Some(x) if x >= 1e39 => json!("inf"),
        Some(x) if x <= -1e39 => json!("-inf"),
        _ => v.clone(),
    };
    curve(
        rows.as_array()
            .unwrap()
            .iter()
            .map(|r| {
                let mut k = key(
                    r[0].as_f64().unwrap(),
                    r[1].as_f64().unwrap(),
                    slope(&r[2]),
                    slope(&r[3]),
                );
                k["weightedMode"] = json!(if weighted { 3 } else { 0 });
                k
            })
            .collect(),
    )
}

#[test]
fn the_polynomial_form_is_taken_exactly_where_the_engines_build_routine_took_it() {
    let cases: Vec<Value> = serde_json::from_str(EXECUTED).unwrap();
    assert_eq!(cases.len(), 30);
    let mut taken = 0;
    for c in &cases {
        let weighted = c["weighted"] == json!(true);
        let high = polynomial_curve(&raw(&c["hi"], weighted));
        let both = high && (c["lo"].is_null() || polynomial_curve(&raw(&c["lo"], false)));
        assert_eq!(json!(both), c["p"], "{}", c["name"]);
        taken += usize::from(both);
    }
    assert_eq!(taken, 12);
}

#[test]
fn the_polynomial_form_ends_at_the_engines_bounds_on_the_first_key_and_the_last_step() {
    let from = |t0: f64| {
        curve(vec![
            key(t0, 0.2, json!(0.0), json!(1.5)),
            key(1.0, 1.0, json!(-0.5), json!(0.0)),
        ])
    };
    assert!(polynomial_curve(&from(0.00009)));
    assert!(!polynomial_curve(&from(0.0005)));
    assert!(polynomial_curve(&from(-0.00009)));
    assert!(!polynomial_curve(&from(-0.01)));
    let stepped = |last: f64, slope: &str| {
        curve(vec![
            key(0.0, 0.5, json!(0.0), json!(slope)),
            key(1.0, last, json!(slope), json!(0.0)),
        ])
    };
    assert!(!polynomial_curve(&stepped(0.500_000_06, "inf")));
    assert!(polynomial_curve(&stepped(0.5 + 1e-10, "inf")));
    assert!(!polynomial_curve(&stepped(0.75, "inf")));
    assert!(!polynomial_curve(&stepped(0.75, "-inf")));
    assert!(polynomial_curve(&stepped(0.5, "-inf")));
    let three = curve(vec![
        key(0.0, 0.2, json!(0.0), json!(1.5)),
        key(0.4, 0.7, json!(0.3), json!(0.3)),
        key(1.0, 1.0, json!(-0.5), json!(0.0)),
    ]);
    assert_eq!(curve_keys(&three, 1.0, 1.0)["p"], json!(true));
    assert_eq!(
        curve_keys(&three, 1.0, 1.0)["keys"]
            .as_array()
            .map(Vec::len),
        Some(3)
    );
}

#[test]
fn the_audit_holds_a_table_a_few_parts_in_a_million_off_its_keys_on_either_velocity_axis() {
    let off = |by: f64| {
        let mut meta = json!({ "systems": [keyed_system()] });
        let v = meta["systems"][0]["startSpeed"]["curve"][7]["v"]
            .as_f64()
            .unwrap();
        meta["systems"][0]["startSpeed"]["curve"][7]["v"] = json!(v * (1.0 + by));
        audit_curve_keys(&mut meta);
        needs(&meta["systems"][0]).contains(&"curveKeyDrift".to_string())
    };
    assert!(off(0.05));
    assert!(off(3e-6));
    assert!(!off(1e-7));
    let constant = |v: f64| json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 });
    let mut ps = particle_system();
    ps["VelocityModule"] = json!({
        "enabled": true, "inWorldSpace": false,
        "x": { "minMaxState": 1, "scalar": 3.0, "minScalar": 0.0, "maxCurve": smooth() },
        "y": { "minMaxState": 1, "scalar": 2.0, "minScalar": 0.0, "maxCurve": smooth() },
        "z": constant(0.0),
    });
    let mut s = json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 } });
    fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
    for axis in ["x", "y"] {
        let mut meta = json!({ "systems": [s.clone()] });
        let v = meta["systems"][0]["velocityOverLife"]["curve"][5][axis]
            .as_f64()
            .unwrap();
        meta["systems"][0]["velocityOverLife"]["curve"][5][axis] = json!(v * 1.001);
        audit_curve_keys(&mut meta);
        assert!(
            needs(&meta["systems"][0]).contains(&"curveKeyDrift".to_string()),
            "{axis}"
        );
    }
}

#[test]
fn the_keys_carry_time_value_and_slopes_with_an_infinite_slope_keeping_its_sign() {
    let c = curve(vec![
        key(0.0, 1.0, json!(0.0), json!("inf")),
        key(0.25, 3.0, json!("inf"), json!("-inf")),
        key(0.5, 2.0, json!("-inf"), Value::Null),
        key(1.0, 4.0, Value::Null, json!(0.5)),
    ]);
    let k = curve_keys(&c, 2.5, 100.0);
    assert_eq!(
        k["keys"],
        json!([
            [0.0, 1.0, 0.0, 1e39],
            [0.25, 3.0, 1e39, -1e39],
            [0.5, 2.0, -1e39, 1e39],
            [1.0, 4.0, 1e39, 0.5]
        ])
    );
    assert_eq!((k["s"].as_f64(), k["m"].as_f64()), (Some(2.5), Some(100.0)));
    assert!(k.get("p").is_none() && k.get("held").is_none());
    assert_eq!(curve_keys(&smooth(), 1.0, 1.0)["p"], json!(true));
}

#[test]
fn a_curve_the_port_does_not_cover_is_held_by_name() {
    let held = |c: &Value| curve_keys(c, 1.0, 1.0)["held"].clone();
    let mut weighted = smooth();
    weighted["m_Curve"][0]["weightedMode"] = json!(2);
    assert_eq!(held(&weighted), json!("curveWeighted"));
    weighted["m_Curve"][0]["weightedMode"] = json!(1);
    assert_eq!(held(&weighted), Value::Null);
    weighted["m_Curve"][1]["weightedMode"] = json!(1);
    assert_eq!(held(&weighted), json!("curveWeighted"));
    weighted["m_Curve"][1]["inSlope"] = json!("inf");
    assert_eq!(held(&weighted), Value::Null);
    let mut tied = smooth();
    tied["m_Curve"][1]["time"] = json!(0.0);
    assert_eq!(held(&tied), json!("curveKeyShape"));
    let mut broken = smooth();
    broken["m_Curve"][0]["outSlope"] = json!("nan");
    assert_eq!(held(&broken), json!("curveKeyShape"));
    broken["m_Curve"][0]["outSlope"] = json!(1.0);
    broken["m_Curve"][0]["value"] = json!("inf");
    assert_eq!(held(&broken), json!("curveKeyShape"));
    let mut short = curve(vec![
        key(0.2, 0.0, json!(0.0), json!(1.0)),
        key(0.8, 1.0, json!(1.0), json!(0.0)),
    ]);
    assert_eq!(held(&short), Value::Null);
    short["m_PreInfinity"] = json!(1);
    assert_eq!(held(&short), json!("curveKeyShape"));
    short["m_PreInfinity"] = json!(2);
    short["m_PostInfinity"] = json!(0);
    assert_eq!(held(&short), json!("curveKeyShape"));
    let mut whole = smooth();
    whole["m_PostInfinity"] = json!(1);
    assert_eq!(held(&whole), Value::Null);
    whole["m_Curve"][0]["time"] = json!(0.00005);
    whole["m_PreInfinity"] = json!(1);
    assert_eq!(curve_keys(&whole, 1.0, 1.0)["p"], json!(true));
    assert_eq!(held(&whole), Value::Null);
}

#[test]
fn a_story_value_between_two_curves_puts_both_on_the_upper_scalar_and_one_form() {
    let low = curve(vec![
        key(0.0, 0.5, json!(0.0), json!(0.0)),
        key(0.4, 0.3, json!(0.0), json!(0.0)),
        key(0.7, 0.2, json!(0.0), json!(0.0)),
        key(1.0, 0.1, json!(0.0), json!(0.0)),
    ]);
    let v = json!({ "minMaxState": 2, "scalar": 10.0, "minScalar": 2.0, "maxCurve": smooth(), "minCurve": low });
    let s = story_scalar(&v, 3.0);
    assert_eq!(s["mode"], json!("rangeCurve"));
    assert_eq!(s["min"][0]["v"], json!(0.5 * 10.0 * 3.0));
    assert_eq!(s["max"][0]["v"], json!(0.2 * 10.0 * 3.0));
    for side in ["min", "max"] {
        let k = &s[side][0]["k"];
        assert_eq!((k["s"].as_f64(), k["m"].as_f64()), (Some(10.0), Some(3.0)));
        assert!(k.get("p").is_none(), "{side}");
    }
    let one = json!({ "minMaxState": 2, "scalar": 10.0, "minScalar": 2.0, "maxCurve": smooth(), "minCurve": smooth() });
    let s = story_scalar(&one, 1.0);
    assert_eq!(s["min"][0]["k"]["p"], json!(true));
    assert_eq!(s["max"][0]["k"]["p"], json!(true));
    let mut bare = vec![json!({ "t": 0.0, "v": 1.0 })];
    let mut keyed = vec![json!({ "t": 0.0, "v": 1.0, "k": { "p": true } })];
    pair_form(&mut bare, &mut keyed);
    assert_eq!(bare[0], json!({ "t": 0.0, "v": 1.0 }));
    assert!(keyed[0]["k"].get("p").is_none());
}

#[test]
fn a_stepped_table_holds_the_left_key_or_the_right_one_under_a_negative_slope_and_agrees_with_its_keys()
 {
    let c = curve(vec![
        key(0.0, 1.0, json!(0.0), json!("inf")),
        key(0.5, 3.0, json!("inf"), json!("-inf")),
        key(0.75, 2.0, json!(0.0), json!(1.0)),
        key(1.0, 4.0, json!(-2.0), json!(0.0)),
    ]);
    let s = story_scalar(
        &json!({ "minMaxState": 1, "scalar": 2.0, "maxCurve": c.clone() }),
        5.0,
    );
    let pts = s["curve"].as_array().unwrap();
    let at = |n: usize| (pts[n]["t"].as_f64().unwrap(), pts[n]["v"].as_f64().unwrap());
    assert_eq!(at(0), (0.0, 10.0));
    assert_eq!(at(1), (f64::from_bits(0.5f64.to_bits() - 1), 10.0));
    assert_eq!(at(2), (0.5, 20.0));
    assert_eq!(at(3), (0.75, 20.0));
    assert_eq!(pts.len(), 4 + 1 + 63);
    let ramp = curve(vec![
        key(0.0, 1.0, json!(0.0), json!(2.0)),
        key(0.5, 3.0, json!(4.0), json!("-inf")),
        key(1.0, 7.0, json!(0.0), json!(0.0)),
    ]);
    let r = story_scalar(
        &json!({ "minMaxState": 1, "scalar": 1.0, "maxCurve": ramp }),
        1.0,
    );
    let end = &r["curve"][64];
    assert_eq!(
        (end["t"].as_f64(), end["v"].as_f64()),
        (Some(f64::from_bits(0.5f64.to_bits() - 1)), Some(3.0))
    );
    assert_eq!(r["curve"][65], json!({ "t": 0.5, "v": 7.0 }));
    assert_eq!(r["curve"][66], json!({ "t": 1.0, "v": 7.0 }));
    let k = &pts[0]["k"];
    for p in pts {
        let (t, v) = (p["t"].as_f64().unwrap(), p["v"].as_f64().unwrap());
        assert!((keys_at(k, t).unwrap() - v).abs() < 1e-9, "{t}");
    }
    assert_eq!(keys_at(k, 0.6), Some(20.0));
    assert_eq!(keys_at(k, 0.3), Some(10.0));
    assert_eq!(keys_at(k, 2.0), Some(40.0));
    assert_eq!(keys_at(k, -1.0), Some(10.0));
    assert_eq!(eval_curve(&c, 0.3), 1.0);
    assert_eq!(eval_curve(&c, 0.6), 2.0);
    assert!(
        (eval_curve(&smooth(), 0.5) - (0.2 * 0.5 + 0.125 * 1.5 + 0.5 + 0.125 * 0.5)).abs() < 1e-12
    );
    let mut shifted = pts[0]["k"].clone();
    shifted["a"] = json!(-3.0);
    assert_eq!(keys_at(&shifted, 0.6), Some(17.0));
}

fn keyed_system() -> Value {
    let v = json!({ "minMaxState": 1, "scalar": 2.0, "maxCurve": smooth() });
    json!({ "name": "s", "startSpeed": story_scalar(&v, 100.0), "sizeOverLife": story_scalar(&v, 1.0)["curve"] })
}

#[test]
fn the_audit_names_the_feature_and_drops_keys_a_rewritten_table_no_longer_agrees_with() {
    let mut meta = json!({ "systems": [keyed_system(), keyed_system(), keyed_system(), { "name": "plain", "sizeOverLife": [{ "t": 0.0, "v": 1.0 }] }] });
    meta["systems"][1]["startSpeed"]["curve"][7]["v"] = json!(1e3);
    meta["systems"][2]["sizeOverLife"][0]["k"]["held"] = json!("curveWeighted");
    meta["systems"][2]["ramDisturbIntensityKeys"] = json!({});
    audit_curve_keys(&mut meta);
    let sys = |n: usize| meta["systems"][n].clone();
    assert_eq!(needs(&sys(0)), vec!["curveKeys"]);
    assert!(sys(0)["startSpeed"]["curve"][0]["k"].is_object());
    assert_eq!(needs(&sys(1)), vec!["curveKeys", "curveKeyDrift"]);
    assert!(sys(1)["startSpeed"]["curve"][0].get("k").is_none());
    assert!(sys(1)["sizeOverLife"][0]["k"].is_object());
    assert_eq!(needs(&sys(2)), vec!["curveKeys", "curveWeighted"]);
    assert!(sys(2)["sizeOverLife"][0].get("k").is_none());
    assert!(sys(2).get("ramDisturbIntensityKeys").is_none());
    assert!(needs(&sys(3)).is_empty());
}

#[test]
fn the_audit_passes_a_stepped_table_whose_edge_a_text_round_trip_moved_by_one_double() {
    let c = curve(vec![
        key(0.0, 1.0, json!(0.0), json!("inf")),
        key(1.0, 3.0, json!("inf"), json!(0.0)),
    ]);
    let mut sys = json!({ "name": "s", "sizeOverLife": story_scalar(&json!({ "minMaxState": 1, "scalar": 1.0, "maxCurve": c }), 1.0)["curve"] });
    assert_eq!(sys["sizeOverLife"][1]["v"], json!(1.0));
    sys["sizeOverLife"][1]["t"] = json!(1.0);
    let mut meta = json!({ "systems": [sys] });
    audit_curve_keys(&mut meta);
    assert_eq!(needs(&meta["systems"][0]), vec!["curveKeys"]);
}

fn particle_system() -> Value {
    let constant = |v: f64| json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 });
    json!({
        "moveWithTransform": 0,
        "ShapeModule": { "enabled": false },
        "InitialModule": { "startSpeed": constant(1.0), "startRotation": constant(0.0) },
    })
}

#[test]
fn the_size_refit_carries_the_keys_of_both_curves_on_the_one_scalar() {
    let low = curve(vec![
        key(0.0, 0.5, json!(0.0), json!(0.0)),
        key(1.0, 0.25, json!(0.0), json!(0.0)),
    ]);
    let mut ps = particle_system();
    ps["SizeModule"] = json!({ "enabled": true, "curve": { "minMaxState": 2, "scalar": 4.0, "minScalar": 9.0, "maxCurve": smooth(), "minCurve": low } });
    let mut s = json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 }, "sizeOverLife": [{ "t": 0.0, "v": 0.0 }] });
    fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
    for (side, first) in [("sizeOverLife", 0.8), ("sizeOverLifeMin", 2.0)] {
        assert_eq!(s[side].as_array().unwrap().len(), 17, "{side}");
        assert_eq!(s[side][0]["v"], json!(first));
        let k = &s[side][0]["k"];
        assert_eq!(
            (k["s"].as_f64(), k["m"].as_f64(), &k["p"]),
            (Some(4.0), Some(1.0), &json!(true))
        );
    }
    assert_eq!(
        s["sizeOverLifeMin"][0]["k"]["keys"][1],
        json!([1.0, 0.25, 0.0, 0.0])
    );
    let mut meta = json!({ "systems": [s] });
    audit_curve_keys(&mut meta);
    assert!(needs(&meta["systems"][0]).contains(&"curveKeys".to_string()));
    assert!(!needs(&meta["systems"][0]).contains(&"curveKeyDrift".to_string()));
    ps["SizeModule"]["curve"]["minMaxState"] = json!(3);
    let mut flat = json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 } });
    fit_to_unity(&mut flat, &mat4(UNIT), [1.0; 3], &ps);
    assert!(flat["sizeOverLife"][0].get("k").is_none());
    assert_eq!(flat["sizeOverLifeMin"][0]["v"], json!(9.0));
}

#[test]
fn the_velocity_refit_carries_each_axis_as_keys_or_a_constant_and_the_rows_that_mix_them() {
    let constant = |v: f64| json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 });
    let stepped = curve(vec![
        key(0.0, 1.0, json!("inf"), json!("inf")),
        key(0.1, 0.0, json!("inf"), json!("inf")),
    ]);
    let mut ps = particle_system();
    ps["VelocityModule"] = json!({
        "enabled": true, "inWorldSpace": false,
        "x": { "minMaxState": 1, "scalar": 3.0, "minScalar": 0.0, "maxCurve": stepped },
        "y": { "minMaxState": 3, "scalar": 2.0, "minScalar": -1.0 },
        "z": constant(0.5),
    });
    let mut s = json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 } });
    fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
    let vol = &s["velocityOverLife"];
    let (k, low) = (&vol["curve"][0]["k"], &vol["curveMin"][0]["k"]);
    assert_eq!(
        k["ax"][0]["keys"],
        json!([[0.0, 1.0, 1e39, 1e39], [0.1, 0.0, 1e39, 1e39]])
    );
    assert_eq!(k["ax"][0]["s"], json!(3.0));
    assert_eq!(
        (&k["ax"][1], &k["ax"][2]),
        (&json!({ "c": 2.0 }), &json!({ "c": 0.5 }))
    );
    assert_eq!(low["ax"][1], json!({ "c": -1.0 }));
    assert_eq!(k["b"], low["b"]);
    let row = |n: usize| -> Vec<f64> { serde_json::from_value(k["b"][n].clone()).unwrap() };
    let at = |n: usize, axis: &str| vol["curve"][n][axis].as_f64().unwrap();
    for (n, x) in [(0usize, 3.0), (1, 3.0), (2, 0.0), (16, 0.0)] {
        for (axis, r) in [("x", row(0)), ("y", row(1))] {
            assert!(
                (at(n, axis) - (r[0] * x + r[1] * 2.0 + r[2] * 0.5)).abs() < 1e-9,
                "{n} {axis}"
            );
        }
    }
    let turned = [[0.0, 100.0, 0.0], [-100.0, 0.0, 0.0], [0.0, 0.0, 100.0]];
    let mut local = json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 } });
    fit_to_unity(&mut local, &mat4(turned), [1.0; 3], &ps);
    let rows = |v: &Value| -> Vec<Vec<f64>> {
        serde_json::from_value(v["velocityOverLife"]["curve"][0]["k"]["b"].clone()).unwrap()
    };
    assert!(rows(&local)[0][1].abs() > 50.0 && rows(&local)[0][0].abs() < 1e-6);
    ps["VelocityModule"]["inWorldSpace"] = json!(true);
    let mut world = json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 } });
    fit_to_unity(&mut world, &mat4(turned), [1.0; 3], &ps);
    assert_eq!(
        rows(&world),
        vec![
            vec![100.0, 0.0, 0.0],
            vec![0.0, 100.0, 0.0],
            vec![0.0, 0.0, 100.0]
        ]
    );
    let mut meta = json!({ "systems": [s.clone(), s] });
    meta["systems"][1]["velocityOverLife"]["curve"][3]["x"] = json!(12345.0);
    audit_curve_keys(&mut meta);
    assert!(!needs(&meta["systems"][0]).contains(&"curveKeyDrift".to_string()));
    assert!(meta["systems"][0]["velocityOverLife"]["curve"][0]["k"].is_object());
    assert!(needs(&meta["systems"][1]).contains(&"curveKeyDrift".to_string()));
    assert!(
        meta["systems"][1]["velocityOverLife"]["curve"][0]
            .get("k")
            .is_none()
    );
    assert!(meta["systems"][1]["velocityOverLife"]["curveMin"][0]["k"].is_object());
}

#[test]
fn the_signed_read_keeps_what_a_non_finite_float_was() {
    let node = TypeTreeNode {
        type_name: "float".to_string(),
        name: "outSlope".to_string(),
        byte_size: 4,
        version: 0,
        level: 1,
        type_flags: 0,
        meta_flag: 0,
        children: vec![],
    };
    let read = |x: f32, signed: bool| {
        let bytes = x.to_le_bytes();
        let mut r = EndianReader::new(&bytes, false);
        r.signed = signed;
        read_value(&mut r, &node).unwrap()
    };
    assert_eq!(read(f32::INFINITY, true), json!("inf"));
    assert_eq!(read(f32::NEG_INFINITY, true), json!("-inf"));
    assert_eq!(read(f32::NAN, true), json!("nan"));
    assert_eq!(read(1.5, true), json!(1.5));
    assert_eq!(read(f32::NEG_INFINITY, false), Value::Null);
    assert_eq!(read(-0.25, false), json!(-0.25));
}

#[test]
fn a_trail_that_takes_a_start_colour_a_mesh_tints_is_held() {
    let own = json!({ "joints": { "own": { "start": {} } } });
    let mut meta = json!({ "systems": [
        { "name": "a", "storyNeeds": ["shapeMeshColor"], "trail": own },
        { "name": "b", "storyNeeds": ["shapeMeshColor"], "trail": { "joints": {} } },
        { "name": "c", "trail": own },
    ] });
    audit_curve_keys(&mut meta);
    assert_eq!(
        needs(&meta["systems"][0]),
        vec!["shapeMeshColor", "trailOwnTint"]
    );
    assert_eq!(needs(&meta["systems"][1]), vec!["shapeMeshColor"]);
    assert!(needs(&meta["systems"][2]).is_empty());
}
