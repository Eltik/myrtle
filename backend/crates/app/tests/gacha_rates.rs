#![allow(clippy::unwrap_used)]

mod common;

use myrtle_app::Subject;
use myrtle_app::services::gacha::stats::{
    self, RATE_DISTRIBUTION_KEY, RATE_MIN_PULLS, RateBucket, RateRank,
};
use myrtle_db::Conn;
use myrtle_db::repos::gacha::{self as gacha_repo, RateCountsRow};
use myrtle_types::{Role, Server, UserId};
use serde_json::{Value, json};

async fn store(conn: &mut Conn, user: UserId, pulls: &Value) {
    let outcome = gacha_repo::insert_batch(conn, user, pulls).await.unwrap();
    assert_eq!(outcome, gacha_repo::BatchOutcome::Stored);
}

async fn sharing(conn: &mut Conn, user: UserId) {
    sqlx::query(
        "INSERT INTO user_settings (user_id, store_gacha, share_stats) VALUES ($1, true, true)",
    )
    .bind(user.0)
    .execute(conn)
    .await
    .unwrap();
}

const fn counts(pulls: i64, six: i64, five: i64) -> RateCountsRow {
    RateCountsRow {
        pulls,
        six_star_count: six,
        five_star_count: five,
    }
}

const fn bucket(from_pct: f64, to_pct: f64, count: i64) -> RateBucket {
    RateBucket {
        from_pct,
        to_pct,
        count,
    }
}

#[test]
fn histograms_use_fixed_buckets_from_zero_and_exact_edges() {
    let rows = [
        counts(400, 8, 32),
        counts(400, 9, 34),
        counts(300, 6, 26),
        counts(1000, 33, 80),
    ];
    let population = stats::rate_population(&rows);
    let d = &population.distribution;
    assert_eq!((d.min_pulls, d.counted_users), (RATE_MIN_PULLS, 4));

    let six = &d.six_star;
    assert!((six.bucket_width_pct - 0.25).abs() < f64::EPSILON);
    assert_eq!(six.buckets.len(), 14, "0% up to the 3.25-3.5% bucket");
    assert_eq!(six.buckets[8], bucket(2.0, 2.25, 2));
    assert_eq!(
        six.buckets[9],
        bucket(2.25, 2.5, 1),
        "a rate on an edge opens the next bucket"
    );
    assert_eq!(six.buckets[13], bucket(3.25, 3.5, 1));
    assert_eq!(six.buckets.iter().map(|b| b.count).sum::<i64>(), 4);
    assert_eq!((six.min_pct, six.max_pct), (Some(2.0), Some(3.3)));
    assert_eq!(six.median_pct, Some(2.125));

    let five = &d.five_star;
    assert!((five.bucket_width_pct - 0.5).abs() < f64::EPSILON);
    assert_eq!(five.buckets.last().unwrap(), &bucket(8.5, 9.0, 2));
    assert_eq!(five.median_pct, Some(8.25));
}

#[test]
fn an_odd_population_takes_its_middle_rate_as_the_median() {
    let three = [counts(300, 3, 30), counts(300, 15, 30), counts(300, 6, 30)];
    assert_eq!(
        stats::rate_population(&three)
            .distribution
            .six_star
            .median_pct,
        Some(2.0)
    );
    let five = [
        counts(300, 3, 30),
        counts(300, 30, 30),
        counts(300, 9, 30),
        counts(300, 6, 30),
        counts(300, 12, 30),
    ];
    assert_eq!(
        stats::rate_population(&five)
            .distribution
            .six_star
            .median_pct,
        Some(3.0)
    );
}

#[test]
fn an_empty_population_has_no_buckets_or_summary() {
    let population = stats::rate_population(&[]);
    let six = &population.distribution.six_star;
    assert!(six.buckets.is_empty());
    assert_eq!(
        (six.min_pct, six.median_pct, six.max_pct),
        (None, None, None)
    );
}

#[test]
fn a_caller_is_ranked_by_strictly_lower_rates_only_over_the_threshold() {
    let rows = [counts(400, 8, 30), counts(400, 8, 40), counts(500, 5, 50)];
    let population = stats::rate_population(&rows);

    let ranked = stats::caller_rates(&population, counts(800, 16, 80), true);
    assert!(ranked.meets_threshold);
    assert_eq!(ranked.six_star_pct, Some(2.0));
    assert_eq!(
        ranked.six_star_rank,
        Some(RateRank {
            below: 1,
            counted: 3
        }),
        "the two equal 2% rates are not below"
    );
    assert_eq!(
        ranked.five_star_rank,
        Some(RateRank {
            below: 1,
            counted: 3
        })
    );

    let short = stats::caller_rates(&population, counts(299, 10, 10), true);
    assert!(!short.meets_threshold);
    assert!(short.six_star_pct.is_some());
    assert_eq!((short.six_star_rank, short.five_star_rank), (None, None));

    let none = stats::caller_rates(&population, counts(0, 0, 0), true);
    assert_eq!((none.six_star_pct, none.six_star_rank), (None, None));

    let outside = stats::caller_rates(&population, counts(800, 16, 80), false);
    assert!(outside.meets_threshold && !outside.included);
    assert_eq!(outside.six_star_pct, Some(2.0));
    assert_eq!(
        (outside.six_star_rank, outside.five_star_rank),
        (None, None)
    );
}

