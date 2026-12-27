import type { ReactNode } from "react";
import { CampIcon, ClassIcon, TeamIcon } from "#/components/operators/list/impl/components/Icons";
import { entityOwner, type ITierEntity, type ITierEntityOf, integratedStrategiesNumber, type TierEntityKind } from "#/lib/api/tier-entities";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { formatProfession, professionLabel, RARITY_HEX_MUTED } from "#/lib/utils";
import type { FacetValue } from "#/types/generated/FacetValue";
import type { StoryCategory } from "#/types/generated/StoryCategory";
import type { OperatorProfession } from "#/types/operators";
import type { messages as sharedMessages } from "../../lib/i18n/shared.messages";
import type { messages as tierOperatorPreviewMessages } from "./detail/TierOperatorPreview.messages";
import type { messages } from "./kinds.messages";
import { factionOptions, nationOptions, operatorFaction, raceOptions } from "./operatorFacets";

// How each kind presents: its names, its tile accent and shape, its hover-card
// detail line, its page, and its pool in the editor. Every tile, pool, dialog
// and hover card asks here instead of switching on the kind. The data side of
// a kind (its fields, art fit and owner) is `KIND_MODELS` in
// `#/lib/api/tier-entities`; its strings are its block in `kinds.messages.ts`.

/** The `t` every definition renders through. */
export type KindT = TypedT<typeof messages & typeof tierOperatorPreviewMessages & typeof sharedMessages>;

/** A site route that takes the entity's id as `$id`. */
export type EntityPageRoute = "/enemies/$id";

export interface IFacetOption {
    value: string;
    /** Visible text, or the tooltip and accessible name when `icon` is set. */
    label: string;
    /** Accessible name when it should differ from `label` (`6 star` for `6★`). */
    ariaLabel?: string;
    icon?: ReactNode;
}

/** One filter row of a kind's pool: toggles over one facet of its entities. */
export interface IKindFacet<K extends TierEntityKind> {
    id: string;
    /** The filter row's label, rendered uppercase. */
    label: string;
    /** Accessible name of the row of toggles. */
    groupLabel: string;
    /** `mono` for short tabular values (stars), `text` for words, `icon` for glyph buttons with tooltips, `menu` for a long list (19 nations, 37 races) in a searchable dropdown. */
    variant: "mono" | "text" | "icon" | "menu";
    /** A `menu` row's prompt while nothing is chosen. */
    placeholder?: string;
    options: IFacetOption[];
    /** The entity's value for this facet; an entity with none never matches a selection. */
    valueOf: (entity: ITierEntityOf<K>) => string | null;
}

export interface IKindPool<K extends TierEntityKind> {
    kicker: string;
    dialogTitle: string;
    searchLabel: string;
    gridLabel: string;
    dropArea: string;
    facets: IKindFacet<K>[];
    /** Strings the search box matches, already in display form. */
    searchTexts: (entity: ITierEntityOf<K>) => (string | null)[];
    /** Pool order. Absent: the catalogue's own order, which the backend sets per kind. */
    compare?: (a: ITierEntityOf<K>, b: ITierEntityOf<K>) => number;
}

export interface IKindDefinition<K extends TierEntityKind> {
    /** `Enemies`: the pool tab and the kinds dialog. */
    plural: (t: KindT) => string;
    /** `Enemy`: tile names and the hover card's kicker. */
    singular: (t: KindT) => string;
    /** The line under the plural in the kinds dialog. */
    description: (t: KindT) => string;
    /** The tile's bottom bar and hover border. Absent: the neutral accent. */
    accent?: (entity: ITierEntityOf<K>) => string;
    /** `wide`: the art is a banner, so the tile spans two square slots of the same grid. */
    shape?: "wide";
    /** The entity's own page on the site, linked from its tile and the tier dialog. */
    page?: EntityPageRoute;
    /** The hover card's line of what kind of thing this is, e.g. `Elite · B1` or `Side Story · Rerun`. */
    detail: (entity: ITierEntityOf<K>, t: KindT) => string[];
    /** The editor pool. `catalogue` is the kind's catalogue, read by filters whose options come from the data (skin brands, Integrated Strategies themes); `labels` names values whose strings live outside this namespace. */
    pool: (t: KindT, catalogue: readonly ITierEntityOf<K>[], labels?: IPoolLabels) => IKindPool<K>;
}

