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
    looping: false,
    maxParticles: 100000,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});

const KID_X = 200;
const RATE = 30;
const SPEED = 60;
/** One particle at the start, rising at `SPEED` px a second. */
const PARENT = { name: "lead", startSpeed: { mode: "const", v: SPEED }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } };
const KID = { name: "kid", pos: [KID_X, 0], emission: { enabled: true, rate: { mode: "const", v: RATE }, bursts: [] } };
const LINK = { subLinks: [{ childId: 0, probability: 1 }] };
const MARK = { subId: 0, subLife: 5 };
/** `story_spawn`'s frame for a shapeless child at 100 px a unit. */
const POINT = { type: -1, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], unit: 100, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [1, 1, 1], pos: [0, 0, 0], radius: 0, thickness: 1, arc: 360, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 };

interface IRun {
    tried: number[];
    born: { x: number; y: number; vx: number; vy: number }[];
    /** Each newborn's age once the frame it was born in has run. */
    aged: number[];
    /** The age of each particle alive at the end. */
    ages: number[];
}

/** The second system's cumulative births and newborn states over `frames` updates of `dt`, `Math.random` pinned. */
async function run(systems: Sys[], dt: number, frames: number, mod: Mod = MOD, drift = 0): Promise<IRun> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    const spy = vi.spyOn(Math, "random").mockReturnValue(0.3);
    try {
        const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
        const kid: AnyE = w.__psRegs[0]?.emitters[1] ?? {};
        const out: IRun = { tried: [], born: [], aged: [], ages: [] };
        let fresh: AnyE[] = [];
        const spawn = kid.spawn.bind(kid);
        kid.spawn = () => {
            const before = new Set(kid.pool.filter((p: AnyE) => p.sprite.visible));
            spawn();
            for (const p of kid.pool)
                if (p.sprite.visible && !before.has(p)) {
                    out.born.push({ x: p.x, y: p.y, vx: p.vx, vy: p.vy });
                    fresh.push(p);
                }
        };
        for (let k = 0; k < frames; k++) {
            kid.container.position.x += drift;
            loaded?.update(dt);
            out.tried.push(kid.spawnTried);
            out.aged.push(...fresh.map((p) => p.age));
            fresh = [];
        }
        out.ages = kid.pool.filter((p: AnyE) => p.sprite.visible).map((p: AnyE) => p.age);
        return out;
    } finally {
        spy.mockRestore();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const DT = 1 / 60;
const FRAMES = 60;

describe("operator sub-emitters", () => {
    it("bears the child from the parent's particle, along its path", async () => {
        const { tried, born } = await run([op({ ...PARENT, ...LINK }), op({ ...KID, ...MARK })], DT, FRAMES);
        const rise = SPEED * DT * FRAMES;
        expect(Math.abs(tried[FRAMES - 1] - RATE * DT * FRAMES)).toBeLessThanOrEqual(1);
        expect(born.length).toBe(tried[FRAMES - 1]);
        for (const b of born) {
            expect(Math.abs(b.x)).toBeLessThan(1e-6);
            expect(b.y).toBeGreaterThanOrEqual(0);
            expect(b.y).toBeLessThanOrEqual(rise);
        }
        const ys = born.map((b) => b.y);
        expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(rise / 2);
    });

    it("steps a newborn for its share of the parent's step, then for the child's own", async () => {
        const { aged } = await run([op({ ...PARENT, ...LINK }), op({ ...KID, ...MARK })], DT, FRAMES);
        expect(aged.length).toBeGreaterThan(10);
        for (const a of aged) {
            expect(a).toBeGreaterThan(DT);
            expect(a).toBeLessThanOrEqual(2 * DT + 1e-9);
        }
    });

    it("fires the child's burst once on each parent particle", async () => {
        const burst = { ...KID, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0.25, count: 3 }] } };
        const { tried, born } = await run([op({ ...PARENT, ...LINK }), op({ ...burst, ...MARK })], DT, FRAMES);
        expect(tried[FRAMES - 1]).toBe(3);
        expect(tried[10]).toBe(0);
        for (const b of born) expect(Math.abs(b.y - SPEED * 0.25)).toBeLessThan(SPEED * DT * 2);
    });

    it("bears nothing while the parent has no particle", async () => {
        const still = { ...PARENT, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] } };
        const { tried } = await run([op({ ...still, ...LINK }), op({ ...KID, ...MARK })], DT, FRAMES);
        expect(tried[FRAMES - 1]).toBe(0);
    });

    it("holds the link to its emit probability", async () => {
        const link = (probability: number): Sys => ({ subLinks: [{ childId: 0, probability }] });
        const low = await run([op({ ...PARENT, ...link(0.2) }), op({ ...KID, ...MARK })], DT, FRAMES);
        const high = await run([op({ ...PARENT, ...link(0.5) }), op({ ...KID, ...MARK })], DT, FRAMES);
        expect(low.tried[FRAMES - 1]).toBe(0);
        expect(high.tried[FRAMES - 1]).toBeGreaterThan(0);
    });

    it("turns a framed child's births along the parent particle's velocity", async () => {
        // The parent flies along +x; a child left unturned would send its own births straight up.
        const fast = { ...KID, startSpeed: { mode: "const", v: 100 }, spawn3: POINT };
        const { born } = await run([op({ ...PARENT, rot: -90, ...LINK }), op({ ...fast, ...MARK })], DT, FRAMES);
        expect(born.length).toBeGreaterThan(10);
        expect(Math.max(...born.map((b) => b.x))).toBeGreaterThan((SPEED * DT * FRAMES) / 2);
        for (const b of born) {
            expect(b.vx).toBeCloseTo(100, 6);
            expect(Math.abs(b.vy)).toBeLessThan(1e-6);
        }
        const { spawn3: _, ...flat } = fast;
        const up = await run([op({ ...PARENT, rot: -90, ...LINK }), op({ ...flat, ...MARK })], DT, FRAMES);
        for (const b of up.born) expect(b.vy).toBeCloseTo(100, 6);
    });

    it("gives a World child its share of the parent particle's velocity", async () => {
        const world = { ...KID, simulationSpace: "world", inheritVelocity: { mode: "initial", k: 0.5 } };
        const { born } = await run([op({ ...PARENT, rot: -90, ...LINK }), op({ ...world, ...MARK })], DT, FRAMES);
        expect(born.length).toBeGreaterThan(10);
        for (const b of born) {
            expect(b.vx).toBeCloseTo(0.5 * SPEED, 6);
            expect(Math.abs(b.vy)).toBeLessThan(1e-6);
        }
        const { inheritVelocity: _, ...bare } = world;
        // An emitter that travels: a child left on its own must not start inheriting its own travel.
        const orphan = await run([op(PARENT), op({ ...world, ...MARK })], DT, FRAMES, MOD, 3);
        const plain = await run([op(PARENT), op(bare)], DT, FRAMES, MOD, 3);
        expect(orphan).toEqual(plain);
    });

    it("leaves the pre-roll what the exporter's twin leaves", () => {
        // `warm_leftover` in the exporter, asserted there on the same inputs.
        for (const [sec, duration, left] of [
            [1.600000023841858, 1, 1.5497207641601562e-6],
            [7, 5, 6.67572021484375e-6],
            [12, 5, 4.76837158203125e-6],
            [6, 0.1, 5.7220458984375e-6],
            [7.02, 5, 0.020006656646728516],
            [5.25, 0.15, 0.016671180725097656],
        ]) {
            expect(MOD.storyWarmSteps(sec, duration).left).toBe(left);
        }
    });

    it("leaves a framed child whose parent was not built on its own shape", async () => {
        const fast = { ...KID, startSpeed: { mode: "const", v: 100 }, spawn3: POINT };
        const { spawn3: _, ...bare } = fast;
        const orphan = await run([op(PARENT), op({ ...fast, ...MARK })], DT, FRAMES);
        const plain = await run([op(PARENT), op(bare)], DT, FRAMES);
        expect(orphan.born.length).toBeGreaterThan(10);
        expect(orphan).toEqual(plain);
    });

    const WARM = { name: "lead", looping: true, duration: 1, prewarm: true, prewarmSec: 1.6, lifetime: { mode: "const", v: 0.8 }, startSpeed: { mode: "const", v: SPEED }, emission: { enabled: true, rate: { mode: "const", v: 5 }, bursts: [] } };

    for (const [how, law] of [
        ["the older count", {}],
        ["the engine count", { emitLaw: true }],
    ] as const) {
        it(`steps the child through a parent's pre-roll on ${how}`, async () => {
            const { tried, born, ages } = await run([op({ ...WARM, ...law, ...LINK }), op({ ...KID, ...MARK })], DT, 1);
            // Parent particles alive through most of 1.6 s, each bearing 30 a second.
            expect(tried[0]).toBeGreaterThan(60);
            // A child born early in the pre-roll has lived through the rest of it.
            expect(Math.max(...ages)).toBeGreaterThan(1);
            expect(Math.min(...ages)).toBeLessThan(0.2);
            for (const b of born) {
                expect(Math.abs(b.x)).toBeLessThan(1e-6);
                expect(b.y).toBeGreaterThanOrEqual(-1e-6);
                expect(b.y).toBeLessThanOrEqual(SPEED * 0.8 + 1e-6);
            }
        });
    }

    it("bears no child in the coarse steps of a long pre-roll", async () => {
        // Seven seconds owed: the parent steps a fifth of a second at a go until five are left. A child that lives 0.8 s is born only inside the last 0.8 s.
        const long = { ...WARM, prewarmSec: 7 };
        const { tried, ages } = await run([op({ ...long, ...LINK }), op({ ...KID, subId: 0, subLife: 0.8 })], DT, 1);
        expect(tried[0]).toBeGreaterThan(10);
        expect(Math.max(...ages)).toBeLessThan(0.8 + 2 * DT);
        const steps = MOD.storyWarmSteps(7, 1);
        for (const [i, owed] of steps.owed.entries()) if (owed < 0.8) expect(steps.steps[i]).toBeLessThanOrEqual(Math.fround(0.0333333));
    });

    it("bears nothing while the parent still owes the child's lifetime", async () => {
        const brief = { ...KID, lifetime: { mode: "const", v: 0.5 } };
        const long = await run([op({ ...WARM, ...LINK }), op({ ...brief, subId: 0, subLife: 5 })], DT, 1);
        const cut = await run([op({ ...WARM, ...LINK }), op({ ...brief, subId: 0, subLife: 0.5 })], DT, 1);
        expect(cut.tried[0]).toBeGreaterThan(0);
        expect(cut.tried[0]).toBeLessThan(long.tried[0] / 2);
    });

    for (const query of ["warmlaw", "emitlaw"]) {
        it(`?${query}=0 leaves a pre-rolled parent's child on its own`, async () => {
            const off = await at(`/?${query}=0`);
            const lead = { ...WARM, emitLaw: true };
            const held = await run([op({ ...lead, ...LINK }), op({ ...KID, ...MARK })], DT, FRAMES, off);
            const plain = await run([op(lead), op(KID)], DT, FRAMES, off);
            expect(held).toEqual(plain);
            expect(held.born.length).toBeGreaterThan(10);
            for (const b of held.born) expect(b.x).toBe(KID_X);
        });
    }

    it("?opkids=0 plays the child on its own, as an unlinked system does", async () => {
        const off = await at("/?opkids=0");
        const fast = { ...KID, startSpeed: { mode: "const", v: 100 }, spawn3: POINT };
        const held = await run([op({ ...PARENT, ...LINK }), op({ ...fast, ...MARK })], DT, FRAMES, off);
        const { spawn3: _, ...bare } = fast;
        const plain = await run([op(PARENT), op(bare)], DT, FRAMES, off);
        const now = await run([op(PARENT), op(bare)], DT, FRAMES);
        expect(held).toEqual(plain);
        expect(held).toEqual(now);
        expect(held.tried[FRAMES - 1]).toBe(RATE * DT * FRAMES);
        for (const b of held.born) expect(b.x).toBe(KID_X);
    });
});
