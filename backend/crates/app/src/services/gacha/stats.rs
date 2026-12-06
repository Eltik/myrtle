use std::time::Duration;

use myrtle_db::repos::gacha::{self, OperatorPullsRow, RateCountsRow, SharedTotalsRow};
use serde::{Deserialize, Serialize};

use crate::{AppContext, AppError, Subject};

pub const GLOBAL_STATS_KEY: &str = "gacha:global_stats";
pub const PER_BANNER_STATS_KEY: &str = "gacha:per_banner_stats";
pub const SHARED_STATS_PREFIX: &str = "gacha:";
pub const GLOBAL_STATS_TTL: Duration = Duration::from_mins(5);
pub const ENHANCED_STATS_TTL: Duration = Duration::from_mins(10);
pub const PER_BANNER_STATS_TTL: Duration = Duration::from_mins(10);
pub const TOP_N_SIZES: [u32; 3] = [10, 20, 50];
pub const RATE_DISTRIBUTION_KEY: &str = "gacha:rate_distribution";
pub const RATE_DISTRIBUTION_TTL: Duration = Duration::from_mins(10);
pub const RATE_MIN_PULLS: i64 = 300;
pub const SIX_STAR_BUCKET_BP: i64 = 25;
pub const FIVE_STAR_BUCKET_BP: i64 = 50;
const DAY_NAMES: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

#[must_use]
pub fn enhanced_stats_key(top_n: u32, include_timing: bool) -> String {
    format!("gacha:enhanced_stats:{top_n}:{include_timing}")
}

#[must_use]
pub fn snap_top_n(requested: Option<u32>) -> u32 {
    let n = requested.unwrap_or(20);
    TOP_N_SIZES
        .into_iter()
        .find(|&size| n <= size)
        .unwrap_or(TOP_N_SIZES[TOP_N_SIZES.len() - 1])
}

