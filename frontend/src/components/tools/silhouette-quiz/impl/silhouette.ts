import { skinpackFile } from "#/components/operators/detail/impl/assets";
import { buildPool, type IQuizOperator, type IQuizSource, nameKey } from "#/components/tools/operator-quiz/impl/quiz";
import { searchAndRank } from "#/lib/search/fuzzy";
import type { IOperatorIndexEntry, OperatorRarity } from "#/types/operators";

/** A fixed number of rounds (`classic` is ten), or until the third miss. */
export type SilhouetteMode = "classic" | "classic20" | "classic50" | "classic100" | "endless";
/** Base art, Elite 2 art, an outfit. */
export type ArtKind = "b" | "e" | "o";
/** A non-empty set of art kinds in `b`, `e`, `o` order, the way the server names a board: `beo`, `eo`. */
export type SilhouetteArt = "b" | "e" | "o" | "be" | "bo" | "eo" | "beo";
/** Every operator, or the third of them players name most, in between, or least. */
export type SilhouettePool = "all" | "easy" | "medium" | "hard";

/** A guessable operator with the outfits (`@` skin ids) that can stand in for their art. */
export interface ISilhouetteOperator extends IQuizOperator {
    skins: readonly string[];
}

/** Outfit ids by the operator who wears them. */
export type OutfitMap = ReadonlyMap<string, readonly string[]>;

export interface ISilhouetteConfig {
    mode: SilhouetteMode;
    art: SilhouetteArt;
    pool: SilhouettePool;
    /** Also draw the operators only CN has; such runs rank on their own board. A no-op on CN. */
    withCn: boolean;
}

export const ART_KINDS: readonly ArtKind[] = ["b", "e", "o"];
export const ALL_ART: SilhouetteArt = "beo";
export const POOLS: readonly SilhouettePool[] = ["all", "easy", "medium", "hard"];
const ARTS: readonly string[] = ["b", "e", "o", "be", "bo", "eo", "beo"];
const ALL_RARITIES: readonly OperatorRarity[] = [6, 5, 4, 3, 2, 1];
export const DEFAULT_CONFIG: ISilhouetteConfig = { mode: "classic", art: ALL_ART, pool: "all", withCn: false };

/** CN and Bilibili share CN's game data, so they already have every operator. */
export function hasCnData(server: string): boolean {
    return server === "cn" || server === "bili";
}

/** The config a run on `server` actually plays: `withCn` drops where the data is CN's already. */
export function effectiveConfig(config: ISilhouetteConfig, server: string): ISilhouetteConfig {
    return config.withCn && hasCnData(server) ? { ...config, withCn: false } : config;
}

/**
 * CN-only operators as quiz sources for a reader on another server: the Latin appellation,
 * the name they will most likely carry on release, is the name shown, and the Han name
 * stays a key (it moves to `appellation`, which `quizKeys` also reads).
 */
export function cnOnlySources(upcoming: readonly IOperatorIndexEntry[]): IOperatorIndexEntry[] {
    return upcoming.map((op) => {
        const latin = op.appellation?.trim() ?? "";
        return latin ? { ...op, name: latin, appellation: op.name } : op;
    });
}

export function isArt(value: unknown): value is SilhouetteArt {
    return typeof value === "string" && ARTS.includes(value);
}

export function isPool(value: unknown): value is SilhouettePool {
    return typeof value === "string" && (POOLS as readonly string[]).includes(value);
}

/** The art set holding `kinds`, in any order; null for none, so the last kind can't be turned off. */
export function artOf(kinds: readonly string[]): SilhouetteArt | null {
    const art = ART_KINDS.filter((k) => kinds.includes(k)).join("");
    return isArt(art) ? art : null;
}

/** Rounds in each fixed-length mode, in toggle order; the server holds runs to the same counts. */
export const FIXED_MODES = { classic: 10, classic20: 20, classic50: 50, classic100: 100 } as const satisfies Record<Exclude<SilhouetteMode, "endless">, number>;
export const MODES: readonly SilhouetteMode[] = [...(Object.keys(FIXED_MODES) as SilhouetteMode[]), "endless"];
export const MAX_FIXED_ROUNDS = Math.max(...Object.values(FIXED_MODES));
export const ENDLESS_STRIKES = 3;

