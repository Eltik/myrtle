import * as React from "react";
import type { IChibiCharacter } from "#/lib/api/chibis";
import type { ArtServer } from "./chibi-thumbs";

/**
 * The sprite URL for one cell: `undefined` while it is on its way, `null` when the operator has
 * no chibi that could be drawn. Nothing is fetched until `want` holds and the cell is near the
 * viewport, so a fresh board downloads no spine at all and a give-up reveal draws what the
 * reader scrolls to. The renderer, and pixi with it, loads on first use.
 */
export function useChibiSprite(chibi: IChibiCharacter | null | undefined, server: ArtServer, want: boolean, ref: React.RefObject<Element | null>): string | null | undefined {
    const [near, setNear] = React.useState(false);
    const [url, setUrl] = React.useState<string | null | undefined>(undefined);

    React.useEffect(() => {
        if (!want || near) return;
        const el = ref.current;
        if (!el) return;
        if (typeof IntersectionObserver === "undefined") {
            setNear(true);
            return;
        }
        const io = new IntersectionObserver(
            (entries) => {
                if (entries.some((e) => e.isIntersecting)) {
                    setNear(true);
                    io.disconnect();
                }
            },
            { rootMargin: "400px 0px" },
        );
        io.observe(el);
        return () => io.disconnect();
    }, [want, near, ref]);

    React.useEffect(() => {
        if (!want || !near || chibi === undefined) return;
        if (chibi === null) {
            setUrl(null);
            return;
        }
        let live = true;
        void import("./chibi-thumbs")
            .then(({ chibiSprite }) => chibiSprite(chibi, server))
            .catch(() => null)
            .then((next) => {
                if (live) setUrl(next);
            });
        return () => {
            live = false;
        };
    }, [want, near, chibi, server]);

    return url;
}
