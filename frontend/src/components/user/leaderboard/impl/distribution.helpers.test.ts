import { describe, expect, it } from "vitest";
import { integratedStrategiesNumber as themeNumber } from "#/lib/api/tier-entities";
import { ccv2Season, crisisFixture, emptyTrimmedSeason, roguelikeFixture, SUI_ANY, SUI_NO_CLEAR, SUI_POPULATION, suiTheme } from "./distribution.fixtures";
import { ANY_ENDING, bandFact, bandRows, callerGrade, gradeRows, gradeSeries, groupSeasons, orderThemes, pickEnding, pickSeason, pickTheme, standingIn, thresholdUnit } from "./distribution.helpers";

describe("theme numbering", () => {
    it("is the rogue id plus one, never the rogue id", () => {
        expect(themeNumber("rogue_3")).toBe(4);
        expect(themeNumber("rogue_4")).toBe(5);
        expect(themeNumber("rogue_5")).toBe(6);
        expect(themeNumber("not_a_theme")).toBeNull();
    });

    it("orders newest first and defaults to the newest theme", () => {
        const themes = roguelikeFixture().themes;
        expect(orderThemes(themes).map((t) => t.themeId)).toEqual(["rogue_5", "rogue_4", "rogue_3"]);
        expect(pickTheme(themes, "")?.themeId).toBe("rogue_5");
        expect(pickTheme(themes, "rogue_3")?.themeId).toBe("rogue_3");
        expect(pickTheme(themes, "rogue_99")?.themeId).toBe("rogue_5");
        expect(pickTheme([], "rogue_5")).toBeNull();
    });

    it("falls back to any ending for an unknown ending id", () => {
        expect(pickEnding(suiTheme(), "ro5_ending_1")).toBe("ro5_ending_1");
        expect(pickEnding(suiTheme(), "ro5_ending_9")).toBe(ANY_ENDING);
    });
});

const SUI_CLEARED = SUI_ANY.reduce((s, n) => s + n, 0);

describe("gradeRows on the real rogue_5 counts", () => {
    const rows = gradeRows(suiTheme(), ANY_ENDING);

    it("lists grades 18 down to 0 and no no-clear row", () => {
        expect(rows.map((r) => r.level)).toEqual(Array.from({ length: 19 }, (_, i) => 18 - i));
        expect(rows[0].users).toBe(320);
        expect(rows[18].users).toBe(451);
    });

    it("counts the players who cleared, and with no clear makes the population", () => {
        expect(rows.reduce((s, r) => s + r.users, 0)).toBe(SUI_CLEARED);
        expect(SUI_CLEARED + SUI_NO_CLEAR).toBe(SUI_POPULATION);
    });

    it("gives shares out of players who cleared, summing to 100%", () => {
        expect(rows[0].share).toBeCloseTo(320 / SUI_CLEARED, 10);
        // The exact fractions are the invariant: each displayed share is rounded on its own, so printed values need not add to 100.
        expect(rows.reduce((s, r) => s + r.users, 0) / SUI_CLEARED).toBe(1);
        expect(rows.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1, 12);
    });

    it("accumulates the at-or-above share from the top, reaching 100% at grade 0", () => {
        expect(rows[0].atOrAbove).toBeCloseTo(320 / SUI_CLEARED, 10);
        expect(rows[1].atOrAbove).toBeCloseTo((320 + 193) / SUI_CLEARED, 10);
        expect(rows[18].atOrAbove).toBeCloseTo(1, 10);
    });

    it("counts players above and level with a viewer at grade 15", () => {
        expect(standingIn(rows, 15)).toEqual({ higher: 320 + 193 + 117, same: 257 });
    });
});

describe("per-ending series", () => {
    it("fills empty grades, shares out of the ending's clears, and derives not-cleared from the population", () => {
        const s = gradeSeries(suiTheme(), "ro5_ending_1");
        expect(s.cleared).toBe(600);
        expect(s.notCleared).toBe(SUI_POPULATION - 600);
        const rows = gradeRows(suiTheme(), "ro5_ending_1");
        expect(rows).toHaveLength(19);
        expect(rows.find((r) => r.level === 17)?.users).toBe(0);
        expect(rows.find((r) => r.level === 18)?.share).toBeCloseTo(50 / 600, 10);
        expect(rows.reduce((sum, r) => sum + r.share, 0)).toBeCloseTo(1, 10);
    });

    it("gives no rows for an ending nobody cleared, since a share of zero players is undefined", () => {
        expect(gradeSeries(suiTheme(), "ro5_ending_2")).toEqual({ counts: [], cleared: 0, notCleared: SUI_POPULATION });
        expect(gradeRows(suiTheme(), "ro5_ending_2")).toEqual([]);
        expect(gradeRows(suiTheme({ anyEnding: [], noClear: SUI_POPULATION }), ANY_ENDING)).toEqual([]);
    });

    it("extends past maxGrade when the data does", () => {
        const rows = gradeRows(suiTheme({ maxGrade: null, anyEnding: [{ grade: 3, users: 1 }] }), ANY_ENDING);
        expect(rows[0].level).toBe(3);
    });
});

