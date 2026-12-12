use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{Options, collect, dissolve_inputs_held};
use unpacker::export::particles::{
    head_streams_off, ram_family, single_dissolve_program, vertex_alpha_dissolve_program,
};

type Objects = HashMap<i64, (i32, Value)>;

const SINGLE: [&str; 4] = [
    "Torappu/Particles/Dissolve/Dissolve AB",
    "Torappu/Particles/Dissolve/Dissolve Add",
    "Torappu/Particles-L2D/Dissolve/Dissolve AB",
    "Torappu/Particles-L2D/Dissolve/Dissolve Add",
];
const VERTEX_AB: [&str; 2] = [
    "Torappu/Particles/Dissolve/Dissolve AB (VertexColor Major)",
    "Torappu/Particles-L2D/Dissolve/Dissolve AB (VertexColor Major)",
];

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn env(pid: Value, st: [f64; 4]) -> Value {
    json!({ "m_Texture": pid, "m_Scale": { "x": st[0], "y": st[1] }, "m_Offset": { "x": st[2], "y": st[3] } })
}

fn rgba(c: [f64; 4]) -> Value {
    json!({ "r": c[0], "g": c[1], "b": c[2], "a": c[3] })
}

/// Root GO 1 holding GO 2 with a `ParticleSystem` (20), a renderer (31) on material 30, a main texture (42) and a dissolve texture (40).
fn effect(shader: &str) -> Objects {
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
    o.insert(2, (1, json!({ "m_Name": "noise", "m_IsActive": true })));
    o.insert(12, (4, tf(2, 11)));
    o.insert(
        20,
        (
            198,
            json!({
                "m_GameObject": pptr(2), "lengthInSec": 1.0, "looping": true,
                "InitialModule": { "enabled": true, "maxNumParticles": 50,
                    "startLifetime": { "minMaxState": 0, "scalar": 1.0 },
                    "startSpeed": { "minMaxState": 0, "scalar": 1.0 },
                    "startSize": { "minMaxState": 0, "scalar": 0.1 } },
                "EmissionModule": { "enabled": true, "rateOverTime": { "minMaxState": 0, "scalar": 10.0 }, "m_Bursts": [] },
            }),
        ),
    );
    o.insert(40, (28, json!({ "m_Name": "mask" })));
    o.insert(42, (28, json!({ "m_Name": "main" })));
    o.insert(
        30,
        (
            21,
            json!({ "m_Name": "m", "_shaderName": shader, "m_ShaderKeywords": "", "m_SavedProperties": {
                "m_Floats": { "_Amount": 0.577, "_BorderWidth": 0.333 },
                "m_Colors": { "_TintColor": rgba([1.0, 0.5, 0.25, 0.8]) },
                "m_TexEnvs": { "_MainTex": env(pptr(42), [1.0, 1.0, 0.0, 0.0]), "_DissolveTex": env(pptr(40), [2.0, 1.0, 0.5, 0.0]) },
            } }),
        ),
    );
    o.insert(
        31,
        (
            199,
            json!({ "m_GameObject": pptr(2), "m_Materials": [pptr(30)], "m_Enabled": true, "m_UseCustomVertexStreams": true, "m_VertexStreams": [0, 1, 3, 4, 34, 38] }),
        ),
    );
    o
}

fn saved(o: &mut Objects) -> &mut Value {
    &mut o.get_mut(&30).unwrap().1["m_SavedProperties"]
}

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

fn constant(v: f64) -> Value {
    json!({ "minMaxState": 0, "scalar": v, "minScalar": 0.0 })
}

fn round_even(x: f64) -> f64 {
    let f = x.floor();
    let d = x - f;
    let up = d > 0.5 || (d == 0.5 && f.rem_euclid(2.0) != 0.0);
    if up { f + 1.0 } else { f }
}

