#![allow(clippy::unwrap_used)]

mod common;

use std::collections::BTreeMap;
use std::sync::Arc;
use std::time::Instant;

use myrtle_app::AppContext;
use myrtle_app::AppError;
use myrtle_app::cache::CachedJson;
use myrtle_app::policy::Subject;
use myrtle_app::services::catalog::{operators, static_data};
use myrtle_app::services::i18n::game_text::{self, Shape, problems};
use myrtle_app::services::i18n::{
    self, ClearGameTextRequest, GameTextEntry, GameTextExportQuery, GameTextImportRequest,
    GameTextQuery, UpdateGameTextRequest, source_hash,
};
use myrtle_app::snapshots::Snapshot;
use myrtle_db::repos::i18n as repo;
use myrtle_gamedata::model::GameModel;
use myrtle_gamedata_raw::tables::enemy::Enemy;
use myrtle_gamedata_raw::tables::material::Item;
use myrtle_gamedata_raw::tables::operator::{
    EnrichedSkill, Operator, SkillStatic, Talent, TalentCandidate,
};
use myrtle_gamedata_raw::tables::sandbox_universe::SandboxUniverse;
use myrtle_gamedata_raw::tables::skill::{Skill, SkillLevel};
use myrtle_gamedata_raw::tables::stage::Stage;
use myrtle_gamedata_raw::tables::voice::Voice;
use myrtle_testkit::db::TestDb;
use myrtle_types::{Role, Server};
use serde_json::Value;

const SKILL_TEXT: &str = "ATK <@ba.vup>+{atk:0%}</>, \"quoted\"";
const TALENT_TEXT: &str = "When deployed, <$ba.stun>stuns</> for {duration} seconds";
const VOICE_TITLE: &str = "Greeting";
const VOICE_TEXT: &str = "Good morning, Doctor.";
const OTHER_VOICE_TEXT: &str = "Stay safe, Doctor.";

fn level(name: &str, description: &str) -> SkillLevel {
    SkillLevel {
        name: name.into(),
        description: description.into(),
        ..SkillLevel::default()
    }
}

fn model() -> GameModel {
    let mut gd = GameModel::default();
    let levels = vec![level("Tactical Chant", SKILL_TEXT); 2];
    gd.skills.insert(
        "skchr_amiya_1".into(),
        Skill {
            skill_id: "skchr_amiya_1".into(),
            levels: levels.clone(),
            ..Skill::default()
        },
    );
    gd.operators.insert(
        "char_002_amiya".into(),
        Operator {
            id: Some("char_002_amiya".into()),
            name: "Amiya".into(),
            appellation: "Amiya".into(),
            description: "Deals <@ba.kw>Arts damage</>".into(),
            item_usage: "The leader of Rhodes Island.".into(),
            talents: vec![Talent {
                candidates: vec![TalentCandidate {
                    name: Some("Emotional Absorption".into()),
                    description: Some(TALENT_TEXT.into()),
                    ..TalentCandidate::default()
                }],
            }],
            skills: vec![EnrichedSkill {
                skill_id: "skchr_amiya_1".into(),
                static_data: Some(SkillStatic {
                    levels,
                    skill_id: "skchr_amiya_1".into(),
                    ..SkillStatic::default()
                }),
                ..EnrichedSkill::default()
            }],
            ..Operator::default()
        },
    );
    gd.voices.char_words.insert(
        "char_002_amiya_1".into(),
        Voice {
            char_word_id: "char_002_amiya_1".into(),
            char_id: "char_002_amiya".into(),
            voice_title: VOICE_TITLE.into(),
            voice_text: VOICE_TEXT.into(),
            ..Voice::default()
        },
    );
    gd.voices.char_words.insert(
        "char_002_amiya_2".into(),
        Voice {
            char_word_id: "char_002_amiya_2".into(),
            char_id: "char_002_amiya".into(),
            voice_title: "Battle start".into(),
            voice_text: OTHER_VOICE_TEXT.into(),
            ..Voice::default()
        },
    );
    gd.materials.items.insert(
        "30012".into(),
        Item {
            item_id: "30012".into(),
            name: "Orirock Cube".into(),
            description: "A cube of <@it.lv>Orirock</>.".into(),
            usage: "Used for promotion.".into(),
            ..Item::default()
        },
    );
    gd.enemies.enemy_data.insert(
        "enemy_1007_slime".into(),
        Enemy {
            enemy_id: "enemy_1007_slime".into(),
            name: "Originium Slug".into(),
            description: "A common slug.".into(),
            ..Enemy::default()
        },
    );
    gd.stages.insert(
        "main_01-07".into(),
        Stage {
            stage_id: "main_01-07".into(),
            code: "1-7".into(),
            name: Some("Collapse".into()),
            ..Stage::default()
        },
    );
    gd
}

struct Cast {
    super_admin: Subject,
    fr_editor: Subject,
    fr_viewer: Subject,
}

