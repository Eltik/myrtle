import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "admin";

export const messages = {
    "shell.nav.inbox": {
        text: "Inbox",
        description: "Admin section tab for staff: the landing page listing everything that needs an admin's attention.",
    },
    "shell.nav.tierLists": {
        text: "Tier lists",
        description: "Used in 3 places: (1) Admin section tab for staff: the official tier lists and who may edit them. (2) Section label in a person's detail panel above their tier-list grants. Rendered in capitals. (3) Type picker option: show only tier list actions.",
    },
    "shell.nav.myTierLists": {
        text: "My tier lists",
        description: "Used in 2 places: (1) Admin section tab for non-staff: only the tier lists this person has been granted access to. (2) Title of the tier lists admin page for non-staff: only the lists they have been granted.",
    },
    "shell.role.translator": {
        text: "Translator",
        description: "Human-readable name of the role that edits the languages granted to it.",
    },
    "shell.role.tierListEditor": {
        text: "Tier list editor",
        description: "Human-readable name of the role that edits operator notes and the tier lists granted to it.",
    },
    "shell.role.tierListAdmin": {
        text: "Tier list admin",
        description: "Human-readable name of the role that edits and publishes every tier list and operator note.",
    },
    "shell.role.superAdmin": {
        text: "Super-admin",
        description: "Human-readable name of the highest role: full access, including roles, grants and site languages.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
