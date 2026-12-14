#![allow(clippy::unwrap_used)]

mod common;

use std::collections::BTreeMap;

use myrtle_app::AppContext;
use myrtle_app::AppError;
use myrtle_app::policy::Subject;
use myrtle_app::services::i18n::{
    self, EntryAuditQuery, ExportMessagesQuery, ImportMessagesRequest, ImportReport, SourceEntry,
    UpdateMessageRequest,
};
use myrtle_db::repos::i18n as repo;
use myrtle_types::{Role, Server};

struct Cast {
    super_admin: Subject,
    de_editor: Subject,
    fr_editor: Subject,
}

fn source(key: &str, text: &str, placeholders: &[&str]) -> SourceEntry {
    SourceEntry {
        key: key.into(),
        namespace: "roster".into(),
        source_text: text.into(),
        description: None,
        placeholders: placeholders.iter().map(|p| (*p).to_owned()).collect(),
    }
}

fn catalog() -> Vec<SourceEntry> {
    vec![
        source("roster.count", "{count} operators", &["count"]),
        source("roster.title", "Roster", &[]),
        source("roster.empty", "Nothing here", &[]),
        source("roster.ok", "OK", &[]),
    ]
}

async fn cast(ctx: &AppContext, db: &myrtle_testkit::db::TestDb) -> Cast {
    let mut conn = ctx.db.conn().await.unwrap();
    for (code, order) in [("de", 10), ("fr", 20)] {
        repo::upsert_locale(&mut conn, code, code, code, Some("en"), "en", true, order)
            .await
            .unwrap();
    }
    let root = db.user(1, Server::EN).await;
    let de = db.user(2, Server::EN).await;
    let fr = db.user(3, Server::EN).await;
    repo::grant_permission(&mut conn, "de", de, "edit", root)
        .await
        .unwrap();
    repo::grant_permission(&mut conn, "fr", fr, "edit", root)
        .await
        .unwrap();
    drop(conn);
    let super_admin = common::user(ctx, root, Role::SuperAdmin).await;
    i18n::sync_source_catalog(ctx, &super_admin, &catalog())
        .await
        .unwrap();
    Cast {
        super_admin,
        de_editor: common::user(ctx, de, Role::Translator).await,
        fr_editor: common::user(ctx, fr, Role::Translator).await,
    }
}

fn import(locale: &str, pairs: &[(&str, &str)]) -> ImportMessagesRequest {
    ImportMessagesRequest {
        locale: locale.into(),
        entries: pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect(),
        source_hashes: BTreeMap::new(),
        overwrite: false,
        keep_identical: false,
        dry_run: false,
    }
}

async fn value(ctx: &AppContext, locale: &str, key: &str) -> Option<String> {
    repo::get_entry(&mut ctx.db.conn().await.unwrap(), locale, key)
        .await
        .unwrap()
        .unwrap()
        .value
}

async fn save(ctx: &AppContext, who: &Subject, locale: &str, key: &str, text: &str) {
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
    .unwrap();
}

const fn counts(r: &ImportReport) -> [u32; 6] {
    [
        r.added,
        r.updated,
        r.unchanged,
        r.kept,
        r.same_as_source,
        r.empty,
    ]
}

#[tokio::test]
async fn an_import_writes_the_missing_strings_and_reports_every_other_pair() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.de_editor, "de", "roster.title", "Kader").await;

    let report = i18n::import_messages(
        &ctx,
        &c.de_editor,
        &import(
            "de",
            &[
                ("roster.count", "{count} Operatoren"),
                ("roster.title", "Aufstellung"),
                ("roster.empty", "   "),
                ("roster.ok", "OK"),
                ("roster.gone", "Weg"),
            ],
        ),
    )
    .await
    .unwrap();

    assert_eq!(counts(&report), [1, 0, 0, 1, 1, 1]);
    assert_eq!(report.unknown, vec!["roster.gone".to_owned()]);
    assert_eq!(report.unknown_count, 1);
    assert!(report.invalid.is_empty());
    assert!(!report.dry_run);
    assert_eq!(
        value(&ctx, "de", "roster.count").await.as_deref(),
        Some("{count} Operatoren")
    );
    assert_eq!(
        value(&ctx, "de", "roster.title").await.as_deref(),
        Some("Kader")
    );
    assert_eq!(value(&ctx, "de", "roster.empty").await, None);
    assert_eq!(value(&ctx, "de", "roster.ok").await, None);
    db.close().await;
}

