import { describe, expect, it } from "vitest";
import {
    bffCallBudgetMs,
    clientIpFrom,
    forward,
    type IForwardConfig,
    MAX_BODY_BYTES,
    SESSION_ENDED_HEADER,
    SIGN_OUT_PATH,
    sameOrigin,
    sessionUpkeep,
    signedInFromCookieHeader,
    uploadDeadlineMs,
} from "./bff";
import { GET, POST } from "./core/endpoint";
import * as endpoints from "./endpoints";
import { createMatcher } from "./match";
import { resolveTarget, SERVER_TIMEOUT_MS } from "./target";

const table = [
    GET("/plans", "required"),
    POST("/plan/group", "required"),
    POST("/plan/{operator_id}", "required"),
    POST("/auth/delete-account", "required").endsSession(),
    POST("/login").startsSession<{
        token: string;
        uid: string;
    }>(),
    POST("/tier-lists/{slug}/view", "optional"),
    GET("/operators/{id}").server(),
    POST("/login/send-code"),
];
const match = createMatcher(table);

function upstream(
    answer: () => Response | Promise<Response> = () =>
        Response.json({ ok: true }, { status: 201 }),
) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetch = async (
        url: string | URL | Request,
        init: RequestInit = {},
    ) => {
        calls.push({ url: String(url), init });
        return answer();
    };
    const config = (
        patch: Partial<IForwardConfig> = {},
    ): IForwardConfig => ({
        backendURL: "http://backend:3060",
        token: "secret",
        clientIp: "203.0.113.9",
        match,
        secureCookies: true,
        fetch: fetch as typeof globalThis.fetch,
        ...patch,
    });
    return {
        calls,
        config,
        sent: (i = 0) =>
            new Headers(calls[i]?.init.headers),
    };
}

const sameSite = { "sec-fetch-site": "same-origin" };

