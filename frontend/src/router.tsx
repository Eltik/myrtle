import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query";
import { onSessionChange, retryPolicy } from "#/api";
import { syncSessionAcrossTabs } from "#/api/session";
import { routeTree } from "./routeTree.gen";

/** Called once per server request and once in the browser, so each visitor gets their own cache. */
export function getRouter() {
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: {
                staleTime: 60_000,
                retry: retryPolicy(
                    typeof window === "undefined",
                ),
            },
        },
    });
    const router = createRouter({
        routeTree,
        context: { queryClient },
        scrollRestoration: true,
        defaultPreload: "intent",
        defaultPreloadStaleTime: 0,
    });
    setupRouterSsrQueryIntegration({ router, queryClient });
    onSessionChange(queryClient, () => router.invalidate());
    if (
        typeof window !== "undefined" &&
        "BroadcastChannel" in window
    )
        syncSessionAcrossTabs(queryClient);
    return router;
}

declare module "@tanstack/react-router" {
    interface Register {
        router: ReturnType<typeof getRouter>;
    }
}
