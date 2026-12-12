/** UGUI prefabs (`[ui].json`): RectTransform layout, legacy clip sampling and the clocks that drive them. */
import { blended, type CurveCache, type CurveKey, freshCache, isOn, jointSlopes, LegacyState, readCurve, storedRotation, wrapTime } from "./legacyAnimation";
import { type Box, localXY, RECT_PROPS, type RectProp, RectTransforms, rectOf } from "./rectTransform";

export type V2 = [number, number];
export type Key = CurveKey;

export interface UiTexEnv {
    tex: number | null;
    st: [number, number, number, number];
    default: string | null;
}

export interface UiMaterial {
    name: string;
    shader: string;
    blend: [number, number] | null;
    keywords?: string[];
    floats: Record<string, number>;
    colors: Record<string, [number, number, number, number]>;
    textures: Record<string, UiTexEnv>;
}

export interface UiSprite {
    tex: number;
    uv: [number, number, number, number];
    size: V2;
    padding: [number, number, number, number];
    border: [number, number, number, number];
    inner?: [number, number, number, number];
    ppu: number;
}

export interface UiGraphic {
    kind: "image" | "rawImage";
    enabled: boolean;
    color: [number, number, number, number];
    maskable: boolean;
    type?: number;
    preserveAspect?: boolean;
    fillCenter?: boolean;
    ppuMultiplier?: number;
    sprite?: UiSprite | null;
    tex?: number | null;
    uvRect?: [number, number, number, number];
    material: UiMaterial | null;
}

/** A `SkeletonGraphic` (spine-unity 3.8, one canvas renderer): skeleton and atlas files, the atlas page texture and the component fields. */
export interface UiSkeleton {
    json: string;
    atlas: string;
    page: number;
    pageName: string;
    scale: number;
    animation: string;
    loop: boolean;
    timeScale: number;
    skin: string;
    flip: [boolean, boolean];
    color: [number, number, number, number];
    enabled: boolean;
    maskable: boolean;
    pma: boolean;
    clipping: boolean;
    straight: boolean;
    canvasGroup: boolean;
    alphaClip: boolean;
    tint: [number, number, number, number];
}

export interface UiNode {
    name: string;
    parent: number | null;
    active: boolean;
    anchorMin: V2;
    anchorMax: V2;
    pivot: V2;
    sizeDelta: V2;
    anchoredPosition: V2;
    scale: [number, number, number];
    rot: [number, number, number, number];
    z?: number;
    alpha?: number;
    ignoreParentGroups?: boolean;
    omit?: boolean;
    held?: string;
    clip?: { padding: [number, number, number, number]; softness: V2 };
    graphic?: UiGraphic;
    skeleton?: UiSkeleton;
    /** A `UIParticle`'s exactly drawable systems: a story-effect set in the node's px, Y up, origin at its pivot. */
    particles?: { file: string; systems: string[]; materials?: Record<string, UiMaterial>; meshSharing?: number; groupId?: number; scale3D?: [number, number, number] };
    meshShare?: [number, number];
}

export interface UiTrack {
    node: number;
    prop: string;
    keys: Key[];
}

export interface UiClip {
    name: string;
    length: number;
    wrap: number;
    /** The wrap mode its Animation component plays it in; `wrap` is the clip's own, which `SampleAnimation` wraps by. */
    play?: number;
    tracks: UiTrack[];
}

export interface UiDoc {
    version: number;
    name: string;
    reference: V2;
    textures: string[];
    nodes: UiNode[];
    clips: UiClip[];
    entries: (number | null)[];
    autoplay?: { node: number; clip: number }[];
    unhonoured: Record<string, string[]>;
    held?: string;
    meshGroups?: number[];
}

export function sampleHermite(keys: readonly Key[], t: number): number {
    return readCurve(keys, freshCache(), t);
}

export interface NodePose {
    active: boolean;
    enabled: boolean;
    anchorMin: V2;
    anchorMax: V2;
    pivot: V2;
    sizeDelta: V2;
    anchoredPosition: V2;
    /** A clip's `m_LocalPosition.z` write, which is depth only to the orthographic camera. The client binds `.x` and `.y` on a RectTransform to a member nothing reads. */
    z: number | null;
    scale: [number, number, number];
    rot: [number, number, number, number];
    alpha: number | null;
    color: [number, number, number, number] | null;
}

