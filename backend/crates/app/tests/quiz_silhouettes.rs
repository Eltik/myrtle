#![allow(clippy::unwrap_used)]

mod common;

use std::collections::HashSet;

use chrono::{DateTime, Duration, Utc};
use myrtle_app::policy::Subject;
use myrtle_app::privacy::{UpdateSettingsRequest, update_settings};
use myrtle_app::services::accounts::account::delete_account;
use myrtle_app::services::accounts::export::export_user;
use myrtle_app::services::quiz::operators::{self, QuizStartRequest};
use myrtle_app::services::quiz::silhouette_stats::{self, tier_lists};
use myrtle_app::services::quiz::silhouettes::{
    self, ArtSet, BoardQuery, Outfits, Roster, RunRules, SilhouetteLeaderboard,
    SilhouetteRoundInput, SilhouetteRunPosted, SilhouetteStartRequest, SilhouetteSubmitRequest,
    SilhouetteTokenPayload, drawable, outfits, roster, round_details, round_points, run_roster,
    score_rounds, score_rounds_from, verify_token, with_cn_for,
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

fn start_req(mode: &str, art: &str, pool: &str) -> SilhouetteStartRequest {
    SilhouetteStartRequest {
        server: Some("en".into()),
        mode: mode.into(),
        art: art.into(),
        pool: pool.into(),
        tier_date: None,
        with_cn: None,
    }
}

fn bad_request<T: std::fmt::Debug>(result: Result<T, AppError>) -> String {
    match result {
        Err(AppError::BadRequest(msg)) => msg,
        other => panic!("expected a 400, got {other:?}"),
    }
}

/// Sorted, so tests pick the same operators every run.
fn drawable_ids(ctx: &AppContext, art: &str, tier: Option<&HashSet<String>>) -> Vec<String> {
    let roster = roster(ctx, EN).unwrap();
    let art = ArtSet::parse(art).unwrap();
    let mut ids: Vec<String> = drawable(&roster, art, &outfits(ctx, EN).unwrap(), tier)
        .into_iter()
        .collect();
    ids.sort();
    ids
}

fn of_stars(ctx: &AppContext, art: &str, stars: i16) -> Vec<String> {
    let roster = roster(ctx, EN).unwrap();
    drawable_ids(ctx, art, None)
        .into_iter()
        .filter(|id| roster[id] == stars)
        .collect()
}

fn first_outfit(outfits: &Outfits, id: &str) -> String {
    let mut skins: Vec<&String> = outfits[id].iter().collect();
    skins.sort();
    skins[0].clone()
}

fn named(id: &str) -> SilhouetteRoundInput {
    SilhouetteRoundInput {
        id: id.into(),
        skin: None,
        variant: 1,
        wrong: 0,
        hints: 0,
        named: true,
        guesses: Vec::new(),
    }
}

fn missed(id: &str) -> SilhouetteRoundInput {
    SilhouetteRoundInput {
        named: false,
        ..named(id)
    }
}

/// Ten clean names of 6★ operators: 30 points, and every one has Elite 2 art.
fn clean_classic(ctx: &AppContext) -> Vec<SilhouetteRoundInput> {
    of_stars(ctx, "b", 6)
        .iter()
        .take(10)
        .map(|id| named(id))
        .collect()
}

fn with_misses(ctx: &AppContext, n: usize) -> Vec<SilhouetteRoundInput> {
    let mut rounds = clean_classic(ctx);
    for round in rounds.iter_mut().take(n) {
        round.named = false;
    }
    rounds
}

fn uid(subject: &Subject) -> String {
    match subject {
        Subject::User { uid, .. } => uid.to_string(),
        _ => unreachable!("a signed-in test user"),
    }
}

async fn public_user(ctx: &AppContext, db: &TestDb, n: u32) -> (UserId, Subject) {
    let id = db.user(n, EN).await;
    gacha::update_flags(&mut ctx.db.conn().await.unwrap(), id, None, None)
        .await
        .unwrap();
    (id, common::user(ctx, id, Role::User).await)
}

async fn post_at(
    ctx: &AppContext,
    subject: &Subject,
    start: SilhouetteStartRequest,
    rounds: Vec<SilhouetteRoundInput>,
    elapsed_ms: i64,
    at: DateTime<Utc>,
) -> Result<SilhouetteRunPosted, AppError> {
    let token = silhouettes::start_at(ctx, start, at).await.unwrap().token;
    let req = SilhouetteSubmitRequest {
        token,
        rounds,
        discarded: 0,
        elapsed_ms,
    };
    silhouettes::submit_at(ctx, subject, req, at + Duration::milliseconds(elapsed_ms)).await
}

async fn board(
    ctx: &AppContext,
    subject: &Subject,
    mode: &str,
    art: &str,
    pool: &str,
) -> SilhouetteLeaderboard {
    sorted_board(ctx, subject, mode, art, pool, "best").await
}

async fn sorted_board(
    ctx: &AppContext,
    subject: &Subject,
    mode: &str,
    art: &str,
    pool: &str,
    sort: &str,
) -> SilhouetteLeaderboard {
    let query = BoardQuery {
        server: Some(EN),
        mode,
        art,
        pool,
        with_cn: false,
        sort,
        limit: None,
    };
    silhouettes::leaderboard(ctx, subject, query).await.unwrap()
}

fn ranks(board: &SilhouetteLeaderboard) -> Vec<(String, i64, i32)> {
    board
        .entries
        .iter()
        .map(|e| (e.user.uid.clone(), e.rank, e.run.score))
        .collect()
}

/// `a`..`e`: 6★; `c` is the one 3★, with no Elite 2 art.
fn toy_roster() -> Roster {
    [("a", 6), ("b", 6), ("c", 3), ("d", 6), ("e", 6)]
        .map(|(id, s)| (id.to_owned(), s))
        .into()
}

#[test]
fn a_round_scores_three_less_one_per_wrong_name_or_hint_floor_one() {
    let mut r = named("x");
    assert_eq!(round_points(&r), 3);
    r.wrong = 1;
    r.hints = 1;
    assert_eq!(round_points(&r), 1);
    r.wrong = 2;
    r.hints = 3;
    assert_eq!(round_points(&r), 1);
    assert_eq!(round_points(&missed("x")), 0);
}

#[test]
fn endless_runs_end_on_the_third_miss_or_an_empty_pool() {
    let pool: HashSet<String> = ["a", "b", "c", "d", "e"].map(String::from).into();
    let roster = toy_roster();
    let none = Outfits::new();
    let rules = RunRules {
        art: ArtSet::parse("b").unwrap(),
        drawable: &pool,
        roster: &roster,
        outfits: &none,
    };
    let score = |rounds: &[SilhouetteRoundInput]| score_rounds("endless", &rules, rounds, 0);

    assert_eq!(
        score(&[named("a"), missed("b"), missed("c"), missed("d")]).unwrap(),
        (3, 1)
    );
    let msg = bad_request(score(&[missed("a"), missed("b"), missed("c"), named("d")]));
    assert!(msg.contains("third miss"), "{msg}");
    bad_request(score(&[missed("a"), missed("b"), named("c")]));
    bad_request(score(&[missed("a"), missed("b"), missed("c"), missed("d")]));
    let exhausted = [named("a"), missed("b"), named("c"), named("d"), missed("e")];
    assert_eq!(score(&exhausted).unwrap(), (9, 3));

    let with_discards = |rounds: &[SilhouetteRoundInput], discarded| {
        score_rounds("endless", &rules, rounds, discarded)
    };
    let short = [named("a"), named("b"), named("c"), named("d")];
    assert_eq!(with_discards(&short, 1).unwrap(), (12, 4));
    bad_request(with_discards(&short, 0));
    let msg = bad_request(with_discards(&short, 2));
    assert!(msg.contains("discarded"), "{msg}");
    let classic = score_rounds("classic", &rules, &short[..3], 2);
    assert_eq!(classic.unwrap(), (9, 3));
}

#[test]
fn round_counts_hold_to_the_pool_the_run_started_with() {
    let grown: HashSet<String> = ["a", "b", "c", "d", "e", "f"].map(String::from).into();
    let mut roster = toy_roster();
    roster.insert("f".into(), 6);
    let none = Outfits::new();
    let rules = RunRules {
        art: ArtSet::parse("b").unwrap(),
        drawable: &grown,
        roster: &roster,
        outfits: &none,
    };
    let exhausted = [named("a"), missed("b"), named("c"), named("d"), missed("e")];
    bad_request(score_rounds("endless", &rules, &exhausted, 0));
    assert_eq!(
        score_rounds_from("endless", &rules, &exhausted, 0, 5).unwrap(),
        (9, 3)
    );
    let short = [named("a"), named("b"), named("c")];
    assert_eq!(
        score_rounds_from("classic", &rules, &short, 0, 3).unwrap(),
        (9, 3)
    );
    let msg = bad_request(score_rounds_from("endless", &rules, &short, 1, 3));
    assert!(msg.contains("discarded"), "{msg}");
}

#[test]
fn a_fixed_length_run_is_its_round_count_or_the_whole_pool_when_smaller() {
    let ids: Vec<String> = (0..60).map(|n| format!("op{n}")).collect();
    let pool: HashSet<String> = ids.iter().cloned().collect();
    let roster: Roster = ids.iter().map(|id| (id.clone(), 6)).collect();
    let none = Outfits::new();
    let rules = RunRules {
        art: ArtSet::parse("b").unwrap(),
        drawable: &pool,
        roster: &roster,
        outfits: &none,
    };
    let clean =
        |n: usize| -> Vec<SilhouetteRoundInput> { ids[..n].iter().map(|id| named(id)).collect() };

    for (mode, n) in [("classic", 10), ("classic20", 20), ("classic50", 50)] {
        assert_eq!(
            score_rounds(mode, &rules, &clean(n), 0).unwrap(),
            (3 * n as i32, n),
            "{mode}"
        );
        let msg = bad_request(score_rounds(mode, &rules, &clean(n - 1), 0));
        assert!(
            msg.contains(&format!("a {mode} run is {n} rounds")),
            "{msg}"
        );
    }
    assert_eq!(
        score_rounds("classic100", &rules, &clean(60), 0).unwrap(),
        (180, 60)
    );
    assert_eq!(
        score_rounds("classic100", &rules, &clean(55), 5).unwrap(),
        (165, 55)
    );
    bad_request(score_rounds("classic100", &rules, &clean(50), 0));
    let msg = bad_request(score_rounds("classic30", &rules, &clean(30), 0));
    assert!(msg.contains("must be classic"), "{msg}");
}

#[test]
fn round_rules_follow_the_kinds_of_art_the_run_shows() {
    let roster = toy_roster();
    let mut outfits = Outfits::new();
    outfits.insert("a".into(), ["a@x#1".to_owned()].into());
    let check_in = |ids: &[&str], art: &str, rounds: &[SilhouetteRoundInput]| {
        let pool: HashSet<String> = ids.iter().map(|&id| id.to_owned()).collect();
        let rules = RunRules {
            art: ArtSet::parse(art).unwrap(),
            drawable: &pool,
            roster: &roster,
            outfits: &outfits,
        };
        score_rounds("classic", &rules, rounds, 0)
    };
    let check =
        |art: &str, rounds: &[SilhouetteRoundInput]| check_in(&["a", "b", "c"], art, rounds);
    let outfit = SilhouetteRoundInput {
        skin: Some("a@x#1".into()),
        ..named("a")
    };
    let e2 = |id: &str| SilhouetteRoundInput {
        variant: 2,
        ..named(id)
    };

    assert_eq!(
        check("bo", &[outfit.clone(), named("b"), named("c")]).unwrap(),
        (9, 3)
    );
    assert_eq!(
        check_in(&["a", "b"], "eo", &[outfit.clone(), e2("b")]).unwrap(),
        (6, 2)
    );
    let msg = bad_request(check("b", &[outfit.clone(), named("b"), named("c")]));
    assert!(msg.contains("shows no outfits"), "{msg}");
    let msg = bad_request(check("eo", &[outfit.clone(), e2("b"), named("c")]));
    assert!(msg.contains("shows no base art"), "{msg}");
    let msg = bad_request(check("b", &[e2("a"), named("b"), named("c")]));
    assert!(msg.contains("shows no Elite 2 art"), "{msg}");
    let msg = bad_request(check("be", &[named("a"), named("b"), e2("c")]));
    assert!(msg.contains("no Elite 2 art: only 4 to 6 star"), "{msg}");

    let foreign = SilhouetteRoundInput {
        skin: Some("a@x#1".into()),
        ..named("b")
    };
    let msg = bad_request(check("bo", &[named("a"), foreign, named("c")]));
    assert!(msg.contains("not an outfit of"), "{msg}");
    let msg = bad_request(check("b", &[named("a"), named("a"), named("c")]));
    assert!(msg.contains("already drawn"), "{msg}");
    let msg = bad_request(check("b", &[named("a"), named("zz"), named("c")]));
    assert!(msg.contains("not in this run's pool"), "{msg}");
    let too_wrong = SilhouetteRoundInput {
        wrong: 3,
        ..named("a")
    };
    let msg = bad_request(check("b", &[too_wrong, named("b"), named("c")]));
    assert!(msg.contains("missed, not named"), "{msg}");
    let bad_hints = SilhouetteRoundInput {
        hints: 4,
        ..named("a")
    };
    bad_request(check("b", &[bad_hints, named("b"), named("c")]));
    let outfit_e2 = SilhouetteRoundInput {
        variant: 2,
        ..outfit
    };
    bad_request(check("beo", &[outfit_e2, named("b"), named("c")]));
    let msg = bad_request(check("b", &[named("a")]));
    assert!(msg.contains("classic run is 3 rounds"), "{msg}");
    bad_request(check("b", &[]));
}

#[test]
fn an_art_set_is_any_non_empty_mix_in_order_and_draws_who_has_that_art() {
    for ok in ["b", "e", "o", "be", "bo", "eo", "beo"] {
        ArtSet::parse(ok).unwrap();
    }
    for bad in ["", "ob", "eb", "bb", "x", "e0", "mixed", "beox"] {
        bad_request(ArtSet::parse(bad));
    }
    let eo = ArtSet::parse("eo").unwrap();
    assert!(eo.draws(6, false));
    assert!(
        !eo.draws(3, false),
        "a 3★ has neither Elite 2 art nor an outfit"
    );
    assert!(eo.draws(3, true));
    assert!(ArtSet::parse("b").unwrap().draws(1, false));
    assert!(!ArtSet::parse("o").unwrap().draws(6, false));

    let roster = toy_roster();
    let mut outfits = Outfits::new();
    outfits.insert("c".into(), ["c@x#1".to_owned()].into());
    let tier: HashSet<String> = ["a", "c", "zz"].map(String::from).into();
    let mut got: Vec<String> = drawable(&roster, eo, &outfits, Some(&tier))
        .into_iter()
        .collect();
    got.sort();
    assert_eq!(got, vec!["a", "c"]);
    assert_eq!(
        drawable(&roster, ArtSet::parse("e").unwrap(), &outfits, None).len(),
        4
    );
}

#[test]
fn stored_guesses_keep_only_real_distinct_wrong_names_up_to_the_wrong_count() {
    let nameable: HashSet<String> = ["a", "b", "c", "d"].map(String::from).into();
    let round = SilhouetteRoundInput {
        wrong: 2,
        guesses: ["a", "zz", "b", "b", "c", "d"].map(String::from).to_vec(),
        ..missed("a")
    };
    let detail = round_details(&[round], &nameable);
    assert_eq!(detail[0].guesses, vec!["b", "c"]);
    let old = round_details(&[named("a")], &nameable);
    assert!(old[0].guesses.is_empty());
}

#[tokio::test]
async fn start_signs_the_options_and_counts_what_the_run_can_draw() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let t0 = base();
    let started = silhouettes::start_at(&ctx, start_req("endless", "o", "all"), t0)
        .await
        .unwrap();
    let payload = verify_token(common::JWT_SECRET, &started.token).unwrap();
    assert_eq!(
        (
            payload.v,
            payload.s.as_str(),
            payload.m.as_str(),
            payload.a.as_str()
        ),
        (2, "en", "endless", "o")
    );
    assert_eq!(
        (payload.p.as_str(), payload.d.as_str(), payload.t),
        ("all", "", t0.timestamp_millis())
    );
    let all = silhouettes::start_at(&ctx, start_req("endless", "b", "all"), t0)
        .await
        .unwrap();
    assert!(started.drawable > 10 && started.drawable < all.drawable);
    assert_eq!(all.drawable as usize, roster(&ctx, EN).unwrap().len());
    let elite = silhouettes::start_at(&ctx, start_req("endless", "e", "all"), t0)
        .await
        .unwrap();
    assert_eq!(elite.drawable as usize, drawable_ids(&ctx, "e", None).len());
    assert!(
        elite.drawable < all.drawable,
        "1-3★ operators have no Elite 2 art"
    );

    let stale = SilhouetteStartRequest {
        tier_date: Some((t0 - Duration::days(3)).date_naive().to_string()),
        ..start_req("classic", "b", "hard")
    };
    for bad in [
        start_req("speedrun", "b", "all"),
        start_req("classic", "e0", "all"),
        start_req("classic", "ob", "all"),
        start_req("classic", "b", "654321"),
        start_req("classic", "b", "insane"),
        stale,
    ] {
        bad_request(silhouettes::start_at(&ctx, bad, t0).await);
    }
    db.close().await;
}

