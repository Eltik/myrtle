import { useMemo, useState } from "react";
import { Kicker } from "#/components/ui/kicker";
import { OperatorAvatar } from "#/components/ui/operator-avatar";
import { Skeleton } from "#/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "#/components/ui/toggle-group";
import type { IClientGachaRecords, IGachaItem } from "#/lib/api/gacha";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { professionLabel, rarityGradient, rarityInk } from "#/lib/utils";
import type { IOperatorIndexEntry } from "#/types/operators";
import type { messages as sharedMessages } from "../../../../lib/i18n/shared.messages";
import type { messages as leaderboardMessages } from "../../community/impl/Leaderboard.messages";
import type { messages as bannerHistoryMessages } from "./BannerHistory.messages";
import type { messages } from "./TopOperators.messages";

interface ITopOperatorsProps {
    records: IClientGachaRecords | null;
    operatorsById: Map<string, IOperatorIndexEntry>;
    isLoading: boolean;
}

interface IOperatorTally {
    charId: string;
    charName: string;
    star: number;
    count: number;
}

const STAR_TABS = [6, 5, 4] as const;
type StarTab = (typeof STAR_TABS)[number];

function tallyOperators(items: IGachaItem[]): IOperatorTally[] {
    const map = new Map<string, IOperatorTally>();
    for (const item of items) {
        const star = Number(item.star);
        const existing = map.get(item.charId);
        if (existing) {
            existing.count++;
        } else {
            map.set(item.charId, { charId: item.charId, charName: item.charName, star, count: 1 });
        }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
}

export function TopOperators({ records, operatorsById, isLoading }: ITopOperatorsProps) {
    const t: TypedT<typeof messages & typeof bannerHistoryMessages & typeof leaderboardMessages & typeof sharedMessages> = useT("gacha");
    const f = useFormatters();
    const [activeStar, setActiveStar] = useState<StarTab>(6);

    const allItems = useMemo<IGachaItem[]>(() => {
        if (!records) return [];
        return [...records.limited.records, ...records.linkage.records, ...records.regular.records, ...records.special.records, ...records.boot.records];
    }, [records]);

    const tallies = useMemo(() => tallyOperators(allItems), [allItems]);
    const filtered = useMemo(() => tallies.filter((t) => t.star === activeStar).slice(0, 20), [tallies, activeStar]);

    if (isLoading) {
        return (
            <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4.5 sm:p-[22px_24px]">
                <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-1.5">
                        <Skeleton className="h-2.5 w-24 rounded-full" />
                        <Skeleton className="h-5 w-40 rounded" />
                    </div>
                    <Skeleton className="h-7 w-28 rounded-lg" />
                </div>
                <div className="flex flex-col gap-2.5">
                    {Array.from({ length: 5 }).map((_, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton
                        <div key={i} className="flex items-center gap-3">
                            <Skeleton className="h-9 w-9 rounded-lg" />
                            <div className="flex flex-1 flex-col gap-1.5">
                                <Skeleton className="h-3 w-32 rounded" />
                                <Skeleton className="h-2 w-20 rounded" />
                            </div>
                            <Skeleton className="h-3 w-12 rounded" />
                        </div>
                    ))}
                </div>
            </section>
        );
    }

    if (!records) return null;

    const max = filtered[0]?.count ?? 1;

    return (
        <section className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-4.5 sm:p-[22px_24px]">
            <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <div>
                    <Kicker className="mb-1.5">{t("history.top.kicker")}</Kicker>
                    <h2 className="m-0 font-sans font-semibold text-[20px] text-foreground leading-[1.15] tracking-[-0.02em] sm:text-[22px]">{t("history.top.title")}</h2>
                </div>
                {/* Kit single-select group: aria-pressed, the pressed inset ring (not shade alone) and the coarse 44px hit area. */}
                <ToggleGroup
                    aria-label={t("common.shared.rarity")}
                    className="self-start sm:self-auto"
                    onValueChange={(next) => {
                        const star = STAR_TABS.find((s) => String(s) === next[0]);
                        if (star) setActiveStar(star);
                    }}
                    size="sm"
                    value={[String(activeStar)]}
                    variant="outline"
                >
                    {STAR_TABS.map((s) => (
                        <ToggleGroupItem key={s} className="px-3" value={String(s)}>
                            {s}★
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
            </header>

            {filtered.length === 0 ? (
                <div className="py-8 text-center font-sans text-muted-foreground text-sm">{t("history.top.empty", { rarity: activeStar })}</div>
            ) : (
                <div className="-mx-1 max-h-105 overflow-y-auto pr-1 pl-1 [scrollbar-color:var(--border)_transparent] [scrollbar-width:thin]">
                    <table className="w-full border-collapse">
                        <thead className="sticky top-0 z-10 bg-card">
                            <tr>
                                <th className="kicker w-8 border-border border-b bg-card px-1.5 py-2 text-left sm:w-10 sm:px-2">#</th>
                                <th className="kicker border-border border-b bg-card px-1.5 py-2 text-left sm:px-2">{t("common.shared.operator")}</th>
                                <th className="kicker border-border border-b bg-card px-1.5 py-2 text-right sm:px-2 sm:text-left">{t("history.top.col.copies")}</th>
                                <th className="kicker hidden w-40 border-border border-b bg-card px-2 py-2 text-left sm:table-cell">{t("history.top.col.frequency")}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {filtered.map((op, i) => {
                                const indexEntry = operatorsById.get(op.charId);
                                const name = op.charName || indexEntry?.name || op.charId;
                                const role = indexEntry ? professionLabel(indexEntry) : "";
                                const bar = (op.count / max) * 100;
                                return (
                                    <tr key={op.charId} className="not-last:border-border/50 not-last:border-b">
                                        <td className="w-8 whitespace-nowrap px-1.5 py-2.5 align-middle font-medium font-mono text-[11px] text-muted-foreground tabular-nums sm:w-10 sm:px-2">{String(i + 1).padStart(2, "0")}</td>
                                        <td className="px-1.5 py-2.5 align-middle sm:px-2">
                                            <div className="flex items-center gap-2 sm:gap-3">
                                                <span
                                                    className="relative inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg font-bold text-[11px] text-[oklch(0.18_0.04_30/0.85)] tracking-[-0.04em] shadow-[inset_0_1px_0_oklch(1_0_0/0.4),0_0_0_1px_oklch(0_0_0/0.1)] sm:h-9 sm:w-9"
                                                    style={{ background: rarityGradient(op.star) }}
                                                >
                                                    <OperatorAvatar charId={op.charId} name={name} className="block h-full w-full object-cover" />
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <div className="truncate font-sans font-semibold text-[13px] text-foreground sm:text-sm">{name}</div>
                                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-muted-foreground sm:gap-2">
                                                        <span style={{ color: rarityInk(op.star) }} className="text-[11px] tracking-wider">
                                                            {"★".repeat(op.star)}
                                                        </span>
                                                        {role ? <span className="hidden sm:inline">· {role}</span> : null}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className="whitespace-nowrap px-1.5 py-2.5 text-right align-middle font-medium font-mono text-[12px] text-foreground tabular-nums sm:w-20 sm:px-2 sm:pl-4 sm:text-left sm:text-[13px]">{f.number(op.count)}</td>
                                        <td className="hidden w-40 px-2 py-2.5 pr-2 align-middle sm:table-cell">
                                            <div className="flex items-center gap-2.5">
                                                <div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                                                    <div className="h-full rounded-full" style={{ width: `${bar}%`, background: "linear-gradient(90deg, var(--primary), oklch(0.78 0.16 25))" }} />
                                                </div>
                                                <span className="min-w-10 text-right font-mono text-[11px] text-muted-foreground tabular-nums">{op.count}×</span>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </section>
    );
}
