import { ChevronDown } from "lucide-react";
import * as React from "react";
import { Button } from "#/components/ui/button";
import { Checkbox } from "#/components/ui/checkbox";
import { useFormatters, useLocale, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { EventShop as EventShopData } from "#/types/generated/EventShop";
import type { ShopGood } from "#/types/generated/ShopGood";
import { formatDateRange } from "../helpers";
import type { messages as helperMessages } from "../helpers.messages";
import { type IShopGroup, SHOP_KIND_LABEL_KEYS, shopGroups, shopPicked } from "../plan";
import type { messages as planMessages } from "../plan.messages";
import { useShopSkips } from "../shopPicks";
import type { messages } from "./EventShop.messages";
import { useArt } from "./shared";

type EventShopT = TypedT<typeof messages & typeof helperMessages & typeof planMessages>;
type SetSkips = (ids: readonly string[], skip: boolean) => void;

export function EventShop({ event }: { event: { shop: EventShopData | null; missionTokens: number } }): React.ReactElement {
    const t: EventShopT = useT("tools");
    const f = useFormatters();
    const locale = useLocale();
    const [open, setOpen] = React.useState(false);
    const { shop, missionTokens } = event;
    const [skipped, setSkips] = useShopSkips(shop ? `${shop.server}:${shop.shopName}:${shop.startTime}` : "");
    const picked = shopPicked(event, skipped);

    if (!shop || !picked) return <p className="m-0 font-sans text-[11.5px] text-muted-foreground">{t("release.events.shop.noShop", { count: missionTokens })}</p>;

    const { limited, unlimited } = shopGroups(shop);
    const limitedIds = limited.flatMap((g) => g.goods.map((good) => good.goodId));

    return (
        <div className="flex flex-col gap-2 border-border/40 border-t pt-3">
            <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="relative flex w-full cursor-pointer items-center gap-1.5 text-left pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:top-1/2 pointer-coarse:after:h-11 pointer-coarse:after:-translate-y-1/2"
            >
                <ShopIcon item={shop.token} size="size-4" />
                <span className="font-sans font-semibold text-[12px] text-foreground">{t("release.events.shop")}</span>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">· {t("release.events.shop.toFarmValue", { sanity: f.number(picked.sanity) })}</span>
                <ChevronDown aria-hidden="true" className={cn("ml-auto size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
            </button>
            {open && (
                <div className="flex max-w-2xl flex-col gap-2">
                    <span className="font-sans text-[11.5px] text-muted-foreground">{t("release.events.shop.meta", { name: shop.shopName, server: shop.server.toUpperCase(), dates: formatDateRange(shop.startTime, shop.endTime, locale, t) })}</span>
                    <dl className="m-0 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 font-mono text-[11.5px] tabular-nums">
                        <dt className="flex items-center gap-1.5 font-sans text-muted-foreground">
                            <ShopIcon item={shop.token} size="size-4" />
                            {t("release.events.shop.selected")} <span className="text-[10px]">{t("release.events.shop.selectedGoods", { count: picked.limitedGoods, total: limitedIds.length })}</span>
                        </dt>
                        <dd className="m-0 text-right text-foreground">{f.number(picked.total)}</dd>
                        <dt className="font-sans text-muted-foreground">{t("release.events.shop.missions")}</dt>
                        <dd className="m-0 text-right text-success-foreground">{t("release.events.shop.missionsValue", { count: f.number(picked.missions) })}</dd>
                        <dt className="font-sans font-semibold text-foreground">{t("release.events.shop.toFarm")}</dt>
                        <dd className="m-0 text-right font-semibold text-foreground">{t("release.events.shop.toFarmValue", { sanity: f.number(picked.sanity) })}</dd>
                    </dl>
                    <div className="flex items-center gap-2">
                        <Button size="xs" variant="outline" onClick={() => setSkips(limitedIds, false)} disabled={picked.limitedGoods === limitedIds.length}>
                            {t("release.events.shop.selectAll")}
                        </Button>
                        <Button size="xs" variant="outline" onClick={() => setSkips(limitedIds, true)} disabled={picked.limitedGoods === 0}>
                            {t("release.events.shop.selectNone")}
                        </Button>
                    </div>
                    <div className="flex flex-col gap-3 pt-1">
                        {limited.map((group) => (
                            <ShopGroup key={group.kind} group={group} skipped={skipped} setSkips={setSkips} t={t} />
                        ))}
                        {unlimited.length > 0 && (
                            <div className="flex flex-col gap-1">
                                <span className="font-sans font-semibold text-[11.5px] text-foreground">
                                    {t("release.events.shop.unlimited")} <span className="font-medium font-mono text-[10px] text-muted-foreground">{t("release.events.shop.unlimitedNote", { token: shop.token.nameEn ?? shop.token.name })}</span>
                                </span>
                                <ul className="m-0 flex list-none flex-col p-0">
                                    {unlimited.map((good) => (
                                        <li key={good.goodId} className="flex min-w-0 items-center gap-2 py-0.5 pl-6">
                                            <GoodCells good={good} t={t} />
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function ShopGroup({ group, skipped, setSkips, t }: { group: IShopGroup; skipped: ReadonlySet<string>; setSkips: SetSkips; t: EventShopT }): React.ReactElement {
    const f = useFormatters();
    const ids = group.goods.map((g) => g.goodId);
    const on = group.goods.filter((g) => !skipped.has(g.goodId));
    const tokens = on.reduce((sum, g) => sum + g.price * g.availCount, 0);
    const label = t(SHOP_KIND_LABEL_KEYS[group.kind]);
    return (
        <div className="flex flex-col gap-0.5">
            <div className="flex items-center gap-2">
                <Checkbox className="border-foreground/45" aria-label={t("release.events.shop.toggleGroup", { group: label })} checked={on.length === ids.length} indeterminate={on.length > 0 && on.length < ids.length} onCheckedChange={(checked) => setSkips(ids, !checked)} />
                <span className="font-sans font-semibold text-[11.5px] text-foreground">
                    {label} <span className="font-medium font-mono text-[10px] text-muted-foreground">{t("release.events.shop.groupCount", { count: group.goods.length })}</span>
                </span>
                <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">{f.number(tokens)}</span>
            </div>
            <ul className="m-0 flex list-none flex-col p-0">
                {group.goods.map((good) => {
                    const checked = !skipped.has(good.goodId);
                    return (
                        <li key={good.goodId}>
                            {/* biome-ignore lint/a11y/noLabelWithoutControl: the Checkbox inside is the control */}
                            <label className={cn("flex min-w-0 cursor-pointer items-center gap-2 rounded-sm py-0.5 hover:bg-muted/40", !checked && "opacity-55")}>
                                <Checkbox className="border-foreground/45" checked={checked} onCheckedChange={(next) => setSkips([good.goodId], !next)} />
                                <GoodCells good={good} t={t} />
                            </label>
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}

function GoodCells({ good, t }: { good: ShopGood; t: EventShopT }): React.ReactElement {
    const f = useFormatters();
    const name = good.item.nameEn ?? good.item.name;
    const cnOnly = good.item.nameEn === null;
    return (
        <>
            <ShopIcon item={good.item} size="size-6" />
            <span className="min-w-0 flex-1 truncate font-sans text-[11.5px] text-foreground" lang={cnOnly ? "zh-CN" : undefined} translate={cnOnly ? "yes" : undefined} title={name}>
                {name}
                {good.count > 1 && <span className="text-muted-foreground">{t("release.events.shop.goodCount", { count: f.number(good.count) })}</span>}
            </span>
            <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                {f.number(good.price)}
                {good.availCount > 0 ? t("release.events.shop.stock", { count: good.availCount }) : ""}
            </span>
            {good.availCount > 0 && <span className="w-12 shrink-0 text-right font-mono text-[11px] text-foreground tabular-nums">{f.number(good.price * good.availCount)}</span>}
        </>
    );
}

function ShopIcon({ item, size }: { item: ShopGood["item"]; size: string }): React.ReactElement {
    const art = useArt(item.iconPath);
    return art.src ? <img ref={art.ref} src={art.src} alt="" loading="lazy" onError={art.onError} className={cn("shrink-0 rounded-sm bg-black/30 object-contain", size)} /> : <span aria-hidden="true" className={cn("shrink-0 rounded-sm bg-muted", size)} />;
}
