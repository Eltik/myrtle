import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import type { CrisisDistribution } from "#/types/generated/CrisisDistribution";
import { ccv2Season, crisisFixture, emptyTrimmedSeason, runeSeason } from "../../distribution.fixtures";
import { messages as shareMessages } from "../../share.messages";
import { CrisisBody } from "./CrisisView";
import { messages } from "./CrisisView.messages";
import { messages as frameMessages } from "./DistributionFrame.messages";
import { messages as tableMessages } from "./PopulationTable.messages";

const MESSAGES = Object.fromEntries([messages, frameMessages, tableMessages, shareMessages].flatMap((m) => Object.entries(m).map(([key, v]) => [`user.${key}`, v.text])));

function mount(data: CrisisDistribution, season = "", signedIn = false) {
    return render(
        <I18nProvider locale="en" available={[{ code: "en", nativeName: "English" }]} messages={MESSAGES}>
            <CrisisBody data={data} season={season} onSeason={() => {}} signedIn={signedIn} />
        </I18nProvider>,
    );
}

function rowsOf(table: HTMLElement): string[] {
    return within(table)
        .getAllByRole("row")
        .slice(1)
        .map((r) =>
            Array.from(r.children)
                .map((c) => c.textContent ?? "")
                .join(" ")
                .replace(/\s+/g, " ")
                .trim(),
        );
}

afterEach(cleanup);