describe("forward", () => {
    it("swaps the cookie for a bearer and keeps path, query, method and body", async () => {
        const { calls, config, sent } = upstream();
        const request = new Request(
            "http://site/bff/api/plan/char_002?a=1,2",
            {
                method: "POST",
                headers: {
                    ...sameSite,
                    cookie: "site_token=secret; other=1",
                    "content-type": "application/json",
                    "x-evil": "1",
                },
                body: '{"n":1}',
            },
        );
        const response = await forward(request, config());

        expect(calls[0]?.url).toBe(
            "http://backend:3060/api/plan/char_002?a=1,2",
        );
        expect(calls[0]?.init.method).toBe("POST");
        expect(
            new TextDecoder().decode(
                calls[0]?.init.body as ArrayBuffer,
            ),
        ).toBe('{"n":1}');
        expect(sent().get("authorization")).toBe(
            "Bearer secret",
        );
        expect(sent().get("cookie")).toBeNull();
        expect(sent().get("x-evil")).toBeNull();
        expect(sent().get("content-type")).toBe(
            "application/json",
        );
        expect(sent().get("x-forwarded-for")).toBe(
            "203.0.113.9",
        );

        expect(response.status).toBe(201);
        expect(await response.json()).toEqual({ ok: true });
        expect(response.headers.get("cache-control")).toBe(
            "private, no-store",
        );
    });

    it("never lets a shared cache keep an answer, nor a backend cookie reach the browser", async () => {
        const { config } = upstream(
            () =>
                new Response("{}", {
                    headers: {
                        "cache-control":
                            "public, max-age=300",
                        "set-cookie": "x=1",
                    },
                }),
        );
        const response = await forward(
            new Request("http://site/bff/api/plans"),
            config(),
        );
        expect(response.headers.get("cache-control")).toBe(
            "private, no-store",
        );
        expect(
            response.headers.get("set-cookie"),
        ).toBeNull();
    });

    it("passes the view session on, and only that cookie", async () => {
        const { config, sent } = upstream();
        const request = new Request(
            "http://site/bff/api/tier-lists/best/view",
            {
                method: "POST",
                headers: {
                    ...sameSite,
                    cookie: `site_token=secret; mtl_sid=${"a".repeat(64)}`,
                    "x-session-id": "b".repeat(64),
                },
            },
        );
        await forward(request, config());
        expect(sent().get("cookie")).toBe(
            `mtl_sid=${"a".repeat(64)}`,
        );
        expect(sent().get("x-session-id")).toBe(
            "b".repeat(64),
        );
    });

    it("sends no authorization without a session", async () => {
        const { config, sent } = upstream();
        await forward(
            new Request("http://site/bff/api/plans"),
            config({ token: undefined }),
        );
        expect(sent().get("authorization")).toBeNull();
    });

    it("refuses public routes, undeclared routes and anything outside /api", async () => {
        const { calls, config } = upstream();
        const refused = [
            new Request(
                "http://site/bff/api/login/send-code",
                {
                    method: "POST",
                    headers: sameSite,
                    body: "{}",
                },
            ),
            new Request(
                "http://site/bff/api/operators/char_1",
            ),
            new Request("http://site/bff/api/plans", {
                method: "DELETE",
                headers: sameSite,
            }),
            new Request(`http://site${SIGN_OUT_PATH}`),
            new Request("http://site/bff/api/nope"),
            new Request("http://site/bff/admin"),
            new Request("http://site/bff/apix/plans"),
            new Request("http://site/bff/../api/plans"),
            new Request("http://site/bff"),
        ];
        for (const request of refused) {
            const response = await forward(
                request,
                config(),
            );
            expect([request.url, response.status]).toEqual([
                request.url,
                404,
            ]);
            expect((await response.json()).error.code).toBe(
                "NOT_FOUND",
            );
        }
        expect(calls).toEqual([]);
    });

    it("refuses a write that cannot prove it came from this site", async () => {
        const { calls, config } = upstream();
        const attempts: Record<string, string>[] = [
            {},
            { "sec-fetch-site": "same-site" },
            { "sec-fetch-site": "cross-site" },
            {
                origin: "https://evil.example",
                host: "myrtle.moe",
            },
            {
                origin: "https://sub.myrtle.moe",
                host: "myrtle.moe",
            },
        ];
        for (const headers of attempts) {
            const response = await forward(
                new Request(
                    "http://site/bff/api/plan/char_1",
                    { method: "POST", headers },
                ),
                config(),
            );
            expect(response.status).toBe(403);
        }
        expect(calls).toEqual([]);

        const ok = await forward(
            new Request("http://site/bff/api/plan/char_1", {
                method: "POST",
                headers: {
                    origin: "https://myrtle.moe",
                    host: "myrtle.moe",
                },
            }),
            config(),
        );
        expect(ok.status).toBe(201);
    });

    it("answers an unreachable or slow backend with the error envelope", async () => {
        const down = upstream(() => {
            throw new TypeError("fetch failed");
        });
        const unreachable = await forward(
            new Request("http://site/bff/api/plans"),
            down.config(),
        );
        expect(unreachable.status).toBe(503);
        expect((await unreachable.json()).error.code).toBe(
            "SERVICE_UNAVAILABLE",
        );

        const slow = upstream(() => {
            throw new DOMException("slow", "TimeoutError");
        });
        const timedOut = await forward(
            new Request("http://site/bff/api/plans"),
            slow.config(),
        );
        expect(timedOut.status).toBe(504);
        expect((await timedOut.json()).error.code).toBe(
            "TIMEOUT",
        );
    });
});

