import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { type IMaterials, materialsQueryOptions } from "#/lib/api/materials";
import { type IItemStanding, type ILeaderboardMover, type IPlayerStanding, itemCatalogQueryOptions, itemLeaderboardQueryOptions, itemStandingQueryOptions, leaderboardMoversQueryOptions, leaderboardQueryOptions, playerStandingQueryOptions } from "#/lib/api/user";
import { type LeaderboardInterval, type LeaderboardSort, PAGE_SIZE, type Ranking } from "./constants";
import { countsFromPage, resolveCatalogItem, toCatalogItem } from "./inventory.helpers";
import { EMPTY_CATALOG, type ICatalog, type ICatalogItem } from "./inventory.types";
import { rowFromItem, rowFromScore } from "./rows";
import type { IRankedRow } from "./types";

export interface ILeaderboardDataInput {
    ranking: Ranking;
    /** The score column to rank by; read only when `ranking.kind === "score"`. */
    sort: LeaderboardSort;
    /** Server code, or `undefined` for all servers. */
    server: string | undefined;
    /** Nickname / uid filter, or `undefined` for none. */
    q: string | undefined;
    interval: LeaderboardInterval;
    movementOnly: boolean;
    offset: number;
    /** The signed-in player, for `isSelf` rows and the standing cards. */
    me: { uid: string; server: string } | null;
}

export interface ILeaderboardData {
    catalog: ICatalog;
    materials: IMaterials | undefined;
    catalogLoading: boolean;
    /** The item catalog or the item names failed: the picker and the most-held card have no items. */
    catalogError: boolean;
    refetchCatalog: () => void;
    /** The ranked item, or `null` for a score ranking. */
    currentItem: ICatalogItem | null;
    rows: IRankedRow[];
    /** Rows matching the current filters, the number pagination is over. */
    total: number;
    isLoading: boolean;
    /** The table page failed; read before `isLoading` and the empty state. */
    isError: boolean;
    refetch: () => void;
    /** Everyone ranked, ignoring the nickname filter, for the hero. */
    population: number | null;
    /** The top score (0..1) or top holding, for the hero and the row bars. */
    topValue: number | null;
    heroLoading: boolean;
    heroError: boolean;
    refetchHero: () => void;
    /** Score snapshot time; `null` for an item ranking, which has none. */
    updatedAt: string | null;
    movers: ILeaderboardMover[];
    moversLoading: boolean;
    moversError: boolean;
    refetchMovers: () => void;
    scoreStanding: IPlayerStanding | null;
    itemStanding: IItemStanding | null;
    itemStandingLoading: boolean;
    /** The signed-in player's standing (score or item, whichever is ranked) failed. */
    standingError: boolean;
    refetchStanding: () => void;
}

/**
 * Every query behind the leaderboard page. The catalog and item names are
 * fetched whichever ranking is active, because the picker lists items either
 * way; the score and item page queries are exclusive, so switching ranking
 * costs one request set, not both.
 */
