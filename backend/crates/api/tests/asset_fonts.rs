#![allow(clippy::unwrap_used)]

#[path = "../../app/tests/common/mod.rs"]
mod common;

use std::sync::Arc;

use axum::body::Body;
use axum::extract::Request;
use axum::http::{StatusCode, header};
use myrtle_app::snapshots::{Snapshot, SnapshotRegistry};
use myrtle_gamedata::model::GameModel;
use myrtle_gamedata_raw::tables::sandbox_universe::SandboxUniverse;
use myrtle_types::Server;
use tower::ServiceExt;

#[tokio::test]
async fn a_story_font_is_served_with_a_font_content_type() {
    let (mut ctx, db) = common::context().await;
    let assets = tempfile::tempdir().unwrap();
    let fonts = assets.path().join("en/spine/avg/fonts/en");
    std::fs::create_dir_all(&fonts).unwrap();
    for (name, body) in [("a.otf", b"otf"), ("b.ttf", b"ttf"), ("c.ttc", b"ttc")] {
        std::fs::write(fonts.join(name), body).unwrap();
    }
    let mut config = (*ctx.config).clone();
    config.assets.dir = assets.path().to_str().unwrap().to_owned();
    config.server.servers = vec![Server::EN];
    ctx.snapshots = Arc::new(SnapshotRegistry::new(&config));
    ctx.config = Arc::new(config);
    ctx.snapshots.install_shared(
        Server::EN,
        Arc::new(Snapshot::from_model(
            GameModel::default(),
            SandboxUniverse::default(),
        )),
    );
    let app = myrtle_api::router::build(ctx);

    for (name, mime) in [
        ("a.otf", "font/otf"),
        ("b.ttf", "font/ttf"),
        ("c.ttc", "font/collection"),
    ] {
        let uri = format!("/api/en/assets/spine/avg/fonts/en/{name}");
        let response = app
            .clone()
            .oneshot(Request::get(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK, "{name}");
        assert_eq!(response.headers()[header::CONTENT_TYPE], mime, "{name}");
    }
    db.close().await;
}
