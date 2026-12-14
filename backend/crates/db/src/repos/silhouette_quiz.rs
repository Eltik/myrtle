use chrono::{DateTime, Utc};
use myrtle_types::UserId;
use serde_json::Value;
use uuid::Uuid;

use crate::{Conn, DbError};

pub const NONCE_CONSTRAINT: &str = "silhouette_quiz_runs_token_nonce_key";

#[derive(Debug, Clone)]
pub struct RunRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub server: String,
    pub mode: String,
    pub art: String,
    pub pool: String,
    pub with_cn: bool,
    pub score: i32,
    pub named: i32,
    pub rounds: i32,
    pub elapsed_ms: i64,
    pub round_detail: Value,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct RunView {
    pub id: Uuid,
    pub user_id: Uuid,
    pub server: String,
    pub mode: String,
    pub art: String,
    pub pool: String,
    pub with_cn: bool,
    pub score: i32,
    pub named: i32,
    pub rounds: i32,
    pub elapsed_ms: i64,
    pub round_detail: Value,
    pub created_at: DateTime<Utc>,
    pub uid: String,
    pub name: String,
    pub avatar_id: Option<String>,
    pub public: bool,
}

/// A player's best run
#[derive(Debug, Clone)]
pub struct BoardRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub server: String,
    pub mode: String,
    pub art: String,
    pub pool: String,
    pub with_cn: bool,
    pub score: i32,
    pub named: i32,
    pub rounds: i32,
    pub elapsed_ms: i64,
    pub round_detail: Value,
    pub created_at: DateTime<Utc>,
    pub uid: String,
    pub name: String,
    pub avatar_id: Option<String>,
    pub runs: i64,
    pub points: i64,
    pub rank: i64,
    pub rank_total: i64,
}

#[derive(Debug, Clone, Copy)]
pub struct NewRun<'a> {
    pub user: UserId,
    pub server: &'a str,
    pub mode: &'a str,
    pub art: &'a str,
    pub pool: &'a str,
    pub with_cn: bool,
    pub score: i32,
    pub named: i32,
    pub rounds: i32,
    pub elapsed_ms: i64,
    pub round_detail: &'a Value,
    pub nonce: &'a str,
    pub started_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy)]
pub struct Board<'a> {
    pub server: &'a str,
    pub mode: &'a str,
    pub art: &'a str,
    pub pool: &'a str,
    pub with_cn: bool,
    pub sort: &'a str,
}

pub async fn insert_capped(
    conn: &mut Conn,
    run: NewRun<'_>,
    since: DateTime<Utc>,
    max: i64,
) -> Result<Option<RunRow>, DbError> {
    let mut tx = sqlx::Connection::begin(&mut *conn).await?;
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtext('silhouette_quiz:' || $1::uuid::text))",
        run.user.0,
    )
    .execute(&mut *tx)
    .await?;
    let recent = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!" FROM silhouette_quiz_runs
           WHERE user_id = $1 AND created_at > $2"#,
        run.user.0,
        since,
    )
    .fetch_one(&mut *tx)
    .await?;
    if recent >= max {
        return Ok(None);
    }
    let row = sqlx::query_as!(
        RunRow,
        "INSERT INTO silhouette_quiz_runs (user_id, server, mode, art, pool, with_cn, score, named,
                                           rounds, elapsed_ms, round_detail, token_nonce,
                                           started_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING id, user_id, server, mode, art, pool, with_cn, score, named, rounds, elapsed_ms,
                   round_detail, created_at",
        run.user.0,
        run.server,
        run.mode,
        run.art,
        run.pool,
        run.with_cn,
        run.score,
        run.named,
        run.rounds,
        run.elapsed_ms,
        run.round_detail,
        run.nonce,
        run.started_at,
        run.created_at,
    )
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(row))
}

pub async fn find_by_user(
    conn: &mut Conn,
    user: UserId,
    server: &str,
    limit: i64,
) -> Result<Vec<RunRow>, DbError> {
    Ok(sqlx::query_as!(
        RunRow,
        "SELECT id, user_id, server, mode, art, pool, with_cn, score, named, rounds, elapsed_ms,
                round_detail, created_at
         FROM silhouette_quiz_runs
         WHERE user_id = $1 AND server = $2
         ORDER BY created_at DESC, id
         LIMIT $3",
        user.0,
        server,
        limit,
    )
    .fetch_all(conn)
    .await?)
}