/** Labels a pool reads from another namespace: an operator's race is worded in `operators` (`useOperatorFactLabel`). */
export interface IPoolLabels {
    race: (race: string) => string;
}

/** Without the hook's labels (a test), a race reads as its wire spelling. */
const RAW_POOL_LABELS: IPoolLabels = { race: (race) => race };

export const NEUTRAL_ACCENT = RARITY_HEX_MUTED[1] as string;
const LEADER_ACCENT = "#dc4d56";

const CLASS_OPTIONS: OperatorProfession[] = ["PIONEER", "WARRIOR", "TANK", "SNIPER", "CASTER", "MEDIC", "SUPPORT", "SPECIAL"];
const RARITY_OPTIONS = [6, 5, 4, 3, 2, 1] as const;
const SKILL_SLOTS = [1, 2, 3];
const MODULE_LETTERS = ["X", "Y", "D", "A", "B"];
const EVENT_TYPES = ["SIDESTORY", "MINISTORY", "BRANCHLINE", "NONE"];
/** The library categories in the Stories tab's order. */
const STORY_CATEGORY_ORDER: readonly StoryCategory[] = ["main", "side", "vignette", "is", "reclamation", "sideContent", "record"];
/** The Integrated Strategies item types in the order the type filter lists them; a type the data adds later follows these. */
const IS_ITEM_ORDER = ["theme", "band", "relic", "active_tool", "explore_tool", "capsule", "totem", "fragment", "wrath", "copper"];

function present(...parts: (string | null | undefined)[]): string[] {
    return parts.filter((part): part is string => Boolean(part));
}

/** The distinct non-empty values `read` gives over `entities`, in first-seen order. */
function distinct<E>(entities: readonly E[], read: (entity: E) => string | null): string[] {
    return [...new Set(entities.map(read).filter((value): value is string => Boolean(value)))];
}

/** The pool labels of every kind but the operator: the dialog repeats the kicker, and the drop area is worded for any tile. */
function poolLabels(t: KindT, kicker: string, searchLabel: string, gridLabel: string) {
    return { kicker, dialogTitle: kicker, searchLabel, gridLabel, dropArea: t("edit.pool.dropArea.any") };
}

function classFacet<K extends TierEntityKind>(t: KindT, read: (entity: ITierEntityOf<K>) => string | null): IKindFacet<K> {
    return {
        id: "class",
        label: t("common.shared.class"),
        groupLabel: t("edit.pool.class.group"),
        variant: "icon",
        options: CLASS_OPTIONS.map((c) => ({ value: c, label: formatProfession(c), icon: <ClassIcon profession={c} size={16} /> })),
        valueOf: read,
    };
}

function rarityFacet<K extends TierEntityKind>(t: KindT, read: (entity: ITierEntityOf<K>) => string | null): IKindFacet<K> {
    return {
        id: "rarity",
        label: t("common.shared.rarity"),
        groupLabel: t("edit.pool.rarity.group"),
        variant: "mono",
        options: RARITY_OPTIONS.map((r) => ({ value: String(r), label: `${r}★`, ariaLabel: t("edit.pool.rarity.option", { rarity: r }) })),
        valueOf: read,
    };
}

function enemyLevelLabel(t: KindT, level: ITierEntityOf<"enemy">["level"]): string {
    if (level === "BOSS") return t("entity.enemyLevel.boss");
    if (level === "ELITE") return t("entity.enemyLevel.elite");
    return t("entity.enemyLevel.normal");
}

function factionLevelLabel(t: KindT, level: ITierEntityOf<"faction">["powerLevel"]): string {
    if (level === "group") return t("entity.factionLevel.group");
    if (level === "team") return t("entity.factionLevel.team");
    return t("common.shared.nation");
}

function bondTypeLabel(t: KindT, bondType: ITierEntityOf<"stronghold_bond">["bondType"]): string {
    return bondType === "season" ? t("entity.bondType.season") : t("entity.bondType.regular");
}

/** An Archives shelf's name; an unknown shelf reads as Other. */
function eventTypeLabel(t: KindT, displayType: string): string {
    switch (displayType) {
        case "SIDESTORY":
            return t("entity.eventType.SIDESTORY");
        case "MINISTORY":
            return t("entity.eventType.MINISTORY");
        case "BRANCHLINE":
            return t("entity.eventType.BRANCHLINE");
        default:
            return t("entity.eventType.NONE");
    }
}

