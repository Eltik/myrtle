import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildFilterOptions, countSharedFilters, EMPTY_SHARED_FILTERS, toFilterSets } from "#/components/operators/list/impl/shared-filters";
import type { ArrayFilterKey, ISharedFilters } from "#/components/operators/list/impl/types";
import { useLocalStorageState } from "#/hooks/use-local-storage-state";
import { useMediaQuery } from "#/hooks/use-media-query";
import type { IOperatorRosterItem } from "#/lib/api/operators";
import type { IRosterEntry } from "#/lib/api/user";
import type { IOperatorIndexEntry } from "#/types/operators";
import { filterEntries, sortEntries, toOwnedEntry } from "./helpers";
import { type IDisplayEntry, type IRosterFilterState, OWNED_ONLY_SORTS, type ViewMode } from "./types";

const INITIAL: IRosterFilterState = {
    search: "",
    ownership: "owned",
    source: "any",
    ...EMPTY_SHARED_FILTERS,
    sortBy: "rarity",
    sortOrder: "desc",
    viewMode: "detailed",
};

const PAGE_SIZE: Record<ViewMode, number> = { detailed: 24, compact: 48 };

/**
 * How deep a linked operator's card is paged in. A TRADE, not a derivation: paging in
 * 348 detailed cards to reach the last one took 4.2 s before the dialog opened, 78 cards
 * 22 ms. Past this the dialog opens without its card on screen.
 */
const PINNED_PAGE_LIMIT = 120;

