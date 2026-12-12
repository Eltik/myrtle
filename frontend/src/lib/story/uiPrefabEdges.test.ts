import { describe, expect, it } from "vitest";
import { apply, ClipPlayer, graphicQuads, imageQuad, type Key, layoutUi, poseAt, sampleHermite, slicedQuads, type UiDoc, type UiGraphic, type UiNode, type UiSprite } from "./uiPrefab";

function node(name: string, parent: number | null, o: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...o };
}

function doc(nodes: UiNode[]): UiDoc {
    return { version: 1, name: nodes[0].name, reference: [1280, 720], textures: [], nodes, clips: [], entries: [], unhonoured: {} };
}

const CANVAS = { x: -640, y: -360, w: 1280, h: 720 };
const k = (t: number, v: number, i: number | null = 0, o: number | null = 0): Key => [t, v, i, o];
const graphic = (o: Partial<UiGraphic> = {}): UiGraphic => ({ kind: "image", enabled: true, color: [0, 0, 0, 0], maskable: true, material: null, ...o });

describe("sampleHermite edges", () => {
    it("an empty curve is 0; three keys pick the segment holding t", () => {
        expect(sampleHermite([], 0.3)).toBe(0);
        const keys = [k(0, 0), k(1, 10), k(2, 30)];
        expect(sampleHermite(keys, 0.5)).toBe(5);
        expect(sampleHermite(keys, 1)).toBe(10);
        expect(sampleHermite(keys, 1.5)).toBe(20);
    });

    it("of two keys at one time the later starts the segment; a sliver of a segment is read as 1e-4 wide", () => {
        expect(sampleHermite([k(0, 1), k(1, 4), k(1, 9), k(2, 9)], 1)).toBe(9);
        expect(sampleHermite([k(0, 1), k(1e-13, 7), k(1, 7)], 5e-14)).toBe(1);
    });
});

describe("poseAt edges", () => {
    const d0 = doc([node("r", null, { graphic: graphic() })]);
    const at = (prop: string, v: number) => poseAt(d0, { name: "c", length: 1, wrap: 0, tracks: [{ node: 0, prop, keys: [k(0, v)] }] }, 0)[0];

    it("rest pose: a node without a graphic is enabled and has no CanvasGroup alpha; a graphic's enabled flag carries", () => {
        const p = poseAt(doc([node("r", null), node("g", 0, { graphic: graphic({ enabled: false }) })]), null, 0);
        expect(p[0].enabled).toBe(true);
        expect(p[0].alpha).toBeNull();
        expect(p[1].enabled).toBe(false);
    });

    it("tracks write the axis their name says", () => {
        expect(at("anchoredPosition.x", 3).anchoredPosition).toEqual([3, 0]);
        expect(at("anchoredPosition.y", 3).anchoredPosition).toEqual([0, 3]);
        expect(at("sizeDelta", 7).sizeDelta).toEqual([7, 0]);
        expect(at("rot.z", 0.5).rot).toEqual([0, 0, 1, 0]);
        expect(at("rot.w", 0.5).rot).toEqual([0, 0, 0, 1]);
        expect(at("localScale.z", 2).scale).toEqual([1, 1, 2]);
        const fifth = Math.fround(0.2);
        expect(at("color.r", 0.2).color).toEqual([fifth, 0, 0, 0]);
        expect(at("color.g", 0.2).color).toEqual([0, fifth, 0, 0]);
        expect(at("color.b", 0.2).color).toEqual([0, 0, fifth, 0]);
        expect(at("color.a", 0.2).color).toEqual([0, 0, 0, fifth]);
    });

    it("active and enabled switch on outside +-0.001, as the client's float-to-bool does", () => {
        expect(at("active", 0.0005).active).toBe(false);
        expect(at("active", 0.5).active).toBe(true);
        expect(at("active", -0.3).active).toBe(true);
        expect(at("enabled", 0).enabled).toBe(false);
        expect(at("enabled", 0.002).enabled).toBe(true);
        expect(at("enabled", 1.2).enabled).toBe(true);
    });

    it("two autoplaying loops each run on their own clip's length", () => {
        const d: UiDoc = {
            ...doc([node("r", null)]),
            clips: [
                { name: "a", length: 1, wrap: 2, tracks: [{ node: 0, prop: "anchoredPosition.x", keys: [k(0, 4, 4, 4), k(1, 8, 4, 4)] }] },
                { name: "b", length: 2, wrap: 2, tracks: [{ node: 0, prop: "anchoredPosition.y", keys: [k(0, 0, 1, 1), k(2, 2, 1, 1)] }] },
            ],
            autoplay: [
                { node: 0, clip: 0 },
                { node: 0, clip: 1 },
            ],
        };
        const players = d.clips.map((c) => new ClipPlayer(c));
        for (const now of [0, 3.5]) for (const p of players) p.frame(now);
        expect(poseAt(d, null, 0, players)[0].anchoredPosition).toEqual([6, 1.5]);
    });
});

