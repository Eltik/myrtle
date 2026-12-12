import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import FIXTURE from "./particles.dissolvePrograms.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Row = (typeof FIXTURE.rows)[number];

async function born(sys: Sys): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        loaded?.update(1 / 30);
        return w.__psRegs[0]?.emitters[0] ?? {};
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const TINT = [1, 0.5, 0.25, 0.8];
const head = (blend: string): Sys => ({
    blend,
    tex: 0,
    renderMode: "billboard",
    duration: 2,
    looping: true,
    maxParticles: 4,
    storyExact: true,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: 0.6 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
});
const dissolve = (blend: string): Sys => ({
    ...head(blend),
    ram: {
        kind: "dissolve",
        mainTex: 0,
        mainST: [1, 1, 0, 0],
        ramTex: null,
        ramST: [1, 1, 0, 0],
        disturbTex: null,
        disturbST: [1, 1, 0, 0],
        weightTex: null,
        weightST: [1, 1, 0, 0],
        dissolveTex: 0,
        dissolveST: [2, 1, 0.5, 0],
        dissolveTex2: null,
        dissolveST2: [1, 1, 0, 0],
        amount2: 0,
        borderWidth2: 0.1,
        mainColor: TINT,
        mainColorCurve: null,
        opacity: 1,
        borderWidth: 0.333,
        amount: 0.577,
        intensityU: 0,
        intensityV: 0,
        disturbInfluenceDissolveUV: 0,
        disturbInfluenceMainUV: 1,
        mainSpeed: [0, 0],
        uvRot: [0, 0, 0, 0],
        dissolveSpeed: [0, 0],
        disturbSpeed: [0, 0],
        vertexDisturbTex: null,
        vertexDisturbWeightTex: null,
        vertexDisturbIntensity: [0, 0, 0],
        vertexDisturbSpeed: [0, 0],
    },
});
const vertexMajor = (blend: string): Sys => ({ ...head(blend), tint: [2, 2, 2, 0.6], vertexDissolve: { tex: 0, st: [2, 1, 0.5, 0], border: 0.333 } });

const f = Math.fround;
const u8 = (b: number) => f(b / 255);
const unit = (v: number) => Math.min(1, Math.max(0, v));
const roundEven = (x: number): number => {
    const fl = Math.floor(x);
    const d = x - fl;
    if (d !== 0.5) return d > 0.5 ? fl + 1 : fl;
    return fl % 2 === 0 ? fl : fl + 1;
};
/** The premultiplied fragment through PIXI's premultiplied blend into an 8-bit target: NORMAL is `One, OneMinusSrcAlpha`, ADD `One, One`. */
const stored = (rgb: number[], a: number, row: Row) => rgb.map((c, i) => Math.round(unit(row.blend === "additive" ? f(f(c * a) + u8(row.dst[i])) : f(f(c * a) + f(u8(row.dst[i]) * f(1 - a)))) * 255));

/** The ordered story Ram fragment for a `dissolve` block: the vertex program's `v T`, doubled, times the texel; no disturb, ramp, weight, second map or custom stream, no tonemap, rgb clamped. */
function ramPort(row: Row): [number[], number] {
    const tex = row.tex.map(u8);
    const vc = row.vertex.map(u8);
    const col = vc.map((v, i) => f(v * f(row.tint[i]))).map((x, i) => f(f(x + x) * tex[i]));
    const threshold = f(0 + (row.amount ?? 0));
    const sw = f(1 - roundEven(f(threshold + 0.5)));
    const bw = Math.max(row.border, f(1e-4));
    const edge = f(f(bw * sw) + f(u8(row.dissolve) - threshold));
    const a = unit(f(unit(f(edge / bw)) * col[3]));
    return [stored(col.slice(0, 3).map(unit), a, row), a];
}

