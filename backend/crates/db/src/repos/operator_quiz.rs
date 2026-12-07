use chrono::{DateTime, Utc};
use myrtle_types::UserId;
use uuid::Uuid;

use crate::{Conn, DbError};

pub const NONCE_CONSTRAINT: &str = "operator_quiz_runs_token_nonce_key";

#[derive(Debug, Clone)]
pub struct RunRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub server: String,
    pub pool: String,
    pub named: i32,
    pub total: i32,
    pub elapsed_ms: i64,
    pub completed: bool,
    pub assisted: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone)]
pub struct BoardRow {
    pub id: Uuid,
    pub user_id: Uuid,
    pub server: String,
    pub pool: String,
    pub named: i32,
    pub total: i32,
    pub elapsed_ms: i64,
    pub completed: bool,
    pub assisted: bool,
    pub created_at: DateTime<Utc>,
    pub uid: String,
    pub name: String,
    pub avatar_id: Option<String>,
    pub rank: i64,
    pub rank_total: i64,
}

#[derive(Debug, Clone, Copy)]
pub struct NewRun<'a> {
    pub user: UserId,
    pub server: &'a str,
    pub pool: &'a str,
    pub named: i32,
    pub total: i32,
    pub elapsed_ms: i64,
    pub completed: bool,
    pub assisted: bool,
    pub nonce: &'a str,
    pub started_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Copy)]
pub struct Board<'a> {
    pub server: &'a str,
    pub pool: &'a str,
    pub hints: bool,
}

pub async fn insert_capped(
    conn: &mut Conn,
    run: NewRun<'_>,
    since: DateTime<Utc>,
    max: i64,
) -> Result<Option<RunRow>, DbError> {
    let mut tx = sqlx::Connection::begin(&mut *conn).await?;
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtext('operator_quiz:' || $1::uuid::text))",
        run.user.0,
    )
    .execute(&mut *tx)
    .await?;
    let recent = sqlx::query_scalar!(
        r#"SELECT COUNT(*) AS "count!" FROM operator_quiz_runs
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
        "INSERT INTO operator_quiz_runs (user_id, server, pool, named, total, elapsed_ms,
                                         completed, assisted, token_nonce, started_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id, user_id, server, pool, named, total, elapsed_ms, completed, assisted,
                   created_at",
        run.user.0,
        run.server,
        run.pool,
        run.named,
        run.total,
        run.elapsed_ms,
        run.completed,
        run.assisted,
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
        "SELECT id, user_id, server, pool, named, total, elapsed_ms, completed, assisted, created_at
         FROM operator_quiz_runs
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

pub async fn board(
    conn: &mut Conn,
    board: Board<'_>,
    limit: i64,
) -> Result<Vec<BoardRow>, DbError> {
    Ok(sqlx::query_as!(
        BoardRow,
        r#"WITH best AS (
               SELECT DISTINCT ON (r.user_id) r.id, r.user_id, r.server, r.pool, r.named, r.total,
                      r.elapsed_ms, r.completed, r.assisted, r.created_at
               FROM operator_quiz_runs r
               WHERE r.server = $1 AND r.pool = $2 AND ($3 OR NOT r.assisted)
               ORDER BY r.user_id, r.named::float8 / r.total DESC, r.named DESC, r.elapsed_ms,
                        r.created_at
           ), listed AS (
               SELECT b.*,
                      RANK() OVER (ORDER BY b.named::float8 / b.total DESC, b.named DESC,
                                            b.elapsed_ms) AS rank,
                      COUNT(*) OVER () AS rank_total
               FROM best b
               WHERE EXISTS (SELECT 1 FROM user_settings us
                             WHERE us.user_id = b.user_id AND us.public_profile = true)
           )
           SELECT l.id AS "id!", l.user_id AS "user_id!", l.server AS "server!", l.pool AS "pool!",
                  l.named AS "named!", l.total AS "total!", l.elapsed_ms AS "elapsed_ms!",
                  l.completed AS "completed!", l.assisted AS "assisted!",
                  l.created_at AS "created_at!", u.uid AS "uid!",
                  COALESCE(NULLIF(u.nickname, ''), u.uid) AS "name!", u.avatar_id,
                  l.rank AS "rank!", l.rank_total AS "rank_total!"
           FROM listed l
           JOIN users u ON u.id = l.user_id
           ORDER BY l.rank, l.created_at, l.id
           LIMIT $4"#,
        board.server,
        board.pool,
        board.hints,
        limit,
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
        r#"WITH best AS (
               SELECT DISTINCT ON (r.user_id) r.id, r.user_id, r.server, r.pool, r.named, r.total,
                      r.elapsed_ms, r.completed, r.assisted, r.created_at
               FROM operator_quiz_runs r
               WHERE r.server = $1 AND r.pool = $2 AND ($3 OR NOT r.assisted)
               ORDER BY r.user_id, r.named::float8 / r.total DESC, r.named DESC, r.elapsed_ms,
                        r.created_at
           ), listed AS (
               SELECT b.* FROM best b
               WHERE EXISTS (SELECT 1 FROM user_settings us
                             WHERE us.user_id = b.user_id AND us.public_profile = true)
           )
           SELECT m.id AS "id!", m.user_id AS "user_id!", m.server AS "server!", m.pool AS "pool!",
                  m.named AS "named!", m.total AS "total!", m.elapsed_ms AS "elapsed_ms!",
                  m.completed AS "completed!", m.assisted AS "assisted!",
                  m.created_at AS "created_at!", u.uid AS "uid!",
                  COALESCE(NULLIF(u.nickname, ''), u.uid) AS "name!", u.avatar_id,
                  1 + (SELECT COUNT(*) FROM listed l
                       WHERE l.user_id <> m.user_id
                         AND (l.named::float8 / l.total, l.named, -l.elapsed_ms)
                             > (m.named::float8 / m.total, m.named, -m.elapsed_ms)) AS "rank!",
                  (SELECT COUNT(*) FROM listed)
                    + (NOT EXISTS (SELECT 1 FROM listed l WHERE l.user_id = m.user_id))::int
                    AS "rank_total!"
           FROM best m
           JOIN users u ON u.id = m.user_id
           WHERE m.user_id = $4"#,
        board.server,
        board.pool,
        board.hints,
        user.0,
    )
    .fetch_optional(conn)
    .await?)
}
