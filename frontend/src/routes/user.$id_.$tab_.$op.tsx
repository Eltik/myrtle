import { createFileRoute, notFound, redirect } from "@tanstack/react-router";
import { isProfileId, parseProfilePath, profileLinkSearch } from "#/components/user/profile/impl/deep-link";

/** `/user/<id>/roster/1034` is that profile's Roster tab with operator 1034's dialog open (`/user/<id>?tab=roster&op=1034`). */
export const Route = createFileRoute("/user/$id_/$tab_/$op")({
    beforeLoad: ({ params, location }) => {
        const target = parseProfilePath(`${params.tab}/${params.op}`);
        if (!target || !isProfileId(params.id)) throw notFound();
        throw redirect({ to: "/user/$id", params: { id: params.id }, search: profileLinkSearch(target), hash: location.hash || undefined, statusCode: 301 });
    },
});
