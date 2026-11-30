import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { InfoHint } from "#/components/ui/info-hint";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { releaseBannersQueryOptions, releaseEventsQueryOptions, releaseLagQueryOptions } from "#/lib/api/release";
import { useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import type { messages } from "./EventsBannersPage.messages";
import { ModelSummary } from "./impl/components/ModelSummary";
import { type IOverrideTarget, OverrideSheet } from "./impl/components/overrides/OverrideSheet";
import { buildOperatorLookup, ReleaseEmpty, ReleaseError, ReleaseLoading, ToggleField } from "./impl/components/shared";
import { type IUpcomingContext, UpcomingBannerRow, UpcomingEventRow, UpcomingGroupRow } from "./impl/components/UpcomingRows";
import { buildUpcoming, type UpcomingRow } from "./impl/upcoming";
import { useReleaseOverrides } from "./impl/useReleaseOverrides";

type PageT = TypedT<typeof messages>;

interface IEventsBannersPageProps {
    today: Date;
}

export function EventsBannersPage({ today }: IEventsBannersPageProps): React.ReactElement {
    const t: PageT = useT("tools");
    const events = useQuery(releaseEventsQueryOptions());
    const banners = useQuery(releaseBannersQueryOptions());
    const lag = useQuery(releaseLagQueryOptions());
    const index = useQuery(operatorsIndexQueryOptions(useGamedataServer()));
    const [showPast, setShowPast] = React.useState(false);
    const [stageOnly, setStageOnly] = React.useState(true);
    const { canEdit, overrides } = useReleaseOverrides();
    const [overrideTarget, setOverrideTarget] = React.useState<IOverrideTarget | null>(null);

    const allEvents = events.data?.events;
    const allBanners = banners.data?.banners;
    const model = events.data?.model ?? banners.data?.model ?? null;
    const lookup = React.useMemo(() => buildOperatorLookup(index.data), [index.data]);
    const eventNames = React.useMemo(() => new Map<string, ReleaseEvent>((allEvents ?? []).map((e) => [e.cnId, e])), [allEvents]);
    const upcoming = React.useMemo(() => buildUpcoming({ events: allEvents ?? [], banners: allBanners ?? [], model, today, showPast, stageOnly }), [allEvents, allBanners, model, today, showPast, stageOnly]);
    const independence = React.useMemo(() => {
        const list = (banners.data?.ruleIndependence ?? []).filter((r) => r.independent);
        if (list.length === 0) return null;
        return list.map((r) => t("release.banners.independence.item", { type: r.ruleType.toLowerCase().replaceAll("_", " "), rate: Math.round(r.mismatchRate * 100), count: r.events })).join(", ");
    }, [banners.data, t]);
    const ctx: IUpcomingContext = React.useMemo(() => ({ today, lookup, charNames: banners.data?.charNames ?? {}, eventNames, editor: canEdit ? { overrides, open: setOverrideTarget } : null }), [today, lookup, banners.data, eventNames, canEdit, overrides]);

    if (events.isPending || banners.isPending) return <ReleaseLoading />;
    if (events.isError && banners.isError)
        return (
            <ReleaseError
                onRetry={() => {
                    void events.refetch();
                    void banners.refetch();
                }}
            />
        );

    const total = (allEvents?.length ?? 0) + (allBanners?.length ?? 0);

    return (
        <div className="flex flex-col gap-3">
            {events.isError && <ReleaseError onRetry={() => events.refetch()} />}
            {banners.isError && <ReleaseError onRetry={() => banners.refetch()} />}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <ToggleField id="upcoming-stage-only" label={t("release.events.stageOnly")} checked={stageOnly} onChange={setStageOnly} />
                <ToggleField id="upcoming-show-past" label={t("release.events.showPast")} checked={showPast} onChange={setShowPast} />
                <span className="inline-flex items-center gap-1.5 font-medium font-mono text-[11px] text-muted-foreground">
                    {t("release.upcoming.count", { events: upcoming.shownEvents, banners: upcoming.shownBanners })}
                    <InfoHint label={t("release.upcoming.about")}>
                        {t("release.upcoming.grouping")} {t("release.banners.rosterNote")}
                    </InfoHint>
                </span>
            </div>
            <ModelSummary model={model} backtest={lag.data?.backtest} yearly={events.data?.yearly ?? banners.data?.yearly} />
            {upcoming.rows.length === 0 && upcoming.scheduled.length === 0 ? (
                <ReleaseEmpty title={t("release.upcoming.empty.title")} description={total === 0 ? t("release.upcoming.empty.none") : t("release.upcoming.empty.filtered")} />
            ) : (
                <>
                    {upcoming.rows.length > 0 && <RowList rows={upcoming.rows} ctx={ctx} />}
                    {upcoming.scheduled.length > 0 && (
                        <section aria-labelledby="upcoming-scheduled" className="mt-2 flex flex-col gap-2">
                            <h3 id="upcoming-scheduled" className="m-0 flex items-center gap-1.5 font-sans font-semibold text-[13px] text-foreground">
                                {t("release.upcoming.scheduled.title")}
                                <InfoHint label={t("release.upcoming.scheduled.hint")}>
                                    {independence ? `${t("release.banners.independence", { list: independence })} ` : ""}
                                    {t("release.banners.independence.title")}
                                </InfoHint>
                            </h3>
                            <RowList rows={upcoming.scheduled} ctx={ctx} />
                        </section>
                    )}
                </>
            )}
            {canEdit && <OverrideSheet target={overrideTarget} onClose={() => setOverrideTarget(null)} />}
        </div>
    );
}

function RowList({ rows, ctx }: { rows: UpcomingRow[]; ctx: IUpcomingContext }): React.ReactElement {
    return (
        <div className="flex flex-col gap-2">
            {rows.map((row) => {
                if (row.kind === "event") return <UpcomingEventRow key={row.key} row={row} ctx={ctx} />;
                if (row.kind === "group") return <UpcomingGroupRow key={row.key} row={row} ctx={ctx} />;
                return <UpcomingBannerRow key={row.key} row={row} ctx={ctx} />;
            })}
        </div>
    );
}
