use serde_json::{Value, json};
use std::collections::HashMap;

use unpacker::export::avg_effect::{born_in_fine_steps, operator_sub_emitters, warm_leftover};
use unpacker::export::particles::{ParticleData, RamData};

type Objects = HashMap<i64, (i32, Value)>;

const PARENT_GO: i64 = 1;
const KID_GO: i64 = 2;
const PARENT_PS: i64 = 10;
const KID_PS: i64 = 20;
const INV_SCALE: f64 = 100.0;
const OWN: [f64; 3] = [2.0, 4.0, 3.0];

fn pptr(id: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": id })
}

fn ps(go: i64) -> Value {
    json!({
        "m_GameObject": pptr(go),
        "looping": false,
        "lengthInSec": 5.0,
        "prewarm": false,
        "scalingMode": 1,
        "simulationSpeed": 1.0,
        "startDelay": { "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 },
        "InitialModule": { "startLifetime": { "minMaxState": 0, "scalar": 1.5 }, "startSpeed": { "minMaxState": 0, "scalar": 0.0, "minScalar": 0.0 } },
        "EmissionModule": { "enabled": true, "rateOverTime": { "minMaxState": 0, "scalar": 10.0 }, "m_Bursts": [] },
        "ShapeModule": { "enabled": false },
        "InheritVelocityModule": { "enabled": false },
        "SubModule": { "enabled": false, "subEmitters": [] },
    })
}

fn link(emitter: i64) -> Value {
    json!({ "emitter": pptr(emitter), "type": 0, "properties": 0, "emitProbability": 0.5 })
}

/// A parent whose one Birth link names a shapeless child at rest.
fn scene() -> Objects {
    let mut parent = ps(PARENT_GO);
    parent["SubModule"] = json!({ "enabled": true, "subEmitters": [link(KID_PS)] });
    HashMap::from([
        (PARENT_GO, (1, json!({ "m_Name": "lead" }))),
        (KID_GO, (1, json!({ "m_Name": "kid" }))),
        (PARENT_PS, (198, parent)),
        (KID_PS, (198, ps(KID_GO))),
    ])
}

fn record(go: i64) -> ParticleData {
    ParticleData {
        json: json!({ "name": go, "renderMode": "billboard", "duration": 5.0, "emitDir": [0.0, 1.0], "shape": { "type": "none" }, "emission": { "enabled": true }, "maxParticles": 100 }),
        go_pid: go,
        tex_val: None,
        alpha_val: None,
        tex_pid: None,
        tex_st: [1.0, 1.0, 0.0, 0.0],
        mat_tex_slots: None,
        trail_tex_val: None,
        trail_alpha_val: None,
        trail_tex_pid: None,
        trail_tex_st: [1.0, 1.0, 0.0, 0.0],
        ram: None,
        trail_ram: None,
        story_texs: Vec::new(),
        story: false,
    }
}

fn systems() -> Vec<ParticleData> {
    vec![record(PARENT_GO), record(KID_GO)]
}

fn run(objects: &Objects, particles: &mut [ParticleData]) -> usize {
    operator_sub_emitters(objects, particles, INV_SCALE, &|_| OWN)
}

/// A scene the routine must leave exactly as it found it.
fn held(what: &str, objects: &Objects, mut particles: Vec<ParticleData>) {
    let was: Vec<Value> = particles.iter().map(|p| p.json.clone()).collect();
    assert_eq!(run(objects, &mut particles), 0, "{what}");
    let now: Vec<Value> = particles.iter().map(|p| p.json.clone()).collect();
    assert_eq!(now, was, "{what}");
}

fn kid_of(objects: &mut Objects) -> &mut Value {
    &mut objects.get_mut(&KID_PS).unwrap().1
}

fn parent_of(objects: &mut Objects) -> &mut Value {
    &mut objects.get_mut(&PARENT_PS).unwrap().1
}

#[test]
fn a_birth_link_marks_the_parent_and_the_child_and_nothing_else() {
    let mut particles = systems();
    assert_eq!(run(&scene(), &mut particles), 1);
    let (parent, kid) = (&particles[0].json, &particles[1].json);
    assert_eq!(
        parent["subLinks"],
        json!([{ "child": "kid", "childId": 0, "type": "birth", "probability": 0.5, "inherit": 0 }])
    );
    assert_eq!(kid["subId"], json!(0));
    assert_eq!(kid["subEmitterOf"], json!("lead"));
    assert_eq!(kid["subLife"], json!(1.5));
    assert!(
        kid.get("spawn3").is_none(),
        "a shapeless child at rest needs no frame"
    );
    let mut bare = [parent.clone(), kid.clone()];
    for (v, keys) in bare
        .iter_mut()
        .zip([&["subLinks"][..], &["subId", "subEmitterOf", "subLife"][..]])
    {
        for k in keys {
            v.as_object_mut().unwrap().remove(*k);
        }
    }
    assert_eq!(
        bare.to_vec(),
        systems().iter().map(|p| p.json.clone()).collect::<Vec<_>>()
    );
}

#[test]
fn a_child_with_a_start_speed_takes_a_frame_on_its_own_scale() {
    let mut objects = scene();
    kid_of(&mut objects)["InitialModule"]["startSpeed"]["scalar"] = json!(3.0);
    let mut particles = systems();
    assert_eq!(run(&objects, &mut particles), 1);
    let kid = &particles[1].json;
    let spawn = &kid["spawn3"];
    assert_eq!(
        spawn["unit"],
        json!(f64::midpoint(OWN[0], OWN[1]) * INV_SCALE)
    );
    let lin: Vec<f64> = spawn["lin"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    for (j, own) in OWN.iter().enumerate() {
        let len = (0..3).map(|i| lin[3 * i + j].powi(2)).sum::<f64>().sqrt();
        assert!((len - own * INV_SCALE).abs() < 1e-9, "column {j}");
    }
    assert!(kid.get("storyNeeds").is_none());
    assert_eq!(
        kid["emitDir"],
        json!([0.0, 1.0]),
        "the reader without the frame keeps its direction"
    );
}

#[test]
fn a_child_with_a_shape_takes_the_shape_in_its_frame() {
    let mut objects = scene();
    kid_of(&mut objects)["ShapeModule"] = json!({ "enabled": true, "type": 0, "radius": { "value": 0.5 }, "radiusThickness": 1.0, "arc": { "value": 360.0, "mode": 0 } });
    let mut particles = systems();
    assert_eq!(run(&objects, &mut particles), 1);
    let spawn = &particles[1].json["spawn3"];
    assert_eq!(spawn["type"], json!(0));
    assert_eq!(spawn["radius"], json!(0.5));
}

#[test]
fn a_link_the_reader_cannot_carry_whole_is_left_alone() {
    let edit = |what: &str, f: &dyn Fn(&mut Objects)| {
        let mut objects = scene();
        f(&mut objects);
        held(what, &objects, systems());
    };
    edit("a Death link", &|o| {
        parent_of(o)["SubModule"]["subEmitters"][0]["type"] = json!(2)
    });
    edit("inherited properties", &|o| {
        parent_of(o)["SubModule"]["subEmitters"][0]["properties"] = json!(1)
    });
    edit("an empty entry before the link", &|o| {
        parent_of(o)["SubModule"]["subEmitters"] = json!([link(0), link(KID_PS)]);
    });
    edit("a start delay", &|o| {
        kid_of(o)["startDelay"]["scalar"] = json!(0.5)
    });
    let inherit = |mode: i64, state: i64| json!({ "enabled": true, "m_Mode": mode, "m_Curve": { "minMaxState": state, "scalar": 0.5, "minScalar": 0.1 } });
    edit("velocity inherited each frame", &|o| {
        kid_of(o)["moveWithTransform"] = json!(1);
        kid_of(o)["InheritVelocityModule"] = inherit(1, 0);
    });
    edit("velocity inherited in Custom space", &|o| {
        kid_of(o)["moveWithTransform"] = json!(2);
        kid_of(o)["InheritVelocityModule"] = inherit(0, 0);
    });
    edit(
        "velocity inherited in a space the file does not name",
        &|o| {
            kid_of(o)["InheritVelocityModule"] = inherit(0, 0);
        },
    );
    edit("velocity inherited between two constants", &|o| {
        kid_of(o)["moveWithTransform"] = json!(1);
        kid_of(o)["InheritVelocityModule"] = inherit(0, 3);
    });
    edit("a pre-rolled parent", &|o| {
        parent_of(o)["prewarm"] = json!(true)
    });
    edit("a pre-rolled child", &|o| {
        kid_of(o)["prewarm"] = json!(true)
    });
    edit("a child that leads its own", &|o| {
        kid_of(o)["SubModule"] = json!({ "enabled": true, "subEmitters": [] });
    });
    edit("a moving child on Hierarchy scale", &|o| {
        kid_of(o)["InitialModule"]["startSpeed"]["scalar"] = json!(3.0);
        kid_of(o)["scalingMode"] = json!(0);
    });
    edit("a shape the frame cannot lay out", &|o| {
        kid_of(o)["ShapeModule"] = json!({ "enabled": true, "type": 17 });
    });
    edit("an arc mode the frame names a need for", &|o| {
        kid_of(o)["ShapeModule"] = json!({ "enabled": true, "type": 10, "radius": { "value": 0.5 }, "arc": { "value": 360.0, "mode": 2 } });
    });
    edit("a rate over time between two constants", &|o| {
        kid_of(o)["EmissionModule"]["rateOverTime"]["minMaxState"] = json!(3);
    });
    edit("a rate over distance on a curve", &|o| {
        kid_of(o)["EmissionModule"]["rateOverDistance"] =
            json!({ "minMaxState": 1, "scalar": 2.0 });
    });
    edit("a ring buffer on the child", &|o| {
        kid_of(o)["ringBufferMode"] = json!(1)
    });
    edit("a ring buffer on the parent", &|o| {
        parent_of(o)["ringBufferMode"] = json!(1)
    });
    edit("a link to the parent itself", &|o| {
        parent_of(o)["SubModule"]["subEmitters"] = json!([link(PARENT_PS)]);
    });
    let burst = |edit: &dyn Fn(&mut Value)| {
        let mut b = json!({ "time": 0.0, "countCurve": { "minMaxState": 0, "scalar": 5.0 }, "cycleCount": 1, "repeatInterval": 0.01, "probability": 1.0 });
        edit(&mut b);
        json!([b])
    };
    edit("a burst that repeats", &|o| {
        kid_of(o)["EmissionModule"]["m_Bursts"] = burst(&|b| b["cycleCount"] = json!(4));
    });
    edit("a burst that may not fire", &|o| {
        kid_of(o)["EmissionModule"]["m_Bursts"] = burst(&|b| b["probability"] = json!(0.3));
    });
    edit("a burst count between two constants", &|o| {
        kid_of(o)["EmissionModule"]["m_Bursts"] =
            burst(&|b| b["countCurve"]["minMaxState"] = json!(3));
    });
    edit("a burst count that is not whole", &|o| {
        kid_of(o)["EmissionModule"]["m_Bursts"] =
            burst(&|b| b["countCurve"]["scalar"] = json!(2.6));
    });
    assert_eq!(
        {
            let mut objects = scene();
            kid_of(&mut objects)["EmissionModule"]["m_Bursts"] = burst(&|_| {});
            run(&objects, &mut systems())
        },
        1,
        "one firing at a whole constant count is carried"
    );
    edit("a probability that is no number", &|o| {
        parent_of(o)["SubModule"]["subEmitters"][0]["emitProbability"] = json!("nan");
    });
    edit("a probability past 1", &|o| {
        parent_of(o)["SubModule"]["subEmitters"][0]["emitProbability"] = json!(1.5);
    });
    edit("a field that is not finite", &|o| {
        kid_of(o)["EmissionModule"]["rateOverTime"]["scalar"] = json!("nan");
    });
    edit("a child on its own simulation speed", &|o| {
        kid_of(o)["simulationSpeed"] = json!(0.5)
    });
    edit("a parent on its own simulation speed", &|o| {
        parent_of(o)["simulationSpeed"] = json!(1.5)
    });
}

#[test]
fn a_child_with_no_scale_takes_no_frame() {
    let mut objects = scene();
    kid_of(&mut objects)["InitialModule"]["startSpeed"]["scalar"] = json!(3.0);
    let mut particles = systems();
    let was: Vec<Value> = particles.iter().map(|p| p.json.clone()).collect();
    assert_eq!(
        operator_sub_emitters(&objects, &mut particles, INV_SCALE, &|_| [0.0, 0.0, 1.0]),
        0
    );
    assert_eq!(
        particles.iter().map(|p| p.json.clone()).collect::<Vec<_>>(),
        was
    );
}

#[test]
fn a_mesh_shape_is_left_alone() {
    let mut objects = scene();
    kid_of(&mut objects)["ShapeModule"] = json!({ "enabled": true, "type": 6, "placementMode": 0 });
    let mut particles = systems();
    particles[1].json["shape"]["meshPoints"] =
        json!([[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]]);
    held("a mesh shape", &objects, particles);
}

#[test]
fn the_frame_carries_the_childs_own_turn() {
    let mut objects = scene();
    kid_of(&mut objects)["InitialModule"]["startSpeed"]["scalar"] = json!(3.0);
    let half = std::f64::consts::FRAC_1_SQRT_2;
    // A quarter turn about Z: the child's X lies along +Y, its Y along -X.
    objects.insert(
        21,
        (4, json!({ "m_GameObject": pptr(KID_GO), "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": half, "w": half }, "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 }, "m_Father": pptr(0) })),
    );
    let mut particles = systems();
    assert_eq!(run(&objects, &mut particles), 1);
    let lin: Vec<f64> = particles[1].json["spawn3"]["lin"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_f64().unwrap())
        .collect();
    let want = [
        0.0,
        -OWN[1] * INV_SCALE,
        0.0,
        OWN[0] * INV_SCALE,
        0.0,
        0.0,
        0.0,
        0.0,
        OWN[2] * INV_SCALE,
    ];
    for (got, want) in lin.iter().zip(want) {
        assert!((got - want).abs() < 1e-6, "{lin:?}");
    }
}

#[test]
fn a_parent_that_is_itself_a_child_leads_nothing() {
    let mut objects = scene();
    let mut top = ps(3);
    top["SubModule"] = json!({ "enabled": true, "subEmitters": [link(PARENT_PS)] });
    objects.insert(3, (1, json!({ "m_Name": "top" })));
    objects.insert(30, (198, top));
    let mut particles = systems();
    particles.push(record(3));
    held("a chain of three", &objects, particles);
}

#[test]
fn a_parent_lists_each_of_its_two_children() {
    let mut objects = scene();
    objects.insert(4, (1, json!({ "m_Name": "second" })));
    objects.insert(40, (198, ps(4)));
    parent_of(&mut objects)["SubModule"]["subEmitters"] = json!([link(KID_PS), link(40)]);
    let mut particles = systems();
    particles.push(record(4));
    assert_eq!(run(&objects, &mut particles), 2);
    let links = particles[0].json["subLinks"].as_array().unwrap();
    assert_eq!(links.len(), 2);
    for (at, name) in [(1, "kid"), (2, "second")] {
        let id = &particles[at].json["subId"];
        assert!(
            links
                .iter()
                .any(|l| l["childId"] == *id && l["child"] == json!(name)),
            "{name}"
        );
    }
    assert_ne!(particles[1].json["subId"], particles[2].json["subId"]);
}

#[test]
fn a_pre_rolled_parent_leads_while_the_child_can_step_with_it() {
    let mut objects = scene();
    parent_of(&mut objects)["prewarm"] = json!(true);
    let warm = |sec: Value| {
        let mut particles = systems();
        particles[0].json["prewarmSec"] = sec;
        particles
    };
    let mut short = warm(json!(1.600000023841858));
    assert_eq!(run(&objects, &mut short), 1);
    held("a pre-roll with no length", &objects, systems());
    // 0.02 s is under one fixed step, and a sixtieth more is not.
    held(
        "a pre-roll whose leftover runs into the next fixed step",
        &objects,
        warm(json!(0.02)),
    );
}

#[test]
fn a_world_child_takes_its_share_of_the_parent_particles_velocity() {
    let inherit = json!({ "enabled": true, "m_Mode": 0, "m_Curve": { "minMaxState": 0, "scalar": 0.5, "minScalar": 0.0 } });
    let mut world = scene();
    kid_of(&mut world)["moveWithTransform"] = json!(1);
    kid_of(&mut world)["InheritVelocityModule"] = inherit.clone();
    let mut particles = systems();
    assert_eq!(run(&world, &mut particles), 1);
    assert_eq!(
        particles[1].json["inheritVelocity"],
        json!({ "mode": "initial", "k": 0.5 })
    );

    let mut local = scene();
    kid_of(&mut local)["moveWithTransform"] = json!(0);
    kid_of(&mut local)["InheritVelocityModule"] = inherit;
    let mut particles = systems();
    assert_eq!(
        run(&local, &mut particles),
        1,
        "the module does nothing in Local space"
    );
    assert!(particles[1].json.get("inheritVelocity").is_none());
}

#[test]
fn a_pre_roll_leaves_what_the_reader_leaves() {
    // The reader's `storyWarmSteps(sec, duration).left`, asserted there on the same inputs.
    for (sec, duration, left) in [
        (1.600000023841858, 1.0, 1.5497207641601562e-06_f64),
        (7.0, 5.0, 6.67572021484375e-06),
        (12.0, 5.0, 4.76837158203125e-06),
        (6.0, 0.1, 5.7220458984375e-06),
        (7.02, 5.0, 0.020006656646728516),
        (5.25, 0.15, 0.016671180725097656),
    ] {
        assert_eq!(
            warm_leftover(sec, duration).map(f64::from),
            Some(left),
            "{sec} over {duration}"
        );
    }
    assert_eq!(warm_leftover(7.0, 0.0), None);
    assert_eq!(
        warm_leftover(7.0, 0.04),
        None,
        "a duration no system the count reads has"
    );
    assert!(warm_leftover(7.0, 0.05).is_some());
    assert_eq!(warm_leftover(7.0, f64::NAN), None);
}

#[test]
fn a_long_pre_roll_bears_in_fine_steps_only_for_a_short_lived_child() {
    assert!(born_in_fine_steps(7.0, 5.0, 1.8));
    assert!(born_in_fine_steps(7.0, 5.0, 5.0));
    assert!(
        !born_in_fine_steps(7.0, 5.0, 5.5),
        "a birth while more than five seconds are owed"
    );
    assert!(
        !born_in_fine_steps(7.02, 5.0, 1.8),
        "the leftover and a frame reach a step"
    );
    assert!(
        !born_in_fine_steps(4.0, 5.0, 1.8),
        "five seconds or less is the other rule's"
    );
    assert!(!born_in_fine_steps(7.0, 0.0, 1.8));

    let mut objects = scene();
    parent_of(&mut objects)["prewarm"] = json!(true);
    let warm = |sec: f64| {
        let mut particles = systems();
        particles[0].json["prewarmSec"] = json!(sec);
        particles
    };
    assert_eq!(run(&objects, &mut warm(7.0)), 1, "the child lives 1.5 s");
    held("a leftover that reaches a step", &objects, warm(7.02));
    kid_of(&mut objects)["InitialModule"]["startLifetime"]["scalar"] = json!(5.5);
    held("a child that outlives five seconds", &objects, warm(7.0));
}

#[test]
fn a_child_two_links_name_is_left_alone() {
    let mut objects = scene();
    let mut other = ps(3);
    other["SubModule"] = json!({ "enabled": true, "subEmitters": [link(KID_PS)] });
    objects.insert(3, (1, json!({ "m_Name": "other" })));
    objects.insert(30, (198, other));
    let mut particles = systems();
    particles.push(record(3));
    held("a shared child", &objects, particles);
}

#[test]
fn a_parents_third_link_is_left_alone() {
    let mut objects = scene();
    for (go, id) in [(4, 40), (5, 50)] {
        objects.insert(go, (1, json!({ "m_Name": "early" })));
        objects.insert(id, (198, ps(go)));
    }
    parent_of(&mut objects)["SubModule"]["subEmitters"] = json!([link(40), link(50), link(KID_PS)]);
    let mut particles = systems();
    assert_eq!(
        run(&objects, &mut particles),
        0,
        "the first two are not exported, the third keeps no remainder"
    );
    assert!(particles[1].json.get("subId").is_none());
}

#[test]
fn a_system_exported_twice_or_drawn_as_a_mesh_is_left_alone() {
    let mut twice = systems();
    twice.push(record(KID_GO));
    held("a child exported twice", &scene(), twice);
    let mut mesh = systems();
    mesh[1].json["renderMode"] = json!("mesh");
    held("a mesh child", &scene(), mesh);
    let mut delayed = systems();
    delayed[1].json["delay"] = json!(2.0);
    held("a child an activator delays", &scene(), delayed);
    held(
        "a parent that is not exported",
        &scene(),
        vec![record(KID_GO)],
    );
    let mut doubled = systems();
    doubled.push(record(PARENT_GO));
    held("a parent exported twice", &scene(), doubled);
    let mut noisy = systems();
    noisy[0].json["noise"] = json!({ "strength": 1.0 });
    held("a parent under noise", &scene(), noisy);
    for cap in [json!(0), Value::Null] {
        let mut capped = systems();
        capped[1].json["maxParticles"] = cap;
        held("a child with no room", &scene(), capped);
    }
    let mut unset = systems();
    unset[1].json.as_object_mut().unwrap().remove("emission");
    held("a child with no emission block", &scene(), unset);
    let ram = || {
        Some(RamData {
            json: json!({}),
            texs: Vec::new(),
        })
    };
    for at in [0, 1] {
        let mut shaded = systems();
        shaded[at].ram = ram();
        held("a system on the shader path", &scene(), shaded);
    }
    for (what, key, value) in [
        ("a child with a mesh", "mesh", json!({ "idx": [0, 1, 2] })),
        ("a child a clip rates", "rateCurve", json!([[0.0, 1.0]])),
        ("a child a clip delays", "delayCurve", json!(true)),
        ("a child a clip bursts", "burstCurve", json!(true)),
        ("a child that rides a bone", "followBone", json!("Bone")),
        (
            "a child with emission off",
            "emission",
            json!({ "enabled": false }),
        ),
    ] {
        let mut odd = systems();
        odd[1].json[key] = value;
        held(what, &scene(), odd);
    }
}
