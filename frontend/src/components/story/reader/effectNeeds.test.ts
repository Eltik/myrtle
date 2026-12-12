import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

vi.mock("pixi.js", async (real) => {
    const PIXI = await real<typeof import("pixi.js")>();
    class Application {
        view = document.createElement("canvas");
        stage = new PIXI.Container();
        renderer = {
            resize: () => {},
            render: () => {},
            gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771 },
            state: {
                blendModes: [
                    [1, 771],
                    [1, 1],
                    [1, 1],
                ],
            },
        };
        destroy() {}
    }
    return { ...PIXI, Application };
});

const { EffectStage } = await import("./effectStage");
const { runtimeStoryFeatures, storyNeedCounters } = await import("./storyNeeds");

const EFFECT = "/spine/avg/effects/background/avg_needs_01/avg_needs_01[particles].json";

const system = (name: string, storyNeeds?: string[]) => ({
    name,
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: true,
    maxParticles: 50,
    lifetime: { mode: "const", v: 3 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 5 }] },
    pos: [0, 0],
    rot: 0,
    ...(storyNeeds ? { storyNeeds } : {}),
});

type Probe = { sys: number; live: number }[];
type Inst = { ready?: boolean; loaded: { probe(): Probe } | null; mainIdx: number[] };

async function play(systems: object[], cue: Partial<BgEffect> = {}, anim?: object) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems, effect: {}, ...(anim ? { anim } : {}) };
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:needs/${blobs.size}`;
            blobs.set(u, b);
            return u;
        },
        revokeObjectURL: () => {},
    });
    vi.stubGlobal("fetch", async (u: string) => {
        const blob = blobs.get(String(u));
        if (blob) return new Response(await blob.text());
        return String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]));
    });
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
    const effect: BgEffect = { name: "$eb_needs", url: EFFECT, stem: "avg_needs_01", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0, ...cue };
    stage.sync([effect]);
    const inst = () => (stage as unknown as { instances: Map<number, Inst> }).instances.get(1);
    for (let i = 0; i < 200 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
    const clocked = stage as unknown as { last: number; tick(now: number): void };
    clocked.last = 0;
    for (let f = 1; f <= 30; f++) clocked.tick((f * 1000) / 60);
    const it = inst();
    const live = new Map<number, number>();
    for (const e of it?.loaded?.probe() ?? []) live.set(it?.mainIdx[e.sys] ?? e.sys, e.live);
    stage.destroy();
    return live;
}

describe("the effect loader holds back a system whose story needs the runtime lacks", () => {
    beforeEach(() => {
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        );
        vi.stubGlobal("requestAnimationFrame", () => 1);
        vi.stubGlobal("cancelAnimationFrame", () => {});
    });
    afterEach(() => vi.unstubAllGlobals());

    it("an unknown need emits nothing and is counted, while its neighbour draws", async () => {
        const before = storyNeedCounters.silenced;
        const need = storyNeedCounters.byNeed.featureNoRuntimeHas ?? 0;
        const live = await play([system("plain"), system("held", ["featureNoRuntimeHas"])]);
        expect(live.get(0)).toBeGreaterThan(5);
        expect(live.get(1)).toBe(0);
        expect(storyNeedCounters.silenced - before).toBe(1);
        expect((storyNeedCounters.byNeed.featureNoRuntimeHas ?? 0) - need).toBe(1);
    });

    it.each(["ramTrail", "anchorRam"])("a %s system is held whole, head and all, until the runtime lists the need", async (need) => {
        const provided = runtimeStoryFeatures().has(need);
        const live = await play([system("plain"), system("ram", [need])]);
        expect(live.get(0)).toBeGreaterThan(5);
        expect(live.get(1)).toBe(provided ? live.get(0) : 0);
    });

    it("a flipped cue holds a system whose Local velocity came without its depth, and draws one that has it", async () => {
        const cue = {
            pos3: [0, 0, 0],
            axes3: [
                [1, 0, 0],
                [0, 1, 0],
            ],
            dir3: null,
            localQuad: false,
        };
        const flat = { ...system("flat"), cue, velocityOverLife: { x: 30, y: 4, space: "screen" } };
        const deep = { ...system("deep"), cue, velocityOverLife: { x: 30, y: 4, space: "screen", v3: [30, 4, 9] } };
        const before = storyNeedCounters.byNeed.turnDepth ?? 0;
        const live = await play([flat, deep], { turn: [0, 180, 0] });
        expect(live.get(0)).toBe(0);
        expect(live.get(1)).toBeGreaterThan(5);
        expect((storyNeedCounters.byNeed.turnDepth ?? 0) - before).toBe(1);
        const straight = await play([flat, deep]);
        expect(straight.get(0)).toBe(straight.get(1));
        expect(straight.get(0)).toBeGreaterThan(5);
    });

    it("a turned cue draws a fold it can take back to its frame and holds one it cannot; a Velocity quad for the plain builder is dark at rest", async () => {
        const cue = {
            pos3: [0, 0, 0],
            axes3: [
                [1, 0, 0],
                [0, 1, 0],
            ],
            dir3: null,
            localQuad: true,
        };
        const fold = { ...system("fold"), cue, stepAge: true, foldFrame: [1, 0, 0, 0, 1, 0, 0, 0, 1], foldTurn: 0 };
        const lean = { ...system("lean"), cue, stepAge: true };
        const before = { ...storyNeedCounters.byNeed };
        const live = await play([fold, lean], { turn: [50, 80, 0] });
        expect(live.get(0)).toBeGreaterThan(5);
        expect(live.get(1)).toBe(0);
        expect((storyNeedCounters.byNeed.turnFold ?? 0) - (before.turnFold ?? 0)).toBe(1);
        const about = await play([fold, lean], { turn: [0, 0, 70] });
        expect(about.get(1)).toBe(about.get(0));
        expect(about.get(1)).toBeGreaterThan(5);
        const along = await play([system("plain"), { ...system("along"), alignVelocity: true }, { ...system("along3"), alignVelocity: true, turn3D: true }]);
        expect([along.get(1), along.get(2)]).toEqual([0, along.get(0)]);
        expect((storyNeedCounters.byNeed.velocityPlain ?? 0) - (before.velocityPlain ?? 0)).toBe(1);
        expect((storyNeedCounters.byNeed.turnFold ?? 0) - (before.turnFold ?? 0)).toBe(1);
    });

    it("a clip track the reader cannot read as Unity does holds every system of its effect", async () => {
        const anim = (held?: string) => ({
            textures: [],
            textureWrap: [],
            nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            animators: [],
            clips: [{ name: "start", length: 1, loop: false, tracks: [{ node: 0, prop: "pos", keys: [[[0, 0]], null, null], ...(held ? { held } : {}) }] }],
        });
        const before = storyNeedCounters.byNeed.clipDense ?? 0;
        const held = await play([system("a"), system("b")], {}, anim("clipDense"));
        expect([held.get(0), held.get(1)]).toEqual([0, 0]);
        expect((storyNeedCounters.byNeed.clipDense ?? 0) - before).toBe(2);
        const free = await play([system("a"), system("b")], {}, anim());
        expect(free.get(0)).toBeGreaterThan(5);
        expect(free.get(1)).toBeGreaterThan(5);
    });

    it("a need the runtime lists draws, and nothing is counted", async () => {
        const listed = [...runtimeStoryFeatures()];
        expect(listed.length).toBeGreaterThan(0);
        const before = storyNeedCounters.silenced;
        const live = await play([system("plain"), system("listed", [listed[0]])]);
        expect(live.get(1)).toBe(live.get(0));
        expect(live.get(1)).toBeGreaterThan(5);
        expect(storyNeedCounters.silenced).toBe(before);
    });
});
