import { useInfiniteQuery } from "@tanstack/react-query";
import { ArrowLeftIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { AdminTranslationsFilter, IAdminTranslationsSearch } from "#/components/admin/shell/search";
import { useScrollTopOnOpen } from "#/components/admin/shell/useScrollTopOnOpen";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "#/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/ui/input-group";
import { LoadFailed } from "#/components/ui/load-failed";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Skeleton } from "#/components/ui/skeleton";
import { useAuth } from "#/hooks/use-auth";
import { useDebounce } from "#/hooks/use-debounce";
import { listGameTextFn } from "#/lib/api/admin";
import { GAME_TEXT_KINDS, type GameTextKind } from "#/lib/api/admin/types";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { GameTextEntry } from "#/types/generated/GameTextEntry";
import type { Locale } from "#/types/generated/Locale";
import type { messages as sharedMessages } from "../../../../lib/i18n/shared.messages";
import type { messages as usersMessages } from "../Users/Users.messages";
import { GameTextEditor } from "./GameTextEditor";
import { GameTextList } from "./GameTextList";
import { flattenGamePages, type IGameTextStats, resolveGameFilter } from "./gameText";
import { keyAfterSave, keyAfterSkip } from "./model";
import { useListHeight } from "./StringsPane";
import type { messages } from "./Translations.messages";

type T = TypedT<typeof messages & typeof usersMessages & typeof sharedMessages>;

const PAGE_SIZE = 40;
const SEARCH_DEBOUNCE_MS = 260;
/** The Kind select's value for "every kind"; the URL carries it as no `kind` at all. */
const ALL_KINDS = "*";

interface IGameTextPaneProps {
    search: IAdminTranslationsSearch;
    locale: Locale;
    canEdit: boolean;
    stats: IGameTextStats;
    statsReady: boolean;
    enabled: boolean;
    setSearch: (patch: Partial<IAdminTranslationsSearch>, replace?: boolean) => void;
}

