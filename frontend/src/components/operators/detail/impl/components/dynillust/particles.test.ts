import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import type { ICone3d, IDriftable, IWorldSpaceState } from "./particles";

// The module builds `PIXI.Texture.WHITE` at load, which paints a 2D canvas; jsdom has
// no canvas backend, so hand it a context that accepts the two calls and draws nothing.
HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { holdWorldSpace, loadParticles, particleCensus } = await import("./particles");

/** A container stand-in: `holdWorldSpace` reads only the local transform. */
function containerAt(m: PIXI.Matrix): PIXI.Container {
    return { transform: { updateLocalTransform: () => {}, localTransform: m } } as unknown as PIXI.Container;
}

/** `toEqual` tells -0 from 0, and the Y flip produces -0; adding 0 folds it. */
const plain = (xs: number[] | undefined) => xs?.map((v) => v + 0);

describe("holdWorldSpace", () => {
    it("moves every trail point of a world-space particle and leaves its ages alone", () => {
        const st: IWorldSpaceState = { prev: new PIXI.Matrix() };
        // History is `[x, y, age]` triples, newest first, Y-up.
        const p: IDriftable = { x: 0, y: 0, vx: 0, vy: 0, hist: [0, 0, 0, 5, 5, 0.1, 9, -3, 0.2] };
        // The emitter moved 10 px right since the last frame; the particle must hold
        // its screen position, so in the container's frame it moves 10 px left.
        holdWorldSpace(containerAt(new PIXI.Matrix().translate(10, 0)), st, [p]);
        expect(p.x).toBeCloseTo(-10);
        expect(p.y).toBeCloseTo(0);
        expect(plain(p.hist)).toEqual([-10, 0, 0, -5, 5, 0.1, -1, -3, 0.2]);
    });

    it("flips Y between the particle's Y-up frame and Pixi's Y-down one", () => {
        const st: IWorldSpaceState = { prev: new PIXI.Matrix() };
        const p: IDriftable = { x: 1, y: 2, vx: 0, vy: 1, hist: [1, 2, 0.5] };
        // Pixi +4 in Y is DOWN, so a Y-up particle must rise by 4 to hold still.
        holdWorldSpace(containerAt(new PIXI.Matrix().translate(0, 4)), st, [p]);
        expect(p.y).toBeCloseTo(6);
        expect(p.vy).toBeCloseTo(1);
        expect(plain(p.hist)).toEqual([1, 6, 0.5]);
    });
});

/** One untextured mesh system: the only kind that builds without a texture fetch. */
function meshSystem(name: string) {
    return {
        name,
        blend: "normal",
        renderMode: "mesh",
        mesh: { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] },
        tex: null,
        duration: 1,
        looping: true,
        maxParticles: 4,
        lifetime: { mode: "const", v: 1 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: 10 }, bursts: [] },
        pos: [0, 0],
        rot: 0,
    };
}

describe("particleCensus", () => {
    it("still reports a composite's systems after it is destroyed", async () => {
        const data = { textureCount: 0, textures: [], skeletonScale: 0.01, systems: [meshSystem("a"), meshSystem("b")] };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(data)));
        try {
            const before = particleCensus().length;
            const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
            expect(loaded).not.toBeNull();
            loaded?.update(0.5);
            const live = particleCensus()[before];
            expect(live.emitters).toBe(2);
            loaded?.destroy();
            const after = particleCensus()[before];
            expect(after).toEqual(live);
            expect(after.systems.map((s) => s.sys)).toEqual([0, 1]);
        } finally {
            vi.unstubAllGlobals();
        }
    });
});

