import * as React from "react";
import { originitePrimeHudIcon } from "#/components/operators/detail/impl/assets";
import { InfoHint } from "#/components/ui/info-hint";
import { useLocale, useT } from "#/lib/i18n";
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
import type { messages as primesMessages } from "./Primes.messages";
import { FarmStages } from "./ScheduleShared";
import { type OperatorLookup, OpRefList, resolveName, Tag } from "./shared";
import type { messages as dateMessages } from "./UpcomingDate.messages";
import type { messages } from "./UpcomingDetails.messages";

type DetailsT = TypedT<typeof messages & typeof helperMessages & typeof dateMessages & typeof primesMessages>;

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
    const days = Math.round((end - start) / 86_400);
    return (
        <span className="font-sans text-[11.5px] text-muted-foreground tabular-nums">
            <span className="mr-1">{t("release.events.cn")}</span>
            {formatReleaseRange(start, end, locale, t, timeZone)}
            {days > 0 && ` \u00b7 ${t("release.upcoming.date.runs", { count: days })}`}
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
                    <h4 className={HEADING}>{t("release.primes.currency")}</h4>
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
}

export function BannerDetails({ entry, lookup, charNames }: IBannerDetailsProps): React.ReactElement {
    const t: DetailsT = useT("tools");
    const autoOn = useAutoTranslate();
    const { banner } = entry;
    const name = resolveName(banner.nameCn, null, banner.nameEnAuto, autoOn);
    const entered = banner.overrideFeatured.filter((id) => !banner.featured6.includes(id) && !banner.enFeatured6.includes(id));
    const rosters: { key: string; label: string; ids: string[]; hint?: string }[] = [
        { key: "cn", label: t("release.banners.roster.rateUps"), ids: banner.featured6 },
        { key: "en", label: t("release.banners.roster.enRateUps"), ids: banner.enOnly ? [] : banner.enFeatured6 },
        { key: "entered", label: t("release.banners.roster.entered"), ids: entered, hint: t("release.banners.roster.entered.title") },
        { key: "five", label: t("release.banners.roster.fiveStars"), ids: banner.featured5 },
        { key: "debut", label: t("release.banners.roster.debut"), ids: banner.debutChars.filter((id) => !entry.tiles.includes(id)) },
    ].filter((r) => r.ids.length > 0 && !sameIds(r.ids, entry.tiles));
    return (
        <section className="flex flex-col gap-2 border-border/40 border-t pt-3">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <span className="font-sans font-semibold text-[12.5px] text-foreground" lang={name.untranslated ? "zh-CN" : undefined}>
                        {name.text}
                    </span>
                    {name.original && !banner.enOnly && (
                        <span className="font-sans text-[11.5px] text-muted-foreground" lang="zh-CN">
                            {name.original}
                        </span>
                    )}
                </div>
                {!banner.enOnly && <CnDates start={banner.cnOpen} end={banner.cnEnd} />}
            </div>
            {rosters.length > 0 && (
                <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
                    {rosters.map((r) => (
                        <React.Fragment key={r.key}>
                            <dt className="inline-flex items-center gap-1 font-sans text-[11px] text-muted-foreground">
                                {r.label}
                                {r.hint && <InfoHint label={t("release.banners.roster.entered.hint")}>{r.hint}</InfoHint>}
                            </dt>
                            <dd className="m-0 min-w-0">
                                <OpRefList ids={r.ids} lookup={lookup} names={charNames} />
                            </dd>
                        </React.Fragment>
                    ))}
                </dl>
            )}
        </section>
    );
}
