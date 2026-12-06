import type { CallerRates } from "#/types/generated/CallerRates";
import type { GachaRateDistribution } from "#/types/generated/GachaRateDistribution";
import type { RateHistogram } from "#/types/generated/RateHistogram";

function histogram(from: number, width: number, counts: number[], stats: [number, number, number]): RateHistogram {
    return {
        bucketWidthPct: width,
        buckets: counts.map((count, i) => ({ fromPct: Number((from + i * width).toFixed(4)), toPct: Number((from + (i + 1) * width).toFixed(4)), count })),
        minPct: stats[0],
        medianPct: stats[1],
        maxPct: stats[2],
    };
}

export const COUNTED = 1361;
export const SIX_STAR_COUNTS = [2, 13, 57, 116, 197, 262, 259, 201, 117, 71, 35, 20, 6, 2, 2, 1];
export const FIVE_STAR_COUNTS = [2, 2, 26, 52, 100, 165, 217, 246, 239, 139, 87, 36, 30, 10, 4, 5, 1];

/** The live figures. */
export function rateFixture(caller: CallerRates | null = null, counted = COUNTED): GachaRateDistribution {
    return {
        minPulls: 300,
        countedUsers: counted,
        sixStar: histogram(1.25, 0.25, SIX_STAR_COUNTS, [1.2903, 2.7837, 5.0445]),
        fiveStar: histogram(5.5, 0.5, FIVE_STAR_COUNTS, [5.9172, 9.2357, 13.6735]),
        caller,
        computedAt: "2026-12-05T03:00:00Z",
    };
}

const RANKS = { sixStarRank: { below: 905, counted: COUNTED }, fiveStarRank: { below: 760, counted: COUNTED } };

export const PLACED: CallerRates = { pulls: 1240, sixStarCount: 38, fiveStarCount: 118, sixStarPct: 3.0645, fiveStarPct: 9.5161, meetsThreshold: true, included: true, ...RANKS };

export const UNPLACED: CallerRates = { pulls: 120, sixStarCount: 4, fiveStarCount: 11, sixStarPct: 3.3333, fiveStarPct: 9.1667, meetsThreshold: false, included: true, sixStarRank: null, fiveStarRank: null };

export const EXCLUDED: CallerRates = { ...PLACED, included: false, sixStarRank: null, fiveStarRank: null };

export const EXCLUDED_UNPLACED: CallerRates = { ...UNPLACED, included: false };

/** Ranks a backend should have nulled; the panel must not show them anyway. */
export const EXCLUDED_WITH_RANKS: CallerRates = { ...PLACED, included: false };
export const UNPLACED_WITH_RANKS: CallerRates = { ...UNPLACED, ...RANKS };

/** The single highest rate of 1,361. */
export const TOP_RANKED: CallerRates = { ...PLACED, sixStarPct: 5.0445, sixStarRank: { below: COUNTED - 1, counted: COUNTED } };
