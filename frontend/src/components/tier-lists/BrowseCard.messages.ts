import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tierLists";

export const messages = {
    "browse.card.hot": {
        text: "Hot",
        description: "Corner ribbon on a tier-list card that is trending. Rendered uppercase in a very small ribbon.",
    },
    "browse.card.official": {
        text: "Official",
        description: "Badge beside a tier-list card's title marking a list maintained by the site's own team.",
    },
    "browse.card.emptyDraft": {
        text: "Empty draft",
        description: "Used in 2 places: (1) Stand-in on a card whose tier list has no operators placed yet. (2) Corner badge on a card whose list has no operators placed yet.",
    },
    "browse.card.tier": {
        text: "Tier {name}",
        description: "Used in 2 places: (1) Tooltip on a tier's pill in the card thumbnail. {name} is the tier's own label, written by the list's author. (2) Tooltip on a tier's pill in the card thumbnail. {name} is the tier's own label, written by the author.",
    },
    "browse.card.views": {
        text: "{count} views",
        description: "Used in 2 places: (1) Tooltip on a card's view count. (2) Tooltip on a row's view count.",
    },
    "browse.card.favorites": {
        text: "{count} favorites",
        description: "Used in 2 places: (1) Tooltip on a card's favourite count. (2) Tooltip on a row's favourite count.",
    },
    "browse.card.views24h": {
        text: "{count} views in the last 24h",
        description: "Used in 3 places: (1) Tooltip on a trending card's recent view count. (2) Tooltip on the 24-hour views row, with the exact number. (3) Tooltip on a card's recent view count.",
    },
    "browse.card.byAuthor": {
        text: "Show only lists by {name}",
        description: "Tooltip on the author's name on a tier list card: clicking it filters the index to that author.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
