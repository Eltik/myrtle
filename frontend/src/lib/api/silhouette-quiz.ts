import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { backendFetch } from "#/lib/fetch";
import type { SilhouetteLeaderboard } from "#/types/generated/SilhouetteLeaderboard";
import type { SilhouetteRun } from "#/types/generated/SilhouetteRun";
import type { SilhouetteRunPosted } from "#/types/generated/SilhouetteRunPosted";
import type { SilhouetteRunToken } from "#/types/generated/SilhouetteRunToken";
import type { SilhouetteRunView } from "#/types/generated/SilhouetteRunView";
import type { SilhouetteStartRequest } from "#/types/generated/SilhouetteStartRequest";
import type { SilhouetteStats } from "#/types/generated/SilhouetteStats";
import type { SilhouetteSubmitRequest } from "#/types/generated/SilhouetteSubmitRequest";
import type { SilhouetteTiers } from "#/types/generated/SilhouetteTiers";
import { parseError } from "./_shared";
import { optionalSiteToken, requireSiteToken } from "./_shared.server";
import { gamedataKey, resolveGamedataServer } from "./gamedata";

// Silhouette quiz leaderboard. A run gets a server-signed token when it starts; the server
// re-checks and scores the posted rounds itself, so the board never trusts a client score.

async function readJSON<T>(res: Response): Promise<T> {
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as T;
}

export const startSilhouetteRunFn = createServerFn({ method: "POST" })
    .inputValidator((data: SilhouetteStartRequest) => data)
    .handler(async ({ data }): Promise<SilhouetteRunToken> => {
        const res = await backendFetch("/quiz/silhouettes/start", { method: "POST", bearerToken: optionalSiteToken(), body: JSON.stringify({ ...data, server: resolveGamedataServer(data.server) }) });
        return readJSON<SilhouetteRunToken>(res);
    });

/**
 * A refused post comes back as a value: TanStack's server-fn error serializer keeps only an
 * error's message, so a thrown status (409 already posted, 400 invalid) never reaches the page.
 */
export type SilhouettePostOutcome = { ok: true; posted: SilhouetteRunPosted } | { ok: false; status: number; message: string };

export const postSilhouetteRunFn = createServerFn({ method: "POST" })
    .inputValidator((data: SilhouetteSubmitRequest) => data)
    .handler(async ({ data }): Promise<SilhouettePostOutcome> => {
        const res = await backendFetch("/quiz/silhouettes/runs", { method: "POST", bearerToken: requireSiteToken(), body: JSON.stringify(data) });
        if (res.ok) return { ok: true, posted: (await res.json()) as SilhouetteRunPosted };
        const err = await parseError(res);
        return { ok: false, status: err.status, message: err.message };
    });

export interface ISilhouetteBoardParams {
    server: string;
    mode: string;
    art: string;
    pool: string;
    withCn: boolean;
    sort: "best" | "points" | "runs";
}

export const getSilhouetteLeaderboardFn = createServerFn({ method: "GET" })
    .inputValidator((data: ISilhouetteBoardParams) => data)
    .handler(async ({ data }): Promise<SilhouetteLeaderboard> => {
        const params = new URLSearchParams({ server: resolveGamedataServer(data.server), mode: data.mode, art: data.art, pool: data.pool, sort: data.sort, limit: "100" });
        if (data.withCn) params.set("cn", "true");
        const res = await backendFetch(`/quiz/silhouettes/leaderboard?${params.toString()}`, { bearerToken: optionalSiteToken() });
        return readJSON<SilhouetteLeaderboard>(res);
    });

export const getMySilhouetteRunsFn = createServerFn({ method: "GET" })
    .inputValidator((data: { server: string }) => data)
    .handler(async ({ data }): Promise<SilhouetteRun[]> => {
        const params = new URLSearchParams({ server: resolveGamedataServer(data.server), limit: "100" });
        const res = await backendFetch(`/quiz/silhouettes/runs/mine?${params.toString()}`, { bearerToken: requireSiteToken() });
        return readJSON<SilhouetteRun[]>(res);
    });

