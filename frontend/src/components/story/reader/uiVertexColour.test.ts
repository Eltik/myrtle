import { describe, expect, it } from "vitest";
import { applyWrites, canvasByte, inheritedAlpha, type NodePose, poseAt, type UiDoc, type UiNode } from "#/lib/story/uiPrefab";
import { vertexColor32 } from "#/lib/story/uiSkeleton";
import fixture from "./uiVertexColour.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { color32, color32Byte } = await import("./uiPrefabRig");

const view = new DataView(new ArrayBuffer(4));
function float(bits: number): number {
    view.setUint32(0, bits);
    return view.getFloat32(0);
}

function bitsOf(x: number): number {
    view.setFloat32(0, x);
    return view.getUint32(0);
}

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

type Group = [number, number, boolean];

/** The walk's chain (leaf first, each node's CanvasGroups in component order) as the export writes it: the first group only, an alpha only when it is enabled. */
function chainDoc(chain: readonly (readonly Group[])[]): UiDoc {
    const outer = [...chain].reverse();
    const nodes = outer.map((groups, i) => {
        const g = groups[0];
        return node(`n${i}`, i === 0 ? null : i - 1, g?.[1] ? { alpha: float(g[0]), ...(g[2] ? { ignoreParentGroups: true } : {}) } : {});
    });
    return { version: 1, name: "chain", reference: [1280, 720], textures: [], nodes, clips: [], entries: [], unhonoured: {} } as unknown as UiDoc;
}

describe("Graphic colour to the vertex Color32, as the client's Color32.op_Implicit converts it", () => {
    it("gives the engine's byte for every executed channel, ties to the even byte, in single precision, clamped below 0 and above 1 and 0 for NaN", () => {
        expect(fixture.color32.length).toBeGreaterThan(400);
        let parted = 0;
        for (const [bits, byte] of fixture.color32) {
            const c = float(bits);
            expect(color32Byte(c), `c=${c}`).toBe(byte);
            if (!Number.isNaN(c) && Math.round(Math.min(1, Math.max(0, c)) * 255) !== byte) parted++;
        }
        expect(parted).toBeGreaterThanOrEqual(129);
        expect(color32Byte(Math.fround(0.3))).toBe(76);
        expect(color32Byte(Math.fround(0.5 / 255))).toBe(0);
        expect(color32([Math.fround(0.3), 1.5, -0.25, Number.NaN])).toEqual([76 / 255, 1, 0, 0]);
    });

    it("hands back the byte of a runtime alpha that is already a byte over 255 and reads a double channel as the single the client holds", () => {
        for (let k = 0; k < 256; k++) expect(color32Byte(k / 255)).toBe(k);
        expect(Math.fround(0.001960784266702831)).toBe(0.0019607841968536377);
        expect(color32Byte(0.001960784266702831)).toBe(1);
    });
});

describe("a SkeletonGraphic's vertex colour, as spine's MeshGenerator writes it", () => {
    it("equals the engine's Color32 on every executed row: single-precision products in the client's order, truncated and wrapped to the low byte", () => {
        expect(fixture.skeleton.length).toBeGreaterThan(600);
        let wrapped = 0;
        for (const [sk, sl, at, pma, additive, bytes] of fixture.skeleton as [number[], number[], number[], boolean, boolean, number[]][]) {
            const got = vertexColor32(sk.map(float), sl.map(float), at.map(float), pma, additive);
            expect(got, JSON.stringify([sk.map(float), sl.map(float), at.map(float), pma, additive])).toEqual(bytes);
            if (float(sk[3]) * float(sl[3]) * float(at[3]) > 1.01) wrapped++;
        }
        expect(wrapped).toBeGreaterThan(0);
        expect(vertexColor32([2, 1, 1, 2], [1, 1, 1, 1], [1, 1, 1, 1], false, false)).toEqual([254, 255, 255, 254]);
    });
});

