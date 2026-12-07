import { useQuery } from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, Search, X } from "lucide-react";
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { DetailRow, type ISkinPrice, SkinDetailContent } from "#/components/skins/SkinDetailDialog";
import { Button } from "#/components/ui/button";
import { Combobox, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, ComboboxPopup } from "#/components/ui/combobox";
import { Dialog, DialogContent, DialogTitle } from "#/components/ui/dialog";
import { InputGroup, InputGroupAddon, InputGroupInput } from "#/components/ui/input-group";
import { LoadFailed } from "#/components/ui/load-failed";
import { ScrollArea } from "#/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { type ISkinIndexEntry, skinPopularityQueryOptions } from "#/lib/api/skins";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { searchAndRank } from "#/lib/search/fuzzy";
import { cn, getAvatarById } from "#/lib/utils";
import type { SkinChannel } from "#/types/generated/SkinChannel";
import type { IOperatorIndexEntry } from "#/types/operators";
import type { messages } from "./SkinViewerDialog.messages";

type ViewerT = TypedT<typeof messages>;

/** A key in `SkinViewerDialog.messages.ts`; resolved by whichever part renders it. */
type MessageKey = keyof typeof messages & string;

type OwnershipFilter = "all" | "missing" | "owned";
type SortMode = "brand" | "date" | "popularity";

interface ISkinPopularityInfo {
    /** Fraction in [0, 1] of users that own this skin, or null if unknown. */
    pct: number | null;
    owners: number;
}

interface ISkinViewerDialogProps {
    skins: ISkinIndexEntry[];
    ownedIds: Set<string>;
    /** Authoritative owned count from the user profile. Used for the header display
     *  so it's correct even before the per-skin ownership list finishes loading. */
    profileOwnedCount: number;
    operatorsMap: Map<string, IOperatorIndexEntry>;
    color: string;
}

const FILTER_TABS: { id: OwnershipFilter; labelKey: MessageKey }[] = [
    { id: "all", labelKey: "profile.skins.filter.all" },
    { id: "owned", labelKey: "profile.skins.filter.owned" },
    { id: "missing", labelKey: "profile.skins.filter.missing" },
];

const SORT_TABS: { id: SortMode; labelKey: MessageKey }[] = [
    { id: "brand", labelKey: "profile.skins.sort.brand" },
    { id: "date", labelKey: "profile.skins.sort.date" },
    { id: "popularity", labelKey: "profile.skins.sort.popularity" },
];

const SECTION_STYLE: React.CSSProperties = {
    contentVisibility: "auto",
    containIntrinsicSize: "600px",
};

const CARD_STYLE: React.CSSProperties = { contain: "content" };

const INITIAL_RENDER_CHUNK = 150;
const RENDER_CHUNK_STEP = 150;

const COL_BREAKPOINTS: readonly { minWidth: number; cols: number }[] = [
    { minWidth: 1536, cols: 12 },
    { minWidth: 1280, cols: 10 },
    { minWidth: 1024, cols: 8 },
    { minWidth: 768, cols: 6 },
    { minWidth: 640, cols: 4 },
    { minWidth: 0, cols: 3 },
];

const VIRTUAL_SCROLL_MARGIN = 12;
const VIRTUAL_ROW_ESTIMATE_PX = 160;
const VIRTUAL_ROW_OVERSCAN = 4;

export interface ICardData {
    skin: ISkinIndexEntry;
    op: IOperatorIndexEntry | undefined;
    opName: string;
    skinName: string;
    /** The brand with its iteration folded in: "Witch Feast/V" is "Witch Feast". */
    brand: string;
    searchable: string;
    avatarURL: string;
    price: ISkinPrice;
}

export function SkinViewerDialog(props: ISkinViewerDialogProps) {
    const t: ViewerT = useT("user");
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState<OwnershipFilter>("missing");
    const [sort, setSort] = useState<SortMode>("brand");
    const [brand, setBrand] = useState<string | null>(null);

    return (
        <DialogContent bottomStickOnMobile={false} className="flex h-[95vh] max-h-[95vh] w-[95vw] max-w-[95vw] flex-col overflow-hidden p-0 sm:max-w-[95vw]" showCloseButton>
            <DialogTitle className="sr-only">{t("profile.skins.title")}</DialogTitle>
            <SkinViewerBody {...props} brand={brand} setBrand={setBrand} filter={filter} query={query} setFilter={setFilter} setQuery={setQuery} setSort={setSort} sort={sort} />
        </DialogContent>
    );
}

interface ISkinViewerBodyProps extends ISkinViewerDialogProps {
    query: string;
    setQuery: (q: string) => void;
    filter: OwnershipFilter;
    setFilter: (f: OwnershipFilter) => void;
    sort: SortMode;
    setSort: (s: SortMode) => void;
    brand: string | null;
    setBrand: (b: string | null) => void;
}

