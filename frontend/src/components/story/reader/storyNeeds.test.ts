import { describe, expect, it, vi } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({
    fillStyle: "",
    fillRect: () => {},
    drawImage: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }),
})) as unknown as HTMLCanvasElement["getContext"];
const { loadParticles } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { runtimeStoryFeatures, silenceLoneKids, silenceUnprovided, storyNeedCounters } = await import("./storyNeeds");
const { holdClipTracks } = await import("./effectAnim");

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
    startSize: { mode: "const", v: 100 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { rate: null, bursts: [{ t: 0, count: 40 }] },
    pos: [0, 0],
    rot: 0,
};

async function run(systems: Any[], frames: number) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: systems.map((s) => ({ ...base, ...s })) };
    silenceUnprovided(data.systems as never);
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: Any[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 64, height: 64 }));
    const loaded = await loadParticles("/x[particles].json", "/x[particles]/", "", null, false, undefined, false);
    vi.unstubAllGlobals();
    w.__PS_DEBUG = false;
    const all = w.__psRegs[0].emitters;
    for (let i = 0; i < frames; i++) loaded?.update(1 / 60);
    return { all, live: (k: number) => all[k].pool.filter((q: Any) => q.sprite.visible), step: (dt: number) => loaded?.update(dt), done: () => loaded?.destroy() };
}

const curve = (v: [number, number]) => [
    { t: 0, x: v[0], y: v[1] },
    { t: 1, x: v[0], y: v[1] },
];

