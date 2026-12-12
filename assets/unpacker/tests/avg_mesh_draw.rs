use std::collections::HashMap;
use std::path::Path;

use serde_json::{Value, json};
use unpacker::export::avg_mesh::{
    AnimSummary, CLIP_BINDING_NEED, CLIP_EVENT_NEED, CLIP_PPTR_NEED, CTRL_OVERRIDE_NEED,
    LEGACY_ANIMATION_NEED, MESH_MATERIAL_NEED, ROOT_TRACK_NEED, SORTING_LAYER_NEED,
    TRAIL_MATERIAL_TRACK_NEED, export_anim, export_anim_with_systems, hold_trail_material_tracks,
    mesh_material_hold, mesh_program_of,
};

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

fn node(objects: &mut Objects, go: i64, tf: i64, father: i64, name: &str) {
    objects.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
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

const COLOURS: [&str; 3] = ["_TintColor", "_MainColor", "_UVTween"];

/// A material on `shader` carrying every value its program reads: colours at 0.5, floats at 0.25, toggles off.
fn full_material(shader: &str) -> Value {
    let values = mesh_program_of(shader).map_or(&[][..], |p| p.values);
    let mut floats = serde_json::Map::new();
    let mut colors = serde_json::Map::new();
    for k in values {
        if COLOURS.contains(k) {
            colors.insert(
                (*k).to_string(),
                json!({ "r": 0.5, "g": 0.5, "b": 0.5, "a": 0.5 }),
            );
        } else {
            floats.insert(
                (*k).to_string(),
                json!(if k.starts_with("_Toggle") { 0.0 } else { 0.25 }),
            );
        }
    }
    json!({
        "m_Name": "mat",
        "_shaderName": shader,
        "m_SavedProperties": {
            "m_TexEnvs": { "_MainTex": { "m_Texture": pptr(0), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } } },
            "m_Floats": floats,
            "m_Colors": colors,
        },
    })
}

/// A root, a child quad drawn with `full_material(shader)` (object 10), and an Animator on the root playing one clip (object 20) with no bindings.
fn prefab(shader: &str) -> Objects {
    let mut o = Objects::new();
    node(&mut o, 1, 2, 0, "root");
    node(&mut o, 3, 4, 2, "child");
    o.insert(10, (21, full_material(shader)));
    o.insert(
        11,
        (
            23,
            json!({ "m_GameObject": pptr(3), "m_Materials": [pptr(10)], "m_Enabled": true }),
        ),
    );
    o.insert(
        12,
        (
            33,
            json!({ "m_GameObject": pptr(3), "m_Mesh": { "m_FileID": 4, "m_PathID": 10210 } }),
        ),
    );
    o.insert(
        20,
        (
            74,
            json!({
                "m_Name": "clip",
                "m_MuscleClip": {
                    "m_StopTime": 1.0,
                    "m_LoopTime": false,
                    "m_Clip": { "data": { "m_StreamedClip": { "data": [] }, "m_DenseClip": { "m_CurveCount": 0, "data": [] }, "m_ConstantClip": { "data": [] } } },
                },
                "m_ClipBindingConstant": { "genericBindings": [] },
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
                "m_TOS": {},
                "m_Controller": {
                    "m_StateMachineArray": [{ "data": {
                        "m_DefaultState": 0,
                        "m_AnyStateTransitionConstantArray": [],
                        "m_StateConstantArray": [{ "data": {
                            "m_NameID": 0, "m_Loop": false, "m_Speed": 1.0,
                            "m_BlendTreeConstantArray": [{ "data": { "m_NodeArray": [{ "data": { "m_ClipID": 0 } }] } }],
                            "m_TransitionConstantArray": [],
                        } }],
                    } }],
                    "m_Values": { "data": { "m_ValueArray": [] } },
                },
            }),
        ),
    );
    o.insert(
        22,
        (
            95,
            json!({ "m_GameObject": pptr(1), "m_Controller": pptr(21), "m_Enabled": true }),
        ),
    );
    o
}

fn anim(o: &Objects) -> (Value, AnimSummary) {
    let (a, s) = export_anim(
        o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
    );
    (a.expect("anim block"), s)
}

fn mat(o: &mut Objects) -> &mut Value {
    &mut o.get_mut(&10).expect("material").1
}

fn held(o: &Objects) -> Value {
    anim(o).0["meshes"][0]["held"].clone()
}

/// A clip binding on the root's clip, with one constant curve per component it takes.
fn bind(o: &mut Objects, binding: Value, values: &[f64]) {
    let clip = &mut o.get_mut(&20).expect("clip").1;
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .push(binding);
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"]
        .as_array_mut()
        .unwrap()
        .extend(values.iter().map(|v| json!(v)));
}

fn ctrl(o: &mut Objects) -> &mut Value {
    &mut o.get_mut(&21).expect("controller").1
}

fn animator_held(o: &Objects) -> Value {
    anim(o).0["animators"][0]["held"].clone()
}

