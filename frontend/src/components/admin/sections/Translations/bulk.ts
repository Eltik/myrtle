import type { ExportResponse } from "#/types/generated/ExportResponse";
import type { ImportReport } from "#/types/generated/ImportReport";

/** The file's block of English hashes, written last so translators scroll past it. */
export const SOURCE_BLOCK = "@source";

export type ParsedImport = { ok: true; entries: Record<string, string>; sourceHashes: Record<string, string>; count: number } | { ok: false; error: "json" } | { ok: false; error: "shape" } | { ok: false; error: "value"; key: string } | { ok: false; error: "empty" };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Reads a translation file: the flat `{ "key": "text" }` the export writes, or the same keys
 * nested on their dots (`{ "roster": { "title": "…" } }`). Nesting cannot hold a key that is
 * also the prefix of another (`a.b` beside `a.b.c`), so the export stays flat. Any leaf that is
 * not a string names the key, so the translator can find it. The `@source` block is read apart.
 */
export function parseImportFile(text: string): ParsedImport {
    let data: unknown;
    try {
        data = JSON.parse(text.replace(/^﻿/, ""));
    } catch {
        return { ok: false, error: "json" };
    }
    if (!isPlainObject(data)) return { ok: false, error: "shape" };

    const sourceHashes: Record<string, string> = {};
    const block = data[SOURCE_BLOCK];
    if (isPlainObject(block)) {
        for (const [key, hash] of Object.entries(block)) if (typeof hash === "string") sourceHashes[key] = hash;
    }

    const entries: Record<string, string> = {};
    const walk = (node: Record<string, unknown>, prefix: string): string | null => {
        for (const [part, value] of Object.entries(node)) {
            if (!prefix && part === SOURCE_BLOCK) continue;
            const key = prefix ? `${prefix}.${part}` : part;
            if (typeof value === "string") entries[key] = value;
            else if (isPlainObject(value)) {
                const bad = walk(value, key);
                if (bad !== null) return bad;
            } else return key;
        }
        return null;
    };
    const bad = walk(data, "");
    if (bad !== null) return { ok: false, error: "value", key: bad };
    const count = Object.keys(entries).length;
    if (count === 0) return { ok: false, error: "empty" };
    return { ok: true, entries, sourceHashes, count };
}

/** `myrtle-de-missing-2026-12-14.json`: the language, what is in it, and the day it was taken. */
export function exportFileName(locale: string, scope: "todo" | "all", now: Date = new Date()): string {
    const day = now.toISOString().slice(0, 10);
    return `myrtle-${locale}-${scope === "todo" ? "missing" : "all"}-${day}.json`;
}

/** Strings first, the hash block last; pretty-printed so the file edits cleanly by hand. */
export function serializeExport(file: ExportResponse): string {
    return `${JSON.stringify({ ...file.entries, [SOURCE_BLOCK]: file.source_hashes }, null, 2)}\n`;
}

/** How many strings the import writes. */
export function importWrites(report: Pick<ImportReport, "added" | "updated">): number {
    return report.added + report.updated;
}
