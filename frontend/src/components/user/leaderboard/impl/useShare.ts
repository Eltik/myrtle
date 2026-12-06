import { useLocale, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { shareParts } from "./share";
import type { messages } from "./share.messages";

export function useShare(): (fraction: number) => string {
    const t: TypedT<typeof messages> = useT("user");
    const locale = useLocale();
    return (fraction) => {
        const parts = shareParts(fraction, locale);
        if (parts.kind === "under") return t("leaderboard.share.under", { share: parts.text });
        if (parts.kind === "over") return t("leaderboard.share.over", { share: parts.text });
        return parts.text;
    };
}
