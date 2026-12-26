import type { ItemCatalog } from "#/types/generated/ItemCatalog";
import type { ItemLeaderboardPage } from "#/types/generated/ItemLeaderboardPage";
import type { ItemStanding } from "#/types/generated/ItemStanding";
import { GET } from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";

interface IItemLeaderboardQuery extends IPageQuery {
    item: string;
    server?: string;
    q?: string;
}

interface IItemCatalogQuery {
    server?: string;
}

interface IItemStandingQuery {
    item: string;
    uid: string;
    server: string;
}

export const itemLeaderboard = GET("/leaderboard/items")
    .query<IItemLeaderboardQuery>()
    .returns<ItemLeaderboardPage>();

export const itemCatalog = GET("/leaderboard/items/catalog")
    .query<IItemCatalogQuery>()
    .returns<ItemCatalog>();

export const itemStanding = GET(
    "/leaderboard/items/standing",
    "optional",
)
    .query<IItemStandingQuery>()
    .returns<ItemStanding>();
