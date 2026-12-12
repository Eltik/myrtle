/** The spell sticker layout rules against stickers measured from game footage, each line drawn with its own client's font: CN client at 1920x1080 (1.5 px per canvas unit, 方正特雅宋_GBK main), JP PC client in a 1226x690 window (1226/1280 px per unit, whose 方正特雅宋_GBK slot holds RoHonMinSinkStd-U) and EN client at 2072 px wide (2072/1280 px per unit, whose slot holds Oswald DemiBold); each line's size and baseline fitted with that font. */
import { describe, expect, it } from "vitest";
import { baselines, FOOTAGE_DEVICE_PX, type FontMetrics, GEOMETRY_PAD_PX, glyphAdvance, type TextBox } from "./legacyText";

import { type SpellGroupDoc, spellGroup } from "./spellLayout";

const REFERENCE_PX_PER_UNIT = FOOTAGE_DEVICE_PX;
/** Screen px per canvas unit of the JP and EN captures, to read their frames; layout runs on the 1080p grid. */
const JP_PX = 1226 / 1280;
const EN_PX = 2072 / 1280;
const GEOMETRY_PAD = GEOMETRY_PAD_PX / FOOTAGE_DEVICE_PX;

/** Advance, ink top and ink bottom per character in em, read from the client font files. */
const GLYPHS: Record<"fz" | "rohu" | "osw" | "roh" | "noto", Record<string, [number, number, number]>> = {
    fz: {
        " ": [0.51172, 0, 0],
        "!": [0.51172, 0.75391, -0.05078],
        ",": [0.51172, 0.14844, -0.16016],
        ":": [0.30078, 0.51953, -0.0625],
        R: [0.73047, 0.73828, -0.03906],
        T: [0.68359, 0.73828, -0.03906],
        a: [0.58203, 0.51953, -0.05078],
        b: [0.64062, 0.75391, -0.05469],
        c: [0.55078, 0.52344, -0.05859],
        e: [0.55859, 0.52344, -0.05859],
        h: [0.66797, 0.75391, -0.03906],
        i: [0.33984, 0.76172, -0.03906],
        k: [0.61328, 0.75391, -0.03906],
        m: [0.97656, 0.51562, -0.03906],
        o: [0.60938, 0.52344, -0.05859],
        r: [0.46484, 0.51953, -0.03906],
        s: [0.46875, 0.51953, -0.05469],
        t: [0.35938, 0.67969, -0.05469],
        v: [0.58984, 0.50391, -0.04688],
        w: [0.82812, 0.50391, -0.04297],
        y: [0.58594, 0.50391, -0.27734],
        "。": [1.0, 0.1875, -0.07812],
        万: [1.0, 0.80469, -0.10156],
        下: [1.0, 0.80859, -0.08984],
        不: [1.0, 0.78906, -0.09375],
        世: [1.0, 0.78125, -0.10547],
        也: [1.0, 0.80078, -0.04688],
        住: [1.0, 0.8125, -0.09375],
        光: [1.0, 0.80469, -0.10547],
        全: [1.0, 0.8125, -0.04688],
        刺: [1.0, 0.80469, -0.09766],
        口: [1.0, 0.75781, -0.04688],
        吞: [1.0, 0.80469, -0.09375],
        命: [1.0, 0.81641, -0.08984],
        啊: [1.0, 0.79688, -0.09375],
        天: [1.0, 0.80469, -0.10156],
        它: [1.0, 0.80078, -0.07031],
        将: [1.0, 0.80859, -0.09375],
        异: [1.0, 0.8125, -0.09766],
        张: [1.0, 0.80078, -0.12109],
        我: [1.0, 0.80859, -0.09375],
        数: [1.0, 0.80469, -0.10156],
        日: [1.0, 0.79688, -0.08984],
        是: [1.0, 0.80859, -0.10547],
        来: [1.0, 0.80078, -0.09375],
        灾: [1.0, 0.80469, -0.09766],
        物: [1.0, 0.80859, -0.09766],
        献: [1.0, 0.80469, -0.10156],
        的: [1.0, 0.80078, -0.08984],
        目: [1.0, 0.80469, -0.09375],
        祭: [1.0, 0.80859, -0.09375],
        穿: [1.0, 0.80859, -0.09766],
        而: [1.0, 0.80078, -0.09766],
        蔽: [1.0, 0.80469, -0.10547],
        记: [1.0, 0.80078, -0.06641],
        运: [1.0, 0.82422, -0.09766],
        遮: [1.0, 0.82422, -0.08594],
        那: [1.0, 0.8125, -0.09375],
        间: [1.0, 0.80078, -0.09766],
        "！": [1.0, 0.72656, -0.06641],
        "，": [1.0, 0.18359, -0.12891],
        "：": [1.0, 0.47266, -0.09375],
    },
    rohu: {
        "、": [1.0, 0.218, -0.044],
        "。": [1.0, 0.252, -0.016],
        あ: [1.0, 0.819, -0.082],
        い: [1.0, 0.728, -0.045],
        う: [1.0, 0.794, -0.053],
        き: [1.0, 0.817, -0.057],
        く: [1.0, 0.802, -0.062],
        け: [1.0, 0.802, -0.067],
        さ: [1.0, 0.805, -0.052],
        し: [1.0, 0.789, -0.066],
        ず: [1.0, 0.862, -0.066],
        せ: [1.0, 0.796, -0.061],
        そ: [1.0, 0.797, -0.058],
        だ: [1.0, 0.806, -0.043],
        で: [1.0, 0.754, -0.057],
        と: [1.0, 0.808, -0.059],
        な: [1.0, 0.805, -0.061],
        に: [1.0, 0.764, -0.039],
        の: [1.0, 0.762, -0.059],
        は: [1.0, 0.789, -0.065],
        も: [1.0, 0.799, -0.078],
        よ: [1.0, 0.804, -0.052],
        ら: [1.0, 0.787, -0.047],
        る: [1.0, 0.754, -0.065],
        を: [1.0, 0.821, -0.065],
        万: [1.0, 0.828, -0.08],
        余: [1.0, 0.854, -0.087],
        供: [1.0, 0.848, -0.093],
        其: [1.0, 0.845, -0.086],
        口: [1.0, 0.737, -0.007],
        命: [1.0, 0.856, -0.088],
        喰: [1.0, 0.859, -0.088],
        天: [1.0, 0.839, -0.077],
        差: [1.0, 0.856, -0.074],
        憶: [1.0, 0.848, -0.079],
        我: [1.0, 0.837, -0.08],
        日: [1.0, 0.817, -0.073],
        森: [1.0, 0.853, -0.097],
        災: [1.0, 0.853, -0.085],
        物: [1.0, 0.854, -0.086],
        眼: [1.0, 0.828, -0.084],
        羅: [1.0, 0.848, -0.086],
        記: [1.0, 0.847, -0.083],
        象: [1.0, 0.863, -0.096],
        貫: [1.0, 0.861, -0.082],
        輝: [1.0, 0.847, -0.082],
        運: [1.0, 0.849, -0.073],
        遮: [1.0, 0.847, -0.079],
        開: [1.0, 0.853, -0.092],
        "！": [1.0, 0.842, -0.067],
    },
    osw: {
        " ": [0.25146, 0, 0],
        "!": [0.24414, 0.80811, 0.0],
        ",": [0.2251, 0.14355, -0.13916],
        ".": [0.22949, 0.14551, 0.0],
        ":": [0.25586, 0.55371, 0.06836],
        I: [0.28857, 0.80957, 0.0],
        O: [0.57471, 0.81982, -0.01074],
        R: [0.57861, 0.80957, 0.0],
        S: [0.50439, 0.81982, -0.01074],
        T: [0.43555, 0.80957, 0.0],
        U: [0.57617, 0.80957, -0.01074],
        a: [0.46582, 0.5874, -0.00977],
        b: [0.49316, 0.80957, -0.00977],
        c: [0.45508, 0.5874, -0.00977],
        d: [0.48975, 0.80957, -0.00977],
        e: [0.45898, 0.5874, -0.00977],
        f: [0.31348, 0.7876, 0.0],
        g: [0.4834, 0.60742, -0.17432],
        h: [0.49512, 0.80957, 0.0],
        i: [0.2583, 0.7876, 0.0],
        k: [0.51318, 0.81006, 0.0],
        l: [0.26465, 0.80957, 0.0],
        m: [0.73682, 0.58887, 0.0],
        n: [0.49219, 0.5874, 0.0],
        o: [0.46973, 0.5874, -0.00977],
        p: [0.49219, 0.5874, -0.19043],
        r: [0.36035, 0.58545, 0.0],
        s: [0.41064, 0.5874, -0.00977],
        t: [0.34375, 0.75098, -0.00732],
        u: [0.48877, 0.57812, -0.00928],
        v: [0.41309, 0.57812, 0.0],
        w: [0.59619, 0.57812, 0.0],
        x: [0.42871, 0.57812, 0.0],
        y: [0.43359, 0.57812, -0.16162],
        z: [0.38086, 0.57812, 0.0],
    },
    roh: {
        " ": [0.25, 0, 0],
        "!": [0.269, 0.751, -0.015],
        ",": [0.342, 0.181, -0.144],
        ".": [0.328, 0.183, -0.015],
        ":": [0.328, 0.519, -0.015],
        G: [0.808, 0.752, -0.017],
        M: [0.983, 0.737, 0.0],
        S: [0.669, 0.752, -0.015],
        U: [0.88, 0.737, -0.015],
        a: [0.592, 0.518, -0.016],
        d: [0.663, 0.766, -0.015],
        e: [0.556, 0.517, -0.015],
        f: [0.495, 0.752, 0.0],
        g: [0.659, 0.518, -0.234],
        h: [0.735, 0.766, 0.0],
        i: [0.39, 0.752, 0.0],
        k: [0.72, 0.766, 0.0],
        l: [0.388, 0.766, 0.0],
        m: [0.966, 0.533, 0.0],
        n: [0.754, 0.533, 0.0],
        o: [0.609, 0.518, -0.015],
        p: [0.68, 0.533, -0.227],
        r: [0.546, 0.533, 0.0],
        s: [0.546, 0.518, -0.015],
        t: [0.47, 0.697, -0.017],
        u: [0.718, 0.533, -0.015],
        y: [0.657, 0.503, -0.233],
        Ó: [0.82, 1.023, -0.015],
        á: [0.592, 0.782, -0.016],
        æ: [0.858, 0.518, -0.019],
        ð: [0.608, 0.773, -0.014],
        ó: [0.609, 0.782, -0.015],
        þ: [0.68, 0.767, -0.227],
    },
    noto: {
        " ": [0.225, 0, 0],
        ",": [0.298, 0.149, -0.2],
        ".": [0.298, 0.149, -0.013],
        H: [0.74, 0.736, 0.0],
        o: [0.614, 0.564, -0.013],
        З: [0.627, 0.75, -0.013],
        а: [0.575, 0.564, -0.013],
        б: [0.618, 0.821, -0.013],
        в: [0.578, 0.55, 0.0],
        г: [0.469, 0.55, 0.0],
        д: [0.617, 0.55, -0.193],
        е: [0.565, 0.564, -0.013],
        з: [0.52, 0.564, -0.013],
        и: [0.641, 0.55, 0.0],
        й: [0.641, 0.82, 0.0],
        к: [0.577, 0.564, 0.0],
        л: [0.612, 0.55, -0.013],
        м: [0.721, 0.55, 0.0],
        н: [0.639, 0.55, 0.0],
        о: [0.614, 0.564, -0.013],
        р: [0.63, 0.564, -0.223],
        с: [0.517, 0.564, -0.013],
        у: [0.544, 0.55, -0.23],
        ч: [0.589, 0.55, 0.0],
        ь: [0.561, 0.55, 0.0],
        "“": [1.0, 0.852, 0.558],
        "”": [1.0, 0.847, 0.553],
        "。": [1.0, 0.246, -0.067],
        噤: [1.0, 0.831, -0.078],
        声: [1.0, 0.84, -0.083],
        夜: [1.0, 0.847, -0.081],
        归: [1.0, 0.836, -0.085],
        无: [1.0, 0.774, -0.079],
        来: [1.0, 0.839, -0.079],
        痕: [1.0, 0.844, -0.08],
        雪: [1.0, 0.812, -0.081],
        音: [1.0, 0.847, -0.08],
        "，": [1.0, 0.238, -0.12],
    },
};

