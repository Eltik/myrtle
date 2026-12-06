import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.population.updated": {
        text: "Updated {when}",
        description: "Freshness line on a population view of the leaderboard. {when} is a relative time such as '3 hours ago'.",
    },
    "leaderboard.population.scope": {
        text: "Counts players with Show on leaderboards turned on. Rebuilt once a day.",
        description: "Muted line at the foot of a population view's header. 'Show on leaderboards' is the name of a privacy setting; keep it as the setting is labelled.",
    },
    "leaderboard.population.pending.title": {
        text: "No numbers yet",
        description: "Empty-state heading on a population view before the daily job that counts players has run for the first time.",
    },
    "leaderboard.population.pending.body": {
        text: "These counts are rebuilt once a day and the first run has not finished. Check back tomorrow.",
        description: "Empty-state text under 'No numbers yet' on a population view of the leaderboard.",
    },
    "leaderboard.population.none.title": {
        text: "Nobody to count here",
        description: "Empty-state heading on a population view when the daily count has run but no player matches, usually because of the server filter.",
    },
    "leaderboard.population.none.body": {
        text: "No player with Show on leaderboards turned on has records for this mode on the selected server.",
        description: "Empty-state text under 'Nobody to count here'. 'Show on leaderboards' is the name of a privacy setting.",
    },
    "leaderboard.population.none.allServers": {
        text: "Show all servers",
        description: "Button in the empty state that clears the server filter.",
    },
    "leaderboard.population.loadFailed.roguelike": {
        text: "Couldn't load the Integrated Strategies counts.",
        description: "Failure line in place of the Integrated Strategies population view, beside a Try again button.",
    },
    "leaderboard.population.loadFailed.crisis": {
        text: "Couldn't load the Contingency Contract counts.",
        description: "Failure line in place of the Contingency Contract population view, beside a Try again button.",
    },
    "leaderboard.population.signedOut": {
        text: "Sign in to see your own row marked.",
        description: "Muted note on a population view for a signed-out visitor: signed-in players see the row they sit on highlighted.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
