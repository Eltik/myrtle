use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use myrtle_gamedata_raw::tables::building::Buff;
use myrtle_gamedata_raw::tables::operator::Operator;
use regex::Regex;

use super::parse::{first_token, keyword_token, plain_text};
use myrtle_gamedata_raw::tables::consts::GameDataConst;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Glossary {
    members: HashMap<String, Vec<String>>,
    groups: HashSet<String>,
}

impl Glossary {
    #[must_use]
    pub fn tags_of(&self, char_id: &str) -> &[String] {
        self.members.get(char_id).map_or(&[], Vec::as_slice)
    }

    #[must_use]
    pub fn lists(&self, token: &str) -> bool {
        self.groups.contains(token)
    }
}

#[must_use]
pub fn build_name_to_char(operators: &HashMap<String, Operator>) -> HashMap<String, String> {
    let rank = |id: &str, op: &Operator| (id.starts_with("char_"), !op.is_not_obtainable);
    let mut out: HashMap<String, (&String, &Operator)> = HashMap::new();
    for (char_id, op) in operators {
        let slot = out.entry(op.name.to_lowercase()).or_insert((char_id, op));
        if (rank(char_id, op), char_id) > (rank(slot.0, slot.1), slot.0) {
            *slot = (char_id, op);
        }
    }
    out.into_iter()
        .map(|(name, (char_id, _))| (name, char_id.clone()))
        .collect()
}

/// Lowercased group/nation/team ids, the match tags for count scalers
#[must_use]
pub fn faction_tags_of(op: &Operator) -> Vec<String> {
    let mut tags = Vec::new();
    let mut push = |s: &str| {
        if !s.is_empty() {
            tags.push(s.to_lowercase());
        }
    };
    push(&op.nation_id);
    if let Some(g) = &op.group_id {
        push(g);
    }
    if let Some(t) = &op.team_id {
        push(t);
    }
    if op.tag_list.iter().any(|s| s == "Robot") {
        push("robot");
    }
    if let Some(race) = op
        .profile
        .as_ref()
        .and_then(|p| serde_json::to_value(&p.basic_info.race).ok())
        .and_then(|v| v.as_str().map(str::to_lowercase))
    {
        push(&race);
    }
    let powers = op.main_power.iter().chain(op.sub_power.iter().flatten());
    for nation in powers.filter_map(|p| p.nation_id.as_ref()) {
        let lower = nation.to_lowercase();
        if !lower.is_empty() && !tags.contains(&lower) {
            tags.push(lower);
        }
    }
    tags
}

#[must_use]
pub fn build_faction_map(operators: &HashMap<String, Operator>) -> HashMap<String, Vec<String>> {
    operators
        .iter()
        .map(|(char_id, op)| (char_id.clone(), faction_tags_of(op)))
        .collect()
}

pub const POWER_ONLY: &str = "power:";

fn group_tokens(key: &str, buffs: &HashMap<String, Buff>) -> Vec<String> {
    static RE_GROUP_REF: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"<\$(cc\.(?:g|tag)\.\w+)>\s*<@cc\.kw>([^<]+)</>").expect("valid regex")
    });
    let mut tokens = Vec::new();
    let mut push = |t: String| {
        if !t.is_empty() && !tokens.contains(&t) {
            tokens.push(t);
        }
    };
    push(key.rsplit('.').next().unwrap_or_default().to_lowercase());
    let mut ids: Vec<&String> = buffs.keys().collect();
    ids.sort();
    for id in ids {
        for c in RE_GROUP_REF.captures_iter(&buffs[id].description) {
            if &c[1] == key {
                push(keyword_token(&c[2]).unwrap_or_default());
                push(first_token(&c[2]));
            }
        }
    }
    tokens
}

fn listed_chars(names: &str, name_to_char: &HashMap<String, String>) -> (Vec<String>, Vec<String>) {
    let names = names.split_once('\n').map_or(names, |(_, list)| list); // the heading's tail
    let find = |name: &str| {
        name_to_char
            .get(name)
            .or_else(|| name_to_char.get(&format!("'{name}'")))
            .cloned()
    };
    let (mut ids, mut misses) = (Vec::new(), Vec::new());
    for name in names.split([',', '\n']) {
        let name = name
            .trim()
            .trim_matches(|c| c == '\'' || c == '"' || c == ':')
            .trim()
            .to_lowercase();
        if let Some(id) = find(&name) {
            ids.push(id);
        } else if let Some(each) = name
            .split_whitespace()
            .map(find)
            .collect::<Option<Vec<_>>>()
        {
            ids.extend(each); // a list with no commas
        } else if !name.is_empty() {
            misses.push(name);
        }
    }
    (ids, misses)
}

/// `(glossary key, name)`
#[must_use]
pub fn glossary_misses(
    consts: &GameDataConst,
    name_to_char: &HashMap<String, String>,
) -> Vec<(String, String)> {
    consts
        .term_description_dict
        .iter()
        .filter(|e| e.key.starts_with("cc.g.") || e.key.starts_with("cc.tag."))
        .filter_map(|e| {
            let desc = plain_text(&e.value.description);
            let (_, names) = desc.split_once("following")?;
            Some((e.key.clone(), listed_chars(names, name_to_char).1))
        })
        .flat_map(|(key, misses)| misses.into_iter().map(move |name| (key.clone(), name)))
        .collect()
}

/// The `cc.g.*` and `cc.tag.*` member lists
#[must_use]
pub fn glossary_tags(
    consts: &GameDataConst,
    buffs: &HashMap<String, Buff>,
    name_to_char: &HashMap<String, String>,
) -> Glossary {
    let mut out = Glossary::default();
    for entry in &consts.term_description_dict {
        if !(entry.key.starts_with("cc.g.") || entry.key.starts_with("cc.tag.")) {
            continue;
        }
        let desc = plain_text(&entry.value.description);
        let Some((_, names)) = desc.split_once("following") else {
            continue;
        };
        let (ids, _) = listed_chars(names, name_to_char);
        if ids.is_empty() {
            continue;
        }
        let tokens = group_tokens(&entry.key, buffs);
        for id in ids {
            let tags = out.members.entry(id).or_default();
            for token in &tokens {
                if !tags.contains(token) {
                    tags.push(token.clone());
                }
            }
        }
        out.groups.extend(tokens);
    }
    out
}

#[must_use]
pub fn faction_tags_for(char_id: &str, op: &Operator, glossary: &Glossary) -> Vec<String> {
    let mut tags = faction_tags_of(op);
    let listed = glossary.tags_of(char_id);
    for tag in &mut tags {
        if glossary.lists(tag) && !listed.contains(tag) {
            tag.insert_str(0, POWER_ONLY); // off the member list a room skill counts
        }
    }
    for tag in listed {
        if !tags.contains(tag) {
            tags.push(tag.clone());
        }
    }
    tags
}
