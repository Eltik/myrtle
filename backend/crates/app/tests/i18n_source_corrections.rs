#![allow(clippy::unwrap_used)]

mod common;

use std::collections::BTreeMap;

use myrtle_app::AppContext;
use myrtle_app::AppError;
use myrtle_app::policy::Subject;
use myrtle_app::services::i18n::{
    self, ALL_NAMESPACES, ClearMessageRequest, EntryAuditQuery, ExportMessagesQuery,
    ExportResponse, ImportMessagesRequest, ListMessagesQuery, SourceEntry, TranslationEntry,
    UpdateMessageRequest,
};
use myrtle_db::repos::i18n as repo;
use myrtle_types::{Role, Server};

struct Cast {
    super_admin: Subject,
    en_editor: Subject,
    fr_editor: Subject,
}

fn source(key: &str, text: &str, placeholders: &[&str]) -> SourceEntry {
    SourceEntry {
        key: key.into(),
        namespace: "roster".into(),
        source_text: text.into(),
        description: None,
        placeholders: placeholders.iter().map(|p| (*p).to_owned()).collect(),
        aliases: vec![],
    }
}

fn code(title: &str) -> Vec<SourceEntry> {
    vec![
        source("roster.title", title, &[]),
        source("roster.count", "{count} operators", &["count"]),
        source("roster.empty", "Nothing here", &[]),
    ]
}

async fn cast(ctx: &AppContext, db: &myrtle_testkit::db::TestDb) -> Cast {
    let mut conn = ctx.db.conn().await.unwrap();
    repo::upsert_locale(&mut conn, "fr", "fr", "fr", Some("en"), "en", true, 20)
        .await
        .unwrap();
    let root = db.user(1, Server::EN).await;
    let en = db.user(2, Server::EN).await;
    let fr = db.user(3, Server::EN).await;
    repo::grant_permission(&mut conn, "en", en, "edit", root)
        .await
        .unwrap();
    repo::grant_permission(&mut conn, "fr", fr, "edit", root)
        .await
        .unwrap();
    drop(conn);
    let super_admin = common::user(ctx, root, Role::SuperAdmin).await;
    i18n::sync_source_catalog(ctx, &super_admin, &code("Roster"))
        .await
        .unwrap();
    Cast {
        super_admin,
        en_editor: common::user(ctx, en, Role::Translator).await,
        fr_editor: common::user(ctx, fr, Role::Translator).await,
    }
}

async fn save(
    ctx: &AppContext,
    who: &Subject,
    locale: &str,
    key: &str,
    text: &str,
) -> Result<TranslationEntry, AppError> {
    i18n::update_message(
        ctx,
        who,
        &UpdateMessageRequest {
            locale: locale.into(),
            key: key.into(),
            value: text.into(),
        },
    )
    .await
}

async fn served(ctx: &AppContext, locale: &str) -> BTreeMap<String, String> {
    let body = i18n::catalog(ctx, locale, ALL_NAMESPACES, "latest")
        .await
        .unwrap()
        .json
        .body;
    serde_json::from_str(&body).unwrap()
}

async fn entry(ctx: &AppContext, locale: &str, key: &str) -> repo::EntryRow {
    repo::get_entry(&mut ctx.db.conn().await.unwrap(), locale, key)
        .await
        .unwrap()
        .unwrap()
}

async fn history(
    ctx: &AppContext,
    who: &Subject,
    key: &str,
) -> Vec<(Option<String>, Option<String>)> {
    let query = EntryAuditQuery {
        locale: "en".into(),
        key: key.into(),
    };
    let mut rows: Vec<_> = i18n::entry_history(ctx, who, &query)
        .await
        .unwrap()
        .into_iter()
        .map(|r| (r.id, r.old_value, r.new_value))
        .collect();
    rows.sort_by_key(|r| r.0);
    rows.into_iter().map(|(_, old, new)| (old, new)).collect()
}

async fn listed(ctx: &AppContext, who: &Subject, filter: &str) -> Vec<String> {
    let query = ListMessagesQuery {
        locale: "en".into(),
        namespace: None,
        search: None,
        filter: Some(filter.into()),
        limit: None,
        offset: None,
    };
    i18n::list_messages(ctx, who, &query)
        .await
        .unwrap()
        .entries
        .into_iter()
        .map(|e| e.key)
        .collect()
}

/// What `bun run i18n:pull` fetches: the current corrections and the code text each was made to.
async fn corrections(ctx: &AppContext, who: &Subject) -> ExportResponse {
    let query = ExportMessagesQuery {
        locale: "en".into(),
        namespace: None,
        filter: Some("translated".into()),
    };
    i18n::export_messages(ctx, who, &query).await.unwrap()
}

fn import(pairs: &[(&str, &str)], overwrite: bool) -> ImportMessagesRequest {
    ImportMessagesRequest {
        locale: "en".into(),
        entries: pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect(),
        source_hashes: BTreeMap::new(),
        overwrite,
        keep_identical: true,
        dry_run: false,
    }
}