export function useLeaderboardData({ ranking, sort, server, q, interval, movementOnly, offset, me }: ILeaderboardDataInput): ILeaderboardData {
    const byItem = ranking.kind === "item";
    const itemId = byItem ? ranking.item : "";
    const signedIn = Boolean(me?.uid && me?.server);

    const materialsQuery = useQuery(materialsQueryOptions());
    const catalogQuery = useQuery(itemCatalogQueryOptions(server));

    const scorePageQuery = useQuery({
        ...leaderboardQueryOptions({ server, sort, ...(sort === "total_score" ? { movement_interval: interval, movement_only: movementOnly } : {}), q, limit: PAGE_SIZE, offset }),
        enabled: !byItem,
    });
    const scoreTopQuery = useQuery({ ...leaderboardQueryOptions({ server, limit: 1, offset: 0 }), enabled: !byItem });
    const moversQuery = useQuery({ ...leaderboardMoversQueryOptions({ direction: "up", interval, limit: 3, server }), enabled: !byItem });
    const scoreStandingQuery = useQuery({
        ...playerStandingQueryOptions({ uid: me?.uid ?? "", server: me?.server ?? "", interval }),
        enabled: !byItem && signedIn,
    });

    const itemPageQuery = useQuery({ ...itemLeaderboardQueryOptions({ item: itemId, server, q, limit: PAGE_SIZE, offset }), enabled: byItem });
    // The top holding anchors every row's bar and the hero, so it is fetched
    // once per item rather than read off whichever page or search is open.
    const itemTopQuery = useQuery({ ...itemLeaderboardQueryOptions({ item: itemId, server, limit: 1, offset: 0 }), enabled: byItem });
    const itemStandingQuery = useQuery({
        ...itemStandingQueryOptions({ item: itemId, uid: me?.uid ?? "", server: me?.server ?? "" }),
        enabled: byItem && signedIn,
    });

    const catalog = useMemo<ICatalog>(() => {
        if (!catalogQuery.data) return EMPTY_CATALOG;
        return { items: catalogQuery.data.items.map((row) => toCatalogItem(row, materialsQuery.data)), population: catalogQuery.data.population };
    }, [catalogQuery.data, materialsQuery.data]);
    const currentItem = useMemo<ICatalogItem | null>(() => {
        if (!byItem) return null;
        return resolveCatalogItem(catalog.items, itemId, materialsQuery.data, countsFromPage(itemTopQuery.data));
    }, [byItem, catalog, itemId, itemTopQuery.data, materialsQuery.data]);

    const rows = useMemo<IRankedRow[]>(() => {
        const isSelf = (uid: string, srv: string) => Boolean(me && uid === me.uid && srv === me.server);
        return byItem ? (itemPageQuery.data?.entries ?? []).map((e) => rowFromItem(e, isSelf)) : (scorePageQuery.data?.entries ?? []).map((e) => rowFromScore(e, sort, isSelf));
    }, [byItem, itemPageQuery.data?.entries, scorePageQuery.data?.entries, sort, me]);

    const pageQuery = byItem ? itemPageQuery : scorePageQuery;
    const topQuery = byItem ? itemTopQuery : scoreTopQuery;
    const standingQuery = byItem ? itemStandingQuery : scoreStandingQuery;

    return {
        catalog,
        materials: materialsQuery.data,
        catalogLoading: catalogQuery.isLoading || materialsQuery.isLoading,
        catalogError: catalogQuery.isError || materialsQuery.isError,
        refetchCatalog: () => {
            if (catalogQuery.isError) void catalogQuery.refetch();
            if (materialsQuery.isError) void materialsQuery.refetch();
        },
        currentItem,
        rows,
        total: pageQuery.data?.total ?? 0,
        isLoading: pageQuery.isLoading || pageQuery.isFetching,
        isError: pageQuery.isError,
        refetch: () => void pageQuery.refetch(),
        population: topQuery.data?.total ?? null,
        topValue: byItem ? (itemTopQuery.data?.entries[0]?.quantity ?? null) : (scoreTopQuery.data?.entries[0]?.total_score ?? null),
        heroLoading: topQuery.isLoading,
        heroError: topQuery.isError,
        refetchHero: () => void topQuery.refetch(),
        updatedAt: byItem ? null : (scorePageQuery.data?.updated_at ?? null),
        movers: moversQuery.data ?? [],
        moversLoading: moversQuery.isLoading,
        moversError: moversQuery.isError,
        refetchMovers: () => void moversQuery.refetch(),
        scoreStanding: scoreStandingQuery.data ?? null,
        itemStanding: itemStandingQuery.data ?? null,
        itemStandingLoading: itemStandingQuery.isLoading,
        standingError: standingQuery.isError,
        refetchStanding: () => void standingQuery.refetch(),
    };
}
