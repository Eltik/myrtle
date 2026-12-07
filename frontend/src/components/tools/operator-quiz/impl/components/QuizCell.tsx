import * as React from "react";
import type { IChibiCharacter } from "#/lib/api/chibis";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn, getPortraitById } from "#/lib/utils";
import type { messages } from "../../OperatorQuiz.messages";
import styles from "../../OperatorQuiz.module.css";
import type { ArtServer } from "../chibi-thumbs";
import type { IQuizOperator } from "../quiz";
import { useChibiSprite } from "../useChibiSprite";

export type CellState = "hidden" | "shadow" | "named" | "missed";

interface ISpriteProps {
    op: IQuizOperator;
    chibi: IChibiCharacter | null | undefined;
    server: ArtServer;
    gamedataServer: string;
    silhouette?: boolean;
    className?: string;
}

/**
 * The operator's chibi, its portrait when no chibi could be drawn, a pulse while loading. A portrait
 * is a square photo, so as a silhouette it would be a grey block: the blank stands in for it.
 */
export function QuizSprite({ op, chibi, server, gamedataServer, silhouette = false, className }: ISpriteProps): React.ReactElement {
    const ref = React.useRef<HTMLSpanElement>(null);
    const url = useChibiSprite(chibi, server, true, ref);
    const silhouetteClass = silhouette && "brightness-0 opacity-45 dark:opacity-60 dark:invert-[.35]";
    return (
        <span ref={ref} className={cn("flex size-full items-center justify-center", className)}>
            {url === undefined ? (
                <span className="size-1/2 animate-pulse rounded-full bg-muted-foreground/15" />
            ) : url === null && silhouette ? (
                <Blank />
            ) : url === null ? (
                <img src={getPortraitById(op.id, gamedataServer === "en" ? undefined : gamedataServer)} alt="" loading="lazy" decoding="async" draggable={false} className={cn("size-[78%] rounded-md object-cover", silhouetteClass)} />
            ) : (
                <img src={url} alt="" decoding="async" draggable={false} className={cn("size-full object-contain", silhouetteClass)} />
            )}
        </span>
    );
}

function Blank(): React.ReactElement {
    return (
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 text-muted-foreground/30" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round">
            <path d="M12 3.5 18 12l-6 8.5L6 12z" />
            <path d="M12 8.5 14.4 12 12 15.5 9.6 12z" fill="currentColor" stroke="none" />
        </svg>
    );
}

interface ICellProps {
    op: IQuizOperator;
    state: CellState;
    chibi: IChibiCharacter | null | undefined;
    server: ArtServer;
    gamedataServer: string;
    fresh: boolean;
    tone: string;
}

export const QuizCell = React.memo(function QuizCell({ op, state, chibi, server, gamedataServer, fresh, tone }: ICellProps): React.ReactElement {
    const t: TypedT<typeof messages> = useT("tools");
    const shown = state === "named" || state === "missed";
    const label = state === "named" ? op.name : state === "missed" ? t("operatorQuiz.cell.missed", { name: op.name }) : t("operatorQuiz.cell.unnamed");
    return (
        <li
            aria-label={label}
            title={shown ? op.name : undefined}
            style={{ "--quiz-tone": tone } as React.CSSProperties}
            className={cn(
                "relative flex aspect-square min-w-0 basis-[calc((100%-5*0.375rem)/6)] items-center justify-center rounded-lg border p-0.5 sm:size-14 sm:basis-auto min-[420px]:basis-[calc((100%-6*0.375rem)/7)]",
                state === "named" && "border-(--quiz-tone)/60 bg-(--quiz-tone)/14",
                state === "missed" && "border-border border-dashed bg-transparent",
                !shown && "border-border/60 bg-muted/35",
                fresh && styles.fresh,
            )}
        >
            {state === "hidden" ? <Blank /> : <QuizSprite op={op} chibi={chibi} server={server} gamedataServer={gamedataServer} silhouette={state === "shadow"} className={cn(state === "missed" && "opacity-55 grayscale")} />}
        </li>
    );
});
