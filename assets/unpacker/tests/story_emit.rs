use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    adapt_systems, aim_straight, align_frame, bake_st, box_fit_error, fit_to_unity,
    fit_to_unity_turned, folds_flat, leaves_the_plane, limits_or_wanders, story_depth,
    story_renderer, story_rotation3, story_spawn, unity_euler, wrap_gaps,
};
use unpacker::export::mesh::Mat4;

const UNIT: [[f64; 3]; 3] = [[100.0, 0.0, 0.0], [0.0, 100.0, 0.0], [0.0, 0.0, 100.0]];

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

fn shape(ty: i64, extra: Value) -> Value {
    let mut s = json!({
        "enabled": true, "type": ty, "radius": { "value": 2.0 }, "radiusThickness": 0.25,
        "arc": { "value": 180.0, "mode": 0, "spread": 0.0 }, "boxThickness": { "x": 0.5, "y": 0.0, "z": 0.0 },
        "m_Scale": { "x": 1.0, "y": 1.0, "z": 1.0 }, "m_Rotation": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Position": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "randomDirectionAmount": 0.0, "sphericalDirectionAmount": 0.0, "randomPositionAmount": 0.0,
    });
    for (k, v) in extra.as_object().unwrap() {
        s[k] = v.clone();
    }
    s
}

fn system(shape: Value, speed: f64) -> Value {
    json!({ "ShapeModule": shape, "moveWithTransform": 0,
        "InitialModule": { "startSpeed": constant(speed), "startRotation": constant(0.0) } })
}

fn quad() -> Value {
    json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "startSpeed": { "mode": "const", "v": 300.0 } })
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-9
}

#[test]
fn a_rectangle_fits_a_flat_box_and_misses_a_tilted_deep_one() {
    assert!(box_fit_error(UNIT, [0.0; 3], [4.0, 2.0, 0.0]) < 1e-9);
    assert!(box_fit_error(UNIT, [0.0, 0.0, 30.0], [4.0, 2.0, 0.0]) < 1e-9);
    assert!(box_fit_error(UNIT, [90.0, 0.0, 0.0], [4.0, 2.0, 3.0]) < 1e-9);
    assert!(box_fit_error(UNIT, [40.0, 30.0, 0.0], [4.0, 2.0, 3.0]) > 10.0);
}

#[test]
fn a_sphere_takes_the_3d_draw_with_the_emitter_matrix_and_its_own_frame() {
    let axes = [[100.0, 5.0, 1.0], [0.0, 12.5, 2.0], [3.0, 0.0, 100.0]];
    let mut s = quad();
    let ps = system(
        shape(
            0,
            json!({ "m_Rotation": { "x": 0.0, "y": 0.0, "z": 90.0 } }),
        ),
        3.0,
    );
    assert!(story_spawn(&mut s, &ps, axes, 56.25, false));
    let got = &s["spawn3"];
    assert_eq!(got["type"], json!(0));
    assert_eq!(
        got["lin"],
        json!([100.0, 0.0, 3.0, 5.0, 12.5, 0.0, 1.0, 2.0, 100.0])
    );
    assert_eq!(got["unit"], json!(56.25));
    let turn = unity_euler([0.0, 0.0, 90.0]);
    for k in 0..9 {
        assert!(close(got["rot"][k].as_f64().unwrap(), turn[k / 3][k % 3]));
    }
    assert_eq!(got["radius"], json!(2.0));
    assert_eq!(got["thickness"], json!(0.25));
    assert_eq!(got["arc"], json!(180.0));
    assert!(s.get("emitDir").is_none());
    assert_eq!(needs(&s), vec!["spawn3"]);
}

#[test]
fn only_the_shapes_the_flat_emitter_cannot_lay_out_take_it() {
    let take = |ty: i64, extra: Value, axes: [[f64; 3]; 3], speed: f64| {
        let mut s = quad();
        let on = story_spawn(&mut s, &system(shape(ty, extra), speed), axes, 100.0, false);
        (on, needs(&s))
    };
    let stretched = [[100.0, 0.0, 0.0], [0.0, 12.5, 0.0], [0.0, 0.0, 100.0]];
    assert!(take(2, json!({}), UNIT, 0.0).0);
    assert!(take(15, json!({}), UNIT, 0.0).0);
    assert!(take(16, json!({}), UNIT, 0.0).0);
    assert!(
        !take(
            5,
            json!({ "m_Scale": { "x": 4.0, "y": 2.0, "z": 0.0 } }),
            UNIT,
            1.0
        )
        .0
    );
    let deep = json!({ "m_Scale": { "x": 4.0, "y": 2.0, "z": 3.0 }, "m_Rotation": { "x": 40.0, "y": 30.0, "z": 0.0 } });
    assert!(take(5, deep, UNIT, 1.0).0);
    assert!(!take(10, json!({}), UNIT, 1.0).0);
    assert!(!take(10, json!({}), stretched, 0.0).0);
    assert!(take(10, json!({}), stretched, 1.0).0);
    assert_eq!(take(4, json!({}), UNIT, 1.0), (false, vec![]));
    assert_eq!(
        take(4, json!({ "randomDirectionAmount": 0.2 }), UNIT, 1.0),
        (true, vec!["spawn3".to_string()])
    );
    assert_eq!(
        take(4, json!({ "randomPositionAmount": 0.1 }), UNIT, 1.0),
        (true, vec!["spawn3".to_string()])
    );
    assert_eq!(
        take(8, json!({ "randomDirectionAmount": 0.2 }), UNIT, 1.0),
        (false, vec![])
    );
    assert_eq!(
        take(6, json!({ "randomPositionAmount": 0.1 }), UNIT, 1.0),
        (false, vec!["shapeMeshOther".to_string()])
    );
    let looped = take(
        0,
        json!({ "arc": { "value": 360.0, "mode": 1, "spread": 0.0 } }),
        UNIT,
        1.0,
    );
    assert_eq!(
        looped,
        (
            true,
            vec!["spawnArcOther".to_string(), "spawn3".to_string()]
        )
    );
}

#[test]
fn a_loop_arc_at_a_constant_speed_carries_the_speed_and_any_other_is_held() {
    let arc = |mode: i64, speed: Value| {
        let mut s = json!({ "renderMode": "billboard" });
        let sh =
            json!({ "arc": { "value": 360.0, "mode": mode, "spread": 0.125, "speed": speed } });
        assert!(story_spawn(
            &mut s,
            &system(shape(0, sh), 1.0),
            UNIT,
            100.0,
            false
        ));
        s
    };
    let turning = arc(
        1,
        json!({ "minMaxState": 0, "scalar": 5.0, "minScalar": 1.0 }),
    );
    assert_eq!(turning["spawn3"]["arcMode"], json!(1));
    assert_eq!(turning["spawn3"]["arcSpeed"], json!(5.0));
    assert!(close(
        turning["spawn3"]["arcSpread"].as_f64().unwrap(),
        0.125
    ));
    assert_eq!(needs(&turning), vec!["spawnArc", "spawn3"]);
    let curved = arc(
        1,
        json!({ "minMaxState": 1, "scalar": 5.0, "minScalar": 1.0 }),
    );
    assert!(
        curved["spawn3"].get("arcSpeed").is_none() && curved["spawn3"].get("arcMode").is_none()
    );
    assert_eq!(needs(&curved), vec!["spawnArcOther", "spawn3"]);
    let back_and_forth = arc(
        2,
        json!({ "minMaxState": 0, "scalar": 5.0, "minScalar": 1.0 }),
    );
    assert!(back_and_forth["spawn3"].get("arcSpeed").is_none());
    assert_eq!(needs(&back_and_forth), vec!["spawnArcOther", "spawn3"]);
}

