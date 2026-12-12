/** The spell sticker's reveal: the dissolve materials as the prefab rig binds them, the dissolve they compute over the show clip, and the World-space smoke that trails the reveal edge. */
import * as PIXI from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wordOf } from "#/components/operators/detail/impl/components/dynillust/uiLaneModules";
import { poseAt, sampleAnimation, sampleClip, type UiDoc, type UiMaterial, type UiNode } from "#/lib/story/uiPrefab";
import P8 from "./spellReveal.place8.fixture.json";
import type { NodeEmitters } from "./uiPrefabRig";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { canvasUnitsPerPx, distanceRated, followMatrix, followsInWorld, NodeEmitters: Emitters, UiPrefabRig } = await import("./uiPrefabRig");
const { SpellStickerView } = await import("./spellStickerView");

afterEach(() => vi.unstubAllGlobals());

type IParticlesLike = { systems: { storyLawUnit?: number; storyLawRoot?: number[] | null }[] };

const UNUSED_FX_FLOATS = Object.fromEntries(["_BaseTex_SpeedU", "_BaseTex_SpeedV", "_BaseTex_Channel", "_ClampV", "_Distortion_IntensityU", "_Distortion_IntensityV", "_Distortion_Dir", "_Distortion_SpeedU", "_Distortion_SpeedV", "_Dissolve1_Distortion", "_Dissolve2_Distortion", "_Mask_Invert"].map((k) => [k, 0]));

/** `Torappu/UI/UI-Fx-Common` with only the dissolve on, as `avg_sami_fx_stencil` (the mask) and `avg_sami_fx_cover` (the edge) serialize it. */
function fx(d1: [number, number, number], d2: [number, number, number], speed: number[], colorMask: number): UiMaterial {
    const tex = (dflt: string) => ({ tex: null, st: [1, 1, 0, 0], default: dflt });
    return {
        name: "fx",
        shader: "Torappu/UI/UI-Fx-Common",
        keywords: ["UNITY_UI_ALPHACLIP"],
        blend: [5, 10],
        floats: {
            ...UNUSED_FX_FLOATS,
            _Dissolve: 1,
            _Dissolve1_Threshold: d1[0],
            _Dissolve1_Smoothness: d1[1],
            _Dissolve1_Invert: d1[2],
            _Dissolve2_Threshold: d2[0],
            _Dissolve2_Smoothness: d2[1],
            _Dissolve2_Invert: d2[2],
            _RgbCtrl: 1,
            _Intensity: 1,
            _Mask: 0,
            _Distortion: 0,
            _ColorMask: colorMask,
            _UseUIAlphaClip: 1,
        },
        colors: { _Color: [1, 1, 1, 1], _Dissolve_Speed: speed },
        textures: { _MainTex: tex("white"), _BaseTex: tex("white"), _Dissolve1_Tex: tex("white"), _Dissolve2_Tex: tex("white"), _Distortion_Tex: tex("black"), _Mask_Tex: tex("white") },
    } as unknown as UiMaterial;
}

const MASK = fx([0, 0.061, 1], [0, 0.491, 0], [0, -0.2, 0, 0], 1);
const COVER = fx([0, 0.157, 1], [0, 0.149, 0], [0, -0.2, 0, -0.2], 15);

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [100, 20], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

const image = (material: UiMaterial, color: number[]) => ({ kind: "image", type: 0, color, sprite: null, material, maskable: true, enabled: true, fillCenter: true, preserveAspect: false, ppuMultiplier: 1 });

/** `avg_sticker_sami_spell`'s colour keys for the main group's mask and edge cover. */
const SAMI: UiDoc = {
    version: 1,
    name: "sami",
    reference: [1280, 720],
    textures: [],
    nodes: [node("root", null), node("group", 0), node("dissolve_mask", 1, { graphic: image(MASK, [1, 0.4706, 0.5529, 1]) } as Partial<UiNode>), node("dissolve_edge_cover", 1, { graphic: image(COVER, [1, 0.4706, 1, 1]) } as Partial<UiNode>)],
    clips: [
        {
            name: "avg_sticker_sami_spell",
            length: 1.75,
            wrap: 0,
            tracks: [
                {
                    node: 2,
                    prop: "color.g",
                    keys: [
                        [0.1667, 1, 0, 0],
                        [1.2, 0.4314, 0, 0],
                    ],
                },
                {
                    node: 3,
                    prop: "color.g",
                    keys: [
                        [0.1667, 0.835, 0, 0],
                        [1.2, 0.1975, 0, 0],
                    ],
                },
                {
                    node: 3,
                    prop: "color.b",
                    keys: [
                        [0.1667, 0.1057, 0, 0],
                        [0.4667, 0.3775, 0.8654, 0.8654],
                        [1.2, 1, 0, 0],
                    ],
                },
            ],
        },
    ],
    entries: [],
    unhonoured: {},
} as unknown as UiDoc;

