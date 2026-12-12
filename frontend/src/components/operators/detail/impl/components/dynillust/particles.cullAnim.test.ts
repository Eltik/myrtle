/** A stretched system's cull box under a Noise module: the tail reads the last step's animated velocity, Velocity over Lifetime from zero then the noise push in single precision, and the start size, as the engine's bounds routine does after the step loop. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import FIX from "./particles.cullAnim.fixture.json";
import { type LaneCurve, type LaneNoise, type LaneVelocity, laneAnim, noiseOffsets, noiseScroll, seedDraws, VELOCITY_DRAW } from "./uiLaneModules";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

vi.mock("pixi.js", async (real) => {
    const P = await real<typeof import("pixi.js")>();
    class Application {
        view = document.createElement("canvas");
        stage = new P.Container();
        renderer = { resize: () => {}, render: () => {}, gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771 }, state: { blendModes: [] } };
        destroy() {}
    }
    return { ...P, Application };
});

const WORK = await import("./particles");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Sys = (typeof FIX.systems)[number];
const f = Math.fround;
const W = new Float32Array(1);
const U = new Uint32Array(W.buffer);
const word = (x: number): number => {
    W[0] = x;
    return U[0];
};
const fl = (w: number): number => {
    U[0] = w;
    return W[0];
};
const words = (v: readonly number[]): number[] => v.map(word);
const floats = (v: readonly number[]): number[] => v.map(fl);
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const noiseOf = (s: Sys): LaneNoise => s.noise as unknown as LaneNoise;
const velocityOf = (s: Sys): LaneVelocity => s.velocity as unknown as LaneVelocity;

type Box = (typeof FIX.boxes)[number];
const boxOf = (b: Box, anim: boolean): number[] => {
    const s = FIX.systems[b.sys];
    const pts = b.parts.map((q) => {
        const [x, y, z, vx, vy, vz, ax, ay, az, size] = floats(q);
        return { x, y, z, v: [vx, vy, vz], a: anim ? [ax, ay, az] : [0, 0, 0], unitSize: size };
    });
    const [lo, hi] = WORK.cullLocalBox(pts, IDENTITY, [0, 0, 0], floats(s.grow), [...floats(s.stretch), 1]);
    return words([...lo, ...hi]);
};

describe("a stretched box's animated velocity under a Noise module", () => {
    it("reproduces every engine particle-step's animated velocity at the bounds call: Velocity over Lifetime from zero, then the noise push with the step's scroll", () => {
        let equal = 0;
        for (const r of FIX.anim) {
            const s = FIX.systems[r[0]];
            const got = laneAnim(velocityOf(s), s.speed, noiseOf(s), floats(r.slice(9, 12)), r[7], fl(r[8]), fl(r[5]), noiseOffsets(r[4]), fl(r[6]));
            if (words(got).join() === r.slice(12, 15).join()) equal++;
        }
        expect(equal).toBe(FIX.anim.length);
        expect(equal).toBe(1200);
        expect(FIX.systems.map((s) => s.name)).toEqual(["lizi (1) #2", "lizi #4"]);
    });

    it("advances the scroll once a step by dt times the scroll speed in single precision from zero at play, on every engine frame", () => {
        const runs = new Map<string, number[][]>();
        for (const r of FIX.anim) if (r[3] === 0) runs.set(`${r[0]} ${r[1]}`, [...(runs.get(`${r[0]} ${r[1]}`) ?? []), r]);
        let frames = 0;
        for (const [key, rows] of runs) {
            let scroll = 0;
            for (const r of rows) {
                scroll = noiseScroll(scroll, fl(r[5]), laneAnimSpeed(FIX.systems[r[0]]));
                expect(word(scroll), `${key} frame ${r[2]}`).toBe(r[6]);
                frames++;
            }
        }
        expect(frames).toBe(300);
    });

    it("misses the rows without the velocity module's value under the push", () => {
        let equal = 0;
        for (const r of FIX.anim) {
            const s = FIX.systems[r[0]];
            const got = laneAnim(null, s.speed, noiseOf(s), floats(r.slice(9, 12)), r[7], fl(r[8]), fl(r[5]), noiseOffsets(r[4]), fl(r[6]));
            if (words(got).join() === r.slice(12, 15).join()) equal++;
        }
        expect(equal).toBe(0);
    });
});

function laneAnimSpeed(s: Sys): number {
    const c = s.noise.scrollSpeed as unknown as LaneCurve;
    return c[0] === "const" ? c[1] : Number.NaN;
}

describe("a stretched box under a Noise module", () => {
    it("is the engine's box word for word on every frame: positions, tails on the velocity plus the last step's animated velocity at the start size, then the size growth", () => {
        let equal = 0;
        for (const b of FIX.boxes) if (boxOf(b, true).join() === b.box.join()) equal++;
        expect(equal).toBe(FIX.boxes.length);
        expect(equal).toBe(300);
    });

    it("differs from the engine's box on every frame with the animated velocity left out", () => {
        let off = 0;
        for (const b of FIX.boxes) {
            const still = boxOf(b, false);
            expect(still).toEqual(b.still);
            if (still.join() !== b.box.join()) off++;
        }
        expect(off).toBe(300);
    });
});

async function loaded(systems: unknown[]): Promise<{ update: (dt: number) => void; emitter: AnyE }> {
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
        (scene as { storyView?: unknown }).storyView = true;
        scene.addChild(got.background, got.foreground);
        return { update: (dt) => got.update(dt), emitter: w.__psRegs?.[0]?.emitters[0] as AnyE };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

describe("the runtime's box for a stretched system under a Noise module", () => {
    const s = FIX.systems[1];
    const noise = noiseOf(s);
    const size: LaneCurve = ["two", 0.2, 0.3];
    const system = (anim: boolean, life: unknown = { mode: "range", min: 1.5, max: 3 }) => ({
        name: "lizi",
        blend: "additive",
        tex: 0,
        renderMode: "stretch",
        stretchHead: true,
        stretch: { lengthScale: 1, velocityScale: 0, cameraVelocityScale: 0, unit: 100 },
        duration: 4,
        looping: true,
        maxParticles: 50,
        lifetime: life,
        startSize: { mode: "range", min: 20, max: 30 },
        startSpeed: { mode: "range", min: 50, max: 150 },
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 6 }] },
        gravity: 0,
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        storyNeeds: ["culling", "spawn3", "depth", "stepAge"],
        spawn3: { type: 4, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], unit: 100, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [1, 1, 1], pos: [0, 0, 0], radius: 1, thickness: 1, arc: 360, angle: 5, length: 2, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 },
        depth: { cam: 10000, unit: 100, world: false, z: 0, noise: { damping: true, frequency: noise.frequency, scroll: { mode: "const", v: 0.2 }, strength: [{ mode: "const", v: 0.2 }] }, vol: { axes: [null, { mode: "range", min: 0.1, max: -0.1 }, null], world: false } },
        culling: { pause: false, grow: floats(s.grow), life: 3, stretch: [0, 1], align: true, ...(anim ? { anim: { seed: 1234, velocity: velocityOf(s), speed: s.speed, noise, size } } : {}) },
    });

    it("keeps each particle's last-step animated velocity by the exact law from its place before the step, and boxes its tail on it at the start size word", async () => {
        let seed = 99;
        vi.spyOn(Math, "random").mockImplementation(() => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        });
        const { update, emitter: e } = await loaded([system(true)]);
        const dt = 1 / 60;
        type Before = { at: number[]; pct: number; born?: number };
        let seen = new Map<AnyE, Before>();
        const spawn = e.spawn.bind(e);
        e.spawn = (...a: unknown[]) => {
            const out = spawn(...a);
            for (const p of e.pool as AnyE[]) if (p.sprite.visible && !seen.has(p)) seen.set(p, { at: [p.x, p.y, p.z ?? 0], pct: p.pct ?? 0, born: p.born });
            return out;
        };
        let [checked, scroll, apart] = [0, 0, 0];
        for (let i = 0; i < 40; i++) {
            seen = new Map((e.pool as AnyE[]).filter((p) => p.sprite.visible).map((p) => [p, { at: [p.x, p.y, p.z ?? 0], pct: p.pct ?? 0 }]));
            const live = seen.size > 0;
            update(dt);
            if (live) scroll = noiseScroll(scroll, dt, 0.2);
            if (i === 0) scroll = noiseScroll(0, dt, 0.2);
            expect(word(e.cullNoise.scroll), `frame ${i}`).toBe(word(scroll));
            for (const [p, b] of seen) {
                if (!p.sprite.visible) continue;
                const q = b.at.map((v) => f(v * 0.01));
                const want = laneAnim(velocityOf(s), s.speed, noise, q, p.cullSeed, b.pct, b.born ?? dt, noiseOffsets(1234), e.cullNoise.scroll);
                expect(words(p.cullAnim), `frame ${i}`).toEqual(words(want));
                checked++;
            }
            const live2 = (e.pool as AnyE[]).filter((p) => p.sprite.visible);
            const pts = live2.map((p) => ({ x: p.x, y: p.y, z: p.z, v: [p.vx, p.vy, p.vz ?? 0], a: p.cullAnim, unitSize: p.cullSize }));
            const inv = [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01];
            if (live2.length) {
                expect(e.cullClock.box, `frame ${i}`).toEqual(WORK.cullLocalBox(pts, inv, [0, 0, 0], floats(s.grow), [0, 1, 100]));
                const drawn = live2.map((p) => ({ x: p.x, y: p.y, z: p.z, v: [p.vx + (p.volX ?? 0), p.vy + (p.volY ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)], size: p.size }));
                if (JSON.stringify(e.cullClock.box) !== JSON.stringify(WORK.cullLocalBox(drawn, inv, [0, 0, 0], floats(s.grow), [0, 1, 100]))) apart++;
            }
        }
        expect(checked).toBeGreaterThan(100);
        expect(apart).toBeGreaterThan(5);
        for (const p of (e.pool as AnyE[]).filter((x) => x.sprite.visible)) {
            expect(p.cullSize).toBe(f(p.cullSize));
            expect(p.cullSize).toBeGreaterThanOrEqual(f(0.2));
            expect(p.cullSize).toBeLessThanOrEqual(f(0.3));
            expect(Math.abs(p.cullSize - p.size / 100)).toBeLessThan(1e-6);
            expect(p.dr.slice(3, 6)).toEqual(seedDraws((p.cullSeed + VELOCITY_DRAW) >>> 0, 3));
        }
        expect(e.depthClock.at).toEqual(noiseOffsets(1234).map((v) => f(f(v) * 100)));
        expect(e.depthClock.scroll).toBe(e.cullNoise.scroll);
        vi.restoreAllMocks();
    }, 60_000);

    it("moves the noise scroll only on a step with live particles", async () => {
        vi.spyOn(Math, "random").mockReturnValue(0.5);
        const { update, emitter: e } = await loaded([system(true, { mode: "const", v: 0.05 })]);
        const scrolls: number[] = [];
        for (let i = 0; i < 12; i++) {
            update(1 / 60);
            scrolls.push(e.cullNoise.scroll);
        }
        const steps = scrolls.filter((v, i) => v !== (i ? scrolls[i - 1] : 0)).length;
        let want = 0;
        for (let i = 0; i < steps; i++) want = noiseScroll(want, 1 / 60, 0.2);
        expect(steps).toBeGreaterThan(0);
        expect(steps).toBeLessThan(6);
        expect(scrolls.slice(steps - 1)).toEqual(Array(13 - steps).fill(want));
        expect((e.pool as AnyE[]).some((p) => p.sprite.visible)).toBe(false);
        vi.restoreAllMocks();
    }, 60_000);

    it("leaves a system without the block on the drawn velocity, its own field offset and its own seed draws", async () => {
        const counts: number[] = [];
        for (const anim of [false, true]) {
            let n = 0;
            vi.spyOn(Math, "random").mockImplementation(() => {
                n++;
                return 0.25;
            });
            const { update, emitter: e } = await loaded([system(anim)]);
            for (let i = 0; i < 5; i++) update(1 / 60);
            const live = (e.pool as AnyE[]).filter((p) => p.sprite.visible);
            expect(live.length).toBe(6);
            if (!anim) {
                expect(e.cullNoise).toBeUndefined();
                expect(live.every((p) => p.cullAnim === undefined && p.cullSeed === undefined)).toBe(true);
            }
            counts.push(n);
            vi.restoreAllMocks();
        }
        expect(counts[1] - counts[0]).toBe(6);
    }, 60_000);
});
