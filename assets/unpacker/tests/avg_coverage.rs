use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    ExternalMisses, Options, collect, external_main_ungated, fold_noise_amounts, shared_fx_files,
    unhonoured,
};
use unpacker::export::fx_textures::is_fx_bundle;
use unpacker::export::particles::WHITE_TEX_PID;

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn game_object(o: &mut Objects, go: i64, name: &str) {
    o.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
}

fn transform(o: &mut Objects, tf: i64, go: i64, father: i64, pos: [f64; 3]) {
    o.insert(
        tf,
        (
            4,
            json!({
                "m_GameObject": pptr(go),
                "m_Father": pptr(father),
                "m_LocalPosition": { "x": pos[0], "y": pos[1], "z": pos[2] },
                "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
                "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 },
            }),
        ),
    );
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v })
}

fn system(o: &mut Objects, pid: i64, go: i64, rate: f64, bursts: Value) {
    o.insert(
        pid,
        (
            198,
            json!({
                "m_GameObject": pptr(go),
                "lengthInSec": 5.0,
                "looping": true,
                "InitialModule": {
                    "enabled": true,
                    "maxNumParticles": 1000,
                    "startLifetime": constant(0.3),
                    "startSpeed": constant(0.0),
                    "startSize": constant(0.1),
                },
                "EmissionModule": { "enabled": true, "rateOverTime": constant(rate), "m_Bursts": bursts },
            }),
        ),
    );
}

