import { describe, expect, it } from "vitest";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import type { Resolution } from "#/types/generated/Resolution";
import type { SkinGroupArt } from "#/types/generated/SkinGroupArt";
import { balances, daysBefore, EMPTY_STATE, enEnded, type GroupArtMap, groupImagePath, type IPlanRow, type IPlanSkin, type IPlanState, limitedHostIds, mergeSameDay, nestRows, planGroups, rowDeviates, rowIncome, saleImagePath, settleSales, stageKey, stageOn } from "./plan";
import { reviewParentEvent } from "./reviews";

/** 奇象巡展's shape: two different stages share the code EE-01. */
const row = {
    key: "event:act1arkhub",
    rerun: false,
    ended: false,
    opStages: [
        { stageId: "act1arkhub_01", code: "EE-01", op: 1, challenge: false },
        { stageId: "act1arkhub_15", code: "EE-01", op: 1, challenge: false },
    ],
} as IPlanRow;
const [first, second] = row.opStages;

describe("stage picks", () => {
    it("keys stages that share a code apart", () => {
        expect(stageKey(first)).not.toBe(stageKey(second));
        const state: IPlanState = { ...EMPTY_STATE, stages: { [row.key]: { [stageKey(first)]: false } } };
        expect(stageOn(row, first, state, null)).toBe(false);
        expect(stageOn(row, second, state, null)).toBe(true);
        expect(rowIncome(row, state, null)).toBe(1);
    });

    it("still reads a plan saved under the old code keys", () => {
        const state: IPlanState = { ...EMPTY_STATE, stages: { [row.key]: { "EE-01": false } } };
        expect(rowIncome(row, state, null)).toBe(0);
    });

    it("lets a new pick override an old code-keyed one", () => {
        const state: IPlanState = { ...EMPTY_STATE, stages: { [row.key]: { "EE-01": false, [stageKey(second)]: true } } };
        expect(stageOn(row, first, state, null)).toBe(false);
        expect(stageOn(row, second, state, null)).toBe(true);
    });
});

describe("an event EN has closed", () => {
    const ended = { ...row, ended: true } as IPlanRow;
    const SEP_30_END = 1790765999; // 2026-09-30 10:59:59 UTC, an EN close

    it("counts none of its stages, ticked or not", () => {
        const state: IPlanState = { ...EMPTY_STATE, stages: { [row.key]: { [stageKey(first)]: true } } };
        expect(rowIncome(row, EMPTY_STATE, null)).toBe(2);
        expect(rowIncome(ended, EMPTY_STATE, null)).toBe(0);
        expect(rowIncome(ended, state, null)).toBe(0);
        expect(stageOn(ended, first, state, null)).toBe(false);
        expect(rowDeviates(ended, state, null)).toBe(false);
    });

    it("closes on a known EN end only", () => {
        const confirmed: Resolution = { status: "confirmed", enId: "x", enStart: SEP_30_END - 14 * 86_400, enEnd: SEP_30_END };
        expect(enEnded(confirmed, SEP_30_END - 1)).toBe(false);
        expect(enEnded(confirmed, SEP_30_END)).toBe(true);
        expect(enEnded({ status: "override", enId: null, enStart: 0, enEnd: null, source: "", note: "" }, SEP_30_END)).toBe(false);
        expect(enEnded({ status: "estimated", enStart: 0, lo: 0, hi: 0 }, SEP_30_END)).toBe(false);
    });
});

const skin = (skinId: string, groupName: string, brand: string, rerun: boolean, anchored = false, groupId = groupName) => ({ skinId, groupId, groupName, groupNameAuto: null, brand, rerun, anchored }) as unknown as IPlanSkin;
const card = (key: string, enStart: number, skins: IPlanSkin[], imagePath: string | null = null) => ({ key, enStart, skins: [...skins], imagePath, parentKey: null }) as unknown as IPlanRow;
// 2026-10-05 12:00 local, and the same day's evening.
const NOON = new Date(2026, 9, 5, 12).getTime() / 1000;
const EVENING = NOON + 8 * 3600;

describe("one card per release day", () => {
    it("folds a same-day sale into the event and keeps the next day's apart", () => {
        const event = card("event:act4mainss", NOON, [skin("a", "斗争血脉/XI", "boc", false, true)]);
        const sameDay = card("sale:same", EVENING, [skin("b", "Iteration Provident", "iteration", true), skin("a", "斗争血脉/XI", "boc", false)]);
        const nextDay = card("sale:next", NOON + 86_400, [skin("c", "EPOQUE/VII", "epoque", true)]);
        const left = mergeSameDay([sameDay, nextDay], [event], []);
        expect(left.map((r) => r.key)).toEqual(["sale:next"]);
        expect(event.skins.map((s) => [s.skinId, s.anchored])).toEqual([
            ["a", true],
            ["b", false],
        ]);
    });

    it("folds a sale into a same-day review when no event opens that day", () => {
        const review = card("review:1", NOON, []);
        expect(mergeSameDay([card("sale:x", EVENING, [skin("b", "g", "g", true)])], [], [review])).toEqual([]);
        expect(review.skins).toHaveLength(1);
    });
});

