const AXIS_DIGIT_PX = 6.5;
const AXIS_TICK_PAD = 12;

export function oddsPercent(fraction: number, locale: string): string {
    const value = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : 0;
    const pct = (v: number, digits: number) => new Intl.NumberFormat(locale, { style: "percent", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(v);
    if (value === 0 || value === 1) return pct(value, 1);
    if (value < 0.0001) return `<${pct(0.0001, 2)}`;
    if (value > 0.999) return `>${pct(0.999, 1)}`;
    return value < 0.01 ? pct(value, 2) : pct(value, 1);
}

export function expectedCount(value: number, locale: string): string {
    return new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0);
}

export function axisLabelWidth(labels: readonly string[]): number {
    const chars = labels.reduce((max, l) => Math.max(max, l.length), 1);
    return Math.ceil(chars * AXIS_DIGIT_PX) + AXIS_TICK_PAD;
}

export function axisEndMargin(lastLabel: string): number {
    return Math.max(8, Math.ceil((lastLabel.length * AXIS_DIGIT_PX) / 2) + 4);
}

const TICK_STEPS = [10, 20, 50, 100, 200, 500];
const TICK_GAP_PX = 30;
const PLOT_INSET_PX = 40;

export function tidyTicks(max: number, width: number): number[] {
    if (!(max > 0)) return [0];
    const plot = Math.max(1, width - PLOT_INSET_PX);
    const needed = String(Math.floor(max)).length * AXIS_DIGIT_PX + TICK_GAP_PX;
    const step = TICK_STEPS.find((s) => (plot * s) / max >= needed) ?? TICK_STEPS[TICK_STEPS.length - 1];
    const out: number[] = [];
    for (let v = 0; v <= max; v += step) out.push(v);
    return out;
}

export function tidyCeil(value: number): number {
    if (!(value > 0)) return 0;
    const step = value <= 100 ? 10 : value <= 500 ? 50 : 100;
    return Math.ceil(value / step) * step;
}
