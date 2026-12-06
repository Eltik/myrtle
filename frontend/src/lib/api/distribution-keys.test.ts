import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start", () => ({
    createServerFn: () => ({
        inputValidator: () => ({ handler: (fn: (args: { data: unknown }) => unknown) => (opts: { data: unknown }) => fn({ data: opts.data }) }),
        handler: (fn: () => unknown) => () => fn(),
    }),
}));
vi.mock("@tanstack/react-start/server", () => ({ getCookie: () => undefined }));

const { crisisDistributionQueryOptions, roguelikeDistributionQueryOptions } = await import("./user");
const { gachaRateDistributionQueryOptions } = await import("./gacha");

// Each response carries the viewer's own rows, so one viewer's cache entry must never serve another.
describe("population query keys are per viewer", () => {
    const cases = [
        ["roguelike", (viewerId: string | null) => roguelikeDistributionQueryOptions({ server: "EN", viewerId }).queryKey],
        ["crisis", (viewerId: string | null) => crisisDistributionQueryOptions({ server: "EN", viewerId }).queryKey],
        ["gacha rate spread", (viewerId: string | null) => gachaRateDistributionQueryOptions(viewerId).queryKey],
    ] as const;

    for (const [name, key] of cases) {
        it(`${name}: differs between two viewers and between a viewer and anonymous`, () => {
            expect(key("1001")).not.toEqual(key("1002"));
            expect(key("1001")).not.toEqual(key(null));
            expect(key("1001")).toEqual(key("1001"));
        });
    }

    it("still separates servers", () => {
        expect(roguelikeDistributionQueryOptions({ server: "EN", viewerId: null }).queryKey).not.toEqual(roguelikeDistributionQueryOptions({ server: "JP", viewerId: null }).queryKey);
    });
});
