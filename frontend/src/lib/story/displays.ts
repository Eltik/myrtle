/**
 * The overlays the AVG displayable manager and the camera effect own beside
 * the classic panels: `[avgdisplay]` pictures, `[spellsticker]` incantations
 * and the `Chaos` camera effect. `animtext.ts` holds the location stamp, which
 * the same manager loads.
 */

import type { CharacterSprite } from "#/types/generated/CharacterSprite";
import type { StoryCommand } from "#/types/generated/StoryCommand";
import { bool, int, num } from "./args";
import { clamp01 } from "./num";
import { parseStoryText, plainStoryText, substitute, type TextNode } from "./text";

export type DisplaySlot = "bgover" | "charover" | "cgover";

const DISPLAY_SLOTS: readonly DisplaySlot[] = ["bgover", "charover", "cgover"];

export interface Display {
    id: string;
    name: string;
    url: string;
    slot: DisplaySlot;
    layer: number;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    alpha: number;
    w?: number;
    h?: number;
    seq: number;
    alphaSec?: number;
}

/** `GenSlotFromRaw`: `Int32.TryParse` first (1 bgover, 2 charover, 3 cgover), then the exact aliases. */
export function slotOfDisplay(raw: string | undefined): DisplaySlot | undefined {
    const v = raw ?? "";
    if (/^\s*[+-]?\d+\s*$/.test(v)) return DISPLAY_SLOTS[Number(v) - 1];
    return DISPLAY_SLOTS.find((s) => s === v);
}

const DISPLAY_FADE_DEFAULT = 0.1;

export function displayTween<T extends Pick<Display, "x" | "y" | "scaleX" | "scaleY" | "alpha">>(a: StoryCommand["args"], base: T): { from: T; to: T; fadeSec: number } {
    const fades = a.afrom !== undefined || a.ato !== undefined;
    const alphaFrom = fades ? clamp01(num(a.afrom, 1)) : base.alpha;
    const alphaTo = fades ? clamp01(num(a.ato, 0)) : base.alpha;
    const from: T = { ...base, x: num(a.x, base.x), y: num(a.y, base.y), scaleX: num(a.scalex, base.scaleX), scaleY: num(a.scaley, base.scaleY), alpha: alphaFrom };
    const to: T = { ...from, x: num(a.xto, from.x), y: num(a.yto, from.y), scaleX: num(a.scalexto, from.scaleX), scaleY: num(a.scaleyto, from.scaleY), alpha: alphaTo };
    const fadeSec = fades && alphaFrom !== alphaTo ? Math.max(0, num(a.duration, DISPLAY_FADE_DEFAULT)) : 0;
    return { from, to, fadeSec };
}

export interface AnimatedKv {
    id: string;
    name: string;
    slot: DisplaySlot;
    layer: number;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    alpha: number;
    seq: number;
    entry?: KvEntry;
}

/** `AVGAnimatedKV.PlayEntry(index, from, to, duration)`: `DOTween.To` with no `SetEase`, so DOTween's default ease (OutQuad); the command's `ease` key reaches only the place and scale features. */
interface KvEntry {
    index: number;
    from: number;
    to: number;
    sec: number;
    ease: string;
    seq: number;
}

const KV_ENTRY_EASE = "OutQuad";

export function kvEntryFrom(a: StoryCommand["args"], scaleSec: (raw: number) => number, seq: number): KvEntry | undefined {
    if (a.entryfrom === undefined && a.entryto === undefined) return undefined;
    const from = num(a.entryfrom, 0);
    const to = num(a.entryto, 1);
    const sec = scaleSec(num(a.duration, 0));
    return { index: int(a.entryindex, 0), from, to, sec: sec > 0 && from !== to ? sec : 0, ease: KV_ENTRY_EASE, seq };
}

/** `AVGDisplayableCharacterHolder`: `_charslot.Set(name, 1.0, white)`, then the position and rotation features; no scale or fade. */
export interface CharacterDisplay {
    id: string;
    name: string;
    sprite: CharacterSprite;
    slot: DisplaySlot;
    layer: number;
    anchor: { from: [number | null, number | null]; to: [number | null, number | null]; sec: number; ease?: string };
    rotation: [number, number, number];
    fadeSec: number;
    seq: number;
}

