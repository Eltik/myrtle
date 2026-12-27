import { Info } from "lucide-react";
import * as React from "react";
import { itemIcon, originitePrimeHudIcon } from "#/components/operators/detail/impl/assets";
import { InfoHint as SharedInfoHint } from "#/components/ui/info-hint";
import { Input } from "#/components/ui/input";
import { Label } from "#/components/ui/label";
import { Popover, PopoverPopup, PopoverTrigger } from "#/components/ui/popover";
import { useLocale, useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { cn } from "#/lib/utils";
import type { messages as sharedMessages } from "../../../../../lib/i18n/shared.messages";
import type { messages as filterSheetMessages } from "../../../birthdays/impl/components/FilterSheet.messages";
import type { messages as bulkPlanDialogMessages } from "../../../planner/BulkPlanDialog.messages";
import type { messages as releasePageMessages } from "../../ReleasePage.messages";
import type { IBannerModel } from "../pulls/rates";
import type { messages as primesMessages } from "./Primes.messages";
import type { messages } from "./PullsPlannerTab.messages";

export type PullsT = TypedT<typeof messages & typeof bulkPlanDialogMessages & typeof primesMessages & typeof releasePageMessages & typeof filterSheetMessages & typeof sharedMessages>;

/**
 * The tab's two type roles, declared once.
 *
 * Reported in #ui-ux: the same kind of text ran at three sizes depending on which
 * card it was in, and the small end was too small to read on a phone. FIELD is every
 * label attached to a control; HINT is the sentence under a group explaining it.
 * Nothing on this tab should be smaller than HINT.
 */
export const FIELD_LABEL = "font-medium font-sans text-[12.5px] text-muted-foreground";
export const HINT_TEXT = "font-sans text-[12px] text-muted-foreground leading-normal";

/**
 * The currencies this tab counts, as the game's own icons.
 *
 * Reported in #ui-ux: "OP/orundum/hh ticket/etc. icons desperately needed". The pair
 * is `(itemId, iconId)` straight out of `item_table.json`; `/api/item-icon` resolves
 * the icon id, so a display-name change cannot break these. Originite Prime is the
 * exception: it uses the HUD hexagon (`originitePrimeHudIcon`), not its depot icon.
 */
const CURRENCY = {
    orundum: { id: "4003", icon: "DIAMOND_SHD" },
    originite: { src: originitePrimeHudIcon() },
    permit: { id: "7003", icon: "TKT_GACHA" },
    tenPermit: { id: "7004", icon: "TKT_GACHA_10" },
    goldCert: { id: "4004", icon: "HGG_SHD" },
    greenCert: { id: "4005", icon: "LGG_SHD" },
    monthlyCard: { id: "mcardVoucher", icon: "mcardVoucher" },
} as const;

export type CurrencyName = keyof typeof CURRENCY;

/**
 * Decorative: the word beside it is what carries the meaning, so this is `aria-hidden`.
 * A failed load keeps the slot as a muted dot rather than the browser's broken-image glyph.
 */
export function CurrencyIcon({ name, className }: { name: CurrencyName; className?: string }): React.ReactElement {
    const [failed, setFailed] = React.useState(false);
    const c = CURRENCY[name];
    const src = "src" in c ? c.src : itemIcon(c.id, c.icon, null);
    if (failed) return <span aria-hidden="true" className={cn("inline-block size-4.5 shrink-0 rounded-full bg-muted", className)} />;
    return <img src={src} alt="" aria-hidden="true" decoding="async" loading="lazy" onError={() => setFailed(true)} className={cn("size-4.5 shrink-0 object-contain", className)} />;
}

/** A label with its currency's icon in front of it. */
export function CurrencyLabel({ name, children, className }: { name: CurrencyName; children: React.ReactNode; className?: string }): React.ReactElement {
    return (
        <span className={cn("inline-flex items-center gap-1.5", className)}>
            <CurrencyIcon name={name} />
            {children}
        </span>
    );
}

/**
 * Moved to `components/ui` so the Score tab can attach the same hint; wrapped here so call sites
 * stay put. `align="start"` is for a hint at a card's left edge, where the centred popup hung
 * past the card; the shared component takes no alignment, so that case renders its own popover
 * with the same trigger and popup styles.
 */
export function InfoHint({ label, children, align = "center" }: { label: string; children: React.ReactNode; align?: "start" | "center" }): React.ReactElement {
    if (align === "center") return <SharedInfoHint label={label}>{children}</SharedInfoHint>;
    return (
        <Popover>
            <PopoverTrigger
                openOnHover
                delay={120}
                render={(props) => (
                    <button
                        {...props}
                        type="button"
                        aria-label={label}
                        className="relative inline-flex size-4 cursor-help items-center justify-center rounded-full text-muted-foreground transition-colors pointer-coarse:after:absolute pointer-coarse:after:-inset-3.5 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2"
                    >
                        <Info className="size-3.5" aria-hidden="true" />
                    </button>
                )}
            />
            <PopoverPopup align="start" alignOffset={-8} className="w-[min(320px,calc(100vw-2rem))]">
                <p className="m-0 font-sans text-[12.5px] text-foreground leading-normal">{children}</p>
            </PopoverPopup>
        </Popover>
    );
}

/** What Recharts hands a function `tick`; only the fields `renderAxisTick` reads. */
interface IAxisTickProps {
    x?: number | string;
    y?: number | string;
    payload?: { value?: unknown };
    index?: number;
    textAnchor?: "start" | "middle" | "end" | "inherit";
    verticalAnchor?: string;
    className?: string;
    tickFormatter?: (value: never, index: number) => string;
}

/**
 * An axis label as a bare `<text>`, for the `tick` prop of every axis on this tab.
 *
 * Recharts' own label is its `Text` component, which is handed the axis width and so
 * word-wraps: it sizes each word of each label in a hidden DOM span ("Oct", "20,",
 * "2026"), and each of those writes is a full-document style recalculation on this site
 * (about 17 ms). One-line labels need none of it. The offsets are the ones `Text` uses
 * for one line: 0.71em below a top anchor, 0.355em below a middle one.
 */
export function renderAxisTick({ x, y, payload, index = 0, textAnchor, verticalAnchor, className, tickFormatter }: IAxisTickProps): React.ReactElement {
    const value = payload?.value;
    const label = typeof tickFormatter === "function" ? tickFormatter(value as never, index) : String(value ?? "");
    const dy = verticalAnchor === "start" ? "0.71em" : verticalAnchor === "end" ? "0em" : "0.355em";
    return (
        <text x={x} y={y} textAnchor={textAnchor} fill="var(--muted-foreground)" fontSize={11} className={className}>
            <tspan x={x} dy={dy}>
                {label}
            </tspan>
        </text>
    );
}

/**
 * The rendered width of a chart's box, for picking its axis labels (`categoryTicks`).
 * A hidden tab reads 0; that reading is ignored, so the labels a tab had stay put while
 * it is hidden instead of re-laying out for a zero-width plot.
 */
export function useChartWidth(): [React.RefCallback<HTMLElement>, number] {
    const [width, setWidth] = React.useState(0);
    const observer = React.useRef<ResizeObserver | null>(null);
    const ref = React.useCallback((node: HTMLElement | null) => {
        observer.current?.disconnect();
        observer.current = null;
        if (!node) return;
        const read = (w: number) => {
            if (w > 0) setWidth(Math.round(w));
        };
        // No synchronous read here: it would force a layout mid-commit. The observer's
        // first callback lands before the first paint.
        observer.current = new ResizeObserver((entries) => {
            for (const entry of entries) read(entry.contentRect.width);
        });
        observer.current.observe(node);
    }, []);
    // Before the first read, assume a mid-size card; the chart itself waits for a size too.
    return [ref, width || 600];
}

/**
 * Odds need more resolution than `useFormatters().percent` gives: the difference
 * between 96.4% and 96.42% is the difference between agreeing with an independent
 * implementation and appearing to disagree with it. The locale is still passed
 * explicitly, which is the part that matters.
 */
export function usePct(): (fraction: number, digits?: number) => string {
    const locale = useLocale();
    return React.useCallback(
        (fraction: number, digits = 2) => {
            const clamped = Math.min(1, Math.max(0, fraction));
            // Do not round a real chance up to a certainty it is not, or down to an
            // impossibility. The epsilon has to TRACK `digits`: at two fraction
            // digits the percent formatter rounds from 0.99995 upward, so a fixed
            // 0.9999999 guard sits orders of magnitude on the wrong side of the
            // threshold and lets a real 0.99998 render as a flat 100%.
            const eps = 5 * 10 ** -(digits + 3);
            const value = clamped >= 1 ? 1 : clamped <= 0 ? 0 : Math.min(Math.max(clamped, eps), 1 - eps);
            return new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: 0, maximumFractionDigits: digits }).format(value);
        },
        [locale],
    );
}

