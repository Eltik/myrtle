use serde_json::{Value, json};
use std::collections::{HashMap, HashSet};
use unpacker::export::avg_effect::{
    UiParticleFrame, mark_distance_path, port_off_main_systems, ui_head_holds, ui_head_leftovers,
    ui_particle_blocker, ui_size_clamp,
};
use unpacker::export::avg_ui::{
    BlendFactor, PROGRAM_READS, particle_material_need, particle_material_ported,
    set_ui_shader_states,
};
use unpacker::export::particles::ParticleData;
use unpacker::export::shader_map::set_shader_tex_defaults;

type Objects = HashMap<i64, (i32, Value)>;

const FX: &str = "Torappu/UI/UI-Fx-Common";
const DD: &str = "Torappu/UI/Disturb/DisturbDissolve-CustomDirection";
const DCD: &str = "Torappu/UI/Disturb(CustomData)";
const ADV: &str = "Torappu/UI/BlendMode/AdvanceUnityBlend";

fn setup() {
    let mut defaults = HashMap::new();
    for s in [FX, DD] {
        defaults.insert((s.to_string(), "_MainTex".to_string()), "white".to_string());
    }
    defaults.insert(
        (FX.to_string(), "_BaseTex".to_string()),
        "white".to_string(),
    );
    defaults.insert(
        (DD.to_string(), "_ParticleTex".to_string()),
        "white".to_string(),
    );
    defaults.insert(
        (FX.to_string(), "_Dissolve1_Tex".to_string()),
        "white".to_string(),
    );
    defaults.insert(
        ("Other/Grey".to_string(), "_MainTex".to_string()),
        "gray".to_string(),
    );
    defaults.insert(
        (DCD.to_string(), "_MainTex".to_string()),
        "white".to_string(),
    );
    defaults.insert(
        (DCD.to_string(), "_DisturbTex".to_string()),
        "black".to_string(),
    );
    defaults.insert(
        (ADV.to_string(), "_MainTex".to_string()),
        "white".to_string(),
    );
    set_shader_tex_defaults(defaults);
    let mut states = HashMap::new();
    for s in [FX, DD] {
        states.insert(
            s.to_string(),
            [
                BlendFactor::Prop("_SrcBlend".into()),
                BlendFactor::Prop("_Dst".into()),
            ],
        );
    }
    states.insert(
        "Other/Grey".to_string(),
        [BlendFactor::Fixed(5), BlendFactor::Fixed(1)],
    );
    states.insert(
        DCD.to_string(),
        [BlendFactor::Fixed(5), BlendFactor::Prop("_DstBlend".into())],
    );
    states.insert(
        ADV.to_string(),
        [
            BlendFactor::Prop("_SrcFactor".into()),
            BlendFactor::Prop("_DstFactor".into()),
        ],
    );
    set_ui_shader_states(states);
}

