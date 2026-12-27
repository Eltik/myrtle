import { useQuery } from "@tanstack/react-query";
import type React from "react";
import { useState } from "react";
import { Select, SelectContent, SelectGroup, SelectGroupLabel, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "#/components/ui/select";
import { crisisDistributionQueryOptions, type ICrisisDistribution } from "#/lib/api/user";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { CrisisLadder } from "#/types/generated/CrisisLadder";
import type { CrisisSeason } from "#/types/generated/CrisisSeason";
import type { messages as sharedMessages } from "../../../../../../lib/i18n/shared.messages";
import type { ServerCode } from "../../constants";
import { bandFact, bandRows, groupSeasons, type IBandRow, isCrisisFamily, pickSeason, standingIn, thresholdUnit } from "../../distribution.helpers";
import { useShare } from "../../useShare";
import type { messages as standingCardMessages } from "../inventory/StandingCard.messages";
import type { messages } from "./CrisisView.messages";
import { CARD, DistributionHeader, DistributionSkeleton, DistributionState, SignedOutNote, StatRow, YouFacts } from "./DistributionFrame";
import type { messages as frameMessages } from "./DistributionFrame.messages";
import { GradeChart } from "./GradeChart";
import { type IPopulationTableRow, NONE_FILL, PopulationTable, rampFill, TRIMMED_FILL } from "./PopulationTable";
import type { messages as tableMessages } from "./PopulationTable.messages";

type CrisisT = TypedT<typeof messages & typeof frameMessages & typeof tableMessages & typeof standingCardMessages & typeof sharedMessages>;

const TRIMMED_BADGE = "inline-block whitespace-nowrap rounded-full border border-[color-mix(in_srgb,var(--rarity-6)_45%,transparent)] bg-[color-mix(in_srgb,var(--rarity-5)_22%,transparent)] px-1.5 py-px align-middle font-semibold text-[10px] text-[var(--rarity-6-ink)] uppercase tracking-wide";

function familyName(t: CrisisT, family: string): string | null {
    if (!isCrisisFamily(family)) return null;
    switch (family) {
        case "crisisv2":
            return t("leaderboard.crisis.family.crisisv2");
        case "recalrune":
            return t("leaderboard.crisis.family.recalrune");
        case "rune":
            return t("leaderboard.crisis.family.rune");
    }
}

export interface ICrisisViewProps {
    server: ServerCode | "All";
    onServer: (next: ServerCode | "All") => void;
    season: string;
    onSeason: (next: string) => void;
    viewerId: string | null;
}

export function CrisisView({ server, onServer, season, onSeason, viewerId }: ICrisisViewProps) {
    const t: CrisisT = useT("user");
    const query = useQuery(crisisDistributionQueryOptions({ server: server === "All" ? undefined : server, viewerId }));

    let body: React.ReactNode;
    if (query.isError && !query.data) body = <DistributionState state="error" failedMessage={t("leaderboard.population.loadFailed.crisis")} onRetry={() => void query.refetch()} />;
    else if (!query.data) body = <DistributionSkeleton />;
    else body = <CrisisBody data={query.data} season={season} onSeason={onSeason} signedIn={viewerId !== null} onAllServers={server === "All" ? undefined : () => onServer("All")} />;

    return (
        <div className="flex flex-col gap-4">
            <DistributionHeader title={t("leaderboard.crisis.title")} blurb={t("leaderboard.crisis.blurb")} computedAt={query.data?.computedAt ?? null} server={server} onServer={onServer} tint="var(--rarity-6)" />
            {body}
        </div>
    );
}

function seasonLabel(t: CrisisT, season: CrisisSeason): string {
    if (season.name) return season.name;
    const family = familyName(t, season.family);
    return family === null ? season.season : t("leaderboard.crisis.season.numbered", { family, number: season.number });
}

function firstThreshold(ladder: CrisisLadder): number | null {
    return ladder.bands.filter((b) => b.rung > 0 && b.threshold !== null).sort((a, b) => a.rung - b.rung)[0]?.threshold ?? null;
}

/** Rung 0 is named from the ladder's first threshold. */
function bandLabel(t: CrisisT, family: string, row: IBandRow, ladder: CrisisLadder): string {
    const risk = thresholdUnit(family) === "risk";
    if (row.level === 0) {
        const first = firstThreshold(ladder);
        if (first === null) return t("leaderboard.crisis.band.noMedal");
        return risk ? t("leaderboard.crisis.band.belowRisk", { threshold: first }) : t("leaderboard.crisis.band.belowScore", { threshold: first });
    }
    if (row.threshold === null) return t("leaderboard.crisis.band.noMedal");
    return risk ? t("leaderboard.crisis.band.risk", { threshold: row.threshold }) : t("leaderboard.crisis.band.score", { threshold: row.threshold });
}

export function CrisisBody({ data, season: requested, onSeason, signedIn, onAllServers }: { data: ICrisisDistribution; season: string; onSeason: (next: string) => void; signedIn: boolean; onAllServers?: () => void }) {
    const t: CrisisT = useT("user");
    if (data.computedAt === null) return <DistributionState state="pending" />;
    const season = pickSeason(data.seasons, requested);
    if (!season) return <DistributionState state="none" onAllServers={onAllServers} />;

    const groups = groupSeasons(data.seasons);
    const label = seasonLabel(t, season);
    const family = familyName(t, season.family);
    const absent = data.personal && season.ladders.every((l) => l.callerRung === null);
    const counted = data.callerCounted === true;
    const outside = data.personal && data.callerCounted === false;
    const multi = season.ladders.length > 1;

    return (
        <section className={`${CARD} flex flex-col gap-4 p-4 sm:p-5`} aria-labelledby="cc-season-heading">
            <div className="flex flex-col gap-1.5">
                <span id="cc-season-label" className="kicker">
                    {t("leaderboard.crisis.season.picker")}
                </span>
                <Select value={season.season} onValueChange={(next: string | null) => next && onSeason(next)}>
                    <SelectTrigger className="h-auto min-h-9 pointer-coarse:min-h-11 w-full justify-start py-1.5 sm:min-h-8 sm:max-w-md sm:py-1" aria-labelledby="cc-season-label">
                        <SelectValue className="whitespace-normal text-left font-semibold leading-snug">{() => label}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                        {groups.map((group, i) => (
                            <SelectGroup key={group.family}>
                                {i > 0 ? <SelectSeparator /> : null}
                                <SelectGroupLabel>{familyName(t, group.family)}</SelectGroupLabel>
                                {group.seasons.map((s) => (
                                    <SelectItem key={s.season} value={s.season}>
                                        {seasonLabel(t, s)}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            <div className="flex flex-col gap-1">
                <h2 id="cc-season-heading" className="m-0 font-sans font-semibold text-[17px] text-foreground leading-tight tracking-tight">
                    {label}
                </h2>
                <span className="font-sans text-[12.5px] text-muted-foreground">{season.name && family ? t("leaderboard.crisis.season.metaNamed", { family, count: season.participants }) : t("leaderboard.crisis.participants", { count: season.participants })}</span>
            </div>

            {absent || outside ? (
                <YouFacts>
                    {absent ? <span>{counted ? t("leaderboard.crisis.you.absent") : t("leaderboard.crisis.you.absentOutside")}</span> : null}
                    {outside ? <span>{t("leaderboard.crisis.you.notCounted")}</span> : null}
                </YouFacts>
            ) : !signedIn && !data.personal ? (
                <SignedOutNote />
            ) : null}

            <div className={cn("grid gap-4", multi && "lg:grid-cols-2")}>
                {season.ladders.map((ladder, i) => (
                    <LadderCard key={`${season.season}/${ladder.stage}`} t={t} season={season} seasonText={label} ladder={ladder} stageNumber={multi ? i + 1 : null} counted={counted} />
                ))}
            </div>
        </section>
    );
}

function belowSentence(t: CrisisT, season: CrisisSeason, ladder: CrisisLadder, higher: number, counted: boolean): string {
    const threshold = firstThreshold(ladder);
    if (threshold === null) return t("leaderboard.crisis.you.belowNone");
    const values = { threshold, higher, participants: season.participants };
    if (thresholdUnit(season.family) === "risk") return counted ? t("leaderboard.crisis.you.belowRisk", values) : t("leaderboard.crisis.you.belowRiskOutside", values);
    return counted ? t("leaderboard.crisis.you.belowScore", values) : t("leaderboard.crisis.you.belowScoreOutside", values);
}

function standingSentence(t: CrisisT, season: CrisisSeason, ladder: CrisisLadder, row: IBandRow, standing: { higher: number; same: number }, counted: boolean): string {
    const fact = bandFact(bandRows(ladder, season.participants), row.level);
    if (fact === "below") return belowSentence(t, season, ladder, standing.higher, counted);
    const band = { unit: thresholdUnit(season.family), threshold: row.threshold ?? 0 };
    if (fact === "top") {
        const values = { ...band, same: standing.same, participants: season.participants };
        return counted ? t("leaderboard.crisis.you.top", values) : t("leaderboard.crisis.you.topOutside", values);
    }
    const values = { ...band, higher: standing.higher, participants: season.participants };
    return counted ? t("leaderboard.crisis.you.reached", values) : t("leaderboard.crisis.you.reachedOutside", values);
}

function LadderCard({ t, season, seasonText, ladder, stageNumber, counted }: { t: CrisisT; season: CrisisSeason; seasonText: string; ladder: CrisisLadder; stageNumber: number | null; counted: boolean }) {
    const f = useFormatters();
    const pct = useShare();
    const [picked, setPicked] = useState<number | null>(null);
    const rows = bandRows(ladder, season.participants, counted);
    const top = Math.max(1, ...rows.map((r) => r.level));
    const tableRows: IPopulationTableRow[] = rows.map((row) => ({
        key: `r${row.level}`,
        label: (
            <>
                {bandLabel(t, season.family, row, ladder)}
                {row.trimmed ? <span className={cn("ml-1.5", TRIMMED_BADGE)}>{t("leaderboard.crisis.band.trimmed")}</span> : null}
            </>
        ),
        detail: row.medalName ?? undefined,
        users: row.users,
        share: row.share,
        atOrAbove: row.atOrAbove,
        isCaller: row.isCaller,
        fill: row.level === 0 ? NONE_FILL : row.trimmed ? TRIMMED_FILL : rampFill(row.level / top),
    }));
    const stage = stageNumber === null ? null : t("leaderboard.crisis.stage", { number: stageNumber });
    const mine = ladder.callerRung;
    const callerRow = mine === null ? null : rows.find((r) => r.level === mine);
    const standing = mine === null ? null : standingIn(rows, mine);
    const caption = stage ? t("leaderboard.crisis.caption", { season: seasonText, stage }) : t("leaderboard.crisis.captionSingle", { season: seasonText });
    const headingId = `cc-band-${ladder.stage}`;
    const BandHeading = stage ? "h4" : "h3"; // a lone ladder has no stage heading above its band
    const labelOf = (level: number) => {
        const row = rows.find((r) => r.level === level);
        return row ? bandLabel(t, season.family, row, ladder) : "";
    };
    const points = [...rows].reverse();
    const peak = rows.reduce((best, row) => (row.users > best.users ? row : best), rows[0]);
    const selected = rows.find((row) => row.level === (picked ?? mine ?? peak?.level)) ?? peak;
    const orHigher = selected ? rows.filter((row) => row.level >= selected.level).reduce((sum, row) => sum + row.users, 0) : 0;
    const ofParticipants = (n: number) => t("leaderboard.crisis.detail.ofParticipants", { share: pct(season.participants > 0 ? n / season.participants : 0) });

    return (
        <div className={cn("flex min-w-0 flex-col gap-2.5", stage && "border-border/70 border-t pt-3 sm:rounded-xl sm:border sm:p-3")}>
            {stage ? <h3 className="m-0 font-sans font-semibold text-[13.5px] text-foreground">{stage}</h3> : null}
            {callerRow && standing ? <YouFacts>{standingSentence(t, season, ladder, callerRow, standing, counted)}</YouFacts> : null}
            <GradeChart
                compact={stage !== null}
                points={points}
                selected={selected?.level ?? 0}
                onSelect={setPicked}
                summary={t("leaderboard.crisis.chart.a11y", { caption, peak: labelOf(peak?.level ?? 0), peakUsers: peak?.users ?? 0 })}
                axisX={t("leaderboard.crisis.chart.axisX")}
                axisY={t("leaderboard.crisis.chart.axisY")}
                pickLabel={t("leaderboard.crisis.chart.pick")}
                youLabel={t("common.shared.you")}
                tick={(point) => labelOf(point.level)}
                pointName={(point) => t(point.isCaller ? "leaderboard.crisis.chart.pointYou" : "leaderboard.crisis.chart.point", { band: labelOf(point.level), count: point.users })}
            />
            {selected ? (
                <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 px-3.5 py-3">
                    <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <BandHeading id={headingId} aria-live="polite" className="m-0 font-sans font-semibold text-[14px] text-foreground tabular-nums">
                                {labelOf(selected.level)}
                            </BandHeading>
                            {selected.trimmed ? <span className={TRIMMED_BADGE}>{t("leaderboard.crisis.band.trimmed")}</span> : null}
                            {selected.isCaller ? <span className="whitespace-nowrap rounded-full bg-primary px-1.5 py-px font-semibold text-[10px] text-primary-foreground uppercase leading-tight tracking-wide">{t("common.shared.you")}</span> : null}
                        </div>
                        {selected.medalName ? <span className="break-words font-sans text-[12px] text-muted-foreground">{selected.medalName}</span> : null}
                        <span className="font-sans text-muted-foreground text-xs">{t("leaderboard.crisis.detail.hint")}</span>
                    </div>
                    <StatRow
                        stats={[
                            { label: t("leaderboard.crisis.detail.here"), value: f.number(selected.users), note: ofParticipants(selected.users) },
                            ...(selected.level > 0 && selected.level < top
                                ? [
                                      { label: t("leaderboard.crisis.detail.orHigher"), value: f.number(orHigher), note: ofParticipants(orHigher) },
                                      { label: t("leaderboard.crisis.detail.higher"), value: f.number(orHigher - selected.users), note: ofParticipants(orHigher - selected.users) },
                                  ]
                                : []),
                        ]}
                    />
                </section>
            ) : null}
            <details className="font-sans text-[12px]">
                <summary className="cursor-pointer select-none rounded text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring">{t("common.shared.showTheNumbers")}</summary>
                <div className="mt-2">
                    <PopulationTable caption={caption} levelHeader={t("leaderboard.crisis.col.reached")} rows={tableRows} compact={stage !== null} />
                </div>
            </details>
        </div>
    );
}
