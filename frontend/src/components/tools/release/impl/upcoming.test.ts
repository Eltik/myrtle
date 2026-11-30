import { describe, expect, it } from "vitest";
import type { LagModel } from "#/types/generated/LagModel";
import type { ReleaseBanner } from "#/types/generated/ReleaseBanner";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import type { Resolution } from "#/types/generated/Resolution";
import { bannerOwnDate, buildUpcoming, compareBanners, formatReleaseDate, formatReleaseDay, formatReleaseRange, opReward, releaseDaysFrom, ruleTone, runDays, shareBadge, tileRule } from "./upcoming";

const DAY = 86_400;
const TODAY = new Date(2026, 10, 29, 12);
const NOW = Math.floor(TODAY.getTime() / 1000);
const MODEL = { medianDays: 180 } as LagModel;

function est(at: number): Resolution {
    return { status: "estimated", enStart: at, lo: at - 3 * DAY, hi: at + 3 * DAY };
}

function event(cnId: string, enStart: number, over: Partial<ReleaseEvent> = {}): ReleaseEvent {
    const cnStart = enStart - 180 * DAY;
    return { cnId, nameCn: cnId, nameEn: null, activityType: "TYPE_ACT", hasStage: true, cnStart, cnEnd: cnStart + 14 * DAY, opStages: [], farmStages: [], missionTokens: 0, shop: null, nameEnAuto: null, imagePath: null, resolution: est(enStart), ...over };
}

function banner(cnPoolId: string, enStart: number, over: Partial<ReleaseBanner> = {}): ReleaseBanner {
    const cnOpen = enStart - 180 * DAY;
    return {
        cnPoolId,
        ruleType: "SINGLE",
        nameCn: cnPoolId,
        cnOpen,
        cnEnd: cnOpen + 14 * DAY,
        returning: false,
        featured6: [],
        featured5: [],
        debutChars: [],
        anchorActivity: null,
        alignment: { method: "none" },
        enFeatured6: [],
        overrideFeatured: [],
        nameEnAuto: null,
        imagePath: null,
        resolution: est(enStart),
        declaredShareEach: null,
        linkageLoopAt: null,
        enOnly: false,
        ...over,
    } as ReleaseBanner;
}

const base = { model: MODEL, today: TODAY, showPast: false, stageOnly: true };

describe("opReward", () => {
    it("sums the prime on every stage and ignores junk", () => {
        expect(opReward({ opStages: [] })).toBe(0);
        expect(
            opReward({
                opStages: [
                    { stageId: "a", code: "A-1", op: 1, challenge: false },
                    { stageId: "b", code: "A-1 CM", op: 2, challenge: true },
                    { stageId: "c", code: "x", op: Number.NaN, challenge: false },
                ],
            }),
        ).toBe(3);
    });
});

describe("shareBadge", () => {
    it("prefers the declared share", () => {
        expect(shareBadge(banner("p", NOW, { ruleType: "NORMAL", declaredShareEach: 0.35 }), 2)).toEqual({ share: 0.35, source: "declared" });
    });

    it("falls back to the rule type's model share", () => {
        expect(shareBadge(banner("p", NOW, { ruleType: "LIMITED" }), 2)).toEqual({ share: 0.35, source: "model" });
        expect(shareBadge(banner("p", NOW, { ruleType: "SINGLE" }), 1)).toEqual({ share: 0.5, source: "model" });
        expect(shareBadge(banner("p", NOW, { ruleType: "DOUBLE" }), 2)).toEqual({ share: 0.25, source: "model" });
    });

    it("shows nothing where no per-operator number exists", () => {
        expect(shareBadge(banner("p", NOW, { ruleType: "ATTAIN", declaredShareEach: 0.5 }), 2)).toBeNull();
        expect(shareBadge(banner("p", NOW, { ruleType: "SPECIAL" }), 6)).toBeNull();
        expect(shareBadge(banner("p", NOW, { ruleType: "LIMITED", declaredShareEach: 0.35 }), 0)).toBeNull();
    });

    it("ignores a declared share that is not a usable number", () => {
        expect(shareBadge(banner("p", NOW, { ruleType: "SINGLE", declaredShareEach: 0 }), 1)).toEqual({ share: 0.5, source: "model" });
    });
});

describe("ruleTone", () => {
    it("colours known types and falls back for the rest", () => {
        expect(ruleTone("LIMITED")).toContain("orange");
        expect(ruleTone("SOMETHING_NEW")).toContain("slate");
    });
});