#[tokio::test]
async fn a_classic_run_posts_with_the_score_the_server_counts() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let mut rounds = clean_classic(&ctx);
    rounds[0].wrong = 1;
    rounds[1].hints = 2;
    rounds[2].named = false;
    rounds[2].wrong = 3;
    let start = start_req("classic", "b", "all");
    let posted = post_at(&ctx, &me, start, rounds, 60_000, base())
        .await
        .unwrap();
    let run = &posted.run;
    assert_eq!((run.score, run.named, run.rounds), (2 + 1 + 7 * 3, 9, 10));
    assert_eq!(
        (run.mode.as_str(), run.art.as_str(), run.pool.as_str()),
        ("classic", "b", "all")
    );
    assert_eq!((posted.rank, posted.rank_total), (1, 1));
    db.close().await;
}

#[tokio::test]
async fn outfit_runs_need_real_outfits_of_the_operator_shown() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let outfits = outfits(&ctx, EN).unwrap();
    let ids = drawable_ids(&ctx, "o", None);
    let rounds: Vec<SilhouetteRoundInput> = ids
        .iter()
        .take(10)
        .map(|id| SilhouetteRoundInput {
            skin: Some(first_outfit(&outfits, id)),
            ..named(id)
        })
        .collect();
    let start = || start_req("classic", "o", "all");
    let posted = post_at(&ctx, &me, start(), rounds.clone(), 60_000, base())
        .await
        .unwrap();
    assert_eq!(posted.run.score, 30);

    let mut swapped = rounds;
    swapped[0].skin = Some(first_outfit(&outfits, &ids[1]));
    let msg = bad_request(post_at(&ctx, &me, start(), swapped, 60_000, base()).await);
    assert!(msg.contains("is not an outfit of"), "{msg}");

    let guard = outfits
        .get("char_1001_amiya2")
        .expect("Amiya (Guard) wears outfits");
    assert!(guard.iter().all(|s| s.starts_with("char_1001_amiya2@")));
    db.close().await;
}

