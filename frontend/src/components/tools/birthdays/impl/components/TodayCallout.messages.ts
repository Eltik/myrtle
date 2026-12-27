import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "birthdays.today.kicker": {
        text: "Today",
        description: "Small heading on the card highlighting the operators whose birthday is today.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
