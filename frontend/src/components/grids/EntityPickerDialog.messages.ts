import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "grids";

export const messages = {
    "picker.title": {
        text: "Pick for row {row}, column {col}",
        description: "Title of the grid editor's picker dialog when the cell has no label. {row} and {col} are 1-based positions.",
    },
    "picker.titleLabelled": {
        text: "Pick: {label}",
        description: "Title of the grid editor's picker dialog. {label} is the cell's own label, e.g. 'Favorite Vanguard'.",
    },
    "picker.description": {
        text: "Choose an operator, skin, event or anything else for this cell.",
        description: "Line under the picker dialog's title.",
    },
    "picker.kinds": {
        text: "What to pick from",
        description: "Accessible name of the row of kind tabs (Operators, Skins, Events...) in the picker dialog.",
    },
    "picker.searchPlaceholder": {
        text: "Search {kind}",
        description: "Placeholder of the picker's search box. {kind} is the current tab's plural name, e.g. 'Operators'.",
    },
    "picker.error": {
        text: "Couldn't load this list.",
        description: "Shown in the picker when the current tab's list failed to load.",
    },
    "picker.empty": {
        text: "Nothing matches your search and filters.",
        description: "Shown in the picker when the search and the filter toggles leave nothing.",
    },
    "picker.showMore": {
        text: "Show more ({shown} of {total})",
        description: "Button under a long picker list that renders the next batch. {shown} is how many are shown, {total} how many match.",
    },
    "picker.previewBadge": {
        text: "CN",
        description: "Short badge on a picker tile for an operator released on the Chinese server but not yet on the reader's. Keep it to two or three letters.",
    },
    "picker.previewHint": {
        text: "Operators marked {badge} are out on the Chinese server and not yet on yours.",
        description: "Line under the picker's search box on the Operators tab when it lists operators not yet released on the reader's server. {badge} is the badge text, e.g. 'CN'.",
    },
    "picker.previewLabel": {
        text: "{name}, not yet released on your server",
        description: "Accessible name and tooltip of a picker tile for an operator only the Chinese server has released. {name} is the operator's name.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
