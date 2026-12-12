use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    InactiveRoots, Options, SpawnRect, Summary, UI_SPRITE_PROGRAM, UvScroll, adapt_systems,
    add_cue_frames, aim_cone, array_flat, array_stillborn, camera_ortho_size, collect,
    cone_mean_share, count_needs, effect_item_of_root, effect_rel_dir, emit_repeat, emitter_reads,
    eval_curve, find_effect_item, fit_systems, fold_local_quad, follow_animated_nodes, fx_kind_dir,
    go_active, hold_and_count, lossy_turn, mark_moving_distance, minmax_ends, normalize_transforms,
    post_blur, prefab_roots, project_box, ram_room, rebase_systems, settle_uv_scroll,
    stamp_system_gos, story_renderer, story_sheet, story_spawn, sub_catch_up, take_system_gos,
    trail_size_px, turn_cells, turn_stretch_textures, ui_distance, ui_head_holds, unhonoured,
    unity_euler, uv_scroll, uv_scroll_held, uv_scroll_moves,
};
use unpacker::export::mesh::Mat4;
use unpacker::export::particles::{
    RamData, STORY_TEXTURE_POINTERS, unroll_bursts, unroll_bursts_by_source,
};

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn game_object(objects: &mut Objects, go: i64, name: &str, active: bool) {
    objects.insert(go, (1, json!({ "m_Name": name, "m_IsActive": active })));
}

fn transform(objects: &mut Objects, tf: i64, go: i64, father: i64) {
    objects.insert(
        tf,
        (
            4,
            json!({
                "m_GameObject": pptr(go),
                "m_Father": pptr(father),
                "m_LocalPosition": { "x": 0.0, "y": 0.0, "z": 0.0 },
                "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
                "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 },
            }),
        ),
    );
}

fn particle_system(objects: &mut Objects, pid: i64, go: i64) {
    objects.insert(
        pid,
        (
            198,
            json!({
                "m_GameObject": pptr(go),
                "lengthInSec": 1.0,
                "looping": true,
                "InitialModule": {
                    "enabled": true,
                    "maxNumParticles": 50,
                    "startLifetime": { "minMaxState": 0, "scalar": 1.0 },
                    "startSpeed": { "minMaxState": 0, "scalar": 1.0 },
                    "startSize": { "minMaxState": 0, "scalar": 0.1 },
                },
                "EmissionModule": {
                    "enabled": true,
                    "rateOverTime": { "minMaxState": 0, "scalar": 10.0 },
                    "m_Bursts": [],
                },
            }),
        ),
    );
}

/// Root GO 1 (tf 11) holding child GO 2 (tf 12) with a `ParticleSystem` (pid 20).
fn one_effect(root_active: bool) -> Objects {
    let mut o = Objects::new();
    game_object(&mut o, 1, "AVG_test_01", root_active);
    transform(&mut o, 11, 1, 0);
    game_object(&mut o, 2, "rain", true);
    transform(&mut o, 12, 2, 11);
    particle_system(&mut o, 20, 2);
    o
}

#[test]
fn prefab_roots_are_fatherless_game_objects_in_path_id_order() {
    let mut o = one_effect(true);
    game_object(&mut o, 5, "second_root", true);
    transform(&mut o, 15, 5, 0);
    game_object(&mut o, 6, "dangling_father", true);
    transform(&mut o, 16, 6, 999);
    game_object(&mut o, 7, "grandchild", true);
    transform(&mut o, 17, 7, 12);
    assert_eq!(prefab_roots(&o), vec![1, 5, 6]);
}

#[test]
fn prefab_roots_ignore_a_transform_whose_game_object_is_missing() {
    let mut o = Objects::new();
    transform(&mut o, 11, 1, 0);
    assert!(prefab_roots(&o).is_empty());
}

#[test]
fn rect_transform_roots_are_found_after_normalizing() {
    let mut o = Objects::new();
    game_object(&mut o, 1, "ui_root", true);
    transform(&mut o, 11, 1, 0);
    o.get_mut(&11).unwrap().0 = 224;
    assert!(prefab_roots(&o).is_empty());
    normalize_transforms(&mut o);
    assert_eq!(prefab_roots(&o), vec![1]);
}

#[test]
fn go_active_reads_bool_and_int_and_defaults_true() {
    let mut o = Objects::new();
    game_object(&mut o, 1, "off", false);
    o.insert(2, (1, json!({ "m_IsActive": 0 })));
    o.insert(3, (1, json!({ "m_IsActive": 1 })));
    o.insert(4, (1, json!({})));
    assert!(!go_active(&o, 1));
    assert!(!go_active(&o, 2));
    assert!(go_active(&o, 3));
    assert!(go_active(&o, 4));
    assert!(go_active(&o, 404));
}

#[test]
fn inactive_root_exports_by_default() {
    let o = one_effect(false);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(c.particles.len(), 1);
    assert_eq!(c.particles[0].json["root"], "AVG_test_01");
    assert_eq!(c.particles[0].json["name"], "rain");
    assert_eq!(c.roots.len(), 1);
    assert!(!c.roots[0].active);
    assert!(!c.roots[0].skipped_root);
    assert_eq!((c.roots[0].systems, c.roots[0].exported), (1, 1));
}

#[test]
fn skip_mode_drops_only_inactive_roots() {
    let skip = Options {
        inactive_roots: InactiveRoots::Skip,
    };
    let c = collect(&one_effect(false), &HashMap::new(), skip);
    assert!(c.particles.is_empty());
    assert!(c.roots[0].skipped_root);
    assert_eq!((c.roots[0].systems, c.roots[0].exported), (1, 0));

    let c = collect(&one_effect(true), &HashMap::new(), skip);
    assert_eq!(c.particles.len(), 1);
    assert!(!c.roots[0].skipped_root);
}

#[test]
fn each_system_lands_under_exactly_one_root() {
    let mut o = one_effect(true);
    game_object(&mut o, 5, "AVG_test_02", true);
    transform(&mut o, 15, 5, 0);
    game_object(&mut o, 6, "snow", true);
    transform(&mut o, 16, 6, 15);
    particle_system(&mut o, 30, 6);
    let c = collect(&o, &HashMap::new(), Options::default());
    let mut got: Vec<(String, String)> = c
        .particles
        .iter()
        .map(|p| {
            (
                p.json["root"].as_str().unwrap().to_string(),
                p.json["name"].as_str().unwrap().to_string(),
            )
        })
        .collect();
    got.sort();
    assert_eq!(
        got,
        vec![
            ("AVG_test_01".to_string(), "rain".to_string()),
            ("AVG_test_02".to_string(), "snow".to_string()),
        ]
    );
    assert!(c.skips.is_empty(), "unexpected skips: {}", c.skips);
}

#[test]
fn effect_rel_dir_matches_background_and_image_only() {
    let rel = |p: &str| effect_rel_dir(Path::new(p));
    assert_eq!(
        rel("/x/ArkAssets/en/avg/effects/background/avg_rain_01.ab"),
        Some(PathBuf::from("spine/avg/effects/background/avg_rain_01"))
    );
    assert_eq!(
        rel("avg/effects/image/avg_doctor_wakeup"),
        Some(PathBuf::from("spine/avg/effects/image/avg_doctor_wakeup"))
    );
    assert_eq!(
        rel("AVG/Effects/Background/avg_snow_01.ab"),
        Some(PathBuf::from("spine/avg/effects/background/avg_snow_01"))
    );
    assert_eq!(
        rel("avg/effects/background/avg_066_fool's_transition"),
        Some(PathBuf::from(
            "spine/avg/effects/background/avg_066_fool's_transition"
        ))
    );
    assert_eq!(
        rel("avg/effects/background/avg_x.v2"),
        Some(PathBuf::from("spine/avg/effects/background/avg_x.v2"))
    );
    assert_eq!(rel("avg/effects/other/avg_snow_01.ab"), None);
    assert_eq!(rel("avg/characters/avg_snow_01.ab"), None);
    assert_eq!(rel("arts/dynchars/char_1013_chen2_2"), None);
    assert_eq!(rel("avg_rain_01.ab"), None);
}

#[test]
fn effect_item_and_camera_are_read_from_their_fields() {
    let mut o = one_effect(true);
    assert_eq!(find_effect_item(&o), None);
    assert_eq!(camera_ortho_size(&o), None);
    o.insert(
        40,
        (
            114,
            json!({ "m_GameObject": pptr(1), "_effectDuration": 5.0, "_fadeType": 2 }),
        ),
    );
    o.insert(
        41,
        (
            20,
            json!({ "m_GameObject": pptr(1), "orthographic": true, "orthographic size": 3.6 }),
        ),
    );
    let item = find_effect_item(&o).unwrap();
    assert_eq!((item.duration, item.fade_type), (Some(5.0), Some(2)));
    assert_eq!(camera_ortho_size(&o), Some(3.6));
    o.get_mut(&41).unwrap().1["orthographic"] = json!(false);
    assert_eq!(camera_ortho_size(&o), None);
}

#[test]
fn system_positions_are_world_values_as_px() {
    let mut meta = json!({
        "systems": [
            { "name": "fire", "pos": [-44120.0, -34620.0], "startSpeed": { "mode": "const", "v": 50.0 } },
            { "name": "rain_far", "pos": [-59.0, 46200.0] },
            { "name": "no_pos" }
        ]
    });
    adapt_systems(&mut meta);
    let pos = |i: usize| -> Vec<f64> {
        meta["systems"][i]["pos"]
            .as_array()
            .unwrap()
            .iter()
            .map(|v| (v.as_f64().unwrap() * 100.0).round() / 100.0)
            .collect()
    };
    assert_eq!(pos(0), [-441.2, -346.2]);
    assert_eq!(pos(1), [-0.59, 462.0]);
    assert_eq!(meta["systems"][0]["startSpeed"]["v"], json!(50.0));
    assert!(meta["systems"][2].get("pos").is_none());
}

#[test]
fn an_aimed_box_loses_its_stale_cone_spread_and_a_cone_keeps_it() {
    let mut meta = json!({
        "systems": [
            { "name": "rain", "emitDir": [0.0, -1.0], "shape": { "type": "box", "angleDeg": 25.0 } },
            { "name": "box_up", "shape": { "type": "box", "angleDeg": 25.0 } },
            { "name": "spray", "emitDir": [1.0, 0.0], "shape": { "type": "cone", "angleDeg": 25.0 } }
        ]
    });
    adapt_systems(&mut meta);
    let angle = |i: usize| meta["systems"][i]["shape"]["angleDeg"].as_f64();
    assert_eq!(angle(0), Some(0.0));
    assert_eq!(angle(1), Some(25.0));
    assert_eq!(angle(2), Some(25.0));
}

