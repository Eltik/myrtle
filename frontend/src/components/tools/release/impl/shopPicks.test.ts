// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { EventShop } from "#/types/generated/EventShop";
import type { ShopGood } from "#/types/generated/ShopGood";
import { shopBuyout, shopPicked } from "./plan";
import { readShopSkips, writeShopSkips } from "./shopPicks";

function good(goodId: string, price: number, availCount: number): ShopGood {
    return { goodId, itemType: "MATERIAL", kind: "material", item: { itemId: goodId, name: goodId, nameEn: goodId, iconPath: null, rarity: 0 }, count: 1, price, availCount };
}

const GOODS = [good("a", 10, 5), good("b", 200, 1), good("c", 3, -1)];
const SHOP: EventShop = { server: "cn", shopName: "shop", token: good("t", 0, 0).item, startTime: 0, endTime: 1, maxPrice: 250, goods: GOODS };

describe("shopPicked", () => {
    it("matches the full buyout while nothing is unticked", () => {
        const event = { shop: SHOP, missionTokens: 60 };
        expect(shopPicked(event, new Set())).toEqual(shopBuyout(event));
    });

    it("drops an unticked good from the tokens, the sanity and the count", () => {
        expect(shopPicked({ shop: SHOP, missionTokens: 60 }, new Set(["b"]))).toEqual({ total: 50, missions: 60, remaining: 0, sanity: 0, limitedGoods: 1 });
        expect(shopPicked({ shop: SHOP, missionTokens: 20 }, new Set(["a"]))).toMatchObject({ total: 200, remaining: 180, limitedGoods: 1 });
    });

    it("ignores unlimited goods and a missing shop", () => {
        expect(shopPicked({ shop: SHOP, missionTokens: 0 }, new Set(["c"]))?.total).toBe(250);
        expect(shopPicked({ shop: null, missionTokens: 0 }, new Set())).toBeNull();
    });
});

describe("shop skips storage", () => {
    beforeEach(() => window.localStorage.clear());

    it("round-trips per shop and forgets a shop with nothing unticked", () => {
        writeShopSkips("cn:one:1", new Set(["b", "a"]));
        writeShopSkips("cn:two:2", new Set(["z"]));
        expect([...readShopSkips("cn:one:1")]).toEqual(["a", "b"]);
        expect([...readShopSkips("cn:two:2")]).toEqual(["z"]);
        writeShopSkips("cn:one:1", new Set());
        expect(readShopSkips("cn:one:1").size).toBe(0);
        expect(window.localStorage.getItem("release-planner:shop-skips:v1")).toBe('{"cn:two:2":["z"]}');
    });

    it("reads a corrupt or foreign value as nothing unticked", () => {
        window.localStorage.setItem("release-planner:shop-skips:v1", "{not json");
        expect(readShopSkips("x").size).toBe(0);
        window.localStorage.setItem("release-planner:shop-skips:v1", '{"x":"nope","y":[1,"k"]}');
        expect(readShopSkips("x").size).toBe(0);
        expect([...readShopSkips("y")]).toEqual(["k"]);
    });
});
