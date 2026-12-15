import { describe, expect, it } from "vitest";
import { formatMessage } from "#/lib/i18n/format";
import { checkGameText, flattenGamePages, gameTextPreviewHtml, gameTextStats, gameTextStatus, gameTextTokens, resolveGameFilter, tokenChips } from "./gameText";
import { messages } from "./Translations.messages";

const SKILL = "Increases ATK by <@ba.vup>{atk:0%}</> and attack speed by <@ba.vup>{attack_speed}</>; costs {-cost} SP";

describe("gameTextTokens", () => {
    it("finds template values, game tags and Unity tags", () => {
        expect(gameTextTokens(SKILL)).toEqual(["<@ba.vup>", "{atk:0%}", "</>", "<@ba.vup>", "{attack_speed}", "</>", "{-cost}"]);
        expect(gameTextTokens("<$ba.stun>Stun</> <i>quiet</i> <b>bold</b> <color=#fff>white</color> <size=20>big</size>")).toEqual(["<$ba.stun>", "</>", "<i>", "</i>", "<b>", "</b>", "<color=#fff>", "</color>", "<size=20>", "</size>"]);
    });

    it("leaves angle-bracketed prose alone", () => {
        expect(gameTextTokens("Deploy a <Roadblock> when HP < 50% and > 10%")).toEqual([]);
        expect(gameTextTokens("<@lv.item><Roadblock></>")).toEqual(["<@lv.item>", "</>"]);
    });

    it("matches the backend's edges: no tag across a space, an unclosed brace is text", () => {
        expect(gameTextTokens("<@ba vup>x</> {open <b >")).toEqual(["</>"]);
        expect(gameTextTokens("<Road{x}>")).toEqual(["{x}"]);
        expect(gameTextTokens("<color>a</color> <COLOR=#fff>")).toEqual(["<color>", "</color>", "<COLOR=#fff>"]);
        expect(gameTextTokens("{a{b}")).toEqual(["{a{b}"]);
    });

    it("reads exactly what the renderer reads as markup, case-blind", () => {
        expect(gameTextTokens("<u>a</u> <U>b</U> A<break>B <BREAK> <I>c</I>")).toEqual(["<u>", "</u>", "<U>", "</U>", "<break>", "<BREAK>", "<I>", "</I>"]);
        expect(gameTextTokens("<color #f00>a</color> <size 20>b</size> <COLOR=#F00>")).toEqual(["<color #f00>", "</color>", "<size 20>", "</size>", "<COLOR=#F00>"]);
        expect(gameTextTokens("<@ba.>x <@>y <$a.b c> <breaks> <colour=#f00> </break> <b >")).toEqual([]);
    });

    it("reads the deep tag names the tables ship", () => {
        expect(gameTextTokens("<@ba.dt.element>x</> <@tutor>y</> <@act.timeLimit>z</>")).toEqual(["<@ba.dt.element>", "</>", "<@tutor>", "</>", "<@act.timeLimit>", "</>"]);
    });
});