/** Mulberry32: a seeded stand-in for `Math.random`. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

type Live = { x: number; y: number; vx: number; vy: number; life: number; size: number; rot: number; rand: number };
type Emit = { pool?: (Live & { sprite: { visible: boolean } })[]; particles?: Live[]; container?: { children: unknown[]; position: { set(x: number, y: number): void } } };

const RAM = {
    kind: "dissolve",
    mainTex: 0,
    mainST: [1, 1, 0, 0],
    ramTex: null,
    ramST: [1, 1, 0, 0],
    disturbTex: null,
    disturbST: [1, 1, 0, 0],
    dissolveTex: null,
    dissolveST: [1, 1, 0, 0],
    mainColor: [1, 1, 1, 1],
    opacity: 1,
    borderWidth: 0,
    amount: 0,
    intensityU: 0,
    intensityV: 0,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 0,
    mainSpeed: [0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
};

/** Build `systems` through the real loader (one stand-in texture, decoded to nothing) and hand back its emitters. */
async function emittersOf(systems: object[]) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: Emit[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    try {
        const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
        return { loaded, emitters: w.__psRegs[0]?.emitters ?? [] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

function liveOf(e: Emit): Live[] {
    const all = e.particles ?? (e.pool ?? []).filter((p) => p.sprite.visible);
    return all.map((p) => ({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, life: p.life, size: p.size, rot: p.rot, rand: p.rand }));
}

/** Run `systems` for `frames` 30 Hz frames on a seeded `Math.random`: every live particle, and the number of draws. */
async function spawnTrace(systems: object[], frames = 45, seed = 7, move = false) {
    const { loaded, emitters } = await emittersOf(systems);
    const next = seeded(seed);
    let draws = 0;
    const spy = vi.spyOn(Math, "random").mockImplementation(() => {
        draws++;
        return next();
    });
    try {
        for (let i = 0; i < frames; i++) {
            if (move) for (const e of emitters) e.container?.position.set(4 * i, -2 * i);
            loaded?.update(1 / 30);
        }
        const order = emitters.map((e) => (e.pool && e.container ? e.container.children.map((c) => e.pool?.findIndex((p) => p.sprite === c)).join(",") : ""));
        return { draws, live: emitters.map(liveOf), order, kinds: emitters.map((e) => (e as { constructor: { name: string } }).constructor.name) };
    } finally {
        spy.mockRestore();
        loaded?.destroy();
    }
}

const base = {
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 2,
    looping: true,
    maxParticles: 40,
    lifetime: { mode: "range", min: 0.5, max: 1.5 },
    startSize: { mode: "range", min: 10, max: 30 },
    startSpeed: { mode: "range", min: 50, max: 150 },
    startRotation: { mode: "range", min: 0, max: 90 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 5 }] },
    pos: [12, -7],
    rot: 20,
};
const SHAPES = [
    { type: "cone", radius: 25, radiusThickness: 0.6, angleDeg: 30, arcDeg: 300, scale: [1.5, 0.5], posOffset: [3, 4], rotDeg: 10 },
    { type: "circle", radius: 40, arcDeg: 360, radiusThickness: 1 },
    { type: "box", box: [100, 20] },
    { type: "edge", radius: 50 },
];

/** FNV-1a over the raw IEEE-754 bits of every value, so -0, NaN payloads and any reordered float operation change it. */
class Bits {
    private h = 0x811c9dc5;
    private readonly f = new Float64Array(1);
    private readonly u = new Uint32Array(this.f.buffer);
    word(w: number): void {
        for (let s = 0; s < 32; s += 8) this.h = Math.imul(this.h ^ ((w >>> s) & 0xff), 0x01000193) >>> 0;
    }
    num(v: number): void {
        this.f[0] = v;
        this.word(this.u[0]);
        this.word(this.u[1]);
    }
    val(v: unknown): void {
        if (typeof v === "number") {
            this.word(1);
            this.num(v);
        } else if (typeof v === "boolean") this.word(v ? 2 : 3);
        else if (v === null || v === undefined) this.word(4);
        else this.word(5);
    }
    list(v: ArrayLike<number> | null | undefined): void {
        if (!v) {
            this.word(6);
            return;
        }
        this.word(7);
        this.word(v.length);
        for (let i = 0; i < v.length; i++) this.num(v[i]);
    }
    get hex(): string {
        return this.h.toString(16).padStart(8, "0");
    }
}

type PinSprite = { visible: boolean; x: number; y: number; alpha: number; rotation: number; scale: { x: number; y: number }; tint: number; zIndex: number };
type PinParticle = { x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; rot: number; rand: number; aspectY?: number; sprite?: PinSprite; hist?: number[]; trailPts?: { x: number; y: number }[]; rope?: { visible: boolean } };
type PinEmitter = {
    container?: { sortableChildren: boolean; children: { zIndex: number }[]; position: { set(x: number, y: number): void } };
    trailLayer?: { zIndex: number; children: unknown[] } | null;
    pool?: PinParticle[];
    particles?: PinParticle[];
    posData?: Float32Array;
    colData?: Float32Array;
    uvData?: Float32Array;
    customData?: Float32Array;
    custom2Data?: Float32Array;
};
type PinModule = { loadParticles: (url: string, base: string) => Promise<{ update(dt: number): void; destroy(): void } | null> };

/** One frame of an emitter: its sorting flag, child order and zIndex, every pooled particle with its sprite and trail, the Ram particles and vertex buffers. */
function pinFrame(b: Bits, e: PinEmitter): void {
    const c = e.container;
    b.val(c?.sortableChildren);
    if (e.pool && c) {
        b.list(c.children.map((ch) => (ch === e.trailLayer ? -1 : (e.pool ?? []).findIndex((p) => p.sprite === ch))));
        b.list(c.children.map((ch) => ch.zIndex));
        for (const p of e.pool) {
            const s = p.sprite;
            for (const v of [p.x, p.y, p.vx, p.vy, p.age, p.life, p.size, p.rot, p.rand, p.aspectY, s?.visible, s?.x, s?.y, s?.alpha, s?.rotation, s?.scale.x, s?.scale.y, s?.tint, s?.zIndex, p.rope?.visible]) b.val(v);
            b.list(p.hist);
            b.list(p.trailPts?.flatMap((q) => [q.x, q.y]));
        }
        if (e.trailLayer) for (const v of [e.trailLayer.zIndex, e.trailLayer.children.length]) b.val(v);
    }
    if (e.particles) {
        for (const p of e.particles) for (const v of [p.x, p.y, p.vx, p.vy, p.age, p.life, p.size, p.rot, p.rand]) b.val(v);
        for (const k of ["posData", "colData", "uvData", "customData", "custom2Data"] as const) b.list(e[k]);
    }
}

/** `sys` alone for `frames` frames on a seeded `Math.random`: jittered steps, a held frame every 17th, and a moved emitter that teleports at frame 121. Hashes every frame into `b`; returns the draws. */
async function pinRun(mod: PinModule, sys: object, move: boolean, b: Bits, frames = 200, seed = 1234): Promise<number> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: PinEmitter[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    let loaded: Awaited<ReturnType<PinModule["loadParticles"]>> = null;
    try {
        loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
    const emitters = w.__psRegs[0]?.emitters ?? [];
    const next = seeded(seed);
    let draws = 0;
    const spy = vi.spyOn(Math, "random").mockImplementation(() => {
        draws++;
        return next();
    });
    try {
        for (let i = 0; i < frames; i++) {
            if (move) for (const e of emitters) e.container?.position.set(4 * i + (i > 120 ? 300 : 0), -2 * i + 0.5 * Math.sin(i));
            loaded?.update(i % 17 === 5 ? 0 : 1 / 30 + (i % 7) * 0.001);
            b.word(emitters.length);
            for (const e of emitters) pinFrame(b, e);
            b.word(draws);
        }
    } finally {
        spy.mockRestore();
        loaded?.destroy();
    }
    return draws;
}

const PIN_NOISE = { strength: 20, frequency: 0.5, scrollSpeed: 0.3, octaves: 2, sizeAmount: 0.5, rotationAmount: 0.5 };
const PIN_TRAIL = { tex: null, blend: "additive", ratio: 0.7, lifetime: 0.4, minVertexDistance: 2, dieWithParticles: true, worldSpace: false, widthOverTrail: 1, sizeAffectsWidth: true };
const PIN_MESH = { tex: null, renderMode: "mesh", mesh: { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] } };
const PIN_SH = {
    cone: { type: "cone", radius: 25, radiusThickness: 0.6, angleDeg: 30, arcDeg: 300, scale: [1.5, 0.5], posOffset: [3, 4], rotDeg: 10 },
    cone0: { type: "cone", radius: 0, angleDeg: 0 },
    circle: { type: "circle", radius: 40, arcDeg: 360, radiusThickness: 1 },
    sphere: { type: "sphere", radius: 30, radiusThickness: 0.2 },
    box: { type: "box", box: [100, 20] },
    edge: { type: "edge", radius: 50 },
};
/** Every default-path branch the opt-in fields sit beside, still: shapes, emitDir, noise, trails, a ribbon, sub-rate bursts, clamp, one-shot, Ram and mesh. */
const PIN_STILL: object[] = [
    ...Object.values(PIN_SH).map((shape) => ({ ...base, shape })),
    { ...base, shape: undefined },
    { ...base, emitDir: [0.6, 0.8], shape: PIN_SH.cone },
    { ...base, shape: PIN_SH.circle, noise: PIN_NOISE },
    { ...base, shape: PIN_SH.cone, trail: PIN_TRAIL },
    { ...base, shape: PIN_SH.box, trail: { ...PIN_TRAIL, mode: "ribbon", ratio: 1 } },
    {
        ...base,
        emission: {
            enabled: true,
            rate: { mode: "const", v: 3.3 },
            bursts: [
                { t: 0, count: 7 },
                { t: 1.1, count: 4 },
            ],
        },
        shape: PIN_SH.cone,
    },
    { ...base, velocityClamp: { dampen: 0.3, magnitude: { mode: "const", v: 40 } }, velocityOverLife: { x: 10, y: -20 }, shape: PIN_SH.cone },
    { ...base, looping: false, duration: 1, shape: PIN_SH.edge },
    { ...base, prewarm: true, shape: PIN_SH.circle },
    ...[PIN_SH.cone, PIN_SH.circle, PIN_SH.box, PIN_SH.edge, undefined].map((shape) => ({ ...base, ram: RAM, shape })),
    { ...base, ram: RAM, shape: PIN_SH.cone, noise: PIN_NOISE },
    { ...base, ram: RAM, emission: { enabled: true, rate: { mode: "const", v: 2.7 }, bursts: [{ t: 0.5, count: 6 }] }, shape: PIN_SH.box },
    { ...base, ...PIN_MESH, shape: PIN_SH.cone },
];
/** The same on a moving emitter: World and Local, rate over distance, a World trail, Ram and mesh. */
const PIN_MOVING: object[] = [
    { ...base, simulationSpace: "world", shape: PIN_SH.cone, noise: PIN_NOISE },
    { ...base, simulationSpace: "world", shape: PIN_SH.box },
    { ...base, simulationSpace: "local", shape: PIN_SH.edge },
    { ...base, simulationSpace: "world", shape: PIN_SH.circle, trail: PIN_TRAIL },
    { ...base, rateOverDistance: { mode: "const", v: 0.2 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, simulationSpace: "world", shape: PIN_SH.circle },
    { ...base, ram: RAM, simulationSpace: "world", shape: PIN_SH.circle, noise: PIN_NOISE },
    { ...base, ...PIN_MESH, simulationSpace: "world", shape: PIN_SH.circle, noise: PIN_NOISE },
];
/** Run with `?prewarm=1`, which the module reads once at load. */
const PIN_PREWARM: [object, boolean][] = [
    [{ ...base, prewarm: true, shape: PIN_SH.circle, trail: PIN_TRAIL }, false],
    [{ ...base, ram: RAM, prewarm: true, emission: { enabled: true, rate: { mode: "const", v: 2.7 }, bursts: [{ t: 0.5, count: 6 }] }, shape: PIN_SH.box }, false],
    [{ ...base, prewarm: true, simulationSpace: "world", shape: PIN_SH.box }, true],
];

async function pinAll(mod: PinModule, systems: object[], move: boolean): Promise<{ hex: string; draws: number[] }> {
    const b = new Bits();
    const draws: number[] = [];
    for (const s of systems) draws.push(await pinRun(mod, s, move, b));
    return { hex: b.hex, draws };
}

/** The module loaded fresh under `query`, which it reads once at load. */
async function pinModuleAt(query: string): Promise<PinModule> {
    const at = window.location.href;
    window.history.replaceState(null, "", query);
    vi.resetModules();
    try {
        return (await import("./particles")) as unknown as PinModule;
    } finally {
        window.history.replaceState(null, "", at);
    }
}

async function pinPrewarm(load: () => Promise<PinModule>): Promise<{ hex: string; draws: number[] }> {
    const at = window.location.href;
    window.history.replaceState(null, "", "/?prewarm=1");
    vi.resetModules();
    try {
        const mod = await load();
        const b = new Bits();
        const draws: number[] = [];
        for (const [s, move] of PIN_PREWARM) draws.push(await pinRun(mod, s, move, b));
        return { hex: b.hex, draws };
    } finally {
        window.history.replaceState(null, "", at);
    }
}

// Digests generated from the HEAD particles.ts, before the story opt-in fields existed. They hash raw
// float64 bits, and the transcendental Math results differ in the last bit between the arm64 Macs they
// were made on and CI's x64 ubuntu runners (same draw counts, different bits), so each has its own.
const PIN_HEX: Partial<Record<string, { moving: string; still: string; prewarm: string }>> = {
    arm64: { moving: "29c8860d", still: "a54e6b06", prewarm: "6dba44b2" },
    x64: { moving: "fa07c144", still: "2e8dc266", prewarm: "ad31af10" },
};

function pinHex(which: "moving" | "still" | "prewarm"): string | undefined {
    return PIN_HEX[process.arch]?.[which];
}

describe("default path pins", () => {
    it("a moving emitter with none of the opt-in fields runs bit for bit as before them, 200 frames", async () => {
        const got = await pinAll({ loadParticles }, PIN_MOVING, true);
        expect(got.draws).toEqual([2016, 2016, 1792, 1792, 1344, 1568, 1568]);
        expect(got.hex, `default path digest on ${process.arch}`).toBe(pinHex("moving"));
    });

    it("a still emitter with none of the opt-in fields spawns, moves, draws and orders bit for bit as before them, 200 frames", async () => {
        const got = await pinAll({ loadParticles }, PIN_STILL, false);
        expect(got.draws).toEqual([2016, 2016, 1568, 1568, 2016, 1792, 1120, 2240, 1568, 2240, 2016, 558, 2016, 272, 1568, 1792, 1568, 1792, 1568, 1344, 1792, 336, 2016]);
        expect(got.hex, `default path digest on ${process.arch}`).toBe(pinHex("still"));
    });

    it("the colour table revert leaves both digests where they were", async () => {
        const mod = await pinModuleAt("/?colortable=0");
        expect((await pinAll(mod, PIN_MOVING, true)).hex, `moving on ${process.arch}`).toBe(pinHex("moving"));
        expect((await pinAll(mod, PIN_STILL, false)).hex, `still on ${process.arch}`).toBe(pinHex("still"));
    }, 60000);

    it("prewarm, which the module reads once at load, runs bit for bit as before the opt-in fields", async () => {
        const got = await pinPrewarm(async () => (await import("./particles")) as unknown as PinModule);
        expect(got.draws).toEqual([2336, 424, 2646]);
        expect(got.hex, `default path digest on ${process.arch}`).toBe(pinHex("prewarm"));
    }, 60000);
});

type Spawner = Emit & { spawn(): void; free?: unknown[] };

/** `n` births from the emitter's own `spawn`, each particle recycled once read. */
function births(e: Spawner, n: number): Live[] {
    const out: Live[] = [];
    const read = (p: Live) => out.push({ x: p.x, y: p.y, vx: p.vx, vy: p.vy, life: p.life, size: p.size, rot: p.rot, rand: p.rand });
    if (e.particles) {
        for (let i = 0; i < n; i++) {
            e.spawn();
            const p = e.particles.pop();
            if (p) read(p);
        }
        return out;
    }
    const pool = e.pool ?? [];
    const free = e.free ?? [];
    e.spawn();
    const p0 = pool[pool.length - 1];
    read(p0);
    for (let i = 1; i < n; i++) {
        free.push(p0);
        e.spawn();
        if (free.length === 0) read(p0);
        else free.pop();
    }
    return out;
}

const DEG = Math.PI / 180;
type V3 = [number, number, number];
const ID: [V3, V3] = [
    [1, 0, 0],
    [0, 1, 0],
];
const INPLANE: [V3, V3] = [
    [0, 0, 1],
    [0, 1, 0],
];
function cone3d(over: Partial<ICone3d>): ICone3d {
    return {
        angleDeg: 45,
        radius: 10,
        radiusThickness: 1,
        arcDeg: 360,
        length: 0,
        emitFrom: "base",
        randomDirection: 0,
        spherize: 0,
        disc: [
            [1, 0],
            [0, 1],
        ],
        axes: ID,
        origin: [0, 0],
        ...over,
    };
}
const coneSys = (c: ICone3d, ram = false) => ({ ...base, rot: 0, pos: [0, 0], maxParticles: 1000, startSpeed: { mode: "const", v: 100 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, shape: { type: "cone", angleDeg: 5, radius: 1, cone3d: c }, ...(ram ? { ram: RAM } : {}) });

async function coneBirths(c: ICone3d, n: number, ram = false) {
    const { loaded, emitters } = await emittersOf([coneSys(c, ram)]);
    const spy = vi.spyOn(Math, "random").mockImplementation(seeded(11));
    try {
        return births(emitters[0] as Spawner, n);
    } finally {
        spy.mockRestore();
        loaded?.destroy();
    }
}

describe("cone3d", () => {
    it("seen down its axis a 90 degree cone is a ring flying out at full speed, on both runtimes", async () => {
        for (const ram of [false, true]) {
            const ps = await coneBirths(cone3d({ angleDeg: 90, radiusThickness: 0.5 }), 2000, ram);
            expect(ps).toHaveLength(2000);
            for (const p of ps) {
                expect(Math.abs(Math.hypot(p.vx, p.vy) - 100)).toBeLessThan(1e-9);
                expect(Math.abs(p.x * p.vy - p.y * p.vx)).toBeLessThan(1e-6 * Math.hypot(p.x, p.y) * 100);
                expect(p.x * p.vx + p.y * p.vy).toBeGreaterThan(0);
                expect(Math.hypot(p.x, p.y)).toBeGreaterThanOrEqual(5 - 1e-9);
            }
        }
    });

    it("seen down its axis a 45 degree cone keeps a mean share of sqrt(2) - asinh(1) of its speed", async () => {
        const ps = await coneBirths(cone3d({ angleDeg: 45 }), 40000);
        const mean = ps.reduce((a, p) => a + Math.hypot(p.vx, p.vy), 0) / ps.length / 100;
        expect(Math.abs(mean - (Math.SQRT2 - Math.asinh(1)))).toBeLessThan(0.005);
    });

    it("an 80 degree cone lying in the screen sends no particle backward and fans to its full angle", async () => {
        const ps = await coneBirths(
            cone3d({
                angleDeg: 80,
                axes: INPLANE,
                disc: [
                    [0, 0],
                    [0, 1],
                ],
            }),
            20000,
        );
        const ang = ps.map((p) => Math.abs(Math.atan2(p.vy, p.vx)) / DEG);
        expect(Math.min(...ps.map((p) => p.vx))).toBeGreaterThan(0);
        expect(Math.max(...ang)).toBeGreaterThan(78);
        expect(Math.max(...ang)).toBeLessThanOrEqual(80 + 1e-9);
    });

    it("a volume cone starts its particles up to its top disc, R + L tan(angle) wide", async () => {
        const ps = await coneBirths(
            cone3d({
                angleDeg: 30,
                emitFrom: "volume",
                length: 200,
                axes: INPLANE,
                disc: [
                    [0, 0],
                    [0, 1],
                ],
            }),
            20000,
        );
        const xs = ps.map((p) => p.x);
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1e-9);
        expect(Math.max(...xs)).toBeLessThanOrEqual(200 + 1e-9);
        expect(Math.max(...xs)).toBeGreaterThan(198);
        const top = ps.filter((p) => p.x > 195).map((p) => Math.abs(p.y));
        expect(Math.max(...top)).toBeLessThanOrEqual(10 + 200 * Math.tan(30 * DEG) + 1e-9);
        expect(Math.max(...top)).toBeGreaterThan(10 + 195 * Math.tan(30 * DEG) - 2);
    });

    it("a partial arc keeps every particle on its arc", async () => {
        for (const ram of [false, true]) {
            const ps = await coneBirths(cone3d({ angleDeg: 90, arcDeg: 90 }), 4000, ram);
            const az = ps.map((p) => Math.atan2(p.y, p.x) / DEG);
            expect(Math.min(...az)).toBeGreaterThanOrEqual(-1e-9);
            expect(Math.max(...az)).toBeLessThanOrEqual(90 + 1e-9);
            expect(Math.max(...az)).toBeGreaterThan(88);
            for (const p of ps) expect(Math.abs(Math.atan2(p.vy, p.vx) - Math.atan2(p.y, p.x))).toBeLessThan(1e-9);
        }
    });

    it("radiusThickness puts the inner edge at 1 - t of the radius, area-uniform over [1 - t, 1], as radialFrac does", async () => {
        for (const t of [0.5, 0.2, 1]) {
            const ps = await coneBirths(cone3d({ angleDeg: 90, radiusThickness: t }), 40000);
            const f = ps.map((p) => Math.hypot(p.x, p.y) / 10);
            const a = 1 - t;
            const mean = f.reduce((x, y) => x + y, 0) / f.length;
            expect(Math.min(...f)).toBeGreaterThanOrEqual(a - 1e-9);
            expect(Math.min(...f)).toBeLessThan(a + 0.01);
            expect(Math.abs(mean - (2 * (1 - a ** 3)) / (3 * (1 - a * a)))).toBeLessThan(0.003);
            const inner = f.filter((x) => x * x < (a * a + 1) / 2).length / f.length;
            expect(Math.abs(inner - 0.5)).toBeLessThan(0.01);
        }
        const rim = await coneBirths(cone3d({ angleDeg: 90, radiusThickness: 0 }), 200);
        for (const p of rim) expect(Math.hypot(p.x, p.y)).toBeCloseTo(10, 9);
    });

    it("spherize turns a particle towards its birth point: a 0 degree cone seen down its axis flies out radially at full speed", async () => {
        const flat = await coneBirths(cone3d({ angleDeg: 0 }), 500);
        for (const p of flat) expect(Math.hypot(p.vx, p.vy)).toBeLessThan(1e-9);
        const ps = await coneBirths(cone3d({ angleDeg: 0, spherize: 1 }), 2000);
        for (const p of ps) {
            expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(100, 6);
            expect(Math.abs(p.x * p.vy - p.y * p.vx)).toBeLessThan(1e-6 * Math.hypot(p.x, p.y) * 100);
            expect(p.x * p.vx + p.y * p.vy).toBeGreaterThan(0);
        }
        const half = await coneBirths(cone3d({ angleDeg: 0, spherize: 0.5 }), 2000);
        for (const p of half) expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(100 * Math.SQRT1_2, 6);
    });

    it("randomDirection 1 sends particles uniformly over the sphere: a mean screen share of pi / 4", async () => {
        const ps = await coneBirths(cone3d({ angleDeg: 0, randomDirection: 1 }), 40000);
        const share = ps.map((p) => Math.hypot(p.vx, p.vy) / 100);
        const mean = share.reduce((a, b) => a + b, 0) / share.length;
        expect(Math.abs(mean - Math.PI / 4)).toBeLessThan(0.005);
        const az = ps.map((p) => Math.atan2(p.vy, p.vx));
        expect(az.filter((a) => a > 0).length / az.length).toBeCloseTo(0.5, 1);
    });

    it("BurstSpread spaces each burst evenly over the arc, sprite and Ram alike", async () => {
        for (const ram of [false, true]) {
            const sys = { ...coneSys(cone3d({ angleDeg: 90, arcDeg: 60, radiusThickness: 0, arcMode: "burstSpread" }), ram), looping: false, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] } };
            const { loaded, emitters } = await emittersOf([sys]);
            loaded?.update(1 / 30);
            const az = liveOf(emitters[0])
                .map((p) => Math.atan2(p.y, p.x) / DEG)
                .sort((a, b) => a - b);
            expect(az).toHaveLength(3);
            az.forEach((a, i) => {
                expect(a).toBeCloseTo(20 * i, 6);
            });
            loaded?.destroy();
        }
    });

    it("a spread puts every particle on a step of that share of the arc", async () => {
        for (const ram of [false, true]) {
            const ps = await coneBirths(cone3d({ angleDeg: 90, arcSpread: 0.1 }), 2000, ram);
            const steps = new Set(ps.map((p) => Math.round(((Math.atan2(p.y, p.x) / DEG + 360) % 360) / 36) % 10));
            expect(steps.size).toBe(10);
            for (const p of ps) {
                const a = (Math.atan2(p.y, p.x) / DEG + 360) % 360;
                expect(Math.min(a % 36, 36 - (a % 36))).toBeLessThan(1e-6);
            }
        }
    });

    /** Azimuths (degrees, 0 to 360) of every live particle after `frames` 30 Hz frames of `sys`. */
    async function azimuths(sys: object, frames: number, ram = false) {
        const { loaded, emitters } = await emittersOf([{ ...sys, ...(ram ? { ram: RAM } : {}) }]);
        const out: number[][] = [];
        for (let i = 0; i < frames; i++) {
            loaded?.update(1 / 30);
            out.push(liveOf(emitters[0]).map((p) => ((Math.atan2(p.y, p.x) * 180) / Math.PI + 360) % 360));
        }
        loaded?.destroy();
        return out;
    }
    const ring = (over: Partial<ICone3d>, emission: object, extra: object = {}) => ({ ...coneSys(cone3d({ angleDeg: 90, radiusThickness: 0, ...over })), looping: true, lifetime: { mode: "const", v: 5 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [], ...emission }, ...extra });
    const near = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b)) < 1e-6;

    it("BurstSpread spaces each frame's rate-emitted particles evenly over the arc too", async () => {
        for (const ram of [false, true]) {
            const [first] = await azimuths(ring({ arcMode: "burstSpread" }, { rate: { mode: "const", v: 90 } }), 1, ram);
            expect(first.slice().sort((x, y) => x - y)).toHaveLength(3);
            for (const want of [0, 120, 240]) expect(first.some((a) => near(a, want))).toBe(true);
        }
    });

    it("a merged burst spreads each of its parts over the arc on its own", async () => {
        for (const ram of [false, true]) {
            const [first] = await azimuths(ring({ arcMode: "burstSpread" }, { bursts: [{ t: 0, count: 8, parts: [4, 4] }] }), 1, ram);
            expect(first).toHaveLength(8);
            for (const want of [0, 90, 180, 270]) expect(first.filter((a) => near(a, want))).toHaveLength(2);
        }
    });

    it("a spread on a partial arc steps from its start and never reaches its end, as Random never does", async () => {
        const ps = await coneBirths(cone3d({ angleDeg: 90, arcDeg: 60, arcSpread: 0.25 }), 2000);
        const az = ps.map((p) => (Math.atan2(p.y, p.x) * 180) / Math.PI);
        for (const a of az) expect([0, 15, 30, 45].some((w) => Math.abs(a - w) < 1e-6)).toBe(true);
        expect(new Set(az.map((a) => Math.round(a))).size).toBe(4);
    });

    it("Loop gives each particle of a frame its own emission time, on the loop's clock", async () => {
        const frames = await azimuths(ring({ arcMode: "loop", arcSpeed: 1 }, { rate: { mode: "const", v: 90 } }), 1);
        const first = frames[0].slice().sort((x, y) => x - y);
        expect(first).toHaveLength(3);
        for (let i = 0; i < 3; i++) expect(first[i]).toBeCloseTo(((i + 1) / 90) * 360, 6);
        const wrapped = await azimuths(ring({ arcMode: "loop", arcSpeed: 1 }, { rate: { mode: "const", v: 30 } }, { duration: 0.75 }), 30);
        const last = wrapped[29];
        const newest = last[last.length - 1];
        expect(newest).toBeCloseTo(((1 - 0.75) % 1) * 360, 6);
    });

    it("Loop sweeps the arc by the emitter's clock, arcSpeed times a second", async () => {
        for (const ram of [false, true]) {
            const sys = { ...coneSys(cone3d({ angleDeg: 90, arcDeg: 360, radiusThickness: 0, arcMode: "loop", arcSpeed: 0.5 }), ram), lifetime: { mode: "const", v: 5 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
            const { loaded, emitters } = await emittersOf([sys]);
            for (let i = 0; i < 45; i++) loaded?.update(1 / 30);
            const live = (emitters[0] as Emit & { pool?: (Live & { age: number; sprite: { visible: boolean } })[]; particles?: (Live & { age: number })[] }).particles ?? ((emitters[0] as Emit).pool ?? []).filter((p) => p.sprite.visible);
            const ps = (live as (Live & { age: number })[]).slice().sort((a, b) => b.age - a.age);
            expect(ps.length).toBeGreaterThan(30);
            for (const p of ps) {
                const born = 45 / 30 - p.age;
                const want = (((born * 0.5) % 1) + 1) % 1;
                const got = (((Math.atan2(p.y, p.x) / (2 * Math.PI)) % 1) + 1) % 1;
                expect(Math.min(Math.abs(got - want), 1 - Math.abs(got - want))).toBeLessThan(0.03);
            }
            loaded?.destroy();
        }
    });

    it("a burst of N spawns exactly N, sprite and Ram alike", async () => {
        for (const ram of [false, true]) {
            const sys = { ...coneSys(cone3d({ angleDeg: 60 }), ram), looping: false, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 7 }] } };
            const { loaded, emitters } = await emittersOf([sys]);
            for (let i = 0; i < 10; i++) loaded?.update(1 / 30);
            expect(liveOf(emitters[0])).toHaveLength(7);
            loaded?.destroy();
        }
    });
});

