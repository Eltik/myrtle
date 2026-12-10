import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "profile.linkPreview.kicker": {
        text: "Link preview",
        description: "Small uppercase label above the choice of which preview image a shared link to the owner's profile shows (Discord, X and similar).",
    },
    "profile.linkPreview.help": {
        text: "Used when a link to your profile doesn't pick a style.",
        description: "Note under the link preview label. A link can pick its own style, for example one that opens the Roster tab.",
    },
    "profile.linkPreview.group": {
        text: "Link preview style",
        description: "Accessible name of the radio group of three preview styles.",
    },
    "profile.linkPreview.summary.label": {
        text: "Summary",
        description: "Name of the preview style that shows the account overview card.",
    },
    "profile.linkPreview.summary.desc": {
        text: "The original card: your account at a glance",
        description: "One line under the Summary preview style.",
    },
    "profile.linkPreview.roster.label": {
        text: "Roster",
        description: "Name of the preview style that shows the owner's top operators. Same word as the Roster tab.",
    },
    "profile.linkPreview.roster.desc": {
        text: "Your favourite operators",
        description: "One line under the Roster preview style.",
    },
    "profile.linkPreview.score.label": {
        text: "Score & rank",
        description: "Name of the preview style that shows the account score and leaderboard rank.",
    },
    "profile.linkPreview.score.desc": {
        text: "Your score and leaderboard rank",
        description: "One line under the Score & rank preview style.",
    },
    "profile.linkPreview.hiddenFallback": {
        text: "Hidden tabs fall back to Summary.",
        description: "Muted note shown when the chosen preview style belongs to a tab the owner has hidden from visitors: their link then shows the Summary preview instead.",
    },
    "profile.linkPreview.unavailable": {
        text: "No preview yet: visitors can't see this tab's data",
        description: "Placeholder in place of a preview image the site cannot draw, because the tab it comes from is hidden or has nothing to show (for example an empty roster).",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
