import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "gacha";

export const messages = {
    "community.leaderboard.kicker": {
        text: "Most pulled · per rarity",
        description: "Heading of the most-pulled operators panel. Keep the middle dot.",
    },
    "community.leaderboard.empty": {
        text: "No data for this rarity yet.",
        description: "Empty state when nobody has shared a pull of the selected rarity.",
    },
    "community.leaderboard.col.operator": {
        text: "Operator",
        description: "Used in 2 places: (1) Column heading for the operator's name. Rendered uppercase. (2) Column heading for the operator a pull produced. Rendered uppercase.",
    },
    "community.leaderboard.col.share": {
        text: "Share",
        description: "Column heading for that operator's percentage of all pulls of its rarity. Rendered uppercase in a narrow column.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
