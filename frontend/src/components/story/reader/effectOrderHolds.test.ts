import { describe, expect, it, vi } from "vitest";
import type { IParticleSystemData } from "#/components/operators/detail/impl/components/dynillust/particles";
import { chainRows } from "#/lib/story/transformLaw";
import canvasBatch from "./canvasBatch.fixture.json";
import { apart, boxCentre, CANVAS_SCALE, chainDepth, type DepthFrame, type DrawKey, drawBefore, drawOrder, memberDepths, type OrderMember, type OrderMesh, orderClasses, pairClass, sortDepth, tieHolds } from "./lawNeeds";
import fixture from "./sortDepth.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const { EDGE_CROSS_NEED, EDGE_TIE_NEED, edgeHold, markOrderHolds, OPAQUE_QUEUE_NEED, orderHolds, orderMembers, runtimeStoryFeatures, silenceUnprovided, SORT_ENTRY_NEED, storyNeedCounters } = await import("./storyNeeds");

const STEP = 2 ** -17; // the spacing of singles between 64 and 128, where the depths near the canvas plane are
const m = (sort: number, additive: boolean, over: Partial<OrderMember> = {}): OrderMember => ({ sort, queue: 3000, additive, drawn: true, entry: 0, plane: null, own: null, depth: null, fudge: 0, ...over });
const span = (name: string) => {
    const p = fixture.spans.find((x) => x.name === name);
    if (!p) throw new Error(`no engine rows named ${name}`);
    return [p.a, p.b].map((x) => chainDepth(x.chain, x.centre, x.fudge));
};
const sys = (over: Record<string, unknown> = {}): IParticleSystemData =>
    ({ name: "s", renderMode: "billboard", blend: "normal", stepAge: true, storyNeeds: ["stepAge"], emission: { rate: { mode: "const", v: 10 }, bursts: [] }, startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 }, ...over }) as unknown as IParticleSystemData;
const mesh = (over: Partial<OrderMesh> = {}): OrderMesh => ({ sort: 0, blend: [5, 10], ...over });
const emits = (s: IParticleSystemData) => !(s.emission?.rate?.mode === "const" && s.emission.rate.v === 0);
const listed = runtimeStoryFeatures();
const STILL = { mode: "const", v: 0 };
/** A Local system with no shape, speed or mover: its particles stay at its origin. */
const point = (over: Record<string, unknown> = {}): IParticleSystemData => sys({ simulationSpace: "local", shape: { type: "none" }, startSpeed: STILL, gravity: STILL, velocityOverLife: null, forceOverLife: null, noise: null, shapeReach: "point", sortingFudge: 0, cue: { pos3: [10, 20, 0] }, entry: 1, ...over });
const E = SORT_ENTRY_NEED;
const [EO, DO, DE] = ["entryOrder", "depthOrder", "depthEntry"] as const;
const classes = (members: OrderMember[], held: (string | null)[] = members.map(() => null)) => orderClasses(members, held);
const drawn = (systems: IParticleSystemData[], meshes: OrderMesh[] = [], frame?: DepthFrame) => orderClasses(orderMembers(systems, meshes, listed, frame), orderHolds(systems, meshes, listed, frame));

describe("members of one sorting order and render queue", () => {
    const on = (plane: string | null, over: Partial<OrderMember> = {}) => m(0, false, { plane, ...over });

    it("holds no member for a depth the files do not settle: a blended one beside such a partner is drawn, in the class named for it", () => {
        const free = (members: OrderMember[]) => {
            expect(tieHolds(members)).toEqual(members.map(() => null));
            return classes(members);
        };
        expect(free([m(0, true), m(0, false)])).toEqual([null, DE]);
        expect(free([m(0, false), m(0, false)])).toEqual([DE, DE]);
        expect(free([m(0, true), m(0, true)])).toEqual([null, null]);
        expect(free([m(2, true), m(2, true), m(2, false), m(3, false)])).toEqual([null, null, DE, null]);
        expect(free([m(0, false)])).toEqual([null]);
        expect(free([])).toEqual([]);
    });

    it("members on one depth draw in entry order; beside another plane with no depth to tell them apart, or an unknown one, the depth is unsettled", () => {
        expect(classes([on("0,0"), on("0,0")])).toEqual([EO, EO]);
        expect(classes([on("0,0"), on("0,0"), on("0,0", { additive: true })])).toEqual([EO, EO, null]);
        expect(classes([on("0,0"), on("0,0"), on("1,0", { sort: 1 })])).toEqual([EO, EO, null]);
        expect(classes([on("0,0"), on("0,0"), on("0,0", { queue: 3001 })])).toEqual([EO, EO, null]);
        expect(classes([on("0,0"), on("1,0")])).toEqual([DE, DE]);
        expect(classes([on("0,0", { depth: -100 }), on("1,0")])).toEqual([DE, DE]);
        expect(classes([on("0,0"), on(null)])).toEqual([DE, DE]);
        expect(classes([on(null), on("0,0")])).toEqual([DE, DE]);
        expect(classes([on(null), on(null)])).toEqual([DE, DE]);
        expect(classes([on("0,0"), on("0,0"), on("1,0")])).toEqual([DE, DE, DE]);
        expect(classes([on("0,0"), on(null, { additive: true })])).toEqual([DE, null]);
        expect(classes([on("1,0", { additive: true }), on("0,0"), on("0,0")])).toEqual([null, DE, DE]);
        expect(tieHolds([on("0,0"), on("0,0"), on("1,0"), on(null)])).toEqual([null, null, null, null]);
    });

    it("a member's class is the least settled of its pairs, among the members that draw", () => {
        const far = { depth: -105 };
        expect(classes([on("0,0", { depth: -100 }), on("0,0", { depth: -100 }), on("9,0", far)])).toEqual([DO, DO, DO]);
        expect(classes([on("0,0", { depth: -100 }), on("0,0", { depth: -100 }), on("9,0", far), on(null)])).toEqual([DE, DE, DE, DE]);
        expect(classes([on("0,0", { depth: -100 }), on("0,0", { depth: -100 }), on("9,0", far), on(null)], [null, null, null, OPAQUE_QUEUE_NEED])).toEqual([DO, DO, DO, null]);
        expect(classes([on("0,0", { depth: -100 }), on("0,0", { depth: -100 }), on("9,0", far)], [null, null, OPAQUE_QUEUE_NEED])).toEqual([EO, EO, null]);
        expect(classes([on("0,0"), on("0,0", { drawn: false })])).toEqual([null, null]);
        expect(pairClass(on("0,0"), on("0,0"))).toBe(EO);
        expect(pairClass(on(null, { depth: -100 }), on(null, far))).toBe(DO);
        expect(pairClass(on(null, { depth: -100 }), on(null, { depth: -100 }))).toBe(DE);
    });

    it("two planes a rounding step apart are settled when the farther member also enters first: depth and entry draw them alike", () => {
        const at = (own: number | null, entry: number | null, over: Partial<OrderMember> = {}) => on(own === null ? null : `${own}|0`, { own, entry, depth: -100, ...over });
        expect(classes([at(3.39, 4), at(3.3897, 6)])).toEqual([DO, DO]);
        expect(classes([at(3.3897, 6), at(3.39, 4)])).toEqual([DO, DO]);
        expect(classes([at(3.39, 6), at(3.3897, 4)])).toEqual([DE, DE]); // the nearer member enters first: the screens disagree
        expect(classes([at(3.39, 4), at(3.3897, 4)])).toEqual([DE, DE]);
        expect(classes([at(3.39, null), at(3.3897, 6)])).toEqual([DE, DE]);
        expect(classes([at(3.39, 4), at(3.3897, null)])).toEqual([DE, DE]);
        expect(classes([at(3.39, 4), at(null, 6)])).toEqual([DE, DE]);
        expect(classes([at(null, 4), at(3.3897, 6)])).toEqual([DE, DE]);
        expect(classes([at(3.39, 4), at(3.3897, 6, { fudge: 1e-7 })])).toEqual([DE, DE]);
        expect(classes([at(3.39, 4), at(3.3897, 6), at(3.38, 5)])).toEqual([DO, DE, DE]); // the first is farthest and enters first; the other two disagree
        expect(classes([at(3.39, 4), at(3.3897, 6), at(3.38, 7)])).toEqual([DO, DO, DO]);
        expect(classes([at(-1, 9), at(-2, 10)])).toEqual([DO, DO]);
        expect(tieHolds([at(3.39, 6), at(3.3897, 4), at(null, 5)])).toEqual([null, null, null]);
    });

    it("a pair that draws in entry order with a rank missing holds its blended members by name; a pair a depth settles needs no rank", () => {
        expect(tieHolds([on("0,0", { entry: null }), on("0,0")])).toEqual([E, E]);
        expect(tieHolds([on("0,0"), on("0,0", { entry: null, additive: true })])).toEqual([E, null]);
        expect(tieHolds([on("0,0"), on("0,0"), on("0,0", { entry: null })])).toEqual([E, E, E]);
        expect(tieHolds([on("0,0", { entry: null })])).toEqual([null]);
        expect(tieHolds([on("0,0", { entry: null }), on("0,0", { sort: 1 })])).toEqual([null, null]);
        expect(tieHolds([on("0,0", { entry: null }), on("0,0", { queue: 3001 })])).toEqual([null, null]);
        expect(tieHolds([on("0,0", { entry: null }), on("0,0", { entry: null, drawn: false })])).toEqual([null, null]);
        expect(tieHolds([on(null, { entry: null }), on(null)])).toEqual([E, E]);
        expect(tieHolds([on(null), on("1,0", { entry: null })])).toEqual([E, E]);
        expect(tieHolds([on(null), on(null, { entry: null }), on(null, { entry: 2 })])).toEqual([E, E, E]);
        expect(tieHolds([on("0,0", { entry: 0 }), on("0,0", { entry: 0 })])).toEqual([null, null]);
        expect(tieHolds([on("0,0", { depth: -100 }), on("0,0", { depth: -100 }), on("9,0", { depth: -105, entry: null })])).toEqual([null, null, null]);
        expect(tieHolds([on("0,0", { depth: -100.5, fudge: 0.5 }), on("9,0", { depth: -99.4, fudge: -0.6, entry: null })])).toEqual([null, null]);
        // Also in a ring: the pair a depth settles keeps its depth order and needs no rank, the pair beside it does.
        expect(tieHolds([on(null, { depth: -100, entry: 1 }), on(null, { depth: -105, entry: null }), on(null, { entry: 2 })])).toEqual([null, E, E]);
        expect(tieHolds([on(null, { depth: -100, entry: 1 }), on(null, { depth: -105, entry: null }), on(null, { entry: 2, sort: 1 })])).toEqual([null, null, null]);
    });

    it("another order or another queue is no tie: the engine settles those before it reads a depth", () => {
        for (const pair of [
            [m(0, false), m(1, false)],
            [m(0, false), m(0, false, { queue: 3001 })],
            [m(1, false, { queue: 30 }), m(13, false, { queue: 0 })],
        ]) {
            expect(tieHolds(pair.map((x) => ({ ...x, entry: null })))).toEqual([null, null]);
            expect(classes(pair)).toEqual([null, null]);
        }
    });

    it("a member that is not drawn ties with nothing", () => {
        const loose = (over: Partial<OrderMember> = {}) => m(0, false, { entry: null, ...over });
        expect(tieHolds([loose(), loose({ drawn: false })])).toEqual([null, null]);
        expect(tieHolds([loose({ drawn: false }), loose({ drawn: false })])).toEqual([null, null]);
        expect(tieHolds([loose(), loose({ additive: true, drawn: false }), loose({ additive: true })])).toEqual([E, null, null]);
        expect(tieHolds([loose(), loose(), loose({ drawn: false })])).toEqual([E, E, null]);
        expect(classes([m(0, false), m(0, false, { drawn: false })])).toEqual([null, null]);
        expect(classes([m(0, false), m(0, true, { drawn: false }), m(0, true)])).toEqual([DE, null, null]);
        expect(classes([m(0, false), m(0, false), m(0, false, { drawn: false })])).toEqual([DE, DE, null]);
    });
});