#[tokio::test]
async fn time_and_tokens_are_held_to_the_server() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let start = || start_req("classic", "b", "all");
    let msg = bad_request(post_at(&ctx, &me, start(), clean_classic(&ctx), 9_999, t0).await);
    assert!(msg.contains("faster than anyone"), "{msg}");

    let token = silhouettes::start_at(&ctx, start(), t0)
        .await
        .unwrap()
        .token;
    let req = |elapsed_ms| SilhouetteSubmitRequest {
        token: token.clone(),
        rounds: clean_classic(&ctx),
        discarded: 0,
        elapsed_ms,
    };
    let early = silhouettes::submit_at(&ctx, &me, req(60_000), t0 + Duration::seconds(30)).await;
    assert!(bad_request(early).contains("longer than the run has existed"));
    let anon = silhouettes::submit_at(
        &ctx,
        &Subject::Anonymous,
        req(60_000),
        t0 + Duration::seconds(61),
    )
    .await;
    assert!(matches!(anon, Err(AppError::Unauthorized)), "{anon:?}");
    silhouettes::submit_at(&ctx, &me, req(60_000), t0 + Duration::seconds(61))
        .await
        .unwrap();
    let again = silhouettes::submit_at(&ctx, &me, req(60_000), t0 + Duration::seconds(62)).await;
    assert!(matches!(again, Err(AppError::Conflict(_))), "{again:?}");

    let quiz_req = QuizStartRequest {
        server: Some("en".into()),
        rarities: vec![6],
    };
    let quiz = operators::start_at(&ctx, quiz_req, t0).unwrap();
    assert!(bad_request(verify_token(common::JWT_SECRET, &quiz.token)).contains("signature"));
    let (body, sig) = token.split_once('.').unwrap();
    bad_request(verify_token(common::JWT_SECRET, &format!("{body}x.{sig}")));

    let msg = bad_request(post_at(&ctx, &me, start(), with_misses(&ctx, 10), 60_000, t0).await);
    assert!(msg.contains("at least one"), "{msg}");
    db.close().await;
}