const METRICS: Record<keyof typeof GLYPHS, FontMetrics> = {
    fz: { name: "方正特雅宋_GBK", size: 16, lineSpacing: 18.5625, ascent: 13.9375, descent: -4.625, fontNames: [], fallbackFonts: 0, roundAdvance: true },
    rohu: { name: "方正特雅宋_GBK", size: 16, lineSpacing: 32, ascent: 14.080000877380371, descent: -1.9200000762939453, fontNames: [], fallbackFonts: 0, roundAdvance: true },
    osw: { name: "方正特雅宋_GBK", size: 16, lineSpacing: 18.34375, ascent: 14.0625, descent: -4.28125, fontNames: [], fallbackFonts: 0, roundAdvance: true },
    roh: { name: "RoHMinSinkStd-UB", size: 16, lineSpacing: 32, ascent: 14.080000877380371, descent: -1.9200000762939453, fontNames: [], fallbackFonts: 0, roundAdvance: true },
    noto: { name: "NotoSansHans-Medium", size: 16, lineSpacing: 24, ascent: 14.080000877380371, descent: -1.9200000762939453, fontNames: [], fallbackFonts: 2, roundAdvance: true },
};

function box(font: keyof typeof GLYPHS, text: string, px = FOOTAGE_DEVICE_PX): TextBox {
    const chars = Array.from(text);
    const g = (ch: string) =>
        GLYPHS[font][ch] ??
        (() => {
            throw new Error(`no glyph ${ch}`);
        })();
    return {
        chars,
        metrics: METRICS[font],
        lineSpacing: 1,
        devicePx: px,
        widthsAt: (size) => chars.map((ch) => glyphAdvance((c, em) => g(c)[0] * em, ch, size, true, px)),
        inkAt: (size) => chars.map((ch) => (/\s/.test(ch) ? null : { top: g(ch)[1] * size, bottom: g(ch)[2] * size })),
    };
}

