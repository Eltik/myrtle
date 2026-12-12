import { describe, expect, it, vi } from "vitest";
import TALLY from "./particles.kidTally.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Sys = Parameters<typeof WORK.kidPass>[0];
type Case = { kids: (Sys & { prob: number; name: string })[]; matrix: number[]; calls: { lanes: number[]; parts: [number, number, number, number[], number[], number[], number[]][]; emits: number[][] }[] };

const f = Math.fround;
const word = (u: number): number => new Float32Array(new Uint32Array([u >>> 0]).buffer)[0];
const bits = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const STEP = word(0x34000001);

function hash23(seed: number, salt: number): number {
    let v0 = (seed + salt) >>> 0;
    const v1 = (0x714acb3f + Math.imul(v0, 0x6ab51b9d)) >>> 0;
    v0 = (v0 ^ (v0 << 11)) >>> 0;
    return (v0 ^ ((v1 >>> 19) ^ (v0 >>> 8)) ^ v1) & 0x7fffff;
}

/** The record's l2w columns as the reader's words carry them: column j at 3j. */
const columns = (m: number[]): number[] => [0, 1, 2, 4, 5, 6, 8, 9, 10].map((k) => m[k]);

/** The Birth pass over one engine call through the reader's own words: the local lane sum, the command word and {@link WORK.kidSpeeds}. */
function pass(c: Case, call: Case["calls"][number]): number[][] {
    const acc = call.parts.map((p) => [word(p[5][0]), word(p[5][1])]);
    const out: number[][] = [];
    c.kids.forEach((d, e) => {
        call.parts.forEach(([pct, inv, seed, vel, avel], li) => {
            if (f(d.prob) === 0 || f(f(hash23(seed, 0x5aa47f98)) * STEP) > f(d.prob)) return;
            const v = vel.map(word);
            const a = avel.map(word);
            const speeds = WORK.kidSpeeds(
                [0, 1, 2].map((k) => f(f(v[k]) + f(a[k]))),
                WORK.kidCommand(v, a, columns(c.matrix)),
            );
            const got = WORK.kidPass(d, word(pct), word(inv), word(call.lanes[li % 4]), WORK.kidDelay(d, hash23(seed, 0x34bfa39a) / 8388608), acc[li][e] ?? 0, speeds, (lo, hi) => WORK.kidFired(d, lo, hi));
            if (!got) return;
            if (!d.subTally) acc[li][e] = got.acc;
            const dist = got.dist ?? [0, 0, 0];
            if (dist[0] || got.time[0]) out.push([e, dist[0], dist[0] ? bits(dist[1]) : 0, dist[0] ? bits(dist[2]) : 0, got.time[0], got.time[1], bits(got.time[2]), bits(got.time[3]), bits(got.span), bits(got.nprev), bits(got.ncl)]);
        });
    });
    return out;
}

describe("avg_064_slashscreen_01's ctrl_01 bears its six children on the engine's Birth pass, the later links rebuilding their remainder", () => {
    const cases = TALLY.cases as unknown as Record<string, Case>;

    it("gives every emit pair word for word on three parent speeds, the four distance-curve links past the second included", () => {
        let pairs = 0;
        let tallied = 0;
        for (const [name, c] of Object.entries(cases)) {
            for (const call of c.calls) {
                expect(pass(c, call), name).toEqual(call.emits);
                pairs += call.emits.length;
                tallied += call.emits.filter((e) => e[0] >= 2).length;
            }
        }
        expect(pairs).toBe(TALLY.pairs);
        expect(tallied).toBe(TALLY.tallied);
        expect(tallied).toBeGreaterThanOrEqual(200);
    });

    it("reads the later links' tally in engine units: the rate and the distance scalar per px, at the px a unit stands for", () => {
        const kids = cases["ctrl_01 at (140,0,0)"].kids;
        expect(kids.slice(2).map((k) => [k.subTally, k.subUnit, k.emitLaw])).toEqual([
            [[0, 0.01], 100, true],
            [[0, 0.02], 100, true],
            [[0, 0.02], 100, true],
            [[0, 0.03], 100, true],
        ]);
    });

    it("rebuilds a later link's remainder from the particle's own-space speed, not its world speed", () => {
        const c = cases["ctrl_01 at (300,120,-40)"];
        const d = c.kids[2];
        const local = [f(3), f(1.2), f(-0.4)];
        const cmd = WORK.kidCommand(local, [0, 0, 0], columns(c.matrix));
        const [own, world] = WORK.kidSpeeds(local, cmd);
        expect(own).not.toBe(world);
        const at = WORK.kidPass(d, f(50), f(5), f(1 / 60), 0, 0, [own, world], () => 0);
        const swapped = WORK.kidPass(d, f(50), f(5), f(1 / 60), 0, 0, [world, world], () => 0);
        if (!at?.dist || !swapped?.dist) throw new Error("the link emits over distance");
        const tally = d.subTally as [number, number];
        const turns = f(at.clock * f(f(tally[0]) + f(own * f(tally[1] * 100))));
        const keys = (d.rateOverDistance as { curve: { k: Parameters<typeof WORK.keysRaw>[0] }[] }).curve[0].k;
        const amount = f(f(Math.max(WORK.keysRaw(keys, f(at.clock / f(d.duration))), 0) * at.span) * world);
        const sum = f(f(turns - Math.trunc(turns)) + amount);
        expect(at.dist).toEqual([Math.trunc(sum), f(1 / amount), f(sum - Math.trunc(sum))]);
        expect(swapped.dist[2]).not.toBe(at.dist[2]);
    });
});

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

