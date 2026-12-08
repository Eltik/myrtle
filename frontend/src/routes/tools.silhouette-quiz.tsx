import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { SilhouetteQuiz } from "#/components/tools/silhouette-quiz/SilhouetteQuiz";
import { RouteError } from "#/components/ui/route-error";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { skinsIndexQueryOptions } from "#/lib/api/skins";
import { useGamedataServer } from "#/lib/i18n";
import { metaT } from "#/lib/meta";
import { defaultOgURL } from "#/lib/og";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/tools/silhouette-quiz")({
    component: RouteComponent,
    errorComponent: RouteError,
    loader: ({ context: { queryClient, i18n } }) => queryClient.ensureQueryData(operatorsIndexQueryOptions(i18n.gamedataServer)),
    head: ({ match }) => {
        const t = metaT(match.context.i18n);
        const { meta, links } = seo({
            title: t("toolsSilhouetteQuiz.title"),
            description: t("toolsSilhouetteQuiz.description"),
            path: "/tools/silhouette-quiz",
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
    // Client-side only: the skins index is ~190 KB gzipped, too much to inline in the HTML.
    const skins = useQuery(skinsIndexQueryOptions(server));
    return <SilhouetteQuiz operators={operators} skins={skins.data} skinsFailed={skins.isError} />;
}
