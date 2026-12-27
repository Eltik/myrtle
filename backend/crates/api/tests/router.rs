#![allow(clippy::unwrap_used)]

#[path = "../../app/tests/common/mod.rs"]
mod common;

use std::sync::Arc;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::Request;
use axum::http::{Method, StatusCode, header};
use myrtle_app::AppContext;
use myrtle_app::context::Secrets;
use myrtle_app::services::accounts::jwt::create_token;
use myrtle_types::{Role, Server};
use serde_json::{Value, json};
use tower::ServiceExt;

const SERVICE_KEY: &str = "router-test-service-key";

fn with_service_key(mut ctx: AppContext) -> AppContext {
    ctx.secrets = Arc::new(Secrets {
        jwt: ctx.secrets.jwt.clone(),
        credentials: Arc::clone(&ctx.secrets.credentials),
        service_key: Some(SERVICE_KEY.into()),
        discord_alert_webhook: None,
    });
    ctx
}

async fn call(app: &Router, req: Request) -> (StatusCode, Value) {
    let response = app.clone().oneshot(req).await.unwrap();
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX).await.unwrap();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

fn get(path: &str) -> Request {
    Request::get(path).body(Body::empty()).unwrap()
}

#[tokio::test]
async fn the_router_builds_and_answers_health() {
    let (ctx, db) = common::context().await;
    let app = myrtle_api::router::build(ctx);

    let (status, body) = call(&app, get("/api/health")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["status"], "ok");
    assert_eq!(body["cache"]["backend"], "memory");
    assert_eq!(body["database"]["status"], "connected");
    assert_eq!(body["gameData"]["degraded"], false);

    let (status, _) = call(&app, get("/api/en/health")).await;
    assert_eq!(status, StatusCode::OK, "the server prefix is stripped");
    let (status, _) = call(&app, get("/api/operator-notes?server=undefined")).await;
    assert_eq!(status, StatusCode::OK, "an unknown ?server= is the default");
    let (status, _) = call(&app, get("/api/xx/health")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    let (status, _) = call(&app, get("/health")).await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    db.close().await;
}

#[tokio::test]
async fn every_response_carries_a_request_id_and_open_cors() {
    let (ctx, db) = common::context().await;
    let app = myrtle_api::router::build(ctx);

    let minted = app.clone().oneshot(get("/api/health")).await.unwrap();
    assert_eq!(minted.headers()["x-request-id"].len(), 36);
    assert_eq!(minted.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "*");
    let varies_on_origin = minted
        .headers()
        .get_all(header::VARY)
        .iter()
        .any(|v| v.to_str().unwrap().to_lowercase().contains("origin"));
    assert!(!varies_on_origin, "a Vary on Origin splits the edge cache");

    let echoed = app
        .clone()
        .oneshot(
            Request::get("/api/health")
                .header("x-request-id", "abc-123")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(echoed.headers()["x-request-id"], "abc-123");

    let preflight = app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::OPTIONS)
                .uri("/api/operator-notes/char_002_amiya")
                .header(header::ORIGIN, "https://myrtle.moe")
                .header(header::ACCESS_CONTROL_REQUEST_METHOD, "PUT")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(preflight.status(), StatusCode::OK);
    db.close().await;
}

#[tokio::test]
async fn callers_are_resolved_from_the_token_or_the_service_key() {
    let (ctx, db) = common::context().await;
    let ctx = with_service_key(ctx);
    let user = db.user(1, Server::EN).await;
    let now = chrono::Utc::now().timestamp() as u64;
    let token = |role| create_token(common::JWT_SECRET, user, "1", Server::EN, role, now).unwrap();
    let app = myrtle_api::router::build(ctx);
    let audit = |auth: Option<(&str, String)>| {
        let mut req = Request::get("/api/operator-notes/char_002_amiya/audit");
        if let Some((name, value)) = auth {
            req = req.header(name, value);
        }
        req.body(Body::empty()).unwrap()
    };

    let (status, body) = call(&app, audit(None)).await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(
        body,
        json!({ "error": { "code": "UNAUTHORIZED", "message": "unauthorized" } })
    );

    let bad = audit(Some(("authorization", "Bearer not-a-token".into())));
    assert_eq!(call(&app, bad).await.0, StatusCode::UNAUTHORIZED);

    let plain = audit(Some((
        "authorization",
        format!("Bearer {}", token(Role::User)),
    )));
    let (status, body) = call(&app, plain).await;
    assert_eq!(status, StatusCode::FORBIDDEN);
    assert_eq!(body["error"]["code"], "FORBIDDEN");

    let service = audit(Some(("x-service-key", SERVICE_KEY.into())));
    assert_eq!(call(&app, service).await, (StatusCode::OK, json!([])));

    let wrong_key = audit(Some(("x-service-key", "guess".into())));
    assert_eq!(call(&app, wrong_key).await.0, StatusCode::UNAUTHORIZED);

    let (status, body) = call(&app, get("/api/jp/operator-notes")).await;
    assert_eq!((status, body), (StatusCode::OK, json!([])), "public route");
    db.close().await;
}

async fn sharing_user(
    ctx: &AppContext,
    db: &myrtle_testkit::db::TestDb,
    n: u32,
    server: Server,
) -> myrtle_types::UserId {
    let user = db.user(n, server).await;
    sqlx::query(
        "INSERT INTO user_settings (user_id, share_stats, store_gacha) VALUES ($1, true, true)",
    )
    .bind(user.0)
    .execute(&mut *ctx.db.conn().await.unwrap())
    .await
    .unwrap();
    user
}

fn bearer(path: &str, user: myrtle_types::UserId) -> Request {
    let now = chrono::Utc::now().timestamp() as u64;
    let token = create_token(common::JWT_SECRET, user, "1", Server::EN, Role::User, now).unwrap();
    Request::get(path)
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap()
}

#[tokio::test]
async fn the_roguelike_distribution_route_filters_by_server_and_personalises() {
    let (ctx, db) = common::context().await;
    let mut first = None;
    for (n, server, grade) in [
        (9101, Server::EN, 3),
        (9102, Server::EN, 5),
        (9103, Server::JP, 9),
    ] {
        let user = sharing_user(&ctx, &db, n, server).await;
        first.get_or_insert(user);
        sqlx::query(
            "INSERT INTO user_roguelike_progress (user_id, theme_id, progress) VALUES ($1, 'rogue_5', $2)",
        )
        .bind(user.0)
        .bind(json!({ "record": { "bandGrade": { "sq": { "ro5_ending_1": grade } } } }))
        .execute(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap();
    }
    myrtle_app::services::leaderboard::jobs::refresh_roguelike_grades(&ctx, true)
        .await
        .unwrap();
    let app = myrtle_api::router::build(ctx);
    let path = "/api/leaderboard/distribution/roguelike";

    let (status, body) = call(&app, get(path)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["personal"], false);
    assert!(body.get("seasons").is_none());
    assert_eq!(body["themes"][0]["themeId"], "rogue_5");
    assert_eq!(body["themes"][0]["population"], 3);
    assert_eq!(body["themes"][0]["caller"], Value::Null);
    assert_eq!(body["callerCounted"], Value::Null);

    let (status, body) = call(&app, get(&format!("{path}?server=jp"))).await;
    assert_eq!(
        (status, body["themes"][0]["population"].clone()),
        (StatusCode::OK, json!(1))
    );
    let (status, _) = call(&app, get(&format!("{path}?server=xx"))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, body) = call(&app, bearer(path, first.unwrap())).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["personal"], true);
    assert_eq!(body["themes"][0]["caller"]["bestGrade"], 3);
    assert_eq!(body["callerCounted"], true);
    db.close().await;
}

#[tokio::test]
async fn the_crisis_distribution_route_filters_by_server_and_personalises() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    let mut first = None;
    for (n, server) in [(9111, Server::EN), (9112, Server::EN), (9113, Server::JP)] {
        let user = sharing_user(&ctx, &db, n, server).await;
        first.get_or_insert(user);
        sqlx::query(
            "INSERT INTO user_medals (user_id, medal_id, reach_ts) VALUES ($1, 'medal_activity_4crisisv2_02', 1)",
        )
        .bind(user.0)
        .execute(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap();
    }
    myrtle_app::services::leaderboard::jobs::refresh_medal_bands(&ctx, true)
        .await
        .unwrap();
    let app = myrtle_api::router::build(ctx);
    let path = "/api/leaderboard/distribution/crisis";
    let arclight = |body: &Value| {
        body["seasons"]
            .as_array()
            .unwrap()
            .iter()
            .find(|s| s["season"] == "4crisisv2")
            .unwrap()
            .clone()
    };

    let (status, body) = call(&app, get(path)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["personal"], false);
    assert!(body.get("themes").is_none());
    let season = arclight(&body);
    assert_eq!(
        (season["family"].clone(), season["number"].clone()),
        (json!("crisisv2"), json!(4))
    );
    assert_eq!(season["participants"], 3);
    assert_eq!(season["ladders"][0]["callerRung"], Value::Null);
    assert_eq!(body["callerCounted"], Value::Null);

    let (status, body) = call(&app, get(&format!("{path}?server=jp"))).await;
    assert_eq!(
        (status, arclight(&body)["participants"].clone()),
        (StatusCode::OK, json!(1))
    );
    let (status, _) = call(&app, get(&format!("{path}?server=xx"))).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let (status, body) = call(&app, bearer(path, first.unwrap())).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["personal"], true);
    assert_eq!(arclight(&body)["ladders"][0]["callerRung"], 1);
    assert_eq!(body["callerCounted"], true);
    db.close().await;
}

