#![allow(clippy::unwrap_used)]

mod common;

use std::collections::{BTreeMap, HashSet};

use myrtle_app::Subject;
use myrtle_app::services::leaderboard::distribution::{
    self, CrisisBand, CrisisLadder, CrisisSeason, GradeCount, RoguelikeCaller,
};
use myrtle_app::services::leaderboard::jobs;
use myrtle_db::Conn;
use myrtle_db::repos::progress::{MedalRow, RoguelikeRow};
use myrtle_db::repos::stats::{MedalBandRow, RoguelikeGradeRow};
use myrtle_gamedata_raw::tables::medal::{LadderRung, ScoreLadder};
use myrtle_gamedata_raw::tables::roguelike::{
    RoguelikeEnding, RoguelikeGameData, RoguelikeThemeGameData, SpecialEnding,
};
use myrtle_types::{Role, Server, UserId};
use serde_json::{Value, json};

fn grade_row(theme: &str, ending: &str, grade: i16, users: i64) -> RoguelikeGradeRow {
    RoguelikeGradeRow {
        theme_id: theme.into(),
        ending_id: ending.into(),
        grade,
        users,
    }
}

fn counts(pairs: &[(i16, i64)]) -> Vec<GradeCount> {
    pairs
        .iter()
        .map(|&(grade, users)| GradeCount { grade, users })
        .collect()
}

fn theme_data() -> RoguelikeGameData {
    let ending = |id: &str, name: &str| RoguelikeEnding {
        id: id.into(),
        name: name.into(),
    };
    let mut data = RoguelikeGameData::default();
    data.themes.insert(
        "rogue_3".into(),
        RoguelikeThemeGameData {
            theme_name: "Mountains".into(),
            max_difficulty_grade: 15,
            endings: vec![
                ending("e1", "One"),
                ending("e2", "Two"),
                ending("e_c", "Challenge"),
            ],
            special_endings: vec![SpecialEnding {
                id: "e_c".into(),
                name: "Challenge".into(),
                mode_name: None,
            }],
            ..RoguelikeThemeGameData::default()
        },
    );
    data
}

#[test]
fn roguelike_themes_split_the_population_into_grades_and_the_no_clear_rest() {
    let populations = BTreeMap::from([("rogue_3".to_owned(), 10), ("rogue_9".to_owned(), 4)]);
    let rows = [
        grade_row("rogue_3", "", 0, 2),
        grade_row("rogue_3", "", 15, 3),
        grade_row("rogue_3", "e2", 15, 3),
        grade_row("rogue_3", "e1", 4, 1),
        grade_row("rogue_3", "e1", 0, 4),
        grade_row("rogue_3", "e_new", 1, 1),
        grade_row("rogue_9", "x", 2, 1),
        grade_row("rogue_9", "", 2, 1),
    ];
    let data = theme_data();
    let themes = distribution::roguelike_themes(&populations, &rows, Some(&data));

    let mountains = &themes[0];
    assert_eq!(
        (mountains.theme_name.as_deref(), mountains.max_grade),
        (Some("Mountains"), Some(15))
    );
    assert_eq!(mountains.any_ending, counts(&[(0, 2), (15, 3)]));
    assert_eq!(mountains.no_clear, 5);
    let total: i64 = mountains.any_ending.iter().map(|c| c.users).sum();
    assert_eq!(total + mountains.no_clear, mountains.population);
    let endings: Vec<(&str, Option<&str>, i64)> = mountains
        .endings
        .iter()
        .map(|e| (e.ending_id.as_str(), e.name.as_deref(), e.cleared))
        .collect();
    assert_eq!(
        endings,
        [
            ("e1", Some("One"), 5),
            ("e2", Some("Two"), 3),
            ("e_new", None, 1)
        ],
        "game data order, the unclearable special ending left out, an unknown ending kept"
    );
    assert_eq!(mountains.endings[0].grades, counts(&[(0, 4), (4, 1)]));

    let unknown = &themes[1];
    assert_eq!(
        (unknown.theme_name.as_deref(), unknown.max_grade),
        (None, None)
    );
    assert_eq!((unknown.population, unknown.no_clear), (4, 3));
}