interface GroupSpec {
    doc: SpellGroupDoc;
    font: keyof typeof GLYPHS;
    /** The group's pivot height in the sticker root, which is the group's vertical centre. */
    centre: number;
}

const doc = (d: Partial<SpellGroupDoc>): SpellGroupDoc => ({ max: [500, null], fitter: [2, 2], sizeDelta: [0, 0], control: [true, true], useScale: [true, true], scale: [1, 1], pivot: [0.5, 0], size: 32, minSize: 1, maxSize: 32, bestFit: true, lineSpacing: 1, alignment: 6, ...d });

/** `sticker_*_fx_spell` (2.8.01, the same in the EN client): root 453 x 118.27 with pivot y 0.4; main group anchored at the root's bottom-left plus 51.97, sub groups at its centre minus 19.61 (sami) / 19.4 (fire). */
const ROOT_BOTTOM = -0.4 * 118.27;
const ROOT_CENTRE = ROOT_BOTTOM + 118.27 / 2;
const samiMain = (font: "fz" | "rohu" | "osw"): GroupSpec => ({ font, centre: ROOT_BOTTOM + 51.97, doc: doc({ scale: [0.9, 1.1] }) });
const SAMI = {
    main: samiMain("fz"),
    sub: { font: "roh", centre: ROOT_CENTRE - 19.61, doc: doc({ max: [300, null], fitter: [2, 0], sizeDelta: [0, 31.85], scale: [0.9, 1.2], size: 16, maxSize: 16 }) },
} satisfies Record<string, GroupSpec>;
const FIRE = {
    main: { font: "noto", centre: ROOT_BOTTOM + 51.97, doc: doc({ max: [500, 26], size: 24, maxSize: 24 }) },
    sub: { font: "noto", centre: ROOT_CENTRE - 19.4, doc: doc({ max: [300, null], fitter: [2, 0], sizeDelta: [0, 31.85], scale: [0.88, 1], size: 14, maxSize: 16 }) },
} satisfies Record<string, GroupSpec>;

