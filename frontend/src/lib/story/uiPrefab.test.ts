import { describe, expect, it } from "vitest";
import { apply, ClipPlayer, graphicQuads, imageQuad, type Key, layoutUi, poseAt, sampleHermite, slicedQuads, type UiDoc, type UiNode, type UiSprite } from "./uiPrefab";

function node(name: string, parent: number | null, o: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...o };
}

function doc(nodes: UiNode[], tracks: UiDoc["clips"][number]["tracks"] = []): UiDoc {
    return { version: 1, name: nodes[0].name, reference: [1280, 720], textures: [], nodes, clips: [{ name: "c", length: 1.75, wrap: 0, tracks }], entries: [0], unhonoured: {} };
}

const CANVAS = { x: -640, y: -360, w: 1280, h: 720 };

function corners(d: UiDoc, t: number | null, i: number): number[] {
    const placed = layoutUi(d, poseAt(d, t === null ? null : d.clips[0], t ?? 0), CANVAS);
    const p = placed[i];
    const [x0, y0] = apply(p.world, p.rect.x, p.rect.y);
    const [x1, y1] = apply(p.world, p.rect.x + p.rect.w, p.rect.y + p.rect.h);
    return [x0, y0, x1, y1].map((v) => Math.round(v * 1000) / 1000);
}

// act49side_02: root and container 1280x720, `shake` 100x100 at scale 1.1, `pice_bg_01` 1280x720 in it.
const ACT49 = doc(
    [
        node("act49side_02", null, { sizeDelta: [1280, 720], clip: { padding: [0, 0, 0, 0], softness: [0, 0] } }),
        node("container_show", 0, { sizeDelta: [1280, 720], alpha: 1 }),
        node("black", 1, { sizeDelta: [1280, 720] }),
        node("shake", 1, { sizeDelta: [100, 100], scale: [1.1, 1.1, 1.1] }),
        node("pice_bg_01", 3, { sizeDelta: [1280, 720] }),
        node("ui_partiacl_dust_01", 3, { anchorMin: [0, 0], anchorMax: [1, 1], sizeDelta: [1180, 620], scale: [0.9, 0.9, 0.9], alpha: 1 }),
    ],
    [
        {
            node: 3,
            prop: "anchoredPosition.x",
            keys: [
                [0.25, -9, 0, 0],
                [0.267, -2, 0, 0],
            ],
        },
        {
            node: 5,
            prop: "alpha",
            keys: [
                [1.167, 1, 0, 0],
                [1.75, 0, 0, 0],
            ],
        },
        { node: 1, prop: "active", keys: [[0, 1, null, null]] },
    ],
);

