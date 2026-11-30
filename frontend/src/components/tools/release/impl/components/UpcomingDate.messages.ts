import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "release.upcoming.date.estimated": {
        text: "est. {date}",
        description: "A modelled EN date in the narrow date column, e.g. 'est. Jul 30'. 'est.' abbreviates estimated.",
    },
    "release.upcoming.date.due": {
        text: "Due now",
        description: "Short date-column label for an estimate whose day has passed while EN has not run it yet.",
    },
    "release.upcoming.date.returning": {
        text: "Returning players",
        description: "Short date-column label for a banner offered only to players coming back after a long absence; it has no calendar date.",
    },
    "release.upcoming.date.ownSchedule": {
        text: "EN's own date",
        description: "Short date-column label for a banner kind the English server schedules on its own calendar, so no date can be estimated. The tooltip explains.",
    },
    "release.upcoming.date.tip": {
        text: "{status}: {dates}",
        description: "Tooltip on a date, e.g. 'Confirmed: Jul 30 to Aug 20, 2026'. {status} is Confirmed, Announced or similar.",
    },
    "release.upcoming.date.tipEstimate": {
        text: "Estimated: {date}, likely {lo} to {hi}",
        description: "Tooltip on a modelled date, e.g. 'Estimated: Jul 30, 2026, likely Jul 27, 2026 to Aug 2, 2026'.",
    },
    "release.upcoming.date.runs": {
        text: "runs {count, plural, one {# day} other {# days}}",
        description: "How long an event or banner lasts, shown after its date, e.g. 'in 24 days · runs 14 days'. Lower case, no full stop.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
