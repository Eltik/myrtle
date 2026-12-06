import { integratedStrategiesNumber } from "#/lib/api/tier-entities";
import type { CrisisLadder } from "#/types/generated/CrisisLadder";
import type { CrisisSeason } from "#/types/generated/CrisisSeason";
import type { GradeCount } from "#/types/generated/GradeCount";
import type { RoguelikeThemeDistribution } from "#/types/generated/RoguelikeThemeDistribution";

/** `""` selects the best grade over every ending; anything else is an ending id. */
export const ANY_ENDING = "";

function share(part: number, whole: number): number {
    return whole > 0 ? part / whole : 0;
}

/** Newest theme first: `rogue_5` (IS6) before `rogue_3` (IS4). An unnumbered id sorts last. */
export function orderThemes(themes: readonly RoguelikeThemeDistribution[]): RoguelikeThemeDistribution[] {
    return [...themes].sort((a, b) => (integratedStrategiesNumber(b.themeId) ?? -1) - (integratedStrategiesNumber(a.themeId) ?? -1) || a.themeId.localeCompare(b.themeId));
}

export function pickTheme(themes: readonly RoguelikeThemeDistribution[], requested: string): RoguelikeThemeDistribution | null {
    return themes.find((t) => t.themeId === requested) ?? orderThemes(themes)[0] ?? null;
}

export function pickEnding(theme: RoguelikeThemeDistribution, requested: string): string {
    return theme.endings.some((e) => e.endingId === requested) ? requested : ANY_ENDING;
}

interface IGradeSeries {
    counts: GradeCount[];
    cleared: number;
    /** Players of the theme with no clear of the selection. */
    notCleared: number;
}

export function gradeSeries(theme: RoguelikeThemeDistribution, endingId: string): IGradeSeries {
    if (endingId === ANY_ENDING) {
        const cleared = theme.anyEnding.reduce((sum, c) => sum + c.users, 0);
        return { counts: theme.anyEnding, cleared, notCleared: theme.noClear };
    }
    const ending = theme.endings.find((e) => e.endingId === endingId);
    if (!ending) return { counts: [], cleared: 0, notCleared: theme.population };
    return { counts: ending.grades, cleared: ending.cleared, notCleared: Math.max(0, theme.population - ending.cleared) };
}

/** `undefined`: signed out. `null`: signed in, no clear of the selection. */
export function callerGrade(theme: RoguelikeThemeDistribution, endingId: string): number | null | undefined {
    const caller = theme.caller;
    if (!caller) return undefined;
    if (endingId === ANY_ENDING) return caller.bestGrade;
    return caller.endings.find((e) => e.endingId === endingId)?.grade ?? null;
}

interface IPopulationRow {
    level: number;
    users: number;
    /** Out of the players who cleared, or a season's participants. */
    share: number;
    atOrAbove: number | null;
    isCaller: boolean;
}

/** Empty when nobody cleared: a share of zero players is undefined, not 0%. */
export function gradeRows(theme: RoguelikeThemeDistribution, endingId: string, callerCounted = true): IPopulationRow[] {
    const { counts, cleared } = gradeSeries(theme, endingId);
    if (cleared <= 0) return [];
    const mine = callerGrade(theme, endingId);
    const byGrade = new Map(counts.map((c) => [c.grade, c.users]));
    const top = Math.max(theme.maxGrade ?? -1, ...counts.map((c) => c.grade), 0);
    const rows: IPopulationRow[] = [];
    let running = 0;
    for (let grade = top; grade >= 0; grade--) {
        const users = byGrade.get(grade) ?? 0;
        running += users;
        rows.push({ level: grade, users, share: share(users, cleared), atOrAbove: share(running, cleared), isCaller: callerCounted && mine === grade });
    }
    return rows;
}

interface IStanding {
    /** Players strictly above the viewer's level. */
    higher: number;
    /** Players on the viewer's level, the viewer included when counted. */
    same: number;
}

export function standingIn(rows: readonly IPopulationRow[], level: number): IStanding {
    let higher = 0;
    let same = 0;
    for (const row of rows) {
        if (row.level === level) same += row.users;
        else if (row.level > level) higher += row.users;
    }
    return { higher, same };
}

export const CRISIS_FAMILIES = ["crisisv2", "recalrune", "rune"] as const; // newest mode first
type CrisisFamilyKey = (typeof CRISIS_FAMILIES)[number];

export function isCrisisFamily(family: string): family is CrisisFamilyKey {
    return (CRISIS_FAMILIES as readonly string[]).includes(family);
}

/** Original Contingency Contract medals are earned by risk; the newer modes by score. */
export function thresholdUnit(family: string): "risk" | "score" {
    return family === "rune" ? "risk" : "score";
}

interface ISeasonGroup {
    family: CrisisFamilyKey;
    seasons: CrisisSeason[];
}

/** An unknown family is left out, never guessed at. */
export function groupSeasons(seasons: readonly CrisisSeason[]): ISeasonGroup[] {
    return CRISIS_FAMILIES.map((family) => ({
        family,
        seasons: seasons.filter((s) => s.family === family).sort((a, b) => b.number - a.number),
    })).filter((g) => g.seasons.length > 0);
}

export function pickSeason(seasons: readonly CrisisSeason[], requested: string): CrisisSeason | null {
    return seasons.find((s) => s.season === requested && isCrisisFamily(s.family)) ?? groupSeasons(seasons)[0]?.seasons[0] ?? null;
}

export interface IBandRow extends IPopulationRow {
    threshold: number | null;
    trimmed: boolean;
    medalName: string | null;
}

/** Highest rung first; rung 0 (a season medal, no threshold medal) last. */
export function bandRows(ladder: CrisisLadder, participants: number, callerCounted = true): IBandRow[] {
    const bands = [...ladder.bands].sort((a, b) => b.rung - a.rung);
    let running = 0;
    return bands.map((band) => {
        running += band.users;
        return {
            level: band.rung,
            users: band.users,
            share: share(band.users, participants),
            atOrAbove: band.rung === 0 ? null : share(running, participants),
            isCaller: callerCounted && ladder.callerRung === band.rung,
            threshold: band.threshold,
            trimmed: band.trimmed,
            medalName: band.medalName,
        };
    });
}

type BandFact = "below" | "top" | "reached";

/** "top" only on the ladder's highest rung, even when nobody holds it. */
export function bandFact(rows: readonly IBandRow[], rung: number): BandFact {
    if (rung === 0) return "below";
    return rung === Math.max(...rows.map((r) => r.level)) ? "top" : "reached";
}

export function peakUsers(rows: readonly { users: number }[]): number {
    return Math.max(1, ...rows.map((r) => r.users));
}
