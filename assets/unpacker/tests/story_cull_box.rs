use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    CULLING_NEED, CullFrame, CullMeshes, StoryCulling, cull_frame, force_curve_range,
    procedural_cull_box, procedural_culling, settle_culling, story_culling,
};
use unpacker::export::mesh::Mat4;

const REAL: &str = include_str!("assets/cull_box_real.json");
const SYNTHETIC: &str = include_str!("assets/cull_box_synthetic.json");
const FORCE: &str = include_str!("assets/cull_box_force.json");
/// The two systems the rows list as held for their force curves, which the sampled force law now ports.
const FORCE_CURVED: [&str; 2] = ["avg_51_clouds_01#0 smokes_l", "avg_51_clouds_01#2 smokes_r"];
const GATES: [&str; 5] = [
    include_str!("assets/cull_gate_real_0.json"),
    include_str!("assets/cull_gate_real_1.json"),
    include_str!("assets/cull_gate_real_2.json"),
    include_str!("assets/cull_gate_real_3.json"),
    include_str!("assets/cull_gate_real_4.json"),
];

fn rows(text: &str) -> Vec<Value> {
    let v: Value = serde_json::from_str(text).expect("fixture parses");
    v["rows"].as_array().cloned().unwrap_or_default()
}

fn pair(v: &Value) -> Option<[[f32; 3]; 2]> {
    let side = |i: usize| -> Option<[f32; 3]> {
        let a = v.get(i)?.as_array()?;
        Some([0, 1, 2].map(|k| a.get(k).and_then(Value::as_f64).unwrap_or(f64::NAN) as f32))
    };
    Some([side(0)?, side(1)?])
}

fn words<const N: usize>(v: &Value) -> [u32; N] {
    std::array::from_fn(|i| v.get(i).and_then(Value::as_u64).unwrap_or(0) as u32)
}

fn engine_box_mismatches(rows: &[Value]) -> Vec<String> {
    let mut bad = Vec::new();
    for row in rows {
        let meshes = CullMeshes {
            renderer: pair(&row["mb"]),
            shape: pair(&row["sm"]),
        };
        let to_local = words::<12>(&row["w"]).map(f32::from_bits);
        let want = words::<6>(&row["box"]);
        match procedural_cull_box(&row["ps"], &row["r"], &meshes, &to_local) {
            Some(b) if b.map(f32::to_bits) == want => {}
            got => bad.push(format!(
                "{}: {:?} against {:?}",
                row["k"],
                got.map(|b| b.map(f32::to_bits)),
                want
            )),
        }
    }
    bad
}

#[test]
fn the_procedural_box_is_the_engines_word_for_word_on_every_real_culling_system() {
    let rows = rows(REAL);
    assert_eq!(rows.len(), 769);
    let bad = engine_box_mismatches(&rows);
    assert!(
        bad.is_empty(),
        "{} differ: {:?}",
        bad.len(),
        &bad[..bad.len().min(5)]
    );
}

#[test]
fn the_procedural_box_is_the_engines_word_for_word_on_every_synthetic_system() {
    let rows = rows(SYNTHETIC);
    assert_eq!(rows.len(), 400);
    let bad = engine_box_mismatches(&rows);
    assert!(
        bad.is_empty(),
        "{} differ: {:?}",
        bad.len(),
        &bad[..bad.len().min(5)]
    );
}

fn force_rows(key: &str) -> Vec<Value> {
    let v: Value = serde_json::from_str(FORCE).expect("fixture parses");
    v[key].as_array().cloned().unwrap_or_default()
}

#[test]
fn a_force_curves_range_is_the_engines_sampled_double_integral_word_for_word_on_every_synthetic_curve()
 {
    let rows = force_rows("curves");
    assert_eq!(rows.len(), 160);
    let bad: Vec<String> = rows
        .iter()
        .filter_map(|row| {
            let want = words::<2>(&row["range"]);
            let got = force_curve_range(&row["mm"]).map(|(lo, hi)| [lo.to_bits(), hi.to_bits()]);
            (got != Some(want)).then(|| format!("{}: {:?} against {:?}", row["k"], got, want))
        })
        .collect();
    assert!(
        bad.is_empty(),
        "{} differ: {:?}",
        bad.len(),
        &bad[..bad.len().min(5)]
    );
}

