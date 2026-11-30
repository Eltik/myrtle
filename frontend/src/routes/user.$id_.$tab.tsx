import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { isProfileId, parseProfilePath, profileLinkSearch } from "#/components/user/profile/impl/deep-link";

/**
 * `/user/<id>/roster` is that profile on its Roster tab (`/user/<id>?tab=roster`). A
 * `#hash` rides along: a browser carries it over a redirect that names none.
 */
export const Route = createFileRoute("/user/$id_/$tab")({
    beforeLoad: ({ params, location }) => {
        const target = parseProfilePath(params.tab);
        if (!target || !isProfileId(params.id)) throw notFound();
        throw redirect({ to: "/user/$id", params: { id: params.id }, search: profileLinkSearch(target), hash: location.hash || undefined, statusCode: 301 });
    },
});