describe("a system needing a story feature the runtime lacks is held back", () => {
    it("an Euler track the export holds for its rotation order darkens its effect: the mesh is held and its systems emit nothing", () => {
        const anim = (held?: string) => ({ animators: [], meshes: [{ node: 1, name: "quad" }] as Any[], clips: [{ name: "c", length: 1, loop: false, tracks: [{ node: 1, prop: "euler", keys: [[[0, 0]], [[0, 0]], [[0, 90]]], ...(held ? { held } : {}) }] }] });
        const systems = () => [{ emission: { rate: { mode: "const", v: 5 }, bursts: [] } }, { emission: { rate: { mode: "const", v: 2 }, bursts: [] }, storyNeeds: ["depth"] }] as Any[];
        const [held, dark] = [anim("eulerOrder"), systems()];
        expect(holdClipTracks(held as never, dark)).toBe("eulerOrder");
        expect(held.meshes.map((m) => m.held)).toEqual(["eulerOrder"]);
        expect(dark.map((s) => s.storyNeeds)).toEqual([["eulerOrder"], ["depth", "eulerOrder"]]);
        expect(runtimeStoryFeatures().has("eulerOrder")).toBe(false);
        expect(silenceUnprovided(dark as never)).toBe(2);
        expect(dark.map((s) => s.emission.rate.v)).toEqual([0, 0]);
        const [free, lit] = [anim(), systems()];
        expect(holdClipTracks(free as never, lit)).toBeNull();
        expect(free.meshes[0].held).toBeUndefined();
        expect(silenceUnprovided(lit as never)).toBe(0);
        expect(lit.map((s) => s.emission.rate.v)).toEqual([5, 2]);
    });

    it("emits nothing, keeps every index, drops the sub-emitter link to it and counts it", () => {
        const systems = [
            {
                name: "a",
                emission: { rate: { mode: "const", v: 9 }, bursts: [{ t: 0, count: 3 }] },
                subEmitters: [
                    { sys: 1, type: "birth" },
                    { sys: 2, type: "death" },
                ],
            },
            { name: "b", emission: { rate: { mode: "const", v: 9 }, bursts: [] }, rateOverDistance: { mode: "const", v: 2 }, storyNeeds: ["volRange", "sizeRange"] },
            { name: "c", emission: { rate: { mode: "const", v: 9 }, bursts: [] }, storyNeeds: ["volRange"] },
        ] as Any[];
        const before = storyNeedCounters.silenced;
        expect(silenceUnprovided(systems as never, new Set(["volRange"]))).toBe(1);
        expect(systems.map((s) => s.name)).toEqual(["a", "b", "c"]);
        expect(systems[1].emission).toEqual({ rate: { mode: "const", v: 0 }, bursts: [] });
        expect(systems[1].rateOverDistance).toBeNull();
        expect(systems[2].emission.rate.v).toBe(9);
        expect(systems[0].subEmitters).toEqual([{ sys: 2, type: "death" }]);
        expect(storyNeedCounters.silenced - before).toBe(1);
        expect(storyNeedCounters.byNeed.sizeRange).toBeGreaterThan(0);
    });

    it("holds a held parent's sub-emitter children and theirs too, so no child plays alone, and drops the parent's clip rate", async () => {
        const systems = [
            { name: "parent", emission: { rate: { mode: "const", v: 30 }, bursts: [] }, rateCurve: [{ t: 0, v: 30 }], subEmitters: [{ sys: 1, type: "birth" }], storyNeeds: ["notAFeature"] },
            { name: "child", emission: { rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 5 }] }, subEmitters: [{ sys: 2, type: "death" }] },
            { name: "grandchild", emission: { rate: { mode: "const", v: 30 }, bursts: [] } },
            { name: "free", emission: { rate: { mode: "const", v: 30 }, bursts: [] } },
        ] as Any[];
        const copy = structuredClone(systems);
        expect(silenceUnprovided(copy as never, new Set())).toBe(3);
        expect(copy[0].rateCurve).toBeNull();
        expect(copy[0].subEmitters).toBeNull();
        expect(copy[1].subEmitters).toBeNull();
        for (const k of [0, 1, 2]) expect(copy[k].emission).toEqual({ rate: { mode: "const", v: 0 }, bursts: [] });
        expect(copy[3].emission.rate.v).toBe(30);
        const { live, done } = await run(systems, 60);
        expect(live(0).length + live(1).length + live(2).length).toBe(0);
        expect(live(3).length).toBeGreaterThan(10);
        done();
    });

    it("holds a Birth child no playing system leads, and its own children, under subEmitterParent", () => {
        const rate = { rate: { mode: "const", v: 30 }, bursts: [] };
        const systems = [
            { name: "held", emission: rate, subLinks: [{ childId: 1, probability: 1 }], storyNeeds: ["notAFeature"] },
            { name: "kid", emission: rate, subId: 1, subLinks: [{ childId: 2, probability: 1 }] },
            { name: "grandkid", emission: rate, subId: 2 },
            { name: "lead", emission: rate, subLinks: [{ childId: 3, probability: 1 }] },
            { name: "led", emission: rate, subId: 3 },
            { name: "orphan", emission: rate, subId: 9 },
        ] as Any[];
        const before = storyNeedCounters.byNeed.subEmitterParent ?? 0;
        expect(silenceUnprovided(systems as never, new Set())).toBe(4);
        for (const k of [0, 1, 2, 5]) expect(systems[k].emission).toEqual({ rate: { mode: "const", v: 0 }, bursts: [] });
        expect(systems[0].subLinks).toEqual([]);
        expect(systems[3].emission.rate.v).toBe(30);
        expect(systems[4].emission.rate.v).toBe(30);
        expect(systems[3].subLinks).toHaveLength(1);
        expect((storyNeedCounters.byNeed.subEmitterParent ?? 0) - before).toBe(3);
    });

    it("holds a Birth child loaded apart from the system that leads it, and leaves it alone beside that system", () => {
        const rate = { rate: { mode: "const", v: 30 }, bursts: [] };
        const lead = { name: "lead", emission: rate, subLinks: [{ childId: 3, probability: 1 }] };
        const led = { name: "led", emission: { rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: { mode: "const", v: 2 }, subId: 3 };
        const together = [structuredClone(lead), structuredClone(led)] as Any[];
        expect(silenceLoneKids(together as never)).toBe(0);
        expect(together[1].rateOverDistance).toEqual({ mode: "const", v: 2 });
        const apart = [structuredClone(led)] as Any[];
        expect(silenceLoneKids(apart as never)).toBe(1);
        expect(apart[0].rateOverDistance).toBeNull();
        expect(silenceLoneKids(apart as never)).toBe(0);
    });

    it("a random-between drift spreads each particle between its ends once the runtime has volRange, and draws nothing before", async () => {
        const vol = { space: "world", x: 0, y: 0, curve: curve([0, 40]), curveMin: curve([0, 10]) };
        const { live, done } = await run([{ velocityOverLife: { ...vol, x: 0, y: 25 }, storyNeeds: ["volRange"] }], 61);
        const ps = live(0);
        if (!runtimeStoryFeatures().has("volRange")) {
            expect(ps.length).toBe(0);
            done();
            return;
        }
        expect(ps.length).toBe(40);
        const span = ps[0].y / (10 + 30 * ps[0].volRand);
        expect(span).toBeGreaterThan(0.9);
        for (const p of ps) expect(p.y).toBeCloseTo((10 + 30 * p.volRand) * span, 6);
        const rises = ps.map((p: Any) => p.y / span);
        expect(Math.max(...rises) - Math.min(...rises)).toBeGreaterThan(15);
        done();
    });

    it("a drift range symmetric about zero, exported with its largest end as the representative vector, spreads particles both ways", async () => {
        const vol = { space: "world", x: 10, y: 20, curve: curve([10, 20]), curveMin: curve([-10, -20]) };
        const { live, done } = await run([{ velocityOverLife: vol, storyNeeds: ["volRange"] }], 61);
        const ps = live(0);
        expect(ps.length).toBe(40);
        const xs = ps.map((p: Any) => p.x);
        const ys = ps.map((p: Any) => p.y);
        expect(Math.min(...xs)).toBeLessThan(-3);
        expect(Math.max(...xs)).toBeGreaterThan(3);
        expect(Math.min(...ys)).toBeLessThan(-6);
        expect(Math.max(...ys)).toBeGreaterThan(6);
        for (const p of ps) expect(p.y).toBeCloseTo(2 * p.x, 6);
        done();
    });

    it("a random-between gravity falls each particle at its own modifier once the runtime has gravityRange, and draws nothing before", async () => {
        const { live, done } = await run(
            [
                { gravity: { mode: "range", min: 10, max: 50 }, gravityPerParticle: true, storyNeeds: ["gravityRange"] },
                { name: "mid", gravity: { mode: "range", min: 10, max: 50 } },
            ],
            60,
        );
        if (!runtimeStoryFeatures().has("gravityRange")) {
            expect(live(0).length).toBe(0);
            done();
            return;
        }
        const ps = live(0);
        expect(ps.length).toBe(40);
        const mid = live(1)[0].vy;
        const g = (p: Any) => (30 * p.vy) / mid;
        for (const p of ps) expect(g(p)).toBeCloseTo(10 + 40 * p.gravRand, 6);
        expect(Math.max(...ps.map(g)) - Math.min(...ps.map(g))).toBeGreaterThan(20);
        done();
    });

    it("a gravity curve is read at the system's cycle position once the runtime has gravityRange", async () => {
        const curve01 = {
            mode: "curve",
            curve: [
                { t: 0, v: 0 },
                { t: 1, v: 120 },
            ],
        };
        const { all, live, step, done } = await run([{ gravity: curve01, gravityPerParticle: true, storyNeeds: ["gravityRange"], duration: 1 }], 31);
        if (!runtimeStoryFeatures().has("gravityRange")) {
            expect(live(0).length).toBe(0);
            done();
            return;
        }
        const ps = live(0);
        expect(ps.length).toBe(40);
        const before = ps.map((p: Any) => p.vy);
        const t = all[0].time;
        step(1 / 60);
        const cycle = Math.min(1, t + 1 / 60);
        for (const [k, p] of ps.entries()) expect((before[k] - p.vy) * 60).toBeCloseTo(9.81 * 120 * cycle, 6);
        expect(cycle).toBeGreaterThan(0.4);
        done();
    });

    it("a stretched billboard on a drift range points each streak along its own drift once the runtime has volStretch", async () => {
        const vol = { space: "world", x: 200, y: 0, curve: curve([200, 0]), curveMin: curve([-200, 0]) };
        const { live, done } = await run([{ renderMode: "stretch", velocityOverLife: vol, volStretch: true, storyNeeds: ["volRange", "volStretch"] }], 20);
        if (!runtimeStoryFeatures().has("volStretch")) {
            expect(live(0).length).toBe(0);
            done();
            return;
        }
        const ps = live(0).filter((p: Any) => Math.abs(p.x) > 5);
        const left = ps.filter((p: Any) => p.x < 0).map((p: Any) => p.sprite.rotation);
        const right = ps.filter((p: Any) => p.x > 0).map((p: Any) => p.sprite.rotation);
        expect(left.length).toBeGreaterThan(3);
        expect(right.length).toBeGreaterThan(3);
        for (const r of left) expect(Math.sin(r)).toBeCloseTo(1, 6);
        for (const r of right) expect(Math.sin(r)).toBeCloseTo(-1, 6);
        done();
    });

    it("a random-between size draws each particle between both curves once the runtime has sizeRange", async () => {
        const size = {
            sizeOverLife: [
                { t: 0, v: 1 },
                { t: 1, v: 1 },
            ],
            sizeOverLifeMin: [
                { t: 0, v: 0.2 },
                { t: 1, v: 0.2 },
            ],
            storyNeeds: ["sizeRange"],
        };
        const { live, done } = await run([size, { name: "ref" }], 2);
        if (!runtimeStoryFeatures().has("sizeRange")) {
            expect(live(0).length).toBe(0);
            expect(live(1).length).toBe(40);
            done();
            return;
        }
        const unit = live(1)[0].sprite.scale.x;
        const ratios = live(0).map((p: Any) => p.sprite.scale.x / unit);
        for (const [k, p] of live(0).entries()) expect(ratios[k]).toBeCloseTo(0.2 + 0.8 * p.solRand, 6);
        expect(Math.max(...ratios) - Math.min(...ratios)).toBeGreaterThan(0.4);
        done();
    });

    it("a particle larger than the UIParticle clamp is drawn at the clamp once the runtime has maxWorldSize", async () => {
        const { live, done } = await run([{ maxWorldSize: 40, storyNeeds: ["maxWorldSize"] }, { name: "ref" }, { name: "small", maxWorldSize: 400, storyNeeds: ["maxWorldSize"] }], 2);
        if (!runtimeStoryFeatures().has("maxWorldSize")) {
            expect(live(0).length + live(2).length).toBe(0);
            done();
            return;
        }
        const unit = live(1)[0].sprite.scale.x;
        expect(live(0)[0].sprite.scale.x / unit).toBeCloseTo(0.4, 6);
        expect(live(2)[0].sprite.scale.x / unit).toBeCloseTo(1, 6);
        done();
    });
});

