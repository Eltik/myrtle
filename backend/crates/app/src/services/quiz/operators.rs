use std::collections::HashSet;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Duration, Utc};
use myrtle_db::DbError;
use myrtle_db::repos::operator_quiz::{self as repo, Board, BoardRow, NewRun, RunRow};
use myrtle_types::Server;
use serde::{Deserialize, Serialize};
use subtle::ConstantTimeEq;
use uuid::Uuid;

use crate::cache::hmac_hex;
use crate::policy::Subject;
use crate::services::leaderboard::search::PLAYABLE;
use crate::{AppContext, AppError};

pub const TOKEN_VERSION: u8 = 1;
pub const TOKEN_MAX_AGE_MS: i64 = 30 * 24 * 60 * 60 * 1000;
pub const CLOCK_SLACK_MS: i64 = 15_000;
pub const MIN_MS_PER_NAME: i64 = 1_000;
pub const RUNS_PER_HOUR: i64 = 30;
pub const GUESSED_MAX: usize = 2000;
pub const LIMIT_DEFAULT: i64 = 50;
pub const LIMIT_MAX: i64 = 100;
const TOKEN_CONTEXT: &str = "operator-quiz:v1:";

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizStartRequest {
    #[serde(default)]
    #[ts(optional)]
    pub server: Option<String>,
    pub rarities: Vec<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizRunToken {
    pub token: String,
    pub total: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizSubmitRequest {
    pub token: String,
    pub guessed: Vec<String>,
    #[ts(type = "number")]
    pub elapsed_ms: i64,
    pub assisted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizRun {
    pub id: Uuid,
    pub server: String,
    pub pool: String,
    pub named: i32,
    pub total: i32,
    #[ts(type = "number")]
    pub elapsed_ms: i64,
    pub completed: bool,
    pub assisted: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizRunPosted {
    pub run: QuizRun,
    #[ts(type = "number")]
    pub rank: i64,
    #[ts(type = "number")]
    pub rank_total: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizBoardUser {
    pub id: Uuid,
    pub uid: String,
    pub name: String,
    pub avatar_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizBoardEntry {
    #[ts(type = "number")]
    pub rank: i64,
    pub user: QuizBoardUser,
    pub run: QuizRun,
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[serde(rename_all = "camelCase")]
#[ts(export)]
pub struct QuizLeaderboard {
    pub entries: Vec<QuizBoardEntry>,
    #[ts(type = "number")]
    pub rank_total: i64,
    pub me: Option<QuizBoardEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct QuizTokenPayload {
    pub v: u8,
    pub n: String,
    pub s: String,
    pub p: String,
    pub t: i64,
}

#[must_use]
pub fn sign_token(secret: &str, payload: &QuizTokenPayload) -> String {
    let body = URL_SAFE_NO_PAD.encode(serde_json::to_vec(payload).unwrap_or_default());
    format!("{body}.{}", signature(secret, &body))
}

fn signature(secret: &str, body: &str) -> String {
    hmac_hex(
        secret.as_bytes(),
        format!("{TOKEN_CONTEXT}{body}").as_bytes(),
    )
}

pub fn verify_token(secret: &str, token: &str) -> Result<QuizTokenPayload, AppError> {
    let malformed = || AppError::bad_request("the run token is malformed");
    let (body, presented) = token.split_once('.').ok_or_else(malformed)?;
    let expected = signature(secret, body);
    if !bool::from(expected.as_bytes().ct_eq(presented.as_bytes())) {
        return Err(AppError::bad_request(
            "the run token's signature does not match",
        ));
    }
    let bytes = URL_SAFE_NO_PAD.decode(body).map_err(|_| malformed())?;
    let payload: QuizTokenPayload = serde_json::from_slice(&bytes).map_err(|_| malformed())?;
    if payload.v != TOKEN_VERSION {
        return Err(AppError::bad_request(format!(
            "run token version {} is not supported",
            payload.v
        )));
    }
    Ok(payload)
}

pub fn pool_signature(rarities: &[i32]) -> Result<String, AppError> {
    if rarities.is_empty() {
        return Err(AppError::bad_request("rarities: pick at least one rarity"));
    }
    if let Some(bad) = rarities.iter().find(|r| !(1..=6).contains(*r)) {
        return Err(AppError::bad_request(format!(
            "rarities: {bad} is not a rarity from 1 to 6"
        )));
    }
    let mut sorted = rarities.to_vec();
    sorted.sort_unstable_by(|a, b| b.cmp(a));
    sorted.dedup();
    Ok(sorted.iter().map(i32::to_string).collect())
}

pub fn parse_pool(pool: &str) -> Result<Vec<i16>, AppError> {
    let stars: Vec<i16> = pool
        .bytes()
        .map(|b| (b'1'..=b'6').contains(&b).then(|| i16::from(b - b'0')))
        .collect::<Option<_>>()
        .unwrap_or_default();
    let canonical = (1..=6).contains(&pool.len())
        && stars.len() == pool.len()
        && stars.windows(2).all(|w| w[0] > w[1]);
    if canonical {
        Ok(stars)
    } else {
        Err(AppError::BadRequest(format!(
            "pool `{pool}` must list distinct rarities 1 to 6, highest first, like 654321"
        )))
    }
}

pub fn pool_ids(
    ctx: &AppContext,
    server: Server,
    stars: &[i16],
) -> Result<HashSet<String>, AppError> {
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
        .filter(|(_, op)| {
            !op.is_not_obtainable
                && PLAYABLE.contains(&op.profession)
                && stars.contains(&op.rarity.to_star_int())
        })
        .map(|(id, _)| id.clone())
        .collect())
}

fn resolve_server(ctx: &AppContext, server: Option<&str>) -> Result<Server, AppError> {
    let named = server.map(str::trim).filter(|s| !s.is_empty());
    let server = match named {
        Some(s) => Server::parse(s)
            .ok_or_else(|| AppError::bad_request(format!("unknown server `{s}`")))?,
        None => ctx.snapshots.default_server(),
    };
    Ok(server.data_server())
}

fn data_server(ctx: &AppContext, server: Option<Server>) -> Server {
    server
        .unwrap_or_else(|| ctx.snapshots.default_server())
        .data_server()
}

fn count(n: usize) -> Result<i32, AppError> {
    i32::try_from(n).map_err(AppError::internal)
}

pub fn start(ctx: &AppContext, input: QuizStartRequest) -> Result<QuizRunToken, AppError> {
    start_at(ctx, input, Utc::now())
}

pub fn start_at(
    ctx: &AppContext,
    input: QuizStartRequest,
    now: DateTime<Utc>,
) -> Result<QuizRunToken, AppError> {
    let server = resolve_server(ctx, input.server.as_deref())?;
    let pool = pool_signature(&input.rarities)?;
    let total = pool_ids(ctx, server, &parse_pool(&pool)?)?.len();
    let payload = QuizTokenPayload {
        v: TOKEN_VERSION,
        n: hex::encode(rand::random::<[u8; 16]>()),
        s: server.as_str().to_owned(),
        p: pool,
        t: now.timestamp_millis(),
    };
    Ok(QuizRunToken {
        token: sign_token(&ctx.secrets.jwt, &payload),
        total: count(total)?,
    })
}

pub async fn submit(
    ctx: &AppContext,
    subject: &Subject,
    input: QuizSubmitRequest,
) -> Result<QuizRunPosted, AppError> {
    submit_at(ctx, subject, input, Utc::now()).await
}

pub async fn submit_at(
    ctx: &AppContext,
    subject: &Subject,
    input: QuizSubmitRequest,
    now: DateTime<Utc>,
) -> Result<QuizRunPosted, AppError> {
    let user = subject.user_id().ok_or(AppError::Unauthorized)?;
    let token = verify_token(&ctx.secrets.jwt, &input.token)?;
    let now_ms = now.timestamp_millis();
    let wall_ms = now_ms - token.t;
    if wall_ms > TOKEN_MAX_AGE_MS {
        return Err(AppError::bad_request(
            "the run token has expired: start a new run",
        ));
    }
    let server = Server::parse(&token.s)
        .ok_or_else(|| AppError::bad_request("the run token names an unknown server"))?;
    let started_at = DateTime::from_timestamp_millis(token.t)
        .ok_or_else(|| AppError::bad_request("the run token's start time is out of range"))?;
    if input.guessed.len() > GUESSED_MAX {
        return Err(AppError::BadRequest(format!(
            "guessed: at most {GUESSED_MAX} ids"
        )));
    }
    if input.elapsed_ms < 0 {
        return Err(AppError::bad_request("elapsedMs cannot be negative"));
    }

    let pool = pool_ids(ctx, server, &parse_pool(&token.p)?)?;
    let named = input
        .guessed
        .iter()
        .filter(|id| pool.contains(id.as_str()))
        .collect::<HashSet<_>>()
        .len();
    if named == 0 {
        return Err(AppError::bad_request(
            "name at least one operator to post a run",
        ));
    }
    if input.elapsed_ms > wall_ms + CLOCK_SLACK_MS {
        return Err(AppError::bad_request(
            "elapsedMs is longer than the run has existed",
        ));
    }
    if input.elapsed_ms < named as i64 * MIN_MS_PER_NAME {
        return Err(AppError::BadRequest(format!(
            "{named} names in {} ms is faster than anyone can type",
            input.elapsed_ms
        )));
    }

    let mut conn = ctx.db.conn().await?;
    let row = repo::insert_capped(
        &mut conn,
        NewRun {
            user,
            server: &token.s,
            pool: &token.p,
            named: count(named)?,
            total: count(pool.len())?,
            elapsed_ms: input.elapsed_ms,
            completed: named == pool.len(),
            assisted: input.assisted,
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
        pool: &row.pool,
        hints: row.assisted,
    };
    let standing = repo::standing(&mut conn, board, user)
        .await?
        .ok_or_else(|| AppError::internal("a posted quiz run is missing from its board"))?;
    Ok(QuizRunPosted {
        run: to_run(row),
        rank: standing.rank,
        rank_total: standing.rank_total,
    })
}

pub async fn leaderboard(
    ctx: &AppContext,
    subject: &Subject,
    server: Option<Server>,
    pool: &str,
    hints: bool,
    limit: Option<i64>,
) -> Result<QuizLeaderboard, AppError> {
    parse_pool(pool)?;
    let server = data_server(ctx, server);
    let board = Board {
        server: server.as_str(),
        pool,
        hints,
    };
    let limit = limit.unwrap_or(LIMIT_DEFAULT).clamp(1, LIMIT_MAX);
    let mut conn = ctx.db.conn().await?;
    let rows = repo::board(&mut conn, board, limit).await?;
    let me = match subject.user_id() {
        Some(user) => repo::standing(&mut conn, board, user).await?,
        None => None,
    };
    Ok(QuizLeaderboard {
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
) -> Result<Vec<QuizRun>, AppError> {
    let user = subject.user_id().ok_or(AppError::Unauthorized)?;
    let server = data_server(ctx, server);
    let limit = limit.unwrap_or(LIMIT_DEFAULT).clamp(1, LIMIT_MAX);
    let rows = repo::find_by_user(&mut *ctx.db.conn().await?, user, server.as_str(), limit).await?;
    Ok(rows.into_iter().map(to_run).collect())
}

fn to_run(row: RunRow) -> QuizRun {
    QuizRun {
        id: row.id,
        server: row.server,
        pool: row.pool,
        named: row.named,
        total: row.total,
        elapsed_ms: row.elapsed_ms,
        completed: row.completed,
        assisted: row.assisted,
        created_at: row.created_at,
    }
}

fn to_entry(row: BoardRow) -> QuizBoardEntry {
    QuizBoardEntry {
        rank: row.rank,
        run: QuizRun {
            id: row.id,
            server: row.server,
            pool: row.pool,
            named: row.named,
            total: row.total,
            elapsed_ms: row.elapsed_ms,
            completed: row.completed,
            assisted: row.assisted,
            created_at: row.created_at,
        },
        user: QuizBoardUser {
            id: row.user_id,
            uid: row.uid,
            name: row.name,
            avatar_id: row.avatar_id,
        },
    }
}