#[tokio::test]
async fn a_dry_run_reports_the_same_counts_and_writes_nothing() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    let mut req = import(
        "de",
        &[
            ("roster.count", "{count} Operatoren"),
            ("roster.title", "Kader"),
        ],
    );
    req.dry_run = true;

    let preview = i18n::import_messages(&ctx, &c.de_editor, &req)
        .await
        .unwrap();
    assert!(preview.dry_run);
    assert_eq!(preview.added, 2);
    assert_eq!(value(&ctx, "de", "roster.count").await, None);
    assert_eq!(value(&ctx, "de", "roster.title").await, None);

    req.dry_run = false;
    let applied = i18n::import_messages(&ctx, &c.de_editor, &req)
        .await
        .unwrap();
    assert_eq!(counts(&applied), counts(&preview));
    assert_eq!(
        value(&ctx, "de", "roster.title").await.as_deref(),
        Some("Kader")
    );
    db.close().await;
}

#[tokio::test]
async fn a_placeholder_mismatch_is_reported_per_key_and_the_rest_still_lands() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;

    let report = i18n::import_messages(
        &ctx,
        &c.de_editor,
        &import(
            "de",
            &[
                ("roster.count", "{anzahl} Operatoren"),
                ("roster.title", "Kader"),
            ],
        ),
    )
    .await
    .unwrap();

    assert_eq!(report.added, 1);
    assert_eq!(report.invalid.len(), 1);
    assert_eq!(report.invalid[0].key, "roster.count");
    assert!(
        report.invalid[0].message.contains("{anzahl}"),
        "{}",
        report.invalid[0].message
    );
    assert!(
        report.invalid[0].message.contains("{count}"),
        "{}",
        report.invalid[0].message
    );
    assert_eq!(value(&ctx, "de", "roster.count").await, None);
    assert_eq!(
        value(&ctx, "de", "roster.title").await.as_deref(),
        Some("Kader")
    );
    db.close().await;
}

#[tokio::test]
async fn overwrite_and_keep_identical_unlock_the_two_guarded_cases() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.de_editor, "de", "roster.title", "Kader").await;

    let mut req = import(
        "de",
        &[("roster.title", "Aufstellung"), ("roster.ok", "OK")],
    );
    req.overwrite = true;
    req.keep_identical = true;
    let report = i18n::import_messages(&ctx, &c.de_editor, &req)
        .await
        .unwrap();

    assert_eq!(counts(&report), [1, 1, 0, 0, 0, 0]);
    assert_eq!(
        report.identical, 1,
        "the OK written as OK is still flagged in the report"
    );
    assert_eq!(
        value(&ctx, "de", "roster.title").await.as_deref(),
        Some("Aufstellung")
    );
    assert_eq!(value(&ctx, "de", "roster.ok").await.as_deref(), Some("OK"));
    db.close().await;
}

#[tokio::test]
async fn a_stale_translation_is_replaced_without_overwrite_but_not_confirmed_by_its_old_value() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.de_editor, "de", "roster.title", "Kader").await;
    save(&ctx, &c.de_editor, "de", "roster.empty", "Leer").await;
    let mut changed = catalog();
    changed[1].source_text = "Your roster".into();
    changed[2].source_text = "Nothing here yet".into();
    i18n::sync_source_catalog(&ctx, &c.super_admin, &changed)
        .await
        .unwrap();

    let report = i18n::import_messages(
        &ctx,
        &c.de_editor,
        &import(
            "de",
            &[("roster.title", "Dein Kader"), ("roster.empty", "Leer")],
        ),
    )
    .await
    .unwrap();

    assert_eq!(report.updated, 1);
    assert_eq!(report.unchanged, 1);
    let mut conn = ctx.db.conn().await.unwrap();
    let title = repo::get_entry(&mut conn, "de", "roster.title")
        .await
        .unwrap()
        .unwrap();
    let empty = repo::get_entry(&mut conn, "de", "roster.empty")
        .await
        .unwrap()
        .unwrap();
    assert_eq!(title.value.as_deref(), Some("Dein Kader"));
    assert!(!title.is_stale);
    assert!(
        empty.is_stale,
        "an untouched stale value must stay flagged for review"
    );
    drop(conn);
    db.close().await;
}

