import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tierLists";

export const messages = {
    "edit.row.editTier": {
        text: 'Edit tier "{name}"',
        description: "Accessible name of a tier's label button in the editor, which opens its settings. {name} is the author's own tier label; keep the quotes.",
    },
    "edit.row.dropArea": {
        text: "Entries in tier {name}",
        description: "Accessible name of the area holding a tier's entries (operators, enemies, events or any other ranked thing), which is also the drop target. {name} is the author's own tier label.",
    },
    "edit.row.actions": {
        text: "Tier {name} actions",
        description: "Accessible name of the toolbar beside a tier row. {name} is the author's own tier label.",
    },
    "edit.row.moveUp": {
        text: "Move tier up",
        description: "Accessible name of the button that moves this tier one place up the board.",
    },
    "edit.row.settings": {
        text: "Tier settings",
        description: "Used in 2 places: (1) Accessible name of the button that opens this tier's settings dialog. (2) Title of the dialog for editing one tier.",
    },
    "edit.row.moveDown": {
        text: "Move tier down",
        description: "Accessible name of the button that moves this tier one place down the board.",
    },
    "edit.row.removeOperator": {
        text: "Remove {name} from tier {tier}",
        description: "Accessible name of the small cross on an operator tile in the editor, which takes that operator off the tier and back into the pool. {name} is the operator's name from the game data; {tier} is the author's own tier label.",
    },
    "edit.row.removeOperatorTitle": {
        text: "Remove from tier",
        description: "Tooltip on the small cross on an operator tile in the editor.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