#[test]
fn ending_lists_keep_cleared_specials_and_every_regular_ending() {
    let ending = |id: &str| RoguelikeEnding {
        id: id.into(),
        name: id.into(),
    };
    let special = |id: &str| SpecialEnding {
        id: id.into(),
        name: id.into(),
        mode_name: None,
    };
    let mut data = RoguelikeGameData::default();
    data.themes.insert(
        "rogue_3".into(),
        RoguelikeThemeGameData {
            endings: [
                "regular_cleared",
                "regular_empty",
                "special_cleared",
                "special_empty",
            ]
            .map(ending)
            .to_vec(),
            special_endings: vec![special("special_cleared"), special("special_empty")],
            ..RoguelikeThemeGameData::default()
        },
    );
    let populations = BTreeMap::from([("rogue_3".to_owned(), 5)]);
    let rows = [
        grade_row("rogue_3", "", 3, 2),
        grade_row("rogue_3", "regular_cleared", 3, 2),
        grade_row("rogue_3", "special_cleared", 1, 1),
    ];
    let themes = distribution::roguelike_themes(&populations, &rows, Some(&data));
    let endings: Vec<(&str, i64)> = themes[0]
        .endings
        .iter()
        .map(|e| (e.ending_id.as_str(), e.cleared))
        .collect();
    assert_eq!(
        endings,
        [
            ("regular_cleared", 2),
            ("regular_empty", 0),
            ("special_cleared", 1)
        ]
    );
}

#[tokio::test]
async fn a_second_medal_band_refresh_the_same_day_is_skipped_unless_forced() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    {
        let user = db.user(8761, Server::EN).await;
        let mut conn = ctx.db.conn().await.unwrap();
        share(&mut conn, user, true).await;
        medal(&mut conn, user, "medal_activity_4crisisv2_02", 1).await;
    }
    assert!(
        jobs::refresh_medal_bands(&ctx, false)
            .await
            .unwrap()
            .contains("medal band rows")
    );
    assert_eq!(
        jobs::refresh_medal_bands(&ctx, false).await.unwrap(),
        "medal bands already refreshed today"
    );
    assert!(
        jobs::refresh_medal_bands(&ctx, true)
            .await
            .unwrap()
            .contains("medal band rows"),
        "a manual refresh always runs"
    );
    db.close().await;
}

#[test]
fn caller_grades_take_the_best_squad_per_ending() {
    let rows = [
        RoguelikeRow {
            theme_id: "rogue_5".into(),
            progress: json!({ "record": { "bandGrade": {
                "sq_a": { "e1": 3, "e2": 1 },
                "sq_b": { "e1": 9, "e3": 2.5, "e4": "7" },
            }}}),
        },
        RoguelikeRow {
            theme_id: "rogue_1".into(),
            progress: json!({ "record": { "modeCnt": {} } }),
        },
    ];
    let mut grades = distribution::caller_band_grades(&rows);
    let rogue_5 = grades.remove("rogue_5").unwrap();
    assert_eq!(rogue_5.best_grade, Some(9));
    let endings: Vec<(&str, i16)> = rogue_5
        .endings
        .iter()
        .map(|e| (e.ending_id.as_str(), e.grade))
        .collect();
    assert_eq!(endings, [("e1", 9), ("e2", 1)]);

    let edge = [RoguelikeRow {
        theme_id: "rogue_5".into(),
        progress: json!({ "record": { "bandGrade": { "sq": { "four": 9999, "five": 10000, "neg": -1 } } } }),
    }];
    let edge = distribution::caller_band_grades(&edge)
        .remove("rogue_5")
        .unwrap();
    let kept: Vec<(&str, i16)> = edge
        .endings
        .iter()
        .map(|e| (e.ending_id.as_str(), e.grade))
        .collect();
    assert_eq!(
        kept,
        [("four", 9999)],
        "the rollup's ^[0-9]{{1,4}}$ filter, exactly"
    );
    assert_eq!(
        grades.remove("rogue_1").unwrap(),
        RoguelikeCaller {
            best_grade: None,
            endings: Vec::new()
        }
    );
}