export const CHARACTER_DISPLAY_FADE = 1;

export function displayBlocks(a: StoryCommand["args"], sec: number): boolean {
    return bool(a.block ?? a.isblock, false) && sec > 0;
}

export type SpellStyle = "fire" | "sami";

/** The show clip's last key (`avg_sticker_sami_spell`, `avg_sticker_fire_spell`): the reveal length and the auto-click delay. */
export const SPELL_CLIP_SEC: Record<SpellStyle, number> = { sami: 1.75, fire: 1.5167 };

export interface Spell {
    style: SpellStyle;
    main: string;
    sub: string;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    angle: number;
    alpha: number;
    seq: number;
    hidden?: true;
    obj?: number;
    mainRich?: TextNode[];
    subRich?: TextNode[];
}

function runs(text: string, nickname: string): { plain: Record<number, string>; rich: Record<number, TextNode[]> } {
    const plain: Record<number, string> = {};
    const rich: Record<number, TextNode[]> = {};
    for (const n of parseStoryText(substitute(text, nickname))) {
        if (n.kind !== "paragraph") continue;
        plain[n.index] = (plain[n.index] ?? "") + plainStoryText(n.children).trim();
        rich[n.index] = [...(rich[n.index] ?? []), ...n.children];
    }
    for (const [i, nodes] of Object.entries(rich)) if (nodes.every((c) => c.kind === "text")) delete rich[Number(i)];
    return { plain, rich };
}

export function spellStyleOf(raw: string | undefined): SpellStyle | undefined {
    const v = (raw ?? "sami").toLowerCase();
    return v === "fire" || v === "sami" ? v : undefined;
}

export const spellHides = (a: StoryCommand["args"]): boolean => (a.action ?? "show").toLowerCase() === "hide";

/** `_ShowSticker`: a reused object keeps every transform the command omits and each Text the content does not fill. */
export function spellShown(prev: Spell | undefined, style: SpellStyle, a: StoryCommand["args"], text: string, nickname: string, seq: number): Spell {
    const { hidden: _shown, mainRich: prevMainRich, subRich: prevSubRich, ...base }: Spell = prev ?? { style, main: "", sub: "", x: 0, y: 0, scaleX: 1, scaleY: 1, angle: 0, alpha: 1, seq };
    const { plain, rich } = runs(text, nickname);
    const mainRich = plain[1] === undefined ? prevMainRich : rich[1];
    const subRich = plain[2] === undefined ? prevSubRich : rich[2];
    return {
        ...base,
        style,
        main: plain[1] ?? base.main,
        sub: plain[2] ?? base.sub,
        ...(mainRich ? { mainRich } : {}),
        ...(subRich ? { subRich } : {}),
        x: num(a.x, base.x),
        y: a.y === undefined ? base.y : -num(a.y, -base.y),
        scaleX: num(a.xscale, base.scaleX),
        scaleY: num(a.yscale, base.scaleY),
        angle: num(a.angle, base.angle),
        alpha: a.alpha === undefined ? base.alpha : clamp01(num(a.alpha, base.alpha)),
        seq,
    };
}

export function spellFrom(a: StoryCommand["args"], text: string, nickname: string, seq: number): Spell | null {
    const style = spellStyleOf(a.style);
    if (!style) return null;
    const spell = spellShown(undefined, style, a, text, nickname, seq);
    return spell.main === "" && spell.sub === "" ? null : spell;
}

export function spellScales(commands: readonly StoryCommand[]): Map<SpellStyle, [number, number][]> {
    let live: Record<string, Spell> = {};
    const out = new Map<SpellStyle, [number, number][]>();
    for (const c of commands) {
        if (c.kind === "spellstickerclear") live = {};
        const style = spellStyleOf(c.args.style);
        const id = c.args.id ?? "";
        if (c.kind !== "spellsticker" || id === "" || !style || spellHides(c.args)) continue;
        const prev = live[id];
        const s = spellShown(prev?.style === style ? prev : undefined, style, c.args, "", "", 0);
        live[id] = s;
        const list = out.get(style) ?? [];
        if (!list.some(([x, y]) => x === s.scaleX && y === s.scaleY)) list.push([s.scaleX, s.scaleY]);
        out.set(style, list);
    }
    return out;
}

