import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import {
    apiPath,
    createClient,
    type ITarget,
} from "./client";
import {
    GET,
    type InputArgs,
    POST,
    type Untyped,
} from "./endpoint";
import {
    APIError,
    ContractError,
    TransportError,
} from "./errors";

interface ISent {
    url: string;
    init: RequestInit;
}

function harness(
    respond: (sent: ISent) => Response | Promise<Response>,
    target: Partial<ITarget> = {},
) {
    const sent: ISent[] = [];
    const client = createClient({
        target: () => ({
            base: "http://backend",
            ...target,
        }),
        fetch: async (url, init = {}) => {
            const entry = { url: String(url), init };
            sent.push(entry);
            return respond(entry);
        },
    });
    const header = (index: number, name: string) =>
        new Headers(sent[index]?.init.headers).get(name);
    return { client, sent, header };
}

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
    });

describe("apiPath", () => {
    it("encodes a parameter but keeps the slashes of a catch-all", () => {
        expect(
            apiPath(GET("/operators/{id}"), {
                params: { id: "char_002 amiya/x" },
            }),
        ).toBe("/api/operators/char_002%20amiya%2Fx");
        expect(
            apiPath(GET("/assets/{*path}"), {
                params: { path: "spine/a b/c.png" },
            }),
        ).toBe("/api/assets/spine/a%20b/c.png");
    });

    it("drops unset query values and joins lists with commas, as roster.rs splits them", () => {
        const endpoint = GET("/roster").query<{
            uids?: string[];
            page?: number;
            q?: string | null;
        }>();
        expect(
            apiPath(endpoint, {
                query: {
                    uids: ["a", "b"],
                    page: 2,
                    q: null,
                },
            }),
        ).toBe("/api/roster?uids=a%2Cb&page=2");
        expect(apiPath(endpoint, { query: {} })).toBe(
            "/api/roster",
        );
    });

    it("puts the server prefix only on endpoints that read it", () => {
        expect(
            apiPath(GET("/stages").server(), {
                server: "cn",
            }),
        ).toBe("/api/cn/stages");
        expect(apiPath(GET("/stages").server(), {})).toBe(
            "/api/stages",
        );
        expect(
            apiPath(GET("/stages"), {
                server: "cn",
            } as never),
        ).toBe("/api/stages");
    });

    it("refuses a response-type change after startsSession, which would put the token back", () => {
        const login = POST("/login").startsSession<{
            token: string;
        }>();
        expect(() =>
            login.returns<{ token: string }>(),
        ).toThrow(/before .startsSession/);
        expect(() => login.text()).toThrow(
            /before .startsSession/,
        );
        expect(login.server().session).toBe("start");
    });

    it("refuses a dot segment, which the URL parser would collapse into another route", () => {
        const grant = GET("/tier-lists/{slug}/permissions");
        for (const slug of ["..", "."]) {
            expect(() =>
                apiPath(grant, { params: { slug } }),
            ).toThrow(/dot segment/);
        }
        expect(() =>
            apiPath(GET("/assets/{*path}"), {
                params: { path: "a/../../admin" },
            }),
        ).toThrow(/dot segment/);
        expect(
            apiPath(grant, { params: { slug: "a..b" } }),
        ).toBe("/api/tier-lists/a..b/permissions");
        expect(() =>
            apiPath(grant, { params: { slug: "" } }),
        ).toThrow(/empty/);
        for (const path of ["a//b", "a/", "/a"]) {
            expect(() =>
                apiPath(GET("/assets/{*path}"), {
                    params: { path },
                }),
            ).toThrow(/empty segment/);
        }
    });

    it("refuses a missing path parameter instead of requesting a literal {id}", () => {
        expect(() =>
            apiPath(GET("/operators/{id}"), {}),
        ).toThrow(/missing path parameter "id"/);
    });
});

describe("request", () => {
    it("sends a bodiless GET with no content-type, so a cross-origin read skips the preflight", async () => {
        const { client, sent, header } = harness(() =>
            json({ ok: true }),
        );
        await client.request(
            GET("/health").returns<{ ok: boolean }>(),
        );
        expect(sent[0]?.url).toBe(
            "http://backend/api/health",
        );
        expect(sent[0]?.init.method).toBe("GET");
        expect(header(0, "content-type")).toBeNull();
    });

    it("serializes a JSON body and leaves FormData to fetch", async () => {
        const { client, sent, header } = harness(() =>
            json({}),
        );
        await client.request(
            POST("/planner").body<{ name: string }>(),
            { body: { name: "x" } },
        );
        expect(sent[0]?.init.body).toBe('{"name":"x"}');
        expect(header(0, "content-type")).toBe(
            "application/json",
        );

        const form = new FormData();
        form.set("a", "b");
        await client.request(
            POST("/upload").body<FormData>(),
            { body: form },
        );
        expect(sent[1]?.init.body).toBe(form);
        expect(header(1, "content-type")).toBeNull();
    });

    it("sends the token only to endpoints that take one", async () => {
        const { client, header } = harness(() => json({}), {
            token: "t1",
        });
        await client.request(GET("/public"));
        await client.request(GET("/maybe", "optional"));
        await client.request(GET("/mine", "required"));
        await client.request(
            GET("/mine", "required"),
            undefined,
            { token: "fresh" },
        );
        expect(header(0, "authorization")).toBeNull();
        expect(header(1, "authorization")).toBe(
            "Bearer t1",
        );
        expect(header(2, "authorization")).toBe(
            "Bearer t1",
        );
        expect(header(3, "authorization")).toBe(
            "Bearer fresh",
        );
    });

    it("returns undefined for a 204 and text for a text endpoint", async () => {
        const empty = harness(
            () => new Response(null, { status: 204 }),
        );
        await expect(
            empty.client.request(POST("/logout")),
        ).resolves.toBeUndefined();
        const text = harness(() => new Response("<svg/>"));
        await expect(
            text.client.request(GET("/icon").text()),
        ).resolves.toBe("<svg/>");
    });
});

