/** UGUI layout of a spell sticker group (`HorizontalLayoutGroup` + `ContentSizeFitter` + `MaxSizeLayoutElement` over one `Text`), from the prefab's serialized values. */
import { type Fitted, fitText, preferredHeight, preferredWidth, type TextBox } from "./legacyText";

/** `MaxSizeLayoutElement.get_preferredWidth`: the other elements' preferred width, cut to `max` when larger. */
export function maxSizePreferred(others: number, max: number | null): number {
    return max !== null && others > max ? max : others;
}

export interface LayoutChild {
    min: number;
    preferred: number;
    scale: number;
}

export interface GroupAxis {
    padding: [number, number];
    spacing: number;
    control: boolean;
    useScale: boolean;
}

export function groupPreferred(children: readonly LayoutChild[], axis: GroupAxis): { min: number; preferred: number } {
    let min = 0;
    let preferred = 0;
    children.forEach((c, i) => {
        const k = axis.useScale ? c.scale : 1;
        const gap = i > 0 ? axis.spacing : 0;
        min += c.min * k + gap;
        preferred += Math.max(c.min, c.preferred) * k + gap;
    });
    return { min: min + axis.padding[0] + axis.padding[1], preferred: preferred + axis.padding[0] + axis.padding[1] };
}

export function childSizes(children: readonly LayoutChild[], axis: GroupAxis, size: number): number[] {
    const totals = groupPreferred(children, axis);
    const t = totals.preferred === totals.min ? 1 : Math.min(1, Math.max(0, (size - totals.min) / (totals.preferred - totals.min)));
    return children.map((c) => c.min + (Math.max(c.min, c.preferred) - c.min) * t);
}

export function alignOffset(alignment: number, free: number): number {
    return free * ((alignment % 3) / 2);
}

export interface SpellGroupDoc {
    max: [number | null, number | null];
    fitter: [number, number];
    sizeDelta: [number, number];
    control: [boolean, boolean];
    useScale: [boolean, boolean];
    scale: [number, number];
    pivot: [number, number];
    size: number;
    minSize: number;
    maxSize: number;
    bestFit: boolean;
    lineSpacing: number;
    alignment: number;
}

export type SpellClass = "single" | "wrapped" | "shrunk" | "overflow";

export interface SpellGroup {
    group: [number, number];
    text: [number, number];
    textPos: [number, number];
    fitted: Fitted;
    cls: SpellClass;
}

/** One spell group: the Text's preferred width at `m_FontSize` sizes the group (capped by the max width), the Text gets the group width back over its scale and its preferred height at that width (capped on a fitted axis by the max height), then renders wrapped with best fit inside that rect. */
export function spellGroup(doc: SpellGroupDoc, box: TextBox): SpellGroup {
    const [sx, sy] = [doc.useScale[0] ? doc.scale[0] : 1, doc.useScale[1] ? doc.scale[1] : 1];
    const prefW = preferredWidth(box.widthsAt(doc.size), box.chars);
    const fitW = maxSizePreferred(prefW * sx, doc.max[0]);
    const groupW = doc.fitter[0] === 2 ? fitW : doc.sizeDelta[0];
    const textW = doc.control[0] ? childSizes([{ min: 0, preferred: prefW, scale: doc.scale[0] }], { padding: [0, 0], spacing: 0, control: true, useScale: doc.useScale[0] }, groupW)[0] : prefW;
    const prefH = preferredHeight(box, doc.size, textW);
    const groupH = doc.fitter[1] === 2 ? maxSizePreferred(prefH * sy, doc.max[1]) : doc.sizeDelta[1];
    const textH = doc.control[1] ? Math.min(Math.max(groupH, 0), prefH) : prefH;
    const fitted = fitText(box, textW, textH, doc.size, doc.bestFit ? { min: doc.minSize, max: doc.maxSize } : null);
    const row = Math.floor(doc.alignment / 3);
    const surplus = groupH - textH * sy;
    const startY = surplus * (row / 2);
    const cls: SpellClass = !fitted.fits ? "overflow" : fitted.size !== doc.maxSize && doc.bestFit ? "shrunk" : fitted.lines.length > 1 ? "wrapped" : "single";
    return { group: [groupW, groupH], text: [textW, textH], textPos: [textW * doc.pivot[0] * sx, -startY - textH * (1 - doc.pivot[1]) * sy], fitted, cls };
}
