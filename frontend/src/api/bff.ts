import type { AnyEndpoint } from "./core/endpoint";

export const BFF_BASE = "/bff";
export const SIGN_OUT_PATH = `${BFF_BASE}/session/end`;

export function tokenCookie(secure: boolean): string {
    return secure ? "__Host-site_token" : "site_token";
}

export const SIGNED_IN_COOKIE = "auth_indicator";

const VIEW_SESSION_COOKIE = "mtl_sid";
const SESSION_MAX_AGE_S = 60 * 60 * 24 * 20;

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const BFF_TIMEOUT_MS = 35_000;

const MIN_UPLOAD_BYTES_PER_S = 128 * 1024;
const MIN_UPLOAD_WINDOW_MS = 15_000;

export function uploadDeadlineMs(
    limit: number = MAX_BODY_BYTES,
): number {
    return Math.max(
        MIN_UPLOAD_WINDOW_MS,
        Math.ceil((limit / MIN_UPLOAD_BYTES_PER_S) * 1000),
    );
}

export function bffCallBudgetMs(
    method: string,
    limit: number | undefined,
): number {
    const upload =
        method === "GET" || method === "HEAD"
            ? 0
            : uploadDeadlineMs(limit);
    return upload + BFF_TIMEOUT_MS + 5_000;
}

export const SESSION_ENDED_HEADER = "x-session-ended";
export const LEGACY_TOKEN_COOKIE = "site_token";

const TOKEN_SHAPE = /^[A-Za-z0-9._~+/=-]+$/;

const FORWARDED_REQUEST = [
    "accept",
    "accept-language",
    "content-type",
    "if-none-match",
    "if-modified-since",
    "x-session-id",
];
const FORWARDED_RESPONSE = [
    "content-type",
    "etag",
    "last-modified",
    "retry-after",
    "vary",
];

export interface IForwardConfig {
    backendURL: string;
    token: string | undefined;
    clientIp: string | undefined;
    match: (
        method: string,
        apiPath: string,
    ) => AnyEndpoint | null;
    secureCookies: boolean;
    timeoutMs?: number;
    uploadTimeoutMs?: number;
    fetch?: typeof fetch;
}

function envelope(
    status: number,
    code: string,
    message: string,
    headers?: Headers,
): Response {
    const out = headers ?? new Headers();
    out.set("cache-control", "private, no-store");

    return Response.json(
        { error: { code, message } },
        { status, headers: out },
    );
}

export function sameOrigin(request: Request): boolean {
    const site = request.headers.get("sec-fetch-site");
    if (site !== null) return site === "same-origin";

    const origin = request.headers.get("origin");
    if (origin === null) return false;

    try {
        return (
            new URL(origin).host ===
            (request.headers.get("host") ??
                new URL(request.url).host)
        );
    } catch {
        return false;
    }
}

function viewSessionCookie(
    cookie: string | null,
): string | null {
    const entry = cookie
        ?.split(";")
        .map((part) => part.trim())
        .find((part) =>
            part.startsWith(`${VIEW_SESSION_COOKIE}=`),
        );
    return entry ?? null;
}

interface IClaims {
    exp?: number;
    iat?: number;
}

function claimsOf(token: string): IClaims {
    try {
        const payload = token.split(".")[1];
        if (!payload) return {};

        const json = JSON.parse(
            atob(
                payload
                    .replace(/-/g, "+")
                    .replace(/_/g, "/"),
            ),
        ) as unknown;
        return typeof json === "object" && json !== null
            ? (json as IClaims)
            : {};
    } catch {
        return {};
    }
}

function cookieLifetime(
    token: string,
    now: number,
): number {
    const { exp } = claimsOf(token);
    return typeof exp === "number"
        ? Math.min(
              SESSION_MAX_AGE_S,
              Math.floor(exp - now / 1000),
          )
        : 0;
}

