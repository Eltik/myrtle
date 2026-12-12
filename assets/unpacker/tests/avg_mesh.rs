use std::collections::HashMap;
use std::path::Path;

use serde_json::{Value, json};
use unpacker::export::avg_mesh::{
    Family, export_anim, export_anim_with_systems, grab_kind, grab_values, hierarchy,
    hold_trail_material_tracks,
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

fn node(objects: &mut Objects, go: i64, tf: i64, father: i64, name: &str, scale: f64) {
    objects.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
    objects.insert(
        tf,
        (
            4,
            json!({
                "m_GameObject": pptr(go),
                "m_Father": pptr(father),
                "m_LocalPosition": { "x": 1.0, "y": 2.0, "z": 0.0 },
                "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": 0.0, "w": 1.0 },
                "m_LocalScale": { "x": scale, "y": scale, "z": scale },
            }),
        ),
    );
}

/// A root with one child quad drawn by `shader`, an Animator on the root whose one state plays a
/// clip binding the child's `m_IsActive`, its `_TintColor.a`, and a path that names nothing.
fn prefab(shader: &str) -> Objects {
    let mut o = Objects::new();
    node(&mut o, 1, 2, 0, "root", 1.0);
    node(&mut o, 3, 4, 2, "child", 100.0);
    o.insert(
        10,
        (
            21,
            json!({
                "m_Name": "mat",
                "_shaderName": shader,
                "m_SavedProperties": {
                    "m_TexEnvs": { "_MainTex": { "m_Texture": pptr(0), "m_Scale": { "x": 1.0, "y": 0.5 }, "m_Offset": { "x": 0.0, "y": 0.25 } } },
                    "m_Floats": { "_Amount": 0.3, "_BorderWidth": 0.2, "_DstBlend": 1.0, "_MainTexChannel": 0.0 },
                    "m_Colors": { "_TintColor": { "r": 1.0, "g": 0.5, "b": 0.25, "a": 0.6 } },
                },
            }),
        ),
    );
    o.insert(11, (23, json!({ "m_GameObject": pptr(3), "m_Materials": [pptr(10)], "m_SortingOrder": 4, "m_Enabled": true })));
    o.insert(
        12,
        (
            33,
            json!({ "m_GameObject": pptr(3), "m_Mesh": { "m_FileID": 4, "m_PathID": 10210 } }),
        ),
    );
    let child = i64::from(crc32(b"child"));
    let tint_a = i64::from((7u32 << 28) | (crc32(b"_TintColor") & 0x0FFF_FFFF));
    o.insert(
        20,
        (
            74,
            json!({
                "m_Name": "clip",
                "m_MuscleClip": {
                    "m_StopTime": 0.5,
                    "m_LoopTime": false,
                    "m_Clip": { "data": { "m_StreamedClip": { "data": [] }, "m_DenseClip": { "m_CurveCount": 0, "data": [] }, "m_ConstantClip": { "data": [0.0, 0.9, 1.0] } } },
                },
                "m_ClipBindingConstant": {
                    "genericBindings": [
                        { "path": child, "attribute": i64::from(crc32(b"m_IsActive")), "typeID": 1, "customType": 0 },
                        { "path": child, "attribute": tint_a, "typeID": 23, "customType": 22 },
                        { "path": i64::from(crc32(b"gone")), "attribute": i64::from(crc32(b"m_IsActive")), "typeID": 1, "customType": 0 },
                    ],
                },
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
                "m_TOS": { "100": "start", "200": "End" },
                "m_Controller": {
                    "m_StateMachineArray": [{ "data": {
                        "m_DefaultState": 0,
                        "m_AnyStateTransitionConstantArray": [],
                        "m_StateConstantArray": [{ "data": {
                            "m_NameID": 100,
                            "m_Loop": false,
                            "m_Speed": 1.0,
                            "m_BlendTreeConstantArray": [{ "data": { "m_NodeArray": [{ "data": { "m_ClipID": 0 } }] } }],
                            "m_TransitionConstantArray": [{ "data": {
                                "m_DestinationState": 0,
                                "m_ConditionConstantArray": [{ "data": { "m_ConditionMode": 1, "m_EventID": 200, "m_EventThreshold": 0.0 } }],
                                "m_HasExitTime": false, "m_ExitTime": 0.9, "m_TransitionDuration": 0.25, "m_HasFixedDuration": true, "m_TransitionOffset": 0.0,
                            } }],
                        } }],
                    } }],
                    "m_Values": { "data": { "m_ValueArray": [{ "m_ID": 200, "m_Index": 0, "m_Type": 4 }] } },
                    "m_DefaultValues": { "data": { "m_BoolValues": [false] } },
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

fn anim(o: &Objects, root_relative: bool) -> (Value, unpacker::export::avg_mesh::AnimSummary) {
    let (a, s) = export_anim(
        o,
        &HashMap::new(),
        &[1],
        root_relative,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
    );
    (a.expect("anim block"), s)
}

#[test]
fn families_follow_the_shader_name_and_their_pass_blend() {
    assert_eq!(
        Family::of("Torappu/Particles/Dissolve/Dissolve Add"),
        Some(Family::Dissolve {
            add: true,
            double: false,
            tween: false
        })
    );
    assert_eq!(
        Family::of("Torappu/Particles/Dissolve/Dissolve AB Double"),
        Some(Family::Dissolve {
            add: false,
            double: true,
            tween: false
        })
    );
    assert_eq!(
        Family::of("Torappu/Particles/Dissolve/Dissolve AB UVTween"),
        Some(Family::Dissolve {
            add: false,
            double: false,
            tween: true
        })
    );
    assert_eq!(
        Family::of("Torappu/Particles/Dissolve/Dissolve(CustomData)"),
        Some(Family::DissolveCd)
    );
    assert_eq!(
        Family::of("Torappu/Particles-L2D/Additive"),
        Some(Family::Plain { add: true })
    );
    assert_eq!(
        Family::of("Torappu/Particles-L2D/AlphaBlend"),
        Some(Family::Plain { add: false })
    );
    assert_eq!(
        Family::of("Torappu/UI/Ram/Disturb(CustomData)"),
        Some(Family::Ram {
            weight: false,
            ui: true
        })
    );
    assert_eq!(
        Family::of("Torappu/Particles/Ram/Disturb(CustomData)"),
        Some(Family::Ram {
            weight: false,
            ui: false
        })
    );
    for shader in [
        "Torappu/Particles/Disturb/Disturb GrabPass",
        "Torappu/Particles/Disturb/Disturb GrabPassOnce",
        "Torappu/Particles-L2D/Disturb/Disturb GrabPass",
        "Torappu/Particles-L2D/Disturb/Disturb GrabPassOnce",
    ] {
        assert_eq!(Family::of(shader), Some(Family::Grab), "{shader}");
    }
    assert_eq!(
        Family::of("Torappu/Particles/Disturb/Disturb(CustomData)"),
        Some(Family::Ram {
            weight: true,
            ui: false
        })
    );
    assert_eq!(
        Family::of("Torappu/Particles/Disturb/Disturb Origin"),
        Some(Family::Anchor { origin: true })
    );
}

fn set_mat(o: &mut Objects, floats: Value, colors: Value) {
    let m = &mut o.get_mut(&10).expect("material").1;
    m["m_SavedProperties"]["m_Floats"] = floats;
    m["m_SavedProperties"]["m_Colors"] = colors;
}

#[test]
fn an_l2d_additive_mesh_is_the_plain_additive_program() {
    let (a, s) = anim(&prefab("Torappu/Particles-L2D/Additive"), true);
    let m = &a["meshes"][0];
    assert_eq!(m["family"], "plain");
    assert_eq!(m["blend"], json!([5, 1]));
    assert_eq!(m["mat"]["color"], json!([1.0, 0.5, 0.25, 0.6]));
    assert!(s.skipped_shaders.is_empty());
}

#[test]
fn an_anchor_mesh_with_the_weight_keyword_carries_its_weight_map() {
    let mut o = prefab("Torappu/Particles/Disturb/Disturb Anchor");
    let plain = anim(&o, true).0;
    assert!(plain["meshes"][0]["mat"].get("weighted").is_none());
    assert!(plain["meshes"][0]["mat"].get("aux").is_none());
    let m = &mut o.get_mut(&10).expect("material").1;
    m["m_ValidKeywords"] = json!(["_WEIGHT_ON"]);
    m["m_SavedProperties"]["m_TexEnvs"]["_WeightTex"] = json!({ "m_Texture": pptr(0), "m_Scale": { "x": 2.0, "y": 3.0 }, "m_Offset": { "x": 0.5, "y": 0.25 } });
    let weighted = anim(&o, true).0;
    let mat = &weighted["meshes"][0]["mat"];
    assert_eq!(mat["weighted"], json!(true));
    assert_eq!(
        mat["aux"],
        Value::Null,
        "an unassigned weight map reads the shader's white"
    );
    assert_eq!(mat["auxST"], json!([2.0, 3.0, 0.5, 0.25]));
}

#[test]
fn a_dissolve_customdata_mesh_takes_the_ram_branch_with_its_own_names() {
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve(CustomData)");
    set_mat(
        &mut o,
        json!({ "_DissolveIntensity": 0.213, "_BorderWidth": 0.75, "_UseDissolveTex": 0.0, "_Opacity": 0.8, "_DstBlend": 10.0, "_MainVSpeed": -0.08 }),
        json!({ "_MainColor": { "r": 0.0, "g": 0.0, "b": 0.0, "a": 0.503 } }),
    );
    let (a, s) = anim(&o, true);
    let m = &a["meshes"][0];
    assert_eq!(m["family"], "ram");
    assert_eq!(m["blend"], json!([5, 10]));
    assert_eq!(m["mat"]["color"], json!([0.0, 0.0, 0.0, 0.503]));
    assert_eq!(m["mat"]["amount"], 0.213);
    assert_eq!(m["mat"]["border"], 0.75);
    assert_eq!(m["mat"]["opacity"], 0.8);
    assert!(m["mat"]["diss"].is_null());
    assert!(m["mat"].get("aux").is_none());
    assert_eq!(m["mat"]["intensity"], json!([0.0, 0.0]));
    assert_eq!(m["mat"]["speed"], json!([0.0, -0.08, 0.0, 0.0, 0.0, 0.0]));
    assert!(m["mat"].get("alphaGain").is_none());
    assert!(s.skipped_shaders.is_empty());
}

#[test]
fn a_ram_mesh_takes_its_uv_rotation_component_without_a_material_toggle() {
    let mut o = prefab("Torappu/Particles/Disturb/Disturb(CustomData)");
    let (a, _) = anim(&o, true);
    assert_eq!(a["meshes"][0]["mat"]["uvRot"], json!([0.0, 0.0, 0.0, 0.0]));
    o.insert(
        80,
        (
            114,
            json!({ "m_GameObject": pptr(3), "m_Script": pptr(7_163_214_010_000_414_217), "_propertyName": "_Rotation",
                    "_rotateTex1": 1, "angle1": 90.0, "_rotateTex2": 1, "_angle2": 180.0, "_rotateTex3": 0, "_angle3": 30.0, "_rotateTex4": 0, "_angle4": 0.0 }),
        ),
    );
    let (a, _) = anim(&o, true);
    assert_eq!(
        a["meshes"][0]["mat"]["uvRot"],
        json!([90.0, 180.0, 0.0, 0.0])
    );
}

#[test]
fn a_ui_ram_mesh_reads_every_map_whole_and_does_not_double_alpha() {
    let mut o = prefab("Torappu/UI/Ram/Disturb(CustomData)");
    set_mat(
        &mut o,
        json!({ "_Amount": 0.049, "_BorderWidth": 0.445, "_DstBlend": 1.0, "_MainTexChannel": 2.0, "_DisturbInfluenceMainUV": 0.3 }),
        json!({ "_MainColor": { "r": 0.977, "g": 0.655, "b": 0.655, "a": 0.0 } }),
    );
    let (a, _) = anim(&o, true);
    let m = &a["meshes"][0];
    assert_eq!(m["family"], "ram");
    assert_eq!(m["blend"], json!([5, 1]));
    assert_eq!(m["mat"]["alphaGain"], 1.0);
    assert_eq!(m["mat"]["infMain"], 1.0);
    assert_eq!(m["mat"]["mainCh"], 0.0);
    assert_eq!(m["mat"]["color"], json!([0.977, 0.655, 0.655, 0.0]));
}

#[test]
fn the_tree_lists_parents_first_with_local_transforms() {
    let o = prefab("Torappu/Particles/Additive");
    let nodes = hierarchy(&o, 1);
    assert_eq!(nodes.len(), 2);
    assert_eq!(nodes[1].name, "child");
    assert_eq!(nodes[1].parent, Some(0));
    assert_eq!(nodes[1].scale, [100.0; 3]);
}

/// A delay activator switches its own object off and on again: the node carries the delay. An object the root script's sub-effect delays list carries none, the story scene having no host for them.
#[test]
fn a_node_under_a_delay_activator_carries_its_delay() {
    let mut o = prefab("Torappu/Particles/Additive");
    let (a, _) = anim(&o, false);
    assert!(a["nodes"][0].get("wake").is_none() && a["nodes"][1].get("wake").is_none());
    o.insert(
        90,
        (114, json!({ "m_GameObject": pptr(1), "_delayTime": 0.25 })),
    );
    o.insert(
        91,
        (
            114,
            json!({ "m_GameObject": pptr(1), "_subFXDelayConfigs": [{ "transform": pptr(4), "delayTime": 0.5 }] }),
        ),
    );
    let (a, _) = anim(&o, false);
    assert_eq!(a["nodes"][0]["wake"], 14.0 / 60.0);
    assert!(a["nodes"][1].get("wake").is_none());
}

#[test]
fn a_mesh_carries_its_material_quad_sort_and_blend() {
    let (a, s) = anim(&prefab("Torappu/Particles/Dissolve/Dissolve Add"), true);
    let m = &a["meshes"][0];
    assert_eq!(m["family"], "dissolve");
    assert_eq!(m["blend"], json!([5, 1]));
    assert_eq!(m["sort"], 4);
    assert_eq!(m["builtinQuad"], true);
    assert_eq!(m["aabb"], json!([0.0, 0.0, 0.0, 0.5, 0.5, 0.0]));
    assert_eq!(m["mat"]["mainST"], json!([1.0, 0.5, 0.0, 0.25]));
    assert_eq!(m["mat"]["amount"], 0.3);
    assert_eq!(m["mat"]["color"], json!([1.0, 0.5, 0.25, 0.6]));
    assert!(m["mat"]["main"].is_null());
    assert_eq!(a["nodes"][0]["pos"], json!([0.0, 0.0, 0.0]));
    assert_eq!(a["nodes"][1]["pos"], json!([1.0, 2.0, 0.0]));
    assert!(s.skipped_shaders.is_empty());
}

#[test]
fn a_bg_root_keeps_its_offset() {
    let (a, _) = anim(&prefab("Torappu/Particles/Additive"), false);
    assert_eq!(a["nodes"][0]["pos"], json!([1.0, 2.0, 0.0]));
}

#[test]
fn the_ram_family_reads_its_blend_from_the_material() {
    let (a, _) = anim(&prefab("Torappu/Particles/Ram/Disturb(CustomData)"), true);
    assert_eq!(a["meshes"][0]["blend"], json!([5, 1]));
    assert_eq!(a["meshes"][0]["family"], "ram");
}

#[test]
fn clip_bindings_land_on_the_node_and_material_they_name() {
    let (a, s) = anim(&prefab("Torappu/Particles/Additive"), true);
    let tracks = a["clips"][0]["tracks"].as_array().unwrap();
    assert_eq!(tracks.len(), 2);
    assert_eq!(tracks[0]["node"], 1);
    assert_eq!(tracks[0]["prop"], "active");
    assert_eq!(tracks[0]["keys"][0], json!([[0.0, 0.0]]));
    assert_eq!(tracks[1]["mesh"], 0);
    assert_eq!(tracks[1]["key"], "color");
    assert_eq!(tracks[1]["at"], 3);
    assert_eq!(tracks[1]["keys"][0], json!([[0.0, 0.9]]));
    assert_eq!(s.dropped_bindings.get("unresolved:no-node"), Some(&1));
    assert_eq!(a["clips"][0]["length"], 0.5);
}

/// Unity walks a clip path one name at a time and takes the first child of that name in sibling order: of two children with one name the binding lands on the one `m_Children` lists first, whichever was read last.
#[test]
fn a_path_two_siblings_spell_binds_the_first_in_sibling_order() {
    let twin = |order: [i64; 2]| {
        let mut o = prefab("Torappu/Particles/Additive");
        node(&mut o, 5, 6, 2, "child", 100.0);
        o.get_mut(&2).unwrap().1["m_Children"] = json!([pptr(order[0]), pptr(order[1])]);
        let (a, s) = anim(&o, true);
        let active = a["clips"][0]["tracks"]
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["prop"] == "active")
            .map(|t| t["node"].clone());
        (active, a["nodes"][2]["name"].clone(), s.twin_bindings)
    };
    assert_eq!(twin([4, 6]), (Some(json!(1)), json!("child"), 2));
    assert_eq!(twin([6, 4]), (Some(json!(2)), json!("child"), 2));
    let (_, s) = anim(&prefab("Torappu/Particles/Additive"), true);
    assert_eq!(s.twin_bindings, 0);
}

#[test]
fn a_binding_to_a_node_outside_its_animator_is_told_from_a_missing_node() {
    let mut o = prefab("Torappu/Particles/Additive");
    o.get_mut(&22).unwrap().1["m_GameObject"] = pptr(3);
    let (_, s) = anim(&o, true);
    assert_eq!(
        s.dropped_bindings.get("unresolved:off-anchor:1:0"),
        Some(&1)
    );
    assert_eq!(
        s.dropped_bindings.get("unresolved:off-anchor:23:22"),
        Some(&1)
    );
    assert_eq!(s.dropped_bindings.get("unresolved:no-node"), Some(&1));
}

#[test]
fn the_controller_keeps_states_transitions_and_parameters() {
    let (a, _) = anim(&prefab("Torappu/Particles/Additive"), true);
    let c = &a["animators"][0];
    assert_eq!(c["default"], 0);
    assert_eq!(c["node"], 0);
    assert_eq!(c["states"][0]["name"], "start");
    assert_eq!(c["states"][0]["clip"], 0);
    let t = &c["states"][0]["transitions"][0];
    assert_eq!(t["conds"][0]["param"], "End");
    assert_eq!(t["duration"], 0.25);
    assert_eq!(
        c["params"][0],
        json!({ "name": "End", "type": 4, "default": false })
    );
}

#[test]
fn an_unknown_program_is_skipped_and_named() {
    let (a, s) = export_anim(
        &prefab("Torappu/Particles/Disturb/Disturb Unlisted"),
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
    );
    assert_eq!(
        s.skipped_shaders,
        vec!["Torappu/Particles/Disturb/Disturb Unlisted".to_string()]
    );
    assert_eq!(a.unwrap()["meshes"], json!([]));
}

/// The prefab with its child drawn by a particle system instead: the clip's `_TintColor.a`
/// binding then names the `ParticleSystemRenderer`'s material.
fn particle_prefab() -> Objects {
    let mut o = prefab("Torappu/Particles/Additive");
    let r = o.remove(&11).unwrap().1;
    o.insert(11, (199, r));
    o.remove(&12);
    let bindings = o
        .get_mut(&20)
        .unwrap()
        .1
        .pointer_mut("/m_ClipBindingConstant/genericBindings")
        .unwrap()
        .as_array_mut()
        .unwrap();
    bindings[1]["typeID"] = json!(199);
    o
}

#[test]
fn a_particle_material_colour_binding_lands_on_the_systems_of_its_node() {
    let o = particle_prefab();
    let (a, s) = export_anim_with_systems(
        &o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
        &[99, 3, 3],
    );
    let a = a.expect("anim block");
    let tracks = a["clips"][0]["tracks"].as_array().unwrap();
    let t = tracks
        .iter()
        .find(|t| t.get("sys").is_some())
        .expect("system track");
    assert_eq!(t["sys"], json!([1, 2]));
    assert_eq!(t["prop"], "mat");
    assert_eq!(t["key"], "_TintColor");
    assert_eq!(t["at"], 3);
    assert_eq!(t["rest"], json!([1.0, 0.5, 0.25, f64::from(0.6f32)]));
    assert_eq!(t["keys"][0], json!([[0.0, 0.9]]));
    assert_eq!(s.dropped_bindings.get("199:22"), None);
    let (_, unmapped) = export_anim(
        &o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
    );
    assert_eq!(unmapped.dropped_bindings.get("199:22"), Some(&1));
}

#[test]
fn an_fx_root_binds_particle_colour_tracks_to_its_systems() {
    let mut o = particle_prefab();
    o.get_mut(&11).unwrap().1["m_RenderMode"] = json!(0);
    o.insert(
        30,
        (
            198,
            json!({
                "m_GameObject": pptr(3),
                "lengthInSec": 1.0,
                "looping": true,
                "InitialModule": {
                    "enabled": true,
                    "maxNumParticles": 10,
                    "startLifetime": { "minMaxState": 0, "scalar": 1.0 },
                    "startSpeed": { "minMaxState": 0, "scalar": 0.0 },
                    "startSize": { "minMaxState": 0, "scalar": 0.1 },
                },
                "EmissionModule": { "enabled": true, "rateOverTime": { "minMaxState": 0, "scalar": 5.0 }, "m_Bursts": [] },
            }),
        ),
    );
    let out = std::env::temp_dir().join(format!("avg_mesh_fx_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&out);
    let got = unpacker::export::avg_effect::export_fx_roots(
        &o,
        &HashMap::new(),
        &out,
        Path::new("fx"),
        unpacker::export::avg_effect::Options::default(),
    );
    assert_eq!(got.len(), 1);
    let meta: Value = serde_json::from_slice(
        &std::fs::read(out.join("fx/root/root[particles].json")).expect("fx json"),
    )
    .unwrap();
    let tracks = meta["anim"]["clips"][0]["tracks"].as_array().unwrap();
    let t = tracks
        .iter()
        .find(|t| t.get("sys").is_some())
        .expect("a system colour track");
    assert_eq!(t["sys"], json!([0]));
    assert_eq!(t["key"], "_TintColor");
    assert!(
        meta["effect"]["animDroppedBindings"]
            .get("199:22")
            .is_none()
    );
    let _ = std::fs::remove_dir_all(&out);
}

/// `avg_066_screen_distortion`: the effect item lists the quad whose unbound `_MainTex` the client
/// fills with the command's picture, so the mesh says so; a quad not listed, or one with its own
/// texture, does not.
#[test]
fn a_script_textured_quad_is_marked_to_take_the_command_picture() {
    let mut o = prefab("Torappu/Particles/Additive");
    let (a, _) = anim(&o, true);
    assert!(a["meshes"][0]["mat"].get("mainFromCommand").is_none());
    o.insert(
        40,
        (
            114,
            json!({ "m_GameObject": pptr(1), "_effectDuration": 5.0, "_meshRenderers": [pptr(11)] }),
        ),
    );
    let (a, _) = anim(&o, true);
    assert_eq!(a["meshes"][0]["mat"]["mainFromCommand"], json!(true));
    o.get_mut(&10).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_MainTex"]["m_Texture"] = pptr(77);
    let (a, _) = anim(&o, true);
    assert!(a["meshes"][0]["mat"].get("mainFromCommand").is_none());
}

#[test]
fn a_mesh_texture_carries_the_wrap_of_each_axis() {
    let mut o = prefab("Torappu/Particles/Additive");
    o.insert(
        77,
        (
            28,
            json!({ "m_Name": "t", "m_Width": 1, "m_Height": 1, "_decodedRGBA": "/////w==",
                "m_TextureSettings": { "m_WrapU": 0, "m_WrapV": 1 } }),
        ),
    );
    o.get_mut(&10).unwrap().1["m_SavedProperties"]["m_TexEnvs"]["_MainTex"]["m_Texture"] = pptr(77);
    let out = std::env::temp_dir().join(format!("avg_mesh_wrap_{}", std::process::id()));
    let (a, _) = export_anim(&o, &HashMap::new(), &[1], true, &out.join("t"), &out, 0);
    let a = a.expect("anim block");
    assert_eq!(a["meshes"][0]["mat"]["main"], json!(0));
    assert_eq!(a["textureWrap"], json!([0]));
    assert_eq!(a["textureWrapV"], json!([1]));
    let _ = std::fs::remove_dir_all(&out);
}

/// The fixture's clip binds `m_IsActive` on a path (`gone`) that is no path of the prefab from any node: Unity binds nothing to it, so it is dropped by name and is no activator of anything.
#[test]
fn an_active_binding_that_names_no_path_of_the_prefab_activates_nothing() {
    let (_, s) = anim(&prefab("Torappu/Particles/Additive"), true);
    assert_eq!(s.dropped_active, 0);
    assert_eq!(s.dropped_bindings.get("unresolved:no-node"), Some(&1));
}

/// A clip animating `_DissolveIntensity` on a mesh whose family has no track for it is named, so a
/// bundle that starts animating such a property cannot degrade silently.
#[test]
fn a_clip_animating_a_material_float_no_track_carries_is_named() {
    let mut o = prefab("Torappu/Particles/Additive");
    o.get_mut(&10).unwrap().1["m_SavedProperties"]["m_Floats"]["_DissolveIntensity"] = json!(0.2);
    let clip = &mut o.get_mut(&20).unwrap().1;
    let attr = i64::from(crc32(b"_DissolveIntensity") & 0x0FFF_FFFF);
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "path": i64::from(crc32(b"child")), "attribute": attr, "typeID": 23, "customType": 22 }));
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"]
        .as_array_mut()
        .unwrap()
        .push(json!(0.5));
    let (_, s) = anim(&o, true);
    assert_eq!(
        s.dropped_material_props,
        vec!["_DissolveIntensity".to_string()]
    );
    let mut u = unpacker::export::avg_effect::Unhonoured::default();
    u.add_anim("avg_x", &s);
    assert_eq!(
        u.material_prop,
        vec!["avg_x:_DissolveIntensity".to_string()]
    );
}

/// `avg_056_wlfmster_01/03`: the clip keys `_UVTween` on a quad whose program does not declare it, so
/// nothing reads the value and nothing is dropped; a declared property still is.
#[test]
fn a_clip_animating_a_property_its_program_does_not_declare_drops_nothing() {
    let declared = ["_MainTex", "_TintColor", "_DissolveIntensity"]
        .map(String::from)
        .into_iter()
        .collect();
    unpacker::export::shader_map::set_shader_prop_lists(HashMap::from([(
        "Torappu/Particles/Additive".to_string(),
        declared,
    )]));
    let mut o = prefab("Torappu/Particles/Additive");
    for prop in ["_UVTween", "_DissolveIntensity"] {
        o.get_mut(&10).unwrap().1["m_SavedProperties"]["m_Floats"][prop] = json!(0.2);
        let clip = &mut o.get_mut(&20).unwrap().1;
        let attr = i64::from(crc32(prop.as_bytes()) & 0x0FFF_FFFF);
        clip["m_ClipBindingConstant"]["genericBindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "path": i64::from(crc32(b"child")), "attribute": attr, "typeID": 23, "customType": 22 }));
        clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"]
            .as_array_mut()
            .unwrap()
            .push(json!(0.5));
    }
    let (_, s) = anim(&o, true);
    assert_eq!(
        s.dropped_material_props,
        vec!["_DissolveIntensity".to_string()]
    );
}

/// `particle_prefab` with a smoothstep `_Amount` (0 at 0 s to 1 at 1 s) streamed ahead of its constant curves.
fn amount_prefab() -> Objects {
    let mut o = particle_prefab();
    let clip = &mut o.get_mut(&20).unwrap().1;
    let attr = i64::from((8u32 << 28) | (crc32(b"_Amount") & 0x0FFF_FFFF));
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .insert(0, json!({ "path": i64::from(crc32(b"child")), "attribute": attr, "typeID": 199, "customType": 22 }));
    let f = |v: f32| json!(v.to_bits());
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_StreamedClip"]["data"] = json!([
        f(-1.0),
        0,
        f(0.0),
        1,
        0,
        f(-2.0),
        f(3.0),
        f(0.0),
        f(0.0),
        f(1.0),
        1,
        0,
        f(0.0),
        f(0.0),
        f(0.0),
        f(1.0),
    ]);
    o
}

fn undrawn(o: &Objects) -> (usize, Vec<String>) {
    let (a, s) = export_anim(
        o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
    );
    (
        a.map_or(0, |a| a["meshes"].as_array().map_or(0, Vec::len)),
        s.undrawn_meshes,
    )
}

#[test]
fn a_renderer_with_no_mesh_or_a_builtin_other_than_the_quad_draws_nothing() {
    for mesh in [pptr(0), json!({ "m_FileID": 4, "m_PathID": 10202 })] {
        let mut o = prefab("Torappu/Particles/Dissolve/Dissolve Add");
        o.insert(12, (33, json!({ "m_GameObject": pptr(3), "m_Mesh": mesh })));
        assert_eq!(undrawn(&o), (0, vec!["child".to_string()]));
    }
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve Add");
    o.remove(&12);
    assert_eq!(undrawn(&o), (0, vec!["child".to_string()]));
    assert_eq!(
        undrawn(&prefab("Torappu/Particles/Dissolve/Dissolve Add")),
        (1, Vec::new())
    );
}

#[test]
fn a_mesh_reference_resolves_to_bundle_quad_other_builtin_or_null() {
    use unpacker::export::avg_mesh::{MeshSource, mesh_source};
    assert_eq!(mesh_source(None), MeshSource::Null);
    assert_eq!(mesh_source(Some(&pptr(0))), MeshSource::Null);
    assert_eq!(mesh_source(Some(&pptr(77))), MeshSource::Bundle(77));
    assert_eq!(
        mesh_source(Some(&json!({ "m_FileID": 4, "m_PathID": 10210 }))),
        MeshSource::BuiltinQuad
    );
    assert_eq!(
        mesh_source(Some(&json!({ "m_FileID": 4, "m_PathID": 10209 }))),
        MeshSource::BuiltinPlane
    );
    assert_eq!(
        mesh_source(Some(&json!({ "m_FileID": 4, "m_PathID": 10202 }))),
        MeshSource::OtherBuiltin(10202)
    );
}

#[test]
fn a_builtin_plane_renderer_draws_the_ten_unit_plane_in_xz() {
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve Add");
    o.insert(
        12,
        (
            33,
            json!({ "m_GameObject": pptr(3), "m_Mesh": { "m_FileID": 4, "m_PathID": 10209 } }),
        ),
    );
    let (a, s) = anim(&o, true);
    let m = &a["meshes"][0];
    assert!(s.undrawn_meshes.is_empty());
    assert!(m["builtinQuad"].is_null());
    assert_eq!(m["aabb"], json!([0.0, 0.0, 0.0, 5.0, 0.0, 5.0]));
    assert_eq!(
        m["pos"],
        json!([
            -5.0, 0.0, -5.0, 5.0, 0.0, -5.0, 5.0, 0.0, 5.0, -5.0, 0.0, 5.0
        ])
    );
    assert_eq!(m["uv"], json!([1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0]));
}

fn amount_anim(o: &Objects) -> (Value, unpacker::export::avg_mesh::AnimSummary) {
    let (a, s) = export_anim_with_systems(
        o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
        &[99, 3, 3],
    );
    (a.expect("anim block"), s)
}

/// `_Amount` rides the clip as a system track, so the reader's player owns its state, speed and End.
#[test]
fn a_particle_amount_binding_is_a_system_track_baked_linear_within_a_thousandth() {
    let (a, s) = amount_anim(&amount_prefab());
    let t = a["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["key"] == "_Amount")
        .expect("amount track")
        .clone();
    assert_eq!(t["sys"], json!([1, 2]));
    assert_eq!(
        (t["prop"].clone(), t["at"].clone(), t["rest"].clone()),
        (json!("mat"), json!(0), json!([0.3]))
    );
    let keys: Vec<[f64; 2]> = serde_json::from_value(t["keys"][0].clone()).unwrap();
    assert_eq!(keys.first(), Some(&[0.0, 0.0]));
    assert_eq!(keys.last(), Some(&[1.0, 1.0]));
    assert!(keys.len() > 4 && keys.len() < 64, "{} keys", keys.len());
    let smooth = |t: f64| t * t * (3.0 - 2.0 * t);
    for w in keys.windows(2) {
        let ([t0, v0], [t1, v1]) = (w[0], w[1]);
        for k in 0..=50 {
            let t = t0 + (t1 - t0) * f64::from(k) / 50.0;
            let lin = v0 + (v1 - v0) * (t - t0) / (t1 - t0);
            assert!((smooth(t) - lin).abs() <= 1e-3 + 2e-6, "t {t}");
        }
    }
    assert_eq!(s.dropped_bindings.get("199:22"), None);
    assert!(s.dropped_material_props.is_empty());
}

#[test]
fn every_track_carries_its_curves_as_the_clip_stores_them_or_the_name_of_what_stops_it() {
    let mut o = amount_prefab();
    let clip = &mut o.get_mut(&20).unwrap().1;
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "path": i64::from(crc32(b"child")), "attribute": 1, "typeID": 4, "customType": 0 }));
    let fixed = clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"]
        .as_array_mut()
        .unwrap();
    fixed.extend([json!(1.0), json!(2.0), json!(3.0)]);
    let (a, _) = amount_anim(&o);
    let tracks = a["clips"][0]["tracks"].as_array().unwrap();
    assert!(tracks.len() > 1);
    let moved = tracks.iter().find(|t| t["prop"] == "pos").unwrap();
    assert_eq!(
        moved["segs"],
        json!([
            [[0.0, 0.0, 0.0, 0.0, 1.0]],
            [[0.0, 0.0, 0.0, 0.0, 2.0]],
            [[0.0, 0.0, 0.0, 0.0, 3.0]]
        ])
    );
    for t in tracks {
        let (keys, segs) = (t["keys"].as_array().unwrap(), t["segs"].as_array().unwrap());
        assert_eq!(keys.len(), segs.len(), "{}", t["prop"]);
        for (k, s) in keys.iter().zip(segs) {
            assert_eq!(k.is_null(), s.is_null(), "{}", t["prop"]);
        }
        assert!(t.get("held").is_none());
    }
    let amount = tracks.iter().find(|t| t["key"] == "_Amount").unwrap();
    assert_eq!(
        amount["segs"],
        json!([[[0.0, -2.0, 3.0, 0.0, 0.0], [1.0, 0.0, 0.0, 0.0, 1.0]]])
    );
    let fixed = tracks.iter().find(|t| t["key"] != "_Amount").unwrap();
    assert_eq!(fixed["segs"][0].as_array().map(Vec::len), Some(1));
    assert_eq!(fixed["segs"][0][0][4], fixed["keys"][0][0][1]);

    let mut late = amount_prefab();
    late.get_mut(&20).unwrap().1["m_MuscleClip"]["m_StartTime"] = json!(0.25);
    let (a, _) = amount_anim(&late);
    for t in a["clips"][0]["tracks"].as_array().unwrap() {
        assert_eq!(t["held"], json!("clipStart"), "{}", t["prop"]);
        assert!(t.get("segs").is_none() && t["keys"].is_array());
    }
}

/// A clip keying a particle renderer's main tiling becomes a track on that node's systems, one per component,
/// resting on the material's own scale and offset.
#[test]
fn a_particle_main_tiling_binding_lands_on_the_systems_of_its_node() {
    let mut o = particle_prefab();
    let clip = &mut o.get_mut(&20).unwrap().1;
    for kind in [0u32, 3] {
        let attr = i64::from((kind << 28) | (crc32(b"_MainTex_ST") & 0x0FFF_FFFF));
        clip["m_ClipBindingConstant"]["genericBindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "path": i64::from(crc32(b"child")), "attribute": attr, "typeID": 199, "customType": 22 }));
        clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"]
            .as_array_mut()
            .unwrap()
            .push(json!(0.125 * f64::from(kind + 1)));
    }
    let (a, s) = export_anim_with_systems(
        &o,
        &HashMap::new(),
        &[1],
        true,
        Path::new("/nonexistent/t"),
        Path::new("/nonexistent"),
        0,
        &[99, 3],
    );
    let a = a.expect("anim block");
    let tiling: Vec<&Value> = a["clips"][0]["tracks"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|t| t["key"] == "_MainTex_ST")
        .collect();
    assert_eq!(tiling.len(), 2);
    for (t, (at, v)) in tiling.iter().zip([(0, 0.125), (3, 0.5)]) {
        assert_eq!(t["sys"], json!([1]));
        assert_eq!(t["prop"], "mat");
        assert_eq!(t["at"], at);
        assert_eq!(t["rest"], json!([1.0, 0.5, 0.0, 0.25]));
        assert_eq!(t["keys"][0], json!([[0.0, v]]));
    }
    assert!(s.dropped_material_props.is_empty() && s.dropped_material_targets.is_empty());
}

/// A binding the material does not name is looked up among the names its program carries: one no name
/// matches animates nothing and holds nothing, one the program does carry is still reported.
#[test]
fn an_unnamed_binding_is_residue_only_when_no_name_of_its_program_matches() {
    const SHADER: &str = "Torappu/Particles-L2D/Dissolve/Dissolve Add";
    unpacker::export::shader_map::set_shader_props(HashMap::from([(
        SHADER.to_string(),
        [
            "_MainTex",
            "_DissolveTex",
            "_Amount",
            "_TintColor",
            "_Mystery",
        ]
        .map(String::from)
        .into_iter()
        .collect(),
    )]));
    let with = |prop: &[u8]| {
        let mut o = prefab(SHADER);
        let clip = &mut o.get_mut(&20).unwrap().1;
        let attr = i64::from(crc32(prop) & 0x0FFF_FFFF);
        clip["m_ClipBindingConstant"]["genericBindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "path": i64::from(crc32(b"child")), "attribute": attr, "typeID": 23, "customType": 22 }));
        clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"]
            .as_array_mut()
            .unwrap()
            .push(json!(0.5));
        anim(&o, true).1
    };
    let residue = with(b"_DisturTex_ST");
    assert!(
        residue.dropped_material_props.is_empty() && residue.dropped_material_targets.is_empty()
    );
    let live = with(b"_Mystery_ST");
    assert_eq!(live.dropped_material_props.len(), 1);
    assert_eq!(live.dropped_material_targets.len(), 1);
}

/// A live `TrailRenderer` is listed by node and held by name; a disabled one draws nothing.
#[test]
fn a_trail_renderer_is_listed_as_held_on_its_node() {
    let mut o = prefab("Torappu/Particles/Additive");
    o.insert(
        70,
        (
            96,
            json!({ "m_GameObject": pptr(3), "m_Enabled": true, "m_Time": 3.0 }),
        ),
    );
    let (a, s) = anim(&o, false);
    assert_eq!(
        a["held"],
        json!([{ "node": 1, "name": "child", "class": "TrailRenderer", "need": "trailRenderer" }])
    );
    assert_eq!(s.held_renderers, vec!["child".to_string()]);
    o.get_mut(&70).unwrap().1["m_Enabled"] = json!(false);
    let (a, s) = anim(&o, false);
    assert!(a.get("held").is_none());
    assert!(s.held_renderers.is_empty());
}

/// A `TrailRenderer` on a node of its own, with the prefab's material.
fn trail_prefab(shader: &str) -> Objects {
    let mut o = prefab(shader);
    node(&mut o, 5, 6, 2, "trail", 1.0);
    o.insert(
        70,
        (
            96,
            json!({
                "m_GameObject": pptr(5),
                "m_Enabled": true,
                "m_Materials": [pptr(10)],
                "m_SortingOrder": 2,
                "m_Time": 3.0,
                "m_MinVertexDistance": 0.1,
                "m_Emitting": true,
                "m_Parameters": {
                    "widthMultiplier": 0.15,
                    "widthCurve": { "m_Curve": [
                        { "time": 0.0, "value": 1.0, "inSlope": -1.0, "outSlope": -1.5, "weightedMode": 0 },
                        { "time": 1.0, "value": 0.25, "inSlope": -0.5, "outSlope": -1.0, "weightedMode": 0 },
                    ], "m_PreInfinity": 2, "m_PostInfinity": 2 },
                    "colorGradient": {
                        "key0": { "r": 1.0, "g": 1.0, "b": 1.0, "a": 0.0 },
                        "key1": { "r": 0.5, "g": 0.25, "b": 0.0, "a": 1.0 },
                        "key2": { "r": 0.0, "g": 0.0, "b": 0.0, "a": 0.5 },
                        "ctime0": 0, "ctime1": 65535, "atime0": 0, "atime1": 13107, "atime2": 65535,
                        "m_Mode": 0, "m_NumColorKeys": 2, "m_NumAlphaKeys": 3,
                    },
                    "numCornerVertices": 0, "numCapVertices": 0, "alignment": 0, "textureMode": 0,
                },
            }),
        ),
    );
    o
}

/// A live `TrailRenderer` becomes a mesh with no geometry of its own: its ribbon as data, its material through the mesh's program, drawn with the width curve's largest key and the eye distance the line builder joins by.
#[test]
fn a_trail_renderer_exports_its_ribbon_as_data_on_a_drawn_mesh() {
    let (a, s) = anim(&trail_prefab("Torappu/Particles/Additive"), false);
    assert!(a.get("held").is_none() && s.held_renderers.is_empty());
    let m = &a["meshes"][1];
    assert!(m.get("held").is_none());
    assert_eq!(m["trail"]["peak"], 1.0);
    assert_eq!(m["trail"]["eye"], 99.7);
    assert_eq!(m["name"], "trail");
    assert_eq!(m["node"], 2);
    assert_eq!(m["sort"], 2);
    assert_eq!(m["family"], "plain");
    assert_eq!(m["blend"], json!([5, 1]));
    assert_eq!(m["pos"], json!([]));
    assert_eq!(m["mat"]["trailTime"], 3.0);
    assert_eq!(m["mat"]["trailWidth"], 0.15);
    let t = &m["trail"];
    assert_eq!(t["minVertexDistance"], 0.1);
    assert_eq!(t["emitting"], true);
    assert_eq!(t["unit"], 100.0);
    assert_eq!(
        t["width"],
        json!([[0.0, 1.0, -1.0, -1.5], [1.0, 0.25, -0.5, -1.0]])
    );
    assert_eq!(
        t["colors"],
        json!([[0.0, 1.0, 1.0, 1.0], [1.0, 0.5, 0.25, 0.0]])
    );
    assert_eq!(t["alphas"], json!([[0.0, 0.0], [0.2, 1.0], [1.0, 0.5]]));
}

/// A clip reaches the trail's lifetime, its width multiplier and its material as it reaches a mesh's.
#[test]
fn clip_bindings_on_a_trail_renderer_land_on_its_mesh() {
    let mut o = trail_prefab("Torappu/Particles/Additive");
    let trail = i64::from(crc32(b"trail"));
    let tint_a = i64::from((7u32 << 28) | (crc32(b"_TintColor") & 0x0FFF_FFFF));
    let clip = &mut o.get_mut(&20).unwrap().1;
    for (attr, custom) in [
        (i64::from(crc32(b"m_Time")), 0),
        (i64::from(crc32(b"m_Parameters.widthMultiplier")), 30),
        (tint_a, 22),
    ] {
        clip["m_ClipBindingConstant"]["genericBindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "path": trail, "attribute": attr, "typeID": 96, "customType": custom }));
    }
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
        json!([0.0, 0.9, 1.0, 0.25, 0.5, 0.75]);
    let (a, s) = anim(&o, false);
    let tracks = a["clips"][0]["tracks"].as_array().unwrap();
    let on_trail: Vec<(&str, i64, f64)> = tracks
        .iter()
        .filter(|t| t["mesh"] == 1)
        .map(|t| {
            (
                t["key"].as_str().unwrap(),
                t["at"].as_i64().unwrap(),
                t["keys"][0][0][1].as_f64().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        on_trail,
        vec![
            ("trailTime", 0, 0.25),
            ("trailWidth", 0, 0.5),
            ("color", 3, 0.75)
        ]
    );
    assert!(s.dropped_material_targets.is_empty());
}

/// A trail the stage ribbon cannot draw is held under the name of what stops it.
#[test]
fn a_trail_renderer_the_ribbon_cannot_draw_names_its_hold() {
    type Edit = fn(&mut Value);
    let cases: [(&str, Edit); 16] = [
        ("trailRendererCurve", |t| {
            t["m_Parameters"]["widthCurve"]["m_Curve"][0]["weightedMode"] = json!(2)
        }),
        ("trailRendererCurve", |t| {
            t["m_Parameters"]["widthCurve"]["m_Curve"][1]["inSlope"] = json!(f64::INFINITY)
        }),
        ("trailRendererCurve", |t| {
            t["m_Parameters"]["widthCurve"]["m_Curve"][1]["time"] = json!(0.0)
        }),
        ("trailRendererCurve", |t| {
            t["m_Parameters"]["widthCurve"]["m_PostInfinity"] = json!(1)
        }),
        ("trailRendererCurve", |t| {
            t["m_Parameters"]["widthCurve"]["m_PreInfinity"] = json!(0)
        }),
        ("trailRendererLit", |t| {
            t["m_Parameters"]["generateLightingData"] = json!(true)
        }),
        ("trailRendererTexture", |t| {
            t["m_Parameters"]["textureMode"] = json!(1)
        }),
        ("trailRendererAlign", |t| {
            t["m_Parameters"]["alignment"] = json!(1)
        }),
        ("trailRendererCaps", |t| {
            t["m_Parameters"]["numCapVertices"] = json!(2)
        }),
        ("trailRendererCaps", |t| {
            t["m_Parameters"]["numCornerVertices"] = json!(1)
        }),
        ("trailRendererGradient", |t| {
            t["m_Parameters"]["colorGradient"]["m_Mode"] = json!(1)
        }),
        ("trailRendererGradient", |t| {
            t["m_Parameters"]["colorGradient"]["m_NumColorKeys"] = json!(1)
        }),
        ("trailRendererGradient", |t| {
            t["m_Parameters"]["colorGradient"]["m_NumColorKeys"] = json!(9)
        }),
        ("trailRendererGradient", |t| {
            t["m_Parameters"]["colorGradient"]["m_NumAlphaKeys"] = json!(1)
        }),
        ("trailRendererGradient", |t| {
            t["m_Parameters"]["colorGradient"]["m_NumAlphaKeys"] = json!(9)
        }),
        ("trailRendererMaterial", |t| {
            t["m_Materials"] = json!([pptr(0)])
        }),
    ];
    for (need, edit) in cases {
        let mut o = trail_prefab("Torappu/Particles/Additive");
        edit(&mut o.get_mut(&70).unwrap().1);
        let (a, _) = anim(&o, false);
        assert_eq!(a["meshes"].as_array().unwrap().len(), 1, "{need}");
        assert_eq!(
            a["held"],
            json!([{ "node": 2, "name": "trail", "class": "TrailRenderer", "need": need }])
        );
    }
    let (a, _) = anim(&trail_prefab("Custom/Unknown"), false);
    assert_eq!(a["held"][0]["need"], "trailRendererShader");
}

fn raw_mesh(dimension: i64, bytes: &[u8]) -> Value {
    use base64::Engine;
    json!({
        "m_VertexData": {
            "m_VertexCount": 3,
            "m_Channels": [
                { "stream": 0, "offset": 0, "format": 0, "dimension": 3 },
                { "stream": 0, "offset": 0, "format": 0, "dimension": 0 },
                { "stream": 0, "offset": 0, "format": 0, "dimension": 0 },
                { "stream": 0, "offset": 0, "format": 0, "dimension": 0 },
                { "stream": 0, "offset": 12, "format": 1, "dimension": dimension },
            ],
            "m_DataSize": base64::engine::general_purpose::STANDARD.encode(bytes),
        },
        "m_IndexBuffer": [0, 0, 1, 0, 2, 0],
        "m_IndexFormat": 0,
        "m_SubMeshes": [{ "topology": 0, "firstByte": 0, "indexCount": 3, "baseVertex": 0 }],
    })
}

fn three_vertices(x: f32) -> Vec<u8> {
    let mut bytes = Vec::new();
    for i in 0..3u16 {
        for v in [x + f32::from(i), 2.0, 0.0] {
            bytes.extend_from_slice(&v.to_le_bytes());
        }
        for h in [0x3c00u16, 0x0000, 0x3800, 0x3c00] {
            bytes.extend_from_slice(&h.to_le_bytes());
        }
    }
    bytes
}

/// The high nibble of a channel's dimension holds flags: the stride counts the low nibble only.
#[test]
fn a_flagged_channel_dimension_keeps_its_component_count() {
    let bytes = three_vertices(1.0);
    let plain = unpacker::export::mesh::parse_mesh(&raw_mesh(4, &bytes), &HashMap::new()).unwrap();
    let flagged =
        unpacker::export::mesh::parse_mesh(&raw_mesh(0x34, &bytes), &HashMap::new()).unwrap();
    assert_eq!(flagged.positions, plain.positions);
    assert_eq!(flagged.positions[2], [3.0, 2.0, 0.0]);
    assert_eq!(flagged.uvs, vec![[1.0, 0.0]; 3]);
    assert!(flagged.sound());
}

/// A mesh that decodes to a value no story mesh holds is not sound.
#[test]
fn a_mesh_with_a_non_finite_or_absurd_value_is_unsound() {
    let ok =
        unpacker::export::mesh::parse_mesh(&raw_mesh(4, &three_vertices(1.0)), &HashMap::new())
            .unwrap();
    assert!(ok.sound());
    for bad in [f32::NAN, f32::INFINITY, 3.0e6] {
        let m =
            unpacker::export::mesh::parse_mesh(&raw_mesh(4, &three_vertices(bad)), &HashMap::new())
                .unwrap();
        assert!(!m.sound(), "{bad}");
    }
}

fn held_after(edit: &dyn Fn(&mut Objects)) -> Value {
    let mut o = prefab("Torappu/Particles/Additive");
    edit(&mut o);
    anim(&o, true).0["animators"][0]["held"].clone()
}

fn machine(o: &mut Objects) -> &mut Value {
    &mut o.get_mut(&21).unwrap().1["m_Controller"]["m_StateMachineArray"][0]["data"]
}

fn first_state(o: &mut Objects) -> &mut Value {
    &mut machine(o)["m_StateConstantArray"][0]["data"]
}

fn first_transition(o: &mut Objects) -> &mut Value {
    &mut first_state(o)["m_TransitionConstantArray"][0]["data"]
}

fn first_node(o: &mut Objects) -> &mut Value {
    &mut first_state(o)["m_BlendTreeConstantArray"][0]["data"]["m_NodeArray"][0]["data"]
}

#[test]
fn a_controller_part_the_reader_does_not_follow_holds_the_animator_by_name() {
    assert!(held_after(&|_| {}).is_null());
    let layers = |n: usize| {
        held_after(&|o| {
            o.get_mut(&21).unwrap().1["m_Controller"]["m_LayerArray"] = json!(vec![json!({}); n]);
        })
    };
    assert!(layers(1).is_null());
    assert_eq!(layers(2), "ctrlLayers");
    assert_eq!(
        held_after(&|o| {
            let two = json!([machine(o).clone(), machine(o).clone()]);
            o.get_mut(&21).unwrap().1["m_Controller"]["m_StateMachineArray"] =
                json!([{ "data": two[0] }, { "data": two[1] }]);
        }),
        "ctrlLayers"
    );
    assert_eq!(
        held_after(&|o| machine(o)["m_AnyStateTransitionConstantArray"] = json!([{ "data": {} }])),
        "ctrlAnyState"
    );
    assert_eq!(
        held_after(&|o| first_transition(o)["m_DestinationState"] = json!(30000)),
        "ctrlSelector"
    );
    assert!(
        held_after(&|o| machine(o)["m_SelectorStateConstantArray"] = json!([{ "data": {} }]))
            .is_null()
    );
    for k in [
        "m_SpeedParamID",
        "m_MirrorParamID",
        "m_CycleOffsetParamID",
        "m_TimeParamID",
    ] {
        assert_eq!(
            held_after(&|o| first_state(o)[k] = json!(200)),
            "ctrlParam",
            "{k}"
        );
        assert!(
            held_after(&|o| first_state(o)[k] = json!(0)).is_null(),
            "{k}"
        );
    }
    assert_eq!(
        held_after(&|o| first_state(o)["m_Mirror"] = json!(true)),
        "ctrlMirror"
    );
    assert_eq!(
        held_after(&|o| first_state(o)["m_CycleOffset"] = json!(0.25)),
        "ctrlCycle"
    );
    assert!(held_after(&|o| first_state(o)["m_Speed"] = json!(-1.0)).is_null());
    assert_eq!(
        held_after(&|o| first_node(o)["m_Duration"] = json!(0.5)),
        "ctrlBlendTree"
    );
    assert!(held_after(&|o| first_node(o)["m_Duration"] = json!(1.0)).is_null());
    assert_eq!(
        held_after(&|o| first_node(o)["m_CycleOffset"] = json!(0.5)),
        "ctrlBlendTree"
    );
    assert_eq!(
        held_after(&|o| first_node(o)["m_Mirror"] = json!(true)),
        "ctrlBlendTree"
    );
    assert_eq!(
        held_after(&|o| {
            let node = first_node(o).clone();
            first_state(o)["m_BlendTreeConstantArray"][0]["data"]["m_NodeArray"] =
                json!([{ "data": node }, { "data": node }]);
        }),
        "ctrlBlendTree"
    );
    assert_eq!(
        held_after(&|o| {
            let tree = first_state(o)["m_BlendTreeConstantArray"][0].clone();
            first_state(o)["m_BlendTreeConstantArray"] = json!([tree, tree]);
        }),
        "ctrlBlendTree"
    );
    assert_eq!(
        held_after(&|o| first_transition(o)["m_InterruptionSource"] = json!(1)),
        "ctrlInterrupt"
    );
    assert!(held_after(&|o| first_transition(o)["m_InterruptionSource"] = json!(0)).is_null());
    let typed = |t: i64| {
        held_after(&|o| {
            o.get_mut(&21).unwrap().1["m_Controller"]["m_Values"]["data"]["m_ValueArray"][0]["m_Type"] =
                json!(t);
        })
    };
    assert!(typed(9).is_null());
    assert_eq!(typed(1), "ctrlCondition");
    assert_eq!(typed(3), "ctrlCondition");
    assert!(typed(4).is_null());
    let mode = |m: i64| {
        held_after(&|o| {
            first_transition(o)["m_ConditionConstantArray"][0]["data"]["m_ConditionMode"] = json!(m)
        })
    };
    assert!(mode(2).is_null());
    for m in [3, 4, 6, 7] {
        assert_eq!(mode(m), "ctrlCondition", "{m}");
    }
    let animator = |k: &str, v: i64| held_after(&|o| o.get_mut(&22).unwrap().1[k] = json!(v));
    assert_eq!(animator("m_CullingMode", 2), "animatorCull");
    assert!(animator("m_CullingMode", 1).is_null());
    assert_eq!(animator("m_UpdateMode", 1), "animatorUpdate");
    assert_eq!(animator("m_UpdateMode", 2), "animatorUpdate");
    assert_eq!(
        held_after(&|o| {
            first_state(o)["m_Mirror"] = json!(true);
            o.get_mut(&22).unwrap().1["m_CullingMode"] = json!(2);
        }),
        "ctrlMirror"
    );
}

fn second_state(o: &mut Objects, clip: Option<u64>, keeps: bool) {
    let mut state = first_state(o).clone();
    state["m_NameID"] = json!(300);
    state["m_TransitionConstantArray"] = json!([]);
    state["m_WriteDefaultValues"] = json!(!keeps);
    state["m_BlendTreeConstantArray"] = match clip {
        Some(c) => json!([{ "data": { "m_NodeArray": [{ "data": { "m_ClipID": c } }] } }]),
        None => json!([]),
    };
    machine(o)["m_StateConstantArray"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "data": state }));
    first_transition(o)["m_DestinationState"] = json!(1);
}

#[test]
fn a_state_that_keeps_its_pose_is_marked_and_not_held() {
    let two = |clip: Option<u64>, keeps: bool| held_after(&|o| second_state(o, clip, keeps));
    assert!(two(None, true).is_null());
    assert!(two(None, false).is_null());
    assert!(two(Some(0), true).is_null());
    let mut alone = prefab("Torappu/Particles/Additive");
    first_state(&mut alone)["m_WriteDefaultValues"] = json!(false);
    let c = anim(&alone, true).0["animators"][0].clone();
    assert!(c["held"].is_null());
    assert_eq!(c["states"][0]["keeps"], true);
    let unsaid = prefab("Torappu/Particles/Additive");
    assert!(
        anim(&unsaid, true).0["animators"][0]["states"][0]
            .get("keeps")
            .is_none()
    );
    let mut plain = prefab("Torappu/Particles/Additive");
    first_state(&mut plain)["m_WriteDefaultValues"] = json!(true);
    assert!(
        anim(&plain, true).0["animators"][0]["states"][0]
            .get("keeps")
            .is_none()
    );
    let mut pair = prefab("Torappu/Particles/Additive");
    second_state(&mut pair, None, true);
    let c = anim(&pair, true).0["animators"][0].clone();
    assert!(c["states"][0].get("keeps").is_none());
    assert_eq!(c["states"][1]["keeps"], true);
    assert!(c["states"][1]["clip"].is_null());
}

fn turning(o: &mut Objects) {
    let clip = &mut o.get_mut(&20).unwrap().1;
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "path": i64::from(crc32(b"child")), "attribute": 2, "typeID": 4, "customType": 0 }));
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
        json!([0.0, 0.9, 1.0, 0.0, 0.0, 0.0, 1.0]);
}

#[test]
fn a_fade_with_a_side_that_keeps_a_rotation_another_clip_writes_is_held() {
    let pose = |duration: f64, keeps: bool, turns: bool| {
        held_after(&|o| {
            second_state(o, None, keeps);
            first_transition(o)["m_TransitionDuration"] = json!(duration);
            if turns {
                turning(o);
            }
        })
    };
    assert_eq!(pose(0.25, true, true), "ctrlBlendRot");
    assert!(pose(0.0, true, true).is_null());
    assert!(pose(0.25, false, true).is_null());
    assert!(pose(0.25, true, false).is_null());
    let still = |keeps: bool| {
        held_after(&|o| {
            second_state(o, Some(1), keeps);
            first_transition(o)["m_TransitionDuration"] = json!(0.25);
            let mut clip = o[&20].1.clone();
            clip["m_ClipBindingConstant"]["genericBindings"] = json!([]);
            clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] = json!([]);
            o.insert(23, (74, clip));
            o.get_mut(&21).unwrap().1["m_AnimationClips"] = json!([pptr(20), pptr(23)]);
            let mut third = first_state(o).clone();
            third["m_NameID"] = json!(301);
            third["m_TransitionConstantArray"] = json!([]);
            third["m_BlendTreeConstantArray"] =
                json!([{ "data": { "m_NodeArray": [{ "data": { "m_ClipID": 2 } }] } }]);
            machine(o)["m_StateConstantArray"]
                .as_array_mut()
                .unwrap()
                .push(json!({ "data": third }));
            let mut spin = o[&20].1.clone();
            spin["m_ClipBindingConstant"]["genericBindings"] = json!([{ "path": i64::from(crc32(b"child")), "attribute": 2, "typeID": 4, "customType": 0 }]);
            spin["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
                json!([0.0, 0.0, 0.0, 1.0]);
            o.insert(24, (74, spin));
            o.get_mut(&21).unwrap().1["m_AnimationClips"] = json!([pptr(20), pptr(23), pptr(24)]);
        })
    };
    assert_eq!(still(true), "ctrlBlendRot");
    assert!(still(false).is_null());
}

#[test]
fn an_euler_binding_of_another_rotation_order_holds_its_track_by_name() {
    let euler = |order: i64| {
        let mut o = prefab("Torappu/Particles/Additive");
        let clip = &mut o.get_mut(&20).unwrap().1;
        clip["m_ClipBindingConstant"]["genericBindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "path": i64::from(crc32(b"child")), "attribute": 4, "typeID": 4, "customType": order }));
        clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
            json!([0.0, 0.9, 1.0, 0.0, 0.0, 90.0]);
        let (a, _) = anim(&o, true);
        a["clips"][0]["tracks"]
            .as_array()
            .unwrap()
            .iter()
            .find(|t| t["prop"] == "euler")
            .cloned()
            .unwrap()
    };
    assert!(euler(4).get("held").is_none());
    for order in [0, 1, 2, 3, 5] {
        assert_eq!(euler(order)["held"], "eulerOrder", "{order}");
    }
    let mut o = prefab("Torappu/Particles/Additive");
    let clip = &mut o.get_mut(&20).unwrap().1;
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "path": i64::from(crc32(b"child")), "attribute": 2, "typeID": 4, "customType": 0 }));
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
        json!([0.0, 0.9, 1.0, 0.0, 0.0, 0.0, 1.0]);
    let (a, _) = anim(&o, true);
    let tracks = a["clips"][0]["tracks"].as_array().unwrap();
    assert!(tracks.iter().any(|t| t["prop"] == "rot"));
    assert!(tracks.iter().all(|t| t.get("held").is_none()));
}

