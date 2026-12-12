use serde_json::Value;
use std::collections::{HashMap, HashSet};
use unpacker::export::avg_effect::{
    MaterialPort, UiParticleFrame, UiParticleSet, export_ui_particles,
};
use unpacker::export::avg_ui::{BlendFactor, particle_material_ported, set_ui_shader_states};

type Objects = HashMap<i64, (i32, Value)>;

struct Cut {
    objects: Objects,
    node: i64,
    systems: Vec<i64>,
    scale3d: [f64; 3],
}

fn cut(prefab: &str) -> Cut {
    cut_in("ui_particle_node.json", prefab)
}

fn cut_in(file: &str, prefab: &str) -> Cut {
    let path = format!("{}/tests/assets/{file}", env!("CARGO_MANIFEST_DIR"));
    let all: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let c = all["cuts"]
        .as_array()
        .unwrap()
        .iter()
        .find(|c| c["prefab"] == prefab)
        .unwrap();
    let objects = c["objects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|o| {
            let class = i32::try_from(o["class"].as_i64().unwrap()).unwrap();
            (o["pid"].as_i64().unwrap(), (class, o["v"].clone()))
        })
        .collect();
    Cut {
        objects,
        node: c["node"].as_i64().unwrap(),
        systems: serde_json::from_value(c["systems"].clone()).unwrap(),
        scale3d: serde_json::from_value(c["scale3D"].clone()).unwrap(),
    }
}

fn written(c: &Cut, outer: f64, tag: &str) -> (UiParticleSet, Value) {
    written_on(c, outer, tag, true)
}

fn written_on(c: &Cut, outer: f64, tag: &str, planar: bool) -> (UiParticleSet, Value) {
    written_with(c, outer, tag, planar, &HashSet::new())
}

fn written_with(
    c: &Cut,
    outer: f64,
    tag: &str,
    planar: bool,
    depth_keyed: &HashSet<i64>,
) -> (UiParticleSet, Value) {
    written_moved(c, outer, tag, planar, depth_keyed, &HashSet::new(), false)
}

fn written_moved(
    c: &Cut,
    outer: f64,
    tag: &str,
    planar: bool,
    depth_keyed: &HashSet<i64>,
    depth_moved: &HashSet<i64>,
    world_follow: bool,
) -> (UiParticleSet, Value) {
    written_port(
        c,
        tag,
        planar,
        depth_keyed,
        depth_moved,
        world_follow,
        None,
        outer,
    )
}

#[allow(clippy::too_many_arguments)]
fn written_port(
    c: &Cut,
    tag: &str,
    planar: bool,
    depth_keyed: &HashSet<i64>,
    depth_moved: &HashSet<i64>,
    world_follow: bool,
    ported_material: Option<MaterialPort>,
    outer: f64,
) -> (UiParticleSet, Value) {
    let dir = std::env::temp_dir().join(format!("ui_particle_export_{tag}_{}", std::process::id()));
    let owners: HashMap<i64, usize> = c
        .systems
        .iter()
        .map(|p| {
            (
                c.objects[p].1["m_GameObject"]["m_PathID"].as_i64().unwrap(),
                7,
            )
        })
        .collect();
    let local = HashMap::new();
    let frame = UiParticleFrame {
        clip_shaders: None,
        gravity_world: true,
        world_follow,
        owners: &owners,
        local_pos: &local,
        ported_material,
        planar,
        depth_keyed,
        depth_moved,
    };
    let set = export_ui_particles(
        &c.objects,
        &HashMap::new(),
        c.node,
        &c.systems,
        c.scale3d,
        outer,
        &frame,
        &dir,
        "p0",
    );
    let file = set.file.clone().expect("a particles file");
    let meta = serde_json::from_str(&std::fs::read_to_string(dir.join(file)).unwrap()).unwrap();
    let _ = std::fs::remove_dir_all(&dir);
    (set, meta)
}

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

#[test]
fn a_stretched_ui_system_reaches_its_file_on_the_lane_with_its_modules_and_the_laws_count_not_held_by_its_stretch()
 {
    let (set, meta) = written(&cut("act3mainss_02"), 1.0, "stretch");
    assert_eq!(set.drawn, ["blood_point1"]);
    assert!(set.left_out.is_empty(), "{:?}", set.left_out);
    let s = &meta["systems"][0];
    assert_eq!(s["name"], "blood_point1");
    assert_eq!(s["renderMode"], "stretch");
    assert_eq!(s["uiNode"], 7);
    assert_eq!(
        (&s["blend"], &s["maxParticles"]),
        (&Value::from("normal"), &Value::from(23))
    );
    assert!(
        !needs(s)
            .iter()
            .any(|n| n == "uiDepthModule" || n == "uiStretchBake"),
        "{:?}",
        needs(s)
    );
    let mods = &s["uiLane"]["mods"];
    assert_eq!(mods["seed"], Value::from(324_223_295_u64));
    assert_eq!(mods["noise"]["octaves"], Value::from(3));
    assert_eq!(
        mods["limit"]["magnitude"],
        serde_json::json!(["two", 0.0, 1.0])
    );
    assert!(mods["gravity"].is_object() && mods["velocity"].is_object());
    assert_eq!(
        (&s["uiSort"], &s["emitLaw"]),
        (&Value::from(0), &Value::from(true))
    );
    assert_eq!(s["stretch"]["cameraVelocityScale"], Value::from(0.0));
    let set_renderer = |c: &mut Cut, key: &str, to: Value| {
        let go = c.objects[&c.systems[0]].1["m_GameObject"].clone();
        let pid = c
            .objects
            .iter()
            .find(|(_, (k, v))| *k == 199 && v["m_GameObject"] == go)
            .map(|(p, _)| *p)
            .unwrap();
        c.objects.get_mut(&pid).unwrap().1[key] = to;
    };
    let mut camera = cut("act3mainss_02");
    set_renderer(&mut camera, "m_CameraVelocityScale", Value::from(0.5));
    let (_, meta) = written(&camera, 1.0, "stretch_camera");
    assert!(
        needs(&meta["systems"][0])
            .iter()
            .any(|n| n == "uiStretchBake")
    );
    let mut pivoted = cut("act3mainss_02");
    set_renderer(
        &mut pivoted,
        "m_Pivot",
        serde_json::json!({ "x": 0.0, "y": 0.0, "z": 0.25 }),
    );
    let (_, meta) = written(&pivoted, 1.0, "stretch_pivot");
    assert!(
        needs(&meta["systems"][0])
            .iter()
            .any(|n| n == "uiStretchBake")
    );
    assert!(
        !needs(s)
            .iter()
            .any(|n| n == "uiVelocityBake" || n == "uiStretchUnit")
    );
    assert_eq!(
        s["stretch"]["unit"].as_f64().unwrap().to_bits(),
        100.0_f64.to_bits()
    );
}

#[test]
fn a_ui_system_between_two_blend_gradients_reaches_its_file_marked_for_the_pair_read() {
    let mut c = cut("act3mainss_01");
    let ps = c.systems[0];
    let smoke = |c: &Cut, tag: &str| {
        let (set, meta) = written(c, 1.0, tag);
        assert_eq!(set.drawn, ["smoke_1"]);
        meta["systems"][0].clone()
    };
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    let one = smoke(&c, "pair_one");
    assert!(one["colorOverLife"]["bakePair"].is_null());
    assert!(!has(&one, "uiColorPair") && !has(&one, "uiColorDraw"));
    let g = &mut c.objects.get_mut(&ps).unwrap().1["ColorModule"]["gradient"];
    let max = g["maxGradient"].clone();
    g["minMaxState"] = Value::from(3);
    g["minGradient"] = max;
    g["minGradient"]["key1"]["a"] = Value::from(0.25);
    let two = smoke(&c, "pair_two");
    assert_eq!(two["colorOverLife"]["bakePair"], Value::from(true));
    assert!(
        has(&two, "uiColorPair") && has(&two, "colorTwoGradients") && !has(&two, "uiColorDraw")
    );
    assert_eq!(
        two["colorOverLife"]["keysMin"]["a"][1][1],
        Value::from(0.25)
    );
    c.objects.get_mut(&ps).unwrap().1["ColorModule"]["gradient"]["minGradient"]["m_Mode"] =
        Value::from(1);
    let fixed = smoke(&c, "pair_fixed");
    assert!(fixed["colorOverLife"]["bakePair"].is_null());
    assert!(
        has(&fixed, "uiColorDraw") && has(&fixed, "colorFixedPair") && !has(&fixed, "uiColorPair")
    );
}

