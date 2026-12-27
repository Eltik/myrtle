import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Trophy } from "lucide-react";
import * as React from "react";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "#/components/ui/dialog";
import { Label } from "#/components/ui/label";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { Switch } from "#/components/ui/switch";
import { Tabs, TabsList, TabsPanel, TabsTab } from "#/components/ui/tabs";
import { myQuizRunsQueryOptions, quizLeaderboardQueryOptions } from "#/lib/api/operator-quiz";
import { authActions } from "#/lib/auth/store";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn, DEFAULT_AVATAR_ID } from "#/lib/utils";
import type { QuizBoardEntry } from "#/types/generated/QuizBoardEntry";
import type { QuizRun } from "#/types/generated/QuizRun";
import type { messages as sharedMessages } from "../../../../../lib/i18n/shared.messages";
import type { messages as resultCardMessages } from "../../../recruitment/impl/components/ResultCard.messages";
import type { messages as silhouetteQuizMessages } from "../../../silhouette-quiz/SilhouetteQuiz.messages";
import type { messages } from "../../OperatorQuiz.messages";
import { formatClock } from "../quiz";

interface IQuizLeaderboardProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    server: string;
    pool: string;
    viewerId: string | null;
    /** The posted run just played, marked in both tabs. */
    highlightRunId: string | null;
    /** Hint runs shown on opening, so a run played with hints finds itself. */
    hintsByDefault: boolean;
}

type Tab = "top" | "mine";

export function QuizLeaderboard({ open, onOpenChange, server, pool, viewerId, highlightRunId, hintsByDefault }: IQuizLeaderboardProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof resultCardMessages> = useT("tools");
    const uid = React.useId();
    const [tab, setTab] = React.useState<Tab>("top");
    const [hints, setHints] = React.useState(hintsByDefault);

    React.useEffect(() => {
        if (open) setHints(hintsByDefault);
    }, [open, hintsByDefault]);

    const poolLabel = (sig: string) => (sig === "654321" ? t("operatorQuiz.leaderboard.allRarities") : [...sig].map((r) => t("recruit.result.starFloor", { rarity: Number(r) })).join(" "));

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogPopup className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Trophy className="size-5 text-primary" aria-hidden="true" />
                        {t("operatorQuiz.leaderboard.open")}
                    </DialogTitle>
                    <DialogDescription>{t("operatorQuiz.leaderboard.description")}</DialogDescription>
                </DialogHeader>
                <DialogPanel>
                    <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
                        <TabsList variant="underline" className="mb-4">
                            <TabsTab value="top">{t("operatorQuiz.leaderboard.tab.top")}</TabsTab>
                            <TabsTab value="mine">{t("operatorQuiz.leaderboard.tab.mine")}</TabsTab>
                        </TabsList>
                        <TabsPanel value="top" className="flex flex-col gap-4">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <span className="font-medium text-sm">{poolLabel(pool)}</span>
                                <span className="flex items-center gap-2">
                                    <Switch id={`${uid}-hints`} checked={hints} onCheckedChange={setHints} />
                                    <Label htmlFor={`${uid}-hints`} className="cursor-pointer font-normal">
                                        {t("operatorQuiz.leaderboard.includeHints")}
                                    </Label>
                                </span>
                            </div>
                            {open && tab === "top" && <TopPlayers server={server} pool={pool} hints={hints} viewerId={viewerId} highlightRunId={highlightRunId} />}
                        </TabsPanel>
                        <TabsPanel value="mine">{open && tab === "mine" && <MyRuns server={server} viewerId={viewerId} highlightRunId={highlightRunId} poolLabel={poolLabel} />}</TabsPanel>
                    </Tabs>
                </DialogPanel>
            </DialogPopup>
        </Dialog>
    );
}