export function isMode(value: unknown): value is SilhouetteMode {
    return typeof value === "string" && (MODES as readonly string[]).includes(value);
}

/** The mode's round count; null for endless. */
export function fixedRounds(mode: SilhouetteMode): number | null {
    return mode === "endless" ? null : FIXED_MODES[mode];
}
/** Wrong names allowed on one silhouette before it counts as missed. */
export const MAX_GUESSES = 3;
/** Hints in the order they are handed out. */
export const HINTS = ["class", "rarity", "initial"] as const;
export type SilhouetteHint = (typeof HINTS)[number];

/** Promotion art exists from 4★ up; 1-3★ stop at Elite 1 and only have `_1`. */
export function hasElite2Art(rarity: OperatorRarity): boolean {
    return rarity >= 4;
}

/**
 * Groups outfits by wearer. The wearer is the skin id's own prefix, which is also the
 * art's folder, not `charId`: Amiya's guard and medic outfits list `char_002_amiya` as
 * their `charId` but are worn by `char_1001_amiya2` and `char_1037_amiya3`.
 * Ids without `@` are elite art, not outfits.
 */
export function outfitsByWearer(skins: Iterable<{ skinId: string }>): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const { skinId } of skins) {
        const at = skinId.indexOf("@");
        if (at <= 0) continue;
        const wearer = skinId.slice(0, at);
        const list = out.get(wearer);
        if (list) list.push(skinId);
        else out.set(wearer, [skinId]);
    }
    for (const list of out.values()) list.sort();
    return out;
}

/** The art a round shows: an outfit when `skin` is set, else base (`1`) or Elite 2 (`2`) art. */
export interface IRoundArt {
    id: string;
    variant: 1 | 2;
    skin: string | null;
}

/** The kinds of art in `art` this operator has: Elite 2 art starts at 4★, outfits need an outfit. */
export function kindsFor(art: SilhouetteArt, op: Pick<ISilhouetteOperator, "rarity" | "skins">): ArtKind[] {
    return ART_KINDS.filter((k) => art.includes(k) && (k === "b" || (k === "e" ? hasElite2Art(op.rarity) : op.skins.length > 0)));
}

/** `random` is a uniform draw in [0, 1); the kind of art is picked first, so an operator with ten outfits is no likelier to show one. */
export function pickArt(art: SilhouetteArt, op: Pick<ISilhouetteOperator, "rarity" | "skins">, random: () => number = Math.random): Omit<IRoundArt, "id"> {
    const kinds = kindsFor(art, op);
    const kind = kinds[Math.floor(random() * kinds.length)] ?? "b";
    if (kind === "o") return { variant: 1, skin: op.skins[Math.floor(random() * op.skins.length)] ?? null };
    return { variant: kind === "e" ? 2 : 1, skin: null };
}

/** Whether an operator has any art of a kind the run shows; the server draws by the same rule. */
export function hasArtFor(art: SilhouetteArt, op: ISilhouetteOperator): boolean {
    return kindsFor(art, op).length > 0;
}

/** A run with outfits waits for the outfit list (if it fails, other kinds play on), a difficulty run for the tiers, a with-CN run for CN's roster. */
export function canStart(config: ISilhouetteConfig, outfitsSettled: boolean, tiersReady: boolean, cnReady = true): boolean {
    return (outfitsSettled || !config.art.includes("o")) && (config.pool === "all" || tiersReady) && (!config.withCn || cnReady);
}

/** The day's tier lists, as the server sends them. */
export interface ITierLists {
    date: string;
    easy: readonly string[];
    medium: readonly string[];
    hard: readonly string[];
}

/** The operators `pool` keeps, or null for every operator. */
export function tierSet(pool: SilhouettePool, tiers: ITierLists | undefined): ReadonlySet<string> | null {
    if (pool === "all" || !tiers) return null;
    return new Set(tiers[pool]);
}

