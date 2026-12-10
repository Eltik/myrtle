import * as React from "react";
import { useLocale, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages } from "../../SilhouetteQuiz.messages";

/** `Mistaken for Texas and Lappland` from a round's wrong guesses (operator ids); null when there were none. */
export function useMistakenFor(nameOf: (id: string) => string): (guesses: readonly string[] | undefined) => string | null {
    const t: TypedT<typeof messages> = useT("tools");
    const locale = useLocale();
    const list = React.useMemo(() => new Intl.ListFormat(locale, { style: "long", type: "conjunction" }), [locale]);
    return React.useCallback((guesses) => (guesses?.length ? t("silhouetteQuiz.result.mistakenFor", { names: list.format(guesses.map(nameOf)) }) : null), [t, list, nameOf]);
}