async fn setup() -> (AppContext, TestDb, Cast) {
    let (ctx, db) = common::context().await;
    ctx.snapshots.install_shared(
        Server::EN,
        Arc::new(Snapshot::from_model(model(), SandboxUniverse::default())),
    );
    let mut conn = ctx.db.conn().await.unwrap();
    for (code, order) in [("fr", 10), ("de", 20)] {
        repo::upsert_locale(&mut conn, code, code, code, Some("en"), "en", true, order)
            .await
            .unwrap();
    }
    let root = db.user(1, Server::EN).await;
    let editor = db.user(2, Server::EN).await;
    let viewer = db.user(3, Server::EN).await;
    repo::grant_permission(&mut conn, "fr", editor, "edit", root)
        .await
        .unwrap();
    repo::grant_permission(&mut conn, "fr", viewer, "view", root)
        .await
        .unwrap();
    drop(conn);
    let cast = Cast {
        super_admin: common::user(&ctx, root, Role::SuperAdmin).await,
        fr_editor: common::user(&ctx, editor, Role::Translator).await,
        fr_viewer: common::user(&ctx, viewer, Role::Translator).await,
    };
    (ctx, db, cast)
}

async fn save(
    ctx: &AppContext,
    who: &Subject,
    locale: &str,
    english: &str,
    value: &str,
) -> Result<GameTextEntry, AppError> {
    i18n::update_game_text(
        ctx,
        who,
        &UpdateGameTextRequest {
            locale: locale.into(),
            source_hash: source_hash(english),
            value: value.into(),
        },
    )
    .await
}

async fn clear(ctx: &AppContext, who: &Subject, english: &str) {
    i18n::clear_game_text(
        ctx,
        who,
        &ClearGameTextRequest {
            locale: "fr".into(),
            source_hash: source_hash(english),
        },
    )
    .await
    .unwrap();
}

fn query(filter: &str) -> GameTextQuery {
    GameTextQuery {
        locale: "fr".into(),
        kind: None,
        filter: Some(filter.into()),
        search: None,
        limit: None,
        offset: None,
    }
}

async fn texts(ctx: &AppContext, who: &Subject, q: &GameTextQuery) -> Vec<String> {
    i18n::list_game_text(ctx, who, q)
        .await
        .unwrap()
        .entries
        .into_iter()
        .map(|e| e.source_text)
        .collect()
}

async fn audits(ctx: &AppContext, english: &str) -> Vec<(Option<String>, Option<String>)> {
    let key = format!("gamedata:{}", source_hash(english));
    let mut rows = repo::get_audit_log(&mut ctx.db.conn().await.unwrap(), &key, "fr")
        .await
        .unwrap();
    rows.sort_by_key(|r| r.id);
    rows.into_iter()
        .map(|r| (r.old_value, r.new_value))
        .collect()
}

async fn served(ctx: &AppContext, server: Server, lang: Option<&str>) -> CachedJson {
    let english = static_data::resource(ctx, server, "operators")
        .await
        .unwrap();
    game_text::localize(ctx, server, lang, Shape::Operators, english)
        .await
        .unwrap()
}

/// `body` with each translation put back to its English, as JSON text
fn unlocalized(body: &str, pairs: &[(&str, &str)]) -> String {
    let mut out = body.to_owned();
    for (english, value) in pairs {
        let quoted = |s: &str| serde_json::to_string(s).unwrap();
        out = out.replace(&quoted(value), &quoted(english));
    }
    out
}

fn manifest_flags(body: &str) -> BTreeMap<String, bool> {
    let manifest: Value = serde_json::from_str(body).unwrap();
    manifest["locales"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| {
            (
                l["code"].as_str().unwrap().to_owned(),
                l["game_text"].as_bool().unwrap(),
            )
        })
        .collect()
}

#[test]
fn a_translation_keeps_every_token_in_any_order_and_line_breaks_are_free() {
    let english = "Deals {atk:0%} <@ba.vup>Arts</> damage, <i>{-cost}</i>";
    assert!(
        problems(
            english,
            "<i>{-cost}</i>\nInflige <@ba.vup>{atk:0%}</> d'Arts"
        )
        .is_empty()
    );
    assert_eq!(
        problems(english, "Inflige <@ba.vup>Arts</> <i>{-cost}</i>"),
        ["missing token(s): {atk:0%}"]
    );
    assert_eq!(
        problems(
            english,
            "Inflige {atk:0%} <@ba.vup>Arts damage, <i>{-cost}</i>"
        ),
        ["missing token(s): </>"]
    );
    assert_eq!(
        problems(
            english,
            "Inflige {atk:0%} <@ba.vup>Arts</> <@ba.vup>x</>, <i>{-cost}</i>"
        ),
        ["token(s) not in the English text: <@ba.vup>, </>"]
    );
    assert_eq!(problems(english, "  \n "), ["the translation is empty"]);
    assert!(
        problems("HP < 50% and > 10%", "PV < 50% et > 10%").is_empty(),
        "a bare comparison is no tag"
    );
    assert_eq!(
        problems(
            "<color=#FF0000>Red</color> <size=30>big</size>",
            "<color=#FF0000>Rouge</color> grand"
        ),
        ["missing token(s): <size=30>, </size>"]
    );
}

