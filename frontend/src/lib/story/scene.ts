/**
 * THE PICTURE THE ENGINE DRAWS, and the arithmetic that places it.
 *
 * `engine.ts` owns the command switch; this file owns the vocabulary that
 * switch writes into, so the interpreter reads top to bottom instead of opening
 * with three hundred lines of interface. Every field here was READ out of the
 * client binary and the shipped prefabs, never inferred from the corpus:
 * `docs/story-reader-il2cpp-scene.md`, `docs/story-reader-il2cpp-characters.md`
 * and `docs/story-reader-avg-prefab.md`. The measured number that justifies a
 * unit or a default stays attached to the field it justifies.
 *
 * Nothing here is stateful and nothing here imports the engine, which is what
 * lets the renderer (`components/story/reader/Stage.tsx`) take these types
 * without pulling the interpreter in behind them.
 */
import type { CharacterSprite } from "#/types/generated/CharacterSprite";
import type { StoryCommand } from "#/types/generated/StoryCommand";
import type { StoryScript } from "#/types/generated/StoryScript";
import type { AnimTextStamp } from "./animtext";
import { adaptOf, bool, num } from "./args";
import type { BgEffect } from "./bgeffect";
import { CANVAS_W } from "./canvas";
import type { AnimatedKv, Chaos, CharacterDisplay, Display, DisplaySlot, Spell } from "./displays";
import { substitute, type TextNode } from "./text";

export type Slot = "l" | "m" | "r";

/**
 * A `[charslot]` action. `power` is DOTween's strength or jump power, `times`
 * its vibrato or number of jumps, and `randomness` its randomness, all read in
 * `docs/story-reader-il2cpp-characters.md`, 4. `seq` increments per command so
 * that re-issuing the same action replays it.
 */
export interface SlotAction {
    kind: "jump" | "shake" | "move" | "zoom";
    power: number;
    times: number;
    randomness: number;
    /** Scaled seconds the action runs. */
    sec: number;
    seq: number;
}

export interface SlotState {
    delaySec?: number;
    sprite: CharacterSprite;
    /** The raw script name (`avg_1037_amiya3_1#8$2`), the key into `assets.characters`. */
    name: string;
    lit: boolean;
    /** Slot-local absolute offsets in canvas pixels, from `posfrom`/`posto`; (0,0) is the slot's home. */
    x: number;
    y: number;
    /** 0..1 from `ato`; `afrom`/`ato` default to -1, which means UNCHANGED. */
    alpha: number;
    /** `poszoom` scale about a normalized pivot. */
    scale: number;
    /** `poszoom`, a 0..1 pivot; the command is dropped outside that range. */
    pivotX: number;
    pivotY: number;
    action?: SlotAction;
    /** Bumps when this slot takes a DIFFERENT sprite, which is a crossfade and a reset to home. */
    swap: number;
    leaving?: boolean;
    black?: BlackRamp;
    cut?: boolean;
    axisX?: number;
    axisY?: number;
    rot?: number;
}

export function characterId(name: string): string {
    let i = name.lastIndexOf("@");
    if (i < 0) i = name.lastIndexOf("#");
    return i < 0 ? name : name.slice(0, i);
}

export interface BlackRamp {
    start: number;
    end: number;
}

export function blackRampOf(startRaw: string | undefined, endRaw: string | undefined): BlackRamp | undefined {
    const start = num(startRaw, 0);
    const end = num(endRaw, 0);
    const s = Math.fround(1 - Math.fround(start));
    const e = Math.fround(1 - Math.fround(end));
    return e >= 0 && e < s && s <= 1 ? { start, end } : undefined;
}

/**
 * `screenadapt`, read at `_LoadImage` (`docs/story-reader-il2cpp-scene.md`, 4).
 * Absent or unrecognised means NO adaptation: the sprite keeps its native size
 * in canvas pixels. EN writes only `coverall` (16,879) and `showall` (3,249),
 * which is every background and image command in the corpus.
 */
export type ScreenAdapt = "coverall" | "showall" | "fill" | "native";

