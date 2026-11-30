import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query";
import { cleanup, renderHook, waitFor } from "@testing-library/react";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const banners = { fail: false };

vi.mock("#/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false, logout: () => {} }) }));

vi.mock("#/lib/api/release", () => ({
    releaseBannersQueryOptions: () =>
        queryOptions({
            queryKey: ["release", "banners", banners.fail],
            queryFn: async () => {
                if (banners.fail) throw new Error("down");
                return { banners: [], model: null, charNames: {} };
            },
        }),
    releaseSkinsQueryOptions: () => queryOptions({ queryKey: ["release", "skins"], queryFn: async () => ({ newSkins: [], rerunForecasts: [], reviewPool: [] }) }),
    releasePlanQueryOptions: (uid: string | null) => queryOptions({ queryKey: ["user", "release-plan", uid], queryFn: async () => null, enabled: !!uid }),
}));

const { usePullsBudget } = await import("./usePullsPlan");

const STORED = { orundum: 60_000, permits: 4, standardPity: 30, kernelPity: 12 };

function mount() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    return renderHook(() => usePullsBudget(new Date("2026-11-29T00:00:00Z")), { wrapper });
}

describe("usePullsBudget", () => {
    beforeEach(() => {
        banners.fail = false;
        localStorage.clear();
        localStorage.setItem("release-planner:pulls:v1", JSON.stringify(STORED));
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
    });

    it("reads the pulls planner's saved pity and budget", async () => {
        const hook = mount();
        await waitFor(() => expect(hook.result.current.ready).toBe(true));
        expect(hook.result.current.pity).toEqual({ standard: 30, kernel: 12 });
        expect(hook.result.current.budget).toBeGreaterThanOrEqual(60_000 / 600 + 4);
    });

    it("never writes the saved settings back", async () => {
        const setItem = vi.spyOn(Storage.prototype, "setItem");
        const hook = mount();
        await waitFor(() => expect(hook.result.current.ready).toBe(true));
        expect(setItem).not.toHaveBeenCalledWith("release-planner:pulls:v1", expect.anything());
    });

    it("offers no budget when the banner forecast fails, rather than one that ignores the plan", async () => {
        banners.fail = true;
        const hook = mount();
        await waitFor(() => expect(hook.result.current.ready).toBe(true));
        expect(hook.result.current.budget).toBe(0);
        expect(hook.result.current.pity).toEqual({ standard: 30, kernel: 12 });
    });
});