#[test]
fn each_shader_names_the_program_the_stage_ports_and_l2d_spellings_only_where_their_text_is_the_same()
 {
    let name = |s: &str| mesh_program_of(s).map(|p| p.name);
    for (shader, program) in [
        ("Torappu/Particles/Additive", Some("plain")),
        ("Torappu/Particles-L2D/AlphaBlend", Some("plain")),
        ("Torappu/Particles/Dissolve/Dissolve AB", Some("dissolve")),
        (
            "Torappu/Particles-L2D/Dissolve/Dissolve Add",
            Some("dissolve"),
        ),
        (
            "Torappu/Particles/Dissolve/Dissolve AB Double",
            Some("dissolveDouble"),
        ),
        (
            "Torappu/Particles/Dissolve/Dissolve Add Double",
            Some("dissolveDouble"),
        ),
        (
            "Torappu/Particles-L2D/Dissolve/Dissolve Add UVTween",
            Some("dissolveTween"),
        ),
        (
            "Torappu/Particles/Dissolve/Dissolve(CustomData)",
            Some("dissolveCd"),
        ),
        ("Torappu/Particles-L2D/Dissolve/Dissolve(CustomData)", None),
        ("Torappu/Particles/Ram/Disturb(CustomData)", Some("ram")),
        ("Torappu/Particles-L2D/Ram/Disturb(CustomData)", None),
        ("Torappu/UI/Ram/Disturb(CustomData)", Some("ramUi")),
        (
            "Torappu/Particles/Disturb/Disturb(CustomData)",
            Some("disturb"),
        ),
        ("Torappu/Particles-L2D/Disturb/Disturb(CustomData)", None),
        ("Torappu/Particles/Disturb/Disturb Anchor", Some("anchor")),
        (
            "Torappu/Particles-L2D/Disturb/Disturb Anchor (AlphaBlend)",
            Some("anchor"),
        ),
        ("Torappu/Particles/Disturb/Disturb Origin", Some("origin")),
        ("Torappu/Particles/Disturb/Disturb GrabPass", Some("grab")),
        (
            "Torappu/Particles/Disturb/Disturb GrabPassOnce",
            Some("grab"),
        ),
        (
            "Torappu/Particles-L2D/Disturb/Disturb GrabPass",
            Some("grab"),
        ),
        ("Torappu/Particles/Disturb/Disturb Unlisted", None),
        (
            "Torappu/Particles/Dissolve/Dissolve AB (VertexColor Major)",
            None,
        ),
    ] {
        assert_eq!(name(shader), program, "{shader}");
    }
    let (a, s) = anim(&prefab(
        "Torappu/Particles-L2D/Dissolve/Dissolve(CustomData)",
    ));
    assert_eq!(a["meshes"], json!([]));
    assert_eq!(s.skipped_shaders.len(), 1);
}

#[test]
fn a_drawn_mesh_carries_its_program_and_a_complete_material_holds_nothing() {
    for shader in [
        "Torappu/Particles/Additive",
        "Torappu/Particles/Dissolve/Dissolve AB Double",
        "Torappu/Particles/Dissolve/Dissolve Add UVTween",
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "Torappu/Particles/Ram/Disturb(CustomData)",
        "Torappu/UI/Ram/Disturb(CustomData)",
        "Torappu/Particles/Disturb/Disturb(CustomData)",
        "Torappu/Particles/Disturb/Disturb Anchor",
        "Torappu/Particles/Disturb/Disturb Origin",
    ] {
        let mut o = prefab(shader);
        mat(&mut o)["m_SavedProperties"]["m_Floats"]["_DstBlend"] = json!(10.0);
        mat(&mut o)["m_SavedProperties"]["m_Floats"]["_SrcBlend"] = json!(5.0);
        let (a, _) = anim(&o);
        let m = &a["meshes"][0];
        assert_eq!(
            m["program"],
            json!(mesh_program_of(shader).unwrap().name),
            "{shader}"
        );
        assert!(m["held"].is_null(), "{shader}: {}", m["held"]);
    }
}

