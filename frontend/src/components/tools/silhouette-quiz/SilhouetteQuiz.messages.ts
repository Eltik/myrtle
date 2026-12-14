import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "silhouetteQuiz.breadcrumb.fun": {
        text: "Fun",
        description: "First crumb of the breadcrumb trail, naming the section this game lives in.",
    },
    "silhouetteQuiz.title": {
        text: "Silhouette Quiz",
        description: "Page heading and last breadcrumb of the game where the player names an operator from the outline of their art.",
    },
    "silhouetteQuiz.intro": {
        text: "Who's that operator? Name them from the outline of their art or one of their outfits. Three wrong names and the art is revealed; typos and names that aren't operators never count against you.",
        description: "Blurb under the page heading.",
    },
    "silhouetteQuiz.loading": {
        text: "Loading operators…",
        description: "Shown while the operator list loads.",
    },
    "silhouetteQuiz.empty": {
        text: "No operators match these options.",
        description: "Shown instead of the game when the chosen art and difficulty leave nobody to guess.",
    },
    "silhouetteQuiz.outfitsFailed": {
        text: "Couldn't load the outfit list. Turn on another kind of art or reload the page.",
        description: "Shown instead of the game when only outfit art is chosen but the list of outfits failed to load.",
    },
    "silhouetteQuiz.artFailed": {
        text: "Couldn't load operator art. Check your connection and try again.",
        description: "Shown instead of the game when several operators' art failed to load in a row.",
    },
    "silhouetteQuiz.action.retry": {
        text: "Try again",
        description: "Button that starts a fresh run after art failed to load.",
    },
    "silhouetteQuiz.options.title": {
        text: "Options",
        description: "Button that shows the game options on phones, and the accessible name of the options group.",
    },
    "silhouetteQuiz.options.mode": {
        text: "Rounds",
        description: "Label before the 10 / 20 / 50 / 100 / Endless toggle that picks how long a run is.",
    },
    "silhouetteQuiz.mode.fixed": {
        text: "{count} rounds",
        description: "A run of a fixed number of silhouettes, on run badges and as the accessible name of the bare numbers in the Rounds toggle. {count} is 10, 20, 50 or 100.",
    },
    "silhouetteQuiz.mode.endless": {
        text: "Endless",
        description: "Mode option: silhouettes keep coming until the player misses three.",
    },
    "silhouetteQuiz.options.art": {
        text: "Art",
        description: "Label before the toggles choosing which kinds of operator art the silhouettes come from; any mix, at least one.",
    },
    "silhouetteQuiz.art.b": {
        text: "Base",
        description: "Art kind: the operator's default (non-promoted) art.",
    },
    "silhouetteQuiz.art.e": {
        text: "Elite 2",
        description: "Art kind: the operator's Elite 2 promotion art, which only 4★ and up have.",
    },
    "silhouetteQuiz.art.o": {
        text: "Outfits",
        description: "Art kind: one of the operator's outfits (skins).",
    },
    "silhouetteQuiz.art.all": {
        text: "All art",
        description: "Label for a run or board that shows every kind of art: base, Elite 2 and outfits.",
    },
    "silhouetteQuiz.options.difficulty": {
        text: "Difficulty",
        description: "Label before the Any / Easy / Medium / Hard toggle.",
    },
    "silhouetteQuiz.difficulty.all": {
        text: "Any",
        description: "Difficulty option: every operator.",
    },
    "silhouetteQuiz.difficulty.easy": {
        text: "Easy",
        description: "Difficulty option: the third of operators players name most often.",
    },
    "silhouetteQuiz.difficulty.medium": {
        text: "Medium",
        description: "Difficulty option: the middle third of operators by how often players name them.",
    },
    "silhouetteQuiz.difficulty.hard": {
        text: "Hard",
        description: "Difficulty option: the third of operators players name least often.",
    },
    "silhouetteQuiz.options.withCn": {
        text: "With CN",
        description: "Toggle that adds operators only the Chinese (CN) game server has so far; also the tag on a run played that way. 'CN' is the Chinese server's short name and stays as-is.",
    },
    "silhouetteQuiz.withCn.note": {
        text: "Adds operators only CN has so far, under their likely English names. These runs have their own leaderboard, and CN-only operators appear at Any difficulty only.",
        description: "Caption under the options while With CN is on. 'CN' is the Chinese game server's short name and stays as-is.",
    },
    "silhouetteQuiz.cnFailed": {
        text: "CN's operators could not be loaded.",
        description: "Shown instead of the game when the list of CN-only operators failed to load for a With CN run.",
    },
    "silhouetteQuiz.action.withoutCn": {
        text: "Play without CN",
        description: "Button that turns With CN off and starts a run, shown when CN's operators failed to load.",
    },
    "silhouetteQuiz.stage.showArt": {
        text: "Show art",
        description: "Button on a finished round's image that switches from the silhouette back to the operator's art. The whole image also toggles on click.",
    },
    "silhouetteQuiz.stage.showSilhouette": {
        text: "Show silhouette",
        description: "Button on a finished round's image that switches the art back to the silhouette the player saw. The whole image also toggles on click.",
    },
    "silhouetteQuiz.difficulty.note": {
        text: "Easy, Medium and Hard split operators into thirds by how well players do on them. They update daily.",
        description: "Caption under the options while a difficulty other than Any is chosen.",
    },
    "silhouetteQuiz.action.anyDifficulty": {
        text: "Play any difficulty",
        description: "Button shown when the difficulty tiers failed to load: switches the difficulty to Any and starts a run.",
    },
    "silhouetteQuiz.tiersFailed": {
        text: "Couldn't load the difficulty tiers.",
        description: "Shown instead of the game when a difficulty is chosen but the tier lists failed to load.",
    },
    "silhouetteQuiz.rarityLabel": {
        text: "{rarity}★",
        description: "A rarity, e.g. '6★'.",
    },
    "silhouetteQuiz.options.pending": {
        text: "New options apply from your next run.",
        description: "Note shown after changing an option mid-run.",
    },
    "silhouetteQuiz.stage.label": {
        text: "Silhouette of the operator to name",
        description: "Accessible label of the silhouette image.",
    },
    "silhouetteQuiz.stage.revealed": {
        text: "Art of {name}",
        description: "Accessible label of the art once revealed.",
    },
    "silhouetteQuiz.stage.outfit": {
        text: "Outfit",
        description: "Badge on the silhouette when it comes from one of the operator's outfits (skins); replaced by the outfit's name once revealed.",
    },
    "silhouetteQuiz.stage.loading": {
        text: "Loading silhouette…",
        description: "Shown while the silhouette image loads.",
    },
    "silhouetteQuiz.round": {
        text: "Round {round} / {total}",
        description: "Progress readout in a fixed-length run (10, 20, 50 or 100 rounds).",
    },
    "silhouetteQuiz.roundEndless": {
        text: "Round {round}",
        description: "Progress readout in Endless mode.",
    },
    "silhouetteQuiz.lives.label": {
        text: "{count, plural, one {# miss left} other {# misses left}}",
        description: "Accessible text of the Endless mode lives readout.",
    },
    "silhouetteQuiz.score.label": {
        text: "Score",
        description: "Label of the running score.",
    },
    "silhouetteQuiz.streak.label": {
        text: "Streak",
        description: "Label of the number of operators named in a row.",
    },
    "silhouetteQuiz.best.label": {
        text: "Best",
        description: "Label of the best score kept for these options.",
    },
    "silhouetteQuiz.input.label": {
        text: "Operator name",
        description: "Accessible label of the guess text box.",
    },
    "silhouetteQuiz.input.placeholder": {
        text: "Who's that operator?",
        description: "Placeholder in the guess text box.",
    },
    "silhouetteQuiz.suggestions.label": {
        text: "Matching operators",
        description: "Accessible name of the list of operator names matching what the player typed.",
    },
    "silhouetteQuiz.action.guess": {
        text: "Guess",
        description: "Button that submits the typed name.",
    },
    "silhouetteQuiz.action.hint": {
        text: "Hint",
        description: "Button that reveals one clue (class, then rarity, then first letter) at the cost of a point.",
    },
    "silhouetteQuiz.action.skip": {
        text: "Reveal",
        description: "Button that gives up on this silhouette and shows the art; counts as a miss.",
    },
    "silhouetteQuiz.action.next": {
        text: "Next",
        description: "Button that moves on to the next silhouette.",
    },
    "silhouetteQuiz.action.results": {
        text: "See results",
        description: "Button after the last round that opens the end-of-run summary.",
    },
    "silhouetteQuiz.action.restart": {
        text: "New run",
        description: "Button that abandons the current run and starts a fresh one.",
    },
    "silhouetteQuiz.action.again": {
        text: "Play again",
        description: "Button on the summary that starts a fresh run.",
    },
    "silhouetteQuiz.action.share": {
        text: "Copy result",
        description: "Button that copies a shareable line about the run.",
    },
    "silhouetteQuiz.action.copied": {
        text: "Copied",
        description: "Shown briefly on the share button after copying.",
    },
    "silhouetteQuiz.copyFailed": {
        text: "Couldn't copy to the clipboard.",
        description: "Toast when writing to the clipboard fails.",
    },
    "silhouetteQuiz.hint.class": {
        text: "Class: {value}",
        description: "First clue: the operator's class, e.g. 'Class: Guard'.",
    },
    "silhouetteQuiz.hint.rarity": {
        text: "Rarity: {value}",
        description: "Second clue: the operator's rarity, e.g. 'Rarity: 6★'.",
    },
    "silhouetteQuiz.hint.initial": {
        text: "Starts with {value}",
        description: "Third clue: the first letter of the operator's name.",
    },
    "silhouetteQuiz.hint.cost": {
        text: "Each hint costs a point.",
        description: "Small note under the hint button.",
    },
    "silhouetteQuiz.guesses.left": {
        text: "{count, plural, one {# guess left} other {# guesses left}}",
        description: "How many wrong names the player may still try on this silhouette.",
    },
    "silhouetteQuiz.feedback.wrong": {
        text: "Not {name}.",
        description: "Shown after naming the wrong operator.",
    },
    "silhouetteQuiz.feedback.repeat": {
        text: "You already tried {name}.",
        description: "Shown when the player names an operator they already tried on this silhouette (costs nothing).",
    },
    "silhouetteQuiz.feedback.unknown": {
        text: "That isn't an operator's name. Pick one from the list.",
        description: "Shown when the text matches no operator (costs nothing).",
    },
    "silhouetteQuiz.reveal.named": {
        text: "{points, plural, one {+# point} other {+# points}}",
        description: "Shown with the revealed art after naming the operator.",
    },
    "silhouetteQuiz.reveal.missed": {
        text: "Missed",
        description: "Shown with the revealed art after running out of guesses or giving up.",
    },
    "silhouetteQuiz.result.title": {
        text: "Run complete",
        description: "Heading of the end-of-run summary.",
    },
    "silhouetteQuiz.result.score": {
        text: "{score, plural, one {# point} other {# points}}",
        description: "The run's final score.",
    },
    "silhouetteQuiz.result.named": {
        text: "{named} of {total} named",
        description: "How many silhouettes were named out of those shown.",
    },
    "silhouetteQuiz.result.newBest": {
        text: "New best",
        description: "Badge on the summary when the run beat the saved best for these options.",
    },
    "silhouetteQuiz.result.rounds": {
        text: "Your rounds",
        description: "Heading of the list of every silhouette in the run.",
    },
    "silhouetteQuiz.result.roundNamed": {
        text: "{name}: named, {points, plural, one {# point} other {# points}}",
        description: "Accessible text of one named round in the summary.",
    },
    "silhouetteQuiz.result.roundMissed": {
        text: "{name}: missed",
        description: "Accessible text of one missed round in the summary.",
    },
    "silhouetteQuiz.result.mistakenFor": {
        text: "Mistaken for {names}",
        description: "Under a round's operator: the wrong names the player typed before naming or missing them. {names} is a list like 'Texas, Lappland and Exusiai'.",
    },
    "silhouetteQuiz.share": {
        text: "Silhouette Quiz: {score, plural, one {# point} other {# points}}, {named}/{total} named",
        description: "The shareable line copied to the clipboard; the round squares and the page link follow it.",
    },
    "silhouetteQuiz.leaderboard.open": {
        text: "Leaderboard",
        description: "Button that opens the leaderboard dialog.",
    },
    "silhouetteQuiz.leaderboard.title": {
        text: "Leaderboard",
        description: "Heading of the leaderboard dialog.",
    },
    "silhouetteQuiz.leaderboard.description": {
        text: "Every mode, mix of art and difficulty has its own board. Rank players by their best run, their points over every run, or how many runs they played.",
        description: "Line under the leaderboard dialog heading.",
    },
    "silhouetteQuiz.leaderboard.empty": {
        text: "No runs on this board yet. Finish a run while signed in, and yours is the first.",
        description: "Shown when nobody has posted a run with these options.",
    },
    "silhouetteQuiz.leaderboard.col.rank": {
        text: "Rank",
        description: "Leaderboard column: position.",
    },
    "silhouetteQuiz.leaderboard.col.player": {
        text: "Player",
        description: "Leaderboard column: who played.",
    },
    "silhouetteQuiz.leaderboard.col.score": {
        text: "Score",
        description: "Leaderboard column: points scored.",
    },
    "silhouetteQuiz.leaderboard.col.time": {
        text: "Time",
        description: "Leaderboard column: how long the run took.",
    },
    "silhouetteQuiz.leaderboard.col.date": {
        text: "Date",
        description: "My-runs column: when the run was posted.",
    },
    "silhouetteQuiz.leaderboard.named": {
        text: "{named}/{total} named",
        description: "Under a run's score: silhouettes named out of those shown.",
    },
    "silhouetteQuiz.leaderboard.thisRun": {
        text: "This run",
        description: "Badge on the run just played.",
    },
    "silhouetteQuiz.leaderboard.you": {
        text: "You",
        description: "Badge on the viewer's own row.",
    },
    "silhouetteQuiz.leaderboard.tab.top": {
        text: "Top players",
        description: "Leaderboard tab: the best runs.",
    },
    "silhouetteQuiz.leaderboard.tab.mine": {
        text: "My runs",
        description: "Leaderboard tab: the viewer's posted runs.",
    },
    "silhouetteQuiz.leaderboard.mine.signIn": {
        text: "Sign in to post your runs and keep them here.",
        description: "My-runs tab when signed out.",
    },
    "silhouetteQuiz.leaderboard.mine.empty": {
        text: "You haven't posted a run yet.",
        description: "My-runs tab with no runs.",
    },
    "silhouetteQuiz.leaderboard.loadFailed": {
        text: "Couldn't load the leaderboard.",
        description: "Shown when the leaderboard request fails.",
    },
    "silhouetteQuiz.action.signIn": {
        text: "Sign in",
        description: "Button that opens the sign-in dialog.",
    },
    "silhouetteQuiz.result.rank": {
        text: "Rank {rank} of {count} on the leaderboard",
        description: "After posting a run: where it placed.",
    },
    "silhouetteQuiz.result.signIn": {
        text: "Sign in to post this run to the leaderboard.",
        description: "Results screen when signed out.",
    },
    "silhouetteQuiz.result.posting": {
        text: "Posting to the leaderboard…",
        description: "While the run is being posted.",
    },
    "silhouetteQuiz.result.posted": {
        text: "Posted to the leaderboard.",
        description: "After posting, when the rank is not known (posted earlier).",
    },
    "silhouetteQuiz.result.unpostable": {
        text: "This run can't go on the leaderboard: it started without reaching the server.",
        description: "Results screen when the run never got a server token.",
    },
    "silhouetteQuiz.result.postFailed": {
        text: "Couldn't post this run: {reason}",
        description: "When posting fails; reason is the server's message.",
    },
    "silhouetteQuiz.leaderboard.sortBy": {
        text: "Rank by",
        description: "Label of the leaderboard sort toggle.",
    },
    "silhouetteQuiz.leaderboard.sort.best": {
        text: "Best run",
        description: "Sort option: each player's single best score, ties broken by time.",
    },
    "silhouetteQuiz.leaderboard.sort.points": {
        text: "Points",
        description: "Sort option, kept short to fit a phone: points summed over all of a player's runs on this board.",
    },
    "silhouetteQuiz.leaderboard.sort.runs": {
        text: "Runs",
        description: "Sort option, kept short to fit a phone: how many runs a player posted on this board.",
    },
    "silhouetteQuiz.leaderboard.col.best": {
        text: "Best",
        description: "Column header: the player's best score.",
    },
    "silhouetteQuiz.leaderboard.col.points": {
        text: "Points",
        description: "Column header: total points over all runs.",
    },
    "silhouetteQuiz.leaderboard.col.runs": {
        text: "Runs",
        description: "Column header: number of runs posted.",
    },
    "silhouetteQuiz.leaderboard.operators": {
        text: "Operators in their best run",
        description: "Accessible label of the row of operator avatars under a player's name.",
    },
    "silhouetteQuiz.run.view": {
        text: "View run",
        description: "Link to a run's own page.",
    },
    "silhouetteQuiz.run.copyLink": {
        text: "Copy link",
        description: "Button that copies a run's page link.",
    },
    "silhouetteQuiz.run.linkCopied": {
        text: "Link copied",
        description: "Shown briefly after copying a run's link.",
    },
    "silhouetteQuiz.run.breadcrumb": {
        text: "Run",
        description: "Last breadcrumb on a run's page.",
    },
    "silhouetteQuiz.run.title": {
        text: "{name}'s run",
        description: "Heading of a run's page; name is the player.",
    },
    "silhouetteQuiz.run.rounds": {
        text: "Rounds",
        description: "Heading of every silhouette on a run's page, which may be another player's run.",
    },
    "silhouetteQuiz.run.stat.named": {
        text: "Named",
        description: "Label on a run's page over how many silhouettes were named, as 7/10.",
    },
    "silhouetteQuiz.run.notFound": {
        text: "This run doesn't exist, or its player's profile is private.",
        description: "Run page when the run can't be shown.",
    },
    "silhouetteQuiz.run.loadFailed": {
        text: "Couldn't load this run.",
        description: "Run page when the request fails.",
    },
    "silhouetteQuiz.run.noRounds": {
        text: "The rounds of this run weren't recorded.",
        description: "Run page for a run saved without its rounds.",
    },
    "silhouetteQuiz.stats.open": {
        text: "Statistics",
        description: "Button on the quiz that opens the statistics page.",
    },
    "silhouetteQuiz.stats.breadcrumb": {
        text: "Statistics",
        description: "Last breadcrumb on the statistics page.",
    },
    "silhouetteQuiz.stats.title": {
        text: "Silhouette Quiz statistics",
        description: "Heading of the statistics page.",
    },
    "silhouetteQuiz.stats.description": {
        text: "Which operators players struggle to name, and who they mistake them for. From every posted run, refreshed every few minutes.",
        description: "Line under the statistics page heading.",
    },
    "silhouetteQuiz.stats.rounds": {
        text: "Rounds played",
        description: "Statistic label: how many silhouettes players have been shown in posted runs.",
    },
    "silhouetteQuiz.stats.namedRate": {
        text: "Named",
        description: "Statistic label: share of silhouettes that were named, shown as a percentage.",
    },
    "silhouetteQuiz.stats.byArt": {
        text: "By kind of art",
        description: "Heading of the breakdown of named silhouettes per kind of art.",
    },
    "silhouetteQuiz.stats.kindLine": {
        text: "{named, number} of {plays, number} named",
        description: "Under a kind of art: silhouettes named out of those shown.",
    },
    "silhouetteQuiz.stats.hardest": {
        text: "Hardest to name",
        description: "Heading of the list of operators players miss most.",
    },
    "silhouetteQuiz.stats.easiest": {
        text: "Easiest to name",
        description: "Heading of the list of operators players name most reliably.",
    },
    "silhouetteQuiz.stats.col.operator": {
        text: "Operator",
        description: "Statistics table column: the operator.",
    },
    "silhouetteQuiz.stats.col.named": {
        text: "Named",
        description: "Statistics table column: times named out of times shown, e.g. 3/12.",
    },
    "silhouetteQuiz.stats.col.points": {
        text: "Avg pts",
        description: "Statistics table column: average points per round, out of 3. Kept short.",
    },
    "silhouetteQuiz.stats.col.mistakenFor": {
        text: "Mistaken for",
        description: "Statistics table column: the operators most often named instead.",
    },
    "silhouetteQuiz.stats.col.tier": {
        text: "Tier",
        description: "Statistics table column: today's difficulty tier.",
    },
    "silhouetteQuiz.stats.mistakenTimes": {
        text: "{name}, {times, plural, one {# time} other {# times}}",
        description: "Accessible label of an operator in the Mistaken for column.",
    },
    "silhouetteQuiz.stats.none": {
        text: "No posted runs yet. Statistics appear once players post runs.",
        description: "Statistics page before any run has been posted.",
    },
    "silhouetteQuiz.stats.loadFailed": {
        text: "Couldn't load the statistics.",
        description: "Statistics page when the request fails.",
    },
    "silhouetteQuiz.stats.minPlays": {
        text: "Operators shown at least {count, plural, one {# time} other {# times}}. Ranked against the average for the kind of art shown, so a handful of rounds can't top the list.",
        description: "Caption under the hardest and easiest lists.",
    },
    "silhouetteQuiz.stats.updated": {
        text: "Updated {time}",
        description: "When the statistics were computed; time is a formatted time.",
    },
    "silhouetteQuiz.stats.filter": {
        text: "Find an operator",
        description: "Placeholder and label of the search box on the statistics page.",
    },
    "silhouetteQuiz.stats.all": {
        text: "Every operator",
        description: "Heading of the full searchable statistics table.",
    },
    "silhouetteQuiz.stats.noMatch": {
        text: "No operator matches.",
        description: "Full statistics table when the search matches nobody.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