#[test]
fn a_system_simulated_in_depth_takes_the_3d_draw_whatever_its_shape() {
    let mut cone = shape(
        8,
        json!({ "arc": { "value": 270.0, "mode": 3, "spread": 0.25 } }),
    );
    cone["angle"] = json!(20.0);
    cone["length"] = json!(3.0);
    let mut s = quad();
    assert!(story_spawn(&mut s, &system(cone, 1.0), UNIT, 100.0, true));
    assert_eq!(needs(&s), vec!["spawn3"]);
    let got = &s["spawn3"];
    assert_eq!(got["type"], json!(8));
    assert!(
        close(got["angle"].as_f64().unwrap(), 20.0) && close(got["length"].as_f64().unwrap(), 3.0)
    );
    assert_eq!(got["arcMode"], json!(3));
    assert!(close(got["arcSpread"].as_f64().unwrap(), 0.25));
    let flat = json!({ "m_Scale": { "x": 4.0, "y": 2.0, "z": 0.0 } });
    let mut plain = quad();
    assert!(!story_spawn(
        &mut plain,
        &system(shape(5, flat.clone()), 1.0),
        UNIT,
        100.0,
        false
    ));
    let mut deep = quad();
    assert!(story_spawn(
        &mut deep,
        &system(shape(5, flat), 1.0),
        UNIT,
        100.0,
        true
    ));
    let mut edge = quad();
    assert!(story_spawn(
        &mut edge,
        &system(shape(12, json!({})), 1.0),
        UNIT,
        100.0,
        true
    ));
    assert_eq!(edge["spawn3"]["type"], json!(12));
    let mut donut = quad();
    assert!(!story_spawn(
        &mut donut,
        &system(shape(17, json!({})), 1.0),
        UNIT,
        100.0,
        true
    ));
}

fn range(lo: f64, hi: f64) -> Value {
    json!({ "minMaxState": 3, "scalar": hi, "minScalar": lo })
}

#[test]
fn the_depth_block_carries_each_module_in_the_emitters_units() {
    let mut ps = system(shape(4, json!({})), 1.0);
    ps["moveWithTransform"] = json!(1);
    ps["VelocityModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": range(0.0, 0.0), "y": range(-1.0, 2.0), "z": range(0.5, 0.5),
        "orbitalX": constant(0.0), "orbitalY": constant(0.0), "orbitalZ": constant(0.0), "radial": constant(0.0), "speedModifier": constant(1.0) });
    ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": true, "randomizePerFrame": false, "x": constant(3.0), "y": constant(0.0), "z": constant(0.0) });
    ps["ClampVelocityModule"] = json!({ "enabled": true, "separateAxis": false, "inWorldSpace": false, "dampen": 0.25, "magnitude": range(1.0, 4.0), "drag": constant(0.0) });
    ps["NoiseModule"] = json!({ "enabled": true, "separateAxes": true, "strength": constant(1.0), "strengthY": range(0.0, 2.0), "strengthZ": constant(0.0),
        "frequency": 0.4, "scrollSpeed": constant(0.3), "damping": true, "quality": 2, "octaves": 1, "remapEnabled": false,
        "positionAmount": constant(1.0), "sizeAmount": constant(0.0) });
    let mut s = quad();
    story_depth(&mut s, &ps, 50.0);
    assert_eq!(needs(&s), vec!["depth"]);
    let d = &s["depth"];
    assert_eq!(
        (d["cam"].as_f64(), d["unit"].as_f64(), d["world"].as_bool()),
        (Some(10_000.0), Some(100.0), Some(true))
    );
    assert_eq!(
        d["vol"],
        json!({ "world": false, "axes": [null, { "mode": "range", "min": -1.0, "max": 2.0 }, { "mode": "range", "min": 0.5, "max": 0.5 }] })
    );
    assert_eq!(
        d["force"],
        json!({ "world": true, "axes": [{ "mode": "const", "v": 3.0 }, null, null] })
    );
    assert_eq!(
        d["noise"]["strength"],
        json!([{ "mode": "const", "v": 1.0 }, { "mode": "range", "min": 0.0, "max": 2.0 }, null])
    );
    assert_eq!(
        (
            d["noise"]["damping"].as_bool(),
            d["noise"]["scroll"]["v"].as_f64()
        ),
        (Some(true), Some(0.3))
    );
    assert_eq!(
        s["velocityClamp"],
        json!({ "dampen": 0.25, "magnitude": { "mode": "range", "min": 50.0, "max": 200.0 } })
    );
}

#[test]
fn depth_terms_the_runtime_does_not_step_are_held_by_name() {
    let held = |patch: fn(&mut Value)| {
        let mut ps = system(shape(4, json!({})), 1.0);
        ps["VelocityModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": constant(1.0), "y": constant(0.0), "z": constant(0.0),
            "orbitalX": constant(0.0), "orbitalY": constant(0.0), "orbitalZ": constant(0.0), "radial": constant(0.0), "speedModifier": constant(1.0),
            "orbitalOffsetX": constant(0.0), "orbitalOffsetY": constant(0.0), "orbitalOffsetZ": constant(0.0) });
        ps["ForceModule"] = json!({ "enabled": true, "inWorldSpace": false, "randomizePerFrame": false, "x": constant(1.0), "y": constant(0.0), "z": constant(0.0) });
        ps["ClampVelocityModule"] = json!({ "enabled": true, "separateAxis": false, "inWorldSpace": false, "dampen": 0.5, "magnitude": constant(1.0) });
        ps["NoiseModule"] = json!({ "enabled": true, "separateAxes": false, "strength": constant(1.0), "frequency": 0.5, "scrollSpeed": constant(0.0),
            "damping": false, "quality": 2, "octaves": 1, "remapEnabled": false, "positionAmount": constant(1.0), "sizeAmount": constant(0.0) });
        patch(&mut ps);
        let mut s = quad();
        fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
        needs(&s)
    };
    let has = |got: Vec<String>, name: &str| got.contains(&name.to_string());
    let plain = held(|_| {});
    assert_eq!(plain, vec!["spawn3", "depth"]);
    assert!(has(
        held(|ps| ps["VelocityModule"]["orbitalZ"] = constant(2.0)),
        "velocityOrbit"
    ));
    assert!(has(
        held(|ps| ps["VelocityModule"]["speedModifier"] = constant(0.5)),
        "velocityPace"
    ));
    assert!(has(
        held(|ps| ps["VelocityModule"]["speedModifier"] =
            json!({ "minMaxState": 1, "scalar": 1.0, "minScalar": 0.0 })),
        "paceOther"
    ));
    assert!(has(
        held(|ps| {
            ps["VelocityModule"]["orbitalZ"] = constant(2.0);
            ps["VelocityModule"]["inWorldSpace"] = json!(true);
        }),
        "orbitOther"
    ));
    assert!(has(
        held(|ps| {
            ps["VelocityModule"]["radial"] = constant(1.0);
            ps["VelocityModule"]["orbitalOffsetX"] =
                json!({ "minMaxState": 3, "scalar": 1.0, "minScalar": 0.0 });
        }),
        "orbitOther"
    ));
    assert!(has(
        held(|ps| ps["ForceModule"]["randomizePerFrame"] = json!(true)),
        "forceJitter"
    ));
    assert!(has(
        held(|ps| ps["ClampVelocityModule"]["separateAxis"] = json!(true)),
        "depthClampAxes"
    ));
    assert!(has(
        held(|ps| ps["NoiseModule"]["remapEnabled"] = json!(true)),
        "noiseRemap"
    ));
    for patch in [
        (|ps: &mut Value| ps["NoiseModule"]["quality"] = json!(1)) as fn(&mut Value),
        |ps| ps["NoiseModule"]["octaves"] = json!(2),
        |ps| ps["NoiseModule"]["positionAmount"] = constant(0.5),
        |ps| ps["NoiseModule"]["sizeAmount"] = constant(0.5),
        |ps| ps["NoiseModule"]["rotationAmount"] = constant(0.5),
    ] {
        assert_eq!(held(patch), vec!["spawn3", "noiseKinds", "depth"]);
    }
}