describe("the viewer's grade", () => {
    const caller = { bestGrade: 12, endings: [{ endingId: "ro5_ending_1", grade: 3 }] };

    it("is undefined signed out, the best grade for any ending, the ending's grade otherwise", () => {
        expect(callerGrade(suiTheme(), ANY_ENDING)).toBeUndefined();
        const theme = suiTheme({ caller });
        expect(callerGrade(theme, ANY_ENDING)).toBe(12);
        expect(callerGrade(theme, "ro5_ending_1")).toBe(3);
        expect(callerGrade(theme, "ro5_ending_2")).toBeNull();
    });

    it("marks exactly one row, and none for a viewer with no clear", () => {
        const rows = gradeRows(suiTheme({ caller }), ANY_ENDING);
        expect(rows.filter((r) => r.isCaller).map((r) => r.level)).toEqual([12]);
        const none = gradeRows(suiTheme({ caller: { bestGrade: null, endings: [] } }), ANY_ENDING);
        expect(none.some((r) => r.isCaller)).toBe(false);
    });
});

describe("crisis seasons", () => {
    it("groups by family, newest mode first, highest number first, never by the season key", () => {
        const groups = groupSeasons(crisisFixture().seasons);
        expect(groups.map((g) => g.family)).toEqual(["crisisv2", "recalrune", "rune"]);
        expect(groups[0].seasons.map((s) => s.number)).toEqual([4, 3, 2, 1]);
        expect(groups[2].seasons.map((s) => s.number)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
        expect(groups[2].seasons.slice(-5).map((s) => s.season)).toEqual(["18d5", "16d0", "14d5", "11d5", "10d0"]);
    });

    it("leaves an unknown family out without crashing", () => {
        expect(groupSeasons([ccv2Season({ family: "newmode", season: "1newmode" })])).toEqual([]);
        expect(pickSeason([ccv2Season({ family: "newmode", season: "1newmode" })], "1newmode")).toBeNull();
    });

    it("defaults to the newest battleplan season", () => {
        expect(pickSeason(crisisFixture().seasons, "")?.season).toBe("4crisisv2");
        expect(pickSeason(crisisFixture().seasons, "1recalrune")?.season).toBe("1recalrune");
        expect(pickSeason(crisisFixture().seasons, "10d0")?.number).toBe(1);
        expect(pickSeason([], "x")).toBeNull();
    });

    it("words rune thresholds as risk and the rest as score", () => {
        expect(thresholdUnit("rune")).toBe("risk");
        expect(thresholdUnit("crisisv2")).toBe("score");
        expect(thresholdUnit("recalrune")).toBe("score");
    });
});

describe("bandRows on the real CC v2 season 4 counts", () => {
    const season = ccv2Season();
    const rows = bandRows(season.ladders[0], season.participants);

    it("orders highest rung first and sums to the participants", () => {
        expect(rows.map((r) => [r.level, r.threshold, r.trimmed, r.users])).toEqual([
            [3, 620, true, 3465],
            [2, 600, false, 92],
            [1, 300, false, 112],
            [0, null, false, 1118],
        ]);
        expect(rows.reduce((s, r) => s + r.users, 0)).toBe(4787);
    });

    it("gives shares of the participants and an at-or-above share except below the first threshold", () => {
        expect(rows[0].share).toBeCloseTo(3465 / 4787, 10);
        expect(rows[2].atOrAbove).toBeCloseTo((3465 + 92 + 112) / 4787, 10);
        expect(rows[3].atOrAbove).toBeNull();
    });

    it("marks the viewer's rung and counts who is above it", () => {
        const ladder = { ...season.ladders[0], callerRung: 2 };
        const marked = bandRows(ladder, season.participants);
        expect(marked.filter((r) => r.isCaller).map((r) => r.level)).toEqual([2]);
        expect(standingIn(marked, 2)).toEqual({ higher: 3465, same: 92 });
        expect(standingIn(marked, 0).higher).toBe(4787 - 1118);
    });
});

describe("bandFact", () => {
    it("is not the top medal one rung below an empty trimmed band", () => {
        const season = emptyTrimmedSeason(2);
        const rows = bandRows(season.ladders[0], season.participants);
        expect(rows.reduce((s, r) => s + r.users, 0)).toBe(38);
        expect(standingIn(rows, 2).higher).toBe(0);
        expect(bandFact(rows, 2)).toBe("reached");
    });

    it("is the top medal on the highest rung, held or not, and below on rung 0", () => {
        const rows = bandRows(emptyTrimmedSeason(3).ladders[0], 38);
        expect(bandFact(rows, 3)).toBe("top");
        expect(bandFact(rows, 0)).toBe("below");
        expect(bandFact(rows, 1)).toBe("reached");
    });
});
