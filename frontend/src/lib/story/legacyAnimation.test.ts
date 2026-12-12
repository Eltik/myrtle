import { describe, expect, it } from "vitest";
import { bezierParameter, blended, type CurveKey, freshCache, isOn, jointSlopes, LegacyState, readCurve, type Slope, storedRotation, wrapTime } from "./legacyAnimation";
import curves from "./legacyAnimation.curve.fixture.json";
import edges from "./legacyAnimation.edge.fixture.json";
import samples from "./legacyAnimation.sample.fixture.json";
import states from "./legacyAnimation.state.fixture.json";
import weighted from "./legacyAnimation.weighted.fixture.json";

type RawKey = [number, number[], Slope[], Slope[]];
const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
const axis = (keys: RawKey[], d: number): CurveKey[] => keys.map((k) => [k[0], k[1][d], k[2][d], k[3][d]]);
const k = (t: number, v: number, i: Slope = 0, o: Slope = 0): CurveKey => [t, v, i, o];
const fresh = (keys: CurveKey[], t: number) => readCurve(keys, freshCache(), t);

describe("the clamped curve read against the client's evaluators", () => {
    const rows = curves.rows as unknown as { dim: number; keys: RawKey[]; reads: number[][] }[];

    it("reads every float, vector and quaternion curve of the fixture bit for bit, each read through the cache the one before left", () => {
        let reads = 0;
        for (const row of rows) {
            const split = Array.from({ length: row.dim }, (_, d) => axis(row.keys, d));
            const axes = row.dim === 4 ? jointSlopes(split) : split;
            const caches = axes.map(freshCache);
            for (const [t, ...want] of row.reads) {
                const got = axes.map((keys, d) => readCurve(keys, caches[d], t));
                expect(got.map(bits), `dim ${row.dim} at ${t}`).toEqual(want.map(bits));
                reads += 1;
            }
        }
        expect(reads).toBe(1440);
        expect(rows.map((r) => r.dim).sort()).toEqual([...Array(29).fill(1), ...Array(16).fill(3), ...Array(15).fill(4)]);
    });

    it("a quaternion key that steps on one axis steps on all four, and without that rule the fixture is not met", () => {
        const stepped = rows.filter((r) => r.dim === 4 && r.keys.some((key) => [...key[2], ...key[3]].some((s) => s === null || s === "-inf")));
        expect(stepped.length).toBeGreaterThan(3);
        let off = 0;
        for (const row of stepped) {
            const axes = Array.from({ length: 4 }, (_, d) => axis(row.keys, d));
            const caches = axes.map(freshCache);
            for (const [t, ...want] of row.reads) if (axes.some((keys, d) => bits(readCurve(keys, caches[d], t)) !== bits(want[d]))) off += 1;
        }
        expect(off).toBeGreaterThan(0);
    });

    it("joins infinite tangents across the axes, +infinity before -infinity, and leaves finite keys alone", () => {
        const a: CurveKey[] = [k(0, 1, 2, null), k(1, 2, "-inf", 3)];
        const b: CurveKey[] = [k(0, 5, 6, "-inf"), k(1, 6, 7, 8)];
        expect(jointSlopes([a, b])).toEqual([
            [k(0, 1, 2, null), k(1, 2, "-inf", 3)],
            [k(0, 5, 6, null), k(1, 6, "-inf", 8)],
        ]);
    });

    it("the small curves at the client's numbers: a stepped key holds, both ends clamp, slopes bend", () => {
        const four = [k(0, 0), k(1, 1), k(2, 5, null, null), k(3, 7)];
        expect([-1, 0, 0.5, 1, 1.5, 2.5, 3, 9].map((t) => fresh(four, t))).toEqual([0, 0, 0.5, 1, 1, 5, 7, 7]);
        expect(fresh([k(0, 0, 0, 2), k(1, 1, 2, 0)], 0.5)).toBe(0.5);
        expect([0.5, 1, 1.5].map((t) => fresh([k(0, 0), k(1, 10), k(2, 30)], t))).toEqual([5, 10, 20]);
        expect(fresh([], 0.3)).toBe(0);
        expect(fresh([k(4, 3)], 9)).toBe(3);
    });

    it("of two keys at one time the later one starts the segment, and a segment is never read narrower than 1e-4", () => {
        expect(fresh([k(0, 1), k(1, 4), k(1, 9), k(2, 9)], 1)).toBe(9);
        expect(fresh([k(0, 1), k(1e-13, 7), k(1, 7)], 5e-14)).toBe(1);
    });

    it("a tangent of -infinity takes the next key's value, +infinity keeps this one's", () => {
        expect(fresh([k(0, 1, 0, "-inf"), k(1, 4)], 0.5)).toBe(4);
        expect(fresh([k(0, 1), k(1, 4, "-inf", 0)], 0.5)).toBe(4);
        expect(fresh([k(0, 1, 0, null), k(1, 4, "-inf", 0)], 0.5)).toBe(1);
        expect(fresh([k(0, 1), k(1, 4, null, 0)], 0.5)).toBe(1);
    });

    it("the cache keeps the key the last read started from: the first key ahead of the keys, the last key past them", () => {
        const keys = [k(0, 0, 0, 1), k(1, 1, 1, 1), k(2, 0, 1, 0)];
        const cache = freshCache();
        const at = (t: number) => [readCurve(keys, cache, t), cache.index];
        expect([at(0.25), at(1), at(2), at(2.5), at(-3), at(0), at(1.5), at(9)]).toEqual([
            [0.25, 0],
            [1, 1],
            [0, 2],
            [0, 2],
            [0, 0],
            [0, 0],
            [0.5, 1],
            [0, 2],
        ]);
    });

    it("reads in sequence on keys that share a time as the client does: the cached key keeps its segment, a fresh read takes the later key", () => {
        const rows = edges.sequences as unknown as { keys: CurveKey[]; reads: [number, number][] }[];
        let reads = 0;
        for (const [i, row] of rows.entries()) {
            const cache = freshCache();
            for (const [t, want] of row.reads) {
                expect(bits(readCurve(row.keys, cache, t)), `sequence ${i} at ${t}`).toBe(bits(want));
                reads += 1;
            }
        }
        expect([rows.length, reads]).toEqual([8, 42]);
        const twin = rows[0];
        expect([twin.reads.slice(0, 2).map((r) => r[1]), fresh(twin.keys, 1)]).toEqual([[4, 4], 9]);
        expect(rows[2].reads.map((r) => r[1])).toEqual([4, 9, 9, 4, 4]);
    });

    it("a one-key curve is its value whatever its tangents, and a segment narrower than 1e-4 is read as 1e-4 wide", () => {
        expect(fresh([k(1, 3, 3e38, 3e38)], 1)).toBe(3);
        const narrow = (edges.sequences as unknown as { keys: CurveKey[]; reads: [number, number][] }[])[5];
        expect(narrow.reads[0][1]).not.toBe(7);
        expect(narrow.reads[0][1]).toBeGreaterThan(1);
        expect(narrow.reads[0][1]).toBeLessThan(2);
    });

    it("takes the time as its single", () => {
        const keys = [k(0.1, 0.3, 0.2, 0.7), k(0.9, 0.6, 0.4, 0.1), k(1.3, 0.2, 0.5, 0.3)];
        for (let i = 0; i < 300; i++) {
            const t = 0.05 + i * 0.00437;
            expect(bits(fresh(keys, t)), `at ${t}`).toBe(bits(fresh(keys, Math.fround(t))));
        }
    });
});

