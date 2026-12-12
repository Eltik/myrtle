use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    Options, collect, hold_stage_materials, main_st_gaps, material_gaps, stage_program, wrap_gaps,
};
use unpacker::export::particles::{
    ParticleData, head_tint, particle_tint, particle_tint_nonadditive, story_plain_program,
};

type Objects = HashMap<i64, (i32, Value)>;

const PLAIN: [&str; 4] = [
    "Torappu/Particles/Additive",
    "Torappu/Particles/AlphaBlend",
    "Torappu/Particles-L2D/Additive",
    "Torappu/Particles-L2D/AlphaBlend",
];
const ANCHOR: &str = "Torappu/Particles/Disturb/Disturb Anchor";
const ORIGIN: &str = "Torappu/Particles/Disturb/Disturb Origin";
const RAM: &str = "Torappu/Particles/Ram/Disturb(CustomData)";
const DISTURB: &str = "Torappu/Particles/Disturb/Disturb(CustomData)";
const COLOURS: [&str; 3] = ["_TintColor", "_MainColor", "_UVTween"];

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn rgba(c: [f64; 4]) -> Value {
    json!({ "r": c[0], "g": c[1], "b": c[2], "a": c[3] })
}

fn env(pid: i64, st: [f64; 4]) -> Value {
    json!({ "m_Texture": pptr(pid), "m_Scale": { "x": st[0], "y": st[1] }, "m_Offset": { "x": st[2], "y": st[3] } })
}

fn half_byte() -> f64 {
    f64::from(128.0_f32 / 255.0)
}

/// A material serializing every property `shader`'s program reads (colours 0.5, floats 0), its texture slots bound to 42 at identity tiling.
fn complete(shader: &str, keywords: &[&str]) -> Value {
    let p = stage_program(shader).expect("a ported program");
    let mut floats = serde_json::Map::new();
    let mut colours = serde_json::Map::new();
    for k in p.values {
        if COLOURS.contains(k) {
            colours.insert((*k).to_string(), rgba([0.5; 4]));
        } else {
            floats.insert((*k).to_string(), json!(0.0));
        }
    }
    let texs: serde_json::Map<String, Value> = p
        .textures
        .iter()
        .map(|k| ((*k).to_string(), env(42, [1.0, 1.0, 0.0, 0.0])))
        .collect();
    json!({ "m_Name": "m", "_shaderName": shader, "m_ValidKeywords": keywords, "m_SavedProperties": {
        "m_Floats": floats, "m_Colors": colours, "m_TexEnvs": texs, "m_Ints": {} } })
}

/// Root GO 1 holding GO 2 with a `ParticleSystem` (20) and a renderer (31) drawing `mode` with head material 30 (and trail material 32 with the trail module on), main texture 42.
fn effect(head: Value, trail: Option<Value>, mode: i64) -> Objects {
    let mut o = Objects::new();
    let tf = |go: i64, father: i64| {
        json!({ "m_GameObject": pptr(go), "m_Father": pptr(father),
            "m_LocalPosition": { "x": 0.0, "y": 0.0, "z": 0.0 },
            "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
            "m_LocalScale": { "x": 1.0, "y": 1.0, "z": 1.0 } })
    };
    o.insert(
        1,
        (1, json!({ "m_Name": "AVG_test_01", "m_IsActive": true })),
    );
    o.insert(11, (4, tf(1, 0)));
    o.insert(2, (1, json!({ "m_Name": "glow", "m_IsActive": true })));
    o.insert(12, (4, tf(2, 11)));
    let mut ps = json!({
        "m_GameObject": pptr(2), "lengthInSec": 1.0, "looping": true,
        "InitialModule": { "enabled": true, "maxNumParticles": 50,
            "startLifetime": { "minMaxState": 0, "scalar": 1.0 },
            "startSpeed": { "minMaxState": 0, "scalar": 1.0 },
            "startSize": { "minMaxState": 0, "scalar": 0.1 } },
        "EmissionModule": { "enabled": true, "rateOverTime": { "minMaxState": 0, "scalar": 10.0 }, "m_Bursts": [] },
    });
    let mut materials = vec![pptr(30)];
    if let Some(t) = trail {
        ps["TrailModule"] = json!({ "enabled": true, "mode": 0, "ratio": 1.0,
            "lifetime": { "minMaxState": 0, "scalar": 0.5 }, "minVertexDistance": 0.1, "dieWithParticles": true });
        materials.push(pptr(32));
        o.insert(32, (21, t));
    }
    o.insert(20, (198, ps));
    o.insert(42, (28, json!({ "m_Name": "main" })));
    o.insert(30, (21, head));
    o.insert(
        31,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Materials": materials, "m_Enabled": true, "m_RenderMode": mode }),
        ),
    );
    o
}