/** `#` escaped by `skinpackFile`, as the asset paths carry it. */
function artStem({ id, variant, skin }: IRoundArt): string {
    if (skin) return `/textures/skinpack/${skin.slice(0, skin.indexOf("@"))}/${skinpackFile(skin)}`;
    return `/textures/chararts/${id}/${id}_${variant}`;
}

export function artPath(art: IRoundArt): string {
    return `${artStem(art)}.png`;
}

/**
 * The reduced copy the game ships beside most art (`<file>b.png`, 1024 or 1280 square), for
 * the summary tiles; `null` for base art, where most operators have none. Callers fall back
 * to `artPath` when it is missing.
 */
export function thumbPath(art: IRoundArt): string | null {
    return art.skin || art.variant === 2 ? `${artStem(art)}b.png` : null;
}

/**
 * The art's silhouette: the game's own `[alpha]` companion, or the one
 * `unpacker extract --alpha-masks` writes for art whose alpha lives in the colour
 * texture. Brackets escaped, as the asset paths carry them.
 */
export function maskPath(art: IRoundArt): string {
    return `${artStem(art)}%5Balpha%5D.png`;
}

export interface IRound extends IRoundArt {
    /** Operators wrongly named, so naming the same one again, by any of their names, never costs twice. */
    wrong: string[];
    hints: number;
    outcome: "pending" | "named" | "missed";
}

export interface IRun {
    config: ISilhouetteConfig;
    /** Draw order of the whole pool, fixed at the start, so no silhouette repeats in a run. */
    order: string[];
    rounds: IRound[];
    /** Operators dropped because their art would not load; the server counts them toward the run's length. */
    discarded?: number;
    /** The day of the tiers a difficulty run drew from, which its token must name. */
    tierDate?: string;
}

export function shuffle<T>(items: readonly T[], random: () => number = Math.random): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

/** Every guessable operator with their outfits, kept to `tier` when one is given. */
export function silhouettePool(entries: readonly IQuizSource[], outfits: OutfitMap = new Map(), tier: ReadonlySet<string> | null = null): ISilhouetteOperator[] {
    return buildPool(entries, ALL_RARITIES)
        .filter((op) => !tier || tier.has(op.id))
        .map((op) => ({ ...op, skins: outfits.get(op.id) ?? [] }));
}

/** A new run with its first round drawn, or null when nobody in the pool has art for `config.art`. */
export function startRun(config: ISilhouetteConfig, pool: readonly ISilhouetteOperator[], random: () => number = Math.random): IRun | null {
    const drawable = pool.filter((op) => hasArtFor(config.art, op));
    if (drawable.length === 0) return null;
    const order = shuffle(
        drawable.map((op) => op.id),
        random,
    );
    return nextRound({ config, order, rounds: [] }, pool, random);
}

export function currentRound(run: IRun): IRound | undefined {
    return run.rounds[run.rounds.length - 1];
}

export function strikes(run: IRun): number {
    return run.rounds.filter((r) => r.outcome === "missed").length;
}

/** 3 for a clean name, one less per wrong name or hint, never under 1; a miss is 0. */
export function roundPoints(round: IRound): number {
    if (round.outcome !== "named") return 0;
    return Math.max(1, 3 - round.wrong.length - round.hints);
}

export function score(run: IRun): number {
    return run.rounds.reduce((n, r) => n + roundPoints(r), 0);
}

export function namedCount(run: IRun): number {
    return run.rounds.filter((r) => r.outcome === "named").length;
}

/** Consecutive named rounds ending at the latest settled one. */
export function streak(run: IRun): number {
    let n = 0;
    for (let i = run.rounds.length - 1; i >= 0; i--) {
        const outcome = run.rounds[i].outcome;
        if (outcome === "pending") continue;
        if (outcome !== "named") break;
        n++;
    }
    return n;
}

export function roundLimit(run: IRun): number {
    const fixed = fixedRounds(run.config.mode);
    return fixed === null ? run.order.length : Math.min(fixed, run.order.length);
}

export function isOver(run: IRun): boolean {
    if (currentRound(run)?.outcome === "pending") return false;
    if (run.config.mode === "endless" && strikes(run) >= ENDLESS_STRIKES) return true;
    return run.rounds.length >= roundLimit(run);
}

