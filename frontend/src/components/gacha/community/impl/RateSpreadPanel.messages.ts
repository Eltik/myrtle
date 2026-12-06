import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "gacha";

export const messages = {
    "community.spread.title": {
        text: "Rate spread",
        description: "Heading of the panel showing how players' own 6-star and 5-star rates are spread out.",
    },
    "community.spread.counted": {
        text: "{count, plural, one {# player} other {# players}} with {min, number}+ pulls",
        description: "Meta text beside the heading: how many players the spread counts and the pull minimum to be counted.",
    },
    "community.spread.sixStar": {
        text: "6-star rate per player",
        description: "Heading of the histogram of players' own 6-star rates.",
    },
    "community.spread.fiveStar": {
        text: "5-star rate per player",
        description: "Heading of the histogram of players' own 5-star rates.",
    },
    "community.spread.lowest": {
        text: "Lowest",
        description: "Label under the lowest rate among counted players. Narrow tile.",
    },
    "community.spread.median": {
        text: "Median",
        description: "Label under the middle rate among counted players. Narrow tile.",
    },
    "community.spread.highest": {
        text: "Highest",
        description: "Label under the highest rate among counted players. Narrow tile.",
    },
    "community.spread.axisY": {
        text: "Players",
        description: "Small label above the histogram's vertical axis: the number of players per bar.",
    },
    "community.spread.bucket": {
        text: "{from} to {to}",
        description: "One histogram bar's rate range, e.g. '2.50% to 2.75%'. The lower edge is included, the upper excluded.",
    },
    "community.spread.bucketTooltip": {
        text: "{from} to {to}: {count, plural, one {# player} other {# players}}",
        description: "Tooltip over one histogram bar.",
    },
    "community.spread.a11y": {
        text: "{title}: {count, plural, one {# player} other {# players}}, lowest {min}, median {median}, highest {max}.",
        description: "Accessible name of a histogram. {title} is the histogram heading; the rest are formatted rates.",
    },
    "community.spread.numbers": {
        text: "Show the numbers",
        description: "Disclosure under a histogram that opens a table of every bar's range and player count.",
    },
    "community.spread.col.range": {
        text: "Rate",
        description: "Header of the range column in the histogram's number table.",
    },
    "community.spread.col.players": {
        text: "Players",
        description: "Header of the count column in the histogram's number table.",
    },
    "community.spread.you.rate": {
        text: "Your rate: {rate}",
        description: "The viewer's own rate for this rarity. {rate} is a formatted percentage.",
    },
    "community.spread.you.rank": {
        text: "Higher than {below, number} of {counted, number} {counted, plural, one {player} other {players}} · Top {top}",
        description: "The viewer's placement. {below}: counted players with a strictly lower rate; {counted}: everyone counted; {top}: share at or above the viewer, formatted percentage. Keep the middle dot.",
    },
    "community.spread.you.rankUnder": {
        text: "Higher than {below, number} of {counted, number} {counted, plural, one {player} other {players}} · Top <{top}",
        description: "The viewer's placement when their top share is smaller than {top}, the smallest share printed (0.1%). Same as the plain placement line, with '<' meaning 'less than'. Keep the middle dot.",
    },
    "community.spread.you.unplaced": {
        text: "From {pulls, plural, one {# pull} other {# pulls}}. Placement needs {min, number} pulls.",
        description: "Shown under the viewer's rate when they have fewer pulls than the minimum, so they get no rank. {pulls}: their counted pulls; {min}: the minimum.",
    },
    "community.spread.you.excluded": {
        text: "You are not counted in this spread because of your {settings}.",
        description: "Shown under the viewer's own rate when their sharing settings keep them out of the counted players, so they get no rank. {settings} is a link reading 'privacy settings'.",
    },
    "community.spread.you.excluded.settings": {
        text: "privacy settings",
        description: "Link text inside 'You are not counted in this spread because of your {settings}.', opening the settings page. Lower case, mid-sentence.",
    },
    "community.spread.you.rankOver": {
        text: "Higher than {below, number} of {counted, number} {counted, plural, one {player} other {players}} · Top >{top}",
        description: "The viewer's placement when their top share is above {top}, the largest share printed below 100% (99.9%). '>' means 'more than'. Keep the middle dot.",
    },
    "community.spread.you.markerRate": {
        text: "Your rate",
        description: "Label on the chart line marking the viewer's own rate when they are not one of the counted players: the line shows where their rate falls, not that they are in that bar.",
    },
    "community.spread.you.marker": {
        text: "You",
        description: "Label on the chart line marking the viewer's own rate. Very short.",
    },
    "community.spread.caveat.window": {
        text: "Only about the last 90 days of pulls are available per sync.",
        description: "Caveat under the rate spread: the game's pull history only reaches back about 90 days each time a player syncs.",
    },
    "community.spread.caveat.starter": {
        text: "Starter-banner pulls are left out.",
        description: "Caveat under the rate spread: pulls on the beginner banner are not counted, because its rates differ.",
    },
    "community.spread.caveat.scope": {
        text: "Counts players with Show on leaderboards turned on.",
        description: "Caveat under the rate spread. 'Show on leaderboards' is the name of a privacy setting; keep it as the setting is labelled.",
    },
    "community.spread.empty": {
        text: "No player has {min, number} pulls counted yet, so there is no spread to show.",
        description: "Empty state of the rate spread panel. {min} is the pull minimum.",
    },
    "community.spread.error": {
        text: "Couldn't load the rate spread.",
        description: "Failure line in place of the rate spread panel, beside a Try again button.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