fn pulls(count: usize, six_every: usize, gacha_type: &str, at: i64) -> Value {
    let rows: Vec<Value> = (0..count)
        .map(|i| {
            let rarity = if i % six_every == 0 { 6 } else { 3 };
            json!({
                "char_id": format!("c{rarity}"), "pool_id": gacha_type, "rarity": rarity,
                "pull_timestamp": at + i64::try_from(i).unwrap(), "pool_name": gacha_type,
                "gacha_type": gacha_type, "batch_index": 0,
            })
        })
        .collect();
    Value::Array(rows)
}

#[tokio::test]
async fn rate_distribution_counts_sharers_and_ranks_the_caller() {
    let (ctx, db) = common::context().await;
    let regular = db.user(8801, Server::EN).await;
    let starter_heavy = db.user(8802, Server::EN).await;
    let private = db.user(8803, Server::EN).await;
    let unstored = db.user(8804, Server::EN).await;
    {
        let mut conn = ctx.db.conn().await.unwrap();
        sharing(&mut conn, regular).await;
        sharing(&mut conn, starter_heavy).await;
        store(&mut conn, regular, &pulls(300, 50, "limited", 1_000)).await;
        store(&mut conn, starter_heavy, &pulls(290, 50, "normal", 1_000)).await;
        store(&mut conn, starter_heavy, &pulls(20, 1, "boot", 5_000)).await;
        let mut legacy = pulls(20, 1, "regular", 9_000);
        for row in legacy.as_array_mut().unwrap() {
            row["pool_id"] = json!("BOOT_0_1_3");
        }
        store(&mut conn, starter_heavy, &legacy).await;
        for user in [private, unstored] {
            sharing(&mut conn, user).await;
            store(&mut conn, user, &pulls(400, 50, "limited", 1_000)).await;
        }
        let off = [("share_stats", private), ("store_gacha", unstored)];
        for (flag, user) in off {
            let sql = format!("UPDATE user_settings SET {flag} = false WHERE user_id = $1");
            sqlx::query(sqlx::AssertSqlSafe(sql))
                .bind(user.0)
                .execute(&mut *conn)
                .await
                .unwrap();
        }
    }

    let anonymous = stats::rate_distribution(&ctx, &Subject::Anonymous)
        .await
        .unwrap();
    assert_eq!(
        anonymous.counted_users, 1,
        "starter pulls do not lift a user over the floor"
    );
    assert!(anonymous.caller.is_none());
    assert!(ctx.cache.get(RATE_DISTRIBUTION_KEY).await.is_some());

    let caller = common::user(&ctx, starter_heavy, Role::User).await;
    let mine = stats::rate_distribution(&ctx, &caller)
        .await
        .unwrap()
        .caller
        .unwrap();
    assert_eq!((mine.pulls, mine.six_star_count), (290, 6));
    assert!(!mine.meets_threshold && mine.six_star_rank.is_none());
    assert!(mine.included);

    for user in [private, unstored] {
        let caller = common::user(&ctx, user, Role::User).await;
        let mine = stats::rate_distribution(&ctx, &caller)
            .await
            .unwrap()
            .caller
            .unwrap();
        assert_eq!((mine.pulls, mine.six_star_pct), (400, Some(2.0)));
        assert!(mine.meets_threshold && !mine.included);
        assert_eq!((mine.six_star_rank, mine.five_star_rank), (None, None));
    }

    let caller = common::user(&ctx, regular, Role::User).await;
    let mine = stats::rate_distribution(&ctx, &caller)
        .await
        .unwrap()
        .caller
        .unwrap();
    assert_eq!(
        mine.six_star_rank,
        Some(RateRank {
            below: 0,
            counted: 1
        })
    );
    db.close().await;
}

#[tokio::test]
async fn a_signed_in_call_filling_the_rate_cache_leaves_no_caller_data_behind() {
    let (ctx, db) = common::context().await;
    let user = db.user(8811, Server::EN).await;
    {
        let mut conn = ctx.db.conn().await.unwrap();
        sharing(&mut conn, user).await;
        store(&mut conn, user, &pulls(300, 50, "limited", 1_000)).await;
    }
    let caller = common::user(&ctx, user, Role::User).await;
    let mine = stats::rate_distribution(&ctx, &caller).await.unwrap();
    assert!(mine.caller.is_some());
    assert!(ctx.cache.get(RATE_DISTRIBUTION_KEY).await.is_some());
    let anonymous = stats::rate_distribution(&ctx, &Subject::Anonymous)
        .await
        .unwrap();
    assert!(anonymous.caller.is_none());
    assert_eq!(anonymous.counted_users, 1);
    db.close().await;
}
