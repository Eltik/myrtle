import { describe, expect, it, vi } from "vitest";
import MAIN from "./particles.kidLaw.fixture.json";
import FLOWER from "./particles.kidLawFlower.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Sys = Parameters<typeof WORK.kidPass>[0];
type Case = { kids: (Sys & { prob: number; name: string })[]; matrix: number[] | null; calls: { lanes: number[]; parts: [number, number, number, number[], number[], number[], number[]][]; emits: number[][] }[] };

const f = Math.fround;
const word = (u: number): number => new Float32Array(new Uint32Array([u >>> 0]).buffer)[0];
const bits = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const STEP = word(0x34000001);

/** The engine's 23-bit hash of a particle's seed: the integer, which the engine scales by its step and the reader's own draw reaches from a uniform word. */
function hash23(seed: number, salt: number): number {
    let v0 = (seed + salt) >>> 0;
    const v1 = (0x714acb3f + Math.imul(v0, 0x6ab51b9d)) >>> 0;
    v0 = (v0 ^ (v0 << 11)) >>> 0;
    const v2 = (v1 >>> 19) ^ (v0 >>> 8);
    return (v0 ^ v2 ^ v1) & 0x7fffff;
}
const scaled = (k: number): number => f(f(k) * STEP);
const uniform = (k: number): number => k / 8388608;

const mag = (v: number[]): number => f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));
const turned = (m: number[], v: number[]): number[] => [0, 1, 2].map((r) => f(f(f(m[r] * v[0]) + f(m[4 + r] * v[1])) + f(m[8 + r] * v[2])));

/** The Birth pass over one engine call, entry by entry over the call's particles, on the engine's own words: each emit pair the law gives, and the remainders left on the particles. */
function pass(c: Case, call: Case["calls"][number]): { emits: number[][]; acc: number[][] } {
    const acc = call.parts.map((p) => [word(p[5][0]), word(p[5][1])]);
    const emits: number[][] = [];
    c.kids.forEach((d, e) => {
        call.parts.forEach(([pct, inv, seed, vel, avel], li) => {
            if (f(d.prob) === 0 || scaled(hash23(seed, 0x5aa47f98)) > f(d.prob)) return;
            const vl = [0, 1, 2].map((j) => f(word(vel[j]) + word(avel[j])));
            const vw = c.matrix ? turned(c.matrix, vl) : vl;
            const got = WORK.kidPass(d, word(pct), word(inv), word(call.lanes[li % 4]), WORK.kidDelay(d, uniform(hash23(seed, 0x34bfa39a))), acc[li][e] ?? 0, [mag(vl), mag(vw)], (lo, hi) => WORK.kidFired(d, lo, hi));
            if (!got) return;
            if (!d.subTally) acc[li][e] = got.acc;
            const dist = got.dist ?? [0, 0, 0];
            if (dist[0] || got.time[0]) emits.push([e, dist[0], dist[0] ? bits(dist[1]) : 0, dist[0] ? bits(dist[2]) : 0, got.time[0], got.time[1], bits(got.time[2]), bits(got.time[3]), bits(got.span), bits(got.nprev), bits(got.ncl)]);
        });
    });
    return { emits, acc: acc.map((a) => a.map(bits)) };
}

/** A word that follows a rate the engine read off a curve the rig built in double precision, where the reader builds Unity's cubic in single (a unit in the last place of a coefficient): within 2e-6 of the count's scale. */
const near = (a: number, b: number, keyed: boolean): boolean => (keyed ? Math.abs(word(a) - word(b)) <= 2e-6 * Math.max(1, Math.abs(word(b))) : a === b);

/** A burst between two constants draws its count on the reader's own random stream, so only its range is compared there. */
function same(c: Case, mine: number[], engine: number[]): boolean {
    const drawn = c.kids[engine[0]].emission?.bursts?.some((b) => b.draws);
    const keyed = c.kids[engine[0]].rateOverDistance?.mode === "curve";
    const head = [0, 1, 5, 6, 9, 10];
    const tail = [7, 8, ...(engine[1] ? [2, 3] : [])];
    if (!head.every((k) => mine[k] === engine[k]) || !tail.every((k) => near(mine[k], engine[k], keyed && k !== 8))) return false;
    return drawn ? mine[4] - mine[5] >= 4 && mine[4] - mine[5] <= 5 && engine[4] - engine[5] >= 4 && engine[4] - engine[5] <= 5 : mine[4] === engine[4];
}

function runCase(name: string, c: Case): number {
    let pairs = 0;
    for (const call of c.calls) {
        const got = pass(c, call);
        expect(got.emits.length, name).toBe(call.emits.length);
        got.emits.forEach((m, k) => {
            expect(same(c, m, call.emits[k]), `${name} ${JSON.stringify(m)} against ${JSON.stringify(call.emits[k])}`).toBe(true);
        });
        call.parts.forEach((p, li) => {
            c.kids.forEach((d, e) => {
                if (e < 2 && !d.subTally) expect(near(got.acc[li][e], p[6][e], d.rateOverDistance?.mode === "curve"), name).toBe(true);
            });
        });
        pairs += call.emits.length;
    }
    return pairs;
}

