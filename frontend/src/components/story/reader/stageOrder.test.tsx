import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnimTextStamp } from "#/lib/story/animtext";
import { type BgEffect, bandEffects, CG_ITEM_CANVAS, canvasOrder, clientOrder, type EdgeScene, EFFECT_CANVAS, edgeRoom, effectOrders, orderBand } from "#/lib/story/bgeffect";
import type { CameraShake } from "#/lib/story/engine";
import { createEngine } from "#/lib/story/engine";
import type { Frame, SceneState } from "#/lib/story/scene";
import type { StoryScript } from "#/types/generated/StoryScript";
import { edgeHold } from "./lawNeeds";
import { Stage } from "./Stage";
import { apply, type DrawnLeaf, SCENE_SEGMENTS, type SceneSegment, SHAKEN_SEGMENTS, sceneOf } from "./sceneGraph";

const created: string[] = [];
const segments = new Map<string, string | undefined>();
const around = new Map<string, EdgeScene>();
vi.mock("./effectStage", () => ({
    EffectStage: class {
        band: string;
        constructor(el: HTMLElement, opts: { scene?: { segment: string } }) {
            this.band = el.dataset.storyFx ?? "";
            created.push(this.band);
            segments.set(this.band, opts.scene?.segment);
        }
        sync() {}
        edges(scene: EdgeScene) {
            around.set(this.band, scene);
        }
        destroy() {}
    },
}));

afterEach(() => {
    cleanup();
    created.length = 0;
    segments.clear();
    around.clear();
});

const SCENE = 50;
const UI = 51;

const scene = (id: number, layer = 1) => canvasOrder(id, layer);
/** A layer the scene target draws (by its segment) or a DOM layer (by a selector). */
type Where = { segment: SceneSegment } | string;
const CLIENT_ORDER: Array<[number, number, Where, string]> = [
    [SCENE, scene(3), { segment: "bg" }, "panel_background"],
    [SCENE, scene(5), { segment: "bgover" }, "panel_bgoverlay"],
    [SCENE, scene(5) + 0.5, { segment: "fx-char" }, "[imgeffect] layer 1: prefab 0..2 + 10"],
    [SCENE, scene(6), { segment: "char" }, "panel_character"],
    [SCENE, scene(7), { segment: "charover" }, "panel_charoverlay"],
    [SCENE, scene(8) - 0.5, { segment: "fx-cg" }, "[imgeffect] orders 61 to 120"],
    [SCENE, scene(8), { segment: "image" }, "panel_image"],
    [SCENE, scene(8) + 0.5, { segment: "fx-item" }, "[imgeffect] orders 121 to 130"],
    [SCENE, scene(9), { segment: "item" }, "panel_showItem"],
    [SCENE, scene(12), { segment: "cgover" }, "panel_cgoverlay: [avgdisplay(slot=cgover)] and its effects"],
    [SCENE, scene(EFFECT_CANVAS, -1), { segment: "fx-low" }, "EffectCanvas layer -1 (a [bgeffect] with no layer)"],
    [SCENE, scene(CG_ITEM_CANVAS, 0), { segment: "cg-0" }, "CgItemCanvas layer 0"],
    [SCENE, scene(EFFECT_CANVAS, 0), { segment: "fx-l0" }, "EffectCanvas layer 0 (an [effect] with no layer)"],
    [SCENE, scene(10), { segment: "cutin" }, "panel_character_cutin"],
    ...[1, 2, 3, 4, 5].flatMap(
        (k): Array<[number, number, Where, string]> => [
            [SCENE, scene(CG_ITEM_CANVAS, k), { segment: `cg-${k}` as SceneSegment }, `CgItemCanvas layer ${k}`],
            [SCENE, scene(EFFECT_CANVAS, k), { segment: `fx-l${k}` as SceneSegment }, `EffectCanvas layer ${k}`],
        ],
    ),
    [SCENE, scene(CG_ITEM_CANVAS, 6), { segment: "cg-6" }, "CgItemCanvas layer 6 and up"],
    [SCENE, scene(EFFECT_CANVAS, 6), { segment: "fx-top" }, "EffectCanvas layer 6 and up"],
    [UI, 1, "[data-story-blocker]", "panel_blocker"],
    [UI, 2, "[data-story-stamp]", "panel_displayable"],
    [UI, 3, "[data-story-curtain]", "panel_curtains"],
    [UI, 5, "[data-story-dialog]", "panel_dialog"],
    [UI, 6, '[data-story-overlay="subtitle"]', "panel_subtitle"],
    [UI, 7, '[data-story-overlay="sticker"]', "panel_stickers"],
    [UI, 7, "[data-story-spell]", "panel_stickers: AVGSpellStickerPanel's sticker_container"],
    [UI, 8, "[data-story-decision]", "decision"],
];

