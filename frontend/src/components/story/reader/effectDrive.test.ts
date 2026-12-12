import { describe, expect, it } from "vitest";
import { driveSystem } from "./effectDrive";

type Posed = Record<string, unknown> & { storyPose?: (warm: boolean) => void };

const system = (): Posed => ({
    startSize: { mode: "range", min: 3, max: 15 },
    noise: {
        strength: 100,
        strengthCurve: {
            mode: "curve",
            curve: [
                { t: 0, v: 0 },
                { t: 1, v: 100 },
            ],
        },
    },
    cue: {
        cone: {
            disc3: [
                [2, 0, 0],
                [0, 2, 0],
            ],
        },
    },
});

describe("a clip-driven particle property", () => {
    it("writes the clip's value times its factor, creating the field", () => {
        const s = system();
        driveSystem(s, { sys: 0, path: "/simSpeed", k: 1 }, 0.1, 1, false);
        expect(s.simSpeed).toBe(0.1);
    });

    it("rescales the exported value by the clip's value over the serialized one, from the exported value each time", () => {
        const s = system();
        const w = { sys: 0, path: "/startSize/max", by: 0.15 };
        driveSystem(s, w, 0.9, 0.15, false);
        expect((s.startSize as { max: number }).max).toBeCloseTo(90, 9);
        driveSystem(s, w, 0.3, 0.15, false);
        expect((s.startSize as { max: number }).max).toBeCloseTo(30, 9);
        expect((s.startSize as { min: number }).min).toBe(3);
    });

    it("rescales every point of a curve and every component of a vector", () => {
        const s = system();
        driveSystem(s, { sys: 0, path: "/noise/strengthCurve/curve", by: 1 }, 0.2, 1, false);
        expect((s.noise as { strengthCurve: { curve: { t: number; v: number }[] } }).strengthCurve.curve).toEqual([
            { t: 0, v: 0 },
            { t: 1, v: 20 },
        ]);
        const k = { keys: [[0, 0.5, 0, 0]], s: 1, m: 4, a: 2, p: true };
        const keyed: Posed = {
            noise: {
                strengthCurve: {
                    mode: "curve",
                    curve: [
                        { t: 0, v: 4, k },
                        { t: 1, v: 4 },
                    ],
                },
            },
        };
        driveSystem(keyed, { sys: 0, path: "/noise/strengthCurve/curve", by: 1 }, 0.25, 1, false);
        driveSystem(keyed, { sys: 0, path: "/noise/strengthCurve/curve", by: 1 }, 0.5, 1, false);
        expect((keyed.noise as { strengthCurve: { curve: unknown[] } }).strengthCurve.curve).toEqual([
            { t: 0, v: 2, k: { ...k, m: 2, a: 1 } },
            { t: 1, v: 2 },
        ]);
        driveSystem(s, { sys: 0, path: "/cue/cone/disc3/1", by: 2 }, 0, 2, false);
        expect((s.cue as { cone: { disc3: number[][] } }).cone.disc3).toEqual([
            [2, 0, 0],
            [0, 0, 0],
        ]);
    });

    it("leaves a system alone when the path names nothing it has", () => {
        const s = system();
        driveSystem(s, { sys: 0, path: "/spawn3/radius", by: 0.03 }, 1, 0.03, false);
        expect(s.spawn3).toBeUndefined();
    });

    it("pre-rolls a system that wakes with its prefab on the serialized value, and any other on the clip's", () => {
        const s = system();
        const w = { sys: 0, path: "/startSize/max", by: 0.15 };
        driveSystem(s, w, 0.9, 0.15, true);
        s.storyPose?.(true);
        expect((s.startSize as { max: number }).max).toBeCloseTo(15, 9);
        s.storyPose?.(false);
        expect((s.startSize as { max: number }).max).toBeCloseTo(90, 9);
        driveSystem(s, w, 0.6, 0.15, false);
        s.storyPose?.(true);
        expect((s.startSize as { max: number }).max).toBeCloseTo(60, 9);
    });
});
