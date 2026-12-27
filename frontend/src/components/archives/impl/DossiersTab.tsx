import { useQuery } from "@tanstack/react-query";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";
import type * as React from "react";
import { useCallback, useDeferredValue, useMemo, useState } from "react";
import { ActiveFilterChips, type IActiveChip } from "#/components/operators/list/impl/components/ActiveFilterChips";
import { FilterPanel } from "#/components/operators/list/impl/components/FilterPanel";
import { FilterToggleButton } from "#/components/operators/list/impl/components/FilterToggleButton";
import { SearchField } from "#/components/SearchField";
import { Button } from "#/components/ui/button";
import { LoadFailed } from "#/components/ui/load-failed";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { useLocalStorageState } from "#/hooks/use-local-storage-state";
import { useUnits } from "#/hooks/use-units";
import { archiveDossiersQueryOptions } from "#/lib/api/archives";
import { useFormatters, useGamedataServer } from "#/lib/i18n";
import { searchAndRank } from "#/lib/search/fuzzy";
import type { MeasurementUnits } from "#/lib/theme/store";
import { convertHeightText, formatHeightCm } from "#/lib/units/height";
import { cn, professionLabel } from "#/lib/utils";
import type { ArchiveDossier } from "#/types/generated/ArchiveDossier";
import { DossierFilterFields } from "./DossierFilters";
import { buildDossierOptions, countDossierFilters, type DossierListKey, EMPTY_DOSSIER_FILTERS, type IDossierFilters, INFECTION_ORDER, matchesDossier, optionLabel } from "./dossierMatch";
import { type ArchivesT, INFECTION_KEY, rarityColor, TabMessage, useArchivesT } from "./shared";

type SortKey = "name" | "race" | "birthplace" | "height" | "experience" | "infection" | "assimilation" | "stories" | "records" | "links";

/** The pinned first column: opaque so the scrolled cells pass under it, with a hairline on its right edge. */
const STICKY_COL = "sticky left-0 z-1 bg-card shadow-[inset_-1px_0_0_var(--border)]";

/**
 * A free-text cell, capped so one long entry wraps instead of widening its whole column.
 * Cells are `nowrap`, and the 61-character height "35cm (sitting) 75cm (stretching,
 * including tail, approximate)" and a 63-character assimilation note made those two
 * columns mostly blank space on every other row.
 */
function Prose({ children }: { children: string | null | undefined }) {
    return <span className="block max-w-44 whitespace-normal leading-snug">{children ?? ""}</span>;
}

const FILTERS_KEY = "archives:dossiers:filters";
const FILTERS_VISIBLE_KEY = "archives:dossiers:filtersVisible";

/** A stored filter set from an older page shape gets the missing fields filled in. */
function parseFilters(raw: string): IDossierFilters | undefined {
    const v = JSON.parse(raw) as Partial<IDossierFilters> | null;
    return v && typeof v === "object" ? { ...EMPTY_DOSSIER_FILTERS, ...v } : undefined;
}

/** Missing values sort last in both directions. */
function compare(a: ArchiveDossier, b: ArchiveDossier, key: SortKey, desc: boolean): number {
    const pick = (d: ArchiveDossier): string | number | undefined => {
        switch (key) {
            case "name":
                return d.name;
            case "race":
                return d.race;
            case "birthplace":
                return d.birthplace;
            case "height":
                return d.heightCm;
            case "experience":
                return d.combatYears;
            case "infection":
                return INFECTION_ORDER.indexOf(d.infectionState);
            case "assimilation":
                return d.assimilationPct;
            case "stories":
                return d.storyCount;
            case "records":
                return d.recordCount;
            case "links":
                return d.linkCount;
        }
    };
    const x = pick(a);
    const y = pick(b);
    if (x === undefined && y === undefined) return 0;
    if (x === undefined) return 1;
    if (y === undefined) return -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return desc ? -c : c;
}

