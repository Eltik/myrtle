import { describe, expect, it } from "vitest";
import type { OperatorProfession, OperatorRarity } from "#/types/operators";
import { buildIndex, buildPool, canRetryPost, closestName, editDistance, emptySave, formatClock, groupPool, type IQuizSource, markPosted, matchInput, nameKey, parseBestTimes, parseSave, poolSignature, quizKeys } from "./quiz";

function op(id: string, name: string, rarity: OperatorRarity, profession: OperatorProfession, extra: Partial<IQuizSource> = {}): IQuizSource {
    return { id, name, appellation: " ", rarity, profession, nationName: null, groupName: null, teamName: null, isNotObtainable: false, ...extra };
}

const ENTRIES: IQuizSource[] = [
    op("char_002_amiya", "Amiya", 5, "CASTER", { nationName: "Rhodes Island" }),
    op("char_1001_amiya2", "Amiya", 5, "WARRIOR", { nationName: "Rhodes Island" }),
    op("char_113_cqbw", "W", 6, "SNIPER", { groupName: "Babel" }),
    op("char_171_bldsk", "Warfarin", 5, "MEDIC", { nationName: "Rhodes Island" }),
    op("char_010_chen", "Ch'en", 6, "WARRIOR", { nationName: "Lungmen" }),
    op("char_1013_chen2", "Ch'en the Holungday", 6, "SNIPER", { nationName: "Lungmen" }),
    op("char_4124_mlynar", "Młynar", 6, "WARRIOR", { nationName: "Kazimierz" }),
    op("char_4146_gallus", "GALLUS²", 6, "PIONEER"),
    op("char_285_medic2", "Lancet-2", 1, "MEDIC", { nationName: "Rhodes Island" }),
    op("char_601_cguard", "Reserve Operator - Guard", 2, "WARRIOR", { isNotObtainable: true }),
    op("token_10000_silent_healrb", "Medic drone", 1, "TOKEN"),
];

const pool = buildPool(ENTRIES, [6, 5, 4, 3, 2, 1]);
const index = buildIndex(pool);
const none = new Set<string>();

describe("nameKey", () => {
    it("folds diacritics, Polish ł and superscripts, and drops punctuation and spaces", () => {
        expect(nameKey("Młynar")).toBe("mlynar");
        expect(nameKey("Pozëmka")).toBe("pozemka");
        expect(nameKey("Wiš'adel")).toBe("wisadel");
        expect(nameKey("  ch'en THE holungday ")).toBe("chentheholungday");
        expect(nameKey("GALLUS²")).toBe("gallus2");
        expect(nameKey("Lancet-2")).toBe("lancet2");
        expect(nameKey("Nyamu Yūtenji")).toBe("nyamuyutenji");
    });

    it("keeps CJK letters", () => {
        expect(nameKey("阿米娅")).toBe("阿米娅");
    });

    it("reads Cyrillic lookalikes as Latin, so a Russian layout still matches", () => {
        expect(nameKey("pozёmka")).toBe("pozemka");
        expect(nameKey("Pozеmka")).toBe("pozemka");
        expect(nameKey("Сhen")).toBe("chen");
        expect(nameKey("Рrovence")).toBe("provence");
    });
});

describe("quizKeys", () => {
    it("adds the superscript-free spelling and a CJK server's Latin codename", () => {
        expect(quizKeys("GALLUS²", " ")).toEqual(["gallus2", "gallus"]);
        expect(quizKeys("阿米娅", "Amiya")).toEqual(["阿米娅", "amiya"]);
        expect(quizKeys("Amiya", "Amiya")).toEqual(["amiya"]);
    });

    it("reads ë as the Russian ё and adds listed alternate spellings", () => {
        expect(quizKeys("Pozëmka", " ", "char_4055_bgsnow")).toEqual(["pozemka", "pozyomka"]);
        expect(quizKeys("Fiammetta", " ", "char_300_phenxi")).toEqual(["fiammetta", "fiametta"]);
        expect(quizKeys("Wiš'adel", " ", "char_1035_wisdel")).toEqual(["wisadel", "wishadel"]);
    });

    it("lets every spelling of Pozëmka and Fiammetta name them", () => {
        const both = buildPool([op("char_4055_bgsnow", "Pozëmka", 6, "SNIPER"), op("char_300_phenxi", "Fiammetta", 6, "SNIPER")], [6]);
        const idx = buildIndex(both);
        for (const typed of ["Pozëmka", "pozemka", "pozyomka", "pozёmka", "pozёмка"]) expect(matchInput(typed, both, idx, none)).toEqual({ kind: "match", ids: ["char_4055_bgsnow"] });
        for (const typed of ["Fiammetta", "fiametta"]) expect(matchInput(typed, both, idx, none)).toEqual({ kind: "match", ids: ["char_300_phenxi"] });
    });
});