pub async fn find_by_id(conn: &mut Conn, id: Uuid) -> Result<Option<RunView>, DbError> {
    Ok(sqlx::query_as!(
        RunView,
        r#"SELECT r.id, r.user_id, r.server, r.mode, r.art, r.pool, r.with_cn, r.score, r.named, r.rounds,
                  r.elapsed_ms, r.round_detail, r.created_at, u.uid,
                  COALESCE(NULLIF(u.nickname, ''), u.uid) AS "name!", u.avatar_id,
                  COALESCE(us.public_profile, false) AS "public!"
           FROM silhouette_quiz_runs r
           JOIN users u ON u.id = r.user_id
           LEFT JOIN user_settings us ON us.user_id = r.user_id
           WHERE r.id = $1"#,
        id,
    )
    .fetch_optional(conn)
    .await?)
}

pub async fn board(
    conn: &mut Conn,
    board: Board<'_>,
    limit: i64,
) -> Result<Vec<BoardRow>, DbError> {
    Ok(sqlx::query_as!(
        BoardRow,
        r#"WITH runs AS (
               SELECT r.* FROM silhouette_quiz_runs r
               WHERE r.server = $1 AND r.mode = $2 AND r.art = $3 AND r.pool = $4
                 AND r.with_cn = $7
           ), best AS (
               SELECT DISTINCT ON (user_id) * FROM runs
               ORDER BY user_id, score DESC, elapsed_ms, created_at
           ), keyed AS (
               SELECT b.*, t.runs, t.points,
                      CASE $5::text WHEN 'points' THEN t.points WHEN 'runs' THEN t.runs
                                    ELSE b.score::bigint END AS k1,
                      CASE $5::text WHEN 'points' THEN b.score::bigint WHEN 'runs' THEN t.points
                                    ELSE -b.elapsed_ms END AS k2,
                      CASE $5::text WHEN 'best' THEN 0::bigint ELSE -b.elapsed_ms END AS k3
               FROM best b
               JOIN (SELECT user_id, COUNT(*) AS runs, SUM(score)::bigint AS points
                     FROM runs GROUP BY user_id) t USING (user_id)
           ), listed AS (
               SELECT k.*,
                      RANK() OVER (ORDER BY k.k1 DESC, k.k2 DESC, k.k3 DESC) AS rank,
                      COUNT(*) OVER () AS rank_total
               FROM keyed k
               WHERE EXISTS (SELECT 1 FROM user_settings us
                             WHERE us.user_id = k.user_id AND us.public_profile = true)
           )
           SELECT l.id AS "id!", l.user_id AS "user_id!", l.server AS "server!", l.mode AS "mode!",
                  l.art AS "art!", l.pool AS "pool!", l.with_cn AS "with_cn!", l.score AS "score!", l.named AS "named!",
                  l.rounds AS "rounds!", l.elapsed_ms AS "elapsed_ms!",
                  l.round_detail AS "round_detail!", l.created_at AS "created_at!",
                  u.uid AS "uid!", COALESCE(NULLIF(u.nickname, ''), u.uid) AS "name!",
                  u.avatar_id, l.runs AS "runs!", l.points AS "points!", l.rank AS "rank!",
                  l.rank_total AS "rank_total!"
           FROM listed l
           JOIN users u ON u.id = l.user_id
           ORDER BY l.rank, l.created_at, l.id
           LIMIT $6"#,
        board.server,
        board.mode,
        board.art,
        board.pool,
        board.sort,
        limit,
        board.with_cn,
    )
    .fetch_all(conn)
    .await?)
}