#[tokio::test]
async fn identical_english_is_one_entry_and_the_list_filters_by_kind_status_and_name() {
    let (ctx, _db, cast) = setup().await;
    let all = i18n::list_game_text(&ctx, &cast.fr_viewer, &query("all"))
        .await
        .unwrap();
    let skill = all
        .entries
        .iter()
        .find(|e| e.source_text == SKILL_TEXT)
        .unwrap();
    assert_eq!(
        skill.uses, 2,
        "both levels of the skill, the operator's copy is not counted"
    );
    assert_eq!(skill.kinds, ["operator"]);
    assert_eq!(skill.examples[0].entity_id, "char_002_amiya");
    assert_eq!(skill.examples[0].entity_name, "Amiya");
    assert_eq!(skill.examples[1].field, "skill 1 · level 2 · description");
    assert_eq!(
        all.entries.first().unwrap().source_text,
        SKILL_TEXT,
        "most used first"
    );
    assert_eq!(all.total as usize, all.entries.len());
    assert_eq!(
        all.entries
            .iter()
            .filter(|e| e.source_text == "Tactical Chant")
            .count(),
        1
    );
    let voice = all
        .entries
        .iter()
        .find(|e| e.source_text == VOICE_TEXT)
        .unwrap();
    assert_eq!(voice.kinds, ["operator"]);
    assert!(
        voice
            .examples
            .iter()
            .any(|e| e.field == "voice · Greeting · text")
    );

    let items = GameTextQuery {
        kind: Some("item".into()),
        ..query("all")
    };
    let mut item_texts = texts(&ctx, &cast.fr_viewer, &items).await;
    item_texts.sort();
    assert_eq!(
        item_texts,
        [
            "A cube of <@it.lv>Orirock</>.",
            "Orirock Cube",
            "Used for promotion."
        ]
    );

    save(
        &ctx,
        &cast.fr_editor,
        "fr",
        "Orirock Cube",
        "Cube d'Orirock",
    )
    .await
    .unwrap();
    let todo = texts(&ctx, &cast.fr_viewer, &query("todo")).await;
    assert!(!todo.contains(&"Orirock Cube".to_owned()));
    assert_eq!(todo.len() + 1, all.entries.len());
    assert_eq!(
        texts(&ctx, &cast.fr_viewer, &query("translated")).await,
        ["Orirock Cube"]
    );

    let by_name = GameTextQuery {
        search: Some("ORIROCK cube".into()),
        ..query("all")
    };
    assert_eq!(texts(&ctx, &cast.fr_viewer, &by_name).await.len(), 3);
    let by_translation = GameTextQuery {
        search: Some("cube d'".into()),
        ..query("all")
    };
    assert_eq!(
        texts(&ctx, &cast.fr_viewer, &by_translation).await,
        ["Orirock Cube"]
    );
    let by_operator = GameTextQuery {
        search: Some("amiya".into()),
        ..query("all")
    };
    assert!(
        texts(&ctx, &cast.fr_viewer, &by_operator)
            .await
            .contains(&TALENT_TEXT.to_owned())
    );
    let page = GameTextQuery {
        limit: Some(2),
        offset: Some(1),
        ..query("all")
    };
    let page = i18n::list_game_text(&ctx, &cast.fr_viewer, &page)
        .await
        .unwrap();
    assert_eq!(page.total, all.total);
    assert_eq!(page.entries.len(), 2);
    assert_eq!(page.entries[0].source_text, all.entries[1].source_text);
}

#[tokio::test]
async fn export_then_import_reports_each_outcome() {
    let (ctx, _db, cast) = setup().await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya")
        .await
        .unwrap();
    save(&ctx, &cast.fr_editor, "fr", "Collapse", "Effondrement")
        .await
        .unwrap();

    let export = i18n::export_game_text(
        &ctx,
        &cast.fr_viewer,
        &GameTextExportQuery {
            locale: "fr".into(),
            filter: Some("translated".into()),
        },
    )
    .await
    .unwrap();
    assert_eq!(export.entries.len(), 2);
    let collapse = &export.entries[&source_hash("Collapse")];
    assert_eq!(collapse.source, "Collapse");
    assert_eq!(collapse.value.as_deref(), Some("Effondrement"));
    let todo = i18n::export_game_text(
        &ctx,
        &cast.fr_viewer,
        &GameTextExportQuery {
            locale: "fr".into(),
            filter: Some("todo".into()),
        },
    )
    .await
    .unwrap();
    assert!(todo.entries.values().all(|e| e.value.is_none()));
    assert!(todo.entries.contains_key(&source_hash(SKILL_TEXT)));

    let entries: BTreeMap<String, String> = [
        (source_hash("Amiya"), "Amiya"),
        (source_hash("Collapse"), "Écroulement"),
        (source_hash("Orirock Cube"), "Cube d'Orirock"),
        (source_hash(SKILL_TEXT), "ATQ +{atk:0%}"),
        ("0123456789abcdef".to_owned(), "?"),
    ]
    .into_iter()
    .map(|(k, v)| (k, v.to_owned()))
    .collect();
    let checked = i18n::import_game_text(
        &ctx,
        &cast.fr_editor,
        &GameTextImportRequest {
            locale: "fr".into(),
            entries: entries.clone(),
            overwrite: None,
            dry_run: Some(true),
        },
    )
    .await
    .unwrap();
    assert_eq!(
        (
            checked.added,
            checked.updated,
            checked.kept,
            checked.skipped
        ),
        (1, 0, 1, 1),
        "a differing translation is skipped unless overwriting: {checked:?}"
    );
    assert_eq!(
        audits(&ctx, "Collapse").await.len(),
        1,
        "a dry run writes nothing"
    );
    assert_eq!(
        texts(&ctx, &cast.fr_viewer, &query("translated"))
            .await
            .len(),
        2
    );

    let report = i18n::import_game_text(
        &ctx,
        &cast.fr_editor,
        &GameTextImportRequest {
            locale: "fr".into(),
            entries,
            overwrite: Some(true),
            dry_run: None,
        },
    )
    .await
    .unwrap();
    assert_eq!(
        (report.added, report.updated, report.kept, report.skipped),
        (1, 1, 1, 0),
        "{report:?}"
    );
    assert_eq!(report.unknown, ["0123456789abcdef"]);
    assert_eq!(report.invalid.len(), 1);
    assert_eq!(report.invalid[0].source_hash, source_hash(SKILL_TEXT));
    assert_eq!(report.invalid[0].error, "missing token(s): <@ba.vup>, </>");
    assert_eq!(
        audits(&ctx, "Collapse").await,
        [
            (None, Some("Effondrement".into())),
            (Some("Effondrement".into()), Some("Écroulement".into()))
        ]
    );
    assert_eq!(
        audits(&ctx, "Amiya").await.len(),
        1,
        "a kept value is not rewritten"
    );
    let translated = texts(&ctx, &cast.fr_viewer, &query("translated")).await;
    assert_eq!(translated.len(), 3);
}

