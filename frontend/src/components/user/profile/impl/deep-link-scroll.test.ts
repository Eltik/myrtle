// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followDeepLink, GIVE_UP_MS, type IScrollTarget, isRevisitedEntry, markEntryVisited, STABLE_FRAMES } from "./deep-link-scroll";

const STICKY_TOP = 64;
const TABS_HEIGHT = 44;
/** Where a card rests: under the stuck bar, with the helper's 16px gap. */
const REST = STICKY_TOP + TABS_HEIGHT + 16;

/** A page of fixed-position boxes: `docTop` is each element's distance from the top of the document. */
function mountPage(maxScroll: number) {
    let scroll = 0;
    const docTop = new Map<Element, number>();
    const place = (el: HTMLElement, top: number) => {
        docTop.set(el, top);
        el.getBoundingClientRect = () => ({ top: (docTop.get(el) ?? 0) - scroll }) as DOMRect;
    };

    const tabs = document.createElement("div");
    tabs.setAttribute("data-profile-tabs", "");
    tabs.style.top = `${STICKY_TOP}px`;
    Object.defineProperty(tabs, "offsetHeight", { value: TABS_HEIGHT });
    document.body.append(tabs);
    // Sticky: never above its sticky top.
    tabs.getBoundingClientRect = () => ({ top: Math.max(STICKY_TOP, 464 - scroll) }) as DOMRect;

    const card = document.createElement("div");
    document.body.append(card);
    place(card, 3000);

    Object.defineProperty(window, "scrollY", { configurable: true, get: () => scroll });
    window.scrollBy = ((options: ScrollToOptions) => {
        scroll = Math.min(maxScroll, Math.max(0, scroll + (options.top ?? 0)));
    }) as typeof window.scrollBy;

    return {
        tabs,
        card,
        scrollY: () => scroll,
        reset: () => {
            scroll = 0;
        },
        move: place,
    };
}

function frames(count: number) {
    vi.advanceTimersByTime(count * 16);
}

describe("followDeepLink", () => {
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    });
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    it("rests the tab bar where it sticks, then reports once", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        followDeepLink(() => ({ el: page.tabs, final: true }), done);
        frames(1);
        expect(page.scrollY()).toBe(464 - STICKY_TOP);
        expect(done).not.toHaveBeenCalled();
        frames(STABLE_FRAMES + 2);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("holds on a stand-in until the named target appears, then moves on to it", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        let target: IScrollTarget = { el: page.tabs, final: false };
        followDeepLink(() => target, done);
        frames(STABLE_FRAMES * 3);
        expect(page.scrollY()).toBe(400);
        expect(done).not.toHaveBeenCalled();

        target = { el: page.card, final: true };
        frames(STABLE_FRAMES + 3);
        expect(page.scrollY()).toBe(3000 - REST);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("re-aligns when the page is scrolled out from under it before it settles", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        followDeepLink(() => ({ el: page.card, final: true }), done);
        frames(5);
        page.reset();
        frames(2);
        expect(page.scrollY()).toBe(3000 - REST);
        expect(done).not.toHaveBeenCalled();
        frames(STABLE_FRAMES + 2);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("follows a target that late layout pushes down", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        followDeepLink(() => ({ el: page.card, final: true }), done);
        frames(5);
        page.move(page.card, 3400);
        frames(STABLE_FRAMES + 3);
        expect(page.scrollY()).toBe(3400 - REST);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("counts a target the page cannot reach as arrived", () => {
        const page = mountPage(1000);
        const done = vi.fn();
        followDeepLink(() => ({ el: page.card, final: true }), done);
        frames(STABLE_FRAMES + 3);
        expect(page.scrollY()).toBe(1000);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it.each(["wheel", "touchstart", "keydown", "pointerdown"])("lets go of the page on %s, and still reports", (type) => {
        const page = mountPage(10_000);
        const done = vi.fn();
        let target: IScrollTarget = { el: page.tabs, final: false };
        followDeepLink(() => target, done);
        frames(3);
        window.dispatchEvent(new Event(type));
        expect(done).toHaveBeenCalledTimes(1);

        target = { el: page.card, final: true };
        frames(STABLE_FRAMES * 2);
        expect(page.scrollY()).toBe(400);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("gives up on a target that never appears, and reports", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        followDeepLink(() => ({ el: page.tabs, final: false }), done);
        vi.advanceTimersByTime(GIVE_UP_MS - 100);
        expect(done).not.toHaveBeenCalled();
        vi.advanceTimersByTime(200);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("waits while nothing is on the page yet", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        followDeepLink(() => null, done);
        frames(STABLE_FRAMES * 2);
        expect(page.scrollY()).toBe(0);
        expect(done).not.toHaveBeenCalled();
    });

    it("ends at once, without scrolling, when there turns out to be nothing to follow", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        followDeepLink(() => false, done);
        frames(1);
        expect(page.scrollY()).toBe(0);
        expect(done).toHaveBeenCalledTimes(1);
    });

    it("stops without reporting when cancelled", () => {
        const page = mountPage(10_000);
        const done = vi.fn();
        const cancel = followDeepLink(() => ({ el: page.card, final: true }), done);
        cancel();
        frames(STABLE_FRAMES * 2);
        window.dispatchEvent(new Event("wheel"));
        expect(page.scrollY()).toBe(0);
        expect(done).not.toHaveBeenCalled();
    });
});

describe("isRevisitedEntry", () => {
    afterEach(() => window.history.replaceState(null, ""));

    it("tells coming back to a history entry from arriving at it", () => {
        window.history.replaceState({ __TSR_key: "entry-a" }, "");
        expect(isRevisitedEntry()).toBe(false);
        markEntryVisited();
        expect(isRevisitedEntry()).toBe(true);

        window.history.replaceState({ __TSR_key: "entry-b" }, "");
        expect(isRevisitedEntry()).toBe(false);

        window.history.replaceState({ __TSR_key: "entry-a" }, "");
        expect(isRevisitedEntry()).toBe(true);
    });

    it("treats an entry the router has not keyed as new", () => {
        window.history.replaceState(null, "");
        markEntryVisited();
        expect(isRevisitedEntry()).toBe(false);
    });
});
