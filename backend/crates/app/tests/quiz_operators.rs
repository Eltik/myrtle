#![allow(clippy::unwrap_used)]

mod common;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use chrono::{DateTime, Duration, Utc};
use myrtle_app::policy::Subject;
use myrtle_app::privacy::{UpdateSettingsRequest, update_settings};
use myrtle_app::services::accounts::account::delete_account;
use myrtle_app::services::accounts::export::export_user;
use myrtle_app::services::quiz::operators::{
    self, GUESSED_MAX, QuizLeaderboard, QuizRunPosted, QuizStartRequest, QuizSubmitRequest,
    QuizTokenPayload, parse_pool, pool_ids, pool_signature, sign_token, verify_token,
};
use myrtle_app::{AppContext, AppError};
use myrtle_db::repos::gacha;
use myrtle_testkit::db::TestDb;
use myrtle_types::{Role, Server, UserId};
use serde_json::json;

const EN: Server = Server::EN;

fn base() -> DateTime<Utc> {
    Utc::now() - Duration::days(1)
}

fn start_req(rarities: &[i32]) -> QuizStartRequest {
    QuizStartRequest {
        server: Some("en".into()),
        rarities: rarities.to_vec(),
    }
}

fn submit_req(token: &str, guessed: Vec<String>, elapsed_ms: i64) -> QuizSubmitRequest {
    QuizSubmitRequest {
        token: token.into(),
        guessed,
        elapsed_ms,
        assisted: false,
    }
}

fn sorted_pool(ctx: &AppContext, rarities: &[i32]) -> Vec<String> {
    let stars = parse_pool(&pool_signature(rarities).unwrap()).unwrap();
    let mut ids: Vec<String> = pool_ids(ctx, EN, &stars).unwrap().into_iter().collect();
    ids.sort();
    ids
}

fn token_at(ctx: &AppContext, rarities: &[i32], at: DateTime<Utc>) -> String {
    operators::start_at(ctx, start_req(rarities), at)
        .unwrap()
        .token
}

fn bad_request<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
    match result {
        Err(AppError::BadRequest(msg)) => msg,
        other => panic!("expected a 400, got {other:?}"),
    }
}

async fn public_user(ctx: &AppContext, db: &TestDb, n: u32) -> (UserId, Subject) {
    let id = db.user(n, EN).await;
    gacha::update_flags(&mut ctx.db.conn().await.unwrap(), id, None, None)
        .await
        .unwrap();
    (id, common::user(ctx, id, Role::User).await)
}

async fn make_private(ctx: &AppContext, subject: &Subject) {
    let request: UpdateSettingsRequest =
        serde_json::from_value(json!({ "public_profile": false })).unwrap();
    update_settings(ctx, subject, &request).await.unwrap();
}

struct Run<'a> {
    rarities: &'a [i32],
    names: usize,
    elapsed_ms: i64,
    assisted: bool,
    at: DateTime<Utc>,
}

impl Run<'_> {
    const fn new(names: usize, elapsed_ms: i64, at: DateTime<Utc>) -> Self {
        Self {
            rarities: &[6, 5],
            names,
            elapsed_ms,
            assisted: false,
            at,
        }
    }
}

async fn post(ctx: &AppContext, subject: &Subject, run: Run<'_>) -> QuizRunPosted {
    let token = token_at(ctx, run.rarities, run.at);
    let guessed = sorted_pool(ctx, run.rarities)
        .into_iter()
        .take(run.names)
        .collect();
    let mut req = submit_req(&token, guessed, run.elapsed_ms);
    req.assisted = run.assisted;
    let now = run.at + Duration::milliseconds(run.elapsed_ms);
    operators::submit_at(ctx, subject, req, now).await.unwrap()
}

async fn board(ctx: &AppContext, subject: &Subject, pool: &str, hints: bool) -> QuizLeaderboard {
    operators::leaderboard(ctx, subject, Some(EN), pool, hints, None)
        .await
        .unwrap()
}

fn ranks(board: &QuizLeaderboard) -> Vec<(String, i64, i32)> {
    board
        .entries
        .iter()
        .map(|e| (e.user.uid.clone(), e.rank, e.run.named))
        .collect()
}

