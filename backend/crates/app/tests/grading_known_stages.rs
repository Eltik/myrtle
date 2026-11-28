#![allow(clippy::unwrap_used)]

mod common;

use std::collections::HashMap;

use myrtle_app::AppContext;
use myrtle_app::services::grading::known_stages;
use myrtle_types::stage_clear::StageClear;
use myrtle_types::{Server, UserId};
use serde_json::{Value, json};

async fn put_stages(ctx: &AppContext, user: UserId, stages: &Value) {
    sqlx::query("INSERT INTO user_stage_progress (user_id, stages) VALUES ($1, $2)")
        .bind(user.0)
        .bind(stages)
        .execute(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap();
}

fn own(ids: &[&str]) -> HashMap<String, StageClear> {
    let clear = StageClear {
        state: 3,
        state_max: 3,
        inferred: false,
        complete_times: 1,
        practice_times: 0,
    };
    ids.iter().map(|id| ((*id).to_owned(), clear)).collect()
}

async fn known(ctx: &AppContext, user: UserId, ids: &[&str]) -> Vec<String> {
    let mut known: Vec<String> = known_stages(ctx, user, &own(ids))
        .await
        .unwrap()
        .into_iter()
        .collect();
    known.sort();
    known
}

#[tokio::test]
async fn the_server_wide_ids_are_read_once_and_reused() {
    let (ctx, db) = common::context().await;
    let user = db.user(1, Server::EN).await;
    let peer = db.user(2, Server::EN).await;
    let late = db.user(3, Server::EN).await;
    put_stages(&ctx, user, &json!({"main_00-01": {"state": 3}})).await;
    put_stages(&ctx, peer, &json!({"act1_01": {"state": 0}})).await;

    assert_eq!(
        known(&ctx, user, &["main_00-01"]).await,
        ["act1_01", "main_00-01"]
    );

    put_stages(&ctx, late, &json!({"act2_01": {"state": 2}})).await;
    assert_eq!(
        known(&ctx, peer, &["act1_01"]).await,
        ["act1_01", "main_00-01"],
        "a second player on the server rereads nothing"
    );

    ctx.cache.drop_shared("known-stages:");
    assert_eq!(
        known(&ctx, user, &["main_00-01"]).await,
        ["act1_01", "act2_01", "main_00-01"]
    );
    db.close().await;
}

#[tokio::test]
async fn a_players_own_stages_count_before_the_cache_catches_up() {
    let (ctx, db) = common::context().await;
    let user = db.user(1, Server::EN).await;
    put_stages(&ctx, user, &json!({"main_00-01": {"state": 3}})).await;
    assert_eq!(known(&ctx, user, &["main_00-01"]).await, ["main_00-01"]);

    assert_eq!(
        known(&ctx, user, &["act9_01", "main_00-01"]).await,
        ["act9_01", "main_00-01"]
    );
    db.close().await;
}

#[tokio::test]
async fn each_server_keeps_its_own_ids() {
    let (ctx, db) = common::context().await;
    let en = db.user(1, Server::EN).await;
    let cn = db.user(2, Server::CN).await;
    put_stages(&ctx, en, &json!({"main_00-01": {"state": 3}})).await;
    put_stages(&ctx, cn, &json!({"cn_only": {"state": 3}})).await;

    assert_eq!(known(&ctx, en, &[]).await, ["main_00-01"]);
    assert_eq!(known(&ctx, cn, &[]).await, ["cn_only"]);

    let nobody = UserId(uuid::Uuid::nil());
    assert_eq!(known(&ctx, nobody, &["main_00-02"]).await, ["main_00-02"]);
    db.close().await;
}
