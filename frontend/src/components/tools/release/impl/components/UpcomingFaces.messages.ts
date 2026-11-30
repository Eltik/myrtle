import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.upcoming.faces": {
        text: "{banner}: rate-up operators",
        description: "Accessible name of the row of operator portraits on a banner. A 'rate-up' is a boosted pull chance.",
    },
    "release.upcoming.share.declared": {
        text: "{share} of the 6-star rate, from the banner's own data",
        description: "Tooltip on the small percentage over a featured operator's portrait. {share} is a percentage like '35%'.",
    },
    "release.upcoming.share.model": {
        text: "{share} of the 6-star rate, the usual share for this banner type",
        description: "Tooltip on the small percentage over a featured operator's portrait when the banner has not published its own figure yet. {share} is a percentage like '50%'.",
    },
    "release.upcoming.debut": {
        text: "New",
        description: "Small tag on the portrait of an operator making their first appearance on this banner.",
    },
    "release.upcoming.noRateUp": {
        text: "No rate-up",
        description: "Shown instead of portraits on a banner type that boosts no operator.",
    },
    "release.upcoming.unknownRateUp": {
        text: "Rate-ups not known yet",
        description: "Shown instead of portraits on a banner whose boosted operators are not in the data yet.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