#[tokio::test]
async fn the_board_keeps_each_players_best_by_score_then_time() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, a) = public_user(&ctx, &db, 1).await;
    let (_, b) = public_user(&ctx, &db, 2).await;
    let (_, c) = public_user(&ctx, &db, 3).await;
    let t0 = base();
    let start = || start_req("classic", "b", "all");
    post_at(&ctx, &a, start(), with_misses(&ctx, 2), 50_000, t0)
        .await
        .unwrap();
    let later = t0 + Duration::minutes(5);
    post_at(&ctx, &a, start(), clean_classic(&ctx), 90_000, later)
        .await
        .unwrap();
    post_at(&ctx, &b, start(), clean_classic(&ctx), 40_000, t0)
        .await
        .unwrap();
    post_at(&ctx, &c, start(), with_misses(&ctx, 1), 20_000, t0)
        .await
        .unwrap();

    let top = board(&ctx, &a, "classic", "b", "all").await;
    assert_eq!(
        ranks(&top),
        vec![(uid(&b), 1, 30), (uid(&a), 2, 30), (uid(&c), 3, 27)]
    );
    assert_eq!(top.rank_total, 3);
    assert_eq!(
        top.me.as_ref().map(|m| (m.rank, m.run.elapsed_ms)),
        Some((2, 90_000))
    );

    assert!(
        board(&ctx, &a, "endless", "b", "all")
            .await
            .entries
            .is_empty()
    );
    assert!(
        board(&ctx, &a, "classic", "e", "all")
            .await
            .entries
            .is_empty()
    );
    assert!(
        board(&ctx, &a, "classic", "b", "hard")
            .await
            .entries
            .is_empty()
    );
    let bad = BoardQuery {
        server: Some(EN),
        mode: "classic",
        art: "b",
        pool: "56",
        with_cn: false,
        sort: "best",
        limit: None,
    };
    bad_request(silhouettes::leaderboard(&ctx, &a, bad).await);
    let bad = BoardQuery {
        pool: "all",
        sort: "luck",
        ..bad
    };
    bad_request(silhouettes::leaderboard(&ctx, &a, bad).await);
    db.close().await;
}