/**
 * The one label above every field on the tab, number boxes and pickers alike. `Label` brings
 * its own `sm:text-sm/4`, which out-ranked FIELD_LABEL from sm up and left picker labels a size
 * smaller and a few pixels off; the size and line height are pinned at every breakpoint here.
 * The floor is the currency icon's height, so a label without one does not sit its input higher.
 */
export function FieldLabel({ htmlFor, children }: { htmlFor?: string; children: React.ReactNode }): React.ReactElement {
    return (
        <Label htmlFor={htmlFor} className={cn(FIELD_LABEL, "min-h-4.5 leading-4.5 sm:text-[12.5px] sm:leading-4.5")}>
            {children}
        </Label>
    );
}

interface INumberFieldProps {
    id: string;
    label: React.ReactNode;
    /**
     * Rings the field for a moment. Set on the boxes "Use my account's data" fills,
     * right after it is pressed: it was not obvious WHICH boxes it writes, and the
     * pity box, which it does not write, read as though it had been.
     */
    flash?: boolean;
    value: number;
    onChange: (value: number) => void;
    min?: number;
    max?: number;
    step?: number;
    className?: string;
}

export function PullsNumber({ id, label, flash, value, onChange, min = 0, max, step = 1, className }: INumberFieldProps): React.ReactElement {
    return (
        <div className="flex flex-col gap-1">
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                step={step}
                value={value}
                onChange={(e) => {
                    const next = Number(e.target.value);
                    // `Number("")` is 0 and finite, so clearing the box writes zero. Deliberate.
                    if (!Number.isFinite(next)) return;
                    onChange(Math.min(max ?? Number.MAX_SAFE_INTEGER, Math.max(min, next)));
                }}
                className={cn("h-8 w-28 text-right font-mono tabular-nums transition-shadow duration-300", flash && "ring-2 ring-primary ring-offset-1 ring-offset-background", className)}
            />
        </div>
    );
}

