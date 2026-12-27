import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "stages";

export const messages = {
    "list.breadcrumb": {
        text: "Breadcrumb",
        description: "Used in 2 places: (1) Accessible name of the breadcrumb <nav> landmark at the top of the stage list. (2) Accessible name of the breadcrumb <nav> landmark above the stage title.",
    },
    "list.breadcrumb.collection": {
        text: "Collection",
        description: "First breadcrumb crumb, naming the section the stage list lives in.",
    },
    "list.breadcrumb.stages": {
        text: "Stages",
        description: "Used in 2 places: (1) Last breadcrumb crumb: this page. (2) Breadcrumb link back to the stage list. The last crumb is the stage's own code, which is game data.",
    },
    "list.blurb": {
        text: "Browse by story arc and code. Each stage opens to a faux-3D board and enemy-pathing simulator.",
        description: "Paragraph under the stage-list heading, explaining what the list offers.",
    },
    "list.counts": {
        text: "{stages} stages · {zones} zones · {categories} categories",
        description: "Muted meta line beside the stage-list heading. {stages} and {zones} are formatted counts, {categories} is a count; all are always more than one.",
    },
    "list.search.placeholder": {
        text: "Search event, code or stage…",
        description: "Placeholder in the stage-list search box. Ends with a single ellipsis character.",
    },
    "list.search.aria": {
        text: "Search stages",
        description: "Accessible name of the stage-list search box.",
    },
    "list.count.matches": {
        text: "{count, plural, one {{count} match} other {{count} matches}}",
        description: "How many stages the current search matches, beside the search box.",
    },
    "list.count.zones": {
        text: "{count, plural, one {{count} zone} other {{count} zones}}",
        description: "How many zones are listed when no search is active, beside the search box.",
    },
    "list.collapse": {
        text: "Collapse",
        description: "Button that folds every zone row in the list shut.",
    },
    "list.expandAll": {
        text: "Expand all",
        description: "Button that opens every zone row in the list.",
    },
    "list.filter.label": {
        text: "Stage category",
        description: "Accessible name of the row of category filter pills above the stage list; one category is shown at a time.",
    },
    "list.filter.all": {
        text: "All",
        description: "First category filter pill: no category filter. The other pills are named after the game's own modes and come from the registry.",
    },
    "list.empty": {
        text: "No stages match your search.",
        description: "Empty state in place of the stage list when the search and filter match nothing.",
    },
    "list.group.counts": {
        text: "{zones} zones · {stages} stages",
        description: "Counts beside a category heading. Both are numbers; the category name itself is the game's own mode name.",
    },
    "list.zone.collapse": {
        text: "Collapse {title}",
        description: "Accessible name of an open zone row's toggle. {title} is the zone/event name from the game data.",
    },
    "list.zone.expand": {
        text: "Expand {title}",
        description: "Accessible name of a closed zone row's toggle. {title} is the zone/event name from the game data.",
    },
    "list.zone.about": {
        text: "About {title}",
        description: "Accessible name of the zone thumbnail, which opens the enlarged-banner detail dialog. {title} is the zone/event name from the game data.",
    },
    "list.zone.ops": {
        text: "{count, plural, one {{count} stage} other {{count} stages}}",
        description: "How many stages a zone row holds; CM and Adverse versions share their Standard stage's count. The row is narrow, so keep it short. Do not abbreviate to 'op': players read 'OP' as Originite Prime.",
    },
    "list.zone.originitePrime": {
        text: "{count} OP",
        description: "Originite Prime a zone's first clears grant, CM and Adverse included, after a '·' separator. 'OP' is the players' own abbreviation for Originite Prime, the game's premium currency; use the abbreviation players of your server use.",
    },
    "list.zone.boss": {
        text: "{count} boss",
        description: "How many boss operations a zone row holds, after a '·' separator. Deliberately not inflected: it reads as a terse metric label, not a sentence.",
    },
    "list.card.boss": {
        text: "Boss",
        description: "Badge in the corner of a stage card marking an operation with a boss enemy. Very tight space.",
    },
    "list.card.sanity": {
        text: "{cost} ◆ Sanity",
        description: "Entry cost on a stage card. 'Sanity' is the game's own stamina currency and '◆' is its icon; {cost} is the number.",
    },
    "list.card.free": {
        text: "Free entry",
        description: "Shown on a stage card in place of the Sanity cost when the operation costs nothing to enter.",
    },
    "list.card.cm": {
        text: "CM",
        description: "Link on a stage card to the Challenge Mode version of the operation. Two characters at most.",
    },
    "list.card.adverse": {
        text: "Adverse",
        description: "Link on a stage card to the Adverse (harder Standard) version of a main story operation. Very tight space.",
    },
    "list.card.cm.label": {
        text: "{title}, Challenge Mode",
        description: "Accessible name of the CM link on a stage card. {title} is the stage name from the game data.",
    },
    "list.card.adverse.label": {
        text: "{title}, Adverse",
        description: "Accessible name of the Adverse link on a stage card. {title} is the stage name from the game data.",
    },
    "list.card.variant.unavailable": {
        text: "{label}, no stage page",
        description: "Accessible name and tooltip of a CM or Adverse chip on a stage card when that version has no level data, so it is not a link. {label} is list.card.cm.label or list.card.adverse.label.",
    },
    "list.hero.operations": {
        text: "{count, plural, one {operation} other {operations}}",
        description: "Unit after the operation count on the featured banner; the number is rendered just before it and is not part of this string.",
    },
    "list.hero.bosses": {
        text: "{count, plural, one {boss} other {bosses}}",
        description: "Unit after the boss count on the featured banner; the number is rendered just before it and is not part of this string.",
    },
    "list.hero.browse": {
        text: "Browse stages",
        description: "Used in 2 places: (1) Primary button on the featured banner: scroll to and open that event's row in the list. (2) Primary button of the event detail dialog: close it and expand that event's row in the list behind.",
    },
    "list.hero.details": {
        text: "Details",
        description: "Secondary button on the featured banner: open the enlarged-banner detail dialog.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
