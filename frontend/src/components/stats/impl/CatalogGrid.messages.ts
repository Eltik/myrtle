import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "stats";

export const messages = {
    "catalog.operators": {
        text: "Operators",
        description: "Catalog tile label: the game's playable characters. Rendered uppercase in a narrow tile.",
    },
    "catalog.operators.meta": {
        text: "playable + alters",
        description: "Sub-line under the operator count. An 'alter' is an alternate version of an existing operator; the game's own term.",
    },
    "catalog.skills.meta": {
        text: "across all archetypes",
        description: "Sub-line under the skill count. An 'archetype' is an operator's sub-class in the game.",
    },
    "catalog.modules.meta": {
        text: "stage-3 unlocked",
        description: "Sub-line under the module count: counted at the third and final module upgrade stage.",
    },
    "catalog.skins.meta": {
        text: "elite & seasonal",
        description: "Sub-line under the skin count, naming the two outfit lines the game sells.",
    },
    "catalog.stages.meta": {
        text: "across {count} zones",
        description: "Sub-line under the stage count. A zone groups stages. {count} is an already-formatted number and the label is always plural in the source.",
    },
    "catalog.enemies.meta": {
        text: "indexed",
        description: "Sub-line under the enemy count: how many we hold data for.",
    },
    "catalog.rosters": {
        text: "Rosters",
        description: "Catalog tile label: player collections synced with the site. Rendered uppercase.",
    },
    "catalog.rosters.meta": {
        text: "Yostar-linked players",
        description: "Sub-line under the roster count. 'Yostar' is the game publisher's account system and stays as-is. 'Player' is the site's term; the game itself says 'Doctor'.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
