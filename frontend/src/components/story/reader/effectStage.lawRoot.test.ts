/** A World law system under a cue root that is not zero: the transform routine's words posed at the root (0x7e14e8 run whole, S/bE6/py/rootwords.py), bodies that carry the root as the engine's record place does, and the draw at the world place less the root. */
import { describe, expect, it, vi } from "vitest";
import ROOTS from "./effectStage.lawRoot.fixture.json";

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

const WORK = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { floatOf, wordOf } = await import("#/components/operators/detail/impl/components/dynillust/uiLaneModules");
const { nodeWords, placeEmitters } = await import("./effectStage");

type Sys = (typeof ROOTS.systems)[number];
const trs = (c: Sys["chain"][number]) => ({ pos: c.pos.map(floatOf), rot: c.rot.map(floatOf), scale: c.scale.map(floatOf) });
const rigOf = (s: Sys) => {
    const nodes = s.chain.map((c, k) => ({ ...trs(c), parent: k + 1 < s.chain.length ? k + 1 : null }));
    return { data: { nodes }, player: { pose: () => ({ nodes: nodes.map((n) => trs(s.chain[nodes.indexOf(n)])) }) } };
};
const words = (v: readonly number[]) => v.map(wordOf);
const WIDE = {
    world: true,
    basis: [100, 0, 0, 0, 100, 0, 0, 0, 100],
    gravity: null,
    velocity: null,
    force: null,
    limit: null,
    noise: { frequency: 1, damping: true, octaves: 1, octaveScale: 2, octaveMultiplier: 0.5, quality: 2, separate: false, strength: ["const", 0], strengthY: ["const", 0], strengthZ: ["const", 0], scrollSpeed: ["const", 0], positionAmount: ["const", 1], rotation: 0, size: null },
};
const lawSys = (root?: readonly number[]) => ({ pos: [0, 0], spawn3: { lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] }, duration: 1, looping: false, renderMode: "billboard", storyLawRoot: root, depth: { law: { wide: WIDE } } }) as unknown as Parameters<typeof WORK.stageLawStep>[0];
const DP = { cam: 10000, unit: 100, z: 0, world: true, law: { seed: 5, wide: WIDE } } as unknown as Parameters<typeof WORK.stageLawStep>[1];
const lane = () => ({ scroll: 0, off: [0, 0, 0, 0, 0, 0], w: [1, 0, 0, 0, 1, 0, 0, 0, 1], clock: 0, duration: 1, basis: { l2w: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], w2l: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], scale: [1, 1, 1] }, matrix: [] });

