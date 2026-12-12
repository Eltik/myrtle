use serde_json::{Value, json};
use unpacker::export::avg_effect::{
    adapt_systems, custom_payload, disturb_v_live, unsent_streams_moot,
};
use unpacker::export::particles::{rotates_uv, sent_vertex_streams, uv2_payload_at};

fn needs(s: &Value) -> Vec<String> {
    let all: Vec<String> = serde_json::from_value(s["storyNeeds"].clone()).unwrap_or_default();
    all.into_iter().filter(|n| n != "stepAge").collect()
}

#[test]
fn uv2_lands_where_unity_packs_it_in_list_order() {
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 34, 36, 5]), Some(6));
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 5, 34]), Some(0));
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 35, 5]), None);
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 34, 38, 5]), None);
    assert_eq!(uv2_payload_at(&[0, 1, 3, 5, 4]), None);
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 10, 5]), None);
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 34]), None);
    assert_eq!(uv2_payload_at(&[0, 1, 3, 4, 6, 5]), None);
}

#[test]
fn custom_streams_off_send_unitys_default_list() {
    assert_eq!(
        sent_vertex_streams(
            &json!({ "m_UseCustomVertexStreams": false, "m_VertexStreams": [0, 5] })
        ),
        vec![0, 1, 3, 4]
    );
    assert_eq!(
        sent_vertex_streams(
            &json!({ "m_UseCustomVertexStreams": 1, "m_VertexStreams": [0, 3, 4, 5] })
        ),
        vec![0, 3, 4, 5]
    );
}

fn ram(extra: Value) -> Value {
    let mut s = json!({ "name": "s", "renderMode": "billboard", "ram": { "kind": "disturb", "mainTex": 0, "uvRot": [0.0, 0.0, 0.0, 0.0] } });
    for (k, v) in extra.as_object().unwrap() {
        s[k] = v.clone();
    }
    s
}

#[test]
fn a_story_ram_system_needs_the_payload_only_when_it_moves_a_lookup() {
    assert!(custom_payload(&ram(
        json!({ "ramMainUVCurve": [[0.0, 0.0, 0.0], [1.0, 0.5, 0.0]] })
    )));
    assert!(!custom_payload(&ram(
        json!({ "ramMainUVCurve": [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0]] })
    )));
    assert!(custom_payload(&ram(
        json!({ "ramDisturbUVCurve": [[0.0, 0.0, 0.3]] })
    )));
    assert!(custom_payload(&ram(
        json!({ "ramDisturbIntensityCurve": [{ "t": 0.0, "v": 0.2 }] })
    )));
    assert!(!custom_payload(&ram(
        json!({ "ramDissolveUVCurve": [[0.0, 0.1, 0.0]] })
    )));
    let mut turned = ram(json!({ "ramDissolveUVCurve": [[0.0, 0.1, 0.0]] }));
    turned["ram"]["uvRot"] = json!([0.0, 90.0, 0.0, 0.0]);
    assert!(custom_payload(&turned));
    assert!(custom_payload(&ram(json!({ "mesh": { "uv2At": 6 } }))));
    let mut plain = ram(json!({ "ramMainUVCurve": [[0.0, 0.5, 0.0]] }));
    plain["ram"] = Value::Null;
    assert!(!custom_payload(&plain));
}

#[test]
fn adapting_a_story_export_turns_the_intensity_curve_into_points_and_flags_the_payload() {
    let mut meta = json!({ "textures": [], "textureSampler": [[1, 0, 0]], "systems": [
        ram(json!({ "ramDisturbIntensityCurve": [[0.0, 0.25], [1.0, 0.75]] })),
        ram(json!({})),
    ] });
    adapt_systems(&mut meta);
    assert_eq!(
        meta["systems"][0]["ramDisturbIntensityCurve"],
        json!([{ "t": 0.0, "v": 0.25 }, { "t": 1.0, "v": 0.75 }])
    );
    assert_eq!(
        needs(&meta["systems"][0]),
        vec!["customPayload".to_string()]
    );
    assert!(needs(&meta["systems"][1]).is_empty());
}

