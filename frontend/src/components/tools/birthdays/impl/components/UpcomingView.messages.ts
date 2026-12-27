import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "birthdays.upcoming.tomorrow": {
        text: "Tomorrow",
        description: "Kicker on an upcoming card whose date is tomorrow.",
    },
    "birthdays.upcoming.inDays": {
        text: "{count, plural, one {In # day} other {In # days}}",
        description: "Kicker on an upcoming card, counting whole days ahead. Today and tomorrow have their own wording, so this starts at two.",
    },
    "birthdays.upcoming.rarity": {
        text: "{rarity}★",
        description: "Star rating at the end of an operator line, e.g. '4★'.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
