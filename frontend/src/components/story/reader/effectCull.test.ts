import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import executed from "./effectCull.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("../../operators/detail/impl/components/dynillust/particles");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

const SIM_STEP = 1 / 60;
const bits = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const f = Math.fround;
const LEFT_RAIN_LIN = [99.11279586382828, 8.725345584936761e-7, -13.29111342420592, -13.291113424204369, -4.229888446172225e-5, -99.11279586381949, -6.486786105486253e-6, 99.99999999999108, -4.180763746308713e-5];

const rain = (x: number, extra: Sys = {}): Sys => ({
    name: "drops",
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: true,
    maxParticles: 50,
    lifetime: { mode: "range", min: 6.5, max: 7 },
    startSize: { mode: "range", min: 80, max: 100 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 0.65 }, bursts: [] },
    gravity: 0,
    pos: [x, -51],
    rot: 0,
    storyExact: true,
    storyNeeds: ["culling", "spawn3"],
    spawn3: { type: -1, lin: LEFT_RAIN_LIN, unit: 100, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [1, 1, 1], pos: [0, 0, 0], radius: 0, thickness: 0, arc: 360, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 },
    culling: { pause: false, grow: [0, f(0.71)], life: 7 },
    ...extra,
});

/** A seeded `Math.random`, so two loads draw the same sequence. */
function seeded(seed: number): () => void {
    let s = seed >>> 0;
    const spy = vi.spyOn(Math, "random").mockImplementation(() => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 2 ** 32;
    });
    return () => spy.mockRestore();
}

