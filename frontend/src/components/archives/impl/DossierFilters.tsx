import type * as React from "react";
import { ClassPicker, toggle } from "#/components/operators/list/impl/components/ClassPicker";
import { FilterDropdown } from "#/components/operators/list/impl/components/FilterDropdown";
import { SubProfessionIcon } from "#/components/operators/list/impl/components/Icons";
import type { messages as fieldMessages } from "#/components/operators/list/impl/components/OperatorFilterFields.messages";
import styles from "#/components/operators/list/impl/components/OperatorFilters.module.css";
import { PROFESSION_ORDER, RARITIES } from "#/components/operators/list/impl/constants";
import { FilterChip } from "#/components/ui/filter-chip";
import { Kicker } from "#/components/ui/kicker";
import { Slider } from "#/components/ui/slider";
import { useUnits } from "#/hooks/use-units";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as sharedMessages } from "#/lib/i18n/shared.messages";
import { formatHeightCm } from "#/lib/units/height";
import { cn, professionLabel, rarityInk, rarityToNumber, subProfessionToProfession } from "#/lib/utils";
import { type DossierListKey, type IDossierFilters, type IDossierOptions, INFECTION_ORDER, type IOption, optionLabel, type Range } from "./dossierMatch";
import { type ArchivesT, FactionLogo, INFECTION_KEY } from "./shared";

const STARS = RARITIES.map((r) => rarityToNumber(r));

interface IDossierFilterFieldsProps {
    filters: IDossierFilters;
    options: IDossierOptions;
    /** Rows per infection state, over every dossier. */
    infectionCounts: Map<string, number>;
    onChange: <K extends keyof IDossierFilters>(key: K, value: IDossierFilters[K]) => void;
    t: ArchivesT;
}

/**
 * The Dossiers filter fields, built from the /operators sidebar's own parts
 * (class picker, rarity chips, multi-select dropdowns, tag rows) so the two
 * pages read and behave alike. A field whose values no row carries is left
 * out rather than shown empty.
 */
export function DossierFilterFields({ filters, options, infectionCounts, onChange, t }: IDossierFilterFieldsProps): React.ReactElement {
    const ft: TypedT<typeof fieldMessages & typeof sharedMessages> = useT("operators");
    const units = useUnits();
    const fmt = useFormatters();
    const dropdown = (key: DossierListKey & ("subclasses" | "nations" | "factions" | "races" | "birthplaces"), label: string, placeholder: string, list: IOption[], extra?: Partial<React.ComponentProps<typeof FilterDropdown>>) =>
        list.length === 0 ? null : <FilterDropdown label={label} placeholder={placeholder} options={list.map((o) => o.value)} selected={filters[key]} onChange={(v) => onChange(key, v)} formatOption={optionLabel(list)} {...extra} />;

    return (
        <div className="flex flex-col gap-4.5">
            <div className="flex flex-col gap-4">
                <SectionHead label={ft("filters.section.basic")} />
                <ClassPicker selected={filters.classes} onChange={(v) => onChange("classes", v)} />
                <div className={styles.field}>
                    <div className={styles.fieldLabel}>{ft("common.shared.rarity")}</div>
                    {/* Three across, as on /operators: six across the sidebar leave each chip too
                        narrow for the check mark and the label side by side. */}
                    <div className="grid grid-cols-3 gap-1.5">
                        {STARS.map((r) => (
                            <FilterChip key={r} active={filters.rarities.includes(r)} className="w-full" label={`${r}★`} onSelect={() => onChange("rarities", toggle(filters.rarities, r))} tone={`var(--rarity-${r})`} toneInk={rarityInk(r)} />
                        ))}
                    </div>
                </div>
                <MultiTagRow label={t("dossiers.filter.infection")} options={INFECTION_ORDER.map((s) => ({ value: s, label: t(INFECTION_KEY[s]), count: infectionCounts.get(s) ?? 0 })).filter((o) => o.count > 0)} selected={filters.infection} onChange={(v) => onChange("infection", v as IDossierFilters["infection"])} />
                {options.genders.length > 0 ? <MultiTagRow label={ft("filters.gender")} options={options.genders} selected={filters.genders} onChange={(v) => onChange("genders", v)} /> : null}
            </div>

            <div className="flex flex-col gap-4">
                <SectionHead label={t("dossiers.filter.profile")} />
                <RangeField
                    label={t("dossiers.filter.height")}
                    extent={options.height}
                    value={filters.height}
                    onChange={(v) => onChange("height", v)}
                    format={(lo, hi) => (units === "metric" ? t("dossiers.filter.rangeCm", { min: lo, max: hi }) : t("dossiers.filter.rangeHeight", { min: formatHeightCm(lo, units, fmt.number), max: formatHeightCm(hi, units, fmt.number) }))}
                />
                <RangeField label={t("dossiers.filter.experience")} extent={options.experience} value={filters.experience} onChange={(v) => onChange("experience", v)} format={(lo, hi) => t("dossiers.filter.rangeYears", { min: lo, max: hi })} step={0.5} />
                {dropdown("races", ft("common.shared.race"), ft("filters.race.placeholder"), options.races)}
                {dropdown("birthplaces", ft("filters.birthPlace"), ft("filters.birthPlace.placeholder"), options.birthplaces)}
            </div>

            <div className="flex flex-col gap-4">
                <SectionHead label={ft("filters.section.advanced")} />
                {dropdown("subclasses", ft("filters.archetype"), ft("filters.archetype.placeholder"), options.subclasses, {
                    groupBy: subProfessionToProfession,
                    groupOrder: PROFESSION_ORDER,
                    formatGroup: (p) => professionLabel({ profession: p }),
                    renderOptionIcon: (v) => <SubProfessionIcon subProfession={v} size={18} />,
                })}
                {dropdown("nations", ft("common.shared.nation"), ft("filters.nation.placeholder"), options.nations, { renderOptionIcon: factionIcon })}
                {dropdown("factions", ft("common.shared.faction"), ft("filters.faction.placeholder"), options.factions, { renderOptionIcon: factionIcon })}
            </div>
        </div>
    );
}