/** Keyed by viewer: `me` on the board depends on who asks. */
export function silhouetteLeaderboardQueryOptions(params: ISilhouetteBoardParams, viewerId: string | null) {
    return queryOptions({
        queryKey: ["silhouette-quiz", "board", params.mode, params.art, params.pool, params.withCn, params.sort, viewerId ?? "anon", ...gamedataKey(params.server)],
        queryFn: () => getSilhouetteLeaderboardFn({ data: params }),
        staleTime: 30 * 1000,
    });
}

export function mySilhouetteRunsQueryOptions(server: string, viewerId: string | null) {
    return queryOptions({
        queryKey: ["silhouette-quiz", "mine", viewerId ?? "anon", ...gamedataKey(server)],
        queryFn: () => (viewerId ? getMySilhouetteRunsFn({ data: { server } }) : Promise.resolve([])),
        enabled: viewerId !== null,
        staleTime: 30 * 1000,
    });
}

export const getSilhouetteRunFn = createServerFn({ method: "GET" })
    .inputValidator((id: string) => id)
    .handler(async ({ data: id }): Promise<SilhouetteRunView | null> => {
        const res = await backendFetch(`/quiz/silhouettes/runs/${encodeURIComponent(id)}`, { bearerToken: optionalSiteToken() });
        // Null for no such run, a private one, or an id that is not a UUID (axum answers 400).
        if (res.status === 404 || res.status === 400) return null;
        return readJSON<SilhouetteRunView>(res);
    });

/** Keyed by viewer: a private profile's run shows only to its player. Null when it can't be shown. */
export function silhouetteRunQueryOptions(id: string, viewerId: string | null) {
    return queryOptions({
        queryKey: ["silhouette-quiz", "run", id, viewerId ?? "anon"],
        queryFn: () => getSilhouetteRunFn({ data: id }),
        staleTime: 5 * 60 * 1000,
        retry: false,
    });
}

export const getSilhouetteTiersFn = createServerFn({ method: "GET" })
    .inputValidator((data: { server: string }) => data)
    .handler(async ({ data }): Promise<SilhouetteTiers> => {
        const params = new URLSearchParams({ server: resolveGamedataServer(data.server) });
        const res = await backendFetch(`/quiz/silhouettes/tiers?${params.toString()}`);
        return readJSON<SilhouetteTiers>(res);
    });

/** Milliseconds to the next UTC midnight, when the server freezes new tiers. */
export function msToNextUtcDay(now: number = Date.now()): number {
    const next = new Date(now);
    next.setUTCHours(24, 0, 0, 0);
    return next.getTime() - now;
}

/** The day's Easy, Medium and Hard operator lists; fresh until the UTC midnight after they were fetched. */
export function silhouetteTiersQueryOptions(server: string) {
    return queryOptions({
        queryKey: ["silhouette-quiz", "tiers", ...gamedataKey(server)],
        queryFn: () => getSilhouetteTiersFn({ data: { server } }),
        staleTime: (query) => msToNextUtcDay(query.state.dataUpdatedAt || Date.now()),
    });
}

export const getSilhouetteStatsFn = createServerFn({ method: "GET" })
    .inputValidator((data: { server: string }) => data)
    .handler(async ({ data }): Promise<SilhouetteStats> => {
        const params = new URLSearchParams({ server: resolveGamedataServer(data.server) });
        const res = await backendFetch(`/quiz/silhouettes/stats?${params.toString()}`);
        return readJSON<SilhouetteStats>(res);
    });

/** The server caches these for five minutes, so asking more often only spends requests. */
export function silhouetteStatsQueryOptions(server: string) {
    return queryOptions({
        queryKey: ["silhouette-quiz", "stats", ...gamedataKey(server)],
        queryFn: () => getSilhouetteStatsFn({ data: { server } }),
        staleTime: 5 * 60 * 1000,
    });
}
