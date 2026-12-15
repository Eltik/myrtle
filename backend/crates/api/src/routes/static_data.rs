use axum::extract::{Path, State};
use axum::routing::get;
use myrtle_app::AppContext;
use myrtle_app::services::catalog::static_data;
use myrtle_app::services::i18n::game_text::{self, Shape};

use crate::error::ApiResult;
use crate::extract::{Lang, ServerSel};
use crate::respond::Cached;
use crate::router::ApiRouter;

pub fn routes() -> ApiRouter {
    ApiRouter::new().route("/static/{resource}", get(get_static))
}

async fn get_static(
    State(ctx): State<AppContext>,
    ServerSel(server): ServerSel,
    lang: Lang,
    Path(resource): Path<String>,
) -> ApiResult<Cached> {
    let json = static_data::resource(&ctx, server, &resource).await?;
    let json = match Shape::of_table(&resource) {
        Some(shape) => game_text::localize(&ctx, server, lang.as_deref(), shape, json).await?,
        None => json,
    };
    Ok(Cached::gamedata(json))
}