#[tokio::test]
async fn a_private_profile_is_unlisted_but_sees_its_standing() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, a) = public_user(&ctx, &db, 1).await;
    let (_, hidden) = public_user(&ctx, &db, 2).await;
    let request: UpdateSettingsRequest =
        serde_json::from_value(json!({ "public_profile": false })).unwrap();
    update_settings(&ctx, &hidden, &request).await.unwrap();
    let t0 = base();
    let start = || start_req("classic", "b", "all");
    post_at(&ctx, &a, start(), clean_classic(&ctx), 60_000, t0)
        .await
        .unwrap();
    let posted = post_at(&ctx, &hidden, start(), clean_classic(&ctx), 30_000, t0)
        .await
        .unwrap();
    assert_eq!((posted.rank, posted.rank_total), (1, 2));

    let seen = board(&ctx, &hidden, "classic", "b", "all").await;
    assert_eq!(ranks(&seen), vec![(uid(&a), 1, 30)]);
    assert_eq!(seen.me.map(|m| m.rank), Some(1));
    db.close().await;
}

#[tokio::test]
async fn a_player_posts_at_most_thirty_runs_an_hour() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let post = |at| {
        post_at(
            &ctx,
            &me,
            start_req("classic", "b", "all"),
            clean_classic(&ctx),
            20_000,
            at,
        )
    };
    for i in 0..silhouettes::RUNS_PER_HOUR {
        post(t0 + Duration::seconds(i)).await.unwrap();
    }
    let capped = post(t0 + Duration::seconds(40)).await;
    assert!(matches!(capped, Err(AppError::RateLimited)), "{capped:?}");
    post(t0 + Duration::minutes(61)).await.unwrap();
    db.close().await;
}

#[tokio::test]
async fn my_runs_list_newest_first_and_export_and_delete_cover_them() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (id, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let first = post_at(
        &ctx,
        &me,
        start_req("classic", "b", "all"),
        clean_classic(&ctx),
        20_000,
        t0,
    )
    .await
    .unwrap();
    let later = t0 + Duration::minutes(1);
    let second = post_at(
        &ctx,
        &me,
        start_req("classic", "beo", "all"),
        clean_classic(&ctx),
        20_000,
        later,
    )
    .await
    .unwrap();
    let mine = silhouettes::mine(&ctx, &me, Some(EN), None).await.unwrap();
    assert_eq!(
        mine.iter().map(|r| r.id).collect::<Vec<_>>(),
        vec![second.run.id, first.run.id]
    );

    let export = export_user(&ctx.db, id, false).await.unwrap();
    assert_eq!(export.tables["silhouette_quiz_runs"].len(), 2);
    delete_account(&ctx, &me).await.unwrap();
    let left: i64 = sqlx::query_scalar("SELECT count(*) FROM silhouette_quiz_runs")
        .fetch_one(&mut *ctx.db.conn().await.unwrap())
        .await
        .unwrap();
    assert_eq!(left, 0);
    db.close().await;
}