#[test]
fn only_the_two_single_map_dissolve_spellings_of_both_namespaces_are_the_single_program() {
    for s in SINGLE {
        assert!(single_dissolve_program(s), "{s}");
        assert!(!vertex_alpha_dissolve_program(s), "{s}");
    }
    for s in [
        "Torappu/Particles/Bloom/Dissolve/Dissolve Add",
        "Torappu/Particles/Bloom/Dissolve/Dissolve AlphaBlend",
        "Torappu/Particles/Dissolve/Dissolve AB UVTween",
        "Torappu/Particles/Dissolve/Dissolve Add Double",
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
        "Torappu/UI/Dissolve_Add",
        "Dissolve/Dissolve AB",
    ] {
        assert!(!single_dissolve_program(s), "{s}");
    }
    for s in VERTEX_AB.into_iter().chain([
        "Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)",
        "Torappu/Particles-L2D/Dissolve/Dissolve Add (VertexColor Major)",
    ]) {
        assert!(vertex_alpha_dissolve_program(s), "{s}");
    }
}

/// `2 vertex _TintColor tex` with the `_Amount` mask is the Ram port's `dissolve` block with `_TintColor` for its colour; the program reads no opacity, scroll, disturb, ramp, weight, second map or custom stream, so the block carries none of the material's leftovers.
#[test]
fn a_single_map_dissolve_story_head_takes_the_ram_port_with_its_tint_amount_and_mask_only() {
    for shader in SINGLE {
        let mut o = effect(shader);
        for (pid, slot) in [
            (43, "_DisturbTex"),
            (44, "_RamTex"),
            (45, "_WeightTex"),
            (46, "_DissolveTex_01"),
        ] {
            o.insert(pid, (28, json!({ "m_Name": slot })));
            saved(&mut o)["m_TexEnvs"][slot] = env(pptr(pid), [1.0, 1.0, 0.0, 0.0]);
        }
        let floats = &mut saved(&mut o)["m_Floats"];
        for (k, v) in [
            ("_Opacity", 0.4),
            ("_IntensityU", 0.3),
            ("_IntensityV", 0.2),
            ("_MainUSpeed", 0.2),
            ("_DissolveVSpeed", 0.1),
            ("_DisturbUSpeed", 0.5),
            ("_Amount_01", 0.4),
        ] {
            floats[k] = json!(v);
        }
        o.get_mut(&20).unwrap().1["CustomDataModule"] = json!({
            "enabled": true, "mode0": 1, "vectorComponentCount0": 4, "mode1": 1, "vectorComponentCount1": 4,
            "vector0_0": constant(0.25), "vector0_1": constant(0.1), "vector0_2": constant(0.0), "vector0_3": constant(0.0),
            "vector1_0": constant(-0.5), "vector1_1": constant(0.0), "vector1_2": constant(0.0), "vector1_3": constant(0.0),
        });
        let c = collect(&o, &HashMap::new(), Options::default());
        let p = &c.particles[0];
        let ram = p.ram.as_ref().expect("ram block");
        assert_eq!(ram.json["kind"], "dissolve", "{shader}");
        assert_eq!(ram.json["mainColor"], json!([1.0, 0.5, 0.25, 0.8]));
        assert_eq!(ram.json["amount"], json!(0.577));
        assert_eq!(ram.json["borderWidth"], json!(0.333));
        assert_eq!(ram.json["dissolveST"], json!([2.0, 1.0, 0.5, 0.0]));
        assert_eq!(ram.json["opacity"], json!(1.0));
        assert_eq!(
            (
                ram.json["intensityU"].clone(),
                ram.json["intensityV"].clone()
            ),
            (json!(0.0), json!(0.0))
        );
        for k in ["mainSpeed", "dissolveSpeed", "disturbSpeed"] {
            assert_eq!(ram.json[k], json!([0.0, 0.0]), "{shader} {k}");
        }
        assert_eq!(ram.json["uvRot"], json!([0.0, 0.0, 0.0, 0.0]));
        let slots: Vec<(&str, Option<i64>)> = ram
            .texs
            .iter()
            .filter(|t| t.1.is_some())
            .map(|t| (t.0, t.1))
            .collect();
        assert_eq!(
            slots,
            vec![("mainTex", Some(42)), ("dissolveTex", Some(40))],
            "{shader}"
        );
        assert!(p.json["tint"].is_null());
        for k in ["customData", "ramDissolveCurve", "ramMainUVCurve"] {
            assert!(p.json.get(k).is_none(), "{shader} {k}");
        }
        assert!(!needs(&p.json).contains(&"dissolveInputs".to_string()));
        assert!(head_streams_off(&o, o.get(&31).map(|r| &r.1)));
    }
}

