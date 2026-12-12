import { describe, expect, it } from "vitest";
import {
    circleLocal,
    floatOf,
    gravityApply,
    gravityDelta,
    gravityModifier,
    type LaneBody,
    type LaneCurve,
    type LaneLimit,
    type LaneNoise,
    type LaneVelocity,
    laneInverse,
    laneMove,
    lanePreStep,
    laneSized,
    limitParticle,
    limitSizePreStep,
    noiseDamping,
    noiseOffsets,
    noiseParticle,
    noiseScroll,
    powSingle,
    recipRefined,
    shapeFinish,
    sizeLane,
    velocityParticle,
    wordOf,
} from "./uiLaneModules";
import gravityRows from "./uiLaneModules.gravity.fixture.json";
import limitRows from "./uiLaneModules.limit.fixture.json";
import sizeRows from "./uiLaneModules.limitSize.fixture.json";
import noiseRows from "./uiLaneModules.noise.fixture.json";
import stepRows from "./uiLaneModules.step.fixture.json";
import stretchRows from "./uiLaneModules.stretch.fixture.json";
import velocityRows from "./uiLaneModules.velocity.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const rowsOf = async (): Promise<(deg: readonly number[], scale: readonly number[]) => number[]> => (await import("./particles")).laneRows;

const fl = floatOf;
const words = (v: readonly number[]): number[] => v.map(wordOf);
const floats = (v: readonly number[]): number[] => v.map(fl);
const noiseOf = (n: (typeof noiseRows.systems)[number]["noise"]): LaneNoise => n as unknown as LaneNoise;

describe("the noise module, quality High with shared strength", () => {
    it("reproduces every engine particle's animated velocity and the scroll word", () => {
        let equal = 0;
        for (const r of noiseRows.rows) {
            const n = noiseOf(noiseRows.systems[r[0]].noise);
            const scroll = r[1] ? noiseScroll(fl(r[3]), fl(r[2]), (n.scrollSpeed as readonly [string, number])[1]) : fl(r[3]);
            const a = noiseParticle(n, floats(r.slice(8, 11)), floats(r.slice(11, 14)), r[6], fl(r[7]), noiseOffsets(r[5]), scroll);
            if (wordOf(scroll) === r[4] && words(a).join() === r.slice(14, 17).join()) equal++;
        }
        expect(equal).toBe(noiseRows.rows.length);
        expect(equal).toBe(2080);
    });

    it("covers one octave and three, every system's own settings, newborn and sub-step updates", () => {
        const octaves = new Set(noiseRows.rows.map((r) => noiseRows.systems[r[0]].noise.octaves));
        expect([...octaves].sort()).toEqual([1, 3]);
        expect(new Set(noiseRows.rows.map((r) => r[1]))).toEqual(new Set([0, 1]));
        expect(new Set(noiseRows.rows.map((r) => r[0])).size).toBe(noiseRows.systems.length);
    });

    it("takes the damping as the reciprocal estimate refined twice, which is not the division on every frequency", () => {
        const fs = [0.35, 0.3, 0.7, 1.3, 2.9, 0.123, 3.7, 0.0611].map((v) => Math.fround(v));
        for (const q of fs) expect(noiseDamping(q, true)).toEqual([q, recipRefined(q)]);
        expect(fs.some((q) => recipRefined(q) !== Math.fround(1 / q))).toBe(true);
        expect(noiseDamping(0, false)).toEqual([Math.fround(1e-6), 1]);
    });

    it("misses the engine words without the field offset the system seed draws", () => {
        let off = 0;
        for (const r of noiseRows.rows) {
            const n = noiseOf(noiseRows.systems[r[0]].noise);
            const scroll = r[1] ? noiseScroll(fl(r[3]), fl(r[2]), (n.scrollSpeed as readonly [string, number])[1]) : fl(r[3]);
            const a = noiseParticle(n, floats(r.slice(8, 11)), floats(r.slice(11, 14)), r[6], fl(r[7]), [0, 0, 0], scroll);
            if (words(a).join() !== r.slice(14, 17).join()) off++;
        }
        expect(off).toBeGreaterThan(1900);
    });
});

const limitOf = (r: (typeof limitRows.rows)[number]): LaneLimit => ({ magnitude: r.magnitude as unknown as LaneCurve, dampen: fl(r.w[1]), drag: fl(r.w[2]), byArea: !!r.flags[0], bySpeed: !!r.flags[1] });