#[test]
fn rest_values_are_carried_as_the_file_stores_them() {
    let mut o = prefab("Torappu/Particles/Additive");
    let third = f64::from(1.0f32 / 3.0);
    for (_, v) in o.values_mut() {
        if v.get("m_LocalPosition").is_some() {
            v["m_LocalPosition"] = json!({ "x": third, "y": -third, "z": third * 7.0 });
            v["m_LocalScale"] = json!({ "x": third, "y": third, "z": third });
        }
    }
    let (a, _) = anim(&o, true);
    let nodes = a["nodes"].as_array().unwrap();
    assert!(nodes.len() > 1);
    let n = nodes.last().unwrap();
    assert_eq!(n["pos"][0].as_f64().unwrap(), third);
    assert_eq!(n["pos"][1].as_f64().unwrap(), -third);
    assert_eq!(n["scale"][2].as_f64().unwrap(), third);
    assert_ne!(n["pos"][0].as_f64().unwrap(), (third * 1e6).round() / 1e6);
}

#[test]
fn a_fade_between_clips_of_which_one_turns_a_node_is_held() {
    let fade = |duration: f64, turns: bool| {
        held_after(&|o| {
            second_state(o, Some(0), false);
            first_transition(o)["m_TransitionDuration"] = json!(duration);
            if turns {
                turning(o);
            }
        })
    };
    assert_eq!(fade(0.25, true), "ctrlBlendRot");
    let one_side = held_after(&|o| {
        second_state(o, Some(1), false);
        o.insert(23, (74, o[&20].1.clone()));
        o.get_mut(&21).unwrap().1["m_AnimationClips"] = json!([pptr(20), pptr(23)]);
        let clip = &mut o.get_mut(&20).unwrap().1;
        clip["m_ClipBindingConstant"]["genericBindings"]
            .as_array_mut()
            .unwrap()
            .push(json!({ "path": i64::from(crc32(b"child")), "attribute": 2, "typeID": 4, "customType": 0 }));
        clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
            json!([0.0, 0.9, 1.0, 0.0, 0.0, 0.0, 1.0]);
    });
    assert_eq!(one_side, "ctrlBlendRot");
    assert!(fade(0.0, true).is_null());
    assert!(fade(0.25, false).is_null());
    let mut o = prefab("Torappu/Particles/Additive");
    second_state(&mut o, None, false);
    let clip = &mut o.get_mut(&20).unwrap().1;
    clip["m_ClipBindingConstant"]["genericBindings"]
        .as_array_mut()
        .unwrap()
        .push(json!({ "path": i64::from(crc32(b"child")), "attribute": 4, "typeID": 4, "customType": 0 }));
    clip["m_MuscleClip"]["m_Clip"]["data"]["m_ConstantClip"]["data"] =
        json!([0.0, 0.9, 1.0, 0.0, 0.0, 90.0]);
    let (a, _) = anim(&o, true);
    assert!(a["animators"][0]["held"].is_null());
    assert!(
        a["clips"][0]["tracks"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["prop"] == "euler")
    );
}