#[test]
fn a_colour_above_one_needs_the_hdr_tint_path() {
    let grey = json!({ "mode": "color", "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 });
    let mut meta = json!({
        "systems": [
            { "name": "neutral", "tint": null, "startColor": grey },
            { "name": "bright", "tint": [2.0, 1.2, 0.6, 1.0], "startColor": grey },
            { "name": "neutral_alpha", "tint": [1.2, 1.0, 1.0, 1.003_921_6] },
            { "name": "alpha_only", "tint": [1.0, 1.0, 1.0, 1.003_921_6] },
            { "name": "alpha_over", "tint": [1.0, 1.0, 1.0, 1.01] },
            { "name": "ab_doubled", "tint": null, "abTint": [0.6, 0.5, 0.5, 0.5] },
            { "name": "ab_neutral", "tint": null, "abTint": [0.5, 0.5, 0.5, 0.5] },
            { "name": "curve", "colorCurve": [[0.0, 1.0, 1.0, 1.0, 1.0], [1.0, 1.5, 1.0, 1.0, 1.0]] },
            { "name": "curve_flat", "colorCurve": [[0.0, 1.0, 1.0, 1.0, 1.0]] },
            { "name": "start_two", "startColor": { "mode": "twoColors", "min": { "r": 0.0, "g": 0.0, "b": 0.0, "a": 0.0 }, "max": { "r": 1.0, "g": 1.4, "b": 1.0, "a": 1.0 } } },
            { "name": "start_grad", "startColor": { "mode": "gradient", "stops": [{ "t": 0.0, "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 }] } },
            { "name": "start_two_min", "startColor": { "mode": "twoColors", "min": { "r": 1.4, "g": 0.0, "b": 0.0, "a": 0.0 }, "max": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 } } },
            { "name": "start_grad_first", "startColor": { "mode": "gradient", "stops": [{ "t": 0.0, "r": 1.0, "g": 1.0, "b": 1.5, "a": 1.0 }, { "t": 1.0, "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 }] } },
            { "name": "start_grad_mid", "startColor": { "mode": "gradient", "stops": [{ "t": 0.0, "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 }, { "t": 0.5, "r": 1.0, "g": 1.0, "b": 1.0, "a": 2.0 }, { "t": 1.0, "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 }] } }
        ]
    });
    adapt_systems(&mut meta);
    let hdr: Vec<&str> = meta["systems"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|s| {
            s["storyNeeds"]
                .as_array()
                .is_some_and(|n| n.iter().any(|v| v == "hdrTint"))
        })
        .filter_map(|s| s["name"].as_str())
        .collect();
    assert_eq!(
        hdr,
        [
            "bright",
            "neutral_alpha",
            "alpha_over",
            "ab_doubled",
            "curve",
            "start_two",
            "start_two_min",
            "start_grad_first",
            "start_grad_mid"
        ]
    );
}

const PX: f64 = 100.0;
const IDENTITY: [[f64; 3]; 2] = [[PX, 0.0, 0.0], [0.0, PX, 0.0]];

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() < 1e-6 * a.abs().max(b.abs()).max(1.0)
}

fn assert_rect(r: SpawnRect, size: [f64; 2], angle: f64, center: [f64; 2]) {
    assert!(
        close(r.size[0], size[0]) && close(r.size[1], size[1]),
        "size {:?} != {size:?}",
        r.size
    );
    assert!(
        close(r.angle_deg, angle),
        "angle {} != {angle}",
        r.angle_deg
    );
    assert!(
        close(r.center[0], center[0]) && close(r.center[1], center[1]),
        "center {:?} != {center:?}",
        r.center
    );
}

fn rotate(m: [[f64; 3]; 3], v: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2])
}

#[test]
fn unity_euler_turns_z_then_x_then_y() {
    let x = rotate(unity_euler([0.0, 0.0, 90.0]), [1.0, 0.0, 0.0]);
    assert!(close(x[1], 1.0), "{x:?}");
    let x = rotate(unity_euler([90.0, 0.0, 90.0]), [1.0, 0.0, 0.0]);
    assert!(close(x[2], 1.0), "Z then X sends +X to +Z, got {x:?}");
    let z = rotate(unity_euler([90.0, 90.0, 0.0]), [0.0, 0.0, 1.0]);
    assert!(close(z[1], -1.0), "X then Y sends +Z to -Y, got {z:?}");
}

#[test]
fn an_unturned_box_spans_its_x_and_y_scale() {
    let r = project_box(IDENTITY, [0.0; 3], [0.0; 3], [2.0, 1.0, 3.0]);
    assert_rect(r, [200.0, 100.0], 0.0, [0.0, 0.0]);
}

#[test]
fn a_box_turned_about_x_spans_its_z_scale_on_screen() {
    let by_shape = project_box(IDENTITY, [0.0; 3], [90.0, 0.0, 0.0], [15.5, 1.0, 2.0]);
    assert_rect(by_shape, [1550.0, 200.0], 0.0, [0.0, 0.0]);
    let node_x90 = [[PX, 0.0, 0.0], [0.0, 0.0, -PX]];
    let by_node = project_box(node_x90, [0.0; 3], [0.0; 3], [15.5, 1.0, 2.0]);
    assert_rect(by_node, [1550.0, 200.0], 0.0, [0.0, 0.0]);
}

#[test]
fn a_flat_axis_leaves_the_turned_depth_axis_as_the_footprint() {
    let node_y90 = [[0.0, 0.0, PX], [0.0, PX, 0.0]];
    let r = project_box(node_y90, [0.0; 3], [0.0; 3], [0.0, 5.75, 8.0]);
    assert_rect(r, [800.0, 575.0], 0.0, [0.0, 0.0]);
}

#[test]
fn a_box_turned_about_z_keeps_its_size_and_reports_the_angle() {
    let r = project_box(IDENTITY, [0.0; 3], [0.0, 0.0, 30.0], [4.0, 1.0, 1.0]);
    assert_rect(r, [400.0, 100.0], 30.0, [0.0, 0.0]);
    let r = project_box(IDENTITY, [0.0; 3], [0.0, 0.0, 150.0], [4.0, 1.0, 1.0]);
    assert_rect(r, [400.0, 100.0], -30.0, [0.0, 0.0]);
}

#[test]
fn the_shape_position_moves_through_the_emitter_basis() {
    let node_x90 = [[PX, 0.0, 0.0], [0.0, 0.0, -PX]];
    let r = project_box(node_x90, [1.0, 2.0, 3.0], [0.0; 3], [1.0, 1.0, 1.0]);
    assert_rect(r, [100.0, 100.0], 0.0, [100.0, -300.0]);
}

#[test]
fn a_skewed_projection_gets_the_tightest_rectangle_on_a_box_axis() {
    let skew = [[PX, PX, 0.0], [0.0, PX, 0.0]];
    let r = project_box(skew, [0.0; 3], [0.0; 3], [1.0, 1.0, 0.0]);
    let h = 50.0 * std::f64::consts::SQRT_2;
    assert_rect(r, [3.0 * h, h], 45.0, [0.0, 0.0]);
}

#[test]
fn a_degenerate_box_is_empty() {
    let r = project_box(IDENTITY, [0.0; 3], [0.0; 3], [0.0, 0.0, 0.0]);
    assert_rect(r, [0.0, 0.0], 0.0, [0.0, 0.0]);
}

fn turn_child(o: &mut Objects, quat: [f64; 4], pos: [f64; 3], scale: f64) {
    let tf = &mut o.get_mut(&12).unwrap().1;
    tf["m_LocalRotation"] = json!({ "x": quat[0], "y": quat[1], "z": quat[2], "w": quat[3] });
    tf["m_LocalPosition"] = json!({ "x": pos[0], "y": pos[1], "z": pos[2] });
    tf["m_LocalScale"] = json!({ "x": scale, "y": scale, "z": scale });
}

fn box_shape(o: &mut Objects, scaling_mode: i64, scale: [f64; 3]) {
    let ps = &mut o.get_mut(&20).unwrap().1;
    ps["scalingMode"] = json!(scaling_mode);
    ps["ShapeModule"] = json!({
        "enabled": true,
        "type": 5,
        "m_Position": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Rotation": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Scale": { "x": scale[0], "y": scale[1], "z": scale[2] },
    });
}

fn num(v: &Value) -> f64 {
    v.as_f64().unwrap_or_else(|| v["v"].as_f64().unwrap())
}

#[test]
fn a_local_box_turned_onto_the_screen_spawns_and_falls_like_unity() {
    let mut o = one_effect(true);
    let h = std::f64::consts::FRAC_1_SQRT_2;
    turn_child(&mut o, [h, 0.0, 0.0, h], [0.0, 462.0, 0.0], 1.0);
    box_shape(&mut o, 1, [15.5, 1.0, 2.0]);
    o.get_mut(&20).unwrap().1["InitialModule"]["startSpeed"]["scalar"] = json!(15.0);
    let c = collect(&o, &HashMap::new(), Options::default());
    let s = &c.particles[0].json;
    let b = &s["shape"]["box"];
    assert!(close(num(&b[0]), 1550.0) && close(num(&b[1]), 200.0), "{b}");
    assert!(close(num(&s["emitDir"][1]), -1.0), "{}", s["emitDir"]);
    assert!(close(num(&s["startSpeed"]), 1500.0), "{}", s["startSpeed"]);
}

#[test]
fn a_hierarchy_system_sizes_by_its_prefab_scale_not_x100() {
    let mut o = one_effect(true);
    turn_child(&mut o, [0.0, 0.0, 0.0, 1.0], [0.0; 3], 85.0);
    o.get_mut(&20).unwrap().1["scalingMode"] = json!(0);
    o.get_mut(&20).unwrap().1["InitialModule"]["startSize"]["scalar"] = json!(3.0);
    let c = collect(&o, &HashMap::new(), Options::default());
    let size = num(&c.particles[0].json["startSize"]);
    assert!(close(size, 255.0), "startSize {size}");
}

#[test]
fn an_unturned_local_system_keeps_its_export() {
    let mut o = one_effect(true);
    box_shape(&mut o, 1, [4.0, 2.0, 9.0]);
    let c = collect(&o, &HashMap::new(), Options::default());
    let s = &c.particles[0].json;
    let b = &s["shape"]["box"];
    assert!(close(num(&b[0]), 400.0) && close(num(&b[1]), 200.0), "{b}");
    assert!(close(num(&s["startSize"]), 10.0), "{}", s["startSize"]);
}

#[test]
fn an_alpha_blend_tint_is_doubled_and_an_additive_one_kept() {
    let mut meta = json!({
        "systems": [
            { "name": "rain", "tint": null, "abTint": [1.0, 0.5, 0.25, 0.6] },
            { "name": "glow", "tint": [2.0, 2.0, 2.0, 1.0], "abTint": [0.1, 0.1, 0.1, 0.1] },
            { "name": "plain", "tint": null, "abTint": null }
        ]
    });
    adapt_systems(&mut meta);
    // The shader clamps `2 x tint x vertex x tex` alpha, not the tint: a 0.6 tint alpha is 1.2.
    assert_eq!(meta["systems"][0]["tint"], json!([2.0, 1.0, 0.5, 1.2]));
    assert_eq!(meta["systems"][1]["tint"], json!([2.0, 2.0, 2.0, 1.0]));
    assert!(meta["systems"][2]["tint"].is_null());
}

fn uv(fot: Value, start: Value, tiles: (i64, i64)) -> Value {
    json!({
        "enabled": true, "mode": 0, "animationType": 0, "cycles": 1.0,
        "tilesX": tiles.0, "tilesY": tiles.1, "frameOverTime": fot, "startFrame": start,
    })
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn sheet_of(module: Value) -> Value {
    let mut sys = json!({ "sheet": { "tilesX": 2, "tilesY": 2, "cycles": 1.0,
        "frameOverTime": [{ "t": 0.0, "v": 0.9999 }, { "t": 1.0, "v": 0.9999 }] } });
    story_sheet(&mut sys, &json!({ "UVModule": module }));
    sys
}

fn needs_of(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

#[test]
fn a_random_constant_frame_carries_both_ends_for_each_particle_to_draw_between() {
    let s = sheet_of(uv(two_constants(0.0, 0.9999), constant(0.0), (2, 2)));
    assert!(close(num(&s["sheet"]["frameOverTime"][0]["v"]), 0.9999));
    assert!(close(num(&s["sheet"]["frameMin"][0]["v"]), 0.0));
    assert!(close(num(&s["sheet"]["frameMin"][1]["t"]), 1.0));
    assert!(s["sheet"].get("startFrame").is_none() && s["sheet"].get("row").is_none());
    assert_eq!(needs_of(&s), vec!["sheetRandom"]);
}

#[test]
fn a_single_row_sheet_names_its_row_law() {
    let row = |row_mode: i64, row_index: i64| {
        let mut u = uv(constant(0.9999), constant(0.0), (2, 2));
        u["animationType"] = json!(1);
        u["rowMode"] = json!(row_mode);
        u["rowIndex"] = json!(row_index);
        sheet_of(u)
    };
    assert_eq!(row(1, 0)["sheet"]["row"], json!("random"));
    assert_eq!(row(0, 1)["sheet"]["row"], json!(1));
    assert_eq!(needs_of(&row(0, 1)), vec!["sheetRandom"]);
    assert_eq!(needs_of(&row(2, 0)), vec!["sheetMode"]);
}

#[test]
fn a_start_frame_is_carried_and_a_random_one_is_a_range() {
    let s = sheet_of(uv(constant(0.0), two_constants(0.0, 0.9999), (2, 1)));
    assert_eq!(s["sheet"]["startFrame"]["mode"], json!("range"));
    assert!(close(num(&s["sheet"]["startFrame"]["max"]), 0.9999));
    assert!(s["sheet"].get("frameMin").is_none());
    assert_eq!(needs_of(&s), vec!["sheetRandom"]);
    let held = sheet_of(uv(constant(0.0), constant(0.5), (2, 1)));
    assert_eq!(
        held["sheet"]["startFrame"],
        json!({ "mode": "const", "v": 0.5 })
    );
}

#[test]
fn one_law_for_every_particle_adds_nothing_and_another_time_mode_is_held() {
    let plain = sheet_of(uv(constant(0.9999), constant(0.0), (2, 2)));
    assert!(plain.get("storyNeeds").is_none());
    assert_eq!(
        plain["sheet"].as_object().map(serde_json::Map::len),
        Some(4)
    );
    let mut timed = uv(constant(0.5), constant(0.0), (2, 2));
    timed["timeMode"] = json!(2);
    assert_eq!(needs_of(&sheet_of(timed)), vec!["sheetMode"]);
    let mut off = uv(two_constants(0.0, 0.9999), constant(0.0), (2, 2));
    off["enabled"] = json!(false);
    assert!(sheet_of(off).get("storyNeeds").is_none());
}

#[test]
fn two_curves_keep_both_curves_finely_cut() {
    let s = sheet_of(uv(
        two_curves(1.0, &[(0.0, 0.0), (1.0, 0.5)], &[(0.0, 0.5), (1.0, 1.0)]),
        constant(0.0),
        (2, 2),
    ));
    let last = |k: &str| {
        num(s["sheet"][k]
            .as_array()
            .unwrap()
            .last()
            .unwrap()
            .get("v")
            .unwrap())
    };
    assert!(close(last("frameMin"), 0.5) && close(last("frameOverTime"), 1.0));
    assert_eq!(needs_of(&s), vec!["sheetRandom"]);
}

#[test]
fn stamped_game_objects_come_back_one_per_system() {
    let mut meta = json!({ "systems": [{ "name": "spark" }, { "name": "plain" }] });
    assert!(!stamp_system_gos(&mut meta, &[7]));
    assert!(stamp_system_gos(&mut meta, &[7, 9]));
    assert_eq!(take_system_gos(&mut meta), vec![7, 9]);
    assert!(
        meta["systems"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s.get("_go").is_none())
    );
}

#[test]
fn same_named_systems_at_one_spot_each_fit_their_own_particle_system() {
    let mut o = one_effect(true);
    turn_child(&mut o, [0.0, 0.0, 0.0, 1.0], [0.0; 3], 85.0);
    game_object(&mut o, 3, "rain", true);
    transform(&mut o, 13, 3, 11);
    o.get_mut(&13).unwrap().1["m_LocalScale"] = json!({ "x": 85.0, "y": 85.0, "z": 85.0 });
    particle_system(&mut o, 30, 3);
    for (pid, mode, size) in [(20, 0, 3.0), (30, 1, 2.0)] {
        let ps = &mut o.get_mut(&pid).unwrap().1;
        ps["scalingMode"] = json!(mode);
        ps["InitialModule"]["startSize"]["scalar"] = json!(size);
    }
    for _ in 0..8 {
        let c = collect(&o, &HashMap::new(), Options::default());
        let mut sizes: Vec<f64> = c
            .particles
            .iter()
            .map(|p| num(&p.json["startSize"]))
            .collect();
        sizes.sort_by(f64::total_cmp);
        assert!(
            sizes.len() == 2 && close(sizes[0], 255.0) && close(sizes[1], 17000.0),
            "{sizes:?}"
        );
    }
}

#[test]
fn a_system_without_its_particle_system_is_counted_unmatched_and_left_unfitted() {
    let mut o = one_effect(true);
    turn_child(&mut o, [0.0, 0.0, 0.0, 1.0], [0.0; 3], 85.0);
    o.get_mut(&20).unwrap().1["scalingMode"] = json!(0);
    o.get_mut(&20).unwrap().1["InitialModule"]["startSize"]["scalar"] = json!(3.0);
    let mut c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.unmatched.is_empty(), "{:?}", c.unmatched);
    assert!(close(num(&c.particles[0].json["startSize"]), 255.0));

    c.particles[0].go_pid = 404;
    c.particles[0].json["startSize"] = json!(25500.0);
    assert_eq!(fit_systems(&o, &mut c.particles), vec!["rain".to_string()]);
    assert!(close(num(&c.particles[0].json["startSize"]), 25500.0));
}

#[test]
fn a_stretched_3d_size_keeps_the_documented_length_scale() {
    // Unity: length = lengthScale x width + velocityScale x speed; the Y size does not enter it.
    let mut meta = json!({
        "systems": [{
            "name": "spark", "renderMode": "stretch",
            "stretch": { "lengthScale": 1.5, "velocityScale": 0.0, "cameraVelocityScale": 0.0 },
            "startSize": { "mode": "range", "min": 15.0, "max": 10.0 },
            "startSizeY": { "mode": "range", "min": 10.0, "max": 25.0 }
        }]
    });
    adapt_systems(&mut meta);
    assert!(close(
        num(&meta["systems"][0]["stretch"]["lengthScale"]),
        1.5
    ));
}

fn curve(keys: &[(f64, f64)]) -> Value {
    let ks: Vec<Value> = keys
        .iter()
        .map(|&(t, v)| json!({ "time": t, "value": v, "inSlope": 0.0, "outSlope": 0.0 }))
        .collect();
    json!({ "m_Curve": ks })
}

fn two_curves(scalar: f64, min: &[(f64, f64)], max: &[(f64, f64)]) -> Value {
    json!({ "minMaxState": 2, "scalar": scalar, "minScalar": 0.0, "minCurve": curve(min), "maxCurve": curve(max) })
}

fn two_constants(min: f64, max: f64) -> Value {
    json!({ "minMaxState": 3, "scalar": max, "minScalar": min })
}

#[test]
fn a_curve_is_hermite_between_keys_and_flat_past_its_ends() {
    let c = curve(&[(0.0, 0.0), (1.0, 1.0)]);
    assert!(close(eval_curve(&c, 0.5), 0.5));
    assert!(close(eval_curve(&c, 0.25), 0.156_25));
    assert!(close(eval_curve(&c, -1.0), 0.0) && close(eval_curve(&c, 2.0), 1.0));
    assert!(close(eval_curve(&json!({ "m_Curve": [] }), 0.3), 0.0));
}

#[test]
fn a_random_between_pair_keeps_both_ends() {
    assert_eq!(minmax_ends(&two_constants(-4.0, 2.0), 0.7), (-4.0, 2.0));
    let tc = two_curves(2.0, &[(0.0, -0.5)], &[(0.0, 0.0), (1.0, 1.0)]);
    let (lo, hi) = minmax_ends(&tc, 1.0);
    assert!(close(lo, -1.0) && close(hi, 2.0), "{lo} {hi}");
    assert_eq!(
        minmax_ends(&json!({ "minMaxState": 0, "scalar": 3.0 }), 0.2),
        (3.0, 3.0)
    );
}

fn velocity(o: &mut Objects, x: Value, y: Value) {
    let ps = &mut o.get_mut(&20).unwrap().1;
    ps["scalingMode"] = json!(1);
    ps["VelocityModule"] = json!({
        "enabled": true,
        "inWorldSpace": false,
        "z": { "minMaxState": x["minMaxState"].clone(), "scalar": 0.0, "minScalar": 0.0 },
        "x": x,
        "y": y,
    });
}

#[test]
fn a_random_between_drift_keeps_both_ends_and_needs_the_range() {
    let mut o = one_effect(true);
    velocity(
        &mut o,
        two_constants(-4.0, 2.0),
        two_curves(2.0, &[(0.0, -0.5)], &[(0.0, 1.5)]),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let vol = &c.particles[0].json["velocityOverLife"];
    assert_eq!(vol["space"], "screen");
    assert!(
        close(num(&vol["x"]), -400.0) && close(num(&vol["y"]), -100.0),
        "{vol}"
    );
    let (lo, hi) = (&vol["curveMin"][3], &vol["curve"][3]);
    assert!(
        close(num(&lo["x"]), -400.0) && close(num(&hi["x"]), 200.0),
        "{vol}"
    );
    assert!(
        close(num(&lo["y"]), -100.0) && close(num(&hi["y"]), 300.0),
        "{vol}"
    );
    assert_eq!(
        c.particles[0].json["storyNeeds"],
        json!(["volRange", "volAxes", "axisStates"])
    );
}

#[test]
fn a_symmetric_drift_range_keeps_its_largest_end_where_a_mean_would_be_zero() {
    let mut o = one_effect(true);
    velocity(&mut o, two_constants(-0.1, 0.1), two_constants(-0.2, 0.2));
    let c = collect(&o, &HashMap::new(), Options::default());
    let vol = &c.particles[0].json["velocityOverLife"];
    assert!(
        close(num(&vol["x"]).abs(), 10.0) && close(num(&vol["y"]).abs(), 20.0),
        "{vol}"
    );
    assert!(
        close(num(&vol["curve"][0]["x"]), 10.0) && close(num(&vol["curveMin"][0]["x"]), -10.0),
        "{vol}"
    );
    assert_eq!(
        c.particles[0].json["storyNeeds"],
        json!(["volRange", "volAxes"])
    );
}

#[test]
fn a_random_or_curved_gravity_is_drawn_per_particle_and_a_constant_one_is_not() {
    let run = |g: Value| {
        let mut o = one_effect(true);
        o.get_mut(&20).unwrap().1["InitialModule"]["gravityModifier"] = g;
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let ranged = run(two_constants(0.1, 0.5));
    assert_eq!(ranged["gravityPerParticle"], json!(true));
    assert_eq!(ranged["storyNeeds"], json!(["gravityRange"]));
    let curved = run(
        json!({ "minMaxState": 1, "scalar": 1.0, "maxCurve": { "m_Curve": [
        { "time": 0.0, "value": 0.0, "inSlope": 0.0, "outSlope": 0.0 },
        { "time": 1.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }
    ] } }),
    );
    assert_eq!(
        curved["gravityPerParticle"],
        json!(true),
        "{}",
        curved["gravity"]
    );
    let fixed = run(json!({ "minMaxState": 0, "scalar": 0.3 }));
    assert!(fixed.get("gravityPerParticle").is_none() && fixed.get("storyNeeds").is_none());
}

#[test]
fn a_stretched_billboard_with_a_drift_curve_takes_each_particle_s_own_drift() {
    let run = |mode: i64| {
        let mut o = pivoted(mode, 1.0);
        velocity(&mut o, two_constants(-0.1, 0.1), two_constants(-0.2, 0.2));
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let streak = run(1);
    assert_eq!(streak["renderMode"], "stretch");
    assert_eq!(streak["volStretch"], json!(true));
    assert_eq!(streak["stretchHead"], json!(true));
    assert_eq!(
        streak["storyNeeds"],
        json!([
            "volRange",
            "volAxes",
            "volStretch",
            "stretchHead",
            "spawn3",
            "depth"
        ])
    );
    let flat = run(0);
    assert!(flat.get("volStretch").is_none(), "{flat}");
}

#[test]
fn a_single_curve_drift_needs_no_range() {
    let mut o = one_effect(true);
    velocity(
        &mut o,
        json!({ "minMaxState": 0, "scalar": 1.0 }),
        json!({ "minMaxState": 0, "scalar": 0.0 }),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let vol = &c.particles[0].json["velocityOverLife"];
    assert!(close(num(&vol["x"]), 100.0), "{vol}");
    assert!(
        vol.get("curve").is_none() && vol.get("curveMin").is_none(),
        "{vol}"
    );
    assert!(c.particles[0].json.get("storyNeeds").is_none());
}

#[test]
fn a_drift_that_changes_over_life_keeps_its_curve() {
    let mut o = one_effect(true);
    velocity(
        &mut o,
        two_curves(2.0, &[(0.0, -0.484)], &[(0.0, 0.113), (1.0, 0.984)]),
        json!({ "minMaxState": 0, "scalar": 0.0 }),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let vol = &c.particles[0].json["velocityOverLife"];
    let (hi, lo) = (
        vol["curve"].as_array().expect("curve"),
        vol["curveMin"].as_array().expect("curveMin"),
    );
    assert!(
        close(num(&hi[0]["x"]), 22.6) && close(num(&lo[0]["x"]), -96.8),
        "{vol}"
    );
    assert!(
        close(num(&hi[hi.len() - 1]["x"]), 196.8),
        "{}",
        hi[hi.len() - 1]
    );
    assert!(
        close(num(&lo[lo.len() - 1]["x"]), -96.8),
        "{}",
        lo[lo.len() - 1]
    );
    assert!(close(num(&hi[0]["y"]), 0.0));
}

#[test]
fn a_random_between_size_curve_exports_both_ends() {
    let mut o = one_effect(true);
    o.get_mut(&20).unwrap().1["SizeModule"] = json!({
        "enabled": true,
        "curve": two_curves(2.0, &[(0.0, 0.0), (1.0, 0.41)], &[(0.0, 0.695), (1.0, 1.0)]),
    });
    let c = collect(&o, &HashMap::new(), Options::default());
    let sol = c.particles[0].json["sizeOverLife"]
        .as_array()
        .expect("sizeOverLife");
    let min = c.particles[0].json["sizeOverLifeMin"]
        .as_array()
        .expect("sizeOverLifeMin");
    assert!(
        close(num(&sol[0]["v"]), 1.39) && close(num(&min[0]["v"]), 0.0),
        "{}",
        sol[0]
    );
    assert!(
        close(num(&sol[sol.len() - 1]["v"]), 2.0),
        "{}",
        sol[sol.len() - 1]
    );
    assert!(
        close(num(&min[min.len() - 1]["v"]), 0.82),
        "{}",
        min[min.len() - 1]
    );
    assert_eq!(c.particles[0].json["storyNeeds"], json!(["sizeRange"]));
}

#[test]
fn a_world_system_emitting_by_distance_on_a_moving_emitter_needs_the_path() {
    let sys = |space: &str, follow: Value, rod: f64| {
        json!({ "name": format!("{space}{follow}{rod}"), "simulationSpace": space, "followBone": follow,
                "rateOverDistance": { "mode": "const", "v": rod } })
    };
    let mut meta = json!({ "systems": [
        sys("world", json!("#1"), 2.0),
        sys("world", Value::Null, 2.0),
        sys("local", json!("#1"), 2.0),
        sys("world", json!("#1"), 0.0),
    ] });
    let names = mark_moving_distance(&mut meta);
    assert_eq!(names, vec!["world\"#1\"2".to_string()]);
    assert_eq!(meta["systems"][0]["storyNeeds"], json!(["distancePath"]));
    assert_eq!(meta["systems"][0]["distancePath"], json!(true));
    for k in 1..4 {
        assert!(meta["systems"][k].get("storyNeeds").is_none(), "{k}");
        assert!(meta["systems"][k].get("distancePath").is_none(), "{k}");
    }
}

#[test]
fn turning_a_cell_puts_its_left_column_on_its_bottom_row() {
    let px = |v: u8| [v, v, v, 255];
    let rgba: Vec<u8> = [1, 2, 3, 4].iter().flat_map(|&v| px(v)).collect();
    let (out, w, h) = turn_cells(&rgba, 2, 2, 1, 1).unwrap();
    let got: Vec<u8> = out.chunks(4).map(|p| p[0]).collect();
    assert_eq!((got, w, h), (vec![2, 4, 1, 3], 2, 2));

    let sheet: Vec<u8> = [1, 2, 5, 6, 3, 4, 7, 8]
        .iter()
        .flat_map(|&v| px(v))
        .collect();
    let (out, ..) = turn_cells(&sheet, 4, 2, 2, 1).unwrap();
    let got: Vec<u8> = out.chunks(4).map(|p| p[0]).collect();
    assert_eq!(got, vec![2, 4, 6, 8, 1, 3, 5, 7]);

    // One 1 x 2 cell per frame of a 2 x 1 sheet: each turns into a 2 x 1 cell, frames kept in order.
    let tall: Vec<u8> = [1, 5, 2, 6].iter().flat_map(|&v| px(v)).collect();
    let (out, w, h) = turn_cells(&tall, 2, 2, 2, 1).unwrap();
    let got: Vec<u8> = out.chunks(4).map(|p| p[0]).collect();
    assert_eq!((got, w, h), (vec![1, 2, 5, 6], 4, 1));

    assert!(turn_cells(&sheet, 4, 2, 3, 1).is_none());
}

#[test]
fn a_tall_cell_leaves_the_stretch_scales_as_authored() {
    let dir = std::env::temp_dir().join(format!("avg_effect_tall_{}", std::process::id()));
    std::fs::create_dir_all(dir.join("tex")).unwrap();
    image::RgbaImage::from_pixel(2, 2, image::Rgba([9, 9, 9, 255]))
        .save(dir.join("tex/a.png"))
        .unwrap();
    let mut meta = json!({
        "textures": ["tex/a.png"],
        "textureWrap": [0],
        "systems": [{
            "name": "flake", "renderMode": "stretch", "tex": 0,
            "sheet": { "tilesX": 2, "tilesY": 1 },
            "stretch": { "lengthScale": 1.0, "velocityScale": 0.5, "cameraVelocityScale": 0.0 }
        }]
    });
    assert!(turn_stretch_textures(&mut meta, &dir).is_empty());
    let st = &meta["systems"][0]["stretch"];
    assert_eq!(
        (num(&st["lengthScale"]), num(&st["velocityScale"])),
        (1.0, 0.5)
    );
    let turned = image::open(dir.join(meta["textures"][1].as_str().unwrap())).unwrap();
    assert_eq!((turned.width(), turned.height()), (4, 1));
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn a_stretched_system_gets_a_turned_copy_and_a_billboard_keeps_the_original() {
    let dir = std::env::temp_dir().join(format!("avg_effect_turn_{}", std::process::id()));
    std::fs::create_dir_all(dir.join("tex")).unwrap();
    let img = image::RgbaImage::from_fn(2, 2, |x, y| {
        let v = [[1u8, 2], [3, 4]][y as usize][x as usize];
        image::Rgba([v, v, v, 255])
    });
    img.save(dir.join("tex/a.png")).unwrap();
    let mut meta = json!({
        "textures": ["tex/a.png"],
        "textureWrap": [0],
        "textureCount": 1,
        "systems": [
            { "name": "rain", "renderMode": "stretch", "tex": 0, "sheet": null },
            { "name": "glow", "renderMode": "billboard", "tex": 0, "sheet": null },
            { "name": "rain2", "renderMode": "stretch", "tex": 0, "sheet": null }
        ]
    });
    let unturned = turn_stretch_textures(&mut meta, &dir);
    assert!(unturned.is_empty(), "{unturned:?}");
    assert_eq!(meta["textureCount"], 2);
    assert_eq!(meta["textureWrap"], json!([0, 0]));
    assert_eq!(
        (
            &meta["systems"][0]["tex"],
            &meta["systems"][1]["tex"],
            &meta["systems"][2]["tex"]
        ),
        (&json!(1), &json!(0), &json!(1))
    );
    let turned = image::open(dir.join(meta["textures"][1].as_str().unwrap()))
        .unwrap()
        .to_rgba8();
    let got: Vec<u8> = turned.pixels().map(|p| p[0]).collect();
    assert_eq!(got, vec![2, 4, 1, 3]);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn the_eye_blur_keeps_the_overridden_blur_and_the_volume_weight() {
    let mut o = one_effect(true);
    let param = |v: Value, on: i64| json!({ "overrideState": on, "value": v });
    o.insert(
        50,
        (
            114,
            json!({ "m_GameObject": pptr(2), "isGlobal": 1, "weight": 0.037, "sharedProfile": pptr(51) }),
        ),
    );
    o.insert(
        51,
        (
            114,
            json!({ "m_Name": "pp Profile", "settings": [pptr(52)] }),
        ),
    );
    o.insert(
        52,
        (
            114,
            json!({
                "m_Name": "HGMobileBlur",
                "enabled": param(json!(1), 1),
                "blurDegree": param(json!(1.0), 1),
                "blurSpread": param(json!(1.3), 1),
                "resMode": param(json!(1), 1),
                "quality": param(json!(1), 0),
            }),
        ),
    );
    let post = post_blur(&o).unwrap();
    assert_eq!(
        post["blur"],
        json!({ "enabled": 1, "blurDegree": 1.0, "blurSpread": 1.3, "resMode": 1 })
    );
    assert_eq!(post["weight"], json!(0.037));
    assert!(post["clip"].is_null());
    let word = |x: f32| json!(x.to_bits());
    let mut data = vec![word(0.0), json!(1), json!(0)];
    data.extend([0.5f32, -0.75, 0.25, 0.037].map(word));
    data.extend([word(2.0), json!(1), json!(0)]);
    data.extend([0.0f32, 0.0, 0.0, 0.3].map(word));
    o.insert(
        60,
        (
            74,
            json!({
                "m_Name": "blur",
                "m_ClipBindingConstant": { "genericBindings": [{ "typeID": 114, "attribute": 130_897_217_i64, "path": 3_075_639_981_u32, "customType": 0 }] },
                "m_MuscleClip": {
                    "m_StartTime": 0.0, "m_StopTime": 3.0, "m_LoopTime": false,
                    "m_Clip": { "data": { "m_StreamedClip": { "data": data }, "m_DenseClip": { "m_CurveCount": 0, "data": [] }, "m_ConstantClip": { "data": [] } } },
                },
            }),
        ),
    );
    let clip = post_blur(&o).unwrap()["clip"].clone();
    let wide = |v: [f32; 5]| v.map(f64::from);
    assert_eq!(
        clip["segs"],
        json!([
            wide([0.0, 0.5, -0.75, 0.25, 0.037]),
            wide([2.0, 0.0, 0.0, 0.0, 0.3])
        ])
    );
    assert_eq!(clip["length"], json!(3.0));
    assert!(clip.get("held").is_none() && clip["keys"].is_array());
    o.get_mut(&60).unwrap().1["m_MuscleClip"]["m_StartTime"] = json!(0.5);
    let late = post_blur(&o).unwrap()["clip"].clone();
    assert_eq!(late["held"], json!("clipStart"));
    assert!(late.get("segs").is_none());
    o.get_mut(&51).unwrap().1["settings"] = json!([]);
    assert!(post_blur(&o).is_none());
    assert!(post_blur(&one_effect(true)).is_none());
}

#[test]
fn fx_kind_dir_matches_the_avg_fx_bundles_only() {
    let kind = |p: &str| fx_kind_dir(Path::new(p));
    assert_eq!(
        kind("/x/ArkAssets/en/avg/fx/battle.ab"),
        Some(PathBuf::from("spine/avg/effects/fx"))
    );
    assert_eq!(
        kind("AVG/FX/battle"),
        Some(PathBuf::from("spine/avg/effects/fx"))
    );
    assert_eq!(kind("avg/effects/background/avg_rain_01.ab"), None);
    assert_eq!(kind("fx/battle.ab"), None);
    assert_eq!(kind("battle.ab"), None);
}

#[test]
fn each_root_reads_its_own_effect_item() {
    let mut o = one_effect(true);
    game_object(&mut o, 5, "AVG_test_02", true);
    transform(&mut o, 15, 5, 0);
    o.insert(
        40,
        (
            114,
            json!({ "m_GameObject": pptr(1), "_effectDuration": 1.5, "_fadeType": 0 }),
        ),
    );
    o.insert(
        41,
        (
            114,
            json!({ "m_GameObject": pptr(5), "_effectDuration": 0.0, "_fadeType": 3 }),
        ),
    );
    let one = effect_item_of_root(&o, 1).unwrap();
    let two = effect_item_of_root(&o, 5).unwrap();
    assert_eq!((one.duration, one.fade_type), (Some(1.5), Some(0)));
    assert_eq!((two.duration, two.fade_type), (Some(0.0), Some(3)));
    assert_eq!(effect_item_of_root(&o, 2), None);
}

#[test]
fn collect_records_each_systems_root() {
    let mut o = one_effect(true);
    game_object(&mut o, 5, "AVG_test_02", true);
    transform(&mut o, 15, 5, 0);
    game_object(&mut o, 6, "snow", true);
    transform(&mut o, 16, 6, 15);
    particle_system(&mut o, 30, 6);
    let c = collect(&o, &HashMap::new(), Options::default());
    let got: Vec<(i64, &str)> = c
        .owners
        .iter()
        .zip(&c.particles)
        .map(|(r, p)| (*r, p.json["name"].as_str().unwrap()))
        .collect();
    assert_eq!(got.len(), 2);
    assert!(
        got.contains(&(1, "rain")) && got.contains(&(5, "snow")),
        "{got:?}"
    );
}

#[test]
fn a_cull_box_origin_follows_the_system_position() {
    let mut meta = json!({
        "systems": [
            { "name": "box", "pos": [34100.0, -5200.0], "culling": { "at": [34100.0, -5200.0, 9.9945] } },
            { "name": "none", "pos": [100.0, 100.0], "culling": null }
        ]
    });
    adapt_systems(&mut meta);
    let at: Vec<f64> = meta["systems"][0]["culling"]["at"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| (v.as_f64().unwrap() * 1e4).round() / 1e4)
        .collect();
    assert_eq!(at, [341.0, -52.0, 0.0999]);
    assert_eq!(
        meta["systems"][0]["pos"][0],
        meta["systems"][0]["culling"]["at"][0]
    );
    assert!(meta["systems"][1]["culling"].is_null());
    rebase_systems(&mut meta, [41.0, -2.0]);
    assert_eq!(meta["systems"][0]["culling"]["at"][0], json!(300.0));
    assert_eq!(meta["systems"][0]["culling"]["at"][1], json!(-50.0));
    assert_eq!(
        meta["systems"][0]["pos"][0],
        meta["systems"][0]["culling"]["at"][0]
    );
}

#[test]
fn rebasing_moves_every_system_by_the_root_origin() {
    let mut meta = json!({
        "systems": [
            { "name": "a", "pos": [-150.0, -494.0] },
            { "name": "b" }
        ]
    });
    rebase_systems(&mut meta, [265.0, -10.0]);
    assert_eq!(meta["systems"][0]["pos"], json!([-415.0, -484.0]));
    assert!(meta["systems"][1].get("pos").is_none());
}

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

#[test]
fn a_local_quad_takes_its_transforms_turn_and_foreshortening() {
    let sys = || {
        json!({
            "renderMode": "billboard",
            "startSize": { "mode": "const", "v": 1300.0 },
            "startSizeY": { "mode": "const", "v": 100.0 },
            "startRotation": { "mode": "const", "v": 0.0 },
        })
    };
    let mut a = sys();
    fold_local_quad(&mut a, &mat4(unity_euler([0.0, 0.0, 50.0]), [0.0; 3]));
    assert!(
        close(num(&a["startRotation"]), 50.0),
        "{}",
        a["startRotation"]
    );
    assert!(close(num(&a["startSize"]), 1300.0) && close(num(&a["startSizeY"]), 100.0));

    let mut tilted = sys();
    fold_local_quad(&mut tilted, &mat4(unity_euler([60.0, 0.0, 0.0]), [0.0; 3]));
    assert!(close(num(&tilted["startRotation"]), 0.0));
    assert!(close(num(&tilted["startSize"]), 1300.0));
    assert!(
        close(num(&tilted["startSizeY"]), 50.0),
        "{}",
        tilted["startSizeY"]
    );

    let mut square = json!({ "renderMode": "billboard", "startSize": { "mode": "range", "min": 10.0, "max": 20.0 } });
    fold_local_quad(&mut square, &mat4(unity_euler([0.0, 60.0, 0.0]), [0.0; 3]));
    assert!(
        close(square["startSize"]["max"].as_f64().unwrap(), 10.0),
        "{}",
        square["startSize"]
    );
    assert!(
        close(square["startSizeY"]["max"].as_f64().unwrap(), 20.0),
        "{}",
        square["startSizeY"]
    );
    assert!(square.get("startRotation").is_none());

    let mut streak =
        json!({ "renderMode": "stretch", "startSize": { "mode": "const", "v": 10.0 } });
    let before = streak.clone();
    fold_local_quad(&mut streak, &mat4(unity_euler([0.0, 0.0, 50.0]), [0.0; 3]));
    assert_eq!(streak, before);
}

#[test]
fn the_cue_pass_writes_where_the_shape_emits_from_and_the_renderer_s_fudge() {
    let cued = |o: &Objects| {
        let mut c = collect(o, &HashMap::new(), Options::default());
        add_cue_frames(o, &mut c.particles, &c.owners);
        c.particles[0].json.clone()
    };
    let mut o = one_effect(true);
    let still = json!({ "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 });
    o.get_mut(&20).unwrap().1["moveWithTransform"] = json!(0);
    o.get_mut(&20).unwrap().1["InitialModule"]["startSpeed"] = still.clone();
    o.get_mut(&20).unwrap().1["InitialModule"]["gravityModifier"] = still;
    let bare = cued(&o);
    assert_eq!(bare["shapeReach"], json!("point"));
    assert!(bare.get("sortingFudge").is_none());
    renderer(&mut o, 0);
    assert!(cued(&o).get("sortingFudge").is_none());
    o.insert(
        31,
        (
            23,
            json!({ "m_GameObject": pptr(2), "m_SortingFudge": 7.0 }),
        ),
    );
    assert!(cued(&o).get("sortingFudge").is_none());
    o.get_mut(&30).unwrap().1["m_SortingFudge"] = json!(-50.0);
    assert_eq!(cued(&o)["sortingFudge"], json!(-50.0));
    box_shape(&mut o, 1, [3.0, 2.0, 0.0]);
    o.get_mut(&20).unwrap().1["ShapeModule"]["randomPositionAmount"] = json!(0.0);
    assert_eq!(cued(&o)["shapeReach"], json!("plane"));
    box_shape(&mut o, 1, [3.0, 2.0, 1.0]);
    o.get_mut(&20).unwrap().1["ShapeModule"]["randomPositionAmount"] = json!(0.0);
    let deep = cued(&o);
    assert!(deep.get("shapeReach").is_none());
    assert_eq!(deep["sortingFudge"], json!(-50.0));
    // Another object's renderer is not this system's.
    o.get_mut(&30).unwrap().1["m_GameObject"] = pptr(1);
    assert!(cued(&o).get("sortingFudge").is_none());
}

#[test]
fn cue_frames_are_relative_to_the_root_and_carry_the_emission_axis() {
    let mut o = one_effect(true);
    o.get_mut(&11).unwrap().1["m_LocalPosition"] = json!({ "x": 265.0, "y": 0.0, "z": 0.0 });
    let h = std::f64::consts::FRAC_1_SQRT_2;
    turn_child(&mut o, [h, 0.0, 0.0, h], [-415.0, -494.0, 0.0], 1.0);
    box_shape(&mut o, 1, [1.0, 1.0, 1.0]);
    let mut c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].json["emitDir"].is_array());
    add_cue_frames(&o, &mut c.particles, &c.owners);
    let cue = &c.particles[0].json["cue"];
    let pos3: Vec<f64> = cue["pos3"].as_array().unwrap().iter().map(num).collect();
    assert!(
        close(pos3[0], -415.0) && close(pos3[1], -494.0) && close(pos3[2], 0.0),
        "{pos3:?}"
    );
    let dir3: Vec<f64> = cue["dir3"].as_array().unwrap().iter().map(num).collect();
    assert!(
        close(dir3[0], 0.0) && close(dir3[1], -1.0) && close(dir3[2], 0.0),
        "{dir3:?}"
    );
    let u: Vec<f64> = cue["axes3"][0]
        .as_array()
        .unwrap()
        .iter()
        .map(num)
        .collect();
    let v: Vec<f64> = cue["axes3"][1]
        .as_array()
        .unwrap()
        .iter()
        .map(num)
        .collect();
    assert!(close(u[0], 1.0) && close(v[2], 1.0), "{u:?} {v:?}");
    assert_eq!(cue["localQuad"], json!(false));
}

fn cone_shape(o: &mut Objects, angle: f64) {
    o.get_mut(&20).unwrap().1["ShapeModule"] = json!({
        "enabled": true,
        "type": 4,
        "angle": angle,
        "radius": { "value": 1.0 },
        "m_Position": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Rotation": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Scale": { "x": 1.0, "y": 1.0, "z": 1.0 },
    });
    o.get_mut(&20).unwrap().1["InitialModule"]["startSpeed"]["scalar"] = json!(10.0);
}

fn near(a: f64, b: f64, tol: f64) -> bool {
    (a - b).abs() <= tol
}

fn nums(v: &Value) -> Vec<f64> {
    match v {
        Value::Array(a) => a.iter().flat_map(nums).collect(),
        _ => vec![num(v)],
    }
}

const FACING: [[f64; 3]; 3] = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];

fn cone_value(frame: [[f64; 3]; 3], angle: f64) -> Value {
    json!({
        "angleDeg": angle, "frame3": frame, "disc3": [frame[0], frame[1]], "radius": 10.0,
        "volume": 0.0, "offset3": [0.0, 0.0, 0.0], "radiusThickness": 1.0, "arcDeg": 360.0,
        "randomDirection": 0.0, "spherize": 0.0, "clamp": null,
    })
}

fn axes_of(frame: [[f64; 3]; 3]) -> [[f64; 3]; 2] {
    std::array::from_fn(|r| [frame[0][r], frame[1][r], frame[2][r]])
}

/// Seen down its axis, a particle born at fraction `f` leaves at `tan(tilt) = f * tan(angle)`,
/// so its screen share is `f t / sqrt(1 + f^2 t^2)` with `t = tan(angle)`. At 90 degrees that is 1
/// for every `f > 0`. At 45 degrees, area-uniform `f` gives the mean
/// `2 * integral_0^1 f^2 / sqrt(1 + f^2) df = sqrt(2) - asinh(1)`.
#[test]
fn a_cone_seen_down_its_axis_keeps_all_its_speed_at_ninety_and_sqrt2_minus_asinh1_at_45() {
    assert!(near(
        cone_mean_share(&cone_value(FACING, 90.0), axes_of(FACING)),
        1.0,
        1e-12
    ));
    let want = 2f64.sqrt() - 1f64.asinh();
    let got = cone_mean_share(&cone_value(FACING, 45.0), axes_of(FACING));
    assert!(near(got, want, 1e-3), "{got} {want}");
    let edge = [[0.0, 0.0, 1.0], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]];
    assert!(near(
        cone_mean_share(&cone_value(edge, 0.0), axes_of(edge)),
        1.0,
        1e-12
    ));
    let mut sph = cone_value(edge, 0.0);
    sph["spherize"] = json!(1.0);
    assert!(cone_mean_share(&sph, axes_of(edge)) < 0.9);
}

#[test]
fn a_camera_facing_cone_gets_its_3d_cone_and_keeps_its_authored_speed_and_shape() {
    let mut o = one_effect(true);
    cone_shape(&mut o, 90.0);
    let mut c = collect(&o, &HashMap::new(), Options::default());
    let before = c.particles[0].json.clone();
    assert!(before.get("emitDir").is_none(), "{}", before["emitDir"]);
    add_cue_frames(&o, &mut c.particles, &c.owners);
    let s = &c.particles[0].json;
    assert!(s.get("emitDir").is_none());
    assert_eq!(s["startSpeed"], before["startSpeed"]);
    let c3 = &s["shape"]["cone3d"];
    assert_eq!(c3["angleDeg"], json!(90.0));
    assert_eq!(c3["emitFrom"], json!("base"));
    assert!(near(
        num(&c3["radius"]),
        num(&before["shape"]["radius"]),
        1e-9
    ));
    let d = nums(&c3["disc"]);
    assert!(
        near(d[0].abs(), 1.0, 1e-6) && near(d[1], 0.0, 1e-6) && near(d[3].abs(), 1.0, 1e-6),
        "{d:?}"
    );
    let a = nums(&c3["axes"]);
    assert!(near(a[2], 0.0, 1e-6) && near(a[5], 0.0, 1e-6), "{a:?}");
    let mut rest = s["shape"].clone();
    rest.as_object_mut().unwrap().remove("cone3d");
    assert_eq!(rest, before["shape"]);
    assert_eq!(s["cue"]["cone"]["volume"], json!(0.0));
}

/// A flat cone under a scaled shape carries that scale to the cue and the 3D cone, and asks the runtime for it; an unscaled one carries nothing.
#[test]
fn a_flat_cone_carries_its_shape_scale_only_when_it_has_one() {
    let run = |scale: [f64; 3]| {
        let mut o = one_effect(true);
        cone_shape(&mut o, 20.0);
        o.get_mut(&20).unwrap().1["ShapeModule"]["m_Scale"] =
            json!({ "x": scale[0], "y": scale[1], "z": scale[2] });
        let mut c = collect(&o, &HashMap::new(), Options::default());
        add_cue_frames(&o, &mut c.particles, &c.owners);
        c.particles[0].json.clone()
    };
    let s = run([2.0, 2.0, 4.0]);
    assert_eq!(s["cue"]["cone"]["scale3"], json!([2.0, 2.0, 4.0]));
    assert_eq!(s["shape"]["cone3d"]["scale3"], json!([2.0, 2.0, 4.0]));
    assert!(needs(&s).contains(&"coneShapeScale".to_string()));
    let plain = run([1.0, 1.0, 1.0]);
    assert!(plain["cue"]["cone"].get("scale3").is_none());
    assert!(plain["shape"]["cone3d"].get("scale3").is_none());
    assert!(!needs(&plain).contains(&"coneShapeScale".to_string()));
}

#[test]
fn a_cone_tipped_towards_the_screen_draws_its_disc_foreshortened_and_its_axis_on_screen() {
    let mut o = one_effect(true);
    let (s, c) = 20f64.to_radians().sin_cos();
    turn_child(&mut o, [s, 0.0, 0.0, c], [0.0, 0.0, 0.0], 1.0);
    cone_shape(&mut o, 20.0);
    let mut cl = collect(&o, &HashMap::new(), Options::default());
    add_cue_frames(&o, &mut cl.particles, &cl.owners);
    let c3 = &cl.particles[0].json["shape"]["cone3d"];
    let d = nums(&c3["disc"]);
    let tilt = 40f64.to_radians();
    assert!(
        near(d[0].abs(), 1.0, 1e-5) && near(d[3].abs(), tilt.cos(), 1e-5),
        "{d:?}"
    );
    let a = nums(&c3["axes"]);
    assert!(
        near(a[2], 0.0, 1e-6) && near(a[5].abs(), tilt.sin(), 1e-5),
        "{a:?}"
    );
}

#[test]
fn every_cone_gets_its_3d_cone_an_aimed_or_ram_one_too_and_a_box_none() {
    let mut o = one_effect(true);
    let h = std::f64::consts::FRAC_1_SQRT_2;
    turn_child(&mut o, [h, 0.0, 0.0, h], [0.0, 0.0, 0.0], 1.0);
    cone_shape(&mut o, 30.0);
    for ram in [false, true] {
        let mut c = collect(&o, &HashMap::new(), Options::default());
        let before = c.particles[0].json.clone();
        assert!(before["emitDir"].is_array());
        if ram {
            c.particles[0].ram = Some(RamData {
                json: json!({}),
                texs: Vec::new(),
            });
        }
        add_cue_frames(&o, &mut c.particles, &c.owners);
        let s = &c.particles[0].json;
        assert_eq!(s["emitDir"], before["emitDir"]);
        assert_eq!(s["startSpeed"], before["startSpeed"]);
        let a = nums(&s["shape"]["cone3d"]["axes"]);
        assert!(near(a[2], 0.0, 1e-6) && near(a[5], -1.0, 1e-6), "{a:?}");
    }

    let mut o = one_effect(true);
    box_shape(&mut o, 1, [1.0, 1.0, 1.0]);
    let mut c = collect(&o, &HashMap::new(), Options::default());
    let before = c.particles[0].json.clone();
    add_cue_frames(&o, &mut c.particles, &c.owners);
    let s = &c.particles[0].json;
    assert_eq!(s["shape"], before["shape"]);
    assert!(s["cue"].get("cone").is_none());
    assert_eq!(s["cue"]["dir3"], Value::Null);
}

#[test]
fn the_shape_offset_is_the_shape_position_through_the_emitter_basis() {
    let mut o = one_effect(true);
    let h = std::f64::consts::FRAC_1_SQRT_2;
    turn_child(&mut o, [h, 0.0, 0.0, h], [0.0, 0.0, 0.0], 1.0);
    cone_shape(&mut o, 30.0);
    o.get_mut(&20).unwrap().1["ShapeModule"]["m_Position"] =
        json!({ "x": 0.5, "y": 0.0, "z": 0.25 });
    let mut c = collect(&o, &HashMap::new(), Options::default());
    add_cue_frames(&o, &mut c.particles, &c.owners);
    let s = &c.particles[0].json;
    let unit = num(&s["shape"]["radius"]);
    let o3 = nums(&s["cue"]["cone"]["offset3"]);
    assert!(
        near(o3[0], 0.5 * unit, 1e-6) && near(o3[1], -0.25 * unit, 1e-6),
        "{o3:?} {unit}"
    );
    let origin = nums(&s["shape"]["cone3d"]["origin"]);
    assert!(near(origin[0], o3[0], 1e-12) && near(origin[1], o3[1], 1e-12));
}

/// `aim_cone` through a cue turn on six cones, against the golden values `bgeffect.test.ts` pins
/// for its twin `aimCone`: a tilted volume cone with spherize and random direction, a facing cone
/// under `flip=1`, an in-plane 80 degree cone under a three-axis turn, a stretched disc, and an
/// unturned half-arc volume cone, and a volume cone in a mirrored (negative scale) frame. Each row: disc (4), axes (6), origin (2), the limit.
#[test]
fn aim_cone_agrees_with_its_frontend_twin() {
    for (name, cone, turn, want) in TWIN_CASES {
        let mut s = json!({ "shape": {}, "velocityClamp": { "magnitude": { "mode": "const", "v": 10.0 } } });
        s["cue"]["cone"] = serde_json::from_str(cone).unwrap();
        aim_cone(&mut s, &unity_euler(turn));
        let c3 = &s["shape"]["cone3d"];
        let mut got = nums(&c3["disc"]);
        got.extend(nums(&c3["axes"]));
        got.extend(nums(&c3["origin"]));
        got.push(num(&s["velocityClamp"]["magnitude"]));
        assert_eq!(got.len(), 13);
        for (g, w) in got.iter().zip(want) {
            assert!(near(*g, w, 1e-9), "{name} {got:?}");
        }
    }
}

type TwinCase = (&'static str, &'static str, [f64; 3], [f64; 13]);

const TWIN_CASES: [TwinCase; 6] = [
    (
        "tilted_volume",
        r#"{"angleDeg": 45, "frame3": [[0.8660254037844387, 0, -0.49999999999999994], [0, 1, 0], [0.49999999999999994, 0, 0.8660254037844387]], "disc3": [[0.8660254037844387, 0, -0.49999999999999994], [0, 1, 0]], "radius": 30, "volume": 120, "offset3": [3, -4, 5], "radiusThickness": 0.6, "arcDeg": 300, "randomDirection": 0.1, "spherize": 0.25, "clamp": {"mode": "const", "v": 10}}"#,
        [10.0, 20.0, 30.0],
        [
            0.5620745541608096,
            -0.4184120444167326,
            0.5132583548096867,
            0.8528685319524433,
            0.5620745541608096,
            -0.4184120444167326,
            0.7134448518644854,
            0.5132583548096867,
            0.8528685319524433,
            0.09581820507261665,
            5.8882484278032035,
            -2.802503386626113,
            6.797489625380115,
        ],
    ),
    (
        "facing_flip",
        r#"{"angleDeg": 60, "frame3": [[1, 0, 0], [0, -1, 0], [0, 0, -1]], "disc3": [[1, 0, 0], [0, -1, 0]], "radius": 100, "volume": 0, "offset3": [10, 0, 0], "radiusThickness": 1, "arcDeg": 360, "randomDirection": 0, "spherize": 0, "clamp": {"mode": "const", "v": 10}}"#,
        [0.0, 180.0, 0.0],
        [
            -1.0,
            0.0,
            0.0,
            -1.0,
            -1.0,
            0.0,
            -1.2246467991473532e-16,
            0.0,
            -1.0,
            0.0,
            -10.0,
            0.0,
            7.165879805406876,
        ],
    ),
    (
        "inplane_80_three_axis",
        r#"{"angleDeg": 80, "frame3": [[1, 0, 0], [0, 0, 1], [0, -1, 0]], "disc3": [[1, 0, 0], [0, 0, 1]], "radius": 30, "volume": 0, "offset3": [0, 2, -7], "radiusThickness": 1, "arcDeg": 360, "randomDirection": 0, "spherize": 0, "clamp": {"mode": "const", "v": 10}}"#,
        [35.0, -60.0, 20.0],
        [
            0.29995404097012746,
            -0.7094064799162224,
            0.2801664995932355,
            -0.573576436351046,
            0.29995404097012746,
            -0.7094064799162224,
            0.6377852456419523,
            0.2801664995932355,
            -0.573576436351046,
            -0.7697511313200572,
            3.690274868129652,
            5.554537317097437,
            7.008660917285633,
        ],
    ),
    (
        "stretched_disc",
        r#"{"angleDeg": 30, "frame3": [[1, 0, 0], [0, 0.6, 0.8], [0, -0.8, 0.6]], "disc3": [[2, 0, 0], [0, 0.3, 0.4]], "radius": 14, "volume": 0, "offset3": [0, 0, 0], "radiusThickness": 0, "arcDeg": 90, "randomDirection": 0, "spherize": 0, "clamp": {"mode": "const", "v": 10}}"#,
        [200.0, 300.0, 0.0],
        [
            1.0000000000000002,
            0.4143785123575566,
            0.0,
            -0.14509972890550504,
            0.5000000000000001,
            0.8287570247151133,
            0.2513201026288052,
            0.0,
            -0.2901994578110101,
            0.956966182624128,
            0.0,
            0.0,
            9.790131997537125,
        ],
    ),
    (
        "half_volume_unturned",
        r#"{"angleDeg": 25, "frame3": [[1, 0, 0], [0, 0, 1], [0, -1, 0]], "disc3": [[1, 0, 0], [0, 0, 1]], "radius": 100, "volume": 500, "offset3": [3, -4, 0], "radiusThickness": 1, "arcDeg": 180, "randomDirection": 0, "spherize": 0.5, "clamp": {"mode": "const", "v": 10}}"#,
        [0.0, 0.0, 0.0],
        [
            1.0,
            0.0,
            0.0,
            0.0,
            1.0,
            0.0,
            0.0,
            0.0,
            0.0,
            -1.0,
            3.0,
            -4.0,
            9.443102412590653,
        ],
    ),
    (
        "mirrored_volume",
        r#"{"angleDeg": 35, "frame3": [[-0.8660254037844387, 0, 0.49999999999999994], [0, 1, 0], [0.49999999999999994, 0, 0.8660254037844387]], "disc3": [[-0.8660254037844387, 0, 0.49999999999999994], [0, 1.5, 0]], "radius": 20, "volume": 50, "offset3": [2, 3, -4], "radiusThickness": 0.5, "arcDeg": 270, "randomDirection": 0, "spherize": 0.3, "clamp": {"mode": "const", "v": 10}}"#,
        [15.0, -40.0, 5.0],
        [
            -0.9587749049796479,
            -0.3487466642080539,
            -0.20231672232405462,
            1.4433752803485875,
            -0.9587749049796479,
            -0.2324977761387026,
            -0.16338747097566875,
            -0.20231672232405462,
            0.9622501868990583,
            -0.1820508766273288,
            3.283306661114379,
            4.090398706765996,
            5.3833547156001496,
        ],
    ),
];

/// Not a check: writes `shape.cone3d` for each cone of `$CONE_IN` (a JSON list of
/// `{name, cone, cue}`) to `$CONE_OUT`, for the Monte Carlo acceptance harness.
#[test]
#[ignore = "acceptance harness, run by hand"]
fn dump_cone3d() {
    let (Ok(input), Ok(output)) = (std::env::var("CONE_IN"), std::env::var("CONE_OUT")) else {
        return;
    };
    let cfgs: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(input).unwrap()).unwrap();
    let out: Vec<Value> = cfgs
        .iter()
        .map(|c| {
            let mut s = json!({ "shape": { "type": "cone" } });
            s["cue"]["cone"] = c["cone"].clone();
            let cue: [f64; 3] = std::array::from_fn(|i| c["cue"][i].as_f64().unwrap_or(0.0));
            aim_cone(&mut s, &unity_euler(cue));
            json!({ "name": c["name"], "cone3d": s["shape"]["cone3d"] })
        })
        .collect();
    std::fs::write(output, serde_json::to_string(&out).unwrap()).unwrap();
}

fn noise(o: &mut Objects, x: f64, y: f64, amount: f64) {
    o.get_mut(&20).unwrap().1["NoiseModule"] = json!({
        "enabled": true,
        "separateAxes": true,
        "strength": constant(x),
        "strengthY": constant(y),
        "positionAmount": constant(amount),
        "frequency": 0.5,
    });
}

/// `avg_guafeng_01/xingd9_dm`: separate axes with X 0 and Y 0.5. The Y strength takes the X axis's
/// px conversion whatever the X strength is, and `positionAmount` scales both.
#[test]
fn a_separate_axes_y_strength_survives_a_zero_x_strength() {
    let run = |x: f64, y: f64, amount: f64| {
        let mut o = one_effect(true);
        noise(&mut o, x, y, amount);
        let c = collect(&o, &HashMap::new(), Options::default());
        let n = c.particles[0].json["noise"].clone();
        (num(&n["strength"]), num(&n["strengthY"]))
    };
    let (px, _) = run(0.5, 0.0, 1.0);
    assert!(px > 0.0);
    let (x, y) = run(0.0, 0.5, 1.0);
    assert!(close(x, 0.0) && close(y, px), "{x} {y} {px}");
    let (x, y) = run(0.0, 0.5, 0.5);
    assert!(close(x, 0.0) && close(y, px * 0.5), "{x} {y} {px}");
    let (x, y) = run(0.25, 0.5, 1.0);
    assert!(close(x, px * 0.5) && close(y, px), "{x} {y} {px}");

    let mut o = one_effect(true);
    noise(&mut o, 0.5, 0.5, 1.0);
    o.get_mut(&20).unwrap().1["NoiseModule"]["separateAxes"] = json!(false);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].json["noise"].get("strengthY").is_none());
}

fn ramp(top: f64) -> Value {
    json!({ "minMaxState": 1, "scalar": top, "maxCurve": curve(&[(0.0, 1.0), (1.0, 0.0)]) })
}

#[test]
fn a_random_speed_limit_is_drawn_per_particle_and_a_curved_one_is_not_held() {
    let run = |m: Value| {
        let mut o = one_effect(true);
        o.get_mut(&20).unwrap().1["ClampVelocityModule"] =
            json!({ "enabled": true, "magnitude": m, "dampen": 1.0 });
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let ranged = run(two_constants(0.1, 0.5));
    let mag = &ranged["velocityClamp"]["magnitude"];
    assert_eq!(mag["mode"], json!("range"), "{mag}");
    assert!(close(num(&mag["max"]), num(&mag["min"]) * 5.0), "{mag}");
    assert_eq!(ranged["clampPerParticle"], json!(true));
    assert_eq!(
        ranged["storyNeeds"],
        json!(["clampRange", "spawn3", "depth"])
    );
    let curved = run(ramp(0.5));
    assert_eq!(curved["velocityClamp"]["magnitude"]["mode"], json!("curve"));
    assert!(curved.get("clampPerParticle").is_none());
    assert_eq!(curved["storyNeeds"], json!(["spawn3", "depth"]));
}

#[test]
fn a_random_or_curved_noise_strength_keeps_its_whole_curve_at_the_flat_strength_s_scale() {
    let run = |x: Value, amount: f64| {
        let mut o = one_effect(true);
        noise(&mut o, 0.5, 0.25, amount);
        o.get_mut(&20).unwrap().1["NoiseModule"]["strength"] = x;
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let flat = run(constant(0.5), 1.0);
    let px = num(&flat["noise"]["strength"]);
    assert!(px > 0.0 && flat["noise"].get("strengthCurve").is_none());
    assert_eq!(flat["storyNeeds"], json!(["spawn3", "depth"]));
    let ranged = run(two_constants(0.1, 0.5), 0.5);
    let c = &ranged["noise"]["strengthCurve"];
    assert!(
        close(num(&c["min"]), px * 0.1) && close(num(&c["max"]), px * 0.5),
        "{c} {px}"
    );
    assert!(close(num(&ranged["noise"]["strength"]), px * 0.5));
    assert!(ranged["noise"].get("strengthYCurve").is_none());
    assert_eq!(
        ranged["storyNeeds"],
        json!(["noiseRange", "spawn3", "noiseKinds", "depth"])
    );
    assert_eq!(ranged["depth"]["noise"]["position"]["v"], json!(0.5));
    let curved = run(ramp(0.5), 1.0);
    let pts = curved["noise"]["strengthCurve"]["curve"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert!(
        close(num(&pts[0]["v"]), px) && close(num(&pts[pts.len() - 1]["v"]), 0.0),
        "{pts:?}"
    );
}

#[test]
fn a_trail_width_curve_is_drawn_along_the_trail_and_a_random_constant_is_not_held() {
    let run = |w: Value| {
        let mut o = one_effect(true);
        o.get_mut(&20).unwrap().1["TrailModule"] = json!({ "enabled": true, "ratio": 1.0, "lifetime": constant(0.5), "widthOverTrail": w });
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let curved = run(ramp(1.0));
    assert_eq!(
        curved["trail"]["widthOverTrail"]["mode"],
        json!("curve"),
        "{}",
        curved["trail"]
    );
    assert_eq!(curved["trail"]["taper"], json!(true));
    assert_eq!(curved["storyNeeds"], json!(["trailTaper", "trailJoints"]));
    let ranged = run(two_constants(0.5, 1.0));
    assert!(ranged["trail"].get("taper").is_none());
    assert_eq!(ranged["storyNeeds"], json!(["trailJoints"]));
}

fn renderer(o: &mut Objects, sort_mode: i64) {
    o.insert(
        30,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Enabled": true, "m_SortMode": sort_mode }),
        ),
    );
}

/// Every sort mode is exported; Distance and Depth carry their need and the summary names the system, a mesh particle under its own name.
#[test]
fn the_sort_modes_are_exported_and_distance_is_counted() {
    for (mode, exported) in [(0, None), (1, Some(1)), (2, Some(2)), (3, Some(3))] {
        let mut o = one_effect(true);
        renderer(&mut o, mode);
        let c = collect(&o, &HashMap::new(), Options::default());
        let s = &c.particles[0].json;
        assert_eq!(
            s.get("sortMode").and_then(Value::as_i64),
            exported,
            "{mode}"
        );
        let u = unhonoured(&o, &c.particles);
        let want: Vec<String> = if mode == 1 {
            vec!["rain".into()]
        } else {
            Vec::new()
        };
        assert_eq!(u.sort_distance, want);
        assert_eq!(u.is_empty(), mode != 1);
        assert_eq!(needs(s).contains(&"sortDistance".to_string()), mode == 1);
        assert!(!needs(s).contains(&"sortDistanceMesh".to_string()));
        assert_eq!(
            s.get("arrayOrder").and_then(Value::as_f64),
            exported.map(|_| 0.3)
        );
        assert_eq!(
            needs(s).contains(&"arrayOrder".to_string()),
            exported.is_some()
        );
        assert!(!needs(s).contains(&"arrayRing".to_string()));
    }
    let mut o = one_effect(true);
    renderer(&mut o, 3);
    o.get_mut(&20).unwrap().1["ringBufferMode"] = json!(1);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(needs(&c.particles[0].json).contains(&"arrayRing".to_string()));
    let mut o = one_effect(true);
    renderer(&mut o, 4);
    o.get_mut(&30).unwrap().1["m_RenderMode"] = json!(4);
    let c = collect(&o, &HashMap::new(), Options::default());
    let s = &c.particles[0].json;
    assert_eq!(s["sortMode"], 4);
    assert!(needs(s).contains(&"sortDistance".to_string()));
    assert!(needs(s).contains(&"sortDistanceMesh".to_string()));
}

fn arc(o: &mut Objects, mode: i64, speed: f64, spread: f64) {
    o.get_mut(&20).unwrap().1["ShapeModule"]["arc"] = json!({
        "mode": mode, "value": 60.0, "spread": spread, "speed": constant(speed),
    });
}

/// Loop, BurstSpread and a spread reach `cone3d` (`ci`, `ring lightning 01`, `splash_01 (5)`);
/// PingPong and the shell cones have no runtime and are counted instead of drawn as Random over a
/// full disc.
#[test]
fn cone_arc_modes_reach_the_runtime_and_the_unmodelled_ones_are_counted() {
    let cone3d_of = |mode: i64, speed: f64, spread: f64, kind: i64| {
        let mut o = one_effect(true);
        cone_shape(&mut o, 30.0);
        o.get_mut(&20).unwrap().1["ShapeModule"]["type"] = json!(kind);
        arc(&mut o, mode, speed, spread);
        let mut c = collect(&o, &HashMap::new(), Options::default());
        add_cue_frames(&o, &mut c.particles, &c.owners);
        (
            c.particles[0].json["shape"]["cone3d"].clone(),
            unhonoured(&o, &c.particles),
        )
    };
    let (c3, u) = cone3d_of(1, 5.0, 0.0, 4);
    assert_eq!(
        (c3["arcMode"].as_str(), c3["arcSpeed"].as_f64()),
        (Some("loop"), Some(5.0))
    );
    assert!(u.is_empty());
    let (c3, u) = cone3d_of(3, 1.0, 0.0, 8);
    assert_eq!(c3["arcMode"], json!("burstSpread"));
    assert!(c3.get("arcSpeed").is_none() && u.is_empty());
    let (c3, u) = cone3d_of(0, 1.0, 0.0, 4);
    assert!(c3.get("arcMode").is_none() && u.is_empty());
    let (c3, u) = cone3d_of(2, 1.0, 0.0, 4);
    assert!(c3.get("arcMode").is_none());
    assert_eq!(u.arc_ping_pong, vec!["rain".to_string()]);
    let (c3, u) = cone3d_of(0, 1.0, 0.25, 4);
    assert_eq!(c3["arcSpread"], json!(0.25));
    assert!(c3.get("arcMode").is_none() && u.is_empty());
    for shell in [7, 9] {
        let (_, u) = cone3d_of(0, 1.0, 0.0, shell);
        assert_eq!(u.cone_shell, vec!["rain".to_string()], "{shell}");
        assert!(u.to_string().contains("cone shell 1 (rain)"), "{u}");
    }
}

fn anim_with(parents: &[Option<usize>], moved: &[(usize, &str)]) -> Value {
    let nodes: Vec<Value> = parents
        .iter()
        .map(|p| json!({ "name": "n", "parent": p }))
        .collect();
    let tracks: Vec<Value> = moved
        .iter()
        .map(|(n, prop)| json!({ "node": n, "prop": prop, "keys": [] }))
        .collect();
    json!({ "nodes": nodes, "clips": [{ "name": "c", "length": 1.0, "loop": false, "tracks": tracks }] })
}

/// `avg_064_flameslash_01`: `ctrl` (node 1) swings its children (node 2's systems) on a Z euler
/// curve, so every system follows its own node; a clip that only colours or toggles moves nothing.
#[test]
fn systems_under_a_node_a_clip_moves_follow_their_nodes_all_or_none() {
    let tree = [None, Some(0), Some(1), Some(0)];
    let systems = || json!({ "systems": [{ "name": "a" }, { "name": "b" }] });
    let mut meta = systems();
    meta["anim"] = anim_with(&tree, &[(1, "euler")]);
    follow_animated_nodes(&mut meta, &[Some(2), Some(3)]);
    assert_eq!(meta["systems"][0]["followBone"], json!("#2"));
    assert_eq!(meta["systems"][1]["followBone"], json!("#3"));

    for (moved, nodes) in [
        (vec![(1, "mat"), (2, "active")], vec![Some(2), Some(3)]),
        (vec![(3, "pos")], vec![Some(2), None]),
        (vec![(1, "pos")], vec![Some(2)]),
    ] {
        let mut meta = systems();
        meta["anim"] = anim_with(&tree, &moved);
        follow_animated_nodes(&mut meta, &nodes);
        let none = meta["systems"]
            .as_array()
            .unwrap()
            .iter()
            .all(|s| s.get("followBone").is_none());
        assert!(none, "{moved:?}");
    }
    let mut meta = systems();
    follow_animated_nodes(&mut meta, &[Some(2), Some(3)]);
    assert!(meta["systems"][0].get("followBone").is_none());
}

fn burst(time: f64, count: f64, cycles: i64, interval: f64) -> Value {
    json!({ "time": time, "countCurve": constant(count), "cycleCount": cycles, "repeatInterval": interval, "probability": 1.0 })
}

fn burst_rows(b: &[Value]) -> Vec<(f64, i64)> {
    b.iter()
        .map(|b| {
            (
                (num(&b["t"]) * 1e6).round() / 1e6,
                b["count"].as_i64().unwrap(),
            )
        })
        .collect()
}

/// `ring lightning 01` bursts 1 particle 15 times 0.01 s apart; `cloud 01 (2)` repeats two bursts
/// from time 0 whose repeats meet at 0 and 0.4; a repeat past the duration waits for the next loop;
/// 0 cycles repeats until the duration ends.
#[test]
fn burst_cycles_unroll_into_bursts_inside_the_duration() {
    let ring = unroll_bursts(&[burst(0.0, 1.0, 15, 0.01)], 0.5);
    assert_eq!(ring.len(), 15);
    assert!(close(num(&ring[14]["t"]), 0.14));
    let cloud = unroll_bursts(&[burst(0.0, 1.0, 4, 0.2), burst(0.0, 1.0, 2, 0.4)], 2.0);
    assert_eq!(
        burst_rows(&cloud),
        vec![(0.0, 2), (0.2, 1), (0.4, 2), (0.6, 1)]
    );
    assert_eq!(cloud[0]["parts"], json!([1, 1]));
    assert!(cloud[1].get("parts").is_none());
    let late = unroll_bursts(&[burst(0.5, 3.0, 5, 0.3)], 1.0);
    assert_eq!(burst_rows(&late), vec![(0.5, 3), (0.8, 3)]);
    let endless = unroll_bursts(&[burst(0.1, 2.0, 0, 0.25)], 1.0);
    assert_eq!(
        burst_rows(&endless),
        vec![(0.1, 2), (0.35, 2), (0.6, 2), (0.85, 2)]
    );
    let once = unroll_bursts(&[burst(0.3, 4.0, 1, 0.0)], 1.0);
    assert_eq!(burst_rows(&once), vec![(0.3, 4)]);
}

#[test]
fn the_story_export_carries_burst_cycles_and_counts_a_burst_probability() {
    let mut o = one_effect(true);
    o.get_mut(&20).unwrap().1["EmissionModule"]["m_Bursts"] = json!([burst(0.0, 2.0, 3, 0.1)]);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(
        burst_rows(
            c.particles[0].json["emission"]["bursts"]
                .as_array()
                .unwrap()
        ),
        vec![(0.0, 2), (0.1, 2), (0.2, 2)]
    );
    assert!(unhonoured(&o, &c.particles).is_empty());
    assert!(c.particles[0].json["emission"]["bursts"][0]["draws"].is_null());
    assert!(!needs(&c.particles[0].json).contains(&"emitDraws".to_string()));
    o.get_mut(&20).unwrap().1["EmissionModule"]["m_Bursts"][0]["probability"] = json!(0.5);
    let c = collect(&o, &HashMap::new(), Options::default());
    let bursts = &c.particles[0].json["emission"]["bursts"];
    assert_eq!(bursts[2]["draws"], json!([[2.0, 2.0, 0.5]]));
    assert!(needs(&c.particles[0].json).contains(&"emitDraws".to_string()));
}

#[test]
fn a_burst_count_between_two_constants_is_drawn_at_each_firing() {
    let ranged = |lo: f64, hi: f64| {
        let mut b = burst(0.0, hi, 1, 0.0);
        b["countCurve"]["minMaxState"] = json!(3);
        b["countCurve"]["minScalar"] = json!(lo);
        b
    };
    let never = unroll_bursts(&[ranged(1.0, 0.0)], 1.0);
    assert_eq!(never[0]["draws"], json!([[0.0, 1.0, 1.0]]));
    let merged = unroll_bursts(&[ranged(8.0, 12.0), burst(0.0, 3.0, 1, 0.0)], 1.0);
    assert_eq!(merged[0]["count"], json!(15));
    assert_eq!(merged[0]["parts"], json!([12, 3]));
    assert_eq!(
        merged[0]["draws"],
        json!([[8.0, 12.0, 1.0], [3.0, 3.0, 1.0]])
    );
    assert!(
        unroll_bursts(&[burst(0.0, 3.0, 1, 0.0)], 1.0)[0]
            .get("draws")
            .is_none()
    );
}

#[test]
fn a_start_delay_between_two_constants_carries_both_ends() {
    let mut o = one_effect(true);
    o.get_mut(&20).unwrap().1["startDelay"] =
        json!({ "minMaxState": 3, "scalar": 0.5, "minScalar": 0.125 });
    let c = collect(&o, &HashMap::new(), Options::default());
    let s = &c.particles[0].json;
    assert!(close(num(&s["delay"]), 0.5));
    assert!(close(num(&s["delayMin"]), 0.125));
    assert!(needs(s).contains(&"emitDraws".to_string()));
    o.get_mut(&20).unwrap().1["startDelay"] = json!({ "minMaxState": 0, "scalar": 0.5 });
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].json.get("delayMin").is_none());
}

#[test]
fn a_random_start_delay_whose_upper_constant_is_zero_is_still_a_delay() {
    let mut o = one_effect(true);
    o.get_mut(&20).unwrap().1["startDelay"] =
        json!({ "minMaxState": 3, "scalar": 0.0, "minScalar": 0.5 });
    let c = collect(&o, &HashMap::new(), Options::default());
    let s = &c.particles[0].json;
    assert!(close(num(&s["delay"]), 0.5));
    assert!(close(num(&s["delayMin"]), 0.0));
}

#[test]
fn a_start_delay_is_exported_in_real_seconds_under_a_simulation_speed() {
    let mut o = one_effect(true);
    o.get_mut(&20).unwrap().1["startDelay"] = json!({ "minMaxState": 0, "scalar": 4.0 });
    o.get_mut(&20).unwrap().1["simulationSpeed"] = json!(0.5);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(close(num(&c.particles[0].json["delay"]), 8.0));
}

/// The root script's sub-effect delays run on the battle controller, which a story scene does not have: the systems under a listed object keep their own delay.
#[test]
fn a_sub_delay_config_on_the_root_script_delays_nothing_in_a_story() {
    let mut o = one_effect(true);
    let go = o[&20].1["m_GameObject"]["m_PathID"].as_i64().unwrap();
    let tf = *o
        .iter()
        .find(|(_, (cid, v))| *cid == 4 && v["m_GameObject"]["m_PathID"].as_i64() == Some(go))
        .unwrap()
        .0;
    o.get_mut(&20).unwrap().1["startDelay"] = json!({ "minMaxState": 0, "scalar": 0.25 });
    o.insert(
        9001,
        (
            114,
            json!({ "m_GameObject": { "m_FileID": 0, "m_PathID": go }, "_subFXDelayConfigs": [{ "transform": { "m_FileID": 0, "m_PathID": tf }, "delayTime": 0.5 }] }),
        ),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(close(num(&c.particles[0].json["delay"]), 0.25));
}

/// A clip that only scales a node above a system still moves it in Unity (a scaled parent carries
/// its offset children), so it turns follow on, with rotation; an `active` track, a Shape-scaled
/// system under a scale track and a prefab whose systems have no nodes are reported.
#[test]
fn scale_moves_follow_and_what_follow_cannot_carry_is_reported() {
    let tree = [None, Some(0), Some(1), Some(0)];
    let mut meta = json!({ "systems": [{ "name": "a" }, { "name": "b", "scalingMode": 2 }] });
    meta["anim"] = anim_with(&tree, &[(1, "scale"), (0, "active")]);
    let notes = follow_animated_nodes(&mut meta, &[Some(2), Some(3)]);
    assert_eq!(meta["systems"][0]["followBone"], json!("#2"));
    assert_eq!(meta["systems"][0]["followBoneRot"], json!(true));
    assert!(notes.active.is_empty(), "the reader honours it by node");
    assert!(
        notes.shape_scale.is_empty(),
        "b's node 3 is not under the scaled node"
    );
    assert!(!notes.lost);

    let mut meta = json!({ "systems": [{ "name": "a", "scalingMode": 2 }] });
    meta["anim"] = anim_with(&tree, &[(1, "scale")]);
    let notes = follow_animated_nodes(&mut meta, &[Some(2)]);
    assert_eq!(notes.shape_scale, vec!["a".to_string()]);

    let mut meta = json!({ "systems": [{ "name": "a" }] });
    meta["anim"] = anim_with(&tree, &[(1, "euler")]);
    let notes = follow_animated_nodes(&mut meta, &[]);
    assert!(notes.lost && meta["systems"][0].get("followBone").is_none());
    let mut u = unpacker::export::avg_effect::Unhonoured::default();
    u.add_follow("avg_x", notes);
    assert_eq!(u.follow_lost, vec!["avg_x".to_string()]);
    assert!(u.to_string().contains("follow lost 1 (avg_x)"), "{u}");
}

/// An endless burst on a tiny interval stops at the guard, not at memory.
#[test]
fn repeating_bursts_name_the_burst_each_part_repeats() {
    let cloud = [burst(0.0, 1.0, 4, 0.2), burst(0.0, 3.0, 2, 0.4)];
    let by = unroll_bursts_by_source(&cloud, 2.0);
    assert_eq!(by[0]["src"], json!([0, 1]));
    assert_eq!(by[0]["parts"], json!([1, 3]));
    assert_eq!(by[1]["src"], json!([0]));
    assert_eq!(by[2]["src"], json!([0, 1]));
    assert!(
        unroll_bursts(&cloud, 2.0)
            .iter()
            .all(|b| b.get("src").is_none())
    );
    let once = unroll_bursts_by_source(&[burst(0.3, 4.0, 1, 0.0)], 1.0);
    assert!(once[0].get("src").is_none());
}

#[test]
fn an_endless_burst_on_a_tiny_interval_stops_at_1000_repeats() {
    let b = unroll_bursts(&[burst(0.0, 1.0, 0, 1e-5)], 100.0);
    assert_eq!(b.len(), 1000);
    assert!(close(num(&b[999]["t"]), 999.0 * 1e-5));
}

fn with_material(o: &mut Objects, shader: &str, keywords: &str, floats: Value) {
    o.insert(
        30,
        (
            21,
            json!({ "m_Name": "m", "_shaderName": shader, "m_ShaderKeywords": keywords, "m_SavedProperties": { "m_Floats": floats, "m_Colors": {}, "m_TexEnvs": {} } }),
        ),
    );
    o.insert(
        31,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Materials": [pptr(30)], "m_Enabled": true, "m_UseCustomVertexStreams": true, "m_VertexStreams": [0, 1, 3, 4, 34, 38] }),
        ),
    );
}

/// The `Dissolve` programs outside the plain families double the vertex colour in the fragment, so a story
/// system carries that factor as its tint; `Dissolve Add (VertexColor Major)` reads the vertex alpha as a
/// dissolve threshold, which the runtime does not draw, so it is held.
#[test]
fn dissolve_family_story_systems_carry_their_fragment_factor() {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "_HGCUSTOMVERTEXSTREAM_ON",
        json!({}),
    );
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_Colors"]["_MainColor"] =
        json!({ "r": 1.0, "g": 0.5, "b": 0.25, "a": 0.75 });
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_Floats"]["_MainTexChannel"] = json!(3.0);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(c.particles[0].json["tint"], json!([2.0, 1.0, 0.5, 0.75]));
    assert_eq!(
        needs(&c.particles[0].json),
        vec!["dissolveChannel".to_string()]
    );

    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
        "",
        json!({}),
    );
    vertex_dissolve_material(&mut o, 30);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(c.particles[0].json["tint"], json!([2.0, 2.0, 2.0, 0.6]));
    assert_eq!(
        needs(&c.particles[0].json),
        vec!["vertexAlphaDissolve".to_string()]
    );
}

/// A GrabPass billboard and a `Dissolve(CustomData)` system reading one channel of a map are named and held; the
/// plain form and the custom-stream variant are drawn.
#[test]
fn grab_pass_and_unported_dissolve_customdata_systems_are_counted() {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Disturb/Disturb GrabPass",
        "",
        json!({}),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let u = unhonoured(&o, &c.particles);
    assert_eq!(u.grab_pass, vec!["rain".to_string()]);
    assert!(u.to_string().contains("GrabPass 1 (rain)"), "{u}");
    assert!(needs(&c.particles[0].json).contains(&"grabPassHeld".to_string()));
    let cd = "Torappu/Particles/Dissolve/Dissolve(CustomData)";
    for (kw, floats, counted) in [
        ("", json!({}), false),
        ("_HGCUSTOMVERTEXSTREAM_ON", json!({}), false),
        ("", json!({ "_MainTexChannel": 3.0 }), true),
        (
            "_HGCUSTOMVERTEXSTREAM_ON",
            json!({ "_DissolvTexChannel": 1.0 }),
            true,
        ),
    ] {
        let mut o = one_effect(true);
        with_material(&mut o, cd, kw, floats);
        let c = collect(&o, &HashMap::new(), Options::default());
        assert_eq!(
            unhonoured(&o, &c.particles).dissolve_cd.len(),
            usize::from(counted),
            "{kw}"
        );
        assert_eq!(
            needs(&c.particles[0].json).contains(&"dissolveChannel".to_string()),
            counted,
            "{kw}"
        );
    }
}

/// The story path admits the plain `Dissolve(CustomData)` particle as a Ram block of its own kind,
/// with `_MainColor` (white by default), `_DissolveIntensity`, and no mask when `_UseDissolveTex`
/// is off.
#[test]
fn a_plain_dissolve_customdata_particle_gets_a_dissolve_cd_ram_block() {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "",
        json!({ "_DissolveIntensity": 0.01, "_BorderWidth": 0.288, "_UseDissolveTex": 0.0, "_MainVSpeed": -0.08, "_DstBlend": 1.0 }),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let ram = c.particles[0].ram.as_ref().expect("ram block");
    assert_eq!(ram.json["kind"], "dissolveCd");
    assert_eq!(ram.json["mainColor"], json!([1.0, 1.0, 1.0, 1.0]));
    assert_eq!(ram.json["amount"], 0.0);
    assert_eq!(ram.json["borderWidth"], 1.0);
    assert_eq!(ram.json["mainSpeed"], json!([0.0, -0.08]));
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_Floats"]["_UseDissolveTex"] = json!(1.0);
    let c = collect(&o, &HashMap::new(), Options::default());
    let ram = c.particles[0].ram.as_ref().expect("ram block");
    assert_eq!(
        ram.json["borderWidth"], 1.0,
        "a map that does not resolve masks nothing"
    );
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_Floats"]["_MainTexChannel"] = json!(1.0);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_none());
}

/// With the stream keyword on the program adds the custom stream to both lookups, to the threshold and to the
/// border, so the block keeps its mask at a resting intensity of 0 and a live border slot is held.
#[test]
fn a_streamed_dissolve_customdata_particle_takes_the_ram_path_with_its_custom_data() {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "_HGCUSTOMVERTEXSTREAM_ON",
        json!({ "_DissolveIntensity": 0.0, "_BorderWidth": 1.5, "_UseDissolveTex": 1.0 }),
    );
    o.insert(40, (28, json!({ "m_Name": "mask" })));
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_DissolveTex"] = json!({ "m_Texture": pptr(40), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
    let custom = |border: f64| {
        json!({
            "enabled": true, "mode0": 1, "vectorComponentCount0": 4, "mode1": 1, "vectorComponentCount1": 4,
            "vector0_0": constant(0.25), "vector0_1": constant(0.0), "vector0_2": constant(0.0), "vector0_3": constant(0.0),
            "vector1_0": constant(-0.5), "vector1_1": constant(border), "vector1_2": constant(0.0), "vector1_3": constant(0.0),
        })
    };
    o.get_mut(&20).unwrap().1["CustomDataModule"] = custom(0.0);
    let c = collect(&o, &HashMap::new(), Options::default());
    let p = &c.particles[0];
    let ram = p.ram.as_ref().expect("ram block");
    assert_eq!(ram.json["kind"], "dissolveCd");
    assert_eq!(ram.json["amount"], 0.0);
    assert_eq!(
        ram.json["borderWidth"], 1.0,
        "the program clamps the border to 0..1"
    );
    assert!(
        ram.texs
            .iter()
            .any(|(k, pid, _)| *k == "dissolveTex" && pid.is_some())
    );
    assert_eq!(p.json["customData"][0]["v"], json!(0.25));
    assert_eq!(p.json["customData"][4]["v"], json!(-0.5));
    assert!(!needs(&p.json).contains(&"dissolveBorderData".to_string()));
    assert!(unhonoured(&o, &c.particles).dissolve_cd.is_empty());
    o.get_mut(&20).unwrap().1["CustomDataModule"] = custom(0.2);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(needs(&c.particles[0].json).contains(&"dissolveBorderData".to_string()));
}

/// A system whose own `GameObject` or an ancestor under the root is off in the prefab is marked
/// `restActive: false`; an inactive root alone marks nothing.
#[test]
fn systems_inactive_below_the_root_are_marked_rest_inactive() {
    use unpacker::export::avg_effect::stamp_system_activity;
    let mut o = Objects::new();
    game_object(&mut o, 1, "root", false);
    transform(&mut o, 11, 1, 0);
    game_object(&mut o, 2, "fixed", true);
    transform(&mut o, 12, 2, 11);
    game_object(&mut o, 3, "spark_ones", false);
    transform(&mut o, 13, 3, 12);
    game_object(&mut o, 4, "lizi", true);
    transform(&mut o, 14, 4, 12);
    let fresh = || json!({ "systems": [{ "name": "spark_ones" }, { "name": "lizi" }] });
    let mut meta = fresh();
    stamp_system_activity(&mut meta, &o, &[3, 4]);
    assert_eq!(meta["systems"][0]["restActive"], json!(false));
    assert!(meta["systems"][1].get("restActive").is_none());
    o.get_mut(&2).unwrap().1["m_IsActive"] = json!(false);
    let mut meta = fresh();
    stamp_system_activity(&mut meta, &o, &[3, 4]);
    assert_eq!(meta["systems"][1]["restActive"], json!(false));
    let mut meta = json!({ "systems": [{ "name": "a" }] });
    stamp_system_activity(&mut meta, &o, &[3, 4]);
    assert!(meta["systems"][0].get("restActive").is_none());
}

fn shaped_anim(nodes: Value, tracks: Value) -> Value {
    json!({ "nodes": nodes, "clips": [{ "name": "c", "length": 1.0, "loop": false, "tracks": tracks }] })
}

fn shaped_node(parent: Option<usize>, scale: [f64; 3]) -> Value {
    json!({ "name": "n", "parent": parent, "pos": [0.0, 0.0, 0.0], "rot": [0.0, 0.0, 0.0, 1.0], "scale": scale, "active": true })
}

/// Every system tied to its node carries `node`, so the reader can tell which ones an `active`
/// track turns off and on; with the nodes known an `active` track is no longer reported.
#[test]
fn systems_carry_their_node_and_an_honoured_active_track_is_not_reported() {
    let tree = [None, Some(0), Some(1), Some(0)];
    let mut meta = json!({ "systems": [{ "name": "a" }, { "name": "b" }] });
    meta["anim"] = anim_with(&tree, &[(1, "active")]);
    let notes = follow_animated_nodes(&mut meta, &[Some(2), Some(3)]);
    assert_eq!(meta["systems"][0]["node"], json!(2));
    assert_eq!(meta["systems"][1]["node"], json!(3));
    assert!(notes.active.is_empty());
    let mut meta = json!({ "systems": [{ "name": "a" }] });
    meta["anim"] = anim_with(&tree, &[(1, "active")]);
    let notes = follow_animated_nodes(&mut meta, &[None]);
    assert_eq!(notes.active, vec!["a".to_string()]);
}

/// A clip turning a node half a turn about y puts its z axis behind the plane, and a scale key
/// changing sign flips it: mirrored. Half a turn about z is a plain turn.
#[test]
fn a_node_turned_round_by_a_clip_mirrors_the_systems_under_it() {
    let nodes = json!([
        shaped_node(None, [1.0; 3]),
        shaped_node(Some(0), [1.0; 3]),
        shaped_node(Some(1), [1.0; 3])
    ]);
    let cases = [
        (
            json!([{ "node": 1, "prop": "euler", "keys": [null, [[0.0, 0.0], [1.0, 180.0]], null] }]),
            true,
        ),
        (
            json!([{ "node": 1, "prop": "scale", "keys": [[[0.0, 1.0], [1.0, -1.0]], null, null] }]),
            true,
        ),
        (
            json!([{ "node": 1, "prop": "euler", "keys": [null, null, [[0.0, 0.0], [1.0, 180.0]]] }]),
            false,
        ),
    ];
    for (tracks, mirrored) in cases {
        let mut meta = json!({ "systems": [{ "name": "ray" }] });
        meta["anim"] = shaped_anim(nodes.clone(), tracks.clone());
        let notes = follow_animated_nodes(&mut meta, &[Some(2)]);
        assert_eq!(notes.mirror.len(), usize::from(mirrored), "{tracks}");
        assert!(notes.shear.is_empty());
        assert_eq!(
            needs(&meta["systems"][0]).contains(&"clipMirror".to_string()),
            mirrored
        );
    }
}

/// An uneven parent scale over a child a clip turns off a right angle shears; an even one does not.
#[test]
fn an_uneven_parent_over_a_turning_child_is_sheared() {
    let spin =
        json!([{ "node": 2, "prop": "euler", "keys": [null, null, [[0.0, 0.0], [1.0, 45.0]]] }]);
    for (scale, sheared) in [([2.0, 1.0, 1.0], true), ([2.0, 2.0, 2.0], false)] {
        let nodes = json!([
            shaped_node(None, [1.0; 3]),
            shaped_node(Some(0), scale),
            shaped_node(Some(1), [1.0; 3])
        ]);
        let mut meta = json!({ "systems": [{ "name": "s" }] });
        meta["anim"] = shaped_anim(nodes, spin.clone());
        let notes = follow_animated_nodes(&mut meta, &[Some(2)]);
        assert_eq!(notes.shear.len(), usize::from(sheared), "{scale:?}");
        assert!(notes.mirror.is_empty());
        assert_eq!(
            needs(&meta["systems"][0]).contains(&"clipShear".to_string()),
            sheared
        );
    }
}

/// A 3D cone under a turning node whose chain is scaled unevenly is counted; a flat system is not.
#[test]
fn a_cone_under_uneven_scale_and_a_turn_is_counted() {
    let nodes = json!([
        shaped_node(None, [1.0; 3]),
        shaped_node(Some(0), [2.0, 1.0, 1.0]),
        shaped_node(Some(1), [1.0; 3])
    ]);
    let turn =
        json!([{ "node": 2, "prop": "euler", "keys": [null, [[0.0, 0.0], [1.0, 60.0]], null] }]);
    let mut meta =
        json!({ "systems": [{ "name": "cone", "shape": { "cone3d": {} } }, { "name": "flat" }] });
    meta["anim"] = shaped_anim(nodes, turn);
    let notes = follow_animated_nodes(&mut meta, &[Some(2), Some(2)]);
    assert_eq!(notes.cone_scale, vec!["cone".to_string()]);
    assert_eq!(needs(&meta["systems"][0]), vec!["coneScale".to_string()]);
    assert!(needs(&meta["systems"][1]).is_empty());
    let mut u = unpacker::export::avg_effect::Unhonoured::default();
    u.add_follow("avg_x", notes);
    assert!(
        u.to_string().contains("cone under uneven scale 1 (cone)"),
        "{u}"
    );
}

/// A mesh the `anim` block skipped for a GrabPass program is named by its prefab.
#[test]
fn a_grab_pass_mesh_is_counted_by_its_prefab() {
    let mut u = unpacker::export::avg_effect::Unhonoured::default();
    let anim = unpacker::export::avg_mesh::AnimSummary {
        skipped_shaders: vec![
            "Torappu/Particles-L2D/Disturb/Disturb GrabPass".to_string(),
            "Torappu/Other".to_string(),
        ],
        ..Default::default()
    };
    u.add_anim("avg_070_originium_01", &anim);
    assert_eq!(u.grab_pass, vec!["avg_070_originium_01 mesh".to_string()]);
}

#[test]
fn every_story_system_drops_the_dynamic_illustration_heuristics() {
    let mut meta =
        json!({ "systems": [{ "name": "lizi" }, { "name": "glow", "renderMode": "stretch" }] });
    adapt_systems(&mut meta);
    for s in meta["systems"].as_array().unwrap() {
        assert_eq!(s["storyExact"], json!(true));
        assert_eq!(s["birthSpread"], json!(true));
        assert_eq!(s["stepAge"], json!(true));
        assert_eq!(s["storyNeeds"], json!(["stepAge"]));
        assert!(s.get("stretch").is_none());
    }
}

#[test]
fn a_stretched_story_system_carries_the_unit_its_velocity_is_read_in() {
    let scales = json!({ "lengthScale": 2.0, "velocityScale": 0.5, "cameraVelocityScale": 0.0 });
    let mut meta = json!({ "systems": [
        { "name": "streak", "renderMode": "stretch", "stretch": scales },
        { "name": "dot", "renderMode": "billboard", "stretch": scales },
    ] });
    adapt_systems(&mut meta);
    let streak = &meta["systems"][0];
    assert_eq!(streak["stretch"]["unit"], json!(100.0));
    assert_eq!(streak["stretch"]["lengthScale"], json!(2.0));
    assert_eq!(streak["storyNeeds"], json!(["stepAge", "stretchEst"]));
    let dot = &meta["systems"][1];
    assert!(dot["stretch"].get("unit").is_none());
    assert_eq!(dot["storyNeeds"], json!(["stepAge"]));
}

/// A `Dissolve(CustomData)` program (threshold `_DissolveIntensity`) or a plain sprite cannot take an `_Amount` track.
#[test]
fn an_amount_track_on_a_system_that_does_not_read_it_is_counted() {
    let meta = |kinds: Value| {
        json!({
            "systems": kinds,
            "anim": { "clips": [{ "tracks": [{ "sys": [0, 1], "prop": "mat", "key": "_Amount", "at": 0, "keys": [[[0.0, 1.0]]] }] }] },
        })
    };
    let count = |m: Value| {
        let mut u = unpacker::export::avg_effect::Unhonoured::default();
        unpacker::export::avg_effect::count_unread_amount(&m, "avg_x", &mut u);
        u.material_prop
    };
    let disturb = json!({ "ram": { "kind": "disturb" } });
    assert!(count(meta(json!([disturb.clone(), disturb.clone()]))).is_empty());
    assert_eq!(
        count(meta(
            json!([disturb.clone(), { "ram": { "kind": "dissolveCd" } }])
        )),
        ["avg_x:_Amount"]
    );
    assert_eq!(count(meta(json!([disturb, {}]))), ["avg_x:_Amount"]);
}

fn pivoted(mode: i64, scale_x: f64) -> Objects {
    let mut o = one_effect(true);
    o.get_mut(&12).unwrap().1["m_LocalScale"]["x"] = json!(scale_x);
    o.insert(
        21,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Enabled": true, "m_RenderMode": mode, "m_Pivot": { "x": 0.0, "y": 0.5, "z": 0.0 } }),
        ),
    );
    o
}

/// Unity moves a billboard by +pivot x size in the quad's own frame whatever the emitter's matrix; a mesh and a
/// HorizontalBillboard place their pivot another way and are held.
#[test]
fn a_story_billboard_pivot_is_flagged_unity_and_the_cases_the_runtime_cannot_place_are_held() {
    let run = |mode: i64, scale_x: f64| {
        let o = pivoted(mode, scale_x);
        let c = collect(&o, &HashMap::new(), Options::default());
        let flagged = c.particles[0].json.get("pivotUnity") == Some(&json!(true));
        let held = needs(&c.particles[0].json).contains(&"pivotOther".to_string());
        (flagged, held, unhonoured(&o, &c.particles).pivot.len())
    };
    assert_eq!(run(0, 1.0), (true, false, 0));
    assert_eq!(run(3, 1.0), (true, false, 0));
    assert_eq!(run(0, -1.0), (true, false, 0));
    assert_eq!(run(2, 1.0), (false, true, 1));
    assert_eq!(run(4, 1.0), (false, true, 1));
    assert_eq!(run(1, 1.0), (false, false, 0));
}

/// A program that reads no custom vertex stream loses the custom curves the collector derived.
#[test]
fn a_program_without_custom_streams_drops_its_custom_curves() {
    let mut meta = json!({ "systems": [
        { "pos": [0.0, 0.0], "ram": { "kind": "dissolveCd" }, "ramDissolveCurve": [[0.0, 1.0]], "ramMainUVCurve": [[0.0, 0.0, 0.0]] },
        { "pos": [0.0, 0.0], "ram": { "kind": "disturb" }, "ramDissolveCurve": [[0.0, 1.0]] }
    ] });
    adapt_systems(&mut meta);
    assert!(meta["systems"][0].get("ramDissolveCurve").is_none());
    assert!(meta["systems"][0].get("ramMainUVCurve").is_none());
    assert!(meta["systems"][1].get("ramDissolveCurve").is_some());
}

/// `Disturb Anchor` / `Disturb Origin` particles draw on the sprite path (the Ram path would pass
/// their display texture through its dark-field drop), so each one is named.
#[test]
fn an_unsheeted_anchor_or_origin_particle_takes_the_ram_path() {
    for (shader, kind) in [
        ("Torappu/Particles/Disturb/Disturb Anchor", "anchor"),
        ("Torappu/Particles/Disturb/Disturb Origin", "origin"),
    ] {
        let mut o = one_effect(true);
        with_material(&mut o, shader, "", json!({ "_IntensityU": 0.1 }));
        with_main(&mut o);
        let c = collect(&o, &HashMap::new(), Options::default());
        let ram = c.particles[0].ram.as_ref().expect("ram block");
        assert_eq!(ram.json["kind"], kind);
        assert_eq!(
            ram.json["mainColorACtrl"].as_f64(),
            Some(if kind == "origin" { 1.0 } else { 0.0 })
        );
        assert!(ram.json.get("sheetRam").is_none(), "{shader}");
        assert!(!needs(&c.particles[0].json).contains(&"anchorRam".to_string()));
        assert!(
            unhonoured(&o, &c.particles).anchor_sprite.is_empty(),
            "{shader}"
        );
    }
}

/// The runtime unfolds the folded `_MainColor` exactly for `_MainColorACtrl` in [0, 1] and a non-negative alpha; any other material is held.
#[test]
fn an_anchor_or_origin_colour_outside_the_range_the_runtime_unfolds_is_held() {
    const ANCHOR: &str = "Torappu/Particles/Disturb/Disturb Anchor";
    const ORIGIN: &str = "Torappu/Particles/Disturb/Disturb Origin";
    for (shader, ctrl, alpha, drawn) in [
        (ANCHOR, 1.0, 0.5, true),
        (ANCHOR, 0.0, 0.5, true),
        (ANCHOR, 1.5, 0.5, false),
        (ANCHOR, -0.5, 0.5, false),
        (ANCHOR, 1.0, -0.25, false),
        (ORIGIN, 1.0, 0.5, true),
        (ORIGIN, 1.0, 0.0, true),
        (ORIGIN, 7.0, 0.5, true),
        (ORIGIN, 1.0, -0.25, false),
    ] {
        let mut o = one_effect(true);
        with_material(
            &mut o,
            shader,
            "",
            json!({ "_IntensityU": 0.1, "_MainColorACtrl": ctrl }),
        );
        with_main(&mut o);
        o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_Colors"]["_MainColor"] =
            json!({ "r": 1.0, "g": 0.5, "b": 0.25, "a": alpha });
        let c = collect(&o, &HashMap::new(), Options::default());
        let label = format!("{shader} {ctrl} {alpha}");
        assert_eq!(c.particles[0].ram.is_some(), drawn, "{label}");
        assert_eq!(
            needs(&c.particles[0].json).contains(&"anchorRam".to_string()),
            !drawn,
            "{label}"
        );
    }
}

fn with_main(o: &mut Objects) {
    o.insert(42, (28, json!({ "m_Name": "main" })));
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_MainTex"] =
        json!({ "m_Texture": pptr(42) });
}

/// The picture is `_MainTex`; without one resolved the system stays held.
#[test]
fn an_anchor_particle_without_a_resolved_main_texture_is_held() {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Disturb/Disturb Anchor",
        "",
        json!({}),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_none());
    assert!(needs(&c.particles[0].json).contains(&"anchorRam".to_string()));
}

fn anchor_dissolve(o: &mut Objects, amount: f64, bind: Value) {
    with_material(
        o,
        "Torappu/Particles/Disturb/Disturb Anchor",
        "",
        json!({ "_ToggleUseDissolve": 1.0, "_Amount": amount, "_BorderWidth": 0.3, "_IntensityU": 0.2 }),
    );
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_DissolveTex"] =
        json!({ "m_Texture": bind });
    with_main(o);
}

/// The client warps the raw UV before tiling, so an uneven dissolve-to-main tiling ratio is a per-axis influence.
#[test]
fn an_anchor_dissolve_tiled_unevenly_exports_a_per_axis_influence() {
    for (dst, xy) in [([3.0, 1.0], Some([1.0, 2.0])), ([6.0, 1.0], None)] {
        let mut o = one_effect(true);
        anchor_dissolve(&mut o, 0.5, pptr(40));
        o.insert(40, (28, json!({ "m_Name": "mask" })));
        let mat = &mut o.get_mut(&30).unwrap().1["m_SavedProperties"];
        mat["m_Floats"]["_IntensityV"] = json!(0.1);
        mat["m_TexEnvs"]["_MainTex"]["m_Scale"] = json!({ "x": 3.0, "y": 0.5 });
        mat["m_TexEnvs"]["_DissolveTex"]["m_Scale"] = json!({ "x": dst[0], "y": dst[1] });
        let c = collect(&o, &HashMap::new(), Options::default());
        let ram = c.particles[0].ram.as_ref().expect("ram block");
        assert_eq!(ram.json["disturbInfluenceDissolveUV"], json!(dst[0] / 3.0));
        match xy {
            Some(v) => assert_eq!(ram.json["disturbInfluenceDissolveUVxy"], json!(v)),
            None => assert!(ram.json.get("disturbInfluenceDissolveUVxy").is_none()),
        }
        let mut meta = json!({ "systems": [{ "pos": [0.0, 0.0], "ram": ram.json.clone() }] });
        adapt_systems(&mut meta);
        assert_eq!(
            needs(&meta["systems"][0]).contains(&"dissolveXY".to_string()),
            xy.is_some()
        );
    }
}

/// Every story system carries its head material's render queue; unset (-1) is the Transparent 3000.
#[test]
fn a_story_system_carries_its_render_queue() {
    for (queue, want) in [(None, 3000), (Some(-1), 3000), (Some(3100), 3100)] {
        let mut o = one_effect(true);
        with_material(
            &mut o,
            "Torappu/Particles/Disturb/Disturb Anchor",
            "",
            json!({}),
        );
        with_main(&mut o);
        if let Some(q) = queue {
            o.get_mut(&30).unwrap().1["m_CustomRenderQueue"] = json!(q);
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        assert_eq!(c.particles[0].json["renderQueue"], json!(want));
    }
}

/// At `_Amount` 0 the client's `roundEven(0.5)` is 0 and the mask is identically 1, where the port's
/// `floor(T + 1)` would cut it; the export drops the mask so both draw the unmasked picture.
#[test]
fn an_anchor_dissolve_at_amount_zero_exports_no_mask() {
    for (amount, masked) in [(0.0, false), (0.3, true)] {
        let mut o = one_effect(true);
        anchor_dissolve(&mut o, amount, pptr(40));
        o.insert(40, (28, json!({ "m_Name": "mask" })));
        let c = collect(&o, &HashMap::new(), Options::default());
        let ram = c.particles[0].ram.as_ref().expect("ram block");
        let has = ram
            .texs
            .iter()
            .any(|t| t.0 == "dissolveTex" && t.1.is_some());
        assert_eq!(has, masked, "amount {amount}");
        let game_at =
            |d: f64| ((0.3 * (1.0 - round_even(amount + 0.5)) + d - amount) / 0.3).clamp(0.0, 1.0);
        let t = ram.json["amount"].as_f64().unwrap();
        let bw = ram.json["borderWidth"].as_f64().unwrap().max(1e-4);
        for d in [0.0, 0.2, 0.5, 1.0] {
            let dd = if has { d } else { 1.0 };
            let port = ((bw * (1.0 - (t + 1.0).floor()) + dd - t) / bw).clamp(0.0, 1.0);
            assert!(
                (game_at(d) - port).abs() < 1e-12,
                "amount {amount} mask {d}"
            );
        }
    }
}

#[test]
fn an_anchor_dissolve_bound_to_an_unresolved_mask_is_held() {
    let mut o = one_effect(true);
    anchor_dissolve(&mut o, 0.3, json!({ "m_FileID": 3, "m_PathID": 41 }));
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_none());
    assert!(needs(&c.particles[0].json).contains(&"anchorRam".to_string()));
}

fn needs(c: &Value) -> Vec<String> {
    c["storyNeeds"]
        .as_array()
        .map(|a| {
            a.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

/// A disturb map bound to a texture the bundle set cannot resolve warps the client's picture and not
/// the port's, so the system is held.
#[test]
fn an_anchor_particle_with_an_unresolved_disturb_map_is_listed_under_its_runtime_need() {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Disturb/Disturb Anchor",
        "",
        json!({}),
    );
    o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_DisturTex"] =
        json!({ "m_Texture": { "m_FileID": 4, "m_PathID": 77 } });
    with_main(&mut o);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(needs(&c.particles[0].json).contains(&"anchorRam".to_string()));
    let mut u = unhonoured(&o, &c.particles);
    assert!(u.split()[0].is_empty());
    count_needs(&json!({ "systems": [c.particles[0].json] }), &mut u);
    assert_eq!(u.needs["anchorRam"], vec!["rain".to_string()]);
    assert!(
        u.to_string()
            .contains("needs runtime feature anchorRam (1 systems: rain)"),
        "{u}"
    );
}

fn trail_materials(o: &mut Objects, head: &str, trail: &str, trail_on: bool) {
    with_material(o, head, "", json!({}));
    o.insert(
        32,
        (
            21,
            json!({ "m_Name": "t", "_shaderName": trail, "m_ShaderKeywords": "", "m_SavedProperties": { "m_Floats": {}, "m_Colors": {}, "m_TexEnvs": {} } }),
        ),
    );
    o.get_mut(&31).unwrap().1["m_Materials"] = json!([pptr(30), pptr(32)]);
    o.get_mut(&20).unwrap().1["TrailModule"] =
        json!({ "enabled": trail_on, "mode": 1, "ratio": 1.0 });
}

/// Unity draws the head with the first material and the trail with the second: a Ram-family trail
/// material is not the head's Ram block, and the runtime's trails cannot run it, so the system is held.
#[test]
fn a_ram_family_trail_material_is_held_and_never_becomes_the_heads_ram_block() {
    let disturb = "Torappu/Particles/Disturb/Disturb(CustomData)";
    let mut o = one_effect(true);
    trail_materials(&mut o, "Torappu/Particles/Additive", disturb, true);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_none());
    assert!(needs(&c.particles[0].json).contains(&"ramTrail".to_string()));
    let mut u = unhonoured(&o, &c.particles);
    assert_eq!(u.ram_trail, vec!["rain".to_string()]);
    assert!(u.split()[0].is_empty());
    count_needs(&json!({ "systems": [c.particles[0].json] }), &mut u);
    assert_eq!(u.needs["ramTrail"], vec!["rain".to_string()]);
    assert!(!u.to_string().contains("left out"), "{u}");

    let mut o = one_effect(true);
    trail_materials(&mut o, "Torappu/Particles/Additive", disturb, false);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_none());
    assert!(needs(&c.particles[0].json).is_empty());
    assert!(unhonoured(&o, &c.particles).ram_trail.is_empty());

    let mut o = one_effect(true);
    trail_materials(&mut o, disturb, disturb, true);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(
        c.particles[0].ram.as_ref().expect("head ram").json["kind"],
        "plainDisturb"
    );
    assert!(needs(&c.particles[0].json).contains(&"ramTrail".to_string()));

    let mut o = one_effect(true);
    trail_materials(&mut o, disturb, "Torappu/Particles/Additive", true);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_some());
    assert!(!needs(&c.particles[0].json).contains(&"ramTrail".to_string()));
}

/// The trail material's own Ram block is carried for the trail route, with the module's texture mode
/// and the px length of one trail unit.
#[test]
fn a_ram_family_trail_carries_the_trail_materials_block_texture_mode_and_unit() {
    let disturb = "Torappu/Particles/Disturb/Disturb(CustomData)";
    let mut o = one_effect(true);
    trail_materials(&mut o, "Torappu/Particles/Additive", disturb, true);
    o.get_mut(&32).unwrap().1["m_SavedProperties"]["m_Colors"]["_MainColor"] =
        json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 0.784 });
    o.get_mut(&20).unwrap().1["TrailModule"]["textureMode"] = json!(1);
    let c = collect(&o, &HashMap::new(), Options::default());
    let p = &c.particles[0];
    let tr = p.trail_ram.as_ref().expect("trail ram block");
    assert_eq!(tr.json["kind"], "plainDisturb");
    assert!(close(num(&tr.json["mainColor"][3]), 0.784));
    assert_eq!(p.json["trail"]["textureMode"], json!(1));
    assert!(
        close(num(&p.json["trail"]["unitPx"]), 100.0),
        "{}",
        p.json["trail"]["unitPx"]
    );
    assert_eq!(
        needs(&p.json),
        vec![
            "ramTrail".to_string(),
            "trailJoints".to_string(),
            "arrayOrder".to_string()
        ]
    );

    let mut o = one_effect(true);
    trail_materials(
        &mut o,
        "Torappu/Particles/Additive",
        "Torappu/Particles/Additive",
        true,
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].trail_ram.is_none());
    assert_eq!(c.particles[0].json["trail"]["textureMode"], json!(0));
}

/// What the trail route cannot supply keeps the system held under its own name.
#[test]
fn a_ram_trail_the_route_cannot_draw_exactly_names_the_gap() {
    let disturb = "Torappu/Particles/Disturb/Disturb(CustomData)";
    type Edit = fn(&mut Objects);
    let cases: [(&str, Edit); 5] = [
        ("trailCustomStream", |o| {
            o.get_mut(&32).unwrap().1["m_ShaderKeywords"] = json!("_HGCUSTOMVERTEXSTREAM_ON")
        }),
        ("trailChannel", |o| {
            o.get_mut(&32).unwrap().1["m_SavedProperties"]["m_Floats"]["_MainTexChannel"] =
                json!(3.0)
        }),
        ("trailOutlive", |o| {
            o.get_mut(&20).unwrap().1["TrailModule"]["dieWithParticles"] = json!(false)
        }),
        ("trailSizeLifetime", |o| {
            o.get_mut(&20).unwrap().1["TrailModule"]["sizeAffectsLifetime"] = json!(true)
        }),
        ("ribbonAttach", |o| {
            o.get_mut(&20).unwrap().1["TrailModule"]["attachRibbonsToTransform"] = json!(true)
        }),
    ];
    for (gap, edit) in cases {
        let mut o = one_effect(true);
        trail_materials(&mut o, "Torappu/Particles/Additive", disturb, true);
        edit(&mut o);
        let n = needs(&collect(&o, &HashMap::new(), Options::default()).particles[0].json);
        assert!(
            n.contains(&"ramTrail".to_string()) && n.contains(&gap.to_string()),
            "{gap}: {n:?}"
        );
    }
}

/// A trail module switch no route plays is named on a plain trail as on a Ram one.
#[test]
fn a_plain_trail_whose_size_scales_its_lifetime_is_held_by_name() {
    let plain = "Torappu/Particles/Additive";
    for (on, held) in [(false, false), (true, true)] {
        let mut o = one_effect(true);
        trail_materials(&mut o, plain, plain, true);
        o.get_mut(&20).unwrap().1["TrailModule"]["sizeAffectsLifetime"] = json!(on);
        let n = needs(&collect(&o, &HashMap::new(), Options::default()).particles[0].json);
        assert_eq!(n.contains(&"trailSizeLifetime".to_string()), held, "{n:?}");
        assert!(!n.contains(&"ramTrail".to_string()));
    }
}

fn two_key_gradient(from: [f64; 4], to: [f64; 4]) -> Value {
    let key = |c: [f64; 4]| json!({ "r": c[0], "g": c[1], "b": c[2], "a": c[3] });
    json!({
        "key0": key(from), "key1": key(to),
        "ctime0": 0, "ctime1": 65535, "atime0": 0, "atime1": 65535,
        "m_Mode": 0, "m_NumColorKeys": 2, "m_NumAlphaKeys": 2,
    })
}

/// Colour over Lifetime between two gradients carries both; a Random Color start colour is marked for a draw per particle.
#[test]
fn two_gradients_and_a_random_start_colour_keep_what_each_particle_draws() {
    let mut o = one_effect(true);
    let ps = &mut o.get_mut(&20).unwrap().1;
    ps["ColorModule"] = json!({ "enabled": true, "gradient": {
        "minMaxState": 3,
        "maxGradient": two_key_gradient([1.0, 1.0, 1.0, 1.0], [1.0, 0.0, 0.0, 0.0]),
        "minGradient": two_key_gradient([0.0, 0.0, 1.0, 0.5], [0.0, 1.0, 0.0, 0.25]),
    } });
    ps["InitialModule"]["startColor"] = json!({
        "minMaxState": 4,
        "maxGradient": two_key_gradient([1.0, 0.0, 0.0, 1.0], [0.0, 0.0, 1.0, 1.0]),
    });
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    let low = j["colorOverLife"]["stopsMin"]
        .as_array()
        .expect("lower gradient");
    let high = j["colorOverLife"]["stops"]
        .as_array()
        .expect("upper gradient");
    assert_eq!(low.len(), high.len());
    assert!(close(num(&low[0]["b"]), 1.0) && close(num(&low[0]["a"]), 0.5));
    assert!(close(num(&high[0]["g"]), 1.0) && close(num(&high[0]["a"]), 1.0));
    assert_eq!(j["startColor"]["pick"], json!(true));
    let n = needs(j);
    assert!(
        n.contains(&"colorTwoGradients".to_string()) && n.contains(&"startColorRandom".to_string())
    );

    let mut o = one_effect(true);
    let ps = &mut o.get_mut(&20).unwrap().1;
    ps["ColorModule"] = json!({ "enabled": true, "gradient": {
        "minMaxState": 1,
        "maxGradient": two_key_gradient([1.0, 1.0, 1.0, 1.0], [1.0, 0.0, 0.0, 0.0]),
    } });
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    assert!(j["colorOverLife"]["stopsMin"].is_null() && j["startColor"]["pick"].is_null());
    assert!(
        !needs(j)
            .iter()
            .any(|n| n == "colorTwoGradients" || n == "startColorRandom")
    );
}

/// Size Affects Lifetime carries the px one unit of start size became; a size module keeps the system held.
#[test]
fn a_trail_whose_size_scales_its_lifetime_carries_the_size_unit_or_a_hold() {
    let plain = "Torappu/Particles/Additive";
    let mut o = one_effect(true);
    trail_materials(&mut o, plain, plain, true);
    o.get_mut(&20).unwrap().1["TrailModule"]["sizeAffectsLifetime"] = json!(true);
    o.get_mut(&20).unwrap().1["InitialModule"]["startSize"] =
        json!({ "minMaxState": 3, "scalar": 0.2, "minScalar": 0.1 });
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    assert!(close(num(&j["trail"]["sizeUnits"]), 0.2));
    assert!(!needs(j).contains(&"trailSizeLive".to_string()));
    let mut meta = json!({ "systems": [j.clone()] });
    meta["systems"][0]["startSize"] = json!({ "mode": "range", "min": 9.0, "max": 18.0 });
    trail_size_px(&mut meta);
    let t = &meta["systems"][0]["trail"];
    assert!(close(num(&t["sizeLifetime"]), 90.0), "{t}");
    assert!(t["sizeUnits"].is_null());

    o.get_mut(&20).unwrap().1["SizeModule"] = json!({ "enabled": true });
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    assert!(j["trail"]["sizeUnits"].is_null());
    assert!(needs(j).contains(&"trailSizeLive".to_string()));

    let mut o = one_effect(true);
    trail_materials(&mut o, plain, plain, true);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].json["trail"]["sizeUnits"].is_null());
}

