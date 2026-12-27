use std::collections::HashMap;

use myrtle_gamedata::model::GameModel;
use serde::Serialize;

use super::GameTextUse;
use super::fields::{
    ENEMY, ENEMY_FIELDS, Field, HANDBOOK_FIELDS, ITEM, ITEM_FIELDS, MODULE_FIELDS, OPERATOR,
    OPERATOR_FIELDS, SKILL_FIELDS, STAGE, STAGE_FIELDS, VOICE_FIELDS, ZONE_FIELDS, catalog_rules,
    label,
};
use super::json::{Seg, rewrite};
use crate::AppError;
use crate::services::i18n::source_hash;

const EXAMPLES: usize = 5;

pub struct GameTextCatalog {
    pub entries: Vec<CatalogEntry>,
    index: HashMap<String, usize>,
    entities: Vec<Entity>,
}

pub struct CatalogEntry {
    pub hash: String,
    pub text: String,
    pub kinds: Vec<&'static str>,
    pub uses: u32,
    pub examples: Vec<GameTextUse>,
    entities: Vec<u32>,
}

struct Entity {
    lower: String,
}

struct Source<'a> {
    kind: &'static str,
    id: &'a str,
    name: &'a str,
    prefix: String,
    json: String,
}

type Visit<'v> = dyn FnMut(Source<'_>) -> Result<(), AppError> + 'v;

struct Table {
    fields: &'static [Field],
    walk: fn(&GameModel, &mut Visit<'_>) -> Result<(), AppError>,
}

const TABLES: [Table; 9] = [
    Table {
        fields: OPERATOR_FIELDS,
        walk: operators,
    },
    Table {
        fields: SKILL_FIELDS,
        walk: skills,
    },
    Table {
        fields: MODULE_FIELDS,
        walk: modules,
    },
    Table {
        fields: HANDBOOK_FIELDS,
        walk: handbook,
    },
    Table {
        fields: VOICE_FIELDS,
        walk: voices,
    },
    Table {
        fields: ITEM_FIELDS,
        walk: items,
    },
    Table {
        fields: ENEMY_FIELDS,
        walk: enemies,
    },
    Table {
        fields: STAGE_FIELDS,
        walk: stages,
    },
    Table {
        fields: ZONE_FIELDS,
        walk: zones,
    },
];

fn json(value: &impl Serialize) -> Result<String, AppError> {
    serde_json::to_string(value).map_err(AppError::internal)
}

fn sorted<T>(map: &HashMap<String, T>) -> Vec<(&String, &T)> {
    let mut rows: Vec<_> = map.iter().collect();
    rows.sort_unstable_by_key(|(id, _)| *id);
    rows
}

fn operator_name<'a>(gd: &'a GameModel, id: &'a str) -> &'a str {
    gd.operators.get(id).map_or(id, |op| op.name.as_str())
}

fn operators(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, op) in sorted(&gd.operators) {
        visit(Source {
            kind: OPERATOR,
            id,
            name: &op.name,
            prefix: String::new(),
            json: json(op)?,
        })?;
    }
    Ok(())
}

fn skills(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    let mut owners: HashMap<&str, (&str, usize)> = HashMap::new();
    for (id, op) in sorted(&gd.operators) {
        for (slot, skill) in op.skills.iter().enumerate() {
            owners.entry(&skill.skill_id).or_insert((id, slot));
        }
    }
    for (id, skill) in sorted(&gd.skills) {
        let own_name = skill
            .levels
            .first()
            .map_or(id.as_str(), |l| l.name.as_str());
        let (owner, name, prefix) = match owners.get(id.as_str()) {
            Some((op, slot)) => (*op, operator_name(gd, op), format!("skill {} · ", slot + 1)),
            None => (id.as_str(), own_name, format!("skill {id} · ")),
        };
        visit(Source {
            kind: OPERATOR,
            id: owner,
            name,
            prefix,
            json: json(skill)?,
        })?;
    }
    Ok(())
}

fn modules(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, module) in sorted(&gd.modules.equip_dict) {
        let slot = gd.operators.get(&module.char_id).and_then(|op| {
            op.modules
                .iter()
                .position(|m| m.module.uni_equip_id == module.uni_equip_id)
        });
        let (owner, name, prefix) = match slot {
            Some(slot) => (
                module.char_id.as_str(),
                operator_name(gd, &module.char_id),
                format!("module {} · ", slot + 1),
            ),
            None => (
                id.as_str(),
                module.uni_equip_name.as_str(),
                "module · ".to_owned(),
            ),
        };
        visit(Source {
            kind: OPERATOR,
            id: owner,
            name,
            prefix,
            json: json(module)?,
        })?;
    }
    Ok(())
}

fn handbook(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, item) in sorted(&gd.handbook.handbook_dict) {
        visit(Source {
            kind: OPERATOR,
            id,
            name: operator_name(gd, id),
            prefix: "profile · ".to_owned(),
            json: json(item)?,
        })?;
    }
    Ok(())
}

fn voices(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (_, voice) in sorted(&gd.voices.char_words) {
        visit(Source {
            kind: OPERATOR,
            id: &voice.char_id,
            name: operator_name(gd, &voice.char_id),
            prefix: format!("voice · {} · ", voice.voice_title),
            json: json(voice)?,
        })?;
    }
    Ok(())
}

