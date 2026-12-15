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
const asSystems = (x: Sys[]) => x as unknown as Parameters<Mod["dropOperatorLaw"]>[0];

/** The emitter after `dts.length` updates, `onFrame` called after each; `Math.random` replaced by `random`. */
async function drive(sys: Sys, dts: number[], onFrame: (e: AnyE, k: number) => void, mod: Mod = MOD, random: () => number = () => 0.3, image = [4, 4]): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: image[0], height: image[1] }));
    const spy = vi.spyOn(Math, "random").mockImplementation(random);
    try {
        const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
        const e: AnyE = w.__psRegs[0]?.emitters[0] ?? {};
        for (let k = 0; k < dts.length; k++) {
            loaded?.update(dts[k]);
            onFrame(e, k);
        }
        return e;
    } finally {
        spy.mockRestore();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const same = (n: number, dt: number): number[] => Array.from({ length: n }, () => dt);

/** dt = 1/60 x (1 + 0.2u) with u from a fixed-seed LCG in [-1, 1], until `seconds` have passed. */
function jitter(seconds: number, seed = 12345): number[] {
    let st = seed;
    let t = 0;
    const out: number[] = [];
    while (t < seconds) {
        st = (Math.imul(st, 1664525) + 1013904223) >>> 0;
        const dt = (1 / 60) * (1 + 0.2 * ((st / 4294967296) * 2 - 1));
        out.push(dt);
        t += dt;
    }
    return out;
}

const liveOf = (e: AnyE): number => (e.particles ? e.particles.length : (e.pool ?? []).filter((p: AnyE) => p.sprite.visible).length);

/** Frames with no live particle after the first birth. */
async function blinks(sys: Sys, dts: number[], mod: Mod = MOD): Promise<{ blinks: number; born: number }> {
    let [born, blink] = [0, 0];
    let seen = false;
    await drive(
        sys,
        dts,
        (e) => {
            const n = liveOf(e);
            if (n > 0) seen = true;
            else if (seen) blink++;
            born = e.spawnTried;
        },
        mod,
    );
    return { blinks: blink, born };
}

const RAM_BLOCK = {
    kind: "disturb",
    mainTex: 0,
    mainST: [1, 1, 0, 0],
    ramTex: null,
    ramST: [1, 1, 0, 0],
    disturbTex: null,
    disturbST: [1, 1, 0, 0],
    dissolveTex: null,
    dissolveST: [1, 1, 0, 0],
    mainColor: [1, 1, 1, 0.8],
    opacity: 1,
    borderWidth: 0.4,
    amount: 0.2,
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
};

describe("newborn step", () => {
    const tie = (extra: Sys = {}): Sys => op({ ...MARKS, lifetime: { mode: "const", v: 2 }, maxParticles: 1, emission: { enabled: true, rate: { mode: "const", v: 1 }, bursts: [] }, ...extra });
    const SEEDS = [12345, 777, 4242, 99991];

    it("a tie system never drops to zero live particles on a jittered step", async () => {
        for (const seed of SEEDS) {
            const r = await blinks(tie(), jitter(30, seed));
            expect(r.born).toBeGreaterThan(10);
            expect(r.blinks).toBe(0);
        }
    });

    it("the same holds at simSpeed 0.5", async () => {
        for (const seed of SEEDS) {
            const r = await blinks(tie({ simSpeed: 0.5 }), jitter(30, seed));
            expect(r.born).toBeGreaterThan(5);
            expect(r.blinks).toBe(0);
        }
    });

    it("under ?bornstep=0 the same runs blink", async () => {
        const off = await at("/?bornstep=0");
        let total = 0;
        for (const seed of SEEDS) total += (await blinks(tie(), jitter(30, seed), off)).blinks;
        expect(total).toBeGreaterThan(0);
        let slow = 0;
        for (const seed of SEEDS) slow += (await blinks(tie({ simSpeed: 0.5 }), jitter(30, seed), off)).blinks;
        expect(slow).toBeGreaterThan(0);
    });

    it("a shader emitter holds the same, and blinks under ?bornstep=0", async () => {
        const ram = (): Sys => tie({ ram: RAM_BLOCK });
        let total = 0;
        const off = await at("/?bornstep=0");
        for (const seed of SEEDS) {
            const r = await blinks(ram(), jitter(30, seed));
            expect(r.born).toBeGreaterThan(10);
            expect(r.blinks).toBe(0);
            total += (await blinks(ram(), jitter(30, seed), off)).blinks;
        }
        expect(total).toBeGreaterThan(0);
        const built = await drive(ram(), same(1, 1 / 60), () => {});
        expect(built.particles).toBeDefined();
    });

    it("a counted newborn takes the slice after its birth instant, not the whole step", async () => {
        const sys = op({ ...MARKS, lifetime: { mode: "const", v: 2 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } });
        const ages = async (mod: Mod): Promise<number[]> => {
            const out: number[] = [];
            await drive(sys, same(1, 1 / 10), (e) => out.push(...(e.pool ?? []).filter((p: AnyE) => p.sprite.visible).map((p: AnyE) => p.age)), mod);
            return out;
        };
        const [on, off] = [await ages(MOD), await ages(await at("/?bornstep=0"))];
        expect(on).toHaveLength(1);
        expect(off).toHaveLength(1);
        expect(off[0]).toBeCloseTo(1 / 10, 6);
        expect(on[0]).toBeLessThan(off[0]);
    });
});

describe("sheet picks", () => {
    const FLAT = [
        { t: 0, v: 0.9999 },
        { t: 1, v: 0.9999 },
    ];
    const ZERO = [
        { t: 0, v: 0 },
        { t: 1, v: 0 },
    ];
    const RAMP = [
        { t: 0, v: 0 },
        { t: 1, v: 1 },
    ];
    const BURST = { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 12 }] };
    const CYCLE = [0.05, 0.31, 0.57, 0.83, 0.18, 0.44, 0.7, 0.96, 0.12, 0.38, 0.64, 0.9, 0.23];
    const cycling = (): (() => number) => {
        let i = 0;
        return () => CYCLE[i++ % CYCLE.length];
    };
    const sheeted = (sheet: Sys): Sys => op({ ...MARKS, lifetime: { mode: "const", v: 2 }, duration: 10, emission: BURST, sheet });
    const cell = (p: AnyE): string => `${p.sprite.texture.frame.x},${p.sprite.texture.frame.y}`;

    /** Each particle's cells over its life, in birth order. */
    async function lives(sys: Sys, mod: Mod = MOD): Promise<string[][]> {
        const per = new Map<AnyE, string[]>();
        await drive(
            sys,
            same(18, 1 / 10),
            (e) => {
                for (const p of e.pool ?? []) {
                    if (!p.sprite.visible) continue;
                    const seen = per.get(p) ?? [];
                    if (seen.at(-1) !== cell(p)) seen.push(cell(p));
                    per.set(p, seen);
                }
            },
            mod,
            cycling(),
        );
        return [...per.values()];
    }
    const firstCells = async (sys: Sys, mod: Mod = MOD): Promise<Set<string>> => new Set((await lives(sys, mod)).map((l) => l[0]));

    it("frameMin spreads the cells across particles, and ?sheetpick=0 leaves the one cell the frame curve gives", async () => {
        const base = { tilesX: 2, tilesY: 2, frameOverTime: FLAT };
        const withMin = sheeted({ ...base, frameMin: ZERO });
        expect((await firstCells(withMin)).size).toBeGreaterThan(1);
        const off = await at("/?sheetpick=0");
        const plain = await firstCells(sheeted(base));
        expect(plain.size).toBe(1);
        expect(await firstCells(withMin, off)).toEqual(plain);
    });

    it("a startFrame range spreads the cells across particles, and ?sheetpick=0 does not", async () => {
        const base = { tilesX: 2, tilesY: 2, frameOverTime: ZERO };
        const withStart = sheeted({ ...base, startFrame: { mode: "range", min: 0, max: 1 } });
        expect((await firstCells(withStart)).size).toBeGreaterThan(1);
        const off = await at("/?sheetpick=0");
        const plain = await firstCells(sheeted(base));
        expect(plain.size).toBe(1);
        expect(await firstCells(withStart, off)).toEqual(plain);
    });

    it("row random keeps each particle in one row of a Single Row sheet, and ?sheetpick=0 walks the whole sheet", async () => {
        const base = { tilesX: 2, tilesY: 2, frameOverTime: RAMP };
        const rowed = sheeted({ ...base, row: "random" });
        const rows = (ls: string[][]): Set<string>[] => ls.map((l) => new Set(l.map((c) => c.split(",")[1])));
        const on = rows(await lives(rowed));
        expect(on.length).toBeGreaterThan(1);
        for (const r of on) expect(r.size).toBe(1);
        expect(new Set(on.map((r) => [...r][0])).size).toBeGreaterThan(1);
        const off = await at("/?sheetpick=0");
        for (const r of rows(await lives(rowed, off))) expect(r.size).toBe(2);
        expect(await lives(rowed, off)).toEqual(await lives(sheeted(base), off));
    });

    it("noCycles sets cycles to 1 after dropOperatorLaw, and ?sheetpick=0 keeps it", async () => {
        const mk = (): Sys[] => [{ name: "a", sheet: { tilesX: 2, tilesY: 2, cycles: 3, noCycles: true } }];
        const on = mk();
        MOD.dropOperatorLaw(asSystems(on));
        expect((on[0].sheet as Sys).cycles).toBe(1);
        const off = await at("/?sheetpick=0");
        const kept = mk();
        off.dropOperatorLaw(asSystems(kept));
        expect((kept[0].sheet as Sys).cycles).toBe(3);
        const plain = [{ name: "a", sheet: { tilesX: 2, tilesY: 2, cycles: 3 } }];
        MOD.dropOperatorLaw(asSystems(plain));
        expect(plain[0].sheet.cycles).toBe(3);
    });

    it("?sheetpick=0 strips the picks at load and a story system keeps its sheet", async () => {
        const off = await at("/?sheetpick=0");
        const mk = (extra: Sys): Sys[] => [{ name: "s", ...extra, sheet: { tilesX: 2, tilesY: 2, noCycles: true, cycles: 3, frameMin: ZERO, startFrame: { mode: "const", v: 0.5 }, row: "random" } }];
        const op0 = mk({});
        off.dropOperatorLaw(asSystems(op0));
        expect(op0[0].sheet).toMatchObject({ frameMin: undefined, startFrame: undefined, row: undefined, cycles: 3 });
        const story = mk({ storyExact: true });
        off.dropOperatorLaw(asSystems(story));
        expect(story).toEqual(mk({ storyExact: true }));
        expect(story[0].sheet).toMatchObject({ frameMin: ZERO, startFrame: { mode: "const", v: 0.5 }, row: "random", cycles: 3 });
    });

    it("dropOperatorLaw leaves a storyExact system untouched", () => {
        const mk = (): Sys[] => [
            {
                name: "s",
                storyExact: true,
                emitLaw: true,
                emission: { bursts: [{ t: 0, count: 1 }], lawBursts: [{ t: 0, count: 2, src: [0] }] },
                sheet: { tilesX: 2, tilesY: 2, noCycles: true, cycles: 3, frameMin: ZERO, row: "random" },
            },
        ];
        const systems = mk();
        MOD.dropOperatorLaw(asSystems(systems));
        expect(systems).toEqual(mk());
        const twin = mk().map(({ storyExact: _, ...rest }) => rest);
        MOD.dropOperatorLaw(asSystems(twin));
        expect(twin[0].sheet).toMatchObject({ cycles: 1 });
        expect(twin[0].emission).toMatchObject({ bursts: [{ t: 0, count: 2, src: [0] }], fileBursts: [{ t: 0, count: 1 }] });
    });
});

