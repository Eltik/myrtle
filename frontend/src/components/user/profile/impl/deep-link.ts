import { isTabId, type TabId } from "./types";

/**
 * Headings a link can scroll to, and the tab each one lives on. The id is what a
 * card carries as `data-profile-section`; `/user/$id#modules` opens Stats on it.
 */
export const PROFILE_SECTIONS = {
    collection: "stats",
    elite: "stats",
    classes: "stats",
    mastery: "stats",
    modules: "stats",
    top: "stats",
    signin: "stats",
    calendar: "stats",
} as const satisfies Record<string, TabId>;

export type ProfileSectionId = keyof typeof PROFILE_SECTIONS;

/** What people type for a section, mapped to its id. */
const SECTION_ALIASES: Record<string, ProfileSectionId> = {
    mod: "modules",
    mods: "modules",
    module: "modules",
    skins: "modules",
    class: "classes",
    masteries: "mastery",
    promotion: "elite",
    "sign-in": "signin",
    checkin: "signin",
};

/** A link's operator: a full id (`char_1034_jesca2`), its number (`1034`) or its codename (`jesca2`). */
const OPERATOR_TOKEN = /^[A-Za-z0-9_]{1,64}$/;

export function isOperatorToken(value: unknown): value is string {
    return typeof value === "string" && OPERATOR_TOKEN.test(value);
}

function isSectionId(value: string): value is ProfileSectionId {
    return Object.hasOwn(PROFILE_SECTIONS, value);
}

/** `hash` with or without its `#`, in any case. */
export function resolveSection(hash: string): ProfileSectionId | null {
    const key = hash.replace(/^#/, "").trim().toLowerCase();
    if (isSectionId(key)) return key;
    return Object.hasOwn(SECTION_ALIASES, key) ? (SECTION_ALIASES[key] ?? null) : null;
}

export interface IHashTarget {
    tab: TabId;
    section: ProfileSectionId | null;
}

/** The tab a hash opens: a tab id (`#roster`), or a section, which opens the tab it is on (`#mod`). */
export function resolveProfileHash(hash: string): IHashTarget | null {
    const key = hash.replace(/^#/, "").trim().toLowerCase();
    if (isTabId(key)) return { tab: key, section: null };
    const section = resolveSection(key);
    return section ? { tab: PROFILE_SECTIONS[section], section } : null;
}

export interface IPathTarget {
    tab: TabId;
    op?: string;
}

/**
 * The rest of `/user/$id/<rest>` as a link: `roster` is a tab, `roster/1034` an operator
 * on the Roster tab. `null` for anything else, which stays a 404.
 */
export function parseProfilePath(rest: string): IPathTarget | null {
    const segments = rest.split("/").filter((s) => s.length > 0);
    const [tab, op] = segments;
    if (tab === undefined) return null;
    const tabId = tab.toLowerCase();
    if (!isTabId(tabId)) return null;
    if (segments.length === 1) return { tab: tabId };
    if (segments.length > 2 || tabId !== "roster" || !isOperatorToken(op)) return null;
    return { tab: tabId, op };
}

/**
 * A link's operator as the address holds it. The router writes a string of digits in
 * quotes (`op=%221034%22`) to tell it from a number, so an operator number is kept as a
 * number and reads `op=1034`. `undefined` for anything that is not an operator token.
 */
export function operatorSearchValue(value: unknown): string | number | undefined {
    if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
    if (!isOperatorToken(value)) return undefined;
    return /^\d{1,15}$/.test(value) ? Number.parseInt(value, 10) : value;
}

/**
 * A link's `tab` and `op` made consistent: an operator opens on the Roster tab, so `op`
 * alone means Roster and `op` beside any other tab is dropped.
 */
export function linkSearch(tab: TabId | undefined, op: string | number | undefined): { tab?: TabId; op?: string | number } {
    if (op === undefined) return tab ? { tab } : {};
    if (tab !== undefined && tab !== "roster") return { tab };
    return { tab: "roster", op };
}

/** Ids a profile can have. Keeps `/user/leaderboard/roster` a 404 and not a redirect to a page that ignores it. */
export function isProfileId(value: string): boolean {
    return /^\d{1,20}$/.test(value);
}

/** `target` as the profile route's search. */
export function profileLinkSearch(target: IPathTarget): { tab: TabId; op?: string | number } {
    const op = operatorSearchValue(target.op);
    return op === undefined ? { tab: target.tab } : { tab: target.tab, op };
}

/** `char_1034_jesca2` -> `1034`. */
function operatorNumber(operatorId: string): number | null {
    const match = /^char_(\d+)_/.exec(operatorId);
    return match?.[1] ? Number.parseInt(match[1], 10) : null;
}

/**
 * The owned operator a link's token names, or `null`. A full id is tried first, then
 * the id's number, then its codename, so a codename made of digits cannot shadow a number.
 */
export function resolveRosterOperator(token: string | null | undefined, operatorIds: readonly string[]): string | null {
    if (!isOperatorToken(token)) return null;
    const key = token.toLowerCase();
    const exact = operatorIds.find((id) => id.toLowerCase() === key);
    if (exact) return exact;
    if (/^\d+$/.test(key)) {
        const number = Number.parseInt(key, 10);
        const numbered = operatorIds.find((id) => operatorNumber(id) === number);
        if (numbered) return numbered;
    }
    return operatorIds.find((id) => id.toLowerCase().endsWith(`_${key}`)) ?? null;
}

/**
 * The path that opens `operatorId`'s dialog on `uid`'s roster: `/user/<uid>/roster/1034`.
 * It names the operator by number, or by full id when the number leads to another
 * operator on this roster, and stops at the Roster tab when neither leads back.
 */
export function rosterOperatorPath(uid: string, operatorId: string, operatorIds: readonly string[]): string {
    const number = operatorNumber(operatorId);
    const tokens = number === null ? [operatorId] : [String(number), operatorId];
    const token = tokens.find((candidate) => resolveRosterOperator(candidate, operatorIds) === operatorId);
    return token === undefined ? `/user/${uid}/roster` : `/user/${uid}/roster/${token}`;
}