describe("layoutUi edges", () => {
    it("nested rotation and scale compose parent then child, with stretched anchors per axis", () => {
        const s = Math.SQRT1_2;
        const d = doc([node("r", null, { sizeDelta: [200, 100], rot: [0, 0, s, s], scale: [2, 3, 1] }), node("c", 0, { anchorMin: [0.25, 0], anchorMax: [1, 0.5], pivot: [0, 0], anchoredPosition: [5, 7], scale: [1, 2, 1] })]);
        const c = layoutUi(d, poseAt(d, null, 0), CANVAS)[1];
        expect(c.rect).toEqual({ x: -0, y: -0, w: 150, h: 50 });
        const pts = [apply(c.world, 0, 0), apply(c.world, 150, 0), apply(c.world, 0, 50)].flat().map((v) => Math.round(v * 1000) / 1000 + 0);
        expect(pts).toEqual([129, -90, 129, 210, -171, -90]);
    });

    it("a node's RectMask2D intersects the parent's, padding inset per edge", () => {
        const d = doc([node("r", null, { sizeDelta: [400, 200], clip: { padding: [10, 20, 30, 40], softness: [0, 0] } }), node("c", 0, { sizeDelta: [100, 300], anchoredPosition: [150, 0], clip: { padding: [1, 2, 3, 4], softness: [0, 0] } })]);
        const placed = layoutUi(d, poseAt(d, null, 0), CANVAS);
        expect(placed[0].clip).toEqual([-190, -80, 170, 60]);
        expect(placed[1].clip).toEqual([101, -80, 170, 60]);
    });

    it("a node takes the nearest RectMask2D's softness, its own first", () => {
        const d = doc([node("r", null, { clip: { padding: [0, 0, 0, 0], softness: [4, 6] } }), node("a", 0), node("b", 1, { clip: { padding: [0, 0, 0, 0], softness: [2, 0] } }), node("c", 2)]);
        const placed = layoutUi(d, poseAt(d, null, 0), CANVAS);
        expect(placed.map((p) => p.clipSoft)).toEqual([
            [4, 6],
            [4, 6],
            [2, 0],
            [2, 0],
        ]);
    });

    it("ignoreParentGroups drops the inherited alpha", () => {
        const d = doc([node("r", null, { alpha: 0.5 }), node("c", 0, { alpha: 0.5, ignoreParentGroups: true }), node("e", 0, { alpha: 0.5 }), node("f", 0)]);
        const placed = layoutUi(d, poseAt(d, null, 0), CANVAS);
        expect(placed[1].alpha).toBe(0.5);
        expect(placed[2].alpha).toBe(0.25);
        expect(placed[3].alpha).toBe(0.5);
    });
});