describe("set headings in a card", () => {
    it("puts the event's own sets first and a series' editions together, new before rerun", () => {
        const groups = planGroups([skin("x", "EPOQUE/XXII", "epoque", true), skin("m1", "Monster Hunter", "mh", true), skin("k", "成就之星/X", "game", false, true), skin("m2", "怪物猎人/II", "mh", false), skin("m3", "怪物猎人/II", "mh", false)]);
        expect(groups.map((g) => [g.name, g.skins.length])).toEqual([
            ["成就之星/X", 1],
            ["EPOQUE/XXII", 1],
            ["怪物猎人/II", 2],
            ["Monster Hunter", 1],
        ]);
    });
});

const kv = (skinGroupId: string, kvPath: string | null, bannerPath: string | null = null): SkinGroupArt => ({ skinGroupId, brandId: skinGroupId, brandName: skinGroupId, kvPath, logoPath: null, bannerPath });
const ART: GroupArtMap = {
    "2026#vitafield": kv("2026#vitafield", "/en/brand-kv/kv_vitafield4"),
    "2026#epoque": kv("2026#epoque", "/en/brand-kv/kv_epoque16"),
    "2026#littlePony": kv("2026#littlePony", null),
};
const sold = (...groups: string[]) => groups.map((g, i) => skin(`s${i}`, g, g, false, false, g));

describe("store sale art", () => {
    it("takes the key visual of the group selling the most outfits", () => {
        expect(saleImagePath(sold("2026#epoque", "2026#vitafield", "2026#vitafield"), ART)).toBe("/en/brand-kv/kv_vitafield4");
    });

    it("breaks a tie by the first group in row order", () => {
        expect(saleImagePath(sold("2026#epoque", "2026#vitafield", "2026#vitafield", "2026#epoque"), ART)).toBe("/en/brand-kv/kv_epoque16");
        expect(saleImagePath(sold("2026#vitafield", "2026#epoque"), ART)).toBe("/en/brand-kv/kv_vitafield4");
    });

    it("counts only groups that have a key visual", () => {
        expect(saleImagePath(sold("2026#littlePony", "2026#littlePony", "2026#epoque"), ART)).toBe("/en/brand-kv/kv_epoque16");
    });

    it("stays imageless when no group has a key visual", () => {
        expect(saleImagePath(sold("2026#littlePony", "unknown#group"), ART)).toBeNull();
        expect(saleImagePath(sold("2026#epoque"), undefined)).toBeNull();
        expect(groupImagePath(undefined)).toBeNull();
    });

    it("takes a group's own shop banner, ahead of its key visual", () => {
        const art: GroupArtMap = {
            "2026#littlePony": kv("2026#littlePony", null, "/cn/skin-group-banner/2026#littlePony"),
            "2026#epoque": kv("2026#epoque", "/en/brand-kv/kv_epoque16", "/cn/skin-group-banner/2026#epoque"),
        };
        expect(saleImagePath(sold("2026#littlePony"), art)).toBe("/cn/skin-group-banner/2026#littlePony");
        expect(saleImagePath(sold("2026#epoque"), art)).toBe("/cn/skin-group-banner/2026#epoque");
    });

    it("gives a left-over sale its art and leaves a same-day event's art alone", () => {
        const event = card("event:act4mainss", NOON, [], "/event/banner.png");
        const sameDay = card("sale:same", EVENING, sold("2026#epoque"));
        const nextDay = card("sale:next", NOON + 86_400, sold("2026#vitafield"));
        const left = settleSales([sameDay, nextDay], [event], [], ART);
        expect(left.map((r) => [r.key, r.imagePath])).toEqual([["sale:next", "/en/brand-kv/kv_vitafield4"]]);
        expect(event.imagePath).toBe("/event/banner.png");
    });
});

const DAY = 86_400;
const REVIEW_CN = 2000 * DAY;
const stageRow = (key: string, enStart: number, op: number, picks: string[] = []) =>
    ({ key, enStart, skins: picks.map((id) => skin(id, "g", "g", false)).map((s) => ({ ...s, price: { price: 18 } })), parentKey: null, ended: false, rerun: false, opStages: op > 0 ? [{ stageId: `${key}_01`, code: "X-1", op, challenge: false }] : [] }) as unknown as IPlanRow;