function restOf(n: UiNode): NodePose {
    return {
        active: n.active,
        enabled: n.graphic?.enabled ?? n.skeleton?.enabled ?? true,
        anchorMin: [...n.anchorMin],
        anchorMax: [...n.anchorMax],
        pivot: [...n.pivot],
        sizeDelta: [...n.sizeDelta],
        anchoredPosition: [...n.anchoredPosition],
        z: null,
        scale: [...n.scale],
        rot: [...n.rot],
        alpha: n.alpha ?? null,
        color: n.graphic ? [...n.graphic.color] : n.skeleton ? [...n.skeleton.color] : null,
    };
}

const AXIS: Record<string, number> = { x: 0, y: 1, z: 2, w: 3, r: 0, g: 1, b: 2, a: 3 };

interface Bound {
    node: number;
    keys: readonly Key[];
    cache: CurveCache;
    base: string;
    k: number;
}

const bounds = new WeakMap<UiClip, Bound[]>();

function boundOf(clip: UiClip): Bound[] {
    let out = bounds.get(clip);
    if (out) return out;
    out = clip.tracks.map((tr) => {
        const [base, axis] = tr.prop.split(".");
        return { node: tr.node, keys: tr.keys, cache: freshCache(), base, k: AXIS[axis ?? ""] ?? 0 };
    });
    const turns = new Map<number, Bound[]>();
    for (const b of out) if (b.base === "rot") turns.set(b.node, [...(turns.get(b.node) ?? []), b]);
    for (const axes of turns.values()) {
        if (axes.length !== 4 || axes.some((b) => b.keys.length !== axes[0].keys.length)) continue;
        const joint = jointSlopes(axes.map((b) => b.keys));
        axes.forEach((b, i) => {
            b.keys = joint[i];
        });
    }
    bounds.set(clip, out);
    return out;
}

export interface Write {
    node: number;
    base: string;
    k: number;
    v: number;
    q?: [number, number, number, number];
}

/** Every value `clip` writes when read at `time`, by a playing state (`blend`) or by `SampleAnimation`. A track reads through its own cache, shared by every sample of the doc as the client's clip asset shares it. */
export function sampleClip(clip: UiClip, time: number, blend: boolean): Write[] {
    const out: Write[] = [];
    const turns = new Map<number, number[]>();
    for (const b of boundOf(clip)) {
        const v = readCurve(b.keys, b.cache, time);
        if (b.base !== "rot") out.push({ node: b.node, base: b.base, k: b.k, v: blended(v, blend) });
        else turns.set(b.node, Object.assign(turns.get(b.node) ?? [0, 0, 0, 0], { [b.k]: v }));
    }
    for (const [node, q] of turns) out.push({ node, base: "rot", k: 0, v: 0, q: storedRotation(q, blend) });
    return out;
}

export function entryTime(length: number, p: number): number {
    return Math.fround(Math.fround(length) * Math.fround(p));
}

export function sampleAnimation(clip: UiClip, t: number): Write[] {
    return sampleClip(clip, wrapTime(clip.wrap, t, 0, clip.length), false);
}

export function applyWrites(pose: NodePose[], writes: readonly Write[]): void {
    for (const w of writes) {
        const p = pose[w.node];
        if (!p) continue;
        switch (w.base) {
            case "active":
                p.active = isOn(w.v);
                break;
            case "enabled":
                p.enabled = isOn(w.v);
                break;
            case "alpha":
                p.alpha = w.v;
                break;
            case "color":
                if (p.color) p.color[w.k] = w.v;
                break;
            case "anchorMin":
            case "anchorMax":
            case "pivot":
            case "sizeDelta":
            case "anchoredPosition":
                (p[w.base] as V2)[w.k] = w.v;
                break;
            case "localPosition":
                if (w.k === 2) p.z = w.v;
                break;
            case "localScale":
                p.scale[w.k] = w.v;
                break;
            case "rot":
                if (w.q) p.rot = [...w.q];
                break;
        }
    }
}

/** A legacy Animation playing one clip on its component's clock, one `frame` per drawn frame; what it last wrote stays written. The clip starts over at `start` on the first frame and whenever the clock has run back. `wrapped`: played through the client's AnimationWrapper, whose end event on the clip stops it and samples it at its length. */
export class ClipPlayer {
    writes: Write[] = [];
    plays = 0;
    samples = 0;
    readonly state: LegacyState;
    private at: number | null = null;

    constructor(
        readonly clip: UiClip,
        wrapped = false,
    ) {
        this.state = new LegacyState(0, clip.length, clip.play ?? clip.wrap, wrapped ? clip.length : null);
    }

