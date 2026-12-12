use std::collections::HashMap;
use std::path::Path;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    PARTICLE_TRACK_HELD, PARTICLE_TRACK_NEED, bind_particle_tracks, carried_sim_speed,
    parent_clock_delay, particle_writes, settle_uv_scroll, start_delay_ends, start_delay_span,
    sub_fx_delays, sub_tally,
};
use unpacker::export::avg_mesh::{MESH_SHADER_NEED, export_anim_with_systems};

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn crc32(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 != 0 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn node(o: &mut Objects, go: i64, tf: i64, father: i64, name: &str) {
    o.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
    o.insert(
        tf,
        (
            4,
            json!({
                "m_GameObject": pptr(go),
                "m_Father": pptr(father),
                "m_Children": [],
                "m_LocalPosition": { "x": 0.0, "y": 0.0, "z": 0.0 },
                "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
                "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 },
            }),
        ),
    );
}

fn delay(state: i64, scalar: f64, min: f64, speed: f64) -> Value {
    json!({ "simulationSpeed": speed, "startDelay": { "minMaxState": state, "scalar": scalar, "minScalar": min } })
}

#[test]
fn a_random_start_delay_lies_between_its_two_constants_whichever_is_larger() {
    assert_eq!(start_delay_ends(&delay(3, 0.0, 0.5, 1.0)), (0.0, 0.5));
    assert_eq!(start_delay_ends(&delay(3, 0.5, 0.2, 1.0)), (0.2, 0.5));
    assert_eq!(start_delay_ends(&delay(0, 0.4, 0.9, 1.0)), (0.4, 0.4));
}

#[test]
fn a_start_delay_ends_after_its_length_over_the_simulation_speed() {
    assert_eq!(start_delay_span(&delay(0, 4.0, 0.0, 0.5)), (8.0, 8.0));
    assert_eq!(start_delay_span(&delay(0, 2.0, 0.0, 2.5)), (0.8, 0.8));
    assert_eq!(start_delay_span(&delay(3, 1.0, 0.5, 2.0)), (0.25, 0.5));
    assert!((carried_sim_speed(&delay(0, 0.0, 0.0, 1.0005)) - 1.0).abs() < 1e-12);
    assert_eq!(start_delay_span(&delay(0, 1.0, 0.0, 1.0005)), (1.0, 1.0));
}

#[test]
fn a_sub_emitter_keeps_its_delay_in_the_parent_particles_seconds() {
    let ps = delay(3, 0.0, 0.5, 2.0);
    let mut child = json!({ "name": "flower", "delay": 0.25, "delayMin": 0.0 });
    parent_clock_delay(&mut child, &ps);
    assert_eq!(child["delay"], json!(0.5));
    assert_eq!(child["delayMin"], json!(0.0));
    assert!(
        child["storyNeeds"]
            .as_array()
            .unwrap()
            .contains(&json!("emitDraws"))
    );
    let mut plain = json!({ "name": "ring", "delay": 0.05 });
    parent_clock_delay(&mut plain, &delay(0, 0.1, 0.0, 2.0));
    assert_eq!(plain["delay"], json!(0.1));
    assert!(plain.get("delayMin").is_none());
    let mut none = json!({ "name": "dot" });
    parent_clock_delay(&mut none, &delay(0, 0.0, 0.0, 1.0));
    assert!(none.get("delay").is_none());
}

#[test]
fn the_root_scripts_sub_delays_name_the_objects_of_their_transforms() {
    let mut o = Objects::new();
    node(&mut o, 1, 2, 0, "root");
    node(&mut o, 3, 4, 2, "2nd_01");
    node(&mut o, 5, 6, 2, "3rd_01");
    o.insert(
        30,
        (
            114,
            json!({
                "m_GameObject": pptr(1),
                "_subFXDelayConfigs": [
                    { "transform": pptr(4), "delayTime": 0.5 },
                    { "transform": pptr(6), "delayTime": 1.0 },
                    { "transform": pptr(0), "delayTime": 2.0 },
                    { "transform": pptr(2), "delayTime": 0.0 },
                ],
            }),
        ),
    );
    assert_eq!(sub_fx_delays(&o), vec![(3, 0.5), (5, 1.0)]);
}

#[test]
fn a_later_link_takes_the_scalars_of_its_two_rates() {
    let ps = |time: Value, distance: Value| json!({ "EmissionModule": { "rateOverTime": time, "rateOverDistance": distance } });
    let fixed = json!({ "minMaxState": 0, "scalar": 12.0 });
    let curve = json!({ "minMaxState": 1, "scalar": 3.0 });
    let t = sub_tally(&ps(fixed.clone(), curve)).unwrap();
    assert!((t[0] - 12.0).abs() < 1e-12 && (t[1] - 0.03).abs() < 1e-12);
    assert!(
        sub_tally(&ps(
            fixed,
            json!({ "minMaxState": 3, "scalar": 3.0, "minScalar": 1.0 })
        ))
        .is_none()
    );
}

fn system() -> Value {
    json!({
        "name": "ptc",
        "startSize": { "mode": "range", "min": 3.0, "max": 15.0 },
        "lifetime": { "mode": "const", "v": 4.0 },
        "startSpeed": { "mode": "curve", "curve": [{ "t": 0.0, "v": 10.0 }, { "t": 1.0, "v": 50.0 }] },
        "rateOverDistance": { "mode": "const", "v": 0.1 },
        "shape": { "radius": 3.0, "scale": [2.0, 2.0] },
        "spawn3": { "radius": 0.03 },
        "noise": { "strength": 100.0, "strengthCurve": { "mode": "curve", "curve": [{ "t": 0.0, "v": 0.0 }, { "t": 1.0, "v": 100.0 }] } },
        "depth": { "noise": { "strength": [{ "mode": "curve", "curve": [{ "t": 0.0, "v": 0.0 }, { "t": 1.0, "v": 1.0 }] }] } },
    })
}

fn paths(w: &[Value]) -> Vec<&str> {
    w.iter().map(|w| w["path"].as_str().unwrap()).collect()
}

#[test]
fn an_animated_scalar_writes_the_end_or_the_curves_it_scales() {
    let s = system();
    let w = particle_writes(&s, "InitialModule.startSize.scalar", Some(0.15), false).unwrap();
    assert_eq!(w, vec![json!({ "path": "/startSize/max", "by": 0.15 })]);
    let w = particle_writes(&s, "InitialModule.startSize.minScalar", Some(0.03), false).unwrap();
    assert_eq!(paths(&w), vec!["/startSize/min"]);
    let w = particle_writes(&s, "InitialModule.startLifetime.scalar", Some(4.0), false).unwrap();
    assert_eq!(paths(&w), vec!["/lifetime/v"]);
    assert!(
        particle_writes(
            &s,
            "InitialModule.startLifetime.minScalar",
            Some(2.0),
            false
        )
        .unwrap()
        .is_empty()
    );
    let w = particle_writes(&s, "InitialModule.startSpeed.scalar", Some(0.5), false).unwrap();
    assert_eq!(paths(&w), vec!["/startSpeed/curve"]);
    let w = particle_writes(
        &s,
        "EmissionModule.rateOverDistance.scalar",
        Some(10.0),
        false,
    )
    .unwrap();
    assert_eq!(
        w,
        vec![json!({ "path": "/rateOverDistance/v", "by": 10.0 })]
    );
    let w = particle_writes(&s, "ShapeModule.radius.value", Some(0.03), false).unwrap();
    assert_eq!(paths(&w), vec!["/shape/radius", "/spawn3/radius"]);
    let w = particle_writes(&s, "NoiseModule.strength.scalar", Some(1.0), false).unwrap();
    assert_eq!(
        paths(&w),
        vec![
            "/noise/strength",
            "/noise/strengthCurve/curve",
            "/depth/noise/strength/0/curve"
        ]
    );
}

#[test]
fn the_simulation_speed_is_written_whole_unless_a_start_delay_waits_on_it() {
    let s = system();
    assert_eq!(
        particle_writes(&s, "simulationSpeed", Some(1.0), false).unwrap(),
        vec![json!({ "path": "/simSpeed", "k": 1.0 })]
    );
    assert!(particle_writes(&s, "simulationSpeed", Some(1.0), true).is_none());
}

#[test]
fn a_property_with_no_exact_write_is_refused() {
    let s = system();
    assert!(particle_writes(&s, "ShapeModule.m_Scale.x", Some(2.0), false).is_none());
    assert!(particle_writes(&s, "?0badf00d", Some(1.0), false).is_none());
    assert!(particle_writes(&s, "InitialModule.startSize.scalar", Some(0.0), false).is_none());
    assert!(particle_writes(&s, "InitialModule.startSize.scalar", None, false).is_none());
    let mut axes = system();
    axes["noise"]["strengthY"] = json!(50.0);
    assert!(particle_writes(&axes, "NoiseModule.strength.scalar", Some(1.0), false).is_none());
}

/// Unity scales the cone's point and direction by the shape's scale: x and y reach the disc and the scale the flat cone carries, z the scale alone; a cone that carries none refuses the track.
#[test]
fn a_cones_shape_scale_reaches_its_disc_and_the_scale_it_carries() {
    let mut s = system();
    s["cue"] = json!({ "cone": { "disc3": [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0]], "clamp": null } });
    s["shape"]["cone3d"] = json!({ "disc": [[1.0, 0.0], [0.0, 1.0]] });
    assert!(particle_writes(&s, "ShapeModule.m_Scale.y", Some(2.0), false).is_none());
    assert!(particle_writes(&s, "ShapeModule.m_Scale.z", Some(4.0), false).is_none());
    s["cue"]["cone"]["scale3"] = json!([2.0, 2.0, 4.0]);
    s["shape"]["cone3d"]["scale3"] = json!([2.0, 2.0, 4.0]);
    let w = particle_writes(&s, "ShapeModule.m_Scale.y", Some(2.0), false).unwrap();
    assert_eq!(
        paths(&w),
        vec![
            "/cue/cone/scale3/1",
            "/shape/cone3d/scale3/1",
            "/shape/scale/1",
            "/cue/cone/disc3/1",
            "/shape/cone3d/disc/0/1",
            "/shape/cone3d/disc/1/1"
        ]
    );
    let w = particle_writes(&s, "ShapeModule.m_Scale.z", Some(4.0), false).unwrap();
    assert_eq!(
        paths(&w),
        vec!["/cue/cone/scale3/2", "/shape/cone3d/scale3/2"]
    );
    assert!(w.iter().all(|x| x["by"] == json!(4.0)));
    s["cue"]["cone"]["clamp"] = json!({ "mode": "const", "v": 1.0 });
    assert!(particle_writes(&s, "ShapeModule.m_Scale.z", Some(4.0), false).is_none());
}

