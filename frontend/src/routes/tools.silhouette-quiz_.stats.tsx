import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { SilhouetteStats } from "#/components/tools/silhouette-quiz/SilhouetteStats";
import { RouteError } from "#/components/ui/route-error";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { silhouetteStatsQueryOptions } from "#/lib/api/silhouette-quiz";
import { useGamedataServer } from "#/lib/i18n";
import { metaT } from "#/lib/meta";
import { defaultOgURL } from "#/lib/og";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/tools/silhouette-quiz_/stats")({
    component: RouteComponent,
    errorComponent: RouteError,
    loader: async ({ context: { queryClient, i18n } }) => {
        // prefetchQuery never throws: a stats outage shows the page's own retry, not the route error.
        await Promise.all([queryClient.ensureQueryData(operatorsIndexQueryOptions(i18n.gamedataServer)), queryClient.prefetchQuery(silhouetteStatsQueryOptions(i18n.gamedataServer))]);
    },
    head: ({ match }) => {
        const t = metaT(match.context.i18n);
        const { meta, links } = seo({
            title: t("toolsSilhouetteQuizStats.title"),
            description: t("toolsSilhouetteQuizStats.description"),
            path: "/tools/silhouette-quiz/stats",
            image: defaultOgURL("tools-silhouette-quiz", match.context.i18n),
            locale: match.context.i18n?.locale,
        });
        return {
            meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, ...meta],
            links,
        };
    },
});

function RouteComponent() {
    const server = useGamedataServer();
    const { data: operators = [] } = useQuery(operatorsIndexQueryOptions(server));
    return <SilhouetteStats operators={operators} />;
}