#[test]
fn a_read_value_left_out_or_held_as_no_number_holds_the_mesh_and_an_unread_one_does_not() {
    let shader = "Torappu/Particles/Ram/Disturb(CustomData)";
    type Edit = (&'static str, fn(&mut Value));
    let edits: [Edit; 6] = [
        ("absent float", |m| {
            m["m_SavedProperties"]["m_Floats"]
                .as_object_mut()
                .unwrap()
                .remove("_RamTexChannel");
        }),
        ("null float", |m| {
            m["m_SavedProperties"]["m_Floats"]["_Opacity"] = Value::Null
        }),
        ("nan float", |m| {
            m["m_SavedProperties"]["m_Floats"]["_Amount"] = json!("nan")
        }),
        ("absent colour", |m| {
            m["m_SavedProperties"]["m_Colors"]
                .as_object_mut()
                .unwrap()
                .remove("_MainColor");
        }),
        ("colour channel", |m| {
            m["m_SavedProperties"]["m_Colors"]["_MainColor"]["a"] = json!("inf")
        }),
        ("tiling", |m| {
            m["m_SavedProperties"]["m_TexEnvs"]["_MainTex"]["m_Scale"]["y"] = Value::Null
        }),
    ];
    for (what, edit) in edits {
        let mut m = full_material(shader);
        edit(&mut m);
        assert_eq!(
            mesh_material_hold(&m, &mesh_program_of(shader).unwrap()),
            Some("materialValue"),
            "{what}"
        );
    }
    let mut m = full_material(shader);
    m["m_SavedProperties"]["m_Floats"]["_CameraFadeParams"] = Value::Null;
    m["m_SavedProperties"]["m_TexEnvs"]["_NoiseTex"] = json!({ "m_Texture": pptr(0) });
    assert_eq!(
        mesh_material_hold(&m, &mesh_program_of(shader).unwrap()),
        None
    );
    let mut o = prefab(shader);
    mat(&mut o)["m_SavedProperties"]["m_Floats"]
        .as_object_mut()
        .unwrap()
        .remove("_Opacity");
    assert_eq!(held(&o), json!("materialValue"));
}

#[test]
fn a_keyword_beside_the_ported_variant_holds_the_mesh_and_the_anchor_weight_does_not() {
    let anchor = "Torappu/Particles/Disturb/Disturb Anchor";
    let mut m = full_material(anchor);
    m["m_ValidKeywords"] = json!(["_WEIGHT_ON"]);
    assert_eq!(
        mesh_material_hold(&m, &mesh_program_of(anchor).unwrap()),
        None
    );
    for (shader, kw) in [
        (anchor, "_HGCUSTOMVERTEXSTREAM_ON"),
        (
            "Torappu/Particles/Ram/Disturb(CustomData)",
            "_HGCUSTOMVERTEXSTREAM_ON",
        ),
        ("Torappu/Particles/AlphaBlend", "HG_SPRITE_SHEET"),
        ("Torappu/UI/Ram/Disturb(CustomData)", "UNITY_UI_CLIP_RECT"),
    ] {
        let mut m = full_material(shader);
        m["m_ValidKeywords"] = json!([kw]);
        assert_eq!(
            mesh_material_hold(&m, &mesh_program_of(shader).unwrap()),
            Some("materialVariant"),
            "{shader} {kw}"
        );
    }
}

#[test]
fn the_anchor_toggles_are_whole_numbers_and_gate_the_values_they_switch() {
    let anchor = "Torappu/Particles/Disturb/Disturb Anchor";
    let p = mesh_program_of(anchor).unwrap();
    let with = |t2: f64, td: f64, more: &[&str]| {
        let mut m = full_material(anchor);
        m["m_SavedProperties"]["m_Floats"]["_ToggleUseDisturb2"] = json!(t2);
        m["m_SavedProperties"]["m_Floats"]["_ToggleUseDissolve"] = json!(td);
        for k in more {
            m["m_SavedProperties"]["m_Floats"][*k] = json!(0.25);
        }
        mesh_material_hold(&m, &p)
    };
    assert_eq!(
        with(0.0, 0.0, &[]),
        None,
        "nothing switched on reads nothing more"
    );
    assert_eq!(
        with(1.0, 0.0, &[]),
        Some("materialValue"),
        "the second disturb map's values are read"
    );
    assert_eq!(
        with(
            1.0,
            0.0,
            &[
                "_AnchorU_02",
                "_AnchorV_02",
                "_IntensityU_02",
                "_IntensityV_02"
            ]
        ),
        None
    );
    assert_eq!(
        with(0.0, 1.0, &[]),
        Some("materialValue"),
        "the dissolve's values are read"
    );
    assert_eq!(with(0.0, -1.0, &["_Amount", "_BorderWidth"]), None);
    assert_eq!(
        with(0.5, 0.0, &[]),
        Some("materialValue"),
        "a toggle that is not a whole number"
    );
    assert_eq!(
        with(0.0, 0.25, &["_Amount", "_BorderWidth"]),
        Some("materialValue")
    );
    let mut o = prefab(anchor);
    mat(&mut o)["m_SavedProperties"]["m_Floats"]["_ToggleUseDisturb2"] = json!(2.0);
    for k in [
        "_AnchorU_02",
        "_AnchorV_02",
        "_IntensityU_02",
        "_IntensityV_02",
    ] {
        mat(&mut o)["m_SavedProperties"]["m_Floats"][k] = json!(0.25);
    }
    let (a, _) = anim(&o);
    assert_eq!(a["meshes"][0]["mat"]["anchor2"], json!([0.25, 0.25]));
}

#[test]
fn a_bound_alpha_texture_holds_the_mesh_and_the_ui_ram_pass_must_write_every_channel_untested() {
    let plain = "Torappu/Particles/Additive";
    let mut m = full_material(plain);
    m["m_SavedProperties"]["m_TexEnvs"]["_AlphaTex"] = json!({ "m_Texture": pptr(55) });
    assert_eq!(
        mesh_material_hold(&m, &mesh_program_of(plain).unwrap()),
        Some("alphaTex")
    );
    m["m_SavedProperties"]["m_TexEnvs"]["_AlphaTex"] = json!({ "m_Texture": pptr(0) });
    assert_eq!(
        mesh_material_hold(&m, &mesh_program_of(plain).unwrap()),
        None
    );
    let ui = "Torappu/UI/Ram/Disturb(CustomData)";
    for (k, v, hold) in [
        ("_ColorMask", 15.0, None),
        ("_ColorMask", 14.0, Some("meshPassState")),
        ("_StencilComp", 8.0, None),
        ("_StencilComp", 3.0, Some("meshPassState")),
        ("_StencilOp", 2.0, Some("meshPassState")),
    ] {
        let mut m = full_material(ui);
        m["m_SavedProperties"]["m_Floats"][k] = json!(v);
        assert_eq!(
            mesh_material_hold(&m, &mesh_program_of(ui).unwrap()),
            hold,
            "{k} {v}"
        );
    }
    let mut m = full_material(plain);
    m["m_SavedProperties"]["m_Floats"]["_ColorMask"] = json!(0.0);
    assert_eq!(
        mesh_material_hold(&m, &mesh_program_of(plain).unwrap()),
        None,
        "only the UI program's pass reads the mask"
    );
}

#[test]
fn a_blend_the_stage_has_no_mode_for_or_a_sorting_layer_holds_the_mesh() {
    let anchor = "Torappu/Particles/Disturb/Disturb Anchor";
    for (src, dst, hold) in [
        (5.0, 10.0, Value::Null),
        (1.0, 10.0, Value::Null),
        (1.0, 1.0, Value::Null),
        (1.0, 0.0, json!("blendFactors")),
        (2.0, 1.0, json!("blendFactors")),
    ] {
        let mut o = prefab(anchor);
        mat(&mut o)["m_SavedProperties"]["m_Floats"]["_SrcBlend"] = json!(src);
        mat(&mut o)["m_SavedProperties"]["m_Floats"]["_DstBlend"] = json!(dst);
        assert_eq!(held(&o), hold, "{src} {dst}");
    }
    let mut o = prefab("Torappu/Particles/Additive");
    o.get_mut(&11).unwrap().1["m_SortingLayerID"] = json!(-1_234_567);
    assert_eq!(held(&o), json!(SORTING_LAYER_NEED));
    o.get_mut(&11).unwrap().1["m_SortingLayerID"] = json!(0);
    assert!(held(&o).is_null());
}

fn textured(settings: Value, mips: i64, slot: &str, shader: &str) -> Value {
    let mut o = prefab(shader);
    o.insert(
        77,
        (28, json!({ "m_Name": "t", "m_Width": 1, "m_Height": 1, "m_MipCount": mips, "_decodedRGBA": "/////w==", "m_TextureSettings": settings })),
    );
    mat(&mut o)["m_SavedProperties"]["m_TexEnvs"][slot] = json!({ "m_Texture": pptr(77), "m_Scale": { "x": 1.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
    let out = std::env::temp_dir().join(format!("avg_mesh_draw_{}_{slot}", std::process::id()));
    let (a, _) = export_anim(&o, &HashMap::new(), &[1], true, &out.join("t"), &out, 0);
    let _ = std::fs::remove_dir_all(&out);
    a.expect("anim block")["meshes"][0]["held"].clone()
}

#[test]
fn a_texture_the_stage_cannot_sample_as_the_client_does_holds_the_mesh() {
    let plain = "Torappu/Particles/Additive";
    let dissolve = "Torappu/Particles/Dissolve/Dissolve Add";
    let s = |filter: i64, aniso: i64, u: i64, v: i64| json!({ "m_FilterMode": filter, "m_Aniso": aniso, "m_WrapU": u, "m_WrapV": v });
    assert!(textured(s(1, 1, 0, 0), 1, "_MainTex", plain).is_null());
    assert!(
        textured(s(2, 0, 2, 2), 1, "_MainTex", plain).is_null(),
        "trilinear over one mip, mirror"
    );
    assert!(
        textured(s(1, 1, 0, 1), 1, "_MainTex", plain).is_null(),
        "a main texture repeating U and clamping V"
    );
    assert_eq!(
        textured(s(1, 1, 0, 0), 4, "_MainTex", plain),
        json!("textureMips")
    );
    assert_eq!(
        textured(s(1, 4, 0, 0), 1, "_MainTex", plain),
        json!("textureAniso")
    );
    assert_eq!(
        textured(s(0, 1, 0, 0), 1, "_MainTex", plain),
        json!("textureFilter")
    );
    assert_eq!(
        textured(s(1, 1, 3, 3), 1, "_MainTex", plain),
        json!("textureWrap")
    );
    assert_eq!(
        textured(s(1, 1, 1, 0), 1, "_MainTex", plain),
        json!("wrapAxes")
    );
    assert_eq!(
        textured(s(1, 1, 0, 1), 1, "_DissolveTex", dissolve),
        json!("wrapAxes")
    );
}

#[test]
fn a_material_listed_again_past_the_one_submesh_draws_again_and_any_other_extra_is_held() {
    let shader = "Torappu/Particles/AlphaBlend";
    let listed = |mats: Value| {
        let mut o = prefab(shader);
        o.insert(13, (21, full_material(shader)));
        o.get_mut(&11).unwrap().1["m_Materials"] = mats;
        let m = anim(&o).0["meshes"][0].clone();
        (m["extraDraws"].clone(), m["held"].clone())
    };
    assert_eq!(listed(json!([pptr(10)])), (Value::Null, Value::Null));
    assert_eq!(listed(json!([pptr(10), pptr(10)])), (json!(1), Value::Null));
    assert_eq!(
        listed(json!([pptr(10), pptr(10), pptr(10)])),
        (json!(2), Value::Null)
    );
    assert_eq!(
        listed(json!([pptr(10), pptr(13)])),
        (Value::Null, json!("extraMaterial"))
    );
    assert_eq!(
        listed(json!([pptr(10), pptr(0)])),
        (Value::Null, json!("extraMaterial"))
    );
}

#[test]
fn a_bundle_mesh_of_another_submesh_count_or_topology_is_held() {
    let shader = "Torappu/Particles/Additive";
    let with = |subs: Value| {
        let mut o = prefab(shader);
        o.insert(
            40,
            (
                43,
                json!({
                    "m_VertexData": { "m_VertexCount": 0, "m_Channels": [], "m_DataSize": "" },
                    "m_IndexBuffer": [], "m_IndexFormat": 0, "m_SubMeshes": subs,
                }),
            ),
        );
        o.get_mut(&12).unwrap().1["m_Mesh"] = pptr(40);
        held(&o)
    };
    let tri = json!({ "topology": 0, "firstByte": 0, "indexCount": 0, "baseVertex": 0 });
    let lines = json!({ "topology": 3, "firstByte": 0, "indexCount": 0, "baseVertex": 0 });
    assert_eq!(
        with(json!([tri.clone(), tri.clone()])),
        json!("meshSubmeshes")
    );
    assert_eq!(with(json!([lines])), json!("meshSubmeshes"));
    assert_ne!(with(json!([tri])), json!("meshSubmeshes"));
}

#[test]
fn a_renderer_whose_first_material_is_missing_is_held_by_name_and_one_listing_none_draws_nothing_silently()
 {
    let mut o = prefab("Torappu/Particles/Additive");
    o.get_mut(&11).unwrap().1["m_Materials"] = json!([pptr(555)]);
    let (a, s) = anim(&o);
    assert_eq!(a["meshes"], json!([]));
    assert_eq!(
        a["held"],
        json!([{ "node": 1, "name": "child", "class": "MeshRenderer", "need": MESH_MATERIAL_NEED }])
    );
    assert_eq!(s.held_renderers, vec!["child".to_string()]);
    o.get_mut(&11).unwrap().1["m_Materials"] = json!([]);
    let (a, _) = anim(&o);
    assert!(a.get("held").is_none());
    assert_eq!(a["meshes"], json!([]));
}

fn scroller(o: &mut Objects, fields: Value) {
    let mut v = json!({ "m_GameObject": pptr(3), "m_Enabled": 1, "m_Script": pptr(1_369_540_917_083_035_942),
        "tweenRepeat": 1, "tweenAnmTime": 1.0, "keepInitOffset": 1, "useSharedMaterial": 0, "xspeed": 0.0, "yspeed": 0.0,
        "useSecondMap": 0, "secondMapName": "_DissolveTex", "secondXSpeed": 0.0, "secondYSpeed": 0.0, "extraMapSettings": [] });
    for (k, x) in fields.as_object().unwrap() {
        v[k] = x.clone();
    }
    o.insert(60, (114, v));
}

fn bound_dissolve() -> Objects {
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve Add");
    for k in ["_MainTex", "_DissolveTex"] {
        mat(&mut o)["m_SavedProperties"]["m_TexEnvs"][k] = json!({ "m_Texture": pptr(77), "m_Scale": { "x": 2.0, "y": 1.0 }, "m_Offset": { "x": 0.25, "y": 0.5 } });
    }
    o
}

#[test]
fn a_scroll_behaviour_on_the_mesh_names_each_offset_it_moves() {
    let mut o = bound_dissolve();
    scroller(
        &mut o,
        json!({ "yspeed": 0.15, "useSecondMap": 1, "secondYSpeed": -0.007 }),
    );
    let m = anim(&o).0["meshes"][0].clone();
    assert!(m["held"].is_null());
    assert_eq!(
        m["scroll"],
        json!([
            { "key": "mainST", "speed": [0.0, 0.15], "fract": true, "keep": true, "stopAfter": null },
            { "key": "dissST", "speed": [0.0, -0.007], "fract": true, "keep": true, "stopAfter": null },
        ])
    );
    scroller(
        &mut o,
        json!({ "m_Script": pptr(568_963_171_123_803_239), "protectMainUV": 0, "protectSecondUV": 1, "xspeed": 0.5, "useSecondMap": 1, "secondXSpeed": 0.2, "tweenRepeat": Value::Null }),
    );
    let m = anim(&o).0["meshes"][0].clone();
    assert_eq!(m["scroll"][0]["fract"], json!(false));
    assert_eq!(m["scroll"][1]["fract"], json!(true));
    scroller(
        &mut o,
        json!({ "tweenRepeat": 0, "tweenAnmTime": 2.5, "yspeed": 0.1, "keepInitOffset": 0 }),
    );
    let m = anim(&o).0["meshes"][0].clone();
    assert_eq!(
        m["scroll"],
        json!([{ "key": "mainST", "speed": [0.0, 0.1], "fract": false, "keep": false, "stopAfter": 2.5 }])
    );
    scroller(
        &mut o,
        json!({ "useSecondMap": 1, "secondMapName": "_DisturbTex", "secondXSpeed": 0.3 }),
    );
    assert!(
        anim(&o).0["meshes"][0].get("scroll").is_none(),
        "a map the program does not read moves nothing it draws"
    );
}

#[test]
fn a_scroll_on_the_one_renderer_of_a_kept_shared_material_is_marked_shared() {
    let mut o = bound_dissolve();
    scroller(
        &mut o,
        json!({ "useSharedMaterial": 1, "yspeed": -0.01, "useSecondMap": 1, "secondYSpeed": 0.01 }),
    );
    let m = anim(&o).0["meshes"][0].clone();
    assert!(m["held"].is_null());
    assert_eq!(
        m["scroll"],
        json!([
            { "key": "mainST", "speed": [0.0, -0.01], "fract": true, "keep": true, "stopAfter": null, "shared": true },
            { "key": "dissST", "speed": [0.0, 0.01], "fract": true, "keep": true, "stopAfter": null, "shared": true },
        ])
    );
    scroller(
        &mut o,
        json!({ "m_Script": pptr(568_963_171_123_803_239), "useSharedMaterial": 1, "protectMainUV": 0, "yspeed": 0.65, "tweenRepeat": Value::Null }),
    );
    assert_eq!(
        anim(&o).0["meshes"][0]["scroll"],
        json!([{ "key": "mainST", "speed": [0.0, 0.65], "fract": false, "keep": true, "stopAfter": null, "shared": true }])
    );
    scroller(&mut o, json!({ "yspeed": 0.2 }));
    assert!(
        anim(&o).0["meshes"][0]["scroll"][0].get("shared").is_none(),
        "an own copy is not marked"
    );
}

#[test]
fn a_scroll_behaviour_the_stage_does_not_advance_holds_the_mesh() {
    type Case = (&'static str, fn(&mut Objects));
    let cases: [Case; 11] = [
        ("shared material started from 0", |o| {
            scroller(
                o,
                json!({ "yspeed": 0.2, "useSharedMaterial": 1, "keepInitOffset": 0 }),
            )
        }),
        ("shared material another renderer draws", |o| {
            scroller(o, json!({ "yspeed": 0.2, "useSharedMaterial": 1 }));
            node(o, 5, 6, 2, "twin");
            o.insert(
                13,
                (
                    23,
                    json!({ "m_GameObject": pptr(5), "m_Materials": [pptr(10)], "m_Enabled": true }),
                ),
            );
        }),
        ("shared switch unread", |o| {
            scroller(o, json!({ "yspeed": 0.2, "useSharedMaterial": 2 }))
        }),
        ("shared keep unread", |o| {
            scroller(
                o,
                json!({ "yspeed": 0.2, "useSharedMaterial": 1, "keepInitOffset": "yes" }),
            )
        }),
        ("extra maps", |o| {
            scroller(o, json!({ "yspeed": 0.2, "extraMapSettings": [{}] }))
        }),
        ("main texture as second map", |o| {
            scroller(
                o,
                json!({ "useSecondMap": 1, "secondMapName": "_MainTex", "secondXSpeed": 0.2 }),
            )
        }),
        ("inactive parent", |o| {
            scroller(o, json!({ "yspeed": 0.2 }));
            o.get_mut(&1).unwrap().1["m_IsActive"] = json!(false);
        }),
        ("delay activator", |o| {
            scroller(o, json!({ "yspeed": 0.2 }));
            o.insert(
                61,
                (114, json!({ "m_GameObject": pptr(1), "_delayTime": 0.0 })),
            );
        }),
        ("two movers", |o| {
            scroller(o, json!({ "yspeed": 0.2 }));
            let twin = o[&60].1.clone();
            o.insert(62, (114, twin));
        }),
        ("unknown script", |o| {
            scroller(
                o,
                json!({ "m_Script": pptr(9), "useSecondMap": 1, "secondXSpeed": 0.2 }),
            )
        }),
        ("drawn again", |o| {
            scroller(o, json!({ "yspeed": 0.2 }));
            o.get_mut(&11).unwrap().1["m_Materials"] = json!([pptr(10), pptr(10)]);
        }),
    ];
    for (what, edit) in cases {
        let mut o = bound_dissolve();
        edit(&mut o);
        let m = anim(&o).0["meshes"][0].clone();
        assert_eq!(m["held"], json!("uvScrollScript"), "{what}");
        assert!(m.get("scroll").is_none(), "{what}");
    }
}

#[test]
fn a_clip_writing_the_scrolled_tiling_or_switching_the_mesh_takes_the_scroll_back_to_a_hold() {
    let child = i64::from(crc32(b"child"));
    for (attr, typ, custom) in [
        (
            i64::from(crc32(b"_MainTex_ST") & 0x0FFF_FFFF) | (2 << 28),
            23,
            22,
        ),
        (i64::from(crc32(b"m_IsActive")), 1, 0),
    ] {
        let mut o = bound_dissolve();
        scroller(&mut o, json!({ "yspeed": 0.2 }));
        bind(
            &mut o,
            json!({ "path": child, "attribute": attr, "typeID": typ, "customType": custom }),
            &[0.5],
        );
        let m = anim(&o).0["meshes"][0].clone();
        assert_eq!(m["held"], json!("uvScrollScript"), "{typ}");
        assert!(m.get("scroll").is_none());
    }
    let mut o = bound_dissolve();
    scroller(&mut o, json!({ "yspeed": 0.2 }));
    bind(
        &mut o,
        json!({ "path": child, "attribute": i64::from(crc32(b"_TintColor") & 0x0FFF_FFFF) | (7 << 28), "typeID": 23, "customType": 22 }),
        &[0.5],
    );
    assert!(
        anim(&o).0["meshes"][0]["held"].is_null(),
        "a clip on another property leaves the scroll drawn"
    );
}

#[test]
fn the_rotation_flag_is_on_only_under_a_switched_on_uv_rotation_behaviour_and_customdata_takes_its_dissolve_switch_as_written()
 {
    let mut o = prefab("Torappu/Particles/Disturb/Disturb(CustomData)");
    assert_eq!(anim(&o).0["meshes"][0]["mat"]["uvRotOn"], json!(false));
    o.insert(80, (114, json!({ "m_GameObject": pptr(3), "m_Script": pptr(7_163_214_010_000_414_217), "_rotateTex1": 0, "angle1": 0.0 })));
    assert_eq!(anim(&o).0["meshes"][0]["mat"]["uvRotOn"], json!(true));
    o.get_mut(&80).unwrap().1["m_Enabled"] = json!(false);
    assert_eq!(anim(&o).0["meshes"][0]["mat"]["uvRotOn"], json!(false));
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve(CustomData)");
    mat(&mut o)["m_SavedProperties"]["m_Floats"]["_UseDissolveTex"] = json!(0.25);
    assert_eq!(anim(&o).0["meshes"][0]["mat"]["useDiss"], json!(0.25));
}

#[test]
fn a_trail_takes_the_same_program_gate_as_a_mesh() {
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve AB");
    node(&mut o, 5, 6, 2, "trail");
    o.insert(
        70,
        (96, json!({
            "m_GameObject": pptr(5), "m_Enabled": true, "m_Materials": [pptr(10)], "m_Time": 1.0, "m_MinVertexDistance": 0.1,
            "m_Parameters": {
                "widthMultiplier": 1.0,
                "widthCurve": { "m_Curve": [{ "time": 0.0, "value": 1.0, "inSlope": 0.0, "outSlope": 0.0, "weightedMode": 0 }], "m_PreInfinity": 2, "m_PostInfinity": 2 },
                "colorGradient": { "key0": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 }, "key1": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 },
                    "ctime0": 0, "ctime1": 65535, "atime0": 0, "atime1": 65535, "m_Mode": 0, "m_NumColorKeys": 2, "m_NumAlphaKeys": 2 },
                "numCornerVertices": 0, "numCapVertices": 0, "alignment": 0, "textureMode": 0,
            },
        })),
    );
    let (a, _) = anim(&o);
    assert_eq!(a["meshes"][1]["program"], json!("dissolve"));
    assert!(a.get("held").is_none());
    o.get_mut(&70).unwrap().1["m_SortingLayerID"] = json!(3);
    let (a, _) = anim(&o);
    assert_eq!(
        a["held"],
        json!([{ "node": 2, "name": "trail", "class": "TrailRenderer", "need": SORTING_LAYER_NEED }])
    );
    o.get_mut(&70).unwrap().1["m_SortingLayerID"] = json!(0);
    mat(&mut o)["m_SavedProperties"]["m_Floats"]
        .as_object_mut()
        .unwrap()
        .remove("_Amount");
    let (a, _) = anim(&o);
    assert_eq!(a["meshes"].as_array().unwrap().len(), 1);
    assert_eq!(a["held"][0]["need"], json!("materialValue"));
}

/// The prefab's child drawn by a particle system whose renderer lists a trail material (object 13) as its second.
fn trail_system(trail_on: bool, trail_props: Value) -> Objects {
    let mut o = prefab("Torappu/Particles/Additive");
    let mut r = o.remove(&11).unwrap().1;
    r["m_Materials"] = json!([pptr(10), pptr(13)]);
    o.insert(11, (199, r));
    o.remove(&12);
    o.insert(13, (21, json!({ "m_Name": "trail", "_shaderName": "Torappu/Particles/Additive", "m_SavedProperties": trail_props })));
    o.insert(
        30,
        (
            198,
            json!({ "m_GameObject": pptr(3), "TrailModule": { "enabled": trail_on } }),
        ),
    );
    let tint = i64::from(crc32(b"_TintColor") & 0x0FFF_FFFF) | (7 << 28);
    bind(
        &mut o,
        json!({ "path": i64::from(crc32(b"child")), "attribute": tint, "typeID": 199, "customType": 22 }),
        &[0.25],
    );
    o
}

fn systems_anim(o: &Objects) -> AnimSummary {
    export_anim_with_systems(
        o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
        &[3, 99, 3],
    )
    .1
}

#[test]
fn a_clip_writing_a_property_the_trail_material_carries_is_named_with_its_systems_node() {
    let carries =
        json!({ "m_Colors": { "_TintColor": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 } } });
    let s = systems_anim(&trail_system(true, carries.clone()));
    assert_eq!(
        s.trail_material_targets,
        vec![("_TintColor".to_string(), 1, 3)]
    );
    assert!(
        systems_anim(&trail_system(false, carries))
            .trail_material_targets
            .is_empty(),
        "no trail module"
    );
    let other = json!({ "m_Colors": { "_MainColor": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 1.0 } } });
    assert!(
        systems_anim(&trail_system(true, other))
            .trail_material_targets
            .is_empty(),
        "the trail material does not carry it"
    );
    let as_float = json!({ "m_Floats": { "_TintColor": 1.0 } });
    assert!(
        systems_anim(&trail_system(true, as_float))
            .trail_material_targets
            .is_empty(),
        "a float of the name is not the colour"
    );
    let mut meta = json!({ "systems": [{ "name": "a" }, { "name": "b", "storyNeeds": ["stepAge"] }, { "name": "c" }] });
    hold_trail_material_tracks(&mut meta, &[3, 99, 3], &[("_TintColor".to_string(), 1, 3)]);
    assert_eq!(
        meta["systems"][0]["storyNeeds"],
        json!([TRAIL_MATERIAL_TRACK_NEED])
    );
    assert_eq!(meta["systems"][1]["storyNeeds"], json!(["stepAge"]));
    assert_eq!(
        meta["systems"][2]["storyNeeds"],
        json!([TRAIL_MATERIAL_TRACK_NEED])
    );
}

#[test]
fn a_played_clip_with_events_an_object_curve_a_root_turn_or_an_unread_binding_holds_its_animator() {
    let root = i64::from(crc32(b""));
    let child = i64::from(crc32(b"child"));
    let mut o = prefab("Torappu/Particles/Additive");
    assert!(animator_held(&o).is_null());
    o.get_mut(&20).unwrap().1["m_Events"] = json!([{ "time": 0.5, "functionName": "Hit" }]);
    assert_eq!(animator_held(&o), json!(CLIP_EVENT_NEED));
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": child, "attribute": 0, "typeID": 212, "customType": 0, "isPPtrCurve": 1 }),
        &[],
    );
    assert_eq!(animator_held(&o), json!(CLIP_PPTR_NEED));
    for (attr, n, hold) in [
        (2, 4, json!(ROOT_TRACK_NEED)),
        (4, 3, json!(ROOT_TRACK_NEED)),
        (1, 3, Value::Null),
    ] {
        let mut o = prefab("Torappu/Particles/Additive");
        bind(
            &mut o,
            json!({ "path": root, "attribute": attr, "typeID": 4, "customType": 4 }),
            &[0.0; 4][..n],
        );
        assert_eq!(animator_held(&o), hold, "{attr}");
    }
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": child, "attribute": i64::from(crc32(b"m_Layer")), "typeID": 1, "customType": 0 }),
        &[1.0],
    );
    assert_eq!(animator_held(&o), json!(CLIP_BINDING_NEED));
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": i64::from(crc32(b"gone")), "attribute": i64::from(crc32(b"m_Layer")), "typeID": 1, "customType": 0 }),
        &[1.0],
    );
    assert!(
        animator_held(&o).is_null(),
        "a path naming no node binds nothing"
    );
    let mut o = prefab("Torappu/Particles/Additive");
    o.insert(
        63,
        (
            114,
            json!({ "m_GameObject": pptr(3), "sharedProfile": pptr(0), "weight": 1.0 }),
        ),
    );
    bind(
        &mut o,
        json!({ "path": child, "attribute": i64::from(crc32(b"weight")), "typeID": 114, "customType": 0 }),
        &[0.5],
    );
    assert!(
        animator_held(&o).is_null(),
        "a post volume's weight rides beside the clips"
    );
}

