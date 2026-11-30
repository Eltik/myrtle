import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ChevronDown, RefreshCw } from "lucide-react";
import * as React from "react";
import { Button } from "#/components/ui/button";
import { Card } from "#/components/ui/card";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "#/components/ui/collapsible";
import { LoadFailed } from "#/components/ui/load-failed";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "#/components/ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "#/components/ui/tooltip";
import { useAuth } from "#/hooks/use-auth";
import { useResyncRoster } from "#/hooks/use-resync-roster";
import { userQueryOptions } from "#/lib/api/user";
import { type TypedRichT, useFormatters, useLocale, useRichT, useT } from "#/lib/i18n";
import { cn } from "#/lib/utils";
import { formatDate } from "../helpers";
import {
    ANNIHILATION_CAPS,
    DAILY_MISSION_ORUNDUM,
    DEFAULT_INCOME,
    GOLD_PERMIT_LADDER,
    GREEN_PHASE1_BUYOUT,
    GREEN_PHASE1_ORUNDUM,
    GREEN_PHASE1_PERMITS,
    GREEN_PHASE2_PERMITS,
    type GreenCertShop,
    type IProjectedDay,
    MONTHLY_CARD_ORUNDUM,
    originiteWarning,
    STORE_MONTHLY_ORUNDUM,
    STORE_MONTHLY_PERMITS,
    WEEKLY_MISSION_ORUNDUM,
} from "../pulls/income";
import { ORUNDUM_PER_PULL } from "../pulls/rates";
import type { ISkinCommitment } from "../pulls/skins";
import type { IPullsSettings } from "../pulls/store";
import type { messages } from "./PullsPlannerTab.messages";
import { CurrencyIcon, CurrencyLabel, FieldLabel, HINT_TEXT, InfoHint, PullsNumber, type PullsT, Stat } from "./PullsShared";
import { SectionTitle, ToggleField } from "./shared";

const HORIZONS = [30, 90, 180, 365] as const;

/** The whole monthly ladder, summed from the ladder itself so the hint cannot drift from the shop it describes. */
const GOLD_BUYOUT = GOLD_PERMIT_LADDER.reduce((sum, rung) => ({ certs: sum.certs + rung.certs, permits: sum.permits + rung.permits }), { certs: 0, permits: 0 });

/** The "N with Originite Prime" line under a pull figure, with the currency's own icon. */
function OriginiteSub({ children }: { children: React.ReactNode }): React.ReactElement {
    return (
        <span className="inline-flex items-center gap-1">
            <CurrencyIcon name="originite" className="size-3.5" />
            {children}
        </span>
    );
}

function Hinted({ children, hint, label }: { children: React.ReactNode; hint: React.ReactNode; label: string }): React.ReactElement {
    return (
        <span className="inline-flex items-center gap-1.5">
            {children}
            <InfoHint label={label}>{hint}</InfoHint>
        </span>
    );
}

interface IPullsBudgetProps {
    settings: IPullsSettings;
    setSettings: React.Dispatch<React.SetStateAction<IPullsSettings>>;
    days: IProjectedDay[];
    /** Pulls the plan below has already committed, subtracted from the headline. */
    committed: number;
    /** Free pulls the banners hand out, shown separately because they cannot be saved. */
    freePulls: number;
    /** What the skins planner has committed to outfits. */
    skins: ISkinCommitment;
}

