import { describe, expect, it, vi } from "vitest";

const GREY = 128;
HTMLCanvasElement.prototype.getContext = (() => ({
    fillStyle: "",
    fillRect: () => {},
    drawImage: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4).fill(GREY).map((v, i) => (i % 4 === 3 ? 255 : v)) }),
})) as unknown as HTMLCanvasElement["getContext"];
const { loadParticles } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { subsetData } = await import("./effectStage");

// biome-ignore lint/suspicious/noExplicitAny: emitter internals the runtime keeps private
type Any = Record<string, any>;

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
    borderWidth: 0,
    amount: 0,
    intensityU: 0,
    intensityV: 0,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 0,
    mainSpeed: [0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
};

const base = {
    name: "s",
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: false,
    maxParticles: 4,
    lifetime: { mode: "const", v: 3 },
    startSize: { mode: "const", v: 100 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { rate: null, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
};

async function run(sys: Any, frames: number, side = 64, more: Any[] = []) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [{ ...base, ...sys }, ...more.map((m) => ({ ...base, ...m }))] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: Any[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: side, height: side }));
    const loaded = await loadParticles("/x[particles].json", "/x[particles]/", "", null, false, undefined, false);
    vi.unstubAllGlobals();
    w.__PS_DEBUG = false;
    const all = w.__psRegs[0].emitters;
    const e = all[0];
    for (let i = 0; i < frames; i++) loaded?.update(1 / 60);
    return { e, all, done: () => loaded?.destroy() };
}

describe("story systems drawn as Unity draws them", () => {
    it("a long-lived particle falls by its velocity curve only with storyExact (avg_035_sandfall_01)", async () => {
        const fall = { lifetime: { mode: "const", v: 3 }, velocityOverLife: { space: "world", x: 0, y: -700 } };
        for (const [exact, dy] of [
            [true, -700],
            [false, 0],
        ] as const) {
            const { e, done } = await run({ ...fall, storyExact: exact }, 61);
            const p = e.pool.find((q: Any) => q.sprite.visible);
            const y0 = p.y;
            for (let i = 0; i < 60; i++) e.update(1 / 60);
            expect(p.y - y0).toBeCloseTo(dy, 6);
            done();
        }
    });

    it("a grey 2x2 rock sheet keeps all four cells with storyExact and loses them without", async () => {
        const sheet = { sheet: { tilesX: 2, tilesY: 2 } };
        const exact = await run({ ...sheet, storyExact: true }, 1);
        expect(exact.e.frames.filter((f: Any) => f.frame.width === 32).length).toBe(4);
        exact.done();
        const dyn = await run(sheet, 1);
        expect(dyn.e.frames.every((f: Any) => f.frame.width <= 1)).toBe(true);
        dyn.done();
    });

    it("a Ram threshold follows the exported _Amount keys on the show clock (avg_071_light_01)", async () => {
        const { e, done } = await run(
            {
                ram: {
                    ...RAM,
                    amount: 0.01,
                    amountCurve: [
                        [0, 0.01],
                        [1, 0.61],
                        [2, 0.01],
                    ],
                },
            },
            30,
        );
        expect(e.constructor.name).toBe("RamEmitter");
        expect(e.shader.uniforms.uAmount).toBeCloseTo(0.31, 2);
        for (let i = 0; i < 30; i++) e.update(1 / 60);
        expect(e.shader.uniforms.uAmount).toBeCloseTo(0.61, 2);
        done();
    });
});