#[test]
fn a_ui_system_whose_start_colour_is_between_two_gradients_reaches_its_file_held() {
    let c = cut("act3mainss_01");
    let ps = c.systems[0];
    let start = |state: i64, tag: &str| {
        let moved = edited(&c, |o| {
            o.get_mut(&ps).unwrap().1["InitialModule"]["startColor"]["minMaxState"] =
                Value::from(state);
        });
        let (set, meta) = written(&moved, 1.0, tag);
        assert_eq!(set.drawn, ["smoke_1"]);
        needs(&meta["systems"][0])
            .iter()
            .any(|n| n == "startTwoGradients")
    };
    assert!(!start(0, "start_one"));
    assert!(start(3, "start_two"));
}

#[test]
fn a_ui_systems_size_limit_is_written_on_the_particles_own_size() {
    let c = cut("act3mainss_01");
    assert_eq!(c.scale3d, [10.0; 3]);
    for (outer, limit, tag) in [(1.0, 1920.0_f64, "limit1"), (1.5, 1920.0, "limit15")] {
        let (set, meta) = written(&c, outer, tag);
        assert_eq!(set.drawn, ["smoke_1"]);
        let s = &meta["systems"][0];
        assert_eq!(
            s["maxWorldSize"].as_f64().unwrap().to_bits(),
            limit.to_bits(),
            "outer {outer}"
        );
        assert!(needs(s).iter().any(|n| n == "maxWorldSize"));
        assert!(
            !needs(s)
                .iter()
                .any(|n| n == "maxWorldSizeUnknown" || n == "uiStretchBake")
        );
        assert!(needs(s).iter().any(|n| n == "uiLane"));
        assert!(!needs(s).iter().any(|n| n.starts_with("uiDepth")));
        assert_eq!(s["uiSort"], Value::from(0));
    }
}

#[test]
fn a_flat_ui_system_reaches_its_file_with_the_bakes_order_and_a_tilt_or_a_feeder_holds_it() {
    let c = cut_in("ui_particle_sort.json", "act49side_01");
    let (set, meta) = written_on(&c, 1.0, "flat", true);
    assert_eq!(set.drawn, ["glow_02"]);
    let s = &meta["systems"][0];
    assert_eq!(
        (&s["uiSort"], &s["blend"]),
        (&Value::from(0), &Value::from("normal"))
    );
    assert!(s["sortMode"].is_null() && s["arrayOrder"].as_f64().is_some_and(|v| v > 0.0));
    for need in ["uiSort", "arrayOrder", "stepAge"] {
        assert!(
            needs(s).iter().any(|n| n == need),
            "{need} missing from {:?}",
            needs(s)
        );
    }
    assert!(
        !needs(s)
            .iter()
            .any(|n| n.starts_with("uiDepth") || n == "arrayStillborn")
    );
    let depth = |c: &Cut, planar: bool, tag: &str| {
        let (_, meta) = written_on(c, 1.0, tag, planar);
        let s = &meta["systems"][0];
        assert!(s["uiSort"].is_null() && s["arrayOrder"].is_null(), "{tag}");
        needs(s).iter().any(|n| n == "uiDepthChain")
    };
    assert!(depth(&c, false, "frame"));
    let ps = c.systems[0];
    let go = c.objects[&ps].1["m_GameObject"]["m_PathID"]
        .as_i64()
        .unwrap();
    let transforms: Vec<i64> = c
        .objects
        .iter()
        .filter(|(_, (class, _))| matches!(class, 4 | 224))
        .map(|(k, _)| *k)
        .collect();
    assert!(transforms.len() >= 3);
    for (i, tf) in transforms.iter().enumerate() {
        for axis in ["x", "y"] {
            let mut tilted = Cut {
                objects: c.objects.clone(),
                systems: c.systems.clone(),
                ..c
            };
            tilted.objects.get_mut(tf).unwrap().1["m_LocalRotation"][axis] = Value::from(1e-9);
            assert!(
                depth(&tilted, true, &format!("tilt{i}{axis}")),
                "transform {tf} {axis}"
            );
        }
        let mut spun = Cut {
            objects: c.objects.clone(),
            systems: c.systems.clone(),
            ..c
        };
        spun.objects.get_mut(tf).unwrap().1["m_LocalRotation"]["z"] = Value::from(0.6);
        spun.objects.get_mut(tf).unwrap().1["m_LocalRotation"]["w"] = Value::from(0.8);
        let (_, meta) = written_on(&spun, 1.0, &format!("spin{i}"), true);
        assert_eq!(
            meta["systems"][0]["uiSort"],
            Value::from(0),
            "transform {tf} turned in the plane"
        );
    }
    let mut fed = Cut {
        objects: c.objects.clone(),
        systems: c.systems.clone(),
        ..c
    };
    let mut feeder = c.objects[&ps].1.clone();
    feeder["SubModule"]["subEmitters"] =
        serde_json::json!([{ "emitter": { "m_FileID": 0, "m_PathID": ps } }]);
    feeder["m_GameObject"]["m_PathID"] = Value::from(go + 1);
    fed.objects.insert(ps + 1, (198, feeder));
    assert!(depth(&fed, true, "fed"));
}

#[test]
fn a_ui_system_sorted_by_age_reaches_its_file_with_the_bakes_order() {
    let c = cut_in("ui_particle_sort.json", "act3mainss_02");
    let (set, meta) = written_on(&c, 1.0, "age", true);
    assert_eq!(set.drawn, ["smoke_right"]);
    let s = &meta["systems"][0];
    assert_eq!(
        (&s["uiSort"], &s["sortMode"]),
        (&Value::from(3), &Value::from(3))
    );
    assert!(s["arrayOrder"].as_f64().is_some_and(|v| v > 0.0));
    assert!(
        needs(s).iter().any(|n| n == "uiSort")
            && !needs(s).iter().any(|n| n.starts_with("uiDepth"))
    );
    let (_, off) = written_on(&c, 1.0, "ageframe", false);
    assert!(off["systems"][0]["uiSort"].is_null());
    assert!(
        needs(&off["systems"][0])
            .iter()
            .any(|n| n == "uiDepthChain")
    );
    assert!(off["systems"][0]["arrayOrder"].as_f64().is_some());
}

#[test]
fn a_lifted_ui_system_that_can_lose_a_newborn_in_a_batch_is_held_for_its_array() {
    let mut c = cut_in("ui_particle_sort.json", "act49side_01");
    let ps = c.systems[0];
    let v = &mut c.objects.get_mut(&ps).unwrap().1;
    for k in ["scalar", "minScalar"] {
        v["InitialModule"]["startLifetime"][k] = Value::from(0.001);
    }
    v["EmissionModule"]["rateOverTime"]["scalar"] = Value::from(500.0);
    let (_, meta) = written_on(&c, 1.0, "stillborn", true);
    let s = &meta["systems"][0];
    assert_eq!(s["uiSort"], Value::from(0));
    assert!(
        needs(s).iter().any(|n| n == "arrayStillborn"),
        "{:?}",
        needs(s)
    );
}

fn edited(c: &Cut, f: impl FnOnce(&mut Objects)) -> Cut {
    let mut objects = c.objects.clone();
    f(&mut objects);
    Cut {
        objects,
        node: c.node,
        systems: c.systems.clone(),
        scale3d: c.scale3d,
    }
}