export interface ImageLayer {
    name: string;
    url: string;
    /** Canvas pixels, centre origin, straight into `localPosition`. */
    x: number;
    y: number;
    xScale: number;
    yScale: number;
    adapt: ScreenAdapt;
    /** `width`/`height` are MULTIPLIERS on the adapted size, default 1.0, not pixels. */
    widthMul: number;
    heightMul: number;
    /** `imagerotate` angle in degrees. */
    rotate: number;
    /**
     * The `native` arm's own rect in CANVAS pixels, `texturePx * 100 / ppu`,
     * from `StoryAssets.imageSizes`. Absent means the wire carried no size for
     * this name and the renderer falls back to the prefab's 1280x720 reference
     * rect, which is the pre-capture reading (`docs/story-reader-captures.md`, 1).
     */
    nativeW?: number;
    nativeH?: number;
    /** `tiled=true` sets `Image.type` Tiled (`_LoadImage`): `width`/`height` grow the rect and the sprite repeats at its own size. */
    tiled?: true;
}

/**
 * `largebg` (138 uses) and `gridbg` (186) draw a background out of SEVERAL
 * panels: `imagegroup="bg_beach_1/bg_beach_2"` with `solidwidth="920/920"`,
 * scrolled by `x`. The panels butt left to right and `x` moves the CONTAINER
 * in the same canvas pixels as every other offset, so `solidwidth="920/920"`
 * is an 1840 px strip and `x=-720` pans it 720 px left.
 */
export interface PanelLayer {
    urls: string[];
    /** Panel widths in canvas pixels, one per url. */
    widths: number[];
    /** Panel height in canvas pixels. */
    height: number;
    /** 2 for a gridbg, 1 for a single-row largebg strip. */
    rows: number;
    x: number;
    y: number;
    column?: { heights: number[] };
    xScale?: number;
    yScale?: number;
}

export interface CgItem {
    key: string;
    name: string;
    url: string;
    w?: number;
    h?: number;
    layer: number;
    seq: number;
    x: number;
    y: number;
    scale: number;
    alpha: number;
    rotate: number;
    tween: { p: number; s: number; a: number; r: number; pDelay: number; sDelay: number; aDelay: number };
    ease: string;
    gone?: boolean;
    shake?: ShakeLoop & { loop: boolean };
}

export interface ShownItem {
    name: string;
    url: string;
    w?: number;
    h?: number;
    x: number;
    y: number;
    black: number;
    alpha: number;
    fade: number;
    seq: number;
}

export interface TimerOverlay {
    x: number;
    y: number;
    width: number;
    size: number;
    alpha: number;
    fadeSec: number;
    seq: number;
    gone?: boolean;
    countdown?: number;
}

export type CutinStyle = "fade" | "horiz_expand_center" | "horiz_expand_left2right" | "horiz_expand_right2left" | "vert_expand_center";

export interface Cutin {
    sprite: CharacterSprite;
    name: string;
    /** Canvas pixels as the script writes them: negative x is screen-left (the corpus test is in the engine). */
    x: number;
    y: number;
    /** Plate size in canvas pixels; `width=200` is every use that carries one. */
    width: number;
    height: number;
    pov: [number, number];
    zoom: number;
    style: CutinStyle;
    seq: number;
    from?: { sprite: CharacterSprite; name: string };
    closing?: boolean;
}

/**
 * `curtain`: a solid fill wiping across the stage. `fillfrom` and `fillto`
 * are the covered fraction, `direction` the edge it grows from. The colour is
 * NOT script-controlled: the executor reads `r`, `g`, `b` and their `from`
 * twins and discards all six.
 */
export interface Curtain {
    direction: number;
    fill: number;
    grad: boolean;
    /** The 20 px inner-edge band is cut out of the fill (2.8.01 `SetEdgeFeatherEnabled(grad || fillto != 1)`): a fade with `grad`, empty without. */
    feather?: boolean;
    alpha: number;
    fadeSec: number;
    delaySec: number;
    hiding?: boolean;
    from?: { fill: number; alpha: number; seq: number };
}