fn held(o: &Objects) -> Vec<ParticleData> {
    let mut c = collect(o, &HashMap::new(), Options::default()).particles;
    hold_stage_materials(o, &mut c);
    c
}

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

fn with_colour(mut m: Value, k: &str, c: Value) -> Value {
    m["m_SavedProperties"]["m_Colors"][k] = c;
    m
}

/// The plain program draws `(v T + v T) tex` with the material's own `T`: a story head carries `2 T` whenever any channel differs from 0.5 at all (128/255 included), and nothing at exactly 0.5.
#[test]
fn a_story_plain_head_carries_its_doubled_tint_unless_every_channel_is_exactly_half() {
    let h = half_byte();
    let a = f64::from(0.503_f32);
    for shader in PLAIN {
        for (t, want) in [
            ([h; 4], json!(vec![h * 2.0; 4])),
            ([0.5, 0.5, 0.5, h], json!([1.0, 1.0, 1.0, h * 2.0])),
            ([0.5, 0.5, 0.5, a], json!([1.0, 1.0, 1.0, a * 2.0])),
            ([0.6, 0.5, 0.25, 0.4], json!([1.2, 1.0, 0.5, 0.8])),
            (
                [0.203_125, 0.203_125, 0.257_812_5, 0.5],
                json!([0.406_25, 0.406_25, 0.515_625, 1.0]),
            ),
            ([0.5; 4], Value::Null),
        ] {
            let o = effect(
                with_colour(complete(shader, &[]), "_TintColor", rgba(t)),
                None,
                0,
            );
            let c = held(&o);
            assert_eq!(c[0].json["tint"], want, "{shader} {t:?}");
            assert!(
                needs(&c[0].json).iter().all(|n| n != "materialValue"),
                "{shader} {t:?}"
            );
        }
    }
}

/// The operator export keeps its 1.5/255 neutral band: a material within it gets no tint on either blend family.
#[test]
fn an_operator_material_within_the_neutral_tolerance_still_gets_no_tint() {
    let h = half_byte();
    let mat = |shader: &str, t: [f64; 4]| with_colour(complete(shader, &[]), "_TintColor", rgba(t));
    assert_eq!(
        particle_tint(&mat("Torappu/Particles/Additive", [h; 4])),
        None
    );
    assert_eq!(
        particle_tint_nonadditive(&mat("Torappu/Particles/AlphaBlend", [0.5, 0.5, 0.5, h])),
        None
    );
    assert_eq!(
        particle_tint(&mat("Torappu/Particles/Additive", [0.6, 0.5, 0.5, 0.5])),
        Some([1.2, 1.0, 1.0, 1.0])
    );
    for (t, operator, story) in [
        ([h; 4], None, Some([h * 2.0; 4])),
        ([0.5; 4], None, None),
        (
            [0.203_125, 0.203_125, 0.257_812_5, 0.5],
            Some([0.406_25, 0.406_25, 0.515_625, 1.0]),
            Some([0.406_25, 0.406_25, 0.515_625, 1.0]),
        ),
    ] {
        let o = effect(mat("Torappu/Particles/Additive", t), None, 0);
        let renderer = &o[&31].1;
        let resolved = particle_tint(&o[&30].1);
        assert_eq!(
            head_tint(&o, Some(renderer), resolved, false),
            operator,
            "{t:?}"
        );
        assert_eq!(
            head_tint(&o, Some(renderer), resolved, true),
            story,
            "{t:?}"
        );
    }
}

