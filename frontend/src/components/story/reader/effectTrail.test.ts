import { describe, expect, it } from "vitest";
import { type TrailBlock, type TrailPoint, trailLine, trailRecip, trailRibbon, trailStep, trailTint, trailWidth } from "./effectTrail";
import engine from "./effectTrail.width.fixture.json";

const block: TrailBlock = {
    minVertexDistance: 0.1,
    emitting: true,
    width: [
        [0, 1, -1, -1],
        [1, 0, -1, -1],
    ],
    colors: [
        [0, 1, 1, 1],
        [1, 0, 0.5, 1],
    ],
    alphas: [
        [0, 0],
        [0.25, 1],
        [1, 1],
    ],
    unit: 100,
    peak: 1,
    eye: 99.7,
};

describe("TrailRenderer points", () => {
    it("adds a point only past the minimum distance, and always the first", () => {
        const pts: TrailPoint[] = [];
        trailStep(pts, [0, 0, 0], 1, 3, 10, true);
        trailStep(pts, [10, 0, 0], 1.1, 3, 10, true);
        expect(pts.length).toBe(1);
        trailStep(pts, [10.01, 0, 0], 1.2, 3, 10, true);
        expect(pts.map((p) => p.x)).toEqual([0, 10.01]);
        trailStep(pts, [10.01, 0, 0], 1.3, 3, 0, true);
        expect(pts.length).toBe(2);
        trailStep(pts, [10.01, 0, 1e-3], 1.4, 3, 0, true);
        expect(pts.length).toBe(3);
    });

    it("keeps the oldest point until the one after it has outlived the trail time", () => {
        const pts: TrailPoint[] = [];
        trailStep(pts, [0, 0, 0], 0, 1, 0, true);
        trailStep(pts, [1, 0, 0], 0.5, 1, 0, true);
        trailStep(pts, [2, 0, 0], 1.2, 1, 0, true);
        expect(pts.map((p) => p.t)).toEqual([0, 0.5, 1.2]);
        trailStep(pts, [2, 0, 0], 1.6, 1, 0, true);
        expect(pts.map((p) => p.t)).toEqual([0.5, 1.2]);
        trailStep(pts, [2, 0, 0], 2.1, 1, 0, true);
        expect(pts.map((p) => p.t)).toEqual([0.5, 1.2]);
        trailStep(pts, [2, 0, 0], 2.25, 1, 0, true);
        expect(pts).toEqual([]);
        trailStep(pts, [2, 0, 0], 2.3, 1, 0, true);
        expect(pts.map((p) => p.t)).toEqual([2.3]);
    });

    it("runs from the node to the oldest point, the oldest pulled in by its overtime", () => {
        const pts: TrailPoint[] = [
            { x: 0, y: 0, z: 0, t: 0, on: true },
            { x: 10, y: 0, z: 0, t: 0.5, on: true },
        ];
        const line = trailLine(pts, [30, 0, 0], 1.25, 1, true);
        expect(line.map((p) => p.x)).toEqual([30, 10, 5]);
        expect(trailLine(pts, [30, 0, 0], 0.9, 1, true)[2].x).toBe(0);
        expect(trailLine(pts.slice(1), [30, 0, 0], 9, 1, true).map((p) => p.x)).toEqual([30, 10]);
        expect(trailLine([], [30, 0, 0], 1, 1, true)).toEqual([]);
    });
});

