import { ChevronDown } from "lucide-react";
import * as React from "react";
import { Button } from "#/components/ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { AutoName } from "#/types/generated/AutoName";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";
import type { ReleaseOverride } from "#/types/generated/ReleaseOverride";
import { useAutoTranslate } from "../autoTranslate";
import { resolvedEnStart } from "../helpers";
import { useReleaseTagLabel } from "../labels";
import { overrideKey } from "../overrides";
import { type IUpcomingBanner, type IUpcomingBannerRow, type IUpcomingEventRow, type IUpcomingGroupRow, ruleTone } from "../upcoming";
import { OverrideButton } from "./overrides/OverrideButton";
import type { IOverrideTarget } from "./overrides/OverrideSheet";
import { type IResolvedName, type OperatorLookup, resolveName, Tag, useArt } from "./shared";
import { UpcomingDate } from "./UpcomingDate";
import { BannerDetails, EventDetails, OpIcon } from "./UpcomingDetails";
import { UpcomingFaces } from "./UpcomingFaces";
import type { messages } from "./UpcomingRows.messages";

type RowsT = TypedT<typeof messages>;

export interface IUpcomingEditor {
    overrides: Map<string, ReleaseOverride>;
    open: (target: IOverrideTarget) => void;
}

export interface IUpcomingContext {
    today: Date;
    lookup: OperatorLookup;
    charNames: { [key in string]?: AutoName };
    eventNames: Map<string, ReleaseEvent>;
    editor: IUpcomingEditor | null;
}

const ROW = "relative isolate overflow-hidden rounded-lg border border-border bg-card shadow-xs [contain-intrinsic-size:auto_92px] [content-visibility:auto]";
const BODY = "flex flex-col gap-1.5 p-1.5 sm:flex-row sm:items-start sm:gap-3";
const LEAD = "relative h-16 w-full shrink-0 overflow-hidden rounded-md bg-muted sm:h-[70px] sm:w-[180px]";
const LINE = "grid sm:min-h-[70px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[140px_minmax(0,1fr)_auto]";
const NEXT_LINE = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 border-border/40 border-t sm:grid-cols-[140px_minmax(0,1fr)_auto]";
const MIDDLE = "col-start-1 row-start-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 sm:flex-col sm:flex-nowrap sm:justify-center sm:text-center";
const TILES = "col-span-2 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1";
const ACTIONS = "col-start-2 row-start-1 flex items-center justify-end sm:col-start-3";
const PANEL = "flex flex-col gap-3 border-border/60 border-t bg-muted/30 px-3 py-2.5 sm:px-4";

function ExpandButton({ open, name, controls, onToggle }: { open: boolean; name: string; controls: string; onToggle: () => void }): React.ReactElement {
    const t: RowsT = useT("tools");
    return (
        <Button type="button" variant="ghost" size="icon-sm" aria-expanded={open} aria-controls={open ? controls : undefined} aria-label={open ? t("release.upcoming.details.close", { name }) : t("release.upcoming.details.open", { name })} onClick={onToggle} className="shrink-0 text-muted-foreground">
            <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden />
        </Button>
    );
}

function useExpander(): { open: boolean; id: string; toggle: () => void } {
    const [open, setOpen] = React.useState(false);
    const id = React.useId();
    const toggle = React.useCallback(() => setOpen((v) => !v), []);
    return { open, id, toggle };
}

function Pencil({ editor, target }: { editor: IUpcomingEditor | null; target: IOverrideTarget }): React.ReactElement | null {
    if (!editor) return null;
    return <OverrideButton name={target.name ?? target.cnId} exists={editor.overrides.has(overrideKey(target.kind, target.cnId))} onClick={() => editor.open(target)} />;
}

function Reward({ count }: { count: number }): React.ReactElement {
    const t: RowsT = useT("tools");
    const f = useFormatters();
    const title = t("release.upcoming.reward.title", { count: f.number(count) });
    return (
        <Tooltip>
            <TooltipTrigger render={<button type="button" aria-label={title} className="absolute right-1 bottom-1 inline-flex cursor-help items-center gap-1 rounded-sm bg-black/70 px-1.5 py-px font-sans font-semibold text-[11px] text-white tabular-nums" />}>
                {t("release.upcoming.reward", { count: f.number(count) })}
                <OpIcon className="size-3.5" />
            </TooltipTrigger>
            <TooltipPopup>{title}</TooltipPopup>
        </Tooltip>
    );
}

