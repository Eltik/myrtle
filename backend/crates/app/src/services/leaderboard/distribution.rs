use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

use myrtle_db::repos::progress::{self, MedalRow, RoguelikeRow};
use myrtle_db::repos::stats::{self, BandRung, MedalBandRow, RoguelikeGradeRow};
use myrtle_gamedata_raw::tables::medal::{MedalData, ScoreLadder, medal_season};
use myrtle_gamedata_raw::tables::roguelike::RoguelikeGameData;
use myrtle_types::Server;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::server_filter;
use crate::services::sync::payload::is_medal_earned;
use crate::snapshots::Snapshot;
use crate::{AppContext, AppError, Subject};

pub const ROGUELIKE_PREFIX: &str = "leaderboard:distribution:roguelike";
pub const CRISIS_PREFIX: &str = "leaderboard:distribution:crisis";
const DISTRIBUTION_TTL: Duration = Duration::from_mins(30);
const MAX_GRADE: u64 = 9_999;

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RoguelikeDistribution {
    pub themes: Vec<RoguelikeThemeDistribution>,
    pub computed_at: Option<String>,
    pub personal: bool,
    pub caller_counted: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RoguelikeThemeDistribution {
    pub theme_id: String,
    pub theme_name: Option<String>,
    pub max_grade: Option<i32>,
    #[ts(type = "number")]
    pub population: i64,
    #[ts(type = "number")]
    pub no_clear: i64,
    pub any_ending: Vec<GradeCount>,
    pub endings: Vec<EndingDistribution>,
    pub caller: Option<RoguelikeCaller>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GradeCount {
    pub grade: i16,
    #[ts(type = "number")]
    pub users: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct EndingDistribution {
    pub ending_id: String,
    pub name: Option<String>,
    #[ts(type = "number")]
    pub cleared: i64,
    pub grades: Vec<GradeCount>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RoguelikeCaller {
    pub best_grade: Option<i16>,
    pub endings: Vec<CallerEndingGrade>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CallerEndingGrade {
    pub ending_id: String,
    pub grade: i16,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CrisisDistribution {
    pub seasons: Vec<CrisisSeason>,
    pub computed_at: Option<String>,
    pub personal: bool,
    pub caller_counted: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CrisisSeason {
    pub season: String,
    pub family: String,
    pub number: i32,
    pub name: Option<String>,
    #[ts(type = "number")]
    pub participants: i64,
    pub ladders: Vec<CrisisLadder>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CrisisLadder {
    pub stage: String,
    pub bands: Vec<CrisisBand>,
    pub caller_rung: Option<i16>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CrisisBand {
    pub rung: i16,
    #[ts(type = "number | null")]
    pub threshold: Option<i64>,
    pub medal_id: Option<String>,
    pub medal_name: Option<String>,
    pub trimmed: bool,
    #[ts(type = "number")]
    pub users: i64,
}

fn names_snapshot(ctx: &AppContext, server: Option<Server>) -> Option<Arc<Snapshot>> {
    ctx.snapshots
        .or_default(server.unwrap_or_else(|| ctx.snapshots.default_server()))
        .ok()
}

fn cache_key(prefix: &str, server: Option<Server>) -> String {
    format!("{prefix}:{}", server.map_or("all", Server::as_str))
}

pub async fn roguelike(
    ctx: &AppContext,
    subject: &Subject,
    server: Option<&str>,
) -> Result<RoguelikeDistribution, AppError> {
    let server = server_filter(server)?;
    let key = cache_key(ROGUELIKE_PREFIX, server);
    let mut shared: RoguelikeDistribution = if let Some(cached) = ctx.cache.get_json(&key).await {
        cached
    } else {
        let mut conn = ctx.db.conn().await?;
        let (populations, grades) = stats::roguelike_grades(&mut conn, server).await?;
        let computed_at = stats::roguelike_grades_refreshed_at(&mut conn).await?;
        drop(conn);
        let snapshot = names_snapshot(ctx, server);
        let populations = populations
            .into_iter()
            .map(|p| (p.theme_id, p.population))
            .collect();
        let shared = RoguelikeDistribution {
            themes: roguelike_themes(
                &populations,
                &grades,
                snapshot.as_ref().map(|s| &s.grade.roguelike),
            ),
            computed_at: computed_at.map(|t| t.to_rfc3339()),
            personal: false,
            caller_counted: None,
        };
        ctx.cache.set_json(&key, &shared, DISTRIBUTION_TTL).await;
        shared
    };
    if let Some(user) = subject.user_id() {
        let mut conn = ctx.db.conn().await?;
        let rows = progress::roguelike(&mut conn, user).await?;
        shared.caller_counted = Some(stats::caller_counted(&mut conn, user, server).await?);
        drop(conn);
        let mut best = caller_band_grades(&rows);
        for theme in &mut shared.themes {
            theme.caller = Some(best.remove(&theme.theme_id).unwrap_or(RoguelikeCaller {
                best_grade: None,
                endings: Vec::new(),
            }));
        }
        shared.personal = true;
    }
    Ok(shared)
}

#[must_use]
pub fn roguelike_themes(
    populations: &BTreeMap<String, i64>,
    grades: &[RoguelikeGradeRow],
    data: Option<&RoguelikeGameData>,
) -> Vec<RoguelikeThemeDistribution> {
    populations
        .iter()
        .map(|(theme_id, &population)| {
            let theme = data.and_then(|d| d.themes.get(theme_id));
            let rows = grades.iter().filter(|g| &g.theme_id == theme_id);
            let mut series: BTreeMap<&str, Vec<GradeCount>> = BTreeMap::new();
            for row in rows {
                series.entry(&row.ending_id).or_default().push(GradeCount {
                    grade: row.grade,
                    users: row.users,
                });
            }
            for counts in series.values_mut() {
                counts.sort_by_key(|c| c.grade);
            }
            let any_ending = series.remove("").unwrap_or_default();
            let cleared: i64 = any_ending.iter().map(|c| c.users).sum();
            let known = theme.map(|t| t.endings.as_slice()).unwrap_or_default();
            let special: HashSet<&str> = theme
                .map(|t| t.special_endings.iter().map(|e| e.id.as_str()).collect())
                .unwrap_or_default();
            let unknown = series
                .keys()
                .copied()
                .filter(|id| !known.iter().any(|e| e.id == *id));
            let endings = known
                .iter()
                .map(|e| e.id.as_str())
                .filter(|id| !special.contains(id) || series.contains_key(id))
                .chain(unknown)
                .map(|id| {
                    let grades = series.get(id).cloned().unwrap_or_default();
                    EndingDistribution {
                        ending_id: id.to_owned(),
                        name: known.iter().find(|e| e.id == id).map(|e| e.name.clone()),
                        cleared: grades.iter().map(|c| c.users).sum(),
                        grades,
                    }
                })
                .collect();
            RoguelikeThemeDistribution {
                theme_id: theme_id.clone(),
                theme_name: theme.map(|t| t.theme_name.clone()),
                max_grade: theme.map(|t| t.max_difficulty_grade),
                population,
                no_clear: population - cleared,
                any_ending,
                endings,
                caller: None,
            }
        })
        .collect()
}

#[must_use]
pub fn caller_band_grades(rows: &[RoguelikeRow]) -> HashMap<String, RoguelikeCaller> {
    rows.iter()
        .map(|row| {
            let mut best: BTreeMap<String, i16> = BTreeMap::new();
            let squads = row
                .progress
                .pointer("/record/bandGrade")
                .and_then(Value::as_object);
            for endings in squads.into_iter().flat_map(|s| s.values()) {
                for (ending, grade) in endings.as_object().into_iter().flatten() {
                    let Some(grade) = grade
                        .as_u64()
                        .filter(|&g| g <= MAX_GRADE)
                        .and_then(|g| i16::try_from(g).ok())
                    else {
                        continue;
                    };
                    let slot = best.entry(ending.clone()).or_insert(grade);
                    *slot = (*slot).max(grade);
                }
            }
            let caller = RoguelikeCaller {
                best_grade: best.values().copied().max(),
                endings: best
                    .into_iter()
                    .map(|(ending_id, grade)| CallerEndingGrade { ending_id, grade })
                    .collect(),
            };
            (row.theme_id.clone(), caller)
        })
        .collect()
}

pub async fn crisis(
    ctx: &AppContext,
    subject: &Subject,
    server: Option<&str>,
) -> Result<CrisisDistribution, AppError> {
    let server = server_filter(server)?;
    let key = cache_key(CRISIS_PREFIX, server);
    let mut shared: CrisisDistribution = if let Some(cached) = ctx.cache.get_json(&key).await {
        cached
    } else {
        let mut conn = ctx.db.conn().await?;
        let rows = stats::medal_bands(&mut conn, server).await?;
        let computed_at = stats::medal_bands_refreshed_at(&mut conn).await?;
        drop(conn);
        let snapshot = names_snapshot(ctx, server);
        let shared = CrisisDistribution {
            seasons: crisis_seasons(&rows, snapshot.as_ref().map(|s| &s.grade.medals)),
            computed_at: computed_at.map(|t| t.to_rfc3339()),
            personal: false,
            caller_counted: None,
        };
        ctx.cache.set_json(&key, &shared, DISTRIBUTION_TTL).await;
        shared
    };
    if let Some(user) = subject.user_id() {
        let mut conn = ctx.db.conn().await?;
        let medals = progress::medals(&mut conn, user).await?;
        shared.caller_counted = Some(stats::caller_counted(&mut conn, user, server).await?);
        drop(conn);
        fill_caller_rungs(&mut shared.seasons, &earned_medals(&medals));
        shared.personal = true;
    }
    Ok(shared)
}

#[must_use]
pub fn earned_medals(rows: &[MedalRow]) -> HashSet<String> {
    rows.iter()
        .filter(|m| {
            is_medal_earned(
                m.val.as_ref().unwrap_or(&Value::Null),
                m.first_ts.unwrap_or(0),
                m.reach_ts.unwrap_or(0),
            )
        })
        .map(|m| m.medal_id.clone())
        .collect()
}

pub fn fill_caller_rungs(seasons: &mut [CrisisSeason], earned: &HashSet<String>) {
    for season in seasons {
        let participant = earned
            .iter()
            .any(|id| medal_season(id) == Some(season.season.as_str()));
        for ladder in &mut season.ladders {
            ladder.caller_rung = participant.then(|| {
                ladder
                    .bands
                    .iter()
                    .filter(|b| b.medal_id.as_ref().is_some_and(|id| earned.contains(id)))
                    .map(|b| b.rung)
                    .max()
                    .unwrap_or(0)
            });
        }
    }
}

#[must_use]
pub fn crisis_seasons(rows: &[MedalBandRow], medals: Option<&MedalData>) -> Vec<CrisisSeason> {
    let mut seasons: BTreeMap<(&str, i32, &str), CrisisSeason> = BTreeMap::new();
    let mut ladders: BTreeMap<(&str, &str), Vec<CrisisBand>> = BTreeMap::new();
    for row in rows {
        let number = row.season_number;
        seasons
            .entry((&row.family, number, &row.season))
            .or_insert_with(|| CrisisSeason {
                season: row.season.clone(),
                family: row.family.clone(),
                number,
                name: None,
                participants: row.participants,
                ladders: Vec::new(),
            });
        ladders
            .entry((&row.season, &row.stage))
            .or_default()
            .push(CrisisBand {
                rung: row.rung,
                threshold: row.threshold,
                medal_id: row.medal_id.clone(),
                medal_name: row
                    .medal_id
                    .as_ref()
                    .and_then(|id| medals?.medals.get(id))
                    .map(|m| m.medal_name.clone()),
                trimmed: row.trimmed,
                users: row.users,
            });
    }
    seasons
        .into_values()
        .map(|mut season| {
            season.ladders = ladders
                .iter()
                .filter(|((s, _), _)| *s == season.season)
                .map(|((_, stage), bands)| {
                    let mut bands = bands.clone();
                    bands.sort_by_key(|b| b.rung);
                    CrisisLadder {
                        stage: (*stage).to_owned(),
                        bands,
                        caller_rung: None,
                    }
                })
                .collect();
            season.name = season
                .ladders
                .iter()
                .flat_map(|l| &l.bands)
                .filter_map(|b| b.medal_id.as_deref())
                .find_map(|id| medals?.group_name(id))
                .map(str::to_owned);
            season
        })
        .collect()
}

#[must_use]
pub fn merged_ladders(tables: &[&MedalData]) -> (Vec<ScoreLadder>, Vec<(String, String)>) {
    let mut ladders: BTreeMap<(String, String), ScoreLadder> = BTreeMap::new();
    for table in tables {
        for ladder in table.score_ladders() {
            ladders
                .entry((ladder.season.clone(), ladder.stage.clone()))
                .or_insert(ladder);
        }
    }
    let seasons: BTreeSet<&str> = ladders.keys().map(|(s, _)| s.as_str()).collect();
    let mut members: BTreeSet<(String, String)> = BTreeSet::new();
    for table in tables {
        for season in &seasons {
            for id in table.season_medals(season) {
                members.insert(((*season).to_owned(), id));
            }
        }
    }
    (
        ladders.into_values().collect(),
        members.into_iter().collect(),
    )
}

#[must_use]
pub fn band_rungs(ladders: &[ScoreLadder]) -> Vec<BandRung> {
    let mut rows = Vec::new();
    for ladder in ladders {
        let row =
            |rung: i16, medal_id: Option<String>, threshold: Option<i64>, trimmed: bool| BandRung {
                family: ladder.family.clone(),
                season_number: i32::try_from(ladder.number).unwrap_or(i32::MAX),
                season: ladder.season.clone(),
                stage: ladder.stage.clone(),
                rung,
                medal_id,
                threshold,
                trimmed,
            };
        rows.push(row(0, None, None, false));
        for (rung, step) in (1..).zip(&ladder.rungs) {
            rows.push(row(
                rung,
                Some(step.medal_id.clone()),
                Some(step.threshold),
                step.trimmed,
            ));
        }
    }
    rows
}
