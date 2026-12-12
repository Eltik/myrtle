/** Stage particles under a Noise module that the engine's law moves: each keeps its place, velocity and animated velocity in its system's units in single precision, and every update clears the animated velocity, adds Velocity over Lifetime and the noise push, lets Limit Velocity rewrite the velocity, then steps. The rows are the word-exact references composed in that order from the runtime's own births, frame times and ages. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import CULL from "./particles.cullAnim.fixture.json";
import FIX from "./particles.noiseLaw.fixture.json";
import { floatOf, type LaneMods, noiseOffsets, noiseScroll, wordOf } from "./uiLaneModules";
import STEP from "./uiLaneModules.step.fixture.json";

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
const fl = floatOf;
const words = (v: readonly number[]): number[] => v.map(wordOf);
const floats = (v: readonly number[]): number[] => v.map(fl);
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const ONE = wordOf(1);
const AT_ORIGIN = { pos: [0, 0], spawn3: { lin: IDENTITY } } as unknown as Parameters<typeof WORK.stageLawStep>[0];
const NO_DEPTH = { cam: 10000, unit: 100, z: 0 } as unknown as Parameters<typeof WORK.stageLawStep>[1];
const mul3 = (m: readonly number[], v: readonly number[]): number[] => [0, 3, 6].map((i) => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);

type Body = { p: number[]; v: number[]; a: number[]; seed: number };
const point = (b: Body) => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nzBody: b });

describe("one stage update under the noise law against the engine's own pre-step and step", () => {
    it("reproduces every noise, limit and step engine row: the animated velocity and velocity on all, the position on every row whose speed modifier is one", () => {
        let [moved, placed, ones] = [0, 0, 0];
        for (const r of STEP.rows) {
            const sys = STEP.systems[r[0]];
            const m = { noise: sys.noise, limit: sys.limit } as unknown as LaneMods;
            const scroll = noiseScroll(fl(r[3]), fl(r[2]), sys.noise.scrollSpeed[1] as number);
            const p = point({ p: floats(r.slice(8, 11)), v: floats(r.slice(11, 14)), a: floats(r.slice(14, 17)), seed: r[6] });
            WORK.stageLawStep(AT_ORIGIN, NO_DEPTH, m, { scroll, off: noiseOffsets(r[1]), w: IDENTITY }, p, fl(r[5]), fl(r[2]), false);
            if (words(p.nzBody.a).join() === r.slice(17, 20).join() && words(p.nzBody.v).join() === r.slice(20, 23).join()) moved++;
            if (r[7] !== ONE) continue;
            ones++;
            if (words(p.nzBody.p).join() === r.slice(23, 26).join()) placed++;
        }
        expect(moved).toBe(800);
        expect([placed, ones]).toEqual([271, 271]);
    });

    it("leaves every engine particle-step's animated velocity of the two stretched systems: Velocity over Lifetime from zero, then the push with the step's scroll", () => {
        let equal = 0;
        for (const r of CULL.anim) {
            const s = CULL.systems[r[0]];
            const m = { velocity: s.velocity, noise: s.noise } as unknown as LaneMods;
            const p = point({ p: floats(r.slice(9, 12)), v: [0, 0, 0], a: [0, 0, 0], seed: r[7] });
            WORK.stageLawStep(AT_ORIGIN, NO_DEPTH, m, { scroll: fl(r[6]), off: noiseOffsets(r[4]), w: IDENTITY }, p, fl(r[8]), fl(r[5]), false);
            if (words(p.nzBody.a).join() === r.slice(12, 15).join()) equal++;
        }
        expect(equal).toBe(1200);
        expect(CULL.systems.map((s) => s.speed)).toEqual([1, 1]);
    });

    it("draws the particle where its place lies through the system's matrix, with its velocity and animated velocity through the same matrix", () => {
        const lin = [100, 3, 0, -2, 100, 0, 0, 0.5, 100];
        const d = { pos: [40, -12], spawn3: { lin } } as unknown as Parameters<typeof WORK.stageLawStep>[0];
        const dp = { cam: 10000, unit: 100, z: 7 } as unknown as Parameters<typeof WORK.stageLawStep>[1];
        const sys = STEP.systems[0];
        const p = point({ p: [0.25, -0.5, 0.125], v: [1, 0.5, -0.25], a: [0, 0, 0], seed: 77 });
        WORK.stageLawStep(d, dp, { noise: sys.noise } as unknown as LaneMods, { scroll: 0.5, off: noiseOffsets(9), w: IDENTITY }, p, 30, fl(1 / 60), false);
        const at = mul3(lin, p.nzBody.p);
        expect([p.x, p.y, p.z]).toEqual([40 + at[0], -12 + at[1], 7 + at[2]]);
        expect([p.vx, p.vy, p.vz]).toEqual(mul3(lin, p.nzBody.v));
        expect([(p as AnyE).volX, (p as AnyE).volY, (p as AnyE).volZ]).toEqual(mul3(lin, p.nzBody.a));
    });
});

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

const seeded = (start: number): (() => number) => {
    let n = 0;
    let seed = start;
    vi.spyOn(Math, "random").mockImplementation(() => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        n++;
        return seed / 4294967296;
    });
    return () => n;
};

const living = (e: AnyE): AnyE[] => (e.particles ?? (e.pool as AnyE[]).filter((p) => p.sprite.visible)).filter((p: AnyE) => p.nzBody);
const bodyWords = (p: AnyE): number[] => [...words(p.nzBody.p), ...words(p.nzBody.v), ...words(p.nzBody.a)];

function digest(live: AnyE[]): number {
    const group = live
        .map((p) => [p.nzBody.seed, ...bodyWords(p)])
        .sort((x, y) => {
            for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
            return 0;
        });
    let h = 2166136261;
    for (const g of group) for (const w of g) h = Math.imul(h ^ w, 16777619) >>> 0;
    return h;
}

async function runFrames(s: Sys, seen: (frame: number, e: AnyE) => void, system: unknown = s.system): Promise<{ draws: number }> {
    const draws = seeded(s.lcg);
    try {
        const { update, emitter: e } = await loaded(system);
        for (let i = 0; i < 60; i++) {
            update(1 / 60);
            seen(i, e);
        }
        return { draws: draws() };
    } finally {
        vi.restoreAllMocks();
    }
}

describe("stage systems under the noise law through the real loader and emitter", () => {
    it("runs fourteen real systems and one three-octave variant: billboards, stretched and headless heads, sprite and Ram emitters, Velocity over Lifetime constant and between two constants, Limit Velocity constant, between two constants and on curves of both evaluators, fixed and per-play seeds", () => {
        expect(FIX.systems.filter((s) => !s.synthetic).length).toBe(14);
        expect(new Set(FIX.systems.map((s) => s.kind))).toEqual(new Set(["Emitter", "RamEmitter"]));
        const law = FIX.systems.map((s) => s.system.depth.law as unknown as LaneMods);
        expect(law.filter((m) => m.limit).map((m) => m.limit?.magnitude[0])).toEqual(expect.arrayContaining(["const", "two", "curve"]));
        expect(law.filter((m) => m.velocity).length).toBeGreaterThanOrEqual(7);
        expect(law.some((m) => m.seed === null) && law.some((m) => typeof m.seed === "number")).toBe(true);
        expect(new Set(law.map((m) => m.noise?.octaves))).toEqual(new Set([1, 3]));
        expect(new Set(FIX.systems.map((s) => s.system.renderMode))).toEqual(new Set(["billboard", "stretch", "none"]));
    });

    for (const s of FIX.systems) {
        it(`moves ${s.key} word for word as the composed law: every tracked particle's position, velocity and animated velocity after each of 60 frames, every live particle by digest, the scroll, its draws and its drawn place`, async () => {
            let [rows, drawn] = [0, 0];
            const r = await runFrames(s, (i, e) => {
                const live = living(e);
                expect(live.length, `${s.key} frame ${i}`).toBe(s.live[i]);
                expect(digest(live), `${s.key} frame ${i}`).toBe(s.digest[i]);
                if (s.scroll[i] !== null) expect(wordOf(e.lawWorld.scroll), `${s.key} frame ${i}`).toBe(s.scroll[i]);
                for (const row of s.rows.filter((q) => q[0] === i)) {
                    const p = live.find((q) => q.nzBody.seed === s.seeds[row[1]]);
                    expect(p && bodyWords(p), `${s.key} frame ${i} particle ${row[1]}`).toEqual(row.slice(2));
                    rows++;
                }
                const d = e.data;
                for (const p of live) {
                    const at = mul3(d.spawn3.lin, p.nzBody.p);
                    expect([p.x, p.y, p.z]).toEqual([d.pos[0] + at[0], d.pos[1] + at[1], (d.depth.z ?? 0) + at[2]]);
                    expect([p.vx + p.volX, p.vy + p.volY, p.vz + p.volZ]).toEqual(mul3(d.spawn3.lin, p.nzBody.v).map((v, k) => v + mul3(d.spawn3.lin, p.nzBody.a)[k]));
                    drawn++;
                }
            });
            expect(rows).toBe(s.rows.length);
            expect(drawn).toBe(s.live.reduce((a, b) => a + b, 0));
            expect(r.draws).toBe(s.draws);
        }, 120_000);
    }

    it("draws one seed a particle and one field seed a play only when the block asks for it, and keeps the depth path without the block", async () => {
        const s = FIX.systems[1];
        const without = structuredClone(s.system) as AnyE;
        delete without.depth.law;
        without.storyNeeds = without.storyNeeds.filter((n: string) => n !== "noiseLaw");
        let shown = 0;
        const plain = await runFrames(
            s,
            (_, e) => {
                expect(living(e).length).toBe(0);
                expect(e.lawWorld).toBeUndefined();
                shown += (e.pool as AnyE[]).filter((p) => p.sprite.visible).length;
            },
            without,
        );
        expect((s.system.depth.law as unknown as LaneMods).seed).toBeNull();
        expect(shown).toBeGreaterThan(0);
        expect(s.draws - plain.draws).toBe(s.born + 1);
    }, 120_000);
});