// act3mainss_02: a stretched root, `root_scale` stretched with its pivot at y 0.33, `group_main` 1280x720 centred in it.
const ACT3 = doc([node("act3mainss_02", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("root_scale", 0, { anchorMin: [0, 0], anchorMax: [1, 1], pivot: [0.5, 0.33] }), node("group_main", 1, { sizeDelta: [1280, 720] }), node("bg", 2, { sizeDelta: [1560, 960] })]);

// sticker_sami_fx_spell's root: pivot (0.077, 0.4), 453 x 118.27 at (-168.229, -184.957).
const SAMI = doc([node("sticker_sami_fx_spell", null, { pivot: [0.077, 0.4], sizeDelta: [453, 118.27], anchoredPosition: [-168.229, -184.957] })]);

describe("layoutUi", () => {
    it.each([
        ["act49side_02 root", ACT49, null, 0, [-640, -360, 640, 360]],
        ["act49side_02 pice_bg_01 at rest, shake x 1.1", ACT49, null, 4, [-704, -396, 704, 396]],
        ["act49side_02 pice_bg_01 on the shake key at 0.25 s", ACT49, 0.25, 4, [-713, -396, 695, 396]],
        ["act49side_02 dust stretched in shake, then scaled 0.9 and 1.1", ACT49, null, 5, [-633.6, -356.4, 633.6, 356.4]],
        ["act3mainss_02 root stretched over the canvas", ACT3, null, 0, [-640, -360, 640, 360]],
        ["act3mainss_02 root_scale keeps the canvas rect about its low pivot", ACT3, null, 1, [-640, -360, 640, 360]],
        ["act3mainss_02 group_main centred", ACT3, null, 2, [-640, -360, 640, 360]],
        ["act3mainss_02 bg 1560 x 960", ACT3, null, 3, [-780, -480, 780, 480]],
        ["sticker_sami root about its pivot", SAMI, null, 0, [-203.11, -232.265, 249.89, -113.995]],
    ] as const)("%s", (_label, d, t, i, want) => {
        expect(corners(d, t, i)).toEqual(want);
    });

    it("CanvasGroup alphas multiply down, an inactive parent hides its subtree, RectMask2D clips in root space", () => {
        const placed = layoutUi(ACT49, poseAt(ACT49, ACT49.clips[0], 1.4585), CANVAS);
        expect(placed[5].alpha).toBeCloseTo(0.5, 3);
        expect(placed[4].clip).toEqual([-640, -360, 640, 360]);
        const off = poseAt(ACT49, null, 0);
        off[3].active = false;
        expect(layoutUi(ACT49, off, CANVAS)[4].visible).toBe(false);
    });

    it("a turn about Z rotates the child about its pivot", () => {
        const d = doc([node("r", null, { sizeDelta: [100, 100] }), node("c", 0, { sizeDelta: [20, 10], anchoredPosition: [30, 0], rot: [0, 0, Math.SQRT1_2, Math.SQRT1_2] })]);
        const p = layoutUi(d, poseAt(d, null, 0), CANVAS)[1];
        const [x, y] = apply(p.world, 10, 0);
        expect([x, y].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([30, 10]);
    });
});

describe("rest pivots under a UIParticle", () => {
    it("are the same numbers the exporter seats particle systems at (its rest-position test, mirrored)", () => {
        const d = doc([
            node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }),
            node("group_fire", 0, { sizeDelta: [30, 30], anchoredPosition: [29.2, 228.7] }),
            node("fire_flame", 1, { anchorMin: [1, 1], anchorMax: [1, 1], sizeDelta: [0.1, 0.1], anchoredPosition: [2.9, -9] }),
            node("corner", 0, { anchorMin: [0, 0], anchorMax: [0, 0], anchoredPosition: [10, 20] }),
        ]);
        const placed = layoutUi(d, poseAt(d, null, 0), { x: -640, y: -360, w: 1280, h: 720 });
        const local = placed.map((p, i) => {
            const up = d.nodes[i].parent;
            return up === null ? [p.world[4], p.world[5]] : [p.world[4] - placed[up].world[4], p.world[5] - placed[up].world[5]];
        });
        const want = [
            [0, 0],
            [29.2, 228.7],
            [17.9, 6],
            [-630, -340],
        ];
        local.forEach((l, i) => {
            expect(l[0]).toBeCloseTo(want[i][0], 4);
            expect(l[1]).toBeCloseTo(want[i][1], 4);
        });
    });
});

describe("sampleHermite", () => {
    const keys: Key[] = [
        [0, 0, 0, 0],
        [1, 1, 0, 0],
        [2, 5, null, null],
        [3, 7, 0, 0],
    ];
    it.each([
        [-1, 0],
        [0, 0],
        [0.5, 0.5],
        [1, 1],
        [1.5, 1],
        [2.5, 5],
        [3, 7],
        [9, 7],
    ])("t %d -> %d", (t, v) => {
        expect(sampleHermite(keys, t)).toBeCloseTo(v, 6);
    });

    it("uses the key slopes", () => {
        expect(
            sampleHermite(
                [
                    [0, 0, 0, 2],
                    [1, 1, 2, 0],
                ],
                0.5,
            ),
        ).toBeCloseTo(0.5 + (0.125 - 0.5 + 0.5) * 2 - 0.125 * 2, 6);
    });
});

describe("imageQuad", () => {
    it("shrinks the rect by the sprite's trimmed padding", () => {
        const sprite = { tex: 0, uv: [0, 0, 1, 1] as [number, number, number, number], size: [100, 50] as [number, number], padding: [0.1, 0.2, 0, 0.4] as [number, number, number, number], border: [0, 0, 0, 0] as [number, number, number, number], ppu: 100 };
        expect(imageQuad({ x: -50, y: -25, w: 100, h: 50 }, sprite)).toEqual([-40, -15, 50, 5]);
        expect(imageQuad({ x: 0, y: 0, w: 10, h: 10 }, null)).toEqual([0, 0, 10, 10]);
    });
});

