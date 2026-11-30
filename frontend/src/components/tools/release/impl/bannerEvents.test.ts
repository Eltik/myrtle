import { describe, expect, it } from "vitest";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import { bannersByEvent, eventIdForBanner } from "./bannerEvents";

const DAY = 86_400;

function event(cnId: string, cnStart: number, days: number, hasStage = true): ReleaseEvent {
    return { cnId, cnStart, cnEnd: cnStart + days * DAY - 1, hasStage } as ReleaseEvent;
}

describe("eventIdForBanner", () => {
    const events = [event("act1side", 100 * DAY, 14), event("act2sre", 110 * DAY, 10), event("act3sign", 100 * DAY, 30, false)];

    it("takes the anchor when that activity is listed", () => {
        expect(eventIdForBanner({ anchorActivity: "act3sign", cnOpen: 500 * DAY }, events)).toBe("act3sign");
    });

    it("ignores an anchor that is not in the list and falls back to the window", () => {
        expect(eventIdForBanner({ anchorActivity: "gone", cnOpen: 101 * DAY }, events)).toBe("act1side");
    });

    it("picks the latest-starting stage event whose window holds the opening", () => {
        expect(eventIdForBanner({ anchorActivity: null, cnOpen: 111 * DAY }, events)).toBe("act2sre");
    });

    it("accepts an opening up to a day before the event", () => {
        expect(eventIdForBanner({ anchorActivity: null, cnOpen: 99 * DAY }, events)).toBe("act1side");
        expect(eventIdForBanner({ anchorActivity: null, cnOpen: 99 * DAY - 1 }, events)).toBeNull();
    });

    it("never hosts on a stage-less activity by window alone", () => {
        expect(eventIdForBanner({ anchorActivity: null, cnOpen: 125 * DAY }, events)).toBeNull();
    });
});

describe("bannersByEvent", () => {
    it("groups hosted banners in input order and keeps the rest", () => {
        const events = [event("act1side", 100 * DAY, 14)];
        const a = { anchorActivity: null, cnOpen: 100 * DAY, id: "a" };
        const b = { anchorActivity: null, cnOpen: 300 * DAY, id: "b" };
        const c = { anchorActivity: "act1side", cnOpen: 400 * DAY, id: "c" };
        const { byEvent, unhosted } = bannersByEvent([a, b, c], events);
        expect(byEvent.get("act1side")).toEqual([a, c]);
        expect(unhosted).toEqual([b]);
    });
});