describe("the wrap of a sampled time", () => {
    it("meets the client's wrap routine called on its own, in the five modes and one it has no branch for, on clips that start at 0 and clips that do not", () => {
        const rows = edges.wraps as [number, number, number, number, number][];
        for (const [mode, start, stop, t, want] of rows) expect(bits(wrapTime(mode, t, start, stop)), `mode ${mode} ${t} in ${start}..${stop}`).toBe(bits(want));
        expect([rows.length, [...new Set(rows.map((r) => r[0]))].sort()]).toEqual([360, [0, 1, 2, 3, 4, 8]]);
        expect(rows.filter((r) => r[1] !== 0).length).toBeGreaterThan(60);
    });

    it("is the time SampleAnimation read on every sample of the fixture's clips", () => {
        const rows = samples.rows as unknown as { mode: number; range: [number, number]; reads: [number, number, unknown][] }[];
        for (const row of rows) for (const [t, at] of row.reads) expect(bits(wrapTime(row.mode, t, row.range[0], row.range[1])), `mode ${row.mode} ${t}`).toBe(bits(at));
        expect(rows.length).toBe(20);
    });

    it("a looping clip sampled at its length reads its start; default leaves the time alone; once and clamp-forever clamp", () => {
        expect(wrapTime(2, 46, 0, 46)).toBe(0);
        expect(wrapTime(2, 45.5, 0, 46)).toBe(45.5);
        expect(wrapTime(2, -1, 0, 4)).toBe(3);
        expect(wrapTime(0, 99, 0, 46)).toBe(99);
        expect(wrapTime(0, -2, 0, 46)).toBe(-2);
        expect([1, 8].map((m) => [wrapTime(m, 99, 1, 46), wrapTime(m, -2, 1, 46), wrapTime(m, 3, 1, 46)])).toEqual([
            [46, 1, 3],
            [46, 1, 3],
        ]);
        expect(wrapTime(4, 5, 0, 4)).toBe(3);
        expect(wrapTime(4, 3, 0, 4)).toBe(3);
        expect(wrapTime(3, 99, 0, 4)).toBe(99);
    });
});