const STAMP: AnimTextStamp = { template: "group_location_stamp", x: 0, y: 0, main: "A", sub: "B", showMain: true, showSub: true, seq: 1 };
const overlay = { text: "x", x: 0, y: 0, alignment: "left" as const, size: 24, width: 1280 };
const fullState: SceneState = {
    background: { name: "bg", url: "/bg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall", widthMul: 1, heightMul: 1, rotate: 0 },
    image: { name: "cg", url: "/cg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall", widthMul: 1, heightMul: 1, rotate: 0 },
    blocker: { a: 0.5, r: 0, g: 0, b: 0 },
    slots: { m: { sprite: { bodyUrl: "/a.png" }, name: "a", lit: true, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: 1 } },
    dialogVisible: true,
    subtitle: overlay,
    stickers: { s: overlay },
    effects: {},
    focus: {},
    interludes: {},
    cgItems: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((layer) => [`cg_${layer}`, { key: `cg_${layer}`, name: "cg_a", url: "/i/cg_a.png", w: 100, h: 100, layer, seq: 1 + layer, x: 0, y: 0, scale: 1, alpha: 1, rotate: 0, tween: { p: 0, s: 0, a: 0, r: 0, pDelay: 0, sDelay: 0, aDelay: 0 }, ease: "linear" as const }])),
    bgEffects: {},
    item: { name: "photo", url: "/p.png", w: 100, h: 100, x: 0, y: 0, black: 0, alpha: 1, fade: 0, seq: 1 },
    cutins: { "1": { sprite: { bodyUrl: "/c.png" }, name: "c", x: 0, y: 0, width: 200, height: 720, pov: [0, 0], zoom: 1, style: "fade", seq: 1 } },
    curtains: { 0: { direction: 0, fill: 0.5, grad: false, alpha: 1, fadeSec: 0, delaySec: 0 } },
    stamps: { s: STAMP },
    displays: { c: { id: "c", name: "bg", url: "/bg.png", slot: "cgover", layer: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: 1 } },
    displayFx: { f: { name: "$r", url: "/r.json", stem: "r", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0, slot: "cgover" } },
    spells: { spell1: { style: "sami", main: "A", sub: "a", x: 0, y: 0, scaleX: 1, scaleY: 1, angle: 0, alpha: 1, seq: 1 } },
};

function frame(state: SceneState): Frame {
    return { state, transitionSec: 0, holdSec: 0, blocking: true };
}

const leaves = (root: Element): DrawnLeaf[] => sceneOf(root)?.snapshot() ?? [];

/** What the browser paints by: the z of the stage's top-level child holding it, then document order. */
function paintKey(el: Element, stage: Element, all: Element[]): [number, number] {
    let top: Element = el;
    while (top.parentElement && top.parentElement !== stage) top = top.parentElement;
    const z = /(?:^|\s)z-\[?(\d+)\]?(?:\s|$)/.exec(top.getAttribute("class") ?? "");
    return [z ? Number(z[1]) : 0, all.indexOf(el)];
}