#[test]
fn a_ui_system_whose_particle_cap_reaches_the_clients_vertex_limit_reaches_its_file_held_and_unsorted()
 {
    for (file, prefab) in [
        ("ui_particle_sort.json", "act49side_01"),
        ("ui_particle_sort.json", "act3mainss_02"),
    ] {
        let c = cut_in(file, prefab);
        let ps = c.systems[0];
        for (cap, limited) in [
            (1, false),
            (16_383, false),
            (16_384, true),
            (0, true),
            (-3, true),
        ] {
            let capped = edited(&c, |o| {
                o.get_mut(&ps).unwrap().1["InitialModule"]["maxNumParticles"] = Value::from(cap);
            });
            let (_, meta) = written_on(&capped, 1.0, "vertex limit", true);
            let s = &meta["systems"][0];
            let tag = format!("{prefab} {cap}");
            assert_eq!(
                needs(s).iter().any(|n| n == "uiVertexLimit"),
                limited,
                "{tag}"
            );
            if cap != 1 {
                assert_eq!(s["uiSort"].is_null(), limited, "{tag}");
            }
        }
    }
}

#[test]
fn a_local_ui_system_whose_chain_scales_depth_to_nothing_reaches_its_file_in_the_bakes_order() {
    let c = cut("act3mainss_01");
    let ps = c.systems[0];
    let go = c.objects[&ps].1["m_GameObject"]["m_PathID"]
        .as_i64()
        .unwrap();
    let own = *c
        .objects
        .iter()
        .find(|(_, (class, v))| {
            matches!(class, 4 | 224) && v["m_GameObject"]["m_PathID"].as_i64() == Some(go)
        })
        .unwrap()
        .0;
    let parent = c.objects[&own].1["m_Father"]["m_PathID"].as_i64().unwrap();
    assert!(c.objects.contains_key(&parent));
    assert_eq!(c.objects[&own].1["m_LocalScale"]["z"].as_f64(), Some(1.0));
    let held = |c: &Cut, keyed: &[i64], tag: &str| {
        let (_, meta) = written_with(c, 1.0, tag, true, &keyed.iter().copied().collect());
        let s = &meta["systems"][0];
        let holds: Vec<String> = needs(s)
            .into_iter()
            .filter(|n| n.starts_with("uiDepth"))
            .collect();
        assert_eq!(s["uiSort"].is_null(), !holds.is_empty(), "{tag}");
        assert_eq!(s["arrayOrder"].is_null(), !holds.is_empty(), "{tag}");
        holds
    };
    let laned = |c: &Cut, keyed: &[i64], tag: &str| {
        let (_, meta) = written_with(c, 1.0, tag, true, &keyed.iter().copied().collect());
        let s = &meta["systems"][0];
        let holds: Vec<String> = needs(s)
            .into_iter()
            .filter(|n| n.starts_with("uiDepth"))
            .collect();
        if s["depth"].is_object() && s["spawn3"].is_object() {
            holds.is_empty() && s["uiLane"].is_object() && s["uiSort"] == 0
        } else {
            holds == ["uiDepthStep"] && s["uiLane"].is_null()
        }
    };
    let (_, meta) = written(&c, 1.0, "lane");
    assert_eq!(
        meta["systems"][0]["uiLane"],
        serde_json::json!({ "turn": [-62.7400016784668, -90.0, 0.0], "speed": { "mode": "const", "v": 1.0 } })
    );
    assert!(held(&c, &[], "deep").is_empty());
    let drawer = *c
        .objects
        .iter()
        .find(|(_, (class, v))| *class == 199 && v["m_GameObject"]["m_PathID"].as_i64() == Some(go))
        .unwrap()
        .0;
    let pivoted = |c: &Cut, axis: &'static str, to: Value| {
        edited(c, move |o| {
            o.get_mut(&drawer).unwrap().1["m_Pivot"][axis] = to;
        })
    };
    let off_plane = [
        Value::from(0.25),
        Value::from(-0.25),
        Value::from(1e-9),
        Value::from("nan"),
        Value::Null,
    ];
    for (i, z) in off_plane.iter().enumerate() {
        let tag = format!("pivot z {i}");
        assert_eq!(
            held(&pivoted(&c, "z", z.clone()), &[], &tag),
            ["uiDepthPivot"],
            "{z}"
        );
        let (_, meta) = written(&pivoted(&c, "z", z.clone()), 1.0, &format!("{tag} lane"));
        assert!(meta["systems"][0]["uiLane"].is_null(), "{z}");
    }
    for (i, z) in [0.0, -0.0].into_iter().enumerate() {
        let tag = format!("pivot z zero {i}");
        assert!(held(&pivoted(&c, "z", Value::from(z)), &[], &tag).is_empty());
    }
    assert!(held(&pivoted(&c, "x", Value::from(0.25)), &[], "pivot x").is_empty());
    let (_, meta) = written(&pivoted(&c, "x", Value::from(0.25)), 1.0, "pivot x lane");
    assert!(meta["systems"][0]["uiLane"].is_object());
    let level = edited(&c, |o| {
        o.get_mut(&ps).unwrap().1["InitialModule"]["rotation3D"] = Value::from(false);
    });
    assert!(held(&level, &[], "level").is_empty());
    let squashed = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(0.0);
    });
    assert!(held(&squashed, &[], "squashed").is_empty());
    let squashed_pivot = pivoted(&squashed, "z", Value::from(-0.25));
    assert_eq!(
        held(&squashed_pivot, &[], "squashed pivot"),
        ["uiDepthPivot"]
    );
    let doubled = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(2.0);
    });
    assert!(laned(&doubled, &[], "lane doubled"));
    let zero_lanes = edited(&c, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(0.0);
    });
    assert!(held(&zero_lanes, &[], "zero lanes").is_empty());
    let turned = edited(&c, |o| {
        o.get_mut(&ps).unwrap().1["InitialModule"]["startRotationX"]["scalar"] = Value::from(0.5);
    });
    assert_eq!(held(&turned, &[], "turned"), ["uiDepthTilt"]);
    let turned_squashed = edited(&turned, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(0.0);
    });
    assert!(held(&turned_squashed, &[], "turned squashed").is_empty());
    assert!(laned(&squashed, &[go], "lane keyed"));
    let parent_go = c.objects[&parent].1["m_GameObject"]["m_PathID"]
        .as_i64()
        .unwrap();
    assert!(held(&squashed, &[parent_go], "keyed above").is_empty());
    let above = edited(&level, |o| {
        o.get_mut(&parent).unwrap().1["m_LocalScale"]["z"] = Value::from(0.0);
    });
    assert!(held(&above, &[], "above").is_empty());
    assert!(laned(&above, &[parent_go], "lane above keyed"));
    let near_zero = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(1e-6);
    });
    assert!(laned(&near_zero, &[], "lane near zero"));
    let flat_in_x = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["x"] = Value::from(0.0);
    });
    assert!(laned(&flat_in_x, &[], "lane flat in x"));
    let mirrored = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(-1.0);
    });
    assert!(laned(&mirrored, &[], "lane mirrored"));
    let flat_in_y = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["y"] = Value::from(0.0);
    });
    assert!(laned(&flat_in_y, &[], "lane flat in y"));
    let half_mirrored = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(-0.5);
    });
    assert!(laned(&half_mirrored, &[], "lane half mirrored"));
    let tiny = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(1e-12);
    });
    assert!(laned(&tiny, &[], "lane tiny"));
    let flat_in_x_and_y = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["x"] = Value::from(0.0);
        o.get_mut(&own).unwrap().1["m_LocalScale"]["y"] = Value::from(0.0);
    });
    assert!(laned(&flat_in_x_and_y, &[], "lane flat in x and y"));
    let negative_zero = edited(&level, |o| {
        o.get_mut(&own).unwrap().1["m_LocalScale"]["z"] = Value::from(-0.0);
    });
    assert!(held(&negative_zero, &[], "negative zero").is_empty());
    let tilted = edited(&squashed, |o| {
        o.get_mut(&parent).unwrap().1["m_LocalRotation"]["x"] = Value::from(1e-9);
    });
    assert_eq!(held(&tilted, &[], "tilted"), ["uiDepthChain"]);
}

