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
import type { PlayerStanding } from "#/types/generated/PlayerStanding";
import type { ProfileLayout } from "#/types/generated/ProfileLayout";
import type { ShareCard } from "#/types/generated/ShareCard";
import type { IOperatorListItem } from "#/types/operators";
import { stableHash } from "./hash";
import { type IUserOgData, type IUserOgSupport, userTabVisible } from "./user";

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

export const SHARE_CARDS = ["summary", "roster", "score"] as const satisfies readonly ShareCard[];

export function isShareCard(value: unknown): value is ShareCard {
    return typeof value === "string" && (SHARE_CARDS as readonly string[]).includes(value);
}

/**
 * Which tab card a profile link unfurls as, `null` for the profile (Summary)
 * card: a `?card=` the link names, else the tab it opens when that tab has a
 * card, else the player's saved default. Visibility is the caller's check.
 */
export function chooseProfileCard(card: ShareCard | undefined, tab: string | undefined, saved: ShareCard | null | undefined): UserTabCard | null {
    if (card) return card === "summary" ? null : card;
    if (isUserTabCard(tab)) return tab;
    return saved && saved !== "summary" ? saved : null;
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
    /** The Roster card's portraits: the first operator favourites in the visitor's layout ({@link favouriteOperatorIds}). */
    favourites?: readonly string[];
    score?: IUserScore | null;
    /** The Score card's leaderboard place; `null` for a player the board does not rank. */
    standing?: PlayerStanding | null;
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
            // The roster and the supports are already in the profile card's parts.
            return (docs.favourites ?? []).slice(0, PORTRAIT_COUNT).join(",");
        case "stats":
            return "";
        case "score": {
            const s = docs.score;
            if (!s) return "none";
            const st = docs.standing;
            const board = st ? [st.player.rank_global, st.player.rank_server, ...standingRows(st).map((r) => `${r.rank}:${r.name}:${r.score}:${r.grade ?? ""}`)] : [];
            return stableHash([s.grade ?? "", (s.total_score ?? 0).toFixed(4), ...SCORE_ROWS.map((r) => (s[r.key] ?? 0).toFixed(4)), ...board].join("|"));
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

/** One of the Roster card's three big portraits. */
export interface IPanelPortrait {
    imageURL?: string;
    rarity: number;
    name: string;
    /** `E2 · Lv 90`, or nothing for a favourite the player does not own. */
    caption?: string;
    /** The skills the operator has unlocked, in slot order; `m3` lights one up in gold. */
    skills?: IPanelSkill[];
}

export interface IPanelSkill {
    iconURL: string;
    m3: boolean;
}

/** One row of the Score card's slice of the leaderboard. */
export interface IPanelStandingRow {
    rank: number;
    name: string;
    /** The total score as the leaderboard prints it, `81.9%`. */
    score: string;
    grade: string | null;
    self: boolean;
}

export type UserTabPanel =
    | { kind: "showcase"; stats: IPanelStat[]; heading: string; portraits: IPanelPortrait[]; tiles: IPanelTile[]; more: number; accent: string; empty: string }
    | { kind: "tiles"; stats: IPanelStat[]; heading: string; tiles: IPanelTile[]; more: number; accent: string; empty: string; fit: "cover" | "contain" }
    | { kind: "bars"; stats: IPanelStat[]; heading: string; bars: IPanelBar[]; accent: string; legend: { label: string; color: string }[] }
    | { kind: "score"; stats: IPanelStat[]; grade: string | null; bars: IPanelBar[]; accent: string; standing: IPanelStandingRow[] };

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
    /** The tall 180x360 portrait of an operator or an outfit; the Roster card's big three. */
    portraitURL?: (charId: string) => string;
    /** The icon of an operator's skill by its 0-based slot. */
    skillIconURL?: (op: IOperatorListItem, index: number) => string | undefined;
}

/**
 * A portrait's file name: `char_x@nian#3` -> `char_x_nian#3`, `char_x#2` ->
 * `char_x_2`. A bare id has no art of its own (the `/api/portrait` route
 * serves elite 2 for it), so callers pass `#1` or `#2`; bare reads as elite 1,
 * which every operator has.
 */
export function portraitFile(charId: string): string {
    if (charId.includes("@")) return charId.replace("@", "_");
    const m = charId.match(/^(.*)#(\d+\+?)$/);
    return m ? `${m[1]}_${m[2]}` : `${charId}_1`;
}

/** The art a portrait wears: the outfit, else the promotion art the operator has reached. */
function portraitArt(operatorId: string, skinId: string | null | undefined, elite: number | undefined): string {
    return skinId || `${operatorId}#${(elite ?? 0) >= 2 ? 2 : 1}`;
}

export const PORTRAIT_COUNT = 3;
export const ROSTER_ROW_COUNT = 6;

/** The operator ids of the layout's first operator favourites block, in the player's order. A visitor's layout carries it only while the Showcase tab is public. */
export function favouriteOperatorIds(layout: ProfileLayout | null | undefined): string[] {
    for (const block of layout?.showcase?.blocks ?? []) {
        if (block.type === "favourites" && block.entity_kind === "operator") return [...new Set(block.ids)];
    }
    return [];
}

export interface IPortraitPick {
    operatorId: string;
    skinId: string | null;
    source: "favourites" | "supports" | "roster";
}

/**
 * The three big portraits: the player's favourites, topped up with their
 * supports and then their best operators, one slot per operator. A favourite
 * the player owns wears their outfit; a support wears the one it is lent in.
 */
export function pickPortraits(favourites: readonly string[], supports: readonly IUserOgSupport[], ranked: readonly { entry: IRosterEntry }[], opById: ReadonlyMap<string, IOperatorListItem>): IPortraitPick[] {
    const owned = new Map(ranked.map(({ entry }) => [entry.operator_id, entry]));
    const picks: IPortraitPick[] = [];
    const add = (operatorId: string, skinId: string | null, source: IPortraitPick["source"]) => {
        if (picks.length >= PORTRAIT_COUNT || !opById.has(operatorId) || picks.some((p) => p.operatorId === operatorId)) return;
        picks.push({ operatorId, skinId, source });
    };
    for (const id of favourites) add(id, owned.get(id)?.skin_id ?? null, "favourites");
    for (const s of supports) add(s.id, s.skinId, "supports");
    for (const { entry } of ranked) add(entry.operator_id, entry.skin_id ?? null, "roster");
    return picks;
}

const PORTRAIT_HEADING: Record<IPortraitPick["source"], string> = { favourites: "Favourites", supports: "Supports", roster: "Top operators" };

function masteryCount(e: IRosterEntry): number {
    return (e.masteries ?? []).filter((m) => m.mastery >= 3).length;
}

/** Every skill the operator has, locked or not, each flagged when the player has it at mastery 3. */
function portraitSkills(operatorId: string, e: IRosterEntry | undefined, ctx: IPanelContext): IPanelSkill[] {
    const op = ctx.opById.get(operatorId);
    if (!op || !ctx.skillIconURL) return [];
    const m3 = new Set((e?.masteries ?? []).filter((m) => m.mastery >= 3).map((m) => m.index));
    return Array.from({ length: op.skills?.length ?? 0 }, (_, i) => {
        const iconURL = ctx.skillIconURL?.(op, i);
        return iconURL ? [{ iconURL, m3: m3.has(i) }] : [];
    }).flat();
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

export function rosterPanel(roster: readonly IRosterEntry[], ctx: IPanelContext, extra: { favourites?: readonly string[]; supports?: readonly IUserOgSupport[] } = {}): UserTabPanel {
    const ranked = rankRoster(roster, ctx.opById);
    const owned = new Map(roster.map((e) => [e.operator_id, e]));
    const picks = pickPortraits(extra.favourites ?? [], extra.supports ?? [], ranked, ctx.opById);
    const picked = new Set(picks.map((p) => p.operatorId));
    const row = ranked.filter(({ entry }) => !picked.has(entry.operator_id)).slice(0, ROSTER_ROW_COUNT);
    const portraitURL = ctx.portraitURL ?? ctx.avatarURL;
    return {
        kind: "showcase",
        accent: TAB_ACCENT.roster,
        heading: PORTRAIT_HEADING[picks[0]?.source ?? "roster"],
        empty: "No operators yet",
        stats: [
            { label: "Operators", value: formatNumber(roster.length) },
            { label: "Elite 2", value: formatNumber(roster.filter((e) => e.elite >= 2).length) },
            { label: "Mastery 3", value: formatNumber(roster.reduce((n, e) => n + masteryCount(e), 0)) },
            { label: "Modules", value: formatNumber(roster.reduce((n, e) => n + unlockedModules(e), 0)) },
        ],
        portraits: picks.map((p) => {
            const op = ctx.opById.get(p.operatorId);
            const entry = owned.get(p.operatorId);
            return { imageURL: portraitURL(portraitArt(p.operatorId, p.skinId, entry?.elite)), rarity: rarityToNumber(op?.rarity), name: op?.name ?? p.operatorId, caption: entry ? `E${entry.elite} · Lv ${entry.level}` : undefined, skills: portraitSkills(p.operatorId, entry, ctx) };
        }),
        // Faces only: a link preview shows the roster off; reading progression is the profile page's job.
        tiles: row.map(({ entry, rarity }) => ({ imageURL: ctx.avatarURL(entry.skin_id || entry.operator_id), rarity })),
        more: Math.max(0, ranked.filter(({ entry }) => !picked.has(entry.operator_id)).length - row.length),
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

/** How many rows of the leaderboard the Score card prints around the player. */
export const STANDING_ROWS = 5;

const pct = (v: number | null | undefined) => (v != null ? `${(v * 100).toFixed(1)}%` : "-");

/** The player and their nearest neighbours on the global board, centred on the player where the board allows. */
export function standingRows(standing: PlayerStanding): IPanelStandingRow[] {
    const row = (e: PlayerStanding["player"], self: boolean): IPanelStandingRow => ({ rank: e.rank_global ?? e.rank ?? 0, name: e.nickname?.trim() || "Player", score: pct(e.total_score), grade: e.grade ?? null, self });
    const all = [...standing.neighbors.map((n) => row(n, false)), row(standing.player, true)].sort((a, b) => a.rank - b.rank);
    const at = all.findIndex((r) => r.self);
    const start = Math.max(0, Math.min(at - Math.floor(STANDING_ROWS / 2), all.length - STANDING_ROWS));
    return all.slice(start, start + STANDING_ROWS);
}

export function scorePanel(score: IUserScore | null, standing: PlayerStanding | null = null): UserTabPanel {
    const grade = score?.grade ?? null;
    const accent = (grade && GRADE_HEX[grade]) || TAB_ACCENT.score;
    const bars = SCORE_ROWS.map((r) => {
        const v = Math.max(0, Math.min(1, score?.[r.key] ?? 0));
        return { label: r.label, value: v, text: `${(v * 100).toFixed(1)}%`, color: r.color };
    });
    const player = standing?.player;
    const rank = (n: number | null | undefined) => (n != null && n > 0 ? `#${formatNumber(n)}` : "-");
    return {
        kind: "score",
        accent,
        grade,
        bars,
        standing: standing ? standingRows(standing) : [],
        stats: [
            { label: "Total score", value: pct(score?.total_score), color: accent },
            { label: "Global rank", value: rank(player?.rank_global) },
            { label: player?.server ? `${player.server} rank` : "Server rank", value: rank(player?.rank_server) },
            {
                label: "Strongest",
                value: (() => {
                    const best = [...bars].sort((a, b) => b.value - a.value)[0];
                    return best && best.value > 0 ? best.label : "-";
                })(),
            },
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
