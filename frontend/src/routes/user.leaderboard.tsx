import { createFileRoute } from "@tanstack/react-router";
import { stripLeaderboardDefaults, validateLeaderboardSearch } from "#/components/user/leaderboard/impl/search";
import { Leaderboard } from "#/components/user/leaderboard/Leaderboard";
import { metaT } from "#/lib/meta";
import { defaultOgURL } from "#/lib/og";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/user/leaderboard")({
    component: RouteComponent,
    validateSearch: validateLeaderboardSearch,
    search: { middlewares: [stripLeaderboardDefaults] },
    head: ({ match }) => {
        const t = metaT(match.context.i18n);
        const { meta, links } = seo({
            title: t("userLeaderboard.title"),
            description: t("userLeaderboard.description"),
            path: "/user/leaderboard",
            image: defaultOgURL("user-leaderboard", match.context.i18n),
            locale: match.context.i18n?.locale,
        });
        return {
            meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, ...meta],
            links,
        };
    },
});

function RouteComponent() {
    return <Leaderboard />;
}
