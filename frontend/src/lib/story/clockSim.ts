/** Renderer-clocked properties as DOTween runs them: live tweens write whole values each frame in creation order; from/to default
 * to the live value. A picture swaps the panel's two image objects, DOKilling only the one shown. */
import { STAMP_CLIP_END } from "./animtext";
import type { AnimatedKv } from "./displays";
import { easeCurve } from "./ease";
import { type CgItem, type Cutin, DOTWEEN_DEFAULT_EASE_NAME, type ImageLayer, type InterludePanel, type Overlay, type ShakeLoop, type ShownItem, type Slot } from "./scene";
import { applySlotEvent, createSlots, finishBlockingSlots, foreOf, isSlotEvent, type SlotEvent, type SlotSeed, type SlotSims, slotsRunning, stepSlots } from "./slotSim";
import { type ShakePath, shakeAt, shakePath } from "./tween";

export interface Pose {
    x: number;
    y: number;
    xScale: number;
    yScale: number;
}

export type LayerTarget = "image" | "background";

export interface Rgba {
    a: number;
    r: number;
    g: number;
    b: number;
}

export type ClockEvent =
    | SlotEvent
    | { at: number; kind: "show"; target: LayerTarget; url: string; pose: Pose; layer?: ImageLayer; sec?: number; blocking?: boolean }
    | { at: number; kind: "hide"; target: LayerTarget; sec: number; blocking: boolean }
    | { at: number; kind: "tween"; target: LayerTarget; from: Partial<Pose>; to: Partial<Pose>; sec: number; ease?: string; loop: boolean; blocking: boolean }
    | { at: number; kind: "gray"; from: number | null; to: number; sec: number; keep: boolean; blocking: boolean }
    | { at: number; kind: "blocker"; from: Partial<Rgba>; to: Rgba; sec: number; blocking: boolean }
    | { at: number; kind: "curtain"; direction: number; fillFrom: number; fillTo: number; alphaFrom: number | null; alphaTo: number; grad: boolean; feather?: boolean; sec: number; delay: number; blocking: boolean }
    | { at: number; kind: "curtainClear"; sec: number }
    | { at: number; kind: "kvEntry"; id: string; seq: number; from: number; to: number; sec: number; ease: string; blocking: boolean }
    | { at: number; kind: "itemShow"; item: ShownItem; sec: number }
    | { at: number; kind: "itemHide"; sec: number }
    | { at: number; kind: "cgShow"; item: CgItem; from: CgPose; tweens: Partial<Record<keyof CgPose, { sec: number; delay: number }>>; blocking: boolean }
    | { at: number; kind: "cgHide"; keys: string[] | null; sec: number; blocking: boolean }
    | { at: number; kind: "cutinShow"; widget: string; cutin: Cutin; sec: number; blocking: boolean }
    | { at: number; kind: "cutinUpdate"; widget: string; cutin: Cutin; sec: number; blocking: boolean }
    | { at: number; kind: "cutinHide"; widget: string; sec: number; blocking: boolean }
    | { at: number; kind: "dialog"; visible: boolean; sec: number }
    | { at: number; kind: "interlude"; channel: string; panel: InterludePanel | null; sec: number; blocking: boolean }
    | { at: number; kind: "stickerOut"; id: string; overlay: Overlay; sec: number }
    | { at: number; kind: "stickerSeq"; id: string; born: number; base: StickerPose; steps: StickerStep[] }
    | { at: number; kind: "spellShow"; seq: number; sec: number }
    | { at: number; kind: "stamp"; seq: number; sec: number }
    | { at: number; kind: "shake"; stop: boolean; sec: number; loop: boolean; xStrength: number; yStrength: number; vibrato: number; randomness: number; fadeOut: boolean; seed: number; blocking: boolean };

interface CgPose {
    x: number;
    y: number;
    scale: number;
    alpha: number;
    rotate: number;
}

export interface StickerPose {
    x: number;
    y: number;
    rotate: number;
    alpha: number;
    scale: number;
}

export type StickerProp = "pos" | "rotate" | "alpha" | "scale";

/** One `[stickertween]` group inside its built Sequence: `start` is its insert time and `sec` its length, both in played seconds. */
export interface StickerStep {
    prop: StickerProp;
    from: number[];
    to: number[];
    start: number;
    sec: number;
}

interface StickerTween {
    prop: StickerProp;
    from: number[] | null;
    to: number[];
    start: number;
    sec: number;
    done: boolean;
}

export interface SimSticker {
    born: number;
    pose: StickerPose;
    tweens: StickerTween[];
}

const stickerRead = (p: StickerPose, prop: StickerProp): number[] => (prop === "pos" ? [p.x, p.y] : [p[prop]]);

function stickerWrite(p: StickerPose, prop: StickerProp, v: number[]): void {
    if (prop === "pos") {
        p.x = v[0];
        p.y = v[1];
    } else p[prop] = v[0];
}

/** DOTween's `RotateMode.Fast`: the shortest way round to the end angle. */
export function shortestTurn(from: number, to: number): number {
    const d = (((to - from) % 360) + 360) % 360;
    return d > 180 ? d - 360 : d;
}

interface BlockerTween {
    start: number;
    sec: number;
    from: Rgba;
    to: Rgba;
    blocking: boolean;
    done: boolean;
    /** Started while a fade to alpha 0 was running, which `DOKill` cut before `_FinishCommand` could reset the sprite. */
    cutFadeOut: boolean;
}

interface PoseTween {
    start: number;
    sec: number;
    curve: (u: number) => number;
    from: Pose;
    to: Pose;
    loop: boolean;
    blocking: boolean;
    done: boolean;
}

interface FadeTween {
    start: number;
    sec: number;
    from: number;
    to: number;
    blocking: boolean;
    done: boolean;
}

interface CurtainTween {
    prop: "fill" | "alpha";
    standalone?: boolean;
    start: number;
    sec: number;
    from: number;
    to: number;
    blocking: boolean;
    done: boolean;
}

export interface SimCurtain {
    fill: number;
    alpha: number;
    grad: boolean;
    feather: boolean;
    tweens: CurtainTween[];
}

