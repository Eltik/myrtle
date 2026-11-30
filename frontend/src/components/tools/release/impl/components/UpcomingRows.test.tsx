import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "#/components/ui/tooltip";
import { I18nProvider } from "#/lib/i18n/context";
import type { ReleaseBanner } from "#/types/generated/ReleaseBanner";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import { messages as helperMessages } from "../helpers.messages";
import { messages as labelMessages } from "../labels.messages";
import { messages as badgeMessages } from "./ResolutionBadge.messages";
import { messages as sharedMessages } from "./shared.messages";
import { messages as dateMessages } from "./UpcomingDate.messages";
import { messages as detailMessages } from "./UpcomingDetails.messages";
import { messages as faceMessages } from "./UpcomingFaces.messages";
import type { IUpcomingContext } from "./UpcomingRows";
import { messages as rowMessages } from "./UpcomingRows.messages";

vi.mock("#/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false, logout: () => {} }) }));
vi.mock("#/lib/api/release", () => ({}));
vi.mock("#/lib/api/operators", () => ({}));

const { buildUpcoming } = await import("../upcoming");
const { UpcomingBannerRow, UpcomingEventRow } = await import("./UpcomingRows");

const MESSAGES = Object.fromEntries(Object.entries({ ...helperMessages, ...labelMessages, ...badgeMessages, ...sharedMessages, ...dateMessages, ...detailMessages, ...faceMessages, ...rowMessages }).map(([key, m]) => [`tools.${key}`, m.text]));

const DAY = 86_400;
const TODAY = new Date(2026, 10, 29, 12);
const NOW = Math.floor(TODAY.getTime() / 1000);

const EVENT = {
    cnId: "act50side",
    nameCn: "测试活动",
    nameEn: "Test Event",
    activityType: "TYPE_ACT50SIDE",
    hasStage: true,
    cnStart: NOW - 170 * DAY,
    cnEnd: NOW - 156 * DAY,
    opStages: [
        { stageId: "s1", code: "TE-1", op: 1, challenge: false },
        { stageId: "s2", code: "TE-EX-1", op: 2, challenge: true },
    ],
    farmStages: [],
    missionTokens: 0,
    shop: null,
    nameEnAuto: null,
    imagePath: null,
    resolution: { status: "estimated", enStart: NOW + 10 * DAY, lo: NOW + 7 * DAY, hi: NOW + 13 * DAY },
} as ReleaseEvent;

function banner(over: Partial<ReleaseBanner>): ReleaseBanner {
    return {
        cnPoolId: "LIMITED_50_0_1",
        ruleType: "LIMITED",
        nameCn: "限定寻访",
        cnOpen: EVENT.cnStart,
        cnEnd: EVENT.cnStart + 14 * DAY,
        returning: false,
        featured6: ["char_9001_a", "char_9002_b"],
        featured5: ["char_9003_c"],
        debutChars: ["char_9001_a"],
        anchorActivity: "act50side",
        alignment: { method: "anchor" },
        enFeatured6: [],
        overrideFeatured: [],
        nameEnAuto: null,
        imagePath: null,
        resolution: EVENT.resolution,
        declaredShareEach: null,
        linkageLoopAt: null,
        ...over,
    } as ReleaseBanner;
}

const CTX: IUpcomingContext = { today: TODAY, lookup: new Map(), charNames: { char_9001_a: { text: "Alpha", source: "memory" } }, eventNames: new Map([[EVENT.cnId, EVENT]]), editor: null };

function mount(node: React.ReactNode) {
    return render(
        <I18nProvider locale="en" available={[{ code: "en", nativeName: "English" }]} messages={MESSAGES}>
            <TooltipProvider delay={0}>{node}</TooltipProvider>
        </I18nProvider>,
    );
}

afterEach(cleanup);

describe("UpcomingEventRow", () => {
    it("shows the event, its reward and its banner's faces with the share badge", () => {
        const { rows } = buildUpcoming({ events: [EVENT], banners: [banner({})], model: null, today: TODAY, showPast: false, stageOnly: true });
        const row = rows[0];
        if (row?.kind !== "event") throw new Error("expected an event row");
        mount(<UpcomingEventRow row={row} ctx={CTX} />);
        expect(screen.getByText("Test Event")).toBeTruthy();
        expect(screen.getByText("Reward: 3")).toBeTruthy();
        expect(screen.getAllByText("35%")).toHaveLength(2);
        expect(screen.getByText("Limited")).toBeTruthy();
        expect(screen.getByText("New")).toBeTruthy();
        expect(screen.getByRole("list", { name: /rate-up operators/ }).querySelectorAll("li")).toHaveLength(2);
    });

    it("mounts the details only once opened, keeps the row's date, and does not repeat the tiles", () => {
        const { rows } = buildUpcoming({ events: [EVENT], banners: [banner({ enFeatured6: ["char_9001_a", "char_9002_b"] })], model: null, today: TODAY, showPast: false, stageOnly: true });
        const row = rows[0];
        if (row?.kind !== "event") throw new Error("expected an event row");
        const { container } = mount(<UpcomingEventRow row={row} ctx={CTX} />);
        const date = container.querySelector("article button[aria-label^='Estimated']")?.textContent;
        expect(date).toMatch(/^est\. /);
        expect(screen.queryByText("TE-EX-1 CM: 2")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Show details for Test Event" }));
        expect(screen.getByText("TE-EX-1 CM: 2")).toBeTruthy();
        expect(screen.getByText("TE-1: 1")).toBeTruthy();
        expect(screen.getByText("5-star rate-ups")).toBeTruthy();
        expect(container.querySelector("article button[aria-label^='Estimated']")?.textContent).toBe(date);
        expect(screen.queryByText("Rate-ups")).toBeNull();
        expect(screen.queryByText("EN rate-ups")).toBeNull();
        expect(screen.getByRole("button", { name: "Hide details for Test Event" }).getAttribute("aria-expanded")).toBe("true");
    });

    it("lists a roster in the details only where it differs from the tiles", () => {
        const { rows } = buildUpcoming({ events: [EVENT], banners: [banner({ enFeatured6: ["char_9004_d"] })], model: null, today: TODAY, showPast: false, stageOnly: true });
        const row = rows[0];
        if (row?.kind !== "event") throw new Error("expected an event row");
        mount(<UpcomingEventRow row={row} ctx={CTX} />);
        fireEvent.click(screen.getByRole("button", { name: "Show details for Test Event" }));
        expect(screen.getByText("Rate-ups")).toBeTruthy();
        expect(screen.queryByText("EN rate-ups")).toBeNull();
    });

    it("drops a portrait that fails to load instead of showing a broken image", () => {
        const { rows } = buildUpcoming({ events: [EVENT], banners: [banner({})], model: null, today: TODAY, showPast: false, stageOnly: true });
        const row = rows[0];
        if (row?.kind !== "event") throw new Error("expected an event row");
        const { container } = mount(<UpcomingEventRow row={row} ctx={CTX} />);
        const faces = container.querySelectorAll("ul[aria-label] img");
        expect(faces.length).toBe(2);
        for (const img of faces) fireEvent.error(img);
        expect(container.querySelectorAll("ul[aria-label] img")).toHaveLength(0);
        for (const img of container.querySelectorAll("img")) fireEvent.error(img);
        expect(container.querySelectorAll("img")).toHaveLength(0);
    });
});

describe("UpcomingBannerRow", () => {
    it("renders a hostless banner as its own row with no share badge where no number exists", () => {
        const { rows } = buildUpcoming({ events: [], banners: [banner({ ruleType: "ATTAIN", featured6: [], featured5: [], debutChars: [], anchorActivity: null })], model: null, today: TODAY, showPast: false, stageOnly: true });
        const row = rows[0];
        if (row?.kind !== "banner") throw new Error("expected a banner row");
        mount(<UpcomingBannerRow row={row} ctx={CTX} />);
        expect(screen.getByText("No rate-up")).toBeTruthy();
        expect(screen.queryByText(/%$/)).toBeNull();
    });
});
