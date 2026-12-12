import { describe, expect, it } from "vitest";
import { type AtlasRegion, clipConvex, meshUVs, parseAtlas, skeletonUnit, triangulate, vertexColor32 } from "./uiSkeleton";

const ATLAS =
    "\npage.png\nsize: 200,100\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nflat\n  rotate: false\n  xy: 10, 20\n  size: 40, 30\n  orig: 40, 30\n  offset: 0, 0\n  index: -1\nturned\n  rotate: true\n  xy: 100, 0\n  size: 40, 30\n  orig: 44, 34\n  offset: 1, 2\n  index: -1\nhalf\n  rotate: 180\n  xy: 0, 50\n  size: 20, 10\n  orig: 20, 10\n  offset: 0, 0\n  index: -1\nthree\n  rotate: 270\n  xy: 50, 50\n  size: 20, 10\n  orig: 20, 10\n  offset: 0, 0\n  index: -1\n";

function polyArea(p: readonly number[], stride: number): number {
    let s = 0;
    const n = p.length / stride;
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        s += p[i * stride] * p[j * stride + 1] - p[j * stride] * p[i * stride + 1];
    }
    return Math.abs(s) / 2;
}

describe("parseAtlas", () => {
    const atlas = parseAtlas(ATLAS);
    const r = (n: string) => atlas?.regions.get(n) as AtlasRegion;

    it("reads the page and each region's UV box over the declared page size", () => {
        expect(atlas?.page).toBe("page.png");
        expect(atlas?.size).toEqual([200, 100]);
        expect(r("flat")).toMatchObject({ u: 0.05, v: 0.2, u2: 0.25, v2: 0.5, rotate: false, degrees: 0, width: 40, height: 30 });
    });

    it("swaps the UV span only for a quarter turn, as Atlas.Load does", () => {
        expect(r("turned")).toMatchObject({ u: 0.5, v: 0, u2: 0.65, v2: 0.4, rotate: true, degrees: 90, originalWidth: 44, originalHeight: 34, offsetX: 1, offsetY: 2 });
        expect(r("half")).toMatchObject({ rotate: false, degrees: 180, u2: 0.1, v2: 0.6 });
        expect(r("three")).toMatchObject({ rotate: false, degrees: 270, u2: 0.35, v2: 0.6 });
    });

    it("refuses two pages and a turn that is not a quarter", () => {
        expect(parseAtlas(`${ATLAS}\nother.png\nsize: 4,4\nformat: RGBA8888\n`)).toBeNull();
        expect(parseAtlas(ATLAS.replace("rotate: 180", "rotate: 45"))).toBeNull();
    });
});

describe("meshUVs", () => {
    const atlas = parseAtlas(ATLAS);
    const corners = [0, 0, 1, 0, 0, 1, 1, 1];
    const uv = (n: string) => Array.from(meshUVs(atlas?.regions.get(n) as AtlasRegion, corners)).map((v) => Math.round(v * 1e4) / 1e4);

    it("spreads an unturned region over its box", () => {
        expect(uv("flat")).toEqual([0.05, 0.2, 0.25, 0.2, 0.05, 0.5, 0.25, 0.5]);
    });

    it("turns the region's u along the page's v for 90 degrees and restores the stripped margin", () => {
        const [u00, v00, u10, v10] = uv("turned");
        expect(u10).toBe(u00);
        expect(v10).toBeLessThan(v00);
        expect(v00 - v10).toBeCloseTo(44 / 100, 4);
        expect([u00, v00]).toEqual([0.49, 0.41]);
    });

    it("mirrors both axes for 180 and turns the other way for 270", () => {
        expect(uv("half")).toEqual([0.1, 0.6, 0, 0.6, 0.1, 0.5, 0, 0.5]);
        const t = uv("three");
        expect([t[0], t[1]]).toEqual([0.3, 0.5]);
        expect([t[2], t[3]]).toEqual([0.3, 0.7]);
        expect([t[4], t[5]]).toEqual([0.25, 0.5]);
    });

    it("restores a stripped margin with offsetX and offsetY on their own axes at every turn (UpdateUVs)", () => {
        const region = (name: string, rotate: string, xy: string, size: string, orig: string) => `${name}\n  rotate: ${rotate}\n  xy: ${xy}\n  size: ${size}\n  orig: ${orig}\n  offset: 3, 1\n  index: -1\n`;
        const stripped = parseAtlas(
            `\npage.png\nsize: 200,100\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n${region("r0", "false", "10, 20", "40, 30", "46, 34")}${region("r90", "true", "100, 0", "40, 30", "44, 34")}${region("r180", "180", "0, 50", "20, 10", "26, 14")}${region("r270", "270", "50, 50", "20, 10", "26, 14")}`,
        );
        const at = (n: string) => Array.from(meshUVs(stripped?.regions.get(n) as AtlasRegion, corners)).map((v) => Math.round(v * 1e4) / 1e4);
        expect(at("r0")).toEqual([0.035, 0.17, 0.265, 0.17, 0.035, 0.51, 0.265, 0.51]);
        expect(at("r90")).toEqual([0.485, 0.43, 0.485, -0.01, 0.655, 0.43, 0.655, -0.01]);
        expect(at("r180")).toEqual([0.115, 0.63, -0.015, 0.63, 0.115, 0.49, -0.015, 0.49]);
        expect(at("r270")).toEqual([0.315, 0.47, 0.315, 0.73, 0.245, 0.47, 0.245, 0.73]);
    });
});