describe("World law systems under a cue root", () => {
    it("poses every World law system's chain at the cue root to the engine's local-to-world and place words", () => {
        let n = 0;
        for (const s of ROOTS.systems) {
            const rig = rigOf(s);
            for (const r of s.rows) {
                const got = nodeWords(rig.data as never, rig.player.pose() as never, null, 0, s.scaling, r.root.map(floatOf));
                expect(got, s.name).not.toBeNull();
                expect(words(got?.l2w ?? []), `${s.name} root ${r.root}`).toEqual(r.cols);
                expect(words(got?.pos ?? []), `${s.name} root ${r.root}`).toEqual(r.pos);
                n++;
            }
        }
        expect(ROOTS.systems.length).toBe(74);
        expect(n).toBe(444);
    });

    it("gives the root to World law systems only and poses a kid parent's words at it", () => {
        const s = ROOTS.systems.find((q) => q.scaling === 1) ?? ROOTS.systems[0];
        const rig = rigOf(s);
        const root = [212.5, -37.75];
        const world = { node: 0, depth: { law: { wide: { world: true } } } };
        const local = { node: 0, depth: { law: { wide: { world: false } } } };
        const parent = { node: 0, storyExact: true, simulationSpace: "local", subLinks: [{ childId: 7 }], scalingMode: s.scaling, depth: { law: { wide: { start: 1, world: false } } } };
        const kid = { node: 0, subId: 7, depth: { law: { wide: { world: true } } } };
        const systems = [world, local, parent, kid] as unknown as Parameters<typeof placeEmitters>[0];
        placeEmitters(systems, rig as never, null, root);
        expect(systems.map((q) => q.storyLawRoot)).toEqual([root, undefined, undefined, root]);
        expect(systems[2].storyKidWords).toEqual(nodeWords(rig.data as never, rig.player.pose() as never, null, 0, s.scaling, root));
        expect(systems[2].storyKidWords?.pos).not.toEqual(nodeWords(rig.data as never, rig.player.pose() as never, null, 0, s.scaling, [0, 0])?.pos);
    });

    it("bears a World body at its world place, the root added, and draws it at that place less the root", () => {
        const root = [212.5, -37.75];
        const d = lawSys(root);
        const p = { x: 250, y: -120, z: 40, vx: 100, vy: 0, vz: -50, nzBody: undefined as { p: number[] } | undefined };
        WORK.stageLawBorn(d, DP, p as never);
        expect(p.nzBody?.p.slice(0, 2)).toEqual([Math.fround((250 + 212.5) / 100), Math.fround((-120 - 37.75) / 100)]);
        const b = p.nzBody as { p: number[] };
        WORK.stageLawStep(d, DP, { wide: WIDE } as never, lane() as never, p as never, 0, 0, false);
        expect([p.x, p.y]).toEqual([b.p[0] * 100 - 212.5, b.p[1] * 100 + 37.75]);
    });

    it("keeps a World body in the world while the root slides, the box carrying the root", () => {
        const d = lawSys([0, 0]);
        const p = { x: 30, y: 40, z: 0, vx: 0, vy: 0, vz: 0, nzBody: undefined as { p: number[] } | undefined };
        WORK.stageLawBorn(d, DP, p as never);
        for (const r of [
            [10, -5],
            [80.25, 33],
            [-400, 12.5],
        ]) {
            (d as { storyLawRoot?: number[] }).storyLawRoot = r;
            WORK.stageLawStep(d, DP, { wide: WIDE } as never, lane() as never, p as never, 0, 0, false);
            expect(p.x + r[0]).toBeCloseTo(Math.fround(0.3) * 100, 9);
            expect(p.y + r[1]).toBeCloseTo(Math.fround(0.4) * 100, 9);
        }
    });

    it("leaves a body at the origin root bit for bit as before, signed zeros included", () => {
        const run = (root: readonly number[] | null | undefined) => {
            const d = lawSys(root ?? undefined);
            if (root === null) (d as { storyLawRoot?: null }).storyLawRoot = null;
            const p = { x: -0, y: 250, z: 40, vx: 0, vy: -0, vz: -50, nzBody: undefined as { p: number[] } | undefined };
            WORK.stageLawBorn(d, DP, p as never);
            const born = [...(p.nzBody?.p ?? [])];
            WORK.stageLawStep(d, DP, { wide: WIDE } as never, lane() as never, p as never, 0, 1 / 60, false);
            expect(WORK.lawRoot(d)).toBeNull();
            return [...born, p.x, p.y, p.z];
        };
        const before = run(undefined);
        expect(Object.is(before[0], -0)).toBe(true);
        for (const root of [null, [0, 0], [-0, -0], [0, -0]]) {
            const got = run(root);
            for (let i = 0; i < got.length; i++) expect(Object.is(got[i], before[i]), `${root} ${i}`).toBe(true);
        }
    });

    it("hands a kid the record place word at the root: the parent's place under the posed words", () => {
        let n = 0;
        for (const s of ROOTS.systems) {
            const rig = rigOf(s);
            for (const r of s.rows) {
                const w = nodeWords(rig.data as never, rig.player.pose() as never, null, 0, s.scaling, r.root.map(floatOf));
                if (!w) continue;
                const d = { storyKidWords: w, depth: { law: { wide: { start: 1 } } } } as unknown as Parameters<typeof WORK.kidPlaceWord>[0];
                const at = WORK.kidPlaceWord(d, { nzBody: { p: [0, 0, 0], v: [0, 0, 0], a: [0, 0, 0] } } as never);
                expect(words(at ?? []), s.name).toEqual(r.pos);
                n++;
            }
        }
        expect(n).toBe(444);
    });
});

