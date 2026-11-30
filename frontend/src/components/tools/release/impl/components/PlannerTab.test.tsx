import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { formatMessage } from "#/lib/i18n";
import type { Resolution } from "#/types/generated/Resolution";
import { opensLine, revealInList } from "./PlannerTab";
import { messages } from "./PlannerTab.messages";
import { useArt } from "./shared";

vi.mock("#/hooks/use-auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("#/hooks/use-resync-roster", () => ({ useResyncRoster: () => ({}) }));

function rect(top: number, height: number): DOMRect {
    return { top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect;
}

function list(cardTop: number): HTMLDivElement {
    const box = document.createElement("div");
    const card = document.createElement("button");
    card.dataset.planRow = "event:a";
    box.append(card);
    Object.defineProperty(box, "scrollHeight", { value: 2000 });
    Object.defineProperty(box, "clientHeight", { value: 500 });
    box.getBoundingClientRect = () => rect(100, 500);
    card.getBoundingClientRect = () => rect(cardTop, 120);
    box.scrollTop = 1000;
    return box;
}

describe("revealInList", () => {
    it("scrolls the list up just enough for a card above it", () => {
        const box = list(40);
        revealInList(box, "event:a");
        expect(box.scrollTop).toBe(940);
    });

    it("scrolls the list down just enough for a card below it", () => {
        const box = list(560);
        revealInList(box, "event:a");
        expect(box.scrollTop).toBe(1080);
    });

    it("leaves a visible card where it is", () => {
        const box = list(200);
        revealInList(box, "event:a");
        expect(box.scrollTop).toBe(1000);
    });
});

describe("useArt", () => {
    it("drops an image that failed, and shows the next row's art", () => {
        const { result, rerender } = renderHook(({ path }) => useArt(path), { initialProps: { path: "/en/brand-kv/kv_a" as string | null } });
        expect(result.current.src).not.toBeNull();
        act(() => result.current.onError());
        expect(result.current.src).toBeNull();
        rerender({ path: "/en/brand-kv/kv_b" });
        expect(result.current.src).not.toBeNull();
    });

    it("drops an image that already failed before hydration", () => {
        const { result } = renderHook(() => useArt("/en/brand-kv/kv_a"));
        const img = document.createElement("img");
        Object.defineProperty(img, "complete", { value: true });
        Object.defineProperty(img, "naturalWidth", { value: 0 });
        act(() => result.current.ref(img));
        expect(result.current.src).toBeNull();
    });
});

describe("opensLine", () => {
    const t = ((key: keyof typeof messages, values?: Record<string, unknown>) => formatMessage(messages[key].text, "en", values as never)) as unknown as Parameters<typeof opensLine>[4];
    const est = { resolution: { status: "estimated", enStart: 0, lo: 0, hi: 0 } as Resolution };
    const breakable = (line: string) => [...line.matchAll(/ /g)].length;

    it("puts the marker on the date and the lead-in last", () => {
        expect(opensLine(est, 7, "Jan 8", " est.", t).replace(/\u00a0/g, " ")).toBe("Opens Jan 8 est., 7 days before");
        expect(opensLine(est, -3, "Jan 18", " est.", t).replace(/\u00a0/g, " ")).toBe("Opens Jan 18 est., 3 days after");
    });

    it("breaks only between the two clauses", () => {
        expect(breakable(opensLine(est, 7, "Jan 8", " · due now", t))).toBe(1);
        expect(
            opensLine(est, 7, "Jan 8", " est.", t)
                .split(" ")[1]
                .replace(/\u00a0/g, " "),
        ).toBe("7 days before");
    });

    it("keeps one unbroken clause with no lead", () => {
        expect(breakable(opensLine(est, null, "Jan 8", " est.", t))).toBe(0);
        expect(opensLine(est, 0, "Jan 8", "", t).replace(/\u00a0/g, " ")).toBe("Opens Jan 8");
    });
});
