import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
    createServerFn: () => ({
        inputValidator: () => ({ handler: (fn: (args: { data: unknown }) => unknown) => (opts: { data: unknown }) => fn({ data: opts.data }) }),
        handler: (fn: () => unknown) => () => fn(),
    }),
}));
vi.mock("@tanstack/react-start/server", () => ({ getCookie: () => undefined }));

const { msToNextUtcDay, silhouetteTiersQueryOptions } = await import("./silhouette-quiz");

const at = (iso: string) => Date.parse(iso);

describe("silhouette tiers freshness", () => {
    it("counts to the next UTC midnight", () => {
        expect(msToNextUtcDay(at("2026-12-08T23:00:00Z"))).toBe(60 * 60 * 1000);
        expect(msToNextUtcDay(at("2026-12-08T00:00:00Z"))).toBe(24 * 60 * 60 * 1000);
    });

    it("goes stale at the midnight after the fetch, wherever in the day the check runs", () => {
        const staleTime = silhouetteTiersQueryOptions("en").staleTime as (q: { state: { dataUpdatedAt: number } }) => number;
        for (const fetched of ["2026-12-08T08:00:00Z", "2026-12-08T23:00:00Z"]) {
            const expiry = at(fetched) + staleTime({ state: { dataUpdatedAt: at(fetched) } });
            expect(new Date(expiry).toISOString()).toBe("2026-12-09T00:00:00.000Z");
        }
    });
});