describe("a World law system under the UI canvas (batch bE8)", () => {
    const f = Math.fround;
    const unit = 100 / 1.3;
    const O = [0.5, -0.25, 90.5];
    const uiSys = (o: readonly number[]) => ({ ...lawSys(o.map((w) => w * unit)), storyLawUnit: unit, uiWorldDepth: true }) as unknown as Parameters<typeof WORK.stageLawStep>[0];

    it("bears its bodies in the canvas's world, the UIParticle frame's place plus node px over its px a unit, and keeps the body's world z as the sort depth", () => {
        const d = uiSys(O);
        const p = { x: 13, y: -7, z: 2, vx: 3, vy: 0, vz: 0, zl: undefined as number | undefined, nzBody: undefined as { p: number[]; v: number[] } | undefined };
        WORK.stageLawBorn(d, DP, p as never);
        expect(p.nzBody?.p).toEqual([f((13 + O[0] * unit) / unit), f((-7 + O[1] * unit) / unit), f((2 + O[2] * unit) / unit)]);
        expect(p.nzBody?.v).toEqual([f(3 / unit), 0, 0]);
        expect(p.zl).toBe(p.nzBody?.p[2]);
        const moved = [0.9, -0.25, 90.5];
        (d as { storyLawRoot?: number[] }).storyLawRoot = moved.map((w) => w * unit);
        WORK.stageLawStep(d, DP, { wide: WIDE } as never, lane() as never, p as never, 0, 0, false);
        expect(p.x).toBeCloseTo(13 - 0.4 * unit, 4);
        expect(p.y).toBeCloseTo(-7, 4);
        expect(p.z).toBeCloseTo(2, 2);
        expect(p.zl).toBe(p.nzBody?.p[2]);
    });

    it("keeps the stage's frame for a two-place cue root and for no unit", () => {
        const p = { x: 13, y: -7, z: 2, vx: 0, vy: 0, vz: 0, nzBody: undefined as { p: number[] } | undefined };
        WORK.stageLawBorn(lawSys([10, 20]), DP, p as never);
        expect(p.nzBody?.p).toEqual([f(23 / 100), f(13 / 100), f(90 + 2 / 100)]);
        const q = { ...p, nzBody: undefined as { p: number[] } | undefined };
        WORK.stageLawBorn({ ...lawSys(O.map((w) => w * unit)) } as never, DP, q as never);
        expect(q.nzBody?.p[0]).toBe(f((13 + O[0] * unit) / 100));
    });

    it("draws the triangles by the bake's key on world z, -10 - cz ascending, a quad's pair together", () => {
        const live = [90.2, 89.9, 90, 90.3].map((zl, i) => ({ zl, tri: [i, i + 0.5] }));
        const order = WORK.worldDrawn(live as never) as unknown as number[];
        expect(order.map(Math.floor)).toEqual([3, 3, 0, 0, 2, 2, 1, 1]);
        expect(new Set(order).size).toBe(8);
        const d = uiSys(O);
        expect(WORK.uiTriOrder(d, live as never)).toEqual(order);
        (d as { storyLawUnit?: number }).storyLawUnit = undefined;
        expect(WORK.uiTriOrder(d, live as never)).toEqual([]);
        const aged = [0.9, 0.1, 0.5, 0.3].map((pct, i) => ({ zl: [90.2, 89.9, 90, 90.3][i], pct, inv: 1, tri: [i, i + 0.5] }));
        expect((WORK.uiTriOrder({ ...uiSys(O), uiWorldDepth: undefined, uiSort: 0 } as never, aged as never) as unknown as number[]).map(Math.floor)).not.toEqual([3, 3, 0, 0, 2, 2, 1, 1]);
    });
});
