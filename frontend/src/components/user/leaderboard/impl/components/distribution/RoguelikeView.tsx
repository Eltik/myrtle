import { useQuery } from "@tanstack/react-query";
import type React from "react";
import { useState } from "react";
import { Button } from "#/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { integratedStrategiesNumber } from "#/lib/api/tier-entities";
import { type IRoguelikeDistribution, roguelikeDistributionQueryOptions } from "#/lib/api/user";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { RoguelikeThemeDistribution } from "#/types/generated/RoguelikeThemeDistribution";
import type { messages as sharedMessages } from "../../../../../../lib/i18n/shared.messages";
import type { messages as roguelikePanelMessages } from "../../../../profile/impl/components/tabs/Score/improvements/RoguelikePanel.messages";
import type { messages as leaderboardMessages } from "../../../Leaderboard.messages";
import type { ServerCode } from "../../constants";
import type { messages as constantsMessages } from "../../constants.messages";
import { ANY_ENDING, callerGrade, gradeRows, gradeSeries, orderThemes, pickEnding, pickTheme, standingIn } from "../../distribution.helpers";
import { useShare } from "../../useShare";
import type { messages as standingCardMessages } from "../inventory/StandingCard.messages";
import { CARD, DistributionHeader, DistributionSkeleton, DistributionState, SignedOutNote, StatRow, YouFacts } from "./DistributionFrame";
import type { messages as frameMessages } from "./DistributionFrame.messages";
import { GradeChart } from "./GradeChart";
import { type IPopulationTableRow, PopulationTable, rampFill } from "./PopulationTable";
import type { messages as tableMessages } from "./PopulationTable.messages";
import type { messages } from "./RoguelikeView.messages";

const ANY_TOGGLE = "__any__"; // a toggle group treats "" as no value

type RoguelikeT = TypedT<typeof messages & typeof frameMessages & typeof tableMessages & typeof constantsMessages & typeof leaderboardMessages & typeof standingCardMessages & typeof roguelikePanelMessages & typeof sharedMessages>;

export interface IRoguelikeViewProps {
    server: ServerCode | "All";
    onServer: (next: ServerCode | "All") => void;
    theme: string;
    ending: string;
    onSelect: (next: { theme: string; ending: string }) => void;
    viewerId: string | null;
}

export function RoguelikeView({ server, onServer, theme, ending, onSelect, viewerId }: IRoguelikeViewProps) {
    const t: RoguelikeT = useT("user");
    const query = useQuery(roguelikeDistributionQueryOptions({ server: server === "All" ? undefined : server, viewerId }));

    let body: React.ReactNode;
    if (query.isError && !query.data) body = <DistributionState state="error" failedMessage={t("leaderboard.population.loadFailed.roguelike")} onRetry={() => void query.refetch()} />;
    else if (!query.data) body = <DistributionSkeleton />;
    else body = <RoguelikeBody data={query.data} theme={theme} ending={ending} onSelect={onSelect} signedIn={viewerId !== null} onAllServers={server === "All" ? undefined : () => onServer("All")} />;

    return (
        <div className="flex flex-col gap-4">
            <DistributionHeader title={t("leaderboard.roguelike.title")} blurb={t("leaderboard.roguelike.blurb")} computedAt={query.data?.computedAt ?? null} server={server} onServer={onServer} tint="var(--chart-2)" />
            {body}
        </div>
    );
}

function themeLabels(t: RoguelikeT, theme: RoguelikeThemeDistribution): { short: string; full: string } {
    const n = integratedStrategiesNumber(theme.themeId);
    if (n === null) {
        const name = theme.themeName ?? t("leaderboard.view.roguelike");
        return { short: name, full: name };
    }
    const short = t("leaderboard.roguelike.theme.short", { number: n });
    return { short, full: theme.themeName ? t("leaderboard.roguelike.theme.full", { number: n, name: theme.themeName }) : short };
}

