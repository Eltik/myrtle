import { describe, expect, it } from "vitest";
import type { ILoadedParticles } from "#/components/operators/detail/impl/components/dynillust/particles";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const PIXI = await import("pixi.js");
const { unrouted } = await import("./effectStage");
const { drawOrder: placed } = await import("./lawNeeds");
const seatOrder = (keys: Parameters<typeof placed>[0]) => placed(keys).places;

type Keys = { sort?: number; renderQueue?: number; entry?: number; zRel?: number | null };

function loadedWith(sorts: number[], behind: number[], extra: Keys[] = [], probed: number[] = sorts.map((_, i) => i), haze: number[] = [], wash: number[] = []) {
    const [background, foreground, hazeBehind, washed] = [0, 1, 2, 3].map(() => new PIXI.Container());
    const boxes = sorts.map((_, i) => Object.assign(new PIXI.Container(), { name: `s${i}` }));
    for (const [i, c] of boxes.entries()) (haze.includes(i) ? hazeBehind : wash.includes(i) ? washed : behind.includes(i) ? background : foreground).addChild(c);
    const loaded = {
        data: { systems: sorts.map((sort, i) => ({ sort, ...extra[i] })) },
        background,
        foreground,
        hazeBehind,
        backdropWashes: [new PIXI.Container(), washed],
        probe: () => probed.map((sys) => ({ sys, x: boxes[sys].position.x })),
    } as unknown as ILoadedParticles;
    return { loaded, boxes };
}

/** The stage's draw of one effect: each emitter's container seated by its system's keys. */
const drawOrder = (loaded: ILoadedParticles) => {
    const seated = unrouted(loaded);
    const systems = loaded.data.systems as Keys[];
    const places = seatOrder(seated.map(([, sys]) => ({ sort: systems[sys].sort ?? 0, queue: systems[sys].renderQueue ?? 3000, made: 1, entry: systems[sys].entry, at: sys })));
    return seated
        .map(([c], i) => [places[i], c.name] as const)
        .sort((a, b) => a[0] - b[0])
        .map(([, name]) => name);
};