describe("the depth the files give a member", () => {
    const planes = (systems: IParticleSystemData[], frame?: DepthFrame) => orderMembers(systems, [], listed, frame).map((x) => x.plane);

    it("a Local system whose particles never leave its origin sits on its transform's depth, with its fudge", () => {
        expect(planes([point(), point({ cue: { pos3: [99, -5, 0] } }), point({ cue: { pos3: [10, 20, 1.5] } }), point({ sortingFudge: -50 })])).toEqual(["0|0", "0|0", "1.5|0", "0|-50"]);
        expect(planes([point({ startSpeed: { mode: "range", min: 0, max: 0 }, gravity: undefined, depth: { cam: 10000, unit: 100, world: false, z: 0 }, subEmitterOf: null, trail: null, inheritVelocity: null })])).toEqual(["0|0"]);
        expect(orderHolds([point(), point({ entry: 2 })], [], listed)).toEqual([null, null]);
        expect(memberDepths([point(), point({ cue: { pos3: [10, 20, 300] } }), point({ sortingFudge: 2.5 })], []).map((d) => d.depth)).toEqual([-100, -103, -102.5]);
        expect(memberDepths([point({ cue: { pos3: [10, 20, -4000] } })], [])[0].depth).toBe(-60);
        expect(memberDepths([point({ cue: { pos3: [10, 20, 50 * STEP] } }), point({ cue: { pos3: [10, 20, 0.001] } })], []).map((d) => d.depth)).toEqual([-100, -100 - STEP]); // a hair onto the canvas plane, a step behind it
    });

    it("the canvas scale is the reference screen's, 2560x1440: the single nearest 0.01", () => {
        const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
        expect(word(CANVAS_SCALE)).toBe(0x3c23d70a);
        expect(CANVAS_SCALE).toBe(Math.fround(0.0099999998));
    });

    it("two depths that differ at the reference scale are settled by depth; any other pair off one plane is not, and is drawn all the same", () => {
        const pair = (a: Record<string, unknown>, b: Record<string, unknown>) => {
            expect(orderHolds([point(a), point(b)], [], listed)).toEqual([null, null]);
            return drawn([point(a), point(b)]);
        };
        const z = (v: number) => ({ cue: { pos3: [10, 20, v] } });
        expect(pair({}, z(3))).toEqual([DO, DO]);
        expect(pair({}, { sortingFudge: 100 })).toEqual([DO, DO]);
        expect(pair(z(3), { sortingFudge: 1 })).toEqual([DO, DO]); // the fudge outweighs the place at every scale
        expect(pair({}, z(0.001))).toEqual([DO, DO]); // one step of the plane's depth apart
        expect(pair({}, z(50 * STEP))).toEqual([DE, DE]); // rounded onto the canvas plane at the reference scale, a step behind it at a larger one
        expect(pair({}, z(51 * STEP))).toEqual([DO, DO]); // a step behind it at the reference scale, on it at a smaller one
        expect(pair({}, { ...z(3), sortingFudge: -0.03 })).toEqual([DE, DE]); // place and fudge cancel
        expect(pair({}, { ...z(3), sortingFudge: -0.02 })).toEqual([DO, DO]);
        expect(pair({}, { ...z(3), sortingFudge: -0.5 })).toEqual([DO, DO]);
        expect(pair({}, { ...z(300), sortingFudge: -0.5 })).toEqual([DO, DO]);
        expect(pair({}, { ...z(100), sortingFudge: -0.5 })).toEqual([DO, DO]);
        expect(pair({}, {})).toEqual([EO, EO]);
    });

    it("a place the files give in double precision is read as the single it was", () => {
        expect(planes([point({ cue: { pos3: [10, 20, 0.1] } })])).toEqual([`${Math.fround(0.1)}|0`]);
    });

    it("tells two depths apart exactly where both have one and the two differ", () => {
        const d = (depth?: number | null) => ({ depth });
        expect(apart(d(0), d(1))).toBe(true);
        expect(apart(d(1), d(0))).toBe(true);
        expect(apart(d(-100), d(-100 - STEP))).toBe(true); // one step is enough: the depth is the engine's own
        expect(apart(d(-100 + STEP), d(-100))).toBe(true);
        expect(apart(d(0), d(1e-30))).toBe(true);
        expect(apart(d(0), d(0))).toBe(false);
        expect(apart(d(-100), d(-100))).toBe(false);
        expect(apart(d(Number.POSITIVE_INFINITY), d(Number.POSITIVE_INFINITY))).toBe(false);
        expect(apart(d(0), d(Number.NaN))).toBe(false);
        expect(apart(d(null), d(3))).toBe(false);
        expect(apart(d(3), d(null))).toBe(false);
        expect(apart(d(3), {})).toBe(false);
        expect(apart({}, d(-100))).toBe(false);
        expect(apart(d(0), d(null))).toBe(false); // a depth of zero is a depth, but the other has none
    });

    it("a system on a flat shape has a depth only under a chain that keeps its plane facing the camera", () => {
        const flat = {
            shapeReach: "plane",
            cue: {
                pos3: [10, 20, 2],
                axes3: [
                    [1, 0, 0],
                    [0, 1, 0],
                ],
            },
        };
        expect(planes([point(flat)])).toEqual(["2|0"]);
        expect(
            planes([
                point({
                    ...flat,
                    cue: {
                        pos3: [10, 20, 2],
                        axes3: [
                            [1, 0, 0.5],
                            [0, 1, 0],
                        ],
                    },
                }),
            ]),
        ).toEqual([null]);
        expect(
            planes([
                point({
                    ...flat,
                    cue: {
                        pos3: [10, 20, 2],
                        axes3: [
                            [1, 0, 0],
                            [0, 1, -0.5],
                        ],
                    },
                }),
            ]),
        ).toEqual([null]);
        expect(planes([point({ ...flat, cue: { pos3: [10, 20, 2] } })])).toEqual([null]);
        const node = (rot: number[], pos = [0, 0, 0]) => ({ parent: 0 as number | null, pos, rot, scale: [1, 1, 1] });
        const anim = { nodes: [{ parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [2, 2, 2] }, node([0, 0, Math.SQRT1_2, Math.SQRT1_2], [5, 6, 7]), node([Math.SQRT1_2, 0, 0, Math.SQRT1_2], [5, 6, 7])], clips: [] };
        expect(planes([point({ ...flat, node: 1 }), point({ ...flat, node: 2 }), point({ node: 2 })], { anim })).toEqual(["14|0", null, "14|0"]);
    });

    it("a missing reach or fudge, a shape of another kind: no depth", () => {
        for (const over of [
            { shapeReach: undefined },
            { shapeReach: "" },
            { sortingFudge: undefined },
            { sortingFudge: null },
            {
                shapeReach: undefined,
                cue: {
                    pos3: [10, 20, 0],
                    axes3: [
                        [1, 0, 0],
                        [0, 1, 0],
                    ],
                },
            },
        ])
            expect(memberDepths([point(over)], []), JSON.stringify(over)).toEqual([{ plane: null, own: null, depth: null, fudge: 0, why: "shapeReach" in over ? "shape" : "unplaced" }]);
    });

    it("no other system has one, and each says why: another space, a trail, a parent's particles, a speed, gravity, a mover, a shape, no place", () => {
        const others: [Record<string, unknown>, string][] = [
            [{ simulationSpace: "world" }, "space"],
            [{ simulationSpace: undefined }, "space"],
            [{ trail: { mode: "perParticle" } }, "trail"],
            [{ subEmitterOf: 0 }, "subEmitter"],
            [{ startSpeed: { mode: "const", v: 1 } }, "startSpeed"],
            [{ startSpeed: { mode: "range", min: 0, max: 2 } }, "startSpeed"],
            [{ startSpeed: { mode: "range", min: -1, max: 0 } }, "startSpeed"],
            [{ startSpeed: { mode: "curve", curve: [] } }, "startSpeed"],
            [{ gravity: { mode: "const", v: -9 } }, "gravity"],
            [{ velocityOverLife: { x: 0, y: 0 } }, "mover"],
            [{ forceOverLife: { x: 0, y: 0 } }, "mover"],
            [{ noise: { strength: 1 } }, "mover"],
            [{ inheritVelocity: { mode: "initial", k: 1 } }, "mover"],
            [{ depth: { cam: 10000, unit: 100, world: false, z: 0, noise: {} } }, "mover"],
            [{ depth: { orbit: {} } }, "mover"],
            [{ shapeReach: undefined }, "shape"],
            [{ cue: null }, "unplaced"],
            [{ cue: {} }, "unplaced"],
            // The first that applies names it; a system with a speed carries no reach, so the reach is read last.
            [{ simulationSpace: "world", trail: {}, subEmitterOf: 0 }, "space"],
            [{ trail: {}, subEmitterOf: 0, startSpeed: { mode: "const", v: 1 } }, "trail"],
            [{ subEmitterOf: 0, startSpeed: { mode: "const", v: 1 }, gravity: { mode: "const", v: 1 } }, "subEmitter"],
            [{ startSpeed: { mode: "const", v: 1 }, gravity: { mode: "const", v: 1 }, noise: {} }, "startSpeed"],
            [{ gravity: { mode: "const", v: 1 }, noise: {}, shapeReach: undefined }, "gravity"],
            [{ noise: {}, shapeReach: undefined, cue: null }, "mover"],
            [{ shapeReach: undefined, cue: null }, "shape"],
        ];
        for (const [over, why] of others) expect(memberDepths([point(over)], []), JSON.stringify(over)).toEqual([{ plane: null, own: null, depth: null, fudge: 0, why }]);
        expect(memberDepths([point()], [])[0].why).toBeUndefined();
    });

    it("nor one under a node a clip moves, turns or scales", () => {
        const nodes = [{ parent: null }, { parent: 0 }, { parent: 1 }, { parent: 0 }];
        const anim = { nodes, clips: [{ tracks: [{ node: 1, prop: "pos" }, { prop: "mat" }, { node: 3, prop: "active" }, { node: null, prop: "scale" }] }] };
        expect(planes([point({ node: 2 }), point({ node: 1 }), point({ node: 3 }), point({ node: 0 }), point()], { anim })).toEqual([null, null, "0|0", "0|0", null]);
        expect(memberDepths([point({ node: 2 }), point({ node: 3 }), point()], [], { anim }).map((d) => d.why)).toEqual(["movedNode", undefined, "movedNode"]);
        for (const prop of ["euler", "rot", "scale"]) expect(planes([point({ node: 3 }), point({ node: 2 })], { anim: { nodes, clips: [{ tracks: [] }, { tracks: [{ node: 3, prop }] }] } }), prop).toEqual([null, "0|0"]);
        expect(planes([point(), point({ node: 2 })], { anim: { nodes, clips: [{ tracks: [{ node: 3, prop: "enabled" }] }] } })).toEqual(["0|0", "0|0"]);
        expect(planes([point()], { anim: null })).toEqual(["0|0"]);
        const bare = { nodes: [{ parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [2, 2, 2] }, { parent: 0 }, { parent: 1, pos: [0, 0, 1], rot: [0, 0, 0, 1], scale: [1, 1, 1] }], clips: [] };
        expect(planes([point({ node: 2, cue: { pos3: [10, 20, 7] } }), point({ node: 0 })], { anim: bare })).toEqual(["7|0", "0|0"]); // a node with no transform in the files: the place the export gives
        expect(planes([point()], { anim: { nodes, clips: [{ tracks: [{ prop: "pos" }, { node: null, prop: "scale" }] }] } })).toEqual(["0|0"]);
    });

    it("under a root the cue tips, a system with no chain ties only with one at its own place; with a chain the turn is taken", () => {
        const two = [point(), point({ cue: { pos3: [99, -5, 0] } })];
        for (const turn of [
            [30, 0, 0],
            [0, 180, 0],
            [0, 180, 45],
        ]) {
            expect(planes(two, { turn }), String(turn)).toEqual(["tipped 10,20,0|0", "tipped 99,-5,0|0"]);
            expect(memberDepths(two, [], { turn }).map((d) => [d.depth, d.why])).toEqual(Array(2).fill([null, "tipped"]));
            expect(orderHolds(two, [], listed, { turn })).toEqual([null, null]);
            expect(drawn(two, [], { turn })).toEqual([DE, DE]);
            expect(drawn([point(), point()], [], { turn })).toEqual([EO, EO]);
            expect(drawn([point(), point({ sortingFudge: 1 })], [], { turn })).toEqual([DE, DE]);
            const flat = point({
                shapeReach: "plane",
                cue: {
                    pos3: [10, 20, 0],
                    axes3: [
                        [1, 0, 0],
                        [0, 1, 0],
                    ],
                },
            });
            expect(memberDepths([flat], [], { turn })).toEqual([{ plane: null, own: null, depth: null, fudge: 0, why: "tipped" }]);
        }
        for (const turn of [[0, 0, 0], [0, 0, 90], null, undefined]) expect(drawn(two, [], { turn })).toEqual([EO, EO]);
        const node = (parent: number | null, pos: number[]) => ({ parent, pos, rot: [0, 0, 0, 1], scale: [1, 1, 1] });
        const anim = { nodes: [{ ...node(null, [0, 0, 0]), rot: [0, 0, 1, 0] }, node(0, [0, 100, 0]), node(0, [0, -100, 0])], clips: [] };
        const at = (turn: number[] | null) => memberDepths([point({ node: 1 }), point({ node: 2 }), point({ node: 0 })], [], { anim, turn }).map((d) => [d.plane, d.depth]);
        expect(at(null)).toEqual([
            ["0|0", -100],
            ["0|0", -100],
            ["0|0", -100],
        ]); // the root's own turn, about z
        expect(at([0, 0, 0])).toEqual(at(null));
        const tipped = at([30, 0, 0]); // about x: a place up the root's y is farther from the camera
        expect(tipped[2]).toEqual(["0|0", -100]);
        expect(tipped.map((t) => Math.round((t[1] as number) * 1e4) / 1e4)).toEqual([-100.5, -99.5, -100]);
        expect(drawn([point({ node: 1 }), point({ node: 2 })], [], { anim, turn: [30, 0, 0] })).toEqual([DO, DO]);
    });

    it("a mesh's depth is its stored box's centre through its node's chain; a trail, a mesh with no box or node, or one under a moved node has none", () => {
        const node = (parent: number | null, pos: number[], rot = [0, 0, 0, 1]) => ({ parent, pos, rot, scale: [2, 2, 2] });
        const anim = { nodes: [node(null, [0, 0, 0]), node(0, [3, 4, 5]), node(0, [0, 0, 0], [Math.SQRT1_2, 0, 0, Math.SQRT1_2])], clips: [{ tracks: [] as { node: number; prop: string }[] }] };
        const box = [1, 2, 0, 9, 9, 0];
        const depths = (meshes: OrderMesh[], frame: DepthFrame = { anim }) => memberDepths([], meshes, frame).map((d) => [d.plane, d.depth, d.fudge]);
        const three = depths([mesh({ node: 1, aabb: box }), mesh({ node: 1, aabb: [1, 2, 0.5, 9, 9, 0] }), mesh({ node: 0, aabb: [0, 0, 0, 1, 1, 1] })]);
        expect(three.map((t) => [t[0], t[2]])).toEqual([
            ["10|0", 0],
            [null, 0],
            ["0|0", 0],
        ]); // the node sits at z 5 under a root scaled by 2
        expect(three.map((t) => Math.round((t[1] as number) * 1e4) / 1e4)).toEqual([-100.1, -100.12, -100]); // the box's centre z of 0.5 is scaled by 4, then by the canvas
        expect(depths([mesh({ node: 2, aabb: box })])[0][0]).toBeNull(); // tipped about x: the centre's y reaches z
        expect(depths([mesh({ node: 2, aabb: box })])[0][1]).toBeCloseTo(-100.08, 5);
        expect(depths([mesh({ node: 2, aabb: [7, 0, 0, 1, 1, 1] })])[0]).toEqual(["0|0", -100, 0]);
        const about = { ...anim, nodes: [node(null, [0, 0, 0]), node(0, [0, 0, 0], [0, Math.SQRT1_2, 0, Math.SQRT1_2])] }; // tipped about y: the centre's x reaches z
        expect(depths([mesh({ node: 1, aabb: [7, 0, 0, 1, 1, 1] }), mesh({ node: 1, aabb: [0, 7, 0, 1, 1, 1] })], { anim: about }).map((t) => t[0])).toEqual([null, "0|0"]);
        // A centre off the plane by less than the single-precision sum keeps at the reference scale is on the plane; one it keeps is not. The node sits near z 90.1 (spacing 2^-17): a centre z of c adds 0.04 c.
        const swallowed = depths([mesh({ node: 1, aabb: [1, 2, -1.2588973e-6, 9, 9, 0] }), mesh({ node: 1, aabb: box }), mesh({ node: 1, aabb: [1, 2, 8e-5, 9, 9, 0] }), mesh({ node: 1, aabb: [1, 2, 1.2e-4, 9, 9, 0] })]);
        expect(swallowed.map((t) => t[0])).toEqual(["10|0", "10|0", "10|0", null]);
        expect(swallowed[0][1]).toBe(swallowed[1][1]);
        expect(swallowed[2][1]).toBe(swallowed[1][1]);
        expect(swallowed[3][1]).not.toBe(swallowed[1][1]);
        const far = { ...anim, nodes: [node(null, [0, 0, 0]), node(0, [3, 4, 5000])] }; // near z 190, where the spacing is twice as wide
        expect(depths([mesh({ node: 1, aabb: [1, 2, 1.2e-4, 9, 9, 0] }), mesh({ node: 1, aabb: [1, 2, 2.4e-4, 9, 9, 0] }), mesh({ node: 1, aabb: [1, 2, 0, 9, 9, 0] })], { anim: far }).map((t) => t[0])).toEqual(["10000|0", null, "10000|0"]);
        const edge = memberDepths([], [mesh({ node: 1, aabb: [1, 2, 0.000095367424, 9, 9, 0] })], { anim })[0]; // on the plane at the reference scale and the two below it, off it at the two above
        expect([edge.plane, edge.depth]).toEqual(["10|0", swallowed[1][1]]);
        const whys = (meshes: OrderMesh[], frame: DepthFrame = { anim }) => memberDepths([], meshes, frame).map((d) => [d.plane, d.depth, d.fudge, d.why]);
        expect(whys([mesh({ node: 1 }), mesh({ node: 1, aabb: null }), mesh({ aabb: box }), mesh({ node: 9, aabb: box }), mesh({ node: 1, aabb: box, trail: {} }), mesh({ node: 9, trail: {} }), mesh({ node: 9 })])).toEqual(["box", "box", "chain", "chain", "trail", "trail", "box"].map((why) => [null, null, 0, why]));
        expect(whys([mesh({ node: 1, aabb: box })], {})).toEqual([[null, null, 0, "chain"]]);
        anim.clips[0].tracks.push({ node: 0, prop: "scale" });
        expect(whys([mesh({ node: 1, aabb: box }), mesh({ node: 1 }), mesh({ node: 9, aabb: box })])).toEqual(["movedNode", "box", "chain"].map((why) => [null, null, 0, why]));
        anim.clips[0].tracks.pop();
        expect(whys([mesh({ node: 1, aabb: box })])[0][3]).toBeUndefined();
        expect(drawn([point({ node: 1 })], [mesh({ node: 1, aabb: box, entry: 4 })], { anim })).toEqual([EO, EO]);
        expect(orderHolds([point({ node: 1 })], [mesh({ node: 1, aabb: box })], listed, { anim })).toEqual([E, E]);
        expect(drawn([point({ node: 0 })], [mesh({ node: 1, aabb: box, entry: 4 })], { anim })).toEqual([DO, DO]);
        expect(orderHolds([point({ node: 1 })], [mesh({ node: 1, aabb: [0, 0, 0.004, 1, 1, 1], entry: 4 })], listed, { anim })).toEqual([null, null]);
        expect(drawn([point({ node: 1 })], [mesh({ node: 1, aabb: [0, 0, 0.004, 1, 1, 1], entry: 4 })], { anim })).toEqual([DO, DO]); // the box's centre is 21 rounding steps behind the node
        expect(drawn([point({ node: 1 })], [mesh({ node: 1, aabb: [0, 0, 0.0004, 1, 1, 1], entry: 4 })], { anim })).toEqual([DO, DO]); // two steps at every scale of the set
        expect(drawn([point({ node: 1 })], [mesh({ node: 1, aabb: [0, 0, 0.00004, 1, 1, 1], entry: 4 })], { anim })).toEqual([EO, EO]); // under half a step at every scale: on the node's plane
    });

    it("a mesh with no box has none and draws in entry order all the same; a member the export gives no entry rank is held by that name", () => {
        expect(orderHolds([point()], [mesh({ entry: 3 })], listed)).toEqual([null, null]);
        expect(drawn([point()], [mesh({ entry: 3 })])).toEqual([DE, DE]);
        expect(drawn([point()], [mesh({ entry: 3, blend: [5, 1] })])).toEqual([DE, null]);
        expect(orderHolds([point()], [mesh()], listed)).toEqual([E, E]);
        expect(drawn([point()], [mesh()])).toEqual([null, null]);
        expect(orderHolds([point({ entry: undefined }), point()], [], listed)).toEqual([E, E]);
        expect(orderHolds([point({ entry: null }), point({ blendOps: [5, 1] })], [], listed)).toEqual([E, null]);
        expect(orderHolds([point({ entry: 0 }), point()], [], listed)).toEqual([null, null]);
    });
});

