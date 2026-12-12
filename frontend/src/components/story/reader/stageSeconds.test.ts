import { describe, expect, it } from "vitest";
import { MAX_FRAME_STEP, StageSeconds } from "./stageSeconds";

describe("StageSeconds", () => {
    it("adds each frame's step from the first sample", () => {
        const s = new StageSeconds();
        expect(s.at(1000, "a")).toBe(0);
        expect(s.at(1016, "a")).toBeCloseTo(0.016, 9);
        expect(s.at(1050, "a")).toBeCloseTo(0.05, 9);
    });

    it("steps cap at a tenth of a second and the first epoch-less sample starts at zero", () => {
        expect(MAX_FRAME_STEP).toBe(0.1);
        const s = new StageSeconds();
        expect(s.at(500)).toBe(0);
        expect(s.at(2500)).toBeCloseTo(0.1, 9);
    });

    it("a frame after a long gap advances one capped step, and resume drops the gap entirely", () => {
        const s = new StageSeconds();
        s.at(0, "a");
        expect(s.at(5000, "a")).toBeCloseTo(MAX_FRAME_STEP, 9);
        s.resume(60000);
        expect(s.at(60020, "a")).toBeCloseTo(MAX_FRAME_STEP + 0.02, 9);
    });

    it("a clock running backwards does not rewind", () => {
        const s = new StageSeconds();
        s.at(100, "a");
        s.at(150, "a");
        expect(s.at(120, "a")).toBeCloseTo(0.05, 9);
    });

    it("a held clock stays at zero and resumes from zero without the held time", () => {
        const s = new StageSeconds();
        s.at(0, "a", true);
        expect(s.at(50, "a", true)).toBe(0);
        expect(s.at(80, "a")).toBeCloseTo(0.03, 9);
    });

    it("a new epoch starts over; an absent epoch keeps the current one", () => {
        const s = new StageSeconds();
        s.at(0, "a");
        s.at(80, "a");
        expect(s.at(90)).toBeCloseTo(0.09, 9);
        expect(s.at(100, "b")).toBe(0);
        expect(s.at(116, "b")).toBeCloseTo(0.016, 9);
    });
});