export function DossiersTab({ onOpenFile }: { onOpenFile: (id: string) => void }): React.ReactElement {
    const t = useArchivesT();
    const f = useFormatters();
    const units = useUnits();
    const server = useGamedataServer();
    const { data, isLoading, isError, refetch } = useQuery(archiveDossiersQueryOptions(server));
    const [query, setQuery] = useState("");
    const deferred = useDeferredValue(query);
    const [filters, setFilters] = useLocalStorageState<IDossierFilters>(FILTERS_KEY, EMPTY_DOSSIER_FILTERS, { parse: parseFilters });
    const [filtersVisible, setFiltersVisible] = useLocalStorageState<boolean>(FILTERS_VISIBLE_KEY, false, {
        parse: (raw) => raw === "1",
        serialize: (v) => (v ? "1" : "0"),
    });
    const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "name", desc: false });

    const all = useMemo(() => data?.dossiers ?? [], [data]);
    const options = useMemo(() => buildDossierOptions(all), [all]);
    const infectionCounts = useMemo(() => {
        const m = new Map<string, number>();
        for (const d of all) m.set(d.infectionState, (m.get(d.infectionState) ?? 0) + 1);
        return m;
    }, [all]);
    const setFilter = useCallback(<K extends keyof IDossierFilters>(key: K, value: IDossierFilters[K]) => setFilters((prev) => ({ ...prev, [key]: value })), [setFilters]);
    const clearFilters = useCallback(() => setFilters(EMPTY_DOSSIER_FILTERS), [setFilters]);
    const activeCount = countDossierFilters(filters);
    const chips = useMemo(() => dossierChips(filters, options, setFilter, t, units, f.number), [filters, options, setFilter, t, units, f.number]);

    const rows = useMemo(() => {
        const list = all.filter((d) => matchesDossier(d, filters));
        if (deferred.trim()) {
            return searchAndRank(deferred, list, (d) => ({ name: d.name })).map((s) => s.item);
        }
        return [...list].sort((a, b) => compare(a, b, sort.key, sort.desc) || a.name.localeCompare(b.name));
    }, [all, filters, deferred, sort]);

    if (isError) return <LoadFailed message={t("page.error")} onRetry={() => void refetch()} />;

    const header = (key: SortKey, label: string, className?: string) => {
        const active = sort.key === key;
        return (
            <TableHead className={className} aria-sort={active ? (sort.desc ? "descending" : "ascending") : "none"}>
                <Button
                    variant="ghost"
                    size="xs"
                    aria-label={t("dossiers.sortBy", { column: label })}
                    className={cn("-mx-2 font-mono font-semibold text-[10.5px] uppercase tracking-[0.12em] sm:text-[10.5px]", active ? "text-primary" : "text-muted-foreground hover:text-foreground")}
                    onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : false }))}
                >
                    {label}
                    {active ? sort.desc ? <ArrowDownIcon aria-hidden className="size-3" /> : <ArrowUpIcon aria-hidden className="size-3" /> : null}
                </Button>
            </TableHead>
        );
    };

    return (
        <div className="relative flex items-start">
            <FilterPanel collapsed={!filtersVisible} onToggle={() => setFiltersVisible((v) => !v)} hasActiveFilters={activeCount > 0} onClearAll={clearFilters} activeFilterCount={activeCount} ariaLabel={t("dossiers.filter.aria")}>
                <DossierFilterFields filters={filters} options={options} infectionCounts={infectionCounts} onChange={setFilter} t={t} />
            </FilterPanel>

            <div className="flex min-w-0 flex-1 flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                    <FilterToggleButton visible={filtersVisible} onToggle={() => setFiltersVisible((v) => !v)} activeCount={activeCount} />
                    <SearchField value={query} onChange={setQuery} placeholder={t("dossiers.search")} label={t("dossiers.search")} className="h-9 min-w-56 flex-1 sm:max-w-115" />
                    <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{t("dossiers.count", { shown: f.number(rows.length), total: f.number(all.length) })}</span>
                </div>

                <ActiveFilterChips chips={chips} onClearAll={clearFilters} />

                {isLoading ? (
                    <TabMessage>{t("page.loading")}</TabMessage>
                ) : (
                    <div className="overflow-x-auto rounded-2xl border border-border bg-card">
                        <Table className="min-w-[880px]">
                            <TableHeader>
                                <TableRow>
                                    {/* The name column stays put while the other nine scroll under it: on a phone the table is 880 px in a 343 px box. */}
                                    {header("name", t("dossiers.col.operator"), STICKY_COL)}
                                    {header("race", t("dossiers.col.race"))}
                                    {header("birthplace", t("dossiers.col.birthplace"))}
                                    {header("height", t("dossiers.col.height"))}
                                    {header("experience", t("dossiers.col.experience"))}
                                    {header("infection", t("dossiers.col.infection"))}
                                    {header("assimilation", t("dossiers.col.assimilation"))}
                                    {header("stories", t("dossiers.col.stories"), "text-right")}
                                    {header("records", t("dossiers.col.records"), "text-right")}
                                    {header("links", t("dossiers.col.links"), "text-right")}
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {rows.length === 0 ? (
                                    <TableRow>
                                        <TableCell colSpan={10} className="py-8 text-center text-muted-foreground">
                                            {t("dossiers.empty")}
                                        </TableCell>
                                    </TableRow>
                                ) : (
                                    rows.map((d) => (
                                        <TableRow key={d.id} className="cursor-pointer" onClick={() => onOpenFile(d.id)}>
                                            <TableCell className={STICKY_COL}>
                                                <button type="button" className="flex cursor-pointer items-center gap-2 text-left" onClick={() => onOpenFile(d.id)}>
                                                    <span className="relative size-6 shrink-0 overflow-hidden rounded-sm border-b-2 bg-muted text-[10px] leading-6" style={{ borderBottomColor: rarityColor(d.rarity) }}>
                                                        <OperatorAvatar charId={d.id} name={d.name} server={server} />
                                                    </span>
                                                    <span className="font-medium text-foreground">{d.name}</span>
                                                </button>
                                            </TableCell>
                                            <TableCell className="text-muted-foreground">
                                                <Prose>{d.race}</Prose>
                                            </TableCell>
                                            <TableCell className="text-muted-foreground">
                                                <Prose>{d.birthplace}</Prose>
                                            </TableCell>
                                            <TableCell className="tabular-nums">
                                                <Prose>{d.height ? convertHeightText(d.height, units) : d.height}</Prose>
                                            </TableCell>
                                            <TableCell>
                                                <Prose>{d.combatExperience}</Prose>
                                            </TableCell>
                                            <TableCell className={cn(d.infectionState === "infected" && "text-destructive-foreground")}>{t(INFECTION_KEY[d.infectionState])}</TableCell>
                                            <TableCell className="tabular-nums">
                                                <Prose>{d.assimilation}</Prose>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">{d.storyCount > 0 ? f.number(d.storyCount) : ""}</TableCell>
                                            <TableCell className="text-right tabular-nums">{d.recordCount > 0 ? f.number(d.recordCount) : ""}</TableCell>
                                            <TableCell className="text-right tabular-nums">{d.linkCount > 0 ? f.number(d.linkCount) : ""}</TableCell>
                                        </TableRow>
                                    ))
                                )}
                            </TableBody>
                        </Table>
                    </div>
                )}
            </div>
        </div>
    );
}

