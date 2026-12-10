import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "meta";

/**
 * Page titles and descriptions passed to `seo()` from every route's `head()`.
 *
 * They live here, not next to the routes, because `src/routes/**` is a file-based route tree
 * and a `*.messages.ts` dropped in there would be read as a route module. `lib/meta.ts` is the
 * one module every `head()` resolves them through, so the text sits next to it.
 *
 * `dynamic: true` is about what the extractor can see, not how keys are written (the call
 * sites are plain literals, `t("enemies.title")`): `scripts/i18n-extract.mjs` collects usage
 * from bindings initialised by `useT(...)`, and `head()` is not a component, so it resolves
 * through `metaT()`. Without the flag every key below is reported defined-but-unused and the
 * real dead keys are lost in the noise.
 */
export const messages = {
    "root.title": {
        text: "Myrtle",
        description: "Site name, used as the default document title and in the `X • Myrtle` suffix.",
    },
    "root.notFoundTitle": {
        text: "Page not found",
        description: "Document title of the 404 page, shown when no page exists at the address. The site name is appended as `Page not found • Myrtle`.",
    },
    "root.description": {
        text: "Arknights companion: operators, rosters, tier lists.",
        description: "Site-wide meta description, used on any page that does not set its own.",
    },

    "home.title": {
        text: "Myrtle",
        description: "Document title of the landing page. The site name on its own, deliberately.",
    },
    "home.description": {
        text: "Track your roster, scout community pulls, and look up every operator.",
        description: "Meta description of the landing page.",
    },

    "operators.title": {
        text: "Operators",
        description: "Document title of the operator index.",
    },
    "operators.description": {
        text: "View all operators released in Arknights.",
        description: "Meta description of the operator index.",
    },
    "operator.fallbackTitle": {
        text: "Operator",
        description: "Document title of an operator page whose data failed to load, so no operator name is known.",
    },

    "enemies.title": {
        text: "Enemies",
        description: "Document title of the enemy index.",
    },
    "enemies.description": {
        text: "View every enemy cataloged in Arknights.",
        description: "Meta description of the enemy index.",
    },
    "enemy.fallbackTitle": {
        text: "Enemy",
        description: "Document title of an enemy page whose data failed to load, so no enemy name is known.",
    },
    "enemy.descriptionFallback": {
        text: "Enemy {index}",
        description: "Meta description of an enemy page that has no description text of its own. `{index}` is the in-game enemy code, e.g. `B1`.",
    },

    "archives.title": {
        text: "Archives",
        description: "Document title of the Archives page: personnel files, the faction network and roster statistics.",
    },
    "archives.description": {
        text: "Arknights personnel files, the faction network the game draws, and the whole roster counted up: races, birthplaces, heights, infection and more.",
        description: "Meta description of the Archives page.",
    },
    "stories.title": {
        text: "Stories",
        description: "Document title of the story library (the Archives reader).",
    },
    "stories.description": {
        text: "Read every Arknights story: main chapters, events and operator records.",
        description: "Meta description of the story library.",
    },
    "music.title": {
        text: "In-Game Music",
        description: "Document title of the gallery page that lists every piece of music in the game.",
    },
    "music.description": {
        text: "Every Arknights track: battle themes, lobby music, story scenes and map music, with where each one plays and a player that loops it like the game.",
        description: "Meta description of the In-Game Music gallery page.",
    },
    "story.title": {
        text: "{name} - Story",
        description: "Document title of one story. `{name}` is the group and story name from game data.",
    },
    "story.description": {
        text: "Read {name} in the Arknights story reader.",
        description: "Meta description of one story. `{name}` is the group and story name from game data.",
    },

    "stages.title": {
        text: "Stages",
        description: "Document title of the stage index.",
    },
    "stages.description": {
        text: "Browse every Arknights stage with an enemy pathing simulator.",
        description: "Meta description of the stage index.",
    },
    "stage.title": {
        text: "{name} - Stage",
        description: "Document title of one stage. `{name}` is the stage code, optionally followed by the stage name - both come from game data and are not translated here.",
    },
    "stage.description": {
        text: "Tile layout and enemy pathing for {name} in Arknights.",
        description: "Meta description of one stage. `{name}` is the stage code and name from game data.",
    },

    "tierLists.title": {
        text: "Tier Lists",
        description: "Document title of the tier-list browser.",
    },
    "tierLists.description": {
        text: "Browse official and community tier lists for Arknights operators.",
        description: "Meta description of the tier-list browser.",
    },
    "tierList.fallbackTitle": {
        text: "Tier List",
        description: "Document title of a tier-list page whose data failed to load, so no list title is known.",
    },
    "tierList.descriptionFallback": {
        text: "{type, select, official {Official tier list with {count} tiers on myrtle.moe.} other {Community tier list with {count} tiers on myrtle.moe.}}",
        description: "Meta description of a tier list whose author wrote none. `{type}` is `official` or `community`; `{count}` is the number of tiers and is deliberately not pluralised, matching the English source.",
    },
    "myTierLists.title": {
        text: "My Tier Lists",
        description: "Document title of the signed-in user's own tier lists.",
    },
    "myTierLists.description": {
        text: "Manage, edit, and share the tier lists you've created.",
        description: "Meta description of the signed-in user's own tier lists.",
    },
    "editTierList.title": {
        text: "Edit Tier List",
        description: "Document title of the tier-list editor.",
    },
    "editTierList.description": {
        text: "Edit your tier list.",
        description: "Meta description of the tier-list editor.",
    },
    "grids.title": {
        text: "Grids",
        description: "Document title of the grid browser. A grid is a board of labelled cells filled with operators and other picks.",
    },
    "grids.description": {
        text: "Fill a grid of Arknights prompts with your picks, share it, or use one as a template.",
        description: "Meta description of the grid browser.",
    },
    "grid.fallbackTitle": {
        text: "Grid",
        description: "Document title of a grid page whose data failed to load.",
    },
    "grid.descriptionFallback": {
        text: "A {rows} by {cols} Arknights grid by {owner} on myrtle.moe.",
        description: "Meta description of a grid whose owner wrote none. {rows} and {cols} are its size; {owner} is the owner's display name.",
    },
    "myGrids.title": {
        text: "My Grids",
        description: "Document title of the signed-in user's own grids.",
    },
    "myGrids.description": {
        text: "Create, edit, and share your grids.",
        description: "Meta description of the signed-in user's own grids.",
    },
    "editGrid.title": {
        text: "Edit Grid",
        description: "Document title of the grid editor.",
    },
    "editGrid.description": {
        text: "Edit your grid.",
        description: "Meta description of the grid editor.",
    },

    "user.fallbackTitle": {
        text: "Player",
        description: "Document title of a player profile whose data failed to load. `Doctor` is what Arknights calls the player.",
    },
    "user.tabTitle": {
        text: "{name} · {tab, select, roster {Roster} stats {Stats} score {Score} inventory {Inventory} plans {Plans} enemies {Enemies} other {Profile}}",
        description: "Document title of a player profile opened on one tab, from a link that names the tab. `{name}` is the player's nickname; `{tab}` is the tab's id, and each branch is that tab's name as the profile's tab bar shows it.",
    },
    "user.description": {
        text: "{hasLevel, select, yes {{hasGrade, select, yes {Player profile • Lv {level} • {grade}} other {Player profile • Lv {level}}}} other {{hasGrade, select, yes {Player profile • {grade}} other {Player profile}}}}",
        description: "Meta description of a player profile that has no resume text. `{hasLevel}` and `{hasGrade}` are `yes` or `no` and say which of the two optional fragments the profile has; `{level}` is the account level and `{grade}` the account grade.",
    },
    "userLeaderboard.title": {
        text: "Leaderboard",
        description: "Document title of the player leaderboard.",
    },
    "userLeaderboard.description": {
        text: "Top players ranked by score across servers.",
        description: "Meta description of the player leaderboard. `Doctors` is what Arknights calls its players.",
    },
    "userSearch.title": {
        text: "Search Players",
        description: "Document title of player search. `Doctors` is what Arknights calls its players.",
    },
    "userSearch.description": {
        text: "Find and browse user profiles.",
        description: "Meta description of player search.",
    },

    "gachaCommunity.title": {
        text: "Gacha · Community",
        description: "Document title of community-wide gacha statistics. The separator is a middle dot.",
    },
    "gachaCommunity.description": {
        text: "Community-wide gacha statistics: pull rates, most-pulled operators, and pull timing across opted-in players.",
        description: "Meta description of community-wide gacha statistics.",
    },
    "gachaHistory.title": {
        text: "Gacha · My History",
        description: "Document title of the signed-in user's own gacha history. The separator is a middle dot.",
    },
    "gachaHistory.description": {
        text: "Your personal gacha pull history, pity counters, and operator statistics.",
        description: "Meta description of the signed-in user's own gacha history.",
    },
    "gachaOdds.title": {
        text: "Gacha · Odds Calculator",
        description: "Document title of the page showing the chance of getting a rate-up operator within a number of pulls. The separator is a middle dot.",
    },
    "gachaOdds.description": {
        text: "Your chance of getting a rate-up operator, and how many copies, within a given number of pulls on any banner type.",
        description: "Meta description of the gacha odds calculator. 'Rate-up' is the boosted-chance operator on a banner.",
    },
    "gachaSimulator.title": {
        text: "Gacha · Pull Simulator",
        description: "Document title of the page that rolls a simulated banner. The separator is a middle dot.",
    },
    "gachaSimulator.description": {
        text: "Roll a simulated Arknights banner one pull or ten at a time, and see how many pulls a target usually takes.",
        description: "Meta description of the gacha pull simulator.",
    },

    "stats.title": {
        text: "Stats",
        description: "Document title of the site-wide index counts page.",
    },
    "stats.description": {
        text: "A live count of every operator, skill, module, tier list, and roster indexed on myrtle.moe.",
        description: "Meta description of the site-wide index counts page.",
    },

    "changelog.title": {
        text: "Changelog",
        description: "Document title of the changelog.",
    },
    "changelog.description": {
        text: "Every commit shipped to myrtle.moe, pulled live from GitHub and grouped by day, week, and month.",
        description: "Meta description of the changelog.",
    },

    "announcements.title": {
        text: "Game news",
        description: "Document title of the page that mirrors the in-game notice board.",
    },
    "announcements.description": {
        text: "The Arknights in-game notice board, straight from the official servers: events, banners and maintenance, checked every few minutes.",
        description: "Meta description of the game news page.",
    },

    "settings.title": {
        text: "Settings",
        description: "Document title of account settings.",
    },
    "settings.description": {
        text: "Manage your account, profile, and preferences.",
        description: "Meta description of account settings.",
    },

    "oauthAuthorize.title": {
        text: "Authorize an application",
        description: "Document title of the consent page another site sends a player to, to confirm who they are (OAuth).",
    },
    "oauthAuthorize.description": {
        text: "Choose whether another site may confirm who you are on myrtle.moe.",
        description: "Meta description of the consent page.",
    },

    "privacy.title": {
        text: "Privacy Policy",
        description: "Document title of the privacy policy.",
    },
    "privacy.description": {
        text: "What Myrtle stores about you, who can see it, and how to delete it.",
        description: "Meta description of the privacy policy.",
    },
    "terms.title": {
        text: "Terms of Service",
        description: "Document title of the terms of service.",
    },
    "terms.description": {
        text: "Legal agreement governing your use of Myrtle.",
        description: "Meta description of the terms of service.",
    },

    "toolsDps.title": {
        text: "DPS Calculator",
        description: "Document title of the damage-per-second calculator.",
    },
    "toolsDps.description": {
        text: "Compare Arknights operator DPS across varying enemy DEF, RES, or target count. Configure skills, modules, buffs, and conditionals.",
        description: "Meta description of the DPS calculator. DEF and RES are the in-game defence and magic-resistance stats.",
    },
    "toolsHps.title": {
        text: "HPS Calculator",
        description: "Document title of the healing-per-second calculator.",
    },
    "toolsHps.description": {
        text: "Compare Arknights healer HPS across target counts and team buffs. Configure skills, modules, buffs, and conditionals.",
        description: "Meta description of the HPS calculator.",
    },
    "toolsSquadBuilder.title": {
        text: "Squad Builder",
        description: "Document title of the squad builder tool.",
    },
    "toolsSquadBuilder.description": {
        text: "Build an Arknights squad of 12 plus a support, check its coverage, DP and synergies, save up to four squads and share a link.",
        description: "Meta description of the squad builder tool.",
    },
    "toolsRecruitment.title": {
        text: "Recruitment Calculator",
        description: "Document title of the recruitment tag calculator.",
    },
    "toolsRecruitment.description": {
        text: "Pick your Arknights recruitment tags and see every combination, ranked by the lowest rarity it guarantees.",
        description: "Meta description of the recruitment tag calculator.",
    },
    "toolsPlanner.title": {
        text: "Operator Planner",
        description: "Document title of the operator upgrade planner.",
    },
    "toolsPlanner.description": {
        text: "Plan your operator promotion, level, skill, and module targets.",
        description: "Meta description of the operator upgrade planner.",
    },
    "toolsRandomizer.title": {
        text: "Randomizer",
        description: "Document title of the random stage/squad roller.",
    },
    "toolsRandomizer.description": {
        text: "Roll a random Arknights stage, squad, and challenge modifier. Signed in, you can limit rolls to stages you've cleared and operators you own.",
        description: "Meta description of the random stage/squad roller.",
    },
    "toolsBirthdays.title": {
        text: "Birthdays",
        description: "Document title of the operator birthday calendar.",
    },
    "toolsBirthdays.description": {
        text: "View and track Arknights operator birthdays.",
        description: "Meta description of the operator birthday calendar.",
    },
    "toolsOperatorQuiz.title": {
        text: "Operator Quiz",
        description: "Document title of the name-every-operator game.",
    },
    "toolsOperatorQuiz.description": {
        text: "How many Arknights operators can you name from memory? Type names against the clock and watch their chibis fill the board.",
        description: "Meta description of the name-every-operator game.",
    },
    "toolsSilhouetteQuiz.title": {
        text: "Silhouette Quiz",
        description: "Document title of the name-the-operator-from-their-silhouette game.",
    },
    "toolsSilhouetteQuizRun.title": {
        text: "Silhouette Quiz run",
        description: "Document title of one posted run of the silhouette game.",
    },
    "toolsSilhouetteQuizRun.playerTitle": {
        text: "{name}'s Silhouette Quiz run",
        description: "Document title of one posted silhouette quiz run whose player is known. `{name}` is the player's nickname.",
    },
    "toolsSilhouetteQuizRun.summary": {
        text: "{score} points, {named} of {rounds} operators named in {time}. {mode}, {art}, {pool}.",
        description:
            "Meta description of one posted silhouette quiz run, shown under the link when it is shared. `{score}` is the run's points, `{named}` and `{rounds}` how many silhouettes were named out of how many, `{time}` the run's clock (HH:MM:SS), and `{mode}`, `{art}`, `{pool}` the run's options as the run page labels them (e.g. `20 rounds`, `All art`, `Hard`).",
    },
    "toolsSilhouetteQuizStats.title": {
        text: "Silhouette Quiz statistics",
        description: "Document title of the page showing which operators players struggle to name in the silhouette game.",
    },
    "toolsSilhouetteQuizStats.description": {
        text: "Which Arknights operators players struggle to name from their silhouette, who they mistake them for, and the daily Easy, Medium and Hard tiers.",
        description: "Meta description of the silhouette game statistics page.",
    },
    "toolsSilhouetteQuiz.description": {
        text: "Who's that operator? Name Arknights operators from the silhouette of their art, with hints, streaks and an endless mode.",
        description: "Meta description of the name-the-operator-from-their-silhouette game.",
    },
    "futureSkins.title": {
        text: "Skins Planner",
        description: "Document title of the page budgeting Originite Prime against outfits coming to the English server.",
    },
    "futureSkins.description": {
        text: "Pick the outfits coming to EN and see whether your Originite Prime covers them, event by event.",
        description: "Meta description of the Skins Planner. EN is the English game server.",
    },
    "futurePulls.title": {
        text: "Pulls Planner",
        description: "Document title of the page budgeting gacha pulls against banners coming to the English server. A 'pull' is one draw.",
    },
    "futurePulls.description": {
        text: "Project your Orundum and permits, then plan how many pulls to spend on each banner coming to EN.",
        description: "Meta description of the Pulls Planner. Orundum and permits are the game's gacha currencies; EN is the English game server.",
    },
    "futureEvents.title": {
        text: "Events & Banners",
        description: "Document title of the list of CN events and banners with their expected English-server dates.",
    },
    "futureEvents.description": {
        text: "When CN events and banners land on EN: confirmed, announced, or estimated with a band.",
        description: "Meta description of the Events & Banners page. CN and EN are the Chinese and English game servers.",
    },
    "futureCalendar.title": {
        text: "Future Content Calendar",
        description: "Document title of the month calendar of events, banners and outfits expected on the English server.",
    },
    "futureCalendar.description": {
        text: "A month-by-month calendar of the events, banners, and outfits expected on EN.",
        description: "Meta description of the Future Content calendar. EN is the English game server.",
    },

    "admin.title": {
        text: "myrtle.moe · admin",
        description: "Document title of the internal operations console. `myrtle.moe` is the domain and stays as-is; the separator is a middle dot.",
    },
    "admin.description": {
        text: "Operations console for myrtle.moe.",
        description: "Meta description of the internal operations console.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages, dynamic: true });
