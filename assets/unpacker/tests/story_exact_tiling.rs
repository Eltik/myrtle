use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    UI_SPRITE_PROGRAM, adapt_systems, aniso_gaps, mip_gaps, plain_streams, turn_stretch_textures,
    ui_head_holds, wrap_gaps,
};
use unpacker::export::particles::texture_sampler_entry;

fn needs(s: &Value) -> Vec<String> {
    serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default()
}

#[test]
fn the_turn_leaves_an_exact_tiling_head_on_its_own_texture_and_tiling() {
    let dir = std::env::temp_dir().join(format!("story_exact_tiling_{}", std::process::id()));
    std::fs::create_dir_all(dir.join("tex")).unwrap();
    image::RgbaImage::from_fn(2, 2, |x, y| {
        let v = [[1u8, 2], [3, 4]][y as usize][x as usize];
        image::Rgba([v, v, v, 255])
    })
    .save(dir.join("tex/a.png"))
    .unwrap();
    let mut meta = json!({
        "textures": ["tex/a.png"],
        "textureWrap": [0],
        "textureSampler": [[1, 0, 0]],
        "textureCount": 1,
        "systems": [
            { "name": "ray", "renderMode": "stretch", "tex": 0, "sheet": null,
              "mainST": [1.0, 0.5, 0.0, 0.5], "exactST": true },
            { "name": "rain", "renderMode": "stretch", "tex": 0, "sheet": null }
        ]
    });
    assert!(turn_stretch_textures(&mut meta, &dir).is_empty());
    let (ray, rain) = (&meta["systems"][0], &meta["systems"][1]);
    assert_eq!(ray["tex"], json!(0));
    assert_eq!(ray["mainST"], json!([1.0, 0.5, 0.0, 0.5]));
    assert_eq!(rain["tex"], json!(1));
    assert_eq!(meta["textureSampler"], json!([[1, 0, 0], [1, 0, 0]]));
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn an_exact_tiling_head_is_held_on_a_wrap_the_readers_sampler_does_not_have() {
    let sampler = json!([[1, 0, 0], [1, 1, 1], [1, 2, 2], [1, 3, 3], [1, 0, 1]]);
    for (tex, exact, want) in [
        (0, true, vec![]),
        (1, true, vec![]),
        (2, true, vec![]),
        (3, true, vec!["mainSTWrap"]),
        (4, true, vec!["wrapAxes"]),
        (3, false, vec![]),
        (9, true, vec!["mainSTWrap"]),
    ] {
        let mut s = json!({ "renderMode": "stretch", "tex": tex });
        if exact {
            s["exactST"] = json!(true);
        }
        assert_eq!(wrap_gaps(&s, &sampler), want, "{tex} {exact}");
    }
}

#[test]
fn a_stage_texture_with_more_than_one_mip_holds_its_system_and_a_ui_system_keeps_its_own_hold() {
    let sampler = json!([[1, 0, 0], [1, 0, 0, 4], [1, 0, 0, 1], [1, 0, 0, null]]);
    for (s, want) in [
        (json!({ "tex": 0 }), None),
        (json!({ "tex": 2 }), None),
        (json!({ "tex": 1 }), Some("textureMips")),
        (json!({ "tex": 3 }), Some("textureMips")),
        (
            json!({ "tex": 0, "trail": { "tex": 1 } }),
            Some("textureMips"),
        ),
        (
            json!({ "tex": 0, "ram": { "mainTex": 0, "disturbTex": 1 } }),
            Some("textureMips"),
        ),
        (
            json!({ "tex": 0, "trail": { "ram": { "dissolveTex": 1 } } }),
            Some("textureMips"),
        ),
        (
            json!({ "tex": 0, "vertexDissolve": { "tex": 1 } }),
            Some("textureMips"),
        ),
        (json!({ "tex": null, "ram": null }), None),
        (json!({ "tex": 1, "uiNode": 3 }), None),
    ] {
        assert_eq!(mip_gaps(&s, &sampler), want, "{s}");
    }
}

#[test]
fn a_ui_sprite_head_whose_texture_wraps_its_two_axes_differently_is_held() {
    let m = json!({
        "_shaderName": UI_SPRITE_PROGRAM,
        "m_SavedProperties": {
            "m_Colors": { "_TintColor": { "r": 0.5, "g": 0.5, "b": 0.5, "a": 1.0 } },
            "m_Floats": { "_ColorMask": 15.0, "_StencilComp": 8.0, "_StencilOp": 0.0 },
        },
    });
    for (sampler, split) in [
        (json!([1, 0, 1]), true),
        (json!([1, 1, 0]), true),
        (json!([1, 0, 0]), false),
        (json!([1, 1, 1]), false),
        (json!([1, 2, 2]), false),
    ] {
        let mut s = json!({ "tex": 0, "blend": "normal", "renderMode": "billboard" });
        ui_head_holds(&mut s, Some(&m), Some([5, 10]), Some(&sampler));
        let n = needs(&s);
        assert!(n.contains(&"uiHeadBlend".to_string()), "{sampler}");
        assert_eq!(n.contains(&"wrapAxes".to_string()), split, "{sampler}");
    }
}

/// Every float the exporter writes is an f32 widened to f64, printed as the shortest decimal that reads back to that f64; the exporter's own re-read (serde_json's default parser) may land a few f64 units away, which rounds back to the f32 since that is far inside half an f32 unit.
#[test]
fn a_story_material_float_comes_back_to_its_own_single_after_the_exporters_json_round_trip() {
    let mut values = vec![
        0.0_f32,
        -0.0,
        f32::from_bits(1),
        f32::from_bits(0x007f_ffff),
        f32::MIN_POSITIVE,
        0.1,
        0.2,
        1.0 / 3.0,
        0.33,
        0.01,
        1.0 - f32::EPSILON / 2.0,
        1.0,
        1.0 + f32::EPSILON,
        1.382_353,
        16_777_215.0,
        f32::MAX,
        -f32::MAX,
    ];
    values.extend(
        (0..0x7f80_0000_u32)
            .step_by(65_537)
            .flat_map(|b| [f32::from_bits(b), -f32::from_bits(b)]),
    );
    for x in values {
        let text = serde_json::to_string(&json!(f64::from(x))).unwrap();
        let back = serde_json::from_str::<Value>(&text)
            .unwrap()
            .as_f64()
            .unwrap();
        assert!(
            (back - f64::from(x)).abs() <= 4.0 * f64::EPSILON * f64::from(x).abs(),
            "{x:e} {text} {back:e}"
        );
        assert_eq!(
            (back as f32).to_bits(),
            x.to_bits(),
            "{x:e} {text} {back:e}"
        );
    }
    let re_read = serde_json::from_str::<Value>("1.3823529481887817")
        .unwrap()
        .as_f64()
        .unwrap();
    assert_eq!((re_read as f32).to_bits(), 1.382_353_f32.to_bits());
}

#[test]
fn a_plain_head_is_drawn_only_from_streams_that_put_the_uv_in_the_first_texcoord() {
    let on =
        |streams: Value| json!({ "m_UseCustomVertexStreams": true, "m_VertexStreams": streams });
    for (renderer, want) in [
        (json!({}), true),
        (
            json!({ "m_UseCustomVertexStreams": false, "m_VertexStreams": [0, 3, 10, 4] }),
            true,
        ),
        (on(json!([0, 1, 3, 4])), true),
        (on(json!([0, 1, 3, 4, 34, 38])), true),
        (
            json!({ "m_UseCustomVertexStreams": 1, "m_VertexStreams": [0, 3, 4] }),
            true,
        ),
        (on(json!([0, 3, 10, 4])), false),
        (on(json!([0, 1, 3, 5, 4])), false),
        (on(json!([0, 1, 4])), false),
        (on(json!([1, 3, 4])), false),
        (on(json!([0, 1, 3])), false),
        (on(json!([])), false),
        (json!({ "m_UseCustomVertexStreams": true }), false),
    ] {
        assert_eq!(plain_streams(&renderer), want, "{renderer}");
    }
}

#[test]
fn adapting_holds_no_system_for_a_texture_a_head_and_a_uvtween_slot_share_whatever_its_wrap() {
    for wrap in [0, 1, 2] {
        let mut meta = json!({ "textures": [], "textureSampler": [[1, wrap, wrap]], "systems": [
            { "name": "head", "renderMode": "billboard", "tex": 0, "exactST": true },
            { "name": "tween", "renderMode": "billboard", "ram": { "kind": "uvTween", "mainTex": 0, "dissolveTex": 0 } },
            { "name": "headless", "renderMode": "none", "tex": 0, "trail": { "ram": { "kind": "uvTween", "mainTex": 0 } } },
            { "name": "dissolving", "renderMode": "billboard", "tex": null, "vertexDissolve": { "tex": 0 } },
        ] });
        adapt_systems(&mut meta);
        for s in meta["systems"].as_array().unwrap() {
            assert!(
                needs(s).iter().all(|n| !n.starts_with("wrap")),
                "wrap {wrap}: {s}"
            );
        }
    }
}

#[test]
fn adapting_holds_a_system_drawing_an_anisotropic_texture() {
    let mut meta = json!({ "textures": [], "textureSampler": [[1, 0, 0], [1, 0, 0, 1, 4]], "systems": [
        { "name": "flat", "renderMode": "billboard", "tex": 0 },
        { "name": "aniso", "renderMode": "billboard", "tex": 1 },
    ] });
    adapt_systems(&mut meta);
    let held: Vec<bool> = meta["systems"]
        .as_array()
        .unwrap()
        .iter()
        .map(|s| needs(s).contains(&"textureAniso".to_string()))
        .collect();
    assert_eq!(held, [false, true]);
}

#[test]
fn a_stage_texture_above_one_anisotropy_level_holds_its_system_and_an_absent_level_is_drawn() {
    let sampler = json!([
        [1, 0, 0],
        [1, 0, 0, 1],
        [1, 0, 0, 1, 2],
        [1, 0, 0, 4, 16],
        [1, 0, 0, 1, 1],
        [1, 0, 0, 1, null]
    ]);
    for (s, want) in [
        (json!({ "tex": 0 }), None),
        (json!({ "tex": 1 }), None),
        (json!({ "tex": 4 }), None),
        (json!({ "tex": 2 }), Some("textureAniso")),
        (json!({ "tex": 3 }), Some("textureAniso")),
        (json!({ "tex": 5 }), Some("textureAniso")),
        (
            json!({ "tex": 0, "trail": { "tex": 2 } }),
            Some("textureAniso"),
        ),
        (
            json!({ "tex": 0, "ram": { "mainTex": 0, "disturbTex": 2 } }),
            Some("textureAniso"),
        ),
        (
            json!({ "tex": 0, "trail": { "ram": { "dissolveTex": 3 } } }),
            Some("textureAniso"),
        ),
        (
            json!({ "tex": 0, "vertexDissolve": { "tex": 2 } }),
            Some("textureAniso"),
        ),
        (json!({ "tex": null, "ram": null }), None),
        (json!({ "tex": 2, "uiNode": 3 }), None),
    ] {
        assert_eq!(aniso_gaps(&s, &sampler), want, "{s}");
    }
}

#[test]
fn a_texture_sampler_entry_carries_the_mip_count_and_the_anisotropy_level_only_when_they_differ_from_one()
 {
    let tex = |mips: Value, settings: Value| {
        let mut t = json!({ "m_Name": "t", "m_TextureSettings": settings });
        if !mips.is_null() {
            t["m_MipCount"] = mips;
        }
        t
    };
    for (t, want) in [
        (
            tex(
                json!(1),
                json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 1, "m_Aniso": 1 }),
            ),
            json!([1, 0, 1]),
        ),
        (
            tex(
                json!(1),
                json!({ "m_FilterMode": 2, "m_WrapU": 1, "m_WrapV": 1, "m_Aniso": 0 }),
            ),
            json!([2, 1, 1]),
        ),
        (
            tex(json!(1), json!({ "m_FilterMode": 0, "m_WrapU": 2 })),
            json!([0, 2, 2]),
        ),
        (
            tex(
                json!(1),
                json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0, "m_Aniso": 2 }),
            ),
            json!([1, 0, 0, 1, 2]),
        ),
        (
            tex(
                json!(7),
                json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0, "m_Aniso": 16 }),
            ),
            json!([1, 0, 0, 7, 16]),
        ),
        (
            tex(
                Value::Null,
                json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0, "m_Aniso": 4 }),
            ),
            json!([1, 0, 0, 1, 4]),
        ),
        (
            tex(
                json!(4),
                json!({ "m_FilterMode": 1, "m_WrapU": 0, "m_WrapV": 0, "m_Aniso": 0 }),
            ),
            json!([1, 0, 0, 4]),
        ),
        (json!({ "m_Name": "bare" }), json!([1, 0, 0])),
    ] {
        assert_eq!(json!(texture_sampler_entry(&t)), want, "{t}");
    }
}
