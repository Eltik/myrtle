import { afterEach, describe, expect, it, vi } from "vitest";
import type { Affine, UiSkeleton } from "#/lib/story/uiPrefab";
import { ActiveClock, UiSkeletonDraw } from "./uiPrefabSkeleton";

vi.mock("pixi.js", () => {
    class Buffer {
        constructor(public data: Float32Array) {}
        update(d?: Float32Array) {
            if (d) this.data = d;
        }
    }
    class Geometry {
        readonly attrs = new Map<string, Buffer>();
        index: Buffer | null = null;
        addAttribute(name: string, b: Buffer) {
            this.attrs.set(name, b);
            return this;
        }
        addIndex(b: Buffer) {
            this.index = b;
            return this;
        }
        destroy() {}
    }
    class Mesh {
        visible = true;
        blendMode = 0;
        size = 0;
        constructor(
            readonly geometry: Geometry,
            readonly shader: { uniforms: Record<string, unknown> },
        ) {}
        destroy() {}
    }
    return { Buffer, Geometry, Mesh, Shader: { from: (_v: string, _f: string, uniforms: Record<string, unknown>) => ({ uniforms }) }, BLEND_MODES: { NORMAL: 0, ADD: 1 } };
});
vi.mock("pixi-spine", () => ({ settings: { yDown: true } }));

const ATLAS = "\npage.png\nsize: 200,100\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\nflat\n  rotate: false\n  xy: 0, 0\n  size: 40, 30\n  orig: 40, 30\n  offset: 0, 0\n  index: -1\n";
const CLIPPED = {
    skeleton: { spine: "3.8.99" },
    bones: [{ name: "root" }],
    slots: [
        { name: "mask", bone: "root", attachment: "mask" },
        { name: "s", bone: "root", attachment: "flat" },
        { name: "t", bone: "root", attachment: "flat" },
    ],
    skins: [{ name: "default", attachments: { mask: { mask: { type: "clipping", end: "s", vertexCount: 4, vertices: [-100, -100, 10, -100, 10, 100, -100, 100] } }, s: { flat: { x: 10, y: 5, width: 40, height: 30 } }, t: { flat: { x: 10, y: 5, width: 40, height: 30 } } } }],
    animations: {},
};
const SKELETON = {
    skeleton: { spine: "3.8.99" },
    bones: [{ name: "root" }],
    slots: [{ name: "s", bone: "root", attachment: "flat", color: "ffffff80" }],
    skins: [{ name: "default", attachments: { s: { flat: { x: 10, y: 5, width: 40, height: 30 } } } }],
    animations: {
        move: {
            bones: {
                root: {
                    translate: [
                        { time: 0, x: 0 },
                        { time: 1, x: 100 },
                    ],
                },
            },
        },
    },
};

function spec(over: Partial<UiSkeleton> = {}): UiSkeleton {
    return {
        json: "s.json",
        atlas: "s.atlas",
        page: 0,
        pageName: "page.png",
        scale: 0.01,
        animation: "move",
        loop: true,
        timeScale: 1,
        skin: "",
        flip: [false, false],
        color: [1, 1, 1, 1],
        enabled: true,
        maskable: true,
        pma: true,
        clipping: true,
        straight: true,
        canvasGroup: true,
        alphaClip: true,
        tint: [1, 1, 1, 1],
        ...over,
    };
}

const page = (w = 200, h = 100) => ({ baseTexture: { width: w, height: h } }) as never;

async function load(over: Partial<UiSkeleton> = {}, atlas = ATLAS, size?: [number, number], skeleton: object = SKELETON): Promise<UiSkeletonDraw | null> {
    vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) => ({ ok: true, text: async () => (url.endsWith(".json") ? JSON.stringify(skeleton) : atlas) })),
    );
    return UiSkeletonDraw.load(spec(over), "/base", size ? page(...size) : page(), new AbortController().signal);
}

type Geo = { attrs: Map<string, { data: Float32Array }>; index: { data: Uint32Array } };

function verts(d: UiSkeletonDraw, attr: string, w: number): number[][] {
    const g = (d.mesh as unknown as { geometry: Geo }).geometry;
    const data = g.attrs.get(attr)?.data as Float32Array;
    const out: number[][] = [];
    for (let i = 0; i < 4; i++) out.push(Array.from(data.slice(i * w, i * w + w)).map((v) => Math.round(v * 1e4) / 1e4));
    return out;
}

const SHIFT: Affine = [1, 0, 0, 1, 100, 50];
const id = (x: number, y: number): [number, number] => [x, y];

afterEach(() => vi.unstubAllGlobals());