/** `StringsPane` for game text: one row per unique English string, keyed by its hash. */
export function GameTextPane({ search, locale, canEdit, stats, statsReady, enabled, setSearch }: IGameTextPaneProps): React.ReactElement {
    const t: T = useT("admin");
    const fmt = useFormatters();
    const { isAuthenticated } = useAuth();

    const [qInput, setQInput] = useState(search.q ?? "");
    const q = useDebounce(qInput.trim(), SEARCH_DEBOUNCE_MS);
    const pushedQ = useRef(search.q ?? "");
    useEffect(() => {
        const external = search.q ?? "";
        if (external === pushedQ.current) return;
        pushedQ.current = external;
        setQInput(external);
    }, [search.q]);
    useEffect(() => {
        if (q === pushedQ.current) return;
        pushedQ.current = q;
        setSearch({ q: q || undefined });
    }, [q, setSearch]);

    const filter = resolveGameFilter(search.filter, canEdit);
    const listInput = { locale: locale.code, kind: search.kind, search: search.q, filter };
    const listQuery = useInfiniteQuery({
        // Under `["admin", "i18n", "gamedata"]`, so every game-text write's invalidation reaches it.
        queryKey: ["admin", "i18n", "gamedata", "pages", listInput, isAuthenticated ? "auth" : "anon"] as const,
        queryFn: ({ pageParam }) => listGameTextFn({ data: { ...listInput, limit: PAGE_SIZE, offset: pageParam } }),
        initialPageParam: 0,
        getNextPageParam: (last, pages) => {
            const loaded = pages.reduce((n, p) => n + p.entries.length, 0);
            return last.entries.length > 0 && loaded < last.total ? loaded : undefined;
        },
        placeholderData: (previous) => previous,
        enabled,
        staleTime: 15 * 1000,
        gcTime: 5 * 60 * 1000,
    });
    const entries = useMemo(() => flattenGamePages(listQuery.data?.pages ?? []), [listQuery.data]);
    const keys = useMemo(() => entries.map((e) => ({ key: e.source_hash })), [entries]);
    const total = listQuery.data?.pages[0]?.total ?? 0;

    // A save under "To do" drops the string from the list; the editor stays on it, showing what was saved.
    const [written, setWritten] = useState<GameTextEntry | null>(null);
    const listed = search.key ? entries.find((e) => e.source_hash === search.key) : undefined;
    const selected = listed ?? (written && written.source_hash === search.key ? written : undefined) ?? entries[0];
    const selectedIndex = selected ? entries.findIndex((e) => e.source_hash === selected.source_hash) : -1;

    // Save & next and Skip read the loaded rows, so the last one fetches what follows it.
    const onLastRow = selectedIndex >= 0 && selectedIndex === entries.length - 1;
    const { hasNextPage, isFetchingNextPage, fetchNextPage } = listQuery;
    useEffect(() => {
        if (onLastRow && hasNextPage && !isFetchingNextPage) void fetchNextPage();
    }, [onLastRow, hasNextPage, isFetchingNextPage, fetchNextPage]);

    const detail = search.key !== undefined;
    const go = (hash: string | undefined) => setSearch({ key: hash });
    const back = () => setSearch({ key: undefined }, false);
    const { listRef, arm: armScrollTop } = useScrollTopOnOpen(search.key);
    const select = (hash: string) => {
        armScrollTop();
        setSearch({ key: hash }, false);
    };

    const narrowed = Boolean(search.q || search.kind);
    const emptyMeansNoMatch = filter !== "todo" || narrowed;
    const resetSearch = () => {
        setQInput("");
        setSearch({ q: undefined, kind: undefined, key: undefined });
    };

    // The language-wide counts would contradict a list narrowed by search or kind: show only the list's own total then.
    const countFor = (id: AdminTranslationsFilter, whole: number): number | null => (narrowed ? (id === filter && listQuery.isSuccess ? total : null) : statsReady ? whole : null);
    const filters: { id: AdminTranslationsFilter; label: string; count: number | null }[] = [
        { id: "todo", label: t("translations.game.filter.todo"), count: countFor("todo", stats.todo) },
        { id: "translated", label: t("translations.filter.translated"), count: countFor("translated", stats.done) },
        { id: "all", label: t("translations.filter.all"), count: countFor("all", stats.total) },
    ];
    const current = filters.find((f) => f.id === filter) ?? filters[0];
    const kindLabel = (kind: GameTextKind) => (kind === "operator" ? t("users.sheet.score.operators") : kind === "item" ? t("common.shared.items") : kind === "enemy" ? t("common.shared.enemies") : t("translations.game.kind.stage"));
    const [paneRef, listHeight] = useListHeight();
    const failed = listQuery.isError && entries.length === 0;

    return (
        <div ref={paneRef} style={listHeight === undefined ? undefined : ({ "--list-h": `${listHeight}px` } as React.CSSProperties)} className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[400px_minmax(0,1fr)]">
            <Card ref={listRef} className={cn("overflow-hidden lg:sticky lg:top-20 lg:h-[min(var(--list-h,100dvh),calc(100dvh-6rem))]", detail && "max-lg:hidden")}>
                <div className="@container flex flex-wrap gap-2 border-border border-b p-3">
                    <InputGroup className="min-w-0 flex-[1_1_5rem]">
                        <InputGroupAddon>
                            <SearchIcon />
                        </InputGroupAddon>
                        <InputGroupInput size="sm" type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder={t("translations.game.search")} aria-label={t("translations.game.searchLabel")} />
                    </InputGroup>
                    <Select value={filter} onValueChange={(v) => v && setSearch({ filter: v as AdminTranslationsFilter, key: undefined })}>
                        <SelectTrigger size="sm" className="w-auto min-w-0 shrink-0" aria-label={t("translations.filter.label")}>
                            <SelectValue>
                                {() => (
                                    <>
                                        {current.label}
                                        {current.count !== null ? <span className="ms-1.5 @[22rem]:inline hidden text-muted-foreground tabular-nums">{fmt.number(current.count)}</span> : null}
                                    </>
                                )}
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            {filters.map((f) => (
                                <SelectItem key={f.id} value={f.id} className={cn(f.count === 0 && "text-muted-foreground")}>
                                    <span className="flex items-center gap-4">
                                        {f.label}
                                        {f.count !== null ? <span className="ms-auto text-muted-foreground tabular-nums">{fmt.number(f.count)}</span> : null}
                                    </span>
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    <Select value={search.kind ?? ALL_KINDS} onValueChange={(v) => v && setSearch({ kind: v === ALL_KINDS ? undefined : (v as GameTextKind), key: undefined })}>
                        <SelectTrigger size="sm" className="w-auto min-w-0 max-w-36 shrink" aria-label={t("translations.game.kind.label")}>
                            <SelectValue>{() => (search.kind ? kindLabel(search.kind) : t("translations.game.kind.all"))}</SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={ALL_KINDS}>{t("translations.game.kind.all")}</SelectItem>
                            {GAME_TEXT_KINDS.map((kind) => (
                                <SelectItem key={kind} value={kind}>
                                    {kindLabel(kind)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
                <GameTextList
                    entries={entries}
                    selectedHash={selectedIndex >= 0 ? selected?.source_hash : undefined}
                    pending={listQuery.isPending}
                    error={failed}
                    onRetry={() => void listQuery.refetch()}
                    emptyText={emptyMeansNoMatch ? t("translations.list.emptyAll") : t("translations.list.emptyFiltered", { language: locale.english_name })}
                    hasMore={listQuery.hasNextPage}
                    loadingMore={listQuery.isFetchingNextPage}
                    onLoadMore={() => void listQuery.fetchNextPage()}
                    total={total}
                    onSelect={select}
                />
            </Card>

            <div className={cn("min-w-0", !detail && "max-lg:hidden")}>
                {selected ? (
                    <GameTextEditor
                        key={`${locale.code}:${selected.source_hash}`}
                        entry={selected}
                        locale={locale}
                        canEdit={canEdit}
                        position={selectedIndex >= 0 ? { index: selectedIndex, total } : null}
                        nextKey={keyAfterSave(keys, selected.source_hash)}
                        skipKey={keyAfterSkip(keys, selected.source_hash)}
                        onGo={go}
                        onBack={back}
                        onWritten={setWritten}
                    />
                ) : listQuery.isPending ? (
                    <Skeleton className="h-[480px] rounded-2xl" />
                ) : failed ? (
                    <LoadFailed message={t("translations.game.unavailable.title")} onRetry={() => void listQuery.refetch()} />
                ) : (
                    <Card>
                        <div className="px-3 pt-3 lg:hidden">
                            <Button size="sm" variant="ghost" onClick={back}>
                                <ArrowLeftIcon />
                                {t("translations.editor.back")}
                            </Button>
                        </div>
                        {emptyMeansNoMatch ? (
                            <Empty>
                                <EmptyHeader>
                                    <EmptyTitle>{t("translations.noMatch.title")}</EmptyTitle>
                                    <EmptyDescription>{t("translations.game.noMatch.desc")}</EmptyDescription>
                                </EmptyHeader>
                                {narrowed ? (
                                    <EmptyContent>
                                        <Button size="sm" variant="outline" onClick={resetSearch}>
                                            {t("translations.noMatch.reset")}
                                        </Button>
                                    </EmptyContent>
                                ) : null}
                            </Empty>
                        ) : (
                            <Empty>
                                <EmptyHeader>
                                    <EmptyTitle>{t("translations.done.title", { language: locale.english_name })}</EmptyTitle>
                                    <EmptyDescription>{t("translations.done.desc")}</EmptyDescription>
                                </EmptyHeader>
                                <EmptyContent>
                                    <Button size="sm" variant="outline" onClick={() => setSearch({ filter: "all", kind: undefined, key: undefined })}>
                                        {t("translations.done.showAll")}
                                    </Button>
                                </EmptyContent>
                            </Empty>
                        )}
                    </Card>
                )}
            </div>
        </div>
    );
}