#[test]
fn an_override_controller_or_a_legacy_animation_component_holds_the_prefab_by_name() {
    let mut o = prefab("Torappu/Particles/Additive");
    o.insert(
        25,
        (221, json!({ "m_Controller": pptr(21), "m_Clips": [] })),
    );
    o.get_mut(&22).unwrap().1["m_Controller"] = pptr(25);
    let a = anim(&o).0;
    assert_eq!(a["animators"][0]["held"], json!(CTRL_OVERRIDE_NEED));
    assert_eq!(a["animators"][0]["states"], json!([]));
    let mut o = prefab("Torappu/Particles/Additive");
    o.insert(
        26,
        (
            111,
            json!({ "m_GameObject": pptr(3), "m_Enabled": true, "m_Animations": [] }),
        ),
    );
    let held: Vec<Value> = anim(&o).0["animators"]
        .as_array()
        .unwrap()
        .iter()
        .map(|a| a["held"].clone())
        .collect();
    assert_eq!(held, vec![Value::Null, json!(LEGACY_ANIMATION_NEED)]);
    o.get_mut(&26).unwrap().1["m_Enabled"] = json!(false);
    assert_eq!(anim(&o).0["animators"].as_array().unwrap().len(), 1);
}

#[test]
fn a_controller_or_animator_feature_the_stage_does_not_follow_is_held_by_name() {
    let mut o = prefab("Torappu/Particles/Additive");
    ctrl(&mut o)["m_StateMachineBehaviours"] = json!([pptr(5)]);
    assert_eq!(animator_held(&o), json!("ctrlBehaviour"));
    let layer = |w2: u64, skeleton: Value| json!([{ "data": { "m_BodyMask": { "word0": 0xFFFF_FFFFu64, "word1": 0xFFFF_FFFFu64, "word2": w2 }, "m_SkeletonMask": { "data": { "m_Data": skeleton } } } }]);
    let mut o = prefab("Torappu/Particles/Additive");
    ctrl(&mut o)["m_Controller"]["m_LayerArray"] = layer(524_287, json!([]));
    assert!(
        animator_held(&o).is_null(),
        "every body part on and no skeleton mask"
    );
    ctrl(&mut o)["m_Controller"]["m_LayerArray"] = layer(1, json!([]));
    assert_eq!(animator_held(&o), json!("ctrlMask"));
    ctrl(&mut o)["m_Controller"]["m_LayerArray"] =
        layer(524_287, json!([{ "m_PathHash": 1, "m_Weight": 1.0 }]));
    assert_eq!(animator_held(&o), json!("ctrlMask"));
    let root = i64::from(crc32(b""));
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": root, "attribute": 1, "typeID": 4, "customType": 0 }),
        &[0.0, 1.0, 0.0],
    );
    assert!(animator_held(&o).is_null());
    o.get_mut(&22).unwrap().1["m_ApplyRootMotion"] = json!(true);
    assert_eq!(animator_held(&o), json!("ctrlRootMotion"));
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": root, "attribute": i64::from(crc32(b"m_IsActive")), "typeID": 1, "customType": 0 }),
        &[1.0],
    );
    assert!(animator_held(&o).is_null());
    o.get_mut(&22).unwrap().1["m_KeepAnimatorStateOnDisable"] = json!(1);
    assert_eq!(animator_held(&o), json!("ctrlKeepState"));
}

