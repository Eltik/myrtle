import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "birthdays.sidebar.count": {
        text: "({matched}/{total})",
        description: "How many operators the current filters keep, out of all with a known birthday, e.g. '(42/312)'. Keep the parentheses.",
    },
    "birthdays.sidebar.matched": {
        text: "matched",
        description: "Caption under the big number of kept operators. Lowercase; it is set in small caps.",
    },
    "birthdays.sidebar.reset": {
        text: "Clear filters",
        description: "Used in 3 places: (1) Link that clears every filter. (2) Button that removes every class, rarity and damage-type filter and the search. (3) Button under 'No operators match.' that resets the search and every filter in the picker.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