/** UI-Fx-Common's dissolve term (GLES3 fragment, `_Dissolve` branch): `k` the texel's `x * w`, `vc` the vertex colour channel that sets the threshold under `_RgbCtrl` 1. */
function dissolve(k: number, vc: number, threshold: number, smooth: number, invert: number): number {
    const kk = invert * (k * -2 + 1) + k;
    const thr = 1 * (vc * 2 - 1 - threshold) + threshold;
    const s = Math.min(1, Math.max(0, (kk - thr) * (1 / smooth)));
    return s * s * (3 - 2 * s);
}

const c32 = (v: number) => Math.round(v * 255) / 255;
const colourAt = (n: number, t: number) => (poseAt(SAMI, SAMI.clips[0], t)[n].color ?? [1, 1, 1, 1]).map(c32);
const maskAlpha = (k: number, t: number) => {
    const c = colourAt(2, t);
    return dissolve(k, c[1], 0, 0.061, 1) * dissolve(1, c[2], 0, 0.491, 0);
};
const coverAlpha = (k: number, t: number) => {
    const c = colourAt(3, t);
    return dissolve(k, c[1], 0, 0.157, 1) * dissolve(k, c[2], 0, 0.149, 0);
};
const texels = Array.from({ length: 101 }, (_, i) => i / 100);
/** UNITY_UI_ALPHACLIP: what survives `alpha - 0.001 < 0`, i.e. where the mask writes the stencil the Text tests. */
const shown = (alpha: (k: number) => number) => texels.filter((k) => alpha(k) - 0.001 >= 0).length / texels.length;

describe("the dissolve materials through the prefab rig", () => {
    it("bind each dissolve slot's threshold, smoothness, invert and distortion, the scroll speed and the alpha clip", async () => {
        const rig = await UiPrefabRig.load(SAMI, "/x", new AbortController().signal);
        const mask = rig.meshOf(2)?.shader.uniforms;
        const cover = rig.meshOf(3)?.shader.uniforms;
        expect(mask?.uD1P).toEqual([0, 0.061, 1, 0]);
        expect(mask?.uD2P).toEqual([0, 0.491, 0, 0]);
        expect(mask?.uDissSpeed).toEqual([0, -0.2, 0, 0]);
        expect([mask?.uDissolve, mask?.uRgbCtrl, mask?.uAlphaClip, mask?.uMaskOn]).toEqual([1, 1, 1, 0]);
        expect(cover?.uD1P).toEqual([0, 0.157, 1, 0]);
        expect(cover?.uD2P).toEqual([0, 0.149, 0, 0]);
        expect(cover?.uDissSpeed).toEqual([0, -0.2, 0, -0.2]);
        rig.destroy();
    });
});

describe("the reveal the sami clip drives", () => {
    it("keeps the text hidden until the mask's first key, then opens left to right as the threshold falls", () => {
        expect(shown((k) => maskAlpha(k, 0.1))).toBe(0);
        const fractions = [0.4, 0.6, 0.8, 1.0].map((t) => shown((k) => maskAlpha(k, t)));
        for (let i = 1; i < fractions.length; i++) expect(fractions[i]).toBeGreaterThan(fractions[i - 1]);
        // `_Dissolve1_Invert` opens the gradient's dark texels first; `_Dissolve1_Tex` runs dark to light left to right.
        expect(maskAlpha(0.1, 0.6)).toBeGreaterThan(maskAlpha(0.9, 0.6));
    });

    it("lands with the text whole and the edge cover gone, and stays so after the clip", () => {
        for (const t of [1.2, 1.75, 3]) {
            expect(shown((k) => maskAlpha(k, t))).toBe(1);
            expect(shown((k) => coverAlpha(k, t))).toBe(0);
        }
    });

    it("draws the edge cover only while the reveal runs", () => {
        expect(shown((k) => coverAlpha(k, 0.6))).toBeGreaterThan(0);
        expect(shown((k) => coverAlpha(k, 0.6))).toBeLessThan(1);
    });
});

