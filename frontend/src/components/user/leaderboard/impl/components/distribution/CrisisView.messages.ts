import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "user";

export const messages = {
    "leaderboard.crisis.title": {
        text: "Contingency Contract medals",
        description: "Heading of the Contingency Contract population view on the leaderboard page.",
    },
    "leaderboard.crisis.blurb": {
        text: "How many participants reached each medal threshold, counted once per player at the highest medal they hold. Medals mark a threshold reached, not an exact score.",
        description: "Explanation under the Contingency Contract population heading.",
    },
    "leaderboard.crisis.season.picker": {
        text: "Season",
        description: "Label above the menu that picks a Contingency Contract season; it also names the menu for screen readers.",
    },
    "leaderboard.crisis.family.crisisv2": {
        text: "Contingency Contract Battleplan",
        description: "Game mode name: the Battleplan version of Contingency Contract. Group heading in the season menu and fallback season label.",
    },
    "leaderboard.crisis.family.recalrune": {
        text: "Holographic Combat Matrix",
        description: "Game mode name. Group heading in the season menu and fallback season label.",
    },
    "leaderboard.crisis.family.rune": {
        text: "Contingency Contract",
        description: "Game mode name: the original Contingency Contract. Group heading in the season menu and fallback season label.",
    },
    "leaderboard.crisis.season.numbered": {
        text: "{family} #{number}",
        description: "Season label when the game data gives no season name: the mode name and season number, e.g. 'Holographic Combat Matrix #1'.",
    },
    "leaderboard.crisis.participants": {
        text: "{count, plural, one {# participant} other {# participants}}",
        description: "Count beside the season heading: players holding at least one medal of the season.",
    },
    "leaderboard.crisis.stage": {
        text: "Stage {number}",
        description: "Heading over one stage's medal ladder when a season has several. {number} counts from 1.",
    },
    "leaderboard.crisis.col.reached": {
        text: "Reached at least",
        description: "Header of the table column listing medal thresholds. Each row is the minimum the medal requires.",
    },
    "leaderboard.crisis.band.risk": {
        text: "Risk {threshold}+",
        description: "A medal band in the original Contingency Contract: reached risk {threshold} or higher. Narrow column.",
    },
    "leaderboard.crisis.band.score": {
        text: "{threshold, number}+",
        description: "A medal band in a score-based contract mode: reached a score of {threshold} or higher. Narrow column, the header already says 'Reached at least'.",
    },
    "leaderboard.crisis.band.belowRisk": {
        text: "Below risk {threshold}",
        description: "Last row: participants of the season who did not reach the first medal's risk on this stage. Narrow column.",
    },
    "leaderboard.crisis.band.belowScore": {
        text: "Below {threshold, number}",
        description: "Last row: participants of the season who did not reach the first medal's score on this stage. Narrow column.",
    },
    "leaderboard.crisis.band.noMedal": {
        text: "No medal",
        description: "Last row when the ladder has no first threshold to name: participants holding no medal of this stage.",
    },
    "leaderboard.crisis.band.trimmed": {
        text: "Trimmed",
        description: "Badge on the band of the trimmed (gold-edged) medal, the top medal of a ladder. Very short.",
    },
    "leaderboard.crisis.caption": {
        text: "{season}, {stage}: participants by highest medal reached",
        description: "Screen-reader caption of one ladder's table. {season} is the season label, {stage} 'Stage 1' or the like.",
    },
    "leaderboard.crisis.captionSingle": {
        text: "{season}: participants by highest medal reached",
        description: "Screen-reader caption of the table when a season has one ladder. {season} is the season label.",
    },
    "leaderboard.crisis.you.reached": {
        text: "You reached {unit, select, risk {risk {threshold}+} other {{threshold, number}+}}. {higher, number} of {participants, number} {participants, plural, one {participant} other {participants}} reached a higher medal.",
        description: "Viewer's line under a ladder. {unit} is 'risk' for the original Contingency Contract, whose medals are earned by risk (reads 'risk 18+'), and 'score' otherwise (reads '600+'); {threshold} is the medal's minimum. {higher}: players in higher bands; {participants}: everyone counted for the season.",
    },
    "leaderboard.crisis.you.top": {
        text: "You reached {unit, select, risk {risk {threshold}+} other {{threshold, number}+}}, the top medal of this ladder. {same, number} of {participants, number} {participants, plural, one {participant} other {participants}} hold it.",
        description:
            "Viewer's line when they hold the ladder's highest medal. {unit} is 'risk' for the original Contingency Contract, whose medals are earned by risk (reads 'risk 18+'), and 'score' otherwise (reads '600+'); {threshold} is the medal's minimum. {same}: counted players holding it; {participants}: everyone counted for the season.",
    },
    "leaderboard.crisis.season.metaNamed": {
        text: "{family} · {count, plural, one {# participant} other {# participants}}",
        description: "Line under a named season's heading: its game mode and how many players hold at least one medal of the season. Keep the middle dot.",
    },
    "leaderboard.crisis.you.belowRisk": {
        text: "You took part in this season but stayed below risk {threshold} here. {higher, number} of {participants, number} {participants, plural, one {participant} other {participants}} reached it.",
        description: "Viewer's line when they hold a medal of the season but none of this ladder's threshold medals. {threshold}: the first medal's risk; {higher}: participants holding a threshold medal here; {participants}: everyone holding any medal of the season.",
    },
    "leaderboard.crisis.you.belowScore": {
        text: "You took part in this season but stayed below {threshold, number} here. {higher, number} of {participants, number} {participants, plural, one {participant} other {participants}} reached it.",
        description: "Same as the risk version for score-based modes. {threshold}: the first medal's score.",
    },
    "leaderboard.crisis.you.belowNone": {
        text: "You took part in this season but hold none of this ladder's medals.",
        description: "Viewer's line when they hold a medal of the season but none of this ladder's, and the ladder has no first threshold to name.",
    },
    "leaderboard.crisis.you.absent": {
        text: "You have no medal from this season on record, so you are not counted among its participants.",
        description: "Viewer's line when the signed-in viewer holds no earned medal of the selected season. Participants are players holding any medal of the season.",
    },
    "leaderboard.crisis.you.notCounted": {
        text: "Your own medals are not part of these counts: they only cover players who have Show on leaderboards turned on, on the selected server.",
        description: "Shown to a signed-in viewer outside the counted players (the setting is off, or the page is filtered to another server). 'Show on leaderboards' is the name of a privacy setting.",
    },
    "leaderboard.crisis.you.absentOutside": {
        text: "You have no medal from this season on record.",
        description: "Viewer's line, for a viewer outside the counted players, when they hold no earned medal of the selected season.",
    },
    "leaderboard.crisis.you.reachedOutside": {
        text: "You reached {unit, select, risk {risk {threshold}+} other {{threshold, number}+}}. {higher, number} of the {participants, number} counted {participants, plural, one {participant} other {participants}} reached a higher medal.",
        description:
            "Viewer's line for a viewer outside the counted players. {unit} is 'risk' for the original Contingency Contract, whose medals are earned by risk (reads 'risk 18+'), and 'score' otherwise (reads '600+'); {threshold} is the medal's minimum. {higher}: counted participants in higher bands; {participants}: every counted participant.",
    },
    "leaderboard.crisis.you.topOutside": {
        text: "You reached {unit, select, risk {risk {threshold}+} other {{threshold, number}+}}, the top medal of this ladder. {same, number} of the {participants, number} counted {participants, plural, one {participant} other {participants}} hold it.",
        description:
            "Viewer's line for a viewer outside the counted players who holds the ladder's highest medal. {unit} is 'risk' for the original Contingency Contract, whose medals are earned by risk (reads 'risk 18+'), and 'score' otherwise (reads '600+'); {threshold} is the medal's minimum. {same}: counted participants holding it.",
    },
    "leaderboard.crisis.you.belowRiskOutside": {
        text: "You took part in this season but stayed below risk {threshold} here. {higher, number} of the {participants, number} counted {participants, plural, one {participant} other {participants}} reached it.",
        description: "Viewer's line for a viewer outside the counted players who holds a season medal but none of this ladder's threshold medals. {threshold}: the first medal's risk.",
    },
    "leaderboard.crisis.you.belowScoreOutside": {
        text: "You took part in this season but stayed below {threshold, number} here. {higher, number} of the {participants, number} counted {participants, plural, one {participant} other {participants}} reached it.",
        description: "Same as the risk version for score-based modes. {threshold}: the first medal's score.",
    },
    "leaderboard.crisis.chart.a11y": {
        text: "{caption}, as a line chart. The most, {peakUsers, number}, stopped at {peak}.",
        description: "Screen-reader summary of a medal-band chart. {caption} is the chart's title, such as 'Season name: participants by highest medal reached'; {peak} the band label with the most participants, such as '620+'; {peakUsers} that count.",
    },
    "leaderboard.crisis.chart.axisX": {
        text: "Highest medal threshold reached",
        description: "Label under the horizontal axis of a medal-band chart.",
    },
    "leaderboard.crisis.chart.axisY": {
        text: "Participants",
        description: "Label of the vertical axis of a medal-band chart: a count of season participants.",
    },
    "leaderboard.crisis.chart.pick": {
        text: "Medal band to inspect",
        description: "Accessible name of the row of band buttons under a medal-band chart; pressing one shows that band's numbers.",
    },
    "leaderboard.crisis.chart.point": {
        text: "{band}: {count, number} {count, plural, one {participant} other {participants}}",
        description: "Tooltip on a chart point and accessible name of a band button. {band} is the band label, such as '600+', 'Risk 18+' or 'Below 300'; {count} the participants whose highest medal is that band.",
    },
    "leaderboard.crisis.chart.pointYou": {
        text: "{band}: {count, number} {count, plural, one {participant} other {participants}}, your band",
        description: "Tooltip and accessible name of the band the signed-in viewer is in. {band} is the band label; {count} the participants in it, the viewer included.",
    },
    "leaderboard.crisis.detail.hint": {
        text: "Select another band on the chart to compare.",
        description: "Muted hint in the panel of the band selected on the chart. The chart points and the labels under it are clickable.",
    },
    "leaderboard.crisis.detail.here": {
        text: "Stopped here",
        description: "Label of a count: participants whose highest medal on this ladder is exactly the selected band. Short.",
    },
    "leaderboard.crisis.detail.orHigher": {
        text: "This medal or higher",
        description: "Label of a count: participants holding the selected band's medal or a higher one. Short.",
    },
    "leaderboard.crisis.detail.higher": {
        text: "Higher medals",
        description: "Label of a count: participants holding a medal above the selected band. Short.",
    },
    "leaderboard.crisis.detail.ofParticipants": {
        text: "{share} of participants",
        description: "Small note beside a count in the selected-band panel: that count as a share of the season's participants. {share} is a formatted percentage.",
    },
    "leaderboard.crisis.numbers": {
        text: "Show the numbers",
        description: "Disclosure under a medal-band chart that opens a table of every band's participant count and shares.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