#[tokio::test]
async fn an_english_correction_reaches_english_and_every_language_that_falls_back_to_it() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    assert!(!served(&ctx, "en").await.contains_key("roster.title"));

    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();

    assert_eq!(served(&ctx, "en").await["roster.title"], "Your roster");
    assert_eq!(served(&ctx, "fr").await["roster.title"], "Your roster");
    let fr = entry(&ctx, "fr", "roster.title").await;
    assert_eq!(fr.source_text, "Roster");
    assert_eq!(fr.source_correction.as_deref(), Some("Your roster"));
    assert!(!fr.is_stale);

    save(&ctx, &c.fr_editor, "fr", "roster.title", "Votre effectif")
        .await
        .unwrap();
    assert_eq!(served(&ctx, "fr").await["roster.title"], "Votre effectif");
    db.close().await;
}

#[tokio::test]
async fn a_correction_stops_being_served_once_the_code_text_moves_under_it() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();

    i18n::sync_source_catalog(&ctx, &c.super_admin, &code("Squad"))
        .await
        .unwrap();

    assert!(!served(&ctx, "en").await.contains_key("roster.title"));
    assert!(!served(&ctx, "fr").await.contains_key("roster.title"));
    let en = entry(&ctx, "en", "roster.title").await;
    assert!(en.is_stale);
    assert_eq!(en.value.as_deref(), Some("Your roster"));
    assert_eq!(en.translated_source_text.as_deref(), Some("Roster"));
    assert_eq!(
        entry(&ctx, "fr", "roster.title").await.source_correction,
        None
    );

    assert_eq!(listed(&ctx, &c.en_editor, "stale").await, ["roster.title"]);
    assert_eq!(listed(&ctx, &c.en_editor, "todo").await, ["roster.title"]);
    assert!(listed(&ctx, &c.en_editor, "translated").await.is_empty());
    let progress = i18n::locale_progress(&ctx, &c.en_editor).await.unwrap();
    let en = progress.iter().find(|p| p.locale == "en").unwrap();
    assert_eq!((en.total, en.translated, en.stale), (3, 1, 1));

    let exported = i18n::export_messages(
        &ctx,
        &c.en_editor,
        &ExportMessagesQuery {
            locale: "en".into(),
            namespace: None,
            filter: None,
        },
    )
    .await
    .unwrap();
    assert_eq!(exported.entries["roster.title"], "Squad");
    assert!(corrections(&ctx, &c.en_editor).await.entries.is_empty());

    save(&ctx, &c.en_editor, "en", "roster.title", "Your squad")
        .await
        .unwrap();
    assert_eq!(served(&ctx, "en").await["roster.title"], "Your squad");
    assert!(!entry(&ctx, "en", "roster.title").await.is_stale);
    let pulled = corrections(&ctx, &c.en_editor).await;
    assert_eq!(
        pulled.entries.into_iter().collect::<Vec<_>>(),
        [("roster.title".to_owned(), "Your squad".to_owned())]
    );
    assert_eq!(
        pulled.source_hashes["roster.title"],
        i18n::source_hash("Squad")
    );
    db.close().await;
}

#[tokio::test]
async fn saving_the_code_wording_removes_the_correction_instead_of_storing_it() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;

    let untouched = save(&ctx, &c.en_editor, "en", "roster.title", "Roster")
        .await
        .unwrap();
    assert_eq!(untouched.translated_hash, None);
    assert!(history(&ctx, &c.en_editor, "roster.title").await.is_empty());

    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();
    let reverted = save(&ctx, &c.en_editor, "en", "roster.title", "Roster")
        .await
        .unwrap();
    assert_eq!(reverted.translated_hash, None);
    assert_eq!(reverted.value.as_deref(), Some("Roster"));
    assert!(!served(&ctx, "en").await.contains_key("roster.title"));
    assert_eq!(
        history(&ctx, &c.en_editor, "roster.title").await,
        [
            (None, Some("Your roster".to_owned())),
            (Some("Your roster".to_owned()), None),
        ]
    );
    db.close().await;
}

#[tokio::test]
async fn clearing_english_reverts_a_correction_and_is_a_no_op_without_one() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    let clear = ClearMessageRequest {
        locale: "en".into(),
        key: "roster.title".into(),
    };

    i18n::clear_message(&ctx, &c.en_editor, &clear)
        .await
        .unwrap();
    assert!(history(&ctx, &c.en_editor, "roster.title").await.is_empty());

    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();
    i18n::clear_message(&ctx, &c.en_editor, &clear)
        .await
        .unwrap();
    assert_eq!(
        entry(&ctx, "en", "roster.title").await.translated_hash,
        None
    );
    assert_eq!(
        history(&ctx, &c.en_editor, "roster.title").await.last(),
        Some(&(Some("Your roster".to_owned()), None))
    );
    db.close().await;
}

#[tokio::test]
async fn a_sync_absorbs_the_corrections_the_code_now_says() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();
    save(&ctx, &c.en_editor, "en", "roster.empty", "Nothing here yet")
        .await
        .unwrap();

    let result = i18n::sync_source_catalog(&ctx, &c.super_admin, &code("Your roster"))
        .await
        .unwrap();

    assert_eq!(result.absorbed, 1);
    assert_eq!(
        entry(&ctx, "en", "roster.title").await.translated_hash,
        None
    );
    assert_eq!(
        entry(&ctx, "en", "roster.empty").await.value.as_deref(),
        Some("Nothing here yet")
    );
    assert_eq!(served(&ctx, "en").await["roster.empty"], "Nothing here yet");
    db.close().await;
}

