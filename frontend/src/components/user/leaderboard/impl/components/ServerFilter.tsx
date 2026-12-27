import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { messages as sharedMessages } from "../../../../../lib/i18n/shared.messages";
import { SERVERS, type ServerCode } from "../constants";
import type { messages as leaderboardTableMessages } from "./LeaderboardTable.messages";
import type { messages } from "./Toolbar.messages";

/** One control height for a filter row: 44px under a coarse pointer, 36px on narrow screens, the site's 32px on desktop. */
export const CONTROL_HEIGHT = "h-9 pointer-coarse:h-11 sm:h-8";
/** A kit Select trigger sized to the row; the label inside is plain muted sans, the value foreground. */
export const FILTER = cn(CONTROL_HEIGHT, "w-full min-w-0 justify-start sm:w-auto");

export function ServerFilter({ server, onServer }: { server: ServerCode | "All"; onServer: (next: ServerCode | "All") => void }) {
    const t: TypedT<typeof messages & typeof leaderboardTableMessages & typeof sharedMessages> = useT("user");
    return (
        <Select value={server} onValueChange={(next: ServerCode | "All" | null) => next && onServer(next)}>
            <SelectTrigger className={FILTER} aria-label={t("leaderboard.toolbar.serverLabel")}>
                <span className="text-muted-foreground">{t("common.shared.gameServer")}</span>
                <SelectValue className="font-semibold">{(value: ServerCode | "All") => (value === "All" ? t("leaderboard.toolbar.all") : value)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
                <SelectItem value="All">{t("leaderboard.toolbar.allServers")}</SelectItem>
                {SERVERS.map((code) => (
                    <SelectItem key={code} value={code}>
                        {code}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
