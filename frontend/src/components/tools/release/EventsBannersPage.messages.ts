import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.events.stageOnly": {
        text: "Stage events only",
        description: "Switch label: show only events that come with combat stages, not pure-story ones. A hidden event's banners stay listed on their own.",
    },
    "release.events.showPast": {
        text: "Show past",
        description: "Switch label: also list events and banners whose window has already closed.",
    },
    "release.upcoming.count": {
        text: "{events, plural, one {# event} other {# events}}, {banners, plural, one {# banner} other {# banners}}",
        description: "How many events and banners the list shows with the current filters, e.g. '18 events, 24 banners'.",
    },
    "release.upcoming.about": {
        text: "About this list",
        description: "Accessible label of the info button in the toolbar; it opens notes on banner rosters and EN-scheduled banner types.",
    },
    "release.banners.rosterNote": {
        text: "Standard banners carry no roster in CN data; rows without operators are real banners with unknown rate-ups.",
        description: "Note on the list's info button. 'CN' is the Chinese game server; a 'rate-up' is a boosted pull chance.",
    },
    "release.upcoming.grouping": {
        text: "Each banner sits under the event it runs with. Banners with no listed event get a row of their own; kinds EN schedules itself are listed at the end.",
        description: "Note on the list's info button explaining why some banners are rows of their own and why some are listed last.",
    },
    "release.upcoming.scheduled.title": {
        text: "EN schedules these itself",
        description: "Heading of the short section after the dated list, holding banner kinds the English server runs on its own calendar, so they have no estimated date.",
    },
    "release.upcoming.scheduled.hint": {
        text: "How this is measured",
        description: "Accessible label of the info button beside that heading; it opens the measurement explanation.",
    },
    "release.banners.independence": {
        text: "EN schedules these itself: {list}. Their rows say so unless the rate-ups match a known EN pool.",
        description: "Note listing the banner types the English server schedules on its own. {list} is a comma-separated list built from the item below.",
    },
    "release.banners.independence.item": {
        text: "{type} ({rate}% of {count} events)",
        description: "One entry in the EN-scheduled list, e.g. 'limited (62% of 34 events)'. {type} is a banner rule type from the game data, lowercased.",
    },
    "release.banners.independence.title": {
        text: "Measured per rule type: how often CN and EN run a different number of pools of that type under the same event. At half or more, the type is EN-scheduled and gets no estimate.",
        description: "Explanation of how the EN-scheduled banner types are measured. 'CN' and 'EN' are the Chinese and English game servers; 'pool' is the game's word for one banner.",
    },
    "release.upcoming.empty.title": {
        text: "Nothing to show",
        description: "Empty-state heading when the events and banners list is empty.",
    },
    "release.upcoming.empty.none": {
        text: "No CN events or banners to show yet.",
        description: "Empty-state body when the server sent nothing at all. 'CN' is the Chinese game server.",
    },
    "release.upcoming.empty.filtered": {
        text: "Everything is filtered out. Turn on Show past or turn off Stage events only.",
        description: "Empty-state body when the filters hid everything. 'Show past' and 'Stage events only' name the two switches above, so keep them matching.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