function SkinViewerBody({ skins, ownedIds, profileOwnedCount, operatorsMap, color, query, setQuery, filter, setFilter, sort, setSort, brand, setBrand }: ISkinViewerBodyProps) {
    const t: ViewerT = useT("user");
    const f = useFormatters();
    const deferredQuery = useDeferredValue(query);
    const deferredFilter = useDeferredValue(filter);
    const deferredSort = useDeferredValue(sort);
    const [selectedSkinId, setSelectedSkinId] = useState<string | null>(null);
    const [renderBudget, setRenderBudget] = useState(INITIAL_RENDER_CHUNK);
    const [, startRenderTransition] = useTransition();

    const { data: popularity, isError: popularityFailed, refetch: refetchPopularity } = useQuery(skinPopularityQueryOptions());

    const popularityMap = useMemo(() => {
        if (!popularity || popularity.totalUsers <= 0) return null;
        const total = popularity.totalUsers;
        const map = new Map<string, ISkinPopularityInfo>();
        for (const [skinId, owners] of Object.entries(popularity.counts)) {
            map.set(skinId, { owners, pct: owners / total });
        }
        return map;
    }, [popularity]);

    const cards = useMemo<ICardData[]>(() => {
        const out: ICardData[] = [];
        for (const s of skins) {
            if (!s.skinId?.includes("@")) continue;
            const op = operatorsMap.get(s.charId);
            const opName = op?.name ?? "";
            const rawSkinName = s.displaySkin?.skinName ?? s.displaySkin?.skinGroupName ?? t("profile.skins.card.fallbackName");
            const groupName = s.displaySkin?.skinGroupName ?? "";
            const skinNameForSearch = (s.displaySkin?.skinName ?? "").toLowerCase();
            out.push({
                skin: s,
                op,
                opName,
                skinName: rawSkinName,
                brand: brandOf(s, t),
                searchable: `${opName.toLowerCase()} ${skinNameForSearch} ${groupName.toLowerCase()}`,
                avatarURL: getAvatarById(s.skinId),
                price: getSkinPrice(s, t),
            });
        }
        return out;
    }, [skins, operatorsMap, t]);

    const enumeratedOwnedCount = useMemo(() => {
        if (profileOwnedCount > 0) return 0;
        let n = 0;
        for (const c of cards) if (ownedIds.has(c.skin.skinId)) n++;
        return n;
    }, [cards, ownedIds, profileOwnedCount]);
    const ownedCount = profileOwnedCount > 0 ? profileOwnedCount : enumeratedOwnedCount;

    const totalCount = cards.length;
    const missingCount = Math.max(0, totalCount - ownedCount);

    const ownershipCards = useMemo(() => {
        if (deferredFilter === "all") return cards;
        const wantOwned = deferredFilter === "owned";
        return cards.filter((c) => ownedIds.has(c.skin.skinId) === wantOwned);
    }, [cards, deferredFilter, ownedIds]);

    const brandOptions = useMemo(() => buildBrandOptions(ownershipCards), [ownershipCards]);

    const filteredCards = useMemo(() => {
        const q = deferredQuery.trim().toLowerCase();
        return ownershipCards.filter((c) => (brand === null || c.brand === brand) && (!q || c.searchable.includes(q)));
    }, [ownershipCards, deferredQuery, brand]);

    const sections = useMemo(() => buildSections(filteredCards, deferredSort, popularityMap, t), [filteredCards, deferredSort, popularityMap, t]);
    const totalFiltered = filteredCards.length;

    useEffect(() => {
        if (deferredSort !== "brand") return;
        if (renderBudget >= filteredCards.length) return;
        const id = requestAnimationFrame(() => {
            startRenderTransition(() => {
                setRenderBudget((c) => Math.min(c + RENDER_CHUNK_STEP, filteredCards.length));
            });
        });
        return () => cancelAnimationFrame(id);
    }, [renderBudget, filteredCards.length, deferredSort]);

    const renderedSections = useMemo(() => {
        if (renderBudget >= filteredCards.length) return sections;
        const out: ISkinSection[] = [];
        let remaining = renderBudget;
        for (const section of sections) {
            if (remaining <= 0) break;
            if (section.cards.length <= remaining) {
                out.push(section);
                remaining -= section.cards.length;
            } else {
                out.push({ ...section, cards: section.cards.slice(0, remaining) });
                remaining = 0;
            }
        }
        return out;
    }, [sections, renderBudget, filteredCards.length]);

    const handleSelect = useCallback((skinId: string) => setSelectedSkinId(skinId), []);
    const handleDetailOpenChange = useCallback((open: boolean) => {
        if (!open) setSelectedSkinId(null);
    }, []);
    const clearSearch = useCallback(() => setQuery(""), [setQuery]);
    const handleQueryChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => setQuery(e.target.value), [setQuery]);

    const selectedCard = useMemo(() => {
        if (!selectedSkinId) return null;
        for (const c of cards) if (c.skin.skinId === selectedSkinId) return c;
        return null;
    }, [selectedSkinId, cards]);

    return (
        <>
            <header className="flex shrink-0 flex-col gap-3 border-border/60 border-b bg-card/60 p-4 backdrop-blur sm:p-5">
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <h2 className="font-heading font-semibold text-lg leading-none sm:text-xl">{t("profile.skins.title")}</h2>
                    <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        <span className="font-semibold" style={{ color }}>
                            {f.number(missingCount)}
                        </span>{" "}
                        {t("profile.skins.header.missing")} · <span className="font-semibold text-foreground">{f.number(ownedCount)}</span> {t("profile.skins.header.owned")} · {f.number(totalCount)} {t("profile.skins.header.total")}
                    </p>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                    <FilterTabs counts={{ missing: missingCount, owned: ownedCount, all: totalCount }} onChange={setFilter} value={filter} />
                    <SortTabs onChange={setSort} value={sort} />
                    <BrandPicker onChange={setBrand} options={brandOptions} value={brand} />
                    <InputGroup className="sm:ml-auto sm:w-72">
                        <InputGroupAddon>
                            <Search aria-hidden="true" />
                        </InputGroupAddon>
                        <InputGroupInput aria-label={t("profile.skins.search.aria")} onChange={handleQueryChange} placeholder={t("profile.skins.search.placeholder")} type="search" value={query} />
                        {query && (
                            <InputGroupAddon align="inline-end">
                                <Button aria-label={t("profile.skins.search.clear")} className="text-muted-foreground" onClick={clearSearch} size="icon-xs" type="button" variant="ghost">
                                    <X aria-hidden="true" />
                                </Button>
                            </InputGroupAddon>
                        )}
                    </InputGroup>
                </div>
            </header>

            {sort === "popularity" && popularityFailed && !popularity && <LoadFailed layout="inline" className="mx-3 mt-3 sm:mx-4" message={t("profile.skins.popularityFailed")} onRetry={() => void refetchPopularity()} />}

            {totalFiltered === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center">
                    <p className="font-medium text-sm">{t("profile.skins.empty.title")}</p>
                    <p className="text-muted-foreground text-xs">{deferredQuery || brand ? t("profile.skins.empty.withQuery") : t("profile.skins.empty.noQuery")}</p>
                </div>
            ) : (
                <ScrollArea className="min-h-0 flex-1">
                    {deferredSort === "brand" ? (
                        <div className="flex flex-col gap-5 px-3 pt-3 pb-4 sm:gap-6 sm:px-4 sm:pb-5">
                            {renderedSections.map((section) => (
                                <section className="flex flex-col gap-2" key={section.key} style={SECTION_STYLE}>
                                    <SectionHeader color={color} count={section.cards.length} onPick={brand === null ? setBrand : undefined} tag={section.tag} title={section.title} />
                                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-2.5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 2xl:grid-cols-12">
                                        {section.cards.map((c) => (
                                            <SkinCard card={c} color={color} key={c.skin.skinId} onSelect={handleSelect} owned={ownedIds.has(c.skin.skinId)} popularity={popularityMap?.get(c.skin.skinId) ?? null} />
                                        ))}
                                    </div>
                                </section>
                            ))}
                        </div>
                    ) : (
                        <div className="px-3 pt-3 pb-4 sm:px-4 sm:pb-5">
                            <VirtualizedSkinGrid cards={sections[0]?.cards ?? []} color={color} onSelect={handleSelect} ownedIds={ownedIds} popularityMap={popularityMap} />
                        </div>
                    )}
                </ScrollArea>
            )}

            <Dialog onOpenChange={handleDetailOpenChange} open={selectedCard !== null}>
                {selectedCard && <SkinDetailDialog card={selectedCard} color={color} owned={ownedIds.has(selectedCard.skin.skinId)} popularity={popularityMap?.get(selectedCard.skin.skinId) ?? null} />}
            </Dialog>
        </>
    );
}

