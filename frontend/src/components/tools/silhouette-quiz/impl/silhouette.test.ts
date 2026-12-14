import { describe, expect, it } from "vitest";
import type { IQuizSource } from "#/components/tools/operator-quiz/impl/quiz";
import type { IOperatorIndexEntry, OperatorRarity } from "#/types/operators";
import {
    ALL_ART,
    artOf,
    artPath,
    bestKey,
    canFallBack,
    canStart,
    cnOnlySources,
    DEFAULT_CONFIG,
    discardRound,
    ENDLESS_STRIKES,
    effectiveConfig,
    FIXED_MODES,
    fallBackToBaseArt,
    fixedRounds,
    guess,
    hasArtFor,
    type IRun,
    isArt,
    isMode,
    isOver,
    kindsFor,
    MAX_GUESSES,
    maskPath,
    nextRound,
    outfitsByWearer,
    parseBests,
    parseConfig,
    pickArt,
    roundLimit,
    roundPoints,
    roundTier,
    runPath,
    score,
    shareGrid,
    shuffle,
    silhouettePool,
    skip,
    startRun,
    streak,
    strikes,
    submittedRounds,
    suggest,
    takeHint,
    thumbPath,
    tierSet,
} from "./silhouette";

function op(id: string, name: string, rarity: OperatorRarity, extra: Partial<IQuizSource> = {}): IQuizSource {
    return { id, name, appellation: name, rarity, profession: "CASTER", nationName: null, groupName: null, teamName: null, isNotObtainable: false, ...extra };
}

const SOURCES: IQuizSource[] = [
    op("char_002_amiya", "Amiya", 5),
    op("char_1001_amiya2", "Amiya (Guard)", 5, { profession: "WARRIOR" }),
    op("char_017_huang", "Blaze", 5, { profession: "WARRIOR" }),
    op("char_003_kalts", "Kal'tsit", 6, { profession: "MEDIC" }),
    op("char_4064_mlynar", "Młynar", 6, { profession: "TANK" }),
    op("char_123_fang", "Fang", 3, { profession: "PIONEER" }),
    op("char_285_medic2", "Lancet-2", 1, { profession: "MEDIC" }),
    op("char_502_nblade", "Nightblade", 2, { profession: "SPECIAL" }),
    op("char_120_hibisc", "Hibiscus", 3, { profession: "MEDIC" }),
    op("char_149_scave", "Scavenger", 4, { profession: "PIONEER" }),
    op("char_181_flower", "Perfumer", 4, { profession: "MEDIC" }),
    op("char_172_svrash", "SilverAsh", 6, { profession: "WARRIOR", appellation: "Enciodes" }),
    op("token_10000_x", "Drone", 1, { profession: "TOKEN" as IQuizSource["profession"] }),
    op("char_513_apionr", "Reserve Operator", 1, { isNotObtainable: true }),
];
const OUTFITS = outfitsByWearer([{ skinId: "char_017_huang@as#1" }, { skinId: "char_017_huang@boc#1" }, { skinId: "char_017_huang#2" }, { skinId: "char_1001_amiya2@sale#16" }]);
const EVERYONE = silhouettePool(SOURCES, OUTFITS);

/** A seeded LCG so draws are repeatable. */
function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 2 ** 32;
    };
}

function runOn(id: string, mode: "classic" | "endless" = "classic"): IRun {
    const others = EVERYONE.map((o) => o.id).filter((x) => x !== id);
    return nextRound({ config: { ...DEFAULT_CONFIG, mode, art: "b" }, order: [id, ...others], rounds: [] }, EVERYONE);
}

/** Always returns the same draw. */
const fixed = (n: number) => () => n;

