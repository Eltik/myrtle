import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.events.cn": {
        text: "CN",
        description: "Small heading before an event's or a banner's Chinese-server dates. The game server's usual abbreviation.",
    },
    "release.upcoming.opStages": {
        text: "Originite Prime",
        description: "Heading over the stages that award Originite Prime (the game's premium currency) on first clear.",
    },
    "release.upcoming.opStage": {
        text: "{code}: {count}",
        description: "One stage and the Originite Prime it awards, e.g. 'ME-8: 1'. {code} is the stage code from the game.",
    },
    "release.upcoming.opStage.cm": {
        text: "{code} CM: {count}",
        description: "A Challenge Mode stage and the Originite Prime it awards, e.g. 'TD-EX-1 CM: 1'. 'CM' is the game's own abbreviation for Challenge Mode.",
    },
    "release.banners.roster.fiveStars": {
        text: "5-star rate-ups",
        description: "Label before the 5-star operators a banner boosts. A 'rate-up' is a boosted pull chance.",
    },
    "release.banners.roster.debut": {
        text: "Debut, from the ledger",
        description: "Label before the operators making their first appearance on this banner. 'Ledger' is this site's record of debuts.",
    },
    "release.upcoming.farmStages": {
        text: "Farm stages",
        description: "Heading over the event stages worth farming for materials.",
    },
    "release.banners.roster.rateUps": {
        text: "Rate-ups",
        description: "Label before the operators a CN banner boosts. A 'rate-up' is a boosted pull chance.",
    },
    "release.banners.roster.enRateUps": {
        text: "EN rate-ups",
        description: "Label before the operators the matching EN banner boosts. 'EN' is the English game server.",
    },
    "release.banners.roster.entered": {
        text: "Rate-ups (entered)",
        description: "Label before rate-up operators a person typed into this site's override table.",
    },
    "release.banners.roster.entered.title": {
        text: "Rate-ups entered on this banner's override row; the CN client carries no roster for this banner kind",
        description: "Explanation behind the info button on the '(entered)' rate-up label.",
    },
    "release.banners.roster.entered.hint": {
        text: "Where these rate-ups come from",
        description: "Accessible label of the info button beside the 'entered' rate-up label on a banner.",
    },
    "release.banners.align.content": {
        text: "matched by rate-ups",
        description: "How a CN banner was matched to an EN one: by the operators it boosts.",
    },
    "release.banners.align.anchor": {
        text: "matched by event window (heuristic)",
        description: "How a CN banner was matched to an EN one: by the event it runs under, which is a guess rather than a certainty.",
    },
    "release.banners.with": {
        text: "with {event}",
        description: "Names the event a banner runs under, e.g. 'with Ideal City'. {event} is that event's name and may move wherever the phrase needs it. Used only when the match was made from the banner's rate-ups, which is a certainty.",
    },
    "release.banners.probablyWith": {
        text: "probably with {event}",
        description: "Same as the phrase above, but for a banner matched to an event only by the dates lining up, which can name the wrong event. Must read as a guess. {event} is the event's name and may move wherever the phrase needs it.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
