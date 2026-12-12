/** The last stage systems off the depth path: World sub-emitter children on the wide law, their births inheriting the velocity the engine's Birth record (0x7d7ed4) and emit (0x7e4f0c) hand the start routine, and the two stretched boxes whose cull box now reads the law's own words. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import FIX from "./particles.stageKid.fixture.json";
import { inheritBirth } from "./stageLawModules";
import type { LaneCurve } from "./uiLaneModules";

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
const sysOf = (key: string): AnyE => structuredClone(FIX.systems.find((s) => s.key === key)?.system) as AnyE;
const KIDS = FIX.systems.filter((s) => (s.system as AnyE).subEmitterOf).map((s) => s.key);
const BOXES = FIX.systems.filter((s) => (s.system as AnyE).culling?.anim).map((s) => s.key);

async function loaded(system: unknown): Promise<{ update: (dt: number) => void; emitter: AnyE }> {
    const data = { textureCount: 64, textures: Array.from({ length: 64 }, () => "0.png"), textureWrap: Array(64).fill(0), textureSampler: Array.from({ length: 64 }, () => [1, 0, 0]), skeletonScale: 0.01, systems: [system] };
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

const seeded = (start: number): void => {
    let seed = start;
    vi.spyOn(Math, "random").mockImplementation(() => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    });
};
const bodies = (e: AnyE): AnyE[] => (e.particles ?? (e.pool as AnyE[]).filter((p) => p.sprite.visible)).filter((p: AnyE) => p.nzBody);

/** A child whose modules leave the velocity as born: no Velocity, Force, gravity or Limit, zero noise strength, so its body velocity after its first steps is its birth word. */
function still(sys: AnyE, inherit: LaneCurve | null): AnyE {
    const wide = sys.depth.law.wide;
    Object.assign(wide, { velocity: null, force: null, gravity: null, limit: null, inherit });
    Object.assign(wide.noise, { strength: ["const", 0], strengthY: ["const", 0], strengthZ: ["const", 0], rotation: 0, size: null });
    return sys;
}

const BIRTHS = [
    { x: 12.5, y: -40, z: 3, v: [320, -75.5, 18], step: Math.fround(1 / 120), t: 0.1 },
    { x: -60, y: 8, z: -2, v: [-140.25, 210, -9.5], step: Math.fround(1 / 600), t: 0.3 },
    { x: 0, y: 0, z: 0, v: [0, 0, 0], step: Math.fround(1 / 60), t: 0.5 },
];

async function bornBodies(sys: AnyE): Promise<AnyE[]> {
    seeded(0x51ed);
    try {
        const { emitter: e } = await loaded(sys);
        e.adopt();
        const out: AnyE[] = [];
        for (const b of BIRTHS) {
            e.bear(structuredClone(b));
            e.update(1 / 60);
            out.push(...bodies(e).filter((q) => !out.includes(q)));
        }
        return out;
    } finally {
        vi.restoreAllMocks();
    }
}

describe("a World sub-emitter child on the wide law", () => {
    it("the engine's Birth record carries the parent particle's velocity plus animated velocity to the world, and its emit hands a World child that word unturned: the reader's carried velocity in world units is that word", () => {
        const world = FIX.carry.emit.filter((r) => r.space === "world");
        expect(world.length).toBe(100);
        for (const r of world) {
            expect(r.ev).toEqual(r.command);
            expect(words(WORK.kidVelocity({ x: 0, y: 0, z: 0, v: floats(r.command).map((q) => q * 100), step: 0, t: 0 }, 100))).toEqual(r.command);
        }
        const local = FIX.carry.emit.filter((r) => r.space === "local");
        expect(local.filter((r) => String(r.ev) !== String(r.command)).length).toBeGreaterThan(90);
        const rec = FIX.carry.record.filter((r) => r.space === "world");
        for (const r of rec) expect(r.command).toEqual(words(floats(r.v).map((q, k) => Math.fround(q + fl(r.a[k])))));
    });

    it("adds the carried word times the multiplier, drawn from the newborn's own seed, to every child newborn's velocity, for each of the five inheriting children", async () => {
        let n = 0;
        for (const key of KIDS) {
            const iv = (sysOf(key).depth.law.wide.inherit ?? null) as LaneCurve | null;
            if (!iv) continue;
            const got = await bornBodies(still(sysOf(key), iv));
            const base = await bornBodies(still(sysOf(key), ["const", 0]));
            expect(got.length, key).toBe(base.length);
            expect(got.length, key).toBeGreaterThanOrEqual(BIRTHS.length);
            const unit = sysOf(key).depth.unit;
            const perBirth = got.length / BIRTHS.length;
            got.forEach((p, i) => {
                const [b, was] = [p.nzBody, base[i].nzBody];
                const birth = BIRTHS[Math.floor(i / perBirth)];
                expect(b.seed).toBe(was.seed);
                const ev = WORK.kidVelocity(birth as never, unit);
                expect(words(b.v), `${key} newborn ${i}`).toEqual(words(inheritBirth(was.v, ev, iv, b.seed)));
                if (birth.v.some((q) => q !== 0)) expect(words(b.v)).not.toEqual(words(was.v));
                n++;
            });
        }
        expect(n).toBeGreaterThanOrEqual(15);
    }, 120_000);

    it("draws the child without an inherited velocity on the law too, its newborns on the wide law in world units", async () => {
        const key = KIDS.find((k) => !sysOf(k).depth.law.wide.inherit);
        expect(key).toBeDefined();
        const sys = sysOf(key as string);
        const got = await bornBodies(sys);
        expect(got.length).toBeGreaterThanOrEqual(BIRTHS.length);
        const unit = sys.depth.unit;
        for (const p of got) expect([p.x, p.y, p.z]).toEqual([p.nzBody.p[0] * unit, p.nzBody.p[1] * unit, (p.nzBody.p[2] - 90) * unit]);
    }, 120_000);
});