#[tokio::test]
async fn only_a_locale_editor_writes_and_every_change_is_audited() {
    let (ctx, _db, cast) = setup().await;
    let saved = save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya (fr)")
        .await
        .unwrap();
    assert_eq!(saved.value.as_deref(), Some("Amiya (fr)"));
    assert!(saved.updated_at.is_some());
    assert!(matches!(
        save(&ctx, &cast.fr_editor, "de", "Amiya", "Amiya (de)").await,
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        save(&ctx, &cast.fr_viewer, "fr", "Amiya", "Amiya (vu)").await,
        Err(AppError::Forbidden)
    ));
    assert!(matches!(
        save(&ctx, &cast.super_admin, "en", "Amiya", "Amiya!").await,
        Err(AppError::BadRequest(_))
    ));
    assert!(matches!(
        save(&ctx, &cast.fr_editor, "fr", "Not in the game", "x").await,
        Err(AppError::NotFound(_))
    ));
    assert!(matches!(
        save(&ctx, &cast.fr_editor, "fr", SKILL_TEXT, "ATQ +{atk:0%}").await,
        Err(AppError::Validation(_))
    ));
    assert!(matches!(
        i18n::list_game_text(
            &ctx,
            &cast.fr_viewer,
            &GameTextQuery {
                locale: "en".into(),
                ..query("all")
            }
        )
        .await,
        Err(AppError::BadRequest(_))
    ));

    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya (fr)")
        .await
        .unwrap();
    clear(&ctx, &cast.fr_editor, "Amiya").await;
    clear(&ctx, &cast.fr_editor, "Amiya").await;
    assert_eq!(
        audits(&ctx, "Amiya").await,
        [
            (None, Some("Amiya (fr)".into())),
            (Some("Amiya (fr)".into()), None)
        ],
        "a resave of the same text and a clear of nothing write no row"
    );
    assert!(matches!(
        i18n::clear_game_text(
            &ctx,
            &cast.fr_viewer,
            &ClearGameTextRequest {
                locale: "fr".into(),
                source_hash: source_hash("Amiya"),
            },
        )
        .await,
        Err(AppError::Forbidden)
    ));
}

