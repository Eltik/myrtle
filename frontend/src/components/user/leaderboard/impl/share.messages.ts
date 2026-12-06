import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.share.under": {
        text: "<{share}",
        description: "A share too small to print without rounding to 0%, e.g. '<0.1%'. {share} is the formatted smallest share. '<' means 'less than'.",
    },
    "leaderboard.share.over": {
        text: ">{share}",
        description: "A share too close to all to print without rounding to 100%, e.g. '>99.9%'. {share} is the formatted largest share below 100%. '>' means 'more than'.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
