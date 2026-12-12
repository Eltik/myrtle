/** What a `[spellsticker]` needs to draw through its exported prefab: the fonts, the text runs and each group's layout inputs. */
import type { StoryAssets } from "#/types/generated/StoryAssets";
import type { Spell, SpellStyle } from "./displays";
import type { FontMetrics, Ink, TextBox } from "./legacyText";
import { glyphAdvance } from "./legacyText";
import type { SpellGroupDoc } from "./spellLayout";
import type { TextNode } from "./text";
import type { UiDoc, UiNode } from "./uiPrefab";

/** `DynFontLoader._fontName` of `text_spell_main` and `text_spell_sub` per style (2.8.01 prefabs). */
const SPELL_STYLE_FONTS: Record<SpellStyle, readonly string[]> = { sami: ["方正特雅宋_GBK", "RoHMinSinkStd-UB"], fire: ["NotoSansHans-Medium"] };

interface SpellText {
    font: string | null;
    size: number;
    minSize: number;
    maxSize: number;
    bestFit: boolean;
    style: number;
    alignment: number;
    alignByGeometry: boolean;
    lineSpacing: number;
    richText: boolean;
    hOverflow: number;
    vOverflow: number;
    color: [number, number, number, number];
}

interface SpellNode extends UiNode {
    text?: SpellText;
    layoutGroup?: { padding: number[]; spacing: number; childAlignment: number; control: [boolean, boolean]; forceExpand: [boolean, boolean]; useScale: [boolean, boolean]; reverse: boolean };
    fitter?: [number, number];
    layoutElement?: { ignore: boolean; max?: [number | null, number | null]; min?: number[]; preferred?: number[]; flexible?: number[]; priority?: number };
    stencil?: { read: number; write: number; comp: number; op: number; colorMask: number };
}

export interface SpellDoc extends UiDoc {
    nodes: SpellNode[];
}

interface SpellRun {
    ch: string;
    color: string | null;
}

/** The characters of one piece with their colours; `null` when the piece uses a tag this renderer does not reproduce (`<b>`, `<i>`, `<u>`). */
export function spellRuns(plain: string, rich: readonly TextNode[] | undefined): SpellRun[] | null {
    if (!rich) return Array.from(plain, (ch) => ({ ch, color: null }));
    const out: SpellRun[] = [];
    const walk = (nodes: readonly TextNode[], color: string | null): boolean =>
        nodes.every((n) => {
            if (n.kind === "text") {
                for (const ch of n.value) out.push({ ch, color });
                return true;
            }
            if (n.kind === "color") return walk(n.children, n.color);
            return false;
        });
    if (!walk(rich, null)) return null;
    while (out.length > 0 && /\s/.test(out[0].ch)) out.shift();
    while (out.length > 0 && /\s/.test(out[out.length - 1].ch)) out.pop();
    return out.map((r) => r.ch).join("") === plain ? out : null;
}

export function spellDrawable(assets: Pick<StoryAssets, "uiPrefabs" | "fonts">, spell: Spell): boolean {
    if (!assets.uiPrefabs?.[`spellsticker:${spell.style}`]) return false;
    if (!SPELL_STYLE_FONTS[spell.style].every((f) => assets.fonts?.[f])) return false;
    return spellRuns(spell.main, spell.mainRich) !== null && spellRuns(spell.sub, spell.subRich) !== null;
}

export interface SpellGroupPlan {
    group: number;
    text: number;
    runs: SpellRun[];
    doc: SpellGroupDoc;
    node: SpellText;
}