export function RoguelikeBody({ data, theme: requestedTheme, ending: requestedEnding, onSelect, signedIn, onAllServers }: { data: IRoguelikeDistribution; theme: string; ending: string; onSelect: IRoguelikeViewProps["onSelect"]; signedIn: boolean; onAllServers?: () => void }) {
    const t: RoguelikeT = useT("user");
    const f = useFormatters();
    const pct = useShare();
    const [picked, setPicked] = useState<{ scope: string; level: number } | null>(null);
    if (data.computedAt === null) return <DistributionState state="pending" />;
    const theme = pickTheme(data.themes, requestedTheme);
    if (!theme) return <DistributionState state="none" onAllServers={onAllServers} />;

    const themes = orderThemes(data.themes);
    const endingId = pickEnding(theme, requestedEnding);
    const labels = themeLabels(t, theme);
    const endingName = (id: string) => {
        if (id === ANY_ENDING) return t("leaderboard.roguelike.ending.any");
        const index = theme.endings.findIndex((e) => e.endingId === id);
        return theme.endings[index]?.name ?? t("leaderboard.roguelike.ending.unnamed", { number: index + 1 });
    };

    const series = gradeSeries(theme, endingId);
    const counted = data.callerCounted === true;
    const rows = gradeRows(theme, endingId, counted);
    const top = rows[0]?.level ?? 0;
    const tableRows: IPopulationTableRow[] = rows.map((row) => ({
        key: `g${row.level}`,
        label: row.level,
        users: row.users,
        share: row.share,
        atOrAbove: row.atOrAbove,
        isCaller: row.isCaller,
        fill: rampFill(top > 0 ? row.level / top : 1),
    }));

    const mine = callerGrade(theme, endingId);
    const standing = typeof mine === "number" && rows.length > 0 ? standingIn(rows, mine) : null;
    const ofAll = (n: number) => pct(theme.population > 0 ? n / theme.population : 0);
    const ofCleared = (n: number) => pct(series.cleared > 0 ? n / series.cleared : 0);
    const anyEnding = endingId === ANY_ENDING;
    const ending = endingName(endingId);

    const clearedNote = (n: number) => (anyEnding ? t("leaderboard.roguelike.detail.ofCleared.any", { share: ofCleared(n) }) : t("leaderboard.roguelike.detail.ofCleared.ending", { share: ofCleared(n), ending }));
    const points = [...rows].reverse();
    const peak = rows.reduce((best, row) => (row.users > best.users ? row : best), rows[0]);
    const scope = `${theme.themeId}/${endingId}`;
    const fallback = typeof mine === "number" ? mine : (peak?.level ?? 0);
    const selected = rows.find((row) => row.level === (picked?.scope === scope ? picked.level : fallback)) ?? peak;
    const orHigher = selected ? rows.filter((row) => row.level >= selected.level).reduce((sum, row) => sum + row.users, 0) : 0;

    return (
        <section className={`${CARD} flex flex-col gap-4 p-4 sm:p-5`} aria-labelledby="is-theme-heading">
            <ToggleGroup aria-label={t("leaderboard.roguelike.theme.label")} variant="outline" value={[theme.themeId]} onValueChange={(next) => next[0] && onSelect({ theme: next[0], ending: "" })} className="flex-wrap">
                {themes.map((th) => {
                    const l = themeLabels(t, th);
                    return (
                        <ToggleGroupItem key={th.themeId} value={th.themeId} aria-label={l.full} className="h-9 pointer-coarse:h-11 px-3 font-semibold tabular-nums sm:h-8">
                            {l.short}
                        </ToggleGroupItem>
                    );
                })}
            </ToggleGroup>

            <h2 id="is-theme-heading" className="m-0 font-sans font-semibold text-[17px] text-foreground leading-tight tracking-tight">
                {labels.full}
            </h2>

            {theme.endings.length > 0 ? (
                <ToggleGroup aria-label={t("leaderboard.roguelike.ending.label")} value={[endingId || ANY_TOGGLE]} onValueChange={(next) => next[0] && onSelect({ theme: theme.themeId, ending: next[0] === ANY_TOGGLE ? ANY_ENDING : next[0] })} className="flex-wrap gap-1.5">
                    {[ANY_ENDING, ...theme.endings.map((e) => e.endingId)].map((id) => (
                        <ToggleGroupItem
                            key={id || ANY_TOGGLE}
                            value={id || ANY_TOGGLE}
                            className="h-auto min-h-8 pointer-coarse:min-h-11 max-w-full whitespace-normal break-words rounded-2xl border border-border px-3 py-1 text-left text-[12.5px] leading-snug data-pressed:border-primary/50 data-pressed:bg-primary/10 data-pressed:text-foreground sm:min-h-7"
                        >
                            {endingName(id)}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
            ) : null}

            <div className="flex flex-col gap-2">
                <StatRow
                    stats={[
                        { label: t("common.shared.players"), value: f.number(theme.population) },
                        { label: t("leaderboard.roguelike.stat.cleared"), value: f.number(series.cleared), note: t("leaderboard.roguelike.stat.share", { share: ofAll(series.cleared) }) },
                        { label: t("leaderboard.roguelike.stat.noClearRecorded"), value: f.number(series.notCleared), note: t("leaderboard.roguelike.stat.share", { share: ofAll(series.notCleared) }) },
                    ]}
                />
                <p className="m-0 font-sans text-muted-foreground text-xs">{t("leaderboard.roguelike.noClearNote")}</p>
            </div>

            {mine !== undefined ? (
                <YouFacts>
                    {mine === null ? (
                        <span>{anyEnding ? t("leaderboard.roguelike.you.noneAny", { cleared: series.cleared, population: theme.population }) : t("leaderboard.roguelike.you.noneEnding", { ending, cleared: series.cleared, population: theme.population })}</span>
                    ) : (
                        <>
                            <span className="font-semibold">{anyEnding ? t("leaderboard.roguelike.you.grade", { grade: mine }) : t("leaderboard.roguelike.you.gradeEnding", { ending, grade: mine })}</span>
                            {standing && counted ? (
                                <>
                                    <span>
                                        {anyEnding
                                            ? t("leaderboard.roguelike.you.higher.any", { higher: standing.higher, cleared: series.cleared, same: standing.same, grade: mine })
                                            : t("leaderboard.roguelike.you.higher.ending", { higher: standing.higher, cleared: series.cleared, ending, same: standing.same, grade: mine })}
                                    </span>
                                    <span>{anyEnding ? t("leaderboard.roguelike.you.top.any", { share: ofCleared(standing.higher + standing.same) }) : t("leaderboard.roguelike.you.top.ending", { ending, share: ofCleared(standing.higher + standing.same) })}</span>
                                </>
                            ) : null}
                            {standing && !counted ? <span>{anyEnding ? t("leaderboard.roguelike.you.higherOutside.any", { higher: standing.higher, cleared: series.cleared }) : t("leaderboard.roguelike.you.higherOutside.ending", { ending, higher: standing.higher, cleared: series.cleared })}</span> : null}
                        </>
                    )}
                    {counted ? null : <span>{t("leaderboard.roguelike.you.notCounted")}</span>}
                </YouFacts>
            ) : !signedIn && !data.personal ? (
                <SignedOutNote />
            ) : null}

            {rows.length === 0 ? (
                <div className="flex flex-col items-start gap-2 rounded-xl border border-border border-dashed px-4 py-5">
                    <p className="m-0 font-sans font-semibold text-[14px] text-foreground">{anyEnding ? t("leaderboard.roguelike.empty.theme") : t("leaderboard.roguelike.empty.ending", { ending })}</p>
                    {anyEnding ? null : (
                        <Button variant="outline" size="sm" onClick={() => onSelect({ theme: theme.themeId, ending: ANY_ENDING })}>
                            {t("leaderboard.roguelike.empty.back")}
                        </Button>
                    )}
                </div>
            ) : (
                <div className="flex flex-col gap-4">
                    <GradeChart
                        points={points}
                        selected={selected?.level ?? 0}
                        onSelect={(level) => setPicked({ scope, level })}
                        summary={t("leaderboard.roguelike.chart.a11y", { theme: labels.full, ending, cleared: series.cleared, peak: peak?.level ?? 0, peakUsers: peak?.users ?? 0 })}
                        axisX={t("leaderboard.roguelike.chart.axisX")}
                        axisY={t("common.shared.players")}
                        pickLabel={t("leaderboard.roguelike.chart.pick")}
                        youLabel={t("common.shared.you")}
                        pointName={(point) => t(point.isCaller ? "leaderboard.roguelike.chart.pointYou" : "leaderboard.roguelike.chart.point", { grade: point.level, count: point.users })}
                    />
                    {selected ? (
                        <section aria-labelledby="is-grade-heading" className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 px-3.5 py-3">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                <h3 id="is-grade-heading" aria-live="polite" className="m-0 font-sans font-semibold text-[14px] text-foreground tabular-nums">
                                    {t("leaderboard.roguelike.detail.title", { grade: selected.level })}
                                </h3>
                                {selected.isCaller ? <span className="whitespace-nowrap rounded-full bg-primary px-1.5 py-px font-semibold text-[10px] text-primary-foreground uppercase leading-tight tracking-wide">{t("common.shared.you")}</span> : null}
                                <span className="font-sans text-muted-foreground text-xs">{t("leaderboard.roguelike.detail.hint")}</span>
                            </div>
                            <StatRow
                                stats={[
                                    { label: t("leaderboard.roguelike.detail.here"), value: f.number(selected.users), note: clearedNote(selected.users) },
                                    { label: t("leaderboard.roguelike.detail.orHigher"), value: f.number(orHigher), note: clearedNote(orHigher) },
                                    { label: t("leaderboard.roguelike.detail.higher"), value: f.number(orHigher - selected.users), note: clearedNote(orHigher - selected.users) },
                                ]}
                            />
                        </section>
                    ) : null}
                    <details className="font-sans text-[12px]">
                        <summary className="cursor-pointer select-none rounded text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring">{t("common.shared.showTheNumbers")}</summary>
                        <div className="mt-2 flex flex-col gap-2">
                            <p className="m-0 font-sans text-[12.5px] text-muted-foreground">{anyEnding ? t("leaderboard.roguelike.shareNote.any", { cleared: series.cleared }) : t("leaderboard.roguelike.shareNote.ending", { cleared: series.cleared, ending })}</p>
                            <PopulationTable caption={t("leaderboard.roguelike.caption", { theme: labels.full, ending })} levelHeader={t("score.improvements.roguelike.difficulty")} rows={tableRows} />
                        </div>
                    </details>
                </div>
            )}
        </section>
    );
}
