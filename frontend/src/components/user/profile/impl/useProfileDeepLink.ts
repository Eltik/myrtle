import { useCallback, useEffect, useRef, useState } from "react";
import { PROFILE_SECTIONS, type ProfileSectionId, resolveProfileHash } from "./deep-link";
import { followDeepLink, type IScrollTarget, isRestoredDocumentEntry, isRevisitedEntry, markEntryVisited } from "./deep-link-scroll";
import type { TabId } from "./types";

interface IProfileDeepLinkArgs {
    /** The address's `?tab=`, as the route validated it. */
    tab: TabId | undefined;
    /** The tab on screen, which is not `tab` when the owner hides that one from this reader. */
    activeTab: TabId | null;
    /** The `?op=` the page arrived with. Opening a card later writes `op` too and is not a link. */
    linkedOp: string | null;
    /** The owned operator `op` names: `undefined` while the roster loads, `null` when it names none. */
    operatorId: string | null | undefined;
    /** Opens the tab a `#hash` names, keeping the hash when it is a section of that tab. */
    onHashTab: (tab: TabId, section: ProfileSectionId | null) => void;
}

interface ILink {
    tab: TabId | null;
    section: ProfileSectionId | null;
    /** A `#hash` named the tab, so the address still has to be rewritten to `?tab=`. */
    fromHash: boolean;
    /** Scroll to it. False for a bare profile, and for reload, back and forward, whose scroll the router restores. */
    follow: boolean;
}

// Only the document's first profile can be the browser re-showing a page, so it is asked once.
let documentEntryChecked = false;

function readLink(tab: TabId | undefined, op: string | null): ILink {
    const hash = resolveProfileHash(window.location.hash);
    const linkTab = tab ?? hash?.tab ?? null;
    const section = hash?.section && PROFILE_SECTIONS[hash.section] === linkTab ? hash.section : null;
    const restored = (!documentEntryChecked && isRestoredDocumentEntry()) || isRevisitedEntry();
    documentEntryChecked = true;
    return { tab: linkTab, section, fromHash: !tab && hash !== null, follow: (linkTab !== null || op !== null) && !restored };
}

/**
 * A link into the profile: scrolls to the tab bar, then on to the section or roster card
 * the link names once it is on the page. `operatorOpen` turns true when the scroll has
 * arrived, so an operator's dialog opens over its card and not over the page header.
 */
export function useProfileDeepLink({ tab, activeTab, linkedOp, operatorId, onHashTab }: IProfileDeepLinkArgs) {
    const [operatorOpen, setOperatorOpen] = useState(false);
    const dismissOperator = useCallback(() => setOperatorOpen(false), []);

    const latest = useRef({ tab, activeTab, operatorId, onHashTab });
    latest.current = { tab, activeTab, operatorId, onHashTab };
    // Read once and kept: StrictMode runs the effect twice, and the second run must see the same link.
    const link = useRef<ILink | null>(null);

    useEffect(() => {
        link.current ??= readLink(latest.current.tab, linkedOp);
        const { tab: linkTab, section, fromHash, follow } = link.current;
        if (fromHash && linkTab) latest.current.onHashTab(linkTab, section);
        if (!follow) {
            setOperatorOpen(true);
            return;
        }

        const find = (): IScrollTarget | false | null => {
            const tabs = document.querySelector<HTMLElement>("[data-profile-tabs]");
            if (!tabs) return null;
            // A hash's tab is on its way into the address; until it is there the old tab is still on screen.
            if (linkTab && latest.current.tab !== linkTab) return { el: tabs, final: false };
            // The owner hides this tab from the reader: the page opens as a bare profile would.
            if (linkTab && latest.current.activeTab !== linkTab) return false;
            if (section) {
                const el = document.querySelector<HTMLElement>(`[data-profile-section="${section}"]`);
                return el ? { el, final: true } : { el: tabs, final: false };
            }
            if (linkedOp === null) return { el: tabs, final: true };
            const id = latest.current.operatorId;
            if (id === undefined) return { el: tabs, final: false };
            if (id === null) return { el: tabs, final: true };
            const card = document.querySelector<HTMLElement>(`[data-roster-operator="${CSS.escape(id)}"]`);
            if (card) return { el: card, final: true };
            // No card to go to (the reader's filters hide it, or it sorts too deep to page in): the dialog still opens, over the tab.
            return { el: tabs, final: document.querySelector('[data-roster-linked="absent"]') !== null };
        };
        return followDeepLink(find, () => setOperatorOpen(true));
    }, [linkedOp]);

    // After the read above, and on every render: picking a tab replaces the history entry, and coming Back lands on that one.
    useEffect(() => {
        markEntryVisited();
    });

    return { operatorOpen, dismissOperator };
}
