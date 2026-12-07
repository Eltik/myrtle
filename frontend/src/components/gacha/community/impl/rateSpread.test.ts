import { describe, expect, it } from "vitest";
import { bucketIndex, callerMarker, edgeDigits, markerFraction, rateBars, ratePercent, TOP_CEILING_PCT, TOP_FLOOR_PCT, topShare, topShareDisplay } from "./rateSpread";
import { COUNTED, rateFixture } from "./rateSpread.fixtures";

const h = {
    bucketWidthPct: 0.5,
    minPct: 1,
    medianPct: 2,
    maxPct: 3,
    buckets: [
        { fromPct: 1, toPct: 1.5, count: 2 },
        { fromPct: 1.5, toPct: 2, count: 5 },
        { fromPct: 2, toPct: 3, count: 1 },
    ],
};

describe("bucketIndex", () => {
    it("puts a rate in the half-open bucket it falls in", () => {
        expect(bucketIndex(h, 1)).toBe(0);
        expect(bucketIndex(h, 1.4999)).toBe(0);
        expect(bucketIndex(h, 1.5)).toBe(1);
    });

    it("keeps the highest rate in the last bucket", () => {
        expect(bucketIndex(h, 3)).toBe(2);
    });

    it("is -1 outside the buckets or with no rate", () => {
        expect(bucketIndex(h, 0.5)).toBe(-1);
        expect(bucketIndex(h, 3.01)).toBe(-1);
        expect(bucketIndex(h, null)).toBe(-1);
        expect(bucketIndex(h, Number.NaN)).toBe(-1);
    });
});

describe("rateBars", () => {
    it("marks exactly the caller's bucket", () => {
        expect(rateBars(h, 1.7).map((b) => b.isCaller)).toEqual([false, true, false]);
        expect(rateBars(h, null).some((b) => b.isCaller)).toBe(false);
    });

    it("keeps every counted player on the real figures", () => {
        const d = rateFixture();
        expect(rateBars(d.sixStar, null).reduce((s, b) => s + b.count, 0)).toBe(COUNTED);
        expect(rateBars(d.fiveStar, null).reduce((s, b) => s + b.count, 0)).toBe(COUNTED);
        expect(bucketIndex(d.sixStar, d.sixStar.minPct)).toBe(0);
        expect(bucketIndex(d.sixStar, d.sixStar.maxPct)).toBe(d.sixStar.buckets.length - 1);
    });
});

describe("topShare", () => {
    it("is the share at or above the caller, the caller included", () => {
        expect(topShare({ below: 905, counted: 1361 })).toBeCloseTo(456 / 1361, 10);
        expect(topShare({ below: 1360, counted: 1361 })).toBeCloseTo(1 / 1361, 10);
        expect(topShare({ below: 0, counted: 1361 })).toBe(1);
    });

    it("is null with no rank or nobody counted", () => {
        expect(topShare(null)).toBeNull();
        expect(topShare({ below: 0, counted: 0 })).toBeNull();
    });
});

describe("ratePercent", () => {
    it("formats a percent value with fixed decimals", () => {
        expect(ratePercent(2.7837, "en")).toBe("2.78%");
        expect(ratePercent(13.6735, "en")).toBe("13.67%");
        expect(ratePercent(5, "en", 1)).toBe("5.0%");
        expect(ratePercent(9.2357, "fr")).toBe("9,24 %");
    });
});

describe("edgeDigits", () => {
    it("shows enough decimals to tell edges apart", () => {
        expect(edgeDigits(1)).toBe(0);
        expect(edgeDigits(0.5)).toBe(1);
        expect(edgeDigits(0.25)).toBe(2);
        expect(edgeDigits(0.1)).toBe(1);
        expect(edgeDigits(1 / 3)).toBe(3);
    });
});

describe("topShareDisplay", () => {
    it("prints the single highest of 1,361 as under 0.1%, not as a rounded number", () => {
        expect(topShareDisplay(topShare({ below: 1360, counted: 1361 }) ?? -1)).toEqual({ kind: "under", pct: TOP_FLOOR_PCT });
    });

    it("prints the single highest of 50,000 as under 0.1%, never 0.0%", () => {
        expect(topShareDisplay(topShare({ below: 49999, counted: 50000 }) ?? -1)).toEqual({ kind: "under", pct: TOP_FLOOR_PCT });
    });

    it("prints the lowest rate as the whole population", () => {
        expect(topShareDisplay(topShare({ below: 0, counted: 1361 }) ?? -1)).toEqual({ kind: "exact", pct: 100 });
    });

    it("prints the second-lowest rate of 50,000 as over 99.9%, never 100.0%", () => {
        expect(topShareDisplay(topShare({ below: 1, counted: 50000 }) ?? -1)).toEqual({ kind: "over", pct: TOP_CEILING_PCT });
    });

    it("keeps a share at the floor as a number", () => {
        expect(topShareDisplay(0.001)).toEqual({ kind: "exact", pct: 0.1 });
    });
});

describe("markerFraction", () => {
    it("places a rate inside its bucket, not at the bucket's centre", () => {
        expect(markerFraction(h, 1)).toBe(0);
        expect(markerFraction(h, 1.25)).toBeCloseTo(0.5 / 3, 10);
        expect(markerFraction(h, 1.9)).toBeCloseTo(1.8 / 3, 10);
        expect(markerFraction(h, 2.5)).toBeCloseTo(2.5 / 3, 10); // a wider last bucket still takes one bar's width
        expect(markerFraction(h, 3)).toBe(1);
    });

    it("has no place for a rate off the chart or a missing one", () => {
        expect(markerFraction(h, 0.99)).toBeNull();
        expect(markerFraction(h, 3.01)).toBeNull();
        expect(markerFraction(h, null)).toBeNull();
        expect(markerFraction({ ...h, buckets: [] }, 2)).toBeNull();
    });

    it("puts the live median 6-star rate 6.1348 bars in from the left of 16", () => {
        expect(markerFraction(rateFixture().sixStar, 2.7837)).toBeCloseTo(6.1348 / 16, 10);
    });
});

describe("callerMarker", () => {
    it("draws no line for a viewer under the pull minimum", () => {
        expect(callerMarker(h, { pct: 1.9, meetsThreshold: false, included: true })).toBeNull();
        expect(callerMarker(h, null)).toBeNull();
    });

    it("marks a counted viewer at their exact rate", () => {
        const marker = callerMarker(h, { pct: 1.9, meetsThreshold: true, included: true });
        expect(marker?.counted).toBe(true);
        expect(marker?.fraction).toBeCloseTo(1.8 / 3, 10);
    });

    it("still places a viewer who is left out of the bars, without counting them", () => {
        expect(callerMarker(h, { pct: 1.9, meetsThreshold: true, included: false })?.counted).toBe(false);
    });

    it("draws no line for a rate past the last bar", () => {
        expect(callerMarker(h, { pct: 3.2, meetsThreshold: true, included: false })).toBeNull();
    });
});
