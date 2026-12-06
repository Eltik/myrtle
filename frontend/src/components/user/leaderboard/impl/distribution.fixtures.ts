import type { CrisisDistribution } from "#/types/generated/CrisisDistribution";
import type { CrisisSeason } from "#/types/generated/CrisisSeason";
import type { RoguelikeDistribution } from "#/types/generated/RoguelikeDistribution";
import type { RoguelikeThemeDistribution } from "#/types/generated/RoguelikeThemeDistribution";

/** `rogue_5` any-ending counts for grades 0..18, as the live EN job produced them. */
export const SUI_ANY = [451, 179, 461, 457, 427, 313, 357, 384, 361, 383, 1147, 325, 266, 154, 197, 257, 117, 193, 320];
export const SUI_NO_CLEAR = 5097;
export const SUI_POPULATION = 11846;

export function suiTheme(overrides: Partial<RoguelikeThemeDistribution> = {}): RoguelikeThemeDistribution {
    return {
        themeId: "rogue_5",
        themeName: "Sui's Garden of Grotesqueries",
        maxGrade: 18,
        population: SUI_POPULATION,
        noClear: SUI_NO_CLEAR,
        anyEnding: SUI_ANY.map((users, grade) => ({ grade, users })),
        endings: [
            { endingId: "ro5_ending_1", name: "Brief Respite", cleared: 600, grades: [0, 3, 15, 18].map((grade, i) => ({ grade, users: [300, 150, 100, 50][i] })) },
            { endingId: "ro5_ending_2", name: null, cleared: 0, grades: [] },
        ],
        caller: null,
        ...overrides,
    };
}

export function roguelikeFixture(overrides: Partial<RoguelikeDistribution> = {}): RoguelikeDistribution {
    return {
        themes: [{ ...suiTheme(), themeId: "rogue_3", themeName: "Expeditioner's Jǫklumarkar", maxGrade: 15 }, suiTheme(), { ...suiTheme(), themeId: "rogue_4", themeName: "Sarkaz's Furnaceside Fables", maxGrade: 15 }],
        computedAt: "2026-12-05T03:00:00Z",
        personal: false,
        callerCounted: overrides.personal ? true : null,
        ...overrides,
    };
}

/** Contingency Contract Battleplan season 4 on EN. */
export function ccv2Season(overrides: Partial<CrisisSeason> = {}): CrisisSeason {
    return {
        season: "4crisisv2",
        family: "crisisv2",
        number: 4,
        name: "Battleplan Arclight Engraved Medal Set",
        participants: 4787,
        ladders: [
            {
                stage: "crisis_v2_04-01",
                bands: [
                    { rung: 0, threshold: null, medalId: null, medalName: null, trimmed: false, users: 1118 },
                    { rung: 1, threshold: 300, medalId: "medal_activity_4crisisv2_score_1", medalName: "Arclight: Steady", trimmed: false, users: 112 },
                    { rung: 2, threshold: 600, medalId: "medal_activity_4crisisv2_score_2", medalName: "Arclight: Sharp", trimmed: false, users: 92 },
                    { rung: 3, threshold: 620, medalId: "medal_activity_4crisisv2_score_3", medalName: "Arclight: Peerless", trimmed: true, users: 3465 },
                ],
                callerRung: null,
            },
        ],
        ...overrides,
    };
}

function hcmLadder(n: number) {
    return {
        stage: `recalrune_01_0${n}`,
        bands: [
            { rung: 0, threshold: null, medalId: null, medalName: null, trimmed: false, users: 40 * n },
            { rung: 1, threshold: 100, medalId: `m${n}a`, medalName: null, trimmed: false, users: 100 },
            { rung: 2, threshold: 200, medalId: `m${n}b`, medalName: null, trimmed: true, users: 900 - 40 * n },
        ],
        callerRung: null,
    };
}

export function hcmSeason(): CrisisSeason {
    return { season: "1recalrune", family: "recalrune", number: 1, name: null, participants: 1000, ladders: [1, 2, 3, 4].map(hcmLadder) };
}

const MEDAL_SET = " Engraved Medal Set";
/** Original Contingency Contract on EN, `number` 1..12. Seasons 1-5 have keys that hold no readable number. */
const RUNE_NAMES = ["Operation Pyrite", "Operation Blade", "Operation Cinder", "Operation Lead Seal", "Operation Spectrum", "Operation Wild Scales", "Operation Pine Soot", "Operation Dawnseeker", "Operation Deepness", "Operation Ashring", "Operation Fake Waves", "Operation Base Point"];
const RUNE_KEYS = ["10d0", "11d5", "14d5", "16d0", "18d5"];
const BATTLEPLAN_NAMES = ["Battleplan Pyrolysis", "Battleplan Underdawn", "Battleplan Extinguished Sins", "Battleplan Arclight"];

export function runeSeason(number: number): CrisisSeason {
    return {
        season: RUNE_KEYS[number - 1] ?? `${number}rune`,
        family: "rune",
        number,
        name: RUNE_NAMES[number - 1] + MEDAL_SET,
        participants: 10,
        ladders: [
            {
                stage: `camp_r_${number}`,
                bands: [
                    { rung: 0, threshold: null, medalId: null, medalName: null, trimmed: false, users: 4 },
                    { rung: 1, threshold: 18, medalId: `r${number}`, medalName: null, trimmed: false, users: 6 },
                ],
                callerRung: null,
            },
        ],
    };
}

export function crisisFixture(overrides: Partial<CrisisDistribution> = {}): CrisisDistribution {
    return {
        seasons: [...[1, 2, 3].map((n) => ccv2Season({ season: `${n}crisisv2`, number: n, name: BATTLEPLAN_NAMES[n - 1] + MEDAL_SET })), ccv2Season(), hcmSeason(), ...Array.from({ length: 12 }, (_, i) => runeSeason(i + 1))],
        computedAt: "2026-12-05T03:00:00Z",
        personal: false,
        callerCounted: overrides.personal ? true : null,
        ...overrides,
    };
}

/** A small server's season: 38 participants and nobody on the trimmed rung. */
export function emptyTrimmedSeason(callerRung: number | null = 2): CrisisSeason {
    return ccv2Season({
        participants: 38,
        ladders: [
            {
                stage: "crisis_v2_04-01",
                bands: [
                    { rung: 0, threshold: null, medalId: null, medalName: null, trimmed: false, users: 10 },
                    { rung: 1, threshold: 300, medalId: "m1", medalName: null, trimmed: false, users: 8 },
                    { rung: 2, threshold: 600, medalId: "m2", medalName: null, trimmed: false, users: 20 },
                    { rung: 3, threshold: 620, medalId: "m3", medalName: null, trimmed: true, users: 0 },
                ],
                callerRung,
            },
        ],
    });
}
