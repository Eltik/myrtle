import { describe, expect, it } from "vitest";
import { chapterLink, isChapterId } from "./StoryLibrary.constants";

describe("isChapterId", () => {
    it("accepts story group ids", () => {
        for (const id of ["main_14", "act31side", "act1lock", "rogue_2", "a-b"]) expect(isChapterId(id), id).toBe(true);
    });

    it("drops anything else before it reaches the index or the URL", () => {
        for (const id of ["", " main_14", "main 14", "../x", "a?b", "a".repeat(65), 14, null, undefined, ["main_14"]]) expect(isChapterId(id), String(id)).toBe(false);
    });
});

describe("chapterLink", () => {
    it("keeps the page's origin and locale prefix, and replaces the search and hash with the chapter alone", () => {
        expect(chapterLink("https://myrtle.moe/ja/stories?tab=characters&sprite=x#top", "main_14")).toBe("https://myrtle.moe/ja/stories?chapter=main_14");
        expect(chapterLink("http://localhost:3000/stories", "act31side")).toBe("http://localhost:3000/stories?chapter=act31side");
    });
});
