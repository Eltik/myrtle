import { describe, expect, it } from "vitest";
import type { IMaterialItem } from "#/lib/api/materials";
import type { IOperatorPlanResponse } from "#/lib/api/planner";
import type { IEncounteredEnemies, IInventoryItem, IRosterEntry, IUserScore } from "#/lib/api/user";
import type { PlayerStanding } from "#/types/generated/PlayerStanding";
import type { ProfileLayout } from "#/types/generated/ProfileLayout";
import type { IOperatorListItem } from "#/types/operators";
import type { IUserOgData, IUserOgSupport } from "./user";
import {
    buildUserTabOgData,
    chooseProfileCard,
    ENEMY_TILE_LIMIT,
    enemiesPanel,
    favouriteOperatorIds,
    INVENTORY_TILE_LIMIT,
    inventoryPanel,
    isUpgradeMaterial,
    isUserTabCard,
    masteryBadge,
    parseUserTabOgId,
    pickPortraits,
    plansPanel,
    portraitFile,
    rankRoster,
    rosterPanel,
    scorePanel,
    standingRows,
    statsPanel,
    type UserTabPanel,
    userTabCardVisible,
    userTabDigest,
    userTabOgId,
} from "./userTab";

function op(id: string, rarity: number, profession = "WARRIOR"): IOperatorListItem {
    return { id, rarity: `TIER_${rarity}`, profession } as unknown as IOperatorListItem;
}

function ros(operator_id: string, over: Partial<IRosterEntry> = {}): IRosterEntry {
    return { operator_id, elite: 0, level: 1, skill_level: 7, potential: 0, skin_id: null, masteries: [], modules: [], ...over } as unknown as IRosterEntry;
}

function layout(visible: string[]): ProfileLayout {
    return { tabs: visible.map((id) => ({ id, visible: true })) } as unknown as ProfileLayout;
}

const user = { uid: "58729686", rosterDigest: "3.abc" } as IUserOgData;
const ops = [op("a6", 6), op("b6", 6), op("c5", 5), op("d4", 4), op("tok", 1, "TOKEN")];
const ctx = { opById: new Map(ops.map((o) => [o.id as string, o])), avatarURL: (id: string) => `/avatar/${id}` };

function tiles(p: UserTabPanel) {
    if (p.kind !== "tiles") throw new Error(`expected tiles, got ${p.kind}`);
    return p;
}

describe("ids", () => {
    it("round-trips uid:tab and refuses anything else", () => {
        expect(userTabOgId("58729686", "roster")).toBe("58729686:roster");
        expect(parseUserTabOgId("58729686:inventory")).toEqual({ uid: "58729686", tab: "inventory" });
        for (const bad of ["58729686", "58729686:pulls", "abc:roster", ":roster", "58729686:"]) expect(parseUserTabOgId(bad), bad).toBeNull();
        expect(isUserTabCard("showcase")).toBe(false);
    });
});

describe("userTabCardVisible", () => {
    it("follows the visitor's layout, and roster cards need a visible, non-empty roster", () => {
        expect(userTabCardVisible(user, null, "inventory")).toBe(true);
        expect(userTabCardVisible(user, layout(["roster", "score"]), "inventory")).toBe(false);
        expect(userTabCardVisible(user, layout(["stats"]), "stats")).toBe(false);
        expect(userTabCardVisible(user, layout(["stats", "roster"]), "stats")).toBe(true);
        expect(userTabCardVisible({ rosterDigest: "" }, null, "roster")).toBe(false);
    });
});

