import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { sessionMiddleware, startInstance } from "#/start";
import {
    onSessionChange,
    sessionChanged,
} from "./core/query";
import {
    SESSION_CHANNEL,
    SESSION_ENDED,
    sessionEvents,
    signOut,
    syncSessionAcrossTabs,
} from "./session";

/** Two tabs' channels, wired to each other the way BroadcastChannel wires same-origin tabs. */
function channelPair() {
    const posted: string[] = [];
    type End = {
        postMessage(m: unknown): void;
        onmessage: ((e: MessageEvent) => unknown) | null;
        close(): void;
    };
    const ends: End[] = [];
    const open = (name: string) => {
        posted.push(name);
        const end: End = {
            onmessage: null,
            postMessage: (message) => {
                for (const other of ends)
                    if (other !== end)
                        void other.onmessage?.({
                            data: message,
                        } as MessageEvent);
            },
            close: () => ends.splice(ends.indexOf(end), 1),
        };
        ends.push(end);
        return end;
    };
    return { open, posted, ends };
}

function seeded() {
    const queryClient = new QueryClient();
    const key = ["api", "/plans", null, null, null];
    queryClient.setQueryData(key, { old: true });
    queryClient
        .getQueryCache()
        .find({ queryKey: key })
        ?.setOptions({
            queryKey: key,
            meta: { auth: "required" },
        });
    return {
        queryClient,
        mine: () => queryClient.getQueryData(key),
    };
}

describe("syncSessionAcrossTabs", () => {
    it("makes the other tabs forget the old session too, without echoing back", async () => {
        const { open, posted } = channelPair();
        const a = seeded();
        const b = seeded();
        let bChanges = 0;
        syncSessionAcrossTabs(a.queryClient, open);
        syncSessionAcrossTabs(b.queryClient, (name) => {
            const end = open(name);
            const post = end.postMessage;
            end.postMessage = (message) => {
                bChanges++;
                post(message);
            };
            return end;
        });

        await sessionChanged(a.queryClient);
        await new Promise((resolve) =>
            setTimeout(resolve, 0),
        );

        expect(posted).toEqual([
            SESSION_CHANNEL,
            SESSION_CHANNEL,
        ]);
        expect(b.mine()).toBeUndefined();
        expect(bChanges).toBe(0);
    });

    it("forgets the session when this tab hears it ended, and tells the others", async () => {
        const { open } = channelPair();
        const a = seeded();
        const b = seeded();
        const stopA = syncSessionAcrossTabs(
            a.queryClient,
            open,
        );
        const stopB = syncSessionAcrossTabs(
            b.queryClient,
            open,
        );
        sessionEvents.dispatchEvent(
            new Event(SESSION_ENDED),
        );
        await new Promise((resolve) =>
            setTimeout(resolve, 0),
        );
        expect(a.mine()).toBeUndefined();
        expect(b.mine()).toBeUndefined();
        stopA();
        stopB();
    });

    it("treats a burst of refused calls as one ended session: one broadcast", async () => {
        const { open } = channelPair();
        const a = seeded();
        let broadcasts = 0;
        const stop = syncSessionAcrossTabs(
            a.queryClient,
            (name) => {
                const end = open(name);
                end.postMessage = () => broadcasts++;
                return end;
            },
        );
        for (let i = 0; i < 5; i++)
            sessionEvents.dispatchEvent(
                new Event(SESSION_ENDED),
            );
        await new Promise((resolve) =>
            setTimeout(resolve, 0),
        );
        expect(broadcasts).toBe(1);
        stop();
    });

    it("keeps following when the reload a session change runs fails", async () => {
        const { open } = channelPair();
        const a = seeded();
        const b = seeded();
        onSessionChange(b.queryClient, () =>
            Promise.reject(new Error("loader failed")),
        );
        const stopA = syncSessionAcrossTabs(
            a.queryClient,
            open,
        );
        const stopB = syncSessionAcrossTabs(
            b.queryClient,
            open,
        );
        const unhandled: unknown[] = [];
        const record = (reason: unknown) =>
            unhandled.push(reason);
        process.on("unhandledRejection", record);
        await sessionChanged(a.queryClient);
        await new Promise((resolve) =>
            setTimeout(resolve, 10),
        );
        process.off("unhandledRejection", record);
        expect(b.mine()).toBeUndefined();
        expect(unhandled).toEqual([]);
        stopA();
        stopB();
    });

    it("stops when told to", async () => {
        const { open, ends } = channelPair();
        const a = seeded();
        const stop = syncSessionAcrossTabs(
            a.queryClient,
            open,
        );
        stop();
        expect(ends).toHaveLength(0);
    });
});

describe("signOut", () => {
    it("clears the cookies through the BFF, then the cache", async () => {
        const { queryClient, mine } = seeded();
        const calls: string[] = [];
        await signOut(queryClient, (async (
            url: string,
            init?: RequestInit,
        ) => {
            calls.push(`${init?.method} ${url}`);
            return new Response(null, { status: 204 });
        }) as typeof fetch);
        expect(calls).toEqual(["POST /bff/session/end"]);
        expect(mine()).toBeUndefined();
    });

    it("keeps the cache when the sign-out did not happen", async () => {
        const { queryClient, mine } = seeded();
        const failing = (async () =>
            new Response(null, {
                status: 503,
            })) as unknown as typeof fetch;
        await expect(
            signOut(queryClient, failing),
        ).rejects.toThrow(/503/);
        expect(mine()).toEqual({ old: true });
    });
});

describe("src/start.ts", () => {
    it("registers the session middleware for every request", async () => {
        const options = await startInstance.getOptions();
        expect(options.requestMiddleware).toContain(
            sessionMiddleware,
        );
    });

    it("runs sessionUpkeep on the response", async () => {
        const server = sessionMiddleware.options.server;
        if (!server) throw new Error("no server handler");
        // vitest runs as dev, where the cookie has no __Host- prefix; send both so either mode reads one
        const claims = btoa(
            JSON.stringify({
                exp: Math.floor(Date.now() / 1000) + 3600,
            }),
        ).replace(/=+$/, "");
        const token = `h.${claims}.s`;
        const request = new Request("http://site/", {
            headers: {
                cookie: `__Host-site_token=${token}; site_token=${token}`,
            },
        });
        const response = new Response("<html>");
        const result = (await server({
            request,
            pathname: "/",
            context: {},
            handlerType: "router",
            next: async () => ({
                request,
                pathname: "/",
                context: {},
                response,
            }),
        } as never)) as { response: Response };
        expect(
            result.response.headers.get("cache-control"),
        ).toBe("private, no-store");
    });
});
