use axum::Json;
use axum::extract::{DefaultBodyLimit, Path, Query, State};
use axum::http::StatusCode;
use axum::routing::{get, post, put};
use myrtle_app::AppContext;
use myrtle_app::services::i18n::{
    self, AuditQuery, ClearGameTextRequest, ClearMessageRequest, DeleteOverrideRequest,
    EntryAuditQuery, ExportMessagesQuery, ExportResponse, GameTextEntry, GameTextExport,
    GameTextExportQuery, GameTextImportReport, GameTextImportRequest, GameTextPage,
    GameTextProgress, GameTextQuery, GamedataOverride, ImportMessagesRequest, ImportReport,
    ListMessagesQuery, Locale, LocaleProgress, LocaleUsageResponse, RecordLocaleRequest,
    SourceEntry, SyncResult, TranslationAuditResponse, TranslationEntry, TranslationGrant,
    TranslationGrantRequest, TranslationListResponse, UiMessageAuditEntry, UpdateGameTextRequest,
    UpdateMessageRequest, UpsertLocaleRequest, UpsertOverrideRequest,
};
use serde::Deserialize;

use crate::error::ApiResult;
use crate::extract::{self, Caller};
use crate::respond::Cached;
use crate::respond::{StatusOk, ok};
use crate::router::ApiRouter;

const IMMUTABLE: &str = "public, max-age=31536000, immutable";
const SHORT: &str = "public, max-age=30";
const IMPORT_BODY_LIMIT: usize = 16 * 1024 * 1024;

pub fn routes() -> ApiRouter {
    ApiRouter::new()
        .route("/i18n/manifest", get(manifest))
        .route("/i18n/locale", post(record_locale))
        .route("/i18n/{locale}/{namespace}/{hash}", get(catalog))
        .route("/admin/i18n/locales", get(list_locales).put(upsert_locale))
        .route("/admin/i18n/writable-locales", get(writable_locales))
        .route("/admin/i18n/messages", get(list_messages))
        .route("/admin/i18n/message", put(update_message))
        .route("/admin/i18n/message/clear", post(clear_message))
        .route("/admin/i18n/export", get(export_messages))
        .route(
            "/admin/i18n/import",
            post(import_messages).layer(DefaultBodyLimit::max(IMPORT_BODY_LIMIT)),
        )
        .route(
            "/admin/i18n/gamedata",
            get(list_game_text).put(update_game_text),
        )
        .route("/admin/i18n/gamedata/clear", post(clear_game_text))
        .route("/admin/i18n/gamedata/progress", get(game_text_progress))
        .route("/admin/i18n/gamedata/export", get(export_game_text))
        .route(
            "/admin/i18n/gamedata/import",
            post(import_game_text).layer(DefaultBodyLimit::max(IMPORT_BODY_LIMIT)),
        )
        .route("/admin/i18n/namespaces", get(namespaces))
        .route("/admin/i18n/progress", get(progress))
        .route("/admin/i18n/usage", get(usage))
        .route("/admin/i18n/audit", get(audit_log))
        .route("/admin/i18n/audit/entry", get(entry_audit_log))
        .route("/admin/i18n/sync", post(sync))
        .route(
            "/admin/i18n/overrides",
            get(list_overrides).put(put_override),
        )
        .route("/admin/i18n/overrides/delete", post(delete_override))
        .route("/admin/i18n/permissions", get(list_grants).post(grant))
        .route("/admin/i18n/permissions/me", get(my_grants))
        .route("/admin/i18n/permissions/revoke", post(revoke))
}

async fn manifest(State(ctx): State<AppContext>) -> ApiResult<Cached> {
    Ok(Cached::new(i18n::manifest(&ctx).await?).cache_control(SHORT))
}

async fn catalog(
    State(ctx): State<AppContext>,
    Path((locale, namespace, hash)): Path<(String, String, String)>,
) -> ApiResult<Cached> {
    let response = i18n::catalog(&ctx, &locale, &namespace, &hash).await?;
    let cache_control = if response.is_current && hash != "latest" {
        IMMUTABLE
    } else {
        SHORT
    };
    Ok(Cached::new(response.json).cache_control(cache_control))
}

async fn list_locales(
    State(ctx): State<AppContext>,
    caller: Caller,
) -> ApiResult<Json<Vec<Locale>>> {
    Ok(Json(i18n::list_locales(&ctx, &caller).await?))
}

async fn upsert_locale(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<UpsertLocaleRequest>,
) -> ApiResult<Json<Locale>> {
    Ok(Json(i18n::upsert_locale(&ctx, &caller, &body).await?))
}

async fn writable_locales(
    State(ctx): State<AppContext>,
    caller: Caller,
) -> ApiResult<Json<Vec<String>>> {
    Ok(Json(i18n::writable_locales(&ctx, &caller).await?))
}

async fn list_messages(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<ListMessagesQuery>,
) -> ApiResult<Json<TranslationListResponse>> {
    Ok(Json(i18n::list_messages(&ctx, &caller, &query).await?))
}

async fn update_message(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<UpdateMessageRequest>,
) -> ApiResult<Json<TranslationEntry>> {
    Ok(Json(i18n::update_message(&ctx, &caller, &body).await?))
}