describe("operator sheet cell", () => {
    const sheet = (extra: Sys = {}) => ({
        tilesX: 4,
        tilesY: 1,
        cycles: 2,
        frameOverTime: [
            { t: 0, v: 0 },
            { t: 1, v: 0.5 },
        ],
        ...extra,
    });
    const at3 = (f: (s: never, p: never, lf: number) => number, s: unknown, pick: number[], lfs: number[]): number[] => lfs.map((lf) => f(s as never, pick as never, lf));

    it("reads a frame curve at frac(cycles x life) without multiplying it, and a flat frame times the cycles", () => {
        const pick = [0, 0.1, 0];
        expect(at3(MOD.opCell as never, sheet(), pick, [0.6, 0.7, 0.95])).toEqual([0, 1, 2]);
        expect(at3(MOD.storyCell as never, sheet(), pick, [0.6, 0.7, 0.95])).toEqual([2, 3, 0]);
        const flat = sheet({
            frameOverTime: [
                { t: 0, v: 0.25 },
                { t: 1, v: 0.25 },
            ],
        });
        expect(MOD.opCell(flat as never, [0, 0, 0], 0.3)).toBe(2);
        expect(MOD.storyCell(flat as never, [0, 0, 0], 0.3)).toBe(2);
    });

    it("agrees with the story's single-precision reader on a constant, a drawn and a start frame", () => {
        const flat = (v: number) => [
            { t: 0, v },
            { t: 1, v },
        ];
        for (const cycles of [1, 3]) {
            for (const v of [0.1, 0.3, 0.55, 0.9]) {
                for (const start of [0, 0.1, 0.45]) {
                    const s = { tilesX: 4, tilesY: 1, cycles, frameOverTime: flat(v), startFrame: start ? { mode: "const", v: start } : undefined };
                    const lane = MOD.sheetLane(s as never, [0, 0, 0], 50);
                    expect(MOD.opCell(s as never, [0, start, 0], 0.5), `${cycles} ${v} ${start}`).toBe(Math.min(3, Math.floor(Math.fround(lane * 4))));
                }
            }
        }
    });

    it("reads a cycled frame curve with no pick of its own", () => {
        const curve = [
            { t: 0, v: 0 },
            { t: 1, v: 0.5 },
        ];
        const s = { tilesX: 4, tilesY: 1, cycles: 2, frameOverTime: curve };
        expect(at3(MOD.opCell as never, s, [0, 0, 0], [0.3, 0.6, 0.95])).toEqual([1, 0, 1]);
    });

    it("clamps a Custom row into the sheet", () => {
        const s = {
            tilesX: 2,
            tilesY: 2,
            row: 3,
            frameOverTime: [
                { t: 0, v: 0 },
                { t: 1, v: 0.9 },
            ],
        };
        for (const row of [3, 9, -2, 1.5])
            for (const lf of [0, 0.5, 0.99]) {
                const c = MOD.opCell(s as never, [0, 0, row], lf);
                expect(c).toBeGreaterThanOrEqual(0);
                expect(c).toBeLessThan(4);
            }
        expect(MOD.opCell(s as never, [0, 0, 3], 0)).toBe(2);
        expect(MOD.opCell(s as never, [0, 0, -2], 0)).toBe(0);
    });

    it("an operator emitter takes opCell and a storyExact one storyCell", async () => {
        const base = {
            lifetime: { mode: "const", v: 1 },
            duration: 10,
            emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
            sheet: sheet({ startFrame: { mode: "const", v: 0.1 } }),
        };
        const cellAt = async (sys: Sys, mod: Mod = MOD): Promise<number> => {
            let x = -1;
            await drive(
                sys,
                same(7, 1 / 10),
                (e, k) => {
                    const p = (e.pool ?? []).find((q: AnyE) => q.sprite.visible);
                    if (p && k === 6) x = p.sprite.texture.frame.x;
                },
                mod,
                () => 0.3,
            );
            return x;
        };
        expect(await cellAt(op(base))).toBe(1);
        expect(await cellAt(op({ ...base, storyExact: true }))).toBe(3);
        const bare = op({ ...base, sheet: sheet() });
        expect(await cellAt(bare), "a cycled curve with no pick reads through opCell").toBe(0);
        expect(await cellAt(bare, await at("/?sheetpick=0"))).toBe(2);
    });
});