type CurtainSeed = Record<number, { fill: number; alpha: number; grad: boolean; feather?: boolean }>;

/** `PlayEntry` scrubs the entry clip from `from` to `to` (fractions of its length): `value` is that fraction now. */
export interface SimKv {
    seq: number;
    value: number;
    tween: { start: number; sec: number; from: number; to: number; curve: (u: number) => number; blocking: boolean; done: boolean; cut?: true } | null;
}

/** A landing draws every entry at its `to`. */
export function kvSeedsOf(kvs: Readonly<Record<string, AnimatedKv>> | undefined): Record<string, { seq: number; value: number }> {
    return Object.fromEntries(Object.values(kvs ?? {}).flatMap((k) => (k.entry ? [[k.id, { seq: k.entry.seq, value: k.entry.to }]] : [])));
}

interface CgTween {
    prop: keyof CgPose;
    start: number;
    sec: number;
    from: number;
    to: number;
    blocking: boolean;
    done: boolean;
}

export interface SimCg {
    id: number;
    item: CgItem;
    pose: CgPose;
    group: number;
    tweens: CgTween[];
    hide: FadeTween | null;
}

interface ValueTween {
    start: number;
    sec: number;
    from: Record<string, number> | null;
    to: Record<string, number>;
    blocking: boolean;
    done: boolean;
}

/** An `[interlude]` window: every command builds a new Sequence and kills none (`_EnsureCharSequence`), so the newer writes last. */
export interface SimInterlude {
    panel: InterludePanel;
    v: Record<string, number>;
    /** The values the last command asked for: a new command tweens only the ones it changes, as each element property is its own tween. */
    target: Record<string, number>;
    tweens: ValueTween[];
    fade: number;
    fadeTween: FadeTween | null;
}

/** The numbers an interlude window draws with, flat: the window, then its image and character. */
export function interludeValues(p: InterludePanel): Record<string, number> {
    const out: Record<string, number> = { x: p.x, y: p.y, sx: p.scaleX, sy: p.scaleY };
    for (const [tag, el] of [
        ["i", p.image],
        ["c", p.character],
    ] as const)
        if (el) Object.assign(out, { [`${tag}x`]: el.x, [`${tag}y`]: el.y, [`${tag}sx`]: el.scaleX, [`${tag}sy`]: el.scaleY, [`${tag}a`]: el.alpha });
    return out;
}

/** `panel` drawn at `v`. */
export function interludeAt(p: InterludePanel, v: Record<string, number>): InterludePanel {
    const el = <T extends { x: number; y: number; scaleX: number; scaleY: number; alpha: number }>(e: T | undefined, tag: string): T | undefined =>
        e ? { ...e, x: v[`${tag}x`] ?? e.x, y: v[`${tag}y`] ?? e.y, scaleX: v[`${tag}sx`] ?? e.scaleX, scaleY: v[`${tag}sy`] ?? e.scaleY, alpha: v[`${tag}a`] ?? e.alpha } : undefined;
    return { ...p, x: v.x ?? p.x, y: v.y ?? p.y, scaleX: v.sx ?? p.scaleX, scaleY: v.sy ?? p.scaleY, image: el(p.image, "i"), character: el(p.character, "c") };
}

// The element tweens are untraced; CSS `ease-out`, cubic-bezier(0, 0, 0.58, 1), is what the reader always drew.
function cssEaseOut(u: number): number {
    let lo = 0;
    let hi = 1;
    for (let n = 0; n < 30; n++) {
        const t = (lo + hi) / 2;
        const x = 3 * (1 - t) * t * t * 0.58 + t * t * t;
        if (x < u) lo = t;
        else hi = t;
    }
    const t = (lo + hi) / 2;
    return 3 * (1 - t) * (1 - t) * t * 0 + 3 * (1 - t) * t * t + t * t * t;
}

interface CutinGeo {
    x: number;
    y: number;
    width: number;
    height: number;
    zoom: number;
    povX: number;
    povY: number;
}

interface GeoTween {
    start: number;
    sec: number;
    from: CutinGeo;
    to: CutinGeo;
    blocking: boolean;
    done: boolean;
}

export interface SimCutin {
    cutin: Cutin;
    geo: CutinGeo;
    geos: GeoTween[];
    reveal: number;
    reveals: FadeTween[];
    closing: boolean;
    /** The inner `AVGCharacterSlot`: `Show` sets it at once, `SlotUpdate` crossfades over its fadetime (`Set3`). */
    face: SlotSims;
}

const faceOf = (c: Cutin): SlotSims => createSlots({ m: { name: c.name, sprite: c.sprite, lit: true, alpha: 1, x: 0, y: 0, scale: 1, pivotX: 0.5, pivotY: 0.5 } });

const geoOf = (c: Cutin): CutinGeo => ({ x: c.x, y: c.y, width: c.width, height: c.height, zoom: c.zoom, povX: c.pov[0], povY: c.pov[1] });

interface CameraShaking {
    start: number;
    sec: number;
    loop: boolean;
    strength: [number, number];
    path: ShakePath;
    origin: [number, number];
    blocking: boolean;
}

export interface SimItem {
    data: ShownItem;
    alpha: number;
    tween: FadeTween | null;
}

interface GrayTween {
    start: number;
    sec: number;
    from: number;
    to: number;
    keep: boolean;
    blocking: boolean;
    done: boolean;
}

export interface SimObject {
    id: number;
    url: string;
    pose: Pose;
    tweens: PoseTween[];
    alpha: number;
    fades: FadeTween[];
    layer?: ImageLayer;
}

interface SimLayer {
    front: SimObject | null;
    back: SimObject | null;
}

type Seed = { url: string; pose: Pose; layer?: ImageLayer };