fn ladder(season: &str, stage: &str, rungs: &[(&str, i64, bool)]) -> ScoreLadder {
    ScoreLadder {
        season: season.into(),
        family: "rune".into(),
        number: 1,
        stage: stage.into(),
        rungs: rungs
            .iter()
            .map(|&(id, threshold, trimmed)| LadderRung {
                medal_id: id.into(),
                threshold,
                trimmed,
            })
            .collect(),
    }
}

#[test]
fn band_rungs_number_each_ladder_from_one_after_a_below_row() {
    let rows = distribution::band_rungs(&[ladder(
        "10d0",
        "st",
        &[("m_300", 300, false), ("m_620", 620, true)],
    )]);
    let got: Vec<(i16, Option<&str>, Option<i64>, bool)> = rows
        .iter()
        .map(|r| (r.rung, r.medal_id.as_deref(), r.threshold, r.trimmed))
        .collect();
    assert_eq!(
        got,
        [
            (0, None, None, false),
            (1, Some("m_300"), Some(300), false),
            (2, Some("m_620"), Some(620), true)
        ]
    );
    for row in &rows {
        assert_eq!(
            (row.family.as_str(), row.season_number, row.season.as_str()),
            ("rune", 1, "10d0"),
            "family and number come from the ladder, the id segment stays the key"
        );
    }
}

const BASE_POINT: (&str, i32, &str) = ("rune", 12, "12rune");

fn band_row(
    (family, number, season): (&str, i32, &str),
    stage: &str,
    rung: i16,
    medal: Option<&str>,
    users: i64,
) -> MedalBandRow {
    MedalBandRow {
        family: family.into(),
        season_number: number,
        season: season.into(),
        stage: stage.into(),
        rung,
        medal_id: medal.map(Into::into),
        threshold: medal.map(|_| i64::from(rung) * 100),
        trimmed: rung == 3,
        users,
        participants: 10,
    }
}

#[test]
fn crisis_seasons_order_by_family_and_number_and_keep_bands_by_rung() {
    let rows = [
        band_row(BASE_POINT, "a", 1, Some("medal_activity_12rune_02"), 4),
        band_row(BASE_POINT, "a", 0, None, 6),
        band_row(("crisisv2", 2, "2crisisv2"), "b", 0, None, 10),
        band_row(("recalrune", 1, "1recalrune"), "s2", 0, None, 10),
        band_row(("recalrune", 1, "1recalrune"), "s1", 0, None, 10),
        band_row(("rune", 9, "9rune"), "c", 0, None, 10),
        band_row(("rune", 1, "10d0"), "d", 0, None, 10),
    ];
    let seasons = distribution::crisis_seasons(&rows, None);
    let keys: Vec<(&str, i32)> = seasons
        .iter()
        .map(|s| (s.season.as_str(), s.number))
        .collect();
    assert_eq!(
        keys,
        [
            ("2crisisv2", 2),
            ("1recalrune", 1),
            ("10d0", 1),
            ("9rune", 9),
            ("12rune", 12)
        ],
        "numbers come from the stored season param, not the medal id"
    );
    let base_point = &seasons[4];
    assert_eq!(base_point.participants, 10);
    let rungs: Vec<i16> = base_point.ladders[0].bands.iter().map(|b| b.rung).collect();
    assert_eq!(rungs, [0, 1]);
    let stages: Vec<&str> = seasons[1]
        .ladders
        .iter()
        .map(|l| l.stage.as_str())
        .collect();
    assert_eq!(stages, ["s1", "s2"]);
}

fn band(rung: i16, medal: Option<&str>) -> CrisisBand {
    CrisisBand {
        rung,
        threshold: None,
        medal_id: medal.map(Into::into),
        medal_name: None,
        trimmed: rung == 3,
        users: 0,
    }
}

