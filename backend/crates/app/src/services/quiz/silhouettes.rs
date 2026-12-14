use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Duration, NaiveDate, Utc};
use myrtle_db::DbError;
use myrtle_db::repos::silhouette_quiz::{self as repo, Board, BoardRow, NewRun, RunRow};
use myrtle_types::Server;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::operators::{CLOCK_SLACK_MS, TOKEN_MAX_AGE_MS, count, data_server, resolve_server};
use super::silhouette_stats;
use crate::policy::Subject;
use crate::services::leaderboard::search::PLAYABLE;
use crate::{AppContext, AppError};

pub const TOKEN_VERSION: u8 = 2;
pub const ENDLESS_STRIKES: usize = 3;
pub const MAX_GUESSES: i32 = 3;
pub const HINTS: i32 = 3;
pub const MIN_MS_PER_ROUND: i64 = 1_000;
pub const RUNS_PER_HOUR: i64 = 30;
pub const ROUNDS_MAX: usize = 2000;
pub const LIMIT_DEFAULT: i64 = 50;
pub const LIMIT_MAX: i64 = 100;
const TOKEN_CONTEXT: &str = "silhouette-quiz:v2:";
pub const FIXED_MODES: [(&str, usize); 4] = [
    ("classic", 10),
    ("classic20", 20),
    ("classic50", 50),
    ("classic100", 100),
];
const ARTS: [&str; 7] = ["b", "e", "o", "be", "bo", "eo", "beo"];
pub const POOLS: [&str; 4] = ["all", "easy", "medium", "hard"];
const SORTS: [&str; 3] = ["best", "points", "runs"];
pub const PREVIEW_ROUNDS: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteStartRequest {
    #[serde(default)]
    #[ts(optional)]
    pub server: Option<String>,
    pub mode: String,
    pub art: String,
    pub pool: String,
    #[serde(default)]
    #[ts(optional)]
    pub tier_date: Option<String>,
    #[serde(default)]
    #[ts(optional)]
    pub with_cn: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteRunToken {
    pub token: String,
    pub drawable: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteRoundInput {
    pub id: String,
    #[serde(default)]
    #[ts(optional)]
    pub skin: Option<String>,
    #[serde(default = "base_art")]
    pub variant: u8,
    pub wrong: i32,
    pub hints: i32,
    pub named: bool,
    #[serde(default)]
    pub guesses: Vec<String>,
}

const fn base_art() -> u8 {
    1
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteRoundDetail {
    pub id: String,
    pub skin: Option<String>,
    pub variant: u8,
    pub wrong: i32,
    pub hints: i32,
    pub named: bool,
    pub points: i32,
    #[serde(default)]
    pub guesses: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteSubmitRequest {
    pub token: String,
    pub rounds: Vec<SilhouetteRoundInput>,
    #[serde(default)]
    pub discarded: u32,
    #[ts(type = "number")]
    pub elapsed_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteRun {
    pub id: Uuid,
    pub server: String,
    pub mode: String,
    pub art: String,
    pub pool: String,
    pub with_cn: bool,
    pub score: i32,
    pub named: i32,
    pub rounds: i32,
    #[ts(type = "number")]
    pub elapsed_ms: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteRunPosted {
    pub run: SilhouetteRun,
    #[ts(type = "number")]
    pub rank: i64,
    #[ts(type = "number")]
    pub rank_total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteBoardUser {
    pub id: Uuid,
    pub uid: String,
    pub name: String,
    pub avatar_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteBoardEntry {
    #[ts(type = "number")]
    pub rank: i64,
    pub user: SilhouetteBoardUser,
    pub run: SilhouetteRun,
    pub preview: Vec<SilhouetteRoundDetail>,
    #[ts(type = "number")]
    pub runs: i64,
    #[ts(type = "number")]
    pub points: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteRunView {
    pub run: SilhouetteRun,
    pub user: SilhouetteBoardUser,
    pub rounds: Vec<SilhouetteRoundDetail>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct SilhouetteLeaderboard {
    pub entries: Vec<SilhouetteBoardEntry>,
    #[ts(type = "number")]
    pub rank_total: i64,
    pub me: Option<SilhouetteBoardEntry>,
}

/// `m` mode, `a` art, `p` pool, `d` its tier day, `s` data server, `c` with CN-only operators, `k` how many it could draw at the start, `t` start in epoch ms, `n` nonce
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SilhouetteTokenPayload {
    pub v: u8,
    pub n: String,
    pub s: String,
    pub m: String,
    pub a: String,
    pub p: String,
    pub d: String,
    pub t: i64,
    #[serde(default)]
    pub c: bool,
    #[serde(default)]
    pub k: Option<u32>,
}

#[must_use]
pub fn sign_token(secret: &str, payload: &SilhouetteTokenPayload) -> String {
    super::sign_payload(secret, TOKEN_CONTEXT, payload)
}

pub fn verify_token(secret: &str, token: &str) -> Result<SilhouetteTokenPayload, AppError> {
    let payload: SilhouetteTokenPayload = super::verify_payload(secret, TOKEN_CONTEXT, token)?;
    if payload.v != TOKEN_VERSION {
        return Err(AppError::bad_request(format!(
            "run token version {} is not supported",
            payload.v
        )));
    }
    Ok(payload)
}

#[must_use]
pub fn fixed_rounds(mode: &str) -> Option<usize> {
    FIXED_MODES
        .iter()
        .find(|(m, _)| *m == mode)
        .map(|&(_, n)| n)
}

fn check_mode(mode: &str) -> Result<(), AppError> {
    if mode == "endless" || fixed_rounds(mode).is_some() {
        Ok(())
    } else {
        Err(AppError::BadRequest(format!(
            "mode `{mode}` must be classic, classic20, classic50, classic100 or endless"
        )))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ArtSet {
    pub base: bool,
    pub elite2: bool,
    pub outfits: bool,
}

impl ArtSet {
    pub fn parse(art: &str) -> Result<Self, AppError> {
        if !ARTS.contains(&art) {
            return Err(AppError::BadRequest(format!(
                "art `{art}` must be a non-empty mix of b, e and o, in that order"
            )));
        }
        Ok(Self {
            base: art.contains('b'),
            elite2: art.contains('e'),
            outfits: art.contains('o'),
        })
    }

    #[must_use]
    pub const fn draws(self, stars: i16, has_outfits: bool) -> bool {
        self.base || (self.elite2 && stars >= 4) || (self.outfits && has_outfits)
    }
}

fn check_pool(pool: &str) -> Result<(), AppError> {
    if POOLS.contains(&pool) {
        Ok(())
    } else {
        Err(AppError::BadRequest(format!(
            "pool `{pool}` must be all, easy, medium or hard"
        )))
    }
}

pub type Roster = HashMap<String, i16>;

pub fn roster(ctx: &AppContext, server: Server) -> Result<Roster, AppError> {
    let snapshot = ctx.snapshots.get(server).ok_or_else(|| {
        AppError::BadRequest(format!(
            "no game data is loaded for server `{}`",
            server.as_str()
        ))
    })?;
    Ok(snapshot
        .model
        .operators
        .iter()
        .filter(|(_, op)| !op.is_not_obtainable && PLAYABLE.contains(&op.profession))
        .map(|(id, op)| (id.clone(), op.rarity.to_star_int()))
        .collect())
}

fn nameable(ctx: &AppContext, server: Server, with_cn: bool) -> HashSet<String> {
    let mut ids: HashSet<String> = ctx
        .snapshots
        .get(server)
        .map(|s| s.model.operators.keys().cloned().collect())
        .unwrap_or_default();
    if with_cn && let Some(cn) = ctx.snapshots.get(Server::CN) {
        ids.extend(cn.model.operators.keys().cloned());
    }
    ids
}

pub struct RunRoster {
    pub roster: Roster,
    pub tier_roster: Roster,
    pub outfits: Outfits,
}

#[must_use]
pub fn with_cn_for(server: Server, asked: bool) -> bool {
    asked && server.data_server() != Server::CN
}

pub fn run_roster(ctx: &AppContext, server: Server, with_cn: bool) -> Result<RunRoster, AppError> {
    let own = roster(ctx, server)?;
    let mut wardrobe = outfits(ctx, server)?;
    if !with_cn {
        return Ok(RunRoster {
            roster: own.clone(),
            tier_roster: own,
            outfits: wardrobe,
        });
    }
    let cn_missing = |_| AppError::bad_request("CN game data is not loaded");
    let mut all = roster(ctx, Server::CN).map_err(cn_missing)?;
    let cn_outfits = outfits(ctx, Server::CN).map_err(cn_missing)?;
    all.extend(own.iter().map(|(id, stars)| (id.clone(), *stars)));
    for (wearer, skins) in cn_outfits {
        if !own.contains_key(&wearer) && all.contains_key(&wearer) {
            wardrobe.insert(wearer, skins);
        }
    }
    Ok(RunRoster {
        roster: all,
        tier_roster: own,
        outfits: wardrobe,
    })
}

fn tier_day(named: Option<&str>, now: DateTime<Utc>) -> Result<NaiveDate, AppError> {
    let today = now.date_naive();
    let Some(named) = named.map(str::trim).filter(|d| !d.is_empty()) else {
        return Ok(today);
    };
    let day = NaiveDate::parse_from_str(named, "%Y-%m-%d")
        .map_err(|_| AppError::BadRequest(format!("tierDate `{named}` is not a YYYY-MM-DD day")))?;
    if day == today || today.pred_opt() == Some(day) {
        Ok(day)
    } else {
        Err(AppError::bad_request(
            "tierDate is stale: reload the tiers and start a new run",
        ))
    }
}

pub type Outfits = HashMap<String, HashSet<String>>;

pub fn outfits(ctx: &AppContext, server: Server) -> Result<Outfits, AppError> {
    let snapshot = ctx.snapshots.get(server).ok_or_else(|| {
        AppError::BadRequest(format!(
            "no game data is loaded for server `{}`",
            server.as_str()
        ))
    })?;
    let mut by_wearer = Outfits::new();
    for id in snapshot.model.skins.char_skins.keys() {
        if let Some((wearer, _)) = id.split_once('@').filter(|(w, _)| !w.is_empty()) {
            by_wearer
                .entry(wearer.to_owned())
                .or_default()
                .insert(id.clone());
        }
    }
    Ok(by_wearer)
}

#[must_use]
pub fn drawable(
    roster: &Roster,
    art: ArtSet,
    outfits: &Outfits,
    tier: Option<&HashSet<String>>,
) -> HashSet<String> {
    roster
        .iter()
        .filter(|(id, stars)| {
            art.draws(**stars, outfits.contains_key(*id)) && tier.is_none_or(|t| t.contains(*id))
        })
        .map(|(id, _)| id.clone())
        .collect()
}

#[must_use]
pub fn round_points(round: &SilhouetteRoundInput) -> i32 {
    if round.named {
        (3 - round.wrong - round.hints).max(1)
    } else {
        0
    }
}

fn check_sort(sort: &str) -> Result<(), AppError> {
    if SORTS.contains(&sort) {
        Ok(())
    } else {
        Err(AppError::BadRequest(format!(
            "sort `{sort}` must be best, points or runs"
        )))
    }
}

pub struct RunRules<'a> {
    pub art: ArtSet,
    pub drawable: &'a HashSet<String>,
    pub roster: &'a Roster,
    pub outfits: &'a Outfits,
}

fn check_round(i: usize, r: &SilhouetteRoundInput, rules: &RunRules<'_>) -> Result<(), AppError> {
    let RunRules {
        art,
        drawable,
        roster,
        outfits,
    } = rules;
    let fail = |why: String| Err(AppError::BadRequest(format!("rounds[{i}]: {why}")));
    if !drawable.contains(&r.id) {
        return fail(format!("`{}` is not in this run's pool", r.id));
    }
    if !(0..=MAX_GUESSES).contains(&r.wrong) || !(0..=HINTS).contains(&r.hints) {
        return fail(format!(
            "wrong must be 0 to {MAX_GUESSES} and hints 0 to {HINTS}"
        ));
    }
    if !(1..=2).contains(&r.variant) || (r.variant == 2 && r.skin.is_some()) {
        return fail(format!("variant {} cannot show here", r.variant));
    }
    if r.named && r.wrong >= MAX_GUESSES {
        return fail(format!(
            "a round with {MAX_GUESSES} wrong names is missed, not named"
        ));
    }
    match r.skin.as_deref() {
        Some(_) if !art.outfits => fail("this run shows no outfits".into()),
        Some(skin) if !outfits.get(&r.id).is_some_and(|s| s.contains(skin)) => {
            fail(format!("`{skin}` is not an outfit of `{}`", r.id))
        }
        None if r.variant == 2 && !art.elite2 => fail("this run shows no Elite 2 art".into()),
        None if r.variant == 2 && roster.get(&r.id).is_none_or(|&stars| stars < 4) => {
            fail(format!(
                "`{}` has no Elite 2 art: only 4 to 6 star operators promote that far",
                r.id
            ))
        }
        None if r.variant == 1 && !art.base => fail("this run shows no base art".into()),
        _ => Ok(()),
    }
}

pub fn score_rounds(
    mode: &str,
    rules: &RunRules<'_>,
    rounds: &[SilhouetteRoundInput],
    discarded: usize,
) -> Result<(i32, usize), AppError> {
    score_rounds_from(mode, rules, rounds, discarded, rules.drawable.len())
}

pub fn score_rounds_from(
    mode: &str,
    rules: &RunRules<'_>,
    rounds: &[SilhouetteRoundInput],
    discarded: usize,
    pool_size: usize,
) -> Result<(i32, usize), AppError> {
    check_mode(mode)?;
    if rounds.is_empty() {
        return Err(AppError::bad_request("rounds: play at least one round"));
    }
    if rounds.len() > ROUNDS_MAX {
        return Err(AppError::BadRequest(format!(
            "rounds: at most {ROUNDS_MAX}"
        )));
    }
    let mut seen = HashSet::new();
    for (i, r) in rounds.iter().enumerate() {
        check_round(i, r, rules)?;
        if !seen.insert(r.id.as_str()) {
            return Err(AppError::BadRequest(format!(
                "rounds[{i}]: `{}` was already drawn this run",
                r.id
            )));
        }
    }

    if discarded > pool_size - rounds.len().min(pool_size) {
        return Err(AppError::bad_request(
            "discarded: more operators than the pool has left",
        ));
    }
    let playable = pool_size - discarded;
    let misses = rounds.iter().filter(|r| !r.named).count();
    if let Some(fixed) = fixed_rounds(mode) {
        let limit = fixed.min(playable);
        if rounds.len() != limit {
            return Err(AppError::BadRequest(format!(
                "a {mode} run is {limit} rounds, not {}",
                rounds.len()
            )));
        }
    } else {
        let third_miss_last = misses == ENDLESS_STRIKES && rounds.last().is_some_and(|r| !r.named);
        let exhausted = misses < ENDLESS_STRIKES && rounds.len() == playable;
        if !(third_miss_last || exhausted) {
            return Err(AppError::bad_request(
                "an endless run ends on its third miss, or when every operator has been drawn",
            ));
        }
    }
    let score = rounds.iter().map(round_points).sum();
    Ok((score, rounds.len() - misses))
}

#[must_use]
pub fn round_details(
    rounds: &[SilhouetteRoundInput],
    nameable: &HashSet<String>,
) -> Vec<SilhouetteRoundDetail> {
    rounds
        .iter()
        .map(|r| SilhouetteRoundDetail {
            guesses: {
                let mut seen = HashSet::new();
                r.guesses
                    .iter()
                    .filter(|g| **g != r.id && nameable.contains(*g) && seen.insert(g.as_str()))
                    .take(usize::try_from(r.wrong).unwrap_or(0))
                    .cloned()
                    .collect()
            },
            id: r.id.clone(),
            skin: r.skin.clone(),
            variant: r.variant,
            wrong: r.wrong,
            hints: r.hints,
            named: r.named,
            points: round_points(r),
        })
        .collect()
}

fn parse_details(value: serde_json::Value) -> Vec<SilhouetteRoundDetail> {
    serde_json::from_value(value).unwrap_or_default()
}

pub async fn start(
    ctx: &AppContext,
    input: SilhouetteStartRequest,
) -> Result<SilhouetteRunToken, AppError> {
    start_at(ctx, input, Utc::now()).await
}

pub async fn start_at(
    ctx: &AppContext,
    input: SilhouetteStartRequest,
    now: DateTime<Utc>,
) -> Result<SilhouetteRunToken, AppError> {
    check_mode(&input.mode)?;
    let art = ArtSet::parse(&input.art)?;
    check_pool(&input.pool)?;
    let server = resolve_server(ctx, input.server.as_deref())?;
    let with_cn = with_cn_for(server, input.with_cn == Some(true));
    let run = run_roster(ctx, server, with_cn)?;
    let (day, tiers) = if input.pool == "all" {
        (String::new(), None)
    } else {
        let day = tier_day(input.tier_date.as_deref(), now)?;
        (
            day.to_string(),
            Some(silhouette_stats::tiers(ctx, server, &run.tier_roster, day).await?),
        )
    };
    let tier = tiers.as_ref().and_then(|t| t.get(&input.pool));
    let drawable = drawable(&run.roster, art, &run.outfits, tier).len();
    let pool_size = u32::try_from(drawable).map_err(AppError::internal)?;
    let payload = SilhouetteTokenPayload {
        v: TOKEN_VERSION,
        n: hex::encode(rand::random::<[u8; 16]>()),
        s: server.as_str().to_owned(),
        m: input.mode,
        a: input.art,
        p: input.pool,
        d: day,
        t: now.timestamp_millis(),
        c: with_cn,
        k: Some(pool_size),
    };
    Ok(SilhouetteRunToken {
        token: sign_token(&ctx.secrets.jwt, &payload),
        drawable: count(drawable)?,
    })
}

pub async fn submit(
    ctx: &AppContext,
    subject: &Subject,
    input: SilhouetteSubmitRequest,
) -> Result<SilhouetteRunPosted, AppError> {
    submit_at(ctx, subject, input, Utc::now()).await
}

pub async fn submit_at(
    ctx: &AppContext,
    subject: &Subject,
    input: SilhouetteSubmitRequest,
    now: DateTime<Utc>,
) -> Result<SilhouetteRunPosted, AppError> {
    let user = subject.user_id().ok_or(AppError::Unauthorized)?;
    let token = verify_token(&ctx.secrets.jwt, &input.token)?;
    check_mode(&token.m)?;
    let art = ArtSet::parse(&token.a)?;
    check_pool(&token.p)?;
    let wall_ms = now.timestamp_millis() - token.t;
    if wall_ms > TOKEN_MAX_AGE_MS {
        return Err(AppError::bad_request(
            "the run token has expired: start a new run",
        ));
    }
    let server = Server::parse(&token.s)
        .ok_or_else(|| AppError::bad_request("the run token names an unknown server"))?;
    let started_at = DateTime::from_timestamp_millis(token.t)
        .ok_or_else(|| AppError::bad_request("the run token's start time is out of range"))?;
    if input.elapsed_ms < 0 {
        return Err(AppError::bad_request("elapsedMs cannot be negative"));
    }

    let with_cn = with_cn_for(server, token.c);
    let RunRoster {
        roster,
        tier_roster,
        outfits,
    } = run_roster(ctx, server, with_cn)?;
    let tiers = if token.p == "all" {
        None
    } else {
        let day = NaiveDate::parse_from_str(&token.d, "%Y-%m-%d")
            .map_err(|_| AppError::bad_request("the run token names no tier day"))?;
        Some(silhouette_stats::tiers(ctx, server, &tier_roster, day).await?)
    };
    let drawable = drawable(
        &roster,
        art,
        &outfits,
        tiers.as_ref().and_then(|t| t.get(&token.p)),
    );
    let discarded = usize::try_from(input.discarded).unwrap_or(usize::MAX);
    let rules = RunRules {
        art,
        drawable: &drawable,
        roster: &roster,
        outfits: &outfits,
    };
    let pool_size = token
        .k
        .map_or(drawable.len(), |k| usize::try_from(k).unwrap_or(usize::MAX));
    let (score, named) = score_rounds_from(&token.m, &rules, &input.rounds, discarded, pool_size)?;
    if score == 0 {
        return Err(AppError::bad_request(
            "name at least one operator to post a run",
        ));
    }
    if input.elapsed_ms > wall_ms + CLOCK_SLACK_MS {
        return Err(AppError::bad_request(
            "elapsedMs is longer than the run has existed",
        ));
    }
    let played = i64::try_from(input.rounds.len()).map_err(AppError::internal)?;
    if input.elapsed_ms < played * MIN_MS_PER_ROUND {
        return Err(AppError::BadRequest(format!(
            "{played} rounds in {} ms is faster than anyone can play",
            input.elapsed_ms
        )));
    }

    let detail = serde_json::to_value(round_details(
        &input.rounds,
        &nameable(ctx, server, with_cn),
    ))
    .map_err(AppError::internal)?;
    let mut conn = ctx.db.conn().await?;
    let row = repo::insert_capped(
        &mut conn,
        NewRun {
            user,
            server: &token.s,
            mode: &token.m,
            art: &token.a,
            pool: &token.p,
            with_cn,
            score,
            named: count(named)?,
            rounds: count(input.rounds.len())?,
            elapsed_ms: input.elapsed_ms,
            round_detail: &detail,
            nonce: &token.n,
            started_at,
            created_at: now,
        },
        now - Duration::hours(1),
        RUNS_PER_HOUR,
    )
    .await
    .map_err(|e| match e {
        DbError::Conflict { constraint } if constraint == repo::NONCE_CONSTRAINT => {
            AppError::Conflict("This run was already posted".into())
        }
        other => other.into(),
    })?
    .ok_or(AppError::RateLimited)?;
    let board = Board {
        server: &row.server,
        mode: &row.mode,
        art: &row.art,
        pool: &row.pool,
        with_cn: row.with_cn,
        sort: "best",
    };
    let standing = repo::standing(&mut conn, board, user)
        .await?
        .ok_or_else(|| AppError::internal("a posted silhouette run is missing from its board"))?;
    Ok(SilhouetteRunPosted {
        run: to_run(row),
        rank: standing.rank,
        rank_total: standing.rank_total,
    })
}

#[derive(Debug, Clone, Copy)]
pub struct BoardQuery<'a> {
    pub server: Option<Server>,
    pub mode: &'a str,
    pub art: &'a str,
    pub pool: &'a str,
    pub with_cn: bool,
    pub sort: &'a str,
    pub limit: Option<i64>,
}

pub async fn leaderboard(
    ctx: &AppContext,
    subject: &Subject,
    query: BoardQuery<'_>,
) -> Result<SilhouetteLeaderboard, AppError> {
    check_mode(query.mode)?;
    ArtSet::parse(query.art)?;
    check_sort(query.sort)?;
    check_pool(query.pool)?;
    let server = data_server(ctx, query.server);
    let board = Board {
        server: server.as_str(),
        mode: query.mode,
        art: query.art,
        pool: query.pool,
        with_cn: with_cn_for(server, query.with_cn),
        sort: query.sort,
    };
    let limit = query.limit.unwrap_or(LIMIT_DEFAULT).clamp(1, LIMIT_MAX);
    let mut conn = ctx.db.conn().await?;
    let rows = repo::board(&mut conn, board, limit).await?;
    let me = match subject.user_id() {
        Some(user) => repo::standing(&mut conn, board, user).await?,
        None => None,
    };
    Ok(SilhouetteLeaderboard {
        rank_total: rows.first().map_or(0, |r| r.rank_total),
        entries: rows.into_iter().map(to_entry).collect(),
        me: me.map(to_entry),
    })
}

pub async fn mine(
    ctx: &AppContext,
    subject: &Subject,
    server: Option<Server>,
    limit: Option<i64>,
) -> Result<Vec<SilhouetteRun>, AppError> {
    let user = subject.user_id().ok_or(AppError::Unauthorized)?;
    let server = data_server(ctx, server);
    let limit = limit.unwrap_or(LIMIT_DEFAULT).clamp(1, LIMIT_MAX);
    let rows = repo::find_by_user(&mut *ctx.db.conn().await?, user, server.as_str(), limit).await?;
    Ok(rows.into_iter().map(to_run).collect())
}

pub async fn run(
    ctx: &AppContext,
    subject: &Subject,
    id: Uuid,
) -> Result<SilhouetteRunView, AppError> {
    let mut conn = ctx.db.conn().await?;
    let row = repo::find_by_id(&mut conn, id)
        .await?
        .filter(|r| r.public || subject.user_id().is_some_and(|u| u.0 == r.user_id))
        .ok_or_else(|| AppError::NotFound(Some("No such run".into())))?;
    Ok(SilhouetteRunView {
        run: SilhouetteRun {
            id: row.id,
            server: row.server,
            mode: row.mode,
            art: row.art,
            pool: row.pool,
            with_cn: row.with_cn,
            score: row.score,
            named: row.named,
            rounds: row.rounds,
            elapsed_ms: row.elapsed_ms,
            created_at: row.created_at,
        },
        user: SilhouetteBoardUser {
            id: row.user_id,
            uid: row.uid,
            name: row.name,
            avatar_id: row.avatar_id,
        },
        rounds: parse_details(row.round_detail),
    })
}

fn to_run(row: RunRow) -> SilhouetteRun {
    SilhouetteRun {
        id: row.id,
        server: row.server,
        mode: row.mode,
        art: row.art,
        pool: row.pool,
        with_cn: row.with_cn,
        score: row.score,
        named: row.named,
        rounds: row.rounds,
        elapsed_ms: row.elapsed_ms,
        created_at: row.created_at,
    }
}

fn to_entry(row: BoardRow) -> SilhouetteBoardEntry {
    let mut preview = parse_details(row.round_detail);
    preview.truncate(PREVIEW_ROUNDS);
    SilhouetteBoardEntry {
        rank: row.rank,
        preview,
        runs: row.runs,
        points: row.points,
        run: SilhouetteRun {
            id: row.id,
            server: row.server,
            mode: row.mode,
            art: row.art,
            pool: row.pool,
            with_cn: row.with_cn,
            score: row.score,
            named: row.named,
            rounds: row.rounds,
            elapsed_ms: row.elapsed_ms,
            created_at: row.created_at,
        },
        user: SilhouetteBoardUser {
            id: row.user_id,
            uid: row.uid,
            name: row.name,
            avatar_id: row.avatar_id,
        },
    }
}
