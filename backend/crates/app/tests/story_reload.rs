#![allow(clippy::unwrap_used)]

mod common;

use std::path::Path;
use std::sync::Arc;

use myrtle_app::AppContext;
use myrtle_app::services::catalog::reload::announce_and_record;
use myrtle_app::services::story;
use myrtle_app::snapshots::SnapshotRegistry;
use myrtle_types::Server;

const EFFECT: &str = "spine/avg/effects/background/avg_snow_01/avg_snow_01[particles].json";

fn write(root: &Path, rel: &str, body: &str) {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, body).unwrap();
}

fn extract(root: &Path) {
    write(
        root,
        "gamedata/excel/data_version.txt.txt",
        "Stream:\nChange:\nVersionControl:52.0.0\n",
    );
    write(root, "gamedata/excel/item_table.json", "{}");
    write(
        root,
        "gamedata/excel/character_table.json",
        r#"{"Characters":[]}"#,
    );
    write(
        root,
        "spine/avg/effects/background/other/other[particles].json",
        "{}",
    );
}

fn serve(ctx: &mut AppContext, assets: &Path) {
    let mut config = (*ctx.config).clone();
    config.assets.dir = assets.to_str().unwrap().to_owned();
    config.server.servers = vec![Server::EN];
    ctx.snapshots = Arc::new(SnapshotRegistry::new(&config));
    ctx.config = Arc::new(config);
}

#[tokio::test]
async fn an_asset_update_without_new_game_data_rebuilds_the_story_index() {
    let (mut ctx, db) = common::context().await;
    let assets = tempfile::tempdir().unwrap();
    let en = assets.path().join("en");
    extract(&en);
    serve(&mut ctx, assets.path());

    announce_and_record(&ctx, Server::EN, Some("52.0.0"))
        .await
        .unwrap();
    story::get_story_index(&ctx, Server::EN).await.unwrap();
    let live = ctx.snapshots.require(Server::EN).unwrap();
    let stale = live.story().unwrap();
    assert!(stale.assets.resolve_effect("avg_snow_01").is_none());

    write(&en, EFFECT, "{}");
    announce_and_record(&ctx, Server::EN, Some("52.0.0"))
        .await
        .unwrap();

    let after = ctx.snapshots.require(Server::EN).unwrap();
    assert!(Arc::ptr_eq(&live, &after), "no game data reload happened");
    let fresh = after.story().unwrap();
    assert_eq!(
        fresh.assets.resolve_effect("avg_snow_01").unwrap().url,
        format!("/{EFFECT}")
    );
    assert!(
        stale.assets.resolve_effect("avg_snow_01").is_none(),
        "a reader holding the old index keeps a consistent view"
    );
    assert!(!Arc::ptr_eq(&stale, &fresh));
    db.close().await;
}

#[tokio::test]
async fn a_reload_that_swapped_the_snapshot_skips_the_rebuild() {
    let (mut ctx, db) = common::context().await;
    let assets = tempfile::tempdir().unwrap();
    serve(&mut ctx, assets.path());
    extract(&assets.path().join("en"));

    announce_and_record(&ctx, Server::EN, Some("52.0.0"))
        .await
        .unwrap();
    story::get_story_index(&ctx, Server::EN).await.unwrap();
    let live = ctx.snapshots.require(Server::EN).unwrap();
    let built = live.story().unwrap();
    let other = Arc::new(myrtle_app::snapshots::Snapshot::from_model(
        myrtle_gamedata::model::GameModel::default(),
        myrtle_gamedata_raw::tables::sandbox_universe::SandboxUniverse::default(),
    ));
    story::refresh(&ctx, Server::EN, Some(&other)).await;
    assert!(Arc::ptr_eq(&built, &live.story().unwrap()));
    db.close().await;
}