fn arclight() -> CrisisSeason {
    CrisisSeason {
        season: "4crisisv2".into(),
        family: "crisisv2".into(),
        number: 4,
        name: None,
        participants: 0,
        ladders: vec![CrisisLadder {
            stage: "st".into(),
            bands: vec![
                band(0, None),
                band(1, Some("medal_activity_4crisisv2_02")),
                band(2, Some("medal_activity_4crisisv2_03")),
                band(3, Some("medal_activity_4crisisv2_035")),
            ],
            caller_rung: None,
        }],
    }
}

fn earned(ids: &[&str]) -> HashSet<String> {
    ids.iter().map(|id| (*id).to_owned()).collect()
}

#[test]
fn a_caller_lands_on_the_highest_rung_held_or_below_or_nowhere() {
    let cases: [(&[&str], Option<i16>); 4] = [
        (
            &[
                "medal_activity_4crisisv2_02",
                "medal_activity_4crisisv2_035",
            ],
            Some(3),
        ),
        (&["medal_activity_4crisisv2_10"], Some(0)),
        (&["medal_activity_3crisisv2_035"], None),
        (&[], None),
    ];
    for (held, want) in cases {
        let mut seasons = [arclight()];
        distribution::fill_caller_rungs(&mut seasons, &earned(held));
        assert_eq!(seasons[0].ladders[0].caller_rung, want, "{held:?}");
    }
}

#[test]
fn earned_medals_apply_the_sync_rule() {
    let row = |id: &str, val: Value, first_ts: i64, reach_ts: i64| MedalRow {
        medal_id: id.into(),
        val: Some(val),
        first_ts: Some(first_ts),
        reach_ts: Some(reach_ts),
    };
    let rows = [
        row("reached", json!(null), 0, 5),
        row("met", json!([[620, 620]]), 5, -1),
        row("unmet", json!([[610, 620]]), 5, -1),
        row("legacy", json!(null), 0, 0),
    ];
    assert_eq!(
        distribution::earned_medals(&rows),
        earned(&["reached", "met"])
    );
}

async fn share(conn: &mut Conn, user: UserId, on: bool) {
    sqlx::query("INSERT INTO user_settings (user_id, share_stats) VALUES ($1, $2)")
        .bind(user.0)
        .bind(on)
        .execute(conn)
        .await
        .unwrap();
}

async fn progress(conn: &mut Conn, user: UserId, theme: &str, band_grade: Value) {
    sqlx::query(
        "INSERT INTO user_roguelike_progress (user_id, theme_id, progress) VALUES ($1, $2, $3)",
    )
    .bind(user.0)
    .bind(theme)
    .bind(json!({ "record": { "bandGrade": band_grade } }))
    .execute(conn)
    .await
    .unwrap();
}

async fn medal(conn: &mut Conn, user: UserId, medal_id: &str, reach_ts: i64) {
    sqlx::query("INSERT INTO user_medals (user_id, medal_id, reach_ts) VALUES ($1, $2, $3)")
        .bind(user.0)
        .bind(medal_id)
        .bind(reach_ts)
        .execute(conn)
        .await
        .unwrap();
}

#[tokio::test]
async fn roguelike_distribution_sums_to_the_population_and_adds_the_caller() {
    let (ctx, db) = common::context().await;
    let top = db.user(8701, Server::EN).await;
    let fresh = db.user(8702, Server::EN).await;
    let hidden = db.user(8703, Server::EN).await;
    {
        let mut conn = ctx.db.conn().await.unwrap();
        share(&mut conn, top, true).await;
        share(&mut conn, fresh, true).await;
        share(&mut conn, hidden, false).await;
        progress(
            &mut conn,
            top,
            "rogue_5",
            json!({ "sq": { "ro5_ending_1": 12 } }),
        )
        .await;
        progress(&mut conn, fresh, "rogue_5", json!({})).await;
        progress(
            &mut conn,
            hidden,
            "rogue_5",
            json!({ "sq": { "ro5_ending_1": 18 } }),
        )
        .await;
    }
    assert!(
        jobs::refresh_roguelike_grades(&ctx, false)
            .await
            .unwrap()
            .ends_with("roguelike grade rows")
    );
    assert_eq!(
        jobs::refresh_roguelike_grades(&ctx, false).await.unwrap(),
        "roguelike grades already refreshed today"
    );

    let anonymous = distribution::roguelike(&ctx, &Subject::Anonymous, None)
        .await
        .unwrap();
    assert!(!anonymous.personal && anonymous.computed_at.is_some());
    let theme = &anonymous.themes[0];
    assert_eq!(
        (theme.theme_id.as_str(), theme.population, theme.no_clear),
        ("rogue_5", 2, 1)
    );
    assert_eq!(theme.any_ending, counts(&[(12, 1)]));
    assert!(theme.caller.is_none());

    let caller = common::user(&ctx, hidden, Role::User).await;
    let mine = distribution::roguelike(&ctx, &caller, Some("en"))
        .await
        .unwrap();
    assert!(mine.personal);
    assert_eq!(
        mine.themes[0].population, 2,
        "a private caller still sees only sharers"
    );
    assert_eq!(mine.themes[0].caller.as_ref().unwrap().best_grade, Some(18));
    assert!(
        distribution::roguelike(&ctx, &Subject::Anonymous, Some("xx"))
            .await
            .is_err()
    );
    db.close().await;
}