/** One chip per active pick, named as the filter shows it; its x clears just that pick. */
function dossierChips(f: IDossierFilters, o: ReturnType<typeof buildDossierOptions>, set: <K extends keyof IDossierFilters>(key: K, value: IDossierFilters[K]) => void, t: ArchivesT, units: MeasurementUnits, formatNumber: (n: number) => string): IActiveChip[] {
    const chips: IActiveChip[] = [];
    const list = <K extends DossierListKey>(key: K, label: (v: IDossierFilters[K][number]) => string) => {
        const picked = f[key] as IDossierFilters[K][number][];
        for (const v of picked) {
            chips.push({ key: `${key}-${v}`, label: label(v), onRemove: () => set(key, picked.filter((x) => x !== v) as IDossierFilters[K]) });
        }
    };
    list("classes", (v) => professionLabel({ profession: v }));
    list("rarities", (v) => `${v}★`);
    list("infection", (v) => t(INFECTION_KEY[v]));
    list("genders", optionLabel(o.genders));
    list("races", (v) => v);
    list("birthplaces", (v) => v);
    list("subclasses", optionLabel(o.subclasses));
    list("nations", optionLabel(o.nations));
    list("factions", optionLabel(o.factions));
    if (f.height) {
        const [lo, hi] = f.height;
        const label = units === "metric" ? t("dossiers.chip.height", { min: lo, max: hi }) : t("dossiers.chip.heightRange", { min: formatHeightCm(lo, units, formatNumber), max: formatHeightCm(hi, units, formatNumber) });
        chips.push({ key: "height", label, onRemove: () => set("height", null) });
    }
    if (f.experience) chips.push({ key: "experience", label: t("dossiers.chip.experience", { min: f.experience[0], max: f.experience[1] }), onRemove: () => set("experience", null) });
    return chips;
}
