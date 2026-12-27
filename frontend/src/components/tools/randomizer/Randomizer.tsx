import { useQuery } from "@tanstack/react-query";
import * as React from "react";
import { LoadFailed } from "#/components/ui/load-failed";
import { useAuth } from "#/hooks/use-auth";
import { useLocalStorageState } from "#/hooks/use-local-storage-state";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { recruitmentDataQueryOptions } from "#/lib/api/recruitment";
import { activitiesQueryOptions, retroActsQueryOptions, stagesQueryOptions, userStageClearsQueryOptions, zonesQueryOptions } from "#/lib/api/stages";
import { browseTierListsQueryOptions, tierListDetailQueryOptions } from "#/lib/api/tier-lists";
import { userRosterQueryOptions } from "#/lib/api/user";
import { useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { ACQUISITION_FILTERS, needsRecruitPool } from "#/lib/operators/acquisition";
import type { IStage } from "#/types/stages";
import type { messages as birthdaysMessages } from "../birthdays/Birthdays.messages";
import { buildActivityLookup } from "./impl/activity-lookup";
import { BriefingHero } from "./impl/components/BriefingHero";
import type { messages as briefingHeroMessages } from "./impl/components/BriefingHero.messages";
import { EmptyState } from "./impl/components/EmptyState";
import { ModifierSlab } from "./impl/components/ModifierSlab";
import { SettingsSheet } from "./impl/components/SettingsSheet";
import { SquadSlab } from "./impl/components/SquadSlab";
import { StageSlab } from "./impl/components/StageSlab";
import { DEFAULT_SETTINGS, SETTINGS_VERSION, STORAGE_KEY_SETTINGS } from "./impl/constants";
import { buildTierIndex, officialTierChoices, resolveTierListSlug, tierFilterNarrows } from "./impl/tier-filter";
import type { IChallenge, IRandomizerOperator, IRandomizerSettings } from "./impl/types";
import { applyProfileGate, buildRosterIndex, filterPlayableStages, isChallengeAllowed, pickRandomChallenge, pickRandomSquad, pickRandomStage, selectAvailableOperators, selectAvailableStages, toRandomizerOperator } from "./impl/utils";
import type { messages } from "./Randomizer.messages";

const ROSTER_STORAGE_KEY = "randomizer-roster-v4";

interface IPersistedSettings extends IRandomizerSettings {
    _version?: number;
}

/** Fills any setting added since the save with its default, and drops the version stamp. */
function migrateSettings(saved: IPersistedSettings): IRandomizerSettings {
    const { _version: _, ...rest } = saved;
    const merged = { ...DEFAULT_SETTINGS, ...rest } satisfies IRandomizerSettings;
    // A source this build does not offer reads as no source filter, not as an empty pool.
    return ACQUISITION_FILTERS.includes(merged.acquisition) ? merged : { ...merged, acquisition: "any" };
}

/**
 * `null` is a stored value of its own ("never pruned"), so it round-trips;
 * anything else that is not an array is malformed and keeps the initial value.
 * The hook already keeps the initial value when `JSON.parse` throws.
 */
function parseRosterSelection(raw: string): string[] | null | undefined {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed === null) return null;
    return Array.isArray(parsed) ? (parsed as string[]) : undefined;
}