/// A trail lifetime between two constants keeps both ends; a constant stays a number; a curve is held.
#[test]
fn a_trail_lifetime_between_two_constants_keeps_both_ends() {
    let plain = "Torappu/Particles/Additive";
    let trail = |lifetime: Value| {
        let mut o = one_effect(true);
        trail_materials(&mut o, plain, plain, true);
        o.get_mut(&20).unwrap().1["TrailModule"]["lifetime"] = lifetime;
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let two = trail(json!({ "minMaxState": 3, "minScalar": 0.1, "scalar": 0.58 }));
    assert_eq!(
        two["trail"]["lifetime"],
        json!({ "mode": "range", "min": 0.1, "max": 0.58 })
    );
    assert!(!needs(&two).contains(&"trailLifetimeCurve".to_string()));
    let one = trail(json!({ "minMaxState": 0, "scalar": 0.58 }));
    assert_eq!(one["trail"]["lifetime"], json!(0.58));
    let curve = trail(json!({ "minMaxState": 1, "scalar": 1.0, "maxCurve": { "m_Curve": [] } }));
    assert!(needs(&curve).contains(&"trailLifetimeCurve".to_string()));
}

/// Per-segment texture modes and a trail that outlives its particle are named for every story trail, Ram or plain.
#[test]
fn segment_texture_modes_and_outliving_trails_carry_their_needs() {
    for (mode, held) in [(0, false), (1, false), (2, true), (3, true)] {
        let mut o = one_effect(true);
        trail_materials(
            &mut o,
            "Torappu/Particles/Additive",
            "Torappu/Particles/Additive",
            true,
        );
        o.get_mut(&20).unwrap().1["TrailModule"]["textureMode"] = json!(mode);
        let n = needs(&collect(&o, &HashMap::new(), Options::default()).particles[0].json);
        assert_eq!(n.contains(&"trailSegmentUV".to_string()), held, "{mode}");
    }
    let mut o = one_effect(true);
    trail_materials(
        &mut o,
        "Torappu/Particles/Additive",
        "Torappu/Particles/Additive",
        true,
    );
    o.get_mut(&20).unwrap().1["TrailModule"]["dieWithParticles"] = json!(false);
    let n = needs(&collect(&o, &HashMap::new(), Options::default()).particles[0].json);
    assert_eq!(
        n,
        vec![
            "trailOutlive".to_string(),
            "trailColor".to_string(),
            "trailJoints".to_string(),
            "arrayOrder".to_string()
        ]
    );
}

/// A trail not sized by its particle is `widthOverTrail` trail units wide, which the runtime draws
/// once it lists `trailUnitWidth`.
#[test]
fn a_trail_not_sized_by_its_particle_needs_the_unit_width() {
    let mut o = one_effect(true);
    trail_materials(
        &mut o,
        "Torappu/Particles/Additive",
        "Torappu/Particles/Additive",
        true,
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(
        needs(&c.particles[0].json),
        vec![
            "trailColor".to_string(),
            "trailJoints".to_string(),
            "arrayOrder".to_string()
        ]
    );
    o.get_mut(&20).unwrap().1["TrailModule"]["sizeAffectsWidth"] = json!(false);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(
        needs(&c.particles[0].json),
        vec![
            "trailUnitWidth".to_string(),
            "trailColor".to_string(),
            "trailJoints".to_string(),
            "arrayOrder".to_string()
        ]
    );
}

fn sheet(o: &mut Objects, tiles: [i64; 2], render_mode: i64) {
    o.get_mut(&20).unwrap().1["UVModule"] =
        json!({ "enabled": true, "tilesX": tiles[0], "tilesY": tiles[1], "cycles": 1.0 });
    o.get_mut(&31).unwrap().1["m_RenderMode"] = json!(render_mode);
}

/// A sheeted billboard `Disturb Anchor` / `Disturb Origin` particle takes the Ram path with its
/// flipbook in Unity's bottom-up cell (`sheetRam`), and so does a sheeted `Dissolve(CustomData)`
/// one; an unsheeted or stretched anchor stays a counted sprite.
#[test]
fn a_sheeted_anchor_origin_or_dissolve_billboard_takes_the_ram_sheet_path() {
    for (shader, kind) in [
        ("Torappu/Particles/Disturb/Disturb Anchor", "anchor"),
        ("Torappu/Particles/Disturb/Disturb Origin", "origin"),
        (
            "Torappu/Particles/Dissolve/Dissolve(CustomData)",
            "dissolveCd",
        ),
        ("Torappu/Particles/Ram/Ram Disturb", "disturb"),
    ] {
        let mut o = one_effect(true);
        with_material(&mut o, shader, "", json!({ "_IntensityU": 0.1 }));
        with_main(&mut o);
        sheet(&mut o, [2, 2], 0);
        let c = collect(&o, &HashMap::new(), Options::default());
        let ram = c.particles[0].ram.as_ref().expect("ram block");
        assert_eq!(ram.json["kind"], kind);
        assert_eq!(ram.json["sheetRam"], true, "{shader}");
        assert!(unhonoured(&o, &c.particles).anchor_sprite.is_empty());
        sheet(&mut o, [1, 1], 0);
        let c = collect(&o, &HashMap::new(), Options::default());
        assert!(
            c.particles[0]
                .ram
                .as_ref()
                .is_none_or(|r| r.json.get("sheetRam").is_none()),
            "{shader}"
        );
    }
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Disturb/Disturb Anchor",
        "",
        json!({}),
    );
    sheet(&mut o, [2, 2], 1);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].ram.is_none());
    assert_eq!(unhonoured(&o, &c.particles).anchor_sprite.len(), 1);
}

