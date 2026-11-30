import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.upcoming.reward": {
        text: "Reward: {count}",
        description: "The Originite Prime an event pays out on first clears, shown before the currency icon, e.g. 'Reward: 41'.",
    },
    "release.upcoming.reward.title": {
        text: "{count} Originite Prime from first clears",
        description: "Accessible and tooltip text of the event reward, e.g. '41 Originite Prime from first clears'. Originite Prime is the game's premium currency.",
    },
    "release.upcoming.details.open": {
        text: "Show details for {name}",
        description: "Accessible name of the button that expands one event or banner row. {name} is the event or banner name.",
    },
    "release.upcoming.details.close": {
        text: "Hide details for {name}",
        description: "Accessible name of the same button once the row is expanded.",
    },
    "release.upcoming.group.title": {
        text: "{type} banners, {count} in CN",
        description: "Name of one row folding several banners of one kind that EN schedules on its own calendar, e.g. 'Standard banners, 5 in CN'. {type} is the banner kind label; 'CN' is the Chinese game server.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