#[test]
fn an_orbit_and_a_speed_modifier_ride_in_the_depth_block_in_the_emitters_units() {
    let mut ps = system(shape(5, json!({})), 0.0);
    ps["VelocityModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": constant(0.0), "y": constant(1.0), "z": constant(0.0),
        "orbitalX": constant(0.25), "orbitalY": constant(0.5), "orbitalZ": constant(-1.5), "radial": constant(0.5),
        "orbitalOffsetX": constant(1.0), "orbitalOffsetY": constant(-2.0), "orbitalOffsetZ": constant(3.0),
        "speedModifier": json!({ "minMaxState": 3, "scalar": 0.25, "minScalar": 0.1 }) });
    let mut s = quad();
    fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
    assert_eq!(
        s["depth"]["orbit"],
        json!({ "rate": [0.25, 0.5, -1.5], "centre": [1.0, -2.0, 3.0], "radial": 0.5 })
    );
    assert_eq!(s["depth"]["pace"]["mode"], json!("range"));
    assert!(close(s["depth"]["pace"]["min"].as_f64().unwrap(), 0.1));
    assert!(close(s["depth"]["pace"]["max"].as_f64().unwrap(), 0.25));
    let got = needs(&s);
    for name in ["spawn3", "depth", "velocityOrbit", "velocityPace"] {
        assert!(got.contains(&name.to_string()), "{name} in {got:?}");
    }
    ps["VelocityModule"]["speedModifier"] = constant(1.0);
    for k in ["orbitalX", "orbitalY", "orbitalZ", "radial"] {
        ps["VelocityModule"][k] = constant(0.0);
    }
    let mut still = quad();
    fit_to_unity(&mut still, &mat4(UNIT), [1.0; 3], &ps);
    assert!(still.get("depth").is_none(), "a plain push stays flat");
}

#[test]
fn a_speed_modifier_on_a_stretched_quad_is_held() {
    let mut ps = system(shape(5, json!({})), 0.0);
    ps["VelocityModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": constant(0.0), "y": constant(1.0), "z": constant(0.0),
        "orbitalX": constant(0.0), "orbitalY": constant(0.0), "orbitalZ": constant(0.0), "radial": constant(0.0),
        "speedModifier": constant(2.0) });
    let mut s = quad();
    s["renderMode"] = json!("stretch");
    fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
    assert!(needs(&s).contains(&"paceOther".to_string()));
    assert!(s["depth"].get("pace").is_none());
}

#[test]
fn a_local_matrix_that_drops_one_direction_keeps_it_along_the_depth_axis() {
    let noise = json!({ "enabled": true, "separateAxes": false, "strength": constant(1.0), "frequency": 0.5, "scrollSpeed": constant(0.0),
        "damping": true, "quality": 2, "octaves": 1, "remapEnabled": false, "positionAmount": constant(1.0), "sizeAmount": constant(0.0) });
    let flat = [[0.0, 50.0, 0.0], [-50.0, 0.0, 0.0], [0.0, 0.0, 0.0]];
    let mut ps = system(shape(5, json!({})), 1.0);
    ps["NoiseModule"] = noise;
    let mut s = quad();
    fit_to_unity(&mut s, &mat4(flat), [1.0; 3], &ps);
    assert!(!needs(&s).contains(&"depthFlat".to_string()));
    let lin: Vec<f64> = serde_json::from_value(s["spawn3"]["lin"].clone()).unwrap();
    for (got, want) in lin
        .iter()
        .zip([0.0, -50.0, 0.0, 50.0, 0.0, 0.0, 0.0, 0.0, 50.0])
    {
        assert!((got - want).abs() < 1e-6, "{lin:?}");
    }
    let mut stretched = quad();
    stretched["renderMode"] = json!("stretch");
    fit_to_unity(&mut stretched, &mat4(flat), [1.0; 3], &ps);
    assert!(needs(&stretched).contains(&"depthFlat".to_string()));
    ps["moveWithTransform"] = json!(1);
    let mut world = quad();
    fit_to_unity(&mut world, &mat4(flat), [1.0; 3], &ps);
    assert!(needs(&world).contains(&"depthFlat".to_string()));
    ps["moveWithTransform"] = json!(0);
    let edge_on = [[0.0, 0.0, 50.0], [0.0, 50.0, 0.0], [0.0, 0.0, 0.0]];
    let mut side = quad();
    fit_to_unity(&mut side, &mat4(edge_on), [1.0; 3], &ps);
    assert!(needs(&side).contains(&"depthFlat".to_string()));
}

#[test]
fn a_mesh_shape_placed_at_random_carries_its_points_and_its_triangles() {
    let mesh = |place: i64, extra: Value| {
        let mut sh = json!({ "placementMode": place, "m_MeshSpawn": { "mode": 0, "spread": 0.0 }, "m_UseMeshColors": true,
            "m_UseMeshMaterialIndex": false, "m_MeshNormalOffset": 0.0, "m_Scale": { "x": 2.0, "y": 1.0, "z": 1.0 } });
        for (k, v) in extra.as_object().unwrap() {
            sh[k] = v.clone();
        }
        shape(6, sh)
    };
    let carried = |tinted: bool| {
        json!({ "renderMode": "billboard", "emitDir": [0.0, 1.0], "shape": { "meshQuad": false, "meshShapeType": 0,
            "meshPoints": [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 2.0, 0.5]], "meshTriangles": [0, 1, 2], "meshTinted": tinted } })
    };
    let mut at_vertex = carried(false);
    assert!(story_spawn(
        &mut at_vertex,
        &system(mesh(0, json!({})), 0.0),
        UNIT,
        100.0,
        false
    ));
    assert_eq!(at_vertex["spawn3"]["type"], json!(6));
    assert_eq!(
        at_vertex["spawn3"]["points"],
        json!([0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 2.0, 0.5])
    );
    assert!(at_vertex["spawn3"].get("triangles").is_none());
    assert_eq!(at_vertex["spawn3"]["scale"], json!([2.0, 1.0, 1.0]));
    assert_eq!(needs(&at_vertex), vec!["shapeMesh", "spawn3"]);
    assert!(at_vertex["shape"].get("meshPoints").is_none());
    assert!(at_vertex.get("emitDir").is_none());
    let mut on_surface = carried(false);
    assert!(story_spawn(
        &mut on_surface,
        &system(mesh(2, json!({})), 0.0),
        UNIT,
        100.0,
        false
    ));
    assert_eq!(on_surface["spawn3"]["triangles"], json!([0, 1, 2]));
    let held = |sys: Value, ps: Value| {
        let mut s = sys;
        assert!(!story_spawn(&mut s, &ps, UNIT, 100.0, false));
        assert!(s.get("spawn3").is_none());
        assert!(s["shape"].get("meshPoints").is_none());
        needs(&s)
    };
    assert_eq!(
        held(carried(true), system(mesh(0, json!({})), 0.0)),
        vec!["shapeMeshOther"],
        "a tinted mesh whose colours were not read"
    );
    let mut tinted = carried(true);
    tinted["shape"]["meshColors"] = json!([255, 0, 0, 255, 0, 255, 0, 128, 10, 20, 30, 40]);
    assert!(story_spawn(
        &mut tinted,
        &system(mesh(2, json!({})), 0.0),
        UNIT,
        100.0,
        false
    ));
    assert_eq!(
        tinted["spawn3"]["colors"],
        json!([255, 0, 0, 255, 0, 255, 0, 128, 10, 20, 30, 40])
    );
    assert_eq!(
        needs(&tinted),
        vec!["shapeMeshColor", "shapeMesh", "spawn3"]
    );
    assert!(tinted["shape"].get("meshColors").is_none());
    let plain = mesh(0, json!({ "m_UseMeshColors": false }));
    let mut untinted = carried(true);
    untinted["shape"]["meshColors"] = json!([255, 0, 0, 255, 0, 255, 0, 128, 10, 20, 30, 40]);
    assert!(story_spawn(
        &mut untinted,
        &system(plain, 0.0),
        UNIT,
        100.0,
        false
    ));
    assert!(untinted["spawn3"].get("colors").is_none());
    assert_eq!(needs(&untinted), vec!["shapeMesh", "spawn3"]);
    let looped = |place: i64| {
        mesh(
            place,
            json!({ "m_MeshSpawn": { "mode": 1, "spread": 0.0 } }),
        )
    };
    assert_eq!(
        held(carried(false), system(looped(0), 0.0)),
        vec!["shapeMeshLoop"],
        "Loop walks the vertices"
    );
    let mut on_triangles = carried(false);
    assert!(
        story_spawn(
            &mut on_triangles,
            &system(looped(2), 0.0),
            UNIT,
            100.0,
            false
        ),
        "a triangle is drawn at random whatever the spawn mode"
    );
    assert_eq!(needs(&on_triangles), vec!["shapeMesh", "spawn3"]);
    assert_eq!(
        held(carried(false), system(mesh(0, json!({})), 1.0)),
        vec!["shapeMeshOther"]
    );
    assert_eq!(
        held(carried(false), system(mesh(1, json!({})), 0.0)),
        vec!["shapeMeshOther"]
    );
}