describe("an AnimationState against the client's per-frame update", () => {
    type Frame = [number, number, number, number, number, number, number, [number, number] | null];
    const rows = states.rows as unknown as { name: string; mode: number; start: number; stop: number; end: number | null; frames: Frame[] }[];

    it("keeps the state's time, wrapped time, weight, and what each frame samples, frame for frame in every wrap mode", () => {
        let frames = 0;
        let stops = 0;
        let ends = 0;
        for (const row of [...rows, ...(edges.ends as unknown as typeof rows)]) {
            const st = new LegacyState(row.start, row.stop, row.mode, row.end);
            for (const [i, [now, act, time, wrapped, weight, enabled, ended, sample]] of row.frames.entries()) {
                if (act === 1) st.play(now);
                if (act === 2) st.halt();
                const got = st.frame(now);
                const at = `${row.name} frame ${i}`;
                expect(st.time, at).toBe(time);
                expect(bits(st.wrapped), at).toBe(bits(wrapped));
                expect([st.weight, st.enabled, st.ended], at).toEqual([weight, enabled === 1, ended === 1]);
                expect(got === null ? null : [bits(got), 1], at).toEqual(sample ? [bits(sample[0]), sample[1]] : null);
                frames += 1;
                stops += sample && !enabled ? 1 : 0;
                ends += ended;
            }
        }
        expect([rows.length, frames]).toEqual([23, 2208]);
        expect(stops).toBeGreaterThan(3);
        expect(ends).toBe(3);
        expect(new Set(rows.map((r) => r.mode))).toEqual(new Set([0, 1, 2, 4, 8]));
    });

    it("the end event reads the single wrapped time and the stop reads the double time: on the frame they disagree the client's choice is kept", () => {
        type Row = { name: string; end: number | null; frames: Frame[] };
        const last = (row: Row) => row.frames.filter((f) => f[5] === 0)[0];
        const [eventFirst, stopFirst, late, early] = edges.ends as unknown as Row[];
        expect([last(eventFirst)[6], last(eventFirst)[7]]).toEqual([1, null]);
        expect([last(stopFirst)[6], last(stopFirst)[7]?.[1]]).toEqual([0, 1]);
        expect((last(stopFirst)[7]?.[0] ?? 9) < (stopFirst.end ?? 0)).toBe(true);
        expect([late.end, early.end]).toEqual([null, null]);
    });

    const run = (st: LegacyState, times: number[]) => times.map((t) => st.frame(t));

    it("the frame a clip is played samples its start, and the default mode adds each frame's single-precision step to the last wrapped time", () => {
        const st = new LegacyState(0, 10, 0);
        st.play(100);
        const step = Math.fround(100.1 - 100);
        expect(run(st, [100, 100.1, 100.1, 100.2])).toEqual([0, step, step, Math.fround(Math.fround(100.2 - 100.1) + step)]);
        expect(st.time).toBe(step + Math.fround(100.2 - 100.1));
    });

    it("a clip that is not played samples nothing, and a stopped one starts over from 0", () => {
        const st = new LegacyState(0, 10, 2);
        expect(run(st, [1, 2])).toEqual([null, null]);
        st.play(2);
        expect(run(st, [2, 3])).toEqual([0, 1]);
        st.halt();
        expect([st.enabled, st.time, st.wrapped, run(st, [4])]).toEqual([false, 0, 0, [null]]);
        st.play(4);
        expect(run(st, [4.5])).toEqual([0.5]);
    });

    it("default and once sample one last time on the frame the time passes the end, then stop at time 0 with weight 0", () => {
        for (const [mode, last] of [
            [0, 2.5],
            [1, 2],
        ]) {
            const st = new LegacyState(0, 2, mode);
            st.play(0);
            expect(run(st, [0, 1, 2, 2.5, 3]), `mode ${mode}`).toEqual([0, 1, 2, last, null]);
            expect([st.enabled, st.weight, st.time, st.wrapped]).toEqual([false, 0, 0, 0]);
        }
    });

    it("loop wraps off the double time, ping-pong turns back, clamp-forever stays on the end and keeps sampling", () => {
        const at = (mode: number) => {
            const st = new LegacyState(0, 2, mode);
            st.play(0);
            return run(st, [0, 1.5, 2.5, 4.5, 9]);
        };
        expect(at(2)).toEqual([0, 1.5, 0.5, 0.5, 1]);
        const edge = new LegacyState(0, 2, 2);
        edge.play(0);
        expect(run(edge, [0, 2])).toEqual([0, 0]);
        expect(at(4)).toEqual([0, 1.5, 1.5, 0.5, 1]);
        expect(at(8)).toEqual([0, 1.5, 2, 2, 2]);
    });

    it("the wrapper's end event stops the state on the frame its wrapped time reaches the clip's length, with nothing sampled by the component", () => {
        const st = new LegacyState(0, 2, 0, 2);
        st.play(0);
        expect(run(st, [0, 1, 2])).toEqual([0, 1, null]);
        expect([st.ended, st.enabled, st.time]).toEqual([true, false, 0]);
        expect(run(st, [3])).toEqual([null]);
        expect([st.ended, st.wrapped]).toEqual([false, 0]);
        st.play(3);
        expect(run(st, [3, 6])).toEqual([0, null]);
        expect(st.ended).toBe(true);
    });

    it("events fire in the default mode only: a looping state with the same times runs on", () => {
        const st = new LegacyState(0, 2, 2, 2);
        st.play(0);
        expect(run(st, [0, 1, 2.5])).toEqual([0, 1, 0.5]);
        expect(st.ended).toBe(false);
        const far = new LegacyState(0, 2, 0, 9);
        far.play(0);
        expect([run(far, [0, 1, 2.5, 3]), far.ended]).toEqual([[0, 1, 2.5, null], false]);
        const none = new LegacyState(0, 2, 0);
        none.play(0);
        expect([run(none, [0, 2]), none.ended, none.enabled]).toEqual([[0, 2], false, true]);
    });
});

