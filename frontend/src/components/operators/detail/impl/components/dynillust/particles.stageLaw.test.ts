/** Stage systems on the wide law: the forms of the engine's update beyond the first noise law (Velocity and Force over Lifetime on curves, World simulation, noise strengths of every state and separate axes, a scroll speed on a curve, Medium and Low quality, damping off, size and rotation amounts, gravity, Limit Velocity on two curves, a World system's Initial inherited velocity) through the real loader and emitter, on the transform routine's words the export carries. The rows are the word-exact references of the engine's rows composed in the engine's order from the runtime's own births, frame times, ages, clock and transform words; an inheriting system's emitter place is the stage's pose through the transform routine each frame, checked against the engine's words for that pose. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import type { AnimData } from "#/components/story/reader/effectAnim";
import INHERIT from "./particles.stageInherit.fixture.json";
import LAW from "./particles.stageLaw.fixture.json";
import { noiseGeneral, noiseSizeFactor, type StageLawWide, type StageWords, wideWorld, wordsBasis } from "./stageLawModules";
import { floatOf, noiseOffsets, wordOf } from "./uiLaneModules";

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
const { AnimPlayer, cueRoot } = await import("#/components/story/reader/effectAnim");
const { nodeWords, placeEmitters, wordsPosed } = await import("#/components/story/reader/effectStage");
const { engineWords, scriptTurn } = await import("#/lib/story/transformLaw");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Sys = (typeof LAW.systems)[number];
const FIX = { systems: [...LAW.systems, ...(INHERIT.systems as unknown as Sys[])] };
/** An inheriting system's extra rows: per frame the fed place and the emitter velocity word, each newborn's [frame, seed, velocity before, emitter velocity, velocity after], the engine's place words for each frame's pose. */
interface Inherits {
    anim: AnimData | null;
    feeds: number[][];
    births: number[][];
    enginePos: (number[] | null)[];
}
const inheritsOf = (s: Sys): Inherits | null => ((s as unknown as Partial<Inherits>).births ? (s as unknown as Inherits) : null);
const TURN: [number, number, number] = [0, 0, 0];
const ROOT = [37.5, -12.25];
const words = (v: readonly number[]): number[] => v.map(wordOf);
const mul3 = (m: readonly number[], v: readonly number[]): number[] => [0, 3, 6].map((i) => m[i] * v[0] + m[i + 1] * v[1] + m[i + 2] * v[2]);
const wideOf = (s: Sys): StageLawWide => (s.system.depth.law as unknown as { wide: StageLawWide }).wide;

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
        const src = inheritsOf(s)?.anim;
        const anim = src ? (structuredClone(src) as AnimData) : null;
        if (anim) cueRoot(anim);
        const player = anim ? new AnimPlayer(anim) : null;
        for (let i = 0; i < 60; i++) {
            if (anim && player) {
                player.advance(1 / 60);
                placeEmitters([e.data], { data: anim, player } as never, TURN, ROOT);
                e.data.storyLawRoot = null; // the composed rows stand at the origin root; effectStage.lawRoot.test.ts pins the root's carriage
            }
            update(1 / 60);
            seen(i, e);
        }
        return { draws: draws() };
    } finally {
        vi.restoreAllMocks();
    }
}

