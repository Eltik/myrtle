import { Link } from "@tanstack/react-router";
import { Check, Link2 } from "lucide-react";
import * as React from "react";
import { Button } from "#/components/ui/button";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as sharedMessages } from "../../../../../lib/i18n/shared.messages";
import type { messages as shareLinkMessages } from "../../../shared/ShareLink.messages";
import type { messages } from "../../SilhouetteQuiz.messages";
import { runPath } from "../silhouette";

/** "View run" and "Copy link" for a posted run. */
export function RunLinkActions({ runId, view = true }: { runId: string; view?: boolean }): React.ReactElement {
    const t: TypedT<typeof messages & typeof shareLinkMessages & typeof sharedMessages> = useT("tools");
    const [copied, setCopied] = React.useState(false);
    React.useEffect(() => {
        if (!copied) return;
        const id = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(id);
    }, [copied]);
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(new URL(runPath(runId), window.location.origin).href);
            setCopied(true);
        } catch {
            setCopied(false);
        }
    };
    return (
        <span className="flex flex-wrap gap-2">
            {view && (
                <Button size="sm" variant="outline" render={<Link to="/tools/silhouette-quiz/run/$id" params={{ id: runId }} />}>
                    {t("silhouetteQuiz.run.view")}
                </Button>
            )}
            <Button size="sm" variant="ghost" onClick={copy}>
                {copied ? <Check /> : <Link2 />}
                {copied ? t("common.shared.linkCopied") : t("common.shared.copyLink")}
            </Button>
        </span>
    );
}
