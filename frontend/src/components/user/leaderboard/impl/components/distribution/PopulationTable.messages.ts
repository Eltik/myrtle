import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.population.col.players": {
        text: "Players",
        description: "Column header in a population table: how many players sit on this row. Narrow column.",
    },
    "leaderboard.population.col.share": {
        text: "Share",
        description: "Column header in a population table: this row's players as a percentage of everyone counted. Narrow column.",
    },
    "leaderboard.population.col.atOrAbove": {
        text: "At or above",
        description: "Column header in a population table: the percentage of everyone counted who sit on this row or any higher row. Narrow column.",
    },
    "leaderboard.population.you": {
        text: "You",
        description: "Small badge on the table row where the signed-in viewer sits. Very short.",
    },
    "leaderboard.population.atOrAboveLine": {
        text: "{share} at or above",
        description: "Small line under a row's label on narrow screens, where the 'At or above' column is hidden: the percentage on this row or any higher row. {share} is a formatted percentage.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