/// Only `Additive` and `AlphaBlend` of the two particle namespaces are the plain program; any other name, a nested one included, is not.
#[test]
fn only_additive_and_alphablend_of_both_namespaces_are_the_plain_program() {
    for s in PLAIN {
        assert!(story_plain_program(s), "{s}");
    }
    for s in [
        "Torappu/Particles/Multiply",
        "Torappu/Particles/AlphaBlend (ZWrite)",
        "Torappu/Particles/Bloom/Additive",
        "Torappu/UI/AlphaBlend",
        "Particles/Additive",
    ] {
        assert!(!story_plain_program(s), "{s}");
    }
}

/// A property the program reads that the reader could not read as a number (null for a float that is not finite, or its string) or that the material leaves out is held; an unread property is not.
#[test]
fn a_read_property_that_is_unreadable_or_absent_holds_the_head_and_an_unread_one_does_not() {
    for shader in [PLAIN[0], PLAIN[1], ANCHOR, ORIGIN, RAM, DISTURB] {
        assert!(
            material_gaps(&complete(shader, &[]), false).is_empty(),
            "{shader}"
        );
    }
    let unread = with_colour(
        complete(PLAIN[0], &[]),
        "_CameraFadeParams",
        json!({ "r": 1.0, "g": null, "b": 0.0, "a": 0.0 }),
    );
    assert!(material_gaps(&unread, false).is_empty());
    for (shader, part, k, bad) in [
        (
            PLAIN[0],
            "m_Colors",
            "_TintColor",
            json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": null }),
        ),
        (
            PLAIN[1],
            "m_Colors",
            "_TintColor",
            json!({ "r": "nan", "g": 0.5, "b": 0.5, "a": 0.5 }),
        ),
        (PLAIN[0], "m_Floats", "_MainTexChannel", json!("inf")),
        (
            ANCHOR,
            "m_Colors",
            "_MainColor",
            json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": null }),
        ),
        (ANCHOR, "m_Floats", "_MainColorACtrl", Value::Null),
        (ORIGIN, "m_Floats", "_IntensityV", json!("-inf")),
        (RAM, "m_Floats", "_Opacity", Value::Null),
        (DISTURB, "m_Floats", "_DisturbVSpeed", json!("nan")),
    ] {
        let mut m = complete(shader, &[]);
        m["m_SavedProperties"][part][k] = bad;
        assert_eq!(
            material_gaps(&m, false),
            vec!["materialValue"],
            "{shader} {k}"
        );
        assert_eq!(
            material_gaps(&m, true),
            vec!["trailMaterialValue"],
            "{shader} {k}"
        );
        let mut gone = complete(shader, &[]);
        if let Some(o) = gone["m_SavedProperties"][part].as_object_mut() {
            o.remove(k);
        }
        assert_eq!(
            material_gaps(&gone, false),
            vec!["materialValue"],
            "{shader} {k} absent"
        );
    }
    let mut tiled = complete(RAM, &[]);
    tiled["m_SavedProperties"]["m_TexEnvs"]["_DisturbTex"]["m_Offset"]["y"] = Value::Null;
    assert_eq!(material_gaps(&tiled, false), vec!["materialValue"]);
    let mut unbound = complete(RAM, &[]);
    if let Some(o) = unbound["m_SavedProperties"]["m_TexEnvs"].as_object_mut() {
        o.remove("_RamTex");
    }
    assert!(material_gaps(&unbound, false).is_empty());
}