describe("sessions", () => {
    const login = () =>
        new Request("http://site/bff/api/login", {
            method: "POST",
            headers: {
                ...sameSite,
                "content-type": "application/json",
                cookie: "site_token=old",
            },
            body: '{"email":"a@b.c","code":"1"}',
        });

    it("keeps a login's token in the httpOnly cookie and out of the page", async () => {
        // a token that outlives the session: the cookie is still capped at the backend's 20 days
        const fresh = jwt({
            iat: Math.floor(Date.now() / 1000),
            exp:
                Math.floor(Date.now() / 1000) +
                30 * 24 * 3600,
        });
        const { config, sent } = upstream(() =>
            Response.json({
                token: fresh,
                uid: "42",
                server: "en",
            }),
        );
        const response = await forward(
            login(),
            config({ token: "old" }),
        );

        expect(sent().get("authorization")).toBeNull();
        expect(sent().get("x-forwarded-for")).toBe(
            "203.0.113.9",
        );
        expect(await response.json()).toEqual({
            uid: "42",
            server: "en",
        });
        const cookies = response.headers.getSetCookie();
        expect(cookies).toEqual([
            `__Host-site_token=${fresh}; Max-Age=1728000; Path=/; SameSite=Lax; Secure; HttpOnly`,
            "auth_indicator=1; Max-Age=1728000; Path=/; SameSite=Lax; Secure",
            "site_token=; Max-Age=0; Path=/",
        ]);
        expect(response.headers.get("cache-control")).toBe(
            "private, no-store",
        );
    });

    it("sets nothing when the login fails, and passes the backend's error on", async () => {
        const { config } = upstream(() =>
            Response.json(
                {
                    error: {
                        code: "UNAUTHORIZED",
                        message: "bad code",
                    },
                },
                { status: 401 },
            ),
        );
        const response = await forward(login(), config());
        expect(response.status).toBe(401);
        expect(response.headers.getSetCookie()).toEqual([]);
        expect((await response.json()).error.code).toBe(
            "UNAUTHORIZED",
        );
    });

    it("refuses a login answer with no token rather than claim a session", async () => {
        const { config } = upstream(() =>
            Response.json({ uid: "42" }),
        );
        const response = await forward(login(), config());
        expect(response.status).toBe(502);
        expect(response.headers.getSetCookie()).toEqual([]);
    });

    it("clears the cookies once a session-ending route succeeds, and only then", async () => {
        const request = () =>
            new Request(
                "http://site/bff/api/auth/delete-account",
                { method: "POST", headers: sameSite },
            );
        const done = await forward(
            request(),
            upstream(() =>
                Response.json({ status: "ok" }),
            ).config(),
        );
        expect(
            done.headers
                .getSetCookie()
                .every((cookie) =>
                    cookie.includes("Max-Age=0"),
                ),
        ).toBe(true);
        expect(done.headers.getSetCookie()).toHaveLength(3);

        const failed = await forward(
            request(),
            upstream(
                () => new Response("{}", { status: 500 }),
            ).config(),
        );
        expect(failed.headers.getSetCookie()).toEqual([]);
    });

    it("signs out with a same-origin POST, without calling the backend", async () => {
        const { calls, config } = upstream();
        const out = await forward(
            new Request(`http://site${SIGN_OUT_PATH}`, {
                method: "POST",
                headers: sameSite,
            }),
            config(),
        );
        expect(out.status).toBe(204);
        expect(out.headers.getSetCookie()).toEqual([
            "__Host-site_token=; Max-Age=0; Path=/; SameSite=Lax; Secure; HttpOnly",
            "auth_indicator=; Max-Age=0; Path=/; SameSite=Lax; Secure",
            "site_token=; Max-Age=0; Path=/",
        ]);
        const forged = await forward(
            new Request(`http://site${SIGN_OUT_PATH}`, {
                method: "POST",
                headers: { "sec-fetch-site": "cross-site" },
            }),
            config(),
        );
        expect(forged.status).toBe(403);
        expect(calls).toEqual([]);
    });

    it("drops Secure, and with it the __Host- prefix, only when told to, for plain-http dev", async () => {
        const out = await forward(
            new Request(`http://site${SIGN_OUT_PATH}`, {
                method: "POST",
                headers: sameSite,
            }),
            upstream().config({ secureCookies: false }),
        );
        expect(
            out.headers
                .getSetCookie()
                .some((cookie) =>
                    cookie.includes("Secure"),
                ),
        ).toBe(false);
        expect(out.headers.getSetCookie()[0]).toMatch(
            /^site_token=;/,
        );
    });

    it("refuses a login answer that is not an object, or whose token could inject cookie attributes", async () => {
        for (const answer of [
            null,
            [1],
            "x",
            { token: "abc; Domain=evil.example", uid: "1" },
            { token: "" },
            { token: "no-expiry", uid: "1" },
        ]) {
            const { config } = upstream(() =>
                Response.json(answer),
            );
            const response = await forward(
                login(),
                config(),
            );
            expect([answer, response.status]).toEqual([
                answer,
                502,
            ]);
            expect(response.headers.getSetCookie()).toEqual(
                [],
            );
        }
    });
});