const inv3 = (m: number[]): number[] => {
    const [a, b, c, d, e, f, g, h, i] = m;
    const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g) || 1;
    return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((v) => v / det);
};

describe("a stretched box under a Noise module whose particles a Local law moves", () => {
    it("takes a law body's velocity word as it stands for the tail, not the drawn velocity back through the frame", () => {
        const lin = [80, 0, 0, 0, 120, 0, 0, 0, 100];
        const pt = { x: 0, y: 0, z: 0, u: [0.5, -0.25, 0.125].map(Math.fround), w: [1.5, 0.25, -0.5].map(Math.fround), a: [0.125, 0, 0].map(Math.fround), v: [9, 9, 9], unitSize: Math.fround(0.3) };
        const box = WORK.cullLocalBox([pt], inv3(lin), [0, 0, 0], [0, 0], [0.2, 1.5, 100]);
        const tail = WORK.cullTail(
            pt.u,
            pt.w.map((q, i) => Math.fround(q + pt.a[i])),
            pt.unitSize,
            0.2,
            1.5,
        );
        expect(box.map(words)).toEqual([pt.u.map((q, i) => Math.min(q, tail[i])), pt.u.map((q, i) => Math.max(q, tail[i]))].map(words));
        const { w: _, ...drawn } = pt;
        expect(WORK.cullLocalBox([drawn], inv3(lin), [0, 0, 0], [0, 0], [0.2, 1.5, 100]).map(words)).not.toEqual(box.map(words));
    });

    it("reads each law body's place, velocity and animated velocity and its start size, and runs no second noise", async () => {
        for (const key of BOXES) {
            const sys = sysOf(key);
            expect(WORK.cullLawBox(sys as never)).toBe(true);
            seeded(0x2bad);
            try {
                const { update, emitter: e } = await loaded(sys);
                let boxes = 0;
                for (let i = 0; i < 45; i++) {
                    update(1 / 60);
                    const live = (e.pool as AnyE[]).filter((p) => p.sprite.visible);
                    expect(live.every((p) => p.nzBody && p.cullSeed === undefined && p.cullAnim === undefined)).toBe(true);
                    const box = e.cullClock?.box;
                    if (!box || !live.length) continue;
                    const cu = e.data.culling;
                    const pts = live.map((p) => ({ x: p.x, y: p.y, z: p.z, u: p.nzBody.p, w: p.nzBody.v, a: p.nzBody.a, size: p.size, unitSize: p.cullSize }));
                    const want = WORK.cullLocalBox(pts, inv3(e.data.spawn3.lin), [e.data.pos[0], e.data.pos[1], e.data.depth.z ?? 0], cu.grow ?? [0, 0], [cu.stretch[0], cu.stretch[1], e.data.stretch?.unit ?? e.data.spawn3.unit ?? 100]);
                    expect(box.map(words), `${key} frame ${i}`).toEqual(want.map(words));
                    const drawn = WORK.cullLocalBox(
                        live.map((p) => ({ x: p.x, y: p.y, z: p.z, u: p.nzBody.p, v: [p.vx, p.vy, p.vz], size: p.size, unitSize: p.cullSize })),
                        inv3(e.data.spawn3.lin),
                        [e.data.pos[0], e.data.pos[1], e.data.depth.z ?? 0],
                        cu.grow ?? [0, 0],
                        [cu.stretch[0], cu.stretch[1], e.data.stretch?.unit ?? e.data.spawn3.unit ?? 100],
                    );
                    if (live.some((p) => p.nzBody.a.some((q: number) => q !== 0))) expect(drawn.map(words)).not.toEqual(want.map(words));
                    boxes++;
                }
                expect(boxes, key).toBeGreaterThan(10);
                expect(e.cullNoise).toBeUndefined();
            } finally {
                vi.restoreAllMocks();
            }
        }
    }, 120_000);
});
