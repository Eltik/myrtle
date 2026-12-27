import { type UseQueryResult, useMutation, useQueries, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { Button } from "#/components/ui/button";
import { useErrorMessage } from "#/components/ui/error-message";
import { toastManager } from "#/components/ui/toast";
import { useAuth } from "#/hooks/use-auth";
import { countKeysByKind, type ITierEntity, type TierEntityKind, toTierEntity, UNPLACED } from "#/lib/api/tier-entities";
import { type ITierListDetail, publishTierListVersionFn, setTierListFlairFn, setTierListVisibilityFn, tierEntityCatalogueQueryOptions, tierListDetailQueryOptions, tierListFlairsQueryOptions, tierListVersionsQueryOptions } from "#/lib/api/tier-lists";
import { useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { EntitySummary } from "#/types/generated/EntitySummary";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import type { messages as tierListDetailMessages } from "../detail/TierListDetail.messages";
import type { messages as myTierListsMessages } from "../my/MyTierLists.messages";
import { autosaveDelay, clearDraft, DRAFT_WRITE_DELAY_MS, draftOfferKind, editStateFingerprint, type IStoredDraft, readAutosavePreference, readDraft, remapDraftTierIds, restorableDraftState, writeAutosavePreference, writeDraft } from "./autosave";
import { DraftRestoreBanner } from "./DraftRestoreBanner";
import { DragControllerProvider } from "./drag-controller";
import { type AutosaveStatus, EditHero } from "./EditHero";
import type { messages as editHeroMessages } from "./EditHero.messages";
import styles from "./Editor.module.css";
import { EditTierRow } from "./EditTierRow";
import { EntityPool, type IKindCatalogue } from "./EntityPool";
import { PickTierDialog } from "./PickTierDialog";
import { PoolKindsDialog } from "./PoolKindsDialog";
import { PublishingPanel } from "./PublishingPanel";
import { PublishVersionDialog } from "./PublishVersionDialog";
import { type ISaveProgress, saveEdits } from "./save";
import type { messages as saveMessages } from "./save.messages";
import { detailToEditState, diffStates, editReducer, type IEditState, type IEditTier, type IPendingChange, nextFallbackTierColor, offeredKinds, placedEntity, placedEntityKeys } from "./state";
import type { messages as stateMessages } from "./state.messages";
import type { messages } from "./TierListEditor.messages";
import { TierSettingsDialog } from "./TierSettingsDialog";

/** This screen renders its own chrome plus the labels `state.ts` and `save.ts` derive. */
type EditorT = TypedT<typeof messages & typeof stateMessages & typeof saveMessages & typeof myTierListsMessages & typeof editHeroMessages>;

interface ITierListEditorProps {
    slug: string;
}

export function TierListEditor({ slug }: ITierListEditorProps) {
    const { user } = useAuth();
    const queryClient = useQueryClient();

    const gamedataServer = useGamedataServer();
    const { data: detail } = useSuspenseQuery(tierListDetailQueryOptions(slug, gamedataServer));

    if (!detail) return <EditorMissing />;

    const isOwner = Boolean(user && detail.author?.id === user.id);
    const isTierListAdmin = user?.role === "tier_list_admin" || user?.role === "super_admin";
    const isTierListEditor = user?.role === "tier_list_editor";
    const canEditOfficial = detail.listType === "official" && isTierListEditor;
    const canEdit = isOwner || isTierListAdmin || canEditOfficial;
    if (!canEdit) return <EditorForbidden slug={slug} />;

    return <EditorContent slug={slug} detail={detail} queryClient={queryClient} />;
}

/** Auto-save found the list changed on the server since this editor loaded it, and wrote nothing. */
class AutosaveConflictError extends Error {
    constructor() {
        super("The tier list changed since it was loaded");
        this.name = "AutosaveConflictError";
    }
}

interface IEditorContentProps {
    slug: string;
    detail: ITierListDetail;
    queryClient: ReturnType<typeof useQueryClient>;
}

function EditorContent({ slug, detail, queryClient }: IEditorContentProps) {
    const t: EditorT = useT("tierLists");
    const describeError = useErrorMessage();
    // Same server the parent read the detail with, so the optimistic
    // `setQueryData` below targets the entry the page is actually rendering.
    const gamedataServer = useGamedataServer();
    const initial = useMemo(() => detailToEditState(detail), [detail]);
    const [originalState, setOriginalState] = useState<IEditState>(initial);
    const [state, dispatch] = useReducer(editReducer, initial);
    const [editingTier, setEditingTier] = useState<IEditTier | null>(null);
    const [picker, setPicker] = useState<ITierEntity | null>(null);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [saveProgress, setSaveProgress] = useState<ISaveProgress | null>(null);
    const [publishOpen, setPublishOpen] = useState(false);
    const [publishError, setPublishError] = useState<string | null>(null);
    const [kindsOpen, setKindsOpen] = useState(false);
    // Off until the browser's stored choice is read after mount, so the server render and hydration agree.
    const [autosaveOn, setAutosaveOn] = useState(false);
    const [autosaveStatus, setAutosaveStatus] = useState<AutosaveStatus>("idle");
    const [nextSaveAt, setNextSaveAt] = useState<number | null>(null);
    const [draftOffer, setDraftOffer] = useState<IStoredDraft | null>(null);
    const [draftChecked, setDraftChecked] = useState(false);

    // The latest of each, for the save and the page-hide flush, which run outside a render.
    const stateRef = useRef(state);
    stateRef.current = state;
    const originalRef = useRef(originalState);
    originalRef.current = originalState;
    const saveInFlight = useRef(false);
    const lastSaveEndedAt = useRef<number | null>(null);
    /** Draft tiers the running save created, by draft id. */
    const createdTiers = useRef(new Map<string, string>());
    /** Whether the running save reached its first write, after which the server may hold part of it. */
    const wroteAny = useRef(false);
    const listId = detail.id;

    const { data: flairCatalog } = useQuery(tierListFlairsQueryOptions());
    const { data: versions } = useQuery(tierListVersionsQueryOptions(slug, gamedataServer));
    // The kinds the pool offers follow the EDITED state, so a kind ticked in the
    // kinds dialog gets its tab before the list is saved.
    const kinds = useMemo(() => offeredKinds(state), [state]);
    const catalogues = useKindCatalogues(kinds, gamedataServer);
    const flairOptions = useMemo(() => (flairCatalog ?? []).filter((f) => f.isActive), [flairCatalog]);
    const latestVersion = versions && versions.length > 0 ? Math.max(...versions.map((v) => v.version)) : null;
    const nextVersion = (latestVersion ?? 0) + 1;

    const entityByKey = useMemo(() => withCatalogueEntities(state.entityByKey, catalogues), [state.entityByKey, catalogues]);

    const placedKeys = useMemo(() => placedEntityKeys(state), [state]);
    const placedByKind = useMemo(() => countKeysByKind(placedKeys), [placedKeys]);
    const notedKeys = useMemo(() => {
        const set = new Set<string>();
        for (const [id, desc] of Object.entries(state.descriptionByKey)) {
            if (desc.trim()) set.add(id);
        }
        return set;
    }, [state.descriptionByKey]);
    const pendingChanges: IPendingChange[] = useMemo(() => diffStates(originalState, state, t), [originalState, state, t]);
    const findCurrentTierId = useCallback((key: string): string | null => state.tiers.find((t) => t.entityKeys.includes(key))?.id ?? null, [state.tiers]);

    const handlePlace = useCallback(
        (key: string, tierId: string, index: number) => {
            dispatch({ type: "PLACE_ENTITY", key, tierId, index, entity: entityByKey[key] });
        },
        [entityByKey],
    );

    const handleUnplace = useCallback((key: string) => {
        dispatch({ type: "PLACE_ENTITY", key, tierId: null });
    }, []);

    const handleAddTier = useCallback(() => {
        dispatch({ type: "ADD_TIER", name: defaultTierName(state.tiers.length), color: nextFallbackTierColor(state.tiers.length), description: "" });
    }, [state.tiers.length]);

    const handleActivateEntity = useCallback((entity: ITierEntity) => {
        setPicker(entity);
    }, []);

    const handleEntityDescriptionChange = useCallback(
        (description: string) => {
            if (!picker) return;
            dispatch({ type: "SET_ENTITY_DESCRIPTION", key: picker.key, description });
        },
        [picker],
    );

    /** The list as the server holds it now, read past the cache. */
    const fetchFreshDetail = useCallback(() => queryClient.fetchQuery({ ...tierListDetailQueryOptions(slug, gamedataServer), staleTime: 0 }), [queryClient, slug, gamedataServer]);

    const saveMutation = useMutation({
        mutationFn: async ({ auto }: { auto: boolean }) => {
            setSaveError(null);
            const original = originalRef.current;
            const current = stateRef.current;
            createdTiers.current = new Map();
            wroteAny.current = false;
            if (auto) {
                // The backend has no version check, so auto-save looks first: a list that changed
                // since this editor loaded it (another tab, another editor) is left alone.
                const fresh = await fetchFreshDetail();
                if (!fresh || editStateFingerprint(detailToEditState(fresh)) !== editStateFingerprint(original)) throw new AutosaveConflictError();
            }
            await saveEdits({
                slug,
                original,
                current,
                t,
                onProgress: (progress) => {
                    wroteAny.current = true;
                    if (!auto) setSaveProgress(progress);
                },
                onTierCreated: (draftId, realId) => createdTiers.current.set(draftId, realId),
            });
            return current;
        },
        onMutate: ({ auto }) => {
            if (auto) setAutosaveStatus("saving");
        },
        onSuccess: async (saved, { auto }) => {
            setSaveProgress(null);
            await queryClient.invalidateQueries({ queryKey: ["tier-lists"] });
            const fresh = queryClient.getQueryData<ITierListDetail | null>(tierListDetailQueryOptions(slug, gamedataServer).queryKey);
            const savedNow = fresh ? detailToEditState(fresh) : remapDraftTierIds(saved, createdTiers.current);
            const latest = stateRef.current;
            setOriginalState(savedNow);
            // Edits made while the save ran stay, on top of what it wrote; its new tiers keep their real ids.
            dispatch({ type: "RESET", state: latest === saved ? savedNow : remapDraftTierIds(latest, createdTiers.current) });
            setAutosaveStatus(auto ? "saved" : "idle");
            if (auto) return;
            toastManager.add({
                id: `tl-edit-save-${Date.now()}`,
                title: t("edit.toast.savedTitle"),
                description: t("my.toast.updatedBody"),
                type: "success",
            });
        },
        onError: async (err: unknown, { auto }) => {
            setSaveProgress(null);
            if (err instanceof AutosaveConflictError) {
                setAutosaveStatus("conflict");
                toastManager.add({ id: `tl-edit-autosave-conflict-${Date.now()}`, title: t("edit.toast.autosaveConflictTitle"), description: t("edit.toast.autosaveConflictBody"), type: "warning" });
                return;
            }
            const message = describeError(err);
            setSaveError(message);
            if (auto) setAutosaveStatus("failed");
            toastManager.add({
                id: `tl-edit-save-err-${Date.now()}`,
                title: auto ? t("edit.toast.autosaveFailedTitle") : t("edit.toast.saveFailedTitle"),
                description: message,
                type: "error",
            });
            if (!wroteAny.current) return;
            // Part of the save may have landed. Diff the next attempt against what the server
            // holds now, or it would create the same tiers again.
            try {
                const fresh = await fetchFreshDetail();
                if (!fresh) return;
                setOriginalState(detailToEditState(fresh));
                dispatch({ type: "RESET", state: remapDraftTierIds(stateRef.current, createdTiers.current) });
            } catch {
                // Still unreachable: the retry diffs against the old state, as before.
            }
        },
        onSettled: () => {
            saveInFlight.current = false;
            lastSaveEndedAt.current = Date.now();
        },
    });
    const { mutate: runSave } = saveMutation;

    /** One save at a time: the timer, the page-hide flush and the button can all ask at once. */
    const startSave = useCallback(
        (auto: boolean) => {
            if (saveInFlight.current) return;
            saveInFlight.current = true;
            runSave({ auto });
        },
        [runSave],
    );

    const handleSave = useCallback(() => {
        if (!pendingChanges.length) return;
        startSave(false);
    }, [pendingChanges.length, startSave]);

    const isDirty = pendingChanges.length > 0;
    const autosaveArmed = autosaveOn && isDirty && state.title.trim().length > 0 && !saveMutation.isPending && autosaveStatus !== "failed" && autosaveStatus !== "conflict";
    const autosaveArmedRef = useRef(autosaveArmed);
    autosaveArmedRef.current = autosaveArmed;
    // A pending offer keeps its stored draft untouched until it is answered.
    const draftWritable = draftChecked && draftOffer === null;
    const draftWritableRef = useRef(draftWritable);
    draftWritableRef.current = draftWritable;

    // After mount, since storage does not exist in the server render: this browser's
    // auto-save choice, and any draft a previous session left unsaved. A draft is only
    // ever offered; it never replaces what the server sent on its own.
    useEffect(() => {
        setAutosaveOn(readAutosavePreference());
        const stored = readDraft(listId, Date.now());
        if (stored && draftOfferKind(stored, originalRef.current) !== "none") setDraftOffer(stored);
        else if (stored) clearDraft(listId);
        setDraftChecked(true);
    }, [listId]);

    useEffect(() => {
        if (!draftWritable) return;
        if (!isDirty) {
            clearDraft(listId);
            return;
        }
        const timer = window.setTimeout(() => writeDraft(listId, state, originalState, Date.now()), DRAFT_WRITE_DELAY_MS);
        return () => window.clearTimeout(timer);
    }, [draftWritable, isDirty, listId, state, originalState]);

    // biome-ignore lint/correctness/useExhaustiveDependencies: `state` is the trigger, every edit restarts the countdown
    useEffect(() => {
        if (!autosaveArmed) return;
        const now = Date.now();
        const delay = autosaveDelay({ now, lastEditAt: now, lastSaveEndedAt: lastSaveEndedAt.current });
        setNextSaveAt(now + delay);
        const timer = window.setTimeout(() => {
            setNextSaveAt(null);
            if (autosaveArmedRef.current) startSave(true);
        }, delay);
        return () => {
            window.clearTimeout(timer);
            setNextSaveAt(null);
        };
    }, [autosaveArmed, state, startSave]);

    // Leaving the tab or the page: keep the draft now rather than after its delay, and
    // with auto-save on, save now rather than after the debounce. The request may not
    // finish if the page is closing; the draft is what survives that.
    useEffect(() => {
        const flush = () => {
            if (draftWritableRef.current && editStateFingerprint(stateRef.current) !== editStateFingerprint(originalRef.current)) writeDraft(listId, stateRef.current, originalRef.current, Date.now());
            if (autosaveArmedRef.current) startSave(true);
        };
        const onVisibility = () => {
            if (document.visibilityState === "hidden") flush();
        };
        document.addEventListener("visibilitychange", onVisibility);
        window.addEventListener("pagehide", flush);
        return () => {
            document.removeEventListener("visibilitychange", onVisibility);
            window.removeEventListener("pagehide", flush);
            flush();
        };
    }, [listId, startSave]);

    const handleAutosaveToggle = useCallback((next: boolean) => {
        setAutosaveOn(next);
        setAutosaveStatus("idle");
        writeAutosavePreference(next);
    }, []);

    const handleAutosaveRetry = useCallback(() => {
        setAutosaveStatus("idle");
        startSave(true);
    }, [startSave]);

    const handleRestoreDraft = useCallback(() => {
        if (!draftOffer) return;
        dispatch({ type: "RESET", state: restorableDraftState(draftOffer, originalState) });
        setDraftOffer(null);
        setSaveError(null);
    }, [draftOffer, originalState]);

    const handleDiscardDraft = useCallback(() => {
        clearDraft(listId);
        setDraftOffer(null);
    }, [listId]);

    const flairMutation = useMutation({
        mutationFn: (flairId: number | null) => setTierListFlairFn({ data: { slug, flairId } }),
        onSuccess: async (_, flairId) => {
            const next = flairId === null ? null : ((flairCatalog ?? []).find((f) => f.id === flairId) ?? null);
            queryClient.setQueryData<ITierListDetail | null>(tierListDetailQueryOptions(slug, gamedataServer).queryKey, (prev) => (prev ? { ...prev, flair: next } : prev));
            await queryClient.invalidateQueries({ queryKey: ["tier-lists"] });
            toastManager.add({
                id: `tl-flair-${Date.now()}`,
                title: next ? t("edit.toast.flairSetTitle") : t("edit.toast.flairClearedTitle"),
                description: next ? t("edit.toast.flairSetBody", { label: next.label }) : t("edit.toast.flairClearedBody"),
                type: "success",
            });
        },
        onError: (err: unknown) => {
            const message = describeError(err);
            toastManager.add({ id: `tl-flair-err-${Date.now()}`, title: t("edit.toast.flairFailedTitle"), description: message, type: "error" });
        },
    });

    const visibilityMutation = useMutation({
        mutationFn: (isListed: boolean) => setTierListVisibilityFn({ data: { slug, isListed } }),
        onSuccess: async (_, isListed) => {
            queryClient.setQueryData<ITierListDetail | null>(tierListDetailQueryOptions(slug, gamedataServer).queryKey, (prev) => (prev ? { ...prev, isListed } : prev));
            await queryClient.invalidateQueries({ queryKey: ["tier-lists"] });
            toastManager.add({
                id: `tl-visibility-${Date.now()}`,
                title: isListed ? t("edit.toast.publicTitle") : t("edit.toast.hiddenTitle"),
                description: isListed ? t("edit.toast.publicBody") : t("edit.toast.hiddenBody"),
                type: "success",
            });
        },
        onError: (err: unknown) => {
            const message = describeError(err);
            toastManager.add({ id: `tl-visibility-err-${Date.now()}`, title: t("edit.toast.visibilityFailedTitle"), description: message, type: "error" });
        },
    });

    const publishMutation = useMutation({
        mutationFn: (changelog: string) => publishTierListVersionFn({ data: { slug, changelog: changelog.length > 0 ? changelog : null } }),
        onSuccess: async (version) => {
            setPublishError(null);
            setPublishOpen(false);
            await queryClient.invalidateQueries({ queryKey: ["tier-lists", "versions", slug] });
            toastManager.add({
                id: `tl-publish-${Date.now()}`,
                title: t("edit.toast.publishedTitle", { version: version.version }),
                description: version.changelog ? t("edit.toast.publishedWithChangelog") : t("edit.toast.publishedNoChangelog"),
                type: "success",
            });
        },
        onError: (err: unknown) => {
            const message = describeError(err);
            setPublishError(message);
        },
    });

    const publishingDisabledReason = pendingChanges.length > 0 ? t("edit.publishBlocked") : null;
    const canPublish = !publishMutation.isPending && publishingDisabledReason === null;

    const handleOpenPublishDialog = useCallback(() => {
        setPublishError(null);
        setPublishOpen(true);
    }, []);

    const handleClosePublishDialog = useCallback(() => {
        if (publishMutation.isPending) return;
        setPublishOpen(false);
        setPublishError(null);
    }, [publishMutation.isPending]);

    const handlePublish = useCallback(
        (changelog: string) => {
            if (publishMutation.isPending) return;
            publishMutation.mutate(changelog);
        },
        [publishMutation],
    );

    const handleReset = useCallback(() => {
        if (!pendingChanges.length) return;
        dispatch({ type: "RESET", state: originalState });
        setSaveError(null);
        setAutosaveStatus("idle");
    }, [pendingChanges.length, originalState]);

    const handleSaveTierSettings = useCallback(
        (next: { name: string; color: string; description: string }) => {
            if (!editingTier) return;
            dispatch({ type: "UPDATE_TIER", tierId: editingTier.id, ...next });
            setEditingTier(null);
        },
        [editingTier],
    );

    const handleDeleteTier = useCallback(() => {
        if (!editingTier) return;
        dispatch({ type: "DELETE_TIER", tierId: editingTier.id });
        setEditingTier(null);
    }, [editingTier]);

    const handleClearTier = useCallback(() => {
        if (!editingTier) return;
        dispatch({ type: "CLEAR_TIER", tierId: editingTier.id });
        setEditingTier(null);
    }, [editingTier]);

    const handlePickTier = useCallback(
        (tierId: string | null) => {
            if (!picker) return;
            dispatch({ type: "PLACE_ENTITY", key: picker.key, tierId, entity: picker });
        },
        [picker],
    );

    return (
        <DragControllerProvider entityByKey={entityByKey} onPlace={handlePlace} onUnplace={handleUnplace}>
            <div className="min-h-dvh pb-24">
                <EditHero
                    slug={slug}
                    title={state.title}
                    description={state.description}
                    onTitleChange={(title) => dispatch({ type: "SET_META", title, description: state.description })}
                    onDescriptionChange={(description) => dispatch({ type: "SET_META", title: state.title, description })}
                    onSave={handleSave}
                    onReset={handleReset}
                    onAddTier={handleAddTier}
                    pendingChanges={pendingChanges}
                    saving={saveMutation.isPending}
                    saveError={saveError}
                    saveProgress={saveProgress}
                    autosave={{ enabled: autosaveOn, status: autosaveStatus, nextSaveAt, onToggle: handleAutosaveToggle, onRetry: handleAutosaveRetry }}
                />

                {draftOffer && (
                    <div className="page-gutter mt-4 [--page-max:1280px] sm:mt-6">
                        <DraftRestoreBanner savedAt={draftOffer.savedAt} diverged={draftOfferKind(draftOffer, originalState) === "diverged"} onRestore={handleRestoreDraft} onDiscard={handleDiscardDraft} />
                    </div>
                )}

                <div className="page-gutter mt-4 grid gap-4 [--page-max:1280px] sm:mt-6 sm:gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
                    <div className="min-w-0">
                        <section className={styles.board} aria-label={t("edit.board.label", { title: state.title })}>
                            {state.tiers.map((tier, idx) => (
                                <EditTierRow
                                    key={tier.id}
                                    tier={tier}
                                    entities={tier.entityKeys.map((key) => placedEntity(entityByKey, key))}
                                    notedKeys={notedKeys}
                                    canMoveUp={idx > 0}
                                    canMoveDown={idx < state.tiers.length - 1}
                                    onMoveUp={() => dispatch({ type: "MOVE_TIER", tierId: tier.id, direction: "up" })}
                                    onMoveDown={() => dispatch({ type: "MOVE_TIER", tierId: tier.id, direction: "down" })}
                                    onOpenSettings={() => setEditingTier(tier)}
                                    onPlace={handlePlace}
                                    onUnplace={handleUnplace}
                                    onActivateEntity={handleActivateEntity}
                                />
                            ))}
                        </section>
                        {state.tiers.length === 0 && (
                            <div className="mt-3 rounded-2xl border border-border border-dashed bg-muted/20 px-5 py-10 text-center">
                                <p className="m-0 font-medium font-sans text-foreground text-sm">{t("edit.board.emptyTitle")}</p>
                                <p className="mt-1 font-sans text-[12.5px] text-muted-foreground">{t("edit.board.emptyBody")}</p>
                                <Button onClick={handleAddTier} size="sm" className="mt-3">
                                    {t("edit.hero.addTier")}
                                </Button>
                            </div>
                        )}
                    </div>

                    <aside className="flex flex-col gap-3 lg:sticky lg:top-20 lg:h-[calc(100dvh-6rem)] lg:min-h-0">
                        <PublishingPanel
                            flair={detail.flair ? { id: detail.flair.id, label: detail.flair.label, color: detail.flair.color } : null}
                            flairOptions={flairOptions}
                            isListed={detail.isListed ?? true}
                            canPublish={canPublish}
                            publishingDisabledReason={publishingDisabledReason}
                            settingFlair={flairMutation.isPending}
                            settingVisibility={visibilityMutation.isPending}
                            onSetFlair={(flairId) => flairMutation.mutate(flairId)}
                            onSetVisibility={(next) => visibilityMutation.mutate(next)}
                            onOpenPublishDialog={handleOpenPublishDialog}
                        />
                        <EntityPool kinds={kinds} catalogues={catalogues} placedKeys={placedKeys} placedByKind={placedByKind} onUnplace={handleUnplace} onPickerActivate={handleActivateEntity} onEditKinds={() => setKindsOpen(true)} rootClassName="h-[70dvh] lg:h-auto lg:min-h-0 lg:flex-1" />
                    </aside>
                </div>

                <TierSettingsDialog tier={editingTier} canDelete={state.tiers.length > 1} onClose={() => setEditingTier(null)} onSave={handleSaveTierSettings} onDelete={handleDeleteTier} onClear={handleClearTier} />

                <PickTierDialog entity={picker} currentTierId={picker ? findCurrentTierId(picker.key) : null} description={picker ? (state.descriptionByKey[picker.key] ?? "") : ""} tiers={state.tiers} onClose={() => setPicker(null)} onPick={handlePickTier} onDescriptionChange={handleEntityDescriptionChange} />

                <PoolKindsDialog
                    open={kindsOpen}
                    kinds={kinds}
                    placedByKind={placedByKind}
                    onClose={() => setKindsOpen(false)}
                    onApply={(next) => {
                        dispatch({ type: "SET_ENTITY_KINDS", kinds: next });
                        setKindsOpen(false);
                    }}
                />

                <PublishVersionDialog open={publishOpen} publishing={publishMutation.isPending} latestVersion={latestVersion} nextVersion={nextVersion} publishError={publishError} onClose={handleClosePublishDialog} onPublish={handlePublish} />
            </div>
        </DragControllerProvider>
    );
}

/**
 * Each offered kind's catalogue. Not suspended: a newly ticked kind loads
 * inside its own tab instead of blanking the editor.
 */
function useKindCatalogues(kinds: TierEntityKind[], gamedataServer: string): Partial<Record<TierEntityKind, IKindCatalogue>> {
    const combine = useCallback(
        (results: UseQueryResult<EntitySummary[]>[]) => {
            const out: Partial<Record<TierEntityKind, IKindCatalogue>> = {};
            kinds.forEach((kind, i) => {
                const result = results[i];
                out[kind] = {
                    entities: result?.data?.map((summary) => toTierEntity(summary.kind, summary.id, summary, UNPLACED)),
                    status: result?.status ?? "pending",
                    refetch: () => void result?.refetch(),
                };
            });
            return out;
        },
        [kinds],
    );
    return useQueries({ queries: kinds.map((kind) => tierEntityCatalogueQueryOptions(kind, gamedataServer)), combine });
}

/** Every entity a key on the board or in a pool can resolve to: the placed ones as the list holds them, then each catalogue's for keys not placed. */
function withCatalogueEntities(placed: Record<string, ITierEntity>, catalogues: Partial<Record<TierEntityKind, IKindCatalogue>>): Record<string, ITierEntity> {
    const merged = { ...placed };
    for (const catalogue of Object.values(catalogues)) {
        for (const entity of catalogue?.entities ?? []) {
            if (merged[entity.key]) continue;
            merged[entity.key] = entity;
        }
    }
    return merged;
}

/** A new tier's name by how many tiers exist: the letter ladder, then `T8`, `T9`, ... */
const TIER_NAME_LADDER = ["S", "A", "B", "C", "D", "E", "F"];

function defaultTierName(existing: number): string {
    return TIER_NAME_LADDER[existing] ?? `T${existing + 1}`;
}

function EditorMissing() {
    const t: TypedT<typeof messages & typeof tierListDetailMessages> = useT("tierLists");

    return (
        <div className="mx-auto w-[min(720px,calc(100%-2rem))] py-20 text-center">
            <h1 className="m-0 font-bold font-sans text-2xl text-foreground tracking-tight">{t("detail.notFound.title")}</h1>
            <p className="mt-3 font-sans text-muted-foreground text-sm">{t("edit.missing.body")}</p>
            <Button render={<Link to="/tier-lists/my" search={{ sort: "recent", type: "all", view: "grid", q: "" }} />} variant="outline" className="mt-6">
                {t("edit.missing.action")}
            </Button>
        </div>
    );
}

function EditorForbidden({ slug }: { slug: string }) {
    const t: TypedT<typeof messages & typeof sharedMessages> = useT("tierLists");

    return (
        <div className="mx-auto w-[min(720px,calc(100%-2rem))] py-20 text-center">
            <h1 className="m-0 font-bold font-sans text-2xl text-foreground tracking-tight">{t("edit.forbidden.title")}</h1>
            <p className="mt-3 font-sans text-muted-foreground text-sm">{t("edit.forbidden.body")}</p>
            <Button render={<Link to="/tier-lists/$id" params={{ id: slug }} />} variant="outline" className="mt-6">
                {t("common.shared.viewPublicPage")}
            </Button>
        </div>
    );
}
