import { describe, expect, it } from "vitest";
import { ascentAt, baselines, covers, fitText, GEOMETRY_PAD_PX, geometryBlock, glyphAdvance, ITALIC_SHEAR, lineHeight, metricHeight, preferredHeight, preferredWidth, type TextBox, wrapLines } from "./legacyText";

const FZ = { name: "方正特雅宋_GBK", size: 16, lineSpacing: 18.5625, ascent: 13.9375, descent: -4.625, fontNames: [], fallbackFonts: 0, roundAdvance: true };
const chars = (s: string) => Array.from(s);
const ones = (s: string, w = 10) => chars(s).map(() => w);

/** Square advances and per-character ink in em (default 0.75 over -0.25 below), whitespace without ink. */
const GEOMETRY_PAD = GEOMETRY_PAD_PX / 1.5;

function box(s: string, ink: Record<string, [number, number]>, devicePx = 1.5): TextBox {
    const cs = chars(s);
    return {
        chars: cs,
        metrics: FZ,
        lineSpacing: 1,
        devicePx,
        widthsAt: (size) => cs.map(() => size),
        inkAt: (size) => cs.map((c) => (/\s/.test(c) ? null : { top: (ink[c]?.[0] ?? 0.75) * size, bottom: (ink[c]?.[1] ?? -0.25) * size })),
    };
}

const metricHeightOf = (size: number) => ((FZ.ascent - FZ.descent) * size) / FZ.size;

