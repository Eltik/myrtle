import { afterEach, describe, expect, it, vi } from "vitest";
import type { IStage, IZone, StageClearsMap } from "#/types/stages";
import { buildActivityLookup } from "./activity-lookup";
import { CHALLENGES } from "./challenges";
import { DEFAULT_SETTINGS } from "./constants";
import type { IRandomizerOperator, IRandomizerSettings } from "./types";
import { applyProfileGate, buildRosterIndex, isChallengeAllowed, pickRandomChallenge, selectAvailableOperators, selectAvailableStages } from "./utils";

const ops = [
    { id: "char_002_amiya", rarity: 5, profession: "CASTER" },
    { id: "char_103_angel", rarity: 6, profession: "SNIPER" },
] as IRandomizerOperator[];

const zones = [{ zoneId: "main_0", type: "MAINLINE" }] as IZone[];
const stages = [
    { stageId: "main_00-01", zoneId: "main_0" },
    { stageId: "main_00-02", zoneId: "main_0" },
    { stageId: "main_00-03", zoneId: "main_0" },
] as IStage[];
const clears = { "main_00-01": { state: 3 } } as unknown as StageClearsMap;
const lookup = buildActivityLookup([], []);

const saved: IRandomizerSettings = { ...DEFAULT_SETTINGS, onlyAvailableStages: false, onlyOwnedOperators: true, onlyE2Operators: true, onlyCompletedStages: true };
const signedOut = { hasProfile: false, hasStageClears: false };
const signedIn = { hasProfile: true, hasStageClears: true };

describe("applyProfileGate", () => {
    it("drops the profile filters when signed out, so a saved E2-only choice cannot empty the pool", () => {
        const gated = applyProfileGate(saved, signedOut);
        expect(gated.onlyOwnedOperators).toBe(false);
        expect(gated.onlyE2Operators).toBe(false);
        expect(gated.onlyCompletedStages).toBe(false);
        expect(selectAvailableOperators(ops, gated, buildRosterIndex(null))).toHaveLength(2);
        expect(selectAvailableStages(stages, zones, gated, null, lookup)).toHaveLength(3);
    });

    it("keeps them signed in", () => {
        expect(applyProfileGate(saved, signedIn)).toBe(saved);
        // The unguarded case the gate exists for: E2-only over an empty roster draws nothing.
        expect(selectAvailableOperators(ops, saved, buildRosterIndex(null))).toHaveLength(0);
    });

    it("holds the cleared filter back until the clears load, instead of reading every stage as uncleared", () => {
        const loading = applyProfileGate(saved, { hasProfile: true, hasStageClears: false });
        expect(loading.onlyCompletedStages).toBe(false);
        expect(loading.onlyE2Operators).toBe(true);
        expect(selectAvailableStages(stages, zones, loading, null, lookup)).toHaveLength(3);
        expect(selectAvailableStages(stages, zones, saved, null, lookup)).toHaveLength(0);
    });

    it("leaves every other setting alone", () => {
        const { onlyOwnedOperators: _a, onlyE2Operators: _b, onlyCompletedStages: _c, ...rest } = applyProfileGate(saved, signedOut);
        const { onlyOwnedOperators: _d, onlyE2Operators: _e, onlyCompletedStages: _f, ...restSaved } = saved;
        expect(rest).toEqual(restSaved);
    });
});

describe("only cleared stages", () => {
    it("filters without touching the deselection, so turning it off restores the pool", () => {
        const on = { ...saved, onlyCompletedStages: true };
        expect(selectAvailableStages(stages, zones, on, clears, lookup).map((s) => s.stageId)).toEqual(["main_00-01"]);
        expect(on.deselectedStageIds).toEqual([]);
        expect(selectAvailableStages(stages, zones, { ...on, onlyCompletedStages: false }, clears, lookup)).toHaveLength(3);
    });

    it("still honours a hand-made deselection alongside it", () => {
        const on = { ...saved, onlyCompletedStages: true, deselectedStageIds: ["main_00-01"] };
        expect(selectAvailableStages(stages, zones, on, clears, lookup)).toHaveLength(0);
        expect(selectAvailableStages(stages, zones, { ...on, onlyCompletedStages: false }, clears, lookup).map((s) => s.stageId)).toEqual(["main_00-02", "main_00-03"]);
    });
});

describe("E2 rule, 6★ only", () => {
    const pool = [
        { id: "op6", rarity: 6, profession: "CASTER" },
        { id: "op5", rarity: 5, profession: "CASTER" },
        { id: "op4", rarity: 4, profession: "CASTER" },
        { id: "op3", rarity: 3, profession: "CASTER" },
        { id: "unowned5", rarity: 5, profession: "CASTER" },
    ] as IRandomizerOperator[];
    // Only the 4★ is at E2; every other owned operator is at E1.
    const roster = { owned: new Set(["op6", "op5", "op4", "op3"]), e2: new Set<string>(["op4"]) };
    const on: IRandomizerSettings = { ...DEFAULT_SETTINGS, onlyOwnedOperators: true, onlyE2Operators: true };

    it("is off by default and then reproduces the original rule exactly: E2 binds every rarity", () => {
        expect(DEFAULT_SETTINGS.e2SixStarOnly).toBe(false);
        const original = pool.filter((op) => roster.owned.has(op.id) && roster.e2.has(op.id));
        expect(selectAvailableOperators(pool, on, roster)).toEqual(original);
        expect(selectAvailableOperators(pool, on, roster).map((o) => o.id)).toEqual(["op4"]);
    });

    it("on, lets owned lower rarities at E1 through but still holds 6★ to E2 and still requires owned", () => {
        expect(selectAvailableOperators(pool, { ...on, e2SixStarOnly: true }, roster).map((o) => o.id)).toEqual(["op5", "op4", "op3"]);
    });

    it("does nothing while E2 only is off", () => {
        const owned = { ...DEFAULT_SETTINGS, onlyOwnedOperators: true };
        expect(selectAvailableOperators(pool, { ...owned, e2SixStarOnly: true }, roster)).toEqual(selectAvailableOperators(pool, owned, roster));
    });
});

