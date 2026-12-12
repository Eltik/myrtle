use std::collections::{BTreeMap, BTreeSet, HashMap};

use base64::Engine;
use serde_json::{Value, json};
use unpacker::export::avg_effect::adapt_systems;
use unpacker::export::particles::{
    ParticleData, RAM_TEXTURE_SLOTS, RamData, STORY_TEXTURE_POINTERS, export_particles,
    texture_index_fields,
};

fn texture() -> Value {
    json!({
        "m_Name": "t",
        "m_Width": 2,
        "m_Height": 2,
        "_decodedRGBA": base64::engine::general_purpose::STANDARD.encode([200u8; 16]),
    })
}

fn ram(base: i64) -> RamData {
    let mut j = json!({ "kind": "disturb", "amount": 0.5 });
    for k in RAM_TEXTURE_SLOTS {
        j[k] = Value::Null;
    }
    RamData {
        json: j,
        texs: RAM_TEXTURE_SLOTS
            .iter()
            .enumerate()
            .map(|(i, k)| (*k, Some(base + i as i64), Some(texture())))
            .collect(),
    }
}

fn plain(pid: i64) -> ParticleData {
    ParticleData {
        json: json!({ "name": "d", "renderMode": "billboard", "maxParticles": 3 }),
        go_pid: 1,
        tex_val: Some(texture()),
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
        story: true,
    }
}

/// A story system with every texture slot the exporter can fill bound to its own texture.
fn every_slot() -> ParticleData {
    let mut p = plain(500);
    p.json = json!({
        "name": "all",
        "renderMode": "billboard",
        "maxParticles": 3,
        "trail": { "mode": "perParticle", "vertexDissolve": { "tex": null, "border": 0.1 } },
        "vertexDissolve": { "tex": null, "border": 0.2 },
        "grab": { "kind": "once", "disturTex": null, "maskTex": null },
    });
    p.trail_tex_val = Some(texture());
    p.trail_tex_pid = Some(501);
    p.ram = Some(ram(600));
    p.trail_ram = Some(ram(700));
    p.story_texs = STORY_TEXTURE_POINTERS
        .iter()
        .enumerate()
        .map(|(i, ptr)| (*ptr, Some(800 + i as i64), Some(texture())))
        .collect();
    p
}

fn exported(tag: &str, particles: &[ParticleData]) -> Value {
    let dir = std::env::temp_dir().join(format!("story_tex_fields_{tag}_{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    assert!(export_particles("e", particles, &dir, 1.0, None, None, &[], &HashMap::new()) > 0);
    let mut meta: Value =
        serde_json::from_slice(&std::fs::read(dir.join("e[particles].json")).unwrap()).unwrap();
    std::fs::remove_dir_all(&dir).ok();
    adapt_systems(&mut meta);
    meta
}

fn leaves(v: &Value, path: &str, out: &mut BTreeMap<String, Value>) {
    match v {
        Value::Object(o) => {
            for (k, x) in o {
                leaves(
                    x,
                    &if path.is_empty() {
                        k.clone()
                    } else {
                        format!("{path}.{k}")
                    },
                    out,
                );
            }
        }
        Value::Array(a) => {
            for (i, x) in a.iter().enumerate() {
                leaves(x, &format!("{path}[{i}]"), out);
            }
        }
        _ => {
            out.insert(path.to_string(), v.clone());
        }
    }
}

#[test]
fn the_fields_that_move_with_texture_numbering_are_exactly_the_declared_ones() {
    const SHIFT: i64 = 7;
    let alone = exported("alone", &[every_slot()]);
    let mut shifted_in: Vec<ParticleData> = (0..SHIFT).map(|i| plain(100 + i)).collect();
    shifted_in.push(every_slot());
    let shifted = exported("shifted", &shifted_in);
    let (mut a, mut b) = (BTreeMap::new(), BTreeMap::new());
    leaves(&alone["systems"][0], "", &mut a);
    leaves(&shifted["systems"][SHIFT as usize], "", &mut b);
    assert_eq!(a.keys().collect::<Vec<_>>(), b.keys().collect::<Vec<_>>());
    let mut moved = BTreeSet::new();
    for (k, va) in &a {
        let vb = &b[k];
        if va == vb {
            continue;
        }
        assert_eq!(
            vb.as_i64().zip(va.as_i64()).map(|(y, x)| y - x),
            Some(SHIFT),
            "{k} changed with the texture numbering by something other than the shift: {va} -> {vb}"
        );
        moved.insert(k.clone());
    }
    let declared: BTreeSet<String> = texture_index_fields().into_iter().collect();
    assert_eq!(moved, declared);
    assert_eq!(shifted["textureIndexFields"], json!(texture_index_fields()));
}

#[test]
fn the_declared_texture_fields_are_the_ones_the_reader_fixture_mirrors() {
    let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../frontend/src/components/story/reader/particleExport.census.json");
    let fixture: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(
        fixture["textureIndexFields"],
        json!(texture_index_fields()),
        "regenerate the fixture with frontend/scripts/particle-export-census.ts and teach the subset remap any new field"
    );
}

#[test]
fn every_ram_slot_and_story_pointer_is_declared_once() {
    let fields = texture_index_fields();
    let unique: BTreeSet<&String> = fields.iter().collect();
    assert_eq!(unique.len(), fields.len());
    assert_eq!(
        fields.len(),
        2 + 2 * RAM_TEXTURE_SLOTS.len() + STORY_TEXTURE_POINTERS.len()
    );
    assert!(fields.contains(&"trail.vertexDissolve.tex".to_string()));
    assert!(
        fields.contains(&"grab.disturTex".to_string())
            && fields.contains(&"grab.maskTex".to_string())
    );
}
