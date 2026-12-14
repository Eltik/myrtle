import type { TypedT } from "#/lib/i18n/messages";
import type { messages } from "../SilhouetteQuiz.messages";
import { ALL_ART, ART_KINDS, type ArtKind, fixedRounds, isMode, isPool, type SilhouettePool } from "./silhouette";

type T = TypedT<typeof messages>;

export function artKindLabel(t: T, kind: ArtKind): string {
    if (kind === "e") return t("silhouetteQuiz.art.e");
    if (kind === "o") return t("silhouetteQuiz.art.o");
    return t("silhouetteQuiz.art.b");
}

/** `All art`, or the kinds joined: `Elite 2 + Outfits`. */
export function artLabel(t: T, art: string): string {
    if (art === ALL_ART) return t("silhouetteQuiz.art.all");
    return ART_KINDS.filter((k) => art.includes(k))
        .map((k) => artKindLabel(t, k))
        .join(" + ");
}

export function difficultyLabel(t: T, pool: SilhouettePool): string {
    if (pool === "easy") return t("silhouetteQuiz.difficulty.easy");
    if (pool === "medium") return t("silhouetteQuiz.difficulty.medium");
    if (pool === "hard") return t("silhouetteQuiz.difficulty.hard");
    return t("silhouetteQuiz.difficulty.all");
}

/** A run's pool: a difficulty, or the rarities of a run posted before difficulties replaced them. */
export function poolLabel(t: T, pool: string): string {
    if (isPool(pool)) return difficultyLabel(t, pool);
    return [...pool].map((r) => t("silhouetteQuiz.rarityLabel", { rarity: Number(r) })).join(" ");
}

/** A posted run's options as labels: mode, art, pool, and `With CN` for a with-CN run. */
export function runLabelParts(t: T, run: { mode: string; art: string; pool: string; withCn?: boolean }): string[] {
    const parts = [modeLabel(t, run.mode), artLabel(t, run.art), poolLabel(t, run.pool)];
    return run.withCn ? [...parts, t("silhouetteQuiz.options.withCn")] : parts;
}

/** `20 rounds` or `Endless`; a mode this build does not know reads as its raw name. */
export function modeLabel(t: T, mode: string): string {
    if (!isMode(mode)) return mode;
    const count = fixedRounds(mode);
    return count === null ? t("silhouetteQuiz.mode.endless") : t("silhouetteQuiz.mode.fixed", { count });
}