#[tokio::test]
async fn an_english_import_writes_corrections_and_never_stores_the_code_wording() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;

    let report = i18n::import_messages(
        &ctx,
        &c.en_editor,
        &import(
            &[
                ("roster.title", "Your roster"),
                ("roster.empty", "Nothing here"),
            ],
            false,
        ),
    )
    .await
    .unwrap();
    assert_eq!(
        (report.added, report.unchanged, report.identical),
        (1, 1, 0)
    );
    assert_eq!(served(&ctx, "en").await["roster.title"], "Your roster");

    let kept = i18n::import_messages(
        &ctx,
        &c.en_editor,
        &import(&[("roster.title", "Squad")], false),
    )
    .await
    .unwrap();
    assert_eq!((kept.kept, kept.updated), (1, 0));
    let updated = i18n::import_messages(
        &ctx,
        &c.en_editor,
        &import(&[("roster.title", "Squad")], true),
    )
    .await
    .unwrap();
    assert_eq!(updated.updated, 1);
    assert_eq!(served(&ctx, "en").await["roster.title"], "Squad");
    assert_eq!(
        history(&ctx, &c.en_editor, "roster.title").await.last(),
        Some(&(Some("Your roster".to_owned()), Some("Squad".to_owned())))
    );

    let invalid = i18n::import_messages(
        &ctx,
        &c.en_editor,
        &import(&[("roster.count", "Many operators")], true),
    )
    .await
    .unwrap();
    assert_eq!(invalid.invalid_count, 1);
    db.close().await;
}

#[tokio::test]
async fn an_english_grant_covers_english_only_and_english_keeps_its_placeholders() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;

    let err = save(&ctx, &c.en_editor, "fr", "roster.title", "Effectif")
        .await
        .unwrap_err();
    assert!(matches!(err, AppError::Forbidden), "{err:?}");
    let err = save(&ctx, &c.fr_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap_err();
    assert!(matches!(err, AppError::Forbidden), "{err:?}");

    let err = save(&ctx, &c.en_editor, "en", "roster.count", "Many operators")
        .await
        .unwrap_err();
    assert!(matches!(err, AppError::Validation(_)), "{err:?}");
    save(
        &ctx,
        &c.en_editor,
        "en",
        "roster.count",
        "{count} operators in your roster",
    )
    .await
    .unwrap();
    db.close().await;
}

#[tokio::test]
async fn a_locale_with_no_fallback_set_falls_back_to_the_corrected_english() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    repo::upsert_locale(
        &mut ctx.db.conn().await.unwrap(),
        "tr",
        "tr",
        "tr",
        None,
        "en",
        true,
        30,
    )
    .await
    .unwrap();

    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();

    assert_eq!(served(&ctx, "tr").await["roster.title"], "Your roster");
    db.close().await;
}

#[tokio::test]
async fn a_translation_older_than_the_english_correction_is_out_of_date_until_confirmed() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.fr_editor, "fr", "roster.title", "Effectif")
        .await
        .unwrap();
    save(&ctx, &c.en_editor, "en", "roster.title", "Your roster")
        .await
        .unwrap();

    let fr = entry(&ctx, "fr", "roster.title").await;
    assert!(fr.is_stale);
    let progress = i18n::locale_progress(&ctx, &c.fr_editor).await.unwrap();
    let row = progress.iter().find(|p| p.locale == "fr").unwrap();
    assert_eq!((row.translated, row.stale), (1, 1));
    let query = ListMessagesQuery {
        locale: "fr".into(),
        namespace: None,
        search: None,
        filter: Some("stale".into()),
        limit: None,
        offset: None,
    };
    let stale = i18n::list_messages(&ctx, &c.fr_editor, &query)
        .await
        .unwrap();
    assert_eq!(stale.total, 1);

    save(&ctx, &c.fr_editor, "fr", "roster.title", "Votre effectif")
        .await
        .unwrap();
    assert!(!entry(&ctx, "fr", "roster.title").await.is_stale);
    assert!(!entry(&ctx, "en", "roster.title").await.is_stale);
    db.close().await;
}

#[tokio::test]
async fn a_search_finds_a_string_by_its_corrected_english() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.en_editor, "en", "roster.title", "Your squad list")
        .await
        .unwrap();

    for (locale, who) in [("en", &c.en_editor), ("fr", &c.fr_editor)] {
        let query = ListMessagesQuery {
            locale: locale.into(),
            namespace: None,
            search: Some("squad".into()),
            filter: None,
            limit: None,
            offset: None,
        };
        let found = i18n::list_messages(&ctx, who, &query).await.unwrap();
        assert_eq!(found.total, 1, "{locale}");
        assert_eq!(found.entries[0].key, "roster.title", "{locale}");
    }
    db.close().await;
}
