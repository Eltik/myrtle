import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "grids";

export const messages = {
    "card.forks": {
        text: "{count, plural, one {Used as a template {formatted} time} other {Used as a template {formatted} times}}",
        description: "Tooltip of the fork count on a grid card. {formatted} is {count} formatted for the locale.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
