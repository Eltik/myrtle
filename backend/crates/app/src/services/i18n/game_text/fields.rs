use std::collections::HashSet;
use std::sync::LazyLock;

use super::json::{Rules, rewrite};

pub const OPERATOR: &str = "operator";
pub const ITEM: &str = "item";
pub const ENEMY: &str = "enemy";
pub const STAGE: &str = "stage";
pub const KINDS: [&str; 4] = [OPERATOR, ITEM, ENEMY, STAGE];

pub struct Field {
    pub path: &'static str,
    pub label: &'static str,
    pub catalog: bool,
}

const fn own(path: &'static str, label: &'static str) -> Field {
    Field {
        path,
        label,
        catalog: true,
    }
}

const fn copy(path: &'static str, label: &'static str) -> Field {
    Field {
        path,
        label,
        catalog: false,
    }
}

pub const OPERATOR_FIELDS: &[Field] = &[
    own("name", "name"),
    own("description", "description"),
    own("itemUsage", "item usage"),
    own("itemDesc", "item description"),
    own("trait.Candidates.*.OverrideDescription", "trait {0}"),
    own("talents.*.Candidates.*.Name", "talent {0} · name"),
    own(
        "talents.*.Candidates.*.Description",
        "talent {0} · candidate {1} · description",
    ),
    own("potentialRanks.*.Description", "potential {0}"),
    own(
        "modules.*.data.phases.*.parts.*.addOrOverrideTalentDataBundle.candidates.*.name",
        "module {0} · level {1} · talent name",
    ),
    own(
        "modules.*.data.phases.*.parts.*.addOrOverrideTalentDataBundle.candidates.*.upgradeDescription",
        "module {0} · level {1} · talent upgrade",
    ),
    own(
        "modules.*.data.phases.*.parts.*.addOrOverrideTalentDataBundle.candidates.*.description",
        "module {0} · level {1} · talent description",
    ),
    own(
        "modules.*.data.phases.*.parts.*.overrideTraitDataBundle.candidates.*.additionalDescription",
        "module {0} · level {1} · trait addition",
    ),
    own(
        "modules.*.data.phases.*.parts.*.overrideTraitDataBundle.candidates.*.overrideDescription",
        "module {0} · level {1} · trait",
    ),
    copy(
        "skills.*.static.Levels.*.name",
        "skill {0} · level {1} · name",
    ),
    copy(
        "skills.*.static.Levels.*.description",
        "skill {0} · level {1} · description",
    ),
    copy("modules.*.uniEquipName", "module {0} · name"),
    copy("modules.*.uniEquipDesc", "module {0} · description"),
    copy("handbook.storyTextAudio.*.storyTitle", "file {0} · title"),
    copy(
        "handbook.storyTextAudio.*.stories.*.storyText",
        "file {0} · text",
    ),
];

pub const SKILL_FIELDS: &[Field] = &[
    own("levels.*.name", "level {0} · name"),
    own("levels.*.description", "level {0} · description"),
];

pub const MODULE_FIELDS: &[Field] = &[
    own("uniEquipName", "name"),
    own("uniEquipDesc", "description"),
];

pub const HANDBOOK_FIELDS: &[Field] = &[
    own("storyTextAudio.*.storyTitle", "file {0} · title"),
    own("storyTextAudio.*.stories.*.storyText", "file {0} · text"),
];

pub const VOICE_FIELDS: &[Field] = &[own("voiceTitle", "title"), own("voiceText", "text")];

pub const ITEM_FIELDS: &[Field] = &[
    own("name", "name"),
    own("description", "description"),
    own("usage", "usage"),
    own("obtainApproach", "obtain approach"),
];

pub const ENEMY_FIELDS: &[Field] = &[
    own("name", "name"),
    own("description", "description"),
    own("ability", "ability"),
    own("abilityList.*.text", "ability {0}"),
];

pub const STAGE_FIELDS: &[Field] = &[own("name", "name"), own("description", "description")];

pub const ZONE_FIELDS: &[Field] = &[
    own("zoneNameFirst", "zone · name"),
    own("zoneNameSecond", "zone · title"),
    own("zoneNameThird", "zone · subtitle"),
    own("zoneNameTitleCurrent", "zone · current title"),
    own("zoneNameTitleUnCurrent", "zone · past title"),
    own("zoneNameTitleEx", "zone · EX title"),
];

const INDEX_FIELDS: &[Field] = &[own("name", "name")];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shape {
    Operators,
    Skills,
    Modules,
    Materials,
    Stages,
    Zones,
    Enemies,
    Handbook,
    OperatorIndex,
    OperatorRoster,
    OperatorDetail,
    EnemyDetail,
    StageDetail,
    Voices,
    VoiceDetail,
}

