/**
 * A posted silhouette quiz run's social card, as data.
 *
 * Built by the run page's loader from the run it already reads (to hash the
 * card into `og:image`) and by the `silhouette-run` handler from an anonymous
 * read of the same run. A run the anonymous read cannot see (a private
 * profile's) draws the quiz's preset card instead of nothing, so an owner who
 * shares their own private run still unfurls as the quiz.
 */

import { formatClock } from "#/components/tools/operator-quiz/impl/quiz";
import { artLabel, modeLabel, poolLabel } from "#/components/tools/silhouette-quiz/impl/labels";
import { messages } from "#/components/tools/silhouette-quiz/SilhouetteQuiz.messages";
import { formatMessage, type MessageValues } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { SilhouetteRunView } from "#/types/generated/SilhouetteRunView";
import type { IDefaultOgData } from "./templates/Default";

/** Rounds drawn as tiles; a longer run folds the rest into `+N`. */
export const RUN_TILE_LIMIT = 40;

export interface ISilhouetteOgTile {
    id: string;
    skin: string | null;
    named: boolean;
    points: number;
    /** The tile's avatar as a data URI, filled by the handler only. */
    avatarURL?: string;
}

export interface ISilhouetteRunOgData {
    runId: string;
    playerName: string;
    avatarId: string | null;
    server: "en" | "cn";
    /** The run also drew CN-only operators, whose avatars only CN's tree has. */
    withCn: boolean;
    modeLabel: string;
    artLabel: string;
    poolLabel: string;
    score: number;
    named: number;
    rounds: number;
    clock: string;
    /** `YYYY-MM-DD` in UTC, so the page and the renderer print the same day. */
    day: string;
    tiles: ISilhouetteOgTile[];
    moreRounds: number;
    /** Set when the run is not public: the card is the quiz's own. */
    preset?: IDefaultOgData;
    /** The player's avatar as a data URI, filled by the handler only. */
    avatarURL?: string;
}

/**
 * The quiz's labels in the source English. The card is rendered by a handler
 * with no catalog for the `tools` namespace, and a run page is `noindex`, so
 * the card speaks the language the run page's own labels are authored in.
 */
const englishT = ((key: keyof typeof messages, values?: MessageValues) => formatMessage(messages[key].text, "en", values)) as unknown as TypedT<typeof messages>;

export function buildSilhouetteRunOgData(view: SilhouetteRunView): ISilhouetteRunOgData {
    const { run, user, rounds } = view;
    const tiles = rounds.slice(0, RUN_TILE_LIMIT).map((r) => ({ id: r.id, skin: r.skin, named: r.named, points: r.points }));
    return {
        runId: run.id,
        playerName: user.name.trim() || "Player",
        avatarId: user.avatarId,
        server: run.server === "cn" ? "cn" : "en",
        withCn: run.withCn === true,
        modeLabel: modeLabel(englishT, run.mode),
        artLabel: artLabel(englishT, run.art),
        poolLabel: poolLabel(englishT, run.pool),
        score: run.score,
        named: run.named,
        rounds: run.rounds,
        clock: formatClock(run.elapsedMs).replace(/^00:/, ""),
        day: run.createdAt.slice(0, 10),
        tiles,
        moreRounds: Math.max(0, rounds.length - tiles.length),
    };
}

export function silhouetteRunOgHashParts(data: ISilhouetteRunOgData): unknown[] {
    return [
        data.runId,
        data.playerName,
        data.avatarId ?? "",
        data.server,
        data.withCn,
        data.modeLabel,
        data.artLabel,
        data.poolLabel,
        data.score,
        data.named,
        data.rounds,
        data.clock,
        data.day,
        data.tiles.map((t) => `${t.id}:${t.skin ?? ""}:${t.named ? 1 : 0}:${t.points}`).join("|"),
        data.moreRounds,
        data.preset ? `${data.preset.title}|${data.preset.subtitle ?? ""}` : "",
    ];
}

export interface ITileGrid {
    cols: number;
    rows: number;
    size: number;
}

/** The largest square tile that fits `count` tiles in a `width` x `height` box with `gap` between, trying 3 to 10 columns. */
export function tileGrid(count: number, width: number, height: number, gap: number, maxSize = 112): ITileGrid {
    let best: ITileGrid = { cols: 1, rows: Math.max(1, count), size: 0 };
    for (let cols = 3; cols <= 10; cols++) {
        const rows = Math.max(1, Math.ceil(count / cols));
        const size = Math.floor(Math.min((width - (cols - 1) * gap) / cols, (height - (rows - 1) * gap) / rows, maxSize));
        if (size > best.size) best = { cols, rows, size };
    }
    return best;
}
