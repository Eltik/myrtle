import { describe, expect, it } from "vitest";
import { isOperatorToken, isProfileId, linkSearch, operatorSearchValue, PROFILE_SECTIONS, parseProfilePath, profileLinkSearch, resolveProfileHash, resolveRosterOperator, resolveSection, rosterOperatorPath } from "./deep-link";

const ROSTER = ["char_002_amiya", "char_235_jesica", "char_1034_jesca2", "char_1001_amiya2", "char_4034_1034"];

describe("parseProfilePath", () => {
    it("reads a tab", () => {
        expect(parseProfilePath("roster")).toEqual({ tab: "roster" });
        expect(parseProfilePath("stats/")).toEqual({ tab: "stats" });
        expect(parseProfilePath("Pulls")).toEqual({ tab: "pulls" });
    });

    it("reads an operator under the roster tab only", () => {
        expect(parseProfilePath("roster/1034")).toEqual({ tab: "roster", op: "1034" });
        expect(parseProfilePath("roster/char_1034_jesca2")).toEqual({ tab: "roster", op: "char_1034_jesca2" });
        expect(parseProfilePath("stats/1034")).toBeNull();
    });

    it("refuses what is not a link", () => {
        expect(parseProfilePath("")).toBeNull();
        expect(parseProfilePath("nope")).toBeNull();
        expect(parseProfilePath("roster/1034/extra")).toBeNull();
        expect(parseProfilePath("roster/<script>")).toBeNull();
    });
});

describe("profileLinkSearch", () => {
    it("sends an operator number as a number, so the address reads op=1034 and not op=%221034%22", () => {
        expect(profileLinkSearch({ tab: "roster", op: "1034" })).toEqual({ tab: "roster", op: 1034 });
    });

    it("leaves ids, codenames and bare tabs alone", () => {
        expect(profileLinkSearch({ tab: "roster", op: "char_1034_jesca2" })).toEqual({ tab: "roster", op: "char_1034_jesca2" });
        expect(profileLinkSearch({ tab: "stats" })).toEqual({ tab: "stats" });
    });
});

describe("linkSearch", () => {
    it("opens the Roster tab for an operator named without a tab", () => {
        expect(linkSearch(undefined, 1034)).toEqual({ tab: "roster", op: 1034 });
        expect(linkSearch("roster", "jesca2")).toEqual({ tab: "roster", op: "jesca2" });
    });

    it("drops an operator named beside another tab", () => {
        expect(linkSearch("stats", 1034)).toEqual({ tab: "stats" });
    });

    it("leaves a bare profile and a bare tab as they are", () => {
        expect(linkSearch(undefined, undefined)).toEqual({});
        expect(linkSearch("pulls", undefined)).toEqual({ tab: "pulls" });
    });
});

describe("isProfileId", () => {
    it("accepts a uid and refuses the sibling pages", () => {
        expect(isProfileId("93881052")).toBe(true);
        expect(isProfileId("00980819")).toBe(true);
        expect(isProfileId("leaderboard")).toBe(false);
        expect(isProfileId("search")).toBe(false);
        expect(isProfileId("")).toBe(false);
    });
});

describe("operatorSearchValue", () => {
    it("keeps a number a number, whichever way the address spelled it", () => {
        expect(operatorSearchValue(1034)).toBe(1034);
        expect(operatorSearchValue("1034")).toBe(1034);
        expect(operatorSearchValue("002")).toBe(2);
    });

    it("keeps ids and codenames as text, and drops the rest", () => {
        expect(operatorSearchValue("char_1034_jesca2")).toBe("char_1034_jesca2");
        expect(operatorSearchValue("a b")).toBeUndefined();
        expect(operatorSearchValue(-1)).toBeUndefined();
        expect(operatorSearchValue(1.5)).toBeUndefined();
        expect(operatorSearchValue(undefined)).toBeUndefined();
        expect(operatorSearchValue({})).toBeUndefined();
    });
});

describe("resolveProfileHash", () => {
    it("opens the tab a hash names", () => {
        expect(resolveProfileHash("#roster")).toEqual({ tab: "roster", section: null });
        expect(resolveProfileHash("score")).toEqual({ tab: "score", section: null });
    });

    it("opens the tab a section is on", () => {
        expect(resolveProfileHash("#mod")).toEqual({ tab: "stats", section: "modules" });
        expect(resolveProfileHash("#Mastery")).toEqual({ tab: "stats", section: "mastery" });
    });

    it("ignores any other hash", () => {
        expect(resolveProfileHash("")).toBeNull();
        expect(resolveProfileHash("#")).toBeNull();
        expect(resolveProfileHash("#constructor")).toBeNull();
        expect(resolveProfileHash("#toString")).toBeNull();
    });
});

