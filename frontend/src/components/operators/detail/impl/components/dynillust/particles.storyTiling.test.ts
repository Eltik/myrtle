import { describe, expect, it, vi } from "vitest";
import FIXTURE from "./particles.storyTiling.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type EngineQuad = { st: number[]; corners: { pos: number[]; uv: number[] }[] };
type Row = { st: number[]; tiles: [number, number]; cell: number; stretched: boolean; real: boolean; words: number[]; points?: number[][] };
type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

const f = Math.fround;
const rows = FIXTURE.rows as unknown as Row[];
const wordsOf = (r: Row, st = r.st): number[] => WORK.storyCellST(r.tiles[0], r.tiles[1], r.cell, st, r.stretched);

/** The cell's corners in the same corner order, unscaled and bottom-up, read back from the unit-ST words. */
const cellCorners = (r: Row): number[][] => {
    const w = WORK.storyCellST(r.tiles[0], r.tiles[1], r.cell, [1, 1, 0, 0], r.stretched);
    return [0, 1, 2, 3].map((k) => [w[k * 2], f(1 - w[k * 2 + 1])]);
};

/** Other ways to form the texcoord: one rounding for `x * y + z`, or the stored `1 - v` scaled with `1 - oy - sy` added. */
const fused = (r: Row): number[] => cellCorners(r).flatMap(([u, v]) => [f(u * r.st[0] + r.st[2]), f(1 - f(v * r.st[1] + r.st[3]))]);
const flipFirst = (r: Row): number[] => cellCorners(r).flatMap(([u, v]) => [f(f(u * r.st[0]) + r.st[2]), f(f(f(1 - v) * r.st[1]) + f(1 - r.st[3] - r.st[1]))]);

/** One f64 unit up (`k` > 0) or down from `x`. */
function nudge(x: number, k: number): number {
    if (x === 0) return k > 0 ? Number.MIN_VALUE * k : -Number.MIN_VALUE * -k;
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, x);
    view.setBigInt64(0, view.getBigInt64(0) + BigInt(Math.sign(x) * k));
    return view.getFloat64(0);
}

describe("a story head's corner texcoords under its main tiling", () => {
    it("every corner word is the plain program's single-precision uv x scale + offset, stored as 1 - v, on billboards and stretched quads, with and without a sheet cell", () => {
        expect(rows.length).toBe(1716);
        expect(rows.filter((r) => r.real).length).toBe(312);
        for (const r of rows) expect(wordsOf(r), JSON.stringify([r.st, r.tiles, r.cell, r.stretched])).toEqual(r.words);
    });

    it("rounding x * y + z once, or scaling the flipped v and adding 1 - oy - sy, misses some rows", () => {
        expect(rows.filter((r) => fused(r).some((w, i) => w !== r.words[i])).length).toBeGreaterThan(100);
        expect(rows.filter((r) => flipFirst(r).some((w, i) => w !== r.words[i])).length).toBeGreaterThan(100);
    });

    it("interpolating the words across the quad reads the program's u exactly and its row within the 1 - v storage rounding", () => {
        let n = 0;
        for (const r of rows) {
            const w = wordsOf(r);
            for (const [s, t, u, v] of r.points ?? []) {
                const at = (i: number) => f(f(w[i] + f(s * f(w[2 + i] - w[i]))) + f(t * f(w[6 + i] - w[i])));
                expect(at(0)).toBe(u);
                expect(Math.abs(1 - v - at(1))).toBeLessThanOrEqual(2 ** -23 * Math.max(1, Math.abs(1 - v)));
                n++;
            }
        }
        expect(n).toBe(1320);
    });

    it("a stretched quad lays U along its length: its words are the billboard's turned a quarter, the texture the exporter turned shows", () => {
        for (const r of rows.filter((x) => x.stretched)) {
            const b = WORK.storyCellST(r.tiles[0], r.tiles[1], r.cell, r.st, false);
            expect(wordsOf(r)).toEqual([b[2], b[3], b[4], b[5], b[6], b[7], b[0], b[1]]);
        }
    });

    it("a stretched quad's words are the engine's corner uvs under the vertex line: U = 0 at the head, V = 1 on the side of the view-space cross product", () => {
        const quads = FIXTURE.engineQuads as unknown as EngineQuad[];
        expect(quads.length).toBe(1);
        for (const q of quads) {
            const [sx, sy, ox, oy] = q.st.map(f);
            const stored = q.corners.map((c) => [f(f(c.uv[0] * sx) + ox), f(1 - f(f(c.uv[1] * sy) + oy))]);
            const ys = q.corners.map((c) => c.pos[1]);
            const xs = q.corners.map((c) => c.pos[0]);
            const at = (x: number, y: number) => q.corners.findIndex((c) => c.pos[0] === x && c.pos[1] === y);
            const [head, tail, side, other] = [Math.max(...ys), Math.min(...ys), Math.max(...xs), Math.min(...xs)];
            const order = [at(side, tail), at(other, tail), at(other, head), at(side, head)];
            expect(order.every((k) => k >= 0)).toBe(true);
            expect(WORK.storyCellST(1, 1, 0, q.st, true)).toEqual(order.flatMap((k) => stored[k]));
        }
    });

    it("a tiling read back a few f64 units off its single gives the same words, and every boundary single survives its JSON round trip", () => {
        for (const r of rows.filter((x) => x.real)) {
            for (const k of [-4, -1, 1, 4]) {
                const off = r.st.map((x) => (x === 0 ? x : nudge(x, k)));
                expect(wordsOf(r, off)).toEqual(r.words);
            }
        }
        const bits = (b: number) => new Float32Array(new Uint32Array([b]).buffer)[0];
        const singles = [0, -0, bits(1), bits(2 ** 23 - 1), bits(2 ** 23), f(0.1), f(0.2), f(1 / 3), f(0.01), f(1 - 2 ** -24), 1, f(1 + 2 ** -23), f(1.382353), 16777215, bits(2139095039), -bits(2139095039)];
        for (let b = 0; b < 2139095040; b += 65537 * 64) singles.push(bits(b), -bits(b));
        for (const x of singles) {
            const back = JSON.parse(Object.is(x, -0) ? "-0.0" : JSON.stringify(x)) as number;
            expect(Object.is(back, x), String(x)).toBe(true);
            for (const k of [-4, -1, 1, 4]) expect(Object.is(f(nudge(x, k)), x === 0 ? f(nudge(x, k)) : x), `${x} ${k}`).toBe(true);
        }
    });

    it("pins the program's order of operations in the runtime's source", () => {
        const src = WORK.storyCellST.toString();
        expect(src).toContain("f(f(x * sx) + ox)");
        expect(src).toContain("f(1 - f(f(y * sy) + oy))");
        expect(src).toContain("st.map(f)");
    });
});