describe("buildPool", () => {
    it("leaves out unobtainable operators and tokens", () => {
        const ids = pool.map((o) => o.id);
        expect(ids).not.toContain("char_601_cguard");
        expect(ids).not.toContain("token_10000_silent_healrb");
        expect(pool).toHaveLength(9);
    });

    it("filters by rarity", () => {
        expect(buildPool(ENTRIES, [1]).map((o) => o.name)).toEqual(["Lancet-2"]);
    });
});

describe("matchInput", () => {
    it("matches a name however it is typed", () => {
        expect(matchInput("CHEN THE HOLUNGDAY", pool, index, none)).toEqual({ kind: "match", ids: ["char_1013_chen2"] });
        expect(matchInput("mlynar", pool, index, none)).toEqual({ kind: "match", ids: ["char_4124_mlynar"] });
        expect(matchInput("gallus", pool, index, none)).toEqual({ kind: "match", ids: ["char_4146_gallus"] });
    });

    it("names every operator that shares the name", () => {
        expect(matchInput("amiya", pool, index, none)).toEqual({ kind: "match", ids: ["char_002_amiya", "char_1001_amiya2"] });
    });

    it("holds a name that starts a longer unnamed one", () => {
        expect(matchInput("w", pool, index, none)).toEqual({ kind: "pending", ids: ["char_113_cqbw"] });
        expect(matchInput("chen", pool, index, none)).toEqual({ kind: "pending", ids: ["char_010_chen"] });
        expect(matchInput("chen", pool, index, new Set(["char_1013_chen2"]))).toEqual({ kind: "match", ids: ["char_010_chen"] });
    });

    it("reports a name already given, and nothing for a partial one", () => {
        expect(matchInput("warfarin", pool, index, new Set(["char_171_bldsk"]))).toEqual({ kind: "already", ids: ["char_171_bldsk"] });
        expect(matchInput("warf", pool, index, none)).toEqual({ kind: "none" });
        expect(matchInput("  ", pool, index, none)).toEqual({ kind: "none" });
    });
});

describe("closestName", () => {
    it("finds a near miss", () => {
        expect(closestName("warfrin", pool, none)?.name).toBe("Warfarin");
        expect(closestName("wrafarin", pool, none)?.name).toBe("Warfarin");
        expect(closestName("chen the holungdya", pool, none)?.name).toBe("Ch'en the Holungday");
    });

    it("stays silent on short input, exact names, named operators and far misses", () => {
        expect(closestName("wa", pool, none)).toBeNull();
        expect(closestName("warfarin", pool, none)).toBeNull();
        expect(closestName("warfrin", pool, new Set(["char_171_bldsk"]))).toBeNull();
        expect(closestName("exusiai", pool, none)).toBeNull();
    });
});

describe("editDistance", () => {
    it("counts an adjacent swap as one edit", () => {
        expect(editDistance("abcd", "abdc")).toBe(1);
        expect(editDistance("kitten", "sitting")).toBe(3);
        expect(editDistance("a", "abcdef", 2)).toBe(3);
    });
});

describe("groupPool", () => {
    it("orders classes as the game does and ids within a class", () => {
        const groups = groupPool(pool, "class", "game");
        expect(groups.map((g) => g.key)).toEqual(["PIONEER", "WARRIOR", "SNIPER", "CASTER", "MEDIC"]);
        expect(groups[1].operators.map((o) => o.id)).toEqual(["char_010_chen", "char_1001_amiya2", "char_4124_mlynar"]);
    });

    it("orders rarities high to low and names A-Z on request", () => {
        const groups = groupPool(pool, "rarity", "alpha");
        expect(groups.map((g) => g.key)).toEqual(["6", "5", "1"]);
        expect(groups[0].operators.map((o) => o.name)).toEqual(["Ch'en", "Ch'en the Holungday", "GALLUS²", "Młynar", "W"]);
    });

    it("orders branches by class, then by their oldest operator", () => {
        const branched = buildPool(
            [
                op("char_2_late", "Late", 6, "PIONEER", { subProfessionId: "tactician" }),
                op("char_1_early", "Early", 6, "PIONEER", { subProfessionId: "pioneer" }),
                op("char_3_guard", "Guard", 6, "WARRIOR", { subProfessionId: "fearless" }),
                op("char_4_tact", "Tact", 6, "PIONEER", { subProfessionId: "tactician" }),
                op("char_0_snipe", "Snipe", 6, "SNIPER", { subProfessionId: "fastshot" }),
            ],
            [6],
        );
        const groups = groupPool(branched, "subclass", "game");
        expect(groups.map((g) => g.key)).toEqual(["pioneer", "tactician", "fearless", "fastshot"]);
        expect(groups[1].operators.map((o) => o.id)).toEqual(["char_2_late", "char_4_tact"]);
    });

    it("puts unaffiliated operators last in faction mode", () => {
        expect(groupPool(pool, "faction", "game").map((g) => g.key)).toEqual(["Babel", "Kazimierz", "Lungmen", "Rhodes Island", ""]);
    });
});