describe("art paths", () => {
    it("points at the chararts colour file and its escaped [alpha] companion", () => {
        expect(artPath({ id: "char_017_huang", variant: 1, skin: null })).toBe("/textures/chararts/char_017_huang/char_017_huang_1.png");
        expect(maskPath({ id: "char_017_huang", variant: 2, skin: null })).toBe("/textures/chararts/char_017_huang/char_017_huang_2%5Balpha%5D.png");
    });

    it("points an outfit at its skinpack file, # and brackets escaped", () => {
        const art = { id: "char_017_huang", variant: 1 as const, skin: "char_017_huang@as#1" };
        expect(artPath(art)).toBe("/textures/skinpack/char_017_huang/char_017_huang_as%231.png");
        expect(maskPath(art)).toBe("/textures/skinpack/char_017_huang/char_017_huang_as%231%5Balpha%5D.png");
    });

    it("uses the reduced b copy for outfit and Elite 2 tiles only", () => {
        expect(thumbPath({ id: "char_017_huang", variant: 1, skin: "char_017_huang@as#1" })).toBe("/textures/skinpack/char_017_huang/char_017_huang_as%231b.png");
        expect(thumbPath({ id: "char_017_huang", variant: 2, skin: null })).toBe("/textures/chararts/char_017_huang/char_017_huang_2b.png");
        expect(thumbPath({ id: "char_017_huang", variant: 1, skin: null })).toBeNull();
    });

    it("files an outfit under its own id's folder, not the charId", () => {
        expect(artPath({ id: "char_1001_amiya2", variant: 1, skin: "char_1001_amiya2@sale#16" })).toBe("/textures/skinpack/char_1001_amiya2/char_1001_amiya2_sale%2316.png");
    });
});

describe("art sets", () => {
    it("are any non-empty mix of base, Elite 2 and outfits, in that order", () => {
        expect(artOf(["o", "b"])).toBe("bo");
        expect(artOf(["e", "o", "b"])).toBe(ALL_ART);
        expect(artOf([])).toBeNull();
        expect(artOf(["x"])).toBeNull();
        for (const ok of ["b", "e", "o", "be", "bo", "eo", "beo"]) expect(isArt(ok)).toBe(true);
        for (const bad of ["", "ob", "bb", "e0", "mixed"]) expect(isArt(bad)).toBe(false);
    });

    it("draw only the kinds an operator has: Elite 2 from 4★, outfits for those who own one", () => {
        expect(kindsFor("beo", { rarity: 3, skins: [] })).toEqual(["b"]);
        expect(kindsFor("eo", { rarity: 3, skins: [] })).toEqual([]);
        expect(kindsFor("eo", { rarity: 3, skins: ["x@y#1"] })).toEqual(["o"]);
        expect(kindsFor("eo", { rarity: 6, skins: [] })).toEqual(["e"]);
    });
});

describe("picking art", () => {
    const three = { rarity: 3 as const, skins: [] };
    const six = { rarity: 6 as const, skins: [] };
    const blaze = { rarity: 5 as const, skins: ["char_017_huang@as#1", "char_017_huang@boc#1"] };

    it("never asks for Elite 2 art below 4★", () => {
        for (const art of ["b", "be", "beo"] as const) for (const pick of [0, 0.49, 0.5, 0.99]) expect(pickArt(art, three, fixed(pick))).toEqual({ variant: 1, skin: null });
        expect(pickArt("e", six, fixed(0.1))).toEqual({ variant: 2, skin: null });
        expect(pickArt("b", six, fixed(0.9))).toEqual({ variant: 1, skin: null });
        expect([pickArt("be", six, fixed(0.2)).variant, pickArt("be", six, fixed(0.7)).variant]).toEqual([1, 2]);
    });

    it("draws an outfit when only outfits are on, any of them", () => {
        expect(pickArt("o", blaze, fixed(0)).skin).toBe("char_017_huang@as#1");
        expect(pickArt("o", blaze, fixed(0.99)).skin).toBe("char_017_huang@boc#1");
        expect(pickArt("b", blaze, fixed(0.99)).skin).toBeNull();
        expect(pickArt("e", blaze, fixed(0.99))).toEqual({ variant: 2, skin: null });
    });

    it("picks the kind of art first, so a big wardrobe does not crowd out promotion art", () => {
        expect(pickArt("beo", blaze, fixed(0.1))).toEqual({ variant: 1, skin: null });
        expect(pickArt("beo", blaze, fixed(0.5))).toEqual({ variant: 2, skin: null });
        expect(pickArt("beo", blaze, fixed(0.9)).skin).toBe("char_017_huang@boc#1");
        expect(pickArt("eo", blaze, fixed(0.2))).toEqual({ variant: 2, skin: null });
        expect(pickArt("eo", blaze, fixed(0.7)).skin).not.toBeNull();
        expect(pickArt("beo", { rarity: 3, skins: ["x@y#1"] }, fixed(0.7)).skin).toBe("x@y#1");
    });
});

