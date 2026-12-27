import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type React from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageHeader } from "#/components/ui/page-header";
import { Tabs, TabsList, TabsPanel, TabsTab } from "#/components/ui/tabs";
import { storyIndexQueryOptions } from "#/lib/api/story";
import { useFormatters, useGamedataServer, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { emptyProgress, loadProgress, onProgressStorage, onProgressWritten, type StoryProgress } from "#/lib/story/progress";
import { useStoryGameRead, useStoryProgressSync } from "#/lib/story/sync";
import { cn } from "#/lib/utils";
import type { messages as spriteMessages } from "../sprites/CharactersTab.messages";
import { Browse } from "./impl/Browse";
import { CommunityTab } from "./impl/CommunityTab";
import type { messages as communityMessages } from "./impl/CommunityTab.messages";
import { ContinueCard } from "./impl/ContinueCard";
import type { LibIndex } from "./impl/derive";
import { pickHero } from "./impl/derive";
import { SHELF_HEAD } from "./impl/GroupCard";
import { IllustrationsTab } from "./impl/IllustrationsTab";
import { NowPlayingBar } from "./impl/NowPlayingBar";
import { ProgressTab } from "./impl/ProgressTab";
import { useLibraryPlayerLifetime } from "./impl/player";
import { ReadingOrderTab } from "./impl/ReadingOrderTab";
import type { messages as readingOrderTabMessages } from "./impl/ReadingOrderTab.messages";
import { isLibraryTab, type LibraryTab } from "./StoryLibrary.constants";
import type { messages } from "./StoryLibrary.messages";

// The Characters tab is its own chunk: Browse's bundle and first load do not
// carry the gallery, and nothing of it is fetched until the tab is opened.
const CharactersTab = lazy(() => import("../sprites/CharactersTab"));

/**
 * The library at `/stories`: a page head, a compact continue row, one mode row,
 * and then a single continuous browse surface cut into the game's own storyline
 * sections. Reading Order, Illustrations, Progress, Community and Characters are
 * the other modes; operator records are the browse surface's own last section.
 *
 * Progress lives in localStorage, which the server does not have. The first
 * render on BOTH sides uses an empty progress and an effect swaps in the real
 * one, so there is nothing for hydration to disagree about.
 */
export function StoryLibrary(): React.ReactElement {
    const t: TypedT<typeof messages & typeof communityMessages & typeof spriteMessages & typeof readingOrderTabMessages> = useT("story");
    const f = useFormatters();
    const { data } = useSuspenseQuery(storyIndexQueryOptions(useGamedataServer()));
    const index = data as unknown as LibIndex;

    // The document is read once on mount and then FOLLOWED, because the library
    // also writes it: every tick in the sheet, in a reading
    // order row and in an operator's records writes through `saveProgress`, and
    // a fraction that only refreshed on a tab change would leave a reader
    // clicking a tick that does not move. The same subscription carries the
    // account sync's own merges, which land here from outside React entirely.
    const [progress, setProgress] = useState<StoryProgress>(emptyProgress);
    useEffect(() => {
        setProgress(loadProgress());
        // This tab's writes and another tab's writes are two seams; the
        // library follows both so a story finished in a reader tab turns
        // read here without a reload.
        const offWrite = onProgressWritten(setProgress);
        const offStorage = onProgressStorage(setProgress);
        return () => {
            offWrite();
            offStorage();
        };
    }, []);

    // Mounting the library is a sync trigger: it pulls the account's document,
    // merges, and writes back whichever side is behind. The tab that REPORTS
    // the sync mounts the same singleton, so this costs nothing twice.
    useStoryProgressSync();
    // The game's own read verdict is read HERE and passed down beside the
    // document: it is one set per pull, and a subscription per card would
    // resubscribe 451 of them for a value that changes once a session.
    const gameRead = useStoryGameRead();
    // The library's music channel is the PAGE's, not the chapter sheet's: a
    // theme started from a ticket keeps playing while the reader browses on and
    // while a sheet opens and closes over it. It dies with this component,
    // which is what leaving `/stories` is, and opening a story is leaving
    // `/stories`: the reader route has music of its own and the two must never
    // sound at once.
    useLibraryPlayerLifetime();

    // The tab is the URL's `?tab=`, so a link can open one; `?sprite=` is read
    // by the Characters tab itself and never here, so opening a sheet does not
    // re-render the library.
    const tab: LibraryTab = useSearch({ from: "/stories", select: (search) => search.tab ?? "browse" });
    const navigate = useNavigate({ from: "/stories" });
    const setTab = useCallback(
        (next: string) => {
            const value: LibraryTab = isLibraryTab(next) ? next : "browse";
            void navigate({ search: (prev) => ({ ...prev, tab: value === "browse" ? undefined : value, sprite: value === "characters" ? prev.sprite : undefined, chapter: value === "browse" ? prev.chapter : undefined }), replace: true, resetScroll: false });
        },
        [navigate],
    );
    // Mounted on first open and KEPT, so switching to Browse and back keeps the
    // search text, the filters, the page count and the scroll of the grid.
    const [charactersSeen, setCharactersSeen] = useState(tab === "characters");
    if (tab === "characters" && !charactersSeen) setCharactersSeen(true);
    // `?chapter=` opens that chapter's sheet on Browse, and the sheet writes its
    // chapter back as it opens, steps and closes, so the address bar is always
    // the link to what is on screen. `replace`, so a sheet is never a history entry.
    const chapter = useSearch({ from: "/stories", select: (search) => search.chapter });
    const chapterRef = useRef(chapter);
    chapterRef.current = chapter;
    const sheetRef = useRef<string | null>(null);
    const [openGroup, setOpenGroup] = useState<string | null>(() => (tab === "browse" ? (chapter ?? null) : null));
    const onSheetChange = useCallback(
        (groupId: string | null) => {
            // Browse mounts reporting "no sheet"; that is not a close, and writing it
            // would erase a `?chapter=` the effect below is about to open.
            const wasOpen = sheetRef.current !== null;
            sheetRef.current = groupId;
            if (groupId === null && !wasOpen) return;
            if ((groupId ?? undefined) === chapterRef.current) return;
            void navigate({ search: (prev) => ({ ...prev, chapter: groupId ?? undefined }), replace: true, resetScroll: false });
        },
        [navigate],
    );
    const viewChapter = useCallback(
        (groupId: string) => {
            setTab("browse");
            setOpenGroup(groupId);
        },
        [setTab],
    );
    const onOpenHandled = useCallback(() => setOpenGroup(null), []);
    // A `?chapter=` the sheet did not write (a link followed while already on
    // the page, or one carried over from another tab) opens that chapter.
    useEffect(() => {
        if (tab !== "browse") sheetRef.current = null;
        else if (chapter && chapter !== sheetRef.current) setOpenGroup(chapter);
    }, [tab, chapter]);

    const storyGroups = useMemo(() => index.groups.filter((g) => g.category !== "record"), [index]);
    const hero = useMemo(() => pickHero(index, progress), [index, progress]);
    const totals = useMemo(() => {
        if (index.totals) return index.totals.stories;
        return index.groups.reduce((n, g) => n + g.stories.length, 0);
    }, [index]);

    return (
        <div className="page-shell [--page-max:1400px]">
            <PageHeader
                className={cn("mb-4 border-primary/70 border-b-2 pb-3", SHELF_HEAD)}
                breadcrumbLabel={t("library.breadcrumb")}
                breadcrumb={[t("library.breadcrumb.archive"), t("library.title")]}
                title={t("library.title")}
                description={t("library.counts", { groups: storyGroups.length, records: index.records.length, stories: f.number(totals) })}
            />

            {hero ? <ContinueCard pick={hero} progress={progress} gameRead={gameRead} onViewChapter={viewChapter} /> : null}

            <Tabs value={tab} onValueChange={(value) => setTab(String(value))}>
                <TabsList className="shrink-0">
                    <TabsTab value="browse" className="shrink-0 max-sm:min-h-11">
                        {t("library.tab.browse")}
                    </TabsTab>
                    <TabsTab value="reading" className="shrink-0 max-sm:min-h-11">
                        {t("reading.mode.aria")}
                    </TabsTab>
                    <TabsTab value="illustrations" className="shrink-0 max-sm:min-h-11">
                        {t("library.tab.illustrations")}
                    </TabsTab>
                    <TabsTab value="progress" className="shrink-0 max-sm:min-h-11">
                        {t("library.tab.progress")}
                    </TabsTab>
                    <TabsTab value="community" className="shrink-0 max-sm:min-h-11">
                        {t("community.tab")}
                    </TabsTab>
                    <TabsTab value="characters" className="shrink-0 max-sm:min-h-11">
                        {t("sprites.tab")}
                    </TabsTab>
                </TabsList>
                <TabsPanel value="browse" className="pt-4">
                    <Browse index={index} progress={progress} gameRead={gameRead} openGroup={openGroup} onOpenHandled={onOpenHandled} onSheetChange={onSheetChange} />
                </TabsPanel>
                <TabsPanel value="reading">
                    <ReadingOrderTab groups={storyGroups} progress={progress} gameRead={gameRead} />
                </TabsPanel>
                <TabsPanel value="illustrations" className="pt-4">
                    <IllustrationsTab groups={storyGroups} records={index.records} />
                </TabsPanel>
                <TabsPanel value="progress">
                    <ProgressTab index={index} progress={progress} gameRead={gameRead} onProgressChanged={setProgress} />
                </TabsPanel>
                {/* A ranked row here opens the chapter sheet through the SAME seam the
                    continue card uses, which switches to Browse and hands the group id
                    over rather than teaching a second surface to mount the sheet. */}
                <TabsPanel value="community">
                    <CommunityTab index={index} onViewChapter={viewChapter} />
                </TabsPanel>
                <TabsPanel value="characters" keepMounted={charactersSeen}>
                    {charactersSeen ? (
                        <Suspense fallback={null}>
                            <CharactersTab />
                        </Suspense>
                    ) : null}
                </TabsPanel>
            </Tabs>

            <NowPlayingBar />
        </div>
    );
}