/// A material on `shader` with `_MainTex` on `main`, `_BaseTex` on texture 900 and every value its program reads.
fn material(shader: &str, main: i64, src: f64, dst: f64) -> (i32, Value) {
    let st = json!({ "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
    let mut m = json!({
        "m_Name": "m", "_shaderName": shader,
        "m_SavedProperties": {
            "m_TexEnvs": {
                "_MainTex": { "m_Texture": { "m_FileID": 0, "m_PathID": main } },
                "_BaseTex": { "m_Texture": { "m_FileID": 0, "m_PathID": 900 } },
            },
            "m_Floats": {
                "_SrcBlend": src, "_Dst": dst, "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0,
                "_ZTest": 4.0,
            },
            "m_Colors": {},
        },
    });
    let props = &mut m["m_SavedProperties"];
    if let Some((_, floats, colors, textures)) = PROGRAM_READS.iter().find(|r| r.0 == shader) {
        for k in *floats {
            props["m_Floats"][*k] = json!(0.5);
        }
        for k in *colors {
            props["m_Colors"][*k] = json!({ "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 });
        }
        for k in *textures {
            let env = &mut props["m_TexEnvs"][*k];
            if env.get("m_Texture").is_none() {
                env["m_Texture"] = json!({ "m_FileID": 0, "m_PathID": 0 });
            }
            env["m_Scale"] = st["m_Scale"].clone();
            env["m_Offset"] = st["m_Offset"].clone();
        }
    }
    (21, m)
}

fn texture(mips: Value, filter: Value, wrap: [Value; 2], aniso: Value) -> (i32, Value) {
    (
        28,
        json!({
            "m_Name": "t", "m_MipCount": mips,
            "m_TextureSettings": { "m_FilterMode": filter, "m_WrapU": wrap[0], "m_WrapV": wrap[1], "m_Aniso": aniso },
        }),
    )
}

fn neutral_texture() -> (i32, Value) {
    texture(json!(1), json!(1), [json!(1), json!(1)], json!(0))
}

fn objects() -> Objects {
    let mut o = Objects::new();
    o.insert(900, neutral_texture());
    o.insert(1, material(FX, 0, 5.0, 1.0));
    o.insert(2, material(FX, 77, 5.0, 1.0));
    o.insert(3, material("Other/Grey", 0, 5.0, 1.0));
    o.insert(4, material(FX, 0, 2.0, 3.0));
    o.insert(5, material(DD, 0, 5.0, 10.0));
    o.insert(6, material(DD, 77, 5.0, 10.0));
    for (go, mat) in [(10, 1), (11, 2), (12, 3), (13, 4), (14, 1)] {
        o.insert(
            100 + go,
            (199, json!({ "m_GameObject": { "m_PathID": go }, "m_Materials": [{ "m_FileID": 0, "m_PathID": mat }] })),
        );
    }
    o
}

#[test]
fn a_particle_material_is_ported_only_off_main_on_a_white_default_with_a_canvas_blend() {
    setup();
    let o = objects();
    assert!(particle_material_ported(&o, 1));
    assert_eq!(
        particle_material_need(&o, 2),
        Some("uiMaterialState"),
        "_MainTex bound to a texture that does not resolve"
    );
    assert!(!particle_material_ported(&o, 3), "another shader");
    assert!(
        !particle_material_ported(&o, 4),
        "a blend the canvas cannot reproduce"
    );
    assert!(!particle_material_ported(&o, 99), "missing material");
    assert!(particle_material_ported(&o, 5), "DisturbDissolve off main");
    assert_eq!(
        particle_material_need(&o, 6),
        Some("uiMaterialState"),
        "DisturbDissolve on a _MainTex that does not resolve"
    );
}

/// A Disturb(CustomData) material as the staged smoke materials are: `_DstBlend` 10, its own `_MainTex` and `_WeightTex` on the neutral texture.
fn disturb_custom(main: i64) -> (i32, Value) {
    let (c, mut m) = material(DCD, main, 5.0, 10.0);
    m["m_SavedProperties"]["m_Floats"]["_DstBlend"] = json!(10.0);
    m["m_SavedProperties"]["m_TexEnvs"]["_WeightTex"]["m_Texture"]["m_PathID"] = json!(900);
    (c, m)
}

#[test]
fn a_textured_head_material_is_ported_on_its_bound_main_texture_when_that_texture_samples_as_the_reader_does()
 {
    setup();
    let mut o = objects();
    o.insert(
        902,
        texture(json!(2), json!(1), [json!(1), json!(1)], json!(0)),
    );
    o.insert(
        903,
        texture(json!(1), json!(1), [json!(0), json!(1)], json!(0)),
    );
    o.insert(20, disturb_custom(900));
    o.insert(21, material(DD, 900, 5.0, 1.0));
    o.insert(22, material(FX, 900, 5.0, 10.0));
    o.insert(23, disturb_custom(0));
    o.insert(24, disturb_custom(902));
    o.insert(25, disturb_custom(903));
    o.insert(26, disturb_custom(77));
    assert_eq!(particle_material_need(&o, 20), None, "Disturb(CustomData)");
    assert_eq!(particle_material_need(&o, 21), None, "DisturbDissolve");
    assert_eq!(particle_material_need(&o, 22), None, "UI-Fx-Common");
    assert_eq!(
        particle_material_need(&o, 23),
        None,
        "_MainTex unbound on its white default"
    );
    assert_eq!(particle_material_need(&o, 24), Some("uiTextureMips"));
    assert_eq!(particle_material_need(&o, 25), Some("uiTextureWrap"));
    assert_eq!(particle_material_need(&o, 26), Some("uiMaterialState"));
    let mut additive = disturb_custom(900);
    additive.1["m_SavedProperties"]["m_Floats"]["_DstBlend"] = json!(1.0);
    o.insert(27, additive);
    assert_eq!(particle_material_need(&o, 27), None, "[SrcAlpha, One]");
    let mut opaque = disturb_custom(900);
    opaque.1["m_SavedProperties"]["m_Floats"]["_DstBlend"] = json!(0.0);
    o.insert(28, opaque);
    assert_eq!(particle_material_need(&o, 28), Some("uiHeadProgram"));
}

#[test]
fn a_disturb_custom_data_material_with_any_keyword_or_a_value_left_out_is_held_by_name() {
    setup();
    let mut o = objects();
    for (pid, kw) in [
        (30, "UNITY_UI_ALPHACLIP"),
        (31, "HGCUSTOMVERTEXSTREAM_ON"),
        (32, "HG_UV_ROTATION"),
    ] {
        let mut m = disturb_custom(900);
        m.1["m_ValidKeywords"] = json!([kw]);
        o.insert(pid, m);
        assert_eq!(
            particle_material_need(&o, pid),
            Some("uiMaterialState"),
            "{kw}"
        );
    }
    let mut clip = material(DD, 0, 5.0, 10.0);
    clip.1["m_ValidKeywords"] = json!(["UNITY_UI_ALPHACLIP"]);
    o.insert(33, clip);
    assert_eq!(
        particle_material_need(&o, 33),
        None,
        "DisturbDissolve ports its alpha-clip variant"
    );
    let mut invalid = disturb_custom(900);
    invalid.1["m_InvalidKeywords"] = json!(["_DISTURBINFLUENCEDISSOLVEUV_ON"]);
    o.insert(34, invalid);
    assert_eq!(
        particle_material_need(&o, 34),
        None,
        "an invalid keyword selects no variant"
    );
    let reads = PROGRAM_READS.iter().find(|r| r.0 == DCD).unwrap();
    assert_eq!(reads.1.len(), 12);
    assert_eq!(reads.2, &["_MainColor"]);
    assert_eq!(
        reads.3,
        &["_MainTex", "_DissolveTex", "_DisturbTex", "_WeightTex"]
    );
    for k in reads.1 {
        let mut m = disturb_custom(900);
        m.1["m_SavedProperties"]["m_Floats"]
            .as_object_mut()
            .unwrap()
            .remove(*k);
        o.insert(35, m);
        assert_eq!(
            particle_material_need(&o, 35),
            Some("uiMaterialValue"),
            "{k}"
        );
    }
    for k in reads.3 {
        let mut m = disturb_custom(900);
        m.1["m_SavedProperties"]["m_TexEnvs"][*k]["m_Scale"]["x"] = json!("nan");
        o.insert(36, m);
        assert_eq!(
            particle_material_need(&o, 36),
            Some("uiMaterialValue"),
            "{k}"
        );
    }
    let mut colour = disturb_custom(900);
    colour.1["m_SavedProperties"]["m_Colors"]["_MainColor"]["a"] = Value::Null;
    o.insert(37, colour);
    assert_eq!(particle_material_need(&o, 37), Some("uiMaterialValue"));
}

#[test]
fn a_particle_material_on_a_src_one_blend_is_refused_under_the_program_hold_for_each_ported_shader()
{
    setup();
    for shader in [FX, DD] {
        for (src, dst, want) in [
            (5.0, 1.0, None),
            (5.0, 10.0, None),
            (1.0, 1.0, Some("uiHeadProgram")),
            (1.0, 10.0, Some("uiHeadProgram")),
            (0.0, 1.0, Some("uiHeadProgram")),
            (5.0, 5.0, Some("uiHeadProgram")),
        ] {
            let mut o = objects();
            o.insert(7, material(shader, 0, src, dst));
            assert_eq!(
                particle_material_need(&o, 7),
                want,
                "{shader} [{src}, {dst}]"
            );
            assert_eq!(particle_material_ported(&o, 7), want.is_none());
        }
    }
}

#[test]
fn a_particle_material_is_ported_only_with_every_pass_state_and_sampler_the_port_does_not_honour_at_its_neutral_value()
 {
    setup();
    let base = objects();
    let need = |m: i64, patch: &dyn Fn(&mut Objects)| {
        let mut o = base.clone();
        patch(&mut o);
        particle_material_need(&o, m)
    };
    let float = |m: i64, k: &'static str, v: Value| {
        move |o: &mut Objects| {
            let f = &mut o.get_mut(&m).unwrap().1["m_SavedProperties"]["m_Floats"];
            if v.is_null() {
                f.as_object_mut().unwrap().remove(k);
            } else {
                f[k] = v.clone();
            }
        }
    };
    let state = Some("uiMaterialState");
    for m in [1, 5] {
        assert_eq!(need(m, &|_: &mut Objects| {}), None, "{m}");
        for (k, v) in [
            ("_ColorMask", json!(14.0)),
            ("_ColorMask", json!(0.0)),
            ("_StencilComp", json!(3.0)),
            ("_StencilOp", json!(2.0)),
            ("_ColorMask", Value::Null),
            ("_StencilComp", Value::Null),
            ("_StencilOp", Value::Null),
        ] {
            assert_eq!(need(m, &float(m, k, v.clone())), state, "{m} {k} {v}");
        }
    }
    for (z, want) in [
        (json!(4.0), None),
        (json!(8.0), None),
        (json!(2.0), state),
        (json!(0.0), state),
        (Value::Null, state),
    ] {
        assert_eq!(need(1, &float(1, "_ZTest", z.clone())), want, "_ZTest {z}");
    }
    assert_eq!(
        need(5, &float(5, "_ZTest", json!(2.0))),
        None,
        "DisturbDissolve reads the GUI test"
    );
    let keyed = |k: &'static str, v: Value| {
        move |o: &mut Objects| {
            o.get_mut(&1).unwrap().1[k] = v.clone();
        }
    };
    for (k, v, want) in [
        ("m_ValidKeywords", json!(["UNITY_UI_ALPHACLIP"]), None),
        ("m_ValidKeywords", json!([]), None),
        ("m_ValidKeywords", json!(["UNITY_UI_CLIP_RECT"]), state),
        (
            "m_ValidKeywords",
            json!(["UNITY_UI_ALPHACLIP", "_GLOW"]),
            state,
        ),
        ("m_ValidKeywords", json!([1]), state),
        ("m_ShaderKeywords", json!("UNITY_UI_ALPHACLIP"), None),
        ("m_ShaderKeywords", json!(" "), None),
        ("m_ShaderKeywords", json!("UNITY_UI_ALPHACLIP _GLOW"), state),
    ] {
        assert_eq!(need(1, &keyed(k, v.clone())), want, "{k} {v}");
    }
    let tex = |t: (i32, Value)| move |o: &mut Objects| drop(o.insert(900, t.clone()));
    let (one, lin) = (json!(1), json!(1));
    for (t, want) in [
        (
            texture(json!(2), lin.clone(), [json!(1), json!(1)], json!(0)),
            Some("uiTextureMips"),
        ),
        (
            texture(Value::Null, lin.clone(), [json!(1), json!(1)], json!(0)),
            Some("uiTextureMips"),
        ),
        (
            texture(one.clone(), json!(0), [json!(1), json!(1)], json!(0)),
            Some("uiTextureFilter"),
        ),
        (
            texture(one.clone(), Value::Null, [json!(1), json!(1)], json!(0)),
            Some("uiTextureFilter"),
        ),
        (
            texture(one.clone(), json!(2), [json!(1), json!(1)], json!(0)),
            None,
        ),
        (
            texture(one.clone(), lin.clone(), [json!(1), json!(1)], json!(1)),
            None,
        ),
        (
            texture(one.clone(), lin.clone(), [json!(1), json!(1)], json!(2)),
            Some("uiTextureFilter"),
        ),
        (
            texture(one.clone(), lin.clone(), [json!(0), json!(0)], json!(0)),
            None,
        ),
        (
            texture(one.clone(), lin.clone(), [json!(0), json!(1)], json!(0)),
            Some("uiTextureWrap"),
        ),
        (
            texture(one.clone(), lin.clone(), [json!(1), json!(0)], json!(0)),
            Some("uiTextureWrap"),
        ),
        (
            texture(one.clone(), lin.clone(), [json!(2), json!(2)], json!(0)),
            Some("uiTextureWrap"),
        ),
        (
            texture(one.clone(), lin.clone(), [json!(3), json!(3)], json!(0)),
            Some("uiTextureWrap"),
        ),
        (
            texture(one.clone(), lin.clone(), [json!(1), Value::Null], json!(0)),
            Some("uiTextureWrap"),
        ),
    ] {
        let label = t.1.to_string();
        assert_eq!(need(1, &tex(t.clone())), want, "{label}");
        assert_eq!(
            need(5, &tex(t)),
            None,
            "an undeclared slot is not read: {label}"
        );
    }
    let gone = |o: &mut Objects| drop(o.remove(&900));
    assert_eq!(
        need(1, &gone),
        state,
        "a declared bound texture the export cannot read"
    );
    assert_eq!(
        need(2, &|_: &mut Objects| {}),
        state,
        "a bound _MainTex the export cannot read"
    );
    let program = Some("uiHeadProgram");
    for m in [3, 4, 99] {
        assert_eq!(need(m, &|_: &mut Objects| {}), program, "{m}");
    }
    assert_eq!(
        need(1, &float(1, "_Dst", json!(1.5))),
        program,
        "a factor that is not whole"
    );
    assert_eq!(need(1, &float(1, "_Dst", json!(10.0))), None);
}

#[test]
fn every_declared_bound_texture_is_judged_so_a_bad_second_texture_refuses_the_port_in_either_key_order()
 {
    setup();
    let bad = [
        (
            texture(json!(2), json!(1), [json!(1), json!(1)], json!(0)),
            "uiTextureMips",
        ),
        (
            texture(json!(1), json!(0), [json!(1), json!(1)], json!(0)),
            "uiTextureFilter",
        ),
        (
            texture(json!(1), json!(1), [json!(0), json!(1)], json!(0)),
            "uiTextureWrap",
        ),
    ];
    for (tex, want) in bad {
        for (base, dissolve) in [(900, 901), (901, 900)] {
            let mut o = objects();
            o.insert(901, tex.clone());
            let envs = &mut o.get_mut(&1).unwrap().1["m_SavedProperties"]["m_TexEnvs"];
            envs["_BaseTex"]["m_Texture"]["m_PathID"] = json!(base);
            envs["_Dissolve1_Tex"]["m_Texture"] = json!({ "m_FileID": 0, "m_PathID": dissolve });
            assert_eq!(
                particle_material_need(&o, 1),
                Some(want),
                "_BaseTex {base}, _Dissolve1_Tex {dissolve}"
            );
        }
    }
    let mut o = objects();
    o.insert(901, neutral_texture());
    o.get_mut(&1).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_Dissolve1_Tex"]["m_Texture"] =
        json!({ "m_FileID": 0, "m_PathID": 901 });
    assert_eq!(particle_material_need(&o, 1), None, "two neutral textures");
}

#[test]
fn an_off_main_system_the_port_refuses_or_under_a_rect_mask_with_a_ramped_clip_takes_the_hold_that_names_why()
 {
    setup();
    let mut o = objects();
    o.insert(
        901,
        texture(json!(3), json!(1), [json!(1), json!(1)], json!(0)),
    );
    o.insert(8, material(FX, 0, 5.0, 1.0));
    o.get_mut(&8).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_BaseTex"]["m_Texture"]["m_PathID"] =
        json!(901);
    o.insert(
        116,
        (199, json!({ "m_GameObject": { "m_PathID": 16 }, "m_Materials": [{ "m_FileID": 0, "m_PathID": 8 }] })),
    );
    o.insert(
        117,
        (199, json!({ "m_GameObject": { "m_PathID": 17 }, "m_Materials": [{ "m_FileID": 0, "m_PathID": 5 }] })),
    );
    let renderer_of: HashMap<i64, i64> = [10, 16, 17, 12].iter().map(|g| (*g, 100 + g)).collect();
    let got: Vec<ParticleData> = [10, 16, 17, 12].iter().map(|g| data(*g)).collect();
    let fresh = || {
        json!({
            "textures": ["tex/art.png"], "textureWrap": [0], "textureSampler": [[1, 0, 0]], "textureCount": 1,
            "systems": [sys(0, Value::Null, [1, 1]), sys(1, Value::Null, [1, 1]), sys(2, Value::Null, [1, 1]), sys(3, Value::Null, [1, 1])],
        })
    };
    let dir = std::env::temp_dir().join(format!("ui_particle_refusal_{}", std::process::id()));
    let (owners, local) = (HashMap::new(), HashMap::new());
    let (keyed, moved) = (HashSet::new(), HashSet::new());
    let clipping: HashSet<String> = [FX, DD].iter().map(|s| (*s).to_string()).collect();
    let open = UiParticleFrame {
        clip_shaders: None,
        gravity_world: true,
        world_follow: false,
        owners: &owners,
        local_pos: &local,
        ported_material: Some(particle_material_ported),
        planar: true,
        depth_keyed: &keyed,
        depth_moved: &moved,
    };
    let masked = UiParticleFrame {
        clip_shaders: Some(&clipping),
        ..open
    };
    let has = |s: &Value, n: &str| {
        s["storyNeeds"]
            .as_array()
            .is_some_and(|l| l.iter().any(|m| m == n))
    };
    let mut meta = fresh();
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &open, &dir);
    let s = &meta["systems"];
    assert!(s[0]["uiMaterial"] == 1 && s[2]["uiMaterial"] == 5);
    assert!(s[1]["tex"].is_null() && s[1].get("uiMaterial").is_none());
    assert!(has(&s[1], "uiTextureMips"));
    assert!(s[3]["tex"].is_null() && has(&s[3], "uiHeadProgram"));
    for k in [0, 2] {
        assert!(s[k]["storyNeeds"].is_null(), "{k}");
    }
    let mut meta = fresh();
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &masked, &dir);
    let s = &meta["systems"];
    assert!(s[0]["tex"].is_null() && s[0].get("uiMaterial").is_none());
    assert!(has(&s[0], "uiClipRamp"));
    assert!(
        s[2]["uiMaterial"] == 5 && !has(&s[2], "uiClipRamp"),
        "a hard clip step"
    );
    ui_head_leftovers(&mut meta);
    assert!(has(&meta["systems"][0], "uiHeadProgram"));
    let _ = std::fs::remove_dir_all(&dir);
}