describe("outfits", () => {
    it("groups @ skins by the wearer in their id, skipping elite art", () => {
        expect(OUTFITS.get("char_017_huang")).toEqual(["char_017_huang@as#1", "char_017_huang@boc#1"]);
        expect(OUTFITS.get("char_1001_amiya2")).toEqual(["char_1001_amiya2@sale#16"]);
        expect(OUTFITS.has("char_002_amiya")).toBe(false);
    });

    it("draws only operators who own an outfit when only outfits are on, and puts one on every round", () => {
        expect(EVERYONE.filter((op) => hasArtFor("o", op)).map((op) => op.id)).toEqual(["char_1001_amiya2", "char_017_huang"]);
        let run = startRun({ ...DEFAULT_CONFIG, art: "o" }, EVERYONE, seeded(3));
        expect(run?.order).toHaveLength(2);
        if (!run) return;
        while (!isOver(run)) {
            const r = run.rounds[run.rounds.length - 1];
            expect(r.skin?.startsWith(`${r.id}@`)).toBe(true);
            run = nextRound(skip(run), EVERYONE, seeded(4));
        }
        expect(run.rounds).toHaveLength(2);
    });

    it("has no outfits-only run when nobody in the pool owns one", () => {
        expect(startRun({ ...DEFAULT_CONFIG, art: "o" }, silhouettePool(SOURCES, OUTFITS, new Set(["char_003_kalts"])))).toBeNull();
        expect(startRun({ ...DEFAULT_CONFIG, art: "o" }, silhouettePool(SOURCES))).toBeNull();
    });

    it("waits for the outfit list when outfits are on, and for the tiers on a difficulty", () => {
        for (const art of ["b", "e", "be"] as const) expect(canStart({ ...DEFAULT_CONFIG, art }, false, false)).toBe(true);
        for (const art of ["o", "bo", "beo"] as const) {
            expect(canStart({ ...DEFAULT_CONFIG, art }, false, true)).toBe(false);
            expect(canStart({ ...DEFAULT_CONFIG, art }, true, false)).toBe(true);
        }
        expect(canStart({ ...DEFAULT_CONFIG, art: "b", pool: "hard" }, true, false)).toBe(false);
        expect(canStart({ ...DEFAULT_CONFIG, art: "b", pool: "hard" }, true, true)).toBe(true);
        expect(canStart({ ...DEFAULT_CONFIG, art: "b", withCn: true }, true, true, false)).toBe(false);
        expect(canStart({ ...DEFAULT_CONFIG, art: "b", withCn: true }, true, true, true)).toBe(true);
        expect(canStart({ ...DEFAULT_CONFIG, art: "b" }, true, true, false)).toBe(true);
    });

    it("keeps an outfit on every round of an Outfits run, discards included", () => {
        let run = startRun({ ...DEFAULT_CONFIG, art: "o" }, EVERYONE, seeded(5));
        expect(run?.rounds[0].skin).not.toBeNull();
        if (!run) return;
        run = discardRound(run, EVERYONE, seeded(6));
        expect(run.rounds).toHaveLength(1);
        expect(run.rounds[0].skin?.startsWith(`${run.rounds[0].id}@`)).toBe(true);
    });

    it("still names the operator, not the outfit", () => {
        const run = nextRound({ config: { ...DEFAULT_CONFIG, art: "o" }, order: ["char_017_huang"], rounds: [] }, EVERYONE);
        expect(run.rounds[0].skin).not.toBeNull();
        expect(guess(run, "Blaze", EVERYONE).result.kind).toBe("named");
    });
});