describe("noise strengthY", () => {
    it("separate axes: a zero X strength leaves x alone while the Y strength moves y", async () => {
        const plain = await spawnTrace([{ ...base, shape: SHAPES[1] }], 30, 5);
        const yOnly = await spawnTrace([{ ...base, shape: SHAPES[1], noise: { strength: 0, strengthY: 300, frequency: 0.5, scrollSpeed: 0.3 } }], 30, 5);
        expect(yOnly.draws).toBe(plain.draws);
        plain.live[0].forEach((p, i) => {
            expect(yOnly.live[0][i].x).toBeCloseTo(p.x, 9);
        });
        expect(Math.max(...plain.live[0].map((p, i) => Math.abs(yOnly.live[0][i].y - p.y)))).toBeGreaterThan(1);
    });
});

describe("sortMode", () => {
    async function ordered(sortMode: number, ram = false) {
        const sys = { ...base, sortMode, shape: SHAPES[2], ...(ram ? { ram: RAM } : {}) };
        const { loaded, emitters } = await emittersOf([sys]);
        const spy = vi.spyOn(Math, "random").mockImplementation(seeded(3));
        for (let i = 0; i < 45; i++) loaded?.update(1 / 30);
        spy.mockRestore();
        return { loaded, e: emitters[0] as Emit & { container: PIXI.Container; pool: (Live & { age: number; sprite: unknown })[]; posData?: Float32Array; particles?: (Live & { age: number })[] } };
    }

    it("YoungestInFront draws the newest sprite last and OldestInFront the oldest, sorted by Pixi's own transform pass", async () => {
        for (const [mode, sign] of [
            [3, -1],
            [2, 1],
        ]) {
            const { loaded, e } = await ordered(mode);
            expect(e.container.sortableChildren).toBe(true);
            const stage = new PIXI.Container();
            stage.addChild(e.container);
            stage.enableTempParent();
            stage.updateTransform();
            const ages = e.container.children.map((c) => (e.pool as unknown as { age: number; sprite: unknown }[]).find((p) => p.sprite === c && (p.sprite as { visible: boolean }).visible)?.age).filter((a): a is number => a !== undefined);
            expect(ages.length).toBeGreaterThan(20);
            for (let i = 1; i < ages.length; i++) expect(sign * (ages[i] - ages[i - 1])).toBeGreaterThanOrEqual(0);
            loaded?.destroy();
        }
    });

    it("without a sort mode the container stays unsorted, as before the field", async () => {
        const { loaded, e } = await ordered(Number.NaN);
        expect(e.container.sortableChildren).toBe(false);
        loaded?.destroy();
    });

    it("the Ram buffer keeps birth order for YoungestInFront and writes it reversed for OldestInFront", async () => {
        for (const mode of [3, 2]) {
            const { loaded, e } = await ordered(mode, true);
            const ps = e.particles ?? [];
            const pos = e.posData ?? new Float32Array();
            const cx = (pos[0] + pos[2] + pos[4] + pos[6]) / 4;
            const want = mode === 3 ? ps[0] : ps[ps.length - 1];
            expect(cx).toBeCloseTo(want.x, 3);
            expect(ps[0].age).toBeGreaterThan(ps[ps.length - 1].age);
            loaded?.destroy();
        }
    });
});

