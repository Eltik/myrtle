/**
 * A profile tab's social card, as data: what `/user/<uid>?tab=roster` (or
 * `/user/<uid>/roster`, which redirects there) unfurls to.
 *
 * The card is the player's identity column from the profile card plus one
 * panel drawn from that tab's own document. Its hash is the profile card's
 * hash parts, the tab, and a digest of the tab's document
 * ({@link userTabDigest}); the profile route's loader reads that document
 * anyway when it opens on the tab, so the digest costs no extra request.
 *
 * Only the tabs with a document worth drawing have a card
 * ({@link USER_TAB_CARDS}); a link to any other tab, or to a tab a visitor
 * cannot see, keeps the profile card. The handler reads every document
 * anonymously, so the card is always a visitor's view.
 */

import type { IMaterialItem } from "#/lib/api/materials";
import type { IOperatorPlanResponse } from "#/lib/api/planner";
import type { IEncounteredEnemies, IInventoryItem, IRosterEntry, IUserScore } from "#/lib/api/user";
import { formatNumber, formatNumberCompact, rarityToNumber } from "#/lib/utils";
import type { ProfileLayout } from "#/types/generated/ProfileLayout";
import type { IOperatorListItem } from "#/types/operators";
import { stableHash } from "./hash";
import { type IUserOgData, userTabVisible } from "./user";

export const USER_TAB_CARDS = ["roster", "stats", "score", "inventory", "plans", "enemies"] as const;
export type UserTabCard = (typeof USER_TAB_CARDS)[number];

export function isUserTabCard(value: unknown): value is UserTabCard {
    return typeof value === "string" && (USER_TAB_CARDS as readonly string[]).includes(value);
}

export const USER_TAB_LABEL: Record<UserTabCard, string> = {
    roster: "Roster",
    stats: "Stats",
    score: "Score",
    inventory: "Inventory",
    plans: "Plans",
    enemies: "Enemies",
};

/** `58729686:roster`. A uid is digits only, so the colon cannot be part of it. */
export function userTabOgId(uid: string, tab: UserTabCard): string {
    return `${uid}:${tab}`;
}

export function parseUserTabOgId(id: string): { uid: string; tab: UserTabCard } | null {
    const at = id.lastIndexOf(":");
    if (at <= 0) return null;
    const uid = id.slice(0, at);
    const tab = id.slice(at + 1);
    return /^\d{1,20}$/.test(uid) && isUserTabCard(tab) ? { uid, tab } : null;
}

/**
 * Whether a visitor would see a card for `tab`: the tab is in the layout's
 * visible set, and for the two roster-built tabs so is the Roster tab, since
 * `/roster` answers a visitor 403 while it is private.
 */
export function userTabCardVisible(user: Pick<IUserOgData, "rosterDigest">, layout: ProfileLayout | null | undefined, tab: UserTabCard): boolean {
    if (!userTabVisible(layout, tab)) return false;
    if (tab === "roster" || tab === "stats") return userTabVisible(layout, "roster") && user.rosterDigest !== "";
    return true;
}

/** The tab's own documents, whichever the route read for it. */
export interface IUserTabDocs {
    score?: IUserScore | null;
    inventory?: readonly IInventoryItem[] | null;
    plans?: readonly IOperatorPlanResponse[] | null;
    enemies?: IEncounteredEnemies | null;
}

export const SCORE_ROWS: { key: "operator_score" | "stage_score" | "roguelike_score" | "sandbox_score" | "medal_score" | "base_score"; label: string; color: string }[] = [
    { key: "operator_score", label: "Operators", color: "#e8a33a" },
    { key: "stage_score", label: "Stages", color: "#5b8ff0" },
    { key: "roguelike_score", label: "Roguelike", color: "#e0559a" },
    { key: "sandbox_score", label: "RA", color: "#3fb8c4" },
    { key: "medal_score", label: "Medals", color: "#9a78f0" },
    { key: "base_score", label: "Base", color: "#5dbb6a" },
];

