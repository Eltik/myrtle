import type { ReleaseBanner } from "#/types/generated/ReleaseBanner";
import type { ReleaseEvent } from "#/types/generated/ReleaseEvent";

const DAY_SECS = 86_400;

export function eventIdForBanner(banner: Pick<ReleaseBanner, "anchorActivity" | "cnOpen">, events: readonly ReleaseEvent[]): string | null {
    if (banner.anchorActivity && events.some((e) => e.cnId === banner.anchorActivity)) return banner.anchorActivity;
    let host: ReleaseEvent | null = null;
    for (const e of events) {
        if (!e.hasStage) continue;
        if (banner.cnOpen < e.cnStart - DAY_SECS || banner.cnOpen > e.cnEnd) continue;
        if (!host || e.cnStart > host.cnStart) host = e;
    }
    return host?.cnId ?? null;
}

export function bannersByEvent<B extends Pick<ReleaseBanner, "anchorActivity" | "cnOpen">>(banners: readonly B[], events: readonly ReleaseEvent[]): { byEvent: Map<string, B[]>; unhosted: B[] } {
    const byEvent = new Map<string, B[]>();
    const unhosted: B[] = [];
    for (const b of banners) {
        const id = eventIdForBanner(b, events);
        if (!id) {
            unhosted.push(b);
            continue;
        }
        const list = byEvent.get(id);
        if (list) list.push(b);
        else byEvent.set(id, [b]);
    }
    return { byEvent, unhosted };
}