#[tokio::test]
async fn every_imported_change_is_audited_with_the_value_it_replaced() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.de_editor, "de", "roster.title", "Kader").await;
    let mut req = import(
        "de",
        &[("roster.title", "Aufstellung"), ("roster.ok", "Okay")],
    );
    req.overwrite = true;
    i18n::import_messages(&ctx, &c.de_editor, &req)
        .await
        .unwrap();

    let history = |key: &str| EntryAuditQuery {
        locale: "de".into(),
        key: key.into(),
    };
    let title = i18n::entry_history(&ctx, &c.de_editor, &history("roster.title"))
        .await
        .unwrap();
    assert_eq!(title.len(), 2);
    let newest = title
        .iter()
        .find(|e| e.new_value.as_deref() == Some("Aufstellung"))
        .unwrap();
    assert_eq!(newest.old_value.as_deref(), Some("Kader"));
    let ok = i18n::entry_history(&ctx, &c.de_editor, &history("roster.ok"))
        .await
        .unwrap();
    assert_eq!(ok.len(), 1);
    assert_eq!(ok[0].old_value, None);
    db.close().await;
}

#[tokio::test]
async fn importing_needs_a_grant_for_that_locale_and_refuses_the_source() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;

    let err = i18n::import_messages(
        &ctx,
        &c.fr_editor,
        &import("de", &[("roster.title", "Kader")]),
    )
    .await
    .unwrap_err();
    assert!(matches!(err, AppError::Forbidden), "{err:?}");
    let err = i18n::import_messages(&ctx, &Subject::Anonymous, &import("de", &[]))
        .await
        .unwrap_err();
    assert!(matches!(err, AppError::Unauthorized), "{err:?}");
    let err = i18n::import_messages(
        &ctx,
        &c.super_admin,
        &import("en", &[("roster.title", "X")]),
    )
    .await
    .unwrap_err();
    assert!(matches!(err, AppError::BadRequest(_)), "{err:?}");
    assert_eq!(value(&ctx, "de", "roster.title").await, None);
    db.close().await;
}

#[tokio::test]
async fn the_todo_export_is_a_template_that_imports_back_as_nothing_until_translated() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.de_editor, "de", "roster.title", "Kader").await;
    save(&ctx, &c.de_editor, "de", "roster.empty", "Leer").await;
    let mut changed = catalog();
    changed[2].source_text = "Nothing here yet".into();
    i18n::sync_source_catalog(&ctx, &c.super_admin, &changed)
        .await
        .unwrap();

    let export = |filter: Option<&str>| ExportMessagesQuery {
        locale: "de".into(),
        namespace: None,
        filter: filter.map(str::to_owned),
    };
    let todo = i18n::export_messages(&ctx, &c.de_editor, &export(Some("todo")))
        .await
        .unwrap();
    let expected: BTreeMap<String, String> = [
        ("roster.count", "{count} operators"),
        ("roster.empty", "Nothing here yet"),
        ("roster.ok", "OK"),
    ]
    .into_iter()
    .map(|(k, v)| (k.to_owned(), v.to_owned()))
    .collect();
    assert_eq!(todo.entries, expected);
    assert_eq!(todo.source_hashes.len(), 3);
    assert_eq!(
        todo.source_hashes["roster.empty"],
        i18n::source_hash("Nothing here yet")
    );

    let all = i18n::export_messages(&ctx, &c.de_editor, &export(None))
        .await
        .unwrap();
    assert_eq!(all.entries.len(), 4);
    assert_eq!(all.entries["roster.title"], "Kader");
    assert_eq!(all.entries["roster.empty"], "Leer");
    assert_eq!(all.entries["roster.count"], "{count} operators");

    for file in [todo, all] {
        let report = i18n::import_messages(
            &ctx,
            &c.de_editor,
            &ImportMessagesRequest {
                entries: file.entries,
                source_hashes: file.source_hashes,
                ..import("de", &[])
            },
        )
        .await
        .unwrap();
        assert_eq!(report.added + report.updated, 0, "{report:?}");
    }
    db.close().await;
}