describe("the order holds of one effect's systems and meshes", () => {
    it("reads a system's order, queue and blend with the engine's defaults, and a mesh's destination factor", () => {
        expect(orderHolds([sys({ sort: 2 }), sys({ sort: 2, blend: "additive" }), sys()], [], listed)).toEqual([SORT_ENTRY_NEED, null, null]);
        expect(orderHolds([sys(), sys({ renderQueue: 3000 })], [], listed)).toEqual([SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
        expect(orderHolds([sys(), sys({ renderQueue: 3001 })], [], listed)).toEqual([null, null]);
        expect(orderHolds([sys()], [mesh()], listed)).toEqual([SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
        expect(orderHolds([sys()], [mesh({ blend: [5, 1] })], listed)).toEqual([SORT_ENTRY_NEED, null]);
        expect(orderHolds([sys({ blend: "additive" })], [mesh({ blend: [1, 1] }), mesh({ blend: [1, 10], queue: null })], listed)).toEqual([null, null, SORT_ENTRY_NEED]);
        expect(orderHolds([sys()], [mesh({ queue: 2999 }), mesh({ sort: 1 })], listed)).toEqual([null, null, null]);
        // Destination One adds only when the source does not read the destination: a DstColor source multiplies.
        expect([1, 5, 2, 4, 9, 0].map((src) => orderHolds([sys()], [mesh({ blend: [src, 1] })], listed)[1])).toEqual([null, null, SORT_ENTRY_NEED, SORT_ENTRY_NEED, SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
    });

    it("takes a system's additive from its material's own factors where the export has them, the family name else", () => {
        const pair = (a: Record<string, unknown>, b: Record<string, unknown>) => orderHolds([sys(a), sys(b)], [], listed);
        expect(pair({ blendOps: [5, 1] }, { blendOps: [1, 1] })).toEqual([null, null]);
        expect(pair({ blendOps: [5, 1], blend: "normal" }, { blend: "additive" })).toEqual([null, null]);
        expect(pair({ blendOps: [5, 10], blend: "additive" }, { blendOps: [5, 1] })).toEqual([SORT_ENTRY_NEED, null]);
        expect(pair({ blendOps: [1, 0], blend: "additive" }, { blendOps: [1, 10], blend: "additive" })).toEqual([SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
        expect(pair({ blendOps: null, blend: "additive" }, { blend: "additive" })).toEqual([null, null]);
        expect(pair({ blendOps: null }, { blendOps: [5, 1] })).toEqual([SORT_ENTRY_NEED, null]);
        // Destination One adds only under a source that does not read the destination.
        expect([1, 5, 2, 4, 9, 0].map((src) => pair({ blendOps: [src, 1] }, { blendOps: [5, 1] })[0])).toEqual([null, null, SORT_ENTRY_NEED, SORT_ENTRY_NEED, SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
        expect([0, 5, 10].map((dst) => pair({ blendOps: [1, dst] }, { blendOps: [5, 1] })[0])).toEqual([SORT_ENTRY_NEED, SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
    });

    it("holds a drawn member of the opaque list (a queue under 2501) by name, and it ties with nothing", () => {
        expect(orderHolds([sys({ renderQueue: 2500 }), sys({ renderQueue: 2501 }), sys({ renderQueue: 2450 })], [], listed)).toEqual([OPAQUE_QUEUE_NEED, null, OPAQUE_QUEUE_NEED]);
        expect(orderHolds([sys({ renderQueue: 2000 }), sys({ renderQueue: 2000 })], [mesh({ queue: 2000 }), mesh({ queue: 2501 })], listed)).toEqual([OPAQUE_QUEUE_NEED, OPAQUE_QUEUE_NEED, OPAQUE_QUEUE_NEED, null]);
        expect(orderHolds([sys({ renderQueue: 2500, renderMode: "none" })], [mesh({ queue: 2500, held: "meshCullFront" })], listed)).toEqual([null, null]);
        expect(orderHolds([sys({ renderQueue: 2500, sort: 9 })], [], listed)).toEqual([OPAQUE_QUEUE_NEED]);
        expect(orderHolds([sys({ renderQueue: 0 }), sys()], [], listed)).toEqual([OPAQUE_QUEUE_NEED, null]);
        expect(listed.has(OPAQUE_QUEUE_NEED)).toBe(false);
    });

    it("a system or mesh something else holds draws nothing, so it ties with nothing", () => {
        expect(orderHolds([sys(), sys({ storyNeeds: ["stepAge", "noSuchFeature"] })], [], listed)).toEqual([null, null]);
        expect(orderHolds([sys(), sys({ alignVelocity: true })], [], listed)).toEqual([null, null]);
        expect(orderHolds([sys(), sys({ renderMode: "none" })], [], listed)).toEqual([null, null]);
        expect(orderHolds([sys(), sys({ renderMode: "none", trail: { mode: "perParticle" } })], [], listed)).toEqual([SORT_ENTRY_NEED, SORT_ENTRY_NEED]);
        expect(orderHolds([sys()], [mesh({ held: "meshCullFront" })], listed)).toEqual([null, null]);
        expect(orderHolds([sys(), sys()], [], new Set())).toEqual([null, null]);
    });

    it("writes the holds onto the data: the system is silenced and counted by the need, the mesh takes it as its hold", () => {
        const systems = [sys({ sort: 1 }), sys({ sort: 1, blend: "additive" }), sys({ sort: 4 })];
        const meshes = [mesh({ sort: 1 }), mesh({ sort: 7 })];
        const before = storyNeedCounters.byNeed[SORT_ENTRY_NEED] ?? 0;
        const holds = orderHolds(systems, meshes, listed);
        expect(holds).toEqual([SORT_ENTRY_NEED, null, null, SORT_ENTRY_NEED, null]);
        markOrderHolds(systems, meshes, holds);
        expect(systems.map((s) => (s as { storyNeeds?: string[] }).storyNeeds)).toEqual([["stepAge", SORT_ENTRY_NEED], ["stepAge"], ["stepAge"]]);
        expect(meshes.map((x) => x.held)).toEqual([SORT_ENTRY_NEED, undefined]);
        expect(storyNeedCounters.byNeed[SORT_ENTRY_NEED]).toBe(before + 1);
        expect(silenceUnprovided(systems)).toBe(1);
        expect(systems.map(emits)).toEqual([false, true, true]);
        expect(storyNeedCounters.byNeed[SORT_ENTRY_NEED]).toBe(before + 2);
        // A second pass over the marked data holds nothing new: what is held no longer draws.
        expect(orderHolds(systems, meshes, listed)).toEqual([null, null, null, null, null]);
    });

    it("the runtime lists neither hold as a feature", () => {
        expect([listed.has("sortDepth"), listed.has("depthEntry"), listed.has("orderEdge"), listed.has(EDGE_TIE_NEED), listed.has(EDGE_CROSS_NEED), listed.has(SORT_ENTRY_NEED)]).toEqual([false, false, false, false, false, false]);
        expect(SORT_ENTRY_NEED).toBe("sortEntry");
    });

    it("lists the members the holds are taken from: systems, then meshes", () => {
        expect(orderMembers([sys({ sort: 2, renderQueue: 3100, blendOps: [5, 1], entry: 7 }), point({ renderMode: "none", entry: 0 })], [mesh({ sort: 4, held: "meshCullFront" }), mesh({ queue: 2999, blend: [1, 1], entry: 4 })], listed)).toEqual([
            { sort: 2, queue: 3100, additive: true, drawn: true, entry: 7, plane: null, own: null, depth: null, fudge: 0, why: "space" },
            { sort: 0, queue: 3000, additive: false, drawn: false, entry: 0, plane: "0|0", own: 0, depth: -100, fudge: 0 },
            { sort: 4, queue: 3000, additive: false, drawn: false, entry: null, plane: null, own: null, depth: null, fudge: 0, why: "box" },
            { sort: 0, queue: 2999, additive: true, drawn: true, entry: 4, plane: null, own: null, depth: null, fudge: 0, why: "box" },
        ]);
    });
});

describe("the draw order of members equal on the keys before", () => {
    const k = (sort: number, queue: number, made?: number, entry?: number | null): DrawKey => ({ sort, queue, made, entry });
    const sign = (a: DrawKey, b: DrawKey) => [Math.sign(drawBefore(a, b)), Math.sign(drawBefore(b, a))];

    it("sorting order, then render queue, then the effect made first, then the entry rank, then the export index: each decides only when the earlier ones tie", () => {
        expect(sign(k(1, 4000, 9, 9), k(2, 3000, 0, 0))).toEqual([-1, 1]);
        expect(sign(k(2, 3000, 9, 9), k(2, 3100, 0, 0))).toEqual([-1, 1]);
        expect(sign(k(2, 3000, 4, 9), k(2, 3000, 5, 0))).toEqual([-1, 1]);
        expect(sign(k(2, 3000, 4, 7), k(2, 3000, 4, 8))).toEqual([-1, 1]);
        expect(sign(k(2, 3000, 4, 7), k(2, 3000, 4, 7))).toEqual([0, 0]);
        expect(sign({ ...k(2, 3000, 4, 7), at: 3 }, { ...k(2, 3000, 4, 7), at: 5 })).toEqual([-1, 1]);
        expect(sign({ ...k(2, 3000, 4, 8), at: 3 }, { ...k(2, 3000, 4, 7), at: 5 })).toEqual([1, -1]);
        expect(sign({ ...k(2, 3000, 4, 7), at: 3 }, k(2, 3000, 4, 7))).toEqual([1, -1]);
        expect(sign(k(-1, 3000), k(0, 3000))).toEqual([-1, 1]);
    });

    it("the renderer that enters the scene array first is drawn first, so under; one with no rank after those that have", () => {
        const tied = [k(0, 3000, 1, 52), k(0, 3000, 1, 8), k(0, 3000, 1, null), k(0, 3000, 1, 0), k(0, 3000, 1, 15)];
        expect([...tied].sort(drawBefore).map((x) => x.entry)).toEqual([0, 8, 15, 52, null]);
        expect(sign(k(0, 3000, 1, undefined), k(0, 3000, 1, 1e9))).toEqual([1, -1]);
        expect(sign(k(0, 3000, 1, null), k(0, 3000, 1, undefined))).toEqual([0, 0]);
    });

    it("members of two effects on one order and queue go by the order the effects were made, whatever their ranks", () => {
        const two = [k(181, 3000, 7, 0), k(181, 3000, 3, 99), k(182, 3000, 3, 5), k(181, 3000, 7, 1), k(181, 3000, 3, 4)];
        expect([...two].sort(drawBefore).map((x) => [x.sort, x.made, x.entry])).toEqual([
            [181, 3, 4],
            [181, 3, 99],
            [181, 7, 0],
            [181, 7, 1],
            [182, 3, 5],
        ]);
        expect(sign(k(0, 3000, undefined, 2), k(0, 3000, 0, 1))).toEqual([1, -1]);
        expect(sign(k(0, 3000, undefined, 1), k(0, 3000, 1, 0))).toEqual([-1, 1]);
    });
});

describe("the engine's depth key", () => {
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const real = (w: number) => new Float32Array(new Uint32Array([w]).buffer)[0];

    it("a renderer's world box centre and its sort depth are the engine's, bit for bit", () => {
        let n = 0;
        for (const r of fixture.rows) {
            const m = chainRows(r.chain);
            expect(Array.from(m, word), r.name).toEqual(r.matrix);
            const c = boxCentre(m, r.centre);
            expect(c.map(word), r.name).toEqual(r.box);
            const depth = sortDepth(r.view, c, r.fudge);
            expect(word(depth), r.name).toBe(r.depth);
            expect(depth, r.name).toBe(Math.fround(depth));
            n += 1;
        }
        expect(n).toBe(fixture.rows.length);
        expect(n).toBeGreaterThan(100);
        expect(fixture.rows.filter((r) => r.view[0] !== 0).length).toBeGreaterThan(20); // under a view row with every part
        expect(fixture.rows.filter((r) => r.matrix[8] << 1 !== 0 || r.matrix[9] << 1 !== 0).length).toBeGreaterThan(40); // chains tipped out of the screen plane
    });

    it("under the client's own chain above the root, at the reference canvas scale, a member's depth is the engine's", () => {
        const rows = fixture.rows.filter((r) => r.chain[r.chain.length - 2].scale[0] === CANVAS_SCALE && r.view.join() === "0,0,-1,-10");
        expect(rows.length).toBeGreaterThan(12);
        for (const r of rows) {
            const above = r.chain.slice(-4);
            expect(above.map((t) => [t.pos, t.rot, t.scale])).toEqual([
                [
                    [0, 0, 0],
                    [0, 0, 0, 1],
                    [1, 1, 1],
                ],
                [
                    [0, 0, 0],
                    [0, 0, 0, 1],
                    [1, 1, 1],
                ],
                [
                    [0, 0, 90],
                    [0, 0, 0, 1],
                    [CANVAS_SCALE, CANVAS_SCALE, CANVAS_SCALE],
                ],
                [
                    [0, 0, 0],
                    [0, 0, 0, 1],
                    [1, 1, 1],
                ],
            ]);
            const got = chainDepth(r.chain.slice(0, -4), r.centre, r.fudge);
            expect(word(got.depth as number), r.name).toBe(r.depth);
            expect(got.fudge).toBe(r.fudge);
            const level = boxCentre(chainRows(r.chain), r.centre)[2] === chainRows(r.chain)[11]; // the centre adds nothing to z that the sum keeps
            expect(r.box[2] === r.matrix[11], r.name).toBe(level); // so too in the engine's own words
            expect(got.plane, r.name).toBe(level ? `${chainRows(r.chain.slice(0, -4))[11]}|${r.fudge}` : null);
            expect(got.own, r.name).toBe(level ? chainRows(r.chain.slice(0, -4))[11] : null);
        }
        expect(rows.some((r) => chainDepth(r.chain.slice(0, -4), r.centre, r.fudge).plane === null)).toBe(true);
        expect(rows.some((r) => chainDepth(r.chain.slice(0, -4), r.centre, r.fudge).plane !== null)).toBe(true);
    });

    it("a centre known only to lie on the member's own plane has a depth under a level chain alone", () => {
        const rows = fixture.rows.filter((r) => r.chain[r.chain.length - 2].scale[0] === CANVAS_SCALE && r.view.join() === "0,0,-1,-10");
        let level = 0;
        for (const r of rows) {
            const got = chainDepth(r.chain.slice(0, -4), null, r.fudge);
            if (r.matrix[8] << 1 !== 0 || r.matrix[9] << 1 !== 0) expect(got, r.name).toEqual({ plane: null, own: null, depth: null, fudge: 0, why: "tipped" });
            else {
                level += 1;
                expect(got, r.name).toEqual(chainDepth(r.chain.slice(0, -4), [0, 0, 0], r.fudge));
                expect(got.plane).not.toBeNull();
            }
        }
        expect(level).toBeGreaterThan(4);
        expect(rows.length - level).toBeGreaterThan(3);
    });

    it("a member is on its own plane only when its centre adds nothing to z at the reference scale, and exactly", () => {
        const at = (z: number, centre: number[], x = 0, scale = [1, 1, 1]) => chainDepth([{ pos: [x, 0, z], rot: [0, 0, 0, 1], scale }], centre, 0);
        const offOneUp = at(1953.6597900390625, [0, 0, 0.00021186709636822343], -134.9012908935547, [1, 1, 1.8005139827728271]); // level at the reference scale, off it one step of the scale up
        const offTwoUp = at(2809.6806640625, [0, 0, 0.00016367500938940793], -170.17611694335938, [1, 1, 2.330653190612793]); // level up to one step up, off it two steps up
        const offAbove = at(1991.168212890625, [0, 0, 0.0003472548851277679], 16.916799545288086, [1, 1, 1.098529577255249]); // level at the reference scale and below, off it above
        const onBelow = at(2895.6396484375, [0, 0, 0.00029216601978987455], -188.9158477783203, [1, 1, 1.3056608438491821]); // off it at the reference scale, level one and two steps down
        const onOneUp = at(-1283.98388671875, [0, 0, 0.00021530089725274593], -6.81910514831543, [1, 1, 1.7717981338500977]); // off it at the reference scale, level one step up
        const withinTolerance = chainDepth([{ pos: [-46.48318099975586, 118.49140930175781, -9032.2958984375], rot: [0, 0, 0.8424106240272522, 0.5388361215591431], scale: [0.9748611450195312, 1.2872200012207031, 0.7906100749969482] }], [-12.523735046386719, 8.11235440778546e-5, 0.00011554161756066605], 0); // its z is -0.32 and the centre moves it by less than 1e-6, yet not by nothing
        for (const d of [offOneUp, offTwoUp, offAbove]) expect(d.plane).toBe(`${d.own}|0`);
        expect([offOneUp, offTwoUp, offAbove].map((d) => d.own)).toEqual([1953.6597900390625, 2809.6806640625, 1991.168212890625].map(Math.fround));
        for (const d of [onBelow, onOneUp, withinTolerance]) expect([d.plane, d.own]).toEqual([null, null]);
        expect(at(1953.6597900390625, [0, 0, 0], -134.9012908935547, [1, 1, 1.8005139827728271]).plane).toBe(`${Math.fround(1953.6597900390625)}|0`);
        expect([at(0, [0, 0, 0]).plane, at(0, [5, 7, 0]).plane]).toEqual(["0|0", "0|0"]);
    });

    it("of two draws on one order and queue the engine takes the smaller depth first, and so does the draw order for two depths that differ; equal ones go by entry", () => {
        const counts = [0, 0];
        for (const [a, b, first] of fixture.pairs) {
            const key = (depth: number, made: number, entry: number): DrawKey => ({ sort: 3, queue: 3000, depth: real(depth), made, entry });
            const engine = first === 0 ? -1 : 1;
            expect(Math.sign(drawBefore(key(a, 5, 1), key(b, 5, 2))), `${a} ${b}`).toBe(engine);
            if (a === b) expect(engine).toBe(-1);
            expect(Math.sign(drawBefore(key(a, 9, 9), key(b, 0, 0))), `${a} ${b}`).toBe(a === b ? 1 : engine);
            counts[a === b ? 0 : 1] += 1;
        }
        expect(counts).toEqual([30, 90]);
    });

    it("at every canvas scale run the port's depths are the engine's, and a pair is settled exactly when the engine's two depths differ at the reference scale, in the engine's order", () => {
        const identity = { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] };
        const above = (s: number) => [identity, identity, { pos: [0, 0, 90], rot: [0, 0, 0, 1], scale: [s, s, s] }, identity];
        const counts = { settled: 0, tied: 0, rows: 0 };
        const ways = new Map<string, number>();
        for (const p of fixture.spans) {
            const [a, b] = span(p.name);
            for (const [s, wa, wb, first] of p.at) {
                const got = [p.a, p.b].map((x) => word(sortDepth([0, 0, -1, -10], boxCentre(chainRows([...x.chain, ...above(s)]), x.centre), x.fudge)));
                expect(got, `${p.name} at ${s}`).toEqual([wa, wb]);
                expect(first, `${p.name} at ${s}`).toBe(real(wa) <= real(wb) ? 0 : 1);
                counts.rows += 1;
            }
            const ref = p.at.find((x) => x[0] === CANVAS_SCALE) as number[];
            expect(ref, p.name).toBeDefined();
            expect(
                [a.depth, b.depth].map((v) => word(v as number)),
                p.name,
            ).toEqual([ref[1], ref[2]]);
            const way = Math.sign(real(ref[1]) - real(ref[2]));
            ways.set(p.name, way);
            const settled = apart(a, b);
            expect(settled, p.name).toBe(way !== 0);
            expect(apart(b, a), p.name).toBe(settled);
            const key = (x: typeof a, made: number, entry: number): DrawKey => ({ sort: 3, queue: 3000, ...x, made, entry });
            expect(Math.sign(drawBefore(key(a, 5, 1), key(b, 5, 2))), p.name).toBe(settled ? way : -1);
            expect(Math.sign(drawBefore(key(a, 9, 9), key(b, 0, 0))), p.name).toBe(settled ? way : 1);
            expect(Math.sign(drawBefore(key(b, 5, 1), key(a, 5, 2))), p.name).toBe(settled ? -way : -1);
            counts[settled ? "settled" : "tied"] += 1;
        }
        expect(counts).toEqual({ settled: 211, tied: 11, rows: 1831 });
        const settled = (name: string) => apart(...(span(name) as [ReturnType<typeof chainDepth>, ReturnType<typeof chainDepth>]));
        for (const other of ["trail_06_2", "trail_01", "trail_03", "trail_05", "bg_01 (2)", "trail_04_1", "trail_1_3", "trail_07"]) expect(settled(`avg_amiya_attack_01: trail_04 / ${other}`), other).toBe(true);
        const dots = fixture.spans.filter((p) => p.name.startsWith("avg_060_red_dot_01"));
        expect([dots.length, dots.filter((p) => settled(p.name)).length]).toEqual([12, 12]);
        expect(["plane 0.001 against plane 0", "plane 0.002 against plane 0", "plane 0.003 against plane 0", "plane 0.004 against plane 0"].map(settled)).toEqual([true, true, true, true]);
        expect(["plane 3 against a fudge of -0.03", "plane 3 against a fudge of -0.02", "plane 100 against a fudge of -0.5", "plane 3 against a fudge of -0.5", "plane 300 against a fudge of -0.5", "plane 3 against a fudge of 1"].map(settled)).toEqual([false, true, true, true, true, true]);
        for (let i = 0; i < 5; i++) {
            const odd = fixture.spans.filter((p) => p.name.startsWith(`made, one strict way at four scales, a tie at scale ${i + 1} of 5`));
            expect([odd.length, settled(odd[0].name)], `scale ${i}`).toEqual([1, i !== 2]); // the third of those scales is the reference
        }
        expect([`plane ${50 * STEP} against plane 0`, `plane ${-50 * STEP} against plane 0`, `plane ${50 * STEP} against plane ${-50 * STEP}`].map(settled)).toEqual([false, false, false]); // rounded onto the canvas plane at the reference scale
        const far = fixture.spans.filter((p) => p.name.startsWith("made, far"));
        expect(far.every((p) => Math.abs(span(p.name)[0].depth as number) > 1000)).toBe(true);
        expect([far.length, far.filter((p) => settled(p.name)).length]).toEqual([30, 28]);
    });

    it("other screens sort some of those pairs otherwise: a tie at the reference scale parts elsewhere, a pair it parts ties or swaps elsewhere", () => {
        const T = { tiedHere: 0, partedHere: 0, tiedElsewhere: 0, swappedElsewhere: 0 };
        for (const p of fixture.spans) {
            const sign = (r: number[]) => Math.sign(real(r[1]) - real(r[2]));
            const here = sign(p.at.find((x) => x[0] === CANVAS_SCALE) as number[]);
            const there = p.at.filter((x) => x[0] !== CANVAS_SCALE).map(sign);
            if (here === 0 && there.some((w) => w !== 0)) T.tiedHere += 1;
            if (here !== 0 && there.some((w) => w === 0)) T.tiedElsewhere += 1;
            if (here !== 0 && there.some((w) => w === -here)) T.swappedElsewhere += 1;
            if (here !== 0) T.partedHere += 1;
        }
        expect(T).toEqual({ tiedHere: 11, partedHere: 211, tiedElsewhere: 24, swappedElsewhere: 1 });
        const at = (name: string) => (fixture.spans.find((p) => p.name === name) as { at: number[][] }).at.map((r) => [r[0], Math.sign(real(r[1]) - real(r[2]))]);
        expect(at("plane 3 against a fudge of -0.02").filter(([, w]) => w !== 1)).toEqual([
            [Math.fround(0.005), -1],
            [Math.fround(0.0066649531945586205), 0],
        ]); // the place puts the second farther at the reference scale; at half that scale the fudge wins, and between the two they tie
    });

    it("the depth decides after the queue and before the effect made first; a member with none falls through to the later keys", () => {
        const k = (sort: number, queue: number, depth: number | null | undefined, made: number, entry: number): DrawKey => ({ sort, queue, depth, made, entry });
        const sign = (a: DrawKey, b: DrawKey) => [Math.sign(drawBefore(a, b)), Math.sign(drawBefore(b, a))];
        expect(sign(k(1, 3000, -90, 0, 0), k(2, 3000, -100, 0, 0))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, -90, 0, 0), k(1, 3100, -100, 0, 0))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, -100, 9, 9), k(1, 3000, -90, 0, 0))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, -100, 1, 9), k(1, 3000, -100, 2, 0))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, null, 1, 0), k(1, 3000, -100, 2, 0))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, -90, 1, 0), k(1, 3000, undefined, 2, 0))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, null, 1, 3), k(1, 3000, null, 1, 4))).toEqual([-1, 1]);
        expect(sign(k(1, 3000, 0, 1, 0), k(1, 3000, -1, 2, 9))).toEqual([1, -1]); // a depth of zero is a depth, on either side
        expect(sign(k(1, 3000, 1, 1, 0), k(1, 3000, 0, 2, 9))).toEqual([1, -1]);
    });

    it("two equal depths decide nothing: the later keys do; two that differ at the reference scale decide, the smaller first, whatever another scale does", () => {
        const k = (depth: number, made: number, entry: number): DrawKey => ({ sort: 1, queue: 3000, depth, made, entry });
        const sign = (a: DrawKey, b: DrawKey) => [Math.sign(drawBefore(a, b)), Math.sign(drawBefore(b, a))];
        const seat = (of: ReturnType<typeof chainDepth>, made: number, entry: number): DrawKey => ({ sort: 1, queue: 3000, ...of, made, entry });
        const [tieA, tieB] = span("made, one strict way at four scales, a tie at scale 3 of 5 (far: a depth past 1000)"); // one depth at the reference scale, a step apart at the others
        expect(tieA.depth).toBe(tieB.depth);
        expect(sign(seat(tieA, 2, 0), seat(tieB, 1, 9))).toEqual([1, -1]);
        expect(sign(seat(tieA, 1, 5), seat(tieB, 1, 4))).toEqual([1, -1]);
        expect(sign(seat(tieB, 1, 5), seat(tieA, 1, 4))).toEqual([1, -1]);
        const [dot, beside] = span("made, one strict way at four scales, a tie at scale 1 of 5 (tipped, centre off it)"); // a step apart at the reference scale, one depth at a smaller scale
        const [near, far] = (dot.depth as number) > (beside.depth as number) ? [dot, beside] : [beside, dot];
        expect(sign(seat(near, 1, 0), seat(far, 2, 9))).toEqual([1, -1]);
        expect(sign(seat(far, 2, 9), seat(near, 1, 0))).toEqual([-1, 1]);
        expect(sign(k(-100.001, 1, 5), k(-100, 1, 4))).toEqual([-1, 1]);
        expect(sign(k(-100 - STEP, 2, 9), k(-100, 1, 0))).toEqual([-1, 1]); // one step apart: the farther first, before the effect made first
        expect(sign(k(-100, 2, 0), k(-100, 1, 0))).toEqual([1, -1]); // one depth: the effect made first
        expect(sign(k(-100, 1, 5), k(-100, 1, 4))).toEqual([1, -1]);
    });
});