    frame(now: number, start = now): void {
        if (this.at === null || now < this.at) {
            this.state.play(start);
            this.plays++;
        }
        this.at = now;
        const at = this.state.frame(now);
        if (this.state.ended) this.writes = sampleAnimation(this.clip, this.clip.length);
        else if (at !== null) this.writes = sampleClip(this.clip, at, true);
        else return;
        this.samples++;
    }
}

function poseOf(doc: UiDoc, players: readonly ClipPlayer[], entry: readonly Write[]): NodePose[] {
    const pose = doc.nodes.map(restOf);
    for (const p of players) applyWrites(pose, p.writes);
    applyWrites(pose, entry);
    return pose;
}

/** The prefab's properties: rest, then what each of `players` last wrote, then `clip` sampled at `t` as the client's entry tween samples it. */
export function poseAt(doc: UiDoc, clip: UiClip | null, t: number, players: readonly ClipPlayer[] = []): NodePose[] {
    return poseOf(doc, players, clip ? sampleAnimation(clip, t) : []);
}

const isRectProp = (base: string): base is RectProp => (RECT_PROPS as readonly string[]).includes(base);

function feed(rects: RectTransforms, writes: readonly Write[]): void {
    const scales = new Map<number, number[]>();
    for (const w of writes) {
        if (w.base === "rot" && w.q) rects.turn(w.node, "rot", w.q);
        else if (w.base === "localScale") scales.set(w.node, Object.assign(scales.get(w.node) ?? [...rects.scale(w.node)], { [w.k]: w.v }));
    }
    for (const [node, v] of scales) rects.turn(node, "scale", v);
    for (const w of writes) {
        if (w.base === "localPosition" && w.k === 2) rects.setZ(w.node, w.v);
        else if (isRectProp(w.base)) rects.set(w.node, w.base, w.k as 0 | 1, w.v);
    }
}

const boxOf = (r: Rect): Box => [Math.fround(r.x), Math.fround(r.y), Math.fround(r.w), Math.fround(r.h)];

/** One prefab instance's RectTransforms from frame to frame. A frame is the entry tween's sample, then every player's new sample (each in the order the client's sampler binds: rotations, scales, then the float curves), then the client's end-of-frame pass; the pose takes the five vectors the setters stored, which lag a curve by up to ten representable steps. It starts over from rest when the parent rect or the entry clip changes, or a player starts its clip again. */
export class RectMemory {
    private rects: RectTransforms | null = null;
    private key: unknown[] = [];
    private readonly fed = new Map<ClipPlayer, number>();

    constructor(private readonly doc: UiDoc) {}

    pose(clip: UiClip | null, t: number, players: readonly ClipPlayer[], parent: Rect): NodePose[] {
        const entry = clip ? sampleAnimation(clip, t) : [];
        const pose = poseOf(this.doc, players, entry);
        const key = [clip, ...boxOf(parent), ...players.flatMap((p) => [p, p.plays])];
        if (!this.rects || key.length !== this.key.length || key.some((v, i) => v !== this.key[i])) {
            const rest = this.doc.nodes.map((n) => ({ ...n, z: n.z ?? 0 }));
            this.rects = new RectTransforms(rest, [parent.x, parent.y, parent.w, parent.h]);
            this.fed.clear();
        }
        this.key = key;
        const rects = this.rects;
        feed(rects, entry);
        for (const p of players) {
            if (this.fed.get(p) === p.samples) continue;
            this.fed.set(p, p.samples);
            feed(rects, p.writes);
        }
        rects.flush();
        pose.forEach((p, i) => {
            for (const k of RECT_PROPS) p[k] = [...rects.fields(i)[k]];
        });
        return pose;
    }
}

export type Affine = [number, number, number, number, number, number];

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

export interface Placed {
    rect: Rect;
    /** The node's plane in root space as the orthographic scene camera sees it: the x and y rows of {@link world3}. */
    world: Affine;
    /** Full local-to-root transform, rows `[m00, m01, m02, tx, m10, ..., m22, tz]`. */
    world3: number[];
    visible: boolean;
    alpha: number;
    /** Axis-aligned clip rect in root space (`[x0, y0, x1, y1]`), from every RectMask2D above and on the node. */
    clip: [number, number, number, number] | null;
    /** The nearest RectMask2D's softness, which the clip edge ramps over. */
    clipSoft: V2;
}