describe("a Birth sub-emitter emits its child's bursts where each parent particle is born (avg_amiya_attack_01)", () => {
    const parent = { shape: { type: "circle", radius: 200, arcDeg: 360, radiusThickness: 1 }, maxParticles: 10, emission: { rate: null, bursts: [{ t: 0, count: 4 }] } };
    const child = { name: "spark", maxParticles: 100, lifetime: { mode: "const", v: 2 }, emission: { rate: null, bursts: [{ t: 0, count: 3 }] }, pos: [500, 500], simulationSpace: "world" };

    it("three child particles per parent birth, at its spot, and the child never plays on its own", async () => {
        const { all, done } = await run({ ...parent, subEmitters: [{ sys: 1, type: "birth" }] }, 30, 64, [child]);
        const born = all[0].pool.filter((q: Any) => q.sprite.visible);
        const kids = all[1].pool.filter((q: Any) => q.sprite.visible);
        expect(born.length).toBe(4);
        expect(kids.length).toBe(12);
        for (const k of kids) expect(born.some((b: Any) => Math.hypot(b.x - k.x, b.y - k.y) < 1e-9)).toBe(true);
        done();
        const alone = await run(parent, 30, 64, [child]);
        expect(alone.all[1].pool.filter((q: Any) => q.sprite.visible).length).toBe(3);
        alone.done();
    });

    it("a gated subset keeps a link whose child it holds, renumbered, and drops one whose child it does not", () => {
        const data = { textureCount: 0, textures: [], systems: [{ name: "p", subEmitters: [{ sys: 2, type: "birth" }] }, { name: "x" }, { name: "c" }] } as never;
        expect((subsetData(data, [0, 2]).systems[0] as Any).subEmitters).toEqual([{ sys: 1, type: "birth" }]);
        expect((subsetData(data, [0, 1]).systems[0] as Any).subEmitters).toEqual([]);
    });

    it("a gated subset renumbers the trail's Ram slots and both vertex-dissolve slots with the textures it keeps", () => {
        const data = {
            textureCount: 6,
            textures: ["a", "b", "c", "d", "e", "f"],
            textureWrap: [0, 1, 0, 1, 0, 1],
            systems: [
                { name: "x", tex: 0 },
                { name: "t", tex: 1, vertexDissolve: { tex: 2, st: [1, 1, 0, 0], border: 1 }, trail: { tex: 3, ram: { mainTex: 4, dissolveTex: null }, vertexDissolve: { tex: 5, st: [1, 1, 0, 0], border: 1 } } },
            ],
        } as never;
        const out = subsetData(data, [1]) as Any;
        const s = out.systems[0];
        const name = (i: number | null) => (i == null ? null : out.textures[i]);
        expect([name(s.tex), name(s.vertexDissolve.tex), name(s.trail.tex), name(s.trail.ram.mainTex), name(s.trail.ram.dissolveTex), name(s.trail.vertexDissolve.tex)]).toEqual(["b", "c", "d", "e", null, "f"]);
        expect(out.textureCount).toBe(5);
        expect(out.textureWrap).toEqual([1, 1, 0, 0, 1]);
    });
});

describe("a billboard pivot moves the quad by +pivot x size, as Unity does", () => {
    const box = (s: Any) => {
        const l = s.x - s.anchor.x * s.width;
        const t = s.y - s.anchor.y * s.height;
        return { x: [l, l + s.width], y: [t, t + s.height] };
    };

    it("sprite: (0.5, 0) starts the quad at the particle and runs right, (0, 0.5) ends it there from above; stretch keeps its anchor", async () => {
        const right = await run({ pivot: [0.5, 0], pivotUnity: true }, 1);
        const sr = right.e.pool.find((q: Any) => q.sprite.visible).sprite;
        expect(box(sr).x[0]).toBeCloseTo(sr.x, 6);
        expect(box(sr).x[1]).toBeCloseTo(sr.x + sr.width, 6);
        expect(sr.width).toBeGreaterThan(0);
        right.done();
        const up = await run({ pivot: [0, 0.5], pivotUnity: true }, 1);
        const su = up.e.pool.find((q: Any) => q.sprite.visible).sprite;
        expect(box(su).y[1]).toBeCloseTo(su.y, 6);
        up.done();
        const old = await run({ pivot: [0.5, 0] }, 1);
        expect(old.e.pool.find((q: Any) => q.sprite.visible).sprite.anchor.x).toBeCloseTo(1, 9);
        old.done();
        const stretch = await run({ pivot: [0.5, 0.25], pivotUnity: true, renderMode: "stretch", startSpeed: { mode: "const", v: 50 } }, 1);
        const ss = stretch.e.pool.find((q: Any) => q.sprite.visible).sprite;
        expect([ss.anchor.x, ss.anchor.y]).toEqual([1, 0.25]);
        stretch.done();
    });

    it("Ram quad: (0.5, 0) puts every corner right of the particle, (0, 0.5) above it", async () => {
        for (const [pivot, axis, sign] of [
            [[0.5, 0], 0, 1],
            [[0, 0.5], 1, -1],
        ] as const) {
            const { e, done } = await run({ ram: RAM, pivot, pivotUnity: true }, 2);
            expect(e.constructor.name).toBe("RamEmitter");
            const p = e.particles[0];
            const at = axis === 0 ? p.x : -p.y;
            const corners = [0, 1, 2, 3].map((k) => e.posData[k * 2 + axis] - at);
            const span = Math.max(...corners) - Math.min(...corners);
            expect(span).toBeGreaterThan(1);
            for (const c of corners) expect(sign * c).toBeGreaterThan(-1e-6);
            done();
        }
    });
});

