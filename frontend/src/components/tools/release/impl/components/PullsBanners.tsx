import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Minus, Plus, RotateCcw } from "lucide-react";
import * as React from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "#/components/ui/collapsible";
import { Input } from "#/components/ui/input";
import { Kicker } from "#/components/ui/kicker";
import { LoadFailed } from "#/components/ui/load-failed";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { releaseEventsQueryOptions } from "#/lib/api/release";
import { type TypedRichT, useFormatters, useLocale, useRichT, useT } from "#/lib/i18n";
import { cn, getAvatarById, rarityToNumber } from "#/lib/utils";
import type { AutoName } from "#/types/generated/AutoName";
import { useAutoTranslate } from "../autoTranslate";
import { formatDate } from "../helpers";
import { MAX_POT_COPIES } from "../pulls/odds";
import { goalCommit, type IPlanRow, type IPlanTotals, type IRowStatus, type ISummaryGoal, type PullGoalKey, planTargets, pullGoals, rowStatus, summaryGoal } from "../pulls/plan";
import { BASE_SIX_RATE, SOFT_PITY_INCREMENT, SOFT_PITY_START } from "../pulls/rates";
import type { messages } from "./PullsPlannerTab.messages";
import { InfoHint, type PullsT, Stat, useBannerLabel, usePct } from "./PullsShared";
import { ResolutionBadge } from "./ResolutionBadge";
import { AutoTag, CnName, type OperatorLookup, operatorLabel, ReleaseEmpty, resolveName, SectionTitle, Tag, useArt } from "./shared";

/** Banner name, art and anchor event, exactly as the Banners and Planner tabs resolve them. */
type EventArt = Map<string, { cn: string; en: string | null; auto: AutoName | null; imagePath: string | null }>;

interface IPullsBannersProps {
    rows: IPlanRow[];
    totals: IPlanTotals;
    lookup: OperatorLookup;
    charNames: { [key in string]?: AutoName };
    today: Date;
    onAllocate: (key: string, pulls: number) => void;
    /** Commits a preset count and keeps the banner's potential picks, so the verdict can say whether the count covers them. */
    onPreset: (key: string, pulls: number) => void;
    onSetTarget: (key: string, charId: string, copies: number) => void;
    /** Clears one banner: its committed pulls and its potential picks. */
    onClearRow: (key: string) => void;
    onReset: () => void;
    onExport: () => void;
    /** Unix seconds of the projection's last day, for the Left over hint. */
    horizonAt?: number;
}