describe("checkGameText", () => {
    it("accepts the same tokens in another order, with free line breaks", () => {
        const fr = "Coûte {-cost} PS ;\naugmente la vitesse d'attaque de <@ba.vup>{attack_speed}</>\net l'ATQ de <@ba.vup>{atk:0%}</>";
        expect(checkGameText(SKILL, fr)).toEqual([]);
    });

    it("accepts a string with no tokens", () => {
        expect(checkGameText("Amiya", "Amiya")).toEqual([]);
    });

    it("names a dropped template value", () => {
        expect(checkGameText(SKILL, "ATQ <@ba.vup>+</> et vitesse <@ba.vup>{attack_speed}</>, {-cost} PS")).toEqual([{ field: "value", message: "missing token(s): {atk:0%}", kind: "missing", tokens: ["{atk:0%}"] }]);
    });

    it("counts a dropped closer even when another copy is kept", () => {
        expect(checkGameText(SKILL, "ATQ <@ba.vup>{atk:0%}</> et vitesse <@ba.vup>{attack_speed}, {-cost} PS")).toEqual([{ field: "value", message: "missing token(s): </>", kind: "missing", tokens: ["</>"] }]);
        expect(checkGameText("<@a>x</> <@b>y</> <@c>z</>", "<@a>x <@b>y <@c>z</>")).toEqual([{ field: "value", message: "missing token(s): </>, </>", kind: "missing", tokens: ["</>", "</>"] }]);
    });

    it("refuses an invented tag or value", () => {
        expect(checkGameText("Deals <@ba.kw>Arts damage</>", "Inflige des <@ba.kw>dégâts</> <@ba.vup>magiques</>")).toEqual([{ field: "value", message: "token(s) not in the English text: <@ba.vup>, </>", kind: "unknown", tokens: ["<@ba.vup>", "</>"] }]);
        expect(checkGameText("Restores {hp}", "Rend {hp} et {atk}")).toEqual([{ field: "value", message: "token(s) not in the English text: {atk}", kind: "unknown", tokens: ["{atk}"] }]);
    });

    it("reports missing and unexpected together, missing first", () => {
        expect(checkGameText("<@ba.vup>{atk}</>", "<@ba.vdown>{atk}</>")).toEqual([
            { field: "value", message: "missing token(s): <@ba.vup>", kind: "missing", tokens: ["<@ba.vup>"] },
            { field: "value", message: "token(s) not in the English text: <@ba.vdown>", kind: "unknown", tokens: ["<@ba.vdown>"] },
        ]);
    });

    it("pairs Unity colour tags exactly", () => {
        const en = "<color=#fff>White</color> text";
        expect(checkGameText(en, "Texte <color=#fff>blanc</color>")).toEqual([]);
        expect(checkGameText(en, "Texte <color=#fff>blanc")).toEqual([{ field: "value", message: "missing token(s): </color>", kind: "missing", tokens: ["</color>"] }]);
        expect(checkGameText(en, "Texte <color=#ffffff>blanc</color>")).toEqual([
            { field: "value", message: "missing token(s): <color=#fff>", kind: "missing", tokens: ["<color=#fff>"] },
            { field: "value", message: "token(s) not in the English text: <color=#ffffff>", kind: "unknown", tokens: ["<color=#ffffff>"] },
        ]);
    });

    it("refuses an empty or blank translation before anything else", () => {
        expect(checkGameText(SKILL, "")).toMatchObject([{ field: "value", message: "the translation is empty", kind: "empty", tokens: [] }]);
        expect(checkGameText("Amiya", "  \n\t ")).toMatchObject([{ field: "value", message: "the translation is empty", kind: "empty", tokens: [] }]);
        expect(checkGameText("Amiya", "\uFEFF\u200B\u200C\u200D\u2060\u0085\u00A0\u3000")).toMatchObject([{ kind: "empty" }]);
        expect(checkGameText("Amiya", "\u200Bx")).toEqual([]);
    });

    it("compares Unity tags case-blind and reports each as written, style names exactly", () => {
        expect(checkGameText("<color=#f00>Red</color>", "<COLOR=#F00>Rouge</Color>")).toEqual([]);
        expect(checkGameText("<@ba.vup>x</>", "<@BA.VUP>x</>")).toEqual([
            { field: "value", message: "missing token(s): <@ba.vup>", kind: "missing", tokens: ["<@ba.vup>"] },
            { field: "value", message: "token(s) not in the English text: <@BA.VUP>", kind: "unknown", tokens: ["<@BA.VUP>"] },
        ]);
    });

    // The same cases, word for word, as `tokens_match_the_renderer_and_the_frontend` in backend/crates/app/tests/i18n_game_text.rs
    it.each([
        ["A<break>B", "AB", ["missing token(s): <break>"]],
        ["Hit", "<COLOR=#f00>Frappe</color>", ["token(s) not in the English text: <COLOR=#f00>, </color>"]],
        ["<u>Note</u>", "Note", ["missing token(s): <u>, </u>"]],
        ["<size 20>Big</size>", "<SIZE 20>Grand</SIZE>", []],
        ["<color #fff>a</color>", "<color=#fff>a</color>", ["missing token(s): <color #fff>", "token(s) not in the English text: <color=#fff>"]],
        ["Deploy <Roadblock>", "Déployer <Barrage>", []],
        ["x", "\uFEFF \u200B", ["the translation is empty"]],
    ])("%s -> %s", (source, value, messages) => {
        expect(checkGameText(source, value).map((issue) => issue.message)).toEqual(messages);
    });
});