/** A short, order-free digest of the fields the tab's panel draws. The roster tabs are covered by the profile card's own roster digest. */
export function userTabDigest(tab: UserTabCard, docs: IUserTabDocs): string {
    switch (tab) {
        case "roster":
        case "stats":
            return "";
        case "score": {
            const s = docs.score;
            if (!s) return "none";
            return stableHash([s.grade ?? "", (s.total_score ?? 0).toFixed(4), ...SCORE_ROWS.map((r) => (s[r.key] ?? 0).toFixed(4))].join("|"));
        }
        case "inventory": {
            const items = docs.inventory ?? [];
            const rows = items.map((i) => `${i.item_id}=${i.quantity}`).sort();
            return `${items.length}.${stableHash(rows.join("|"))}`;
        }
        case "plans": {
            const plans = docs.plans ?? [];
            const rows = plans.map((p) => `${p.operator_id}:${p.target_elite}:${p.target_level}:${(p.target_skills ?? []).map((s) => `${s.skill_index}.${s.mastery_level}`).join(",")}:${(p.target_modules ?? []).map((m) => m.module_stage).join(",")}:${p.updated_at}`).sort();
            return `${plans.length}.${stableHash(rows.join("|"))}`;
        }
        case "enemies": {
            const e = docs.enemies;
            if (!e) return "none";
            return `${e.encounteredCount}/${e.handbookTotal}.${stableHash(e.enemies.map((x) => x.enemyId).join(","))}`;
        }
    }
}

export interface IUserTabOgData {
    tab: UserTabCard;
    /** The profile card's data, hashed the same way: the identity column draws from it. */
    user: IUserOgData;
    digest: string;
    /** Filled by the handler only. */
    panel?: UserTabPanel;
}

export function buildUserTabOgData(user: IUserOgData, tab: UserTabCard, docs: IUserTabDocs): IUserTabOgData {
    return { tab, user, digest: userTabDigest(tab, docs) };
}

// Panels: what the right half of the card draws, built by the handler from the
// anonymous documents. URLs here are plain; the handler inlines them.

export interface IPanelStat {
    label: string;
    value: string;
    color?: string;
}

export interface IPanelTile {
    imageURL?: string;
    /** 1 to 6 for an operator or an item tier; 0 draws no rarity bar. */
    rarity: number;
    caption?: string;
    badge?: string;
}

export interface IPanelBar {
    label: string;
    /** 0 to 1. */
    value: number;
    /** A second fill inside the first (the Elite 2 share of the owned bar), 0 to 1. */
    inner?: number;
    text: string;
    color: string;
}

export type UserTabPanel =
    | { kind: "tiles"; stats: IPanelStat[]; heading: string; tiles: IPanelTile[]; more: number; accent: string; empty: string; fit: "cover" | "contain" }
    | { kind: "bars"; stats: IPanelStat[]; heading: string; bars: IPanelBar[]; accent: string; legend: { label: string; color: string }[] }
    | { kind: "score"; stats: IPanelStat[]; grade: string | null; bars: IPanelBar[]; accent: string };

export const TAB_ACCENT: Record<UserTabCard, string> = {
    roster: "#ec6f5d",
    stats: "#60d7cf",
    score: "#f2b84b",
    inventory: "#f2b84b",
    plans: "#9b8cff",
    enemies: "#e0625a",
};

/** The profile card's grade colours (`GRADE_HEX` in `templates/User.tsx`), so the two cards agree. */
export const GRADE_HEX: Record<string, string> = { "S+": "#f9a300", S: "#e89800", A: "#54b85b", B: "#1cc3cc", C: "#5aa6ff", D: "#b08aff", F: "#ff7a72" };

export interface IPanelContext {
    opById: ReadonlyMap<string, IOperatorListItem>;
    avatarURL: (charId: string) => string;
}

function masteryCount(e: IRosterEntry): number {
    return (e.masteries ?? []).filter((m) => m.mastery >= 3).length;
}

function unlockedModules(e: IRosterEntry): number {
    return (e.modules ?? []).filter((m) => !m.locked && m.level > 0).length;
}