export interface Sim {
    layers: Record<LayerTarget, SimLayer>;
    ids: number;
    gray: { value: number; tweens: GrayTween[] };
    blocker: { value: Rgba; tween: BlockerTween | null };
    curtains: Record<number, SimCurtain>;
    kvs: Record<string, SimKv>;
    item: SimItem | null;
    slots: SlotSims;
    cg: Record<string, SimCg>;
    camera: { offset: [number, number]; shake: CameraShaking | null };
    stickersOut: Record<string, { overlay: Overlay; alpha: number; tween: FadeTween }>;
    stickers: Record<string, SimSticker>;
    /** A clip running, by the owner's `seq`: a spell sticker's reveal, a location stamp's clip. */
    spells: Record<number, { start: number; sec: number }>;
    spellsDone: Record<number, true>;
    stamps: Record<number, { start: number; sec: number }>;
    /** Keyed `widget:seq`: a slot being hidden keeps fading while the widget id shows a fresh one. */
    cutins: Record<string, SimCutin>;
    dialog: { alpha: number; tween: FadeTween | null };
    interludes: Record<string, SimInterlude>;
    now: number;
    instant: boolean;
}

const KEYS = ["x", "y", "xScale", "yScale"] as const;
const LINEAR = (u: number) => u;
const OUT_QUAD = easeCurve(DOTWEEN_DEFAULT_EASE_NAME) ?? LINEAR;

export function createSim(
    seed: {
        image?: Seed;
        background?: Seed;
        gray?: number;
        blocker?: Rgba;
        curtains?: CurtainSeed;
        kvs?: Record<string, { seq: number; value: number }>;
        item?: ShownItem;
        slots?: Partial<Record<Slot, SlotSeed>>;
        cg?: CgItem[];
        cutins?: Record<string, Cutin>;
        interludes?: Record<string, InterludePanel>;
        dialog?: boolean;
        shake?: ShakeLoop & { at: number };
        spells?: number[];
        stamps?: Record<number, number>;
    } = {},
    instant = false,
): Sim {
    let ids = 0;
    const obj = (s?: Seed): SimObject | null => (s ? { id: ++ids, url: s.url, pose: { ...s.pose }, tweens: [], alpha: 1, fades: [], ...(s.layer ? { layer: s.layer } : {}) } : null);
    const layers = { image: { front: obj(seed.image), back: null }, background: { front: obj(seed.background), back: null } };
    const curtains = Object.fromEntries(Object.entries(seed.curtains ?? {}).map(([d, c]) => [d, { fill: c.fill, alpha: c.alpha, grad: c.grad, feather: c.feather === true, tweens: [] }]));
    return {
        layers,
        ids,
        gray: { value: seed.gray ?? 0, tweens: [] },
        blocker: { value: seed.blocker ? { ...seed.blocker } : { a: 0, r: 0, g: 0, b: 0 }, tween: null },
        curtains,
        kvs: Object.fromEntries(Object.entries(seed.kvs ?? {}).map(([id, k]) => [id, { seq: k.seq, value: k.value, tween: null }])),
        item: seed.item ? { data: seed.item, alpha: 1, tween: null } : null,
        slots: createSlots(seed.slots),
        camera: { offset: [0, 0], shake: seed.shake && !instant ? loopingShake(seed.shake, seed.shake.at) : null },
        stickersOut: {},
        stickers: {},
        spells: {},
        spellsDone: Object.fromEntries((seed.spells ?? []).map((seq) => [seq, true as const])),
        stamps: Object.fromEntries(Object.entries(seed.stamps ?? {}).map(([seq, start]) => [seq, { start, sec: STAMP_CLIP_END }])),
        interludes: Object.fromEntries(
            Object.entries(seed.interludes ?? {})
                .filter(([, p]) => !p.legacy)
                .map(([ch, p]) => [ch, { panel: p, v: interludeValues(p), target: interludeValues(p), tweens: [], fade: 1, fadeTween: null }]),
        ),
        dialog: { alpha: seed.dialog === false ? 0 : 1, tween: null },
        cutins: Object.fromEntries(Object.entries(seed.cutins ?? {}).map(([w, c]) => [`${w}:${c.seq}`, { cutin: c, geo: geoOf(c), geos: [], reveal: 1, reveals: [], closing: false, face: faceOf(c) }])),
        cg: Object.fromEntries((seed.cg ?? []).map((c, i) => [c.key, cgOf(-1 - i, c, c)])),
        now: 0,
        instant,
    };
}

const endOf = (t: { start: number; sec: number }) => t.start + t.sec * 1000;

// Tweens that ended since the last step write their end at their own end time, oldest end first; the live ones write after, at `now`.
function stepObject(o: SimObject, now: number): void {
    const ended = o.tweens.filter((t) => !t.done && !t.loop && now > endOf(t)).sort((p, q) => endOf(p) - endOf(q));
    for (const t of ended) {
        o.pose = { ...t.to };
        t.done = true;
    }
    for (const t of o.tweens) {
        if (t.done) continue;
        let u = t.sec > 0 ? (now - t.start) / (t.sec * 1000) : 1;
        if (t.loop) u = t.sec > 0 ? u % 1 : 1;
        else if (u >= 1) {
            o.pose = { ...t.to };
            t.done = true;
            continue;
        }
        const k = t.curve(Math.max(0, u));
        o.pose = Object.fromEntries(KEYS.map((key) => [key, t.from[key] + (t.to[key] - t.from[key]) * k])) as unknown as Pose;
    }
}

// The fade's OnKill (`<_ExecuteImage>b__0`) resets whatever is the back image when it fires.
function completeFade(layer: SimLayer, o: SimObject, t: FadeTween): void {
    o.alpha = t.to;
    t.done = true;
    layer.back = null;
}

function stepFades(layer: SimLayer, now: number): void {
    const live = () => [layer.front, layer.back].filter((o): o is SimObject => o !== null);
    const ended = live()
        .flatMap((o) => o.fades.filter((t) => !t.done && now > endOf(t)).map((t) => ({ o, t })))
        .sort((p, q) => endOf(p.t) - endOf(q.t));
    for (const { o, t } of ended) if (live().includes(o)) completeFade(layer, o, t);
    const running = live().flatMap((o) => o.fades.filter((t) => !t.done).map((t) => ({ o, t })));
    for (const { o, t } of running.sort((p, q) => p.t.start - q.t.start)) {
        if (!live().includes(o)) continue;
        const u = Math.max(0, (now - t.start) / (t.sec * 1000));
        if (u >= 1) completeFade(layer, o, t);
        else o.alpha = t.from + (t.to - t.from) * u;
    }
}

