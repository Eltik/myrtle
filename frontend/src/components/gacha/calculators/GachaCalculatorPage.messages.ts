import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "gacha";

export const messages = {
    "calculator.breadcrumb": {
        text: "Gacha",
        description: "First crumb of the breadcrumb trail on the odds and simulator pages, naming the nav section. 'Gacha' is the game's random-draw system and stays as-is.",
    },
    "calculator.odds.title": {
        text: "Odds Calculator",
        description: "Page heading and last breadcrumb of the page showing the chance of getting a rate-up operator within a number of pulls.",
    },
    "calculator.simulator.title": {
        text: "Pull Simulator",
        description: "Page heading and last breadcrumb of the page that rolls a banner one pull or ten at a time. A 'pull' is one draw.",
    },
    "calculator.source": {
        text: "Starts from the pulls and pity saved in your {planner}.",
        description: "Line under the page heading. {planner} is a link reading 'Pulls Planner' (calculator.source.planner). 'Pity' is the game's rising-chance counter.",
    },
    "calculator.source.planner": {
        text: "Pulls Planner",
        description: "Link text naming the Pulls Planner page under Future Content. Match that page's title.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