describe("a World system emitting by distance on a moving emitter", () => {
    it("spreads each frame's spawns along the path at one per 1 / rateOverDistance px once the runtime has distancePath", async () => {
        const sys = { simulationSpace: "world", maxParticles: 200, emission: { rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.5 }, distancePath: true, storyNeeds: ["distancePath"] };
        const { all, live, done } = await run([sys], 0);
        const e = all[0];
        for (let i = 1; i <= 20; i++) {
            e.container.position.set(12 * i, 0);
            e.update(1 / 60);
        }
        const ps = live(0);
        if (!runtimeStoryFeatures().has("distancePath")) {
            expect(ps.length).toBe(0);
            done();
            return;
        }
        expect(ps.length).toBe(19 * 6);
        const xs = ps.map((p: Any) => p.x + e.container.position.x).sort((a: number, b: number) => a - b);
        for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeCloseTo(2, 6);
        expect(xs[xs.length - 1]).toBeCloseTo(240, 6);
        done();
    });

    it("counts the travel of the emitter itself when its container turns in place", async () => {
        const sys = { simulationSpace: "world", pos: [100, 0], maxParticles: 400, emission: { rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.5 }, distancePath: true, storyNeeds: ["distancePath"] };
        const { all, live, done } = await run([sys], 0);
        const e = all[0];
        for (let i = 1; i <= 20; i++) {
            e.container.rotation = 0.05 * i;
            e.update(1 / 60);
        }
        if (!runtimeStoryFeatures().has("distancePath")) {
            expect(live(0).length).toBe(0);
            done();
            return;
        }
        const arc = 2 * 100 * Math.sin(0.025);
        expect(live(0).length).toBe(Math.floor(19 * arc * 0.5 + 1e-9));
        done();
    });
});
