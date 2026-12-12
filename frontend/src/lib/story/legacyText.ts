/** Unity's legacy `TextGenerator` as the spell sticker Texts use it (`alignByGeometry` on): advances, word wrap, best fit and line placement, over measured glyph advances and ink. */

export interface FontMetrics {
    name: string;
    size: number;
    lineSpacing: number;
    ascent: number;
    descent: number;
    fontNames: string[];
    fallbackFonts: number;
    roundAdvance: boolean;
    cmap?: [number, number][];
}

/** Whether the font itself has a glyph for `ch`: Unity would otherwise draw it from `m_FallbackFonts` or the OS font list, which the reader cannot reproduce. */
export function covers(m: FontMetrics, ch: string): boolean {
    const runs = m.cmap;
    const cp = ch.codePointAt(0);
    if (!runs || cp === undefined) return false;
    let lo = 0;
    let hi = runs.length - 1;
    while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (cp < runs[mid][0]) hi = mid - 1;
        else if (cp > runs[mid][1]) lo = mid + 1;
        else return true;
    }
    return false;
}

export type Advance = (ch: string, px: number) => number;

/** FreeType's synthetic oblique (`FT_GlyphSlot_Oblique`, /), which a dynamic font without an italic face gets for `FontStyle.Italic`: x += k * y about the baseline. */
export const ITALIC_SHEAR = 0x0366a / 0x10000;

export const FOOTAGE_DEVICE_PX = 1.5;

/** The generator rasterises dynamic font glyphs at device pixels, so advances round to whole device pixels: `devicePx` per canvas unit. */
export function glyphAdvance(advance: Advance, ch: string, px: number, round: boolean, devicePx: number): number {
    const a = advance(ch, px);
    return round ? Math.round(a * devicePx) / devicePx : a;
}

export function lineHeight(m: FontMetrics, size: number, spacing = 1): number {
    return (((m.ascent - m.descent) * size) / m.size) * spacing;
}

export function ascentAt(m: FontMetrics, size: number): number {
    return (m.ascent * size) / m.size;
}

export interface Line {
    start: number;
    end: number;
    width: number;
}

const SPACE = /\s/;

export function wrapLines(chars: readonly string[], widths: readonly number[], maxWidth: number | null): Line[] {
    const lines: Line[] = [];
    let start = 0;
    let i = 0;
    let width = 0;
    let lastSpace = -1;
    const trimmed = (s: number, e: number): number => {
        let w = 0;
        let k = e;
        while (k > s && SPACE.test(chars[k - 1]) && chars[k - 1] !== "\n") k--;
        for (let j = s; j < k; j++) w += widths[j];
        return w;
    };
    while (i < chars.length) {
        const ch = chars[i];
        if (ch === "\n") {
            lines.push({ start, end: i, width: trimmed(start, i) });
            i += 1;
            start = i;
            width = 0;
            lastSpace = -1;
            continue;
        }
        const w = widths[i];
        if (maxWidth !== null && i > start && width + w > maxWidth + 1e-4) {
            if (SPACE.test(ch)) {
                lines.push({ start, end: i, width: trimmed(start, i) });
                i += 1;
            } else if (lastSpace >= start) {
                lines.push({ start, end: lastSpace + 1, width: trimmed(start, lastSpace + 1) });
                i = lastSpace + 1;
            } else lines.push({ start, end: i, width: trimmed(start, i) });
            start = i;
            width = 0;
            lastSpace = -1;
            continue;
        }
        if (SPACE.test(ch)) lastSpace = i;
        width += w;
        i += 1;
    }
    lines.push({ start, end: chars.length, width: trimmed(start, chars.length) });
    return lines;
}

export function preferredWidth(widths: readonly number[], chars: readonly string[]): number {
    return Math.max(0, ...wrapLines(chars, widths, null).map((l) => l.width));
}

export interface Ink {
    top: number;
    bottom: number;
}

export interface TextBox {
    chars: readonly string[];
    widthsAt: (size: number) => number[];
    inkAt: (size: number) => (Ink | null)[];
    metrics: FontMetrics;
    lineSpacing: number;
    devicePx: number;
}

export interface Fitted {
    size: number;
    lines: Line[];
    fits: boolean;
}

