import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "operators";

export const messages = {
    "preview.position": {
        text: "Position",
        description: "Small key in the hover preview; its value is the deployment position (melee or ranged) from the game data.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
