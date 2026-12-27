import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Filter, RotateCwIcon, Search, Trophy, Users, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pagination } from "#/components/operators/list/impl/components/Pagination";
import { Button } from "#/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/ui/input-group";
import { PageHeader } from "#/components/ui/page-header";
import { useDebounce } from "#/hooks/use-debounce";
import { searchUsersQueryOptions } from "#/lib/api/user";
import { isEditableTarget, isPlainKey } from "#/lib/hotkeys";
import { type TypedRichT, useFormatters, useLocale, useRichT, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { Route } from "#/routes/user.search";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import type { messages as toolbarMessages2 } from "../leaderboard/impl/components/Toolbar.messages";
import type { messages as leaderboardMessages } from "../leaderboard/Leaderboard.messages";
import type { messages as artBrowserMessages } from "../profile/impl/background-editor/ArtBrowser.messages";
import { SearchToolbar, useSortLabel } from "./impl/components/SearchToolbar";
import type { messages as toolbarMessages } from "./impl/components/SearchToolbar.messages";
import { UserCard } from "./impl/components/UserCard";
import { UserGridSkeleton } from "./impl/components/UserGridSkeleton";
import { PAGE_SIZE, UID_PATTERN } from "./impl/constants";
import { DEFAULT_SORT, defaultDir, scopeToken } from "./impl/searchControls";
import { sortBySubstringMatch } from "./impl/sortBySubstringMatch";
import type { DisplayUser } from "./impl/types";
import { useSearchControls } from "./impl/useSearchControls";
import type { messages } from "./UserSearch.messages";

/** The toolbar's "Clear filters" label is rendered in the filtered empty state too. */
type SearchT = TypedT<typeof messages & typeof toolbarMessages & typeof leaderboardMessages & typeof toolbarMessages2 & typeof artBrowserMessages & typeof sharedMessages>;

export function UserSearch() {
    const t: SearchT = useT("user");
    const rt: TypedRichT<typeof messages> = useRichT("user");
    const f = useFormatters();
    const locale = useLocale();
    const { q: initialQ, page: initialPage } = Route.useSearch();
    const navigate = useNavigate({ from: "/user/search" });

    const [inputValue, setInputValue] = useState(initialQ);
    const inputRef = useRef<HTMLInputElement>(null);

    const debouncedQuery = useDebounce(inputValue.trim(), 350);
    const isSearching = debouncedQuery.length > 0;
    const uidQuery = UID_PATTERN.test(inputValue.trim()) ? inputValue.trim() : null;

    const [currentPage, setCurrentPage] = useState(initialPage);
    const resetPage = useCallback(() => setCurrentPage(1), []);
    const controls = useSearchControls(resetPage);
    const { sort, dir, has, support, all, activeFilters } = controls;
    const sortLabel = useSortLabel(sort);

    const prevDebouncedRef = useRef(debouncedQuery);
    useEffect(() => {
        if (prevDebouncedRef.current !== debouncedQuery) {
            prevDebouncedRef.current = debouncedQuery;
            setCurrentPage(1);
        }
    }, [debouncedQuery]);

    useEffect(() => {
        navigate({ search: (prev) => ({ ...prev, q: inputValue.trim(), page: currentPage }), replace: true, resetScroll: false });
    }, [inputValue, currentPage, navigate]);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== "/" || !isPlainKey(e) || e.shiftKey) return;
            if (isEditableTarget(e.target)) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            inputRef.current?.focus();
            inputRef.current?.select();
        };
        document.addEventListener("keydown", onKeyDown, { capture: true });
        return () => document.removeEventListener("keydown", onKeyDown, { capture: true });
    }, []);

    const offset = (currentPage - 1) * PAGE_SIZE;
    // The default sort and direction travel as absences, so a plain search is unchanged.
    const searchQuery = useQuery(
        searchUsersQueryOptions({
            q: debouncedQuery || undefined,
            sort: sort !== DEFAULT_SORT ? sort : undefined,
            dir: dir !== defaultDir(sort) ? dir : undefined,
            has: has.length > 0 ? has.join(",") : undefined,
            support: support || undefined,
            all: all ? scopeToken(all) : undefined,
            limit: PAGE_SIZE,
            offset,
        }),
    );

    const isLoading = searchQuery.isLoading || searchQuery.isFetching;
    const rawUsers: DisplayUser[] = searchQuery.data?.entries ?? [];
    // Under a metric sort the server's ranking stands; the client re-sort only
    // pulls closer nickname matches up the score order.
    const users: DisplayUser[] = isSearching && sort === DEFAULT_SORT ? sortBySubstringMatch(rawUsers, debouncedQuery, locale) : rawUsers;
    const totalCount = searchQuery.data?.total ?? null;
    const totalPages = Math.max(1, Math.ceil((totalCount ?? 0) / PAGE_SIZE));
    const showResults = !isLoading && users.length > 0;
    // Checked before the empty states: a failed search has no entries, which read as "no users found".
    const showError = !isLoading && searchQuery.isError && users.length === 0;
    const showEmpty = !isLoading && users.length === 0;

    const handlePageChange = (page: number) => {
        setCurrentPage(page);
        if (typeof window !== "undefined") {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    };

    const handleClear = () => {
        setInputValue("");
        inputRef.current?.focus();
    };

    return (
        <div className="page-shell [--page-max:1400px]">
            <PageHeader className="pb-1.5" breadcrumbLabel={t("leaderboard.breadcrumb.label")} breadcrumb={[t("common.shared.players"), t("search.breadcrumb.current")]} title={t("search.title")} description={t("search.subtitle")} />

            <div className="flex flex-col gap-4 pt-5">
                <InputGroup className="max-w-xl">
                    <InputGroupAddon>
                        <Search aria-hidden="true" />
                    </InputGroupAddon>
                    <InputGroupInput
                        ref={inputRef}
                        value={inputValue}
                        onChange={(e) => setInputValue(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === "Enter" && uidQuery) navigate({ to: "/user/$id", params: { id: uidQuery } });
                        }}
                        placeholder={t("search.input.placeholder")}
                        aria-label={t("search.input.label")}
                    />
                    <InputGroupAddon align="inline-end">
                        {inputValue ? (
                            <Button variant="ghost" size="icon-xs" onClick={handleClear} aria-label={t("leaderboard.toolbar.search.clear")}>
                                <X aria-hidden="true" />
                            </Button>
                        ) : null}
                    </InputGroupAddon>
                </InputGroup>

                {uidQuery ? (
                    <Link to="/user/$id" params={{ id: uidQuery }} className="flex max-w-xl items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3 no-underline transition-colors hover:bg-accent">
                        <span className="flex flex-col gap-0.5">
                            <span className="font-sans text-[13px] text-foreground">{t("search.uid.open")}</span>
                            <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{uidQuery}</span>
                        </span>
                        <ArrowRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                    </Link>
                ) : null}

                <SearchToolbar controls={controls} />

                <div className="flex items-center justify-between gap-3 font-sans text-[12.5px] text-muted-foreground leading-none">
                    <span className="inline-flex items-center gap-1.5">
                        {isSearching ? (
                            <>
                                <Search className="h-3 w-3" aria-hidden="true" />
                                {t("search.resultsFor")} <strong className="text-foreground">{t("search.quotedQuery", { query: debouncedQuery })}</strong>
                            </>
                        ) : sort !== DEFAULT_SORT ? (
                            <>
                                <Trophy className="h-3 w-3" aria-hidden="true" />
                                {t("search.browsingBy", { sort: sortLabel })}
                            </>
                        ) : (
                            <>
                                <Trophy className="h-3 w-3" aria-hidden="true" />
                                {t("search.browsing")}
                            </>
                        )}
                    </span>
                    {totalCount !== null && (
                        <span className="hidden font-mono text-[11px] leading-none sm:inline">
                            <strong className="text-foreground">{f.number(totalCount)}</strong> {t("search.count.unit", { count: totalCount })}
                        </span>
                    )}
                </div>

                {isLoading ? (
                    <UserGridSkeleton />
                ) : showResults ? (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {users.map((user) => (
                            <UserCard key={`${user.uid}-${user.server}`} user={user} sort={sort} />
                        ))}
                    </div>
                ) : showError ? (
                    <Empty role="alert">
                        <EmptyHeader>
                            <EmptyTitle>{t("search.error.title")}</EmptyTitle>
                        </EmptyHeader>
                        <EmptyContent>
                            <Button variant="outline" size="sm" onClick={() => void searchQuery.refetch()}>
                                <RotateCwIcon aria-hidden="true" />
                                {t("common.shared.tryAgain")}
                            </Button>
                        </EmptyContent>
                    </Empty>
                ) : showEmpty ? (
                    activeFilters > 0 ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Filter aria-hidden="true" />
                                </EmptyMedia>
                                <EmptyTitle>{t("search.empty.filtered.title")}</EmptyTitle>
                                <EmptyDescription>{t("search.empty.filtered.desc")}</EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <Button variant="outline" size="sm" onClick={controls.clearFilters}>
                                    {t("common.shared.clearFilters")}
                                </Button>
                            </EmptyContent>
                        </Empty>
                    ) : isSearching ? (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Search aria-hidden="true" />
                                </EmptyMedia>
                                <EmptyTitle>{t("search.empty.noResults.title")}</EmptyTitle>
                                <EmptyDescription>{rt("search.empty.noResults.desc", { query: <span className="font-medium text-foreground">{t("search.quotedQuery", { query: debouncedQuery })}</span> })}</EmptyDescription>
                            </EmptyHeader>
                            <EmptyContent>
                                <Button variant="outline" size="sm" onClick={handleClear}>
                                    {t("leaderboard.toolbar.search.clear")}
                                </Button>
                            </EmptyContent>
                        </Empty>
                    ) : (
                        <Empty>
                            <EmptyHeader>
                                <EmptyMedia variant="icon">
                                    <Users aria-hidden="true" />
                                </EmptyMedia>
                                <EmptyTitle>{t("search.empty.none.title")}</EmptyTitle>
                                <EmptyDescription>{t("search.empty.none.desc")}</EmptyDescription>
                            </EmptyHeader>
                        </Empty>
                    )
                ) : null}

                {!isLoading && users.length > 0 && <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={handlePageChange} />}
            </div>
        </div>
    );
}
