import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.breadcrumb.future": {
        text: "Future Content",
        description: "First crumb of the breadcrumb trail, naming the nav section these pages live in: what the Chinese server already has and the English one does not yet.",
    },
    "release.page.skins": {
        text: "Skins Planner",
        description: "Used in 2 places: (1) Page heading and last breadcrumb of the page where the reader budgets Originite Prime against upcoming outfits. (2) Link text inside the outfit-cost hint, naming that page.",
    },
    "release.page.pulls": {
        text: "Pulls Planner",
        description: "Page heading and last breadcrumb of the page for budgeting gacha draws. A 'pull' is one draw.",
    },
    "release.page.events": {
        text: "Events & Banners",
        description: "Page heading and last breadcrumb of the page listing upcoming story events and gacha banners with their expected English-server dates.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
