mod catalog;
mod fields;
mod json;
mod tokens;

use std::collections::{BTreeMap, HashMap};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use chrono::{DateTime, Utc};
use myrtle_db::repos::i18n;
use myrtle_db::repos::i18n::{GameTextRow, LocaleRow};
use myrtle_types::{FieldError, Server};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub use catalog::{CatalogEntry, GameTextCatalog};
pub use fields::{KINDS, Shape, unmatched_fields};
pub use tokens::{is_blank, problems, tokens};

use super::{require_locale, require_panel};
use crate::cache::{CachedJson, strong_etag};
use crate::policy::{Action, Subject};
use crate::services::catalog::static_data::TTL;
use crate::{AppContext, AppError};

const STATE_PREFIX: &str = "i18n:game_text:state:";
const STATE_TTL: Duration = Duration::from_secs(30);
const MANIFEST_KEY: &str = "i18n:manifest";

fn localized_prefix(server: Server, locale: &str) -> String {
    format!(
        "static:{}:game_text:{locale}:",
        server.data_server().as_str()
    )
}

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextUse {
    pub kind: String,
    pub entity_id: String,
    pub entity_name: String,
    pub field: String,
}

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextEntry {
    pub source_hash: String,
    pub source_text: String,
    pub value: Option<String>,
    pub kinds: Vec<String>,
    pub uses: u32,
    pub examples: Vec<GameTextUse>,
    pub updated_at: Option<DateTime<Utc>>,
    pub updated_by: Option<Uuid>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextPage {
    pub entries: Vec<GameTextEntry>,
    pub total: u32,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextProgress {
    pub locale: String,
    pub total: u32,
    pub translated: u32,
    pub unused: u32,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextExportEntry {
    pub source: String,
    pub value: Option<String>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextExport {
    pub locale: String,
    pub entries: BTreeMap<String, GameTextExportEntry>,
}

#[derive(Debug, Deserialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextImportRequest {
    pub locale: String,
    pub entries: BTreeMap<String, String>,
    #[serde(default)]
    #[ts(optional)]
    pub overwrite: Option<bool>,
    #[serde(default)]
    #[ts(optional)]
    pub dry_run: Option<bool>,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextImportIssue {
    pub source_hash: String,
    pub error: String,
}

#[derive(Debug, Default, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct GameTextImportReport {
    pub added: u32,
    pub updated: u32,
    pub kept: u32,
    pub skipped: u32,
    pub unknown: Vec<String>,
    pub invalid: Vec<GameTextImportIssue>,
}

#[derive(Debug, Deserialize)]
pub struct GameTextQuery {
    pub locale: String,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub filter: Option<String>,
    #[serde(default)]
    pub search: Option<String>,
    #[serde(default)]
    pub limit: Option<u32>,
    #[serde(default)]
    pub offset: Option<u32>,
}

#[derive(Debug, Deserialize)]
pub struct GameTextExportQuery {
    pub locale: String,
    #[serde(default)]
    pub filter: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpdateGameTextRequest {
    pub locale: String,
    pub source_hash: String,
    pub value: String,
}

#[derive(Debug, Deserialize)]
pub struct ClearGameTextRequest {
    pub locale: String,
    pub source_hash: String,
}

pub fn validate_game_text(source: &str, value: &str) -> Result<(), AppError> {
    let found = problems(source, value);
    if found.is_empty() {
        return Ok(());
    }
    Err(AppError::Validation(
        found
            .into_iter()
            .map(|message| FieldError {
                field: "value".to_owned(),
                message,
            })
            .collect(),
    ))
}

fn audit_key(hash: &str) -> String {
    format!("gamedata:{hash}")
}

fn entry(item: &CatalogEntry, row: Option<&GameTextRow>) -> GameTextEntry {
    GameTextEntry {
        source_hash: item.hash.clone(),
        source_text: item.text.clone(),
        value: row.map(|r| r.value.clone()),
        kinds: item.kinds.iter().map(|k| (*k).to_owned()).collect(),
        uses: item.uses,
        examples: item.examples.clone(),
        updated_at: row.map(|r| r.updated_at),
        updated_by: row.and_then(|r| r.updated_by),
    }
}

fn text_server(locale: &LocaleRow) -> Result<Server, AppError> {
    Server::parse(&locale.gamedata_server).ok_or_else(|| {
        AppError::Internal(format!(
            "locale {} names an unknown game data server {}",
            locale.code, locale.gamedata_server
        ))
    })
}

fn offers_game_text(is_source: bool, gamedata_server: &str, source_server: Option<&str>) -> bool {
    !is_source && source_server == Some(gamedata_server)
}

fn source_server(locales: &[LocaleRow]) -> Option<&str> {
    locales
        .iter()
        .find(|l| l.is_source)
        .map(|l| l.gamedata_server.as_str())
}

async fn translatable(ctx: &AppContext, code: &str) -> Result<LocaleRow, AppError> {
    let locales = i18n::list_locales(&mut *ctx.db.conn().await?, false).await?;
    let source = source_server(&locales).map(str::to_owned);
    let locale = locales
        .into_iter()
        .find(|l| l.code == code)
        .ok_or_else(|| AppError::NotFound(Some(format!("unknown locale {code}"))))?;
    if locale.is_source {
        return Err(AppError::bad_request(
            "the source locale's game text is the game's own",
        ));
    }
    if !offers_game_text(false, &locale.gamedata_server, source.as_deref()) {
        return Err(AppError::bad_request(format!(
            "{code} reads game text from the {} game server, which has its own official translation",
            locale.gamedata_server
        )));
    }
    Ok(locale)
}

type Values = HashMap<String, String>;

#[derive(Default)]
pub struct GameTextCell {
    catalog: tokio::sync::OnceCell<Arc<GameTextCatalog>>,
    overlays: Mutex<HashMap<String, (String, Arc<Values>)>>,
}

impl GameTextCell {
    fn overlay(&self, locale: &str, version: &str) -> Option<Arc<Values>> {
        let overlays = self.overlays.lock().unwrap_or_else(PoisonError::into_inner);
        overlays
            .get(locale)
            .filter(|(held, _)| held == version)
            .map(|(_, values)| Arc::clone(values))
    }

    fn keep(&self, locale: &str, version: &str, values: &Arc<Values>) -> bool {
        self.overlays
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .insert(locale.to_owned(), (version.to_owned(), Arc::clone(values)))
            .is_some_and(|(held, _)| held != version)
    }

    fn forget(&self, locale: &str) {
        self.overlays
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .remove(locale);
    }
}

pub async fn catalog(ctx: &AppContext, server: Server) -> Result<Arc<GameTextCatalog>, AppError> {
    let snapshot = ctx.snapshots.require(server)?;
    let built = snapshot
        .game_text
        .catalog
        .get_or_try_init(|| {
            let snapshot = Arc::clone(&snapshot);
            let cpu = ctx.cpu.clone();
            async move {
                cpu.run("game_text_catalog", move || {
                    GameTextCatalog::build(&snapshot.model).map(Arc::new)
                })
                .await?
            }
        })
        .await?;
    Ok(Arc::clone(built))
}

async fn rows(ctx: &AppContext, locale: &str) -> Result<HashMap<String, GameTextRow>, AppError> {
    Ok(i18n::list_game_text(&mut *ctx.db.conn().await?, locale)
        .await?
        .into_iter()
        .map(|r| (r.source_hash.clone(), r))
        .collect())
}

async fn written(ctx: &AppContext, locale: &str) {
    ctx.cache.advance_epoch();
    ctx.cache.drop_shared(STATE_PREFIX);
    for server in ctx.snapshots.loaded() {
        if let Some(snapshot) = ctx.snapshots.get(server) {
            snapshot.game_text.forget(locale);
        }
        ctx.cache.drop_shared(&localized_prefix(server, locale));
    }
    ctx.cache.invalidate(MANIFEST_KEY).await;
}

pub async fn list_game_text(
    ctx: &AppContext,
    subject: &Subject,
    q: &GameTextQuery,
) -> Result<GameTextPage, AppError> {
    require_panel(ctx, subject).await?;
    let locale = translatable(ctx, &q.locale).await?;
    let catalog = catalog(ctx, text_server(&locale)?).await?;
    let rows = rows(ctx, &locale.code).await?;
    let kind = q.kind.as_deref().filter(|k| !k.is_empty());
    let filter = q.filter.as_deref().unwrap_or("todo");
    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let named = search.as_deref().map(|s| catalog.entities_named(s));
    let limit = q.limit.unwrap_or(100).clamp(1, 500) as usize;
    let offset = q.offset.unwrap_or(0) as usize;

    let mut total = 0_u32;
    let mut entries = Vec::new();
    for item in &catalog.entries {
        let row = rows.get(&item.hash);
        let keep = kind.is_none_or(|k| item.kinds.contains(&k))
            && match filter {
                "translated" => row.is_some(),
                "all" => true,
                _ => row.is_none(),
            }
            && search.as_deref().is_none_or(|s| {
                item.text.to_lowercase().contains(s)
                    || row.is_some_and(|r| r.value.to_lowercase().contains(s))
                    || named
                        .as_deref()
                        .is_some_and(|n| GameTextCatalog::named_in(item, n))
            });
        if !keep {
            continue;
        }
        if total as usize >= offset && entries.len() < limit {
            entries.push(entry(item, row));
        }
        total += 1;
    }
    Ok(GameTextPage { entries, total })
}

pub async fn update_game_text(
    ctx: &AppContext,
    subject: &Subject,
    req: &UpdateGameTextRequest,
) -> Result<GameTextEntry, AppError> {
    let user = require_locale(ctx, subject, Action::WriteTranslations, &req.locale).await?;
    let locale = translatable(ctx, &req.locale).await?;
    let catalog = catalog(ctx, text_server(&locale)?).await?;
    let item = catalog
        .get(&req.source_hash)
        .ok_or(AppError::NotFound(None))?;
    validate_game_text(&item.text, &req.value)?;
    let mut conn = ctx.db.conn().await?;
    let old = i18n::get_game_text(&mut conn, &locale.code, &item.hash).await?;
    if let Some(old) = old.as_ref().filter(|r| r.value == req.value) {
        return Ok(entry(item, Some(old)));
    }
    let row = i18n::upsert_game_text(
        &mut conn,
        &locale.code,
        &item.hash,
        &item.text,
        &req.value,
        user,
    )
    .await?;
    let previous = old.map(|r| r.value);
    i18n::insert_audit(
        &mut conn,
        &audit_key(&item.hash),
        &locale.code,
        previous.as_deref(),
        Some(&req.value),
        user,
    )
    .await?;
    drop(conn);
    written(ctx, &locale.code).await;
    Ok(entry(item, Some(&row)))
}

pub async fn clear_game_text(
    ctx: &AppContext,
    subject: &Subject,
    req: &ClearGameTextRequest,
) -> Result<(), AppError> {
    let user = require_locale(ctx, subject, Action::WriteTranslations, &req.locale).await?;
    let locale = translatable(ctx, &req.locale).await?;
    let mut conn = ctx.db.conn().await?;
    let Some(old) = i18n::delete_game_text(&mut conn, &locale.code, &req.source_hash).await? else {
        return Ok(());
    };
    i18n::insert_audit(
        &mut conn,
        &audit_key(&req.source_hash),
        &locale.code,
        Some(&old),
        None,
        user,
    )
    .await?;
    drop(conn);
    written(ctx, &locale.code).await;
    Ok(())
}

pub async fn game_text_progress(
    ctx: &AppContext,
    subject: &Subject,
) -> Result<Vec<GameTextProgress>, AppError> {
    require_panel(ctx, subject).await?;
    let locales = i18n::list_locales(&mut *ctx.db.conn().await?, false).await?;
    let source = source_server(&locales).map(str::to_owned);
    let mut out = Vec::new();
    for locale in locales
        .into_iter()
        .filter(|l| offers_game_text(l.is_source, &l.gamedata_server, source.as_deref()))
    {
        let Some(server) = text_server(&locale)
            .ok()
            .filter(|s| ctx.snapshots.get(*s).is_some())
        else {
            continue;
        };
        let catalog = catalog(ctx, server).await?;
        let rows = rows(ctx, &locale.code).await?;
        let translated = rows.keys().filter(|h| catalog.contains(h)).count();
        let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
        out.push(GameTextProgress {
            total: count(catalog.len()),
            translated: count(translated),
            unused: count(rows.len() - translated),
            locale: locale.code,
        });
    }
    Ok(out)
}

pub async fn export_game_text(
    ctx: &AppContext,
    subject: &Subject,
    q: &GameTextExportQuery,
) -> Result<GameTextExport, AppError> {
    require_panel(ctx, subject).await?;
    let locale = translatable(ctx, &q.locale).await?;
    let catalog = catalog(ctx, text_server(&locale)?).await?;
    let mut rows = rows(ctx, &locale.code).await?;
    let filter = q.filter.as_deref().unwrap_or("all");
    let entries = catalog
        .entries
        .iter()
        .filter_map(|item| {
            let value = rows.remove(&item.hash).map(|r| r.value);
            let keep = match filter {
                "todo" => value.is_none(),
                "translated" => value.is_some(),
                _ => true,
            };
            keep.then(|| {
                (
                    item.hash.clone(),
                    GameTextExportEntry {
                        source: item.text.clone(),
                        value,
                    },
                )
            })
        })
        .collect();
    Ok(GameTextExport {
        locale: locale.code,
        entries,
    })
}

pub async fn import_game_text(
    ctx: &AppContext,
    subject: &Subject,
    req: &GameTextImportRequest,
) -> Result<GameTextImportReport, AppError> {
    let user = require_locale(ctx, subject, Action::WriteTranslations, &req.locale).await?;
    let locale = translatable(ctx, &req.locale).await?;
    let catalog = catalog(ctx, text_server(&locale)?).await?;
    let existing = rows(ctx, &locale.code).await?;

    let mut report = GameTextImportReport::default();
    let mut writes: Vec<(&CatalogEntry, &str, Option<&str>)> = Vec::new();
    for (hash, value) in &req.entries {
        let Some(item) = catalog.get(hash) else {
            report.unknown.push(hash.clone());
            continue;
        };
        let found = problems(&item.text, value);
        if !found.is_empty() {
            report.invalid.push(GameTextImportIssue {
                source_hash: hash.clone(),
                error: found.join("; "),
            });
            continue;
        }
        match existing.get(hash) {
            Some(row) if row.value == *value => report.kept += 1,
            Some(_) if !req.overwrite.unwrap_or(false) => report.skipped += 1,
            Some(row) => {
                report.updated += 1;
                writes.push((item, value, Some(&row.value)));
            }
            None => {
                report.added += 1;
                writes.push((item, value, None));
            }
        }
    }
    if writes.is_empty() || req.dry_run.unwrap_or(false) {
        return Ok(report);
    }

    let column = |f: fn(&(&CatalogEntry, &str, Option<&str>)) -> String| -> Vec<String> {
        writes.iter().map(f).collect()
    };
    let hashes = column(|w| w.0.hash.clone());
    let mut tx = ctx.db.begin().await?;
    i18n::upsert_game_texts(
        &mut tx,
        &locale.code,
        &hashes,
        &column(|w| w.0.text.clone()),
        &column(|w| w.1.to_owned()),
        user,
    )
    .await?;
    i18n::insert_audits(
        &mut tx,
        &locale.code,
        &column(|w| audit_key(&w.0.hash)),
        &writes
            .iter()
            .map(|w| w.2.map(str::to_owned))
            .collect::<Vec<_>>(),
        &column(|w| w.1.to_owned()),
        user,
    )
    .await?;
    tx.commit().await?;
    written(ctx, &locale.code).await;
    Ok(report)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct LocaleText {
    code: String,
    gamedata_server: String,
    is_source: bool,
    enabled: bool,
    rows: i64,
    version: String,
}

async fn state(ctx: &AppContext) -> Result<Vec<LocaleText>, AppError> {
    let key = format!("{STATE_PREFIX}{}", ctx.cache.epoch());
    let db = ctx.db.clone();
    let cached = ctx
        .cache
        .shared(&key, STATE_TTL, move || async move {
            let state: Vec<LocaleText> = i18n::game_text_state(&mut *db.conn().await?)
                .await?
                .into_iter()
                .map(|r| LocaleText {
                    code: r.code,
                    gamedata_server: r.gamedata_server,
                    is_source: r.is_source,
                    enabled: r.enabled,
                    rows: r.rows,
                    version: r.version,
                })
                .collect();
            serde_json::to_string(&state).map_err(AppError::internal)
        })
        .await?;
    serde_json::from_str(&cached.body).map_err(AppError::internal)
}

pub(crate) async fn translated_locales(
    conn: &mut myrtle_db::Conn,
) -> Result<Vec<String>, AppError> {
    let state = i18n::game_text_state(conn).await?;
    let source = state
        .iter()
        .find(|r| r.is_source)
        .map(|r| r.gamedata_server.clone());
    Ok(state
        .into_iter()
        .filter(|r| {
            r.rows > 0 && offers_game_text(r.is_source, &r.gamedata_server, source.as_deref())
        })
        .map(|r| r.code)
        .collect())
}

async fn effective(
    ctx: &AppContext,
    server: Server,
    lang: Option<&str>,
) -> Result<Option<LocaleText>, AppError> {
    let Some(lang) = lang.filter(|l| !l.is_empty()) else {
        return Ok(None);
    };
    let data_server = server.data_server();
    let state = state(ctx).await?;
    let source = state
        .iter()
        .find(|l| l.is_source)
        .map(|l| l.gamedata_server.clone());
    Ok(state.into_iter().find(|l| {
        l.code == lang
            && l.enabled
            && l.rows > 0
            && offers_game_text(l.is_source, &l.gamedata_server, source.as_deref())
            && Server::parse(&l.gamedata_server) == Some(data_server)
    }))
}

async fn overlay(
    ctx: &AppContext,
    server: Server,
    locale: &LocaleText,
) -> Result<Arc<Values>, AppError> {
    let snapshot = ctx.snapshots.require(server)?;
    if let Some(values) = snapshot.game_text.overlay(&locale.code, &locale.version) {
        return Ok(values);
    }
    let values: Arc<Values> = Arc::new(
        rows(ctx, &locale.code)
            .await?
            .into_values()
            .map(|r| (r.source_hash, r.value))
            .collect(),
    );
    if snapshot
        .game_text
        .keep(&locale.code, &locale.version, &values)
    {
        let stale = localized_prefix(server, &locale.code);
        let current = format!("{stale}{}:", locale.version);
        ctx.cache
            .drop_shared_if(|key| key.starts_with(&stale) && !key.starts_with(&current));
    }
    Ok(values)
}

pub async fn localize(
    ctx: &AppContext,
    server: Server,
    lang: Option<&str>,
    shape: Shape,
    english: CachedJson,
) -> Result<CachedJson, AppError> {
    let Some(locale) = effective(ctx, server, lang).await? else {
        return Ok(english);
    };
    let key = format!(
        "{}{}:{}:{}",
        localized_prefix(server, &locale.code),
        locale.version,
        shape.key(),
        english.etag.trim_matches('"'),
    );
    let build_ctx = ctx.clone();
    let held = locale.clone();
    let built = ctx
        .cache
        .shared_json(&key, TTL, move || async move {
            let values = overlay(&build_ctx, server, &held).await?;
            build_ctx
                .cpu
                .run("game_text_localize", move || {
                    let body = json::rewrite(&english.body, shape.rules(), |(), _, text| {
                        values.get(&super::source_hash(text)).map(String::as_str)
                    })
                    .map_err(AppError::Internal)?;
                    Ok(body.map_or(english, CachedJson::new))
                })
                .await?
        })
        .await?;
    Ok(CachedJson {
        etag: strong_etag(format!("{}:{}:{}", built.etag, locale.code, locale.version).as_bytes()),
        body: built.body,
    })
}
