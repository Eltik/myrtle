import { describe, expect, it } from "vitest";
import { TOOLS, toolsInCategory } from "./tools";
import { messages } from "./tools.messages";

describe("tool registry", () => {
    it("has unique ids and hrefs", () => {
        expect(new Set(TOOLS.map((t) => t.id)).size).toBe(TOOLS.length);
        expect(new Set(TOOLS.map((t) => t.href)).size).toBe(TOOLS.length);
    });

    it("drops the retired release planner", () => {
        expect(TOOLS.some((t) => t.href === "/tools/release" || t.id === "release")).toBe(false);
    });

    it("splits the release planner into four Future Content pages", () => {
        expect(toolsInCategory("future").map((t) => t.href)).toEqual(["/future/skins", "/future/pulls", "/future/events", "/future/calendar"]);
    });

    it("keeps the fun tools on their old routes", () => {
        expect(toolsInCategory("fun").map((t) => t.href)).toEqual(["/tools/randomizer", "/tools/birthdays", "/tools/operator-quiz", "/tools/silhouette-quiz", "/grids"]);
    });

    it("lists the odds calculator and pull simulator as gacha tools, so the command palette finds them", () => {
        expect(toolsInCategory("gacha").map((t) => t.href)).toEqual(["/gacha/odds", "/gacha/simulator"]);
    });

    it("points every entry at a declared message", () => {
        for (const tool of TOOLS) {
            expect(messages[tool.labelKey], tool.id).toBeDefined();
            expect(messages[tool.descKey], tool.id).toBeDefined();
        }
    });
});
