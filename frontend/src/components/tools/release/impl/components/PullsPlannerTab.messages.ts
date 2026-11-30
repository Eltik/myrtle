import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tools";

/**
 * Every string the Pulls tab renders. The sub-panels import this module type-only
 * and intersect it into their own `TypedT`, the same way `plan.messages.ts` is
 * shared across the Originite Prime planner's components.
 *
 * Arknights vocabulary stays untranslated on purpose: Orundum, Originite Prime,
 * Headhunting Permit, Annihilation and the operator names all come from game data.
 */
export const messages = {
    "release.pulls.modelNote": {
        text: "A {base}% base 6★ rate, plus {step}% a pull after {after} without one. Each banner's rate-up split comes from game data.",
        description: "Info popover beside the Pull targets heading, saying where the estimates come from. {base}, {step} and {after} are numbers from the game's rates. '6★' is a six-star operator; 'rate-up' is the boosted-chance operator on a banner.",
    },
    "release.pulls.modelNote.aria": {
        text: "How these estimates work",
        description: "Accessible name of the info button beside the Pull targets heading.",
    },

    "release.pulls.resources.title": {
        text: "What you have",
        description: "Section heading above the starting-resource inputs.",
    },
    "release.pulls.resources.orundum": {
        text: "Orundum",
        description: "Input label. Orundum is the game's headhunting currency; do not translate.",
    },
    "release.pulls.resources.permits": {
        text: "Permits",
        description: "Input label for single Headhunting Permits, each worth one pull.",
    },
    "release.pulls.resources.tenPermits": {
        text: "Ten-roll permits",
        description: "Input label for Ten-roll Headhunting Permits, each worth ten pulls.",
    },
    "release.pulls.resources.originite": {
        text: "Originite Prime",
        description: "Input label. Originite Prime is the premium currency; do not translate.",
    },
    "release.pulls.resources.pityStandard": {
        text: "Standard pity",
        description: "Input label for the Standard pity counter: how many draws on Standard banners since the last six-star operator. 'Standard' is an Arknights banner family.",
    },
    "release.pulls.resources.pityStandardHint": {
        text: "Pulls since your last 6★ on Standard banners. The game does not report pity, so type it in.",
        description: "Explanation in the info popover beside the Standard pity input.",
    },
    "release.pulls.resources.pityStandardHint.aria": {
        text: "About the Standard pity counter",
        description: "Accessible name of the info button beside the Standard pity input that opens the explanation.",
    },
    "release.pulls.resources.pityKernel": {
        text: "Kernel pity",
        description: "Input label for the Kernel pity counter: how many draws on Kernel banners since the last six-star operator. 'Kernel' is an Arknights banner family.",
    },
    "release.pulls.resources.pityKernelHint": {
        text: "Pulls since your last 6★ on Kernel banners, counted apart from Standard. The game does not report pity, so type it in.",
        description: "Explanation in the info popover beside the Kernel pity input. 'Kernel' and 'Standard' are Arknights banner families.",
    },
    "release.pulls.resources.pityKernelHint.aria": {
        text: "About the Kernel pity counter",
        description: "Accessible name of the info button beside the Kernel pity input that opens the explanation.",
    },
    "release.pulls.resources.sync": {
        text: "Use my account's data",
        description: "Button that fills the resource inputs from the signed-in player's synced account. Says 'data' rather than 'account' because it copies figures in; it does not switch account.",
    },
    "release.pulls.resources.resync": {
        text: "Re-read my account from the game",
        description: "Accessible name and tooltip of the circular-arrow button, which fetches the player's account again rather than reusing the last sync.",
    },
    "release.pulls.resources.synced": {
        text: "Filled from your last sync.",
        description: "Note shown when the resource inputs came from the account rather than being typed.",
    },
    "release.pulls.resources.signedOut": {
        text: "Sign in to fill these from your account.",
        description: "Note shown to signed-out visitors next to the resource inputs.",
    },

    "release.pulls.income.title": {
        text: "What you earn",
        description: "Section heading above the recurring-income settings.",
    },
    "release.pulls.income.monthlyCard": {
        text: "Monthly card",
        description: "Switch label for the paid monthly subscription, which pays 200 Orundum a day.",
    },
    "release.pulls.income.spendOriginite": {
        text: "Convert Originite Prime",
        description: "Switch label: whether to count Originite Prime as pulls at 180 Orundum each.",
    },
    "release.pulls.income.store": {
        text: "Monthly store",
        description: "Switch label for the monthly certificate-shop Orundum and permits.",
    },
    "release.pulls.income.store.hint": {
        text: "Adds {orundum} Orundum and {permits} permits on the 1st of each month.",
        description: "Info popover beside the Monthly store switch, saying what the switch adds. {orundum} and {permits} are numbers.",
    },
    "release.pulls.income.store.hint.aria": {
        text: "About the monthly store",
        description: "Accessible name of the info button beside the Monthly store switch.",
    },
    "release.pulls.income.annihilation": {
        text: "Annihilation per week",
        description: "Label for the weekly Annihilation Orundum cap, which rises with campaign progress.",
    },
    "release.pulls.income.extra": {
        text: "Extra per day",
        description: "Input label for Orundum per day the model does not itself cover.",
    },
    "release.pulls.income.goldCerts": {
        text: "Gold certs per day",
        description: "Input label for Distinction Certificates earned per day. 'Distinction Certificate' is the in-game name; players call them gold certs.",
    },
    "release.pulls.income.goldCertShop": {
        text: "Buy permits with gold certs",
        description: "Accessible name of the switch that spends Distinction Certificates on the monthly Headhunting Permit bundles. The visible label is assembled from goldCertShop.rich.",
    },
    "release.pulls.income.goldCertShop.rich": {
        text: "Buy {permits} with {certs}",
        description: "Visible label of that switch. {permits} and {certs} are the two nouns below, each shown with the game's icon in front of it.",
    },
    "release.pulls.income.goldCertShop.permits": {
        text: "permits",
        description: "The noun substituted into goldCertShop.rich as {permits}: Headhunting Permits, the item a pull costs.",
    },
    "release.pulls.income.goldCertShop.certs": {
        text: "gold certs",
        description: "The noun substituted into goldCertShop.rich as {certs}: Distinction Certificates, the game's gold-coloured currency.",
    },
    "release.pulls.income.goldCerts.hint": {
        text: "Your own estimate: the game has no fixed rate. About {rate} a day suits a year-old account.",
        description: "Info popover beside the Gold certs per day input. {rate} is a number of Distinction Certificates.",
    },
    "release.pulls.income.goldCerts.hint.aria": {
        text: "About gold certs per day",
        description: "Accessible name of the info button beside the Gold certs per day input.",
    },
    "release.pulls.income.goldCertShop.hint": {
        text: "{certs} gold certs buy out all {permits} permits. Refreshes monthly.",
        description: "Info popover beside the switch that buys Headhunting Permits with Distinction Certificates (gold certs). {certs} and {permits} are numbers.",
    },
    "release.pulls.income.goldCertShop.hint.aria": {
        text: "About buying permits with gold certs",
        description: "Accessible name of the info button beside the gold cert permit switch.",
    },
    "release.pulls.income.greenCerts": {
        text: "Green certs per week",
        description: "Input label for Commendation Certificates earned per week. 'Commendation Certificate' is the in-game name; players call them green certs.",
    },
    "release.pulls.income.greenCertShop": {
        text: "Green cert shop",
        description: "Label for how deep into the monthly Commendation Certificate shop the player buys.",
    },
    "release.pulls.income.greenShop.off": {
        text: "Not buying",
        description: "Option: do not spend Commendation Certificates on pulls at all.",
    },
    "release.pulls.income.greenShop.phase1": {
        text: "Phase 1 only",
        description: "Option: buy only from the first phase of the monthly Commendation Certificate shop.",
    },
    "release.pulls.income.greenShop.phase2": {
        text: "Phase 1 and 2",
        description: "Option: buy through both phases of the monthly Commendation Certificate shop.",
    },
    "release.pulls.income.greenCerts.hint": {
        text: "Weekly missions pay {count}. Duplicate operators add more.",
        description: "Info popover beside the Green certs per week input. {count} is a number of Commendation Certificates.",
    },
    "release.pulls.income.greenCerts.hint.aria": {
        text: "About green certs per week",
        description: "Accessible name of the info button beside the Green certs per week input.",
    },
    "release.pulls.income.greenCertShop.hint": {
        text: "Phase 1: {p1Stock} permits at {p1Certs} each, and {orundum} Orundum for {orundumCerts}. Phase 2 adds {p2Stock} permits at {p2Certs} each, but opens only after a full {buyout}-cert phase 1 buyout.",
        description: "Info popover beside the Green cert shop picker. Every placeholder is a number; certs are Commendation Certificates.",
    },
    "release.pulls.income.greenCertShop.hint.aria": {
        text: "About the green cert shop",
        description: "Accessible name of the info button beside the Green cert shop picker.",
    },
    "release.pulls.income.skinOriginiteHint": {
        text: "{count, plural, =0 {No outfits picked in the {planner}.} one {# outfit in the {planner}: {op} Originite Prime held back.} other {# outfits in the {planner}: {op} Originite Prime held back.}}",
        description: "One line under the income settings showing what the Skins Planner has committed; that Originite Prime is kept out of the pull count. {planner} is a link reading 'Skins Planner' (release.pulls.income.skinsPlannerLink).",
    },
    "release.pulls.income.skinsPlannerLink": {
        text: "Skins Planner",
        description: "Link text inside the outfit-cost hint, naming the Skins Planner page. Match that page's title.",
    },
    "release.pulls.income.originiteShort": {
        text: "Your outfit picks need {needed} Originite Prime and you will only have {available}.",
        description: "Warning that the outfit picks alone cost more Originite Prime than the player will hold.",
    },
    "release.pulls.income.skinUnpriced": {
        text: "{count, plural, one {# has no price yet.} other {# have no price yet.}}",
        description: "Appended to the outfit line when some picked outfits have no known price, so the figure is low.",
    },
    "release.pulls.summary.free": {
        text: "Free on banners",
        description: "Stat label for pulls the banners give away, which cannot be saved.",
    },
    "release.pulls.summary.free.hint": {
        text: "A Limited banner gives a free ten-roll plus one a day; a collab gives two ten-rolls. They expire with the banner, so they count on it, not in your bank.",
        description: "Explanation in the info popover beside the Free on banners figure, saying where those pulls come from and why they are not savings.",
    },
    "release.pulls.summary.free.hint.aria": {
        text: "About free pulls on banners",
        description: "Accessible name of the info button beside the Free on banners figure.",
    },
    "release.pulls.income.extraHint": {
        text: "Event Orundum, mail, login gifts. This site has no event Orundum data, so add your own estimate.",
        description: "Info popover beside the Extra per day input, saying what belongs there and why event Orundum is the visitor's own figure.",
    },
    "release.pulls.income.extraHint.aria": {
        text: "About extra Orundum per day",
        description: "Accessible name of the info button beside the Extra per day input.",
    },
    "release.pulls.income.weekly": {
        text: "{count, plural, one {# pull} other {# pulls}} per week",
        description: "Summary of recurring income expressed as pulls per week.",
    },
    "release.pulls.income.horizon": {
        text: "Project ahead",
        description: "Label for how far into the future the projection runs.",
    },
    "release.pulls.income.horizonDays": {
        text: "{count, plural, one {# day} other {# days}}",
        description: "Option in the projection-horizon picker.",
    },

    "release.pulls.summary.now": {
        text: "Pulls now",
        description: "Stat label: pulls affordable with current resources.",
    },
    "release.pulls.summary.horizon": {
        text: "By {date}",
        description: "Stat label: pulls affordable by the end of the projection, with the date.",
    },
    "release.pulls.summary.perWeek": {
        text: "Earned per week",
        description: "Stat label for recurring weekly Orundum income.",
    },
    "release.pulls.summary.withOriginite": {
        text: "{count} with Originite Prime",
        description: "Sub-label showing the higher pull count once Originite Prime is converted.",
    },

    "release.pulls.chart.title": {
        text: "Pulls over time",
        description: "Heading for the line chart of projected pulls.",
    },
    "release.pulls.chart.pulls": {
        text: "Pulls",
        description: "Chart series name for pulls excluding Originite Prime.",
    },
    "release.pulls.chart.withOriginite": {
        text: "With Originite Prime",
        description: "Chart series name for pulls including converted Originite Prime.",
    },
    "release.pulls.chart.net": {
        text: "After your plan",
        description: "Chart series name for the balance left once the plan's commitments are taken out.",
    },
    "release.pulls.chart.aria": {
        text: "Projected pulls from today through {date}.",
        description: "Screen-reader description of the projection chart.",
    },
    "release.pulls.chart.ariaPlanned": {
        text: "Projected pulls from today through {date}, and the balance left after the {count, plural, one {# banner} other {# banners}} your plan commits to.",
        description: "Screen-reader description of the projection chart once the plan spends on at least one banner.",
    },

    "release.pulls.plan.title": {
        text: "Your plan",
        description: "Heading for the table where the user commits pulls to upcoming banners.",
    },
    "release.pulls.plan.count": {
        text: "{count, plural, one {# banner} other {# banners}}",
        description: "Small count beside the Your plan heading: how many upcoming banners the plan lists.",
    },
    "release.pulls.plan.hint": {
        text: "Every banner draws from one pool, so an early banner leaves less for later ones. Set a potential on an operator and the pull count follows.",
        description: "Info popover beside the Your plan heading. 'Potential' is the in-game term for duplicate upgrades, P1 through P6.",
    },
    "release.pulls.plan.hint.aria": {
        text: "How the plan works",
        description: "Accessible name of the info button beside the Your plan heading.",
    },
    "release.pulls.plan.allocate": {
        text: "Pulls to spend",
        description: "Input label for how many pulls to commit to a banner.",
    },
    "release.pulls.plan.potMore": {
        text: "One more copy of {operator}",
        description: "Accessible name for the control raising how many copies of an operator to pull for.",
    },
    "release.pulls.plan.potLess": {
        text: "One fewer copy of {operator}",
        description: "Accessible name for the control lowering how many copies of an operator to pull for.",
    },
    "release.pulls.plan.potValue": {
        text: "P{count}",
        description: "An operator's wanted potential, shown on the stepper. P6 is maximum potential. 'P' abbreviates Potential, the in-game term for duplicate upgrades.",
    },
    "release.pulls.plan.potNone": {
        text: "None",
        description: "Shown on the potential stepper when the user is not pulling for that operator.",
    },
    "release.pulls.plan.yourGoal": {
        text: "Your goal",
        description: "Row label for the estimate of exactly what the user asked for on this banner.",
    },
    "release.pulls.plan.inferredCount": {
        text: "Rate-up split inferred from the banner type on {count, plural, one {# banner} other {# banners}}.",
        description: "Caveat shown once above the list, counting the banners with no published rate-up detail.",
    },
    "release.pulls.plan.noRateUp": {
        text: "No rate-up. The first 6★ is one you do not own.",
        description: "Shown in place of the pull targets on a Special Headhunting banner, which boosts no six-star operator.",
    },
    "release.pulls.plan.maxLabel": {
        text: "All",
        description: "Preset button committing every pull still banked when this banner opens. The tooltip gives the number.",
    },
    "release.pulls.plan.maxTitle": {
        text: "Commit every pull banked when this banner opens: {count}.",
        description: "Tooltip on the All preset, saying where its number comes from.",
    },
    "release.pulls.plan.sparkTitle": {
        text: "The spark: at {spark} pulls on this banner the game gives one free extra copy of its limited operator. The banner's {free} free pulls count toward it, so {count} of your own get there.",
        description: "Tooltip on the Spark preset when the banner hands out free pulls. At that many total pulls a Limited banner gives one extra copy of its limited operator, once, without affecting pity.",
    },
    "release.pulls.plan.sparkTitlePlain": {
        text: "The spark: at {spark} pulls on this banner the game gives one free extra copy of its limited operator.",
        description: "Tooltip on the Spark preset when the banner hands out no free pulls.",
    },
    "release.pulls.plan.guaranteeTitle": {
        text: "Commit enough to reach the {at}-pull guarantee. This banner gives {free} free pulls, so {count} of your own get you there.",
        description: "Tooltip on the Guarantee preset when the banner hands out free pulls. The guarantee forces a rate-up result once that many pulls have been made.",
    },
    "release.pulls.plan.guaranteeTitlePlain": {
        text: "Commit enough to reach the {at}-pull guarantee.",
        description: "Tooltip on the Guarantee preset when the banner hands out no free pulls.",
    },
    "release.pulls.plan.clearTitle": {
        text: "Clear this banner: the committed pulls and the potentials picked on it.",
        description: "Tooltip on the per-banner Clear button, naming both things it removes.",
    },
    "release.pulls.plan.ofAvailable": {
        text: "of {available} banked{free, plural, =0 {} other { + # free}}",
        description: "Beside a banner's pull input: the pulls banked when it opens, plus the banner's own free pulls when it gives any. Reads as '120 of 340 banked' or '37 of 0 banked + 20 free'.",
    },
    "release.pulls.plan.status.under": {
        text: "{count} under ~{goal}",
        description: "Goal status beside a banner's pull input: the pulls planned here plus the banner's free pulls fall this many under the goal's typical cost.",
    },
    "release.pulls.plan.status.covered": {
        text: "Covers ~{goal}",
        description: "Goal status beside a banner's pull input: the pulls planned here plus the banner's free pulls reach the goal's typical cost.",
    },
    "release.pulls.plan.status.coveredSpare": {
        text: "Covers ~{goal}, {spare} spare",
        description: "Goal status when the pulls planned here plus the banner's free pulls go past the goal's typical cost. {spare} is how many pulls past it.",
    },
    "release.pulls.plan.status.short": {
        text: "{count} short on this date",
        description: "Budget status beside a banner's pull input: this many of the planned pulls are not banked yet when the banner opens, so they cannot be spent on it.",
    },
    "release.pulls.plan.status.short.title": {
        text: "Only {available} banked when this banner opens. Pulls you earn after it closes cannot be spent on it.",
        description: "Tooltip on the 'short on this date' badge. {available} is a number of pulls.",
    },
    "release.pulls.plan.summaryLine": {
        text: "{goal}: about {pulls} pulls ({mean} on average, {p90} if unlucky)",
        description: "One line under a banner summarising its main goal. {pulls} is the typical (median) number of pulls, shown bold; {mean} the average; {p90} a bad run (9 in 10 runs need fewer).",
    },
    "release.pulls.plan.summaryLineOpen": {
        text: "{goal}: about {pulls} pulls ({mean}+ on average, over {horizon} if unlucky)",
        description: "Same line when a bad run does not finish inside the estimate's horizon, so the average is a floor and there is no unlucky figure.",
    },
    "release.pulls.plan.clear": {
        text: "Clear",
        description: "Button removing this banner's commitment and the potentials picked on it.",
    },
    "release.pulls.plan.spark": {
        text: "Spark {count}",
        description: "Button committing exactly the pulls needed for a Limited banner's 300-pull bonus copy of its limited operator. 'Spark' is the players' term for that threshold.",
    },
    "release.pulls.plan.guarantee": {
        text: "Guarantee {count}",
        description: "Button committing exactly the pulls at which a forced rate-up binds.",
    },
    "release.pulls.plan.estimated": {
        text: "Pull targets",
        description: "Heading over the list of goals for this banner. Each row is a goal and the pulls it is expected to take; clicking one commits that many.",
    },
    "release.pulls.plan.goal.specific": {
        text: "A specific rate-up",
        description: "Goal row: one copy of one named rate-up operator. Worded the same as the Odds calculator's own label for the same quantity.",
    },
    "release.pulls.plan.goal.any": {
        text: "Any rate-up",
        description: "Goal row: one copy of whichever rate-up operator arrives first, whatever the banner's rate-up count.",
    },
    "release.pulls.plan.goal.both": {
        text: "Both rate-ups",
        description: "Goal row on a banner with exactly two rate-ups: one copy of each.",
    },
    "release.pulls.plan.goal.bothMulti": {
        text: "One specific, plus any other",
        description: "Goal row on a banner with more than two rate-ups: one copy of the named operator and one of any other featured one. Not 'all rate-ups' - the model tracks the named operator against the rest as a group, so it cannot price every one of them.",
    },
    "release.pulls.plan.goal.maxPot": {
        text: "Six of a specific rate-up",
        description: "Goal row: six copies of one named rate-up operator, which is maximum potential.",
    },
    "release.pulls.plan.goalPick": {
        text: "Set pulls to {count} for {goal}",
        description: "Accessible name for an estimate row, which fills in that many pulls when clicked.",
    },
    "release.pulls.plan.goalValue": {
        text: "~{count}",
        description: "A pull count in the estimate rows. The tilde marks it as an estimate.",
    },
    "release.pulls.plan.estimatedTail": {
        text: "{percent} of runs need more than {horizon}",
        description: "Caveat that some simulated runs do not get the operator within the estimate's horizon.",
    },
    "release.pulls.plan.sumCovers": {
        text: "{total} covers ~{goal}",
        description: "Verdict under the estimates: what will be thrown at this banner reaches the highlighted goal.",
    },
    "release.pulls.plan.sumGap": {
        text: "{total}, {gap} under ~{goal}",
        description: "Verdict under the estimates: what will be thrown at this banner falls short of the highlighted goal.",
    },
    "release.pulls.plan.sumFreeCovers": {
        text: "{spent} + {free} free = {total}, covers ~{goal}",
        description: "Verdict under the estimates when the banner hands out free pulls, showing the sum rather than counting them silently.",
    },
    "release.pulls.plan.sumFreeGap": {
        text: "{spent} + {free} free = {total}, {gap} under ~{goal}",
        description: "Verdict under the estimates when the banner hands out free pulls and the total still falls short.",
    },
    "release.pulls.plan.reset": {
        text: "Clear plan",
        description: "Button removing every banner commitment at once.",
    },
    "release.pulls.plan.export": {
        text: "Export CSV",
        description: "Button downloading the plan as a spreadsheet file.",
    },
    "release.pulls.plan.committed": {
        text: "Planned",
        description: "Stat label for the total pulls planned across banners, from your own bank (free banner pulls not included).",
    },
    "release.pulls.plan.remaining": {
        text: "Left over at the end",
        description: "Stat label for pulls still unspent at the end of the projection: the horizon bank less what the plan pays on time.",
    },
    "release.pulls.plan.remaining.hint": {
        text: "Pulls you will have earned by {date} that the plan does not spend on time.",
        description: "Info popover beside 'Left over at the end'. {date} is the end of the projection, already formatted.",
    },
    "release.pulls.plan.remaining.hint.aria": {
        text: "About pulls left over at the end",
        description: "Accessible name of the info button beside 'Left over at the end'.",
    },
    "release.pulls.plan.funded": {
        text: "Funded on time",
        description: "Stat label: planned pulls that are banked by each banner's opening date. Planned = funded on time + short.",
    },
    "release.pulls.plan.overrun": {
        text: "Short on {count, plural, one {# banner} other {# banners}}",
        description: "Warning stat: planned pulls not yet banked on their banners' opening dates, summed over those banners. The number is shown below the label.",
    },
    "release.pulls.plan.eventsError": {
        text: "Couldn't load event names and art, so some banners show without them.",
        description: "Notice above the banner plan when the events list fails to load; the banners still plan, but those that borrow their name and picture from an event show without them.",
    },
    "release.pulls.banners.empty": {
        text: "No upcoming banner has a resolved EN date yet.",
        description: "Empty state for the banner table. 'EN' is the English game server.",
    },
    "release.pulls.banners.sparkMet": {
        text: "Reaches the {spark}-pull bonus copy",
        description: "Note that the pulls planned on a Limited banner reach the total at which it gives a free extra copy of its limited operator.",
    },
    "release.pulls.banners.inferred": {
        text: "Rate-up split inferred from the banner type; this pool has no published detail yet.",
        description: "Caveat shown when a banner's exact rate-up share was not available and was derived from its type.",
    },

    "release.pulls.odds.title": {
        text: "Odds calculator",
        description: "Heading for the panel that computes exact pull probabilities.",
    },
    "release.pulls.odds.banner": {
        text: "Banner type",
        description: "Picker label for which kind of banner to compute odds against.",
    },
    "release.pulls.odds.pulls": {
        text: "Pulls",
        description: "Input label for how many draws to compute the odds over.",
    },
    "release.pulls.odds.fromBudget": {
        text: "Use my projection",
        description: "Button that sets the pull count from the budget projection.",
    },
    "release.pulls.odds.atPulls": {
        text: "{count, plural, one {# pull} other {# pulls}}",
        description: "Tooltip heading on the odds curve, naming the number of draws at that point.",
    },
    "release.pulls.odds.specific": {
        text: "A specific rate-up",
        description: "Result label: chance of at least one copy of one named featured operator.",
    },
    "release.pulls.odds.any": {
        text: "Any rate-up",
        description: "Result label: chance of at least one featured operator of any kind.",
    },
    "release.pulls.odds.both": {
        text: "Both rate-ups",
        description: "Result label: chance of getting both featured operators.",
    },
    "release.pulls.odds.expectedSix": {
        text: "Expected 6★",
        description: "Result label: the average number of six-star operators these pulls yield.",
    },
    "release.pulls.odds.copies": {
        text: "Copies of one rate-up",
        description: "Heading for the distribution of how many duplicates you end up with.",
    },
    "release.pulls.odds.copiesRow": {
        text: "{count, plural, =0 {None} one {# copy} other {# copies}}",
        description: "Row label in the copy-count distribution.",
    },
    "release.pulls.odds.method": {
        text: "Exact, not simulated: the full distribution over pity states is carried forward one roll at a time.",
        description: "Note explaining that the odds are computed exactly rather than sampled. 'Pity' is the rising-chance mechanic.",
    },

    "release.pulls.sim.title": {
        text: "Pull simulator",
        description: "Heading for the panel that rolls the banner for real.",
    },
    "release.pulls.sim.desc": {
        text: "Roll against the same model, with pity and guarantees carrying between clicks exactly as they do in game.",
        description: "Subheading for the simulator panel.",
    },
    "release.pulls.sim.target": {
        text: "Copies wanted",
        description: "Input label for how many copies of the featured operator to pull for.",
    },
    "release.pulls.sim.pullOne": {
        text: "Pull",
        description: "Button that draws a single pull in the simulator.",
    },
    "release.pulls.sim.pullTen": {
        text: "Pull 10",
        description: "Button that draws ten pulls in the simulator.",
    },
    "release.pulls.sim.reset": {
        text: "Reset",
        description: "Button that clears the simulator back to a fresh account state.",
    },
    "release.pulls.sim.spent": {
        text: "Pulls spent",
        description: "Stat label for how many draws the current simulator run has used.",
    },
    "release.pulls.sim.pityNow": {
        text: "Since last 6★",
        description: "Stat label for the simulator's current pity counter.",
    },
    "release.pulls.sim.got": {
        text: "Rate-up copies",
        description: "Stat label for how many featured operators the run has produced.",
    },
    "release.pulls.sim.cost": {
        text: "{count} Orundum",
        description: "What the current simulator run would have cost.",
    },
    "release.pulls.sim.guaranteed": {
        text: "Guaranteed",
        description: "Badge on a simulated pull that a banner guarantee decided rather than chance.",
    },
    "release.pulls.sim.distribution": {
        text: "Across {runs} runs",
        description: "Heading for the sampled distribution of pulls needed.",
    },
    "release.pulls.sim.median": {
        text: "Median",
        description: "Stat label for the 50th percentile of pulls needed.",
    },
    "release.pulls.sim.p90": {
        text: "Unlucky (90th)",
        description: "Stat label for the 90th percentile of pulls needed, i.e. a bad run.",
    },
    "release.pulls.sim.withinBudget": {
        text: "Within your {count, plural, one {# pull} other {# pulls}}",
        description: "Stat label for the share of runs that succeed inside the projected budget.",
    },

    "release.pulls.banner.LIMITED": {
        text: "Limited",
        description: "Banner type: the paid Limited/Celebration banner featuring a new limited operator.",
    },
    "release.pulls.banner.SINGLE": {
        text: "Standard, one rate-up",
        description: "Banner type: rotating Standard Headhunting with a single featured 6-star.",
    },
    "release.pulls.banner.DOUBLE": {
        text: "Standard, two rate-ups",
        description: "Banner type: rotating Standard Headhunting with two featured 6-stars.",
    },
    "release.pulls.banner.NORMAL": {
        text: "Standard",
        description: "Banner type: the general Standard Headhunting pool.",
    },
    "release.pulls.banner.LINKAGE": {
        text: "Collaboration",
        description: "Banner type: a crossover banner. 'Collaboration' is the in-game name.",
    },
    "release.pulls.banner.CLASSIC": {
        text: "Kernel Locating",
        description: "Banner type: the in-game name for the older-operator rerun banner.",
    },
    "release.pulls.banner.ATTAIN": {
        text: "Special Headhunting",
        description: "Banner type: the in-game name for the banner whose first 6-star is an operator you do not own.",
    },
    "release.pulls.banner.CLASSIC_DOUBLE": {
        text: "Kernel, two rate-ups",
        description: "Banner type: Kernel Locating with two featured 6-stars.",
    },
    "release.pulls.banner.FESCLASSIC": {
        text: "Anniversary Kernel",
        description: "Banner type: the anniversary Kernel Locating banner.",
    },
    "release.pulls.banner.SPECIAL": {
        text: "Orienteering",
        description: "Banner type: Orienteering Headhunting, where the player picks three 6-star operators to share the rate.",
    },
    "release.pulls.banner.CLASSIC_ATTAIN": {
        text: "Kernel Special Headhunting",
        description: "Banner type: the Kernel version of Special Headhunting, whose first 6-star is one you do not own.",
    },
    "release.pulls.banner.BACKFLOW": {
        text: "Returning Headhunting",
        description: "Banner type: the banner offered to returning players.",
    },
    "release.pulls.banner.GACHAWITHSPECIFIED6": {
        text: "Standard",
        description: "Banner type: a Standard Headhunting pool that also names a six-star operator. Shown with the same word as the general Standard pool.",
    },
    "release.pulls.banner.other": {
        text: "Headhunting",
        description: "Fallback banner type for a rule the site does not know yet. Keep it neutral.",
    },
    "release.pulls.odds.copiesTail": {
        text: "{count, plural, other {# or more}}",
        description: "Label for the last row of the copy-count chart, which collects every higher count.",
    },
    "release.pulls.a11y.horizon": {
        text: "Projection horizon",
        description: "Accessible name for the control choosing how far ahead to project.",
    },
    "release.pulls.a11y.chartOdds": {
        text: "Chance of the rate-up operator against the number of pulls, from 0 to {max} pulls.",
        description: "Screen-reader description of the odds curve.",
    },
    "release.pulls.a11y.chartSim": {
        text: "How many pulls each simulated run needed. Median {median}, 90th percentile {p90}.",
        description: "Screen-reader description of the simulated distribution chart.",
    },
    "release.pulls.sim.rateUpChip": {
        text: "Rate-up",
        description: "Label marking a simulated pull that produced a featured operator.",
    },
    "release.pulls.sim.newestFirst": {
        text: "Newest first",
        description: "Caption before the row of simulated pull results, saying the leftmost tile is the latest pull.",
    },
    "release.pulls.sim.axisX": {
        text: "Pulls to reach your goal",
        description: "Horizontal axis title of the simulator histogram: how many pulls a run needed to get the copies wanted.",
    },
    "release.pulls.sim.axisY": {
        text: "Runs",
        description: "Vertical axis title of the simulator histogram: how many simulated runs finished in each bucket.",
    },
    "release.pulls.odds.axisX": {
        text: "Pulls",
        description: "Horizontal axis title of the odds chart. A 'pull' is one gacha draw.",
    },
    "release.pulls.odds.axisY": {
        text: "Chance",
        description: "Vertical axis title of the odds chart: the probability of getting the rate-up operator.",
    },
    "release.pulls.rule.share": {
        text: "{percent}% of 6★ pulls go to {count, plural, one {the rate-up} other {the # rate-ups}}",
        description: "Describes how much of the six-star rate a banner's featured operators take.",
    },
    "release.pulls.rule.sharePicked": {
        text: "Every 6★ is one of the {count} operators you pick, {each}% each",
        description: "Describes an Orienteering banner, where the player locks in three six-star operators and they take the whole six-star rate between them.",
    },
    "release.pulls.rule.noRateUp": {
        text: "No rate-up: no 6★ is boosted on this banner",
        description: "Describes a Special Headhunting banner, which has no featured six-star operator.",
    },
    "release.pulls.rule.carry": {
        text: "Shares a pity counter with other {scope} banners",
        description: "Note that pity carries across a banner family. 'scope' is Standard or Kernel.",
    },
    "release.pulls.rule.isolated": {
        text: "Pity starts at zero and is cleared when the banner ends",
        description: "Note that a banner tracks pity on its own.",
    },
    "release.pulls.rule.scope.standard": {
        text: "Standard",
        description: "Name of the rotating Standard Headhunting banner family.",
    },
    "release.pulls.rule.scope.kernel": {
        text: "Kernel",
        description: "Name of the Kernel Locating banner family for older operators.",
    },
    "release.pulls.rule.guarantee.linkage": {
        text: "The collab operator is handed over on pull {at, number}",
        description: "Describes the collaboration banner's hard guarantee.",
    },
    "release.pulls.rule.guarantee.linkageRepeat": {
        text: "Every {at, number} pulls without the collab operator hand one over, and the count restarts after each copy",
        description: "Describes the newer collaboration banners whose guarantee repeats: each run of that many pulls without the operator ends with one.",
    },
    "release.pulls.rule.guarantee.selectionSingle": {
        text: "Past {first, plural, one {# pull} other {# pulls}} without the rate-up, the next 6★ is the rate-up",
        description: "Describes the Focused Selection guarantee on a one-rate-up banner.",
    },
    "release.pulls.rule.guarantee.selection": {
        text: "Past {first, plural, one {# pull} other {# pulls}} the next 6★ is forced on-rate, and past {second} it is the other one",
        description: "Describes the Standard Selection guarantee on two-rate-up banners.",
    },
    "release.pulls.rule.guarantee.attain": {
        text: "The first 6★ is an operator you do not own",
        description: "Describes the Special Headhunting guarantee.",
    },
    "release.pulls.rule.spark": {
        text: "At {count, plural, one {# pull} other {# pulls}} the limited operator comes once more as a free bonus copy, without touching pity",
        description: "Describes the Limited banner's one-time gift: after that many total pulls the player receives an extra copy of the limited operator, which does not reset or advance the six-star pity counter.",
    },
    "release.pulls.resources.loadFailed": {
        text: "Couldn't load your account, so the fill button is off.",
        description: "Shown in the resources card, beside a Try again button, when the signed-in player's profile failed to load.",
    },
    "release.pulls.chanceLinks": {
        text: "See your chances in the {odds} or the {simulator}.",
        description: "Line under the banner plan linking to the two gacha pages. {odds} and {simulator} are links (release.pulls.chanceLinks.odds and .simulator).",
    },
    "release.pulls.chanceLinks.odds": {
        text: "Odds Calculator",
        description: "Link text naming the Odds Calculator page under Gacha.",
    },
    "release.pulls.chanceLinks.simulator": {
        text: "Pull Simulator",
        description: "Link text naming the Pull Simulator page under Gacha. A 'pull' is one gacha draw.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
