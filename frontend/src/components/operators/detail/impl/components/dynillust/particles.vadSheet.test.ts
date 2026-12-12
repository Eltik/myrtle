import { describe, expect, it, vi } from "vitest";
import FIXTURE from "./particles.vadSheet.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

const f = Math.fround;

async function born(sys: Sys, draw: number): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    const random = vi.spyOn(Math, "random").mockReturnValue(draw);
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        loaded?.update(1 / 30);
        return w.__psRegs[0]?.emitters[0] ?? {};
    } finally {
        random.mockRestore();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const DISSOLVE_ST = [2, 1, 0.5, 0];
const MAIN_ST = [1, 0.5, 0, 0.25];
const head = (sheet: Sys | null, extra: Sys = {}): Sys => ({
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 2,
    looping: true,
    maxParticles: 4,
    storyExact: true,
    stepAge: true,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: 0.6 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
    tint: [2, 2, 2, 0.6],
    vertexDissolve: { tex: 0, st: DISSOLVE_ST, border: 0.333 },
    ...(sheet ? { sheet } : {}),
    ...extra,
});
const SHEET = {
    tilesX: 2,
    tilesY: 2,
    cycles: 1,
    frameOverTime: [
        { t: 0, v: f(0.9999) },
        { t: 1, v: f(0.9999) },
    ],
    frameMin: [
        { t: 0, v: 0 },
        { t: 1, v: 0 },
    ],
};

const quadsOf = (e: AnyE): AnyE[] => (e.pool as AnyE[]).filter((p) => p.sprite.visible).map((p) => p.sprite);
const words = (q: AnyE, name: string): number[] => [...(q.geometry.getBuffer(name).data as Float32Array)];

describe("a flipbook vertex-alpha dissolve head", () => {
    it("gives each corner the program's main and dissolve texcoords for its cell, each tiling applied per vertex in single precision", () => {
        let fusedMisses = 0;
        for (const row of FIXTURE.rows) {
            const got = WORK.vadCellWords(row.tiles[0], row.tiles[1], row.cell, row.mainST ?? undefined, row.dissolveST);
            expect(got, `${row.name} ${row.tiles} ${row.cell}`).toEqual([row.main, row.dissolve]);
            const fused = WORK.bakeCellUV(row.tiles[0], row.tiles[1], row.cell).map((c, i) => {
                const [sx, sy, ox, oy] = row.dissolveST;
                return i & 1 ? f(1 - f(c * sy + oy)) : f(c * sx + ox);
            });
            if (fused.some((w, i) => w !== got[1][i])) fusedMisses += 1;
        }
        expect(FIXTURE.rows.length).toBe(386);
        expect(FIXTURE.rows.filter((r) => r.real).length).toBe(8);
        expect(fusedMisses).toBeGreaterThan(20);
    });

    it("draws each particle on its own quad carrying its cell's words, through the program's lookups", async () => {
        const cells: number[] = [];
        for (const draw of [0.1, 0.3, 0.6, 0.9]) {
            const e = await born(head(SHEET, { mainST: MAIN_ST }), draw);
            const quads = quadsOf(e);
            expect(quads.length).toBe(1);
            const q = quads[0];
            cells.push(q.vadCell);
            const [main, dissolve] = WORK.vadCellWords(2, 2, q.vadCell, MAIN_ST, DISSOLVE_ST);
            expect(words(q, "aUV")).toEqual(main);
            expect(words(q, "aDissolveUV")).toEqual(dissolve);
            expect(q.geometry.getBuffer("aVertexPosition")).toBe(e.vad.geo.getBuffer("aVertexPosition"));
            expect(q.shader.program.vertexSrc).toContain("attribute vec2 aDissolveUV;");
            expect(q.shader.program.fragmentSrc).toContain("texture2D(uDissolveTex, vDissolveUV)");
            const u = q.shader.uniforms;
            expect([...u.uHdr]).toEqual([2, 2, 2, 0.6].map(f));
            expect(u.uBorder).toBe(0.333);
        }
        expect(cells).toEqual([0, 1, 2, 3]);
    });

    it("lays a two-cell row out by its columns, as the real paopao heads are cut", async () => {
        const row = { ...SHEET, tilesY: 1 };
        for (const [draw, cell] of [
            [0.1, 0],
            [0.9, 1],
        ]) {
            const q = quadsOf(await born(head(row), draw))[0];
            expect(q.vadCell).toBe(cell);
            const [main, dissolve] = WORK.vadCellWords(2, 1, cell, undefined, DISSOLVE_ST);
            expect(words(q, "aUV")).toEqual(main);
            expect(words(q, "aDissolveUV")).toEqual(dissolve);
            expect(main.filter((_, i) => i % 2 === 1)).toEqual([0, 0, 1, 1]);
        }
    });

    it("reads both textures at the interpolated words and keeps the vertex-alpha mask, tint and output of the plain route", () => {
        const cell = WORK.STORY_VAD_CELL.frag;
        expect(WORK.STORY_VAD_CELL.vert).toContain("vDissolveUV = aDissolveUV;");
        expect(cell).toContain("vec4 tex = texture2D(uSampler, vUV);");
        expect(cell).toContain("float m = clamp((texture2D(uDissolveTex, vDissolveUV).x - (1.0 - v.a) + v.a * uBorder) / uBorder, 0.0, 1.0);");
        expect(cell).not.toContain("uMainST");
        expect(cell).not.toContain("uDissolveST");
        for (const line of ["vec4 v = vColor * vec4(uTint, uAlpha);", "float a = clamp(tex.a * m * uHdr.a, 0.0, 1.0) * uFade;", "gl_FragColor = vec4(clamp(tex.rgb * v.rgb * uHdr.rgb, 0.0, 1.0) * (uPassOut > 0.5 ? 1.0 : a), a);"]) {
            expect(cell).toContain(line);
            expect(WORK.STORY_SHADERS.vad).toContain(line);
        }
    });

    it("moves a reused quad to a new cell's words and leaves its buffers alone while the cell holds", async () => {
        const e = await born(head(SHEET), 0.1);
        const q = quadsOf(e)[0];
        const buffer = q.geometry.getBuffer("aDissolveUV");
        const update = vi.spyOn(buffer, "update");
        e.vadCellAt(q, 3);
        expect(q.vadCell).toBe(3);
        expect(words(q, "aDissolveUV")).toEqual(WORK.vadCellWords(2, 2, 3, undefined, DISSOLVE_ST)[1]);
        expect(words(q, "aUV")).toEqual(WORK.vadCellWords(2, 2, 3, undefined, DISSOLVE_ST)[0]);
        e.vadCellAt(q, 3);
        e.vadCellAt(q, -1);
        expect(update).toHaveBeenCalledTimes(1);
    });

    it("gives a head without a sheet the whole texture's corners under both tilings per vertex, as the program does", async () => {
        const e = await born(head(null, { mainST: MAIN_ST }), 0.5);
        const q = quadsOf(e)[0];
        const [main, dissolve] = WORK.vadCellWords(1, 1, 0, MAIN_ST, DISSOLVE_ST);
        expect(words(q, "aUV")).toEqual(main);
        expect(words(q, "aDissolveUV")).toEqual(dissolve);
        const corner = (st: number[]) => [0, 0, 1, 0, 1, 1, 0, 1].map((c, i) => (i & 1 ? f(1 - f(f((1 - c) * st[1]) + st[3])) : f(f(c * st[0]) + st[2])));
        expect([main, dissolve]).toEqual([corner(MAIN_ST), corner(DISSOLVE_ST)]);
        expect(q.vadCell).toBeUndefined();
        expect(q.geometry.getBuffer("aVertexPosition")).toBe(e.vad.geo.getBuffer("aVertexPosition"));
        expect(q.shader.program.fragmentSrc).toContain("texture2D(uDissolveTex, vDissolveUV)");
        const later = quadsOf(await born(head(null, { mainST: MAIN_ST }), 0.5))[0];
        expect(words(later, "aUV")).toEqual(main);
    });

    it("gives a mesh head each vertex's uv under both tilings in single precision, V stored as 1 - v", async () => {
        const uv = [0, 0, 1, 0, 1, 1, 0.3, 0.7];
        const mesh = { pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], uv, idx: [0, 1, 2, 0, 2, 3] };
        const e = await born(head(null, { mainST: MAIN_ST, renderMode: "mesh", mesh }), 0.5);
        const [main, dissolve] = WORK.vadMeshWords(uv, MAIN_ST, DISSOLVE_ST);
        expect(main).toEqual([0, f(1 - 0.25), 1, f(1 - 0.25), 1, f(1 - 0.75), f(0.3), f(1 - f(f(f(0.7) * 0.5) + 0.25))]);
        expect(dissolve[6]).toBe(f(f(f(0.3) * 2) + 0.5));
        expect(words(e, "aUV")).toEqual(main);
        expect(words(e, "aDissolveUV")).toEqual(dissolve);
        const q = quadsOf(e)[0];
        expect(q.shader.program.vertexSrc).toContain("attribute vec2 aDissolveUV;");
        expect(q.shader.program.fragmentSrc).toContain("texture2D(uDissolveTex, vDissolveUV)");
    });

    it("keeps the flipbook vertex dissolve hold for the shapes it does not draw", () => {
        expect(WORK.STORY_FEATURES).not.toContain("vertexDissolveShape");
    });
});