#[test]
fn an_unsent_stream_is_moot_under_repeat_with_the_black_disturb_default() {
    let sampler = json!([[1, 0, 0], [1, 1, 1]]);
    let held = |main: i64, disturb: Value| {
        let mut s = ram(json!({ "storyNeeds": ["customStreamUnsent"] }));
        s["ram"]["mainTex"] = json!(main);
        s["ram"]["disturbTex"] = disturb;
        s
    };
    assert!(unsent_streams_moot(&held(0, Value::Null), &sampler));
    assert!(!unsent_streams_moot(&held(1, Value::Null), &sampler));
    assert!(!unsent_streams_moot(&held(0, json!(1)), &sampler));
    let mut free = held(0, Value::Null);
    free["storyNeeds"] = json!(["volRange"]);
    assert!(!unsent_streams_moot(&free, &sampler));

    let mut meta = json!({ "textures": [], "textureSampler": sampler, "systems": [held(0, Value::Null), held(0, json!(1))] });
    meta["systems"][0]["storyNeeds"] = json!(["customStreamUnsent", "volRange"]);
    adapt_systems(&mut meta);
    assert_eq!(needs(&meta["systems"][0]), vec!["volRange".to_string()]);
    assert_eq!(
        needs(&meta["systems"][1]),
        vec!["customStreamUnsent".to_string()]
    );
    let mut meta =
        json!({ "textures": [], "textureSampler": sampler, "systems": [held(0, Value::Null)] });
    adapt_systems(&mut meta);
    assert!(needs(&meta["systems"][0]).is_empty());
}

#[test]
fn an_unsent_stream_is_moot_when_neither_lookup_takes_the_disturb() {
    let sampler = json!([[1, 0, 0], [1, 1, 1]]);
    let held = |main_inf: f64, diss_inf: f64, xy: Value| {
        let mut s = ram(json!({ "storyNeeds": ["customStreamUnsent"] }));
        s["ram"]["disturbTex"] = json!(1);
        s["ram"]["disturbInfluenceMainUV"] = json!(main_inf);
        s["ram"]["disturbInfluenceDissolveUV"] = json!(diss_inf);
        s["ram"]["disturbInfluenceDissolveUVxy"] = xy;
        s
    };
    assert!(unsent_streams_moot(&held(0.0, 0.0, Value::Null), &sampler));
    assert!(!unsent_streams_moot(&held(0.5, 0.0, Value::Null), &sampler));
    assert!(!unsent_streams_moot(&held(0.0, 0.5, Value::Null), &sampler));
    assert!(!unsent_streams_moot(
        &held(0.0, 0.0, json!([0.0, 0.3])),
        &sampler
    ));
    let mut clamp_v = held(0.0, 0.0, Value::Null);
    clamp_v["ram"]["mainTex"] = json!(1);
    assert!(!unsent_streams_moot(&clamp_v, &sampler));
}

#[test]
fn a_turned_lookup_needs_uv_rotation() {
    let mut meta = json!({ "textures": [], "textureSampler": [], "systems": [
        ram(json!({})),
        ram(json!({ "ram": { "kind": "plainDisturb", "mainTex": 0, "uvRot": [0.0, 0.0, 90.0, 0.0] } })),
        ram(json!({ "ram": { "kind": "disturb", "mainTex": 0, "uvRot": [0.0, -45.0, 0.0, 0.0] } })),
    ] });
    adapt_systems(&mut meta);
    assert!(needs(&meta["systems"][0]).is_empty());
    assert_eq!(needs(&meta["systems"][1]), vec!["uvRotation".to_string()]);
    assert_eq!(needs(&meta["systems"][2]), vec!["uvRotation".to_string()]);
}