#[tokio::test]
async fn a_started_run_posts_and_counts_distinct_pool_ids_only() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let started = operators::start_at(&ctx, start_req(&[6, 5, 6]), t0).unwrap();
    let pool = sorted_pool(&ctx, &[6, 5]);
    assert_eq!(started.total as usize, pool.len());
    let payload = verify_token(common::JWT_SECRET, &started.token).unwrap();
    assert_eq!(
        (payload.v, payload.s.as_str(), payload.p.as_str(), payload.t),
        (1, "en", "65", t0.timestamp_millis())
    );
    assert_eq!(payload.n.len(), 32);

    let four_star = sorted_pool(&ctx, &[4]).remove(0);
    let guessed = vec![
        pool[0].clone(),
        pool[0].clone(),
        pool[1].clone(),
        "char_000_nobody".into(),
        four_star,
    ];
    let posted = operators::submit_at(
        &ctx,
        &me,
        submit_req(&started.token, guessed, 20_000),
        t0 + Duration::seconds(21),
    )
    .await
    .unwrap();
    let run = &posted.run;
    assert_eq!((run.named, run.total), (2, started.total));
    assert_eq!((run.server.as_str(), run.pool.as_str()), ("en", "65"));
    assert!(!run.completed && !run.assisted);
    assert_eq!(run.elapsed_ms, 20_000);
    assert_eq!((posted.rank, posted.rank_total), (1, 1));
    db.close().await;
}

#[tokio::test]
async fn naming_every_pool_id_completes_the_run() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let pool = sorted_pool(&ctx, &[1]);
    assert!(!pool.is_empty());
    let t0 = base();
    let all_but_one = post(
        &ctx,
        &me,
        Run {
            rarities: &[1],
            ..Run::new(pool.len() - 1, 60_000, t0)
        },
    )
    .await;
    assert!(!all_but_one.run.completed);
    let all = post(
        &ctx,
        &me,
        Run {
            rarities: &[1],
            ..Run::new(pool.len(), 60_000, t0 + Duration::minutes(5))
        },
    )
    .await;
    assert!(all.run.completed);
    assert_eq!(all.run.named, all.run.total);
    assert_eq!(all.run.pool, "1");
    db.close().await;
}

#[tokio::test]
async fn start_validates_server_and_rarities() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    for rarities in [&[][..], &[0], &[7], &[6, -1]] {
        bad_request(operators::start(&ctx, start_req(rarities)));
    }
    let unknown = QuizStartRequest {
        server: Some("xx".into()),
        rarities: vec![6],
    };
    assert!(bad_request(operators::start(&ctx, unknown)).contains("unknown server"));
    let defaulted = QuizStartRequest {
        server: None,
        rarities: vec![6],
    };
    let token = operators::start(&ctx, defaulted).unwrap().token;
    assert_eq!(
        verify_token(common::JWT_SECRET, &token).unwrap().s,
        ctx.snapshots.default_server().data_server().as_str()
    );
    assert_eq!(pool_signature(&[1, 6, 6, 3]).unwrap(), "631");
    db.close().await;
}

#[tokio::test]
async fn tampered_and_malformed_tokens_are_refused() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let token = token_at(&ctx, &[6], t0);
    let guessed = sorted_pool(&ctx, &[6])[..3].to_vec();
    let submit = |token: String| {
        operators::submit_at(
            &ctx,
            &me,
            submit_req(&token, guessed.clone(), 30_000),
            t0 + Duration::seconds(31),
        )
    };

    let (body, sig) = token.split_once('.').unwrap();
    let mut payload: serde_json::Value =
        serde_json::from_slice(&URL_SAFE_NO_PAD.decode(body).unwrap()).unwrap();
    payload["p"] = json!("654321");
    let edited = URL_SAFE_NO_PAD.encode(serde_json::to_vec(&payload).unwrap());
    assert!(bad_request(submit(format!("{edited}.{sig}")).await).contains("signature"));

    let mut flipped = sig.to_owned();
    let last = if flipped.ends_with('0') { "1" } else { "0" };
    flipped.replace_range(flipped.len() - 1.., last);
    assert!(bad_request(submit(format!("{body}.{flipped}")).await).contains("signature"));

    for junk in ["", "abc", "a.b.c", "."] {
        bad_request(submit(junk.into()).await);
    }

    let v2 = QuizTokenPayload {
        v: 2,
        ..verify_token(common::JWT_SECRET, &token).unwrap()
    };
    let forged = sign_token(common::JWT_SECRET, &v2);
    assert!(bad_request(submit(forged).await).contains("version"));
    let foreign = sign_token(
        "another-secret",
        &verify_token(common::JWT_SECRET, &token).unwrap(),
    );
    assert!(bad_request(submit(foreign).await).contains("signature"));

    submit(token).await.unwrap();
    db.close().await;
}