/** `Episode 14`; `null` for an episode the data gives no number. */
function episodeLabel(t: KindT, episode: number | null): string | null {
    return episode === null ? null : t("entity.mainStory.episode", { number: episode });
}

/** `IS3` for `rogue_2`; an id that is not a numbered theme reads as itself. */
function isThemeLabel(t: KindT, theme: string): string {
    const n = integratedStrategiesNumber(theme);
    return n === null ? theme : t("entity.isTheme", { number: n });
}

/** An Integrated Strategies item type's name; a type the data adds later reads as its raw id. */
function isItemLabel(t: KindT, itemType: string): string {
    switch (itemType) {
        case "theme":
            return t("edit.pool.theme");
        case "band":
            return t("entity.isItem.band");
        case "relic":
            return t("entity.isItem.relic");
        case "active_tool":
            return t("entity.isItem.active_tool");
        case "explore_tool":
            return t("entity.isItem.explore_tool");
        case "capsule":
            return t("entity.isItem.capsule");
        case "totem":
            return t("entity.isItem.totem");
        case "fragment":
            return t("entity.isItem.fragment");
        case "wrath":
            return t("entity.isItem.wrath");
        case "copper":
            return t("entity.isItem.copper");
        default:
            return itemType;
    }
}

/** Every value of a facet that may hold one or several. */
function facetList(value: FacetValue | undefined): string[] {
    if (value === undefined) return [];
    return typeof value === "string" ? [value] : value;
}

function backgroundTypeLabel(t: KindT, bgType: ITierEntityOf<"background">["bgType"]): string {
    return bgType === "dynamic" ? t("entity.bgType.dynamic") : t("entity.bgType.base");
}

/** A library category's name; a category this build does not know reads as Other. */
function storyCategoryLabel(t: KindT, category: StoryCategory | null): string {
    switch (category) {
        case "main":
            return t("entity.storyCategory.main");
        case "side":
            return t("entity.storyCategory.side");
        case "vignette":
            return t("entity.storyCategory.vignette");
        case "is":
            return t("common.shared.integratedStrategies");
        case "reclamation":
            return t("common.shared.reclamationAlgorithm");
        case "record":
            return t("entity.storyCategory.record");
        default:
            return t("entity.storyCategory.sideContent");
    }
}

/** An Archives picture is an ending (`ENDING_IMAGE`) or an illustration (`IMAGE`, `ROGUE_IMAGE`). */
function archiveTypeOf(e: ITierEntityOf<"archive_pic">): "ending" | "illustration" {
    return e.pictureType === "ENDING_IMAGE" ? "ending" : "illustration";
}

function archiveTypeLabel(t: KindT, type: "ending" | "illustration"): string {
    return type === "ending" ? t("entity.archiveType.ending") : t("entity.archiveType.illustration");
}

/** The stories (or archives) `catalogue` files pictures under, in its own order, each named once. */
function groupOptions(catalogue: readonly (ITierEntityOf<"story_cg"> | ITierEntityOf<"story_scene"> | ITierEntityOf<"archive_pic">)[]): IFacetOption[] {
    const groups = new Map<string, string>();
    for (const e of catalogue) if (e.groupId && !groups.has(e.groupId)) groups.set(e.groupId, e.groupName ?? e.groupId);
    return [...groups].map(([value, label]) => ({ value, label }));
}

/** The story category filter of a story CG or scene pool: the categories `catalogue` has, in the Stories tab's order. */
function storyCategoryFacet<K extends TierEntityKind>(t: KindT, inCatalogue: readonly (StoryCategory | null)[], read: (entity: ITierEntityOf<K>) => string | null): IKindFacet<K> {
    const held = new Set(inCatalogue);
    return {
        id: "category",
        label: t("common.shared.category"),
        groupLabel: t("edit.pool.category.group"),
        variant: "text",
        options: STORY_CATEGORY_ORDER.filter((c) => held.has(c)).map((c) => ({ value: c, label: storyCategoryLabel(t, c) })),
        valueOf: read,
    };
}

