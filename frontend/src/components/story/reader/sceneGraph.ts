/**
 * THE SCENE CAMERA'S LAYERS AS DATA, in canvas px (1280x720, y down): each stage layer pulls its nodes for a moment, the
 * renderer draws them and tests read the same pull through `snapshot`. Leaves blend straight, UGUI's vertex alpha law.
 */

import type { PostBlurParams } from "#/lib/story/bgeffect";
import { CANVAS_H, CANVAS_W } from "#/lib/story/canvas";
import { color32 } from "#/lib/story/scene";
import { canvasByte } from "#/lib/story/uiPrefab";
import { type GrayPassParams, gateMaterial } from "./grayPass";

export type Affine = readonly [a: number, b: number, c: number, d: number, tx: number, ty: number];

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

export function mul(m: Affine, n: Affine): Affine {
    return [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
}

export const translate = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];
export const scale = (x: number, y: number = x): Affine => [x, 0, 0, y, 0, 0];

/** CSS `rotate(deg)`: clockwise on a y-down screen. */
export function rotate(deg: number): Affine {
    if (deg === 0) return IDENTITY;
    const r = (deg * Math.PI) / 180;
    const c = Math.cos(r);
    const s = Math.sin(r);
    return [c, s, -s, c, 0, 0];
}

export const compose = (...ms: Affine[]): Affine => ms.reduce((acc, m) => mul(acc, m), IDENTITY);

export const about = (ox: number, oy: number, m: Affine): Affine => compose(translate(ox, oy), m, translate(-ox, -oy));

