import { describe, expect, it } from "vitest";
import type { StoryEntry } from "#/types/generated/StoryEntry";
import type { StoryGroup } from "#/types/generated/StoryGroup";
import type { StoryIndex } from "#/types/generated/StoryIndex";
import { ogHash } from "./hash";
import { buildStoryChapterOgData, CHAPTER_CODE_LIMIT, fitCodes, parseStoryChapterOgId, storyChapterOgHashParts, storyChapterOgId } from "./storyChapter";

function entry(id: string, over: Partial<StoryEntry> = {}): StoryEntry {
    return { id, name: id, sort: 0, groupId: "g", hasScript: true, wordCount: 450, hasVideo: false, requiredStages: [], ...over };
}

function group(id: string, stories: StoryEntry[], over: Partial<StoryGroup> = {}): StoryGroup {
    return { id, name: id, category: "side", entryType: "ACTIVITY", actType: "ACTIVITY_STORY", startTime: -1, wordCount: 0, illustrationCount: 0, spriteCount: 0, stories, ...over };
}

function index(groups: StoryGroup[]): StoryIndex {
    return { groups, records: [], storylines: [], totals: {} as StoryIndex["totals"] };
}

function must<T>(value: T | null | undefined): T {
    if (value === null || value === undefined) throw new Error("expected a card");
    return value;
}

/** Two halves per operation, listed out of play order. */
const main14 = group(
    "main_14",
    Array.from({ length: 12 }, (_, i) => {
        const op = Math.floor(i / 2) + 1;
        return entry(`main_14_${i}`, { code: `14-${op}`, sort: 100 - i, wordCount: 1000 });
    }),
    {
        name: "Absolved Will Be the Seekers",
        category: "main",
        chapterNumber: 14,
        zone: { chapterName: "Shadow of A Dying Sun", nameThird: "EPISODE 14" } as StoryGroup["zone"],
        bannerUrl: "/kv/main_14.png",
        coverUrl: "/bg/main_14.png",
        titleImageUrl: "/title/main_14.png",
    },
);

describe("buildStoryChapterOgData", () => {
    it("prints a mainline chapter's tag, subtitle, play-ordered unique codes and totals, drawn on the taller plate", () => {
        const data = must(buildStoryChapterOgData(index([main14]), "main_14"));
        expect(data).toMatchObject({ groupId: "main_14", name: "Absolved Will Be the Seekers", chapterTag: "EPISODE 14", subtitle: "Shadow of A Dying Sun", watermark: "EP 14", artPath: "/kv/main_14.png", titlePath: "/title/main_14.png", tallPlate: true, server: "en" });
        expect(data.codes).toEqual(["14-6", "14-5", "14-4", "14-3", "14-2", "14-1"]);
        expect(data.moreCodes).toBe(0);
        expect(data.stats.map((s) => s.value)).toEqual(["12", "12,000", expect.stringMatching(/^~/)]);
    });

    it(`folds codes past ${CHAPTER_CODE_LIMIT} into the count`, () => {
        const g = group(
            "act1side",
            Array.from({ length: 11 }, (_, i) => entry(`s${i}`, { code: `AB-${i}`, sort: i })),
        );
        const data = must(buildStoryChapterOgData(index([g]), "act1side"));
        expect(data.codes).toHaveLength(CHAPTER_CODE_LIMIT);
        expect(data.moreCodes).toBe(11 - CHAPTER_CODE_LIMIT);
        expect(data).toMatchObject({ chapterTag: undefined, subtitle: undefined, watermark: "AB", tallPlate: false });
    });

    it("drops the subtitle when it repeats the name, and keeps the plate flat without a key visual", () => {
        const g = group("main_1", [entry("a", { code: "1-1" })], { name: "Same", category: "main", chapterNumber: 1, zone: { chapterName: "Same" } as StoryGroup["zone"], coverUrl: "/bg.png" });
        const data = must(buildStoryChapterOgData(index([g]), "main_1"));
        expect(data).toMatchObject({ subtitle: undefined, chapterTag: "EPISODE 01", artPath: "/bg.png", tallPlate: false });
    });

    it("prints only the story count when nothing is counted", () => {
        const g = group("x", [entry("a", { wordCount: 0 })]);
        expect(must(buildStoryChapterOgData(index([g]), "x")).stats).toHaveLength(1);
    });

    it("answers null for an unknown group and for an operator record", () => {
        const rec = group("rec", [entry("a")], { category: "record" });
        expect(buildStoryChapterOgData(index([main14, rec]), "nope")).toBeNull();
        expect(buildStoryChapterOgData(index([main14, rec]), "rec")).toBeNull();
    });

    it("keys the server into the data", () => {
        expect(must(buildStoryChapterOgData(index([main14]), "main_14", { server: "cn" })).server).toBe("cn");
        expect(must(buildStoryChapterOgData(index([main14]), "main_14", { server: "zz" })).server).toBe("en");
    });
});

describe("storyChapterOgId", () => {
    it("is the bare id on the default server and round-trips a prefixed one", () => {
        expect(storyChapterOgId("main_14")).toBe("main_14");
        expect(storyChapterOgId("main_14", "cn")).toBe("cn:main_14");
        expect(parseStoryChapterOgId("cn:main_14")).toEqual({ server: "cn", groupId: "main_14", explicit: true });
        expect(parseStoryChapterOgId("main_14")).toEqual({ server: "en", groupId: "main_14", explicit: false });
        expect(parseStoryChapterOgId("zz:main_14")).toMatchObject({ groupId: "zz:main_14", explicit: false });
    });
});

describe("storyChapterOgHashParts", () => {
    it("moves with what the card draws and ignores handler-only fields", () => {
        const data = must(buildStoryChapterOgData(index([main14]), "main_14"));
        const h = ogHash(storyChapterOgHashParts(data));
        expect(ogHash(storyChapterOgHashParts({ ...data, name: "Other" }))).not.toBe(h);
        expect(ogHash(storyChapterOgHashParts({ ...data, tallPlate: false }))).not.toBe(h);
        expect(ogHash(storyChapterOgHashParts({ ...data, artURL: "data:a", titleURL: "data:b", titleBox: { width: 1, height: 1, x: 0, y: 0, w: 1, h: 1 } }))).toBe(h);
    });
});

describe("fitCodes", () => {
    it("keeps short codes and their count as given", () => {
        expect(fitCodes(["0-1", "0-2"], 0)).toEqual({ shown: ["0-1", "0-2"], more: 0 });
    });

    it("folds pills that would overflow the row into the count, leaving room for it", () => {
        const codes = ["HS-ST-1", "HS-1", "HS-2", "HS-3", "HS-4", "HS-5", "HS-ST-2", "HS-6"];
        const { shown, more } = fitCodes(codes, 4);
        expect(shown.length).toBeLessThan(codes.length);
        expect(shown).toEqual(codes.slice(0, shown.length));
        expect(shown.length + more).toBe(codes.length + 4);
    });

    it("shows every pill when they fit exactly with nothing left to count", () => {
        const codes = Array.from({ length: 8 }, (_, i) => `1-${i}`);
        expect(fitCodes(codes, 0).shown).toHaveLength(8);
    });
});
