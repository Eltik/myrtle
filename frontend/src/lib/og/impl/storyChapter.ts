/**
 * A story chapter's social card, as data: the card `/stories?chapter=<group>`
 * unfurls to, one level above the per-story card in `./story`.
 *
 * Built twice from the same library index, like the story card: by the
 * `/stories` route's loader, to hash the card into its `og:image` URL, and by
 * the `story-chapter` OG handler on a cache miss. Both go through
 * {@link buildStoryChapterOgData}.
 */

import { DEFAULT_GAMEDATA_SERVER, type GamedataServer, isGamedataServer } from "#/lib/api/gamedata";
import { DEFAULT_LOCALE, formatMessage, type MessageValues, sourceMessage } from "#/lib/i18n";
import { fullMessageKey } from "#/lib/i18n/messages";
import type { IMetaSource } from "#/lib/meta";
import { DEFAULT_WPM, humanTime, minutesFor } from "#/lib/story/reading";
import type { StoryCategory } from "#/types/generated/StoryCategory";
import type { StoryIndex } from "#/types/generated/StoryIndex";
import type { IPngBounds } from "./pngBounds";
import type { IStoryOgStat } from "./story";
import { messages } from "./story.messages";

/** How many operation codes the card prints before it folds the rest into `+N`. */
export const CHAPTER_CODE_LIMIT = 8;

export interface IStoryChapterOgData {
    groupId: string;
    name: string;
    categoryLabel: string;
    /** `EPISODE 14` on a mainline chapter. */
    chapterTag?: string;
    /** The mainline chapter's own subtitle (`Hour of An Awakening`), when it differs from the name. */
    subtitle?: string;
    stats: IStoryOgStat[];
    /** The first operation codes in play order, deduplicated (a `_beg` and an `_end` share one). */
    codes: string[];
    /** Operations past {@link CHAPTER_CODE_LIMIT}. */
    moreCodes: number;
    accent: string;
    watermark: string;
    /** The key visual, else the cover. */
    artPath?: string;
    artPosition: string;
    /** A mainline poster: drawn taller so its baked-in title is cropped off (the card draws the logotype). */
    tallPlate: boolean;
    /** The game's own 516x260 logotype for the chapter, drawn as the title when present. */
    titlePath?: string;
    server: GamedataServer;
    /** Data URIs, filled by the handler only. `artPath` and `titlePath` are hashed instead. */
    artURL?: string;
    titleURL?: string;
    /** The logotype's visible box, so the card crops its transparent margin. Handler only. */
    titleBox?: IPngBounds;
}

const CATEGORY_ACCENT: Record<StoryCategory, string> = {
    main: "#ec6f5d",
    side: "#5aa9d9",
    vignette: "#9b73d4",
    is: "#5dbf86",
    reclamation: "#e0834a",
    record: "#d8b54a",
    sideContent: "#8a8a8a",
};

function cardMessage(key: keyof typeof messages, source: IMetaSource | null | undefined, values?: MessageValues): string {
    const full = fullMessageKey("meta", key);
    const message = source?.messages[full] ?? sourceMessage(full) ?? messages[key].text;
    return formatMessage(message, source?.locale ?? DEFAULT_LOCALE, values);
}

function categoryLabel(category: StoryCategory, source: IMetaSource | null | undefined): string {
    const full = `story.category.${category}`;
    return source?.messages[full] ?? sourceMessage(full) ?? category;
}

/** The card's id in the OG route: the bare group id on the default server, `cn:<group>` elsewhere. */
export function storyChapterOgId(groupId: string, server: string = DEFAULT_GAMEDATA_SERVER): string {
    return !isGamedataServer(server) || server === DEFAULT_GAMEDATA_SERVER ? groupId : `${server}:${groupId}`;
}

export function parseStoryChapterOgId(id: string): { server: GamedataServer; groupId: string; explicit: boolean } {
    const at = id.indexOf(":");
    if (at > 0) {
        const prefix = id.slice(0, at);
        if (isGamedataServer(prefix)) return { server: prefix, groupId: id.slice(at + 1), explicit: true };
    }
    return { server: DEFAULT_GAMEDATA_SERVER, groupId: id, explicit: false };
}