describe("limits", () => {
    it("refuses an oversized body before buffering it, declared or streamed", async () => {
        const { calls, config } = upstream();
        const declared = new Request(
            "http://site/bff/api/plan/char_1",
            {
                method: "POST",
                headers: {
                    ...sameSite,
                    "content-length": String(
                        MAX_BODY_BYTES + 1,
                    ),
                },
                body: "x",
            },
        );
        expect(
            (await forward(declared, config())).status,
        ).toBe(413);

        const big = new Uint8Array(64 * 1024);
        let sent = 0;
        const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
                sent += big.byteLength;
                controller.enqueue(big);
            },
        });
        const streamed = new Request(
            "http://site/bff/api/plan/char_1",
            {
                method: "POST",
                headers: sameSite,
                body: stream,
                duplex: "half",
            } as RequestInit,
        );
        expect(
            (await forward(streamed, config())).status,
        ).toBe(413);
        expect(sent).toBeLessThanOrEqual(
            MAX_BODY_BYTES + 3 * big.byteLength,
        );
        expect(calls).toEqual([]);
    });

    it("raises the cap where the route does", async () => {
        const big = POST(
            "/admin/import",
            "required",
        ).maxBody(MAX_BODY_BYTES * 8);
        const { calls, config } = upstream();
        const body = new Uint8Array(MAX_BODY_BYTES + 1);
        const response = await forward(
            new Request(
                "http://site/bff/api/admin/import",
                { method: "POST", headers: sameSite, body },
            ),
            config({ match: createMatcher([big]) }),
        );
        expect(response.status).toBe(201);
        expect(
            (calls[0]?.init.body as ArrayBuffer | undefined)
                ?.byteLength,
        ).toBe(MAX_BODY_BYTES + 1);
    });

    it("drops an upload that trickles in past the deadline", async () => {
        const { calls, config } = upstream();
        const never = new ReadableStream<Uint8Array>({
            start(controller) {
                controller.enqueue(new Uint8Array(10));
            },
        });
        const request = new Request(
            "http://site/bff/api/plan/char_1",
            {
                method: "POST",
                headers: sameSite,
                body: never,
                duplex: "half",
            } as RequestInit,
        );
        const response = await forward(
            request,
            config({ uploadTimeoutMs: 20 }),
        );
        expect(response.status).toBe(408);
        expect(calls).toEqual([]);
    });

    it("times the wait for headers only, so a long answer that started can finish", async () => {
        // like real fetch: aborting the request signal also errors a body still streaming
        const streaming = async (
            _: unknown,
            init?: RequestInit,
        ) =>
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
                                    '{"done":true}',
                                ),
                            );
                            controller.close();
                        }
                    },
                }),
                {
                    headers: {
                        "content-type": "application/json",
                    },
                },
            );
        const response = await forward(
            new Request("http://site/bff/api/plans"),
            {
                ...upstream().config({ timeoutMs: 20 }),
                fetch: streaming as typeof fetch,
            },
        );
        expect(await response.json()).toEqual({
            done: true,
        });
    });

    it("gives up on a backend that never answers and says so", async () => {
        const hung = (_: unknown, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
                init?.signal?.addEventListener(
                    "abort",
                    () => reject(init.signal?.reason),
                );
            });
        const response = await forward(
            new Request("http://site/bff/api/plans"),
            {
                ...upstream().config({ timeoutMs: 20 }),
                fetch: hung as typeof fetch,
            },
        );
        expect(response.status).toBe(504);
        expect((await response.json()).error.code).toBe(
            "TIMEOUT",
        );
    });
});

