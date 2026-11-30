import type * as React from "react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { useLocale, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { Resolution } from "#/types/generated/Resolution";
import { relativeDays, useReleaseTimeZone } from "../helpers";
import type { messages as helperMessages } from "../helpers.messages";
import { isOverdue } from "../resolution";
import { formatReleaseDate, formatReleaseDay, formatReleaseRange, releaseDaysFrom } from "../upcoming";
import type { messages as badgeMessages } from "./ResolutionBadge.messages";
import type { messages } from "./UpcomingDate.messages";

type DateT = TypedT<typeof messages & typeof badgeMessages & typeof helperMessages>;

interface IUpcomingDateProps {
    resolution: Resolution;
    today: Date;
    returning?: boolean;
    compact?: boolean;
    days?: number | null;
}

interface IDateView {
    main: string;
    sub: string | null;
    tip: string;
    tone: string;
}

function view(resolution: Resolution, today: Date, returning: boolean, locale: string, tz: string | undefined, t: DateT): IDateView {
    if (returning) return { main: t("release.upcoming.date.returning"), sub: null, tip: t("release.badge.returning.title"), tone: "text-muted-foreground" };
    switch (resolution.status) {
        case "independent":
            return { main: t("release.upcoming.date.ownSchedule"), sub: null, tip: t("release.badge.independent.title"), tone: "text-muted-foreground" };
        case "unlisted":
            return { main: t("release.badge.unlisted"), sub: null, tip: t("release.badge.unlisted.title"), tone: "text-muted-foreground" };
        case "unmodelled":
            return { main: t("release.badge.noEstimate"), sub: null, tip: t("release.badge.noEstimate"), tone: "text-muted-foreground" };
        case "confirmed":
            return {
                main: formatReleaseDay(resolution.enStart, locale, tz),
                sub: relativeDays(releaseDaysFrom(resolution.enStart, today, tz), t),
                tip: t("release.upcoming.date.tip", { status: t("release.badge.confirmed"), dates: formatReleaseRange(resolution.enStart, resolution.enEnd, locale, t, tz) }),
                tone: "text-success-foreground",
            };
        case "override": {
            const dates = formatReleaseRange(resolution.enStart, resolution.enEnd, locale, t, tz);
            const source = resolution.note ? t("release.badge.overrideTitle", { source: resolution.source, note: resolution.note }) : t("release.badge.per", { source: resolution.source });
            return { main: formatReleaseDay(resolution.enStart, locale, tz), sub: relativeDays(releaseDaysFrom(resolution.enStart, today, tz), t), tip: `${t("release.upcoming.date.tip", { status: t("release.badge.announced"), dates })} (${source})`, tone: "text-info-foreground" };
        }
        case "estimated":
            if (isOverdue(resolution)) return { main: t("release.upcoming.date.due"), sub: t("release.badge.overdue.was", { date: formatReleaseDay(resolution.estimatedStart, locale, tz) }), tip: t("release.badge.overdue.title"), tone: "text-warning-foreground" };
            return {
                main: t("release.upcoming.date.estimated", { date: formatReleaseDay(resolution.enStart, locale, tz) }),
                sub: relativeDays(releaseDaysFrom(resolution.enStart, today, tz), t),
                tip: t("release.upcoming.date.tipEstimate", { date: formatReleaseDate(resolution.enStart, locale, tz), lo: formatReleaseDate(resolution.lo, locale, tz), hi: formatReleaseDate(resolution.hi, locale, tz) }),
                tone: "text-foreground",
            };
    }
}

export function UpcomingDate({ resolution, today, returning = false, compact = false, days = null }: IUpcomingDateProps): React.ReactElement {
    const t: DateT = useT("tools");
    const locale = useLocale();
    const tz = useReleaseTimeZone();
    const v = view(resolution, today, returning, locale, tz, t);
    const runs = days && !returning ? t("release.upcoming.date.runs", { count: days }) : null;
    const sub = [v.sub, runs].filter(Boolean).join(" \u00b7 ");
    const tip = compact && sub ? `${v.tip} (${sub})` : v.tip;
    return (
        <Tooltip>
            <TooltipTrigger render={<button type="button" aria-label={tip} className="flex max-w-full cursor-help flex-col items-start leading-tight sm:items-center" />}>
                <span className={cn("max-w-full truncate font-sans font-semibold tabular-nums", compact ? "text-[11.5px]" : "text-[12.5px]", v.tone)}>{v.main}</span>
                {!compact && sub && <span className="font-sans text-[10.5px] text-muted-foreground">{sub}</span>}
                {compact && runs && <span className="font-sans text-[10.5px] text-muted-foreground">{runs}</span>}
            </TooltipTrigger>
            <TooltipPopup className="max-w-xs">{tip}</TooltipPopup>
        </Tooltip>
    );
}