/** Birth quads of the story corpus's decisive pivoted billboards (`avg_*` exports, emitter turns folded into startRotation). */
const PIVOTED: [string, Any][] = [
    [
        "avg_062_ice_01 Frost condensation D",
        {
            renderMode: "billboard",
            pos: [0.0, -383.0],
            rot: 0.0,
            startSize: { max: 80.0, min: 230.0, mode: "range" },
            pivot: [0.0, 0.39],
            pivotUnity: true,
            shape: { angleDeg: 25.0, arcDeg: 360.0, box: [1200.0, 0.0], posOffset: [0.0, 0.0], radius: 44.0, radiusThickness: 1.0, rotDeg: 0.0, scale: [12.0, 0.0], type: "box" },
            startRotation: { max: 40.0, min: -40.0, mode: "range" },
        },
    ],
    [
        "avg_062_ice_01 Frost condensation L",
        {
            renderMode: "billboard",
            pos: [-663.0, 0.0],
            rot: -90.0,
            startSize: { max: 80.0, min: 270.0, mode: "range" },
            pivot: [0.0, 0.39],
            pivotUnity: true,
            shape: { angleDeg: 25.0, arcDeg: 360.0, box: [700.0, 0.0], posOffset: [0.0, 0.0], radius: 44.0, radiusThickness: 1.0, rotDeg: 180.0, scale: [7.0, 0.0], type: "box" },
            startRotation: { max: -50.0, min: -130.0, mode: "range" },
        },
    ],
    [
        "avg_062_ice_01 Frost condensation R (1)",
        {
            renderMode: "billboard",
            pos: [653.0, 0.0],
            rot: 90.0,
            startSize: { max: 150.0, min: 270.0, mode: "range" },
            pivot: [0.0, 0.39],
            pivotUnity: true,
            shape: { angleDeg: 25.0, arcDeg: 360.0, box: [700.0, 0.0], posOffset: [0.0, 0.0], radius: 44.0, radiusThickness: 1.0, rotDeg: -180.0, scale: [7.0, 0.0], type: "box" },
            startRotation: { max: 130.0, min: 50.0, mode: "range" },
        },
    ],
    [
        "avg_034_magic_fire_02 fire_01",
        {
            renderMode: "billboard",
            pos: [0.0, -405.0],
            rot: 0.0,
            startSize: { max: 300.0, min: 500.001, mode: "range" },
            pivot: [0.0, 0.5],
            pivotUnity: true,
            shape: { angleDeg: 0.0, arcDeg: 360.0, box: [0.0, 0.0], posOffset: [0.0, 0.0], radius: 600.001, radiusThickness: 1.0, rotDeg: 0.0, scale: [0.0, 0.0], type: "box" },
            startRotation: { mode: "const", v: 0.0 },
        },
    ],
    ["avg_072_snow 1", { renderMode: "billboard", pos: [3.0, -374.8], rot: 0.0, startSize: { mode: "const", v: 1350.0 }, startSizeY: { mode: "const", v: 800.0 }, pivot: [0.0, 0.5], pivotUnity: true, shape: { type: "none" }, startRotation: { mode: "const", v: 0.0 } }],
    ["avg_072_smokebomb 3", { renderMode: "billboard", pos: [210.0, -495.0], rot: 23.344, startSize: { mode: "const", v: 1500.007 }, startSizeY: { mode: "const", v: 1000.005 }, pivot: [0.0, 0.5], pivotUnity: true, shape: { type: "none" }, startRotation: { mode: "const", v: 23.344 } }],
    ["avg_036_daoguang_01 a", { renderMode: "billboard", pos: [-415.0, -494.0], rot: 50.0, startSize: { mode: "const", v: 1300.004 }, startSizeY: { mode: "const", v: 100.0 }, pivot: [0.5, 0.0], pivotUnity: true, shape: { type: "none" }, startRotation: { mode: "const", v: 50.0 } }],
];

