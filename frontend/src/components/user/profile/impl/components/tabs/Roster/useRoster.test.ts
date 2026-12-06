import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useRoster } from "./useRoster";

const NO_ROSTER: Parameters<typeof useRoster>[0] = [];

afterEach(() => window.localStorage.clear());

describe("useRoster view mode", () => {
    it("defaults to the compact grid", () => {
        const { result } = renderHook(() => useRoster(NO_ROSTER, [], []));
        expect(result.current.viewMode).toBe("compact");
    });

    it("ignores the view mode the old first-visit default wrote into the filters", () => {
        window.localStorage.setItem("user:roster:filters", JSON.stringify({ search: "", viewMode: "detailed", sortBy: "level" }));
        const { result } = renderHook(() => useRoster(NO_ROSTER, [], []));
        expect(result.current.viewMode).toBe("compact");
        expect(result.current.filters.sortBy).toBe("level");
        expect(result.current.filters).not.toHaveProperty("viewMode");
    });

    it("remembers a chosen view mode across mounts", () => {
        const first = renderHook(() => useRoster(NO_ROSTER, [], []));
        act(() => first.result.current.setViewMode("detailed"));
        first.unmount();
        expect(window.localStorage.getItem("user:roster:view-mode")).toBe("detailed");
        const second = renderHook(() => useRoster(NO_ROSTER, [], []));
        expect(second.result.current.viewMode).toBe("detailed");
    });
});
