use serde_json::{Value, json};
use std::collections::HashMap;

use unpacker::export::avg_effect::operator_sub_emitters;
use unpacker::export::particles::ParticleData;

fn pptr(id: i64) -> Value {
    json!({ "m_FileID": 0, "m_PathID": id })
}

fn record(go: i64) -> ParticleData {
    ParticleData {
        json: json!({ "name": go, "renderMode": "billboard", "emission": { "enabled": true }, "maxParticles": 100 }),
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
        story: false,
    }
}

// Alone in its binary: the switch is process state, and the other operator tests read it unset.
#[test]
fn the_switch_writes_no_link() {
    let kid =
        json!({ "m_GameObject": pptr(2), "SubModule": { "enabled": false, "subEmitters": [] } });
    let parent = json!({
        "m_GameObject": pptr(1),
        "SubModule": { "enabled": true, "subEmitters": [{ "emitter": pptr(20), "type": 0, "properties": 0, "emitProbability": 1.0 }] },
    });
    let objects = HashMap::from([
        (1, (1, json!({ "m_Name": "lead" }))),
        (2, (1, json!({ "m_Name": "kid" }))),
        (10, (198, parent)),
        (20, (198, kid)),
    ]);
    let own = |_: i64| [1.0; 3];
    let mut on = vec![record(1), record(2)];
    assert_eq!(operator_sub_emitters(&objects, &mut on, 100.0, &own), 1);
    // SAFETY: the only test in this binary, so no other thread reads the environment.
    unsafe { std::env::set_var("DYNCHAR_OP_KIDS", "0") };
    let mut off = vec![record(1), record(2)];
    assert_eq!(operator_sub_emitters(&objects, &mut off, 100.0, &own), 0);
    assert!(
        off.iter()
            .all(|p| p.json.get("subLinks").is_none() && p.json.get("subId").is_none())
    );
}
