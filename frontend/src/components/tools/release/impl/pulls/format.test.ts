import { describe, expect, it } from "vitest";
import { axisEndMargin, axisLabelWidth, expectedCount, oddsPercent, tidyCeil, tidyTicks } from "./format";

describe("oddsPercent", () => {
    it.each([
        [0.863, "86.3%"],
        [0.2962, "29.6%"],
        [0.5059, "50.6%"],
        [0.85, "85.0%"],
        [0.0866, "8.7%"],
        [0.01, "1.0%"],
        [0.0042, "0.42%"],
        [0.00999, "1.00%"],
        [0, "0.0%"],
        [1, "100.0%"],
    ])("formats %s as %s", (value, text) => {
        expect(oddsPercent(value, "en")).toBe(text);
    });

    it("never rounds a possible outcome to 0% or a miss to 100%", () => {
        expect(oddsPercent(0.00001, "en")).toBe("<0.01%");
        expect(oddsPercent(0.9996, "en")).toBe(">99.9%");
    });

    it("clamps out-of-range and non-finite input", () => {
        expect(oddsPercent(1.2, "en")).toBe("100.0%");
        expect(oddsPercent(-0.1, "en")).toBe("0.0%");
        expect(oddsPercent(Number.NaN, "en")).toBe("0.0%");
    });
});

describe("expectedCount", () => {
    it("always shows two decimals", () => {
        expect(expectedCount(1, "en")).toBe("1.00");
        expect(expectedCount(5.0234, "en")).toBe("5.02");
        expect(expectedCount(0.5, "en")).toBe("0.50");
    });
});

describe("axis sizing", () => {
    it("fits the longest tick label", () => {
        expect(axisLabelWidth(["0%", "25%", "100%"])).toBe(axisLabelWidth(["100%"]));
        expect(axisLabelWidth(["1,000"])).toBeGreaterThan(axisLabelWidth(["500"]));
        expect(axisLabelWidth(["100%"])).toBeGreaterThanOrEqual(4 * 6.1);
    });

    it("leaves room for half the last x label past the plot", () => {
        expect(axisEndMargin("1000")).toBeGreaterThanOrEqual((4 * 6.1) / 2);
        expect(axisEndMargin("")).toBe(8);
    });
});

describe("tidyCeil", () => {
    it.each([
        [0, 0],
        [87, 90],
        [290, 300],
        [310, 350],
        [520, 600],
        [1000, 1000],
    ])("rounds %s up to %s", (value, bound) => {
        expect(tidyCeil(value)).toBe(bound);
    });
});

describe("tidyTicks", () => {
    it("starts at 0 and steps by a round number", () => {
        expect(tidyTicks(300, 1100)).toEqual([0, 20, 40, 60, 80, 100, 120, 140, 160, 180, 200, 220, 240, 260, 280, 300]);
        expect(tidyTicks(300, 300)).toEqual([0, 100, 200, 300]);
    });

    it("stays inside the data, which only holds even pull counts", () => {
        const ticks = tidyTicks(598, 600);
        expect(ticks[ticks.length - 1]).toBeLessThanOrEqual(598);
        for (const v of ticks) expect(v % 2).toBe(0);
    });

    it("widens the step as the domain grows", () => {
        const narrow = tidyTicks(300, 600);
        const wide = tidyTicks(1200, 600);
        expect(wide[1] - wide[0]).toBeGreaterThan(narrow[1] - narrow[0]);
    });

    it("handles an empty domain", () => {
        expect(tidyTicks(0, 600)).toEqual([0]);
    });
});