impl Shape {
    const ALL: [Self; 15] = [
        Self::Operators,
        Self::Skills,
        Self::Modules,
        Self::Materials,
        Self::Stages,
        Self::Zones,
        Self::Enemies,
        Self::Handbook,
        Self::OperatorIndex,
        Self::OperatorRoster,
        Self::OperatorDetail,
        Self::EnemyDetail,
        Self::StageDetail,
        Self::Voices,
        Self::VoiceDetail,
    ];

    #[must_use]
    pub fn of_table(resource: &str) -> Option<Self> {
        Some(match resource {
            "operators" => Self::Operators,
            "skills" => Self::Skills,
            "modules" => Self::Modules,
            "materials" => Self::Materials,
            "stages" => Self::Stages,
            "zones" => Self::Zones,
            "enemies" => Self::Enemies,
            "handbook" => Self::Handbook,
            "voices" => Self::Voices,
            _ => return None,
        })
    }

    #[must_use]
    pub const fn key(self) -> &'static str {
        match self {
            Self::Operators => "operators",
            Self::Skills => "skills",
            Self::Modules => "modules",
            Self::Materials => "materials",
            Self::Stages => "stages",
            Self::Zones => "zones",
            Self::Enemies => "enemies",
            Self::Handbook => "handbook",
            Self::OperatorIndex => "operators_index",
            Self::OperatorRoster => "operators_roster",
            Self::OperatorDetail => "operator_detail",
            Self::EnemyDetail => "enemy_detail",
            Self::StageDetail => "stage_detail",
            Self::Voices => "voices",
            Self::VoiceDetail => "voice_detail",
        }
    }

    const fn parts(self) -> &'static [(&'static str, &'static str, &'static [Field])] {
        match self {
            Self::Operators | Self::OperatorRoster => &[("*", OPERATOR, OPERATOR_FIELDS)],
            Self::Skills => &[("*", "skill", SKILL_FIELDS)],
            Self::Modules => &[("equipDict.*", "module", MODULE_FIELDS)],
            Self::Materials => &[("items.*", ITEM, ITEM_FIELDS)],
            Self::Stages => &[("*", STAGE, STAGE_FIELDS)],
            Self::Zones => &[("*", "zone", ZONE_FIELDS)],
            Self::Enemies => &[("enemyData.*", ENEMY, ENEMY_FIELDS)],
            Self::Handbook => &[("handbookDict.*", "handbook", HANDBOOK_FIELDS)],
            Self::OperatorIndex => &[("*", "index", INDEX_FIELDS)],
            Self::OperatorDetail => &[("", OPERATOR, OPERATOR_FIELDS)],
            Self::EnemyDetail => &[("enemy", ENEMY, ENEMY_FIELDS)],
            Self::StageDetail => &[
                ("stage", STAGE, STAGE_FIELDS),
                ("zone", "zone", ZONE_FIELDS),
                ("enemies.*", ENEMY, ENEMY_FIELDS),
                ("materials.*", ITEM, ITEM_FIELDS),
            ],
            Self::Voices | Self::VoiceDetail => &[("charWords.*", "voice", VOICE_FIELDS)],
        }
    }

    pub fn rules(self) -> &'static Rules<()> {
        static RULES: LazyLock<Vec<Rules<()>>> = LazyLock::new(|| {
            Shape::ALL
                .iter()
                .map(|shape| {
                    let mut rules = Rules::default();
                    for (prefix, _, fields) in shape.parts() {
                        for field in *fields {
                            rules.add(prefix, field.path, ());
                        }
                    }
                    rules
                })
                .collect()
        });
        &RULES[self as usize]
    }
}

pub fn unmatched_fields(bodies: &[(Shape, &str)]) -> Result<Vec<String>, String> {
    let mut seen = HashSet::new();
    for (shape, body) in bodies {
        let mut rules = Rules::default();
        for (prefix, group, fields) in shape.parts() {
            for field in *fields {
                rules.add(prefix, field.path, (*group, field.path));
            }
        }
        rewrite(body, &rules, |id: &(&str, &str), _, _| {
            seen.insert(*id);
            None
        })?;
    }
    let mut out = Vec::new();
    for shape in Shape::ALL {
        for (_, group, fields) in shape.parts() {
            for field in *fields {
                let name = format!("{group} {}", field.path);
                if !seen.contains(&(*group, field.path)) && !out.contains(&name) {
                    out.push(name);
                }
            }
        }
    }
    Ok(out)
}

#[must_use]
pub fn catalog_rules(fields: &'static [Field]) -> Rules<&'static Field> {
    let mut rules = Rules::default();
    for field in fields.iter().filter(|f| f.catalog) {
        rules.add("", field.path, field);
    }
    rules
}

#[must_use]
pub fn label(field: &Field, indices: &[usize]) -> String {
    let mut out = field.label.to_owned();
    for (n, index) in indices.iter().enumerate() {
        out = out.replace(&format!("{{{n}}}"), &(index + 1).to_string());
    }
    out
}