export function PullsBanners({ rows, totals, lookup, charNames, today, onAllocate, onPreset, onSetTarget, onClearRow, onReset, onExport, horizonAt }: IPullsBannersProps): React.ReactElement {
    const t: PullsT = useT("tools");
    const f = useFormatters();
    const locale = useLocale();
    const events = useQuery(releaseEventsQueryOptions());
    const planned = totals.allocated > 0;
    // Said once for the whole list, not per row.
    const inferred = rows.filter((r) => r.model.inferred).length;

    // A banner often ships no art of its own and borrows the event it is anchored to,
    // which is how the Banners and Planner tabs get a picture on every row.
    const eventArt = React.useMemo(() => {
        const map: EventArt = new Map();
        for (const e of events.data?.events ?? []) map.set(e.cnId, { cn: e.nameCn, en: e.nameEn, auto: e.nameEnAuto, imagePath: e.imagePath });
        return map;
    }, [events.data]);

    return (
        <Card className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="flex min-w-0 flex-col gap-1">
                    <SectionTitle>
                        <span className="inline-flex items-center gap-1.5">
                            {t("release.pulls.plan.title")}
                            <InfoHint label={t("release.pulls.plan.hint.aria")} align="start">
                                {t("release.pulls.plan.hint")}
                            </InfoHint>
                        </span>
                        <span className="font-medium font-sans text-[12px] text-muted-foreground">{t("release.pulls.plan.count", { count: rows.length })}</span>
                    </SectionTitle>
                    {inferred > 0 && <p className="m-0 font-sans text-[12px] text-warning-foreground leading-normal">{t("release.pulls.plan.inferredCount", { count: inferred })}</p>}
                </div>
                <div className="flex flex-none items-center gap-2">
                    <Button size="sm" variant="outline" onClick={onExport} disabled={rows.length === 0}>
                        {t("release.pulls.plan.export")}
                    </Button>
                    <Tooltip>
                        <TooltipTrigger render={<Button size="icon-sm" variant="ghost" onClick={onReset} disabled={!planned} aria-label={t("release.pulls.plan.reset")} />}>
                            <RotateCcw className="size-4" />
                        </TooltipTrigger>
                        <TooltipPopup>{t("release.pulls.plan.reset")}</TooltipPopup>
                    </Tooltip>
                </div>
            </div>

            {/* Hidden until something is planned: with nothing committed, Left over only repeats the
                budget card's By date. The first group spells out Planned = funded on time + short, so
                "Planned 184, short 174" cannot read as a contradiction; the short figure is the rows'
                "short on this date" badges summed. Left over is a different quantity (the horizon bank
                less what is funded on time), so it sits apart, behind its own hint. */}
            {planned && (
                <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-3 rounded-lg border border-border bg-muted/30 px-3 py-2.5">
                    <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
                        <Stat label={t("release.pulls.plan.committed")} value={f.number(totals.allocated)} />
                        {totals.shortfall > 0 && <Stat label={t("release.pulls.plan.funded")} value={f.number(totals.spent)} />}
                        {totals.shortfall > 0 && <Stat label={t("release.pulls.plan.overrun", { count: totals.shortBanners })} value={f.number(totals.shortfall)} className="text-warning-foreground" />}
                    </div>
                    <Stat
                        label={t("release.pulls.plan.remaining")}
                        value={f.number(totals.remaining)}
                        hint={<InfoHint label={t("release.pulls.plan.remaining.hint.aria")}>{t("release.pulls.plan.remaining.hint", { date: horizonAt === undefined ? "" : formatDate(horizonAt, locale) })}</InfoHint>}
                        className="border-border border-l pl-8"
                    />
                </div>
            )}

            {/* The rows still plan without the events list; only the borrowed names and art are lost,
                so the failure is a notice above them rather than a replacement for them. */}
            {events.isError && <LoadFailed layout="inline" message={t("release.pulls.plan.eventsError")} onRetry={() => void events.refetch()} />}

            {rows.length === 0 ? (
                <ReleaseEmpty title={t("release.pulls.plan.title")} description={t("release.pulls.banners.empty")} />
            ) : (
                <div className="flex flex-col">
                    {rows.map((row) => (
                        <PlanRow key={row.key} row={row} lookup={lookup} charNames={charNames} today={today} t={t} onAllocate={onAllocate} onPreset={onPreset} onSetTarget={onSetTarget} onClearRow={onClearRow} eventArt={eventArt} />
                    ))}
                </div>
            )}
        </Card>
    );
}

/**
 * What each goal measures, in its own words. A fixed "Either one / Both" read as nonsense
 * on an Orienteering pool of six: "Both" sat 9 rolls above "This operator".
 */
function useGoalLabel(row: IPlanRow, t: PullsT): (key: PullGoalKey) => string {
    const yours = t("release.pulls.plan.yourGoal");
    const any = t("release.pulls.plan.goal.any");
    const specific = t("release.pulls.plan.goal.specific");
    const both = t("release.pulls.plan.goal.both");
    const bothMulti = t("release.pulls.plan.goal.bothMulti");
    const maxPot = t("release.pulls.plan.goal.maxPot");
    const labels: Record<PullGoalKey, string> = { yours, any, specific, both: row.model.featuredCount > 2 ? bothMulti : both, maxPot };
    return (key) => labels[key];
}

/** The goal verdict's arithmetic: typed pulls plus free ones, the same sum `summaryGoal.gap` uses. */
function Formula({ row, goal, gap, t }: { row: IPlanRow; goal: number; gap: number; t: PullsT }): React.ReactElement {
    const f = useFormatters();
    const short = gap > 0;
    const total = row.allocated + row.freePulls;
    const text =
        row.freePulls > 0
            ? short
                ? t("release.pulls.plan.sumFreeGap", { spent: f.number(row.allocated), free: f.number(row.freePulls), total: f.number(total), gap: f.number(gap), goal: f.number(goal) })
                : t("release.pulls.plan.sumFreeCovers", { spent: f.number(row.allocated), free: f.number(row.freePulls), total: f.number(total), goal: f.number(goal) })
            : short
              ? t("release.pulls.plan.sumGap", { total: f.number(total), gap: f.number(gap), goal: f.number(goal) })
              : t("release.pulls.plan.sumCovers", { total: f.number(total), goal: f.number(goal) });
    return <span className={cn("font-mono text-[12px] tabular-nums", short ? "text-warning-foreground" : "text-success-foreground")}>{text}</span>;
}

