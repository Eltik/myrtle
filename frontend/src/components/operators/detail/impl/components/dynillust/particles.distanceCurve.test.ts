import { describe, expect, it, vi } from "vitest";
import FIX from "./particles.distanceCurve.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Case = (typeof FIX.cases)[number];
type Frame = [number, number, number, number, number[], [number, number, number] | null, number[]];

const fw = (w: number): number => new Float32Array(new Uint32Array([w >>> 0]).buffer)[0];
const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const UNIT = 100;
const rod = (c: Case) => ({ mode: "curve" as const, curve: [{ t: 0, v: 0, k: c.k }] });

async function build(sys: Record<string, unknown>) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        return { loaded, e: (w.__psRegs[0]?.emitters ?? [])[0] as AnyE };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const system = (c: Case, ram: boolean): Record<string, unknown> => ({
    blend: "additive",
    tex: 0,
    renderMode: ram ? "mesh" : "billboard",
    ...(ram
        ? {
              mesh: { pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] },
              ram: {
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
                  borderWidth: 0,
                  amount: 0,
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
              },
          }
        : {}),
    storyExact: true,
    stepAge: true,
    birthSpread: true,
    emitLaw: true,
    emitterUnit: UNIT,
    simulationSpace: "world",
    duration: c.duration,
    looping: c.looping,
    maxParticles: 100000,
    simSpeed: 1,
    lifetime: { mode: "const", v: 1000 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    pos: [0, 0],
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
    rateOverDistance: rod(c),
});

describe("a rate over distance on one curve, counted as the engine's frame wrapper counts it", () => {
    it("reads the curve at the frame's end over the duration and gives the engine's count, spacing pair and remainder on every frame", () => {
        let counts = 0;
        for (const c of FIX.cases) {
            for (const [i, fr] of (c.frames as Frame[]).entries()) {
                const [dt, clock, owed, b0, vel, dist] = fr;
                const tag = `${c.name} frame ${i}`;
                if (!c.looping && fw(clock) >= Math.fround(c.duration)) {
                    expect(dist, tag).toBeNull();
                    continue;
                }
                const r = WORK.distanceRate(rod(c), UNIT, fw(clock), fw(owed), fw(dt), c.duration, c.looping);
                if (!dist) throw new Error(`${tag}: the engine counts every playing frame`);
                if (r > 0) {
                    const [n, a, b] = WORK.distanceCount(r, fw(dt), vel.map(fw), fw(b0));
                    expect([n, wf(a), wf(b)], tag).toEqual(dist);
                } else expect([dist[0], dist[2]], tag).toEqual([0, b0]);
                counts++;
            }
        }
        expect(counts).toBe(FIX.counts);
    });

    it("takes a constant at the px a unit stands for and counts nothing while a curve's scalar is not above 0", () => {
        expect(WORK.distanceRate({ mode: "const", v: 0.04 }, UNIT, 0.5, 0, 1 / 60, 1, true)).toBe(Math.fround(4));
        const c = FIX.cases[0];
        expect(WORK.distanceRate({ mode: "curve", curve: [{ t: 0, v: 0, k: { ...c.k, s: 0 } }] }, UNIT, 0.1, 0, Math.fround(1 / 60), c.duration, c.looping)).toBe(0);
        expect(WORK.distanceRate(null, UNIT, 0.1, 0, 0.1, 1, true)).toBe(0);
        const bump = FIX.cases.find((q) => q.name.startsWith("bump")) as Case;
        const flipped = { mode: "curve" as const, curve: [{ t: 0, v: 0, k: { ...bump.k, s: -6 } }] };
        expect(WORK.keysRaw(flipped.curve[0].k, 1)).toBeGreaterThan(0);
        expect(WORK.distanceRate(flipped, UNIT, 0.99, 0, Math.fround(1 / 60), 1, false)).toBe(0);
    });

    it("reads the curve at the clock plus the owed time plus the step, wrapped when looping and capped at the duration otherwise", () => {
        const k = FIX.cases[0].k;
        const r = { mode: "curve" as const, curve: [{ t: 0, v: 0, k }] };
        const f = Math.fround;
        const [clock, owed, step, dur] = [f(0.03), f(4e-7), f(1 / 60), f(0.18000000715255737)];
        const t = f(f(owed + step) + clock);
        expect(WORK.distanceRate(r, UNIT, clock, owed, step, dur, false)).toBe(WORK.keysRaw(k, f(Math.min(dur, t) / dur)));
        expect(WORK.distanceRate(r, UNIT, f(0.17), owed, step, dur, false)).toBe(WORK.keysRaw(k, 1));
        expect(WORK.distanceRate(r, UNIT, f(0.17), owed, step, dur, true)).toBe(WORK.keysRaw(k, f(f(f(f(owed + step) + f(0.17)) % dur) / dur)));
        expect(WORK.distanceRate(r, UNIT, clock, owed, step, dur, false)).not.toBe(WORK.distanceRate(r, UNIT, clock, 0, step, dur, false));
    });

    it("drives both emitters frame by frame through the engine's births and remainders", async () => {
        let roamed = 0;
        for (const ram of [false, true]) {
            for (const c of FIX.cases) {
                const { loaded, e } = await build(system(c, ram));
                const spawn = e.spawn.bind(e);
                let n = 0;
                e.spawn = () => {
                    if (e.lapping) n++;
                    return spawn();
                };
                for (const [i, fr] of (c.frames as Frame[]).entries()) {
                    n = 0;
                    e.data.storyAt = fr[6].map((w) => fw(w) * UNIT);
                    loaded?.update(fw(fr[0]));
                    const tag = `${c.name}${ram ? " (shader emitter)" : ""} frame ${i}`;
                    expect(n, tag).toBe(fr[5]?.[0] ?? 0);
                    if (fr[5]) expect(wf(e.emitAcc), tag).toBe(fr[5][2]);
                    roamed += n;
                }
                loaded?.destroy();
            }
        }
        expect(roamed).toBeGreaterThan(400);
    }, 300_000);
});
