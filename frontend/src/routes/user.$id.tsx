import type { QueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { formatBannerParam, parseBannerParam } from "#/components/gacha/history/impl/banner-filter";
import { linkSearch, operatorSearchValue } from "#/components/user/profile/impl/deep-link";
import { isTabId, type TabId } from "#/components/user/profile/impl/types";
import { UserProfile } from "#/components/user/profile/UserProfile";
import { publicPlansQueryOptions } from "#/lib/api/planner";
import { playerStandingQueryOptions, userEncounteredEnemiesQueryOptions, userInventoryQueryOptions, userQueryOptions, userRosterQueryOptions, userScoreQueryOptions, userSupportsQueryOptions } from "#/lib/api/user";
import { metaT } from "#/lib/meta";
import { ogURL, warmOg } from "#/lib/og/impl/url";
import { buildUserOgData } from "#/lib/og/impl/user";
import { buildUserTabOgData, chooseProfileCard, favouriteOperatorIds, type IUserTabDocs, isShareCard, type UserTabCard, userTabCardVisible, userTabOgId } from "#/lib/og/impl/userTab";
import { seo } from "#/lib/seo";
import type { ProfileLayout } from "#/types/generated/ProfileLayout";
import type { ShareCard } from "#/types/generated/ShareCard";

/**
 * A link may open a tab (`tab`), the Pulls tab on some banners (`banners`, pool ids
 * joined by commas: the history page's Share button builds such links), and an operator's
 * dialog on the Roster tab (`op`: an operator id, its number or its codename). All
 * optional, so a bare `/user/$id` opens as it always did. `/user/$id/roster/1034` is the
 * same link spelled as a path (`user.$id_.$tab_.$op.tsx`), and a `#hash` names a tab or a heading.
 */
export interface IUserProfileSearch {
    tab?: TabId;
    /** The share card a link asks for (`summary`, `roster`, `score`), over the tab's and the player's default. Read only by the loader. */
    card?: ShareCard;
    banners?: string;
    op?: string | number;
}

/**
 * The document a tab card is drawn from, keyed like the tab's own query so a
 * read here is the tab's first paint. On the server it is awaited, which is
 * the request a crawler makes; on the client a tab switch reruns this loader,
 * and waiting there would hold the tab bar on a fetch the tab shows a skeleton
 * for, so only what is already cached is used.
 */
async function tabDocs(queryClient: QueryClient, uid: string, tab: UserTabCard, profile: { profile_layout?: ProfileLayout | null; server: string }): Promise<IUserTabDocs> {
    const server = typeof window === "undefined";
    const read = async <T,>(options: { queryKey: readonly unknown[] }, ensure: () => Promise<T>): Promise<T | undefined> => (server ? await ensure().catch(() => undefined) : (queryClient.getQueryData(options.queryKey) as T | undefined));
    switch (tab) {
        case "roster":
            return { favourites: favouriteOperatorIds(profile.profile_layout) };
        case "stats":
            return {};
        case "score": {
            const o = userScoreQueryOptions(uid);
            const st = playerStandingQueryOptions({ uid, server: profile.server });
            const [score, standing] = await Promise.all([read(o, () => queryClient.ensureQueryData(o)), read(st, () => queryClient.ensureQueryData(st))]);
            return { score, standing: standing ?? null };
        }
        case "inventory": {
            const o = userInventoryQueryOptions(uid);
            return { inventory: await read(o, () => queryClient.ensureQueryData(o)) };
        }
        case "plans": {
            const o = publicPlansQueryOptions(uid);
            return { plans: await read(o, () => queryClient.ensureQueryData(o)) };
        }
        case "enemies": {
            const o = userEncounteredEnemiesQueryOptions(uid);
            return { enemies: await read(o, () => queryClient.ensureQueryData(o)) };
        }
    }
}

/** Whether the tab's document was read: a card hashed over a missing document would never match the one the handler draws. */
function docsRead(tab: UserTabCard, docs: IUserTabDocs): boolean {
    if (tab === "roster" || tab === "stats") return true;
    if (tab === "score") return docs.score !== undefined;
    if (tab === "inventory") return docs.inventory !== undefined;
    if (tab === "plans") return docs.plans !== undefined;
    return docs.enemies !== undefined;
}

export const Route = createFileRoute("/user/$id")({
    component: RouteComponent,
    validateSearch: (search: Record<string, unknown>): IUserProfileSearch => {
        const out: IUserProfileSearch = linkSearch(isTabId(search.tab) ? search.tab : undefined, operatorSearchValue(search.op));
        const banners = formatBannerParam(parseBannerParam(search.banners));
        if (banners) out.banners = banners;
        if (isShareCard(search.card)) out.card = search.card;
        return out;
    },
    loaderDeps: ({ search }) => ({ tab: search.tab, card: search.card }),
    loader: async ({ context, params, deps }) => {
        // Warm only what the header + default (Stats) tab need for SSR: the profile
        // record and the roster. Per-tab data (score, inventory, plans, enemies,
        // operator tables) is fetched lazily when its tab first becomes active.
        //
        // The supports are read here only for the social card: its og:image hash
        // covers every field the card draws (`buildUserOgData`), and they are one of
        // them. A failed read hashes as no supports rather than failing the page.
        const { queryClient } = context;
        const [user, supports] = await Promise.all([queryClient.ensureQueryData(userQueryOptions(params.id)), queryClient.ensureQueryData(userSupportsQueryOptions(params.id)).catch(() => null), queryClient.prefetchQuery(userRosterQueryOptions(params.id))]);
        const roster = queryClient.getQueryData(userRosterQueryOptions(params.id).queryKey) ?? null;
        const og = user ? buildUserOgData(user, supports, roster) : null;
        if (og) warmOg("user", params.id, og);
        if (!user || !og) return null;
        // The card a link unfurls as (`chooseProfileCard`), when a visitor can see
        // the tab it is drawn from; anything else keeps the profile card.
        const wanted = chooseProfileCard(deps.card, deps.tab, user.profile_layout?.share_card);
        const tab = wanted && userTabCardVisible(og, user.profile_layout, wanted) ? wanted : null;
        const docs = tab ? await tabDocs(queryClient, params.id, tab, user) : null;
        const tabOg = tab && docs && docsRead(tab, docs) ? buildUserTabOgData(og, tab, docs) : null;
        if (tab && tabOg) warmOg("user-tab", userTabOgId(params.id, tab), tabOg);
        return { user, og, tabOg };
    },
    head: ({ loaderData, match, params }) => {
        const t = metaT(match.context.i18n);
        const locale = match.context.i18n?.locale;
        if (!loaderData?.og) return seo({ title: t("user.fallbackTitle"), path: `/user/${params.id}`, locale });
        const { user: profile, og, tabOg } = loaderData;
        const name = profile.nickname ?? t("user.fallbackTitle");
        return seo({
            // Only a link that opens the tab names it; a default card leaves the title the player's.
            title: tabOg && tabOg.tab === match.search.tab ? t("user.tabTitle", { name, tab: tabOg.tab }) : name,
            // The profile's own resume wins; the fallback is one message with
            // both optional fragments selected inside it, so a translation can
            // reorder or drop the separators rather than inherit three
            // concatenated English pieces.
            description:
                profile.resume ||
                t("user.description", {
                    hasLevel: profile.level != null ? "yes" : "no",
                    hasGrade: profile.grade ? "yes" : "no",
                    level: profile.level,
                    grade: profile.grade,
                }),
            image: tabOg ? ogURL("user-tab", userTabOgId(params.id, tabOg.tab), tabOg) : ogURL("user", params.id, og),
            path: tabOg && tabOg.tab === match.search.tab ? `/user/${params.id}?tab=${tabOg.tab}` : `/user/${params.id}`,
            type: "profile",
            locale,
        });
    },
});

function RouteComponent() {
    // Keyed by uid: going from one profile to another remounts the page, so a
    // tab picked, a layout or showcase being edited, or a background draft on
    // the first never carries over to the second.
    const { id } = Route.useParams();
    return <UserProfile key={id} />;
}