/** The story filter of a story CG or scene pool: a dropdown of the stories `catalogue` files pictures under. */
function storyFacet<K extends TierEntityKind>(t: KindT, options: IFacetOption[], read: (entity: ITierEntityOf<K>) => string | null): IKindFacet<K> {
    return {
        id: "story",
        label: t("edit.pool.story"),
        groupLabel: t("edit.pool.story.group"),
        variant: "menu",
        placeholder: t("edit.pool.story.placeholder"),
        options,
        valueOf: read,
    };
}

function spriteSourceLabel(t: KindT, source: ITierEntityOf<"story_sprite">["source"]): string {
    return source === "operator" ? t("common.shared.operator") : t("entity.spriteSource.npc");
}

/** The game prints the `D` module as Delta. */
function moduleLetter(letter: string | null): string | null {
    return letter === "D" ? "Δ" : letter;
}

function skillSlotLabel(t: KindT, slot: number): string {
    return t("entity.skill.slot", { slot });
}

function rarityAccent(rarity: number): string {
    return RARITY_HEX_MUTED[rarity] ?? NEUTRAL_ACCENT;
}

/** Each kind's presentation. Kept in `ALL_ENTITY_KINDS` order, like its strings. */
export const KIND_DEFINITIONS: { [K in TierEntityKind]: IKindDefinition<K> } = {
    operator: {
        plural: (t) => t("entity.kinds.operator"),
        singular: (t) => t("common.shared.operator"),
        description: (t) => t("edit.kinds.desc.operator"),
        accent: (e) => rarityAccent(e.rarity),
        detail: (e) => [professionLabel(e)],
        pool: (t, catalogue, labels = RAW_POOL_LABELS) => ({
            kicker: t("edit.pool.kicker"),
            dialogTitle: t("edit.pool.kicker"),
            searchLabel: t("common.shared.searchOperators"),
            gridLabel: t("edit.pool.gridLabel"),
            dropArea: t("edit.pool.dropArea"),
            facets: [
                rarityFacet(t, (e) => String(e.rarity)),
                classFacet(t, (e) => e.profession),
                {
                    id: "nation",
                    label: t("common.shared.nation"),
                    groupLabel: t("edit.pool.nation.group"),
                    variant: "menu",
                    placeholder: t("edit.pool.nation.placeholder"),
                    options: nationOptions(catalogue).map((o) => ({ ...o, icon: <TeamIcon teamId={o.value} size={18} /> })),
                    valueOf: (e) => e.nationId,
                },
                {
                    id: "faction",
                    label: t("common.shared.faction"),
                    groupLabel: t("edit.pool.faction.group"),
                    variant: "menu",
                    placeholder: t("edit.pool.faction.placeholder"),
                    options: factionOptions(catalogue).map((o) => ({ ...o, icon: <CampIcon groupId={o.value} size={18} /> })),
                    valueOf: operatorFaction,
                },
                {
                    id: "race",
                    label: t("common.shared.race"),
                    groupLabel: t("edit.pool.race.group"),
                    variant: "menu",
                    placeholder: t("edit.pool.race.placeholder"),
                    options: raceOptions(catalogue, labels.race),
                    valueOf: (e) => e.race,
                },
            ],
            searchTexts: (e) => [e.name, e.appellation],
            compare: (a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name),
        }),
    },
    skill: {
        plural: (t) => t("common.shared.skills"),
        singular: (t) => t("common.shared.skill"),
        description: (t) => t("edit.kinds.desc.skill"),
        detail: (e, t) => [...present(e.operatorName), skillSlotLabel(t, e.slot)],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.skill"), t("edit.pool.search.skill"), t("edit.pool.grid.skill")),
            facets: [
                {
                    id: "slot",
                    label: t("edit.pool.slot"),
                    groupLabel: t("edit.pool.slot.group"),
                    variant: "mono",
                    options: SKILL_SLOTS.map((n) => ({ value: String(n), label: `S${n}`, ariaLabel: skillSlotLabel(t, n) })),
                    valueOf: (e) => String(e.slot),
                },
                classFacet(t, (e) => e.profession),
                {
                    id: "sp",
                    label: t("edit.pool.sp"),
                    groupLabel: t("edit.pool.sp.group"),
                    variant: "text",
                    options: [
                        { value: "auto", label: t("edit.pool.sp.auto") },
                        { value: "offensive", label: t("edit.pool.sp.offensive") },
                        { value: "defensive", label: t("edit.pool.sp.defensive") },
                        { value: "passive", label: t("edit.pool.sp.passive") },
                    ],
                    valueOf: (e) => e.spType ?? "passive",
                },
            ],
            searchTexts: (e) => [e.name, e.operatorName],
        }),
    },
    module: {
        plural: (t) => t("common.shared.modules"),
        singular: (t) => t("common.shared.module"),
        description: (t) => t("edit.kinds.desc.module"),
        detail: (e) => {
            const letter = moduleLetter(e.moduleType);
            const code = e.typeCode && letter ? `${e.typeCode}-${letter}` : (letter ?? e.typeCode);
            return present(e.operatorName, code);
        },
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.module"), t("edit.pool.search.module"), t("edit.pool.grid.module")),
            facets: [
                {
                    id: "letter",
                    label: t("edit.pool.type"),
                    groupLabel: t("edit.pool.type.group"),
                    variant: "mono",
                    options: MODULE_LETTERS.map((v) => ({ value: v, label: moduleLetter(v) ?? v })),
                    valueOf: (e) => e.moduleType,
                },
                classFacet(t, (e) => e.profession),
            ],
            searchTexts: (e) => [e.name, e.operatorName, e.typeCode],
        }),
    },
    skin: {
        plural: (t) => t("common.shared.skins"),
        singular: (t) => t("entity.kind.skin"),
        description: (t) => t("edit.kinds.desc.skin"),
        accent: (e) => rarityAccent(e.rarity),
        detail: (e) => present(e.operatorName, e.brand),
        pool: (t, catalogue) => ({
            ...poolLabels(t, t("edit.pool.kicker.skin"), t("edit.pool.search.skin"), t("edit.pool.grid.skin")),
            facets: [
                rarityFacet(t, (e) => String(e.rarity)),
                classFacet(t, (e) => e.profession),
                {
                    id: "brand",
                    label: t("edit.pool.brand"),
                    groupLabel: t("edit.pool.brand.group"),
                    variant: "text",
                    options: distinct(catalogue, (e) => e.brand)
                        .sort((a, b) => a.localeCompare(b))
                        .map((b) => ({ value: b, label: b })),
                    valueOf: (e) => e.brand,
                },
            ],
            searchTexts: (e) => [e.name, e.operatorName, e.brand],
        }),
    },
    class: {
        plural: (t) => t("entity.kinds.class"),
        singular: (t) => t("common.shared.class"),
        description: (t) => t("edit.kinds.desc.class"),
        detail: () => [],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.class"), t("edit.pool.search.class"), t("edit.pool.grid.class")),
            facets: [],
            searchTexts: (e) => [e.name],
        }),
    },
    subclass: {
        plural: (t) => t("entity.kinds.subclass"),
        singular: (t) => t("entity.kind.subclass"),
        description: (t) => t("edit.kinds.desc.subclass"),
        detail: (e) => [professionLabel(e)],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.subclass"), t("edit.pool.search.subclass"), t("edit.pool.grid.subclass")),
            facets: [classFacet(t, (e) => e.profession)],
            searchTexts: (e) => [e.name],
        }),
    },
    faction: {
        plural: (t) => t("entity.kinds.faction"),
        singular: (t) => t("common.shared.faction"),
        description: (t) => t("edit.kinds.desc.faction"),
        detail: (e, t) => [factionLevelLabel(t, e.powerLevel)],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.faction"), t("edit.pool.search.faction"), t("edit.pool.grid.faction")),
            facets: [
                {
                    id: "level",
                    label: t("edit.pool.level"),
                    groupLabel: t("edit.pool.level.group"),
                    variant: "text",
                    options: (["nation", "group", "team"] as const).map((v) => ({ value: v, label: factionLevelLabel(t, v) })),
                    valueOf: (e) => e.powerLevel,
                },
            ],
            searchTexts: (e) => [e.name],
        }),
    },
    enemy: {
        plural: (t) => t("common.shared.enemies"),
        singular: (t) => t("entity.kind.enemy"),
        description: (t) => t("edit.kinds.desc.enemy"),
        accent: (e) => {
            if (e.level === "BOSS") return LEADER_ACCENT;
            if (e.level === "ELITE") return rarityAccent(5);
            return NEUTRAL_ACCENT;
        },
        page: "/enemies/$id",
        detail: (e, t) => [enemyLevelLabel(t, e.level), ...present(e.index)],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.enemy"), t("common.shared.searchEnemies"), t("edit.pool.grid.enemy")),
            facets: [
                {
                    id: "rank",
                    label: t("edit.pool.rank"),
                    groupLabel: t("edit.pool.rank.group"),
                    variant: "text",
                    options: (["NORMAL", "ELITE", "BOSS"] as const).map((v) => ({ value: v, label: enemyLevelLabel(t, v) })),
                    valueOf: (e) => e.level,
                },
            ],
            searchTexts: (e) => [e.name, e.index],
        }),
    },
    event: {
        plural: (t) => t("entity.kinds.event"),
        singular: (t) => t("entity.kind.event"),
        description: (t) => t("edit.kinds.desc.event"),
        shape: "wide",
        detail: (e, t) => [eventTypeLabel(t, e.displayType), ...(e.rerun ? [t("entity.event.rerun")] : [])],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.event"), t("edit.pool.search.event"), t("edit.pool.grid.event")),
            facets: [
                {
                    id: "type",
                    label: t("edit.pool.type"),
                    groupLabel: t("edit.pool.type.group"),
                    variant: "text",
                    options: EVENT_TYPES.map((v) => ({ value: v, label: eventTypeLabel(t, v) })),
                    valueOf: (e) => e.displayType,
                },
                {
                    id: "edition",
                    label: t("edit.pool.edition"),
                    groupLabel: t("edit.pool.edition.group"),
                    variant: "text",
                    options: [
                        { value: "original", label: t("edit.pool.edition.original") },
                        { value: "rerun", label: t("entity.event.rerun") },
                    ],
                    valueOf: (e) => (e.rerun ? "rerun" : "original"),
                },
            ],
            searchTexts: (e) => [e.name],
        }),
    },
    main_story: {
        plural: (t) => t("common.shared.mainStory"),
        singular: (t) => t("entity.kind.main_story"),
        description: (t) => t("edit.kinds.desc.main_story"),
        detail: (e, t) => present(episodeLabel(t, e.episode), e.actName),
        pool: (t, catalogue) => {
            const acts = new Map<number, string>();
            for (const e of catalogue) if (e.act !== null && !acts.has(e.act)) acts.set(e.act, e.actName ?? String(e.act));
            return {
                ...poolLabels(t, t("edit.pool.kicker.main_story"), t("edit.pool.search.main_story"), t("edit.pool.grid.main_story")),
                facets: [
                    {
                        id: "act",
                        label: t("edit.pool.act"),
                        groupLabel: t("edit.pool.act.group"),
                        variant: "text",
                        options: [...acts].sort(([a], [b]) => a - b).map(([value, label]) => ({ value: String(value), label })),
                        valueOf: (e) => (e.act === null ? null : String(e.act)),
                    },
                ],
                searchTexts: (e) => [e.name, episodeLabel(t, e.episode), e.actName],
            };
        },
    },
    integrated_strategies: {
        plural: (t) => t("common.shared.integratedStrategies"),
        singular: (t) => t("common.shared.integratedStrategies"),
        description: (t) => t("edit.kinds.desc.integrated_strategies"),
        detail: (e, t) => (e.itemType === "theme" ? [isThemeLabel(t, e.theme)] : [isThemeLabel(t, e.theme), isItemLabel(t, e.itemType)]),
        pool: (t, catalogue) => {
            const inCatalogue = new Set(distinct(catalogue, (e) => e.itemType));
            const itemTypes = [...IS_ITEM_ORDER.filter((v) => inCatalogue.has(v)), ...[...inCatalogue].filter((v) => !IS_ITEM_ORDER.includes(v))];
            return {
                ...poolLabels(t, t("edit.pool.kicker.integrated_strategies"), t("edit.pool.search.integrated_strategies"), t("edit.pool.grid.integrated_strategies")),
                facets: [
                    {
                        id: "theme",
                        label: t("edit.pool.theme"),
                        groupLabel: t("edit.pool.theme.group"),
                        variant: "mono",
                        options: distinct(catalogue, (e) => e.theme).map((v) => ({ value: v, label: isThemeLabel(t, v) })),
                        valueOf: (e) => e.theme,
                    },
                    {
                        id: "type",
                        label: t("edit.pool.type"),
                        groupLabel: t("edit.pool.type.group"),
                        variant: "text",
                        options: itemTypes.map((v) => ({ value: v, label: isItemLabel(t, v) })),
                        valueOf: (e) => e.itemType,
                    },
                ],
                searchTexts: (e) => [e.name],
            };
        },
    },
    stronghold_bond: {
        plural: (t) => t("entity.kinds.stronghold_bond"),
        singular: (t) => t("entity.kind.stronghold_bond"),
        description: (t) => t("edit.kinds.desc.stronghold_bond"),
        detail: (e, t) => [bondTypeLabel(t, e.bondType)],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.stronghold_bond"), t("edit.pool.search.stronghold_bond"), t("edit.pool.grid.stronghold_bond")),
            facets: [
                {
                    id: "type",
                    label: t("edit.pool.type"),
                    groupLabel: t("edit.pool.type.group"),
                    variant: "text",
                    options: (["season", "regular"] as const).map((v) => ({ value: v, label: bondTypeLabel(t, v) })),
                    valueOf: (e) => e.bondType,
                },
            ],
            searchTexts: (e) => [e.name],
        }),
    },
    story_sprite: {
        plural: (t) => t("entity.kinds.story_sprite"),
        singular: (t) => t("entity.kind.story_sprite"),
        description: (t) => t("edit.kinds.desc.story_sprite"),
        detail: (e, t) => [spriteSourceLabel(t, e.source)],
        pool: (t) => ({
            ...poolLabels(t, t("edit.pool.kicker.story_sprite"), t("edit.pool.search.story_sprite"), t("edit.pool.grid.story_sprite")),
            facets: [
                {
                    id: "source",
                    label: t("edit.pool.source"),
                    groupLabel: t("edit.pool.source.group"),
                    variant: "text",
                    options: (["operator", "npc"] as const).map((v) => ({ value: v, label: spriteSourceLabel(t, v) })),
                    valueOf: (e) => e.source,
                },
            ],
            // The other names the scripts speak a character under: avg_npc_061 is "Maria" and also "Blemishine".
            searchTexts: (e) => [e.name, e.id, ...facetList(e.facets.aliases)],
        }),
    },
    background: {
        plural: (t) => t("entity.kinds.background"),
        singular: (t) => t("entity.kind.background"),
        description: (t) => t("edit.kinds.desc.background"),
        shape: "wide",
        detail: (e, t) => present(backgroundTypeLabel(t, e.bgType), e.obtain),
        pool: (t, catalogue) => ({
            ...poolLabels(t, t("edit.pool.kicker.background"), t("edit.pool.search.background"), t("edit.pool.grid.background")),
            facets: [
                {
                    id: "type",
                    label: t("edit.pool.type"),
                    groupLabel: t("edit.pool.type.group"),
                    variant: "text",
                    options: (["base", "dynamic"] as const).map((v) => ({ value: v, label: backgroundTypeLabel(t, v) })),
                    valueOf: (e) => e.bgType,
                },
                {
                    id: "obtain",
                    label: t("edit.pool.obtain"),
                    groupLabel: t("edit.pool.obtain.group"),
                    variant: "menu",
                    placeholder: t("edit.pool.obtain.placeholder"),
                    // The server's own wording, so the options are whatever the data says.
                    options: distinct(catalogue, (e) => e.obtain).map((v) => ({ value: v, label: v })),
                    valueOf: (e) => e.obtain,
                },
            ],
            searchTexts: (e) => [e.name, e.obtain],
        }),
    },
    story_cg: {
        plural: (t) => t("entity.kinds.story_cg"),
        singular: (t) => t("entity.kind.story_cg"),
        description: (t) => t("edit.kinds.desc.story_cg"),
        shape: "wide",
        detail: (e, t) => [storyCategoryLabel(t, e.category)],
        pool: (t, catalogue) => ({
            ...poolLabels(t, t("edit.pool.kicker.story_cg"), t("edit.pool.search.story_cg"), t("edit.pool.grid.story_cg")),
            facets: [
                storyCategoryFacet(
                    t,
                    catalogue.map((e) => e.category),
                    (e) => e.category,
                ),
                storyFacet(t, groupOptions(catalogue), (e) => e.groupId || null),
            ],
            // A CG has no title: its story's name, or the asset key the scripts name it by.
            searchTexts: (e) => [e.name, e.id],
        }),
    },
    story_scene: {
        plural: (t) => t("entity.kinds.story_scene"),
        singular: (t) => t("entity.kind.story_scene"),
        description: (t) => t("edit.kinds.desc.story_scene"),
        shape: "wide",
        detail: (e, t) => [storyCategoryLabel(t, e.category)],
        pool: (t, catalogue) => ({
            ...poolLabels(t, t("edit.pool.kicker.story_scene"), t("edit.pool.search.story_scene"), t("edit.pool.grid.story_scene")),
            facets: [
                storyCategoryFacet(
                    t,
                    catalogue.map((e) => e.category),
                    (e) => e.category,
                ),
                storyFacet(t, groupOptions(catalogue), (e) => e.groupId || null),
            ],
            // A scene has no title: its story's name, or the asset key the scripts name it by (`bg_corridor`).
            searchTexts: (e) => [e.name, e.id],
        }),
    },
    archive_pic: {
        plural: (t) => t("entity.kinds.archive_pic"),
        singular: (t) => t("entity.kind.archive_pic"),
        description: (t) => t("edit.kinds.desc.archive_pic"),
        shape: "wide",
        detail: (e, t) => [...present(e.groupName), archiveTypeLabel(t, archiveTypeOf(e))],
        pool: (t, catalogue) => ({
            ...poolLabels(t, t("edit.pool.kicker.archive_pic"), t("edit.pool.search.archive_pic"), t("edit.pool.grid.archive_pic")),
            facets: [
                {
                    id: "archive",
                    label: t("edit.pool.archive"),
                    groupLabel: t("edit.pool.archive.group"),
                    variant: "menu",
                    placeholder: t("edit.pool.archive.placeholder"),
                    options: groupOptions(catalogue),
                    valueOf: (e) => e.groupId || null,
                },
                {
                    id: "type",
                    label: t("edit.pool.type"),
                    groupLabel: t("edit.pool.type.group"),
                    variant: "text",
                    options: (["illustration", "ending"] as const).map((v) => ({ value: v, label: archiveTypeLabel(t, v) })),
                    valueOf: archiveTypeOf,
                },
            ],
            searchTexts: (e) => [e.name, e.groupName],
        }),
    },
};