fn data(go: i64) -> ParticleData {
    ParticleData {
        json: json!({}),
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
        story: true,
    }
}

fn sys(k: usize, tex: Value, tiles: [u64; 2]) -> Value {
    json!({
        "name": format!("s{k}"), "uiSys": k, "tex": tex, "tint": [0.5, 0.5, 0.5, 1.0], "mainST": [1, 1, 0, 0],
        "matTexSlots": { "declared": ["_MainTex", "_BaseTex"], "bound": ["_BaseTex"] },
        "sheet": { "tilesX": tiles[0], "tilesY": tiles[1] },
    })
}

#[test]
fn ported_systems_take_a_white_sheet_and_their_material_and_lose_the_runtime_colour() {
    setup();
    let o = objects();
    let renderer_of: HashMap<i64, i64> =
        [10, 11, 12, 13, 14].iter().map(|g| (*g, 100 + g)).collect();
    let got: Vec<ParticleData> = [10, 11, 12, 13, 14, 10].iter().map(|g| data(*g)).collect();
    let mut meta = json!({
        "textures": ["tex/art.png"], "textureWrap": [0], "textureCount": 1,
        "systems": [
            sys(0, Value::Null, [2, 2]),
            sys(1, Value::Null, [2, 2]),
            sys(2, Value::Null, [2, 2]),
            sys(3, Value::Null, [2, 2]),
            sys(4, Value::Null, [2, 2]),
            sys(5, json!(0), [2, 2]),
        ],
    });
    meta["systems"][4]["sheet"] = json!({ "tilesX": 3, "tilesY": 1 });
    let dir = std::env::temp_dir().join(format!("ui_particle_port_{}", std::process::id()));
    let (owners, local) = (HashMap::new(), HashMap::new());
    let frame = UiParticleFrame {
        clip_shaders: None,
        gravity_world: true,
        world_follow: false,
        owners: &owners,
        local_pos: &local,
        ported_material: Some(particle_material_ported),
        planar: true,
        depth_keyed: &HashSet::new(),
        depth_moved: &HashSet::new(),
    };
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &frame, &dir);
    let s = &meta["systems"];
    assert_eq!(s[0]["tex"], json!(1));
    assert_eq!(s[0]["uiMaterial"], json!(1));
    assert_eq!(s[0]["displayTex"], json!(true));
    for k in ["tint", "mainST", "matTexSlots"] {
        assert!(s[0].get(k).is_none(), "{k} kept");
    }
    for k in [1, 2, 3] {
        assert!(
            s[k]["tex"].is_null() && s[k].get("uiMaterial").is_none(),
            "system {k} ported"
        );
        assert!(s[k].get("tint").is_some());
    }
    assert_eq!(
        s[4]["tex"],
        json!(2),
        "a 3x1 sheet gets its own white texture"
    );
    assert_eq!(s[5]["tex"], json!(0));
    assert!(
        s[5].get("uiMaterial").is_none(),
        "a system with its own texture is left alone"
    );
    assert_eq!(meta["textureCount"], json!(3));
    assert_eq!(meta["textureWrap"], json!([0, 1, 1]));
    for (t, size) in [(1, (32, 32)), (2, (48, 16))] {
        let img = image::open(dir.join(meta["textures"][t].as_str().unwrap()))
            .unwrap()
            .to_rgba8();
        assert_eq!(img.dimensions(), size);
        assert!(img.pixels().all(|p| p.0 == [255, 255, 255, 255]));
    }
    let _ = std::fs::remove_dir_all(&dir);
}