#[test]
fn a_ui_system_born_on_a_cone_base_without_speed_reaches_its_file_tied_while_no_clip_moves_its_depth()
 {
    let c = cut("act3mainss_01");
    let ps = c.systems[0];
    let go = c.objects[&ps].1["m_GameObject"]["m_PathID"]
        .as_i64()
        .unwrap();
    let own = *c
        .objects
        .iter()
        .find(|(_, (class, v))| {
            matches!(class, 4 | 224) && v["m_GameObject"]["m_PathID"].as_i64() == Some(go)
        })
        .unwrap()
        .0;
    let parent = c.objects[&own].1["m_Father"]["m_PathID"].as_i64().unwrap();
    let parent_go = c.objects[&parent].1["m_GameObject"]["m_PathID"]
        .as_i64()
        .unwrap();
    let held = |c: &Cut, moved: &[i64], keyed: &[i64], follow: bool, tag: &str| {
        let ids = |v: &[i64]| v.iter().copied().collect::<HashSet<i64>>();
        let (_, meta) = written_moved(c, 1.0, tag, true, &ids(keyed), &ids(moved), follow);
        let s = &meta["systems"][0];
        let holds: Vec<String> = needs(s)
            .into_iter()
            .filter(|n| n.starts_with("uiDepth"))
            .collect();
        assert_eq!(s["uiSort"].is_null(), !holds.is_empty(), "{tag}");
        assert_eq!(s["arrayOrder"].is_null(), !holds.is_empty(), "{tag}");
        holds
    };
    let level = edited(&c, |o| {
        let v = &mut o.get_mut(&ps).unwrap().1;
        v["InitialModule"]["rotation3D"] = Value::from(false);
        v["ShapeModule"]["type"] = Value::from(4);
        v["ShapeModule"]["randomPositionAmount"] = Value::from(0.0);
        v["ShapeModule"]["m_Rotation"]["x"] = Value::from(0.0);
        v["ShapeModule"]["m_Rotation"]["y"] = Value::from(0.0);
        v["InitialModule"]["startSpeed"]["scalar"] = Value::from(0.0);
    });
    assert!(held(&level, &[], &[], false, "cone level").is_empty());
    assert_eq!(
        held(&level, &[go], &[], false, "cone moved"),
        ["uiDepthStep"]
    );
    assert_eq!(
        held(&level, &[parent_go], &[], false, "cone moved above"),
        ["uiDepthStep"]
    );
    assert!(held(&level, &[], &[parent_go], false, "cone keyed").is_empty());
    let mut world = edited(&level, |o| {
        o.get_mut(&ps).unwrap().1["moveWithTransform"] = Value::from(1);
    });
    world.scale3d = [1.0; 3];
    assert!(held(&world, &[], &[], true, "cone world followed").is_empty());
    assert_eq!(
        held(&world, &[], &[parent_go], true, "cone world keyed"),
        ["uiDepthStep"]
    );
    assert_eq!(
        held(&world, &[go], &[], true, "cone world moved"),
        ["uiDepthStep"]
    );
    let sped = edited(&level, |o| {
        o.get_mut(&ps).unwrap().1["InitialModule"]["startSpeed"]["scalar"] = Value::from(1.0);
    });
    let (_, meta) = written_moved(
        &sped,
        1.0,
        "cone sped lane",
        true,
        &HashSet::new(),
        &HashSet::new(),
        false,
    );
    let s = &meta["systems"][0];
    let lane = s["depth"].is_object() && s["spawn3"].is_object();
    assert_eq!(held(&sped, &[], &[], false, "cone sped").is_empty(), lane);
    assert_eq!(s["uiLane"].is_object(), lane);
    assert!(lane || needs(s).iter().any(|n| n == "uiDepthStep"));
    let zero_lanes = edited(&level, |o| {
        o.get_mut(&ps).unwrap().1["InitialModule"]["rotation3D"] = Value::from(true);
    });
    assert!(held(&zero_lanes, &[], &[], false, "cone zero lanes").is_empty());
    let turned = edited(&zero_lanes, |o| {
        o.get_mut(&ps).unwrap().1["InitialModule"]["startRotationY"]["scalar"] = Value::from(0.5);
    });
    assert_eq!(
        held(&turned, &[], &[], false, "cone turned"),
        ["uiDepthTurn"]
    );
}

#[test]
fn a_ui_system_whose_colour_over_lifetime_gradient_has_one_key_reaches_its_file_held() {
    let c = cut("act3mainss_01");
    let ps = c.systems[0];
    let form = |count: Option<i64>, tag: &str| {
        let moved = edited(&c, |o| {
            if let Some(n) = count {
                o.get_mut(&ps).unwrap().1["ColorModule"]["gradient"]["maxGradient"]["m_NumColorKeys"] =
                    Value::from(n);
            }
        });
        let (set, meta) = written(&moved, 1.0, tag);
        assert_eq!(set.drawn, ["smoke_1"]);
        needs(&meta["systems"][0])
            .iter()
            .any(|n| n == "gradientForm")
    };
    assert!(!form(None, "form_kept"));
    assert!(!form(Some(2), "form_two"));
    assert!(form(Some(1), "form_one"));
}

fn head_pid(c: &Cut) -> i64 {
    let go = &c.objects[&c.systems[0]].1["m_GameObject"];
    c.objects
        .values()
        .find(|(k, v)| *k == 199 && v["m_GameObject"] == *go)
        .map(|(_, v)| v["m_Materials"][0]["m_PathID"].as_i64().unwrap())
        .unwrap()
}

fn head_material(c: &mut Cut, shader: &str, wrap_v: i64, dst: f64) {
    head_material_tinted(c, shader, wrap_v, dst, 0.5);
}