describe("a story effect's emitters draw in Unity's sorting order", () => {
    it("avg_071_light_01: the sort -1 pair stays first and glow 01 (sort 30) draws over kira (3) and dot 02 (2)", () => {
        const { loaded, boxes } = loadedWith([1, 30, 3, 2, -1, -1], [4, 5]);
        boxes[2].position.x = 17;
        expect(unrouted(loaded).map(([c, sys]) => [c.name, sys])).toEqual([
            ["s4", 4],
            ["s5", 5],
            ["s0", 0],
            ["s1", 1],
            ["s2", 2],
            ["s3", 3],
        ]);
        expect(drawOrder(loaded)).toEqual(["s4", "s5", "s0", "s3", "s2", "s1"]);
        expect(boxes.map((c) => c.position.x)).toEqual([0, 0, 17, 0, 0, 0]);
    });

    it("within one sort and queue the entry rank orders, whatever route the runtime gave; the export index where the files give none", () => {
        expect(drawOrder(loadedWith([0, 0, 0], [2], [{ entry: 5 }, { entry: 2 }, { entry: 9 }]).loaded)).toEqual(["s1", "s0", "s2"]);
        expect(drawOrder(loadedWith([0, 0, 0], [0], [{ entry: 5 }, { entry: 2 }, { entry: 1 }]).loaded)).toEqual(["s2", "s1", "s0"]);
        expect(drawOrder(loadedWith([0, 0, 0], [2]).loaded)).toEqual(["s0", "s1", "s2"]);
        expect(drawOrder(loadedWith([0, 0, 0], [], [{}, { entry: 40 }, {}]).loaded)).toEqual(["s1", "s0", "s2"]);
    });

    it("orders an effect whose emitters are all in the foreground by sort, not by system order", () => {
        const { loaded } = loadedWith([5, 1, 3], []);
        expect(drawOrder(loaded)).toEqual(["s1", "s2", "s0"]);
        expect(seatOrder([5, 1, 3].map((sort, at) => ({ sort, queue: 3000, at })))).toEqual([2, 0, 1]);
    });

    it("within one sort and queue the farther member is first: the smaller depth, before the effect made first and the entry rank", () => {
        const k = (depth: number | null, made: number, entry: number, at: number) => ({ sort: 2, queue: 3000, depth, made, entry, at });
        expect(seatOrder([k(-100, 1, 0, 0), k(-100.5, 2, 9, 1), k(-99, 1, 1, 2), k(-100, 1, 5, 3)])).toEqual([1, 0, 3, 2]);
        expect(seatOrder([k(null, 2, 0, 0), k(-100.5, 1, 9, 1)])).toEqual([1, 0]);
        expect(seatOrder([k(-100.5, 2, 0, 0), k(null, 1, 9, 1)])).toEqual([1, 0]);
        expect(seatOrder([{ ...k(-99, 1, 0, 0), queue: 2999 }, k(-100.5, 1, 0, 1)])).toEqual([0, 1]);
    });

    it("equal depths settle nothing and the entry rank orders; in a ring of depth and entry pairs the depth pair is kept", () => {
        const k = (depth: number | null, entry: number, at: number) => ({ sort: 2, queue: 3000, depth, made: 1, entry, at });
        expect(seatOrder([k(-100, 0, 0), k(-100, 1, 1)])).toEqual([0, 1]);
        expect(seatOrder([k(-100, 1, 0), k(-100, 0, 1)])).toEqual([1, 0]);
        expect(seatOrder([k(-100, 0, 0), k(-100.00001, 1, 1)])).toEqual([1, 0]); // a step apart
        expect(seatOrder([k(-100, 0, 0), k(-100.0001, 1, 1)])).toEqual([1, 0]);
        expect(seatOrder([k(-100, 0, 0), k(-100.25, 1, 1)])).toEqual([1, 0]);
        expect(seatOrder([k(-100, 0, 0), k(-105, 1, 1), k(null, 2, 2)])).toEqual([1, 0, 2]);
        expect(seatOrder([k(-100, 0, 0), k(null, 1, 1), k(-105, 2, 2)])).toEqual([2, 0, 1]);
        expect(seatOrder([k(-100, 0, 0), k(null, 1, 1), k(-105, 2, 2), { ...k(-100, 0, 3), sort: 3 }, { ...k(-105, 1, 4), sort: 3 }])).toEqual([2, 0, 1, 4, 3]);
    });

    it("an older export's own depth of the emitter orders nothing: the engine reads the depth of the bounds", () => {
        const { loaded } = loadedWith([0, 0, 0, 1], [], [{ zRel: -2 }, { zRel: 5 }, { zRel: null }, { zRel: 50 }]);
        expect(drawOrder(loaded)).toEqual(["s0", "s1", "s2", "s3"]);
    });

    it("puts a lower render queue first within one sort, and a lower sort first whatever the queue", () => {
        const { loaded } = loadedWith([0, 0, 0, -1], [], [{ renderQueue: 3100 }, { renderQueue: 3000 }, {}, { renderQueue: 4000 }]);
        expect(drawOrder(loaded)).toEqual(["s3", "s1", "s2", "s0"]);
    });

    it("gives a container the runtime reports no system for the first one, and an effect that draws nothing no seat", () => {
        expect(unrouted(loadedWith([4, 2, 9], [], [], [1, 2]).loaded).map(([c, sys]) => [c.name, sys])).toEqual([
            ["s0", 0],
            ["s1", 1],
            ["s2", 2],
        ]);
        expect(unrouted(loadedWith([4, 2], [], [], [1, 0]).loaded).map(([c, sys]) => [c.name, sys])).toEqual([
            ["s0", 0],
            ["s1", 1],
        ]);
        expect(unrouted(loadedWith([], []).loaded)).toEqual([]);
        // Whatever route the runtime gave: behind the scene, behind the character, a backdrop wash, in front.
        expect(unrouted(loadedWith([0, 0, 0, 0], [1], [], [0, 1, 2, 3], [3], [2]).loaded).map(([c, sys]) => [c.name, sys])).toEqual([
            ["s3", 3],
            ["s1", 1],
            ["s2", 2],
            ["s0", 0],
        ]);
    });
});

describe("the seats of a stage", () => {
    it("systems and meshes take one sequence: order, queue, entry rank, with the export index last", () => {
        const keys = [
            { sort: 2, queue: 3000, entry: 9, at: 0 },
            { sort: 3, queue: 2600, entry: 0, at: 1 },
            { sort: 2, queue: 3100, entry: 1, at: 2 },
            { sort: 2, queue: 3000, entry: 4, at: 5 },
            { sort: 2, queue: 3001, entry: 2, at: 6 },
            { sort: 3, queue: 3000, entry: 3, at: 7 },
        ];
        expect(seatOrder(keys)).toEqual([1, 4, 3, 0, 2, 5]);
        expect(seatOrder([])).toEqual([]);
        expect(
            seatOrder([
                { sort: 0, queue: 3000, at: 7 },
                { sort: 0, queue: 3000, at: 3 },
                { sort: 0, queue: 3000, entry: 90, at: 9 },
                { sort: 0, queue: 3000, at: 5 },
            ]),
        ).toEqual([3, 1, 0, 2]);
        expect(
            seatOrder([
                { sort: 0, queue: 3000, entry: 1, at: 0 },
                { sort: 0, queue: 3000, entry: 0, at: 1 },
            ]),
        ).toEqual([1, 0]);
    });

    it("the members of two effects interleave by order and queue, and tie by the effect made first before any rank or index", () => {
        const a = (sort: number, entry: number, at: number) => ({ sort, queue: 3000, made: 4, entry, at });
        const b = (sort: number, entry: number, at: number) => ({ sort, queue: 3000, made: 2, entry, at });
        expect(seatOrder([a(181, 0, 0), a(183, 1, 1), b(182, 0, 0), b(181, 9, 1), b(184, 2, 2)])).toEqual([1, 3, 2, 0, 4]);
    });
});