/// The program's mask is `clamp((bw (1 - roundEven(_Amount + 0.5)) + d - _Amount) / bw)`: identically 1 at `_Amount` 0, `clamp((d - _Amount) / bw)` above it; the block carries the amount unrounded and the story port evaluates the same step.
#[test]
fn amount_zero_and_just_above_zero_both_take_the_port_with_the_amount_carried_exactly() {
    for amount in [0.0, 1e-6, 0.0014, 0.5, 1.0] {
        let mut o = effect(SINGLE[0]);
        saved(&mut o)["m_Floats"]["_Amount"] = json!(amount);
        let c = collect(&o, &HashMap::new(), Options::default());
        let ram = c.particles[0].ram.as_ref().expect("ram block");
        assert_eq!(ram.json["amount"], json!(amount));
        let bw = ram.json["borderWidth"].as_f64().unwrap();
        let t = ram.json["amount"].as_f64().unwrap();
        for d in [0.0, amount, 0.25, 0.577, 1.0] {
            let game =
                ((bw * (1.0 - round_even(amount + 0.5)) + (d - amount)) / bw).clamp(0.0, 1.0);
            let port = ((bw.max(1e-4) * (1.0 - round_even(t + 0.5)) + (d - t)) / bw.max(1e-4))
                .clamp(0.0, 1.0);
            assert_eq!(game.to_bits(), port.to_bits(), "amount {amount} d {d}");
            if amount.to_bits() == 0 {
                assert_eq!(port.to_bits(), 1.0_f64.to_bits());
            }
        }
    }
}

/// Exact or not drawn: without a resolved `_DissolveTex`, an authored `_Amount`, `_BorderWidth` or `_TintColor`, or with a border under the port's floor, no Ram block is made and the drawn head is held by name.
#[test]
fn a_single_map_dissolve_head_missing_an_input_is_held_by_name() {
    let drop = |o: &mut Objects, group: &str, key: &str| {
        saved(o)[group].as_object_mut().unwrap().remove(key);
    };
    let unresolved = env(
        json!({ "m_FileID": 3, "m_PathID": 41 }),
        [1.0, 1.0, 0.0, 0.0],
    );
    for (name, drawn) in [
        ("complete", true),
        ("border at the f32 floor", true),
        ("no dissolve slot", false),
        ("unresolved dissolve map", false),
        ("no amount", false),
        ("no border", false),
        ("border under the floor", false),
        ("no tint", false),
    ] {
        let mut o = effect(SINGLE[1]);
        match name {
            "border at the f32 floor" => {
                saved(&mut o)["m_Floats"]["_BorderWidth"] = json!(f64::from(1e-4_f32))
            }
            "no dissolve slot" => drop(&mut o, "m_TexEnvs", "_DissolveTex"),
            "unresolved dissolve map" => {
                saved(&mut o)["m_TexEnvs"]["_DissolveTex"] = unresolved.clone()
            }
            "no amount" => drop(&mut o, "m_Floats", "_Amount"),
            "no border" => drop(&mut o, "m_Floats", "_BorderWidth"),
            "border under the floor" => saved(&mut o)["m_Floats"]["_BorderWidth"] = json!(5e-5),
            "no tint" => drop(&mut o, "m_Colors", "_TintColor"),
            _ => {}
        }
        let c = collect(&o, &HashMap::new(), Options::default());
        let p = &c.particles[0];
        assert_eq!(p.ram.is_some(), drawn, "{name}");
        assert_eq!(
            needs(&p.json).contains(&"dissolveInputs".to_string()),
            !drawn,
            "{name}"
        );
        let mat = &o[&30].1;
        assert_eq!(ram_family(&o, mat, SINGLE[1], true), drawn, "{name}");
    }
    let mut o = effect(SINGLE[1]);
    saved(&mut o)["m_Floats"]["_BorderWidth"] = json!(0.0);
    o.get_mut(&31).unwrap().1["m_RenderMode"] = json!(5);
    let c = collect(&o, &HashMap::new(), Options::default());
    assert!(
        !needs(&c.particles[0].json).contains(&"dissolveInputs".to_string()),
        "a head that draws nothing"
    );
}

