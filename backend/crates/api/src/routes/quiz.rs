use axum::Json;
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use myrtle_app::AppContext;
use myrtle_app::services::quiz::operators::{
    self, QuizLeaderboard, QuizRun, QuizRunPosted, QuizRunToken, QuizStartRequest,
    QuizSubmitRequest,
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