describe("clip transforms", () => {
    it("rotation tracks turn the node by 2 atan2(z, w) of the sampled quaternion", () => {
        const half = Math.sin(Math.PI / 4);
        const d = doc(
            [node("root", null, { sizeDelta: [1280, 720] }), node("hand", 0, { sizeDelta: [100, 20] })],
            [
                {
                    node: 1,
                    prop: "rot.z",
                    keys: [
                        [0, 0, 0, 0],
                        [1, half, 0, 0],
                    ],
                },
                {
                    node: 1,
                    prop: "rot.w",
                    keys: [
                        [0, 1, 0, 0],
                        [1, half, 0, 0],
                    ],
                },
            ],
        );
        expect(corners(d, 0, 1)).toEqual([-50, -10, 50, 10]);
        expect(corners(d, 1, 1)).toEqual([10, -50, -10, 50]);
    });

    it("autoplay clips loop on their own clock under the entry clip", () => {
        const d: UiDoc = {
            ...doc([node("root", null, { sizeDelta: [1280, 720] }), node("cloud", 0, { sizeDelta: [10, 10] })]),
            clips: [
                { name: "entry", length: 1, wrap: 0, tracks: [] },
                {
                    name: "loop",
                    length: 2,
                    wrap: 2,
                    tracks: [
                        {
                            node: 1,
                            prop: "anchoredPosition.x",
                            keys: [
                                [0, 0, 10, 10],
                                [2, 20, 10, 10],
                            ],
                        },
                    ],
                },
            ],
            autoplay: [{ node: 1, clip: 1 }],
        };
        const cloud = new ClipPlayer(d.clips[1]);
        cloud.frame(0);
        cloud.frame(3);
        expect(poseAt(d, d.clips[0], 0.5, [cloud])[1].anchoredPosition[0]).toBe(10);
        expect(poseAt(d, d.clips[0], 0.5)[1].anchoredPosition[0]).toBe(0);
    });

    it("an omitted node hides with its subtree", () => {
        const d = doc([node("root", null), node("tilted", 0, { omit: true }), node("child", 1)]);
        expect(layoutUi(d, poseAt(d, null, 0), CANVAS).map((p) => p.visible)).toEqual([true, false, false]);
    });
});

describe("slicedQuads", () => {
    // `darken` (act3mainss_01): a 483x344 sprite with borders 223/156/225/156 at 100 pixels per unit.
    const darken: UiSprite = { tex: 0, uv: [0, 0, 1, 1], inner: [223 / 483, 156 / 344, 258 / 483, 188 / 344], size: [483, 344], padding: [0, 0, 0, 0], border: [223, 156, 225, 156], ppu: 100 };

    it("keeps the borders at sprite pixels and stretches the centre", () => {
        const q = slicedQuads({ x: -640, y: -360, w: 1280, h: 720 }, darken, 1, true);
        expect(q).toHaveLength(9);
        expect(q[0]).toEqual({ pos: [-640, -360, -417, -204], uv: [0, 0, 223 / 483, 156 / 344] });
        expect(q[4].pos).toEqual([-417, -204, 415, 204]);
        expect(q[8].uv).toEqual([258 / 483, 188 / 344, 1, 1]);
    });

    it("scales overflowing borders down to the rect and drops the centre without fillCenter", () => {
        const q = slicedQuads({ x: 0, y: 0, w: 224, h: 624 }, darken, 1, false);
        expect(q).toHaveLength(8);
        expect(q[0].pos).toEqual([0, 0, 111.5, 156]);
        expect(q[3].pos[0]).toBe(111.5);
    });

    it("a sliced Image without borders is a simple quad", () => {
        const g = { kind: "image" as const, enabled: true, color: [1, 1, 1, 1] as [number, number, number, number], maskable: true, type: 1, sprite: { ...darken, border: [0, 0, 0, 0] as [number, number, number, number] }, material: null };
        expect(graphicQuads(g, { x: 0, y: 0, w: 10, h: 10 })).toEqual([{ pos: [0, 0, 10, 10], uv: [0, 0, 1, 1] }]);
    });
});
