import { describe, expect, it } from "vitest";
import { gameTextExportFileName, gameTextImportWrites, parseGameTextFile, serializeGameTextExport } from "./gameTextBulk";

describe("serializeGameTextExport", () => {
    it("writes the English beside an empty translation for strings still to do", () => {
        const text = serializeGameTextExport({
            locale: "fr",
            entries: { aaaa: { source: "Amiya", value: "Amiya" }, bbbb: { source: 'ATK +{atk:0%} "now"', value: null } },
        });
        expect(JSON.parse(text)).toEqual({ aaaa: { english: "Amiya", translation: "Amiya" }, bbbb: { english: 'ATK +{atk:0%} "now"', translation: "" } });
        expect(text.endsWith("\n")).toBe(true);
    });

    it("reads back what it writes", () => {
        const text = serializeGameTextExport({ locale: "fr", entries: { aaaa: { source: "Collapse", value: "Effondrement" }, bbbb: { source: "Rock", value: null } } });
        expect(parseGameTextFile(text)).toEqual({ ok: true, entries: { aaaa: "Effondrement" }, count: 1, blank: 1 });
    });
});

describe("parseGameTextFile", () => {
    it("accepts a flat file of translations and a leading byte-order mark", () => {
        expect(parseGameTextFile('﻿{"aaaa": "Écroulement"}')).toEqual({ ok: true, entries: { aaaa: "Écroulement" }, count: 1, blank: 0 });
    });

    it("counts blank and missing translations instead of refusing them", () => {
        expect(parseGameTextFile('{"a": {"english": "x", "translation": "  "}, "b": {"english": "y"}, "c": "ok"}')).toEqual({ ok: true, entries: { c: "ok" }, count: 1, blank: 2 });
    });

    it("keeps line breaks and tokens exactly", () => {
        const parsed = parseGameTextFile(JSON.stringify({ a: { english: "x", translation: "ATQ <@ba.vup>+{atk:0%}</>\nligne 2" } }));
        expect(parsed.ok && parsed.entries.a).toBe("ATQ <@ba.vup>+{atk:0%}</>\nligne 2");
    });

    it("names the entry whose translation is not text", () => {
        expect(parseGameTextFile('{"good": "a", "bad": {"translation": 3}}')).toEqual({ ok: false, error: "value", key: "bad" });
        expect(parseGameTextFile('{"bad": ["a"]}')).toEqual({ ok: false, error: "value", key: "bad" });
    });

    it("refuses broken JSON, a file that is not an object, and an empty object", () => {
        expect(parseGameTextFile("{")).toEqual({ ok: false, error: "json" });
        expect(parseGameTextFile('["a"]')).toEqual({ ok: false, error: "shape" });
        expect(parseGameTextFile("{}")).toEqual({ ok: false, error: "empty" });
    });
});

describe("gameTextExportFileName", () => {
    it("names the language, the scope and the day", () => {
        const day = new Date("2026-12-15T10:00:00Z");
        expect(gameTextExportFileName("fr", "todo", day)).toBe("myrtle-fr-game-missing-2026-12-15.json");
        expect(gameTextExportFileName("de", "all", day)).toBe("myrtle-de-game-all-2026-12-15.json");
    });
});

describe("gameTextImportWrites", () => {
    it("counts new and replaced translations", () => {
        expect(gameTextImportWrites({ added: 3, updated: 2 })).toBe(5);
    });
});