#[tokio::test]
async fn players_rank_by_best_score_total_points_or_runs_played() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, a) = public_user(&ctx, &db, 1).await;
    let (_, b) = public_user(&ctx, &db, 2).await;
    let t0 = base();
    let start = || start_req("classic", "b", "all");
    post_at(&ctx, &a, start(), clean_classic(&ctx), 40_000, t0)
        .await
        .unwrap();
    for i in 0..3 {
        let at = t0 + Duration::minutes(i);
        post_at(&ctx, &b, start(), with_misses(&ctx, 2), 30_000, at)
            .await
            .unwrap();
    }

    let best = board(&ctx, &a, "classic", "b", "all").await;
    assert_eq!(ranks(&best), vec![(uid(&a), 1, 30), (uid(&b), 2, 24)]);
    let totals: Vec<_> = best.entries.iter().map(|e| (e.runs, e.points)).collect();
    assert_eq!(totals, vec![(1, 30), (3, 72)]);
    assert_eq!(best.entries[0].preview.len(), 10);
    assert_eq!(best.entries[0].preview[0].points, 3);

    let points = sorted_board(&ctx, &a, "classic", "b", "all", "points").await;
    assert_eq!(ranks(&points), vec![(uid(&b), 1, 24), (uid(&a), 2, 30)]);
    assert_eq!(points.me.map(|m| m.rank), Some(2));
    let runs = sorted_board(&ctx, &b, "classic", "b", "all", "runs").await;
    assert_eq!(runs.entries[0].user.uid, uid(&b));
    assert_eq!(runs.me.map(|m| (m.rank, m.runs)), Some((1, 3)));
    db.close().await;
}

#[tokio::test]
async fn a_run_page_shows_its_rounds_to_anyone_unless_the_profile_is_private() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let (_, other) = public_user(&ctx, &db, 2).await;
    let mut rounds = clean_classic(&ctx);
    rounds[0].hints = 1;
    rounds[1].variant = 2;
    rounds[2].named = false;
    let start = start_req("classic", "be", "all");
    let posted = post_at(&ctx, &me, start, rounds, 60_000, base())
        .await
        .unwrap();

    let view = silhouettes::run(&ctx, &Subject::Anonymous, posted.run.id)
        .await
        .unwrap();
    assert_eq!(view.user.uid, uid(&me));
    assert_eq!(view.rounds.len(), 10);
    let first: Vec<_> = view.rounds[..3]
        .iter()
        .map(|r| (r.variant, r.hints, r.named, r.points))
        .collect();
    assert_eq!(
        first,
        vec![(1, 1, true, 2), (2, 0, true, 3), (1, 0, false, 0)]
    );

    let request: UpdateSettingsRequest =
        serde_json::from_value(json!({ "public_profile": false })).unwrap();
    update_settings(&ctx, &me, &request).await.unwrap();
    for viewer in [&Subject::Anonymous, &other] {
        let hidden = silhouettes::run(&ctx, viewer, posted.run.id).await;
        assert!(matches!(hidden, Err(AppError::NotFound(_))), "{hidden:?}");
    }
    assert!(silhouettes::run(&ctx, &me, posted.run.id).await.is_ok());
    let missing = silhouettes::run(&ctx, &me, uuid::Uuid::nil()).await;
    assert!(matches!(missing, Err(AppError::NotFound(_))), "{missing:?}");
    db.close().await;
}

#[tokio::test]
async fn elite_two_art_is_refused_for_operators_that_never_reach_it() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let three = of_stars(&ctx, "b", 3);
    let mut rounds = clean_classic(&ctx);
    rounds[0] = named(&three[0]);
    let start = || start_req("classic", "be", "all");
    let mut three_star_e2 = rounds.clone();
    three_star_e2[0].variant = 2;
    let msg = bad_request(post_at(&ctx, &me, start(), three_star_e2, 30_000, base()).await);
    assert!(msg.contains("no Elite 2 art"), "{msg}");
    let mut six_star_e2 = rounds.clone();
    six_star_e2[1].variant = 2;
    post_at(&ctx, &me, start(), six_star_e2, 30_000, base())
        .await
        .unwrap();

    let no_base = || start_req("classic", "eo", "all");
    let msg = bad_request(post_at(&ctx, &me, no_base(), rounds, 30_000, base()).await);
    assert!(
        msg.contains("not in this run's pool") || msg.contains("no base art"),
        "{msg}"
    );
    let elite: Vec<SilhouetteRoundInput> = clean_classic(&ctx)
        .into_iter()
        .map(|r| SilhouetteRoundInput { variant: 2, ..r })
        .collect();
    post_at(&ctx, &me, no_base(), elite, 30_000, base())
        .await
        .unwrap();
    db.close().await;
}

