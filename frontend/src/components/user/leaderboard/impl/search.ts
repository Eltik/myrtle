import { stripSearchParams } from "@tanstack/react-router";
import { INTERVALS, LEADERBOARD_SORTS, LEADERBOARD_VIEWS, type LeaderboardInterval, type LeaderboardScope, type LeaderboardSort, type LeaderboardView, SERVERS, type ServerCode } from "./constants";
import { isValidItemId } from "./inventory.constants";

export interface ILeaderboardSearch {
    /**
     * What the table is ranked by. `sort` names a score column; `item`, when
     * non-empty, is a game item id and overrides `sort`: the table then ranks
     * by how much of that item each player holds.
     */
    item: string;
    scope: LeaderboardScope;
    server: ServerCode | "All";
    interval: LeaderboardInterval;
    sort: LeaderboardSort;
    movement: boolean;
    q: string;
    page: number;
    view: LeaderboardView;
    theme: string;
    ending: string;
    season: string;
}

export const LEADERBOARD_DEFAULTS: ILeaderboardSearch = { item: "", scope: "global", server: "All", interval: "1 day", sort: "total_score", movement: false, q: "", page: 1, view: "ranking", theme: "", ending: "", season: "" };

const VALID_SERVERS = new Set<string>(["All", ...SERVERS]);
const VALID_INTERVALS = new Set<string>(INTERVALS.map((i) => i.value));
const VALID_SORTS = new Set<string>(LEADERBOARD_SORTS.map((s) => s.value));
const VALID_VIEWS = new Set<string>(LEADERBOARD_VIEWS.map((v) => v.value));
const GAME_ID = /^[A-Za-z0-9_-]{1,64}$/;

function gameId(raw: unknown): string {
    const value = typeof raw === "number" ? String(raw) : raw;
    return typeof value === "string" && GAME_ID.test(value) ? value : "";
}

export function validateLeaderboardSearch(search: Record<string, unknown>): ILeaderboardSearch {
    // The search parser JSON-decodes values, so `?item=4003` arrives as the
    // number 4003; most item ids are numeric, so coerce before validating.
    const itemRaw = typeof search.item === "number" ? String(search.item) : search.item;
    const item = isValidItemId(itemRaw) ? itemRaw : "";
    const scopeRaw = typeof search.scope === "string" ? search.scope : "";
    const scope: LeaderboardScope = scopeRaw === "friends" ? "friends" : "global";
    const serverRaw = typeof search.server === "string" ? search.server.toUpperCase() : "All";
    const server = (VALID_SERVERS.has(serverRaw) ? serverRaw : "All") as ServerCode | "All";
    const intervalRaw = typeof search.interval === "string" ? search.interval : "1 day";
    const interval = (VALID_INTERVALS.has(intervalRaw) ? intervalRaw : "1 day") as LeaderboardInterval;
    const sortRaw = typeof search.sort === "string" ? search.sort : "total_score";
    const sort = (VALID_SORTS.has(sortRaw) ? sortRaw : "total_score") as LeaderboardSort;
    const movement = search.movement === true || search.movement === "true";
    const rawPage = typeof search.page === "number" ? search.page : typeof search.page === "string" ? Number(search.page) : 1;
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    const q = typeof search.q === "string" ? search.q : "";
    const viewRaw = typeof search.view === "string" ? search.view : "ranking";
    const view = (VALID_VIEWS.has(viewRaw) ? viewRaw : "ranking") as LeaderboardView;
    return { item, scope, server, interval, sort, movement, q, page, view, theme: gameId(search.theme), ending: gameId(search.ending), season: gameId(search.season) };
}

export const stripLeaderboardDefaults = stripSearchParams<ILeaderboardSearch>(LEADERBOARD_DEFAULTS);