describe("compareBanners", () => {
    it("orders by date, then rule rank, then id", () => {
        const items = [banner("c", NOW + 10 * DAY, { ruleType: "NORMAL" }), banner("b", NOW + 10 * DAY, { ruleType: "LIMITED" }), banner("a", NOW + 20 * DAY, { ruleType: "LIMITED" }), banner("d", NOW + 10 * DAY, { ruleType: "LIMITED" })].map((b) => ({
            banner: b,
            at: b.resolution.status === "estimated" ? b.resolution.enStart : 0,
            six: [],
            five: [],
            tiles: [],
            tileRarity: 6 as const,
            share: null,
            rateUp: "featured" as const,
            ownDate: false,
            past: false,
        }));
        expect(items.sort(compareBanners).map((i) => i.banner.cnPoolId)).toEqual(["b", "d", "c", "a"]);
    });
});

describe("bannerOwnDate", () => {
    const e = event("e", NOW);
    it("is false on the event's own day", () => {
        expect(bannerOwnDate(banner("b", NOW), NOW + 3600, e, NOW)).toBe(false);
    });
    it("is true on another day, for a returning pool, or a different undated status", () => {
        expect(bannerOwnDate(banner("b", NOW), NOW + 7 * DAY, e, NOW)).toBe(true);
        expect(bannerOwnDate(banner("b", NOW, { returning: true }), NOW, e, NOW)).toBe(true);
        expect(bannerOwnDate(banner("b", NOW, { resolution: { status: "independent" } }), NOW, e, NOW)).toBe(true);
    });
});

describe("buildUpcoming", () => {
    it("merges event rows and unhosted banner rows chronologically", () => {
        const events = [event("late", NOW + 40 * DAY), event("soon", NOW + 5 * DAY)];
        const hosted = banner("hosted", NOW + 5 * DAY, { anchorActivity: "soon" });
        const loose = banner("loose", NOW + 20 * DAY, { ruleType: "NORMAL", cnOpen: 1 });
        const out = buildUpcoming({ ...base, events, banners: [loose, hosted] });
        expect(out.rows.map((r) => r.key)).toEqual(["event:soon", "banner:loose", "event:late"]);
        const soon = out.rows[0];
        expect(soon?.kind === "event" && soon.banners.map((b) => b.banner.cnPoolId)).toEqual(["hosted"]);
        expect(out.shownEvents).toBe(2);
        expect(out.shownBanners).toBe(2);
    });

    it("hosts by window and orders the banners inside an event", () => {
        const e = event("ev", NOW + 5 * DAY);
        const normal = banner("n", NOW + 5 * DAY, { ruleType: "NORMAL", cnOpen: e.cnStart });
        const limited = banner("l", NOW + 5 * DAY, { ruleType: "LIMITED", cnOpen: e.cnStart });
        const later = banner("x", NOW + 12 * DAY, { ruleType: "LIMITED", cnOpen: e.cnStart + 7 * DAY });
        const out = buildUpcoming({ ...base, events: [e], banners: [normal, later, limited] });
        expect(out.rows).toHaveLength(1);
        const row = out.rows[0];
        expect(row?.kind === "event" && row.banners.map((b) => [b.banner.cnPoolId, b.ownDate])).toEqual([
            ["l", false],
            ["n", false],
            ["x", true],
        ]);
    });

    it("takes featured operators with the pulls planner's precedence and keeps 5-stars apart", () => {
        const b = banner("b", NOW, { featured6: ["cn6"], enFeatured6: ["en6"], featured5: ["five", "en6"] });
        const out = buildUpcoming({ ...base, events: [], banners: [b] });
        const row = out.rows[0];
        expect(row?.kind === "banner" && [row.entry.six, row.entry.five, row.entry.share]).toEqual([["en6"], ["five"], { share: 0.5, source: "model" }]);
    });

    it("drops the past unless asked, but keeps a past event that still hosts an upcoming banner", () => {
        const old = event("old", NOW - 60 * DAY);
        const oldBanner = banner("ob", NOW - 60 * DAY, { anchorActivity: "old" });
        const host = event("host", NOW - 30 * DAY);
        const live = banner("live", NOW + 2 * DAY, { anchorActivity: "host" });
        const hidden = buildUpcoming({ ...base, events: [old, host], banners: [oldBanner, live] });
        expect(hidden.rows.map((r) => r.key)).toEqual(["event:host"]);
        expect(hidden.shownBanners).toBe(1);
        const shown = buildUpcoming({ ...base, showPast: true, events: [old, host], banners: [oldBanner, live] });
        expect(shown.rows.map((r) => [r.key, r.past])).toEqual([
            ["event:old", true],
            ["event:host", true],
        ]);
        expect(shown.shownBanners).toBe(2);
    });

    it("keeps a recently closed row inside the grace window", () => {
        const out = buildUpcoming({ ...base, events: [event("recent", NOW - 10 * DAY)], banners: [] });
        expect(out.rows.map((r) => [r.key, r.past])).toEqual([["event:recent", false]]);
    });

    it("hides stage-less events on request and turns their banners into banner rows", () => {
        const story = event("story", NOW + 3 * DAY, { hasStage: false });
        const b = banner("b", NOW + 3 * DAY, { anchorActivity: "story" });
        const stageOnly = buildUpcoming({ ...base, events: [story], banners: [b] });
        expect(stageOnly.rows.map((r) => r.key)).toEqual(["banner:b"]);
        expect(stageOnly.shownEvents).toBe(0);
        const all = buildUpcoming({ ...base, stageOnly: false, events: [story], banners: [b] });
        expect(all.rows.map((r) => r.key)).toEqual(["event:story"]);
    });

    it("sorts an undated row at its CN start plus the median lag", () => {
        const undated = event("undated", NOW + 10 * DAY, { resolution: { status: "unmodelled" } });
        const dated = event("dated", NOW + 5 * DAY);
        const out = buildUpcoming({ ...base, events: [undated, dated], banners: [] });
        expect(out.rows.map((r) => r.key)).toEqual(["event:dated", "event:undated"]);
    });
});

