import { useState } from "react";
import { Kicker } from "#/components/ui/kicker";
import { RadioGroup, RadioPrimitive } from "#/components/ui/radio-group";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import type { ShareCard } from "#/types/generated/ShareCard";
import type { messages as userProfileMessages } from "../../UserProfile.messages";
import { SHARE_CARDS, shareCardImagePath } from "../share-card";
import type { messages as heroMessages } from "./Hero.messages";
import type { messages } from "./LinkPreviewPicker.messages";

interface ILinkPreviewPickerProps {
    uid: string;
    value: ShareCard;
    onChange: (card: ShareCard) => void;
    /** Cards whose tab the draft hides from visitors; picking one still saves, and the note says what a link shows. */
    hiddenCards: readonly ShareCard[];
}

/** The owner's choice of preview image for a link to their profile: one radio card per style, each with the real image. */
export function LinkPreviewPicker({ uid, value, onChange, hiddenCards }: ILinkPreviewPickerProps) {
    const t: TypedT<typeof messages & typeof heroMessages & typeof userProfileMessages> = useT("user");
    // The editor opens on a click, never in SSR, so the client's clock is the only one involved.
    const [day] = useState(() => new Date().toISOString().slice(0, 10));
    // The server refuses a card a visitor couldn't see (a hidden or empty tab); those draw a placeholder, not a broken image.
    const [broken, setBroken] = useState<readonly ShareCard[]>([]);
    const text: Record<ShareCard, { label: string; desc: string }> = {
        summary: { label: t("profile.hero.share.card.summary"), desc: t("profile.linkPreview.summary.desc") },
        roster: { label: t("profile.tab.roster"), desc: t("profile.linkPreview.roster.desc") },
        score: { label: t("profile.linkPreview.score.label"), desc: t("profile.linkPreview.score.desc") },
    };

    return (
        <div className="flex flex-col gap-3">
            <div>
                <Kicker className="mb-2.5" id="profile-link-preview-kicker">
                    {t("profile.linkPreview.kicker")}
                </Kicker>
                <p className="max-w-prose text-muted-foreground text-sm">{t("profile.linkPreview.help")}</p>
            </div>
            <RadioGroup aria-labelledby="profile-link-preview-kicker" value={value} onValueChange={(next) => onChange(next as ShareCard)} className="flex-row flex-wrap gap-3">
                {SHARE_CARDS.map((card) => (
                    <RadioPrimitive.Root
                        key={card}
                        value={card}
                        className="flex w-[calc(240px+1.5rem)] max-w-full cursor-pointer flex-col gap-2 rounded-xl border border-border/50 bg-background/60 p-3 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring data-checked:border-primary/60 data-checked:bg-primary/5"
                    >
                        {broken.includes(card) ? (
                            <span className="flex aspect-1200/630 w-60 max-w-full items-center justify-center rounded-md border border-border/60 border-dashed bg-muted/40 px-4 text-center text-muted-foreground text-xs">{t("profile.linkPreview.unavailable")}</span>
                        ) : (
                            <img src={shareCardImagePath(card, uid, day)} alt="" loading="lazy" width={240} onError={() => setBroken((prev) => (prev.includes(card) ? prev : [...prev, card]))} className="aspect-1200/630 w-60 max-w-full rounded-md bg-muted object-cover" />
                        )}
                        <span className="flex items-center gap-2">
                            <span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center rounded-full border border-input bg-background">
                                <RadioPrimitive.Indicator className="size-2 rounded-full bg-primary" />
                            </span>
                            <span className="font-medium text-sm">{text[card].label}</span>
                        </span>
                        <span className="text-muted-foreground text-xs">{text[card].desc}</span>
                    </RadioPrimitive.Root>
                ))}
            </RadioGroup>
            {(hiddenCards.includes(value) || broken.includes(value)) && <p className="text-muted-foreground text-sm">{t("profile.linkPreview.hiddenFallback")}</p>}
        </div>
    );
}