/// The Disturb Anchor colour the reader turned into null is held, not drawn as the 0.5 the colour read would default to.
#[test]
fn an_anchor_whose_main_colour_alpha_the_reader_could_not_read_is_held() {
    let mut m = complete(ANCHOR, &[]);
    m["m_SavedProperties"]["m_Colors"]["_MainColor"] =
        json!({ "r": 1.0, "g": 0.5, "b": 0.25, "a": null });
    m["m_SavedProperties"]["m_Floats"]["_IntensityU"] = json!(0.1);
    m["m_SavedProperties"]["m_Floats"]["_MainColorACtrl"] = json!(1.0);
    let c = held(&effect(m.clone(), None, 0));
    assert!(c[0].ram.is_some());
    assert!(needs(&c[0].json).contains(&"materialValue".to_string()));
    m["m_SavedProperties"]["m_Colors"]["_MainColor"]["a"] = json!(0.5);
    let c = held(&effect(m, None, 0));
    assert!(!needs(&c[0].json).contains(&"materialValue".to_string()));
}

/// A head or trail is held for a keyword outside its program's ported variants: none on the plain, dissolve and Origin programs, the custom stream on the three CustomData programs, the weight map on Anchor.
#[test]
fn a_keyword_outside_the_ported_variants_holds_the_head_or_trail() {
    for (shader, kw, ok) in [
        (PLAIN[1], "_HGEXTERNAL_ON", false),
        (PLAIN[0], "_HGCUSTOMVERTEXSTREAM_ON", false),
        (RAM, "_HGCUSTOMVERTEXSTREAM_ON", true),
        (DISTURB, "_HGCUSTOMVERTEXSTREAM_ON", true),
        (
            "Torappu/Particles/Dissolve/Dissolve(CustomData)",
            "_HGCUSTOMVERTEXSTREAM_ON",
            true,
        ),
        (ANCHOR, "_WEIGHT_ON", true),
        (ORIGIN, "_WEIGHT_ON", false),
        (RAM, "_WEIGHT_ON", false),
        (
            "Torappu/Particles/Dissolve/Dissolve Add",
            "_HGCUSTOMVERTEXSTREAM_ON",
            false,
        ),
    ] {
        let m = complete(shader, &[kw]);
        let want: Vec<&str> = if ok { vec![] } else { vec!["materialVariant"] };
        assert_eq!(material_gaps(&m, false), want, "{shader} {kw}");
        let want: Vec<&str> = if ok { vec![] } else { vec!["trailVariant"] };
        assert_eq!(material_gaps(&m, true), want, "{shader} {kw}");
    }
    let mut old = complete(PLAIN[0], &[]);
    if let Some(o) = old.as_object_mut() {
        o.remove("m_ValidKeywords");
        o.insert("m_ShaderKeywords".to_string(), json!("SOFTPARTICLES_ON"));
    }
    assert_eq!(material_gaps(&old, false), vec!["materialVariant"]);
}

/// A program the runtime does not port is held by name on a head and on a trail; a `GrabPass` keeps its own hold.
#[test]
fn a_program_the_runtime_does_not_port_holds_the_head_or_trail_by_name() {
    for shader in [
        "Torappu/Particles/Multiply",
        "Torappu/Particles/AlphaBlend (ZWrite)",
        "Torappu/Particles/Bloom/Additive",
        "Torappu/Particles-L2D/Dissolve/Dissolve Add UVTween",
        "Torappu/Particles-L2D/Disturb/Disturb Anchor (Add)",
        "Torappu/UI/AlphaBlend",
        "",
    ] {
        let m = json!({ "_shaderName": shader, "m_SavedProperties": {} });
        assert_eq!(material_gaps(&m, false), vec!["headProgram"], "{shader}");
        assert_eq!(material_gaps(&m, true), vec!["trailProgram"], "{shader}");
    }
    let grab = json!({ "_shaderName": "Torappu/Particles/Disturb/Disturb GrabPass", "m_SavedProperties": {} });
    assert!(material_gaps(&grab, false).is_empty());
}