#[tokio::test]
async fn lang_serves_translations_only_where_effective_and_never_leaks_into_english() {
    let (ctx, _db, cast) = setup().await;
    let english = served(&ctx, Server::EN, None).await;
    assert_eq!(
        served(&ctx, Server::EN, Some("fr")).await,
        english,
        "no rows yet"
    );

    let pairs = [
        ("Amiya", "Amiya-fr"),
        (SKILL_TEXT, "ATQ <@ba.vup>+{atk:0%}</>, « cité » \"x\"\nfin"),
        (VOICE_TITLE, "Bonjour"),
        (VOICE_TEXT, "Bonjour, Docteur."),
    ];
    for (en, fr) in pairs {
        save(&ctx, &cast.fr_editor, "fr", en, fr).await.unwrap();
    }
    let fr = served(&ctx, Server::EN, Some("fr")).await;
    assert!(fr.body.contains("\"name\":\"Amiya-fr\""));
    assert!(
        fr.body.contains("\"appellation\":\"Amiya\""),
        "not a translated field"
    );
    assert_eq!(
        fr.body.matches("« cité »").count(),
        2,
        "both levels of the embedded skill"
    );
    assert_eq!(unlocalized(&fr.body, &pairs), *english.body);
    assert_ne!(fr.etag, english.etag);

    let voices = CachedJson::new(
        serde_json::to_string(&operators::voices(&ctx, Server::EN, "char_002_amiya").unwrap())
            .unwrap(),
    );
    let fr_voices = game_text::localize(
        &ctx,
        Server::EN,
        Some("fr"),
        Shape::VoiceDetail,
        voices.clone(),
    )
    .await
    .unwrap();
    assert!(fr_voices.body.contains("\"voiceTitle\":\"Bonjour\""));
    assert!(
        fr_voices
            .body
            .contains("\"voiceText\":\"Bonjour, Docteur.\"")
    );
    assert!(
        fr_voices.body.contains(OTHER_VOICE_TEXT),
        "an untranslated line stays English"
    );
    assert_eq!(unlocalized(&fr_voices.body, &pairs), *voices.body);
    let table = CachedJson::new(
        serde_json::to_string(&ctx.snapshots.require(Server::EN).unwrap().model.voices).unwrap(),
    );
    let fr_table = game_text::localize(&ctx, Server::EN, Some("fr"), Shape::Voices, table.clone())
        .await
        .unwrap();
    assert_eq!(fr_table.body.matches("Bonjour, Docteur.").count(), 1);
    assert_eq!(unlocalized(&fr_table.body, &pairs), *table.body);
    let plain = game_text::localize(&ctx, Server::EN, None, Shape::VoiceDetail, voices.clone())
        .await
        .unwrap();
    assert!(Arc::ptr_eq(&plain.body, &voices.body));

    let de = served(&ctx, Server::EN, Some("de")).await;
    assert_eq!(de, english);
    assert!(
        Arc::ptr_eq(&de.body, &english.body),
        "the English cache entry itself"
    );
    let en = served(&ctx, Server::EN, Some("en")).await;
    assert!(Arc::ptr_eq(&en.body, &english.body));
    let cn_body = CachedJson::new(english.body.to_string());
    let cn = game_text::localize(
        &ctx,
        Server::CN,
        Some("fr"),
        Shape::Operators,
        cn_body.clone(),
    )
    .await
    .unwrap();
    assert!(
        Arc::ptr_eq(&cn.body, &cn_body.body),
        "fr translates the en data server only"
    );

    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-fr2")
        .await
        .unwrap();
    let again = served(&ctx, Server::EN, Some("fr")).await;
    assert!(
        again.body.contains("\"name\":\"Amiya-fr2\""),
        "a save shows at once"
    );
    assert_ne!(again.etag, fr.etag);
    let after = served(&ctx, Server::EN, None).await;
    assert!(!after.body.contains("Amiya-fr"));
    assert!(Arc::ptr_eq(&after.body, &english.body));

    let detail = operators::detail(&ctx, Server::EN, "char_002_amiya")
        .await
        .unwrap();
    let detail = game_text::localize(&ctx, Server::EN, Some("fr"), Shape::OperatorDetail, detail)
        .await
        .unwrap();
    let detail: Value = serde_json::from_str(&detail.body).unwrap();
    assert_eq!(detail["name"], "Amiya-fr2");
    assert_eq!(detail["server"], "en");
    let index = operators::index(&ctx, Server::EN).await.unwrap();
    let index = game_text::localize(&ctx, Server::EN, Some("fr"), Shape::OperatorIndex, index)
        .await
        .unwrap();
    assert!(index.body.contains("\"name\":\"Amiya-fr2\""));

    save(&ctx, &cast.fr_editor, "fr", "Collapse", "Effondrement")
        .await
        .unwrap();
    save(
        &ctx,
        &cast.fr_editor,
        "fr",
        "Originium Slug",
        "Limace d'Originium",
    )
    .await
    .unwrap();
    let enemy = static_data::enemy_detail(&ctx, Server::EN, "enemy_1007_slime")
        .await
        .unwrap();
    let enemy = game_text::localize(&ctx, Server::EN, Some("fr"), Shape::EnemyDetail, enemy)
        .await
        .unwrap();
    assert!(enemy.body.contains("Limace d'Originium"));
    let stages = static_data::resource(&ctx, Server::EN, "stages")
        .await
        .unwrap();
    let stages = game_text::localize(&ctx, Server::EN, Some("fr"), Shape::Stages, stages)
        .await
        .unwrap();
    assert!(stages.body.contains("\"name\":\"Effondrement\""));
}

#[tokio::test]
async fn the_manifest_flags_game_text_for_a_translated_non_source_locale() {
    let (ctx, _db, cast) = setup().await;
    let before = manifest_flags(&i18n::manifest(&ctx).await.unwrap().body);
    assert_eq!(before.values().filter(|f| **f).count(), 0, "{before:?}");
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya")
        .await
        .unwrap();
    let after = manifest_flags(&i18n::manifest(&ctx).await.unwrap().body);
    assert!(after["fr"]);
    assert!(!after["de"]);
    assert!(!after["en"]);
    clear(&ctx, &cast.fr_editor, "Amiya").await;
    let cleared = manifest_flags(&i18n::manifest(&ctx).await.unwrap().body);
    assert!(!cleared["fr"]);
}

#[tokio::test]
async fn progress_counts_translated_and_orphaned_rows() {
    let (ctx, _db, cast) = setup().await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya")
        .await
        .unwrap();
    repo::upsert_game_text(
        &mut ctx.db.conn().await.unwrap(),
        "fr",
        &source_hash("Reworded since"),
        "Reworded since",
        "Reformulé",
        myrtle_types::UserId(uuid::Uuid::nil()),
    )
    .await
    .unwrap();
    let progress = i18n::game_text_progress(&ctx, &cast.fr_viewer)
        .await
        .unwrap();
    let fr = progress.iter().find(|p| p.locale == "fr").unwrap();
    let total = i18n::list_game_text(&ctx, &cast.fr_viewer, &query("all"))
        .await
        .unwrap()
        .total;
    assert_eq!((fr.total, fr.translated, fr.unused), (total, 1, 1));
    assert!(progress.iter().all(|p| p.locale != "en"));
}