describe("tokenChips", () => {
    it("shows each English token once, with what the draft keeps", () => {
        expect(tokenChips(SKILL, "<@ba.vup>{atk:0%}</>")).toEqual([
            { token: "<@ba.vup>", want: 2, have: 1 },
            { token: "{atk:0%}", want: 1, have: 1 },
            { token: "</>", want: 2, have: 1 },
            { token: "{attack_speed}", want: 1, have: 0 },
            { token: "{-cost}", want: 1, have: 0 },
        ]);
        expect(tokenChips("Amiya", "x")).toEqual([]);
        expect(tokenChips("<b>a</b> <B>b</B>", "<b>x</B>")).toEqual([
            { token: "<b>", want: 2, have: 1 },
            { token: "</b>", want: 2, have: 1 },
        ]);
    });
});

describe("gameTextPreviewHtml", () => {
    it("colours game tags and keeps values visible", () => {
        const html = gameTextPreviewHtml("ATK <@ba.vup>+{atk:0%}</>");
        expect(html).toContain('<span style="color:');
        expect(html).toContain(">{atk:0%}</span>");
        expect(html).not.toContain("<@ba.vup>");
    });

    it("escapes prose and breaks lines, real and written", () => {
        expect(gameTextPreviewHtml("a <Roadblock> & b\nc\\nd")).toBe("a &lt;Roadblock&gt; &amp; b<br/>c<br/>d");
    });

    it("keeps Unity emphasis", () => {
        expect(gameTextPreviewHtml("<i>quiet</i>")).toBe("<i>quiet</i>");
    });
});

describe("gameTextStats / gameTextStatus", () => {
    it("counts what is left and floors the share", () => {
        expect(gameTextStats({ total: 3000, translated: 1001, unused: 4 })).toEqual({ total: 3000, done: 1001, todo: 1999, unused: 4, pct: 33.3 });
        expect(gameTextStats(undefined)).toEqual({ total: 0, done: 0, todo: 0, unused: 0, pct: 0 });
        expect(gameTextStats({ total: 0, translated: 0, unused: 0 }).pct).toBe(100);
    });

    it("never counts more done than exist", () => {
        expect(gameTextStats({ total: 10, translated: 12, unused: 0 })).toMatchObject({ done: 10, todo: 0, pct: 100 });
    });

    it("reads a string as translated once it has a value", () => {
        expect(gameTextStatus({ value: null })).toBe("untranslated");
        expect(gameTextStatus({ value: "Amiya" })).toBe("translated");
    });
});

describe("resolveGameFilter", () => {
    it("keeps the three game filters and defaults like the interface list", () => {
        expect(resolveGameFilter("translated", true)).toBe("translated");
        expect(resolveGameFilter("all", true)).toBe("all");
        expect(resolveGameFilter(undefined, true)).toBe("todo");
        expect(resolveGameFilter(undefined, false)).toBe("all");
        expect(resolveGameFilter("stale", true)).toBe("todo");
        expect(resolveGameFilter("untranslated", false)).toBe("all");
    });
});

describe("flattenGamePages", () => {
    it("drops a string repeated at a page seam", () => {
        const page = (...hashes: string[]) => ({ entries: hashes.map((source_hash) => ({ source_hash })) });
        expect(flattenGamePages([page("a", "b"), page("b", "c")]).map((e) => e.source_hash)).toEqual(["a", "b", "c"]);
    });
});

describe("the editor's wording of an issue", () => {
    it("reads, in English, exactly as the backend's message", () => {
        const cases = [checkGameText("x", " "), checkGameText("<@ba.vup>{atk}</>", "<@ba.vdown>{atk}</> {hp}")].flat();
        expect(cases.map((issue) => issue.kind)).toEqual(["empty", "missing", "unknown"]);
        for (const issue of cases) {
            const key = issue.kind === "empty" ? "translations.game.issue.empty" : issue.kind === "missing" ? "translations.game.issue.missing" : "translations.game.issue.unknown";
            expect(formatMessage(messages[key].text, "en", { tokens: issue.tokens.join(", ") })).toBe(issue.message);
        }
    });
});
