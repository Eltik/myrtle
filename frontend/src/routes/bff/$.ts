import { createFileRoute } from "@tanstack/react-router";
import {
    endpoints,
    secureCookies,
    serverBackendURL,
    sessionToken,
    visitorIp,
} from "#/api";
import { forward } from "#/api/bff";
import type { AnyEndpoint } from "#/api/core/endpoint";
import { createMatcher } from "#/api/match";

const match = createMatcher(
    Object.values(endpoints).flatMap((module) =>
        Object.values(
            module as Record<string, AnyEndpoint>,
        ),
    ),
);

const handle = ({ request }: { request: Request }) =>
    forward(request, {
        backendURL: serverBackendURL(),
        token: sessionToken(),
        clientIp: visitorIp(),
        match,
        secureCookies: secureCookies(),
    });

export const Route = createFileRoute("/bff/$")({
    server: {
        handlers: {
            GET: handle,
            POST: handle,
            PUT: handle,
            PATCH: handle,
            DELETE: handle,
        },
    },
});