/** The run with its next silhouette drawn; unchanged while a round is open or once the run is over. */
export function nextRound(run: IRun, pool: readonly ISilhouetteOperator[], random: () => number = Math.random): IRun {
    if (currentRound(run)?.outcome === "pending" || isOver(run)) return run;
    const id = run.order[run.rounds.length];
    const op = pool.find((o) => o.id === id);
    if (!op) return run;
    const round: IRound = { id, ...pickArt(run.config.art, op, random), wrong: [], hints: 0, outcome: "pending" };
    return { ...run, rounds: [...run.rounds, round] };
}

/** Whether art that failed to load has base art to fall back on: Elite 2 does when the run shows base art; anything else is discarded. */
export function canFallBack(round: IRoundArt, art: SilhouetteArt): boolean {
    return round.skin === null && round.variant === 2 && art.includes("b");
}

/** Swaps the open round's Elite 2 art for base art. */
export function fallBackToBaseArt(run: IRun): IRun {
    const round = currentRound(run);
    if (!round || !canFallBack(round, run.config.art)) return run;
    return settle(run, (r) => ({ ...r, variant: 1 }));
}

/** Drops the open round and draws the next: art that cannot be shown at all. */
export function discardRound(run: IRun, pool: readonly ISilhouetteOperator[], random: () => number = Math.random): IRun {
    const round = currentRound(run);
    if (!round || round.outcome !== "pending") return run;
    const order = run.order.filter((id) => id !== round.id);
    return nextRound({ ...run, order, rounds: run.rounds.slice(0, -1), discarded: (run.discarded ?? 0) + 1 }, pool, random);
}

function settle(run: IRun, patch: (round: IRound) => IRound): IRun {
    const round = currentRound(run);
    if (!round || round.outcome !== "pending") return run;
    return { ...run, rounds: [...run.rounds.slice(0, -1), patch(round)] };
}

export type GuessResult =
    | { kind: "named" }
    /** A real operator, but not this one; `missed` when it used the last guess. */
    | { kind: "wrong"; name: string; missed: boolean }
    /** Already tried on this silhouette: costs nothing. */
    | { kind: "repeat"; name: string }
    /** No operator's name: costs nothing, so a typo is never a strike. */
    | { kind: "unknown" }
    | { kind: "closed" };

/**
 * Checks `input` against the open round. `everyone` is every operator a player could
 * name, not only the pool, so a name outside the chosen rarities is a wrong guess
 * rather than "unknown" and the guess box never gives the filter away.
 */
export function guess(run: IRun, input: string, everyone: readonly IQuizOperator[]): { run: IRun; result: GuessResult } {
    const round = currentRound(run);
    if (!round || round.outcome !== "pending") return { run, result: { kind: "closed" } };
    const key = nameKey(input);
    if (key.length === 0) return { run, result: { kind: "unknown" } };
    const target = everyone.find((op) => op.id === round.id);
    if (target?.keys.includes(key)) return { run: settle(run, (r) => ({ ...r, outcome: "named" })), result: { kind: "named" } };
    const named = everyone.find((op) => op.keys.includes(key));
    if (!named) return { run, result: { kind: "unknown" } };
    if (round.wrong.includes(named.id)) return { run, result: { kind: "repeat", name: named.name } };
    const wrong = [...round.wrong, named.id];
    const missed = wrong.length >= MAX_GUESSES;
    return { run: settle(run, (r) => ({ ...r, wrong, outcome: missed ? "missed" : "pending" })), result: { kind: "wrong", name: named.name, missed } };
}

export function takeHint(run: IRun): IRun {
    return settle(run, (r) => (r.hints >= HINTS.length ? r : { ...r, hints: r.hints + 1 }));
}

export function skip(run: IRun): IRun {
    return settle(run, (r) => ({ ...r, outcome: "missed" }));
}

/** Up to `limit` operators whose names match `input`, best first, one row per name. */
export function suggest(input: string, everyone: readonly IQuizOperator[], limit = 6): IQuizOperator[] {
    if (nameKey(input).length === 0) return [];
    const seen = new Set<string>();
    const out: IQuizOperator[] = [];
    for (const { item } of searchAndRank(input, everyone, (op) => ({ name: op.name, aliases: op.keys }))) {
        const key = nameKey(item.name);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(item);
        if (out.length >= limit) break;
    }
    return out;
}