function stepCurtain(c: SimCurtain, now: number): void {
    const ended = c.tweens.filter((t) => !t.done && now > endOf(t)).sort((p, q) => endOf(p) - endOf(q));
    for (const t of ended) {
        c[t.prop] = t.to;
        t.done = true;
    }
    for (const t of c.tweens) {
        if (t.done || now < t.start) continue;
        const u = (now - t.start) / (t.sec * 1000);
        c[t.prop] = u >= 1 ? t.to : t.from + (t.to - t.from) * OUT_QUAD(u);
        if (u >= 1) t.done = true;
    }
}

// Both photo-slot fades block (`_ExecuteHideItem` returns 1), so one never overlaps another; a finished hide is `_Reset`.
function settleItem(sim: Sim, t: FadeTween): void {
    t.done = true;
    if (t.to === 0) sim.item = null;
    else if (sim.item) sim.item.alpha = t.to;
}

function stepItem(sim: Sim, now: number): void {
    const t = sim.item?.tween;
    if (!sim.item || !t || t.done) return;
    const u = (now - t.start) / (t.sec * 1000);
    if (u >= 1) settleItem(sim, t);
    else sim.item.alpha = t.from + (t.to - t.from) * OUT_QUAD(Math.max(0, u));
}

const cgOf = (id: number, item: CgItem, pose: CgPose): SimCg => ({ id, item, pose: { x: pose.x, y: pose.y, scale: pose.scale, alpha: pose.alpha, rotate: pose.rotate }, group: 1, tweens: [], hide: null });

function stepCg(sim: Sim, now: number): void {
    for (const [key, c] of Object.entries(sim.cg)) {
        const ended = c.tweens.filter((t) => !t.done && now > endOf(t)).sort((p, q) => endOf(p) - endOf(q));
        for (const t of ended) {
            c.pose[t.prop] = t.to;
            t.done = true;
        }
        for (const t of c.tweens) {
            if (t.done || now < t.start) continue;
            const u = (now - t.start) / (t.sec * 1000);
            c.pose[t.prop] = u >= 1 ? t.to : t.from + (t.to - t.from) * OUT_QUAD(u);
            if (u >= 1) t.done = true;
        }
        const h = c.hide;
        if (h && !h.done) {
            const u = (now - h.start) / (h.sec * 1000);
            if (u >= 1) delete sim.cg[key];
            else c.group = h.from + (h.to - h.from) * OUT_QUAD(Math.max(0, u));
        }
    }
}

function stepInterludes(sim: Sim, now: number): void {
    for (const il of Object.values(sim.interludes)) {
        const write = (t: ValueTween, u: number) => {
            const from = t.from ?? il.v;
            const k = cssEaseOut(u);
            il.v = { ...il.v, ...Object.fromEntries(Object.entries(t.to).map(([key, to]) => [key, (from[key] ?? to) + (to - (from[key] ?? to)) * k])) };
        };
        for (const t of il.tweens.filter((t) => !t.done && now > endOf(t)).sort((p, q) => endOf(p) - endOf(q))) {
            write(t, 1);
            t.done = true;
        }
        for (const t of il.tweens) {
            if (t.done) continue;
            const u = Math.min(1, Math.max(0, (now - t.start) / (t.sec * 1000)));
            write(t, u);
            if (u >= 1) t.done = true;
        }
        il.tweens = il.tweens.filter((t) => !t.done);
        const f = il.fadeTween;
        if (f && !f.done) {
            const u = Math.min(1, Math.max(0, (now - f.start) / (f.sec * 1000)));
            il.fade = f.from + (f.to - f.from) * OUT_QUAD(u);
            if (u >= 1) f.done = true;
        }
    }
}

function stepCutins(sim: Sim, now: number): void {
    for (const [key, c] of Object.entries(sim.cutins)) {
        const live = [...c.geos.filter((t) => !t.done)].sort((p, q) => p.start - q.start);
        for (const t of live.filter((t) => now > endOf(t)).sort((p, q) => endOf(p) - endOf(q))) {
            c.geo = { ...t.to };
            t.done = true;
        }
        for (const t of live) {
            if (t.done) continue;
            const u = Math.min(1, Math.max(0, (now - t.start) / (t.sec * 1000)));
            const k = OUT_QUAD(u);
            c.geo = Object.fromEntries((Object.keys(t.to) as (keyof CutinGeo)[]).map((p) => [p, t.from[p] + (t.to[p] - t.from[p]) * k])) as unknown as CutinGeo;
            if (u >= 1) t.done = true;
        }
        for (const t of c.reveals) {
            if (t.done) continue;
            const u = Math.min(1, Math.max(0, (now - t.start) / (t.sec * 1000)));
            c.reveal = t.from + (t.to - t.from) * OUT_QUAD(u);
            if (u >= 1) t.done = true;
        }
        // `OnRecycle` when the hide completes.
        stepSlots(c.face, now);
        if (c.closing && c.reveals.every((t) => t.done)) delete sim.cutins[key];
    }
}

const loopingShake = (s: ShakeLoop, start: number): CameraShaking => ({
    start,
    sec: s.sec,
    loop: true,
    strength: [s.xStrength, s.yStrength],
    path: shakePath({ seconds: s.sec, strength: [s.xStrength, s.yStrength], vibrato: s.vibrato, randomness: s.randomness, fadeOut: s.fadeOut, vector: true, seed: s.seed }),
    origin: [0, 0],
    blocking: false,
});

// `<_ExecuteCameraShake>b__0` zeroes the scene root when a finite shake completes.
function stepCamera(sim: Sim, now: number): void {
    const s = sim.camera.shake;
    if (!s) return;
    const elapsed = (now - s.start) / 1000;
    if (!s.loop && elapsed >= s.sec) {
        sim.camera = { offset: [0, 0], shake: null };
        return;
    }
    const lap = s.loop ? elapsed % s.sec : elapsed;
    const [x, y] = shakeAt(s.path, s.sec * OUT_QUAD(Math.max(0, Math.min(1, lap / s.sec))));
    sim.camera.offset = [s.origin[0] + x, s.origin[1] + y];
}