/// A mesh head whose renderer sends a second UV set feeds it to the port's custom lanes, which this program never reads.
#[test]
fn a_ported_single_map_mesh_fed_a_second_uv_set_is_held() {
    let o = effect(SINGLE[0]);
    let r = &o[&31].1;
    let mesh = |uv2: Value| json!({ "renderMode": "mesh", "mesh": { "uv2At": uv2 } });
    assert!(dissolve_inputs_held(&o, r, &mesh(json!(2)), true));
    assert!(!dissolve_inputs_held(&o, r, &mesh(Value::Null), true));
    assert!(dissolve_inputs_held(&o, r, &mesh(Value::Null), false));
    assert!(!dissolve_inputs_held(
        &o,
        r,
        &json!({ "renderMode": "none" }),
        false
    ));
    let plain = effect("Torappu/Particles/Additive");
    assert!(!dissolve_inputs_held(
        &plain,
        &plain[&31].1,
        &mesh(json!(2)),
        false
    ));
}

/// The operator export keeps its own rule for these programs: only a live two-map residue admits them.
#[test]
fn outside_the_story_the_single_map_program_keeps_the_two_map_rule() {
    let mut o = effect(SINGLE[0]);
    assert!(!ram_family(&o, &o[&30].1, SINGLE[0], false));
    assert!(ram_family(&o, &o[&30].1, SINGLE[0], true));
    o.insert(46, (28, json!({ "m_Name": "residue" })));
    saved(&mut o)["m_TexEnvs"]["_DissolveTex_01"] = env(pptr(46), [1.0, 1.0, 0.0, 0.0]);
    saved(&mut o)["m_Floats"]["_Amount_01"] = json!(0.4);
    saved(&mut o)["m_Floats"]["_BorderWidth"] = json!(0.0);
    assert!(ram_family(&o, &o[&30].1, SINGLE[0], false));
    assert!(!ram_family(&o, &o[&30].1, SINGLE[0], true));
}

/// `Dissolve AB (VertexColor Major)` is the `Dissolve Add (VertexColor Major)` program under the alpha-blend pass: `2 tex vertex.rgb` at `tex.a _TintColor.a` times the vertex-alpha mask over `_DissolveTex`; a flipbook billboard takes it too, and a head that draws nothing exports no slot.
#[test]
fn a_vertex_colour_major_ab_head_takes_the_vertex_alpha_dissolve_with_its_tint_alpha() {
    for shader in VERTEX_AB {
        for (render_mode, tiles, want) in [
            (0, 1, Some(vec!["vertexAlphaDissolve"])),
            (0, 4, Some(vec!["vertexAlphaDissolve"])),
            (5, 1, None),
        ] {
            let mut o = effect(shader);
            o.get_mut(&20).unwrap().1["UVModule"] =
                json!({ "enabled": true, "tilesX": tiles, "tilesY": 1, "cycles": 1.0 });
            o.get_mut(&31).unwrap().1["m_RenderMode"] = json!(render_mode);
            let c = collect(&o, &HashMap::new(), Options::default());
            let p = &c.particles[0];
            assert!(p.ram.is_none(), "{shader}");
            assert_eq!(p.json["blend"], "normal", "{shader}");
            match want {
                Some(w) => {
                    assert_eq!(p.json["tint"], json!([2.0, 2.0, 2.0, 0.8]), "{shader}");
                    assert_eq!(
                        p.json["vertexDissolve"],
                        json!({ "tex": null, "st": [2.0, 1.0, 0.5, 0.0], "border": 0.333 })
                    );
                    assert_eq!(p.story_texs.len(), 1);
                    assert_eq!(
                        (p.story_texs[0].0, p.story_texs[0].1),
                        ("/vertexDissolve/tex", Some(40))
                    );
                    let w: Vec<String> = w.iter().map(ToString::to_string).collect();
                    assert_eq!(needs(&p.json), w, "{shader} {tiles}");
                }
                None => {
                    assert!(p.json.get("vertexDissolve").is_none());
                    assert!(p.story_texs.is_empty());
                }
            }
        }
    }
}