describe("session ended", () => {
    it("tells the app when a response says the session is over", async () => {
        let ended = 0;
        const client = createClient({
            target: () => ({ base: "" }),
            onSessionEnded: () => ended++,
            fetch: async () =>
                Response.json(
                    {
                        error: {
                            code: "UNAUTHORIZED",
                            message: "x",
                        },
                    },
                    {
                        status: 401,
                        headers: { "x-session-ended": "1" },
                    },
                ),
        });
        await expect(
            client.request(GET("/plans", "required")),
        ).rejects.toMatchObject({ status: 401 });
        expect(ended).toBe(1);
    });
});

describe("url", () => {
    const client = createClient({
        target: () => ({ base: "http://internal:3060" }),
        publicBase: () => "https://api.example",
    });

    it("builds on the public origin, never the internal one the requests use", () => {
        expect(
            client.url(GET("/avatar/{id}").blob(), {
                params: { id: "char_1" },
            }),
        ).toBe("https://api.example/api/avatar/char_1");
    });

    it("refuses an endpoint a bare URL cannot authorize", () => {
        expect(() =>
            client.url(GET("/mine", "required")),
        ).toThrow(/public GET/);
        expect(() =>
            client.url(GET("/maybe", "optional")),
        ).toThrow(/public GET/);
        expect(() => client.url(POST("/x"))).toThrow(
            /public GET/,
        );
    });
});

describe("failures", () => {
    it("reads the error envelope into an APIError", async () => {
        const { client } = harness(() =>
            json(
                {
                    error: {
                        code: "GAME_MAINTENANCE",
                        message: "down",
                        details: [
                            { field: "x", message: "bad" },
                        ],
                        ends_at: 1_766_000_000,
                    },
                },
                503,
            ),
        );
        const error = await client
            .request(GET("/gacha/fetch"))
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(APIError);
        expect(error).toMatchObject({
            status: 503,
            code: "GAME_MAINTENANCE",
            message: "down",
            details: [{ field: "x", message: "bad" }],
            endsAt: 1_766_000_000,
            request: {
                method: "GET",
                path: "/api/gacha/fetch",
            },
        });
    });

    it("derives a code from the status when the body is not the envelope", async () => {
        const proxy = harness(
            () =>
                new Response("<html>bad gateway</html>", {
                    status: 502,
                }),
        );
        await expect(
            proxy.client.request(GET("/x")),
        ).rejects.toMatchObject({
            code: "INTERNAL_ERROR",
            status: 502,
        });
        const unknown = harness(() =>
            json(
                {
                    error: {
                        code: "SOMETHING_NEW",
                        message: "?",
                    },
                },
                404,
            ),
        );
        await expect(
            unknown.client.request(GET("/x")),
        ).rejects.toMatchObject({
            code: "NOT_FOUND",
            message: "?",
        });
    });

    it("calls a 200 that is not JSON a contract break", async () => {
        const { client } = harness(
            () =>
                new Response("<html>", {
                    headers: {
                        "content-type": "text/html",
                    },
                }),
        );
        await expect(
            client.request(GET("/x")),
        ).rejects.toBeInstanceOf(ContractError);
    });

    it("tells a network failure, a timeout and a caller abort apart", async () => {
        const down = harness(() => {
            throw new TypeError("fetch failed");
        });
        await expect(
            down.client.request(GET("/x")),
        ).rejects.toMatchObject({
            kind: "transport",
            reason: "network",
        });

        const slow = createClient({
            target: () => ({ base: "" }),
            timeoutMs: 5,
            fetch: (_, init) =>
                new Promise((_resolve, reject) => {
                    const signal = init?.signal;
                    if (signal?.aborted)
                        reject(signal.reason);
                    signal?.addEventListener("abort", () =>
                        reject(signal.reason),
                    );
                }),
        });
        await expect(
            slow.request(GET("/x")),
        ).rejects.toMatchObject({ reason: "timeout" });

        const perTarget = createClient({
            target: () => ({ base: "", timeoutMs: 5 }),
            timeoutMs: 60_000,
            fetch: (_, init) =>
                new Promise((_resolve, reject) => {
                    init?.signal?.addEventListener(
                        "abort",
                        () => reject(init.signal?.reason),
                    );
                }),
        });
        await expect(
            perTarget.request(GET("/x")),
        ).rejects.toMatchObject({ reason: "timeout" });

        // the deadline is for headers: a body that has started may take longer
        const streaming = createClient({
            target: () => ({ base: "" }),
            timeoutMs: 20,
            fetch: async (_, init) =>
                new Response(
                    new ReadableStream({
                        async pull(controller) {
                            await new Promise((resolve) =>
                                setTimeout(resolve, 60),
                            );
                            if (init?.signal?.aborted)
                                controller.error(
                                    init.signal.reason,
                                );
                            else {
                                controller.enqueue(
                                    new TextEncoder().encode(
                                        '{"ok":true}',
                                    ),
                                );
                                controller.close();
                            }
                        },
                    }),
                ),
        });
        await expect(
            streaming.request(GET("/x")),
        ).resolves.toEqual({ ok: true });

        const controller = new AbortController();
        const pending = slow.request(GET("/x"), undefined, {
            signal: controller.signal,
        });
        controller.abort();
        const aborted = await pending.catch(
            (e: unknown) => e,
        );
        expect(aborted).toBeInstanceOf(TransportError);
        expect(aborted).toMatchObject({
            reason: "aborted",
        });
    });
});

