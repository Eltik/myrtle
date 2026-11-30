import type { LagModel } from "#/types/generated/LagModel";
import type { ReleaseBanner } from "#/types/generated/ReleaseBanner";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import type { Resolution } from "#/types/generated/Resolution";
import { eventIdForBanner } from "./bannerEvents";
import { isPast, type ReleaseHelperT, sortKey } from "./helpers";
import { featuredOf } from "./pulls/plan";
import { bannerModel, isKernelRule, type RateUpKind } from "./pulls/rates";

function zonedParts(seconds: number, timeZone: string | undefined): { y: number; m: number; d: number } {
    const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone }).formatToParts(new Date(seconds * 1000));
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
    return { y: get("year"), m: get("month"), d: get("day") };
}

export function formatReleaseDay(seconds: number, locale: string | undefined, timeZone: string | undefined): string {
    return new Date(seconds * 1000).toLocaleDateString(locale ?? "en-US", { month: "short", day: "numeric", timeZone });
}

export function formatReleaseDate(seconds: number, locale: string | undefined, timeZone: string | undefined): string {
    return new Date(seconds * 1000).toLocaleDateString(locale ?? "en-US", { month: "short", day: "numeric", year: "numeric", timeZone });
}

export function formatReleaseRange(start: number, end: number | null | undefined, locale: string | undefined, t: ReleaseHelperT, timeZone: string | undefined): string {
    if (!end || end <= start) return formatReleaseDate(start, locale, timeZone);
    const sameYear = zonedParts(start, timeZone).y === zonedParts(end, timeZone).y;
    return t("release.dateRange", { start: sameYear ? formatReleaseDay(start, locale, timeZone) : formatReleaseDate(start, locale, timeZone), end: formatReleaseDate(end, locale, timeZone) });
}

export function releaseDaysFrom(seconds: number, today: Date, timeZone: string | undefined): number {
    const a = zonedParts(seconds, timeZone);
    const b = zonedParts(Math.floor(today.getTime() / 1000), timeZone);
    return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000);
}

/** Whole days a run lasts: EN's own window when it has both ends, else the CN window. */
export function runDays(resolution: Resolution, cnStart: number, cnEnd: number): number | null {
    const en = (resolution.status === "confirmed" || resolution.status === "override") && resolution.enEnd ? resolution.enEnd - resolution.enStart : 0;
    const secs = en > 0 ? en : cnEnd - cnStart;
    const days = Math.round(secs / 86_400);
    return days > 0 ? days : null;
}

export type ShareSource = "declared" | "model";

export interface IShareBadge {
    share: number;
    source: ShareSource;
}

export interface IUpcomingBanner {
    banner: ReleaseBanner;
    at: number;
    six: string[];
    five: string[];
    tiles: string[];
    tileRarity: 5 | 6;
    share: IShareBadge | null;
    rateUp: RateUpKind;
    ownDate: boolean;
    past: boolean;
}

export interface IUpcomingEventRow {
    kind: "event";
    key: string;
    at: number;
    event: ReleaseEvent;
    op: number;
    banners: IUpcomingBanner[];
    past: boolean;
}

export interface IUpcomingBannerRow {
    kind: "banner";
    key: string;
    at: number;
    entry: IUpcomingBanner;
    past: boolean;
}

export interface IUpcomingGroupRow {
    kind: "group";
    key: string;
    at: number;
    ruleType: string;
    entries: IUpcomingBanner[];
    past: boolean;
}

export type UpcomingRow = IUpcomingEventRow | IUpcomingBannerRow | IUpcomingGroupRow;

export interface IUpcomingInput {
    events: readonly ReleaseEvent[];
    banners: readonly ReleaseBanner[];
    model: LagModel | null | undefined;
    today: Date;
    showPast: boolean;
    stageOnly: boolean;
}