/// GLSL `roundEven`, as the game's `Dissolve(CustomData)` edge uses it.
fn round_even(x: f64) -> f64 {
    let f = x.floor();
    let d = x - f;
    let up = d > 0.5 || (d == 0.5 && f.rem_euclid(2.0) != 0.0);
    if up { f + 1.0 } else { f }
}

/// The game's mask (`p_dissolve_cd.txt:104-110`) against what the runtime's Ram fragment computes
/// from the exported block (`sw = 1 - floor(T + 1)`, `bw = max(bw, 1e-4)`, an unbound map reading
/// 1), over intensities at and around every rounding tie and over mask values.
#[test]
fn the_dissolve_cd_export_draws_the_games_mask_at_every_intensity() {
    let bw = 0.5;
    for i in [
        0.0, 0.25, 0.5, 0.75, 1.0, 1.5, 2.0, 2.5, 3.0, -0.5, -1.0, -2.0,
    ] {
        let mut o = one_effect(true);
        with_material(
            &mut o,
            "Torappu/Particles/Dissolve/Dissolve(CustomData)",
            "",
            json!({ "_DissolveIntensity": i, "_BorderWidth": bw, "_UseDissolveTex": 1.0 }),
        );
        o.insert(40, (28, json!({ "m_Name": "mask" })));
        o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_DissolveTex"] =
            json!({ "m_Texture": pptr(40) });
        let c = collect(&o, &HashMap::new(), Options::default());
        let ram = &c.particles[0].ram.as_ref().expect("ram block");
        let masked = ram
            .texs
            .iter()
            .any(|t| t.0 == "dissolveTex" && t.1.is_some());
        let t = ram.json["amount"].as_f64().unwrap();
        let rbw = ram.json["borderWidth"].as_f64().unwrap().max(1e-4);
        for d in [0.0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.9, 1.0] {
            let game = ((d - i + bw * (1.0 - round_even(i + 0.5))) / bw).clamp(0.0, 1.0);
            let dd = if masked { d } else { 1.0 };
            let port = ((rbw * (1.0 - (t + 1.0).floor()) + dd - t) / rbw).clamp(0.0, 1.0);
            assert!(
                (game - port).abs() < 1e-12,
                "I {i} mask {d}: game {game} port {port}"
            );
        }
    }
}

/// `playOnAwake` off is written so the reader never plays the system; on (the corpus' only value)
/// writes nothing.
#[test]
fn a_system_with_play_on_awake_off_says_so() {
    let mut o = one_effect(true);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].json.get("playOnAwake").is_none());
    o.get_mut(&20).unwrap().1["playOnAwake"] = json!(false);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(c.particles[0].json["playOnAwake"], json!(false));
}

/// The never-drawn rule matches the reader's `gateSplit`: an inactive node no track switches on
/// below the root, `playOnAwake` off, or `restActive: false` where no clip switches anything;
/// such systems leave every other counter and are listed under their own heading.
#[test]
fn never_drawn_systems_are_the_ones_the_reader_never_creates() {
    use unpacker::export::avg_effect::never_drawn;
    let node = |parent: Option<usize>, active: bool| json!({ "name": "n", "parent": parent, "active": active });
    let anim = json!({
        "nodes": [node(None, false), node(Some(0), true), node(Some(1), false), node(Some(1), false)],
        "clips": [{ "name": "c", "length": 1.0, "loop": false, "tracks": [{ "node": 3, "prop": "active", "keys": [[[0.0, 0.0], [0.5, 1.0]]] }] }],
    });
    let meta = json!({ "anim": anim, "systems": [
        { "name": "on", "node": 1 },
        { "name": "dead", "node": 2, "restActive": false },
        { "name": "woken", "node": 3, "restActive": false },
        { "name": "sleeper", "node": 1, "playOnAwake": false },
    ] });
    assert_eq!(
        never_drawn(&meta),
        vec!["dead".to_string(), "sleeper".to_string()]
    );
    let woken_by = |keys: Value, segs: Value| {
        let mut m = meta.clone();
        m["anim"]["clips"][0]["tracks"][0]["keys"] = json!([keys]);
        m["anim"]["clips"][0]["tracks"][0]["segs"] = json!([segs]);
        !never_drawn(&m).iter().any(|n| n == "woken")
    };
    let flat_zero = json!([[0.0, 0.0, 0.0, 0.0, 0.0]]);
    assert!(!woken_by(json!([[0.0, 0.0]]), flat_zero.clone()));
    assert!(woken_by(json!([[0.0, 0.0], [0.5, 0.0005]]), flat_zero));
    assert!(woken_by(
        json!([[0.0, 0.0]]),
        json!([[0.0, 0.0, 0.0, 0.5, 0.0]])
    ));
    let bare =
        json!({ "systems": [{ "name": "a" }, { "name": "smoke_old", "restActive": false }] });
    assert_eq!(never_drawn(&bare), vec!["smoke_old".to_string()]);
    let mut u = unpacker::export::avg_effect::Unhonoured {
        anchor_sprite: vec!["smoke_old".to_string(), "fire".to_string()],
        ..Default::default()
    };
    u.add_never_drawn(never_drawn(&bare), false);
    assert_eq!(u.anchor_sprite, vec!["fire".to_string()]);
    assert!(u.to_string().contains("never drawn 1 (smoke_old)"), "{u}");
    u.add_never_drawn(vec!["x".to_string()], true);
    assert_eq!(u.never_drawn_unresolved, vec!["x".to_string()]);
}

/// A need is not a leaving-out: a runtime that lists it draws the system, so the summary names the need with its count.
#[test]
fn the_summary_lists_runtime_needs_apart_from_what_the_exporter_leaves_out() {
    let meta = json!({ "systems": [
        { "name": "bolt", "storyNeeds": ["ramTrail", "hdrTint"] },
        { "name": "spark", "storyNeeds": ["ramTrail", "trailOutlive"] },
        { "name": "ghost", "storyNeeds": ["anchorRam"] },
        { "name": "plain" },
    ] });
    let mut u = unpacker::export::avg_effect::Unhonoured::default();
    count_needs(&meta, &mut u);
    u.add_never_drawn(vec!["ghost".to_string()], false);
    assert_eq!(
        u.to_string(),
        "left out by the exporter: never drawn 1 (ghost) | needs runtime feature hdrTint (1 systems: bolt) | needs runtime feature ramTrail (2 systems: bolt, spark) | needs runtime feature trailOutlive (1 systems: spark)"
    );
}

/// Once a difference is a hold on a system it is no longer listed as drawn; one that names no held system stays.
#[test]
fn a_held_difference_leaves_the_drawn_list_and_an_unheld_one_stays() {
    let mut u = unpacker::export::avg_effect::Unhonoured {
        sort_distance: vec!["dust".to_string(), "stray".to_string()],
        mirror: vec!["ray".to_string()],
        follow_lost: vec!["avg_x".to_string()],
        grab_pass: vec!["avg_x mesh".to_string()],
        ..Default::default()
    };
    let meta = json!({ "systems": [
        { "name": "dust", "storyNeeds": ["sortDistance", "followLost"] },
        { "name": "ray", "storyNeeds": ["clipMirror", "followLost"] },
        { "name": "stray", "storyNeeds": [] },
    ] });
    u.drop_held(&meta, "avg_x");
    assert_eq!(u.sort_distance, vec!["stray".to_string()]);
    assert!(u.mirror.is_empty() && u.follow_lost.is_empty());
    let [gone, drawn] = u.split();
    assert_eq!(gone, vec![("GrabPass", vec!["avg_x mesh".to_string()])]);
    assert_eq!(
        drawn,
        vec![("sortMode Distance", vec!["stray".to_string()])]
    );
}

/// A clip that animates a material property no track carries holds the systems on that node and leaves a mesh there undrawn.
#[test]
fn a_dropped_material_track_holds_its_systems_and_its_mesh() {
    use unpacker::export::avg_effect::{Unhonoured, hold_material_tracks};
    let mut meta = json!({
        "systems": [{ "name": "dot" }, { "name": "other" }, { "name": "plain", "ram": null }],
        "anim": {
            "meshes": [{ "name": "flow", "node": 4 }, { "name": "still", "node": 5 }],
            "clips": [{ "tracks": [{ "key": "_Amount", "sys": [2], "keys": [] }] }],
        },
    });
    let mut u = Unhonoured {
        material_prop: vec!["avg_x:_MainTex_ST".to_string(), "avg_x:?1".to_string()],
        ..Default::default()
    };
    let targets = vec![
        ("_MainTex_ST".to_string(), 7, 70),
        ("?1".to_string(), 4, 40),
    ];
    hold_material_tracks(&mut meta, "avg_x", &[70, 71, 72], &targets, &mut u);
    assert_eq!(
        needs(&meta["systems"][0]),
        vec!["materialTrack".to_string()]
    );
    assert!(needs(&meta["systems"][1]).is_empty());
    assert_eq!(
        needs(&meta["systems"][2]),
        vec!["materialTrack".to_string()],
        "an `_Amount` track on a system that does not read it"
    );
    assert_eq!(meta["anim"]["meshes"][0]["held"], json!("materialTrack"));
    assert!(meta["anim"]["meshes"][1].get("held").is_none());
    assert!(u.material_prop.is_empty());
}

#[test]
fn the_summary_splits_what_is_left_out_from_what_is_drawn_with_a_stated_difference() {
    let u = unpacker::export::avg_effect::Unhonoured {
        never_drawn: vec!["sleeper".to_string()],
        grab_pass: vec!["niuqu".to_string(), "fx mesh".to_string()],
        pivot: vec!["glow".to_string()],
        sort_distance: vec!["dust".to_string()],
        ..Default::default()
    };
    let [gone, drawn] = u.split();
    assert_eq!(
        gone,
        vec![
            ("GrabPass", vec!["fx mesh".to_string()]),
            ("never drawn", vec!["sleeper".to_string()])
        ]
    );
    assert_eq!(
        drawn,
        vec![
            ("sortMode Distance", vec!["dust".to_string()]),
            ("GrabPass", vec!["niuqu".to_string()]),
            ("pivot", vec!["glow".to_string()])
        ]
    );
    assert_eq!(
        u.to_string(),
        "left out by the exporter: GrabPass 1 (fx mesh); never drawn 1 (sleeper) | drawn with a stated difference: sortMode Distance 1 (dust); GrabPass 1 (niuqu); pivot 1 (glow)"
    );
}

/// A prefab with no particle system, post process or animator still gets its header: the client
/// loads it and its `[bgeffect]` callback removes the layer's effect, so the reader must tell it
/// apart from a name no bundle has.
#[test]
fn a_prefab_with_nothing_to_draw_still_writes_its_header() {
    let mut o = Objects::new();
    game_object(&mut o, 1, "AVG_empty_01", true);
    transform(&mut o, 11, 1, 0);
    let out = std::env::temp_dir().join(format!("avg_empty_{}", std::process::id()));
    let rel = Path::new("spine/avg/effects/background/avg_empty_01");
    let s = unpacker::export::avg_effect::export_effect(
        &o,
        &HashMap::new(),
        &out,
        rel,
        Options::default(),
    );
    assert_eq!(s.files, 1);
    let meta: Value = serde_json::from_slice(
        &std::fs::read(out.join(rel).join("avg_empty_01[particles].json")).expect("header"),
    )
    .unwrap();
    assert_eq!(meta["systems"], json!([]));
    assert!(meta.get("anim").is_none());
    assert!(out.join(rel).join("avg_empty_01[client].json").exists());
    let _ = std::fs::remove_dir_all(&out);
}

/// A bundle that never parses still names its prefab by path, and a battle bundle by its container, so the
/// reader can tell a prefab the client has from one it lacks.
#[test]
fn a_bundle_is_marked_before_any_object_is_read() {
    let out = std::env::temp_dir().join(format!("avg_marks_{}", std::process::id()));
    let bg = Path::new("dl/avg/effects/background/avg_rain_02.ab");
    assert_eq!(
        unpacker::export::avg_effect::mark_client_bundle(&out, bg, &[]),
        1
    );
    assert!(
        out.join("spine/avg/effects/background/avg_rain_02/avg_rain_02[client].json")
            .exists()
    );
    let fx = Path::new("dl/avg/fx/avg_battle_01.ab");
    let container = [
        "assets/torappu/dynamicassets/avg/fx/AVG_Spark_01.prefab".to_string(),
        "assets/torappu/dynamicassets/avg/fx/tex.png".to_string(),
    ];
    assert_eq!(
        unpacker::export::avg_effect::mark_client_bundle(&out, fx, &container),
        1
    );
    assert!(
        out.join("spine/avg/effects/fx/avg_spark_01/avg_spark_01[client].json")
            .exists()
    );
    assert_eq!(
        unpacker::export::avg_effect::mark_client_bundle(
            &out,
            Path::new("dl/chararts/char_002.ab"),
            &container
        ),
        0
    );
    let _ = std::fs::remove_dir_all(&out);
}

fn per_particle_trail(o: &mut Objects, trail_shader: &str) {
    trail_materials(o, "Torappu/Particles/Additive", trail_shader, true);
    o.get_mut(&20).unwrap().1["TrailModule"]["mode"] = json!(0);
}

/// A non-Ram story trail draws its own material: the float colour with the program's x2 folded in and the `_MainTex` tiling.
#[test]
fn a_plain_story_trail_carries_its_material_colour() {
    for shader in [
        "Torappu/Particles/AlphaBlend",
        "Torappu/Particles/Additive",
        "Torappu/Particles-L2D/AlphaBlend",
    ] {
        let mut o = one_effect(true);
        per_particle_trail(&mut o, shader);
        o.get_mut(&32).unwrap().1["m_SavedProperties"]["m_Colors"]["_TintColor"] =
            json!({ "r": 0.6, "g": 0.5, "b": 0.25, "a": 0.4 });
        let c = collect(&o, &HashMap::new(), Options::default());
        let t = &c.particles[0].json["trail"];
        assert_eq!(t["tint"], json!([1.2, 1.0, 0.5, 0.8]), "{shader}");
        assert_eq!(t["mainST"], json!([1.0, 1.0, 0.0, 0.0]), "{shader}");
        assert!(t["vertexDissolve"].is_null(), "{shader}");
        assert_eq!(
            needs(&c.particles[0].json),
            vec!["trailColor".to_string(), "trailJoints".to_string()],
            "{shader}"
        );
        assert!(c.particles[0].story_texs.is_empty());
    }
}

