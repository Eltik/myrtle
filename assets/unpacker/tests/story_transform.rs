use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    Options, align_frame, bake_builtin_plane, clockwise_quad, collect, story_rotation3, unity_euler,
};
use unpacker::export::mesh::Mat4;

type Objects = HashMap<i64, (i32, Value)>;

fn mat4(r: [[f64; 3]; 3], t: [f64; 3]) -> Mat4 {
    let mut m = [[0.0f32; 4]; 4];
    for i in 0..3 {
        for j in 0..3 {
            m[i][j] = r[i][j] as f32;
        }
        m[i][3] = t[i] as f32;
    }
    m[3][3] = 1.0;
    Mat4(m)
}

fn mul(a: [[f64; 3]; 3], b: [[f64; 3]; 3]) -> [[f64; 3]; 3] {
    std::array::from_fn(|i| std::array::from_fn(|j| (0..3).map(|k| a[i][k] * b[k][j]).sum()))
}

fn diag(d: [f64; 3]) -> [[f64; 3]; 3] {
    std::array::from_fn(|i| std::array::from_fn(|j| if i == j { d[i] } else { 0.0 }))
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn frame_of(s: &Value) -> Vec<f64> {
    let scale = s["alignScale"].as_array().expect("alignScale");
    s["alignFrame"]
        .as_array()
        .expect("alignFrame")
        .iter()
        .enumerate()
        .map(|(k, v)| v.as_f64().unwrap() * scale[k % 3].as_f64().unwrap())
        .collect()
}

fn assert_frame(s: &Value, want: [[f64; 3]; 3]) {
    let got = frame_of(s);
    for (k, g) in got.iter().enumerate() {
        assert!(
            (g - want[k / 3][k % 3]).abs() < 1e-5,
            "cell {k}: {got:?} vs {want:?}"
        );
    }
}

fn needs(s: &Value) -> Vec<String> {
    s["storyNeeds"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

fn mesh_sys() -> Value {
    json!({ "renderMode": "mesh", "mesh": { "pos": [0.0, 0.0, 1.0, 0.0, 0.0, 1.0], "uv": [0.0, 0.0, 1.0, 0.0, 0.0, 1.0], "idx": [0, 1, 2] } })
}

fn ps(scaling: i64) -> Value {
    json!({ "scalingMode": scaling, "InitialModule": { "startSize": constant(0.5) } })
}

#[test]
fn a_billboards_turn_is_negated_and_a_zero_stays_positive() {
    let mut s = json!({
        "renderMode": "billboard",
        "startRotation": { "mode": "range", "min": 45.0, "max": 0.0 },
        "rotOverLifeDegPerSec": { "mode": "curve", "curve": [{ "t": 0.0, "v": 30.0 }, { "t": 1.0, "v": -10.0 }] },
    });
    clockwise_quad(&mut s);
    assert_eq!(
        s["startRotation"],
        json!({ "mode": "range", "min": -45.0, "max": 0.0 })
    );
    assert!(
        s["startRotation"]["max"]
            .as_f64()
            .unwrap()
            .is_sign_positive()
    );
    assert_eq!(
        s["rotOverLifeDegPerSec"]["curve"],
        json!([{ "t": 0.0, "v": -30.0 }, { "t": 1.0, "v": 10.0 }])
    );

    for mode in ["mesh", "stretch"] {
        let mut m = json!({ "renderMode": mode, "startRotation": { "mode": "const", "v": 30.0 }, "rotOverLifeDegPerSec": null });
        let before = m.clone();
        clockwise_quad(&mut m);
        assert_eq!(m, before, "{mode}");
    }
}

#[test]
fn x_and_y_turns_are_exported_in_degrees_for_view_world_and_local_alignment() {
    let half_pi = std::f64::consts::FRAC_PI_2;
    let system = json!({
        "InitialModule": { "rotation3D": 1, "startRotationX": constant(half_pi), "startRotationY": constant(0.0) },
        "RotationModule": { "enabled": true, "separateAxes": true, "x": constant(0.0), "y": constant(-half_pi) },
    });
    for align in [0, 1, 2] {
        let mut s = json!({ "renderMode": "billboard" });
        story_rotation3(&mut s, &system, align);
        assert!((s["startRotation3"]["x"]["v"].as_f64().unwrap() - 90.0).abs() < 1e-9);
        assert_eq!(s["startRotation3"]["y"]["v"], json!(0.0));
        assert!((s["rotOverLife3"]["y"]["v"].as_f64().unwrap() + 90.0).abs() < 1e-9);
        assert_eq!(needs(&s), vec!["rotation3D".to_string()]);
    }
    for (align, mode) in [(4, "billboard"), (3, "mesh"), (0, "stretch")] {
        let mut s = json!({ "renderMode": mode });
        story_rotation3(&mut s, &system, align);
        assert!(
            s.get("startRotation3").is_none() && needs(&s).is_empty(),
            "{align} {mode}"
        );
    }

    let mut flat = system.clone();
    flat["InitialModule"]["rotation3D"] = json!(0);
    flat["RotationModule"]["separateAxes"] = json!(false);
    let mut s = json!({ "renderMode": "mesh" });
    story_rotation3(&mut s, &flat, 0);
    assert!(s.get("startRotation3").is_none() && s.get("rotOverLife3").is_none());

    let mut still = system;
    still["InitialModule"]["startRotationX"] = constant(0.0);
    still["RotationModule"]["enabled"] = json!(false);
    let mut s = json!({ "renderMode": "mesh" });
    story_rotation3(&mut s, &still, 0);
    assert!(needs(&s).is_empty());
}

#[test]
fn view_and_world_meshes_take_the_unturned_camera_and_local_ones_the_transform() {
    let turn = unity_euler([60.0, 0.0, 30.0]);
    let world = mat4(turn, [5.0, 6.0, 7.0]);
    let screen = |j: usize| turn[0][j].hypot(turn[1][j]);
    let mean = f64::midpoint(screen(0), screen(1));
    let fold = diag([mean / screen(0), mean / screen(1), mean / screen(0)]);
    for align in [0, 1] {
        let mut s = mesh_sys();
        align_frame(&mut s, &ps(0), align, &world, turn, [1.0; 3]);
        assert_frame(&s, fold);
        assert_eq!(
            needs(&s),
            vec!["alignFrame".to_string(), "alignScale".to_string()]
        );
    }
    let mut s = mesh_sys();
    align_frame(&mut s, &ps(0), 2, &world, turn, [1.0; 3]);
    assert_frame(&s, mul(turn, fold));

    let flat = unity_euler([0.0, 0.0, 30.0]);
    let mut s = mesh_sys();
    align_frame(&mut s, &ps(0), 2, &mat4(flat, [0.0; 3]), flat, [1.0; 3]);
    assert_frame(&s, flat);

    let mut facing = mesh_sys();
    align_frame(&mut facing, &ps(0), 3, &world, turn, [1.0; 3]);
    assert!(facing.get("alignFrame").is_none());
    assert_eq!(needs(&facing), vec!["meshAlign".to_string()]);
}

#[test]
fn the_scaling_modes_scale_reaches_each_mesh_axis_over_what_start_size_carries() {
    let mut s = mesh_sys();
    let own = [2.0, 1.0, 0.5];
    align_frame(
        &mut s,
        &ps(1),
        0,
        &mat4(diag(own), [0.0; 3]),
        diag([1.0; 3]),
        own,
    );
    assert_frame(&s, diag([1.0, 1.0, 0.25]));

    let turn = unity_euler([0.0, 0.0, 30.0]);
    let lossy = [3.0, 2.0, 1.0];
    let mut q = json!({ "renderMode": "billboard", "startRotation3": { "x": null, "y": null } });
    align_frame(
        &mut q,
        &ps(0),
        2,
        &mat4(mul(turn, diag(lossy)), [0.0; 3]),
        turn,
        [1.0; 3],
    );
    assert_frame(&q, mul(turn, diag([1.2, 0.8, 0.4])));

    let mut flat = json!({ "renderMode": "billboard" });
    align_frame(
        &mut flat,
        &ps(0),
        0,
        &Mat4::identity(),
        diag([1.0; 3]),
        [1.0; 3],
    );
    assert!(flat.get("alignFrame").is_none() && needs(&flat).is_empty());
}

#[test]
fn a_3d_sized_mesh_exports_its_depth_in_the_same_px_as_its_width() {
    let mut s = mesh_sys();
    let system = json!({
        "scalingMode": 1,
        "InitialModule": { "size3D": true, "startSize": constant(0.5), "startSizeY": constant(0.25), "startSizeZ": constant(0.8) },
    });
    let own = [2.0, 1.0, 1.0];
    align_frame(
        &mut s,
        &system,
        2,
        &mat4(diag(own), [0.0; 3]),
        diag([1.0; 3]),
        own,
    );
    let fx = f64::from((2.0f64 / 1.5) as f32);
    let z = s["startSizeZ"]["v"].as_f64().unwrap();
    assert!((z - 0.8 * 150.0 * fx).abs() < 1e-6, "{z}");
    assert!((frame_of(&s)[8] * z - 0.8 * 100.0).abs() < 1e-4);
}

#[test]
fn the_builtin_plane_is_exported_raw_in_xz_and_posed_by_its_turn() {
    let renderer =
        json!({ "m_Mesh": { "m_FileID": 4, "m_PathID": 10209 }, "m_RenderAlignment": 0 });
    let mut sys = json!({
        "renderMode": "mesh",
        "displayTex": true,
        "startSize": { "mode": "const", "v": 135.0 },
        "startSizeY": { "mode": "const", "v": 100.0 },
        "startRotation": { "mode": "const", "v": 10.0 },
    });
    bake_builtin_plane(&mut sys, &renderer, false);
    assert_eq!(
        sys["mesh"]["pos"],
        json!([-5.0, 0.0, 5.0, 0.0, 5.0, 0.0, -5.0, 0.0])
    );
    assert_eq!(sys["mesh"]["z"], json!([-5.0, -5.0, 5.0, 5.0]));
    assert_eq!(
        sys["mesh"]["uv"],
        json!([1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0])
    );
    assert_eq!(sys["startSizeY"]["v"], json!(100.0));
    assert_eq!(sys["startRotation"]["v"], json!(10.0));

    let r = unity_euler([90.0, 0.0, 0.0]);
    let size = [135.0, 100.0, 135.0 * 0.8 / 1.35];
    let z = [-5.0, -5.0, 5.0, 5.0];
    let corners: Vec<[f64; 2]> = (0..4)
        .map(|k| {
            let v = [
                sys["mesh"]["pos"][k * 2].as_f64().unwrap() * size[0],
                0.0,
                z[k] * size[2],
            ];
            let w: [f64; 3] = std::array::from_fn(|i| (0..3).map(|j| r[i][j] * v[j]).sum());
            [w[0], w[1]]
        })
        .collect();
    let h = 5.0 * 0.8 * 100.0;
    for (got, want) in corners
        .iter()
        .zip([[-675.0, h], [675.0, h], [675.0, -h], [-675.0, -h]])
    {
        assert!(
            (got[0] - want[0]).abs() < 1e-6 && (got[1] - want[1]).abs() < 1e-6,
            "{got:?} {want:?}"
        );
    }

    for (r, carried) in [
        (
            json!({ "m_Mesh": { "m_FileID": 4, "m_PathID": 10209 }, "m_RenderAlignment": 4 }),
            true,
        ),
        (renderer.clone(), false),
        (
            json!({ "m_Mesh": { "m_FileID": 4, "m_PathID": 10210 }, "m_RenderAlignment": 0 }),
            true,
        ),
    ] {
        let mut s = json!({ "renderMode": "mesh", "displayTex": carried });
        bake_builtin_plane(&mut s, &r, false);
        assert!(s.get("mesh").is_none(), "{r}");
    }
}

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn node(o: &mut Objects, go: i64, tf: i64, father: i64, name: &str, quat: [f64; 4]) {
    o.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
    o.insert(
        tf,
        (
            4,
            json!({
                "m_GameObject": pptr(go),
                "m_Father": pptr(father),
                "m_LocalPosition": { "x": 0.0, "y": 0.0, "z": 0.0 },
                "m_LocalRotation": { "x": quat[0], "y": quat[1], "z": quat[2], "w": quat[3] },
                "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 },
            }),
        ),
    );
}

fn turned_quad_effect(rotation3d: bool) -> Objects {
    let mut o = Objects::new();
    let (s30, c30) = (15.0f64.to_radians().sin(), 15.0f64.to_radians().cos());
    let h = std::f64::consts::FRAC_1_SQRT_2;
    node(&mut o, 1, 11, 0, "AVG_test_01", [0.0, 0.0, 0.0, 1.0]);
    node(&mut o, 2, 12, 11, "holder", [0.0, 0.0, s30, c30]);
    node(&mut o, 3, 13, 12, "quad", [h, 0.0, 0.0, h]);
    o.insert(
        20,
        (
            198,
            json!({
                "m_GameObject": pptr(3),
                "lengthInSec": 1.0,
                "looping": true,
                "scalingMode": 1,
                "InitialModule": {
                    "enabled": true,
                    "maxNumParticles": 5,
                    "rotation3D": rotation3d,
                    "startLifetime": constant(1.0),
                    "startSpeed": constant(0.0),
                    "startSize": constant(0.4),
                    "startRotation": constant(0.5),
                    "startRotationX": constant(1.0),
                    "startRotationY": constant(0.0),
                },
                "EmissionModule": { "enabled": true, "rateOverTime": constant(5.0), "m_Bursts": [] },
            }),
        ),
    );
    o.insert(
        31,
        (
            199,
            json!({ "m_GameObject": pptr(3), "m_Materials": [], "m_Enabled": true, "m_RenderMode": 0, "m_RenderAlignment": 2 }),
        ),
    );
    o
}

/// The frame is Unity's `Transform.rotation` up the chain, and a Local quad that turns in 3D is not also folded flat.
#[test]
fn a_local_quad_turning_in_3d_takes_its_chains_rotation_unfolded() {
    let c = collect(
        &turned_quad_effect(true),
        &HashMap::new(),
        Options::default(),
    );
    let s = &c.particles[0].json;
    assert_frame(
        s,
        mul(unity_euler([0.0, 0.0, 30.0]), unity_euler([90.0, 0.0, 0.0])),
    );
    assert!((s["startSize"]["v"].as_f64().unwrap() - 40.0).abs() < 1e-4);
    assert!(s.get("startSizeY").is_none_or(Value::is_null));
    assert!(
        (s["startRotation"]["v"].as_f64().unwrap() + 0.5f64.to_degrees()).abs() < 1e-6,
        "{}",
        s["startRotation"]
    );
    let mut n = needs(s);
    n.sort();
    assert_eq!(
        n,
        vec![
            "alignFrame".to_string(),
            "alignScale".to_string(),
            "rotation3D".to_string()
        ]
    );

    let c = collect(
        &turned_quad_effect(false),
        &HashMap::new(),
        Options::default(),
    );
    let s = &c.particles[0].json;
    assert!(s.get("alignFrame").is_some());
    assert_eq!(s["foldLost"], serde_json::json!(true));
    assert!(s.get("startSizeY").is_none_or(Value::is_null));
}

#[test]
fn a_frame_under_a_mirrored_parent_takes_the_measured_scale_or_a_hold() {
    let under = |align: i64, parent: [f64; 3], mode: i64| {
        let mut o = turned_quad_effect(true);
        let quats = [
            [
                0.139_694_035_053_253_17,
                0.279_388_070_106_506_35,
                0.419_082_105_159_759_5,
                0.852_524_518_966_674_8,
            ],
            [
                0.236_943_289_637_565_6,
                -0.078_981_094_062_328_34,
                0.157_962_188_124_656_68,
                0.955_336_511_135_101_3,
            ],
        ];
        for (tf, q, s) in [(12, quats[0], parent), (13, quats[1], [1.5, 0.5, 2.0])] {
            let t = &mut o.get_mut(&tf).unwrap().1;
            t["m_LocalRotation"] = json!({ "x": q[0], "y": q[1], "z": q[2], "w": q[3] });
            t["m_LocalScale"] = json!({ "x": s[0], "y": s[1], "z": s[2] });
        }
        o.get_mut(&20).unwrap().1["scalingMode"] = json!(0);
        o.get_mut(&31).unwrap().1["m_RenderAlignment"] = json!(align);
        o.get_mut(&31).unwrap().1["m_RenderMode"] = json!(mode);
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let measured = [
        -2.818_696_498_870_849_6,
        0.557_542_622_089_386,
        2.011_567_592_620_849_6,
    ];
    let view = under(0, [-2.0, 1.0, 1.0], 0);
    let sc: Vec<f64> = view["alignScale"]
        .as_array()
        .expect("alignScale")
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    for j in [0, 2] {
        let (got, want) = (sc[j] / sc[1], measured[j] / measured[1]);
        assert!((got - want).abs() < 1e-5, "{sc:?}");
    }
    assert!(!needs(&view).contains(&"alignMirrored".to_string()));
    assert!(needs(&under(2, [-2.0, 1.0, 1.0], 0)).contains(&"alignMirrored".to_string()));
    assert!(!needs(&under(2, [2.0, 1.0, 1.0], 0)).contains(&"alignMirrored".to_string()));
    let flat = under(2, [-2.0, 1.0, 1.0], 1);
    assert!(
        flat.get("alignFrame").is_none() && !needs(&flat).contains(&"alignMirrored".to_string())
    );
}
