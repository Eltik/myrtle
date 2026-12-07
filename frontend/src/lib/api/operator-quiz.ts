import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { backendFetch } from "#/lib/fetch";
import type { QuizLeaderboard } from "#/types/generated/QuizLeaderboard";
import type { QuizRun } from "#/types/generated/QuizRun";
import type { QuizRunPosted } from "#/types/generated/QuizRunPosted";
import type { QuizRunToken } from "#/types/generated/QuizRunToken";
import type { QuizStartRequest } from "#/types/generated/QuizStartRequest";
import type { QuizSubmitRequest } from "#/types/generated/QuizSubmitRequest";
import { parseError } from "./_shared";
import { optionalSiteToken, requireSiteToken } from "./_shared.server";
import { gamedataKey, resolveGamedataServer } from "./gamedata";

// Operator quiz leaderboard. A run gets a server-signed token when its clock starts; posting the
// finished run with that token is what puts it on the board, so the server times every entry.

async function readJSON<T>(res: Response): Promise<T> {
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as T;
}

export const startQuizRunFn = createServerFn({ method: "POST" })
    .inputValidator((data: QuizStartRequest) => data)
    .handler(async ({ data }): Promise<QuizRunToken> => {
        const res = await backendFetch("/quiz/operators/start", { method: "POST", bearerToken: optionalSiteToken(), body: JSON.stringify({ ...data, server: resolveGamedataServer(data.server) }) });
        return readJSON<QuizRunToken>(res);
    });

export const postQuizRunFn = createServerFn({ method: "POST" })
    .inputValidator((data: QuizSubmitRequest) => data)
    .handler(async ({ data }): Promise<QuizRunPosted> => {
        const res = await backendFetch("/quiz/operators/runs", { method: "POST", bearerToken: requireSiteToken(), body: JSON.stringify(data) });
        return readJSON<QuizRunPosted>(res);
    });

interface IBoardParams {
    server: string;
    pool: string;
    hints: boolean;
}

export const getQuizLeaderboardFn = createServerFn({ method: "GET" })
    .inputValidator((data: IBoardParams) => data)
    .handler(async ({ data }): Promise<QuizLeaderboard> => {
        const params = new URLSearchParams({ server: resolveGamedataServer(data.server), pool: data.pool, hints: String(data.hints), limit: "100" });
        const res = await backendFetch(`/quiz/operators/leaderboard?${params.toString()}`, { bearerToken: optionalSiteToken() });
        return readJSON<QuizLeaderboard>(res);
    });

export const getMyQuizRunsFn = createServerFn({ method: "GET" })
    .inputValidator((data: { server: string }) => data)
    .handler(async ({ data }): Promise<QuizRun[]> => {
        const params = new URLSearchParams({ server: resolveGamedataServer(data.server), limit: "100" });
        const res = await backendFetch(`/quiz/operators/runs/mine?${params.toString()}`, { bearerToken: requireSiteToken() });
        return readJSON<QuizRun[]>(res);
    });

/** Keyed by viewer: `me` on the board depends on who asks. */
export function quizLeaderboardQueryOptions(params: IBoardParams, viewerId: string | null) {
    return queryOptions({
        queryKey: ["operator-quiz", "board", params.pool, params.hints, viewerId ?? "anon", ...gamedataKey(params.server)],
        queryFn: () => getQuizLeaderboardFn({ data: params }),
        staleTime: 30 * 1000,
    });
}

export function myQuizRunsQueryOptions(server: string, viewerId: string | null) {
    return queryOptions({
        queryKey: ["operator-quiz", "mine", viewerId ?? "anon", ...gamedataKey(server)],
        queryFn: () => (viewerId ? getMyQuizRunsFn({ data: { server } }) : Promise.resolve([])),
        enabled: viewerId !== null,
        staleTime: 30 * 1000,
    });
}