// The same cases, word for word, as the `it.each` table in
// frontend/src/components/admin/sections/Translations/gameText.test.ts
#[test]
fn tokens_match_the_renderer_and_the_frontend() {
    assert_eq!(
        game_text::tokens("<u>a</u> <U>b</U> A<break>B <BREAK> <I>c</I>"),
        [
            "<u>", "</u>", "<U>", "</U>", "<break>", "<BREAK>", "<I>", "</I>"
        ]
    );
    assert_eq!(
        game_text::tokens("<color #f00>a</color> <size 20>b</size> <COLOR=#F00>"),
        [
            "<color #f00>",
            "</color>",
            "<size 20>",
            "</size>",
            "<COLOR=#F00>"
        ]
    );
    assert!(
        game_text::tokens("<@ba.>x <@>y <$a.b c> <breaks> <colour=#f00> </break> <b >").is_empty()
    );
    assert_eq!(
        game_text::tokens("<color>a</color> <COLOR=#fff>"),
        ["<color>", "</color>", "<COLOR=#fff>"]
    );
    let cases: [(&str, &str, &[&str]); 7] = [
        ("A<break>B", "AB", &["missing token(s): <break>"]),
        (
            "Hit",
            "<COLOR=#f00>Frappe</color>",
            &["token(s) not in the English text: <COLOR=#f00>, </color>"],
        ),
        ("<u>Note</u>", "Note", &["missing token(s): <u>, </u>"]),
        ("<size 20>Big</size>", "<SIZE 20>Grand</SIZE>", &[]),
        (
            "<color #fff>a</color>",
            "<color=#fff>a</color>",
            &[
                "missing token(s): <color #fff>",
                "token(s) not in the English text: <color=#fff>",
            ],
        ),
        ("Deploy <Roadblock>", "Déployer <Barrage>", &[]),
        ("x", "\u{FEFF} \u{200B}", &["the translation is empty"]),
    ];
    for (source, value, want) in cases {
        assert_eq!(problems(source, value), want, "{source} -> {value}");
    }
    assert!(problems("<color=#f00>Red</color>", "<COLOR=#F00>Rouge</Color>").is_empty());
    assert_eq!(
        problems("<@ba.vup>x</>", "<@BA.VUP>x</>"),
        [
            "missing token(s): <@ba.vup>",
            "token(s) not in the English text: <@BA.VUP>"
        ],
        "a style name is looked up as written"
    );
    assert!(game_text::is_blank(
        "\u{FEFF}\u{200B}\u{200C}\u{200D}\u{2060}\u{85}\u{A0}\u{3000} \t\n"
    ));
    assert!(!game_text::is_blank("\u{200B}x"));
}

#[tokio::test]
async fn a_value_with_quotes_backslashes_breaks_and_a_script_tag_round_trips_as_json() {
    let (ctx, _db, cast) = setup().await;
    let value = "Am\"i\\ya\nline </script><script>alert(1)</script>";
    save(&ctx, &cast.fr_editor, "fr", "Amiya", value)
        .await
        .unwrap();
    let fr = served(&ctx, Server::EN, Some("fr")).await;
    let parsed: Value = serde_json::from_str(&fr.body).unwrap();
    assert_eq!(parsed["char_002_amiya"]["name"], value);
    assert_eq!(parsed["char_002_amiya"]["appellation"], "Amiya");
}

#[tokio::test]
async fn a_body_with_nothing_to_replace_is_the_english_body_itself() {
    let (ctx, _db, cast) = setup().await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-fr")
        .await
        .unwrap();
    let materials = static_data::resource(&ctx, Server::EN, "materials")
        .await
        .unwrap();
    let fr = game_text::localize(
        &ctx,
        Server::EN,
        Some("fr"),
        Shape::Materials,
        materials.clone(),
    )
    .await
    .unwrap();
    assert!(
        Arc::ptr_eq(&fr.body, &materials.body),
        "no copy of the table"
    );
    assert_ne!(fr.etag, materials.etag, "the localized ETag is kept");
}

#[tokio::test]
async fn a_reload_drops_the_localized_bodies_and_stale_versions_do_not_pile_up() {
    let (ctx, _db, cast) = setup().await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-fr")
        .await
        .unwrap();
    let first = served(&ctx, Server::EN, Some("fr")).await;
    assert!(Arc::ptr_eq(
        &served(&ctx, Server::EN, Some("fr")).await.body,
        &first.body
    ));
    ctx.cache.drop_shared("static:en:"); // what `reload_if_changed` drops
    let rebuilt = served(&ctx, Server::EN, Some("fr")).await;
    assert!(
        !Arc::ptr_eq(&rebuilt.body, &first.body),
        "dropped with the English"
    );
    assert_eq!(rebuilt.body, first.body);

    let held = ctx.cache.shared_len();
    repo::upsert_game_text(
        &mut ctx.db.conn().await.unwrap(),
        "fr",
        &source_hash("Amiya"),
        "Amiya",
        "Amiya-elsewhere",
        myrtle_types::UserId(uuid::Uuid::nil()),
    )
    .await
    .unwrap();
    ctx.cache.drop_shared("i18n:game_text:state:"); // another process's write, once the state expires
    let moved = served(&ctx, Server::EN, Some("fr")).await;
    assert!(moved.body.contains("Amiya-elsewhere"));
    assert_eq!(ctx.cache.shared_len(), held, "the old version's body went");

    let cache = myrtle_app::cache::Cache::memory();
    let short = std::time::Duration::from_millis(1);
    cache
        .shared("a", short, || async { Ok("1".to_owned()) })
        .await
        .unwrap();
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    cache
        .shared("b", static_data::TTL, || async { Ok("2".to_owned()) })
        .await
        .unwrap();
    assert_eq!(
        cache.shared_len(),
        1,
        "an expired key nobody asks for again"
    );
}