/** A kind's definition, typed for any entity of that kind. The cast joins the two: TypeScript cannot correlate `KIND_DEFINITIONS[kind]` with the entity's own member of the union. */
export function kindDefinition(kind: TierEntityKind): IKindDefinition<TierEntityKind> {
    return KIND_DEFINITIONS[kind] as unknown as IKindDefinition<TierEntityKind>;
}

/** The site page of an entity whose kind has one. */
export function entityPage(entity: ITierEntity): EntityPageRoute | null {
    return entity.resolved ? (KIND_DEFINITIONS[entity.kind].page ?? null) : null;
}

/**
 * The `t` the definitions render through. The i18n extractor binds `t` per
 * file, so this hook's `useT` binding is also what makes every definition's
 * `t("...")` call above count as a use of its key.
 */
export function useKindT(): KindT {
    const t: KindT = useT("tierLists");
    return t;
}

/** The translated labels every kind's tile, hover card, pool and settings read. */
export function useEntityLabels() {
    const t = useKindT();
    return {
        /** `Enemies`, for the pool tabs and the kinds dialog. */
        plural: (kind: TierEntityKind) => KIND_DEFINITIONS[kind].plural(t),
        /** `Enemy`, for tile names and hover cards. */
        singular: (kind: TierEntityKind) => KIND_DEFINITIONS[kind].singular(t),
        description: (kind: TierEntityKind) => KIND_DEFINITIONS[kind].description(t),
        /** One line of what kind of thing this is. Empty for an unresolved placement. */
        detail: (entity: ITierEntity): string[] => (entity.resolved ? kindDefinition(entity.kind).detail(entity, t) : []),
        /** The tile's accessible name: its name and kind, with the owning operator for a skin, module or skill. */
        tileLabel: (entity: ITierEntity): string => {
            if (!entity.resolved) return entity.id;
            const owner = entityOwner(entity);
            const kind = KIND_DEFINITIONS[entity.kind].singular(t);
            return owner ? t("entity.tile.labelOwned", { name: entity.name, owner, kind }) : t("entity.tile.label", { name: entity.name, kind });
        },
        openPage: t("common.shared.openPage"),
    };
}
