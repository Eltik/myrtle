import { afterEach, describe, expect, it } from "vitest";
import { gameTextFromManifest } from "#/lib/i18n/catalog";
import type { I18nManifest } from "#/types/generated/I18nManifest";
import { ambientGameTextLang, encodeGameTextLang, gamedataKey, gamedataPath, gameTextLangFor, isGameTextPath, parseGameTextLang, withQueryParam } from "./gamedata";

const FR_EN = { lang: "fr", server: "en" } as const;

describe("gameTextLangFor", () => {
    const fr = { code: "fr", gamedata_server: "en", game_text: true };

    it("applies to a locale with game text on its own server", () => {
        expect(gameTextLangFor(fr, "en", "en")).toEqual(FR_EN);
    });

    it("does not apply when the visitor reads another server", () => {
        expect(gameTextLangFor(fr, "en", "jp")).toBeNull();
    });

    it("does not apply without game text, to the source, or to an unknown server", () => {
        expect(gameTextLangFor({ ...fr, game_text: false }, "en", "en")).toBeNull();
        expect(gameTextLangFor({ code: "fr", gamedata_server: "en" }, "en", "en")).toBeNull();
        expect(gameTextLangFor({ code: "en", gamedata_server: "en", game_text: true }, "en", "en")).toBeNull();
        expect(gameTextLangFor({ ...fr, gamedata_server: "xx" }, "en", "xx")).toBeNull();
        expect(gameTextLangFor(undefined, "en", "en")).toBeNull();
    });

    it("treats en as the source when the manifest names none", () => {
        expect(gameTextLangFor({ code: "en", gamedata_server: "en", game_text: true }, undefined, "en")).toBeNull();
    });
});

describe("gameTextFromManifest", () => {
    const manifest = (overrides: Partial<I18nManifest> = {}): I18nManifest => ({
        default_locale: "en",
        gamedata_servers: ["en", "jp"],
        locales: [
            { code: "en", native_name: "English", english_name: "English", gamedata_server: "en", namespaces: {}, translated: 0, total: 0, game_text: false },
            { code: "fr", native_name: "Français", english_name: "French", gamedata_server: "en", namespaces: {}, translated: 10, total: 20, game_text: true },
            { code: "ja", native_name: "日本語", english_name: "Japanese", gamedata_server: "jp", namespaces: {}, translated: 10, total: 20, game_text: false },
        ],
        ...overrides,
    });

    it("follows the locale's row", () => {
        expect(gameTextFromManifest(manifest(), "fr", "en")).toEqual(FR_EN);
        expect(gameTextFromManifest(manifest(), "ja", "en")).toBeNull();
    });

    it("drops lang when the visitor picked another loaded server", () => {
        expect(gameTextFromManifest(manifest(), "fr", "en", "jp")).toBeNull();
        expect(gameTextFromManifest(manifest(), "fr", "en", "en")).toEqual(FR_EN);
    });

    it("drops lang when the locale's server is not loaded", () => {
        expect(gameTextFromManifest(manifest({ gamedata_servers: ["jp"] }), "fr", "en")).toBeNull();
    });

    it("renders an unserved locale as the fallback, which has none", () => {
        expect(gameTextFromManifest(manifest(), "de", "en")).toBeNull();
        expect(gameTextFromManifest(null, "fr", "en")).toBeNull();
    });
});

describe("isGameTextPath", () => {
    it("matches the translated endpoints", () => {
        for (const path of [
            "/static/operators",
            "/static/skills",
            "/static/modules",
            "/static/materials",
            "/static/stages",
            "/static/zones",
            "/static/enemies",
            "/static/handbook",
            "/static/voices",
            "/operators/index",
            "/operators/roster",
            "/operators/char_002_amiya",
            "/voices/char_002_amiya",
            "/enemies/enemy_1007_slime",
            "/stages/main_00-01/detail",
        ]) {
            expect(isGameTextPath(path), path).toBe(true);
        }
    });

    it("leaves everything else alone", () => {
        for (const path of ["/static/ranges", "/operators/recruitment", "/operators/ownership", "/operators/cn-changes", "/operators/char_002_amiya/build-stats", "/enemies/enemy_1007_slime/stages", "/stages/main_00-01", "/skins/index", "/enemy-icon/enemy_1007_slime", "/story/index"]) {
            expect(isGameTextPath(path), path).toBe(false);
        }
    });

    it("ignores a query string or fragment", () => {
        expect(isGameTextPath("/static/stages?x=1")).toBe(true);
        expect(isGameTextPath("/operators/index#top")).toBe(true);
    });
});