describe("pool", () => {
    it("drops tokens and unobtainable units and keeps to a difficulty tier", () => {
        expect(EVERYONE.map((o) => o.id)).not.toContain("token_10000_x");
        expect(EVERYONE.map((o) => o.id)).not.toContain("char_513_apionr");
        expect(EVERYONE.map((o) => o.rarity)).toContain(1);
        const tiers = { date: "2026-12-08", easy: ["char_002_amiya"], medium: [], hard: ["char_003_kalts", "char_172_svrash", "token_10000_x"] };
        expect(silhouettePool(SOURCES, OUTFITS, tierSet("hard", tiers)).map((o) => o.id)).toEqual(["char_003_kalts", "char_172_svrash"]);
        expect(tierSet("all", tiers)).toBeNull();
        expect(tierSet("easy", undefined)).toBeNull();
    });

    it("shuffles a permutation without touching the input", () => {
        const items = [1, 2, 3, 4, 5, 6];
        const out = shuffle(items, seeded(7));
        expect([...out].sort()).toEqual(items);
        expect(items).toEqual([1, 2, 3, 4, 5, 6]);
    });
});

describe("a run", () => {
    it("starts with one open round, draws without repeats, and stops classic at 10", () => {
        let run = startRun(DEFAULT_CONFIG, EVERYONE, seeded(1));
        expect(run).not.toBeNull();
        if (!run) return;
        expect(run.rounds).toHaveLength(1);
        const seen = new Set<string>();
        while (!isOver(run)) {
            const id = run.rounds[run.rounds.length - 1].id;
            expect(seen.has(id)).toBe(false);
            seen.add(id);
            run = nextRound(skip(run), EVERYONE, seeded(2));
        }
        expect(run.rounds).toHaveLength(Math.min(FIXED_MODES.classic, EVERYONE.length));
        expect(nextRound(run, EVERYONE).rounds).toHaveLength(run.rounds.length);
    });

    it("runs each fixed-length mode for its count, or the whole pool when that is smaller", () => {
        expect(Object.entries(FIXED_MODES)).toEqual([
            ["classic", 10],
            ["classic20", 20],
            ["classic50", 50],
            ["classic100", 100],
        ]);
        expect(fixedRounds("endless")).toBeNull();
        for (const [mode, count] of Object.entries(FIXED_MODES)) {
            if (!isMode(mode)) throw new Error(mode);
            const run = startRun({ ...DEFAULT_CONFIG, mode }, EVERYONE, seeded(3));
            expect(run && roundLimit(run)).toBe(Math.min(count, EVERYONE.length));
        }
        const endless = startRun({ ...DEFAULT_CONFIG, mode: "endless" }, EVERYONE, seeded(3));
        expect(endless && roundLimit(endless)).toBe(EVERYONE.length);
    });

    it("returns null for an empty pool", () => {
        expect(startRun(DEFAULT_CONFIG, [])).toBeNull();
    });

    it("ends endless on the third strike", () => {
        let run = runOn("char_017_huang", "endless");
        for (let i = 0; i < ENDLESS_STRIKES; i++) {
            expect(isOver(run)).toBe(false);
            run = nextRound(skip(run), EVERYONE);
        }
        expect(strikes(run)).toBe(ENDLESS_STRIKES);
        expect(isOver(run)).toBe(true);
    });

    it("does not draw while a round is open", () => {
        const run = runOn("char_017_huang");
        expect(nextRound(run, EVERYONE)).toBe(run);
    });
});

