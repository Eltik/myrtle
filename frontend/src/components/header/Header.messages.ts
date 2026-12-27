import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

/** `header/**` and `lib/registry/**` share the `nav` namespace. */
export const namespace = "nav";

export const messages = {
    "header.skipToContent": {
        text: "Skip to content",
        description: "Link hidden until a keyboard user tabs to it, the first stop on every page. It jumps past the header to the page's own content.",
    },
    "header.homeLink": {
        text: "myrtle.moe home",
        description: "Accessible name of the logo link at the left of the header, which goes to the landing page. 'myrtle.moe' is the site's name and stays as-is.",
    },
    "header.home": {
        text: "Home",
        description: "Top-level nav link to the landing page.",
    },
    "header.collection": {
        text: "Collection",
        description: "Top-level nav menu grouping the reference browsers: game data (operators, enemies, stages), story and lore, music and news.",
    },
    "header.tools": {
        text: "Tools",
        description: "Top-level nav menu grouping the calculators and planners.",
    },
    "header.future": {
        text: "Future Content",
        description: "Top-level nav menu for content the Chinese server already has and the English one does not yet: the skins and pulls planners, upcoming events and banners, and the calendar.",
    },
    "header.fun": {
        text: "Fun",
        description: "Top-level nav menu for the non-serious tools: the randomizer, operator birthdays and grids.",
    },
    "header.gacha": {
        text: "Gacha",
        description: "Top-level nav menu for pull tracking and pull math. 'Gacha' is the game's random-draw system and stays as-is.",
    },
    "header.tierLists": {
        text: "Tier Lists",
        description: "Top-level nav link to the tier-list section, where operators are ranked into tiers.",
    },
    "header.players": {
        text: "Players",
        description: "Top-level nav menu for other people's profiles, search and the leaderboard.",
    },
    "header.collection.section.data": {
        text: "Game Data",
        description: "Section heading in the Collection menu over the combat reference browsers: operators, enemies and stages.",
    },
    "header.collection.section.lore": {
        text: "Story & Lore",
        description: "Section heading in the Collection menu over the story reader and the Archives (personnel files, factions).",
    },
    "header.collection.section.media": {
        text: "Media & News",
        description: "Section heading in the Collection menu over the in-game music gallery and the game news page.",
    },
    "header.collection.operators.label": {
        text: "Operators",
        description: "Collection menu entry for the operator (playable character) browser.",
    },
    "header.collection.operators.desc": {
        text: "Every operator released in Arknights",
        description: "Blurb under the Operators entry in the Collection menu. 'Arknights' is the game's name.",
    },
    "header.collection.enemies.label": {
        text: "Enemies",
        description: "Collection menu entry for the enemy browser.",
    },
    "header.collection.enemies.desc": {
        text: "Every enemy cataloged, with stats and traits",
        description: "Blurb under the Enemies entry in the Collection menu.",
    },
    "header.collection.stages.label": {
        text: "Stages",
        description: "Collection menu entry for the stage (mission map) browser.",
    },
    "header.collection.stages.desc": {
        text: "Every stage, mapped with an enemy-pathing simulator",
        description: "Blurb under the Stages entry in the Collection menu.",
    },
    "header.collection.stories.label": {
        text: "Stories",
        description: "Collection menu entry for the story reader and its library.",
    },
    "header.collection.stories.desc": {
        text: "Read every story in the game, with your progress synced",
        description: "Blurb under the Stories entry in the Collection menu.",
    },
    "header.collection.music.label": {
        text: "In-Game Music",
        description: "Collection menu entry for the gallery page that lists every piece of music in the game.",
    },
    "header.collection.music.desc": {
        text: "Every track in the game, where it plays, and a player that loops it like the game does",
        description: "Blurb under the In-Game Music entry in the Collection menu.",
    },
    "header.collection.news.label": {
        text: "News",
        description: "Collection menu entry for the game news page, which mirrors the in-game notice board.",
    },
    "header.collection.news.desc": {
        text: "The in-game notice board",
        description: "Blurb under the News entry in the Collection menu.",
    },
    "header.collection.archives.label": {
        text: "Archives",
        description: "Collection menu entry for the Archives: personnel files, the faction network and roster statistics.",
    },
    "header.collection.archives.desc": {
        text: "Personnel files, the faction network and the roster counted up",
        description: "Blurb under the Archives entry in the Collection menu.",
    },
    "header.gacha.community.label": {
        text: "Community",
        description: "Gacha menu entry for community-wide pull statistics.",
    },
    "header.gacha.community.desc": {
        text: "Pull rates, top operators, and timing across opted-in players",
        description: "Blurb under the Community entry in the Gacha menu. A 'pull' is one random draw; 'player' is the site's term; the game itself says 'Doctor'.",
    },
    "header.gacha.history.label": {
        text: "History",
        description: "Gacha menu entry for the visitor's own recorded pulls.",
    },
    "header.gacha.history.desc": {
        text: "Your synced pulls, rarity splits, and pity counters",
        description: "Blurb under the History entry in the Gacha menu. 'Pity' is the counter that guarantees a rare result after enough pulls.",
    },
    "header.players.myProfile.label": {
        text: "My Profile",
        description: "Players menu entry linking to the signed-in visitor's own profile.",
    },
    "header.players.myProfile.desc": {
        text: "Open your profile",
        description: "Blurb under the My Profile entry in the Players menu.",
    },
    "header.players.search.label": {
        text: "Search",
        description: "Used in 2 places: (1) Players menu entry for looking up another player. (2) Accessible name of the icon-only search button shown on narrow screens.",
    },
    "header.players.search.desc": {
        text: "Find profiles by nickname or UID",
        description: "Blurb under the Search entry in the Players menu. UID is the in-game account number.",
    },
    "header.players.leaderboard.label": {
        text: "Leaderboard",
        description: "Players menu entry for the score leaderboard.",
    },
    "header.players.leaderboard.desc": {
        text: "Top players ranked by score",
        description: "Blurb under the Leaderboard entry in the Players menu. 'Player' is the site's term; the game itself says 'Doctor'.",
    },
    "header.searchOperators": {
        text: "Search operators",
        description: "Accessible name of the wide search button in the header bar, which opens the command palette.",
    },
    "header.searchOperatorsPlaceholder": {
        text: "Search operators…",
        description: "Visible text inside the wide search button. Ends in a single ellipsis character.",
    },
    "header.support": {
        text: "Support",
        description: "Used in 2 places: (1) Label of the heart-icon link to the donation page. 'Support' here means financially supporting the site. (2) Menu item linking to the donation page. 'Support' here means financially supporting the site.",
    },
    "header.settings": {
        text: "Settings",
        description: "Used in 3 places: (1) Label of the cog-icon link to the settings page. (2) Link to the settings page. (3) Menu item linking to the settings page.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