export function apply(m: Affine, x: number, y: number): V2 {
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** `Matrix4x4.TRS` of a normalized quaternion, scale and translation, as the rows of a 3x4. */
export function trs([x, y, z, w]: readonly number[], [sx, sy, sz]: readonly number[], [tx, ty, tz]: readonly number[]): number[] {
    const n = Math.hypot(x, y, z, w) || 1;
    const [qx, qy, qz, qw] = [x / n, y / n, z / n, w / n];
    return [(1 - 2 * (qy * qy + qz * qz)) * sx, 2 * (qx * qy - qz * qw) * sy, 2 * (qx * qz + qy * qw) * sz, tx, 2 * (qx * qy + qz * qw) * sx, (1 - 2 * (qx * qx + qz * qz)) * sy, 2 * (qy * qz - qx * qw) * sz, ty, 2 * (qx * qz - qy * qw) * sx, 2 * (qy * qz + qx * qw) * sy, (1 - 2 * (qx * qx + qy * qy)) * sz, tz];
}

function mul3(p: readonly number[], q: readonly number[]): number[] {
    const out: number[] = [];
    for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 4; c++) out.push(p[4 * r] * q[c] + p[4 * r + 1] * q[4 + c] + p[4 * r + 2] * q[8 + c] + (c === 3 ? p[4 * r + 3] : 0));
    }
    return out;
}

export function canvasByte(k: number, a: number): number {
    const f = Math.fround;
    const v = Math.min(1, Math.max(0, f(f(k / 255) * f(a))));
    return Math.trunc(f(f(v * 255) + 0.5)) || 0;
}

export function inheritedAlpha(doc: UiDoc, pose: readonly NodePose[], node: number): number {
    let g = 1;
    for (let k: number | null = node; k !== null && doc.nodes[k]; k = doc.nodes[k].parent ?? null) {
        const a = pose[k]?.alpha;
        if (doc.nodes[k].alpha === undefined || a === null || a === undefined) continue;
        g = Math.fround(g * Math.fround(a));
        if (doc.nodes[k].ignoreParentGroups) break;
    }
    return g;
}

/** RectTransform layout: each node's rect inside its parent's rect, then to root space. `parent` is the rect the root sits in, local to the root's parent pivot. */
export function layoutUi(doc: UiDoc, pose: readonly NodePose[], parent: Rect): Placed[] {
    const out: Placed[] = [];
    doc.nodes.forEach((n, i) => {
        const p = pose[i];
        const up = n.parent === null ? null : out[n.parent];
        const frame = boxOf(up ? up.rect : parent);
        const [x, y, w, h] = rectOf(frame, p);
        const [px, py] = localXY(frame, p);
        const local = trs(p.rot, p.scale, [px, py, p.z ?? n.z ?? 0]);
        const world3 = up ? mul3(up.world3, local) : local;
        const world: Affine = [world3[0], world3[4], world3[1], world3[5], world3[3], world3[7]];
        const rect = { x, y, w, h };
        const alpha = inheritedAlpha(doc, pose, i);
        let clip = up?.clip ?? null;
        const clipSoft: V2 = n.clip ? [n.clip.softness[0], n.clip.softness[1]] : (up?.clipSoft ?? [0, 0]);
        if (n.clip) {
            const [l, b, r, t] = n.clip.padding;
            const cs = [apply(world, rect.x + l, rect.y + b), apply(world, rect.x + rect.w - r, rect.y + rect.h - t), apply(world, rect.x + l, rect.y + rect.h - t), apply(world, rect.x + rect.w - r, rect.y + b)];
            const xs = cs.map((c) => c[0]);
            const ys = cs.map((c) => c[1]);
            const mine: [number, number, number, number] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
            clip = clip ? [Math.max(clip[0], mine[0]), Math.max(clip[1], mine[1]), Math.min(clip[2], mine[2]), Math.min(clip[3], mine[3])] : mine;
        }
        out.push({ rect, world, world3, visible: p.active && !n.omit && (up?.visible ?? true), alpha, clip, clipSoft });
    });
    return out;
}

/** `Image` Simple quad corners (`GetDrawingDimensions`, preserveAspect off): the rect shrunk by the sprite's trimmed padding, as `[x0, y0, x1, y1]`. */
export function imageQuad(rect: Rect, sprite: UiSprite | null | undefined): [number, number, number, number] {
    const pad = sprite?.padding ?? [0, 0, 0, 0];
    return [rect.x + rect.w * pad[0], rect.y + rect.h * pad[1], rect.x + rect.w * (1 - pad[2]), rect.y + rect.h * (1 - pad[3])];
}

