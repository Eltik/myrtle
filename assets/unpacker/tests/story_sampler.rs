use std::collections::HashMap;

use base64::Engine;
use serde_json::{Value, json};
use unpacker::export::avg_effect::{adapt_systems, straight_sampled, turn_stretch_textures};
use unpacker::export::particles::{ParticleData, export_particles};

fn texture(settings: Option<Value>) -> Value {
    let mut t = json!({
        "m_Name": "t",
        "m_Width": 2,
        "m_Height": 2,
        "_decodedRGBA": base64::engine::general_purpose::STANDARD.encode([200u8; 16]),
    });
    if let Some(s) = settings {
        t["m_TextureSettings"] = s;
    }
    t
}

fn data(pid: i64, tex: Value, story: bool) -> ParticleData {
    ParticleData {
        json: json!({ "name": "s", "renderMode": "billboard" }),
        go_pid: 1,
        tex_val: Some(tex),
        alpha_val: None,
        tex_pid: Some(pid),
        tex_st: [1.0, 1.0, 0.0, 0.0],
        mat_tex_slots: None,
        trail_tex_val: None,
        trail_alpha_val: None,
        trail_tex_pid: None,
        trail_tex_st: [1.0, 1.0, 0.0, 0.0],
        ram: None,
        trail_ram: None,
        story_texs: Vec::new(),
        story,
    }
}

fn exported(tag: &str, particles: &[ParticleData]) -> Value {
    let dir = std::env::temp_dir().join(format!("story_sampler_{tag}_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(export_particles("e", particles, &dir, 1.0, None, None, &[], &HashMap::new()) > 0);
    let meta: Value =
        serde_json::from_slice(&std::fs::read(dir.join("e[particles].json")).unwrap()).unwrap();
    std::fs::remove_dir_all(&dir).ok();
    meta
}

#[test]
fn a_story_export_carries_each_textures_filter_and_both_wrap_axes() {
    let point = texture(Some(
        json!({ "m_FilterMode": 0, "m_WrapU": 0, "m_WrapV": 1, "m_Aniso": 0 }),
    ));
    let meta = exported(
        "story",
        &[data(10, point, true), data(11, texture(None), true)],
    );
    assert_eq!(meta["textureSampler"], json!([[0, 0, 1], [1, 0, 0]]));
    assert_eq!(meta["textureWrap"], json!([0, 0]));
}

#[test]
fn a_story_export_carries_a_mip_count_and_an_anisotropy_level_only_when_they_differ_from_one() {
    let settings =
        |aniso: i64| json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0, "m_Aniso": aniso });
    let with_mips = |mips: i64, aniso: i64| {
        let mut t = texture(Some(settings(aniso)));
        t["m_MipCount"] = json!(mips);
        t
    };
    let meta = exported(
        "levels",
        &[
            data(10, texture(Some(settings(2))), true),
            data(11, with_mips(6, 0), true),
            data(12, with_mips(1, 1), true),
            data(13, with_mips(7, 16), true),
        ],
    );
    assert_eq!(
        meta["textureSampler"],
        json!([[1, 0, 0, 1, 2], [1, 0, 0, 6], [1, 0, 0], [1, 0, 0, 7, 16]])
    );
}

#[test]
fn a_dynamic_illustration_export_carries_no_sampler_and_the_same_wrap() {
    let settings = json!({ "m_FilterMode": 0, "m_WrapU": 1, "m_WrapV": 0 });
    let story = exported("on", &[data(10, texture(Some(settings.clone())), true)]);
    let mut dyn_meta = exported("off", &[data(10, texture(Some(settings)), false)]);
    assert!(dyn_meta.get("textureSampler").is_none());
    assert_eq!(dyn_meta["textureWrap"], json!([1]));
    dyn_meta["textureSampler"] = story["textureSampler"].clone();
    assert_eq!(dyn_meta, story);
}

#[test]
fn sprite_and_mesh_heads_need_straight_sampling_and_ram_heads_only_with_a_point_texture() {
    let sampler = json!([[1, 0, 0], [0, 0, 0]]);
    let sprite = json!({ "tex": 0, "renderMode": "billboard" });
    let mesh = json!({ "tex": 0, "renderMode": "mesh" });
    let ram = json!({ "tex": 0, "renderMode": "billboard", "ram": { "mainTex": 0, "dissolveTex": null } });
    let ram_point = json!({ "tex": 0, "renderMode": "mesh", "ram": { "mainTex": 1 } });
    let dissolve = json!({ "tex": 0, "renderMode": "billboard", "vertexDissolve": { "tex": 0 } });
    let headless = json!({ "tex": 0, "renderMode": "none" });
    let untextured = json!({ "tex": null, "renderMode": "mesh" });
    let got: Vec<bool> = [
        &sprite,
        &mesh,
        &ram,
        &ram_point,
        &dissolve,
        &headless,
        &untextured,
    ]
    .iter()
    .map(|s| straight_sampled(s, &sampler))
    .collect();
    assert_eq!(got, [true, true, false, true, false, false, false]);
    assert!(!straight_sampled(&sprite, &Value::Null));
}

#[test]
fn adapt_systems_marks_straight_sampling_only_when_the_export_has_a_sampler() {
    let systems = json!([
        { "name": "a", "tex": 0, "renderMode": "billboard" },
        { "name": "b", "tex": 0, "renderMode": "billboard", "ram": { "mainTex": 0 } }
    ]);
    let needs = |m: &Value| -> Vec<Value> {
        m["systems"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| s["storyNeeds"].clone())
            .collect()
    };
    let mut with = json!({ "textureSampler": [[1, 0, 0]], "systems": systems.clone() });
    adapt_systems(&mut with);
    assert_eq!(
        needs(&with),
        [json!(["stepAge", "straightSample"]), json!(["stepAge"])]
    );
    let mut without = json!({ "systems": systems });
    adapt_systems(&mut without);
    assert_eq!(needs(&without), [json!(["stepAge"]), json!(["stepAge"])]);
}

#[test]
fn a_turned_stretch_texture_swaps_its_wrap_axes() {
    let dir = std::env::temp_dir().join(format!("story_sampler_turn_{}", std::process::id()));
    std::fs::create_dir_all(dir.join("tex")).unwrap();
    image::RgbaImage::from_pixel(2, 2, image::Rgba([9, 9, 9, 255]))
        .save(dir.join("tex/a.png"))
        .unwrap();
    let mut meta = json!({
        "textures": ["tex/a.png"],
        "textureWrap": [0],
        "textureSampler": [[0, 0, 1]],
        "textureCount": 1,
        "systems": [{ "name": "rain", "renderMode": "stretch", "tex": 0, "sheet": null }]
    });
    assert!(turn_stretch_textures(&mut meta, &dir).is_empty());
    assert_eq!(meta["textureSampler"], json!([[0, 0, 1], [0, 1, 0]]));
    assert_eq!(meta["textureWrap"], json!([0, 0]));
    std::fs::remove_dir_all(&dir).ok();
}