#[test]
fn shared_fx_bundles_are_found_beside_the_input_and_not_twice() {
    let root = std::env::temp_dir().join(format!("avg_cov_refs_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&root);
    let star = root.join("refs/fx/texture/star.ab");
    let material = root.join("refs/fx/material.ab");
    let effect = root.join("avg/effects/background/avg_x_01.ab");
    for f in [&star, &material, &effect] {
        std::fs::create_dir_all(f.parent().unwrap()).unwrap();
        std::fs::write(f, b"").unwrap();
    }
    std::fs::write(root.join("refs/fx/notes.txt"), b"").unwrap();
    let canon = |p: &PathBuf| p.canonicalize().unwrap();
    assert_eq!(
        shared_fx_files(&root.join("avg/effects")),
        vec![canon(&material), canon(&star)]
    );
    assert_eq!(
        shared_fx_files(&effect),
        vec![canon(&material), canon(&star)]
    );
    assert!(shared_fx_files(&root).is_empty());
    let _ = std::fs::remove_dir_all(&root);
}

#[test]
fn fx_bundles_match_under_windows_separators() {
    assert!(is_fx_bundle(Path::new(
        r"\\?\C:\Temp\refs\fx\texture\star.ab"
    )));
    assert!(is_fx_bundle(Path::new(
        r"C:\ArkAssets\dynchars\char_x\effect.ab"
    )));
    assert!(!is_fx_bundle(Path::new(r"C:\Temp\refs\fx\notes.txt")));
}

#[test]
fn external_misses_count_and_name_the_bundles() {
    let mut a = ExternalMisses::default();
    assert!(a.is_empty());
    a.texture("CAB-aa");
    a.material("CAB-bb");
    let mut total = ExternalMisses::default();
    total.add(&a);
    total.add(&a);
    assert_eq!((total.textures, total.materials), (2, 2));
    assert_eq!(
        total.to_string(),
        "textures 2, materials 2 (in CAB-aa x2, CAB-bb x2)"
    );
}

#[test]
fn only_an_additive_story_material_skips_the_opacity_gate() {
    let add = json!({ "_shaderName": "Torappu/Particles/Additive" });
    let blend = json!({ "_shaderName": "Torappu/Particles/AlphaBlend" });
    assert!(external_main_ungated(true, &add));
    assert!(!external_main_ungated(false, &add));
    assert!(!external_main_ungated(true, &blend));
}

/// One Ram/Disturb system whose material declares `_MainTex` and binds nothing there.
fn unbound_main(shader: &str) -> Objects {
    let mut o = Objects::new();
    game_object(&mut o, 1, "AVG_test_01");
    transform(&mut o, 11, 1, 0, [0.0; 3]);
    game_object(&mut o, 2, "flow 01");
    transform(&mut o, 12, 2, 11, [0.0; 3]);
    system(&mut o, 20, 2, 10.0, json!([]));
    o.insert(
        30,
        (
            21,
            json!({
                "m_Name": "mat",
                "_shaderName": shader,
                "m_SavedProperties": {
                    "m_TexEnvs": {
                        "_MainTex": { "m_Texture": pptr(0) },
                        "_DissolveTex": { "m_Texture": pptr(0) },
                    },
                    "m_Floats": { "_DstBlend": 1.0 },
                    "m_Colors": { "_MainColor": { "r": 0.5, "g": 0.5, "b": 0.5, "a": 0.5 } },
                },
            }),
        ),
    );
    o.insert(
        31,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Enabled": true, "m_Materials": [pptr(30)], "m_RenderMode": 0 }),
        ),
    );
    o
}

#[test]
fn an_unbound_main_texture_samples_the_shaders_white_default() {
    let white = "Torappu/Particles/Ram/Disturb(CustomData)";
    let mut defaults = HashMap::new();
    defaults.insert(
        (white.to_string(), "_MainTex".to_string()),
        "white".to_string(),
    );
    defaults.insert(
        ("Torappu/Test/BlackMain".to_string(), "_MainTex".to_string()),
        "black".to_string(),
    );
    unpacker::export::shader_map::set_shader_tex_defaults(defaults);

    let c = collect(&unbound_main(white), &HashMap::new(), Options::default());
    let p = &c.particles[0];
    let ram = p.ram.as_ref().expect("ram block");
    assert_eq!(ram.texs[0].0, "mainTex");
    assert_eq!(ram.texs[0].1, Some(WHITE_TEX_PID));
    let tex = ram.texs[0].2.as_ref().unwrap();
    assert_eq!(
        (tex["m_Width"].as_u64(), tex["m_Height"].as_u64()),
        (Some(8), Some(8))
    );
    assert_eq!(p.tex_pid, Some(WHITE_TEX_PID));
    assert!(p.mat_tex_slots.is_none());

    let black = "Torappu/Test/BlackMain";
    let mut o = unbound_main(black);
    o.get_mut(&30).unwrap().1["_shaderName"] = json!(format!("{black}/Ram/x"));
    let c = collect(&o, &HashMap::new(), Options::default());
    let ram = c.particles[0].ram.as_ref().expect("ram block");
    assert_eq!(
        ram.texs[0].1, None,
        "a shader with no white default stays unbound"
    );
    assert_eq!(c.particles[0].tex_pid, None);
}

#[test]
fn noise_position_amount_scales_both_axes() {
    let ps = json!({ "NoiseModule": {
        "enabled": true,
        "separateAxes": true,
        "strength": constant(0.8),
        "strengthY": constant(0.1),
        "positionAmount": constant(0.5),
    } });
    let mut sys = json!({ "noise": { "strength": 80.0, "strengthY": 10.0, "frequency": 0.5, "scrollSpeed": 0.0 } });
    fold_noise_amounts(&mut sys, &ps);
    assert!((sys["noise"]["strength"].as_f64().unwrap() - 40.0).abs() < 1e-9);
    assert!((sys["noise"]["strengthY"].as_f64().unwrap() - 5.0).abs() < 1e-9);

    let mut sys = json!({ "noise": { "strength": 0.0, "strengthY": 10.0 } });
    fold_noise_amounts(&mut sys, &ps);
    assert!((sys["noise"]["strengthY"].as_f64().unwrap() - 5.0).abs() < 1e-9);

    let plain = json!({ "NoiseModule": { "enabled": true, "strength": constant(0.8) } });
    let mut sys = json!({ "noise": { "strength": 80.0 } });
    fold_noise_amounts(&mut sys, &plain);
    assert_eq!(sys["noise"], json!({ "strength": 80.0 }));
}

/// A still box emitter (`splash`) whose Birth sub-emitter (`ring`, shape off, speed 0) bursts one
/// particle at its time 0, and a second root where the parent moves.
fn sub_emitter_prefab(parent_speed: f64) -> Objects {
    let mut o = Objects::new();
    game_object(&mut o, 1, "AVG_rain_test");
    transform(&mut o, 11, 1, 0, [0.0; 3]);
    game_object(&mut o, 2, "splash");
    transform(&mut o, 12, 2, 11, [0.0, -2.0, 0.0]);
    game_object(&mut o, 3, "ring");
    transform(&mut o, 13, 3, 12, [0.5, 0.0, 0.0]);
    system(&mut o, 20, 2, 100.0, json!([]));
    system(
        &mut o,
        30,
        3,
        0.0,
        json!([{ "time": 0.0, "countCurve": constant(1.0), "cycleCount": 1, "probability": 1.0 }]),
    );
    let parent = &mut o.get_mut(&20).unwrap().1;
    parent["InitialModule"]["startSpeed"] = constant(parent_speed);
    parent["ShapeModule"] = json!({
        "enabled": true, "type": 5,
        "m_Scale": { "x": 12.8, "y": 1.0, "z": 0.0 },
        "m_Position": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Rotation": { "x": 0.0, "y": 0.0, "z": 0.0 },
    });
    parent["SubModule"] = json!({ "enabled": true, "subEmitters": [
        { "emitter": pptr(30), "type": 0, "properties": 0, "emitProbability": 1.0 }
    ] });
    o.get_mut(&30).unwrap().1["lengthInSec"] = json!(1.0);
    o
}

/// Unity plays a sub-emitter only from its parent's particles: the child keeps its own emission under the need, and the parent lists the link by the child's id.
#[test]
fn a_sub_emitter_child_is_held_and_its_parent_lists_the_link() {
    for parent_speed in [0.0, 3.0] {
        let c = collect(
            &sub_emitter_prefab(parent_speed),
            &HashMap::new(),
            Options::default(),
        );
        let by_name = |n: &str| c.particles.iter().find(|p| p.json["name"] == n).unwrap();
        let (parent, ring) = (by_name("splash"), by_name("ring"));
        assert_eq!(ring.json["subEmitterOf"], "splash");
        assert_eq!(ring.json["storyNeeds"], json!(["subEmitter"]));
        assert_eq!(ring.json["emitLaw"], json!(true));
        assert_eq!(ring.json["subId"], json!(0));
        assert_eq!(ring.json["subLife"], json!(0.3));
        assert_eq!(
            ring.json["emission"]["rate"],
            json!({ "mode": "const", "v": 0.0 })
        );
        assert_eq!(ring.json["emission"]["bursts"][0]["count"], json!(1));
        assert_ne!(ring.json["pos"], parent.json["pos"]);
        assert_eq!(
            parent.json["subLinks"],
            json!([{ "child": "ring", "childId": 0, "type": "birth", "probability": 1.0, "inherit": 0 }])
        );
        assert!(parent.json.get("subEmitters").is_none_or(Value::is_null));
        assert!(parent.json.get("storyNeeds").is_none());
        assert_eq!(c.sub_emitters.len(), 1);
        assert_eq!(
            c.sub_emitters[0].to_string(),
            "ring <- splash birth need: subEmitter"
        );
    }
}

/// A parent whose renderer is off still simulates and leads its children: it is exported undrawn. Without a sub-emitter such a system is dropped.
#[test]
fn an_unseen_parent_is_exported_undrawn() {
    let mut o = sub_emitter_prefab(0.0);
    o.insert(
        40,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Enabled": false, "m_RenderMode": 0 }),
        ),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let by_name = |n: &str| c.particles.iter().find(|p| p.json["name"] == n).unwrap();
    assert_eq!(by_name("splash").json["renderMode"], "none");
    assert!(by_name("splash").json["trail"].is_null());
    assert_eq!(by_name("splash").json["subLinks"][0]["childId"], json!(0));
    assert_eq!(by_name("ring").json["storyNeeds"], json!(["subEmitter"]));

    o.get_mut(&20).unwrap().1["SubModule"]["enabled"] = json!(false);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.particles.iter().all(|p| p.json["name"] != "splash"));
}