describe("burst law", () => {
    const OLD = [
        { t: 0, count: 3 },
        { t: 0.1, count: 3 },
    ];
    const LAW = [
        { t: 0, count: 3, src: [0] },
        { t: 0.1, count: 3, src: [0] },
    ];
    const mk = (extra: Sys = {}): Sys[] => [{ name: "b", emitLaw: true, emission: { bursts: OLD, lawBursts: LAW }, ...extra }];
    const bursts = (x: Sys[]): unknown => (x[0].emission as Sys).bursts;

    it("swaps in lawBursts only while emitLaw survives", async () => {
        const on = mk();
        MOD.dropOperatorLaw(asSystems(on));
        expect(bursts(on)).toEqual(LAW);
        const gated = mk();
        (await at("/?burstlaw=0")).dropOperatorLaw(asSystems(gated));
        expect(bursts(gated)).toEqual(OLD);
        const dropped = mk();
        (await at("/?emitlaw=0")).dropOperatorLaw(asSystems(dropped));
        expect(dropped[0].emitLaw).toBeUndefined();
        expect(bursts(dropped)).toEqual(OLD);
        const unmarked = mk({ emitLaw: undefined });
        MOD.dropOperatorLaw(asSystems(unmarked));
        expect(bursts(unmarked)).toEqual(OLD);
    });

    it("fileBursts holds the file's own list after a swap and is absent when nothing was swapped", async () => {
        const fileOf = (x: Sys[]): unknown => (x[0].emission as Sys).fileBursts;
        const on = mk();
        MOD.dropOperatorLaw(asSystems(on));
        expect(fileOf(on)).toEqual(OLD);
        expect(bursts(on)).toEqual(LAW);
        const none: Sys[] = [mk(), mk(), mk({ emitLaw: undefined }), [{ name: "b", emitLaw: true, emission: { bursts: OLD } }]].flat();
        const gate = await at("/?burstlaw=0");
        gate.dropOperatorLaw(asSystems([none[0]]));
        (await at("/?emitlaw=0")).dropOperatorLaw(asSystems([none[1]]));
        MOD.dropOperatorLaw(asSystems([none[2], none[3]]));
        for (const x of none) expect((x.emission as Sys).fileBursts).toBeUndefined();
    });

    const repeating = (bursts: unknown): Sys => op({ ...MARKS, emitRepeat: [[0, 2, 0.1]], emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts } });
    const spawned = async (sys: Sys, mod: Mod = MOD): Promise<number> => (await drive(sys, same(120, 1 / 60), () => {}, mod)).spawnTried;

    it("a repeating burst spawns 6 per cycle from the law bursts and none from the old ones", async () => {
        const [applied, old] = [mk({ emitRepeat: [[0, 2, 0.1]] }), mk({ emitRepeat: [[0, 2, 0.1]] })];
        MOD.dropOperatorLaw(asSystems(applied));
        const loaded = repeating(bursts(applied));
        expect(await spawned(loaded)).toBe(6);
        expect(await spawned(repeating((old[0].emission as Sys).bursts))).toBe(0);
        const off = await at("/?burstlaw=0");
        const gated = mk({ emitRepeat: [[0, 2, 0.1]] });
        off.dropOperatorLaw(asSystems(gated));
        expect(await spawned(repeating(bursts(gated)), off)).toBe(0);
    });
});

