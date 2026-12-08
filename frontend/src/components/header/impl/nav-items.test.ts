import { describe, expect, it } from "vitest";
import { activeNavHref, buildNavItems, type NavT } from "./nav-items";

const t = ((key: string) => key) as NavT;

describe("buildNavItems", () => {
    const items = buildNavItems(t, null);
    const byLabel = (label: string) => {
        const item = items.find((i) => i.label === label);
        if (!item) throw new Error(`no nav item ${label}`);
        return item;
    };
    const hrefs = (label: string) => (byLabel(label).items ?? []).map((i) => i.href);

    it("has eight top-level entries in order", () => {
        expect(items.map((i) => i.label)).toEqual(["header.home", "header.collection", "header.tools", "header.future", "header.fun", "header.gacha", "header.tierLists", "header.players"]);
    });

    it("keeps Tools to one section of calculators", () => {
        const tools = byLabel("header.tools");
        expect(tools.sections).toBeUndefined();
        expect(hrefs("header.tools")).toEqual(["/tools/recruitment", "/tools/planner", "/tools/dps", "/tools/hps", "/tools/squad-builder"]);
    });

    it("lists the four Future Content pages", () => {
        expect(hrefs("header.future")).toEqual(["/future/skins", "/future/pulls", "/future/events", "/future/calendar"]);
    });

    it("moves the fun tools out of Tools without changing their routes", () => {
        expect(hrefs("header.fun")).toEqual(["/tools/randomizer", "/tools/birthdays", "/tools/operator-quiz", "/tools/silhouette-quiz", "/grids"]);
    });

    it("puts the odds calculator and pull simulator under Gacha, after Community and History", () => {
        expect(hrefs("header.gacha")).toEqual(["/gacha/community", "/gacha/history", "/gacha/odds", "/gacha/simulator"]);
    });

    it("gives every dropdown entry an icon and a description", () => {
        for (const label of ["header.tools", "header.future", "header.fun", "header.gacha"]) {
            for (const entry of byLabel(label).items ?? []) {
                expect(entry.icon, entry.href).toBeTruthy();
                expect(entry.desc, entry.href).toBeTruthy();
            }
        }
    });

    it("no longer links the retired release planner", () => {
        const all = items.flatMap((i) => [i.href, ...(i.items ?? []).map((c) => c.href)]);
        expect(all).not.toContain("/tools/release");
    });

    it("adds My Profile for a signed-in visitor", () => {
        expect(buildNavItems(t, { uid: "42" }).find((i) => i.label === "header.players")?.items?.[0].href).toBe("/user/42");
    });
});

describe("activeNavHref", () => {
    const items = buildNavItems(t, null);

    it.each([
        ["/", "/"],
        ["/tools/dps", "/tools"],
        ["/tools/randomizer", "/fun"],
        ["/tools/birthdays", "/fun"],
        ["/tools/operator-quiz", "/fun"],
        ["/tools/silhouette-quiz", "/fun"],
        ["/grids", "/fun"],
        ["/grids/abc", "/fun"],
        ["/future/pulls", "/future"],
        ["/gacha/odds", "/gacha"],
        ["/gacha/simulator", "/gacha"],
        ["/operators/char_002_amiya", "/operators"],
        ["/tier-lists", "/tier-lists"],
        ["/user/123", "/user"],
    ])("lights %s as %s", (pathname, href) => {
        expect(activeNavHref(items, pathname)).toBe(href);
    });

    it("lights nothing for a page outside the nav", () => {
        expect(activeNavHref(items, "/settings")).toBeNull();
        expect(activeNavHref(items, "/toolsy")).toBeNull();
    });
});
