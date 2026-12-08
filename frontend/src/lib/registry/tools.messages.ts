import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

/**
 * The registry modules are plain `.ts` with no React, so no `useT()`. Their
 * entries therefore carry message KEYS (`labelKey`, `descKey`) and the
 * consuming component resolves them with `t()`. The English lives here, in
 * the `nav` namespace the header and the command palette already use.
 */
export const namespace = "nav";

export const messages = {
    "tool.recruitment.label": {
        text: "Recruitment Calculator",
        description: "Name of the tool that works out which operators a set of recruitment tags can guarantee. 'Recruitment' is the in-game screen's name.",
    },
    "tool.recruitment.desc": {
        text: "Guaranteed tag combos · 1h parity",
        description: "One-line blurb under the recruitment calculator. '1h' is the one-hour recruitment duration; the separator is a middle dot.",
    },
    "tool.planner.label": {
        text: "Operator Planner",
        description: "Name of the tool for planning what to invest in an operator.",
    },
    "tool.planner.desc": {
        text: "Plan promotions, skills, and modules",
        description: "One-line blurb under the operator planner. Promotion, skill and module are in-game progression systems.",
    },
    "tool.dps.label": {
        text: "DPS Charts",
        description: "Name of the damage-per-second chart tool. 'DPS' is the usual abbreviation and stays as-is.",
    },
    "tool.dps.desc": {
        text: "Interactive damage curves per skill",
        description: "One-line blurb under the DPS Charts tool.",
    },
    "tool.hps.label": {
        text: "HPS Charts",
        description: "Name of the healing-per-second chart tool. 'HPS' is the usual abbreviation and stays as-is.",
    },
    "tool.hps.desc": {
        text: "Interactive healing curves per skill",
        description: "One-line blurb under the HPS Charts tool.",
    },
    "tool.randomizer.label": {
        text: "Randomizer",
        description: "Name of the tool that picks a random squad.",
    },
    "tool.randomizer.desc": {
        text: "Pick a squad, break the meta",
        description: "Playful one-line blurb under the randomizer. 'Meta' is community jargon for the prevailing best picks.",
    },
    "tool.birthdays.label": {
        text: "Birthdays",
        description: "Name of the operator-birthday calendar tool.",
    },
    "tool.birthdays.desc": {
        text: "View and track operator birthdays",
        description: "One-line blurb under the birthdays tool.",
    },
    "tool.operatorQuiz.label": {
        text: "Operator Quiz",
        description: "Name of the game where the player names as many operators as they can from memory.",
    },
    "tool.operatorQuiz.desc": {
        text: "Name every operator you can, against the clock",
        description: "One-line blurb under the operator quiz.",
    },
    "tool.silhouetteQuiz.label": {
        text: "Silhouette Quiz",
        description: "Name of the game where the player names an operator from the outline of their art.",
    },
    "tool.silhouetteQuiz.desc": {
        text: "Name the operator from their silhouette",
        description: "One-line blurb under the silhouette quiz.",
    },
    "tool.grids.label": {
        text: "Grids",
        description: "Name of the tool for making a board of labelled cells ('Favorite Vanguard') filled with operators and other picks.",
    },
    "tool.grids.desc": {
        text: "Fill a favorites grid and share it",
        description: "One-line blurb under the Grids tool.",
    },
    "tool.futureSkins.label": {
        text: "Skins Planner",
        description: "Name of the page where the reader picks upcoming outfits and budgets Originite Prime for them. Match the page title.",
    },
    "tool.futureSkins.desc": {
        text: "Budget Originite Prime for outfits coming to EN",
        description: "One-line blurb under the Skins Planner. 'EN' is the English game server and stays as-is.",
    },
    "tool.futurePulls.label": {
        text: "Pulls Planner",
        description: "Name of the page for budgeting gacha pulls against upcoming banners. A 'pull' is one draw. Match the page title.",
    },
    "tool.futurePulls.desc": {
        text: "Plan your pulls for the banners ahead",
        description: "One-line blurb under the Pulls Planner.",
    },
    "tool.futureEvents.label": {
        text: "Events & Banners",
        description: "Name of the page listing upcoming events and gacha banners. Match the page title.",
    },
    "tool.futureEvents.desc": {
        text: "When CN events and banners land on EN",
        description: "One-line blurb under Events & Banners. 'CN' and 'EN' are the Chinese and English game servers and stay as-is.",
    },
    "tool.futureCalendar.label": {
        text: "Calendar",
        description: "Name of the month calendar of upcoming content. Match the page title.",
    },
    "tool.futureCalendar.desc": {
        text: "Everything coming to EN, month by month",
        description: "One-line blurb under the Future Content calendar. 'EN' is the English game server and stays as-is.",
    },
    "tool.gachaOdds.label": {
        text: "Odds Calculator",
        description: "Name of the page showing the chance of getting a rate-up operator within a number of pulls.",
    },
    "tool.gachaOdds.desc": {
        text: "Your chance at a rate-up within N pulls",
        description: "One-line blurb under the Odds Calculator. 'Rate-up' is the boosted-chance operator on a banner; 'N' means a number of the reader's choosing.",
    },
    "tool.gachaSimulator.label": {
        text: "Pull Simulator",
        description: "Name of the page that rolls a simulated banner. A 'pull' is one draw.",
    },
    "tool.gachaSimulator.desc": {
        text: "Roll a banner one pull or ten at a time",
        description: "One-line blurb under the Pull Simulator.",
    },
    "tool.squadBuilder.label": {
        text: "Squad Builder",
        description: "Name of the tool for putting together a 12-operator squad and checking what it covers.",
    },
    "tool.squadBuilder.desc": {
        text: "Build a squad, see what it covers",
        description: "One-line blurb under the squad builder. 'Covers' means which roles and answers the squad has.",
    },
} satisfies MessageMap;

// `dynamic`: these keys are stored on a registry/constants entry and resolved
// by the consuming component as `t(item.labelKey)`, so the extractor has no
// literal call site to match them against.
export const { keys } = defineMessages({ namespace, messages, dynamic: true });
