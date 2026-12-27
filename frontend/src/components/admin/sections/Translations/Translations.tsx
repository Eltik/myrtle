import { useQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { FileJsonIcon } from "lucide-react";
import { useCallback, useMemo, useState } from "react";
import { useAdminAccess } from "#/components/admin/shell/access";
import { atLeast } from "#/components/admin/shell/model";
import { PageHead } from "#/components/admin/shell/PageHead";
import type { IAdminTranslationsSearch } from "#/components/admin/shell/search";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { LoadFailed } from "#/components/ui/load-failed";
import { Skeleton } from "#/components/ui/skeleton";
import { Tabs, TabsList, TabsTab } from "#/components/ui/tabs";
import { useAuth } from "#/hooks/use-auth";
import { useIsMac } from "#/hooks/use-is-mac";
import { gameTextProgressQueryOptions, localesQueryOptions, translationNamespacesQueryOptions, translationProgressQueryOptions } from "#/lib/api/admin";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { messages as homeMessages } from "../Home/Home.messages";
import type { messages as usersMessages } from "../Users/Users.messages";
import { BulkSheet } from "./BulkSheet";
import { GameTextBulkSheet } from "./GameTextBulkSheet";
import { GameTextPane } from "./GameTextPane";
import { gameTextStats } from "./gameText";
import { LOCALE_PICKER, LOCALE_PICKER_ITEM, LocaleCard, useSelectedCardInView } from "./LocalePicker";
import { localeStats, resolveFilter, resolveLocale } from "./model";
import { StringsPane } from "./StringsPane";
import type { messages } from "./Translations.messages";

type T = TypedT<typeof messages & typeof usersMessages & typeof homeMessages>;

export interface ITranslationsProps {
    search: IAdminTranslationsSearch;
}

export default function Translations({ search }: ITranslationsProps): React.ReactElement {
    const t: T = useT("admin");
    const isMac = useIsMac();
    const access = useAdminAccess();
    const head = (action?: React.ReactNode) => <PageHead kicker={t("users.head.kicker")} title={t("home.queue.area.translations")} sub={t("translations.head.sub", { shortcut: isMac ? "⌘↵" : "Ctrl↵" })} action={action} />;

    // The route admits every translator; one holding no grant has nothing here (design: fall back to Home).
    if (!access.localeGrantsLoading && !access.can.translations) return <Navigate to="/admin" replace />;

    return <Workspace head={head} search={search} grants={access.myLoc} grantsLoading={access.localeGrantsLoading} enabled={access.can.translations} />;
}

interface IWorkspaceProps {
    /** The page head, with the language's Import / export button once a language is open. */
    head: (action?: React.ReactNode) => React.ReactElement;
    search: IAdminTranslationsSearch;
    grants: readonly { code: string; level: string }[];
    grantsLoading: boolean;
    enabled: boolean;
}

function Workspace({ head, search, grants, grantsLoading, enabled: canOpen }: IWorkspaceProps): React.ReactElement {
    const t: T = useT("admin");
    const { isAuthenticated } = useAuth();
    const navigate = useNavigate({ from: "/admin/translations" });
    const enabled = isAuthenticated && canOpen;

    const localesQuery = useQuery({ ...localesQueryOptions(isAuthenticated), enabled });
    const progressQuery = useQuery({ ...translationProgressQueryOptions(isAuthenticated), enabled });
    const namespacesQuery = useQuery({ ...translationNamespacesQueryOptions(isAuthenticated), enabled });
    const gameProgressQuery = useQuery({ ...gameTextProgressQueryOptions(isAuthenticated), enabled });

    // Filters and Save & next replace the entry; opening or leaving a string pushes one, so on a
    // phone the browser's Back returns from the editor to the list instead of leaving the section.
    const setSearch = useCallback(
        (patch: Partial<IAdminTranslationsSearch>, replace = true) => {
            void navigate({ search: (prev) => ({ ...prev, ...patch }), replace, resetScroll: false });
        },
        [navigate],
    );

    const levels = useMemo(() => new Map(grants.map((g) => [g.code, g.level])), [grants]);
    // English gets a card too, for whoever holds a grant on it: there it corrects the site's own wording.
    const visible = useMemo(() => (localesQuery.data ?? []).filter((l) => levels.has(l.code)).sort((a, b) => Number(a.is_source) - Number(b.is_source) || a.sort_order - b.sort_order || a.code.localeCompare(b.code)), [localesQuery.data, levels]);
    const localeCode = resolveLocale(
        visible.map((l) => l.code),
        search.locale,
    );
    const locale = visible.find((l) => l.code === localeCode);
    const canEdit = localeCode !== undefined && atLeast(levels.get(localeCode) ?? "", "edit");
    const filter = resolveFilter(search.filter, canEdit, locale?.is_source ?? false);
    const progressRow = progressQuery.data?.find((p) => p.locale === localeCode);
    const stats = localeStats(progressRow);
    // English is the game text's own language: it has nothing to translate.
    const gameMode = search.mode === "game" && locale !== undefined && !locale.is_source;
    const gameRow = gameProgressQuery.data?.find((p) => p.locale === localeCode);

    const pickerRef = useSelectedCardInView(locale !== undefined);
    const [bulkOpen, setBulkOpen] = useState(false);

    if (grantsLoading || localesQuery.isPending) {
        return (
            <>
                {head()}
                <div className={LOCALE_PICKER}>
                    <Skeleton className={cn("h-[110px] rounded-2xl", LOCALE_PICKER_ITEM)} />
                    <Skeleton className={cn("h-[110px] rounded-2xl", LOCALE_PICKER_ITEM)} />
                    <Skeleton className={cn("h-[110px] rounded-2xl", LOCALE_PICKER_ITEM)} />
                </div>
            </>
        );
    }

    if (localesQuery.isError) {
        return (
            <>
                {head()}
                <LoadFailed message={t("translations.locale.loadFailed")} onRetry={() => void localesQuery.refetch()} />
            </>
        );
    }

    if (!locale) {
        return (
            <>
                {head()}
                <Card>
                    <p className="px-6 py-10 text-center text-[13.5px] text-muted-foreground">{t("translations.locale.none")}</p>
                </Card>
            </>
        );
    }

    return (
        <>
            {head(
                <Button size="sm" variant="outline" onClick={() => setBulkOpen(true)}>
                    <FileJsonIcon />
                    {t("translations.bulk.open")}
                </Button>,
            )}
            {gameMode ? (
                <GameTextBulkSheet open={bulkOpen} onOpenChange={setBulkOpen} locale={locale} canEdit={canEdit} todoCount={gameRow ? gameRow.total - gameRow.translated : null} />
            ) : (
                <BulkSheet open={bulkOpen} onOpenChange={setBulkOpen} locale={locale} canEdit={canEdit} todoCount={locale.is_source ? 0 : progressRow ? stats.todo : null} />
            )}
            <div className="flex flex-col gap-4">
                <div ref={pickerRef} className={LOCALE_PICKER}>
                    {visible.map((l) => (
                        <LocaleCard
                            key={l.code}
                            locale={l}
                            progress={progressQuery.data?.find((p) => p.locale === l.code)}
                            progressPending={progressQuery.isPending}
                            gameProgress={gameProgressQuery.data?.find((p) => p.locale === l.code)}
                            viewOnly={!atLeast(levels.get(l.code) ?? "", "edit")}
                            selected={l.code === locale.code}
                            onSelect={() => setSearch({ locale: l.code, key: undefined })}
                        />
                    ))}
                </div>
                {locale.is_source ? null : (
                    <Tabs value={gameMode ? "game" : "interface"} onValueChange={(v) => setSearch({ mode: v === "game" ? "game" : undefined, key: undefined, filter: undefined, q: undefined, ns: undefined, kind: undefined })}>
                        <TabsList variant="underline" aria-label={t("translations.mode.label")}>
                            <TabsTab value="interface">{t("translations.mode.interface")}</TabsTab>
                            <TabsTab value="game">{t("translations.mode.game")}</TabsTab>
                        </TabsList>
                    </Tabs>
                )}
                {/* `key` remounts the list on a locale switch so its search box and scroll start fresh. */}
                {gameMode ? (
                    <GameTextPane key={`game:${locale.code}`} search={search} locale={locale} canEdit={canEdit} stats={gameTextStats(gameRow)} statsReady={gameRow !== undefined} enabled={enabled} setSearch={setSearch} />
                ) : (
                    <StringsPane key={locale.code} search={search} locale={locale} canEdit={canEdit} filter={filter} stats={stats} statsReady={progressRow !== undefined} namespaces={namespacesQuery.data} enabled={enabled} setSearch={setSearch} />
                )}
            </div>
        </>
    );
}
