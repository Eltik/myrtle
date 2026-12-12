/** The stretched UI bake under a scaled node (act3mainss_02's blood_point1, blood_point2, white_point): the node matrices the rig hands the runtime, and the corners the runtime's bake writes from them. */
import { describe, expect, it } from "vitest";
import ROWS from "#/components/operators/detail/impl/components/dynillust/uiLaneModules.stretch.fixture.json";
import type { UiDoc } from "#/lib/story/uiPrefab";
import FIX from "./uiPrefabStretch.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { stretchFrame, restRoot } = await import("./uiPrefabRig");
const { layoutUi, poseAt } = await import("#/lib/story/uiPrefab");
const { uiBakedSprite, uiBakedStretch } = await import("#/components/operators/detail/impl/components/dynillust/particles");

const W = new Float32Array(1);
const U = new Uint32Array(W.buffer);
const word = (x: number): number => {
    W[0] = x;
    return U[0];
};
const fl = (w: number): number => {
    U[0] = w;
    return W[0];
};
const f = Math.fround;
const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const DOC = FIX.doc as unknown as UiDoc;
const SYSTEMS = FIX.systems as Record<string, { node: number; uip: number; off: number[] }>;

function framed(rs: number, name: string, turn?: number[]) {
    const pose = poseAt(DOC, null, 0);
    pose[FIX.rootScale].scale = [rs, rs, rs];
    if (turn) pose[SYSTEMS[name].uip].rot = turn as [number, number, number, number];
    const placed = layoutUi(DOC, pose, VIEW);
    const s = SYSTEMS[name];
    return stretchFrame(DOC, pose, placed, s.uip, s.node, s.off, restRoot(pose, VIEW));
}

describe("the stretched UI bake under a scaled node", () => {
    it("hands each system the engine's local-to-world (its turn and scale columns and depth; the rows ran the node at the origin) and lossy words at every clip-keyed root scale the rows were run at", () => {
        let equal = 0;
        const kept = (m: number[]) => [...m.slice(0, 12), ...m.slice(14)];
        for (const r of FIX.rows as (string | number)[][]) {
            const got = framed(fl(r[1] as number), r[0] as string);
            const want = r.slice(2) as number[];
            if (got && [...kept(got.l2w), ...got.lossy].map(word).join() === [...kept(want.slice(0, 16)), ...want.slice(16)].join()) equal++;
        }
        expect(FIX.rows.length).toBe(468);
        expect(equal).toBe(FIX.rows.length);
    });

    it("writes every corner word the engine wrote from those matrices, the stress scales included", () => {
        let equal = 0;
        for (const r of ROWS.rows) {
            const lossy = r.slice(5, 8).map(fl);
            const V = [0, 1, 2].map((i) => f(fl(r[27 + i]) + fl(r[30 + i])));
            const size = fl(r[4]);
            const got = uiBakedStretch(r.slice(8, 24).map(fl), lossy, r.slice(24, 27).map(fl), V, [size, size], { lengthScale: fl(r[2]), velocityScale: fl(r[3]) }, [0, 0]);
            if (got.map(word).join() === r.slice(33, 45).join()) equal++;
        }
        expect(equal).toBe(576);
    });

    it("lays the sprite's corners on the engine's B, C, D, A from the particle's velocity plus its animated velocity", () => {
        let equal = 0;
        for (const r of ROWS.rows) {
            const size = fl(r[4]);
            const lane = { p: r.slice(24, 27).map(fl), v: r.slice(27, 30).map(fl), a: r.slice(30, 33).map(fl) };
            const m = uiBakedSprite({ l2w: r.slice(8, 24).map(fl), lossy: r.slice(5, 8).map(fl), toPx: [1, 0, 0, 1, 0, 0] }, lane, [size, size], { lengthScale: fl(r[2]), velocityScale: fl(r[3]) }, [0, 0], 1, 1);
            const [A, B, C] = [33, 36, 39].map((o) => [fl(r[o]), fl(r[o + 1])]);
            if (m.join() === [C[0] - B[0], C[1] - B[1], A[0] - B[0], A[1] - B[1], B[0], B[1]].join()) equal++;
        }
        expect(equal).toBe(576);
    });

    it("gives no matrices to a chain that turns or to a system off its UIParticle's children, and maps world places back to the UIParticle's px", () => {
        expect(framed(1, "blood_point1", [0, 0, 0.1, Math.sqrt(0.99)])).toBeNull();
        const pose = poseAt(DOC, null, 0);
        const placed = layoutUi(DOC, pose, VIEW);
        expect(stretchFrame(DOC, pose, placed, 20, SYSTEMS.blood_point1.node, SYSTEMS.blood_point1.off, restRoot(pose, VIEW))).toBeNull();
        const got = framed(1, "blood_point1");
        if (!got) throw new Error("no frame");
        const [a, b, c, d, tx, ty] = got.toPx;
        const [wx, wy] = [got.l2w[12], got.l2w[13]];
        expect(a * wx + c * wy + tx).toBeCloseTo(SYSTEMS.blood_point1.off[0], 3);
        expect(b * wx + d * wy + ty).toBeCloseTo(-SYSTEMS.blood_point1.off[1], 3);
    });
});
