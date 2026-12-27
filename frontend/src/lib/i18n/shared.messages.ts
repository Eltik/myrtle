import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

/** Strings used in more than one namespace. Each key is written out from the root so a translator bound to any namespace can call it. */
export const namespace = "common";

export const messages = {
    "common.shared.accountLevelShort": {
        text: "Lv",
        description: "Used in 2 places: (1) People table column header, abbreviated: the player's Doctor level in the game. (2) Column header over the account level, abbreviated: the column is 60px wide.",
        formerly: ["admin.users.col.level", "user.leaderboard.table.th.level"],
    },
    "common.shared.actionsColumn": {
        text: "Actions",
        description:
            "Used in 4 places: (1) Column heading of the action buttons, read by screen readers only. (2) Accessible name of the Languages table column holding each row's menu button. (3) Column heading of the row buttons, read by screen readers only. (4) Visually hidden column header over each row's edit and remove buttons.",
        formerly: ["admin.tierLists.lists.th.actions", "tools.release.overrides.col.actions"],
    },
    "common.shared.allPerPage": {
        text: "All",
        description: "Used in 2 places: (1) Page-size option: put every result on one page. (2) Page-size option that puts every result on one page.",
        formerly: ["enemies.list.perPage.all", "operators.list.perPage.all"],
    },
    "common.shared.allSaved": {
        text: "All saved",
        description: "Used in 2 places: (1) Status line in the editor's save panel when nothing has changed. Rendered uppercase. (2) Heading of the same panel when there is nothing left to save. Rendered uppercase.",
        formerly: ["grids.edit.allSaved", "tierLists.edit.hero.allSaved"],
    },
    "common.shared.apply": {
        text: "Apply",
        description: "Used in 2 places: (1) Applies the ticked types in the allowed-types dialog. (2) Button that applies the ticked kinds to the editor. They are stored when the list is saved.",
        formerly: ["grids.kinds.dialog.apply", "tierLists.edit.kinds.apply"],
    },
    "common.shared.ascending": {
        text: "Ascending",
        description: "Used in 2 places: (1) Hover title of the sort-direction button when the current order is ascending. (2) Hover text on the sort-direction button while the order is smallest-first.",
        formerly: ["enemies.list.sort.asc", "operators.list.sort.asc"],
    },
    "common.shared.atk": {
        text: "ATK",
        description: "Used in 2 places: (1) Stat bar label on an enemy grid card: attack. Fixed 24px column, so it must stay this short. (2) Stat label in the enemy stats card (map hover and the Stats button): attack. Abbreviated to fit a very narrow tile.",
        formerly: ["enemies.cardGrid.atk", "stages.enemyStats.atk"],
    },
    "common.shared.back": {
        text: "Back",
        description: "Used in 2 places: (1) Default label of the mobile-only close button at the foot of the skin detail dialog; it returns to the list the dialog was opened from. (2) Button in the add-block dialog that returns to the choice of block type.",
        formerly: ["skins.detail.back", "user.profile.showcase.add.back"],
    },
    "common.shared.breadcrumb": {
        text: "Breadcrumb",
        description: "Used in 4 places: (1) Accessible name of the trail above the page title. (2) Accessible name of the breadcrumb <nav> landmark at the top of the stage list. (3) Accessible name of the breadcrumb <nav> landmark above the stage title. (4) Accessible name of the breadcrumb navigation.",
        formerly: ["operators.list.breadcrumb.aria", "stages.list.breadcrumb", "tools.squad.breadcrumbLabel"],
    },
    "common.shared.breadcrumbCollection": {
        text: "Collection",
        description: "Used in 3 places: (1) First breadcrumb crumb, naming the section the enemy handbook lives in. (2) First step of the breadcrumb trail: the section the operator list belongs to. (3) First breadcrumb crumb, naming the section the stage list lives in.",
        formerly: ["enemies.detail.breadcrumb.collection", "operators.list.breadcrumb.collection", "stages.list.breadcrumb.collection"],
    },
    "common.shared.cancel": {
        text: "Cancel",
        description:
            "Used in 29 places: (1) Button that closes the share dialog without changing anything. (2) Button that closes the picker without changing the cell. (3) Closes the create-grid dialog. (4) Closes the allowed-types dialog without changing anything. (5) Closes the delete confirmation. (6) Button that closes the sign-in dialog without signing in. (7) Closes the deletion dialog without deleting anything. (8) Button that closes the application form without saving. (9) Button that stops a running export. (10) Button that dismisses the inline clear-marks confirmation. (11) Button that dismisses the reset confirmation dialog. (12) Confirmation dialog cancel button. (13) Button that backs out of a confirmation, or closes the dialog without saving. (14) Button that closes the kinds dialog without changing anything. (15) Button that closes the publish dialog without publishing. (16) Button that closes the create dialog without creating anything. (17) Button that closes the delete dialog without deleting anything. (18) Button that closes the dialog without saving. (19) Footer button that closes the dialog without saving. (20) Button that dismisses the clear-all confirmation dialog without removing anything. (21) Button that dismisses the delete confirmation without deleting anything. (22) Button that abandons the new group being named. (23) Button that closes the rename or delete dialog without changing the group. (24) Button closing the override sheet or the remove confirmation without saving. (25) Button that closes a confirm dialog without doing anything. (26) Button that closes the tab editor without saving. (27) Top-bar button that closes the background editor without saving. Asks first when there are unsaved changes. (28) Button that closes the header editor without saving. (29) Button that leaves the showcase editor without saving.",
        formerly: ["gacha.history.share.cancel", "grids.picker.cancel", "nav.authDialog.cancel", "settings.danger.dialog.cancel", "story.export.cancel", "tierLists.edit.tierSettings.cancel", "tools.planner.dialog.cancel", "user.profile.layout.cancel"],
    },
    "common.shared.category": {
        text: "Category",
        description:
            "Used in 4 places: (1) Accessible name of the row of category chips that filter the game news list. (2) Label over the category pills (All, Main story, Events...) inside the filters sheet and popover. (3) Column heading of the per-category statistics table. (4) Label of the story category filter (Main Story, Side Story, Vignette...) in the story CG and story scene pools. Rendered uppercase.",
        formerly: ["announcements.filter.label", "story.browse.toolbar.category", "tierLists.edit.pool.category"],
    },
    "common.shared.class": {
        text: "Class",
        description:
            "Used in 4 places: (1) Field label over the row of class icons in the filter panel. The class names themselves are game vocabulary and are not in this catalog. (2) Column header in list view. The class values themselves are game vocabulary. (3) Label of the class filter in the pool dialog. Rendered uppercase. (4) Singular kind label shown small above a class's name in its hover card.",
        formerly: ["operators.filters.class", "tierLists.edit.pool.class"],
    },
    "common.shared.clear": {
        text: "Clear",
        description:
            "Used in 5 places: (1) Accessible name of the x button at the end of a combobox or autocomplete field. A verb: it empties the field, or deselects every value. (2) Button in the phone cell editor that removes the cell's pick at once and keeps its label. (3) Button in the picker that removes the cell's current pick, keeping its label. (4) Button that removes every picked operator. (5) Button removing this banner's commitment and the potentials picked on it.",
        formerly: ["common.combobox.clear", "grids.sheet.clear", "tools.planner.bulk.clear"],
    },
    "common.shared.clearAll": {
        text: "Clear all",
        description: "Used in 3 places: (1) Chapter sheet action that withdraws every read mark in the chapter. (2) Button that removes every configured operator, and the confirming button in its dialog. (3) Button that removes every configured healer, and the confirming button in its dialog.",
        formerly: ["story.marks.clearAll", "tools.dps.clearAll", "tools.hps.clearAll"],
    },
    "common.shared.clearFilters": {
        text: "Clear filters",
        description:
            "Used in 11 places: (1) Empty-state button that drops every active filter. (2) Button in the picker that turns off every filter toggle (rarity, class and so on) of the current type tab. (3) Link under the empty state that resets every filter. (4) Button that resets the search box, type tab and flair selection. (5) Button in the dialog footer that resets the pool's search and filters. (6) Button that empties the search box and switches the type tab back to All. (7) Link that clears every filter. (8) Button that removes every class, rarity and damage-type filter and the search. (9) Button under 'No operators match.' that resets the search and every filter in the picker. (10) Button beside the active-filter chips that turns off every category, story and search filter of the gallery. (11) Button that unsets every roster filter. Shown in the toolbar while any is set, and in the empty state when the filters match nobody.",
        formerly: ["enemies.list.empty.clear", "grids.picker.clearFilters", "operators.list.clearFilters", "tierLists.browse.filtered.clear", "tools.birthdays.sidebar.reset", "user.profile.background.gallery.clearFilters", "user.search.toolbar.clearFilters"],
    },
    "common.shared.close": {
        text: "Close",
        description:
            "Used in 4 places: (1) Accessible name of the x button in a drawer's top corner. A verb: it dismisses the drawer. (2) Accessible name and tooltip of the X button that closes the full-screen cell viewer. (3) Button that closes the completed-plans dialog when it has nothing to list. (4) Button that closes the add-block dialog.",
        formerly: ["common.drawer.close", "grids.viewer.close", "tools.planner.completed.close", "user.profile.showcase.add.close"],
    },
    "common.shared.confirm": {
        text: "Confirm",
        description: "Used in 2 places: (1) Button that confirms clearing a chapter's read marks. (2) Button confirming a destructive action the author just asked for.",
        formerly: ["story.marks.clearAll.yes", "tierLists.edit.tierSettings.confirm"],
    },
    "common.shared.copyLink": {
        text: "Copy link",
        description:
            "Used in 5 places: (1) Copies the grid's page address to the clipboard. (2) Accessible name and tooltip of the link button in the chapter sheet's header. It copies a link that opens this chapter's sheet. (3) Tooltip and accessible name of the icon button beside the PNG download that copies a link reproducing the whole calculator setup (cards, enemy or buffs, chart controls). (4) Button that copies a run's page link. (5) Button that copies the share link.",
        formerly: ["grids.view.copy", "story.chapter.share", "tools.calc.share.copyLink"],
    },
    "common.shared.couldntCopy": {
        text: "Couldn't copy",
        description: "Used in 2 places: (1) Toast title when copying the share link failed. (2) Toast title when copying the profile link failed. Keep the apostrophe.",
        formerly: ["tierLists.my.toast.copyFailedTitle", "user.leaderboard.you.share.failed.title"],
    },
    "common.shared.couldntCopyLink": {
        text: "Couldn't copy link",
        description: "Used in 2 places: (1) Toast title when copying the list's link failed. (2) Toast title when copying the profile link failed. Keep the apostrophe.",
        formerly: ["tierLists.detail.actions.share.errTitle", "user.profile.hero.share.failed.title"],
    },
    "common.shared.couldntCopyTheLink": {
        text: "Couldn't copy the link",
        description:
            "Used in 4 places: (1) Toast title when the browser refused to put the share link on the clipboard. (2) Toast when the clipboard refused the link. (3) Toast when the browser refused clipboard access for the calculator's setup link. (4) Toast title when the browser refused clipboard access for the operator link.",
        formerly: ["gacha.history.share.copyFailed", "grids.view.copy.errTitle", "tools.calc.share.copyFailed", "user.profile.roster.dialog.share.failed.title"],
    },
    "common.shared.couldntDeleteTheList": {
        text: "Couldn't delete the list",
        description: "Used in 2 places: (1) Title of the error toast when deleting a list failed. (2) Stand-in message when deleting the list failed and the server sent none of its own.",
        formerly: ["admin.tierLists.delete.failed", "tierLists.my.toast.deleteFailed"],
    },
    "common.shared.couldntLoadTheLeaderboard": {
        text: "Couldn't load the leaderboard.",
        description: "Used in 2 places: (1) Shown in the home page's top-five panel when the leaderboard failed to load. (2) Shown when the leaderboard request fails.",
        formerly: ["home.leaders.error", "tools.operatorQuiz.leaderboard.loadFailed"],
    },
    "common.shared.date": {
        text: "Date",
        description: "Used in 3 places: (1) Column heading for when a pull was made. Rendered uppercase. (2) Column heading: the day the run ended. (3) My-runs column: when the run was posted.",
        formerly: ["gacha.history.banners.col.date", "tools.operatorQuiz.leaderboard.col.date"],
    },
    "common.shared.def": {
        text: "DEF",
        description: "Used in 2 places: (1) Stat bar label on an enemy grid card: defense. Fixed 24px column, so it must stay this short. (2) Stat label in the enemy stats card (map hover and the Stats button): defense. Abbreviated to fit a very narrow tile.",
        formerly: ["enemies.cardGrid.def", "stages.enemyStats.def"],
    },
    "common.shared.delete": {
        text: "Delete",
        description:
            "Used in 6 places: (1) Labelled button on a grid's page and in its editor that deletes the grid (after a confirmation). May show as an icon only on narrow screens. (2) Confirms deleting the grid. (3) Button on one of the visitor's applications: delete it. (4) Menu item that starts deleting the list. (5) Button on a plan card that deletes that plan. (6) Confirm button in the delete-slot dialog.",
        formerly: ["grids.delete.action", "settings.apps.dev.delete", "tierLists.my.row.delete", "tools.planner.card.delete"],
    },
    "common.shared.deployPosition": {
        text: "Position",
        description: "Used in 3 places: (1) Small key in the hover preview; its value is the deployment position (melee or ranged) from the game data. (2) Field label in an operator's hover card; its value is Melee or Ranged. (3) Theme row kind: melee or ranged.",
        formerly: ["operators.preview.position", "tierLists.detail.preview.position", "tools.squad.analysis.themes.kind.position"],
    },
    "common.shared.descending": {
        text: "Descending",
        description: "Used in 2 places: (1) Hover title of the sort-direction button when the current order is descending. (2) Hover text on the sort-direction button while the order is largest-first.",
        formerly: ["enemies.list.sort.desc", "operators.list.sort.desc"],
    },
    "common.shared.description": {
        text: "Description",
        description:
            "Used in 10 places: (1) Label of the description field in the new-list dialog. (2) Accessible label of the grid editor's description field. (3) Small uppercase caption over the outfit's flavour text. (4) Label of the application description field. Optional. (5) Row label in the skin detail dialog, above the outfit's description from the game data. Rendered uppercase. (6) Label of the field holding the note shown with this entry's placement. (7) Screen-reader-only label of the list description editor. (8) Field label for the tier's description. (9) Field label for the new list's description. (10) Field label for the list's description.",
        formerly: ["admin.tierLists.new.descLabel", "grids.edit.descriptionLabel", "operators.outfits.field.description", "settings.apps.form.description", "skins.detail.row.description", "tierLists.edit.pick.noteLabel"],
    },
    "common.shared.details": {
        text: "Details",
        description: "Used in 2 places: (1) Toggle that expands a long commit message. A noun. (2) Secondary button on the featured banner: open the enlarged-banner detail dialog.",
        formerly: ["changelog.commit.details", "stages.list.hero.details"],
    },
    "common.shared.done": {
        text: "Done",
        description:
            "Used in 5 places: (1) Closes the phone cell editor and goes back to the board. It does not save the grid; the editor's Save does. (2) Button that closes the filters sheet on a phone. The filters apply as they are tapped; this only closes it. (3) Button that closes the operator-pool dialog. (4) Button that closes the placement dialog. (5) Button that closes the favourites picker.",
        formerly: ["grids.sheet.done", "story.browse.toolbar.done", "tierLists.edit.pool.done", "user.profile.showcase.picker.done"],
    },
    "common.shared.download": {
        text: "Download",
        description: "Used in 2 places: (1) Tooltip on the download button of an audio row. (2) Button that builds the file and saves it.",
        formerly: ["operators.audio.download", "story.export.download"],
    },
    "common.shared.edit": {
        text: "Edit",
        description:
            "Used in 6 places: (1) Button on a tier list card when the editor may edit but not publish it. (2) Row button that opens the tier list editor. (3) Opens the grid in the editor. Shown to its owner. (4) Opens the grid in the editor. (5) Button on one of the visitor's applications: change its name, description and redirect URIs. (6) Button on a plan card that opens it for editing.",
        formerly: ["admin.home.focus.tierList.edit", "grids.view.edit", "settings.apps.dev.edit", "tools.planner.card.edit"],
    },
    "common.shared.eliteLevelShort": {
        text: "E{elite} Lv{level}",
        description:
            "Used in 3 places: (1) Compact promotion and level in a preview row, e.g. 'E2 Lv90'. Game shorthand. (2) An operator's promotion and level, e.g. 'E2 Lv90'. {elite} is 0-2, {level} the level. (3) Tag beside a base skill the operator has not unlocked yet: the promotion and level it needs. 'E' and 'Lv' are the game's own abbreviations. Rendered uppercase by CSS.",
        formerly: ["tools.planner.bulk.summary.promotion", "user.profile.account.maxLevel.elite"],
    },
    "common.shared.elitePhase": {
        text: "Elite {phase}",
        description: "Used in 3 places: (1) Row label naming a promotion stage, e.g. 'Elite 2'. {phase} is 0, 1 or 2. (2) Accessible name of the promotion icon on a seat card. {phase} is 0, 1 or 2. (3) Accessible name of the promotion icon on an owned operator's tile. {phase} is 0 to 2.",
        formerly: ["operators.levelup.row.elite", "tools.squad.grid.eliteAria", "tools.squad.picker.elite"],
    },
    "common.shared.elitePromotion": {
        text: "Elite {elite}",
        description:
            "Used in 3 places: (1) Alt text of the promotion badge on a base-skill icon. 'Elite' is the game's promotion tier and {elite} is 0, 1 or 2. (2) Native tooltip and alt text of one promotion button. 'Elite' is the game's promotion tier and {elite} is 0, 1 or 2. (3) Alt text of a promotion icon. 'Elite' is the game's promotion tier and {elite} is 0, 1 or 2.",
        formerly: ["operators.baseSkills.eliteAlt", "tools.planner.dialog.elite"],
    },
    "common.shared.enemies": {
        text: "Enemies",
        description:
            "Used in 5 places: (1) Count label: enemy types in the game data. (2) Kind dropdown option: text from enemies. (3) Catalog tile label: enemy units. Rendered uppercase. (4) Name of a kind of thing a tier list can rank: enemies from the game's enemy handbook. Plural. Used on pool tabs and in the kinds settings. (5) Profile tab: which enemies the account has encountered.",
        formerly: ["admin.system.health.game.enemies", "admin.translations.game.kind.enemy", "stats.catalog.enemies", "tierLists.entity.kinds.enemy", "user.profile.tab.enemies"],
    },
    "common.shared.english": {
        text: "English",
        description: "Used in 4 places: (1) Label over the English text being translated. (2) Falls back to column: untranslated strings come straight from English. (3) Column heading over the English wording for each form. (4) Voice-over language name.",
        formerly: ["admin.translations.editor.english", "user.profile.roster.voice.en"],
    },
    "common.shared.expandAll": {
        text: "Expand all",
        description: "Used in 3 places: (1) Button that opens every zone row in the list. (2) Tooltip on the button that opens every collapsed healer card. (3) Tooltip on the button that opens every collapsed operator card.",
        formerly: ["stages.list.expandAll", "tools.hps.expandAll"],
    },
    "common.shared.faction": {
        text: "Faction",
        description:
            "Used in 3 places: (1) Field label for the faction filter. The faction names are game vocabulary and are not in this catalog. (2) Label of the operator pool's faction filter: a group or team inside a nation (Rhine Lab, Team Rainbow), the same list the /operators faction filter offers. Rendered uppercase. (3) Singular kind label shown small above a faction's name in its hover card.",
        formerly: ["operators.filters.faction", "tierLists.edit.pool.faction"],
    },
    "common.shared.filters": {
        text: "Filters",
        description: "Used in 2 places: (1) Phone-only button beside the picker's search that shows or hides the filter toggles (rarity, class and so on). A badge after it counts the filters in use. (2) Button on a phone that opens the sheet holding the category, read-state and sort controls.",
        formerly: ["grids.picker.filters", "story.browse.toolbar.filters"],
    },
    "common.shared.fullscreen": {
        text: "Fullscreen",
        description: "Used in 3 places: (1) Accessible name of the button that opens the artwork full screen. (2) Button on the sprite viewer that fills the screen with it. (3) Toolbar button entering fullscreen.",
        formerly: ["operators.outfits.fullscreen", "story.reader.toolbar.fullscreen"],
    },
    "common.shared.gameServer": {
        text: "Server",
        description:
            "Used in 5 places: (1) People table column header: the game server code (EN, JP, …). (2) Accessible name of the server tabs on the game news page. Each tab shows that game server's own notice board. (3) Visible field label over the game-server picker in the sign-in dialog. A 'server' is a regional release of the game (Global, Japan, Korea, China). (4) Column header over the game server a player is on. (5) Small uppercase label on the server-filter button, before the current choice.",
        formerly: ["admin.users.col.server", "announcements.server.label", "nav.authDialog.server", "user.leaderboard.table.th.server"],
    },
    "common.shared.goToTheHomePage": {
        text: "Go to the home page",
        description: "Used in 2 places: (1) Secondary button on the changelog error screen; goes to the landing page. (2) Second button: navigates to the site root.",
        formerly: ["changelog.error.home", "common.routeError.home"],
    },
    "common.shared.hp": {
        text: "HP",
        description:
            "Used in 3 places: (1) Stat bar label on an enemy grid card: hit points. Fixed 24px column, so it must stay this short. (2) List-view column header: hit points. Abbreviated to fit a narrow, right-aligned column. (3) Stat label in the enemy stats card (map hover and the Stats button): hit points. Abbreviated to fit a very narrow tile.",
        formerly: ["enemies.cardGrid.hp", "enemies.list.col.hp", "stages.enemyStats.hp"],
    },
    "common.shared.integratedStrategies": {
        text: "Integrated Strategies",
        description:
            "Used in 6 places: (1) Singular kind label shown small above the name of an Integrated Strategies theme or item in its hover card. Keep the game's own name for the mode. (2) Name of a kind of thing a tier list can rank: the game's roguelike mode, its themes and their items (collectibles, squads, Foldartals and the like). Keep the game's own name for the mode. Used on pool tabs and in the kinds settings. (3) Story category of a story CG or scene: it comes from an Integrated Strategies story. Game mode name, keep the official translation. Used as a pool filter and in hover cards. (4) Event category: the game's roguelike mode. Its official English name. (5) Category filter of the gallery's story sources: pictures from Integrated Strategies stories. (6) Gallery source button: the pictures collected in the Integrated Strategies themes' in-game archives. 'Integrated Strategies' is the game mode's official name; keep the game's own name for it.",
        formerly: ["tierLists.entity.kind.integrated_strategies", "tools.release.tag.rogueLike", "user.profile.background.gallery.category.is", "user.profile.background.gallery.source.archive_pic"],
    },
    "common.shared.items": {
        text: "Items",
        description: "Used in 3 places: (1) Kind dropdown option: text from items and materials. (2) Label in a person's detail panel: how many item kinds their depot holds. (3) Label of the tile counting the distinct items in this account's inventory.",
        formerly: ["admin.translations.game.kind.item", "admin.users.sheet.score.items", "user.profile.strip.items.kicker"],
    },
    "common.shared.linkCopied": {
        text: "Link copied",
        description:
            "Used in 9 places: (1) Toast after the grid's link was copied. (2) Toast after the chapter sheet's Copy link button put the chapter's link on the clipboard. (3) Toast title after the list's share link was copied. (4) Toast title after the list's link was copied to the clipboard. (5) Toast after the calculator's setup link was copied to the clipboard. (6) Shown briefly after copying a run's link. (7) Toast after the share link was copied. (8) Toast title after the profile link is copied. (9) Toast title after the operator link is copied.",
        formerly: ["grids.view.copy.okTitle", "story.chapter.share.copied", "tierLists.my.toast.copiedTitle", "tools.calc.share.copied", "user.profile.hero.share.copied.title"],
    },
    "common.shared.loading": {
        text: "Loading",
        description:
            "Used in 3 places: (1) Accessible name of the spinning busy indicator, announced while something is still being fetched. No trailing ellipsis. (2) Accessible name of the play button while the track is buffering. (3) Screen-reader text while the showcase editor fetches the player's grids, tier lists or plans to choose from. No trailing ellipsis.",
        formerly: ["common.spinner.loading", "gallery.music.player.loading", "user.profile.showcase.add.loading"],
    },
    "common.shared.loadingEllipsis": {
        text: "Loading…",
        description:
            "Used in 5 places: (1) Shown in the picker while the current tab's list loads. (2) Placeholder while a shelf's query is in flight in the operator dialog. (3) Shown in the pool while a kind's list is still loading. Keep the single-character ellipsis. (4) Preview row status while that operator's data loads. Ends in an ellipsis character. (5) Placeholder while the operator's game data is still being fetched. Ends with an ellipsis character.",
        formerly: ["grids.picker.loading", "story.operators.dialog.loading", "tierLists.edit.pool.loading", "tools.planner.bulk.status.loading", "user.profile.roster.dialog.loading"],
    },
    "common.shared.loadingOperatorsEllipsis": {
        text: "Loading operators…",
        description:
            "Used in 4 places: (1) Placeholder in the operator picker while the list loads. Ends in an ellipsis character. (2) Shown while the operator list loads. (3) Shown in the picker while the operator list loads. (4) Placeholder in an operator picker while the operator index loads. Keep the single-character ellipsis.",
        formerly: ["tools.planner.dialog.loadingOperators", "user.search.operatorPicker.loading"],
    },
    "common.shared.mainStory": {
        text: "Main story",
        description: "Used in 2 places: (1) Name of a kind of thing a tier list can rank: the episodes of the game's main story. Used on pool tabs and in the kinds settings. (2) Event category: a main-plot chapter.",
        formerly: ["tierLists.entity.kinds.main_story", "tools.release.tag.mainStory"],
    },
    "common.shared.melee": {
        text: "Melee",
        description: "Used in 2 places: (1) Badge naming where the operator can be placed: on melee tiles. The game's own term for the placement type. (2) An operator who is deployed on the ground. The game's own word for the position.",
        formerly: ["operators.hero.position.melee", "tierLists.detail.preview.position.melee"],
    },
    "common.shared.module": {
        text: "Module",
        description:
            "Used in 6 places: (1) Singular kind label shown small above a module's name in its hover card. (2) Label over the row of module buttons. 'Module' is the game's own equipment system. (3) Shown in place of a module's designator (letters such as X or Y) when the game data carries none. (4) Column heading of the ranking table. (5) Label of the supporters' module level selector. (6) Label over the module choice in the seat editor.",
        formerly: ["tierLists.entity.kind.module", "tools.calc.instance.module"],
    },
    "common.shared.moduleStage": {
        text: "Stage {stage}",
        description: "Used in 2 places: (1) Row label for one module upgrade stage, e.g. 'Stage 2'. (2) Native tooltip of a module-stage button. 'Stage' is the game's own name for a module's upgrade step.",
        formerly: ["operators.levelup.row.stage", "tools.planner.dialog.stage"],
    },
    "common.shared.modules": {
        text: "Modules",
        description:
            "Used in 8 places: (1) Count label: operator modules (equipment upgrades) in the game data. (2) Section heading: the cost of upgrading equipment modules. 'Module' is the game's name for the equipment system. (3) Catalog tile label: operator equipment upgrades. Rendered uppercase. (4) Name of a kind of thing a tier list can rank: operator modules (equipment that adds an X, Y or other branch to an operator). Plural. Used on pool tabs and in the kinds settings. (5) Section label in an expanded plan card, above the per-module current and target stages. 'Module' is the game's own equipment system. (6) Heading of the collapsible section holding each module's target stage. 'Module' is the game's own equipment system. (7) Row label over an operator's current and target module levels. (8) Heading of the top half of the card, covering operator modules.",
        formerly: ["admin.system.health.game.modules", "operators.levelup.section.modules", "stats.catalog.modules", "tierLists.entity.kinds.module", "tools.planner.card.modules", "user.profile.plans.modules", "user.profile.stats.modules.title"],
    },
    "common.shared.nation": {
        text: "Nation",
        description:
            "Used in 5 places: (1) Field label for the nation filter. The nation names are game vocabulary and are not in this catalog. (2) Field label in an operator's hover card; its value is a place name from the game data. (3) Label of the operator pool's nation filter (Kjerag, Rhodes Island), a dropdown in the pool dialog and the picker. Rendered uppercase. (4) Faction level: a nation or state, such as Victoria. Used as a pool filter and in hover cards. (5) Heading over the nation filter. Nation names themselves are game vocabulary.",
        formerly: ["operators.filters.nation", "tierLists.detail.preview.nation", "tools.birthdays.filters.nation"],
    },
    "common.shared.noDetailsWereGiven": {
        text: "No details were given.",
        description: "Used in 2 places: (1) Stand-in for the server's error message when the failed request carried none. (2) Stand-in used in the stats-page error banner when the failure carried no message.",
        formerly: ["gacha.history.error.unknown", "stats.page.error.unknown"],
    },
    "common.shared.noModule": {
        text: "No module",
        description:
            "Used in 4 places: (1) Module option meaning no module is equipped. (2) Module selector option and summary text for a build with no module equipped. 'Module' is the game's own equipment system. (3) Shown when the seat has no module equipped. (4) On a seat card when the operator has no module equipped.",
        formerly: ["operators.info.module.none", "tools.calc.detail.noModule"],
    },
    "common.shared.nothingMatches": {
        text: "Nothing matches.",
        description: "Used in 2 places: (1) Shown in the table when the search or filter hides every list. (2) Shown in the picker when the search matches neither a score metric nor an item.",
        formerly: ["admin.tierLists.lists.empty.noMatch", "user.leaderboard.rankBy.empty"],
    },
    "common.shared.open": {
        text: "Open",
        description: "Used in 3 places: (1) Button on the degraded-service row that opens System health. (2) Menu item that opens the list's public page. (3) Link in a showcase grid or tier list block to its full page.",
        formerly: ["admin.home.queue.system.cta", "tierLists.my.row.open", "user.profile.showcase.block.open"],
    },
    "common.shared.openPage": {
        text: "Open page",
        description: "Used in 2 places: (1) Link in the full-screen cell viewer to the picked thing's own page on the site (an operator's page, an enemy's handbook entry). (2) Footer hint in an entity's hover card when clicking the tile opens the entity's own page. Rendered uppercase.",
        formerly: ["grids.viewer.openPage", "tierLists.entity.preview.open"],
    },
    "common.shared.operator": {
        text: "Operator",
        description:
            "Used in 7 places: (1) Small badge on a game string or one of its uses: it comes from an operator. (2) Column heading for the operator's name. Rendered uppercase. (3) Column heading for the operator a pull produced. Rendered uppercase. (4) Singular kind label shown small above an entity's name in its hover card. (5) Story character source: the sprite belongs to a playable operator. Used as a pool filter and in hover cards. (6) Column heading of the ranking table. (7) Statistics table column: the operator.",
        formerly: ["admin.translations.game.kindBadge.operator", "gacha.community.leaderboard.col.operator", "tierLists.entity.kind.operator", "tools.dps.rank.col.operator", "tools.silhouetteQuiz.stats.col.operator"],
    },
    "common.shared.operatorLevel": {
        text: "Level",
        description: "Used in 4 places: (1) Label beside the slider that sets the operator's level. (2) Row label in an expanded plan card, above the current and target promotion and level. (3) Sort option: highest promotion and level in the player's roster first. (4) Label over the operator level slider.",
        formerly: ["operators.info.level", "tools.calc.instance.level"],
    },
    "common.shared.operatorName": {
        text: "Name",
        description: "Used in 3 places: (1) Sort option in the Operator notes filter panel: alphabetical by operator name (the default). (2) Column header in list view. (3) Sort option: alphabetical by operator name.",
        formerly: ["admin.notes.sortBy.name", "operators.list.column.name", "tools.squad.picker.sort.name"],
    },
    "common.shared.operatorNotes": {
        text: "Operator notes",
        description:
            "Used in 8 places: (1) 'What you can do' row for a tier list editor: they may edit operator notes. (2) Small label above the operator notes card on an editor's landing page. (3) Area label on a 'Needs attention' row about operator notes. (4) Title of the admin page for editing the guidance shown on each operator's page. (5) Admin section tab: the editor for the guidance text shown on each operator's page. (6) Edit history filter: show only edits to operator notes. (7) 'Can edit' cell for a tier list editor with no tier lists granted: operator notes only. This is a normal setup, not a problem. (8) Heading of the collapsible panel holding this site's own written notes about an operator.",
        formerly: ["admin.home.access.notes", "operators.notes.title"],
    },
    "common.shared.operators": {
        text: "Operators",
        description: "Used in 2 places: (1) Group heading above matching operators (playable characters). (2) Breadcrumb link back to the operator list.",
        formerly: ["common.searchCommand.operators", "operators.hero.breadcrumb.operators"],
    },
    "common.shared.overview": {
        text: "Overview",
        description: "Used in 2 places: (1) Tab label: the enemy's description, traits and tags. (2) Section heading over the row of stage stat cards (starting DP, DP rate, unit limit, move speed).",
        formerly: ["enemies.detail.tab.overview", "stages.overview.title"],
    },
    "common.shared.plans": {
        text: "Plans",
        description: "Used in 3 places: (1) Tab listing every saved operator plan. (2) Kicker over the empty state of the profile's plans tab. Rendered uppercase by CSS. (3) Profile tab: the account's public upgrade plans.",
        formerly: ["tools.planner.tab.plans", "user.profile.plans.kicker", "user.profile.tab.plans"],
    },
    "common.shared.player": {
        text: "Player",
        description:
            "Used in 4 places: (1) Column heading: the name the player typed for the run. (2) Leaderboard column: who played. (3) Column header over the player's avatar, nickname and UID. 'Player' is the site's term; the game itself says 'Doctor'. (4) Small uppercase label above the 'profile not found' heading. 'Player' is the site's term; the game itself says 'Doctor'.",
        formerly: ["tools.operatorQuiz.leaderboard.col.player", "user.leaderboard.table.th.doctor"],
    },
    "common.shared.players": {
        text: "Players",
        description:
            "Used in 6 places: (1) Small label above the histogram's vertical axis: the number of players per bar. (2) Header of the count column in the histogram's number table. (3) First breadcrumb crumb, the section that lists players. 'Player' is the site's term; the game itself says 'Doctor'. (4) Column header in a population table: how many players sit on this row. Narrow column. (5) Label of the vertical axis of the difficulty chart: a count of players. (6) Label under the number of players counted for the selected theme. Narrow tile.",
        formerly: ["gacha.community.spread.axisY", "user.leaderboard.breadcrumb.doctors"],
    },
    "common.shared.preparingEllipsis": {
        text: "Preparing…",
        description: "Used in 2 places: (1) Replaces 'Download PNG' while the image is being made. (2) The download button's label while the image is being rendered. Keep the single-character ellipsis.",
        formerly: ["grids.view.downloading", "tierLists.detail.actions.downloading"],
    },
    "common.shared.preview": {
        text: "Preview",
        description: "Used in 3 places: (1) Tab that shows the note rendered as Markdown, the way the operator's page shows it. (2) Label over the translation drawn with the game's colours. Values in braces stay as written. (3) Heading over the list of picked operators and the target each will get.",
        formerly: ["admin.notes.mode.preview", "admin.translations.game.preview", "tools.planner.bulk.preview"],
    },
    "common.shared.race": {
        text: "Race",
        description:
            "Used in 6 places: (1) Label before the race filter chips; the race names themselves are game data. (2) Field label for the race filter. The values come from the game data. (3) Profile field label; its value comes from the game data. (4) Small key in the hover preview; its value is the operator's race from the game data. (5) Label of the operator pool's race filter (Sankta, Lupo), from each operator's file. Rendered uppercase. (6) Theme row kind (the operator's in-game race, e.g. Feline).",
        formerly: ["enemies.chips.race", "operators.filters.race", "tierLists.edit.pool.race", "tools.squad.analysis.themes.kind.race"],
    },
    "common.shared.rarity": {
        text: "Rarity",
        description:
            "Used in 17 places: (1) Heading of the rarity group in the Operator notes filter panel; star-count chips follow it. (2) Sort option in the Operator notes filter panel: highest rarity first. (3) Label before the row of rarity filter chips. Rendered uppercase. (4) Accessible name of the 6★ / 5★ / 4★ switch that picks which rarity the most-pulled table lists. (5) Accessible name of the 6★ / 5★ / 4★ switch that picks which rarity the top-operators table lists. (6) Field label over the row of star-rating buttons. (7) Column header in list view: the star rating. (8) Label of the rarity filter in the pool dialog. Rendered uppercase. (9) Heading of the section counting the tier's operators by star rating. Rendered uppercase. (10) Heading over the star-rating toggles. (11) Heading over the star-rating filter buttons. (12) Label of the ranking's star-rarity filter chips. (13) Theme row kind: star count. (14) Accessible name of the rarity filter in the operator picker. (15) Sort option: highest rarity first, then by name. (16) Group-by option: one section per star rarity. (17) Tile label: the item's star rating. Rendered uppercase by CSS.",
        formerly: ["admin.notes.filters.rarity", "gacha.history.banners.rarityLabel", "operators.filters.rarity", "operators.list.column.rarity", "tierLists.edit.pool.rarity", "tools.randomizer.ops.rarity", "user.profile.items.dialog.rarity"],
    },
    "common.shared.reclamationAlgorithm": {
        text: "Reclamation Algorithm",
        description: "Used in 2 places: (1) Story category of a story CG or scene: it comes from a Reclamation Algorithm story. Game mode name, keep the official translation. Used as a pool filter and in hover cards. (2) Event category: the game's survival/sandbox mode. Its official English name.",
        formerly: ["tierLists.entity.storyCategory.reclamation", "tools.release.tag.sandbox"],
    },
    "common.shared.reset": {
        text: "Reset",
        description:
            "Used in 7 places: (1) Button that throws away the unsaved edits to this operator's note. (2) Button that clears all reading progress. (3) Button restoring the text box to its default bottom-centre position. (4) Button clearing all reading progress (asks for confirmation). (5) Confirmation dialog destructive button. (6) Button that clears the current roll. (7) Button under the header preview that puts the art back where a fresh pick starts: default position and no zoom.",
        formerly: ["admin.notes.detail.reset", "story.progress.reset", "tools.randomizer.hero.reset", "user.profile.background.reset"],
    },
    "common.shared.resetToDefault": {
        text: "Reset to default",
        description: "Used in 2 places: (1) Button that restores the site's original accent colour. (2) Button that puts every tab back in its original order and makes all of them visible. Takes effect on Save.",
        formerly: ["settings.appearance.accent.reset", "user.profile.layout.reset"],
    },
    "common.shared.save": {
        text: "Save",
        description:
            "Used in 9 places: (1) Button that saves the flair dialog. (2) Button that saves this operator's note. (3) Button that saves the game text translation and stays on it. (4) Button that saves the grid. (5) Button that saves the group's new name. (6) Submit button of the override sheet. (7) Button that saves the squad to its slot. (8) Top-bar button that saves the chosen background. (9) Button that saves the stat cards and hidden numbers.",
        formerly: ["admin.tierLists.save", "grids.edit.save", "tools.planner.groupDialog.rename.save", "tools.release.override.save", "tools.squad.toolbar.save", "user.profile.background.save"],
    },
    "common.shared.saveChanges": {
        text: "Save changes",
        description: "Used in 5 places: (1) Button that saves an edited language. (2) Submit button of the form that edits an application. (3) Button that writes every pending edit to the server. (4) Button that writes the new name and description. (5) Footer button that saves an edited plan.",
        formerly: ["admin.system.languages.form.save", "settings.apps.form.save", "tierLists.edit.hero.save", "tools.planner.dialog.save"],
    },
    "common.shared.searchEnemies": {
        text: "Search enemies",
        description: "Used in 2 places: (1) Accessible name of the enemy search box. (2) Accessible name of the pool's search box while it lists enemies.",
        formerly: ["enemies.list.search.aria", "tierLists.edit.pool.search.enemy"],
    },
    "common.shared.searchOperators": {
        text: "Search operators",
        description:
            "Used in 6 places: (1) Placeholder and accessible name of the search box above the operator list on the Operator notes page. Matches names, ids and tags. (2) Accessible name of the wide search button in the header bar, which opens the command palette. (3) Accessible name of the search box above the operator records grid. (4) Placeholder of the search box above the operator records grid. (5) Accessible name of the pool's search box. (6) Placeholder and accessible name of the search box in the operator picker.",
        formerly: ["admin.notes.list.search", "nav.header.searchOperators", "story.operators.search.aria", "tierLists.edit.pool.search.label", "tools.squad.picker.search"],
    },
    "common.shared.searchOperatorsEllipsis": {
        text: "Search operators…",
        description: "Used in 2 places: (1) Visible text inside the wide search button. Ends in a single ellipsis character. (2) Placeholder in the roster search box. Keep the single ellipsis character.",
        formerly: ["nav.header.searchOperatorsPlaceholder", "tools.randomizer.roster.search"],
    },
    "common.shared.settings": {
        text: "Settings",
        description: "Used in 4 places: (1) Label of the cog-icon link to the settings page. (2) Link to the settings page. (3) Menu item linking to the settings page. (4) Page title of the settings screen.",
        formerly: ["nav.header.settings", "settings.shell.title"],
    },
    "common.shared.show": {
        text: "Show",
        description: "Used in 2 places: (1) Button that opens the keyboard shortcuts dialog. (2) Button that opens the collapsed operator records section.",
        formerly: ["gallery.music.settings.show", "story.browse.section.show"],
    },
    "common.shared.showTheNumbers": {
        text: "Show the numbers",
        description:
            "Used in 3 places: (1) Disclosure under a histogram that opens a table of every bar's range and player count. (2) Disclosure under a medal-band chart that opens a table of every band's participant count and shares. (3) Disclosure under the difficulty chart that opens a table of every difficulty's player count and shares.",
        formerly: ["gacha.community.spread.numbers", "user.leaderboard.crisis.numbers", "user.leaderboard.roguelike.numbers"],
    },
    "common.shared.signIn": {
        text: "Sign in",
        description:
            "Used in 7 places: (1) Button that opens the sign-in dialog. (2) Submit-button label that completes sign-in. (3) Button shown to signed-out visitors, opening the sign-in dialog. (4) Action that opens the sign-in dialog. (5) Button on the signed-out consent page that opens the sign-in dialog. (6) Button in that card that opens the sign-in dialog. (7) Button that opens the login dialog from the sync row.",
        formerly: ["gacha.history.signIn.action", "nav.authDialog.login", "nav.mobileNav.login", "oauth.authorize.signIn.action", "settings.signedOut.action", "story.progress.sync.signIn", "tools.operatorQuiz.action.signIn", "tools.planner.signIn.action", "tools.silhouetteQuiz.action.signIn"],
    },
    "common.shared.signOut": {
        text: "Sign out",
        description: "Used in 3 places: (1) Action that signs the visitor out. (2) Menu item that signs the visitor out. (3) Button that ends the current browser session.",
        formerly: ["nav.mobileNav.logout", "settings.data.signOut.action"],
    },
    "common.shared.skill": {
        text: "Skill",
        description: "Used in 4 places: (1) Singular kind label shown small above a skill's name in its hover card. (2) Label over the row of buttons picking which of the operator's skills to simulate. (3) Column heading of the ranking table. (4) Label over the skill choice in the seat editor.",
        formerly: ["tierLists.entity.kind.skill", "tools.calc.instance.skill", "tools.dps.rank.col.skill", "tools.squad.editor.skill"],
    },
    "common.shared.skillNumber": {
        text: "Skill {index}",
        description: "Used in 3 places: (1) Stand-in name for a skill the game data does not name. {index} counts from 1. (2) Stands in for a skill's name when the game data has none; {index} is the skill's 1-based slot. (3) Which part of a supporter the buff comes from: one of its skills, by number.",
        formerly: ["operators.levelup.skillFallback", "tools.calc.instance.skillFallback"],
    },
    "common.shared.skills": {
        text: "Skills",
        description:
            "Used in 6 places: (1) Count label: operator skills in the game data. (2) Catalog tile label: operator combat skills. Rendered uppercase. (3) Name of a kind of thing a tier list can rank: operator skills, one per operator and skill slot. Plural. Used on pool tabs and in the kinds settings. (4) Section label in an expanded plan card, above the per-skill current and target ranks. (5) Heading of the collapsible section holding each skill's target rank. (6) Row label over an operator's current and target skill ranks.",
        formerly: ["admin.system.health.game.skills", "stats.catalog.skills", "tierLists.entity.kinds.skill", "tools.planner.card.skills", "user.profile.plans.skills"],
    },
    "common.shared.skins": {
        text: "Skins",
        description:
            "Used in 4 places: (1) Label in a person's detail panel: how many outfits they own. (2) Catalog tile label: alternate operator outfits. 'Skin' is the game's word for a cosmetic outfit. Rendered uppercase. (3) Name of a kind of thing a tier list can rank: operator outfits from the store and event rewards. Plural. Used on pool tabs and in the kinds settings. (4) Heading of the bottom half of the card, covering cosmetic outfits.",
        formerly: ["admin.users.sheet.score.skins", "stats.catalog.skins", "tierLists.entity.kinds.skin", "user.profile.stats.skins.title"],
    },
    "common.shared.sortBy": {
        text: "Sort by",
        description: "Used in 2 places: (1) Heading of the sort-order group in the Operator notes filter panel. (2) Label of the ranking's sort selector.",
        formerly: ["admin.notes.filters.sort", "tools.dps.rank.sort"],
    },
    "common.shared.stages": {
        text: "Stages",
        description: "Used in 3 places: (1) Last breadcrumb crumb: this page. (2) Breadcrumb link back to the stage list. The last crumb is the stage's own code, which is game data. (3) Catalog tile label: playable game levels. Rendered uppercase.",
        formerly: ["stages.list.breadcrumb.stages", "stats.catalog.stages"],
    },
    "common.shared.tierList": {
        text: "Tier list",
        description: "Used in 3 places: (1) Heading over the tier-list filter. (2) Small uppercase label on a showcase block that shows a tier list. (3) Showcase block type: a tier list.",
        formerly: ["tools.randomizer.ops.tierList", "user.profile.showcase.block.tierList"],
    },
    "common.shared.title": {
        text: "Title",
        description: "Used in 3 places: (1) Label of the title field in the new-list dialog. (2) Column heading of the tier lists table: the list's title, slug and author. (3) Label of the title field in the create-grid dialog.",
        formerly: ["admin.tierLists.new.nameLabel", "grids.create.name"],
    },
    "common.shared.totalLists": {
        text: "Total lists",
        description: "Used in 2 places: (1) Tile label: every community tier list ever published. Rendered uppercase. (2) Tile label: how many lists the player has, official ones included. Rendered uppercase.",
        formerly: ["stats.page.cell.totalLists", "tierLists.my.hero.stat.total"],
    },
    "common.shared.trivia": {
        text: "Trivia",
        description:
            "Used in 5 places: (1) Name of the Trivia field, shown as a badge on a revision-history row. (2) Operator note field name. (3) Label of the lore / fun facts field in the note editor. Also a heading in the note preview. (4) Operator note field: fun facts. (5) Heading over incidental facts about the operator.",
        formerly: ["admin.notes.fieldName.trivia", "operators.notes.trivia"],
    },
    "common.shared.trust": {
        text: "Trust",
        description: "Used in 2 places. Label beside the slider that sets trust. 'Trust' is the game's own affinity stat.",
        formerly: ["operators.info.trust", "tools.calc.instance.trust"],
    },
    "common.shared.tryAgain": {
        text: "Try again",
        description:
            "Used in 16 places: (1) Button in the game news error state that retries the request. (2) Primary button on the changelog error screen; refetches the commits. (3) Button that reloads the failed page's data in place, without a full browser reload. (4) Reloads the user's grids after an error. (5) Reloads the grid list after an error. (6) Button that reloads the picker's failed list. (7) Button beside the error message in the home page's live section; it reloads the event and banner data. (8) Button beside the error message in the home page's top-five panel; it reloads the leaderboard. (9) Button that reloads a list that failed to load. (10) Button that starts a sync again after one failed. (11) Button that re-runs the failed request for the tier lists. (12) Button that reloads a pool list that failed to load. (13) Button that re-runs the failed request for the player's lists. (14) Button that retries loading the tier list's published versions. (15) Button that loads the gallery pictures again after a failure. (16) Button under the search failure line that runs the same search again.",
        formerly: ["announcements.error.retry", "changelog.error.retry", "common.routeError.retry", "grids.my.retry", "home.live.retry", "settings.apps.retry", "story.progress.sync.retry", "tierLists.browse.retry", "user.profile.background.gallery.retry"],
    },
    "common.shared.ungroupedPlans": {
        text: "Ungrouped",
        description: "Used in 2 places: (1) Chip that selects the plans not sorted into any group. (2) Heading of the last section of the plans tab, holding plans the player put in no group. Rendered uppercase by CSS.",
        formerly: ["tools.planner.filter.ungrouped", "user.profile.plans.ungrouped"],
    },
    "common.shared.unsavedChanges": {
        text: "Unsaved changes",
        description: "Used in 3 places: (1) Warning next to the Save buttons when the note has edits that are not saved yet. (2) Status line in the editor's save panel while there are changes to save. Rendered uppercase. (3) Heading of the panel listing edits not yet written to the server. Rendered uppercase.",
        formerly: ["admin.notes.detail.unsaved", "grids.edit.unsaved", "tierLists.edit.hero.unsaved"],
    },
    "common.shared.viewMode": {
        text: "View mode",
        description: "Used in 2 places: (1) Accessible name of the grid/list toggle button group. (2) Accessible name of the grid/compact/list button group.",
        formerly: ["enemies.list.viewMode.aria", "operators.list.viewMode.aria"],
    },
    "common.shared.viewPublicPage": {
        text: "View public page",
        description: "Used in 2 places: (1) Row menu item: open the list's public page in a new tab. (2) Button that takes a visitor without edit rights to the list's public page.",
        formerly: ["admin.tierLists.menu.viewPublic", "tierLists.edit.forbidden.action"],
    },
    "common.shared.volume": {
        text: "Volume",
        description: "Used in 2 places: (1) Accessible name of the volume slider. (2) Accessible name of the popover under the mute button that holds the music and sound volume sliders, and of the small button that opens it on touch screens.",
        formerly: ["operators.audio.volume", "story.reader.volume.label"],
    },
    "common.shared.you": {
        text: "You",
        description:
            "Used in 6 places: (1) Label on the chart line marking the viewer's own rate. Very short. (2) Small marker after the level label on the row the signed-in reader is at. (3) Tag on the signed-in player's own row of the leaderboard. (4) Badge on the viewer's own row. (5) Heading of the signed-in player's own standing card while the table is ranked by an item. (6) Small badge on the table row where the signed-in viewer sits. Very short.",
        formerly: ["gacha.community.spread.you.marker", "operators.breakdown.you", "tools.operatorQuiz.leaderboard.you", "user.leaderboard.itemYou.title"],
    },
    "common.shared.youHaveNoGridsYet": {
        text: "You have no grids yet.",
        description: "Used in 2 places: (1) Heading of the empty state of the user's grids. (2) Shown in the add-block dialog's grid step when the owner has made no grid.",
        formerly: ["grids.my.emptyTitle", "user.profile.showcase.add.noGrids"],
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