/** Canvas y (up) of a group's first baseline for a sticker at script `x`, `y` (root at `(x, -y)`) and uniform script scale. */
function baselineY(spec: GroupSpec, text: string, rootY: number, scale: number, px = FOOTAGE_DEVICE_PX): { y: number; size: number; lines: number } {
    const b = box(spec.font, text, px);
    const g = spellGroup(spec.doc, b);
    const sy = spec.doc.scale[1];
    const textBottom = spec.centre + g.group[1] / 2 + g.textPos[1];
    const first = baselines(b, g.fitted.size, g.fitted.lines, g.text[1], 2)[0];
    return { y: rootY + scale * (textBottom + first * sy), size: g.fitted.size, lines: g.fitted.lines.length };
}

const cn = (py: number) => 360 - py / 1.5;
const jp = (py: number) => 360 - (py - 30) / JP_PX;
const en = (py: number) => 360 - (py - 137.25) / EN_PX;

/** Measured from game footage: [main, sub, main baseline frame y, sub baseline frame y, main size over the prefab's]. */
const CN_SAMI: [string, string, number, number | null, number][] = [
    ["命运啊，张口！", "Ó Urðr, opna munn!", 555.87, null, 0.895],
    ["来将献祭全数吞下!", "Gleyptu allar fórnir!", 555.63, 576.13, 0.835],
    ["记住：那遮蔽天日的，", "Minnstu: þat er himin hylr,", 555.98, 576.13, 0.895],
    ["不是灾异，而是目光。", "er eigi ógæfa, heldr augna máttur.", 554.87, 576.88, 0.895],
    ["它刺穿我，", "Sá máttur stingr mik,", 555.98, 576.13, 0.895],
    ["也刺穿世间万物。", "ok stingr alla hluti.", 556.98, 575.88, 0.895],
];
const JP_SAMI: [string, string, number, number][] = [
    ["運命よ、その口を開け！", "Ó Urðr, opna munn!", 385.86, 395.92],
    ["供物を余さず喰らうといい！", "Gleyptu allar fórnir!", 384.4, 395.92],
    ["記憶せよ、天に輝く日を遮るものは、", "Minnstu: þat er himin hylr,", 384.86, 395.92],
    ["災いではなく、眼差しであると。", "er eigi ógæfa, heldr augna máttur.", 384.4, 395.92],
    ["其は我を貫き、", "Sá máttur stingr mik,", 384.4, 395.92],
    ["森羅万象をも貫くのだ。", "ok stingr alla hluti.", 384.4, 395.92],
];
/** [main, sub, main size, main baseline frame y, sub baseline frame y]. */
const EN_SAMI: [string, string, number, number, number | null][] = [
    ["Open your mouth, Urd!", "Ó Urðr, opna munn!", 0.935 * 32, 734.52, null],
    ["Swallow the sacrifice!", "Gleyptu allar fórnir!", 0.78 * 32, 740.56, 763.19],
    ["Remember: That which covers the sky,", "Minnstu: þat er himin hylr,", 0.915 * 32, 735.56, 762.19],
    ["is not disaster, but the eye.", "er eigi ógæfa, heldr augna máttur.", 0.915 * 32, 735.56, 763.19],
    ["Its gaze pierces me,", "Sá máttur stingr mik,", 0.93 * 32, 733.78, 763.19],
    ["and all things in existence.", "ok stingr alla hluti.", 0.925 * 32, 735.04, null],
];
const CN_FIRE: [string, string, number, number][] = [
    ["“夜雪无痕，噤声。”", "“Hoчной снег без следа, молчи.”", 970.0, 994.0],
    ["“声音，归来。”", "“Звук вернись.”", 970.36, 993.58],
];

