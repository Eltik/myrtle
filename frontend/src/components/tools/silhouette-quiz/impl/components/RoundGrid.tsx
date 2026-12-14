import type * as React from "react";
import { Tooltip, TooltipPopup, TooltipProvider, TooltipTrigger } from "#/components/ui/tooltip";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { messages } from "../../SilhouetteQuiz.messages";
import { type IRoundArt, type RoundTier, roundTier } from "../silhouette";
import { RoundThumb } from "./RoundThumb";
import { useMistakenFor } from "./useMistakenFor";

export interface IRoundTile extends IRoundArt {
    named: boolean;
    points: number;
    /** Operators wrongly named first, by id. */
    guesses: readonly string[];
}

const TIER_CELL: Record<RoundTier, string> = {
    clean: "bg-success hover:bg-success/85",
    partial: "bg-warning hover:bg-warning/85",
    missed: "bg-foreground/75 hover:bg-foreground/65",
};

const TIER_TEXT: Record<RoundTier, string> = {
    clean: "text-success-foreground",
    partial: "text-warning-foreground",
    missed: "text-destructive-foreground",
};

/** A finished run's rounds as one coloured cell each; hovering, focusing or tapping a cell shows its operator, art and points. `cnIds` are CN-only operators, whose art only CN's tree has. */
export function RoundGrid({ rounds, nameOf, server, cnIds, t }: { rounds: readonly IRoundTile[]; nameOf: (id: string) => string; server: "en" | "cn"; cnIds?: ReadonlySet<string>; t: TypedT<typeof messages> }): React.ReactElement {
    const mistakenFor = useMistakenFor(nameOf);
    return (
        <TooltipProvider delay={0} closeDelay={0}>
            <ol className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {rounds.map((r) => {
                    const name = nameOf(r.id);
                    const tier = roundTier(r.named, r.points);
                    const outcome = r.named ? t("silhouetteQuiz.result.roundNamed", { name, points: r.points }) : t("silhouetteQuiz.result.roundMissed", { name });
                    const mistaken = mistakenFor(r.guesses);
                    return (
                        <li key={r.id}>
                            <Tooltip>
                                <TooltipTrigger
                                    aria-label={mistaken ? `${outcome}. ${mistaken}` : outcome}
                                    className={cn("block size-8 rounded-md shadow-[inset_0_-2px_0_--theme(--color-black/18%)] transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 sm:size-9", TIER_CELL[tier])}
                                />
                                <TooltipPopup className="w-44">
                                    <div aria-hidden="true" className="flex flex-col gap-1 py-1">
                                        <div className="relative aspect-square overflow-hidden rounded bg-[radial-gradient(circle_at_50%_35%,color-mix(in_oklch,var(--primary)_14%,transparent),transparent_70%)]">
                                            <RoundThumb art={r} server={cnIds?.has(r.id) ? "cn" : server} />
                                        </div>
                                        <div className="flex items-baseline justify-between gap-2">
                                            <span className="truncate font-medium text-sm">{name}</span>
                                            <span className={cn("shrink-0 font-semibold tabular-nums", TIER_TEXT[tier])}>{r.named ? t("silhouetteQuiz.reveal.named", { points: r.points }) : t("silhouetteQuiz.reveal.missed")}</span>
                                        </div>
                                        {mistaken && <p className="m-0 text-muted-foreground">{mistaken}</p>}
                                    </div>
                                </TooltipPopup>
                            </Tooltip>
                        </li>
                    );
                })}
            </ol>
        </TooltipProvider>
    );
}
