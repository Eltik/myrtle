import { CalendarClock, Users } from "lucide-react";
import type React from "react";
import { Button } from "#/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "#/components/ui/empty";
import { Kicker } from "#/components/ui/kicker";
import { LoadFailed } from "#/components/ui/load-failed";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { ServerCode } from "../../constants";
import { ServerFilter } from "../ServerFilter";
import type { messages } from "./DistributionFrame.messages";

export const CARD = "rounded-2xl border border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.04)]";

interface IStat {
    label: string;
    value: string;
    note?: string;
}

export function DistributionHeader({ title, blurb, computedAt, server, onServer, tint }: { title: string; blurb: string; computedAt: string | null; server: ServerCode | "All"; onServer: (next: ServerCode | "All") => void; tint: string }) {
    const t: TypedT<typeof messages> = useT("user");
    const f = useFormatters();
    return (
        <section className="relative overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
            <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-px h-px bg-linear-to-r from-transparent via-primary/60 to-transparent" />
            <div
                aria-hidden
                className="pointer-events-none absolute inset-0"
                style={{ background: `radial-gradient(ellipse 80% 60% at 60% 40%, color-mix(in oklab, ${tint} 8%, transparent), transparent 70%), radial-gradient(ellipse 60% 80% at 85% 15%, color-mix(in oklab, var(--chart-2) 7%, transparent), transparent 70%)` }}
            />
            <div className="relative grid gap-x-7 gap-y-4 px-4 py-4 sm:grid-cols-[1fr_auto] sm:px-6 sm:py-6">
                <div className="flex min-w-0 flex-col gap-1.5">
                    <h1 className="m-0 font-bold font-sans text-[22px] text-foreground leading-[1.1] tracking-tight sm:text-[28px]">{title}</h1>
                    <p className="m-0 max-w-[62ch] font-sans text-[13.5px] text-muted-foreground leading-snug">{blurb}</p>
                </div>
                <div className="flex flex-col items-stretch gap-2 self-start sm:items-end">
                    <ServerFilter server={server} onServer={onServer} />
                    {computedAt ? (
                        <span className="inline-flex items-center gap-1.5 font-sans text-muted-foreground text-xs sm:justify-end">
                            <CalendarClock className="size-3.5" aria-hidden />
                            {t("leaderboard.population.updated", { when: f.relative(computedAt) })}
                        </span>
                    ) : null}
                </div>
                <p className="col-span-full m-0 font-sans text-muted-foreground text-xs leading-snug">{t("leaderboard.population.scope")}</p>
            </div>
        </section>
    );
}

export function DistributionState({ state, onRetry, onAllServers, failedMessage }: { state: "pending" | "none" | "error"; onRetry?: () => void; onAllServers?: () => void; failedMessage?: string }) {
    const t: TypedT<typeof messages> = useT("user");
    if (state === "error") return <LoadFailed message={failedMessage} onRetry={onRetry} />;
    const pending = state === "pending";
    return (
        <div className={CARD}>
            <Empty className="py-10 md:py-14">
                <EmptyHeader>
                    <EmptyMedia variant="icon">{pending ? <CalendarClock aria-hidden className="text-primary" /> : <Users aria-hidden className="text-primary" />}</EmptyMedia>
                    <EmptyTitle>{pending ? t("leaderboard.population.pending.title") : t("leaderboard.population.none.title")}</EmptyTitle>
                    <EmptyDescription>{pending ? t("leaderboard.population.pending.body") : t("leaderboard.population.none.body")}</EmptyDescription>
                </EmptyHeader>
                {!pending && onAllServers ? (
                    <Button variant="outline" size="sm" onClick={onAllServers}>
                        {t("leaderboard.population.none.allServers")}
                    </Button>
                ) : null}
            </Empty>
        </div>
    );
}

export function DistributionSkeleton() {
    return (
        <div className={`${CARD} flex flex-col gap-2 p-4`} aria-busy="true">
            {Array.from({ length: 8 }, (_, i) => (
                <span key={`row-${i.toString()}`} className="h-4 rounded bg-muted" style={{ width: `${92 - i * 7}%` }} />
            ))}
        </div>
    );
}

export function SignedOutNote() {
    const t: TypedT<typeof messages> = useT("user");
    return <p className="m-0 font-sans text-muted-foreground text-xs">{t("leaderboard.population.signedOut")}</p>;
}

export function YouFacts({ children }: { children: React.ReactNode }) {
    return <div className="flex flex-col gap-1 rounded-xl border border-primary/25 bg-primary/6 px-3.5 py-2.5 font-sans text-[13px] text-foreground leading-snug">{children}</div>;
}

export function StatRow({ stats }: { stats: IStat[] }) {
    return (
        <dl className="m-0 grid grid-cols-3 gap-3 sm:flex sm:flex-wrap sm:gap-x-8">
            {stats.map((s) => (
                <div key={s.label} className="flex min-w-0 flex-col gap-1">
                    <dt className="order-2">
                        <Kicker>{s.label}</Kicker>
                    </dt>
                    <dd className="order-1 m-0 flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:gap-1.5">
                        <span className="font-bold font-sans text-[20px] text-foreground tabular-nums leading-none tracking-tight">{s.value}</span>
                        {s.note ? <span className="font-sans text-muted-foreground text-xs tabular-nums">{s.note}</span> : null}
                    </dd>
                </div>
            ))}
        </dl>
    );
}