/**
 * The row's two verdicts from `rowStatus`, worded apart: the goal ("Covers ~57", "20 under
 * ~57") and the bank on this banner's date ("100 short on this date"). A covered goal the bank
 * cannot pay in time is shown neutral rather than green, so the two never read as a contradiction.
 */
function StatusBadges({ status, available, t }: { status: IRowStatus | null; available: number; t: PullsT }): React.ReactElement | null {
    const f = useFormatters();
    if (!status) return null;
    const { goal, short } = status;
    return (
        <>
            {goal?.kind === "covered" && <Badge variant={short > 0 ? "outline" : "success"}>{goal.spare > 0 ? t("release.pulls.plan.status.coveredSpare", { goal: f.number(goal.goal), spare: f.number(goal.spare) }) : t("release.pulls.plan.status.covered", { goal: f.number(goal.goal) })}</Badge>}
            {goal?.kind === "under" && <Badge variant="warning">{t("release.pulls.plan.status.under", { count: f.number(goal.pulls), goal: f.number(goal.goal) })}</Badge>}
            {short > 0 && (
                <Tooltip>
                    <TooltipTrigger render={<Badge variant="warning" tabIndex={0} />}>{t("release.pulls.plan.status.short", { count: f.number(short) })}</TooltipTrigger>
                    <TooltipPopup className="max-w-xs">{t("release.pulls.plan.status.short.title", { available: f.number(available) })}</TooltipPopup>
                </Tooltip>
            )}
        </>
    );
}

/**
 * What this banner is expected to cost, and whether the plan pays it: one line naming the
 * active goal, opening onto every goal. Each goal is a button that fills the pull count in,
 * so the estimates are the control rather than a readout you have to copy by hand.
 */
