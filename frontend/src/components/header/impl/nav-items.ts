import type { TypedT } from "#/lib/i18n/messages";
import type { messages as sharedMessages } from "#/lib/i18n/shared.messages";
import { type ToolCategory, toolsInCategory } from "#/lib/registry/tools";
import type { messages as toolMessages } from "#/lib/registry/tools.messages";
import type { messages } from "../Header.messages";
import type { INavItem, INavSection } from "./MainNav";

export type NavT = TypedT<typeof messages & typeof toolMessages & typeof sharedMessages>;

/** The header's top-level entries and their dropdowns, shared by the desktop bar and the drawer. */
export function buildNavItems(t: NavT, user: { uid: string } | null): INavItem[] {
    const registryItems = (category: ToolCategory): INavItem[] => toolsInCategory(category).map((tool) => ({ href: tool.href, label: t(tool.labelKey), desc: t(tool.descKey), icon: tool.icon }));

    // Seven entries read as one undifferentiated list, so the menu groups
    // them by what a visitor came to do: look up combat data, read the
    // lore, or browse media and notices.
    const collectionSections: INavSection[] = [
        {
            title: t("header.collection.section.data"),
            items: [
                { href: "/operators", label: t("header.collection.operators.label"), desc: t("header.collection.operators.desc"), icon: "shield" },
                { href: "/enemies", label: t("header.collection.enemies.label"), desc: t("header.collection.enemies.desc"), icon: "crosshair" },
                { href: "/stages", label: t("header.collection.stages.label"), desc: t("header.collection.stages.desc"), icon: "map" },
            ],
        },
        {
            title: t("header.collection.section.lore"),
            items: [
                { href: "/stories", label: t("header.collection.stories.label"), desc: t("header.collection.stories.desc"), icon: "book" },
                { href: "/archives", label: t("header.collection.archives.label"), desc: t("header.collection.archives.desc"), icon: "users" },
            ],
        },
        {
            title: t("header.collection.section.media"),
            items: [
                { href: "/gallery/music", label: t("header.collection.music.label"), desc: t("header.collection.music.desc"), icon: "music" },
                { href: "/announcements", label: t("header.collection.news.label"), desc: t("header.collection.news.desc"), icon: "newspaper" },
            ],
        },
    ];
    const gachaItems: INavItem[] = [{ href: "/gacha/community", label: t("header.gacha.community.label"), desc: t("header.gacha.community.desc"), icon: "users" }, { href: "/gacha/history", label: t("header.gacha.history.label"), desc: t("header.gacha.history.desc"), icon: "history" }, ...registryItems("gacha")];
    const playerItems: INavItem[] = [
        ...(user ? [{ href: `/user/${user.uid}`, label: t("header.players.myProfile.label"), desc: t("header.players.myProfile.desc"), icon: "user" as const }] : []),
        { href: "/user/search", label: t("header.players.search.label"), desc: t("header.players.search.desc"), icon: "search" },
        { href: "/user/leaderboard", label: t("header.players.leaderboard.label"), desc: t("header.players.leaderboard.desc"), icon: "trophy" },
    ];

    // Dropdown hrefs are keys, not pages: a dropdown trigger never navigates.
    return [
        { href: "/", label: t("header.home") },
        { href: "/operators", label: t("header.collection"), items: collectionSections.flatMap((s) => s.items), sections: collectionSections },
        { href: "/tools", label: t("header.tools"), items: registryItems("calculator") },
        { href: "/future", label: t("header.future"), items: registryItems("future") },
        { href: "/fun", label: t("header.fun"), items: registryItems("fun") },
        { href: "/gacha", label: t("header.gacha"), items: gachaItems },
        { href: "/tier-lists", label: t("header.tierLists") },
        { href: "/user", label: t("header.players"), items: playerItems },
    ];
}

function under(href: string, pathname: string): boolean {
    return pathname === href || (href !== "/" && pathname.startsWith(`${href}/`));
}

/**
 * The top-level entry to highlight. A dropdown that lists the page wins over one whose
 * own href is a prefix of it, so `/tools/randomizer` lights Fun, not Tools.
 */
export function activeNavHref(items: readonly INavItem[], pathname: string): string | null {
    const byChild = items.find((item) => item.items?.some((child) => under(child.href, pathname)));
    if (byChild) return byChild.href;
    return items.find((item) => under(item.href, pathname))?.href ?? null;
}