fn head_material_tinted(c: &mut Cut, shader: &str, wrap_v: i64, dst: f64, rgb: f64) {
    let ps = c.systems[0];
    let go = c.objects[&ps].1["m_GameObject"].clone();
    let renderer = c
        .objects
        .values()
        .find(|(k, v)| *k == 199 && v["m_GameObject"] == go)
        .map(|(_, v)| v["m_Materials"][0]["m_PathID"].as_i64().unwrap())
        .unwrap();
    c.objects.insert(
        renderer,
        (
            21,
            serde_json::json!({
                "m_Name": "head", "_shaderName": shader,
                "m_SavedProperties": {
                    "m_TexEnvs": { "_MainTex": {
                        "m_Texture": { "m_FileID": 0, "m_PathID": 9_100 },
                        "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 }
                    } },
                    "m_Colors": { "_TintColor": { "r": rgb, "g": rgb, "b": rgb, "a": 1.0 } },
                    "m_Floats": { "_DstBlend": dst, "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0 }
                }
            }),
        ),
    );
    c.objects.insert(
        9_100,
        (
            28,
            serde_json::json!({
                "m_Name": "sheet", "m_Width": 6, "m_Height": 6, "_decodedRGBA": "/".repeat(192),
                "m_TextureSettings": { "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": wrap_v }
            }),
        ),
    );
}

#[test]
fn a_ui_sheet_of_thirds_or_a_random_row_reaches_its_file_marked_for_the_bakes_cells() {
    ui_alpha_blend_states();
    let mut c = cut("act3mainss_01");
    head_material(&mut c, "Torappu/UI/AlphaBlend", 0, 10.0);
    let ps = c.systems[0];
    let sheet = |c: &mut Cut, patch: Value| {
        let uv = &mut c.objects.get_mut(&ps).unwrap().1["UVModule"];
        for (k, v) in patch.as_object().unwrap() {
            uv[k] = v.clone();
        }
    };
    let smoke = |c: &Cut, tag: &str| {
        let (set, meta) = written(c, 1.0, tag);
        assert_eq!(set.drawn, ["smoke_1"]);
        meta["systems"][0].clone()
    };
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    sheet(
        &mut c,
        serde_json::json!({
            "enabled": true, "tilesX": 3, "tilesY": 3, "uvChannelMask": -1,
            "frameOverTime": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.9999 },
            "startFrame": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.9999 }
        }),
    );
    let thirds = smoke(&c, "sheet_thirds");
    assert_eq!(thirds["sheet"]["bakeCells"], Value::from(true));
    assert_eq!(thirds["sheet"]["tilesX"], Value::from(3));
    assert!(
        has(&thirds, "uiSheetCell")
            && !has(&thirds, "uiSheetCells")
            && !has(&thirds, "uiSheetForm")
    );
    assert!(!has(&thirds, "uiAlphaBlend") && !has(&thirds, "uiVertexStreams"));
    let mut lit = edited(&c, |_| {});
    head_material(&mut lit, "Torappu/UI/AlphaBlend", 0, 1.0);
    let s = smoke(&lit, "sheet_additive_pass");
    assert!(!has(&s, "uiAlphaBlend") && has(&s, "uiHeadBlend"));
    assert_eq!(s["blend"], "additive");
    assert_eq!(s["sheet"]["bakeCells"], Value::from(true));
    for (shader, wrap_v, tag) in [
        ("Torappu/UI/AlphaBlend", 1, "sheet_split_wrap"),
        ("Torappu/UI/AlphaBlend", 2, "sheet_mirror_v"),
        ("Torappu/Particles/AlphaBlend", 0, "sheet_other_program"),
    ] {
        let mut other = edited(&c, |_| {});
        head_material(&mut other, shader, wrap_v, 10.0);
        let s = smoke(&other, tag);
        assert!(s["sheet"]["bakeCells"].is_null(), "{tag}");
        assert!(has(&s, "uiSheetCells") && !has(&s, "uiSheetCell"), "{tag}");
    }
    let bare = edited(&c, |o| {
        o.retain(|_, (k, _)| *k != 21);
    });
    let s = smoke(&bare, "sheet_no_material");
    assert!(s["sheet"]["bakeCells"].is_null() && has(&s, "uiSheetCells"));
    let streamed = edited(&c, |o| {
        for (k, v) in o.values_mut() {
            if *k == 199 {
                v["m_UseCustomVertexStreams"] = Value::from(true);
                v["m_VertexStreams"] = serde_json::json!([0, 1, 3, 4, 31, 32, 33, 34]);
            }
        }
    });
    assert!(has(&smoke(&streamed, "sheet_streams"), "uiVertexStreams"));
    sheet(
        &mut c,
        serde_json::json!({ "animationType": 1, "rowMode": 1, "tilesX": 4, "tilesY": 2 }),
    );
    let row = smoke(&c, "sheet_row");
    assert_eq!(row["sheet"]["row"], Value::from("random"));
    assert_eq!(row["sheet"]["bakeCells"], Value::from(true));
    assert!(has(&row, "uiSheetCell") && has(&row, "sheetRandom") && !has(&row, "uiSheetForm"));
    sheet(&mut c, serde_json::json!({ "uvChannelMask": 0 }));
    let unmasked = smoke(&c, "sheet_unmasked");
    assert!(unmasked["sheet"]["bakeCells"].is_null());
    assert!(has(&unmasked, "uiSheetForm") && !has(&unmasked, "uiSheetCell"));
}

/// The pass states every test in this binary sets (the map is set once per process): AlphaBlend and Disturb(CustomData) blend `[SrcAlpha, _DstBlend]`.
fn ui_alpha_blend_states() {
    let mut states = HashMap::new();
    for shader in ["Torappu/UI/AlphaBlend", DISTURB_CUSTOM] {
        states.insert(
            shader.to_string(),
            [BlendFactor::Fixed(5), BlendFactor::Prop("_DstBlend".into())],
        );
    }
    states.insert(
        ADVANCE.to_string(),
        [
            BlendFactor::Prop("_SrcFactor".into()),
            BlendFactor::Prop("_DstFactor".into()),
        ],
    );
    set_ui_shader_states(states);
}

const DISTURB_CUSTOM: &str = "Torappu/UI/Disturb(CustomData)";
const ADVANCE: &str = "Torappu/UI/BlendMode/AdvanceUnityBlend";

/// The head's material on Disturb(CustomData) with every value its program reads, as the staged smoke materials carry them, and its `_MainTex` on one mip.
fn head_material_disturb_custom(c: &mut Cut) {
    head_material(c, DISTURB_CUSTOM, 0, 10.0);
    let pid = head_pid(c);
    let props = &mut c.objects.get_mut(&pid).unwrap().1["m_SavedProperties"];
    for (k, v) in [
        ("_MainUSpeed", 0.0),
        ("_MainVSpeed", 0.0),
        ("_DissolveUSpeed", 0.3),
        ("_DissolveVSpeed", 0.03),
        ("_DisturbUSpeed", 0.2),
        ("_DisturbVSpeed", 0.0),
        ("_Opacity", 1.0),
        ("_DisturbInfluenceDissolveUV", 1.0),
        ("_Amount", 0.069),
        ("_BorderWidth", 1.0),
        ("_IntensityU", 1.42),
        ("_IntensityV", 1.25),
    ] {
        props["m_Floats"][k] = Value::from(v);
    }
    props["m_Colors"]["_MainColor"] = serde_json::json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 });
    for k in ["_DissolveTex", "_DisturbTex", "_WeightTex"] {
        props["m_TexEnvs"][k] = serde_json::json!({
            "m_Texture": { "m_FileID": 0, "m_PathID": 0 },
            "m_Scale": { "x": 2.0, "y": 3.0 }, "m_Offset": { "x": 0.0, "y": 0.0 }
        });
    }
    c.objects.get_mut(&9_100).unwrap().1["m_MipCount"] = Value::from(1);
}

#[test]
fn a_ui_head_on_disturb_custom_data_reaches_its_file_through_the_port_unless_its_game_object_carries_a_script()
 {
    ui_alpha_blend_states();
    let mut base = cut("act3mainss_01");
    head_material_disturb_custom(&mut base);
    let pid = head_pid(&base);
    let ported = |c: &Cut, tag: &str| {
        let none = HashSet::new();
        written_port(
            c,
            tag,
            true,
            &none,
            &none,
            false,
            Some(particle_material_ported),
            1.0,
        )
    };
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    let (set, meta) = ported(&base, "head_disturb_custom");
    let s = &meta["systems"][0];
    assert_eq!(set.shaded, [(0, pid)]);
    assert_eq!(set.drawn, ["smoke_1"]);
    assert!(!has(s, "uiHeadProgram") && !has(s, "uiUvRotation"));
    for k in ["uiHeadProgram", "uiHeadMaterial", "uiMaterial", "mainST"] {
        assert!(s.get(k).is_none(), "{k}");
    }
    assert!(s["displayTex"] == true);
    let white = s["tex"].as_u64().unwrap() as usize;
    assert_eq!(white + 1, meta["textures"].as_array().unwrap().len());
    let go = base.objects[&base.systems[0]].1["m_GameObject"]["m_PathID"]
        .as_i64()
        .unwrap();
    let scripted = edited(&base, |o| {
        o.insert(9_200, (114, serde_json::json!({ "m_Enabled": 1 })));
        let list = o.get_mut(&go).unwrap().1["m_Component"]
            .as_array_mut()
            .unwrap();
        list.push(serde_json::json!({ "component": { "m_FileID": 0, "m_PathID": 9_200 } }));
    });
    let (set, meta) = ported(&scripted, "head_disturb_custom_scripted");
    let s = &meta["systems"][0];
    assert!(set.shaded.is_empty());
    assert!(has(s, "uiHeadProgram") && has(s, "uiUvRotation"));
    assert_eq!(s["uiHeadProgram"], DISTURB_CUSTOM);
    assert!(s.get("uiHeadMaterial").is_none());
    let mut keyed = edited(&base, |_| {});
    keyed.objects.get_mut(&pid).unwrap().1["m_ValidKeywords"] =
        serde_json::json!(["HGCUSTOMVERTEXSTREAM_ON"]);
    let (set, meta) = ported(&keyed, "head_disturb_custom_keyed");
    assert!(set.shaded.is_empty());
    assert!(has(&meta["systems"][0], "uiMaterialState"));
}