/** `STORY_VAD_FRAG` with the quad's white vertex colour times the particle colour (`uTint`, `uAlpha`) and the material's `(2, 2, 2, _TintColor.a)` as `uHdr`. */
function vadPort(row: Row): [number[], number] {
    const tex = row.tex.map(u8);
    const v = row.vertex.map(u8);
    const m = unit(f(f(f(u8(row.dissolve) - f(1 - v[3])) + f(v[3] * row.border)) / row.border));
    const a = f(unit(f(f(tex[3] * m) * f(row.tint[3]))) * 1);
    const rgb = [0, 1, 2].map((i) => unit(f(f(tex[i] * v[i]) * 2)));
    return [stored(rgb, a, row), a];
}

describe("the single-map dissolve program through the story Ram port", () => {
    it("compiles the exact fragment: the doubled tint product, the half-to-even step at the amount, the border floor, the clamped colour", async () => {
        for (const [blend, mode, additive] of [
            ["normal", PIXI.BLEND_MODES.NORMAL, 0],
            ["additive", PIXI.BLEND_MODES.ADD, 1],
        ] as const) {
            const e = await born(dissolve(blend));
            expect(e.constructor.name).toBe("RamEmitter");
            expect(e.mesh.blendMode).toBe(mode);
            const src = e.mesh.shader.program.fragmentSrc as string;
            for (const line of [
                "if (uColorOrder > 0.5 && uColorOrder < 1.5) { vec4 vt = vTinted + vTinted; col = vt * tex0; }",
                "float dissolveTex = uHasDissolve > 0.5 ? texture2D(uDissolveTex, dsUV).x : 1.0;",
                "float threshold = vCustom.x + uAmount;",
                "float sw = 1.0 - roundEven(threshold + 0.5);",
                "float bw = max(uBorderWidth, 1e-4);",
                "float edge = bw * sw + (dissolveTex - threshold);",
                "float dAlpha = clamp(edge / bw, 0.0, 1.0);",
                "float a = uColorOrder > 1.5 && uColorOrder < 2.5 ? clamp(dAlpha * aw + (-aw) + aw, 0.0, 1.0) : clamp(dAlpha * aw, 0.0, 1.0);",
                "vec3 rgb = uClampRgb > 0.5 ? clamp(uColorOrder < 0.5 ? col.rgb * vec3(2.0, 2.0, 2.0) : col.rgb, 0.0, 1.0) : col.rgb / (1.0 + uTonemap * max(col.rgb, 0.0));",
                "gl_FragColor = uPassOut > 0.5 ? vec4(rgb, a) : vec4(rgb * a, uAdditive > 0.5 ? 0.0 : a);",
                "if (d > 0.5) return f + 1.0;\n    if (d < 0.5) return f;\n    return mod(f, 2.0) == 0.0 ? f : f + 1.0;",
            ])
                expect(src).toContain(line);
            const u = e.mesh.shader.uniforms;
            expect((e.mesh.shader.program.vertexSrc as string).includes("vTinted = uVertexTint > 1.5 ? vec4(aColor.rgb * uMainColor.rgb, aColor.a) : aColor * uMainColor;")).toBe(true);
            expect([u.uColorOrder, u.uVertexTint]).toEqual([1, 1]);
            expect([...u.uMainColor]).toEqual(TINT);
            expect([u.uOpacity, u.uAmount, u.uBorderWidth, u.uHasDissolve, u.uHasDissolve2, u.uHasDisturb, u.uHasRam, u.uHasWeight]).toEqual([1, 0.577, 0.333, 1, 0, 0, 0, 0]);
            expect([u.uClampRgb, u.uTonemap, u.uRgb2, u.uAlpha2, u.uMainOff, u.uRamTerm, u.uRamUVDebug, u.uAdditive]).toEqual([1, 0, 1, 1, 0, 0, 0, additive]);
            expect([...u.uDissolveST]).toEqual([2, 1, 0.5, 0]);
            expect([...u.uDissolveScroll, ...u.uMainScroll]).toEqual([0, 0, 0, 0]);
            expect(Array.from(e.customData as Float32Array).every((v) => v === 0)).toBe(true);
        }
    });

    it("stores the client program's floats and bytes on every fixture row, at amount 0, just above it, on the threshold itself and at the border floor", () => {
        const rows = FIXTURE.rows.filter((r) => r.program === "single");
        let floatOff = 0;
        for (const row of rows) {
            const [rgb, a] = ramPort(row);
            expect(rgb, JSON.stringify(row)).toEqual(row.rgb);
            expect(a, JSON.stringify(row)).toBe(row.alpha);
            if (a !== row.alpha) floatOff++;
        }
        expect(rows.length).toBe(320);
        expect(floatOff).toBe(0);
        const at = (amount: number) => rows.filter((r) => r.amount === amount).length;
        expect([at(0), at(f(2 ** -24)), at(f(1e-6))].every((n) => n > 0)).toBe(true);
        expect(rows.filter((r) => r.amount === u8(r.dissolve) && r.amount > 0).every((r) => r.alpha === 0)).toBe(true);
        expect(rows.filter((r) => r.amount === 0).every((r) => r.alpha === unit(f(f(f(u8(r.vertex[3]) * f(r.tint[3])) * 2) * u8(r.tex[3]))))).toBe(true);
        expect(rows.some((r) => r.border === f(1e-4))).toBe(true);
    });
});

