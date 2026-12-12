use serde_json::{Value, json};
use unpacker::export::anim::decode_curve_raw;
use unpacker::export::avg_effect::{
    audit_curve_keys, fit_to_unity, retune, story_depth, story_renderer,
};
use unpacker::export::mesh::Mat4;
use unpacker::export::particles::{module_form, scalar_keys, story_scalar};

const UNIT: [[f64; 3]; 3] = [[100.0, 0.0, 0.0], [0.0, 100.0, 0.0], [0.0, 0.0, 100.0]];

fn key(t: f64, v: f64, slope_in: f64, slope_out: f64) -> Value {
    json!({ "time": t, "value": v, "inSlope": slope_in, "outSlope": slope_out, "weightedMode": 0 })
}

fn curve(keys: Vec<Value>) -> Value {
    json!({ "m_Curve": keys, "m_PreInfinity": 2, "m_PostInfinity": 2 })
}

fn smooth(from: f64, to: f64) -> Value {
    curve(vec![key(0.0, from, 0.0, 0.0), key(1.0, to, 0.0, 0.0)])
}

fn four_keys() -> Value {
    curve(vec![
        key(0.0, 0.1, 0.0, 3.0),
        key(0.2, 0.9, 0.5, -1.0),
        key(0.6, 0.4, -2.0, 0.7),
        key(1.0, 1.1, 0.3, 0.0),
    ])
}

fn one(scalar: f64, c: Value) -> Value {
    json!({ "minMaxState": 1, "scalar": scalar, "minScalar": 0.0, "maxCurve": c })
}