#[tokio::test]
async fn a_large_import_lands_in_one_call() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    let big: Vec<SourceEntry> = (0..3000)
        .map(|i| source(&format!("bulk.k{i:04}"), &format!("Item {i}"), &[]))
        .chain(catalog())
        .collect();
    i18n::sync_source_catalog(&ctx, &c.super_admin, &big)
        .await
        .unwrap();
    let entries: BTreeMap<String, String> = (0..3000)
        .map(|i| (format!("bulk.k{i:04}"), format!("Eintrag {i}")))
        .collect();

    let report = i18n::import_messages(
        &ctx,
        &c.de_editor,
        &ImportMessagesRequest {
            entries,
            ..import("de", &[])
        },
    )
    .await
    .unwrap();
    assert_eq!(report.added, 3000);
    let progress = i18n::locale_progress(&ctx, &c.de_editor).await.unwrap();
    let de = progress.iter().find(|p| p.locale == "de").unwrap();
    assert_eq!(de.translated, 3000);
    db.close().await;
}

#[tokio::test]
async fn a_key_whose_english_changed_since_the_export_is_refused() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    let export = i18n::export_messages(
        &ctx,
        &c.de_editor,
        &ExportMessagesQuery {
            locale: "de".into(),
            namespace: None,
            filter: Some("todo".into()),
        },
    )
    .await
    .unwrap();
    let mut changed = catalog();
    changed[1].source_text = "Your roster".into();
    i18n::sync_source_catalog(&ctx, &c.super_admin, &changed)
        .await
        .unwrap();

    let mut req = import("de", &[("roster.title", "Kader"), ("roster.empty", "Leer")]);
    req.source_hashes = export.source_hashes;
    let report = i18n::import_messages(&ctx, &c.de_editor, &req)
        .await
        .unwrap();

    assert_eq!(report.added, 1);
    assert_eq!(report.source_changed, vec!["roster.title".to_owned()]);
    assert_eq!(report.source_changed_count, 1);
    assert_eq!(value(&ctx, "de", "roster.title").await, None);
    assert_eq!(
        value(&ctx, "de", "roster.empty").await.as_deref(),
        Some("Leer")
    );
    db.close().await;
}

#[tokio::test]
async fn the_report_lists_are_capped_but_the_counts_are_not() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    let pairs: Vec<(String, String)> = (0..250)
        .map(|i| (format!("gone.k{i:03}"), "x".to_owned()))
        .collect();
    let refs: Vec<(&str, &str)> = pairs
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_str()))
        .collect();
    let report = i18n::import_messages(&ctx, &c.de_editor, &import("de", &refs))
        .await
        .unwrap();
    assert_eq!(report.unknown.len(), i18n::IMPORT_LIST_CAP);
    assert_eq!(report.unknown_count, 250);
    db.close().await;
}

#[tokio::test]
async fn the_bulk_writes_skip_rows_changed_after_the_plan_was_read() {
    let (ctx, db) = common::context().await;
    let c = cast(&ctx, &db).await;
    save(&ctx, &c.de_editor, "de", "roster.title", "Kader").await;
    save(&ctx, &c.de_editor, "de", "roster.empty", "Leer").await;
    let user = c.de_editor.user_id().unwrap();
    let s = |v: &[&str]| v.iter().map(|x| (*x).to_owned()).collect::<Vec<_>>();
    let mut conn = ctx.db.conn().await.unwrap();

    let updated = repo::update_messages_if_unchanged(
        &mut conn,
        "de",
        &s(&["roster.title", "roster.empty"]),
        &s(&["Kader", "Something else"]),
        &s(&["Aufstellung", "Nichts"]),
        &s(&["h1", "h2"]),
        &s(&["Roster", "Nothing here"]),
        user,
    )
    .await
    .unwrap();
    assert_eq!(updated, s(&["roster.title"]));

    let inserted = repo::insert_missing_messages(
        &mut conn,
        "de",
        &s(&["roster.empty", "roster.ok"]),
        &s(&["Leer!", "Okay"]),
        &s(&["h2", "h3"]),
        &s(&["Nothing here", "OK"]),
        user,
    )
    .await
    .unwrap();
    assert_eq!(inserted, s(&["roster.ok"]));
    drop(conn);
    assert_eq!(
        value(&ctx, "de", "roster.title").await.as_deref(),
        Some("Aufstellung")
    );
    assert_eq!(
        value(&ctx, "de", "roster.empty").await.as_deref(),
        Some("Leer")
    );
    assert_eq!(
        value(&ctx, "de", "roster.ok").await.as_deref(),
        Some("Okay")
    );
    db.close().await;
}
