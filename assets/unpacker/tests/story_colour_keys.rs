use std::collections::HashMap;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{camera_rolled, story_colour_draws};

fn gradient(colours: &[(i64, [f64; 3])], alphas: &[(i64, f64)], mode: i64) -> Value {
    let mut g =
        json!({ "m_Mode": mode, "m_NumColorKeys": colours.len(), "m_NumAlphaKeys": alphas.len() });
    for i in 0..8 {
        let c = colours.get(i).map_or([0.0; 3], |k| k.1);
        let a = alphas.get(i).map_or(0.0, |k| k.1);
        g[format!("key{i}")] = json!({ "r": c[0], "g": c[1], "b": c[2], "a": a });
        g[format!("ctime{i}")] = json!(colours.get(i).map_or(0, |k| k.0));
        g[format!("atime{i}")] = json!(alphas.get(i).map_or(0, |k| k.0));
    }
    g
}

fn system(state: i64, max: &Value, min: &Value) -> (Value, Value) {
    let ps = json!({
        "InitialModule": { "startColor": { "minMaxState": 0 } },
        "ColorModule": { "enabled": true, "gradient": { "minMaxState": state, "maxGradient": max, "minGradient": min } },
    });
    let sys = json!({ "colorOverLife": { "mode": "gradient", "stops": [] }, "startColor": { "mode": "color" } });
    (sys, ps)
}

fn needs(sys: &Value) -> Vec<String> {
    sys["storyNeeds"]
        .as_array()
        .map(|l| {
            l.iter()
                .filter_map(|v| v.as_str().map(String::from))
                .collect()
        })
        .unwrap_or_default()
}

#[test]
fn a_gradient_carries_its_raw_key_tracks_and_its_mode() {
    let blend = gradient(
        &[(0, [1.0, 0.5, 0.25]), (65535, [0.0, 0.0, 1.0])],
        &[(0, 0.0), (7090, 1.0), (65535, 0.0)],
        0,
    );
    let (mut sys, ps) = system(1, &blend, &blend);
    story_colour_draws(&mut sys, &ps);
    assert_eq!(
        sys["colorOverLife"]["keys"]["c"],
        json!([[0, 1.0, 0.5, 0.25], [65535, 0.0, 0.0, 1.0]])
    );
    assert_eq!(
        sys["colorOverLife"]["keys"]["a"],
        json!([[0, 0.0], [7090, 1.0], [65535, 0.0]])
    );
    assert!(sys["colorOverLife"]["keys"].get("fixed").is_none());
    assert!(sys["colorOverLife"].get("keysMin").is_none());
    assert!(needs(&sys).is_empty());
    let fixed = gradient(
        &[(0, [1.0; 3]), (65535, [1.0; 3])],
        &[(0, 1.0), (65535, 0.0)],
        1,
    );
    let (mut sys, ps) = system(1, &fixed, &fixed);
    story_colour_draws(&mut sys, &ps);
    assert_eq!(sys["colorOverLife"]["keys"]["fixed"], json!(true));
    assert!(needs(&sys).is_empty());
}

#[test]
fn two_gradients_carry_both_and_hold_a_fixed_one() {
    let hi = gradient(
        &[(0, [1.0; 3]), (65535, [1.0; 3])],
        &[(0, 1.0), (65535, 0.0)],
        0,
    );
    let lo = gradient(
        &[(0, [0.0; 3]), (65535, [0.0; 3])],
        &[(0, 0.5), (65535, 0.0)],
        0,
    );
    let (mut sys, ps) = system(3, &hi, &lo);
    story_colour_draws(&mut sys, &ps);
    assert_eq!(
        sys["colorOverLife"]["keys"]["a"],
        json!([[0, 1.0], [65535, 0.0]])
    );
    assert_eq!(
        sys["colorOverLife"]["keysMin"]["a"],
        json!([[0, 0.5], [65535, 0.0]])
    );
    assert_eq!(needs(&sys), ["colorTwoGradients"]);
    let fixed = gradient(
        &[(0, [0.0; 3]), (65535, [0.0; 3])],
        &[(0, 0.5), (65535, 0.0)],
        1,
    );
    let (mut sys, ps) = system(3, &hi, &fixed);
    story_colour_draws(&mut sys, &ps);
    assert!(needs(&sys).contains(&"colorFixedPair".to_string()));
}

#[test]
fn thirteen_key_times_and_the_other_states_are_held() {
    let colours: Vec<(i64, [f64; 3])> = (0..8).map(|i| (i * 1000, [1.0; 3])).collect();
    let twelve: Vec<(i64, f64)> = (0..4).map(|i| (500 + i * 1000, 1.0)).collect();
    let thirteen: Vec<(i64, f64)> = (0..5).map(|i| (500 + i * 1000, 1.0)).collect();
    let (mut sys, ps) = system(1, &gradient(&colours, &twelve, 0), &Value::Null);
    story_colour_draws(&mut sys, &ps);
    assert!(needs(&sys).is_empty());
    let (mut sys, ps) = system(1, &gradient(&colours, &thirteen, 0), &Value::Null);
    story_colour_draws(&mut sys, &ps);
    assert_eq!(needs(&sys), ["colorKeyTimes"]);
    for state in [0, 2, 4] {
        let (mut sys, ps) = system(state, &Value::Null, &Value::Null);
        story_colour_draws(&mut sys, &ps);
        assert_eq!(needs(&sys), ["colorState"], "state {state}");
    }
}

#[test]
fn a_rolled_camera_in_the_prefab_is_seen() {
    let prefab = |z: f64, w: f64| -> HashMap<i64, (i32, Value)> {
        HashMap::from([
            (1, (1, json!({}))),
            (
                2,
                (
                    4,
                    json!({ "m_GameObject": { "m_PathID": 1 }, "m_LocalRotation": { "x": 0.0, "y": 0.0, "z": z, "w": w }, "m_Father": { "m_PathID": 0 } }),
                ),
            ),
            (3, (20, json!({ "m_GameObject": { "m_PathID": 1 } }))),
        ])
    };
    assert!(!camera_rolled(&prefab(0.0, 1.0)));
    assert!(camera_rolled(&prefab(0.258_819, 0.965_926)));
    assert!(!camera_rolled(&HashMap::new()));
}
