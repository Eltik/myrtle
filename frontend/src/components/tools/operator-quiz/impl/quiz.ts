import { normalizeForSearch } from "#/lib/search/fuzzy";
import type { IOperatorIndexEntry, OperatorProfession, OperatorRarity } from "#/types/operators";

export type QuizGroupBy = "class" | "subclass" | "rarity" | "faction";
export type QuizOrder = "game" | "alpha";

export interface IQuizConfig {
    groupBy: QuizGroupBy;
    order: QuizOrder;
    /** The pool. Changing it starts a new run. */
    rarities: OperatorRarity[];
    shadows: boolean;
    spellingHelp: boolean;
}

export const ALL_RARITIES: readonly OperatorRarity[] = [6, 5, 4, 3, 2, 1];

export const DEFAULT_CONFIG: IQuizConfig = { groupBy: "class", order: "game", rarities: [...ALL_RARITIES], shadows: false, spellingHelp: false };

/** The game's own class order (recruitment screen, roster filter). */
export const PROFESSION_ORDER: readonly OperatorProfession[] = ["PIONEER", "WARRIOR", "TANK", "SNIPER", "CASTER", "MEDIC", "SUPPORT", "SPECIAL"];

export type IQuizSource = Pick<IOperatorIndexEntry, "id" | "name" | "appellation" | "rarity" | "profession" | "nationName" | "groupName" | "teamName" | "isNotObtainable"> & Partial<Pick<IOperatorIndexEntry, "subProfessionId">>;

export interface IQuizOperator {
    id: string;
    name: string;
    keys: string[];
    rarity: OperatorRarity;
    profession: OperatorProfession;
    /** Branch id (`pioneer`, `fearless`); "" when the source carries none. */
    subProfession: string;
    faction: string | null;
    gameOrder: number;
}

export interface IQuizGroup {
    /** Class code, branch id, rarity digit or faction name ("" = none); the component turns codes into text. */
    key: string;
    operators: IQuizOperator[];
}

const SUPERSCRIPT_RE = /[²³¹⁰-₟]/g;

/** Cyrillic letters that look like Latin ones, so a name typed on a Russian layout (`pozёmka`) still matches. */
const CYRILLIC_LOOKALIKE: Record<string, string> = { а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", і: "i", ј: "j" };
const CYRILLIC_LOOKALIKE_RE = new RegExp(`[${Object.keys(CYRILLIC_LOOKALIKE).join("")}]`, "g");

/** Spellings players reach for that the game's name doesn't carry: a doubled letter is easy to drop. */
const ALTERNATE_SPELLINGS: Readonly<Record<string, readonly string[]>> = {
    char_300_phenxi: ["Fiametta"],
    char_1035_wisdel: ["Wishadel"],
};

/**
 * The form two spellings of one name share: folded like site search (`Młynar` = `mlynar`), then
 * reduced to letters and digits, so spacing, apostrophes and hyphens never decide a match
 * (`Ch'en the Holungday` = `chentheholungday`). NFKD first turns `²` into `2`.
 */
export function nameKey(input: string): string {
    // Lookalikes first: the search fold romanises Cyrillic by sound, which would read a Russian-layout `с` as `s`.
    const typed = input
        .normalize("NFKD")
        .toLowerCase()
        .replace(CYRILLIC_LOOKALIKE_RE, (c) => CYRILLIC_LOOKALIKE[c] ?? c);
    return normalizeForSearch(typed).replace(/[^\p{L}\p{N}]/gu, "");
}

/**
 * Every key that names an operator: the server's name, the name with superscripts dropped
 * (`GALLUS²` = `gallus`), `ë` read as the Russian `ё` (`Pozëmka` = `pozyomka`), the Latin
 * codename a CJK server carries in `appellation`, and any alternate spelling listed for `id`.
 */
export function quizKeys(name: string, appellation: string | null | undefined, id = ""): string[] {
    const keys = new Set<string>();
    for (const raw of [name, name.replace(SUPERSCRIPT_RE, ""), name.replace(/ë/g, "yo"), appellation ?? "", ...(ALTERNATE_SPELLINGS[id] ?? [])]) {
        const key = nameKey(raw);
        if (key.length > 0) keys.add(key);
    }
    return [...keys];
}

/** `char_1012_skadi2` -> 1012. Ids rise roughly with release; an odd id sorts last. */
function gameOrderOf(id: string): number {
    const match = /^char_(\d+)_/.exec(id);
    return match ? Number.parseInt(match[1], 10) : Number.POSITIVE_INFINITY;
}

/** Reserve operators and the Alliance units are `isNotObtainable`; tokens and traps are not operators. */
export function isQuizOperator(op: Pick<IQuizSource, "isNotObtainable" | "profession">): boolean {
    return !op.isNotObtainable && PROFESSION_ORDER.includes(op.profession);
}

export function buildPool(entries: readonly IQuizSource[], rarities: readonly OperatorRarity[]): IQuizOperator[] {
    const allowed = new Set(rarities);
    const pool: IQuizOperator[] = [];
    for (const op of entries) {
        if (!isQuizOperator(op) || !allowed.has(op.rarity)) continue;
        pool.push({
            id: op.id,
            name: op.name,
            keys: quizKeys(op.name, op.appellation, op.id),
            rarity: op.rarity,
            profession: op.profession,
            subProfession: op.subProfessionId ?? "",
            faction: op.nationName || op.groupName || op.teamName || null,
            gameOrder: gameOrderOf(op.id),
        });
    }
    return pool;
}

export type QuizIndex = Map<string, string[]>;

export function buildIndex(pool: readonly IQuizOperator[]): QuizIndex {
    const index: QuizIndex = new Map();
    for (const op of pool) {
        for (const key of op.keys) {
            const ids = index.get(key);
            if (!ids) index.set(key, [op.id]);
            else if (!ids.includes(op.id)) ids.push(op.id);
        }
    }
    return index;
}

export type MatchResult =
    | { kind: "none" }
    /** Every operator with this name is already named. */
    | { kind: "already"; ids: string[] }
    /** Lock in now. */
    | { kind: "match"; ids: string[] }
    /** A full name that also starts another unnamed one (`W` -> `Warfarin`, `Ash` -> `Ashlock`): lock in on Enter or a pause, not on the keystroke. */
    | { kind: "pending"; ids: string[] };

export function matchInput(input: string, pool: readonly IQuizOperator[], index: QuizIndex, guessed: ReadonlySet<string>): MatchResult {
    const key = nameKey(input);
    if (key.length === 0) return { kind: "none" };
    const ids = index.get(key);
    if (!ids) return { kind: "none" };
    const fresh = ids.filter((id) => !guessed.has(id));
    if (fresh.length === 0) return { kind: "already", ids };
    const matched = new Set(fresh);
    const longer = pool.some((op) => !guessed.has(op.id) && !matched.has(op.id) && op.keys.some((k) => k.length > key.length && k.startsWith(key)));
    return { kind: longer ? "pending" : "match", ids: fresh };
}

/** Optimal string alignment distance (Levenshtein plus adjacent swaps), giving up past `max`. */
export function editDistance(a: string, b: string, max = Number.POSITIVE_INFINITY): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev2: number[] = [];
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const row = [i];
        let rowMin = i;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
            row.push(v);
            if (v < rowMin) rowMin = v;
        }
        if (rowMin > max) return max + 1;
        prev2 = prev;
        prev = row;
    }
    return prev[b.length];
}

