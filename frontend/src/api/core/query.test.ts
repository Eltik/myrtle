import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { createClient } from "./client";
import { GET, POST } from "./endpoint";
import {
    APIError,
    ContractError,
    TransportError,
} from "./errors";
import {
    createQueries,
    keyOf,
    onSessionChange,
    retryPolicy,
    sessionChanged,
    shouldRetry,
} from "./query";

function setup(respond: (url: string) => unknown) {
    const urls: string[] = [];
    const client = createClient({
        target: () => ({ base: "" }),
        fetch: async (url) => {
            urls.push(String(url));
            return new Response(
                JSON.stringify(respond(String(url))),
            );
        },
    });
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return {
        api: createQueries(client),
        queryClient,
        urls,
    };
}

const operator = GET("/operators/{id}")
    .returns<{ id: string }>()
    .server();

describe("keys", () => {
    it("puts the path first so the bare endpoint key prefixes every variant", () => {
        const key = keyOf(operator, {
            params: { id: "a" },
            server: "cn",
        });
        expect(key).toEqual([
            "api",
            "/operators/{id}",
            "cn",
            { id: "a" },
            null,
        ]);
        expect(key.slice(0, 2)).toEqual(keyOf(operator));
    });

    it("keys the same input the same way and a different input differently", () => {
        const { api } = setup(() => ({}));
        const a = api.query(operator, {
            params: { id: "a" },
        }).queryKey;
        expect(
            api.query(operator, { params: { id: "a" } })
                .queryKey,
        ).toEqual(a);
        expect(
            api.query(operator, { params: { id: "b" } })
                .queryKey,
        ).not.toEqual(a);
        expect(
            api.query(operator, {
                params: { id: "a" },
                server: "cn",
            }).queryKey,
        ).not.toEqual(a);
    });
});

describe("query", () => {
    it("fetches once and serves the cache after", async () => {
        const { api, queryClient, urls } = setup((url) => ({
            id: url.split("/").pop(),
        }));
        const options = api.query(operator, {
            params: { id: "char_1" },
            server: "jp",
        });
        await expect(
            queryClient.query({
                ...options,
                staleTime: "static",
            }),
        ).resolves.toEqual({ id: "char_1" });
        await queryClient.query({
            ...options,
            staleTime: "static",
        });
        expect(urls).toEqual(["/api/jp/operators/char_1"]);
        expect(
            queryClient.getQueryData(options.queryKey),
        ).toEqual({ id: "char_1" });
    });

    it("carries an endpoint's staleTime", () => {
        const { api } = setup(() => ({}));
        expect(
            api.query(GET("/a").stale(5_000)).staleTime,
        ).toBe(5_000);
        expect("staleTime" in api.query(GET("/a"))).toBe(
            false,
        );
    });
});

describe("infinite", () => {
    // the shape `LeaderboardPage` and its siblings have: rows under their own name, a total, no offset echo
    const page = GET("/leaderboard")
        .query<{
            sort?: string;
            limit?: number;
            offset?: number;
        }>()
        .returns<{ entries: number[]; total: number }>();

    function pagedBackend(total: number) {
        return setup((url) => {
            const search = new URL(url, "http://x")
                .searchParams;
            const offset = Number(search.get("offset"));
            const limit = Number(search.get("limit") ?? 20);
            return {
                entries: Array.from(
                    {
                        length: Math.max(
                            0,
                            Math.min(limit, total - offset),
                        ),
                    },
                    (_, i) => offset + i,
                ),
                total,
            };
        });
    }

    it("walks offsets until the total is reached", async () => {
        const { api, queryClient, urls } = pagedBackend(5);
        const options = api.infinite(
            page,
            (p) => ({ rows: p.entries, total: p.total }),
            {
                query: { limit: 2, sort: "score" },
            },
        );
        const data = await queryClient.infiniteQuery({
            ...options,
            pages: 10,
        });
        expect(
            data.pages.flatMap((p) => p.entries),
        ).toEqual([0, 1, 2, 3, 4]);
        expect(urls).toEqual([
            "/api/leaderboard?limit=2&sort=score&offset=0",
            "/api/leaderboard?limit=2&sort=score&offset=2",
            "/api/leaderboard?limit=2&sort=score&offset=4",
        ]);
    });

    it("starts at the input's offset and stops on an empty page even if the total says more", () => {
        const { api } = setup(() => ({}));
        const options = api.infinite(
            page,
            (p) => ({ rows: p.entries, total: p.total }),
            { query: { offset: 40 } },
        );
        expect(options.initialPageParam).toBe(40);
        expect(
            options.getNextPageParam(
                { entries: [], total: 100 },
                [],
                60,
                [],
            ),
        ).toBeUndefined();
        expect(
            options.getNextPageParam(
                { entries: [1, 2], total: 100 },
                [],
                60,
                [],
            ),
        ).toBe(62);
        expect(
            options.getNextPageParam(
                { entries: [1, 2], total: 62 },
                [],
                60,
                [],
            ),
        ).toBeUndefined();
    });

    it("reads rows and total wherever the shape keeps them", async () => {
        // `/gacha/history`: `{ records, pagination: { total } }`
        const history = GET("/gacha/history", "required")
            .query<{ limit?: number; offset?: number }>()
            .returns<{
                records: string[];
                pagination: { total: number };
            }>();
        const { api, queryClient, urls } = setup((url) => {
            const offset = Number(
                new URL(url, "http://x").searchParams.get(
                    "offset",
                ),
            );
            return {
                records: offset < 4 ? ["a", "b"] : [],
                pagination: { total: 4 },
            };
        });
        const options = api.infinite(
            history,
            (p) => ({
                rows: p.records,
                total: p.pagination.total,
            }),
            {
                query: { limit: 2 },
            },
        );
        const data = await queryClient.infiniteQuery({
            ...options,
            pages: 10,
        });
        expect(data.pages).toHaveLength(2);
        expect(urls).toHaveLength(2);
    });

    it("refuses an endpoint that is not offset-paged", () => {
        const { api } = setup(() => ({}));
        void (() =>
            api.infinite(
                // @ts-expect-error no limit/offset query and no total
                GET("/plain").returns<{ rows: number[] }>(),
                (p) => ({ rows: p.rows, total: 0 }),
            ));
    });
});

