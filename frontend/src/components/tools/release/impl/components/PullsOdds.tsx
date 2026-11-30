import * as React from "react";
import { Area, AreaChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Label } from "#/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { useLocale, useT } from "#/lib/i18n";
import { axisEndMargin, axisLabelWidth, expectedCount, oddsPercent, tidyTicks } from "../pulls/format";
import { oddsCurve, pullOdds } from "../pulls/odds";
import { bannerModel, type IBannerModel, type ISharedPity, startPityFor } from "../pulls/rates";
import { noVerticalGridLines } from "../pulls/ticks";
import { type BannerArchetype, BannerModelNote, FIELD_LABEL, PullsNumber, type PullsT, renderAxisTick, Stat, useBannerLabel, useChartWidth, usePct } from "./PullsShared";
import { SectionTitle } from "./shared";

/**
 * The banner archetypes a player can ask about directly, rather than through a
 * specific forecast row. `featuredCount` is what the rule type actually ships with:
 * SINGLE and LINKAGE run one rate-up, the rest run two. ATTAIN's is ignored, because
 * it has no rate-up at all and `bannerModel` says so.
 */
const ARCHETYPES: { ruleType: BannerArchetype; featuredCount: number }[] = [
    { ruleType: "LIMITED", featuredCount: 2 },
    { ruleType: "SINGLE", featuredCount: 1 },
    { ruleType: "DOUBLE", featuredCount: 2 },
    { ruleType: "NORMAL", featuredCount: 2 },
    { ruleType: "LINKAGE", featuredCount: 1 },
    { ruleType: "CLASSIC", featuredCount: 2 },
    { ruleType: "ATTAIN", featuredCount: 1 },
];

const MAX_COPIES = 6;

interface IPullsOddsProps {
    /** Rolls the projection expects at the horizon, offered as a shortcut. */
    budget: number;
    /** The user's pity on the Standard and Kernel counters, which are separate. */
    pity: ISharedPity;
    showTitle?: boolean;
}

const Y_TICKS = [0, 25, 50, 75, 100];