/// The programs and keyword sets of the story export's stage materials are the ported ones.
#[test]
fn every_program_on_the_story_export_is_ported_with_the_keywords_its_materials_carry() {
    let programs: [(&str, &[&str]); 18] = [
        (PLAIN[0], &[]),
        (PLAIN[1], &[]),
        (PLAIN[2], &[]),
        (PLAIN[3], &[]),
        (RAM, &["_HGCUSTOMVERTEXSTREAM_ON"]),
        (DISTURB, &["_HGCUSTOMVERTEXSTREAM_ON"]),
        ("Torappu/Particles-L2D/Disturb/Disturb(CustomData)", &[]),
        (
            "Torappu/Particles/Dissolve/Dissolve(CustomData)",
            &["_HGCUSTOMVERTEXSTREAM_ON"],
        ),
        (ORIGIN, &[]),
        (ANCHOR, &["_WEIGHT_ON"]),
        ("Torappu/Particles/Dissolve/Dissolve AB UVTween", &[]),
        ("Torappu/Particles/Dissolve/Dissolve Add UVTween", &[]),
        ("Torappu/Particles/Dissolve/Dissolve AB", &[]),
        ("Torappu/Particles/Dissolve/Dissolve Add", &[]),
        (
            "Torappu/Particles/Dissolve/Dissolve AB (VertexColor Major)",
            &[],
        ),
        (
            "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
            &[],
        ),
        (
            "Torappu/Particles-L2D/Dissolve/Dissolve AB (VertexColor Major)",
            &[],
        ),
        ("Torappu/Particles/Dissolve/Dissolve Add Double", &[]),
    ];
    for (shader, kw) in programs {
        assert!(
            material_gaps(&complete(shader, kw), false).is_empty(),
            "{shader}"
        );
    }
    let l2d = stage_program("Torappu/Particles-L2D/Disturb/Disturb(CustomData)").expect("ported");
    let plain = stage_program(DISTURB).expect("ported");
    assert!(l2d.values.contains(&"_DisturbScale"));
    assert!(!plain.values.contains(&"_DisturbScale"));
}

/// The texel channel selector is the whole texel at 0 only; a head selecting one channel is held.
#[test]
fn a_head_selecting_one_texel_channel_is_held() {
    for (shader, k) in [
        (PLAIN[0], "_MainTexChannel"),
        (RAM, "_DisturbTexChannel"),
        (RAM, "_RamTexChannel"),
        (DISTURB, "_DissolvTexChannel"),
    ] {
        let mut m = complete(shader, &[]);
        m["m_SavedProperties"]["m_Floats"][k] = json!(1.0);
        assert_eq!(material_gaps(&m, false), vec!["texChannel"], "{shader} {k}");
        assert!(material_gaps(&m, true).is_empty(), "{shader} {k}");
    }
}

/// The export merges a bound `_AlphaTex` into the main texture; no ported program reads one, so a head or trail binding one is held.
#[test]
fn a_bound_alpha_texture_holds_the_head_or_trail() {
    let mut m = complete(PLAIN[1], &[]);
    m["m_SavedProperties"]["m_TexEnvs"]["_AlphaTex"] = env(43, [1.0, 1.0, 0.0, 0.0]);
    assert_eq!(material_gaps(&m, false), vec!["alphaTex"]);
    assert_eq!(material_gaps(&m, true), vec!["trailAlphaTex"]);
    m["m_SavedProperties"]["m_TexEnvs"]["_AlphaTex"] = env(0, [1.0, 1.0, 0.0, 0.0]);
    assert!(material_gaps(&m, false).is_empty());
}