describe("a sub-emitter child's births run on its parent particle's single-precision clock", () => {
    it("gives every emit pair of the engine on eight real parents, both counts, both spacing pairs, the span and the two clocks, and the remainders of the first two links", () => {
        let pairs = 0;
        for (const [name, c] of Object.entries(MAIN.cases as unknown as Record<string, Case>)) pairs += runCase(name, c);
        expect(pairs).toBe(409);
    });

    it("draws flower_02's delay between its two constants in Unity's order, minimum first, on the particle's delay word", () => {
        const c = (FLOWER.cases as unknown as Record<string, Case>)["avg_064_firework_01/spark_add_02"];
        expect(c.kids[1].subDelay).toEqual([0.5, 0]);
        expect(WORK.kidDelay(c.kids[1], 0)).toBe(0.5);
        expect(WORK.laneDraw(uniform(1234567))).toBe(scaled(1234567));
        expect(runCase("spark_add_02", c)).toBe(516);
    });

    it("keeps no child of a parent past its life or past the child's duration, and lets a looping child run on", () => {
        const kid = { looping: false, duration: 0.3, emission: { enabled: true, rate: { mode: "const", v: 10 }, bursts: [] } } as unknown as Sys;
        const none = () => 0;
        expect(WORK.kidPass(kid, f(29.9), 1, f(1 / 60), 0, 0, [0, 0], none)).not.toBeNull();
        expect(WORK.kidPass(kid, f(30.1), 1, f(1 / 60), 0, 0, [0, 0], none)).toBeNull();
        expect(WORK.kidPass({ ...kid, looping: true }, f(30.1), 1, f(1 / 60), 0, 0, [0, 0], none)).not.toBeNull();
        expect(WORK.kidPass({ ...kid, looping: true }, f(100.5), 1, f(1 / 60), 0, 0, [0, 0], none)).toBeNull();
        expect(WORK.kidPass(kid, f(5), 1, f(1 / 60), 0.1, 0, [0, 0], none)).toBeNull();
    });

    it("counts a rate on the clock's span from 0 and a constant rate over distance per world unit, each with its spacing pair", () => {
        const kid = { looping: false, duration: 1, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.1 }, subUnit: 100 } as unknown as Sys;
        const dt = f(1 / 60);
        const waking = WORK.kidPass(kid, f(10.5), 1, dt, f(0.1), 0, [0, 0], () => 0);
        expect(waking?.prev).toBeLessThan(0);
        expect(waking?.time[3]).toBe(f(f(waking?.clock ?? 0) * 30));
        const live = WORK.kidPass(kid, f(10), 1, dt, 0, 0, [0, 2], () => 0);
        if (!live?.dist) throw new Error("the child emits over distance");
        const rod = f(f(10 * live.span) * 2);
        expect(live.dist[1]).toBe(f(1 / rod));
        const time = f(f(live.clock - live.prev) * 30);
        expect(live.time[2]).toBe(f(1 / time));
        expect(live.time[3]).toBe(f(f(time + live.dist[2]) - Math.trunc(f(time + live.dist[2]))));
    });

    it("fires a repeating burst on Unity's repeat clock, where its time is the end of the span", () => {
        const ring = (MAIN.arrow.systems as unknown as Sys[])[3];
        expect(ring.emitRepeat).toEqual([[0, 4, f(0.1)]]);
        const c0 = f(0.2);
        expect(WORK.kidFired(ring, f(c0 - f(1 / 60)), c0)).toBe(1);
        expect(WORK.kidFired(ring, f(0.21), f(0.29))).toBe(0);
    });
});

async function build(systems: unknown[], textures: unknown) {
    const data = { textureCount: Array.isArray(textures) ? textures.length : 1, textures, skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        return { loaded, emitters: w.__psRegs[0]?.emitters ?? [] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

describe("avg_071_arrow_01's arrow bears its three children frame by frame as the engine does", () => {
    it("fires ring 01's third repeat on frame 19 and counts dot 01 and star01 over the arrow's world speed in world units", async () => {
        const [parent, ...kids] = MAIN.arrow.systems as AnyE[];
        const { loaded, emitters } = await build([{ ...parent, velocityClamp: null }, ...kids], MAIN.arrow.textures);
        const counts = [0, 0, 0];
        emitters.slice(1).forEach((e, k) => {
            const bear = e.bear.bind(e);
            e.bear = (b: unknown) => {
                counts[k] += 1;
                bear(b);
            };
        });
        const per: number[][] = [];
        for (let i = 0; i < MAIN.births.length; i++) {
            counts.fill(0);
            loaded?.update(1 / 60);
            per.push([...counts]);
        }
        expect(per).toEqual(MAIN.births);
        expect(per[19][2]).toBe(1);
        expect(per[18][2]).toBe(0);
    });

    it("sets every burst birth of a child at the start of its span", async () => {
        const [parent, , , ring] = MAIN.arrow.systems as AnyE[];
        const burst = { ...ring, emitRepeat: null, emission: { ...ring.emission, bursts: [{ t: 0, count: 3 }] } };
        const { loaded, emitters } = await build([{ ...parent, velocityClamp: null, subLinks: [parent.subLinks[2]] }, burst], MAIN.arrow.textures);
        const steps: number[] = [];
        const bear = emitters[1].bear.bind(emitters[1]);
        emitters[1].bear = (b: { step: number }) => {
            steps.push(b.step);
            bear(b);
        };
        loaded?.update(1 / 60);
        expect(steps).toHaveLength(3);
        for (const s of steps) expect(s).toBeLessThan(1e-9);
    });

    it("hands the children the arrow's speed at a hundred px a unit: its world velocity over 100 is the engine's", async () => {
        const [parent] = MAIN.arrow.systems as AnyE[];
        const { loaded, emitters } = await build([{ ...parent, velocityClamp: null }], MAIN.arrow.textures);
        loaded?.update(1 / 60);
        const p = (emitters[0].particles ?? emitters[0].pool).find((q: AnyE) => q.sprite?.visible !== false);
        const engine = (MAIN.parentSpeed[0] as number[]).map(word);
        const mine = [p.vx, p.vy, p.vz].map((v: number) => v / 100);
        expect(mag(mine)).toBeCloseTo(mag(engine), 4);
    });
});