describe("release date formatting", () => {
    const lateJul30 = Date.UTC(2026, 6, 30, 23, 30) / 1000;
    const aug20 = Date.UTC(2026, 7, 20, 23, 30) / 1000;
    const t = (_key: string, v?: Record<string, unknown>) => `${v?.start} to ${v?.end}`;

    it("prints the day in the zone given", () => {
        expect(formatReleaseDay(lateJul30, "en-US", "UTC")).toBe("Jul 30");
        expect(formatReleaseDay(lateJul30, "en-US", "Asia/Tokyo")).toBe("Jul 31");
        expect(formatReleaseDate(lateJul30, "en-US", "UTC")).toBe("Jul 30, 2026");
        expect(formatReleaseDate(lateJul30, "en-US", "Asia/Tokyo")).toBe("Jul 31, 2026");
        expect(formatReleaseRange(lateJul30, aug20, "en-US", t, "UTC")).toBe("Jul 30 to Aug 20, 2026");
        expect(formatReleaseRange(lateJul30, aug20, "en-US", t, "Asia/Tokyo")).toBe("Jul 31 to Aug 21, 2026");
    });

    it("counts days in the same zone as the printed date", () => {
        const today = new Date(Date.UTC(2026, 6, 28, 1));
        expect(releaseDaysFrom(lateJul30, today, "UTC")).toBe(2);
        expect(releaseDaysFrom(lateJul30, today, "Asia/Tokyo")).toBe(3);
        expect(releaseDaysFrom(Date.UTC(2026, 6, 28, 0) / 1000, today, "UTC")).toBe(0);
    });
});

describe("tileRule", () => {
    it("shows the 6-stars alone when there are any", () => {
        expect(tileRule(["a", "b"], ["c"])).toEqual({ tiles: ["a", "b"], tileRarity: 6 });
    });
    it("falls back to the 5-stars only when no 6-star is featured", () => {
        expect(tileRule([], ["c", "d"])).toEqual({ tiles: ["c", "d"], tileRarity: 5 });
        expect(tileRule([], [])).toEqual({ tiles: [], tileRarity: 5 });
    });
    it("is what buildUpcoming hands each banner", () => {
        const out = buildUpcoming({ ...base, events: [], banners: [banner("b", NOW, { featured6: ["six"], featured5: ["five"] })] });
        const row = out.rows[0];
        expect(row?.kind === "banner" && [row.entry.tiles, row.entry.tileRarity]).toEqual([["six"], 6]);
    });
});