#[test]
fn the_controller_carries_what_the_clock_reads() {
    let mut o = prefab("Torappu/Particles/Additive");
    let (a, _) = anim(&o, true);
    assert_eq!(
        a["animators"][0]["states"][0]["transitions"][0]["toSelf"],
        false
    );
    assert_eq!(a["clips"][0]["cycle"], 0.0);
    first_transition(&mut o)["m_CanTransitionToSelf"] = json!(true);
    o.get_mut(&20).unwrap().1["m_MuscleClip"]["m_CycleOffset"] = json!(0.25);
    let (a, _) = anim(&o, true);
    assert_eq!(
        a["animators"][0]["states"][0]["transitions"][0]["toSelf"],
        true
    );
    assert_eq!(a["clips"][0]["cycle"], 0.25);
}

#[test]
fn a_mesh_whose_material_culls_its_front_faces_is_exported_drawn_and_held_under_a_mirroring_chain()
{
    let shader = "Torappu/Particles/Dissolve/Dissolve Add";
    unpacker::export::shader_map::set_shader_culls(HashMap::from([(
        shader.to_string(),
        vec![(0.0, "_CullMode".to_string(), Some(0.0))],
    )]));
    let mesh_in = |mode: Option<f64>, flip: f64| {
        let mut o = prefab(shader);
        if let Some(v) = mode {
            o.get_mut(&10).unwrap().1["m_SavedProperties"]["m_Floats"]["_CullMode"] = json!(v);
        }
        o.get_mut(&4).unwrap().1["m_LocalScale"]["x"] = json!(100.0 * flip);
        anim(&o, true).0["meshes"][0].clone()
    };
    let mesh = |mode: Option<f64>| mesh_in(mode, 1.0);
    let front = mesh(Some(1.0));
    assert_eq!((&front["cull"], &front["held"]), (&json!(1), &Value::Null));
    let mirrored = mesh_in(Some(1.0), -1.0);
    assert_eq!(
        (&mirrored["cull"], &mirrored["held"]),
        (&json!(1), &json!("meshCullFront"))
    );
    let mut under_mirror = prefab(shader);
    under_mirror.get_mut(&10).unwrap().1["m_SavedProperties"]["m_Floats"]["_CullMode"] = json!(1.0);
    under_mirror.get_mut(&2).unwrap().1["m_LocalScale"]["x"] = json!(-1.0);
    let parent_mirrored = anim(&under_mirror, true).0["meshes"][0].clone();
    assert_eq!(
        (&parent_mirrored["cull"], &parent_mirrored["held"]),
        (&json!(1), &json!("meshCullFront"))
    );
    under_mirror.get_mut(&4).unwrap().1["m_LocalScale"]["x"] = json!(-100.0);
    let both_mirrored = anim(&under_mirror, true).0["meshes"][0].clone();
    assert_eq!(
        (&both_mirrored["cull"], &both_mirrored["held"]),
        (&json!(1), &Value::Null)
    );
    let back = mesh(Some(2.0));
    assert_eq!((&back["cull"], &back["held"]), (&json!(2), &Value::Null));
    for off in [None, Some(0.0)] {
        let m = mesh(off);
        assert!(
            m.get("cull").is_none() && m.get("held").is_none(),
            "{off:?}"
        );
    }
    let mut o = prefab(shader);
    o.get_mut(&10).unwrap().1["m_SavedProperties"]["m_Floats"]["_CullMode"] = json!(1.0);
    o.insert(50, (43, raw_mesh(4, &three_vertices(f32::NAN))));
    o.insert(
        12,
        (33, json!({ "m_GameObject": pptr(3), "m_Mesh": pptr(50) })),
    );
    let unsound = anim(&o, true).0["meshes"][0].clone();
    assert_eq!(
        (&unsound["cull"], &unsound["held"]),
        (&json!(1), &json!("meshDecode"))
    );
}

