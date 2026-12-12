import { describe, expect, it } from "vitest";
import FIX from "./effectScale.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const { frameScaleNow, frameTurns, turnFrames } = await import("./effectStage");

const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
/** The container's own carry of a Local system, as the follow reshape takes it: each axis' ratio to rest, 1 where rest is 0. */
const carry = (now: readonly number[], rest: readonly number[], j: number) => (Math.abs(rest[j]) > 1e-9 ? now[j] / rest[j] : 1);

describe("a Local-scaling quad whose node a clip scales, against the engine's triple per frame", () => {
    it("draws width by the scale's x and height by its z on every frame of avg_072_speech #5, #8 and #11, where y rests at 0", () => {
        let frames = 0;
        let moved = 0;
        for (const s of FIX.systems) {
            for (const [t, bits, w, h] of s.frames as [number, number[], number, number][]) {
                const own = bits.map(fw);
                const now = frameScaleNow(s.alignScale, own, s.rest);
                const height = (now[2] / s.alignScale[2]) * carry(own, s.rest, 1);
                const width = (now[0] / s.alignScale[0]) * carry(own, s.rest, 0);
                expect(height, `${s.name} t ${t}`).toBeCloseTo(h, 9);
                expect(width, `${s.name} t ${t}`).toBeCloseTo(w, 9);
                if (Math.abs(h - 1) > 1e-3) moved++;
                frames++;
            }
        }
        expect(frames).toBe(3 * 601);
        expect(moved).toBeGreaterThan(1000);
    });

    it("takes the node's own scale each step through the stage's frame turns, and leaves a system off Local scaling alone", () => {
        const s = FIX.systems[0];
        const sys = { followBone: "#12", storyNeeds: ["frameTurned"], alignFrame: [1, 0, 0, 0, 1, 0, 0, 0, 1], alignLocal: true, alignScale: [...s.alignScale], scalingMode: 1 };
        const other = { ...sys, alignScale: [...s.alignScale], scalingMode: 0 };
        const turns = frameTurns([sys, other] as unknown as Parameters<typeof frameTurns>[0]);
        type Row = [number, number, number];
        const id: [Row, Row, Row] = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ];
        const own = (s.frames[0][1] as number[]).map(fw);
        turnFrames(
            turns,
            () => id,
            () => 0,
            () => [own, s.rest],
        );
        expect(sys.alignScale[2]).toBeCloseTo(s.alignScale[2] * (own[2] / s.rest[2]), 12);
        expect(sys.alignScale[0]).toBe(s.alignScale[0]);
        expect(other.alignScale).toEqual(s.alignScale);
    });

    it("keeps the static scale where the container's y carry is zero, so no height divides by it", () => {
        expect(frameScaleNow([2, 1, 2], [1, 0, 1], [1, 1, 1])).toEqual([2, 1, 2]);
        expect(frameScaleNow([2, 1, 2], [1, 2, 3], [1, 1, 1])).toEqual([2, 2, 3]);
    });
});