describe("guessing", () => {
    it("names on any spelling of the name: case, accents, punctuation, appellation", () => {
        for (const input of ["Młynar", "mlynar", " M L Y N A R "]) expect(guess(runOn("char_4064_mlynar"), input, EVERYONE).result.kind).toBe("named");
        expect(guess(runOn("char_003_kalts"), "kaltsit", EVERYONE).result.kind).toBe("named");
    });

    it("charges a real wrong name once, and misses on the third", () => {
        let run = runOn("char_017_huang");
        let r = guess(run, "SilverAsh", EVERYONE);
        expect(r.result).toEqual({ kind: "wrong", name: "SilverAsh", missed: false });
        run = r.run;
        r = guess(run, "silverash", EVERYONE);
        expect(r.result).toEqual({ kind: "repeat", name: "SilverAsh" });
        expect(r.run).toBe(run);
        run = guess(run, "Fang", EVERYONE).run;
        r = guess(run, "Amiya", EVERYONE);
        expect(r.result).toEqual({ kind: "wrong", name: "Amiya", missed: true });
        expect(r.run.rounds[0]).toMatchObject({ outcome: "missed", wrong: ["char_172_svrash", "char_123_fang", "char_002_amiya"] });
        expect(MAX_GUESSES).toBe(3);
    });

    it("charges an operator once whichever of their names is used", () => {
        const run = guess(runOn("char_017_huang"), "SilverAsh", EVERYONE).run;
        const r = guess(run, "Enciodes", EVERYONE);
        expect(r.result).toEqual({ kind: "repeat", name: "SilverAsh" });
        expect(r.run).toBe(run);
    });

    it("never charges a name that is no operator's", () => {
        const run = runOn("char_017_huang");
        for (const input of ["Blazee", "zzz", ""]) {
            const r = guess(run, input, EVERYONE);
            expect(r.result.kind).toBe("unknown");
            expect(r.run).toBe(run);
        }
    });

    it("does not confuse Amiya with Amiya (Guard)", () => {
        expect(guess(runOn("char_1001_amiya2"), "Amiya", EVERYONE).result).toMatchObject({ kind: "wrong", name: "Amiya" });
        expect(guess(runOn("char_1001_amiya2"), "Amiya (Guard)", EVERYONE).result.kind).toBe("named");
    });

    it("counts a name outside the difficulty tier as wrong, not unknown", () => {
        const hard = silhouettePool(SOURCES, OUTFITS, new Set(["char_003_kalts"]));
        const run = nextRound({ config: { ...DEFAULT_CONFIG, pool: "hard" }, order: hard.map((o) => o.id), rounds: [] }, hard);
        expect(guess(run, "Fang", EVERYONE).result.kind).toBe("wrong");
    });

    it("refuses guesses on a settled round", () => {
        const run = guess(runOn("char_017_huang"), "Blaze", EVERYONE).run;
        expect(guess(run, "Blaze", EVERYONE).result.kind).toBe("closed");
    });
});

describe("scoring", () => {
    it("gives 3 clean, one less per wrong name or hint, at least 1, 0 for a miss", () => {
        const named = guess(runOn("char_017_huang"), "Blaze", EVERYONE).run;
        expect(roundPoints(named.rounds[0])).toBe(3);
        let run = guess(runOn("char_017_huang"), "Fang", EVERYONE).run;
        run = takeHint(run);
        expect(roundPoints(guess(run, "Blaze", EVERYONE).run.rounds[0])).toBe(1);
        run = takeHint(takeHint(takeHint(takeHint(runOn("char_017_huang")))));
        expect(run.rounds[0].hints).toBe(3);
        expect(roundPoints(guess(run, "Blaze", EVERYONE).run.rounds[0])).toBe(1);
        expect(roundPoints(skip(runOn("char_017_huang")).rounds[0])).toBe(0);
    });

    it("sums points, tracks the streak and draws the share grid", () => {
        let run = runOn("char_017_huang");
        run = nextRound(guess(run, "Blaze", EVERYONE).run, EVERYONE);
        run = nextRound(skip(run), EVERYONE);
        const third = run.rounds[2].id;
        const name = EVERYONE.find((o) => o.id === third)?.name ?? "";
        run = takeHint(run);
        run = nextRound(guess(run, name, EVERYONE).run, EVERYONE);
        expect(score(run)).toBe(5);
        expect(streak(run)).toBe(1);
        expect(shareGrid(run)).toBe("🟩⬛🟨");
    });

    it("colours a round by its points: 3 clean, 1 or 2 partial, a miss missed", () => {
        expect(roundTier(true, 3)).toBe("clean");
        expect(roundTier(true, 2)).toBe("partial");
        expect(roundTier(true, 1)).toBe("partial");
        expect(roundTier(false, 0)).toBe("missed");
        // A posted run's points come from the server; a miss stays missed whatever it carries.
        expect(roundTier(false, 3)).toBe("missed");
    });
});