#[tokio::test]
async fn crisis_distribution_reads_ladders_from_game_data() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    let top = db.user(8711, Server::EN).await;
    let below = db.user(8712, Server::EN).await;
    {
        let mut conn = ctx.db.conn().await.unwrap();
        share(&mut conn, top, true).await;
        share(&mut conn, below, true).await;
        medal(&mut conn, top, "medal_activity_4crisisv2_02", 1).await;
        medal(&mut conn, top, "medal_activity_4crisisv2_035", 1).await;
        medal(&mut conn, below, "medal_activity_4crisisv2_10", 1).await;
        medal(&mut conn, below, "medal_activity_4crisisv2_03", 0).await;
        medal(&mut conn, top, "medal_activity_10d0_035", 1).await;
    }
    assert!(
        jobs::refresh_medal_bands(&ctx, true)
            .await
            .unwrap()
            .contains("medal band rows")
    );

    let caller = common::user(&ctx, below, Role::User).await;
    let got = distribution::crisis(&ctx, &caller, None).await.unwrap();
    let arclight = got
        .seasons
        .iter()
        .find(|s| s.season == "4crisisv2")
        .unwrap();
    assert_eq!(
        arclight.name.as_deref(),
        Some("Battleplan Arclight Engraved Medal Set")
    );
    assert_eq!(arclight.participants, 2);
    assert_eq!((arclight.family.as_str(), arclight.number), ("crisisv2", 4));
    let pyrite = got.seasons.iter().find(|s| s.season == "10d0").unwrap();
    assert_eq!((pyrite.family.as_str(), pyrite.number), ("rune", 1));
    assert_eq!(
        pyrite.name.as_deref(),
        Some("Operation Pyrite Engraved Medal Set")
    );
    let ladder = &arclight.ladders[0];
    let bands: Vec<(i16, Option<i64>, bool, i64)> = ladder
        .bands
        .iter()
        .map(|b| (b.rung, b.threshold, b.trimmed, b.users))
        .collect();
    assert_eq!(
        bands,
        [
            (0, None, false, 1),
            (1, Some(300), false, 0),
            (2, Some(600), false, 0),
            (3, Some(620), true, 1)
        ]
    );
    assert_eq!(
        ladder.caller_rung,
        Some(0),
        "the unearned 600 medal does not lift the caller"
    );
    assert!(got.seasons.iter().all(|s| s.family != "act1vecb"));
    db.close().await;
}

