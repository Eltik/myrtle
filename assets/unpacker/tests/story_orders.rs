use std::collections::HashMap;
use std::path::Path;

use serde_json::{Value, json};
use unpacker::export::avg_effect::{Options, export_effect, export_fx_roots, renderer_orders};

type Objects = HashMap<i64, (i32, Value)>;

fn pptr(pid: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": pid })
}

fn node(o: &mut Objects, go: i64, tf: i64, father: i64, name: &str) {
    o.insert(go, (1, json!({ "m_Name": name, "m_IsActive": true })));
    o.insert(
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

fn renderer(o: &mut Objects, pid: i64, class: i32, go: i64, order: i64, enabled: bool) {
    o.insert(
        pid,
        (
            class,
            json!({ "m_GameObject": pptr(go), "m_SortingOrder": order, "m_Enabled": enabled }),
        ),
    );
}

/// Root 1 holds a child 2; root 3 stands alone.
fn two_roots() -> Objects {
    let mut o = Objects::new();
    node(&mut o, 1, 11, 0, "AVG_a");
    node(&mut o, 2, 12, 11, "kid");
    node(&mut o, 3, 13, 0, "AVG_b");
    renderer(&mut o, 20, 199, 1, 0, false);
    renderer(&mut o, 21, 199, 2, 5, true);
    renderer(&mut o, 22, 23, 2, -3, true);
    renderer(&mut o, 23, 96, 2, 5, true);
    renderer(&mut o, 24, 199, 3, 40, true);
    renderer(&mut o, 25, 223, 2, 77, true);
    o
}

#[test]
fn every_renderer_of_a_root_gives_its_order_once_ascending() {
    let o = two_roots();
    assert_eq!(renderer_orders(&o, Some(1)), vec![-3, 0, 5]);
    assert_eq!(renderer_orders(&o, Some(3)), vec![40]);
    assert_eq!(renderer_orders(&o, None), vec![-3, 0, 5, 40]);
    assert_eq!(renderer_orders(&o, Some(9)), Vec::<i64>::new());
}

#[test]
fn each_renderer_class_counts_and_no_other_component_does() {
    for class in [23, 96, 120, 137, 199, 212] {
        let mut o = Objects::new();
        node(&mut o, 1, 11, 0, "AVG_a");
        renderer(&mut o, 20, class, 1, 9, true);
        assert_eq!(renderer_orders(&o, Some(1)), vec![9], "class {class}");
    }
    for class in [1, 4, 114, 198, 223, 225] {
        let mut o = Objects::new();
        node(&mut o, 1, 11, 0, "AVG_a");
        renderer(&mut o, 20, class, 1, 9, true);
        assert!(renderer_orders(&o, None).is_empty(), "class {class}");
    }
}

#[test]
fn a_prefab_header_lists_the_orders_of_its_whole_file() {
    let o = two_roots();
    let out = std::env::temp_dir().join(format!("story_orders_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&out);
    let rel = Path::new("spine/avg/effects/background/avg_a");
    let _ = export_effect(&o, &HashMap::new(), &out, rel, Options::default());
    let meta: Value = serde_json::from_slice(
        &std::fs::read(out.join(rel).join("avg_a[particles].json")).expect("header"),
    )
    .unwrap();
    assert_eq!(meta["effect"]["orders"], json!([-3, 0, 5, 40]));
    let _ = std::fs::remove_dir_all(&out);
}

#[test]
fn a_battle_root_header_lists_only_its_own_orders() {
    let mut o = two_roots();
    for (pid, go) in [(30, 2), (31, 3)] {
        o.insert(
            pid,
            (
                198,
                json!({
                    "m_GameObject": pptr(go),
                    "lengthInSec": 1.0,
                    "looping": true,
                    "InitialModule": {
                        "enabled": true,
                        "maxNumParticles": 5,
                        "startLifetime": { "minMaxState": 0, "scalar": 1.0 },
                        "startSpeed": { "minMaxState": 0, "scalar": 0.0 },
                        "startSize": { "minMaxState": 0, "scalar": 0.1 },
                    },
                    "EmissionModule": { "enabled": true, "rateOverTime": { "minMaxState": 0, "scalar": 5.0 }, "m_Bursts": [] },
                }),
            ),
        );
    }
    let out = std::env::temp_dir().join(format!("story_orders_fx_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&out);
    let got = export_fx_roots(
        &o,
        &HashMap::new(),
        &out,
        Path::new("fx"),
        Options::default(),
    );
    let by: HashMap<&str, &Vec<i64>> = got.iter().map(|(n, s)| (n.as_str(), &s.orders)).collect();
    assert_eq!(by["avg_a"], &vec![-3, 0, 5]);
    assert_eq!(by["avg_b"], &vec![40]);
    for (stem, want) in [("avg_a", json!([-3, 0, 5])), ("avg_b", json!([40]))] {
        let path = out.join(format!("fx/{stem}/{stem}[particles].json"));
        if let Ok(bytes) = std::fs::read(&path) {
            let meta: Value = serde_json::from_slice(&bytes).unwrap();
            assert_eq!(meta["effect"]["orders"], want, "{stem}");
        }
    }
    let _ = std::fs::remove_dir_all(&out);
}
