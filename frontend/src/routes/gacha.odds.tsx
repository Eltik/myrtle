import { createFileRoute } from "@tanstack/react-router";
import { GachaCalculatorPage } from "#/components/gacha/calculators/GachaCalculatorPage";
import { RouteError } from "#/components/ui/route-error";
import { releaseBannersQueryOptions, releaseSkinsQueryOptions } from "#/lib/api/release";
import { metaT } from "#/lib/meta";
import { defaultOgURL } from "#/lib/og";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/gacha/odds")({
    component: RouteComponent,
    errorComponent: RouteError,
    loader: async ({ context: { queryClient } }) => {
        await Promise.all([queryClient.prefetchQuery(releaseBannersQueryOptions()), queryClient.prefetchQuery(releaseSkinsQueryOptions())]);
    },
    head: ({ match }) => {
        const t = metaT(match.context.i18n);
        const { meta, links } = seo({
            title: t("gachaOdds.title"),
            description: t("gachaOdds.description"),
            path: "/gacha/odds",
            image: defaultOgURL("gacha-odds", match.context.i18n),
            locale: match.context.i18n?.locale,
        });
        return {
            meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, ...meta],
            links,
        };
    },
});

function RouteComponent() {
    return <GachaCalculatorPage kind="odds" />;
}
