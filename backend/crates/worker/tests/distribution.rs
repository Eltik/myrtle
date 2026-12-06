#![allow(clippy::unwrap_used)]

mod common;

use myrtle_app::AppContext;
use myrtle_app::snapshots::Snapshot;
use myrtle_gamedata::model::GameModel;
use myrtle_gamedata_raw::tables::medal::{MedalData, MedalDefinition};
use myrtle_gamedata_raw::tables::sandbox_universe::SandboxUniverse;
use myrtle_jobs::{JobKind, JobSpec, JobState};
use myrtle_types::Server;
use serde_json::{Value, json};

fn medal(id: &str, template: &str, unlock_param: &[&str], origin: &str) -> MedalDefinition {
    MedalDefinition {
        medal_id: id.into(),
        medal_name: id.into(),
        medal_type: "activityMedal".into(),
        slot_id: 0,
        pre_medal_id_list: Vec::new(),
        rarity: "T1".into(),
        template: template.into(),
        unlock_param: unlock_param.iter().map(|s| (*s).to_owned()).collect(),
        get_method: String::new(),
        description: String::new(),
        display_time: 0,
        expire_times: Vec::new(),
        medal_reward_group: Value::Null,
        is_hidden: false,
        origin_medal: origin.into(),
    }
}

/// One CC v2 ladder (300, then trimmed 620) and one sharing user holding the 300 rung and `rogue_5` grades
async fn fixture(ctx: &AppContext, db: &myrtle_testkit::db::TestDb) {
    let mut snapshot = Snapshot::from_model(GameModel::default(), SandboxUniverse::default());
    let mut medals = MedalData::default();
    let season = ["crisis_v2_season_4_1", "level_crisis_v2_04-01", "0;1"];
    for m in [
        medal(
            "medal_activity_4crisisv2_02",
            "CrisisV2DimScoreTotal",
            &[season[0], season[1], season[2], "300"],
            "",
        ),
        medal(
            "medal_activity_4crisisv2_035",
            "CrisisV2DimScoreTotal",
            &[season[0], season[1], season[2], "620"],
            "medal_activity_4crisisv2_02",
        ),
    ] {
        medals.medals.insert(m.medal_id.clone(), m);
    }
    snapshot.grade.medals = medals;
    ctx.snapshots.install(Server::EN, snapshot);

    let user = db.user(9301, Server::EN).await;
    let mut conn = ctx.db.conn().await.unwrap();
    sqlx::query("INSERT INTO user_settings (user_id, share_stats) VALUES ($1, true)")
        .bind(user.0)
        .execute(&mut *conn)
        .await
        .unwrap();
    sqlx::query(
        "INSERT INTO user_roguelike_progress (user_id, theme_id, progress) VALUES ($1, 'rogue_5', $2)",
    )
    .bind(user.0)
    .bind(json!({ "record": { "bandGrade": { "sq": { "ro5_ending_1": 6 } } } }))
    .execute(&mut *conn)
    .await
    .unwrap();
    sqlx::query(
        "INSERT INTO user_medals (user_id, medal_id, reach_ts) VALUES ($1, 'medal_activity_4crisisv2_02', 1)",
    )
    .bind(user.0)
    .execute(&mut *conn)
    .await
    .unwrap();
}

async fn count(ctx: &AppContext, table: &str) -> i64 {
    sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT COUNT(*) FROM {table}")))
        .fetch_one(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap()
}

/// Runs one `kind` job through the worker and returns its recorded summary
async fn run(ctx: &AppContext, kind: JobKind) -> String {
    ctx.queue.enqueue(JobSpec::new(kind)).await.unwrap();
    let jobs = common::run_until_attempted(ctx, kind).await;
    assert!(
        jobs.iter().all(|j| j.state == JobState::Succeeded),
        "{jobs:?}"
    );
    let output: Option<Value> = sqlx::query_scalar("SELECT output FROM jobs WHERE id = $1")
        .bind(jobs[0].id.0)
        .fetch_one(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap();
    output.unwrap().as_str().unwrap().to_owned()
}

#[tokio::test]
async fn the_roguelike_job_fills_only_the_roguelike_tables_once_a_day() {
    let (ctx, db) = common::context(common::config()).await;
    fixture(&ctx, &db).await;

    let first = run(&ctx, JobKind::RoguelikeGradeStats).await;
    assert_eq!(first, "2 roguelike grade rows");
    assert_eq!(count(&ctx, "roguelike_theme_population").await, 1);
    assert_eq!(count(&ctx, "roguelike_grade_stats").await, 2);
    assert_eq!(count(&ctx, "medal_band_stats").await, 0);

    let second = run(&ctx, JobKind::RoguelikeGradeStats).await;
    assert_eq!(
        second, "roguelike grades already refreshed today",
        "the worker never forces"
    );
    db.close().await;
}

#[tokio::test]
async fn the_medal_band_job_fills_only_the_band_table_once_a_day() {
    let (ctx, db) = common::context(common::config()).await;
    fixture(&ctx, &db).await;

    let first = run(&ctx, JobKind::MedalBandStats).await;
    assert_eq!(first, "3 medal band rows over 1 ladders");
    assert_eq!(count(&ctx, "medal_band_stats").await, 3);
    assert_eq!(count(&ctx, "roguelike_grade_stats").await, 0);
    assert_eq!(count(&ctx, "roguelike_theme_population").await, 0);

    let second = run(&ctx, JobKind::MedalBandStats).await;
    assert_eq!(
        second, "medal bands already refreshed today",
        "the worker never forces"
    );
    db.close().await;
}
