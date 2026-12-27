import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Search } from "lucide-react";
import * as React from "react";
import { Badge } from "#/components/ui/badge";
import { BreadcrumbLink } from "#/components/ui/breadcrumb";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { PageHeader } from "#/components/ui/page-header";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "#/components/ui/table";
import { silhouetteStatsQueryOptions } from "#/lib/api/silhouette-quiz";
import { useFormatters, useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { scoreMatch } from "#/lib/search/fuzzy";
import type { SilhouetteOperatorStat } from "#/types/generated/SilhouetteOperatorStat";
import type { IOperatorIndexEntry } from "#/types/operators";
import type { messages as sharedMessages } from "../../../lib/i18n/shared.messages";
import { artKindLabel, difficultyLabel } from "./impl/labels";
import type { ArtKind } from "./impl/silhouette";
import type { messages } from "./SilhouetteQuiz.messages";

const SHELL = "page-shell [--page-max:1200px]";
/** Plays an operator needs to be ranked once enough operators have them; below that, everyone played counts. */
const MIN_PLAYS = 5;
const LIST_SIZE = 10;
const TIER_VARIANT = { easy: "success", medium: "warning", hard: "error" } as const;

type T = TypedT<typeof messages & typeof sharedMessages>;

function TierBadge({ tier, t }: { tier: string; t: T }): React.ReactElement {
    const key = tier === "easy" || tier === "medium" ? tier : "hard";
    return <Badge variant={TIER_VARIANT[key]}>{difficultyLabel(t, key)}</Badge>;
}

function Avatar({ id, name, size = "size-9" }: { id: string; name: string; size?: string }): React.ReactElement {
    return (
        <span className={`${size} inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs`}>
            <OperatorAvatar charId={id} name={name} />
        </span>
    );
}

function MistakenFor({ op, nameOf, t }: { op: SilhouetteOperatorStat; nameOf: (id: string) => string; t: T }): React.ReactElement {
    if (op.mistakenFor.length === 0) return <span className="text-muted-foreground">-</span>;
    return (
        <ul className="m-0 flex list-none items-center gap-1 p-0">
            {op.mistakenFor.map((c) => {
                const label = t("silhouetteQuiz.stats.mistakenTimes", { name: nameOf(c.id), times: c.times });
                return (
                    <li key={c.id} title={label} aria-label={label}>
                        <Avatar id={c.id} name={nameOf(c.id)} size="size-7" />
                    </li>
                );
            })}
        </ul>
    );
}

interface IRankListProps {
    title: string;
    ops: SilhouetteOperatorStat[];
    nameOf: (id: string) => string;
    t: T;
}

function RankList({ title, ops, nameOf, t }: IRankListProps): React.ReactElement {
    return (
        <section className="min-w-0 rounded-2xl border bg-card p-4 sm:p-5">
            <div className="mb-3 flex items-baseline justify-between gap-3">
                <h2 className="m-0 font-semibold text-base">{title}</h2>
                <span className="text-muted-foreground text-xs max-sm:hidden">{t("silhouetteQuiz.stats.col.mistakenFor")}</span>
            </div>
            <ol className="m-0 flex list-none flex-col gap-1 p-0">
                {ops.map((op, i) => (
                    <li key={op.id} className="flex min-w-0 items-center gap-2.5 rounded-lg px-1 py-1.5 sm:gap-3">
                        <span className="w-5 shrink-0 text-right text-muted-foreground text-sm tabular-nums">{i + 1}</span>
                        <Avatar id={op.id} name={nameOf(op.id)} />
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate font-medium text-sm">{nameOf(op.id)}</span>
                            <span className="text-muted-foreground text-xs tabular-nums">
                                <span className="whitespace-nowrap">
                                    {t("silhouetteQuiz.stats.col.named")} {op.named}/{op.plays}
                                </span>{" "}
                                ·{" "}
                                <span className="whitespace-nowrap">
                                    {t("silhouetteQuiz.stats.col.points")} {(op.points / op.plays).toFixed(1)}
                                </span>
                            </span>
                        </span>
                        <span className="max-sm:hidden">
                            <MistakenFor op={op} nameOf={nameOf} t={t} />
                        </span>
                        <TierBadge tier={op.tier} t={t} />
                    </li>
                ))}
            </ol>
        </section>
    );
}

/** What players miss in the Silhouette Quiz: by kind of art, by operator, and who they take them for. */
export function SilhouetteStats({ operators }: { operators: IOperatorIndexEntry[] }): React.ReactElement {
    const t: T = useT("tools");
    const { number, percent, time } = useFormatters();
    const server = useGamedataServer();
    const query = useQuery(silhouetteStatsQueryOptions(server));
    const [filter, setFilter] = React.useState("");
    const names = React.useMemo(() => new Map(operators.map((op) => [op.id, op])), [operators]);
    const nameOf = React.useCallback((id: string) => names.get(id)?.name ?? id, [names]);

    const header = (
        <PageHeader
            breadcrumbLabel="breadcrumb"
            breadcrumb={[
                t("silhouetteQuiz.breadcrumb.fun"),
                <BreadcrumbLink key="quiz" render={<Link to="/tools/silhouette-quiz" />}>
                    {t("silhouetteQuiz.title")}
                </BreadcrumbLink>,
                t("silhouetteQuiz.stats.open"),
            ]}
            title={t("silhouetteQuiz.stats.title")}
            description={t("silhouetteQuiz.stats.description")}
        />
    );

    if (query.isPending)
        return (
            <div className={SHELL}>
                {header}
                <div className="mt-6 flex flex-col gap-4 sm:mt-8" aria-busy="true">
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
                        {[0, 1, 2, 3, 4].map((i) => (
                            <div key={i} className="h-24 animate-pulse rounded-xl bg-muted/60" />
                        ))}
                    </div>
                    <div className="h-80 animate-pulse rounded-2xl bg-muted/60" />
                </div>
            </div>
        );
    if (query.isError)
        return (
            <div className={SHELL}>
                {header}
                <div className="mt-6 flex flex-col items-start gap-4 rounded-2xl border border-dashed p-6 sm:mt-8 sm:p-8">
                    <p className="m-0 text-muted-foreground">{t("silhouetteQuiz.stats.loadFailed")}</p>
                    <Button variant="outline" loading={query.isFetching} onClick={() => void query.refetch()}>
                        {t("silhouetteQuiz.action.retry")}
                    </Button>
                </div>
            </div>
        );

    const stats = query.data;
    if (stats.rounds === 0)
        return (
            <div className={SHELL}>
                {header}
                <p className="mt-6 rounded-2xl border border-dashed p-6 text-muted-foreground sm:mt-8 sm:p-8">{t("silhouetteQuiz.stats.none")}</p>
            </div>
        );

    const named = stats.kinds.reduce((sum, k) => sum + k.named, 0);
    const ranked = stats.operators.filter((op) => op.plays >= MIN_PLAYS);
    // The server orders by ease, so a well-played operator outranks one seen twice even here.
    const pool = ranked.length >= LIST_SIZE * 2 ? ranked : stats.operators;
    const minPlays = pool === ranked ? MIN_PLAYS : 1;
    const hardest = pool.slice(0, LIST_SIZE);
    const easiest = pool.slice(hardest.length).slice(-LIST_SIZE).reverse();
    const shown = filter.trim() ? stats.operators.filter((op) => scoreMatch(filter, { name: nameOf(op.id), extra: names.get(op.id)?.appellation }) > 0) : stats.operators;

    return (
        <div className={SHELL}>
            {header}
            <dl className="m-0 mt-6 grid grid-cols-2 gap-2 sm:mt-8 sm:gap-3 lg:grid-cols-5">
                <div className="rounded-xl bg-muted/40 px-3 py-3 sm:px-4">
                    <dt className="text-muted-foreground text-xs">{t("silhouetteQuiz.stats.rounds")}</dt>
                    <dd className="m-0 mt-0.5 font-bold text-2xl tabular-nums sm:text-3xl">{number(stats.rounds)}</dd>
                </div>
                <div className="rounded-xl bg-muted/40 px-3 py-3 sm:px-4">
                    <dt className="text-muted-foreground text-xs">{t("silhouetteQuiz.stats.namedRate")}</dt>
                    <dd className="m-0 mt-0.5 font-bold text-2xl tabular-nums sm:text-3xl">{percent(named / stats.rounds)}</dd>
                </div>
                {stats.kinds.map((k) => (
                    <div key={k.kind} className="rounded-xl border bg-card px-3 py-3 max-lg:last:odd:col-span-2 sm:px-4">
                        <dt className="text-muted-foreground text-xs">{artKindLabel(t, k.kind as ArtKind)}</dt>
                        <dd className="m-0 mt-0.5">
                            <span className="font-bold text-2xl tabular-nums">{percent(k.named / Math.max(1, k.plays))}</span>
                            <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                <span className="block h-full rounded-full bg-primary" style={{ width: `${(100 * k.named) / Math.max(1, k.plays)}%` }} />
                            </span>
                            <span className="mt-1.5 block text-muted-foreground text-xs tabular-nums">{t("silhouetteQuiz.stats.kindLine", { named: k.named, plays: k.plays })}</span>
                        </dd>
                    </div>
                ))}
            </dl>
            <p className="m-0 mt-2 text-muted-foreground text-xs">{t("silhouetteQuiz.stats.updated", { time: time(stats.updatedAt, { hour: "numeric", minute: "2-digit" }) })}</p>

            <div className="mt-6 grid gap-4 sm:mt-8 lg:grid-cols-2">
                <RankList title={t("silhouetteQuiz.stats.hardest")} ops={hardest} nameOf={nameOf} t={t} />
                {easiest.length > 0 && <RankList title={t("silhouetteQuiz.stats.easiest")} ops={easiest} nameOf={nameOf} t={t} />}
            </div>
            <p className="m-0 mt-2 text-muted-foreground text-xs">
                {t("silhouetteQuiz.stats.minPlays", { count: minPlays })} {t("silhouetteQuiz.difficulty.note")}
            </p>

            <section className="mt-8 rounded-2xl border bg-card p-4 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="m-0 font-semibold text-base">{t("silhouetteQuiz.stats.all")}</h2>
                    <div className="relative w-full sm:w-64">
                        <label htmlFor="silhouette-stats-filter" className="sr-only">
                            {t("silhouetteQuiz.stats.filter")}
                        </label>
                        <Search className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                        <Input id="silhouette-stats-filter" type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("silhouetteQuiz.stats.filter")} className="pl-8" />
                    </div>
                </div>
                {shown.length === 0 ? (
                    <p className="m-0 py-6 text-center text-muted-foreground text-sm">{t("silhouetteQuiz.stats.noMatch")}</p>
                ) : (
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead>{t("common.shared.operator")}</TableHead>
                                <TableHead className="max-sm:hidden">{t("silhouetteQuiz.stats.col.tier")}</TableHead>
                                <TableHead className="text-right">{t("silhouetteQuiz.stats.col.named")}</TableHead>
                                <TableHead className="text-right">{t("silhouetteQuiz.stats.col.points")}</TableHead>
                                <TableHead className="max-sm:hidden">{t("silhouetteQuiz.stats.col.mistakenFor")}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {shown.map((op) => (
                                <TableRow key={op.id}>
                                    <TableCell className="w-full max-w-0">
                                        <span className="flex min-w-0 items-center gap-2">
                                            <Avatar id={op.id} name={nameOf(op.id)} size="size-7" />
                                            <span className="flex min-w-0 flex-col items-start gap-0.5">
                                                <span className="max-w-full truncate" title={nameOf(op.id)}>
                                                    {nameOf(op.id)}
                                                </span>
                                                <span className="sm:hidden">
                                                    <TierBadge tier={op.tier} t={t} />
                                                </span>
                                            </span>
                                        </span>
                                    </TableCell>
                                    <TableCell className="max-sm:hidden">
                                        <TierBadge tier={op.tier} t={t} />
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">
                                        {op.named}/{op.plays}
                                    </TableCell>
                                    <TableCell className="text-right tabular-nums">{(op.points / op.plays).toFixed(1)}</TableCell>
                                    <TableCell className="max-sm:hidden">
                                        <MistakenFor op={op} nameOf={nameOf} t={t} />
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                )}
            </section>
        </div>
    );
}
