import { describe, expect, it } from "vitest";
import { exportFileName, importWrites, parseImportFile, serializeExport } from "./bulk";

describe("parseImportFile", () => {
    it("reads the flat file the export writes", () => {
        expect(parseImportFile('{"roster.title": "Kader", "roster.count": "{count} Operatoren"}')).toEqual({ ok: true, sourceHashes: {}, count: 2, entries: { "roster.title": "Kader", "roster.count": "{count} Operatoren" } });
    });

    it("joins nested objects on dots, mixed with flat keys", () => {
        expect(parseImportFile('{"roster": {"title": "Kader", "filter": {"all": "Alle"}}, "nav.home": "Start"}')).toEqual({ ok: true, sourceHashes: {}, count: 3, entries: { "roster.title": "Kader", "roster.filter.all": "Alle", "nav.home": "Start" } });
    });

    it("round-trips an export, hashes included, and writes the hash block last", () => {
        const file = { entries: { "a.b": "x", "a.c": "{n} y" }, source_hashes: { "a.b": "0011aabb", "a.c": "ccdd2233" } };
        const text = serializeExport(file);
        expect(text.indexOf('"@source"')).toBeGreaterThan(text.indexOf('"a.c"'));
        expect(parseImportFile(text)).toEqual({ ok: true, count: 2, entries: file.entries, sourceHashes: file.source_hashes });
    });

    it("reads @source apart and ignores a malformed one", () => {
        expect(parseImportFile('{"a": "b", "@source": {"a": "ff", "x": 1}}')).toEqual({ ok: true, count: 1, entries: { a: "b" }, sourceHashes: { a: "ff" } });
        expect(parseImportFile('{"a": "b", "@source": "nope"}')).toEqual({ ok: true, count: 1, entries: { a: "b" }, sourceHashes: {} });
        expect(parseImportFile('{"@source": {"a": "ff"}}')).toEqual({ ok: false, error: "empty" });
    });

    it("strips a byte-order mark, which Windows editors add", () => {
        expect(parseImportFile('﻿{"a": "b"}')).toEqual({ ok: true, sourceHashes: {}, count: 1, entries: { a: "b" } });
    });

    it("keeps empty strings for the backend to count", () => {
        expect(parseImportFile('{"a": ""}')).toEqual({ ok: true, sourceHashes: {}, count: 1, entries: { a: "" } });
    });

    it("refuses broken JSON, a non-object root, and an empty file", () => {
        expect(parseImportFile("{nope")).toEqual({ ok: false, error: "json" });
        expect(parseImportFile('["a"]')).toEqual({ ok: false, error: "shape" });
        expect(parseImportFile('"a"')).toEqual({ ok: false, error: "shape" });
        expect(parseImportFile("null")).toEqual({ ok: false, error: "shape" });
        expect(parseImportFile("{}")).toEqual({ ok: false, error: "empty" });
        expect(parseImportFile('{"a": {}}')).toEqual({ ok: false, error: "empty" });
    });

    it("names the first key whose value is not text", () => {
        expect(parseImportFile('{"a": "x", "b": {"c": 3}}')).toEqual({ ok: false, error: "value", key: "b.c" });
        expect(parseImportFile('{"a": null}')).toEqual({ ok: false, error: "value", key: "a" });
        expect(parseImportFile('{"a": ["x"]}')).toEqual({ ok: false, error: "value", key: "a" });
    });
});

describe("export helpers", () => {
    it("names the file by language, scope and UTC day", () => {
        const at = new Date("2026-12-14T23:30:00Z");
        expect(exportFileName("de", "todo", at)).toBe("myrtle-de-missing-2026-12-14.json");
        expect(exportFileName("pt-BR", "all", at)).toBe("myrtle-pt-BR-all-2026-12-14.json");
    });

    it("pretty-prints with a trailing newline", () => {
        expect(serializeExport({ entries: { a: "b" }, source_hashes: {} })).toBe('{\n  "a": "b",\n  "@source": {}\n}\n');
    });

    it("counts writes as additions plus replacements", () => {
        expect(importWrites({ added: 3, updated: 2 })).toBe(5);
    });
});