function stepGray(sim: Sim, now: number): void {
    const ended = sim.gray.tweens.filter((t) => !t.done && now > endOf(t)).sort((p, q) => endOf(p) - endOf(q));
    for (const t of ended) {
        sim.gray.value = t.keep ? t.to : 0;
        t.done = true;
    }
    for (const t of sim.gray.tweens) {
        if (t.done) continue;
        const u = t.sec > 0 ? (now - t.start) / (t.sec * 1000) : 1;
        if (u >= 1) {
            sim.gray.value = t.keep ? t.to : 0;
            t.done = true;
        } else sim.gray.value = t.from + (t.to - t.from) * OUT_QUAD(Math.max(0, u));
    }
}

function stepBlocker(sim: Sim, now: number): void {
    const t = sim.blocker.tween;
    if (!t || t.done) return;
    const u = t.sec > 0 ? (now - t.start) / (t.sec * 1000) : 1;
    if (u >= 1) t.done = true;
    const k = OUT_QUAD(Math.min(1, Math.max(0, u)));
    const mix = (key: keyof Rgba) => t.from[key] + (t.to[key] - t.from[key]) * k;
    sim.blocker.value = { a: mix("a"), r: mix("r"), g: mix("g"), b: mix("b") };
}

function writeSticker(s: SimSticker, now: number): void {
    const end = (t: StickerTween) => t.start + t.sec * 1000;
    const captured = s.tweens.filter((t) => !t.done && t.from !== null && now >= t.start);
    for (const t of captured.filter((t) => now >= end(t)).sort((p, q) => end(p) - end(q))) {
        stickerWrite(s.pose, t.prop, t.to);
        t.done = true;
    }
    for (const t of captured) {
        if (t.done || !t.from) continue;
        const k = OUT_QUAD((now - t.start) / (t.sec * 1000));
        const from = t.from;
        stickerWrite(
            s.pose,
            t.prop,
            t.to.map((v, i) => from[i] + (t.prop === "rotate" ? shortestTurn(from[i], v) : v - from[i]) * k),
        );
    }
}

// A nested tween reads its start value when the Sequence first reaches it, so starts are visited in time order.
function stepStickers(sim: Sim, now: number): void {
    for (const s of Object.values(sim.stickers)) {
        for (;;) {
            const next = s.tweens.filter((t) => !t.done && t.from === null && t.start <= now).sort((p, q) => p.start - q.start)[0];
            if (!next) break;
            writeSticker(s, next.start);
            for (const t of s.tweens) if (!t.done && t.from === null && t.start === next.start) t.from = stickerRead(s.pose, t.prop);
        }
        writeSticker(s, now);
        s.tweens = live(s.tweens);
    }
    for (const [seq, c] of Object.entries(sim.spells))
        if (now - c.start >= c.sec * 1000) {
            delete sim.spells[Number(seq)];
            sim.spellsDone[Number(seq)] = true;
        }
    for (const [seq, c] of Object.entries(sim.stamps)) if (now - c.start >= c.sec * 1000) delete sim.stamps[Number(seq)];
}

const live = <T extends { done: boolean }>(ts: T[]): T[] => (ts.some((t) => t.done) ? ts.filter((t) => !t.done) : ts);

/** Drops tweens whose end has been written, so a long story does not slow every frame. */
function prune(sim: Sim): void {
    for (const layer of Object.values(sim.layers))
        for (const o of [layer.front, layer.back])
            if (o) {
                o.tweens = live(o.tweens);
                o.fades = live(o.fades);
            }
    sim.gray.tweens = live(sim.gray.tweens);
    for (const c of Object.values(sim.curtains)) c.tweens = live(c.tweens);
    for (const c of Object.values(sim.cg)) c.tweens = live(c.tweens);
    for (const c of Object.values(sim.cutins)) {
        c.geos = live(c.geos);
        c.reveals = live(c.reveals);
    }
}

export function stepSim(sim: Sim, now: number): void {
    if (now <= sim.now) return;
    sim.now = now;
    stepBlocker(sim, now);
    for (const layer of Object.values(sim.layers)) {
        stepFades(layer, sim.now);
        for (const o of [layer.front, layer.back]) if (o) stepObject(o, sim.now);
    }
    for (const c of Object.values(sim.curtains)) stepCurtain(c, sim.now);
    for (const k of Object.values(sim.kvs)) {
        const kt = k.tween;
        if (!kt || kt.done || sim.now < kt.start) continue;
        const u = Math.min(1, (sim.now - kt.start) / (kt.sec * 1000));
        k.value = kt.from + (kt.to - kt.from) * kt.curve(u);
        if (u >= 1) kt.done = true;
    }
    stepItem(sim, sim.now);
    stepSlots(sim.slots, sim.now);
    stepCg(sim, sim.now);
    stepCamera(sim, sim.now);
    stepCutins(sim, sim.now);
    stepInterludes(sim, sim.now);
    stepStickers(sim, sim.now);
    prune(sim);
    const dt = sim.dialog.tween;
    if (dt && !dt.done) {
        const u = Math.min(1, Math.max(0, (sim.now - dt.start) / (dt.sec * 1000)));
        sim.dialog.alpha = dt.from + (dt.to - dt.from) * u;
        if (u >= 1) dt.done = true;
    }
    for (const [id, o] of Object.entries(sim.stickersOut)) {
        const u = (sim.now - o.tween.start) / (o.tween.sec * 1000);
        if (u >= 1) delete sim.stickersOut[id];
        else o.alpha = o.tween.from * (1 - OUT_QUAD(Math.max(0, u)));
    }
    stepGray(sim, sim.now);
}

