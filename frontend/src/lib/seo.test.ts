import { describe, expect, it } from "vitest";
import { shareURL } from "./seo";

describe("shareURL", () => {
    it("keeps the params that pick a share card, in a fixed order", () => {
        expect(shareURL("https://myrtle.moe/user/1", { tab: "inventory" })).toBe("https://myrtle.moe/user/1?tab=inventory");
        expect(shareURL("https://myrtle.moe/stories", { chapter: "main_14", tab: "characters" })).toBe("https://myrtle.moe/stories?tab=characters&chapter=main_14");
    });

    it("drops every other param and empty values", () => {
        expect(shareURL("https://myrtle.moe/user/1", { op: "char_002_amiya", utm_source: "x", tab: "" })).toBe("https://myrtle.moe/user/1");
        expect(shareURL("https://myrtle.moe/stories", undefined)).toBe("https://myrtle.moe/stories");
    });

    it("encodes values", () => {
        expect(shareURL("https://myrtle.moe/stories", { chapter: "a b&c" })).toBe("https://myrtle.moe/stories?chapter=a+b%26c");
    });
});
