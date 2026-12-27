use axum::Json;
use axum::extract::{Extension, Path, State};
use axum::routing::get;
use myrtle_app::AppContext;
use myrtle_app::cache::CachedJson;
use myrtle_app::services::catalog::{operators, recruitment};
use myrtle_app::services::i18n::game_text::{self, Shape};
use myrtle_gamedata::model::skin::SkinData;
use myrtle_types::Server;

use crate::error::ApiResult;
use crate::extract::{Lang, ServerSel};
use crate::respond::Cached;
use crate::router::ApiRouter;
use crate::server_prefix::PrefixServer;

pub fn routes() -> ApiRouter {
    ApiRouter::new()
        .route("/operators/index", get(index))
        .route("/operators/ownership", get(ownership))
        .route("/operators/recruitment", get(recruitment))
        .route("/operators/roster", get(roster))
        .route("/operators/cn-changes", get(cn_changes))
        .route("/operators/{id}", get(detail))
        .route("/operators/{id}/build-stats", get(build_stats))
        .route("/upcoming", get(upcoming))
        .route("/voices/{id}", get(voices_detail))
        .route("/skins/{id}", get(skins_detail))
}

async fn index(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
    lang: Lang,
) -> ApiResult<Cached> {
    let json = operators::index(&ctx, server).await?;
    let json =
        game_text::localize(&ctx, server, lang.as_deref(), Shape::OperatorIndex, json).await?;
    Ok(json.into())
}

async fn ownership(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
) -> ApiResult<Cached> {
    Ok(operators::ownership(&ctx, server).await?.into())
}

async fn recruitment(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
) -> ApiResult<Cached> {
    Ok(Cached::gamedata(
        recruitment::recruitment(&ctx, server).await?,
    ))
}

async fn roster(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
    lang: Lang,
) -> ApiResult<Cached> {
    let json = operators::roster(&ctx, server).await?;
    let json =
        game_text::localize(&ctx, server, lang.as_deref(), Shape::OperatorRoster, json).await?;
    Ok(Cached::gamedata(json))
}

async fn cn_changes(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
) -> ApiResult<Cached> {
    Ok(operators::cn_changes(&ctx, server).await?.into())
}

async fn detail(
    State(ctx): State<AppContext>,
    prefix: Option<Extension<PrefixServer>>,
    lang: Lang,
    Path(id): Path<String>,
) -> ApiResult<Cached> {
    let (json, server) = if let Some(Extension(PrefixServer(server))) = prefix {
        (operators::detail(&ctx, server, &id).await?, server)
    } else {
        let preferred = ctx.snapshots.default_server();
        let json = operators::resolve_detail(&ctx, preferred, &id).await?;
        let found = operators::resolve_operator(&ctx, preferred, &id).map_or(preferred, |(_, s)| s);
        (json, found)
    };
    let json =
        game_text::localize(&ctx, server, lang.as_deref(), Shape::OperatorDetail, json).await?;
    Ok(Cached::gamedata(json))
}

async fn build_stats(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
    Path(id): Path<String>,
) -> ApiResult<Cached> {
    Ok(operators::build_stats(&ctx, server, &id).await?.into())
}

async fn upcoming(
    State(ctx): State<AppContext>,
    prefix: Option<Extension<PrefixServer>>,
) -> ApiResult<Cached> {
    let viewer = prefix.map_or(Server::CN, |Extension(PrefixServer(server))| server);
    Ok(operators::upcoming(&ctx, viewer).await?.into())
}

async fn voices_detail(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
    lang: Lang,
    Path(id): Path<String>,
) -> ApiResult<Cached> {
    let voices = serde_json::to_value(operators::voices(&ctx, server, &id)?)
        .map_err(myrtle_app::AppError::internal)?;
    let json = CachedJson::new(voices.to_string());
    let json = game_text::localize(&ctx, server, lang.as_deref(), Shape::VoiceDetail, json).await?;
    Ok(Cached::gamedata(json))
}

async fn skins_detail(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
    Path(id): Path<String>,
) -> ApiResult<Json<SkinData>> {
    Ok(Json(operators::skins(&ctx, server, &id)?))
}