describe("userTabDigest", () => {
    const inv: IInventoryItem[] = [
        { item_id: "30012", quantity: 5 },
        { item_id: "30013", quantity: 2 },
    ] as IInventoryItem[];

    it("is order-free and moves with quantities", () => {
        expect(userTabDigest("inventory", { inventory: inv })).toBe(userTabDigest("inventory", { inventory: [...inv].reverse() }));
        expect(userTabDigest("inventory", { inventory: [{ ...inv[0], quantity: 6 } as IInventoryItem, inv[1] as IInventoryItem] })).not.toBe(userTabDigest("inventory", { inventory: inv }));
    });

    it("leaves the roster tabs to the profile card's digest, and marks a missing doc", () => {
        expect(userTabDigest("roster", {})).toBe("");
        expect(userTabDigest("stats", {})).toBe("");
        expect(userTabDigest("score", { score: null })).toBe("none");
        expect(userTabDigest("enemies", {})).toBe("none");
    });

    it("moves with a score row, and buildUserTabOgData carries it", () => {
        const s = { grade: "A", total_score: 0.5, operator_score: 0.5 } as IUserScore;
        const d = userTabDigest("score", { score: s });
        expect(userTabDigest("score", { score: { ...s, operator_score: 0.6 } })).not.toBe(d);
        expect(buildUserTabOgData(user, "score", { score: s })).toEqual({ tab: "score", user, digest: d });
    });
});

describe("rosterPanel", () => {
    const roster = [ros("c5", { elite: 2, level: 90 }), ros("a6", { elite: 2, level: 60, masteries: [{ index: 0, mastery: 3 }] as IRosterEntry["masteries"] }), ros("b6", { elite: 2, level: 90 }), ros("ghost", { elite: 2 })];

    it("ranks elite, rarity, level, then masteries, and skips operators the list lacks", () => {
        expect(rankRoster(roster, ctx.opById).map((r) => r.entry.operator_id)).toEqual(["b6", "a6", "c5"]);
    });

    it("draws the best three as portraits when nothing is picked, and the rest as the row", () => {
        const p = rosterPanel(roster, { ...ctx, portraitURL: (id) => `/portrait/${id}` });
        if (p.kind !== "showcase") throw new Error(p.kind);
        expect(p.heading).toBe("Top operators");
        expect(p.portraits.map((x) => x.imageURL)).toEqual(["/portrait/b6#2", "/portrait/a6#2", "/portrait/c5#2"]);
        expect(p.portraits[0]?.caption).toBe("E2 · Lv 90");
        expect(p.tiles).toEqual([]);
        expect(p.stats.find((s) => s.label === "Operators")?.value).toBe("4");
    });

    it("leads with favourites, tops up from supports, and keeps the row free of the portraits", () => {
        const owned = [...roster, ros("d4", { elite: 1, level: 40, skin_id: "d4@summer#1" })];
        const supports = [{ id: "c5", skinId: "c5#2" }] as IUserOgSupport[];
        const p = rosterPanel(owned, ctx, { favourites: ["d4", "ghost", "d4"], supports });
        if (p.kind !== "showcase") throw new Error(p.kind);
        expect(p.heading).toBe("Favourites");
        expect(p.portraits.map((x) => x.imageURL)).toEqual(["/avatar/d4@summer#1", "/avatar/c5#2", "/avatar/b6#2"]);
        expect(p.tiles.map((t) => t.imageURL)).toEqual(["/avatar/a6"]);
        expect(p.tiles[0]?.badge).toBeUndefined();
    });

    it("gives the big three every skill, locked ones included, flagging the ones at mastery 3", () => {
        const withSkills = (id: string, rarity: number) => ({ ...op(id, rarity), skills: [{ skillId: "s1" }, { skillId: "s2" }, { skillId: "s3" }] }) as unknown as IOperatorListItem;
        const local = { ...ctx, opById: new Map([withSkills("a6", 6), withSkills("b6", 6), withSkills("c5", 5)].map((o) => [o.id as string, o])), skillIconURL: (o: IOperatorListItem, i: number) => `/skill/${o.id}/${i}` };
        const roster = [
            ros("a6", {
                elite: 2,
                level: 90,
                masteries: [
                    { index: 2, mastery: 3 },
                    { index: 0, mastery: 2 },
                ] as IRosterEntry["masteries"],
            }),
            ros("b6", { elite: 1, level: 50 }),
            ros("c5", { elite: 0, level: 30 }),
        ];
        const p = rosterPanel(roster, local, { favourites: ["a6", "b6", "c5"] });
        if (p.kind !== "showcase") throw new Error(p.kind);
        expect(p.portraits[0]?.skills).toEqual([
            { iconURL: "/skill/a6/0", m3: false },
            { iconURL: "/skill/a6/1", m3: false },
            { iconURL: "/skill/a6/2", m3: true },
        ]);
        expect(p.portraits.map((x) => x.skills?.length)).toEqual([3, 3, 3]);
    });

    it("keeps the row to faces: no caption, no badge", () => {
        const roster = [ros("a6", { elite: 2, level: 90 }), ros("b6", { elite: 2 }), ros("c5", { elite: 2 }), ros("d4", { elite: 2, level: 60, masteries: [{ index: 0, mastery: 3 }] as IRosterEntry["masteries"] })];
        const p = rosterPanel(roster, ctx);
        if (p.kind !== "showcase") throw new Error(p.kind);
        expect(p.tiles).toEqual([{ imageURL: "/avatar/d4", rarity: 4 }]);
    });

    it("draws a favourite the player does not own without a caption, in elite 1 art", () => {
        const picks = pickPortraits(["a6"], [], [], ctx.opById);
        expect(picks).toEqual([{ operatorId: "a6", skinId: null, source: "favourites" }]);
        const p = rosterPanel([], ctx, { favourites: ["a6"] });
        if (p.kind !== "showcase") throw new Error(p.kind);
        expect(p.portraits).toEqual([expect.objectContaining({ imageURL: "/avatar/a6#1", caption: undefined, rarity: 6 })]);
    });

    it("badges M9 for three skills", () => {
        expect(masteryBadge(3)).toBe("M9");
        expect(masteryBadge(0)).toBeUndefined();
    });
});

