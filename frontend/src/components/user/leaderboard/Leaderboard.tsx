import { useNavigate } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Pagination } from "#/components/operators/list/impl/components/Pagination";
import { LoadFailed } from "#/components/ui/load-failed";
import { Tabs, TabsList, TabsPanel, TabsTab } from "#/components/ui/tabs";
import { useAuth } from "#/hooks/use-auth";
import { useDebounce } from "#/hooks/use-debounce";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { Route } from "#/routes/user.leaderboard";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import { CrisisView } from "./impl/components/distribution/CrisisView";
import { RoguelikeView } from "./impl/components/distribution/RoguelikeView";
import { Hero } from "./impl/components/Hero";
import { MostHeldCard } from "./impl/components/inventory/MostHeldCard";
import { StandingCard } from "./impl/components/inventory/StandingCard";
import { LeaderboardTable, LeaderboardTableSkeleton } from "./impl/components/LeaderboardTable";
import { MoversCard } from "./impl/components/MoversCard";
// import { ServerSplitCard } from "./impl/components/ServerSplitCard"; // hidden: server share
import { Toolbar } from "./impl/components/Toolbar";
import { YouCard } from "./impl/components/YouCard";
import { INTERVALS, LEADERBOARD_VIEWS, type LeaderboardView, PAGE_SIZE, type Ranking, SERVERS } from "./impl/constants";
import type { messages as constantsMessages } from "./impl/constants.messages";
import { useLeaderboardData } from "./impl/useLeaderboardData";
import type { messages } from "./Leaderboard.messages";

type Search = ReturnType<typeof Route.useSearch>;

export function Leaderboard() {
    const t: TypedT<typeof messages & typeof constantsMessages & typeof sharedMessages> = useT("user");
    const search = Route.useSearch();
    const navigate = useNavigate({ from: "/user/leaderboard" });
    const { user } = useAuth();
    const viewerId = user?.uid ?? null;

    const setSearch = (patch: Partial<Search>) => {
        navigate({ search: { ...search, page: 1, ...patch }, replace: true, resetScroll: false });
    };

    return (
        <div className="page-shell [--page-max:1280px]">
            <div className="pb-2.5">
                <nav aria-label={t("leaderboard.breadcrumb.label")} className="mb-2.5 flex items-center gap-1.5 font-medium font-sans text-[12px] text-muted-foreground leading-none">
                    <span>{t("common.shared.players")}</span>
                    <ChevronRight className="h-2.5 w-2.5" aria-hidden />
                    <span className="text-foreground">{t("leaderboard.breadcrumb.current")}</span>
                </nav>
            </div>

            <Tabs value={search.view} onValueChange={(next: LeaderboardView) => setSearch({ view: next })} className="gap-4">
                <TabsList aria-label={t("leaderboard.view.label")} className="grid w-full grid-cols-3 sm:flex sm:w-fit">
                    {LEADERBOARD_VIEWS.map((v) => (
                        <TabsTab key={v.value} value={v.value} className="h-auto min-h-11 whitespace-normal px-1.5 py-1 text-center text-[13px] leading-tight sm:h-8 sm:min-h-0 sm:whitespace-nowrap sm:px-[calc(--spacing(2.5)-1px)] sm:text-sm">
                            {t(v.labelKey)}
                        </TabsTab>
                    ))}
                </TabsList>
                <TabsPanel value="ranking">
                    <RankingView />
                </TabsPanel>
                <TabsPanel value="roguelike">
                    <RoguelikeView server={search.server} onServer={(server) => setSearch({ server })} theme={search.theme} ending={search.ending} onSelect={(next) => setSearch(next)} viewerId={viewerId} />
                </TabsPanel>
                <TabsPanel value="crisis">
                    <CrisisView server={search.server} onServer={(server) => setSearch({ server })} season={search.season} onSeason={(season) => setSearch({ season })} viewerId={viewerId} />
                </TabsPanel>
            </Tabs>
        </div>
    );
}