describe("what a sample writes", () => {
    it("a state's blend adds the value to zero, which loses the sign of a zero; SampleAnimation hands the read on", () => {
        expect(blended(0.1, false)).toBe(Math.fround(0.1));
        expect(blended(0.1, true)).toBe(Math.fround(0.1));
        expect(Object.is(blended(-0, false), -0)).toBe(true);
        expect(Object.is(blended(-0, true), 0)).toBe(true);
        expect(Object.is(storedRotation([-0, 0, 0, 1], false)[0], -0)).toBe(true);
        expect(Object.is(storedRotation([-0, 0, 0, 1], true)[0], 0)).toBe(true);
        const [f, q, s] = edges.zeros.sampled as [number, number[], number[]];
        const [bf, bq, bs] = edges.zeros.played as [number, number[], number[]];
        expect([bits(blended(-0, false)), storedRotation([-0, 0, -0, 1], false).map(bits), [-0, 2, -0].map((v) => bits(blended(v, false)))]).toEqual([f, q, s]);
        expect([bits(blended(-0, true)), storedRotation([-0, 0, -0, 1], true).map(bits), [-0, 2, -0].map((v) => bits(blended(v, true)))]).toEqual([bf, bq, bs]);
        expect(f).not.toBe(bf);
        expect([fresh([k(0, 1), k(1, -0)], 2), fresh([k(1, -0), k(2, 1)], 0), fresh([k(1, -0)], 0)].map(bits)).toEqual(edges.zeros.read);
        expect(edges.zeros.read).toEqual([0, 0, bits(-0)]);
    });

    it("a rotation that is not a number is stored as the identity, as the client's setter leaves it", () => {
        expect(storedRotation([Number.NaN, 0, 0, 1], false)).toEqual(edges.nan);
        expect(edges.nan).toEqual([0, 0, 0, 1]);
    });

    it("keys handed over as doubles are read as their singles", () => {
        const fr = Math.fround;
        const raw: CurveKey[] = [k(0.1, 0.3, 0.2, 0.7), k(0.9, 0.6, 0.4, 0.1), k(1.3, 0.2, 0.5, 0.3)];
        const single = raw.map((key) => key.map((v) => fr(v as number)) as unknown as CurveKey);
        for (const t of [0.05, 0.1, 0.5, 0.9, 1.1, 1.3, 2]) expect(bits(fresh(raw, t)), `at ${t}`).toBe(bits(fresh(single, t)));
        expect(fresh([k(0.1, 0.3)], 0)).toBe(fr(0.3));
        const cache = freshCache();
        for (const t of [0.5, 0.9, 0.9, 1.3, 0.1]) expect(bits(readCurve(raw, cache, t)), `cached at ${t}`).toBe(bits(fresh(single, t)));
    });

    it("a float curve switches a bool or an activation on outside +-0.001, not above one half", () => {
        expect([0, 0.001, Math.fround(0.001), -0.001, 0.0005].map(isOn)).toEqual([false, false, false, false, false]);
        expect([0.0011, -0.0011, 0.3, 0.5, 1, -2].map(isOn)).toEqual([true, true, true, true, true, true]);
    });

    it("a rotation is divided by its length twice, and one shorter than 1e-5 is the identity", () => {
        const fr = Math.fround;
        const q = [0.1, -0.2, 0.3, 0.9].map(fr);
        const len = fr(Math.sqrt(fr(fr(fr(fr(q[0] * q[0]) + fr(q[1] * q[1])) + fr(q[2] * q[2])) + fr(q[3] * q[3]))));
        const once = q.map((c) => fr(c / len));
        const dot = fr(fr(fr(once[0] * once[0]) + fr(once[1] * once[1])) + fr(fr(once[2] * once[2]) + fr(once[3] * once[3])));
        expect(storedRotation(q, false)).toEqual(once.map((c) => fr(c / fr(Math.sqrt(dot)))));
        expect(storedRotation([0, 0, 3e-6, 4e-6], false)).toEqual([0, 0, 0, 1]);
        expect(storedRotation([0, 0, 6e-6, 8e-6], false)[3]).toBeCloseTo(0.8, 6);
        expect(storedRotation([0, 0, 0, 0], true)).toEqual([0, 0, 0, 1]);
        expect(storedRotation([0, 0, 0, 2], true)).toEqual([0, 0, 0, 1]);
    });
});

