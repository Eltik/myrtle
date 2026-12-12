import { describe, expect, it } from "vitest";
import { jumpHeight, rngOf, shakeAt, shakeLegCount, shakePath } from "./tween";

const BASE = { seconds: 1, strength: [30, 30] as [number, number], vibrato: 10, randomness: 90, fadeOut: false, vector: true, seed: 42 };

describe("DOShakePosition", () => {
    it("has max(2, (int)(vibrato x seconds)) legs, computed in single precision", () => {
        expect(shakeLegCount(10, 1)).toBe(10);
        expect(shakeLegCount(30, 0.3)).toBe(9);
        expect(shakeLegCount(10, 0.1)).toBe(2);
        expect(shakeLegCount(1, 0)).toBe(2);
        expect(shakePath({ ...BASE, vibrato: 20, seconds: 0.5 }).legs).toHaveLength(10);
    });

    it("ends home, the legs sum to the duration, and the same seed draws the same path", () => {
        const a = shakePath(BASE);
        expect(a.points[a.points.length - 1]).toEqual([0, 0]);
        expect(a.legs.reduce((s, l) => s + l, 0)).toBeCloseTo(1, 12);
        expect(shakePath(BASE)).toEqual(a);
        expect(shakePath({ ...BASE, seed: 43 })).not.toEqual(a);
    });

    it("without fade-out every leg is the same length and every waypoint the full magnitude", () => {
        const p = shakePath(BASE);
        for (const l of p.legs) expect(l).toBeCloseTo(0.1, 12);
        for (const pt of p.points.slice(0, -1)) expect(Math.hypot(pt[0], pt[1])).toBeCloseTo(Math.hypot(30, 30), 6);
    });

    it("with fade-out the magnitude falls evenly and each leg lasts longer than the last", () => {
        const p = shakePath({ ...BASE, fadeOut: true, vector: false, strength: [20, 20] });
        const mags = p.points.slice(0, -1).map((pt) => Math.hypot(pt[0], pt[1]));
        for (let i = 0; i < mags.length; i++) expect(mags[i]).toBeCloseTo(20 - 2 * i, 6);
        for (let i = 1; i < p.legs.length; i++) expect(p.legs[i]).toBeGreaterThan(p.legs[i - 1]);
        expect(p.legs[1] / p.legs[0]).toBeCloseTo(2, 9);
    });

    it("each waypoint turns nearly opposite the last, within the randomness", () => {
        const p = shakePath({ ...BASE, vector: false, strength: [10, 10], randomness: 20, vibrato: 30 });
        const angles = p.points.slice(0, -1).map(([x, y]) => (Math.atan2(y, x) * 180) / Math.PI);
        for (let i = 1; i < angles.length; i++) {
            const turn = Math.abs(((((angles[i] - angles[i - 1]) % 360) + 540) % 360) - 180);
            expect(180 - turn).toBeLessThanOrEqual(20 + 1e-9);
        }
    });

    it("a vector strength with ystrength 0 is a horizontal shake", () => {
        const p = shakePath({ ...BASE, strength: [15, 0] });
        for (const pt of p.points) expect(Math.abs(pt[1])).toBeLessThan(1e-9);
        expect(p.points.slice(0, -1).some((pt) => Math.abs(pt[0]) > 1)).toBe(true);
    });

    it("walks straight legs between waypoints", () => {
        const p = {
            legs: [1, 1],
            points: [
                [10, 0],
                [0, 0],
            ] as Array<[number, number]>,
        };
        expect(shakeAt(p, 0.5)).toEqual([5, 0]);
        expect(shakeAt(p, 1.5)).toEqual([5, 0]);
        expect(shakeAt(p, 5)).toEqual([0, 0]);
    });

    it("the generator is deterministic and in 0..1", () => {
        const r = rngOf(7);
        const xs = Array.from({ length: 1000 }, r);
        expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
        expect(Array.from({ length: 1000 }, rngOf(7))).toEqual(xs);
    });
});

describe("DOLocalJump", () => {
    it("starts and ends on the ground and reaches `power` at each hop's top", () => {
        expect(jumpHeight(0, 40, 2)).toBe(0);
        expect(jumpHeight(1, 40, 2)).toBeCloseTo(0, 9);
        // The whole sequence is OutCubic, so the first top (a quarter of the hops) comes at outCubic^-1(0.25).
        const firstTop = 1 - Math.cbrt(0.75);
        expect(jumpHeight(firstTop, 40, 2)).toBeCloseTo(40, 9);
        const secondTop = 1 - Math.cbrt(0.25);
        expect(jumpHeight(secondTop, 40, 2)).toBeCloseTo(40, 9);
        const landing = 1 - Math.cbrt(0.5);
        expect(jumpHeight(landing, 40, 2)).toBeCloseTo(0, 9);
    });

    it("rises OutQuad: half the way up at a quarter of the rise", () => {
        // one hop: the rise is the first half of the OutCubic-eased sequence
        const t = 1 - Math.cbrt(1 - 0.25 * 0.5);
        expect(jumpHeight(t, 100, 1)).toBeCloseTo(100 * (0.25 * (2 - 0.25)), 9);
    });

    it("a jump count under one is one jump", () => {
        expect(jumpHeight(1 - Math.cbrt(0.5), 10, 0)).toBeCloseTo(10, 9);
    });
});