/** Applies one event at absolute time `at` (ms), after stepping to it so a tween starts from the live value. */
export function applyEvent(sim: Sim, e: ClockEvent, at: number): void {
    stepSim(sim, at);
    const t = sim.now;
    if (isSlotEvent(e)) applySlotEvent(sim.slots, e, t, sim.instant);
    else if (e.kind === "cutinShow" || e.kind === "cutinUpdate" || e.kind === "cutinHide") {
        // `Show`/`SlotUpdate`/`Hide` kill nothing: an update lerps from the values it captures now, the newer writing last.
        const sec = sim.instant ? 0 : e.sec;
        const key = Object.keys(sim.cutins).find((k) => k.startsWith(`${e.widget}:`) && !sim.cutins[k].closing);
        const c = key ? sim.cutins[key] : undefined;
        if (e.kind === "cutinShow") {
            const fresh: SimCutin = { cutin: e.cutin, geo: geoOf(e.cutin), geos: [], reveal: sec > 0 ? 0 : 1, reveals: [], closing: false, face: faceOf(e.cutin) };
            if (sec > 0) fresh.reveals.push({ start: t, sec, from: 0, to: 1, blocking: e.blocking, done: false });
            sim.cutins[`${e.widget}:${e.cutin.seq}`] = fresh;
        } else if (c && e.kind === "cutinUpdate") {
            const inner = c.face.slots.m;
            // `Set` with the same key only re-tints to white, which it already is.
            if (!inner || foreOf(inner).name !== e.cutin.name) applySlotEvent(c.face, { at: e.at, slot: "m", kind: "slotSet", mode: "swap", name: e.cutin.name, sprite: e.cutin.sprite, rgb: 1, alphaFrom: 0, alphaTo: 1, sec, resetPos: false, blocking: e.blocking }, t, sim.instant);
            c.cutin = e.cutin;
            if (sec > 0) c.geos.push({ start: t, sec, from: { ...c.geo }, to: geoOf(e.cutin), blocking: e.blocking, done: false });
            else c.geo = geoOf(e.cutin);
        } else if (c && key) {
            c.closing = true;
            if (sec > 0) c.reveals.push({ start: t, sec, from: c.reveal, to: 0, blocking: e.blocking, done: false });
            else delete sim.cutins[key];
        }
    } else if (e.kind === "interlude") {
        if (!e.panel || e.panel.legacy) {
            delete sim.interludes[e.channel];
            return;
        }
        const target = interludeValues(e.panel);
        const live = sim.interludes[e.channel];
        const sec = sim.instant ? 0 : e.sec;
        const fresh = !live || live.panel.fadeIn?.seq !== e.panel.fadeIn?.seq;
        const il: SimInterlude = live && !fresh ? { ...live, panel: e.panel } : { panel: e.panel, v: live?.v ?? target, target: live?.target ?? {}, tweens: live?.tweens ?? [], fade: 1, fadeTween: null };
        const known = Object.fromEntries(Object.entries(target).filter(([k]) => k in il.target));
        const changed = Object.fromEntries(Object.entries(known).filter(([k, v]) => il.target[k] !== v));
        il.v = { ...Object.fromEntries(Object.entries(il.v).filter(([k]) => k in target)), ...Object.fromEntries(Object.entries(target).filter(([k]) => !(k in il.target))) };
        if (!live || sec <= 0) il.v = { ...il.v, ...changed };
        else if (Object.keys(changed).length > 0) il.tweens.push({ start: t, sec, from: Object.fromEntries(Object.keys(changed).map((k) => [k, il.v[k] ?? changed[k]])), to: changed, blocking: e.blocking, done: false });
        il.target = target;
        // `ShowCutinMask` style 1/2 opens the window with `DOFade(1, 3)`.
        if (fresh && e.panel.fadeIn && !sim.instant) {
            il.fade = 0;
            il.fadeTween = { start: t, sec: e.panel.fadeIn.sec, from: 0, to: 1, blocking: false, done: false };
        }
        sim.interludes[e.channel] = il;
    } else if (e.kind === "dialog") {
        // `DialogPanel._SetHiddenInternal`: DOKill without completing, then a linear DOFade from the live alpha.
        const to = e.visible ? 1 : 0;
        const sec = sim.instant ? 0 : e.sec;
        sim.dialog = sec > 0 ? { alpha: sim.dialog.alpha, tween: { start: t, sec, from: sim.dialog.alpha, to, blocking: false, done: false } } : { alpha: to, tween: null };
    } else if (e.kind === "stickerOut") {
        // `HideSticker`: the view fades out over its duration (0.15 s when none) from its live alpha, OutQuad, into the pool; `alpha` scales the overlay's own.
        const from = 1;
        const tweened = sim.stickers[e.id];
        delete sim.stickers[e.id];
        const overlay = tweened && tweened.born === e.overlay.born ? { ...e.overlay, ...tweened.pose } : e.overlay;
        if (sim.instant || e.sec <= 0) delete sim.stickersOut[e.id];
        else sim.stickersOut[e.id] = { overlay, alpha: from, tween: { start: t, sec: e.sec, from, to: 0, blocking: false, done: false } };
    } else if (e.kind === "stickerSeq") {
        // `BuildSequence` runs each step's `CreateTween`, which writes its from-value at once, then plays.
        const live = sim.stickers[e.id];
        const s = live && live.born === e.born ? live : { born: e.born, pose: { ...e.base }, tweens: [] };
        sim.stickers[e.id] = s;
        for (const step of e.steps) stickerWrite(s.pose, step.prop, step.from);
        for (const step of e.steps) {
            if (sim.instant) stickerWrite(s.pose, step.prop, step.to);
            else s.tweens.push({ prop: step.prop, from: null, to: step.to, start: t + step.start * 1000, sec: step.sec, done: false });
        }
    } else if (e.kind === "spellShow") {
        if (!sim.instant && e.sec > 0) sim.spells[e.seq] = { start: t, sec: e.sec };
        else sim.spellsDone[e.seq] = true;
    } else if (e.kind === "stamp") {
        sim.stamps[e.seq] = { start: t, sec: e.sec };
    } else if (e.kind === "shake") {
        // Every shake first `DOKill(_sceneRoot, complete=true)`s the running one: a finite one completes and zeroes the root.
        const live = sim.camera.shake;
        // INFERENCE: `Complete` refuses an infinite loop, so it is only killed and the root keeps its offset.
        const origin: [number, number] = live?.loop ? [...sim.camera.offset] : [0, 0];
        if (e.stop || sim.instant || e.sec <= 0) {
            sim.camera = { offset: e.stop ? [0, 0] : origin, shake: null };
            return;
        }
        const path = shakePath({ seconds: e.sec, strength: [e.xStrength, e.yStrength], vibrato: e.vibrato, randomness: e.randomness, fadeOut: e.fadeOut, vector: true, seed: e.seed });
        sim.camera = { offset: origin, shake: { start: t, sec: e.sec, loop: e.loop, strength: [e.xStrength, e.yStrength], path, origin, blocking: e.blocking } };
    } else if (e.kind === "cgShow") {
        // `_ShowItem` destroys an item with the same key at once and builds a fresh one; each part starts from its explicit from-value.
        const c = cgOf(++sim.ids, e.item, e.from);
        sim.cg[e.item.key] = c;
        for (const [prop, w] of Object.entries(e.tweens) as [keyof CgPose, { sec: number; delay: number }][]) {
            if (sim.instant || w.sec <= 0) c.pose[prop] = e.item[prop];
            else c.tweens.push({ prop, start: t + w.delay * 1000, sec: w.sec, from: e.from[prop], to: e.item[prop], blocking: e.blocking, done: false });
        }
    } else if (e.kind === "cgHide") {
        // `AVGShowItemCgSlot.Hide`: the CanvasGroup fades from its live alpha with no kill; the item goes when it ends.
        for (const key of e.keys ?? Object.keys(sim.cg)) {
            const c = sim.cg[key];
            if (!c) continue;
            if (sim.instant || e.sec <= 0) delete sim.cg[key];
            else c.hide = { start: t, sec: e.sec, from: c.group, to: 0, blocking: e.blocking, done: false };
        }
    } else if (e.kind === "itemShow" || e.kind === "itemHide") {
        const sec = sim.instant ? 0 : e.sec;
        if (e.kind === "itemShow") sim.item = { data: e.item, alpha: 0, tween: null };
        if (!sim.item) return;
        const tween: FadeTween = { start: t, sec, from: e.kind === "itemShow" ? 0 : 1, to: e.kind === "itemShow" ? 1 : 0, blocking: true, done: false };
        sim.item.alpha = tween.from;
        sim.item.tween = tween;
        if (sec <= 0) settleItem(sim, tween);
    } else if (e.kind === "curtain") {
        // A later command kills nothing: every Sequence runs on, newest writing last; `afrom` defaults to the live alpha.
        sim.curtains[e.direction] ??= { fill: 0, alpha: 1, grad: e.grad, feather: e.feather === true, tweens: [] };
        const c = sim.curtains[e.direction];
        const live = c.alpha;
        const sec = sim.instant ? 0 : e.sec;
        c.grad = e.grad;
        c.feather = e.feather === true;
        c.fill = e.fillFrom;
        c.alpha = 1;
        if (sec <= 0) {
            c.fill = e.fillTo;
            if (e.alphaTo >= 0) c.alpha = e.alphaTo;
            return;
        }
        const start = t + e.delay * 1000;
        if (e.alphaTo >= 0) {
            c.alpha = e.alphaFrom ?? live;
            c.tweens.push({ prop: "alpha", start, sec, from: c.alpha, to: e.alphaTo, blocking: e.blocking, done: false });
        }
        c.tweens.push({ prop: "fill", start, sec, from: e.fillFrom, to: e.fillTo, blocking: e.blocking, done: false });
    } else if (e.kind === "kvEntry") {
        // `PlayEntry` tweens on the scaled clock with DOTween's default ease, OutQuad; a newer entry replaces the holder's scrub.
        const sec = sim.instant ? 0 : e.sec;
        sim.kvs[e.id] = sec > 0 ? { seq: e.seq, value: e.from, tween: { start: t, sec, from: e.from, to: e.to, curve: easeCurve(e.ease) ?? LINEAR, blocking: e.blocking, done: false } } : { seq: e.seq, value: e.to, tween: null };
    } else if (e.kind === "curtainClear") {
        // `HideCurtain` DOKills the rect, which reaches only an earlier hide: the Sequences run on, the newer write winning.
        const sec = sim.instant ? 0 : e.sec;
        for (const [d, c] of Object.entries(sim.curtains)) {
            if (sec <= 0) {
                // INFERENCE: `ResetCurtain` deactivates the curtain, so a Sequence still running draws nothing until the next command.
                delete sim.curtains[Number(d)];
                continue;
            }
            for (const w of c.tweens) if (w.standalone) w.done = true;
            c.tweens.push({ prop: "fill", start: t, sec, from: c.fill, to: 0, blocking: false, done: false, standalone: true });
        }
    } else if (e.kind === "blocker") {
        // One DOColor per command: `DOKill` cuts the running one, which then never finishes.
        const prev = sim.blocker.tween;
        const cutFadeOut = prev !== null && !prev.done && prev.sec > 0 && Math.abs(prev.to.a) < 1e-6;
        const live = sim.blocker.value;
        const from = { a: e.from.a ?? live.a, r: e.from.r ?? live.r, g: e.from.g ?? live.g, b: e.from.b ?? live.b };
        const sec = sim.instant ? 0 : e.sec;
        sim.blocker.tween = { start: t, sec, from, to: { ...e.to }, blocking: e.blocking, done: false, cutFadeOut };
        sim.blocker.value = sec > 0 ? from : { ...e.to };
        if (sec <= 0) sim.blocker.tween.done = true;
    } else if (e.kind === "gray") {
        const sec = sim.instant ? 0 : e.sec;
        const from = e.from ?? sim.gray.value;
        sim.gray.tweens.push({ start: t, sec, from, to: e.to, keep: e.keep, blocking: e.blocking, done: sec <= 0 });
        sim.gray.value = sec > 0 ? from : e.keep ? e.to : 0;
    } else if (e.kind === "show" || e.kind === "hide") {
        // `_SwapImages` after DOKilling the back object, then one linear DOFade: the new front from 0 to 1, or on a failed load the old front to 0 from where it stands.
        const layer = sim.layers[e.target];
        const sec = sim.instant ? 0 : (e.sec ?? 0);
        layer.back = layer.front;
        layer.front = e.kind === "show" ? { id: ++sim.ids, url: e.url, pose: { ...e.pose }, tweens: [], alpha: 0, fades: [], ...(e.layer ? { layer: e.layer } : {}) } : null;
        const o = layer.front ?? layer.back;
        const fade: FadeTween = { start: t, sec, from: o?.alpha ?? 0, to: e.kind === "show" ? 1 : 0, blocking: (e.blocking ?? false) && sec > 0, done: false };
        if (!o || sec <= 0) {
            if (o) o.alpha = fade.to;
            layer.back = null;
        } else o.fades.push(fade);
    } else {
        const o = sim.layers[e.target].front;
        if (!o) return;
        const live = o.pose;
        const fill = (v: Partial<Pose>): Pose => ({ x: v.x ?? live.x, y: v.y ?? live.y, xScale: v.xScale ?? live.xScale, yScale: v.yScale ?? live.yScale });
        const from = fill(e.from);
        const to = fill(e.to);
        const sec = sim.instant ? 0 : e.sec;
        // The new tween is the newest writer this instant: its from-value, or its end for a zero duration (`Complete`).
        o.pose = sec > 0 ? from : to;
        o.tweens.push({ start: t, sec, curve: easeCurve(e.ease ?? "linear") ?? LINEAR, from, to, loop: e.loop && sec > 0, blocking: e.blocking, done: sec <= 0 });
    }
}

