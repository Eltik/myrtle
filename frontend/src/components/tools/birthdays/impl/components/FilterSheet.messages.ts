import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "birthdays.sheet.title": {
        text: "Filters",
        description: "Used in 3 places: (1) Title of the filter panel on narrow screens. (2) Button that opens the filter panel on narrow screens. (3) Heading of the filter rail shown on wide screens.",
    },
    "birthdays.sheet.matchCount": {
        text: "{matched} of {total} match",
        description: "How many operators the current filters keep, out of all with a known birthday, e.g. '42 of 312 match'.",
    },
    "birthdays.sheet.reset": {
        text: "Reset",
        description: "Used in 5 places: (1) Button that clears every filter. (2) Button that restores the default roster. (3) Button that unpicks every selected tag. (4) Button that clears the simulator back to a fresh account state. (5) Button that clears the run and starts over.",
    },
    "birthdays.sheet.show": {
        text: "{count, plural, one {Show # result} other {Show # results}}",
        description: "Button that closes the filter panel and returns to the results.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
