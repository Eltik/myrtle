import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tierLists";

export const messages = {
    "edit.tierSettings.description": {
        text: "Customize the label, color, and description for this tier. Changes take effect when you save the list.",
        description: "Explains the tier settings dialog.",
    },
    "edit.tierSettings.label": {
        text: "Label",
        description: "Field label for the tier's own short name, such as S or A.",
    },
    "edit.tierSettings.labelPlaceholder": {
        text: "S, A, Pick-One, etc.",
        description: "Placeholder in the tier label field, giving examples of short tier names.",
    },
    "edit.tierSettings.labelHint": {
        text: 'Short labels like "S" or "A" read clearest; up to {max} characters.',
        description: "Explains the tier label field and gives its character limit. The quoted letters are example tier names.",
    },
    "edit.tierSettings.color": {
        text: "Color",
        description: "Field label for the tier's colour.",
    },
    "edit.tierSettings.descriptionPlaceholder": {
        text: "What earns a place in this tier?",
        description: "Placeholder in the tier description field.",
    },
    "edit.tierSettings.descriptionHint": {
        text: "Optional. Shown to viewers in the tier hover/detail.",
        description: "Explains where the tier description appears: in the hover card and the tier details dialog.",
    },
    "edit.tierSettings.operatorCount": {
        text: "{count, plural, one {entry} other {entries}} in this tier",
        description: "Follows the count of entries (operators, enemies, events or any other ranked thing) at the foot of the dialog; the number itself is rendered just before it.",
    },
    "edit.tierSettings.clearConfirmPrompt": {
        text: "Remove all?",
        description: "Asks the author to confirm emptying the tier of every operator.",
    },
    "edit.tierSettings.clear": {
        text: "Clear tier",
        description: "Button that takes every entry out of this tier and back into the pool.",
    },
    "edit.tierSettings.deleteConfirmPrompt": {
        text: "Delete this tier?",
        description: "Asks the author to confirm deleting the tier.",
    },
    "edit.tierSettings.delete": {
        text: "Delete tier",
        description: "Button that deletes this tier from the list.",
    },
    "edit.tierSettings.lastTier": {
        text: "Lists must have at least one tier.",
        description: "Shown in place of the delete button when this is the list's only tier.",
    },
    "edit.tierSettings.confirm": {
        text: "Confirm",
        description: "Button confirming a destructive action the author just asked for.",
    },
    "edit.tierSettings.cancel": {
        text: "Cancel",
        description:
            "Used in 6 places: (1) Button that backs out of a confirmation, or closes the dialog without saving. (2) Button that closes the kinds dialog without changing anything. (3) Button that closes the publish dialog without publishing. (4) Button that closes the create dialog without creating anything. (5) Button that closes the delete dialog without deleting anything. (6) Button that closes the dialog without saving.",
    },
    "edit.tierSettings.save": {
        text: "Save tier",
        description: "Button that applies the edited label, colour and description to the tier.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
