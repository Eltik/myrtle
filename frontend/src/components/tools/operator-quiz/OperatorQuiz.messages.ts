import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

export const messages = {
    "operatorQuiz.breadcrumb.fun": {
        text: "Fun",
        description: "First crumb of the breadcrumb trail, naming the section this game lives in.",
    },
    "operatorQuiz.title": {
        text: "Operator Quiz",
        description: "Page heading and last breadcrumb of the game where the player names as many operators as they can from memory.",
    },
    "operatorQuiz.intro": {
        text: "How many Arknights operators can you name? Type a name and it fills in on its own. Spaces, accents and punctuation don't count.",
        description: "Blurb under the page heading. 'Fills in' = the operator's chibi sprite appears on the board without pressing Enter.",
    },
    "operatorQuiz.loading": {
        text: "Loading operators…",
        description: "Shown while the operator list loads.",
    },
    "operatorQuiz.input.label": {
        text: "Operator name",
        description: "Accessible label of the text box the player types names into.",
    },
    "operatorQuiz.input.placeholder": {
        text: "Type an operator's name",
        description: "Placeholder in the name text box.",
    },
    "operatorQuiz.counter": {
        text: "{named} / {total}",
        description: "Progress readout: operators named so far out of the operators in the quiz.",
    },
    "operatorQuiz.counter.label": {
        text: "Operators named",
        description: "Accessible name of the progress readout.",
    },
    "operatorQuiz.timer.label": {
        text: "Timer",
        description: "Label before the elapsed time (HH:MM:SS).",
    },
    "operatorQuiz.lastNamed": {
        text: "Last named: {name}",
        description: "Accessible text of the sprite beside the text box showing the operator named most recently.",
    },
    "operatorQuiz.action.pause": {
        text: "Pause",
        description: "Button that stops the timer and hides the board.",
    },
    "operatorQuiz.action.resume": {
        text: "Resume",
        description: "Button that restarts the timer and shows the board again.",
    },
    "operatorQuiz.action.giveUp": {
        text: "Give up",
        description: "Button that ends the run and reveals every operator not named yet.",
    },
    "operatorQuiz.action.reset": {
        text: "Reset",
        description: "Button that clears the run and starts over.",
    },
    "operatorQuiz.action.copy": {
        text: "Copy result",
        description: "Button that copies a one-line summary of the run to share.",
    },
    "operatorQuiz.action.copied": {
        text: "Copied",
        description: "Button label for a moment after the result was copied.",
    },
    "operatorQuiz.action.cancel": {
        text: "Keep going",
        description: "Cancel button of the give-up, reset and change-rarities confirmations.",
    },
    "operatorQuiz.feedback.named": {
        text: "{name}",
        description: "Line under the text box naming the operator just filled in. Usually left as the bare name.",
    },
    "operatorQuiz.feedback.namedMany": {
        text: "{name} ×{count}",
        description: "Line under the text box when one name filled in several operators (Amiya has three forms).",
    },
    "operatorQuiz.feedback.already": {
        text: "Already named {name}",
        description: "Line under the text box when the typed name was filled in earlier.",
    },
    "operatorQuiz.feedback.pending": {
        text: "Press Enter for {name}, or keep typing",
        description: "Line under the text box when the typed text is a full name that also begins a longer one (W / Warfarin). It locks in on Enter or after a short pause.",
    },
    "operatorQuiz.feedback.close": {
        text: "Close! Check the spelling.",
        description: "Spelling help: the typed text is one or two letters off an operator not named yet.",
    },
    "operatorQuiz.feedback.closeReveal": {
        text: "Show the name",
        description: "Spelling help button that reveals which operator the typed text nearly spells.",
    },
    "operatorQuiz.feedback.closeName": {
        text: "Did you mean {name}?",
        description: "Spelling help, after the reveal button: the operator the typed text nearly spells.",
    },
    "operatorQuiz.paused.title": {
        text: "Paused",
        description: "Heading over the hidden board while the game is paused.",
    },
    "operatorQuiz.paused.body": {
        text: "The timer is stopped and the board is hidden.",
        description: "Text over the hidden board while the game is paused.",
    },
    "operatorQuiz.options.title": {
        text: "Options",
        description: "Accessible name of the row of quiz settings.",
    },
    "operatorQuiz.options.groupBy": {
        text: "Group by",
        description: "Label of the control that splits the board into sections.",
    },
    "operatorQuiz.group.class": {
        text: "Class",
        description: "Group-by option: one section per operator class (Vanguard, Guard, ...).",
    },
    "operatorQuiz.group.rarity": {
        text: "Rarity",
        description: "Group-by option: one section per star rarity.",
    },
    "operatorQuiz.group.subclass": {
        text: "Subclass",
        description: "Group-by option: one section per operator branch (Pioneer, Charger, ...), in class order. 'Subclass' is the community word for a branch; match the site's other uses.",
    },
    "operatorQuiz.group.faction": {
        text: "Faction",
        description: "Group-by option: one section per nation or faction.",
    },
    "operatorQuiz.options.order": {
        text: "Order",
        description: "Label of the control that orders operators inside a section.",
    },
    "operatorQuiz.order.game": {
        text: "Game order",
        description: "Order option: the game's internal operator numbering, which roughly follows release order.",
    },
    "operatorQuiz.order.alpha": {
        text: "A–Z",
        description: "Order option: alphabetical. Makes the game easier, since a blank's position hints at its first letter.",
    },
    "operatorQuiz.options.pool": {
        text: "Rarities",
        description: "Label of the chips that choose which star rarities are in the quiz.",
    },
    "operatorQuiz.options.shadows": {
        text: "Shadows",
        description: "Toggle that shows every unnamed operator as a dark silhouette, as a hint.",
    },
    "operatorQuiz.options.spelling": {
        text: "Spelling help",
        description: "Toggle that points out typed text that is nearly an operator's name.",
    },
    "operatorQuiz.assisted": {
        text: "With hints, this run won't set a best time.",
        description: "Note under the text box while Shadows or Spelling help is on, or was on at some point this run.",
    },
    "operatorQuiz.rarityLabel": {
        text: "{rarity}★",
        description: "A star rarity, e.g. 6★. Section heading and rarity chip.",
    },
    "operatorQuiz.group.noFaction": {
        text: "No faction",
        description: "Section heading for operators with no nation or faction, when grouping by faction.",
    },
    "operatorQuiz.section.count": {
        text: "{named} / {total}",
        description: "Per-section progress beside a section heading.",
    },
    "operatorQuiz.cell.unnamed": {
        text: "Unnamed operator",
        description: "Accessible name of a blank board cell.",
    },
    "operatorQuiz.cell.missed": {
        text: "{name} (missed)",
        description: "Accessible name of a cell revealed after giving up.",
    },
    "operatorQuiz.result.done": {
        text: "All {total} operators named!",
        description: "Heading of the finish banner.",
    },
    "operatorQuiz.result.gaveUp": {
        text: "You named {named} of {total}",
        description: "Heading of the banner after giving up.",
    },
    "operatorQuiz.result.time": {
        text: "Time: {time}",
        description: "Run time on the result banner, HH:MM:SS.",
    },
    "operatorQuiz.result.best": {
        text: "Best: {time}",
        description: "Best finishing time for this set of rarities, HH:MM:SS.",
    },
    "operatorQuiz.result.newBest": {
        text: "New best time!",
        description: "Shown on the finish banner when this run beat the stored best time.",
    },
    "operatorQuiz.result.assisted": {
        text: "Hints were on, so no best time was set.",
        description: "Shown on the finish banner of a run that used Shadows or Spelling help.",
    },
    "operatorQuiz.result.tryShadowless": {
        text: "Now try it without shadows.",
        description: "Nudge on the finish banner of a run that used Shadows.",
    },
    "operatorQuiz.result.missed": {
        text: "{count, plural, one {Missed # operator} other {Missed # operators}}",
        description: "Heading of the list of operators not named, after giving up.",
    },
    "operatorQuiz.share": {
        text: "I named {named}/{total} Arknights operators in {time}",
        description: "The text the Copy result button copies, followed by a link to the page.",
    },
    "operatorQuiz.copyFailed": {
        text: "Couldn't copy to the clipboard",
        description: "Toast when copying the result fails.",
    },
    "operatorQuiz.dialog.giveUp.title": {
        text: "Give up?",
        description: "Heading of the give-up confirmation.",
    },
    "operatorQuiz.dialog.giveUp.body": {
        text: "Every operator you haven't named will be revealed and the timer stops. Reset to try again.",
        description: "Body of the give-up confirmation.",
    },
    "operatorQuiz.dialog.reset.title": {
        text: "Start over?",
        description: "Heading of the reset confirmation.",
    },
    "operatorQuiz.dialog.reset.body": {
        text: "{count, plural, one {Your # named operator and the timer will be cleared.} other {Your # named operators and the timer will be cleared.}}",
        description: "Body of the reset confirmation.",
    },
    "operatorQuiz.dialog.pool.title": {
        text: "Start a new run?",
        description: "Heading of the confirmation shown when the player changes which rarities are in the quiz mid-run.",
    },
    "operatorQuiz.dialog.pool.body": {
        text: "Changing the rarities starts a new run. {count, plural, one {Your # named operator and the timer will be cleared.} other {Your # named operators and the timer will be cleared.}}",
        description: "Body of the change-rarities confirmation.",
    },
    "operatorQuiz.dialog.pool.confirm": {
        text: "Start new run",
        description: "Confirm button of the change-rarities confirmation.",
    },
    "operatorQuiz.leaderboard.open": {
        text: "Leaderboard",
        description: "Button that opens the list of past runs saved in this browser.",
    },
    "operatorQuiz.leaderboard.title": {
        text: "Leaderboard",
        description: "Heading of the past-runs dialog.",
    },
    "operatorQuiz.leaderboard.description": {
        text: "Each player's best run. Every set of rarities has its own board.",
        description: "Line under the leaderboard heading.",
    },
    "operatorQuiz.leaderboard.allRarities": {
        text: "All rarities",
        description: "Leaderboard chip for runs played with every star rarity in the quiz.",
    },
    "operatorQuiz.leaderboard.includeHints": {
        text: "Include runs with hints",
        description: "Toggle that adds runs played with Shadows or Spelling help to the leaderboard.",
    },
    "operatorQuiz.leaderboard.empty": {
        text: "No runs on this board yet. Finish a run or give up while signed in, and yours is the first.",
        description: "Leaderboard text when nobody has posted a run for this set of rarities.",
    },
    "operatorQuiz.leaderboard.col.rank": {
        text: "Rank",
        description: "Column heading: the run's place on the board.",
    },
    "operatorQuiz.leaderboard.col.player": {
        text: "Player",
        description: "Column heading: the name the player typed for the run.",
    },
    "operatorQuiz.leaderboard.col.named": {
        text: "Named",
        description: "Column heading: operators named out of the operators in the quiz.",
    },
    "operatorQuiz.leaderboard.col.time": {
        text: "Time",
        description: "Column heading: how long the run took, HH:MM:SS.",
    },
    "operatorQuiz.leaderboard.col.date": {
        text: "Date",
        description: "Column heading: the day the run ended.",
    },
    "operatorQuiz.leaderboard.hints": {
        text: "Hints",
        description: "Tag on a run that used Shadows or Spelling help.",
    },
    "operatorQuiz.leaderboard.cleared": {
        text: "All named",
        description: "Accessible label of the trophy on a run that named every operator.",
    },
    "operatorQuiz.leaderboard.thisRun": {
        text: "This run",
        description: "Tag on the leaderboard row of the run just played.",
    },
    "operatorQuiz.result.rank": {
        text: "Rank {rank} of {count} on the leaderboard",
        description: "Result banner: the player's place on the global board for this set of rarities, after posting this run. The rank is the player's best run, which may be an earlier one.",
    },
    "operatorQuiz.leaderboard.tab.top": {
        text: "Top players",
        description: "Leaderboard tab: every player's best run, ranked.",
    },
    "operatorQuiz.leaderboard.tab.mine": {
        text: "My runs",
        description: "Leaderboard tab: the signed-in player's own posted runs, newest first.",
    },
    "operatorQuiz.leaderboard.you": {
        text: "You",
        description: "Tag on the signed-in player's own row of the leaderboard.",
    },
    "operatorQuiz.leaderboard.mine.signIn": {
        text: "Sign in to post your runs and keep them here.",
        description: "My runs tab while signed out.",
    },
    "operatorQuiz.leaderboard.mine.empty": {
        text: "You haven't posted a run yet.",
        description: "My runs tab when the player has no posted runs.",
    },
    "operatorQuiz.leaderboard.loadFailed": {
        text: "Couldn't load the leaderboard.",
        description: "Shown when the leaderboard request fails.",
    },
    "operatorQuiz.action.signIn": {
        text: "Sign in",
        description: "Button that opens the sign-in dialog.",
    },
    "operatorQuiz.action.retry": {
        text: "Retry",
        description: "Button that tries a failed request again.",
    },
    "operatorQuiz.result.signIn": {
        text: "Sign in to post this run to the leaderboard.",
        description: "Result banner for a signed-out player. The run is posted once they sign in.",
    },
    "operatorQuiz.result.posting": {
        text: "Posting to the leaderboard…",
        description: "Result banner while the run is being sent to the server.",
    },
    "operatorQuiz.result.posted": {
        text: "Posted to the leaderboard.",
        description: "Result banner for a run that was posted earlier (after a reload, when the rank is no longer at hand).",
    },
    "operatorQuiz.result.unpostable": {
        text: "This run can't go on the leaderboard: it started without reaching the server.",
        description: "Result banner when the run never got its server start time (offline at the start, or a run begun before the leaderboard existed).",
    },
    "operatorQuiz.result.postFailed": {
        text: "Couldn't post this run: {reason}",
        description: "Result banner when posting failed. {reason} is the server's message.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