describe("inheritVelocity", () => {
    const sys = (over: object) => ({ ...base, simulationSpace: "world", startSpeed: { mode: "const", v: 0 }, shape: SHAPES[1], ...over });

    it("initial: a world-space particle born on a moving emitter keeps k times its velocity, sprite and Ram", async () => {
        for (const ram of [{}, { ram: RAM }]) {
            const t = await spawnTrace([sys({ ...ram, inheritVelocity: { mode: "initial", k: 0.5 } })], 30, 4, true);
            const late = t.live[0].filter((p) => p.life > 0);
            expect(late.length).toBeGreaterThan(10);
            for (const p of late.slice(-5)) {
                expect(p.vx).toBeCloseTo(60, 6);
                expect(p.vy).toBeCloseTo(30, 6);
            }
        }
    });

    it("draws nothing in Local simulation or in current mode, as before the field", async () => {
        for (const over of [{ simulationSpace: "local", inheritVelocity: { mode: "initial", k: 0.5 } }, { inheritVelocity: { mode: "current", k: 0.5 } }]) {
            const a = await spawnTrace([sys(over)], 30, 4, true);
            const b = await spawnTrace([sys({ simulationSpace: (over as { simulationSpace?: string }).simulationSpace ?? "world" })], 30, 4, true);
            expect(a.draws).toBe(b.draws);
            expect(a.live).toEqual(b.live);
        }
    });
});
