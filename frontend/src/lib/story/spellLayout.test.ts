import { describe, expect, it } from "vitest";
import { GEOMETRY_PAD_PX } from "./legacyText";
import { alignOffset, childSizes, groupPreferred, maxSizePreferred, spellGroup } from "./spellLayout";

const GEOMETRY_PAD = GEOMETRY_PAD_PX / 1.5;

const axis = { padding: [0, 0] as [number, number], spacing: 0, control: true, useScale: true };

describe("spell sticker layout", () => {
    it("cuts the preferred width to the max width only when it is larger", () => {
        expect(maxSizePreferred(620, 500)).toBe(500);
        expect(maxSizePreferred(320, 500)).toBe(320);
        expect(maxSizePreferred(620, null)).toBe(620);
    });

    it("scales children and adds padding and spacing", () => {
        const g = groupPreferred(
            [
                { min: 0, preferred: 100, scale: 0.9 },
                { min: 10, preferred: 50, scale: 1 },
            ],
            { ...axis, padding: [3, 4], spacing: 5 },
        );
        expect(g.preferred).toBeCloseTo(90 + 50 + 5 + 7);
        expect(g.min).toBeCloseTo(0 + 10 + 5 + 7);
    });

    it("gives a child its preferred size when it fits and the min-to-preferred share when not", () => {
        const kids = [{ min: 0, preferred: 600, scale: 0.9 }];
        expect(childSizes(kids, axis, 540)[0]).toBeCloseTo(600);
        expect(childSizes(kids, axis, 450)[0]).toBeCloseTo(500);
    });

    it("places a lower-left Text at the group's left and centres a middle one", () => {
        expect(alignOffset(6, 40)).toBe(0);
        expect(alignOffset(4, 40)).toBe(20);
        expect(alignOffset(8, 40)).toBe(40);
    });

    it("sizes the sami main group to its scaled one-line text at 32", () => {
        const g = spellGroup(SAMI_MAIN, box("x".repeat(10), 32));
        expect(g.group[0]).toBeCloseTo(288);
        expect(g.text[0]).toBe(320);
        expect(g.text[1]).toBeCloseTo(QUAD_32);
        expect(g.group[1]).toBeCloseTo(QUAD_32 * 1.1);
        expect(g.textPos[0]).toBeCloseTo(144);
        expect(g.textPos[1]).toBeCloseTo(-QUAD_32 * 1.1);
        expect(g.cls).toBe("single");
        expect(g.fitted.size).toBe(32);
    });

    it("caps a long main line at 500 and wraps it in the 500 / 0.9 rect at the prefab size", () => {
        const g = spellGroup(SAMI_MAIN, box("xxxxxxxxxx xxxxxxxxxx", 32));
        expect(g.group[0]).toBe(500);
        expect(g.text[0]).toBeCloseTo(500 / 0.9);
        expect(g.text[1]).toBeCloseTo(QUAD_32 + 32);
        expect(g.fitted.lines.map((l) => [l.start, l.end])).toEqual([
            [0, 11],
            [11, 21],
        ]);
        expect(g.cls).toBe("wrapped");
    });

    it("shrinks a text whose line box is taller than its capped rect", () => {
        const g = spellGroup({ ...SAMI_MAIN, max: [500, 26], size: 24, maxSize: 24, scale: [1, 1] }, box("xx", 0));
        expect(g.group[1]).toBe(26);
        expect(g.text[1]).toBe(26);
        expect(g.fitted.size).toBe(31 / 1.5);
        expect(g.cls).toBe("shrunk");
    });

    it("keeps an unconstrained group height and lets best fit start at the max size", () => {
        const sub = { ...SAMI_MAIN, max: [300, null] as [number | null, number | null], fitter: [2, 0] as [number, number], sizeDelta: [0, 31.85] as [number, number], size: 14, maxSize: 16 };
        const g = spellGroup(sub, box("ab", 32));
        expect(g.group).toEqual([28 * 0.9, 31.85]);
        expect(g.text[0]).toBe(28);
        expect(g.text[1]).toBeCloseTo(19 / 1.5 + 2 * GEOMETRY_PAD);
        expect(g.textPos[1]).toBeCloseTo(-31.85);
        expect(g.fitted.size).toBe(14);
        expect(spellGroup({ ...sub, fitter: [0, 0], sizeDelta: [100, 31.85] }, box("ab", 32)).group).toEqual([100, 31.85]);
    });
});

const SAMI_MAIN = {
    max: [500, null] as [number | null, number | null],
    fitter: [2, 2] as [number, number],
    sizeDelta: [0, 0] as [number, number],
    control: [true, true] as [boolean, boolean],
    useScale: [true, true] as [boolean, boolean],
    scale: [0.9, 1.1] as [number, number],
    pivot: [0.5, 0] as [number, number],
    size: 32,
    minSize: 1,
    maxSize: 32,
    bestFit: true,
    lineSpacing: 1,
    alignment: 6,
};

/** Glyph quads as tall as ascent plus descent before rounding out to 1080p device pixels: at 32, ink 23 over -7 becomes bitmap rows 35 over -11, plus the pads. */
const QUAD_32 = 46 / 1.5 + 2 * GEOMETRY_PAD;
function box(text: string, em: number) {
    const base = { name: "m", size: 16, lineSpacing: 16, ascent: 12, descent: -4, fontNames: [], fallbackFonts: 0, roundAdvance: true };
    const metrics = em === 32 ? base : { ...base, ascent: 16 };
    const chars = Array.from(text);
    const ink = (size: number) => ({ top: (metrics.ascent * size) / 16 - GEOMETRY_PAD, bottom: (metrics.descent * size) / 16 + GEOMETRY_PAD });
    return { chars, metrics, lineSpacing: 1, devicePx: 1.5, widthsAt: (size: number) => chars.map(() => size), inkAt: (size: number) => chars.map((c) => (/\s/.test(c) ? null : ink(size))) };
}