#[tokio::test]
async fn a_difficulty_run_draws_from_its_tier_frozen_for_the_day_it_started() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let t0 = base();
    let lists = tier_lists(&ctx, Some(EN), t0).await.unwrap();
    assert_eq!(lists.date, t0.date_naive().to_string());
    let total = roster(&ctx, EN).unwrap().len();
    let sizes = [lists.easy.len(), lists.medium.len(), lists.hard.len()];
    assert_eq!(sizes.iter().sum::<usize>(), total);
    assert!(
        sizes.iter().all(|&n| n.abs_diff(total / 3) <= 1),
        "{sizes:?}"
    );

    let hard: HashSet<String> = lists.hard.iter().cloned().collect();
    let started = silhouettes::start_at(&ctx, start_req("classic", "b", "hard"), t0)
        .await
        .unwrap();
    let payload = verify_token(common::JWT_SECRET, &started.token).unwrap();
    assert_eq!(payload.d, lists.date);
    assert_eq!(started.drawable as usize, hard.len());

    let rounds: Vec<SilhouetteRoundInput> = drawable_ids(&ctx, "b", Some(&hard))
        .iter()
        .take(10)
        .map(|id| named(id))
        .collect();
    let posted = post_at(
        &ctx,
        &me,
        start_req("classic", "b", "hard"),
        rounds.clone(),
        30_000,
        t0,
    )
    .await
    .unwrap();
    assert_eq!(posted.run.pool, "hard");
    assert_eq!(
        board(&ctx, &me, "classic", "b", "hard").await.entries.len(),
        1
    );

    let mut strays = rounds.clone();
    strays[0] = named(&lists.easy[0]);
    let msg = bad_request(
        post_at(
            &ctx,
            &me,
            start_req("classic", "b", "hard"),
            strays,
            30_000,
            t0,
        )
        .await,
    );
    assert!(msg.contains("not in this run's pool"), "{msg}");

    let yesterday = SilhouetteStartRequest {
        tier_date: Some((t0 - Duration::days(1)).date_naive().to_string()),
        ..start_req("classic", "b", "easy")
    };
    let late = silhouettes::start_at(&ctx, yesterday, t0).await.unwrap();
    let payload = verify_token(common::JWT_SECRET, &late.token).unwrap();
    assert_eq!(payload.d, (t0 - Duration::days(1)).date_naive().to_string());
    db.close().await;
}

#[tokio::test]
async fn statistics_count_what_players_miss_and_who_they_mistake_for_whom() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let mut rounds = clean_classic(&ctx);
    let (target, decoy, second) = (
        rounds[0].id.clone(),
        rounds[1].id.clone(),
        rounds[2].id.clone(),
    );
    rounds[0].named = false;
    rounds[0].wrong = 3;
    rounds[0].guesses = vec![decoy.clone(), "char_000_nobody".into(), second.clone()];
    let at = base() - Duration::days(1);
    post_at(
        &ctx,
        &me,
        start_req("classic", "b", "all"),
        rounds,
        30_000,
        at,
    )
    .await
    .unwrap();

    let now = Utc::now();
    let stats = silhouette_stats::stats(&ctx, Some(EN), now).await.unwrap();
    assert_eq!(stats.rounds, 10);
    assert_eq!(
        stats
            .kinds
            .iter()
            .map(|k| (k.kind.as_str(), k.plays, k.named))
            .collect::<Vec<_>>(),
        vec![("b", 10, 9)]
    );
    let hardest = &stats.operators[0];
    assert_eq!(
        (hardest.id.as_str(), hardest.plays, hardest.named),
        (target.as_str(), 1, 0)
    );
    assert_eq!(hardest.wrong, 3);
    let mut want = vec![decoy.clone(), second.clone()];
    want.sort();
    let got: Vec<(String, i64)> = hardest
        .mistaken_for
        .iter()
        .map(|c| (c.id.clone(), c.times))
        .collect();
    assert_eq!(got, want.into_iter().map(|id| (id, 1)).collect::<Vec<_>>());
    assert_eq!(
        hardest.tier, "hard",
        "the only miss in the record is today's hardest"
    );
    let lists = tier_lists(&ctx, Some(EN), now).await.unwrap();
    assert!(lists.hard.contains(&target));
    db.close().await;
}

#[tokio::test]
async fn one_player_counts_for_a_few_rounds_of_an_operator_however_many_they_throw() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, thrower) = public_user(&ctx, &db, 1).await;
    let (_, honest) = public_user(&ctx, &db, 2).await;
    let clean = clean_classic(&ctx);
    let (target, decoy) = (clean[0].id.clone(), clean[1].id.clone());
    let at = base() - Duration::days(1);
    let runs = silhouette_stats::USER_ROUND_CAP + 3;
    for i in 0..runs {
        let mut rounds = clean.clone();
        rounds[0].named = false;
        rounds[0].wrong = 1;
        rounds[0].guesses = vec![decoy.clone()];
        let when = at + Duration::minutes(i * 5);
        post_at(
            &ctx,
            &thrower,
            start_req("classic", "b", "all"),
            rounds,
            30_000,
            when,
        )
        .await
        .unwrap();
    }
    let when = at + Duration::minutes(runs * 5);
    post_at(
        &ctx,
        &honest,
        start_req("classic", "b", "all"),
        clean.clone(),
        30_000,
        when,
    )
    .await
    .unwrap();

    let stats = silhouette_stats::stats(&ctx, Some(EN), Utc::now())
        .await
        .unwrap();
    let op = stats.operators.iter().find(|o| o.id == target).unwrap();
    assert_eq!(
        (op.plays, op.named, op.wrong),
        (
            silhouette_stats::USER_ROUND_CAP + 1,
            1,
            silhouette_stats::USER_ROUND_CAP
        ),
        "the thrower's {runs} misses count as {} rounds",
        silhouette_stats::USER_ROUND_CAP
    );
    assert_eq!(
        op.mistaken_for
            .iter()
            .map(|c| (c.id.clone(), c.times))
            .collect::<Vec<_>>(),
        vec![(decoy, 1)],
        "a confusion counts players, not rounds"
    );
    db.close().await;
}