function Backdrop({ src }: { src: string | null }): React.ReactElement | null {
    const [failed, setFailed] = React.useState(false);
    if (!src || failed) return null;
    return <img src={src} alt="" aria-hidden loading="lazy" decoding="async" onError={() => setFailed(true)} className="pointer-events-none absolute inset-0 -z-10 size-full scale-110 object-cover opacity-20 blur-2xl dark:opacity-30" />;
}

function ArtLead({ src, onError, name, tone, muted, children }: { src: string | null; onError?: () => void; name: IResolvedName | string; tone?: string; muted?: boolean; children?: React.ReactNode }): React.ReactElement {
    const resolved = typeof name === "string" ? { text: name, original: null, untranslated: false } : name;
    return (
        <div className={LEAD}>
            {src ? (
                <img src={src} alt="" loading="lazy" decoding="async" onError={onError} className="absolute inset-0 size-full object-cover" />
            ) : (
                <div aria-hidden className="absolute inset-0" style={{ background: `linear-gradient(135deg, color-mix(in oklch, ${tone ?? "var(--primary)"} 30%, transparent), transparent 70%)` }} />
            )}
            <div className={cn("absolute inset-x-0 top-0 px-1.5 pt-1 pb-2", src && "bg-gradient-to-b from-black/75 to-transparent")}>
                <span
                    className={cn("line-clamp-2 font-sans font-semibold text-[11.5px] leading-[1.2] [overflow-wrap:anywhere]", src ? "text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.9)]" : muted ? "text-muted-foreground" : "text-foreground")}
                    title={resolved.original ?? undefined}
                    lang={resolved.untranslated ? "zh-CN" : undefined}
                    translate={resolved.untranslated ? "yes" : undefined}
                >
                    {resolved.text}
                </span>
            </div>
            {children}
        </div>
    );
}

function BannerTag({ ruleType }: { ruleType: string }): React.ReactElement {
    const tagLabel = useReleaseTagLabel();
    return <Tag tone={ruleTone(ruleType)}>{tagLabel(ruleType)}</Tag>;
}

function useBannerName(item: IUpcomingBanner): string {
    const autoOn = useAutoTranslate();
    return resolveName(item.banner.nameCn, null, item.banner.nameEnAuto, autoOn).text;
}

function bannerTarget(item: IUpcomingBanner, name: string): IOverrideTarget {
    return { mode: "row", kind: "pool", cnId: item.banner.cnPoolId, name, resolution: item.banner.resolution };
}

interface ILineProps {
    first: boolean;
    middle: React.ReactNode;
    tiles?: React.ReactNode;
    actions?: React.ReactNode;
}

function Line({ first, middle, tiles, actions }: ILineProps): React.ReactElement {
    return (
        <div className={first ? LINE : NEXT_LINE}>
            <div className={MIDDLE}>{middle}</div>
            {tiles && <div className={TILES}>{tiles}</div>}
            <div className={ACTIONS}>{actions}</div>
        </div>
    );
}

interface IBannerLineProps {
    item: IUpcomingBanner;
    ctx: IUpcomingContext;
    first: boolean;
    eventDate?: React.ReactNode;
    actions?: React.ReactNode;
}

function BannerLine({ item, ctx, first, eventDate, actions }: IBannerLineProps): React.ReactElement {
    const name = useBannerName(item);
    return (
        <Line
            first={first}
            middle={
                <>
                    <BannerTag ruleType={item.banner.ruleType} />
                    {eventDate}
                    {item.ownDate && <UpcomingDate resolution={item.banner.resolution} today={ctx.today} returning={item.banner.returning} compact />}
                </>
            }
            tiles={<UpcomingFaces entry={item} lookup={ctx.lookup} charNames={ctx.charNames} label={name} />}
            actions={
                <>
                    <Pencil editor={ctx.editor} target={bannerTarget(item, name)} />
                    {actions}
                </>
            }
        />
    );
}

function hasOwnCalendarDate(item: IUpcomingBanner): boolean {
    return item.ownDate && !item.banner.returning && resolvedEnStart(item.banner.resolution) !== null;
}

