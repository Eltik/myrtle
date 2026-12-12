import { describe, expect, it } from "vitest";
import type { StoryCommand } from "#/types/generated/StoryCommand";
import { type Spell, spellScales } from "./displays";
import { materialStencil, type SpellDoc, type SpellGroupPlan, spellBox, spellDrawable, spellGroups, spellRuns, stencilAlphaClips, uiStencilState } from "./spellSticker";

const SPELL: Spell = { style: "sami", main: "Open your mouth, Urd!", sub: "Ó Urðr, opna munn!", x: -130, y: 0, scaleX: 1.3, scaleY: 1.3, angle: 0, alpha: 1, seq: 1 };
const ASSETS = { uiPrefabs: { "spellsticker:sami": "/s.json", "spellsticker:fire": "/f.json" }, fonts: { 方正特雅宋_GBK: "/a.ttf", "RoHMinSinkStd-UB": "/b.otf" } };

describe("spell sticker inputs", () => {
    it("keeps colour runs and refuses tags it cannot draw", () => {
        expect(spellRuns("ab", undefined)).toEqual([
            { ch: "a", color: null },
            { ch: "b", color: null },
        ]);
        const rich = spellRuns("a b", [
            { kind: "text", value: " a " },
            { kind: "color", color: "#ff0000", children: [{ kind: "text", value: "b" }] },
        ]);
        expect(rich).toEqual([
            { ch: "a", color: null },
            { ch: " ", color: null },
            { ch: "b", color: "#ff0000" },
        ]);
        expect(spellRuns("a", [{ kind: "inline", tag: "b", children: [{ kind: "text", value: "a" }] }])).toBeNull();
        expect(spellRuns("x", [{ kind: "text", value: "y" }])).toBeNull();
    });

    it("hands a sticker to the prefab renderer only with its prefab, its style's fonts and drawable pieces", () => {
        expect(spellDrawable(ASSETS, SPELL)).toBe(true);
        expect(spellDrawable({ ...ASSETS, uiPrefabs: {} }, SPELL)).toBe(false);
        expect(spellDrawable(ASSETS, { ...SPELL, style: "fire" })).toBe(false);
        expect(spellDrawable({ ...ASSETS, fonts: { ...ASSETS.fonts, "NotoSansHans-Medium": "/n.otf" } }, { ...SPELL, style: "fire" })).toBe(true);
        expect(spellDrawable(ASSETS, { ...SPELL, mainRich: [{ kind: "inline", tag: "i", children: [] }] })).toBe(false);
        expect(spellDrawable({ ...ASSETS, fonts: undefined }, SPELL)).toBe(false);
    });

    it("maps UIStencilComponent's enums through ConvertStenilComp and ConvertStencilOp with MASK_ALL as ref", () => {
        expect(uiStencilState({ read: 1, write: 2, comp: 1, op: 2, colorMask: 15 })).toEqual({ ref: 255, comp: 3, op: 2, read: 1, write: 2, colorMask: 15 });
        expect(uiStencilState({ read: 0, write: 0, comp: 0, op: 0, colorMask: 15 })).toMatchObject({ comp: 8, op: 0 });
        expect(uiStencilState({ read: 0, write: 0, comp: 2, op: 3, colorMask: 15 })).toMatchObject({ comp: 6, op: 5 });
        expect(uiStencilState({ read: 0, write: 0, comp: 9, op: 1, colorMask: 15 })).toMatchObject({ comp: 8, op: 1 });
        expect(stencilAlphaClips(uiStencilState({ read: 1, write: 2, comp: 1, op: 2, colorMask: 15 }))).toBe(true);
        expect(stencilAlphaClips(uiStencilState({ read: 1, write: 0, comp: 1, op: 2, colorMask: 15 }))).toBe(false);
        expect(stencilAlphaClips(uiStencilState({ read: 1, write: 2, comp: 1, op: 0, colorMask: 15 }))).toBe(false);
    });

    it("reads a material's stencil only when it tests or writes", () => {
        expect(materialStencil({ _Stencil: 255, _StencilComp: 8, _StencilOp: 2, _StencilReadMask: 0, _StencilWriteMask: 1, _ColorMask: 1 })).toEqual({ ref: 255, comp: 8, op: 2, read: 0, write: 1, colorMask: 1 });
        expect(materialStencil({ _Stencil: 255, _StencilComp: 3, _StencilOp: 0, _StencilReadMask: 2, _StencilWriteMask: 0, _ColorMask: 15 })).toMatchObject({ comp: 3, read: 2 });
        expect(materialStencil({ _StencilComp: 8, _StencilOp: 0 })).toBeNull();
        expect(materialStencil({})).toBeNull();
    });

    it("pairs each Text with its single-Text layout group and refuses any other shape", () => {
        const node = (name: string, parent: number | null, extra: object = {}) => ({ name, parent, active: true, anchorMin: [0, 0], anchorMax: [0, 0], pivot: [0, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [0.9, 1.1, 1], rot: [0, 0, 0, 1], ...extra });
        const text = { font: "F", size: 32, minSize: 1, maxSize: 32, bestFit: true, style: 2, alignment: 6, alignByGeometry: true, lineSpacing: 1, richText: true, hOverflow: 0, vOverflow: 0, color: [1, 1, 1, 1] };
        const group = { layoutGroup: { padding: [0, 0, 0, 0], spacing: 0, childAlignment: 6, control: [true, true], forceExpand: [false, false], useScale: [true, true], reverse: false }, fitter: [2, 2], layoutElement: { ignore: false, max: [500, null] } };
        const doc = { version: 1, name: "s", reference: [1280, 720], textures: [], clips: [], entries: [], unhonoured: {}, nodes: [node("root", null), node("g", 0, group), node("mask", 1, { layoutElement: { ignore: true } }), node("t", 1, { text, pivot: [0.5, 0] })] } as unknown as SpellDoc;
        const runs = [[{ ch: "a", color: null }]];
        const plans = spellGroups(doc, runs);
        expect(plans?.map((p) => [p.group, p.text, p.doc.max, p.doc.scale, p.doc.pivot])).toEqual([[1, 3, [500, null], [0.9, 1.1], [0.5, 0]]]);
        expect(spellGroups(doc, [...runs, ...runs])).toBeNull();
        const laidOut = structuredClone(doc);
        laidOut.nodes[2].layoutElement = { ignore: false };
        expect(spellGroups(laidOut, runs)).toBeNull();
        const overflow = structuredClone(doc);
        (overflow.nodes[3].text as { hOverflow: number }).hOverflow = 1;
        expect(spellGroups(overflow, runs)).toBeNull();
        const padded = structuredClone(doc);
        (padded.nodes[1].layoutGroup as { padding: number[] }).padding = [1, 0, 0, 0];
        expect(spellGroups(padded, runs)).toBeNull();
        const sized = structuredClone(doc);
        sized.nodes[1].layoutElement = { ignore: false, max: [500, null], min: [-1, -1], preferred: [120, -1], flexible: [-1, -1], priority: 1 };
        expect(spellGroups(sized, runs)).toBeNull();
        sized.nodes[1].layoutElement = { ignore: false, max: [500, null], min: [-1, -1], preferred: [-1, -1], flexible: [-1, -1], priority: 1 };
        expect(spellGroups(sized, runs)).not.toBeNull();
    });

    it("measures a group's characters with rounded advances and ink for everything but whitespace", () => {
        const metrics = { name: "F", size: 16, lineSpacing: 16, ascent: 12, descent: -4, fontNames: [], fallbackFonts: 0, roundAdvance: true };
        const plan = { runs: Array.from("a b", (ch) => ({ ch, color: null })), node: { lineSpacing: 1.5 } } as unknown as SpellGroupPlan;
        const seen: string[] = [];
        const b = spellBox(
            plan,
            metrics,
            (_, px) => px * 0.31,
            (ch, px) => {
                seen.push(ch);
                return { top: px / 2, bottom: -px / 4 };
            },
            1.5,
        );
        expect(b.widthsAt(10)).toEqual([5 / 1.5, 5 / 1.5, 5 / 1.5]);
        expect(b.devicePx).toBe(1.5);
        expect(b.inkAt(8)).toEqual([{ top: 4, bottom: -2 }, null, { top: 4, bottom: -2 }]);
        expect(seen).toEqual(["a", "b"]);
        expect(b.lineSpacing).toBe(1.5);
    });
});

describe("the root scales a script shows its stickers at", () => {
    const show = (args: Record<string, string>) => ({ kind: "spellsticker", args, line: 1 }) as StoryCommand;
    it("follows each id's reused object: a same-style show keeps its scale, another style or a clear starts at 1", () => {
        const scales = spellScales([
            show({ id: "a", style: "sami", xscale: "1.3", yscale: "1.3" }),
            show({ id: "a", style: "sami" }),
            show({ id: "a", action: "hide" }),
            show({ id: "a", style: "sami", xscale: "2" }),
            show({ id: "a", style: "fire" }),
            { kind: "spellstickerclear", args: {}, line: 1 } as StoryCommand,
            show({ id: "b", style: "sami" }),
            show({ id: "", style: "sami", xscale: "9" }),
        ]);
        expect([...scales]).toEqual([
            [
                "sami",
                [
                    [1.3, 1.3],
                    [2, 1.3],
                    [1, 1],
                ],
            ],
            ["fire", [[1, 1]]],
        ]);
    });
});
