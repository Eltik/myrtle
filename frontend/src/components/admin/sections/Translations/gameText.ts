/**
 * Game text's pure logic: the token rule a translation must keep, the preview, progress and
 * the list's filter.
 */
import { currentPercent } from "#/components/admin/shell/model";
import type { AdminTranslationsFilter } from "#/components/admin/shell/search";
import type { GameTextFilter } from "#/lib/api/admin/types";
import { inkForTag, renderTags } from "#/lib/gamedata/richtext";

/**
 * What must survive translation: template values (`{atk:0%}`, `{-cost}`) and exactly the markup
 * `createTokenRegex` in `#/lib/gamedata/richtext` renders: the game's openers (`<@ba.vup>`,
 * `<$ba.stun>`) and closer (`</>`), Unity's `<i>`, `<b>`, `<u>` with their closers, `<color...>`,
 * `<size...>` with `=` or a space, their closers, and `<break>`, all case-blind. Anything else in
 * angle brackets is prose (`<Roadblock>`, `HP < 50%`) and is free. The same grammar as the
 * backend's `game_text::tokens`.
 */
const TOKEN = /\{[^}]*\}|<[@$][A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*>|<\/>|<\/?[ibu]>|<\/?(?:color|size)(?:[ =][^<>]*)?>|<break>/gi;

/** Whitespace and the invisible characters a paste carries; the backend's `is_blank` is the same set. */
const BLANK = /^[\t\n\v\f\r \u0085\u00A0\u1680\u2000-\u200D\u2028\u2029\u202F\u205F\u2060\u3000\uFEFF]*$/;

export function gameTextTokens(text: string): string[] {
    return text.match(TOKEN) ?? [];
}

/** How a token is compared: Unity's tags are case-blind, a `<@...>` style name is looked up as written. */
function compared(token: string): string {
    return token.startsWith("<") && !token.startsWith("<@") && !token.startsWith("<$") ? token.replace(/[A-Z]/g, (c) => c.toLowerCase()) : token;
}

/** Each token with how often it occurs, in first-seen order. */
export function tokenCounts(text: string): Map<string, number> {
    const counts = new Map<string, number>();
    for (const token of gameTextTokens(text)) counts.set(token, (counts.get(token) ?? 0) + 1);
    return counts;
}

export interface ITokenIssue {
    field: "value";
    /** The backend's message, word for word. */
    message: string;
    kind: "empty" | "missing" | "unknown";
    /** The tokens the message lists, one per copy. */
    tokens: string[];
}

/** The tokens of `from` that `against` does not account for, one per missing copy, in `from`'s order. */
function unmatched(from: readonly string[], against: readonly string[]): string[] {
    const left = new Map<string, number>();
    for (const token of against) left.set(compared(token), (left.get(compared(token)) ?? 0) + 1);
    return from.filter((token) => {
        const n = left.get(compared(token)) ?? 0;
        if (n === 0) return true;
        left.set(compared(token), n - 1);
        return false;
    });
}

/**
 * The backend's check (`game_text::problems`), as a multiset: every token of the English,
 * as many times as it occurs, and no other. Order and line breaks are free. The messages
 * are the backend's own, so the server never says anything the editor did not.
 */
export function checkGameText(source: string, value: string): ITokenIssue[] {
    if (BLANK.test(value)) return [{ field: "value", message: "the translation is empty", kind: "empty", tokens: [] }];
    const want = gameTextTokens(source);
    const have = gameTextTokens(value);
    const missing = unmatched(want, have);
    const unknown = unmatched(have, want);
    const issues: ITokenIssue[] = [];
    if (missing.length > 0) issues.push({ field: "value", message: `missing token(s): ${missing.join(", ")}`, kind: "missing", tokens: missing });
    if (unknown.length > 0) issues.push({ field: "value", message: `token(s) not in the English text: ${unknown.join(", ")}`, kind: "unknown", tokens: unknown });
    return issues;
}

/** One chip per distinct English token: how many the English has and how many the draft keeps. */
export interface ITokenChip {
    token: string;
    want: number;
    have: number;
}

/** Copies that differ only in a Unity tag's case are one chip, shown as the English first writes it. */
export function tokenChips(source: string, draft: string): ITokenChip[] {
    const have = new Map<string, number>();
    for (const token of gameTextTokens(draft)) have.set(compared(token), (have.get(compared(token)) ?? 0) + 1);
    const chips = new Map<string, ITokenChip>();
    for (const token of gameTextTokens(source)) {
        const chip = chips.get(compared(token));
        if (chip) chip.want += 1;
        else chips.set(compared(token), { token, want: 1, have: have.get(compared(token)) ?? 0 });
    }
    return [...chips.values()];
}

const TOKEN_CLASS = "rounded bg-muted px-1 font-mono text-[0.92em] text-muted-foreground";

/**
 * The text as the game colours it, with its `{...}` values left as they are written:
 * there is no blackboard to fill them from here, and the translator needs to see them.
 * `renderTags` escapes every text run, so the result is safe as HTML.
 */
export function gameTextPreviewHtml(text: string): string {
    const html = renderTags(text, (tag, content) => `<span style="color:${inkForTag(tag)}">${content}</span>`);
    return html.replace(/\{[^{}<>]*\}/g, (token) => `<span class="${TOKEN_CLASS}">${token}</span>`).replace(/\\n|\n/g, "<br/>");
}

export type GameTextStatus = "translated" | "untranslated";

export function gameTextStatus(entry: { value: string | null }): GameTextStatus {
    return entry.value === null ? "untranslated" : "translated";
}

export interface IGameTextStats {
    total: number;
    done: number;
    todo: number;
    /** Translations whose English is no longer in the game. */
    unused: number;
    pct: number;
}

export function gameTextStats(progress: { total: number; translated: number; unused: number } | undefined): IGameTextStats {
    if (!progress) return { total: 0, done: 0, todo: 0, unused: 0, pct: 0 };
    const done = Math.min(Math.max(0, progress.translated), progress.total);
    return { total: progress.total, done, todo: progress.total - done, unused: Math.max(0, progress.unused), pct: currentPercent({ total: progress.total, translated: done, stale: 0 }) };
}

/** The URL's `filter` is shared with the interface strings; game text only has three of its values. */
export function resolveGameFilter(requested: AdminTranslationsFilter | undefined, canEdit: boolean): GameTextFilter {
    if (requested === "todo" || requested === "translated" || requested === "all") return requested;
    return canEdit ? "todo" : "all";
}

/** Loaded pages as one list, keeping the first copy of a string (a save can shift offsets between pages). */
export function flattenGamePages<T extends { source_hash: string }>(pages: readonly { entries: readonly T[] }[]): T[] {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const page of pages) {
        for (const entry of page.entries) {
            if (seen.has(entry.source_hash)) continue;
            seen.add(entry.source_hash);
            out.push(entry);
        }
    }
    return out;
}