#[test]
fn a_null_material_listed_again_is_held_even_where_path_id_zero_resolves() {
    let mut o = prefab("Torappu/Particles/AlphaBlend");
    let material = o.remove(&10).expect("material");
    o.insert(0, material);
    o.get_mut(&11).unwrap().1["m_Materials"] = json!([pptr(0), pptr(0)]);
    let m = anim(&o).0["meshes"][0].clone();
    assert_eq!(m["held"], json!("extraMaterial"));
    assert!(m.get("extraDraws").is_none());
}

#[test]
fn an_unread_material_binding_rides_beside_the_clip_while_any_other_unread_binding_holds_it() {
    let child = i64::from(crc32(b"child"));
    let unread = i64::from(crc32(b"_Unread") & 0x0FFF_FFFF);
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": child, "attribute": unread, "typeID": 23, "customType": 22 }),
        &[1.0],
    );
    let (a, s) = anim(&o);
    assert!(a["animators"][0]["held"].is_null());
    assert_eq!(s.dropped_material_props, vec![format!("?{:07x}", unread)]);
    let mut o = prefab("Torappu/Particles/Additive");
    bind(
        &mut o,
        json!({ "path": child, "attribute": unread, "typeID": 23, "customType": 0 }),
        &[1.0],
    );
    assert_eq!(animator_held(&o), json!(CLIP_BINDING_NEED));
}

/// A script that moves a map the `GrabPass` program reads (`_DisturTex` as the second map) moves an offset the stage writes for no grab mesh, so the mesh is held rather than drawn still.
#[test]
fn a_scroll_behaviour_on_a_grab_mesh_holds_it_for_its_script() {
    let mut o = prefab("Torappu/Particles/Disturb/Disturb GrabPass");
    mat(&mut o)["_shaderRef"] = json!("CAB-1:-1758258675629777672");
    o.insert(77, (28, unpacker::export::particles::white_texture()));
    mat(&mut o)["m_SavedProperties"]["m_TexEnvs"]["_DisturTex"] = json!({ "m_Texture": pptr(77), "m_Scale": { "x": 3.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
    assert!(anim(&o).0["meshes"][0]["held"].is_null());
    scroller(
        &mut o,
        json!({ "useSecondMap": 1, "secondMapName": "_DisturTex", "secondYSpeed": 0.1 }),
    );
    let m = anim(&o).0["meshes"][0].clone();
    assert_eq!(m["program"], "grab");
    assert_eq!(m["held"], json!("uvScrollScript"));
    assert!(m.get("scroll").is_none());
}
