import { afterEach } from "vitest";

// Captured before any test can fake timers, so the yield below never waits on a frozen clock.
const realSetImmediate = globalThis.setImmediate;

/**
 * Vitest sends task updates from a worker on a timer and fails the run when a
 * reply takes over 60 s. A file whose tests are all synchronous never lets
 * the worker's event loop turn, so the reply sits unread until the file ends,
 * and a file that runs past a minute (particles.story.test.ts does on CI)
 * reports `Timeout calling "onTaskUpdate"` with every test green. One
 * macrotask per test lets the reply in.
 */
afterEach(() => new Promise<void>((resolve) => realSetImmediate(() => resolve())));

/**
 * jsdom implements none of `matchMedia`, `ResizeObserver` or
 * `IntersectionObserver`, which the theme store, the popover primitives and
 * the parallax heroes respectively call during render. Without these every
 * component test that mounts site chrome dies before it asserts anything.
 */
if (typeof window !== "undefined") {
    if (!window.matchMedia) {
        window.matchMedia = (query: string): MediaQueryList =>
            ({
                matches: false,
                media: query,
                onchange: null,
                addListener: () => {},
                removeListener: () => {},
                addEventListener: () => {},
                removeEventListener: () => {},
                dispatchEvent: () => false,
            }) as MediaQueryList;
    }

    if (!window.ResizeObserver) {
        window.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        } as unknown as typeof ResizeObserver;
    }

    // The stub never reports an intersection, which is the honest answer from a
    // DOM with no layout: a test that needs the callback supplies its own.
    if (!window.IntersectionObserver) {
        window.IntersectionObserver = class {
            readonly root = null;
            readonly rootMargin = "";
            readonly thresholds: readonly number[] = [];
            observe() {}
            unobserve() {}
            disconnect() {}
            takeRecords(): IntersectionObserverEntry[] {
                return [];
            }
        } as unknown as typeof IntersectionObserver;
    }
}
