import { X } from "lucide-react";
import type * as React from "react";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { messages } from "../../SilhouetteQuiz.messages";
import type { IRoundArt } from "../silhouette";
import { RoundThumb } from "./RoundThumb";
import { useMistakenFor } from "./useMistakenFor";

export interface IRoundTile extends IRoundArt {
    named: boolean;
    points: number;
    /** Operators wrongly named first, by id. */
    guesses: readonly string[];
}

/** A finished run's rounds as art tiles, on the results screen and a run's page. `cnIds` are CN-only operators, whose art only CN's tree has. */
export function RoundGrid({ rounds, nameOf, server, cnIds, t }: { rounds: readonly IRoundTile[]; nameOf: (id: string) => string; server: "en" | "cn"; cnIds?: ReadonlySet<string>; t: TypedT<typeof messages> }): React.ReactElement {
    const mistakenFor = useMistakenFor(nameOf);
    return (
        <ol className="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3 lg:grid-cols-5">
            {rounds.map((r) => {
                const name = nameOf(r.id);
                const outcome = r.named ? t("silhouetteQuiz.result.roundNamed", { name, points: r.points }) : t("silhouetteQuiz.result.roundMissed", { name });
                const mistaken = mistakenFor(r.guesses);
                const label = mistaken ? `${outcome}. ${mistaken}` : outcome;
                return (
                    <li key={r.id} aria-label={label} className={cn("overflow-hidden rounded-xl border bg-muted/30", !r.named && "opacity-75")}>
                        <div className="relative aspect-square bg-[radial-gradient(circle_at_50%_35%,color-mix(in_oklch,var(--primary)_14%,transparent),transparent_70%)]">
                            <RoundThumb art={r} server={cnIds?.has(r.id) ? "cn" : server} />
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2 text-sm">
                            <span className="truncate font-medium">{name}</span>
                            <span aria-hidden="true" className={cn("shrink-0 font-semibold tabular-nums", r.named ? "text-success-foreground" : "text-destructive-foreground")}>
                                {r.named ? `+${r.points}` : <X className="size-4" />}
                            </span>
                        </div>
                        {mistaken && (
                            <p aria-hidden="true" title={mistaken} className="m-0 -mt-1 line-clamp-2 px-2.5 pb-2 text-muted-foreground text-xs">
                                {mistaken}
                            </p>
                        )}
                    </li>
                );
            })}
        </ol>
    );
}
