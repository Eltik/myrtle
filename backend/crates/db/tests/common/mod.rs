//! A seeded `Db` over the database `#[sqlx::test]` hands each test, and row fixtures.

#![allow(dead_code, clippy::unwrap_used)]

use myrtle_db::{Conn, Db, migrate};
use myrtle_types::{Server, UserId};
use sqlx::PgPool;

pub async fn db(pool: PgPool) -> Db {
    let db = Db::from_pool(pool);
    migrate::seed(&mut db.conn().await.unwrap()).await.unwrap();
    db
}

/// A `users` row on EN with uid `n`
pub async fn user(conn: &mut Conn, n: u32) -> UserId {
    user_on(conn, n, Server::EN).await
}

pub async fn user_on(conn: &mut Conn, n: u32, server: Server) -> UserId {
    let id = sqlx::query_scalar(
        "INSERT INTO users (uid, server_id, nickname) VALUES ($1, $2, $3) RETURNING id",
    )
    .bind(n.to_string())
    .bind(server.index())
    .bind(format!("user{n}"))
    .fetch_one(conn)
    .await
    .unwrap();
    UserId(id)
}

pub async fn legacy_server_codes(conn: &mut Conn) {
    sqlx::query(
        "UPDATE servers SET code = c.code FROM (VALUES (0, 'EN'), (1, 'JP'), (2, 'KR'), (3, 'CN'), (4, 'Bili'), (5, 'TW')) AS c(id, code) WHERE servers.id = c.id",
    )
    .execute(conn)
    .await
    .unwrap();
}