describe("art that will not load", () => {
    it("falls back to base art, then discards the round without spending it", () => {
        const run = nextRound({ config: { ...DEFAULT_CONFIG, art: "be" }, order: ["char_017_huang", "char_003_kalts"], rounds: [] }, EVERYONE, fixed(0.9));
        expect(run.rounds[0].variant).toBe(2);
        expect(canFallBack(run.rounds[0], "be")).toBe(true);
        expect(fallBackToBaseArt(run).rounds[0].variant).toBe(1);
        const next = discardRound(run, EVERYONE);
        expect(next.order).toEqual(["char_003_kalts"]);
        expect(next.rounds.map((r) => r.id)).toEqual(["char_003_kalts"]);
        expect(next.discarded).toBe(1);
    });

    it("discards an outfit that fails rather than swapping in promotion art", () => {
        const outfit = { id: "char_017_huang", variant: 1 as const, skin: "char_017_huang@as#1" };
        expect(canFallBack(outfit, ALL_ART)).toBe(false);
        expect(canFallBack({ ...outfit, skin: null }, ALL_ART)).toBe(false);
        const run = nextRound({ config: { ...DEFAULT_CONFIG, art: "o" }, order: ["char_017_huang"], rounds: [] }, EVERYONE);
        expect(fallBackToBaseArt(run)).toBe(run);
    });

    it("discards Elite 2 art that fails when base art is off, as the server would refuse it", () => {
        const run = nextRound({ config: { ...DEFAULT_CONFIG, art: "e" }, order: ["char_017_huang"], rounds: [] }, EVERYONE);
        expect(run.rounds[0].variant).toBe(2);
        expect(canFallBack(run.rounds[0], "e")).toBe(false);
        expect(fallBackToBaseArt(run)).toBe(run);
    });
});

describe("suggestions", () => {
    it("ranks prefixes first and folds names", () => {
        expect(suggest("bla", EVERYONE)[0]?.name).toBe("Blaze");
        expect(suggest("mly", EVERYONE)[0]?.name).toBe("Młynar");
        expect(suggest("", EVERYONE)).toEqual([]);
        expect(suggest("a", EVERYONE, 2)).toHaveLength(2);
    });
});

describe("leaderboard submission", () => {
    it("sends every settled round with its wrong names, hints and outfit, and no open round", () => {
        let run = nextRound({ config: { ...DEFAULT_CONFIG, art: "o" }, order: ["char_017_huang", "char_1001_amiya2"], rounds: [] }, EVERYONE, fixed(0));
        run = takeHint(guess(run, "Fang", EVERYONE).run);
        run = nextRound(guess(run, "Blaze", EVERYONE).run, EVERYONE, fixed(0));
        expect(submittedRounds(run)).toEqual([{ id: "char_017_huang", skin: "char_017_huang@as#1", variant: 1, wrong: 1, hints: 1, named: true, guesses: ["char_123_fang"] }]);
        run = skip(run);
        expect(submittedRounds(run)[1]).toEqual({ id: "char_1001_amiya2", skin: "char_1001_amiya2@sale#16", variant: 1, wrong: 0, hints: 0, named: false, guesses: [] });
    });

    it("omits the outfit on promotion art", () => {
        const run = guess(runOn("char_017_huang"), "Blaze", EVERYONE).run;
        expect(submittedRounds(run)).toEqual([{ id: "char_017_huang", variant: 1, wrong: 0, hints: 0, named: true, guesses: [] }]);
    });

    it("sends the promotion art each round showed, base art after a fallback", () => {
        const e2 = nextRound({ config: { ...DEFAULT_CONFIG, art: "e" }, order: ["char_017_huang"], rounds: [] }, EVERYONE);
        expect(submittedRounds(skip(e2))[0].variant).toBe(2);
        const be = nextRound({ config: { ...DEFAULT_CONFIG, art: "be" }, order: ["char_017_huang"], rounds: [] }, EVERYONE, fixed(0.9));
        expect(submittedRounds(skip(fallBackToBaseArt(be)))[0].variant).toBe(1);
        expect(runPath("abc")).toBe("/tools/silhouette-quiz/run/abc");
    });
});