/** Typos forgiven for a key this long: none under 4 letters, where one edit reaches too many names. */
function allowedEdits(length: number): number {
    if (length < 4) return 0;
    return length <= 7 ? 1 : 2;
}

/** The unnamed operator `input` nearly spells, or null when none is close enough or two names tie. */
export function closestName(input: string, pool: readonly IQuizOperator[], guessed: ReadonlySet<string>): IQuizOperator | null {
    const key = nameKey(input);
    const max = allowedEdits(key.length);
    if (max === 0) return null;
    let best: IQuizOperator | null = null;
    let bestDistance = max + 1;
    let tied = false;
    for (const op of pool) {
        if (guessed.has(op.id)) continue;
        let d = max + 1;
        for (const k of op.keys) d = Math.min(d, editDistance(key, k, max));
        if (d === 0 || d > max) continue;
        if (d < bestDistance) {
            best = op;
            bestDistance = d;
            tied = false;
        } else if (d === bestDistance && best && best.name !== op.name) tied = true;
    }
    return tied ? null : best;
}

function compareWithin(order: QuizOrder): (a: IQuizOperator, b: IQuizOperator) => number {
    if (order === "alpha") return (a, b) => nameKey(a.name).localeCompare(nameKey(b.name)) || a.id.localeCompare(b.id);
    return (a, b) => a.gameOrder - b.gameOrder || a.id.localeCompare(b.id);
}