describe("limit velocity over lifetime, the magnitude path", () => {
    it("reproduces every engine particle's velocity, the drag and the magnitude forms included", () => {
        let equal = 0;
        for (const r of limitRows.rows) {
            const size = r.flags[2] ? Math.max(...floats(r.size)) : fl(r.size[0]);
            const v = limitParticle(limitOf(r), floats(r.v), floats(r.a), r.w[4], fl(r.w[3]), fl(r.w[0]), size);
            if (words(v).join() === r.out.join()) equal++;
        }
        expect(equal).toBe(limitRows.rows.length);
        expect(equal).toBe(1260);
        expect(new Set(limitRows.rows.map((r) => r.form)).size).toBeGreaterThanOrEqual(5);
    });

    it("takes powf as the correctly rounded power", () => {
        expect(powSingle(0.9, 0)).toBe(1);
        expect(powSingle(1, 7)).toBe(1);
        expect(powSingle(0, 2)).toBe(0);
        expect(powSingle(0, -2)).toBe(Number.POSITIVE_INFINITY);
        expect(Number.isNaN(powSingle(-0.5, 0.5))).toBe(true);
        expect(powSingle(0.9, 0.5)).toBe(Math.fround(Math.fround(0.9) ** 0.5));
    });

    it("misses the engine words when the velocity is only scaled under the limit instead of rewritten", () => {
        let off = 0;
        for (const r of limitRows.rows) {
            const m = limitOf(r);
            if (!(m.dampen > 0) || m.drag !== 0) continue;
            const v = floats(r.v);
            const kept = limitParticle({ ...m, magnitude: ["const", 1e30] }, v, floats(r.a), r.w[4], fl(r.w[3]), fl(r.w[0]), 1);
            if (words(kept).join() !== words(v).join()) off++;
        }
        expect(off).toBeGreaterThan(0);
    });
});