#[tokio::test]
async fn a_token_posts_one_run() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let (_, other) = public_user(&ctx, &db, 2).await;
    let t0 = base();
    let token = token_at(&ctx, &[6], t0);
    let guessed = sorted_pool(&ctx, &[6])[..2].to_vec();
    let now = t0 + Duration::seconds(10);
    operators::submit_at(&ctx, &me, submit_req(&token, guessed.clone(), 9_000), now)
        .await
        .unwrap();
    for subject in [&me, &other] {
        match operators::submit_at(
            &ctx,
            subject,
            submit_req(&token, guessed.clone(), 9_000),
            now,
        )
        .await
        {
            Err(AppError::Conflict(msg)) => assert_eq!(msg, "This run was already posted"),
            other => panic!("expected a conflict, got {other:?}"),
        }
    }
    assert_eq!(
        operators::mine(&ctx, &me, Some(EN), None)
            .await
            .unwrap()
            .len(),
        1
    );
    db.close().await;
}

#[tokio::test]
async fn a_token_older_than_thirty_days_is_refused() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let now = Utc::now();
    let guessed = sorted_pool(&ctx, &[6])[..2].to_vec();
    let aged = |age: Duration| {
        sign_token(
            common::JWT_SECRET,
            &QuizTokenPayload {
                v: 1,
                n: format!("{:032x}", age.num_seconds()),
                s: "en".into(),
                p: "6".into(),
                t: (now - age).timestamp_millis(),
            },
        )
    };
    let expired = aged(Duration::days(30) + Duration::seconds(1));
    let msg = bad_request(
        operators::submit_at(
            &ctx,
            &me,
            submit_req(&expired, guessed.clone(), 60_000),
            now,
        )
        .await,
    );
    assert!(msg.contains("expired"));
    let fresh = aged(Duration::days(29));
    operators::submit_at(&ctx, &me, submit_req(&fresh, guessed, 60_000), now)
        .await
        .unwrap();
    db.close().await;
}

#[tokio::test]
async fn elapsed_time_is_held_to_the_server_clock_and_human_speed() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let now = t0 + Duration::seconds(60);
    let ten = sorted_pool(&ctx, &[6, 5])[..10].to_vec();
    let attempt = |elapsed: i64| {
        let token = token_at(&ctx, &[6, 5], t0);
        operators::submit_at(&ctx, &me, submit_req(&token, ten.clone(), elapsed), now)
    };

    assert!(bad_request(attempt(75_001).await).contains("longer than the run"));
    assert!(bad_request(attempt(9_999).await).contains("faster than anyone"));
    assert!(bad_request(attempt(-1).await).contains("negative"));
    attempt(75_000).await.unwrap();
    attempt(10_000).await.unwrap();

    let token = token_at(&ctx, &[6, 5], t0);
    let nobody = vec![
        "char_000_nobody".to_owned(),
        sorted_pool(&ctx, &[4]).remove(0),
    ];
    let msg =
        bad_request(operators::submit_at(&ctx, &me, submit_req(&token, nobody, 30_000), now).await);
    assert!(msg.contains("at least one operator"));
    let flood = vec![ten[0].clone(); GUESSED_MAX + 1];
    bad_request(operators::submit_at(&ctx, &me, submit_req(&token, flood, 30_000), now).await);
    db.close().await;
}

#[tokio::test]
async fn only_a_signed_in_user_posts() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let t0 = base();
    let token = token_at(&ctx, &[6], t0);
    let guessed = sorted_pool(&ctx, &[6])[..2].to_vec();
    for subject in [Subject::Anonymous, Subject::System] {
        let result = operators::submit_at(
            &ctx,
            &subject,
            submit_req(&token, guessed.clone(), 9_000),
            t0 + Duration::seconds(10),
        )
        .await;
        assert!(matches!(result, Err(AppError::Unauthorized)), "{result:?}");
        assert!(matches!(
            operators::mine(&ctx, &subject, Some(EN), None).await,
            Err(AppError::Unauthorized)
        ));
    }
    db.close().await;
}