#[tokio::test]
async fn a_days_tiers_hold_when_the_roster_changes_during_it() {
    let Some((ctx, db, _)) = common::context_with_data().await else {
        return;
    };
    let (_, me) = public_user(&ctx, &db, 1).await;
    let mut rounds = clean_classic(&ctx);
    rounds[0].named = false;
    rounds[0].wrong = 3;
    post_at(
        &ctx,
        &me,
        start_req("classic", "b", "all"),
        rounds,
        30_000,
        base() - Duration::days(1),
    )
    .await
    .unwrap();
    let day = base().date_naive();
    let before = roster(&ctx, EN).unwrap();
    let first = silhouette_stats::tiers(&ctx, EN, &before, day)
        .await
        .unwrap();
    let mut after = before.clone();
    for i in 0..9 {
        after.insert(format!("char_9{i:03}_new"), 6);
    }
    let second = silhouette_stats::tiers(&ctx, EN, &after, day)
        .await
        .unwrap();
    assert_eq!(
        (&first.easy, &first.medium, &first.hard),
        (&second.easy, &second.medium, &second.hard)
    );
    assert!(
        [&second.easy, &second.medium, &second.hard]
            .iter()
            .all(|t| !t.contains("char_9000_new")),
        "an operator added mid-day joins tomorrow's tiers"
    );
    db.close().await;
}

#[test]
fn with_cn_is_a_no_op_on_cn_data_and_old_tokens_read_as_without() {
    assert!(with_cn_for(EN, true));
    assert!(!with_cn_for(EN, false));
    assert!(!with_cn_for(Server::CN, true));
    assert!(!with_cn_for(Server::Bilibili, true));
    let old: SilhouetteTokenPayload = serde_json::from_value(json!({
        "v": 2, "n": "ab", "s": "en", "m": "classic", "a": "b", "p": "all", "d": "", "t": 0
    }))
    .unwrap();
    assert!(!old.c);
    assert_eq!(old.k, None);
}

async fn with_cn_board(
    ctx: &AppContext,
    subject: &Subject,
    with_cn: bool,
) -> SilhouetteLeaderboard {
    let query = BoardQuery {
        server: Some(EN),
        mode: "classic",
        art: "b",
        pool: "all",
        with_cn,
        sort: "best",
        limit: None,
    };
    silhouettes::leaderboard(ctx, subject, query).await.unwrap()
}

#[tokio::test]
async fn a_with_cn_run_draws_cn_only_operators_and_ranks_on_its_own_board() {
    let Some((ctx, db)) = common::context_with_cn_data().await else {
        return;
    };
    let en = roster(&ctx, EN).unwrap();
    let both = run_roster(&ctx, EN, true).unwrap();
    assert_eq!(both.tier_roster, en);
    let mut cn_only: Vec<&String> = both
        .roster
        .keys()
        .filter(|id| !en.contains_key(*id))
        .collect();
    cn_only.sort();
    let newcomer = *cn_only.first().expect("CN has operators EN does not");
    for (wearer, skins) in &both.outfits {
        if en.contains_key(wearer) {
            assert_eq!(
                Some(skins),
                outfits(&ctx, EN).unwrap().get(wearer),
                "{wearer} keeps its own outfits"
            );
        }
    }

    let t0 = base();
    let with_cn = SilhouetteStartRequest {
        with_cn: Some(true),
        ..start_req("classic", "b", "all")
    };
    let started = silhouettes::start_at(&ctx, with_cn.clone(), t0)
        .await
        .unwrap();
    let payload = verify_token(common::JWT_SECRET, &started.token).unwrap();
    assert!(payload.c);
    assert_eq!(payload.k, Some(started.drawable as u32));
    assert_eq!(started.drawable as usize, both.roster.len());
    let plain = silhouettes::start_at(&ctx, start_req("classic", "b", "all"), t0)
        .await
        .unwrap();
    assert!(!verify_token(common::JWT_SECRET, &plain.token).unwrap().c);
    assert!(plain.drawable < started.drawable);

    let (_, me) = public_user(&ctx, &db, 1).await;
    let mut rounds = clean_classic(&ctx);
    rounds[9] = named(newcomer);
    let msg = bad_request(
        post_at(
            &ctx,
            &me,
            start_req("classic", "b", "all"),
            rounds.clone(),
            60_000,
            t0,
        )
        .await,
    );
    assert!(msg.contains("is not in this run's pool"), "{msg}");

    let posted = post_at(
        &ctx,
        &me,
        with_cn,
        rounds,
        60_000,
        t0 + Duration::minutes(5),
    )
    .await
    .unwrap();
    assert!(posted.run.with_cn);
    assert_eq!((posted.rank, posted.rank_total), (1, 1));
    assert!(with_cn_board(&ctx, &me, false).await.entries.is_empty());
    let board = with_cn_board(&ctx, &me, true).await;
    assert_eq!(board.entries.len(), 1);
    assert!(board.entries[0].run.with_cn);
    db.close().await;
}
