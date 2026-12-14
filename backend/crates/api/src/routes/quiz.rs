use axum::Json;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use myrtle_app::AppContext;
use myrtle_app::services::quiz::operators::{
    self, QuizLeaderboard, QuizRun, QuizRunPosted, QuizRunToken, QuizStartRequest,
    QuizSubmitRequest,
};
use myrtle_app::services::quiz::silhouette_stats::{self, SilhouetteStats, SilhouetteTiers};
use myrtle_app::services::quiz::silhouettes::{
    self, SilhouetteLeaderboard, SilhouetteRun, SilhouetteRunPosted, SilhouetteRunToken,
    SilhouetteRunView, SilhouetteStartRequest, SilhouetteSubmitRequest,
};
use serde::Deserialize;

use crate::error::ApiResult;
use crate::extract::{self, Caller, MaybeCaller, ServerSel};
use crate::router::ApiRouter;

pub fn routes() -> ApiRouter {
    ApiRouter::new()
        .route("/quiz/operators/start", post(start))
        .route("/quiz/operators/runs", post(submit))
        .route("/quiz/operators/runs/mine", get(mine))
        .route("/quiz/operators/leaderboard", get(leaderboard))
        .route("/quiz/silhouettes/start", post(silhouette_start))
        .route("/quiz/silhouettes/runs", post(silhouette_submit))
        .route("/quiz/silhouettes/runs/mine", get(silhouette_mine))
        .route("/quiz/silhouettes/runs/{id}", get(silhouette_run))
        .route("/quiz/silhouettes/leaderboard", get(silhouette_leaderboard))
        .route("/quiz/silhouettes/stats", get(silhouette_stats))
        .route("/quiz/silhouettes/tiers", get(silhouette_tiers))
}

#[derive(Deserialize)]
struct SilhouetteBoardQuery {
    mode: String,
    art: String,
    pool: String,
    #[serde(default)]
    cn: bool,
    sort: Option<String>,
    limit: Option<i64>,
}

#[derive(Deserialize)]
struct BoardQuery {
    pool: String,
    #[serde(default)]
    hints: bool,
    limit: Option<i64>,
}

#[derive(Deserialize)]
struct MineQuery {
    limit: Option<i64>,
}

async fn start(
    State(ctx): State<AppContext>,
    extract::Json(body): extract::Json<QuizStartRequest>,
) -> ApiResult<Json<QuizRunToken>> {
    Ok(Json(operators::start(&ctx, body)?))
}

async fn submit(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<QuizSubmitRequest>,
) -> ApiResult<(StatusCode, Json<QuizRunPosted>)> {
    let posted = operators::submit(&ctx, &caller, body).await?;
    Ok((StatusCode::CREATED, Json(posted)))
}

async fn leaderboard(
    State(ctx): State<AppContext>,
    caller: MaybeCaller,
    ServerSel(server): ServerSel,
    Query(query): Query<BoardQuery>,
) -> ApiResult<Json<QuizLeaderboard>> {
    Ok(Json(
        operators::leaderboard(
            &ctx,
            &caller,
            Some(server),
            &query.pool,
            query.hints,
            query.limit,
        )
        .await?,
    ))
}

async fn mine(
    State(ctx): State<AppContext>,
    caller: Caller,
    ServerSel(server): ServerSel,
    Query(query): Query<MineQuery>,
) -> ApiResult<Json<Vec<QuizRun>>> {
    Ok(Json(
        operators::mine(&ctx, &caller, Some(server), query.limit).await?,
    ))
}

async fn silhouette_start(
    State(ctx): State<AppContext>,
    extract::Json(body): extract::Json<SilhouetteStartRequest>,
) -> ApiResult<Json<SilhouetteRunToken>> {
    Ok(Json(silhouettes::start(&ctx, body).await?))
}

async fn silhouette_submit(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<SilhouetteSubmitRequest>,
) -> ApiResult<(StatusCode, Json<SilhouetteRunPosted>)> {
    let posted = silhouettes::submit(&ctx, &caller, body).await?;
    Ok((StatusCode::CREATED, Json(posted)))
}

async fn silhouette_leaderboard(
    State(ctx): State<AppContext>,
    caller: MaybeCaller,
    ServerSel(server): ServerSel,
    Query(query): Query<SilhouetteBoardQuery>,
) -> ApiResult<Json<SilhouetteLeaderboard>> {
    let board = silhouettes::BoardQuery {
        server: Some(server),
        mode: &query.mode,
        art: &query.art,
        pool: &query.pool,
        with_cn: query.cn,
        sort: query.sort.as_deref().unwrap_or("best"),
        limit: query.limit,
    };
    Ok(Json(silhouettes::leaderboard(&ctx, &caller, board).await?))
}

async fn silhouette_mine(
    State(ctx): State<AppContext>,
    caller: Caller,
    ServerSel(server): ServerSel,
    Query(query): Query<MineQuery>,
) -> ApiResult<Json<Vec<SilhouetteRun>>> {
    Ok(Json(
        silhouettes::mine(&ctx, &caller, Some(server), query.limit).await?,
    ))
}

async fn silhouette_run(
    State(ctx): State<AppContext>,
    caller: MaybeCaller,
    Path(id): Path<uuid::Uuid>,
) -> ApiResult<Json<SilhouetteRunView>> {
    Ok(Json(silhouettes::run(&ctx, &caller, id).await?))
}

async fn silhouette_stats(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
) -> ApiResult<Json<SilhouetteStats>> {
    Ok(Json(
        silhouette_stats::stats(&ctx, Some(server), chrono::Utc::now()).await?,
    ))
}

async fn silhouette_tiers(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
) -> ApiResult<Json<SilhouetteTiers>> {
    Ok(Json(
        silhouette_stats::tier_lists(&ctx, Some(server), chrono::Utc::now()).await?,
    ))
}
