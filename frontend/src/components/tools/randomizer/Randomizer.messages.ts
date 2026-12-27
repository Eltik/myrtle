import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "randomizer.loadError": {
        text: "Couldn't load some of the game data, so the operator and stage pools may be incomplete.",
        description: "Shown in place of the empty result when a list the randomizer draws from (operators, stages, the player's roster or clears) fails to load.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
