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

const asSystems = (x: Sys[]) => x as unknown as Parameters<Mod["dropOperatorLaw"]>[0];
const same = (n: number, dt: number): number[] => Array.from({ length: n }, () => dt);
const BURST = (count: number) => ({ enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count }] });

async function drive(sys: Sys | Sys[], dts: number[], onFrame: (e: AnyE, k: number) => void, mod: Mod = MOD, random: () => number = () => 0.3): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: Array.isArray(sys) ? sys : [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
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

const RED = { r: 1, g: 0, b: 0, a: 1 };
const BLUE = { r: 0, g: 0, b: 1, a: 1 };
const rgb = (p: AnyE): [number, number, number] => [(p.sprite.tint >> 16) & 255, (p.sprite.tint >> 8) & 255, p.sprite.tint & 255];
const firstLive = (e: AnyE): AnyE => (e.pool as AnyE[]).find((p) => p.sprite.visible) as AnyE;

describe("fixed gradient", () => {
    const FIXED = [
        { t: 0.5, ...RED },
        { t: 1, ...BLUE },
    ];
    const LINEAR = [
        { t: 0, ...RED },
        { t: 1, ...BLUE },
    ];
    const grad = (extra: Sys = {}): Sys => ({ mode: "gradient", stops: LINEAR, stopsFixed: FIXED, table: false, ...extra });
    const sys = (extra: Sys = {}): Sys => op({ lifetime: { mode: "const", v: 1 }, duration: 10, colorOverLife: grad(), emission: BURST(1), ...extra });
    const tintAt = async (s: Sys, steps: number, mod: Mod = MOD): Promise<[number, number, number]> => {
        let out: [number, number, number] = [-1, -1, -1];
        await drive(
            s,
            same(steps, 1 / 8),
            (e, k) => {
                if (k === steps - 1) out = rgb(firstLive(e));
            },
            mod,
        );
        return out;
    };

    it("stepGradient holds the first stop at or past the time, the last one past the end, and white for none", () => {
        expect(MOD.stepGradient(FIXED, 0)).toEqual({ t: 0.5, ...RED });
        expect(MOD.stepGradient(FIXED, 0.5)).toEqual({ t: 0.5, ...RED });
        expect(MOD.stepGradient(FIXED, 0.51)).toEqual({ t: 1, ...BLUE });
        expect(MOD.stepGradient(FIXED, 7)).toEqual({ t: 1, ...BLUE });
        expect(MOD.stepGradient([], 0.3)).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    });

    it("an operator colour over life holds the first stop at its exact key time and steps to the next just past it", async () => {
        expect(await tintAt(sys(), 4)).toEqual([255, 0, 0]);
        expect(await tintAt(sys(), 5)).toEqual([0, 0, 255]);
        const linearAt = await tintAt(sys({ colorOverLife: grad({ stopsFixed: undefined }) }), 4);
        expect(linearAt[0]).toBeLessThan(255);
        expect(linearAt[2]).toBeGreaterThan(0);
    });

    it("?fixedgrad=0 strips stopsFixed from both colours of an operator system and leaves the linear blend", async () => {
        const off = await at("/?fixedgrad=0");
        const systems = [sys({ startColor: grad() })];
        off.dropOperatorLaw(asSystems(systems));
        expect((systems[0].colorOverLife as Sys).stopsFixed).toBeUndefined();
        expect((systems[0].startColor as Sys).stopsFixed).toBeUndefined();
        for (const steps of [4, 5]) {
            const got = await tintAt(sys(), steps, off);
            expect(got[0]).toBeLessThan(255);
            expect(got[2]).toBeGreaterThan(0);
        }
    });

    it("dropOperatorLaw keeps stopsFixed by default and on a storyExact system under ?fixedgrad=0", async () => {
        const mk = (extra: Sys): Sys[] => [{ name: "g", ...extra, startColor: grad(), colorOverLife: grad() }];
        const plain = mk({});
        MOD.dropOperatorLaw(asSystems(plain));
        expect(plain).toEqual(mk({}));
        const off = await at("/?fixedgrad=0");
        const story = mk({ storyExact: true });
        off.dropOperatorLaw(asSystems(story));
        expect(story).toEqual(mk({ storyExact: true }));
        expect((story[0].colorOverLife as Sys).stopsFixed).toEqual(FIXED);
    });
});

describe("start colour pick", () => {
    const start = (extra: Sys = {}): Sys => ({
        mode: "gradient",
        stops: [
            { t: 0, ...RED },
            { t: 1, ...BLUE },
        ],
        pick: true,
        ...extra,
    });
    const sys = (extra: Sys = {}): Sys => op({ lifetime: { mode: "const", v: 2 }, duration: 10, startColor: start(), emission: BURST(1), ...extra });
    const tint = async (s: Sys, mod: Mod = MOD): Promise<[number, number, number]> => {
        let out: [number, number, number] = [-1, -1, -1];
        await drive(
            s,
            same(1, 1 / 10),
            (e) => {
                out = rgb(firstLive(e));
            },
            mod,
            () => {
                draws++;
                return 0.29;
            },
        );
        return out;
    };
    let draws = 0;

    it("a picked start colour is read at the particle's own draw, not at the clock", async () => {
        const got = await tint(sys());
        expect(got[2]).toBeGreaterThan(200);
        expect(got[0]).toBeLessThan(60);
        const clock = await tint(sys({ startColor: start({ pick: undefined }) }));
        expect(clock[0]).toBeGreaterThan(200);
        expect(clock[2]).toBeLessThan(60);
    });

    it("the pick comes off the size roll through the shader hash and adds no draw", async () => {
        expect(MOD.opPickRoll(sys() as never, 0.29)).toBeCloseTo(Math.abs(Math.sin(0.29 * 12.9898) * 43758.5453) % 1, 12);
        expect(MOD.opPickRoll(sys({ storyExact: true }) as never, 0.29)).toBeUndefined();
        expect(MOD.opPickRoll(sys({ startColor: start({ pick: undefined }) }) as never, 0.29)).toBeUndefined();
        draws = 0;
        await tint(sys());
        const picked = draws;
        draws = 0;
        await tint(sys({ startColor: start({ pick: undefined }) }));
        expect(picked).toBeGreaterThan(0);
        expect(picked).toBe(draws);
    });

    it("?startpick=0 clears pick on an operator start colour and reads the clock", async () => {
        const off = await at("/?startpick=0");
        const systems = [sys()];
        off.dropOperatorLaw(asSystems(systems));
        expect((systems[0].startColor as Sys).pick).toBeUndefined();
        const got = await tint(sys(), off);
        expect(got[0]).toBeGreaterThan(200);
        expect(got[2]).toBeLessThan(60);
    });

    it("pick survives by default and on a storyExact system under ?startpick=0", async () => {
        const mk = (extra: Sys): Sys[] => [{ name: "s", ...extra, startColor: start() }];
        const plain = mk({});
        MOD.dropOperatorLaw(asSystems(plain));
        expect((plain[0].startColor as Sys).pick).toBe(true);
        const off = await at("/?startpick=0");
        const story = mk({ storyExact: true });
        off.dropOperatorLaw(asSystems(story));
        expect(story).toEqual(mk({ storyExact: true }));
    });
});

const RAM = {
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
describe("step-start age", () => {
    const SPIN = {
        mode: "curve",
        curve: [
            { t: 0, v: 0 },
            { t: 1, v: 360 },
        ],
    };
    const FADE = {
        mode: "curve",
        curve: [
            { t: 0, v: 100 },
            { t: 1, v: 0 },
        ],
    };
    const STEPS = 5;
    const sys = (extra: Sys = {}): Sys => op({ lifetime: { mode: "const", v: 1 }, duration: 10, emission: BURST(1), ...extra });
    const trace = async (s: Sys, read: (e: AnyE) => number, mod: Mod = MOD, steps = STEPS): Promise<number[]> => {
        const out: number[] = [];
        await drive(s, same(steps, 1 / 8), (e) => out.push(read(e)), mod);
        return out;
    };
    const steps = (v: number[]): number[] => v.map((x, k) => x - (v[k - 1] ?? 0));
    const rotOf = (e: AnyE): number => (e.particles ? e.particles[0] : firstLive(e)).rot;
    const gated = async (s: Sys, read: (e: AnyE) => number): Promise<[number[], number[]]> => [await trace(s, read), await trace(s, read, await at("/?stepstart=0"))];
    const OFF = "/?stepstart=0";
    const ramSys = (extra: Sys = {}): Sys => sys({ ram: RAM, ...extra });

    it("the first step integrates the rotation curve at age 0, so the particle has not turned yet", async () => {
        expect((await trace(sys({ rotOverLifeDegPerSec: SPIN }), rotOf))[0]).toBeCloseTo(0, 9);
    });

    it("each step turns by the rate at the age it started, not the age it ended", async () => {
        const [on, off] = await gated(sys({ rotOverLifeDegPerSec: SPIN }), rotOf);
        const unit = steps(on)[1];
        expect(unit).toBeGreaterThan(0);
        for (let k = 0; k < STEPS; k++) {
            expect(steps(on)[k]).toBeCloseTo(unit * k, 9);
            expect(steps(off)[k]).toBeCloseTo(unit * (k + 1), 9);
        }
        expect(on[STEPS - 1] / off[STEPS - 1]).toBeCloseTo(10 / 15, 9);
    });

    it("a storyExact system reads the end age whatever the gate says", async () => {
        const [on, off] = await gated(sys({ rotOverLifeDegPerSec: SPIN, storyExact: true }), rotOf);
        expect(on[0]).toBeGreaterThan(0);
        expect(off).toEqual(on);
    });

    it("a velocity over lifetime curve on the sprite path moves the particle by the drift at the step start age", async () => {
        const drift = sys({
            lifetime: { mode: "const", v: 0.8 },
            velocityOverLife: {
                x: 100,
                y: 0,
                space: "world",
                curve: [
                    { t: 0, x: 0, y: 0 },
                    { t: 1, x: 100, y: 0 },
                ],
            },
        });
        const [on, off] = await gated(drift, (e) => firstLive(e).x);
        const unit = steps(on)[1];
        expect(unit).toBeGreaterThan(0);
        for (let k = 0; k < STEPS; k++) {
            expect(steps(on)[k]).toBeCloseTo(unit * k, 6);
            expect(steps(off)[k]).toBeCloseTo(unit * (k + 1), 6);
        }
    });

    it("limit velocity reads the magnitude curve at the step start age, and at the end age under ?stepstart=0", async () => {
        const fast = sys({ startSpeed: { mode: "const", v: 100 }, velocityClamp: { dampen: 1, magnitude: FADE } });
        const speed = (e: AnyE): number => Math.hypot(firstLive(e).vx, firstLive(e).vy);
        const free = await trace(sys({ startSpeed: { mode: "const", v: 100 } }), speed);
        const on = await trace(fast, speed);
        const off = await trace(fast, speed, await at(OFF));
        for (let k = 0; k < STEPS; k++) {
            expect(on[k] / free[0]).toBeCloseTo(Math.min(1, 1 - k / 8), 6);
            expect(off[k] / free[0]).toBeCloseTo(Math.min(1, 1 - (k + 1) / 8), 6);
        }
    });

    it("the rotation curve on the Ram step loop reads the step start age, and the end age under ?stepstart=0", async () => {
        const [on, off] = await gated(ramSys({ rotOverLifeDegPerSec: SPIN }), rotOf);
        const unit = steps(on)[1];
        expect(unit).toBeGreaterThan(0);
        for (let k = 0; k < STEPS; k++) {
            expect(steps(on)[k]).toBeCloseTo(unit * k, 9);
            expect(steps(off)[k]).toBeCloseTo(unit * (k + 1), 9);
        }
    });
});

describe("shader emitter sheet column and mesh colour", () => {
    const COL = [0.5, 0.25, 1, 1];
    const MESH = (col?: number[]) => ({ pos: [-1, -0.5, 1, -0.5, 1, 0.5, -1, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3], ...(col ? { col } : {}) });
    const SHEET = {
        tilesX: 4,
        tilesY: 1,
        cycles: 1,
        frameOverTime: [
            { t: 0, v: 0.3 },
            { t: 1, v: 0.3 },
        ],
    };
    const ram = (extra: Sys = {}): Sys => op({ lifetime: { mode: "const", v: 2 }, duration: 10, renderMode: "mesh", mesh: MESH(), ram: RAM, sheet: SHEET, emission: BURST(1), ...extra });

    const read = async (s: Sys, mod: Mod = MOD, frames = 2): Promise<{ e: AnyE; uv: number[]; col: number[] }> => {
        let uv: number[] = [];
        let col: number[] = [];
        const e = await drive(
            s,
            same(frames, 1 / 10),
            (em) => {
                uv = em.uvData ? Array.from(em.uvData as Float32Array).slice(0, 8) : [];
                col = em.colData ? Array.from(em.colData as Float32Array).slice(0, 4) : [];
            },
            mod,
        );
        return { e, uv, col };
    };
    const expectAll = (got: number[], want: number[]): void => {
        for (let k = 0; k < want.length; k++) expect(got[k]).toBeCloseTo(want[k], 6);
    };
    const us = (uv: number[]): number[] => [uv[0], uv[2], uv[4], uv[6]];
    const quad = (extra: Sys = {}): Sys => ram({ renderMode: "billboard", mesh: undefined, ...extra });
    const ONE_COLUMN = {
        tilesX: 1,
        tilesY: 2,
        cycles: 1,
        frameOverTime: [
            { t: 0, v: 0.7 },
            { t: 1, v: 0.7 },
        ],
    };

    it("a sheeted shader system mirrors the column about the whole sheet", async () => {
        const got = await read(ram());
        expect(got.e.particles).toBeDefined();
        expect(got.uv[0]).toBeCloseTo(0.5, 6);
    });

    // A sheeted billboard takes the Ram quad only under `?ramsheet=1`, which routing reads at load time of the clip, not of the module.
    const readAs = async (s: Sys, query: string, mod: Mod): Promise<{ e: AnyE; uv: number[]; col: number[] }> => {
        const was = window.location.href;
        window.history.replaceState(null, "", query);
        try {
            return await read(s, mod);
        } finally {
            window.history.replaceState(null, "", was);
        }
    };
    const paths = async (gate = ""): Promise<[Sys, string, Mod][]> => {
        const mod = await at(`/?${gate}`);
        return [
            [ram(), "/", mod],
            [quad(), "/?ramsheet=1", mod],
        ];
    };

    it("the mirrored column reaches every vertex u, on the mesh path and on the billboard path", async () => {
        for (const [s, query, mod] of await paths()) {
            const got = await readAs(s, query, mod);
            expect(got.e.particles).toBeDefined();
            const u = us(got.uv);
            expectAll(u, [0.5, 0.75, 0.75, 0.5]);
        }
    });

    it("?sheetcol=0 writes the unmirrored column on every vertex of both paths", async () => {
        for (const [s, query, mod] of await paths("sheetcol=0")) {
            const got = await readAs(s, query, mod);
            expect(got.e.particles).toBeDefined();
            const u = us(got.uv);
            expectAll(u, [0.25, 0.5, 0.5, 0.25]);
        }
    });

    it("a one column sheet reads the same with the mirror on or off", async () => {
        const [onPaths, offPaths] = [await paths(), await paths("sheetcol=0")];
        for (let k = 0; k < 2; k++) {
            const on = await readAs({ ...onPaths[k][0], sheet: ONE_COLUMN }, onPaths[k][1], onPaths[k][2]);
            const off = await readAs({ ...offPaths[k][0], sheet: ONE_COLUMN }, offPaths[k][1], offPaths[k][2]);
            expect(on.e.particles).toBeDefined();
            expect(us(on.uv)).toEqual([0, 1, 1, 0]);
            expect(off.uv).toEqual(on.uv);
        }
    });

    it("an operator mesh multiplies the particle colour by its vertex colour", async () => {
        const plain = await read(ram({ mesh: MESH() }));
        const tinted = await read(ram({ mesh: MESH([...COL, ...COL, ...COL, ...COL]) }));
        expect(plain.col[0]).toBeGreaterThan(0);
        for (let k = 0; k < 4; k++) expect(tinted.col[k]).toBeCloseTo(plain.col[k] * COL[k], 5);
    });

    it("?meshcol=0 leaves the particle colour alone", async () => {
        const mesh = MESH([...COL, ...COL, ...COL, ...COL]);
        const plain = await read(ram({ mesh: MESH() }));
        const off = await read(ram({ mesh }), await at("/?meshcol=0"));
        for (let k = 0; k < 4; k++) expect(off.col[k]).toBeCloseTo(plain.col[k], 6);
    });

    it("an operator mesh system with a sheet takes the shader path, and ?rammeshsheet=0 sends it to the sprite path", async () => {
        const on = await read(ram());
        expect(on.e.particles).toBeDefined();
        const off = await read(ram(), await at("/?rammeshsheet=0"));
        expect(off.e.particles).toBeUndefined();
    });

    it("a unit quad mesh with a sheet stays on the sprite path, which already draws it at the particle's size", async () => {
        const UNIT = { pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        expect(MOD.unitQuad(UNIT)).toBe(true);
        expect(MOD.unitQuad(MESH())).toBe(false);
        expect(MOD.unitQuad({ ...UNIT, uv: [0, 1, 1, 1, 1, 0, 0, 0] })).toBe(false);
        expect(MOD.unitQuad({ ...UNIT, pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5] })).toBe(false);
        expect(MOD.unitQuad({ pos: [...UNIT.pos, 0, 0], uv: [...UNIT.uv, 0.5, 0.5], idx: [0, 1, 4, 1, 2, 4] })).toBe(false);
        expect(MOD.unitQuad({ ...UNIT, idx: [0, 1, 2, 0, 1, 2] })).toBe(false);
        expect((await read(ram({ mesh: UNIT }))).e.particles).toBeUndefined();
    });

    it("an operator mesh with a sheet and no shader block draws the mesh with its UVs inside the live cell", async () => {
        const plain = (extra: Sys = {}): Sys => ram({ ram: undefined, ...extra });
        const { e } = await read(plain());
        expect(e.constructor.name).toBe("MeshEmitter");
        const shown = (e.pool as AnyE[]).filter((q) => q.sprite.visible);
        expect(shown.length).toBe(1);
        const m = shown[0].sprite;
        expect(Array.from(m.shader.uniforms.uCell as Float32Array)).toEqual([0.25, 0, 0.25, 1]);
        expect(m.shader.program.vertexSrc).toContain("uCell.xy + aUV * uCell.zw");
        expect(Array.from(m.geometry.getBuffer("aVertexPosition").data as Float32Array)).toEqual([-1, 0.5, 1, 0.5, 1, -0.5, -1, -0.5]);
        const UNIT = { pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        expect((await read(plain({ mesh: UNIT }))).e.constructor.name).toBe("Emitter");
        expect((await read(plain({ storyExact: true }))).e.constructor.name).toBe("Emitter");
        expect((await read(plain({ exactST: true }))).e.constructor.name).toBe("Emitter");
    });

    it("the live cell follows the sheet's rows from the top and moves as the particle ages", async () => {
        const plain = (extra: Sys = {}): Sys => ram({ ram: undefined, ...extra });
        const cellOf = async (s: Sys, frames: number): Promise<number[]> => {
            const { e } = await read(s, MOD, frames);
            const m = ((e.pool as AnyE[]).find((q) => q.sprite.visible) as AnyE).sprite;
            expect(Array.from(m.geometry.getBuffer("aUV").data as Float32Array)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
            return Array.from(m.shader.uniforms.uCell as Float32Array);
        };
        expect(await cellOf(plain({ sheet: ONE_COLUMN }), 2)).toEqual([0, 0.5, 1, 0.5]);
        const moving = {
            tilesX: 2,
            tilesY: 2,
            cycles: 1,
            frameOverTime: [
                { t: 0, v: 0 },
                { t: 1, v: 1 },
            ],
        };
        expect(await cellOf(plain({ sheet: moving }), 2)).toEqual([0, 0, 0.5, 0.5]);
        expect(await cellOf(plain({ sheet: moving }), 12)).toEqual([0, 0.5, 0.5, 0.5]);
    });

    it("?meshsheet=0 sends that system back to the sprite path, and a mesh without a sheet keeps the plain program", async () => {
        const plain = (extra: Sys = {}): Sys => ram({ ram: undefined, ...extra });
        expect((await read(plain(), await at("/?meshsheet=0"))).e.constructor.name).toBe("Emitter");
        const { e } = await read(plain({ sheet: undefined }));
        expect(e.constructor.name).toBe("MeshEmitter");
        const m = ((e.pool as AnyE[]).find((q) => q.sprite.visible) as AnyE).sprite;
        expect(m.shader.uniforms.uCell).toBeUndefined();
        expect(m.shader.program.vertexSrc).not.toContain("uCell");
    });

    it("a system past the per-emitter cap sends and draws its live particles only, and ?opcap=0 sends all 250 slots", async () => {
        const heavy = (): Sys => ram({ lifetime: { mode: "const", v: 0.5 }, maxParticles: 1000, emission: { enabled: true, rate: { mode: "const", v: 1000 }, bursts: [] } });
        const seen: number[][] = [];
        const e = await drive(heavy(), same(45, 1 / 60), (x) => {
            seen.push([x.particles.length, x.mesh.size, x.posBuf.data.length, x.colBuf.data.length]);
        });
        expect(e.cap).toBe(500);
        expect(Math.max(...seen.map((r) => r[0]))).toBeGreaterThan(250);
        for (const [n, size, pos, col] of seen) {
            expect(size).toBe(Math.max(1, n) * 6);
            expect(pos).toBe(Math.max(1, n) * 8);
            expect(col).toBe(Math.max(1, n) * 16);
        }
        const off = await drive(heavy(), same(45, 1 / 60), () => {}, await at("/?opcap=0"));
        expect(off.cap).toBe(250);
        expect(off.posBuf.data.length).toBe(250 * 8);
        expect(off.particles.length).toBe(250);
    });

    it("a raised system whose particles have all died draws one collapsed slot", async () => {
        const once = ram({ lifetime: { mode: "const", v: 0.2 }, maxParticles: 1000, looping: false, duration: 1, emission: BURST(300) });
        const live: number[] = [];
        const e = await drive(once, same(40, 1 / 60), (x) => {
            live.push(x.particles.length);
        });
        expect(e.cap).toBe(300);
        expect(Math.max(...live)).toBe(300);
        expect(e.particles.length).toBe(0);
        expect(e.mesh.size).toBe(6);
        expect(Array.from(e.posBuf.data as Float32Array)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    });

    it("a raised system that empties and refills sends the refilled particles", async () => {
        const pulse = ram({ lifetime: { mode: "const", v: 0.2 }, maxParticles: 1000, looping: true, duration: 1, emission: BURST(300) });
        const seen: number[][] = [];
        const e = await drive(pulse, same(70, 1 / 60), (x) => {
            seen.push([x.particles.length, x.mesh.size, x.posBuf.data.length, Array.from(x.posBuf.data as Float32Array).some((v) => v !== 0) ? 1 : 0]);
        });
        expect(e.cap).toBe(300);
        const empty = seen.findIndex((r) => r[0] === 0);
        const refill = seen.findIndex((r, k) => k > empty && r[0] === 300);
        expect(empty).toBeGreaterThan(0);
        expect(refill).toBeGreaterThan(empty);
        expect(seen[empty].slice(1)).toEqual([6, 8, 0]);
        expect(seen[refill].slice(1)).toEqual([300 * 6, 300 * 8, 1]);
    });

    it("a shader system past the cap leaves the light shader system behind it the budget it had", async () => {
        const heavy = (): Sys => ram({ lifetime: { mode: "const", v: 0.5 }, maxParticles: 1000, emission: { enabled: true, rate: { mode: "const", v: 1000 }, bursts: [] } });
        const light = (): Sys => ram({ lifetime: { mode: "const", v: 1 }, emission: { enabled: true, rate: { mode: "const", v: 20 }, bursts: [] } });
        const counts = async (mod: Mod): Promise<number[]> => {
            let last: number[] = [];
            await drive(
                [heavy(), light()],
                same(120, 1 / 60),
                () => {
                    last = ((window as unknown as { __psRegs: { emitters: AnyE[] }[] }).__psRegs[0]?.emitters ?? []).map((x) => x.particles.length);
                },
                mod,
            );
            return last;
        };
        const was = window.location.href;
        window.history.replaceState(null, "", "/?pbudget=260");
        try {
            const off = await counts(await at("/?opcap=0&pbudget=260"));
            const on = await counts(await at("/?pbudget=260"));
            expect(off[0]).toBe(250);
            expect(off[1]).toBeGreaterThan(0);
            expect(on[0]).toBeGreaterThan(450);
            // The capped arm dips under 250 between a death and its refill, which can lend the light system one slot.
            expect(on[1]).toBeGreaterThanOrEqual(off[1] - 1);
        } finally {
            window.history.replaceState(null, "", was);
        }
    });

    it("a storyExact mesh system with a sheet stays off the shader path with the gate on or off", async () => {
        const [on, off] = [await read(ram({ storyExact: true })), await read(ram({ storyExact: true }), await at("/?rammeshsheet=0"))];
        expect(on.e.particles).toBeUndefined();
        expect(off.e.particles).toBeUndefined();
    });
});

describe("Ram cycled frame curve", () => {
    const SHEET = {
        tilesX: 2,
        tilesY: 2,
        cycles: 2,
        frameOverTime: [
            { t: 0, v: 0 },
            { t: 1, v: 0.5 },
        ],
    };
    const LF = 0.6;
    const sys = (): Sys => op({ lifetime: { mode: "const", v: 2 }, duration: 10, renderMode: "mesh", mesh: { pos: [-1, -0.5, 1, -0.5, 1, 0.5, -1, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] }, ram: RAM, sheet: SHEET, emission: BURST(1) });
    const cornerAt = async (mod: Mod): Promise<[number, number]> => {
        let uv: [number, number] = [-1, -1];
        const e = await drive(
            sys(),
            same(12, 1 / 10),
            (em) => {
                uv = [em.uvData[0], em.uvData[1]];
            },
            mod,
        );
        expect(e.particles).toBeDefined();
        return uv;
    };
    const tile = (cell: number): [number, number] => [(1 - (cell % 2)) * 0.5, Math.floor(cell / 2) * 0.5];
    const curved = MOD.opCell(SHEET, [0, 0, 0], LF);
    const plain = Math.floor(0.5 * LF * 2 * 4) % 4;

    it("the two rules disagree at this life fraction", () => {
        expect(curved).toBe(0);
        expect(plain).toBe(2);
    });

    it("an operator Ram system reads its cycled frame curve through opCell", async () => {
        const [u, v] = await cornerAt(MOD);
        expect([u, v]).toEqual(tile(curved));
    });

    it("?sheetpick=0 writes the plain floor(prog x cycles x tiles) cell", async () => {
        const [u, v] = await cornerAt(await at("/?sheetpick=0"));
        expect([u, v]).toEqual(tile(plain));
    });
});