export interface Quad {
    pos: [number, number, number, number];
    uv: [number, number, number, number];
}

/** The `CanvasScaler.referencePixelsPerUnit` of the AVG `SceneCanvas` (2.8.01 scene data). */
export const REFERENCE_PPU = 100;

/** `Image.GenerateSlicedSprite`: nine quads between the outer rect, the borders (scaled down when they overflow the rect) and the trimmed padding; the centre only with `fillCenter`. */
export function slicedQuads(rect: Rect, sprite: UiSprite, ppuMultiplier: number, fillCenter: boolean): Quad[] {
    const ppu = (sprite.ppu / REFERENCE_PPU) * ppuMultiplier;
    const pad = [sprite.padding[0] * sprite.size[0], sprite.padding[1] * sprite.size[1], sprite.padding[2] * sprite.size[0], sprite.padding[3] * sprite.size[1]].map((v) => v / ppu);
    const b = sprite.border.map((v) => v / ppu);
    for (const axis of [0, 1]) {
        const size = axis === 0 ? rect.w : rect.h;
        const sum = b[axis] + b[axis + 2];
        if (size < sum && sum !== 0) {
            const k = size / sum;
            b[axis] *= k;
            b[axis + 2] *= k;
        }
    }
    const xs = [pad[0], b[0], rect.w - b[2], rect.w - pad[2]].map((v) => v + rect.x);
    const ys = [pad[1], b[1], rect.h - b[3], rect.h - pad[3]].map((v) => v + rect.y);
    const inner = sprite.inner ?? sprite.uv;
    const us = [sprite.uv[0], inner[0], inner[2], sprite.uv[2]];
    const vs = [sprite.uv[1], inner[1], inner[3], sprite.uv[3]];
    const out: Quad[] = [];
    for (let x = 0; x < 3; x++) {
        for (let y = 0; y < 3; y++) {
            if (!fillCenter && x === 1 && y === 1) continue;
            out.push({ pos: [xs[x], ys[y], xs[x + 1], ys[y + 1]], uv: [us[x], vs[y], us[x + 1], vs[y + 1]] });
        }
    }
    return out;
}

export function graphicQuads(g: UiGraphic, rect: Rect): Quad[] {
    if (g.kind === "rawImage") {
        const r = g.uvRect ?? [0, 0, 1, 1];
        return [{ pos: [rect.x, rect.y, rect.x + rect.w, rect.y + rect.h], uv: [r[0], r[1], r[0] + r[2], r[1] + r[3]] }];
    }
    const s = g.sprite;
    if (s && g.type === 1 && s.border.some((v) => v !== 0)) return slicedQuads(rect, s, g.ppuMultiplier ?? 1, g.fillCenter ?? true);
    return [{ pos: imageQuad(rect, s), uv: s ? s.uv : [0, 0, 1, 1] }];
}

export const KV_LINEAR = 1;
export const KV_OUT_QUAD = 6;
export const KV_STEP = Math.fround(Math.fround(1) / Math.fround(60));

export function kvEase(kind: number, p: number, d: number): number {
    const q = Math.fround(Math.fround(p) / Math.fround(d));
    return kind === KV_OUT_QUAD ? -Math.fround(q * Math.fround(q + -2)) : q;
}

/** One kv placement tween as DOTween updates it: the elapsed time summed in single precision and clamped at the duration, where the tween completes; each value `start + change x ease`, the change taken from the start at the first update. */
export class KvTween {
    private readonly start: number[];
    private readonly change: number[];
    private readonly dur: number;
    private p = 0;
    done = false;

    constructor(
        start: readonly number[],
        end: readonly number[],
        dur: number,
        private readonly kind: number,
    ) {
        this.start = start.map((v) => Math.fround(v));
        this.change = start.map((s, i) => Math.fround(Math.fround(end[i]) - Math.fround(s)));
        this.dur = Math.fround(dur);
    }

    update(dt: number): number[] | null {
        if (this.done) return null;
        let p = Math.fround(Math.fround(dt) + this.p);
        if (p >= this.dur) {
            p = this.dur;
            this.done = true;
        }
        this.p = p;
        const e = kvEase(this.kind, p, this.dur);
        return this.start.map((s, i) => Math.fround(s + Math.fround(this.change[i] * e)));
    }
}

/** Updates a tween made at `start` (ms) has had by `now` on the reader's 60 Hz frame clock: none on the commands' frame, one each frame after. */
export function kvFrames(start: number, now: number): number {
    return Math.max(0, Math.floor(((now - start) * 60) / 1000 + 1e-6));
}

