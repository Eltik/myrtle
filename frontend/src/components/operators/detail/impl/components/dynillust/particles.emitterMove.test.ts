import { describe, expect, it, vi } from "vitest";
import FIX from "./particles.emitterMove.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Case = (typeof FIX.cases)[number];
type Frame = [number[], number, number, number[], number, number, number | null, [number, number[], number[]][], number];

const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const UNIT = 100;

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

async function build(systems: Sys[]) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems };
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

const system = (c: Pick<Case, "rod" | "rate" | "speed" | "dur" | "looping" | "world" | "inherit">, ram = false, mark = true): Sys => ({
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
    ...(mark ? { emitLaw: true, emitterUnit: UNIT } : {}),
    simulationSpace: c.world ? "world" : "local",
    duration: fw(c.dur),
    looping: c.looping,
    maxParticles: 100000,
    simSpeed: fw(c.speed),
    lifetime: { mode: "const", v: 1000 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    pos: [0, 0],
    emission: { enabled: true, rate: { mode: "const", v: fw(c.rate) }, bursts: [] },
    rateOverDistance: { mode: "const", v: fw(c.rod) / UNIT },
    ...(c.inherit ? { inheritVelocity: c.inherit.state === 3 ? { mode: "initial", k: fw(c.inherit.k), kMin: fw(c.inherit.min) } : { mode: "initial", k: fw(c.inherit.k) } } : {}),
});

interface Birth {
    born: number;
    roam: boolean;
    shift: number[] | null;
    v: number[];
    z?: number;
}

/** Drives one emitter through the frames, each step after the stage wrote the emitter's place; per frame its velocity, remainder and newborns. */
async function drive(sys: Sys, frames: { at: number[]; dt: number }[], carry = 0) {
    const dice = vi.spyOn(Math, "random").mockImplementation(seeded(165));
    try {
        const { loaded, emitters } = await build([sys]);
        const e = emitters[0] as AnyE;
        e.emitAcc = carry;
        const live = (): AnyE[] => (Array.isArray(e.particles) ? e.particles : (e.pool as AnyE[]).filter((p) => p.sprite.visible));
        let got: Birth[] = [];
        const spawn = e.spawn.bind(e);
        e.spawn = () => {
            const before = new Set(live());
            const word = e.born;
            const roam = e.lapping as boolean;
            const shift = e.pathShift ? [...e.pathShift] : null;
            const r = spawn();
            const p = live().find((q) => !before.has(q));
            if (p) got.push({ born: wf(word), roam, shift, v: [p.vx, p.vy, p.vz ?? 0], z: p.z });
            return r;
        };
        const out: { v: number[]; acc: number; births: Birth[] }[] = [];
        for (const f of frames) {
            got = [];
            e.data.storyAt = f.at.map((q) => q * UNIT);
            loaded?.update(f.dt);
            out.push({ v: (e.move?.v ?? [0, 0, 0]).map(wf), acc: wf(e.emitAcc), births: got });
        }
        loaded?.destroy();
        return out;
    } finally {
        dice.mockRestore();
    }
}

/** A case cut where the engine played the system again: each piece runs on a fresh emitter that keeps the remainder, which Play leaves. */
function pieces(c: Case): { run: Frame[]; carry: number }[] {
    const out: { run: Frame[]; carry: number }[] = [];
    let last = 0;
    for (const f of c.frames as unknown as Frame[]) {
        if (f[2] || !out.length) out.push({ run: [], carry: fw(last) });
        out[out.length - 1].run.push(f);
        last = f[4];
    }
    return out;
}

describe("emitter velocity, rate over distance and inherited velocity: engine rows through the real emitter", () => {
    const cases = FIX.cases as Case[];

    it("takes the emitter's velocity as the engine does on every frame: 3D, the frame's own time, held under 1e-4 s, nothing after Play", async () => {
        let frames = 0;
        for (const c of cases.filter((k) => !k.name.includes("Custom"))) {
            for (const { run, carry } of pieces(c)) {
                const got = await drive(
                    system(c),
                    run.map((f) => ({ at: f[0].map(fw), dt: fw(f[1]) })),
                    carry,
                );
                run.forEach((f, i) => {
                    expect(got[i].v, `${c.name} frame ${i}`).toEqual(f[3]);
                });
                frames += run.length;
            }
        }
        expect(frames).toBeGreaterThan(700);
    }, 120_000);

    it("counts each frame's births over distance ahead of the steps on the shared remainder, each with the engine's part of the step", async () => {
        let roamed = 0;
        for (const c of cases.filter((k) => fw(k.rod) > 0)) {
            for (const ram of [false, true]) {
                for (const { run, carry } of pieces(c)) {
                    const got = await drive(
                        system(c, ram),
                        run.map((f) => ({ at: f[0].map(fw), dt: fw(f[1]) })),
                        carry,
                    );
                    run.forEach((f, i) => {
                        const tag = `${c.name}${ram ? " (shader emitter)" : ""} frame ${i}`;
                        const roam = got[i].births.filter((b) => b.roam);
                        expect(roam.length, tag).toBe(f[6] ?? 0);
                        expect(
                            roam.map((b) => b.born),
                            tag,
                        ).toEqual(f[7].map((b) => b[0]));
                        expect(got[i].births.length, tag).toBe(f[8]);
                        expect(got[i].acc, tag).toBe(f[4]);
                        if (!ram) roamed += roam.length;
                    });
                }
            }
        }
        expect(roamed).toBeGreaterThan(400);
    }, 300_000);

    it("sets a World birth back along the frame's straight path by its share of the travel, and a Local one nowhere", async () => {
        let placed = 0;
        for (const c of cases.filter((k) => fw(k.rod) > 0 && fw(k.startSpeed) === 0 && k.p0.every((q) => q === 0))) {
            for (const { run, carry } of pieces(c)) {
                const got = await drive(
                    system(c),
                    run.map((f) => ({ at: f[0].map(fw), dt: fw(f[1]) })),
                    carry,
                );
                run.forEach((f, i) => {
                    const roam = got[i].births.filter((b) => b.roam);
                    f[7].forEach((b, j) => {
                        const shift = roam[j]?.shift ?? [0, 0, 0];
                        expect(
                            [0, 1, 2].map((a) => wf(c.world ? (shift[a] ?? 0) / UNIT : 0)).map((w) => (w === 2 ** 31 ? 0 : w)),
                            `${c.name} frame ${i} birth ${j}`,
                        ).toEqual(b[1].map((w) => (w === 2 ** 31 ? 0 : w)));
                        if (!c.world) expect(roam[j]?.shift, `${c.name} frame ${i}`).toBeNull();
                        placed++;
                    });
                });
            }
        }
        expect(placed).toBeGreaterThan(300);
    }, 120_000);

    it("adds the emitter's velocity times k to a World newborn's start velocity in 3D, and nothing in Local space", async () => {
        let checked = 0;
        for (const c of cases.filter((k) => k.inherit && k.inherit.mode === 0)) {
            const inh = c.inherit as NonNullable<Case["inherit"]>;
            for (const { run, carry } of pieces(c)) {
                const got = await drive(
                    system(c),
                    run.map((f) => ({ at: f[0].map(fw), dt: fw(f[1]) })),
                    carry,
                );
                run.forEach((f, i) => {
                    const roam = got[i].births.filter((b) => b.roam);
                    f[7].forEach((b, j) => {
                        const mine = roam[j].v.map((q) => q / UNIT);
                        for (let a = 0; a < 3; a++) {
                            if (!c.world) {
                                expect(mine[a], `${c.name} frame ${i} axis ${a}`).toBe(0);
                                continue;
                            }
                            if (c.dir[a] !== 0) continue;
                            if (inh.state === 0) expect(wf(mine[a]), `${c.name} frame ${i} axis ${a}`).toBe(b[2][a]);
                            else {
                                const ve = fw(f[3][a]);
                                const [lo, hi] = [Math.fround(ve * fw(inh.min)), Math.fround(ve * fw(inh.k))].sort((x, y) => x - y);
                                expect(mine[a] >= lo && mine[a] <= hi, `${c.name} frame ${i} axis ${a}`).toBe(true);
                                expect(fw(b[2][a]) >= lo && fw(b[2][a]) <= hi).toBe(true);
                            }
                            checked++;
                        }
                    });
                });
            }
        }
        expect(checked).toBeGreaterThan(60);
    }, 120_000);

    it("counts over depth travel the plane cannot see, and still on the frame a one-shot system reaches its duration", async () => {
        const at = (k: number, axis: number) => [0, 1, 2].map((a) => (a === axis ? Math.fround(0.1 * k) : 0));
        const a = await drive(
            system({ rod: wf(30), rate: 0, speed: wf(1), dur: wf(5), looping: true, world: true, inherit: null }),
            [0, 1, 2, 3, 4].map((k) => ({ at: at(k, 2), dt: Math.fround(1 / 60) })),
        );
        expect(a.map((f) => f.births.length)).toEqual(FIX.smallest.a.map((r) => r.n ?? 0));
        expect(a.map((f) => fw(f.v[2]))).toEqual(FIX.smallest.a.map((r) => Math.fround(r.vel[2])));
        const b = await drive(
            system({ rod: wf(20), rate: 0, speed: wf(1), dur: wf(0.05), looping: false, world: true, inherit: null }),
            [0, 1, 2, 3, 4, 5].map((k) => ({ at: at(k, 0), dt: Math.fround(1 / 60) })),
        );
        expect(b.map((f) => f.births.length)).toEqual(FIX.smallest.b.map((r) => r.n ?? 0));
    });

    it("carries the depth part of a World birth's back-shift and of its inherited velocity onto a particle that keeps a depth", async () => {
        const c = cases.find((k) => k.name === "distance: constant velocity with z travel, World") as Case;
        const k = fw(wf(0.1));
        const sys = { ...system(c), depth: { cam: 10, z: 0, unit: UNIT, world: true }, inheritVelocity: { mode: "initial", k } };
        const run = pieces(c)[0].run;
        const got = await drive(
            sys,
            run.map((f) => ({ at: f[0].map(fw), dt: fw(f[1]) })),
        );
        let seen = 0;
        run.forEach((f, i) => {
            const roam = got[i].births.filter((b) => b.roam);
            f[7].forEach((b, j) => {
                expect(wf((roam[j].z ?? 0) / UNIT), `frame ${i} birth ${j}`).toBe(b[1][2]);
                expect(roam[j].v[2] / UNIT, `frame ${i} birth ${j}`).toBe(Math.fround(fw(f[3][2]) * k));
                seen++;
            });
        });
        expect(seen).toBeGreaterThan(10);
    });

    it("counts nothing over distance on the frame the start delay runs out, and from the next frame on", async () => {
        const sys = { ...system({ rod: wf(30), rate: 0, speed: wf(1), dur: wf(5), looping: true, world: true, inherit: null }), emitDelay: [Math.fround(0.04)] };
        const got = await drive(
            sys,
            [0, 1, 2, 3, 4, 5].map((k) => ({ at: [Math.fround(0.1 * k), 0, 0], dt: Math.fround(1 / 60) })),
        );
        const shed = got.map((f) => f.births.filter((b) => b.roam).length);
        expect(shed.slice(0, 3)).toEqual([0, 0, 0]);
        expect(shed.slice(3).every((n) => n > 0)).toBe(true);
        expect(fw(got[2].v[0])).toBeGreaterThan(5);
    });

    it("leaves a system the exporter did not release on the old count, and an operator emitter as it was", async () => {
        const c = cases.find((k) => k.name === "distance: constant velocity, World space") as Case;
        const run = pieces(c)[0].run.map((f) => ({ at: f[0].map(fw), dt: fw(f[1]) }));
        const old = await drive(system(c, false, false), run);
        expect(old.every((f) => f.births.every((b) => !b.roam || b.shift === null || b.shift.length === 2))).toBe(true);
        expect(old.every((f) => f.v.every((w) => w === 0))).toBe(true);
    });
});
