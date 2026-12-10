import { ogHashers } from "#/lib/og/impl/hashers";
import type { ProfileLayout } from "#/types/generated/ProfileLayout";
import type { ShareCard } from "#/types/generated/ShareCard";
import type { TabId } from "./types";

export const SHARE_CARDS = ["summary", "roster", "score"] as const satisfies readonly ShareCard[];

/** The tab a card needs the visitor to see; Summary needs none. */
const CARD_TAB: Record<ShareCard, TabId | null> = { summary: null, roster: "roster", score: "score" };

/** The saved default: an absent or cleared `share_card` means Summary. */
export function savedShareCard(layout: ProfileLayout | null | undefined): ShareCard {
    return layout?.share_card ?? "summary";
}

/** Whether a link to this card still lands on it for a visitor whose visible tabs are `visibleTabs`. */
export function shareCardAvailable(card: ShareCard, visibleTabs: readonly TabId[]): boolean {
    const tab = CARD_TAB[card];
    return tab === null || visibleTabs.includes(tab);
}

/**
 * The link that picks `card`'s preview, built from the page's own origin and path so the
 * locale prefix survives. Summary has no tab of its own, so it names the style with `card`.
 */
export function shareLinkUrl(where: { origin: string; pathname: string }, card: ShareCard): string {
    const search = card === "summary" ? "card=summary" : `tab=${card}`;
    return `${where.origin}${where.pathname}?${search}`;
}

/**
 * The preview image's path, the one a crawler is sent for that style. A
 * rendered card is cached for a year under its `?v=`, so the thumbnail's
 * version joins the card design's hash (a redesign draws it fresh) with `day`
 * (`YYYY-MM-DD`: at most a day behind the player's data).
 */
export function shareCardImagePath(card: ShareCard, uid: string, day: string): string {
    const id = card === "summary" ? uid : `${uid}:${card}`;
    const design = card === "summary" ? ogHashers.user.cacheVersion(id) : ogHashers["user-tab"].cacheVersion(id);
    const path = card === "summary" ? `/api/og/user/${encodeURIComponent(uid)}` : `/api/og/user-tab/${encodeURIComponent(uid)}:${card}`;
    return `${path}?v=thumb-${design}-${day}`;
}

/** What the layout save sends for `card`: Summary is the default, so it clears the key. */
export function shareCardForSave(card: ShareCard): ShareCard | null {
    return card === "summary" ? null : card;
}