export function PullsBudget({ settings, setSettings, days, committed, freePulls, skins }: IPullsBudgetProps): React.ReactElement {
    const t: PullsT = useT("tools");
    const rt: TypedRichT<typeof messages> = useRichT("tools");
    const f = useFormatters();
    const locale = useLocale();
    const { user } = useAuth();
    const uid = user?.uid ?? null;
    const profile = useQuery({ ...userQueryOptions(uid ?? ""), enabled: !!uid });
    const resync = useResyncRoster();

    const first = days[0];
    const last = days[days.length - 1];
    // Base UI renders the raw value unless SelectValue is given a render function,
    // so every label the trigger shows is resolved here.
    const greenShopLabel = settings.greenCertShop === "phase1" ? t("release.pulls.income.greenShop.phase1") : settings.greenCertShop === "phase2" ? t("release.pulls.income.greenShop.phase2") : t("release.pulls.income.greenShop.off");
    // The projection already holds the outfit cost back from conversion, so the only
    // warning left is the outfits costing more than the player will hold at all.
    const warning = originiteWarning(skins.originite, last?.originite ?? 0);
    const set = <K extends keyof IPullsSettings>(key: K, value: IPullsSettings[K]) => setSettings((s) => ({ ...s, [key]: value }));
    /**
     * Recurring income as pulls per week. Annihilation and weekly missions land once
     * a week; the daily sources are multiplied up. The monthly store and the card's
     * Originite Prime are monthly, so they are deliberately left out of a figure
     * labelled "per week" rather than smeared across it.
     */
    const weekly = (DAILY_MISSION_ORUNDUM + settings.extraPerDay + (settings.monthlyCard ? MONTHLY_CARD_ORUNDUM : 0)) * 7 + WEEKLY_MISSION_ORUNDUM + settings.annihilation;

    const canSync = !!uid && (profile.data?.orundum ?? null) !== null;
    /**
     * Which boxes the fill writes, shown rather than described.
     *
     * Reported in #ui-ux: it wasn't obvious the pity counters are NOT filled from the
     * account, so a player who pressed the button read a stale zero there as their real
     * counter. The four boxes it does write ring for a moment on the press, which leaves
     * the two pity boxes visibly untouched.
     */
    const [flash, setFlash] = React.useState(false);
    React.useEffect(() => {
        if (!flash) return;
        const timer = window.setTimeout(() => setFlash(false), 1400);
        return () => window.clearTimeout(timer);
    }, [flash]);

    const fillFromAccount = () => {
        const p = profile.data;
        if (!p) return;
        setFlash(true);
        setSettings((s) => ({
            ...s,
            orundum: p.orundum ?? 0,
            permits: p.gacha_tickets ?? 0,
            tenPermits: p.ten_pull_tickets ?? 0,
            originite: p.originite ?? 0,
            monthlyCard: (p.monthly_sub_end ?? 0) * 1000 > Date.now(),
            manual: false,
        }));
    };

    return (
        <div className="flex flex-col gap-3">
            <Card className="flex flex-col gap-3 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <SectionTitle>{t("release.pulls.resources.title")}</SectionTitle>
                    {uid ? (
                        <div className="flex items-center gap-2">
                            {!settings.manual && <span className={HINT_TEXT}>{t("release.pulls.resources.synced")}</span>}
                            <Button size="sm" variant="outline" disabled={!canSync} onClick={fillFromAccount}>
                                {t("release.pulls.resources.sync")}
                            </Button>
                            {/* An unlabelled circular arrow beside a labelled button is a
                                second unexplained control; it re-reads the account from the
                                game rather than re-reading the page's copy of it. */}
                            <Tooltip>
                                <TooltipTrigger render={<Button size="icon-sm" variant="ghost" disabled={resync.isPending} onClick={() => resync.mutate()} aria-label={t("release.pulls.resources.resync")} />}>
                                    <RefreshCw className={resync.isPending ? "size-4 animate-spin" : "size-4"} />
                                </TooltipTrigger>
                                <TooltipPopup>{t("release.pulls.resources.resync")}</TooltipPopup>
                            </Tooltip>
                        </div>
                    ) : (
                        <span className={HINT_TEXT}>{t("release.pulls.resources.signedOut")}</span>
                    )}
                </div>
                {uid && profile.isError && !profile.data && <LoadFailed layout="inline" message={t("release.pulls.resources.loadFailed")} onRetry={() => void profile.refetch()} />}

                <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                    <PullsNumber id="pulls-orundum" label={<CurrencyLabel name="orundum">{t("release.pulls.resources.orundum")}</CurrencyLabel>} flash={flash} value={settings.orundum} onChange={(v) => setSettings((s) => ({ ...s, orundum: v, manual: true }))} step={600} />
                    <PullsNumber id="pulls-permits" label={<CurrencyLabel name="permit">{t("release.pulls.resources.permits")}</CurrencyLabel>} flash={flash} value={settings.permits} onChange={(v) => setSettings((s) => ({ ...s, permits: v, manual: true }))} className="w-20" />
                    <PullsNumber id="pulls-ten" label={<CurrencyLabel name="tenPermit">{t("release.pulls.resources.tenPermits")}</CurrencyLabel>} flash={flash} value={settings.tenPermits} onChange={(v) => setSettings((s) => ({ ...s, tenPermits: v, manual: true }))} className="w-20" />
                    <PullsNumber id="pulls-op" label={<CurrencyLabel name="originite">{t("release.pulls.resources.originite")}</CurrencyLabel>} flash={flash} value={settings.originite} onChange={(v) => setSettings((s) => ({ ...s, originite: v, manual: true }))} className="w-24" />
                    {/* The note hangs off the field it is about. At the bottom of the
                        card it read as a note about the whole card. */}
                    <PullsNumber
                        id="pulls-pity-standard"
                        label={
                            <Hinted label={t("release.pulls.resources.pityStandardHint.aria")} hint={t("release.pulls.resources.pityStandardHint")}>
                                {t("release.pulls.resources.pityStandard")}
                            </Hinted>
                        }
                        value={settings.standardPity}
                        onChange={(v) => set("standardPity", v)}
                        max={98}
                        className="w-20"
                    />
                    <PullsNumber
                        id="pulls-pity-kernel"
                        label={
                            <Hinted label={t("release.pulls.resources.pityKernelHint.aria")} hint={t("release.pulls.resources.pityKernelHint")}>
                                {t("release.pulls.resources.pityKernel")}
                            </Hinted>
                        }
                        value={settings.kernelPity}
                        onChange={(v) => set("kernelPity", v)}
                        max={98}
                        className="w-20"
                    />
                </div>
            </Card>

            <Card className="p-4">
                <Collapsible defaultOpen>
                    <h3 className="m-0">
                        <CollapsibleTrigger className="group flex min-h-8 w-full items-center justify-between gap-3 text-left font-sans font-semibold text-[15px] text-foreground">
                            {t("release.pulls.income.title")}
                            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" aria-hidden="true" />
                        </CollapsibleTrigger>
                    </h3>
                    <CollapsiblePanel>
                        <div className="flex flex-col gap-4 pt-3">
                            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                                <ToggleField id="pulls-card" label={<CurrencyLabel name="monthlyCard">{t("release.pulls.income.monthlyCard")}</CurrencyLabel>} checked={settings.monthlyCard} onChange={(v) => set("monthlyCard", v)} />
                                <ToggleField id="pulls-op-spend" label={<CurrencyLabel name="originite">{t("release.pulls.income.spendOriginite")}</CurrencyLabel>} checked={settings.spendOriginite} onChange={(v) => set("spendOriginite", v)} />
                                <ToggleField
                                    id="pulls-store"
                                    label={
                                        <Hinted label={t("release.pulls.income.store.hint.aria")} hint={t("release.pulls.income.store.hint", { orundum: f.number(STORE_MONTHLY_ORUNDUM), permits: f.number(STORE_MONTHLY_PERMITS) })}>
                                            <CurrencyLabel name="orundum">{t("release.pulls.income.store")}</CurrencyLabel>
                                        </Hinted>
                                    }
                                    ariaLabel={t("release.pulls.income.store")}
                                    checked={settings.store}
                                    onChange={(v) => set("store", v)}
                                />
                                {/* "buy <hh permit icon> with <gold cert icon>", as asked for in #ui-ux:
                                    the two nouns are things the player recognises by their picture. */}
                                <ToggleField
                                    id="pulls-gold-shop"
                                    label={
                                        <Hinted label={t("release.pulls.income.goldCertShop.hint.aria")} hint={t("release.pulls.income.goldCertShop.hint", { certs: f.number(GOLD_BUYOUT.certs), permits: f.number(GOLD_BUYOUT.permits) })}>
                                            {rt("release.pulls.income.goldCertShop.rich", {
                                                permits: <CurrencyLabel name="permit">{t("release.pulls.income.goldCertShop.permits")}</CurrencyLabel>,
                                                certs: <CurrencyLabel name="goldCert">{t("release.pulls.income.goldCertShop.certs")}</CurrencyLabel>,
                                            })}
                                        </Hinted>
                                    }
                                    ariaLabel={t("release.pulls.income.goldCertShop")}
                                    checked={settings.goldCertShop}
                                    onChange={(v) => set("goldCertShop", v)}
                                />
                            </div>

                            {/* Inputs share their bottom edge rather than a hand-tuned offset: an offset
                                faking baseline alignment desynchronises the moment a neighbouring label
                                wraps, which it does below sm. */}
                            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
                                <div className="flex flex-col gap-1">
                                    <FieldLabel>{t("release.pulls.income.annihilation")}</FieldLabel>
                                    <Select value={String(settings.annihilation)} onValueChange={(v) => v !== null && set("annihilation", Number(v))}>
                                        <SelectTrigger size="sm" className="w-28 font-mono tabular-nums" aria-label={t("release.pulls.income.annihilation")}>
                                            <SelectValue>{() => f.number(settings.annihilation)}</SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {ANNIHILATION_CAPS.map((cap) => (
                                                <SelectItem key={cap} value={String(cap)}>
                                                    {f.number(cap)}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                                <PullsNumber
                                    id="pulls-extra"
                                    label={
                                        <Hinted label={t("release.pulls.income.extraHint.aria")} hint={t("release.pulls.income.extraHint")}>
                                            {t("release.pulls.income.extra")}
                                        </Hinted>
                                    }
                                    value={settings.extraPerDay}
                                    onChange={(v) => set("extraPerDay", v)}
                                    step={50}
                                    className="w-24"
                                />
                                <PullsNumber
                                    id="pulls-gold-certs"
                                    label={
                                        <Hinted label={t("release.pulls.income.goldCerts.hint.aria")} hint={t("release.pulls.income.goldCerts.hint", { rate: f.number(DEFAULT_INCOME.goldCertsPerDay) })}>
                                            <CurrencyLabel name="goldCert">{t("release.pulls.income.goldCerts")}</CurrencyLabel>
                                        </Hinted>
                                    }
                                    value={settings.goldCertsPerDay}
                                    onChange={(v) => set("goldCertsPerDay", v)}
                                    step={0.1}
                                    max={500}
                                    className="w-24"
                                />
                                <PullsNumber
                                    id="pulls-green-certs"
                                    label={
                                        <Hinted label={t("release.pulls.income.greenCerts.hint.aria")} hint={t("release.pulls.income.greenCerts.hint", { count: f.number(DEFAULT_INCOME.greenCertsPerWeek) })}>
                                            <CurrencyLabel name="greenCert">{t("release.pulls.income.greenCerts")}</CurrencyLabel>
                                        </Hinted>
                                    }
                                    value={settings.greenCertsPerWeek}
                                    onChange={(v) => set("greenCertsPerWeek", v)}
                                    step={5}
                                    max={5000}
                                    className="w-24"
                                />
                                <div className="flex flex-col gap-1">
                                    <FieldLabel>
                                        <Hinted
                                            label={t("release.pulls.income.greenCertShop.hint.aria")}
                                            hint={t("release.pulls.income.greenCertShop.hint", {
                                                p1Stock: f.number(GREEN_PHASE1_PERMITS.stock),
                                                p1Certs: f.number(GREEN_PHASE1_PERMITS.certs),
                                                orundum: f.number(GREEN_PHASE1_ORUNDUM.orundum * GREEN_PHASE1_ORUNDUM.stock),
                                                orundumCerts: f.number(GREEN_PHASE1_ORUNDUM.certs * GREEN_PHASE1_ORUNDUM.stock),
                                                p2Stock: f.number(GREEN_PHASE2_PERMITS.stock),
                                                p2Certs: f.number(GREEN_PHASE2_PERMITS.certs),
                                                buyout: f.number(GREEN_PHASE1_BUYOUT),
                                            })}
                                        >
                                            <CurrencyLabel name="greenCert">{t("release.pulls.income.greenCertShop")}</CurrencyLabel>
                                        </Hinted>
                                    </FieldLabel>
                                    <Select value={settings.greenCertShop} onValueChange={(v) => v !== null && set("greenCertShop", v as GreenCertShop)}>
                                        <SelectTrigger size="sm" className="w-40" aria-label={t("release.pulls.income.greenCertShop")}>
                                            <SelectValue>{() => greenShopLabel}</SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="off">{t("release.pulls.income.greenShop.off")}</SelectItem>
                                            <SelectItem value="phase1">{t("release.pulls.income.greenShop.phase1")}</SelectItem>
                                            <SelectItem value="phase2">{t("release.pulls.income.greenShop.phase2")}</SelectItem>
                                        </SelectContent>
                                    </Select>
                                </div>
                                <div className="flex flex-col gap-1">
                                    <FieldLabel>{t("release.pulls.income.horizon")}</FieldLabel>
                                    <Select value={String(settings.horizonDays)} onValueChange={(v) => v !== null && set("horizonDays", Number(v))}>
                                        <SelectTrigger size="sm" className="w-28 font-mono tabular-nums" aria-label={t("release.pulls.a11y.horizon")}>
                                            <SelectValue>{() => t("release.pulls.income.horizonDays", { count: settings.horizonDays })}</SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            {HORIZONS.map((d) => (
                                                <SelectItem key={d} value={String(d)}>
                                                    {t("release.pulls.income.horizonDays", { count: d })}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            </div>

                            {/* Plain inline text, not a flex row: a flex gap would open a space between
                                the planner link and the full stop after it. */}
                            <p className={cn("m-0 border-border border-t pt-3", HINT_TEXT)}>
                                <CurrencyIcon name="originite" className="mr-1.5 inline-block size-3.5 align-[-2px]" />
                                {rt("release.pulls.income.skinOriginiteHint", {
                                    count: skins.count,
                                    op: f.number(skins.originite),
                                    planner: (
                                        <Link to="/future/skins" className="text-primary underline-offset-2 hover:underline">
                                            {t("release.pulls.income.skinsPlannerLink")}
                                        </Link>
                                    ),
                                })}
                                {skins.unpriced > 0 && ` ${t("release.pulls.income.skinUnpriced", { count: skins.unpriced })}`}
                            </p>
                            {warning && (
                                <output className="m-0 block rounded-md border border-warning/30 bg-warning/10 px-3 py-2 font-sans text-[12px] text-warning-foreground leading-normal">{t("release.pulls.income.originiteShort", { needed: f.number(warning.needed), available: f.number(warning.available) })}</output>
                            )}
                        </div>
                    </CollapsiblePanel>
                </Collapsible>
            </Card>

            {/* The headline figures stay right under the inputs that drive them; the chart
                that draws the same projection over time sits at the end of the page. */}
            <Card className="p-4">
                <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
                    <Stat
                        label={t("release.pulls.summary.now")}
                        value={f.number(first?.pulls ?? 0)}
                        sub={settings.spendOriginite && (first?.pullsWithOriginite ?? 0) > (first?.pulls ?? 0) ? <OriginiteSub>{t("release.pulls.summary.withOriginite", { count: f.number(first?.pullsWithOriginite ?? 0) })}</OriginiteSub> : undefined}
                    />
                    <Stat
                        label={t("release.pulls.summary.horizon", { date: last ? formatDate(last.at, locale) : "" })}
                        value={f.number(Math.max(0, (last?.pulls ?? 0) - committed))}
                        sub={settings.spendOriginite && (last?.pullsWithOriginite ?? 0) > (last?.pulls ?? 0) ? <OriginiteSub>{t("release.pulls.summary.withOriginite", { count: f.number(Math.max(0, (last?.pullsWithOriginite ?? 0) - committed)) })}</OriginiteSub> : undefined}
                    />
                    <Stat label={t("release.pulls.summary.perWeek")} value={f.number(weekly)} icon="orundum" sub={t("release.pulls.income.weekly", { count: Math.floor(weekly / ORUNDUM_PER_PULL) })} />
                    {freePulls > 0 && <Stat label={t("release.pulls.summary.free")} value={f.number(freePulls)} hint={<InfoHint label={t("release.pulls.summary.free.hint.aria")}>{t("release.pulls.summary.free.hint")}</InfoHint>} />}
                </div>
            </Card>
        </div>
    );
}
