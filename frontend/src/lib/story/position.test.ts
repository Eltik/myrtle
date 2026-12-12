import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import fixtures from "./__fixtures__/legacy_halts.json";
import { currentHaltAt, legacyHaltAt, lineAgrees, pathTables, resolvePosition, storedLine, storePosition } from "./position";

const T = { legacy: [10, 20, 30, 40], current: [10, 25, 30, 40] };

describe("the consistency rule", () => {
    it("a line agrees with its halt while that halt is the last legacy halt at or before it; halt 0 also covers a line before the first", () => {
        expect(lineAgrees(T.legacy, 1, 25)).toBe(true);
        expect(lineAgrees(T.legacy, 1, 20)).toBe(true);
        expect(lineAgrees(T.legacy, 0, 5)).toBe(true);
        expect(lineAgrees(T.legacy, 2, 25)).toBe(false);
        // ...or back to halt 0.
        expect(lineAgrees(T.legacy, 0, 25)).toBe(false);
        expect(lineAgrees(T.legacy, 9, 25)).toBe(false);
        // A line on the next legacy halt itself belongs to that halt: an old client stepped back from it.
        expect(lineAgrees(T.legacy, 1, 30)).toBe(false);
        expect(lineAgrees([], 0, 3)).toBe(true);
    });

    it("an agreeing line is what the reader resumes on; a stale one gives way to the halt an old client wrote", () => {
        expect(resolvePosition(T, { halt: 1, line: 25 })).toEqual({ halt: 1 });
        expect(resolvePosition(T, { halt: 2, line: 25 })).toEqual({ halt: 2 });
        expect(resolvePosition(T, { halt: 0, line: 25 })).toEqual({ halt: 0 });
        expect(storedLine(T.legacy, 3, 25)).toBe(40);
    });
});

describe("the other cutscene setting", () => {
    // Cutscenes on: legacy halts 1..5 (a clip on line 2); off: 1, 3, 4, 5.
    const ON = { legacy: [1, 2, 3, 4, 5], current: [1, 2, 3, 4, 5], otherLegacy: [1, 3, 4, 5] };
    const OFF = { legacy: [1, 3, 4, 5], current: [1, 3, 4, 5], otherLegacy: [1, 2, 3, 4, 5] };

    it("a line written under the other setting agrees with its halt there and is trusted", () => {
        expect(resolvePosition(OFF, { halt: 3, line: 4 })).toEqual({ halt: 2 });
        expect(resolvePosition(ON, { halt: 2, line: 4 })).toEqual({ halt: 3 });
        expect(storedLine(OFF.legacy, 3, 4)).toBe(5);
    });

    it("a trusted cutscene line resumes at the next halt this device has, and the reach is never passed", () => {
        expect(resolvePosition(OFF, { halt: 1, line: 2 })).toEqual({ halt: 1 });
        expect(resolvePosition(OFF, { halt: 1, line: 2, reach: 3, reachLine: 4 })).toEqual({ halt: 1, reach: 2 });
        expect(resolvePosition(OFF, { halt: 0, line: 1, reach: 1, reachLine: 2 })).toEqual({ halt: 0, reach: 1 });
    });

    it("a line agreeing under neither setting still gives way to the halt", () => {
        expect(resolvePosition(OFF, { halt: 0, line: 4 })).toEqual({ halt: 0 });
    });

    it("pathTables carries the other table only when a resolved clip makes them differ", () => {
        const script = (videos: StoryScript["assets"]["videos"]): StoryScript => ({
            id: "v",
            name: "v",
            groupId: "g",
            wordCount: 0,
            commands: [
                { kind: "name", args: { name: "A" }, text: "one", line: 1 },
                { kind: "video", args: { res: "v" }, line: 2 },
                { kind: "name", args: { name: "A" }, text: "three", line: 3 },
            ],
            assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos },
        });
        expect(pathTables(script({ v: { mp4Url: "/v.mp4" } }), "D", false, {})).toEqual({ legacy: [1, 3], current: [1, 3], otherLegacy: [1, 2, 3] });
        expect(pathTables(script({ v: { mp4Url: "/v.mp4" } }), "D", undefined, {}).otherLegacy).toEqual([1, 3]);
        expect(pathTables(script({}), "D", undefined, {}).otherLegacy).toBeUndefined();
    });
});

