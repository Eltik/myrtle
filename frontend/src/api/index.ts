import {
    createIsomorphicFn,
    createServerOnlyFn,
} from "@tanstack/react-start";
import {
    getRequestHeader,
    getRequestIP,
} from "@tanstack/react-start/server";
import {
    clientIpFrom,
    SIGNED_IN_COOKIE,
    signedInFromCookieHeader,
    tokenCookie,
    tokenFromCookieHeader,
} from "./bff";
import { createClient } from "./core/client";
import type { AnyEndpoint } from "./core/endpoint";
import { createQueries } from "./core/query";
import { SESSION_ENDED, sessionEvents } from "./session";
import { resolveTarget } from "./target";

const DEV_BACKEND = "http://localhost:3060";

export function serverBackendURL(): string {
    const url = process.env.BACKEND_URL;
    if (url) return url;
    if (import.meta.env.DEV) return DEV_BACKEND;
    throw new Error(
        "BACKEND_URL is not set: point it at the backend's internal address",
    );
}

export const secureCookies = (): boolean =>
    !import.meta.env.DEV;

export const legacySessionUntil = (): number | null => {
    const until = Date.parse(
        process.env.MIGRATE_V3_SESSION_UNTIL ?? "",
    );
    return Number.isNaN(until) ? null : until;
};

export const sessionToken = createServerOnlyFn(
    (): string | undefined =>
        tokenFromCookieHeader(
            getRequestHeader("cookie") ?? "",
            secureCookies(),
            legacySessionUntil(),
        ),
);

export function publicBackendURL(): string {
    return import.meta.env.VITE_BACKEND_URL ?? "";
}

function trustedProxyHops(): number {
    const hops = Number(
        process.env.TRUSTED_PROXY_HOPS ?? 1,
    );
    return Number.isInteger(hops) && hops >= 0 ? hops : 1;
}

export const visitorIp = createServerOnlyFn(
    (): string | undefined =>
        clientIpFrom(
            getRequestHeader("x-forwarded-for"),
            getRequestIP(),
            trustedProxyHops(),
        ),
);

const target = createIsomorphicFn()
    .server((endpoint: AnyEndpoint) =>
        resolveTarget(endpoint, {
            side: "server",
            backendURL: serverBackendURL(),
            token: sessionToken(),
            clientIp: visitorIp(),
        }),
    )
    .client((endpoint: AnyEndpoint) =>
        resolveTarget(endpoint, {
            side: "browser",
            publicURL: publicBackendURL(),
            signedIn: signedInFromCookieHeader(
                document.cookie,
            ),
        }),
    );

export const client = createClient({
    target,
    publicBase: publicBackendURL,
    contract: import.meta.env.DEV ? "throw" : "report",
    onContractViolation: (error) => console.error(error),
    onSessionEnded: () =>
        sessionEvents.dispatchEvent(
            new Event(SESSION_ENDED),
        ),
});

export const api = createQueries(client);

export { forward, sessionUpkeep } from "./bff";
export type {
    CallArgs,
    IAPIClient,
    IRequestOptions,
} from "./core/client";
export type {
    AnyEndpoint,
    Auth,
    IEndpoint,
    InputOf,
    ResponseOf,
    Untyped,
} from "./core/endpoint";
export {
    APIError,
    type APIErrorCode,
    type ClientError,
    ContractError,
    type IFieldError,
    isAPIError,
    TransportError,
} from "./core/errors";
export {
    invalidate,
    keyOf,
    onSessionChange,
    retryPolicy,
    sessionChanged,
    shouldRetry,
} from "./core/query";
export {
    parseServer,
    SERVERS,
    type Server,
} from "./core/server";
export * as endpoints from "./endpoints";
export { createMatcher } from "./match";
export {
    signOut,
    syncSessionAcrossTabs,
} from "./session";
export { SIGNED_IN_COOKIE, tokenCookie };
