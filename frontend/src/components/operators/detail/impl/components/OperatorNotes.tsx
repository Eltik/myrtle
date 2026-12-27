import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Lightbulb, Loader2, MessageSquareText, StickyNote, ThumbsDown, ThumbsUp } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { Badge } from "#/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "#/components/ui/collapsible";
import { LoadFailed } from "#/components/ui/load-failed";
import { operatorNoteQueryOptions } from "#/lib/api/operator-notes";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { Markdown } from "#/lib/markdown";
import { cn } from "#/lib/utils";
import type { messages as sharedMessages } from "../../../../../lib/i18n/shared.messages";
import type { messages as operatorFiltersMessages } from "../../../list/impl/components/OperatorFilters.messages";
import type { messages } from "./OperatorNotes.messages";
import type { messages as audioContentMessages } from "./tabs/AudioContent.messages";

interface IOperatorNotesProps {
    operatorId: string | null;
}

const COLLAPSED_MAX_HEIGHT = 120;

function ExpandableText({ text, markdown = false }: { text: string; markdown?: boolean }) {
    const t: TypedT<typeof messages & typeof audioContentMessages> = useT("operators");
    const ref = useRef<HTMLDivElement>(null);
    const [overflows, setOverflows] = useState(false);
    const [expanded, setExpanded] = useState(false);

    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        const measure = () => setOverflows(el.scrollHeight > COLLAPSED_MAX_HEIGHT + 1);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    return (
        <div>
            <div className="relative">
                <div ref={ref} className={cn("text-muted-foreground text-sm transition-[max-height] duration-200", !markdown && "whitespace-pre-line", !expanded && overflows && "overflow-hidden")} style={!expanded && overflows ? { maxHeight: COLLAPSED_MAX_HEIGHT } : undefined}>
                    {markdown ? <Markdown text={text} flush /> : text}
                </div>
                {!expanded && overflows && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-linear-to-t from-secondary/40 to-transparent" />}
            </div>
            {overflows && (
                <button className="mt-2 inline-flex items-center gap-1 font-medium text-primary text-xs hover:underline" onClick={() => setExpanded((v) => !v)} type="button">
                    {expanded ? t("audio.showLess") : t("audio.showMore")}
                    <ChevronDown className={cn("h-3 w-3 transition-transform", expanded && "rotate-180")} />
                </button>
            )}
        </div>
    );
}

export function OperatorNotes({ operatorId }: IOperatorNotesProps) {
    const t: TypedT<typeof messages & typeof operatorFiltersMessages & typeof sharedMessages> = useT("operators");
    const {
        data: note,
        isLoading,
        isError,
        refetch,
    } = useQuery({
        ...operatorNoteQueryOptions(operatorId ?? ""),
        enabled: !!operatorId,
    });
    const [showNotes, setShowNotes] = useState(true);

    if (isLoading) {
        return (
            <output className="flex items-center justify-center py-4">
                <Loader2 aria-hidden="true" className="h-5 w-5 animate-spin text-muted-foreground" />
                <span className="sr-only">{t("notes.loading")}</span>
            </output>
        );
    }

    if (isError) return <LoadFailed layout="inline" message={t("notes.error")} onRetry={() => void refetch()} />;

    if (!note) return null;

    const summary = note.summary?.trim() ?? "";
    const pros = note.pros?.trim() ?? "";
    const cons = note.cons?.trim() ?? "";
    const notesText = note.notes?.trim() ?? "";
    const trivia = note.trivia?.trim() ?? "";
    const tags = note.tags ?? [];

    const hasSummary = summary.length > 0;
    const hasPros = pros.length > 0;
    const hasCons = cons.length > 0;
    const hasNotes = notesText.length > 0;
    const hasTrivia = trivia.length > 0;
    const hasTags = tags.length > 0;

    if (!hasSummary && !hasPros && !hasCons && !hasNotes && !hasTrivia && !hasTags) return null;

    return (
        <Collapsible open={showNotes} onOpenChange={setShowNotes}>
            <CollapsibleTrigger className="flex w-full items-center justify-between rounded-lg border border-border bg-secondary/30 px-4 py-3 transition-colors hover:bg-secondary/50">
                <span className="flex items-center gap-2">
                    <MessageSquareText aria-hidden="true" className="h-4 w-4 text-primary" />
                    <span className="font-medium text-sm">{t("common.shared.operatorNotes")}</span>
                </span>
            </CollapsibleTrigger>
            <CollapsibleContent>
                <div className="mt-3 space-y-4">
                    {hasSummary && (
                        <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 font-medium">
                            <ExpandableText text={summary} />
                        </div>
                    )}

                    {(hasPros || hasCons) && (
                        <div className="grid gap-3 sm:grid-cols-2">
                            {hasPros && (
                                <div className="rounded-lg border border-border bg-secondary/20 p-4">
                                    <div className="mb-2 flex items-center gap-2">
                                        <ThumbsUp className="h-4 w-4 text-success-foreground" />
                                        <span className="font-medium text-sm">{t("notes.pros")}</span>
                                    </div>
                                    <ExpandableText text={pros} markdown />
                                </div>
                            )}
                            {hasCons && (
                                <div className="rounded-lg border border-border bg-secondary/20 p-4">
                                    <div className="mb-2 flex items-center gap-2">
                                        <ThumbsDown className="h-4 w-4 text-destructive-foreground" />
                                        <span className="font-medium text-sm">{t("notes.cons")}</span>
                                    </div>
                                    <ExpandableText text={cons} markdown />
                                </div>
                            )}
                        </div>
                    )}

                    {hasNotes && (
                        <div className="rounded-lg border border-border bg-secondary/20 p-4">
                            <div className="mb-2 flex items-center gap-2">
                                <StickyNote aria-hidden="true" className="h-4 w-4 text-yellow-500" />
                                <span className="font-medium text-sm">{t("filters.notes")}</span>
                            </div>
                            <ExpandableText text={notesText} markdown />
                        </div>
                    )}

                    {hasTrivia && (
                        <div className="rounded-lg border border-border bg-secondary/20 p-4">
                            <div className="mb-2 flex items-center gap-2">
                                <Lightbulb aria-hidden="true" className="h-4 w-4 text-amber-500" />
                                <span className="font-medium text-sm">{t("common.shared.trivia")}</span>
                            </div>
                            <ExpandableText text={trivia} markdown />
                        </div>
                    )}

                    {hasTags && (
                        <div className="flex flex-wrap gap-2">
                            {tags.map((tag) => (
                                <Badge key={tag} variant="secondary">
                                    {tag}
                                </Badge>
                            ))}
                        </div>
                    )}
                </div>
            </CollapsibleContent>
        </Collapsible>
    );
}