export interface IBuildStoryChapterOgArgs {
    server?: string;
    source?: IMetaSource | null;
    wpm?: number;
}

/**
 * The card for one chapter, or `null` when the index has no such group or it
 * is an operator record (records open the operator sheet, not the chapter one,
 * and have no chapter link).
 */
export function buildStoryChapterOgData(index: StoryIndex, groupId: string, args: IBuildStoryChapterOgArgs = {}): IStoryChapterOgData | null {
    const server: GamedataServer = isGamedataServer(args.server) ? args.server : DEFAULT_GAMEDATA_SERVER;
    const source = args.source;
    const group = index.groups.find((g) => g.id === groupId);
    if (!group || group.category === "record") return null;

    const stories = [...group.stories].sort((a, b) => a.sort - b.sort);
    const words = stories.reduce((n, s) => n + (s.hasScript ? s.wordCount : 0), 0) || group.wordCount;
    const codes: string[] = [];
    for (const s of stories) {
        const code = s.code?.trim();
        if (code && !codes.includes(code)) codes.push(code);
    }

    const stats: IStoryOgStat[] = [{ label: cardMessage("og.chapter.stories", source), value: stories.length.toLocaleString("en-US") }];
    if (words > 0) {
        stats.push({ label: cardMessage("og.story.words", source), value: words.toLocaleString("en-US") });
        stats.push({ label: cardMessage("og.story.reading", source), value: `~${humanTime(minutesFor(words, args.wpm ?? DEFAULT_WPM))}` });
    }

    const chapterTag = group.category === "main" ? group.zone?.nameThird?.trim() || (typeof group.chapterNumber === "number" ? `EPISODE ${String(group.chapterNumber).padStart(2, "0")}` : undefined) : undefined;
    const zoneTitle = group.zone?.chapterName?.trim();
    const firstPrefix = codes[0]?.includes("-") ? codes[0].split("-")[0]?.toUpperCase() : undefined;

    return {
        groupId: group.id,
        name: group.name.trim() || group.id,
        categoryLabel: categoryLabel(group.category, source),
        chapterTag,
        subtitle: zoneTitle && zoneTitle !== group.name ? zoneTitle : undefined,
        stats,
        codes: codes.slice(0, CHAPTER_CODE_LIMIT),
        moreCodes: Math.max(0, codes.length - CHAPTER_CODE_LIMIT),
        accent: CATEGORY_ACCENT[group.category],
        watermark: chapterTag?.replace(/^EPISODE\s*/i, "EP ") || firstPrefix || group.id.toUpperCase(),
        artPath: group.bannerUrl ?? group.coverUrl,
        artPosition: group.category === "main" ? "50% 20%" : "50% 50%",
        tallPlate: group.category === "main" && Boolean(group.bannerUrl),
        titlePath: group.titleImageUrl,
        server,
    };
}

export function storyChapterOgHashParts(data: IStoryChapterOgData): unknown[] {
    return [
        data.groupId,
        data.name,
        data.categoryLabel,
        data.chapterTag ?? "",
        data.subtitle ?? "",
        data.stats.map((s) => `${s.label}=${s.value}`).join("|"),
        data.codes.join(","),
        data.moreCodes,
        data.accent,
        data.watermark,
        data.artPath ?? "",
        data.artPosition,
        data.tallPlate ? 1 : 0,
        data.titlePath ?? "",
        data.server,
    ];
}

/** Roughly how wide a code pill draws: Geist Mono at 15px is ~9.4px a character, plus padding, border and the gap. */
function pillWidth(code: string): number {
    return Math.ceil(code.length * 9.4) + 28;
}

/** The pills that fit one 600px row beside their `+N`, the rest folded into the count. */
export function fitCodes(codes: readonly string[], more: number, width = 600): { shown: string[]; more: number } {
    const shown: string[] = [];
    let used = 0;
    for (let i = 0; i < codes.length; i++) {
        const code = codes[i] as string;
        const rest = codes.length - i - 1 + more;
        const reserve = rest > 0 ? 48 : 0;
        if (used + pillWidth(code) + reserve > width) break;
        shown.push(code);
        used += pillWidth(code);
    }
    return { shown, more: more + codes.length - shown.length };
}
