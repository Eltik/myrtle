import { Link } from "@tanstack/react-router";
import { CheckIcon, ExternalLinkIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { useId } from "react";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "#/components/ui/breadcrumb";
import { Button } from "#/components/ui/button";
import { Field, FieldLabel } from "#/components/ui/field";
import { Input } from "#/components/ui/input";
import { Kicker } from "#/components/ui/kicker";
import { Label } from "#/components/ui/label";
import { MarkdownEditor } from "#/components/ui/markdown-editor";
import { Switch } from "#/components/ui/switch";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import { LIST_DESCRIPTION_MAX as DESC_MAX, LIST_NAME_MAX as TITLE_MAX } from "../shared";
import type { messages } from "./EditHero.messages";
import type { messages as pickTierDialogMessages } from "./PickTierDialog.messages";
import type { IPendingChange } from "./state";
import { useCountdownSeconds } from "./useCountdownSeconds";

/** Where auto-save stands. `failed` and `conflict` hold it until the author acts. */
export type AutosaveStatus = "idle" | "saving" | "saved" | "failed" | "conflict";

interface IAutosaveControls {
    enabled: boolean;
    status: AutosaveStatus;
    /** When the pending auto-save starts, in ms since the epoch. Null when none is scheduled. */
    nextSaveAt: number | null;
    onToggle: (next: boolean) => void;
    onRetry: () => void;
}

interface IEditHeroProps {
    slug: string;
    title: string;
    description: string;
    onTitleChange: (next: string) => void;
    onDescriptionChange: (next: string) => void;
    onSave: () => void;
    onReset: () => void;
    onAddTier: () => void;
    pendingChanges: IPendingChange[];
    saving: boolean;
    saveError: string | null;
    saveProgress: { step: number; total: number; label: string } | null;
    autosave: IAutosaveControls;
}

export function EditHero({ slug, title, description, onTitleChange, onDescriptionChange, onSave, onReset, onAddTier, pendingChanges, saving, saveError, saveProgress, autosave }: IEditHeroProps) {
    const t: TypedT<typeof messages & typeof pickTierDialogMessages & typeof sharedMessages> = useT("tierLists");
    const titleId = useId();
    const descId = useId();
    const autosaveHintId = useId();
    const isDirty = pendingChanges.length > 0;
    const trimmedTitle = title.trim();
    const titleValid = trimmedTitle.length > 0;

    return (
        <header className="border-border/60 border-b bg-linear-to-b from-card/40 to-transparent">
            <div className="page-gutter pt-5 pb-6 [--page-max:1280px] sm:pt-8 sm:pb-7">
                <Breadcrumb className="mb-3">
                    <BreadcrumbList className="text-xs">
                        <BreadcrumbItem>
                            <BreadcrumbLink render={<Link to="/tier-lists/my" search={{ sort: "recent", type: "all", view: "grid", q: "" }} />}>{t("edit.hero.breadcrumbMine")}</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink render={<Link to="/tier-lists/$id" params={{ id: slug }} />}>{title || t("edit.hero.breadcrumbUntitled")}</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage className="font-medium">{t("edit.hero.breadcrumbEdit")}</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>

                <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
                    <div className="min-w-0 flex-1">
                        <Kicker className="mb-2.5">{t("edit.hero.kicker")}</Kicker>

                        <div className="mt-1 flex flex-col gap-3">
                            <Field>
                                <FieldLabel htmlFor={titleId} className="sr-only">
                                    {t("edit.hero.titleLabel")}
                                </FieldLabel>
                                <Input
                                    id={titleId}
                                    value={title}
                                    onChange={(e) => onTitleChange((e.target as HTMLInputElement).value.slice(0, TITLE_MAX))}
                                    placeholder={t("edit.hero.titlePlaceholder")}
                                    size="lg"
                                    aria-invalid={!titleValid || undefined}
                                    className="font-bold text-2xl sm:text-3xl [&_input]:font-sans [&_input]:tracking-tight"
                                />
                            </Field>

                            <Field>
                                <FieldLabel htmlFor={descId} className="sr-only">
                                    {t("common.shared.description")}
                                </FieldLabel>
                                <MarkdownEditor id={descId} value={description} onChange={onDescriptionChange} placeholder={t("edit.hero.descriptionPlaceholder")} rows={4} maxLength={DESC_MAX} showHint={false} />
                            </Field>

                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10.5px] text-muted-foreground">
                                <span className="tabular-nums">
                                    <span className="text-foreground">{title.length}</span> {t("edit.hero.titleCounter", { max: TITLE_MAX })}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="tabular-nums">
                                    <span className="text-foreground">{description.length}</span> {t("edit.hero.descriptionCounter", { max: DESC_MAX })}
                                </span>
                            </div>
                        </div>
                    </div>

                    <div className="flex w-full shrink-0 flex-col gap-3 lg:w-72">
                        <div className="rounded-2xl border border-border bg-card p-3 shadow-[0_1px_2px_oklch(0_0_0/0.04)]">
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-bold font-mono text-[10.5px] text-muted-foreground">{isDirty ? t("common.shared.unsavedChanges") : t("common.shared.allSaved")}</span>
                                {!isDirty && <CheckIcon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />}
                            </div>
                            {isDirty ? (
                                <ul className="mt-2 max-h-28 list-none overflow-y-auto p-0 font-sans text-[12px] text-foreground">
                                    {pendingChanges.slice(0, 6).map((c) => (
                                        <li key={`${c.kind}::${c.label}`} className="flex items-center gap-1.5 py-0.5">
                                            <span className="h-1.5 w-1.5 rounded-full bg-primary" aria-hidden="true" />
                                            <span className="truncate">{c.label}</span>
                                        </li>
                                    ))}
                                    {pendingChanges.length > 6 && <li className="mt-1 font-mono text-[10.5px] text-muted-foreground">{t("edit.hero.moreChanges", { count: pendingChanges.length - 6 })}</li>}
                                </ul>
                            ) : (
                                <p className="mt-1 font-sans text-[12px] text-muted-foreground">{t("edit.hero.upToDate")}</p>
                            )}

                            {saveProgress && (
                                <div className="mt-2 rounded-md border border-border bg-muted/50 px-2 py-1.5">
                                    <div className="flex items-center justify-between font-mono text-[10px] text-muted-foreground tabular-nums">
                                        <span>{saveProgress.label}</span>
                                        <span>
                                            {saveProgress.step}/{saveProgress.total}
                                        </span>
                                    </div>
                                    <div className="mt-1 h-1 overflow-hidden rounded-full bg-border">
                                        <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${Math.round((saveProgress.step / Math.max(1, saveProgress.total)) * 100)}%` }} aria-hidden="true" />
                                    </div>
                                </div>
                            )}

                            {saveError && (
                                <div role="alert" className="mt-2 rounded-md border border-destructive/30 bg-destructive/8 px-2 py-1.5 font-sans text-[11.5px] text-destructive-foreground">
                                    {saveError}
                                </div>
                            )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                            <Button type="button" onClick={onSave} disabled={!isDirty || saving || !titleValid} loading={saving && autosave.status !== "saving"} className="flex-1">
                                <CheckIcon />
                                {t("common.shared.saveChanges")}
                            </Button>
                            <Button type="button" variant="outline" onClick={onReset} disabled={!isDirty || saving} size="icon" aria-label={t("edit.hero.discard")}>
                                <RotateCcwIcon />
                            </Button>
                        </div>

                        <div className="rounded-2xl border border-border bg-card px-3 py-2">
                            <div className="flex items-center justify-between gap-2">
                                <Label className="flex cursor-pointer items-center gap-2 font-medium font-sans text-[12.5px] text-foreground">
                                    <Switch checked={autosave.enabled} onCheckedChange={autosave.onToggle} aria-describedby={autosaveHintId} />
                                    {t("edit.hero.autosave")}
                                </Label>
                                {autosave.enabled && <AutosaveBadge status={autosave.status} nextSaveAt={autosave.nextSaveAt} isDirty={isDirty} onRetry={autosave.onRetry} t={t} />}
                            </div>
                            <p id={autosaveHintId} className="mt-1 font-sans text-[11.5px] text-muted-foreground">
                                {t("edit.hero.autosaveHint")}
                            </p>
                            {autosave.enabled && autosave.status === "conflict" && <output className="mt-1.5 block rounded-md border border-border bg-muted/50 px-2 py-1.5 font-sans text-[11.5px] text-foreground">{t("edit.hero.autosaveConflict")}</output>}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                            <Button type="button" variant="outline" onClick={onAddTier} className="flex-1">
                                <PlusIcon />
                                {t("edit.hero.addTier")}
                            </Button>
                            <Button type="button" variant="ghost" render={<Link to="/tier-lists/$id" params={{ id: slug }} target="_blank" rel="noreferrer" />} size="icon" aria-label={t("edit.hero.openPublic")}>
                                <ExternalLinkIcon />
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </header>
    );
}

interface IAutosaveBadgeProps {
    status: AutosaveStatus;
    nextSaveAt: number | null;
    isDirty: boolean;
    onRetry: () => void;
    t: TypedT<typeof messages>;
}

/** The auto-save state in a word, beside the switch. While a save is scheduled, the seconds until it starts. */
function AutosaveBadge({ status, nextSaveAt, isDirty, onRetry, t }: IAutosaveBadgeProps) {
    const label = "font-bold font-mono text-[10.5px]";
    const seconds = useCountdownSeconds(status === "idle" || status === "saved" ? nextSaveAt : null);
    if (status === "saving") {
        return <output className={`${label} text-muted-foreground`}>{t("edit.hero.autosaveSaving")}</output>;
    }
    if (status === "saved" && !isDirty) {
        return (
            <output className={`${label} flex items-center gap-1 text-muted-foreground`}>
                <CheckIcon className="h-3 w-3 text-primary" aria-hidden="true" />
                {t("edit.hero.autosaveSaved")}
            </output>
        );
    }
    if (status === "failed") {
        return (
            <output className="flex items-center gap-1.5">
                <span className={`${label} text-destructive-foreground`}>{t("edit.hero.autosaveFailed")}</span>
                <Button type="button" variant="outline" size="xs" onClick={onRetry}>
                    {t("edit.hero.autosaveRetry")}
                </Button>
            </output>
        );
    }
    if (seconds !== null && isDirty) {
        return (
            <>
                <output className="sr-only">{t("edit.hero.autosaveScheduled")}</output>
                <span aria-hidden="true" className={`${label} text-muted-foreground tabular-nums`}>
                    {t("edit.hero.autosaveCountdown", { seconds })}
                </span>
            </>
        );
    }
    return null;
}