export function groupPool(pool: readonly IQuizOperator[], groupBy: QuizGroupBy, order: QuizOrder): IQuizGroup[] {
    const buckets = new Map<string, IQuizOperator[]>();
    for (const op of pool) {
        const key = groupBy === "class" ? op.profession : groupBy === "subclass" ? op.subProfession : groupBy === "rarity" ? String(op.rarity) : (op.faction ?? "");
        const bucket = buckets.get(key);
        if (bucket) bucket.push(op);
        else buckets.set(key, [op]);
    }
    const sortWithin = compareWithin(order);
    const groups: IQuizGroup[] = [...buckets].map(([key, operators]) => ({ key, operators: operators.sort(sortWithin) }));
    const classRank = (p: OperatorProfession) => PROFESSION_ORDER.indexOf(p);
    if (groupBy === "class") groups.sort((a, b) => classRank(a.key as OperatorProfession) - classRank(b.key as OperatorProfession));
    else if (groupBy === "subclass") {
        // Branches follow their class, then release order: a class's first branch is its oldest.
        const first = (g: IQuizGroup) => Math.min(...g.operators.map((op) => op.gameOrder));
        groups.sort((a, b) => classRank(a.operators[0].profession) - classRank(b.operators[0].profession) || first(a) - first(b) || a.key.localeCompare(b.key));
    } else if (groupBy === "rarity") groups.sort((a, b) => Number(b.key) - Number(a.key));
    else groups.sort((a, b) => Number(a.key === "") - Number(b.key === "") || a.key.localeCompare(b.key));
    return groups;
}

export function formatClock(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

/** One run as it is saved between visits. */
export interface IQuizSave {
    v: 1;
    config: IQuizConfig;
    guessed: string[];
    elapsedMs: number;
    gaveUp: boolean;
    /** Shadows or spelling help were on at some point; such a run sets no best time. */
    assisted: boolean;
    /** Server-signed start of the run, needed to post it to the leaderboard; null until the first name. */
    token: string | null;
    /** Game server the token was issued on. */
    tokenServer: string | null;
    /** Id of the leaderboard run this run became once posted. */
    postedId: string | null;
}

export function emptySave(config: IQuizConfig = DEFAULT_CONFIG): IQuizSave {
    return { v: 1, config, guessed: [], elapsedMs: 0, gaveUp: false, assisted: config.shadows || config.spellingHelp, token: null, tokenServer: null, postedId: null };
}

function isRarity(value: unknown): value is OperatorRarity {
    return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6;
}

/** A save read back from storage, or a fresh one when it is missing, from another version or malformed. */
export function parseSave(raw: string | null): IQuizSave {
    if (!raw) return emptySave();
    try {
        const data = JSON.parse(raw) as Partial<IQuizSave> | null;
        if (!data || typeof data !== "object" || data.v !== 1) return emptySave();
        const c = (data.config && typeof data.config === "object" ? data.config : {}) as Partial<IQuizConfig>;
        const rarities = Array.isArray(c.rarities) ? [...new Set(c.rarities.filter(isRarity))] : [];
        const config: IQuizConfig = {
            groupBy: c.groupBy === "subclass" || c.groupBy === "rarity" || c.groupBy === "faction" ? c.groupBy : "class",
            order: c.order === "alpha" ? "alpha" : "game",
            rarities: rarities.length > 0 ? rarities : [...ALL_RARITIES],
            shadows: c.shadows === true,
            spellingHelp: c.spellingHelp === true,
        };
        return {
            v: 1,
            config,
            guessed: Array.isArray(data.guessed) ? [...new Set(data.guessed.filter((id): id is string => typeof id === "string"))] : [],
            elapsedMs: typeof data.elapsedMs === "number" && Number.isFinite(data.elapsedMs) && data.elapsedMs >= 0 ? data.elapsedMs : 0,
            gaveUp: data.gaveUp === true,
            assisted: data.assisted === true || config.shadows || config.spellingHelp,
            token: typeof data.token === "string" && data.token.length > 0 ? data.token : null,
            tokenServer: typeof data.token === "string" && typeof data.tokenServer === "string" ? data.tokenServer : null,
            postedId: typeof data.postedId === "string" && data.postedId.length > 0 ? data.postedId : null,
        };
    } catch {
        return emptySave();
    }
}

/** Best times are kept per pool: all rarities and 6★ only are different races. */
export function poolSignature(rarities: readonly OperatorRarity[]): string {
    return [...new Set(rarities)].sort((a, b) => b - a).join("");
}

export type BestTimes = Record<string, number>;

export function parseBestTimes(raw: string | null): BestTimes {
    if (!raw) return {};
    try {
        const data = JSON.parse(raw) as unknown;
        if (!data || typeof data !== "object" || Array.isArray(data)) return {};
        const out: BestTimes = {};
        for (const [k, v] of Object.entries(data)) if (/^[1-6]{1,6}$/.test(k) && typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
        return out;
    } catch {
        return {};
    }
}

/** Records a posted run on the save it was posted from; a reply for an earlier run leaves the current one alone. */
export function markPosted(save: IQuizSave, token: string, postedId: string): IQuizSave {
    return save.token === token ? { ...save, postedId } : save;
}

/** A post the server refused (4xx other than 429) fails the same way every time. */
export function canRetryPost(failure: { kind: string; status: number | null }): boolean {
    return failure.kind !== "http" || failure.status === null || failure.status >= 500 || failure.status === 429;
}