describe("a SkeletonGraphic's premultiplied RGB, which multiplies the tint by the alpha byte in single precision", () => {
    const f = Math.fround;
    const inDouble = (sk: number[], sl: number[], at: number[]) => {
        const tint = (k: number) => f(f(sk[k] * sl[k]) * at[k]);
        const a = Math.trunc(f(tint(3) * 255)) & 255;
        return [0, 1, 2].map((k) => Math.trunc(tint(k) * a) & 255);
    };
    type Row = [number[], number[], number[], boolean, boolean, number[]];
    const unpack = ([sk, sl, at, pma, additive, bytes]: Row) => ({ sk: sk.map(float), sl: sl.map(float), at: at.map(float), pma, additive, bytes });

    it("gives the engine's bytes where a double-precision product is one lower: tint 0.9736842 at alpha byte 38 is 37, not 36", () => {
        expect(fixture.pmaEngine.length).toBe(5);
        for (const row of fixture.pmaEngine as Row[]) {
            const { sk, sl, at, pma, additive, bytes } = unpack(row);
            expect(vertexColor32(sk, sl, at, pma, additive)).toEqual(bytes);
            expect(inDouble(sk, sl, at)).not.toEqual(bytes.slice(0, 3));
        }
        expect(fixture.pmaEngine[0][5]).toEqual([37, 38, 38, 38]);
    });

    it("gives the single-precision bytes on rows found where the double-precision product differs, split over skeleton, slot and attachment tints and under an additive slot", () => {
        expect(fixture.pmaSingle.length).toBeGreaterThanOrEqual(30);
        let split = 0;
        let additive = 0;
        for (const row of fixture.pmaSingle as Row[]) {
            const { sk, sl, at, pma, additive: add, bytes } = unpack(row);
            expect(vertexColor32(sk, sl, at, pma, add), JSON.stringify([sk, sl, at, add])).toEqual(bytes);
            expect(inDouble(sk, sl, at), JSON.stringify([sk, sl, at, add])).not.toEqual(bytes.slice(0, 3));
            if (sl.slice(0, 3).some((v) => v !== 1)) split++;
            if (add) additive++;
        }
        expect(split).toBeGreaterThan(10);
        expect(additive).toBeGreaterThan(5);
    });
});

describe("a clip's write to a CanvasGroup's alpha and the walk over it", () => {
    it("stores the alpha a clip writes as written, outside [0, 1] and NaN included, and an enabled write past 0.001 either side", () => {
        for (const [w, stored] of fixture.groupWrites) expect(stored).toBe(w);
        const doc = chainDoc([[[bitsOf(1), 1, false]]]);
        const pose = poseAt(doc, null, 0) as NodePose[];
        for (const [w] of fixture.groupWrites) {
            applyWrites(pose, [{ node: 0, base: "alpha", k: 0, v: float(w) }]);
            expect(Object.is(inheritedAlpha(doc, pose, 0), float(w))).toBe(true);
        }
        for (const [w, stored] of fixture.enabledWrites) {
            applyWrites(pose, [{ node: 0, base: "enabled", k: 0, v: float(w) }]);
            expect(pose[0].enabled ? 1 : 0, `${float(w)}`).toBe(stored);
        }
    });

    it("multiplies each enabled first group's stored alpha unclamped, leaf first in single precision, and the vertex job clamps the product to the engine's byte", () => {
        expect(fixture.walk.length).toBe(71);
        let outside = 0;
        for (const row of fixture.walk) {
            const doc = chainDoc(row.chain as Group[][]);
            const leaf = doc.nodes.length - 1;
            const g = inheritedAlpha(doc, poseAt(doc, null, 0), leaf);
            expect(Object.is(g, float(row.g)), JSON.stringify(row.chain)).toBe(true);
            if (!(g >= 0 && g <= 1)) outside++;
            for (let k = 0; k < 256; k++) expect(canvasByte(k, g), `k=${k} g=${g}`).toBe(row.bytes[k]);
        }
        expect(outside).toBeGreaterThan(10);
    });

    it("ignores an alpha written to a node that has no enabled CanvasGroup", () => {
        const doc = chainDoc([[], [[bitsOf(0.5), 1, false]]]);
        const pose = poseAt(doc, null, 0) as NodePose[];
        applyWrites(pose, [{ node: 1, base: "alpha", k: 0, v: 0.25 }]);
        expect(inheritedAlpha(doc, pose, 1)).toBe(0.5);
    });
});
