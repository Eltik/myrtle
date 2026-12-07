import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import type { RoguelikeDistribution } from "#/types/generated/RoguelikeDistribution";
import { roguelikeFixture, suiTheme } from "../../distribution.fixtures";
import { messages as shareMessages } from "../../share.messages";
import { messages as frameMessages } from "./DistributionFrame.messages";
import { messages as tableMessages } from "./PopulationTable.messages";
import { RoguelikeBody } from "./RoguelikeView";
import { messages } from "./RoguelikeView.messages";

const MESSAGES = Object.fromEntries([messages, frameMessages, tableMessages, shareMessages].flatMap((m) => Object.entries(m).map(([key, v]) => [`user.${key}`, v.text])));
const SIGN_IN = frameMessages["leaderboard.population.signedOut"].text;
const NOT_COUNTED = messages["leaderboard.roguelike.you.notCounted"].text;
const markedRows = () => screen.queryAllByRole("row").filter((r) => r.getAttribute("aria-current") === "true");

function mount(data: RoguelikeDistribution, props: { theme?: string; ending?: string; signedIn?: boolean; onSelect?: (next: { theme: string; ending: string }) => void; onAllServers?: () => void } = {}) {
    return render(
        <I18nProvider locale="en" available={[{ code: "en", nativeName: "English" }]} messages={MESSAGES}>
            <RoguelikeBody data={data} theme={props.theme ?? ""} ending={props.ending ?? ""} onSelect={props.onSelect ?? (() => {})} signedIn={props.signedIn ?? false} onAllServers={props.onAllServers} />
        </I18nProvider>,
    );
}

function rowFor(label: string): HTMLElement {
    const header = screen.getAllByRole("rowheader").find((h) => h.textContent?.startsWith(label));
    if (!header) throw new Error(`no row ${label}`);
    return header.closest("tr") as HTMLElement;
}

function tile(label: string): string {
    const dt = screen
        .getAllByText(label)
        .find((el) => el.closest("dt"))
        ?.closest("dt");
    const dd = dt?.nextElementSibling;
    if (!dd) throw new Error(`no tile ${label}`);
    return Array.from(dd.children)
        .map((c) => c.textContent)
        .join(" ");
}

afterEach(cleanup);