/**
 * An element inside an interlude panel. `x`,`y` are CANVAS pixels from the
 * canvas centre with y UP for an image (type 1) and from the slot origin at
 * the canvas BOTTOM for a character (type 3), exactly as a `[charslot]` slot
 * reads, so the panel is a window onto the figure standing where the script
 * put it. `pfrom`/`pto` tween the position, `sfrom`/`sto` the scale and
 * `afrom`/`ato` the alpha.
 */
export interface InterludeElement {
    name: string;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    alpha: number;
}

export interface InterludeCharacter extends InterludeElement {
    sprite: CharacterSprite;
}

export interface InterludeImage extends InterludeElement {
    url: string;
    /** Native plate in canvas px (`w * 100 / ppu`), absent when the wire carries no size. */
    w?: number;
    h?: number;
}

/**
 * `interlude`: a MASK on a channel, the radio-call window. It is the
 * `AVGCharacterCutinPanel` executor driving `CutinController.RunCutin`, not a
 * title card and not a background. A command with `maskid` opens the window
 * at `offset` (canvas px from the centre, y up) at `size` or the prefab's
 * own rect, `tsfrom`/`tsto` tween its local scale (the 0,1 -> 1,1 opening),
 * `type=2` puts a background INSIDE the window, `type=3` a character and
 * `type=1` a sprite-pack image, and `clear=true` closes it. `switch` is NOT a
 * close: `UpdateCutinMask` (0x281949c) packs it as the one bool of a
 * `DataBundle` that `CutinTemplateDecoView.Render` (0x281b840) hands to
 * `TwoStateToggle.set_selected`, the deco's wave active/stop toggle, which is
 * the "who is talking" indicator.
 */
export interface InterludePanel {
    maskId: string;
    /** The ROOT rect in canvas px, before `scaleX`/`scaleY`. */
    w: number;
    h: number;
    /** The visible frame and the clipping content rect inside it, canvas px. */
    frameW: number;
    frameH: number;
    contentW: number;
    contentH: number;
    x: number;
    y: number;
    scaleX: number;
    scaleY: number;
    /** `char`: the square window's name tag. */
    label?: string;
    speaking: boolean;
    bg?: { url: string; name: string };
    character?: InterludeCharacter;
    image?: InterludeImage;
    /**
     * `legacyInterlude`: the pre-2026-09-29 reading, one full-stage image per
     * channel slid to `pto`, closed by `switch=false`. Kill switch only.
     */
    legacy?: { url: string; name: string; x: number; y: number };
    /** `style` 1 (Fade) or 2 (Both) opens the window from alpha 0 over a fixed 3 s (`ShowCutinMask`); `seq` restarts it. */
    fadeIn?: { sec: number; seq: number };
    /** The mask command's `style` when it is not 0..2: 3 is the 2.8.01 dialog cut-in template (`CutinTemplateDialogView`, maskid `interlude_dialog_left/right`), which nothing draws yet. */
    style?: number;
    /** 2.8.01 `CutinDialogExtra` (`_GenCutinParamWithCommand`): `icharpos` / `icharscale` as parsed "x,y", each only when its key is given; the dialog template's character offset and scale multiplier. */
    dialogChar?: { pos?: [number, number]; scale?: [number, number] };
}

export interface Blocker {
    a: number;
    r: number;
    g: number;
    b: number;
    slider?: boolean;
    vertical?: boolean;
    mirror?: boolean;
    image?: { name: string; url: string; seq?: number; uncertain?: boolean };
}

export type Rgba = { a: number; r: number; g: number; b: number };

export function mixRgba(from: Rgba, to: Rgba, u: number): Rgba {
    const m = (x: number, y: number) => x + (y - x) * u;
    return { a: m(from.a, to.a), r: m(from.r, to.r), g: m(from.g, to.g), b: m(from.b, to.b) };
}

export const DOTWEEN_DEFAULT_EASE_NAME = "outquad";

