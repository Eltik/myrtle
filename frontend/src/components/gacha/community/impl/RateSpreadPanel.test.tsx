import { cleanup, render, screen } from "@testing-library/react";
import type React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages as routeErrorMessages } from "#/components/ui/route-error.messages";
import { I18nProvider } from "#/lib/i18n/context";
import type { GachaRateDistribution } from "#/types/generated/GachaRateDistribution";
import { messages } from "./RateSpreadPanel.messages";
import { COUNTED, EXCLUDED, EXCLUDED_UNPLACED, EXCLUDED_WITH_RANKS, PLACED, rateFixture, TOP_RANKED, UNPLACED, UNPLACED_WITH_RANKS } from "./rateSpread.fixtures";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ children, className, to }: { children?: React.ReactNode; className?: string; to: string }) => (
        <a href={to} className={className}>
            {children}
        </a>
    ),
}));

const { RateSpreadPanel } = await import("./RateSpreadPanel");

const MESSAGES = {
    ...Object.fromEntries(Object.entries(messages).map(([key, v]) => [`gacha.${key}`, v.text])),
    ...Object.fromEntries(Object.entries(routeErrorMessages).map(([key, v]) => [`common.${key}`, v.text])),
};

function mount(props: { data: GachaRateDistribution | null; isError?: boolean }) {
    return render(
        <I18nProvider locale="en" available={[{ code: "en", nativeName: "English" }]} messages={MESSAGES}>
            <RateSpreadPanel data={props.data} isError={props.isError} onRetry={() => {}} />
        </I18nProvider>,
    );
}

const markedRows = () => screen.getAllByRole("row").filter((r) => r.getAttribute("aria-current") === "true");
const EXCLUDED_LINE = "You are not counted in this spread because of your privacy settings.";
const excludedLines = () => screen.queryAllByText((_, el) => el?.tagName === "SPAN" && el.textContent === EXCLUDED_LINE);

afterEach(cleanup);