async function staged(systems: Sys[], view: unknown = true): Promise<{ update: (dt: number) => void; emitters: AnyE[]; shift: PIXI.Container }> {
    const data = { textureCount: 1, textures: ["0.png"], textureWrap: [0], textureSampler: [[1, 0, 0]], skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        if (!got) throw new Error("nothing loaded");
        const scene = new PIXI.Container();
        (scene as { storyView?: unknown }).storyView = view;
        scene.scale.set(0.37, 0.61);
        const shift = new PIXI.Container();
        scene.addChild(shift);
        shift.addChild(got.background, got.foreground);
        return { update: (dt) => got.update(dt), emitters: w.__psRegs[0]?.emitters ?? [], shift };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const live = (e: AnyE): number => e.liveCount();
const places = (e: AnyE): number[][] => (e.pool as AnyE[]).filter((p) => p.sprite.visible).map((p) => [p.x, p.y, p.age]);

describe("the scene culler's test of a renderer box", () => {
    it("is the camera's six executed planes at the reference screen", () => {
        expect(WORK.CULL_PLANES.map((p) => p.map(bits))).toEqual(executed.planes);
    });

    it("lists exactly the boxes the engine's filter lists, edges and the 1e-5 point boxes included", () => {
        expect(executed.boxes.length).toBe(600);
        const got = executed.boxes.map(([c, e]) => WORK.cullListed(c as number[], e as number[]));
        expect(got).toEqual(executed.boxes.map((b) => b[2]));
        expect(got.filter(Boolean).length).toBeGreaterThan(100);
        expect(got.filter((g) => !g).length).toBeGreaterThan(100);
    });

    it("grows a live box by the pivot then by size in single precision, and gives an empty system the 1e-5 point at its origin", () => {
        const unit = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        expect(WORK.cullLocalBox([], unit, [5, 6, 7], [1, 2])).toEqual([[-1e-5, -1e-5, -1e-5].map(f), [1e-5, 1e-5, 1e-5].map(f)]);
        const [lo, hi] = WORK.cullLocalBox(
            [
                { x: 1.1, y: -2, z: 0.3 },
                { x: 4, y: 3 },
            ],
            unit,
            [0, 0, 0],
            [0.2, 0.71],
        );
        expect(lo.map(bits)).toEqual([f(f(f(1.1) - f(0.2)) - f(0.71)), f(f(-2 - f(0.2)) - f(0.71)), f(f(0 - f(0.2)) - f(0.71))].map(bits));
        expect(hi.map(bits)).toEqual([f(f(4 + f(0.2)) + f(0.71)), f(f(3 + f(0.2)) + f(0.71)), f(f(f(0.3) + f(0.2)) + f(0.71))].map(bits));
        const hundredth = [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01];
        expect(WORK.cullLocalBox([{ x: 210, y: 50, z: -40 }], hundredth, [10, 0, 0], [0, 0])).toEqual([[2, 0.5, -0.4].map(f), [2, 0.5, -0.4].map(f)]);
    });

    it("carries a box through the system's frame and the canvas: one canvas px is 0.01 world units, y up, the canvas at z 90", () => {
        const at = (half: number) =>
            WORK.cullWorldBox(
                [
                    [-half, -half, -half],
                    [half, half, half],
                ],
                [100, 0, 0, 0, 100, 0, 0, 0, 100],
                [-704, -51, 0],
                { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
            );
        const [c, e] = at(1);
        expect(c).toEqual([f(-7.04), f(-0.51), 90]);
        expect(e).toEqual([1, 1, 1]);
        expect(WORK.cullListed(c, e)).toBe(true);
        const [c2, e2] = at(0.5);
        expect(e2).toEqual([0.5, 0.5, 0.5]);
        expect(WORK.cullListed(c2, e2)).toBe(false);
        const [, mirrored] = WORK.cullWorldBox(
            [
                [-1, -2, -3],
                [1, 2, 3],
            ],
            [-100, 0, 0, 0, 100, 0, 0, 0, -100],
            [0, 0, 0],
            { a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 0 },
        );
        expect(mirrored).toEqual([1, 2, 3]);
    });
});

describe("a story system culled by its particles' box", () => {
    it("left of the reference view and empty when it starts, it is culled from the end of its first frame and never emits", async () => {
        const { update, emitters } = await staged([rain(-704)]);
        let ever = 0;
        for (let k = 0; k < 900; k++) {
            update(SIM_STEP);
            ever = Math.max(ever, live(emitters[0]));
        }
        expect(ever).toBe(0);
        expect(emitters[0].time).toBeCloseTo(SIM_STEP, 12);
    });

    it("takes its place from the engine's transform words when the stage poses them, not from the container chain", async () => {
        const l2w = [0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => f(LEFT_RAIN_LIN[3 * i + j] / 100)));
        const eventual = async (x: number, place: number[]) => {
            const { update, emitters } = await staged([rain(x)]);
            emitters[0].data.storyWords = { l2w, w2l: l2w, scale: [1, 1, 1], pos: place.map(f) };
            let ever = 0;
            for (let k = 0; k < 900; k++) {
                update(SIM_STEP);
                ever = Math.max(ever, live(emitters[0]));
            }
            return ever;
        };
        expect(await eventual(-560, [-60, 0, 90])).toBe(0);
        expect(await eventual(-704, [0, 0, 90])).toBeGreaterThan(3);
    });

    it("the same system without the block, or with its origin on screen, emits from the first drop on", async () => {
        for (const sys of [rain(-704, { culling: null }), rain(-560)]) {
            const { update, emitters } = await staged([sys]);
            let ever = 0;
            for (let k = 0; k < 900; k++) {
                update(SIM_STEP);
                ever = Math.max(ever, live(emitters[0]));
            }
            expect(ever).toBeGreaterThan(3);
        }
    });

    it("on screen it steps and draws exactly as a system without the block, frame for frame", async () => {
        const runs: number[][][][] = [];
        for (const culling of [{ pause: false, grow: [0, f(0.71)], life: 7 }, null]) {
            const restore = seeded(91);
            try {
                const { update, emitters } = await staged([rain(-300, { culling })]);
                const frames: number[][][] = [];
                for (let k = 0; k < 600; k++) {
                    update(SIM_STEP);
                    frames.push(places(emitters[0]));
                }
                runs.push(frames);
            } finally {
                restore();
            }
        }
        expect(runs[0].flat().length).toBeGreaterThan(100);
        expect(runs[0]).toEqual(runs[1]);
    });

    it("an operator system or a box off the effect canvas' story view is never culled", async () => {
        for (const [sys, view] of [
            [rain(-704, { storyExact: false }), true],
            [rain(-704), { x: 0, y: 0, k: 1 }],
        ] as [Sys, unknown][]) {
            const { update, emitters } = await staged([sys], view);
            let ever = 0;
            for (let k = 0; k < 900; k++) {
                update(SIM_STEP);
                ever = Math.max(ever, live(emitters[0]));
            }
            expect(ever).toBeGreaterThan(0);
        }
    });

    it("its frozen box rides the transform: listed again, PauseAndCatchup simulates the time since its first frame in the pre-roll's steps and owes the rest", async () => {
        const { update, emitters, shift } = await staged([rain(-704)]);
        const e = emitters[0];
        for (let k = 1; k <= 30; k++) {
            if (k === 30) shift.position.x = 300;
            update(SIM_STEP);
            if (k < 30) expect(e.time, `frame ${k}`).toBeCloseTo(SIM_STEP, 12);
        }
        const gap = f(f(29 * SIM_STEP) % f(5));
        const warm = WORK.storyWarmSteps(gap, 5, 1);
        expect(warm.steps.length).toBeGreaterThan(10);
        const want = warm.steps.reduce((t, h) => t + h, SIM_STEP);
        expect(e.time).toBeCloseTo(want, 9);
        expect(e.owed).toBe(warm.left);
        update(SIM_STEP);
        expect(e.owed).toBeUndefined();
        expect(e.time).toBeCloseTo(want + SIM_STEP + warm.left, 6);
    });

    it("a looping system catches up only the culled time modulo its duration", async () => {
        const { update, emitters, shift } = await staged([rain(-704, { duration: 0.2 })]);
        for (let k = 1; k <= 30; k++) {
            if (k === 30) shift.position.x = 300;
            update(SIM_STEP);
        }
        const gap = f(f(29 * SIM_STEP) % f(0.2));
        const warm = WORK.storyWarmSteps(gap, 0.2, 1);
        expect(gap).toBeLessThan(0.1);
        expect(emitters[0].time).toBeCloseTo(
            warm.steps.reduce((t, h) => t + h, SIM_STEP),
            9,
        );
        expect(emitters[0].owed).toBe(warm.left);
    });

    it("under Pause it comes back where it stopped, the culled time lost", async () => {
        const { update, emitters, shift } = await staged([rain(-704, { culling: { pause: true, grow: [0, f(0.71)], life: 7 } })]);
        for (let k = 1; k <= 30; k++) {
            if (k === 30) shift.position.x = 300;
            update(SIM_STEP);
        }
        expect(emitters[0].time).toBeCloseTo(SIM_STEP, 12);
        update(SIM_STEP);
        expect(emitters[0].time).toBeCloseTo(2 * SIM_STEP, 12);
    });

    it("a one-shot whose time ran out while culled is cleared and stopped when listed again", async () => {
        const once = rain(-704, { looping: false, duration: 1, culling: { pause: false, grow: [0, f(0.71)], life: 1 } });
        const { update, emitters, shift } = await staged([once]);
        for (let k = 1; k <= 200; k++) {
            if (k === 200) shift.position.x = 300;
            update(SIM_STEP);
        }
        expect(emitters[0].container.renderable).toBe(false);
        const t = emitters[0].time;
        for (let k = 0; k < 30; k++) update(SIM_STEP);
        expect(emitters[0].time).toBe(t);
        expect(live(emitters[0])).toBe(0);
    });

    it("a system that leaves the view with its particles is culled the frame after its last listed one", async () => {
        const restore = seeded(7);
        try {
            const { update, emitters, shift } = await staged([rain(-300, { emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] }, lifetime: { mode: "const", v: 50 } })]);
            const e = emitters[0];
            update(SIM_STEP);
            update(SIM_STEP);
            expect(live(e)).toBe(3);
            shift.position.x = -3000;
            update(SIM_STEP);
            const t = e.time;
            expect(t).toBeCloseTo(3 * SIM_STEP, 12);
            for (let k = 0; k < 10; k++) update(SIM_STEP);
            expect(e.time).toBe(t);
            expect(live(e)).toBe(3);
        } finally {
            restore();
        }
    });
});
