import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { SilhouetteRun } from "#/components/tools/silhouette-quiz/SilhouetteRun";
import { RouteError } from "#/components/ui/route-error";
import { operatorsIndexQueryOptions } from "#/lib/api/operators";
import { silhouetteRunQueryOptions } from "#/lib/api/silhouette-quiz";
import { useGamedataServer } from "#/lib/i18n";
import { metaT } from "#/lib/meta";
import { defaultOgURL, ogURL, warmOg } from "#/lib/og";
import { buildSilhouetteRunOgData } from "#/lib/og/impl/silhouette";
import { seo } from "#/lib/seo";

export const Route = createFileRoute("/tools/silhouette-quiz_/run/$id")({
    component: RouteComponent,
    errorComponent: RouteError,
    // The run is read here, under the page's own query key, so the page paints it
    // without a second request and the social card is hashed from what it shows.
    // A failed read (a private run, a bad id) keeps the quiz's card.
    loader: async ({ context: { queryClient, i18n, user }, params }) => {
        const [, view] = await Promise.all([queryClient.ensureQueryData(operatorsIndexQueryOptions(i18n.gamedataServer)), queryClient.ensureQueryData(silhouetteRunQueryOptions(params.id, user?.id ?? null)).catch(() => null)]);
        const og = view ? buildSilhouetteRunOgData(view) : null;
        if (og) warmOg("silhouette-run", params.id, og);
        return { og };
    },
    head: ({ match, params, loaderData }) => {
        const t = metaT(match.context.i18n);
        const og = loaderData?.og;
        const { meta, links } = seo({
            title: og ? t("toolsSilhouetteQuizRun.playerTitle", { name: og.playerName }) : t("toolsSilhouetteQuizRun.title"),
            description: og ? t("toolsSilhouetteQuizRun.summary", { score: og.score, named: og.named, rounds: og.rounds, time: og.clock, mode: og.modeLabel, art: og.artLabel, pool: og.poolLabel }) : t("toolsSilhouetteQuiz.description"),
            path: `/tools/silhouette-quiz/run/${params.id}`,
            image: og ? ogURL("silhouette-run", params.id, og) : defaultOgURL("tools-silhouette-quiz", match.context.i18n),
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