describe("noise, then limit velocity, then the step", () => {
    it("reproduces every engine pre-step and step: animated velocity, velocity, position and scroll", () => {
        let equal = 0;
        for (const r of stepRows.rows) {
            const sys = stepRows.systems[r[0]];
            const n = noiseOf(sys.noise);
            const scroll = noiseScroll(fl(r[3]), fl(r[2]), (n.scrollSpeed as readonly [string, number])[1]);
            const b: LaneBody = { p: floats(r.slice(8, 11)), v: floats(r.slice(11, 14)), a: floats(r.slice(14, 17)), seed: r[6] };
            lanePreStep({ noise: n, limit: sys.limit as unknown as LaneLimit }, b, { scroll, off: noiseOffsets(r[1]), w: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, fl(r[5]), fl(r[2]), fl(r[7]), 1);
            laneMove(b, fl(r[7]), fl(r[2]), false);
            if (wordOf(scroll) === r[4] && words(b.a).join() === r.slice(17, 20).join() && words(b.v).join() === r.slice(20, 23).join() && words(b.p).join() === r.slice(23, 26).join()) equal++;
        }
        expect(equal).toBe(stepRows.rows.length);
        expect(equal).toBe(800);
    });

    it("clears the animated velocity before the modules: an old one left in place misses the rows", () => {
        let off = 0;
        for (const r of stepRows.rows) {
            const sys = stepRows.systems[r[0]];
            const n = noiseOf(sys.noise);
            const scroll = noiseScroll(fl(r[3]), fl(r[2]), (n.scrollSpeed as readonly [string, number])[1]);
            const kept = noiseParticle(n, floats(r.slice(8, 11)), floats(r.slice(14, 17)), r[6], fl(r[5]), noiseOffsets(r[1]), scroll);
            if (words(kept).join() !== r.slice(17, 20).join()) off++;
        }
        expect(off).toBeGreaterThan(700);
    });

    it("steps with the position moved by the velocity plus the animated velocity, not the velocity alone", () => {
        let off = 0;
        for (const r of stepRows.rows) {
            const b: LaneBody = { p: floats(r.slice(8, 11)), v: floats(r.slice(20, 23)), a: [0, 0, 0], seed: r[6] };
            laneMove(b, fl(r[7]), fl(r[2]), false);
            if (words(b.p).join() !== r.slice(23, 26).join()) off++;
        }
        expect(off).toBeGreaterThan(700);
    });
});

describe("velocity over lifetime in Local space", () => {
    for (const key of ["radial", "linear"] as const) {
        it(`reproduces every engine particle's animated velocity (${key})`, () => {
            let equal = 0;
            for (const r of velocityRows[key]) {
                const a = velocityParticle(floats(r.pos), floats(r.a), r.w[3], fl(r.w[2]), fl(r.w[0]), { lin: r.lin as [number, number][], orbital: floats(r.orbital), offset: floats(r.offset), radial: fl(r.w[1]) });
                if (words(a).join() === r.out.join()) equal++;
            }
            expect(equal).toBe(velocityRows[key].length);
        });
    }

    it("holds the row counts and real orbital and offset probes", () => {
        expect(velocityRows.radial.length).toBe(416);
        expect(velocityRows.linear.length).toBe(576);
        expect(velocityRows.radial.some((r) => r.orbital.some((w) => w !== 0) && r.offset.some((w) => w !== 0))).toBe(true);
    });

    it("misses the radial rows without the radial push", () => {
        let off = 0;
        for (const r of velocityRows.radial) {
            const a = velocityParticle(floats(r.pos), floats(r.a), r.w[3], fl(r.w[2]), fl(r.w[0]), { lin: r.lin as [number, number][], orbital: floats(r.orbital), offset: floats(r.offset), radial: 0 });
            if (words(a).join() !== r.out.join()) off++;
        }
        expect(off).toBeGreaterThan(100);
    });
});

describe("the circle shape", () => {
    it("reproduces every engine particle's position and direction through the shape's rows", async () => {
        const laneRows = await rowsOf();
        let equal = 0;
        for (const r of velocityRows.circle) {
            const draws = r.words.map((w) => Math.fround((w & 0x7fffff) * fl(0x34000001)));
            const p = circleLocal(r.fields, draws);
            const [at, dir] = shapeFinish(p, p, laneRows(floats(r.rot), floats(r.scale)), floats(r.pos));
            if (words(at).join() === r.position.join() && words(dir).join() === r.direction.join()) equal++;
        }
        expect(equal).toBe(velocityRows.circle.length);
        expect(equal).toBe(384);
    });

    it("misses the rows with the radius drawn first", async () => {
        const laneRows = await rowsOf();
        let off = 0;
        for (const r of velocityRows.circle) {
            const draws = r.words.map((w) => Math.fround((w & 0x7fffff) * fl(0x34000001))).reverse();
            const p = circleLocal(r.fields, draws);
            const [at] = shapeFinish(p, p, laneRows(floats(r.rot), floats(r.scale)), floats(r.pos));
            if (words(at).join() !== r.position.join()) off++;
        }
        expect(off).toBeGreaterThan(300);
    });
});

describe("gravity's change of velocity", () => {
    const run = (r: (typeof gravityRows.runs)[number]) => {
        let equal = 0;
        let v = r.v.map(floats);
        for (const s of r.steps) {
            const w = floats(s.w);
            const scalar = r.modifier[2] as number;
            v = v.map((vel, i) => gravityApply(vel, gravityDelta(floats(r.gravity), fl(r.dt[i % 4]), w, scalar), gravityModifier(r.seeds[i], [r.modifier[1] as number, r.modifier[2] as number])));
            v.forEach((vel, i) => {
                if (words(vel).join() === s.out[i].join()) equal++;
            });
        }
        return equal;
    };

    it("reproduces every engine particle-step on the six real chains, the null physics manager and the stress gravities", () => {
        let equal = 0;
        let total = 0;
        for (const r of gravityRows.runs) {
            equal += run(r);
            total += r.steps.length * r.seeds.length;
        }
        expect(equal).toBe(total);
        expect(total).toBe(30 * 12 * 16);
    });

    it("inverts the uniform lossy scale as the engine does, signed zeros included, and reproduces every step from it", () => {
        let equal = 0;
        for (const r of gravityRows.runs) {
            for (const s of r.steps) {
                const w = laneInverse(floats(s.lossy));
                if (w && words(w).join() === s.w.join()) equal++;
            }
            const fromLossy = { ...r, steps: r.steps.map((s) => ({ ...s, w: words(laneInverse(floats(s.lossy)) ?? []) })) };
            expect(run(fromLossy)).toBe(r.steps.length * r.seeds.length);
        }
        expect(equal).toBe(30 * 12);
        expect(laneInverse([1, 1, 2])).toBeNull();
    });

    it("misses engine words with the inverse taken as the plain reciprocal", () => {
        let off = 0;
        for (const r of gravityRows.runs) {
            const plain = { ...r, steps: r.steps.map((s) => ({ ...s, w: words([1, 0, 0, 0, 1, 0, 0, 0, 1].map((v, i) => (v ? Math.fround(1 / fl(s.lossy[0])) : i === 1 || i === 3 || i === 5 || i === 7 ? -0 : 0))) })) };
            off += r.steps.length * r.seeds.length - run(plain);
        }
        expect(off).toBeGreaterThan(0);
    });

    it("reads the inverse matrix by its rows: x from the first column words 0, 3 and 6", () => {
        expect(gravityDelta([1, 2, 3], 1, [1, 2, 3, 4, 5, 6, 7, 8, 9], 1)).toEqual([30, 36, 42]);
    });

    it("adds nothing when the modifier's maximum is zero", () => {
        expect(gravityDelta([0, -9.81, 0], 1 / 60, [1, 0, 0, 0, 1, 0, 0, 0, 1], 0)).toEqual([0, 0, 0]);
        const white = gravityRows.runs.filter((r) => r.modifier[2] === 0);
        expect(white.length).toBeGreaterThan(0);
        for (const r of white) for (const s of r.steps) expect(s.out).toEqual(r.v);
    });
});

describe("the stretched UI bake under a node whose lossy scale is not one", () => {
    const f = Math.fround;
    const mul4 = (a: readonly number[], b: readonly number[]): number[] =>
        Array.from({ length: 16 }, (_, n) => {
            const [c, r] = [n >> 2, n & 3];
            return f(f(f(f(a[r] * b[4 * c]) + f(a[4 + r] * b[4 * c + 1])) + f(a[8 + r] * b[4 * c + 2])) + f(a[12 + r] * b[4 * c + 3]));
        });
    const point = (m: readonly number[], v: readonly number[]): number[] => [0, 1, 2].map((i) => f(m[12 + i] + f(f(f(m[i] * v[0]) + f(m[4 + i] * v[1])) + f(m[8 + i] * v[2]))));
    const quad = async (r: readonly number[], lossyLength: boolean, lossySide: boolean): Promise<number[]> => {
        const { uiStretchQuad } = await import("./particles");
        const cam = stretchRows.camera;
        const [w2c, c2w, m2] = [floats(cam.w2c), floats(cam.c2w), floats(cam.m2)];
        const [ls, vs, size] = [fl(r[2]), fl(r[3]), fl(r[4])];
        const lossy = floats(r.slice(5, 8));
        const l2w = floats(r.slice(8, 24));
        const pos = floats(r.slice(24, 27));
        const V = [0, 1, 2].map((i) => f(fl(r[27 + i]) + fl(r[30 + i])));
        const side = c2w.map((v, i) => (lossySide && i < 12 ? f(v * lossy[i >> 2]) : v));
        const k = [size, vs, lossyLength ? f(ls * lossy[0]) : ls, 0, 0, f(size * 0.5)];
        return uiStretchQuad(point(l2w, pos), V, k, false, [0, 0, 0], mul4(w2c, l2w), m2, c2w, side);
    };

    it("writes every corner word the engine hands its vertex writer at the real scales and the stress ones: the length argument and the side matrix carry the lossy scale, the size does not", async () => {
        let equal = 0;
        for (const r of stretchRows.rows) if (words(await quad(r, true, true)).join() === r.slice(33, 45).join()) equal++;
        expect(equal).toBe(stretchRows.rows.length);
        expect(equal).toBe(576);
        expect(stretchRows.rows.filter((r) => r[1] === 1).length).toBe(108);
    });

    it("misses the engine's corners without the lossy scale in the length argument or in the side matrix", async () => {
        let [length, side] = [0, 0];
        for (const r of stretchRows.rows) {
            const want = r.slice(33, 45).join();
            length += Number(words(await quad(r, false, true)).join() !== want);
            side += Number(words(await quad(r, true, false)).join() !== want);
        }
        expect(length).toBeGreaterThan(400);
        expect(side).toBeGreaterThan(400);
    });
});

describe("limit velocity's drag scaled by size", () => {
    type SizeSystem = (typeof sizeRows.systems)[number];
    const lmodOf = (s: SizeSystem): LaneLimit => s.lmod as unknown as LaneLimit;
    const vmodOf = (s: SizeSystem): LaneVelocity => s.vmod as unknown as LaneVelocity;
    const curveOf = (s: SizeSystem): LaneCurve => s.curve as unknown as LaneCurve;

    it("reproduces every engine particle-step: the animated velocity, the velocity the drag on the size lane leaves and the size lane after the step", () => {
        let equal = 0;
        for (const r of sizeRows.rows) {
            const s = sizeRows.systems[r.sys];
            const [a, v] = limitSizePreStep(floats(r.pos), floats(r.vel), r.seed, fl(r.pct), fl(r.dt), s.vmod.speed, vmodOf(s), lmodOf(s), fl(r.size));
            const after = sizeLane(fl(r.start), curveOf(s), fl(r.pctAfter));
            if (words(a).join() === r.anim.join() && words(v).join() === r.out.join() && wordOf(after) === r.sizeAfter) equal++;
        }
        expect(equal).toBe(sizeRows.rows.length);
        expect(equal).toBe(720);
        expect(sizeRows.systems.map((s) => s.name)).toEqual(["p46 dust_2 front", "p34 dust_2 back"]);
    });

    it("reads the start size on a newborn's part step and, after it, the start size times the curve at the age the step before left", () => {
        const steps = new Map<string, typeof sizeRows.rows>();
        for (const r of sizeRows.rows) steps.set(`${r.sys} ${r.run} ${r.seed}`, [...(steps.get(`${r.sys} ${r.run} ${r.seed}`) ?? []), r]);
        expect(steps.size).toBe(80);
        for (const [key, rows] of steps) {
            expect(rows.map((r) => r.step)).toEqual(["part", "sub0", "sub1", "sub2", "sub3", "sub4", "sub5", "sub6", "sub7"]);
            expect(rows[0].size, key).toBe(rows[0].start);
            for (let i = 1; i < rows.length; i++) expect(rows[i].size, `${key} ${rows[i].step}`).toBe(rows[i - 1].sizeAfter);
        }
    });

    it("misses every row with the size curve read at the step's end age", () => {
        let equal = 0;
        for (const r of sizeRows.rows) {
            const s = sizeRows.systems[r.sys];
            const late = sizeLane(fl(r.start), curveOf(s), fl(r.pctAfter));
            const [, v] = limitSizePreStep(floats(r.pos), floats(r.vel), r.seed, fl(r.pct), fl(r.dt), s.vmod.speed, vmodOf(s), lmodOf(s), late);
            if (words(v).join() === r.out.join()) equal++;
        }
        expect(equal).toBe(0);
    });

    it("carries the size lane on a lane body: the pre-step's drag reads it and the step after rewrites it, every row word for word", () => {
        let equal = 0;
        const bodies = new Map<string, LaneBody>();
        for (const r of sizeRows.rows) {
            const s = sizeRows.systems[r.sys];
            const mods = { velocity: vmodOf(s), limit: { ...lmodOf(s), size: { start: ["two", 0.3, 0.8] as LaneCurve, curve: curveOf(s) } } };
            const key = `${r.sys} ${r.run} ${r.seed}`;
            if (r.step === "part") bodies.set(key, { p: [], v: [], a: [9, 9, 9], seed: r.seed, start: fl(r.start), size: fl(r.start) });
            const body = bodies.get(key);
            if (!body) throw new Error("a row before its birth");
            body.p = floats(r.pos);
            body.v = floats(r.vel);
            const before = wordOf(body.size ?? Number.NaN);
            lanePreStep(mods, body, { scroll: 0, off: [0, 0, 0], w: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, fl(r.pct), fl(r.dt), s.vmod.speed, 1e9);
            laneSized(mods, body, fl(r.pctAfter));
            if (before === r.size && words(body.a).join() === r.anim.join() && words(body.v).join() === r.out.join() && wordOf(body.size ?? Number.NaN) === r.sizeAfter) equal++;
        }
        expect(equal).toBe(720);
    });

    it("keeps the start size without a size curve and leaves a body with no size lane on the size it is handed", () => {
        const m = { limit: { magnitude: ["const", 1e9] as LaneCurve, dampen: 0, drag: 0.8, byArea: true, bySpeed: false, size: { start: ["const", 0.5] as LaneCurve, curve: null } } };
        const b: LaneBody = { p: [0, 0, 0], v: [0, 2, 0], a: [0, 0, 0], seed: 7, start: 0.5, size: 0.5 };
        laneSized(m, b, 40);
        expect(b.size).toBe(0.5);
        const world = { scroll: 0, off: [0, 0, 0], w: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
        lanePreStep(m, b, world, 40, Math.fround(1 / 60), 1, 3);
        const plain: LaneBody = { p: [0, 0, 0], v: [0, 2, 0], a: [0, 0, 0], seed: 7 };
        lanePreStep(m, plain, world, 40, Math.fround(1 / 60), 1, 0.5);
        expect(words(b.v)).toEqual(words(plain.v));
        const other: LaneBody = { p: [0, 0, 0], v: [0, 2, 0], a: [0, 0, 0], seed: 7 };
        lanePreStep(m, other, world, 40, Math.fround(1 / 60), 1, 3);
        expect(words(other.v)).not.toEqual(words(plain.v));
    });
});