describe("schemas", () => {
    const schema = z.object({
        id: z.string(),
        rarity: z.coerce.number(),
    });
    const endpoint = GET("/operators/{id}").validate(
        schema,
    );

    it("returns the schema's output", async () => {
        const { client } = harness(() =>
            json({ id: "a", rarity: "6" }),
        );
        await expect(
            client.request(endpoint, {
                params: { id: "a" },
            }),
        ).resolves.toEqual({ id: "a", rarity: 6 });
    });

    it("throws a ContractError naming the field by default", async () => {
        const { client } = harness(() =>
            json({ rarity: 6 }),
        );
        const error = await client
            .request(endpoint, { params: { id: "a" } })
            .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(ContractError);
        expect((error as ContractError).issues[0]).toMatch(
            /^id: /,
        );
    });

    it("in report mode hands the error over and returns the raw body", async () => {
        const reported: ContractError[] = [];
        const client = createClient({
            target: () => ({ base: "" }),
            contract: "report",
            onContractViolation: (e) => reported.push(e),
            fetch: async () => json({ rarity: 6 }),
        });
        await expect(
            client.request(endpoint, {
                params: { id: "a" },
            }),
        ).resolves.toEqual({ rarity: 6 });
        expect(reported).toHaveLength(1);
    });
});

describe("types", () => {
    it("demands exactly what the route needs", () => {
        const health = GET("/health");
        expectTypeOf<
            InputArgs<typeof health>
        >().toEqualTypeOf<
            [
                input?: { params?: never } & {
                    query?: never;
                } & { body?: never } & { server?: never },
            ]
        >();

        const skin = GET("/operators/{id}/skins/{*rest}");
        expectTypeOf<
            InputArgs<typeof skin>[0]
        >().toEqualTypeOf<
            {
                params: {
                    id: string | number;
                    rest: string | number;
                };
            } & { query?: never } & { body?: never } & {
                server?: never;
            }
        >();

        const search = GET("/search")
            .query<{ q: string; limit?: number }>()
            .server();
        expectTypeOf<
            InputArgs<typeof search>[0]
        >().toEqualTypeOf<
            { params?: never } & {
                query: { q: string; limit?: number };
            } & { body?: never } & {
                server?:
                    | "en"
                    | "jp"
                    | "kr"
                    | "cn"
                    | "bili"
                    | "tw";
            }
        >();
    });

    it("types the response from returns(), validate() and the response kind", () => {
        const { client } = harness(() => json({}));
        // compiled, never run: the calls exist for their types
        const typeOnly = () => {
            expectTypeOf(
                client.request(
                    GET("/a").returns<{ n: number }>(),
                ),
            ).resolves.toEqualTypeOf<{ n: number }>();
            expectTypeOf(
                client.request(GET("/a").text()),
            ).resolves.toBeString();
            expectTypeOf(
                client.request(
                    GET("/a").validate(
                        z.object({ n: z.number() }),
                    ),
                ),
            ).resolves.toEqualTypeOf<{
                n: number;
            }>();
            // @ts-expect-error the id is required
            void client.request(GET("/operators/{id}"));
            // @ts-expect-error a declared body is required even when its type is Untyped
            void client.request(
                POST("/login").body<Untyped>(),
            );
            void client.request(GET("/stages"), {
                // @ts-expect-error a non-server endpoint takes no server
                server: "cn",
            });
        };
        expectTypeOf(typeOnly).toBeFunction();
    });
});
