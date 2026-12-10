import { describe, expect, it } from "vitest";
import { savedShareCard, shareCardAvailable, shareCardForSave, shareCardImagePath, shareLinkUrl } from "./share-card";

const WHERE = { origin: "https://myrtle.moe", pathname: "/zh-CN/user/1234" };

describe("shareLinkUrl", () => {
    it("names the style with card= for Summary", () => {
        expect(shareLinkUrl(WHERE, "summary")).toBe("https://myrtle.moe/zh-CN/user/1234?card=summary");
    });

    it("opens the tab for Roster and Score, keeping the locale prefix", () => {
        expect(shareLinkUrl(WHERE, "roster")).toBe("https://myrtle.moe/zh-CN/user/1234?tab=roster");
        expect(shareLinkUrl({ origin: "http://localhost:3000", pathname: "/user/9" }, "score")).toBe("http://localhost:3000/user/9?tab=score");
    });
});

describe("shareCardAvailable", () => {
    it("always offers Summary", () => {
        expect(shareCardAvailable("summary", [])).toBe(true);
    });

    it("hides Roster and Score unless their tab is visible", () => {
        expect(shareCardAvailable("roster", ["stats"])).toBe(false);
        expect(shareCardAvailable("score", ["stats", "roster"])).toBe(false);
        expect(shareCardAvailable("roster", ["roster"])).toBe(true);
        expect(shareCardAvailable("score", ["score"])).toBe(true);
    });
});

describe("saved value", () => {
    it("reads an absent key as Summary", () => {
        expect(savedShareCard(null)).toBe("summary");
        expect(savedShareCard({ tabs: [] })).toBe("summary");
        expect(savedShareCard({ tabs: [], share_card: "score" })).toBe("score");
    });

    it("clears the key for Summary and sends the rest as they are", () => {
        expect(shareCardForSave("summary")).toBeNull();
        expect(shareCardForSave("roster")).toBe("roster");
    });
});

describe("shareCardImagePath", () => {
    it("points each style at its card, versioned by the design and the day", () => {
        expect(shareCardImagePath("summary", "42", "2026-12-10")).toMatch(/^\/api\/og\/user\/42\?v=thumb-[a-z0-9]+-2026-12-10$/);
        expect(shareCardImagePath("roster", "42", "2026-12-10")).toMatch(/^\/api\/og\/user-tab\/42:roster\?v=thumb-[a-z0-9]+-2026-12-10$/);
        expect(shareCardImagePath("score", "42", "2026-12-10")).toMatch(/^\/api\/og\/user-tab\/42:score\?v=thumb-[a-z0-9]+-2026-12-10$/);
    });

    it("draws a fresh thumbnail on a new day", () => {
        expect(shareCardImagePath("roster", "42", "2026-12-10")).not.toBe(shareCardImagePath("roster", "42", "2026-12-11"));
    });
});