function factionIcon(id: string): React.ReactElement {
    return <FactionLogo id={id} className="size-4.5 text-foreground" />;
}

function SectionHead({ label }: { label: string }): React.ReactElement {
    return (
        <div className={styles.sectionHead}>
            <Kicker>{label}</Kicker>
            <span className={styles.line} />
        </div>
    );
}

/** The /operators tag row, any number on at once, each tag with its row count. */
function MultiTagRow({ label, options, selected, onChange }: { label: string; options: readonly IOption[]; selected: readonly string[]; onChange: (v: string[]) => void }): React.ReactElement {
    return (
        <div className={styles.field}>
            <div className={styles.fieldLabel}>{label}</div>
            <div className={styles.tagRow}>
                {options.map((o) => (
                    <FilterChip key={o.value} active={selected.includes(o.value)} count={o.count} label={o.label} onSelect={() => onChange(toggle([...selected], o.value))} />
                ))}
            </div>
        </div>
    );
}

/** A two-thumb range over the rows' own extremes; the full extent is no filter. */
function RangeField({ label, extent, value, onChange, format, step = 1 }: { label: string; extent: Range; value: Range; onChange: (v: Range) => void; format: (lo: number, hi: number) => string; step?: number }): React.ReactElement | null {
    if (!extent) return null;
    const [lo, hi] = value ?? extent;
    return (
        <div className={styles.field}>
            <div className={cn(styles.fieldLabel, "flex items-center justify-between gap-2")}>
                <span>{label}</span>
                <span className={cn("font-mono tabular-nums", value ? "text-primary" : "")}>{format(lo, hi)}</span>
            </div>
            <Slider
                className="px-1 pt-1"
                min={extent[0]}
                max={extent[1]}
                step={step}
                value={[lo, hi]}
                aria-label={label}
                onValueChange={(next) => {
                    if (!Array.isArray(next)) return;
                    const [a, b] = next as readonly number[];
                    onChange(a <= extent[0] && b >= extent[1] ? null : [a, b]);
                }}
            />
        </div>
    );
}
