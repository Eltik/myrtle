import type { TierListPermissionLevel } from "#/lib/api/admin/types";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as sharedMessages } from "../../../../lib/i18n/shared.messages";
import type { messages as homeMessages } from "../Home/Home.messages";
import type { messages as usersMessages } from "../Users/Users.messages";
import type { messages } from "./TierLists.messages";

export type TierListsT = TypedT<typeof messages & typeof usersMessages & typeof homeMessages & typeof sharedMessages>;

/**
 * The display name of a grant level. A hook rather than a `(t, level)` helper
 * so its `t()` calls sit next to a `useT` binding, which is what the i18n
 * extractor counts as usage.
 */
export function useLevelLabel(): (level: TierListPermissionLevel) => string {
    const t: TierListsT = useT("admin");
    return (level) => {
        switch (level) {
            case "view":
                return t("tierLists.level.view");
            case "edit":
                return t("users.level.edit");
            case "publish":
                return t("users.level.publish");
            case "admin":
                return t("users.level.admin");
        }
    };
}
