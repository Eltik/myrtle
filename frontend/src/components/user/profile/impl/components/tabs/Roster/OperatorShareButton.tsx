import { Check, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "#/components/ui/button";
import { toastManager } from "#/components/ui/toast";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { messages as sharedMessages } from "../../../../../../../lib/i18n/shared.messages";
import type { messages as heroMessages } from "../../Hero.messages";
import type { messages } from "./OperatorDialog.messages";

const COPIED_MS = 2000;

/** Copies the absolute link to an operator's dialog. `path` is read on click, so a card never builds a link nobody asked for. */
export function OperatorShareButton({ name, path, className }: { name: string; path: () => string; className?: string }) {
    const t: TypedT<typeof messages & typeof heroMessages & typeof sharedMessages> = useT("user");
    const [copied, setCopied] = useState(false);

    const reset = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(reset.current), []);

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(`${window.location.origin}${path()}`);
            setCopied(true);
            window.clearTimeout(reset.current);
            reset.current = window.setTimeout(() => setCopied(false), COPIED_MS);
            toastManager.add({ id: `roster-share-${Date.now()}`, title: t("common.shared.linkCopied"), description: t("profile.roster.dialog.share.copied.desc", { name }), type: "success" });
        } catch {
            toastManager.add({ id: `roster-share-error-${Date.now()}`, title: t("common.shared.couldntCopyTheLink"), type: "error" });
        }
    };

    return (
        <Tooltip>
            <TooltipTrigger
                render={(triggerProps) => (
                    <Button {...triggerProps} variant="ghost" size="icon" onClick={copy} aria-label={t("profile.roster.dialog.share")} className={className}>
                        {copied ? <Check /> : <Share2 />}
                    </Button>
                )}
            />
            <TooltipPopup>{t("profile.roster.dialog.share")}</TooltipPopup>
        </Tooltip>
    );
}