/**
 * The player-facing name of a banner archetype. `humanizeTag` title-cases the raw
 * gamedata enum, which is fine for a debug tag and wrong for a picker: the game calls
 * LINKAGE "Collaboration" and ATTAIN "Special Headhunting", and neither spelling is
 * a string a translator can reach.
 */
export type BannerArchetype = "LIMITED" | "SINGLE" | "DOUBLE" | "NORMAL" | "LINKAGE" | "CLASSIC" | "ATTAIN";

export function useBannerLabel(): (ruleType: string) => string {
    const t: PullsT = useT("tools");
    // Literal call sites rather than a table of key strings. The table reads better
    // and extracts as dead keys, because the extractor matches literal t() arguments
    // and cannot follow an index into a constant.
    const labels: Record<string, string> = {
        LIMITED: t("release.pulls.banner.LIMITED"),
        SINGLE: t("release.pulls.banner.SINGLE"),
        DOUBLE: t("release.pulls.banner.DOUBLE"),
        NORMAL: t("release.pulls.banner.NORMAL"),
        LINKAGE: t("release.pulls.banner.LINKAGE"),
        CLASSIC: t("release.pulls.banner.CLASSIC"),
        ATTAIN: t("release.pulls.banner.ATTAIN"),
        CLASSIC_DOUBLE: t("release.pulls.banner.CLASSIC_DOUBLE"),
        FESCLASSIC: t("release.pulls.banner.FESCLASSIC"),
        SPECIAL: t("release.pulls.banner.SPECIAL"),
        CLASSIC_ATTAIN: t("release.pulls.banner.CLASSIC_ATTAIN"),
        BACKFLOW: t("release.pulls.banner.BACKFLOW"),
        GACHAWITHSPECIFIED6: t("release.pulls.banner.GACHAWITHSPECIFIED6"),
    };
    // A rule the site has not met yet reads as plain "Headhunting", never as the enum
    // run through `humanizeTag` ("Gachawithspecified6").
    const other = t("release.pulls.banner.other");
    return (ruleType) => labels[ruleType.trim().toUpperCase()] ?? other;
}