export interface IUpcoming {
    rows: UpcomingRow[];
    scheduled: UpcomingRow[];
    shownEvents: number;
    shownBanners: number;
}

const RULE_RANK = ["LIMITED", "LINKAGE", "SINGLE", "DOUBLE", "SPECIAL", "FESCLASSIC", "CLASSIC_DOUBLE", "CLASSIC", "CLASSIC_ATTAIN", "ATTAIN", "NORMAL", "BACKFLOW"];

const RULE_TONES: Record<string, string> = {
    LIMITED: "var(--color-orange-500)",
    LINKAGE: "var(--color-pink-500)",
    SINGLE: "var(--color-violet-500)",
    DOUBLE: "var(--color-indigo-500)",
    SPECIAL: "var(--color-teal-500)",
    FESCLASSIC: "var(--color-amber-500)",
    CLASSIC: "var(--color-sky-500)",
    CLASSIC_DOUBLE: "var(--color-sky-500)",
    CLASSIC_ATTAIN: "var(--color-cyan-500)",
    ATTAIN: "var(--color-cyan-500)",
    NORMAL: "var(--color-emerald-500)",
    BACKFLOW: "var(--color-lime-500)",
};

export function ruleTone(ruleType: string): string {
    return RULE_TONES[ruleType] ?? "var(--color-slate-500)";
}

function ruleRank(ruleType: string): number {
    const i = RULE_RANK.indexOf(ruleType);
    return i === -1 ? RULE_RANK.length : i;
}

export function opReward(event: Pick<ReleaseEvent, "opStages">): number {
    return event.opStages.reduce((sum, s) => sum + (Number.isFinite(s.op) && s.op > 0 ? s.op : 0), 0);
}

export function shareBadge(banner: Pick<ReleaseBanner, "ruleType" | "cnPoolId" | "declaredShareEach" | "linkageLoopAt">, featuredCount: number): IShareBadge | null {
    if (featuredCount <= 0) return null;
    const m = bannerModel({ ruleType: banner.ruleType, featuredCount, poolId: banner.cnPoolId, declaredShareEach: banner.declaredShareEach, linkageLoopAt: banner.linkageLoopAt });
    if (m.rateUp !== "featured" || !Number.isFinite(m.shareEach) || m.shareEach <= 0) return null;
    return { share: m.shareEach, source: m.inferred ? "model" : "declared" };
}

function cnDay(seconds: number): number {
    return Math.floor((seconds + 8 * 3600) / 86_400);
}

function undated(r: Resolution): boolean {
    return r.status === "unmodelled" || r.status === "independent" || r.status === "unlisted";
}

export function bannerOwnDate(banner: Pick<ReleaseBanner, "returning" | "resolution">, bannerAt: number, event: Pick<ReleaseEvent, "resolution">, eventAt: number): boolean {
    if (banner.returning) return true;
    if (undated(banner.resolution) || undated(event.resolution)) return banner.resolution.status !== event.resolution.status;
    return cnDay(bannerAt) !== cnDay(eventAt);
}

export function tileRule(six: readonly string[], five: readonly string[]): { tiles: string[]; tileRarity: 5 | 6 } {
    return six.length > 0 ? { tiles: [...six], tileRarity: 6 } : { tiles: [...five], tileRarity: 5 };
}

function enScheduled(item: IUpcomingBanner): boolean {
    return !item.banner.returning && item.banner.resolution.status === "independent";
}

export function foldScheduled(rows: readonly UpcomingRow[]): { main: UpcomingRow[]; scheduled: UpcomingRow[] } {
    const main: UpcomingRow[] = [];
    const byType = new Map<string, IUpcomingBannerRow[]>();
    for (const row of rows) {
        if (row.kind === "banner" && enScheduled(row.entry)) {
            const list = byType.get(row.entry.banner.ruleType);
            if (list) list.push(row);
            else byType.set(row.entry.banner.ruleType, [row]);
        } else main.push(row);
    }
    const scheduled: UpcomingRow[] = [];
    for (const [ruleType, list] of [...byType.entries()].sort(([a], [b]) => ruleRank(a) - ruleRank(b) || a.localeCompare(b))) {
        const [head] = list;
        if (!head) continue;
        if (list.length === 1) scheduled.push(head);
        else scheduled.push({ kind: "group", key: `group:${ruleType}`, at: head.at, ruleType, entries: list.map((r) => r.entry), past: list.every((r) => r.past) });
    }
    return { main, scheduled };
}

