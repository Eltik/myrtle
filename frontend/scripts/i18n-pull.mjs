/**
 * Moving English corrections made in the admin panel back into the code.
 *
 * A correction is a `ui_messages` row in the source locale. The site serves it
 * in place of the bundled English for as long as the code text it was written
 * against is current. `bun run i18n:pull` writes every current correction over
 * the `text:` literal of its `*.messages.ts` entry; the next `i18n:sync`
 * (deploy) then finds the code saying the same thing and deletes the row, so
 * the repo stays the one source of truth and the database only ever holds the
 * corrections nobody has pulled yet.
 *
 * Pure functions only: `i18n-extract.mjs --pull` does the fetching and the
 * file writes, and `src/lib/i18n/pull.test.ts` covers everything here.
 */

import { createHash } from "node:crypto";

/** The backend's `source_hash`: the first 8 bytes of SHA-256, hex. */
export function sourceHash(text) {
    return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 16);
}

/**
 * What to rewrite, given every definition the extractor read (duplicates
 * included, so a key defined twice stays consistent) and the source locale's
 * export.
 *
 * The export carries the code text's hash the server knows. When it differs
 * from the local text, the server is synced against another revision of the
 * code (a branch that changed the string, or a deploy not yet synced): the
 * correction may have been written against different English, so it is
 * reported and left alone rather than written over newer text.
 */
export function planPull(defined, exported) {
    const writes = [];
    const pulled = new Set();
    const mismatched = new Set();
    for (const entry of defined) {
        const value = exported.entries[entry.key];
        if (value === undefined || value === entry.source_text) continue;
        if (exported.source_hashes[entry.key] !== sourceHash(entry.source_text)) {
            mismatched.add(entry.key);
            continue;
        }
        writes.push({ file: entry.file, start: entry.textStart, end: entry.textEnd, key: entry.key, text: value });
        pulled.add(entry.key);
    }
    return { writes, pulled: [...pulled].sort(), mismatched: [...mismatched].sort() };
}

/**
 * Replaces each `[start, end)` literal with a double-quoted string holding the
 * correction. JSON string syntax is valid TypeScript string syntax, so the
 * escaping is exact whatever the correction contains.
 */
export function applyEdits(source, edits) {
    let out = source;
    for (const edit of [...edits].sort((a, b) => b.start - a.start)) {
        out = out.slice(0, edit.start) + JSON.stringify(edit.text) + out.slice(edit.end);
    }
    return out;
}