export function Stat({ label, value, sub, icon, hint, className }: { label: React.ReactNode; value: React.ReactNode; sub?: React.ReactNode; icon?: CurrencyName; hint?: React.ReactNode; className?: string }): React.ReactElement {
    return (
        <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
            <span className="inline-flex items-center gap-1.5 font-medium font-sans text-[11.5px] text-muted-foreground">
                {label}
                {hint}
            </span>
            <span className="inline-flex items-center gap-1.5 font-bold font-mono text-[18px] text-foreground tabular-nums leading-none">
                {icon && <CurrencyIcon name={icon} className="size-4" />}
                {value}
            </span>
            {sub && <span className="font-mono text-[12px] text-muted-foreground tabular-nums">{sub}</span>}
        </div>
    );
}

/** The plain-language reading of a banner's model, so a number is never unexplained. */
export function BannerModelNote({ model, className }: { model: IBannerModel; className?: string }): React.ReactElement {
    const t: PullsT = useT("tools");
    // All three resolved, then chosen between, for the same extractor reason as below.
    const share = t("release.pulls.rule.share", { percent: Math.round(model.shareTotal * 100), count: model.featuredCount });
    const picked = t("release.pulls.rule.sharePicked", { count: model.featuredCount, each: Math.round(model.shareEach * 100) });
    const none = t("release.pulls.rule.noRateUp");
    const lines: string[] = [model.rateUp === "none" ? none : model.rateUp === "picked" ? picked : share];

    // Both scope names are resolved unconditionally and then chosen between. A
    // ternary INSIDE the t() call would read fine and extract as a dead key, because
    // the extractor matches literal call sites and cannot see through a conditional.
    const standard = t("release.pulls.rule.scope.standard");
    const kernel = t("release.pulls.rule.scope.kernel");
    if (model.carryOver) lines.push(t("release.pulls.rule.carry", { scope: model.scope === "kernel" ? kernel : standard }));
    else lines.push(t("release.pulls.rule.isolated"));

    const g = model.guarantee;
    if (g.kind === "linkage" && g.at !== undefined && !g.repeat) lines.push(t("release.pulls.rule.guarantee.linkage", { at: g.at }));
    if (g.kind === "linkage" && g.at !== undefined && g.repeat) lines.push(t("release.pulls.rule.guarantee.linkageRepeat", { at: g.at }));
    if (g.kind === "selection" && g.first !== undefined && g.second !== undefined) lines.push(t("release.pulls.rule.guarantee.selection", { first: g.first, second: g.second }));
    // SINGLE's Focused Selection: one threshold, because there is no other rate-up to force.
    if (g.kind === "selection" && g.first !== undefined && g.second === undefined) lines.push(t("release.pulls.rule.guarantee.selectionSingle", { first: g.first }));
    if (g.kind === "attain") lines.push(t("release.pulls.rule.guarantee.attain"));
    if (model.spark !== null) lines.push(t("release.pulls.rule.spark", { count: model.spark }));

    return (
        <ul className={cn("m-0 flex list-none flex-col gap-0.5 p-0", HINT_TEXT, className)}>
            {lines.map((line) => (
                <li key={line}>{line}</li>
            ))}
            {model.inferred && <li className="text-warning-foreground">{t("release.pulls.banners.inferred")}</li>}
        </ul>
    );
}