describe("vertexColor32", () => {
    it("truncates the alpha byte first and premultiplies RGB by it", () => {
        expect(vertexColor32([1, 1, 1, 1], [1, 0.5, 1, 0.5], [1, 1, 1, 0.999], true, false)).toEqual([127, 63, 127, 127]);
    });

    it("sends alpha 0 for an additive slot under PMA vertex colours, keeping its RGB", () => {
        expect(vertexColor32([1, 1, 1, 1], [1, 1, 1, 1], [1, 1, 1, 1], true, true)).toEqual([255, 255, 255, 0]);
    });

    it("leaves RGB straight without PMA vertex colours", () => {
        expect(vertexColor32([1, 1, 1, 1], [0.5, 0.5, 0.5, 0.5], [1, 1, 1, 1], false, true)).toEqual([127, 127, 127, 127]);
    });
});

describe("skeletonUnit", () => {
    it("takes skeleton units to canvas units through the data scale and the reference pixels per unit", () => {
        expect(skeletonUnit(0.01)).toBeCloseTo(1, 12);
        expect(skeletonUnit(0.02, 50)).toBeCloseTo(1, 12);
    });
});

describe("clipping", () => {
    const concave = [0, 0, 4, 0, 4, 4, 2, 2, 0, 4];

    it("ear-clips a concave polygon into counter-clockwise triangles of the same area", () => {
        const tris = triangulate([...concave].reverse().flatMap((_, i, a) => (i % 2 === 0 ? [a[i + 1], a[i]] : [])));
        expect(tris).toHaveLength(3);
        for (const t of tris) expect((t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0])).toBeGreaterThan(0);
        expect(tris.reduce((s, t) => s + polyArea(t, 2), 0)).toBeCloseTo(polyArea(concave, 2), 9);
    });

    it("never cuts an ear at a reflex vertex: every triangle lies inside the polygon", () => {
        const notch = [2, 2, 0, 4, 0, 0, 4, 0, 4, 4];
        for (const t of triangulate(notch)) {
            const [cx, cy] = [(t[0] + t[2] + t[4]) / 3, (t[1] + t[3] + t[5]) / 3];
            expect(cy).toBeLessThan(2 + Math.abs(cx - 2));
        }
    });

    it("cuts a triangle by a convex piece and interpolates its UVs", () => {
        const tri = [0, 0, 0, 0, 4, 0, 1, 0, 0, 4, 0, 1];
        const out = clipConvex(tri, [0, 0, 3, 0, 3, 3, 0, 3]);
        expect(polyArea(out, 4)).toBeCloseTo(7, 9);
        for (let i = 0; i < out.length; i += 4) {
            expect(out[i + 2]).toBeCloseTo(out[i] / 4, 9);
            expect(out[i + 3]).toBeCloseTo(out[i + 1] / 4, 9);
        }
        expect(clipConvex(tri, [5, 5, 6, 5, 6, 6])).toEqual([]);
    });

    it("keeps the part of a mesh inside a concave clip polygon, whatever its winding", () => {
        const tri = [0, 0, 0, 0, 4, 0, 0, 0, 4, 4, 0, 0, 0, 4, 0, 0];
        const area = (poly: number[]) => triangulate(poly).reduce((s, piece) => s + polyArea(clipConvex(tri.slice(0, 12), piece), 4) + polyArea(clipConvex([0, 0, 0, 0, 4, 4, 0, 0, 0, 4, 0, 0], piece), 4), 0);
        expect(area(concave)).toBeCloseTo(polyArea(concave, 2), 9);
    });
});