export function UpcomingEventRow({ row, ctx }: { row: IUpcomingEventRow; ctx: IUpcomingContext }): React.ReactElement {
    const { event } = row;
    const autoOn = useAutoTranslate();
    const tagLabel = useReleaseTagLabel();
    const art = useArt(event.imagePath);
    const x = useExpander();
    const name = resolveName(event.nameCn, event.nameEn, event.nameEnAuto, autoOn);
    const [first, ...rest] = row.banners;
    const merged = first && !hasOwnCalendarDate(first) ? first : null;
    const others = merged ? rest : row.banners;
    const eventDate = <UpcomingDate resolution={event.resolution} today={ctx.today} />;
    const eventActions = (
        <>
            <Pencil editor={ctx.editor} target={{ mode: "row", kind: "activity", cnId: event.cnId, name: name.text, resolution: event.resolution }} />
            <ExpandButton open={x.open} name={name.text} controls={x.id} onToggle={x.toggle} />
        </>
    );
    return (
        <article className={cn(ROW, row.past && "opacity-75")}>
            <Backdrop src={art.src} />
            <div className={BODY}>
                <ArtLead src={art.src} onError={art.onError} name={name} muted={!event.hasStage}>
                    {row.op > 0 && <Reward count={row.op} />}
                </ArtLead>
                <div className="flex min-w-0 flex-1 flex-col">
                    {merged ? (
                        <BannerLine item={merged} ctx={ctx} first eventDate={eventDate} actions={eventActions} />
                    ) : (
                        <Line
                            first
                            middle={
                                <>
                                    <Tag>{tagLabel(event.activityType)}</Tag>
                                    {eventDate}
                                </>
                            }
                            actions={eventActions}
                        />
                    )}
                    {others.map((item) => (
                        <BannerLine key={item.banner.cnPoolId} item={item} ctx={ctx} first={false} />
                    ))}
                </div>
            </div>
            {x.open && (
                <div id={x.id} className={PANEL}>
                    <EventDetails event={event} showType={!!merged} />
                    {row.banners.map((item) => (
                        <BannerDetails key={item.banner.cnPoolId} entry={item} lookup={ctx.lookup} charNames={ctx.charNames} eventNames={ctx.eventNames} />
                    ))}
                </div>
            )}
        </article>
    );
}

export function UpcomingBannerRow({ row, ctx }: { row: IUpcomingBannerRow; ctx: IUpcomingContext }): React.ReactElement {
    const item = row.entry;
    const autoOn = useAutoTranslate();
    const art = useArt(item.banner.imagePath);
    const x = useExpander();
    const name = resolveName(item.banner.nameCn, null, item.banner.nameEnAuto, autoOn);
    return (
        <article className={cn(ROW, row.past && "opacity-75")}>
            <Backdrop src={art.src} />
            <div className={BODY}>
                <ArtLead src={art.src} onError={art.onError} name={name} tone={ruleTone(item.banner.ruleType)} />
                <div className="flex min-w-0 flex-1 flex-col">
                    <BannerLine item={{ ...item, ownDate: true }} ctx={ctx} first actions={<ExpandButton open={x.open} name={name.text} controls={x.id} onToggle={x.toggle} />} />
                </div>
            </div>
            {x.open && (
                <div id={x.id} className={PANEL}>
                    <BannerDetails entry={item} lookup={ctx.lookup} charNames={ctx.charNames} eventNames={ctx.eventNames} />
                </div>
            )}
        </article>
    );
}

export function UpcomingGroupRow({ row, ctx }: { row: IUpcomingGroupRow; ctx: IUpcomingContext }): React.ReactElement {
    const t: RowsT = useT("tools");
    const tagLabel = useReleaseTagLabel();
    const x = useExpander();
    const [head] = row.entries;
    const title = t("release.upcoming.group.title", { type: tagLabel(row.ruleType), count: row.entries.length });
    const tiles = [...new Set(row.entries.flatMap((e) => e.tiles))];
    const merged: IUpcomingBanner | null = head ? { ...head, tiles, share: null, tileRarity: row.entries.some((e) => e.tileRarity === 6) ? 6 : 5 } : null;
    return (
        <article className={cn(ROW, row.past && "opacity-75")}>
            <div className={BODY}>
                <ArtLead src={null} name={title} tone={ruleTone(row.ruleType)} />
                <div className="flex min-w-0 flex-1 flex-col">
                    <Line
                        first
                        middle={
                            <>
                                <BannerTag ruleType={row.ruleType} />
                                {head && <UpcomingDate resolution={head.banner.resolution} today={ctx.today} compact />}
                            </>
                        }
                        tiles={merged && <UpcomingFaces entry={merged} lookup={ctx.lookup} charNames={ctx.charNames} label={title} />}
                        actions={<ExpandButton open={x.open} name={title} controls={x.id} onToggle={x.toggle} />}
                    />
                </div>
            </div>
            {x.open && (
                <div id={x.id} className={PANEL}>
                    {row.entries.map((item) => (
                        <div key={item.banner.cnPoolId} className="flex flex-col gap-1">
                            <BannerLine item={item} ctx={ctx} first={false} />
                            <BannerDetails entry={item} lookup={ctx.lookup} charNames={ctx.charNames} eventNames={ctx.eventNames} />
                        </div>
                    ))}
                </div>
            )}
        </article>
    );
}