export function Randomizer(): React.ReactElement {
    const t: TypedT<typeof messages & typeof birthdaysMessages & typeof briefingHeroMessages> = useT("tools");
    const { user, isAuthenticated } = useAuth();
    const hasProfile = isAuthenticated;
    const uid = user?.uid ?? null;

    const server = useGamedataServer();
    const operatorsQuery = useQuery(operatorsIndexQueryOptions(server));
    const stagesQuery = useQuery(stagesQueryOptions(server));
    const zonesQuery = useQuery(zonesQueryOptions(server));
    const activitiesQuery = useQuery(activitiesQueryOptions(server));
    const retroActsQuery = useQuery(retroActsQueryOptions(server));
    const rosterQuery = useQuery({ ...userRosterQueryOptions(uid ?? ""), enabled: !!uid });
    const stageClearsQuery = useQuery(userStageClearsQueryOptions(uid));
    const operatorsIndex = operatorsQuery.data ?? [];
    const stages = stagesQuery.data ?? [];
    const zones = zonesQuery.data ?? [];
    const activities = activitiesQuery.data ?? [];
    const retroActs = retroActsQuery.data ?? [];
    const rosterEntries = rosterQuery.data;
    const stageClears = stageClearsQuery.data;

    const activityLookup = React.useMemo(() => buildActivityLookup(activities, retroActs), [activities, retroActs]);

    const randomizerOperators = React.useMemo<IRandomizerOperator[]>(
        () =>
            operatorsIndex
                .filter((op) => op.profession !== "TOKEN" && op.profession !== "TRAP")
                .map(toRandomizerOperator)
                .filter((op): op is IRandomizerOperator => op !== null),
        [operatorsIndex],
    );

    const playableStages = React.useMemo(() => filterPlayableStages(stages, activityLookup), [stages, activityLookup]);
    const rosterIndex = React.useMemo(() => buildRosterIndex(hasProfile ? rosterEntries : null), [hasProfile, rosterEntries]);
    const zoneById = React.useMemo(() => new Map(zones.map((z) => [z.zoneId, z])), [zones]);

    const [persisted, setPersisted] = useLocalStorageState<IPersistedSettings>(STORAGE_KEY_SETTINGS, { ...DEFAULT_SETTINGS, _version: SETTINGS_VERSION });
    const hasStageClears = stageClears != null;
    const settings = React.useMemo(() => applyProfileGate(migrateSettings(persisted), { hasProfile, hasStageClears }), [persisted, hasProfile, hasStageClears]);
    const updateSettings = React.useCallback((next: Partial<IRandomizerSettings>) => setPersisted((prev) => ({ ...migrateSettings(prev), ...next, _version: SETTINGS_VERSION })), [setPersisted]);

    // `null` = never pruned, so every operator; any array (even empty) is the user's pick.
    const [rosterStored, setRosterStored] = useLocalStorageState<string[] | null>(ROSTER_STORAGE_KEY, null, { parse: parseRosterSelection });
    const effectiveRosterSet = React.useMemo(() => {
        if (rosterStored === null) return new Set(randomizerOperators.map((op) => op.id));
        return new Set(rosterStored);
    }, [rosterStored, randomizerOperators]);
    const setRosterSelection = React.useCallback((next: Set<string>) => setRosterStored(Array.from(next)), [setRosterStored]);
    const resetRosterSelection = React.useCallback(() => setRosterStored(null), [setRosterStored]);

    // Tier filter: a stored slug that no longer names an official list reads as none,
    // and until the list loads (or if it fails) the filter stays off rather than emptying the pool.
    const { data: tierLists } = useQuery(browseTierListsQueryOptions(server));
    const tierChoices = React.useMemo(() => officialTierChoices(tierLists), [tierLists]);
    const tierListSlug = resolveTierListSlug(settings.tierListSlug, tierChoices);
    const tierListQuery = useQuery({ ...tierListDetailQueryOptions(tierListSlug ?? "", server), enabled: tierListSlug !== null });
    const tierListDetail = tierListSlug !== null ? (tierListQuery.data ?? null) : null;
    const tierIndex = React.useMemo(() => (tierListDetail ? buildTierIndex(tierListDetail) : null), [tierListDetail]);
    const tierFilter = React.useMemo(
        () => ({
            choices: tierChoices,
            slug: tierListSlug,
            index: tierIndex,
            loading: tierListSlug !== null && tierListQuery.isLoading,
            narrowingTitle: tierFilterNarrows(tierIndex, settings.deselectedTierIds) ? (tierListDetail?.title ?? null) : null,
        }),
        [tierChoices, tierListSlug, tierIndex, tierListQuery.isLoading, settings.deselectedTierIds, tierListDetail],
    );

    // The recruitment pool loads only once the source filter reads it.
    const recruitmentQuery = useQuery({ ...recruitmentDataQueryOptions(server), enabled: needsRecruitPool(settings.acquisition) });
    const recruitment = recruitmentQuery.data;

    // Every query here defaults to an empty list, so a failure would otherwise read as an empty
    // pool ("0 operators available") with nothing saying why. The tier-list queries are left out:
    // a failure there already turns the tier filter off, which widens the pool instead.
    const poolQueries = [operatorsQuery, stagesQuery, zonesQuery, activitiesQuery, retroActsQuery, rosterQuery, stageClearsQuery, recruitmentQuery];
    const failedPoolQueries = poolQueries.filter((q) => q.isError);
    const retryPool = () => {
        for (const q of failedPoolQueries) void q.refetch();
    };
    const recruitable = React.useMemo(() => new Set((recruitment?.operators ?? []).map((op) => op.id)), [recruitment]);

    // Mirrors every operator-tab constraint, so the roster picker only lists what can be drawn.
    const rosterPickerOperators = React.useMemo(() => selectAvailableOperators(randomizerOperators, settings, rosterIndex, tierIndex, recruitable), [randomizerOperators, settings, rosterIndex, tierIndex, recruitable]);
    const availableOperators = React.useMemo(() => rosterPickerOperators.filter((op) => effectiveRosterSet.has(op.id)), [rosterPickerOperators, effectiveRosterSet]);

    const availableStages = React.useMemo(() => selectAvailableStages(playableStages, zones, settings, stageClears ?? null, activityLookup), [playableStages, zones, settings, stageClears, activityLookup]);

    const [rolledStage, setRolledStage] = React.useState<IStage | null>(null);
    const [rolledSquad, setRolledSquad] = React.useState<IRandomizerOperator[]>([]);
    const [rolledChallenge, setRolledChallenge] = React.useState<IChallenge | null>(null);
    const [rollSeq, setRollSeq] = React.useState(0);

    const [settingsOpen, setSettingsOpen] = React.useState(false);

    // Turning a kind of modifier off hides one already rolled, and the squad reroll stops honouring its filter.
    const activeChallenge = rolledChallenge && isChallengeAllowed(rolledChallenge, settings) ? rolledChallenge : null;

    const hasResult = rolledStage !== null || rolledSquad.length > 0 || activeChallenge !== null;
    const canRoll = availableOperators.length > 0 && availableStages.length > 0;

    const resolveSquadPool = React.useCallback(
        (challenge: IChallenge | null): IRandomizerOperator[] => {
            if (!challenge || challenge.type !== "SQUAD_FILTER") return availableOperators;
            return availableOperators.filter(challenge.filter);
        },
        [availableOperators],
    );

    const pickChallenge = React.useCallback(
        (stage: IStage | null) => (stage && settings.rollModifiers ? pickRandomChallenge({ stage, operators: availableOperators, squadSize: settings.squadSize, allowSquadFilters: settings.allowSquadModifiers }) : null),
        [availableOperators, settings.rollModifiers, settings.allowSquadModifiers, settings.squadSize],
    );

    const rollStage = React.useCallback(() => setRolledStage(pickRandomStage(availableStages)), [availableStages]);
    const rollSquad = React.useCallback(() => {
        const pool = resolveSquadPool(activeChallenge);
        setRolledSquad(pickRandomSquad(pool, settings.squadSize, settings.allowDuplicates));
    }, [resolveSquadPool, activeChallenge, settings.squadSize, settings.allowDuplicates]);
    const rollChallenge = React.useCallback(() => {
        const picked = pickChallenge(rolledStage);
        if (!picked) return;
        setRolledChallenge(picked.challenge);
        if (picked.challenge.type === "SQUAD_FILTER") {
            setRolledSquad(pickRandomSquad(resolveSquadPool(picked.challenge), settings.squadSize, settings.allowDuplicates));
        }
    }, [pickChallenge, rolledStage, settings.squadSize, settings.allowDuplicates, resolveSquadPool]);

    const rollAll = React.useCallback(() => {
        const stage = pickRandomStage(availableStages);
        const picked = pickChallenge(stage);
        const squadPool = picked?.filteredOperators ?? availableOperators;

        setRolledStage(stage);
        setRolledChallenge(picked?.challenge ?? null);
        setRolledSquad(pickRandomSquad(squadPool, settings.squadSize, settings.allowDuplicates));
        setRollSeq((n) => n + 1);
    }, [availableStages, availableOperators, pickChallenge, settings.squadSize, settings.allowDuplicates]);

    const reset = React.useCallback(() => {
        setRolledStage(null);
        setRolledSquad([]);
        setRolledChallenge(null);
    }, []);

    return (
        <div className="page-shell [--page-max:1320px]">
            <BriefingHero
                breadcrumb={[t("birthdays.breadcrumb.tools"), t("randomizer.hero.title")]}
                operatorsAvailable={availableOperators.length}
                operatorsRoster={effectiveRosterSet.size}
                stagesAvailable={availableStages.length}
                hasResult={hasResult}
                canRoll={canRoll}
                onRollAll={rollAll}
                onReset={reset}
                onOpenSettings={() => setSettingsOpen(true)}
            />

            <div className="mt-6 flex flex-col gap-3 sm:gap-4" key={rollSeq}>
                {failedPoolQueries.length > 0 ? <LoadFailed message={t("randomizer.loadError")} onRetry={retryPool} /> : !hasResult && <EmptyState />}
                {rolledStage && <StageSlab stage={rolledStage} zone={zoneById.get(rolledStage.zoneId)} lookup={activityLookup} onReroll={rollStage} />}
                {rolledSquad.length > 0 && <SquadSlab operators={rolledSquad} squadSize={settings.squadSize} onReroll={rollSquad} />}
                {activeChallenge && <ModifierSlab challenge={activeChallenge} onReroll={rollChallenge} />}
            </div>

            <SettingsSheet
                open={settingsOpen}
                onOpenChange={setSettingsOpen}
                settings={settings}
                onChange={updateSettings}
                allOperators={randomizerOperators}
                rosterPickerOperators={rosterPickerOperators}
                rosterSelection={effectiveRosterSet}
                rosterIsExplicit={rosterStored !== null}
                onRosterChange={setRosterSelection}
                onRosterReset={resetRosterSelection}
                rosterIndex={rosterIndex}
                hasProfile={hasProfile}
                tierFilter={tierFilter}
                stages={playableStages}
                zones={zones}
                activityLookup={activityLookup}
                stageClears={stageClears ?? null}
            />
        </div>
    );
}
