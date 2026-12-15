import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain .mjs build script with no type declarations
import { applyEdits, planPull, sourceHash } from "../../../scripts/i18n-pull.mjs";

const FILE = `export const messages = {
    "levelup.empty.body": {
        text: "{name} doesn't require materials to level up.",
        description: "Empty state.",
    },
    "sort.e2": {
        text: 'Most E2\\'d',
        description: "Sort option.",
    },
} satisfies MessageMap;
`;

function literal(text: string): { textStart: number; textEnd: number } {
    const start = FILE.indexOf(text);
    return { textStart: start, textEnd: start + text.length };
}

const defined = [
    { key: "operators.levelup.empty.body", file: "a.messages.ts", source_text: "{name} doesn't require materials to level up.", ...literal(`"{name} doesn't require materials to level up."`) },
    { key: "operators.sort.e2", file: "a.messages.ts", source_text: "Most E2'd", ...literal(`'Most E2\\'d'`) },
];

describe("sourceHash", () => {
    it("is the backend's first 8 bytes of SHA-256, in hex", () => {
        // SHA-256("a") = ca978112ca1bbdcafac231b39a23dc4d...
        expect(sourceHash("a")).toBe("ca978112ca1bbdca");
    });
});

describe("planPull", () => {
    it("writes a correction made against the code text this checkout has", () => {
        const plan = planPull(defined, {
            entries: { "operators.sort.e2": "Most promoted to E2" },
            source_hashes: { "operators.sort.e2": sourceHash("Most E2'd") },
        });
        expect(plan.pulled).toEqual(["operators.sort.e2"]);
        expect(plan.mismatched).toEqual([]);
        expect(plan.writes).toEqual([{ file: "a.messages.ts", key: "operators.sort.e2", text: "Most promoted to E2", start: defined[1].textStart, end: defined[1].textEnd }]);
    });

    it("leaves a correction alone when the server knows different code text", () => {
        const plan = planPull(defined, {
            entries: { "operators.sort.e2": "Most promoted to E2" },
            source_hashes: { "operators.sort.e2": sourceHash("Most E2") },
        });
        expect(plan.writes).toEqual([]);
        expect(plan.mismatched).toEqual(["operators.sort.e2"]);
    });

    it("skips keys the export does not carry and values the code already says", () => {
        const plan = planPull(defined, {
            entries: { "operators.levelup.empty.body": "{name} doesn't require materials to level up.", "gone.key": "x" },
            source_hashes: { "operators.levelup.empty.body": sourceHash("{name} doesn't require materials to level up."), "gone.key": "0" },
        });
        expect(plan).toEqual({ writes: [], pulled: [], mismatched: [] });
    });

    it("rewrites every definition of a key defined twice", () => {
        const twice = [defined[1], { ...defined[1], file: "b.messages.ts" }];
        const plan = planPull(twice, { entries: { "operators.sort.e2": "Top E2" }, source_hashes: { "operators.sort.e2": sourceHash("Most E2'd") } });
        expect(plan.writes.map((w: { file: string }) => w.file)).toEqual(["a.messages.ts", "b.messages.ts"]);
        expect(plan.pulled).toEqual(["operators.sort.e2"]);
    });
});

describe("applyEdits", () => {
    it("replaces each literal, whatever its quotes, with an exactly escaped string", () => {
        const out = applyEdits(FILE, [
            { start: defined[0].textStart, end: defined[0].textEnd, text: `{name} needs no "materials"\nto level up.` },
            { start: defined[1].textStart, end: defined[1].textEnd, text: "Most E2'd \\ promoted" },
        ]);
        expect(out).toContain(`text: "{name} needs no \\"materials\\"\\nto level up.",`);
        expect(out).toContain(`text: "Most E2'd \\\\ promoted",`);
        expect(out.replace(/text: .*,/g, "")).toBe(FILE.replace(/text: .*,/g, ""));
    });

    it("applies edits in any order without shifting the later ones", () => {
        const edits = [
            { start: defined[0].textStart, end: defined[0].textEnd, text: "A" },
            { start: defined[1].textStart, end: defined[1].textEnd, text: "B" },
        ];
        expect(applyEdits(FILE, edits)).toBe(applyEdits(FILE, [...edits].reverse()));
    });
});