function RankingView() {
    const t: TypedT<typeof messages> = useT("user");
    const search = Route.useSearch();
    const navigate = useNavigate({ from: "/user/leaderboard" });
    const { user } = useAuth();

    const [inputValue, setInputValue] = useState(search.q);
    const debouncedQuery = useDebounce(inputValue.trim(), 300);
    const { scope, server, interval, sort, movement: movementOnly, page } = search;
    // One page, one table: `item` in the URL switches what the table is
    // ranked by, nothing else about the page changes shape.
    const ranking: Ranking = search.item ? { kind: "item", item: search.item } : { kind: "score", sort };
    const byItem = ranking.kind === "item";
    const offset = (page - 1) * PAGE_SIZE;
    const intervalMeta = INTERVALS.find((i) => i.value === interval) ?? INTERVALS[0];

    /** Every filter change resets to page 1 and replaces history; paging itself pushes. */
    const setSearch = (patch: Partial<Search>, { push = false } = {}) => {
        navigate({ search: { ...search, page: 1, ...patch }, replace: !push, resetScroll: false });
    };

    useEffect(() => {
        const next = inputValue.trim();
        if (next === search.q) return;
        navigate({ search: { ...search, q: next, page: 1 }, replace: true, resetScroll: false });
    }, [inputValue, navigate, search]);

    const data = useLeaderboardData({
        ranking,
        sort,
        server: server === "All" ? undefined : server,
        q: debouncedQuery || undefined,
        interval,
        movementOnly,
        offset,
        me: user ? { uid: user.uid, server: user.server } : null,
    });

    const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
    const start = data.total === 0 ? 0 : offset + 1;
    const end = Math.min(offset + data.rows.length, data.total);

    const handlePageChange = (next: number) => {
        setSearch({ page: next }, { push: true });
        if (typeof window !== "undefined") {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    };
    const handleRanking = (next: Ranking) => {
        setSearch(next.kind === "item" ? { item: next.item } : { item: "", sort: next.sort });
    };

    const youCard = user ? (
        data.standingError ? (
            <LoadFailed message={t("leaderboard.loadFailed.standing")} onRetry={data.refetchStanding} />
        ) : byItem && data.currentItem ? (
            <StandingCard item={data.currentItem} me={{ uid: user.uid, server: user.server, nickname: user.nickname, avatar_id: user.avatar_id }} standing={data.itemStanding} isLoading={data.itemStandingLoading} />
        ) : (
            <YouCard standing={data.scoreStanding} rankedPlayers={data.population} byCategory={sort !== "total_score"} />
        )
    ) : null;

    return (
        <>
            <Hero item={data.currentItem} rankedPlayers={data.population} topValue={data.topValue} updatedAt={data.updatedAt} isLoading={data.heroLoading} statsError={data.heroError} onRetryStats={data.refetchHero} />

            {/*
              One column below lg, two above. The "You" card is placed first in
              source so on a phone your own standing sits between the toolbar
              and the table, where it is read before scrolling; on desktop the
              explicit grid placement puts it at the top of the sidebar.
            */}
            <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[auto_1fr] lg:gap-x-6 lg:gap-y-5">
                <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-span-2 lg:row-start-1">
                    <Toolbar
                        ranking={ranking}
                        onRanking={handleRanking}
                        catalog={data.catalog}
                        materials={data.materials}
                        catalogError={data.catalogError}
                        onRetryCatalog={data.refetchCatalog}
                        scope={scope}
                        onScope={(next) => setSearch({ scope: next })}
                        server={server}
                        onServer={(next) => setSearch({ server: next })}
                        interval={interval}
                        onInterval={(next) => setSearch({ interval: next })}
                        movementOnly={movementOnly}
                        onMovementOnly={(next) => setSearch({ movement: next })}
                        query={inputValue}
                        onQuery={setInputValue}
                    />

                    {youCard ? <div className="lg:hidden">{youCard}</div> : null}

                    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
                        {data.isError ? (
                            <div className="p-3 sm:p-4">
                                <LoadFailed layout="inline" message={t(byItem ? "leaderboard.loadFailed.holders" : "leaderboard.loadFailed.players")} onRetry={data.refetch} />
                            </div>
                        ) : data.isLoading && data.rows.length === 0 ? (
                            <LeaderboardTableSkeleton />
                        ) : (
                            <LeaderboardTable
                                rows={data.rows}
                                ranking={ranking}
                                onRanking={handleRanking}
                                catalog={data.catalog}
                                materials={data.materials}
                                catalogError={data.catalogError}
                                onRetryCatalog={data.refetchCatalog}
                                topValue={byItem ? data.topValue : null}
                                isLoading={data.isLoading}
                                intervalKey={intervalMeta.sinceKey}
                            />
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-3 border-border border-t bg-[color-mix(in_srgb,var(--muted)_30%,transparent)] px-3 py-3 sm:px-4 sm:py-3.5">
                            <span className="font-mono text-muted-foreground text-xs tabular-nums leading-none">{t(byItem ? "leaderboard.showingHolders" : "leaderboard.showing", { start, end, count: data.total })}</span>
                            <Pagination currentPage={page} totalPages={totalPages} onPageChange={handlePageChange} className="mt-0 w-auto" />
                        </div>
                    </div>
                </div>

                {youCard ? <div className="hidden lg:col-start-2 lg:row-start-1 lg:block">{youCard}</div> : null}
                <div className={youCard ? "flex flex-col gap-4 lg:col-start-2 lg:row-start-2 lg:gap-5" : "flex flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:gap-5"}>
                    {(byItem ? data.catalogError : data.moversError) ? (
                        <LoadFailed message={t(byItem ? "leaderboard.loadFailed.items" : "leaderboard.loadFailed.movers")} onRetry={byItem ? data.refetchCatalog : data.refetchMovers} />
                    ) : byItem ? (
                        <MostHeldCard catalog={data.catalog.items} current={ranking.item} onItem={(item) => handleRanking({ kind: "item", item })} isLoading={data.catalogLoading} />
                    ) : (
                        <MoversCard movers={data.movers} isLoading={data.moversLoading} intervalKey={intervalMeta.subtitleKey} />
                    )}
                    {/* {distributionQuery.data ? <ServerSplitCard shares={distributionQuery.data} /> : null} */}
                </div>
            </div>
        </>
    );
}

export { SERVERS };