describe("a Fashion Review under its limited banner's event", () => {
    const events = [{ cnId: "act_limited", cnStart: REVIEW_CN + 7 * DAY, cnEnd: REVIEW_CN + 21 * DAY, hasStage: true }] as ReleaseEvent[];
    const limited = [{ cnOpen: REVIEW_CN + 7 * DAY, ruleType: "LIMITED", anchorActivity: null }];
    const review = stageRow("review:1", 100, 0, ["r1"]);
    const sale = stageRow("sale:x", 150, 0, ["s1"]);
    const parent = stageRow("event:act_limited", 200, 30);
    const later = stageRow("event:act_later", 300, 10);
    const flat = [review, sale, parent, later];
    const parentOf = (bannerList: typeof limited) => (row: IPlanRow) => {
        if (row.key !== "review:1") return null;
        const id = reviewParentEvent(REVIEW_CN, bannerList, events);
        return id ? `event:${id}` : null;
    };

    it("moves the review directly after its parent and marks it as a child", () => {
        const rows = nestRows(flat, parentOf(limited));
        expect(rows.map((r) => [r.key, r.parentKey])).toEqual([
            ["sale:x", null],
            ["event:act_limited", null],
            ["review:1", "event:act_limited"],
            ["event:act_later", null],
        ]);
    });

    it("runs the balance down the displayed order", () => {
        const state: IPlanState = { ...EMPTY_STATE, initial: 0, picks: { r1: true, s1: true } };
        const totals = balances(nestRows(flat, parentOf(limited)), state, null);
        expect([...totals.entries()].map(([key, b]) => [key, b.balance])).toEqual([
            ["sale:x", -18],
            ["event:act_limited", 12],
            ["review:1", -6],
            ["event:act_later", 4],
        ]);
    });

    it("keeps today's flat list when banner data is missing", () => {
        const rows = nestRows(flat, parentOf([]));
        expect(rows.map((r) => [r.key, r.parentKey])).toEqual(flat.map((r) => [r.key, null]));
    });

    it("keeps the review top-level when its parent event is not in the list", () => {
        const rows = nestRows([review, sale, later], parentOf(limited));
        expect(rows.map((r) => [r.key, r.parentKey])).toEqual([
            ["review:1", null],
            ["sale:x", null],
            ["event:act_later", null],
        ]);
    });

    it("never nests under a row that is itself a child", () => {
        const rows = nestRows([stageRow("a", 1, 0), stageRow("b", 2, 0), stageRow("c", 3, 0)], (row) => ({ a: "b", b: "c" })[row.key] ?? null);
        expect(rows.map((r) => [r.key, r.parentKey])).toEqual([
            ["a", null],
            ["c", null],
            ["b", "c"],
        ]);
    });
});

describe("events that host a limited banner", () => {
    const events = [
        { cnId: "act_side", cnStart: 100 * DAY, cnEnd: 114 * DAY, hasStage: true },
        { cnId: "act_rerun", cnStart: 200 * DAY, cnEnd: 210 * DAY, hasStage: true },
    ] as ReleaseEvent[];

    it("flags the event a LIMITED banner resolves to, and only that one", () => {
        const ids = limitedHostIds(
            [
                { ruleType: "LIMITED", cnOpen: 101 * DAY, anchorActivity: null },
                { ruleType: "NORMAL", cnOpen: 201 * DAY, anchorActivity: null },
            ],
            events,
        );
        expect([...ids]).toEqual(["act_side"]);
    });

    it("falls back to the hosting stage event when the anchor is not a planner event", () => {
        expect([...limitedHostIds([{ ruleType: "LIMITED", cnOpen: 201 * DAY, anchorActivity: "act_sign" }], events)]).toEqual(["act_rerun"]);
    });

    it("flags nothing without banner data", () => {
        expect(limitedHostIds([], events).size).toBe(0);
    });
});

describe("days a review opens before its event", () => {
    it("counts calendar days, not 24-hour blocks", () => {
        const jan8Late = Date.UTC(2027, 0, 8, 23, 0) / 1000;
        const jan15Early = Date.UTC(2027, 0, 15, 1, 0) / 1000;
        expect(daysBefore(jan8Late, jan15Early, "UTC")).toBe(7);
    });

    it("is negative when the review opens after the event", () => {
        expect(daysBefore(Date.UTC(2027, 0, 18) / 1000, Date.UTC(2027, 0, 15) / 1000, "UTC")).toBe(-3);
    });

    it("is zero on the same day", () => {
        expect(daysBefore(Date.UTC(2027, 0, 15, 2) / 1000, Date.UTC(2027, 0, 15, 22) / 1000, "UTC")).toBe(0);
    });

    it("uses the local calendar without a time zone", () => {
        const a = new Date(2027, 0, 8, 23, 30).getTime() / 1000;
        const b = new Date(2027, 0, 15, 0, 30).getTime() / 1000;
        expect(daysBefore(a, b)).toBe(7);
    });
});
