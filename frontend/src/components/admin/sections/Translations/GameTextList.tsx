import { useEffect, useRef } from "react";
import { skeletons } from "#/components/admin/Primitives";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { GameTextEntry } from "#/types/generated/GameTextEntry";
import type { messages as sharedMessages } from "../../../../lib/i18n/shared.messages";
import type { messages as operatorNotesMessages } from "../OperatorNotes/OperatorNotes.messages";
import type { messages as usersMessages } from "../Users/Users.messages";
import { gameTextStatus } from "./gameText";
import { StatusBadge } from "./StatusBadge";
import type { messages } from "./Translations.messages";

type T = TypedT<typeof messages & typeof operatorNotesMessages & typeof usersMessages & typeof sharedMessages>;

/** Each entity kind's tone, so a row's origin reads at a glance. */
const KIND_TONE: Record<string, string> = {
    operator: "var(--chart-1)",
    item: "var(--chart-2)",
    enemy: "var(--chart-3)",
    stage: "var(--chart-4)",
};

/** A kind as a small tinted badge; a kind this build does not know shows as its raw name. */
export function KindBadge({ kind }: { kind: string }): React.ReactElement {
    const t: T = useT("admin");
    const label = kind === "operator" ? t("common.shared.operator") : kind === "item" ? t("translations.game.kindBadge.item") : kind === "enemy" ? t("translations.game.kindBadge.enemy") : kind === "stage" ? t("translations.game.kindBadge.stage") : kind;
    return (
        <Badge variant="tint" size="sm" style={{ "--tone": KIND_TONE[kind] ?? "var(--muted-foreground)" } as React.CSSProperties}>
            {label}
        </Badge>
    );
}

interface IGameTextListProps {
    entries: GameTextEntry[];
    selectedHash: string | undefined;
    pending: boolean;
    error: boolean;
    onRetry: () => void;
    emptyText: string;
    hasMore: boolean;
    loadingMore: boolean;
    onLoadMore: () => void;
    total: number;
    onSelect: (hash: string) => void;
}

/** `KeyList` for game text: the English on top, its kinds and use count under it. */
export function GameTextList({ entries, selectedHash, pending, error, onRetry, emptyText, hasMore, loadingMore, onLoadMore, total, onSelect }: IGameTextListProps): React.ReactElement {
    const t: T = useT("admin");
    const fmt = useFormatters();
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const sentinelRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        const box = scrollRef.current;
        if (!box || !selectedHash) return;
        const row = box.querySelector<HTMLElement>(`[data-key="${CSS.escape(selectedHash)}"]`);
        if (!row) return;
        const top = row.offsetTop - box.offsetTop;
        if (top < box.scrollTop) box.scrollTop = top - 6;
        else if (top + row.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = top + row.offsetHeight - box.clientHeight + 6;
    }, [selectedHash]);

    useEffect(() => {
        const box = scrollRef.current;
        const sentinel = sentinelRef.current;
        if (!box || !sentinel || !hasMore) return;
        const observer = new IntersectionObserver(
            (items) => {
                if (items.some((i) => i.isIntersecting) && !loadingMore) onLoadMore();
            },
            { root: box, rootMargin: "120px" },
        );
        observer.observe(sentinel);
        return () => observer.disconnect();
    }, [hasMore, loadingMore, onLoadMore]);

    return (
        <div ref={scrollRef} className="relative h-[min(440px,60dvh)] overflow-auto p-1.5 lg:h-auto lg:min-h-0 lg:flex-1">
            {pending ? (
                <div className="flex flex-col gap-1.5 p-1">{skeletons(8, "h-11")}</div>
            ) : error ? (
                <div className="flex flex-col items-start gap-2 px-2.5 py-6 text-[13.5px] text-muted-foreground">
                    {t("translations.list.error")}
                    <Button size="xs" variant="outline" onClick={onRetry}>
                        {t("notes.list.retry")}
                    </Button>
                </div>
            ) : entries.length === 0 ? (
                <div className="px-2.5 py-6 text-[13.5px] text-muted-foreground">{emptyText}</div>
            ) : (
                <>
                    <ul className="flex flex-col">
                        {entries.map((entry) => (
                            <li key={entry.source_hash}>
                                <button
                                    type="button"
                                    data-key={entry.source_hash}
                                    aria-current={entry.source_hash === selectedHash || undefined}
                                    onClick={() => onSelect(entry.source_hash)}
                                    className={cn("flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-[9px] text-left hover:bg-accent", entry.source_hash === selectedHash && "bg-accent")}
                                >
                                    <span className="flex min-w-0 flex-1 flex-col gap-1">
                                        <span className="truncate text-[13.5px]" title={entry.source_text}>
                                            {entry.source_text}
                                        </span>
                                        <span className="flex min-w-0 items-center gap-1.5">
                                            {entry.kinds.map((kind) => (
                                                <KindBadge key={kind} kind={kind} />
                                            ))}
                                            <span className="truncate text-[11.5px] text-muted-foreground">{t("translations.game.uses", { count: entry.uses })}</span>
                                        </span>
                                    </span>
                                    <StatusBadge status={gameTextStatus(entry)} size="sm" />
                                </button>
                            </li>
                        ))}
                    </ul>
                    {hasMore ? (
                        <div ref={sentinelRef} className="flex items-center justify-between gap-2 px-2.5 pt-2 pb-1">
                            <span className="text-[12px] text-muted-foreground">{t("users.count", { shown: fmt.number(entries.length), total: fmt.number(total) })}</span>
                            <Button size="xs" variant="ghost" loading={loadingMore} onClick={onLoadMore}>
                                {t("translations.list.more")}
                            </Button>
                        </div>
                    ) : null}
                </>
            )}
        </div>
    );
}