#[test]
fn the_noise_block_carries_quality_octaves_and_the_three_amounts() {
    let mut ps = system(shape(4, json!({})), 1.0);
    ps["InitialModule"]["size3D"] = json!(false);
    ps["NoiseModule"] = json!({ "enabled": true, "separateAxes": false, "strength": constant(1.0), "frequency": 0.5, "scrollSpeed": constant(0.0),
        "damping": true, "quality": 1, "octaves": 2, "octaveMultiplier": 0.5, "octaveScale": 2.0, "remapEnabled": false,
        "positionAmount": constant(1.5), "rotationAmount": constant(40.0), "sizeAmount": constant(0.6) });
    let mut s = quad();
    story_depth(&mut s, &ps, 100.0);
    let n = &s["depth"]["noise"];
    assert_eq!(
        (n["quality"].as_i64(), n["octaves"].as_i64()),
        (Some(1), Some(2))
    );
    assert!(
        close(n["octaveMultiplier"].as_f64().unwrap(), 0.5)
            && close(n["octaveScale"].as_f64().unwrap(), 2.0)
    );
    assert!(close(n["position"]["v"].as_f64().unwrap(), 1.5));
    assert!(
        close(n["turn"]["v"].as_f64().unwrap(), 20.0),
        "half the rotation amount, degrees"
    );
    assert_eq!(
        n["turnSign"],
        json!(-1),
        "a billboard's turn is drawn clockwise"
    );
    assert!(
        close(n["size"]["v"].as_f64().unwrap(), 0.3),
        "half the size amount"
    );
    assert_eq!(needs(&s), vec!["noiseKinds", "depth"]);
    let mut mesh = json!({ "renderMode": "mesh" });
    story_depth(&mut mesh, &ps, 100.0);
    assert!(mesh["depth"]["noise"].get("turnSign").is_none());
    ps["NoiseModule"]["positionAmount"] = constant(0.0);
    let mut still = quad();
    story_depth(&mut still, &ps, 100.0);
    assert_eq!(
        still["depth"]["noise"]["position"],
        json!({ "mode": "const", "v": 0.0 })
    );
    ps["InitialModule"]["size3D"] = json!(true);
    let mut wide = quad();
    story_depth(&mut wide, &ps, 100.0);
    assert!(needs(&wide).contains(&"noiseSize3".to_string()));
    let plain = json!({ "enabled": true, "separateAxes": false, "strength": constant(1.0), "frequency": 0.5, "scrollSpeed": constant(0.0),
        "damping": true, "quality": 2, "octaves": 1, "remapEnabled": false, "positionAmount": constant(1.0), "rotationAmount": constant(0.0), "sizeAmount": constant(0.0) });
    ps["NoiseModule"] = plain;
    let mut bare = quad();
    story_depth(&mut bare, &ps, 100.0);
    let n = bare["depth"]["noise"].as_object().unwrap();
    assert!(
        ["quality", "octaves", "position", "turn", "size"]
            .iter()
            .all(|k| !n.contains_key(*k))
    );
    assert_eq!(needs(&bare), vec!["depth"]);
}

#[test]
fn the_effect_plane_stands_a_hundred_units_before_the_story_camera() {
    let mut s = quad();
    story_depth(&mut s, &system(shape(4, json!({})), 1.0), 100.0);
    assert!(close(s["depth"]["cam"].as_f64().unwrap(), 10_000.0));
}

#[test]
fn a_limit_or_a_noise_puts_any_system_in_the_depth_simulation() {
    let limit = |dampen: f64| json!({ "enabled": true, "separateAxis": false, "inWorldSpace": false, "dampen": dampen, "magnitude": constant(1.0), "drag": constant(0.0) });
    let noise = |strength: f64| {
        json!({ "enabled": true, "separateAxes": false, "strength": constant(strength), "frequency": 0.5, "scrollSpeed": constant(0.0),
        "damping": true, "quality": 2, "octaves": 1, "remapEnabled": false, "positionAmount": constant(1.0), "sizeAmount": constant(0.0) })
    };
    let upright = mat4([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0]]);
    let mut ps = system(shape(5, json!({})), 1.0);
    assert!(!limits_or_wanders(&ps));
    ps["ClampVelocityModule"] = limit(0.0);
    assert!(
        !limits_or_wanders(&ps),
        "a limit that never damps changes nothing"
    );
    ps["ClampVelocityModule"] = limit(0.3);
    assert!(limits_or_wanders(&ps));
    let mut s = quad();
    fit_to_unity(&mut s, &upright, [1.0; 3], &ps);
    assert!(
        s["depth"].is_object() && s["spawn3"]["type"] == json!(5),
        "{s}"
    );
    assert!(close(s["velocityClamp"]["dampen"].as_f64().unwrap(), 0.3));
    let mut calm = system(shape(5, json!({})), 1.0);
    calm["NoiseModule"] = noise(0.0);
    assert!(!limits_or_wanders(&calm));
    calm["NoiseModule"] = noise(0.4);
    assert!(limits_or_wanders(&calm));
    let mut flat = quad();
    fit_to_unity(
        &mut flat,
        &upright,
        [1.0; 3],
        &system(shape(5, json!({})), 1.0),
    );
    assert!(flat.get("depth").is_none(), "nothing to simulate in depth");
}