/** `pinnedId`: an owned operator a link names. Its card is paged in however deep it sorts. */
export function useRoster(roster: IRosterEntry[], operatorsIndex: IOperatorIndexEntry[], operatorsStatic: IOperatorRosterItem[], pinnedId: string | null = null) {
    // The stored filters predate classes and subclasses, so the parse merges over
    // INITIAL to fill the missing arrays. `hadStoredViewMode` tells "never picked a
    // view mode" from "picked compact" for the first-visit default below; a ref,
    // because the init effect reads it on the same tick the parse ran.
    const hadStoredViewMode = useRef(false);
    const [filters, setFilters] = useLocalStorageState<IRosterFilterState>("user:roster:filters", INITIAL, {
        parse: (raw) => {
            const stored = JSON.parse(raw) as Partial<IRosterFilterState> & { rarity?: unknown };
            // Returning visitors carry this deprecated key, so it must not leak into the typed state.
            delete stored.rarity;
            if (stored.viewMode === "detailed" || stored.viewMode === "compact") hadStoredViewMode.current = true;
            return { ...INITIAL, ...stored };
        },
    });
    const [filtersVisible, setFiltersVisible] = useLocalStorageState<boolean>("user:roster:filters-visible", false, {
        parse: (raw) => raw === "1",
        serialize: (v) => (v ? "1" : "0"),
    });
    const toggleFilters = () => setFiltersVisible((v) => !v);
    const isDesktop = useMediaQuery("(min-width: 768px)");

    // The responsive default is a FIRST-VISIT default, not a reset. Running it on every mount
    // overwrote the stored `viewMode`, so a visitor who chose icons got full art back after
    // roster -> stats -> roster (remounts this hook). Fires only when localStorage had no
    // view mode at all.
    const didInit = useRef(false);
    useEffect(() => {
        if (didInit.current) return;
        didInit.current = true;
        if (hadStoredViewMode.current) return;
        setFilters((p) => ({ ...p, viewMode: isDesktop ? "detailed" : "compact" }));
    }, [isDesktop, setFilters]);

    useEffect(() => {
        if (filters.ownership === "unowned" && OWNED_ONLY_SORTS.has(filters.sortBy)) {
            setFilters((p) => ({ ...p, sortBy: "rarity" }));
        }
    }, [filters.ownership, filters.sortBy, setFilters]);

    const indexMap = useMemo(() => {
        const m = new Map<string, IOperatorIndexEntry>();
        for (const op of operatorsIndex) m.set(op.id, op);
        return m;
    }, [operatorsIndex]);

    const filterOptions = useMemo(() => buildFilterOptions(operatorsIndex), [operatorsIndex]);

    const ownedIds = useMemo(() => new Set(roster.map((r) => r.operator_id)), [roster]);

    const staticMap = useMemo(() => {
        const m = new Map<string, IOperatorRosterItem>();
        for (const op of operatorsStatic) if (op.id) m.set(op.id, op);
        return m;
    }, [operatorsStatic]);

    const allEntries = useMemo<IDisplayEntry[]>(() => {
        const owned: IDisplayEntry[] = roster.map((r) => toOwnedEntry(r, indexMap.get(r.operator_id) ?? null, staticMap.get(r.operator_id) ?? null));
        if (filters.ownership === "owned") return owned;

        const unowned: IDisplayEntry[] = [];
        for (const op of operatorsIndex) {
            if (op.isNotObtainable || ownedIds.has(op.id)) continue;
            // Branch forms (Amiya Guard `char_1001_amiya2`, Medic `char_1037_amiya3`)
            // follow their base's ownership, so a branch never lists as unowned.
            const staticOp = staticMap.get(op.id);
            if (staticOp?.tmplDefault && staticOp.tmplDefault !== op.id) continue;
            unowned.push({ isOwned: false, operator_id: op.id, name: op.name, rarity: op.rarity, meta: op, static: staticOp ?? null, voiceActors: op.voiceActors });
        }
        return filters.ownership === "unowned" ? unowned : [...owned, ...unowned];
    }, [roster, operatorsIndex, indexMap, staticMap, ownedIds, filters.ownership]);

    const sets = useMemo(() => toFilterSets(filters), [filters]);
    const filtered = useMemo(() => filterEntries(allEntries, filters.search, sets, filters.source), [allEntries, filters.search, sets, filters.source]);

    const sorted = useMemo(() => sortEntries(filtered, filters.sortBy, filters.sortOrder), [filtered, filters.sortBy, filters.sortOrder]);

    const pinnedIndex = useMemo(() => {
        const index = pinnedId ? sorted.findIndex((e) => e.isOwned && e.operator_id === pinnedId) : -1;
        return index < PINNED_PAGE_LIMIT ? index : -1;
    }, [sorted, pinnedId]);
    const pinnedIndexRef = useRef(pinnedIndex);
    pinnedIndexRef.current = pinnedIndex;
    const pinned = useMemo(() => {
        const entry = pinnedId ? roster.find((r) => r.operator_id === pinnedId) : undefined;
        return entry ? toOwnedEntry(entry, indexMap.get(entry.operator_id) ?? null, staticMap.get(entry.operator_id) ?? null) : null;
    }, [pinnedId, roster, indexMap, staticMap]);

    const [displayCount, setDisplayCount] = useState(PAGE_SIZE.detailed);
    // The page never shrinks below the pinned card, and does not shrink when the pin goes: a
    // reader who followed a link deep into the list would lose their place on closing the dialog.
    useEffect(() => {
        setDisplayCount(Math.max(Math.min(PAGE_SIZE[filters.viewMode], sorted.length), pinnedIndexRef.current + 1));
    }, [sorted.length, filters.viewMode]);
    useEffect(() => {
        if (pinnedIndex >= 0) setDisplayCount((n) => Math.max(n, pinnedIndex + 1));
    }, [pinnedIndex]);

    const observer = useRef<IntersectionObserver | null>(null);
    const lastRef = useCallback(
        (node: HTMLElement | null) => {
            observer.current?.disconnect();
            if (!node) return;
            observer.current = new IntersectionObserver(
                (entries) => {
                    if (entries[0]?.isIntersecting) {
                        setDisplayCount((n) => (n < sorted.length ? Math.min(n + 24, sorted.length) : n));
                    }
                },
                { rootMargin: "200px" },
            );
            observer.current.observe(node);
        },
        [sorted.length],
    );

    const visible = useMemo(() => sorted.slice(0, displayCount), [sorted, displayCount]);

    const set = useCallback(<K extends keyof IRosterFilterState>(key: K, value: IRosterFilterState[K]) => setFilters((p) => ({ ...p, [key]: value })), [setFilters]);
    const removeFrom = useCallback((key: ArrayFilterKey, value: string) => setFilters((p) => ({ ...p, [key]: p[key].filter((v) => v !== value) })), [setFilters]);
    const setShared = useCallback(<K extends ArrayFilterKey>(key: K, value: ISharedFilters[K]) => setFilters((p) => ({ ...p, [key]: value })), [setFilters]);
    // Ownership, sort and view mode are scope, not filters, so a clear keeps them.
    // Source counts, chips and clears like the notes select on /operators.
    const clearFilters = useCallback(() => setFilters((p) => ({ ...p, search: "", source: "any", ...EMPTY_SHARED_FILTERS })), [setFilters]);
    const activeFilterCount = countSharedFilters(filters) + (filters.search ? 1 : 0) + (filters.source !== "any" ? 1 : 0);

    return {
        filters,
        set,
        filtersVisible,
        toggleFilters,
        filterOptions,
        removeFrom,
        setShared,
        clearFilters,
        activeFilterCount,
        hasActiveFilters: activeFilterCount > 0,
        toggleSortOrder: () => set("sortOrder", filters.sortOrder === "asc" ? "desc" : "asc"),
        visible,
        totalCount: sorted.length,
        displayCount,
        lastRef,
        pinned,
        pinnedShown: pinnedIndex >= 0,
    };
}
