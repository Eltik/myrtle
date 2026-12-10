// Its own module, with no imports, because the /stories route's `validateSearch`
// reads it and `validateSearch` ships in the client entry on every page: importing
// it from StoryLibrary.tsx put the whole story library in that entry.

/** The library's tabs, in strip order. `browse` is the default and never written to the URL. */
export const LIBRARY_TABS = ["browse", "reading", "illustrations", "progress", "community", "characters"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

/** A story group id as a link carries it: `main_14`, `act31side`, `act1lock`. Anything else is dropped before it reaches the index. */
export function isChapterId(value: unknown): value is string {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

/**
 * The link to a chapter: the current page's address (so the locale prefix
 * rides along) with the search cut down to `?chapter=`, which the library
 * route opens as its sheet and unfurls as the chapter's own card.
 */
export function chapterLink(href: string, groupId: string): string {
    const url = new URL(href);
    url.search = new URLSearchParams({ chapter: groupId }).toString();
    url.hash = "";
    return url.toString();
}

export function isLibraryTab(value: unknown): value is LibraryTab {
    return typeof value === "string" && (LIBRARY_TABS as readonly string[]).includes(value);
}