describe("dissolve rounding", () => {
    const quad = op({
        ram: RAM_BLOCK,
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    });
    const src = async (mod: Mod): Promise<string> => (await drive(quad, same(1, 1 / 60), () => {}, mod)).shader.program.fragmentSrc as string;

    it("the operator Ram program rounds half to even, and ?dissolveeven=0 keeps floor", async () => {
        const [even, floor] = ["float sw = 1.0 - roundEven(threshold + 0.5);", "float sw = 1.0 - floor(threshold + 1.0);"];
        const on = await src(MOD);
        expect(on).toContain(even);
        expect(on).toContain("float sw2 = 1.0 - roundEven(uAmount2 + 0.5);");
        expect(on).not.toContain(floor);
        const off = await src(await at("/?dissolveeven=0"));
        expect(off).toContain(floor);
        expect(off).toContain("float sw2 = 1.0 - floor(uAmount2 + 1.0);");
        expect(off).not.toContain(even);
    });
});

describe("two gradients", () => {
    const RED = [
        { t: 0, r: 1, g: 0, b: 0, a: 1 },
        { t: 1, r: 1, g: 0, b: 0, a: 1 },
    ];
    const BLUE = [
        { t: 0, r: 0, g: 0, b: 1, a: 1 },
        { t: 1, r: 0, g: 0, b: 1, a: 1 },
    ];
    const sys = (colorOverLife: Sys): Sys => op({ lifetime: { mode: "const", v: 2 }, duration: 10, colorOverLife, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 12 }] } });
    const two = (): Sys => sys({ mode: "gradient", stops: RED, stopsMin: BLUE });
    const one = (): Sys => sys({ mode: "gradient", stops: RED });
    const CYCLE = [0, 0.5, 1, 0.25, 0.75, 0.1, 0.9];
    const cycling = (): (() => number) => {
        let i = 0;
        return () => CYCLE[i++ % CYCLE.length];
    };
    const rgb = (p: AnyE): [number, number, number] => [(p.sprite.tint >> 16) & 255, (p.sprite.tint >> 8) & 255, p.sprite.tint & 255];

    async function tints(s: Sys, mod: Mod = MOD, random: () => number = cycling()): Promise<{ mix: number | undefined; rand: number; rgb: [number, number, number] }[]> {
        const e = await drive(s, same(2, 1 / 10), () => {}, mod, random);
        return (e.pool as AnyE[]).filter((p) => p.sprite.visible).map((p) => ({ mix: p.mix, rand: p.rand, rgb: rgb(p) }));
    }

    it("each particle mixes the lower and upper gradient by its own draw, 0 the lower and 1 the upper", async () => {
        const got = await tints(two());
        expect(got).toHaveLength(12);
        expect(new Set(got.map((g) => g.rgb[0])).size).toBeGreaterThan(2);
        expect(got.some((g) => Math.abs(g.rgb[0] - g.rand * 255) > 8)).toBe(true);
        for (const g of got) {
            expect(g.mix).toBeGreaterThanOrEqual(0);
            expect(g.mix).toBeLessThanOrEqual(1);
            expect(Math.abs(g.rgb[0] - (g.mix as number) * 255)).toBeLessThanOrEqual(1);
            expect(Math.abs(g.rgb[2] - (1 - (g.mix as number)) * 255)).toBeLessThanOrEqual(1);
            expect(g.rgb[1]).toBe(0);
        }
        for (const [draw, want] of [
            [0, [0, 0, 255]],
            [1, [255, 0, 0]],
        ] as const)
            for (const g of await tints(two(), MOD, () => draw)) expect(g.rgb).toEqual(want);
    });

    it("?twograd=0 drops the lower gradient so every particle shows the upper one", async () => {
        const off = await at("/?twograd=0");
        const systems = [two()];
        off.dropOperatorLaw(asSystems(systems));
        expect((systems[0].colorOverLife as Sys).stopsMin).toBeUndefined();
        const gated = await tints(two(), off);
        expect(gated).toHaveLength(12);
        for (const g of gated) expect(g.rgb).toEqual([255, 0, 0]);
        expect(gated.map((g) => g.rgb)).toEqual((await tints(one(), off)).map((g) => g.rgb));
    });

    it("dropOperatorLaw keeps stopsMin on a storyExact system under ?twograd=0, and on an operator system by default", async () => {
        const mk = (extra: Sys): Sys[] => [{ name: "g", ...extra, colorOverLife: { mode: "gradient", stops: RED, stopsMin: BLUE } }];
        const off = await at("/?twograd=0");
        const story = mk({ storyExact: true });
        off.dropOperatorLaw(asSystems(story));
        expect(story).toEqual(mk({ storyExact: true }));
        expect((story[0].colorOverLife as Sys).stopsMin).toEqual(BLUE);
        const twin = mk({});
        off.dropOperatorLaw(asSystems(twin));
        expect((twin[0].colorOverLife as Sys).stopsMin).toBeUndefined();
        const plain = mk({});
        MOD.dropOperatorLaw(asSystems(plain));
        expect(plain).toEqual(mk({}));
        expect((plain[0].colorOverLife as Sys).stopsMin).toEqual(BLUE);
    });
});
