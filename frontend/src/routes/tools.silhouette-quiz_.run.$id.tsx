import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { SilhouetteRun } from "#/components/tools/silhouette-quiz/SilhouetteRun";
import { RouteError } from "#/components/ui/route-error";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { useGamedataServer } from "#/lib/i18n";
import { metaT } from "#/lib/meta";
import { defaultOgURL } from "#/lib/og";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/tools/silhouette-quiz_/run/$id")({
    component: RouteComponent,
    errorComponent: RouteError,
    loader: ({ context: { queryClient, i18n } }) => queryClient.ensureQueryData(operatorsIndexQueryOptions(i18n.gamedataServer)),
    head: ({ match, params }) => {
        const t = metaT(match.context.i18n);
        const { meta, links } = seo({
            title: t("toolsSilhouetteQuizRun.title"),
            description: t("toolsSilhouetteQuiz.description"),
            path: `/tools/silhouette-quiz/run/${params.id}`,
            image: defaultOgURL("tools-silhouette-quiz", match.context.i18n),
            locale: match.context.i18n?.locale,
            noindex: true,
        });
        return {
            meta: [{ charSet: "utf-8" }, { name: "viewport", content: "width=device-width, initial-scale=1" }, ...meta],
            links,
        };
    },
});

function RouteComponent() {
    const { id } = Route.useParams();
    const server = useGamedataServer();
    const { data: operators = [] } = useQuery(operatorsIndexQueryOptions(server));
    return <SilhouetteRun id={id} operators={operators} />;
}
