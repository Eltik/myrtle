import * as React from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card } from "#/components/ui/card";
import { useFormatters, useLocale, useT } from "#/lib/i18n";
import { formatDate } from "../helpers";
import { axisEndMargin } from "../pulls/format";
import { dayAt, type IProjectedDay } from "../pulls/income";
import { noVerticalGridLines, timeTicks } from "../pulls/ticks";
import { CurrencyIcon, type PullsT, renderAxisTick, useChartWidth } from "./PullsShared";
import { SectionTitle } from "./shared";

const CHART_PULLS = "#bcabdb";
const CHART_ORIGINITE = "oklch(0.85 0.18 80)";
const CHART_NET = "oklch(0.72 0.14 160)";

/** One withdrawal the plan makes: rolls leaving the bank on the day a banner opens. */
export interface IPlanSpend {
    /** Unix seconds of the banner's EN start. */
    at: number;
    pulls: number;
}

/** One entry in the chart's key: the series' own stroke, drawn small, plus its name. */
function ChartKey({ color, label, icon, dashed }: { color: string; label: string; icon?: "originite"; dashed?: boolean }): React.ReactElement {
    return (
        <span className="inline-flex items-center gap-1.5 font-sans text-[12px] text-muted-foreground">
            <svg width="14" height="2" aria-hidden="true" className="shrink-0">
                <title>{label}</title>
                <line x1="0" y1="1" x2="14" y2="1" stroke={color} strokeWidth="2" strokeDasharray={dashed ? "4 3" : undefined} />
            </svg>
            {icon && <CurrencyIcon name={icon} className="size-4" />}
            {label}
        </span>
    );
}

interface IPullsChartProps {
    days: IProjectedDay[];
    /** Where the plan spends, so the chart can show the balance falling. */
    spend: IPlanSpend[];
    spendOriginite: boolean;
}

export function PullsChart({ days, spend, spendOriginite }: IPullsChartProps): React.ReactElement {
    const t: PullsT = useT("tools");
    const f = useFormatters();
    const locale = useLocale();
    const last = days.at(-1);

    /**
     * The projection, plus what the plan does to it.
     *
     * The two income lines only ever rise, which is an honest answer to "what will I
     * have banked" and a misleading one to "what will I be holding": a player who
     * commits four hundred rolls in December is not richer in January for having
     * earned since. The third line is the balance after the plan, so every banner the
     * user commits to shows up as the step DOWN that it is, and a plan that outruns
     * the income is visible as a line that keeps bottoming out.
     */
    const chartRows = React.useMemo(() => {
        if (days.length === 0) return [];
        // A commitment lands on the day its banner opens, so it is booked against that
        // day rather than smeared across the sample it happens to fall in.
        const drops = new Map<number, number>();
        for (const s of spend) {
            if (s.pulls <= 0) continue;
            const day = dayAt(days, s.at);
            if (!day) continue;
            drops.set(day.at, (drops.get(day.at) ?? 0) + s.pulls);
        }
        // The plan draws from whichever bank it was built against, so the net line
        // falls away from the same series the plan itself was priced on.
        let taken = 0;
        const rows = days.map((d) => {
            taken += drops.get(d.at) ?? 0;
            const bank = spendOriginite ? d.pullsWithOriginite : d.pulls;
            return { at: d.at * 1000, pulls: d.pulls, withOp: d.pullsWithOriginite, net: Math.max(0, bank - taken) };
        });
        // One point per day is more than a 180-day axis can show; sample it down so
        // the line stays the same shape without handing Recharts 365 nodes. A drop day
        // and the day before it are always kept, because dropping either is exactly
        // what turns a one-day cliff into a gentle slope.
        const stride = Math.max(1, Math.ceil(days.length / 120));
        return rows.filter((_, i) => i % stride === 0 || i === rows.length - 1 || drops.has(days[i].at) || (i + 1 < days.length && drops.has(days[i + 1].at)));
    }, [days, spend, spendOriginite]);

    const planned = chartRows.length > 0 && spend.some((s) => s.pulls > 0);
    const [chartRef, chartWidth] = useChartWidth();
    const xTicks = React.useMemo(() => {
        const first = chartRows[0];
        const end = chartRows.at(-1);
        if (!first || !end) return [];
        return timeTicks(first.at, end.at, chartWidth, formatDate(Math.floor(end.at / 1000), locale).length);
    }, [chartRows, chartWidth, locale]);
    const date = last ? formatDate(last.at, locale) : "";
    // The last tick label is centred on the plot's right edge, so half of it needs room past the plot.
    const lastTick = xTicks.at(-1);
    const right = lastTick === undefined ? 8 : axisEndMargin(formatDate(Math.floor(lastTick / 1000), locale));

    return (
        <Card className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <SectionTitle>{t("release.pulls.chart.title")}</SectionTitle>
                {/* Three unlabelled lines are a puzzle. Recharts' own legend brings
                    its own type scale and its own spacing; this is the same key in
                    the type the rest of the card uses. */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <ChartKey color={CHART_PULLS} label={t("release.pulls.chart.pulls")} />
                    {spendOriginite && <ChartKey color={CHART_ORIGINITE} label={t("release.pulls.chart.withOriginite")} icon="originite" dashed />}
                    {planned && <ChartKey color={CHART_NET} label={t("release.pulls.chart.net")} />}
                </div>
            </div>

            <div ref={chartRef} className="h-56 w-full sm:h-64" role="img" aria-label={planned ? t("release.pulls.chart.ariaPlanned", { date, count: spend.filter((s) => s.pulls > 0).length }) : t("release.pulls.chart.aria", { date })}>
                <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartRows} margin={{ top: 8, right, bottom: 0, left: -18 }}>
                        <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} verticalCoordinatesGenerator={noVerticalGridLines} />
                        <XAxis dataKey="at" type="number" scale="time" domain={["dataMin", "dataMax"]} ticks={xTicks} interval={0} tickFormatter={(v: number) => formatDate(Math.floor(v / 1000), locale)} tick={renderAxisTick} stroke="var(--border)" />
                        <YAxis interval={0} tick={renderAxisTick} stroke="var(--border)" width={48} allowDecimals={false} />
                        <Tooltip
                            contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }}
                            labelStyle={{ color: "var(--muted-foreground)" }}
                            labelFormatter={(v) => formatDate(Math.floor(Number(v) / 1000), locale)}
                            formatter={(value, name) => [f.number(Number(value)), String(name)]}
                        />
                        <Line type="monotone" dataKey="pulls" name={t("release.pulls.chart.pulls")} stroke={CHART_PULLS} strokeWidth={2} dot={false} isAnimationActive={false} />
                        {spendOriginite && <Line type="monotone" dataKey="withOp" name={t("release.pulls.chart.withOriginite")} stroke={CHART_ORIGINITE} strokeWidth={2} strokeDasharray="4 3" dot={false} isAnimationActive={false} />}
                        {/* Linear, unlike its neighbours. A monotone spline rounds the
                            one-day step into a slope, and the step is the only reason
                            this line is drawn. */}
                        {planned && <Line type="linear" dataKey="net" name={t("release.pulls.chart.net")} stroke={CHART_NET} strokeWidth={2} dot={false} isAnimationActive={false} />}
                    </LineChart>
                </ResponsiveContainer>
            </div>
        </Card>
    );
}