export function PullsOdds({ budget, pity, showTitle = true }: IPullsOddsProps): React.ReactElement {
    const t: PullsT = useT("tools");
    const pct = usePct();
    const locale = useLocale();
    const odds = (v: number) => oddsPercent(v, locale);
    const bannerLabel = useBannerLabel();
    const [ruleType, setRuleType] = React.useState<BannerArchetype>("LIMITED");
    // `budget || 100` would be a falsy check on a number where 0 is a real value
    // meaning "nothing banked", silently substituting 100.
    const [pulls, setPulls] = React.useState(() => Math.max(10, Math.min(600, budget > 0 ? budget : 100)));

    const model: IBannerModel = React.useMemo(() => {
        const a = ARCHETYPES.find((x) => x.ruleType === ruleType) ?? ARCHETYPES[0];
        return bannerModel({ ruleType: a.ruleType, featuredCount: a.featuredCount });
    }, [ruleType]);

    const hasRateUp = model.rateUp !== "none";
    const startPity = startPityFor(model, pity);
    const result = React.useMemo(() => pullOdds(model, pulls, { startPity, maxCopies: MAX_COPIES }), [model, pulls, startPity]);
    const curve = React.useMemo(() => oddsCurve(model, Math.max(pulls, 300), { startPity }), [model, pulls, startPity]);
    const chartRows = React.useMemo(() => curve.filter((_, i) => i % 2 === 0).map((p) => ({ pulls: p.pulls, specific: p.specific * 100, any: p.any * 100 })), [curve]);
    const [chartRef, chartWidth] = useChartWidth();
    const xTicks = React.useMemo(() => tidyTicks(chartRows[chartRows.length - 1]?.pulls ?? 0, chartWidth), [chartRows, chartWidth]);
    const yWidth = axisLabelWidth(Y_TICKS.map((v) => pct(v / 100, 0)));
    const rightMargin = axisEndMargin(String(xTicks[xTicks.length - 1] ?? ""));

    return (
        <Card className="flex flex-col gap-4 p-4">
            {showTitle && <SectionTitle>{t("release.pulls.odds.title")}</SectionTitle>}

            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                <div className="flex flex-col gap-1">
                    <Label className={FIELD_LABEL}>{t("release.pulls.odds.banner")}</Label>
                    <Select value={ruleType} onValueChange={(v) => v !== null && setRuleType(v as BannerArchetype)}>
                        <SelectTrigger size="sm" className="min-h-8 w-44 sm:min-h-8" aria-label={t("release.pulls.odds.banner")}>
                            <SelectValue>{() => bannerLabel(ruleType)}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {ARCHETYPES.map((a) => (
                                <SelectItem key={a.ruleType} value={a.ruleType}>
                                    {bannerLabel(a.ruleType)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <PullsNumber id="odds-pulls" label={t("release.pulls.odds.pulls")} value={pulls} onChange={setPulls} min={0} max={1200} step={10} className="w-24" />
                {budget > 0 && (
                    <Button size="sm" variant="outline" onClick={() => setPulls(Math.min(1200, budget))}>
                        {t("release.pulls.odds.fromBudget")}
                    </Button>
                )}
            </div>

            <BannerModelNote model={model} />

            {/* No rate-up (ATTAIN): no operator to have a chance AT, so only the 6* count. */}
            <div className="grid grid-cols-2 items-start gap-x-4 gap-y-4 sm:grid-cols-4">
                {hasRateUp && <Stat label={model.featuredCount > 1 ? t("release.pulls.odds.specific") : t("release.pulls.odds.any")} value={odds(result.specific)} />}
                {model.featuredCount > 1 && <Stat label={t("release.pulls.odds.any")} value={odds(result.any)} />}
                {model.featuredCount > 1 && <Stat label={t("release.pulls.odds.both")} value={odds(result.both)} />}
                <Stat label={t("release.pulls.odds.expectedSix")} value={expectedCount(result.expectedSix, locale)} />
            </div>

            {hasRateUp && (
                <div className="flex flex-col gap-1">
                    <span className="font-sans text-[11px] text-muted-foreground">{t("release.pulls.odds.axisY")}</span>
                    <div ref={chartRef} className="h-52 w-full sm:h-60" role="img" aria-label={t("release.pulls.a11y.chartOdds", { max: Math.max(pulls, 300) })}>
                        <ResponsiveContainer width="100%" height="100%">
                            <AreaChart data={chartRows} margin={{ top: 8, right: rightMargin, bottom: 0, left: 0 }}>
                                <defs>
                                    <linearGradient id="pullsOddsFill" x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="0%" stopColor="#bcabdb" stopOpacity={0.45} />
                                        <stop offset="100%" stopColor="#bcabdb" stopOpacity={0.02} />
                                    </linearGradient>
                                </defs>
                                <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} verticalCoordinatesGenerator={noVerticalGridLines} />
                                <XAxis dataKey="pulls" ticks={xTicks} interval={0} tick={renderAxisTick} stroke="var(--border)" />
                                <YAxis interval={0} domain={[0, 100]} ticks={Y_TICKS} tickFormatter={(v: number) => pct(v / 100, 0)} tick={renderAxisTick} stroke="var(--border)" width={yWidth} />
                                <Tooltip
                                    contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                                    labelStyle={{ color: "var(--muted-foreground)" }}
                                    labelFormatter={(v) => t("release.pulls.odds.atPulls", { count: Number(v) })}
                                    formatter={(value, name) => [odds(Number(value) / 100), String(name)]}
                                />
                                <Area type="monotone" dataKey="specific" name={model.featuredCount > 1 ? t("release.pulls.odds.specific") : t("release.pulls.odds.any")} stroke="#bcabdb" strokeWidth={2} fill="url(#pullsOddsFill)" isAnimationActive={false} />
                                <ReferenceLine x={pulls} stroke="var(--muted-foreground)" strokeDasharray="4 3" />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                    <span className="text-center font-sans text-[11px] text-muted-foreground">{t("release.pulls.odds.axisX")}</span>
                </div>
            )}

            {hasRateUp && (
                <div className="flex flex-col gap-1.5">
                    <span className="font-sans font-semibold text-[12px] text-foreground">{t("release.pulls.odds.copies")}</span>
                    {result.copies.map((p, k) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: index k is the copy count, which is the row's identity
                        <div key={`copies-${k}`} className="flex items-center gap-2">
                            <span className="w-20 flex-none font-sans text-[12px] text-muted-foreground">{k === result.copies.length - 1 ? t("release.pulls.odds.copiesTail", { count: k }) : t("release.pulls.odds.copiesRow", { count: k })}</span>
                            <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
                                <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(p * 100, p > 0 ? 0.5 : 0)}%` }} />
                            </div>
                            <span className="w-14 flex-none text-right font-mono text-[12px] text-muted-foreground tabular-nums">{odds(p)}</span>
                        </div>
                    ))}
                </div>
            )}

            <p className="m-0 font-sans text-[12px] text-muted-foreground leading-normal">{t("release.pulls.odds.method")}</p>
        </Card>
    );
}