fn head(k: usize, marked: bool, tex: Value) -> Value {
    let mut s = json!({
        "name": format!("h{k}"), "uiSys": k, "tex": tex, "blend": "additive",
        "tint": [1.0, 1.0, 1.0, 1.0], "mainST": [1, 1, 0, 0],
        "storyNeeds": ["stepAge", "uiAlphaBlend"], "sheet": { "tilesX": 1, "tilesY": 1 },
    });
    if marked {
        s["uiHeadPort"] = json!(true);
    }
    s
}

#[test]
fn a_head_marked_for_the_port_takes_a_white_sheet_and_its_material_and_leaves_its_hold() {
    setup();
    let mut o = objects();
    o.insert(
        7,
        (
            21,
            json!({ "m_Name": "head", "_shaderName": "Torappu/UI/AlphaBlend", "m_SavedProperties": {
                "m_TexEnvs": { "_MainTex": { "m_Texture": { "m_FileID": 0, "m_PathID": 77 } } } } }),
        ),
    );
    o.insert(
        115,
        (199, json!({ "m_GameObject": { "m_PathID": 15 }, "m_Materials": [{ "m_FileID": 0, "m_PathID": 7 }] })),
    );
    let renderer_of: HashMap<i64, i64> = [10, 15].iter().map(|g| (*g, 100 + g)).collect();
    let got: Vec<ParticleData> = [15, 15, 99, 10].iter().map(|g| data(*g)).collect();
    let fresh = || {
        json!({
            "textures": ["tex/art.png"], "textureWrap": [1], "textureSampler": [[1, 1, 1]], "textureCount": 1,
            "systems": [head(0, true, json!(0)), head(1, false, json!(0)), head(2, true, json!(0)), head(3, false, Value::Null)],
        })
    };
    let dir = std::env::temp_dir().join(format!("ui_particle_head_port_{}", std::process::id()));
    let (owners, local) = (HashMap::new(), HashMap::new());
    let (keyed, moved) = (HashSet::new(), HashSet::new());
    let ported = UiParticleFrame {
        clip_shaders: None,
        gravity_world: true,
        world_follow: false,
        owners: &owners,
        local_pos: &local,
        ported_material: Some(particle_material_ported),
        planar: true,
        depth_keyed: &keyed,
        depth_moved: &moved,
    };
    let bare = UiParticleFrame {
        ported_material: None,
        ..ported
    };
    let has = |s: &Value, n: &str| s["storyNeeds"].as_array().unwrap().iter().any(|m| m == n);
    let mut meta = fresh();
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &ported, &dir);
    let s = &meta["systems"];
    assert!(s[0].get("uiHeadPort").is_none() && s[0]["storyNeeds"] == json!(["stepAge"]));
    assert_eq!(
        s[2]["uiHeadPort"],
        json!(true),
        "the port leaves a head it did not take"
    );
    ui_head_leftovers(&mut meta);
    let s = &meta["systems"];
    assert_eq!(s[0]["tex"], json!(1));
    assert_eq!(s[0]["uiMaterial"], json!(7));
    assert_eq!(s[0]["displayTex"], json!(true));
    assert_eq!(s[0]["storyNeeds"], json!(["stepAge"]));
    for k in ["tint", "mainST", "uiHeadPort"] {
        assert!(s[0].get(k).is_none(), "{k} kept");
    }
    assert_eq!(s[0]["blend"], json!("additive"));
    assert_eq!(meta["textureSampler"], json!([[1, 1, 1], [1, 1, 1]]));
    assert_eq!(meta["textureCount"], json!(2));
    assert_eq!(s[1]["tex"], json!(0), "an unmarked head is left alone");
    assert!(s[1].get("uiMaterial").is_none() && has(&s[1], "uiAlphaBlend"));
    assert_eq!(s[2]["tex"], json!(0), "a marked head with no material");
    assert!(s[2].get("uiMaterial").is_none() && s[2].get("uiHeadPort").is_none());
    assert!(has(&s[2], "uiAlphaBlend") && !has(&s[2], "uiHeadProgram"));
    assert!(has(&s[3], "uiHeadProgram"), "no texture and no port");
    assert!(!has(&s[0], "uiHeadProgram") && !has(&s[1], "uiHeadProgram"));
    let mut unported = fresh();
    port_off_main_systems(&mut unported, &got, &renderer_of, &o, &bare, &dir);
    ui_head_leftovers(&mut unported);
    let s = &unported["systems"][0];
    assert_eq!(s["tex"], json!(0));
    assert!(s.get("uiHeadPort").is_none() && s.get("uiMaterial").is_none());
    assert!(has(s, "uiAlphaBlend"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_textured_head_is_marked_for_the_port_only_on_a_ported_program_and_held_for_a_start_colour_past_a_byte()
 {
    let head = |r: f64| json!({ "tex": 0, "startColor": { "mode": "color", "r": r, "g": 0.5, "b": 0.5, "a": 1.0 } });
    let mat = |shader: &str| json!({ "_shaderName": shader });
    for (shader, marked) in [
        (DCD, true),
        (DD, true),
        (FX, true),
        (ADV, true),
        ("Torappu/UI/BlendMode/ColorDodge", false),
    ] {
        for (r, hot) in [(1.0, false), (1.0 + 1.6 / 255.0, true)] {
            let mut s = head(r);
            ui_head_holds(&mut s, Some(&mat(shader)), Some([5, 10]), None);
            let needs = s["storyNeeds"].clone();
            assert_eq!(s["uiHeadProgram"], json!(shader));
            assert_eq!(s.get("uiHeadMaterial").is_some(), marked, "{shader} {r}");
            assert_eq!(
                needs.as_array().unwrap().iter().any(|n| n == "uiStartHdr"),
                marked && hot,
                "{shader} {r}"
            );
            assert!(
                needs
                    .as_array()
                    .unwrap()
                    .iter()
                    .any(|n| n == "uiHeadProgram")
            );
        }
    }
}

fn shaded_head(k: usize) -> Value {
    json!({
        "name": format!("d{k}"), "uiSys": k, "tex": 0, "blend": "normal", "uiHeadMaterial": true,
        "uiHeadProgram": DCD, "mainST": [1, 1, 0, 0],
        "storyNeeds": ["stepAge", "uiHeadProgram"], "sheet": { "tilesX": 1, "tilesY": 1 },
    })
}

#[test]
fn a_textured_head_on_a_ported_program_takes_the_port_unless_a_script_may_turn_its_texcoords() {
    setup();
    let mut o = objects();
    o.insert(40, disturb_custom(900));
    o.insert(41, disturb_custom(77));
    o.insert(42, material(DD, 900, 5.0, 1.0));
    for (go, mat, comps) in [
        (50, 40, vec![150]),
        (51, 40, vec![150, 300]),
        (52, 41, vec![152]),
        (53, 42, vec![153, 301]),
        (54, 40, vec![154, 999]),
    ] {
        o.insert(
            100 + go,
            (199, json!({ "m_GameObject": { "m_PathID": go }, "m_Materials": [{ "m_FileID": 0, "m_PathID": mat }] })),
        );
        let list: Vec<Value> = comps
            .iter()
            .map(|c| json!({ "component": { "m_FileID": 0, "m_PathID": c } }))
            .collect();
        o.insert(go, (1, json!({ "m_Name": "smoke_1", "m_Component": list })));
    }
    for script in [300, 301] {
        o.insert(script, (114, json!({ "m_Enabled": 1 })));
    }
    let gos = [50, 51, 52, 53, 54, 55];
    o.insert(
        155,
        (199, json!({ "m_GameObject": { "m_PathID": 55 }, "m_Materials": [{ "m_FileID": 0, "m_PathID": 40 }] })),
    );
    let renderer_of: HashMap<i64, i64> = gos.iter().map(|g| (*g, 100 + g)).collect();
    let got: Vec<ParticleData> = gos.iter().map(|g| data(*g)).collect();
    let mut meta = json!({
        "textures": ["tex/art.png"], "textureWrap": [1], "textureSampler": [[1, 1, 1]], "textureCount": 1,
        "systems": (0..gos.len()).map(shaded_head).collect::<Vec<_>>(),
    });
    let dir = std::env::temp_dir().join(format!("ui_particle_shaded_head_{}", std::process::id()));
    let (owners, local) = (HashMap::new(), HashMap::new());
    let (keyed, moved) = (HashSet::new(), HashSet::new());
    let frame = UiParticleFrame {
        clip_shaders: None,
        gravity_world: true,
        world_follow: false,
        owners: &owners,
        local_pos: &local,
        ported_material: Some(particle_material_ported),
        planar: true,
        depth_keyed: &keyed,
        depth_moved: &moved,
    };
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &frame, &dir);
    ui_head_leftovers(&mut meta);
    let s = &meta["systems"];
    let needs = |k: usize| s[k]["storyNeeds"].clone();
    assert_eq!(s[0]["tex"], json!(1), "the white sheet");
    assert_eq!(s[0]["uiMaterial"], json!(40));
    assert_eq!(needs(0), json!(["stepAge"]));
    for k in ["uiHeadMaterial", "uiHeadProgram", "mainST"] {
        assert!(s[0].get(k).is_none(), "{k} kept");
    }
    assert_eq!(s[1]["tex"], json!(0), "a script on the GameObject");
    assert!(s[1].get("uiMaterial").is_none());
    assert_eq!(
        needs(1),
        json!(["stepAge", "uiHeadProgram", "uiUvRotation"])
    );
    assert_eq!(s[1]["uiHeadProgram"], json!(DCD));
    assert_eq!(
        needs(2),
        json!(["stepAge", "uiHeadProgram", "uiMaterialState"])
    );
    assert_eq!(
        s[3]["uiMaterial"],
        json!(42),
        "DisturbDissolve reads no script-set rotation"
    );
    assert_eq!(
        needs(4),
        json!(["stepAge", "uiHeadProgram", "uiUvRotation"]),
        "a component that does not resolve"
    );
    assert_eq!(
        needs(5),
        json!(["stepAge", "uiHeadProgram", "uiUvRotation"]),
        "a GameObject that does not resolve"
    );
    for k in 1..6 {
        assert!(s[k].get("uiHeadMaterial").is_none(), "{k}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn a_world_space_system_is_drawn_only_where_its_world_is_the_still_parent_frame() {
    let ps = |space: i64| {
        json!({
            "moveWithTransform": space, "scalingMode": 0, "playOnAwake": true,
            "InitialModule": { "startSize": { "minMaxState": 0, "scalar": 1.0 } },
        })
    };
    let renderer = json!({ "m_MaxParticleSize": 20.0 });
    let block = |space: i64, world_ok: bool| {
        ui_particle_blocker(&ps(space), Some(&renderer), [1.0; 3], true, world_ok)
    };
    assert_eq!(block(0, false), None);
    assert_eq!(block(1, true), None);
    assert_eq!(
        block(1, false),
        Some("world simulation space under a moving node or beside local systems")
    );
    assert_eq!(block(2, true), Some("custom simulation space"));
}

#[test]
fn a_world_space_system_emitting_by_distance_is_drawn_along_its_path() {
    let ps = json!({
        "moveWithTransform": 1, "scalingMode": 0, "playOnAwake": true,
        "EmissionModule": { "enabled": true, "rateOverDistance": { "minMaxState": 0, "scalar": 2.0 } },
    });
    assert_eq!(ui_particle_blocker(&ps, None, [1.0; 3], true, true), None);
    let mut world =
        json!({ "simulationSpace": "world", "rateOverDistance": { "mode": "const", "v": 2.0 } });
    assert!(mark_distance_path(&mut world));
    assert_eq!(world["distancePath"], json!(true));
    assert_eq!(world["storyNeeds"], json!(["distancePath"]));
    for mut other in [
        json!({ "simulationSpace": "local", "rateOverDistance": { "mode": "const", "v": 2.0 } }),
        json!({ "simulationSpace": "world", "rateOverDistance": { "mode": "const", "v": 0.0 } }),
        json!({ "simulationSpace": "world" }),
    ] {
        assert!(!mark_distance_path(&mut other));
        assert!(other.get("distancePath").is_none() && other.get("storyNeeds").is_none());
    }
}

#[test]
fn the_size_clamp_is_max_particle_size_times_the_far_plane_width_on_the_particles_own_size() {
    let ps = |size: f64| json!({ "InitialModule": { "startSize": { "minMaxState": 0, "scalar": size } } });
    let renderer = json!({ "m_MaxParticleSize": 0.5 });
    assert_eq!(ui_size_clamp(&ps(7.0), Some(&renderer)), Some(6.4));
    assert_eq!(ui_size_clamp(&ps(6.0), Some(&renderer)), None);
    assert_eq!(ui_size_clamp(&ps(6.4), Some(&renderer)), None);
    assert_eq!(ui_size_clamp(&ps(7.0), None), None);
    let mut grown = ps(4.0);
    grown["SizeModule"] = json!({ "enabled": true, "curve": { "minMaxState": 0, "scalar": 2.0 } });
    assert_eq!(ui_size_clamp(&grown, Some(&renderer)), Some(6.4));
    grown["SizeModule"]["enabled"] = json!(false);
    assert_eq!(ui_size_clamp(&grown, Some(&renderer)), None);
    assert_eq!(
        ui_size_clamp(&ps(7.0), Some(&json!({ "m_MaxParticleSize": 1.0 }))),
        None
    );
}

#[test]
fn a_particle_material_leaving_out_or_garbling_a_value_its_program_reads_is_held_by_name() {
    setup();
    let value = Some("uiMaterialValue");
    for (m, shader) in [(1, FX), (5, DD)] {
        let reads = PROGRAM_READS.iter().find(|r| r.0 == shader).unwrap();
        let need = |edit: &dyn Fn(&mut Value)| {
            let mut o = objects();
            edit(&mut o.get_mut(&m).unwrap().1["m_SavedProperties"]);
            particle_material_need(&o, m)
        };
        assert_eq!(need(&|_| {}), None, "{shader}");
        for k in reads.1.iter() {
            let gone = need(&|p| {
                p["m_Floats"].as_object_mut().unwrap().remove(*k);
            });
            assert_eq!(gone, value, "{shader} {k} left out");
            assert_eq!(
                need(&|p| p["m_Floats"][*k] = json!(null)),
                value,
                "{shader} {k} null"
            );
        }
        for k in reads.2.iter() {
            let bad = need(&|p| p["m_Colors"][*k]["a"] = json!("nan"));
            assert_eq!(bad, value, "{shader} {k}.a");
        }
        for k in reads.3.iter() {
            let gone = need(&|p| {
                p["m_TexEnvs"][*k]
                    .as_object_mut()
                    .unwrap()
                    .remove("m_Scale");
            });
            assert_eq!(gone, value, "{shader} {k} scale left out");
        }
    }
}

#[test]
fn a_bound_alpha8_texture_refuses_the_port_because_the_program_adds_no_sample_offset() {
    setup();
    let mut o = objects();
    let mut alpha8 = neutral_texture();
    alpha8.1["m_TextureFormat"] = json!(1);
    o.insert(900, alpha8);
    assert_eq!(particle_material_need(&o, 1), Some("uiTextureFormat"));
    o.get_mut(&900).unwrap().1["m_TextureFormat"] = json!(4);
    assert_eq!(particle_material_need(&o, 1), None);
}

/// An AdvanceUnityBlend material as the staged ambient-light materials are: `_SrcFactor` OneMinusDstColor, `_DstFactor` One, `_Opp` Add, a white `_Color`, `_MainTex` on `main`.
fn advance(main: i64) -> (i32, Value) {
    let (c, mut m) = material(ADV, main, 5.0, 10.0);
    for (k, v) in [("_SrcFactor", 4.0), ("_DstFactor", 1.0), ("_Opp", 0.0)] {
        m["m_SavedProperties"]["m_Floats"][k] = json!(v);
    }
    (c, m)
}

#[test]
fn an_advance_unity_blend_material_is_ported_on_one_minus_dst_colour_one_with_add_an_untiled_map_and_no_keyword()
 {
    setup();
    let mut o = objects();
    o.insert(20, advance(900));
    o.insert(21, advance(0));
    assert_eq!(particle_material_need(&o, 20), None, "bound _MainTex");
    assert_eq!(
        particle_material_need(&o, 21),
        None,
        "_MainTex unbound on its white default"
    );
    let set = |o: &mut Objects, pid: i64, f: &dyn Fn(&mut Value)| {
        let mut m = advance(900);
        f(&mut m.1["m_SavedProperties"]);
        o.insert(pid, m);
        particle_material_need(o, pid)
    };
    for (src, dst) in [(5.0, 10.0), (5.0, 1.0), (1.0, 1.0), (4.0, 10.0), (0.0, 1.0)] {
        let got = set(&mut o, 22, &|p| {
            p["m_Floats"]["_SrcFactor"] = json!(src);
            p["m_Floats"]["_DstFactor"] = json!(dst);
        });
        assert_eq!(
            got,
            Some("uiHeadProgram"),
            "[{src}, {dst}] is not the one blend the port draws"
        );
    }
    for op in [1.0, 2.0, 3.0, 4.0] {
        let got = set(&mut o, 23, &|p| p["m_Floats"]["_Opp"] = json!(op));
        assert_eq!(got, Some("uiMaterialState"), "_Opp {op}");
    }
    assert_eq!(
        set(&mut o, 24, &|p| {
            p["m_Floats"].as_object_mut().unwrap().remove("_Opp");
        }),
        Some("uiMaterialValue"),
        "_Opp left out"
    );
    assert_eq!(
        set(
            &mut o,
            25,
            &|p| p["m_TexEnvs"]["_MainTex"]["m_Scale"]["x"] = json!(2.0)
        ),
        Some("uiMaterialState"),
        "tiled"
    );
    assert_eq!(
        set(
            &mut o,
            26,
            &|p| p["m_TexEnvs"]["_MainTex"]["m_Offset"]["y"] = json!(0.25)
        ),
        Some("uiMaterialState"),
        "offset"
    );
    assert_eq!(
        set(&mut o, 27, &|p| p["m_Colors"]["_Color"]["a"] = Value::Null),
        Some("uiMaterialValue"),
        "_Color"
    );
    assert_eq!(
        set(&mut o, 28, &|p| p["m_Floats"]["_ColorMask"] = json!(14.0)),
        Some("uiMaterialState"),
        "colour mask"
    );
    for kw in ["UNITY_UI_ALPHACLIP", "UNITY_UI_CLIP_RECT"] {
        let mut m = advance(900);
        m.1["m_ValidKeywords"] = json!([kw]);
        o.insert(29, m);
        assert_eq!(
            particle_material_need(&o, 29),
            Some("uiMaterialState"),
            "{kw}: only the plain variant is ported"
        );
    }
    let reads = PROGRAM_READS.iter().find(|r| r.0 == ADV).unwrap();
    assert_eq!(reads.1, &["_Opp"]);
    assert_eq!(reads.2, &["_Color"]);
    assert_eq!(reads.3, &["_MainTex"]);
}

#[test]
fn an_advance_unity_blend_system_under_a_rect_mask_is_held_as_a_clipped_one_and_ports_in_the_open()
{
    setup();
    let mut o = objects();
    o.insert(20, advance(0));
    o.insert(118, (199, json!({ "m_GameObject": { "m_PathID": 18 }, "m_Materials": [{ "m_FileID": 0, "m_PathID": 20 }] })));
    let renderer_of: HashMap<i64, i64> = [(18, 118)].into_iter().collect();
    let got = vec![data(18)];
    let fresh = || json!({ "textures": ["tex/art.png"], "textureWrap": [0], "textureSampler": [[1, 0, 0]], "textureCount": 1, "systems": [sys(0, Value::Null, [1, 1])] });
    let dir = std::env::temp_dir().join(format!("ui_particle_advance_{}", std::process::id()));
    let (owners, local) = (HashMap::new(), HashMap::new());
    let (keyed, moved) = (HashSet::new(), HashSet::new());
    let clipping: HashSet<String> = [ADV.to_string()].into_iter().collect();
    let open = UiParticleFrame {
        clip_shaders: None,
        gravity_world: true,
        world_follow: false,
        owners: &owners,
        local_pos: &local,
        ported_material: Some(particle_material_ported),
        planar: true,
        depth_keyed: &keyed,
        depth_moved: &moved,
    };
    let masked = UiParticleFrame {
        clip_shaders: Some(&clipping),
        ..open
    };
    let has = |s: &Value, n: &str| {
        s["storyNeeds"]
            .as_array()
            .is_some_and(|l| l.iter().any(|m| m == n))
    };
    let mut meta = fresh();
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &open, &dir);
    assert_eq!(meta["systems"][0]["uiMaterial"], 20);
    assert!(meta["systems"][0]["storyNeeds"].is_null());
    let mut meta = fresh();
    port_off_main_systems(&mut meta, &got, &renderer_of, &o, &masked, &dir);
    assert!(
        meta["systems"][0].get("uiMaterial").is_none() && has(&meta["systems"][0], "uiClipRamp")
    );
    let _ = std::fs::remove_dir_all(&dir);
}