describe("TrailRenderer ribbon", () => {
    const at = (x: number, y: number, z = 0): TrailPoint => ({ x, y, z, t: 0, on: true });
    const line: TrailPoint[] = [at(0, 0), at(30, 0), at(30, -10)];
    const taper: TrailBlock = {
        ...block,
        width: [
            [0, 1, -0.5, -0.5],
            [1, 0.5, -0.5, -0.5],
        ],
    };
    const near = (got: Float32Array | undefined, want: number[], digits: number) => {
        expect(got?.length).toBe(want.length);
        want.forEach((v, i) => {
            expect(got?.[i]).toBeCloseTo(v, digits);
        });
    };

    it("reads width, colour and U at the share of the length from the node, V = 1 on the left of the travel", () => {
        const r = trailRibbon(line, block, 0.2);
        if (!r) throw new Error("no ribbon");
        near(r.uv, [0, 1, 0, 0, 0.75, 1, 0.75, 0, 1, 1, 1, 0], 6);
        expect(Math.hypot(r.pos[0] - r.pos[2], r.pos[1] - r.pos[3])).toBeCloseTo(20, 4);
        expect(r.pos[1]).toBeGreaterThan(r.pos[3]);
        expect(Array.from(r.col.slice(0, 4))).toEqual([1, 1, 1, 0]);
        expect(Array.from(r.col.slice(8, 12))).toEqual([64, 159, 255, 255].map((v) => Math.fround(v / 255)));
        expect(Array.from(r.idx)).toEqual([0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4]);
    });

    it("a segment shorter than the full width shares one side vector with the segment before it", () => {
        const r = trailRibbon(line, block, 0.2);
        if (!r) throw new Error("no ribbon");
        const across = (i: number) => [r.pos[i * 4] - r.pos[i * 4 + 2], r.pos[i * 4 + 1] - r.pos[i * 4 + 3]];
        const [head, mid, end] = [across(0), across(1), across(2)];
        expect(Math.hypot(mid[0], mid[1])).toBeCloseTo(trailWidth(block.width, 0.75) * 0.2 * 100, 4);
        expect(mid[0] / mid[1]).toBeCloseTo(-1, 4);
        expect(head[0] / head[1]).toBeCloseTo(-1, 4);
        expect(end).toEqual([0, 0]);
    });

    it("an interior point sits on the miter of its two segments, an end on its own segment's side", () => {
        const r = trailRibbon([at(0, 0), at(100, 0), at(100, -100)], { ...block, width: [[0, 1, 0, 0]] }, 0.2);
        near(r?.pos, [0, 10, 0, -10, 90, 10, 110, -10, 90, 100, 110, 100], 2);
    });

    it("joins a bent line as the engine does: blended short segments, the miter and its limit", () => {
        const r = trailRibbon([at(0, 0), at(120, 0), at(120, -90), at(20, -80), at(15, -78), at(200, -60)], taper, 0.2);
        near(r?.pos, [0, 10, 0, -10, 111.196, 8.804, 128.804, -8.804, 112.093, 79.93, 127.907, 100.07, 21.642, 73.292, 18.358, 86.708, 35.504, 79.47, -5.504, 76.53, 200.484, 64.977, 199.516, 55.024], 2);
        near(
            r?.uv.filter((_, i) => i % 4 === 0),
            [0, 0.23916, 0.41853, 0.61882, 0.62955, 1],
            4,
        );
    });

    it("turns each segment's side to the eye, so a run in depth away from the axis leans", () => {
        const r = trailRibbon([at(300, 200), at(380, 200, 400), at(460, 260, 400)], taper, 0.3);
        near(r?.pos, [298.241, -185.103, 301.759, -214.897, 382.513, -190.664, 377.487, -209.336, 464.5, -254, 455.5, -266], 2);
        const flat = trailRibbon([at(300, 200), at(380, 200), at(460, 260)], taper, 0.3);
        expect(flat?.pos[0]).toBeCloseTo(300, 4);
    });

    it("fades the miter of a near-straight joint toward the plain side, as the engine does", () => {
        const r = trailRibbon([at(0, 0), at(120, 0), at(240, 7), at(360, 23)], { ...block, width: [[0, 1, 0, 0]] }, 1);
        near(r?.pos, [1.1622, 49.9865, -1.1622, -49.9865, 121.3209, 49.9828, 118.6792, -49.9828, 243.6829, 42.8642, 236.3171, -56.8642, 364.6963, 26.779, 355.3037, -72.779], 2);
    });

    it("keeps the eye a hundredth of a unit off the camera's axis on each side, so a run in depth beside the axis has a side", () => {
        const r = trailRibbon([at(0.2, 0.4), at(0.2, 0.4, 200), at(90, 50, 200)], { ...block, width: [[0, 1, 0, 0]] }, 0.3);
        near(r?.pos, [-10.4066, -11.0066, 10.8066, 10.2066, -35.759, 26.6546, 36.159, -27.4546, 97.2523, -36.8697, 82.7477, -63.1303], 2);
    });

    it("a point standing on its neighbour takes the direction of the next segment that has length", () => {
        const r = trailRibbon([at(30, 0), at(30, 0), at(30, -10)], { ...block, width: [[0, 1, 0, 0]] }, 0.2);
        near(r?.pos.slice(0, 8), [20, 0, 40, 0, 20, 0, 40, 0], 3);
    });

    it("draws nothing for a line with no length, and no width where the trail was not emitting", () => {
        expect(trailRibbon([line[0], { ...line[0] }], block, 1)).toBeNull();
        expect(trailRibbon([line[0]], block, 1)).toBeNull();
        const r = trailRibbon([line[0], { ...line[1], on: false }], block, 1);
        expect(Math.hypot((r?.pos[4] ?? 1) - (r?.pos[6] ?? 0), (r?.pos[5] ?? 1) - (r?.pos[7] ?? 0))).toBe(0);
    });
});

