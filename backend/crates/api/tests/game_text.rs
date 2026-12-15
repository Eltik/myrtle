#![allow(clippy::unwrap_used)]

#[path = "../../app/tests/common/mod.rs"]
mod common;

use std::sync::Arc;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::{Method, StatusCode, header};
use myrtle_app::services::accounts::jwt::create_token;
use myrtle_app::services::i18n::source_hash;
use myrtle_app::snapshots::Snapshot;
use myrtle_db::repos::i18n as repo;
use myrtle_gamedata::model::GameModel;
use myrtle_gamedata_raw::tables::operator::Operator;
use myrtle_gamedata_raw::tables::sandbox_universe::SandboxUniverse;
use myrtle_types::{Role, Server};
use serde_json::json;
use tower::ServiceExt;

struct Reply {
    status: StatusCode,
    etag: Option<String>,
    body: String,
}

async fn call(app: &Router, req: Request) -> Reply {
    let response = app.clone().oneshot(req).await.unwrap();
    let status = response.status();
    let etag = response
        .headers()
        .get(header::ETAG)
        .map(|v| v.to_str().unwrap().to_owned());
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    Reply {
        status,
        etag,
        body: String::from_utf8(bytes.to_vec()).unwrap(),
    }
}

fn get(path: &str) -> Request {
    Request::get(path).body(Body::empty()).unwrap()
}

fn send(method: Method, path: &str, token: &str, body: &serde_json::Value) -> Request {
    Request::builder()
        .method(method)
        .uri(path)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(serde_json::to_vec(body).unwrap()))
        .unwrap()
}

#[tokio::test]
async fn lang_flows_from_the_query_on_both_route_forms_and_a_clear_answers_no_content() {
    let (ctx, db) = common::context().await;
    let mut gd = GameModel::default();
    gd.operators.insert(
        "char_002_amiya".into(),
        Operator {
            id: Some("char_002_amiya".into()),
            name: "Amiya".into(),
            ..Operator::default()
        },
    );
    ctx.snapshots.install_shared(
        Server::EN,
        Arc::new(Snapshot::from_model(gd, SandboxUniverse::default())),
    );
    let root = db.user(1, Server::EN).await;
    let translator = db.user(2, Server::EN).await;
    let mut conn = ctx.db.conn().await.unwrap();
    repo::upsert_locale(
        &mut conn,
        "fr",
        "French",
        "Français",
        Some("en"),
        "en",
        true,
        10,
    )
    .await
    .unwrap();
    repo::grant_permission(&mut conn, "fr", translator, "edit", root)
        .await
        .unwrap();
    drop(conn);
    let app = myrtle_api::router::build(ctx);
    let now = chrono::Utc::now().timestamp() as u64;
    let token = create_token(
        common::JWT_SECRET,
        translator,
        "2",
        Server::EN,
        Role::User,
        now,
    )
    .unwrap();

    let english = call(&app, get("/api/static/operators")).await;
    assert_eq!(english.status, StatusCode::OK);
    let saved = call(
        &app,
        send(
            Method::PUT,
            "/api/admin/i18n/gamedata",
            &token,
            &json!({ "locale": "fr", "source_hash": source_hash("Amiya"), "value": "Amiya-fr" }),
        ),
    )
    .await;
    assert_eq!(saved.status, StatusCode::OK, "{}", saved.body);

    for path in [
        "/api/static/operators?lang=fr",
        "/api/en/static/operators?lang=fr",
        "/api/operators/char_002_amiya?lang=fr",
        "/api/en/operators/char_002_amiya?lang=fr",
        "/api/operators/index?lang=fr",
        "/api/operators/roster?lang=fr",
    ] {
        let fr = call(&app, get(path)).await;
        assert_eq!(fr.status, StatusCode::OK, "{path}");
        assert!(fr.body.contains("\"Amiya-fr\""), "{path}");
    }
    let fr = call(&app, get("/api/static/operators?lang=fr")).await;
    assert_ne!(fr.etag, english.etag);
    assert_eq!(fr.body.replace("Amiya-fr", "Amiya"), english.body);
    let cn = call(&app, get("/api/static/operators?lang=fr&server=cn")).await;
    assert_ne!(
        cn.status,
        StatusCode::OK,
        "no CN data loaded, and fr is never CN text"
    );

    let cleared = call(
        &app,
        send(
            Method::POST,
            "/api/admin/i18n/gamedata/clear",
            &token,
            &json!({ "locale": "fr", "source_hash": source_hash("Amiya") }),
        ),
    )
    .await;
    assert_eq!(cleared.status, StatusCode::NO_CONTENT);
    let back = call(&app, get("/api/static/operators?lang=fr")).await;
    assert_eq!((back.body, back.etag), (english.body, english.etag));
    db.close().await;
}