#[tokio::test]
async fn the_rate_distribution_route_answers_anonymous_and_signed_in_callers() {
    let (ctx, db) = common::context().await;
    let user = sharing_user(&ctx, &db, 9121, Server::EN).await;
    let pulls: Vec<Value> = (0..300)
        .map(|i| {
            let rarity = if i % 50 == 0 { 6 } else { 3 };
            json!({
                "char_id": format!("c{rarity}"), "pool_id": "LIMITED_1", "rarity": rarity,
                "pull_timestamp": 1_000 + i, "pool_name": "L", "gacha_type": "limited", "batch_index": 0,
            })
        })
        .collect();
    let outcome = myrtle_db::repos::gacha::insert_batch(
        &mut ctx.db.conn().await.unwrap(),
        user,
        &Value::Array(pulls),
    )
    .await
    .unwrap();
    assert_eq!(outcome, myrtle_db::repos::gacha::BatchOutcome::Stored);
    let app = myrtle_api::router::build(ctx);
    let path = "/api/gacha/stats/rate-distribution";

    let (status, body) = call(&app, get(path)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        (body["minPulls"].clone(), body["countedUsers"].clone()),
        (json!(300), json!(1))
    );
    assert_eq!(body["sixStar"]["bucketWidthPct"], 0.25);
    assert_eq!(body["caller"], Value::Null);

    let (status, body) = call(&app, bearer(path, user)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["caller"]["included"], true);
    assert_eq!(
        body["caller"]["sixStarRank"],
        json!({ "below": 0, "counted": 1 })
    );
    db.close().await;
}

