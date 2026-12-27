import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "nav";

export const messages = {
    "userMenu.userAvatar": {
        text: "User avatar",
        description: "Alt text on the signed-in visitor's avatar image in the header.",
    },
    "userMenu.openMenu": {
        text: "Open user menu",
        description: "Accessible name of the chevron button that opens the account dropdown.",
    },
    "userMenu.level": {
        text: "Level {level}",
        description: "The signed-in visitor's in-game account level, under their nickname. {level} is the number, unformatted.",
    },
    "userMenu.myTierLists": {
        text: "My Tier Lists",
        description: "Menu item linking to the tier lists the visitor has created.",
    },
    "userMenu.github": {
        text: "GitHub",
        description: "Menu item linking to the source repository. Product name, stays as-is.",
    },
    "userMenu.adminPanel": {
        text: "Admin",
        description: "Menu item shown only to staff, linking to the moderation and translation tools.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
