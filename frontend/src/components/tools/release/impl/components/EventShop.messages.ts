import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.events.shop": {
        text: "Event shop",
        description: "Collapsed heading for an event's shop.",
    },
    "release.events.shop.meta": {
        text: "{name} · {server} {dates}",
        description: "Shop details: its name, source server, and date range. Keep the middle dots.",
    },
    "release.events.shop.missions": {
        text: "Points awarded by clearing missions",
        description: "Row label for shop tokens awarded by event missions.",
    },
    "release.events.shop.missionsValue": {
        text: "-{count}",
        description: "Mission tokens shown as a deduction. Keep the leading minus sign.",
    },
    "release.events.shop.toFarm": {
        text: "To farm",
        description: "Row label for tokens still needed after mission rewards.",
    },
    "release.events.shop.toFarmValue": {
        text: "{sanity} sanity",
        description: "Energy needed to earn the remaining shop tokens. 'Sanity' is the game's name for energy.",
    },
    "release.events.shop.noShop": {
        text: "Missions pay {count} tokens.",
        description: "Shown when mission rewards are known but the shop contents are not available yet.",
    },
    "release.events.shop.groupCount": {
        text: "· {count}",
        description: "How many goods are in one shop category. Keep the leading middle dot.",
    },
    "release.events.shop.unlimited": {
        text: "Unlimited",
        description: "Heading over shop goods with no stock limit.",
    },
    "release.events.shop.unlimitedNote": {
        text: "· not in the total, {token} left over goes here",
        description: "Note under the unlimited heading. {token} is the shop currency name. Keep the leading middle dot.",
    },
    "release.events.shop.goodCount": {
        text: " ×{count}",
        description: "How many of an item one purchase gives. Keep the leading space and multiplication sign.",
    },
    "release.events.shop.stock": {
        text: " × {count}",
        description: "How many times an item can be bought after its unit price. Keep the leading space and multiplication sign.",
    },
    "release.events.shop.selected": {
        text: "Selected",
        description: "Row label for the token cost of the shop goods the player has ticked.",
    },
    "release.events.shop.selectedGoods": {
        text: "· {count} of {total} goods",
        description: "Note after 'Selected' saying how many limited goods are ticked. Keep the leading middle dot.",
    },
    "release.events.shop.selectAll": {
        text: "Select all",
        description: "Button that ticks every limited good in an event shop.",
    },
    "release.events.shop.selectNone": {
        text: "Clear",
        description: "Button that unticks every limited good in an event shop.",
    },
    "release.events.shop.toggleGroup": {
        text: "{group}: select all",
        description: "Accessible name of the checkbox that ticks or unticks a whole group of shop goods. {group} is the group's name, e.g. 'Materials'.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