describe("the vertex-alpha dissolve program through the story head shader, under either pass", () => {
    it("draws a normal-blend head through the same fragment as an additive one, with the material's alpha as the shader's", async () => {
        for (const [blend, mode] of [
            ["normal", PIXI.BLEND_MODES.NORMAL],
            ["additive", PIXI.BLEND_MODES.ADD],
        ] as const) {
            const e = await born(vertexMajor(blend));
            const quads = (e.pool as AnyE[]).filter((p) => p.sprite.visible).map((p) => p.sprite);
            expect(quads.length).toBe(1);
            const q = quads[0];
            expect(q.blendMode).toBe(mode);
            const src = q.shader.program.fragmentSrc as string;
            for (const line of [
                "vec4 v = vColor * vec4(uTint, uAlpha);",
                "float m = clamp((texture2D(uDissolveTex, vDissolveUV).x - (1.0 - v.a) + v.a * uBorder) / uBorder, 0.0, 1.0);",
                "float a = clamp(tex.a * m * uHdr.a, 0.0, 1.0) * uFade;",
                "gl_FragColor = vec4(clamp(tex.rgb * v.rgb * uHdr.rgb, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);",
            ])
                expect(src).toContain(line);
            const u = q.shader.uniforms;
            expect([...u.uHdr]).toEqual([2, 2, 2, 0.6].map(f));
            expect([u.uBorder, ...u.uDissolveST]).toEqual([0.333, 2, 1, 0.5, 0]);
            expect([...u.uTint]).toEqual([0.8, 0.4, 0.2].map((c) => f(Math.round(c * 255) / 255)));
            expect(Math.round(q.alpha * 255)).toBe(153);
        }
    });

    it("stores the client program's bytes on every fixture row, the vertex alpha the threshold and the tint alpha the opacity", () => {
        const rows = FIXTURE.rows.filter((r) => r.program === "vertex");
        for (const row of rows) {
            const [rgb, a] = vadPort(row);
            expect(rgb, JSON.stringify(row)).toEqual(row.rgb);
            expect(a, JSON.stringify(row)).toBe(row.alpha);
        }
        expect(rows.length).toBe(240);
        expect(rows.filter((r) => r.blend === "normal").length).toBe(120);
        expect(rows.filter((r) => r.dissolve === 255 - r.vertex[3]).length).toBeGreaterThan(0);
    });

    it("lists neither hold among the needs the story draws", () => {
        expect(WORK.STORY_FEATURES).toContain("vertexAlphaDissolve");
        expect(WORK.STORY_FEATURES).not.toContain("vertexDissolveShape");
        expect(WORK.STORY_FEATURES).not.toContain("dissolveInputs");
    });
});