fn items(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, item) in sorted(&gd.materials.items) {
        visit(Source {
            kind: ITEM,
            id,
            name: &item.name,
            prefix: String::new(),
            json: json(item)?,
        })?;
    }
    Ok(())
}

fn enemies(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, enemy) in sorted(&gd.enemies.enemy_data) {
        visit(Source {
            kind: ENEMY,
            id,
            name: &enemy.name,
            prefix: String::new(),
            json: json(enemy)?,
        })?;
    }
    Ok(())
}

fn stages(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, stage) in sorted(&gd.stages) {
        let name = match stage.name.as_deref() {
            Some(name) if !stage.code.is_empty() => format!("{} {name}", stage.code),
            Some(name) => name.to_owned(),
            None => stage.code.clone(),
        };
        visit(Source {
            kind: STAGE,
            id,
            name: &name,
            prefix: String::new(),
            json: json(stage)?,
        })?;
    }
    Ok(())
}

fn zones(gd: &GameModel, visit: &mut Visit<'_>) -> Result<(), AppError> {
    for (id, zone) in sorted(&gd.zones) {
        let name = [&zone.zone_name_first, &zone.zone_name_second]
            .into_iter()
            .flatten()
            .map(String::as_str)
            .collect::<Vec<_>>()
            .join(" ");
        visit(Source {
            kind: STAGE,
            id,
            name: &name,
            prefix: String::new(),
            json: json(zone)?,
        })?;
    }
    Ok(())
}

impl GameTextCatalog {
    pub fn build(gd: &GameModel) -> Result<Self, AppError> {
        let mut entries: Vec<CatalogEntry> = Vec::new();
        let mut index: HashMap<String, usize> = HashMap::new();
        let mut entities: Vec<Entity> = Vec::new();
        let mut entity_ids: HashMap<(&'static str, String), u32> = HashMap::new();
        for table in &TABLES {
            let rules = catalog_rules(table.fields);
            (table.walk)(gd, &mut |source: Source<'_>| {
                let next = u32::try_from(entities.len()).map_err(AppError::internal)?;
                let entity = *entity_ids
                    .entry((source.kind, source.id.to_owned()))
                    .or_insert_with(|| {
                        entities.push(Entity {
                            lower: source.name.to_lowercase(),
                        });
                        next
                    });
                let mut visit = |field: &&'static Field, path: &[Seg<'_>], text: &str| {
                    if text.trim().is_empty() {
                        return None;
                    }
                    let hash = source_hash(text);
                    let at = *index.entry(hash.clone()).or_insert_with(|| {
                        entries.push(CatalogEntry {
                            hash,
                            text: text.to_owned(),
                            kinds: Vec::new(),
                            uses: 0,
                            examples: Vec::new(),
                            entities: Vec::new(),
                        });
                        entries.len() - 1
                    });
                    let entry = &mut entries[at];
                    entry.uses += 1;
                    if !entry.kinds.contains(&source.kind) {
                        entry.kinds.push(source.kind);
                    }
                    if entry.entities.last() != Some(&entity) {
                        entry.entities.push(entity);
                    }
                    if entry.examples.len() < EXAMPLES {
                        let indices: Vec<usize> = path
                            .iter()
                            .filter_map(|seg| match seg {
                                Seg::Index(i) => Some(*i),
                                Seg::Key(_) => None,
                            })
                            .collect();
                        entry.examples.push(GameTextUse {
                            kind: source.kind.to_owned(),
                            entity_id: source.id.to_owned(),
                            entity_name: source.name.to_owned(),
                            field: format!("{}{}", source.prefix, label(field, &indices)),
                        });
                    }
                    None
                };
                rewrite(&source.json, &rules, &mut visit).map_err(AppError::Internal)?;
                Ok(())
            })?;
        }
        entries.sort_by(|a, b| b.uses.cmp(&a.uses).then_with(|| a.text.cmp(&b.text)));
        for entry in &mut entries {
            entry.kinds.sort_unstable();
            entry.entities.sort_unstable();
            entry.entities.dedup();
        }
        let index = entries
            .iter()
            .enumerate()
            .map(|(i, e)| (e.hash.clone(), i))
            .collect();
        Ok(Self {
            entries,
            index,
            entities,
        })
    }

    #[must_use]
    pub fn get(&self, hash: &str) -> Option<&CatalogEntry> {
        self.index.get(hash).map(|i| &self.entries[*i])
    }

    #[must_use]
    pub fn contains(&self, hash: &str) -> bool {
        self.index.contains_key(hash)
    }

    #[must_use]
    pub const fn len(&self) -> usize {
        self.entries.len()
    }

    #[must_use]
    pub const fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    #[must_use]
    pub fn total_uses(&self) -> u64 {
        self.entries.iter().map(|e| u64::from(e.uses)).sum()
    }

    pub(super) fn entities_named(&self, needle: &str) -> Vec<bool> {
        self.entities
            .iter()
            .map(|e| e.lower.contains(needle))
            .collect()
    }

    pub(super) fn named_in(entry: &CatalogEntry, named: &[bool]) -> bool {
        entry.entities.iter().any(|e| named[*e as usize])
    }
}
