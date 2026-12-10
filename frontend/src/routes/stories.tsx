import { createFileRoute } from "@tanstack/react-router";
import { StoryLibrary } from "#/components/story/library/StoryLibrary";
import { isChapterId, isLibraryTab, type LibraryTab } from "#/components/story/library/StoryLibrary.constants";
import { RouteError } from "#/components/ui/route-error";
import { storyIndexQueryOptions, storySpriteQueryOptions } from "#/lib/api/story";
import { metaT } from "#/lib/meta";
import { defaultOgURL, localizedOgURL, warmOg } from "#/lib/og";
import { buildStoryChapterOgData, storyChapterOgId } from "#/lib/og/impl/storyChapter";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/stories")({
    component: RouteComponent,
    errorComponent: RouteError,
    // `?tab=` picks a library tab (absent is Browse), `?sprite=<base>` opens
    // one character's sheet over the Characters tab, and `?chapter=<group>`
    // opens that chapter's sheet over Browse (the sheet's Copy link writes it).
    // All are read as MISSING rather than falsy, and an unknown tab is dropped.
    validateSearch: (search: Record<string, unknown>): { tab?: LibraryTab; sprite?: string; chapter?: string } => {
        const out: { tab?: LibraryTab; sprite?: string; chapter?: string } = {};
        if (isLibraryTab(search.tab) && search.tab !== "browse") out.tab = search.tab;
        if (typeof search.sprite === "string" && search.sprite.trim() !== "") out.sprite = search.sprite.trim();
        if (isChapterId(search.chapter)) out.chapter = search.chapter;
        return out;
    },
    loaderDeps: ({ search }) => ({ sprite: search.sprite, chapter: search.chapter }),
    loader: async ({ context, deps }) => {
        const server = context.i18n.gamedataServer;
        // The one sheet a sprite link opens is prefetched beside the index; a
        // backend that predates the route answers null and the sheet says so.
        const [index] = await Promise.all([context.queryClient.ensureQueryData(storyIndexQueryOptions(server)), deps.sprite ? context.queryClient.ensureQueryData(storySpriteQueryOptions(deps.sprite, server)).catch(() => null) : null]);
        // A chapter link's card is built from the index the page already holds,
        // the same call the OG handler makes; an unknown group keeps the shelf card.
        const chapter = deps.chapter ? buildStoryChapterOgData(index, deps.chapter, { server, source: context.i18n }) : null;
        if (chapter && deps.chapter) warmOg("story-chapter", storyChapterOgId(deps.chapter, server), chapter, context.i18n?.locale);
        return { chapter: chapter && deps.chapter ? { og: chapter, id: storyChapterOgId(deps.chapter, server) } : null };
    },
    head: ({ match, loaderData }) => {
        const t = metaT(match.context.i18n);
        const chapter = loaderData?.chapter;
        const { meta, links } = seo({
            title: chapter ? t("story.title", { name: chapter.og.name }) : t("stories.title"),
            description: chapter ? t("story.description", { name: chapter.og.name }) : t("stories.description"),
            path: chapter ? `/stories?chapter=${encodeURIComponent(chapter.og.groupId)}` : "/stories",
            image: chapter ? localizedOgURL("story-chapter", chapter.id, chapter.og, match.context.i18n?.locale) : defaultOgURL("stories", match.context.i18n),
            type: chapter ? "article" : undefined,
            locale: match.context.i18n?.locale,
        });
        return {
            meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, ...meta],
            links,
        };
    },
});

function RouteComponent() {
    return <StoryLibrary />;
}
