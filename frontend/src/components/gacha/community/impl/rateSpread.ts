import type { RateHistogram } from "#/types/generated/RateHistogram";
import type { RateRank } from "#/types/generated/RateRank";

/** Buckets are `[fromPct, toPct)`; the last also holds its upper edge, where the highest rate lands. */
export function bucketIndex(histogram: RateHistogram, pct: number | null | undefined): number {
    if (pct == null || !Number.isFinite(pct)) return -1;
    const { buckets } = histogram;
    const last = buckets.length - 1;
    for (let i = 0; i <= last; i++) {
        const b = buckets[i];
        if (pct >= b.fromPct && (pct < b.toPct || (i === last && pct <= b.toPct))) return i;
    }
    return -1;
}

/** Where a rate falls across the bars, 0 at the left edge to 1 at the right; `null` off the chart. */
export function markerFraction(histogram: RateHistogram, pct: number | null | undefined): number | null {
    const index = bucketIndex(histogram, pct);
    const bucket = histogram.buckets[index];
    if (!bucket || pct == null) return null;
    const span = bucket.toPct - bucket.fromPct;
    return (index + (span > 0 ? (pct - bucket.fromPct) / span : 0.5)) / histogram.buckets.length;
}

interface ICallerPlace {
    pct: number;
    meetsThreshold: boolean;
    included: boolean;
}

/** The line for the viewer's own rate: none under the pull minimum; `counted` only when they are one of the players in the bars. */
export function callerMarker(histogram: RateHistogram, you: ICallerPlace | null): { fraction: number; counted: boolean } | null {
    if (!you?.meetsThreshold) return null;
    const fraction = markerFraction(histogram, you.pct);
    return fraction === null ? null : { fraction, counted: you.included };
}

interface IRateBar {
    key: string;
    fromPct: number;
    toPct: number;
    count: number;
    isCaller: boolean;
}

export function rateBars(histogram: RateHistogram, callerPct: number | null): IRateBar[] {
    const mine = bucketIndex(histogram, callerPct);
    return histogram.buckets.map((b, i) => ({ key: b.fromPct.toFixed(4), fromPct: b.fromPct, toPct: b.toPct, count: b.count, isCaller: i === mine }));
}

/** `(counted - below) / counted`: the share at or above the caller, the caller included. */
export function topShare(rank: RateRank | null): number | null {
    if (!rank || rank.counted <= 0) return null;
    return Math.max(0, rank.counted - rank.below) / rank.counted;
}

/** Top shares print with one decimal; one that would round to 0.0% or 100.0% prints as under 0.1% or over 99.9%. */
export const TOP_FLOOR_PCT = 0.1;
export const TOP_CEILING_PCT = 99.9;

export function topShareDisplay(share: number): { kind: "exact" | "under" | "over"; pct: number } {
    const pct = share * 100;
    if (pct >= 100) return { kind: "exact", pct: 100 };
    if (pct < TOP_FLOOR_PCT) return { kind: "under", pct: TOP_FLOOR_PCT };
    if (pct > TOP_CEILING_PCT) return { kind: "over", pct: TOP_CEILING_PCT };
    return { kind: "exact", pct };
}

/** Fixed decimals: the shared share formatter drops them above 10%, printing 9.2% to 13.7% as "9%" to "14%". */
export function ratePercent(pct: number, locale: string, digits = 2): string {
    return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(pct / 100);
}

/** Fewest decimals (at most 3) that write every bucket edge exactly. */
export function edgeDigits(bucketWidthPct: number): number {
    for (let d = 0; d < 3; d++) {
        const scaled = bucketWidthPct * 10 ** d;
        if (Math.abs(scaled - Math.round(scaled)) < 1e-9) return d;
    }
    return 3;
}