describe("World-space smoke behind the reveal edge", () => {
    const world = (extra: object = {}) => ({ name: "smoke", simulationSpace: "world", pos: [0, 0], rot: 0, rateOverDistance: { mode: "const", v: 0.06 }, ...extra });

    it("follows only a set that is wholly World-space from the node's origin", () => {
        type S = Parameters<typeof followsInWorld>[0];
        expect(followsInWorld([world(), world()] as unknown as S)).toBe(true);
        expect(followsInWorld([world(), world({ simulationSpace: "local" })] as unknown as S)).toBe(false);
        expect(followsInWorld([world({ pos: [3, 0] })] as unknown as S)).toBe(false);
        expect(followsInWorld([world({ pos: [0, 3] })] as unknown as S)).toBe(false);
        expect(followsInWorld([world({ rot: 10 })] as unknown as S)).toBe(false);
        expect(followsInWorld([])).toBe(false);
    });

    it("counts distance in canvas units per node px, the caller's root scale in place of the rest one, and refuses a stretched chain", () => {
        const doc = { nodes: [node("root", null, { scale: [1, 1, 1] }), node("group", 0, { scale: [0.5, 0.5, 1] }), node("uip", 1)] } as unknown as UiDoc;
        expect(canvasUnitsPerPx(doc, 2)).toBeCloseTo(0.5);
        const rested = { nodes: [node("root", null, { scale: [2, 2, 1] }), node("uip", 0)] } as unknown as UiDoc;
        expect(canvasUnitsPerPx(rested, 1)).toBeCloseTo(2);
        expect(canvasUnitsPerPx({ nodes: [{ parent: null }, { parent: 0 }] } as unknown as UiDoc, 1)).toBe(1);
        expect(canvasUnitsPerPx(doc, 2, [1.3, 1.3])).toBeCloseTo(0.65);
        expect(canvasUnitsPerPx(doc, 2, [1.3, 1])).toBeNull();
        const data = { systems: [world(), world({ rateOverDistance: { mode: "range", min: 0.02, max: 0.04 } }), world({ rateOverDistance: null })] };
        const got = distanceRated(data as never, 1.3).systems as unknown as { rateOverDistance: unknown }[];
        expect(got[0].rateOverDistance).toEqual({ mode: "const", v: 0.06 * 1.3 });
        expect(got[1].rateOverDistance).toEqual({ mode: "range", min: 0.02 * 1.3, max: 0.04 * 1.3 });
        expect(got[2].rateOverDistance).toBeNull();
        const curves = distanceRated({ systems: [world({ rateOverDistance: { mode: "curve", curve: [{ t: 0, v: 0.1 }] } }), world({ rateOverDistance: { mode: "rangeCurve", min: [{ t: 0, v: 0.1 }], max: [{ t: 1, v: 0.3 }] } })] } as never, 2).systems as unknown as { rateOverDistance: unknown }[];
        expect(curves[0].rateOverDistance).toEqual({ mode: "curve", curve: [{ t: 0, v: 0.2 }] });
        expect(curves[1].rateOverDistance).toEqual({ mode: "rangeCurve", min: [{ t: 0, v: 0.2 }], max: [{ t: 1, v: 0.6 }] });
        const k = { keys: [[0, 0.1, 0, 0]], s: 1, m: 4, a: 0.5, p: true };
        const keyed = distanceRated(
            {
                systems: [
                    world({
                        rateOverDistance: {
                            mode: "curve",
                            curve: [
                                { t: 0, v: 0.9, k },
                                { t: 1, v: 0.9 },
                            ],
                        },
                    }),
                ],
            } as never,
            2,
        ).systems as unknown as { rateOverDistance: unknown }[];
        expect(keyed[0].rateOverDistance).toEqual({
            mode: "curve",
            curve: [
                { t: 0, v: 1.8, k: { ...k, m: 8, a: 1 } },
                { t: 1, v: 1.8 },
            ],
        });
    });

    it("recovers a turned, scaled node's own move from its root-space frames", () => {
        const ref: [number, number, number, number, number, number] = [1.2, 0.5, -0.4, 0.9, 30, -12];
        // `now = ref * D` with D a node-local Y-up move (turn plus translation).
        const D = [0.8, 0.6, -0.6, 0.8, 7, -3];
        const now: [number, number, number, number, number, number] = [ref[0] * D[0] + ref[2] * D[1], ref[1] * D[0] + ref[3] * D[1], ref[0] * D[2] + ref[2] * D[3], ref[1] * D[2] + ref[3] * D[3], ref[0] * D[4] + ref[2] * D[5] + ref[4], ref[1] * D[4] + ref[3] * D[5] + ref[5]];
        const m = followMatrix(ref, now);
        const want = [D[0], -D[1], -D[2], D[3], D[4], -D[5]];
        for (const [i, v] of [m.a, m.b, m.c, m.d, m.tx, m.ty].entries()) expect(v).toBeCloseTo(want[i], 9);
    });

    it("turns the node's travel into the runtime's Y-down follow matrix in node px", () => {
        const m = followMatrix([1.3, 0, 0, 1.3, -100, 20], [1.3, 0, 0, 1.3, 30, -6]);
        expect([m.a, m.b, m.c, m.d]).toEqual([1, -0, -0, 1]);
        expect(m.tx).toBeCloseTo(100);
        expect(m.ty).toBeCloseTo(20);
    });

    function smokeSet(extra: Record<string, unknown> = {}) {
        return {
            textureCount: 0,
            textures: [],
            skeletonScale: 0.01,
            systems: [
                {
                    name: "smoke",
                    blend: "normal",
                    renderMode: "mesh",
                    mesh: { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] },
                    tex: null,
                    duration: 5,
                    looping: true,
                    maxParticles: 1000,
                    lifetime: { mode: "const", v: 10 },
                    startSize: { mode: "const", v: 10 },
                    startSpeed: { mode: "const", v: 0 },
                    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
                    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
                    rateOverDistance: { mode: "const", v: 0.06 },
                    simulationSpace: "world",
                    pos: [0, 0],
                    rot: 0,
                    uiNode: 2,
                    storyExact: true,
                    ...extra,
                },
            ],
        };
    }

    async function emitters(rootScale: [number, number] | null, extra: Record<string, unknown> = {}): Promise<NodeEmitters> {
        const blobs: Promise<string>[] = [];
        vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b.text())}`, revokeObjectURL: () => {} }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).startsWith("blob:") ? await blobs[Number(String(u).slice(5)) - 1] : JSON.stringify(smokeSet(extra))));
        const doc = { nodes: [node("root", null), node("group", 0), node("uip", 1)], clips: [] } as unknown as UiDoc;
        const [e] = await Emitters.loadGated(doc, 2, "/k/p[particles].json", new AbortController().signal, new Map(), rootScale);
        if (!e) throw new Error("not built");
        return e;
    }

    const live = (e: NodeEmitters) => e.running?.probe()[0]?.live ?? 0;
    /** Two still frames (the node activates before its anchors move, as in the clip), then `px` of travel over `steps` frames. */
    const travel = (e: NodeEmitters, px: number, steps: number) => {
        for (let i = -2; i <= steps; i++) e.step("on", (i + 2) / 30, false, 1, followMatrix([1, 0, 0, 1, 0, 0], [1, 0, 0, 1, (px * Math.max(0, i)) / steps, 0]));
    };

    it("emits nothing while the node stands still and sheds 6 per world unit of travel", async () => {
        const still = await emitters(null);
        expect(still.world).toBe(true);
        travel(still, 0, 30);
        expect(live(still)).toBe(0);
        const moved = await emitters(null);
        travel(moved, 200, 4);
        expect(live(moved)).toBe(12);
        const scaled = await emitters([1.3, 1.3]);
        travel(scaled, 200, 4);
        expect(live(scaled)).toBe(Math.floor(200 * 0.06 * 1.3));
    });

    /** The node's world place in px fed each frame, as the rig's `places` hands it: `x` world units across, `set` the place the Set stored. */
    const fed = (e: NodeEmitters, xs: readonly number[], set: number) => {
        const births: number[] = [];
        for (const [i, x] of xs.entries()) {
            e.places(
                () => [x * 100, 0, 0],
                () => [set * 100, 0, 0],
            );
            e.step("on", i / 30, false, 1, followMatrix([1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]));
            births.push(e.running?.probe()[0]?.live ?? 0);
        }
        return births;
    };

    it("counts a counted World smoke on the engine's distance law from its node's world place: none on the first canvas frame, whatever place the Set stored, and its rate unscaled by the canvas", async () => {
        const counted = { emitLaw: true, emitterUnit: 100 };
        const one = await emitters([1.3, 1.3], counted);
        fed(one, [0], 0);
        expect(one.running?.data.systems[0].rateOverDistance).toEqual({ mode: "const", v: 0.06 });
        for (const scale of [null, [1.3, 1.3] as [number, number]]) {
            const jumped = fed(await emitters(scale, counted), [2, 2, 2, 2], -3);
            expect(jumped).toEqual([0, 0, 0, 0]);
            const runs = fed(await emitters(scale, counted), [1, 1, 1.5, 2, 2.5, 3, 3], 1);
            expect(runs[1]).toBe(0);
            expect(runs.at(-1)).toBe(12);
            expect(runs.every((n, i) => i === 0 || n >= runs[i - 1])).toBe(true);
        }
    });

    const placesOf = (e: NodeEmitters): number[] => {
        const out: number[] = [];
        const walk = (c: PIXI.Container) => {
            for (const ch of c.children) {
                if (!ch.visible) continue;
                if (ch instanceof PIXI.Sprite || ch instanceof PIXI.Mesh) out.push(ch.position.x);
                else if (ch instanceof PIXI.Container) walk(ch);
            }
        };
        walk(e.holder);
        return out.sort((a, b) => a - b);
    };

    const spritesOf = (e: NodeEmitters): PIXI.DisplayObject[] => {
        const out: PIXI.DisplayObject[] = [];
        const walk = (c: PIXI.Container) => {
            for (const ch of c.children) {
                if (!ch.visible) continue;
                if (ch instanceof PIXI.Sprite || ch instanceof PIXI.Mesh) out.push(ch);
                else if (ch instanceof PIXI.Container) walk(ch);
            }
        };
        walk(e.holder);
        return out;
    };

    it("steps a counted World system's births back along the node's travel in world units, whatever the canvas scale: node px at emitterUnit / k a unit (StartParticles 0x7e5650, bE8/out/place8.json)", async () => {
        const counted = { emitLaw: true, emitterUnit: 100 };
        const rated = distanceRated({ systems: [{ ...smokeSet().systems[0], ...counted }, smokeSet().systems[0]] } as never, 1.3).systems as unknown as { emitterPx?: number; rateOverDistance: unknown }[];
        expect([rated[0].emitterPx, rated[1].emitterPx, rated[1].rateOverDistance]).toEqual([100 / 1.3, undefined, { mode: "const", v: 0.06 * 1.3 }]);
        const world = new Map<number, number[]>();
        for (const k of [1, 1.3]) {
            const e = await emitters(k === 1 ? null : [k, k], counted);
            fed(e, [0.25, 0.25, 0.6, 0.95, 1.3], 0.25);
            const xs = placesOf(e);
            expect(xs.length).toBeGreaterThan(4);
            world.set(
                k,
                xs.map((x) => Math.fround(x / (100 / k))),
            );
        }
        expect(world.get(1.3)).toEqual(world.get(1));
        expect(world.get(1)?.every((w) => w < 0 && w > -0.36)).toBe(true);
    });

    it("puts every counted World birth on the engine's place word: the runtime fed place8's frames (smoke and dust, k = 1 and 1.3) against StartParticles 0x7e5650's words, 102 / 102", async () => {
        const rows = P8.rows as [string, number, number, number, number[], number[], number, number[]][];
        const xs = Array.from({ length: 9 }, (_, i) => 0.25 + 2 * Math.min(1, Math.max(0, (i - 1) / 6)));
        let checked = 0;
        for (const [sys, rate] of [
            ["smoke", 0.06],
            ["dust", 0.2],
        ] as const) {
            for (const k of [1, 1.3]) {
                const e = await emitters(k === 1 ? null : [k, k], { emitLaw: true, emitterUnit: 100, rateOverDistance: { mode: "const", v: rate } });
                let seen = new Set<PIXI.DisplayObject>();
                for (const [i, x] of xs.entries()) {
                    e.places(
                        () => [x * 100, 0, 0],
                        () => [xs[0] * 100, 0, 0],
                    );
                    e.step("on", i / 30, false, 1, followMatrix([1, 0, 0, 1, 0, 0], [1, 0, 0, 1, 0, 0]));
                    const now = spritesOf(e);
                    const born = now.filter((s) => !seen.has(s)).map((s) => wordOf(Math.fround(Math.fround(x) + s.position.x / (100 / k))));
                    seen = new Set(now);
                    const want = rows.filter((r) => r[0] === sys && r[1] === k && r[2] === i).map((r) => r[7][0]);
                    expect(born.sort(), `${sys} k ${k} frame ${i}`).toEqual(want.sort());
                    checked += want.length;
                }
            }
        }
        expect(checked).toBe(102);
    });

    it("hands a World system sorted by world z its UIParticle frame each pose, and holds it under a scaled canvas, whose module frame the export did not pose", async () => {
        const { storyNeedCounters } = await import("./storyNeeds");
        const sorted = { emitLaw: true, emitterUnit: 100, uiWorldDepth: true, storyNeeds: ["uiWorldDepth"] };
        const e = await emitters(null, sorted);
        e.lawFrames(() => [0.5, -0.25, 90]);
        const s = (e as unknown as { parked: { data: IParticlesLike } }).parked.data.systems[0];
        expect([s.storyLawUnit, s.storyLawRoot]).toEqual([100, [50, -25, 9000]]);
        e.lawFrames(() => null);
        expect([s.storyLawUnit, s.storyLawRoot]).toEqual([undefined, null]);
        const plain = await emitters(null, { emitLaw: true, emitterUnit: 100 });
        plain.lawFrames(() => [1, 2, 3]);
        const q = (plain as unknown as { parked: { data: IParticlesLike } }).parked.data.systems[0];
        expect(q.storyLawRoot).toBeUndefined();
        const before = storyNeedCounters.byNeed.uiWorldScale ?? 0;
        await emitters([1.3, 1.3], sorted);
        expect((storyNeedCounters.byNeed.uiWorldScale ?? 0) - before).toBe(1);
        const unscaled = storyNeedCounters.byNeed.uiWorldScale ?? 0;
        await emitters([1, 1], sorted);
        expect(storyNeedCounters.byNeed.uiWorldScale ?? 0).toBe(unscaled);
    });

    it("moves the emitter, not the holder, with the node", async () => {
        const e = await emitters(null);
        travel(e, 200, 30);
        expect(e.running?.probe()[0]?.x).toBeCloseTo(200);
    });

    it("holds the holder at the node's frame from the start while a clip carries the node, and lets go when the node turns off", async () => {
        const blobs: Promise<string>[] = [];
        vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b.text())}`, revokeObjectURL: () => {} }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).startsWith("blob:") ? await blobs[Number(String(u).slice(5)) - 1] : JSON.stringify(smokeSet())));
        const doc = {
            version: 1,
            name: "s",
            reference: [1280, 720],
            textures: [],
            nodes: [node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("group", 0), node("uip", 1, { particles: { file: "p.json", systems: ["smoke"] } } as Partial<UiNode>)],
            clips: [
                {
                    name: "show",
                    length: 2,
                    wrap: 0,
                    tracks: [
                        {
                            node: 2,
                            prop: "anchoredPosition.x",
                            keys: [
                                [0, 0, 0, 0],
                                [1, 200, 0, 0],
                            ],
                        },
                        {
                            node: 2,
                            prop: "active",
                            keys: [
                                [0, 1, null, null],
                                [1.5, 0, null, null],
                            ],
                        },
                    ],
                },
            ],
            entries: [0],
            unhonoured: {},
        } as unknown as UiDoc;
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const view = { x: -640, y: -360, w: 1280, h: 720 };
        const stage = (x: number, y: number): [number, number] => [x + 640, 360 - y];
        const e = rig.emitters[0];
        expect(e.world).toBe(true);
        const at = (t: number) => {
            rig.pose(0, t, view, stage, t);
            return e.holder.transform.position.x;
        };
        const first = at(0);
        at(0.05);
        expect(at(0.5)).toBe(first);
        expect(at(1)).toBe(first);
        expect(e.running?.probe()[0]?.x).toBeCloseTo(200, 0);
        at(1.6);
        expect(e.running).toBeNull();
        rig.destroy();
    });

    it("draws no World-space system under a chain that stretches travel", async () => {
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(smokeSet())));
        const doc = { nodes: [node("root", null), node("group", 0), node("uip", 1)], clips: [] } as unknown as UiDoc;
        expect(await Emitters.loadGated(doc, 2, "/k/p[particles].json", new AbortController().signal, new Map(), [1.3, 1])).toEqual([]);
    });
});