describe("stage systems on the wide law through the real loader and emitter", () => {
    it("runs twenty-two real systems that span the law's forms: Local and World simulation, every strength and scroll state, separate axes, Medium and Low quality, damping off, size and rotation amounts, gravity, Velocity and Force on curves, Limit Velocity on constants, curves and two curves, fixed and per-play seeds, Initial inherited velocity on one and two constants from a still, a moving and a turning emitter", () => {
        expect(FIX.systems.length).toBe(22);
        const w = FIX.systems.map(wideOf);
        expect(w.every((x) => x.words?.l2w.length === 9 && x.words.w2l.length === 9 && x.words.scale.length === 3)).toBe(true);
        const inh = FIX.systems.filter((s) => inheritsOf(s));
        expect(inh.length).toBe(7);
        expect(new Set(inh.map((s) => wideOf(s).inherit?.[0]))).toEqual(new Set(["const", "two"]));
        expect(inh.filter((s) => inheritsOf(s)?.anim).length).toBe(4);
        expect(inh.reduce((n, s) => n + (inheritsOf(s)?.births.length ?? 0), 0)).toBe(263);
        expect(new Set(w.map((x) => x.world))).toEqual(new Set([true, false]));
        expect(new Set(w.map((x) => x.noise?.quality))).toEqual(new Set([0, 1, 2]));
        expect(new Set(w.map((x) => x.noise?.strength[0]))).toEqual(new Set(["const", "two", "curve", "twocurves"]));
        expect(w.some((x) => x.noise?.separate)).toBe(true);
        expect(w.some((x) => x.noise?.scrollSpeed[0] === "curve")).toBe(true);
        expect(w.some((x) => x.noise?.damping === false)).toBe(true);
        expect(w.some((x) => (x.noise?.rotation ?? 0) !== 0) && w.some((x) => (x.noise?.size ?? null) !== null)).toBe(true);
        expect(new Set(w.filter((x) => x.gravity).map((x) => x.gravity?.[0])).size).toBeGreaterThanOrEqual(3);
        expect(w.some((x) => x.velocity?.some((a) => a[0] === "curve" || a[0] === "twocurves"))).toBe(true);
        expect(w.some((x) => x.force) && w.filter((x) => x.limit).length >= 8).toBe(true);
        expect(new Set(w.map((x) => x.limit?.magnitude[0]))).toEqual(new Set([undefined, "const", "two", "curve", "twocurves"]));
        expect(new Set(FIX.systems.map((s) => s.kind))).toEqual(new Set(["Emitter", "RamEmitter"]));
        const law = FIX.systems.map((s) => (s.system.depth.law as unknown as { seed: number | null }).seed);
        expect(law.some((x) => x === null) && law.some((x) => typeof x === "number")).toBe(true);
    });

    for (const s of FIX.systems) {
        it(`moves ${s.key} word for word as the composed law: every tracked particle's place, velocity and animated velocity after each of 60 frames, every live particle by digest, the scroll, its draws and its drawn place`, async () => {
            const w = wideOf(s);
            const inh = inheritsOf(s);
            let [rows, drawn, fed] = [0, 0, 0];
            let held = [0, 0, 0];
            const r = await runFrames(s, (i, e) => {
                if (e.lawWorld) {
                    const posed = e.data.storyWords as StageWords | undefined;
                    expect(e.lawWorld.basis, `${s.key} frame ${i} transform words`).toEqual(wordsBasis(posed ?? (w.words as StageWords)));
                }
                if (inh) {
                    const feed = inh.feeds.find((q) => q[0] === i);
                    held = feed ? feed.slice(4, 7) : held;
                    expect(words(e.move?.v ?? [0, 0, 0]), `${s.key} frame ${i} emitter velocity`).toEqual(held);
                    if (feed) {
                        expect(words(e.data.storyWords.pos), `${s.key} frame ${i} place`).toEqual(feed.slice(1, 4));
                        expect(feed.slice(1, 4), `${s.key} frame ${i} engine place`).toEqual(inh.enginePos[i]);
                        fed++;
                    }
                }
                const live = living(e);
                expect(live.length, `${s.key} frame ${i}`).toBe(s.live[i]);
                expect(digest(live), `${s.key} frame ${i}`).toBe(s.digest[i]);
                if (s.scroll[i] !== null) expect(wordOf(e.lawWorld.scroll), `${s.key} frame ${i}`).toBe(s.scroll[i]);
                for (const row of s.rows.filter((q) => q[0] === i)) {
                    const p = live.find((q) => q.nzBody.seed === s.seeds[row[1]]);
                    expect(p && bodyWords(p), `${s.key} frame ${i} particle ${row[1]}`).toEqual(row.slice(2, 11));
                    if (row[11] !== -1) expect(wordOf(p?.nzSize), `${s.key} frame ${i} size`).toBe(row[11]);
                    rows++;
                }
                const d = e.data;
                const unit = d.depth.unit;
                for (const p of live) {
                    const b = p.nzBody;
                    if (w.world) {
                        expect([p.x, p.y, p.z]).toEqual([b.p[0] * unit, b.p[1] * unit, (b.p[2] - 90) * unit]);
                        expect([p.vx, p.vy, p.vz]).toEqual(b.v.map((q: number) => q * unit));
                    } else {
                        const at = mul3(d.spawn3.lin, b.p);
                        expect([p.x, p.y, p.z]).toEqual([d.pos[0] + at[0], d.pos[1] + at[1], (d.depth.z ?? 0) + at[2]]);
                        expect([p.vx, p.vy, p.vz]).toEqual(mul3(d.spawn3.lin, b.v));
                    }
                    drawn++;
                }
            });
            expect(rows).toBe(s.rows.length);
            expect(drawn).toBe(s.live.reduce((a, b) => a + b, 0));
            expect(r.draws).toBe(s.draws);
            expect(fed).toBe(inh?.feeds.length ?? 0);
        }, 120_000);
    }

    it("poses the transform words only where the exported ones do not stand: an inheriting system every frame, one whose root the cue turns away from the prefab's own, none in Shape scaling", () => {
        const slash = FIX.systems.find((s) => s.key === "avg_064_flameslash_01/suduxian_01#4") as Sys;
        const still = FIX.systems.find((s) => !inheritsOf(s) && wideOf(s).world) as Sys;
        const anim = structuredClone(inheritsOf(slash)?.anim) as AnimData;
        cueRoot(anim);
        const node = (slash.system as unknown as { node: number }).node;
        const data = (s: Sys): Parameters<typeof wordsPosed>[0] => structuredClone(s.system) as never;
        expect(wordsPosed(data(slash), anim, null, node)).toBe(true);
        expect(wordsPosed(data(still), anim, null, node)).toBe(false);
        expect(wordsPosed(data(still), anim, [0, 0, 0], node)).toBe(false);
        expect(wordsPosed(data(still), anim, [0, 0, 30], node)).toBe(true);
        const plain = data(still);
        delete (plain as AnyE).depth.law;
        expect(wordsPosed(plain, anim, [0, 0, 30], node)).toBe(false);
        const player = new AnimPlayer(anim);
        player.advance(0.1);
        const pose = player.pose();
        const chain = [];
        for (let n: number | null | undefined = node; n != null; n = anim.nodes[n]?.parent) chain.push(pose.nodes[n]);
        const top = chain.length - 1;
        chain[top] = { ...chain[top], pos: [chain[top].pos[0] + ROOT[0], chain[top].pos[1] + ROOT[1], chain[top].pos[2]] };
        expect(nodeWords(anim, pose, [0, 0, 30], node, 1, ROOT)).toEqual(engineWords(chain, scriptTurn([0, 0, 30]), 1));
        expect(nodeWords(anim, pose, null, node, 0, ROOT)).toEqual(engineWords(chain, null, 0));
        expect(nodeWords(anim, pose, null, node, 2, ROOT)).toBeNull();
        const turned = data(still);
        placeEmitters([turned], { data: anim, player } as never, null, ROOT);
        expect(turned.storyWords).toBeUndefined();
    });

    it("adds the emitter's velocity word times the multiplier to every inheriting newborn's velocity as the engine's start routine does, the multiplier drawn from the particle's own seed", () => {
        let n = 0;
        for (const s of FIX.systems) {
            const inh = inheritsOf(s);
            if (!inh) continue;
            const d = structuredClone(s.system) as unknown as Parameters<typeof WORK.stageLawStep>[0];
            const dp = (d as AnyE).depth;
            for (const [frame, seed, ...rest] of inh.births) {
                const [pre, ev, post] = [rest.slice(0, 3).map(floatOf), rest.slice(3, 6).map(floatOf), rest.slice(6, 9)];
                const p = { x: 0, y: 0, z: 0, vx: pre[0] * dp.unit, vy: pre[1] * dp.unit, vz: pre[2] * dp.unit, nzBody: undefined as AnyE | undefined };
                vi.spyOn(Math, "random").mockReturnValue(seed / 4294967296);
                WORK.stageLawBorn(d, dp, p as never, ev);
                vi.restoreAllMocks();
                expect(p.nzBody?.seed).toBe(seed);
                expect(words(p.nzBody?.v ?? []), `${s.key} frame ${frame} seed ${seed}`).toEqual(post);
                if (ev.some((v) => v !== 0)) expect(post).not.toEqual(words(pre));
                n++;
            }
        }
        expect(n).toBe(263);
    });

    it("keeps the depth path without the block and draws the field seed once a play only with a random seed", async () => {
        const s = FIX.systems[0];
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
        expect(shown).toBeGreaterThan(0);
        const fixed = (s.system.depth.law as unknown as { seed: number | null }).seed !== null;
        expect(s.draws - plain.draws).toBe(s.born + (fixed ? 0 : 1));
    }, 120_000);

    it("moves a World particle in world units about the canvas plane and draws it through the unit, and a Local one in the system's own units", () => {
        const wide = {
            world: true,
            basis: [100, 0, 0, 0, 100, 0, 0, 0, 100],
            gravity: null,
            velocity: null,
            force: null,
            limit: null,
            noise: { frequency: 1, damping: true, octaves: 1, octaveScale: 2, octaveMultiplier: 0.5, quality: 2, separate: false, strength: ["const", 0], strengthY: ["const", 0], strengthZ: ["const", 0], scrollSpeed: ["const", 0], positionAmount: ["const", 1], rotation: 0, size: null },
        };
        const d = { pos: [0, 0], spawn3: { lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] }, duration: 1, looping: false, renderMode: "billboard" } as unknown as Parameters<typeof WORK.stageLawStep>[0];
        const dp = { cam: 10000, unit: 100, z: 0, world: true, law: { seed: 5, wide } } as unknown as Parameters<typeof WORK.stageLawStep>[1];
        const p = { x: 250, y: -120, z: 40, vx: 100, vy: 0, vz: -50, nzBody: undefined as AnyE | undefined };
        const w = { scroll: 0, off: noiseOffsets(5), w: [1, 0, 0, 0, 1, 0, 0, 0, 1], clock: 0, duration: 1, basis: { l2w: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], w2l: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], scale: [1, 1, 1] }, matrix: [] };
        const body = { p: [2.5, -1.2, 90.4].map(Math.fround), v: [1, 0, -0.5], a: [0, 0, 0], seed: 9 };
        p.nzBody = body;
        WORK.stageLawStep(d, dp, { wide } as never, w as never, p as never, 0, 1 / 60, false);
        expect(floatOf(wordOf(body.p[0]))).toBe(body.p[0]);
        expect([p.x, p.y, p.z]).toEqual([body.p[0] * 100, body.p[1] * 100, (body.p[2] - 90) * 100]);
        expect([p.vx, p.vy, p.vz]).toEqual(body.v.map((q) => q * 100));
        expect(body.p[0]).toBeCloseTo(2.5 + 1 / 60, 6);
    });

    it("turns a billboard against the engine's sign for a rotation amount and any other mesh with it, and takes a size amount's factor as the particle's own", () => {
        const noise = { frequency: 1, damping: true, octaves: 1, octaveScale: 2, octaveMultiplier: 0.5, quality: 2, separate: false, strength: ["const", 1], strengthY: ["const", 0], strengthZ: ["const", 0], scrollSpeed: ["const", 0], positionAmount: ["const", 1], rotation: 0.5, size: 0.5 };
        const wide = { world: false, basis: [100, 0, 0, 0, 100, 0, 0, 0, 100], gravity: null, velocity: null, force: null, limit: null, noise } as unknown as StageLawWide;
        const dp = { cam: 10000, unit: 100, z: 0, law: { seed: 5, wide } } as unknown as Parameters<typeof WORK.stageLawStep>[1];
        const dt = floatOf(wordOf(1 / 60));
        for (const [mode, sign] of [
            ["billboard", -1],
            ["stretch", -1],
            ["mesh", 1],
        ] as const) {
            const d = { pos: [0, 0], spawn3: { lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] }, duration: 1, looping: false, renderMode: mode } as unknown as Parameters<typeof WORK.stageLawStep>[0];
            const p = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rot: 0.25, nzSize: undefined as number | undefined, nzBody: { p: [0.1, 0.2, 0.3], v: [0, 0, 0], a: [0, 0, 0], seed: 9 } };
            const w = wideWorld(wide, noiseOffsets(5), 1);
            const want = noiseGeneral(wide.noise as NonNullable<StageLawWide["noise"]>, p.nzBody.p, [0, 0, 0], 9, 30, w.off, 0, dt);
            expect(want.rotation).not.toBeNull();
            expect(want.rotation).not.toBe(0);
            WORK.stageLawStep(d, dp, { wide } as never, w as never, p as never, 30, dt, false);
            expect(p.rot).toBe(0.25 + sign * (want.rotation as number));
            expect(p.nzSize).toBe(noiseSizeFactor(want.push[0], 0.5));
        }
    });
});