function TopPlayers({ server, pool, hints, viewerId, highlightRunId }: { server: string; pool: string; hints: boolean; viewerId: string | null; highlightRunId: string | null }): React.ReactElement {
    const t: TypedT<typeof messages & typeof silhouetteQuizMessages & typeof sharedMessages> = useT("tools");
    const board = useQuery(quizLeaderboardQueryOptions({ server, pool, hints }, viewerId));

    if (board.isPending) return <Skeleton />;
    if (board.isError) return <LoadFailed onRetry={() => void board.refetch()} busy={board.isFetching} />;

    const { entries, me } = board.data;
    const meListed = me !== null && entries.some((e) => e.user.id === me.user.id);
    if (entries.length === 0 && !me) return <Empty>{t("operatorQuiz.leaderboard.empty")}</Empty>;

    return (
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
            <thead>
                <tr className="text-left text-muted-foreground text-xs">
                    <th scope="col" className="w-12 border-border border-b px-2 pb-2 font-medium sm:w-14">
                        {t("operatorQuiz.leaderboard.col.rank")}
                    </th>
                    <th scope="col" className="border-border border-b px-2 pb-2 font-medium">
                        {t("common.shared.player")}
                    </th>
                    <th scope="col" className="w-20 border-border border-b px-2 pb-2 text-right font-medium sm:w-24">
                        {t("operatorQuiz.leaderboard.col.named")}
                    </th>
                    <th scope="col" className="w-20 border-border border-b px-2 pb-2 text-right font-medium sm:w-24">
                        {t("silhouetteQuiz.leaderboard.col.time")}
                    </th>
                </tr>
            </thead>
            <tbody>
                {entries.map((entry) => (
                    <BoardRow key={entry.user.id} entry={entry} you={entry.user.id === me?.user.id} highlightRunId={highlightRunId} />
                ))}
                {me && !meListed && (
                    <>
                        {entries.length > 0 && (
                            <tr>
                                <td colSpan={4} className="py-1 text-center text-muted-foreground">
                                    <span aria-hidden="true">⋯</span>
                                </td>
                            </tr>
                        )}
                        <BoardRow entry={me} you highlightRunId={highlightRunId} />
                    </>
                )}
            </tbody>
        </table>
    );
}

function BoardRow({ entry, you, highlightRunId }: { entry: QuizBoardEntry; you: boolean; highlightRunId: string | null }): React.ReactElement {
    const t: TypedT<typeof messages & typeof sharedMessages> = useT("tools");
    const { run, user, rank } = entry;
    return (
        <tr aria-current={you || undefined} className={cn("[&>td]:border-border/60 [&>td]:border-b [&>td]:px-2 [&>td]:py-2", you && "bg-primary/8")}>
            <td className={cn("font-mono font-semibold tabular-nums", rank <= 3 ? "text-primary" : "text-muted-foreground")}>{rank}</td>
            <td className="min-w-0">
                <span className="flex min-w-0 items-center gap-2">
                    <span className="size-7 shrink-0 overflow-hidden rounded-full bg-muted">
                        <OperatorAvatar charId={user.avatarId ?? DEFAULT_AVATAR_ID} name={user.name} />
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <Link to="/user/$id" params={{ id: user.uid }} className="truncate hover:underline">
                            {user.name}
                        </Link>
                        {you && (
                            <Badge variant="tint" size="sm">
                                {run.id === highlightRunId ? t("operatorQuiz.leaderboard.thisRun") : t("common.shared.you")}
                            </Badge>
                        )}
                        {run.assisted && (
                            <Badge variant="outline" size="sm">
                                {t("operatorQuiz.leaderboard.hints")}
                            </Badge>
                        )}
                    </span>
                </span>
            </td>
            <Score run={run} />
            <td className="text-right font-mono tabular-nums">{formatClock(run.elapsedMs)}</td>
        </tr>
    );
}

function Score({ run }: { run: QuizRun }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("tools");
    return (
        <td className="text-right font-mono tabular-nums">
            <span className="inline-flex items-center justify-end gap-1">
                {run.completed && <Trophy className="size-3.5 text-primary" aria-label={t("operatorQuiz.leaderboard.cleared")} />}
                <span>
                    {run.named}
                    <span className="text-muted-foreground">/{run.total}</span>
                </span>
            </span>
        </td>
    );
}

