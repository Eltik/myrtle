import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "operators";

export const messages = {
    "filters.class": {
        text: "Class",
        description: "Used in 2 places: (1) Field label over the row of class icons in the filter panel. The class names themselves are game vocabulary and are not in this catalog. (2) Column header in list view. The class values themselves are game vocabulary.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