function entry(banner: ReleaseBanner, model: LagModel | null | undefined, today: Date): IUpcomingBanner {
    const at = sortKey(banner.resolution, banner.cnOpen, model);
    const six = featuredOf(banner);
    const five = banner.featured5.filter((id) => !six.includes(id));
    const rateUp = bannerModel({ ruleType: banner.ruleType, featuredCount: Math.max(1, six.length) }).rateUp;
    const { tiles, tileRarity } = tileRule(six, five);
    return { banner, at, six, five, tiles, tileRarity, share: shareBadge(banner, six.length), rateUp, ownDate: false, past: isPast(at, today) };
}

export function compareBanners(a: IUpcomingBanner, b: IUpcomingBanner): number {
    return a.at - b.at || ruleRank(a.banner.ruleType) - ruleRank(b.banner.ruleType) || a.banner.cnOpen - b.banner.cnOpen || a.banner.cnPoolId.localeCompare(b.banner.cnPoolId);
}

function rowCnStart(row: UpcomingRow): number {
    if (row.kind === "event") return row.event.cnStart;
    if (row.kind === "banner") return row.entry.banner.cnOpen;
    return row.entries[0]?.banner.cnOpen ?? 0;
}

function compareRows(a: UpcomingRow, b: UpcomingRow): number {
    if (a.at !== b.at) return a.at - b.at;
    if (a.kind !== b.kind) return a.kind === "event" ? -1 : 1;
    const aCn = rowCnStart(a);
    const bCn = rowCnStart(b);
    return aCn - bCn || a.key.localeCompare(b.key);
}

export function buildUpcoming({ events, banners, model, today, showPast, stageOnly }: IUpcomingInput): IUpcoming {
    const shown = new Map<string, ReleaseEvent>();
    for (const e of events) if (!stageOnly || e.hasStage) shown.set(e.cnId, e);

    const hosted = new Map<string, IUpcomingBanner[]>();
    const loose: IUpcomingBanner[] = [];
    for (const b of banners) {
        const item = entry(b, model, today);
        if (item.past && !showPast) continue;
        const host = b.enOnly || isKernelRule(b.ruleType) ? null : eventIdForBanner(b, events);
        if (host && shown.has(host)) {
            const list = hosted.get(host);
            if (list) list.push(item);
            else hosted.set(host, [item]);
        } else loose.push(item);
    }

    const rows: UpcomingRow[] = [];
    let shownBanners = loose.length;
    for (const e of shown.values()) {
        const at = sortKey(e.resolution, e.cnStart, model);
        const past = isPast(at, today);
        const list = hosted.get(e.cnId) ?? [];
        if (past && !showPast && list.length === 0) continue;
        list.sort(compareBanners);
        for (const item of list) item.ownDate = bannerOwnDate(item.banner, item.at, e, at);
        shownBanners += list.length;
        rows.push({ kind: "event", key: `event:${e.cnId}`, at, event: e, op: opReward(e), banners: list, past });
    }
    for (const item of loose) rows.push({ kind: "banner", key: `banner:${item.banner.cnPoolId}`, at: item.at, entry: { ...item, ownDate: true }, past: item.past });
    rows.sort(compareRows);
    const shownEvents = rows.length - loose.length;
    const { main, scheduled } = foldScheduled(rows);
    return { rows: main, scheduled, shownEvents, shownBanners };
}