/** The two Text nodes in `GetComponentsInChildren<Text>(true)` order (main, sub) with their groups, when each group is a single-Text horizontal layout the layout functions reproduce. */
export function spellGroups(doc: SpellDoc, pieces: readonly SpellRun[][]): SpellGroupPlan[] | null {
    const texts = doc.nodes.flatMap((n, i) => (n.text ? [i] : []));
    if (texts.length !== pieces.length) return null;
    const plans: SpellGroupPlan[] = [];
    for (const [k, t] of texts.entries()) {
        const n = doc.nodes[t];
        const g = n.parent;
        const gn = g === null ? undefined : doc.nodes[g];
        const lg = gn?.layoutGroup;
        const tx = n.text;
        if (g === null || !gn || !lg || !gn.fitter || !tx) return null;
        const siblings = doc.nodes.filter((s, i) => s.parent === g && i !== t);
        if (!siblings.every((s) => s.layoutElement?.ignore === true)) return null;
        const own = gn.layoutElement;
        if (own && ([own.min, own.preferred, own.flexible].some((v) => v?.some((x) => x >= 0)) || (own.priority ?? 1) !== 1)) return null;
        if (lg.padding.some((p) => p !== 0) || lg.reverse || lg.forceExpand.some(Boolean) || !lg.control.every(Boolean)) return null;
        if (gn.anchorMin.some((v, i) => v !== gn.anchorMax[i]) || tx.hOverflow !== 0 || tx.vOverflow !== 0) return null;
        plans.push({
            group: g,
            text: t,
            runs: pieces[k],
            node: tx,
            doc: {
                max: gn.layoutElement?.max ?? [null, null],
                fitter: gn.fitter,
                sizeDelta: gn.sizeDelta,
                control: lg.control,
                useScale: lg.useScale,
                scale: [n.scale[0], n.scale[1]],
                pivot: n.pivot,
                size: tx.size,
                minSize: tx.minSize,
                maxSize: tx.maxSize,
                bestFit: tx.bestFit,
                lineSpacing: tx.lineSpacing,
                alignment: tx.alignment,
            },
        });
    }
    return plans;
}

export function spellBox(plan: SpellGroupPlan, metrics: FontMetrics, advance: (ch: string, px: number) => number, ink: (ch: string, px: number) => Ink | null, devicePx: number): TextBox {
    const chars = plan.runs.map((r) => r.ch);
    return {
        chars,
        metrics,
        lineSpacing: plan.node.lineSpacing,
        devicePx,
        widthsAt: (size) => chars.map((ch) => glyphAdvance(advance, ch, size, metrics.roundAdvance, devicePx)),
        inkAt: (size) => chars.map((ch) => (/\s/.test(ch) ? null : ink(ch, size))),
    };
}

export interface StencilState {
    ref: number;
    comp: number;
    op: number;
    read: number;
    write: number;
    colorMask: number;
}

/** `UIStencilComponent.GetModifiedMaterial` (2.8.01 `Status.ReloadMaterial`): `StencilMaterial.Add(base, MASK_ALL = 255, ConvertStencilOp(_opt), ConvertStenilComp(_comp), _colorMask, _readChannel, _writeChannel)`; ALWAYS 0, EQUAL 1, NOT_EQUAL 2 map to 8, 3, 6, and KEEP 0, CLEAR 1, SET 2, INVERT 3 to 0, 1, 2, 5. */
export function uiStencilState(s: { read: number; write: number; comp: number; op: number; colorMask: number }): StencilState {
    const comp = s.comp === 1 ? 3 : s.comp === 2 ? 6 : 8;
    const op = [0, 1, 2, 5][s.op] ?? 0;
    return { ref: 255, comp, op, read: s.read, write: s.write, colorMask: s.colorMask };
}

/** `StencilMaterial.Add` turns on `UNITY_UI_ALPHACLIP` for any op other than Keep with a write mask. */
export function stencilAlphaClips(s: StencilState): boolean {
    return s.op !== 0 && s.write > 0;
}

export function materialStencil(floats: Readonly<Record<string, number>>): StencilState | null {
    const s = { ref: floats._Stencil ?? 0, comp: floats._StencilComp ?? 8, op: floats._StencilOp ?? 0, read: floats._StencilReadMask ?? 255, write: floats._StencilWriteMask ?? 255, colorMask: floats._ColorMask ?? 15 };
    return s.comp === 8 && s.op === 0 ? null : s;
}

/** The running engine's `unhandledKinds`, where draw-time losses are counted: a sticker that falls back as `spellsticker:prefab`, a refused WebGL context as `webgl:*-refused`. */
export const spellFallbackSink: { kinds: Record<string, number> | null } = { kinds: null };

export function countReaderUnhandled(kind: string): void {
    const k = spellFallbackSink.kinds;
    if (k) k[kind] = (k[kind] ?? 0) + 1;
}

export function countSpellFallback(): void {
    countReaderUnhandled("spellsticker:prefab");
}
