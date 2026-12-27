import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftIcon, CheckIcon, EraserIcon, MoreHorizontalIcon, RotateCcwIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { invalidateGameTextQueries } from "#/components/admin/shell/invalidate";
import { toastError, toastSuccess } from "#/components/admin/shell/toast";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Card, CardAction, CardDescription, CardHeader, CardPanel, CardTitle } from "#/components/ui/card";
import { useErrorMessage } from "#/components/ui/error-message";
import { Kbd } from "#/components/ui/kbd";
import { Label } from "#/components/ui/label";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "#/components/ui/menu";
import { Textarea } from "#/components/ui/textarea";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { useIsMac } from "#/hooks/use-is-mac";
import type { ITranslationFieldError } from "#/lib/api/admin";
import { clearGameTextFn, type IUpdateGameTextInput, updateGameTextFn } from "#/lib/api/admin";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { GameTextEntry } from "#/types/generated/GameTextEntry";
import type { Locale } from "#/types/generated/Locale";
import type { messages as sharedMessages } from "../../../../lib/i18n/shared.messages";
import type { messages as tierListsMessages } from "../TierLists/TierLists.messages";
import { KindBadge } from "./GameTextList";
import { checkGameText, gameTextPreviewHtml, gameTextStatus, tokenChips } from "./gameText";
import { draftFlags, initialDraft } from "./model";
import { StatusBadge } from "./StatusBadge";
import type { messages } from "./Translations.messages";

type T = TypedT<typeof messages & typeof tierListsMessages & typeof sharedMessages>;

export interface IGameTextEditorProps {
    entry: GameTextEntry;
    locale: Locale;
    canEdit: boolean;
    position: { index: number; total: number } | null;
    nextKey: string | undefined;
    skipKey: string | undefined;
    onGo: (hash: string | undefined) => void;
    onBack: () => void;
    /** The entry as the write left it, so the editor can stay on a string the list has just dropped. */
    onWritten: (entry: GameTextEntry) => void;
}