#[test]
fn a_vertex_colour_major_ab_trail_carries_its_tint_alpha_and_dissolve_slot() {
    for shader in VERTEX_AB {
        let mut o = effect("Torappu/Particles/Additive");
        let mut trail = o[&30].1.clone();
        trail["_shaderName"] = json!(shader);
        o.insert(32, (21, trail));
        o.get_mut(&31).unwrap().1["m_Materials"] = json!([pptr(30), pptr(32)]);
        o.get_mut(&20).unwrap().1["TrailModule"] =
            json!({ "enabled": true, "mode": 0, "ratio": 1.0 });
        let c = collect(&o, &HashMap::new(), Options::default());
        let p = &c.particles[0];
        assert_eq!(
            p.json["trail"]["tint"],
            json!([2.0, 2.0, 2.0, 0.8]),
            "{shader}"
        );
        assert_eq!(p.json["trail"]["vertexDissolve"]["border"], json!(0.333));
        assert_eq!(
            (p.story_texs[0].0, p.story_texs[0].1),
            ("/trail/vertexDissolve/tex", Some(40))
        );
        assert!(
            needs(&p.json).contains(&"vertexAlphaDissolve".to_string()),
            "{shader}"
        );
        assert!(
            !needs(&p.json).contains(&"trailMaterial".to_string()),
            "{shader}"
        );
    }
}

/// The vertex-alpha program reads `_TintColor.a`, `_BorderWidth` as a divisor and `_DissolveTex`: a head or a trail whose material lacks one, or whose border is 0, is held by name.
#[test]
fn a_vertex_colour_major_head_or_trail_missing_an_input_is_held_by_name() {
    let held = |o: &Objects| {
        let c = collect(o, &HashMap::new(), Options::default());
        needs(&c.particles[0].json).contains(&"dissolveInputs".to_string())
    };
    let shaders = VERTEX_AB
        .into_iter()
        .chain(["Torappu/Particles/Dissolve/Dissolve Add (VertexColor Major)"]);
    for shader in shaders {
        for trail in [false, true] {
            let at = if trail { 32 } else { 30 };
            let base = || {
                let mut o = effect(if trail { SINGLE[0] } else { shader });
                if trail {
                    let mut t = o[&30].1.clone();
                    t["_shaderName"] = json!(shader);
                    o.insert(32, (21, t));
                    o.get_mut(&31).unwrap().1["m_Materials"] = json!([pptr(30), pptr(32)]);
                    o.get_mut(&20).unwrap().1["TrailModule"] =
                        json!({ "enabled": true, "mode": 0, "ratio": 1.0 });
                }
                o
            };
            assert!(!held(&base()), "{shader} {trail}");
            for (group, key) in [
                ("m_TexEnvs", "_DissolveTex"),
                ("m_Floats", "_BorderWidth"),
                ("m_Colors", "_TintColor"),
            ] {
                let mut o = base();
                o.get_mut(&at).unwrap().1["m_SavedProperties"][group]
                    .as_object_mut()
                    .unwrap()
                    .remove(key);
                assert!(held(&o), "{shader} {trail} {key}");
            }
            let mut o = base();
            o.get_mut(&at).unwrap().1["m_SavedProperties"]["m_Floats"]["_BorderWidth"] = json!(0.0);
            assert!(held(&o), "{shader} {trail} border 0");
        }
    }
}

/// `Particles-L2D/Disturb/Disturb(CustomData)` doubles colour and alpha as `Particles/Disturb/Disturb(CustomData)` does (`c = c + c`, `a = c.w _Opacity`) and scales the warp into the main lookup by `_DisturbScale`: the plain disturb port with that scale.
#[test]
fn the_l2d_disturb_customdata_program_is_the_plain_disturb_port_with_its_disturb_scale() {
    let mut o = effect("Torappu/Particles-L2D/Disturb/Disturb(CustomData)");
    let sp = saved(&mut o);
    sp["m_Colors"]["_MainColor"] = rgba([0.502, 0.502, 0.502, 0.502]);
    sp["m_Floats"]["_DisturbScale"] = json!(0.5);
    sp["m_Floats"]["_Opacity"] = json!(0.9);
    let c = collect(&o, &HashMap::new(), Options::default());
    let ram = c.particles[0].ram.as_ref().expect("ram block");
    assert_eq!(ram.json["kind"], "plainDisturb");
    assert_eq!(ram.json["mainColor"], json!([0.502, 0.502, 0.502, 0.502]));
    assert_eq!(ram.json["disturbInfluenceMainUV"], json!(0.5));
    assert_eq!(ram.json["opacity"], json!(0.9));
    assert!(c.particles[0].json["tint"].is_null());
}