async function load(systems: unknown[]): Promise<{ update: (dt: number) => void; ems: AnyE[] }> {
    const data = { textureCount: 64, textures: Array.from({ length: 64 }, () => "0.png"), textureWrap: Array(64).fill(0), textureSampler: Array.from({ length: 64 }, () => [1, 0, 0]), skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        if (!got) throw new Error("nothing loaded");
        return { update: (dt) => got.update(dt), ems: (w.__psRegs?.[0]?.emitters ?? []) as AnyE[] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

describe("the live loop hands the later links the parent particle's own words", () => {
    it("takes the own-space word as velocity plus animated velocity lane by lane, only on a kid law parent", () => {
        const parent = (TALLY.chain as unknown as Sys[])[0];
        const body = { p: [0, 0, 0], v: [f(1.25), f(-0.5), f(3)], a: [f(140), f(0.1), f(-2.5)], seed: 1 };
        expect(WORK.kidLocalWord(parent, { nzBody: body } as never)).toEqual([0, 1, 2].map((k) => f(body.v[k] + body.a[k])));
        expect(WORK.kidLocalWord({ ...parent, depth: undefined } as Sys, { nzBody: body } as never)).toBeUndefined();
    });

    it("bears each tallied child's births at the steps the Birth pass gives on the parent's local and command words", async () => {
        const { update, ems } = await load(TALLY.chain as unknown[]);
        const parent = ems.find((e) => e.data.name === "ctrl_01") as AnyE;
        const kids = (parent.kids ?? []) as AnyE[];
        const steps = kids.map(() => [] as number[]);
        kids.forEach((k, i) => {
            const bear = k.e.bear.bind(k.e);
            k.e.bear = (b: AnyE) => {
                steps[i].push(bits(b.step));
                bear(b);
            };
        });
        const dt = f(1 / 60);
        let checked = 0;
        for (let frame = 0; frame < 14; frame++) {
            for (const s of steps) s.length = 0;
            update(1 / 60);
            if (frame === 0) continue;
            const live = ((parent.particles ?? parent.pool ?? []) as AnyE[]).filter((p) => p.kid && p.sprite?.visible !== false);
            kids.forEach((k, i) => {
                const d = k.d as Sys;
                if (!d.subTally) return;
                const want: number[] = [];
                for (const p of live) {
                    if (WORK.laneDraw(p.kid.luck) > f(k.prob)) continue;
                    const local = WORK.kidLocalWord(parent.data, p as never);
                    const cmd = WORK.kidWord(parent.data, p as never);
                    if (!local || !cmd) throw new Error("a kid law parent carries its words");
                    const got = WORK.kidPass(d, p.pct, p.inv, dt, WORK.kidDelay(d, p.kid.wait), 0, WORK.kidSpeeds(local, cmd), (lo, hi) => WORK.kidFired(d, lo, hi));
                    if (!got) continue;
                    const share = (a: number, b: number, j: number): number => Math.min(1, Math.max(Math.fround(1e-6), f(a * f(b + j))));
                    for (let j = 0; j < (got.dist?.[0] ?? 0); j++) want.push(bits(f(got.span * share(got.dist?.[1] ?? 1, got.dist?.[2] ?? 0, j))));
                }
                expect(steps[i].slice().sort(), `${d.name} frame ${frame}`).toEqual(want.sort());
                checked += want.length;
            });
        }
        expect(checked).toBeGreaterThan(0);
    }, 120_000);
});