describe("EN-scheduled banners", () => {
    const independent: Resolution = { status: "independent" };
    const scheduled = (id: string, enDay: number, over: Partial<ReleaseBanner> = {}) => banner(id, NOW + enDay * DAY, { ruleType: "NORMAL", resolution: independent, ...over });

    it("pulls interleaved undated rows out of the list and groups them per rule type", () => {
        const events = [event("e1", NOW + 2 * DAY, { cnStart: 10, cnEnd: 20 }), event("e2", NOW + 20 * DAY, { cnStart: 30, cnEnd: 40 })];
        const out = buildUpcoming({ ...base, events, banners: [scheduled("n1", 1), scheduled("n2", 10), scheduled("n3", 30), scheduled("c1", 5, { ruleType: "CLASSIC" })] });
        expect(out.rows.map((r) => r.key)).toEqual(["event:e1", "event:e2"]);
        expect(out.scheduled.map((r) => (r.kind === "group" ? [r.key, r.entries.map((e) => e.banner.cnPoolId)] : [r.key]))).toEqual([["banner:c1"], ["group:NORMAL", ["n1", "n2", "n3"]]]);
        expect(out.shownBanners).toBe(4);
        expect(out.shownEvents).toBe(2);
    });

    it("keeps dated and returning banner-only rows in place and the remaining order unchanged", () => {
        const events = [event("e1", NOW + 2 * DAY, { cnStart: 10, cnEnd: 20 }), event("e2", NOW + 20 * DAY, { cnStart: 30, cnEnd: 40 })];
        const dated = banner("d1", NOW + 10 * DAY, { ruleType: "NORMAL", cnOpen: 1000 });
        const returning = banner("r1", NOW + 15 * DAY, { returning: true, cnOpen: 2000 });
        const out = buildUpcoming({ ...base, events, banners: [scheduled("n1", 5), dated, returning] });
        expect(out.rows.map((r) => r.key)).toEqual(["event:e1", "banner:d1", "banner:r1", "event:e2"]);
        expect(out.scheduled.map((r) => r.key)).toEqual(["banner:n1"]);
    });

    it("leaves banners hosted under an event where they are", () => {
        const e = event("e1", NOW + 2 * DAY);
        const out = buildUpcoming({ ...base, events: [e], banners: [scheduled("n1", 2, { anchorActivity: "e1" })] });
        expect(out.scheduled).toEqual([]);
        const row = out.rows[0];
        expect(row?.kind === "event" && row.banners.map((b) => b.banner.cnPoolId)).toEqual(["n1"]);
    });
});

describe("Kernel and EN-only banners", () => {
    it("never sit under an event, even when the event's window holds them", () => {
        const at = NOW + 30 * DAY;
        const hosted = { anchorActivity: "act1side" };
        const out = buildUpcoming({
            ...base,
            events: [event("act1side", at)],
            banners: [banner("std", at, hosted), banner("CLASSIC_DOUBLE_EN_1", at, { ...hosted, ruleType: "CLASSIC_DOUBLE" }), banner("FESCLASSIC_EN_1", at, { ...hosted, ruleType: "FESCLASSIC" }), banner("DOUBLE_EN_1", at, { ...hosted, ruleType: "DOUBLE", enOnly: true })],
        });
        const hostedIds = out.rows.flatMap((r) => (r.kind === "event" ? r.banners.map((b) => b.banner.cnPoolId) : []));
        const looseIds = out.rows.flatMap((r) => (r.kind === "banner" ? [r.entry.banner.cnPoolId] : []));
        expect(hostedIds).toEqual(["std"]);
        expect(looseIds.sort()).toEqual(["CLASSIC_DOUBLE_EN_1", "DOUBLE_EN_1", "FESCLASSIC_EN_1"]);
    });
});

describe("runDays", () => {
    it("uses EN's own window when both ends are known", () => {
        expect(runDays({ status: "confirmed", enId: "x", enStart: 10 * DAY, enEnd: 24 * DAY - 1 }, 0, 7 * DAY)).toBe(14);
    });

    it("falls back to the CN window for an estimate or an open-ended override", () => {
        expect(runDays(est(50 * DAY), 3 * DAY, 13 * DAY)).toBe(10);
        expect(runDays({ status: "override", enId: null, enStart: 50 * DAY, enEnd: null, source: "s", note: "" }, 3 * DAY, 24 * DAY)).toBe(21);
    });

    it("says nothing for a window with no length", () => {
        expect(runDays({ status: "independent" }, 5 * DAY, 5 * DAY)).toBeNull();
        expect(runDays({ status: "unmodelled" }, 5 * DAY, 0)).toBeNull();
    });
});