const head = (extra: Sys): Sys => ({
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 2,
    looping: true,
    maxParticles: 4,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: 0.6 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});

async function born(sys: Sys): Promise<AnyE> {
    const data = { textureCount: 1, textures: ["t.png"], textureWrap: [0], textureSampler: [[1, 0, 0]], skeletonScale: 0.01, systems: [sys] };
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

describe("which heads take the corner texcoords", () => {
    const st = [1, 0.5, 0, 0.5];
    const stretched = { renderMode: "stretch", stretchHead: true, stretch: { lengthScale: 2, velocityScale: 0, cameraVelocityScale: 0, unit: 100 } };
    const uvs = (t: AnyE): number[] => [...t._uvs.uvsFloat32];

    it("a story stretched head marked exactST samples its whole texture at the program's words on a unit quad, cell by cell under a sheet", async () => {
        const e = await born(head({ storyExact: true, exactST: true, mainST: st, ...stretched }));
        expect(uvs(e.texture)).toEqual(WORK.storyCellST(1, 1, 0, st, true));
        expect([e.texture.orig.width, e.texture.orig.height, e.spriteW, e.spriteH]).toEqual([1, 1, 1, 1]);
        expect([e.texture.frame.width, e.texture.frame.height]).toEqual([4, 4]);
        expect(uvs(e.pool[0].sprite.texture)).toEqual(WORK.storyCellST(1, 1, 0, st, true));
        e.texture.baseTexture.update();
        expect(uvs(e.texture)).toEqual(WORK.storyCellST(1, 1, 0, st, true));
        const sheet = await born(head({ storyExact: true, exactST: true, mainST: st, sheet: { tilesX: 1, tilesY: 4 }, ...stretched }));
        expect(sheet.frames.map(uvs)).toEqual([0, 1, 2, 3].map((k) => WORK.storyCellST(1, 4, k, st, true)));
        expect([sheet.spriteW, sheet.spriteH]).toEqual([1, 1]);
    });

    it("a story billboard marked exactST takes the billboard's words, also off the texture", async () => {
        const off = [-1, 1, 0, 0];
        const e = await born(head({ storyExact: true, exactST: true, mainST: off }));
        expect(uvs(e.texture)).toEqual([0, 0, -1, 0, -1, 1, 0, 1]);
        expect(uvs(e.texture)).toEqual(WORK.storyCellST(1, 1, 0, off, false));
        const quarter = [0.5, 0.5, 0, 0];
        const sheet = await born(head({ storyExact: true, exactST: true, mainST: quarter, sheet: { tilesX: 2, tilesY: 2 } }));
        expect(sheet.frames.map(uvs)).toEqual([0, 1, 2, 3].map((k) => WORK.storyCellST(2, 2, k, quarter, false)));
        expect(uvs(sheet.frames[3])).toEqual([0.25, 0.75, 0.5, 0.75, 0.5, 1, 0.25, 1]);
    });

    it("an operator or unmarked head with the same tiling keeps the cropped frame and its own size", async () => {
        for (const sys of [head({ mainST: st, ...stretched }), head({ mainST: st }), head({ storyExact: true, mainST: st, ...stretched })]) {
            const e = await born(sys);
            expect([e.texture.frame.x, e.texture.frame.y, e.texture.frame.width, e.texture.frame.height]).toEqual([0, 0, 4, 2]);
            expect(e.texture.orig).toBe(e.texture.frame);
            expect(e.spriteW).toBe(4);
        }
    });
});