/** An unsigned JWT with these claims: the frontend reads claims, only the backend verifies. */
function jwt(claims: {
    exp?: number;
    iat?: number;
}): string {
    const part = (value: object) =>
        btoa(JSON.stringify(value))
            .replace(/=+$/, "")
            .replace(/\+/g, "-")
            .replace(/\//g, "_");
    return `${part({ alg: "HS256" })}.${part(claims)}.sig`;
}

const NOW = Date.parse("2027-01-10T00:00:00Z");
const DAY_S = 24 * 60 * 60;
const nowS = NOW / 1000;
const LAUNCH_PLUS_21 = Date.parse("2027-01-28T00:00:00Z");

describe("sessionUpkeep", () => {
    const page = (init?: ResponseInit) =>
        new Response("<html>", {
            headers: {
                "content-type": "text/html",
                vary: "accept-encoding",
            },
            ...init,
        });
    const visit = (
        cookie: string,
        response = page(),
        until: number | null = LAUNCH_PLUS_21,
    ) =>
        sessionUpkeep(
            new Request("http://site/", {
                headers: { cookie },
            }),
            response,
            true,
            until,
            NOW,
        );
    const live = jwt({
        iat: nowS - DAY_S,
        exp: nowS + 2 * DAY_S,
    });
    const v3 = jwt({
        iat: nowS - 5 * DAY_S,
        exp: nowS + 2 * DAY_S,
    });
    const cleared = [
        "__Host-site_token=; Max-Age=0; Path=/; SameSite=Lax; Secure; HttpOnly",
        "auth_indicator=; Max-Age=0; Path=/; SameSite=Lax; Secure",
        "site_token=; Max-Age=0; Path=/",
    ];

    it("makes a signed-in visitor's page private, whatever the render fetched later", async () => {
        const out = visit(
            `__Host-site_token=${live}; auth_indicator=1`,
        );
        expect(out.headers.get("cache-control")).toBe(
            "private, no-store",
        );
        expect(out.headers.get("vary")).toBe(
            "accept-encoding, cookie",
        );
        expect(out.headers.getSetCookie()).toEqual([]);
        expect(await out.text()).toBe("<html>");
    });

    it("leaves an anonymous page untouched", () => {
        const response = page();
        for (const cookie of [
            "",
            "xsite_token=t",
            "mtl_sid=abc",
        ])
            expect(visit(cookie, response)).toBe(response);
    });

    it("carries a v3 session over for exactly as long as its token lives", () => {
        const out = visit(
            `site_token=${v3}; auth_indicator=1`,
        );
        expect(out.headers.get("cache-control")).toBe(
            "private, no-store",
        );
        expect(out.headers.getSetCookie()).toEqual([
            `__Host-site_token=${v3}; Max-Age=${2 * DAY_S}; Path=/; SameSite=Lax; Secure; HttpOnly`,
            `auth_indicator=1; Max-Age=${2 * DAY_S}; Path=/; SameSite=Lax; Secure`,
            "site_token=; Max-Age=0; Path=/",
        ]);
    });

    it("refuses a v3-named token minted after launch, which a sibling subdomain could have planted", () => {
        const planted = jwt({
            iat: nowS - 60,
            exp: nowS + 7 * DAY_S,
        });
        const out = visit(
            `site_token=${planted}; auth_indicator=1`,
        );
        expect(out.headers.get("cache-control")).toBeNull();
        expect(out.headers.getSetCookie()).toEqual(cleared);
    });

    it("stops honouring v3 cookies when the window closes, or when there is none", () => {
        for (const until of [NOW, null]) {
            const out = visit(
                `site_token=${v3}; auth_indicator=1`,
                page(),
                until,
            );
            expect(
                out.headers.get("cache-control"),
            ).toBeNull();
            expect(out.headers.getSetCookie()).toEqual(
                cleared,
            );
        }
    });

    it("puts the issue-date cutoff at launch, so a launch-day token cannot be planted", () => {
        const launch = LAUNCH_PLUS_21 - 21 * DAY_S * 1000;
        const before = jwt({
            iat: launch / 1000 - 60,
            exp: nowS + DAY_S,
        });
        const onLaunch = jwt({
            iat: launch / 1000 + 60,
            exp: nowS + DAY_S,
        });
        expect(
            visit(`site_token=${before}`).headers.get(
                "cache-control",
            ),
        ).toBe("private, no-store");
        expect(
            visit(`site_token=${onLaunch}`).headers.get(
                "cache-control",
            ),
        ).toBeNull();
    });

    it("stops on the cutoff date even for a token old enough to pass the issue-date check", () => {
        const old = jwt({
            iat: nowS - 22 * DAY_S,
            exp: nowS + DAY_S,
        });
        expect(
            visit(
                `site_token=${old}`,
                page(),
                NOW + 1000,
            ).headers.get("cache-control"),
        ).toBe("private, no-store");
        expect(
            visit(
                `site_token=${old}`,
                page(),
                NOW,
            ).headers.get("cache-control"),
        ).toBeNull();
    });

    it("clears a token past its own expiry, or that is not a token, instead of failing every call", () => {
        for (const token of [
            jwt({ iat: nowS - 8 * DAY_S, exp: nowS - 1 }),
            "not;a token",
            '"quoted"',
        ]) {
            const out = visit(
                `__Host-site_token=${token}; auth_indicator=1`,
            );
            expect(
                out.headers.get("cache-control"),
            ).toBeNull();
            expect(out.headers.getSetCookie()).toEqual(
                cleared,
            );
        }
    });

    it("expires an indicator with no session behind it, stale or planted", () => {
        expect(
            visit(
                "auth_indicator=1",
            ).headers.getSetCookie(),
        ).toEqual(cleared);
    });

    it("retires a leftover v3 cookie next to a current session", () => {
        expect(
            visit(
                `__Host-site_token=${live}; site_token=old`,
            ).headers.getSetCookie(),
        ).toEqual(["site_token=; Max-Age=0; Path=/"]);
    });

    it("leaves a response that sets the session itself alone", () => {
        const login = page({
            headers: {
                "set-cookie":
                    "__Host-site_token=new; Path=/",
            },
        });
        const out = visit(
            `site_token=${v3}; auth_indicator=1`,
            login,
        );
        expect(out.headers.getSetCookie()).toEqual([
            "__Host-site_token=new; Path=/",
        ]);
    });
});

describe("a refused token", () => {
    function backend(verify: number | "hang") {
        const calls: string[] = [];
        const verifyHeaders: Headers[] = [];
        const fetch = async (
            url: string | URL | Request,
            init: RequestInit = {},
        ) => {
            calls.push(String(url));
            if (String(url).endsWith("/api/auth/verify")) {
                verifyHeaders.push(
                    new Headers(init.headers),
                );
                if (verify === "hang")
                    throw new DOMException(
                        "slow",
                        "TimeoutError",
                    );
                return new Response("{}", {
                    status: verify,
                });
            }
            return Response.json(
                {
                    error: {
                        code: "UNAUTHORIZED",
                        message: "no",
                    },
                },
                { status: 401 },
            );
        };
        return {
            calls,
            verifyHeaders,
            config: {
                ...upstream().config(),
                fetch: fetch as typeof globalThis.fetch,
            },
        };
    }

    it("ends the session once /auth/verify confirms the token is dead, and says so", async () => {
        const { calls, config } = backend(401);
        const response = await forward(
            new Request("http://site/bff/api/plans"),
            config,
        );
        expect(response.status).toBe(401);
        expect(
            response.headers.get(SESSION_ENDED_HEADER),
        ).toBe("1");
        expect(
            response.headers.getSetCookie(),
        ).toHaveLength(3);
        expect(calls).toEqual([
            "http://backend:3060/api/plans",
            "http://backend:3060/api/auth/verify",
        ]);
    });

    it("checks as the visitor, so the check lands in their own rate-limit bucket", async () => {
        const { verifyHeaders, config } = backend(401);
        await forward(
            new Request("http://site/bff/api/plans"),
            config,
        );
        expect(
            verifyHeaders[0]?.get("x-forwarded-for"),
        ).toBe("203.0.113.9");
        expect(verifyHeaders[0]?.get("authorization")).toBe(
            "Bearer secret",
        );
    });

    it("never checks, nor ends anything, for a visitor who sent no token", async () => {
        const { calls, config } = backend(401);
        const response = await forward(
            new Request("http://site/bff/api/plans"),
            { ...config, token: undefined },
        );
        expect(
            response.headers.get(SESSION_ENDED_HEADER),
        ).toBeNull();
        expect(response.headers.getSetCookie()).toEqual([]);
        expect(calls).toHaveLength(1);
    });

    it("keeps the session when the check itself fails: rate-limited, broken or slow", async () => {
        for (const verify of [429, 500, "hang"] as const) {
            const { config } = backend(verify);
            const response = await forward(
                new Request("http://site/bff/api/plans"),
                config,
            );
            expect([
                verify,
                response.headers.get(SESSION_ENDED_HEADER),
            ]).toEqual([verify, null]);
            expect(response.headers.getSetCookie()).toEqual(
                [],
            );
        }
    });

    it("keeps the session when the 401 came from somewhere else, a game server's refusal", async () => {
        const { config } = backend(200);
        const response = await forward(
            new Request("http://site/bff/api/plans"),
            config,
        );
        expect(response.status).toBe(401);
        expect(
            response.headers.get(SESSION_ENDED_HEADER),
        ).toBeNull();
        expect(response.headers.getSetCookie()).toEqual([]);
    });

    it("takes /auth/verify's own 401 at its word", async () => {
        const { calls, config } = backend(401);
        const matchVerify = createMatcher([
            GET("/auth/verify", "required"),
        ]);
        const response = await forward(
            new Request("http://site/bff/api/auth/verify"),
            {
                ...config,
                match: matchVerify,
            },
        );
        expect(
            response.headers.get(SESSION_ENDED_HEADER),
        ).toBe("1");
        expect(calls).toHaveLength(1);
    });

    it("sets a login cookie to expire with its token", async () => {
        const token = jwt({
            iat: Math.floor(Date.now() / 1000),
            exp: Math.floor(Date.now() / 1000) + 3600,
        });
        const { config } = upstream(() =>
            Response.json({ token, uid: "1" }),
        );
        const response = await forward(
            new Request("http://site/bff/api/login", {
                method: "POST",
                headers: sameSite,
                body: "{}",
            }),
            config(),
        );
        expect(response.headers.getSetCookie()[0]).toMatch(
            /Max-Age=(3599|3600);/,
        );
    });
});

describe("budgets", () => {
    it("waits for an upload in proportion to the route's limit", () => {
        expect(uploadDeadlineMs()).toBe(16_000);
        expect(uploadDeadlineMs(16 * 1024 * 1024)).toBe(
            128_000,
        );
        expect(uploadDeadlineMs(1)).toBe(15_000);
    });

    it("gives the browser more time than the BFF can legitimately take", () => {
        expect(
            bffCallBudgetMs("GET", undefined),
        ).toBeGreaterThan(35_000);
        expect(
            bffCallBudgetMs("POST", undefined),
        ).toBeGreaterThan(uploadDeadlineMs() + 35_000);
        expect(
            bffCallBudgetMs("POST", 16 * 1024 * 1024),
        ).toBeGreaterThan(128_000 + 35_000);
    });

    it("does not let a visitor who leaves cut a write off in the backend; a read may stop", async () => {
        const seen: (AbortSignal | undefined)[] = [];
        const fetch = async (
            _: unknown,
            init?: RequestInit,
        ) => {
            seen.push(init?.signal ?? undefined);
            return Response.json({});
        };
        const leaving = new AbortController();
        const base = {
            ...upstream().config(),
            fetch: fetch as typeof globalThis.fetch,
        };
        await forward(
            new Request("http://site/bff/api/plan/char_1", {
                method: "POST",
                headers: sameSite,
                signal: leaving.signal,
            }),
            base,
        );
        await forward(
            new Request("http://site/bff/api/plans", {
                signal: leaving.signal,
            }),
            base,
        );
        leaving.abort();
        expect(seen[0]?.aborted).toBe(false);
        expect(seen[1]?.aborted).toBe(true);
    });
});

describe("sameOrigin", () => {
    it("trusts Sec-Fetch-Site over Origin", () => {
        const request = new Request("http://site/x", {
            headers: {
                "sec-fetch-site": "cross-site",
                origin: "http://site",
            },
        });
        expect(sameOrigin(request)).toBe(false);
    });
});

describe("createMatcher", () => {
    it("ranks a static segment over a placeholder, as axum does", () => {
        expect(match("POST", "/api/plan/group")?.path).toBe(
            "/plan/group",
        );
        expect(
            match("POST", "/api/plan/char_002")?.path,
        ).toBe("/plan/{operator_id}");
    });

    it("strips a server prefix from every path first, as the backend's split_server does", () => {
        expect(
            match("GET", "/api/cn/operators/char_1")?.path,
        ).toBe("/operators/{id}");
        expect(
            match("GET", "/api/Bilibili/plans")?.path,
        ).toBe("/plans");
        expect(match("GET", "/api/cn")).toBeNull();
    });

    it("matches the method too", () => {
        expect(match("GET", "/api/plan/group")).toBeNull();
    });

    it("resolves every declared endpoint of the real table to itself", () => {
        const all = Object.values(endpoints).flatMap(
            (module) => Object.values(module),
        );
        const real = createMatcher(all);
        const fill = (path: string) =>
            path.replace(
                /\{\*?(\w+)\}/g,
                (_, name: string) => `x-${name}`,
            );
        const wrong = all.filter(
            (endpoint) =>
                real(
                    endpoint.method,
                    `/api${fill(endpoint.path)}`,
                ) !== endpoint,
        );
        expect(
            wrong.map(
                (endpoint) =>
                    `${endpoint.method} ${endpoint.path}`,
            ),
        ).toEqual([]);
    });
});

describe("clientIpFrom", () => {
    it("takes the entry the nearest trusted proxy added, not the spoofable leftmost one", () => {
        expect(
            clientIpFrom(
                "6.6.6.6, 203.0.113.9",
                "127.0.0.1",
                1,
            ),
        ).toBe("203.0.113.9");
        expect(
            clientIpFrom(
                "6.6.6.6, 203.0.113.9, 10.0.0.2",
                "127.0.0.1",
                2,
            ),
        ).toBe("203.0.113.9");
    });

    it("falls back to the peer when the entry is not an address, as the backend would", () => {
        expect(
            clientIpFrom("junk", "198.51.100.4", 1),
        ).toBe("198.51.100.4");
        expect(
            clientIpFrom("999.1.1.1", "198.51.100.4", 1),
        ).toBe("198.51.100.4");
        expect(
            clientIpFrom("2001:db8::1", "198.51.100.4", 1),
        ).toBe("2001:db8::1");
        expect(
            clientIpFrom("[::1]", "198.51.100.4", 1),
        ).toBe("198.51.100.4");
    });

    it("falls back to the peer with no proxy or no header", () => {
        expect(
            clientIpFrom("6.6.6.6", "198.51.100.4", 0),
        ).toBe("198.51.100.4");
        expect(clientIpFrom(null, "198.51.100.4", 1)).toBe(
            "198.51.100.4",
        );
        expect(
            clientIpFrom("1.1.1.1", "198.51.100.4", 3),
        ).toBe("198.51.100.4");
    });
});

describe("signedInFromCookieHeader", () => {
    it("reads the indicator cookie exactly", () => {
        expect(
            signedInFromCookieHeader(
                "a=1; auth_indicator=1",
            ),
        ).toBe(true);
        expect(
            signedInFromCookieHeader("auth_indicator=0"),
        ).toBe(false);
        expect(
            signedInFromCookieHeader("xauth_indicator=1"),
        ).toBe(false);
        expect(signedInFromCookieHeader("")).toBe(false);
    });
});

describe("resolveTarget", () => {
    const pub = GET("/operators");
    const maybe = GET("/user/{id}", "optional");
    const mine = GET("/user/me", "required");
    const server = {
        side: "server",
        backendURL: "http://internal:3060",
        token: "t",
        clientIp: "203.0.113.9",
    } as const;

    it("server side calls the backend directly, gives a token only where the endpoint takes one, and names the visitor", () => {
        expect(resolveTarget(pub, server)).toMatchObject({
            base: "http://internal:3060",
            token: null,
        });
        expect(resolveTarget(maybe, server)).toMatchObject({
            token: "t",
        });
        expect(resolveTarget(mine, server)).toMatchObject({
            token: "t",
            timeoutMs: SERVER_TIMEOUT_MS,
        });
        const headers = new Headers(
            resolveTarget(pub, server).headers,
        );
        expect(headers.get("accept-encoding")).toBe(
            "identity",
        );
        expect(headers.get("x-forwarded-for")).toBe(
            "203.0.113.9",
        );
        expect(
            new Headers(
                resolveTarget(pub, {
                    ...server,
                    clientIp: undefined,
                }).headers,
            ).has("x-forwarded-for"),
        ).toBe(false);
    });

    it("sends session routes through the BFF, and never from a server render", () => {
        const login = POST("/login").startsSession<{
            token: string;
        }>();
        expect(
            resolveTarget(login, {
                side: "browser",
                publicURL: "https://api",
                signedIn: false,
            }).base,
        ).toBe("/bff");
        expect(() => resolveTarget(login, server)).toThrow(
            /browser/,
        );
    });

    it("browser side goes through the BFF only when the session matters", () => {
        const out = {
            side: "browser",
            publicURL: "https://api.myrtle.moe",
            signedIn: false,
        } as const;
        const signedIn = { ...out, signedIn: true };
        expect(resolveTarget(pub, signedIn).base).toBe(
            "https://api.myrtle.moe",
        );
        expect(resolveTarget(maybe, out).base).toBe(
            "https://api.myrtle.moe",
        );
        expect(resolveTarget(maybe, signedIn).base).toBe(
            "/bff",
        );
        expect(resolveTarget(mine, out).base).toBe("/bff");
        expect(
            resolveTarget(mine, signedIn).token,
        ).toBeUndefined();
        expect(resolveTarget(mine, out).timeoutMs).toBe(
            bffCallBudgetMs("GET", undefined),
        );
        expect(
            resolveTarget(pub, out).timeoutMs,
        ).toBeUndefined();
    });
});