describe("storage", () => {
    it("keys bests by mode, art set and difficulty", () => {
        expect(bestKey({ mode: "endless", art: "eo", pool: "hard", withCn: false })).toBe("endless:eo:hard");
        expect(parseBests(JSON.stringify({ [bestKey({ mode: "classic", art: "o", pool: "all", withCn: false })]: 9 }))).toEqual({ "classic:o:all": 9 });
        expect(parseBests('{"classic100:beo:hard":210,"classic20:b:all":45,"classic30:b:all":3}')).toEqual({ "classic100:beo:hard": 210, "classic20:b:all": 45 });
    });

    it("keeps only well-formed bests", () => {
        expect(parseBests('{"classic:beo:all":27,"bogus":3,"endless:b:easy":-1,"endless:b:hard":2.5,"classic:ob:all":4}')).toEqual({ "classic:beo:all": 27 });
        expect(parseBests("not json")).toEqual({});
        expect(parseBests("[1]")).toEqual({});
    });

    it("carries all-rarity bests from before art sets over, keeping the higher score, and drops other rarity pools", () => {
        expect(parseBests('{"classic:mixed:654321":30,"classic:beo:all":27,"endless:e0:654321":12,"endless:skins:6":9,"classic:e2:654":5}')).toEqual({ "classic:beo:all": 30, "endless:b:all": 12 });
    });

    it("repairs a config read back from storage and carries old art options over", () => {
        expect(parseConfig(null)).toEqual(DEFAULT_CONFIG);
        expect(parseConfig('{"mode":"endless","art":"eo","pool":"hard"}')).toEqual({ mode: "endless", art: "eo", pool: "hard", withCn: false });
        expect(parseConfig('{"mode":"x","art":"y","pool":"z"}')).toEqual(DEFAULT_CONFIG);
        expect(parseConfig('{"mode":"classic50","art":"b","pool":"easy"}')).toEqual({ mode: "classic50", art: "b", pool: "easy", withCn: false });
        expect(parseConfig('{"mode":"classic30"}').mode).toBe("classic");
        expect(parseConfig('{"mode":"classic","art":"e0","rarities":[6]}')).toEqual({ mode: "classic", art: "b", pool: "all", withCn: false });
        expect(parseConfig('{"art":"e2"}').art).toBe("e");
        expect(parseConfig('{"art":"skins"}').art).toBe("o");
        expect(parseConfig('{"art":"mixed"}').art).toBe("beo");
        expect(parseConfig('{"art":"toString"}').art).toBe("beo");
        expect(parseConfig("{")).toEqual(DEFAULT_CONFIG);
        expect(parseConfig('{"mode":"classic","art":"b","pool":"all","withCn":true}').withCn).toBe(true);
        expect(parseConfig('{"withCn":"yes"}').withCn).toBe(false);
    });
});

describe("with CN", () => {
    const upcoming = [
        { ...op("char_9999_newbie", "新人", 6), appellation: "Newbie" },
        { ...op("char_9998_blank", "空白", 5), appellation: " " },
    ] as unknown as IOperatorIndexEntry[];

    it("names a CN-only operator by its Latin appellation and keeps the Han name as a key", () => {
        const [newbie, blank] = cnOnlySources(upcoming);
        expect([newbie.name, newbie.appellation]).toEqual(["Newbie", "新人"]);
        expect(blank.name).toBe("空白");
        const everyone = silhouettePool([...SOURCES, ...cnOnlySources(upcoming)]);
        const run: IRun = { config: { ...DEFAULT_CONFIG, withCn: true }, order: ["char_9999_newbie"], rounds: [{ id: "char_9999_newbie", variant: 1, skin: null, wrong: [], hints: 0, outcome: "pending" }] };
        expect(guess(run, "newbie", everyone).result.kind).toBe("named");
        expect(guess(run, "新人", everyone).result.kind).toBe("named");
    });

    it("is a separate best, and a no-op on CN", () => {
        expect(bestKey({ ...DEFAULT_CONFIG, withCn: true })).toBe("classic:beo:all:cn");
        expect(parseBests('{"classic:beo:all:cn":12,"classic:beo:all:jp":3}')).toEqual({ "classic:beo:all:cn": 12 });
        expect(effectiveConfig({ ...DEFAULT_CONFIG, withCn: true }, "cn").withCn).toBe(false);
        expect(effectiveConfig({ ...DEFAULT_CONFIG, withCn: true }, "bili").withCn).toBe(false);
        expect(effectiveConfig({ ...DEFAULT_CONFIG, withCn: true }, "en").withCn).toBe(true);
    });
});