describe("resolveSection", () => {
    it("resolves every section id to itself", () => {
        for (const id of Object.keys(PROFILE_SECTIONS)) expect(resolveSection(`#${id}`)).toBe(id);
    });

    it("resolves aliases", () => {
        expect(resolveSection("skins")).toBe("modules");
        expect(resolveSection("#sign-in")).toBe("signin");
    });
});

describe("resolveRosterOperator", () => {
    it("matches a full id, ignoring case", () => {
        expect(resolveRosterOperator("CHAR_1034_JESCA2", ROSTER)).toBe("char_1034_jesca2");
    });

    it("matches the id's number", () => {
        expect(resolveRosterOperator("1034", ROSTER)).toBe("char_1034_jesca2");
        expect(resolveRosterOperator("235", ROSTER)).toBe("char_235_jesica");
        expect(resolveRosterOperator("2", ROSTER)).toBe("char_002_amiya");
        expect(resolveRosterOperator("002", ROSTER)).toBe("char_002_amiya");
    });

    it("prefers the number over a codename made of the same digits", () => {
        expect(resolveRosterOperator("1034", ["char_4034_1034", "char_1034_jesca2"])).toBe("char_1034_jesca2");
        expect(resolveRosterOperator("1034", ["char_4034_1034"])).toBe("char_4034_1034");
    });

    it("matches the codename", () => {
        expect(resolveRosterOperator("jesca2", ROSTER)).toBe("char_1034_jesca2");
        expect(resolveRosterOperator("amiya", ROSTER)).toBe("char_002_amiya");
    });

    it("returns null for an operator not on the roster, or no token", () => {
        expect(resolveRosterOperator("9999", ROSTER)).toBeNull();
        expect(resolveRosterOperator("10", ROSTER)).toBeNull();
        expect(resolveRosterOperator(null, ROSTER)).toBeNull();
        expect(resolveRosterOperator("", ROSTER)).toBeNull();
        expect(resolveRosterOperator("1034", [])).toBeNull();
    });
});

describe("rosterOperatorPath", () => {
    /** The operator a reader of `path` lands on, through the route's own parsing. */
    const follow = (path: string, roster: readonly string[]) => {
        const target = parseProfilePath(path.replace(/^\/user\/\d+\//, ""));
        const op = target ? profileLinkSearch(target).op : undefined;
        return op === undefined ? null : resolveRosterOperator(String(op), roster);
    };

    it("names the operator by number", () => {
        expect(rosterOperatorPath("70000001", "char_1034_jesca2", ROSTER)).toBe("/user/70000001/roster/1034");
        expect(rosterOperatorPath("70000001", "char_002_amiya", ROSTER)).toBe("/user/70000001/roster/2");
    });

    it("falls back to the full id when the number leads elsewhere", () => {
        const twins = ["char_1034_jesca2", "char_1034_other"];
        expect(rosterOperatorPath("1", "char_1034_jesca2", twins)).toBe("/user/1/roster/1034");
        expect(rosterOperatorPath("1", "char_1034_other", twins)).toBe("/user/1/roster/char_1034_other");
        expect(rosterOperatorPath("1", "token_10000_silent_healrb", ["token_10000_silent_healrb"])).toBe("/user/1/roster/token_10000_silent_healrb");
    });

    it("stops at the Roster tab when no token leads back", () => {
        expect(rosterOperatorPath("1", "char_1034_jesca2", [])).toBe("/user/1/roster");
        expect(rosterOperatorPath("1", "char-1034", ["char-1034"])).toBe("/user/1/roster");
    });

    it("leads every operator on a roster back to itself", () => {
        const roster = [...ROSTER, "char_1034_other", "char_2_two", "token_10000_silent_healrb"];
        for (const id of roster) expect(follow(rosterOperatorPath("70000001", id, roster), roster)).toBe(id);
    });
});

describe("isOperatorToken", () => {
    it("accepts ids, numbers and codenames, and nothing with markup or a path", () => {
        expect(isOperatorToken("char_1034_jesca2")).toBe(true);
        expect(isOperatorToken("1034")).toBe(true);
        expect(isOperatorToken("a/b")).toBe(false);
        expect(isOperatorToken("")).toBe(false);
        expect(isOperatorToken(1034)).toBe(false);
        expect(isOperatorToken("x".repeat(65))).toBe(false);
    });
});
