import { QueryClient, QueryClientProvider, queryOptions } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PutReleasePlan } from "#/types/generated/PutReleasePlan";
import type { ReleasePlan } from "#/types/generated/ReleasePlan";

const put = vi.fn<(args: { data: PutReleasePlan }) => Promise<ReleasePlan>>();
const SERVER: ReleasePlan = { initial: 10, initialManual: false, picks: [], stages: {}, updatedAt: 1 };

vi.mock("#/lib/api/release", () => ({
    putReleasePlanFn: (args: { data: PutReleasePlan }) => put(args),
    releasePlanQueryOptions: (uid: string | null) =>
        queryOptions({
            queryKey: ["user", "release-plan", uid],
            queryFn: async (): Promise<ReleasePlan | null> => SERVER,
            enabled: !!uid,
            staleTime: 60 * 1000,
        }),
}));

const { useStoredState } = await import("./planStore");

function setup() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const hook = renderHook(() => useStoredState("u1"), { wrapper });
    return { client, hook };
}

describe("useStoredState", () => {
    beforeEach(() => {
        put.mockReset();
        put.mockImplementation(async ({ data }) => ({ ...data, updatedAt: 2 }));
        localStorage.clear();
    });
    afterEach(cleanup);

    it("saves a pick made just before the page unmounts, and the next page reads it from the cache", async () => {
        const { client, hook } = setup();
        await waitFor(() => expect(hook.result.current[0].initial).toBe(10));

        act(() => hook.result.current[1]((s) => ({ ...s, picks: { skin_a: true } })));
        hook.unmount();

        expect(put).toHaveBeenCalledTimes(1);
        expect(put.mock.calls[0][0].data.picks).toEqual(["skin_a"]);
        expect(client.getQueryData<ReleasePlan>(["user", "release-plan", "u1"])?.picks).toEqual(["skin_a"]);
        await waitFor(() => expect(client.getQueryData<ReleasePlan>(["user", "release-plan", "u1"])?.updatedAt).toBe(2));
    });

    it("rolls the cache back when that last save fails", async () => {
        put.mockImplementation(async () => {
            throw new Error("offline");
        });
        const { client, hook } = setup();
        await waitFor(() => expect(hook.result.current[0].initial).toBe(10));

        act(() => hook.result.current[1]((s) => ({ ...s, picks: { skin_a: true } })));
        hook.unmount();

        await waitFor(() => expect(client.getQueryData<ReleasePlan>(["user", "release-plan", "u1"])?.picks).toEqual([]));
    });

    it("sends nothing on unmount when nothing changed", async () => {
        const { hook } = setup();
        await waitFor(() => expect(hook.result.current[0].initial).toBe(10));
        hook.unmount();
        expect(put).not.toHaveBeenCalled();
    });
});
