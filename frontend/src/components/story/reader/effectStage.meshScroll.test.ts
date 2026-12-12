import { describe, expect, it, vi } from "vitest";
import { type MeshScroll, meshScrollFrame, meshScrollStart } from "./effectMesh";
import { carryMeshScrolls, meshScrollKey, shareMeshScrolls } from "./effectStage";
import fixture from "./effectStage.meshScroll.fixture.json";

vi.mock("pixi.js", () => {
    class Stub {}
    return { Application: Stub, Container: Stub, Matrix: Stub, Mesh: Stub, Shader: Stub, Texture: Stub, BaseTexture: Stub, BLEND_MODES: { NORMAL: 0, ADD: 1 }, WRAP_MODES: { REPEAT: 0, CLAMP: 1, MIRRORED_REPEAT: 2 } };
});
vi.mock("#/components/operators/detail/impl/components/dynillust/particles", () => ({ ensureAdditiveSpriteBoost: () => {}, loadParticles: () => null }));
vi.mock("#/components/operators/detail/impl/components/dynillust/sceneMesh", () => ({ pooledTextureURL: () => "" }));

type Fields = { keep: number; repeat: number; tweenTime: number; protectMain: number; protectSecond: number; useSecond: number; main: number[]; second: number[] };
type Row = { advance: boolean; fields: Fields; asset: { main: number[]; st: number[] }; plays: { dt: number[]; wrote: number[][] }[] };

/** The blocks the exporter writes for the behaviour (`mesh_scroll`), on a `dissolve` mesh whose second map is `_DissolveTex`. */
function blocks(r: Row): (MeshScroll & { shared: boolean })[] {
    const f = r.fields;
    const stopAfter = r.advance && !f.repeat ? f.tweenTime : null;
    const out: (MeshScroll & { shared: boolean })[] = [];
    if (f.main[0] !== 0 || f.main[1] !== 0) out.push({ key: "mainST", speed: [f.main[0], f.main[1]], fract: !!(r.advance ? f.repeat : f.protectMain), keep: true, stopAfter, shared: true });
    if (f.useSecond && (f.second[0] !== 0 || f.second[1] !== 0)) out.push({ key: "dissST", speed: [f.second[0], f.second[1]], fract: !!(r.advance ? f.repeat : f.protectSecond), keep: true, stopAfter, shared: true });
    return out;
}

describe("a mesh scroll on the scene's shared copy of its material", () => {
    it("starts each showing where the last left the copy and moves it as the client's script writes it", () => {
        const rows = fixture.rows as Row[];
        expect(rows.length).toBe(200);
        let compared = 0;
        let differ = 0;
        rows.forEach((r, n) => {
            const mat = { mainST: [1, 1, r.asset.main[0], r.asset.main[1]], dissST: r.asset.st };
            const bs = blocks(r);
            r.plays.forEach((p, k) => {
                const item = { src: { materialKey: `m${n}`, program: "dissolve", mat }, scrolls: bs.map((s) => ({ s, at: meshScrollStart(s, mat[s.key as "mainST" | "dissST"]) })) };
                const shares = shareMeshScrolls([item], new Map(), k + 1, false);
                expect(shares.length).toBe(bs.length);
                const frame = (dt: number) => {
                    for (const sc of item.scrolls) meshScrollFrame(sc.s, sc.at, dt);
                    carryMeshScrolls(shares);
                };
                frame(1 / 60);
                p.dt.forEach((dt, i) => {
                    frame(dt);
                    for (const sc of item.scrolls) {
                        const want = sc.s.key === "mainST" ? p.wrote[i].slice(0, 2) : p.wrote[i].slice(2, 4);
                        compared += 2;
                        if (Object.is(sc.at.z, want[0]) && Object.is(sc.at.w, want[1])) continue;
                        differ += 1;
                    }
                });
            });
        });
        expect({ compared, differ }).toEqual({ compared: expect.any(Number), differ: 0 });
        expect(compared).toBeGreaterThan(3000);
    });

    it("leaves an own copy, a fresh start and a material with no key to the rig", () => {
        const s = { key: "mainST", speed: [0, 1] as [number, number], fract: false, keep: true };
        const at = meshScrollStart(s, [1, 1, 0.25, 0.5]);
        const scrolls = new Map();
        for (const [src, sc] of [
            [{ materialKey: "a", mat: {} }, { ...s }],
            [
                { materialKey: "a", mat: {} },
                { ...s, shared: true, keep: false },
            ],
            [{ mat: {} }, { ...s, shared: true }],
        ] as const)
            expect(shareMeshScrolls([{ src, scrolls: [{ s: sc, at }] }], scrolls, 1, false)).toEqual([]);
        expect(at).toEqual({ z: 0.25, w: 0.5, elapsed: 0, frames: 0 });
    });

    it("keys `_DisturTex` as the systems do and every other tiling by its own name", () => {
        expect(meshScrollKey("cab:1", "anchor", "distST")).toBe("cab:1");
        expect(meshScrollKey("cab:1", "origin", "distST")).toBe("cab:1");
        expect(meshScrollKey("cab:1", "ram", "distST")).toBe("cab:1#distST");
        expect(meshScrollKey("cab:1", "dissolve", "mainST")).toBe("cab:1#mainST");
    });
});