/// A trail material the trail program cannot express (an unknown family, a channel selector, a `_MainTex` in an unstaged bundle) is held.
#[test]
fn a_story_trail_material_outside_the_program_is_held() {
    let missing = json!({ "m_TexEnvs": { "_MainTex": { "m_Texture": pptr(999), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } } } });
    for (shader, edit) in [
        ("Torappu/Particles/Distort/Heat", json!({})),
        (
            "Torappu/Particles/Additive",
            json!({ "m_Floats": { "_MainTexChannel": 3.0 } }),
        ),
        ("Torappu/Particles/Additive", missing),
    ] {
        let mut o = one_effect(true);
        per_particle_trail(&mut o, shader);
        if let Value::Object(e) = edit {
            for (k, v) in e {
                o.get_mut(&32).unwrap().1["m_SavedProperties"][k] = v;
            }
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        let n = needs(&c.particles[0].json);
        assert!(n.contains(&"trailMaterial".to_string()), "{shader}: {n:?}");
        assert!(c.particles[0].json["trail"].get("tint").is_none());
    }
}

fn vertex_dissolve_material(o: &mut Objects, mat: i64) {
    o.insert(47, (28, json!({ "m_Name": "mask" })));
    let sp = &mut o.get_mut(&mat).unwrap().1["m_SavedProperties"];
    sp["m_Colors"]["_TintColor"] = json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 0.6 });
    sp["m_Floats"]["_BorderWidth"] = json!(0.3);
    sp["m_TexEnvs"]["_DissolveTex"] = json!({ "m_Texture": pptr(47), "m_Scale": { "x": 2.0, "y": 1.0 }, "m_Offset": { "x": 0.5, "y": 0.0 } });
}

/// `Dissolve Add (VertexColor Major)` as a trail: `2 tex vertex.rgb`, the vertex alpha a dissolve threshold over `_DissolveTex`.
#[test]
fn a_vertex_alpha_dissolve_trail_exports_its_dissolve_slot() {
    let mut o = one_effect(true);
    per_particle_trail(
        &mut o,
        "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
    );
    vertex_dissolve_material(&mut o, 32);
    let c = collect(&o, &HashMap::new(), Options::default());
    let t = &c.particles[0].json["trail"];
    assert_eq!(t["tint"], json!([2.0, 2.0, 2.0, 0.6]));
    assert_eq!(
        t["vertexDissolve"],
        json!({ "tex": null, "st": [2.0, 1.0, 0.5, 0.0], "border": 0.3 })
    );
    assert_eq!(c.particles[0].story_texs.len(), 1);
    assert_eq!(c.particles[0].story_texs[0].0, "/trail/vertexDissolve/tex");
    assert_eq!(
        needs(&c.particles[0].json),
        vec![
            "trailColor".to_string(),
            "vertexAlphaDissolve".to_string(),
            "trailJoints".to_string()
        ]
    );
}

/// A drawn `Dissolve Add (VertexColor Major)` head exports the same slot, a flipbook billboard too; a stretched head stays held, a head that draws nothing exports none.
#[test]
fn a_vertex_alpha_dissolve_head_exports_its_dissolve_slot() {
    for (render_mode, tiles, want) in [
        (0, 1, Some(vec!["vertexAlphaDissolve"])),
        (0, 4, Some(vec!["vertexAlphaDissolve"])),
        (5, 1, None),
    ] {
        let mut o = one_effect(true);
        with_material(
            &mut o,
            "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
            "",
            json!({}),
        );
        vertex_dissolve_material(&mut o, 30);
        sheet(&mut o, [tiles, 1], render_mode);
        let c = collect(&o, &HashMap::new(), Options::default());
        let p = &c.particles[0];
        match want {
            Some(w) => {
                assert_eq!(p.json["vertexDissolve"]["st"], json!([2.0, 1.0, 0.5, 0.0]));
                assert_eq!(p.story_texs[0].0, "/vertexDissolve/tex");
                let w: Vec<String> = w.iter().map(ToString::to_string).collect();
                assert_eq!(needs(&p.json), w, "{render_mode} {tiles}");
            }
            None => {
                assert!(p.json.get("vertexDissolve").is_none());
                assert!(p.story_texs.is_empty());
            }
        }
    }
    for tiles in [1, 4] {
        let mut o = one_effect(true);
        with_material(
            &mut o,
            "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
            "",
            json!({}),
        );
        vertex_dissolve_material(&mut o, 30);
        sheet(&mut o, [tiles, 1], 1);
        let c = collect(&o, &HashMap::new(), Options::default());
        assert!(
            needs(&c.particles[0].json).contains(&"vertexDissolveShape".to_string()),
            "stretched {tiles}"
        );
    }
}

/// RepeatPerSegment on a per-particle trail depends on frame timing and stays held; so does a per-segment trail that outlives its particle.
#[test]
fn per_segment_trails_the_runtime_cannot_lay_exactly_are_held() {
    for (mode, ribbon, outlive, extra) in [
        (2, false, false, None),
        (3, false, false, Some("trailRepeatUV")),
        (3, true, false, None),
        (2, false, true, Some("trailSegmentOutlive")),
    ] {
        let mut o = one_effect(true);
        per_particle_trail(&mut o, "Torappu/Particles/Additive");
        let tm = &mut o.get_mut(&20).unwrap().1["TrailModule"];
        tm["textureMode"] = json!(mode);
        tm["mode"] = json!(i64::from(ribbon));
        tm["dieWithParticles"] = json!(!outlive);
        let n = needs(&collect(&o, &HashMap::new(), Options::default()).particles[0].json);
        assert!(
            n.contains(&"trailSegmentUV".to_string()),
            "{mode} {ribbon}: {n:?}"
        );
        for held in ["trailRepeatUV", "trailSegmentOutlive"] {
            assert_eq!(
                n.contains(&held.to_string()),
                extra == Some(held),
                "{mode} {ribbon} {outlive}: {n:?}"
            );
        }
    }
}

fn tri_mesh(scale: f32, uv1: bool) -> Value {
    let stride = if uv1 { 28 } else { 20 };
    let mut v = Vec::new();
    for (k, (x, y)) in [(0.0f32, 0.0f32), (1.0, 0.0), (0.0, 1.0)]
        .into_iter()
        .enumerate()
    {
        for f in [x * scale, y * scale, 0.0, x, y] {
            v.extend_from_slice(&f.to_le_bytes());
        }
        if uv1 {
            for f in [0.25 * k as f32, 0.5] {
                v.extend_from_slice(&f.to_le_bytes());
            }
        }
    }
    assert_eq!(v.len(), stride * 3);
    let ch = |dim: i64, offset: i64| json!({ "stream": 0, "offset": offset, "format": 0, "dimension": dim });
    let mut channels = vec![ch(3, 0), ch(0, 0), ch(0, 0), ch(0, 0), ch(2, 12)];
    channels.push(if uv1 { ch(2, 20) } else { ch(0, 0) });
    let ib: Vec<u8> = [0u16, 1, 2].iter().flat_map(|i| i.to_le_bytes()).collect();
    use base64::Engine;
    json!({
        "m_Name": "tri",
        "m_VertexData": { "m_VertexCount": 3, "m_Channels": channels, "m_DataSize": base64::engine::general_purpose::STANDARD.encode(&v) },
        "m_IndexBuffer": ib,
        "m_IndexFormat": 0,
        "m_SubMeshes": [{ "topology": 0, "firstByte": 0, "indexCount": 3, "baseVertex": 0 }],
    })
}

fn ram_mesh_effect(streams: &[i64], meshes: &[i64], distribution: i64) -> Objects {
    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Ram/Disturb(CustomData)",
        "_HGCUSTOMVERTEXSTREAM_ON",
        json!({}),
    );
    o.insert(40, (43, tri_mesh(1.0, true)));
    o.insert(41, (43, tri_mesh(2.0, false)));
    let r = &mut o.get_mut(&31).unwrap().1;
    r["m_RenderMode"] = json!(4);
    r["m_VertexStreams"] = json!(streams);
    for (i, k) in ["m_Mesh", "m_Mesh1", "m_Mesh2", "m_Mesh3"]
        .iter()
        .enumerate()
    {
        r[*k] = pptr(meshes.get(i).copied().unwrap_or(0));
    }
    r["m_MeshDistribution"] = json!(distribution);
    for (i, k) in [
        "m_MeshWeighting",
        "m_MeshWeighting1",
        "m_MeshWeighting2",
        "m_MeshWeighting3",
    ]
    .iter()
    .enumerate()
    {
        r[*k] = json!(1.0 + i as f64);
    }
    o
}

/// Unity sets a mesh particle off by pivot x the box around all of the renderer's meshes, z negated, before size and rotation: the export moves the mesh by it and carries no pivot, so nothing is held.
#[test]
fn a_story_mesh_pivot_moves_the_mesh_by_the_pivot_times_the_bounds_of_every_mesh() {
    let run = |pivot: [f64; 3], meshes: &[i64], aabb: Option<[f64; 6]>| {
        let mut o = ram_mesh_effect(&[0, 1, 3, 4, 34, 38], meshes, 0);
        o.get_mut(&31).unwrap().1["m_Pivot"] =
            json!({ "x": pivot[0], "y": pivot[1], "z": pivot[2] });
        if let Some(b) = aabb {
            o.get_mut(&40).unwrap().1["m_LocalAABB"] = json!({
                "m_Center": { "x": b[0], "y": b[1], "z": b[2] },
                "m_Extent": { "x": b[3], "y": b[4], "z": b[5] },
            });
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        let held = unhonoured(&o, &c.particles).pivot.len();
        (c.particles[0].json.clone(), held)
    };
    let (flat, held) = run([0.5, -0.25, 2.0], &[40], None);
    assert!(flat.get("pivot").is_none() && held == 0);
    assert!(!needs(&flat).contains(&"pivotOther".to_string()));
    assert_eq!(
        flat["mesh"]["pos"],
        json!([0.5, -0.25, 1.5, -0.25, 0.5, 0.75])
    );
    assert!(flat["mesh"].get("z").is_none());
    let (deep, _) = run(
        [0.5, -0.25, 2.0],
        &[40],
        Some([0.5, 0.5, 1.0, 1.0, 2.0, 0.25]),
    );
    assert_eq!(deep["mesh"]["pos"], json!([1.0, -1.0, 2.0, -1.0, 1.0, 0.0]));
    assert_eq!(deep["mesh"]["z"], json!([-1.0, -1.0, -1.0]));
    let (two, _) = run([0.5, 0.0, 0.0], &[40, 41], None);
    assert_eq!(two["mesh"]["pos"], json!([1.0, 0.0, 2.0, 0.0, 1.0, 1.0]));
    assert_eq!(
        two["meshes"][1]["pos"],
        json!([1.0, 0.0, 3.0, 0.0, 1.0, 2.0])
    );
    let (lost, held) = run([0.5, 0.0, 0.0], &[40, 99], None);
    assert_eq!(lost["mesh"]["pos"], json!([0.0, 0.0, 1.0, 0.0, 0.0, 1.0]));
    assert!(lost.get("pivot").is_some() && held == 1);
    let (none, _) = run([0.0, 0.0, 0.0], &[40], None);
    assert_eq!(none["mesh"]["pos"], json!([0.0, 0.0, 1.0, 0.0, 0.0, 1.0]));
}

/// A story Ram mesh renderer with several meshes exports every mesh, and its weights only for Non-uniform Random.
#[test]
fn a_story_multi_mesh_renderer_exports_each_mesh_and_its_weights() {
    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40, 41], 1),
        &HashMap::new(),
        Options::default(),
    );
    let s = &c.particles[0].json;
    assert_eq!(s["renderMode"], "mesh");
    let meshes = s["meshes"].as_array().expect("meshes");
    assert_eq!(meshes.len(), 2);
    assert_eq!(meshes[0], s["mesh"]);
    assert_eq!(meshes[1]["pos"], json!([0.0, 0.0, 2.0, 0.0, 0.0, 2.0]));
    assert_eq!(s["meshWeights"], json!([1.0, 2.0]));
    assert_eq!(
        needs(s),
        vec![
            "meshChoice".to_string(),
            "alignFrame".to_string(),
            "alignScale".to_string()
        ]
    );

    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40, 41], 0),
        &HashMap::new(),
        Options::default(),
    );
    assert!(c.particles[0].json.get("meshWeights").is_none());

    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40, 99], 0),
        &HashMap::new(),
        Options::default(),
    );
    assert_eq!(c.particles[0].json["meshes"][1], Value::Null);
    assert_eq!(
        needs(&c.particles[0].json),
        vec![
            "meshChoiceOpen".to_string(),
            "alignFrame".to_string(),
            "alignScale".to_string()
        ]
    );

    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40], 0),
        &HashMap::new(),
        Options::default(),
    );
    assert!(c.particles[0].json.get("meshes").is_none());
    assert_eq!(
        needs(&c.particles[0].json),
        vec!["alignFrame".to_string(), "alignScale".to_string()]
    );
}

/// A UV2 stream on a story mesh exports the mesh's second UV channel (zeros without one) and where the stream lands.
#[test]
fn a_story_uv2_stream_exports_the_mesh_uv1_at_its_payload_slot() {
    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 36, 5], &[40], 0),
        &HashMap::new(),
        Options::default(),
    );
    let s = &c.particles[0].json;
    assert_eq!(s["mesh"]["uv2At"], json!(6));
    assert_eq!(s["mesh"]["uv2"], json!([0.0, 0.5, 0.25, 0.5, 0.5, 0.5]));
    assert!(needs(s).contains(&"uv2Stream".to_string()));

    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 5, 34], &[41], 0),
        &HashMap::new(),
        Options::default(),
    );
    let s = &c.particles[0].json;
    assert_eq!(s["mesh"]["uv2At"], json!(0));
    assert_eq!(s["mesh"]["uv2"], json!(vec![0.0; 6]));

    let c = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 38, 5], &[40], 0),
        &HashMap::new(),
        Options::default(),
    );
    let s = &c.particles[0].json;
    assert!(s["mesh"].get("uv2").is_none());
    assert!(needs(s).contains(&"uv2StreamOpen".to_string()));
}

fn uv_rotation_component(o: &mut Objects, go: i64, angles: [f64; 4]) {
    let mut v = json!({ "m_GameObject": pptr(go), "m_Script": pptr(7_163_214_010_000_414_217), "m_Enabled": 1, "_propertyName": "_Rotation" });
    for (i, a) in angles.iter().enumerate() {
        v[format!("_rotateTex{}", i + 1)] = json!(i32::from(*a != 0.0));
        v[if i == 0 {
            "angle1".to_string()
        } else {
            format!("_angle{}", i + 1)
        }] = json!(a);
    }
    o.insert(60 + go, (114, v));
}

/// FxUVRotation turns only the renderer's first material, and only the `Disturb(CustomData)` programs read it.
#[test]
fn a_story_uv_rotation_reaches_the_head_of_a_rotating_program_only() {
    let disturb = "Torappu/Particles/Disturb/Disturb(CustomData)";
    let mut o = one_effect(true);
    trail_materials(&mut o, disturb, disturb, true);
    uv_rotation_component(&mut o, 2, [0.0, 90.0, 45.0, 0.0]);
    let c = collect(&o, &HashMap::new(), Options::default());
    let p = &c.particles[0];
    assert_eq!(
        p.ram.as_ref().expect("head ram").json["uvRot"],
        json!([0.0, 90.0, 45.0, 0.0])
    );
    assert_eq!(
        p.trail_ram.as_ref().expect("trail ram").json["uvRot"],
        json!([0.0, 0.0, 0.0, 0.0])
    );

    let mut o = one_effect(true);
    with_material(
        &mut o,
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "",
        json!({ "_DissolveIntensity": 0.01, "_UseDissolveTex": 0.0 }),
    );
    uv_rotation_component(&mut o, 2, [90.0, 0.0, 0.0, 0.0]);
    let c = collect(&o, &HashMap::new(), Options::default());
    let r = c.particles[0].ram.as_ref().expect("dissolve ram");
    assert_eq!(r.json["kind"], "dissolveCd");
    assert_eq!(r.json["uvRot"], json!([0.0, 0.0, 0.0, 0.0]));
}

/// Unity ignores the start delay of a prewarmed looping system; the GameObject's own delay stays.
#[test]
fn a_prewarmed_looping_story_system_drops_its_start_delay() {
    let delay_of = |prewarm: bool, looping: bool| {
        let mut o = one_effect(true);
        let ps = &mut o.get_mut(&20).unwrap().1;
        ps["prewarm"] = json!(prewarm);
        ps["looping"] = json!(looping);
        ps["startDelay"] = json!({ "minMaxState": 0, "scalar": 0.5 });
        let c = collect(&o, &HashMap::new(), Options::default());
        c.particles[0].json.get("delay").and_then(Value::as_f64)
    };
    assert_eq!(delay_of(true, true), None);
    assert_eq!(delay_of(false, true), Some(0.5));
    assert_eq!(delay_of(true, false), Some(0.5));
}

fn tri_mesh_deep(depth: [f32; 3]) -> Value {
    let mut m = tri_mesh(1.0, false);
    let mut v = Vec::new();
    for (k, (x, y)) in [(0.0f32, 0.0f32), (1.0, 0.0), (0.0, 1.0)]
        .into_iter()
        .enumerate()
    {
        for f in [x, y, depth[k], x, y] {
            v.extend_from_slice(&f.to_le_bytes());
        }
    }
    use base64::Engine;
    m["m_VertexData"]["m_DataSize"] = json!(base64::engine::general_purpose::STANDARD.encode(&v));
    m
}

/// A story mesh carries its vertex depth only when a vertex leaves the XY plane, in every listed mesh.
#[test]
fn a_story_mesh_off_the_xy_plane_exports_its_depth() {
    let mut o = ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40, 41], 0);
    o.insert(40, (43, tri_mesh_deep([0.0, 0.5, -0.25])));
    let c = collect(&o, &HashMap::new(), Options::default());
    let s = &c.particles[0].json;
    assert_eq!(s["mesh"]["z"], json!([0.0, 0.5, -0.25]));
    assert_eq!(s["meshes"][0]["z"], json!([0.0, 0.5, -0.25]));
    assert!(s["meshes"][1].get("z").is_none());

    let flat = collect(
        &ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40], 0),
        &HashMap::new(),
        Options::default(),
    );
    assert!(flat.particles[0].json["mesh"].get("z").is_none());
}

/// A story Ram system aimed by `emitDir` without a 3D cone needs the runtime to aim it.
#[test]
fn a_story_ram_box_aimed_off_its_flat_axis_needs_its_emission_direction() {
    let h = std::f64::consts::FRAC_1_SQRT_2;
    let mut o = ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40], 0);
    turn_child(&mut o, [0.0, h, 0.0, h], [0.0; 3], 1.0);
    box_shape(&mut o, 1, [2.0, 2.0, 2.0]);
    let mut c = collect(&o, &HashMap::new(), Options::default());
    add_cue_frames(&o, &mut c.particles, &c.owners);
    let s = &c.particles[0].json;
    assert!(close(num(&s["emitDir"][0]), 1.0), "{}", s["emitDir"]);
    assert!(needs(s).contains(&"ramEmitDir".to_string()));

    let mut plain = one_effect(true);
    turn_child(&mut plain, [0.0, h, 0.0, h], [0.0; 3], 1.0);
    box_shape(&mut plain, 1, [2.0, 2.0, 2.0]);
    let mut c = collect(&plain, &HashMap::new(), Options::default());
    add_cue_frames(&plain, &mut c.particles, &c.owners);
    assert!(c.particles[0].json["emitDir"].is_array());
    assert!(!needs(&c.particles[0].json).contains(&"ramEmitDir".to_string()));
}

fn turning_away() -> Value {
    json!([{ "node": 1, "prop": "euler", "keys": [null, [[0.0, 0.0], [1.0, 180.0]], null] }])
}

fn three_nodes() -> Value {
    json!([
        shaped_node(None, [1.0; 3]),
        shaped_node(Some(0), [1.0; 3]),
        shaped_node(Some(1), [1.0; 3])
    ])
}

/// A stretched Local system placed and stepped in three dimensions turns whole with its node, so a node that
/// turns to face away mirrors nothing; a scale that changes sign still does.
#[test]
fn a_stretched_system_stepped_in_depth_is_not_mirrored_by_a_node_that_turns_to_face_away() {
    let whole = json!({ "name": "ray", "renderMode": "stretch", "simulationSpace": "local", "spawn3": { "lin": [1, 0, 0, 0, 1, 0, 0, 0, 1] }, "depth": { "cam": 10000.0 } });
    let mut meta = json!({ "systems": [whole.clone()] });
    meta["anim"] = shaped_anim(three_nodes(), turning_away());
    let notes = follow_animated_nodes(&mut meta, &[Some(2)]);
    assert!(notes.mirror.is_empty());
    assert_eq!(
        needs(&meta["systems"][0]),
        vec!["frameTurned".to_string(), "localSpun".to_string()]
    );
    assert_eq!(meta["systems"][0]["localSpun"], json!(true));
    assert_eq!(meta["systems"][0]["followBoneRot"], json!(true));

    let flip =
        json!([{ "node": 1, "prop": "scale", "keys": [[[0.0, 1.0], [1.0, -1.0]], null, null] }]);
    let mut flipped = json!({ "systems": [whole.clone()] });
    flipped["anim"] = shaped_anim(three_nodes(), flip);
    let notes = follow_animated_nodes(&mut flipped, &[Some(2)]);
    assert_eq!(notes.mirror, vec!["ray".to_string()]);
    assert!(needs(&flipped["systems"][0]).contains(&"clipMirror".to_string()));

    let mut flat = whole;
    flat.as_object_mut().unwrap().remove("depth");
    let mut meta = json!({ "systems": [flat] });
    meta["anim"] = shaped_anim(three_nodes(), turning_away());
    follow_animated_nodes(&mut meta, &[Some(2)]);
    let held = needs(&meta["systems"][0]);
    assert!(
        held.contains(&"localSpunFlat".to_string()) && held.contains(&"clipMirror".to_string())
    );
    assert!(meta["systems"][0].get("localSpun").is_none());
}

/// A camera-facing system whose particles stay on the emitter's own point shows only where its node is: it
/// follows the node's place without its turn and a node that turns to face away mirrors nothing. One that
/// moves its particles is still held.
#[test]
fn a_point_at_rest_follows_its_node_without_the_turn() {
    let spot = |speed: f64| {
        json!({
            "name": "spot", "renderMode": "billboard", "simulationSpace": "local",
            "startSpeed": { "mode": "const", "v": speed }, "gravity": { "mode": "const", "v": 0.0 },
            "shape": { "type": "cone", "radius": 0.01, "posOffset": [0.0, 0.0] },
            "pivot": [0.3, -0.3],
        })
    };
    let mut meta = json!({ "systems": [spot(0.0), spot(120.0)] });
    meta["anim"] = shaped_anim(three_nodes(), turning_away());
    let notes = follow_animated_nodes(&mut meta, &[Some(2), Some(2)]);
    assert_eq!(notes.mirror, vec!["spot".to_string()]);
    assert!(needs(&meta["systems"][0]).is_empty());
    assert_eq!(meta["systems"][0]["followBoneRot"], json!(false));
    assert_eq!(meta["systems"][0]["followBone"], json!("#2"));
    assert_eq!(needs(&meta["systems"][1]), vec!["clipMirror".to_string()]);
    assert_eq!(meta["systems"][1]["followBoneRot"], json!(true));
}

/// A clip that drives a plain sprite system's main tiling is a hold the runtime lifts while every keyed tiling
/// keeps the lookup inside the texture; a tiling that leaves it, or a program with its own lookups, stays held.
#[test]
fn a_clip_driven_main_tiling_is_its_own_need_while_the_lookup_stays_inside_the_texture() {
    use unpacker::export::avg_effect::{Unhonoured, hold_material_tracks};
    let track = |sys: usize, at: usize, keys: Value| json!({ "sys": [sys], "prop": "mat", "key": "_MainTex_ST", "at": at, "rest": [1.0, 1.0, 0.0, 0.0], "keys": [keys] });
    let plain = json!({ "name": "p", "renderMode": "billboard", "ram": null });
    let mut meta = json!({
        "systems": [plain.clone(), plain.clone(), { "name": "r", "renderMode": "billboard", "ram": { "kind": "disturb" } }, plain.clone()],
        "anim": { "meshes": [], "clips": [{ "tracks": [
            track(0, 0, json!([[0.0, 1.0], [0.2, 0.02]])),
            track(1, 0, json!([[0.0, 1.0], [0.2, 2.0]])),
            track(2, 0, json!([[0.0, 1.0], [0.2, 0.5]])),
            track(3, 2, json!([[0.0, 0.0], [0.2, 0.25]])),
        ] }] },
    });
    let mut u = Unhonoured::default();
    hold_material_tracks(&mut meta, "avg_x", &[1, 2, 3, 4], &[], &mut u);
    assert_eq!(needs(&meta["systems"][0]), vec!["mainSTTrack".to_string()]);
    assert_eq!(
        needs(&meta["systems"][1]),
        vec!["materialTrack".to_string()],
        "a scale over one repeats the texture"
    );
    assert_eq!(
        needs(&meta["systems"][2]),
        vec!["materialTrack".to_string()],
        "a Ram program tiles its own lookups"
    );
    assert_eq!(
        needs(&meta["systems"][3]),
        vec!["materialTrack".to_string()],
        "the resting scale of one plus an offset leaves the texture"
    );
}

