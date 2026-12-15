import { describe, expect, it, vi } from "vitest";

// jsdom has no canvas backend; the module paints `PIXI.Texture.WHITE` at load.
HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

type Mod = typeof import("./particles");
type Sys = Record<string, unknown>;
type Data = Parameters<Mod["capOf"]>[0];

/** The module loaded fresh under `query`; the gates are read once at load. */
async function at(query: string): Promise<Mod> {
    const was = window.location.href;
    window.history.replaceState(null, "", query);
    vi.resetModules();
    try {
        return await import("./particles");
    } finally {
        window.history.replaceState(null, "", was);
    }
}

const ON = await at("/");
const OFF = await at("/?opcap=0");

const sys = (extra: Sys): Data =>
    ({
        blend: "normal",
        tex: 0,
        renderMode: "billboard",
        duration: 5,
        looping: true,
        maxParticles: 1000,
        lifetime: { mode: "const", v: 1 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
        pos: [0, 0],
        rot: 0,
        ...extra,
    }) as unknown as Data;

const rate = (v: number, bursts: Sys[] = []) => ({ enabled: true, rate: { mode: "const", v }, bursts });

describe("populationBound", () => {
    it("is one lifetime of the top rate", () => {
        expect(ON.populationBound(sys({ emission: rate(1000), lifetime: { mode: "range", min: 0.35, max: 0.5 } }))).toBe(500);
    });
    it("reads the top of a rate curve", () => {
        const curve = {
            mode: "curve",
            curve: [
                { t: 0, v: 10 },
                { t: 1, v: 400 },
            ],
        };
        expect(ON.populationBound(sys({ emission: { enabled: true, rate: curve, bursts: [] }, lifetime: { mode: "const", v: 2 } }))).toBe(800);
    });
    it("adds each burst once per loop that fits inside a lifetime", () => {
        expect(ON.populationBound(sys({ emission: rate(0, [{ t: 0, count: 300 }]), duration: 5, lifetime: { mode: "const", v: 1 } }))).toBe(300);
        expect(ON.populationBound(sys({ emission: rate(0, [{ t: 0, count: 300 }]), duration: 2, lifetime: { mode: "const", v: 5 } }))).toBe(900);
        expect(ON.populationBound(sys({ emission: rate(0, [{ t: 0, count: 300 }]), duration: 2, looping: false, lifetime: { mode: "const", v: 5 } }))).toBe(300);
    });
    it("sums the top of every part of a burst, since the parts fire together", () => {
        expect(
            ON.populationBound(
                sys({
                    emission: rate(0, [
                        {
                            t: 0,
                            count: 10,
                            draws: [
                                [0, 200, 1],
                                [0, 200, 1],
                                [5, 200.9, 0.5],
                            ],
                        },
                    ]),
                }),
            ),
        ).toBe(600);
    });
    it("floors the lifetime where the viewer does", () => {
        expect(ON.populationBound(sys({ emission: rate(1000), lifetime: { mode: "const", v: 0.001 } }))).toBe(50);
    });
    it("is unbounded under a rate over distance, a clip-driven rate or a repeating burst", () => {
        expect(ON.populationBound(sys({ emission: rate(1000), rateOverDistance: { mode: "const", v: 5 } }))).toBeNull();
        expect(ON.populationBound(sys({ emission: rate(1), rateCurve: [{ t: 0, v: 900 }] }))).toBeNull();
        expect(ON.populationBound(sys({ emission: rate(0, [{ t: 0, count: 30 }]), emitRepeat: [[0, 0, 0.1]] }))).toBeNull();
    });
});

describe("capOf on an operator system", () => {
    const mlynar = { emission: rate(1000), lifetime: { mode: "range", min: 0.35, max: 0.5 } };
    it("rises to the population where both it and maxParticles pass 250", () => {
        expect(ON.capOf(sys(mlynar))).toBe(500);
        expect(ON.capOf(sys({ ...mlynar, maxParticles: 400 }))).toBe(400);
    });
    it("stays at 250 for a system that cannot pass it", () => {
        expect(ON.capOf(sys({ emission: rate(90) }))).toBe(250);
        expect(ON.capOf(sys({ ...mlynar, maxParticles: 250 }))).toBe(250);
        expect(ON.capOf(sys({ ...mlynar, maxParticles: 0 }))).toBe(250);
    });
    it("takes the authored maxParticles where the data bounds nothing", () => {
        expect(ON.capOf(sys({ emission: rate(0), rateOverDistance: { mode: "const", v: 5 } }))).toBe(1000);
        expect(ON.capOf(sys({ emission: rate(0), rateOverDistance: { mode: "const", v: 5 }, maxParticles: 100000 }))).toBe(16383);
        expect(OFF.capOf(sys({ emission: rate(0), rateOverDistance: { mode: "const", v: 5 } }))).toBe(250);
    });
    it("holds under the 16 bit index", () => {
        expect(ON.capOf(sys({ emission: rate(100000), maxParticles: 100000 }))).toBe(16383);
    });
    it("is 250 under opcap=0", () => {
        expect(OFF.capOf(sys(mlynar))).toBe(250);
        expect(OFF.capOf(sys({ emission: rate(100000), maxParticles: 100000 }))).toBe(250);
    });
    it("gives way to an explicit pscap", () => {
        const was = window.location.href;
        window.history.replaceState(null, "", "/?pscap=300");
        try {
            expect(ON.capOf(sys(mlynar))).toBe(300);
        } finally {
            window.history.replaceState(null, "", was);
        }
    });
    it("raises a ribbon system like any other", () => {
        expect(ON.capOf(sys({ ...mlynar, trail: { mode: "ribbon" } }))).toBe(500);
        expect(OFF.capOf(sys({ ...mlynar, trail: { mode: "ribbon" } }))).toBe(250);
    });
    it("leaves a story system on its own maxParticles", () => {
        expect(ON.capOf(sys({ storyExact: true, maxParticles: 40 }))).toBe(40);
        expect(OFF.capOf(sys({ storyExact: true, maxParticles: 4000 }))).toBe(4000);
    });
});

describe("budgetShare", () => {
    it("counts an operator system up to 250 only", () => {
        expect(ON.budgetShare(sys({}), 100)).toBe(100);
        expect(ON.budgetShare(sys({}), 500)).toBe(250);
    });
    it("counts every particle under opcap=0 and on a story system", () => {
        expect(OFF.budgetShare(sys({}), 500)).toBe(500);
        expect(ON.budgetShare(sys({ storyExact: true }), 500)).toBe(500);
    });
});

describe("a clipped system end to end", () => {
    /** Peak live count per system, or the count on the last frame under `last`. */
    async function peak(mod: Mod, systems: Sys[], last = false): Promise<number[]> {
        const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems };
        // biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: any[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
        const spy = vi.spyOn(Math, "random").mockImplementation(() => 0.3);
        try {
            const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
            const es = w.__psRegs[0]?.emitters ?? [];
            const top = es.map(() => 0);
            for (let k = 0; k < 120; k++) {
                loaded?.update(1 / 60);
                es.forEach((e, i) => {
                    top[i] = last ? e.liveCount() : Math.max(top[i], e.liveCount());
                });
            }
            return top;
        } finally {
            spy.mockRestore();
            vi.unstubAllGlobals();
        }
    }
    const heavy = () => sys({ emission: rate(1000), lifetime: { mode: "const", v: 0.5 } }) as unknown as Sys;

    it("holds its population with the cap on and 250 with it off", async () => {
        const [on] = await peak(ON, [heavy()]);
        const [off] = await peak(OFF, [heavy()]);
        expect(off).toBe(250);
        expect(on).toBeGreaterThan(450);
        expect(on).toBeLessThanOrEqual(500);
    });
    it("leaves a light system behind it the budget it had", async () => {
        const light = () => sys({ emission: rate(20), lifetime: { mode: "const", v: 1 } }) as unknown as Sys;
        const was = window.location.href;
        window.history.replaceState(null, "", "/?pbudget=260");
        try {
            const off = await peak(OFF, [heavy(), light()], true);
            const on = await peak(ON, [heavy(), light()], true);
            expect(off[1]).toBeGreaterThan(0);
            // The capped arm dips under 250 between a death and its refill, which can lend the light system one slot.
            expect(on[1]).toBeGreaterThanOrEqual(off[1] - 1);
            expect(on[0]).toBeGreaterThan(450);
        } finally {
            window.history.replaceState(null, "", was);
        }
    });
    it("leaves later systems the room they had", async () => {
        const off = await peak(OFF, [heavy(), heavy(), heavy(), heavy(), heavy(), heavy()]);
        const on = await peak(ON, [heavy(), heavy(), heavy(), heavy(), heavy(), heavy()]);
        expect(on.length).toBe(6);
        on.forEach((n, i) => {
            expect(n).toBeGreaterThanOrEqual(off[i]);
        });
    });
    it("holds every raised system inside its own cap, which is the scene's only ceiling past 250", async () => {
        const on = await peak(ON, [heavy(), heavy(), heavy(), heavy(), heavy(), heavy()]);
        const cap = ON.capOf(heavy() as unknown as Data);
        expect(cap).toBe(500);
        for (const n of on) expect(n).toBeLessThanOrEqual(cap);
        expect(on.reduce((a, n) => a + n, 0)).toBeGreaterThan(1400);
    });
    it("threads a raised ribbon through every live particle and sends its live points only", async () => {
        const ribbon = () => ({ ...heavy(), trail: { mode: "ribbon" } }) as Sys;
        const run = async (mod: Mod): Promise<number[][]> => {
            const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [ribbon()] };
            // biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
            const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: any[] }[] };
            w.__PS_DEBUG = true;
            w.__psRegs = [];
            vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
            vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
            const spy = vi.spyOn(Math, "random").mockImplementation(() => 0.3);
            try {
                const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
                const e = w.__psRegs[0]?.emitters[0];
                const seen: number[][] = [];
                for (let k = 0; k < 60; k++) {
                    loaded?.update(1 / 60);
                    seen.push([e.liveCount(), e.ribbon.meshes[0].size, e.ribbon.posBuf[0].data.length]);
                }
                return seen;
            } finally {
                spy.mockRestore();
                vi.unstubAllGlobals();
            }
        };
        const on = await run(ON);
        expect(Math.max(...on.map((r) => r[0]))).toBeGreaterThan(450);
        for (const [n, size, pos] of on.filter((r) => r[0] >= 2)) {
            expect(size).toBe((n - 1) * 6);
            expect(pos).toBe(n * 4);
        }
        const off = await run(OFF);
        expect(Math.max(...off.map((r) => r[0]))).toBe(250);
        expect(off.some((r) => r[0] >= 2 && r[0] < 250)).toBe(true);
        for (const [, size, pos] of off) {
            expect(pos).toBe(250 * 4);
            expect(size).toBe(0);
        }
    });
    it("draws a raised mesh system one mesh per live particle and no more than its cap", async () => {
        const MESH = { pos: [-1, -0.5, 1, -0.5, 1, 0.5, -1, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const meshy = () => ({ ...heavy(), renderMode: "mesh", mesh: MESH }) as Sys;
        const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [meshy()] };
        // biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: any[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
        const spy = vi.spyOn(Math, "random").mockImplementation(() => 0.3);
        try {
            const loaded = await ON.loadParticles("/x[particles].json", "/x[particles]/");
            const e = w.__psRegs[0]?.emitters[0];
            expect(e.constructor.name).toBe("MeshEmitter");
            let top = 0;
            for (let k = 0; k < 120; k++) {
                loaded?.update(1 / 60);
                const shown = e.pool.filter((q: { sprite: { visible: boolean } }) => q.sprite.visible).length;
                expect(shown).toBe(e.liveCount());
                expect(e.pool.length).toBeLessThanOrEqual(500);
                top = Math.max(top, shown);
            }
            expect(top).toBeGreaterThan(450);
        } finally {
            spy.mockRestore();
            vi.unstubAllGlobals();
        }
    });
});