describe("the draw order of every seat", () => {
    type Key = DrawKey & { name: string };
    const k = (name: string, depth: number | null, entry: number | null, over: Partial<DrawKey> = {}): Key => ({ name, sort: 0, queue: 3000, depth, made: 1, entry, ...over });
    const [level, hair] = span("plane 0.01 against plane 0"); // depths of -100 and -100.0001: 13 steps apart, and the engine sorts the farther first at every scale run
    const seat = (name: string, of: typeof level, entry: number): Key => ({ name, sort: 0, queue: 3000, ...of, made: 1, entry });
    const drawnAs = (keys: Key[]) => {
        const { places, cycles } = drawOrder(keys);
        const out: string[] = [];
        places.forEach((place, i) => {
            out[place] = keys[i].name;
        });
        return { order: out.join(" "), cycles: cycles.map((g) => g.map((i) => keys[i].name).join(" ")) };
    };

    it("a pair a depth settles goes by depth and every other pair by entry, where one sequence honours both", () => {
        expect(drawnAs([k("near", -100, 0), k("far", -105, 1)])).toEqual({ order: "far near", cycles: [] });
        expect([level.depth, Math.round((hair.depth as number) * 1e5) / 1e5]).toEqual([-100, -100.0001]);
        expect(drawnAs([seat("a", level, 2), seat("b", hair, 3), k("c", null, 1)])).toEqual({ order: "c b a", cycles: [] });
        expect(drawnAs([seat("a", level, 3), seat("b", hair, 2), k("c", null, 1)])).toEqual({ order: "c b a", cycles: [] });
        expect(drawnAs([k("near", -100, 0), k("far", -105, 1), k("loose", null, 2)])).toEqual({ order: "far near loose", cycles: [] });
        expect(drawnAs([k("loose", null, 0), k("near", -100, 1), k("far", -105, 2)])).toEqual({ order: "loose far near", cycles: [] });
        expect(drawnAs([k("near", -100, 0), k("mid", -102, 5), k("far", -105, 9), k("loose", null, 10)])).toEqual({ order: "far mid near loose", cycles: [] });
        expect(drawnAs([])).toEqual({ order: "", cycles: [] });
        expect(drawnAs([k("x", null, null), k("y", null, null), k("z", null, 0)])).toEqual({ order: "z x y", cycles: [] });
        expect(drawnAs([k("x", null, 0, { at: 4 }), k("y", null, 0, { at: 2 })])).toEqual({ order: "y x", cycles: [] });
        expect(drawnAs([k("late", -105, 0, { made: 2 }), k("early", -100, 9)])).toEqual({ order: "late early", cycles: [] });
    });

    it("where a depth pair and the entry order run in a ring the depth pair is kept and the members with no settled depth go as early as their entry rank allows; the group is listed", () => {
        const ring = [k("near", -100, 0), k("loose", null, 1), k("far", -105, 2)];
        expect(drawnAs(ring)).toEqual({ order: "loose far near", cycles: ["near loose far"] });
        expect(drawnAs([ring[2], ring[0], ring[1]])).toEqual({ order: "loose far near", cycles: ["near loose far"] });
        const above = [k("up near", -100, 0, { sort: 1 }), k("up far", -105, 1, { sort: 1 })];
        expect(drawnAs([...above, ...ring])).toEqual({ order: "loose far near up far up near", cycles: ["near loose far"] });
        const queued = ring.map((x) => ({ ...x, name: `q ${x.name}`, queue: 3100 }));
        expect(drawnAs([...queued, ...above, ...ring]).cycles).toEqual(["near loose far", "q near q loose q far"]);
        expect(drawnAs([k("near", -100, 0), k("loose", null, 1, { queue: 3001 }), k("far", -105, 2)])).toEqual({ order: "far near loose", cycles: [] });
        expect(drawnAs([k("near", -100, 0), k("loose", null, 1, { made: 2 }), k("far", -105, 2)])).toEqual({ order: "far near loose", cycles: [] });
        expect(drawnAs([k("a", null, 0), k("near", -100, 1), k("b", null, 2), k("far", -105, 3), k("c", null, 4)])).toEqual({ order: "a b far near c", cycles: ["a near b far c"] });
        // A chain of depths with members between: each waits for everything a depth puts behind it.
        expect(drawnAs([k("near", -100, 0), k("x", null, 1), k("mid", -102, 2), k("y", null, 3), k("far", -105, 4), k("z", null, 5)])).toEqual({ order: "x y far mid near z", cycles: ["near x mid y far z"] });
        expect(drawnAs([seat("near", level, 0), seat("hair", hair, 1), k("far", -105, 2)])).toEqual({ order: "far hair near", cycles: [] });
        expect(drawnAs([seat("near", level, 0), k("loose", null, 1), seat("hair", hair, 2)])).toEqual({ order: "loose hair near", cycles: ["near loose hair"] });
        expect(drawnAs([k("far", -105, 0), k("loose", null, 1), k("near", -100, 2)])).toEqual({ order: "far loose near", cycles: [] });
        const endless = { depth: Number.POSITIVE_INFINITY };
        expect(drawnAs([k("same", null, 0, endless), k("other", null, 1, endless)])).toEqual({ order: "same other", cycles: [] });
    });

    it("never hands the sort a comparison that is not one order; every pair a depth settles is drawn by depth, every group is one sequence, and each place goes to the earliest entry no settled depth holds back", () => {
        let seed = 7;
        const pick = <T>(of: readonly T[]): T => {
            seed = (seed * 48271) % 2147483647;
            return of[seed % of.length];
        };
        const leads = (keys: DrawKey[], i: number, j: number) => (drawBefore(keys[i], keys[j]) || i - j) < 0;
        const totals = { rings: 0, whole: 0, byDepth: 0, sorts: 0, kept: 0, gaveWay: 0 };
        for (let run = 0; run < 400; run++) {
            const keys: (DrawKey & { depth: number | null })[] = Array.from({ length: pick([2, 3, 5, 8, 12]) }, (_, at) => {
                const [sort, queue, depth] = [pick([0, 0, 0, 1]), pick([3000, 3000, 3000, 3100]), pick([null, -100, -100 - STEP, -100.5, -101])];
                return { sort, queue, depth, made: pick([1, 1, 1, 2]), entry: pick([null, 0, 1, 2, 3, 4, 5, 6]), at };
            });
            const sorts: [number[], (a: number, b: number) => number][] = [];
            const real = Array.prototype.sort;
            const spy = vi.spyOn(Array.prototype, "sort").mockImplementation(function (this: number[], by?: (a: number, b: number) => number) {
                if (by) sorts.push([[...this], by]);
                return real.call(this, by);
            } as never);
            const { places, cycles } = drawOrder(keys);
            spy.mockRestore();
            for (const [list, by] of sorts)
                for (const a of list)
                    for (const b of list) {
                        expect(Math.sign(by(a, b)) + Math.sign(by(b, a))).toBe(0);
                        for (const c of list) if (by(a, b) < 0 && by(b, c) < 0) expect(by(a, c)).toBeLessThan(0);
                    }
            totals.sorts += sorts.length;
            expect([...places].sort((a, b) => a - b)).toEqual(keys.map((_, i) => i));
            const ringed = new Set(cycles.flat());
            const all = keys.map((_, i) => i);
            for (const i of all)
                for (const j of all) {
                    if (i === j) continue;
                    const same = keys[i].sort === keys[j].sort && keys[i].queue === keys[j].queue;
                    expect(ringed.has(i) && same).toBe(ringed.has(j) && same);
                    if (!same) expect(places[i] < places[j]).toBe(keys[i].sort - keys[j].sort < 0 || (keys[i].sort === keys[j].sort && keys[i].queue < keys[j].queue));
                    else if (!ringed.has(i)) expect(places[i] < places[j]).toBe(leads(keys, i, j));
                    else if (apart(keys[i], keys[j])) {
                        expect(places[i] < places[j]).toBe((keys[i].depth as number) < (keys[j].depth as number));
                        totals.kept += 1;
                    } else if (places[i] < places[j] !== leads(keys, i, j)) totals.gaveWay += 1;
                    if (same && !ringed.has(i) && leads(keys, i, j) !== (drawBefore({ ...keys[i], depth: null }, { ...keys[j], depth: null }) || i - j) < 0) totals.byDepth += 1;
                }
            const groups = new Map<string, number[]>();
            for (const i of all) groups.set(`${keys[i].sort}:${keys[i].queue}`, [...(groups.get(`${keys[i].sort}:${keys[i].queue}`) ?? []), i]);
            for (const g of groups.values()) {
                const loop = g.some((a) => g.some((b) => g.some((c) => leads(keys, a, b) && leads(keys, b, c) && leads(keys, c, a))));
                expect(ringed.has(g[0]), JSON.stringify(g.map((i) => keys[i]))).toBe(loop);
                totals[loop ? "rings" : "whole"] += 1;
                const left = [...g].sort((a, b) => drawBefore({ ...keys[a], depth: null }, { ...keys[b], depth: null }) || a - b);
                for (const at of [...g].sort((a, b) => places[a] - places[b])) {
                    const free = left.filter((k) => !left.some((o) => apart(keys[o], keys[k]) && (keys[o].depth as number) < (keys[k].depth as number)));
                    expect(at).toBe(free[0]);
                    left.splice(left.indexOf(at), 1);
                }
            }
            expect(cycles.length).toBe([...groups.values()].filter((g) => ringed.has(g[0])).length);
        }
        expect(totals.sorts).toBe(400);
        expect([totals.rings, totals.whole, totals.byDepth, totals.kept, totals.gaveWay]).toEqual([69, 923, 1050, 1022, 266]);
    });
});

