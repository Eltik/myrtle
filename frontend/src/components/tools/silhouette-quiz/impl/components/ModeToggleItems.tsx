import type * as React from "react";
import { ToggleGroupItem } from "#/components/ui/toggle-group";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages } from "../../SilhouetteQuiz.messages";
import { modeLabel } from "../labels";
import { fixedRounds, MODES } from "../silhouette";

/** One item per mode for a Rounds toggle: the bare count, named in full for screen readers, then Endless. */
export function ModeToggleItems({ t }: { t: TypedT<typeof messages> }): React.ReactElement {
    return (
        <>
            {MODES.map((mode) => (
                <ToggleGroupItem key={mode} value={mode} aria-label={modeLabel(t, mode)} className="tabular-nums">
                    {fixedRounds(mode) ?? t("silhouetteQuiz.mode.endless")}
                </ToggleGroupItem>
            ))}
        </>
    );
}