/// `_GenImgEffect` writes the command's picture only into the renderers its item lists; a mesh with no main
/// texture that the list leaves out is not drawn.
#[test]
fn an_image_prefab_mesh_the_item_does_not_list_is_held() {
    use unpacker::export::avg_effect::hold_unlisted_image_meshes;
    let mut anim = json!({ "meshes": [
        { "name": "listed", "mat": { "main": null, "mainFromCommand": true } },
        { "name": "left out", "mat": { "main": null } },
        { "name": "textured", "mat": { "main": 0 } },
        { "name": "held", "held": "materialTrack", "mat": { "main": null } },
    ] });
    hold_unlisted_image_meshes(&mut anim);
    let held: Vec<Value> = anim["meshes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|m| m["held"].clone())
        .collect();
    assert_eq!(
        held,
        vec![
            Value::Null,
            json!("imageUnlisted"),
            Value::Null,
            json!("materialTrack")
        ]
    );
}

/// A story trail carries what Unity's strip reads beside the points, and the switches the strip does not play are held by name.
#[test]
fn a_story_trail_carries_its_joint_block_or_a_hold() {
    let plain = "Torappu/Particles/Additive";
    let mut o = one_effect(true);
    trail_materials(&mut o, plain, plain, true);
    o.get_mut(&20).unwrap().1["TrailModule"]["minVertexDistance"] = json!(0.2);
    o.get_mut(&20).unwrap().1["TrailModule"]["mode"] = json!(0);
    o.get_mut(&20).unwrap().1["InitialModule"]["startSize"] =
        json!({ "minMaxState": 3, "scalar": 0.4, "minScalar": 0.1 });
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    assert!(needs(j).contains(&"trailJoints".to_string()));
    let joints = &j["trail"]["joints"];
    assert!(close(num(&joints["min"]), 0.2), "{joints}");
    assert!(
        joints["life"].is_null() && joints["band"].is_null(),
        "{joints}"
    );
    let key = |r: f64, a: f64| json!({ "r": r, "g": 0.5, "b": 0.25, "a": a });
    let blend = json!({ "m_Mode": 0, "m_NumColorKeys": 3, "m_NumAlphaKeys": 2, "key0": key(0.1, 1.0), "key1": key(0.7, 0.4), "key2": key(0.9, 0.0),
        "ctime0": 0, "ctime1": 20000, "ctime2": 65535, "atime0": 512, "atime1": 65535 });
    let mut tinted = o.clone();
    tinted.get_mut(&20).unwrap().1["TrailModule"]["colorOverLifetime"] =
        json!({ "minMaxState": 1, "maxGradient": blend });
    tinted.get_mut(&20).unwrap().1["TrailModule"]["colorOverTrail"] =
        json!({ "minMaxState": 0, "maxColor": key(0.3, 0.8) });
    let t = collect(&tinted, &HashMap::new(), Options::default());
    let tj = &t.particles[0].json["trail"]["joints"];
    assert_eq!(
        tj["life"]["c"],
        json!([
            [0, 0.1, 0.5, 0.25],
            [20000, 0.7, 0.5, 0.25],
            [65535, 0.9, 0.5, 0.25]
        ])
    );
    assert_eq!(tj["life"]["a"], json!([[512, 1.0], [65535, 0.4]]));
    assert_eq!(tj["band"], json!({ "color": [0.3, 0.5, 0.25, 0.8] }));
    assert!(!needs(&t.particles[0].json).contains(&"trailTintState".to_string()));
    for other in [
        json!({ "minMaxState": 2, "maxColor": key(0.3, 0.8), "minColor": key(0.1, 0.2) }),
        json!({ "minMaxState": 3, "maxGradient": blend }),
        json!({ "minMaxState": 4, "maxGradient": blend }),
        json!({ "minMaxState": 1, "maxGradient": { "m_Mode": 2, "m_NumColorKeys": 2, "m_NumAlphaKeys": 2 } }),
    ] {
        tinted.get_mut(&20).unwrap().1["TrailModule"]["colorOverTrail"] = other;
        let t = collect(&tinted, &HashMap::new(), Options::default());
        assert!(needs(&t.particles[0].json).contains(&"trailTintState".to_string()));
        assert!(t.particles[0].json["trail"]["joints"]["band"].is_null());
    }
    assert!(close(num(&joints["cam"]), 10_000.0) && close(num(&joints["unit"]), 100.0));
    assert!(
        close(num(&joints["sizeUnits"]), 0.4) && joints["full"].is_null(),
        "{joints}"
    );
    assert!(joints["own"].is_null(), "{joints}");
    let own_of = |start: Value, module: Option<Value>, speed: bool| {
        let mut o = tinted.clone();
        let ps = &mut o.get_mut(&20).unwrap().1;
        ps["TrailModule"]["inheritParticleColor"] = json!(true);
        ps["TrailModule"]["colorOverTrail"] =
            json!({ "minMaxState": 0, "maxColor": key(0.3, 0.8) });
        ps["InitialModule"]["startColor"] = start;
        if let Some(g) = module {
            ps["ColorModule"] = json!({ "enabled": true, "gradient": g });
        }
        if speed {
            ps["ColorBySpeedModule"] = json!({ "enabled": true });
        }
        let t = collect(&o, &HashMap::new(), Options::default());
        let j = &t.particles[0].json;
        (
            j["trail"]["joints"]["own"].clone(),
            needs(j).contains(&"trailOwnState".to_string()),
        )
    };
    let one = json!({ "minMaxState": 0, "maxColor": key(0.3, 0.8) });
    assert_eq!(
        own_of(one.clone(), None, false),
        (
            json!({ "start": { "color": [0.3, 0.5, 0.25, 0.8] } }),
            false
        )
    );
    let two = json!({ "minMaxState": 2, "maxColor": key(0.3, 0.8), "minColor": key(0.1, 0.2) });
    let (own, held) = own_of(
        two,
        Some(json!({ "minMaxState": 1, "maxGradient": blend })),
        false,
    );
    assert!(!held);
    assert_eq!(
        own["start"],
        json!({ "lo": [0.1, 0.5, 0.25, 0.2], "color": [0.3, 0.5, 0.25, 0.8] })
    );
    assert_eq!(own["life"]["a"], json!([[512, 1.0], [65535, 0.4]]));
    assert_eq!(own["life"]["c"][1], json!([20000, 0.7, 0.5, 0.25]));
    assert!(own["life"]["fixed"].is_null());
    let (own, held) = own_of(
        json!({ "minMaxState": 4, "maxGradient": blend }),
        Some(one.clone()),
        false,
    );
    assert!(!held);
    assert_eq!(own["start"]["pick"], true);
    assert_eq!(own["start"]["a"], json!([[512, 1.0], [65535, 0.4]]));
    assert_eq!(own["life"], json!({ "color": [0.3, 0.5, 0.25, 0.8] }));
    let mut stepped = blend.clone();
    stepped["m_Mode"] = json!(1);
    let (own, held) = own_of(
        json!({ "minMaxState": 4, "maxGradient": stepped }),
        Some(json!({ "minMaxState": 1, "maxGradient": stepped })),
        false,
    );
    assert!(!held);
    assert_eq!(
        (&own["start"]["fixed"], &own["start"]["pick"]),
        (&json!(true), &json!(true))
    );
    assert_eq!(own["start"]["c"][2], json!([65535, 0.9, 0.5, 0.25]));
    assert_eq!(own["life"]["fixed"], true);
    assert!(own_of(one.clone(), None, false).0["start"]["fixed"].is_null());
    let fixed = json!({ "minMaxState": 4, "maxGradient": { "m_Mode": 2, "m_NumColorKeys": 2, "m_NumAlphaKeys": 2 } });
    let clocked = json!({ "minMaxState": 1, "maxGradient": blend, "maxColor": key(0.3, 0.8) });
    assert!(own_of(clocked, None, false).1);
    for (start, module, speed) in [
        (
            json!({ "minMaxState": 1, "maxGradient": blend }),
            None,
            false,
        ),
        (
            json!({ "minMaxState": 3, "maxGradient": blend }),
            None,
            false,
        ),
        (fixed, None, false),
        (
            one.clone(),
            Some(json!({ "minMaxState": 3, "maxGradient": blend })),
            false,
        ),
        (one.clone(), None, true),
    ] {
        assert_eq!(own_of(start, module, speed), (Value::Null, true));
    }
    let mut meta = json!({ "systems": [j.clone()] });
    meta["systems"][0]["startSize"] = json!({ "mode": "range", "min": 8.0, "max": 32.0 });
    meta["systems"][0]["spawn3"] =
        json!({ "lin": [100.0, 0.0, 0.0, 0.0, 12.5, 0.0, 0.0, 0.0, 50.0] });
    trail_size_px(&mut meta);
    let t = &meta["systems"][0]["trail"]["joints"];
    assert!(close(num(&t["size"]), 80.0), "{t}");
    assert!(t["sizeUnits"].is_null() && t["far"].is_null());
    let inv: Vec<f64> = t["inv"].as_array().unwrap().iter().map(num).collect();
    assert!(
        close(inv[0], 0.01) && close(inv[4], 0.08) && close(inv[8], 0.02) && close(inv[1], 0.0)
    );

    for (k, v) in [
        ("worldSpace", json!(true)),
        ("dieWithParticles", json!(false)),
        ("generateLightingData", json!(true)),
    ] {
        o.get_mut(&20).unwrap().1["TrailModule"][k] = v;
    }
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    let n = needs(j);
    assert!(
        n.contains(&"trailLighting".to_string()) && n.contains(&"trailWorldOutlive".to_string())
    );
    assert!(j.get("arrayOrder").is_none() && !n.contains(&"arrayOutlive".to_string()));
    o.get_mut(&31).unwrap().1["m_SortMode"] = json!(3);
    let sorted = collect(&o, &HashMap::new(), Options::default());
    let n = needs(&sorted.particles[0].json);
    assert!(n.contains(&"arrayOrder".to_string()) && n.contains(&"arrayOutlive".to_string()));
    o.get_mut(&31).unwrap().1["m_SortMode"] = json!(0);
    o.get_mut(&20).unwrap().1["TrailModule"]["mode"] = json!(1);
    let ribbon = collect(&o, &HashMap::new(), Options::default());
    let r = &ribbon.particles[0].json;
    assert_eq!(r["trail"]["mode"], "ribbon");
    assert_eq!(r["arrayOrder"], 0.3);
    let n = needs(r);
    assert!(n.contains(&"arrayOrder".to_string()) && !n.contains(&"arrayOutlive".to_string()));
    assert!(!n.contains(&"ribbonSortTies".to_string()));
    let mut meta = json!({ "systems": [j.clone()] });
    meta["systems"][0]["spawn3"] =
        json!({ "lin": [50.0, 0.0, 0.0, 0.0, 50.0, 0.0, 0.0, 0.0, 50.0] });
    trail_size_px(&mut meta);
    assert!(close(
        num(&meta["systems"][0]["trail"]["joints"]["inv"][0]),
        0.01
    ));

    let mut o = one_effect(true);
    trail_materials(&mut o, plain, plain, true);
    for (k, v) in [
        ("mode", json!(1)),
        ("splitSubEmitterRibbons", json!(true)),
        ("widthOverTrail", json!({ "minMaxState": 0, "scalar": 0.5 })),
    ] {
        o.get_mut(&20).unwrap().1["TrailModule"][k] = v;
    }
    o.get_mut(&20).unwrap().1["InitialModule"]["startSize"] =
        json!({ "minMaxState": 0, "scalar": 0.4 });
    let c = collect(&o, &HashMap::new(), Options::default());
    let j = &c.particles[0].json;
    let width = num(&j["trail"]["joints"]["width"]);
    assert!(
        close(num(&j["trail"]["joints"]["full"]), 2.0 * width * 0.5 * 0.4),
        "{}",
        j["trail"]["joints"]
    );
    assert!(needs(j).contains(&"ribbonSplit".to_string()));
}

/// `Invoke` fires on the first frame whose time has reached a call time counted from the fixed clock: 0.34 s is 21 frames of the client's 60 less the one the fixed clock most often stands behind.
#[test]
fn a_delay_activator_waits_a_whole_number_of_frames() {
    use unpacker::export::avg_effect::{STORY_FRAME_HZ, activation_delays, on_frame};
    assert!(close(on_frame(0.34, STORY_FRAME_HZ), 20.0 / 60.0));
    assert!(close(on_frame(1.0, STORY_FRAME_HZ), 59.0 / 60.0));
    assert!(close(on_frame(0.25, STORY_FRAME_HZ), 14.0 / 60.0));
    assert!(close(on_frame(0.0, STORY_FRAME_HZ), 0.0));
    assert!(close(on_frame(0.001, STORY_FRAME_HZ), 1.0 / 60.0));
    assert!(close(on_frame(1.0 / 60.0, STORY_FRAME_HZ), 1.0 / 60.0));
    assert!(close(on_frame(0.03, STORY_FRAME_HZ), 1.0 / 60.0));
    let mut o: Objects = HashMap::new();
    o.insert(
        7,
        (
            114,
            json!({ "_delayTime": 0.34, "m_GameObject": { "m_FileID": 0, "m_PathID": 3 } }),
        ),
    );
    assert!(close(activation_delays(&o)[&3], 20.0 / 60.0));
}

#[test]
fn a_kept_order_is_held_where_a_newborn_can_die_in_a_batch_of_two() {
    let held = |sys: Value| {
        let mut meta = json!({ "systems": [sys] });
        array_stillborn(&mut meta);
        needs(&meta["systems"][0]).contains(&"arrayStillborn".to_string())
    };
    let fading =
        json!({ "mode": "curve", "curve": [{ "t": 0.0, "v": 0.7 }, { "t": 1.0, "v": 0.0 }] });
    let flow = |rate: f64, bursts: Value| json!({ "rate": { "mode": "const", "v": rate }, "bursts": bursts });
    let bolt = |rate: f64, bursts: Value| json!({ "arrayOrder": 0.3, "duration": 0.3, "simSpeed": 1.5, "lifetime": fading, "emission": flow(rate, bursts) });
    assert!(!held(bolt(25.0, json!([{ "t": 0.0, "count": 1 }]))));
    assert!(held(bolt(50.0, json!([]))));
    assert!(held(bolt(25.0, json!([{ "t": 0.3, "count": 1 }]))));
    assert!(held(bolt(0.0, json!([{ "t": 0.29, "count": 2 }]))));
    let brief = |life: f64, rate: f64, bursts: Value, more: Value| {
        let mut s = json!({ "arrayOrder": 0.3, "duration": 5.0, "lifetime": { "mode": "const", "v": life }, "emission": flow(rate, bursts) });
        for (k, v) in more.as_object().into_iter().flatten() {
            s[k] = v.clone();
        }
        s
    };
    assert!(!held(brief(0.01, 10.0, json!([]), json!({}))));
    assert!(held(brief(
        0.01,
        10.0,
        json!([{ "t": 1.0, "count": 2 }]),
        json!({})
    )));
    assert!(!held(brief(
        0.02,
        10.0,
        json!([{ "t": 1.0, "count": 2 }]),
        json!({})
    )));
    assert!(held(brief(
        0.5,
        3.0,
        json!([]),
        json!({ "prewarm": true, "prewarmSec": 12.0 })
    )));
    assert!(!held(brief(
        2.0,
        3.0,
        json!([]),
        json!({ "prewarm": true, "prewarmSec": 12.0 })
    )));
    let sparse = |more: Value| held(brief(0.1, 3.0, json!([]), more));
    assert!(sparse(json!({ "prewarm": true, "prewarmSec": 6.0 })));
    assert!(!sparse(json!({ "prewarm": true, "prewarmSec": 4.0 })));
    assert!(!sparse(json!({ "prewarm": false, "prewarmSec": 6.0 })));
    let flat = |lin: [f64; 9], sort: i64, world: bool, order: bool| {
        let mut s =
            json!({ "sortMode": sort, "depth": { "world": world }, "spawn3": { "lin": lin } });
        if order {
            s["arrayOrder"] = json!(0.3);
        }
        let mut meta = json!({ "systems": [s] });
        array_flat(&mut meta);
        needs(&meta["systems"][0]).contains(&"arrayFlat".to_string())
    };
    let squashed = [100.0, 0.0, 0.0, 0.0, 50.0, 0.0, 0.0, 0.0, 0.0];
    let sheared = [100.0, 50.0, 0.0, 200.0, 100.0, 0.0, 0.0, 0.0, 100.0];
    let sound = [0.0, 100.0, 0.0, -30.0, 0.0, 0.0, 0.0, 0.0, 12.5];
    assert!(flat(squashed, 1, false, true) && flat(sheared, 4, false, true));
    assert!(!flat(sound, 1, false, true));
    assert!(!flat(squashed, 3, false, true));
    assert!(!flat(squashed, 1, true, true));
    assert!(!flat(squashed, 1, false, false));
    assert!(!flat([0.0; 9], 1, false, true));
    let thin = |z: f64, k: f64| [k, 0.0, 0.0, 0.0, k, 0.0, 0.0, 0.0, k * z];
    assert!(flat(thin(5e-7, 1.0), 1, false, true) && !flat(thin(2e-6, 1.0), 1, false, true));
    assert!(flat(thin(5e-7, 100.0), 1, false, true) && !flat(thin(1.0, 0.01), 1, false, true));
    assert!(!held(brief(
        0.5,
        3.0,
        json!([]),
        json!({ "prewarmSec": 12.0 })
    )));
    let mut loose = brief(0.01, 10.0, json!([{ "t": 1.0, "count": 2 }]), json!({}));
    loose["arrayOrder"] = Value::Null;
    assert!(!held(loose));
}

#[test]
fn a_child_whose_catch_up_is_not_its_parents_own_steps_is_held() {
    let held = |parent: Value, child: Value| {
        let mut p = json!({ "subLinks": [{ "childId": 0 }] });
        let mut c = json!({ "subId": 0, "subLinks": [{ "childId": 1 }] });
        for (to, from) in [(&mut p, &parent), (&mut c, &child)] {
            for (k, v) in from.as_object().into_iter().flatten() {
                to[k] = v.clone();
            }
        }
        let loose = json!({ "simSpeed": 2.0, "subLinks": [{}] });
        let mut meta = json!({ "systems": [p, c, { "subId": 1 }, loose, {}] });
        sub_catch_up(&mut meta);
        let got = |i: usize| needs(&meta["systems"][i]).contains(&"subEmitterCatchUp".to_string());
        assert!(!got(0) && !got(3) && !got(4));
        (got(1), got(2))
    };
    let warm = |sec: f64| json!({ "prewarm": true, "prewarmSec": sec });
    for sec in [3.0, 3.5, 3.700_000_047_683_716, 5.0] {
        assert_eq!(held(warm(sec), json!({})), (false, true));
    }
    assert_eq!(held(warm(6.0), json!({})), (true, true));
    assert_eq!(held(warm(3.52), json!({})), (true, true));
    assert_eq!(held(warm(3.5), json!({ "simSpeed": 2.0 })), (true, true));
    let cold = json!({ "prewarm": false, "prewarmSec": 6.0 });
    assert_eq!(held(cold, json!({})), (false, false));
    assert_eq!(held(json!({}), json!({ "simSpeed": 0.5 })), (false, false));
    assert_eq!(held(json!({ "simSpeed": 1.9 }), json!({})), (false, false));
    assert_eq!(held(json!({ "simSpeed": 2.0 }), json!({})), (true, false));
    let paced = json!({ "prewarm": true, "prewarmSec": 3.0, "simSpeed": 0.5 });
    assert_eq!(held(paced, json!({ "simSpeed": 0.5 })), (false, true));
    let rounded = json!({ "prewarm": true, "prewarmSec": 5.0, "simSpeed": 0.58 });
    assert_eq!(held(rounded, json!({ "simSpeed": 0.58 })), (true, true));
}

#[test]
fn a_hierarchy_scale_is_measured_against_the_rotation_mirrored_up_the_chain() {
    type Node = ([f64; 4], [f64; 3]);
    let turned: Node = (
        [
            0.139_694_035_053_253_17,
            0.279_388_070_106_506_35,
            0.419_082_105_159_759_5,
            0.852_524_518_966_674_8,
        ],
        [-2.0, 1.0, 1.0],
    );
    let leaf: Node = (
        [
            0.236_943_289_637_565_6,
            -0.078_981_094_062_328_34,
            0.157_962_188_124_656_68,
            0.955_336_511_135_101_3,
        ],
        [1.5, 0.5, 2.0],
    );
    let cases: [(Vec<Node>, [f64; 3], bool); 4] = [
        (
            vec![turned, leaf],
            [
                -2.818_696_498_870_849_6,
                0.557_542_622_089_386,
                2.011_567_592_620_849_6,
            ],
            true,
        ),
        (
            vec![
                (
                    [0.0, 0.0, 0.342_897_802_591_323_85, 0.939_372_718_334_198],
                    [-1.0, -1.0, 1.0],
                ),
                (
                    [
                        0.595_009_863_376_617_4,
                        0.0,
                        0.595_009_863_376_617_4,
                        0.540_302_276_611_328_1,
                    ],
                    [1.0, 1.0, 1.0],
                ),
                (
                    [
                        0.355_147_868_394_851_7,
                        0.177_573_934_197_425_84,
                        -0.177_573_934_197_425_84,
                        0.900_447_130_203_247_1,
                    ],
                    [0.5, 1.25, 3.0],
                ),
            ],
            [
                -0.500_000_119_209_289_6,
                -1.250_000_238_418_579,
                3.000_000_476_837_158,
            ],
            true,
        ),
        (
            vec![
                (
                    [
                        0.140_480_428_934_097_3,
                        0.140_480_428_934_097_3,
                        0.0,
                        0.980_066_597_461_700_4,
                    ],
                    [1.0, -0.75, 1.0],
                ),
                (
                    [0.0, 0.605_186_402_797_699, 0.0, 0.796_083_807_945_251_5],
                    [2.0, 2.0, -2.0],
                ),
                (
                    [
                        0.388_954_788_446_426_4,
                        -0.777_909_576_892_852_8,
                        0.194_477_394_223_213_2,
                        0.453_596_115_112_304_7,
                    ],
                    [1.0, -1.0, 1.0],
                ),
            ],
            [
                1.908_102_393_150_329_6,
                1.806_691_288_948_059,
                -1.785_207_271_575_927_7,
            ],
            true,
        ),
        (
            vec![(turned.0, [2.0, 1.0, 1.0]), (leaf.0, [1.5, -0.5, 2.0])],
            [
                2.818_696_498_870_849_6,
                -0.557_542_562_484_741_2,
                2.011_567_592_620_849_6,
            ],
            false,
        ),
    ];
    let rot = |q: [f64; 4]| -> [[f64; 3]; 3] {
        let [x, y, z, w] = q;
        [
            [
                1.0 - 2.0 * (y * y + z * z),
                2.0 * (x * y - z * w),
                2.0 * (x * z + y * w),
            ],
            [
                2.0 * (x * y + z * w),
                1.0 - 2.0 * (x * x + z * z),
                2.0 * (y * z - x * w),
            ],
            [
                2.0 * (x * z - y * w),
                2.0 * (y * z + x * w),
                1.0 - 2.0 * (x * x + y * y),
            ],
        ]
    };
    for (nodes, want, mirrored) in cases {
        let mut o: Objects = HashMap::new();
        let mut go_tf = HashMap::new();
        let mut m = rot([0.0, 0.0, 0.0, 1.0]);
        let mut last = 0;
        for (q, s) in &nodes {
            let (go, tf) = (last + 1, last + 101);
            let father = if last == 0 { 0 } else { tf - 1 };
            let at = json!({
                "m_Father": pptr(father),
                "m_LocalRotation": { "x": q[0], "y": q[1], "z": q[2], "w": q[3] },
                "m_LocalScale": { "x": s[0], "y": s[1], "z": s[2] },
            });
            o.insert(tf, (4, at));
            go_tf.insert(go, tf);
            let r = rot(*q);
            m = std::array::from_fn(|i| {
                std::array::from_fn(|j| (0..3).map(|k| m[i][k] * r[k][j] * s[j]).sum())
            });
            last = go;
        }
        let (turn, flag) = lossy_turn(&o, &go_tf, last);
        assert_eq!(flag, mirrored);
        for i in 0..3 {
            let got: f64 = (0..3).map(|k| turn[k][i] * m[k][i]).sum();
            assert!(
                (got - want[i]).abs() < 2e-6 * want[i].abs().max(1.0),
                "{got} {want:?}"
            );
        }
    }
}

#[test]
fn a_scale_of_minus_zero_is_not_a_mirror() {
    let node = |father: i64, x: f64| {
        json!({
            "m_Father": pptr(father),
            "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.382_683_4, "w": 0.923_879_5 },
            "m_LocalScale": { "x": x, "y": 1.0, "z": 1.0 },
        })
    };
    let chain = |x: f64| {
        let mut o: Objects = HashMap::new();
        o.insert(101, (4, node(0, x)));
        o.insert(102, (4, node(101, 1.0)));
        lossy_turn(&o, &HashMap::from([(1, 101), (2, 102)]), 2)
    };
    let (plain, flat) = (chain(1.0), chain(-0.0));
    assert!(!flat.1);
    assert_eq!(flat.0, plain.0);
    assert!(chain(-1.0).1);
    assert_ne!(chain(-1.0).0, plain.0);
}

#[test]
fn a_trails_width_unit_takes_the_scale_unity_measures_under_a_mirrored_parent() {
    let plain = "Torappu/Particles/Additive";
    let width = |chain: Option<[f64; 3]>| {
        let mut o = one_effect(true);
        trail_materials(&mut o, plain, plain, true);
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
        for (tf, q, s) in [
            (11, quats[0], chain),
            (12, quats[1], chain.map(|_| [1.5, 0.5, 2.0])),
        ] {
            let Some(s) = s else { continue };
            let t = &mut o.get_mut(&tf).unwrap().1;
            t["m_LocalRotation"] = json!({ "x": q[0], "y": q[1], "z": q[2], "w": q[3] });
            t["m_LocalScale"] = json!({ "x": s[0], "y": s[1], "z": s[2] });
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        num(&c.particles[0].json["trail"]["joints"]["width"])
    };
    let measured: f64 = 2.818_696_498_870_849_6 * 0.557_542_622_089_386 * 2.011_567_592_620_849_6;
    let unit = width(None);
    for parent in [[-2.0, 1.0, 1.0], [2.0, 1.0, 1.0]] {
        let got = width(Some(parent)) / unit;
        assert!((got - measured.cbrt()).abs() < 2e-6, "{parent:?} {got}");
    }
}

#[test]
fn a_systems_activator_delay_is_first_passed_on_the_step_after_its_frame() {
    for (sec, frames) in [
        (8.0, 479),
        (1.3, 77),
        (2.0, 119),
        (0.2, 11),
        (1.0, 59),
        (0.34, 20),
    ] {
        let mut o = one_effect(true);
        o.insert(
            7,
            (114, json!({ "_delayTime": sec, "m_GameObject": pptr(2) })),
        );
        let c = collect(&o, &HashMap::new(), Options::default());
        let delay = num(&c.particles[0].json["delay"]);
        assert!((delay - f64::from(frames) / 60.0).abs() < 1e-8, "{delay}");
        let (mut clock, mut steps) = (-delay, 0);
        while clock < 0.0 {
            clock += 1.0 / 60.0;
            steps += 1;
        }
        assert_eq!(steps, frames + 1, "{sec}");
    }
    let mut o = one_effect(true);
    o.insert(
        7,
        (114, json!({ "_delayTime": 0.0, "m_GameObject": pptr(2) })),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles[0].json["delay"].as_f64().unwrap_or(0.0) == 0.0);
}

#[test]
fn a_story_curve_holds_a_stepped_key_and_cuts_a_curved_segment_finely() {
    let read = |first_out: Value, second_in: Value| {
        let mut o = one_effect(true);
        let keys = json!([
            { "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": first_out },
            { "time": 0.5, "value": 0.3, "inSlope": second_in, "outSlope": 1.5 },
            { "time": 1.0, "value": 0.8, "inSlope": 0.5, "outSlope": 0.0 },
        ]);
        o.get_mut(&20).unwrap().1["SizeModule"] = json!({
            "enabled": true,
            "curve": { "minMaxState": 1, "scalar": 1.0, "maxCurve": { "m_Curve": keys } },
        });
        let c = collect(&o, &HashMap::new(), Options::default());
        let table: Vec<(f64, f64)> = c.particles[0].json["sizeOverLife"]
            .as_array()
            .expect("sizeOverLife")
            .iter()
            .map(|p| (num(&p["t"]), num(&p["v"])))
            .collect();
        move |t: f64| {
            let i = table
                .iter()
                .position(|p| t <= p.0)
                .unwrap_or(table.len() - 1);
            let (a, b) = (table[i.saturating_sub(1)], table[i]);
            if b.0 > a.0 {
                a.1 + (b.1 - a.1) * ((t - a.0) / (b.0 - a.0)).clamp(0.0, 1.0)
            } else {
                b.1
            }
        }
    };
    let times = [0.0, 0.1, 0.25, 0.4, 0.4999, 0.5, 0.6, 0.9, 1.0];
    let measured = [1.0, 1.0, 1.0, 1.0, 1.0, 0.3, 0.44, 0.74, 0.8];
    for (out, into) in [
        (Value::Null, Value::Null),
        (Value::Null, json!(2.0)),
        (json!(-3.0), Value::Null),
    ] {
        let at = read(out, into);
        for (t, want) in times.iter().zip(measured) {
            assert!((at(*t) - want).abs() < 1e-5, "{t} {} {want}", at(*t));
        }
    }
    let eased = read(json!(0.0), json!(0.0));
    assert!((eased(0.25) - 0.65).abs() < 1e-5 && (eased(0.05) - 0.9804).abs() < 2e-4);
}

#[test]
fn a_rolled_camera_in_the_prefab_holds_every_system_of_it() {
    let held = |z: f64, w: f64| {
        let mut o = one_effect(true);
        game_object(&mut o, 5, "camera", true);
        transform(&mut o, 15, 5, 11);
        o.get_mut(&15).unwrap().1["m_LocalRotation"] =
            json!({ "x": 0.0, "y": 0.0, "z": z, "w": w });
        o.insert(25, (20, json!({ "m_GameObject": pptr(5) })));
        let c = collect(&o, &HashMap::new(), Options::default());
        assert_eq!(c.particles.len(), 1);
        needs_of(&c.particles[0].json).contains(&"cameraRoll".to_string())
    };
    assert!(!held(0.0, 1.0));
    assert!(held(0.258_819, 0.965_926));
    assert!(held(0.005, 0.999_987_5));
    assert!(held(-0.000_01, 1.0));
    assert!(!held(0.000_000_1, 1.0));
}

/// A story system carries the queue its head material draws in and the blend its pass's own factors give, where the shader is staged.
#[test]
fn a_story_system_carries_its_head_material_s_queue_and_blend() {
    use unpacker::export::shader_map::{PassFactors, ShaderDraw, set_shader_draws};
    let fixed = |v: f64| (v, "<noninit>".to_string(), None);
    let late = "Late/Particles/Dissolve Add";
    let dst = (10.0, "_DstBlend".to_string(), Some(10.0));
    set_shader_draws(HashMap::from([
        (
            late.to_string(),
            ShaderDraw {
                queue: Some(3100),
                blends: vec![[fixed(5.0), dst.clone()]],
                states: vec![PassFactors {
                    src: fixed(5.0),
                    dst: dst.clone(),
                    src_a: fixed(0.0),
                    dst_a: dst,
                    op: fixed(0.0),
                    op_a: fixed(0.0),
                    mask: fixed(15.0),
                    z_test: (4.0, "_ZTest".to_string(), Some(4.0)),
                    z_write: fixed(0.0),
                    cull: fixed(0.0),
                }],
            },
        ),
        (
            "Odd/Particles/Zero".to_string(),
            ShaderDraw {
                queue: Some(2450),
                blends: vec![[fixed(1.0), fixed(0.0)]],
                states: vec![],
            },
        ),
        (
            "Late/Particles/Tail".to_string(),
            ShaderDraw {
                queue: Some(3100),
                blends: vec![[fixed(5.0), fixed(10.0)]],
                states: vec![PassFactors {
                    src: fixed(5.0),
                    dst: fixed(10.0),
                    src_a: fixed(0.0),
                    dst_a: fixed(10.0),
                    op: fixed(0.0),
                    op_a: fixed(0.0),
                    mask: fixed(15.0),
                    z_test: fixed(8.0),
                    z_write: fixed(0.0),
                    cull: fixed(0.0),
                }],
            },
        ),
    ]));
    let sys = |shader: &str, floats: Value, own: Option<i64>| {
        let mut o = one_effect(true);
        with_material(&mut o, shader, "", floats);
        if let Some(q) = own {
            o.get_mut(&30).unwrap().1["m_CustomRenderQueue"] = json!(q);
        }
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let add = sys(late, json!({ "_DstBlend": 1.0 }), None);
    assert_eq!(
        (&add["renderQueue"], &add["blendOps"], &add["blend"]),
        (&json!(3100), &json!([5, 1]), &json!("additive"))
    );
    assert!(!needs(&add).contains(&"blendFactors".to_string()));
    assert_eq!(
        add["pass"],
        json!({ "srcRGB": 5, "dstRGB": 1, "srcA": 0, "dstA": 1, "opRGB": 0, "opA": 0, "colorMask": 15, "zTest": 4, "zWrite": 0, "cull": 0 })
    );
    // The name says Add; the pass blends by the material's float, at its default here.
    let alpha = sys(late, json!({}), Some(3001));
    assert_eq!(
        (&alpha["renderQueue"], &alpha["blendOps"], &alpha["blend"]),
        (&json!(3001), &json!([5, 10]), &json!("normal"))
    );
    assert_eq!(
        (
            &alpha["pass"]["dstRGB"],
            &alpha["pass"]["dstA"],
            &alpha["pass"]["zTest"]
        ),
        (&json!(10), &json!(10), &json!(4))
    );
    let always = sys(late, json!({ "_ZTest": 8.0 }), None);
    assert_eq!(always["pass"]["zTest"], json!(8));
    let zero = sys("Odd/Particles/Zero", json!({}), None);
    assert_eq!(
        (&zero["renderQueue"], &zero["blendOps"]),
        (&json!(2450), &json!([1, 0]))
    );
    assert!(needs(&zero).contains(&"blendFactors".to_string()));
    assert!(zero.get("pass").is_none());
    let unstaged = sys("Torappu/Particles/Additive", json!({}), Some(3002));
    assert_eq!(unstaged["renderQueue"], json!(3002));
    assert!(unstaged.get("blendOps").is_none());
    assert!(unstaged.get("pass").is_none());

    let trailed = |tail: &str, on: bool| {
        let mut o = one_effect(true);
        trail_materials(&mut o, late, tail, on);
        o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_Floats"] = json!({ "_DstBlend": 1.0 });
        collect(&o, &HashMap::new(), Options::default()).particles[0]
            .json
            .clone()
    };
    let both = trailed("Late/Particles/Tail", true);
    assert_eq!(both["pass"]["dstRGB"], json!(1));
    assert_eq!(
        both["trail"]["pass"],
        json!({ "srcRGB": 5, "dstRGB": 10, "srcA": 0, "dstA": 10, "opRGB": 0, "opA": 0, "colorMask": 15, "zTest": 8, "zWrite": 0, "cull": 0 })
    );
    assert_ne!(both["trail"]["pass"], both["pass"]);
    let unstaged_tail = trailed("Torappu/Particles/Additive", true);
    assert!(unstaged_tail["pass"].is_object());
    assert!(unstaged_tail["trail"].is_object());
    assert!(unstaged_tail["trail"].get("pass").is_none());
    let off = trailed("Late/Particles/Tail", false);
    assert!(off["trail"].get("pass").is_none());
    assert!(off["pass"].is_object());
}

#[test]
fn a_story_system_carries_its_renderer_s_rank_and_its_head_material_s_names() {
    let mut o = one_effect(true);
    with_material(&mut o, "Torappu/Particles/Additive", "", json!({}));
    let plain = collect(&o, &HashMap::new(), Options::default()).particles[0]
        .json
        .clone();
    for key in ["entry", "systemEntry", "materialKey", "shaderKey"] {
        assert!(plain.get(key).is_none(), "{key}");
    }
    for (cid, v) in o.values_mut() {
        if *cid == 199 {
            v["_entry"] = json!(6);
        }
        if *cid == 198 {
            v["_entry"] = json!(2);
        }
        if *cid == 21 {
            v["_ref"] = json!("CAB-a:30");
            v["_shaderRef"] = json!("CAB-s:5");
        }
    }
    let sys = collect(&o, &HashMap::new(), Options::default()).particles[0]
        .json
        .clone();
    assert_eq!(
        (&sys["entry"], &sys["materialKey"], &sys["shaderKey"]),
        (&json!(6), &json!("CAB-a:30"), &json!("CAB-s:5"))
    );
    assert_eq!(sys["systemEntry"], json!(2));
}

#[test]
fn a_story_system_is_marked_for_the_engines_count_only_inside_what_the_reader_was_run_against() {
    let counted_in = |o: &Objects| {
        let c = collect(o, &HashMap::new(), Options::default());
        let s = &c.particles[0].json;
        let marked = s["emitLaw"] == json!(true);
        assert_ne!(
            marked,
            needs_of(s).contains(&"emitCount".to_string()),
            "{s}"
        );
        marked
    };
    let counted = |edit: &dyn Fn(&mut Value)| {
        let mut o = one_effect(true);
        edit(&mut o.get_mut(&20).unwrap().1);
        counted_in(&o)
    };
    assert!(counted(&|_| {}));
    let rate = |st: i64, lo: f64, hi: f64| {
        move |ps: &mut Value| {
            ps["EmissionModule"]["rateOverTime"] =
                json!({ "minMaxState": st, "minScalar": lo, "scalar": hi });
        }
    };
    assert!(counted(&rate(0, 0.0, 1e5)));
    assert!(!counted(&rate(0, 0.0, 100_001.0)));
    assert!(counted(&rate(0, 0.0, -5.0)));
    assert!(counted(&rate(3, 2.0, 5.0)));
    assert!(counted(&rate(3, -2.0, -1.0)));
    assert!(counted(&rate(3, 5.0, -1.0)));
    assert!(counted(&rate(3, 1.0, 0.0)));
    assert!(!counted(&rate(3, 100_001.0, 5.0)));
    assert!(!counted(&rate(1, 0.0, 10.0)));
    assert!(!counted(&rate(2, 0.0, 10.0)));
    let keyed = |scalar: f64, keys: &[(f64, f64)]| {
        let c = curve(keys);
        move |ps: &mut Value| {
            ps["EmissionModule"]["rateOverTime"] = json!({ "minMaxState": 1, "scalar": scalar, "minScalar": 0.0, "maxCurve": c.clone() });
        }
    };
    assert!(counted(&keyed(10.0, &[(0.0, 0.0), (1.0, 1.0)])));
    assert!(counted(&keyed(
        10.0,
        &[(0.0, 2.0), (0.3, 0.5), (0.6, 1.0), (1.0, 0.0)]
    )));
    assert!(counted(&keyed(-3.0, &[(0.0, 1.0), (1.0, 1.0)])));
    assert!(counted(&keyed(1e5, &[(0.0, -1.0), (1.0, 1.0)])));
    assert!(!counted(&keyed(1e5, &[(0.0, 0.5), (1.0, 1.5)])));
    assert!(!counted(&|ps: &mut Value| {
        ps["EmissionModule"]["rateOverTime"] = json!({ "minMaxState": 1, "scalar": 10.0, "maxCurve": { "m_Curve": [
            { "time": 0.0, "value": 0.0, "inSlope": 2.0, "outSlope": 2.0, "weightedMode": 3, "inWeight": 0.1, "outWeight": 0.1 },
            { "time": 1.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 3, "inWeight": 0.1, "outWeight": 0.1 },
        ] } });
    }));
    assert!(!counted(&|ps: &mut Value| {
        ps["EmissionModule"]["rateOverTime"] =
            two_curves(10.0, &[(0.0, 0.0), (1.0, 1.0)], &[(0.0, 1.0), (1.0, 2.0)]);
    }));
    let set = |k: &'static str, v: Value| move |ps: &mut Value| ps[k] = v.clone();
    let emission =
        |k: &'static str, v: Value| move |ps: &mut Value| ps["EmissionModule"][k] = v.clone();
    assert!(counted(&emission("rateOverDistance", constant(0.5))));
    assert!(counted(&emission("rateOverDistance", constant(0.0))));
    assert!(!counted(&emission(
        "rateOverDistance",
        two_constants(0.2, 0.5)
    )));
    let rod_curve = |scalar: f64, c: Value| json!({ "minMaxState": 1, "scalar": scalar, "minScalar": 0.0, "maxCurve": c });
    assert!(counted(&emission(
        "rateOverDistance",
        rod_curve(0.5, curve(&[(0.0, 1.0), (1.0, 1.0)]))
    )));
    assert!(counted(&emission(
        "rateOverDistance",
        rod_curve(4.0, curve(&[(0.0, 0.0), (0.35, 1.0), (1.0, -0.5)]))
    )));
    assert!(!counted(&emission(
        "rateOverDistance",
        rod_curve(2e5, curve(&[(0.0, 1.0), (1.0, 1.0)]))
    )));
    assert!(!counted(&emission(
        "rateOverDistance",
        rod_curve(-4.0, curve(&[(0.0, -1.0), (1.0, 1.0)]))
    )));
    assert!(!counted(&emission(
        "rateOverDistance",
        rod_curve(
            4.0,
            json!({ "m_Curve": [
                { "time": 0.0, "value": 0.0, "inSlope": 2.0, "outSlope": 2.0, "weightedMode": 3, "inWeight": 0.1, "outWeight": 0.1 },
                { "time": 1.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 3, "inWeight": 0.1, "outWeight": 0.1 },
            ] })
        )
    )));
    assert!(!counted(&|ps: &mut Value| {
        ps["EmissionModule"]["rateOverDistance"] = rod_curve(0.5, curve(&[(0.0, 1.0), (1.0, 1.0)]));
        ps["prewarm"] = json!(true);
    }));
    assert!(!counted(&|ps: &mut Value| {
        ps["EmissionModule"]["rateOverDistance"] = rod_curve(0.5, curve(&[(0.0, 1.0), (1.0, 1.0)]));
        ps["emitterVelocityMode"] = json!(2);
    }));
    let distance = |rod: f64, k: &'static str, v: Value| {
        move |ps: &mut Value| {
            ps["EmissionModule"]["rateOverDistance"] = constant(rod);
            ps[k] = v.clone();
        }
    };
    assert!(!counted(&distance(0.5, "emitterVelocityMode", json!(2))));
    assert!(counted(&distance(0.5, "emitterVelocityMode", json!(1))));
    assert!(counted(&distance(0.0, "emitterVelocityMode", json!(2))));
    assert!(counted(&distance(0.5, "prewarm", json!(true))));
    assert!(counted(&|ps: &mut Value| {
        ps["EmissionModule"]["rateOverDistance"] = constant(0.5);
        ps["prewarm"] = json!(true);
        ps["looping"] = json!(false);
    }));
    let bursts = |b: Value| emission("m_Bursts", json!([b]));
    let burst_of = |count: Value, cycles: i64, time: f64| {
        bursts(
            json!({ "time": time, "countCurve": count, "cycleCount": cycles, "repeatInterval": 0.1, "probability": 0.5 }),
        )
    };
    assert!(counted(&burst_of(constant(3.0), 1, 0.0)));
    assert!(counted(&burst_of(constant(3.0), 1, 0.4)));
    assert!(!counted(&burst_of(constant(3.0), 1, -0.1)));
    assert!(counted(&burst_of(constant(3.0), 2, 0.0)));
    assert!(counted(&burst_of(constant(3.0), 0, 0.0)));
    assert!(!counted(&burst_of(constant(3.0), -1, 0.0)));
    assert!(counted(&burst_of(constant(3.0), 100_000, 0.0)));
    assert!(!counted(&burst_of(constant(3.0), 100_001, 0.0)));
    let repeat = |gap: f64| {
        bursts(
            json!({ "time": 0.0, "countCurve": constant(1.0), "cycleCount": 2, "repeatInterval": gap }),
        )
    };
    assert!(counted(&repeat(f64::from(0.01_f32))));
    assert!(!counted(&repeat(0.009)));
    assert!(!counted(&repeat(100_001.0)));
    assert!(counted(&burst_of(constant(2.5), 1, 0.0)));
    assert!(counted(&burst_of(constant(0.4), 1, 0.0)));
    assert!(!counted(&burst_of(constant(-1.0), 1, 0.0)));
    assert!(!counted(&burst_of(
        json!({ "minMaxState": 1, "scalar": 2.0, "maxCurve": curve(&[(0.0, 1.0), (1.0, 1.0)]) }),
        1,
        0.0
    )));
    assert!(counted(&burst_of(constant(1e5), 1, 0.0)));
    assert!(!counted(&burst_of(constant(100_001.0), 1, 0.0)));
    let two = |lo: f64, hi: f64| json!({ "minMaxState": 3, "minScalar": lo, "scalar": hi });
    assert!(counted(&burst_of(two(1.0, 3.0), 1, 0.0)));
    assert!(counted(&burst_of(two(3.0, 1.0), 1, 0.0)));
    assert!(counted(&burst_of(two(1.5, 3.0), 1, 0.0)));
    assert!(!counted(&burst_of(two(-1.0, 3.0), 1, 0.0)));
    assert!(counted(&set("startDelay", constant(0.1))));
    assert!(counted(&set("startDelay", constant(0.0))));
    assert!(counted(&set("startDelay", two(0.0, 0.2))));
    assert!(!counted(&set("startDelay", constant(-0.1))));
    assert!(counted(&set("simulationSpeed", json!(1.5))));
    assert!(counted(&set("simulationSpeed", json!(1.9999))));
    assert!(counted(&set("simulationSpeed", json!(2.0))));
    assert!(counted(&set("simulationSpeed", json!(7.14))));
    assert!(counted(&set("simulationSpeed", json!(10.0))));
    assert!(!counted(&set("simulationSpeed", json!(10.5))));
    assert!(!counted(&set("simulationSpeed", json!(1.0005))));
    assert!(counted(&set("simulationSpeed", json!(0.0007))));
    assert!(!counted(&set("simulationSpeed", json!(0.0005))));
    assert!(!counted(&set("simulationSpeed", json!(-1.0))));
    assert!(counted(&set("lengthInSec", json!(0.05))));
    assert!(!counted(&set("lengthInSec", json!(0.049))));
    assert!(counted(&set("lengthInSec", json!(100_000.0))));
    assert!(!counted(&set("lengthInSec", json!(100_001.0))));
    assert!(counted(
        &|ps: &mut Value| ps["InitialModule"]["maxNumParticles"] = json!(1)
    ));
    assert!(!counted(
        &|ps: &mut Value| ps["InitialModule"]["maxNumParticles"] = json!(0)
    ));
    assert!(counted(&set("prewarm", json!(true))));
    for speed in [0.5, 0.02, 2.5, 10.0] {
        assert!(counted(&|ps: &mut Value| {
            ps["prewarm"] = json!(true);
            ps["simulationSpeed"] = json!(speed);
        }));
    }
    assert!(!counted(&|ps: &mut Value| {
        ps["prewarm"] = json!(true);
        ps["simulationSpeed"] = json!(10.5);
    }));
    assert!(counted(&|ps: &mut Value| {
        ps["prewarm"] = json!(true);
        ps["lengthInSec"] = json!(99.0);
    }));
    assert!(!counted(&|ps: &mut Value| {
        ps["prewarm"] = json!(true);
        ps["lengthInSec"] = json!(99.5);
    }));
    for life in [12.5, 300.0] {
        assert!(counted(&|ps: &mut Value| {
            ps["prewarm"] = json!(true);
            ps["InitialModule"]["startLifetime"] = constant(life);
        }));
    }
    assert!(!counted(&|ps: &mut Value| {
        ps["prewarm"] = json!(true);
        ps["InitialModule"]["startLifetime"] = constant(300.5);
    }));
    assert!(counted(&|ps: &mut Value| {
        ps["InitialModule"]["startLifetime"] = constant(300.5);
    }));
    assert!(counted(&|ps: &mut Value| {
        ps["prewarm"] = json!(true);
        ps["looping"] = json!(false);
        ps["simulationSpeed"] = json!(0.5);
    }));
    assert!(counted(&set("playOnAwake", json!(true))));
    assert!(!counted(&set("playOnAwake", json!(false))));
    assert!(counted(&set("ringBufferMode", json!(0))));
    assert!(!counted(&set("ringBufferMode", json!(1))));
    assert!(!counted(&set("ringBufferMode", json!(2))));
    assert!(!counted(&|ps: &mut Value| {
        ps["EmissionModule"]["enabled"] = json!(false);
        ps["EmissionModule"]["m_Bursts"] = json!([{ "time": 0.0, "countCurve": constant(1.0), "cycleCount": 1, "probability": 1.0 }]);
    }));
    for sec in [0.5, 0.0] {
        let mut o = one_effect(true);
        o.insert(
            7,
            (114, json!({ "_delayTime": sec, "m_GameObject": pptr(2) })),
        );
        assert!(counted_in(&o), "{sec}");
    }
}

#[test]
fn an_activator_delay_the_reader_wrote_as_null_or_text_holds_the_system_instead_of_waking_it() {
    let story = |at: i64, delay: Option<Value>| {
        let mut o = one_effect(true);
        game_object(&mut o, 3, "sibling", true);
        transform(&mut o, 13, 3, 11);
        if let Some(d) = delay {
            o.insert(
                7,
                (114, json!({ "_delayTime": d, "m_GameObject": pptr(at) })),
            );
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        c.particles
            .iter()
            .find(|p| p.json["name"] == "rain")
            .map(|p| p.json.clone())
    };
    for at in [2, 1] {
        for bad in [
            json!(null),
            json!("inf"),
            json!("-inf"),
            json!("nan"),
            json!(true),
        ] {
            let Some(s) = story(at, Some(bad.clone())) else {
                panic!("the system is exported at {at} for {bad}");
            };
            let needs = needs_of(&s);
            assert!(needs.contains(&"fxDelayForm".to_string()), "{at} {bad} {s}");
            assert!(needs.contains(&"emitCount".to_string()), "{at} {bad} {s}");
            assert!(s.get("emitLaw").is_none(), "{at} {bad} {s}");
        }
    }
    for delay in [Some(json!(0.5)), Some(json!(0.0)), None] {
        let Some(s) = story(2, delay.clone()) else {
            panic!("the system is exported for {delay:?}");
        };
        assert!(
            !needs_of(&s).contains(&"fxDelayForm".to_string()),
            "{delay:?} {s}"
        );
        assert_eq!(s["emitLaw"], json!(true), "{delay:?} {s}");
    }
    let Some(s) = story(3, Some(json!("inf"))) else {
        panic!("the system is exported beside a held sibling");
    };
    assert!(!needs_of(&s).contains(&"fxDelayForm".to_string()), "{s}");
    assert_eq!(s["emitLaw"], json!(true), "{s}");
}

#[test]
fn a_sub_emitter_childs_lifetime_or_duration_the_reader_wrote_as_null_or_text_keeps_its_parent_on_the_count_it_holds()
 {
    let marked = |prewarm: bool, edit: &dyn Fn(&mut Objects)| {
        let mut o = one_effect(true);
        for (go, tf, pid, name) in [(3, 13, 30, "ring"), (4, 14, 40, "spark")] {
            game_object(&mut o, go, name, true);
            transform(&mut o, tf, go, 12);
            particle_system(&mut o, pid, go);
        }
        let parent = &mut o.get_mut(&20).unwrap().1;
        parent["prewarm"] = json!(prewarm);
        parent["lengthInSec"] = json!(5.0);
        parent["SubModule"] = json!({ "enabled": true, "subEmitters": [
            { "emitter": pptr(30), "type": 0, "properties": 0, "emitProbability": 1.0 }
        ] });
        o.get_mut(&30).unwrap().1["lengthInSec"] = json!(2.0);
        edit(&mut o);
        let c = collect(&o, &HashMap::new(), Options::default());
        let Some(first) = c.particles.iter().find(|p| p.json["name"] == "rain") else {
            panic!("the parent is exported");
        };
        let s = &first.json;
        let law = s["emitLaw"] == json!(true);
        assert_ne!(law, needs_of(s).contains(&"emitCount".to_string()), "{s}");
        law
    };
    let life = |go: i64, v: Value| {
        move |o: &mut Objects| {
            o.get_mut(&go).unwrap().1["InitialModule"]["startLifetime"]["scalar"] = v.clone()
        }
    };
    let bads = [
        json!(null),
        json!("inf"),
        json!("-inf"),
        json!("nan"),
        json!(true),
    ];
    assert!(marked(true, &|_| {}));
    assert!(marked(true, &life(30, json!(2.0))));
    assert!(marked(true, &life(30, json!(0.0))));
    for bad in &bads {
        assert!(!marked(true, &life(30, bad.clone())), "scalar {bad}");
        assert!(!marked(false, &life(30, bad.clone())), "no pre-roll {bad}");
        assert!(
            !marked(true, &|o: &mut Objects| {
                o.get_mut(&30).unwrap().1["lengthInSec"] = bad.clone();
            }),
            "duration {bad}"
        );
        assert!(
            !marked(true, &|o: &mut Objects| {
                o.get_mut(&30).unwrap().1["InitialModule"]["startLifetime"] =
                    json!({ "minMaxState": 3, "scalar": 2.0, "minScalar": bad.clone() });
            }),
            "minimum {bad}"
        );
        assert!(
            !marked(true, &|o: &mut Objects| {
                o.get_mut(&30).unwrap().1["InitialModule"]["startLifetime"] = json!({
                    "minMaxState": 1, "scalar": 1.0, "maxCurve": curve(&[(0.0, 1.0), (1.0, 1.0)]),
                });
                o.get_mut(&30).unwrap().1["InitialModule"]["startLifetime"]["maxCurve"]["m_Curve"]
                    [0]["value"] = bad.clone();
            }),
            "curve key {bad}"
        );
        let grandchild = |o: &mut Objects| {
            o.get_mut(&30).unwrap().1["SubModule"] = json!({ "enabled": true, "subEmitters": [
                { "emitter": pptr(40), "type": 0, "properties": 0, "emitProbability": 1.0 }
            ] });
            o.get_mut(&40).unwrap().1["InitialModule"]["startLifetime"]["scalar"] = bad.clone();
        };
        assert!(!marked(true, &grandchild), "grandchild {bad}");
        assert!(
            !marked(true, &|o: &mut Objects| {
                o.get_mut(&20).unwrap().1["SubModule"]["subEmitters"]
                    .as_array_mut()
                    .unwrap()
                    .push(json!({ "emitter": pptr(40), "type": 0, "properties": 0, "emitProbability": 1.0 }));
                o.get_mut(&40).unwrap().1["InitialModule"]["startLifetime"]["scalar"] = bad.clone();
            }),
            "second child {bad}"
        );
        assert!(
            marked(true, &|o: &mut Objects| {
                grandchild(o);
                o.get_mut(&30).unwrap().1["SubModule"]["enabled"] = json!(false);
            }),
            "a disabled chain is not walked {bad}"
        );
    }
    assert!(marked(true, &|o: &mut Objects| {
        o.get_mut(&30).unwrap().1["InitialModule"]["startLifetime"] = json!({
            "minMaxState": 1, "scalar": 1.0, "maxCurve": curve(&[(0.0, 1.0), (1.0, 1.0)]),
        });
    }));
    assert!(marked(true, &|o: &mut Objects| {
        o.get_mut(&20).unwrap().1["SubModule"]["subEmitters"]
            .as_array_mut()
            .unwrap()
            .push(
                json!({ "emitter": pptr(40), "type": 0, "properties": 0, "emitProbability": 1.0 }),
            );
    }));
}

#[test]
fn a_field_the_reader_wrote_as_null_or_text_holds_the_system_while_an_absent_one_does_not() {
    fn put(ps: &mut Value, path: &str, v: Value) {
        let mut at = ps;
        for k in path.split('/') {
            at = match k.parse::<usize>() {
                Ok(n) => {
                    if !at.is_array() {
                        *at = json!([]);
                    }
                    let list = at.as_array_mut().unwrap();
                    while list.len() <= n {
                        list.push(Value::Null);
                    }
                    &mut list[n]
                }
                Err(_) => &mut at[k],
            };
        }
        *at = v;
    }
    let counted = |setup: &[(&str, Value)], path: &str, v: Option<Value>| {
        let mut o = one_effect(true);
        let ps = &mut o.get_mut(&20).unwrap().1;
        for (at, value) in setup {
            put(ps, at, value.clone());
        }
        if let Some(v) = v {
            put(ps, path, v);
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        let Some(first) = c.particles.first() else {
            return false;
        };
        let s = &first.json;
        let marked = s["emitLaw"] == json!(true);
        assert_ne!(
            marked,
            needs_of(s).contains(&"emitCount".to_string()),
            "{s}"
        );
        marked
    };
    let two = |lo: f64, hi: f64| json!({ "minMaxState": 3, "minScalar": lo, "scalar": hi });
    let timed = json!([{ "time": 0.5, "countCurve": two(1.0, 3.0), "cycleCount": 2, "repeatInterval": 0.1, "probability": 0.5 }]);
    let keyed = |v: f64| json!({ "minMaxState": 1, "scalar": 10.0, "minScalar": 0.0, "maxCurve": curve(&[(0.0, v), (1.0, v)]) });
    let life_curve =
        json!({ "minMaxState": 1, "scalar": 1.0, "maxCurve": curve(&[(0.0, 1.0), (1.0, 1.0)]) });
    let bursts = ("EmissionModule/m_Bursts", json!([burst(0.0, 3.0, 1, 0.0)]));
    let rows = vec![
        (
            "rate scalar beside a finite burst",
            vec![bursts.clone()],
            "EmissionModule/rateOverTime/scalar",
            json!(10.0),
        ),
        (
            "rate minScalar",
            vec![("EmissionModule/rateOverTime", two(1.0, 5.0))],
            "EmissionModule/rateOverTime/minScalar",
            json!(1.0),
        ),
        (
            "rate mode",
            vec![],
            "EmissionModule/rateOverTime/minMaxState",
            json!(0),
        ),
        (
            "rate curve key time",
            vec![("EmissionModule/rateOverTime", keyed(1.0))],
            "EmissionModule/rateOverTime/maxCurve/m_Curve/1/time",
            json!(1.0),
        ),
        (
            "rate curve key value",
            vec![("EmissionModule/rateOverTime", keyed(1.0))],
            "EmissionModule/rateOverTime/maxCurve/m_Curve/0/value",
            json!(1.0),
        ),
        (
            "rate curve key in slope",
            vec![("EmissionModule/rateOverTime", keyed(1.0))],
            "EmissionModule/rateOverTime/maxCurve/m_Curve/0/inSlope",
            json!(0.0),
        ),
        (
            "rate curve key out slope",
            vec![("EmissionModule/rateOverTime", keyed(1.0))],
            "EmissionModule/rateOverTime/maxCurve/m_Curve/1/outSlope",
            json!(0.0),
        ),
        (
            "rate curve key weighted mode",
            vec![("EmissionModule/rateOverTime", keyed(1.0))],
            "EmissionModule/rateOverTime/maxCurve/m_Curve/0/weightedMode",
            json!(0),
        ),
        (
            "rate over distance scalar",
            vec![("EmissionModule/rateOverDistance", constant(0.0))],
            "EmissionModule/rateOverDistance/scalar",
            json!(0.0),
        ),
        (
            "rate over distance minScalar",
            vec![("EmissionModule/rateOverDistance", two(0.0, 0.0))],
            "EmissionModule/rateOverDistance/minScalar",
            json!(0.0),
        ),
        (
            "burst count scalar",
            vec![bursts.clone()],
            "EmissionModule/m_Bursts/0/countCurve/scalar",
            json!(3.0),
        ),
        (
            "burst count minScalar",
            vec![("EmissionModule/m_Bursts", timed.clone())],
            "EmissionModule/m_Bursts/0/countCurve/minScalar",
            json!(1.0),
        ),
        (
            "burst list length",
            vec![bursts.clone()],
            "EmissionModule/m_BurstCount",
            json!(1),
        ),
        (
            "burst time",
            vec![("EmissionModule/m_Bursts", timed.clone())],
            "EmissionModule/m_Bursts/0/time",
            json!(0.5),
        ),
        (
            "burst cycle count",
            vec![("EmissionModule/m_Bursts", timed.clone())],
            "EmissionModule/m_Bursts/0/cycleCount",
            json!(2),
        ),
        (
            "burst repeat interval",
            vec![("EmissionModule/m_Bursts", timed.clone())],
            "EmissionModule/m_Bursts/0/repeatInterval",
            json!(0.1),
        ),
        (
            "burst probability",
            vec![("EmissionModule/m_Bursts", timed.clone())],
            "EmissionModule/m_Bursts/0/probability",
            json!(0.5),
        ),
        (
            "start delay scalar",
            vec![("startDelay", constant(0.1))],
            "startDelay/scalar",
            json!(0.1),
        ),
        (
            "start delay minScalar",
            vec![("startDelay", two(0.0, 0.2))],
            "startDelay/minScalar",
            json!(0.0),
        ),
        ("simulation speed", vec![], "simulationSpeed", json!(1.0)),
        ("duration", vec![], "lengthInSec", json!(1.0)),
        (
            "particle cap",
            vec![],
            "InitialModule/maxNumParticles",
            json!(50),
        ),
        ("ring buffer mode", vec![], "ringBufferMode", json!(0)),
        (
            "ring buffer mode of the main module",
            vec![],
            "InitialModule/ringBufferMode",
            json!(0),
        ),
        (
            "start lifetime scalar",
            vec![],
            "InitialModule/startLifetime/scalar",
            json!(1.0),
        ),
        (
            "start lifetime scalar of a prewarmed system",
            vec![("prewarm", json!(true))],
            "InitialModule/startLifetime/scalar",
            json!(1.0),
        ),
        (
            "start lifetime curve key value",
            vec![("InitialModule/startLifetime", life_curve)],
            "InitialModule/startLifetime/maxCurve/m_Curve/0/value",
            json!(1.0),
        ),
    ];
    assert!(counted(&[], "", None));
    for (name, setup, path, finite) in &rows {
        assert!(counted(setup, path, Some(finite.clone())), "{name} finite");
        let slope = path.ends_with("Slope");
        for bad in [
            json!(null),
            json!("inf"),
            json!("-inf"),
            json!("nan"),
            json!(true),
        ] {
            let stepped = slope && bad.as_str().is_some_and(|s| s.ends_with("inf"));
            assert_eq!(
                counted(setup, path, Some(bad.clone())),
                stepped,
                "{name} {bad}"
            );
        }
    }
    let switches = [
        ("looping", vec![], json!(true)),
        ("prewarm", vec![], json!(false)),
        ("EmissionModule/enabled", vec![], json!(true)),
        (
            "LifetimeByEmitterSpeedModule/enabled",
            vec![("LifetimeByEmitterSpeedModule", json!({ "enabled": false }))],
            json!(false),
        ),
    ];
    for (path, setup, on) in &switches {
        assert!(counted(setup, path, Some(on.clone())), "{path}");
        for bad in [json!(null), json!("true"), json!(1)] {
            assert!(!counted(setup, path, Some(bad.clone())), "{path} {bad}");
        }
    }
    assert!(counted(&[], "playOnAwake", Some(json!(true))));
    assert!(counted(&[], "playOnAwake", Some(json!(1))));
    assert!(!counted(&[], "playOnAwake", Some(json!(0))));
    assert!(!counted(&[], "playOnAwake", Some(json!(2))));
    assert!(!counted(&[], "playOnAwake", Some(json!(null))));
    assert!(!counted(&[], "playOnAwake", Some(json!("nan"))));
    let bare = [(
        "EmissionModule/m_Bursts",
        json!([{ "countCurve": constant(2.0) }]),
    )];
    assert!(counted(&bare, "", None));
    for group in [
        "startDelay",
        "simulationSpeed",
        "EmissionModule/rateOverDistance",
        "EmissionModule/m_Bursts",
    ] {
        assert!(!counted(&[(group, Value::Null)], "", None), "{group}");
    }
}

#[test]
fn a_repeating_burst_hands_the_reader_each_bursts_time_cycles_and_interval_and_counts_truncate() {
    let story = |bursts: Value| {
        let mut o = one_effect(true);
        o.get_mut(&20).unwrap().1["EmissionModule"]["m_Bursts"] = bursts;
        let c = collect(&o, &HashMap::new(), Options::default());
        let s = c.particles[0].json.clone();
        assert_ne!(
            s["emitLaw"] == json!(true),
            needs_of(&s).contains(&"emitCount".to_string()),
            "{s}"
        );
        s
    };
    let s = story(json!([burst(0.0, 2.0, 3, 0.1), burst(0.5, 1.0, 1, 0.0)]));
    assert_eq!(s["emitLaw"], json!(true));
    assert_eq!(s["emitRepeat"], json!([[0.0, 3, 0.1], [0.5, 1, 0.0]]));
    assert_eq!(s["emission"]["bursts"][0]["src"], json!([0]));
    let s = story(json!([burst(0.2, 2.0, 0, 0.25)]));
    assert_eq!(s["emitRepeat"], json!([[0.2, 0, 0.25]]));
    let s = story(json!([burst(0.0, 2.0, 1, 0.1)]));
    assert!(s["emitLaw"] == json!(true) && s.get("emitRepeat").is_none());
    let s = story(json!([burst(0.0, 2.0, 3, 0.005)]));
    assert!(s.get("emitLaw").is_none() && s.get("emitRepeat").is_none());
    let s = story(json!([burst(0.0, 48.89, 1, 0.0), burst(0.15, 0.4, 1, 0.0)]));
    assert_eq!(s["emitLaw"], json!(true));
    let counts: Vec<i64> = s["emission"]["bursts"]
        .as_array()
        .unwrap()
        .iter()
        .map(|b| b["count"].as_i64().unwrap())
        .collect();
    assert_eq!(counts, vec![48, 0]);
    assert_eq!(
        unroll_bursts(&[burst(0.0, 2.7, 2, 0.5)], 1.0)
            .iter()
            .map(|b| b["count"].as_i64().unwrap())
            .collect::<Vec<_>>(),
        vec![2, 2]
    );
    assert_eq!(emit_repeat(&json!({ "EmissionModule": {} })), None);
}

#[test]
fn a_counted_rate_reaches_the_reader_as_the_loader_holds_it_and_a_system_whose_bursts_the_loader_cuts_is_held()
 {
    let story = |edit: &dyn Fn(&mut Value)| {
        let mut o = one_effect(true);
        edit(&mut o.get_mut(&20).unwrap().1);
        let c = collect(&o, &HashMap::new(), Options::default());
        let s = c.particles[0].json.clone();
        assert_ne!(
            s["emitLaw"] == json!(true),
            needs_of(&s).contains(&"emitCount".to_string()),
            "{s}"
        );
        s
    };
    let rate = |st: i64, lo: f64, hi: f64| {
        move |ps: &mut Value| {
            ps["EmissionModule"]["rateOverTime"] =
                json!({ "minMaxState": st, "minScalar": lo, "scalar": hi });
        }
    };
    let tiny = f64::from(f32::from_bits(1));
    let s = story(&rate(3, -5.0, 10.0));
    assert_eq!(s["emitLaw"], json!(true));
    assert_eq!(
        s["emission"]["rate"],
        json!({ "mode": "range", "min": 0.0, "max": 10.0 })
    );
    assert_eq!(
        story(&rate(3, -tiny, 10.0))["emission"]["rate"]["min"],
        json!(0.0)
    );
    assert_eq!(
        story(&rate(3, tiny, 10.0))["emission"]["rate"]["min"],
        json!(tiny)
    );
    let s = story(&rate(3, -200_000.0, 5.0));
    assert!(s["emitLaw"] == json!(true) && s["emission"]["rate"]["min"] == json!(0.0));
    assert!(story(&rate(3, 0.0, 100_001.0)).get("emitLaw").is_none());
    assert_eq!(
        story(&rate(0, 0.0, -5.0))["emission"]["rate"],
        json!({ "mode": "const", "v": 0.0 })
    );
    assert_eq!(
        story(&rate(0, 0.0, 3.5))["emission"]["rate"],
        json!({ "mode": "const", "v": 3.5 })
    );
    let keyed = |scalar: f64, v: f64| {
        let c = curve(&[(0.0, v), (1.0, v)]);
        move |ps: &mut Value| {
            ps["EmissionModule"]["rateOverTime"] = json!({ "minMaxState": 1, "scalar": scalar, "minScalar": 0.0, "maxCurve": c.clone() });
        }
    };
    let s = story(&keyed(1e7, 0.001));
    assert!(
        s["emitLaw"] == json!(true) && s["emission"]["rate"]["curve"][0]["k"]["s"] == json!(1e7)
    );
    assert!(story(&keyed(10_000_001.0, 0.001)).get("emitLaw").is_none());
    assert!(story(&keyed(5e7, 0.001)).get("emitLaw").is_none());
    for scalar in [-3.0, -200_000.0] {
        let s = story(&keyed(scalar, 1.0));
        assert!(
            s["emitLaw"] == json!(true)
                && s["emission"]["rate"]["curve"][0]["k"]["s"] == json!(0.0),
            "{scalar}"
        );
    }
    let bursts = |n: usize, read: Option<i64>| {
        move |ps: &mut Value| {
            ps["EmissionModule"]["m_Bursts"] = json!(vec![burst(0.0, 1.0, 1, 0.0); n]);
            if let Some(c) = read {
                ps["EmissionModule"]["m_BurstCount"] = json!(c);
            }
        }
    };
    assert_eq!(story(&bursts(8, Some(8)))["emitLaw"], json!(true));
    assert_eq!(story(&bursts(8, None))["emitLaw"], json!(true));
    assert!(story(&bursts(9, Some(9))).get("emitLaw").is_none());
    assert!(story(&bursts(9, None)).get("emitLaw").is_none());
    assert!(story(&bursts(8, Some(7))).get("emitLaw").is_none());
    assert!(story(&bursts(1, Some(-1))).get("emitLaw").is_none());
}

#[test]
fn a_shader_systems_count_is_the_engines_only_while_its_particles_fit_the_vertex_cap() {
    let ps = |cap: i64, rate: f64, life: Value, bursts: Value, looping: bool| {
        json!({
            "lengthInSec": 1.0,
            "looping": looping,
            "InitialModule": { "maxNumParticles": cap, "startLifetime": life },
            "EmissionModule": { "rateOverTime": constant(rate), "m_Bursts": bursts },
        })
    };
    let rated = |cap: i64, rate: f64| ps(cap, rate, constant(2.0), json!([]), true);
    let mesh = |n: usize| json!({ "pos": vec![0.0; 2 * n], "idx": [0, 1, 2] });
    let quad = json!({});
    assert!(ram_room(&quad, &rated(16_383, 1e5)));
    assert!(!ram_room(&quad, &rated(16_384, 1e5)));
    assert!(ram_room(&quad, &rated(16_384, 10.0)));
    let big = json!({ "mesh": mesh(306) });
    assert!(ram_room(&big, &rated(214, 1e5)));
    assert!(ram_room(&big, &rated(1000, 68.0)));
    assert!(!ram_room(&big, &rated(1000, 69.0)));
    assert!(!ram_room(&big, &rated(1000, 500.0)));
    let multi = json!({ "mesh": mesh(3), "meshes": [mesh(3), Value::Null, mesh(400)] });
    assert!(ram_room(&multi, &rated(163, 1e5)));
    assert!(!ram_room(&multi, &rated(164, 1e5)));
    let open = json!({ "mesh": { "pos": vec![0.0; 2000], "idx": [0, 1] } });
    assert!(ram_room(&open, &rated(16_383, 1e5)));
    let burst = |count: f64, cycles: i64, gap: f64| json!([{ "time": 0.0, "countCurve": constant(count), "cycleCount": cycles, "repeatInterval": gap, "probability": 1.0 }]);
    assert!(!ram_room(
        &big,
        &ps(1000, 0.0, constant(1.0), burst(100.0, 1, 0.1), true)
    ));
    assert!(ram_room(
        &big,
        &ps(1000, 0.0, constant(1.0), burst(100.0, 1, 0.1), false)
    ));
    assert!(!ram_room(
        &big,
        &ps(1000, 0.0, constant(0.5), burst(10.0, 0, 0.1), true)
    ));
    assert!(ram_room(
        &big,
        &ps(1000, 0.0, constant(0.5), burst(10.0, 2, 0.1), true)
    ));
    assert!(!ram_room(
        &big,
        &ps(1000, 0.0, constant(0.5), burst(10.0, 8, 0.1), true)
    ));
    assert!(!ram_room(
        &big,
        &ps(1000, 0.0, constant(0.5), burst(10.0, 0, 0.0), true)
    ));
    let edge = |n: usize| json!({ "mesh": mesh(n) });
    let none = || json!([]);
    assert!(!ram_room(
        &edge(217),
        &ps(1000, 100.0, constant(1.9), none(), true)
    ));
    assert!(ram_room(
        &edge(217),
        &ps(1000, 99.88, constant(1.9), none(), true)
    ));
    assert!(!ram_room(
        &quad,
        &ps(20_000, 5456.0, constant(1.9), none(), true)
    ));
    assert!(ram_room(
        &quad,
        &ps(20_000, 5454.85, constant(1.9), none(), true)
    ));
    assert!(!ram_room(
        &edge(21_845),
        &ps(1000, 0.0, constant(158.9), none(), true)
    ));
    assert!(ram_room(
        &edge(21_845),
        &ps(1000, 0.0, constant(0.5), none(), true)
    ));
    assert!(!ram_room(
        &edge(62),
        &ps(2000, 1.0, constant(48.9), burst(20.0, 1, 0.0), true)
    ));
    assert!(ram_room(
        &edge(62),
        &ps(2000, 0.67, constant(48.9), burst(20.0, 1, 0.0), true)
    ));
    let two = |lo: f64, hi: f64| json!({ "minMaxState": 3, "minScalar": lo, "scalar": hi });
    assert!(ram_room(
        &big,
        &ps(1000, 68.0, two(0.5, 2.0), json!([]), true)
    ));
    assert!(!ram_room(
        &big,
        &ps(1000, 68.0, two(2.1, 0.5), json!([]), true)
    ));
    let keyed =
        json!({ "minMaxState": 1, "scalar": 1.0, "maxCurve": curve(&[(0.0, 0.1), (1.0, 0.1)]) });
    assert!(!ram_room(&big, &ps(1000, 1.0, keyed, json!([]), true)));
    let mut stretched = rated(1000, 1.0);
    assert!(ram_room(&big, &stretched));
    stretched["LifetimeByEmitterSpeedModule"] = json!({ "enabled": true });
    assert!(!ram_room(&big, &stretched));

    let marked = |ram: bool, cap: i64, rate: f64| {
        let mut o = if ram {
            ram_mesh_effect(&[0, 1, 3, 4, 34, 38], &[40], 0)
        } else {
            one_effect(true)
        };
        let ps = &mut o.get_mut(&20).unwrap().1;
        ps["InitialModule"]["maxNumParticles"] = json!(cap);
        ps["InitialModule"]["startLifetime"] = constant(5.0);
        ps["EmissionModule"]["rateOverTime"] = constant(rate);
        let c = collect(&o, &HashMap::new(), Options::default());
        assert_eq!(c.particles[0].ram.is_some(), ram);
        let s = &c.particles[0].json;
        let law = s["emitLaw"] == json!(true);
        assert_ne!(law, needs_of(s).contains(&"emitCount".to_string()), "{s}");
        law
    };
    assert!(marked(true, 16_383, 1e5));
    assert!(!marked(true, 20_000, 1e5));
    assert!(marked(true, 20_000, 10.0));
    assert!(marked(false, 20_000, 1e5));
}

#[test]
fn a_start_delay_is_handed_to_the_reader_in_the_systems_own_seconds_only_where_play_draws_it() {
    let exported = |edit: &dyn Fn(&mut Value), activator: f64| {
        let mut o = one_effect(true);
        edit(&mut o.get_mut(&20).unwrap().1);
        if activator > 0.0 {
            o.insert(
                7,
                (
                    114,
                    json!({ "_delayTime": activator, "m_GameObject": pptr(2) }),
                ),
            );
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        c.particles[0].json.clone()
    };
    let marked = |s: &Value| {
        let law = s["emitLaw"] == json!(true);
        assert_ne!(law, needs_of(s).contains(&"emitCount".to_string()), "{s}");
        law
    };
    let delayed = |sd: Value| move |ps: &mut Value| ps["startDelay"] = sd.clone();
    let two = |lo: f64, hi: f64| json!({ "minMaxState": 3, "minScalar": lo, "scalar": hi });

    let s = exported(&delayed(constant(0.1)), 0.0);
    assert!(marked(&s));
    assert_eq!(s["emitDelay"], json!([0.1]));
    assert_eq!(s["delay"].as_f64(), Some(0.1));
    let s = exported(&delayed(two(0.2, 0.0)), 0.0);
    assert!(marked(&s));
    assert_eq!(s["emitDelay"], json!([0.2, 0.0]));
    assert!(s["delayMin"].is_number());
    assert_eq!(
        exported(&delayed(two(0.3, 0.3)), 0.0)["emitDelay"],
        json!([0.3])
    );
    let s = exported(&delayed(constant(60.0)), 0.0);
    assert!(marked(&s) && s["emitDelay"] == json!([60.0]));
    for held in [
        constant(60.5),
        constant(-0.01),
        two(-0.1, 0.2),
        two(0.1, 61.0),
        json!({ "minMaxState": 1, "scalar": 0.0, "minScalar": 0.0 }),
        json!({ "minMaxState": 2, "scalar": 0.4, "minScalar": 0.0 }),
    ] {
        let s = exported(&delayed(held.clone()), 0.0);
        assert!(!marked(&s), "{held}");
        assert!(s.get("emitDelay").is_none(), "{held}");
    }
    let s = exported(&delayed(constant(0.0)), 0.0);
    assert!(marked(&s) && s.get("emitDelay").is_none());

    let warm = |looping: bool| {
        move |ps: &mut Value| {
            ps["startDelay"] = constant(0.4);
            ps["prewarm"] = json!(true);
            ps["looping"] = json!(looping);
        }
    };
    let s = exported(&warm(true), 0.0);
    assert!(marked(&s));
    assert!(s.get("emitDelay").is_none() && s.get("delay").is_none());
    assert!(!marked(&exported(&warm(false), 0.0)));

    let s = exported(
        &|ps: &mut Value| {
            ps["startDelay"] = constant(0.3);
            ps["simulationSpeed"] = json!(1.5);
        },
        0.0,
    );
    assert!(marked(&s));
    assert_eq!(s["emitDelay"], json!([0.3]));
    assert_eq!(s["delay"].as_f64(), Some(0.3 / 1.5));

    let s = exported(&delayed(constant(0.1)), 0.5);
    assert!(marked(&s));
    assert_eq!(s["emitDelay"], json!([0.1]));
    assert!(s["delay"].as_f64().unwrap() - 0.1 > 0.4);
}

#[test]
fn a_switched_off_activator_delays_nothing_and_a_switch_in_another_form_holds_its_system() {
    use unpacker::export::avg_effect::activation_delays;
    let story = |at: i64, delay: Value, enabled: Option<Value>| {
        let mut o = one_effect(true);
        let mut v = json!({ "_delayTime": delay, "m_GameObject": pptr(at) });
        if let Some(e) = enabled {
            v["m_Enabled"] = e;
        }
        o.insert(7, (114, v));
        let c = collect(&o, &HashMap::new(), Options::default());
        let Some(p) = c.particles.iter().find(|p| p.json["name"] == "rain") else {
            panic!("the system is exported for an activator on {at}");
        };
        p.json.clone()
    };
    let wake = |s: &Value| s["delay"].as_f64().unwrap_or(0.0);
    for at in [2, 1] {
        for on in [None, Some(json!(true)), Some(json!(1))] {
            let s = story(at, json!(1.0), on.clone());
            assert!((wake(&s) - 59.0 / 60.0).abs() < 1e-8, "{at} {on:?} {s}");
            assert_eq!(s["emitLaw"], json!(true), "{at} {on:?} {s}");
        }
        for off in [json!(false), json!(0)] {
            let s = story(at, json!(1.0), Some(off.clone()));
            assert!(wake(&s) == 0.0, "{at} {off} {s}");
            assert_eq!(s["emitLaw"], json!(true), "{at} {off} {s}");
            let s = story(at, json!(null), Some(off.clone()));
            assert!(
                !needs_of(&s).contains(&"fxDelayForm".to_string()),
                "{at} {off} {s}"
            );
            assert_eq!(s["emitLaw"], json!(true), "{at} {off} {s}");
        }
        for odd in [json!(2), json!(1.0), json!("1"), json!(null), json!(-1)] {
            let s = story(at, json!(1.0), Some(odd.clone()));
            assert!(
                needs_of(&s).contains(&"fxDelayForm".to_string()),
                "{at} {odd} {s}"
            );
            assert!(s.get("emitLaw").is_none(), "{at} {odd} {s}");
        }
    }
    let node_wake = |enabled: Value| {
        let mut o: Objects = HashMap::new();
        o.insert(
            7,
            (
                114,
                json!({ "_delayTime": 0.34, "m_GameObject": pptr(3), "m_Enabled": enabled }),
            ),
        );
        activation_delays(&o).get(&3).copied()
    };
    assert!(node_wake(json!(true)).is_some_and(|d| (d - 20.0 / 60.0).abs() < 1e-9));
    assert!(node_wake(json!(1)).is_some());
    assert_eq!(node_wake(json!(false)), None);
    assert_eq!(node_wake(json!(0)), None);
}

#[test]
fn an_unreadable_delay_two_levels_up_holds_the_system_and_one_above_a_spine_root_does_not() {
    let story = |delay: Value, spine: bool| {
        let mut o = one_effect(true);
        game_object(&mut o, 9, "top", true);
        transform(&mut o, 19, 9, 0);
        o.get_mut(&11).unwrap().1["m_Father"] = pptr(19);
        o.insert(
            7,
            (114, json!({ "_delayTime": delay, "m_GameObject": pptr(9) })),
        );
        if spine {
            o.insert(
                8,
                (
                    114,
                    json!({ "skeletonDataAsset": pptr(77), "m_GameObject": pptr(1) }),
                ),
            );
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        let Some(p) = c.particles.iter().find(|p| p.json["name"] == "rain") else {
            panic!("the system is exported (spine root {spine})");
        };
        p.json.clone()
    };
    let held = |s: &Value| needs_of(s).contains(&"fxDelayForm".to_string());
    let s = story(json!("inf"), false);
    assert!(held(&s), "{s}");
    assert!(s.get("emitLaw").is_none(), "{s}");
    let s = story(json!(0.5), false);
    assert!(!held(&s), "{s}");
    assert_eq!(s["emitLaw"], json!(true), "{s}");
    let s = story(json!("inf"), true);
    assert!(!held(&s), "{s}");
}

#[test]
fn a_third_sub_emitter_down_the_chain_and_a_lower_lifetime_curve_are_read_as_the_pre_roll_reads_them()
 {
    let marked = |edit: &dyn Fn(&mut Objects)| {
        let mut o = one_effect(true);
        for (go, tf, pid, name) in [
            (3, 13, 30, "ring"),
            (4, 14, 40, "spark"),
            (5, 15, 50, "ember"),
        ] {
            game_object(&mut o, go, name, true);
            transform(&mut o, tf, go, 12);
            particle_system(&mut o, pid, go);
        }
        let link = |pid: i64| {
            json!({ "enabled": true, "subEmitters": [
                { "emitter": pptr(pid), "type": 0, "properties": 0, "emitProbability": 1.0 }
            ] })
        };
        let parent = &mut o.get_mut(&20).unwrap().1;
        parent["prewarm"] = json!(true);
        parent["lengthInSec"] = json!(5.0);
        parent["SubModule"] = link(30);
        o.get_mut(&30).unwrap().1["SubModule"] = link(40);
        o.get_mut(&40).unwrap().1["SubModule"] = link(50);
        edit(&mut o);
        let c = collect(&o, &HashMap::new(), Options::default());
        let Some(first) = c.particles.iter().find(|p| p.json["name"] == "rain") else {
            panic!("the parent is exported");
        };
        let s = &first.json;
        let law = s["emitLaw"] == json!(true);
        assert_ne!(law, needs_of(s).contains(&"emitCount".to_string()), "{s}");
        law
    };
    let two_curves = |o: &mut Objects| {
        o.get_mut(&30).unwrap().1["InitialModule"]["startLifetime"] = json!({
            "minMaxState": 2, "scalar": 1.0, "minScalar": 1.0,
            "maxCurve": curve(&[(0.0, 1.0), (1.0, 1.0)]),
            "minCurve": curve(&[(0.0, 1.0), (1.0, 1.0)]),
        });
    };
    assert!(marked(&|_| {}));
    assert!(marked(&two_curves));
    for bad in [json!(null), json!("inf"), json!(true)] {
        assert!(
            !marked(&|o: &mut Objects| {
                o.get_mut(&50).unwrap().1["InitialModule"]["startLifetime"]["scalar"] = bad.clone();
            }),
            "third child {bad}"
        );
        assert!(
            !marked(&|o: &mut Objects| {
                two_curves(o);
                o.get_mut(&30).unwrap().1["InitialModule"]["startLifetime"]["minCurve"]["m_Curve"]
                    [0]["value"] = bad.clone();
            }),
            "lower curve key {bad}"
        );
    }
}

const ADVANCE: i64 = 1_369_540_917_083_035_942;
const TWEENER: i64 = 568_963_171_123_803_239;

fn scroller(script: i64, extra: Value) -> Value {
    let mut b = json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Script": pptr(script),
        "useSecondMap": 1, "secondMapName": "_DisturTex", "secondXSpeed": 0.4, "secondYSpeed": 0.0,
        "xspeed": 0.0, "yspeed": 0.0, "useSharedMaterial": 0, "extraMapSettings": [] });
    for (k, v) in extra.as_object().unwrap() {
        b[k] = v.clone();
    }
    b
}

fn bound_material(maps: &[&str]) -> Value {
    let mut envs = json!({});
    for m in maps {
        envs[*m] = json!({ "m_Texture": pptr(50) });
    }
    envs["_Unbound"] = json!({ "m_Texture": pptr(0) });
    json!({ "m_SavedProperties": { "m_TexEnvs": envs } })
}

/// The scroll behaviours write a texture offset every frame; a switched-on one that moves a map its material binds holds the system, a switched-off one, one that moves nothing and one whose map is unbound do not, and a field in a form the exporter does not read holds.
#[test]
fn a_scroll_behaviour_moves_an_offset_only_when_switched_on_and_aimed_at_a_bound_map() {
    let mat = bound_material(&["_MainTex", "_DisturTex"]);
    let mat = Some(&mat);
    for script in [ADVANCE, TWEENER] {
        for (extra, want) in [
            (json!({}), true),
            (json!({ "m_Enabled": true }), true),
            (json!({ "m_Enabled": false }), false),
            (json!({ "m_Enabled": 0 }), false),
            (json!({ "m_Enabled": "on" }), true),
            (json!({ "useSecondMap": 0 }), false),
            (json!({ "useSecondMap": false }), false),
            (json!({ "useSecondMap": 2 }), true),
            (json!({ "secondXSpeed": 0.0 }), false),
            (json!({ "secondXSpeed": 0.0, "secondYSpeed": -0.2 }), true),
            (json!({ "secondXSpeed": "fast" }), true),
            (json!({ "secondMapName": "_DissolveTex" }), false),
            (json!({ "secondMapName": "_Unbound" }), false),
            (json!({ "secondMapName": 7 }), true),
            (json!({ "useSecondMap": 0, "xspeed": 0.1 }), true),
            (json!({ "useSecondMap": 0, "yspeed": -0.1 }), true),
            (json!({ "extraMapSettings": [{}] }), true),
            (json!({ "extraMapSettings": "list" }), true),
            (json!({ "useSecondMap": 0, "extraMapSettings": [{}] }), true),
            (
                json!({ "useSecondMap": 0, "extraMapSettings": "list" }),
                true,
            ),
            (json!({ "useSecondMap": 0, "extraMapSettings": [] }), false),
            (json!({ "useSecondMap": 0, "useSharedMaterial": 1 }), true),
            (
                json!({ "useSecondMap": 0, "useSharedMaterial": true }),
                true,
            ),
        ] {
            let b = scroller(script, extra.clone());
            assert_eq!(uv_scroll_moves(&b, mat), want, "{script} {extra}");
        }
    }
    let main_only = scroller(ADVANCE, json!({ "useSecondMap": 0, "xspeed": 0.1 }));
    assert!(!uv_scroll_moves(
        &main_only,
        Some(&bound_material(&["_DisturTex"]))
    ));
    assert!(!uv_scroll_moves(&scroller(ADVANCE, json!({})), None));
    assert!(uv_scroll_moves(
        &scroller(ADVANCE, json!({ "useSharedMaterial": 1 })),
        None
    ));
}

/// A behaviour whose script is not one of the two scroll scripts but carries their fields is held whatever its values; one without them is not a scroll behaviour.
#[test]
fn an_unknown_script_with_the_scroll_fields_is_held_and_one_without_them_is_ignored() {
    let mat = bound_material(&["_DisturTex"]);
    let unknown = scroller(7, json!({ "secondXSpeed": 0.0, "useSecondMap": 0 }));
    assert!(uv_scroll_moves(&unknown, Some(&mat)));
    let mut off = unknown.clone();
    off["m_Enabled"] = json!(false);
    assert!(!uv_scroll_moves(&off, Some(&mat)));
    let rotation = json!({ "m_GameObject": pptr(2), "m_Enabled": 1,
        "m_Script": pptr(7_163_214_010_000_414_217), "_rotateTex1": 1.0, "angle1": 30.0 });
    assert!(!uv_scroll_moves(&rotation, Some(&mat)));
    assert!(!uv_scroll_moves(&json!({ "m_Enabled": 1 }), Some(&mat)));
}

/// The behaviour is looked up on the system's own object: one on another object does not hold it.
#[test]
fn only_a_scroll_behaviour_on_the_systems_own_object_holds_it() {
    let mat = bound_material(&["_DisturTex"]);
    let mut o = one_effect(true);
    o.insert(60, (114, scroller(ADVANCE, json!({}))));
    assert!(uv_scroll_held(&o, 2, Some(&mat)));
    assert!(!uv_scroll_held(&o, 1, Some(&mat)));
    o.insert(60, (115, scroller(ADVANCE, json!({}))));
    assert!(!uv_scroll_held(&o, 2, Some(&mat)));
}

/// Through the collector: a story system whose object carries a moving scroll behaviour takes `uvScrollScript`; switched off, or aimed at a map the material does not bind, it does not.
#[test]
fn a_collected_story_system_with_a_moving_scroll_behaviour_is_held_by_name() {
    let run = |extra: Value| {
        let mut o = one_effect(true);
        with_material(&mut o, "Torappu/Particles/Additive", "", json!({}));
        o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_DisturTex"] = json!({ "m_Texture": pptr(50), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
        o.insert(60, (114, scroller(ADVANCE, extra)));
        let c = collect(&o, &HashMap::new(), Options::default());
        needs(&c.particles[0].json).contains(&"uvScrollScript".to_string())
    };
    assert!(run(json!({})));
    assert!(!run(json!({ "m_Enabled": false })));
    assert!(!run(json!({ "secondMapName": "_DissolveTex" })));
}

fn full_scroller(script: i64, extra: Value) -> Value {
    let mut b = scroller(
        script,
        json!({ "keepInitOffset": 1, "tweenRepeat": 1, "tweenAnmTime": 1.0, "protectSecondUV": 0, "protectMainUV": 0 }),
    );
    for (k, v) in extra.as_object().unwrap() {
        b[k] = v.clone();
    }
    b
}

fn scroll_of(o: &Objects) -> UvScroll {
    uv_scroll(
        o,
        2,
        Some(&bound_material(&["_MainTex", "_DisturTex", "_DissolveTex"])),
    )
}

/// A lone switched-on scroll behaviour that moves only the bound `_DisturTex` of its renderer's own material copy is ported with its speeds, wrap, start and stop; the repeat flag wraps the advance class, the protect flag the plain one.
#[test]
fn a_lone_disturb_scroll_on_a_renderer_copy_is_ported_with_its_speeds_wrap_start_and_stop() {
    for (script, extra, want) in [
        (
            ADVANCE,
            json!({}),
            json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null }),
        ),
        (
            ADVANCE,
            json!({ "tweenRepeat": 0, "tweenAnmTime": 0.3 }),
            json!({ "speed": [0.4, 0.0], "fract": false, "keep": true, "stopAfter": 0.3 }),
        ),
        (
            ADVANCE,
            json!({ "keepInitOffset": false, "secondYSpeed": -0.2 }),
            json!({ "speed": [0.4, -0.2], "fract": true, "keep": false, "stopAfter": null }),
        ),
        (
            TWEENER,
            json!({}),
            json!({ "speed": [0.4, 0.0], "fract": false, "keep": true, "stopAfter": null }),
        ),
        (
            TWEENER,
            json!({ "protectSecondUV": true, "tweenRepeat": 0 }),
            json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null }),
        ),
    ] {
        let mut o = one_effect(true);
        o.insert(60, (114, full_scroller(script, extra.clone())));
        assert_eq!(scroll_of(&o), UvScroll::Port(want), "{script} {extra}");
    }
}