export function spellCaster(commands: readonly StoryCommand[], at: number, up: Readonly<Record<string, unknown>>, nickname: string): string | undefined {
    for (let i = at - 1; i >= 0; i -= 1) {
        const c = commands[i];
        if (c.kind !== "sticker" || c.args.text === undefined) continue;
        if (!bool(c.args.hidelog, false) || up[c.args.id ?? "st"] === undefined) return undefined;
        const name = plainStoryText(parseStoryText(substitute(c.args.text, nickname))).trim();
        return name === "" ? undefined : name;
    }
    return undefined;
}

export const SPELL_CLIP: Record<SpellStyle, { main: [number, number]; sub: [number, number] }> = {
    fire: { main: [0.1167, 0.6833], sub: [0.2, 0.75] },
    sami: { main: [0.1667, 1.2], sub: [0.3, 1.3333] },
};

export const SPELL_LAYOUT = {
    root: { w: 453, h: 118.27, pivotX: 0.077, pivotY: 0.4 },
    main: { x: 35.53, y: 51.97, maxW: 500 },
    fire: { subX: -189.4, subY: -19.4, mainSize: 24, subSize: 14, mainScale: [1, 1], subScale: [0.88, 1] },
    sami: { subX: -147.495, subY: -19.61, mainSize: 32, subSize: 16, mainScale: [0.9, 1.1], subScale: [0.9, 1.2] },
    subAlpha: 0.561,
    subH: 31.85,
    subMaxW: 300,
} as const;

export interface Chaos {
    from: string;
    to: string;
    amount: number;
    fadeSec: number;
    seq: number;
}

export const CHAOS_DEFAULT_FADE = 0.4;

export function chaosFrom(a: StoryCommand["args"], previous: Chaos | undefined, fadeSec: number, seq: number): Chaos {
    return { from: a.from?.trim() || previous?.from || "chaos_none", to: a.to?.trim() || previous?.to || "chaos_none", amount: bool(a.keep, false) ? 1 : 0, fadeSec, seq };
}

interface ChaosProfile {
    weight: number;
    blur: number;
    color1: [number, number, number];
    color2: [number, number, number];
    range: number;
    center: [number, number];
    radius: number;
    smooth: number;
}

const C1: [number, number, number] = [0, 0.54, 0.27];
const C2: [number, number, number] = [0, 0.158, 0.61];

const CHAOS_PROFILES: Record<string, ChaosProfile> = {
    chaos_none: { weight: 0, blur: 0, color1: C1, color2: C2, range: 0.4, center: [0.5, 0.5], radius: 0, smooth: 0 },
    chaos_normal: { weight: 1, blur: 1.084, color1: C1, color2: C2, range: 0.4, center: [0.5, 0.6], radius: 0.017, smooth: 0.5 },
    chaos_hard: { weight: 1, blur: 1.5, color1: C1, color2: C2, range: 0.4, center: [0.5, 0.6], radius: 0, smooth: 0 },
};

export const CHAOS_MAT = { offset1: [-0.01, 0.01], offset2: [0.02, 0.002], alpha1: 0.273, alpha2: 0.183, phase: 0.14 } as const;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function chaosMix(c: Chaos, t: number): ChaosProfile {
    const a = CHAOS_PROFILES[c.from] ?? CHAOS_PROFILES.chaos_none;
    const b = CHAOS_PROFILES[c.to] ?? CHAOS_PROFILES.chaos_none;
    const v3 = (x: [number, number, number], y: [number, number, number]): [number, number, number] => [lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)];
    return {
        weight: lerp(a.weight, b.weight, t),
        blur: lerp(a.blur, b.blur, t),
        color1: v3(a.color1, b.color1),
        color2: v3(a.color2, b.color2),
        range: lerp(a.range, b.range, t),
        center: [lerp(a.center[0], b.center[0], t), lerp(a.center[1], b.center[1], t)],
        radius: lerp(a.radius, b.radius, t),
        smooth: lerp(a.smooth, b.smooth, t),
    };
}

export function smoothStep(t: number): number {
    const x = clamp01(t);
    return x * x * (3 - 2 * x);
}

export const EASE_SMOOTH_STEP = "cubic-bezier(0.3333, 0, 0.6667, 1)";
