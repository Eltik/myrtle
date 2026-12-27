import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DownloadIcon, FileUpIcon } from "lucide-react";
import { useId, useRef, useState } from "react";
import { invalidateGameTextQueries } from "#/components/admin/shell/invalidate";
import { toastError, toastSuccess } from "#/components/admin/shell/toast";
import { Button } from "#/components/ui/button";
import { useErrorMessage } from "#/components/ui/error-message";
import { Label } from "#/components/ui/label";
import { Sheet, SheetDescription, SheetHeader, SheetPanel, SheetPopup, SheetTitle } from "#/components/ui/sheet";
import { Spinner } from "#/components/ui/spinner";
import { Switch } from "#/components/ui/switch";
import { exportGameTextFn, type IExportGameTextInput, importGameTextFn } from "#/lib/api/admin";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { GameTextImportReport } from "#/types/generated/GameTextImportReport";
import type { Locale } from "#/types/generated/Locale";
import type { messages as operatorNotesMessages } from "../OperatorNotes/OperatorNotes.messages";
import { gameTextExportFileName, gameTextImportWrites, type ParsedGameTextImport, parseGameTextFile, serializeGameTextExport } from "./gameTextBulk";
import type { messages } from "./Translations.messages";

type T = TypedT<typeof messages & typeof operatorNotesMessages>;

/** The server lists at most this many keys per problem; the rest reads as "and N more". */
const LISTED = 50;

interface IPicked {
    /** Bumped on every pick, so the check re-runs for the same file picked twice. */
    id: number;
    name: string;
    parsed: ParsedGameTextImport;
}

export interface IGameTextBulkSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    locale: Locale;
    canEdit: boolean;
    /** Strings with no translation yet, for the download button's count; null until progress loads. */
    todoCount: number | null;
}

/**
 * Download a language's game text as one JSON file and upload a translated one. As with interface
 * strings, every upload is checked on the server first, so nothing is saved before the translator
 * has seen what the file will do.
 */
export function GameTextBulkSheet({ open, onOpenChange, locale, canEdit, todoCount }: IGameTextBulkSheetProps): React.ReactElement {
    const t: T = useT("admin");
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetPopup side="right" variant="inset">
                <SheetHeader>
                    <SheetTitle>{t("translations.gameBulk.title")}</SheetTitle>
                    <SheetDescription>{t("translations.gameBulk.desc", { language: locale.english_name })}</SheetDescription>
                </SheetHeader>
                <SheetPanel>
                    <div className="flex flex-col gap-6">
                        <ExportSection locale={locale} todoCount={todoCount} />
                        {/* `key` drops a picked file when the language changes under the open sheet. */}
                        {canEdit ? <ImportSection key={locale.code} locale={locale} /> : null}
                    </div>
                </SheetPanel>
            </SheetPopup>
        </Sheet>
    );
}