describe("selectAvailableOperators source filter", () => {
    const pool = [
        { id: "char_102_texas", rarity: 5, profession: "PIONEER", obtainChannel: "headhunting" },
        { id: "char_103_angel", rarity: 6, profession: "SNIPER", obtainChannel: "headhunting" },
        { id: "char_4226_veen", rarity: 6, profession: "SUPPORT", obtainChannel: "event" },
    ] as IRandomizerOperator[];
    const recruitable = new Set(["char_102_texas"]);
    const draw = (acquisition: IRandomizerSettings["acquisition"]) => selectAvailableOperators(pool, { ...DEFAULT_SETTINGS, acquisition }, buildRosterIndex(null), null, recruitable).map((o) => o.id);

    it("is off by default", () => {
        expect(DEFAULT_SETTINGS.acquisition).toBe("any");
        expect(draw("any")).toHaveLength(3);
    });

    it("gachaless draws welfare plus the recruitment pool, never a headhunting-only operator", () => {
        expect(draw("gachaless")).toEqual(["char_102_texas", "char_4226_veen"]);
        expect(draw("welfare")).toEqual(["char_4226_veen"]);
        expect(draw("recruitment")).toEqual(["char_102_texas"]);
    });
});

describe("modifier settings", () => {
    // 12 each of 3★ ranged, 4★ melee, 5★ melee: big enough for every squad filter to be eligible at squad size 12.
    const felines = ([3, 4, 5] as const).flatMap((rarity) =>
        Array.from({ length: 12 }, (_, i) => ({ id: `cat_${rarity}_${i}`, rarity, profession: "WARRIOR", position: rarity === 3 ? "RANGED" : "MELEE", race: "Feline", hasOffensiveRecovery: true, hasDefensiveRecovery: true, allSkillsManual: true })),
    ) as IRandomizerOperator[];
    const stage = { stageId: "main_00-01", zoneId: "main_0", bossMark: true, stageType: "CAMPAIGN" } as IStage;
    const SWEEP = 2000;

    afterEach(() => vi.restoreAllMocks());

    /** Every challenge the picker can land on, found by sweeping Math.random across [0, 1). */
    function reachable(allowSquadFilters?: boolean): Set<string> {
        const ids = new Set<string>();
        for (let i = 0; i < SWEEP; i++) {
            vi.spyOn(Math, "random").mockReturnValueOnce(i / SWEEP);
            const picked = pickRandomChallenge({ stage, operators: felines, squadSize: 12, allowSquadFilters });
            if (picked) ids.add(picked.challenge.id);
        }
        return ids;
    }

    it("never lands on a squad restriction once they are turned off", () => {
        const ids = reachable(false);
        const squadIds = CHALLENGES.filter((c) => c.type === "SQUAD_FILTER").map((c) => c.id);
        expect(squadIds).toContain("hoshiguma-mimi-meow-meow");
        for (const id of squadIds) expect(ids.has(id)).toBe(false);
        expect(ids.size).toBe(CHALLENGES.filter((c) => c.type !== "SQUAD_FILTER").length);
    });

    it("leaves the draw unchanged when the option is missing or on", () => {
        const all = new Set(CHALLENGES.map((c) => c.id));
        expect(reachable()).toEqual(all);
        expect(reachable(true)).toEqual(all);
    });

    it("defaults keep every modifier, so an old save rolls as before", () => {
        expect(DEFAULT_SETTINGS.rollModifiers).toBe(true);
        expect(DEFAULT_SETTINGS.allowSquadModifiers).toBe(true);
    });

    it("hides a rolled modifier the settings no longer allow", () => {
        const feline = CHALLENGES.find((c) => c.id === "hoshiguma-mimi-meow-meow");
        const speedRun = CHALLENGES.find((c) => c.id === "speed-run");
        if (!feline || !speedRun) throw new Error("registry changed");
        expect(isChallengeAllowed(feline, { rollModifiers: true, allowSquadModifiers: true })).toBe(true);
        expect(isChallengeAllowed(feline, { rollModifiers: true, allowSquadModifiers: false })).toBe(false);
        expect(isChallengeAllowed(speedRun, { rollModifiers: true, allowSquadModifiers: false })).toBe(true);
        expect(isChallengeAllowed(speedRun, { rollModifiers: false, allowSquadModifiers: true })).toBe(false);
    });
});