/** `M9` for all three skills at mastery 3, `2×M3` for two, nothing for none. */
export function masteryBadge(count: number): string | undefined {
    if (count >= 3) return "M9";
    return count > 0 ? `${count}×M3` : undefined;
}

/** Highest elite, then rarity, then level, then masteries; the id last so equal operators keep one order. */
export function rankRoster(roster: readonly IRosterEntry[], opById: ReadonlyMap<string, IOperatorListItem>): { entry: IRosterEntry; rarity: number }[] {
    return roster
        .flatMap((entry) => {
            const op = opById.get(entry.operator_id);
            return op ? [{ entry, rarity: rarityToNumber(op.rarity) }] : [];
        })
        .sort((a, b) => b.entry.elite - a.entry.elite || b.rarity - a.rarity || b.entry.level - a.entry.level || masteryCount(b.entry) - masteryCount(a.entry) || a.entry.operator_id.localeCompare(b.entry.operator_id));
}

export const ROSTER_TILE_LIMIT = 18;

export function rosterPanel(roster: readonly IRosterEntry[], ctx: IPanelContext): UserTabPanel {
    const ranked = rankRoster(roster, ctx.opById);
    return {
        kind: "tiles",
        accent: TAB_ACCENT.roster,
        heading: "Top operators",
        fit: "cover",
        empty: "No operators yet",
        stats: [
            { label: "Operators", value: formatNumber(roster.length) },
            { label: "Elite 2", value: formatNumber(roster.filter((e) => e.elite >= 2).length) },
            { label: "Mastery 3", value: formatNumber(roster.reduce((n, e) => n + masteryCount(e), 0)) },
            { label: "Modules", value: formatNumber(roster.reduce((n, e) => n + unlockedModules(e), 0)) },
        ],
        tiles: ranked.slice(0, ROSTER_TILE_LIMIT).map(({ entry, rarity }) => ({ imageURL: ctx.avatarURL(entry.skin_id || entry.operator_id), rarity, caption: `E${entry.elite} ${entry.level}`, badge: masteryBadge(masteryCount(entry)) })),
        more: Math.max(0, ranked.length - ROSTER_TILE_LIMIT),
    };
}

/** Classes a player can own; operator lists can carry tokens and traps. */
const NON_RECRUITABLE = new Set(["TOKEN", "TRAP"]);

export function statsPanel(roster: readonly IRosterEntry[], operators: readonly IOperatorListItem[], ctx: IPanelContext): UserTabPanel {
    const zero = () => ({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 }) as Record<number, number>;
    const total = zero();
    const owned = zero();
    const elite2 = zero();
    for (const op of operators) {
        if (op.profession && !NON_RECRUITABLE.has(String(op.profession).toUpperCase())) total[rarityToNumber(op.rarity)]++;
    }
    for (const e of roster) {
        const op = ctx.opById.get(e.operator_id);
        if (!op) continue;
        const r = rarityToNumber(op.rarity);
        owned[r]++;
        if (e.elite >= 2) elite2[r]++;
    }
    // A roster can hold an operator the list does not (a CN account read against the
    // Global list), so a rarity's denominator is never under what the player owns.
    const denom = (r: number) => Math.max(total[r] ?? 0, owned[r] ?? 0);
    const ownedAll = [1, 2, 3, 4, 5, 6].reduce((n, r) => n + (owned[r] ?? 0), 0);
    const totalAll = [1, 2, 3, 4, 5, 6].reduce((n, r) => n + denom(r), 0);
    return {
        kind: "bars",
        accent: TAB_ACCENT.stats,
        heading: "Collection by rarity",
        legend: [
            // Each bar is its rarity's colour: owned is the dim fill, Elite 2 the solid part of it.
            { label: "Owned", color: "rgba(247,249,251,0.33)" },
            { label: "Elite 2", color: "#f7f9fb" },
        ],
        stats: [
            { label: "Collection", value: totalAll > 0 ? `${((ownedAll / totalAll) * 100).toFixed(1)}%` : "-", color: TAB_ACCENT.stats },
            { label: "Elite 2", value: formatNumber(roster.filter((e) => e.elite >= 2).length) },
            { label: "Mastery 9", value: formatNumber(roster.filter((e) => masteryCount(e) >= 3).length) },
            { label: "Max potential", value: formatNumber(roster.filter((e) => e.potential >= 5).length) },
        ],
        bars: [6, 5, 4, 3, 2, 1].map((r) => {
            const d = denom(r);
            return { label: String(r), value: d > 0 ? (owned[r] ?? 0) / d : 0, inner: d > 0 ? (elite2[r] ?? 0) / d : 0, text: `${owned[r] ?? 0} / ${d}`, color: RARITY_BAR[r] ?? "#ffffff" };
        }),
    };
}

