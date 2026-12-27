import { defineMessages, type MessageMap } from "#/lib/i18n/messages";

export const namespace = "tierLists";

export const messages = {
    "browse.error": {
        text: "Couldn't load tier lists.",
        description: "Shown in place of the grid when the tier lists could not be fetched.",
    },
    "browse.retry": {
        text: "Try again",
        description: "Used in 4 places: (1) Button that re-runs the failed request for the tier lists. (2) Button that reloads a pool list that failed to load. (3) Button that re-runs the failed request for the player's lists. (4) Button that retries loading the tier list's published versions.",
    },
    "browse.retrying": {
        text: "Trying again…",
        description: "The retry button's label while the request is in flight. Keep the single-character ellipsis.",
    },
    "browse.favorites.emptyTitle": {
        text: "No favorites yet",
        description: "Empty state heading on the Favorites tab, before the visitor has saved any tier list.",
    },
    "browse.favorites.emptyBody": {
        text: "Tap the heart on any tier list to save it here for quick access.",
        description: "Empty state body on the Favorites tab, saying how to add one.",
    },
    "browse.favorites.emptyAction": {
        text: "Browse tier lists",
        description: "Button in the Favorites empty state that switches back to all tier lists.",
    },
    "browse.filtered.emptyTitle": {
        text: "No lists match these filters.",
        description: "Empty state heading when the active filters leave no tier list in the grid.",
    },
    "browse.filtered.emptyBody": {
        text: "Try clearing flairs or switching the type filter.",
        description: "Empty state body suggesting how to get results back. 'Flairs' are the topic tags on a list.",
    },
    "browse.filtered.clear": {
        text: "Clear filters",
        description: "Used in 3 places: (1) Button that resets the search box, type tab and flair selection. (2) Button in the dialog footer that resets the pool's search and filters. (3) Button that empties the search box and switches the type tab back to All.",
    },
    "browse.loadMore": {
        text: "Load {count} more",
        description: "Button under the grid that appends the next page of tier lists.",
    },
} satisfies MessageMap;

export const { keys } = defineMessages({ namespace, messages });
