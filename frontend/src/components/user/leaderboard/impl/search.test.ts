import { defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";
import { type ILeaderboardSearch, LEADERBOARD_DEFAULTS, stripLeaderboardDefaults, validateLeaderboardSearch } from "./search";

/** The middleware as the router runs it: validated search in, URL search out. */
function strip(search: ILeaderboardSearch): Partial<ILeaderboardSearch> {
    return (stripLeaderboardDefaults as unknown as (ctx: { search: ILeaderboardSearch; next: (s: ILeaderboardSearch) => ILeaderboardSearch }) => Partial<ILeaderboardSearch>)({ search, next: (s) => s });
}

describe("validateLeaderboardSearch", () => {
    it("fills every default from an empty URL, landing on the ranking view", () => {
        expect(validateLeaderboardSearch({})).toEqual(LEADERBOARD_DEFAULTS);
        expect(LEADERBOARD_DEFAULTS).toMatchObject({ view: "ranking", theme: "", ending: "", season: "" });
    });

    it("parses an old inventory URL exactly as before, on the ranking view", () => {
        // The search parser JSON-decodes `4002` and `2` to numbers.
        expect(validateLeaderboardSearch({ item: 4002, server: "EN", page: 2 })).toEqual({ ...LEADERBOARD_DEFAULTS, item: "4002", server: "EN", page: 2 });
    });

    it("keeps valid population-view params", () => {
        expect(validateLeaderboardSearch({ view: "roguelike", theme: "rogue_5", ending: "ro5_ending_1" })).toMatchObject({ view: "roguelike", theme: "rogue_5", ending: "ro5_ending_1", season: "" });
        expect(validateLeaderboardSearch({ view: "crisis", season: "4crisisv2" })).toMatchObject({ view: "crisis", season: "4crisisv2" });
        expect(validateLeaderboardSearch({ view: "crisis", season: "10d0" }).season).toBe("10d0");
    });

    it("falls back on an unknown view and malformed or oversized ids", () => {
        const parsed = validateLeaderboardSearch({ view: "tierlist", theme: "rogue 5", ending: "<script>", season: "x".repeat(65) });
        expect(parsed).toMatchObject({ view: "ranking", theme: "", ending: "", season: "" });
        expect(validateLeaderboardSearch({ view: 3, theme: { a: 1 }, ending: null, season: ["4crisisv2"] })).toMatchObject({ view: "ranking", theme: "", ending: "", season: "" });
    });

    it("accepts a numeric id the parser decoded", () => {
        expect(validateLeaderboardSearch({ season: 12 }).season).toBe("12");
    });
});

describe("stripLeaderboardDefaults", () => {
    it("leaves an all-default search out of the URL entirely", () => {
        expect(strip(LEADERBOARD_DEFAULTS)).toEqual({});
    });

    it("keeps only what differs from the defaults", () => {
        expect(strip({ ...LEADERBOARD_DEFAULTS, view: "crisis", season: "4crisisv2" })).toEqual({ view: "crisis", season: "4crisisv2" });
        expect(strip(validateLeaderboardSearch({ item: 4002, server: "EN", page: 2 }))).toEqual({ item: "4002", server: "EN", page: 2 });
    });
});

describe("an old inventory URL through the router's default serialiser", () => {
    // Same validator branch and serialiser as before the population views: a numeric-looking string id is written back JSON-quoted.
    it("parses ?item=4002 to the string id and writes it back quoted", () => {
        const parsed = validateLeaderboardSearch(defaultParseSearch("?item=4002&server=EN&page=2"));
        expect(parsed.item).toBe("4002");
        expect(defaultStringifySearch(strip(parsed))).toBe("?item=%224002%22&server=EN&page=2");
        expect(validateLeaderboardSearch(defaultParseSearch("?item=%224002%22")).item).toBe("4002");
    });
});
