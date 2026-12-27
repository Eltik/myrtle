import { Link } from "@tanstack/react-router";
import { Bar, BarChart, CartesianGrid, DefaultZIndexes, ResponsiveContainer, Tooltip, usePlotArea, XAxis, YAxis, ZIndexLayer } from "recharts";
import { Kicker } from "#/components/ui/kicker";
import { LoadFailed } from "#/components/ui/load-failed";
import type { IGachaRateDistribution } from "#/lib/api/gacha";
import { type TypedRichT, useFormatters, useLocale, useRichT, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { RateHistogram } from "#/types/generated/RateHistogram";
import type { RateRank } from "#/types/generated/RateRank";
import type { messages as sharedMessages } from "../../../../lib/i18n/shared.messages";
import { RARITY_FILL } from "./RarityPanel";
import type { messages } from "./RateSpreadPanel.messages";
import { callerMarker, edgeDigits, rateBars, ratePercent, topShare, topShareDisplay } from "./rateSpread";

type SpreadT = TypedT<typeof messages & typeof sharedMessages>;

interface IRateSpreadPanelProps {
    data: IGachaRateDistribution | null;
    isLoading?: boolean;
    isError?: boolean;
    onRetry?: () => void;
}

const AXIS_TICK = { fontSize: 10, fill: "var(--muted-foreground)" };

export function RateSpreadPanel({ data, isLoading, isError, onRetry }: IRateSpreadPanelProps) {
    const t: SpreadT = useT("gacha");
    if (isError && !data) return <LoadFailed message={t("community.spread.error")} onRetry={onRetry} />;

    const caller = data?.caller ?? null;
    return (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-[18px_18px] sm:p-[22px_24px]" aria-labelledby="rate-spread-heading" aria-busy={isLoading && !data ? true : undefined}>
            <header className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h2 id="rate-spread-heading" className="m-0 font-sans font-semibold text-[15px] text-foreground leading-tight">
                    {t("community.spread.title")}
                </h2>
                {data ? <span className="font-sans text-[12.5px] text-muted-foreground tabular-nums">{t("community.spread.counted", { count: data.countedUsers, min: data.minPulls })}</span> : null}
            </header>

            {!data ? (
                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                    <span className="h-56 rounded-xl bg-muted/60" />
                    <span className="h-56 rounded-xl bg-muted/60" />
                </div>
            ) : data.countedUsers === 0 ? (
                <p className="m-0 font-sans text-[13px] text-muted-foreground">{t("community.spread.empty", { min: data.minPulls })}</p>
            ) : (
                <div className="grid grid-cols-1 gap-x-6 gap-y-6 lg:grid-cols-2">
                    <RateHistogramCard
                        title={t("community.spread.sixStar")}
                        stars={6}
                        histogram={data.sixStar}
                        counted={data.countedUsers}
                        minPulls={data.minPulls}
                        you={caller && caller.sixStarPct != null ? { pct: caller.sixStarPct, rank: caller.sixStarRank, meetsThreshold: caller.meetsThreshold, included: caller.included, pulls: caller.pulls } : null}
                    />
                    <RateHistogramCard
                        title={t("community.spread.fiveStar")}
                        stars={5}
                        histogram={data.fiveStar}
                        counted={data.countedUsers}
                        minPulls={data.minPulls}
                        you={caller && caller.fiveStarPct != null ? { pct: caller.fiveStarPct, rank: caller.fiveStarRank, meetsThreshold: caller.meetsThreshold, included: caller.included, pulls: caller.pulls } : null}
                    />
                </div>
            )}

            <div className="flex flex-col gap-0.5 border-border/60 border-t pt-3 font-sans text-muted-foreground text-xs">
                <span>{t("community.spread.caveat.window")}</span>
                <span>{t("community.spread.caveat.starter")}</span>
                <span>{t("community.spread.caveat.scope")}</span>
            </div>
        </section>
    );
}

interface IYou {
    pct: number;
    rank: RateRank | null;
    meetsThreshold: boolean;
    included: boolean;
    pulls: number;
}

function RateHistogramCard({ title, stars, histogram, counted, minPulls, you }: { title: string; stars: 5 | 6; histogram: RateHistogram; counted: number; minPulls: number; you: IYou | null }) {
    const t: SpreadT = useT("gacha");
    const f = useFormatters();
    const locale = useLocale();
    const digits = edgeDigits(histogram.bucketWidthPct);
    const edge = (pct: number) => ratePercent(pct, locale, digits);
    const rate = (pct: number | null) => (pct == null ? "-" : ratePercent(pct, locale));
    const rt: TypedRichT<typeof messages> = useRichT("gacha");
    const counts = you?.included === true && you.meetsThreshold;
    const bars = rateBars(histogram, counts ? (you?.pct ?? null) : null).map((b) => ({ ...b, label: edge(b.fromPct), from: edge(b.fromPct), to: edge(b.toPct) }));
    const marker = callerMarker(histogram, you);
    const fill = RARITY_FILL[stars];
    const top = counts && you?.rank ? topShare(you.rank) : null;
    const topShown = top === null ? null : topShareDisplay(top);
    const starInk = stars === 6 ? "var(--rarity-6-ink)" : "var(--rarity-5-ink)";

    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span aria-hidden style={{ color: starInk }} className="whitespace-nowrap text-sm tracking-wider">
                    {"★".repeat(stars)}
                </span>
                <h3 className="m-0 font-sans font-semibold text-[13.5px] text-foreground">{title}</h3>
            </div>

            {you ? (
                <div className="flex flex-col gap-0.5 rounded-xl border border-primary/25 bg-primary/6 px-3 py-2 font-sans text-[12.5px] text-foreground leading-snug">
                    <span className="font-semibold tabular-nums">{t("community.spread.you.rate", { rate: rate(you.pct) })}</span>
                    {you.rank && topShown ? (
                        <span className="tabular-nums">
                            {topShown.kind === "under"
                                ? t("community.spread.you.rankUnder", { below: you.rank.below, counted: you.rank.counted, top: ratePercent(topShown.pct, locale, 1) })
                                : topShown.kind === "over"
                                  ? t("community.spread.you.rankOver", { below: you.rank.below, counted: you.rank.counted, top: ratePercent(topShown.pct, locale, 1) })
                                  : t("community.spread.you.rank", { below: you.rank.below, counted: you.rank.counted, top: ratePercent(topShown.pct, locale, 1) })}
                        </span>
                    ) : null}
                    {you.meetsThreshold ? null : <span className="text-muted-foreground">{t("community.spread.you.unplaced", { pulls: you.pulls, min: minPulls })}</span>}
                    {you.included ? null : (
                        <span className="text-muted-foreground">
                            {rt("community.spread.you.excluded", {
                                settings: (
                                    <Link to="/settings" className="font-medium text-foreground underline underline-offset-2">
                                        {t("community.spread.you.excluded.settings")}
                                    </Link>
                                ),
                            })}
                        </span>
                    )}
                </div>
            ) : null}

            <div className="flex flex-col gap-1">
                <span className="font-sans text-[11px] text-muted-foreground">{t("common.shared.players")}</span>
                <div className="h-40 w-full sm:h-44" role="img" aria-label={t("community.spread.a11y", { title, count: counted, min: rate(histogram.minPct), median: rate(histogram.medianPct), max: rate(histogram.maxPct) })}>
                    <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={bars} margin={{ top: 14, right: 4, bottom: 0, left: 0 }} barCategoryGap={1}>
                            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
                            <XAxis dataKey="label" interval="preserveStartEnd" minTickGap={18} tick={AXIS_TICK} tickLine={false} axisLine={{ stroke: "var(--border)" }} />
                            <YAxis tick={AXIS_TICK} tickLine={false} axisLine={false} width={36} allowDecimals={false} />
                            <Tooltip
                                cursor={{ fill: "var(--muted)", opacity: 0.4 }}
                                content={({ active, payload }) => {
                                    const row = active ? (payload?.[0]?.payload as (typeof bars)[number] | undefined) : undefined;
                                    return row ? <div className="rounded-md border border-border bg-popover px-2 py-1 text-[12px] text-foreground shadow-sm">{t("community.spread.bucketTooltip", { from: row.from, to: row.to, count: row.count })}</div> : null;
                                }}
                            />
                            <Bar dataKey="count" fill={fill} isAnimationActive={false} radius={[2, 2, 0, 0]} />
                            {marker ? <RateMarker fraction={marker.fraction} label={marker.counted ? t("common.shared.you") : t("community.spread.you.markerRate")} /> : null}
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>

            <dl className="m-0 grid grid-cols-3 gap-3">
                <SpreadStat label={t("community.spread.lowest")} value={rate(histogram.minPct)} />
                <SpreadStat label={t("community.spread.median")} value={rate(histogram.medianPct)} />
                <SpreadStat label={t("community.spread.highest")} value={rate(histogram.maxPct)} />
            </dl>

            <details className="group font-sans text-[12px]">
                <summary className="cursor-pointer select-none rounded text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring">{t("common.shared.showTheNumbers")}</summary>
                <table className="mt-2 w-full border-collapse">
                    <caption className="sr-only">{title}</caption>
                    <thead>
                        <tr className="border-border border-b text-left">
                            <th scope="col" className="pb-1 font-medium font-mono text-[10.5px] text-muted-foreground uppercase tracking-[0.12em]">
                                {t("community.spread.col.range")}
                            </th>
                            <th scope="col" className="pb-1 text-right font-medium font-mono text-[10.5px] text-muted-foreground uppercase tracking-[0.12em]">
                                {t("common.shared.players")}
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {bars.map((b) => (
                            <tr key={b.key} className={b.isCaller ? "bg-primary/8" : undefined} aria-current={b.isCaller ? "true" : undefined}>
                                <th scope="row" className="py-0.5 text-left font-normal text-foreground tabular-nums">
                                    {t("community.spread.bucket", { from: b.from, to: b.to })}
                                    {b.isCaller ? <span className="ml-1.5 rounded-full bg-primary px-1.5 py-px font-semibold text-[10px] text-primary-foreground uppercase">{t("common.shared.you")}</span> : null}
                                </th>
                                <td className="py-0.5 text-right text-foreground tabular-nums">{f.number(b.count)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </details>
        </div>
    );
}

/** Bars share the plot width equally, so a rate's place across them is a fraction of that width. */
function RateMarker({ fraction, label }: { fraction: number; label: string }) {
    const plot = usePlotArea();
    if (!plot) return null;
    const x = plot.x + fraction * plot.width;
    const anchor = fraction > 0.85 ? "end" : fraction < 0.15 ? "start" : "middle";
    return (
        <ZIndexLayer zIndex={DefaultZIndexes.label}>
            <g pointerEvents="none">
                <line x1={x} x2={x} y1={plot.y} y2={plot.y + plot.height} stroke="var(--card)" strokeWidth={4} />
                <line x1={x} x2={x} y1={plot.y} y2={plot.y + plot.height} stroke="var(--primary)" strokeWidth={2} />
                <text x={x} y={plot.y - 4} textAnchor={anchor} fill="var(--primary)" fontSize={10} fontWeight={600}>
                    {label}
                </text>
            </g>
        </ZIndexLayer>
    );
}

function SpreadStat({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex min-w-0 flex-col gap-0.5">
            <dt className="order-2">
                <Kicker>{label}</Kicker>
            </dt>
            <dd className="order-1 m-0 font-semibold text-[17px] text-foreground tabular-nums">{value}</dd>
        </div>
    );
}
