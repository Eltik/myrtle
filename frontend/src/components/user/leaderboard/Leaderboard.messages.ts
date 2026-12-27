import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.breadcrumb.label": {
        text: "Breadcrumb",
        description: "Used in 2 places: (1) Accessible name of the breadcrumb <nav> above the leaderboard. (2) Accessible name of the breadcrumb <nav> above the user-search heading.",
    },
    "leaderboard.breadcrumb.doctors": {
        text: "Players",
        description:
            "Used in 4 places: (1) First breadcrumb crumb, the section that lists players. 'Player' is the site's term; the game itself says 'Doctor'. (2) Column header in a population table: how many players sit on this row. Narrow column. (3) Label of the vertical axis of the difficulty chart: a count of players. (4) Label under the number of players counted for the selected theme. Narrow tile.",
    },
    "leaderboard.breadcrumb.current": {
        text: "Leaderboard",
        description: "Last breadcrumb crumb, naming the current page.",
    },
    "leaderboard.showing": {
        text: "Showing {start}-{end} of {count, number} {count, plural, one {player} other {players}}",
        description: "Range summary in the table footer. {start} and {end} are the first and last row numbers on this page, {count} the number of players matching the filters.",
    },
    "leaderboard.showingHolders": {
        text: "Showing {start}-{end} of {count, number} {count, plural, one {holder} other {holders}}",
        description: "Range summary in the table footer of the inventory view. {start} and {end} are the first and last row numbers on this page, {count} the number of players holding the item.",
    },
    "leaderboard.loadFailed.players": {
        text: "Couldn't load the leaderboard.",
        description: "Failure line in place of the ranked table when the page of players could not be fetched (network or server error), above a Try again button.",
    },
    "leaderboard.loadFailed.holders": {
        text: "Couldn't load the holders of this item.",
        description: "Failure line in place of the inventory-ranked table when the page of item holders could not be fetched, above a Try again button.",
    },
    "leaderboard.loadFailed.movers": {
        text: "Couldn't load the biggest movers.",
        description: "Failure line in place of the sidebar card listing the players whose rank rose most, beside a Try again button.",
    },
    "leaderboard.loadFailed.items": {
        text: "Couldn't load the item list.",
        description: "Failure line in place of the sidebar card listing the most-held items, when the item catalog or item names failed to load, beside a Try again button.",
    },
    "leaderboard.loadFailed.standing": {
        text: "Couldn't load your standing.",
        description: "Failure line in place of the sidebar card with the signed-in player's own rank, beside a Try again button.",
    },
    "leaderboard.view.label": {
        text: "Leaderboard view",
        description: "Accessible name of the tab strip that switches the leaderboard page between the ranked table and the population views.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