/// A head's `_MainTex` tiling: a mesh or vertex-dissolve head takes it exactly; a billboard is held unless the part lies inside the texture and is not within the cut's 1e-4 of the whole; a stretched head is held unless both axes are whole periods.
#[test]
fn a_main_tex_tiling_is_taken_exactly_or_held_by_its_route() {
    let o = Objects::from([(42, (28, json!({ "m_Name": "main" })))]);
    let mat = |st: [f64; 4]| {
        let mut m = complete(PLAIN[0], &[]);
        m["m_SavedProperties"]["m_TexEnvs"]["_MainTex"] = env(42, st);
        m
    };
    let sub = [1.0, 1.0, 0.0, 5e-5];
    let single = |v: f64| f64::from(v as f32);
    let near_inside = [single(0.99995), 1.0, 0.0, 0.0];
    let next_one = f64::from(f32::from_bits(1.0_f32.to_bits() + 1));
    for mode in ["billboard", "stretch"] {
        for st in [
            [1.0, 0.5, 0.0, 0.5],
            [1.0, 0.5, 0.0, 0.25],
            [single(0.5), single(0.33), 0.5, 0.0],
            [0.5, 1.0, single(0.2), 0.0],
            [0.5, 1.0, 0.5, 0.0],
            [1.0, 1.0, 0.0, single(-0.01)],
            [-1.0, 1.0, 0.0, 0.0],
            [-1.0, -1.0, 0.0, 0.0],
            [1.0, 1.0, 0.0, 1.5],
            [1.0, 1.0, 0.0, single(5e-5)],
            near_inside,
            [next_one, 1.0, 0.0, 0.0],
        ] {
            let mut sys = json!({ "renderMode": mode });
            assert_eq!(
                main_st_gaps(&o, &mut sys, &mat(st), false),
                Some("exactST"),
                "{mode} {st:?}"
            );
            assert_eq!(
                (&sys["mainST"], &sys["exactST"]),
                (&json!(st), &json!(true)),
                "{mode} {st:?}"
            );
            let mut ram = json!({ "renderMode": mode });
            assert_eq!(main_st_gaps(&o, &mut ram, &mat(st), true), None);
            assert!(ram["mainST"].is_null() && ram["exactST"].is_null());
            for (patch, gap) in [
                (json!({ "flip": [0.5, 0.0] }), "UV flip"),
                (json!({ "trail": { "mode": "perParticle" } }), "trail"),
            ] {
                let mut sys = json!({ "renderMode": mode });
                for (k, v) in patch.as_object().unwrap() {
                    sys[k] = v.clone();
                }
                let hold = if mode == "stretch" {
                    "stretchCut"
                } else {
                    "mainSTCrop"
                };
                assert_eq!(
                    main_st_gaps(&o, &mut sys, &mat(st), false),
                    Some(hold),
                    "{gap} {mode} {st:?}"
                );
                assert!(sys["exactST"].is_null(), "{gap} {mode} {st:?}");
            }
        }
        for st in [
            [1.0, 1.0, 0.0, 0.0],
            [1.0, 1.0, -0.0, 0.0],
            [1.0, 1.0, 0.0, 1e-50],
        ] {
            let mut sys = json!({ "renderMode": mode });
            assert_eq!(main_st_gaps(&o, &mut sys, &mat(st), false), None);
            assert!(sys["mainST"].is_null() && sys["exactST"].is_null());
        }
    }
    let mut sheeted = json!({ "renderMode": "billboard", "sheet": { "tilesX": 2, "tilesY": 2 } });
    assert_eq!(
        main_st_gaps(&o, &mut sheeted, &mat([0.5, 0.5, 0.0, 0.0]), false),
        Some("exactST")
    );
    assert_eq!(sheeted["mainST"], json!([0.5, 0.5, 0.0, 0.0]));
    for st in [sub, [1.0, 1.0, 0.0, 1.5], [-1.0, 1.0, 0.0, 0.0]] {
        let mut sys = json!({ "renderMode": "mesh" });
        assert_eq!(main_st_gaps(&o, &mut sys, &mat(st), false), None);
        assert_eq!(sys["mainST"], json!(st));
        let mut sys =
            json!({ "renderMode": "billboard", "vertexDissolve": { "st": [1.0, 1.0, 0.0, 0.0] } });
        assert_eq!(main_st_gaps(&o, &mut sys, &mat(st), false), None);
        assert_eq!(sys["mainST"], json!(st));
    }
}