#[test]
fn a_bundle_mesh_carries_its_stored_box_and_one_without_a_box_carries_none() {
    let mut o = prefab("Torappu/Particles/Dissolve/Dissolve Add");
    let mut mesh = raw_mesh(4, &three_vertices(1.0));
    mesh["m_LocalAABB"] = json!({
        "m_Center": { "x": 2.0, "y": 2.0, "z": 0.0 },
        "m_Extent": { "x": 1.0, "y": 0.0, "z": 0.25 },
    });
    o.insert(50, (43, mesh));
    o.insert(
        12,
        (33, json!({ "m_GameObject": pptr(3), "m_Mesh": pptr(50) })),
    );
    let with = anim(&o, true).0["meshes"][0].clone();
    assert_eq!(with["aabb"], json!([2.0, 2.0, 0.0, 1.0, 0.0, 0.25]));
    assert!(with["builtinQuad"].is_null());
    o.get_mut(&50)
        .unwrap()
        .1
        .as_object_mut()
        .unwrap()
        .remove("m_LocalAABB");
    let without = anim(&o, true).0["meshes"][0].clone();
    assert!(without.get("aabb").is_none());
    assert_eq!(without["pos"], with["pos"]);
}

#[test]
fn a_mesh_or_trail_draws_in_its_material_s_queue_else_its_shader_s() {
    use unpacker::export::shader_map::{PassFactors, ShaderDraw, set_shader_draws};
    let (late, early) = (
        "Torappu/Particles-L2D/Dissolve/Dissolve Add",
        "Torappu/Particles-L2D/Dissolve/Dissolve AB",
    );
    let fixed = |v: f64| (v, "<noninit>".to_string(), None);
    set_shader_draws(HashMap::from([
        (
            late.to_string(),
            ShaderDraw {
                queue: Some(3100),
                blends: vec![[fixed(5.0), fixed(1.0)]],
                states: vec![PassFactors {
                    src: fixed(5.0),
                    dst: fixed(1.0),
                    src_a: fixed(0.0),
                    dst_a: fixed(10.0),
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
            early.to_string(),
            ShaderDraw {
                queue: Some(2999),
                blends: vec![[fixed(5.0), fixed(10.0)]],
                states: vec![PassFactors {
                    src: fixed(5.0),
                    dst: fixed(10.0),
                    src_a: fixed(5.0),
                    dst_a: fixed(10.0),
                    op: fixed(0.0),
                    op_a: fixed(0.0),
                    mask: fixed(15.0),
                    z_test: fixed(8.0),
                    z_write: fixed(0.0),
                    cull: fixed(2.0),
                }],
            },
        ),
    ]));
    let pass_of = |o: &Objects, name: &str| {
        let a = anim(o, true).0;
        a["meshes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["name"] == name)
            .unwrap()["pass"]
            .clone()
    };
    assert_eq!(
        pass_of(&prefab(late), "child"),
        json!({ "srcRGB": 5, "dstRGB": 1, "srcA": 0, "dstA": 10, "opRGB": 0, "opA": 0, "colorMask": 15, "zTest": 4, "zWrite": 0, "cull": 0 })
    );
    let mut tested = prefab(late);
    tested.get_mut(&10).unwrap().1["m_SavedProperties"]["m_Floats"]["_ZTest"] = json!(8.0);
    assert_eq!(pass_of(&tested, "child")["zTest"], json!(8));
    assert!(pass_of(&prefab("Torappu/Particles/Dissolve/Dissolve Add"), "child").is_null());
    let trail = trail_prefab(early);
    assert_eq!(pass_of(&trail, "trail")["zTest"], json!(8));
    assert_eq!(pass_of(&trail, "child")["cull"], json!(2));
    let queue = |o: &Objects, name: &str| {
        let a = anim(o, true).0;
        let found = a["meshes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|m| m["name"] == name)
            .unwrap();
        assert!(found["held"].is_null(), "{name} draws");
        found["queue"].clone()
    };
    assert_eq!(queue(&prefab(late), "child"), json!(3100));
    let mut own = prefab(late);
    own.get_mut(&10).unwrap().1["m_CustomRenderQueue"] = json!(3002);
    assert_eq!(queue(&own, "child"), json!(3002));
    let mut unset = prefab(late);
    unset.get_mut(&10).unwrap().1["m_CustomRenderQueue"] = json!(-1);
    assert_eq!(queue(&unset, "child"), json!(3100));
    assert_eq!(
        queue(&prefab("Torappu/Particles/Dissolve/Dissolve Add"), "child"),
        Value::Null
    );
    let trail = trail_prefab(early);
    assert_eq!(queue(&trail, "trail"), json!(2999));
    assert_eq!(queue(&trail, "child"), json!(2999));
}

#[test]
fn a_mesh_and_a_trail_carry_their_renderer_s_rank_and_material_names() {
    let mut o = trail_prefab("Torappu/Particles/Additive");
    o.get_mut(&11).unwrap().1["_entry"] = json!(4);
    o.get_mut(&70).unwrap().1["_entry"] = json!(1);
    let mat = &mut o.get_mut(&10).unwrap().1;
    mat["_ref"] = json!("CAB-a:10");
    mat["_shaderRef"] = json!("CAB-s:2");
    let (a, _) = anim(&o, false);
    let by_name = |name: &str| {
        let meshes = a["meshes"].as_array().unwrap();
        meshes.iter().find(|m| m["name"] == name).unwrap().clone()
    };
    for (name, entry) in [("child", 4), ("trail", 1)] {
        let m = by_name(name);
        assert_eq!(
            (&m["entry"], &m["materialKey"], &m["shaderKey"]),
            (&json!(entry), &json!("CAB-a:10"), &json!("CAB-s:2")),
            "{name}"
        );
    }
    let (plain, _) = anim(&trail_prefab("Torappu/Particles/Additive"), false);
    for m in plain["meshes"].as_array().unwrap() {
        assert!(
            m.get("entry").is_none()
                && m.get("materialKey").is_none()
                && m.get("shaderKey").is_none()
        );
    }
}

#[test]
fn a_clip_colour_its_trail_material_carries_reaches_the_trail_where_its_program_takes_it_and_is_held_elsewhere()
 {
    let track = |sys: usize, key: &str| json!({ "sys": [sys], "prop": "mat", "key": key, "at": 3, "rest": [1.0, 1.0, 1.0, 1.0] });
    let meta = |trail: Value, key: &str| {
        json!({
            "systems": [{ "name": "a", "trail": trail }, { "name": "b", "trail": { "ram": { "kind": "disturb" } } }],
            "anim": { "clips": [{ "tracks": [track(0, key), track(1, key), { "node": 2, "prop": "pos" }] }] },
        })
    };
    let run = |trail: Value, key: &str, target: &str| {
        let mut m = meta(trail, key);
        hold_trail_material_tracks(&mut m, &[7, 8], &[(target.to_string(), 0, 7)]);
        let held = m["systems"][0]["storyNeeds"]
            .as_array()
            .is_some_and(|n| n.iter().any(|x| x.as_str() == Some("trailMaterialTrack")));
        (held, m)
    };
    let ram = json!({ "ram": { "kind": "plainDisturb", "mainColor": [1.0, 1.0, 1.0, 0.0] } });
    let plain = json!({ "tint": [1.0, 1.0, 1.0, 1.0] });
    for (trail, key) in [
        (ram.clone(), "_MainColor"),
        (ram.clone(), "_Amount"),
        (plain.clone(), "_TintColor"),
    ] {
        let (held, m) = run(trail, key, key);
        assert!(!held, "{key}");
        let tracks = &m["anim"]["clips"][0]["tracks"];
        assert_eq!(tracks[0]["trail"], json!(true), "{key}");
        assert!(tracks[1].get("trail").is_none(), "{key}");
        assert!(tracks[2].get("trail").is_none(), "{key}");
        assert!(m["systems"][1].get("storyNeeds").is_none(), "{key}");
    }
    for (trail, key, target) in [
        (plain.clone(), "_MainColor", "_MainColor"),
        (ram.clone(), "_TintColor", "_TintColor"),
        (ram.clone(), "_MainTex_ST", "_MainTex_ST"),
        (json!({}), "_TintColor", "_TintColor"),
        (ram.clone(), "_MainColor", "_Amount"),
    ] {
        let (held, m) = run(trail, key, target);
        assert!(held, "{key} {target}");
        assert!(
            m["anim"]["clips"][0]["tracks"][0].get("trail").is_none(),
            "{key} {target}"
        );
    }
}

/// The prefab's quad on a grab program: `shader_ref` names the shader object, `floats` and `maps` what the material saved.
fn grab_prefab(
    shader: &str,
    shader_ref: &str,
    floats: Value,
    maps: &[(&str, i64)],
    keywords: &str,
) -> Objects {
    let mut o = prefab(shader);
    let mat = &mut o.get_mut(&10).unwrap().1;
    mat["_shaderRef"] = json!(shader_ref);
    mat["m_ShaderKeywords"] = json!(keywords);
    mat["m_SavedProperties"]["m_Floats"] = floats;
    mat["m_SavedProperties"]["m_TexEnvs"] = json!({});
    for (slot, pid) in maps {
        mat["m_SavedProperties"]["m_TexEnvs"][*slot] = json!({ "m_Texture": pptr(*pid), "m_Scale": { "x": 3.0, "y": 1.0 }, "m_Offset": { "x": 0.0, "y": 0.0 } });
    }
    o
}

const GRAB_SIMPLE_REF: &str = "CAB-1:-1758258675629777672";
const GRAB_ONCE_REF: &str = "CAB-1:4399242718276132190";

#[test]
fn a_grab_program_is_told_by_the_shader_object_not_its_name() {
    let kind = |r: &str| grab_kind(&json!({ "_shaderRef": r }));
    assert_eq!(kind(GRAB_SIMPLE_REF), Some("simple"));
    assert_eq!(kind(GRAB_ONCE_REF), Some("once"));
    assert_eq!(kind("CAB-1:-7666697749804746247"), None);
    assert_eq!(kind("CAB-1:3236814351434404707"), Some("l2d"));
    assert_eq!(kind("CAB-1:not a number"), None);
    assert_eq!(grab_kind(&json!({})), None);
}

#[test]
fn a_grab_material_reads_the_shaders_own_defaults_where_it_saved_nothing() {
    let mat = |floats: Value, colors: Value| json!({ "m_SavedProperties": { "m_Floats": floats, "m_Colors": colors } });
    assert_eq!(
        grab_values(&mat(json!({ "_Intensity": 0.04 }), json!({})), "simple"),
        json!({ "kind": "simple", "intensity": 0.04 })
    );
    let once = grab_values(&mat(json!({}), json!({})), "once");
    assert!(once.get("posWS").is_none());
    let l2d = grab_values(&mat(json!({}), json!({})), "l2d");
    assert_eq!(l2d["posWS"], json!([0.0, 0.0, 0.0]));
    assert_eq!(
        (l2d["dirMode"].clone(), l2d["center"].clone()),
        (json!(3.0), json!([0.5, 0.5, 1.0]))
    );
    let placed = grab_values(
        &mat(
            json!({}),
            json!({ "_ParticleSystemPositionWS": { "r": 1.0, "g": -2.0, "b": 0.5, "a": 9.0 } }),
        ),
        "l2d",
    );
    assert_eq!(placed["posWS"], json!([1.0, -2.0, 0.5]));
    assert_eq!(once["dirMode"], 3.0);
    assert_eq!(once["dir"], json!([1.0, 1.0, 1.0]));
    assert_eq!(once["center"], json!([0.5, 0.5, 1.0]));
    assert_eq!(once["dirUV"], json!([1.0, 1.0]));
    assert_eq!(once["centerUV"], json!([0.5, 0.5]));
    assert_eq!(
        (
            once["mask"].clone(),
            once["maskIntensity"].clone(),
            once["polar"].clone(),
            once["polarRadius"].clone(),
            once["invert"].clone()
        ),
        (json!(0.0), json!(1.0), json!(0.0), json!(1.0), json!(0.0))
    );
    assert_eq!(
        (once["noiseSpeed"].clone(), once["maskSpeed"].clone()),
        (json!([0.0, 0.0, 0.0, 0.0]), json!([0.0, 0.0, 0.0, 0.0]))
    );
    let set = grab_values(
        &mat(
            json!({ "_DirMode": 4.0, "_DisturbInvert": 1.0 }),
            json!({ "_DisturbCenter": { "r": 1.0, "g": 3.0, "b": 0.0, "a": 0.0 }, "_NoiseSpeed": { "r": -30.0, "g": -30.0, "b": 0.0, "a": 0.0 } }),
        ),
        "once",
    );
    assert_eq!(
        (
            set["dirMode"].clone(),
            set["invert"].clone(),
            set["center"].clone(),
            set["noiseSpeed"].clone()
        ),
        (
            json!(4.0),
            json!(1.0),
            json!([1.0, 3.0, 0.0]),
            json!([-30.0, -30.0, 0.0, 0.0])
        )
    );
}

/// A mesh renderer on a grab program the stage draws is a `grab` mesh: `One Zero`, its block, its maps' tilings, nothing held; the same material on another shader object, with a keyword, or with a map no bundle holds is held by name.
#[test]
fn a_grab_renderer_is_drawn_or_held_by_name() {
    let held_of = |o: &Objects| {
        let (a, s) = anim(o, true);
        let m = &a["meshes"][0];
        (
            m["program"].clone(),
            m["blend"].clone(),
            m["held"].clone(),
            s.skipped_shaders.len(),
        )
    };
    let ok = grab_prefab(
        "Torappu/Particles/Disturb/Disturb GrabPass",
        GRAB_SIMPLE_REF,
        json!({ "_Intensity": 0.04 }),
        &[],
        "",
    );
    assert_eq!(held_of(&ok), (json!("grab"), json!([1, 0]), Value::Null, 0));
    let (a, _) = anim(&ok, true);
    let mat = &a["meshes"][0]["mat"];
    assert_eq!(mat["grab"], json!({ "kind": "simple", "intensity": 0.04 }));
    assert_eq!(
        (mat["dist"].clone(), mat["aux"].clone(), mat["main"].clone()),
        (Value::Null, Value::Null, Value::Null)
    );
    assert_eq!(mat["distST"], json!([1.0, 1.0, 0.0, 0.0]));
    let once = grab_prefab(
        "Torappu/Particles/Disturb/Disturb GrabPassOnce",
        GRAB_ONCE_REF,
        json!({ "_DirMode": 2.0 }),
        &[],
        "",
    );
    assert_eq!(held_of(&once).0, json!("grab"));
    assert_eq!(
        anim(&once, true).0["meshes"][0]["mat"]["grab"]["kind"],
        "once"
    );
    let l2d = grab_prefab(
        "Torappu/Particles-L2D/Disturb/Disturb GrabPass",
        "CAB-1:3236814351434404707",
        json!({}),
        &[],
        "",
    );
    assert_eq!(
        held_of(&l2d),
        (json!("grab"), json!([1, 0]), Value::Null, 0)
    );
    let block = &anim(&l2d, true).0["meshes"][0]["mat"]["grab"];
    assert_eq!(
        (block["kind"].clone(), block["posWS"].clone()),
        (json!("l2d"), json!([0.0, 0.0, 0.0]))
    );
    let other = grab_prefab(
        "Torappu/Particles/Disturb/Disturb GrabPass",
        "CAB-1:-7666697749804746247",
        json!({}),
        &[],
        "",
    );
    assert_eq!(held_of(&other).2, json!("grabProgram"));
    let keyword = grab_prefab(
        "Torappu/Particles/Disturb/Disturb GrabPass",
        GRAB_SIMPLE_REF,
        json!({}),
        &[],
        "CUSTOMDATA",
    );
    assert_eq!(held_of(&keyword).2, json!("materialVariant"));
    let absent = grab_prefab(
        "Torappu/Particles/Disturb/Disturb GrabPass",
        GRAB_SIMPLE_REF,
        json!({}),
        &[("_DisturTex", 999)],
        "",
    );
    assert_eq!(held_of(&absent).2, json!("grabTexture"));
}
