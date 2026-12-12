import { describe, expect, it } from "vitest";
import { apply, layoutUi, poseAt, trs, type UiClip, type UiDoc, type UiNode } from "./uiPrefab";

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [100, 50], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

function doc(nodes: UiNode[], clips: UiClip[] = []): UiDoc {
    return { version: 1, name: "t", reference: [1280, 720], textures: [], nodes, clips, entries: [], unhonoured: {} };
}

const ROOT = { x: -640, y: -360, w: 1280, h: 720 };
const round = (v: number[]) => v.map((x) => Math.round(x * 1e6) / 1e6);

describe("trs", () => {
    it("is Unity's TRS: a quarter turn about z takes x to y, and the quaternion is normalized first", () => {
        const m = trs([0, 0, Math.SQRT1_2 * 2, Math.SQRT1_2 * 2], [2, 3, 1], [5, 6, 7]);
        expect(round(m)).toEqual([0, -3, 0, 5, 2, 0, 0, 6, 0, 0, 1, 7]);
    });
});

describe("poseAt", () => {
    it("seeds a skeleton node's colour and enable from its SkeletonGraphic for clips to write", () => {
        const skeleton = { color: [1, 0.5, 1, 1], enabled: false } as unknown as UiNode["skeleton"];
        const clip: UiClip = { name: "c", length: 1, wrap: 1, tracks: [{ node: 0, prop: "color.a", keys: [[0, 0.25, 0, 0]] }] };
        const d = doc([node("spine", null, { skeleton })], [clip]);
        expect(poseAt(d, null, 0)[0]).toMatchObject({ color: [1, 0.5, 1, 1], enabled: false });
        expect(poseAt(d, clip, 0)[0].color).toEqual([1, 0.5, 1, 0.25]);
    });
});

describe("layoutUi under the orthographic camera", () => {
    it("projects a node turned about y: its width foreshortens by the cosine, its height stays", () => {
        const a = Math.PI / 3;
        const d = doc([node("root", null, { sizeDelta: [0, 0], anchorMin: [0, 0], anchorMax: [1, 1] }), node("card", 0, { rot: [0, Math.sin(a / 2), 0, Math.cos(a / 2)] })]);
        const p = layoutUi(d, poseAt(d, null, 0), ROOT)[1];
        expect(round([...apply(p.world, 50, 25)])).toEqual(round([50 * Math.cos(a), 25]));
    });

    it("lets a child's depth show through a tilted parent", () => {
        const d = doc([node("root", null), node("tilt", 0, { rot: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }), node("deep", 1, { z: 10 })]);
        const p = layoutUi(d, poseAt(d, null, 0), ROOT)[2];
        expect(round([...apply(p.world, 0, 0)])).toEqual([10, 0]);
    });

    it("leaves a node where its anchored position puts it when a clip writes m_LocalPosition.x, and takes the clip's z", () => {
        const clip: UiClip = {
            name: "c",
            length: 1,
            wrap: 1,
            tracks: [
                { node: 1, prop: "localPosition.x", keys: [[0, 30, 0, 0]] },
                { node: 1, prop: "localPosition.z", keys: [[0, 99, 0, 0]] },
            ],
        };
        const d = doc([node("root", null), node("moved", 0, { anchoredPosition: [5, 7] })], [clip]);
        const p = layoutUi(d, poseAt(d, clip, 0), ROOT)[1];
        expect(round([...apply(p.world, 0, 0)])).toEqual([5, 7]);
        expect(p.world3[11]).toBe(99);
        const flat = { ...clip, tracks: clip.tracks.slice(0, 1) };
        expect(layoutUi(d, poseAt(d, flat, 0), ROOT)[1].world3[11]).toBe(0);
    });
});