/** Rarity colours as bar fills: the site's rarity hues, lifted where a pale one would vanish on the dark track. */
const RARITY_BAR: Record<number, string> = { 6: "#f7a452", 5: "#f2d675", 4: "#b39ce6", 3: "#6fc0e6", 2: "#7ee0a0", 1: "#c9ced4" };

export function scorePanel(score: IUserScore | null): UserTabPanel {
    const grade = score?.grade ?? null;
    const accent = (grade && GRADE_HEX[grade]) || TAB_ACCENT.score;
    const bars = SCORE_ROWS.map((r) => {
        const v = Math.max(0, Math.min(1, score?.[r.key] ?? 0));
        return { label: r.label, value: v, text: `${(v * 100).toFixed(1)}%`, color: r.color };
    });
    const best = [...bars].sort((a, b) => b.value - a.value)[0];
    return {
        kind: "score",
        accent,
        grade,
        bars,
        stats: [
            { label: "Total score", value: score?.total_score != null ? `${(score.total_score * 100).toFixed(1)}%` : "-", color: accent },
            { label: "Strongest", value: best && best.value > 0 ? best.label : "-" },
        ],
    };
}

/** LMD, Originite Prime, Orundum and the two purchase currencies: counted in the stat row, never as a material tile. */
const CURRENCY_IDS = new Set(["4001", "4002", "4003", "4006", "5001"]);
const TIER_ORDER: Record<string, number> = { TIER_6: 6, TIER_5: 5, TIER_4: 4, TIER_3: 3, TIER_2: 2, TIER_1: 1 };
export const INVENTORY_TILE_LIMIT = 18;

/**
 * The farmable upgrade materials, Orirock to D32 Steel: every one has a
 * stage-loot icon (`MTL_SL_*`). Chips (`MTL_ASC_*`), Royal tokens, skill
 * summaries, module data, vouchers and currencies are left to the tab.
 */
export function isUpgradeMaterial(meta: Pick<IMaterialItem, "itemId" | "iconId">): boolean {
    return !CURRENCY_IDS.has(meta.itemId) && (meta.iconId || "").toUpperCase().startsWith("MTL_SL_");
}

export interface IInventoryProfile {
    lmd: number | null;
    orundum: number | null;
    originite: number | null;
}

export function inventoryPanel(items: readonly IInventoryItem[], profile: IInventoryProfile, materials: Readonly<Record<string, IMaterialItem | undefined>>, iconURL: (iconId: string) => string): UserTabPanel {
    const qty = (id: string) => items.find((i) => i.item_id === id)?.quantity;
    const mats = items
        .flatMap((i) => {
            const meta = materials[i.item_id];
            return meta && i.quantity > 0 && isUpgradeMaterial(meta) ? [{ meta, quantity: i.quantity, tier: TIER_ORDER[meta.rarity] ?? 0 }] : [];
        })
        .sort((a, b) => b.tier - a.tier || b.quantity - a.quantity || a.meta.sortId - b.meta.sortId);
    return {
        kind: "tiles",
        accent: TAB_ACCENT.inventory,
        heading: "Top materials",
        fit: "contain",
        empty: "No materials yet",
        stats: [
            { label: "LMD", value: formatNumberCompact(profile.lmd ?? qty("4001") ?? 0) },
            { label: "Orundum", value: formatNumberCompact(profile.orundum ?? qty("4003") ?? 0) },
            { label: "Originite", value: formatNumber(profile.originite ?? qty("4002") ?? 0) },
            { label: "Item kinds", value: formatNumber(items.filter((i) => i.quantity > 0).length) },
        ],
        tiles: mats.slice(0, INVENTORY_TILE_LIMIT).map((m) => ({ imageURL: iconURL(m.meta.iconId), rarity: m.tier, caption: formatNumberCompact(m.quantity) })),
        more: Math.max(0, mats.length - INVENTORY_TILE_LIMIT),
    };
}