describe("formatClock", () => {
    it("formats as HH:MM:SS", () => {
        expect(formatClock(0)).toBe("00:00:00");
        expect(formatClock(1_999)).toBe("00:00:01");
        expect(formatClock(3_725_000)).toBe("01:02:05");
        expect(formatClock(-5)).toBe("00:00:00");
    });
});

describe("parseSave", () => {
    it("round-trips a save", () => {
        const save = { ...emptySave(), guessed: ["char_113_cqbw"], elapsedMs: 4200, gaveUp: true, token: "eyJ2IjoxfQ.abc", tokenServer: "en", postedId: "0f8e6c1a-1111-4222-8333-944455556666" };
        expect(parseSave(JSON.stringify(save))).toEqual(save);
    });

    it("falls back to a fresh save on junk", () => {
        expect(parseSave(null)).toEqual(emptySave());
        expect(parseSave("{not json")).toEqual(emptySave());
        expect(parseSave(JSON.stringify({ v: 2 }))).toEqual(emptySave());
        expect(parseSave("null")).toEqual(emptySave());
    });

    it("keeps a subclass grouping", () => {
        expect(parseSave(JSON.stringify({ ...emptySave(), config: { ...emptySave().config, groupBy: "subclass" } })).config.groupBy).toBe("subclass");
    });

    it("repairs bad fields one by one", () => {
        const parsed = parseSave(JSON.stringify({ v: 1, config: { groupBy: "x", rarities: [7, 6, 6, "5"] }, guessed: ["a", 3, "a"], elapsedMs: -1 }));
        expect(parsed.config.groupBy).toBe("class");
        expect(parsed.config.rarities).toEqual([6]);
        expect(parsed.guessed).toEqual(["a"]);
        expect(parsed.elapsedMs).toBe(0);
    });

    it("marks a run with a hint on as assisted", () => {
        expect(parseSave(JSON.stringify({ v: 1, config: { shadows: true } })).assisted).toBe(true);
    });
});

describe("best times", () => {
    it("keys a pool by its rarities, high to low", () => {
        expect(poolSignature([1, 6, 5, 6])).toBe("651");
    });

    it("keeps only valid entries", () => {
        expect(parseBestTimes(JSON.stringify({ "654321": 1000, "6": -1, x: 5, "65": "9" }))).toEqual({ "654321": 1000 });
        expect(parseBestTimes("[]")).toEqual({});
    });
});

describe("markPosted", () => {
    it("records the id on the run the post came from", () => {
        const save = { ...emptySave(), token: "tok-a" };
        expect(markPosted(save, "tok-a", "run-1").postedId).toBe("run-1");
    });

    it("leaves a newer run alone when an older post resolves after a reset", () => {
        const fresh = { ...emptySave(), token: null };
        expect(markPosted(fresh, "tok-a", "run-1")).toBe(fresh);
        const next = { ...emptySave(), token: "tok-b" };
        expect(markPosted(next, "tok-a", "run-1").postedId).toBeNull();
    });
});

describe("canRetryPost", () => {
    it("retries what can heal: network, timeouts, 5xx, 429", () => {
        expect(canRetryPost({ kind: "unreachable", status: null })).toBe(true);
        expect(canRetryPost({ kind: "timeout", status: null })).toBe(true);
        expect(canRetryPost({ kind: "http", status: 500 })).toBe(true);
        expect(canRetryPost({ kind: "http", status: 429 })).toBe(true);
    });

    it("never retries a refusal that would repeat", () => {
        expect(canRetryPost({ kind: "http", status: 400 })).toBe(false);
        expect(canRetryPost({ kind: "http", status: 401 })).toBe(false);
        expect(canRetryPost({ kind: "http", status: 409 })).toBe(false);
    });
});
