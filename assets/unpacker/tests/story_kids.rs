use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    CULL_QUAD_NEED, Options, SUB_HOLE_NEED, UvScroll, chain_mirrors, collect, settle_cull_faces,
    settle_kid_tally, uv_scroll,
};

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn game_object(o: &mut Objects, go: i64, name: &str) {
    o.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
}

fn transform(o: &mut Objects, tf: i64, go: i64, father: i64, scale: [f64; 3]) {
    o.insert(
        tf,
        (
            4,
            json!({
                "m_GameObject": pptr(go),
                "m_Father": pptr(father),
                "m_LocalPosition": { "x": 0.0, "y": 0.0, "z": 0.0 },
                "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
                "m_LocalScale": { "x": scale[0], "y": scale[1], "z": scale[2] },
            }),
        ),
    );
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v })
}

fn system(o: &mut Objects, pid: i64, go: i64) {
    o.insert(
        pid,
        (
            198,
            json!({
                "m_GameObject": pptr(go),
                "lengthInSec": 1.0,
                "looping": false,
                "InitialModule": {
                    "enabled": true,
                    "maxNumParticles": 100,
                    "startLifetime": constant(0.4),
                    "startSpeed": constant(0.0),
                    "startSize": constant(0.1),
                },
                "EmissionModule": {
                    "enabled": true,
                    "rateOverTime": constant(0.0),
                    "m_Bursts": [{ "time": 0.0, "countCurve": constant(1.0), "cycleCount": 4, "repeatInterval": 0.1, "probability": 1.0 }],
                },
            }),
        ),
    );
}

fn family() -> Objects {
    let mut o = Objects::new();
    game_object(&mut o, 1, "AVG_kids_01");
    transform(&mut o, 11, 1, 0, [1.0; 3]);
    for (go, tf, pid, name) in [
        (2, 12, 20, "arrow"),
        (3, 13, 30, "dot"),
        (4, 14, 40, "star"),
        (5, 15, 50, "ring"),
    ] {
        game_object(&mut o, go, name);
        transform(&mut o, tf, go, 11, [1.0; 3]);
        system(&mut o, pid, go);
    }
    o.get_mut(&20).unwrap().1["SubModule"] = json!({ "enabled": true, "subEmitters": [
        { "emitter": pptr(30), "type": 0, "properties": 0, "emitProbability": 1.0 },
        { "emitter": pptr(40), "type": 0, "properties": 0, "emitProbability": 1.0 },
        { "emitter": pptr(50), "type": 0, "properties": 0, "emitProbability": 1.0 },
    ] });
    o
}

