import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tierLists";

export const messages = {
    "my.card.official": {
        text: "Official",
        description: "Corner badge marking a list maintained for the site's own team. Rendered uppercase.",
    },
    "my.card.emptyThumb": {
        text: "Nothing placed yet",
        description: "Used in 2 places: (1) Stand-in inside the card thumbnail when the list holds no entries. (2) Under the 'Hide already placed' switch when the board is still empty.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