describe("CrisisBody", () => {
    it("opens on the newest battleplan season with the real season 4 bands, as thresholds reached", () => {
        mount(crisisFixture());
        expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Battleplan Arclight Engraved Medal Set");
        expect(screen.getByText("Contingency Contract Battleplan · 4,787 participants")).toBeTruthy();
        const table = screen.getByRole("table", { name: "Battleplan Arclight Engraved Medal Set: participants by highest medal reached" });
        expect(within(table).getByRole("columnheader", { name: "Reached at least" })).toBeTruthy();
        const rows = rowsOf(table);
        expect(rows[0]).toMatch(/^620\+Trimmed.*3,465 72%/);
        expect(rows[1]).toMatch(/^600\+.*92 1\.9%/);
        expect(rows[2]).toMatch(/^300\+.*112 2\.3%/);
        expect(rows[3]).toMatch(/^Below 300 1,118 23%$/);
        expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    });

    it("numbers HCM's four stages instead of printing stage ids, and falls back to the family name", () => {
        mount(crisisFixture(), "1recalrune");
        expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Holographic Combat Matrix #1");
        expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Stage 1", "Stage 2", "Stage 3", "Stage 4"]);
        expect(screen.queryByText(/recalrune_01/)).toBeNull();
        expect(screen.getAllByRole("table")).toHaveLength(4);
    });

    it("words original Contingency Contract bands as risk", () => {
        mount(crisisFixture(), "12rune");
        const rows = rowsOf(screen.getByRole("table"));
        expect(rows[0]).toMatch(/^Risk 18\+/);
        expect(rows[1]).toMatch(/^Below risk 18/);
    });

    it("marks the viewer's band and counts the participants above it", () => {
        const season = ccv2Season();
        season.ladders[0].callerRung = 2;
        mount(crisisFixture({ seasons: [season], personal: true }), "", true);
        const mine = screen.getAllByRole("row").find((r) => r.getAttribute("aria-current") === "true");
        expect(mine?.textContent).toMatch(/^600\+You/);
        expect(screen.getByText("You reached 600+. 3,465 of 4,787 participants reached a higher medal.")).toBeTruthy();
    });

    it("does not call 600+ the top medal when an empty trimmed band sits above it", () => {
        mount(crisisFixture({ seasons: [emptyTrimmedSeason(2)], personal: true }), "", true);
        expect(screen.getByText("You reached 600+. 0 of 38 participants reached a higher medal.")).toBeTruthy();
        expect(screen.queryByText(/the top medal of this ladder/)).toBeNull();
    });

    it("calls the highest rung the top medal even when nobody else holds it", () => {
        mount(crisisFixture({ seasons: [emptyTrimmedSeason(3)], personal: true }), "", true);
        expect(screen.getByText("You reached 620+, the top medal of this ladder. 0 of 38 participants hold it.")).toBeTruthy();
    });

    it("names the top medal instead of saying nobody is above it", () => {
        const season = ccv2Season();
        season.ladders[0].callerRung = 3;
        mount(crisisFixture({ seasons: [season], personal: true }), "", true);
        expect(screen.getByText("You reached 620+, the top medal of this ladder. 3,465 of 4,787 participants hold it.")).toBeTruthy();
    });

    it("says so when the viewer holds nothing from the season", () => {
        mount(crisisFixture({ personal: true }), "", true);
        expect(screen.getByText("You have no medal from this season on record, so you are not counted among its participants.")).toBeTruthy();
    });

    it("tells a viewer below the first threshold how many reached it", () => {
        const season = ccv2Season();
        season.ladders[0].callerRung = 0;
        mount(crisisFixture({ seasons: [season], personal: true }), "", true);
        expect(screen.getByText("You took part in this season but stayed below 300 here. 3,669 of 4,787 participants reached it.")).toBeTruthy();
    });

    it("opens an original season whose key holds no number, labelled by name", () => {
        mount(crisisFixture(), "10d0");
        expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Operation Pyrite Engraved Medal Set");
        expect(screen.getByText("Contingency Contract · 10 participants")).toBeTruthy();
    });

    it("names the risk threshold for a viewer below it in an original season", () => {
        const fixture = crisisFixture({ personal: true });
        const season = fixture.seasons.find((x) => x.season === "12rune");
        if (!season) throw new Error("no rune 12");
        season.ladders[0].callerRung = 0;
        mount(fixture, "12rune", true);
        expect(screen.getByText("You took part in this season but stayed below risk 18 here. 6 of 10 participants reached it.")).toBeTruthy();
    });

    it("words a risk band in lower case mid-sentence, leaving the table labels as they are", () => {
        const season = runeSeason(12);
        season.ladders[0] = {
            stage: "camp_r_12",
            bands: [
                { rung: 0, threshold: null, medalId: null, medalName: null, trimmed: false, users: 2 },
                { rung: 1, threshold: 8, medalId: "r8", medalName: null, trimmed: false, users: 3 },
                { rung: 2, threshold: 18, medalId: "r18", medalName: null, trimmed: false, users: 5 },
            ],
            callerRung: 1,
        };
        mount(crisisFixture({ seasons: [season], personal: true }), "", true);
        expect(screen.getByText("You reached risk 8+. 5 of 10 participants reached a higher medal.")).toBeTruthy();
        expect(screen.queryByText(/You reached Risk/)).toBeNull();
        for (const label of ["Risk 18+", "Risk 8+", "Below risk 8"]) expect(within(screen.getByRole("table")).getByText(label)).toBeTruthy();
        cleanup();
        mount(crisisFixture({ seasons: [season], personal: true, callerCounted: false }), "", true);
        expect(screen.getByText("You reached risk 8+. 5 of the 10 counted participants reached a higher medal.")).toBeTruthy();
        cleanup();
        season.ladders[0].callerRung = 2;
        mount(crisisFixture({ seasons: [season], personal: true }), "", true);
        expect(screen.getByText("You reached risk 18+, the top medal of this ladder. 5 of 10 participants hold it.")).toBeTruthy();
    });

    it("keeps the trimmed badge in one piece", () => {
        mount(crisisFixture());
        expect(screen.getByText("Trimmed").className).toContain("whitespace-nowrap");
    });

    it("prints medal names and the at-or-above share at every width", () => {
        mount(crisisFixture());
        const name = screen.getByText("Arclight: Peerless");
        expect(name.className).not.toMatch(/(^|\s)hidden(\s|$)/);
        expect(screen.getAllByText("72% at or above")[0].className).toContain("sm:hidden");
    });

    it("omits the at-or-above figure at every width in HCM's compact ladders", () => {
        mount(crisisFixture(), "1recalrune");
        expect(screen.queryByRole("columnheader", { name: "At or above" })).toBeNull();
        expect(screen.queryByText(/at or above/)).toBeNull();
    });

    describe("a signed-in viewer who is not counted", () => {
        const notCounted = messages["leaderboard.crisis.you.notCounted"].text;
        const marked = () => screen.getAllByRole("row").filter((r) => r.getAttribute("aria-current") === "true");

        it("is never marked on a populated band nor counted among its participants", () => {
            const season = ccv2Season();
            season.ladders[0].callerRung = 2;
            mount(crisisFixture({ seasons: [season], personal: true, callerCounted: false }), "", true);
            expect(marked()).toHaveLength(0);
            expect(screen.queryByText("You")).toBeNull();
            expect(screen.getByText("You reached 600+. 3,465 of the 4,787 counted participants reached a higher medal.")).toBeTruthy();
            expect(screen.getByText(notCounted)).toBeTruthy();
            expect(screen.queryByText("You reached 600+. 3,465 of 4,787 participants reached a higher medal.")).toBeNull();
        });

        it("on an empty top band says how many counted participants hold it, not that they are one", () => {
            mount(crisisFixture({ seasons: [emptyTrimmedSeason(3)], personal: true, callerCounted: false }), "", true);
            expect(marked()).toHaveLength(0);
            expect(screen.getByText("You reached 620+, the top medal of this ladder. 0 of the 38 counted participants hold it.")).toBeTruthy();
        });

        it("below the first threshold, and with no medal at all", () => {
            const season = ccv2Season();
            season.ladders[0].callerRung = 0;
            mount(crisisFixture({ seasons: [season], personal: true, callerCounted: false }), "", true);
            expect(screen.getByText("You took part in this season but stayed below 300 here. 3,669 of the 4,787 counted participants reached it.")).toBeTruthy();
            cleanup();
            mount(crisisFixture({ seasons: [ccv2Season()], personal: true, callerCounted: false }), "", true);
            expect(screen.getByText("You have no medal from this season on record.")).toBeTruthy();
            expect(screen.getByText(notCounted)).toBeTruthy();
            expect(screen.queryByText(/not counted among its participants/)).toBeNull();
        });

        it("leaves a counted viewer unchanged", () => {
            const season = ccv2Season();
            season.ladders[0].callerRung = 2;
            mount(crisisFixture({ seasons: [season], personal: true }), "", true);
            expect(marked()).toHaveLength(1);
            expect(screen.queryByText(notCounted)).toBeNull();
        });
    });

    it("shows the sign-in note only when the response is not personal", () => {
        const note = frameMessages["leaderboard.population.signedOut"].text;
        mount(crisisFixture({ personal: false }));
        expect(screen.getByText(note)).toBeTruthy();
        cleanup();
        const season = ccv2Season();
        season.ladders[0].callerRung = 2;
        mount(crisisFixture({ seasons: [season], personal: true }));
        expect(screen.queryByText(note)).toBeNull();
        expect(screen.getAllByRole("row").some((r) => r.getAttribute("aria-current") === "true")).toBe(true);
        cleanup();
        mount(crisisFixture({ personal: true }));
        expect(screen.queryByText(note)).toBeNull();
    });

    it("shows the pending state before the first daily run", () => {
        mount({ seasons: [], computedAt: null, personal: false, callerCounted: null });
        expect(screen.getByText("No numbers yet")).toBeTruthy();
    });
});