describe("TrailRenderer width curve", () => {
    it("reads the curve as the engine's cached cubic does, bit for bit", () => {
        let n = 0;
        for (const c of engine.curves) {
            c.at.forEach((t, i) => {
                expect(trailWidth(c.keys, t), `${JSON.stringify(c.keys)} at ${t}`).toBe(c.width[i]);
                n++;
            });
        }
        expect(n).toBeGreaterThan(170);
    });

    it("holds the first key before it and the last key from its time on, and one key everywhere", () => {
        const keys = [
            [0.25, 0.5, 2, 2],
            [0.75, 1.5, -1, -1],
        ];
        expect([trailWidth(keys, 0), trailWidth(keys, 0.2499), trailWidth(keys, 0.75), trailWidth(keys, 1)]).toEqual([0.5, 0.5, 1.5, 1.5]);
        expect(trailWidth(keys, 0.25)).toBe(0.5);
        expect(trailWidth([[0.3, 0.7, 5, 5]], 0.9)).toBe(0.7);
        expect(trailWidth([], 0.5)).toBe(0);
    });

    it("takes the segment of the last key at or before the time", () => {
        const keys = [
            [0, 0, 0, 4],
            [0.5, 1, 0, -4],
            [1, 0, 0, 0],
        ];
        expect(trailWidth(keys, 0.5)).toBe(1);
        expect(trailWidth(keys, 0.625)).toBe(0.5625);
        expect(trailWidth(keys, 0.125)).toBe(0.4375);
    });

    it("takes the reciprocal of the length as the builder does, the estimate refined twice", () => {
        expect(trailRecip(8)).toBe(0.125);
        expect(trailRecip(Math.fround(0.3))).toBe(3.3333330154418945);
    });

    it("lays the engine's ribbon: U from the running length times that reciprocal, unclamped, and the width read at its clamp", () => {
        let n = 0;
        for (const c of engine.ribbons) {
            const data: TrailBlock = { ...block, width: c.keys, peak: Math.max(...c.keys.map((k) => k[1])) };
            const r = trailRibbon(
                c.pts.map((p) => ({ x: p[0], y: p[1], z: p[2], t: 0, on: true })),
                data,
                c.mul,
            );
            if (!r) throw new Error("no ribbon");
            c.pts.forEach((_, i) => {
                expect(r.uv[i * 4]).toBe(Math.fround(c.u[i]));
                expect(r.uv[i * 4 + 2]).toBe(Math.fround(c.u[i]));
                expect(Math.abs(r.pos[i * 4] - c.left[i][0])).toBeLessThan(2e-4);
                expect(Math.abs(r.pos[i * 4 + 1] - c.left[i][1])).toBeLessThan(2e-4);
                expect(Math.abs(r.pos[i * 4 + 2] - c.right[i][0])).toBeLessThan(2e-4);
                expect(Math.abs(r.pos[i * 4 + 3] - c.right[i][1])).toBeLessThan(2e-4);
                n++;
            });
        }
        expect(n).toBe(50);
        expect(engine.ribbons.some((c) => c.u.some((u) => u > 1))).toBe(true);
    });
});

describe("TrailRenderer colours", () => {
    const engine = [
        [
            [
                [0.0, 1.0, 1.0, 1.0],
                [1.0, 1.0, 1.0, 1.0],
            ],
            [
                [0.0, 0.0],
                [0.05000381475547418, 1.0],
                [1.0, 0.0],
            ],
            [0.1041666641831398, 0.25, 0.3958333432674408, 0.5416666865348816, 0.6875, 0.8333333134651184, 0.9791666865348816],
            [
                [255, 255, 255, 240],
                [255, 255, 255, 201],
                [255, 255, 255, 162],
                [255, 255, 255, 123],
                [255, 255, 255, 84],
                [255, 255, 255, 45],
                [255, 255, 255, 6],
            ],
        ],
        [
            [
                [0.13530174715800716, 1.0, 1.0, 1.0],
                [0.9852903028915847, 0.1985294222831726, 0.1985294222831726, 0.1985294222831726],
            ],
            [
                [0.4500038147554742, 0.47843137383461],
                [1.0, 0.0],
            ],
            [0.1041666641831398, 0.25, 0.3958333432674408, 0.5416666865348816, 0.6875, 0.8333333134651184, 0.9791666865348816],
            [
                [255, 255, 255, 122],
                [227, 227, 227, 122],
                [192, 192, 192, 122],
                [157, 157, 157, 102],
                [122, 122, 122, 69],
                [87, 87, 87, 37],
                [52, 52, 52, 5],
            ],
        ],
    ] as [number[][], number[][], number[], number[][]][];

    it("reads each gradient track as the engine does and hands the vertex its byte", () => {
        let n = 0;
        for (const [colors, alphas, at, rgba] of engine)
            at.forEach((t, i) => {
                expect([t, [1, 2, 3].map((c) => Math.round(trailTint(colors, t, c) * 255)), Math.round(trailTint(alphas, t, 1) * 255)]).toEqual([t, rgba[i].slice(0, 3), rgba[i][3]]);
                n++;
            });
        expect(n).toBe(14);
        expect(trailTint([[0.5, 0.3]], 0.2, 1)).toBe(1);
        expect(trailTint([], 0.2, 1)).toBe(1);
        const f = Math.fround;
        const keys = [
            [0, f(0.762)],
            [32768 / 65535, f(0.122)],
            [1, f(0.103)],
        ];
        expect(trailTint(keys, 32768 / 65535, 1)).toBe(31 / 255);
        expect(
            trailTint(
                [
                    [0, 0.8294117450714111],
                    [1, 0.8294117450714111],
                ],
                0.4,
                1,
            ),
        ).toBe(212 / 255);
    });
});