#[test]
fn the_clouds_force_blocks_are_the_engines_on_every_axis_and_after_the_lifetime_twice() {
    let rows = force_rows("real");
    assert_eq!(rows.len(), 2);
    for row in &rows {
        let t = row["T"].as_f64().unwrap_or(f64::NAN) as f32;
        let axes = row["axes"].as_array().cloned().unwrap_or_default();
        assert_eq!(axes.len(), 3);
        let mut block = [0u32; 6];
        for (a, axis) in axes.iter().enumerate() {
            let (lo, hi) = force_curve_range(&axis["mm"]).expect("a sampled force curve");
            assert_eq!(
                [lo.to_bits(), hi.to_bits()],
                words::<2>(&axis["range"]),
                "{} axis {a}",
                row["k"]
            );
            block[a] = ((lo * t) * t).to_bits();
            block[a + 3] = ((hi * t) * t).to_bits();
        }
        assert_eq!(block, words::<6>(&row["block"]), "{}", row["k"]);
    }
}

#[test]
fn a_sample_time_on_a_key_reads_the_segment_that_ends_there() {
    let curve = json!({ "minMaxState": 1, "scalar": 1.0, "minScalar": 0.0, "maxCurve": { "m_Curve": [
        { "time": 0.0, "value": 0.497, "inSlope": 0.0, "outSlope": -2.275 },
        { "time": 0.194, "value": -0.83, "inSlope": -1.328, "outSlope": 2.521 },
        { "time": 0.25, "value": 1.622, "inSlope": 2.22, "outSlope": 2.939 },
        { "time": 1.0, "value": -0.239, "inSlope": 1.775, "outSlope": 0.0 }
    ] } });
    let (lo, hi) = force_curve_range(&curve).expect("a sampled force curve");
    assert_eq!([lo.to_bits(), hi.to_bits()], [3_125_235_165, 1_051_115_286]);
}