fn track(key: &str, sys: usize, rest: f64) -> Value {
    json!({ "sys": [sys], "prop": "ps", "key": key, "at": 0, "rest": [rest], "waits": false, "keys": [[[0.0, rest]]] })
}

#[test]
fn bound_tracks_carry_their_writes_and_an_unbound_one_holds_its_system() {
    let mut other = system();
    other["name"] = json!("fengbai");
    let mut meta = json!({
        "systems": [system(), other],
        "anim": { "clips": [{ "name": "c", "tracks": [
            track("InitialModule.startSize.scalar", 0, 0.15),
            track("ShapeModule.m_Scale.z", 1, 4.0),
            { "node": 0, "prop": "pos", "keys": [] },
        ] }] },
    });
    assert_eq!(bind_particle_tracks(&mut meta), vec!["fengbai".to_string()]);
    let tracks = &meta["anim"]["clips"][0]["tracks"];
    assert_eq!(
        tracks[0]["to"],
        json!([{ "path": "/startSize/max", "by": 0.15, "sys": 0 }])
    );
    assert!(tracks[0].get("waits").is_none());
    assert_eq!(tracks[1]["to"], json!([]));
    assert!(tracks[2].get("to").is_none());
    assert_eq!(
        meta["systems"][0]["storyNeeds"],
        json!([PARTICLE_TRACK_NEED])
    );
    assert_eq!(
        meta["systems"][1]["storyNeeds"],
        json!([PARTICLE_TRACK_HELD])
    );
}