#[test]
fn a_shapeless_or_an_edge_emitter_in_the_depth_simulation_has_its_own_draw() {
    let limit = json!({ "enabled": true, "separateAxis": false, "inWorldSpace": false, "dampen": 0.5, "magnitude": constant(1.0) });
    let axes = [[0.0, 50.0, 0.0], [-50.0, 0.0, 0.0], [0.0, 0.0, 200.0]];
    let mut none = json!({ "ShapeModule": { "enabled": false }, "moveWithTransform": 0, "ClampVelocityModule": limit,
        "InitialModule": { "startSpeed": constant(2.0), "startRotation": constant(0.0) } });
    let mut s = quad();
    fit_to_unity(&mut s, &mat4(axes), [1.0; 3], &none);
    assert_eq!(s["spawn3"]["type"], json!(-1));
    assert!(s.get("emitDir").is_none() && s["depth"].is_object());
    let lin: Vec<f64> = s["spawn3"]["lin"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    assert!(
        close(lin[2], 0.0) && close(lin[5], 0.0) && close(lin[8], 200.0),
        "{lin:?}"
    );
    none["moveWithTransform"] = json!(1);
    let mut w = quad();
    fit_to_unity(&mut w, &mat4(axes), [1.0; 3], &none);
    assert!(
        close(w["spawn3"]["lin"][8].as_f64().unwrap(), 100.0),
        "a World system leaves along the unit +Z"
    );
    let mut edge = system(shape(12, json!({})), 1.0);
    edge["ShapeModule"]["radius"] = json!({ "value": 3.0, "mode": 0, "spread": 0.25 });
    edge["ClampVelocityModule"] = none["ClampVelocityModule"].clone();
    let mut e = quad();
    fit_to_unity(&mut e, &mat4(UNIT), [1.0; 3], &edge);
    assert_eq!(e["spawn3"]["type"], json!(12));
    assert!(close(e["spawn3"]["radiusSpread"].as_f64().unwrap(), 0.25));
    assert!(!needs(&e).contains(&"spawnArcOther".to_string()));
    edge["ShapeModule"]["radius"]["mode"] = json!(1);
    let mut looped = quad();
    fit_to_unity(&mut looped, &mat4(UNIT), [1.0; 3], &edge);
    assert!(needs(&looped).contains(&"spawnArcOther".to_string()));
}

#[test]
fn shapes_and_laws_the_runtime_has_no_exact_draw_for_are_held_by_name() {
    let mut mesh_shape = json!({ "renderMode": "billboard", "shape": { "meshQuad": false } });
    let ps = system(shape(6, json!({ "placementMode": 0 })), 0.0);
    assert!(!story_spawn(&mut mesh_shape, &ps, UNIT, 100.0, false));
    assert_eq!(needs(&mesh_shape), vec!["shapeMeshOther"]);
    let mut quad_shape = json!({ "renderMode": "billboard", "shape": { "meshQuad": true } });
    let still = system(
        shape(
            6,
            json!({ "placementMode": 2, "m_MeshSpawn": { "mode": 0 } }),
        ),
        0.0,
    );
    assert!(!story_spawn(&mut quad_shape, &still, UNIT, 100.0, false));
    assert!(
        needs(&quad_shape).is_empty(),
        "the built-in quad's surface is the box"
    );
    let moving = system(
        shape(
            6,
            json!({ "placementMode": 2, "m_MeshSpawn": { "mode": 0 } }),
        ),
        1.0,
    );
    let mut sent = json!({ "renderMode": "billboard", "shape": { "meshQuad": true } });
    story_spawn(&mut sent, &moving, UNIT, 100.0, false);
    assert_eq!(
        needs(&sent),
        vec!["shapeMeshOther"],
        "the way out is the mesh's normal"
    );
    let mut shell = quad();
    assert!(story_spawn(
        &mut shell,
        &system(shape(15, json!({})), 1.0),
        UNIT,
        100.0,
        false
    ));
    assert_eq!(needs(&shell), vec!["spawn3"]);
    assert_eq!(shell["spawn3"]["boxThickness"], json!([0.5, 0.0, 0.0]));
    let mut thin = quad();
    let zero = shape(
        15,
        json!({ "boxThickness": { "x": 0.0, "y": 0.0, "z": 0.0 } }),
    );
    assert!(story_spawn(
        &mut thin,
        &system(zero, 1.0),
        UNIT,
        100.0,
        false
    ));
    assert_eq!(thin["spawn3"]["boxThickness"], json!([0.0, 0.0, 0.0]));
    let mut scattered = quad();
    let jitter = shape(0, json!({ "randomPositionAmount": 0.1 }));
    assert!(story_spawn(
        &mut scattered,
        &system(jitter, 1.0),
        UNIT,
        100.0,
        false
    ));
    assert_eq!(needs(&scattered), vec!["spawn3"]);
    assert_eq!(scattered["spawn3"]["randomPos"], json!(0.1));
    let mut turned = json!({ "ShapeModule": { "enabled": false }, "moveWithTransform": 0,
        "InitialModule": { "startSpeed": constant(0.0), "startRotation": constant(1.5) } });
    let mut mesh = json!({ "renderMode": "mesh" });
    assert!(!story_spawn(&mut mesh, &turned, UNIT, 100.0, false));
    assert!(
        needs(&mesh).is_empty(),
        "a shapeless emitter's particles turn about +Z, the turn the frame already makes"
    );
    turned["InitialModule"]["startRotation"] =
        json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": 0.0 });
    let mut level = json!({ "renderMode": "mesh" });
    story_spawn(&mut level, &turned, UNIT, 100.0, false);
    assert!(
        needs(&level).is_empty(),
        "a turn of zero has no axis to get wrong"
    );
}

#[test]
fn a_local_scaled_emitter_takes_its_axes_from_the_rotation_not_the_sheared_matrix() {
    let sheared = mat4([[1.0, 0.0, 0.0], [0.6, 0.8, 0.0], [0.0, 0.0, 1.0]]);
    let turn = unity_euler([0.0, 0.0, 30.0]);
    let limit = json!({ "enabled": true, "separateAxis": false, "inWorldSpace": false, "dampen": 0.5, "magnitude": constant(1.0) });
    let mut ps = system(shape(5, json!({})), 1.0);
    ps["scalingMode"] = json!(1);
    ps["ClampVelocityModule"] = limit;
    let mut s = quad();
    fit_to_unity_turned(&mut s, &sheared, [2.0, 3.0, 1.0], &ps, Some(turn));
    let lin: Vec<f64> = s["spawn3"]["lin"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    for row in 0..3 {
        for col in 0..3 {
            let want = turn[row][col] * [2.0, 3.0, 1.0][col] * 100.0;
            assert!(
                (lin[row * 3 + col] - want).abs() < 1e-6,
                "{row} {col} {lin:?}"
            );
        }
    }
    assert_eq!(
        s["velocityClamp"]["local"],
        json!(true),
        "the limit is measured in the emitter's own frame"
    );
    assert!(s["velocityClamp"]["unit"].as_f64().unwrap() > 0.0);
    let mut even = quad();
    fit_to_unity_turned(
        &mut even,
        &mat4(UNIT),
        [1.0; 3],
        &ps,
        Some(unity_euler([0.0; 3])),
    );
    assert!(even["velocityClamp"].get("local").is_none());
}

#[test]
fn a_local_quad_the_flat_fold_cannot_say_takes_a_frame() {
    assert!(folds_flat(&mat4(UNIT)));
    assert!(folds_flat(&mat4([
        [0.0, 1.0, 0.0],
        [-1.0, 0.0, 0.0],
        [0.0, 0.0, 1.0]
    ])));
    assert!(
        folds_flat(&mat4([
            [1.0, 0.0, 0.0],
            [0.0, 0.5, 0.866],
            [0.0, -0.866, 0.5]
        ])),
        "a tilt about x only foreshortens"
    );
    let mirrored = mat4([[-1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]]);
    assert!(
        !folds_flat(&mirrored),
        "seen from behind the quad is mirrored, which a turn cannot say"
    );
    let ps = json!({ "scalingMode": 0, "InitialModule": {} });
    let mut s = json!({ "renderMode": "billboard" });
    align_frame(
        &mut s,
        &ps,
        2,
        &mirrored,
        unity_euler([0.0, 180.0, 0.0]),
        [1.0; 3],
    );
    assert!(
        (s["alignFrame"][0].as_f64().unwrap() + 1.0).abs() < 1e-9,
        "{s}"
    );
    assert_eq!(needs(&s), vec!["alignFrame", "alignScale"]);
    let mut flat = json!({ "renderMode": "billboard" });
    align_frame(
        &mut flat,
        &ps,
        2,
        &mat4(UNIT),
        unity_euler([0.0; 3]),
        [1.0; 3],
    );
    assert!(flat.get("alignFrame").is_none());
    let mut view = json!({ "renderMode": "billboard" });
    align_frame(
        &mut view,
        &ps,
        0,
        &mirrored,
        unity_euler([0.0, 180.0, 0.0]),
        [1.0; 3],
    );
    assert!(
        view.get("alignFrame").is_none(),
        "a View billboard ignores the emitter's turn"
    );
}

#[test]
fn a_materials_tiling_is_cut_out_of_the_texture_texel_for_texel() {
    let (w, h) = (4u32, 2u32);
    let px: Vec<u8> = (0..w * h).flat_map(|i| [i as u8, 0, 0, 255]).collect();
    let reds = |got: &(Vec<u8>, u32, u32)| got.0.chunks(4).map(|c| c[0]).collect::<Vec<u8>>();
    let mirrored = bake_st(&px, w, h, [-1.0, 1.0, 0.0, 0.0], [false, false]).unwrap();
    assert_eq!((mirrored.1, mirrored.2), (4, 2));
    assert_eq!(reds(&mirrored), vec![3, 2, 1, 0, 7, 6, 5, 4]);
    let upper = bake_st(&px, w, h, [0.5, 0.5, 0.5, 0.5], [false, false]).unwrap();
    assert_eq!((upper.1, upper.2), (2, 1));
    assert_eq!(reds(&upper), vec![2, 3]);
    let clamped = bake_st(&px, w, h, [-1.0, 1.0, 0.0, 0.0], [true, false]).unwrap();
    assert_eq!(reds(&clamped), vec![0, 0, 0, 0, 4, 4, 4, 4]);
    assert!(bake_st(&px, w, h, [2.0, 1.0, 0.0, 0.0], [false, false]).is_none());
}

#[test]
fn a_velocity_aligned_billboard_is_framed_per_particle_and_simulated_in_depth() {
    let mut ps = system(shape(4, json!({})), 1.0);
    ps["InitialModule"]["rotation3D"] = json!(true);
    ps["InitialModule"]["startRotationX"] = constant(std::f64::consts::FRAC_PI_2);
    ps["InitialModule"]["startRotationY"] = constant(0.0);
    let mut s = quad();
    s["alignVelocity"] = json!(true);
    story_rotation3(&mut s, &ps, 4);
    assert!(close(s["startRotation3"]["x"]["v"].as_f64().unwrap(), 90.0));
    align_frame(&mut s, &ps, 4, &mat4(UNIT), unity_euler([0.0; 3]), [1.0; 3]);
    assert_eq!(
        s["alignFrame"],
        json!([1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0])
    );
    let r = json!({ "m_Flip": { "x": 0.0, "y": 0.0, "z": 0.0 }, "m_MaxParticleSize": 0.5, "m_MinParticleSize": 0.0 });
    story_renderer(&mut s, &ps, &r, 4, false);
    assert!(needs(&s).contains(&"velocityAlign".to_string()));
    let mut mesh = json!({ "renderMode": "mesh", "mesh": {} });
    align_frame(
        &mut mesh,
        &ps,
        4,
        &mat4(UNIT),
        unity_euler([0.0; 3]),
        [1.0; 3],
    );
    assert_eq!(needs(&mesh), vec!["meshAlign"]);
    let mut tilted = quad();
    tilted["alignVelocity"] = json!(true);
    let mut cone = shape(4, json!({}));
    cone["angle"] = json!(25.0);
    fit_to_unity(
        &mut tilted,
        &mat4([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0]]),
        [1.0; 3],
        &system(cone, 1.0),
    );
    assert!(tilted["spawn3"].is_object() && tilted["depth"].is_object());
}

#[test]
fn a_mesh_turned_by_a_flat_rotation_asks_its_shape_for_the_axis() {
    let mut ps = system(
        shape(5, json!({ "m_Scale": { "x": 4.0, "y": 2.0, "z": 0.0 } })),
        0.0,
    );
    ps["InitialModule"]["startRotation"] = constant(0.5);
    let mut s = json!({ "renderMode": "mesh" });
    assert!(story_spawn(&mut s, &ps, UNIT, 100.0, false));
    assert_eq!(s["spawn3"]["axis"], json!(true));
    assert_eq!(needs(&s), vec!["turnAxis", "spawn3"]);
    let mut world = ps.clone();
    world["moveWithTransform"] = json!(1);
    let mut w = json!({ "renderMode": "mesh" });
    story_spawn(&mut w, &world, UNIT, 100.0, false);
    assert!(needs(&w).contains(&"turnAxisShape".to_string()));
    let squeezed = [[100.0, 0.0, 0.0], [0.0, 40.0, 0.0], [0.0, 0.0, 100.0]];
    let mut q = json!({ "renderMode": "mesh" });
    story_spawn(&mut q, &ps, squeezed, 100.0, false);
    assert!(needs(&q).contains(&"turnAxisShape".to_string()));
    let mut cone = system(shape(4, json!({})), 0.0);
    cone["InitialModule"]["startRotation"] = constant(0.5);
    let mut c = json!({ "renderMode": "mesh" });
    assert!(!story_spawn(&mut c, &cone, UNIT, 100.0, false));
    assert_eq!(needs(&c), vec!["turnAxisShape"]);
    ps["InitialModule"]["rotation3D"] = json!(true);
    let mut three = json!({ "renderMode": "mesh" });
    assert!(!story_spawn(&mut three, &ps, UNIT, 100.0, false));
}

#[test]
fn a_shapeless_emitter_sends_its_particles_along_the_matrix_z_at_the_projected_speed() {
    let axes = [[100.0, 0.0, 0.0], [0.0, 12.5, 0.0], [60.0, -80.0, 100.0]];
    let off = json!({ "ShapeModule": { "enabled": false }, "moveWithTransform": 0 });
    let mut s = quad();
    aim_straight(&mut s, &off, axes, 56.25);
    assert!(close(s["emitDir"][0].as_f64().unwrap(), 0.6));
    assert!(close(s["emitDir"][1].as_f64().unwrap(), -0.8));
    assert!(close(
        s["startSpeed"]["v"].as_f64().unwrap(),
        300.0 * 100.0 / 56.25
    ));
    let mut world = off.clone();
    world["moveWithTransform"] = json!(1);
    let mut w = quad();
    aim_straight(&mut w, &world, axes, 56.25);
    let share = 100.0 / 100.0_f64.hypot(100.0);
    assert!(close(
        w["startSpeed"]["v"].as_f64().unwrap(),
        300.0 * 100.0 * share / 56.25
    ));
    let mut away = quad();
    aim_straight(&mut away, &off, UNIT, 100.0);
    assert!(away.get("emitDir").is_none());
    assert!(close(away["startSpeed"]["v"].as_f64().unwrap(), 0.0));
}

#[test]
fn a_box_emits_along_its_own_z_mirrored_by_a_negative_depth_and_the_emitters_when_flat() {
    let axes = [[100.0, 0.0, 0.0], [0.0, 100.0, 0.0], [0.0, 50.0, 80.0]];
    let aimed = |scale_z: f64, turn_x: f64| {
        let mut s = quad();
        let sh = shape(
            5,
            json!({ "m_Scale": { "x": 1.0, "y": 1.0, "z": scale_z }, "m_Rotation": { "x": turn_x, "y": 0.0, "z": 0.0 } }),
        );
        aim_straight(&mut s, &system(sh, 1.0), axes, 100.0);
        (
            s["emitDir"][1].as_f64().unwrap(),
            s["startSpeed"]["v"].as_f64().unwrap(),
        )
    };
    let (up, speed) = aimed(1.0, 0.0);
    assert!(close(up, 1.0) && close(speed, 150.0));
    assert!(close(aimed(-1.0, 0.0).0, -1.0));
    let (turned, fast) = aimed(1.0, 90.0);
    assert!(close(turned, -1.0) && close(fast, 300.0));
    assert!(close(aimed(0.0, 90.0).0, 1.0));
    let mut cone = quad();
    aim_straight(&mut cone, &system(shape(4, json!({})), 1.0), axes, 100.0);
    assert_eq!(cone, quad());
}

#[test]
fn the_renderer_inputs_are_carried_or_held() {
    let ps = json!({ "InitialModule": { "randomizeRotationDirection": 0.0 } });
    let r = |extra: Value| {
        let mut r = json!({ "m_Flip": { "x": 0.0, "y": 0.0, "z": 0.0 }, "m_MaxParticleSize": 0.5, "m_MinParticleSize": 0.0 });
        for (k, v) in extra.as_object().unwrap() {
            r[k] = v.clone();
        }
        r
    };
    let mut flipped = quad();
    story_renderer(
        &mut flipped,
        &ps,
        &r(json!({ "m_Flip": { "x": 1.0, "y": 0.25, "z": 0.0 } })),
        0,
        false,
    );
    assert_eq!(flipped["flip"], json!([1.0, 0.25]));
    assert_eq!(needs(&flipped), vec!["flipUV"]);
    let mut ram = quad();
    story_renderer(
        &mut ram,
        &ps,
        &r(json!({ "m_Flip": { "x": 1.0, "y": 0.0, "z": 0.0 } })),
        0,
        true,
    );
    assert!(ram.get("flip").is_none());
    assert_eq!(needs(&ram), vec!["flipOther"]);
    let mut facing = quad();
    story_renderer(&mut facing, &ps, &r(json!({})), 3, false);
    assert_eq!(needs(&facing), vec!["facingAlign"]);
    let mut streak = json!({ "renderMode": "stretch" });
    story_renderer(&mut streak, &ps, &r(json!({})), 4, false);
    assert!(streak.get("storyNeeds").is_none());
    let mut back = quad();
    let turning = json!({ "InitialModule": { "randomizeRotationDirection": 1.0 },
        "ClampVelocityModule": { "enabled": true, "drag": constant(0.1) } });
    story_renderer(
        &mut back,
        &turning,
        &r(json!({ "m_MinParticleSize": 0.1 })),
        0,
        false,
    );
    assert_eq!(
        needs(&back),
        vec!["flipRotation", "velocityDrag", "minParticleSize"]
    );
    assert_eq!(back["flipRotation"], json!(1.0));
    let mut plain = quad();
    story_renderer(&mut plain, &ps, &r(json!({})), 0, false);
    assert!(plain.get("storyNeeds").is_none() && plain.get("maxWorldSize").is_none());
}

#[test]
fn a_quad_that_can_outgrow_the_renderers_limit_is_held_to_it() {
    let ps = json!({});
    let r = json!({ "m_MaxParticleSize": 0.5 });
    let sized = |mode: &str, size: f64, grow: f64| {
        let mut s = json!({ "renderMode": mode, "startSize": { "mode": "range", "min": 10.0, "max": size },
            "sizeOverLife": [{ "t": 0.0, "v": 0.2 }, { "t": 1.0, "v": grow }] });
        story_renderer(&mut s, &ps, &r, 0, false);
        s
    };
    assert_eq!(sized("billboard", 700.0, 1.0)["maxWorldSize"], json!(640.0));
    assert_eq!(needs(&sized("stretch", 400.0, 2.0)), vec!["maxWorldSize"]);
    assert!(sized("billboard", 600.0, 1.0).get("maxWorldSize").is_none());
    assert!(sized("mesh", 900.0, 1.0).get("maxWorldSize").is_none());
}

#[test]
fn a_split_wrap_is_drawn_only_as_repeat_u_clamp_v_on_the_main_and_dissolve_lookups() {
    let sampler = json!([[1, 0, 1], [1, 0, 0], [1, 1, 0]]);
    let ram = |slots: Value| json!({ "ram": slots });
    assert_eq!(
        wrap_gaps(&ram(json!({ "mainTex": 0, "dissolveTex": 1 })), &sampler),
        vec!["wrapV"]
    );
    assert_eq!(
        wrap_gaps(&ram(json!({ "mainTex": 1, "dissolveTex": 0 })), &sampler),
        vec!["wrapV"]
    );
    assert_eq!(
        wrap_gaps(&ram(json!({ "mainTex": 1, "disturbTex": 0 })), &sampler),
        vec!["wrapAxes"]
    );
    assert_eq!(
        wrap_gaps(&ram(json!({ "mainTex": 2 })), &sampler),
        vec!["wrapAxes"]
    );
    assert!(wrap_gaps(&ram(json!({ "mainTex": 1, "ramTex": null })), &sampler).is_empty());
    assert_eq!(
        wrap_gaps(
            &json!({ "tex": 1, "trail": { "ram": { "mainTex": 0 } } }),
            &sampler
        ),
        vec!["wrapV"]
    );
    assert_eq!(wrap_gaps(&json!({ "tex": 0 }), &sampler), vec!["wrapAxes"]);
    assert!(wrap_gaps(&json!({ "tex": 1 }), &sampler).is_empty());
    assert!(wrap_gaps(&json!({ "tex": 0, "renderMode": "none" }), &sampler).is_empty());
    assert!(wrap_gaps(&json!({ "tex": 0, "uiNode": 3 }), &sampler).is_empty());
}

#[test]
fn adapting_keeps_the_custom_floats_of_a_ram_head_only() {
    let slots = json!([null, null, null, null, { "mode": "range", "min": -0.3, "max": 0.1 }, null, null, null]);
    let mut meta = json!({ "textures": [], "textureSampler": [[1, 0, 1]], "systems": [
        { "name": "a", "renderMode": "billboard", "customData": slots, "ram": { "kind": "disturb", "mainTex": 0 } },
        { "name": "b", "renderMode": "billboard", "customData": slots },
        { "name": "c", "renderMode": "billboard", "customData": slots, "ram": { "kind": "dissolveCd", "mainTex": null } },
    ] });
    adapt_systems(&mut meta);
    let s = meta["systems"].as_array().unwrap();
    assert_eq!(s[0]["customData"], slots);
    assert!(
        needs(&s[0]).contains(&"customData".to_string())
            && needs(&s[0]).contains(&"wrapV".to_string())
    );
    assert!(s[1].get("customData").is_none() && !needs(&s[1]).contains(&"customData".to_string()));
    assert!(s[2].get("customData").is_none());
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

#[test]
fn the_frame_is_the_bare_alignment_and_the_scale_rides_beside_it() {
    let turn = unity_euler([0.0, 0.0, 30.0]);
    let cols: [[f64; 3]; 3] = std::array::from_fn(|j| {
        let k = [2.0, 0.5, 1.0][j];
        std::array::from_fn(|i| turn[i][j] * k)
    });
    let mut s = json!({ "renderMode": "mesh", "mesh": { "pos": [0.0, 0.0] } });
    align_frame(
        &mut s,
        &json!({ "scalingMode": 0, "InitialModule": {} }),
        2,
        &mat4(cols),
        turn,
        [1.0; 3],
    );
    for k in 0..9 {
        assert!((s["alignFrame"][k].as_f64().unwrap() - turn[k / 3][k % 3]).abs() < 1e-6);
    }
    let sc: Vec<f64> = s["alignScale"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    assert!(
        (sc[0] / sc[1] - 1.0).abs() < 1e-6 && (sc[2] / sc[0] - 0.5).abs() < 1e-6,
        "{sc:?}"
    );
    assert_eq!(s["alignLocal"], json!(true));
    assert_eq!(needs(&s), vec!["alignFrame", "alignScale"]);
    let mut view = json!({ "renderMode": "mesh", "mesh": { "pos": [0.0, 0.0] } });
    align_frame(
        &mut view,
        &json!({ "scalingMode": 0, "InitialModule": {} }),
        0,
        &mat4(cols),
        turn,
        [1.0; 3],
    );
    assert!(view.get("alignLocal").is_none());
    assert!((view["alignFrame"][0].as_f64().unwrap() - 1.0).abs() < 1e-9);
}

#[test]
fn a_local_mesh_shapes_spawn_box_takes_its_own_scale_not_its_parents() {
    let world = mat4([[330.0, 0.0, 0.0], [0.0, 110.0, 0.0], [0.0, 0.0, 1.0]]);
    let mut s = json!({ "renderMode": "billboard", "startSpeed": { "mode": "const", "v": 0.0 },
        "startSize": { "mode": "const", "v": 22000.0 },
        "shape": { "type": "box", "unityType": 6, "meshQuad": false, "box": [30365.0, 12066.0], "posOffset": [2200.0, 0.0] } });
    let ps = json!({ "scalingMode": 1, "ShapeModule": { "enabled": true, "type": 6 }, "InitialModule": { "startSpeed": constant(0.0) } });
    fit_to_unity(&mut s, &world, [1.0, 1.0, 1.0], &ps);
    let k = 1.0 / 220.0;
    assert!((s["shape"]["box"][0].as_f64().unwrap() - 30365.0 * k).abs() < 1e-6);
    assert!((s["shape"]["box"][1].as_f64().unwrap() - 12066.0 * k).abs() < 1e-6);
    assert!((s["shape"]["posOffset"][0].as_f64().unwrap() - 2200.0 * k).abs() < 1e-6);
    assert!((s["startSize"]["v"].as_f64().unwrap() - 100.0).abs() < 1e-6);
}

#[test]
fn a_stretched_quad_is_held_when_its_particles_can_leave_the_screen_plane() {
    let upright = [[100.0, 0.0, 0.0], [0.0, 0.0, 100.0], [0.0, 100.0, 0.0]];
    let off = |speed: f64| json!({ "ShapeModule": { "enabled": false }, "InitialModule": { "startSpeed": constant(speed) } });
    assert!(leaves_the_plane(&off(1.0), UNIT));
    assert!(!leaves_the_plane(&off(0.0), UNIT));
    assert!(!leaves_the_plane(&off(1.0), upright));
    let cone = |angle: f64, extra: Value| {
        let mut sh = shape(4, extra);
        sh["angle"] = json!(angle);
        system(sh, 1.0)
    };
    assert!(!leaves_the_plane(&cone(0.0, json!({})), upright));
    assert!(leaves_the_plane(&cone(25.0, json!({})), upright));
    assert!(leaves_the_plane(
        &cone(0.0, json!({ "randomDirectionAmount": 0.2 })),
        upright
    ));
    assert!(leaves_the_plane(&cone(0.0, json!({})), UNIT));
    assert!(!leaves_the_plane(
        &system(shape(5, json!({})), 1.0),
        upright
    ));
    assert!(leaves_the_plane(&system(shape(0, json!({})), 1.0), upright));
    assert!(!leaves_the_plane(
        &system(shape(0, json!({})), 0.0),
        upright
    ));
    let mut pushed = off(0.0);
    pushed["VelocityModule"] = json!({ "enabled": true, "inWorldSpace": true, "x": constant(1.0), "y": constant(0.0), "z": constant(0.0) });
    assert!(!leaves_the_plane(&pushed, UNIT));
    pushed["VelocityModule"]["z"] = constant(0.5);
    assert!(leaves_the_plane(&pushed, UNIT));
    pushed["VelocityModule"] = json!({ "enabled": true, "inWorldSpace": false, "x": constant(0.0), "y": constant(1.0), "z": constant(0.0) });
    assert!(leaves_the_plane(&pushed, upright));
    assert!(!leaves_the_plane(&pushed, UNIT));
}

#[test]
fn the_limit_drag_rides_on_the_clamp_in_the_systems_units() {
    let mut ps = system(shape(4, json!({})), 1.0);
    ps["ClampVelocityModule"] = json!({ "enabled": true, "drag": constant(0.1), "multiplyDragByParticleSize": true, "multiplyDragByParticleVelocity": false });
    let mut s = quad();
    fit_to_unity(&mut s, &mat4(UNIT), [1.0; 3], &ps);
    let c = &s["velocityClamp"];
    assert_eq!(
        (
            c["drag"]["v"].as_f64(),
            c["dragSize"].as_bool(),
            c["dragSpeed"].as_bool()
        ),
        (Some(0.1), Some(true), Some(false))
    );
    assert_eq!(c["dampen"].as_f64(), Some(0.0));
    assert!(c["unit"].as_f64().unwrap() > 0.0);
    let mut plain = quad();
    fit_to_unity(
        &mut plain,
        &mat4(UNIT),
        [1.0; 3],
        &system(shape(4, json!({})), 1.0),
    );
    assert!(plain.get("velocityClamp").is_none());
}

#[test]
fn a_stretched_quad_that_leaves_the_plane_is_simulated_in_depth_or_held() {
    let tilted = mat4([[1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0, 0.0]]);
    let streak =
        || json!({ "renderMode": "stretch", "startSpeed": { "mode": "const", "v": 300.0 } });
    let mut cone = shape(4, json!({}));
    cone["angle"] = json!(25.0);
    let mut s = streak();
    fit_to_unity(&mut s, &tilted, [1.0; 3], &system(cone, 1.0));
    let got = needs(&s);
    assert!(got.contains(&"depth".to_string()) && !got.contains(&"stretchDepth".to_string()));
    assert_eq!(s["spawn3"]["type"], json!(4));
    let mut edge = streak();
    let mut line = shape(12, json!({}));
    line["m_Rotation"] = json!({ "x": 90.0, "y": 0.0, "z": 0.0 });
    fit_to_unity(&mut edge, &mat4(UNIT), [1.0; 3], &system(line, 1.0));
    assert!(
        !needs(&edge).contains(&"stretchDepth".to_string()) && edge["spawn3"]["type"] == json!(12)
    );
    let mut donut = streak();
    let mut ring = shape(17, json!({}));
    ring["m_Rotation"] = json!({ "x": 90.0, "y": 0.0, "z": 0.0 });
    fit_to_unity(&mut donut, &mat4(UNIT), [1.0; 3], &system(ring, 1.0));
    assert!(needs(&donut).contains(&"stretchDepth".to_string()) && donut.get("depth").is_none());
}

/// The client clamps a quad's larger side before it chooses how to face it, so the size limit holds for a
/// framed quad as for a camera-facing one; under a frame that scales the quad the limit's unit is not settled.
#[test]
fn a_size_limit_on_a_framed_quad_is_held_only_under_a_scaling_frame() {
    let ps = json!({ "scalingMode": 0, "InitialModule": {} });
    let turned = mat4([[-1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]]);
    let mut even = json!({ "renderMode": "billboard", "maxWorldSize": 640.0 });
    align_frame(
        &mut even,
        &ps,
        2,
        &turned,
        unity_euler([0.0, 180.0, 0.0]),
        [1.0; 3],
    );
    assert_eq!(needs(&even), vec!["alignFrame", "alignScale"]);
    let mut scaled = json!({ "renderMode": "billboard", "maxWorldSize": 640.0 });
    let wide = mat4([[-2.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, -1.0]]);
    align_frame(
        &mut scaled,
        &ps,
        2,
        &wide,
        unity_euler([0.0, 180.0, 0.0]),
        [2.0, 1.0, 1.0],
    );
    assert_eq!(
        needs(&scaled),
        vec!["alignFrame", "alignScale", "maxSizeFramed"]
    );
}
