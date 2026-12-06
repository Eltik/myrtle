import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { useCallback, useMemo } from "react";

import { useAuth } from "#/hooks/use-auth";
import { localeUsageQueryOptions } from "#/lib/api/admin/locale-usage";
import { isTierListAdmin } from "#/lib/api/admin/types";
import { basepathForLocale, LOCALE_COOKIE, useI18n, useT } from "#/lib/i18n";
import type { IAvailableLocale } from "#/lib/i18n/catalog";
import { writePreferenceCookie } from "#/lib/i18n/cookie";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages } from "./LocaleSwitcher.messages";

/** Accounts per language, out of those whose recorded language the site still offers. */
export interface ILocaleUsage {
    total: number;
    users: ReadonlyMap<string, number>;
}

// Narrow enough to leave the name room in the mobile drawer, whose row is ~180px wide.
const COLUMN = "w-12 shrink-0 text-end";
const CELL = `${COLUMN} text-muted-foreground text-xs tabular-nums`;

/** Admins only. The role gates the return too: a disabled query still returns what it cached before a sign-out. */
export function useLocaleUsage(): ILocaleUsage | undefined {
    const { user } = useAuth();
    const allowed = isTierListAdmin(user?.role);
    const { data } = useQuery(localeUsageQueryOptions(allowed));
    return useMemo(() => (allowed && data ? { total: data.total, users: new Map(data.locales.map((entry) => [entry.locale, entry.users])) } : undefined), [allowed, data]);
}

/** The language group's label, plus the column headings when the usage column is shown. */
export function LocaleGroupHeading({ usage }: { usage?: ILocaleUsage }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("common");
    if (!usage) return <>{t("localeSwitcher.language")}</>;
    return (
        // `pe-2` plus the label's own padding equals the rows' `pe-4`. The headings stay out of
        // the group's accessible name; each cell repeats its heading for a screen reader.
        <span className="flex items-baseline gap-2 pe-2">
            <span className="min-w-0 flex-1 truncate">{t("localeSwitcher.language")}</span>
            <span aria-hidden="true" className={`${COLUMN} truncate`} title={t("localeSwitcher.coverage")}>
                {t("localeSwitcher.coverage")}
            </span>
            <span aria-hidden="true" className={`${COLUMN} truncate`} title={t("localeSwitcher.usage")}>
                {t("localeSwitcher.usage")}
            </span>
        </span>
    );
}

/**
 * A locale's name with how much of the site it translates and, for an admin,
 * the share of accounts reading in it. Percentages are formatted in the
 * reader's locale, so French reads "45 %".
 */
export function LocaleOptionLabel({ entry, usage }: { entry: IAvailableLocale; usage?: ILocaleUsage }): React.ReactElement {
    const { locale } = useI18n();
    const t: TypedT<typeof messages> = useT("common");
    const coverage = entry.completion !== undefined ? new Intl.NumberFormat(locale, { style: "percent" }).format(entry.completion) : null;
    if (!usage) {
        return (
            <span className="flex items-baseline justify-between gap-3">
                <span className="truncate">{entry.nativeName}</span>
                {coverage !== null ? <span className="shrink-0 text-muted-foreground text-xs tabular-nums">{coverage}</span> : null}
            </span>
        );
    }
    const users = usage.users.get(entry.code) ?? 0;
    return (
        <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 hyphens-auto break-words">{entry.nativeName}</span>
            <span className={CELL}>
                {coverage !== null ? <span className="sr-only">{`${t("localeSwitcher.coverage")} `}</span> : null}
                {coverage}
            </span>
            <span className={CELL} title={t("localeSwitcher.usageCount", { users, total: usage.total })}>
                <span className="sr-only">{`${t("localeSwitcher.usage")} `}</span>
                {usage.total > 0 ? new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(users / usage.total) : "\u2013"}
            </span>
        </span>
    );
}

/**
 * The one place that knows how to change language: remember the choice, then leave the page for
 * the new locale's copy of the current URL.
 *
 * Shared by the header's language menu, the mobile drawer and the Language card of the
 * appearance settings, so the cookie write and the navigation are written once. Returns a
 * callback rather than a component because the three call sites want three different pieces of
 * chrome around the same behaviour.
 *
 * A full document navigation rather than a client-side one, deliberately: the router learns its
 * locale from the first URL it parses (`router.tsx`) and the client memoizes the catalog it
 * hydrated with (`lib/root-context.ts`), so a client-side switch would keep the old language
 * while building new-locale URLs. A real navigation also means the server renders the new
 * language, so the first paint after the switch is already translated.
 */
export function useLocaleSwitch(): (code: string) => void {
    const pathname = useRouterState({ select: (s) => s.location.pathname });
    const search = useRouterState({ select: (s) => s.location.searchStr });

    return useCallback(
        (code: string) => {
            // Not awaited: the new URL carries the locale, so the next page does
            // not read the cookie. It only serves the bare root's redirect later.
            void writePreferenceCookie(LOCALE_COOKIE, code);

            const base = basepathForLocale(code);
            // `pathname` is already basepath-relative, so it composes directly.
            const next = base === "/" ? pathname : `${base}${pathname === "/" ? "" : pathname}`;
            window.location.assign(`${next}${search}`);
        },
        [pathname, search],
    );
}