describe("a member on or across a canvas its band is drawn beside", () => {
    const word = (w: number) => new Float32Array(new Uint32Array([w]).buffer)[0];
    const bitsOf = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const open = { floor: Number.NEGATIVE_INFINITY, ceiling: Number.POSITIVE_INFINITY, ceilingCanvas: true };
    const at = (sort: number, depth?: number, over: Partial<DrawKey> = {}): DrawKey => ({ sort, queue: 3000, ...(depth === undefined ? {} : { depth }), ...over });

    it("the engine sorts a canvas batch as a renderer: the same layering key on one layer and order, a box centre's depth, no fudge", () => {
        expect(canvasBatch.keys).toHaveLength(150);
        for (const k of canvasBatch.keys) {
            expect([k.canvas, k.group, k.fudge]).toEqual([k.renderer, 0xfffff000, 0]);
            expect(k.canvas).toBe(((((k.layer & 0xffff) << 16) ^ 0x80000000) >>> 0) + ((k.order + 0x8000) & 0xffff));
        }
        const flat = canvasBatch.depths.filter((d) => d.lo[2] === 0 && d.hi[2] === 0);
        expect([canvasBatch.depths.length, flat.length]).toEqual([80, 40]);
        for (const d of canvasBatch.depths) expect(bitsOf(sortDepth([0, 0, -1, -10], d.centre.map(word), 0))).toBe(d.depth);
        expect(new Set(flat.map((d) => word(d.depth)))).toEqual(new Set([-100]));
        expect(flat.filter((d) => d.scale === CANVAS_SCALE).length).toBe(8); // at the reference scale too
    });

    it("draws it on a canvas's order where the engine's comparison puts it on the side of the canvas the stage draws it", () => {
        const T = { pairs: 0, byDepth: 0 };
        for (const p of canvasBatch.pairs) {
            const key = at(p.order, word(p.depth));
            const over = { ...open, ceiling: p.canvasOrder };
            const under = { ...open, floor: p.canvasOrder };
            T.pairs += 1;
            T.byDepth += p.order === p.canvasOrder ? 1 : 0;
            expect(edgeHold(key, over) === null, JSON.stringify(p)).toBe(p.first === "renderer");
            expect(edgeHold(key, under) === null, JSON.stringify(p)).toBe(p.first === "canvas");
        }
        expect(T).toEqual({ pairs: 160, byDepth: 95 });
    });

    it("holds it under the reason the stage cannot follow: a canvas on its order with no settled depth, or what is drawn across it", () => {
        const canvasAt = { ...open, ceiling: 190 };
        expect([at(189), at(190), at(191)].map((k) => edgeHold(k, canvasAt))).toEqual([null, EDGE_TIE_NEED, EDGE_CROSS_NEED]);
        expect([at(190, -100.5), at(190, -100), at(190, -99.5), at(190, -100.5, { queue: 3100 }), at(190, -100 - STEP), at(190, -100 + STEP)].map((k) => edgeHold(k, canvasAt))).toEqual([null, EDGE_TIE_NEED, EDGE_CROSS_NEED, EDGE_TIE_NEED, null, EDGE_CROSS_NEED]); // a step either side of the canvas plane is a side
        expect([at(190), at(190, -100.5)].map((k) => edgeHold(k, { ...canvasAt, ceilingCanvas: false }))).toEqual([EDGE_CROSS_NEED, EDGE_CROSS_NEED]); // another effect's order or a panel of no known order
        const picture = { ...open, floor: 10 };
        expect([at(9), at(10), at(10, -99.5), at(10, -100.5), at(11), at(10, -100), at(10, -100 + STEP), at(10, -100 - STEP)].map((k) => edgeHold(k, picture))).toEqual([EDGE_CROSS_NEED, EDGE_TIE_NEED, null, EDGE_CROSS_NEED, null, EDGE_TIE_NEED, null, EDGE_CROSS_NEED]);
        expect(edgeHold(at(5), open)).toBeNull();
        // Depths from the files: a mesh a tenth of a unit behind its node, and a system on the plane.
        const behind = chainDepth([{ pos: [0, 0, 0.1], rot: [0, 0, 0, 1], scale: [1, 1, 1] }], [0, 0, 0], 0);
        const level = chainDepth([{ pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }], [0, 0, 0], 0);
        const fudged = chainDepth([{ pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }], [0, 0, 0], 2 ** -10);
        const hair = chainDepth([{ pos: [0, 0, 50 * STEP], rot: [0, 0, 0, 1], scale: [1, 1, 1] }], [0, 0, 0], 0); // rounded onto the plane at the reference scale
        const step = chainDepth([{ pos: [0, 0, 51 * STEP], rot: [0, 0, 0, 1], scale: [1, 1, 1] }], [0, 0, 0], 0); // a step behind it
        expect([behind, level, fudged, hair, step].map((d) => edgeHold({ sort: 190, queue: 3000, depth: d.depth }, canvasAt))).toEqual([null, EDGE_TIE_NEED, null, EDGE_TIE_NEED, null]);
    });
});