function MyRuns({ server, viewerId, highlightRunId, poolLabel }: { server: string; viewerId: string | null; highlightRunId: string | null; poolLabel: (sig: string) => string }): React.ReactElement {
    const t: TypedT<typeof messages & typeof silhouetteQuizMessages & typeof sharedMessages> = useT("tools");
    const { date } = useFormatters();
    const runs = useQuery(myQuizRunsQueryOptions(server, viewerId));

    if (!viewerId)
        return (
            <Empty>
                <span className="flex flex-col items-center gap-3">
                    {t("operatorQuiz.leaderboard.mine.signIn")}
                    <Button size="sm" onClick={() => authActions.openLoginDialog()}>
                        {t("common.shared.signIn")}
                    </Button>
                </span>
            </Empty>
        );
    if (runs.isPending) return <Skeleton />;
    if (runs.isError) return <LoadFailed onRetry={() => void runs.refetch()} busy={runs.isFetching} />;
    if (runs.data.length === 0) return <Empty>{t("operatorQuiz.leaderboard.mine.empty")}</Empty>;

    return (
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
            <thead>
                <tr className="text-left text-muted-foreground text-xs">
                    <th scope="col" className="border-border border-b px-2 pb-2 font-medium">
                        {t("common.shared.date")}
                    </th>
                    <th scope="col" className="w-20 border-border border-b px-2 pb-2 text-right font-medium sm:w-24">
                        {t("operatorQuiz.leaderboard.col.named")}
                    </th>
                    <th scope="col" className="w-20 border-border border-b px-2 pb-2 text-right font-medium sm:w-24">
                        {t("silhouetteQuiz.leaderboard.col.time")}
                    </th>
                </tr>
            </thead>
            <tbody>
                {runs.data.map((run) => {
                    const mine = run.id === highlightRunId;
                    return (
                        <tr key={run.id} aria-current={mine || undefined} className={cn("[&>td]:border-border/60 [&>td]:border-b [&>td]:px-2 [&>td]:py-2", mine && "bg-primary/8")}>
                            <td className="min-w-0">
                                <span className="block truncate">{date(run.createdAt)}</span>
                                <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
                                    {poolLabel(run.pool)}
                                    {mine && (
                                        <Badge variant="tint" size="sm">
                                            {t("operatorQuiz.leaderboard.thisRun")}
                                        </Badge>
                                    )}
                                    {run.assisted && (
                                        <Badge variant="outline" size="sm">
                                            {t("operatorQuiz.leaderboard.hints")}
                                        </Badge>
                                    )}
                                </span>
                            </td>
                            <Score run={run} />
                            <td className="text-right font-mono tabular-nums">{formatClock(run.elapsedMs)}</td>
                        </tr>
                    );
                })}
            </tbody>
        </table>
    );
}

function Skeleton(): React.ReactElement {
    return (
        <div className="flex flex-col gap-2" aria-busy="true">
            {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="h-10 animate-pulse rounded-lg bg-muted/60" />
            ))}
        </div>
    );
}

function Empty({ children }: { children: React.ReactNode }): React.ReactElement {
    return <div className="rounded-xl border border-border border-dashed px-4 py-10 text-center text-muted-foreground text-sm">{children}</div>;
}

function LoadFailed({ onRetry, busy }: { onRetry: () => void; busy: boolean }): React.ReactElement {
    const t: TypedT<typeof messages & typeof sharedMessages> = useT("tools");
    return (
        <Empty>
            <span className="flex flex-col items-center gap-3">
                {t("common.shared.couldntLoadTheLeaderboard")}
                <Button size="sm" variant="outline" loading={busy} onClick={onRetry}>
                    {t("operatorQuiz.action.retry")}
                </Button>
            </span>
        </Empty>
    );
}
