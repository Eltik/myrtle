import {
    createMiddleware,
    createStart,
} from "@tanstack/react-start";
import { legacySessionUntil, secureCookies } from "#/api";
import { sessionUpkeep } from "#/api/bff";

export const sessionMiddleware = createMiddleware().server(
    async ({ request, next }) => {
        const result = await next();
        return {
            ...result,
            response: sessionUpkeep(
                request,
                result.response,
                secureCookies(),
                legacySessionUntil(),
            ),
        };
    },
);

export const startInstance = createStart(() => ({
    requestMiddleware: [sessionMiddleware],
}));