#[tokio::test]
async fn the_board_keeps_each_users_best_and_shares_exact_ties() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, a) = public_user(&ctx, &db, 1).await;
    let (_, b) = public_user(&ctx, &db, 2).await;
    let (_, c) = public_user(&ctx, &db, 3).await;
    let (_, d) = public_user(&ctx, &db, 4).await;
    let t0 = base();
    let at = |m: i64| t0 + Duration::minutes(m);

    post(&ctx, &a, Run::new(10, 60_000, at(0))).await;
    let worse = post(&ctx, &a, Run::new(5, 30_000, at(10))).await;
    assert_eq!((worse.rank, worse.rank_total), (1, 1));
    post(&ctx, &b, Run::new(10, 60_000, at(20))).await;
    post(&ctx, &c, Run::new(10, 70_000, at(30))).await;
    post(&ctx, &c, Run::new(10, 80_000, at(35))).await;
    let top = post(&ctx, &d, Run::new(12, 90_000, at(40))).await;
    assert_eq!((top.rank, top.rank_total), (1, 4));

    let board = board(&ctx, &Subject::Anonymous, "65", false).await;
    assert_eq!(
        ranks(&board),
        [
            ("4".to_owned(), 1, 12),
            ("1".to_owned(), 2, 10),
            ("2".to_owned(), 2, 10),
            ("3".to_owned(), 4, 10)
        ]
    );
    assert_eq!(board.rank_total, 4);
    assert!(board.me.is_none());
    assert_eq!(board.entries[1].run.elapsed_ms, 60_000);
    assert_eq!(board.entries[3].run.elapsed_ms, 70_000);
    assert_eq!(board.entries[0].user.name, "4");

    let mine = operators::leaderboard(&ctx, &b, Some(EN), "65", false, None)
        .await
        .unwrap()
        .me
        .unwrap();
    assert_eq!(
        (mine.rank, mine.user.uid.as_str(), mine.run.named),
        (2, "2", 10)
    );
    db.close().await;
}

#[tokio::test]
async fn hints_off_hides_assisted_runs_and_hints_on_counts_them() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, e) = public_user(&ctx, &db, 1).await;
    let (_, f) = public_user(&ctx, &db, 2).await;
    let t0 = base();
    let at = |m: i64| t0 + Duration::minutes(m);
    post(&ctx, &e, Run::new(3, 30_000, at(0))).await;
    let assisted = post(
        &ctx,
        &e,
        Run {
            assisted: true,
            ..Run::new(20, 120_000, at(10))
        },
    )
    .await;
    assert!(assisted.run.assisted);
    assert_eq!((assisted.rank, assisted.rank_total), (1, 1));
    post(
        &ctx,
        &f,
        Run {
            assisted: true,
            ..Run::new(8, 60_000, at(20))
        },
    )
    .await;

    let plain = board(&ctx, &Subject::Anonymous, "65", false).await;
    assert_eq!(ranks(&plain), [("1".to_owned(), 1, 3)]);
    assert!(!plain.entries[0].run.assisted);
    let hinted = board(&ctx, &Subject::Anonymous, "65", true).await;
    assert_eq!(
        ranks(&hinted),
        [("1".to_owned(), 1, 20), ("2".to_owned(), 2, 8)]
    );
    assert!(board(&ctx, &f, "65", false).await.me.is_none());
    db.close().await;
}

#[tokio::test]
async fn each_pool_is_its_own_board() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    post(
        &ctx,
        &me,
        Run {
            rarities: &[6],
            ..Run::new(4, 30_000, base())
        },
    )
    .await;
    assert_eq!(board(&ctx, &me, "6", false).await.rank_total, 1);
    let other = board(&ctx, &me, "65", false).await;
    assert!(other.entries.is_empty() && other.me.is_none());
    assert_eq!(other.rank_total, 0);
    for pool in ["", "56", "66", "7", "6543210", "6a", "0"] {
        bad_request(operators::leaderboard(&ctx, &me, Some(EN), pool, false, None).await);
    }
    db.close().await;
}

#[tokio::test]
async fn a_private_profile_is_unlisted_but_still_sees_its_standing() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, hidden) = public_user(&ctx, &db, 1).await;
    let (_, listed) = public_user(&ctx, &db, 2).await;
    let unsettled = common::user(&ctx, db.user(3, EN).await, Role::User).await;
    make_private(&ctx, &hidden).await;
    let t0 = base();
    let at = |m: i64| t0 + Duration::minutes(m);
    let alone = post(&ctx, &hidden, Run::new(30, 60_000, at(0))).await;
    assert_eq!((alone.rank, alone.rank_total), (1, 1));
    let first = post(&ctx, &listed, Run::new(5, 60_000, at(5))).await;
    assert_eq!((first.rank, first.rank_total), (1, 1));
    let behind = post(&ctx, &unsettled, Run::new(2, 60_000, at(9))).await;
    assert_eq!((behind.rank, behind.rank_total), (2, 2));

    let seen = board(&ctx, &hidden, "65", false).await;
    assert_eq!(ranks(&seen), [("2".to_owned(), 1, 5)]);
    assert_eq!(seen.rank_total, 1);
    let me = seen.me.unwrap();
    assert_eq!((me.rank, me.user.uid.as_str(), me.run.named), (1, "1", 30));
    assert_eq!(
        board(&ctx, &unsettled, "65", false).await.me.unwrap().rank,
        2
    );

    for (n, names) in [(4, 6), (5, 7)] {
        let (_, user) = public_user(&ctx, &db, n).await;
        post(&ctx, &user, Run::new(names, 60_000, at(10 + i64::from(n)))).await;
    }
    let (_, late) = public_user(&ctx, &db, 6).await;
    make_private(&ctx, &late).await;
    let last = post(&ctx, &late, Run::new(1, 60_000, at(20))).await;
    assert_eq!((last.rank, last.rank_total), (4, 4));
    let page = board(&ctx, &late, "65", false).await;
    assert_eq!((page.rank_total, page.me.unwrap().rank), (3, 4));
    db.close().await;
}

