import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import fixtures from "./__fixtures__/legacy_halts.json";
import { countHalts } from "./engine";
import { legacyHaltLines } from "./legacyHalts";

type Fixture = { script: StoryScript; legacy: { choices: Record<string, string>; lines: number[] }[] };
const all = fixtures as unknown as Record<string, Fixture>;

describe("legacyHaltLines", () => {
    for (const [name, f] of Object.entries(all)) {
        it(`${name}: equals the deployed engine's table on ${f.legacy.length} paths`, () => {
            for (const { choices, lines } of f.legacy) expect(legacyHaltLines(f.script, undefined, choices)).toEqual(lines);
        });
    }

    it("the fixture is the case it pins: these scripts count halts differently in the current engine", () => {
        const differs = Object.entries(all).filter(([, f]) => countHalts(f.script) !== f.legacy[0].lines.length);
        expect(differs.map(([n]) => n).sort()).toEqual(["act33side_level_act33side_08_end", "act49side_level_act49side_01_end", "act49side_level_act49side_02_end", "act49side_level_act49side_08_end", "main_15_level_main_15-14_end", "main_17_level_main_17-09_end", "main_17_level_main_17-17_end"]);
    });

    it("title, div and spellsticker never halted; an empty multiline part did; videos off drop the cutscene", () => {
        const s = {
            id: "t",
            name: "t",
            groupId: "g",
            wordCount: 0,
            commands: [
                { kind: "title", args: {}, text: "Chapter", line: 1 },
                { kind: "div", args: {}, text: "rule", line: 2 },
                { kind: "spellsticker", args: { style: "fire" }, text: "<p=1>x</>", line: 3 },
                { kind: "multiline", args: {}, text: "", line: 4 },
                { kind: "video", args: { res: "v" }, line: 5 },
                { kind: "sticker", args: { id: "a", text: "x", block: "false" }, line: 6 },
                { kind: "sticker", args: { id: "a", text: "y" }, line: 7 },
            ],
            assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: { v: { mp4Url: "/v.mp4" } } },
        } as unknown as StoryScript;
        expect(legacyHaltLines(s, undefined, {})).toEqual([4, 5, 6]);
        expect(legacyHaltLines(s, false, {})).toEqual([4, 6]);
    });

    it("counts as that build's parser read: every key lowercased and kept, misspelt names folded, whatever `keyCase` says", () => {
        const s = {
            id: "t",
            name: "t",
            groupId: "g",
            wordCount: 0,
            keyCase: "exact",
            commands: [
                { kind: "subtitle", args: { Text: "x", x: "300", y: "300" }, line: 1 },
                { kind: "decision", args: { Options: "A;B", Values: "1;2" }, line: 2 },
                { kind: "dialo", args: {}, text: "typo", line: 3 },
                { kind: "dialogs", args: {}, text: "typo", line: 4 },
                { kind: "sticker", args: { ID: "s", TEXT: "y" }, line: 5 },
            ],
            assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} },
        } as unknown as StoryScript;
        expect(legacyHaltLines(s, undefined, {})).toEqual([1, 2, 3, 4, 5]);
    });
});
