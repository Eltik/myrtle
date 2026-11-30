import { Link } from "@tanstack/react-router";
import * as React from "react";
import { ClassIcon } from "#/components/operators/list/impl/components/Icons";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn, getAvatarById } from "#/lib/utils";
import type { AutoName } from "#/types/generated/AutoName";
import { useAutoTranslate } from "../autoTranslate";
import { formatPercent } from "../helpers";
import type { IShareBadge, IUpcomingBanner } from "../upcoming";
import { type OperatorLookup, operatorLabel } from "./shared";
import type { messages } from "./UpcomingFaces.messages";

type FacesT = TypedT<typeof messages>;

const WHITE_GLYPH = "[filter:brightness(0)_invert(1)_drop-shadow(0_1px_1px_rgb(0_0_0/0.8))]!";

interface IUpcomingFacesProps {
    entry: IUpcomingBanner;
    lookup: OperatorLookup;
    charNames: { [key in string]?: AutoName };
    label: string;
}

export function UpcomingFaces({ entry, lookup, charNames, label }: IUpcomingFacesProps): React.ReactElement {
    const t: FacesT = useT("tools");
    const debut = React.useMemo(() => new Set(entry.banner.debutChars), [entry.banner.debutChars]);
    if (entry.tiles.length === 0) {
        return <span className="self-center font-sans text-[12px] text-muted-foreground italic">{entry.rateUp === "none" ? t("release.upcoming.noRateUp") : t("release.upcoming.unknownRateUp")}</span>;
    }
    return (
        <div className="min-w-0 overflow-x-auto [mask-image:linear-gradient(to_right,black_calc(100%-16px),transparent)] [scrollbar-width:none]">
            <ul aria-label={t("release.upcoming.faces", { banner: label })} className="m-0 flex w-max list-none flex-nowrap items-start gap-x-1.5 p-0 pr-4">
                {entry.tiles.map((id) => (
                    <Face key={id} id={id} rarity={entry.tileRarity} share={entry.tileRarity === 6 ? entry.share : null} debut={debut.has(id)} lookup={lookup} name={charNames[id] ?? null} t={t} />
                ))}
            </ul>
        </div>
    );
}

interface IFaceProps {
    id: string;
    rarity: 5 | 6;
    share: IShareBadge | null;
    debut: boolean;
    lookup: OperatorLookup;
    name: AutoName | null;
    t: FacesT;
}

function Face({ id, rarity, share, debut, lookup, name, t }: IFaceProps): React.ReactElement {
    const autoOn = useAutoTranslate();
    const [failed, setFailed] = React.useState(false);
    const entry = lookup.get(id);
    const label = operatorLabel(id, entry, name, autoOn).text;
    const tileClass = "relative block size-14 overflow-hidden rounded-md border-b-2 shadow-sm";
    const tileStyle = { borderColor: `var(--rarity-${rarity})`, background: `linear-gradient(160deg, color-mix(in oklch, var(--rarity-${rarity}) 55%, transparent), color-mix(in oklch, var(--rarity-${rarity}) 15%, var(--muted)))` };
    const pct = share ? formatPercent(share.share) : null;
    const tile = (
        <>
            {!failed && <img src={getAvatarById(id, entry ? undefined : "cn")} alt="" width={64} height={64} loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-cover" />}
            {entry && (
                <span className="absolute top-0.5 right-0.5 inline-flex rounded-sm bg-black/55 p-px">
                    <ClassIcon profession={entry.profession} size={14} className={WHITE_GLYPH} />
                </span>
            )}
            {debut && <span className="absolute inset-x-0 bottom-0 bg-primary/90 text-center font-sans font-semibold text-[9px] text-primary-foreground uppercase leading-[1.5] tracking-wide">{t("release.upcoming.debut")}</span>}
        </>
    );
    return (
        <li className="flex w-16 flex-col items-center gap-px">
            <span className="relative">
                {entry ? (
                    <Link to="/operators/$id" params={{ id }} className={cn(tileClass, "transition-[filter] hover:brightness-110 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2")} style={tileStyle} aria-label={label}>
                        {tile}
                    </Link>
                ) : (
                    <span className={tileClass} style={tileStyle} title={id}>
                        {tile}
                    </span>
                )}
                {share && pct && (
                    <Tooltip>
                        <TooltipTrigger render={<button type="button" className="absolute top-0 left-0 cursor-help rounded-tl-md rounded-br-sm bg-black/80 px-1 font-mono font-semibold text-[10px] text-white tabular-nums leading-[1.5]" />}>{pct}</TooltipTrigger>
                        <TooltipPopup>{share.source === "declared" ? t("release.upcoming.share.declared", { share: pct }) : t("release.upcoming.share.model", { share: pct })}</TooltipPopup>
                    </Tooltip>
                )}
            </span>
            <span className="line-clamp-2 w-full text-center font-medium font-sans text-[10px] text-foreground leading-[1.05] [overflow-wrap:anywhere]">{label}</span>
        </li>
    );
}
