import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.roguelike.title": {
        text: "Integrated Strategies clears",
        description: "Heading of the Integrated Strategies population view on the leaderboard page.",
    },
    "leaderboard.roguelike.blurb": {
        text: "How many players have cleared each difficulty, counted once per player at the highest difficulty they cleared.",
        description: "One-sentence explanation under the Integrated Strategies population heading.",
    },
    "leaderboard.roguelike.theme.label": {
        text: "Theme",
        description: "Accessible name of the row of buttons that picks an Integrated Strategies theme (season).",
    },
    "leaderboard.roguelike.theme.short": {
        text: "IS{number}",
        description: "Short name of an Integrated Strategies theme by its number, e.g. 'IS6'. Sits on a small button. {number} is a number.",
    },
    "leaderboard.roguelike.theme.full": {
        text: "IS{number}: {name}",
        description: "Accessible name of a theme button: its number and full name, e.g. 'IS6: Sui's Garden of Grotesqueries'. {name} comes from game data.",
    },
    "leaderboard.roguelike.theme.unnumbered": {
        text: "Integrated Strategies",
        description: "Fallback label for a theme the site cannot number and has no name for.",
    },
    "leaderboard.roguelike.ending.label": {
        text: "Ending",
        description: "Accessible name of the row of buttons that picks which ending the counts are for.",
    },
    "leaderboard.roguelike.ending.any": {
        text: "Any ending",
        description: "Ending button: count each player at their highest difficulty over every ending.",
    },
    "leaderboard.roguelike.ending.unnamed": {
        text: "Ending {number}",
        description: "Fallback label for an ending the game data has no name for. {number} is its position in the list, from 1.",
    },
    "leaderboard.roguelike.stat.players": {
        text: "Players",
        description: "Label under the number of players counted for the selected theme. Narrow tile.",
    },
    "leaderboard.roguelike.stat.cleared": {
        text: "Cleared",
        description: "Label under the number of players with at least one clear of the selected ending (or any ending). Narrow tile.",
    },
    "leaderboard.roguelike.stat.share": {
        text: "{share} of players",
        description: "Small note beside a count in the header: that count as a share of the theme's players. {share} is a formatted percentage.",
    },
    "leaderboard.roguelike.col.difficulty": {
        text: "Difficulty",
        description: "Header of the table column listing difficulty levels. Narrow column.",
    },
    "leaderboard.roguelike.you.grade": {
        text: "Your highest difficulty cleared: {grade}.",
        description: "First fact in the signed-in viewer's box. {grade} is a difficulty number.",
    },
    "leaderboard.roguelike.stat.noClearRecorded": {
        text: "No clear recorded",
        description: "Label under the number of players with no normal-mode clear of the selected ending (or any ending) on record. Narrow tile.",
    },
    "leaderboard.roguelike.noClearNote": {
        text: "No clear recorded includes players who have not played this theme.",
        description: "One muted line under the header tiles explaining the 'No clear recorded' count: every synced player is counted for every theme.",
    },
    "leaderboard.roguelike.shareNote.any": {
        text: "Shares below are out of the {cleared, number} {cleared, plural, one {player} other {players}} who cleared this theme.",
        description: "Muted line above the difficulty table naming the denominator of its percentages. {cleared}: players with any normal-mode clear of the theme.",
    },
    "leaderboard.roguelike.shareNote.ending": {
        text: "Shares below are out of the {cleared, number} {cleared, plural, one {player} other {players}} who cleared {ending}.",
        description: "Muted line above the difficulty table naming the denominator of its percentages. {cleared}: players who cleared the ending; {ending} is its name from game data.",
    },
    "leaderboard.roguelike.caption": {
        text: "{theme}, {ending}: players who cleared, by highest difficulty",
        description: "Screen-reader caption of the table. {theme} is the theme label, {ending} the ending name or 'Any ending'. Rows only count players with a clear.",
    },
    "leaderboard.roguelike.you.higher.any": {
        text: "{higher, number} of {cleared, number} {cleared, plural, one {player} other {players}} who cleared this theme did so at a higher difficulty, and {same, number} {same, plural, one {has} other {have}} difficulty {grade} as their best.",
        description: "Viewer fact, any ending. {higher}: players whose best is above the viewer's; {cleared}: players with any clear of the theme; {same}: players whose best equals the viewer's, the viewer among them when counted; {grade}: the viewer's difficulty.",
    },
    "leaderboard.roguelike.you.higher.ending": {
        text: "{higher, number} of {cleared, number} {cleared, plural, one {player} other {players}} who cleared {ending} did so at a higher difficulty, and {same, number} {same, plural, one {has} other {have}} difficulty {grade} as their best.",
        description: "Viewer fact for one ending. {ending} is its name from game data; {higher}, {cleared}, {same} and {grade} as in the any-ending version, counted for this ending.",
    },
    "leaderboard.roguelike.you.top.any": {
        text: "{share} of the players who cleared this theme are at your difficulty or above.",
        description: "Viewer fact, any ending. {share} is a formatted percentage out of the counted players with any clear of the theme, the viewer among them.",
    },
    "leaderboard.roguelike.you.top.ending": {
        text: "{share} of the players who cleared {ending} are at your difficulty or above.",
        description: "Viewer fact for one ending. {ending} is its name from game data; {share} a formatted percentage out of the counted players who cleared it, the viewer among them.",
    },
    "leaderboard.roguelike.you.higherOutside.any": {
        text: "{higher, number} of the {cleared, number} counted {cleared, plural, one {player} other {players}} who cleared this theme did so at a higher difficulty.",
        description: "Fact for a viewer who is not part of the counts. {higher}: counted players whose best is above the viewer's; {cleared}: counted players with any clear. 'Counted' makes clear the viewer is not one of them.",
    },
    "leaderboard.roguelike.you.higherOutside.ending": {
        text: "{higher, number} of the {cleared, number} counted {cleared, plural, one {player} other {players}} who cleared {ending} did so at a higher difficulty.",
        description: "Same as the any-ending version for one ending. {ending} is its name from game data.",
    },
    "leaderboard.roguelike.empty.back": {
        text: "Show any ending",
        description: "Button under 'Nobody has cleared ... yet' that switches the table back to every ending.",
    },
    "leaderboard.roguelike.you.gradeEnding": {
        text: "Your highest difficulty cleared with {ending}: {grade}.",
        description: "Viewer fact while one ending is selected. {ending} is the ending's name from game data, {grade} the highest difficulty the viewer cleared it on.",
    },
    "leaderboard.roguelike.you.noneAny": {
        text: "You have no clear of any ending on record. {cleared, number} of the {population, number} {population, plural, one {player} other {players}} counted for this theme {cleared, plural, one {has one} other {have one}}.",
        description: "Viewer's box with no clear of the theme on record. {cleared}: counted players with a clear; {population}: the players counted for this theme (the page header explains who is counted).",
    },
    "leaderboard.roguelike.you.noneEnding": {
        text: "You have no clear of {ending} on record. {cleared, number} of the {population, number} {population, plural, one {player} other {players}} counted for this theme {cleared, plural, one {has one} other {have one}}.",
        description: "Viewer's box with no clear of the selected ending on record. {ending} is its name from game data; {cleared} and {population} as in the any-ending version.",
    },
    "leaderboard.roguelike.you.notCounted": {
        text: "Your own result is not part of these counts: they only cover players who have Show on leaderboards turned on, on the selected server.",
        description: "Shown to a signed-in viewer who is outside the counted players (the setting is off, or the page is filtered to another server). 'Show on leaderboards' is the name of a privacy setting.",
    },
    "leaderboard.roguelike.empty.ending": {
        text: "No counted player has cleared {ending} yet.",
        description: "Shown in place of the difficulty table when no counted player has cleared the selected ending. {ending} is its name from game data.",
    },
    "leaderboard.roguelike.empty.theme": {
        text: "No counted player has cleared this theme yet.",
        description: "Shown in place of the difficulty table when no counted player has cleared any ending of the theme.",
    },
    "leaderboard.roguelike.chart.a11y": {
        text: "{theme}, {ending}: line chart of the {cleared, number} {cleared, plural, one {player} other {players}} who cleared, by highest difficulty cleared. The most, {peakUsers, number}, stopped at difficulty {peak}.",
        description: "Screen-reader summary of the difficulty chart. {theme} is the theme label, {ending} the ending name or 'Any ending', {peak} the difficulty number with the most players, {peakUsers} that count.",
    },
    "leaderboard.roguelike.chart.axisX": {
        text: "Highest difficulty cleared",
        description: "Label under the horizontal axis of the difficulty chart.",
    },
    "leaderboard.roguelike.chart.axisY": {
        text: "Players",
        description: "Label of the vertical axis of the difficulty chart: a count of players.",
    },
    "leaderboard.roguelike.chart.pick": {
        text: "Difficulty to inspect",
        description: "Accessible name of the row of difficulty buttons under the chart; pressing one shows that difficulty's numbers.",
    },
    "leaderboard.roguelike.chart.point": {
        text: "Difficulty {grade}: {count, number} {count, plural, one {player} other {players}}",
        description: "Tooltip on a chart point and accessible name of a difficulty button. {grade} is the difficulty number, {count} the players whose highest clear is that difficulty.",
    },
    "leaderboard.roguelike.chart.pointYou": {
        text: "Difficulty {grade}: {count, number} {count, plural, one {player} other {players}}, your highest clear",
        description: "Tooltip and accessible name of the difficulty that is the signed-in viewer's own highest clear. {grade} is the difficulty number, {count} the players whose highest clear is that difficulty, the viewer included.",
    },
    "leaderboard.roguelike.detail.title": {
        text: "Difficulty {grade}",
        description: "Heading of the panel with the numbers of the difficulty selected on the chart.",
    },
    "leaderboard.roguelike.detail.hint": {
        text: "Select another difficulty on the chart to compare.",
        description: "Muted hint beside the selected difficulty's heading. The chart points and the numbers under it are clickable.",
    },
    "leaderboard.roguelike.detail.here": {
        text: "Highest clear here",
        description: "Label of a count: players whose highest cleared difficulty is exactly the selected one. Short.",
    },
    "leaderboard.roguelike.detail.orHigher": {
        text: "This difficulty or higher",
        description: "Label of a count: players who cleared the selected difficulty or a higher one. Short.",
    },
    "leaderboard.roguelike.detail.higher": {
        text: "Higher difficulties",
        description: "Label of a count: players who cleared a difficulty above the selected one. Short.",
    },
    "leaderboard.roguelike.detail.ofCleared.any": {
        text: "{share} of players who cleared",
        description: "Small note beside a count in the selected-difficulty panel, any-ending view: that count as a share of the players with any clear of the theme. {share} is a formatted percentage.",
    },
    "leaderboard.roguelike.detail.ofCleared.ending": {
        text: "{share} of players who cleared {ending}",
        description: "Small note beside a count in the selected-difficulty panel, single-ending view: that count as a share of the players who cleared that ending. {share} is a formatted percentage; {ending} is the ending's name from game data.",
    },
    "leaderboard.roguelike.numbers": {
        text: "Show the numbers",
        description: "Disclosure under the difficulty chart that opens a table of every difficulty's player count and shares.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
