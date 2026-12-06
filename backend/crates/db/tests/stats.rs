#![allow(clippy::unwrap_used)]

mod common;

use myrtle_db::Conn;
use myrtle_db::repos::stats::{self, BandRung, MedalBandRow, OperatorChoiceRow, OperatorLevelRow};
use myrtle_types::{Server, UserId};
use serde_json::{Value, json};
use sqlx::PgPool;

/// `share` None leaves the account without a settings row
async fn account(conn: &mut Conn, n: u32, server: Server, share: Option<bool>) -> UserId {
    let user = common::user_on(conn, n, server).await;
    if let Some(share) = share {
        sqlx::query("INSERT INTO user_settings (user_id, share_stats) VALUES ($1, $2)")
            .bind(user.0)
            .bind(share)
            .execute(conn)
            .await
            .unwrap();
    }
    user
}

async fn operator(
    conn: &mut Conn,
    user: UserId,
    operator_id: &str,
    elite: i16,
    default_skill: i16,
    current_equip: Option<&str>,
) {
    sqlx::query(
        "INSERT INTO user_operators (user_id, operator_id, elite, default_skill, current_equip)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(user.0)
    .bind(operator_id)
    .bind(elite)
    .bind(default_skill)
    .bind(current_equip)
    .execute(conn)
    .await
    .unwrap();
}

async fn skill(conn: &mut Conn, user: UserId, skill_index: i16, specialize_level: i16) {
    sqlx::query(
        "INSERT INTO user_operator_skills (user_id, operator_id, skill_index, specialize_level)
         VALUES ($1, 'op_a', $2, $3)",
    )
    .bind(user.0)
    .bind(skill_index)
    .bind(specialize_level)
    .execute(conn)
    .await
    .unwrap();
}

async fn module(conn: &mut Conn, user: UserId, module_level: i16, locked: bool) {
    sqlx::query(
        "INSERT INTO user_operator_modules (user_id, operator_id, module_id, module_level, locked)
         VALUES ($1, 'op_a', 'uniequip_002_a', $2, $3)",
    )
    .bind(user.0)
    .bind(module_level)
    .bind(locked)
    .execute(conn)
    .await
    .unwrap();
}

async fn medal(
    conn: &mut Conn,
    user: UserId,
    medal_id: &str,
    reach_ts: i64,
    first_ts: i64,
    val: Value,
) {
    sqlx::query(
        "INSERT INTO user_medals (user_id, medal_id, val, first_ts, reach_ts)
         VALUES ($1, $2, $3, $4, $5)",
    )
    .bind(user.0)
    .bind(medal_id)
    .bind(val)
    .bind(first_ts)
    .bind(reach_ts)
    .execute(conn)
    .await
    .unwrap();
}

/// Four sharing EN accounts (one only at E1), one EN account not sharing, one without
/// settings, one sharing JP account; returns the fourth sharing EN account
async fn roster_fixture(conn: &mut Conn) -> UserId {
    let u1 = account(conn, 1, Server::EN, Some(true)).await;
    let u2 = account(conn, 2, Server::EN, Some(true)).await;
    let u3 = account(conn, 3, Server::EN, Some(true)).await;
    let u4 = account(conn, 4, Server::EN, Some(false)).await;
    let u5 = account(conn, 5, Server::EN, None).await;
    let u6 = account(conn, 6, Server::JP, Some(true)).await;
    let u7 = account(conn, 7, Server::EN, Some(true)).await;

    operator(conn, u1, "op_a", 2, 1, Some("uniequip_002_a")).await;
    operator(conn, u1, "op_b", 0, 0, None).await;
    operator(conn, u2, "op_a", 2, 0, Some("uniequip_001_a")).await;
    operator(conn, u2, "op_c", 2, -1, Some("uniequip_003_c")).await;
    operator(conn, u3, "op_a", 1, 2, Some("uniequip_002_a")).await;
    operator(conn, u4, "op_a", 2, 0, Some("uniequip_002_a")).await;
    operator(conn, u5, "op_a", 2, 0, Some("uniequip_002_a")).await;
    operator(conn, u6, "op_a", 2, 2, None).await;
    operator(conn, u7, "op_a", 2, 1, Some("uniequip_003_a")).await;

    skill(conn, u1, 0, 3).await;
    skill(conn, u1, 1, 0).await;
    skill(conn, u2, 0, 1).await;
    skill(conn, u3, 0, 0).await;
    skill(conn, u4, 0, 3).await;
    skill(conn, u7, 0, 3).await;

    module(conn, u1, 2, false).await;
    module(conn, u2, 1, true).await;
    module(conn, u3, 3, false).await;
    module(conn, u7, 1, true).await;
    u7
}

fn choices(rows: &[OperatorChoiceRow]) -> Vec<(&str, i64)> {
    rows.iter().map(|r| (r.choice.as_str(), r.users)).collect()
}

fn levels(rows: &[OperatorLevelRow]) -> Vec<(&str, i16, i64)> {
    rows.iter()
        .map(|r| (r.key.as_str(), r.level, r.users))
        .collect()
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn ownership_counts_sharing_rosters_per_server(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    roster_fixture(&mut conn).await;
    stats::refresh_operator_stats(&mut conn).await.unwrap();

    let (population, mut rows) = stats::operator_ownership(&mut conn, Server::EN)
        .await
        .unwrap();
    rows.sort_by(|a, b| a.operator_id.cmp(&b.operator_id));
    let got: Vec<(&str, i64, i64)> = rows
        .iter()
        .map(|r| (r.operator_id.as_str(), r.owners, r.e2_owners))
        .collect();
    assert_eq!(population, 4);
    assert_eq!(got, [("op_a", 4, 3), ("op_b", 1, 0), ("op_c", 1, 1)]);

    let (population, rows) = stats::operator_ownership(&mut conn, Server::JP)
        .await
        .unwrap();
    assert_eq!(population, 1);
    assert_eq!(rows.len(), 1);
    let (population, rows) = stats::operator_ownership(&mut conn, Server::KR)
        .await
        .unwrap();
    assert_eq!((population, rows.len()), (0, 0));
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn choices_count_e2_skills_and_advanced_modules_most_picked_first(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    roster_fixture(&mut conn).await;
    stats::refresh_operator_stats(&mut conn).await.unwrap();

    let (skills, modules) = stats::operator_choices(&mut conn, Server::EN, "op_a")
        .await
        .unwrap();
    assert_eq!(choices(&skills), [("1", 2), ("0", 1)]);
    assert_eq!(
        choices(&modules),
        [("uniequip_002_a", 2), ("uniequip_003_a", 1)]
    );

    let (skills, modules) = stats::operator_choices(&mut conn, Server::EN, "op_c")
        .await
        .unwrap();
    assert!(skills.is_empty());
    assert_eq!(choices(&modules), [("uniequip_003_c", 1)]);

    let (skills, _) = stats::operator_choices(&mut conn, Server::JP, "op_a")
        .await
        .unwrap();
    assert_eq!(choices(&skills), [("2", 1)]);
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn tied_choices_break_on_the_choice_itself(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    for (n, skill_index, equip) in [(1, 2, "uniequip_003_a"), (2, 0, "uniequip_002_a")] {
        let user = account(&mut conn, n, Server::EN, Some(true)).await;
        operator(&mut conn, user, "op_a", 2, skill_index, Some(equip)).await;
    }
    stats::refresh_operator_stats(&mut conn).await.unwrap();

    let (skills, modules) = stats::operator_choices(&mut conn, Server::EN, "op_a")
        .await
        .unwrap();
    assert_eq!(choices(&skills), [("0", 1), ("2", 1)]);
    assert_eq!(
        choices(&modules),
        [("uniequip_002_a", 1), ("uniequip_003_a", 1)]
    );
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn levels_count_e2_owners_with_a_locked_module_at_zero(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    roster_fixture(&mut conn).await;
    stats::refresh_operator_stats(&mut conn).await.unwrap();

    let (masteries, modules) = stats::operator_levels(&mut conn, Server::EN, "op_a")
        .await
        .unwrap();
    assert_eq!(levels(&masteries), [("0", 1, 1), ("0", 3, 2), ("1", 0, 1)]);
    assert_eq!(
        levels(&modules),
        [("uniequip_002_a", 0, 2), ("uniequip_002_a", 2, 1)]
    );
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn a_refresh_replaces_the_previous_aggregate(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let u7 = roster_fixture(&mut conn).await;

    assert!(
        stats::operator_ownership_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_none()
    );
    stats::refresh_operator_stats(&mut conn).await.unwrap();
    assert!(
        stats::operator_ownership_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_some()
    );
    let counts = stats::operator_stats_counts(&mut conn).await.unwrap();
    assert_eq!(
        (
            counts.ownership_rows,
            counts.e2_owners,
            counts.skill_choice_rows,
            counts.module_choice_rows
        ),
        (4, 5, 3, 3)
    );

    sqlx::query("UPDATE user_settings SET share_stats = false WHERE user_id = $1")
        .bind(u7.0)
        .execute(&mut *conn)
        .await
        .unwrap();
    stats::refresh_operator_stats(&mut conn).await.unwrap();

    let (population, _) = stats::operator_ownership(&mut conn, Server::EN)
        .await
        .unwrap();
    assert_eq!(population, 3);
    let (skills, modules) = stats::operator_choices(&mut conn, Server::EN, "op_a")
        .await
        .unwrap();
    assert_eq!(choices(&skills), [("0", 1), ("1", 1)]);
    assert_eq!(choices(&modules), [("uniequip_002_a", 2)]);
    let counts = stats::operator_stats_counts(&mut conn).await.unwrap();
    assert_eq!((counts.ownership_rows, counts.e2_owners), (4, 4));
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn a_condition_counts_as_met_only_between_i64_integers(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let user = account(&mut conn, 1, Server::EN, Some(true)).await;
    medal(&mut conn, user, "int", -1, 5, json!([[5, 3], [-2, -9]])).await;
    medal(&mut conn, user, "float", -1, 5, json!([[3.0, 1]])).await;
    medal(&mut conn, user, "fraction", -1, 5, json!([[3, 1.5]])).await;
    medal(
        &mut conn,
        user,
        "u64",
        -1,
        5,
        json!([[9_223_372_036_854_775_808_u64, 1]]),
    )
    .await;
    medal(&mut conn, user, "text", -1, 5, json!([["5", 3]])).await;
    medal(&mut conn, user, "short", -1, 5, json!([[5]])).await;
    medal(&mut conn, user, "long", -1, 5, json!([[5, 3, "x"]])).await;

    stats::refresh_medal_ownership(&mut conn).await.unwrap();
    let (_, mut rows) = stats::medal_ownership(&mut conn, Server::EN).await.unwrap();
    rows.sort_by(|a, b| a.medal_id.cmp(&b.medal_id));
    let got: Vec<&str> = rows.iter().map(|r| r.medal_id.as_str()).collect();
    assert_eq!(got, ["int", "long"]);
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn medal_ownership_counts_earned_medals_of_sharing_accounts(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let u1 = account(&mut conn, 1, Server::EN, Some(true)).await;
    let u2 = account(&mut conn, 2, Server::EN, Some(true)).await;
    let u3 = account(&mut conn, 3, Server::EN, Some(true)).await;
    let private = account(&mut conn, 4, Server::EN, Some(false)).await;
    let jp = account(&mut conn, 5, Server::JP, Some(true)).await;
    medal(&mut conn, u1, "m1", 100, 0, json!(null)).await;
    medal(&mut conn, u1, "m2", -1, 5, json!([[3, 3], [5, 2]])).await;
    medal(&mut conn, u2, "m2", -1, 5, json!([[1, 3]])).await;
    medal(&mut conn, u2, "m3", -1, 5, json!([])).await;
    medal(&mut conn, u3, "m3", -1, 0, json!([])).await;
    medal(&mut conn, u3, "m4", 0, 0, json!(null)).await;
    medal(&mut conn, private, "m1", 100, 0, json!(null)).await;
    medal(&mut conn, jp, "m1", 1, 0, json!(null)).await;

    assert!(
        stats::medal_ownership_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_none()
    );
    stats::refresh_medal_ownership(&mut conn).await.unwrap();
    assert!(
        stats::medal_ownership_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_some()
    );

    let (population, mut rows) = stats::medal_ownership(&mut conn, Server::EN).await.unwrap();
    rows.sort_by(|a, b| a.medal_id.cmp(&b.medal_id));
    let got: Vec<(&str, i64)> = rows
        .iter()
        .map(|r| (r.medal_id.as_str(), r.owners))
        .collect();
    assert_eq!(population, 3);
    assert_eq!(got, [("m1", 1), ("m2", 1), ("m3", 1)]);

    let (population, rows) = stats::medal_ownership(&mut conn, Server::JP).await.unwrap();
    assert_eq!((population, rows.len()), (1, 1));
    assert_eq!(stats::medal_ownership_rows(&mut conn).await.unwrap(), 4);

    sqlx::query("UPDATE user_settings SET share_stats = false WHERE user_id = $1")
        .bind(jp.0)
        .execute(&mut *conn)
        .await
        .unwrap();
    stats::refresh_medal_ownership(&mut conn).await.unwrap();
    assert_eq!(stats::medal_ownership_rows(&mut conn).await.unwrap(), 3);
}

async fn roguelike(conn: &mut Conn, user: UserId, theme_id: &str, band_grade: Option<Value>) {
    let progress = band_grade.map_or_else(
        || json!({ "record": { "modeCnt": {} } }),
        |grades| json!({ "record": { "bandGrade": grades } }),
    );
    sqlx::query(
        "INSERT INTO user_roguelike_progress (user_id, theme_id, progress) VALUES ($1, $2, $3)",
    )
    .bind(user.0)
    .bind(theme_id)
    .bind(progress)
    .execute(conn)
    .await
    .unwrap();
}

fn grades_of(rows: &[stats::RoguelikeGradeRow], theme: &str, ending: &str) -> Vec<(i16, i64)> {
    rows.iter()
        .filter(|r| r.theme_id == theme && r.ending_id == ending)
        .map(|r| (r.grade, r.users))
        .collect()
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn roguelike_grades_take_each_users_best_grade_per_ending_and_overall(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let u1 = account(&mut conn, 1, Server::EN, Some(true)).await;
    let u2 = account(&mut conn, 2, Server::EN, Some(true)).await;
    let u3 = account(&mut conn, 3, Server::EN, Some(true)).await;
    let u4 = account(&mut conn, 4, Server::EN, Some(true)).await;
    let private = account(&mut conn, 5, Server::EN, Some(false)).await;
    let jp = account(&mut conn, 6, Server::JP, Some(true)).await;
    roguelike(
        &mut conn,
        u1,
        "rogue_5",
        Some(json!({ "sq_a": { "e1": 3, "e2": 1 }, "sq_b": { "e1": 9, "e3": 10000, "e4": 9999 } })),
    )
    .await;
    roguelike(
        &mut conn,
        u2,
        "rogue_5",
        Some(json!({ "sq_a": { "e2": 0 } })),
    )
    .await;
    roguelike(&mut conn, u3, "rogue_5", Some(json!({ "sq_a": {} }))).await;
    roguelike(&mut conn, u4, "rogue_5", None).await;
    roguelike(&mut conn, u4, "rogue_1", None).await;
    roguelike(
        &mut conn,
        private,
        "rogue_5",
        Some(json!({ "sq_a": { "e1": 15 } })),
    )
    .await;
    roguelike(
        &mut conn,
        jp,
        "rogue_5",
        Some(json!({ "sq_a": { "e1": 2 } })),
    )
    .await;

    assert!(
        stats::roguelike_grades_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_none()
    );
    stats::refresh_roguelike_grades(&mut conn).await.unwrap();
    assert!(
        stats::roguelike_grades_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_some()
    );

    let (populations, rows) = stats::roguelike_grades(&mut conn, Some(Server::EN))
        .await
        .unwrap();
    let themes: Vec<(&str, i64)> = populations
        .iter()
        .map(|p| (p.theme_id.as_str(), p.population))
        .collect();
    assert_eq!(
        themes,
        [("rogue_5", 4)],
        "rogue_1 has no bandGrade anywhere"
    );
    assert_eq!(grades_of(&rows, "rogue_5", "e1"), [(9, 1)]);
    assert_eq!(grades_of(&rows, "rogue_5", "e2"), [(0, 1), (1, 1)]);
    assert_eq!(grades_of(&rows, "rogue_5", "e4"), [(9999, 1)]);
    assert!(
        grades_of(&rows, "rogue_5", "e3").is_empty(),
        "five digits fall outside the filter"
    );
    let any = grades_of(&rows, "rogue_5", "");
    assert_eq!(any, [(0, 1), (9999, 1)]);
    let cleared: i64 = any.iter().map(|(_, n)| n).sum();
    assert_eq!(
        4 - cleared,
        2,
        "the empty squad and the missing key are the no-clear remainder"
    );

    let (populations, rows) = stats::roguelike_grades(&mut conn, None).await.unwrap();
    assert_eq!(populations[0].population, 5);
    assert_eq!(grades_of(&rows, "rogue_5", ""), [(0, 1), (2, 1), (9999, 1)]);
    assert_eq!(stats::roguelike_grade_rows(&mut conn).await.unwrap(), 8);
}

fn rung(
    season: &str,
    stage: &str,
    n: i16,
    medal_id: Option<&str>,
    threshold: Option<i64>,
    trimmed: bool,
) -> BandRung {
    BandRung {
        family: "crisisv2".into(),
        season_number: 4,
        season: season.into(),
        stage: stage.into(),
        rung: n,
        medal_id: medal_id.map(Into::into),
        threshold,
        trimmed,
    }
}

fn bands(rows: &[MedalBandRow], stage: &str) -> Vec<(i16, i64, i64)> {
    rows.iter()
        .filter(|r| r.stage == stage)
        .map(|r| (r.rung, r.users, r.participants))
        .collect()
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn medal_bands_place_each_participant_at_their_highest_earned_rung(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let rungs = [
        rung("4c", "st", 0, None, None, false),
        rung("4c", "st", 1, Some("m_300"), Some(300), false),
        rung("4c", "st", 2, Some("m_600"), Some(600), false),
        rung("4c", "st", 3, Some("m_620"), Some(620), true),
        rung("4c", "st_b", 0, None, None, false),
        rung("4c", "st_b", 1, Some("m_b"), Some(8), false),
    ];
    let members: Vec<(String, String)> = ["m_300", "m_600", "m_620", "m_b", "m_other"]
        .iter()
        .map(|m| ("4c".to_owned(), (*m).to_owned()))
        .collect();
    let top = account(&mut conn, 1, Server::EN, Some(true)).await;
    let mid = account(&mut conn, 2, Server::EN, Some(true)).await;
    let below = account(&mut conn, 3, Server::EN, Some(true)).await;
    let unearned = account(&mut conn, 4, Server::EN, Some(true)).await;
    let private = account(&mut conn, 5, Server::EN, Some(false)).await;
    let jp = account(&mut conn, 6, Server::JP, Some(true)).await;
    let none = account(&mut conn, 7, Server::EN, Some(true)).await;
    medal(&mut conn, top, "m_300", 1, 0, json!(null)).await;
    medal(&mut conn, top, "m_620", 1, 0, json!(null)).await;
    medal(&mut conn, mid, "m_300", 1, 0, json!(null)).await;
    medal(&mut conn, mid, "m_600", -1, 5, json!([[700, 600]])).await;
    medal(&mut conn, mid, "m_620", -1, 5, json!([[610, 620]])).await;
    medal(&mut conn, mid, "m_b", 1, 0, json!(null)).await;
    medal(&mut conn, below, "m_other", 1, 0, json!(null)).await;
    medal(&mut conn, unearned, "m_600", 0, 0, json!(null)).await;
    medal(&mut conn, private, "m_620", 1, 0, json!(null)).await;
    medal(&mut conn, jp, "m_300", 1, 0, json!(null)).await;
    medal(&mut conn, none, "unrelated", 1, 0, json!(null)).await;

    assert!(
        stats::medal_bands_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_none()
    );
    stats::refresh_medal_bands(&mut conn, &rungs, &members)
        .await
        .unwrap();
    assert!(
        stats::medal_bands_refreshed_at(&mut conn)
            .await
            .unwrap()
            .is_some()
    );

    let rows = stats::medal_bands(&mut conn, Some(Server::EN))
        .await
        .unwrap();
    assert_eq!(
        bands(&rows, "st"),
        [(0, 1, 3), (1, 0, 3), (2, 1, 3), (3, 1, 3)],
        "trimmed outranks the 300 the top player also holds; an unmet trimmed condition does not count"
    );
    assert_eq!(bands(&rows, "st_b"), [(0, 2, 3), (1, 1, 3)]);
    assert!(
        rows.iter()
            .all(|r| (r.family.as_str(), r.season_number) == ("crisisv2", 4)),
        "family and season number round-trip through the refresh"
    );
    let trimmed = rows.iter().find(|r| r.rung == 3).unwrap();
    assert_eq!(
        (
            trimmed.medal_id.as_deref(),
            trimmed.threshold,
            trimmed.trimmed
        ),
        (Some("m_620"), Some(620), true)
    );
    for stage in ["st", "st_b"] {
        let total: i64 = bands(&rows, stage).iter().map(|(_, n, _)| n).sum();
        assert_eq!(total, 3, "{stage} bands sum to the participants");
    }

    let all = stats::medal_bands(&mut conn, None).await.unwrap();
    assert_eq!(
        bands(&all, "st"),
        [(0, 1, 4), (1, 1, 4), (2, 1, 4), (3, 1, 4)]
    );
    assert_eq!(stats::medal_band_rows(&mut conn).await.unwrap(), 12);
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn overlapping_refreshes_wait_for_each_other_instead_of_colliding(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let user = account(&mut conn, 1, Server::EN, Some(true)).await;
    roguelike(
        &mut conn,
        user,
        "rogue_5",
        Some(json!({ "sq": { "e1": 3 } })),
    )
    .await;
    medal(&mut conn, user, "m_300", 1, 0, json!(null)).await;
    let rungs = [
        rung("4c", "st", 0, None, None, false),
        rung("4c", "st", 1, Some("m_300"), Some(300), false),
    ];
    let members = [("4c".to_owned(), "m_300".to_owned())];
    let mut other = db.conn().await.unwrap();

    for _ in 0..5 {
        let (a, b) = tokio::join!(
            stats::refresh_roguelike_grades(&mut conn),
            stats::refresh_roguelike_grades(&mut other),
        );
        a.unwrap();
        b.unwrap();
        let (a, b) = tokio::join!(
            stats::refresh_medal_bands(&mut conn, &rungs, &members),
            stats::refresh_medal_bands(&mut other, &rungs, &members),
        );
        a.unwrap();
        b.unwrap();
    }
    assert_eq!(stats::roguelike_grade_rows(&mut conn).await.unwrap(), 2);
    assert_eq!(stats::medal_band_rows(&mut conn).await.unwrap(), 2);
}

/// `(label, reach_ts, first_ts, val as JSON text, earned)`, mirrored in the app crate's sync-rule test
type EarnedCase = (
    &'static str,
    Option<i64>,
    Option<i64>,
    Option<&'static str>,
    bool,
);

const EARNED_CASES: [EarnedCase; 23] = [
    (
        "reach_ts 1 with no conditions",
        Some(1),
        Some(0),
        None,
        true,
    ),
    (
        "reach_ts 0 with met conditions",
        Some(0),
        Some(5),
        Some("[[5,3]]"),
        false,
    ),
    (
        "reach_ts NULL with met conditions",
        None,
        Some(5),
        Some("[[5,3]]"),
        false,
    ),
    (
        "first_ts NULL with met conditions",
        Some(-1),
        None,
        Some("[[5,3]]"),
        false,
    ),
    (
        "first_ts 0 with no conditions",
        Some(-1),
        Some(0),
        Some("[]"),
        false,
    ),
    ("no conditions", Some(-1), Some(5), Some("[]"), true),
    ("scalar val", Some(-1), Some(5), Some("0"), false),
    ("object val", Some(-1), Some(5), Some(r#"{"a":1}"#), false),
    ("one-element pair", Some(-1), Some(5), Some("[[5]]"), false),
    (
        "float at index 0",
        Some(-1),
        Some(5),
        Some("[[5.5,3]]"),
        false,
    ),
    (
        "text at index 0",
        Some(-1),
        Some(5),
        Some(r#"[["5",3]]"#),
        false,
    ),
    (
        "text at index 1",
        Some(-1),
        Some(5),
        Some(r#"[[5,"3"]]"#),
        false,
    ),
    (
        "float at index 1",
        Some(-1),
        Some(5),
        Some("[[3,1.5]]"),
        false,
    ),
    (
        "integral float at index 1",
        Some(-1),
        Some(5),
        Some("[[3,1.0]]"),
        false,
    ),
    (
        "one condition unmet",
        Some(-1),
        Some(5),
        Some("[[5,3],[1,3]]"),
        false,
    ),
    (
        "both conditions met",
        Some(-1),
        Some(5),
        Some("[[5,3],[4,3]]"),
        true,
    ),
    ("equal pair", Some(-1), Some(5), Some("[[620,620]]"), true),
    ("negative pair", Some(-1), Some(5), Some("[[-1,-5]]"), true),
    ("reach_ts -2", Some(-2), Some(5), Some("[[5,3]]"), false),
    (
        "above i64::MAX",
        Some(-1),
        Some(5),
        Some("[[9223372036854775808,3]]"),
        false,
    ),
    (
        "below i64::MIN",
        Some(-1),
        Some(5),
        Some("[[5,-9223372036854775809]]"),
        false,
    ),
    (
        "i64::MAX",
        Some(-1),
        Some(5),
        Some("[[9223372036854775807,1]]"),
        true,
    ),
    (
        "i64::MIN",
        Some(-1),
        Some(5),
        Some("[[1,-9223372036854775808]]"),
        true,
    ),
];

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn medal_bands_apply_every_branch_of_the_earned_rule(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let mut rungs = Vec::new();
    let mut members = Vec::new();
    for (n, (_, reach_ts, first_ts, val, _)) in (1..).zip(EARNED_CASES) {
        let (season, medal_id) = (format!("s{n}"), format!("m{n}"));
        rungs.push(rung(&season, "st", 0, None, None, false));
        rungs.push(rung(&season, "st", 1, Some(&medal_id), Some(1), false));
        members.push((season, medal_id.clone()));
        let user = account(&mut conn, n, Server::EN, Some(true)).await;
        sqlx::query(
            "INSERT INTO user_medals (user_id, medal_id, val, first_ts, reach_ts)
             VALUES ($1, $2, $3::text::jsonb, $4, $5)",
        )
        .bind(user.0)
        .bind(&medal_id)
        .bind(val)
        .bind(first_ts)
        .bind(reach_ts)
        .execute(&mut *conn)
        .await
        .unwrap();
    }
    stats::refresh_medal_bands(&mut conn, &rungs, &members)
        .await
        .unwrap();
    let rows = stats::medal_bands(&mut conn, None).await.unwrap();
    for (n, (label, .., earned)) in (1..).zip(EARNED_CASES) {
        let season = format!("s{n}");
        let placed: Vec<(i16, i64, i64)> = rows
            .iter()
            .filter(|r| r.season == season)
            .map(|r| (r.rung, r.users, r.participants))
            .collect();
        let want: &[(i16, i64, i64)] = if earned { &[(0, 0, 1), (1, 1, 1)] } else { &[] };
        assert_eq!(placed, want, "{label}");
    }
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn roguelike_grades_skip_text_and_negative_grades(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let odd = account(&mut conn, 1, Server::EN, Some(true)).await;
    let plain = account(&mut conn, 2, Server::EN, Some(true)).await;
    roguelike(
        &mut conn,
        odd,
        "rogue_5",
        Some(json!({ "sq": { "e_text": "7", "e_neg": -1 } })),
    )
    .await;
    roguelike(
        &mut conn,
        plain,
        "rogue_5",
        Some(json!({ "sq": { "e1": 2 } })),
    )
    .await;
    stats::refresh_roguelike_grades(&mut conn).await.unwrap();
    let (_, rows) = stats::roguelike_grades(&mut conn, None).await.unwrap();
    assert!(grades_of(&rows, "rogue_5", "e_text").is_empty());
    assert!(grades_of(&rows, "rogue_5", "e_neg").is_empty());
    assert_eq!(grades_of(&rows, "rogue_5", ""), [(2, 1)]);
}

#[sqlx::test(migrator = "myrtle_db::migrate::MIGRATOR")]
async fn a_theme_qualifies_only_through_a_sharing_users_band_grades(pool: PgPool) {
    let db = common::db(pool).await;
    let mut conn = db.conn().await.unwrap();
    let sharer = account(&mut conn, 1, Server::EN, Some(true)).await;
    let private = account(&mut conn, 2, Server::EN, Some(false)).await;
    roguelike(
        &mut conn,
        sharer,
        "rogue_5",
        Some(json!({ "sq": { "e1": 2 } })),
    )
    .await;
    roguelike(&mut conn, sharer, "rogue_7", None).await;
    roguelike(
        &mut conn,
        private,
        "rogue_7",
        Some(json!({ "sq": { "e1": 4 } })),
    )
    .await;
    stats::refresh_roguelike_grades(&mut conn).await.unwrap();
    let (populations, _) = stats::roguelike_grades(&mut conn, None).await.unwrap();
    let themes: Vec<&str> = populations.iter().map(|p| p.theme_id.as_str()).collect();
    assert_eq!(themes, ["rogue_5"]);
}