/// A child is held under a need of its own when its parent is not exported and when the link is not a plain Birth; one with a shape that would lie flat takes the 3D spawn, the frame the runtime turns along the parent particle's velocity.
#[test]
fn a_sub_emitter_the_runtime_cannot_seat_is_held_by_name() {
    let needs = |o: &Objects| {
        let c = collect(o, &HashMap::new(), Options::default());
        c.particles
            .iter()
            .find(|p| p.json["name"] == "ring")
            .map(|p| p.json["storyNeeds"].clone())
            .unwrap()
    };
    let has = |v: &Value, n: &str| v.as_array().is_some_and(|a| a.iter().any(|x| x == n));

    let mut orphan = sub_emitter_prefab(0.0);
    orphan.get_mut(&20).unwrap().1["InitialModule"]["enabled"] = json!(false);
    assert!(has(&needs(&orphan), "subEmitterOrphan"));

    let mut death = sub_emitter_prefab(0.0);
    death.get_mut(&20).unwrap().1["SubModule"]["subEmitters"][0]["type"] = json!(2);
    assert!(has(&needs(&death), "subEmitterKind"));

    let mut inherits = sub_emitter_prefab(0.0);
    inherits.get_mut(&20).unwrap().1["SubModule"]["subEmitters"][0]["properties"] = json!(1);
    assert!(has(&needs(&inherits), "subEmitterKind"));

    let mut shaped = sub_emitter_prefab(0.0);
    shaped.get_mut(&30).unwrap().1["ShapeModule"] = json!({
        "enabled": true, "type": 10, "radius": { "value": 1.0 }, "arc": { "value": 360.0 },
        "m_Scale": { "x": 1.0, "y": 1.0, "z": 1.0 },
        "m_Position": { "x": 0.0, "y": 0.0, "z": 0.0 },
        "m_Rotation": { "x": 0.0, "y": 0.0, "z": 0.0 },
    });
    let shaped = needs(&shaped);
    assert!(
        has(&shaped, "spawn3") && has(&shaped, "depth") && !has(&shaped, "subEmitterFlat"),
        "{shaped}"
    );

    let plain = needs(&sub_emitter_prefab(0.0));
    for n in [
        "subEmitterOrphan",
        "subEmitterKind",
        "subEmitterFlat",
        "arrayChild",
        "arrayOrder",
    ] {
        assert!(!has(&plain, n));
    }

    let mut sorted = sub_emitter_prefab(0.0);
    sorted.insert(
        31,
        (
            199,
            json!({ "m_GameObject": pptr(3), "m_Enabled": true, "m_SortMode": 3 }),
        ),
    );
    let sorted = needs(&sorted);
    assert!(
        has(&sorted, "arrayOrder") && has(&sorted, "arrayChild"),
        "{sorted}"
    );
}

