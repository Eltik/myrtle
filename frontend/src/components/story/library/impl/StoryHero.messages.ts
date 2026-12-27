import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "story";

export const messages = {
    "hero.continue": {
        text: "Continue",
        description: "Used in 2 places: (1) Button on the hero card that resumes the last story at the line the reader stopped on. (2) Primary action on a chapter sheet: opens the first story with no read mark, or the last story once every one of them has one.",
    },
    "hero.startReading": {
        text: "Start reading",
        description: "Button on the hero card offered to a visitor who has read nothing yet; opens the Prologue.",
    },
    "hero.fromStart": {
        text: "From the start",
        description: "Button on the hero card that reopens the story at its first line.",
    },
    "hero.viewChapter": {
        text: "View chapter",
        description: "Button on the hero card that scrolls to the story's chapter and opens its story list.",
    },
    "hero.resumeAt": {
        text: "Stopped at line {line} of {total}",
        description: "Position line on the hero card; 1-based line counts.",
    },
    "hero.neverOpened": {
        text: "Not opened yet",
        description: "Position line on the hero card when the story has no saved position.",
    },
    "hero.kickerFresh": {
        text: "Start here",
        description: "Used in 2 places: (1) Label above the hero card's story name for a first-time visitor. (2) Kicker above the compact continue card for a reader who has opened nothing yet.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