fn two(scalar: f64, low: Value, high: Value) -> Value {
    json!({ "minMaxState": 2, "scalar": scalar, "minScalar": 0.0, "minCurve": low, "maxCurve": high })
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn between(low: f64, high: f64) -> Value {
    json!({ "minMaxState": 3, "scalar": high, "minScalar": low })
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

fn particle_system() -> Value {
    json!({
        "moveWithTransform": 0,
        "ShapeModule": { "enabled": false },
        "InitialModule": { "startSpeed": constant(1.0), "startRotation": constant(0.0) },
    })
}

fn system(mode: &str) -> Value {
    json!({ "renderMode": mode, "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 }, "startSize": { "mode": "const", "v": 20.0 } })
}

fn fitted(ps: &Value, cols: [[f64; 3]; 3], sys: Value) -> Value {
    let mut s = sys;
    fit_to_unity(&mut s, &mat4(cols), [1.0; 3], ps);
    s
}

fn flags(table: &Value) -> Vec<bool> {
    table[0]["k"]["ax"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["p"] == json!(true))
        .collect()
}

#[test]
fn a_module_takes_the_polynomial_form_only_when_every_one_of_its_curves_allows_it() {
    let mut all = [json!({ "p": true }), json!({ "p": true, "s": 2.0 })];
    module_form(&mut all.iter_mut().collect::<Vec<_>>());
    assert_eq!(all[1], json!({ "p": true, "s": 2.0 }));
    let mut mixed = [
        json!({ "p": true, "s": 2.0 }),
        json!({ "s": 1.0 }),
        json!({ "p": true }),
    ];
    module_form(&mut mixed.iter_mut().collect::<Vec<_>>());
    assert_eq!(mixed, [json!({ "s": 2.0 }), json!({ "s": 1.0 }), json!({})]);
    let mut with_constant = [json!({ "p": true }), json!({ "c": 3.0 })];
    module_form(&mut with_constant.iter_mut().collect::<Vec<_>>());
    assert_eq!(with_constant, [json!({}), json!({ "c": 3.0 })]);
    let mut ranged = story_scalar(&two(1.0, smooth(0.0, 1.0), smooth(1.0, 2.0)), 1.0);
    assert_eq!(scalar_keys(&mut ranged).len(), 2);
    let mut single = story_scalar(&one(1.0, smooth(0.0, 1.0)), 1.0);
    assert_eq!(scalar_keys(&mut single)[0]["p"], json!(true));
    assert!(scalar_keys(&mut json!({ "mode": "range", "min": 1.0, "max": 2.0 })).is_empty());
    assert!(scalar_keys(&mut Value::Null).is_empty());
}

#[test]
fn the_velocity_refit_keeps_three_rows_the_depth_of_every_point_and_one_form_a_module() {
    let mut ps = particle_system();
    ps["VelocityModule"] = json!({
        "enabled": true, "inWorldSpace": false,
        "x": one(2.0, smooth(0.0, 1.0)), "y": one(1.0, smooth(1.0, 0.5)), "z": one(3.0, smooth(0.5, 0.25)),
    });
    let frame = [[0.0, 100.0, 0.0], [0.0, 0.0, 100.0], [100.0, 0.0, 0.0]];
    let s = fitted(&ps, frame, system("billboard"));
    let vol = &s["velocityOverLife"];
    assert_eq!(
        vol["curve"][0]["k"]["b"],
        json!([[0.0, 0.0, 100.0], [100.0, 0.0, 0.0], [0.0, 100.0, 0.0]])
    );
    let p = &vol["curve"][16];
    assert_eq!(
        (p["x"].as_f64(), p["y"].as_f64(), p["z"].as_f64()),
        (Some(75.0), Some(200.0), Some(50.0))
    );
    assert_eq!(vol["v3"], json!([75.0, 200.0, 50.0]));
    assert_eq!(
        (vol["x"].as_f64(), vol["y"].as_f64()),
        (Some(75.0), Some(200.0))
    );
    assert_eq!(flags(&vol["curve"]), [true, true, true]);
    assert!(vol.get("curveMin").is_none());
    assert!(!needs(&s).contains(&"volAxes".to_string()));
    assert!(!needs(&s).contains(&"axisStates".to_string()));

    ps["VelocityModule"]["z"] = one(3.0, four_keys());
    let s = fitted(&ps, frame, system("billboard"));
    assert_eq!(
        flags(&s["velocityOverLife"]["curve"]),
        [false, false, false]
    );

    ps["VelocityModule"]["inWorldSpace"] = json!(true);
    let s = fitted(&ps, frame, system("billboard"));
    assert_eq!(
        s["velocityOverLife"]["curve"][0]["k"]["b"],
        json!([[100.0, 0.0, 0.0], [0.0, 100.0, 0.0], [0.0, 0.0, 100.0]])
    );
    assert_eq!(s["velocityOverLife"]["space"], json!("world"));
}

#[test]
fn a_ranged_velocity_asks_for_a_draw_an_axis_and_takes_its_form_from_both_curves_of_every_axis() {
    let mut ps = particle_system();
    let good = || two(1.0, smooth(0.0, 0.5), smooth(1.0, 2.0));
    ps["VelocityModule"] =
        json!({ "enabled": true, "inWorldSpace": false, "x": good(), "y": good(), "z": good() });
    let s = fitted(&ps, UNIT, system("billboard"));
    let vol = &s["velocityOverLife"];
    assert_eq!(flags(&vol["curve"]), [true, true, true]);
    assert_eq!(flags(&vol["curveMin"]), [true, true, true]);
    assert_eq!(vol["curveMin"][0]["k"]["ax"][1]["keys"][1][1], json!(0.5));
    assert_eq!(vol["curve"][0]["k"]["ax"][1]["keys"][1][1], json!(2.0));
    assert_eq!(vol["curveMin"][16]["z"], json!(50.0));
    assert!(
        needs(&s).contains(&"volRange".to_string()) && needs(&s).contains(&"volAxes".to_string())
    );

    ps["VelocityModule"]["y"] = two(1.0, four_keys(), smooth(1.0, 2.0));
    let s = fitted(&ps, UNIT, system("billboard"));
    assert_eq!(
        flags(&s["velocityOverLife"]["curve"]),
        [false, false, false]
    );
    assert_eq!(
        flags(&s["velocityOverLife"]["curveMin"]),
        [false, false, false]
    );

    ps["VelocityModule"]["y"] = between(-1.0, 1.0);
    let s = fitted(&ps, UNIT, system("billboard"));
    assert!(needs(&s).contains(&"axisStates".to_string()));
    ps["VelocityModule"]["x"] = between(-2.0, 2.0);
    ps["VelocityModule"]["z"] = between(0.0, 0.0);
    let s = fitted(&ps, UNIT, system("billboard"));
    assert!(!needs(&s).contains(&"axisStates".to_string()));
    assert_eq!(
        s["velocityOverLife"]["curveMin"][0]["k"]["ax"],
        json!([{ "c": -2.0 }, { "c": -1.0 }, { "c": 0.0 }])
    );
}

#[test]
fn the_force_refit_carries_curves_and_ranges_where_the_collector_kept_one_constant() {
    let mut ps = particle_system();
    let collected = json!({ "x": 1.0, "y": 1.0, "space": "screen" });
    let with = |f: &Value| {
        let mut s = system("billboard");
        s["forceOverLife"] = f.clone();
        s
    };
    ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": constant(2.0), "y": constant(-3.0), "z": constant(0.5) });
    let s = fitted(&ps, UNIT, with(&collected));
    assert_eq!(
        s["forceOverLife"],
        json!({ "space": "screen", "x": 200.0, "y": -300.0, "v3": [200.0, -300.0, 50.0] })
    );
    assert!(!needs(&s).contains(&"forceCurve".to_string()));

    ps["ForceModule"]["x"] = one(2.0, smooth(0.0, 1.0));
    ps["ForceModule"]["y"] = one(1.0, smooth(1.0, 1.0));
    ps["ForceModule"]["z"] = one(1.0, smooth(0.0, 0.0));
    let s = fitted(&ps, UNIT, with(&collected));
    let f = &s["forceOverLife"];
    assert_eq!(f["curve"].as_array().unwrap().len(), 17);
    assert_eq!(
        (f["curve"][16]["x"].as_f64(), f["curve"][16]["y"].as_f64()),
        (Some(200.0), Some(100.0))
    );
    assert_eq!(f["curve"][0]["k"]["ax"][0]["s"], json!(2.0));
    assert_eq!(flags(&f["curve"]), [true, true, true]);
    assert!(f.get("curveMin").is_none());
    assert!(needs(&s).contains(&"forceCurve".to_string()));

    ps["ForceModule"]["x"] = one(0.004, smooth(0.0, 1.0));
    let slight = fitted(&ps, UNIT, with(&collected));
    assert!(slight["forceOverLife"]["curve"].is_array());
    assert!(needs(&slight).contains(&"forceCurve".to_string()));

    for axis in ["x", "y", "z"] {
        ps["ForceModule"][axis] = between(-1.0, 1.0);
    }
    let s = fitted(&ps, UNIT, with(&collected));
    let f = &s["forceOverLife"];
    assert_eq!(
        f["curveMin"][0]["k"]["ax"],
        json!([{ "c": -1.0 }, { "c": -1.0 }, { "c": -1.0 }])
    );
    assert_eq!(
        f["curve"][0]["k"]["ax"],
        json!([{ "c": 1.0 }, { "c": 1.0 }, { "c": 1.0 }])
    );
    assert_eq!(f["curveMin"][3]["x"], json!(-100.0));
    assert!(needs(&s).contains(&"forceCurve".to_string()));
    ps["ForceModule"]["z"] = constant(0.0);
    assert!(needs(&fitted(&ps, UNIT, with(&collected))).contains(&"axisStates".to_string()));

    ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": true, "x": constant(2.0), "y": constant(1.0), "z": constant(0.0) });
    let wide = [[300.0, 0.0, 0.0], [0.0, 300.0, 0.0], [0.0, 0.0, 300.0]];
    let s = fitted(
        &ps,
        wide,
        with(&json!({ "x": 9.0, "y": 9.0, "space": "world" })),
    );
    assert_eq!(
        s["forceOverLife"],
        json!({ "space": "world", "x": 200.0, "y": 100.0, "v3": [200.0, 100.0, 0.0] })
    );
    let local = json!({ "enabled": true, "inWorldSpace": false, "x": constant(2.0), "y": constant(1.0), "z": constant(0.0) });
    ps["ForceModule"] = local;
    let s = fitted(&ps, wide, with(&collected));
    assert_eq!(s["forceOverLife"]["x"], json!(600.0));

    let bare = fitted(&ps, UNIT, system("billboard"));
    assert!(bare.get("forceOverLife").is_none());
    ps["ForceModule"]["enabled"] = json!(false);
    let off = fitted(&ps, UNIT, with(&collected));
    assert!(
        off["forceOverLife"].get("v3").is_none() && off["forceOverLife"].get("curve").is_none()
    );
}

#[test]
fn size_over_lifetime_with_separate_axes_gives_a_quad_its_own_y_curve() {
    let mut ps = particle_system();
    ps["SizeModule"] = json!({
        "enabled": true, "separateAxes": true,
        "curve": one(1.0, smooth(1.0, 0.5)), "y": one(5.0, smooth(0.2, 1.0)), "z": one(1.0, smooth(1.0, 1.0)),
    });
    for mode in ["billboard", "stretch"] {
        let s = fitted(&ps, UNIT, system(mode));
        let y = &s["sizeAxes"]["y"];
        assert_eq!(y["mode"], json!("curve"), "{mode}");
        assert_eq!(y["curve"][0]["v"], json!(1.0));
        let k = &y["curve"][0]["k"];
        assert_eq!(
            (k["s"].as_f64(), k["m"].as_f64(), &k["p"]),
            (Some(5.0), Some(1.0), &json!(true))
        );
        assert!(needs(&s).contains(&"sizeAxes".to_string()));
        assert!(!needs(&s).contains(&"sizeRange".to_string()));
    }
    let mesh = fitted(&ps, UNIT, system("mesh"));
    assert!(needs(&mesh).contains(&"sizeAxesMesh".to_string()));
    assert!(!needs(&mesh).contains(&"sizeAxes".to_string()));
    let none = fitted(&ps, UNIT, system("none"));
    assert!(none.get("sizeAxes").is_none() && !needs(&none).contains(&"sizeAxesMesh".to_string()));

    ps["SizeModule"]["y"] = between(0.5, 2.0);
    let s = fitted(&ps, UNIT, system("billboard"));
    assert_eq!(
        s["sizeAxes"]["y"],
        json!({ "mode": "range", "min": 0.5, "max": 2.0 })
    );
    assert!(needs(&s).contains(&"sizeRange".to_string()));
    ps["SizeModule"]["y"] = two(2.0, smooth(0.1, 0.2), smooth(0.5, 1.0));
    let s = fitted(&ps, UNIT, system("billboard"));
    assert_eq!(s["sizeAxes"]["y"]["mode"], json!("rangeCurve"));
    assert_eq!(s["sizeAxes"]["y"]["min"][0]["k"]["s"], json!(2.0));
    assert!(needs(&s).contains(&"sizeRange".to_string()));

    ps["SizeModule"]["separateAxes"] = json!(false);
    let s = fitted(&ps, UNIT, system("billboard"));
    assert!(s.get("sizeAxes").is_none() && !needs(&s).contains(&"sizeAxes".to_string()));
    ps["SizeModule"]["separateAxes"] = json!(true);
    ps["SizeModule"]["enabled"] = json!(false);
    assert!(
        fitted(&ps, UNIT, system("billboard"))
            .get("sizeAxes")
            .is_none()
    );
}

#[test]
fn the_renderer_holds_a_per_axis_size_it_cannot_follow_and_limits_the_larger_grown_side() {
    let ps = particle_system();
    let axes = |y: f64| json!({ "y": { "mode": "curve", "curve": [{ "t": 0.0, "v": 1.0 }, { "t": 1.0, "v": y }] } });
    let run = |mut s: Value, renderer: Value| {
        story_renderer(&mut s, &ps, &renderer, 0, false);
        s
    };
    let quad = json!({ "m_RenderMode": 0, "m_MaxParticleSize": 0.5 });
    let mut s = system("billboard");
    s["sizeAxes"] = axes(2.0);
    assert!(needs(&run(s.clone(), quad.clone())).is_empty());
    for mode in [2, 3] {
        let held = run(
            s.clone(),
            json!({ "m_RenderMode": mode, "m_MaxParticleSize": 0.5 }),
        );
        assert_eq!(needs(&held), vec!["sizeAxesMode"], "{mode}");
    }
    let plain = run(
        system("billboard"),
        json!({ "m_RenderMode": 2, "m_MaxParticleSize": 0.5 }),
    );
    assert!(needs(&plain).is_empty());

    let mut dragged = s.clone();
    dragged["velocityClamp"] = json!({ "dragSize": true });
    assert_eq!(
        needs(&run(dragged.clone(), quad.clone())),
        vec!["dragSizeAxes"]
    );
    dragged["velocityClamp"]["dragSize"] = json!(false);
    assert!(needs(&run(dragged.clone(), quad.clone())).is_empty());
    dragged.as_object_mut().unwrap().remove("sizeAxes");
    dragged["velocityClamp"]["dragSize"] = json!(true);
    assert!(needs(&run(dragged, quad.clone())).is_empty());
    let mut shaken = s.clone();
    shaken["depth"] = json!({ "noise": { "size": { "mode": "const", "v": 0.5 } } });
    assert_eq!(needs(&run(shaken, quad.clone())), vec!["noiseSize3"]);

    let mut tall = system("billboard");
    tall["startSize"] = json!({ "mode": "const", "v": 100.0 });
    tall["sizeAxes"] = axes(7.0);
    let limited = run(tall.clone(), quad.clone());
    assert_eq!(limited["maxWorldSize"], json!(640.0));
    assert_eq!(needs(&limited), vec!["maxWorldSize"]);
    tall["sizeAxes"] = axes(6.0);
    assert!(
        run(tall.clone(), quad.clone())
            .get("maxWorldSize")
            .is_none()
    );
    tall["startSizeY"] = json!({ "mode": "const", "v": 120.0 });
    assert_eq!(
        run(tall.clone(), quad.clone())["maxWorldSize"],
        json!(640.0)
    );
    let mut wide = system("billboard");
    wide["startSize"] = json!({ "mode": "const", "v": 100.0 });
    wide["sizeOverLife"] = json!([{ "t": 0.0, "v": 9.0 }]);
    wide["sizeAxes"] = axes(1.0);
    assert_eq!(run(wide, quad.clone())["maxWorldSize"], json!(640.0));
    tall["sizeAxes"] = axes(1.0);
    tall["startSizeY"] = json!({ "mode": "const", "v": 500.0 });
    tall["sizeOverLife"] = json!([{ "t": 0.0, "v": 9.0 }]);
    tall["startSize"] = json!({ "mode": "const", "v": 10.0 });
    assert!(run(tall, quad).get("maxWorldSize").is_none());
}

#[test]
fn the_depth_simulation_reads_a_module_in_one_form_and_holds_one_whose_axes_differ_in_state() {
    let mut ps = particle_system();
    ps["VelocityModule"] = json!({ "enabled": true, "x": one(1.0, smooth(0.0, 1.0)), "y": one(1.0, smooth(0.0, 1.0)), "z": one(1.0, four_keys()) });
    ps["ForceModule"] = json!({ "enabled": true, "x": one(1.0, smooth(0.0, 1.0)), "y": one(1.0, smooth(0.0, 1.0)), "z": one(1.0, smooth(1.0, 0.0)) });
    let mut s = system("billboard");
    story_depth(&mut s, &ps, 100.0);
    let p = |module: &str, axis: usize| {
        s["depth"][module]["axes"][axis]["curve"][0]["k"]["p"] == json!(true)
    };
    assert_eq!(
        [p("vol", 0), p("vol", 1), p("vol", 2)],
        [false, false, false]
    );
    assert_eq!(
        [p("force", 0), p("force", 1), p("force", 2)],
        [true, true, true]
    );
    assert_eq!(needs(&s), vec!["depth"]);

    ps["ForceModule"]["z"] = constant(1.0);
    let mut s = system("billboard");
    story_depth(&mut s, &ps, 100.0);
    assert!(needs(&s).contains(&"axisStates".to_string()));
    ps["ForceModule"]["z"] = one(1.0, smooth(1.0, 0.0));
    ps["ForceModule"]["y"] = between(0.0, 1.0);
    let mut s = system("billboard");
    story_depth(&mut s, &ps, 100.0);
    assert!(needs(&s).contains(&"axisStates".to_string()));
}

#[test]
fn retune_carries_keys_through_a_scale_an_offset_and_the_rows_of_a_velocity() {
    let mut table = json!([{ "t": 0.0, "v": 6.0, "k": { "keys": [[0.0, 1.0, 0.0, 0.0]], "s": 2.0, "m": 3.0 } }, { "t": 1.0, "v": 6.0 }]);
    let ends = |t: &Value| (t[0]["k"]["m"].as_f64(), t[0]["k"]["a"].as_f64());
    retune(&mut table, &|x| x * 4.0);
    assert_eq!(ends(&table), (Some(12.0), None));
    retune(&mut table, &|x| x * 0.5 + 7.0);
    assert_eq!(ends(&table), (Some(6.0), Some(7.0)));
    retune(&mut table, &|x| x * 2.0 - 1.0);
    assert_eq!(ends(&table), (Some(12.0), Some(13.0)));
    retune(&mut table, &|x| x - 13.0);
    assert_eq!(ends(&table), (Some(12.0), Some(0.0)));
    assert_eq!(table[0]["k"]["s"], json!(2.0));
    assert!(table[1].get("k").is_none());

    let mut vol = json!([{ "t": 0.0, "x": 1.0, "y": 2.0, "k": { "ax": [{ "c": 1.0 }, { "c": 1.0 }, { "c": 1.0 }], "b": [[1.0, 2.0, 3.0], [4.0, 5.0, 6.0], [7.0, 8.0, 9.0]] } }]);
    retune(&mut vol, &|x| x * 3.0);
    assert_eq!(
        vol[0]["k"]["b"],
        json!([[3.0, 6.0, 9.0], [12.0, 15.0, 18.0], [21.0, 24.0, 27.0]])
    );
    assert!(vol[0]["k"].get("m").is_none() && vol[0]["k"].get("a").is_none());
    assert_eq!(vol[0]["k"]["ax"][0], json!({ "c": 1.0 }));

    let mut bare = json!([{ "t": 0.0, "v": 1.0 }]);
    retune(&mut bare, &|x| x * 9.0);
    assert_eq!(bare, json!([{ "t": 0.0, "v": 1.0 }]));
}

fn bits(v: &[f32]) -> Vec<Value> {
    v.iter().map(|x| json!(x.to_bits())).collect()
}

fn clip(
    bindings: usize,
    streamed: Vec<Value>,
    dense: (usize, Vec<f64>),
    constants: Vec<f64>,
) -> Value {
    let binding = json!({ "typeID": 1, "attribute": 7, "path": 0 });
    json!({
        "m_ClipBindingConstant": { "genericBindings": vec![binding; bindings] },
        "m_MuscleClip": {
            "m_StartTime": 0.0, "m_StopTime": 1.0,
            "m_Clip": { "data": {
                "m_StreamedClip": { "data": streamed },
                "m_DenseClip": { "m_CurveCount": dense.0, "m_BeginTime": 0.0, "m_SampleRate": 30.0, "data": dense.1 },
                "m_ConstantClip": { "data": constants },
            } },
        },
    })
}

fn frame(time: f32, keys: &[(u32, [f32; 4])]) -> Vec<Value> {
    let mut out = bits(&[time]);
    out.push(json!(keys.len()));
    for (index, c) in keys {
        out.push(json!(index));
        out.extend(bits(c));
    }
    out
}

#[test]
fn a_clip_curve_is_carried_as_the_clip_stores_it_or_named_where_it_cannot_be() {
    let stream = [
        frame(
            f32::NEG_INFINITY,
            &[(0, [0.0, 0.0, 0.0, 1.0]), (1, [0.0, 0.0, 0.0, 5.0])],
        ),
        frame(
            0.0,
            &[(0, [1.5, -2.0, 0.25, 1.0]), (1, [0.0, 0.0, 0.0, 5.0])],
        ),
        frame(0.5, &[(0, [0.0, 0.0, 0.0, 3.0])]),
        frame(f32::INFINITY, &[]),
    ]
    .concat();
    let c = clip(4, stream.clone(), (1, vec![1.0, 2.0]), vec![0.75]);
    assert_eq!(
        decode_curve_raw(&c, 0),
        Some(Ok(vec![
            [0.0, 1.5, -2.0, 0.25, 1.0],
            [0.5, 0.0, 0.0, 0.0, 3.0]
        ]))
    );
    assert_eq!(
        decode_curve_raw(&c, 1),
        Some(Ok(vec![[0.0, 0.0, 0.0, 0.0, 5.0]]))
    );
    assert_eq!(decode_curve_raw(&c, 2), Some(Err("clipDense")));
    assert_eq!(
        decode_curve_raw(&c, 3),
        Some(Ok(vec![[0.0, 0.0, 0.0, 0.0, 0.75]]))
    );
    assert_eq!(decode_curve_raw(&c, 4), None);

    let late = [
        frame(0.25, &[(0, [0.0, 0.0, 0.0, 1.0])]),
        frame(0.5, &[(0, [0.0, 0.0, 0.0, 2.0])]),
    ]
    .concat();
    assert_eq!(
        decode_curve_raw(&clip(1, late, (0, vec![]), vec![]), 0),
        Some(Err("clipKeyOrder"))
    );
    let tied = [
        frame(0.0, &[(0, [0.0, 0.0, 0.0, 1.0])]),
        frame(0.0, &[(0, [0.0, 0.0, 0.0, 2.0])]),
    ]
    .concat();
    assert_eq!(
        decode_curve_raw(&clip(1, tied, (0, vec![]), vec![]), 0),
        Some(Err("clipKeyOrder"))
    );
    let broken = frame(0.0, &[(0, [f32::INFINITY, 0.0, 0.0, 1.0])]);
    assert_eq!(
        decode_curve_raw(&clip(1, broken, (0, vec![]), vec![]), 0),
        Some(Err("clipKeyShape"))
    );
    let mut moved = clip(
        1,
        frame(0.0, &[(0, [0.0, 0.0, 0.0, 1.0])]),
        (0, vec![]),
        vec![],
    );
    assert_eq!(
        decode_curve_raw(&moved, 0),
        Some(Ok(vec![[0.0, 0.0, 0.0, 0.0, 1.0]]))
    );
    moved["m_MuscleClip"]["m_StartTime"] = json!(0.5);
    assert_eq!(decode_curve_raw(&moved, 0), Some(Err("clipStart")));
    assert_eq!(decode_curve_raw(&moved, 1), None);
    let mut fixed = clip(1, vec![], (0, vec![]), vec![0.75]);
    fixed["m_MuscleClip"]["m_StartTime"] = json!(0.5);
    assert_eq!(decode_curve_raw(&fixed, 0), Some(Err("clipStart")));
    let empty = clip(
        2,
        frame(0.0, &[(0, [0.0, 0.0, 0.0, 1.0])]),
        (0, vec![]),
        vec![],
    );
    assert_eq!(decode_curve_raw(&empty, 1), None);
}

#[test]
fn the_audit_passes_three_rows_and_a_point_s_depth_and_drops_a_force_table_off_its_keys() {
    let mut ps = particle_system();
    let ranged = || two(1.0, smooth(0.0, 0.5), smooth(1.0, 2.0));
    ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": ranged(), "y": ranged(), "z": ranged() });
    let mut s = system("billboard");
    s["forceOverLife"] = json!({ "x": 1.0, "y": 1.0, "space": "screen" });
    let s = fitted(&ps, UNIT, s);
    let mut meta = json!({ "systems": [s.clone(), s] });
    meta["systems"][1]["forceOverLife"]["curveMin"][5]["y"] = json!(1e4);
    audit_curve_keys(&mut meta);
    assert!(meta["systems"][0]["forceOverLife"]["curveMin"][0]["k"].is_object());
    assert!(!needs(&meta["systems"][0]).contains(&"curveKeyDrift".to_string()));
    assert!(
        meta["systems"][1]["forceOverLife"]["curveMin"][0]
            .get("k")
            .is_none()
    );
    assert!(needs(&meta["systems"][1]).contains(&"curveKeyDrift".to_string()));
}

#[test]
fn a_mesh_under_separate_axes_carries_its_y_and_z_curves() {
    let mut ps = particle_system();
    ps["SizeModule"] = json!({
        "enabled": true, "separateAxes": true,
        "curve": one(1.0, smooth(1.0, 0.5)), "y": one(5.0, smooth(0.2, 1.0)), "z": one(3.0, smooth(1.0, 0.25)),
    });
    let mesh = fitted(&ps, UNIT, system("mesh"));
    let scalar = |axis: &str| mesh["sizeAxes"][axis]["curve"][0]["k"]["s"].as_f64();
    assert_eq!((scalar("y"), scalar("z")), (Some(5.0), Some(3.0)));
    assert_eq!(mesh["sizeAxes"]["y"]["curve"][0]["v"], json!(1.0));
    assert_eq!(mesh["sizeAxes"]["z"]["curve"][0]["v"], json!(3.0));
    assert!(needs(&mesh).contains(&"sizeAxesMesh".to_string()));
    assert!(!needs(&mesh).contains(&"sizeRange".to_string()));
    for mode in ["billboard", "stretch"] {
        let quad = fitted(&ps, UNIT, system(mode));
        assert!(quad["sizeAxes"].get("z").is_none(), "{mode}");
        assert!(
            !needs(&quad).contains(&"sizeAxesMesh".to_string()),
            "{mode}"
        );
    }

    ps["SizeModule"]["z"] = between(0.5, 2.0);
    let ranged = fitted(&ps, UNIT, system("mesh"));
    assert_eq!(
        ranged["sizeAxes"]["z"],
        json!({ "mode": "range", "min": 0.5, "max": 2.0 })
    );
    assert!(needs(&ranged).contains(&"sizeRange".to_string()));
    ps["SizeModule"]["z"] = one(1.0, smooth(1.0, 1.0));
    ps["SizeModule"]["y"] = between(0.5, 2.0);
    assert!(needs(&fitted(&ps, UNIT, system("mesh"))).contains(&"sizeRange".to_string()));

    ps["SizeModule"].as_object_mut().unwrap().remove("z");
    let bare = fitted(&ps, UNIT, system("mesh"));
    assert!(bare.get("sizeAxes").is_none());
    assert!(needs(&bare).contains(&"sizeAxesShape".to_string()));
    assert!(!needs(&bare).contains(&"sizeAxesMesh".to_string()));
    assert!(fitted(&ps, UNIT, system("billboard"))["sizeAxes"]["y"].is_object());
}
