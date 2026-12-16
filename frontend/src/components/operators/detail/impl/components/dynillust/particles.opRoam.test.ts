import { describe, expect, it, vi } from "vitest";

// jsdom has no canvas backend; the module paints `PIXI.Texture.WHITE` at load.
HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

type Mod = typeof import("./particles");
type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

/** The module loaded fresh under `query`; the gates are read once at load. */
async function at(query: string): Promise<Mod> {
    const was = window.location.href;
    window.history.replaceState(null, "", query);
    vi.resetModules();
    try {
        return await import("./particles");
    } finally {
        window.history.replaceState(null, "", was);
    }
}

const MOD = await at("/");

/** An operator-shaped system: none of the story fields. */
const op = (extra: Sys): Sys => ({
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: true,
    maxParticles: 100000,
    lifetime: { mode: "const", v: 1 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});

/** The emitter and its cumulative `spawn()` calls after each of `frames` updates of `dt`, `Math.random` pinned. */
async function trace(sys: Sys, dt: number, frames: number, onFrame?: (e: AnyE, k: number) => void, mod: Mod = MOD): Promise<{ e: AnyE; tried: number[] }> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    const spy = vi.spyOn(Math, "random").mockReturnValue(0.3);
    try {
        const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
        const e: AnyE = w.__psRegs[0]?.emitters[0] ?? {};
        const tried: number[] = [];
        for (let k = 0; k < frames; k++) {
            loaded?.update(dt);
            tried.push(e.spawnTried);
            onFrame?.(e, k);
        }
        return { e, tried };
    } finally {
        spy.mockRestore();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const RAM = {
    kind: "disturb",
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
    borderWidth: 0.4,
    amount: 0.2,
    intensityU: 0,
    intensityV: 0,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 1,
    mainSpeed: [0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
};

const ROAM = { simulationSpace: "world", rateOverDistance: { mode: "const", v: 0.02 }, emitLaw: true, emitterUnit: 100 };
const STEP_PX = 30;

/** The births Unity's distance count owes an emitter that moves `STEP_PX` px along x between frames. */
function owed(dt: number, frames: number): number[] {
    const move: { at?: number[]; v: number[] } = { v: [0, 0, 0] };
    const step = MOD.lawStep(Math.fround(dt));
    const out: number[] = [];
    let [acc, total] = [0, 0];
    for (let k = 0; k < frames; k++) {
        MOD.emitterStep(move, [k * STEP_PX, 0, 0], 100, dt);
        const [n, , left] = MOD.distanceCount(Math.fround(0.02 * 100), step, move.v, acc);
        acc = left;
        total += n;
        out.push(total);
    }
    return out;
}

const walk = (e: AnyE, k: number): void => {
    e.container.position.x = (k + 1) * STEP_PX;
};

describe("operator rate over distance", () => {
    it("counts the engine's distance births on the container's travel", async () => {
        const { tried } = await trace(op(ROAM), 1 / 60, 40, walk);
        const want = owed(1 / 60, 40);
        expect(want[39]).toBeGreaterThan(20);
        expect(tried).toEqual(want);
    });

    it("counts the same births on the shader path", async () => {
        const { e, tried } = await trace(op({ ...ROAM, ram: RAM }), 1 / 60, 40, walk);
        expect(e.constructor.name).toBe("RamEmitter");
        expect(tried).toEqual(owed(1 / 60, 40));
    });

    it("an emitter that stands still bears nothing", async () => {
        const { tried } = await trace(op(ROAM), 1 / 60, 40);
        expect(tried[39]).toBe(0);
    });

    it("?oproam=0 counts exactly as the system without the marks", async () => {
        const off = await at("/?oproam=0");
        const marked = await trace(op(ROAM), 1 / 60, 40, walk, off);
        const plain = await trace(op({ ...ROAM, emitLaw: undefined, emitterUnit: undefined }), 1 / 60, 40, walk);
        expect(plain.tried[39]).toBeGreaterThan(0);
        expect(marked.tried).toEqual(plain.tried);
        expect(marked.e.move).toBeUndefined();
    });

    it("?oproam=0 and ?emitlaw=0 restore the old count on both paths, whatever law fields the system carries", async () => {
        const full = { ...ROAM, emitDelay: [0], warmDelay: 0, emission: { enabled: true, rate: { mode: "const", v: 3 }, bursts: [], lawBursts: [] } };
        const bare = { ...full, emitLaw: undefined, emitterUnit: undefined, emitDelay: undefined, warmDelay: undefined };
        for (const query of ["/?oproam=0", "/?emitlaw=0"]) {
            const off = await at(query);
            for (const extra of [{}, { ram: RAM }]) {
                const marked = await trace(op({ ...full, ...extra }), 1 / 60, 40, walk, off);
                const plain = await trace(op({ ...bare, ...extra }), 1 / 60, 40, walk);
                expect(plain.tried[39]).toBeGreaterThan(0);
                expect(marked.tried).toEqual(plain.tried);
            }
        }
    });

    it("a faster system bears more over the same travel, as the engine's step does", async () => {
        const slow = await trace(op(ROAM), 1 / 60, 40, walk);
        const fast = await trace(op({ ...ROAM, simSpeed: 2 }), 1 / 60, 40, walk);
        expect(fast.tried[39]).toBeGreaterThan(slow.tried[39] * 1.8);
    });

    it("sets a World birth back along the frame's path, towards where the emitter came from", async () => {
        const shifts: number[][] = [];
        await trace(op(ROAM), 1 / 60, 12, (e, k) => {
            if (k === 0) {
                const spawn = e.spawn.bind(e);
                e.spawn = (...a: unknown[]) => {
                    shifts.push(e.pathShift ? [...e.pathShift] : []);
                    return spawn(...a);
                };
            }
            e.container.position.y = (k + 1) * STEP_PX;
        });
        expect(shifts.length).toBeGreaterThan(3);
        for (const [x, y] of shifts) {
            expect(Math.abs(x)).toBeLessThan(1e-3);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(STEP_PX);
        }
        expect(Math.max(...shifts.map((q) => q[1]))).toBeGreaterThan(1);
    });

    it("the strip takes the unit and the count off an operator system and leaves a story one alone", async () => {
        const off = await at("/?oproam=0");
        const systems = [op(ROAM), op({ ...ROAM, storyExact: true }), op({ emitLaw: true })];
        off.dropOperatorLaw(systems as unknown as Parameters<Mod["dropOperatorLaw"]>[0]);
        expect([systems[0].emitLaw, systems[0].emitterUnit]).toEqual([undefined, undefined]);
        expect([systems[1].emitLaw, systems[1].emitterUnit]).toEqual([true, 100]);
        expect(systems[2].emitLaw).toBe(true);
        const kept = [op(ROAM)];
        MOD.dropOperatorLaw(kept as unknown as Parameters<Mod["dropOperatorLaw"]>[0]);
        expect([kept[0].emitLaw, kept[0].emitterUnit]).toEqual([true, 100]);
    });
});
