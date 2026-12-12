/** The three kid parents on the stage law: the shapeless Local newborn's place and velocity words, Velocity over Lifetime, Limit Velocity and the step in single precision, the Birth record's command and place, and the kid's start place, against 0x81e204, 0x7ea58c, 0x9b55bc, 0x80c230, 0x7e4040, 0x7d7ed4 and 0x7e5650 run whole on each parent's own settings and transform words; and the runtime's own update loop against the engine replayed on its realisation. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import CHAIN from "./particles.kidChain.fixture.json";
import FIX from "./particles.kidParentLaw.fixture.json";
import { type StageLawWide, stageBasis, stageWideStep, velocityCurve, wideScrollTick, wideWorld } from "./stageLawModules";
import { floatOf, type LaneCurve, limitParticle, rsqrtRefined, wordOf } from "./uiLaneModules";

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
const { kidWordsPosed, nodeWords, placeEmitters } = await import("../../../../../story/reader/effectStage");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Sys = (typeof FIX.systems)[number];
const words = (v: readonly number[]): number[] => v.map(wordOf);
const fls = (v: readonly number[]): number[] => v.map(floatOf);
const limitOf = (s: Sys) => ({ magnitude: s.limit.magnitude as unknown as LaneCurve, dampen: s.limit.dampen, drag: 0, byArea: true, bySpeed: true });
const UNIT = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function wideOf(s: Sys, l2w: readonly number[] = UNIT, pos?: readonly number[]): StageLawWide {
    return {
        world: false,
        basis: [100, 0, 0, 0, 100, 0, 0, 0, 100],
        words: { l2w, w2l: UNIT, scale: [1, 1, 1], ...(pos ? { pos } : {}) },
        gravity: null,
        velocity: (s.velocity as unknown as LaneCurve[] | null) ?? null,
        force: null,
        noise: null,
        limit: { magnitude: s.limit.magnitude as unknown as LaneCurve, dampen: s.limit.dampen },
        inherit: null,
        start: s.start,
    };
}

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

describe("the kid parents on the stage law, word for word", () => {
    it("the start routine leaves a shapeless Local newborn at the frame's origin, on +Z at unit length, and the start speed routine scales it once", () => {
        expect(FIX.start.length).toBe(600);
        expect(rsqrtRefined(1)).toBe(1);
        for (const [s, , ...v] of FIX.start) {
            const sys = FIX.systems[s];
            const p: AnyE = { x: 3, y: -2, z: 5, vx: 0, vy: 0, vz: 0 };
            WORK.stageLawBorn({ pos: [0, 0], spawn3: { lin: [56, 0, 0, 0, 7, 0, 0, 0, 56] } } as never, { unit: 100, z: 0, law: { seed: null, wide: wideOf(sys) } } as never, p as never);
            expect(words(p.nzBody.v), sys.name).toEqual(v);
            expect(words(p.nzBody.p), sys.name).toEqual([0, 0, 0]);
        }
    });

    it("drops the start words for a World block and a block without one: those keep the pixel place and velocity", () => {
        const sys = FIX.systems[1];
        const p: AnyE = { x: 112.5, y: 0, z: 0, vx: 0, vy: 0, vz: 3656.25 };
        const lin = [56.25, 0, 0, 0, 56.25, 0, 0, 0, 56.25];
        WORK.stageLawBorn({ pos: [0, 0], spawn3: { lin } } as never, { unit: 100, z: 0, law: { seed: null, wide: { ...wideOf(sys), start: null } } } as never, p as never);
        expect(p.nzBody.v[2]).toBe(Math.fround(3656.25 / 56.25));
        expect(p.nzBody.p[0]).toBe(2);
        WORK.stageLawBorn({ pos: [0, 0], spawn3: { lin } } as never, { unit: 100, z: 0, law: { seed: null, wide: { ...wideOf(sys), world: true } } } as never, p as never);
        expect(p.nzBody.v[2]).toBe(Math.fround(3656.25 / 100));
    });

    it("Velocity over Lifetime on ctrl_01's constant axes equals 0x9b55bc on 200 particle-steps", () => {
        const axes = FIX.systems[0].velocity as unknown as LaneCurve[];
        expect(FIX.velocity.length).toBe(200);
        for (const [seed, pct, ...rest] of FIX.velocity) expect(words(velocityCurve(fls(rest.slice(0, 3)), seed, floatOf(pct), axes))).toEqual(rest.slice(3));
    });

    it("Limit Velocity on each parent's magnitude equals 0x80c230 on 200 particle-steps each", () => {
        expect(FIX.limit.length).toBe(600);
        for (const [s, dt, pct, seed, ...rest] of FIX.limit) {
            const got = limitParticle(limitOf(FIX.systems[s]), fls(rest.slice(0, 3)), fls(rest.slice(3, 6)), seed, floatOf(pct), floatOf(dt), 0);
            expect(words(got), FIX.systems[s].name).toEqual(rest.slice(6));
        }
    });

    it("one wide step with no noise is Velocity then Limit, equal to both routines run in one model on 200 particle-steps", () => {
        const sys = FIX.systems[0];
        const w = wideOf(sys);
        const k = wideWorld(w, [0, 0, 0], 1, stageBasis(w.basis));
        for (const [dt, pct, seed, ...rest] of FIX.chain) {
            const b = { p: [0, 0, 0], v: fls(rest.slice(0, 3)), a: [0, 0, 0], seed };
            const after = stageWideStep(w, b, k, floatOf(pct), floatOf(dt), false);
            expect([...words(b.v), ...words(b.a)]).toEqual(rest.slice(3));
            expect(after).toEqual({ rotation: null, sizeFactor: null });
        }
        wideScrollTick(w, k, 1 / 60, true);
        expect(k.scroll).toBe(0);
    });

    it("from birth through the wide steps and the step routine to the Birth record's place and command, then the kid's start place after the step back: 200 per real pair", () => {
        expect(FIX.trajectory.length).toBe(1000);
        const perPair = new Map<string, number>();
        let control = 0;
        for (const r of FIX.trajectory) {
            const sys = FIX.systems[r.s];
            const own = FIX.words[sys.name as keyof typeof FIX.words];
            const [l2w, pos] = [fls(own.cols.flat()), fls(own.pos)];
            const law = { seed: null, wide: wideOf(sys, l2w, pos) };
            const p: AnyE = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
            WORK.stageLawBorn({ pos: [0, 0], spawn3: { lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] } } as never, { unit: 100, z: 0, law } as never, p as never);
            const b = p.nzBody;
            b.seed = r.seed;
            const k = wideWorld(law.wide, [0, 0, 0], 1, stageBasis(law.wide.basis));
            const first = Math.fround(floatOf(r.dt) * floatOf(r.first));
            r.pcts.forEach((pct, i) => {
                stageWideStep(law.wide, b, k, floatOf(pct), i === 0 ? first : floatOf(r.dt), i === 0);
            });
            const tag = `${sys.name} ${r.kid}`;
            expect([...words(b.p), ...words(b.v), ...words(b.a)], tag).toEqual([...r.p, ...r.v, ...r.a]);
            const d = { depth: { law, unit: 100 } } as AnyE;
            expect(words(WORK.kidWord(d as never, p as never) ?? []), tag).toEqual(r.command);
            const spot = WORK.kidPlaceWord(d as never, p as never) ?? [];
            expect(words(spot), tag).toEqual(r.place);
            const kid: AnyE = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
            const seat = { at: spot, back: WORK.kidBack(fls(r.command), floatOf(r.h), floatOf(r.share), 1), from: [0, 0, 0] };
            WORK.stageLawBorn({ pos: [0, 0] } as never, { unit: 100, z: 0, law: { seed: null, wide: { ...wideOf(sys), world: true, start: null } } } as never, kid as never, fls(r.command), seat);
            expect(words(kid.nzBody.p), tag).toEqual(r.kidAt);
            const pixel = spot.map((q, i) => Math.fround(q - floatOf(r.command[i]) * floatOf(r.h) * floatOf(r.share)));
            if (JSON.stringify(words(pixel)) === JSON.stringify(r.kidAt)) control++;
            perPair.set(tag, (perPair.get(tag) ?? 0) + 1);
        }
        expect([...perPair.values()]).toEqual([200, 200, 200, 200, 200]);
        expect(control).toBeLessThan(1000);
    });
});

describe("the record's place and the start's step back on inputs the real pairs leave still", () => {
    it("every lane moving and speeds other than 1: 100 executed rows", () => {
        expect(FIX.adversarial.length).toBe(100);
        for (const r of FIX.adversarial) {
            expect(WORK.kidSpot(fls(r.p), fls(r.cols.flat()), fls(r.pos))).toEqual(fls(r.place));
            const kid: AnyE = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
            const seat = { at: fls(r.place), back: WORK.kidBack(fls(r.command), floatOf(r.h), floatOf(r.share), floatOf(r.pace)), from: [0, 0, 0] };
            WORK.stageLawBorn({ pos: [0, 0] } as never, { unit: 100, z: 0, law: { seed: null, wide: { ...wideOf(FIX.systems[0]), world: true, start: null } } } as never, kid as never, undefined, seat);
            expect(words(kid.nzBody.p)).toEqual(r.kidAt);
        }
    });

    it("the step back reads the place the shape term left: 100 rows of 0x7e5650 with that place standing in for 0x81e204's", () => {
        expect(FIX.shaped.length).toBe(100);
        for (const r of FIX.shaped) {
            const kid: AnyE = { x: r.px[0], y: r.px[1], z: r.px[2], vx: 0, vy: 0, vz: 0 };
            const seat = { at: fls(r.place), back: WORK.kidBack(fls(r.command), floatOf(r.h), floatOf(r.share), floatOf(r.pace)), from: [0, 0, 0] };
            WORK.stageLawBorn({ pos: [0, 0] } as never, { unit: 100, z: 0, law: { seed: null, wide: { ...wideOf(FIX.systems[0]), world: true, start: null } } } as never, kid as never, undefined, seat);
            expect(words(kid.nzBody.p)).toEqual(r.kidAt);
        }
    });
});

const parents = CHAIN.pairs.filter((p) => p.parent.depth);

describe("the kid parents on the law through the runtime's own loop", () => {
    it("poses the chain words of a kid law parent and not of one on the noise law", () => {
        expect(parents.length).toBe(3);
        for (const pair of parents) {
            const p = pair.parent as AnyE;
            expect(p.depth.law.wide.start).toBeTypeOf("number");
            expect(p.depth.law.wide.words.pos).toHaveLength(3);
            expect(kidWordsPosed(p as never, [p, ...pair.kids] as never)).toBe(true);
            const noisy = { ...p, depth: { ...p.depth, law: { ...p.depth.law, wide: { ...p.depth.law.wide, start: null } } } };
            expect(kidWordsPosed(noisy as never, [noisy, ...pair.kids] as never)).toBe(false);
        }
    });

    it("poses a kid law parent's words with the turn and place of its node at the cue root, and hands its World kids that root to carry", () => {
        const pair = parents[1];
        const node = { parent: null, pos: [-709.0616455078125, 366, 332.1456604003906], rot: [0.11499834060668945, 0.8242500424385071, -0.1808585822582245, 0.5240967869758606], scale: [100, 12.500001907348633, 99.9999771118164] };
        const rig = { data: { nodes: [node] }, player: { pose: () => ({ nodes: [node] }) } } as unknown as Parameters<typeof placeEmitters>[1];
        const sys = { ...pair.parent, node: 0 } as AnyE;
        const kids = pair.kids.map((k) => ({ ...k }));
        placeEmitters([sys, ...kids] as never, rig, null, [20, -7]);
        const at = nodeWords(rig.data, rig.player.pose(), null, 0, 0, [0, 0]) as AnyE;
        const moved = nodeWords(rig.data, rig.player.pose(), null, 0, 0, [20, -7]) as AnyE;
        expect(sys.storyKidWords.l2w).toEqual(moved.l2w);
        expect(words(sys.storyKidWords.pos)).toEqual(words(moved.pos));
        expect(words(sys.storyKidWords.pos)).not.toEqual(words(at.pos));
        expect(words(at.pos)).toEqual(words((pair.parent as AnyE).depth.law.wide.words.pos));
        expect(kids.map((k) => (k as AnyE).storyLawRoot)).toEqual(kids.map(() => [20, -7]));
    });

    it("every frame's law body and percent and every kid birth's ev and place word equal the engine replayed on the runtime's realisation, and the place word stands where the kid's pixel seat does", async () => {
        const loop = FIX.loop;
        let frames = 0;
        let born = 0;
        let far = 0;
        for (const [n, pair] of parents.entries()) {
            const want = loop.pairs[n];
            expect(want.file).toBe(pair.file);
            const spy = vi.spyOn(Math, "random").mockImplementation(seeded(loop.random));
            const data = { textureCount: 64, textures: Array.from({ length: 64 }, () => "0.png"), textureWrap: Array(64).fill(0), textureSampler: Array.from({ length: 64 }, () => [1, 0, 0]), skeletonScale: 0.01, systems: [pair.parent, ...pair.kids] };
            const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
            w.__PS_DEBUG = true;
            w.__psRegs = [];
            vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
            vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
            try {
                const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
                vi.unstubAllGlobals();
                if (!got) throw new Error("nothing loaded");
                const scene = new PIXI.Container();
                (scene as { storyView?: unknown }).storyView = true;
                scene.addChild(got.background, got.foreground);
                const parent = ((w.__psRegs?.[0]?.emitters ?? []) as AnyE[]).find((e) => e.data.name === pair.parent.name && (e.kids?.length ?? 0) > 0) as AnyE;
                const live = (): AnyE[] => (parent.particles ?? (parent.pool as AnyE[]).filter((p) => p.sprite.visible)).filter((p: AnyE) => p.nzBody);
                const births: AnyE[] = [];
                let frame = 0;
                for (const k of parent.kids ?? []) {
                    const bear = k.e.bear.bind(k.e);
                    k.e.bear = (b: AnyE) => {
                        births.push({ frame, b });
                        bear(b);
                    };
                }
                const part = want.parts[0];
                const rows = new Map(part.steps.map((s) => [s.frame, s]));
                for (frame = 0; frame < loop.frames; frame++) {
                    const pct0 = live().map((p) => wordOf(p.pct ?? 0));
                    got.update(1 / 60);
                    const row = rows.get(frame);
                    const on = live();
                    expect(on.length, `${pair.file} frame ${frame}`).toBe(row ? 1 : 0);
                    if (!row) continue;
                    const b = on[0].nzBody;
                    if (frame > part.steps[0].frame) expect(pct0).toEqual([row.pct0]);
                    expect(b.seed).toBe(part.seed);
                    expect([...words(b.p), ...words(b.v), ...words(b.a)], `${pair.file} frame ${frame}`).toEqual([...row.p, ...row.v, ...row.a]);
                    frames++;
                    const here = births.filter((q) => q.frame === frame);
                    expect(here.length).toBe(row.births ?? 0);
                    for (const q of here) {
                        expect(words(q.b.ev), `${pair.file} frame ${frame}`).toEqual(row.command);
                        expect(words(q.b.at.at), `${pair.file} frame ${frame}`).toEqual(row.place);
                        const px = [q.b.x / 100, q.b.y / 100, 90 + q.b.z / 100];
                        px.forEach((x, i) => {
                            far = Math.max(far, Math.abs(x - (q.b.at.at[i] - q.b.at.back[i])));
                        });
                        born++;
                    }
                }
            } finally {
                spy.mockRestore();
                vi.unstubAllGlobals();
                w.__PS_DEBUG = false;
            }
        }
        expect(frames).toBe(103);
        expect(born).toBe(286);
        expect(far).toBeLessThan(1e-4);
    }, 120_000);
});