describe("sessions", () => {
    it("drops finished mutations, whose results can hold the old session's data", async () => {
        const { api, queryClient } = setup(() => ({
            token: "x",
        }));
        const save = queryClient
            .getMutationCache()
            .build(
                queryClient,
                api.mutation(POST("/plan/x", "required")),
            );
        await save.execute(undefined);
        expect(
            queryClient.getMutationCache().getAll(),
        ).toHaveLength(1);
        await sessionChanged(queryClient);
        expect(
            queryClient.getMutationCache().getAll(),
        ).toHaveLength(0);
    });

    it("an ordinary mutation leaves the session's cache alone", async () => {
        const { api, queryClient } = setup(() => ({
            ok: true,
        }));
        const mine = api.query(GET("/plans", "required"));
        await queryClient.query({
            ...mine,
            queryFn: () => Promise.resolve({ old: true }),
        });
        await queryClient
            .getMutationCache()
            .build(
                queryClient,
                api.mutation(POST("/plan/x", "required")),
            )
            .execute(undefined);
        await new Promise((resolve) =>
            setTimeout(resolve, 10),
        );
        expect(
            queryClient.getQueryData(mine.queryKey),
        ).toEqual({ old: true });
    });

    it("tells registered listeners, the router's reload among them", async () => {
        const { queryClient } = setup(() => ({}));
        const calls: string[] = [];
        const stop = onSessionChange(queryClient, () =>
            calls.push("reload"),
        );
        await sessionChanged(queryClient);
        stop();
        await sessionChanged(queryClient);
        expect(calls).toEqual(["reload"]);
    });

    it("cancels a fetch in flight so the old session's answer cannot land after the reset", async () => {
        const { api, queryClient } = setup(() => ({}));
        const mine = api.query(GET("/plans", "required"));
        let finish: (value: unknown) => void = () => {};
        void queryClient
            .fetchQuery({
                ...mine,
                queryFn: () =>
                    new Promise(
                        (resolve) => (finish = resolve),
                    ),
            })
            .catch(() => {});
        await sessionChanged(queryClient);
        finish({ old: true });
        await new Promise((resolve) =>
            setTimeout(resolve, 10),
        );
        expect(
            queryClient.getQueryData(mine.queryKey),
        ).toBeUndefined();
    });

    it("keeps the reset and the invalidation when a caller brings its own onSuccess", async () => {
        const { api, queryClient } = setup(() => ({
            uid: "1",
            server: "en",
        }));
        const mine = api.query(GET("/plans", "required"));
        await queryClient.query({
            ...mine,
            queryFn: () => Promise.resolve({ old: true }),
        });
        const login = POST("/login").startsSession<{
            token: string;
            uid: string;
        }>();
        const pub = api.query(GET("/operators"));
        await queryClient.query({
            ...pub,
            queryFn: () => Promise.resolve({ v: 1 }),
        });
        const options = {
            ...api.mutation(login, {
                invalidates: [GET("/operators")],
            }),
            onSuccess: () => {},
        };
        await queryClient
            .getMutationCache()
            .build(queryClient, options)
            .execute(undefined);
        expect(
            queryClient.getQueryData(mine.queryKey),
        ).toBeUndefined();
        expect(
            queryClient.getQueryState(pub.queryKey)
                ?.isInvalidated,
        ).toBe(true);
    });

    it("a session route's mutation forgets the old session by itself", async () => {
        const { api, queryClient } = setup(() => ({
            uid: "1",
            server: "en",
        }));
        const mine = api.query(GET("/plans", "required"));
        await queryClient.query({
            ...mine,
            queryFn: () => Promise.resolve({ old: true }),
        });
        const login = POST("/login").startsSession<{
            token: string;
            uid: string;
        }>();
        await queryClient
            .getMutationCache()
            .build(queryClient, api.mutation(login))
            .execute(undefined);
        await vi.waitFor(() =>
            expect(
                queryClient.getQueryData(mine.queryKey),
            ).toBeUndefined(),
        );
    });

    it("drops every session-dependent answer and keeps public ones", async () => {
        const { api, queryClient } = setup(() => ({
            id: "x",
        }));
        const pub = api.query(GET("/operators"));
        const maybe = api.query(
            GET("/user/{id}", "optional"),
            { params: { id: "1" } },
        );
        const mine = api.query(GET("/plans", "required"));
        for (const options of [pub, maybe, mine])
            await queryClient.query(options);

        await sessionChanged(queryClient);

        expect(
            queryClient.getQueryData(pub.queryKey),
        ).toBeDefined();
        expect(
            queryClient.getQueryData(maybe.queryKey),
        ).toBeUndefined();
        expect(
            queryClient.getQueryData(mine.queryKey),
        ).toBeUndefined();
    });
});