describe("the corpus's pivoted billboards land in the 1280x720 AVG frame", () => {
    const inFrame = (s: Any) => {
        const c = Math.cos(s.rotation);
        const n = Math.sin(s.rotation);
        let hit = 0;
        for (let i = 0; i < 20; i++) {
            for (let j = 0; j < 20; j++) {
                const lx = ((i + 0.5) / 20 - s.anchor.x) * s.width;
                const ly = ((j + 0.5) / 20 - s.anchor.y) * s.height;
                const x = s.x + lx * c - ly * n;
                const y = s.y + lx * n + ly * c;
                if (Math.abs(x) <= 640 && Math.abs(y) <= 360) hit++;
            }
        }
        return hit / 400;
    };
    for (const [name, sys] of PIVOTED) {
        it(name, async () => {
            let a = 7;
            const rand = vi.spyOn(Math, "random").mockImplementation(() => {
                a = (a * 16807) % 2147483647;
                return a / 2147483647;
            });
            const shares: number[] = [];
            for (const unity of [true, false]) {
                const { e, done } = await run({ ...sys, pivotUnity: unity, maxParticles: 8, emission: { rate: null, bursts: [{ t: 0, count: 8 }] } }, 1);
                expect([e.container.position.x, e.container.position.y, e.container.scale.x]).toEqual([0, 0, 1]);
                const live = e.pool.filter((q: Any) => q.sprite.visible).map((q: Any) => inFrame(q.sprite));
                expect(live.length).toBe(8);
                shares.push(live.reduce((s: number, v: number) => s + v, 0) / live.length);
                done();
            }
            rand.mockRestore();
            expect(shares[0]).toBeGreaterThan(0.5);
            expect(shares[0]).toBeGreaterThan(shares[1]);
        });
    }
});

describe("a story additive system keeps Unity's full intensity", () => {
    const piled = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 3 }, maxParticles: 200, emission: { rate: { mode: "const", v: 60 }, bursts: [] } };
    const tri = { pos: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0, 0.5, 0], uv: [0, 0, 1, 0, 0.5, 1], idx: [0, 1, 2] };
    for (const [kind, sys, old] of [
        ["billboard", piled, 0.02],
        ["large mesh", { ...piled, renderMode: "mesh", mesh: tri, startSize: { mode: "const", v: 400 } }, 0.02 * 0.4],
    ] as const) {
        it(`a stationary piled ${kind} (avg_v071_glow_01)`, async () => {
            for (const [exact, alpha] of [
                [true, 1],
                [false, old],
            ] as const) {
                const { e, done } = await run({ ...sys, storyExact: exact }, 1);
                expect(e.container.alpha).toBeCloseTo(alpha, 6);
                done();
            }
        });
    }
});