describe("the sticker's effect clock", () => {
    const view = () => new SpellStickerView({ clips: [{ length: 1.75 }] } as never, "/x", new Map());

    it("draws text at the device pixels of its canvas, or of its host and the screen's pixel ratio before one exists", () => {
        const dpr = window.devicePixelRatio;
        const v = view();
        const inner = v as unknown as { host: { clientWidth: number } | null; app: { renderer: { width: number } } | null };
        for (const [ratio, width, px] of [
            [1, 1280, 1],
            [2, 1280, 2],
            [2, 640, 1],
            [3, 1920, 3],
            [1, 1920, 1.5],
        ] as const) {
            Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: ratio });
            inner.host = { clientWidth: width };
            expect(v.devicePx()).toBeCloseTo(px, 9);
        }
        inner.app = { renderer: { width: 2560 } };
        expect(v.devicePx()).toBe(2);
        inner.app = { renderer: { width: 1280 } };
        expect(v.devicePx()).toBe(1);
        inner.app = null;
        Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: dpr });
    });

    it("runs particles and shaders on the clip's own seconds while the show plays", () => {
        const v = view();
        expect(v.fxTime(0.4)).toBe(0.4);
        expect(v.fxTime(1.2)).toBe(1.2);
    });

    it("keeps real time running past the clip's end, so a landed or reduced-motion sticker's shadow still scrolls", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const v = view();
        expect(v.fxTime(1.75)).toBe(1.75);
        now += 500;
        expect(v.fxTime(1.75)).toBeCloseTo(2.25, 9);
        expect(v.fxTime(0.3)).toBe(0.3);
        vi.restoreAllMocks();
    });
});