/// The head's material on AdvanceUnityBlend as the staged ambient-light materials carry it: OneMinusDstColor, One, Add, a white `_Color`, `_MainTex` on one mip.
fn head_material_advance(c: &mut Cut) {
    head_material(c, ADVANCE, 0, 10.0);
    let pid = head_pid(c);
    let props = &mut c.objects.get_mut(&pid).unwrap().1["m_SavedProperties"];
    for (k, v) in [("_SrcFactor", 4.0), ("_DstFactor", 1.0), ("_Opp", 0.0)] {
        props["m_Floats"][k] = Value::from(v);
    }
    props["m_Colors"]["_Color"] = serde_json::json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 });
    c.objects.get_mut(&9_100).unwrap().1["m_MipCount"] = Value::from(1);
}

#[test]
fn a_ui_head_on_advance_unity_blend_reaches_its_file_through_the_port_and_any_state_the_port_does_not_draw_holds_it()
 {
    ui_alpha_blend_states();
    let mut base = cut("act3mainss_01");
    head_material_advance(&mut base);
    let pid = head_pid(&base);
    let ported = |c: &Cut, tag: &str| {
        let none = HashSet::new();
        written_port(
            c,
            tag,
            true,
            &none,
            &none,
            false,
            Some(particle_material_ported),
            1.0,
        )
    };
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    let (set, meta) = ported(&base, "head_advance");
    let s = &meta["systems"][0];
    assert_eq!(set.shaded, [(0, pid)]);
    assert!(!has(s, "uiHeadProgram") && !has(s, "uiMaterialState"));
    for k in [
        "uiHeadProgram",
        "uiHeadMaterial",
        "uiMaterial",
        "mainST",
        "tint",
    ] {
        assert!(s.get(k).is_none(), "{k}");
    }
    assert!(s["displayTex"] == true);
    for (tag, patch) in [
        ("head_advance_sub", [("_Opp", 2.0), ("_SrcFactor", 4.0)]),
        ("head_advance_alpha", [("_Opp", 0.0), ("_SrcFactor", 5.0)]),
    ] {
        let mut c = edited(&base, |_| {});
        for (k, v) in patch {
            c.objects.get_mut(&pid).unwrap().1["m_SavedProperties"]["m_Floats"][k] = Value::from(v);
        }
        let (set, meta) = ported(&c, tag);
        assert!(set.shaded.is_empty(), "{tag}");
        let want = if tag.ends_with("alpha") {
            "uiHeadProgram"
        } else {
            "uiMaterialState"
        };
        assert!(
            has(&meta["systems"][0], want),
            "{tag}: {:?}",
            needs(&meta["systems"][0])
        );
    }
    let mut keyed = edited(&base, |_| {});
    keyed.objects.get_mut(&pid).unwrap().1["m_ValidKeywords"] =
        serde_json::json!(["UNITY_UI_ALPHACLIP"]);
    let (set, meta) = ported(&keyed, "head_advance_keyed");
    assert!(set.shaded.is_empty() && has(&meta["systems"][0], "uiMaterialState"));
}

#[test]
fn a_flat_ui_box_reaches_its_file_on_the_lane_with_its_scale_and_place_and_a_thick_one_stays_held()
{
    let base = cut("act3mainss_01");
    let ps = base.systems[0];
    let boxed = |thick: f64| {
        edited(&base, |o| {
            let v = &mut o.get_mut(&ps).unwrap().1;
            let shape = &mut v["ShapeModule"];
            shape["type"] = Value::from(5);
            shape["m_Scale"] = serde_json::json!({ "x": 8.06, "y": 2.9, "z": 1.0 });
            shape["m_Rotation"] = serde_json::json!({ "x": 0.0, "y": 0.0, "z": 0.0 });
            shape["boxThickness"] = serde_json::json!({ "x": thick, "y": 0.0, "z": 0.0 });
            v["VelocityModule"]["speedModifier"]["minMaxState"] = Value::from(0);
            v["VelocityModule"]["speedModifier"]["scalar"] = Value::from(1.0);
        })
    };
    let (set, meta) = written(&boxed(0.0), 1.0, "box_flat");
    assert_eq!(set.drawn, ["smoke_1"]);
    let s = &meta["systems"][0];
    assert!(s["spawn3"].is_null(), "{}", s["spawn3"]);
    assert_eq!(s["shape"]["type"], "box");
    assert_eq!(
        s["uiLane"]["box"],
        serde_json::json!({ "scale": [8.06, 2.9, 1.0], "pos": [0.0, 0.0, 0.0] })
    );
    assert_eq!(s["uiSort"], Value::from(0));
    assert!(
        !needs(s).iter().any(|n| n.starts_with("uiDepth")),
        "{:?}",
        needs(s)
    );
    let (_, meta) = written(&boxed(0.5), 1.0, "box_thick");
    let s = &meta["systems"][0];
    assert!(s["uiLane"].is_null() && needs(s).iter().any(|n| n == "uiDepthShape"));
}

#[test]
fn a_tinted_stretched_ui_head_reaches_its_file_through_the_port_on_the_lane() {
    ui_alpha_blend_states();
    let mut c = cut("act3mainss_02");
    head_material_tinted(&mut c, "Torappu/UI/AlphaBlend", 0, 10.0, 0.411);
    let pid = head_pid(&c);
    let none = HashSet::new();
    let (set, meta) = written_port(
        &c,
        "stretch_port",
        true,
        &none,
        &none,
        false,
        Some(particle_material_ported),
        1.0,
    );
    let s = &meta["systems"][0];
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    assert_eq!(set.drawn, ["blood_point1"]);
    assert_eq!(set.shaded, [(0, pid)]);
    assert_eq!(s["renderMode"], "stretch");
    assert!(!has(s, "uiAlphaBlend") && !has(s, "uiStretchBake") && !has(s, "uiDepthModule"));
    assert!(s["uiLane"]["mods"].is_object());
    assert!(s.get("uiHeadPort").is_none() && s["displayTex"] == true);
    let (set, meta) = written(&c, 1.0, "stretch_unported");
    assert!(set.shaded.is_empty() && has(&meta["systems"][0], "uiAlphaBlend"));
}