export const PLAN_TILE_LIMIT = 18;

export function plansPanel(plans: readonly IOperatorPlanResponse[], ctx: IPanelContext): UserTabPanel {
    const ranked = plans.map((p) => ({ p, rarity: rarityToNumber(ctx.opById.get(p.operator_id)?.rarity ?? "TIER_1") })).sort((a, b) => b.rarity - a.rarity || Date.parse(b.p.updated_at) - Date.parse(a.p.updated_at) || a.p.operator_id.localeCompare(b.p.operator_id));
    return {
        kind: "tiles",
        accent: TAB_ACCENT.plans,
        heading: "Planned operators",
        fit: "cover",
        empty: "No public plans",
        stats: [
            { label: "Plans", value: formatNumber(plans.length) },
            { label: "To Elite 2", value: formatNumber(plans.filter((p) => p.target_elite >= 2).length) },
            { label: "Mastery 3", value: formatNumber(plans.reduce((n, p) => n + (p.target_skills ?? []).filter((s) => s.mastery_level >= 3).length, 0)) },
            { label: "Modules", value: formatNumber(plans.reduce((n, p) => n + (p.target_modules ?? []).filter((m) => m.module_stage > 0).length, 0)) },
        ],
        tiles: ranked.slice(0, PLAN_TILE_LIMIT).map(({ p, rarity }) => ({ imageURL: ctx.avatarURL(p.operator_id), rarity, caption: `E${p.target_elite} ${p.target_level}`, badge: masteryBadge((p.target_skills ?? []).filter((s) => s.mastery_level >= 3).length) })),
        more: Math.max(0, ranked.length - PLAN_TILE_LIMIT),
    };
}

export const ENEMY_TILE_LIMIT = 18;

export function enemiesPanel(doc: IEncounteredEnemies, iconURL: (enemyId: string) => string): UserTabPanel {
    // The count can run past the handbook (entries hidden from it still count), while
    // the profile tab counts handbook rows only; capping keeps the card under 100%.
    const seen = Math.min(doc.encounteredCount, doc.handbookTotal);
    // Variants of one enemy share a handbook entry (and its icon), so one tile per entry.
    const entries = new Map<string, (typeof doc.enemies)[number]>();
    for (const e of [...doc.enemies].sort((a, b) => (b.sortId ?? 0) - (a.sortId ?? 0))) {
        const key = e.enemyIndex ?? e.enemyId;
        if (!entries.has(key)) entries.set(key, e);
    }
    const latest = [...entries.values()].slice(0, ENEMY_TILE_LIMIT);
    const listed = Math.min(entries.size, seen);
    return {
        kind: "tiles",
        accent: TAB_ACCENT.enemies,
        heading: "Newest entries",
        fit: "contain",
        empty: "No enemies encountered",
        stats: [
            { label: `Encountered of ${formatNumber(doc.handbookTotal)}`, value: formatNumber(seen) },
            { label: "Completion", value: doc.handbookTotal > 0 ? `${((seen / doc.handbookTotal) * 100).toFixed(1)}%` : "-", color: TAB_ACCENT.enemies },
        ],
        tiles: latest.map((e) => ({ imageURL: iconURL(e.enemyId), rarity: 0, caption: e.enemyIndex ?? undefined })),
        more: Math.max(0, listed - latest.length),
    };
}
