import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "admin";

export const messages = {
    "translations.head.kicker": {
        text: "Manage",
        description: "Small label above the Translations page title: the admin area this page belongs to.",
    },
    "translations.head.title": {
        text: "Translations",
        description: "Title of the admin page for translating the site's interface text.",
    },
    "translations.head.sub": {
        text: "Pick a language, then work through what's out of date or missing. {shortcut} saves and moves to the next string.",
        description: "Line under the Translations title. {shortcut} is the keyboard shortcut, e.g. '⌘↵' on a Mac or 'Ctrl↵' elsewhere.",
    },

    "translations.locale.hidden": {
        text: "Hidden",
        description: "Badge on a language card: the language exists but is not offered to visitors yet.",
    },
    "translations.locale.viewOnly": {
        text: "View only",
        description: "Badge on a language card: you can read this language's strings but not change them.",
    },
    "translations.locale.pct": {
        text: "{pct}%",
        description: "Share of a language's strings that are translated and up to date, on its card. {pct} is an already-formatted number such as '95.5'.",
    },
    "translations.locale.line": {
        text: "{done} done · {stale} out of date · {missing} missing",
        description: "Line under a language's progress bar. {done}, {stale} and {missing} are formatted numbers. Keep the middle dots.",
    },
    "translations.locale.complete": {
        text: "Complete",
        description: "Line under a language's progress bar when nothing is out of date or missing.",
    },
    "translations.locale.loadFailed": {
        text: "Couldn't load the languages.",
        description: "Shown in place of the language cards when the language list failed to load.",
    },
    "translations.locale.none": {
        text: "There are no languages to translate yet.",
        description: "Shown in place of the language cards when the site has no languages besides English.",
    },

    "translations.list.search": {
        text: "Search…",
        description: "Placeholder in the search box above the list of strings. Keep it very short: the box can be under 100px wide. It matches the key, the English text and the translation.",
    },
    "translations.list.searchLabel": {
        text: "Search strings",
        description: "Accessible name of the search box above the list of strings.",
    },
    "translations.filter.label": {
        text: "Status",
        description: "Accessible name of the status dropdown (To do, Out of date, Missing, All) above the list of strings.",
    },
    "translations.filter.todo": {
        text: "To do",
        description: "Status dropdown option: strings that are out of date or missing. A count is shown next to it.",
    },
    "translations.filter.stale": {
        text: "Out of date",
        description: "Status dropdown option: strings whose English changed after they were translated. A count is shown next to it.",
    },
    "translations.filter.untranslated": {
        text: "Missing",
        description: "Status dropdown option: strings with no translation. A count is shown next to it.",
    },
    "translations.filter.translated": {
        text: "Done",
        description: "Status dropdown option that lists only strings translated and up to date. Same word as the 'Done' badge.",
    },
    "translations.filter.all": {
        text: "All",
        description: "Status dropdown option that lists every string.",
    },
    "translations.area.label": {
        text: "Area",
        description: "Accessible name of the dropdown that narrows the list to one part of the site (a message namespace such as 'operators').",
    },
    "translations.area.all": {
        text: "All areas",
        description: "Area dropdown option (and its default display) that lists strings from every part of the site. Keep it short: it sits in a narrow dropdown.",
    },

    "translations.status.translated": {
        text: "Done",
        description: "Badge on a string that is translated and up to date.",
    },
    "translations.status.stale": {
        text: "Out of date",
        description: "Badge on a string whose English changed after it was translated.",
    },
    "translations.status.untranslated": {
        text: "Missing",
        description: "Badge on a string that has no translation yet.",
    },

    "translations.list.emptyFiltered": {
        text: "Nothing left here for {language}.",
        description: "Shown in the list when the chosen status has no strings. {language} is the language's English name.",
    },
    "translations.list.emptyAll": {
        text: "No strings match.",
        description: "Shown in the list when the search or area finds no strings at all.",
    },
    "translations.list.error": {
        text: "Couldn't load these strings.",
        description: "Shown in the list when it failed to load.",
    },
    "translations.list.retry": {
        text: "Try again",
        description: "Button that reloads the list after it failed to load.",
    },
    "translations.list.more": {
        text: "Load more",
        description: "Button at the bottom of the list that loads the next batch of strings.",
    },
    "translations.list.shown": {
        text: "{shown} of {total} shown",
        description: "Caption at the bottom of a long list. {shown} and {total} are formatted numbers.",
    },

    "translations.editor.back": {
        text: "All strings",
        description: "Button on phones that goes from the editor back to the list of strings.",
    },
    "translations.editor.title": {
        text: "{english} · {native}",
        description: "Editor heading: the language's English name and its own name, e.g. 'Japanese · 日本語'. Keep the middle dot.",
    },
    "translations.editor.english": {
        text: "English",
        description: "Label over the English text being translated.",
    },
    "translations.editor.writtenAgainst": {
        text: "Your translation was written against:",
        description: "Shown for an out-of-date string, before the earlier English marked up with what changed since.",
    },
    "translations.editor.diffNote": {
        text: "Struck-through words were removed from the English; underlined words were added.",
        description: "Caption explaining the markup of the comparison above it.",
    },
    "translations.editor.writtenAgainstUnknown": {
        text: "The English changed after this was translated, but the earlier version wasn't recorded. Re-read it and save to confirm.",
        description: "Shown for an out-of-date string saved before the site started keeping the earlier English.",
    },
    "translations.editor.context": {
        text: "Context:",
        description: "Bold label before the developer's note on where and how the string is used.",
    },
    "translations.editor.keep": {
        text: "Keep these exactly as written. Click one to insert it:",
        description: "Label before the chips listing the placeholders the translation must keep unchanged. Clicking a chip types it into the translation box at the cursor.",
    },
    "translations.editor.insertArg": {
        text: "Insert {placeholder} at the cursor",
        description: "Tooltip on a placeholder chip. {placeholder} is the placeholder itself in braces, for example {count}.",
    },
    "translations.editor.forms": {
        text: "Wordings",
        description: "Label over the tables that list the alternative wordings of a plural or choice placeholder.",
    },
    "translations.editor.translation": {
        text: "Translation",
        description: "Label over the box where the translation is written.",
    },
    "translations.editor.placeholder": {
        text: "Write the translation",
        description: "Placeholder in the empty translation box.",
    },
    "translations.editor.placeholderReadOnly": {
        text: "You have View access on this language, so this is read-only.",
        description: "Placeholder in the translation box when you may only read this language.",
    },
    "translations.editor.insertArgMissing": {
        text: "Insert {placeholder} at the cursor. The translation is missing it.",
        description: "Tooltip and screen-reader name of a placeholder chip whose placeholder the translation has dropped. {placeholder} is the placeholder itself in braces, for example {count}.",
    },
    "translations.editor.argMissing": {
        text: "missing",
        description: "Screen-reader text after a placeholder chip whose placeholder the translation has dropped (read-only view).",
    },
    "translations.editor.missing": {
        text: "{count, plural, one {Add {names}, including both braces, before saving. The site fills it in with a real value.} other {Add {names}, including the braces, before saving. The site fills them in with real values.}}",
        description: "Error under the translation box when it drops placeholders. {names} is a list such as '{title} and {when}'; {count} is how many.",
    },
    "translations.editor.position": {
        text: "{index} of {total}",
        description: "Footer of the editor: where this string sits in the list. Both are formatted numbers.",
    },
    "translations.editor.lastSaved": {
        text: "last saved {when}",
        description: "Footer of the editor, after a middle dot. {when} is a short relative time such as '2d ago'. Lowercase.",
    },
    "translations.editor.never": {
        text: "never translated",
        description: "Footer of the editor, after a middle dot, for a string with no translation. Lowercase.",
    },
    "translations.editor.revisions": {
        text: "{count, plural, one {# revision} other {# revisions}}",
        description: "Footer of the editor, after a middle dot: how many times this translation has been changed.",
    },
    "translations.editor.skip": {
        text: "Skip",
        description: "Button that moves to the next string without saving.",
    },
    "translations.editor.saveNext": {
        text: "Save & next",
        description: "Button that saves the translation and opens the next string. A keyboard shortcut is shown beside it.",
    },
    "translations.editor.markCurrent": {
        text: "Mark as current",
        description: "Replaces the save button when the source text changed but the translation was left as is: confirms the translation still fits the new source and opens the next string. A keyboard shortcut is shown beside it.",
    },
    "translations.editor.more": {
        text: "More actions",
        description: "Accessible name of the '⋯' button that opens the editor's extra actions.",
    },
    "translations.editor.history": {
        text: "History",
        description: "Menu item that opens every earlier version of this translation.",
    },
    "translations.editor.discard": {
        text: "Discard edits",
        description: "Menu item that throws away unsaved typing and puts back the saved translation.",
    },
    "translations.editor.clear": {
        text: "Clear translation",
        description: "Menu item that deletes this translation, so the site shows English again.",
    },

    "translations.args.kind.plain": {
        text: "text",
        description: "Label on a placeholder whose value is dropped in as-is, such as a name. Lowercase, shown on a small chip.",
    },
    "translations.args.kind.number": {
        text: "number",
        description: "Label on a placeholder holding a number. Lowercase, shown on a small chip.",
    },
    "translations.args.kind.date": {
        text: "date",
        description: "Label on a placeholder holding a date. Lowercase, shown on a small chip.",
    },
    "translations.args.kind.time": {
        text: "time",
        description: "Label on a placeholder holding a time of day. Lowercase, shown on a small chip.",
    },
    "translations.args.kind.plural": {
        text: "plural",
        description: "Label on a placeholder that picks a wording by how many there are. Lowercase, shown on a small chip.",
    },
    "translations.args.kind.selectordinal": {
        text: "ordinal",
        description: "Label on a placeholder that picks a wording by rank: 1st, 2nd, 3rd. Lowercase, shown on a small chip.",
    },
    "translations.args.kind.select": {
        text: "choice",
        description: "Label on a placeholder that picks a wording from a fixed set of named cases. Lowercase, shown on a small chip.",
    },
    "translations.args.pluralIntro": {
        text: "The site picks one of these wordings by the number. {language} uses {count}.",
        description: "Explains the table under a plural placeholder. {language} is the language name; {count} is an already-worded count such as '4 forms'.",
    },
    "translations.args.pluralCount": {
        text: "{count, plural, one {# form} other {# forms}}",
        description: "The {count} written into the sentence above it. Use your language's own plural forms here.",
    },
    "translations.args.selectIntro": {
        text: "The site picks one of these wordings by which case applies. Keep every case the English has.",
        description: "Explains the table under a choice placeholder, where the cases are named rather than counted.",
    },
    "translations.args.colForm": {
        text: "Form",
        description: "Column heading over the names of a placeholder's wordings: one, few, other.",
    },
    "translations.args.colApplies": {
        text: "Applies to",
        description: "Column heading over the numbers that select each wording.",
    },
    "translations.args.colEnglish": {
        text: "English",
        description: "Column heading over the English wording for each form.",
    },
    "translations.args.exact": {
        text: "exactly {value}",
        description: "What an '=0' style form applies to. {value} is the number it matches exactly.",
    },
    "translations.args.anythingElse": {
        text: "anything else",
        description: "What the 'other' form applies to: every number no earlier form claimed.",
    },
    "translations.args.formMissing": {
        text: "Missing",
        description: "Badge on a form the language needs but the translation does not have yet, which makes the site fall back to 'other'.",
    },

    "translations.done.title": {
        text: "All caught up in {language}",
        description: "Shown in place of the editor when the chosen status has nothing left. {language} is the language's English name.",
    },
    "translations.done.desc": {
        text: "Switch language above, or look at every string.",
        description: "Line under 'All caught up'.",
    },
    "translations.done.showAll": {
        text: "Show all strings",
        description: "Button that lists every string in this language, whatever its status or area.",
    },
    "translations.noMatch.title": {
        text: "No strings match",
        description: "Shown in place of the editor when the search or area finds nothing.",
    },
    "translations.noMatch.desc": {
        text: "Try another search, or look in every area.",
        description: "Line under 'No strings match'.",
    },
    "translations.noMatch.reset": {
        text: "Clear search",
        description: "Button that clears the search box and the area filter.",
    },

    "translations.history.title": {
        text: "History",
        description: "Title of the side panel listing earlier versions of one translation.",
    },
    "translations.history.desc": {
        text: "{key} · {language}",
        description: "Line under the History title. {key} is the string's id, {language} the language's English name. Keep the middle dot.",
    },
    "translations.history.empty": {
        text: "Nobody has changed this translation yet.",
        description: "Shown in the History panel when there are no earlier versions.",
    },
    "translations.history.error": {
        text: "Couldn't load the history.",
        description: "Shown in the History panel when it failed to load.",
    },
    "translations.history.by": {
        text: "by {actor}",
        description: "Who made a change, after its time. {actor} is the account's nickname, or the deleted-account label.",
    },
    "translations.history.deletedAccount": {
        text: "Deleted account",
        description: 'Stands in for the author of a History row whose account no longer exists. Fills {actor} in "by {actor}".',
    },
    "translations.history.wasEmpty": {
        text: "(was untranslated)",
        description: "Shown in place of the earlier value when there was no translation before. Keep the parentheses.",
    },
    "translations.history.cleared": {
        text: "(cleared)",
        description: "Shown in place of the new value when the change removed the translation. Keep the parentheses.",
    },
    "translations.history.revert": {
        text: "Revert to this",
        description: "Button on a History row that writes the value it replaced back.",
    },

    "translations.toast.saved": {
        text: "Translation saved",
        description: "Toast title after a translation was saved.",
    },
    "translations.toast.saved.desc": {
        text: "{key} · {language}",
        description: "Toast body after a save. {key} is the string's id, {language} the language's English name. Keep the middle dot.",
    },
    "translations.toast.saveFailed": {
        text: "Couldn't save the translation",
        description: "Toast title when saving a translation failed.",
    },
    "translations.toast.cleared": {
        text: "Translation cleared",
        description: "Toast title after a translation was deleted.",
    },
    "translations.toast.cleared.desc": {
        text: "{key} shows English in {language} again.",
        description: "Toast body after a translation was deleted. {key} is the string's id, {language} the language's English name.",
    },
    "translations.toast.clearFailed": {
        text: "Couldn't clear the translation",
        description: "Toast title when deleting a translation failed.",
    },
    "translations.toast.reverted": {
        text: "Translation reverted",
        description: "Toast title after an earlier version was written back.",
    },
    "translations.toast.reverted.desc": {
        text: "{key} is back to an earlier version.",
        description: "Toast body after a revert. {key} is the string's id.",
    },
    "translations.toast.revertFailed": {
        text: "Couldn't revert the translation",
        description: "Toast title when writing an earlier version back failed.",
    },

    "translations.bulk.open": {
        text: "Import / export",
        description: "Button in the Translations page header that opens the panel for downloading and uploading translation files.",
    },
    "translations.bulk.title": {
        text: "Import and export",
        description: "Title of the side panel for downloading strings as a file and uploading translated files.",
    },
    "translations.bulk.desc": {
        text: "{language} · JSON files, one line per string",
        description: "Line under the Import and export title. {language} is the language's English name. Keep the middle dot.",
    },
    "translations.bulk.export.heading": {
        text: "Download",
        description: "Heading of the panel section with the download buttons.",
    },
    "translations.bulk.export.help": {
        text: "Translate the text after each colon and keep everything else as it is: the keys, the quotes, and anything in curly braces. Strings you leave in English are skipped on upload unless you switch that on. Leave the @source block at the end as it is: it lets the upload spot English that changed after you downloaded.",
        description: "Instructions under the Download heading. '@source' is the literal name of a block in the file; keep it untranslated. 'Anything in curly braces' means placeholders such as the count in '{count} operators', which must stay untranslated.",
    },
    "translations.bulk.export.todo": {
        text: "{count, plural, one {Missing string (#)} other {Missing strings (#)}}",
        description: "Button that downloads the untranslated and out-of-date strings with their English text. # is the formatted count.",
    },
    "translations.bulk.export.all": {
        text: "All strings",
        description: "Button that downloads every string: the current translation where there is one, the English text elsewhere.",
    },
    "translations.bulk.export.failed": {
        text: "Couldn't download the strings",
        description: "Toast title when building the download failed.",
    },
    "translations.bulk.import.heading": {
        text: "Upload",
        description: "Heading of the panel section for uploading a translated file.",
    },
    "translations.bulk.import.choose": {
        text: "Choose a JSON file",
        description: "Button that opens the file picker for a translated file.",
    },
    "translations.bulk.import.chooseOther": {
        text: "Choose another file",
        description: "The same button once a file is picked.",
    },
    "translations.bulk.import.file": {
        text: "{count, plural, one {{name} · # string} other {{name} · # strings}}",
        description: "Line naming the picked file. {name} is the file name, # the number of strings in it. Keep the middle dot.",
    },
    "translations.bulk.import.overwrite": {
        text: "Replace translations that are up to date",
        description: "Switch label. Off: the upload only fills missing and out-of-date strings. On: it also replaces current translations.",
    },
    "translations.bulk.import.keepIdentical": {
        text: "Keep text that matches the English",
        description: "Switch label. Off: values identical to the English text are skipped, since they are usually untranslated. On: they are saved, for words that really are the same in this language.",
    },
    "translations.bulk.import.checking": {
        text: "Checking the file…",
        description: "Shown while the server checks the picked file, before anything is saved.",
    },
    "translations.bulk.import.checkFailed": {
        text: "Couldn't check the file.",
        description: "Shown when the server could not check the picked file.",
    },
    "translations.bulk.import.retry": {
        text: "Try again",
        description: "Button that checks the picked file again after a failure.",
    },
    "translations.bulk.import.apply": {
        text: "{count, plural, one {Save # string} other {Save # strings}}",
        description: "Button that saves the checked file. # is the number of strings it will write.",
    },
    "translations.bulk.import.nothing": {
        text: "Nothing to save",
        description: "The save button when the file would change no string.",
    },
    "translations.bulk.error.json": {
        text: "This file isn't valid JSON. Check for a missing comma or quote.",
        description: "Shown when the picked file cannot be read as JSON.",
    },
    "translations.bulk.error.shape": {
        text: "The file has to be one JSON object of strings, like the download.",
        description: "Shown when the picked file is JSON but not an object, e.g. a list.",
    },
    "translations.bulk.error.value": {
        text: "The value for {key} isn't text. Every value has to be in quotes.",
        description: "Shown when one entry in the picked file is a number, list or empty value. {key} is the string's id.",
    },
    "translations.bulk.error.empty": {
        text: "This file has no strings in it.",
        description: "Shown when the picked file is an empty object.",
    },
    "translations.bulk.error.read": {
        text: "Couldn't read this file.",
        description: "Shown when the browser could not open the picked file.",
    },
    "translations.bulk.report.preview": {
        text: "Nothing is saved until you press Save.",
        description: "Line above the check results.",
    },
    "translations.bulk.report.done": {
        text: "{count, plural, one {Saved # string.} other {Saved # strings.}}",
        description: "Line shown after an upload was saved. # is the number of strings written.",
    },
    "translations.bulk.report.added": {
        text: "{count, plural, one {# new translation} other {# new translations}}",
        description: "Result line: strings that had no translation and get one from the file.",
    },
    "translations.bulk.report.updated": {
        text: "{count, plural, one {# translation replaced} other {# translations replaced}}",
        description: "Result line: strings whose existing translation the file replaces.",
    },
    "translations.bulk.report.unchanged": {
        text: "{count, plural, one {# already the same} other {# already the same}}",
        description: "Result line: strings whose saved translation already matches the file.",
    },
    "translations.bulk.report.kept": {
        text: "{count, plural, one {# up to date, kept} other {# up to date, kept}}",
        description: "Result line: current translations the file differs from, left alone because replacing is switched off.",
    },
    "translations.bulk.report.sameAsSource": {
        text: "{count, plural, one {# still in English, skipped} other {# still in English, skipped}}",
        description: "Result line: values identical to the English text, skipped.",
    },
    "translations.bulk.report.empty": {
        text: "{count, plural, one {# empty, skipped} other {# empty, skipped}}",
        description: "Result line: entries with no text, skipped.",
    },
    "translations.bulk.report.unknown": {
        text: "{count, plural, one {# key the site doesn't use} other {# keys the site doesn't use}}",
        description: "Result line: keys in the file that match no string, e.g. removed ones or typos.",
    },
    "translations.bulk.report.invalid": {
        text: "{count, plural, one {# with a placeholder problem} other {# with placeholder problems}}",
        description: "Result line: strings refused because their {placeholders} don't match the English. Fix them in the file or in the editor.",
    },
    "translations.bulk.report.identical": {
        text: "{count, plural, one {# of these is identical to the English. Check it is meant to be.} other {# of these are identical to the English. Check they are meant to be.}}",
        description: "Warning under the result lines when 'Keep text that matches the English' is on and the upload would save values identical to the English text, which may be untranslated.",
    },
    "translations.bulk.report.sourceChanged": {
        text: "{count, plural, one {# skipped: its English changed after you downloaded} other {# skipped: their English changed after you downloaded}}",
        description: "Result line: strings refused because the English text was edited after the file was downloaded. They need translating again from the new English.",
    },
    "translations.bulk.report.more": {
        text: "{count, plural, one {and # more} other {and # more}}",
        description: "Last item of a shortened list. # is how many are not shown.",
    },
    "translations.bulk.toast.saved": {
        text: "Upload saved",
        description: "Toast title after an upload was saved.",
    },
    "translations.bulk.toast.saved.desc": {
        text: "{count, plural, one {# string in {language}.} other {# strings in {language}.}}",
        description: "Toast line after an upload. # is the number of strings written, {language} the language's English name.",
    },
    "translations.bulk.toast.failed": {
        text: "Couldn't save the upload",
        description: "Toast title when saving an upload failed. Nothing was saved.",
    },
    "translations.gameBulk.title": {
        text: "Import / export game text",
        description: "Title of the side panel for downloading and uploading a game text translation file.",
    },
    "translations.gameBulk.desc": {
        text: "{language} · game text as one JSON file",
        description: "Subtitle of the game text import/export panel. {language} is the language's English name.",
    },
    "translations.gameBulk.export.help": {
        text: "Each string has its English and an empty translation. Fill in the translation and keep everything else as it is: the keys, the English, and anything in curly braces or angle brackets. Translations you leave empty are skipped on upload.",
        description: "Help text above the game text download buttons. Curly braces and angle brackets are placeholders and formatting tags in the game's text.",
    },
    "translations.gameBulk.import.overwrite": {
        text: "Replace translations that already say something else",
        description: "Switch label in the game text upload. Off: a string that already has a different translation keeps it.",
    },
    "translations.gameBulk.report.skipped": {
        text: "{count, plural, one {# already translated differently, kept} other {# already translated differently, kept}}",
        description: "Upload report line: strings whose saved translation differs from the file and were left alone because replacing is off.",
    },
    "translations.gameBulk.report.blank": {
        text: "{count, plural, one {# left empty, skipped} other {# left empty, skipped}}",
        description: "Line under the picked file: strings in the file with no translation filled in, which the upload ignores.",
    },
    "translations.gameBulk.report.unknown": {
        text: "{count, plural, one {# string the game no longer has} other {# strings the game no longer has}}",
        description: "Upload report line: entries in the file whose English text is not in the current game data, usually because an update reworded it.",
    },
    "translations.gameBulk.report.invalid": {
        text: "{count, plural, one {# with a token problem} other {# with token problems}}",
        description: "Upload report line: translations that dropped or added a placeholder or formatting tag from the English. They are not saved.",
    },
    "translations.gameBulk.error.shape": {
        text: "The file has to be one JSON object like the download, with a translation for each string.",
        description: "Error when an uploaded game text file is valid JSON but not the expected object.",
    },
    "translations.gameBulk.error.value": {
        text: "The translation for {key} isn't text. Every translation has to be in quotes.",
        description: "Error when one entry of an uploaded game text file has a translation that is not a string. {key} is the entry's id.",
    },
    "translations.locale.source": {
        text: "Source",
        description: "Badge on the English card: English is the language the site is written in, so here you correct its wording instead of translating.",
    },
    "translations.locale.sourceLine": {
        text: "{corrected} corrected · {stale} outdated",
        description: "Line on the English card. {corrected} counts English strings corrected on the site; {stale} counts corrections whose code text changed since, which the site no longer shows. Formatted numbers. Keep the middle dot.",
    },
    "translations.locale.sourceNone": {
        text: "Matches the code",
        description: "Line on the English card when no English string has been corrected on the site.",
    },
    "translations.filter.source.translated": {
        text: "Corrected",
        description: "Status dropdown option on English: strings whose wording was corrected on the site. A count is shown next to it.",
    },
    "translations.filter.source.stale": {
        text: "Outdated",
        description: "Status dropdown option on English: corrections the site stopped showing because a developer changed the same text in the code. A count is shown next to it.",
    },
    "translations.status.source.translated": {
        text: "Corrected",
        description: "Badge on an English string whose wording was corrected on the site.",
    },
    "translations.status.source.stale": {
        text: "Outdated",
        description: "Badge on an English correction the site no longer shows, because a developer changed the same text in the code since.",
    },
    "translations.status.source.untranslated": {
        text: "As in code",
        description: "Badge on an English string nobody has corrected: the site shows the wording written in the code.",
    },
    "translations.editor.source.code": {
        text: "In the code",
        description: "Label over the English a developer wrote in the code, shown above the box where the site's English is corrected.",
    },
    "translations.editor.source.site": {
        text: "On the site",
        description: "Label over the box holding the English visitors read. Editing it corrects the site's wording.",
    },
    "translations.editor.source.placeholder": {
        text: "Write the English visitors should read",
        description: "Placeholder in the empty English correction box.",
    },
    "translations.editor.source.note": {
        text: "Saving changes what visitors read right away, in English and in every language that falls back to it. A developer later copies corrections into the code. Saving the code's own wording removes the correction.",
        description: "Note under the English correction box explaining what a save does.",
    },
    "translations.editor.source.revert": {
        text: "Revert to the code's text",
        description: "Menu item that deletes an English correction, so the site shows the wording from the code again.",
    },
    "translations.editor.source.writtenAgainst": {
        text: "Your correction was made to:",
        description: "Shown for an outdated English correction, before the code's earlier English marked up with what a developer changed since.",
    },
    "translations.editor.corrected": {
        text: "Corrected on the site. The code says: {code}",
        description: "Shown under the English when someone corrected its wording on the site; translate the corrected version above. {code} is the original English from the code.",
    },
    "translations.toast.source.saved": {
        text: "English updated",
        description: "Toast title after an English correction was saved.",
    },
    "translations.toast.source.reverted": {
        text: "Correction removed",
        description: "Toast title after an English correction was deleted.",
    },
    "translations.toast.source.reverted.desc": {
        text: "{key} shows the code's English again.",
        description: "Toast body after an English correction was deleted. {key} is the string's id.",
    },
    "translations.mode.label": {
        text: "What to translate",
        description: "Accessible name of the tabs that switch between the site's interface text and the game's own text.",
    },
    "translations.mode.interface": {
        text: "Interface",
        description: "Tab that lists the site's own interface text: buttons, menus, page copy.",
    },
    "translations.mode.game": {
        text: "Game text",
        description: "Tab that lists the game's own text: operator, item, enemy and stage names and descriptions, taken from the English game.",
    },
    "translations.locale.gameLine": {
        text: "Game text: {done} of {total}",
        description: "Line on a language card under the interface progress: how many unique game strings are translated. {done} and {total} are formatted numbers.",
    },
    "translations.game.search": {
        text: "Search…",
        description: "Placeholder in the search box above the game text list. Keep it very short: the box can be under 100px wide. It matches the English, the translation and the name of the operator, item, enemy or stage.",
    },
    "translations.game.searchLabel": {
        text: "Search game text",
        description: "Accessible name of the search box above the game text list.",
    },
    "translations.game.filter.todo": {
        text: "To do",
        description: "Status dropdown option for game text: strings with no translation yet. A count is shown next to it.",
    },
    "translations.game.kind.label": {
        text: "Kind",
        description: "Accessible name of the dropdown that narrows the game text list to operators, items, enemies or stages.",
    },
    "translations.game.kind.all": {
        text: "All kinds",
        description: "Kind dropdown option (and its default display) that lists game text of every kind. Keep it short.",
    },
    "translations.game.kind.operator": {
        text: "Operators",
        description: "Kind dropdown option: text from operators (names, skills, talents, modules, profiles).",
    },
    "translations.game.kind.item": {
        text: "Items",
        description: "Kind dropdown option: text from items and materials.",
    },
    "translations.game.kind.enemy": {
        text: "Enemies",
        description: "Kind dropdown option: text from enemies.",
    },
    "translations.game.kind.stage": {
        text: "Stages",
        description: "Kind dropdown option: text from stages and zones.",
    },
    "translations.game.kindBadge.operator": {
        text: "Operator",
        description: "Small badge on a game string or one of its uses: it comes from an operator.",
    },
    "translations.game.kindBadge.item": {
        text: "Item",
        description: "Small badge on a game string or one of its uses: it comes from an item.",
    },
    "translations.game.kindBadge.enemy": {
        text: "Enemy",
        description: "Small badge on a game string or one of its uses: it comes from an enemy.",
    },
    "translations.game.kindBadge.stage": {
        text: "Stage",
        description: "Small badge on a game string or one of its uses: it comes from a stage or zone.",
    },
    "translations.game.uses": {
        text: "{count, plural, one {used once} other {used # times}}",
        description: "How many places in the game show this exact English string. Lowercase; on a list row and in the editor footer.",
    },
    "translations.game.usedIn": {
        text: "Used in",
        description: "Label over the list of places (operator skill, item description...) that show this string.",
    },
    "translations.game.usedInMore": {
        text: "{count, plural, one {and # more place} other {and # more places}}",
        description: "After the list of uses when only some are shown. {count} is how many are not listed.",
    },
    "translations.game.preview": {
        text: "Preview",
        description: "Label over the translation drawn with the game's colours. Values in braces stay as written.",
    },
    "translations.game.previewEnglish": {
        text: "Preview of the English",
        description: "Label over the English drawn with the game's colours, shown while the translation box is empty.",
    },
    "translations.game.sharedNote": {
        text: "Every place that shows this exact English gets this translation.",
        description: "Note under the English in the game text editor: one translation covers every identical string.",
    },
    "translations.game.keep": {
        text: "Keep these exactly, in any order. Click one to insert it:",
        description: "Label before the chips listing the values and tags the translation must keep. Clicking a chip types it into the translation box at the cursor.",
    },
    "translations.game.insertToken": {
        text: "Insert {token} at the cursor",
        description: "Tooltip on a token chip. {token} is the value or tag itself, for example {atk:0%} or </>.",
    },
    "translations.game.insertTokenMissing": {
        text: "Insert {token} at the cursor. The translation is missing it.",
        description: "Tooltip and screen-reader name of a token chip the translation has dropped. {token} is the value or tag itself.",
    },
    "translations.game.issue.empty": {
        text: "the translation is empty",
        description: "Error under the game text box when it is blank. Lowercase, as the server words it.",
    },
    "translations.game.issue.missing": {
        text: "missing token(s): {tokens}",
        description: "Error under the game text box when the translation drops values or tags from the English. {tokens} is a comma-separated list such as '{atk:0%}, </>'. Lowercase, as the server words it.",
    },
    "translations.game.issue.unknown": {
        text: "token(s) not in the English text: {tokens}",
        description: "Error under the game text box when the translation adds values or tags the English does not have. {tokens} is a comma-separated list. Lowercase, as the server words it.",
    },
    "translations.game.save": {
        text: "Save",
        description: "Button that saves the game text translation and stays on it.",
    },
    "translations.game.placeholder": {
        text: "Write the translation",
        description: "Placeholder in the empty game text translation box.",
    },
    "translations.game.noMatch.desc": {
        text: "Try another search, or look at every kind.",
        description: "Line under 'No strings match' in the game text list.",
    },
    "translations.game.unavailable.title": {
        text: "Game text isn't available",
        description: "Shown in the game text list when the server does not offer game text translation yet, or it failed to load.",
    },
    "translations.game.toast.saved": {
        text: "Game text saved",
        description: "Toast title after a game text translation was saved.",
    },
    "translations.game.toast.saved.desc": {
        text: "{language} · {count, plural, one {# place} other {# places}}",
        description: "Toast body after a game text save. {language} is the language's English name; {count} is how many places show the string. Keep the middle dot.",
    },
    "translations.game.toast.cleared": {
        text: "Game text cleared",
        description: "Toast title after a game text translation was deleted.",
    },
    "translations.game.toast.cleared.desc": {
        text: "These places show English in {language} again.",
        description: "Toast body after a game text translation was deleted. {language} is the language's English name.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
