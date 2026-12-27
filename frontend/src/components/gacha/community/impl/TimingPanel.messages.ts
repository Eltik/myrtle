import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "gacha";

export const messages = {
    "community.timing.kicker": {
        text: "Pull timing",
        description: "Heading of the panel of charts showing when the community pulls.",
    },
    "community.timing.byDate": {
        text: "By date · last {count} days",
        description: "Heading over the day-by-day activity chart, saying how long the window is. Rendered uppercase; keep the middle dot.",
    },
    "community.timing.byHour": {
        text: "By hour of day · UTC",
        description: "Heading over the hour-of-day chart. The hours are in UTC rather than the viewer's zone. Rendered uppercase; keep the middle dot.",
    },
    "community.timing.byDayOfWeek": {
        text: "By day of week",
        description: "Heading over the day-of-week chart. Rendered uppercase.",
    },
    "community.timing.hover.pulls": {
        text: "pulls",
        description: "Used in 3 places: (1) Unit after the pull count in the chart's hover card, e.g. '1,204 pulls'. Rendered uppercase. (2) Unit printed small after a rarity's pull count. (3) Unit printed small after the pity count on a card.",
    },
    "community.timing.hover.more": {
        text: "+{count} more",
        description: "Last line of the chart's hover card when more banners were running that day than the card can list.",
    },
    "community.timing.band": {
        text: "{name} - {type}",
        description: "Tooltip on a banner's run bar under the chart: the banner's name, then its bucket. The name comes from the game data.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