describe("the sticker's show clip on the wrapper's clock", () => {
    const values = (w: { base: string; k: number; v: number }[]) => w.map((x) => x.v);

    it("plays from the moment of the show: the first frame drawn takes the whole wait as its step, later ones add theirs", () => {
        const v = new SpellStickerView(structuredClone(SAMI) as never, "/x", new Map());
        const first = v.played(0.5);
        const step = Math.fround(0.5);
        expect(first?.state.wrapped).toBe(step);
        expect(values(first?.writes ?? [])).toEqual(values(sampleClip(structuredClone(SAMI).clips[0], step, true)));
        const next = Math.fround(Math.fround(0.75 - 0.5) + step);
        expect(v.played(0.75)?.state.wrapped).toBe(next);
        expect(v.played(0.75)?.state.wrapped).toBe(next);
    });

    it("ends on the frame the clip's length is reached with the clip sampled at its length, and keeps that pose", () => {
        const doc = structuredClone(SAMI);
        const v = new SpellStickerView(doc as never, "/x", new Map());
        v.played(1);
        const end = v.played(1.75);
        expect([end?.state.ended, end?.state.enabled]).toEqual([true, false]);
        expect(values(end?.writes ?? [])).toEqual(values(sampleAnimation(structuredClone(SAMI).clips[0], 1.75)));
        expect(values(v.played(9)?.writes ?? [])).toEqual([Math.fround(0.4314), Math.fround(0.1975), 1]);
        expect(v.played(9)?.state.ended).toBe(false);
    });

    it("starts over when the clock runs back to a new show, and a view handed back forgets its clip", () => {
        const v = new SpellStickerView(structuredClone(SAMI) as never, "/x", new Map());
        v.played(1.5);
        expect(v.played(0.25)?.state.wrapped).toBe(0.25);
        const was = v.played(0.5);
        v.detach();
        const fresh = v.played(0);
        expect(fresh).not.toBe(was);
        expect([fresh?.state.wrapped, fresh?.state.enabled]).toEqual([0, true]);
        expect(new SpellStickerView({ clips: [] } as never, "/x", new Map()).played(1)).toBeNull();
    });
});

describe("a sticker prefab the export holds whole", () => {
    it("is counted under the name that holds it, and one it does not hold is not", async () => {
        const { heldSticker } = await import("./spellStickerView");
        const { storyNeedCounters } = await import("./storyNeeds");
        const was = storyNeedCounters.byNeed.uiClipWrap ?? 0;
        expect(heldSticker({ held: "uiClipWrap" } as never)).toBe(true);
        expect(storyNeedCounters.byNeed.uiClipWrap).toBe(was + 1);
        expect(heldSticker({ nodes: [] } as never)).toBe(false);
        expect(storyNeedCounters.byNeed.uiClipWrap).toBe(was + 1);
    });
});