#[test]
fn the_stage_hold_holds_a_plain_head_whose_custom_streams_move_the_uv_out_of_the_first_texcoord() {
    for (streams, held_streams) in [
        (None, false),
        (Some(json!([0, 1, 3, 4, 34, 38])), false),
        (Some(json!([0, 3, 10, 4])), true),
    ] {
        let mut o = effect(complete(PLAIN[0], &[]), None, 0);
        if let Some(list) = streams {
            let r = &mut o.get_mut(&31).unwrap().1;
            r["m_UseCustomVertexStreams"] = json!(true);
            r["m_VertexStreams"] = list;
        }
        let n = needs(&held(&o)[0].json);
        assert_eq!(
            n.contains(&"plainStreams".to_string()),
            held_streams,
            "{n:?}"
        );
    }
}

/// Through the stage hold: a stretched head with a part of its texture, and a mirrored billboard, take their corner texcoords; the unread second material of a head without a trail is not read.
#[test]
fn the_stage_hold_reads_the_head_tiling_and_the_trail_material() {
    let mut m = complete(PLAIN[0], &[]);
    m["m_SavedProperties"]["m_TexEnvs"]["_MainTex"] = env(42, [1.0, 0.5, 0.0, 0.5]);
    let c = held(&effect(m.clone(), None, 1));
    let n = needs(&c[0].json);
    assert!(n.contains(&"exactST".to_string()) && !n.contains(&"stretchCut".to_string()));
    assert_eq!(c[0].json["mainST"], json!([1.0, 0.5, 0.0, 0.5]));
    m["m_SavedProperties"]["m_TexEnvs"]["_MainTex"] = env(42, [-1.0, 1.0, 0.0, 0.0]);
    let c = held(&effect(m, None, 0));
    let n = needs(&c[0].json);
    assert!(n.contains(&"exactST".to_string()) && !n.contains(&"mainSTCrop".to_string()));
    let mut t = complete(PLAIN[1], &["_HGEXTERNAL_ON"]);
    t["m_SavedProperties"]["m_Colors"]["_TintColor"] =
        json!({ "r": null, "g": 0.5, "b": 0.5, "a": 0.5 });
    let c = held(&effect(complete(PLAIN[0], &[]), Some(t), 0));
    let n = needs(&c[0].json);
    assert!(n.contains(&"trailVariant".to_string()), "{n:?}");
    assert!(n.contains(&"trailMaterialValue".to_string()), "{n:?}");
    assert!(!n.contains(&"materialValue".to_string()), "{n:?}");
}

/// The `Particles/` Disturb(CustomData) program adds the weighted disturb to the main lookup unscaled: a story head draws influence 1 whatever `_DisturbScale` the material keeps.
#[test]
fn the_particles_disturb_customdata_program_reads_no_disturb_scale() {
    let mut m = complete(DISTURB, &[]);
    m["m_SavedProperties"]["m_Floats"]["_DisturbScale"] = json!(0.5);
    let c = held(&effect(m, None, 0));
    let ram = c[0].ram.as_ref().expect("ram block");
    assert_eq!(ram.json["disturbInfluenceMainUV"], json!(1.0));
}

/// A plain head or trail texture whose two axes wrap differently is held: the one wrap the reader gives a texture cannot be both.
#[test]
fn a_plain_head_or_trail_texture_wrapped_differently_on_its_two_axes_is_held() {
    let sampler = json!([[1, 0, 1, 1], [1, 0, 0, 1], [1, 1, 0, 1]]);
    for (s, want) in [
        (
            json!({ "renderMode": "billboard", "tex": 0 }),
            vec!["wrapAxes"],
        ),
        (json!({ "renderMode": "billboard", "tex": 1 }), vec![]),
        (json!({ "renderMode": "none", "tex": 0 }), vec![]),
        (
            json!({ "renderMode": "none", "tex": 1, "trail": { "tex": 2 } }),
            vec!["wrapAxes"],
        ),
        (
            json!({ "renderMode": "none", "trail": { "tex": 1 } }),
            vec![],
        ),
        (
            json!({ "renderMode": "billboard", "tex": 1, "ram": { "mainTex": 0 } }),
            vec!["wrapV"],
        ),
    ] {
        assert_eq!(wrap_gaps(&s, &sampler), want, "{s}");
    }
}
