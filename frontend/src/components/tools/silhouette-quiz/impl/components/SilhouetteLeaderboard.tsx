import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowDown, ChevronRight, Shirt, Trophy } from "lucide-react";
import * as React from "react";
import { formatClock } from "#/components/tools/operator-quiz/impl/quiz";
import { Badge } from "#/components/ui/badge";
import { Button } from "#/components/ui/button";
import { Dialog, DialogDescription, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "#/components/ui/dialog";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { Tabs, TabsList, TabsPanel, TabsTab } from "#/components/ui/tabs";
import { Toggle } from "#/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { mySilhouetteRunsQueryOptions, silhouetteLeaderboardQueryOptions } from "#/lib/api/silhouette-quiz";
import { authActions } from "#/lib/auth/store";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn, DEFAULT_AVATAR_ID } from "#/lib/utils";
import type { SilhouetteBoardEntry } from "#/types/generated/SilhouetteBoardEntry";
import type { SilhouetteRun } from "#/types/generated/SilhouetteRun";
import type { messages as sharedMessages } from "../../../../../lib/i18n/shared.messages";
import type { messages as operatorQuizMessages } from "../../../operator-quiz/OperatorQuiz.messages";
import type { messages } from "../../SilhouetteQuiz.messages";
import { artKindLabel, difficultyLabel, runLabelParts } from "../labels";
import { ART_KINDS, artOf, type BoardSort, hasCnData, POOLS, type SilhouetteArt, type SilhouetteMode, type SilhouettePool } from "../silhouette";
import { ModeToggleItems } from "./ModeToggleItems";
import { useMistakenFor } from "./useMistakenFor";

interface ISilhouetteLeaderboardProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    server: string;
    /** The board shown on opening: the options of the run just played. */
    mode: SilhouetteMode;
    art: SilhouetteArt;
    pool: SilhouettePool;
    withCn: boolean;
    viewerId: string | null;
    nameOf: (id: string) => string;
    /** The posted run just played, marked in both tabs. */
    highlightRunId: string | null;
}

type Tab = "top" | "mine";

const SORTS: readonly BoardSort[] = ["best", "points", "runs"];
const ROW = "[&>td]:border-border/60 [&>td]:border-b [&>td]:px-1.5 [&>td]:py-2 sm:[&>td]:px-2 [&>td]:align-top";
const HEAD = "whitespace-nowrap border-border border-b px-1.5 pb-2 font-medium sm:px-2";