#[tokio::test]
async fn a_user_posts_at_most_thirty_runs_an_hour() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    for i in 0..operators::RUNS_PER_HOUR {
        post(&ctx, &me, Run::new(1, 1_000, t0 + Duration::seconds(i))).await;
    }
    let one = sorted_pool(&ctx, &[6, 5])[..1].to_vec();
    let attempt = |at: DateTime<Utc>| {
        let token = token_at(&ctx, &[6, 5], at);
        operators::submit_at(
            &ctx,
            &me,
            submit_req(&token, one.clone(), 1_000),
            at + Duration::seconds(1),
        )
    };
    let refused = attempt(t0 + Duration::minutes(30)).await;
    assert!(matches!(refused, Err(AppError::RateLimited)), "{refused:?}");
    attempt(t0 + Duration::minutes(61)).await.unwrap();
    db.close().await;
}

#[tokio::test]
async fn me_ranks_a_user_below_the_listed_page() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let t0 = base();
    let mut last = None;
    for n in 1..=4u32 {
        let (_, user) = public_user(&ctx, &db, n).await;
        let names = 12 - n as usize;
        post(
            &ctx,
            &user,
            Run::new(names, 60_000, t0 + Duration::minutes(n.into())),
        )
        .await;
        last = Some(user);
    }
    let fourth = last.unwrap();
    let page = operators::leaderboard(&ctx, &fourth, Some(EN), "65", false, Some(2))
        .await
        .unwrap();
    assert_eq!(
        ranks(&page),
        [("1".to_owned(), 1, 11), ("2".to_owned(), 2, 10)]
    );
    assert_eq!(page.rank_total, 4);
    let me = page.me.unwrap();
    assert_eq!((me.rank, me.run.named), (4, 8));
    db.close().await;
}

#[tokio::test]
async fn my_runs_are_mine_newest_first_and_per_server() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let (_, other) = public_user(&ctx, &db, 2).await;
    let t0 = base();
    let first = post(&ctx, &me, Run::new(3, 30_000, t0)).await;
    post(&ctx, &other, Run::new(9, 30_000, t0 + Duration::minutes(1))).await;
    let second = post(
        &ctx,
        &me,
        Run {
            rarities: &[6],
            ..Run::new(2, 30_000, t0 + Duration::minutes(2))
        },
    )
    .await;
    let third = post(&ctx, &me, Run::new(1, 30_000, t0 + Duration::minutes(3))).await;

    let runs = operators::mine(&ctx, &me, Some(EN), None).await.unwrap();
    let ids: Vec<_> = runs.iter().map(|r| r.id).collect();
    assert_eq!(ids, [third.run.id, second.run.id, first.run.id]);
    let limited = operators::mine(&ctx, &me, Some(EN), Some(1)).await.unwrap();
    assert_eq!(limited[0].id, third.run.id);
    assert!(
        operators::mine(&ctx, &me, Some(Server::JP), None)
            .await
            .unwrap()
            .is_empty()
    );
    db.close().await;
}

#[tokio::test]
async fn account_export_and_delete_cover_quiz_runs() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (id, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    post(&ctx, &me, Run::new(3, 30_000, t0)).await;
    post(&ctx, &me, Run::new(4, 30_000, t0 + Duration::minutes(1))).await;
    let export = export_user(&ctx.db, id, false).await.unwrap();
    assert_eq!(export.tables["operator_quiz_runs"].len(), 2);

    delete_account(&ctx, &me).await.unwrap();
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM operator_quiz_runs")
        .fetch_one(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap();
    assert_eq!(left, 0);
    db.close().await;
}