function PullTargets({ row, summary, t, onPreset }: { row: IPlanRow; summary: ISummaryGoal | null; t: PullsT; onPreset: (key: string, pulls: number) => void }): React.ReactElement {
    const f = useFormatters();
    const rt: TypedRichT<typeof messages> = useRichT("tools");
    const pct = usePct();
    const labelOf = useGoalLabel(row, t);
    const goals = pullGoals(row);

    /* ATTAIN and CLASSIC_ATTAIN boost no 6*, so every goal would be "never". Their one
       promise, an unowned first 6*, is what the row says instead. */
    if (!summary) return <p className="m-0 font-sans text-[12px] text-muted-foreground leading-normal">{t("release.pulls.plan.noRateUp")}</p>;

    const { goal, matched, gap } = summary;
    const active = goal.estimate;
    const { estimate, maxPot, goalEstimate } = row;
    const worstTail = Math.max(estimate.specific.unresolved, estimate.both?.unresolved ?? 0, maxPot.unresolved, goalEstimate?.unresolved ?? 0);
    const pulls = <span className="font-bold font-mono text-primary tabular-nums">{f.number(active.p50)}</span>;
    /* A p90 of zero is a SENTINEL, not a pull count: the curve never reached nine runs
       in ten inside the horizon. Printed raw it read "358 on average, 0 if unlucky".
       The mean is truncated at the same horizon, so it is a floor (the plus). */
    const line =
        active.p90 > 0
            ? rt("release.pulls.plan.summaryLine", { goal: labelOf(goal.key), pulls, mean: f.number(Math.round(active.mean)), p90: f.number(active.p90) })
            : rt("release.pulls.plan.summaryLineOpen", { goal: labelOf(goal.key), pulls, mean: f.number(Math.round(active.mean)), horizon: f.number(estimate.horizon) });

    /* Goal list folds away and starts closed, so an untouched row costs one line. The trigger
       carries the active goal while closed. */
    return (
        <Collapsible className="flex min-w-0 flex-col gap-1">
            <CollapsibleTrigger className="group -mx-1.5 flex min-h-8 min-w-0 max-w-full items-center gap-x-1.5 self-start rounded-md px-1.5 py-1 text-left transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2">
                <span className="min-w-0 font-sans text-[12.5px] text-muted-foreground leading-snug">{line}</span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" aria-hidden="true" />
            </CollapsibleTrigger>

            <CollapsiblePanel>
                <div className="mt-1 flex flex-col gap-1.5 rounded-lg border border-border bg-muted/20 px-2.5 py-2">
                    <span className="inline-flex items-center gap-1.5">
                        <Kicker>{t("release.pulls.plan.estimated")}</Kicker>
                        <InfoHint label={t("release.pulls.modelNote.aria")}>{t("release.pulls.modelNote", { base: Math.round(BASE_SIX_RATE * 100), step: Math.round(SOFT_PITY_INCREMENT * 100), after: SOFT_PITY_START })}</InfoHint>
                    </span>
                    <ul className="m-0 grid list-none grid-cols-1 gap-1 p-0 sm:grid-cols-2">
                        {goals.map((g) => {
                            const on = matched && g.key === goal.key;
                            const label = labelOf(g.key);
                            const commit = goalCommit(row, g.estimate.p50);
                            return (
                                <li key={g.key}>
                                    <button
                                        type="button"
                                        aria-pressed={on}
                                        aria-label={t("release.pulls.plan.goalPick", { count: f.number(commit), goal: label })}
                                        /* Every goal commits its cost less the banner's free rolls
                                           (`goalCommit`), and none of them touches the potential picks. */
                                        onClick={() => onPreset(row.key, commit)}
                                        className={cn(
                                            "flex min-h-8 pointer-coarse:min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-md border px-2 text-left transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2",
                                            // A border on every row, not just on hover: these ARE the
                                            // panel's control, and on touch there is no hover to
                                            // reveal that. Without it they read as a definition list.
                                            on ? "border-primary/50 bg-primary/10" : "border-border/50",
                                        )}
                                    >
                                        <span className={cn("min-w-0 truncate font-sans text-[12px]", on ? "text-foreground" : "text-muted-foreground")}>{label}</span>
                                        <span className={cn("shrink-0 font-mono text-[12px] tabular-nums", on ? "font-bold text-foreground" : "text-muted-foreground")}>{t("release.pulls.plan.goalValue", { count: f.number(g.estimate.p50) })}</span>
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                    {/* The arithmetic is shown, not performed silently. This line counts the banner's own
                        free rolls and the budget cannot (free rolls never enter the pool), so they would
                        read as two disagreeing figures. "30 + 24 free = 54" makes them two facts. */}
                    {row.allocated + row.freePulls > 0 && <Formula row={row} goal={active.p50} gap={gap} t={t} />}
                    {worstTail >= 0.005 && <span className="font-sans text-[12px] text-muted-foreground">{t("release.pulls.plan.estimatedTail", { percent: pct(worstTail, 1), horizon: f.number(estimate.horizon) })}</span>}
                </div>
            </CollapsiblePanel>
        </Collapsible>
    );
}

/**
 * A featured operator with a potential stepper. Looks like `OpRef` but isn't a
 * link: here the operator is an input, and navigating away mid-plan is wrong.
 * Zero means "not pulling for this one", so it shows a word, not a bare 0.
 */
function OperatorPot({ id, lookup, name, copies, onSet, t }: { id: string; lookup: OperatorLookup; name: AutoName | null; copies: number; onSet: (copies: number) => void; t: PullsT }): React.ReactElement {
    const autoOn = useAutoTranslate();
    const entry = lookup.get(id);
    const label = operatorLabel(id, entry, name, autoOn);
    const rarity = entry ? rarityToNumber(entry.rarity) : null;
    const active = copies > 0;
    return (
        <div className={cn("inline-flex min-w-0 max-w-full shrink-0 items-center gap-1.5 rounded-md border py-0.5 pr-0.5 pl-0.5 font-medium font-sans text-[12px] transition-colors", active ? "border-primary bg-primary/15 text-foreground" : "border-border/60 bg-secondary/40 text-muted-foreground")}>
            <span className={cn("inline-flex size-6 shrink-0 items-center justify-center overflow-hidden rounded font-bold font-sans text-[11px]", rarity === null && "bg-muted text-muted-foreground")} style={rarity === null ? undefined : { backgroundColor: `var(--rarity-${rarity})` }}>
                <OperatorAvatar charId={id} name={label.text} server={entry ? undefined : "cn"} />
            </span>
            <span className="min-w-0 truncate" title={entry?.name ?? id}>
                {label.text}
            </span>
            {/* The provenance tag is the first thing to go when space is tight, and it
                comes back at xl rather than sm: sm is where the row is TIGHTEST, not
                widest, so revealing anything there is backwards. */}
            {label.auto && (
                <span className="hidden shrink-0 xl:inline">
                    <AutoTag source={label.auto.source} />
                </span>
            )}
            <span className="inline-flex shrink-0 items-center rounded bg-background/60">
                <Button variant="ghost" size="icon-sm" className="sm:size-8" onClick={() => onSet(copies - 1)} disabled={copies <= 0} aria-label={t("release.pulls.plan.potLess", { operator: label.text })}>
                    <Minus aria-hidden="true" className="size-3.5" />
                </Button>
                <span className={cn("min-w-9 text-center font-mono text-[12px] tabular-nums", active ? "font-bold text-foreground" : "text-muted-foreground")}>{active ? t("release.pulls.plan.potValue", { count: copies }) : t("release.pulls.plan.potNone")}</span>
                <Button variant="ghost" size="icon-sm" className="sm:size-8" onClick={() => onSet(copies + 1)} disabled={copies >= MAX_POT_COPIES} aria-label={t("release.pulls.plan.potMore", { operator: label.text })}>
                    <Plus aria-hidden="true" className="size-3.5" />
                </Button>
            </span>
        </div>
    );
}

function Preset({ onClick, disabled, title, children }: { onClick: () => void; disabled?: boolean; title: string; children: React.ReactNode }): React.ReactElement {
    return (
        <Tooltip>
            <TooltipTrigger render={<Button size="sm" variant="ghost" className="h-8 px-2 font-mono text-[12px] text-primary sm:h-8" onClick={onClick} disabled={disabled} />}>{children}</TooltipTrigger>
            <TooltipPopup className="max-w-xs">{title}</TooltipPopup>
        </Tooltip>
    );
}

interface IPlanRowProps {
    row: IPlanRow;
    lookup: OperatorLookup;
    charNames: { [key in string]?: AutoName };
    today: Date;
    t: PullsT;
    onAllocate: (key: string, pulls: number) => void;
    onPreset: (key: string, pulls: number) => void;
    onSetTarget: (key: string, charId: string, copies: number) => void;
    onClearRow: (key: string) => void;
    eventArt: EventArt;
}

/** One banner. Caveats that would repeat per row are said once above the list. */
function PlanRow({ row, lookup, charNames, today, t, onAllocate, onPreset, onSetTarget, onClearRow, eventArt }: IPlanRowProps): React.ReactElement {
    const locale = useLocale();
    const f = useFormatters();
    const autoOn = useAutoTranslate();
    const { banner, model } = row;

    /**
     * The banner's own art, or the art of the event it is ANCHORED to. Nothing else: an event
     * merely opening the same CN day is a calendar coincidence and put the wrong key art on
     * banners. With neither, the row shows its operators.
     */
    const anchor = banner.anchorActivity ? eventArt.get(banner.anchorActivity) : undefined;
    const art = useArt(banner.imagePath ?? anchor?.imagePath ?? null);
    const alt = resolveName(banner.nameCn, null, banner.nameEnAuto, autoOn).text;
    // Every rate-up operator, not the first three: an Orienteering pool features six.
    // On a phone the art is a wide thin strip, not a square that eats half the row.
    const visual = art.src ? <img src={art.src} alt={alt} loading="lazy" onError={art.onError} className="aspect-[5/2] w-full rounded-md bg-muted object-cover" /> : row.featured.length > 0 ? <FaceStrip ids={row.featured} lookup={lookup} /> : null;

    const tagLabel = useBannerLabel();
    const summary = summaryGoal(row);
    const status = rowStatus(row, summary);
    const targets = planTargets(row);
    // The threshold itself, for the tooltip: `targets.guarantee` is what the player
    // must commit to reach it, which is lower whenever the banner gives free pulls.
    const g = model.guarantee;
    const rawGuarantee = g.kind === "linkage" ? (g.at ?? null) : g.kind === "selection" ? (g.first ?? null) : null;
    const inputId = `plan-alloc-${row.key}`;
    const step = (delta: number) => onAllocate(row.key, Math.max(0, row.allocated + delta));
    const touched = row.allocated > 0 || row.totalCopies > 0;
    const undated = banner.resolution.status === "unmodelled" || banner.resolution.status === "independent";

    return (
        /**
         * Not `ListRow`: its `sm:grid-cols-[240px_minmax(0,1fr)_minmax(240px,auto)]`
         * has a 504px floor, so at 640px the content column dropped from 435px to 72px.
         * Breakpoints here follow the content: the art only takes a column from md, where
         * the stepper and its "of N" line still fit beside it.
         */
        <div className="grid grid-cols-1 gap-x-5 gap-y-3 border-border border-t py-4 first:border-t-0 first:pt-1 md:grid-cols-[280px_minmax(0,1fr)] md:items-start xl:grid-cols-[340px_minmax(0,1fr)]">
            <div className="min-w-0">{visual}</div>
            <div className="flex min-w-0 flex-col gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                    {/* Two lines rather than an ellipsis: at phone width a long banner name lost its last word. */}
                    <CnName cn={banner.nameCn} auto={banner.nameEnAuto} primaryClassName="line-clamp-2 whitespace-normal text-clip font-sans font-semibold text-[15px] text-foreground" compact>
                        <Tag>{tagLabel(banner.ruleType)}</Tag>
                    </CnName>
                    {/* Baseline, not centred: `ResolutionBadge` is two lines tall with a range or a
                        source, and centring a one-line date against it dropped the date between the
                        badge's lines. On a baseline they share its first line. */}
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                        {/* The badge already prints the start date, except for these two statuses. */}
                        {undated && <span className="font-mono text-[12px] text-muted-foreground tabular-nums">{formatDate(row.enStart, locale)}</span>}
                        <ResolutionBadge resolution={banner.resolution} today={today} className="sm:items-start" />
                    </div>
                </div>

                {/* No steppers on a banner with no rate-up: its operators are not a target. */}
                {row.featured.length > 0 && model.rateUp !== "none" && (
                    /* On a phone the chips scroll sideways inside the column: wrapped, six of them stacked
                       one per line. The right-edge fade is the only sign more chips sit off screen, so it is
                       painted in the card's own `--card` colour (a transparency mask vanished on the dark
                       card), and the trailing padding lets the last chip scroll fully clear of it. */
                    <div className="relative">
                        <div className="flex gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible sm:pb-0">
                            {row.featured.map((id) => (
                                <OperatorPot key={id} id={id} lookup={lookup} name={charNames[id] ?? null} copies={row.targets[id] ?? 0} onSet={(copies) => onSetTarget(row.key, id, copies)} t={t} />
                            ))}
                            <span aria-hidden="true" className="w-8 shrink-0 sm:hidden" />
                        </div>
                        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-card to-transparent sm:hidden" />
                    </div>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <div className="flex items-center gap-1">
                        <label htmlFor={inputId} className="sr-only">
                            {t("release.pulls.plan.allocate")}
                        </label>
                        <Button size="sm" variant="outline" className="size-8 shrink-0 p-0 sm:size-8" onClick={() => step(-10)} disabled={row.allocated === 0} aria-label={`${t("release.pulls.plan.allocate")} -10`}>
                            <Minus className="size-3.5" />
                        </Button>
                        <Input
                            id={inputId}
                            type="number"
                            inputMode="numeric"
                            min={0}
                            max={9999}
                            value={row.allocated}
                            onChange={(e) => {
                                const next = Number(e.target.value);
                                if (!Number.isFinite(next)) return;
                                onAllocate(row.key, Math.min(9999, Math.max(0, Math.floor(next))));
                            }}
                            className={cn("h-8 w-20 text-right font-mono tabular-nums", row.shortfall > 0 && "border-warning/60")}
                        />
                        <Button size="sm" variant="outline" className="size-8 shrink-0 p-0 sm:size-8" onClick={() => step(10)} aria-label={`${t("release.pulls.plan.allocate")} +10`}>
                            <Plus className="size-3.5" />
                        </Button>
                        {/* Budget, not odds (the goal line answers that in rolls): the input's own
                            count against what the bank holds that day, free rolls said once here.
                            Derived figures drifted: leftover pinned to zero on every overcommitted
                            row, and capped `spent` said "spending 339" where 397 was entered. */}
                        <span className="ml-1 font-mono text-[12.5px] text-muted-foreground tabular-nums">{t("release.pulls.plan.ofAvailable", { available: f.number(row.available), free: row.freePulls })}</span>
                    </div>

                    {/* Only rendered when non-empty: an always-present empty line still
                    costs the row's gap and pushed every row apart. */}
                    {(status || (row.sparkMet && model.spark !== null)) && (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <StatusBadges status={status} available={row.available} t={t} />
                            {row.sparkMet && model.spark !== null && (
                                <Tooltip>
                                    <TooltipTrigger render={<Badge variant="success" tabIndex={0} />}>{t("release.pulls.banners.sparkMet", { spark: model.spark })}</TooltipTrigger>
                                    <TooltipPopup className="max-w-xs">{t("release.pulls.plan.sparkTitlePlain", { spark: f.number(model.spark) })}</TooltipPopup>
                                </Tooltip>
                            )}
                        </div>
                    )}

                    {/* Each preset names what it is (bank, bonus copy, guarantee): bare numbers
                        read as random stats. */}
                    <div className="flex min-w-0 flex-wrap items-center">
                        {/* Not offered with nothing banked on this date: it would set the count to zero. */}
                        {targets.max > 0 && (
                            <Preset onClick={() => onPreset(row.key, targets.max)} title={t("release.pulls.plan.maxTitle", { count: f.number(targets.max) })}>
                                {t("release.pulls.plan.maxLabel")}
                            </Preset>
                        )}
                        {targets.spark !== null && model.spark !== null && (
                            <Preset
                                onClick={() => onPreset(row.key, targets.spark ?? 0)}
                                title={row.freePulls > 0 ? t("release.pulls.plan.sparkTitle", { spark: f.number(model.spark), free: f.number(row.freePulls), count: f.number(targets.spark) }) : t("release.pulls.plan.sparkTitlePlain", { spark: f.number(model.spark) })}
                            >
                                {t("release.pulls.plan.spark", { count: targets.spark })}
                            </Preset>
                        )}
                        {targets.guarantee !== null && rawGuarantee !== null && (
                            <Preset
                                onClick={() => onPreset(row.key, targets.guarantee ?? 0)}
                                title={row.freePulls > 0 ? t("release.pulls.plan.guaranteeTitle", { at: f.number(rawGuarantee), free: f.number(row.freePulls), count: f.number(targets.guarantee) }) : t("release.pulls.plan.guaranteeTitlePlain", { at: f.number(rawGuarantee) })}
                            >
                                {t("release.pulls.plan.guarantee", { count: targets.guarantee })}
                            </Preset>
                        )}
                        {/* Clears the potential picks too, else operators stay marked P6 with
                            nothing committed and the next rebuild prices that goal and restores
                            the count. */}
                        {touched && (
                            <Preset onClick={() => onClearRow(row.key)} title={t("release.pulls.plan.clearTitle")}>
                                {t("release.pulls.plan.clear")}
                            </Preset>
                        )}
                    </div>
                </div>

                <PullTargets row={row} summary={summary} t={t} onPreset={onPreset} />
            </div>
        </div>
    );
}

/**
 * The banner's rate-up operators, for a banner with no art to show.
 *
 * Four and up letterbox rather than crop. An Orienteering pool features six; at six a cropping
 * square shows a sliver of each face, so past three the faces keep their whole width and share
 * the strip instead.
 */
function FaceStrip({ ids, lookup }: { ids: string[]; lookup: OperatorLookup }): React.ReactElement {
    const many = ids.length > 3;
    return (
        <div className="flex aspect-[5/2] w-full items-center justify-center gap-1 overflow-hidden rounded-md bg-linear-to-br from-zinc-800 to-zinc-950 p-1.5 sm:p-2">
            {ids.map((id) => (
                <Face key={id} id={id} onEn={lookup.has(id)} many={many} />
            ))}
        </div>
    );
}

function Face({ id, onEn, many }: { id: string; onEn: boolean; many: boolean }): React.ReactElement | null {
    const [failed, setFailed] = React.useState(false);
    if (failed) return null;
    return <img src={getAvatarById(id, onEn ? undefined : "cn")} alt="" width={64} height={64} loading="lazy" onError={() => setFailed(true)} className={cn("h-full rounded-sm", many ? "min-w-0 flex-1 object-contain" : "aspect-square flex-none object-cover")} />;
}
