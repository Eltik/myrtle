import * as React from "react";
import type { IChibiCharacter } from "#/lib/api/chibis";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages } from "../../OperatorQuiz.messages";
import type { ArtServer } from "../chibi-thumbs";
import type { IQuizGroup } from "../quiz";
import { type CellState, QuizCell } from "./QuizCell";

interface IQuizBoardProps {
    groups: IQuizGroup[];
    guessed: ReadonlySet<string>;
    fresh: ReadonlySet<string>;
    revealMissed: boolean;
    shadows: boolean;
    chibis: Map<string, IChibiCharacter> | undefined;
    server: ArtServer;
    gamedataServer: string;
    labelOf: (group: IQuizGroup) => string;
    toneOf: (group: IQuizGroup) => string;
}

export const QuizBoard = React.memo(function QuizBoard({ groups, guessed, fresh, revealMissed, shadows, chibis, server, gamedataServer, labelOf, toneOf }: IQuizBoardProps): React.ReactElement {
    const t: TypedT<typeof messages> = useT("tools");
    return (
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:gap-4">
            {groups.map((group, i) => {
                const named = group.operators.reduce((n, op) => n + (guessed.has(op.id) ? 1 : 0), 0);
                const total = group.operators.length;
                const tone = toneOf(group);
                const headingId = `quiz-group-${i}`;
                return (
                    <section key={group.key} aria-labelledby={headingId} className="min-w-0 max-w-full rounded-xl border border-border/70 bg-card/60 p-2.5 sm:flex-[1_1_auto] sm:rounded-2xl sm:p-4" style={{ "--quiz-tone": tone } as React.CSSProperties}>
                        <header className="mb-2.5 flex items-center gap-2 sm:mb-3 sm:gap-3">
                            <span aria-hidden="true" className="h-5 w-1.5 shrink-0 rounded-full bg-(--quiz-tone)" />
                            <h2 id={headingId} className="m-0 font-semibold text-base">
                                {labelOf(group)}
                            </h2>
                            <span className="font-mono text-muted-foreground text-sm tabular-nums">{t("operatorQuiz.section.count", { named, total })}</span>
                            <span aria-hidden="true" className="ml-auto h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted sm:w-40">
                                <span className="block h-full rounded-full bg-(--quiz-tone) transition-[width] duration-500" style={{ width: `${total ? (named / total) * 100 : 0}%` }} />
                            </span>
                        </header>
                        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                            {group.operators.map((op) => {
                                const state: CellState = guessed.has(op.id) ? "named" : revealMissed ? "missed" : shadows ? "shadow" : "hidden";
                                const chibi = chibis === undefined ? undefined : (chibis.get(op.id) ?? null);
                                return <QuizCell key={op.id} op={op} state={state} chibi={chibi} server={server} gamedataServer={gamedataServer} fresh={fresh.has(op.id)} tone={tone} />;
                            })}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
});