#[test]
fn binding_tracks_leaves_an_effect_without_clips_as_it_was() {
    let mut meta = json!({ "systems": [system()] });
    assert!(bind_particle_tracks(&mut meta).is_empty());
    assert!(meta.get("anim").is_none());
}

fn clip_prefab(shader: &str, bindings: Value, constants: Value) -> Objects {
    let mut o = Objects::new();
    node(&mut o, 1, 2, 0, "root");
    node(&mut o, 3, 4, 2, "child");
    o.get_mut(&2).unwrap().1["m_Children"] = json!([pptr(4)]);
    o.insert(10, (21, json!({ "m_Name": "mat", "_shaderName": shader, "m_SavedProperties": { "m_TexEnvs": {}, "m_Floats": {}, "m_Colors": {} } })));
    o.insert(11, (23, json!({ "m_GameObject": pptr(3), "m_Enabled": true, "m_Materials": [pptr(10)], "m_SortingOrder": 0 })));
    o.insert(
        12,
        (
            33,
            json!({ "m_GameObject": pptr(3), "m_Mesh": pptr(10210) }),
        ),
    );
    o.insert(
        13,
        (
            198,
            json!({
                "m_GameObject": pptr(3),
                "simulationSpeed": 1.0,
                "startDelay": { "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 },
                "InitialModule": { "startSize": { "minMaxState": 3, "scalar": 0.7, "minScalar": 0.5 } },
            }),
        ),
    );
    o.insert(
        20,
        (
            74,
            json!({
                "m_Name": "clip",
                "m_MuscleClip": {
                    "m_StopTime": 0.5,
                    "m_LoopTime": false,
                    "m_Clip": { "data": { "m_StreamedClip": { "data": [] }, "m_DenseClip": { "m_CurveCount": 0, "data": [] }, "m_ConstantClip": { "data": constants } } },
                },
                "m_ClipBindingConstant": { "genericBindings": bindings },
            }),
        ),
    );
    o.insert(
        21,
        (
            91,
            json!({
                "m_Name": "ctrl",
                "m_AnimationClips": [pptr(20)],
                "m_Controller": {
                    "m_LayerArray": [{ "data": { "m_StateMachineIndex": 0 } }],
                    "m_StateMachineArray": [{ "data": {
                        "m_DefaultState": 0,
                        "m_StateConstantArray": [{ "data": {
                            "m_NameID": 100,
                            "m_Speed": 1.0,
                            "m_Loop": false,
                            "m_TransitionConstantArray": [],
                            "m_BlendTreeConstantArray": [{ "data": { "m_NodeArray": [{ "data": { "m_ClipID": 0 } }] } }],
                        } }],
                        "m_AnyStateTransitionConstantArray": [],
                    } }],
                    "m_Values": { "data": { "m_ValueArray": [] } },
                    "m_DefaultValues": { "data": { "m_BoolValues": [] } },
                },
                "m_TOS": [],
            }),
        ),
    );
    o.insert(
        22,
        (
            95,
            json!({ "m_GameObject": pptr(1), "m_Enabled": true, "m_Controller": pptr(21) }),
        ),
    );
    o
}

fn exported(o: &Objects, systems: &[i64]) -> Value {
    export_anim_with_systems(
        o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
        systems,
    )
    .0
    .expect("anim block")
}

#[test]
fn a_clip_binding_on_a_particle_system_becomes_a_track_on_its_systems() {
    let child = i64::from(crc32(b"child"));
    let bindings = json!([
        { "path": child, "attribute": i64::from(crc32(b"InitialModule.startSize.minScalar")), "typeID": 198, "customType": 27 },
        { "path": child, "attribute": i64::from(crc32(b"ColorModule.enabled")), "typeID": 198, "customType": 27 },
    ]);
    let o = clip_prefab("Torappu/Particles/Additive", bindings, json!([0.1, 1.0]));
    let a = exported(&o, &[99, 3]);
    let tracks: Vec<&Value> = a["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| t["prop"] == "ps")
        .collect();
    assert_eq!(tracks.len(), 2);
    assert_eq!(tracks[0]["sys"], json!([1]));
    assert_eq!(tracks[0]["key"], "InitialModule.startSize.minScalar");
    assert_eq!(tracks[0]["rest"], json!([0.5]));
    assert_eq!(tracks[0]["waits"], false);
    assert_eq!(tracks[0]["keys"][0], json!([[0.0, 0.1]]));
    assert_eq!(
        tracks[1]["key"],
        format!("?{:08x}", crc32(b"ColorModule.enabled"))
    );
    let unbound = exported(&o, &[99]);
    assert!(
        unbound["clips"][0]["tracks"]
            .as_array()
            .unwrap()
            .iter()
            .all(|t| t["prop"] != "ps")
    );
}

#[test]
fn a_mesh_whose_program_the_stage_lacks_is_a_held_renderer_by_name() {
    let o = clip_prefab(
        "Torappu/Particles/Disturb/Disturb Unlisted",
        json!([]),
        json!([]),
    );
    let a = exported(&o, &[]);
    assert_eq!(a["meshes"], json!([]));
    assert_eq!(
        a["held"],
        json!([{ "node": 1, "name": "child", "class": "MeshRenderer", "need": MESH_SHADER_NEED }])
    );
}

fn counted_system(edit: &[(&str, Value)]) -> Value {
    let mut s = json!({
        "name": "ptc",
        "emitLaw": true,
        "looping": true,
        "maxParticles": 1000,
        "lifetime": { "mode": "const", "v": 4.0 },
    });
    for (k, v) in edit {
        s[*k] = v.clone();
    }
    s
}

/// A counted system on `node` with a ported disturb scroll, which `settle_uv_scroll` gives back to the hold when a clip switches its chain.
fn scrolled_system(node: i64) -> Value {
    counted_system(&[
        ("node", json!(node)),
        ("ram", json!({ "kind": "origin", "disturbTex": 0 })),
        (
            "uvScroll",
            json!({ "speed": [0.4, 0.0], "fract": true, "keep": true, "stopAfter": null }),
        ),
        ("storyNeeds", json!(["uvScroll"])),
    ])
}

fn needs_of(s: &Value) -> Vec<String> {
    s["storyNeeds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|n| n.as_str().map(str::to_string))
        .collect()
}

fn paced_track(key: &str, segs: Value, keys: Value) -> Value {
    json!({ "sys": [0], "prop": "ps", "key": key, "at": 0, "rest": [1.0], "waits": false, "keys": [keys], "segs": [segs] })
}

fn still_counted(system: Value, track: Value, length: f64) -> bool {
    let mut meta = json!({
        "systems": [system],
        "anim": { "clips": [{ "name": "c", "length": length, "tracks": [track] }] },
    });
    bind_particle_tracks(&mut meta);
    let s = &meta["systems"][0];
    let needs: Vec<&str> = s["storyNeeds"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    let law = s["emitLaw"] == json!(true);
    assert_ne!(law, needs.contains(&"emitCount"), "{s}");
    law
}

#[test]
fn a_clip_speed_keeps_a_system_on_the_count_only_inside_the_bounds_the_count_was_run_for() {
    let constant = |v: f64| {
        paced_track(
            "simulationSpeed",
            json!([[0.0, 0.0, 0.0, 0.0, v]]),
            json!([[0.0, v]]),
        )
    };
    let plain = || counted_system(&[]);
    for v in [0.1, 0.0007, 1.0, 2.5, 9.99] {
        assert!(still_counted(plain(), constant(v), 1.0), "{v}");
    }
    for v in [0.0, -0.0, -1.0, 0.0005, 10.0, 10.5, 150.0] {
        assert!(!still_counted(plain(), constant(v), 1.0), "{v}");
    }
    let ramp = paced_track(
        "simulationSpeed",
        json!([
            [-3.402_823_466_385_288_6e38, 0.0, 0.0, 0.0, 1.0],
            [
                7.733_333_110_809_326,
                8.333_337_783_813_477,
                -7.500_002_384_185_791,
                0.0,
                1.0
            ],
            [
                8.333_333_015_441_895,
                0.0,
                0.0,
                0.0,
                0.100_000_001_490_116_12
            ]
        ]),
        json!([[7.733_333, 1.0], [8.0, 0.624_691], [8.333_333, 0.1]]),
    );
    assert!(still_counted(plain(), ramp.clone(), 8.333_333_015_441_895));
    let dip = paced_track(
        "simulationSpeed",
        json!([[0.0, 5.2, 0.0, -6.0, 1.0], [1.0, 0.0, 0.0, 0.0, 0.2]]),
        json!([[0.0, 1.0], [1.0, 0.2]]),
    );
    assert!(!still_counted(plain(), dip, 2.0));
    let falling = paced_track(
        "simulationSpeed",
        json!([[0.0, 0.0, 0.0, -1.0, 1.0]]),
        json!([[0.0, 1.0], [0.5, 0.5]]),
    );
    assert!(still_counted(plain(), falling.clone(), 0.5));
    assert!(!still_counted(plain(), falling, 2.0));
    let unread = paced_track(
        "simulationSpeed",
        json!([[0.0, 0.0, 0.0, 0.0, null]]),
        json!([]),
    );
    assert!(!still_counted(plain(), unread, 1.0));
    let mut unsampled = constant(0.5);
    if let Some(t) = unsampled.as_object_mut() {
        t.remove("segs");
    }
    assert!(!still_counted(plain(), unsampled, 1.0));
    let warmed = counted_system(&[("prewarm", json!(true))]);
    assert!(!still_counted(warmed, ramp.clone(), 8.333_333_015_441_895));
    let once = counted_system(&[("prewarm", json!(true)), ("looping", json!(false))]);
    assert!(still_counted(once, ramp, 8.333_333_015_441_895));
    let mut held = json!({ "systems": [json!({ "name": "ptc" })], "anim": { "clips": [{ "name": "c", "length": 1.0, "tracks": [constant(0.0)] }] } });
    bind_particle_tracks(&mut held);
    assert_eq!(
        held["systems"][0]["storyNeeds"],
        json!([PARTICLE_TRACK_NEED])
    );
    assert!(held["systems"][0].get("emitLaw").is_none());
}

#[test]
fn a_clip_start_lifetime_keeps_a_counted_system_unless_it_feeds_a_pre_roll_or_a_shader_emitter_past_its_room()
 {
    let life = || {
        paced_track(
            "InitialModule.startLifetime.scalar",
            json!([[0.0, 0.0, 0.0, 0.0, 40.0]]),
            json!([[0.0, 40.0]]),
        )
    };
    let quad =
        json!({ "pos": [-1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, 1.0], "idx": [0, 1, 2, 0, 2, 3] });
    let shaded = |cap: i64| {
        counted_system(&[
            ("ram", json!({ "kind": "disturb" })),
            ("mesh", quad.clone()),
            ("maxParticles", json!(cap)),
        ])
    };
    assert!(still_counted(shaded(16_383), life(), 1.0));
    assert!(!still_counted(shaded(16_384), life(), 1.0));
    assert!(still_counted(
        counted_system(&[("maxParticles", json!(100_000))]),
        life(),
        1.0
    ));
    assert!(!still_counted(
        counted_system(&[("prewarm", json!(true))]),
        life(),
        1.0
    ));
    let mut lower = life();
    lower["key"] = json!("InitialModule.startLifetime.minScalar");
    assert!(!still_counted(shaded(16_384), lower, 1.0));
    let size = paced_track(
        "InitialModule.startSize.scalar",
        json!([[0.0, 0.0, 0.0, 0.0, 40.0]]),
        json!([[0.0, 40.0]]),
    );
    let mut sized = shaded(16_384);
    sized["startSize"] = json!({ "mode": "const", "v": 1.0 });
    assert!(still_counted(sized, size, 1.0));
}

/// Instantiate wakes particle systems (awake queue 0x10) before the Animator (0x12), so a looping prewarm system that wakes with its prefab pre-rolls on its serialized values (S/bE3/py/nearl.py: 200 shapes, 275 pre-rolls, none after Animator work).
#[test]
fn a_clip_start_lifetime_or_speed_keeps_a_prewarm_system_counted_only_when_it_wakes_with_its_prefab()
 {
    let life = paced_track(
        "InitialModule.startLifetime.scalar",
        json!([[0.0, 0.0, 0.0, 0.0, 0.5]]),
        json!([[0.0, 0.5]]),
    );
    let speed = paced_track(
        "simulationSpeed",
        json!([[0.0, 0.0, 0.0, 0.0, 2.0]]),
        json!([[0.0, 2.0]]),
    );
    let warmed = |node: Value| counted_system(&[("prewarm", json!(true)), ("node", node)]);
    let run = |system: Value, track: Value, nodes: Value, extra: Option<Value>| {
        let mut tracks = vec![track];
        tracks.extend(extra);
        let mut meta = json!({
            "systems": [system],
            "anim": { "nodes": nodes, "clips": [{ "name": "c", "length": 3.5, "tracks": tracks }] },
        });
        bind_particle_tracks(&mut meta);
        let s = &meta["systems"][0];
        let law = s["emitLaw"] == json!(true);
        assert_ne!(law, needs_of(s).contains(&"emitCount".to_string()), "{s}");
        law
    };
    let chain = |mid: bool| {
        json!([
            { "name": "AVG_nearl_trail", "active": true },
            { "name": "pos", "parent": 0, "active": mid },
            { "name": "ptc", "parent": 1, "active": true },
        ])
    };
    for track in [life.clone(), speed.clone()] {
        assert!(run(warmed(json!(2)), track.clone(), chain(true), None));
        assert!(!run(warmed(json!(2)), track.clone(), chain(false), None));
        assert!(!run(warmed(json!(9)), track.clone(), chain(true), None));
        assert!(!run(warmed(Value::Null), track.clone(), chain(true), None));
        let switch = json!({ "node": 1, "prop": "active", "keys": [[[0.0, 1.0], [1.0, 0.0]]], "segs": Value::Null });
        assert!(!run(
            warmed(json!(2)),
            track.clone(),
            chain(true),
            Some(switch)
        ));
        let steady = json!({ "node": 1, "prop": "active", "keys": [[[0.0, 1.0], [1.0, 1.0]]], "segs": Value::Null });
        assert!(run(
            warmed(json!(2)),
            track.clone(),
            chain(true),
            Some(steady)
        ));
        let mut unknown = chain(true);
        unknown[1]["active"] = json!(null);
        assert!(!run(warmed(json!(2)), track, unknown, None));
    }
    let fast = paced_track(
        "simulationSpeed",
        json!([[0.0, 0.0, 0.0, 0.0, 12.0]]),
        json!([[0.0, 12.0]]),
    );
    assert!(!run(warmed(json!(2)), fast, chain(true), None));
    let quad =
        json!({ "pos": [-1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, 1.0], "idx": [0, 1, 2, 0, 2, 3] });
    let mut roomless = warmed(json!(2));
    roomless["ram"] = json!({ "kind": "disturb" });
    roomless["mesh"] = quad;
    roomless["maxParticles"] = json!(16_384);
    assert!(!run(roomless, life, chain(true), None));
}

#[test]
fn a_node_a_clip_switches_keeps_its_systems_counted_and_sends_their_ported_scroll_back_to_the_hold()
{
    let run_raw = |rest: bool, at: usize, keys: Value, segs: Value| {
        let mut meta = json!({
            "systems": [scrolled_system(2), scrolled_system(3)],
            "anim": {
                "nodes": [
                    { "name": "root", "active": true },
                    { "name": "group", "parent": 0, "active": rest },
                    { "name": "rain", "parent": 1, "active": true },
                    { "name": "aside", "parent": 0, "active": true },
                ],
                "clips": [{ "name": "c", "length": 1.0, "tracks": [{ "node": at, "prop": "active", "keys": [keys], "segs": segs }] }],
            },
        });
        bind_particle_tracks(&mut meta);
        for s in meta["systems"].as_array().into_iter().flatten() {
            assert_eq!(s["emitLaw"], json!(true), "{s}");
            assert!(!needs_of(s).contains(&"emitCount".to_string()), "{s}");
        }
        settle_uv_scroll(&mut meta);
        (
            meta["systems"][0]["uvScroll"].is_object(),
            meta["systems"][1]["uvScroll"].is_object(),
        )
    };
    let run_with = |rest: bool, at: usize, values: &[f64], segs: Value| {
        let keys: Vec<Value> = values
            .iter()
            .enumerate()
            .map(|(i, v)| json!([i as f64 * 0.5, v]))
            .collect();
        run_raw(rest, at, json!(keys), segs)
    };
    let run = |rest: bool, at: usize, values: &[f64]| run_with(rest, at, values, Value::Null);
    assert_eq!(run(true, 1, &[1.0, 0.0]), (false, true));
    assert_eq!(run(true, 2, &[1.0, 0.0, 1.0]), (false, true));
    assert_eq!(run(false, 1, &[0.0, 1.0]), (false, true));
    assert_eq!(run(true, 1, &[1.0, 1.0]), (true, true));
    assert_eq!(run(false, 1, &[0.0, 0.0]), (true, true));
    assert_eq!(run(true, 0, &[1.0, 0.0]), (false, false));
    assert_eq!(run(true, 3, &[0.0]), (true, false));
    assert_eq!(run(true, 1, &[1.0, 0.7]), (true, true));
    assert_eq!(run(true, 1, &[1.0, 1.9]), (true, true));
    assert_eq!(run(true, 1, &[1.0, 0.0005]), (false, true));
    assert_eq!(run(true, 1, &[1.0, -0.5]), (false, true));
    assert_eq!(run(true, 1, &[1.0, -1.5]), (false, true));
    assert_eq!(run(true, 1, &[1.0, -1.0]), (false, true));
    assert_eq!(run(false, 1, &[0.0, 0.3]), (false, true));
    assert_eq!(run(false, 1, &[0.0, 0.7]), (false, true));
    assert_eq!(run(false, 1, &[0.0, 0.0005]), (true, true));
    assert_eq!(run(false, 1, &[0.0, 1.0]), (false, true));
    assert_eq!(run(false, 1, &[0.0, -1.5]), (false, true));
    assert_eq!(run(false, 1, &[0.0, -1.0]), (false, true));
    assert_eq!(run(false, 1, &[0.0, -0.5]), (false, true));
    assert_eq!(run(false, 1, &[0.0, -0.0005]), (true, true));
    let edge = f64::from(0.001_f32);
    assert_eq!(run(true, 1, &[1.0, edge]), (false, true));
    assert_eq!(run(false, 1, &[0.0, edge]), (false, true));
    assert_eq!(run(false, 1, &[0.0, -edge]), (false, true));
    assert_eq!(run(true, 1, &[1.0, edge * (1.0 + 2e-6)]), (true, true));
    let above = f64::from(f32::from_bits(0.001_f32.to_bits() + 1));
    assert_eq!(run(true, 1, &[1.0, above]), (false, true));
    assert_eq!(run(false, 1, &[0.0, edge * (1.0 - 2e-6)]), (true, true));
    assert_eq!(
        run_raw(true, 1, json!([[0.0, 1.0], [0.5, "x"]]), Value::Null),
        (false, true)
    );
    let flat = |t: f64, v: f64| json!([t, 0.0, 0.0, 0.0, v]);
    let held = json!([[flat(0.0, 1.0), flat(0.5, 1.0)]]);
    let shallow = json!([[[0.0, -4.0, 4.0, -1.0, 1.0], flat(0.5, 1.0)]]);
    let dipping = json!([[[0.0, 0.0, 16.0, -8.0, 1.0], flat(0.5, 1.0)]]);
    let ramp = json!([[[0.0, 0.0, 0.0, -2.0, 2.0], flat(0.5, 1.0)]]);
    assert_eq!(run_with(true, 1, &[1.0, 1.0], held), (true, true));
    assert_eq!(run_with(true, 1, &[1.0, 1.0], shallow), (true, true));
    assert_eq!(run_with(true, 1, &[1.0, 1.0], dipping), (false, true));
    assert_eq!(run_with(true, 1, &[2.0, 1.0], ramp), (true, true));
    let fading = |end: f64| json!([[[0.0, 0.0, 0.0, -2.0 * (1.0 - end), 1.0], flat(0.5, end)]]);
    assert_eq!(run_with(true, 1, &[1.0, 0.0], fading(0.0)), (false, true));
    assert_eq!(
        run_with(true, 1, &[1.0, 0.002], fading(0.002)),
        (true, true)
    );
    assert_eq!(run_with(true, 1, &[1.0, edge], fading(edge)), (false, true));
    let steps = json!([[flat(0.0, 1.0), flat(0.5, 1.9)]]);
    assert_eq!(run_with(true, 1, &[1.0, 1.9], steps), (true, true));
}

#[test]
fn a_system_any_number_of_levels_under_a_switched_node_is_found_switched_and_stays_counted() {
    let mut meta = json!({
        "systems": [scrolled_system(4), scrolled_system(3), scrolled_system(5)],
        "anim": {
            "nodes": [
                { "name": "root", "active": true },
                { "name": "group", "parent": 0, "active": true },
                { "name": "a", "parent": 1, "active": true },
                { "name": "b", "parent": 2, "active": true },
                { "name": "c", "parent": 3, "active": true },
                { "name": "aside", "parent": 0, "active": true },
            ],
            "clips": [{ "name": "c", "length": 1.0, "tracks": [{ "node": 1, "prop": "active", "keys": [[[0.0, 1.0], [0.5, 0.0]]] }] }],
        },
    });
    bind_particle_tracks(&mut meta);
    let counted: Vec<bool> = (0..3_usize)
        .map(|i| meta["systems"][i]["emitLaw"] == json!(true))
        .collect();
    assert_eq!(counted, vec![true, true, true]);
    settle_uv_scroll(&mut meta);
    let ported: Vec<bool> = (0..3_usize)
        .map(|i| meta["systems"][i]["uvScroll"].is_object())
        .collect();
    assert_eq!(ported, vec![false, false, true]);
    assert_eq!(meta["systems"][0]["storyNeeds"], json!(["uvScrollScript"]));
}

#[test]
fn an_emission_property_a_clip_has_no_exact_write_for_holds_its_system() {
    let s = system();
    for key in [
        "EmissionModule.rateOverTime.scalar",
        "EmissionModule.enabled",
        "InitialModule.maxNumParticles",
        "startDelay",
        "startDelay.scalar",
        "looping",
        "lengthInSec",
        "?1a2b3c4d",
    ] {
        assert!(
            particle_writes(&s, key, Some(1.0), false).is_none(),
            "{key}"
        );
        let mut meta = json!({
            "systems": [counted_system(&[])],
            "anim": { "clips": [{ "name": "c", "length": 1.0, "tracks": [track(key, 0, 1.0)] }] },
        });
        bind_particle_tracks(&mut meta);
        assert_eq!(
            meta["systems"][0]["storyNeeds"],
            json!([PARTICLE_TRACK_HELD]),
            "{key}"
        );
    }
    let mut zero = system();
    zero["rateOverDistance"] = json!({ "mode": "const", "v": 0.0 });
    assert!(
        particle_writes(
            &zero,
            "EmissionModule.rateOverDistance.scalar",
            Some(0.0),
            false
        )
        .is_none()
    );
}

#[test]
fn a_clip_writing_a_speed_of_zero_on_a_particle_system_takes_its_counted_system_off_the_count() {
    let child = i64::from(crc32(b"child"));
    let speed = |v: f64| {
        let bindings = json!([
            { "path": child, "attribute": i64::from(crc32(b"simulationSpeed")), "typeID": 198, "customType": 27 },
        ]);
        let o = clip_prefab("Torappu/Particles/Additive", bindings, json!([v]));
        let mut meta = json!({
            "systems": [json!({ "name": "other" }), counted_system(&[])],
            "anim": exported(&o, &[99, 3]),
        });
        bind_particle_tracks(&mut meta);
        let Some(t) = meta["anim"]["clips"][0]["tracks"]
            .as_array()
            .and_then(|ts| ts.iter().find(|t| t["prop"] == "ps"))
        else {
            panic!("the speed binding is a track: {meta}");
        };
        assert_eq!(
            t["to"],
            json!([{ "path": "/simSpeed", "k": 1.0, "sys": 1 }])
        );
        meta["systems"][1]["emitLaw"] == json!(true)
    };
    assert!(!speed(0.0));
    assert!(speed(0.5));
}
