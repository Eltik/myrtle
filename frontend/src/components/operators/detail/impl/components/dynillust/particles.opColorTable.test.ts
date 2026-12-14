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

const [NEW, OLD] = [await at("/"), await at("/?colortable=0")];

const RAM = {
    kind: "dissolve",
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

/** An operator-shaped system: none of the story fields, one particle born at once and left still. */
const op = (extra: Sys): Sys => ({
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 4,
    looping: true,
    maxParticles: 4,
    lifetime: { mode: "const", v: 2 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});

/** `sys` stepped `steps` times by `dt` with every `Math.random` reading `u`; the emitter and the draw count. */
async function run(mod: Mod, sys: Sys, steps: number[], u = 0.3): Promise<{ e: AnyE; draws: number }> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (url: string) => (String(url).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    let draws = 0;
    try {
        const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
        const spy = vi.spyOn(Math, "random").mockImplementation(() => {
            draws++;
            return u;
        });
        try {
            for (const dt of steps) loaded?.update(dt);
        } finally {
            spy.mockRestore();
        }
        return { e: w.__psRegs[0]?.emitters[0] ?? {}, draws };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const live = (e: AnyE): AnyE[] => e.particles ?? (e.pool ?? []).filter((p: AnyE) => p.sprite.visible);
const hexOf = (b: number[]): number => (b[0] << 16) | (b[1] << 8) | b[2];
/** The sprite's tint and alpha, or the Ram quad's first vertex colour, as bytes. */
function drawn(e: AnyE, p: AnyE): number[] {
    if (e.colData) return Array.from(e.colData.slice(0, 4) as Float32Array).map((v) => Math.round(v * 255));
    return [(p.sprite.tint >> 16) & 255, (p.sprite.tint >> 8) & 255, p.sprite.tint & 255, Math.round(p.sprite.alpha * 255)];
}

const ramp = [
    { t: 0, r: 0, g: 0.2, b: 1, a: 1 },
    { t: 0.4, r: 0.9, g: 0.5, b: 0.3, a: 0.75 },
    { t: 1, r: 1, g: 1, b: 0, a: 0 },
];
/** The same gradient as the story exporter writes it, raw key tracks on the 16-bit grid. */
const rampKeys = { c: ramp.map((s) => [Math.round(s.t * 65535), s.r, s.g, s.b]), a: ramp.map((s) => [Math.round(s.t * 65535), s.a]) };
const STEPS = [0.2, 0.31, 0.17, 0.4];

describe("operator Colour over Lifetime through the engine's byte table", () => {
    for (const cls of ["sprite", "ram"])
        it(`${cls}: draws the story byte-table reader's bytes for the same gradient where the float blend differs`, async () => {
            const sys = op({ colorOverLife: { mode: "gradient", stops: ramp }, ...(cls === "ram" ? { ram: RAM } : {}) });
            const [got, old] = [await run(NEW, sys, STEPS), await run(OLD, sys, STEPS)];
            expect(got.draws).toBe(old.draws);
            const [p, q] = [live(got.e)[0], live(old.e)[0]];
            expect(p.age).toBe(q.age);
            const lf = p.age / p.life;
            expect(lf).toBeGreaterThan(0.4);
            const want = NEW.gradRead(NEW.gradTable(rampKeys), lf);
            expect(NEW.tintAt({ mode: "gradient", stops: ramp, keys: rampKeys }, lf, p.rand, { r: 1, g: 1, b: 1, a: 1 })).toEqual(want);
            expect(drawn(got.e, p)).toEqual(want);
            if (cls === "sprite") {
                expect(p.sprite.tint).toBe(hexOf(want));
                expect(p.sprite.alpha).toBe(want[3] / 255);
            } else expect(Array.from(got.e.colData.slice(0, 4))).toEqual(want.map((b) => Math.fround(b / 255)));
            expect(drawn(old.e, q)).not.toEqual(want);
        });

    it("multiplies the start colour's bytes in as round(a b / 255)", async () => {
        const start = { mode: "color", r: 0.6, g: 0.3, b: 0.9, a: 0.5 };
        const { e } = await run(NEW, op({ startColor: start, colorOverLife: { mode: "gradient", stops: ramp } }), STEPS);
        const p = live(e)[0];
        expect(drawn(e, p)).toEqual(NEW.tintAt({ mode: "gradient", stops: ramp, keys: rampKeys }, p.age / p.life, p.rand, start));
    });

    it("keeps the float blend for what it holds: one stop, 13 or more table times, the exporter's `table: false`, and the story's own marks", async () => {
        const one = [{ t: 0.5, r: 0.3, g: 0.6, b: 0.9, a: 0.7 }];
        const many = Array.from({ length: 13 }, (_, k) => ({ t: (4096 * k) / 65535, r: (k % 3) / 2, g: (k % 5) / 4, b: k / 12, a: 1 - k / 13 }));
        const wide = { c: many.map((s) => [Math.round(s.t * 65535), s.r, s.g, s.b]), a: many.map((s) => [Math.round(s.t * 65535), s.a]) };
        expect(NEW.gradTable(wide).t.length).toBeGreaterThan(13);
        const forms: Sys[] = [
            { mode: "gradient", stops: one },
            { mode: "gradient", stops: many },
            { mode: "gradient", stops: ramp, stopsMin: one.concat(one) },
            { mode: "gradient", stops: ramp, pick: true },
            { mode: "gradient", stops: ramp, table: false },
        ];
        for (const colorOverLife of forms) {
            const sys = op({ colorOverLife });
            const [got, old] = [await run(NEW, sys, STEPS), await run(OLD, sys, STEPS)];
            expect(got.draws, JSON.stringify(colorOverLife).slice(0, 40)).toBe(old.draws);
            expect(drawn(got.e, live(got.e)[0])).toEqual(drawn(old.e, live(old.e)[0]));
        }
    });

    it("leaves a story system on its own path: storyExact without the step's age keeps the float blend", async () => {
        const sys = op({ storyExact: true, colorOverLife: { mode: "gradient", stops: ramp } });
        const [got, old] = [await run(NEW, sys, STEPS), await run(OLD, sys, STEPS)];
        expect(drawn(got.e, live(got.e)[0])).toEqual(drawn(old.e, live(old.e)[0]));
    });
});

describe("operator start colour mixed in single precision", () => {
    const two = { mode: "twoColors", min: { r: 0.11, g: 0.9, b: 0.25, a: 0.5 }, max: { r: 0.83, g: 0.3, b: 0.7, a: 1 } };

    for (const cls of ["sprite", "ram"])
        it(`${cls}: stores two colours mixed at the particle's draw as the story's bytes, on the same draws`, async () => {
            const sys = op({ startColor: two, ...(cls === "ram" ? { ram: RAM } : {}) });
            const [got, old] = [await run(NEW, sys, STEPS), await run(OLD, sys, STEPS)];
            expect(got.draws).toBe(old.draws);
            const [p, q] = [live(got.e)[0], live(old.e)[0]];
            const start = p.startCol ?? p.col;
            const want = NEW.storyStart(two as never, 0, 0.3) as number[];
            expect([start.r, start.g, start.b, start.a]).toEqual(want.map((b) => b / 255));
            const was = q.startCol ?? q.col;
            expect(was.g).toBe(0.9 + (0.3 - 0.9) * 0.3);
            expect(start.g).not.toBe(was.g);
            expect([p.x, p.y, p.vx, p.vy, p.size, p.rot]).toEqual([q.x, q.y, q.vx, q.vy, q.size, q.rot]);
        });

    it("keeps one constant colour as it was", async () => {
        const sys = op({ startColor: { mode: "color", r: 0.3, g: 0.6, b: 0.9, a: 0.7 } });
        const [got, old] = [await run(NEW, sys, STEPS), await run(OLD, sys, STEPS)];
        expect(live(got.e)[0].startCol).toEqual(live(old.e)[0].startCol);
        expect(drawn(got.e, live(got.e)[0])).toEqual(drawn(old.e, live(old.e)[0]));
    });
});
