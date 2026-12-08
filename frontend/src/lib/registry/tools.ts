import type { messages as toolMessages } from "#/lib/registry/tools.messages";

export type ToolIconName =
    | "chart"
    | "calc"
    | "star"
    | "dice"
    | "cake"
    | "pack"
    | "search"
    | "trophy"
    | "users"
    | "user"
    | "history"
    | "tiers"
    | "heart"
    | "list-todo"
    | "shield"
    | "crosshair"
    | "map"
    | "calendar-clock"
    | "book"
    | "grid"
    | "music"
    | "squad"
    | "newspaper"
    | "shirt"
    | "ticket"
    | "flag"
    | "percent"
    | "dices"
    | "quiz"
    | "silhouette";

/** The header dropdown a tool sits in: Tools, Future Content, Fun or Gacha. */
export type ToolCategory = "calculator" | "future" | "fun" | "gacha";

/**
 * A key in `tools.messages.ts`. This module has no React, so it cannot resolve
 * text itself; it carries keys and the rendering component calls `t()`.
 */
export type ToolMessageKey = keyof typeof toolMessages & string;

export interface ITool {
    id: string;
    href: string;
    labelKey: ToolMessageKey;
    descKey: ToolMessageKey;
    icon: ToolIconName;
    category: ToolCategory;
    keywords: string[];
}

export function modKey(isMac: boolean): string {
    return isMac ? "⌘" : "Ctrl";
}

export const TOOLS: ITool[] = [
    {
        id: "recruitment",
        href: "/tools/recruitment",
        labelKey: "tool.recruitment.label",
        descKey: "tool.recruitment.desc",
        icon: "calc",
        category: "calculator",
        keywords: ["recruit", "tag", "calculator", "hire"],
    },
    {
        id: "planner",
        href: "/tools/planner",
        labelKey: "tool.planner.label",
        descKey: "tool.planner.desc",
        icon: "list-todo",
        category: "calculator",
        keywords: ["plan", "planner", "promotion", "skill", "module", "target"],
    },
    {
        id: "dps",
        href: "/tools/dps",
        labelKey: "tool.dps.label",
        descKey: "tool.dps.desc",
        icon: "chart",
        category: "calculator",
        keywords: ["damage", "dps", "chart", "skill", "curve", "calculator"],
    },
    {
        id: "hps",
        href: "/tools/hps",
        labelKey: "tool.hps.label",
        descKey: "tool.hps.desc",
        icon: "heart",
        category: "calculator",
        keywords: ["healing", "hps", "heal", "medic", "chart", "skill", "curve", "calculator"],
    },
    {
        id: "squad-builder",
        href: "/tools/squad-builder",
        labelKey: "tool.squadBuilder.label",
        descKey: "tool.squadBuilder.desc",
        icon: "squad",
        category: "calculator",
        keywords: ["squad", "team", "builder", "coverage", "synergy", "deploy", "dp", "lineup", "share"],
    },
    {
        id: "randomizer",
        href: "/tools/randomizer",
        labelKey: "tool.randomizer.label",
        descKey: "tool.randomizer.desc",
        icon: "dice",
        category: "fun",
        keywords: ["random", "squad", "pick", "roll"],
    },
    {
        id: "birthdays",
        href: "/tools/birthdays",
        labelKey: "tool.birthdays.label",
        descKey: "tool.birthdays.desc",
        icon: "cake",
        category: "fun",
        keywords: ["birthday", "operator", "track"],
    },
    {
        id: "operator-quiz",
        href: "/tools/operator-quiz",
        labelKey: "tool.operatorQuiz.label",
        descKey: "tool.operatorQuiz.desc",
        icon: "quiz",
        category: "fun",
        keywords: ["quiz", "name", "operators", "game", "guess", "memory", "challenge", "chibi", "timer"],
    },
    {
        id: "silhouette-quiz",
        href: "/tools/silhouette-quiz",
        labelKey: "tool.silhouetteQuiz.label",
        descKey: "tool.silhouetteQuiz.desc",
        icon: "silhouette",
        category: "fun",
        keywords: ["silhouette", "shadow", "outline", "who's that", "guess", "quiz", "game", "art", "name"],
    },
    {
        id: "grids",
        href: "/grids",
        labelKey: "tool.grids.label",
        descKey: "tool.grids.desc",
        icon: "grid",
        category: "fun",
        keywords: ["grid", "grids", "favorites", "about me", "template", "bingo", "chart", "board"],
    },
    {
        id: "future-skins",
        href: "/future/skins",
        labelKey: "tool.futureSkins.label",
        descKey: "tool.futureSkins.desc",
        icon: "shirt",
        category: "future",
        keywords: ["skins", "outfits", "originite", "prime", "op", "budget", "planner", "upcoming", "cn", "en", "release"],
    },
    {
        id: "future-pulls",
        href: "/future/pulls",
        labelKey: "tool.futurePulls.label",
        descKey: "tool.futurePulls.desc",
        icon: "ticket",
        category: "future",
        keywords: ["pulls", "orundum", "headhunting", "permits", "budget", "planner", "savings", "banner", "gacha", "upcoming", "release"],
    },
    {
        id: "future-events",
        href: "/future/events",
        labelKey: "tool.futureEvents.label",
        descKey: "tool.futureEvents.desc",
        icon: "flag",
        category: "future",
        keywords: ["events", "banners", "upcoming", "cn", "en", "schedule", "lag", "release", "when"],
    },
    {
        id: "future-calendar",
        href: "/future/calendar",
        labelKey: "tool.futureCalendar.label",
        descKey: "tool.futureCalendar.desc",
        icon: "calendar-clock",
        category: "future",
        keywords: ["calendar", "month", "schedule", "events", "banners", "skins", "upcoming", "release"],
    },
    {
        id: "gacha-odds",
        href: "/gacha/odds",
        labelKey: "tool.gachaOdds.label",
        descKey: "tool.gachaOdds.desc",
        icon: "percent",
        category: "gacha",
        keywords: ["odds", "chance", "rates", "probability", "pity", "rate-up", "potential", "copies", "gacha", "headhunting"],
    },
    {
        id: "gacha-simulator",
        href: "/gacha/simulator",
        labelKey: "tool.gachaSimulator.label",
        descKey: "tool.gachaSimulator.desc",
        icon: "dices",
        category: "gacha",
        keywords: ["simulator", "simulate", "roll", "pull", "ten-pull", "banner", "gacha", "headhunting", "pity"],
    },
];

export function toolsInCategory(category: ToolCategory): ITool[] {
    return TOOLS.filter((tool) => tool.category === category);
}