describe("UiSkeletonDraw", () => {
    it("draws the skeleton origin at the node pivot, one canvas unit per skeleton unit at scale 0.01", async () => {
        const d = (await load()) as UiSkeletonDraw;
        d.pose(0);
        d.draw(SHIFT, id, [1, 1, 1, 1], 1, null);
        expect(verts(d, "aRoot", 2)).toEqual([
            [90, 40],
            [90, 70],
            [130, 70],
            [130, 40],
        ]);
        expect(verts(d, "aUV", 2)).toEqual([
            [0, 0.3],
            [0, 0],
            [0.2, 0],
            [0.2, 0.3],
        ]);
        expect(d.mesh.size).toBe(6);
    });

    it("scales with the data scale, mirrors with the initial flip and follows the stage-clock animation", async () => {
        const d = (await load({ scale: 0.02, flip: [true, false] })) as UiSkeletonDraw;
        d.pose(0.5);
        d.draw(SHIFT, (x, y) => [x * 2, -y], [1, 1, 1, 1], 1, null);
        expect(verts(d, "aRoot", 2)[0]).toEqual([100 - 2 * (50 - 10), 50 - 20]);
        expect(verts(d, "aVertexPosition", 2)[0]).toEqual([2 * (100 - 2 * (50 - 10)), -(50 - 20)]);
        d.pose(0.25);
        d.draw(SHIFT, id, [1, 1, 1, 1], 1, null);
        expect(verts(d, "aRoot", 2)[0][0]).toBe(100 - 2 * (25 - 10));
    });

    it("runs the animation at the component's timeScale", async () => {
        const d = (await load({ timeScale: 2 })) as UiSkeletonDraw;
        d.pose(0.25);
        d.draw(SHIFT, id, [1, 1, 1, 1], 1, null);
        expect(verts(d, "aRoot", 2)[0][0]).toBe(90 + 50);
    });

    it("cuts the slots from a clipping attachment to its end slot by the polygon, and only those", async () => {
        const geo = (d: UiSkeletonDraw) => (d.mesh as unknown as { geometry: Geo }).geometry;
        const d = (await load({}, ATLAS, undefined, CLIPPED)) as UiSkeletonDraw;
        d.pose(0);
        d.draw([1, 0, 0, 1, 0, 0], id, [1, 1, 1, 1], 1, null);
        const idx = Array.from(geo(d).index.data.slice(0, d.mesh.size));
        const xs = (from: number, to: number) => idx.slice(from, to).map((i) => geo(d).attrs.get("aRoot")?.data[2 * i] as number);
        expect(d.mesh.size).toBeGreaterThan(6);
        expect(Math.max(...xs(0, d.mesh.size - 6))).toBeCloseTo(10, 9);
        expect(Math.max(...xs(d.mesh.size - 6, d.mesh.size))).toBe(30);
        const plain = (await load({ clipping: false }, ATLAS, undefined, CLIPPED)) as UiSkeletonDraw;
        plain.pose(0);
        plain.draw([1, 0, 0, 1, 0, 0], id, [1, 1, 1, 1], 1, null);
        expect(plain.mesh.size).toBe(12);
    });

    it("colours each vertex as Color32 with the slot alpha premultiplied and the group alpha on alpha only", async () => {
        const d = (await load()) as UiSkeletonDraw;
        d.pose(0);
        d.draw(SHIFT, id, [1, 0.5, 1, 1], 0.5, null);
        const a = Math.trunc(255 * (0x80 / 255));
        expect(verts(d, "aColor", 4)[0]).toEqual([a, Math.trunc(0.5 * a), a, Math.round(a * 0.5)].map((v) => Math.round((v / 255) * 1e4) / 1e4));
    });

    it("writes the engine's alpha byte for the group alpha in single precision where double-precision rounding parts from it", async () => {
        const d = (await load()) as UiSkeletonDraw;
        d.pose(0);
        for (const [group, byte] of [
            [0.02734374813735485, 4],
            [0.0507812462747097, 7],
        ]) {
            expect(Math.round(128 * group)).toBe(byte - 1);
            d.draw(SHIFT, id, [1, 1, 1, 1], group, null);
            expect(verts(d, "aColor", 4)[0][3]).toBe(Math.round((byte / 255) * 1e4) / 1e4);
        }
    });

    it("clips per pixel under a RectMask2D only while maskable", async () => {
        const d = (await load({ maskable: false })) as UiSkeletonDraw;
        d.pose(0);
        d.draw(SHIFT, id, [1, 1, 1, 1], 1, [0, 0, 10, 10]);
        expect(d.mesh.shader.uniforms.uClipOn).toBe(0);
        const m = (await load()) as UiSkeletonDraw;
        m.pose(0);
        m.draw(SHIFT, id, [1, 1, 1, 1], 1, [0, 0, 10, 10]);
        expect(m.mesh.shader.uniforms.uClipOn).toBe(1);
        expect(m.mesh.shader.uniforms.uClip).toEqual([0, 0, 10, 10]);
    });

    it("carries the material variant into the shader", async () => {
        const d = (await load({ straight: false, canvasGroup: false, alphaClip: false, tint: [1, 0, 0, 0.5] })) as UiSkeletonDraw;
        expect(d.mesh.shader.uniforms).toMatchObject({ uStraight: 0, uCanvasGroup: 0, uAlphaClip: 0, uTint: [1, 0, 0, 0.5] });
    });

    it("is not drawn when the atlas page disagrees with the texture or names another page", async () => {
        expect(await load({}, ATLAS, [256, 100])).toBeNull();
        expect(await load({ pageName: "other.png" })).toBeNull();
        expect(await load({}, ATLAS.replace("flat\n", "other\n"))).toBeNull();
    });
});

describe("ActiveClock", () => {
    it("advances only while active and not held, and starts over when the stage clock steps back", () => {
        const c = new ActiveClock();
        c.step(true, 10, false);
        c.step(true, 11, false);
        c.step(false, 12, false);
        c.step(true, 12.5, false);
        expect(c.seconds).toBeCloseTo(1.5, 9);
        c.step(true, 13, true);
        expect(c.seconds).toBeCloseTo(1.5, 9);
        expect(c.step(true, 5, false)).toBe(true);
        expect(c.seconds).toBe(0);
    });
});