describe("quads edges", () => {
    it("imageQuad trims each edge by its own padding fraction", () => {
        expect(imageQuad({ x: -10, y: -20, w: 100, h: 200 }, { tex: 0, uv: [0, 0, 1, 1], size: [1, 1], padding: [0.1, 0.2, 0.3, 0.4], border: [0, 0, 0, 0], ppu: 100 })).toEqual([0, 20, 60, 100]);
    });

    it("slicedQuads: trimmed padding at the sprite's ppu, inner UVs per edge", () => {
        const sp: UiSprite = { tex: 0, uv: [0.1, 0.2, 0.9, 0.8], inner: [0.2, 0.3, 0.7, 0.6], size: [100, 50], padding: [0.1, 0.2, 0.05, 0.1], border: [20, 10, 30, 5], ppu: 200 };
        const q = slicedQuads({ x: 1, y: 2, w: 100, h: 60 }, sp, 1, false);
        expect(q).toHaveLength(8);
        expect(q[0]).toEqual({ pos: [6, 7, 11, 7], uv: [0.1, 0.2, 0.2, 0.3] });
        expect(q[7]).toEqual({ pos: [86, 59.5, 98.5, 59.5], uv: [0.7, 0.6, 0.9, 0.8] });
    });

    it("slicedQuads: overflowing borders shrink in proportion on their own axis only", () => {
        const sp: UiSprite = { tex: 0, uv: [0, 0, 1, 1], size: [100, 100], padding: [0, 0, 0, 0], border: [20, 10, 30, 10], ppu: 100 };
        expect(slicedQuads({ x: 0, y: 0, w: 10, h: 60 }, sp, 1, true).map((s) => s.pos[2])).toEqual([4, 4, 4, 4, 4, 4, 10, 10, 10]);
        expect(slicedQuads({ x: 0, y: 0, w: 50, h: 60 }, sp, 1, true).map((s) => s.pos[1])).toEqual([0, 10, 50, 0, 10, 50, 0, 10, 50]);
        expect(slicedQuads({ x: 0, y: 0, w: 40, h: 60 }, sp, 1, true).map((s) => s.pos[2])).toEqual([16, 16, 16, 16, 16, 16, 40, 40, 40]);
    });

    it("graphicQuads: a RawImage takes its uvRect, a sliced Image needs a border, a plain Image takes its sprite's uv", () => {
        const rect = { x: -5, y: -10, w: 10, h: 20 };
        expect(graphicQuads(graphic({ kind: "rawImage", uvRect: [0.5, 0.25, 0.25, 0.5] }), rect)).toEqual([{ pos: [-5, -10, 5, 10], uv: [0.5, 0.25, 0.75, 0.75] }]);
        expect(graphicQuads(graphic({ kind: "rawImage" }), rect)).toEqual([{ pos: [-5, -10, 5, 10], uv: [0, 0, 1, 1] }]);
        expect(graphicQuads(graphic(), rect)).toEqual([{ pos: [-5, -10, 5, 10], uv: [0, 0, 1, 1] }]);
        const sp: UiSprite = { tex: 0, uv: [0.5, 0.5, 1, 1], size: [10, 10], padding: [0, 0, 0, 0], border: [0, 0, 0, 0], ppu: 100 };
        expect(graphicQuads(graphic({ type: 1, sprite: sp }), rect)).toEqual([{ pos: [-5, -10, 5, 10], uv: [0.5, 0.5, 1, 1] }]);
        const bordered = { ...sp, border: [1, 0, 0, 0] as [number, number, number, number] };
        expect(graphicQuads(graphic({ type: 1, sprite: bordered }), rect)).toHaveLength(9);
        expect(graphicQuads(graphic({ type: 1, sprite: bordered, fillCenter: false }), rect)).toHaveLength(8);
        expect(graphicQuads(graphic({ type: 1, sprite: bordered, ppuMultiplier: 2 }), rect)[3].pos[0]).toBe(-4.5);
        expect(graphicQuads(graphic({ type: 0, sprite: bordered }), rect)).toHaveLength(1);
    });
});
