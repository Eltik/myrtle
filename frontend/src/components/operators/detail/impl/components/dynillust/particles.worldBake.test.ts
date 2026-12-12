/** The UI bake of a World system sorted by world z (sticker_fire dust): every triangle's key, every vertex z and the written order, against _PrepareData, _GenerateParticleGeometry and SortAndWriteTrianglesToDstMesh run whole on the dust's own renderer and chain at the reference canvas, 24 bakes (spreads, near ties, full ties). */
import { describe, expect, it, vi } from "vitest";
import FIX from "./particles.worldBake.fixture.json";
import { floatOf, wordOf } from "./uiLaneModules";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

vi.mock("pixi.js", async (real) => {
    const P = await real<typeof import("pixi.js")>();
    class Application {
        view = document.createElement("canvas");
        stage = new P.Container();
        renderer = { resize: () => {}, render: () => {}, gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771 }, state: { blendModes: [] } };
        destroy() {}
    }
    return { ...P, Application };
});

const WORK = await import("./particles");

describe("the UI bake of a World particle, word for word", () => {
    it("keys each triangle on the particle's own world z, the identity row: fl(-10 - fl(fl(fl(z + z) + z) / 3)), and writes that z at each corner", () => {
        expect(FIX.bakes.length).toBe(24);
        for (const b of FIX.bakes) {
            const zs = b.z.map(floatOf);
            expect([...zs.flatMap((z) => [wordOf(WORK.laneKey([1, 0], z)), wordOf(WORK.laneKey([1, 0], z))])].sort(), `${b.kind} ${zs.length}`).toEqual([...b.keys].sort());
            expect(
                zs
                    .flatMap((z) => [z, z, z, z])
                    .map(wordOf)
                    .sort(),
                `${b.kind} ${zs.length}`,
            ).toEqual([...b.vz].sort());
        }
    });

    it("writes the triangles in the bake's sort over those keys, ties as it leaves them", () => {
        for (const b of FIX.bakes) expect(WORK.laneOrder([1, 0], b.z.map(floatOf)), `${b.kind} ${b.z.length}`).toEqual(b.written);
    });

    it("draws a World system's triangles in that order through the runtime's own pick", () => {
        for (const b of FIX.bakes) {
            const live = b.z.map((w, i) => ({ zl: floatOf(w), tri: [{ id: 2 * i }, { id: 2 * i + 1 }] }));
            const drawn = WORK.worldDrawn(live as never) as unknown as { id: number }[];
            expect(drawn.map((s) => s.id)).toEqual(b.written);
            const framed = { uiWorldDepth: true, storyLawUnit: 100, storyLawRoot: [0, 0, 9000] };
            expect((WORK.uiTriOrder(framed as never, live as never) as unknown as { id: number }[]).map((s) => s.id)).toEqual(b.written);
        }
    });
});
