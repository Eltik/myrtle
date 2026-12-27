import type React from "react";
import { useFormatters, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { messages as sharedMessages } from "../../../../../../lib/i18n/shared.messages";
import type { messages as leaderboardMessages } from "../../../Leaderboard.messages";
import { peakUsers } from "../../distribution.helpers";
import { useShare } from "../../useShare";
import type { messages as standingCardMessages } from "../inventory/StandingCard.messages";
import type { messages } from "./PopulationTable.messages";

export interface IPopulationTableRow {
    key: string;
    label: React.ReactNode;
    /** A medal name, under the label. */
    detail?: React.ReactNode;
    users: number;
    share: number;
    atOrAbove: number | null;
    isCaller: boolean;
    fill: string;
}

export function rampFill(position: number): string {
    const pct = Math.round(Math.max(0, Math.min(1, position)) * 100);
    return `color-mix(in oklch, var(--primary) ${pct}%, var(--chart-2))`;
}

export const TRIMMED_FILL = "linear-gradient(90deg, var(--rarity-5), var(--rarity-6))";
export const NONE_FILL = "color-mix(in srgb, var(--chart-3) 70%, transparent)";

const HEAD = "pb-1.5 font-medium font-mono text-[10.5px] text-muted-foreground uppercase tracking-[0.12em]";

/** `compact` drops the at-or-above figure at every width. */
export function PopulationTable({ caption, levelHeader, rows, compact }: { caption: string; levelHeader: string; rows: IPopulationTableRow[]; compact?: boolean }) {
    const t: TypedT<typeof messages & typeof leaderboardMessages & typeof standingCardMessages & typeof sharedMessages> = useT("user");
    const f = useFormatters();
    const pct = useShare();
    const peak = peakUsers(rows);
    const cell = compact ? "py-1" : "py-1.5";
    const level = compact ? "w-[6.5rem] sm:w-[8rem]" : "w-[7rem] sm:w-[12rem]";
    return (
        <table className="w-full border-collapse font-sans text-[12.5px]">
            <caption className="sr-only">{caption}</caption>
            <thead>
                <tr className="border-border border-b text-left">
                    <th scope="col" className={cn(HEAD, "text-left", level)}>
                        {levelHeader}
                    </th>
                    <th aria-hidden className="pb-1.5" />
                    <th scope="col" className={cn(HEAD, "w-[4.5rem] pl-2 text-right")}>
                        {t("common.shared.players")}
                    </th>
                    <th scope="col" className={cn(HEAD, "w-[3.5rem] pl-2 text-right")}>
                        {t("leaderboard.population.col.share")}
                    </th>
                    {compact ? null : (
                        <th scope="col" className={cn(HEAD, "hidden w-[5rem] pl-2 text-right sm:table-cell")}>
                            {t("leaderboard.population.col.atOrAbove")}
                        </th>
                    )}
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr key={row.key} className={cn("border-border/50 border-b last:border-b-0", row.isCaller && "bg-primary/8")} aria-current={row.isCaller ? "true" : undefined}>
                        <th scope="row" className={cn("pr-2 text-left align-top font-normal", cell, level, row.isCaller && "shadow-[inset_2px_0_0_var(--primary)]")}>
                            <span className={cn("flex min-w-0 flex-col gap-0.5", row.isCaller && "pl-1.5")}>
                                <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                    <span className="font-semibold text-foreground tabular-nums">{row.label}</span>
                                    {row.isCaller ? <span className="whitespace-nowrap rounded-full bg-primary px-1.5 py-px font-semibold text-[10px] text-primary-foreground uppercase leading-tight tracking-wide">{t("common.shared.you")}</span> : null}
                                </span>
                                {row.detail ? <span className="break-words text-[11px] text-muted-foreground leading-snug">{row.detail}</span> : null}
                                {!compact && row.atOrAbove != null ? <span className="text-[11px] text-muted-foreground tabular-nums sm:hidden">{t("leaderboard.population.atOrAboveLine", { share: pct(row.atOrAbove) })}</span> : null}
                            </span>
                        </th>
                        <td aria-hidden className={cell}>
                            <span className="block h-2.5 overflow-hidden rounded-sm bg-muted">
                                <span className="block h-full rounded-sm" style={{ width: `${(row.users / peak) * 100}%`, background: row.fill }} />
                            </span>
                        </td>
                        <td className={cn("pl-2 text-right text-foreground tabular-nums", cell)}>{f.number(row.users)}</td>
                        <td className={cn("pl-2 text-right text-muted-foreground tabular-nums", cell)}>{pct(row.share)}</td>
                        {compact ? null : <td className={cn("hidden pl-2 text-right text-muted-foreground tabular-nums sm:table-cell", cell)}>{row.atOrAbove == null ? "" : pct(row.atOrAbove)}</td>}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