describe("RoguelikeBody", () => {
    it("opens on the newest theme, numbered rogue id + 1, with its full name", () => {
        mount(roguelikeFixture());
        expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("IS6: Sui's Garden of Grotesqueries");
        const group = screen.getByRole("group", { name: "Theme" });
        expect(
            within(group)
                .getAllByRole("button")
                .map((b) => b.textContent),
        ).toEqual(["IS6", "IS5", "IS4"]);
        expect(within(group).getByRole("button", { name: "IS4: Expeditioner's Jǫklumarkar" })).toBeTruthy();
    });

    it("keeps population, cleared and no-clear-recorded in the tiles as shares of all players", () => {
        mount(roguelikeFixture());
        expect(tile("Players")).toBe("11,846");
        expect(tile("Cleared")).toBe("6,749 57% of players");
        expect(tile("No clear recorded")).toBe("5,097 43% of players");
        expect(screen.getByText("No clear recorded includes players who have not played this theme.")).toBeTruthy();
    });

    it("lists difficulties only, as shares of the players who cleared, with the real rogue_5 figures", () => {
        mount(roguelikeFixture());
        expect(screen.getByText("Shares below are out of the 6,749 players who cleared this theme.")).toBeTruthy();
        expect(screen.getAllByRole("rowheader")).toHaveLength(19);
        expect(screen.queryByText("No clear")).toBeNull();
        expect(within(rowFor("18")).getByText("320")).toBeTruthy();
        expect(within(rowFor("18")).getAllByText("4.7%")).toHaveLength(2);
        expect(within(rowFor("18")).getByText("4.7% at or above")).toBeTruthy();
        expect(within(rowFor("10")).getByText("17%")).toBeTruthy();
        expect(within(rowFor("0")).getByText("100%")).toBeTruthy();
    });

    it("switches theme and ending through the URL callback", () => {
        const onSelect = vi.fn();
        mount(roguelikeFixture(), { onSelect });
        fireEvent.click(screen.getByRole("button", { name: "IS5: Sarkaz's Furnaceside Fables" }));
        expect(onSelect).toHaveBeenLastCalledWith({ theme: "rogue_4", ending: "" });
        fireEvent.click(screen.getByRole("button", { name: "Brief Respite" }));
        expect(onSelect).toHaveBeenLastCalledWith({ theme: "rogue_5", ending: "ro5_ending_1" });
    });

    it("rescales a single ending to its own clears", () => {
        mount(roguelikeFixture(), { ending: "ro5_ending_1" });
        expect(screen.getByText("Shares below are out of the 600 players who cleared Brief Respite.")).toBeTruthy();
        expect(tile("Cleared")).toBe("600 5.1% of players");
        expect(within(rowFor("0")).getAllByText("50%")).toHaveLength(1);
        expect(within(rowFor("18")).getAllByText("8.3%")).toHaveLength(2);
    });

    it("shows a filtered-empty state, not a table of zeros, for an ending nobody cleared", () => {
        const onSelect = vi.fn();
        mount(roguelikeFixture(), { ending: "ro5_ending_2", onSelect });
        expect(screen.getByRole("button", { name: "Ending 2" }).getAttribute("aria-pressed")).toBe("true");
        expect(tile("No clear recorded")).toBe("11,846 100% of players");
        expect(screen.queryByRole("table")).toBeNull();
        expect(screen.queryByText(/at or above/i)).toBeNull();
        expect(screen.getByText("No counted player has cleared Ending 2 yet.")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Show any ending" }));
        expect(onSelect).toHaveBeenLastCalledWith({ theme: "rogue_5", ending: "" });
    });

    it("tells a not-counted viewer with a clear that their clear is outside the counts, not that nobody cleared", () => {
        mount(roguelikeFixture({ personal: true, callerCounted: false, themes: [suiTheme({ caller: { bestGrade: 15, endings: [{ endingId: "ro5_ending_2", grade: 4 }] } })] }), { signedIn: true, ending: "ro5_ending_2" });
        expect(screen.getByText("Your highest difficulty cleared with Ending 2: 4.")).toBeTruthy();
        expect(screen.getByText(NOT_COUNTED)).toBeTruthy();
        expect(screen.getByText("No counted player has cleared Ending 2 yet.")).toBeTruthy();
        expect(screen.queryByText(/^Nobody/)).toBeNull();
        expect(screen.queryByText(/did so at a higher difficulty|or above/)).toBeNull();
    });

    it("never prints a tile share of 100% or 0% unless it is exactly all or none", () => {
        const theme = suiTheme();
        theme.endings[0] = { ...theme.endings[0], cleared: 11826, grades: [{ grade: 18, users: 11826 }] };
        theme.endings[1] = { ...theme.endings[1], cleared: 11845, grades: [{ grade: 18, users: 11845 }] };
        mount(roguelikeFixture({ themes: [theme] }), { ending: "ro5_ending_1" });
        expect(tile("Cleared")).toBe("11,826 99.8% of players");
        expect(tile("No clear recorded")).toBe("20 0.17% of players");
        cleanup();
        mount(roguelikeFixture({ themes: [theme] }), { ending: "ro5_ending_2" });
        expect(tile("Cleared")).toBe("11,845 >99.9% of players");
        expect(tile("No clear recorded")).toBe("1 <0.1% of players");
    });

    it("keeps a 49-character ending name whole in its button, free to wrap", () => {
        const long = "The Unending Garden Beyond the Last Lantern's Glow";
        const theme = suiTheme();
        theme.endings[0] = { ...theme.endings[0], name: long };
        mount(roguelikeFixture({ themes: [theme] }));
        const chip = screen.getByRole("button", { name: long });
        expect(chip.className).toContain("whitespace-normal");
        expect(chip.className).not.toContain("whitespace-nowrap");
    });

    it("marks the viewer's row and names the denominator of every fact", () => {
        mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] }), { signedIn: true });
        const mine = rowFor("15");
        expect(mine.getAttribute("aria-current")).toBe("true");
        expect(within(mine).getByText("You")).toBeTruthy();
        expect(screen.getByText("Your highest difficulty cleared: 15.")).toBeTruthy();
        expect(screen.getByText("630 of 6,749 players who cleared this theme did so at a higher difficulty, and 257 have difficulty 15 as their best.")).toBeTruthy();
        expect(screen.getByText("13% of the players who cleared this theme are at your difficulty or above.")).toBeTruthy();
    });

    it("names the ending in the viewer's grade and no-clear lines, and keeps the plain form for any ending", () => {
        const data = roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [{ endingId: "ro5_ending_1", grade: 3 }] } })] });
        mount(data, { signedIn: true });
        expect(screen.getByText("Your highest difficulty cleared: 15.")).toBeTruthy();
        cleanup();
        mount(data, { signedIn: true, ending: "ro5_ending_1" });
        expect(screen.getByText("Your highest difficulty cleared with Brief Respite: 3.")).toBeTruthy();
        expect(screen.queryByText("Your highest difficulty cleared: 3.")).toBeNull();
        cleanup();
        const none = roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] });
        mount(none, { signedIn: true, ending: "ro5_ending_1" });
        expect(screen.getByText("You have no clear of Brief Respite on record. 600 of the 11,846 players counted for this theme have one.")).toBeTruthy();
    });

    it("counts a per-ending standing among that ending's clears", () => {
        mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [{ endingId: "ro5_ending_1", grade: 3 }] } })] }), { signedIn: true, ending: "ro5_ending_1" });
        expect(screen.getByText("150 of 600 players who cleared Brief Respite did so at a higher difficulty, and 150 have difficulty 3 as their best.")).toBeTruthy();
        expect(screen.getByText("50% of the players who cleared Brief Respite are at your difficulty or above.")).toBeTruthy();
    });

    describe("a signed-in viewer who is not counted", () => {
        const uncounted = (grade: number) => roguelikeFixture({ personal: true, callerCounted: false, themes: [suiTheme({ caller: { bestGrade: 15, endings: [{ endingId: "ro5_ending_1", grade }] } })] });

        it("is never marked on a counted row nor placed among the counted players", () => {
            mount(uncounted(3), { signedIn: true, ending: "ro5_ending_1" });
            expect(within(rowFor("3")).getByText("150")).toBeTruthy();
            expect(markedRows()).toHaveLength(0);
            expect(screen.queryByText("You")).toBeNull();
            expect(screen.getByText("Your highest difficulty cleared with Brief Respite: 3.")).toBeTruthy();
            expect(screen.getByText("150 of the 600 counted players who cleared Brief Respite did so at a higher difficulty.")).toBeTruthy();
            expect(screen.getByText(NOT_COUNTED)).toBeTruthy();
            expect(screen.queryByText(/as their best|or above\./)).toBeNull();
        });

        it("is not marked on a row no counted player holds either", () => {
            mount(uncounted(17), { signedIn: true, ending: "ro5_ending_1" });
            expect(within(rowFor("17")).getByText("0")).toBeTruthy();
            expect(markedRows()).toHaveLength(0);
            expect(screen.getByText("50 of the 600 counted players who cleared Brief Respite did so at a higher difficulty.")).toBeTruthy();
            expect(screen.queryByText(/0 have difficulty 17/)).toBeNull();
        });

        it("in any-ending mode names the theme as the outside count", () => {
            const data = roguelikeFixture({ personal: true, callerCounted: false, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] });
            mount(data, { signedIn: true });
            expect(screen.getByText("630 of the 6,749 counted players who cleared this theme did so at a higher difficulty.")).toBeTruthy();
            expect(markedRows()).toHaveLength(0);
        });

        it("with no clear still learns how many counted players have one, and that they are outside the counts", () => {
            mount(roguelikeFixture({ personal: true, callerCounted: false, themes: [suiTheme({ caller: { bestGrade: null, endings: [] } })] }), { signedIn: true });
            expect(screen.getByText("You have no clear of any ending on record. 6,749 of the 11,846 players counted for this theme have one.")).toBeTruthy();
            expect(screen.getByText(NOT_COUNTED)).toBeTruthy();
        });
    });

    it("leaves a counted viewer's marking alone and says nothing about being uncounted", () => {
        mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] }), { signedIn: true });
        expect(markedRows()).toHaveLength(1);
        expect(screen.queryByText(NOT_COUNTED)).toBeNull();
    });

    it("tells a viewer with no clear recorded how many of all synced players have one, and marks no row", () => {
        mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: null, endings: [] } })] }), { signedIn: true });
        expect(screen.getByText("You have no clear of any ending on record. 6,749 of the 11,846 players counted for this theme have one.")).toBeTruthy();
        expect(screen.getAllByRole("row").some((r) => r.getAttribute("aria-current") === "true")).toBe(false);
    });

    it("shows the sign-in note only when the response is not personal", () => {
        mount(roguelikeFixture({ personal: false }));
        expect(screen.getByText(SIGN_IN)).toBeTruthy();
        cleanup();
        mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] }));
        expect(screen.queryByText(SIGN_IN)).toBeNull();
        cleanup();
        mount(roguelikeFixture({ personal: true }));
        expect(screen.queryByText(SIGN_IN)).toBeNull();
    });

    it("shows the pending state before the first daily run", () => {
        mount({ themes: [], computedAt: null, personal: false, callerCounted: null });
        expect(screen.getByText("No numbers yet")).toBeTruthy();
    });

    it("offers all servers when a filtered server has nobody", () => {
        const onAllServers = vi.fn();
        mount({ themes: [], computedAt: "2026-12-05T03:00:00Z", personal: false, callerCounted: null }, { onAllServers });
        expect(screen.getByText("Nobody to count here")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "Show all servers" }));
        expect(onAllServers).toHaveBeenCalled();
    });

    describe("difficulty chart selection", () => {
        const picker = () => screen.getByRole("group", { name: "Difficulty to inspect" });
        const pressed = () =>
            within(picker())
                .getAllByRole("button")
                .filter((b) => b.getAttribute("aria-pressed") === "true")
                .map((b) => b.textContent);

        it("offers every difficulty from 0 to the theme's maximum, lowest first", () => {
            mount(roguelikeFixture());
            expect(
                within(picker())
                    .getAllByRole("button")
                    .map((b) => b.textContent),
            ).toEqual(Array.from({ length: 19 }, (_, grade) => String(grade)));
        });

        it("opens on the difficulty most players stopped at when signed out", () => {
            mount(roguelikeFixture());
            expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Difficulty 10");
            expect(pressed()).toEqual(["10"]);
            expect(tile("Highest clear here")).toContain("1,147");
            expect(tile("This difficulty or higher")).toContain("2,976");
            expect(tile("Higher difficulties")).toContain("1,829");
        });

        it("opens on the viewer's own difficulty when they have one", () => {
            mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] }), { signedIn: true });
            expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Difficulty 15");
            expect(pressed()).toEqual(["15"]);
        });

        it("names a counted viewer's own difficulty, and nobody's when the viewer is not counted", () => {
            const mine = { name: "Difficulty 15: 257 players, your highest clear" };
            const view = mount(roguelikeFixture({ personal: true, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] }), { signedIn: true });
            expect(within(picker()).getByRole("button", mine)).toBeTruthy();
            expect(within(screen.getByRole("region", { name: "Difficulty 15" })).getByText("You")).toBeTruthy();
            view.unmount();
            mount(roguelikeFixture({ personal: true, callerCounted: false, themes: [suiTheme({ caller: { bestGrade: 15, endings: [] } })] }), { signedIn: true });
            expect(within(picker()).queryByRole("button", mine)).toBeNull();
            expect(within(picker()).getByRole("button", { name: "Difficulty 15: 257 players" })).toBeTruthy();
            expect(within(screen.getByRole("region", { name: "Difficulty 15" })).queryByText("You")).toBeNull();
        });

        it("names the ending in the shares of a single-ending view", () => {
            mount(roguelikeFixture(), { ending: "ro5_ending_1" });
            expect(tile("Highest clear here")).toBe("300 50% of players who cleared Brief Respite");
        });

        it("shows the numbers of the difficulty that is pressed", () => {
            mount(roguelikeFixture());
            fireEvent.click(within(picker()).getByRole("button", { name: "Difficulty 18: 320 players" }));
            expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Difficulty 18");
            expect(pressed()).toEqual(["18"]);
            expect(tile("Highest clear here")).toContain("320");
            expect(tile("This difficulty or higher")).toContain("320");
            expect(tile("Higher difficulties")).toMatch(/^0 /);
        });

        it("drops a pressed difficulty when the ending changes", () => {
            const data = roguelikeFixture();
            const view = mount(data);
            fireEvent.click(within(picker()).getByRole("button", { name: "Difficulty 18: 320 players" }));
            view.rerender(
                <I18nProvider locale="en" available={[{ code: "en", nativeName: "English" }]} messages={MESSAGES}>
                    <RoguelikeBody data={data} theme="" ending="ro5_ending_1" onSelect={() => {}} signedIn={false} />
                </I18nProvider>,
            );
            expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Difficulty 0");
            expect(tile("Highest clear here")).toContain("300");
        });
    });
});