fn post_json(path: &str, body: &Value, user: Option<myrtle_types::UserId>) -> Request {
    let mut req = Request::post(path).header(header::CONTENT_TYPE, "application/json");
    if let Some(user) = user {
        let now = chrono::Utc::now().timestamp() as u64;
        let token =
            create_token(common::JWT_SECRET, user, "1", Server::EN, Role::User, now).unwrap();
        req = req.header(header::AUTHORIZATION, format!("Bearer {token}"));
    }
    req.body(Body::from(body.to_string())).unwrap()
}

#[tokio::test]
async fn the_operator_quiz_routes_speak_camel_case_end_to_end() {
    use myrtle_app::services::quiz::operators::pool_ids;

    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let user = sharing_user(&ctx, &db, 1, Server::EN).await;
    let mut pool: Vec<String> = pool_ids(&ctx, Server::EN, &[6])
        .unwrap()
        .into_iter()
        .collect();
    pool.sort();
    let app = myrtle_api::router::build(ctx);

    let start = json!({ "server": "en", "rarities": [6] });
    let (status, started) = call(&app, post_json("/api/quiz/operators/start", &start, None)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(started["total"], pool.len());
    let bad = json!({ "rarities": [] });
    let (status, _) = call(&app, post_json("/api/quiz/operators/start", &bad, None)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let run = json!({
        "token": started["token"],
        "guessed": [pool[0], pool[1]],
        "elapsedMs": 2_000,
        "assisted": false,
    });
    let runs = "/api/quiz/operators/runs";
    assert_eq!(
        call(&app, post_json(runs, &run, None)).await.0,
        StatusCode::UNAUTHORIZED
    );
    let (status, posted) = call(&app, post_json(runs, &run, Some(user))).await;
    assert_eq!(status, StatusCode::CREATED, "{posted}");
    assert_eq!(
        (posted["rank"].clone(), posted["rankTotal"].clone()),
        (json!(1), json!(1))
    );
    assert_eq!(posted["run"]["elapsedMs"], 2_000);
    assert_eq!(posted["run"]["named"], 2);
    assert!(posted["run"]["createdAt"].is_string());
    let (status, again) = call(&app, post_json(runs, &run, Some(user))).await;
    assert_eq!(status, StatusCode::CONFLICT, "{again}");

    let (status, board) = call(
        &app,
        bearer("/api/quiz/operators/leaderboard?server=en&pool=6", user),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(board["rankTotal"], 1);
    assert_eq!(board["entries"][0]["user"]["uid"], "1");
    assert!(board["entries"][0]["user"].get("avatarId").is_some());
    assert_eq!(board["me"]["rank"], 1);
    let (status, _) = call(&app, get("/api/quiz/operators/leaderboard?pool=56")).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, anon) = call(&app, get("/api/quiz/operators/leaderboard?pool=6")).await;
    assert_eq!((status, anon["me"].clone()), (StatusCode::OK, Value::Null));

    let (status, mine) = call(
        &app,
        bearer("/api/quiz/operators/runs/mine?server=en", user),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(mine.as_array().unwrap().len(), 1);
    assert_eq!(mine[0]["pool"], "6");
    db.close().await;
}

#[tokio::test]
async fn the_silhouette_quiz_routes_speak_camel_case_end_to_end() {
    use myrtle_app::services::quiz::silhouettes::roster;

    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let user = sharing_user(&ctx, &db, 1, Server::EN).await;
    let everyone = roster(&ctx, Server::EN).unwrap();
    let mut pool: Vec<String> = everyone.keys().cloned().collect();
    pool.sort();
    let app = myrtle_api::router::build(ctx);

    let start = json!({ "server": "en", "mode": "classic", "art": "b", "pool": "all" });
    let (status, started) =
        call(&app, post_json("/api/quiz/silhouettes/start", &start, None)).await;
    assert_eq!(status, StatusCode::OK, "{started}");
    assert_eq!(started["drawable"], pool.len());
    let bad = json!({ "mode": "classic", "art": "e9", "pool": "all" });
    let (status, _) = call(&app, post_json("/api/quiz/silhouettes/start", &bad, None)).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);

    let rounds: Vec<Value> = pool
        .iter()
        .take(10)
        .enumerate()
        .map(|(i, id)| {
            let guesses = if i == 1 { json!([pool[20]]) } else { json!([]) };
            json!({ "id": id, "wrong": i32::from(i == 1), "hints": i32::from(i == 0), "named": true, "guesses": guesses })
        })
        .collect();
    let run = json!({ "token": started["token"], "rounds": rounds, "elapsedMs": 12_000 });
    let runs = "/api/quiz/silhouettes/runs";
    assert_eq!(
        call(&app, post_json(runs, &run, None)).await.0,
        StatusCode::UNAUTHORIZED
    );
    let (status, posted) = call(&app, post_json(runs, &run, Some(user))).await;
    assert_eq!(status, StatusCode::CREATED, "{posted}");
    assert_eq!(
        (posted["rank"].clone(), posted["rankTotal"].clone()),
        (json!(1), json!(1))
    );
    assert_eq!(posted["run"]["score"], 28);
    assert_eq!(posted["run"]["elapsedMs"], 12_000);
    assert!(posted["run"]["createdAt"].is_string());
    let (status, again) = call(&app, post_json(runs, &run, Some(user))).await;
    assert_eq!(status, StatusCode::CONFLICT, "{again}");

    let board = "/api/quiz/silhouettes/leaderboard?server=en&mode=classic&art=b&pool=all";
    let (status, top) = call(&app, bearer(board, user)).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(top["rankTotal"], 1);
    assert_eq!(top["entries"][0]["user"]["uid"], "1");
    assert_eq!(top["me"]["run"]["rounds"], 10);
    let (status, _) = call(
        &app,
        get("/api/quiz/silhouettes/leaderboard?mode=classic&art=b&pool=56"),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    let (status, anon) = call(&app, get(board)).await;
    assert_eq!((status, anon["me"].clone()), (StatusCode::OK, Value::Null));

    let (status, mine) = call(
        &app,
        bearer("/api/quiz/silhouettes/runs/mine?server=en", user),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(mine[0]["art"], "b");
    assert_eq!(top["entries"][0]["points"], 28);
    assert_eq!(top["entries"][0]["preview"][0]["points"], 2);
    let id = posted["run"]["id"].as_str().unwrap();
    let (status, view) = call(&app, get(&format!("/api/quiz/silhouettes/runs/{id}"))).await;
    assert_eq!(status, StatusCode::OK, "{view}");
    assert_eq!(view["rounds"].as_array().unwrap().len(), 10);
    assert_eq!(view["rounds"][0]["variant"], 1);
    assert_eq!(view["rounds"][1]["guesses"], json!([pool[20]]));
    let (status, _) = call(&app, get(&format!("{board}&sort=points"))).await;
    assert_eq!(status, StatusCode::OK);

    let (status, stats) = call(&app, get("/api/quiz/silhouettes/stats?server=en")).await;
    assert_eq!(status, StatusCode::OK, "{stats}");
    assert_eq!(stats["rounds"], 10);
    assert_eq!(stats["kinds"][0]["kind"], "b");
    let confused = stats["operators"]
        .as_array()
        .unwrap()
        .iter()
        .find(|o| o["id"] == pool[1].as_str())
        .unwrap();
    assert_eq!(confused["mistakenFor"][0]["id"], pool[20].as_str());
    let (status, tiers) = call(&app, get("/api/quiz/silhouettes/tiers?server=en")).await;
    assert_eq!(status, StatusCode::OK, "{tiers}");
    let listed = ["easy", "medium", "hard"]
        .iter()
        .map(|t| tiers[t].as_array().unwrap().len())
        .sum::<usize>();
    assert_eq!(listed, pool.len());
    assert!(tiers["date"].is_string());
    db.close().await;
}

#[tokio::test]
async fn a_bulk_import_past_axums_default_body_limit_lands_and_exports_back() {
    use myrtle_app::services::i18n::{self, SourceEntry};
    use myrtle_db::repos::i18n as repo;

    let (ctx, db) = common::context().await;
    let root = db.user(1, Server::EN).await;
    let translator = db.user(2, Server::EN).await;
    let mut conn = ctx.db.conn().await.unwrap();
    repo::upsert_locale(
        &mut conn,
        "de",
        "German",
        "Deutsch",
        Some("en"),
        "en",
        true,
        10,
    )
    .await
    .unwrap();
    repo::grant_permission(&mut conn, "de", translator, "edit", root)
        .await
        .unwrap();
    drop(conn);
    let super_admin = common::user(&ctx, root, Role::SuperAdmin).await;
    i18n::sync_source_catalog(
        &ctx,
        &super_admin,
        &[SourceEntry {
            key: "roster.title".into(),
            namespace: "roster".into(),
            source_text: "Roster".into(),
            description: None,
            placeholders: vec![],
            aliases: vec![],
        }],
    )
    .await
    .unwrap();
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

    let mut entries = serde_json::Map::new();
    entries.insert("roster.title".into(), json!("Kader"));
    for i in 0..40_000 {
        entries.insert(format!("padding.k{i:05}"), json!("x".repeat(64)));
    }
    let body = serde_json::to_vec(&json!({ "locale": "de", "entries": entries })).unwrap();
    assert!(body.len() > 3 * 1024 * 1024, "{} bytes", body.len());
    let req = Request::builder()
        .method(Method::POST)
        .uri("/api/admin/i18n/import")
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(Body::from(body))
        .unwrap();
    let (status, report) = call(&app, req).await;
    assert_eq!(status, StatusCode::OK, "{report}");
    assert_eq!(report["added"], 1);
    assert_eq!(report["unknown_count"], 40_000);
    assert_eq!(
        report["unknown"].as_array().unwrap().len(),
        i18n::IMPORT_LIST_CAP
    );

    let req = Request::get("/api/admin/i18n/export?locale=de&filter=all")
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .body(Body::empty())
        .unwrap();
    let (status, file) = call(&app, req).await;
    assert_eq!(status, StatusCode::OK, "{file}");
    assert_eq!(file["entries"], json!({ "roster.title": "Kader" }));
    assert_eq!(
        file["source_hashes"]["roster.title"],
        i18n::source_hash("Roster")
    );
    db.close().await;
}