#[test]
fn only_the_disturb_custom_data_programs_read_the_rotation() {
    for s in [
        "Torappu/Particles/Ram/Disturb(CustomData)",
        "Torappu/Particles-L2D/Ram/VertexDisturb(CustomData)",
        "Torappu/Particles/Disturb/Disturb(CustomData)",
        "Torappu/Particles/Disturb/Disturb(CustomData-RT)",
        "Torappu/Particles/ZDistort/Disturb(CustomData)",
        "Torappu/UI/Ram/Disturb(CustomData)",
    ] {
        assert!(rotates_uv(s), "{s}");
    }
    for s in [
        "Torappu/Particles-L2D/Dissolve/Dissolve AB Double",
        "Torappu/Particles/Dissolve/Dissolve(CustomData)",
        "Torappu/Particles/Disturb/Disturb",
        "Torappu/Particles/Disturb/Disturb Anchor",
        "Torappu/Particles/Additive",
    ] {
        assert!(!rotates_uv(s), "{s}");
    }
}

#[test]
fn a_disturb_offset_with_a_v_part_needs_the_v_sign() {
    let sys = |kind: &str, iv: f64, curve: Value, main: f64, diss: f64, tex: Value| {
        ram(json!({ "ramDisturbIntensityCurve": curve, "ram": {
            "kind": kind, "mainTex": 0, "disturbTex": tex, "intensityV": iv,
            "disturbInfluenceMainUV": main, "disturbInfluenceDissolveUV": diss } }))
    };
    let pts = json!([{ "t": 0.0, "v": 0.0 }, { "t": 1.0, "v": 0.4 }]);
    assert!(disturb_v_live(&sys(
        "disturb",
        0.2,
        Value::Null,
        1.0,
        0.0,
        json!(1)
    )));
    assert!(disturb_v_live(&sys(
        "plainDisturb",
        0.0,
        pts.clone(),
        0.0,
        0.5,
        json!(1)
    )));
    assert!(disturb_v_live(&sys(
        "vertexDisturb",
        -0.1,
        Value::Null,
        1.0,
        0.0,
        json!(1)
    )));
    assert!(!disturb_v_live(&sys(
        "disturb",
        0.0,
        Value::Null,
        1.0,
        1.0,
        json!(1)
    )));
    assert!(!disturb_v_live(&sys(
        "disturb",
        0.0,
        json!([{ "t": 0.0, "v": 0.0 }]),
        1.0,
        0.0,
        json!(1)
    )));
    assert!(!disturb_v_live(&sys(
        "disturb",
        0.2,
        Value::Null,
        0.0,
        0.0,
        json!(1)
    )));
    assert!(!disturb_v_live(&sys(
        "disturb",
        0.2,
        Value::Null,
        1.0,
        0.0,
        Value::Null
    )));
    assert!(!disturb_v_live(&sys(
        "anchor",
        0.2,
        Value::Null,
        1.0,
        0.0,
        json!(1)
    )));
    assert!(!disturb_v_live(&sys(
        "origin",
        0.2,
        Value::Null,
        1.0,
        0.0,
        json!(1)
    )));

    let mut meta = json!({ "textures": [], "textureSampler": [], "systems": [
        sys("disturb", 0.2, Value::Null, 1.0, 0.0, json!(1)),
        sys("anchor", 0.2, Value::Null, 1.0, 0.0, json!(1)),
    ] });
    adapt_systems(&mut meta);
    assert_eq!(needs(&meta["systems"][0]), vec!["disturbV".to_string()]);
    assert!(needs(&meta["systems"][1]).is_empty());
}

#[test]
fn a_prewarmed_looping_system_needs_the_story_prewarm() {
    let mut meta = json!({ "textures": [], "textureSampler": [], "systems": [
        ram(json!({ "prewarm": true, "looping": true })),
        ram(json!({ "prewarm": true, "looping": false })),
        ram(json!({ "looping": true })),
    ] });
    adapt_systems(&mut meta);
    assert_eq!(needs(&meta["systems"][0]), vec!["storyPrewarm".to_string()]);
    assert!(needs(&meta["systems"][1]).is_empty());
    assert!(needs(&meta["systems"][2]).is_empty());
}
