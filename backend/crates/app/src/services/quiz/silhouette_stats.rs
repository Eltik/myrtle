use std::collections::{BTreeMap, HashMap, HashSet};

use chrono::{DateTime, NaiveDate, Utc};
use myrtle_db::repos::silhouette_quiz as repo;
use myrtle_types::Server;
use serde::{Deserialize, Serialize};

use super::operators::data_server;
use super::silhouettes::{Roster, roster};
use crate::{AppContext, AppError};

pub const OPERATOR_PRIOR: f64 = 10.0;
pub const RARITY_PRIOR: f64 = 20.0;
pub const MISTAKEN_FOR: usize = 3;
pub const USER_ROUND_CAP: i64 = 5;
const LIVE_TTL: std::time::Duration = std::time::Duration::from_mins(5);
const DAY_TTL: std::time::Duration = std::time::Duration::from_hours(48);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Tally {
    pub id: String,
    pub kind: String,
    pub plays: i64,
    pub named: i64,
    pub points: i64,
    pub wrong: i64,
    pub hints: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteTiers {
    pub date: String,
    pub easy: Vec<String>,
    pub medium: Vec<String>,
    pub hard: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteKindStat {
    pub kind: String,
    #[ts(type = "number")]
    pub plays: i64,
    #[ts(type = "number")]
    pub named: i64,
    #[ts(type = "number")]
    pub points: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteConfusion {
    pub id: String,
    #[ts(type = "number")]
    pub times: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteOperatorStat {
    pub id: String,
    #[ts(type = "number")]
    pub plays: i64,
    #[ts(type = "number")]
    pub named: i64,
    #[ts(type = "number")]
    pub points: i64,
    #[ts(type = "number")]
    pub wrong: i64,
    #[ts(type = "number")]
    pub hints: i64,
    pub tier: String,
    pub mistaken_for: Vec<SilhouetteConfusion>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteStats {
    pub updated_at: DateTime<Utc>,
    pub tier_date: String,
    #[ts(type = "number")]
    pub rounds: i64,
    pub kinds: Vec<SilhouetteKindStat>,
    pub operators: Vec<SilhouetteOperatorStat>,
}

#[derive(Debug, Clone, Default)]
pub struct Tiers {
    pub easy: HashSet<String>,
    pub medium: HashSet<String>,
    pub hard: HashSet<String>,
}

impl Tiers {
    #[must_use]
    pub fn get(&self, pool: &str) -> Option<&HashSet<String>> {
        match pool {
            "easy" => Some(&self.easy),
            "medium" => Some(&self.medium),
            "hard" => Some(&self.hard),
            _ => None,
        }
    }

    #[must_use]
    pub fn of(&self, id: &str) -> &'static str {
        if self.easy.contains(id) {
            "easy"
        } else if self.medium.contains(id) {
            "medium"
        } else {
            "hard"
        }
    }
}

#[must_use]
pub fn ease(tallies: &[Tally], roster: &Roster) -> HashMap<String, f64> {
    let mut known: Vec<&Tally> = tallies
        .iter()
        .filter(|t| roster.contains_key(&t.id))
        .collect();
    known.sort_by(|a, b| (&a.id, &a.kind).cmp(&(&b.id, &b.kind)));
    let mut kinds: BTreeMap<&str, (i64, i64)> = BTreeMap::new();
    for t in &known {
        let k = kinds.entry(t.kind.as_str()).or_default();
        k.0 += t.plays;
        k.1 += t.points;
    }
    let mut ops: BTreeMap<&str, (f64, i64)> = BTreeMap::new();
    for t in &known {
        let (plays, points) = kinds[t.kind.as_str()];
        let mean = points as f64 / plays.max(1) as f64;
        let op = ops.entry(t.id.as_str()).or_default();
        op.0 += t.points as f64 - t.plays as f64 * mean;
        op.1 += t.plays;
    }
    let mut rarities: BTreeMap<i16, (f64, i64)> = BTreeMap::new();
    for (id, &(residual, plays)) in &ops {
        let r = rarities.entry(roster[*id]).or_default();
        r.0 += residual;
        r.1 += plays;
    }
    roster
        .iter()
        .map(|(id, stars)| {
            let (r, p) = rarities.get(stars).copied().unwrap_or_default();
            let rarity = r / (p as f64 + RARITY_PRIOR);
            let (residual, plays) = ops.get(id.as_str()).copied().unwrap_or_default();
            let score = (residual + OPERATOR_PRIOR * rarity) / (plays as f64 + OPERATOR_PRIOR);
            (id.clone(), score)
        })
        .collect()
}

#[must_use]
pub fn split(ease: &HashMap<String, f64>) -> Tiers {
    let mut ids: Vec<(&String, f64)> = ease.iter().map(|(id, &e)| (id, e)).collect();
    ids.sort_by(|a, b| b.1.total_cmp(&a.1).then_with(|| a.0.cmp(b.0)));
    let n = ids.len().max(1);
    let mut tiers = Tiers::default();
    for (i, (id, _)) in ids.into_iter().enumerate() {
        let tier = match i * 3 / n {
            0 => &mut tiers.easy,
            1 => &mut tiers.medium,
            _ => &mut tiers.hard,
        };
        tier.insert(id.clone());
    }
    tiers
}

const fn day_start(day: NaiveDate) -> DateTime<Utc> {
    day.and_time(chrono::NaiveTime::MIN).and_utc()
}

fn to_tallies(rows: Vec<repo::RoundTally>) -> Vec<Tally> {
    rows.into_iter()
        .map(|r| Tally {
            id: r.id,
            kind: r.kind,
            plays: r.plays,
            named: r.named,
            points: r.points,
            wrong: r.wrong,
            hints: r.hints,
        })
        .collect()
}

pub async fn tiers(
    ctx: &AppContext,
    server: Server,
    roster: &Roster,
    day: NaiveDate,
) -> Result<Tiers, AppError> {
    let key = format!("silhouette:tiers:{}:{day}", server.as_str());
    if let Some(hit) = ctx.cache.get_json::<SilhouetteTiers>(&key).await {
        return Ok(Tiers {
            easy: hit.easy.into_iter().collect(),
            medium: hit.medium.into_iter().collect(),
            hard: hit.hard.into_iter().collect(),
        });
    }
    let rows = to_tallies(
        repo::round_tallies(&mut *ctx.db.conn().await?, day_start(day), USER_ROUND_CAP).await?,
    );
    let tiers = split(&ease(&rows, roster));
    ctx.cache.set_json(&key, &lists(&tiers, day), DAY_TTL).await;
    Ok(tiers)
}

fn sorted(set: &HashSet<String>) -> Vec<String> {
    let mut out: Vec<String> = set.iter().cloned().collect();
    out.sort();
    out
}

fn lists(t: &Tiers, day: NaiveDate) -> SilhouetteTiers {
    SilhouetteTiers {
        date: day.to_string(),
        easy: sorted(&t.easy),
        medium: sorted(&t.medium),
        hard: sorted(&t.hard),
    }
}

pub async fn tier_lists(
    ctx: &AppContext,
    server: Option<Server>,
    now: DateTime<Utc>,
) -> Result<SilhouetteTiers, AppError> {
    let server = data_server(ctx, server);
    let day = now.date_naive();
    let t = tiers(ctx, server, &roster(ctx, server)?, day).await?;
    Ok(lists(&t, day))
}

pub async fn stats(
    ctx: &AppContext,
    server: Option<Server>,
    now: DateTime<Utc>,
) -> Result<SilhouetteStats, AppError> {
    let server = data_server(ctx, server);
    let key = format!("silhouette:stats:{}", server.as_str());
    if let Some(hit) = ctx.cache.get_json(&key).await {
        return Ok(hit);
    }
    let roster = roster(ctx, server)?;
    let day = now.date_naive();
    let today = tiers(ctx, server, &roster, day).await?;
    let mut conn = ctx.db.conn().await?;
    let live = to_tallies(repo::round_tallies(&mut conn, now, USER_ROUND_CAP).await?);
    let mut confusions: HashMap<String, Vec<SilhouetteConfusion>> = HashMap::new();
    for c in repo::confusions(&mut conn, now).await? {
        confusions
            .entry(c.id)
            .or_default()
            .push(SilhouetteConfusion {
                id: c.guess,
                times: c.times,
            });
    }
    let out = summarize(&live, &roster, &today, confusions, now);
    ctx.cache.set_json(&key, &out, LIVE_TTL).await;
    Ok(out)
}

#[must_use]
pub fn summarize(
    live: &[Tally],
    roster: &Roster,
    today: &Tiers,
    mut confusions: HashMap<String, Vec<SilhouetteConfusion>>,
    now: DateTime<Utc>,
) -> SilhouetteStats {
    let mut kinds: HashMap<String, SilhouetteKindStat> = HashMap::new();
    let mut ops: HashMap<String, SilhouetteOperatorStat> = HashMap::new();
    for t in live.iter().filter(|t| roster.contains_key(&t.id)) {
        let k = kinds
            .entry(t.kind.clone())
            .or_insert_with(|| SilhouetteKindStat {
                kind: t.kind.clone(),
                plays: 0,
                named: 0,
                points: 0,
            });
        k.plays += t.plays;
        k.named += t.named;
        k.points += t.points;
        let op = ops
            .entry(t.id.clone())
            .or_insert_with(|| SilhouetteOperatorStat {
                id: t.id.clone(),
                plays: 0,
                named: 0,
                points: 0,
                wrong: 0,
                hints: 0,
                tier: today.of(&t.id).to_owned(),
                mistaken_for: Vec::new(),
            });
        op.plays += t.plays;
        op.named += t.named;
        op.points += t.points;
        op.wrong += t.wrong;
        op.hints += t.hints;
    }
    for op in ops.values_mut() {
        let mut list = confusions.remove(&op.id).unwrap_or_default();
        list.retain(|c| roster.contains_key(&c.id));
        list.sort_by(|a, b| b.times.cmp(&a.times).then_with(|| a.id.cmp(&b.id)));
        list.truncate(MISTAKEN_FOR);
        op.mistaken_for = list;
    }
    let ease = ease(live, roster);
    let mut operators: Vec<SilhouetteOperatorStat> = ops.into_values().collect();
    operators.sort_by(|a, b| {
        ease[&a.id]
            .total_cmp(&ease[&b.id])
            .then_with(|| a.id.cmp(&b.id))
    });
    let mut kinds: Vec<SilhouetteKindStat> = kinds.into_values().collect();
    kinds.sort_by_key(|k| match k.kind.as_str() {
        "b" => 0,
        "e" => 1,
        _ => 2,
    });
    SilhouetteStats {
        updated_at: now,
        tier_date: now.date_naive().to_string(),
        rounds: kinds.iter().map(|k| k.plays).sum(),
        kinds,
        operators,
    }
}
