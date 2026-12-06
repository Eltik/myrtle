import { formatSharePct } from "#/lib/utils";

export type ShareParts = { kind: "exact" | "under" | "over"; text: string };

const FLOOR = 0.001;
const CEILING = 0.999;

/**
 * 0% and 100% only for exactly none and exactly all; a share that would round
 * onto either prints as under 0.1% or over 99.9%.
 */
export function shareParts(fraction: number, locale: string): ShareParts {
    if (fraction <= 0) return { kind: "exact", text: formatSharePct(0, locale) };
    if (fraction >= 1) return { kind: "exact", text: formatSharePct(1, locale) };
    if (fraction < FLOOR) return { kind: "under", text: fixed(FLOOR, locale) };
    if (fraction > CEILING) return { kind: "over", text: fixed(CEILING, locale) };
    if (fraction >= 0.995) return { kind: "exact", text: fixed(fraction, locale) };
    return { kind: "exact", text: formatSharePct(fraction, locale) };
}

function fixed(fraction: number, locale: string): string {
    return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(fraction);
}