#[tokio::test]
async fn a_signed_in_call_filling_the_roguelike_cache_leaves_no_caller_data_behind() {
    let (ctx, db) = common::context().await;
    let user = db.user(8721, Server::EN).await;
    {
        let mut conn = ctx.db.conn().await.unwrap();
        share(&mut conn, user, true).await;
        progress(
            &mut conn,
            user,
            "rogue_5",
            json!({ "sq": { "ro5_ending_1": 7 } }),
        )
        .await;
    }
    jobs::refresh_roguelike_grades(&ctx, true).await.unwrap();

    let caller = common::user(&ctx, user, Role::User).await;
    let mine = distribution::roguelike(&ctx, &caller, None).await.unwrap();
    assert!(mine.personal && mine.themes[0].caller.is_some());
    let anonymous = distribution::roguelike(&ctx, &Subject::Anonymous, None)
        .await
        .unwrap();
    assert!(!anonymous.personal);
    assert_eq!(anonymous.caller_counted, None);
    assert!(anonymous.themes.iter().all(|t| t.caller.is_none()));
    db.close().await;
}

#[tokio::test]
async fn a_signed_in_call_filling_the_crisis_cache_leaves_no_caller_data_behind() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    let user = db.user(8722, Server::EN).await;
    {
        let mut conn = ctx.db.conn().await.unwrap();
        share(&mut conn, user, true).await;
        medal(&mut conn, user, "medal_activity_4crisisv2_035", 1).await;
    }
    jobs::refresh_medal_bands(&ctx, true).await.unwrap();

    let caller = common::user(&ctx, user, Role::User).await;
    let mine = distribution::crisis(&ctx, &caller, None).await.unwrap();
    assert!(mine.personal);
    assert!(
        mine.seasons
            .iter()
            .flat_map(|s| &s.ladders)
            .any(|l| l.caller_rung == Some(3))
    );
    let anonymous = distribution::crisis(&ctx, &Subject::Anonymous, None)
        .await
        .unwrap();
    assert!(!anonymous.personal);
    assert_eq!(anonymous.caller_counted, None);
    assert!(
        anonymous
            .seasons
            .iter()
            .flat_map(|s| &s.ladders)
            .all(|l| l.caller_rung.is_none())
    );
    db.close().await;
}

/// Two EN sharers and one JP sharer in `rogue_5`
async fn two_server_roguelike(ctx: &myrtle_app::AppContext, db: &myrtle_testkit::db::TestDb) {
    let mut conn = ctx.db.conn().await.unwrap();
    for (n, server, grade) in [
        (8731, Server::EN, 3),
        (8732, Server::EN, 5),
        (8733, Server::JP, 9),
    ] {
        let user = db.user(n, server).await;
        share(&mut conn, user, true).await;
        progress(
            &mut conn,
            user,
            "rogue_5",
            json!({ "sq": { "ro5_ending_1": grade } }),
        )
        .await;
    }
    drop(conn);
    jobs::refresh_roguelike_grades(ctx, true).await.unwrap();
}

async fn roguelike_population(
    ctx: &myrtle_app::AppContext,
    server: Option<&str>,
) -> (i64, Vec<GradeCount>) {
    let got = distribution::roguelike(ctx, &Subject::Anonymous, server)
        .await
        .unwrap();
    (got.themes[0].population, got.themes[0].any_ending.clone())
}

#[tokio::test]
async fn roguelike_server_filter_holds_after_an_all_servers_read() {
    let (ctx, db) = common::context().await;
    two_server_roguelike(&ctx, &db).await;
    assert_eq!(roguelike_population(&ctx, None).await.0, 3);
    assert_eq!(
        roguelike_population(&ctx, Some("jp")).await,
        (1, counts(&[(9, 1)]))
    );
    assert_eq!(roguelike_population(&ctx, Some("en")).await.0, 2);
    db.close().await;
}

#[tokio::test]
async fn roguelike_all_servers_holds_after_a_filtered_read() {
    let (ctx, db) = common::context().await;
    two_server_roguelike(&ctx, &db).await;
    assert_eq!(roguelike_population(&ctx, Some("jp")).await.0, 1);
    assert_eq!(
        roguelike_population(&ctx, None).await,
        (3, counts(&[(3, 1), (5, 1), (9, 1)]))
    );
    db.close().await;
}

/// Two EN participants and one JP participant in `4crisisv2`
async fn two_server_crisis(ctx: &myrtle_app::AppContext, db: &myrtle_testkit::db::TestDb) {
    let mut conn = ctx.db.conn().await.unwrap();
    for (n, server) in [(8741, Server::EN), (8742, Server::EN), (8743, Server::JP)] {
        let user = db.user(n, server).await;
        share(&mut conn, user, true).await;
        medal(&mut conn, user, "medal_activity_4crisisv2_02", 1).await;
    }
    drop(conn);
    jobs::refresh_medal_bands(ctx, true).await.unwrap();
}

