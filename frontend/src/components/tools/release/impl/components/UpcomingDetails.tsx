import * as React from "react";
import { originitePrimeHudIcon } from "#/components/operators/detail/impl/assets";
import { InfoHint } from "#/components/ui/info-hint";
import { type TypedRichT, useLocale, useRichT, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { AutoName } from "#/types/generated/AutoName";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import { useAutoTranslate } from "../autoTranslate";
import { useReleaseTimeZone } from "../helpers";
import type { messages as helperMessages } from "../helpers.messages";
import { useReleaseTagLabel } from "../labels";
import { formatReleaseRange, type IUpcomingBanner } from "../upcoming";
import { EventShop } from "./EventShop";
import { FarmStages } from "./ScheduleShared";
import { CnName, type OperatorLookup, OpRefList, resolveName, Tag } from "./shared";
import type { messages } from "./UpcomingDetails.messages";

type DetailsT = TypedT<typeof messages & typeof helperMessages>;
type DetailsRichT = TypedRichT<typeof messages>;

const HEADING = "m-0 font-sans font-semibold text-[11px] text-muted-foreground uppercase tracking-wide";

export function OpIcon({ className }: { className?: string }): React.ReactElement | null {
    const [failed, setFailed] = React.useState(false);
    if (failed) return null;
    return <img src={originitePrimeHudIcon()} alt="" aria-hidden decoding="async" loading="lazy" onError={() => setFailed(true)} className={cn("size-4 shrink-0 object-contain", className)} />;
}

function CnDates({ start, end }: { start: number; end: number }): React.ReactElement {
    const t: DetailsT = useT("tools");
    const locale = useLocale();
    const timeZone = useReleaseTimeZone();
    return (
        <span className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
            <span className="mr-1">{t("release.events.cn")}</span>
            {formatReleaseRange(start, end, locale, t, timeZone)}
        </span>
    );
}

export function EventDetails({ event, showType }: { event: ReleaseEvent; showType: boolean }): React.ReactElement {
    const t: DetailsT = useT("tools");
    const tagLabel = useReleaseTagLabel();
    const op = event.opStages.filter((s) => s.op > 0);
    return (
        <section className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                {event.nameEn && event.nameCn !== event.nameEn && (
                    <span className="font-sans text-[12px] text-muted-foreground" lang="zh-CN">
                        {event.nameCn}
                    </span>
                )}
                {showType && <Tag>{tagLabel(event.activityType)}</Tag>}
                <CnDates start={event.cnStart} end={event.cnEnd} />
            </div>
            {op.length > 0 && (
                <div className="flex flex-col gap-1">
                    <h4 className={HEADING}>{t("release.upcoming.opStages")}</h4>
                    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                        {op.map((s) => (
                            <li key={s.stageId} className={cn("inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/30 px-1.5 py-0.5 font-mono text-[11.5px] text-foreground tabular-nums", s.challenge && "border-dashed")}>
                                {s.challenge ? t("release.upcoming.opStage.cm", { code: s.code, count: s.op }) : t("release.upcoming.opStage", { code: s.code, count: s.op })}
                                <OpIcon className="size-3.5" />
                            </li>
                        ))}
                    </ul>
                </div>
            )}
            {event.farmStages.length > 0 && (
                <div className="flex flex-col gap-1">
                    <h4 className={HEADING}>{t("release.upcoming.farmStages")}</h4>
                    <FarmStages stages={event.farmStages} compact />
                </div>
            )}
            {(event.missionTokens > 0 || event.shop) && <EventShop event={event} />}
        </section>
    );
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
    return a.length === b.length && a.every((id) => b.includes(id));
}

interface IBannerDetailsProps {
    entry: IUpcomingBanner;
    lookup: OperatorLookup;
    charNames: { [key in string]?: AutoName };
    eventNames: Map<string, ReleaseEvent>;
}

export function BannerDetails({ entry, lookup, charNames, eventNames }: IBannerDetailsProps): React.ReactElement {
    const t: DetailsT = useT("tools");
    const rt: DetailsRichT = useRichT("tools");
    const autoOn = useAutoTranslate();
    const { banner } = entry;
    const anchor = banner.anchorActivity ? eventNames.get(banner.anchorActivity) : undefined;
    const anchorName = anchor ? resolveName(anchor.nameCn, anchor.nameEn, anchor.nameEnAuto, autoOn).text : banner.anchorActivity;
    const align = banner.alignment.method === "content" ? t("release.banners.align.content") : banner.alignment.method === "anchor" ? t("release.banners.align.anchor") : null;
    const entered = banner.overrideFeatured.filter((id) => !banner.featured6.includes(id) && !banner.enFeatured6.includes(id));
    const rosters: { key: string; label: string; ids: string[]; hint?: string }[] = [
        { key: "cn", label: t("release.banners.roster.rateUps"), ids: banner.featured6 },
        { key: "en", label: t("release.banners.roster.enRateUps"), ids: banner.enFeatured6 },
        { key: "entered", label: t("release.banners.roster.entered"), ids: entered, hint: t("release.banners.roster.entered.title") },
        { key: "five", label: t("release.banners.roster.fiveStars"), ids: banner.featured5 },
        { key: "debut", label: t("release.banners.roster.debut"), ids: banner.debutChars.filter((id) => !entry.tiles.includes(id)) },
    ].filter((r) => r.ids.length > 0 && !sameIds(r.ids, entry.tiles));
    const eventName = <span className={anchor ? "text-foreground" : "font-mono"}>{anchorName}</span>;
    return (
        <section className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <CnName cn={banner.nameCn} auto={banner.nameEnAuto} primaryClassName="font-sans font-semibold text-[12.5px] text-foreground" />
                <CnDates start={banner.cnOpen} end={banner.cnEnd} />
                {align && <span className="font-sans text-[11px] text-muted-foreground">{align}</span>}
                {banner.anchorActivity && (
                    <span className="font-sans text-[11px] text-muted-foreground" title={banner.anchorActivity}>
                        {banner.alignment.method === "anchor" ? rt("release.banners.probablyWith", { event: eventName }) : rt("release.banners.with", { event: eventName })}
                    </span>
                )}
            </div>
            {rosters.map((r) => (
                <div key={r.key} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="inline-flex items-center gap-1 font-sans text-[11px] text-muted-foreground">
                        {r.label}
                        {r.hint && <InfoHint label={t("release.banners.roster.entered.hint")}>{r.hint}</InfoHint>}
                    </span>
                    <OpRefList ids={r.ids} lookup={lookup} names={charNames} />
                </div>
            ))}
        </section>
    );
}