#[test]
fn the_procedural_box_with_force_curves_is_the_engines_word_for_word_on_every_synthetic_system() {
    let rows = force_rows("boxes");
    assert_eq!(rows.len(), 80);
    let bad = engine_box_mismatches(&rows);
    assert!(
        bad.is_empty(),
        "{} differ: {:?}",
        bad.len(),
        &bad[..bad.len().min(5)]
    );
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn keyed(times: &[f64]) -> Value {
    let keys: Vec<Value> = times
        .iter()
        .enumerate()
        .map(
            |(i, t)| json!({ "time": t, "value": (i % 2) as f64, "inSlope": 0.0, "outSlope": 0.0 }),
        )
        .collect();
    json!({ "minMaxState": 1, "scalar": 1.0, "minScalar": 0.0, "maxCurve": { "m_Curve": keys } })
}

fn procedural(culling: i64, looping: bool) -> Value {
    json!({
        "cullingMode": culling,
        "looping": looping,
        "moveWithTransform": 0,
        "stopAction": 0,
        "scalingMode": 1,
        "EmissionModule": { "rateOverDistance": constant(0.0) },
        "InitialModule": {
            "size3D": false,
            "startSize": constant(0.5),
            "startSpeed": constant(2.0),
            "startLifetime": constant(1.5),
            "gravityModifier": constant(0.0)
        },
        "ShapeModule": {
            "enabled": true,
            "type": 0,
            "radius": { "value": 1.0 },
            "m_Scale": { "x": 1.0, "y": 1.0, "z": 1.0 }
        }
    })
}

fn billboard() -> Value {
    json!({ "m_RenderMode": 0, "m_RenderAlignment": 0, "m_VelocityScale": 0.0, "m_LengthScale": 2.0, "m_Pivot": { "x": 0.0, "y": 0.0, "z": 0.0 } })
}

fn frame() -> CullFrame {
    let mut to_local = [0.0f32; 12];
    for j in 0..3 {
        to_local[5 * j] = 1.0;
    }
    CullFrame {
        meshes: CullMeshes::default(),
        to_local,
        lin: [100.0, 0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 0.0, 100.0],
        at: [-500.0, 20.0, 0.0],
        scale: [1.0, 1.0, 1.0],
        reach: true,
    }
}

fn with(mut ps: Value, path: &[&str], v: Value) -> Value {
    let mut at = &mut ps;
    for k in &path[..path.len() - 1] {
        at = &mut at[*k];
    }
    at[path[path.len() - 1]] = v;
    ps
}

#[test]
fn a_procedural_system_under_a_pausing_mode_or_a_looping_automatic_carries_its_box_frame_and_clock()
{
    let r = billboard();
    let StoryCulling::Port(block) = procedural_culling(&procedural(1, true), &r, frame) else {
        panic!("expected a port");
    };
    let b = procedural_cull_box(
        &procedural(1, true),
        &r,
        &CullMeshes::default(),
        &frame().to_local,
    )
    .expect("box forms");
    let got: Vec<f32> = block["box"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_f64)
        .map(|v| v as f32)
        .collect();
    assert_eq!(got, b.to_vec());
    assert_eq!(b, [-4.355, -4.355, -4.355, 4.355, 4.355, 4.355]);
    assert_eq!(block["pause"], json!(false));
    assert_eq!(block["frame"], json!(frame().lin));
    assert_eq!(block["at"], json!([-500.0, 20.0, 0.0]));
    assert_eq!(block["align"], json!(true));
    assert_eq!(block["scale"], json!([1.0, 1.0, 1.0]));
    assert_eq!(block["life"], json!(1.5));
    for (mode, looping) in [(2, false), (0, true)] {
        let got = procedural_culling(&procedural(mode, looping), &r, frame);
        assert!(matches!(got, StoryCulling::Port(ref b) if b["pause"] == json!(true)));
    }
    let local = json!({ "m_RenderMode": 0, "m_RenderAlignment": 2 });
    let got = procedural_culling(&procedural(1, true), &local, frame);
    assert!(matches!(got, StoryCulling::Port(ref b) if b["align"] == json!(false)));
}

#[test]
fn a_system_that_never_culls_or_culls_by_its_particles_is_left_alone_without_forming_a_frame() {
    let r = billboard();
    let never = || -> CullFrame { panic!("the frame is formed only for a system that can cull") };
    for ps in [
        procedural(0, false),
        procedural(3, true),
        with(
            procedural(1, true),
            &["NoiseModule"],
            json!({ "enabled": true }),
        ),
        with(procedural(2, true), &["moveWithTransform"], json!(1)),
        with(procedural(1, true), &["cullingMode"], Value::Null),
    ] {
        assert_eq!(procedural_culling(&ps, &r, never), StoryCulling::Never);
    }
}

#[test]
fn settings_the_box_was_not_run_on_hold_the_system() {
    let r = billboard();
    let held = |ps: Value| procedural_culling(&ps, &r, frame);
    let base = procedural(1, true);
    let nine: Vec<f64> = (0..9).map(|i| f64::from(i) / 8.0).collect();
    let eight: Vec<f64> = (0..8).map(|i| f64::from(i) / 7.0).collect();
    let mut weighted = keyed(&[0.0, 0.5, 1.0]);
    weighted["maxCurve"]["m_Curve"][1]["weightedMode"] = json!(3);
    let eight_inside: Vec<f64> = (0..8).map(|i| 0.1 + f64::from(i) * 0.1).collect();
    let cases = [
        with(
            base.clone(),
            &["RotationModule"],
            json!({ "enabled": true, "curve": keyed(&nine) }),
        ),
        with(
            base.clone(),
            &["VelocityModule"],
            json!({ "enabled": true, "x": keyed(&eight_inside), "y": constant(0.0), "z": constant(0.0) }),
        ),
        with(
            base.clone(),
            &["VelocityModule"],
            json!({ "enabled": true, "radial": constant(1.0) }),
        ),
        with(
            base.clone(),
            &["VelocityModule"],
            json!({ "enabled": true, "x": constant(1.0), "inWorldSpace": true }),
        ),
        with(
            base.clone(),
            &["ForceModule"],
            json!({ "enabled": true, "x": keyed(&eight) }),
        ),
        with(
            base.clone(),
            &["ForceModule"],
            json!({ "enabled": true, "y": weighted }),
        ),
        with(
            base.clone(),
            &["ForceModule"],
            json!({ "enabled": true, "x": constant(1.0), "randomizePerFrame": true }),
        ),
        with(
            base.clone(),
            &["ForceModule"],
            json!({ "enabled": true, "x": constant(1.0), "inWorldSpace": true }),
        ),
        with(base.clone(), &["ShapeModule", "type"], json!(13)),
        with(base.clone(), &["ShapeModule", "type"], json!(21)),
        with(base.clone(), &["LightsModule"], json!({ "enabled": true })),
        with(
            base.clone(),
            &["UVModule"],
            json!({ "enabled": true, "mode": 1 }),
        ),
    ];
    for ps in cases {
        assert_eq!(held(ps.clone()), StoryCulling::Held, "{ps}");
    }
    let unreachable = || CullFrame {
        reach: false,
        ..frame()
    };
    assert_eq!(
        procedural_culling(&base, &r, unreachable),
        StoryCulling::Held
    );
    let fits = with(
        base.clone(),
        &["VelocityModule"],
        json!({ "enabled": true, "x": keyed(&[0.0, 0.5, 1.0]), "y": constant(0.0), "z": constant(0.0) }),
    );
    assert!(matches!(held(fits), StoryCulling::Port(_)));
    for keys in [&[0.0, 1.0][..], &[0.2, 0.5, 0.7][..], &eight[..7]] {
        let pushed = with(
            base.clone(),
            &["ForceModule"],
            json!({ "enabled": true, "x": keyed(keys), "y": constant(0.0), "z": constant(0.0) }),
        );
        assert!(matches!(held(pushed), StoryCulling::Port(_)), "{keys:?}");
    }
}

#[test]
fn gravity_reaches_the_box_through_the_world_to_local_columns() {
    let ps = with(
        procedural(1, true),
        &["InitialModule", "gravityModifier"],
        constant(-0.5),
    );
    let r = billboard();
    let plain = frame().to_local;
    let mut halved = plain;
    for j in 0..3 {
        halved[5 * j] = 0.5;
    }
    let up = procedural_cull_box(&ps, &r, &CullMeshes::default(), &plain).expect("box forms");
    let half = procedural_cull_box(&ps, &r, &CullMeshes::default(), &halved).expect("box forms");
    let rise = ((1.5f32 * 9.81) * 1.5) * 0.5 * 0.5;
    let tail = 0.5f32 * f32::from_bits(0x3f35_c28f);
    assert_eq!(up[4], (4.0 + rise) + tail);
    assert_eq!(half[4], (4.0 + rise * 0.5) + tail);
    assert_eq!(up[1], -4.0 - tail);
}

#[test]
fn a_mesh_renderers_dimensions_scale_the_size_tail_and_an_empty_one_bounds_nothing() {
    let ps = procedural(1, true);
    let mesh = json!({ "m_RenderMode": 4, "m_Pivot": { "x": 0.0, "y": 0.0, "z": 0.0 } });
    let meshes = CullMeshes {
        renderer: Some([[-1.0, -0.25, 0.0], [3.0, 0.25, 0.0]]),
        shape: None,
    };
    let b = procedural_cull_box(&ps, &mesh, &meshes, &frame().to_local).expect("box forms");
    let grow = 6.0f32 * 0.5 * f32::from_bits(0x3f35_c28f);
    assert_eq!(b[3], 4.0 + grow);
    let empty = CullMeshes {
        renderer: Some([[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]]),
        shape: None,
    };
    let b = procedural_cull_box(&ps, &mesh, &empty, &frame().to_local).expect("box forms");
    assert!(b.iter().all(|v| v.is_nan()));
}

fn transform(go: i64, rot: [f64; 4], scale: [f64; 3]) -> (i32, Value) {
    (
        4,
        json!({
            "m_GameObject": { "m_PathID": go },
            "m_LocalRotation": { "x": rot[0], "y": rot[1], "z": rot[2], "w": rot[3] },
            "m_LocalScale": { "x": scale[0], "y": scale[1], "z": scale[2] },
            "m_Father": { "m_PathID": 0 }
        }),
    )
}

fn translation(m: &mut [[f32; 4]; 4], at: [f32; 3]) {
    for (i, v) in at.into_iter().enumerate() {
        m[i][3] = v;
    }
}

#[test]
fn the_frame_is_the_spawns_axes_its_inverse_and_origin_and_the_renderers_meshes_folded() {
    let half = std::f64::consts::FRAC_1_SQRT_2;
    let mut objects: HashMap<i64, (i32, Value)> = HashMap::new();
    objects.insert(11, transform(10, [0.0, 0.0, half, half], [2.0, 2.0, 2.0]));
    objects.insert(
        43,
        (
            43,
            json!({ "m_LocalAABB": { "m_Center": { "x": 1.0, "y": 0.0, "z": 0.0 }, "m_Extent": { "x": 0.5, "y": 2.0, "z": 0.25 } } }),
        ),
    );
    let mut m = [[0.0f32; 4]; 4];
    m[0][1] = -2.0;
    m[1][0] = 2.0;
    m[2][2] = 2.0;
    m[3][3] = 1.0;
    translation(&mut m, [1.5, -0.25, 0.75]);
    let renderer = json!({
        "m_RenderMode": 4,
        "m_Mesh": { "m_FileID": 0, "m_PathID": 43 },
        "m_Mesh1": { "m_FileID": 1, "m_PathID": 10210 },
        "m_Mesh2": { "m_FileID": 0, "m_PathID": 0 }
    });
    let ps = procedural(1, true);
    let f = cull_frame(
        &objects,
        10,
        &ps,
        &renderer,
        &Mat4(m),
        [2.0, 2.0, 2.0],
        100.0,
    );
    assert!(f.reach);
    assert_eq!(f.at, [150.0, -25.0, 75.0]);
    assert_eq!(f.scale, [2.0, 2.0, 2.0]);
    let lin = f.lin.map(|v| (v * 1e6).round() / 1e6);
    assert_eq!(lin, [0.0, -200.0, 0.0, 200.0, 0.0, 0.0, 0.0, 0.0, 200.0]);
    let cols = f.to_local.map(|v| (v * 1e6).round() / 1e6);
    assert_eq!(
        cols,
        [0.0, -0.5, 0.0, 0.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.5, 0.0]
    );
    assert_eq!(
        f.meshes.renderer,
        Some([[-0.5, -2.0, -0.25], [1.5, 2.0, 0.25]])
    );
    let hierarchy = with(ps.clone(), &["scalingMode"], json!(0));
    let f = cull_frame(
        &objects,
        10,
        &hierarchy,
        &billboard(),
        &Mat4(m),
        [2.0, 2.0, 2.0],
        100.0,
    );
    assert_eq!(f.lin, [0.0, -2.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, 2.0]);
    assert_eq!(f.meshes.renderer, None);
    assert_eq!(f.scale.map(|v| (v * 1e9).round() / 1e9), [0.02, 0.02, 0.02]);
    let cube_billboard =
        json!({ "m_RenderMode": 0, "m_Mesh": { "m_FileID": 4, "m_PathID": 10202 } });
    let f = cull_frame(
        &objects,
        10,
        &ps,
        &cube_billboard,
        &Mat4(m),
        [1.0; 3],
        100.0,
    );
    assert!(f.reach);
    assert_eq!(f.meshes.renderer, None);
    let missing = json!({ "m_RenderMode": 4, "m_Mesh": { "m_FileID": 0, "m_PathID": 77 } });
    assert!(!cull_frame(&objects, 10, &ps, &missing, &Mat4(m), [1.0; 3], 100.0).reach);
    let builtin = json!({ "m_RenderMode": 4, "m_Mesh": { "m_FileID": 1, "m_PathID": 10202 } });
    assert!(!cull_frame(&objects, 10, &ps, &builtin, &Mat4(m), [1.0; 3], 100.0).reach);
    let none = json!({ "m_RenderMode": 4 });
    let f = cull_frame(&objects, 10, &ps, &none, &Mat4(m), [1.0; 3], 100.0);
    assert_eq!(
        f.meshes.renderer,
        Some([[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]])
    );
    let shaped = with(
        with(ps, &["ShapeModule", "type"], json!(6)),
        &["ShapeModule", "m_Mesh"],
        json!({ "m_FileID": 0, "m_PathID": 43 }),
    );
    let f = cull_frame(
        &objects,
        10,
        &shaped,
        &billboard(),
        &Mat4(m),
        [1.0; 3],
        100.0,
    );
    assert_eq!(f.meshes.shape, Some([[1.0, 0.0, 0.0], [0.5, 2.0, 0.25]]));
}

#[test]
fn a_procedural_block_keeps_its_own_frame_when_the_system_has_no_spawn_frame() {
    let block = json!({ "pause": false, "life": 1.0, "box": [0.0, 0.0, 0.0, 0.0, 0.0, 0.0], "frame": [100.0, 0.0, 0.0, 0.0, 100.0, 0.0, 0.0, 0.0, 100.0], "at": [0.0, 0.0, 0.0], "align": true });
    let mut meta =
        json!({ "systems": [{ "name": "flat", "culling": block, "storyNeeds": [CULLING_NEED] }] });
    settle_culling(&mut meta);
    assert_eq!(meta["systems"][0]["culling"], block);
    assert_eq!(meta["systems"][0]["storyNeeds"], json!([CULLING_NEED]));
}

#[test]
fn a_stretched_system_culled_by_its_particles_carries_its_scales_unless_a_noise_module_moves_it() {
    let ps = json!({
        "cullingMode": 1,
        "looping": true,
        "moveWithTransform": 0,
        "stopAction": 0,
        "ClampVelocityModule": { "enabled": true },
        "InitialModule": { "size3D": false, "startSize": constant(0.3), "startLifetime": constant(2.0), "gravityModifier": constant(0.0) }
    });
    let r = json!({ "m_RenderMode": 1, "m_RenderAlignment": 0, "m_VelocityScale": 0.25, "m_LengthScale": -30.0, "m_Pivot": { "x": 0.0, "y": 0.0, "z": 0.0 } });
    let StoryCulling::Port(block) = story_culling(&ps, Some(&r)) else {
        panic!("expected a port");
    };
    assert_eq!(block["stretch"], json!([0.25, -30.0]));
    assert_eq!(block["align"], json!(true));
    let noisy = with(ps, &["NoiseModule"], json!({ "enabled": true }));
    assert_eq!(story_culling(&noisy, Some(&r)), StoryCulling::Held);
}

#[test]
fn a_random_direction_carries_the_travel_at_its_speed_s_magnitude_both_ways() {
    let mut ps = procedural(1, true);
    ps["InitialModule"]["startSpeed"] =
        json!({ "minMaxState": 3, "scalar": -2.0, "minScalar": -3.0 });
    ps["ShapeModule"]["radius"]["value"] = json!(10.0);
    let r = billboard();
    let to_local = frame().to_local;
    ps["ShapeModule"]["randomDirectionAmount"] = json!(0.5);
    let random =
        procedural_cull_box(&ps, &r, &CullMeshes::default(), &to_local).expect("box forms");
    assert_eq!(
        random.map(f32::to_bits),
        [
            3_243_617_812,
            3_243_617_812,
            3_243_617_812,
            1_096_134_164,
            1_096_134_164,
            1_096_134_164
        ]
    );
    ps["ShapeModule"]["randomDirectionAmount"] = json!(0.0);
    let along = procedural_cull_box(&ps, &r, &CullMeshes::default(), &to_local).expect("box forms");
    assert_eq!(along[3], 10.0 + 0.5 * f32::from_bits(0x3f35_c28f));
}

#[test]
fn a_velocity_curve_with_three_turning_points_reaches_the_top_of_its_integral() {
    let mut ps = procedural(1, true);
    ps["InitialModule"]["startSize"] = constant(0.0);
    ps["InitialModule"]["startSpeed"] = constant(0.0);
    ps["InitialModule"]["startLifetime"] = constant(1.0);
    ps["ShapeModule"]["enabled"] = json!(false);
    let keys = json!([
        { "time": 0.0, "value": 0.0, "inSlope": 1.0, "outSlope": 1.0 },
        { "time": 1.0, "value": 0.0, "inSlope": 1.0, "outSlope": 1.0 }
    ]);
    ps["VelocityModule"] = json!({
        "enabled": true,
        "x": { "minMaxState": 1, "scalar": 32.0, "minScalar": 0.0, "maxCurve": { "m_Curve": keys } },
        "y": constant(0.0),
        "z": constant(0.0)
    });
    let b = procedural_cull_box(&ps, &billboard(), &CullMeshes::default(), &frame().to_local)
        .expect("box forms");
    assert_eq!(b.map(f32::to_bits), [0, 0, 0, 1_065_353_216, 0, 0]);
}

fn bundle_meshes(objects: &mut HashMap<i64, (i32, Value)>, refs: &[&Value]) {
    for r in refs {
        let external = r.get("m_FileID").and_then(Value::as_i64).unwrap_or(0) != 0;
        let pid = r.get("m_PathID").and_then(Value::as_i64).unwrap_or(0);
        if !external && pid != 0 {
            objects.insert(
                pid,
                (
                    43,
                    json!({ "m_LocalAABB": { "m_Center": { "x": 0.0, "y": 0.0, "z": 0.0 }, "m_Extent": { "x": 0.5, "y": 0.5, "z": 0.5 } } }),
                ),
            );
        }
    }
}

#[test]
fn every_real_stage_system_the_early_gates_pass_is_ported_unless_its_mode_never_culls_or_a_setting_lies_outside_the_rule()
 {
    let identity = Mat4([
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.0, 0.0, 1.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ]);
    let mut seen = 0;
    let mut forced = 0;
    let mut bad = Vec::new();
    for text in GATES {
        for row in rows(text) {
            let (ps, r) = (&row["ps"], &row["r"]);
            let mut objects = HashMap::new();
            let refs: Vec<&Value> = ["m_Mesh", "m_Mesh1", "m_Mesh2", "m_Mesh3"]
                .iter()
                .map(|k| &r[*k])
                .chain(std::iter::once(&ps["ShapeModule"]["m_Mesh"]))
                .collect();
            bundle_meshes(&mut objects, &refs);
            let got = match story_culling(ps, Some(r)) {
                StoryCulling::Never => procedural_culling(ps, r, || {
                    cull_frame(&objects, 0, ps, r, &identity, [1.0; 3], 100.0)
                }),
                other => other,
            };
            let outcome = match got {
                StoryCulling::Never => "never",
                StoryCulling::Held => "held",
                StoryCulling::Port(ref b) if b["box"].as_array().is_some_and(|v| v.len() == 6) => {
                    "port"
                }
                StoryCulling::Port(_) => "port without a box",
            };
            let curved = FORCE_CURVED.contains(&row["k"].as_str().unwrap_or_default());
            let want = if curved {
                assert_eq!(row["want"], json!("held"), "{}", row["k"]);
                forced += 1;
                "port"
            } else {
                row["want"].as_str().unwrap_or_default()
            };
            if want != outcome {
                bad.push(format!("{}: {outcome} against {want}", row["k"]));
            }
            seen += 1;
        }
    }
    assert_eq!(seen, 1176);
    assert_eq!(forced, 2);
    assert!(
        bad.is_empty(),
        "{} differ: {:?}",
        bad.len(),
        &bad[..bad.len().min(8)]
    );
}

#[test]
fn a_force_curve_sampled_to_not_a_number_takes_the_nan_as_its_low_end_and_leaves_the_high_end_at_zero()
 {
    let nan = json!({ "minMaxState": 1, "scalar": 1.0, "minScalar": 0.0, "maxCurve": { "m_Curve": [
        { "time": 0.0, "value": "nan", "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 }
    ] } });
    let (lo, hi) = force_curve_range(&nan).expect("a sampled force curve");
    assert!(lo.is_nan(), "{lo}");
    assert_eq!(hi, 0.0);
}