async fn arclight_participants(ctx: &myrtle_app::AppContext, server: Option<&str>) -> i64 {
    let got = distribution::crisis(ctx, &Subject::Anonymous, server)
        .await
        .unwrap();
    got.seasons
        .iter()
        .find(|s| s.season == "4crisisv2")
        .unwrap()
        .participants
}

#[tokio::test]
async fn crisis_server_filter_holds_after_an_all_servers_read() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    two_server_crisis(&ctx, &db).await;
    assert_eq!(arclight_participants(&ctx, None).await, 3);
    assert_eq!(arclight_participants(&ctx, Some("jp")).await, 1);
    assert_eq!(arclight_participants(&ctx, Some("en")).await, 2);
    db.close().await;
}

#[tokio::test]
async fn crisis_all_servers_holds_after_a_filtered_read() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    two_server_crisis(&ctx, &db).await;
    assert_eq!(arclight_participants(&ctx, Some("jp")).await, 1);
    assert_eq!(arclight_participants(&ctx, None).await, 3);
    db.close().await;
}

#[tokio::test]
async fn a_roguelike_refresh_replaces_the_cached_distribution() {
    let (ctx, db) = common::context().await;
    two_server_roguelike(&ctx, &db).await;
    assert_eq!(roguelike_population(&ctx, None).await.0, 3);
    {
        let mut conn = ctx.db.conn().await.unwrap();
        let late = db.user(8734, Server::EN).await;
        share(&mut conn, late, true).await;
        progress(
            &mut conn,
            late,
            "rogue_5",
            json!({ "sq": { "ro5_ending_1": 1 } }),
        )
        .await;
    }
    jobs::refresh_roguelike_grades(&ctx, true).await.unwrap();
    assert_eq!(roguelike_population(&ctx, None).await.0, 4);
    db.close().await;
}

#[tokio::test]
async fn a_crisis_refresh_replaces_the_cached_distribution() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    two_server_crisis(&ctx, &db).await;
    assert_eq!(arclight_participants(&ctx, None).await, 3);
    {
        let mut conn = ctx.db.conn().await.unwrap();
        let late = db.user(8744, Server::EN).await;
        share(&mut conn, late, true).await;
        medal(&mut conn, late, "medal_activity_4crisisv2_02", 1).await;
    }
    jobs::refresh_medal_bands(&ctx, true).await.unwrap();
    assert_eq!(arclight_participants(&ctx, None).await, 4);
    db.close().await;
}

/// Sharing EN, private EN and sharing JP callers, each holding `rogue_5` grades and an Arclight medal
async fn counted_fixture(
    ctx: &myrtle_app::AppContext,
    db: &myrtle_testkit::db::TestDb,
) -> [Subject; 3] {
    let mut users = Vec::new();
    for (n, server, sharing) in [
        (8751, Server::EN, true),
        (8752, Server::EN, false),
        (8753, Server::JP, true),
    ] {
        let user = db.user(n, server).await;
        let mut conn = ctx.db.conn().await.unwrap();
        share(&mut conn, user, sharing).await;
        progress(
            &mut conn,
            user,
            "rogue_5",
            json!({ "sq": { "ro5_ending_1": 4 } }),
        )
        .await;
        medal(&mut conn, user, "medal_activity_4crisisv2_02", 1).await;
        drop(conn);
        users.push(common::user(ctx, user, Role::User).await);
    }
    users.try_into().unwrap()
}