describe("legacy text generator", () => {
    it("finds a code point in the font's glyph runs", () => {
        const m = {
            ...FZ,
            cmap: [
                [0x20, 0x7e],
                [0x4e00, 0x9fff],
                [0x1f600, 0x1f600],
            ] as [number, number][],
        };
        expect(["a", " ", "~", "不", "\u{1f600}"].map((c) => covers(m, c))).toEqual([true, true, true, true, true]);
        expect(["\u007f", "가", "\u{1f601}", ""].map((c) => covers(m, c))).toEqual([false, false, false, false]);
        expect(covers(FZ, "a")).toBe(false);
    });

    it("rounds advances to whole device pixels of the screen laid out for, only when the font asks", () => {
        expect(glyphAdvance(() => 10.2, "a", 32, true, 1.5)).toBe(10);
        expect(glyphAdvance(() => 10.4, "a", 32, true, 1.5)).toBe(16 / 1.5);
        expect(glyphAdvance(() => 10.4, "a", 32, true, 1)).toBe(10);
        expect(glyphAdvance(() => 10.4, "a", 32, true, 2)).toBe(10.5);
        expect(glyphAdvance(() => 10.6, "a", 32, false, 1)).toBe(10.6);
    });

    it("rounds quad edges and pads them in device pixels at 720p, 1080p and 1440p", () => {
        const line = [{ start: 0, end: 1, width: 16 }];
        const ink = { a: [0.3, -0.13] as [number, number] };
        expect(geometryBlock(box("a", ink, 1), 16, line)).toEqual({ top: 5 + 1.5, bottom: -3 - 1.5 });
        const mid = geometryBlock(box("a", ink, 1.5), 16, line);
        expect(mid?.top).toBeCloseTo(8 / 1.5 + 1, 9);
        expect(mid?.bottom).toBeCloseTo(-4 / 1.5 - 1, 9);
        expect(geometryBlock(box("a", ink, 2), 16, line)).toEqual({ top: 5 + 0.75, bottom: -2.5 - 0.75 });
    });

    it("steps best fit sizes by whole device pixels at 720p, 1080p and 1440p", () => {
        const b = (devicePx: number) => box("ab", {}, devicePx);
        for (const [devicePx, size] of [
            [1, 13],
            [1.5, 40 / 3],
            [2, 13.5],
        ] as const) {
            expect(fitText(b(devicePx), 1000, metricHeightOf(13.6), 20, { min: 2, max: 20 }).size).toBeCloseTo(size, 9);
        }
    });

    it("starts best fit at the max in device pixels and falls back to the min floored to a device pixel", () => {
        for (const devicePx of [1, 2, 1.5]) {
            expect(fitText(box("ab", {}, devicePx), 1000, 1000, 9, { min: 2, max: 20.4 }).size).toBeCloseTo(Math.floor(20.4 * devicePx) / devicePx, 9);
            expect(fitText(box("ab", {}, devicePx), 1, 1, 9, { min: 2.3, max: 20 }).size).toBeCloseTo(Math.floor(2.3 * devicePx) / devicePx, 9);
        }
    });

    it("scales line height and ascent from the import size", () => {
        expect(lineHeight(FZ, 32)).toBeCloseTo(37.125);
        expect(lineHeight(FZ, 32, 1.5)).toBeCloseTo(55.6875);
        expect(ascentAt(FZ, 32)).toBeCloseTo(27.875);
        expect(lineHeight({ ...FZ, lineSpacing: 32, ascent: 14.08, descent: -1.92 }, 16)).toBeCloseTo(16);
        expect(ITALIC_SHEAR).toBe(13930 / 65536);
    });

    it("breaks after the last whitespace and hangs it", () => {
        expect(wrapLines(chars("ab cde"), ones("ab cde"), 45)).toEqual([
            { start: 0, end: 3, width: 20 },
            { start: 3, end: 6, width: 30 },
        ]);
    });

    it("breaks after a whitespace that opens the line", () => {
        expect(wrapLines(chars(" abc"), ones(" abc"), 25).map((l) => [l.start, l.end, l.width])).toEqual([
            [0, 1, 0],
            [1, 3, 20],
            [3, 4, 10],
        ]);
    });

    it("breaks at an overflowing whitespace and drops it", () => {
        expect(wrapLines(chars("abcde fg"), ones("abcde fg"), 50)).toEqual([
            { start: 0, end: 5, width: 50 },
            { start: 6, end: 8, width: 20 },
        ]);
    });

    it("breaks a run with no whitespace before the overflowing character, keeping one per line", () => {
        expect(wrapLines(chars("不是灾异而是"), ones("不是灾异而是"), 25).map((l) => [l.start, l.end])).toEqual([
            [0, 2],
            [2, 4],
            [4, 6],
        ]);
        expect(wrapLines(chars("ab"), ones("ab", 30), 10).map((l) => [l.start, l.end])).toEqual([
            [0, 1],
            [1, 2],
        ]);
    });

    it("honours hard breaks and an exact fit", () => {
        expect(wrapLines(chars("ab\ncd"), ones("ab\ncd"), null).map((l) => [l.start, l.end, l.width])).toEqual([
            [0, 2, 20],
            [3, 5, 20],
        ]);
        expect(wrapLines(chars("abcde"), ones("abcde"), 50)).toHaveLength(1);
        expect(preferredWidth(ones("ab\ncde"), chars("ab\ncde"))).toBe(30);
    });

    it("measures the preferred height as the padded glyph quads, wrapped lines a pitch apart", () => {
        const b = box("abcd", { a: [0.5, 0], b: [0.75, 0], c: [0.5, -0.25] });
        const pad = 2 * GEOMETRY_PAD;
        expect(preferredHeight(b, 16, 100)).toBeCloseTo(16 + pad);
        expect(preferredHeight(b, 16, 40)).toBeCloseTo(12 + lineHeight(FZ, 16) + 4 + pad);
        expect(preferredHeight(box("  ", {}), 16, 100)).toBe(0);
        expect(geometryBlock(b, 16, [{ start: 0, end: 1, width: 16 }])).toEqual({ top: 8 + GEOMETRY_PAD, bottom: -GEOMETRY_PAD });
    });

    it("best-fits on line metric height and line width in whole 1080p device pixels from the max size down, else the min overflows", () => {
        const b = box("abcd", {});
        const one = fitText(b, 200, 20, 16, { min: 1, max: 32 });
        expect(one.size * 1.5).toBe(25);
        expect(metricHeight(b, one.size, 1)).toBeLessThanOrEqual(20);
        expect(metricHeight(b, 26 / 1.5, 1)).toBeGreaterThan(20);
        expect(one.lines).toHaveLength(1);
        const wrapped = fitText(b, 60, 60, 16, { min: 1, max: 32 });
        expect(wrapped.size * 1.5).toBe(38);
        expect(wrapped.lines).toHaveLength(2);
        expect(fitText(b, 60, 40, 16, null)).toMatchObject({ size: 16, fits: true });
        expect(fitText(b, 3, 1, 16, { min: 2, max: 4 })).toMatchObject({ size: 2, fits: false });
    });

    it("aligns the quad block by geometry: its bottom, centre or top on the rect's, lines a pitch apart", () => {
        const b = box("abcd", { a: [0.5, -0.25] });
        const lh = lineHeight(FZ, 16);
        const two = [
            { start: 0, end: 2, width: 32 },
            { start: 2, end: 4, width: 32 },
        ];
        expect(baselines(b, 16, two, 100, 2)).toEqual([lh + 4 + GEOMETRY_PAD, 4 + GEOMETRY_PAD]);
        expect(baselines(b, 16, two.slice(0, 1), 100, 0)).toEqual([100 - 12 - GEOMETRY_PAD]);
        expect(baselines(b, 16, two.slice(0, 1), 100, 1)[0]).toBeCloseTo((100 - 12 + 4) / 2);
        expect(baselines(box("  ", {}), 16, [{ start: 0, end: 2, width: 0 }], 100, 2)).toEqual([4.625]);
    });
});