export function color32(v: number): number {
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

export const BLOCKER_STYLE_DEFAULT = "defualt";

export function blockerSlides(style: string | undefined): boolean {
    const v = style ?? BLOCKER_STYLE_DEFAULT;
    return v === "slider" || v === "verticalslider";
}

export type OverlayAlign = "left" | "center" | "right";

/**
 * A subtitle or sticker. `x`/`y` are canvas pixels with the origin TOP-LEFT
 * and y DOWNWARD (`anchoredPosition = (x, -y)`), `width` defaults to 1280 and
 * is clamped to `1280 - x`, `size` is a raw point size defaulting to 24 at
 * canvas scale, and `alignment` is upper-left, -centre or -right.
 */
export interface Overlay {
    text: string;
    x: number;
    y: number;
    alignment: OverlayAlign;
    size: number;
    width: number;
    alpha?: number;
    rotate?: number;
    scale?: number;
    born?: number;
    obj?: number;
    tweenEnd?: { x: number; y: number; rotate: number; alpha: number; scale: number };
    typeDelay?: number;
    type?: { from: number; delay: number; seq: number };
}

export const STICKER_TAKEDOWN_SEC = 0.15;

export function typedLength(nodes: readonly TextNode[]): number {
    let n = 0;
    for (const node of nodes) n += node.kind === "text" ? node.value.length : typedLength(node.children);
    return n;
}

export const STICKER_DELAY_DEFAULT = 1;

const STICKER_ORIGIN_DELAY = 0.04;

export const SUBTITLE_ORIGIN_DELAY = 0.04;

export function controllerCharMs(cps: number): number {
    return 1000 / cps;
}

/** `RenderSticker`: `(originDelay > 0 ? delay / originDelay: 1) x AVGController.typeWriterDelay`, seconds a character at the default speed; below 0 the typewriter's Update steps by the raw originDelay. */
export function stickerCharMs(cps: number, delay: number, originDelay: number = STICKER_ORIGIN_DELAY): number {
    const set = (originDelay > 0 ? delay / originDelay : 1) * controllerCharMs(cps);
    return set < 0 ? originDelay * 1000 : set;
}

/** `focusout` targets, folded from its 5 `type` values. It is a BLUR, not a darken. */
export interface FocusOut {
    bg?: number;
    cg?: number;
    char?: number;
    items?: Record<string, number>;
}

export interface FocusParam {
    blur: boolean;
    effect?: "grayscale" | "colorinverse";
}

type SceneEffect = BgEffect & { imgLayer?: number };

export interface SceneState {
    background?: ImageLayer;
    /** `largebg`/`gridbg`, drawn instead of `background` while it is set. */
    panels?: PanelLayer;
    image?: ImageLayer;
    blocker: Blocker;
    slots: Partial<Record<Slot, SlotState>>;
    /** An empty slot's `_offset` where it is not home: a clear keeps it, and the next `[charslot]` starts there. */
    slotOffsets?: Partial<Record<Slot, { x: number; y: number }>>;
    slotSeqDead?: Slot[];
    shakeLoop?: ShakeLoop;
    /**
     * The text box. Only `dialog`, `multiline` and `aside` (our `name`, `text`
     * and `narration`) touch it, plus the reset that snaps it hidden: a reverse
     * scan of 2.57M call sites finds SIX setters of `set_isHidden` and no other
     * command is among them.
     */
    dialogVisible: boolean;
    subtitle?: Overlay;
    stickers: Record<string, Overlay>;
    stickerCurrent?: string;
    stickersGone?: Record<string, Overlay & { fadeSec: number }>;
    displayFx?: Record<string, BgEffect & { slot: DisplaySlot }>;
    effects: { grayscale?: number; colorInverse?: number; grayscaleClear?: { sec: number; seq: number } };
    curtains?: Record<number, Curtain>;
    cutins?: Record<string, Cutin>;
    /** 0 is in focus, 1 fully blurred. */
    focus: FocusOut;
    focusParam?: FocusParam;
    /** `popupdialog`: the head that rides beside the next line. */
    popupHead?: { key: string; url: string; x?: number; y?: number };
    /** `interlude` panels, keyed by `channel`. */
    interludes: Record<string, InterludePanel>;
    cgItems: Record<string, CgItem>;
    item?: ShownItem;
    timer?: TimerOverlay;
    bgEffects: Record<string, SceneEffect>;
    stamps?: Record<string, AnimTextStamp>;
    displays?: Record<string, Display>;
    kvs?: Record<string, AnimatedKv>;
    chars?: Record<string, CharacterDisplay>;
    spells?: Record<string, Spell>;
    chaos?: Chaos;
}

export interface ShakeLoop {
    sec: number;
    xStrength: number;
    yStrength: number;
    vibrato: number;
    randomness: number;
    fadeOut: boolean;
    seed: number;
}

export interface Frame {
    state: SceneState;
    /** The tween's curve as a CSS timing function, from the DOTween `Ease` enum or a name. */
    ease?: string;
    /** Seconds the renderer transitions into this frame's state, already scaled by `animateRatio`. */
    transitionSec: number;
    /** Seconds the renderer holds after the transition, already scaled by `animateRatio`. */
    holdSec: number;
    /** False when the script marked the transition `block=false`: the player does not wait for it. */
    blocking: boolean;
}

export function initialState(): SceneState {
    return { blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: false, stickers: {}, effects: {}, focus: {}, interludes: {}, cgItems: {}, bgEffects: {} };
}

export function cloneState(s: SceneState): SceneState {
    return {
        background: s.background ? { ...s.background } : undefined,
        image: s.image ? { ...s.image } : undefined,
        blocker: { ...s.blocker },
        slots: Object.fromEntries(Object.entries(s.slots).map(([k, v]) => [k, { ...v, action: v.action ? { ...v.action } : undefined, ...(v.black ? { black: { ...v.black } } : {}) }])) as Partial<Record<Slot, SlotState>>,
        dialogVisible: s.dialogVisible,
        subtitle: s.subtitle ? { ...s.subtitle } : undefined,
        stickers: Object.fromEntries(Object.entries(s.stickers).map(([k, v]) => [k, v.type ? { ...v, type: { ...v.type } } : { ...v }])),
        ...(s.stickerCurrent !== undefined ? { stickerCurrent: s.stickerCurrent } : {}),
        ...(s.displayFx ? { displayFx: Object.fromEntries(Object.entries(s.displayFx).map(([k, v]) => [k, { ...v }])) } : {}),
        ...(s.stickersGone ? { stickersGone: Object.fromEntries(Object.entries(s.stickersGone).map(([k, v]) => [k, { ...v }])) } : {}),
        effects: { ...s.effects, ...(s.effects.grayscaleClear ? { grayscaleClear: { ...s.effects.grayscaleClear } } : {}) },
        panels: s.panels ? { ...s.panels, urls: [...s.panels.urls], widths: [...s.panels.widths], column: s.panels.column ? { heights: [...s.panels.column.heights] } : undefined } : undefined,
        curtains: s.curtains ? Object.fromEntries(Object.entries(s.curtains).map(([k, c]) => [k, { ...c }])) : undefined,
        ...(s.cutins ? { cutins: Object.fromEntries(Object.entries(s.cutins).map(([k, v]) => [k, { ...v, pov: [...v.pov] as [number, number] }])) } : {}),
        focus: { ...s.focus, items: s.focus.items ? { ...s.focus.items } : undefined },
        focusParam: s.focusParam ? { ...s.focusParam } : undefined,
        popupHead: s.popupHead ? { ...s.popupHead } : undefined,
        interludes: Object.fromEntries(Object.entries(s.interludes).map(([k, v]) => [k, { ...v, bg: v.bg ? { ...v.bg } : undefined, character: v.character ? { ...v.character } : undefined, image: v.image ? { ...v.image } : undefined, legacy: v.legacy ? { ...v.legacy } : undefined }])),
        cgItems: Object.fromEntries(Object.entries(s.cgItems).map(([k, v]) => [k, { ...v, tween: { ...v.tween } }])),
        item: s.item ? { ...s.item } : undefined,
        timer: s.timer ? { ...s.timer } : undefined,
        bgEffects: Object.fromEntries(Object.entries(s.bgEffects).map(([k, v]) => [k, v.gone ? { ...v, gone: { ...v.gone } } : { ...v }])),
        ...(s.stamps ? { stamps: { ...s.stamps } } : {}),
        ...(s.displays ? { displays: Object.fromEntries(Object.entries(s.displays).map(([k, v]) => [k, { ...v }])) } : {}),
        ...(s.kvs ? { kvs: Object.fromEntries(Object.entries(s.kvs).map(([k, v]) => [k, { ...v, ...(v.entry ? { entry: { ...v.entry } } : {}) }])) } : {}),
        ...(s.chars ? { chars: Object.fromEntries(Object.entries(s.chars).map(([k, v]) => [k, { ...v }])) } : {}),
        ...(s.spells ? { spells: { ...s.spells } } : {}),
        ...(s.chaos ? { chaos: { ...s.chaos } } : {}),
        ...(s.slotOffsets ? { slotOffsets: Object.fromEntries(Object.entries(s.slotOffsets).map(([k, v]) => [k, { ...v }])) } : {}),
        ...(s.slotSeqDead ? { slotSeqDead: [...s.slotSeqDead] } : {}),
        ...(s.shakeLoop ? { shakeLoop: { ...s.shakeLoop } } : {}),
    };
}

/**
 * `StoryAssets.imageSizes`, read DEFENSIVELY: a backend older than the binding
 * sends none at all, and then every `native` layer keeps the pre-capture
 * 1280x720 rect. `w` and `h` are texture pixels and `ppu` the sprite's
 * pixels-per-unit; the canvas rect is `px * 100 / ppu`, which for `bg_cher_1`
 * (1024x576, ppu 68.25) is 1500.4 x 844.0 canvas px against the 1500.7 x 843.5
 * the game measured (`docs/story-reader-captures.md`, 1).
 */
export interface ImageNativeSize {
    w: number;
    h: number;
}

export function nativeSizeOf(assets: StoryScript["assets"], name: string): ImageNativeSize | null {
    const map = (assets as { imageSizes?: unknown }).imageSizes;
    if (!map || typeof map !== "object") return null;
    const raw = (map as Record<string, unknown>)[name] as { w?: unknown; h?: unknown; ppu?: unknown } | undefined;
    if (!raw || typeof raw !== "object") return null;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN);
    const w = n(raw.w);
    const h = n(raw.h);
    const ppu = n(raw.ppu);
    if (!(w > 0) || !(h > 0) || !(ppu > 0)) return null;
    return { w: (w * 100) / ppu, h: (h * 100) / ppu };
}

