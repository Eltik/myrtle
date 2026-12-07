import { describe, expect, it } from "vitest";
import type { ISkinIndexEntry } from "#/lib/api/skins";
import type { SkinChannel } from "#/types/generated/SkinChannel";
import { brandOf, buildBrandOptions, buildSections, type ICardData } from "./SkinViewerDialog";

const t = ((key: string) => key) as Parameters<typeof buildSections>[3];

function card(skinId: string, groupName: string, obtainChannel: SkinChannel, getTime: number, groupId = `${groupName}#1`): ICardData {
    const skin = {
        skinId,
        charId: skinId.split("@")[0],
        obtainChannel,
        displaySkin: { skinName: skinId, skinGroupId: groupId, skinGroupName: groupName, skinGroupSortIndex: 0, displayTagId: null, getTime, sortId: 0 },
    } as unknown as ISkinIndexEntry;
    return { skin, op: undefined, opName: skinId, skinName: skinId, brand: brandOf(skin, t), searchable: skinId, avatarURL: "", price: { kind: "store", label: null, tooltip: null } };
}

describe("buildSections by brand", () => {
    it("puts a brand's store, IS and seasonal skins in one section", () => {
        const cards = [card("char_a@cc#1", "Coral Coast", "store", 3), card("char_b@cc#2", "Coral Coast", "integratedStrategies", 2, "is#coral"), card("char_c@cc#3", "Coral Coast", "seasonal", 1), card("char_d@cc#4", "Coral Coast/II", "integratedStrategies", 4)];
        const sections = buildSections(cards, "brand", null, t);
        expect(sections).toHaveLength(1);
        expect(sections[0].title).toBe("Coral Coast");
        expect(sections[0].cards.map((c) => c.skin.skinId)).toEqual(["char_d@cc#4", "char_a@cc#1", "char_b@cc#2", "char_c@cc#3"]);
        // Mixed channels draw no chip; each card carries its own.
        expect(sections[0].tag).toBeNull();
        // A brand with store skins sorts with the store brands.
        expect(sections[0].channel).toBe("store");
    });

    it("keeps the chip when every skin of a brand shares a channel", () => {
        const sections = buildSections([card("char_a@x#1", "Rhine Lab Event", "event", 1), card("char_b@x#2", "Rhine Lab Event", "event", 2)], "brand", null, t);
        expect(sections).toHaveLength(1);
        expect(sections[0].tag).toBe("profile.skins.channel.event");
    });

    it("orders sections by their best channel", () => {
        const sections = buildSections([card("char_a@is#1", "Only IS", "integratedStrategies", 1), card("char_b@st#1", "Mixed", "integratedStrategies", 1), card("char_c@st#2", "Mixed", "store", 1)], "brand", null, t);
        expect(sections.map((s) => s.title)).toEqual(["Mixed", "Only IS"]);
    });

    it("lists each brand once, iterations folded, with its skin count", () => {
        const options = buildBrandOptions([card("char_a@cc#1", "Coral Coast", "store", 1), card("char_b@cc#2", "Coral Coast/II", "integratedStrategies", 2), card("char_c@w#1", "Ambience Synesthesia", "store", 1)]);
        expect(options).toEqual([
            { name: "Ambience Synesthesia", count: 1 },
            { name: "Coral Coast", count: 2 },
        ]);
    });
});
