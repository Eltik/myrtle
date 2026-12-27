import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "profile.roster.detailed.currentPotential": {
        text: "Current potential",
        description: "Row label inside the card's Potential section, over the rank the operator has reached.",
    },
    "profile.roster.detailed.loadingSkills": {
        text: "Loading skills…",
        description: "Placeholder while the operator's skill data is still being fetched. Ends with an ellipsis character.",
    },
    "profile.roster.detailed.loadingModules": {
        text: "Loading modules…",
        description: "Placeholder while the operator's module data is still being fetched. Ends with an ellipsis character.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