/** A skipped wait: the tweens it was waiting on finish now, in creation order; the rest run on. */
export function finishBlocking(sim: Sim, now: number): void {
    stepSim(sim, now);
    for (const layer of Object.values(sim.layers)) {
        const held = [layer.front, layer.back].flatMap((o) => (o ? o.fades.filter((t) => !t.done && t.blocking).map((t) => ({ o, t })) : [])).sort((p, q) => p.t.start - q.t.start);
        for (const { o, t } of held) if (o === layer.front || o === layer.back) completeFade(layer, o, t);
    }
    for (const layer of Object.values(sim.layers))
        for (const o of [layer.front, layer.back])
            if (o)
                for (const t of o.tweens)
                    if (!t.done && t.blocking && !t.loop) {
                        o.pose = { ...t.to };
                        t.done = true;
                    }
    const bt = sim.blocker.tween;
    if (bt && !bt.done && bt.blocking) {
        bt.done = true;
        sim.blocker.value = { ...bt.to };
    }
    finishBlockingSlots(sim.slots, now);
    if (sim.camera.shake?.blocking) sim.camera = { offset: [0, 0], shake: null };
    for (const il of Object.values(sim.interludes))
        for (const t of il.tweens)
            if (!t.done && t.blocking) {
                il.v = { ...il.v, ...t.to };
                t.done = true;
            }
    for (const c of Object.values(sim.cutins)) {
        finishBlockingSlots(c.face, now);
        for (const t of c.geos)
            if (!t.done && t.blocking) {
                c.geo = { ...t.to };
                t.done = true;
            }
        for (const t of c.reveals)
            if (!t.done && t.blocking) {
                c.reveal = t.to;
                t.done = true;
            }
    }
    for (const [key, c] of Object.entries(sim.cg)) {
        for (const t of c.tweens)
            if (!t.done && t.blocking) {
                c.pose[t.prop] = t.to;
                t.done = true;
            }
        if (c.hide && !c.hide.done && c.hide.blocking) delete sim.cg[key];
    }
    const it = sim.item?.tween;
    if (it && !it.done) settleItem(sim, it);
    for (const c of Object.values(sim.curtains))
        for (const t of c.tweens)
            if (!t.done && t.blocking) {
                c[t.prop] = t.to;
                t.done = true;
            }
    for (const k of Object.values(sim.kvs))
        if (k.tween && !k.tween.done && k.tween.blocking) {
            k.value = k.tween.to;
            k.tween.done = true;
            k.tween.cut = true;
        }
    for (const t of sim.gray.tweens)
        if (!t.done && t.blocking) {
            sim.gray.value = t.keep ? t.to : 0;
            t.done = true;
        }
    stepSim(sim, now);
}

