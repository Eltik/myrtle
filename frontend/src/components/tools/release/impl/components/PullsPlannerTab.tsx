import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import * as React from "react";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { type TypedRichT, useGamedataServer, useLocale, useRichT, useT } from "#/lib/i18n";
import { formatDate } from "../helpers";
import { MAX_POT_COPIES } from "../pulls/odds";
import { planToCsv, pricePicks } from "../pulls/plan";
import { usePullsSettings } from "../pulls/store";
import { usePullsPlan } from "../pulls/usePullsPlan";
import { PullsBanners } from "./PullsBanners";
import { PullsBudget } from "./PullsBudget";
import { PullsChart } from "./PullsChart";
import type { messages } from "./PullsPlannerTab.messages";
import type { PullsT } from "./PullsShared";
import { buildOperatorLookup, ReleaseError, ReleaseLoading } from "./shared";

interface IPullsPlannerTabProps {
    today: Date;
}

export function PullsPlannerTab({ today }: IPullsPlannerTabProps): React.ReactElement {
    const t: PullsT = useT("tools");
    const rt: TypedRichT<typeof messages> = useRichT("tools");
    const locale = useLocale();
    const [settings, setSettings, ready] = usePullsSettings();
    const index = useQuery(operatorsIndexQueryOptions(useGamedataServer()));
    const lookup = React.useMemo(() => buildOperatorLookup(index.data), [index.data]);

    /**
     * The panels below are cheap except for the plan, which runs an exact DP per
     * banner row: forty rows measures about 50 ms, and both a keystroke in the
     * resources fields and a click on a plus button change `settings` identity.
     * Deferring the settings that feed the derived work keeps the inputs painting at
     * once and lets the tables catch up a frame later.
     */
    const deferred = React.useDeferredValue(settings);

    // The outfit picks from the Skins Planner are reserved out of the Originite balance
    // before any of it is converted, so a pick there is a step down in pulls here.
    const { banners, skins, days, plan } = usePullsPlan(deferred, today);

    const allocate = React.useCallback(
        (key: string, pulls: number) =>
            setSettings((s) => {
                const allocations = { ...s.allocations };
                // Zero is "not planned", not "planned zero", so the key leaves rather
                // than accumulating an entry per banner the user ever touched.
                if (pulls > 0) allocations[key] = pulls;
                else delete allocations[key];
                return { ...s, allocations };
            }),
        [setSettings],
    );

    /**
     * Setting a potential is the fast path into a plan: the pull count follows from the
     * operators wanted rather than being typed.
     *
     * The count is SET to the joint estimate rather than summed per operator, because medians
     * DO NOT add, in either direction. Two copies of one rate-up is 171 rolls against
     * twice-70 of 140, dearer, because the median of a sum is pulled toward the mean of a
     * right-skewed wait. One copy of each is 126, cheaper than 140, because the two operators
     * share the six-star pool. Only the joint walk gets both cases right.
     *
     * The walk runs HERE, on the click, not in an effect watching the plan: that version
     * rewrote the count on every rebuild, so pressing Spark or Guarantee set the number and had
     * it snatched back a frame later.
     */
    const setTarget = React.useCallback(
        (key: string, charId: string, copies: number) => {
            const row = plan.rows.find((r) => r.key === key);
            const clamped = Math.max(0, Math.min(MAX_POT_COPIES, Math.floor(copies)));
            // From the LIVE settings, not from `row`, which is built off the deferred
            // copy: two quick presses would both read the pre-first-press picks and
            // the second would write P1 where P2 was asked for.
            const current = { ...(settings.targets[key] ?? {}) };
            if (clamped > 0) current[charId] = clamped;
            else delete current[charId];

            /**
             * The walk runs HERE, before the state update, not inside the updater: React may
             * call an updater more than once per dispatch and the walk is up to 297 ms (the
             * delay between pressing a plus and seeing the number move). It is memoised, so the
             * rebuild that follows gets the cached answer. `pricePicks` commits the goal less
             * the banner's free rolls, so a pick the free rolls cover alone commits nothing.
             */
            const wanted = Object.keys(current).length > 0;
            const priced = wanted && row ? pricePicks(row, current) : null;

            setSettings((s) => {
                const targets = { ...s.targets };
                const allocations = { ...s.allocations };
                if (wanted) {
                    targets[key] = current;
                    if (priced !== null && priced > 0) allocations[key] = priced;
                    else if (priced !== null) delete allocations[key];
                } else {
                    delete targets[key];
                    delete allocations[key];
                }
                return { ...s, targets, allocations };
            });
        },
        [setSettings, plan.rows, settings.targets],
    );

    /**
     * A preset from the goal list or the preset buttons: commit that many pulls and KEEP the
     * banner's potential picks. Dropping them discarded an operator choice without a word; kept,
     * "Your goal" still describes the operators and the row's verdict says whether the preset's
     * count covers them. The next potential press re-prices the count from the picks.
     */
    const preset = React.useCallback((key: string, pulls: number) => allocate(key, pulls), [allocate]);

    /** One banner back to untouched: the committed pulls and the potentials both go. */
    const clearRow = React.useCallback(
        (key: string) =>
            setSettings((s) => {
                const allocations = { ...s.allocations };
                const targets = { ...s.targets };
                delete allocations[key];
                delete targets[key];
                return { ...s, allocations, targets };
            }),
        [setSettings],
    );

    const resetPlan = React.useCallback(() => setSettings((s) => ({ ...s, allocations: {}, targets: {} })), [setSettings]);

    const exportPlan = React.useCallback(() => {
        const csv = planToCsv(plan.rows, (at) => formatDate(at, locale));
        const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "arknights-pull-plan.csv";
        link.click();
        URL.revokeObjectURL(url);
    }, [plan.rows, locale]);

    /**
     * Where the plan takes rolls out of the bank, for the projection chart at the end of the page.
     * `spent` rather than `allocated`: an allocation the bank cannot pay for does not
     * leave it, and drawing the overrun as a withdrawal would show a balance falling
     * by rolls the user never had.
     */
    const spend = React.useMemo(() => plan.rows.filter((r) => r.spent > 0).map((r) => ({ at: r.enStart, pulls: r.spent })), [plan.rows]);

    if (!ready) return <ReleaseLoading />;
    if (banners.isError) return <ReleaseError onRetry={() => banners.refetch()} />;

    return (
        <div className="flex flex-col gap-3">
            <PullsBudget settings={settings} setSettings={setSettings} days={days} committed={plan.totals.spent} freePulls={plan.totals.freePulls} skins={skins} />

            {banners.isPending ? (
                <ReleaseLoading />
            ) : (
                <PullsBanners rows={plan.rows} totals={plan.totals} lookup={lookup} charNames={banners.data?.charNames ?? {}} today={today} onAllocate={allocate} onPreset={preset} onSetTarget={setTarget} onClearRow={clearRow} onReset={resetPlan} onExport={exportPlan} horizonAt={days.at(-1)?.at} />
            )}

            <p className="m-0 font-sans text-[12.5px] text-muted-foreground leading-normal">
                {rt("release.pulls.chanceLinks", {
                    odds: (
                        <Link to="/gacha/odds" className="text-primary underline-offset-2 hover:underline">
                            {t("release.pulls.chanceLinks.odds")}
                        </Link>
                    ),
                    simulator: (
                        <Link to="/gacha/simulator" className="text-primary underline-offset-2 hover:underline">
                            {t("release.pulls.chanceLinks.simulator")}
                        </Link>
                    ),
                })}
            </p>

            <PullsChart days={days} spend={spend} spendOriginite={settings.spendOriginite} />
        </div>
    );
}