describe("mutation", () => {
    it("invalidates every variant of the endpoints it names", async () => {
        const { api, queryClient } = setup(() => ({
            id: "x",
        }));
        const a = api.query(operator, {
            params: { id: "a" },
        });
        const b = api.query(operator, {
            params: { id: "b" },
            server: "cn",
        });
        const other = api.query(GET("/unrelated"));
        await queryClient.query(a);
        await queryClient.query(b);
        await queryClient.query(other);

        const save = api.mutation(
            POST("/operators/{id}/notes", "required").body<{
                text: string;
            }>(),
            {
                invalidates: [operator],
            },
        );
        await save.mutationFn?.(
            { params: { id: "a" }, body: { text: "hi" } },
            {
                client: queryClient,
                meta: undefined,
            } as never,
        );
        await save.onSuccess?.(
            undefined,
            { params: { id: "a" }, body: { text: "hi" } },
            undefined,
            {
                client: queryClient,
            } as never,
        );

        expect(
            queryClient.getQueryState(a.queryKey)
                ?.isInvalidated,
        ).toBe(true);
        expect(
            queryClient.getQueryState(b.queryKey)
                ?.isInvalidated,
        ).toBe(true);
        expect(
            queryClient.getQueryState(other.queryKey)
                ?.isInvalidated,
        ).toBe(false);
    });
});

describe("shouldRetry", () => {
    const request = { method: "GET", path: "/api/x" };
    it.each([
        [
            "a 500",
            new APIError(
                500,
                "INTERNAL_ERROR",
                "",
                request,
            ),
            true,
        ],
        [
            "a 504",
            new APIError(504, "TIMEOUT", "", request),
            true,
        ],
        [
            "maintenance",
            new APIError(
                503,
                "GAME_MAINTENANCE",
                "",
                request,
            ),
            false,
        ],
        [
            "a 404",
            new APIError(404, "NOT_FOUND", "", request),
            false,
        ],
        [
            "a 429",
            new APIError(429, "RATE_LIMITED", "", request),
            false,
        ],
        [
            "a network failure",
            new TransportError("network", request),
            true,
        ],
        [
            "a timeout",
            new TransportError("timeout", request),
            true,
        ],
        [
            "an abort",
            new TransportError("aborted", request),
            false,
        ],
        [
            "a contract break",
            new ContractError(request, []),
            false,
        ],
        ["an unknown throw", new Error("bug"), false],
    ])(
        "%s → %s on the first failure",
        (_, error, expected) => {
            expect(shouldRetry(0, error)).toBe(expected);
        },
    );

    it("gives up after two retries", () => {
        expect(
            shouldRetry(
                2,
                new TransportError("network", request),
            ),
        ).toBe(false);
    });

    it("never retries during a server render", () => {
        expect(retryPolicy(true)).toBe(false);
        expect(retryPolicy(false)).toBe(shouldRetry);
    });
});