export function apply(m: Affine, x: number, y: number): [number, number] {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function invert(m: Affine): Affine {
    const det = m[0] * m[3] - m[1] * m[2];
    if (det === 0) return IDENTITY;
    const [a, b, c, d, tx, ty] = m;
    return [d / det, -b / det, -c / det, a / det, (c * ty - d * tx) / det, (b * tx - a * ty) / det];
}

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Size {
    w: number;
    h: number;
}

export type SceneFit = "fill" | "cover" | "contain";

export interface SceneColor {
    kind: "grayscale" | "invert";
    amount: number;
}

/** `MathUtil.GT(amount, 0)` is `0 + 9.999999747e-6 < amount` (0x3727c5ac): a focus-out channel counts, and an item gets its ghost, only above this. */
export const FOCUS_EPS = Math.fround(9.999999747378752e-6);

export interface SceneFocus {
    amount: number;
    colour: 0 | 1 | 2;
    blur: boolean;
}

export interface SceneFilters {
    focus?: SceneFocus | null;
    blur?: number;
    color?: SceneColor | null;
    /** The black ramp: colour times clamp((t - start) / (end - start)) down the box, alpha kept. */
    ramp?: { start: number; end: number; box: Rect } | null;
}

interface NodeBase {
    key: string;
    tag?: Readonly<Record<string, string>>;
}

/** An image in a box, or centred on a point at the texture's own size when the box has no size. */
export interface ScenePlate extends NodeBase {
    kind: "plate";
    url: string;
    box: Rect | { cx: number; cy: number };
    fit?: SceneFit;
    tile?: Size;
    alpha: number;
    tint?: number;
    soft?: true;
}

/** A body texture with its face patch cut in at `face` (body texture pixels against `size`, else the texture's own size). */
export interface SceneBody extends NodeBase {
    kind: "body";
    box: Rect;
    bodyUrl: string;
    faceUrl?: string;
    face?: Rect | null;
    size?: Size | null;
    /** The body's and face's alpha-split textures, which the ghost samples (`.x`, `_UseAlphaTex` 1) at their own sizes. */
    alphaUrl?: string;
    faceAlphaUrl?: string;
    alpha: number;
    tint?: number;
    faceTag?: Readonly<Record<string, string>>;
}

/** A rect of one straight colour (bytes), or graded top to bottom to `to`, at `alpha`. */
export interface SceneFill extends NodeBase {
    kind: "fill";
    rect: Rect;
    rgb: readonly [number, number, number];
    to?: readonly [number, number, number];
    alpha: number;
}

export interface SceneGroup extends NodeBase {
    kind: "group";
    matrix?: Affine;
    group?: number;
    filters?: SceneFilters;
    /** What the group's children may draw into, in its own px after `matrix`: a scissor while the group is not turned. */
    clip?: Rect;
    children: SceneNode[];
}

/** A display tree its owner builds and poses (an effect band, a key visual's rig), drawn in place; `version` changes whenever it draws differently. */
export interface SceneHosted extends NodeBase {
    kind: "hosted";
    object: object;
    version: number;
}

export type SceneNode = ScenePlate | SceneBody | SceneFill | SceneGroup | SceneHosted;

export interface SceneLayerOutput {
    nodes: SceneNode[];
    live?: boolean;
}

export type SceneBuild = (now: number) => SceneLayerOutput;

/** The scene-camera segments in the client's draw order (`fx-*` are the effect bands, `item` panel_showItem, `cutin` panel_character_cutin); the panel_avg ones are what `[camerashake]` moves. */
export const SCENE_SEGMENTS = ["bg", "bgover", "fx-char", "char", "charover", "fx-cg", "image", "fx-item", "item", "cgover", "fx-low", "cg-0", "fx-l0", "cutin", "cg-1", "fx-l1", "cg-2", "fx-l2", "cg-3", "fx-l3", "cg-4", "fx-l4", "cg-5", "fx-l5", "cg-6", "fx-top"] as const;
export type SceneSegment = (typeof SCENE_SEGMENTS)[number];
export const SHAKEN_SEGMENTS: ReadonlySet<SceneSegment> = new Set(["bg", "bgover", "char", "charover", "image", "item", "cgover", "cutin"]);

export const cgSegment = (band: number): SceneSegment => `cg-${Math.max(0, Math.min(6, band))}` as SceneSegment;

export interface SceneContextListener {
    lost(): void;
    restored(): void;
}

export function fitRect(box: Rect, natural: Size, fit: SceneFit = "fill"): Rect {
    if (fit === "fill" || !(natural.w > 0) || !(natural.h > 0)) return box;
    const k = fit === "cover" ? Math.max(box.w / natural.w, box.h / natural.h) : Math.min(box.w / natural.w, box.h / natural.h);
    const w = natural.w * k;
    const h = natural.h * k;
    return { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h };
}

export type UvRect = readonly [number, number, number, number];
export const WHOLE: UvRect = [0, 0, 1, 1];

export interface PlatePart {
    url: string;
    rect: Rect;
    uv: UvRect;
    role: "plate" | "body" | "face";
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function faceUv(body: SceneBody, size: Size): UvRect | null {
    const f = body.face;
    if (!f || !body.faceUrl || !(size.w > 0) || !(size.h > 0)) return null;
    return [clamp01(f.x / size.w), clamp01(f.y / size.h), clamp01((f.x + f.w) / size.w), clamp01((f.y + f.h) / size.h)];
}

/** The body drawn as up to four bands around the face rect (the hole the DOM cut with an even-odd clip), then the face over it. */
export function bodyParts(body: SceneBody, size: Size): PlatePart[] {
    const box = body.box;
    const face = faceUv(body, size);
    if (!face || !body.faceUrl) return [{ url: body.bodyUrl, rect: box, uv: WHOLE, role: "body" }];
    const [l, t, r, b] = face;
    const at = (u0: number, v0: number, u1: number, v1: number): PlatePart => ({ url: body.bodyUrl, rect: { x: box.x + u0 * box.w, y: box.y + v0 * box.h, w: (u1 - u0) * box.w, h: (v1 - v0) * box.h }, uv: [u0, v0, u1, v1], role: "body" });
    const bands = [at(0, 0, 1, t), at(0, b, 1, 1), at(0, t, l, b), at(r, t, 1, b)].filter((p) => p.rect.w > 0 && p.rect.h > 0);
    return [...bands, { url: body.faceUrl, rect: { x: box.x + l * box.w, y: box.y + t * box.h, w: (r - l) * box.w, h: (b - t) * box.h }, uv: WHOLE, role: "face" }];
}

/** A plate's drawn rect and texture crop once its texture's size is known (null while it is not and the plate needs it): `cover` crops the texture to the box as `object-fit` does. */
export function plateDraw(plate: ScenePlate, size: Size | undefined): { rect: Rect; uv: UvRect } | null {
    const box = plate.box;
    if ("cx" in box) return size ? { rect: { x: box.cx - size.w / 2, y: box.cy - size.h / 2, w: size.w, h: size.h }, uv: WHOLE } : null;
    if (plate.tile || (plate.fit ?? "fill") === "fill") return { rect: box, uv: WHOLE };
    if (!size) return null;
    if (plate.fit === "contain") return { rect: fitRect(box, size, "contain"), uv: WHOLE };
    const k = Math.max(box.w / size.w, box.h / size.h);
    const u = (1 - box.w / k / size.w) / 2;
    const v = (1 - box.h / k / size.h) / 2;
    return { rect: box, uv: [u, v, 1 - u, 1 - v] };
}

/** The vertex alpha byte of a leaf: its colour alpha as a Color32, times the CanvasGroups above it, stored as UGUI stores it. */
export const leafByte = (alpha: number, groups: number): number => canvasByte(color32(alpha), groups);

/** The alpha PixiJS must carry for its batch to store exactly `byte` (it truncates `alpha * 255`). */
export const batchAlpha = (byte: number): number => (byte >= 255 ? 1 : byte <= 0 ? 0 : (byte + 0.5) / 255);

export const tintBytes = (tint: number | undefined): [number, number, number] => {
    const k = color32(tint ?? 1);
    return [k, k, k];
};

export interface DrawnLeaf {
    segment: SceneSegment;
    key: string;
    url: string;
    role: PlatePart["role"] | "hosted" | "fill";
    rect: Rect;
    world: Affine;
    uv: UvRect;
    tile?: Size;
    byte: number;
    object?: object;
    tint: [number, number, number];
    to?: [number, number, number];
    tags: Record<string, string>;
    filters: SceneFilters[];
    clip?: Rect;
    pending?: true;
}

function meet(a: Rect | undefined, b: Rect): Rect {
    if (!a) return b;
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    return { x, y, w: Math.max(0, Math.min(a.x + a.w, b.x + b.w) - x), h: Math.max(0, Math.min(a.y + a.h, b.y + b.h) - y) };
}

export function corners(leaf: Pick<DrawnLeaf, "rect" | "world">): Array<[number, number]> {
    const { x, y, w, h } = leaf.rect;
    return [apply(leaf.world, x, y), apply(leaf.world, x + w, y), apply(leaf.world, x + w, y + h), apply(leaf.world, x, y + h)];
}

export function bounds(leaf: Pick<DrawnLeaf, "rect" | "world">): Rect {
    const pts = corners(leaf);
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function flatten(segment: SceneSegment, nodes: readonly SceneNode[], sizeOf: (url: string) => Size | undefined, shake: readonly [number, number] = [0, 0]): DrawnLeaf[] {
    const out: DrawnLeaf[] = [];
    const root = SHAKEN_SEGMENTS.has(segment) ? translate(shake[0], shake[1]) : IDENTITY;
    const walk = (n: SceneNode, world: Affine, groups: number, tags: Record<string, string>, filters: SceneFilters[], clip: Rect | undefined) => {
        const here = n.tag ? { ...tags, ...n.tag } : tags;
        const cut = clip ? { clip } : {};
        if (n.kind === "group") {
            const w = n.matrix ? mul(world, n.matrix) : world;
            const g = n.group === undefined ? groups : Math.fround(groups * Math.fround(n.group));
            const fs = n.filters ? [...filters, n.filters] : filters;
            const c = n.clip ? meet(clip, bounds({ rect: n.clip, world: w })) : clip;
            for (const k of n.children) walk(k, w, g, here, fs, c);
            return;
        }
        if (n.kind === "hosted") {
            out.push({ segment, key: n.key, url: "", role: "hosted", rect: { x: 0, y: 0, w: 0, h: 0 }, world, uv: WHOLE, byte: 255, tint: [255, 255, 255], tags: here, filters, object: n.object, ...cut });
            return;
        }
        const byte = leafByte(n.alpha, groups);
        if (n.kind === "fill") {
            out.push({ segment, key: n.key, url: "", role: "fill", rect: n.rect, world, uv: WHOLE, byte, tint: [...n.rgb], ...(n.to ? { to: [...n.to] as [number, number, number] } : {}), tags: here, filters, ...cut });
            return;
        }
        const tint = tintBytes(n.tint);
        if (n.kind === "plate") {
            const d = plateDraw(n, sizeOf(n.url));
            out.push({ segment, key: n.key, url: n.url, role: "plate", rect: d?.rect ?? { x: 0, y: 0, w: 0, h: 0 }, world, uv: d?.uv ?? WHOLE, ...(n.tile ? { tile: n.tile } : {}), byte, tint, tags: here, filters, ...cut, ...(d ? {} : { pending: true }) });
            return;
        }
        for (const p of bodyParts(n, n.size ?? sizeOf(n.bodyUrl) ?? { w: 0, h: 0 })) out.push({ segment, key: `${n.key}:${p.role}:${p.uv.join(",")}`, url: p.url, role: p.role, rect: p.rect, world, uv: p.uv, byte, tint, tags: p.role === "face" && n.faceTag ? { ...here, ...n.faceTag } : here, filters, ...cut });
    };
    for (const n of nodes) walk(n, root, 1, {}, [], undefined);
    return out;
}

export function urlsOf(nodes: readonly SceneNode[]): Set<string> {
    const out = new Set<string>();
    const walk = (n: SceneNode) => {
        if (n.kind === "group") for (const c of n.children) walk(c);
        else if (n.kind === "plate") out.add(n.url);
        else if (n.kind === "body") {
            out.add(n.bodyUrl);
            if (n.faceUrl && n.face) out.add(n.faceUrl);
            if (n.alphaUrl) out.add(n.alphaUrl);
            if (n.alphaUrl && n.faceAlphaUrl && n.faceUrl && n.face) out.add(n.faceAlphaUrl);
        }
    };
    for (const n of nodes) walk(n);
    return out;
}

interface Contribution {
    order: number;
    seq: number;
    build: SceneBuild;
}

export interface ChaosSetting {
    from: string;
    to: string;
    amount: number;
    still: boolean;
}

export class SceneGraph {
    private readonly layers = new Map<SceneSegment, Contribution[]>();
    private out: HTMLElement | undefined;
    private material = { amount: -1, inverse: -1 };
    private colourOn = false;
    private chaosHeld = -1;
    private chaosFx: ChaosSetting | null = null;
    private postFx: PostBlurParams | null = null;
    private readonly frames = new Map<number, (now: number) => void>();
    private readonly contexts = new Set<SceneContextListener>();
    private frameSeq = 0;
    private readonly sizes = new Map<string, Size>();
    private readonly listeners = new Set<() => void>();
    private seq = 0;
    /** `[camerashake]` offset in canvas px (y down), applied to the panel_avg segments. */
    shake: [number, number] = [0, 0];
    sizeVersion = 0;
    /** Device px per canvas px of the target, for owners that snap to its raster. */
    deviceScale = 1;
    /** CSS px per canvas px of the canvas box. */
    cssScale = 1;

    add(segment: SceneSegment, order: number, build: SceneBuild): () => void {
        const entry: Contribution = { order, seq: this.seq++, build };
        const list = [...(this.layers.get(segment) ?? []), entry].sort((a, b) => a.order - b.order || a.seq - b.seq);
        this.layers.set(segment, list);
        this.invalidate();
        return () => {
            const left = (this.layers.get(segment) ?? []).filter((c) => c !== entry);
            if (left.length > 0) this.layers.set(segment, left);
            else this.layers.delete(segment);
            this.invalidate();
        };
    }

    build(segment: SceneSegment, now: number): SceneLayerOutput {
        const nodes: SceneNode[] = [];
        let live = false;
        for (const c of this.layers.get(segment) ?? []) {
            const out = c.build(now);
            nodes.push(...out.nodes);
            live ||= out.live === true;
        }
        return { nodes, live };
    }

    contributors(segment: SceneSegment): number {
        return this.layers.get(segment)?.length ?? 0;
    }

    attach(el: HTMLElement): () => void {
        this.out = el;
        this.invalidate();
        return () => {
            if (this.out === el) this.out = undefined;
            this.invalidate();
        };
    }

    output(): HTMLElement | undefined {
        return this.out;
    }

    /** `[cameraeffect]` Grayscale and Colorinverse as the clock stands: the material takes a value only when it moves by more than the client's 1e-5, and the effect runs while either value is not zero. */
    setColour(amount: number, inverse: number): void {
        const next = { amount: gateMaterial(this.material.amount, amount), inverse: gateMaterial(this.material.inverse, inverse) };
        const on = amount !== 0 || inverse !== 0;
        if (next.amount === this.material.amount && next.inverse === this.material.inverse && on === this.colourOn) return;
        this.material = next;
        this.colourOn = on;
        this.invalidate();
    }

    /** What the camera colour pass draws with, or null while the effect is off. */
    colour(): GrayPassParams | null {
        return this.colourOn ? { amount: Math.max(0, this.material.amount), inverse: Math.max(0, this.material.inverse) } : null;
    }

    /** `[cameraeffect effect=Chaos]` as the stage's tween stands: the material takes the amount only when it moves by more than the client's 1e-5 (a changed preset at once); null is the effect off. */
    setChaos(c: { from: string; to: string; amount: number; still?: boolean } | null): void {
        if (!c) {
            if (this.chaosFx === null) return;
            this.chaosFx = null;
            this.invalidate();
            return;
        }
        const held = gateMaterial(this.chaosHeld, c.amount);
        const was = this.chaosFx;
        const still = c.still === true;
        if (was && held === this.chaosHeld && was.from === c.from && was.to === c.to && was.still === still) return;
        this.chaosHeld = held;
        this.chaosFx = { from: c.from, to: c.to, amount: held, still };
        this.invalidate();
    }

    chaos(): ChaosSetting | null {
        return this.chaosFx;
    }

    setPostBlur(p: PostBlurParams | null): void {
        const was = this.postFx;
        if (was === p || (was && p && was.mix === p.mix && was.spread === p.spread && was.rest === p.rest && was.down === p.down && was.iterations === p.iterations)) return;
        this.postFx = p && { mix: p.mix, spread: p.spread, rest: p.rest, down: p.down, iterations: p.iterations };
        this.invalidate();
    }

    postBlur(): PostBlurParams | null {
        return this.postFx;
    }

    /** True while the scene must redraw every frame on its own: Chaos turns with the clock. */
    fxLive(): boolean {
        return this.chaosFx !== null;
    }

    /** One callback at the start of the renderer's next frame, before it pulls the layers: the scene's one frame clock. */
    requestFrame(cb: (now: number) => void): number {
        const id = ++this.frameSeq;
        this.frames.set(id, cb);
        this.invalidate();
        return id;
    }

    cancelFrame(id: number): void {
        this.frames.delete(id);
    }

    framesWanted(): number {
        return this.frames.size;
    }

    runFrame(now: number): void {
        const due = [...this.frames.values()];
        this.frames.clear();
        for (const cb of due) cb(now);
    }

    onContext(listener: SceneContextListener): () => void {
        this.contexts.add(listener);
        return () => this.contexts.delete(listener);
    }

    contextLost(): void {
        for (const l of [...this.contexts]) l.lost();
    }

    contextRestored(): void {
        for (const l of [...this.contexts]) l.restored();
    }

    setDeviceScale(k: number, css: number = this.cssScale): void {
        if (k === this.deviceScale && css === this.cssScale) return;
        this.deviceScale = k;
        this.cssScale = css;
        this.invalidate();
    }

    noteSize(url: string, w: number, h: number): void {
        const was = this.sizes.get(url);
        if (was && was.w === w && was.h === h) return;
        this.sizes.set(url, { w, h });
        this.sizeVersion += 1;
        this.invalidate();
    }

    sizeOf = (url: string): Size | undefined => this.sizes.get(url);

    setShake(x: number, y: number): void {
        if (this.shake[0] === x && this.shake[1] === y) return;
        this.shake = [x, y];
        this.invalidate();
    }

    onChange(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    invalidate(): void {
        for (const l of this.listeners) l();
    }

    listening(): number {
        return this.listeners.size;
    }

    snapshot(now: number = performance.now()): DrawnLeaf[] {
        return SCENE_SEGMENTS.flatMap((s) => flatten(s, this.build(s, now).nodes, this.sizeOf, this.shake));
    }
}

const graphs = new WeakMap<Element, SceneGraph>();

export function registerSceneGraph(box: Element, graph: SceneGraph): () => void {
    graphs.set(box, graph);
    return () => {
        if (graphs.get(box) === graph) graphs.delete(box);
    };
}

export function sceneOf(el: Element | null | undefined): SceneGraph | null {
    if (!el) return null;
    const box = el.closest("[data-story-canvas]") ?? el.querySelector("[data-story-canvas]");
    return box ? (graphs.get(box) ?? null) : null;
}

/** CSS timing functions as curves: the keywords, `cubic-bezier()` and the sampled `linear()` the reader writes. */
export function cssEase(css: string | undefined): (u: number) => number {
    const s = (css ?? "ease").trim();
    if (s === "linear") return (u) => u;
    const lin = /^linear\((.*)\)$/.exec(s);
    if (lin) {
        const stops = lin[1].split(",").map((v) => Number.parseFloat(v));
        if (stops.length < 2 || stops.some((v) => !Number.isFinite(v))) return (u) => u;
        return (u) => {
            const x = Math.min(1, Math.max(0, u)) * (stops.length - 1);
            const i = Math.min(stops.length - 2, Math.floor(x));
            return stops[i] + (stops[i + 1] - stops[i]) * (x - i);
        };
    }
    const named: Record<string, [number, number, number, number]> = { ease: [0.25, 0.1, 0.25, 1], "ease-in": [0.42, 0, 1, 1], "ease-out": [0, 0, 0.58, 1], "ease-in-out": [0.42, 0, 0.58, 1] };
    const cb = /^cubic-bezier\(([^)]*)\)$/.exec(s);
    const p = cb ? cb[1].split(",").map((v) => Number.parseFloat(v)) : named[s];
    if (!p || p.length !== 4 || p.some((v) => !Number.isFinite(v))) return (u) => u;
    const [x1, y1, x2, y2] = p;
    const bez = (a: number, b: number, t: number) => 3 * a * (1 - t) ** 2 * t + 3 * b * (1 - t) * t * t + t ** 3;
    return (u) => {
        if (u <= 0) return 0;
        if (u >= 1) return 1;
        let lo = 0;
        let hi = 1;
        for (let i = 0; i < 40; i++) {
            const mid = (lo + hi) / 2;
            if (bez(x1, x2, mid) < u) lo = mid;
            else hi = mid;
        }
        return bez(y1, y2, (lo + hi) / 2);
    };
}

export class Eased {
    private from: number;
    private to: number;
    private start = 0;
    private sec = 0;
    private curve: (u: number) => number = (u) => u;

    constructor(value: number) {
        this.from = value;
        this.to = value;
    }

    set(target: number, sec: number, curve: (u: number) => number, now: number): void {
        if (target === this.to) return;
        this.from = this.at(now);
        this.to = target;
        this.start = now;
        this.sec = Math.max(0, sec);
        this.curve = curve;
    }

    at(now: number): number {
        if (this.sec <= 0) return this.to;
        const u = (now - this.start) / (this.sec * 1000);
        if (u >= 1) return this.to;
        if (u <= 0) return this.from;
        return this.from + (this.to - this.from) * this.curve(u);
    }

    moving(now: number): boolean {
        return this.sec > 0 && now - this.start < this.sec * 1000 && this.from !== this.to;
    }

    get target(): number {
        return this.to;
    }
}

export const CANVAS_RECT: Rect = { x: 0, y: 0, w: CANVAS_W, h: CANVAS_H };

export function focusOf(nodes: readonly SceneNode[]): SceneFocus | null {
    for (const n of nodes) {
        if (n.kind !== "group") continue;
        const own = n.filters?.focus;
        if (own && own.amount > FOCUS_EPS) return own;
        const inner = focusOf(n.children);
        if (inner) return inner;
    }
    return null;
}

export function ghostNodes(nodes: readonly SceneNode[], inside = false): SceneNode[] {
    const out: SceneNode[] = [];
    for (const n of nodes) {
        if (n.kind === "hosted") continue;
        if (n.kind !== "group") {
            if (inside) out.push(n);
            continue;
        }
        const amount = !inside && n.filters?.focus && n.filters.focus.amount > FOCUS_EPS ? n.filters.focus.amount : null;
        const kids = ghostNodes(n.children, inside || amount !== null);
        if (kids.length === 0) continue;
        const { filters: _filters, children: _children, ...rest } = n;
        out.push({ ...rest, ...(amount === null ? {} : { group: Math.fround(Math.fround(n.group ?? 1) * Math.fround(amount)) }), children: kids });
    }
    return out;
}

export interface FocusPiece {
    nodes: SceneNode[];
    ghost: SceneNode[];
}

const holdsFocus = (n: SceneNode): boolean => n.kind === "group" && ghostNodes([n]).length > 0;
const splittable = (n: SceneGroup): boolean => Object.keys(n.filters ?? {}).every((k) => k === "focus");

/** A segment's nodes cut into painter-order pieces, each followed by the ghost of the focused group it ends with: the client draws a ghost right after its host, before the next item. A group with a filter of its own stays whole. */
export function focusPieces(nodes: readonly SceneNode[]): FocusPiece[] {
    const pieces: FocusPiece[] = [];
    let cur: SceneNode[] = [];
    for (const n of nodes) {
        if (n.kind === "group" && holdsFocus(n) && splittable(n) && !(n.filters?.focus && n.filters.focus.amount > FOCUS_EPS)) {
            const inner = focusPieces(n.children);
            inner.forEach((p, i) => {
                const wrap = (kids: SceneNode[]): SceneNode => ({ ...n, children: kids });
                const ghost = p.ghost.length > 0 ? [ghostNodes([wrap(p.ghost)], true)[0]] : [];
                pieces.push({ nodes: [...(i === 0 ? cur : []), wrap(p.nodes)], ghost });
            });
            cur = [];
            continue;
        }
        cur.push(n);
        if (holdsFocus(n)) {
            pieces.push({ nodes: cur, ghost: ghostNodes([n]) });
            cur = [];
        }
    }
    if (cur.length > 0) pieces.push({ nodes: cur, ghost: [] });
    return pieces;
}
