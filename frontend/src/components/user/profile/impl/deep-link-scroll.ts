/** A place to scroll to. `final` once it is what the link names, not a stand-in while that loads. */
export interface IScrollTarget {
    el: HTMLElement;
    final: boolean;
}

/** How long a link waits for its target (a lazy tab, a roster fetch) before settling for where it is. */
export const GIVE_UP_MS = 8000;
/** Frames the final target must hold its place before the link has arrived: late layout and the router's own scroll reset both land inside this. */
export const STABLE_FRAMES = 20;
const GAP_PX = 16;

const TABS_SELECTOR = "[data-profile-tabs]";
const INPUT_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

/** Pixels `el` sits below where it should rest: the tab bar where it sticks, anything else just under the stuck bar. */
function offsetFrom(el: HTMLElement): number {
    const tabs = document.querySelector<HTMLElement>(TABS_SELECTOR);
    const stickyTop = tabs ? Number.parseFloat(getComputedStyle(tabs).top) || 0 : 0;
    const top = el.getBoundingClientRect().top;
    // A stuck bar reports its sticky top however far the page has gone, so it is never "above".
    if (el === tabs) return Math.max(0, top - stickyTop);
    return top - (stickyTop + (tabs?.offsetHeight ?? 0) + GAP_PX);
}

/**
 * Holds the page on `find()`'s target until it stops moving, then calls `onDone` once.
 * `find` answers `null` while the page has nothing to aim at yet, and `false` when it turns
 * out there is nothing to follow, which ends it there.
 * Ends the moment the reader scrolls, types or presses, so a link never fights them for
 * the page. Returns a cancel that does not call `onDone`.
 */
export function followDeepLink(find: () => IScrollTarget | false | null, onDone: () => void): () => void {
    const started = performance.now();
    let frame = 0;
    let stable = 0;
    let ended = false;

    const stop = () => {
        ended = true;
        cancelAnimationFrame(frame);
        for (const type of INPUT_EVENTS) window.removeEventListener(type, finish);
    };
    function finish() {
        if (ended) return;
        stop();
        onDone();
    }
    const step = () => {
        if (ended) return;
        const target = find();
        if (target === false) {
            finish();
            return;
        }
        if (target) {
            const delta = offsetFrom(target.el);
            const before = window.scrollY;
            if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
            // A target the page cannot scroll far enough to align (the last row) has still arrived.
            if (window.scrollY !== before) stable = 0;
            else if (target.final) stable += 1;
        }
        if (stable >= STABLE_FRAMES || performance.now() - started > GIVE_UP_MS) {
            finish();
            return;
        }
        frame = requestAnimationFrame(step);
    };

    for (const type of INPUT_EVENTS) window.addEventListener(type, finish, { passive: true });
    frame = requestAnimationFrame(step);
    return stop;
}

const visitedEntries = new Set<string>();

/** The router's key for the history entry on screen. A replace gives the entry a new one. */
function entryKey(): string | null {
    const state = window.history.state as { __TSR_key?: unknown; key?: unknown } | null;
    const key = state?.__TSR_key ?? state?.key;
    return typeof key === "string" ? key : null;
}

/** Records the history entry on screen, so coming back to it is told from arriving at it. */
export function markEntryVisited(): void {
    const key = entryKey();
    if (key) visitedEntries.add(key);
}

/**
 * Whether the reader has been on this history entry before, so this is Back or Forward
 * inside the site. The router restores their scroll then, and a link must not override it.
 */
export function isRevisitedEntry(): boolean {
    const key = entryKey();
    return key !== null && visitedEntries.has(key);
}

/**
 * Whether the browser is re-showing a page it already had (reload, back, forward) at this
 * address. The router restores the reader's scroll then, and a link must not override it.
 */
export function isRestoredDocumentEntry(): boolean {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    return (entry?.type === "reload" || entry?.type === "back_forward") && entry.name === window.location.href;
}