/// Every other mover is held: a shared managed material, another map, a main scroll beside the disturb one, extra maps, an unknown script, a switch or flag in a form not read, a missing flag, a non-number speed, and two movers on one object; a switched-off behaviour moves nothing.
#[test]
fn a_scroll_the_reader_does_not_advance_is_held_and_a_switched_off_one_is_still() {
    for (script, extra) in [
        (ADVANCE, json!({ "useSharedMaterial": 1 })),
        (ADVANCE, json!({ "secondMapName": "_DissolveTex" })),
        (TWEENER, json!({ "xspeed": 0.1 })),
        (ADVANCE, json!({ "extraMapSettings": [{}] })),
        (7, json!({})),
        (ADVANCE, json!({ "m_Enabled": "on" })),
        (ADVANCE, json!({ "keepInitOffset": "yes" })),
        (ADVANCE, json!({ "tweenRepeat": 2 })),
        (ADVANCE, json!({ "tweenRepeat": 0, "tweenAnmTime": "long" })),
        (TWEENER, json!({ "protectSecondUV": null })),
        (ADVANCE, json!({ "secondXSpeed": "fast" })),
    ] {
        let mut o = one_effect(true);
        o.insert(60, (114, full_scroller(script, extra.clone())));
        assert_eq!(scroll_of(&o), UvScroll::Held, "{script} {extra}");
    }
    let mut missing = full_scroller(ADVANCE, json!({}));
    missing.as_object_mut().unwrap().remove("keepInitOffset");
    let mut o = one_effect(true);
    o.insert(60, (114, missing));
    assert_eq!(scroll_of(&o), UvScroll::Held);
    let mut o = one_effect(true);
    o.insert(60, (114, full_scroller(ADVANCE, json!({}))));
    o.insert(61, (114, full_scroller(TWEENER, json!({}))));
    assert_eq!(scroll_of(&o), UvScroll::Held);
    let mut o = one_effect(true);
    o.insert(60, (114, full_scroller(ADVANCE, json!({ "m_Enabled": 0 }))));
    assert_eq!(scroll_of(&o), UvScroll::Still);
}

