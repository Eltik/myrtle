import { describe, expect, it, vi } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({
    fillStyle: "",
    fillRect: () => {},
    drawImage: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }),
})) as unknown as HTMLCanvasElement["getContext"];
const { loadParticles } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { runtimeStoryFeatures, silenceUnprovided } = await import("./storyNeeds");

// biome-ignore lint/suspicious/noExplicitAny: emitter internals the runtime keeps private
type Any = Record<string, any>;

const base = {
    name: "s",
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: false,
    maxParticles: 64,
    storyExact: true,
    lifetime: { mode: "const", v: 3 },
    startSize: { mode: "const", v: 20 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { rate: null, bursts: [{ t: 0, count: 40 }] },
    pos: [0, 0],
    rot: 0,
};

async function run(sys: Any, frames: number) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [{ ...base, ...sys }] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: Any[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 8, height: 8 }));
    const loaded = await loadParticles("/x[particles].json", "/x[particles]/", "", null, false, undefined, false);
    vi.unstubAllGlobals();
    w.__PS_DEBUG = false;
    const e = w.__psRegs[0].emitters[0];
    for (let i = 0; i < frames; i++) loaded?.update(1 / 60);
    const live = (e.pool as Any[]).filter((p) => p.sprite.visible);
    return { e, live, done: () => loaded?.destroy() };
}

/** Until the runtime lists a feature, its systems stay held; once it does, the case below is what it must draw. */
function provided(need: string, sys: Any): boolean {
    const has = runtimeStoryFeatures().has(need);
    expect(silenceUnprovided([{ ...base, ...sys, storyNeeds: [need] } as never])).toBe(has ? 0 : 1);
    return has;
}

describe("per-particle random curves a story system carries", () => {
    it("a random-between speed limit is drawn per particle, not read at its midpoint (avg_daoguang_spark_01_mid)", async () => {
        const sys = { startSpeed: { mode: "const", v: 600 }, shape: { type: "circle", radius: 0, arcDeg: 360 }, velocityClamp: { dampen: 1, magnitude: { mode: "range", min: 50, max: 450 } }, clampPerParticle: true };
        if (!provided("clampRange", sys)) return;
        const { live, done } = await run(sys, 2);
        const speeds = live.map((p) => Math.hypot(p.vx, p.vy));
        expect(live.length).toBe(40);
        expect(Math.min(...speeds)).toBeLessThan(150);
        expect(Math.max(...speeds)).toBeGreaterThan(350);
        for (const p of live) expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(50 + 400 * p.clampRand, 6);
        done();
    });

    it("a noise strength curve is read over each particle's life, not flattened to its top", async () => {
        const noise = { strength: 400, frequency: 0.5, scrollSpeed: 0.3, octaves: 1 };
        const still = {
            noise: {
                ...noise,
                strengthCurve: {
                    mode: "curve",
                    curve: [
                        { t: 0, v: 0 },
                        { t: 1, v: 0 },
                    ],
                },
            },
        };
        if (!provided("noiseRange", still)) return;
        const { live, done } = await run(still, 30);
        for (const p of live) expect([p.x, p.y]).toEqual([0, 0]);
        done();
        const ranged = await run({ noise: { ...noise, strengthCurve: { mode: "range", min: 0, max: 400 } } }, 30);
        const flat = await run({ noise }, 30);
        const moved = (ps: Any[]) => ps.map((p) => Math.hypot(p.x, p.y));
        const r = moved(ranged.live);
        expect(new Set(ranged.live.map((p) => p.noiseRand)).size).toBe(40);
        expect(Math.min(...r)).toBeLessThan(Math.min(...moved(flat.live)));
        ranged.done();
        flat.done();
    });

    it("a trail's width curve is read along the trail: full at the particle, nothing at the far end", async () => {
        const trail = {
            tex: null,
            blend: "additive",
            ratio: 1,
            lifetime: 1,
            minVertexDistance: 1,
            dieWithParticles: true,
            worldSpace: false,
            sizeAffectsWidth: true,
            widthOverTrail: {
                mode: "curve",
                curve: [
                    { t: 0, v: 1 },
                    { t: 1, v: 0 },
                ],
            },
            taper: true,
        };
        const sys = { startSpeed: { mode: "const", v: 300 }, emission: { rate: null, bursts: [{ t: 0, count: 1 }] }, trail };
        if (!provided("trailTaper", sys)) return;
        const { live, done } = await run(sys, 20);
        const g = live[0].rope.geometry as Any;
        const v = g.buffers[0].data as Float32Array;
        const half = (i: number) => Math.hypot(v[i * 4] - g.points[i].x, v[i * 4 + 1] - g.points[i].y);
        const n = g.points.length;
        expect(half(0)).toBeCloseTo(10, 3);
        expect(half(n - 1)).toBeCloseTo(0, 6);
        expect(half(Math.floor(n / 2))).toBeLessThan(half(1));
        done();
    });
});
