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
    duration: 5,
    looping: true,
    maxParticles: 100000,
    lifetime: { mode: "const", v: 1 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});

const MARKS = { emitLaw: true };

/** The emitter and its cumulative `spawn()` calls after each of `frames` updates of `dt`, `Math.random` pinned. */
async function trace(sys: Sys, dt: number, frames: number, onFrame?: (e: AnyE, k: number) => void, mod: Mod = MOD): Promise<{ e: AnyE; tried: number[] }> {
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
        const tried: number[] = [];
        for (let k = 0; k < frames; k++) {
            loaded?.update(dt);
            tried.push(e.spawnTried);
            onFrame?.(e, k);
        }
        return { e, tried };
    } finally {
        spy.mockRestore();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const DTS: [string, number][] = [
    ["1/60", 1 / 60],
    ["1/24", 1 / 24],
];

const lawBirths = (dt: number, frames: number, duration: number, rate: number): number[] => {
    const f = Math.fround;
    const unit = f(dt);
    const step = MOD.lawStep(unit);
    let [t, acc, born] = [0, 0, 0];
    const out: number[] = [];
    for (let k = 0; k < frames; k++) {
        for (let left = unit, piece = Math.min(left, step); piece >= 1e-5; piece = Math.min(left, step)) {
            [t, acc] = MOD.emitCount(t, acc, piece, duration, rate);
            const n = Math.floor(acc);
            born += n;
            acc -= n;
            left = f(left - piece);
        }
        out.push(born);
    }
    return out;
};

describe("operator emission law", () => {
    for (const [name, dt] of DTS) {
        it(`dt ${name}: a marked constant rate stays within 1 of the unmarked count and follows the single-precision law at whole seconds`, async () => {
            const sys = op({ emission: { enabled: true, rate: { mode: "const", v: 100 }, bursts: [] } });
            const frames = Math.round(20 / dt);
            const [marked, plain] = [await trace({ ...sys, ...MARKS }, dt, frames), await trace(sys, dt, frames)];
            expect(Math.max(...marked.tried.map((v, k) => Math.abs(v - plain.tried[k])))).toBeLessThanOrEqual(1);
            const law = lawBirths(dt, frames, 5, 100);
            for (const sec of [1, 2, 5, 10, 20]) {
                const k = Math.round(sec / dt) - 1;
                expect(marked.tried[k]).toBe(law[k]);
                expect(Math.abs(marked.tried[k] - 100 * sec)).toBeLessThanOrEqual(1);
            }
        });

        it(`dt ${name}: bursts fire the same counts in the same order as without the mark`, async () => {
            const sys = op({
                emission: {
                    enabled: true,
                    rate: { mode: "const", v: 0 },
                    bursts: [
                        { t: 0, count: 3 },
                        { t: 2, count: 5 },
                    ],
                },
            });
            const frames = Math.round(20 / dt);
            const [marked, plain] = [await trace({ ...sys, ...MARKS }, dt, frames), await trace(sys, dt, frames)];
            const fired = (c: number[]): number[] => c.map((v, k) => v - (c[k - 1] ?? 0)).filter((d) => d > 0);
            expect(fired(marked.tried)).toEqual([3, 5, 3, 5, 3, 5, 3, 5, 3]);
            expect(fired(marked.tried)).toEqual(fired(plain.tried));
            expect(marked.tried.at(-1)).toBe(plain.tried.at(-1));
        });
    }

    it("a marked flipbook system still steps its frame over the particle's life without stepAge", async () => {
        const sys = op({
            lifetime: { mode: "const", v: 2 },
            duration: 10,
            emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
            sheet: {
                tilesX: 2,
                tilesY: 2,
                frameOverTime: [
                    { t: 0, v: 0 },
                    { t: 1, v: 1 },
                ],
            },
        });
        const cells = async (s: Sys): Promise<string[]> => {
            const seen: string[] = [];
            await trace(s, 1 / 10, 15, (e) => {
                const p = (e.pool ?? []).find((q: AnyE) => q.sprite.visible);
                const c = p ? `${p.sprite.texture.frame.x},${p.sprite.texture.frame.y}` : null;
                if (c && seen.at(-1) !== c) seen.push(c);
            });
            return seen;
        };
        const marked: Sys = { ...sys, ...MARKS };
        expect(marked.stepAge).toBeUndefined();
        const order = ["0,0", "2,0", "0,2", "2,2"];
        expect(await cells(marked)).toEqual(order);
        expect(await cells(sys)).toEqual(order);
    });
});

describe("dropOperatorLaw under ?emitlaw=0", () => {
    const marks = (): Sys[] => [
        { name: "op", emitLaw: true, emitDelay: [0.5], emitRepeat: [[0, 2, 1]] },
        { name: "story", storyExact: true, emitLaw: true, emitDelay: [0.5], emitRepeat: [[0, 2, 1]] },
    ];
    const asSystems = (x: Sys[]) => x as unknown as Parameters<Mod["dropOperatorLaw"]>[0];

    it("strips the three fields from a system without storyExact and leaves a storyExact one alone", async () => {
        const off = await at("/?emitlaw=0");
        const systems = marks();
        off.dropOperatorLaw(asSystems(systems));
        expect(systems[0]).toMatchObject({ emitLaw: undefined, emitDelay: undefined, emitRepeat: undefined });
        expect(systems[1]).toEqual(marks()[1]);
    });

    it("changes nothing without the query", () => {
        const systems = marks();
        MOD.dropOperatorLaw(asSystems(systems));
        expect(systems).toEqual(marks());
    });

    it("makes a loaded marked system count exactly as the unmarked one", async () => {
        const off = await at("/?emitlaw=0");
        const sys = op({ emission: { enabled: true, rate: { mode: "const", v: 100 }, bursts: [] } });
        const [gated, plain] = [await trace({ ...sys, ...MARKS }, 1 / 24, 480, undefined, off), await trace(sys, 1 / 24, 480, undefined, off)];
        expect(gated.tried).toEqual(plain.tried);
    });
});