#[tokio::test]
async fn a_state_read_racing_a_write_never_hides_it() {
    let (ctx, _db, cast) = setup().await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-1")
        .await
        .unwrap();
    assert!(
        served(&ctx, Server::EN, Some("fr"))
            .await
            .body
            .contains("Amiya-1")
    );
    let before: Vec<Value> = repo::game_text_state(&mut ctx.db.conn().await.unwrap())
        .await
        .unwrap()
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "code": r.code, "gamedata_server": r.gamedata_server, "is_source": r.is_source,
                "enabled": r.enabled, "rows": r.rows, "version": r.version,
            })
        })
        .collect();
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-2")
        .await
        .unwrap();
    // a reader that queried before the commit and stores after the write's invalidation
    ctx.cache
        .set_json(
            "i18n:game_text:state",
            &before,
            std::time::Duration::from_secs(30),
        )
        .await;
    let after = served(&ctx, Server::EN, Some("fr")).await;
    assert!(after.body.contains("Amiya-2"), "the write shows at once");
}

#[tokio::test]
async fn game_text_is_refused_for_a_locale_with_its_own_game_server() {
    let (ctx, _db, cast) = setup().await;
    let mut conn = ctx.db.conn().await.unwrap();
    repo::upsert_locale(&mut conn, "ja", "ja", "ja", Some("en"), "jp", true, 30)
        .await
        .unwrap();
    repo::upsert_game_text(
        &mut conn,
        "ja",
        &source_hash("Amiya"),
        "Amiya",
        "アーミヤ",
        myrtle_types::UserId(uuid::Uuid::nil()),
    )
    .await
    .unwrap();
    drop(conn);
    let refused = save(&ctx, &cast.super_admin, "ja", "Amiya", "アーミヤ").await;
    let Err(AppError::BadRequest(message)) = refused else {
        panic!("{refused:?}");
    };
    assert_eq!(
        message,
        "ja reads game text from the jp game server, which has its own official translation"
    );
    let progress = i18n::game_text_progress(&ctx, &cast.super_admin)
        .await
        .unwrap();
    let listed: Vec<&str> = progress.iter().map(|p| p.locale.as_str()).collect();
    assert_eq!(listed, ["fr", "de"]);
    let flags = manifest_flags(&i18n::manifest(&ctx).await.unwrap().body);
    assert!(!flags["ja"]);
    let jp = CachedJson::new("{}".to_owned());
    let served = game_text::localize(&ctx, Server::JP, Some("ja"), Shape::Operators, jp.clone())
        .await
        .unwrap();
    assert!(Arc::ptr_eq(&served.body, &jp.body));
}

#[tokio::test]
async fn a_disabled_locale_is_never_served() {
    let (ctx, _db, cast) = setup().await;
    let english = served(&ctx, Server::EN, None).await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-fr")
        .await
        .unwrap();
    assert!(
        served(&ctx, Server::EN, Some("fr"))
            .await
            .body
            .contains("Amiya-fr")
    );
    i18n::upsert_locale(
        &ctx,
        &cast.super_admin,
        &i18n::UpsertLocaleRequest {
            code: "fr".into(),
            english_name: "fr".into(),
            native_name: "fr".into(),
            fallback_locale: Some("en".into()),
            gamedata_server: "en".into(),
            enabled: false,
            sort_order: Some(10),
        },
    )
    .await
    .unwrap();
    let off = served(&ctx, Server::EN, Some("fr")).await;
    assert!(Arc::ptr_eq(&off.body, &english.body));
}

#[tokio::test]
async fn progress_leaves_out_a_locale_whose_game_data_is_not_loaded() {
    let (ctx, db) = common::context().await;
    let mut conn = ctx.db.conn().await.unwrap();
    repo::upsert_locale(&mut conn, "fr", "fr", "fr", Some("en"), "en", true, 10)
        .await
        .unwrap();
    repo::upsert_game_text(
        &mut conn,
        "fr",
        &source_hash("Amiya"),
        "Amiya",
        "Amiya",
        myrtle_types::UserId(uuid::Uuid::nil()),
    )
    .await
    .unwrap();
    drop(conn);
    let root = db.user(1, Server::EN).await;
    let admin = common::user(&ctx, root, Role::SuperAdmin).await;
    let progress = i18n::game_text_progress(&ctx, &admin).await.unwrap();
    assert!(progress.is_empty(), "{progress:?}");
}

#[tokio::test]
async fn a_save_leaves_the_interface_catalogs_cached() {
    let (ctx, _db, cast) = setup().await;
    let ui = "i18n:catalog:fr:common:abc";
    ctx.cache
        .set(ui, "{}", std::time::Duration::from_secs(60))
        .await;
    save(&ctx, &cast.fr_editor, "fr", "Amiya", "Amiya-fr")
        .await
        .unwrap();
    assert_eq!(ctx.cache.get(ui).await.as_deref(), Some("{}"));
}