/// An entry that names no system links nothing.
#[test]
fn a_sub_emitter_entry_with_no_system_is_ignored() {
    let mut o = sub_emitter_prefab(0.0);
    o.get_mut(&20).unwrap().1["SubModule"]["subEmitters"] = json!([
        { "emitter": pptr(0), "type": 0, "properties": 0, "emitProbability": 1.0 }
    ]);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(c.sub_emitters.is_empty());
    assert!(
        c.particles
            .iter()
            .all(|p| p.json.get("subEmitterOf").is_none())
    );
}

#[test]
fn a_sorted_renderer_exports_its_sort_mode() {
    let mut o = unbound_main("Torappu/Particles/AlphaBlend");
    o.get_mut(&31).unwrap().1["m_SortMode"] = json!(3);
    o.get_mut(&20).unwrap().1["InheritVelocityModule"] =
        json!({ "enabled": true, "m_Mode": 0, "m_Curve": constant(0.1) });
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(c.particles[0].json["sortMode"], 3);
    assert!(c.particles[0].json.get("inheritVelocity").is_none());
    o.get_mut(&20).unwrap().1["moveWithTransform"] = json!(1);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(
        c.particles[0].json["inheritVelocity"],
        json!({ "mode": "initial", "k": 0.1 })
    );
    assert!(unhonoured(&o, &c.particles).inherit_velocity.is_empty());
    o.get_mut(&20).unwrap().1["InheritVelocityModule"] = json!({ "enabled": true, "m_Mode": 0, "m_Curve": { "minMaxState": 3, "minScalar": -0.15, "scalar": 0.1 } });
    let c = collect(&o, &HashMap::new(), Options::default());
    assert_eq!(
        c.particles[0].json["inheritVelocity"],
        json!({ "mode": "initial", "k": 0.1, "kMin": -0.15 })
    );
    assert_eq!(
        c.particles[0].json["storyNeeds"],
        json!(["inheritRange", "arrayOrder"])
    );
    assert_eq!(c.particles[0].json["arrayOrder"], 0.3);
    assert!(unhonoured(&o, &c.particles).inherit_velocity.is_empty());
    for iv in [
        json!({ "enabled": true, "m_Mode": 1, "m_Curve": constant(0.1) }),
        json!({ "enabled": true, "m_Mode": 1, "m_Curve": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.1 } }),
        json!({ "enabled": true, "m_Mode": 0, "m_Curve": { "minMaxState": 1, "scalar": 0.1 } }),
    ] {
        o.get_mut(&20).unwrap().1["InheritVelocityModule"] = iv;
        let c = collect(&o, &HashMap::new(), Options::default());
        assert!(c.particles[0].json.get("inheritVelocity").is_none());
        assert_eq!(
            c.particles[0].json["storyNeeds"],
            json!(["inheritVelocity", "arrayOrder"])
        );
        assert_eq!(unhonoured(&o, &c.particles).inherit_velocity.len(), 1);
    }
    let c = collect(
        &unbound_main("Torappu/Particles/AlphaBlend"),
        &HashMap::new(),
        Options::default(),
    );
    assert!(c.particles[0].json.get("sortMode").is_none());
}

#[test]
fn an_anchor_program_shows_its_main_texture() {
    for shader in [
        "Torappu/Particles/Disturb/Disturb Anchor",
        "Torappu/Particles/Disturb/Disturb Origin",
    ] {
        let c = collect(&unbound_main(shader), &HashMap::new(), Options::default());
        assert_eq!(c.particles[0].json["displayTex"], true, "{shader}");
    }
    let c = collect(
        &unbound_main("Torappu/Particles/Disturb/Disturb GrabPass"),
        &HashMap::new(),
        Options::default(),
    );
    assert!(
        c.particles[0]
            .json
            .get("displayTex")
            .is_none_or(Value::is_null)
    );
}