pub async fn flush_shared_stats(ctx: &AppContext) {
    ctx.cache.invalidate_prefix(SHARED_STATS_PREFIX).await;
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GlobalGachaStats {
    #[ts(type = "number")]
    pub total_pulls: i64,
    #[ts(type = "number")]
    pub total_users: i64,
    pub six_star_rate: f64,
    pub five_star_rate: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CollectiveStats {
    #[ts(type = "number")]
    pub total_pulls: i64,
    #[ts(type = "number")]
    pub total_users: i64,
    #[ts(type = "number")]
    pub total_six_stars: i64,
    #[ts(type = "number")]
    pub total_five_stars: i64,
    #[ts(type = "number")]
    pub total_four_stars: i64,
    #[ts(type = "number")]
    pub total_three_stars: i64,
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(type = "number | null")]
    pub first_pull_at: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PullRates {
    pub six_star_rate: f64,
    pub five_star_rate: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct OperatorPopularity {
    pub char_id: String,
    pub char_name: String,
    pub rarity: i16,
    #[ts(type = "number")]
    pub pull_count: i64,
    pub percentage: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct HourlyPullData {
    pub hour: i32,
    #[ts(type = "number")]
    pub pull_count: i64,
    pub percentage: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DayOfWeekPullData {
    pub day: i32,
    pub day_name: String,
    #[ts(type = "number")]
    pub pull_count: i64,
    pub percentage: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct DatePullData {
    pub date: String,
    #[ts(type = "number")]
    pub pull_count: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct PullTimingData {
    pub by_hour: Vec<HourlyPullData>,
    pub by_day_of_week: Vec<DayOfWeekPullData>,
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub by_date: Option<Vec<DatePullData>>,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GachaEnhancedStats {
    pub collective_stats: CollectiveStats,
    pub pull_rates: PullRates,
    pub most_common_operators: Vec<OperatorPopularity>,
    pub average_pulls_to_six_star: f64,
    pub average_pulls_to_five_star: f64,
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pull_timing: Option<PullTimingData>,
    pub computed_at: String,
    pub cached: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct BannerPullStat {
    pub pool_id: String,
    #[ts(type = "number")]
    pub pull_count: i64,
    #[ts(type = "number")]
    pub six_star_count: i64,
    #[ts(type = "number")]
    pub five_star_count: i64,
    #[ts(type = "number")]
    pub user_count: i64,
}

fn share(part: i64, whole: i64) -> f64 {
    if whole > 0 {
        part as f64 / whole as f64
    } else {
        0.0
    }
}

pub async fn global_stats(ctx: &AppContext) -> Result<GlobalGachaStats, AppError> {
    if let Some(cached) = ctx.cache.get_json(GLOBAL_STATS_KEY).await {
        return Ok(cached);
    }
    let totals = gacha::shared_totals(&mut *ctx.db.conn().await?).await?;
    let result = GlobalGachaStats {
        total_pulls: totals.total_pulls,
        total_users: totals.total_users,
        six_star_rate: share(totals.six_star_count, totals.total_pulls),
        five_star_rate: share(totals.five_star_count, totals.total_pulls),
    };
    ctx.cache
        .set_json(GLOBAL_STATS_KEY, &result, GLOBAL_STATS_TTL)
        .await;
    Ok(result)
}

pub async fn enhanced_stats(
    ctx: &AppContext,
    top_n: Option<u32>,
    include_timing: bool,
) -> Result<GachaEnhancedStats, AppError> {
    let top_n = snap_top_n(top_n);
    let key = enhanced_stats_key(top_n, include_timing);
    if let Some(mut cached) = ctx.cache.get_json::<GachaEnhancedStats>(&key).await {
        cached.cached = true;
        return Ok(cached);
    }
    let mut conn = ctx.db.conn().await?;
    let totals = gacha::shared_totals(&mut conn).await?;
    let operators = gacha::shared_top_operators(&mut conn, i64::from(top_n)).await?;
    let timing = if include_timing {
        let hours = gacha::shared_pulls_by_hour(&mut conn).await?;
        let days = gacha::shared_pulls_by_weekday(&mut conn).await?;
        let dates = gacha::shared_pulls_by_date(&mut conn).await?;
        let total = totals.total_pulls;
        Some(PullTimingData {
            by_hour: hours
                .into_iter()
                .map(|r| HourlyPullData {
                    hour: r.hour,
                    pull_count: r.pull_count,
                    percentage: share(r.pull_count, total),
                })
                .collect(),
            by_day_of_week: days
                .into_iter()
                .map(|r| DayOfWeekPullData {
                    day: r.day,
                    day_name: usize::try_from(r.day)
                        .ok()
                        .and_then(|d| DAY_NAMES.get(d))
                        .copied()
                        .unwrap_or("")
                        .to_owned(),
                    pull_count: r.pull_count,
                    percentage: share(r.pull_count, total),
                })
                .collect(),
            by_date: Some(
                dates
                    .into_iter()
                    .map(|r| DatePullData {
                        date: r.date,
                        pull_count: r.pull_count,
                    })
                    .collect(),
            ),
        })
    } else {
        None
    };
    drop(conn);
    let result = shape_enhanced(&totals, operators, timing);
    ctx.cache.set_json(&key, &result, ENHANCED_STATS_TTL).await;
    Ok(result)
}

#[must_use]
pub fn shape_enhanced(
    totals: &SharedTotalsRow,
    operators: Vec<OperatorPullsRow>,
    pull_timing: Option<PullTimingData>,
) -> GachaEnhancedStats {
    let total = totals.total_pulls;
    let per = |count: i64| {
        if count > 0 {
            total as f64 / count as f64
        } else {
            0.0
        }
    };
    GachaEnhancedStats {
        collective_stats: CollectiveStats {
            total_pulls: total,
            total_users: totals.total_users,
            total_six_stars: totals.six_star_count,
            total_five_stars: totals.five_star_count,
            total_four_stars: totals.four_star_count,
            total_three_stars: totals.three_star_count,
            first_pull_at: totals.first_pull_at,
        },
        pull_rates: PullRates {
            six_star_rate: share(totals.six_star_count, total),
            five_star_rate: share(totals.five_star_count, total),
        },
        most_common_operators: operators
            .into_iter()
            .map(|r| OperatorPopularity {
                char_id: r.char_id,
                char_name: String::new(),
                rarity: r.rarity,
                pull_count: r.pull_count,
                percentage: share(r.pull_count, total),
            })
            .collect(),
        average_pulls_to_six_star: per(totals.six_star_count),
        average_pulls_to_five_star: per(totals.five_star_count),
        pull_timing,
        computed_at: chrono::Utc::now().to_rfc3339(),
        cached: false,
    }
}

pub async fn per_banner_stats(ctx: &AppContext) -> Result<Vec<BannerPullStat>, AppError> {
    if let Some(cached) = ctx.cache.get_json(PER_BANNER_STATS_KEY).await {
        return Ok(cached);
    }
    let rows = gacha::shared_banner_totals(&mut *ctx.db.conn().await?).await?;
    let result: Vec<BannerPullStat> = rows
        .into_iter()
        .map(|r| BannerPullStat {
            pool_id: r.pool_id,
            pull_count: r.pull_count,
            six_star_count: r.six_star_count,
            five_star_count: r.five_star_count,
            user_count: r.user_count,
        })
        .collect();
    ctx.cache
        .set_json(PER_BANNER_STATS_KEY, &result, PER_BANNER_STATS_TTL)
        .await;
    Ok(result)
}

#[derive(Debug, Clone, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct GachaRateDistribution {
    #[ts(type = "number")]
    pub min_pulls: i64,
    #[ts(type = "number")]
    pub counted_users: i64,
    pub six_star: RateHistogram,
    pub five_star: RateHistogram,
    pub caller: Option<CallerRates>,
    pub computed_at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RateHistogram {
    pub bucket_width_pct: f64,
    pub buckets: Vec<RateBucket>,
    pub min_pct: Option<f64>,
    pub median_pct: Option<f64>,
    pub max_pct: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RateBucket {
    pub from_pct: f64,
    pub to_pct: f64,
    #[ts(type = "number")]
    pub count: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct CallerRates {
    #[ts(type = "number")]
    pub pulls: i64,
    #[ts(type = "number")]
    pub six_star_count: i64,
    #[ts(type = "number")]
    pub five_star_count: i64,
    pub six_star_pct: Option<f64>,
    pub five_star_pct: Option<f64>,
    pub meets_threshold: bool,
    /// Sharing stats with stored pulls, the population's settings
    pub included: bool,
    pub six_star_rank: Option<RateRank>,
    pub five_star_rank: Option<RateRank>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ts_rs::TS)]
#[ts(export)]
#[serde(rename_all = "camelCase")]
pub struct RateRank {
    #[ts(type = "number")]
    pub below: i64,
    #[ts(type = "number")]
    pub counted: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RatePopulation {
    pub distribution: GachaRateDistribution,
    pub six_star_pcts: Vec<f64>,
    pub five_star_pcts: Vec<f64>,
}

fn rate_pct(count: i64, pulls: i64) -> Option<f64> {
    (pulls > 0).then(|| count as f64 * 100.0 / pulls as f64)
}

const fn median(sorted: &[f64]) -> Option<f64> {
    let n = sorted.len();
    match n {
        0 => None,
        _ if n % 2 == 1 => Some(sorted[n / 2]),
        _ => Some(f64::midpoint(sorted[n / 2 - 1], sorted[n / 2])),
    }
}

fn histogram(
    counts: impl Iterator<Item = (i64, i64)>,
    width_bp: i64,
    sorted: &[f64],
) -> RateHistogram {
    let mut buckets: Vec<i64> = Vec::new();
    for (count, pulls) in counts.filter(|&(_, pulls)| pulls > 0) {
        let index = usize::try_from(count * 10_000 / (pulls * width_bp)).unwrap_or(0);
        if buckets.len() <= index {
            buckets.resize(index + 1, 0);
        }
        buckets[index] += 1;
    }
    let pct = |index: usize| (index as i64 * width_bp) as f64 / 100.0;
    RateHistogram {
        bucket_width_pct: width_bp as f64 / 100.0,
        buckets: buckets
            .into_iter()
            .enumerate()
            .map(|(i, count)| RateBucket {
                from_pct: pct(i),
                to_pct: pct(i + 1),
                count,
            })
            .collect(),
        min_pct: sorted.first().copied(),
        median_pct: median(sorted),
        max_pct: sorted.last().copied(),
    }
}

fn sorted_pcts(rows: &[RateCountsRow], count: fn(&RateCountsRow) -> i64) -> Vec<f64> {
    let mut pcts: Vec<f64> = rows
        .iter()
        .filter_map(|r| rate_pct(count(r), r.pulls))
        .collect();
    pcts.sort_by(f64::total_cmp);
    pcts
}

#[must_use]
pub fn rate_population(rows: &[RateCountsRow]) -> RatePopulation {
    let six_star_pcts = sorted_pcts(rows, |r| r.six_star_count);
    let five_star_pcts = sorted_pcts(rows, |r| r.five_star_count);
    RatePopulation {
        distribution: GachaRateDistribution {
            min_pulls: RATE_MIN_PULLS,
            counted_users: rows.len() as i64,
            six_star: histogram(
                rows.iter().map(|r| (r.six_star_count, r.pulls)),
                SIX_STAR_BUCKET_BP,
                &six_star_pcts,
            ),
            five_star: histogram(
                rows.iter().map(|r| (r.five_star_count, r.pulls)),
                FIVE_STAR_BUCKET_BP,
                &five_star_pcts,
            ),
            caller: None,
            computed_at: chrono::Utc::now().to_rfc3339(),
        },
        six_star_pcts,
        five_star_pcts,
    }
}

fn rank(sorted: &[f64], own: Option<f64>) -> Option<RateRank> {
    let own = own?;
    Some(RateRank {
        below: sorted.partition_point(|&p| p < own) as i64,
        counted: sorted.len() as i64,
    })
}

#[must_use]
pub fn caller_rates(
    population: &RatePopulation,
    own: RateCountsRow,
    included: bool,
) -> CallerRates {
    let six_star_pct = rate_pct(own.six_star_count, own.pulls);
    let five_star_pct = rate_pct(own.five_star_count, own.pulls);
    let meets_threshold = own.pulls >= population.distribution.min_pulls;
    let ranked = included && meets_threshold;
    CallerRates {
        pulls: own.pulls,
        six_star_count: own.six_star_count,
        five_star_count: own.five_star_count,
        six_star_pct,
        five_star_pct,
        meets_threshold,
        included,
        six_star_rank: rank(&population.six_star_pcts, six_star_pct.filter(|_| ranked)),
        five_star_rank: rank(&population.five_star_pcts, five_star_pct.filter(|_| ranked)),
    }
}

pub async fn rate_distribution(
    ctx: &AppContext,
    subject: &Subject,
) -> Result<GachaRateDistribution, AppError> {
    let population = if let Some(cached) = ctx.cache.get_json(RATE_DISTRIBUTION_KEY).await {
        cached
    } else {
        let rows = gacha::shared_rate_counts(&mut *ctx.db.conn().await?, RATE_MIN_PULLS).await?;
        let population = rate_population(&rows);
        ctx.cache
            .set_json(RATE_DISTRIBUTION_KEY, &population, RATE_DISTRIBUTION_TTL)
            .await;
        population
    };
    let caller = match subject.user_id() {
        Some(user) => {
            let (own, included) = gacha::user_rate_counts(&mut *ctx.db.conn().await?, user).await?;
            Some(caller_rates(&population, own, included))
        }
        None => None,
    };
    Ok(GachaRateDistribution {
        caller,
        ..population.distribution
    })
}
