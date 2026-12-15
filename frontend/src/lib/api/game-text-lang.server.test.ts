// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { I18nManifest } from "#/types/generated/I18nManifest";
import { ambientGameTextLang, gamedataPath } from "./gamedata";

const cookies = new Map<string, string>();
vi.mock("@tanstack/react-start/server", () => ({ getCookie: (name: string) => cookies.get(name) }));

const manifest: I18nManifest = {
    default_locale: "en",
    gamedata_servers: ["en", "jp"],
    locales: [
        { code: "en", native_name: "English", english_name: "English", gamedata_server: "en", namespaces: {}, translated: 0, total: 0, game_text: false },
        { code: "fr", native_name: "Français", english_name: "French", gamedata_server: "en", namespaces: {}, translated: 10, total: 20, game_text: true },
        { code: "de", native_name: "Deutsch", english_name: "German", gamedata_server: "en", namespaces: {}, translated: 10, total: 20, game_text: false },
    ],
};
vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(manifest))),
);

const { requestGameText, runWithGameText } = await import("./game-text-lang.server");

const page = (path: string) => new Request(`https://myrtle.test${path}`);
const serverFn = (header?: string) => new Request("https://myrtle.test/_serverFn/abc", header ? { headers: { "x-myrtle-game-text": header } } : {});

beforeEach(() => cookies.clear());

describe("requestGameText for a page", () => {
    it("reads the path locale", async () => {
        expect(await requestGameText(page("/fr/stages"), "router")).toEqual({ lang: "fr", server: "en" });
        expect(await requestGameText(page("/de/stages"), "router")).toBeNull();
        expect(await requestGameText(page("/stages"), "router")).toBeNull();
    });

    it("falls back to the remembered locale, and honours the server pick", async () => {
        cookies.set("locale", "fr");
        expect(await requestGameText(page("/stages"), "router")).toEqual({ lang: "fr", server: "en" });
        cookies.set("gamedata_server", "jp");
        expect(await requestGameText(page("/fr/stages"), "router")).toBeNull();
    });

    it("never applies to API routes, whose responses are shared", async () => {
        cookies.set("locale", "fr");
        expect(await requestGameText(page("/api/og/operator/char_002_amiya"), "router")).toBeNull();
        expect(await requestGameText(page("/fr/api/og/operator/char_002_amiya"), "router")).toBeNull();
    });
});

describe("requestGameText for a server function", () => {
    it("keeps a header the manifest agrees with", async () => {
        expect(await requestGameText(serverFn("en:fr"), "serverFn")).toEqual({ lang: "fr", server: "en" });
    });

    it("drops a header for a locale without game text, the wrong server, or junk", async () => {
        for (const header of ["en:de", "jp:fr", "en:en", "en:xx", "nonsense", undefined]) {
            expect(await requestGameText(serverFn(header), "serverFn"), String(header)).toBeNull();
        }
    });

    it("ignores the page cookies", async () => {
        cookies.set("locale", "fr");
        expect(await requestGameText(serverFn(), "serverFn")).toBeNull();
    });
});

describe("runWithGameText", () => {
    it("scopes the value to one request, across awaits, without leaking between them", async () => {
        const read = async (delay: number) => {
            await new Promise((r) => setTimeout(r, delay));
            return gamedataPath("en", "/static/stages");
        };
        const [fr, en] = await Promise.all([runWithGameText({ lang: "fr", server: "en" }, () => read(10)), runWithGameText(null, () => read(1))]);
        expect(fr).toBe("/static/stages?lang=fr");
        expect(en).toBe("/static/stages");
        expect(ambientGameTextLang()).toBeNull();
    });
});
