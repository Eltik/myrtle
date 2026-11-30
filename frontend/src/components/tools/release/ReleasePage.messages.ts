import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.breadcrumb.future": {
        text: "Future Content",
        description: "First crumb of the breadcrumb trail, naming the nav section these pages live in: what the Chinese server already has and the English one does not yet.",
    },
    "release.page.skins": {
        text: "Skins Planner",
        description: "Page heading and last breadcrumb of the page where the reader budgets Originite Prime against upcoming outfits.",
    },
    "release.page.pulls": {
        text: "Pulls Planner",
        description: "Page heading and last breadcrumb of the page for budgeting gacha draws. A 'pull' is one draw.",
    },
    "release.page.events": {
        text: "Events & Banners",
        description: "Page heading and last breadcrumb of the page listing upcoming story events and gacha banners with their expected English-server dates.",
    },
    "release.page.calendar": {
        text: "Calendar",
        description: "Page heading and last breadcrumb of the page showing upcoming content as a month calendar.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