#[test]
fn a_ui_head_on_the_sprite_program_reaches_its_file_plain_ported_or_held_by_its_material() {
    ui_alpha_blend_states();
    let base = cut("act3mainss_01");
    let pid = head_pid(&base);
    let ported = |c: &Cut, tag: &str| {
        let none = HashSet::new();
        written_port(
            c,
            tag,
            true,
            &none,
            &none,
            false,
            Some(particle_material_ported),
            1.0,
        )
    };
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    let mut plain = edited(&base, |_| {});
    head_material(&mut plain, "Torappu/UI/AlphaBlend", 0, 10.0);
    let (set, meta) = ported(&plain, "head_plain");
    let s = &meta["systems"][0];
    assert!(set.shaded.is_empty());
    assert!(has(s, "uiHeadBlend") && !has(s, "uiAlphaBlend") && !has(s, "uiHeadProgram"));
    assert_eq!(
        (&s["blend"], &s["tex"]),
        (&Value::from("normal"), &Value::from(0))
    );
    let mut tinted = edited(&base, |_| {});
    head_material_tinted(&mut tinted, "Torappu/UI/AlphaBlend", 0, 1.0, 0.411);
    let (set, meta) = ported(&tinted, "head_ported");
    let s = &meta["systems"][0];
    assert_eq!(set.shaded, [(0, pid)]);
    assert_eq!(set.drawn, ["smoke_1"]);
    assert!(!has(s, "uiAlphaBlend") && !has(s, "uiHeadBlend"));
    assert!(s.get("uiHeadPort").is_none() && s.get("uiMaterial").is_none());
    assert_eq!(s["blend"], "additive");
    assert!(s["displayTex"] == true);
    let white = s["tex"].as_u64().unwrap() as usize;
    assert_eq!(white + 1, meta["textures"].as_array().unwrap().len());
    assert_eq!(meta["textureSampler"][white], serde_json::json!([1, 1, 1]));
    let (set, meta) = written(&tinted, 1.0, "head_unported");
    let s = &meta["systems"][0];
    assert!(set.shaded.is_empty());
    assert!(has(s, "uiAlphaBlend") && s.get("uiHeadPort").is_none());
    assert_eq!(s["tex"], Value::from(0));
    let mut split = edited(&base, |_| {});
    head_material_tinted(&mut split, "Torappu/UI/AlphaBlend", 1, 1.0, 0.411);
    let (set, meta) = ported(&split, "head_split_wrap");
    assert!(set.shaded.is_empty() && has(&meta["systems"][0], "uiAlphaBlend"));
    for shader in [
        "Torappu/UI/Disturb(CustomData)",
        "Torappu/UI/BlendMode/AdvanceUnityBlend",
    ] {
        let mut other = edited(&base, |_| {});
        head_material(&mut other, shader, 0, 10.0);
        let (set, meta) = ported(&other, "head_other_program");
        let s = &meta["systems"][0];
        assert!(set.shaded.is_empty());
        assert!(
            has(s, "uiHeadProgram") && !has(s, "uiHeadBlend"),
            "{shader}"
        );
        assert_eq!(s["uiHeadProgram"], shader);
    }
    let (_, meta) = ported(&base, "head_no_material");
    let s = &meta["systems"][0];
    assert!(has(s, "uiHeadProgram") && !has(s, "uiHeadBlend"));
}

/// The cut's system again on its own GameObject, renderer, material (`rgb` tint) and texture (`texture` its fields), drawn after the
/// first, so that its head is the meta's texture 1.
fn with_second_head(c: &Cut, rgb: f64, texture: &Value) -> Cut {
    let pp = |p: i64| serde_json::json!({ "m_FileID": 0, "m_PathID": p });
    let ps = c.systems[0];
    let go = c.objects[&ps].1["m_GameObject"].clone();
    let find = |class: &[i32]| {
        c.objects
            .values()
            .find(|(k, v)| class.contains(k) && v["m_GameObject"] == go)
            .cloned()
            .unwrap()
    };
    let (tf_class, mut tf) = find(&[4, 224]);
    let (_, mut renderer) = find(&[199]);
    let father = tf["m_Father"]["m_PathID"].as_i64().unwrap();
    let mut system = c.objects[&ps].1.clone();
    system["m_GameObject"] = pp(9_001);
    tf["m_GameObject"] = pp(9_001);
    renderer["m_GameObject"] = pp(9_001);
    renderer["m_Materials"] = serde_json::json!([pp(9_005)]);
    let mut object = c.objects[&go["m_PathID"].as_i64().unwrap()].1.clone();
    object["m_Name"] = Value::from("smoke_2");
    object["m_Component"] = serde_json::json!([
        { "component": pp(9_002) }, { "component": pp(9_003) }, { "component": pp(9_004) }
    ]);
    let material = serde_json::json!({
        "m_Name": "second", "_shaderName": "Torappu/UI/AlphaBlend",
        "m_SavedProperties": {
            "m_TexEnvs": { "_MainTex": {
                "m_Texture": pp(9_006), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 }
            } },
            "m_Colors": { "_TintColor": { "r": rgb, "g": rgb, "b": rgb, "a": 1.0 } },
            "m_Floats": { "_DstBlend": 10.0, "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0 }
        }
    });
    let mut sheet = serde_json::json!({
        "m_Name": "second_sheet", "m_Width": 6, "m_Height": 6, "_decodedRGBA": "/".repeat(192)
    });
    for (k, v) in texture.as_object().unwrap() {
        sheet[k] = v.clone();
    }
    let mut out = edited(c, |o| {
        o.insert(9_001, (1, object));
        o.insert(9_002, (tf_class, tf));
        o.insert(9_003, (198, system));
        o.insert(9_004, (199, renderer));
        o.insert(9_005, (21, material));
        o.insert(9_006, (28, sheet));
        if let Some(kids) = o.get_mut(&father).unwrap().1["m_Children"].as_array_mut() {
            kids.push(pp(9_002));
        }
    });
    out.systems.push(9_003);
    out
}