async fn clear_message(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<ClearMessageRequest>,
) -> ApiResult<Json<StatusOk>> {
    i18n::clear_message(&ctx, &caller, &body).await?;
    Ok(ok())
}

async fn export_messages(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<ExportMessagesQuery>,
) -> ApiResult<Json<ExportResponse>> {
    Ok(Json(i18n::export_messages(&ctx, &caller, &query).await?))
}

async fn import_messages(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<ImportMessagesRequest>,
) -> ApiResult<Json<ImportReport>> {
    Ok(Json(i18n::import_messages(&ctx, &caller, &body).await?))
}

async fn list_game_text(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<GameTextQuery>,
) -> ApiResult<Json<GameTextPage>> {
    Ok(Json(i18n::list_game_text(&ctx, &caller, &query).await?))
}

async fn update_game_text(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<UpdateGameTextRequest>,
) -> ApiResult<Json<GameTextEntry>> {
    Ok(Json(i18n::update_game_text(&ctx, &caller, &body).await?))
}

async fn clear_game_text(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<ClearGameTextRequest>,
) -> ApiResult<StatusCode> {
    i18n::clear_game_text(&ctx, &caller, &body).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn game_text_progress(
    State(ctx): State<AppContext>,
    caller: Caller,
) -> ApiResult<Json<Vec<GameTextProgress>>> {
    Ok(Json(i18n::game_text_progress(&ctx, &caller).await?))
}

async fn export_game_text(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<GameTextExportQuery>,
) -> ApiResult<Json<GameTextExport>> {
    Ok(Json(i18n::export_game_text(&ctx, &caller, &query).await?))
}

async fn import_game_text(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<GameTextImportRequest>,
) -> ApiResult<Json<GameTextImportReport>> {
    Ok(Json(i18n::import_game_text(&ctx, &caller, &body).await?))
}

async fn namespaces(State(ctx): State<AppContext>, caller: Caller) -> ApiResult<Json<Vec<String>>> {
    Ok(Json(i18n::list_namespaces(&ctx, &caller).await?))
}

async fn progress(
    State(ctx): State<AppContext>,
    caller: Caller,
) -> ApiResult<Json<Vec<LocaleProgress>>> {
    Ok(Json(i18n::locale_progress(&ctx, &caller).await?))
}

async fn record_locale(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<RecordLocaleRequest>,
) -> ApiResult<Json<StatusOk>> {
    i18n::record_locale(&ctx, &caller, &body).await?;
    Ok(ok())
}

async fn usage(
    State(ctx): State<AppContext>,
    caller: Caller,
) -> ApiResult<Json<LocaleUsageResponse>> {
    Ok(Json(i18n::locale_usage(&ctx, &caller).await?))
}

async fn audit_log(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<AuditQuery>,
) -> ApiResult<Json<TranslationAuditResponse>> {
    Ok(Json(i18n::audit_feed(&ctx, &caller, &query).await?))
}

async fn entry_audit_log(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<EntryAuditQuery>,
) -> ApiResult<Json<Vec<UiMessageAuditEntry>>> {
    Ok(Json(i18n::entry_history(&ctx, &caller, &query).await?))
}

#[derive(Deserialize)]
struct SyncRequest {
    entries: Vec<SourceEntry>,
}

async fn sync(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<SyncRequest>,
) -> ApiResult<Json<SyncResult>> {
    Ok(Json(
        i18n::sync_source_catalog(&ctx, &caller, &body.entries).await?,
    ))
}

#[derive(Deserialize)]
struct OverridesQuery {
    locale: String,
}

async fn list_overrides(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<OverridesQuery>,
) -> ApiResult<Json<Vec<GamedataOverride>>> {
    Ok(Json(
        i18n::list_overrides(&ctx, &caller, &query.locale).await?,
    ))
}

async fn put_override(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<UpsertOverrideRequest>,
) -> ApiResult<Json<StatusOk>> {
    i18n::upsert_override(&ctx, &caller, &body).await?;
    Ok(ok())
}

async fn delete_override(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<DeleteOverrideRequest>,
) -> ApiResult<Json<StatusOk>> {
    i18n::delete_override(&ctx, &caller, &body).await?;
    Ok(ok())
}

#[derive(Deserialize)]
struct GrantsQuery {
    #[serde(default)]
    locale: Option<String>,
}

async fn list_grants(
    State(ctx): State<AppContext>,
    caller: Caller,
    Query(query): Query<GrantsQuery>,
) -> ApiResult<Json<Vec<TranslationGrant>>> {
    let grants = i18n::list_grants(&ctx, &caller, query.locale.as_deref()).await?;
    Ok(Json(grants))
}

async fn my_grants(
    State(ctx): State<AppContext>,
    caller: Caller,
) -> ApiResult<Json<Vec<TranslationGrant>>> {
    Ok(Json(i18n::my_grants(&ctx, &caller).await?))
}

async fn grant(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<TranslationGrantRequest>,
) -> ApiResult<Json<StatusOk>> {
    i18n::grant(&ctx, &caller, &body).await?;
    Ok(ok())
}

async fn revoke(
    State(ctx): State<AppContext>,
    caller: Caller,
    extract::Json(body): extract::Json<TranslationGrantRequest>,
) -> ApiResult<Json<StatusOk>> {
    i18n::revoke(&ctx, &caller, &body).await?;
    Ok(ok())
}
