import { Badge } from "#/components/ui/badge";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { EntryStatus } from "./model";
import type { messages } from "./Translations.messages";

/** Done (success) / Out of date (warning) / Missing (outline); for English, Corrected / Outdated / As in code. */
export function StatusBadge({ status, size, source = false }: { status: EntryStatus; size?: "sm"; source?: boolean }): React.ReactElement {
    const t: TypedT<typeof messages> = useT("admin");
    switch (status) {
        case "translated":
            return (
                <Badge variant="success" size={size}>
                    {source ? t("translations.status.source.translated") : t("translations.status.translated")}
                </Badge>
            );
        case "stale":
            return (
                <Badge variant="warning" size={size}>
                    {source ? t("translations.status.source.stale") : t("translations.status.stale")}
                </Badge>
            );
        case "untranslated":
            return (
                <Badge variant="outline" size={size}>
                    {source ? t("translations.status.source.untranslated") : t("translations.status.untranslated")}
                </Badge>
            );
    }
}