interface IFilterTabsProps {
    value: OwnershipFilter;
    onChange: (v: OwnershipFilter) => void;
    counts: Record<OwnershipFilter, number>;
}

function FilterTabs({ value, onChange, counts }: IFilterTabsProps) {
    const t: ViewerT = useT("user");
    const f = useFormatters();
    return (
        <ToggleGroup aria-label={t("profile.skins.filter.aria")} variant="outline" size="sm" className="shrink-0" value={[value]} onValueChange={(next) => next[0] && onChange(next[0] as OwnershipFilter)}>
            {FILTER_TABS.map((tab) => (
                <ToggleGroupItem key={tab.id} value={tab.id} className="gap-1.5 px-2.5 text-[12px]">
                    {t(tab.labelKey)}
                    <span className="font-mono font-semibold tabular-nums">{f.number(counts[tab.id])}</span>
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
}

interface ISortTabsProps {
    value: SortMode;
    onChange: (v: SortMode) => void;
}

function SortTabs({ value, onChange }: ISortTabsProps) {
    const t: ViewerT = useT("user");
    const labelId = useId();
    return (
        <div className="flex shrink-0 items-center gap-2">
            <span id={labelId} className="text-[12px] text-muted-foreground">
                {t("profile.skins.sort.label")}
            </span>
            <ToggleGroup aria-labelledby={labelId} variant="outline" size="sm" value={[value]} onValueChange={(next) => next[0] && onChange(next[0] as SortMode)}>
                {SORT_TABS.map((tab) => (
                    <ToggleGroupItem key={tab.id} value={tab.id} className="px-2 text-[12px]">
                        {t(tab.labelKey)}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
        </div>
    );
}

interface ISkinCardProps {
    card: ICardData;
    owned: boolean;
    color: string;
    popularity: ISkinPopularityInfo | null;
    onSelect: (skinId: string) => void;
}

const SkinCard = memo(function SkinCard({ card, owned, color, popularity, onSelect }: ISkinCardProps) {
    const t: ViewerT = useT("user");
    const { skin, opName, skinName, price, avatarURL } = card;
    const displayOpName = opName || skin.charId;
    const f = useFormatters();
    const handleClick = () => onSelect(skin.skinId);
    const detailId = useId();
    const details = [price.label && (price.tooltip ? `${price.label}: ${price.tooltip}` : price.label), popularity && popularity.pct !== null && t("profile.skins.popularity.tooltip", { owners: f.number(popularity.owners), pct: (popularity.pct * 100).toFixed(2) })].filter(Boolean).join(". ");

    return (
        <button
            aria-describedby={details ? detailId : undefined}
            aria-label={t("profile.skins.card.aria", { operator: displayOpName, skin: skinName })}
            className={cn("group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-card text-left transition-all", "hover:-translate-y-0.5 hover:border-foreground/30 hover:shadow-md", owned ? "border-border/60" : "border-border")}
            onClick={handleClick}
            style={CARD_STYLE}
            type="button"
        >
            <div className="relative aspect-square w-full overflow-hidden bg-muted/30">
                <img alt="" aria-hidden className={cn("h-full w-full object-cover object-center transition-transform duration-300 group-hover:scale-[1.04]", !owned && "opacity-60 saturate-50 group-hover:opacity-85 group-hover:saturate-75")} decoding="async" loading="lazy" src={avatarURL} />
                {!owned && <span aria-hidden className="pointer-events-none absolute inset-0 bg-linear-to-t from-background/40 to-transparent" />}
                {price.label && (
                    <span className="absolute top-1 left-1">
                        <PriceChip price={price} />
                    </span>
                )}
                <span className="absolute top-1 right-1">
                    <OwnershipBadge color={color} owned={owned} />
                </span>
                {popularity && popularity.pct !== null && (
                    <span className="absolute right-1 bottom-1">
                        <PopularityChip color={color} info={popularity} />
                    </span>
                )}
            </div>
            <div className="flex min-w-0 flex-col gap-0.5 px-1.5 py-1.5">
                <span className="truncate font-medium text-[11px] leading-tight">{skinName}</span>
                <span className="truncate text-[10px] text-muted-foreground leading-tight">{displayOpName}</span>
            </div>
            {details && (
                <span id={detailId} className="sr-only">
                    {details}
                </span>
            )}
        </button>
    );
});

const PopularityChip = memo(function PopularityChip({ info, color }: { info: ISkinPopularityInfo; color: string }) {
    const t: ViewerT = useT("user");
    const f = useFormatters();
    const pct = info.pct ?? 0;
    const label = f.percent(pct);
    return (
        <Tooltip>
            <TooltipTrigger render={<span aria-hidden className="flex items-center gap-0.5 rounded-full bg-background/85 px-1.5 py-px font-mono font-semibold text-[9px] tabular-nums shadow-sm" style={{ color }} />}>{label}</TooltipTrigger>
            <TooltipPopup>{t("profile.skins.popularity.tooltip", { owners: f.number(info.owners), pct: (pct * 100).toFixed(2) })}</TooltipPopup>
        </Tooltip>
    );
});

// The chip sits on the outfit art, so "Free" gets a solid ground: success-foreground on bg-background/85 over dark art measured 3.64 light; solid it is 5.14 light / 10.41 dark.
const PriceChip = memo(function PriceChip({ price }: { price: ISkinPrice }) {
    const isFree = price.kind === "free";
    return (
        <Tooltip disabled={!price.tooltip}>
            <TooltipTrigger render={<span aria-hidden className={cn("flex items-center gap-0.5 rounded-full px-1.5 py-px font-mono font-semibold text-[9px] shadow-sm", isFree ? "bg-background text-success-foreground" : "bg-background/85 text-foreground")} />}>{price.label}</TooltipTrigger>
            <TooltipPopup>{price.tooltip}</TooltipPopup>
        </Tooltip>
    );
});

const OwnershipBadge = memo(function OwnershipBadge({ owned, color }: { owned: boolean; color: string }) {
    const t: ViewerT = useT("user");
    if (owned) {
        return (
            <span aria-label={t("profile.skins.badge.owned")} className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/95 text-white shadow-sm" role="img">
                <Check aria-hidden className="h-3 w-3" strokeWidth={3} />
            </span>
        );
    }
    return <span aria-label={t("profile.skins.badge.missing")} className="block h-5 w-5 rounded-full border bg-background/85" role="img" style={{ borderColor: `color-mix(in oklch, ${color} 50%, transparent)` }} />;
});

function getColumnCount(): number {
    if (typeof window === "undefined") return COL_BREAKPOINTS[0].cols;
    const w = window.innerWidth;
    for (const { minWidth, cols } of COL_BREAKPOINTS) {
        if (w >= minWidth) return cols;
    }
    return COL_BREAKPOINTS[COL_BREAKPOINTS.length - 1].cols;
}

function useColumnCount(): number {
    const [cols, setCols] = useState<number>(getColumnCount);
    useEffect(() => {
        const handler = () => setCols(getColumnCount());
        handler();
        window.addEventListener("resize", handler, { passive: true });
        return () => window.removeEventListener("resize", handler);
    }, []);
    return cols;
}

interface IVirtualizedSkinGridProps {
    cards: ICardData[];
    color: string;
    ownedIds: Set<string>;
    popularityMap: Map<string, ISkinPopularityInfo> | null;
    onSelect: (skinId: string) => void;
}

const CARD_TEXT_HEIGHT_PX = 32;

function gapForCols(cols: number): number {
    return cols <= 3 ? 8 : 10;
}

function VirtualizedSkinGrid({ cards, color, ownedIds, popularityMap, onSelect }: IVirtualizedSkinGridProps) {
    const cols = useColumnCount();

    const rows = useMemo(() => {
        const out: ICardData[][] = [];
        for (let i = 0; i < cards.length; i += cols) {
            out.push(cards.slice(i, i + cols));
        }
        return out;
    }, [cards, cols]);

    const innerRef = useRef<HTMLDivElement | null>(null);
    const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);
    const [containerWidth, setContainerWidth] = useState(0);

    useEffect(() => {
        const el = innerRef.current;
        if (!el) return;
        let cur: HTMLElement | null = el.parentElement;
        while (cur) {
            if (cur.getAttribute("data-slot") === "scroll-area-viewport") {
                setScrollEl(cur);
                break;
            }
            cur = cur.parentElement;
        }
        const observer = new ResizeObserver((entries) => {
            const w = entries[0]?.contentRect.width ?? 0;
            if (w > 0) setContainerWidth(w);
        });
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const rowHeight = useMemo(() => {
        if (containerWidth <= 0) return VIRTUAL_ROW_ESTIMATE_PX;
        const gap = gapForCols(cols);
        const cardWidth = (containerWidth - (cols - 1) * gap) / cols;
        return Math.round(cardWidth + CARD_TEXT_HEIGHT_PX + gap);
    }, [containerWidth, cols]);

    const virtualizer = useVirtualizer({
        count: rows.length,
        getScrollElement: () => scrollEl,
        estimateSize: () => rowHeight,
        overscan: VIRTUAL_ROW_OVERSCAN,
        scrollMargin: VIRTUAL_SCROLL_MARGIN,
    });

    useEffect(() => {
        virtualizer.measure();
    }, [virtualizer]);

    const virtualItems = virtualizer.getVirtualItems();
    const totalSize = virtualizer.getTotalSize();

    return (
        <div ref={innerRef} style={{ height: totalSize, position: "relative", width: "100%" }}>
            {virtualItems.map((vi) => {
                const row = rows[vi.index];
                if (!row) return null;
                return (
                    <div
                        key={vi.key}
                        style={{
                            contain: "content",
                            height: rowHeight,
                            left: 0,
                            position: "absolute",
                            top: 0,
                            transform: `translateY(${vi.start}px)`,
                            width: "100%",
                            willChange: "transform",
                        }}
                    >
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 sm:gap-2.5 md:grid-cols-6 lg:grid-cols-8 xl:grid-cols-10 2xl:grid-cols-12">
                            {row.map((c) => (
                                <SkinCard card={c} color={color} key={c.skin.skinId} onSelect={onSelect} owned={ownedIds.has(c.skin.skinId)} popularity={popularityMap?.get(c.skin.skinId) ?? null} />
                            ))}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

interface ISkinDetailDialogProps {
    card: ICardData;
    owned: boolean;
    color: string;
    popularity: ISkinPopularityInfo | null;
}

function SkinDetailDialog({ card, owned, color, popularity }: ISkinDetailDialogProps) {
    const t: ViewerT = useT("user");
    const f = useFormatters();
    const { skin, skinName, price, avatarURL } = card;
    const opName = card.opName || skin.charId;
    return (
        <SkinDetailContent
            skin={skin}
            opName={opName}
            skinName={skinName}
            avatarURL={avatarURL}
            price={price}
            corner={<OwnershipBadge color={color} owned={owned} />}
            closeLabel={t("profile.skins.detail.close")}
            extraRows={
                popularity && popularity.pct !== null ? (
                    <DetailRow label={t("profile.skins.detail.popularity")}>
                        <span className="font-semibold" style={{ color }}>
                            {f.percent(popularity.pct)}
                        </span>
                        <span className="ml-2 text-muted-foreground text-xs">
                            {t("profile.skins.detail.ofUsers")} · {t("profile.skins.detail.ownerCount", { n: f.number(popularity.owners) })}
                        </span>
                    </DetailRow>
                ) : null
            }
        />
    );
}

/** Visual tag shown on a section header to indicate how the brand is acquired; `classifySkinChannel` derives it. */
type SectionChannel = "collab" | "event" | "is" | "seasonal" | "special-pack" | "code-exchange" | "store";

interface ISkinSection {
    key: string;
    title: string;
    channel: SectionChannel;
    tag: string | null;
    sortIndex: number;
    cards: ICardData[];
}

const CHANNEL_PRIORITY: Record<SectionChannel, number> = {
    // Lower number = appears earlier in the dialog.
    collab: 0,
    store: 1,
    seasonal: 2,
    "special-pack": 3,
    is: 4,
    event: 5,
    "code-exchange": 6,
};

const CHANNEL_LABEL: Record<SectionChannel, MessageKey | null> = {
    collab: "profile.skins.channel.collab",
    store: null, // implicit: main paid brands are the baseline, no chip needed
    seasonal: "profile.skins.channel.seasonal",
    "special-pack": "profile.skins.channel.specialPack",
    is: "profile.skins.channel.is",
    event: "profile.skins.channel.event",
    "code-exchange": "profile.skins.channel.codeExchange",
};

/** The channel chip for a section, or null where no chip is drawn. */
function channelLabel(channel: SectionChannel, t: ViewerT): string | null {
    const key = CHANNEL_LABEL[channel];
    return key ? t(key) : null;
}

/**
 * The server's language-neutral channel -> the viewer's chip set. There is no chip for
 * reclamationAlgorithm, so it joins "is": it is the Integrated Strategies mode's own reward track.
 * `other` is the fallthrough: a store skin with no chip.
 */
const SKIN_CHANNEL_SECTION: Record<SkinChannel, SectionChannel> = {
    store: "store",
    collab: "collab",
    event: "event",
    integratedStrategies: "is",
    seasonal: "seasonal",
    specialPack: "special-pack",
    codeExchange: "code-exchange",
    reclamationAlgorithm: "is",
    other: "store",
};

/** The server's `obtainChannel` when present, else the old-cache fallback below. */
function classifySkinChannel(skin: ISkinIndexEntry): SectionChannel {
    return skin.obtainChannel ? SKIN_CHANNEL_SECTION[skin.obtainChannel] : classifyChannel(skin.displaySkin?.displayTagId);
}

/** Old-cache fallback: classifies the English `displayTagId` for a cached skins index from before `obtainChannel` existed. */
function classifyChannel(tagId: string | null | undefined): SectionChannel {
    if (!tagId) return "store";
    if (tagId === "From collabs") return "collab";
    if (tagId === "Event Reward") return "event";
    if (tagId === "Integrated Strategies") return "is";
    if (tagId === "Seasonal Attire") return "seasonal";
    if (tagId === "Obtain from Special Pack") return "special-pack";
    if (tagId === "Official Artworks") return "code-exchange";
    return "store";
}

// Folds every iteration of a brand into one section: "Witch Feast/V" ->
// "Witch Feast". A name with no roman-numeral suffix is left alone.
const ITERATION_SUFFIX_RE = /\/[IVXLCDM]+$/i;

export function brandOf(skin: ISkinIndexEntry, t: ViewerT): string {
    const rawName = skin.displaySkin?.skinGroupName ?? t("profile.skins.section.other");
    return rawName.replace(ITERATION_SUFFIX_RE, "").trim() || rawName;
}

export interface IBrandOption {
    name: string;
    count: number;
}

/** Every brand among `cards`, alphabetical, with how many of its skins are in `cards`. */
export function buildBrandOptions(cards: readonly ICardData[]): IBrandOption[] {
    const counts = new Map<string, number>();
    for (const c of cards) counts.set(c.brand, (counts.get(c.brand) ?? 0) + 1);
    return Array.from(counts, ([name, count]) => ({ name, count })).sort((a, b) => a.name.localeCompare(b.name));
}

export function buildSections(filtered: ICardData[], mode: SortMode, popularity: Map<string, ISkinPopularityInfo> | null, t: ViewerT): ISkinSection[] {
    const sortByDate = (a: ICardData, b: ICardData) => {
        const aTime = a.skin.displaySkin?.getTime ?? 0;
        const bTime = b.skin.displaySkin?.getTime ?? 0;
        if (aTime !== bTime) return bTime - aTime;
        const aSid = a.skin.displaySkin?.sortId ?? 0;
        const bSid = b.skin.displaySkin?.sortId ?? 0;
        if (aSid !== bSid) return bSid - aSid;
        return a.opName.localeCompare(b.opName);
    };

    if (mode === "date") {
        const all = [...filtered].sort(sortByDate);
        if (all.length === 0) return [];
        return [{ key: "all-by-date", title: t("profile.skins.section.all"), channel: "store", tag: null, sortIndex: 0, cards: all }];
    }

    if (mode === "popularity") {
        const ownerOf = (c: ICardData) => popularity?.get(c.skin.skinId)?.owners ?? 0;
        const all = [...filtered].sort((a, b) => {
            const diff = ownerOf(b) - ownerOf(a);
            if (diff !== 0) return diff;
            return sortByDate(a, b);
        });
        if (all.length === 0) return [];
        return [{ key: "all-by-popularity", title: t("profile.skins.section.all"), channel: "store", tag: null, sortIndex: 0, cards: all }];
    }

    // mode === "brand"
    const map = new Map<string, ISkinSection>();
    for (const c of filtered) {
        const ds = c.skin.displaySkin;
        const baseName = c.brand;
        const channel = classifySkinChannel(c.skin);
        // Keyed by name alone: a brand's store, IS and seasonal skins are one section, and each
        // card's own chip says how it is obtained.
        const key = baseName;

        let section = map.get(key);
        if (!section) {
            section = { key, title: baseName, channel, tag: null, sortIndex: ds?.skinGroupSortIndex ?? 0, cards: [] };
            map.set(key, section);
        } else if ((ds?.skinGroupSortIndex ?? 0) > section.sortIndex) {
            section.sortIndex = ds.skinGroupSortIndex ?? section.sortIndex;
        }
        if (CHANNEL_PRIORITY[channel] < CHANNEL_PRIORITY[section.channel]) section.channel = channel;
        section.cards.push(c);
    }

    for (const s of map.values()) {
        s.cards.sort(sortByDate);
        // The chip names the section only when every card shares it.
        const first = classifySkinChannel(s.cards[0].skin);
        s.tag = s.cards.every((c) => classifySkinChannel(c.skin) === first) ? channelLabel(first, t) : null;
    }

    return Array.from(map.values()).sort((a, b) => {
        const pa = CHANNEL_PRIORITY[a.channel];
        const pb = CHANNEL_PRIORITY[b.channel];
        if (pa !== pb) return pa - pb;
        if (a.sortIndex !== b.sortIndex) return b.sortIndex - a.sortIndex;
        return a.title.localeCompare(b.title);
    });
}

/** Per-skin Originite Prime cost overrides. Keyed by **skinId** (most specific,
 *  e.g. `char_002_amiya@witch#1`) or **skinGroupId** (e.g. `2024#witch`: every
 *  skin in that iteration of a brand).
 *
 *  The client gamedata we ship (skin_table.json, shop_client_table.json) has NO
 *  per-skin OP prices; only the live store API serves them. Until there is a
 *  reliable source, fill this table with verified values per skin or per group.
 *
 *  Lookup order in `getSkinPrice`:
 *    1. exact `skinId` match
 *    2. `skinGroupId` match
 *    3. no entry -> no chip (no OP number), so no price is guessed. */
const SKIN_PRICE_OVERRIDES: Record<string, number> = {
    // Examples (uncomment and fill in verified values):
    // "char_002_amiya@witch#1": 21,
    // "2024#witch": 21,
};

function getSkinPrice(skin: ISkinIndexEntry, t: ViewerT): ISkinPrice {
    const channel = classifySkinChannel(skin);
    if (channel === "event" || channel === "is" || channel === "seasonal" || channel === "code-exchange") {
        const label = channel === "is" ? t("profile.skins.price.is") : t("profile.skins.price.free");
        return { kind: "free", label, tooltip: channelLabel(channel, t) };
    }
    if (channel === "special-pack") {
        return { kind: "bundle", label: t("profile.skins.price.bundle"), tooltip: t("profile.skins.price.bundle.tooltip") };
    }
    const op = SKIN_PRICE_OVERRIDES[skin.skinId] ?? (skin.displaySkin?.skinGroupId ? SKIN_PRICE_OVERRIDES[skin.displaySkin.skinGroupId] : undefined);
    if (op != null) {
        return { kind: "paid", label: t("profile.skins.price.op", { op }), tooltip: t("profile.skins.price.store.tooltip") };
    }
    // Unknown store price: no chip (label: null) rather than a noisy "Store" tag.
    return { kind: "store", label: null, tooltip: null };
}

interface IBrandPickerProps {
    value: string | null;
    onChange: (brand: string | null) => void;
    options: readonly IBrandOption[];
}

/** One brand at a time, typed to find among ~200. The picked brand stays listed when the ownership filter empties it. */
function BrandPicker({ value, onChange, options }: IBrandPickerProps) {
    const t: ViewerT = useT("user");
    const f = useFormatters();
    const [query, setQuery] = useState("");
    const picked = useMemo(() => (value === null ? null : (options.find((o) => o.name === value) ?? { name: value, count: 0 })), [value, options]);
    const listed = useMemo(() => {
        const all = picked && !options.some((o) => o.name === picked.name) ? [picked, ...options] : options;
        return query.trim() ? searchAndRank(query, all, (o) => ({ name: o.name })).map((r) => r.item) : all;
    }, [query, options, picked]);
    return (
        <Combobox<IBrandOption>
            filter={null}
            isItemEqualToValue={(a, b) => a.name === b.name}
            items={listed}
            itemToStringLabel={(o) => o.name}
            itemToStringValue={(o) => o.name}
            onInputValueChange={(next, details) => {
                if (details.reason === "input-change") setQuery(next);
                else setQuery("");
            }}
            onValueChange={(next) => onChange(next?.name ?? null)}
            value={picked}
        >
            {/* The input group is w-full, so the wrapper sets the width. */}
            <div className="w-full sm:w-56">
                <ComboboxInput aria-label={t("profile.skins.brand.aria")} placeholder={t("profile.skins.brand.placeholder")} showClear={picked !== null} size="sm" />
            </div>
            <ComboboxPopup className="w-[min(320px,calc(100vw-2rem))]">
                <ComboboxEmpty>{t("profile.skins.brand.empty")}</ComboboxEmpty>
                <ComboboxList>
                    {(o: IBrandOption) => (
                        <ComboboxItem key={o.name} value={o}>
                            <span className="flex min-w-0 flex-1 items-center gap-2">
                                <span className="min-w-0 flex-1 truncate">{o.name}</span>
                                <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">{f.number(o.count)}</span>
                            </span>
                        </ComboboxItem>
                    )}
                </ComboboxList>
            </ComboboxPopup>
        </Combobox>
    );
}

interface ISectionHeaderProps {
    title: string;
    tag: string | null;
    count: number;
    color: string;
    /** Narrows the dialog to this brand; absent once a brand is picked. */
    onPick?: (brand: string) => void;
}

function SectionHeader({ title, tag, count, color, onPick }: ISectionHeaderProps) {
    const t: ViewerT = useT("user");
    const f = useFormatters();
    return (
        <div className="sticky top-0 z-10 -mx-3 flex items-center gap-2 border-border/40 border-b bg-background/95 px-3 py-1.5 backdrop-blur sm:-mx-4 sm:px-4">
            <h3 className="min-w-0 truncate font-heading font-semibold text-sm">
                {onPick ? (
                    <button className="cursor-pointer truncate rounded-sm underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring" onClick={() => onPick(title)} title={t("profile.skins.brand.only", { brand: title })} type="button">
                        {title}
                    </button>
                ) : (
                    title
                )}
            </h3>
            {tag && (
                <span className="rounded-full border px-1.5 py-px font-mono text-[9.5px]" style={{ borderColor: `color-mix(in oklch, ${color} 45%, transparent)`, color }}>
                    {tag}
                </span>
            )}
            <span className="ml-auto font-mono text-[10.5px] text-muted-foreground tabular-nums">{f.number(count)}</span>
        </div>
    );
}