describe("reading a legacy halt", () => {
    it("a legacy halt on a sticker that no longer halts resumes at the next current halt, never earlier", () => {
        expect(resolvePosition(T, { halt: 1 })).toEqual({ halt: 1 });
        expect(T.current[1]).toBeGreaterThan(T.legacy[1]);
        expect(resolvePosition(T, { halt: 2 })).toEqual({ halt: 2 });
    });

    it("past the last halt, or on it, the reader lands on the last current halt and never throws", () => {
        expect(resolvePosition(T, { halt: 3 })).toEqual({ halt: 3 });
        expect(resolvePosition(T, { halt: 99 })).toEqual({ halt: 3 });
        expect(currentHaltAt([], 50)).toBe(0);
        expect(currentHaltAt(T.current, Number.POSITIVE_INFINITY)).toBe(3);
    });

    it("the reach is read the same way and kept only past the halt", () => {
        expect(resolvePosition(T, { halt: 0, reach: 2 })).toEqual({ halt: 0, reach: 2 });
        expect(resolvePosition(T, { halt: 0, reach: 1, reachLine: 25 })).toEqual({ halt: 0, reach: 1 });
        // A reach line that no longer agrees with its legacy reach is stale.
        expect(resolvePosition(T, { halt: 0, reachLine: 25 })).toEqual({ halt: 0 });
        expect(resolvePosition(T, { halt: 1, reach: 1, reachLine: 25, line: 25 })).toEqual({ halt: 1 });
    });
});

describe("writing", () => {
    it("stores the current halt's line and the last legacy halt at or before it, for halt and reach", () => {
        expect(storePosition(T, 1)).toEqual({ halt: 1, line: 25 });
        expect(storePosition(T, 0, 3)).toEqual({ halt: 0, line: 10, reach: 3, reachLine: 40 });
        expect(storePosition(T, 0, 1)).toEqual({ halt: 0, line: 10, reach: 1, reachLine: 25 });
        expect(storePosition({ legacy: [10, 30], current: [10, 25, 30] }, 0, 1)).toEqual({ halt: 0, line: 10, reachLine: 25 });
        expect(storePosition(T, 2, 1)).toEqual({ halt: 2, line: 30 });
    });

    it("round trip: what is written reads back as the same current halt and reach", () => {
        for (let h = 0; h < T.current.length; h++)
            for (let r = h; r < T.current.length; r++) {
                const back = resolvePosition(T, storePosition(T, h, r));
                expect(back).toEqual(r > h ? { halt: h, reach: r } : { halt: h });
            }
        expect(legacyHaltAt(T.legacy, 5)).toBe(0);
    });

    it("on real scripts, every halt of every pinned path round-trips, and the stored halt names the same line in the legacy numbering", () => {
        for (const f of Object.values(fixtures as unknown as Record<string, { script: StoryScript; legacy: { choices: Record<string, string> }[] }>)) {
            for (const { choices } of f.legacy.slice(0, 3)) {
                const t = pathTables(f.script, "D", undefined, choices);
                for (let h = 0; h < t.current.length; h++) {
                    const stored = storePosition(t, h);
                    expect(resolvePosition(t, stored).halt).toBe(h);
                    expect(t.legacy[stored.halt] ?? 0).toBeLessThanOrEqual(stored.line);
                    // An old client strips the line: the halt alone never resumes past it.
                    expect(t.current[resolvePosition(t, { halt: stored.halt }).halt] ?? 0).toBeLessThanOrEqual(stored.line);
                }
            }
        }
    });
});
