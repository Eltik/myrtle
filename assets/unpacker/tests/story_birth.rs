use serde_json::{Value, json};
use std::collections::HashMap;
use unpacker::export::avg_effect::{
    fold_keeps, fold_leans_uneven, fold_local_quad, fold_scale, scale_ratio, story_colour_draws,
    story_rotation3, story_size3, turn_chain, unity_euler,
};
use unpacker::export::mesh::Mat4;

fn mat4(r: [[f64; 3]; 3]) -> Mat4 {
    let mut m = [[0.0f32; 4]; 4];
    for i in 0..3 {
        for j in 0..3 {
            m[i][j] = r[i][j] as f32;
        }
    }
    m[3][3] = 1.0;
    Mat4(m)
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn gradient(colours: &[(i64, [f64; 3])], alphas: &[(i64, f64)], mode: i64) -> Value {
    let mut g =
        json!({ "m_Mode": mode, "m_NumColorKeys": colours.len(), "m_NumAlphaKeys": alphas.len() });
    for i in 0..8 {
        let c = colours.get(i).map_or([0.0; 3], |k| k.1);
        let a = alphas.get(i).map_or(0.0, |k| k.1);
        g[format!("key{i}")] = json!({ "r": c[0], "g": c[1], "b": c[2], "a": a });
        g[format!("ctime{i}")] = json!(colours.get(i).map_or(0, |k| k.0));
        g[format!("atime{i}")] = json!(alphas.get(i).map_or(0, |k| k.0));
    }
    g
}

fn turned(initial: Value, extra: &[(&str, Value)]) -> Value {
    let mut ps = json!({ "InitialModule": initial });
    for (name, module) in extra {
        ps[*name] = module.clone();
    }
    let mut sys = json!({ "renderMode": "billboard" });
    story_rotation3(&mut sys, &ps, 0);
    sys
}

#[test]
fn a_system_unity_turns_per_axis_says_so_even_at_zero_x_and_y() {
    let flat = json!({ "rotation3D": false, "startRotationX": constant(0.0), "startRotationY": constant(0.0) });
    let kept = json!({ "rotation3D": true, "startRotationX": constant(0.0), "startRotationY": constant(0.0) });
    let sys = turned(kept, &[]);
    assert_eq!(sys["turn3D"], json!(true));
    assert!(sys.get("startRotation3").is_none());
    assert!(sys.get("storyNeeds").is_none());
    assert!(turned(flat.clone(), &[]).get("turn3D").is_none());
    for (name, key) in [
        ("ShapeModule", "alignToDirection"),
        ("RotationModule", "separateAxes"),
        ("RotationBySpeedModule", "separateAxes"),
    ] {
        let on = json!({ "enabled": true, key: true, "x": constant(0.0), "y": constant(0.0) });
        let off = json!({ "enabled": false, key: true, "x": constant(0.0), "y": constant(0.0) });
        let unset = json!({ "enabled": true, key: false, "x": constant(0.0), "y": constant(0.0) });
        assert_eq!(
            turned(flat.clone(), &[(name, on)])["turn3D"],
            json!(true),
            "{name}"
        );
        assert!(
            turned(flat.clone(), &[(name, off)]).get("turn3D").is_none(),
            "{name}"
        );
        assert!(
            turned(flat.clone(), &[(name, unset)])
                .get("turn3D")
                .is_none(),
            "{name}"
        );
    }
    let mut stretched = json!({ "renderMode": "stretch" });
    let ps = json!({ "InitialModule": { "rotation3D": true } });
    story_rotation3(&mut stretched, &ps, 0);
    assert!(stretched.get("turn3D").is_none());
}

#[test]
fn a_start_gradient_carries_its_raw_key_tracks_and_its_mode() {
    let blend = gradient(
        &[(0, [1.0, 0.5, 0.25]), (29105, [0.0, 0.0, 1.0])],
        &[(0, 1.0), (65535, 0.0)],
        0,
    );
    let fixed = gradient(
        &[(0, [1.0, 1.0, 1.0]), (40000, [0.0, 0.0, 0.0])],
        &[(0, 1.0)],
        1,
    );
    let run = |state: i64, max: &Value, mode: &str| {
        let ps = json!({ "InitialModule": { "startColor": { "minMaxState": state, "maxGradient": max, "minGradient": max } } });
        let mut sys = json!({ "startColor": { "mode": mode, "stops": [] } });
        story_colour_draws(&mut sys, &ps);
        sys
    };
    let picked = run(4, &blend, "gradient");
    assert_eq!(
        picked["startColor"]["keys"]["c"],
        json!([[0, 1.0, 0.5, 0.25], [29105, 0.0, 0.0, 1.0]])
    );
    assert_eq!(
        picked["startColor"]["keys"]["a"],
        json!([[0, 1.0], [65535, 0.0]])
    );
    assert!(picked["startColor"]["keys"].get("fixed").is_none());
    assert_eq!(picked["startColor"]["pick"], json!(true));
    let clocked = run(1, &fixed, "gradient");
    assert_eq!(clocked["startColor"]["keys"]["fixed"], json!(true));
    assert_eq!(clocked["startColor"]["keys"]["a"], json!([[0, 1.0]]));
    assert!(clocked["startColor"].get("pick").is_none());
    for (state, mode) in [
        (0, "color"),
        (2, "twoColors"),
        (3, "gradient"),
        (4, "color"),
    ] {
        let sys = run(state, &blend, mode);
        assert!(sys["startColor"].get("keys").is_none(), "{state} {mode}");
    }
}

#[test]
fn a_fold_in_the_screen_plane_keeps_its_frame_and_its_angle_apart() {
    let sys = || {
        json!({
            "renderMode": "billboard",
            "startSize": { "mode": "const", "v": 100.0 },
            "startRotation": { "mode": "const", "v": -25.0 },
        })
    };
    let turn = unity_euler([0.0, 0.0, 40.0]);
    let mut flat = sys();
    fold_local_quad(&mut flat, &mat4(turn));
    assert!((flat["startRotation"]["v"].as_f64().unwrap() - 15.0).abs() < 1e-5);
    assert!((flat["foldTurn"].as_f64().unwrap() - 40.0).abs() < 1e-5);
    let frame: Vec<f64> = flat["foldFrame"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    assert_eq!(frame.len(), 9);
    for (k, got) in frame.iter().enumerate() {
        assert!((got - turn[k / 3][k % 3]).abs() < 1e-6, "{k} {got}");
    }
    let mut unturned = sys();
    fold_local_quad(&mut unturned, &mat4(unity_euler([0.0; 3])));
    assert_eq!(unturned["foldTurn"].as_f64(), Some(0.0));
    assert_eq!(unturned["startRotation"]["v"], json!(-25.0));
    let mut leaning = sys();
    fold_local_quad(&mut leaning, &mat4(unity_euler([60.0, 0.0, 0.0])));
    assert!(leaning.get("foldFrame").is_none() && leaning.get("foldTurn").is_none());
}

#[test]
fn a_leaning_quad_is_folded_only_while_it_never_turns() {
    let leaning = mat4(unity_euler([60.0, 0.0, 0.0]));
    let flat = mat4(unity_euler([0.0, 0.0, 40.0]));
    let still = json!({ "renderMode": "billboard", "startRotation": { "mode": "const", "v": 0.0 }, "rotOverLifeDegPerSec": null });
    let turned = json!({ "renderMode": "billboard", "startRotation": { "mode": "range", "min": 0.0, "max": 30.0 }, "rotOverLifeDegPerSec": null });
    let spun = json!({ "renderMode": "billboard", "startRotation": { "mode": "const", "v": 0.0 }, "rotOverLifeDegPerSec": { "mode": "const", "v": 90.0 } });
    assert!(fold_keeps(&still, &leaning));
    assert!(!fold_keeps(&turned, &leaning));
    assert!(!fold_keeps(&spun, &leaning));
    for sys in [&still, &turned, &spun] {
        assert!(fold_keeps(sys, &flat));
    }
    assert!(fold_keeps(&json!({ "renderMode": "billboard" }), &leaning));
}

#[test]
fn an_uneven_scale_rides_on_a_fold_in_the_screen_plane_and_holds_a_leaning_one() {
    let turn = unity_euler([0.0, 0.0, 40.0]);
    let world = mat4(turn);
    let local = json!({ "scalingMode": 1 });
    let folded = || json!({ "renderMode": "billboard", "foldFrame": [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], "foldTurn": 0.0 });
    let mut even = folded();
    fold_scale(&mut even, &local, &world, turn, [2.0, 2.0, 2.0]);
    assert!(even.get("alignScale").is_none() && even.get("storyNeeds").is_none());
    let own = [0.6413, 0.507, 0.507];
    let mean = f64::midpoint(own[0], own[1]);
    let mut uneven = folded();
    fold_scale(&mut uneven, &local, &world, turn, own);
    for (k, got) in uneven["alignScale"].as_array().unwrap().iter().enumerate() {
        assert!(
            (got.as_f64().unwrap() - own[k] / mean).abs() < 1e-12,
            "{k} {got}"
        );
    }
    assert_eq!(uneven["storyNeeds"], json!(["alignScale"]));
    let mut deep = folded();
    fold_scale(&mut deep, &local, &world, turn, [1.0, 1.0, 0.8]);
    assert_eq!(deep["alignScale"], json!([1.0, 1.0, 0.8]));
    let mut capped = folded();
    capped["maxWorldSize"] = json!(300.0);
    fold_scale(&mut capped, &local, &world, turn, own);
    assert_eq!(capped["storyNeeds"], json!(["alignScale", "maxSizeFramed"]));
    let mut leaning = json!({ "renderMode": "billboard" });
    fold_scale(&mut leaning, &local, &world, turn, [0.8, 0.0, 0.8]);
    assert_eq!(leaning["storyNeeds"], json!(["foldScale"]));
    assert!(leaning.get("alignScale").is_none());
    let mut still = json!({ "renderMode": "billboard" });
    fold_scale(&mut still, &local, &world, turn, [3.0, 3.0, 3.0]);
    assert!(still.get("storyNeeds").is_none());
    let mut mesh = json!({ "renderMode": "mesh" });
    fold_scale(&mut mesh, &local, &world, turn, [0.8, 0.0, 0.8]);
    assert!(mesh.get("storyNeeds").is_none() && mesh.get("alignScale").is_none());
    assert_eq!(scale_ratio(&local, &world, turn, [0.0, 0.0, 1.0]), None);
}

#[test]
fn a_leaning_fold_under_an_uneven_scale_keeps_its_frame() {
    let local = json!({ "scalingMode": 1 });
    let flat_turn = unity_euler([0.0, 0.0, 40.0]);
    let lean_turn = unity_euler([60.0, 0.0, 0.0]);
    let (flat, leaning) = (mat4(flat_turn), mat4(lean_turn));
    assert!(fold_leans_uneven(
        &local,
        &leaning,
        lean_turn,
        [0.8, 0.0, 0.8]
    ));
    assert!(fold_leans_uneven(
        &local,
        &leaning,
        lean_turn,
        [1.0, 1.0, 0.8]
    ));
    assert!(!fold_leans_uneven(
        &local,
        &leaning,
        lean_turn,
        [2.0, 2.0, 2.0]
    ));
    assert!(!fold_leans_uneven(
        &local,
        &flat,
        flat_turn,
        [0.8, 0.0, 0.8]
    ));
    assert!(!fold_leans_uneven(
        &local,
        &flat,
        flat_turn,
        [1.0, 1.0, 1.0]
    ));
}

#[test]
fn a_3d_start_size_is_flagged_and_a_drawn_x_size_gets_a_y_size_to_draw() {
    let on = json!({ "InitialModule": { "size3D": true } });
    let off = json!({ "InitialModule": { "size3D": false } });
    let ranged = || json!({ "renderMode": "billboard", "startSize": { "mode": "range", "min": 3.0, "max": 5.0 } });
    let mut a = ranged();
    story_size3(&mut a, &on);
    assert_eq!(a["startSize3"], json!(true));
    assert_eq!(a["startSizeY"], a["startSize"]);
    let mut b = ranged();
    story_size3(&mut b, &off);
    assert!(b.get("startSize3").is_none() && b.get("startSizeY").is_none());
    let mut c = ranged();
    c["startSizeY"] = json!({ "mode": "const", "v": 9.0 });
    story_size3(&mut c, &on);
    assert_eq!(c["startSizeY"], json!({ "mode": "const", "v": 9.0 }));
    let mut d = json!({ "renderMode": "mesh", "startSize": { "mode": "const", "v": 4.0 } });
    story_size3(&mut d, &on);
    assert_eq!(d["startSize3"], json!(true));
    assert!(d.get("startSizeY").is_none());
    let mut e = ranged();
    story_size3(&mut e, &json!({ "InitialModule": { "size3D": 1 } }));
    assert_eq!(e["startSize3"], json!(true));
    let mut f = ranged();
    story_size3(&mut f, &json!({}));
    assert!(f.get("startSize3").is_none());
}

#[test]
fn a_transform_chain_runs_from_the_system_to_the_root_with_rotation_then_scale() {
    let tf = |q: [f32; 4], s: [f32; 3], father: i64| {
        json!({
            "m_LocalRotation": { "x": q[0], "y": q[1], "z": q[2], "w": q[3] },
            "m_LocalScale": { "x": s[0], "y": s[1], "z": s[2] },
            "m_Father": { "m_FileID": 0, "m_PathID": father },
        })
    };
    let mut objects: HashMap<i64, (i32, Value)> = HashMap::new();
    objects.insert(
        10,
        (4, tf([0.1, 0.2, 0.3, 0.9273618], [1.0, -2.0, 0.5], 11)),
    );
    objects.insert(
        11,
        (
            4,
            tf([0.0, 0.70710677, 0.0, 0.70710677], [1.0, 1.0, 0.8], 12),
        ),
    );
    objects.insert(12, (4, tf([0.0, 0.0, 0.0, 1.0], [1.0, 1.0, 1.0], 0)));
    objects.insert(20, (1, json!({})));
    let go_tf: HashMap<i64, i64> = HashMap::from([(1, 10), (2, 12), (3, 20)]);
    let chain = turn_chain(&objects, &go_tf, 1);
    assert_eq!(chain.len(), 3);
    let single = |v: f32| f64::from(v);
    assert_eq!(
        chain[0],
        [
            single(0.1),
            single(0.2),
            single(0.3),
            single(0.9273618),
            1.0,
            -2.0,
            0.5
        ]
    );
    assert_eq!(
        chain[1],
        [
            0.0,
            single(0.70710677),
            0.0,
            single(0.70710677),
            1.0,
            1.0,
            single(0.8)
        ]
    );
    assert_eq!(chain[2], [0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 1.0]);
    assert_eq!(turn_chain(&objects, &go_tf, 2).len(), 1);
    assert!(turn_chain(&objects, &go_tf, 3).is_empty());
    assert!(turn_chain(&objects, &go_tf, 9).is_empty());
}