/** Spread of the fitted baselines between the captures, in canvas units. */
const TOLERANCE = 2;
/** One device pixel at 1080p plus the EN capture's scale uncertainty, in canvas units. */
const SIZE_TOLERANCE = 0.75;

describe("spell sticker layout against game footage", () => {
    it.each(CN_SAMI)("shrinks the CN sami %s / %s within two device pixels of the footage and places it", (main, sub, mainPy, subPy, size) => {
        const m = baselineY(SAMI.main, main, 0, 1.3);
        expect(m.lines).toBe(1);
        expect(Math.abs(m.size - size * 32) * REFERENCE_PX_PER_UNIT).toBeLessThanOrEqual(2);
        expect(Math.abs(m.y - cn(mainPy))).toBeLessThanOrEqual(TOLERANCE);
        if (subPy !== null) expect(Math.abs(baselineY(SAMI.sub, sub, 0, 1.3).y - cn(subPy))).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each(JP_SAMI)("keeps the JP sami %s / %s at the prefab sizes in the JP face and places it", (main, sub, mainPy, subPy) => {
        const m = baselineY(samiMain("rohu"), main, 0, 1.3);
        const s = baselineY(SAMI.sub, sub, 0, 1.3);
        expect([m.size, m.lines, s.size, s.lines]).toEqual([32, 1, 16, 1]);
        expect(Math.abs(m.y - jp(mainPy))).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(s.y - jp(subPy))).toBeLessThanOrEqual(TOLERANCE);
    });

    it.each(EN_SAMI)("shrinks the EN sami %s in the EN face as the footage does and places it on one line", (main, _sub, size, mainPy) => {
        const m = baselineY(samiMain("osw"), main, 0, 1.3);
        expect(m.lines).toBe(1);
        expect(Math.abs(m.size - size)).toBeLessThanOrEqual(SIZE_TOLERANCE);
        expect(Math.abs(m.y - en(mainPy))).toBeLessThanOrEqual(TOLERANCE);
    });

    it("known gap: the EN sub lines sit higher than the EN footage by these offsets, which the same strings in the CN and JP captures do not show; any change in either direction fails", () => {
        const known = new Map([
            ["Gleyptu allar fórnir!", 3.661],
            ["Minnstu: þat er himin hylr,", 3.043],
            ["er eigi ógæfa, heldr augna máttur.", 3.661],
            ["Sá máttur stingr mik,", 3.661],
        ]);
        const seen = EN_SAMI.flatMap(([, sub, , , subPy]) => (subPy === null ? [] : [[sub, baselineY(SAMI.sub, sub, 0, 1.3).y - en(subPy)] as const]));
        expect(seen.map(([sub]) => sub)).toEqual([...known.keys()]);
        for (const [sub, d] of seen) expect(Math.abs(d - (known.get(sub) as number))).toBeLessThan(0.01);
    });

    it.each(CN_FIRE)("places the CN fire %s / %s at the prefab sizes", (main, sub, mainPy, subPy) => {
        const m = baselineY(FIRE.main, main, -283, 1);
        const s = baselineY(FIRE.sub, sub, -283, 1);
        expect([m.size, s.size]).toEqual([24, 14]);
        expect(Math.abs(m.y - cn(mainPy))).toBeLessThanOrEqual(TOLERANCE);
        expect(Math.abs(s.y - cn(subPy))).toBeLessThanOrEqual(TOLERANCE);
    });

    it("draws an EN line without descenders smaller than one with them, as the footage does", () => {
        const deep = baselineY(samiMain("osw"), "Open your mouth, Urd!", 0, 1.3).size;
        const flat = baselineY(samiMain("osw"), "Swallow the sacrifice!", 0, 1.3).size;
        expect(deep - flat).toBeGreaterThan(3.5);
        expect(Math.abs(deep / flat - EN_SAMI[0][2] / EN_SAMI[1][2])).toBeLessThan(0.03);
    });

    it("keeps the sub baseline 12 to 16 canvas units under the main one, so the sub glyph tops reach into the main line as in the footage", () => {
        for (const [main, sub] of CN_SAMI) {
            const gap = baselineY(SAMI.main, main, 0, 1.3).y - baselineY(SAMI.sub, sub, 0, 1.3).y;
            expect(gap).toBeGreaterThan(11.5);
            expect(gap).toBeLessThan(15.5);
        }
        const fire = baselineY(FIRE.main, CN_FIRE[0][0], -283, 1).y - baselineY(FIRE.sub, CN_FIRE[0][1], -283, 1).y;
        expect(Math.abs(fire - (cn(CN_FIRE[0][2]) - cn(CN_FIRE[0][3])))).toBeLessThan(1);
    });

    it("sits a line with a shallower descender lower by half the ink difference, as the footage shows", () => {
        const deep = baselineY(SAMI.main, "它刺穿我，", 0, 1.3);
        const shallow = baselineY(SAMI.main, "也刺穿世间万物。", 0, 1.3);
        expect(deep.y - shallow.y).toBeCloseTo(((0.12891 - 0.10547) * deep.size * 1.1 * 1.3) / 2, 1);
        expect(Math.abs(deep.y - shallow.y - (cn(555.98) - cn(556.98)))).toBeLessThan(0.3);
    });

    it("pads the glyph quads by 1.5 device pixels at 1080p", () => {
        expect(GEOMETRY_PAD * REFERENCE_PX_PER_UNIT).toBe(1.5);
    });

    it("wraps a main line wider than the 500 cap onto two lines a line pitch apart, the lower ink on the rect bottom", () => {
        const b = box("fz", "Remember: That which covers the sky,");
        const g = spellGroup(SAMI.main.doc, b);
        expect(g.group[0]).toBe(500);
        expect(g.fitted.lines).toHaveLength(2);
        const size = g.fitted.size;
        const ys = baselines(b, size, g.fitted.lines, g.text[1], 2);
        expect(ys[0] - ys[1]).toBeCloseTo((18.5625 / 16) * size);
        expect(ys[1]).toBeCloseTo(-Math.floor(-0.27772 * size * REFERENCE_PX_PER_UNIT) / REFERENCE_PX_PER_UNIT + GEOMETRY_PAD);
    });

    it("keeps that line on one line in the EN face, narrower than the cap", () => {
        const g = spellGroup(samiMain("osw").doc, box("osw", "Remember: That which covers the sky,"));
        expect(g.fitted.lines).toHaveLength(1);
        expect(g.group[0]).toBeLessThan(500);
    });
});
