import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Shirt } from "lucide-react";
import type * as React from "react";
import { formatClock } from "#/components/tools/operator-quiz/impl/quiz";
import { Badge } from "#/components/ui/badge";
import { BreadcrumbLink } from "#/components/ui/breadcrumb";
import { Button } from "#/components/ui/button";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { PageHeader } from "#/components/ui/page-header";
import { useAuth } from "#/hooks/use-auth";
import { silhouetteRunQueryOptions } from "#/lib/api/silhouette-quiz";
import { upcomingQueryOptions } from "#/lib/api/upcoming";
import { useFormatters, useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { DEFAULT_AVATAR_ID } from "#/lib/utils";
import type { IOperatorIndexEntry } from "#/types/operators";
import { RoundGrid } from "./impl/components/RoundGrid";
import { RunLinkActions } from "./impl/components/RunLinkActions";
import { artLabel, modeLabel, poolLabel } from "./impl/labels";
import { cnOnlySources } from "./impl/silhouette";
import type { messages } from "./SilhouetteQuiz.messages";

const SHELL = "page-shell [--page-max:1200px]";

/** A posted run's own page: who played, the options, and every round. */
export function SilhouetteRun({ id, operators }: { id: string; operators: IOperatorIndexEntry[] }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("tools");
    const { date } = useFormatters();
    const { user } = useAuth();
    const query = useQuery(silhouetteRunQueryOptions(id, user?.id ?? null));
    const gamedataServer = useGamedataServer();
    // A with-CN run names CN-only operators: CN's roster less the run's own server, not the reader's.
    const upcoming = useQuery({ ...upcomingQueryOptions(query.data?.run.server ?? gamedataServer), enabled: !!query.data?.run.withCn });
    const cnEntries = cnOnlySources(upcoming.data ?? []);
    const cnIds = new Set(cnEntries.map((op) => op.id));
    const names = new Map([...cnEntries, ...operators].map((op) => [op.id, op.name]));
    const header = (
        <PageHeader
            breadcrumbLabel="breadcrumb"
            breadcrumb={[
                t("silhouetteQuiz.breadcrumb.fun"),
                <BreadcrumbLink key="quiz" render={<Link to="/tools/silhouette-quiz" />}>
                    {t("silhouetteQuiz.title")}
                </BreadcrumbLink>,
                t("silhouetteQuiz.run.breadcrumb"),
            ]}
            title={query.data ? t("silhouetteQuiz.run.title", { name: query.data.user.name }) : t("silhouetteQuiz.run.breadcrumb")}
        />
    );

    if (query.isPending)
        return (
            <div className={SHELL}>
                {header}
                <div className="mt-6 flex flex-col gap-4 sm:mt-8" aria-busy="true">
                    <div className="h-64 animate-pulse rounded-2xl bg-muted/60" />
                </div>
            </div>
        );
    if (query.isError || query.data === null) {
        const missing = query.data === null;
        return (
            <div className={SHELL}>
                {header}
                <div className="mt-6 flex flex-col items-start gap-4 rounded-2xl border border-dashed p-6 sm:mt-8 sm:p-8">
                    <p className="m-0 text-muted-foreground">{missing ? t("silhouetteQuiz.run.notFound") : t("silhouetteQuiz.run.loadFailed")}</p>
                    {!missing && (
                        <Button variant="outline" loading={query.isFetching} onClick={() => void query.refetch()}>
                            {t("silhouetteQuiz.action.retry")}
                        </Button>
                    )}
                </div>
            </div>
        );
    }

    const { run, user: player, rounds } = query.data;
    const server = run.server === "cn" ? "cn" : "en";
    const pool = poolLabel(t, run.pool);
    const art = artLabel(t, run.art);

    return (
        <div className={SHELL}>
            {header}
            <section className="mt-6 rounded-2xl border bg-card p-4 sm:mt-8 sm:p-8">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <Link to="/user/$id" params={{ id: player.uid }} className="group flex min-w-0 items-center gap-3 rounded-lg py-1 pr-2 focus-visible:outline-2 focus-visible:outline-ring">
                        <span className="size-10 shrink-0 overflow-hidden rounded-full bg-muted">
                            <OperatorAvatar charId={player.avatarId ?? DEFAULT_AVATAR_ID} name={player.name} />
                        </span>
                        <span className="flex min-w-0 flex-col">
                            <span className="truncate font-medium group-hover:underline">{player.name}</span>
                            <span className="text-muted-foreground text-xs">{date(run.createdAt)}</span>
                        </span>
                    </Link>
                    <RunLinkActions runId={run.id} view={false} />
                </div>
                <p className="m-0 mt-4 font-bold text-4xl tabular-nums sm:text-5xl">{t("silhouetteQuiz.result.score", { score: run.score })}</p>
                <p className="m-0 mt-1 text-muted-foreground tabular-nums">
                    {t("silhouetteQuiz.result.named", { named: run.named, total: run.rounds })}
                    <span aria-hidden="true"> · </span>
                    <span className="sr-only">, {t("silhouetteQuiz.leaderboard.col.time")} </span>
                    {formatClock(run.elapsedMs)}
                </p>
                <ul aria-label={t("silhouetteQuiz.options.title")} className="m-0 mt-3 flex list-none flex-wrap gap-1.5 p-0">
                    <li>
                        <Badge variant="outline">{modeLabel(t, run.mode)}</Badge>
                    </li>
                    <li>
                        <Badge variant="outline">
                            {run.art.includes("o") && <Shirt aria-hidden="true" />}
                            {art}
                        </Badge>
                    </li>
                    <li>
                        <Badge variant="outline">{pool}</Badge>
                    </li>
                    {run.withCn && (
                        <li>
                            <Badge variant="outline">{t("silhouetteQuiz.options.withCn")}</Badge>
                        </li>
                    )}
                </ul>
                <h2 className="sr-only">{t("silhouetteQuiz.run.rounds")}</h2>
                <div className="mt-5">
                    {rounds.length > 0 ? (
                        <RoundGrid rounds={rounds.map((r) => ({ id: r.id, skin: r.skin, variant: r.variant === 2 ? 2 : 1, named: r.named, points: r.points, guesses: r.guesses }))} nameOf={(opId) => names.get(opId) ?? opId} server={server} cnIds={run.withCn ? cnIds : undefined} t={t} />
                    ) : (
                        <p className="m-0 rounded-xl border border-dashed px-4 py-6 text-center text-muted-foreground text-sm">{t("silhouetteQuiz.run.noRounds")}</p>
                    )}
                </div>
            </section>
        </div>
    );
}