/// The real EN tables: catalog size, build times, and a full translation that rewrites every
/// shape byte for byte. `cargo test -p myrtle-app --test i18n_game_text -- --ignored --nocapture`
#[tokio::test]
#[ignore = "builds the catalog of the real EN game data"]
async fn real_en_catalog_and_overlay() {
    let Some((ctx, db, _snapshot)) = common::context_with_data().await else {
        eprintln!("no EN game data under assets/output/en");
        return;
    };
    let mut conn = ctx.db.conn().await.unwrap();
    repo::upsert_locale(&mut conn, "fr", "fr", "fr", Some("en"), "en", true, 10)
        .await
        .unwrap();
    let root = db.user(1, Server::EN).await;
    drop(conn);
    let admin = common::user(&ctx, root, Role::SuperAdmin).await;

    let started = Instant::now();
    let catalog = game_text::catalog(&ctx, Server::EN).await.unwrap();
    let built = started.elapsed();
    let bytes: usize = catalog.entries.iter().map(|e| e.text.len()).sum();
    println!(
        "catalog: {} unique strings, {} uses, {} KiB of English, built in {built:?}",
        catalog.len(),
        catalog.total_uses(),
        bytes / 1024
    );
    for kind in game_text::KINDS {
        let of_kind: Vec<_> = catalog
            .entries
            .iter()
            .filter(|e| e.kinds.contains(&kind))
            .collect();
        let uses: u64 = of_kind.iter().map(|e| u64::from(e.uses)).sum();
        println!("  {kind}: {} strings, {uses} uses", of_kind.len());
    }
    let mut labels: BTreeMap<String, usize> = BTreeMap::new();
    for example in catalog.entries.iter().flat_map(|e| &e.examples) {
        let generic: String = example
            .field
            .chars()
            .map(|c| if c.is_ascii_digit() { '#' } else { c })
            .collect();
        *labels
            .entry(format!("{} {generic}", example.kind))
            .or_default() += 1;
    }
    for (label, n) in &labels {
        println!("    {label}: {n} examples");
    }

    let entries: BTreeMap<String, String> = catalog
        .entries
        .iter()
        .map(|e| (e.hash.clone(), format!("{} [fr]", e.text)))
        .collect();
    let started = Instant::now();
    let report = i18n::import_game_text(
        &ctx,
        &admin,
        &GameTextImportRequest {
            locale: "fr".into(),
            entries,
            overwrite: Some(true),
            dry_run: None,
        },
    )
    .await
    .unwrap();
    println!(
        "import of every string: {:?} in {:?}",
        (report.added, report.invalid.len()),
        started.elapsed()
    );
    assert_eq!(report.added as usize, catalog.len());

    let shapes = [
        ("operators", Shape::Operators),
        ("skills", Shape::Skills),
        ("modules", Shape::Modules),
        ("materials", Shape::Materials),
        ("stages", Shape::Stages),
        ("zones", Shape::Zones),
        ("enemies", Shape::Enemies),
        ("handbook", Shape::Handbook),
        ("voices", Shape::Voices),
    ];
    let mut bodies: Vec<(&str, Shape, CachedJson)> = Vec::new();
    for (name, shape) in shapes {
        bodies.push((
            name,
            shape,
            static_data::resource(&ctx, Server::EN, name).await.unwrap(),
        ));
    }
    bodies.push((
        "operators/index",
        Shape::OperatorIndex,
        operators::index(&ctx, Server::EN).await.unwrap(),
    ));
    bodies.push((
        "operators/roster",
        Shape::OperatorRoster,
        operators::roster(&ctx, Server::EN).await.unwrap(),
    ));
    bodies.push((
        "operators/char_002_amiya",
        Shape::OperatorDetail,
        operators::detail(&ctx, Server::EN, "char_002_amiya")
            .await
            .unwrap(),
    ));
    bodies.push((
        "voices/char_002_amiya",
        Shape::VoiceDetail,
        CachedJson::new(
            serde_json::to_string(&operators::voices(&ctx, Server::EN, "char_002_amiya").unwrap())
                .unwrap(),
        ),
    ));
    bodies.push((
        "enemies/enemy_1007_slime",
        Shape::EnemyDetail,
        static_data::enemy_detail(&ctx, Server::EN, "enemy_1007_slime")
            .await
            .unwrap(),
    ));
    bodies.push((
        "stages/main_01-07/detail",
        Shape::StageDetail,
        static_data::stage_detail(&ctx, Server::EN, "main_01-07")
            .await
            .unwrap(),
    ));
    let views: Vec<(Shape, &str)> = bodies
        .iter()
        .map(|(_, shape, b)| (*shape, &*b.body))
        .collect();
    // EN ships neither (module talent candidates carry only `UpgradeDescription`, enemies only
    // `AbilityList`); the day it does, this fails and the exemption goes
    let absent_in_en = [
        "operator modules.*.data.phases.*.parts.*.addOrOverrideTalentDataBundle.candidates.*.description",
        "enemy ability",
    ];
    let missed = game_text::unmatched_fields(&views).unwrap();
    assert_eq!(missed, absent_in_en, "fields no served string sits under");
    for (name, shape, english) in bodies {
        let started = Instant::now();
        let fr = game_text::localize(&ctx, Server::EN, Some("fr"), shape, english.clone())
            .await
            .unwrap();
        let took = started.elapsed();
        let replaced = fr.body.matches(" [fr]").count();
        println!(
            "  {name}: {replaced} strings replaced, {} KiB, built in {took:?}",
            english.body.len() / 1024
        );
        assert!(replaced > 0, "{name}");
        assert_eq!(fr.body.replace(" [fr]", ""), *english.body, "{name}");
    }
}