/** The game text detail card. Mounted with `key={locale:hash}`, so the draft resets with the selection. */
export function GameTextEditor({ entry, locale, canEdit, position, nextKey, skipKey, onGo, onBack, onWritten }: IGameTextEditorProps): React.ReactElement {
    const t: T = useT("admin");
    const fmt = useFormatters();
    const isMac = useIsMac();
    const describeError = useErrorMessage();
    const queryClient = useQueryClient();
    const fieldId = useId();
    const textRef = useRef<HTMLTextAreaElement | null>(null);

    const saved = entry.value ?? "";
    const [draft, setDraft] = useState(() => initialDraft(entry, entry.source_text, canEdit));
    const prefilled = useRef(draft !== saved);
    const [pristine, setPristine] = useState(prefilled.current);
    const [fieldErrors, setFieldErrors] = useState<ITranslationFieldError[]>([]);
    const [lastSaved, setLastSaved] = useState(saved);
    if (saved !== lastSaved) {
        setLastSaved(saved);
        if (draft === lastSaved || pristine) {
            setDraft(saved);
            setPristine(false);
        }
    }

    const status = gameTextStatus(entry);
    const { dirty, started } = draftFlags(draft, saved, pristine);
    const chips = useMemo(() => tokenChips(entry.source_text, draft), [entry.source_text, draft]);
    const issues = useMemo(() => checkGameText(entry.source_text, draft), [entry.source_text, draft]);
    const canSave = canEdit && dirty && issues.length === 0;
    const previewHtml = useMemo(() => gameTextPreviewHtml(started ? draft : entry.source_text), [started, draft, entry.source_text]);

    const save = useMutation({
        mutationFn: ({ input }: { input: IUpdateGameTextInput; next: boolean }) => updateGameTextFn({ data: input }),
        onSuccess: (result, { next }) => {
            if (!result.ok) {
                setFieldErrors(result.details);
                return;
            }
            invalidateGameTextQueries(queryClient);
            onWritten(result.entry);
            toastSuccess("game-text-save", t("translations.game.toast.saved"), t("translations.game.toast.saved.desc", { language: locale.english_name, count: entry.uses }));
            if (next) onGo(nextKey);
        },
        onError: (err: unknown) => toastError("game-text-save-err", t("translations.toast.saveFailed"), describeError(err)),
    });

    const clear = useMutation({
        mutationFn: () => clearGameTextFn({ data: { locale: locale.code, sourceHash: entry.source_hash } }),
        onSuccess: () => {
            setDraft("");
            setFieldErrors([]);
            invalidateGameTextQueries(queryClient);
            onWritten({ ...entry, value: null, updated_at: null, updated_by: null });
            toastSuccess("game-text-clear", t("translations.game.toast.cleared"), t("translations.game.toast.cleared.desc", { language: locale.english_name }));
        },
        onError: (err: unknown) => toastError("game-text-clear-err", t("translations.toast.clearFailed"), describeError(err)),
    });

    // As the interface editor: the caret lands in the box from lg up, never out of a field being typed in.
    useEffect(() => {
        const box = textRef.current;
        if (!canEdit || !box || !window.matchMedia("(min-width: 64rem)").matches) return;
        const active = document.activeElement;
        if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement || active?.getAttribute("role") === "combobox") return;
        box.focus({ preventScroll: true });
        // A prefilled box is selected whole: typing replaces the English, an arrow key keeps it.
        box.setSelectionRange(prefilled.current ? 0 : box.value.length, box.value.length);
    }, [canEdit]);

    const insertAtCaret = (text: string) => {
        const box = textRef.current;
        if (!box) return;
        box.focus();
        if (!document.execCommand("insertText", false, text)) {
            const start = box.selectionStart;
            setDraft(draft.slice(0, start) + text + draft.slice(box.selectionEnd));
            requestAnimationFrame(() => box.setSelectionRange(start + text.length, start + text.length));
        }
    };

    const submit = (next: boolean) => {
        if (!canSave || save.isPending) return;
        save.mutate({ input: { locale: locale.code, sourceHash: entry.source_hash, value: draft }, next });
    };

    const footer = [
        position ? t("translations.editor.position", { index: fmt.number(position.index + 1), total: fmt.number(position.total) }) : null,
        entry.updated_at ? t("translations.editor.lastSaved", { when: fmt.relativeShort(entry.updated_at) }) : t("translations.editor.never"),
        t("translations.game.uses", { count: entry.uses }),
    ]
        .filter(Boolean)
        .join(" · ");
    const unlisted = entry.uses - entry.examples.length;

    return (
        <Card>
            <div className="px-3 pt-3 lg:hidden">
                <Button size="sm" variant="ghost" onClick={onBack}>
                    <ArrowLeftIcon />
                    {t("translations.editor.back")}
                </Button>
            </div>
            <CardHeader>
                <CardDescription className="flex min-w-0 flex-wrap items-center gap-1.5">
                    {entry.kinds.map((kind) => (
                        <KindBadge key={kind} kind={kind} />
                    ))}
                    <span className="font-mono text-[12.5px]">{entry.source_hash}</span>
                </CardDescription>
                <CardTitle className="text-base">{t("translations.editor.title", { english: locale.english_name, native: locale.native_name })}</CardTitle>
                <CardAction className="items-center gap-1">
                    <StatusBadge status={status} />
                    {canEdit ? (
                        <Menu>
                            <MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={t("translations.editor.more")} />}>
                                <MoreHorizontalIcon />
                            </MenuTrigger>
                            <MenuPopup align="end" className="w-52">
                                <MenuItem
                                    disabled={!dirty}
                                    onClick={() => {
                                        setDraft(saved);
                                        setFieldErrors([]);
                                    }}
                                >
                                    <RotateCcwIcon />
                                    {t("translations.editor.discard")}
                                </MenuItem>
                                <MenuSeparator />
                                <MenuItem variant="destructive" disabled={entry.value === null || clear.isPending} onClick={() => clear.mutate()}>
                                    <EraserIcon />
                                    {t("translations.editor.clear")}
                                </MenuItem>
                            </MenuPopup>
                        </Menu>
                    ) : null}
                </CardAction>
            </CardHeader>
            <CardPanel>
                <div className="flex flex-col gap-[18px]">
                    <div className="flex flex-col gap-1.5">
                        <Label render={<span />}>{t("common.shared.english")}</Label>
                        <div className="whitespace-pre-line rounded-lg bg-muted px-3.5 py-3 text-[15px] leading-normal [overflow-wrap:anywhere]">{entry.source_text}</div>
                        <span className="text-[12.5px] text-muted-foreground leading-normal">{t("translations.game.sharedNote")}</span>
                    </div>

                    {chips.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                            <span className="mr-1 text-[12.5px] text-muted-foreground">{t("translations.game.keep")}</span>
                            {chips.map(({ token, want, have }) => {
                                const ok = have >= want;
                                const flagged = !ok && started;
                                const glyph = ok ? <CheckIcon aria-hidden className="text-success-foreground" /> : flagged ? <TriangleAlertIcon aria-hidden className="text-warning-foreground" /> : null;
                                const count = want > 1 ? <span className="text-muted-foreground tabular-nums">{`${have}/${want}`}</span> : null;
                                const label = flagged ? t("translations.game.insertTokenMissing", { token }) : t("translations.game.insertToken", { token });
                                if (!canEdit) {
                                    return (
                                        <Badge key={token} variant="tint" className="font-mono" style={{ "--tone": ok ? "var(--success)" : flagged ? "var(--warning)" : "var(--muted-foreground)" } as React.CSSProperties}>
                                            {glyph}
                                            {token}
                                            {count}
                                        </Badge>
                                    );
                                }
                                return (
                                    <Tooltip key={token}>
                                        <TooltipTrigger render={<Button size="xs" variant="outline" aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={() => insertAtCaret(token)} className={cn("font-mono", flagged && "border-warning")} />}>
                                            {glyph}
                                            {token}
                                            {count}
                                        </TooltipTrigger>
                                        <TooltipPopup>{label}</TooltipPopup>
                                    </Tooltip>
                                );
                            })}
                        </div>
                    ) : null}

                    <div className="flex flex-col gap-1.5">
                        <Label htmlFor={fieldId}>{t("translations.editor.translation")}</Label>
                        <Textarea
                            ref={textRef}
                            id={fieldId}
                            rows={4}
                            lang={locale.code}
                            value={draft}
                            disabled={!canEdit}
                            aria-invalid={fieldErrors.length > 0 || (canEdit && started && issues.length > 0) || undefined}
                            placeholder={canEdit ? t("translations.game.placeholder") : t("translations.editor.placeholderReadOnly")}
                            onChange={(e) => {
                                setDraft(e.target.value);
                                setPristine(false);
                                if (fieldErrors.length > 0) setFieldErrors([]);
                            }}
                            onKeyDown={(e) => {
                                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                    e.preventDefault();
                                    submit(true);
                                }
                            }}
                        />
                        {canEdit && started && issues.length > 0 ? (
                            <ul className="flex flex-col gap-1">
                                {issues.map((issue) => (
                                    <li key={issue.kind} className="text-[12.5px] text-warning-foreground leading-snug [overflow-wrap:anywhere]">
                                        {issue.kind === "empty" ? t("translations.game.issue.empty") : issue.kind === "missing" ? t("translations.game.issue.missing", { tokens: issue.tokens.join(", ") }) : t("translations.game.issue.unknown", { tokens: issue.tokens.join(", ") })}
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        {fieldErrors.length > 0 ? (
                            <ul className="flex flex-col gap-1">
                                {fieldErrors.map((fe) => (
                                    <li key={`${fe.field}-${fe.message}`} className="text-[12.5px] text-destructive-foreground leading-snug [overflow-wrap:anywhere]">
                                        {fe.message}
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                    </div>

                    <div className="flex flex-col gap-1.5">
                        <Label render={<span />}>{started ? t("common.shared.preview") : t("translations.game.previewEnglish")}</Label>
                        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: renderTags escapes every text run */}
                        <div className="rounded-lg border border-border px-3.5 py-3 text-[14px] leading-relaxed [overflow-wrap:anywhere]" lang={started ? locale.code : "en"} dangerouslySetInnerHTML={{ __html: previewHtml }} />
                    </div>

                    {entry.examples.length > 0 ? (
                        <div className="flex flex-col gap-1.5">
                            <Label render={<span />}>{t("translations.game.usedIn")}</Label>
                            <ul className="flex flex-col gap-1">
                                {entry.examples.map((use) => (
                                    <li key={`${use.kind}:${use.entity_id}:${use.field}`} className="flex min-w-0 items-center gap-2 text-[13px]">
                                        <KindBadge kind={use.kind} />
                                        <span className="truncate font-medium" title={use.entity_id}>
                                            {use.entity_name}
                                        </span>
                                        <span className="truncate text-muted-foreground">{use.field}</span>
                                    </li>
                                ))}
                            </ul>
                            {unlisted > 0 ? <span className="text-[12.5px] text-muted-foreground">{t("translations.game.usedInMore", { count: unlisted })}</span> : null}
                        </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-2 max-lg:sticky max-lg:bottom-0 max-lg:z-1 max-lg:-mx-6 max-lg:border-border max-lg:border-t max-lg:bg-card max-lg:px-6 max-lg:pt-3 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                        <span className="flex-[1_1_200px] text-[12.5px] text-muted-foreground">{footer}</span>
                        {canEdit ? (
                            <>
                                <Button size="sm" variant="ghost" disabled={skipKey === undefined || skipKey === entry.source_hash} onClick={() => onGo(skipKey)}>
                                    {t("translations.editor.skip")}
                                </Button>
                                <Button size="sm" variant="outline" disabled={!canSave || save.isPending} onClick={() => submit(false)}>
                                    {t("common.shared.save")}
                                </Button>
                                <Button size="sm" disabled={!canSave} loading={save.isPending} onClick={() => submit(true)}>
                                    {t("translations.editor.saveNext")}
                                    <Kbd className="pointer-coarse:hidden bg-primary-foreground/16 text-primary-foreground">{isMac ? "⌘↵" : "Ctrl↵"}</Kbd>
                                </Button>
                            </>
                        ) : null}
                    </div>
                </div>
            </CardPanel>
        </Card>
    );
}