export function running(sim: Sim): boolean {
    return (
        slotsRunning(sim.slots) ||
        sim.camera.shake !== null ||
        Object.keys(sim.stickersOut).length > 0 ||
        Object.values(sim.stickers).some((s) => s.tweens.length > 0) ||
        Object.keys(sim.spells).length > 0 ||
        Object.keys(sim.stamps).length > 0 ||
        (sim.dialog.tween !== null && !sim.dialog.tween.done) ||
        Object.values(sim.interludes).some((il) => il.tweens.length > 0 || (il.fadeTween !== null && !il.fadeTween.done)) ||
        Object.values(sim.cutins).some((c) => c.closing || c.geos.some((t) => !t.done) || c.reveals.some((t) => !t.done) || slotsRunning(c.face)) ||
        Object.values(sim.cg).some((c) => c.hide !== null || c.tweens.some((t) => !t.done)) ||
        sim.gray.tweens.some((t) => !t.done) ||
        (sim.item?.tween != null && !sim.item.tween.done) ||
        Object.values(sim.curtains).some((c) => c.tweens.some((t) => !t.done)) ||
        Object.values(sim.kvs).some((k) => k.tween !== null && !k.tween.done) ||
        (sim.blocker.tween !== null && !sim.blocker.tween.done) ||
        Object.values(sim.layers).some((l) => [l.front, l.back].some((o) => o?.tweens.some((t) => !t.done) || o?.fades.some((t) => !t.done)))
    );
}

/** The objects a panel draws, back first. */
export function objectsOf(sim: Sim, target: LayerTarget): SimObject[] {
    const { front, back } = sim.layers[target];
    return [back, front].filter((o): o is SimObject => o !== null);
}
