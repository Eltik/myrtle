import { describe, expect, it } from "vitest";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import { REVIEW_BANNER_AFTER_SECS, REVIEW_BANNER_BEFORE_SECS, reviewParentEvent } from "./reviews";

const DAY = 86_400;
const REVIEW = 1000 * DAY;

const event = (cnId: string, cnStart: number, days = 14): ReleaseEvent => ({ cnId, cnStart, cnEnd: cnStart + days * DAY - 1, hasStage: true }) as ReleaseEvent;
const banner = (cnOpen: number, ruleType = "LIMITED", anchorActivity: string | null = null) => ({ cnOpen, ruleType, anchorActivity });

describe("reviewParentEvent", () => {
    const events = [event("act_limited", REVIEW + 7 * DAY), event("act_far", REVIEW + 40 * DAY), event("act_early", REVIEW - 10 * DAY, 30)];

    it("hangs a review under the event hosting the limited banner a week later", () => {
        expect(reviewParentEvent(REVIEW, [banner(REVIEW + 7 * DAY)], events)).toBe("act_limited");
    });

    it("takes a limited banner on the window's late edge and drops one a second past it", () => {
        const late = REVIEW + REVIEW_BANNER_AFTER_SECS;
        const lateEvents = [event("act_late", late)];
        expect(reviewParentEvent(REVIEW, [banner(late)], lateEvents)).toBe("act_late");
        expect(reviewParentEvent(REVIEW, [banner(late + 1)], lateEvents)).toBeNull();
    });

    it("takes a limited banner on the window's early edge and drops one a second before it", () => {
        const early = REVIEW - REVIEW_BANNER_BEFORE_SECS;
        expect(reviewParentEvent(REVIEW, [banner(early)], events)).toBe("act_early");
        expect(reviewParentEvent(REVIEW, [banner(early - 1)], events)).toBeNull();
    });

    it("ignores banners that are not LIMITED", () => {
        expect(reviewParentEvent(REVIEW, [banner(REVIEW + 7 * DAY, "NORMAL"), banner(REVIEW + 7 * DAY, "SINGLE")], events)).toBeNull();
    });

    it("picks the nearest limited banner in the window", () => {
        const anchored = [banner(REVIEW + 20 * DAY, "LIMITED", "act_far"), banner(REVIEW + 7 * DAY, "LIMITED", "act_limited")];
        expect(reviewParentEvent(REVIEW, anchored, events)).toBe("act_limited");
    });

    it("falls back to the stage event hosting the banner when its anchor is not a planner event", () => {
        expect(reviewParentEvent(REVIEW, [banner(REVIEW + 7 * DAY, "LIMITED", "act_sign")], events)).toBe("act_limited");
    });

    it("has no parent when the banner resolves to no event", () => {
        expect(reviewParentEvent(REVIEW, [banner(REVIEW + 7 * DAY)], [])).toBeNull();
    });

    it("has no parent without banner data", () => {
        expect(reviewParentEvent(REVIEW, [], events)).toBeNull();
    });
});