export function layerFrom(args: StoryCommand["args"], name: string, url: string, native: ImageNativeSize | null, previous?: ImageLayer): ImageLayer {
    return {
        name,
        url,
        x: num(args.x, 0),
        y: num(args.y, 0),
        xScale: num(args.xscale, 1),
        yScale: num(args.yscale, 1),
        adapt: adaptOf(args.screenadapt),
        widthMul: num(args.width, 1),
        heightMul: num(args.height, 1),
        rotate: previous?.rotate ?? 0,
        ...(native ? { nativeW: native.w, nativeH: native.h } : {}),
        ...(bool(args.tiled, false) ? { tiled: true as const } : {}),
    };
}

function alignOf(value: string | undefined): OverlayAlign {
    const v = (value ?? "").trim().toLowerCase();
    return v === "center" || v === "centre" || v === "1" ? "center" : v === "right" || v === "2" ? "right" : "left";
}

/**
 * Subtitle and sticker geometry, read at `_ExecuteSubtitle`: origin top-left
 * with y downward, `width` default 1280.0 clamped to `1280 - x`, `size` a raw
 * point size default 24, alignment a three-way compare. `_ExecuteSubtitle`
 * reads no `delay`; the sticker's typewriter is added by the engine.
 */
export function overlayFrom(args: StoryCommand["args"], text: string, nickname: string): Overlay {
    const x = num(args.x, 0);
    const y = num(args.y, 0);
    return { text: substitute(text, nickname), x, y, width: Math.min(num(args.width, CANVAS_W), CANVAS_W - x), size: num(args.size, 24), alignment: alignOf(args.alignment) };
}
