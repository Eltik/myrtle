import * as React from "react";
import { assetURL } from "#/lib/assets";
import { artPath, type IRoundArt, thumbPath } from "../silhouette";

/** A round's art as a tile: the reduced copy where the game ships one, else the full art. */
export function RoundThumb({ art, server }: { art: IRoundArt; server: "en" | "cn" }): React.ReactElement {
    const thumb = thumbPath(art);
    const full = assetURL(artPath(art), server);
    const [src, setSrc] = React.useState(thumb ? assetURL(thumb, server) : full);
    return <img src={src} alt="" loading="lazy" decoding="async" crossOrigin="anonymous" onError={() => src !== full && setSrc(full)} className="absolute inset-0 size-full object-contain" />;
}