/** Padding of the generated glyph quads around their bitmaps in device pixels, fitted to CN, JP and EN footage of both prefab styles at 1080p only. */
export const GEOMETRY_PAD_PX = 1.5;

export function geometryBlock(box: TextBox, size: number, lines: readonly Line[]): Ink | null {
    const inks = box.inkAt(size);
    const pitch = lineHeight(box.metrics, size, box.lineSpacing);
    const k = box.devicePx;
    let top = Number.NEGATIVE_INFINITY;
    let bottom = Number.POSITIVE_INFINITY;
    lines.forEach((line, i) => {
        for (let j = line.start; j < line.end; j++) {
            const ink = inks[j];
            if (!ink) continue;
            top = Math.max(top, Math.ceil(ink.top * k - 1e-6) / k - i * pitch);
            bottom = Math.min(bottom, Math.floor(ink.bottom * k + 1e-6) / k - i * pitch);
        }
    });
    return top < bottom ? null : { top: top + GEOMETRY_PAD_PX / k, bottom: bottom - GEOMETRY_PAD_PX / k };
}

function blockHeight(box: TextBox, size: number, lines: readonly Line[]): number {
    const g = geometryBlock(box, size, lines);
    return g ? g.top - g.bottom : 0;
}

function fitsAt(box: TextBox, size: number, w: number, h: number): Fitted {
    const widths = box.widthsAt(size);
    const lines = wrapLines(box.chars, widths, w);
    return { size, lines, fits: blockHeight(box, size, lines) <= h + 1e-4 && lines.every((l) => l.width <= w + 1e-4) };
}

export function metricHeight(box: TextBox, size: number, n: number): number {
    const m = box.metrics;
    return ((m.ascent - m.descent) * size) / m.size + (n - 1) * lineHeight(m, size, box.lineSpacing);
}

function bestFitsAt(box: TextBox, size: number, w: number, h: number): Fitted {
    const lines = wrapLines(box.chars, box.widthsAt(size), w);
    return { size, lines, fits: metricHeight(box, size, lines.length) <= h + 1e-4 && lines.every((l) => l.width <= w + 1e-4) };
}

export function preferredHeight(box: TextBox, size: number, w: number): number {
    return blockHeight(box, size, wrapLines(box.chars, box.widthsAt(size), w));
}

/** The size and lines a wrapped, truncating Text renders with in a `w` x `h` rect: `resizeTextForBestFit` takes the largest whole device pixel size from `maxSize` down to `minSize` whose lines fit by the font's line metrics (ascent to descent, plus a pitch per extra line, within `h`; each line within `w`), else `size` as set.
 * The rect's height is the quad height `preferredHeight` gave, so a font whose ascent-to-descent span is taller than its ink (方正特雅宋_GBK, 1.16 em) shrinks a single line while one whose span is 1 em (the JP client's face) keeps the prefab size. */
export function fitText(box: TextBox, w: number, h: number, size: number, bestFit: { min: number; max: number } | null): Fitted {
    if (!bestFit) return fitsAt(box, size, w, h);
    const k = box.devicePx;
    const min = Math.floor(bestFit.min * k);
    for (let px = Math.floor(bestFit.max * k); px >= min; px--) {
        const f = bestFitsAt(box, px / k, w, h);
        if (f.fits) return f;
    }
    return bestFitsAt(box, min / k, w, h);
}

/** Baselines of `lines` in a rect of height `h` (y up from its bottom) for `TextAnchor` row `row` (0 upper, 1 middle, 2 lower), aligned by geometry: the glyph quad block's bottom, centre or top meets the rect's, lines a pitch apart. */
export function baselines(box: TextBox, size: number, lines: readonly Line[], h: number, row: number): number[] {
    const g = geometryBlock(box, size, lines) ?? { top: ascentAt(box.metrics, size), bottom: (box.metrics.descent * size) / box.metrics.size };
    const first = row === 0 ? h - g.top : row === 1 ? (h - g.top - g.bottom) / 2 : -g.bottom;
    const pitch = lineHeight(box.metrics, size, box.lineSpacing);
    return lines.map((_, i) => first - i * pitch);
}