pub async fn standing(
    conn: &mut Conn,
    board: Board<'_>,
    user: UserId,
) -> Result<Option<BoardRow>, DbError> {
    Ok(sqlx::query_as!(
        BoardRow,
        r#"WITH runs AS (
               SELECT r.* FROM silhouette_quiz_runs r
               WHERE r.server = $1 AND r.mode = $2 AND r.art = $3 AND r.pool = $4
                 AND r.with_cn = $7
           ), best AS (
               SELECT DISTINCT ON (user_id) * FROM runs
               ORDER BY user_id, score DESC, elapsed_ms, created_at
           ), keyed AS (
               SELECT b.*, t.runs, t.points,
                      CASE $5::text WHEN 'points' THEN t.points WHEN 'runs' THEN t.runs
                                    ELSE b.score::bigint END AS k1,
                      CASE $5::text WHEN 'points' THEN b.score::bigint WHEN 'runs' THEN t.points
                                    ELSE -b.elapsed_ms END AS k2,
                      CASE $5::text WHEN 'best' THEN 0::bigint ELSE -b.elapsed_ms END AS k3
               FROM best b
               JOIN (SELECT user_id, COUNT(*) AS runs, SUM(score)::bigint AS points
                     FROM runs GROUP BY user_id) t USING (user_id)
           ), listed AS (
               SELECT k.* FROM keyed k
               WHERE EXISTS (SELECT 1 FROM user_settings us
                             WHERE us.user_id = k.user_id AND us.public_profile = true)
           )
           SELECT m.id AS "id!", m.user_id AS "user_id!", m.server AS "server!", m.mode AS "mode!",
                  m.art AS "art!", m.pool AS "pool!", m.with_cn AS "with_cn!", m.score AS "score!", m.named AS "named!",
                  m.rounds AS "rounds!", m.elapsed_ms AS "elapsed_ms!",
                  m.round_detail AS "round_detail!", m.created_at AS "created_at!",
                  u.uid AS "uid!", COALESCE(NULLIF(u.nickname, ''), u.uid) AS "name!",
                  u.avatar_id, m.runs AS "runs!", m.points AS "points!",
                  1 + (SELECT COUNT(*) FROM listed l
                       WHERE l.user_id <> m.user_id
                         AND (l.k1, l.k2, l.k3) > (m.k1, m.k2, m.k3)) AS "rank!",
                  (SELECT COUNT(*) FROM listed)
                    + (NOT EXISTS (SELECT 1 FROM listed l WHERE l.user_id = m.user_id))::int
                    AS "rank_total!"
           FROM keyed m
           JOIN users u ON u.id = m.user_id
           WHERE m.user_id = $6"#,
        board.server,
        board.mode,
        board.art,
        board.pool,
        board.sort,
        user.0,
        board.with_cn,
    )
    .fetch_optional(conn)
    .await?)
}

#[derive(Debug, Clone)]
pub struct RoundTally {
    pub id: String,
    pub kind: String,
    pub plays: i64,
    pub named: i64,
    pub points: i64,
    pub wrong: i64,
    pub hints: i64,
}

#[derive(Debug, Clone)]
pub struct Confusion {
    pub id: String,
    pub guess: String,
    pub times: i64,
}

pub async fn round_tallies(
    conn: &mut Conn,
    before: DateTime<Utc>,
    cap: i64,
) -> Result<Vec<RoundTally>, DbError> {
    Ok(sqlx::query_as!(
        RoundTally,
        r#"WITH per_user AS (
               SELECT r.user_id, d->>'id' AS id,
                      CASE WHEN d->>'skin' IS NOT NULL THEN 'o' WHEN d->>'variant' = '2' THEN 'e'
                           ELSE 'b' END AS kind,
                      COUNT(*) AS plays,
                      COUNT(*) FILTER (WHERE (d->>'named')::boolean) AS named,
                      COALESCE(SUM((d->>'points')::int), 0) AS points,
                      COALESCE(SUM((d->>'wrong')::int), 0) AS wrong,
                      COALESCE(SUM((d->>'hints')::int), 0) AS hints
               FROM silhouette_quiz_runs r
               CROSS JOIN LATERAL jsonb_array_elements(r.round_detail) d
               WHERE r.created_at < $1 AND d ? 'id'
               GROUP BY 1, 2, 3
           )
           SELECT id AS "id!", kind AS "kind!",
                  SUM(LEAST(plays, $2))::bigint AS "plays!",
                  SUM(ROUND(named * LEAST(plays, $2)::numeric / plays))::bigint AS "named!",
                  SUM(ROUND(points * LEAST(plays, $2)::numeric / plays))::bigint AS "points!",
                  SUM(ROUND(wrong * LEAST(plays, $2)::numeric / plays))::bigint AS "wrong!",
                  SUM(ROUND(hints * LEAST(plays, $2)::numeric / plays))::bigint AS "hints!"
           FROM per_user
           GROUP BY 1, 2
           ORDER BY 1, 2"#,
        before,
        cap,
    )
    .fetch_all(conn)
    .await?)
}

pub async fn confusions(conn: &mut Conn, before: DateTime<Utc>) -> Result<Vec<Confusion>, DbError> {
    Ok(sqlx::query_as!(
        Confusion,
        r#"SELECT d->>'id' AS "id!", g.guess AS "guess!", COUNT(DISTINCT r.user_id) AS "times!"
           FROM silhouette_quiz_runs r
           CROSS JOIN LATERAL jsonb_array_elements(r.round_detail) d
           CROSS JOIN LATERAL jsonb_array_elements_text(
               CASE WHEN jsonb_typeof(d->'guesses') = 'array' THEN d->'guesses' ELSE '[]'::jsonb END
           ) g(guess)
           WHERE r.created_at < $1 AND d ? 'id'
           GROUP BY 1, 2
           ORDER BY 1, 2"#,
        before,
    )
    .fetch_all(conn)
    .await?)
}