describe("statsPanel", () => {
    it("counts per rarity without tokens, and never lets owned exceed the denominator", () => {
        const p = statsPanel([ros("a6", { elite: 2 }), ros("c5"), ros("x6")], ops, { ...ctx, opById: new Map([...ctx.opById, ["x6", op("x6", 6)]]) });
        if (p.kind !== "bars") throw new Error("bars");
        const six = p.bars.find((b) => b.label === "6");
        expect(six).toMatchObject({ text: "2 / 2", value: 1, inner: 0.5 });
        expect(p.bars.find((b) => b.label === "1")?.text).toBe("0 / 0");
        expect(p.bars.map((b) => b.label)).toEqual(["6", "5", "4", "3", "2", "1"]);
        for (const b of p.bars) expect(b.label).toMatch(/^\d$/);
    });
});

describe("scorePanel", () => {
    it("tints by grade and names the strongest row", () => {
        const p = scorePanel({ grade: "S", total_score: 0.81, operator_score: 0.9, stage_score: 0.4 } as IUserScore);
        if (p.kind !== "score") throw new Error("score");
        expect(p.accent).toBe("#e89800");
        expect(p.stats.map((s) => s.value)).toEqual(["81.0%", "-", "-", "Operators"]);
        expect(p.standing).toEqual([]);
    });

    it("draws dashes for a private score", () => {
        const p = scorePanel(null);
        if (p.kind !== "score") throw new Error("score");
        expect(p.stats.map((s) => s.value)).toEqual(["-", "-", "-", "-"]);
    });

    const entry = (rank: number, nickname: string, self = false) => ({ rank_global: rank, rank_server: rank - 3, rank, nickname, total_score: 0.9 - rank / 1000, grade: "S", server: "EN", self });
    const standing = (at: number, around: number[]) => ({ player: entry(at, "Me"), neighbors: around.map((r) => entry(r, `P${r}`)), percentile: 0.01, rank_delta: null }) as unknown as PlayerStanding;

    it("prints both ranks and a five-row slice of the board centred on the player", () => {
        const p = scorePanel({ grade: "S", total_score: 0.88 } as IUserScore, standing(20, [15, 16, 17, 18, 19, 21, 22, 23, 24, 25]));
        if (p.kind !== "score") throw new Error("score");
        expect(p.stats.slice(1, 3)).toEqual([expect.objectContaining({ label: "Global rank", value: "#20" }), expect.objectContaining({ label: "EN rank", value: "#17" })]);
        expect(p.standing.map((r) => r.rank)).toEqual([18, 19, 20, 21, 22]);
        expect(p.standing.find((r) => r.self)?.name).toBe("Me");
    });

    it("keeps five rows at the top of the board", () => {
        expect(standingRows(standing(1, [2, 3, 4, 5, 6])).map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
        expect(standingRows(standing(2, [1, 3])).map((r) => r.rank)).toEqual([1, 2, 3]);
    });
});

describe("inventoryPanel", () => {
    const mat = (itemId: string, iconId: string, rarity: string, sortId = 0) => ({ itemId, iconId, rarity, sortId, itemType: "MATERIAL", classifyType: "MATERIAL" }) as IMaterialItem;
    const materials: Record<string, IMaterialItem> = {
        "30155": mat("30155", "MTL_SL_SHJ", "TIER_5"),
        "30012": mat("30012", "MTL_SL_G2", "TIER_2"),
        "30013": mat("30013", "MTL_SL_G3", "TIER_3"),
        "3213": mat("3213", "MTL_ASC_PIO3", "TIER_5"),
        tier6_tank: mat("tier6_tank", "tier6_tank", "TIER_6"),
        mod_unlock_token: mat("mod_unlock_token", "mod_unlock_token", "TIER_5"),
        "4002": mat("4002", "DIAMOND", "TIER_6"),
    };

    it("keeps farmable stage materials only", () => {
        expect(
            Object.values(materials)
                .filter(isUpgradeMaterial)
                .map((m) => m.itemId)
                .sort(),
        ).toEqual(["30012", "30013", "30155"]);
    });

    it("sorts by tier then quantity, skips empty stacks, and folds the rest", () => {
        const items = [
            { item_id: "30012", quantity: 900 },
            { item_id: "30155", quantity: 3 },
            { item_id: "30013", quantity: 0 },
            { item_id: "3213", quantity: 40 },
            { item_id: "4002", quantity: 1049 },
        ] as IInventoryItem[];
        const p = tiles(inventoryPanel(items, { lmd: 1_000_000, orundum: null, originite: null }, materials, (id) => `/icon/${id}`));
        expect(p.tiles.map((t) => t.imageURL)).toEqual(["/icon/MTL_SL_SHJ", "/icon/MTL_SL_G2"]);
        expect(p.stats.find((s) => s.label === "Originite")?.value).toBe("1,049");
        expect(p.more).toBe(0);
        const many = Array.from({ length: 25 }, (_, i) => ({ item_id: `m${i}`, quantity: i + 1 })) as IInventoryItem[];
        const manyMats = Object.fromEntries(many.map((m) => [m.item_id, mat(m.item_id, `MTL_SL_${m.item_id}`, "TIER_3")]));
        const big = tiles(inventoryPanel(many, { lmd: 0, orundum: 0, originite: 0 }, manyMats, (id) => id));
        expect(big.tiles).toHaveLength(INVENTORY_TILE_LIMIT);
        expect(big.more).toBe(25 - INVENTORY_TILE_LIMIT);
    });
});

describe("plansPanel", () => {
    it("ranks by rarity then recency", () => {
        const plan = (operator_id: string, updated_at: string) => ({ operator_id, target_elite: 2, target_level: 90, target_skills: [{ skill_index: 0, mastery_level: 3 }], target_modules: [], updated_at }) as unknown as IOperatorPlanResponse;
        const p = tiles(plansPanel([plan("c5", "2026-12-01"), plan("a6", "2026-11-01"), plan("b6", "2026-12-05")], ctx));
        expect(p.tiles.map((t) => t.imageURL)).toEqual(["/avatar/b6", "/avatar/a6", "/avatar/c5"]);
        expect(p.tiles[0]?.badge).toBe("1×M3");
    });
});

describe("enemiesPanel", () => {
    it("caps the count at the handbook and counts only listed entries past the tiles", () => {
        const enemies = Array.from({ length: 1723 }, (_, i) => ({ enemyId: `e${i}`, sortId: i, enemyIndex: `B${i}` }));
        const doc = { encounteredCount: 1723, handbookTotal: 1583, enemies } as unknown as IEncounteredEnemies;
        const p = tiles(enemiesPanel(doc, (id) => `/e/${id}`));
        expect(p.tiles).toHaveLength(ENEMY_TILE_LIMIT);
        expect(p.tiles[0]?.imageURL).toBe("/e/e1722");
        expect(p.stats.map((s) => s.value)).toEqual(["1,583", "100.0%"]);
        expect(p.more).toBe(1583 - ENEMY_TILE_LIMIT);
    });

    it("draws one tile per handbook entry when variants share it", () => {
        const enemies = [
            { enemyId: "e_sp16", sortId: 30, enemyIndex: "SP16" },
            { enemyId: "e_sp16_2", sortId: 29, enemyIndex: "SP16" },
            { enemyId: "e_b1", sortId: 10, enemyIndex: "B1" },
        ];
        const p = tiles(enemiesPanel({ encounteredCount: 3, handbookTotal: 10, enemies } as unknown as IEncounteredEnemies, (id) => id));
        expect(p.tiles.map((t) => t.caption)).toEqual(["SP16", "B1"]);
        expect(p.more).toBe(0);
    });
});

describe("share cards", () => {
    it("lets the link's card win, then the tab, then the saved default", () => {
        expect(chooseProfileCard("summary", "roster", "score")).toBeNull();
        expect(chooseProfileCard("roster", "score", undefined)).toBe("roster");
        expect(chooseProfileCard(undefined, "inventory", "roster")).toBe("inventory");
        expect(chooseProfileCard(undefined, "showcase", "roster")).toBe("roster");
        expect(chooseProfileCard(undefined, undefined, "summary")).toBeNull();
        expect(chooseProfileCard(undefined, undefined, null)).toBeNull();
    });

    it("reads the first operator favourites block, deduplicated", () => {
        const layout = {
            tabs: [],
            showcase: {
                blocks: [
                    { type: "grid", slug: "g" },
                    { type: "favourites", entity_kind: "skin", ids: ["s"] },
                    { type: "favourites", entity_kind: "operator", ids: ["a", "b", "a"] },
                    { type: "favourites", entity_kind: "operator", ids: ["z"] },
                ],
            },
        } as unknown as ProfileLayout;
        expect(favouriteOperatorIds(layout)).toEqual(["a", "b"]);
        expect(favouriteOperatorIds(null)).toEqual([]);
    });

    it("spells portrait files the way the asset store names them", () => {
        expect(portraitFile("char_136_hsguma@nian#3")).toBe("char_136_hsguma_nian#3");
        expect(portraitFile("char_4214_cairn#2")).toBe("char_4214_cairn_2");
        expect(portraitFile("char_002_amiya#1+")).toBe("char_002_amiya_1+");
        expect(portraitFile("char_4214_cairn")).toBe("char_4214_cairn_1");
    });

    it("moves the roster digest with the favourites and the score digest with the board", () => {
        expect(userTabDigest("roster", { favourites: ["a", "b"] })).not.toBe(userTabDigest("roster", { favourites: ["b", "a"] }));
        const score = { grade: "S", total_score: 0.5 } as IUserScore;
        const a = userTabDigest("score", { score, standing: null });
        expect(userTabDigest("score", { score, standing: { player: { rank_global: 3, rank_server: 2, nickname: "x", total_score: 0.5, grade: "S" }, neighbors: [], percentile: 0, rank_delta: null } as unknown as PlayerStanding })).not.toBe(a);
    });
});
