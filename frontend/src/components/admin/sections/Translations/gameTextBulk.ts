import type { GameTextExport } from "#/types/generated/GameTextExport";
import type { GameTextImportReport } from "#/types/generated/GameTextImportReport";

/** One string in a game text file: the English to read and the translation to fill in. */
export interface IGameTextFileEntry {
    english: string;
    translation: string;
}

export type ParsedGameTextImport = { ok: true; entries: Record<string, string>; count: number; blank: number } | { ok: false; error: "json" | "shape" | "empty" } | { ok: false; error: "value"; key: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Reads a game text file: the `{ hash: { english, translation } }` the download writes, or a flat
 * `{ hash: "translation" }`. A blank translation is a string left to do, so it is counted and left
 * out rather than refused; anything that is not text names its key so the translator can find it.
 */
export function parseGameTextFile(text: string): ParsedGameTextImport {
    let data: unknown;
    try {
        data = JSON.parse(text.replace(/^﻿/, ""));
    } catch {
        return { ok: false, error: "json" };
    }
    if (!isPlainObject(data)) return { ok: false, error: "shape" };

    const entries: Record<string, string> = {};
    let blank = 0;
    for (const [key, raw] of Object.entries(data)) {
        const value = isPlainObject(raw) ? (raw.translation ?? "") : raw;
        if (typeof value !== "string") return { ok: false, error: "value", key };
        if (value.trim() === "") blank++;
        else entries[key] = value;
    }
    const count = Object.keys(entries).length;
    if (count === 0 && blank === 0) return { ok: false, error: "empty" };
    return { ok: true, entries, count, blank };
}

/** `myrtle-fr-game-missing-2026-12-15.json`, beside the interface file's `myrtle-fr-missing-…`. */
export function gameTextExportFileName(locale: string, scope: "todo" | "all", now: Date = new Date()): string {
    return `myrtle-${locale}-game-${scope === "todo" ? "missing" : "all"}-${now.toISOString().slice(0, 10)}.json`;
}

/** Pretty-printed, English first in each entry, so the file edits cleanly by hand. */
export function serializeGameTextExport(file: GameTextExport): string {
    const out: Record<string, IGameTextFileEntry> = {};
    for (const [hash, entry] of Object.entries(file.entries)) {
        if (entry) out[hash] = { english: entry.source, translation: entry.value ?? "" };
    }
    return `${JSON.stringify(out, null, 2)}\n`;
}

/** How many strings the import writes. */
export function gameTextImportWrites(report: Pick<GameTextImportReport, "added" | "updated">): number {
    return report.added + report.updated;
}