describe("RateSpreadPanel", () => {
    it("reads the real spread without hovering: count, lowest, median, highest, every bucket", () => {
        mount({ data: rateFixture() });
        expect(screen.getByText("1,361 players with 300+ pulls")).toBeTruthy();
        for (const v of ["1.29%", "2.78%", "5.04%", "5.92%", "9.24%", "13.67%"]) expect(screen.getByText(v)).toBeTruthy();
        expect(screen.getByRole("img", { name: "6-star rate per player: 1,361 players, lowest 1.29%, median 2.78%, highest 5.04%." })).toBeTruthy();
        const rows = screen.getAllByRole("row").filter((r) => r.querySelector("td"));
        expect(rows).toHaveLength(16 + 17);
        expect(rows[5].textContent).toBe("2.50% to 2.75%262");
        expect(rows[16 + 7].textContent).toBe("9.0% to 9.5%246");
        expect(rows[16 + 10].textContent).toBe("10.5% to 11.0%87");
        expect(rows[16 + 11].textContent).toBe("11.0% to 11.5%36");
    });

    it("states all three caveats in one line each", () => {
        mount({ data: rateFixture() });
        expect(screen.getByText("Only about the last 90 days of pulls are available per sync.")).toBeTruthy();
        expect(screen.getByText("Starter-banner pulls are left out.")).toBeTruthy();
        expect(screen.getByText("Counts players with Show on leaderboards turned on.")).toBeTruthy();
    });

    it("places a counted viewer with an exact rank and top share, and highlights their bar", () => {
        mount({ data: rateFixture(PLACED) });
        expect(screen.getByText("Your rate: 3.06%")).toBeTruthy();
        expect(screen.getByText("Higher than 905 of 1,361 players · Top 33.5%")).toBeTruthy();
        expect(screen.getByText("Higher than 760 of 1,361 players · Top 44.2%")).toBeTruthy();
        expect(markedRows().map((r) => r.querySelector("th")?.textContent)).toEqual(["3.00% to 3.25%You", "9.5% to 10.0%You"]);
        expect(excludedLines()).toHaveLength(0);
    });

    it("prints the single top rate as under the smallest share, never as 0%", () => {
        mount({ data: rateFixture(TOP_RANKED) });
        expect(screen.getByText("Higher than 1,360 of 1,361 players · Top <0.1%")).toBeTruthy();
    });

    it("prints a share just under all as over 99.9%, never 100.0%", () => {
        mount({ data: rateFixture({ ...PLACED, sixStarRank: { below: 1, counted: 50000 } }) });
        expect(screen.getByText("Higher than 1 of 50,000 players · Top >99.9%")).toBeTruthy();
    });

    it("pluralises a population of one", () => {
        mount({ data: rateFixture({ ...PLACED, sixStarRank: { below: 0, counted: 1 } }, 1) });
        expect(screen.getByText("Higher than 0 of 1 player · Top 100.0%")).toBeTruthy();
    });

    it("shows an unplaced viewer's rate with the pull minimum, no rank, no marker", () => {
        mount({ data: rateFixture(UNPLACED) });
        expect(screen.getByText("Your rate: 3.33%")).toBeTruthy();
        expect(screen.getAllByText("From 120 pulls. Placement needs 300 pulls.")).toHaveLength(2);
        expect(screen.queryAllByText(/Higher than|Top /)).toHaveLength(0);
        expect(markedRows()).toHaveLength(0);
    });

    it("shows an excluded viewer's rate without rank or membership, and links to settings", () => {
        mount({ data: rateFixture(EXCLUDED) });
        expect(screen.getByText("Your rate: 3.06%")).toBeTruthy();
        expect(screen.queryAllByText(/Higher than|Top |Placement needs/)).toHaveLength(0);
        expect(excludedLines()).toHaveLength(2);
        expect(screen.getAllByRole("link", { name: "privacy settings" }).map((a) => a.getAttribute("href"))).toEqual(["/settings", "/settings"]);
        expect(markedRows()).toHaveLength(0);
    });

    it("gives a viewer both short of the minimum and excluded both notes", () => {
        mount({ data: rateFixture(EXCLUDED_UNPLACED) });
        expect(screen.getAllByText("From 120 pulls. Placement needs 300 pulls.")).toHaveLength(2);
        expect(excludedLines()).toHaveLength(2);
        expect(markedRows()).toHaveLength(0);
    });

    describe("does not trust the backend to null ranks", () => {
        it("shows no rank to an excluded viewer whose ranks arrived anyway", () => {
            mount({ data: rateFixture(EXCLUDED_WITH_RANKS) });
            expect(screen.queryAllByText(/Higher than/)).toHaveLength(0);
            expect(screen.queryAllByText(/Top /)).toHaveLength(0);
            expect(markedRows()).toHaveLength(0);
        });

        it("shows no rank to a viewer under the pull minimum whose ranks arrived anyway", () => {
            mount({ data: rateFixture(UNPLACED_WITH_RANKS) });
            expect(screen.queryAllByText(/Higher than/)).toHaveLength(0);
            expect(screen.queryAllByText(/Top /)).toHaveLength(0);
            expect(markedRows()).toHaveLength(0);
        });
    });

    it("says there is nothing to show when nobody is counted", () => {
        mount({ data: { ...rateFixture(), countedUsers: 0 } });
        expect(screen.getByText("No player has 300 pulls counted yet, so there is no spread to show.")).toBeTruthy();
    });

    it("fails as a failure, with a retry", () => {
        mount({ data: null, isError: true });
        expect(screen.getByText("Couldn't load the rate spread.")).toBeTruthy();
        expect(screen.getByRole("button")).toBeTruthy();
    });

    it("counts every player in the live buckets", () => {
        const d = rateFixture();
        expect(d.sixStar.buckets.reduce((s, b) => s + b.count, 0)).toBe(COUNTED);
        expect(d.fiveStar.buckets.reduce((s, b) => s + b.count, 0)).toBe(COUNTED);
    });
});