/** A {@link KvTween} on a millisecond clock: its value after the updates {@link kvFrames} counts, each of {@link KV_STEP}. */
export class KvClocked {
    private law: KvTween;
    private n = 0;
    private last: number[];

    constructor(
        readonly start: number,
        private readonly from: readonly number[],
        private readonly to: readonly number[],
        private readonly sec: number,
        private readonly kind: number,
    ) {
        this.law = new KvTween(from, to, sec, kind);
        this.last = from.map((v) => Math.fround(v));
    }

    at(now: number): number[] {
        const n = kvFrames(this.start, now);
        if (n < this.n) {
            this.law = new KvTween(this.from, this.to, this.sec, this.kind);
            this.n = 0;
            this.last = this.from.map((v) => Math.fround(v));
        }
        while (this.n < n && !this.law.done) {
            this.last = this.law.update(KV_STEP) ?? this.last;
            this.n++;
        }
        return this.last;
    }

    get end(): number[] {
        return this.at(this.start + (Math.ceil(Math.fround(this.sec) * 60) + 2) * (1000 / 60));
    }
}

export interface KvPlace {
    pos: number[];
    scale: number[];
}

type KvMove = { tween: KvClocked; epoch: unknown };

/** The kv root as `AVGDisplayableHolder`'s position and scale features leave it: set at once when the duration is not positive or the place is unchanged, else a Linear tween from the live value; the entry tween's OutQuad from the stage clock's record. Every tween starts on this holder's frame grid, so commands of one frame update together; a tween made under another simulation (a landing) is read at its end. */
export class KvMotion {
    private pos: number[];
    private scale: number[];
    private moves: { pos: KvMove | null; scale: KvMove | null } = { pos: null, scale: null };
    private readonly entries = new WeakMap<object, KvClocked>();

    constructor(
        readonly origin: number,
        x: number,
        y: number,
        sx: number,
        sy: number,
    ) {
        const f = Math.fround;
        this.pos = [f(x), f(y), 0];
        this.scale = [f(sx), f(sy), 1];
    }

    snap(t: number): number {
        return this.origin + Math.round(((t - this.origin) * 60) / 1000) * (1000 / 60);
    }

    place(x: number, y: number, sx: number, sy: number, sec: number, at: number, epoch: unknown): void {
        const f = Math.fround;
        const live = this.at(at, epoch);
        const feature = (k: "pos" | "scale", from: number[], to: number[]) => {
            const still = from.every((v, i) => v === to[i]);
            if (!(sec > 0) || still) {
                this.moves[k] = null;
                this[k] = to;
            } else this.moves[k] = { tween: new KvClocked(this.snap(at), from, to, sec, KV_LINEAR), epoch };
        };
        feature("pos", live.pos, [f(x), f(y), 0]);
        feature("scale", live.scale, [f(sx), f(sy), live.scale[2]]);
    }

    at(now: number, epoch: unknown): KvPlace {
        const read = (k: "pos" | "scale"): number[] => {
            const m = this.moves[k];
            if (!m) return this[k];
            if (m.epoch !== epoch) {
                this[k] = m.tween.end;
                this.moves[k] = null;
                return this[k];
            }
            return m.tween.at(now);
        };
        return { pos: read("pos"), scale: read("scale") };
    }

    /** The entry value the stage clock's tween record reaches at `now` on this holder's grid. */
    entry(t: { start: number; sec: number; from: number; to: number }, now: number): number {
        let c = this.entries.get(t);
        if (!c) {
            c = new KvClocked(this.snap(t.start), [t.from], [t.to], t.sec, KV_OUT_QUAD);
            this.entries.set(t, c);
        }
        return c.at(now)[0];
    }
}

const KV_CANVAS = [0, 0, 90];
const KV_CANVAS_SCALE = Math.fround(0.01);

/** A UI system's world position under an animated kv: its offset under front_part (when it has one), the scene node, the root at its place and scale, the canvas at (0, 0, 90) scaled 0.01. */
export function kvWorld(off: readonly number[], scene: number, front: number | null, rootPos: readonly number[], rootScale: readonly number[]): number[] {
    const f = Math.fround;
    return [0, 1, 2].map((i) => {
        let p = f(off[i]);
        if (front !== null) p = f(f(front) * p);
        p = f(f(scene) * p);
        p = f(f(rootPos[i]) + f(f(rootScale[i]) * p));
        return f(KV_CANVAS[i] + f(KV_CANVAS_SCALE * p));
    });
}
