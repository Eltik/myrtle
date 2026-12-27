import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "profile.tabs.label": {
        text: "Profile sections",
        description: "Accessible name of the profile's tab bar.",
    },
    "profile.tabs.private": {
        text: "Hidden from visitors",
        description: "Used in 2 places: (1) Accessible label of the eye-off icon the profile owner sees on a tab they made private. (2) Tooltip and accessible label of the small eye-off icon the profile owner sees on a header number (level, a date, a stat card) they hid. Visitors never see the number or the icon.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
