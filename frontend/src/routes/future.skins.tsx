import { createFileRoute } from "@tanstack/react-router";
import { ReleasePage } from "#/components/tools/release/ReleasePage";
import { RouteError } from "#/components/ui/route-error";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { releaseBannersQueryOptions, releaseEventsQueryOptions, releaseSkinsQueryOptions } from "#/lib/api/release";
import { metaT } from "#/lib/meta";
import { defaultOgURL } from "#/lib/og";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/future/skins")({
    component: RouteComponent,
    errorComponent: RouteError,
    loader: async ({ context: { queryClient, i18n } }) => {
        await Promise.all([queryClient.prefetchQuery(releaseEventsQueryOptions()), queryClient.prefetchQuery(releaseSkinsQueryOptions()), queryClient.prefetchQuery(releaseBannersQueryOptions()), queryClient.prefetchQuery(operatorsIndexQueryOptions(i18n.gamedataServer))]);
    },
    head: ({ match }) => {
        const t = metaT(match.context.i18n);
        const { meta, links } = seo({
            title: t("futureSkins.title"),
            description: t("futureSkins.description"),
            path: "/future/skins",
            image: defaultOgURL("tools-release", match.context.i18n),
            locale: match.context.i18n?.locale,
        });
        return {
            meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, ...meta],
            links,
        };
    },
});

function RouteComponent() {
    return <ReleasePage view="skins" />;
}