#[test]
fn a_second_ui_head_is_judged_by_its_own_textures_sampler_and_mip_count_not_by_the_first_texture() {
    ui_alpha_blend_states();
    let mut base = cut("act3mainss_01");
    head_material(&mut base, "Torappu/UI/AlphaBlend", 0, 10.0);
    let patch = serde_json::json!({
        "enabled": true, "tilesX": 3, "tilesY": 3, "uvChannelMask": -1,
        "frameOverTime": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.9999 },
        "startFrame": { "minMaxState": 3, "minScalar": 0.0, "scalar": 0.9999 }
    });
    let ported = |c: &Cut, tag: &str| {
        let none = HashSet::new();
        written_port(
            c,
            tag,
            true,
            &none,
            &none,
            false,
            Some(particle_material_ported),
            1.0,
        )
    };
    let has = |s: &Value, n: &str| needs(s).iter().any(|m| m == n);
    let sheets = |c: &mut Cut| {
        for ps in c.systems.clone() {
            let uv = &mut c.objects.get_mut(&ps).unwrap().1["UVModule"];
            for (k, v) in patch.as_object().unwrap() {
                uv[k] = v.clone();
            }
        }
    };
    let split = serde_json::json!({
        "m_MipCount": 1, "m_TextureSettings": { "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 1 }
    });
    let mut two = with_second_head(&base, 0.411, &split);
    sheets(&mut two);
    let (set, meta) = ported(&two, "second_split_wrap");
    assert_eq!(set.drawn, ["smoke_1", "smoke_2"]);
    assert_eq!(
        meta["textureSampler"],
        serde_json::json!([[1, 0, 0], [1, 0, 1]])
    );
    let (first, second) = (&meta["systems"][0], &meta["systems"][1]);
    assert_eq!(
        (&first["tex"], &second["tex"]),
        (&Value::from(0), &Value::from(1))
    );
    assert!(has(first, "uiHeadBlend") && first["sheet"]["bakeCells"] == true);
    assert!(set.shaded.is_empty());
    assert!(has(second, "uiAlphaBlend") && second.get("uiHeadPort").is_none());
    assert!(second["sheet"]["bakeCells"].is_null() && has(second, "uiSheetCells"));
    let mipped = serde_json::json!({
        "m_MipCount": 4, "m_TextureSettings": { "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0 }
    });
    let mut two = with_second_head(&base, 0.5, &mipped);
    sheets(&mut two);
    let (_, meta) = ported(&two, "second_mipped");
    assert_eq!(
        meta["textureSampler"],
        serde_json::json!([[1, 0, 0], [1, 0, 0, 4]])
    );
    let (first, second) = (&meta["systems"][0], &meta["systems"][1]);
    assert!(!has(first, "uiTextureMips") && has(first, "uiHeadBlend"));
    assert!(has(second, "uiTextureMips") && has(second, "uiHeadBlend"));
}

#[test]
fn a_prewarm_lane_system_is_marked_for_the_renderers_start_only_inside_the_lengths_the_reader_was_run_against()
 {
    let c = cut("act3mainss_01");
    let ps = c.systems[0];
    let warm = |c: &Cut, tag: &str| {
        let (_, meta) = written(c, 1.0, tag);
        let s = meta["systems"][0].clone();
        let has = |n: &str| needs(&s).iter().any(|m| m == n);
        (
            s["uiWarm"] == true,
            has("uiWarm"),
            has("uiPrewarm"),
            s["uiLane"].is_object(),
        )
    };
    let main =
        |c: &Cut, k: &'static str, v: Value| edited(c, move |o| o.get_mut(&ps).unwrap().1[k] = v);
    let life = |c: &Cut, v: f64| {
        edited(c, move |o| {
            let l = &mut o.get_mut(&ps).unwrap().1["InitialModule"]["startLifetime"];
            l["scalar"] = Value::from(v);
            l["minScalar"] = Value::from(v);
        })
    };
    let released = (true, true, false, true);
    let released_off = (true, true, false, false);
    let held_lane = (false, false, true, true);
    let held_off = (false, false, true, false);
    let (_, meta) = written(&c, 1.0, "warm");
    assert_eq!(meta["systems"][0]["prewarmSec"], 5.0);
    assert_eq!(warm(&c, "warm base"), released);
    assert_eq!(warm(&life(&c, 12.0), "warm life 12"), released);
    assert_eq!(warm(&life(&c, 12.5), "warm life 12.5"), held_lane);
    let floor = f64::from(1e-5_f32);
    assert_eq!(warm(&life(&c, floor), "warm life floor"), released);
    assert_eq!(warm(&life(&c, 9e-6), "warm life under"), held_lane);
    assert_eq!(
        warm(&main(&c, "lengthInSec", Value::from(99.0)), "warm d99"),
        released
    );
    assert_eq!(
        warm(&main(&c, "lengthInSec", Value::from(99.5)), "warm d99.5"),
        held_lane
    );
    assert_eq!(
        warm(&main(&c, "lengthInSec", Value::from(0.05)), "warm d0.05"),
        released
    );
    assert_eq!(
        warm(&main(&c, "looping", Value::from(false)), "warm once"),
        held_off
    );
    let delayed = edited(&c, |o| {
        o.get_mut(&ps).unwrap().1["startDelay"]["scalar"] = Value::from(0.5);
    });
    assert_eq!(warm(&delayed, "warm delayed"), released_off);
    let burst = edited(&c, |o| {
        let em = &mut o.get_mut(&ps).unwrap().1["EmissionModule"];
        em["m_Bursts"] = serde_json::json!([{ "time": 0.0, "countCurve": { "minMaxState": 0, "scalar": 2.0 }, "cycleCount": 1, "repeatInterval": 0.01, "probability": 1.0 }]);
        em["m_BurstCount"] = Value::from(1);
    });
    assert_eq!(warm(&burst, "warm burst"), released_off);
    let ranged = edited(&c, |o| {
        o.get_mut(&ps).unwrap().1["EmissionModule"]["rateOverTime"]["minMaxState"] = Value::from(3);
    });
    assert_eq!(warm(&ranged, "warm ranged rate"), released_off);
    let far = edited(&ranged, |o| {
        o.get_mut(&ps).unwrap().1["EmissionModule"]["rateOverDistance"]["scalar"] =
            Value::from(1.0);
    });
    assert_eq!(warm(&far, "warm ranged rate by distance"), released_off);
    let paced = edited(&c, |o| {
        o.get_mut(&ps).unwrap().1["EmissionModule"]["rateOverDistance"]["scalar"] =
            Value::from(0.5);
    });
    assert_eq!(warm(&paced, "warm by distance"), released_off);
    let (_, meta) = written(&paced, 1.0, "warm by distance unit");
    let s = &meta["systems"][0];
    assert!(s["emitLaw"] == true && s["emitterUnit"] == 100.0);
    assert!(!needs(s).iter().any(|m| m == "emitCount"));
    let held_by_distance = |c: &Cut, tag: &str| {
        let (_, meta) = written(c, 1.0, tag);
        let s = meta["systems"][0].clone();
        s.get("emitterUnit").is_none()
            && needs(&s).iter().any(|m| m == "emitCount")
            && needs(&s).iter().any(|m| m == "uiPrewarm")
    };
    let paced_once = main(&paced, "looping", Value::from(false));
    assert_eq!(warm(&paced_once, "warm once by distance"), held_off);
    assert!(held_by_distance(&paced_once, "warm once by distance unit"));
    let paced_long = main(&paced, "lengthInSec", Value::from(99.5));
    assert_eq!(warm(&paced_long, "warm d99.5 by distance"), held_off);
    assert!(held_by_distance(&paced_long, "warm d99.5 by distance unit"));
    let cold = main(&c, "prewarm", Value::from(false));
    assert_eq!(warm(&cold, "warm cold"), (false, false, false, true));
    let count = |c: &Cut, tag: &str| {
        let (_, meta) = written(c, 1.0, tag);
        let s = meta["systems"][0].clone();
        (
            s["emitLaw"] == true,
            needs(&s).iter().any(|m| m == "emitCount"),
        )
    };
    assert_eq!(count(&c, "count lane"), (false, false));
    assert_eq!(count(&cold, "count lane cold"), (false, false));
    let once = main(&c, "looping", Value::from(false));
    assert_eq!(count(&once, "count prewarm once"), (false, true));
}

#[test]
fn a_counted_ui_system_with_prewarm_starts_on_its_count_law_when_it_loops_and_is_held_for_the_renderers_takeover_otherwise()
 {
    let c = cut("act3mainss_02");
    let warm = |c: &Cut, tag: &str| {
        let (_, meta) = written(c, 1.0, tag);
        let s = meta["systems"][0].clone();
        let has = |n: &str| needs(&s).iter().any(|m| m == n);
        (
            s["prewarm"] == true,
            has("uiPrewarm"),
            s["uiWarm"] == true && has("uiWarm") && s["emitLaw"] == true,
            has("emitCount"),
        )
    };
    assert_eq!(warm(&c, "prewarm"), (true, false, true, false));
    let ps = c.systems[0];
    let main =
        |c: &Cut, k: &'static str, v: Value| edited(c, move |o| o.get_mut(&ps).unwrap().1[k] = v);
    assert_eq!(
        warm(&main(&c, "looping", Value::from(false)), "prewarm once"),
        (true, true, false, true)
    );
    assert_eq!(
        warm(&main(&c, "prewarm", Value::from(false)), "cold"),
        (false, false, false, false)
    );
    assert_eq!(
        warm(&main(&c, "lengthInSec", Value::from(99.0)), "prewarm d99"),
        (true, false, true, false)
    );
    assert_eq!(
        warm(&main(&c, "lengthInSec", Value::from(99.5)), "prewarm d99.5"),
        (true, true, false, true)
    );
    assert_eq!(
        warm(
            &main(&c, "simulationSpeed", Value::from(10.0)),
            "prewarm speed 10"
        ),
        (true, false, true, false)
    );
    assert_eq!(
        warm(
            &main(&c, "simulationSpeed", Value::from(10.5)),
            "prewarm speed 10.5"
        ),
        (true, true, false, true)
    );
    let far = edited(&c, |o| {
        o.get_mut(&ps).unwrap().1["EmissionModule"]["rateOverDistance"]["scalar"] =
            Value::from(1.0);
    });
    assert_eq!(warm(&far, "prewarm by distance"), (true, true, false, true));
}

#[test]
fn a_canvas_system_takes_no_stage_culling_whatever_its_culling_mode() {
    for (mode, looping) in [(1, false), (2, false), (0, true)] {
        let mut c = cut("act3mainss_02");
        let ps = &mut c.objects.get_mut(&c.systems[0]).unwrap().1;
        ps["cullingMode"] = Value::from(mode);
        ps["looping"] = Value::from(looping);
        let (_, meta) = written(&c, 1.0, &format!("culling_{mode}"));
        let s = &meta["systems"][0];
        assert!(s.get("culling").is_none(), "{mode}");
        assert!(
            !needs(s).iter().any(|n| n == "culling" || n == "cullBounds"),
            "{mode}: {:?}",
            needs(s)
        );
    }
}
