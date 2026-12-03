import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "common";

export const messages = {
    "localeSwitcher.language": {
        text: "Language",
        description: "A noun naming what the language controls select. Used as the label of the language group in the header's language menu and the mobile drawer, and the title of the Language card in appearance settings.",
    },
    "localeSwitcher.coverage": {
        text: "Coverage",
        description: "Column heading over the percentage beside each language in the language menu: how much of the site's text is translated into that language. Shown to site admins only, next to the Usage column. Keep it to one short word.",
    },
    "localeSwitcher.usage": {
        text: "Usage",
        description: "Column heading over the second percentage beside each language in the language menu: the share of signed-in accounts that read the site in that language. Shown to site admins only. Keep it to one short word.",
    },
    "localeSwitcher.usageCount": {
        text: "{users} of {total, plural, one {# account} other {# accounts}}",
        description: "Tooltip on a language's usage percentage in the admin view of the language menu. {users} is how many signed-in accounts read the site in that language, {total} is how many accounts have recorded one of the languages the site currently offers.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