describe("the weighted (Bezier) segment against the client's evaluators", () => {
    type WeightedKey = [number, number[], Slope[], Slope[], number, number[], number[]];
    /** A JSON import loses the sign of a zero, so the fixture writes a negative one as "-0". */
    const signed = <T>(v: T): T => (v === "-0" ? (-0 as T) : Array.isArray(v) ? (v.map(signed) as T) : v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).map(([key, x]) => [key, signed(x)])) as T) : v);
    const rows = signed(weighted.rows) as unknown as { dim: number; keys: WeightedKey[]; reads: number[][] }[];
    const axisOf = (keys: WeightedKey[], d: number): CurveKey[] => keys.map((key) => [key[0], key[1][d], key[2][d], key[3][d], key[4], key[5][d], key[6][d]]);
    const axesOf = (row: (typeof rows)[number]) => {
        const split = Array.from({ length: row.dim }, (_, d) => axisOf(row.keys, d));
        return row.dim === 4 ? jointSlopes(split) : split;
    };
    const third = Math.fround(1 / 3);
    const w = (t: number, v: number, i: Slope, o: Slope, mode: number, wi = third, wo = third): CurveKey => [t, v, i, o, mode, wi, wo];

    it("reads every float, vector and quaternion curve with weighted keys bit for bit, each read through the cache the one before left", () => {
        let reads = 0;
        for (const row of rows) {
            const axes = axesOf(row);
            const caches = axes.map(freshCache);
            for (const [t, ...want] of row.reads) {
                expect(
                    axes.map((keys, d) => bits(readCurve(keys, caches[d], t))),
                    `dim ${row.dim} at ${t}`,
                ).toEqual(want.map(bits));
                reads += 1;
            }
        }
        expect(reads).toBe(1281 + 8 * 7);
        expect(rows.map((r) => r.dim)).toEqual([3, ...Array(9).fill(1), ...Array(9).fill(3), ...Array(9).fill(4), 1, 3, 4, 1, 3, 4, 1, 3]);
    });

    it("solves the Bezier parameter as the client does at every weight of the grid", () => {
        const solves = signed(weighted.solves) as number[][];
        for (const [t, wo, wi, u] of solves) expect(bits(bezierParameter(t, wo, Math.fround(1 - Math.fround(wi)))), `${t} ${wo} ${wi}`).toBe(bits(u));
        expect(solves.length).toBe(229 + 765 + 3);
        for (const t of Array.from({ length: 80 }, (_, i) => (5 * i + 1) / 401)) {
            for (const [wo, wi] of [
                [0.2, 0.3],
                [0.6, 0.9],
                [0.05, 0.5],
            ])
                expect(bits(bezierParameter(t, wo, wi)), `${t} ${wo} ${wi}`).toBe(bits(bezierParameter(Math.fround(t), Math.fround(wo), Math.fround(wi))));
        }
        expect((weighted.notNumbers as number[][]).map(([t]) => [t, bezierParameter(t, Number.NaN, 0.5)])).toEqual(weighted.notNumbers);
        expect(weighted.notNumbers).toContainEqual([0.5, 0]);
        const seen = new Set(solves.map((r) => r[3]));
        expect(seen.has(0) && seen.has(1) && seen.size > 150).toBe(true);
    });

    it("the story prefabs' one weighted curve bends on y and is plain on x and z, where both weights are a third and the parameter is the time", () => {
        const [x, y, z] = axesOf(rows[0]);
        expect(rows[0].keys.map((key) => key[4])).toEqual([3, 3]);
        expect(y[0][6]).not.toBe(third);
        const mid = (y[0][0] + y[1][0]) / 2;
        expect(readCurve(x, freshCache(), mid)).toBe(1);
        expect(readCurve(z, freshCache(), mid)).toBe(1);
        expect(readCurve(y, freshCache(), mid)).toBeGreaterThan(0.5);
        expect(bezierParameter(0.3125, third, Math.fround(1 - third))).toBe(0.3125);
    });

    it("a segment is weighted by its first key's out bit or its second key's in bit, and a side whose bit is clear takes a third", () => {
        const plain = (t: number) => fresh([k(0, 0, 0, 2), k(1, 1, 0.5, 0)], t);
        const read = (a: number, b: number, wo = 0.9, wi = 0.9) => fresh([w(0, 0, 0, 2, a, 0.2, wo), w(1, 1, 0.5, 0, b, wi, 0.2)], 0.4);
        expect(read(1, 2)).toBe(plain(0.4));
        expect(read(0, 0)).toBe(plain(0.4));
        const both = read(3, 3);
        expect(both).not.toBe(plain(0.4));
        expect(read(2, 0)).toBe(read(2, 0, 0.9, 0.1));
        expect(read(2, 0)).toBe(read(3, 2, 0.9, third));
        expect(read(0, 1)).toBe(read(0, 1, 0.1, 0.9));
        expect(read(0, 1)).toBe(read(1, 3, third, 0.9));
        expect(new Set([both, read(2, 0), read(0, 1)]).size).toBe(3);
    });

    it("a stepped tangent wins over the weights, +infinity before -infinity, and two keys at one time give the first", () => {
        expect(fresh([w(0, 1, 0, null, 3), w(1, 4, 0, 0, 3)], 0.5)).toBe(1);
        expect(fresh([w(0, 1, 0, 0, 3), w(1, 4, null, 0, 3)], 0.5)).toBe(1);
        expect(fresh([w(0, 1, 0, "-inf", 3), w(1, 4, 0, 0, 3)], 0.5)).toBe(4);
        expect(fresh([w(0, 1, 0, null, 3), w(1, 4, "-inf", 0, 3)], 0.5)).toBe(1);
        expect(fresh([w(0, 7, 0, 0, 3), w(1, 1, 0, 0, 3), w(1, 9, 0, 0, 3), w(2, 5, 0, 0, 3)], 1)).toBe(9);
        const twin = [w(0, 7, 0, 0, 3), w(1, 1, 0, 0, 3), w(1, 9, 0, 0, 3), w(2, 5, 0, 0, 3)];
        const cache = freshCache();
        readCurve(twin, cache, 0.5);
        cache.index = 1;
        expect(readCurve(twin, cache, 1)).toBe(1);
    });

    it("a quaternion's joined keys keep their weights", () => {
        const a: CurveKey[] = [w(0, 1, 2, null, 3, 0.25, 0.75), w(1, 2, 0, 3, 1, 0.5, 0.5)];
        const b: CurveKey[] = [w(0, 5, 6, 7, 3, 0.125, 0.375), w(1, 6, 7, 8, 1, 0.5, 0.5)];
        expect(jointSlopes([a, b])[1]).toEqual([w(0, 5, 6, null, 3, 0.125, 0.375), w(1, 6, 7, 8, 1, 0.5, 0.5)]);
    });
});