describe("withQueryParam", () => {
    it("starts, extends or completes a query string", () => {
        expect(withQueryParam("/static/stages", "lang", "fr")).toBe("/static/stages?lang=fr");
        expect(withQueryParam("/static/stages?x=1", "lang", "fr")).toBe("/static/stages?x=1&lang=fr");
        expect(withQueryParam("/static/stages?", "lang", "fr")).toBe("/static/stages?lang=fr");
        expect(withQueryParam("/static/stages?x=1&", "lang", "fr")).toBe("/static/stages?x=1&lang=fr");
    });

    it("keeps a fragment last and encodes the value", () => {
        expect(withQueryParam("/a?x=1#frag", "lang", "zh-Hans")).toBe("/a?x=1&lang=zh-Hans#frag");
        expect(withQueryParam("/a", "lang", "a&b")).toBe("/a?lang=a%26b");
    });
});

describe("gamedataPath with game text", () => {
    it("adds lang on the translated endpoints of that server only", () => {
        expect(gamedataPath("en", "/static/stages", FR_EN)).toBe("/static/stages?lang=fr");
        expect(gamedataPath("en", "/operators/char_002_amiya", FR_EN)).toBe("/operators/char_002_amiya?lang=fr");
        expect(gamedataPath("cn", "/operators/char_002_amiya", FR_EN)).toBe("/cn/operators/char_002_amiya");
        expect(gamedataPath("en", "/static/ranges", FR_EN)).toBe("/static/ranges");
    });

    it("prefixes the server and keeps an existing query", () => {
        const jp = { lang: "pt-BR", server: "jp" } as const;
        expect(gamedataPath("jp", "/static/stages?full=1", jp)).toBe("/jp/static/stages?full=1&lang=pt-BR");
    });

    it("is unchanged without game text", () => {
        expect(gamedataPath("en", "/static/stages", null)).toBe("/static/stages");
        expect(gamedataPath("jp", "/operators/index", null)).toBe("/jp/operators/index");
    });
});

describe("gamedataKey with game text", () => {
    it("adds a lang segment for that server only", () => {
        expect(gamedataKey("en", FR_EN)).toEqual(["lang:fr"]);
        expect(gamedataKey("cn", FR_EN)).toEqual(["cn"]);
        expect(gamedataKey("en", null)).toEqual([]);
        expect(gamedataKey("jp", { lang: "pt-BR", server: "jp" })).toEqual(["jp", "lang:pt-BR"]);
    });
});

describe("game text encoding", () => {
    it("round-trips", () => {
        expect(parseGameTextLang(encodeGameTextLang(FR_EN))).toEqual(FR_EN);
        expect(parseGameTextLang("jp:zh-Hans")).toEqual({ server: "jp", lang: "zh-Hans" });
    });

    it("refuses anything else", () => {
        for (const raw of [null, undefined, "", "fr", "en:", ":fr", "xx:fr", "en:fr;x", "en:FR", "en:fr-", "en:../x"]) {
            expect(parseGameTextLang(raw), String(raw)).toBeNull();
        }
    });
});

describe("ambientGameTextLang in the browser", () => {
    afterEach(() => {
        delete document.documentElement.dataset.gameText;
    });

    it("reads the server-rendered attribute", () => {
        expect(ambientGameTextLang()).toBeNull();
        document.documentElement.dataset.gameText = "en:fr";
        expect(ambientGameTextLang()).toEqual(FR_EN);
        expect(gamedataPath("en", "/static/zones")).toBe("/static/zones?lang=fr");
        expect(gamedataKey("en")).toEqual(["lang:fr"]);
    });
});
