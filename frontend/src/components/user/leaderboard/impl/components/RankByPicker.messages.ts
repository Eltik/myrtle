import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.rankBy.aria": {
        text: "Choose what to rank by",
        description: "Accessible name of the 'Rank by' control.",
    },
    "leaderboard.rankBy.search.placeholder": {
        text: "Search scores and items…",
        description: "Placeholder of the search box inside the 'Rank by' picker.",
    },
    "leaderboard.rankBy.search.label": {
        text: "Search rankings",
        description: "Accessible label of the search box inside the 'Rank by' picker.",
    },
    "leaderboard.rankBy.group.items.hint": {
        text: "Type to search all {count, number} items",
        description: "Hint under the Inventory group heading before the user searches. {count} is how many distinct items at least one player holds.",
    },
    "leaderboard.rankBy.holders": {
        text: "{count, number} {count, plural, one {holder} other {holders}}",
        description: "Used in 2 places: (1) Holder count shown next to each item in the picker. {count} is the number of players holding the item. (2) Holder count on each row of the 'Most held' card. {count} is the number of players holding the item.",
    },
    "leaderboard.rankBy.held": {
        text: "{total} held",
        description: "Follows the holder count next to each item in the picker, after a separator: how much of the item every ranked player holds together. {total} is a compact number like 544.8k.",
    },
    "leaderboard.rankBy.line.title": {
        text: "{holders, number} of {population, number} players hold {total, number} in all, {share}",
        description: "Hover text and screen-reader reading of an item's line in the picker. {holders} hold the item, {population} is every visible player, {total} is their holdings summed, {share} is the percentage already formatted.",
    },
    "leaderboard.rankBy.empty": {
        text: "Nothing matches.",
        description: "Shown in the picker when the search matches neither a score metric nor an item.",
    },
    "leaderboard.rankBy.loadFailed": {
        text: "Couldn't load the item list.",
        description: "Failure line in the 'Rank by' picker's Inventory group, in place of the item list, when the item catalog or item names failed to load, beside a Try again button. The score metrics above it still work.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