/** A segment paints inside the scene's one canvas, in segment order there. */
function scenePaintKey(segment: SceneSegment, stage: Element, all: Element[]): [number, number] {
    const out = stage.querySelector('[data-story-scene="top"]');
    if (!out) throw new Error(`no output for ${segment}`);
    const [z, at] = paintKey(out, stage, all);
    return [z, at + SCENE_SEGMENTS.indexOf(segment) / SCENE_SEGMENTS.length];
}

describe("the stage's draw order is the client's", () => {
    it("scene camera by sorting order, then the UI camera by panel_avg's hierarchy", () => {
        const { container } = render(
            <Stage frame={frame(fullState)} label="stage">
                <div data-story-dialog />
                <div className="absolute inset-0 z-10" data-story-decision />
            </Stage>,
        );
        const stage = container.querySelector("[data-story-stage]") as HTMLElement;
        const all = [...stage.querySelectorAll("*")];
        const rows = CLIENT_ORDER.map(([camera, order, where, what]) => {
            if (typeof where !== "string") return { camera, order, what, key: scenePaintKey(where.segment, stage, all) };
            const el = stage.querySelector(where);
            expect(el, `${what} (${where})`).not.toBeNull();
            return { camera, order, what, key: paintKey(el as Element, stage, all) };
        });
        for (let i = 0; i < rows.length; i++) {
            for (let j = i + 1; j < rows.length; j++) {
                const a = rows[i];
                const b = rows[j];
                if (a.camera === b.camera && a.order === b.order) continue;
                const clientBelow = a.camera < b.camera || (a.camera === b.camera && a.order < b.order);
                const oursBelow = a.key[0] < b.key[0] || (a.key[0] === b.key[0] && a.key[1] < b.key[1]);
                expect(oursBelow, `${a.what} vs ${b.what}`).toBe(clientBelow);
            }
        }
        const segmentOf = (pick: (l: DrawnLeaf) => boolean) => [
            ...new Set(
                leaves(stage)
                    .filter(pick)
                    .map((l) => l.segment),
            ),
        ];
        expect([segmentOf((l) => l.tags.layer === "background"), segmentOf((l) => l.tags.slot !== undefined), segmentOf((l) => l.tags.layer === "image"), segmentOf((l) => l.tags.display !== undefined), segmentOf((l) => l.tags.item !== undefined), segmentOf((l) => l.tags.cutin !== undefined)]).toEqual([
            ["bg"],
            ["char"],
            ["image"],
            ["cgover"],
            ["item"],
            ["cutin"],
        ]);
    });

    it("draws the whole scene in its one canvas in every state: the shown item, a cut-in and an interlude are segments of it, not DOM layers between", () => {
        const panel = { maskId: "m", w: 10, h: 10, frameW: 10, frameH: 10, contentW: 10, contentH: 10, x: 0, y: 0, scaleX: 1, scaleY: 1, speaking: false, label: "who" };
        const { container } = render(<Stage frame={frame({ ...fullState, interludes: { i: panel } })} label="stage" />);
        expect([...container.querySelectorAll("[data-story-scene]")].map((o) => o.getAttribute("data-story-scene"))).toEqual(["top"]);
        expect(container.querySelectorAll("canvas")).toHaveLength(0);
        expect(container.querySelector("[data-story-item], [data-story-cutin], img[data-story-interlude], [data-story-interlude] img")).toBeNull();
        expect(
            new Set(
                leaves(container)
                    .filter((l) => l.tags.interlude !== undefined || l.tags.cutin !== undefined || l.tags.item !== undefined)
                    .map((l) => l.segment),
            ),
        ).toEqual(new Set(["item", "cutin"]));
        const caption = container.querySelector("[data-story-captions] [data-story-interlude]") as HTMLElement;
        expect(caption.textContent).toBe("who");
        expect((container.querySelector('[data-story-scene="top"]') as HTMLElement).compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("each effect lands in the band of its client order", () => {
        const fx = (over: Partial<BgEffect>): BgEffect => ({ name: "n", url: "/u.json", stem: "s", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0, ...over });
        expect([clientOrder(fx({ layer: 1 })), clientOrder(fx({ layer: 0 })), clientOrder(fx({ layer: -1 })), clientOrder(fx({ layer: 5 })), clientOrder(fx({ layer: 6 }))]).toEqual([181, 171, 161, 221, 231]);
        expect(clientOrder({ ...fx({}), image: null, imgLayer: 1 })).toBe(10);
        expect([181, 171, 161, 221, 231, 10].map(orderBand)).toEqual(["l1", "l0", "low", "l5", "top", "char"]);
        expect(bandEffects({ a: fx({ layer: 7 }) }, "l1")).toBeUndefined();
        expect(Object.keys(bandEffects({ a: fx({ layer: 7 }), b: fx({ layer: 2 }) }, "top") ?? {})).toEqual(["a"]);
        expect(Object.keys(bandEffects({ a: fx({ layer: 7 }), b: fx({ layer: 2 }) }, "l2") ?? {})).toEqual(["b"]);
    });

    it("a renderer's order adds its rank among the prefab's distinct orders, or for [imgeffect] the prefab's own order", () => {
        const fx = (over: Partial<BgEffect>): BgEffect => ({ name: "n", url: "/u.json", stem: "s", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0, ...over });
        expect(effectOrders(fx({ layer: 1 }), [5, -3, 5, 40])).toEqual([181, 182, 183]);
        expect(effectOrders({ ...fx({}), image: null, imgLayer: 1 }, [2, 0, 2])).toEqual([10, 12]);
        // An [imgeffect] on layer 6 reaches the characters' 61.
        expect([clientOrder({ ...fx({}), image: null, imgLayer: 6 }), clientOrder({ ...fx({}), image: null, imgLayer: 6 }, 1)].map(orderBand)).toEqual(["char", "cg"]);
    });

    it("each CG item layer is its own segment, between the effect bands of its layer, with layer 0 under the cut-ins", () => {
        const { container } = render(<Stage frame={frame(fullState)} label="stage" />);
        const upper = container.querySelector("[data-story-cgitems]") as HTMLElement;
        expect([...upper.children].map((n) => n.getAttribute("data-story-fx") ?? n.getAttribute("data-story-scene") ?? (n.hasAttribute("data-story-captions") ? "captions" : null))).toEqual(["scene-l1", "scene-l2", "scene-l3", "scene-l4", "scene-l5", "scene-top", "top", "captions"]);
        for (const k of [0, 1, 2, 3, 4, 5, 6])
            expect(
                leaves(container)
                    .filter((l) => l.segment === `cg-${k}`)
                    .map((l) => l.tags.cgitem),
            ).toEqual([`cg_${k}`]);
        expect(SCENE_SEGMENTS.indexOf("cg-0") < SCENE_SEGMENTS.indexOf("cutin") && SCENE_SEGMENTS.indexOf("cutin") < SCENE_SEGMENTS.indexOf("cg-1")).toBe(true);
    });

    it("a renderer (WebGL) is made only for a band that holds an effect, and a new band does not restart the others", async () => {
        const rain = { name: "$r", url: "/spine/avg/effects/r.json", stem: "r", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
        const { rerender } = render(<Stage frame={frame({ ...fullState, displayFx: undefined, bgEffects: { "1": rain } })} label="stage" />);
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        expect(created).toEqual(["scene-l1"]);
        rerender(<Stage frame={frame({ ...fullState, displayFx: undefined, bgEffects: { "1": rain, "7": { ...rain, layer: 7, seq: 2 } } })} label="stage" />);
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        expect(created).toEqual(["scene-l1", "scene-top"]);
        // Each band is told what else the stage shows, for the members whose order meets a canvas.
        const told = around.get("scene-l1");
        expect([told?.cg, told?.effects.map((e) => e.layer), told?.cutins, told?.interludes]).toEqual([Object.values(fullState.cgItems).map((c) => c.layer), [1, 7], Object.keys(fullState.cutins ?? {}).length, Object.keys(fullState.interludes).length]);
        expect(told?.slotContent).toEqual([...Object.values(fullState.displays ?? {}), ...Object.values(fullState.kvs ?? {})].map((d) => ({ slot: d.slot, layer: d.layer })));
        expect(around.get("scene-top")).toEqual(told);
    });

    it("tells each band what the rest of the stage shows: display effects, interlude panels, pictures and key visuals by slot", async () => {
        const rain = { name: "$r", url: "/spine/avg/effects/r.json", stem: "r", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
        const panel = { maskId: "m", w: 10, h: 10, frameW: 10, frameH: 10, contentW: 10, contentH: 10, x: 0, y: 0, scaleX: 1, scaleY: 1, speaking: false };
        const kv = { id: "k", name: "kv", slot: "charover" as const, layer: 3, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: 4 };
        render(<Stage frame={frame({ ...fullState, bgEffects: { "1": rain }, interludes: { i: panel }, kvs: { k: kv } })} label="stage" />);
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        const told = [...around.values()][0]; // every band is told the same scene
        expect(around.size).toBeGreaterThan(0);
        expect(told?.effects).toEqual([
            { layer: 1, image: undefined, imgLayer: undefined },
            { layer: 1, slot: "cgover" },
        ]);
        expect([told?.interludes, told?.slotContent]).toEqual([
            1,
            [
                { slot: "cgover", layer: 0 },
                { slot: "charover", layer: 3 },
            ],
        ]);
    });

    it("tells each band an image effect's picture and layer, which close the room over a display's edge member", async () => {
        const rain = { name: "$r", url: "/spine/avg/effects/r.json", stem: "r", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
        const img = { ...rain, layer: 0, seq: 2, image: null, imgLayer: 1 };
        render(<Stage frame={frame({ ...fullState, displayFx: undefined, bgEffects: { "1": rain, img } })} label="stage" />);
        await act(async () => {
            await new Promise((r) => setTimeout(r, 20));
        });
        const told = [...around.values()][0];
        expect(told?.effects).toEqual([
            { layer: 1, image: undefined, imgLayer: undefined },
            { layer: 0, image: null, imgLayer: 1 },
        ]);
        const disp = { layer: 1, slot: "bgover" as const };
        const scene = { cg: [], cutins: 0, interludes: 0, slotContent: [] };
        const key = { sort: clientOrder(disp, 10), queue: 3000 };
        expect(edgeHold(key, edgeRoom(disp, { ...scene, effects: [disp, ...(told?.effects ?? []).slice(1)] }))).toBe("edgeCross");
        expect(edgeHold(key, edgeRoom(disp, { ...scene, effects: [disp, { layer: 0 }] }))).toBeNull();
    });

    it("each layer's effects go to the band of that layer, and a CG item layer with nothing in it has no group", async () => {
        const rain = (layer: number) => ({ name: "$r", url: "/spine/avg/effects/r.json", stem: "r", layer, x: 0, y: 0, seq: 10 + layer, fadeIn: 0 });
        const only = Object.fromEntries(Object.entries(fullState.cgItems).filter(([k]) => k === "cg_2"));
        const state = (layers: number[]) => ({ ...fullState, cgItems: only, displayFx: undefined, bgEffects: Object.fromEntries(layers.map((l) => [`k${l}`, rain(l)])) });
        const settle = () =>
            act(async () => {
                await new Promise((r) => setTimeout(r, 20));
            });
        // One band a render: the mocked module answers one pending import at a time.
        const layers = [-1, 0, 1, 2, 3, 4, 5, 7];
        const { container, rerender } = render(<Stage frame={frame(state(layers.slice(0, 1)))} label="stage" />);
        await settle();
        for (let n = 2; n <= layers.length; n++) {
            rerender(<Stage frame={frame(state(layers.slice(0, n)))} label="stage" />);
            await settle();
        }
        expect(created).toEqual(["scene-low", "scene-l0", "scene-l1", "scene-l2", "scene-l3", "scene-l4", "scene-l5", "scene-top"]);
        expect([...new Set(leaves(container).map((l) => l.segment))].filter((s) => s.startsWith("cg-"))).toEqual(["cg-2"]);
    });

    it("hands every band its own segment of the scene", async () => {
        const fx = (seq: number, over: Record<string, unknown>): BgEffect => ({ name: "$r", url: "/spine/avg/effects/r.json", stem: "r", layer: 1, x: 0, y: 0, seq, fadeIn: 0, ...over }) as BgEffect;
        const byBand = new Map<string, BgEffect>();
        for (let l = 1; l <= 13; l++) {
            const e = fx(100 + l, { layer: 0, image: null, imgLayer: l });
            if (!byBand.has(orderBand(clientOrder(e)))) byBand.set(orderBand(clientOrder(e)), e);
        }
        for (const l of [-1, 0, 1, 2, 3, 4, 5, 7]) byBand.set(orderBand(clientOrder(fx(200 + l, { layer: l }))), fx(200 + l, { layer: l }));
        const slots = (["bgover", "charover", "cgover"] as const).map((slot, i) => fx(300 + i, { slot }));
        const steps: Array<{ bg?: BgEffect; display?: BgEffect }> = [...[...byBand.values()].map((e) => ({ bg: e })), ...slots.map((e) => ({ display: e }))];
        const pick = (n: number, k: "bg" | "display") => Object.fromEntries(steps.slice(0, n).flatMap((s) => (s[k] ? [[String(s[k].seq), s[k]]] : [])));
        const state = (n: number): SceneState => ({ ...fullState, displayFx: pick(n, "display") as SceneState["displayFx"], bgEffects: pick(n, "bg") });
        const settle = () =>
            act(async () => {
                await new Promise((r) => setTimeout(r, 20));
            });
        // One band a render: the mocked module answers one pending import at a time.
        const { rerender } = render(<Stage frame={frame(state(1))} label="stage" />);
        await settle();
        for (let n = 2; n <= steps.length; n++) {
            rerender(<Stage frame={frame(state(n))} label="stage" />);
            await settle();
        }
        expect(Object.fromEntries(segments)).toEqual({
            bgover: "bgover",
            "scene-char": "fx-char",
            charover: "charover",
            "scene-cg": "fx-cg",
            "scene-item": "fx-item",
            cgover: "cgover",
            "scene-low": "fx-low",
            "scene-l0": "fx-l0",
            "scene-l1": "fx-l1",
            "scene-l2": "fx-l2",
            "scene-l3": "fx-l3",
            "scene-l4": "fx-l4",
            "scene-l5": "fx-l5",
            "scene-top": "fx-top",
        });
    });

    it("an effect never changes band while it lives: the band reads only fields an instance never changes", () => {
        const s: StoryScript = {
            id: "t",
            name: "t",
            groupId: "g",
            wordCount: 0,
            commands: [
                { kind: "bgeffect", args: { name: "$r", layer: "1" }, line: 1 },
                { kind: "text", args: {}, text: "a", line: 2 },
                { kind: "bgeffect", args: { name: "$r", layer: "6" }, line: 3 },
                { kind: "effect", args: { name: "$r" }, line: 4 },
                { kind: "imgeffect", args: { name: "$r", layer: "2" }, line: 5 },
                { kind: "text", args: {}, text: "b", line: 6 },
                { kind: "text", args: {}, text: "c", line: 7 },
            ],
            assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, effects: { $r: { url: "/r.json", stem: "r", fadeType: 0 } } },
        };
        const e = createEngine(s, { nickname: "D" });
        const bands = new Map<number, Set<string>>();
        for (let r = e.begin(); ; r = e.step()) {
            for (const f of r.timeline) for (const fx of Object.values(f.state.bgEffects)) (bands.get(fx.seq) ?? bands.set(fx.seq, new Set()).get(fx.seq))?.add(orderBand(clientOrder(fx)));
            if (r.halt.kind === "end") break;
        }
        expect(bands.size).toBeGreaterThanOrEqual(3);
        for (const set of bands.values()) expect(set.size).toBe(1);
    });
});

describe("camera shake moves panel_avg alone (`_ExecuteCameraShake` on SceneCanvas/panel_static_padding/panel_avg)", () => {
    const panel = { maskId: "m", w: 10, h: 10, frameW: 10, frameH: 10, contentW: 10, contentH: 10, x: 0, y: 0, scaleX: 1, scaleY: 1, speaking: false, label: "who" };
    const display = (slot: "bgover" | "charover" | "cgover", id: string) => ({ id, name: "bg", url: "/bg.png", slot, layer: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: 1 });
    const shaken: SceneState = {
        ...fullState,
        interludes: { i: panel },
        displays: { a: display("bgover", "a"), b: display("charover", "b"), c: display("cgover", "c") },
    };
    const PANEL_AVG: Array<[string, string]> = [["[data-story-captions] [data-story-interlude]", "panel_character_cutin: an interlude's name tag"]];
    const SHAKEN_IN_SCENE: Array<[SceneSegment, string]> = [
        ["bg", "panel_background, panel_large_background"],
        ["bgover", "panel_bgoverlay: pictures, key visuals, display effects"],
        ["char", "panel_character"],
        ["charover", "panel_charoverlay"],
        ["image", "panel_image"],
        ["item", "panel_showItem"],
        ["cgover", "panel_cgoverlay"],
        ["cutin", "panel_character_cutin: cut-ins and interlude windows"],
    ];
    const OUTSIDE: Array<[string, string]> = [
        ...["scene-char", "scene-cg", "scene-item", "scene-low", "scene-l0", "scene-l1", "scene-l2", "scene-l3", "scene-l4", "scene-l5", "scene-top"].map((b): [string, string] => [`[data-story-fx="${b}"]`, "EffectCanvas/effectContainer: [bgeffect], [effect], [imgeffect]"]),
        ["[data-story-blocker]", "UICanvas: panel_blocker"],
        ["[data-story-stamp]", "UICanvas: panel_displayable"],
        ["[data-story-curtain]", "UICanvas: panel_curtains"],
        ['[data-story-overlay="subtitle"]', "UICanvas: panel_subtitle"],
        ['[data-story-overlay="sticker"]', "UICanvas: panel_stickers"],
        ["[data-story-spell]", "UICanvas: panel_stickers"],
    ];

    it("puts exactly the panel_avg children inside a shaken group or a shaken scene segment", () => {
        const { container } = render(<Stage frame={frame(shaken)} label="stage" />);
        for (const [sel, parent] of PANEL_AVG) {
            const el = container.querySelector(sel);
            expect(el, `${parent} (${sel})`).not.toBeNull();
            expect(el?.closest("[data-story-panel-avg]"), `${parent} (${sel}) shakes`).not.toBeNull();
        }
        for (const [sel, parent] of OUTSIDE) {
            const el = container.querySelector(sel);
            expect(el, `${parent} (${sel})`).not.toBeNull();
            expect(el?.closest("[data-story-panel-avg]"), `${parent} (${sel}) stays`).toBeNull();
        }
        expect(SCENE_SEGMENTS.filter((s) => SHAKEN_SEGMENTS.has(s))).toEqual(SHAKEN_IN_SCENE.map(([s]) => s));
        for (const s of SCENE_SEGMENTS) if (s.startsWith("fx-") || s.startsWith("cg-")) expect(SHAKEN_SEGMENTS.has(s), `${s} stays`).toBe(false);
        expect(
            new Set(
                leaves(container)
                    .filter((l) => l.tags.display !== undefined)
                    .map((l) => l.segment),
            ),
        ).toEqual(new Set(["bgover", "charover", "cgover"]));
        // panel_background, panel_character and panel_image draw in the scene segments the shake moves; the CG items in ones it never does.
        const drawn = leaves(container);
        for (const [pick, parent] of [
            [(l: DrawnLeaf) => l.tags.layer === "background", "panel_background"],
            [(l: DrawnLeaf) => l.tags.slot !== undefined, "panel_character"],
            [(l: DrawnLeaf) => l.tags.layer === "image", "panel_image"],
            [(l: DrawnLeaf) => l.tags.item !== undefined, "panel_showItem"],
            [(l: DrawnLeaf) => l.tags.cutin !== undefined || l.tags.interlude !== undefined, "panel_character_cutin"],
        ] as const) {
            const at = drawn.filter(pick);
            expect(at.length, parent).toBeGreaterThan(0);
            for (const l of at) expect(SHAKEN_SEGMENTS.has(l.segment), parent).toBe(true);
        }
        for (const l of drawn.filter((l) => l.tags.cgitem !== undefined)) expect(SHAKEN_SEGMENTS.has(l.segment), "CgItemCanvas").toBe(false);
        // The segment canvases move inside the scene target, never by a CSS translate.
        for (const c of container.querySelectorAll("[data-story-scene]")) expect(c.closest("[data-story-panel-avg]")).toBeNull();
        cleanup();
        const strip = render(<Stage frame={frame({ ...shaken, panels: { urls: ["/p1.png", "/p2.png"], widths: [920, 920], height: 720, rows: 1, x: -720, y: 0 } })} label="stage" />);
        expect(
            leaves(strip.container)
                .filter((l) => l.tags.panels === "strip")
                .map((l) => l.segment),
            "panel_large_background shakes",
        ).toEqual(["bg", "bg"]);
    });

    it("a running shake translates every shaken group and segment by one offset and nothing on the effect or CG item canvases", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const params: CameraShake = { kind: "cameraShake", stop: false, duration: 1, loop: false, xStrength: 20, yStrength: 10, vibrato: 10, randomness: 90, fadeOut: false, seed: 7 };
            const { container } = render(<Stage frame={frame({ ...shaken, bgEffects: { r: { name: "$r", url: "/r.json", stem: "r", layer: 0, x: 0, y: 0, seq: 1, fadeIn: 0 } } })} shake={{ seq: 1, params }} label="stage" />);
            const graph = sceneOf(container);
            const rest = new Map(leaves(container).map((l) => [l.key, apply(l.world, 0, 0)]));
            act(() => {
                vi.advanceTimersByTime(300);
            });
            const groups = [...container.querySelectorAll<HTMLElement>("[data-story-panel-avg]")];
            expect(groups).toHaveLength(1);
            const moved = new Set(groups.map((g) => g.style.translate));
            expect(moved.size).toBe(1);
            const [dx, dy] = graph?.shake ?? [0, 0];
            expect(dx !== 0 || dy !== 0).toBe(true);
            expect([...moved][0]).toBe(`calc(${dx} * var(--story-cpx, min(0.078125cqw, 0.1388889cqh))) calc(${dy} * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))`);
            for (const l of leaves(container)) {
                const [x0, y0] = rest.get(l.key) ?? [Number.NaN, Number.NaN];
                const [x, y] = apply(l.world, 0, 0);
                const want = SHAKEN_SEGMENTS.has(l.segment) ? [dx, dy] : [0, 0];
                expect(x - x0, l.key).toBeCloseTo(want[0], 9);
                expect(y - y0, l.key).toBeCloseTo(want[1], 9);
            }
            const canvas = container.querySelector("[data-story-canvas]") as HTMLElement;
            for (const [sel, parent] of OUTSIDE) {
                const at = container.querySelector<HTMLElement>(sel);
                if (!at || !canvas.contains(at)) continue;
                for (let el: HTMLElement | null = at; el && el !== canvas; el = el.parentElement) expect(el.style.translate, `${parent} (${sel})`).toBe("");
            }
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(groups.map((g) => g.style.translate)).toEqual([""]);
            expect(graph?.shake).toEqual([0, 0]);
        } finally {
            vi.useRealTimers();
        }
    });
});