function download(name: string, body: string): void {
    const url = URL.createObjectURL(new Blob([body], { type: "application/json;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); // revoking in the same task cancels the download in some Safari and Firefox builds
}

function ExportSection({ locale, todoCount }: { locale: Locale; todoCount: number | null }): React.ReactElement {
    const t: T = useT("admin");
    const describeError = useErrorMessage();
    const exportFile = useMutation({
        mutationFn: (input: IExportGameTextInput) => exportGameTextFn({ data: input }),
        onSuccess: (file, input) => download(gameTextExportFileName(input.locale, input.scope), serializeGameTextExport(file)),
        onError: (err: unknown) => toastError("game-text-export-err", t("translations.bulk.export.failed"), describeError(err)),
    });
    const busy = (scope: IExportGameTextInput["scope"]) => exportFile.isPending && exportFile.variables?.scope === scope;

    return (
        <section className="flex flex-col gap-2.5">
            <h3 className="font-heading font-semibold text-sm">{t("translations.bulk.export.heading")}</h3>
            <p className="text-[13px] text-muted-foreground leading-[1.55]">{t("translations.gameBulk.export.help")}</p>
            <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" disabled={exportFile.isPending || todoCount === 0} loading={busy("todo")} onClick={() => exportFile.mutate({ locale: locale.code, scope: "todo" })}>
                    <DownloadIcon />
                    {todoCount === null ? t("translations.filter.todo") : t("translations.bulk.export.todo", { count: todoCount })}
                </Button>
                <Button size="sm" variant="outline" disabled={exportFile.isPending} loading={busy("all")} onClick={() => exportFile.mutate({ locale: locale.code, scope: "all" })}>
                    <DownloadIcon />
                    {t("translations.bulk.export.all")}
                </Button>
            </div>
        </section>
    );
}

function ImportSection({ locale }: { locale: Locale }): React.ReactElement {
    const t: T = useT("admin");
    const describeError = useErrorMessage();
    const queryClient = useQueryClient();
    const fileRef = useRef<HTMLInputElement>(null);
    const overwriteId = useId();

    const [picked, setPicked] = useState<IPicked | null>(null);
    const [readFailed, setReadFailed] = useState(false);
    const [overwrite, setOverwrite] = useState(false);
    const [saved, setSaved] = useState<GameTextImportReport | null>(null);

    const parsed = picked?.parsed.ok ? picked.parsed : null;
    const entries = parsed && parsed.count > 0 ? parsed.entries : null;
    const preview = useQuery({
        // Outside the game text keys a write invalidates: a save clears the picked file instead.
        queryKey: ["admin", "i18n-game-import-preview", locale.code, picked?.id, overwrite],
        queryFn: () => importGameTextFn({ data: { locale: locale.code, entries: entries ?? {}, overwrite, dryRun: true } }),
        enabled: entries !== null,
        staleTime: Number.POSITIVE_INFINITY,
        gcTime: 0,
        retry: false,
    });

    const save = useMutation({
        mutationFn: () => importGameTextFn({ data: { locale: locale.code, entries: entries ?? {}, overwrite, dryRun: false } }),
        onSuccess: (report) => {
            invalidateGameTextQueries(queryClient);
            setSaved(report);
            setPicked(null);
            toastSuccess("game-text-import", t("translations.bulk.toast.saved"), t("translations.bulk.toast.saved.desc", { count: gameTextImportWrites(report), language: locale.english_name }));
        },
        onError: (err: unknown) => toastError("game-text-import-err", t("translations.bulk.toast.failed"), describeError(err)),
    });

    const pick = async (file: File | undefined) => {
        if (fileRef.current) fileRef.current.value = ""; // so picking the same file again still fires onChange
        if (!file) return;
        setSaved(null);
        setReadFailed(false);
        try {
            const text = await file.text();
            setPicked((prev) => ({ id: (prev?.id ?? 0) + 1, name: file.name, parsed: parseGameTextFile(text) }));
        } catch {
            setPicked(null);
            setReadFailed(true);
        }
    };

    const parseError = picked && !picked.parsed.ok ? picked.parsed : null;
    const writes = preview.data ? gameTextImportWrites(preview.data) : 0;
    const locked = save.isPending;

    return (
        <section className="flex flex-col gap-3 border-border border-t pt-5">
            <h3 className="font-heading font-semibold text-sm">{t("translations.bulk.import.heading")}</h3>
            <div>
                <Button size="sm" variant="outline" disabled={locked} onClick={() => fileRef.current?.click()}>
                    <FileUpIcon />
                    {picked ? t("translations.bulk.import.chooseOther") : t("translations.bulk.import.choose")}
                </Button>
                <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void pick(e.target.files?.[0])} />
            </div>

            {parsed && picked ? <p className="text-[13px] [overflow-wrap:anywhere]">{t("translations.bulk.import.file", { name: picked.name, count: parsed.count })}</p> : null}
            {parsed && parsed.blank > 0 ? <p className="text-[13px] text-muted-foreground">{t("translations.gameBulk.report.blank", { count: parsed.blank })}</p> : null}
            {readFailed ? <p className="text-[13px] text-destructive-foreground">{t("translations.bulk.error.read")}</p> : null}
            {parseError ? (
                <p className="text-[13px] text-destructive-foreground [overflow-wrap:anywhere]">{parseError.error === "value" ? t("translations.gameBulk.error.value", { key: parseError.key }) : parseError.error === "shape" ? t("translations.gameBulk.error.shape") : t(`translations.bulk.error.${parseError.error}`)}</p>
            ) : null}

            <div className="flex items-center gap-2.5">
                <Switch id={overwriteId} checked={overwrite} disabled={locked} onCheckedChange={setOverwrite} />
                <Label htmlFor={overwriteId} className="font-normal">
                    {t("translations.gameBulk.import.overwrite")}
                </Label>
            </div>

            {/* Only a one-line summary is live: the lists below would be read out on every toggle. */}
            <output className="block text-[13px]" aria-live="polite">
                {entries === null ? (
                    saved ? (
                        <span className="font-medium">{t("translations.bulk.report.done", { count: gameTextImportWrites(saved) })}</span>
                    ) : null
                ) : preview.isPending ? (
                    <span className="flex items-center gap-2 text-muted-foreground">
                        <Spinner className="size-3.5" />
                        {t("translations.bulk.import.checking")}
                    </span>
                ) : preview.isError ? (
                    <span className="text-destructive-foreground">
                        {t("translations.bulk.import.checkFailed")} {describeError(preview.error)}
                    </span>
                ) : (
                    <span className="text-muted-foreground">{t("translations.bulk.report.preview")}</span>
                )}
            </output>
            {entries !== null && preview.isError ? (
                <div>
                    <Button size="xs" variant="outline" onClick={() => void preview.refetch()}>
                        {t("notes.list.retry")}
                    </Button>
                </div>
            ) : null}
            {entries === null && saved ? (
                <div className="rounded-lg bg-muted px-3 py-2.5">
                    <ReportLines report={saved} />
                </div>
            ) : entries !== null && preview.isSuccess ? (
                <div className="rounded-lg bg-muted px-3 py-2.5">
                    <ReportLines report={preview.data} />
                </div>
            ) : null}

            {entries !== null && preview.isSuccess && !preview.isFetching ? (
                <div>
                    <Button size="sm" disabled={writes === 0} loading={locked} onClick={() => save.mutate()}>
                        {writes === 0 ? t("translations.bulk.import.nothing") : t("translations.bulk.import.apply", { count: writes })}
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

function ReportLines({ report }: { report: GameTextImportReport }): React.ReactElement {
    const t: T = useT("admin");
    const lines = [
        { id: "translations.bulk.report.added", count: report.added },
        { id: "translations.bulk.report.updated", count: report.updated },
        { id: "translations.bulk.report.unchanged", count: report.kept },
        { id: "translations.gameBulk.report.skipped", count: report.skipped },
    ] as const;
    return (
        <div className="flex flex-col gap-2 text-[13px]">
            <ul className="flex flex-col gap-0.5">
                {lines
                    .filter((l) => l.count > 0)
                    .map((l) => (
                        <li key={l.id}>{t(l.id, { count: l.count })}</li>
                    ))}
            </ul>
            {report.invalid.length > 0 ? (
                <KeyDetails summary={t("translations.gameBulk.report.invalid", { count: report.invalid.length })} total={report.invalid.length} tone="error">
                    {report.invalid.slice(0, LISTED).map((issue) => (
                        <li key={issue.source_hash} className="[overflow-wrap:anywhere]">
                            <code className="font-mono text-[12px]">{issue.source_hash}</code>: {issue.error}
                        </li>
                    ))}
                </KeyDetails>
            ) : null}
            {report.unknown.length > 0 ? (
                <KeyDetails summary={t("translations.gameBulk.report.unknown", { count: report.unknown.length })} total={report.unknown.length}>
                    {report.unknown.slice(0, LISTED).map((hash) => (
                        <li key={hash} className="font-mono text-[12px] [overflow-wrap:anywhere]">
                            {hash}
                        </li>
                    ))}
                </KeyDetails>
            ) : null}
        </div>
    );
}

/** `children` is a capped list; `total` is the full count, so the rest reads as "and N more". */
function KeyDetails({ summary, total, tone, children }: { summary: string; total: number; tone?: "error"; children: React.ReactNode[] }): React.ReactElement {
    const t: T = useT("admin");
    const rest = total - children.length;
    return (
        <details open={tone === "error"}>
            <summary className={tone === "error" ? "cursor-pointer text-destructive-foreground" : "cursor-pointer"}>{summary}</summary>
            <ul className="mt-1.5 flex flex-col gap-1 ps-4 text-muted-foreground">
                {children}
                {rest > 0 ? <li>{t("translations.bulk.report.more", { count: rest })}</li> : null}
            </ul>
        </details>
    );
}
