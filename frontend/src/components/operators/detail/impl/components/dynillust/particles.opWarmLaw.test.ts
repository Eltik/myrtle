import { describe, expect, it, vi } from "vitest";

// jsdom has no canvas backend; the module paints `PIXI.Texture.WHITE` at load.
HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

type Mod = typeof import("./particles");
type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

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

const MOD = await at("/");

/** An operator-shaped system: none of the story fields. */
const op = (extra: Sys): Sys => ({
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 4,
    looping: true,
    prewarm: true,
    maxParticles: 1000,
    lifetime: { mode: "const", v: 1 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 20 }, bursts: [] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});

const DT = 1 / 60;

/** `sys` stepped `frames` times by `DT`, `Math.random` pinned; the emitter and what `onFrame` saw. */
async function run(sys: Sys, frames: number, onFrame?: (e: AnyE, k: number) => void, mod: Mod = MOD): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    const spy = vi.spyOn(Math, "random").mockReturnValue(0.3);
    try {
        const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
        const e: AnyE = w.__psRegs[0]?.emitters[0] ?? {};
        for (let k = 0; k < frames; k++) {
            loaded?.update(DT);
            onFrame?.(e, k);
        }
        return e;
    } finally {
        spy.mockRestore();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const live = (e: AnyE): AnyE[] => (e.pool ?? []).filter((p: AnyE) => p.sprite.visible);

describe("operator pre-roll", () => {
    it("a looping prewarm system with prewarmSec opens at steady state; the same system without it opens empty", async () => {
        const sys = op({});
        const warm = await run({ ...sys, prewarmSec: 1 }, 1);
        const cold = await run(sys, 1);
        expect(live(warm).length).toBeGreaterThanOrEqual(18);
        expect(live(warm).length).toBeLessThanOrEqual(21);
        expect(live(cold).length).toBeLessThanOrEqual(1);
    });

    it("the pre-roll leaves cineTime where the cold arm has it", async () => {
        const sys = op({});
        const [warm, cold] = [await run({ ...sys, prewarmSec: 1 }, 3), await run(sys, 3)];
        expect(warm.cineTime).toBe(cold.cineTime);
        expect(warm.cineTime).toBeCloseTo(3 * DT, 9);
    });

    it("a non-looping system with prewarm and prewarmSec does not pre-roll", async () => {
        const sys = op({ looping: false, prewarmSec: 1 });
        const e = await run(sys, 1);
        expect(e.prewarmed).toBe(false);
        expect(live(e).length).toBeLessThanOrEqual(1);
    });

    it("the pre-roll length follows prewarmSec, not duration", async () => {
        const sys = op({ duration: 10, prewarmSec: 1, lifetime: { mode: "const", v: 1 } });
        const e = await run(sys, 1);
        const ages = live(e).map((p) => p.age as number);
        expect(ages.length).toBeGreaterThan(10);
        expect(Math.max(...ages)).toBeGreaterThan(0.9);
        expect(Math.max(...ages)).toBeLessThanOrEqual(1.05);
    });
});

describe("dropOperatorLaw under ?warmlaw=0", () => {
    const marks = (): Sys[] => [
        { name: "op", prewarmSec: 2, warmDelay: 0.5, delay: 3, emitLaw: true, emitDelay: [0.5], emitRepeat: [[0, 2, 1]] },
        { name: "story", storyExact: true, prewarmSec: 2, warmDelay: 0.5, delay: 3, emitLaw: true, emitDelay: [0.5], emitRepeat: [[0, 2, 1]] },
    ];
    const asSystems = (x: Sys[]) => x as unknown as Parameters<Mod["dropOperatorLaw"]>[0];

    it("removes the pre-roll and the emission marks from a system without storyExact and leaves a storyExact one alone", async () => {
        const off = await at("/?warmlaw=0");
        const systems = marks();
        off.dropOperatorLaw(asSystems(systems));
        expect(systems[0]).toMatchObject({ prewarmSec: undefined, emitLaw: undefined, emitDelay: undefined, emitRepeat: undefined });
        expect(systems[1]).toEqual(marks()[1]);
        const keyed = { name: "op", emitLaw: true, emission: { rate: { mode: "curve", curve: [{ t: 0, v: 1, k: { s: 1 } }] } } };
        (await at("/?emitlaw=0")).dropOperatorLaw(asSystems([keyed]));
        expect(keyed.emission.rate.curve[0].k).toBeUndefined();
        expect(keyed.emitLaw).toBeUndefined();
    });

    it("without the query wakes at warmDelay plus the start delay on the system's clock and otherwise changes nothing", () => {
        const systems = marks();
        MOD.dropOperatorLaw(asSystems(systems));
        expect(systems[0]).toEqual({ ...marks()[0], delay: 1 });
        expect(systems[1]).toEqual(marks()[1]);
        const warm: Sys[] = [{ name: "op", prewarmSec: 2, warmDelay: 0.5, delay: 3 }];
        MOD.dropOperatorLaw(asSystems(warm));
        expect(warm[0].delay).toBe(0.5);
        const sped: Sys[] = [{ name: "op", simSpeed: 2, warmDelay: 2, delay: 3, emitLaw: true, emitDelay: [1] }];
        MOD.dropOperatorLaw(asSystems(sped));
        MOD.dropOperatorLaw(asSystems(sped));
        expect(sped[0].delay).toBe(2.5);
        const plain: Sys[] = [{ name: "op", prewarmSec: 2, delay: 3, emitLaw: true }];
        MOD.dropOperatorLaw(asSystems(plain));
        expect(plain[0]).toEqual({ name: "op", prewarmSec: 2, delay: 3, emitLaw: true });
    });
});