export function SilhouetteLeaderboard({ open, onOpenChange, server, mode: initialMode, art: initialArt, pool: initialPool, withCn: initialWithCn, viewerId, nameOf, highlightRunId }: ISilhouetteLeaderboardProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof operatorQuizMessages> = useT("tools");
    const [tab, setTab] = React.useState<Tab>("top");
    const [mode, setMode] = React.useState(initialMode);
    const [art, setArt] = React.useState(initialArt);
    const [pool, setPool] = React.useState(initialPool);
    const [withCn, setWithCn] = React.useState(initialWithCn);
    const [sort, setSort] = React.useState<BoardSort>("best");
    const cnAvailable = !hasCnData(server);

    React.useEffect(() => {
        if (!open) return;
        setMode(initialMode);
        setArt(initialArt);
        setPool(initialPool);
        setWithCn(initialWithCn);
    }, [open, initialMode, initialArt, initialPool, initialWithCn]);

    const runLabel = (run: SilhouetteRun) => runLabelParts(t, run).join(" · ");

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogPopup className="sm:max-w-2xl">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Trophy className="size-5 text-primary" aria-hidden="true" />
                        {t("operatorQuiz.leaderboard.open")}
                    </DialogTitle>
                    <DialogDescription>{t("silhouetteQuiz.leaderboard.description")}</DialogDescription>
                </DialogHeader>
                <DialogPanel>
                    <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)}>
                        <TabsList variant="underline" className="mb-4">
                            <TabsTab value="top">{t("silhouetteQuiz.leaderboard.tab.top")}</TabsTab>
                            <TabsTab value="mine">{t("silhouetteQuiz.leaderboard.tab.mine")}</TabsTab>
                        </TabsList>
                        <TabsPanel value="top" className="flex flex-col gap-4">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                <ToggleGroup aria-label={t("silhouetteQuiz.options.mode")} value={[mode]} onValueChange={(next) => next[0] && setMode(next[0] as SilhouetteMode)} variant="outline" size="sm">
                                    <ModeToggleItems t={t} />
                                </ToggleGroup>
                                <ToggleGroup
                                    aria-label={t("silhouetteQuiz.options.art")}
                                    multiple
                                    value={[...art]}
                                    onValueChange={(next) => {
                                        const picked = artOf(next as string[]);
                                        if (picked) setArt(picked);
                                    }}
                                    variant="outline"
                                    size="sm"
                                >
                                    {ART_KINDS.map((kind) => (
                                        <ToggleGroupItem key={kind} value={kind}>
                                            {artKindLabel(t, kind)}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                                <ToggleGroup aria-label={t("silhouetteQuiz.options.difficulty")} value={[pool]} onValueChange={(next) => next[0] && setPool(next[0] as SilhouettePool)} variant="outline" size="sm">
                                    {POOLS.map((p) => (
                                        <ToggleGroupItem key={p} value={p}>
                                            {difficultyLabel(t, p)}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                                {cnAvailable && (
                                    <Toggle variant="outline" size="sm" pressed={withCn} onPressedChange={setWithCn}>
                                        {t("silhouetteQuiz.options.withCn")}
                                    </Toggle>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-muted-foreground text-sm">{t("silhouetteQuiz.leaderboard.sortBy")}</span>
                                <ToggleGroup aria-label={t("silhouetteQuiz.leaderboard.sortBy")} value={[sort]} onValueChange={(next) => next[0] && setSort(next[0] as BoardSort)} variant="outline" size="sm">
                                    {SORTS.map((key) => (
                                        <ToggleGroupItem key={key} value={key}>
                                            {sortLabel(t, key)}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                            </div>
                            {open && tab === "top" && <TopPlayers server={server} mode={mode} art={art} pool={pool} withCn={cnAvailable && withCn} sort={sort} viewerId={viewerId} nameOf={nameOf} highlightRunId={highlightRunId} />}
                        </TabsPanel>
                        <TabsPanel value="mine">{open && tab === "mine" && <MyRuns server={server} viewerId={viewerId} highlightRunId={highlightRunId} runLabel={runLabel} />}</TabsPanel>
                    </Tabs>
                </DialogPanel>
            </DialogPopup>
        </Dialog>
    );
}

function sortLabel(t: TypedT<typeof messages>, sort: BoardSort): string {
    if (sort === "points") return t("silhouetteQuiz.leaderboard.sort.points");
    if (sort === "runs") return t("silhouetteQuiz.leaderboard.sort.runs");
    return t("silhouetteQuiz.leaderboard.sort.best");
}

interface ITopPlayersProps {
    server: string;
    withCn: boolean;
    mode: string;
    art: string;
    pool: string;
    sort: BoardSort;
    viewerId: string | null;
    nameOf: (id: string) => string;
    highlightRunId: string | null;
}

function TopPlayers({ server, mode, art, pool, withCn, sort, viewerId, nameOf, highlightRunId }: ITopPlayersProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof operatorQuizMessages & typeof sharedMessages> = useT("tools");
    const board = useQuery(silhouetteLeaderboardQueryOptions({ server, mode, art, pool, withCn, sort }, viewerId));

    if (board.isPending) return <Skeleton />;
    if (board.isError) return <LoadFailed onRetry={() => void board.refetch()} busy={board.isFetching} />;

    const { entries, me } = board.data;
    const meListed = me !== null && entries.some((e) => e.user.id === me.user.id);
    if (entries.length === 0 && !me) return <Empty>{t("silhouetteQuiz.leaderboard.empty")}</Empty>;
    // A phone has room for one tally column: Points, or Runs when ranking by runs.
    const pointsCol = sort === "runs" ? "max-sm:hidden" : undefined;
    const runsCol = sort === "runs" ? undefined : "max-sm:hidden";
    const sortHead = (key: BoardSort, className: string, label: string) => (
        <th scope="col" aria-sort={key === sort ? "descending" : undefined} className={cn(HEAD, className, key === sort && "text-foreground")}>
            <span className="inline-flex items-center gap-0.5">
                {key === sort && <ArrowDown className="size-3" aria-hidden="true" />}
                {label}
            </span>
        </th>
    );

    return (
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
            <thead>
                <tr className="text-left text-muted-foreground text-xs">
                    <th scope="col" className={cn(HEAD, "w-8 sm:w-14")}>
                        {t("silhouetteQuiz.leaderboard.col.rank")}
                    </th>
                    <th scope="col" className={HEAD}>
                        {t("common.shared.player")}
                    </th>
                    {sortHead("best", "w-14 text-right sm:w-24", t("silhouetteQuiz.leaderboard.col.best"))}
                    {sortHead("points", cn("w-14 text-right sm:w-16", pointsCol), t("silhouetteQuiz.leaderboard.col.points"))}
                    {sortHead("runs", cn("w-12 text-right sm:w-14", runsCol), t("silhouetteQuiz.leaderboard.col.runs"))}
                    <th scope="col" className={cn(HEAD, "w-20 text-right max-sm:hidden")}>
                        {t("silhouetteQuiz.leaderboard.col.time")}
                    </th>
                    <th scope="col" className={cn(HEAD, "w-9")}>
                        <span className="sr-only">{t("silhouetteQuiz.run.view")}</span>
                    </th>
                </tr>
            </thead>
            <tbody>
                {entries.map((entry) => (
                    <BoardRow key={entry.user.id} entry={entry} you={entry.user.id === me?.user.id} nameOf={nameOf} highlightRunId={highlightRunId} pointsCol={pointsCol} runsCol={runsCol} />
                ))}
                {me && !meListed && (
                    <>
                        {entries.length > 0 && (
                            <tr>
                                <td colSpan={7} className="py-1 text-center text-muted-foreground">
                                    <span aria-hidden="true">⋯</span>
                                </td>
                            </tr>
                        )}
                        <BoardRow entry={me} you nameOf={nameOf} highlightRunId={highlightRunId} pointsCol={pointsCol} runsCol={runsCol} />
                    </>
                )}
            </tbody>
        </table>
    );
}

interface IBoardRowProps {
    entry: SilhouetteBoardEntry;
    you: boolean;
    nameOf: (id: string) => string;
    highlightRunId: string | null;
    pointsCol: string | undefined;
    runsCol: string | undefined;
}

function BoardRow({ entry, you, nameOf, highlightRunId, pointsCol, runsCol }: IBoardRowProps): React.ReactElement {
    const t: TypedT<typeof messages & typeof operatorQuizMessages & typeof sharedMessages> = useT("tools");
    const { run, user, rank } = entry;
    return (
        <tr aria-current={you || undefined} className={cn(ROW, you && "bg-primary/8")}>
            <td className={cn("font-mono font-semibold tabular-nums", rank <= 3 ? "text-primary" : "text-muted-foreground")}>{rank}</td>
            <td className="min-w-0">
                <span className="flex min-w-0 items-center gap-2">
                    <span className="size-7 shrink-0 overflow-hidden rounded-full bg-muted">
                        <OperatorAvatar charId={user.avatarId ?? DEFAULT_AVATAR_ID} name={user.name} />
                    </span>
                    <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <Link to="/user/$id" params={{ id: user.uid }} title={user.name} className="truncate hover:underline">
                            {user.name}
                        </Link>
                        {you && (
                            <Badge variant="tint" size="sm">
                                {run.id === highlightRunId ? t("silhouetteQuiz.leaderboard.thisRun") : t("common.shared.you")}
                            </Badge>
                        )}
                    </span>
                </span>
                <OperatorStrip rounds={entry.preview} total={run.rounds} nameOf={nameOf} />
            </td>
            <Score run={run} />
            <td className={cn("text-right font-mono font-semibold tabular-nums", pointsCol)}>{entry.points}</td>
            <td className={cn("text-right font-mono tabular-nums", runsCol)}>{entry.runs}</td>
            <td className="text-right font-mono tabular-nums max-sm:hidden">{formatClock(run.elapsedMs)}</td>
            <td className="!px-0 text-right">
                <ViewRunLink id={run.id} />
            </td>
        </tr>
    );
}

/** The best run's operators: avatars, the named ones in full colour; hover or tap one for what it was taken for. */
function OperatorStrip({ rounds, total, nameOf }: { rounds: SilhouetteBoardEntry["preview"]; total: number; nameOf: (id: string) => string }): React.ReactElement | null {
    const t: TypedT<typeof messages> = useT("tools");
    const mistakenFor = useMistakenFor(nameOf);
    if (!rounds?.length) return null; // absent from a backend older than the board previews
    const more = total - rounds.length;
    return (
        <ul aria-label={t("silhouetteQuiz.leaderboard.operators")} className="m-0 mt-1.5 flex list-none flex-wrap items-center gap-1 p-0 sm:pl-9">
            {rounds.map((r) => {
                const name = nameOf(r.id);
                const outcome = r.named ? t("silhouetteQuiz.result.roundNamed", { name, points: r.points }) : t("silhouetteQuiz.result.roundMissed", { name });
                const mistaken = mistakenFor(r.guesses);
                return (
                    <li key={r.id} className={cn("size-6 overflow-hidden rounded-md bg-muted ring-1", r.named ? "ring-success/50" : "opacity-40 ring-destructive/50 grayscale")}>
                        <Tooltip>
                            {/* No render prop: the kit opens a bare trigger button on tap, which a custom button would forfeit. */}
                            <TooltipTrigger aria-label={mistaken ? `${outcome}. ${mistaken}` : outcome} className="block size-full cursor-default rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
                                <OperatorAvatar charId={r.id} name={name} />
                            </TooltipTrigger>
                            <TooltipPopup className="max-w-64">
                                <span className="block font-medium">{name}</span>
                                {mistaken && <span className="block text-muted-foreground">{mistaken}</span>}
                            </TooltipPopup>
                        </Tooltip>
                    </li>
                );
            })}
            {more > 0 && <li className="text-muted-foreground text-xs tabular-nums">+{more}</li>}
        </ul>
    );
}

function ViewRunLink({ id }: { id: string }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("tools");
    return (
        <Link
            to="/tools/silhouette-quiz/run/$id"
            params={{ id }}
            aria-label={t("silhouetteQuiz.run.view")}
            title={t("silhouetteQuiz.run.view")}
            className="relative inline-grid size-8 place-items-center rounded-md text-muted-foreground transition-colors pointer-coarse:after:absolute pointer-coarse:after:-inset-1.5 hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
        >
            <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
    );
}

function Score({ run }: { run: SilhouetteRun }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("tools");
    return (
        <td className="text-right tabular-nums">
            <span className="block font-mono font-semibold">{run.score}</span>
            <span className="block text-muted-foreground text-xs">{t("silhouetteQuiz.leaderboard.named", { named: run.named, total: run.rounds })}</span>
        </td>
    );
}

function MyRuns({ server, viewerId, highlightRunId, runLabel }: { server: string; viewerId: string | null; highlightRunId: string | null; runLabel: (run: SilhouetteRun) => string }): React.ReactElement {
    const t: TypedT<typeof messages & typeof operatorQuizMessages & typeof sharedMessages> = useT("tools");
    const { date } = useFormatters();
    const runs = useQuery(mySilhouetteRunsQueryOptions(server, viewerId));

    if (!viewerId)
        return (
            <Empty>
                <span className="flex flex-col items-center gap-3">
                    {t("silhouetteQuiz.leaderboard.mine.signIn")}
                    <Button size="sm" onClick={() => authActions.openLoginDialog()}>
                        {t("common.shared.signIn")}
                    </Button>
                </span>
            </Empty>
        );
    if (runs.isPending) return <Skeleton />;
    if (runs.isError) return <LoadFailed onRetry={() => void runs.refetch()} busy={runs.isFetching} />;
    if (runs.data.length === 0) return <Empty>{t("silhouetteQuiz.leaderboard.mine.empty")}</Empty>;

    return (
        <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
            <thead>
                <tr className="text-left text-muted-foreground text-xs">
                    <th scope="col" className="border-border border-b px-2 pb-2 font-medium">
                        {t("common.shared.date")}
                    </th>
                    <th scope="col" className="w-20 border-border border-b px-2 pb-2 text-right font-medium sm:w-24">
                        {t("silhouetteQuiz.leaderboard.col.score")}
                    </th>
                    <th scope="col" className="w-20 border-border border-b px-2 pb-2 text-right font-medium sm:w-24">
                        {t("silhouetteQuiz.leaderboard.col.time")}
                    </th>
                    <th scope="col" className={cn(HEAD, "w-9")}>
                        <span className="sr-only">{t("silhouetteQuiz.run.view")}</span>
                    </th>
                </tr>
            </thead>
            <tbody>
                {runs.data.map((run) => {
                    const mine = run.id === highlightRunId;
                    return (
                        <tr key={run.id} aria-current={mine || undefined} className={cn(ROW, mine && "bg-primary/8")}>
                            <td className="min-w-0">
                                <span className="block truncate">{date(run.createdAt)}</span>
                                <span className="flex flex-wrap items-center gap-1.5 text-muted-foreground text-xs">
                                    {run.art.includes("o") && <Shirt className="size-3" aria-hidden="true" />}
                                    {runLabel(run)}
                                    {mine && (
                                        <Badge variant="tint" size="sm">
                                            {t("silhouetteQuiz.leaderboard.thisRun")}
                                        </Badge>
                                    )}
                                </span>
                            </td>
                            <Score run={run} />
                            <td className="text-right font-mono tabular-nums">{formatClock(run.elapsedMs)}</td>
                            <td className="!px-0 text-right">
                                <ViewRunLink id={run.id} />
                            </td>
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
    const t: TypedT<typeof messages & typeof operatorQuizMessages & typeof sharedMessages> = useT("tools");
    return (
        <Empty>
            <span className="flex flex-col items-center gap-3">
                {t("common.shared.couldntLoadTheLeaderboard")}
                <Button size="sm" variant="outline" loading={busy} onClick={onRetry}>
                    {t("silhouetteQuiz.action.retry")}
                </Button>
            </span>
        </Empty>
    );
}