#[tokio::test]
async fn roguelike_says_whether_the_caller_is_in_the_counts() {
    let (ctx, db) = common::context().await;
    let [en, private, jp] = counted_fixture(&ctx, &db).await;
    jobs::refresh_roguelike_grades(&ctx, true).await.unwrap();
    let cases = [
        (&en, None, Some(true)),
        (&private, None, Some(false)),
        (&en, Some("jp"), Some(false)),
        (&jp, Some("jp"), Some(true)),
        (&Subject::Anonymous, None, None),
    ];
    for (n, (caller, server, want)) in cases.into_iter().enumerate() {
        let got = distribution::roguelike(&ctx, caller, server).await.unwrap();
        assert_eq!(got.caller_counted, want, "case {n}");
        let grade = got.themes[0].caller.as_ref().and_then(|c| c.best_grade);
        assert_eq!(
            grade,
            want.map(|_| 4),
            "case {n}: own grades still returned"
        );
    }
    db.close().await;
}

#[tokio::test]
async fn crisis_says_whether_the_caller_is_in_the_counts() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        eprintln!("skipping: EN game data not present");
        return;
    };
    let [en, private, jp] = counted_fixture(&ctx, &db).await;
    jobs::refresh_medal_bands(&ctx, true).await.unwrap();
    let cases = [
        (&en, None, Some(true)),
        (&private, None, Some(false)),
        (&en, Some("jp"), Some(false)),
        (&jp, Some("jp"), Some(true)),
        (&Subject::Anonymous, None, None),
    ];
    for (n, (caller, server, want)) in cases.into_iter().enumerate() {
        let got = distribution::crisis(&ctx, caller, server).await.unwrap();
        assert_eq!(got.caller_counted, want, "case {n}");
        let rung = got
            .seasons
            .iter()
            .find(|s| s.season == "4crisisv2")
            .and_then(|s| s.ladders[0].caller_rung);
        assert_eq!(rung, want.map(|_| 1), "case {n}: own rung still returned");
    }
    db.close().await;
}

/// `(reach_ts, first_ts, val as JSON text, earned)`, the db crate's band-refresh cases in order
type SyncCase = (Option<i64>, Option<i64>, Option<&'static str>, bool);

#[test]
fn the_sync_rule_agrees_with_the_band_refresh_fixtures() {
    let cases: [SyncCase; 23] = [
        (Some(1), Some(0), None, true),
        (Some(0), Some(5), Some("[[5,3]]"), false),
        (None, Some(5), Some("[[5,3]]"), false),
        (Some(-1), None, Some("[[5,3]]"), false),
        (Some(-1), Some(0), Some("[]"), false),
        (Some(-1), Some(5), Some("[]"), true),
        (Some(-1), Some(5), Some("0"), false),
        (Some(-1), Some(5), Some(r#"{"a":1}"#), false),
        (Some(-1), Some(5), Some("[[5]]"), false),
        (Some(-1), Some(5), Some("[[5.5,3]]"), false),
        (Some(-1), Some(5), Some(r#"[["5",3]]"#), false),
        (Some(-1), Some(5), Some(r#"[[5,"3"]]"#), false),
        (Some(-1), Some(5), Some("[[3,1.5]]"), false),
        (Some(-1), Some(5), Some("[[3,1.0]]"), false),
        (Some(-1), Some(5), Some("[[5,3],[1,3]]"), false),
        (Some(-1), Some(5), Some("[[5,3],[4,3]]"), true),
        (Some(-1), Some(5), Some("[[620,620]]"), true),
        (Some(-1), Some(5), Some("[[-1,-5]]"), true),
        (Some(-2), Some(5), Some("[[5,3]]"), false),
        (Some(-1), Some(5), Some("[[9223372036854775808,3]]"), false),
        (Some(-1), Some(5), Some("[[5,-9223372036854775809]]"), false),
        (Some(-1), Some(5), Some("[[9223372036854775807,1]]"), true),
        (Some(-1), Some(5), Some("[[1,-9223372036854775808]]"), true),
    ];
    for (reach_ts, first_ts, val, want) in cases {
        let row = MedalRow {
            medal_id: "m".into(),
            val: val.map(|v| serde_json::from_str(v).unwrap()),
            first_ts,
            reach_ts,
        };
        let earned = distribution::earned_medals(&[row]).contains("m");
        assert_eq!(earned, want, "{reach_ts:?} {first_ts:?} {val:?}");
    }
}
