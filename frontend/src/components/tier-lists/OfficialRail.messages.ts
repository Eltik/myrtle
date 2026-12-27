import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tierLists";

export const messages = {
    "browse.official.viewAll": {
        text: "View all",
        description: "Link that filters the grid below to every official tier list.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