fn needs_of(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

/// The child `name` as exported after `edit` of its raw system `pid`; its count verdict must be one of the two marks.
fn kid(name: &str, pid: i64, edit: &dyn Fn(&mut Value)) -> Value {
    let mut o = family();
    edit(&mut o.get_mut(&pid).unwrap().1);
    let c = collect(&o, &HashMap::new(), Options::default());
    let Some(p) = c.particles.iter().find(|p| p.json["name"] == name) else {
        panic!("{name} is exported");
    };
    let s = p.json.clone();
    assert_ne!(
        s["emitLaw"] == json!(true),
        needs_of(&s).contains(&"emitCount".to_string()),
        "{s}"
    );
    s
}

fn counted(s: &Value) -> bool {
    s["emitLaw"] == json!(true)
}

/// A Birth child counts on its parent particle's clock: a constant rate, read bursts (a repeat keeps its source clock), no own start-delay wait, no remainder unit without a rate over distance.
#[test]
fn a_birth_child_is_counted_on_its_parent_particles_clock_with_its_repeats() {
    let ring = kid("dot", 30, &|_: &mut Value| {});
    assert!(counted(&ring), "{ring}");
    assert_eq!(ring["emitRepeat"], json!([[0.0, 4, 0.1]]));
    assert!(ring.get("emitDelay").is_none());
    assert!(ring.get("subUnit").is_none());
    let looped = kid("dot", 30, &|ps: &mut Value| {
        ps["looping"] = json!(true);
        ps["lengthInSec"] = json!(0.0);
    });
    assert!(counted(&looped), "{looped}");
}

/// What the child's count does not read keeps it on the old counter: a rate curve or two constants, a delay below 0 or on a curve, an emission switched off, no particle, a ring buffer, a short one-shot duration.
#[test]
fn a_child_the_law_was_not_run_on_stays_on_the_old_count() {
    type Held<'a> = (&'a str, &'a dyn Fn(&mut Value));
    let held: [Held; 8] = [
        ("rate curve", &|ps: &mut Value| {
            ps["EmissionModule"]["rateOverTime"] =
                json!({ "minMaxState": 1, "scalar": 5.0, "maxCurve": { "m_Curve": [] } });
        }),
        ("rate two constants", &|ps: &mut Value| {
            ps["EmissionModule"]["rateOverTime"] =
                json!({ "minMaxState": 3, "scalar": 5.0, "minScalar": 1.0 });
        }),
        ("negative delay", &|ps: &mut Value| {
            ps["startDelay"] = constant(-0.5)
        }),
        ("delay curve", &|ps: &mut Value| {
            ps["startDelay"] = json!({ "minMaxState": 1, "scalar": 0.5 });
        }),
        ("emission off", &|ps: &mut Value| {
            ps["EmissionModule"]["enabled"] = json!(false)
        }),
        ("no particle", &|ps: &mut Value| {
            ps["InitialModule"]["maxNumParticles"] = json!(0)
        }),
        ("ring buffer", &|ps: &mut Value| {
            ps["ringBufferMode"] = json!(1)
        }),
        ("short", &|ps: &mut Value| ps["lengthInSec"] = json!(0.01)),
    ];
    for (tag, edit) in held {
        let s = kid("dot", 30, edit);
        assert!(!counted(&s), "{tag} {s}");
        assert!(s.get("emitRepeat").is_none(), "{tag} {s}");
    }
}

/// A rate over distance is counted on every link, constant or one curve, with the px a world unit stands for; a later link rebuilds its remainder from its tally scalars and the particle's own speed.
#[test]
fn a_child_counting_over_its_parents_travel_takes_the_unit_only_on_the_first_two_links() {
    let rod = |v: Value| move |ps: &mut Value| ps["EmissionModule"]["rateOverDistance"] = v.clone();
    let first = kid("dot", 30, &rod(constant(0.1)));
    assert!(counted(&first), "{first}");
    assert_eq!(first["subUnit"], json!(100.0));
    let second = kid(
        "star",
        40,
        &rod(
            json!({ "minMaxState": 1, "scalar": 4.0, "maxCurve": { "m_Curve": [{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }, { "time": 1.0, "value": 0.5, "inSlope": 0.0, "outSlope": 0.0 }] } }),
        ),
    );
    assert!(counted(&second), "{second}");
    assert_eq!(second["subUnit"], json!(100.0));
    let ranged = kid(
        "star",
        40,
        &rod(json!({ "minMaxState": 3, "scalar": 4.0, "minScalar": 1.0 })),
    );
    assert!(!counted(&ranged), "{ranged}");
    let third = kid("ring", 50, &rod(constant(0.1)));
    assert!(counted(&third), "{third}");
    assert_eq!(third["subTally"], json!([0.0, 0.1 * 0.01]));
    assert_eq!(third["subUnit"], json!(100.0));
    let keyed = kid(
        "ring",
        50,
        &rod(
            json!({ "minMaxState": 1, "scalar": 2.0, "maxCurve": { "m_Curve": [{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0 }, { "time": 1.0, "value": 0.5, "inSlope": 0.0, "outSlope": 0.0 }] } }),
        ),
    );
    assert!(counted(&keyed), "{keyed}");
    assert_eq!(keyed["subTally"], json!([0.0, 0.02]));
    let ranged_late = kid(
        "ring",
        50,
        &rod(json!({ "minMaxState": 3, "scalar": 4.0, "minScalar": 1.0 })),
    );
    assert!(!counted(&ranged_late), "{ranged_late}");
    assert!(needs_of(&ranged_late).contains(&"subEmitterTally".to_string()));
    let untallied = kid("ring", 50, &|_: &mut Value| {});
    assert!(!counted(&untallied), "{untallied}");
    let still = kid("ring", 50, &rod(constant(0.0)));
    assert!(counted(&still), "{still}");
    assert_eq!(still["subTally"], json!([0.0, 0.0]));
    assert!(still.get("subUnit").is_none());
}

/// A start delay between two constants keeps Unity's order for the parent particle's word, the larger first when the asset says so, beside the sorted ends the old counter reads.
#[test]
fn a_childs_delay_between_two_constants_keeps_unitys_order() {
    let delay = |lo: f64, hi: f64| {
        move |ps: &mut Value| {
            ps["startDelay"] = json!({ "minMaxState": 3, "minScalar": lo, "scalar": hi })
        }
    };
    let mirrored = kid("dot", 30, &delay(0.5, 0.0));
    assert!(counted(&mirrored), "{mirrored}");
    assert_eq!(mirrored["subDelay"], json!([0.5, 0.0]));
    assert_eq!(mirrored["delay"], json!(0.5));
    assert_eq!(mirrored["delayMin"], json!(0.0));
    let ordered = kid("dot", 30, &delay(0.0, 0.05));
    assert_eq!(ordered["subDelay"], json!([0.0, 0.05]));
    let one = kid("dot", 30, &|ps: &mut Value| {
        ps["startDelay"] = constant(0.2)
    });
    assert!(one.get("subDelay").is_none());
    assert!(counted(&one), "{one}");
    assert_eq!(one["delay"], json!(0.2));
    assert!(one.get("emitDelay").is_none(), "{one}");
}

/// The chain mirrors exactly when an odd count of its scale components is negative.
#[test]
fn a_chain_mirrors_with_an_odd_count_of_negative_scales() {
    let chain = |own: [f64; 3], root: [f64; 3]| {
        let mut o = Objects::new();
        game_object(&mut o, 1, "root");
        transform(&mut o, 11, 1, 0, root);
        game_object(&mut o, 2, "mesh");
        transform(&mut o, 12, 2, 11, own);
        let go_tf: HashMap<i64, i64> = [(1, 11), (2, 12)].into_iter().collect();
        chain_mirrors(&o, &go_tf, 2)
    };
    assert!(!chain([1.0; 3], [1.0; 3]));
    assert!(chain([-1.0, 1.0, 1.0], [1.0; 3]));
    assert!(!chain([-1.0, 1.0, 1.0], [1.0, -2.0, 1.0]));
    assert!(chain([-1.0, -1.0, -1.0], [1.0; 3]));
    assert!(!chain([-1.0, -1.0, 1.0], [1.0; 3]));
    assert!(!chain([0.0, 1.0, 1.0], [1.0; 3]));
}

/// A system whose head culls front faces under a chain with an odd count of negative scales carries the hold; the same head under a plain chain does not.
#[test]
fn a_culled_head_under_a_mirroring_chain_is_held_for_its_face_order() {
    let shader = "Torappu/Particles/Additive";
    unpacker::export::shader_map::set_shader_culls(HashMap::from([(
        shader.to_string(),
        vec![(0.0, "_CullMode".to_string(), Some(0.0))],
    )]));
    let culled = |scale_x: f64| {
        let mut o = family();
        o.insert(
            60,
            (
                21,
                json!({ "m_Name": "m", "_shaderName": shader, "m_ShaderKeywords": "", "m_SavedProperties": { "m_Floats": { "_CullMode": 1.0 }, "m_Colors": {}, "m_TexEnvs": {} } }),
            ),
        );
        o.insert(
            61,
            (
                199,
                json!({ "m_GameObject": pptr(3), "m_Materials": [pptr(60)], "m_Enabled": true }),
            ),
        );
        o.get_mut(&13).unwrap().1["m_LocalScale"]["x"] = json!(scale_x);
        let c = collect(&o, &HashMap::new(), Options::default());
        let Some(p) = c.particles.iter().find(|p| p.json["name"] == "dot") else {
            panic!("dot is exported");
        };
        p.json.clone()
    };
    let plain = culled(1.0);
    assert_eq!(plain["cull"], json!(1), "{plain}");
    assert!(!needs_of(&plain).contains(&"cullMirror".to_string()));
    let mirrored = culled(-1.0);
    assert_eq!(mirrored["cull"], json!(1), "{mirrored}");
    assert!(needs_of(&mirrored).contains(&"cullMirror".to_string()));
}

/// A child whose own object waits under a delay activator is not counted on its parent particle's clock: the activator's wait is not that clock's.
#[test]
fn a_birth_child_under_a_delay_activator_is_held_for_its_count() {
    let mut o = family();
    o.insert(
        7,
        (114, json!({ "_delayTime": 0.5, "m_GameObject": pptr(3) })),
    );
    let c = collect(&o, &HashMap::new(), Options::default());
    let Some(p) = c.particles.iter().find(|p| p.json["name"] == "dot") else {
        panic!("dot is exported");
    };
    assert!(!counted(&p.json), "{}", p.json);
    assert!(needs_of(&p.json).contains(&"emitCount".to_string()));
    assert!(counted(&kid("dot", 30, &|_: &mut Value| {})));
}

/// The reader culls mesh heads face by face; a culled quad is held unless it is a Cull Back billboard that always faces the camera.
#[test]
fn a_culled_quad_is_held_unless_it_always_faces_the_camera() {
    let mut meta = json!({ "systems": [
        { "renderMode": "mesh", "cull": 1 },
        { "renderMode": "billboard", "cull": 1 },
        { "renderMode": "billboard", "cull": 2 },
        { "renderMode": "billboard", "cull": 2, "alignFrame": [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0] },
        { "renderMode": "billboard", "cull": 2, "cue": { "localQuad": true } },
        { "renderMode": "billboard", "cull": 2, "cue": { "localQuad": false }, "turn3D": false },
        { "renderMode": "stretch", "cull": 2 },
        { "renderMode": "billboard" },
    ] });
    settle_cull_faces(&mut meta);
    let held: Vec<bool> = meta["systems"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| needs_of(s).contains(&CULL_QUAD_NEED.to_string()))
        .collect();
    assert_eq!(held, [false, true, false, true, true, false, true, false]);
}

const ADVANCE: i64 = 1_369_540_917_083_035_942;

fn shared_scroll(extra: Value, renderers: &[i64]) -> UvScroll {
    let mut o = Objects::new();
    game_object(&mut o, 1, "AVG_scroll_01");
    transform(&mut o, 11, 1, 0, [1.0; 3]);
    game_object(&mut o, 2, "heiqiu");
    transform(&mut o, 12, 2, 11, [1.0; 3]);
    let mut b = json!({ "m_GameObject": pptr(2), "m_Enabled": 1, "m_Script": pptr(ADVANCE),
        "useSecondMap": 1, "secondMapName": "_DisturTex", "secondXSpeed": 0.0, "secondYSpeed": 1.0,
        "xspeed": 0.0, "yspeed": 0.0, "useSharedMaterial": 1, "extraMapSettings": [],
        "keepInitOffset": 1, "tweenRepeat": 1, "tweenAnmTime": 1.0 });
    for (k, v) in extra.as_object().unwrap() {
        b[k] = v.clone();
    }
    o.insert(60, (114, b));
    let material = json!({ "m_Name": "AVG_scroll_03", "m_SavedProperties": { "m_TexEnvs": { "_DisturTex": { "m_Texture": pptr(80) } } } });
    o.insert(70, (21, material.clone()));
    for (k, &go) in renderers.iter().enumerate() {
        o.insert(
            90 + k as i64,
            (
                199,
                json!({ "m_GameObject": pptr(go), "m_Materials": [pptr(70)] }),
            ),
        );
    }
    uv_scroll(&o, 2, Some(&material))
}

/// heiqiu's scroll on the scene's managed copy of its material is ported when the copy keeps its offset and one renderer draws the material.
#[test]
fn a_scroll_on_the_scenes_managed_copy_is_ported_when_it_keeps_its_offset_and_has_one_writer() {
    assert_eq!(
        shared_scroll(json!({}), &[2]),
        UvScroll::Port(
            json!({ "speed": [0.0, 1.0], "fract": true, "keep": true, "stopAfter": null, "shared": true })
        )
    );
    assert_eq!(
        shared_scroll(json!({ "keepInitOffset": 0 }), &[2]),
        UvScroll::Held
    );
    assert_eq!(shared_scroll(json!({}), &[2, 1]), UvScroll::Held);
    assert_eq!(shared_scroll(json!({}), &[]), UvScroll::Held);
    assert_eq!(
        shared_scroll(json!({ "useSharedMaterial": 0 }), &[2, 1]),
        UvScroll::Port(
            json!({ "speed": [0.0, 1.0], "fract": true, "keep": true, "stopAfter": null })
        )
    );
}

/// A link after an empty entry of the parent's list is held when its count reads a remainder, since which links keep theirs depends on whether the engine keeps the hole; a burst-only link after it is not.
#[test]
fn a_link_after_an_empty_entry_is_held_when_its_count_reads_a_remainder() {
    let holed = |rate: f64| {
        let mut o = family();
        o.get_mut(&20).unwrap().1["SubModule"]["subEmitters"]
            .as_array_mut()
            .unwrap()
            .insert(
                1,
                json!({ "emitter": pptr(0), "type": 0, "properties": 0, "emitProbability": 1.0 }),
            );
        o.get_mut(&40).unwrap().1["EmissionModule"]["rateOverTime"] = constant(rate);
        let c = collect(&o, &HashMap::new(), Options::default());
        let find = |name: &str| {
            c.particles
                .iter()
                .find(|p| p.json["name"] == name)
                .map(|p| p.json.clone())
                .unwrap()
        };
        (find("dot"), find("star"))
    };
    let (dot, star) = holed(5.0);
    assert!(counted(&dot), "{dot}");
    assert!(!counted(&star), "{star}");
    assert!(
        needs_of(&star).contains(&SUB_HOLE_NEED.to_string()),
        "{star}"
    );
    let (_, burst) = holed(0.0);
    assert!(counted(&burst), "{burst}");
    assert!(!needs_of(&burst).contains(&SUB_HOLE_NEED.to_string()));
}

/// A counted later link that emits over distance stays counted only under a kid law parent, whose words carry the particle's own-space speed.
#[test]
fn a_tallied_link_keeps_the_law_only_under_a_kid_law_parent() {
    let meta = |start: Option<f64>, rod: Option<Value>| {
        let mut parent = json!({ "name": "ctrl", "subLinks": [{ "childId": 7 }] });
        if let Some(s) = start {
            parent["depth"] = json!({ "law": { "wide": { "start": s } } });
        }
        let mut kid = json!({ "name": "fire", "subId": 7, "emitLaw": true, "subTally": [0.0, 0.02], "storyNeeds": [] });
        if let Some(r) = rod {
            kid["rateOverDistance"] = r;
        }
        let mut m = json!({ "systems": [parent, kid] });
        settle_kid_tally(&mut m);
        m["systems"][1].clone()
    };
    let rod = || Some(json!({ "mode": "const", "v": 0.02 }));
    let worded = meta(Some(0.0), rod());
    assert!(counted(&worded), "{worded}");
    let bare = meta(None, rod());
    assert!(!counted(&bare), "{bare}");
    assert_eq!(bare["storyNeeds"], json!(["emitCount"]));
    let unrated = meta(None, None);
    assert!(counted(&unrated), "{unrated}");
}