/** Bests are kept per mode, art, pool and roster: Hard endless outfits is a different race from classic with everything. */
export function bestKey(config: ISilhouetteConfig): string {
    return `${config.mode}:${config.art}:${config.pool}${config.withCn ? ":cn" : ""}`;
}

export interface ISubmittedRound {
    id: string;
    skin?: string;
    variant: 1 | 2;
    wrong: number;
    hints: number;
    named: boolean;
    guesses: string[];
}

/** The settled rounds as the leaderboard takes them; the server re-checks and scores them itself. */
export function submittedRounds(run: IRun): ISubmittedRound[] {
    return run.rounds.filter((r) => r.outcome !== "pending").map((r) => ({ id: r.id, ...(r.skin ? { skin: r.skin } : {}), variant: r.skin ? 1 : r.variant, wrong: r.wrong.length, hints: r.hints, named: r.outcome === "named", guesses: [...r.wrong] }));
}

export type BoardSort = "best" | "points" | "runs";

/** A run's own page, the link a player shares. */
export function runPath(id: string): string {
    return `/tools/silhouette-quiz/run/${id}`;
}

export type Bests = Record<string, number>;

const BEST_KEY_RE = /^(classic|classic20|classic50|classic100|endless):(b|e|o|be|bo|eo|beo):(all|easy|medium|hard)(:cn)?$/;

export function parseBests(raw: string | null): Bests {
    if (!raw) return {};
    try {
        const data = JSON.parse(raw) as unknown;
        if (!data || typeof data !== "object" || Array.isArray(data)) return {};
        const out: Bests = {};
        for (const [raw, v] of Object.entries(data)) {
            const k = migrateBestKey(raw);
            if (k && typeof v === "number" && Number.isInteger(v) && v > 0) out[k] = Math.max(out[k] ?? 0, v);
        }
        return out;
    } catch {
        return {};
    }
}

/** Art options saved before art became a set. */
const LEGACY_ART: Record<string, SilhouetteArt> = { e0: "b", e2: "e", skins: "o", mixed: "beo" };
const LEGACY_BEST_KEY_RE = /^(classic|endless):(e0|e2|skins|mixed):654321$/;

/** A best's key in today's form; an all-rarity best from before art sets carries over, any other rarity pool has no board left. */
function migrateBestKey(key: string): string | null {
    if (BEST_KEY_RE.test(key)) return key;
    const old = LEGACY_BEST_KEY_RE.exec(key);
    return old ? `${old[1]}:${LEGACY_ART[old[2]]}:all` : null;
}

export function parseConfig(raw: string | null): ISilhouetteConfig {
    if (!raw) return DEFAULT_CONFIG;
    try {
        const c = JSON.parse(raw) as Record<string, unknown> | null;
        if (!c || typeof c !== "object") return DEFAULT_CONFIG;
        return {
            mode: isMode(c.mode) ? c.mode : "classic",
            art: isArt(c.art) ? c.art : typeof c.art === "string" && Object.hasOwn(LEGACY_ART, c.art) ? LEGACY_ART[c.art] : ALL_ART,
            pool: isPool(c.pool) ? c.pool : "all",
            withCn: c.withCn === true,
        };
    } catch {
        return DEFAULT_CONFIG;
    }
}

/** One square per settled round for the share line: named clean, named with help, missed. */
export type RoundTier = "clean" | "partial" | "missed";

/** A settled round's colour in the share grid and the results cells: full marks, fewer, or none. */
export function roundTier(named: boolean, points: number): RoundTier {
    if (!named) return "missed";
    return points >= 3 ? "clean" : "partial";
}

const TIER_EMOJI: Record<RoundTier, string> = { clean: "🟩", partial: "🟨", missed: "⬛" };

export function shareGrid(run: IRun): string {
    return run.rounds
        .filter((r) => r.outcome !== "pending")
        .map((r) => TIER_EMOJI[roundTier(r.outcome === "named", roundPoints(r))])
        .join("");
}