/// A behaviour on an object that does not wake with its prefab (inactive itself or under an inactive parent, or under a switched-on `_delayTime` activator above 0 s or in a form not read) is held; a switched-off activator does not hold it, and neither does one of exactly 0 s, on the object or above it, whose delayed call wakes the chain in the frame it was made.
#[test]
fn a_scroll_on_an_object_woken_after_its_prefab_is_held() {
    let ported = |o: &Objects| matches!(scroll_of(o), UvScroll::Port(_));
    let base = || {
        let mut o = one_effect(true);
        o.insert(60, (114, full_scroller(ADVANCE, json!({}))));
        o
    };
    assert!(ported(&base()));
    let mut o = base();
    game_object(&mut o, 2, "rain", false);
    assert!(!ported(&o));
    let mut o = base();
    game_object(&mut o, 1, "AVG_test_01", false);
    assert!(!ported(&o));
    for (at, delay, on, want) in [
        (1, json!(0.5), json!(1), false),
        (1, json!(0.0), json!(1), true),
        (2, json!(0.0), json!(1), true),
        (1, json!(-0.0), json!(1), true),
        (1, json!(0), json!(1), true),
        (1, json!(1e-9), json!(1), false),
        (1, json!("nan"), json!(1), false),
        (1, Value::Null, json!(1), false),
        (1, json!(0.0), json!("on"), true),
        (1, json!(0.5), json!(0), true),
    ] {
        let mut o = base();
        o.insert(
            62,
            (
                114,
                json!({ "m_GameObject": pptr(at), "m_Enabled": on, "_delayTime": delay }),
            ),
        );
        assert_eq!(ported(&o), want, "{at} {delay} {on}");
    }
}

/// Through the collector: an origin or anchor particle with a bound disturb map takes the block and the listed need (both programs add the material's `_DisturTex_ST` to the texcoord in the vertex stage, where the script writes it); a program with no disturb port stays held, and an origin one whose material binds no disturb map scrolls nothing.
#[test]
fn a_collected_origin_particle_carries_the_scroll_block_and_others_stay_held() {
    let run = |shader: &str, disturb: bool| {
        let mut o = one_effect(true);
        with_material(&mut o, shader, "", json!({ "_IntensityU": 0.1 }));
        with_main(&mut o);
        if disturb {
            o.insert(43, (28, json!({ "m_Name": "noise" })));
            o.get_mut(&30).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_DisturTex"] = json!({ "m_Texture": pptr(43), "m_Scale": { "x": 1.0, "y": 1.5 }, "m_Offset": { "x": 0.25, "y": 0.0 } });
        }
        o.insert(60, (114, full_scroller(ADVANCE, json!({}))));
        let c = collect(&o, &HashMap::new(), Options::default());
        let s = c.particles[0].json.clone();
        (needs(&s), s.get("uvScroll").cloned())
    };
    let (n, block) = run("Torappu/Particles/Disturb/Disturb Origin", true);
    assert!(
        n.contains(&"uvScroll".to_string()) && !n.contains(&"uvScrollScript".to_string()),
        "{n:?}"
    );
    assert_eq!(
        block,
        Some(json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null }))
    );
    let (n, block) = run("Torappu/Particles/Disturb/Disturb Anchor", true);
    assert!(
        n.contains(&"uvScroll".to_string()) && !n.contains(&"uvScrollScript".to_string()),
        "{n:?}"
    );
    assert_eq!(
        block,
        Some(json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null }))
    );
    let (n, block) = run("Torappu/Particles/Additive", true);
    assert!(
        n.contains(&"uvScrollScript".to_string()) && !n.contains(&"uvScroll".to_string()),
        "{n:?}"
    );
    assert_eq!(block, None);
    let (n, block) = run("Torappu/Particles/Disturb/Disturb Origin", false);
    assert!(
        !n.contains(&"uvScrollScript".to_string()) && !n.contains(&"uvScroll".to_string()),
        "{n:?}"
    );
    assert_eq!(block, None);
}

/// At the effect's end a ported scroll stays only on an origin or anchor system with a disturb texture off any clip-switched chain; the others go back to `uvScrollScript`, their block removed.
#[test]
fn a_ported_scroll_off_the_origin_port_or_on_a_switched_chain_returns_to_the_hold() {
    let node = |parent: Option<usize>| json!({ "name": "n", "parent": parent, "active": true });
    let block = json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null });
    let sys = |name: &str, node: usize, kind: &str, disturb: Value| json!({ "name": name, "node": node, "storyNeeds": ["stepAge", "uvScroll"], "uvScroll": block, "ram": { "kind": kind, "disturbTex": disturb } });
    let mut meta = json!({
        "anim": {
            "nodes": [node(None), node(Some(0)), node(Some(0)), node(Some(2))],
            "clips": [{ "name": "c", "length": 1.0, "loop": false, "tracks": [{ "node": 2, "prop": "active", "keys": [[[0.0, 1.0], [0.5, 0.0]]] }] }],
        },
        "systems": [
            sys("kept", 1, "origin", json!(2)),
            sys("anchor", 1, "anchor", json!(2)),
            sys("disturb", 1, "disturb", json!(2)),
            sys("bare", 1, "origin", Value::Null),
            sys("switched", 3, "origin", json!(2)),
        ],
    });
    settle_uv_scroll(&mut meta);
    let s = &meta["systems"];
    for kept in &s.as_array().unwrap()[..2] {
        assert_eq!(kept["uvScroll"], block);
        assert_eq!(
            needs(kept),
            vec!["stepAge".to_string(), "uvScroll".to_string()]
        );
    }
    for held in s.as_array().unwrap().iter().skip(2) {
        assert!(held.get("uvScroll").is_none(), "{held}");
        assert_eq!(
            needs(held),
            vec!["stepAge".to_string(), "uvScrollScript".to_string()],
            "{held}"
        );
    }
}

/// Modules the stage route neither draws nor reads hold a stage system by name when they are on.
#[test]
fn a_stage_system_with_a_lifetime_by_speed_collision_trigger_or_external_forces_module_is_held() {
    for (module, what) in [
        ("LifetimeByEmitterSpeedModule", "lifetimeByEmitterSpeed"),
        ("CollisionModule", "collision"),
        ("TriggerModule", "trigger"),
        ("ExternalForcesModule", "externalForces"),
    ] {
        for (on, want) in [(true, true), (false, false)] {
            let mut sys = json!({ "renderMode": "billboard" });
            let ps = json!({ module: { "enabled": on } });
            story_renderer(&mut sys, &ps, &json!({}), 0, false);
            assert_eq!(
                needs(&sys).contains(&what.to_string()),
                want,
                "{module} {on}"
            );
        }
    }
    let mut sys = json!({ "renderMode": "billboard" });
    story_renderer(&mut sys, &json!({}), &json!({}), 0, false);
    assert!(needs(&sys).is_empty(), "{sys}");
}

/// A texture sheet that mirrors cells at random or leaves the first texcoord channel out is held under `sheetMode`, with a sheet or without one; the defaults draw.
#[test]
fn a_texture_sheet_that_flips_cells_or_skips_the_first_uv_channel_is_held() {
    let fot = json!({ "minMaxState": 0, "scalar": 0.5, "minScalar": 0.0 });
    let base = || uv(fot.clone(), constant(0.0), (2, 2));
    for (k, v, want) in [
        ("flipU", json!(0.0), false),
        ("flipU", json!(0.5), true),
        ("flipV", json!(1.0), true),
        ("flipV", json!("x"), true),
        ("uvChannelMask", json!(-1), false),
        ("uvChannelMask", json!(1), false),
        ("uvChannelMask", json!(3), false),
        ("uvChannelMask", json!(2), true),
        ("uvChannelMask", json!(0), true),
        ("uvChannelMask", json!(null), true),
    ] {
        let mut m = base();
        m[k] = v.clone();
        let sys = sheet_of(m.clone());
        assert_eq!(
            needs(&sys).contains(&"sheetMode".to_string()),
            want,
            "{k} {v}"
        );
        let mut bare = json!({});
        story_sheet(&mut bare, &json!({ "UVModule": m.clone() }));
        assert_eq!(
            needs(&bare).contains(&"sheetMode".to_string()),
            want,
            "{k} {v} bare"
        );
        m["enabled"] = json!(false);
        assert!(
            !needs(&sheet_of(m)).contains(&"sheetMode".to_string()),
            "{k} {v} off"
        );
    }
}

/// A ring buffer keeps or loops particles past their lifetime with or without a sort mode: an unsorted stage system with one is held `arrayRing` and takes no array order.
#[test]
fn an_unsorted_stage_system_with_a_ring_buffer_is_held() {
    for (mode, want) in [(0, false), (1, true), (2, true)] {
        let mut o = one_effect(true);
        renderer(&mut o, 0);
        o.get_mut(&20).unwrap().1["ringBufferMode"] = json!(mode);
        let c = collect(&o, &HashMap::new(), Options::default());
        let s = &c.particles[0].json;
        assert_eq!(needs(s).contains(&"arrayRing".to_string()), want, "{mode}");
        assert!(s["arrayOrder"].is_null(), "{mode}");
    }
    let mut o = one_effect(true);
    o.get_mut(&20).unwrap().1["InitialModule"]["ringBufferMode"] = json!(1);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(needs(&c.particles[0].json).contains(&"arrayRing".to_string()));
}

/// Renderer switches the stage route draws at one value only: a stretched quad that does not turn with its stretch direction, a mask interaction and a sorting layer other than the default hold the system by name.
#[test]
fn a_stage_renderer_off_the_drawn_stretch_turn_mask_or_sorting_layer_is_held() {
    for (mode, renderer, want) in [
        (
            "stretch",
            json!({ "m_RotateWithStretchDirection": false }),
            Some("stretchRotate"),
        ),
        (
            "stretch",
            json!({ "m_RotateWithStretchDirection": 0 }),
            Some("stretchRotate"),
        ),
        (
            "stretch",
            json!({ "m_RotateWithStretchDirection": "no" }),
            Some("stretchRotate"),
        ),
        (
            "stretch",
            json!({ "m_RotateWithStretchDirection": true }),
            None,
        ),
        (
            "stretch",
            json!({ "m_RotateWithStretchDirection": 1 }),
            None,
        ),
        ("stretch", json!({}), None),
        (
            "billboard",
            json!({ "m_RotateWithStretchDirection": false }),
            None,
        ),
        (
            "billboard",
            json!({ "m_MaskInteraction": 1 }),
            Some("maskInteraction"),
        ),
        (
            "none",
            json!({ "m_MaskInteraction": 2 }),
            Some("maskInteraction"),
        ),
        (
            "mesh",
            json!({ "m_MaskInteraction": "inside" }),
            Some("maskInteraction"),
        ),
        ("billboard", json!({ "m_MaskInteraction": 0 }), None),
        (
            "billboard",
            json!({ "m_SortingLayerID": 3 }),
            Some("sortingLayer"),
        ),
        (
            "billboard",
            json!({ "m_SortingLayerID": -1_234_567 }),
            Some("sortingLayer"),
        ),
        (
            "billboard",
            json!({ "m_SortingLayer": 1 }),
            Some("sortingLayer"),
        ),
        (
            "billboard",
            json!({ "m_SortingLayerID": 0, "m_SortingLayer": 0 }),
            None,
        ),
    ] {
        let mut sys = json!({ "renderMode": mode });
        story_renderer(&mut sys, &json!({}), &renderer, 0, false);
        let got: Vec<String> = needs(&sys)
            .into_iter()
            .filter(|n| ["stretchRotate", "maskInteraction", "sortingLayer"].contains(&n.as_str()))
            .collect();
        let want: Vec<String> = want.into_iter().map(ToString::to_string).collect();
        assert_eq!(got, want, "{mode} {renderer}");
    }
}

/// A shape type the runtime lays out is drawn; the shells, donut, rectangle, the renderer and sprite shapes and a type in no form read hold the system as `shapeType`, and a switched-off shape module holds nothing.
#[test]
fn a_shape_type_outside_the_ten_the_runtime_lays_out_is_held() {
    let axes = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
    let held = |shape: Value| {
        let mut sys = json!({ "renderMode": "billboard" });
        story_spawn(
            &mut sys,
            &json!({ "ShapeModule": shape }),
            axes,
            100.0,
            false,
        );
        needs(&sys).contains(&"shapeType".to_string())
    };
    for ty in 0..=20_i64 {
        let want = !matches!(ty, 0 | 2 | 4 | 5 | 6 | 8 | 10 | 12 | 15 | 16);
        assert_eq!(
            held(json!({ "enabled": true, "type": ty, "radius": { "value": 1.0 } })),
            want,
            "{ty}"
        );
    }
    assert!(held(json!({ "enabled": true })));
    assert!(held(json!({ "enabled": true, "type": "Donut" })));
    assert!(!held(json!({ "enabled": false, "type": 17 })));
}

/// A UI head on a texture filtered above one anisotropy level, or at a level in a form not read, is held as `uiTextureFilter`, as the ported material's gate holds it; an absent or unit level draws.
#[test]
fn a_ui_head_on_an_anisotropic_texture_is_held_by_its_filter() {
    let m = json!({
        "_shaderName": UI_SPRITE_PROGRAM,
        "m_SavedProperties": {
            "m_Colors": { "_TintColor": { "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 } },
            "m_Floats": { "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0 },
        },
    });
    for (sampler, want) in [
        (json!([1, 0, 0]), false),
        (json!([1, 0, 0, 1]), false),
        (json!([1, 0, 0, 1, 1]), false),
        (json!([1, 0, 0, 1, 2]), true),
        (json!([1, 0, 0, 4, 16]), true),
        (json!([1, 0, 0, 1, null]), true),
    ] {
        let mut s = json!({ "tex": 0, "blend": "normal", "renderMode": "billboard" });
        ui_head_holds(&mut s, Some(&m), Some([5, 10]), Some(&sampler));
        let n = needs(&s);
        assert_eq!(
            n.contains(&"uiTextureFilter".to_string()),
            want,
            "{sampler}"
        );
        assert!(n.contains(&"uiHeadBlend".to_string()), "{sampler}");
    }
    let mut bare = json!({ "tex": null });
    ui_head_holds(
        &mut bare,
        Some(&m),
        Some([5, 10]),
        Some(&json!([1, 0, 0, 1, 2])),
    );
    assert!(needs(&bare).is_empty());
}

/// The end of the export settles every ported scroll: after `hold_and_count` a system on a switched chain is back on `uvScrollScript` and one off it keeps its block.
#[test]
fn the_export_end_returns_a_ported_scroll_on_a_switched_chain_to_the_hold() {
    let block = json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null });
    let sys = |node: usize| json!({ "name": "s", "node": node, "storyNeeds": ["uvScroll"], "uvScroll": block, "ram": { "kind": "origin", "disturbTex": 0 } });
    let mut meta = json!({
        "anim": {
            "nodes": [
                { "name": "root", "parent": null, "active": true },
                { "name": "a", "parent": 0, "active": true },
                { "name": "b", "parent": 0, "active": true },
            ],
            "clips": [{ "name": "c", "length": 1.0, "loop": false, "tracks": [{ "node": 2, "prop": "active", "keys": [[[0.0, 1.0], [0.5, 0.0]]] }] }],
        },
        "systems": [sys(1), sys(2)],
    });
    hold_and_count(&mut meta, "avg_test_01", &[], &mut Summary::default());
    assert_eq!(meta["systems"][0]["uvScroll"], block);
    assert!(meta["systems"][1].get("uvScroll").is_none());
    assert!(needs(&meta["systems"][1]).contains(&"uvScrollScript".to_string()));
    assert!(!needs(&meta["systems"][1]).contains(&"uvScroll".to_string()));
}

#[test]
fn an_emitter_reading_its_velocity_takes_the_px_of_a_unit_and_a_scripted_velocity_is_held() {
    let ps = |rod: Value, mode: i64| json!({ "emitterVelocityMode": mode, "EmissionModule": { "rateOverDistance": rod } });
    let read = |sys: Value, ps: Value| {
        let mut sys = sys;
        emitter_reads(&mut sys, &ps);
        sys
    };
    let plain = json!({ "name": "a" });
    assert_eq!(
        read(plain.clone(), ps(constant(0.2), 1))["emitterUnit"],
        json!(100.0)
    );
    assert_eq!(
        read(plain.clone(), ps(two_constants(0.1, 0.3), 0))["emitterUnit"],
        json!(100.0)
    );
    assert!(
        read(plain.clone(), ps(constant(0.0), 1))
            .get("emitterUnit")
            .is_none()
    );
    let inherit = json!({ "inheritVelocity": { "mode": "initial", "k": 0.1 } });
    assert_eq!(
        read(inherit.clone(), ps(constant(0.0), 1))["emitterUnit"],
        json!(100.0)
    );
    let current = json!({ "inheritVelocity": { "mode": "current", "k": 0.1 } });
    assert!(
        read(current, ps(constant(0.0), 1))
            .get("emitterUnit")
            .is_none()
    );
    let child =
        json!({ "subEmitterOf": "parent", "inheritVelocity": { "mode": "initial", "k": 0.1 } });
    let kid = read(child, ps(constant(0.2), 2));
    assert!(kid.get("emitterUnit").is_none());
    assert!(!needs_of(&kid).contains(&"emitterVelocity".to_string()));
    let custom = read(inherit, ps(constant(0.2), 2));
    assert!(needs_of(&custom).contains(&"emitterVelocity".to_string()));
    assert!(!needs_of(&read(plain, ps(constant(0.2), 1))).contains(&"emitterVelocity".to_string()));
}

#[test]
fn a_shader_system_emitting_over_distance_fits_the_vertex_cap_only_by_its_engine_cap() {
    let ps = |cap: i64, rod: f64| {
        json!({
            "lengthInSec": 1.0,
            "looping": true,
            "InitialModule": { "maxNumParticles": cap, "startLifetime": constant(2.0) },
            "EmissionModule": { "rateOverTime": constant(10.0), "rateOverDistance": constant(rod), "m_Bursts": [] },
        })
    };
    let quad = json!({});
    assert!(ram_room(&quad, &ps(16_384, 0.0)));
    assert!(!ram_room(&quad, &ps(16_384, 0.5)));
    assert!(ram_room(&quad, &ps(16_383, 0.5)));
}

#[test]
fn a_canvas_system_emitting_over_distance_stays_on_the_old_count_and_reads_no_emitter_velocity() {
    let mut sys = json!({ "emitLaw": true, "emitDelay": [0.1], "emitterUnit": 100.0, "rateOverDistance": { "mode": "const", "v": 0.002 }, "storyNeeds": [] });
    ui_distance(&mut sys, false);
    assert!(
        sys.get("emitLaw").is_none()
            && sys.get("emitDelay").is_none()
            && sys.get("emitterUnit").is_none()
    );
    assert!(needs_of(&sys).contains(&"emitCount".to_string()));
    let mut still = json!({ "emitLaw": true, "emitterUnit": 100.0, "rateOverDistance": { "mode": "const", "v": 0.0 }, "storyNeeds": [] });
    ui_distance(&mut still, false);
    assert_eq!(still["emitLaw"], json!(true));
    assert!(still.get("emitterUnit").is_none());
    assert!(!needs_of(&still).contains(&"emitCount".to_string()));
}

#[test]
fn a_counted_local_prewarm_canvas_system_right_under_its_uiparticle_keeps_its_distance_count() {
    let sys = json!({ "simulationSpace": "local", "prewarm": true, "looping": true, "emitLaw": true, "emitterUnit": 100.0, "rateOverDistance": { "mode": "const", "v": 0.005 }, "storyNeeds": [] });
    let kept = |s: &Value, direct: bool| -> bool {
        let mut s = s.clone();
        ui_distance(&mut s, direct);
        s["emitterUnit"] == 100.0
            && s["emitLaw"] == json!(true)
            && !needs_of(&s).contains(&"emitCount".to_string())
    };
    assert!(kept(&sys, true));
    assert!(!kept(&sys, false));
    let edits = [
        ("simulationSpace", json!("world")),
        ("prewarm", json!(false)),
        ("looping", json!(false)),
        ("emitLaw", Value::Null),
        ("emitterUnit", Value::Null),
        ("delay", json!(0.5)),
        ("rateOverDistance", json!({ "mode": "const", "v": 0.0 })),
    ];
    for (k, v) in edits {
        let mut s = sys.clone();
        s[k] = v;
        assert!(!kept(&s, true), "{k}");
    }
    let mut unplaced = sys.clone();
    unplaced.as_object_mut().unwrap().remove("emitterUnit");
    ui_distance(&mut unplaced, true);
    assert!(unplaced.get("emitLaw").is_none());
    assert!(needs_of(&unplaced).contains(&"emitCount".to_string()));
}

#[test]
fn a_counted_world_canvas_system_under_its_uiparticle_counts_distance_without_a_prewarm() {
    let sys = json!({ "simulationSpace": "world", "looping": true, "emitLaw": true, "emitterUnit": 100.0, "rateOverDistance": { "mode": "const", "v": 0.06 }, "storyNeeds": [] });
    let kept = |s: &Value, direct: bool| -> bool {
        let mut s = s.clone();
        ui_distance(&mut s, direct);
        s["emitterUnit"] == 100.0
            && s["emitLaw"] == json!(true)
            && !needs_of(&s).contains(&"emitCount".to_string())
    };
    assert!(kept(&sys, true));
    assert!(!kept(&sys, false));
    let mut warm = sys.clone();
    warm["prewarm"] = json!(false);
    assert!(kept(&warm, true));
    let edits = [
        ("simulationSpace", json!("local")),
        ("prewarm", json!(true)),
        ("emitLaw", Value::Null),
        ("emitterUnit", Value::Null),
        ("rateOverDistance", json!({ "mode": "const", "v": 0.0 })),
    ];
    for (k, v) in edits {
        let mut s = sys.clone();
        s[k] = v;
        assert!(!kept(&s, true), "{k}");
    }
    let mut free = sys.clone();
    free["emitLaw"] = Value::Null;
    ui_distance(&mut free, true);
    assert!(free.get("emitterUnit").is_none());
    assert!(!needs_of(&free).contains(&"emitCount".to_string()));
}

/// The end of the export hands a ported culling that has no local frame back to the bounds hold.
#[test]
fn the_export_end_gives_a_ported_culling_without_a_local_frame_back_to_the_bounds_hold() {
    let block = json!({ "pause": false, "grow": [0.0, 0.71], "life": 7.0 });
    let mut meta = json!({
        "anim": { "nodes": [], "clips": [] },
        "systems": [{ "name": "flat", "culling": block, "storyNeeds": ["culling"] }],
    });
    hold_and_count(&mut meta, "avg_test_01", &[], &mut Summary::default());
    assert!(meta["systems"][0].get("culling").is_none());
    let needs = needs_of(&meta["systems"][0]);
    assert!(needs.contains(&"cullBounds".to_string()));
    assert!(!needs.contains(&"culling".to_string()));
}

/// A story system under a culling mode that its particles or its procedural box decide is held for the bounds when no box is ported.
#[test]
fn a_story_system_the_culling_rule_cannot_port_reaches_its_file_held_for_the_bounds() {
    let held = |edit: &dyn Fn(&mut Value)| {
        let mut o = one_effect(true);
        renderer(&mut o, 0);
        edit(&mut o.get_mut(&20).unwrap().1);
        let c = collect(&o, &HashMap::new(), Options::default());
        let s = &c.particles[0].json;
        assert!(s.get("culling").is_none(), "{s}");
        needs_of(s).contains(&"cullBounds".to_string())
    };
    assert!(held(&|ps: &mut Value| {
        ps["cullingMode"] = json!(1);
        ps["moveWithTransform"] = json!(1);
    }));
    assert!(held(&|ps: &mut Value| {
        ps["cullingMode"] = json!(1);
        ps["ForceModule"] = json!({ "randomizePerFrame": 1 });
    }));
    assert!(!held(&|ps: &mut Value| {
        ps["cullingMode"] = json!(3);
        ps["ForceModule"] = json!({ "randomizePerFrame": 1 });
        ps["moveWithTransform"] = json!(1);
    }));
}

const GRAB_SIMPLE_REF: &str = "CAB-0123:-1758258675629777672";
const GRAB_ONCE_REF: &str = "CAB-0123:4399242718276132190";
const GRAB_SIMPLE: &str = "Torappu/Particles/Disturb/Disturb GrabPass";
const GRAB_ONCE: &str = "Torappu/Particles/Disturb/Disturb GrabPassOnce";

/// A mesh-mode system on `shader_ref`'s program: its material's floats and maps (a map is the path id of a texture in `o`, or one it lacks).
fn grab_effect(
    shader: &str,
    shader_ref: &str,
    floats: Value,
    keywords: &str,
    maps: &[(&str, i64)],
) -> Objects {
    let mut o = one_effect(true);
    with_material(&mut o, shader, keywords, floats);
    o.get_mut(&31).unwrap().1["m_RenderMode"] = json!(4);
    let mat = &mut o.get_mut(&30).unwrap().1;
    mat["_shaderRef"] = json!(shader_ref);
    for (slot, pid) in maps {
        mat["m_SavedProperties"]["m_TexEnvs"][*slot] = json!({ "m_Texture": pptr(*pid), "m_Scale": { "x": 3.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.5 } });
    }
    o.insert(40, (28, json!({ "m_Name": "noise", "m_Width": 2, "m_Height": 2, "m_TextureSettings": { "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0 } })));
    o.insert(41, (28, json!({ "m_Name": "mask", "m_Width": 2, "m_Height": 2, "m_TextureSettings": { "m_FilterMode": 1, "m_WrapU": 1, "m_WrapV": 2 }, "m_MipCount": 1 })));
    o
}

/// Both programs the stage draws: a mesh system on them carries its `grab` block, the shader's defaults where the material saved nothing, the two maps by their pointers and the px of one unit; it takes no blend need and its need is the one the runtime lists.
#[test]
fn a_mesh_system_on_a_grab_program_the_stage_draws_carries_its_block() {
    let o = grab_effect(
        GRAB_SIMPLE,
        GRAB_SIMPLE_REF,
        json!({ "_Intensity": 0.04 }),
        "",
        &[("_DisturTex", 40)],
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let sys = &c.particles[0].json;
    assert_eq!(sys["grab"]["kind"], "simple");
    assert_eq!(sys["grab"]["intensity"], 0.04);
    assert_eq!(sys["grab"]["distST"], json!([3.0, 1.0, 0.0, 0.5]));
    assert_eq!(sys["grab"]["maskST"], json!([1.0, 1.0, 0.0, 0.0]));
    assert!(sys["grab"]["unit"].as_f64().unwrap() > 0.0);
    assert!(sys["grab"]["disturTex"].is_null() && sys["grab"]["maskTex"].is_null());
    let grabbed: Vec<String> = needs(sys)
        .into_iter()
        .filter(|n| n.starts_with("grab") || n == "blendFactors")
        .collect();
    assert_eq!(grabbed, vec!["grabPass".to_string()]);
    let mut drawn = sys.clone();
    unpacker::export::avg_effect::draw_state(&mut drawn, Some(3100), Some([1, 0]));
    assert_eq!(drawn["blendOps"], json!([1, 0]));
    assert!(!needs(&drawn).contains(&"blendFactors".to_string()));
    let mut other = sys.clone();
    other.as_object_mut().unwrap().remove("grab");
    unpacker::export::avg_effect::draw_state(&mut other, Some(3100), Some([1, 0]));
    assert!(needs(&other).contains(&"blendFactors".to_string()));
    let pointers: Vec<(&str, Option<i64>)> = c.particles[0]
        .story_texs
        .iter()
        .map(|t| (t.0, t.1))
        .collect();
    assert_eq!(
        pointers,
        vec![
            (STORY_TEXTURE_POINTERS[2], Some(40)),
            (STORY_TEXTURE_POINTERS[3], None)
        ]
    );
    assert!(unhonoured(&o, &c.particles).grab_pass.is_empty());

    let o = grab_effect(
        GRAB_ONCE,
        GRAB_ONCE_REF,
        json!({ "_Intensity": 0.1, "_DirMode": 4.0, "_Mask": 1.0 }),
        "",
        &[("_DisturTex", 40), ("_MaskTex", 41)],
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let g = &c.particles[0].json["grab"];
    assert_eq!(
        (g["kind"].clone(), g["dirMode"].clone(), g["mask"].clone()),
        (json!("once"), json!(4.0), json!(1.0))
    );
    assert_eq!(
        (
            g["dirUV"].clone(),
            g["centerUV"].clone(),
            g["invert"].clone(),
            g["maskIntensity"].clone(),
            g["polarRadius"].clone()
        ),
        (
            json!([1.0, 1.0]),
            json!([0.5, 0.5]),
            json!(0.0),
            json!(1.0),
            json!(1.0)
        )
    );
    assert_eq!(
        (g["dir"].clone(), g["center"].clone()),
        (json!([1.0, 1.0, 1.0]), json!([0.5, 0.5, 1.0]))
    );
    let maps: Vec<Option<i64>> = c.particles[0].story_texs.iter().map(|t| t.1).collect();
    assert_eq!(maps, vec![Some(40), Some(41)]);
}

/// A keyword, a map in no staged bundle, a sampler the stage has no mode for (a mip chain, a point filter, a wrap past Mirror, anisotropy), a program that is none of the two, or a system that is not a mesh keeps no block and is held for a reason no runtime lists,
#[test]
fn a_grab_system_the_stage_cannot_draw_is_held_by_a_name_no_runtime_lists() {
    let held = |o: &Objects| {
        let c = collect(o, &HashMap::new(), Options::default());
        let sys = &c.particles[0].json;
        assert!(sys.get("grab").is_none(), "{sys}");
        assert!(c.particles[0].story_texs.is_empty());
        let n = needs(sys);
        (
            n.contains(&"grabPassHeld".to_string()),
            n.contains(&"grabPass".to_string()),
        )
    };
    let base = || {
        grab_effect(
            GRAB_SIMPLE,
            GRAB_SIMPLE_REF,
            json!({ "_Intensity": 0.04 }),
            "",
            &[("_DisturTex", 40)],
        )
    };
    assert_eq!(
        held(&grab_effect(
            GRAB_SIMPLE,
            GRAB_SIMPLE_REF,
            json!({}),
            "CUSTOMDATA",
            &[("_DisturTex", 40)]
        )),
        (true, false)
    );
    assert_eq!(
        held(&grab_effect(
            GRAB_SIMPLE,
            GRAB_SIMPLE_REF,
            json!({}),
            "",
            &[("_DisturTex", 999)]
        )),
        (true, false)
    );
    assert_eq!(
        held(&grab_effect(
            GRAB_SIMPLE,
            "CAB-0123:692086676307572490",
            json!({}),
            "",
            &[("_DisturTex", 40)]
        )),
        (true, false)
    );
    assert_eq!(
        held(&grab_effect(GRAB_SIMPLE, "no ref", json!({}), "", &[])),
        (true, false)
    );
    for (key, value) in [
        ("m_MipCount", json!(5)),
        (
            "m_TextureSettings",
            json!({ "m_FilterMode": 0, "m_WrapU": 0, "m_WrapV": 0 }),
        ),
        (
            "m_TextureSettings",
            json!({ "m_FilterMode": 1, "m_WrapU": 3, "m_WrapV": 0 }),
        ),
        (
            "m_TextureSettings",
            json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0, "m_Aniso": 4 }),
        ),
    ] {
        let mut o = base();
        o.get_mut(&40).unwrap().1[key] = value;
        assert_eq!(held(&o), (true, false), "{key}");
    }
    let mut o = base();
    o.get_mut(&31).unwrap().1["m_RenderMode"] = json!(0);
    assert_eq!(held(&o), (true, false));
}