function usable(
    token: string | undefined,
    now: number,
): token is string {
    return (
        token !== undefined &&
        TOKEN_SHAPE.test(token) &&
        cookieLifetime(token, now) > 0
    );
}

function sessionCookies(
    token: string | null,
    secure: boolean,
    now = Date.now(),
): string[] {
    const attributes = `Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;
    const age =
        token === null
            ? "Max-Age=0"
            : `Max-Age=${cookieLifetime(token, now)}`;
    return [
        `${tokenCookie(secure)}=${token ?? ""}; ${age}; ${attributes}; HttpOnly`,
        `${SIGNED_IN_COOKIE}=${token === null ? "" : "1"}; ${age}; ${attributes}`,
        ...(secure
            ? [`${LEGACY_TOKEN_COOKIE}=; Max-Age=0; Path=/`]
            : []),
    ];
}

class UploadFailed {
    constructor(
        readonly reason: "too-large" | "too-slow",
    ) {}
}

async function readCapped(
    request: Request,
    limit: number,
    timeoutMs: number,
): Promise<ArrayBuffer> {
    const declared = Number(
        request.headers.get("content-length") ?? 0,
    );
    if (declared > limit)
        throw new UploadFailed("too-large");
    if (!request.body) return new ArrayBuffer(0);

    const reader = request.body.getReader();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(
            () => reject(new UploadFailed("too-slow")),
            timeoutMs,
        );
    });

    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for (;;) {
            const { done, value } = await Promise.race([
                reader.read(),
                late,
            ]);
            if (done) break;

            size += value.byteLength;
            if (size > limit) {
                throw new UploadFailed("too-large");
            }
            chunks.push(value);
        }
    } catch (error) {
        void reader.cancel().catch(() => {});
        throw error;
    } finally {
        clearTimeout(timer);
    }

    const body = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
        body.set(chunk, at);
        at += chunk.byteLength;
    }
    return body.buffer;
}

export async function forward(
    request: Request,
    config: IForwardConfig,
): Promise<Response> {
    const url = new URL(request.url);
    const reads =
        request.method === "GET" ||
        request.method === "HEAD";

    if (url.pathname === SIGN_OUT_PATH) {
        if (request.method !== "POST") {
            return envelope(
                404,
                "NOT_FOUND",
                "sign out with POST",
            );
        }
        if (!sameOrigin(request)) {
            return envelope(
                403,
                "FORBIDDEN",
                "cross-site request refused",
            );
        }

        const headers = new Headers();
        for (const cookie of sessionCookies(
            null,
            config.secureCookies,
        )) {
            headers.append("set-cookie", cookie);
        }
        headers.set("cache-control", "private, no-store");

        return new Response(null, { status: 204, headers });
    }

    const apiPath = url.pathname.slice(BFF_BASE.length);
    const endpoint = config.match(request.method, apiPath);
    if (
        !endpoint ||
        (endpoint.auth === "none" &&
            endpoint.session !== "start")
    ) {
        return envelope(
            404,
            "NOT_FOUND",
            "not a session route",
        );
    }

    if (!reads && !sameOrigin(request)) {
        return envelope(
            403,
            "FORBIDDEN",
            "cross-site request refused",
        );
    }

    const headers = new Headers();
    for (const name of FORWARDED_REQUEST) {
        const value = request.headers.get(name);
        if (value !== null) headers.set(name, value);
    }
    const viewSession = viewSessionCookie(
        request.headers.get("cookie"),
    );
    if (viewSession) headers.set("cookie", viewSession);
    if (config.token && endpoint.auth !== "none") {
        headers.set(
            "authorization",
            `Bearer ${config.token}`,
        );
    }
    if (config.clientIp) {
        headers.set("x-forwarded-for", config.clientIp);
    }

    let body: ArrayBuffer | null = null;
    if (!reads) {
        const limit = endpoint.bodyLimit ?? MAX_BODY_BYTES;
        try {
            body = await readCapped(
                request,
                limit,
                config.uploadTimeoutMs ??
                    uploadDeadlineMs(limit),
            );
        } catch (error) {
            if (
                error instanceof UploadFailed &&
                error.reason === "too-large"
            ) {
                return envelope(
                    413,
                    "BAD_REQUEST",
                    `request body over ${limit} bytes`,
                );
            }
            if (error instanceof UploadFailed)
                return envelope(
                    408,
                    "TIMEOUT",
                    "the request body arrived too slowly",
                );
            return envelope(
                400,
                "BAD_REQUEST",
                "the request body could not be read",
            );
        }
    }

    const deadline = new AbortController();
    const timer = setTimeout(
        () =>
            deadline.abort(
                new DOMException(
                    "no answer",
                    "TimeoutError",
                ),
            ),
        config.timeoutMs ?? BFF_TIMEOUT_MS,
    );
    let upstream: Response;
    try {
        upstream = await (config.fetch ?? fetch)(
            `${config.backendURL}${apiPath}${url.search}`,
            {
                method: request.method,
                headers,
                body,
                signal: reads
                    ? AbortSignal.any([
                          request.signal,
                          deadline.signal,
                      ])
                    : deadline.signal,
            },
        );
    } catch (error) {
        return deadline.signal.aborted ||
            (error instanceof DOMException &&
                error.name === "TimeoutError")
            ? envelope(
                  504,
                  "TIMEOUT",
                  "the backend did not answer in time",
              )
            : envelope(
                  503,
                  "SERVICE_UNAVAILABLE",
                  "the backend is unreachable",
              );
    } finally {
        clearTimeout(timer);
    }

    const out = new Headers();
    for (const name of FORWARDED_RESPONSE) {
        const value = upstream.headers.get(name);
        if (value !== null) out.set(name, value);
    }
    out.set("cache-control", "private, no-store");

    if (upstream.ok && endpoint.session === "start") {
        let answer: unknown;
        try {
            answer = await upstream.json();
        } catch {
            return envelope(
                502,
                "INTERNAL_ERROR",
                "the backend's login answer was not JSON",
                out,
            );
        }
        if (
            typeof answer !== "object" ||
            answer === null ||
            Array.isArray(answer)
        ) {
            return envelope(
                502,
                "INTERNAL_ERROR",
                "the backend's login answer was not an object",
                out,
            );
        }
        const { token, ...rest } = answer as Record<
            string,
            unknown
        >;
        if (
            typeof token !== "string" ||
            !usable(token, Date.now())
        ) {
            return envelope(
                502,
                "INTERNAL_ERROR",
                "the backend's login answer had no token",
                out,
            );
        }
        for (const cookie of sessionCookies(
            token,
            config.secureCookies,
        )) {
            out.append("set-cookie", cookie);
        }
        out.set("content-type", "application/json");
        return new Response(JSON.stringify(rest), {
            status: upstream.status,
            headers: out,
        });
    }
    if (
        upstream.status === 401 &&
        config.token &&
        endpoint.auth !== "none" &&
        (await tokenDead(config, apiPath))
    ) {
        for (const cookie of sessionCookies(
            null,
            config.secureCookies,
        ))
            out.append("set-cookie", cookie);
        out.set(SESSION_ENDED_HEADER, "1");
    }
    if (upstream.ok && endpoint.session === "end") {
        for (const cookie of sessionCookies(
            null,
            config.secureCookies,
        )) {
            out.append("set-cookie", cookie);
        }
    }
    return new Response(upstream.body, {
        status: upstream.status,
        headers: out,
    });
}

function cookieValue(
    header: string,
    name: string,
): string | undefined {
    for (const part of header.split(";")) {
        const at = part.indexOf("=");
        if (
            at !== -1 &&
            part.slice(0, at).trim() === name
        ) {
            return part.slice(at + 1).trim();
        }
    }
    return undefined;
}

const LEGACY_WINDOW_MS = 21 * 24 * 60 * 60 * 1000;

function legacyAccepted(
    token: string,
    legacyUntil: number | null,
    now: number,
): boolean {
    if (legacyUntil === null || now >= legacyUntil) {
        return false;
    }
    const { iat } = claimsOf(token);
    return (
        typeof iat === "number" &&
        iat * 1000 < legacyUntil - LEGACY_WINDOW_MS
    );
}

export function tokenFromCookieHeader(
    header: string,
    secure: boolean,
    legacyUntil: number | null,
    now = Date.now(),
): string | undefined {
    const token = cookieValue(header, tokenCookie(secure));
    if (token) {
        return usable(token, now) ? token : undefined;
    }
    if (!secure) return undefined;
    const legacy = cookieValue(header, LEGACY_TOKEN_COOKIE);

    return usable(legacy, now) &&
        legacyAccepted(legacy, legacyUntil, now)
        ? legacy
        : undefined;
}

export function sessionUpkeep(
    request: Request,
    response: Response,
    secure: boolean,
    legacyUntil: number | null,
    now = Date.now(),
): Response {
    const cookie = request.headers.get("cookie") ?? "";
    const token = tokenFromCookieHeader(
        cookie,
        secure,
        legacyUntil,
        now,
    );
    const current = cookieValue(
        cookie,
        tokenCookie(secure),
    );
    const setsSession = response.headers
        .getSetCookie()
        .some((line) =>
            line.startsWith(`${tokenCookie(secure)}=`),
        );
    const extra: string[] = [];
    if (!setsSession) {
        if (token && token !== current) {
            extra.push(
                ...sessionCookies(token, secure, now),
            );
        } else if (
            !token &&
            (current !== undefined ||
                cookieValue(cookie, SIGNED_IN_COOKIE) !==
                    undefined)
        ) {
            extra.push(
                ...sessionCookies(null, secure, now),
            );
        } else if (
            secure &&
            cookieValue(cookie, LEGACY_TOKEN_COOKIE) !==
                undefined
        ) {
            extra.push(
                `${LEGACY_TOKEN_COOKIE}=; Max-Age=0; Path=/`,
            );
        }
    }
    if (!token && extra.length === 0) return response;
    const headers = new Headers(response.headers);
    if (token) {
        headers.set("cache-control", "private, no-store");
        headers.append("vary", "cookie");
    }
    for (const line of extra) {
        headers.append("set-cookie", line);
    }
    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

const VERIFY_PATH = "/api/auth/verify";

async function tokenDead(
    config: IForwardConfig,
    apiPath: string,
): Promise<boolean> {
    if (apiPath === VERIFY_PATH) return true;
    try {
        const check = await (config.fetch ?? fetch)(
            `${config.backendURL}${VERIFY_PATH}`,
            {
                headers: {
                    authorization: `Bearer ${config.token}`,
                    ...(config.clientIp
                        ? {
                              "x-forwarded-for":
                                  config.clientIp,
                          }
                        : {}),
                },
                signal: AbortSignal.timeout(5_000),
            },
        );
        await check.body?.cancel();
        return check.status === 401;
    } catch {
        return false;
    }
}

export function signedInFromCookieHeader(
    cookie: string,
): boolean {
    return cookie
        .split(";")
        .some(
            (part) =>
                part.trim() === `${SIGNED_IN_COOKIE}=1`,
        );
}

const IPV4 =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

function isIp(text: string): boolean {
    if (IPV4.test(text)) return true;
    if (!text.includes(":") || /[^0-9a-fA-F:.]/.test(text))
        return false;
    try {
        new URL(`http://[${text}]/`);
        return true;
    } catch {
        return false;
    }
}

export function clientIpFrom(
    forwardedFor: string | null | undefined,
    peer: string | undefined,
    hops: number,
) {
    if (hops > 0 && forwardedFor) {
        const entry = forwardedFor
            .split(",")
            .reverse()
            [hops - 1]?.trim();
        if (entry && isIp(entry)) return entry;
    }
    return peer;
}
