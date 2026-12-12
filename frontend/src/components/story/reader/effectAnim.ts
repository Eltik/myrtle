/** Mecanim states and transitions, clip curves over the rest pose (write defaults). */

import type { IPassState } from "#/components/operators/detail/impl/components/dynillust/passState";
import { sampleSegs } from "#/lib/story/bgeffect";
import { chainRows, type LocalTrs, scriptTurn } from "#/lib/story/transformLaw";
import type { TrailBlock } from "./effectTrail";

export { sampleSegs };

export type Vec3 = [number, number, number];
type Quat = [number, number, number, number];
export type Keys = [number, number][];

interface AnimNode {
    name: string;
    parent: number | null;
    /** Seconds a delay activator keeps this object switched off after the prefab wakes; it adds to the delays above it. */
    wake?: number;
    pos: Vec3;
    rot: Quat;
    scale: Vec3;
    active: boolean;
}

type MatValue = number | number[] | boolean | null | undefined;

export interface AnimMesh {
    node: number;
    name: string;
    sort: number;
    queue: number | null;
    enabled: boolean;
    family: "dissolve" | "plain" | "ram" | "disturb" | "anchor" | "grab";
    /** Unity `BlendMode` `[src, dst]`. */
    blend: [number, number];
    pos: number[];
    uv: number[];
    idx: number[];
    col?: number[];
    builtinQuad?: boolean;
    cull?: number; // Unity CullMode when the material culls a face: 1 Front, 2 Back
    /** The material's draw pass in Unity's enum integers; a mesh or trail draws with exactly these factors, operations and colour mask. */
    pass?: IPassState | null;
    held?: string;
    entry?: number; // the renderer's rank among the prefab's objects as a fresh clone awakes them
    aabb?: number[]; // the mesh's stored local box, centre then extent: what the renderer's sort depth is read from
    mat: Record<string, MatValue>;
    trail?: TrailBlock;
}

/** One system field a clip-driven `ParticleSystem` property writes: the clip's value times `k`, or the exported value times the clip's value over `by`. */
export interface ParticleWrite {
    sys: number;
    path: string;
    k?: number;
    by?: number;
}

interface AnimTrack {
    node?: number;
    mesh?: number;
    sys?: number[];
    rest?: (number | null)[];
    prop: "pos" | "rot" | "scale" | "euler" | "active" | "enabled" | "mat" | "ps";
    key?: string;
    at?: number;
    to?: ParticleWrite[];
    trail?: boolean;
    keys: (Keys | null)[];
    segs?: (number[][] | null)[];
    held?: string;
}

interface AnimClip {
    name: string;
    length: number;
    loop: boolean;
    cycle?: number;
    tracks: AnimTrack[];
}

interface AnimCondition {
    param: string;
    mode: number;
    threshold: number;
}

interface AnimTransition {
    to: number;
    conds: AnimCondition[];
    hasExit: boolean;
    exitTime: number;
    duration: number;
    fixed: boolean;
    offset: number;
    toSelf?: boolean;
}

interface AnimState {
    name: string;
    clip: number | null;
    loop: boolean;
    speed: number;
    /** Write defaults off: a value the state's clip leaves alone stays where the controller last put it. */
    keeps?: boolean;
    transitions: AnimTransition[];
}

export interface Animator {
    node: number;
    enabled: boolean;
    default: number;
    params: { name: string; type: number; default: boolean }[];
    any: AnimTransition[];
    states: AnimState[];
    held?: string;
}

export interface AnimData {
    textures: string[];
    textureWrap: number[];
    textureWrapV?: number[];
    nodes: AnimNode[];
    meshes: AnimMesh[];
    clips: AnimClip[];
    animators: Animator[];
    /** Renderers the export carries no geometry for: nothing is drawn for them. */
    held?: { node: number; name: string; class: string; need: string }[];
}

/** A clip's curve at `t`: straight between keys (the exporter resamples a curved segment), both ends held. */
export function sampleKeys(keys: Keys, t: number): number {
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
        const [t1, v1] = keys[i];
        if (t <= t1) {
            const [t0, v0] = keys[i - 1];
            return t1 > t0 ? v0 + ((v1 - v0) * (t - t0)) / (t1 - t0) : v1;
        }
    }
    return keys[keys.length - 1][1];
}

export function holdClipTracks(anim: AnimData, systems: { storyNeeds?: string[] }[] = []): string | null {
    const name = anim.clips.flatMap((c) => c.tracks).find((t) => t.held !== undefined)?.held ?? anim.animators.find((a) => a.held !== undefined)?.held ?? null;
    if (name === null) return null;
    for (const m of anim.meshes) m.held ??= name;
    for (const s of systems) if (!s.storyNeeds?.includes(name)) s.storyNeeds = [...(s.storyNeeds ?? []), name];
    return name;
}

/** Key times are written to six decimals, so a key on a clip's last frame can sit just past its unrounded length. */
const KEY_TIME_EPS = 1e-6;

function sampleStep(keys: Keys, t: number): number {
    let v = keys[0][1];
    for (const [kt, kv] of keys) {
        if (kt > t + KEY_TIME_EPS) break;
        v = kv;
    }
    return v;
}

/** GLSL `roundEven`, which every dissolve mask's edge term uses. */
export function roundEven(x: number): number {
    const f = Math.floor(x);
    const d = x - f;
    if (d > 0.5) return f + 1;
    if (d < 0.5) return f;
    return f % 2 === 0 ? f : f + 1;
}

const f = Math.fround;
const WORD = new Float32Array(1);
const WORD_BITS = new Uint32Array(WORD.buffer);
const F32_MAX = f(3.4028234663852886e38);

/** A double as the single the client stores: the nearest one, moved up a step when that fell below the double. */
export function upFloat(d: number): number {
    const s = f(d);
    if (!(d > s) || s === F32_MAX) return s;
    WORD[0] = s;
    WORD_BITS[0] = s === 0 ? 1 : WORD_BITS[0] + (s > 0 ? 1 : -1);
    return WORD[0];
}

/** The seconds a state's time gives its clip, and the normalised time the clip reads back from them. */
export function clipSeconds(length: number, time: number): number {
    return f(f(length) * f(time));
}

export function clipNorm(seconds: number, length: number): number {
    const len = f(length);
    return len === 0 ? 0 : upFloat(seconds / len);
}

/** The time a clip is sampled at: the fraction of its cycle when it loops, clamped when it does not, run backwards under a negative speed. */
export function clipTime(norm: number, start: number, stop: number, cycle: number, loop: boolean, speed: number): number {
    const range = f(f(stop) - f(start));
    let n = f(Math.min(Math.max(norm, 0), 1));
    if (loop) {
        const x = f(norm + cycle);
        n = f(x - Math.trunc(x));
        if (norm < 0) n = f(n + 1);
    }
    if (speed < 0 || Object.is(speed, -0)) n = f(1 - n);
    return f(f(range * n) + f(start));
}

const DEG_HALF_TURNS = [f(0.01745329238474369), 0.5, f(0.15915493667125702)];
const WAVE = [f(-76.56861877441406), f(81.60182189941406), f(-41.34165954589844), f(6.283185005187988), f(39.65703201293945)];

function wave(z: number): number {
    const z2 = f(z * z);
    const z4 = f(z2 * z2);
    const hi = f(z4 * f(f(z2 * WAVE[0]) + WAVE[1]));
    const lo = f(f(f(z2 * WAVE[2]) + WAVE[3]) + hi);
    return f(z * f(f(f(z4 * z4) * WAVE[4]) + lo));
}

function nearTurn(x: number): number {
    const big = x < 0 || Object.is(x, -0) ? -8388608 : 8388608;
    return f(f(x + big) - big);
}

export function halfAngle(deg: number): [number, number] {
    const x = f(f(f(f(deg) * DEG_HALF_TURNS[0]) * DEG_HALF_TURNS[1]) * DEG_HALF_TURNS[2]);
    const y = f(x - 0.25);
    return [wave(f(0.25 - Math.abs(f(x - nearTurn(x))))), wave(f(0.25 - Math.abs(f(y - nearTurn(y)))))];
}

/** An Euler clip curve as the rotation the client writes: Z, then X, then Y, in single precision. */
export function clipEulerQuat([x, y, z]: Vec3): Quat {
    const [[cx, sx], [cy, sy], [cz, sz]] = [halfAngle(x), halfAngle(y), halfAngle(z)];
    return [f(f(f(cz * sx) * cy) + f(sy * f(sz * cx))), f(-f(f(sz * sx) * cy) + f(sy * f(cz * cx))), f(f(f(sz * cx) * cy) + f(-sy * f(cz * sx))), f(f(f(cz * cx) * cy) + f(sy * f(sz * sx)))];
}

/** A rotation clip curve as the client writes it: divided by its length, the identity when it has none. */
export function clipQuat(q: readonly number[]): Quat {
    const [x, y, z, w] = [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
    const d = f(f(f(x * x) + f(y * y)) + f(f(z * z) + f(w * w)));
    if (!(d > f(1e-30))) return [0, 0, 0, 1];
    const r = f(Math.sqrt(d));
    return [f(x / r), f(y / r), f(z / r), f(w / r)];
}

/** `Quaternion.Euler(x, y, z)` in degrees: Z, then X, then Y. */
export function eulerQuat([x, y, z]: Vec3): Quat {
    const r = Math.PI / 360;
    const [sx, cx, sy, cy, sz, cz] = [Math.sin(x * r), Math.cos(x * r), Math.sin(y * r), Math.cos(y * r), Math.sin(z * r), Math.cos(z * r)];
    return [cy * sx * cz + sy * cx * sz, sy * cx * cz - cy * sx * sz, cy * cx * sz - sy * sx * cz, cy * cx * cz + sy * sx * sz];
}

export function quatEuler([x, y, z, w]: Quat): Vec3 {
    const d = 180 / Math.PI;
    const sx = Math.max(-1, Math.min(1, 2 * (w * x - y * z)));
    return [Math.asin(sx) * d, Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) * d, Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) * d];
}

interface NodePose {
    pos: Vec3;
    rot: Quat;
    scale: Vec3;
    active: boolean;
}

interface MeshPose {
    enabled: boolean;
    mat: Record<string, number[] | number>;
}

interface SystemPose {
    sys: number[];
    key: string;
    rest: number[];
    value: number[];
    to?: ParticleWrite[];
    trail?: boolean;
}

export interface Pose {
    nodes: NodePose[];
    meshes: MeshPose[];
    systems: SystemPose[];
}

/** What the runtime draws at rest (`tint` or 1) times the clip's share of the value, or the shader's `2 x` where rest is 0. */
export function systemTint(rest: readonly number[], value: readonly number[], tint: readonly number[] | null | undefined): [number, number, number, number] {
    const out: [number, number, number, number] = [1, 1, 1, 1];
    for (let c = 0; c < 4; c++) {
        const r = rest[c] ?? 1;
        const v = value[c] ?? r;
        out[c] = r > 1e-6 ? (tint?.[c] ?? 1) * (v / r) : 2 * v;
    }
    return out;
}

/** A state with no motion animates nothing: its side of a cross-fade writes no value. */
const NO_MOTION: AnimClip = { name: "", length: 0, loop: false, tracks: [] };

/** One controller's state machine as the client keeps it: times are normalised and single precision. */
interface Layer {
    state: number;
    next: number;
    active: boolean;
    time: number;
    nextTime: number;
    span: number;
    nextSpan: number;
    progress: number;
    fade: number;
    fixed: boolean;
    start: [number, number] | null;
    mix: [number, number, number][];
    memory: PoseMemory;
    out: Mixed[];
    posed: [boolean, boolean];
    refreshed: boolean;
}

interface Kept {
    t: AnimTrack;
    v: number[];
    ever: boolean[];
    bound: boolean[];
}

/** What one side of a mix carries beyond its clip's own curves. */
export interface Carried {
    t: AnimTrack;
    v: number[];
    has: boolean[];
}

interface PoseShot {
    fill: Map<string, Carried>;
    stale: boolean;
}

export interface Mixed {
    t: AnimTrack;
    v: number[];
    has: boolean[];
}

const BOOL = 4;
const TRIGGER = 9;

const WAKE_SLACK = 1e-9;
const DONE_SLACK = 1e-6;

/** Whether a transition leaves between two state times: its exit time crossed, then every condition. The second value is how far past the exit the state is. */
export function transitionFires(tr: AnimTransition, prev: number, time: number, param: (name: string) => boolean): [boolean, number] {
    let over = 0;
    if (tr.hasExit) {
        const exit = f(tr.exitTime);
        let crossed = false;
        if (exit > 1) {
            crossed = prev < exit && time >= exit;
            if (crossed) over = f(time - exit);
        } else {
            const wholes = Math.trunc(prev) === Math.trunc(time) ? [Math.trunc(prev)] : [Math.trunc(prev), Math.trunc(time)];
            for (const whole of wholes) {
                const [a, b] = [f(prev - whole), f(time - whole)];
                if (a < exit && b >= exit) {
                    crossed = true;
                    over = f(b - exit);
                    break;
                }
            }
        }
        if (!crossed) return [false, over];
    } else if (tr.conds.length === 0) return [false, 0];
    for (const c of tr.conds) {
        const v = param(c.param);
        if ((c.mode === 1 && !v) || (c.mode === 2 && v)) return [false, over];
    }
    return [true, over];
}

/** The mixer's weights for the two sides of a cross-fade at `progress`. */
export function fadeWeights(progress: number, hasCurrent: boolean, hasNext: boolean): [number, number] {
    const p = f(Math.min(Math.max(progress, 0), 1));
    if (hasNext && !hasCurrent) return [0, 1];
    if (hasCurrent && !hasNext) return [1, 0];
    return [f(1 - p), p];
}

const keyOf = (t: AnimTrack) => `${t.node ?? ""}|${t.mesh ?? ""}|${t.sys?.join(",") ?? ""}|${t.prop}|${t.key ?? ""}`;
const isSwitch = (t: AnimTrack) => t.prop === "active" || t.prop === "enabled";
const SWITCH_EDGE = f(0.001);

export function switchOn(v: number): boolean {
    return v > SWITCH_EDGE || v < -SWITCH_EDGE;
}

/** The mixer: one input at weight 1 passes through; otherwise each value, a switch's included, is the weighted sum of the inputs that carry it, filled up to 1 with its rest value. An input carries its clip's curves and whatever `fill` it brings. */
export function mixTracks(parts: readonly (readonly [AnimClip, number, number, ReadonlyMap<string, Carried>?])[], rest: (t: AnimTrack) => number[]): Mixed[] {
    const live = parts.filter(([, , w]) => w > 0);
    const through = live.length === 1 && live[0][2] === 1;
    const acc = new Map<string, { t: AnimTrack; v: number[]; sum: number[]; has: boolean[] }>();
    for (const [clip, time, weight, fill] of live) {
        const mine = new Set<string>();
        const take = (k: string, t: AnimTrack, slot: number, got: number) => {
            const a = acc.get(k) ?? { t, v: rest(t), sum: [], has: [] };
            acc.set(k, a);
            const fresh = !a.has[slot];
            a.has[slot] = true;
            if (through) a.v[slot] = got;
            else {
                a.sum[slot] = f((fresh ? 0 : a.sum[slot]) + weight);
                a.v[slot] = f((fresh ? 0 : a.v[slot]) + f(got * weight));
            }
        };
        for (const t of clip.tracks) {
            const k = keyOf(t);
            const off = t.at ?? 0;
            t.keys.forEach((keys, i) => {
                if (!keys || keys.length === 0) return;
                const segs = t.segs?.[i];
                mine.add(`${k}#${off + i}`);
                take(k, t, off + i, segs?.length ? sampleSegs(segs, time) : isSwitch(t) ? sampleStep(keys, time) : sampleKeys(keys, time));
            });
        }
        for (const [k, c] of fill ?? []) {
            c.has.forEach((h, slot) => {
                if (h && !mine.has(`${k}#${slot}`)) take(k, c.t, slot, c.v[slot]);
            });
        }
    }
    for (const { t, v, sum, has } of acc.values()) {
        if (through) continue;
        const base = rest(t);
        has.forEach((h, slot) => {
            if (h && sum[slot] < 1) v[slot] = f(v[slot] + f(f(1 - sum[slot]) * f(base[slot] ?? 0)));
        });
    }
    return [...acc.values()].map(({ t, v, has }) => ({ t, v, has }));
}

/** What a controller's values were last set to under a clip or a pose, and the two poses its state mixers hold. */
export class PoseMemory {
    readonly kept = new Map<string, Kept>();
    shots: [PoseShot, PoseShot] = [
        { fill: new Map(), stale: false },
        { fill: new Map(), stale: false },
    ];

    constructor(clips: readonly AnimClip[], rest: (t: AnimTrack) => number[]) {
        for (const clip of clips) {
            for (const t of clip.tracks) {
                const k = keyOf(t);
                const e = this.kept.get(k) ?? { t, v: rest(t), ever: [], bound: [] };
                this.kept.set(k, e);
                t.keys.forEach((keys, i) => {
                    if (keys && keys.length > 0) e.bound[(t.at ?? 0) + i] = true;
                });
            }
        }
    }

    /** Every value the controller animates, at where it was last put: the side of a state with write defaults off. */
    held(): Map<string, Carried> {
        return new Map([...this.kept].map(([k, e]) => [k, { t: e.t, v: e.v, has: e.bound }]));
    }

    mark(side: 0 | 1): void {
        this.shots[side].stale = true;
    }

    /** The pre-pass: every marked pose takes the kept values, and carries the ones a clip or a pose ever set. */
    refresh(): void {
        for (const shot of this.shots) {
            if (!shot.stale) continue;
            shot.fill = new Map([...this.kept].map(([k, e]) => [k, { t: e.t, v: [...e.v], has: [...e.ever] }]));
            shot.stale = false;
        }
    }

    swap(): void {
        this.shots = [this.shots[1], this.shots[0]];
    }

    keep(mixed: readonly Mixed[]): void {
        for (const { t, v, has } of mixed) {
            const e = this.kept.get(keyOf(t));
            if (!e) continue;
            has.forEach((h, slot) => {
                if (!h) return;
                e.v[slot] = v[slot];
                e.ever[slot] = true;
            });
        }
    }
}

export class AnimPlayer {
    private readonly layers: Layer[];
    private readonly params: Map<string, boolean>[];
    private readonly kinds: Map<string, number>[];
    private speedMul = 1;
    private clock = 0;
    private stepped = false;
    private readonly wakes: number[] = [];

    constructor(private readonly data: AnimData) {
        for (const n of data.nodes) this.wakes.push((n.wake ?? 0) + (n.parent != null ? (this.wakes[n.parent] ?? 0) : 0));
        this.layers = data.animators.map((a) => {
            const clips = a.states.flatMap((s) => (s.clip != null && data.clips[s.clip] ? [data.clips[s.clip]] : []));
            return { state: a.default, next: 0, active: false, time: 0, nextTime: 0, span: 0, nextSpan: 0, progress: 0, fade: 0, fixed: true, start: null, mix: [[a.default, 0, 1]], memory: new PoseMemory(clips, this.restOf), out: [], posed: [false, false], refreshed: false };
        });
        this.params = data.animators.map((a) => new Map(a.params.map((p) => [p.name, p.default])));
        this.kinds = data.animators.map((a) => new Map(a.params.map((p) => [p.name, p.type])));
        this.layers.forEach((L, i) => {
            L.span = this.pace(i, L.state)[2];
        });
    }

    /** `Animator.SetBool` on every controller: it lands on a bool or a trigger of that name and nowhere else; a `speed` also sets the playback rate. */
    setBool(name: string, value: boolean, speed?: number): void {
        this.params.forEach((p, i) => {
            const kind = this.kinds[i].get(name);
            if (kind === BOOL || kind === TRIGGER) p.set(name, value);
        });
        if (speed !== undefined) this.setSpeed(speed);
    }

    /** `Animator.speed`, every controller, from now on. */
    setSpeed(speed: number): void {
        this.speedMul = speed > 0 ? f(speed) : 0;
    }

    currentLength(i = 0): number {
        return this.layers[i]?.span ?? 0;
    }

    hasState(name: string, i = 0): boolean {
        return this.data.animators[i]?.states.some((s) => s.name === name) ?? false;
    }

    hasParam(name: string): boolean {
        return this.params.some((p) => p.has(name));
    }

    stateName(i = 0): string {
        const a = this.data.animators[i];
        return a?.states[this.layers[i]?.state]?.name ?? "";
    }

    stateTime(i = 0): { state: number; time: number; next: number | null; nextTime: number; progress: number; weights: number[]; posed: [boolean, boolean]; refreshed: boolean } {
        const L = this.layers[i];
        return { state: L.state, time: L.time, next: L.active ? L.next : null, nextTime: L.nextTime, progress: L.progress, weights: L.mix.map(([, , w]) => w), posed: L.posed, refreshed: L.refreshed };
    }

    param(name: string, i = 0): boolean {
        return this.params[i]?.get(name) ?? false;
    }

    private clipOf(ai: number, si: number): AnimClip | null {
        const s = this.data.animators[ai].states[si];
        return s && s.clip != null ? (this.data.clips[s.clip] ?? null) : null;
    }

    private asleep(node: number): boolean {
        const wake = this.wakes[node] ?? 0;
        return wake > 0 && this.clock < wake + WAKE_SLACK;
    }

    /** One frame: every awake controller takes the whole of the frame's delta, its first frame included, and is evaluated once. */
    advance(dt: number): void {
        this.clock += dt;
        this.stepped = true;
        this.data.animators.forEach((a, ai) => {
            if (!a.states[this.layers[ai].state] || this.asleep(a.node)) return;
            this.step(ai, f(dt));
        });
    }

    private poses(ai: number, si: number): boolean {
        return this.data.animators[ai].states[si]?.keeps === true && this.clipOf(ai, si) === null;
    }

    private hasMotion(ai: number, si: number): boolean {
        return this.clipOf(ai, si) !== null || this.data.animators[ai].states[si]?.keeps === true;
    }

    private evaluate(ai: number): void {
        const L = this.layers[ai];
        if (L.refreshed) L.memory.refresh();
        const states = this.data.animators[ai].states;
        const parts = L.mix.map(([si, time, w], side) => {
            const clip = this.clipOf(ai, si);
            const fill = states[si]?.keeps ? (clip ? L.memory.held() : L.memory.shots[side as 0 | 1].fill) : undefined;
            return [clip ?? NO_MOTION, this.clipTime(ai, si, time), w, fill] as const;
        });
        L.out = mixTracks(parts, this.restOf);
        L.memory.keep(L.out);
    }

    private pace(ai: number, si: number): [number, number, number] {
        const state = this.data.animators[ai].states[si];
        const length = f(this.clipOf(ai, si)?.length ?? 0) || 1;
        const rate = f(this.speedMul * Math.abs(f(state?.speed ?? 1)));
        return [length, rate, rate !== 0 ? f(length / rate) : Number.POSITIVE_INFINITY];
    }

    private step(ai: number, dt: number): void {
        const a = this.data.animators[ai];
        const L = this.layers[ai];
        const state = a.states[L.state];
        const prev = L.time;
        const [length, rate, span] = this.pace(ai, L.state);
        L.span = span;
        L.time = f(f(f(rate * dt) / length) + L.time);
        L.posed = [this.poses(ai, L.state), false];
        L.refreshed = L.posed[0];
        if (L.posed[0]) L.memory.mark(0);
        let fired = false;
        let over = 0;
        if (!L.active) {
            for (const tr of [...a.any, ...state.transitions]) {
                if (!a.states[tr.to]) continue;
                const [go, past] = transitionFires(tr, prev, L.time, (name) => this.params[ai].get(name) ?? false);
                if (!go || (!tr.toSelf && tr.to === L.state)) continue;
                fired = true;
                over = past;
                for (const c of tr.conds) if (c.mode === 1 && this.kinds[ai].get(c.param) === TRIGGER) this.params[ai].set(c.param, false);
                L.active = true;
                L.next = tr.to;
                L.fade = f(tr.duration);
                L.fixed = tr.fixed;
                L.progress = 0;
                L.start = [f(tr.offset), f(past * (span === Number.POSITIVE_INFINITY ? 0 : span))];
                break;
            }
        }
        if (!L.active) {
            L.mix = [[L.state, L.time, 1]];
            this.evaluate(ai);
            return;
        }
        const unit = L.fixed ? 1 : span;
        const moved = fired ? 0 : f(f(dt * this.speedMul) / (unit !== 0 ? unit : 1));
        const scale = L.fixed && span !== Number.POSITIVE_INFINITY ? span : 1;
        L.progress = f((L.fade !== 0 ? f(f(moved + f(over * scale)) / L.fade) : 1) + L.progress);
        const [nextLength, nextRate, nextSpan] = this.pace(ai, L.next);
        L.nextSpan = nextSpan;
        if (L.start) {
            L.nextTime = f(L.start[0] + f(L.start[1] / nextSpan));
            L.start = null;
        } else L.nextTime = f(f(f(nextRate * dt) / nextLength) + L.nextTime);
        L.posed[1] = this.poses(ai, L.next);
        L.refreshed = L.posed[1];
        if (L.posed[1]) L.memory.mark(1);
        const [w0, w1] = fadeWeights(L.progress, this.hasMotion(ai, L.state), this.hasMotion(ai, L.next));
        L.mix = [
            [L.state, L.time, w0],
            [L.next, L.nextTime, w1],
        ];
        this.evaluate(ai);
        if (L.progress >= 1) {
            L.state = L.next;
            L.time = L.nextTime;
            L.span = L.nextSpan;
            L.active = false;
            L.progress = 0;
            L.memory.swap();
        }
    }

    /** The current controller state has played out: its clip ran to the end, nothing loops, and no transition waits. */
    settled(): boolean {
        return this.data.animators.every((a, ai) => {
            const L = this.layers[ai];
            const state = a.states[L.state];
            if (state && this.asleep(a.node)) return false;
            if (!state || L.active) return !state;
            const clip = this.clipOf(ai, L.state);
            if (clip?.loop) return false;
            return (!clip || L.time >= 1 - DONE_SLACK) && !state.transitions.some((t) => a.states[t.to] && t.hasExit && f(t.exitTime) > L.time);
        });
    }

    private clipTime(ai: number, si: number, time: number): number {
        const clip = this.clipOf(ai, si);
        if (!clip) return 0;
        const state = this.data.animators[ai].states[si];
        return clipTime(clipNorm(clipSeconds(clip.length, time), clip.length), 0, clip.length, f(clip.cycle ?? 0), clip.loop, f(state?.speed ?? 1));
    }

    pose(): Pose {
        const nodes: NodePose[] = this.data.nodes.map((n) => ({ pos: [...n.pos], rot: [...n.rot], scale: [...n.scale], active: n.active }));
        const meshes: MeshPose[] = this.data.meshes.map((m) => ({ enabled: m.enabled, mat: {} }));
        const systems: SystemPose[] = [];
        this.data.animators.forEach((a, ai) => {
            if (!a.enabled || this.asleep(a.node)) return;
            this.apply(this.layers[ai].out, nodes, meshes, systems);
        });
        this.data.nodes.forEach((n, i) => {
            if (n.wake && this.asleep(i)) nodes[i].active = false;
        });
        return { nodes, meshes, systems };
    }

    private readonly restOf = (t: AnimTrack): number[] => {
        if (t.sys) return (t.rest ?? [1, 1, 1, 1]).map((r) => r ?? 0);
        if (t.node != null) {
            const n = this.data.nodes[t.node];
            if (t.prop === "active") return [n.active ? 1 : 0];
            if (t.prop === "euler") return quatEuler(n.rot as Quat);
            return [...(n[t.prop as "pos" | "rot" | "scale"] as number[])];
        }
        const m = this.data.meshes[t.mesh ?? -1];
        if (t.prop === "enabled") return [m?.enabled ? 1 : 0];
        const v = m?.mat[t.key ?? ""];
        return Array.isArray(v) ? [...v] : [typeof v === "number" ? v : 0];
    };

    private apply(mixed: readonly Mixed[], nodes: NodePose[], meshes: MeshPose[], systems: SystemPose[]): void {
        for (const { t, v } of mixed) {
            if (t.sys) {
                const rest = (t.rest ?? [1, 1, 1, 1]).map((r) => r ?? 0);
                const hit = systems.find((s) => s.key === (t.key ?? "") && s.sys.join(",") === t.sys?.join(","));
                if (hit) hit.value = hit.value.map((x, i) => x + (v[i] ?? rest[i]) - rest[i]);
                else systems.push({ sys: t.sys, key: t.key ?? "", rest, value: rest.map((r, i) => v[i] ?? r), ...(t.to ? { to: t.to } : {}), ...(t.trail ? { trail: true } : {}) });
            } else if (t.node != null) {
                const n = nodes[t.node];
                if (!n) continue;
                if (t.prop === "active") n.active = switchOn(v[0]);
                else if (t.prop === "euler" || t.prop === "rot")
                    n.rot = clipQuat(t.prop === "rot" ? clipQuat(v) : clipEulerQuat([v[0], v[1], v[2]])); // the transform write divides every rotation by its length once more
                else n[t.prop as "pos" | "scale"] = [v[0], v[1], v[2]];
            } else if (t.mesh != null && meshes[t.mesh]) {
                if (t.prop === "enabled") meshes[t.mesh].enabled = switchOn(v[0]);
                else if (t.key) meshes[t.mesh].mat[t.key] = v.length === 1 ? v[0] : [...v];
            }
        }
    }

    /** Whether mesh `i` draws: its renderer enabled and its node and every ancestor active. */
    visible(pose: Pose, i: number): boolean {
        const m = this.data.meshes[i];
        if (!this.stepped || !m || !pose.meshes[i].enabled) return false;
        for (let n: number | null = m.node; n != null; n = this.data.nodes[n]?.parent ?? null) if (!pose.nodes[n]?.active) return false;
        return true;
    }
}

export type Mat34 = [number, number, number, number, number, number, number, number, number, number, number, number];

export function worldMatrices(data: AnimData, pose: Pose, turn: Vec3 | null): Mat34[] {
    const root = turn ? scriptTurn(turn) : null; // `_GenEffect` stores the cue's turn on the prefab root in place of the root's own rotation, the identity when the cue has none
    return data.nodes.map((_, i) => {
        const chain: LocalTrs[] = [];
        for (let n: number | null = i; n != null; n = data.nodes[n]?.parent ?? null) chain.push(pose.nodes[n]);
        return chainRows(chain, root);
    });
}

export function nodePlace(data: AnimData, pose: Pose, turn: Vec3 | null, i: number): Vec3 | null {
    const chain: LocalTrs[] = [];
    for (let n: number | null = i; n != null; n = data.nodes[n]?.parent ?? null) {
        if (!pose.nodes[n]) return null;
        chain.push(pose.nodes[n]);
    }
    if (!chain.length) return null;
    const w = chainRows(chain, turn ? scriptTurn(turn) : null);
    return [w[3], w[7], w[11]];
}

export function culledIndices(m: Pick<AnimMesh, "idx" | "cull">, xy: ArrayLike<number>, w: Mat34): number[] {
    if (m.cull !== 1 && m.cull !== 2) return m.idx; // a front face runs clockwise on screen (y up; `xy` is y down); under a mirroring matrix nothing is drawn
    const det = w[0] * (w[5] * w[10] - w[6] * w[9]) - w[1] * (w[4] * w[10] - w[6] * w[8]) + w[2] * (w[4] * w[9] - w[5] * w[8]);
    const out: number[] = [];
    if (det < 0) return out;
    for (let t = 0; t + 2 < m.idx.length; t += 3) {
        const [a, b, c] = [m.idx[t] * 2, m.idx[t + 1] * 2, m.idx[t + 2] * 2];
        const area = (xy[b] - xy[a]) * (xy[c + 1] - xy[a + 1]) - (xy[b + 1] - xy[a + 1]) * (xy[c] - xy[a]);
        if (area !== 0 && area > 0 === (m.cull === 2)) out.push(m.idx[t], m.idx[t + 1], m.idx[t + 2]);
    }
    return out;
}

export function cueRoot(data: AnimData): void {
    for (const n of data.nodes) if (n.parent == null) n.pos = [0, 0, 0]; // the client stores the cue's (x, y, 0) on the root before its Animator binds; the stage adds that place
}

export function restPose(data: AnimData): Pose {
    return { nodes: data.nodes.map((n) => ({ pos: [...n.pos], rot: [...n.rot], scale: [...n.scale], active: n.active })), meshes: [], systems: [] };
}

export function nodeTravel(worlds: readonly Mat34[], rest: readonly Mat34[], i: number): [number, number] | null {
    const now = worlds[i];
    const at = rest[i];
    return now && at ? [now[3] - at[3], now[7] - at[7]] : null;
}

export function nodeSpin(worlds: readonly Mat34[], rest: readonly Mat34[], i: number): [Vec3, Vec3, Vec3] | null {
    const now = worlds[i];
    const at = rest[i];
    if (!now || !at) return null;
    const axes = (m: Mat34) =>
        [0, 1, 2].map((j) => {
            const c = [m[j], m[4 + j], m[8 + j]];
            const n = Math.hypot(c[0], c[1], c[2]) || 1;
            return c.map((x) => x / n);
        });
    const [a, b] = [axes(now), axes(at)];
    const row = (r: number): Vec3 => [0, 1, 2].map((c) => a[0][r] * b[0][c] + a[1][r] * b[1][c] + a[2][r] * b[2][c]) as Vec3;
    return [row(0), row(1), row(2)];
}

export interface NodeReshape {
    turn: number;
    linear: [[number, number], [number, number]];
}

/** Unity's `scalingMode`: Hierarchy by world scale, Local by own scale, Shape not at all. */
export function nodeReshape(worlds: readonly Mat34[], rest: readonly Mat34[], now: Pose, at: Pose, i: number, mode: number): NodeReshape | null {
    const w = worlds[i];
    const r = rest[i];
    if (!w || !r) return null;
    const angle = (m: Mat34) => Math.atan2(m[4], m[0]);
    const len = (m: Mat34, j: number) => Math.hypot(m[j], m[4 + j], m[8 + j]);
    const ratio = (a: number, b: number) => (Math.abs(b) > 1e-9 ? a / b : 1);
    const [sx, sy] = mode === 1 ? [ratio(now.nodes[i]?.scale[0] ?? 1, at.nodes[i]?.scale[0] ?? 1), ratio(now.nodes[i]?.scale[1] ?? 1, at.nodes[i]?.scale[1] ?? 1)] : mode === 2 ? [1, 1] : [ratio(len(w, 0), len(r, 0)), ratio(len(w, 1), len(r, 1))];
    const [a, b] = [angle(w), angle(r)];
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    return {
        turn: a - b,
        linear: [
            [ca * sx * cb + sa * sy * sb, ca * sx * sb - sa * sy * cb],
            [sa * sx * cb - ca * sy * sb, sa * sx * sb + ca * sy * cb],
        ],
    };
}

export function projectMesh(data: AnimData, pose: Pose, i: number, turn: Vec3 | null, worlds?: Mat34[]): Float32Array {
    const m = data.meshes[i];
    const w = (worlds ?? worldMatrices(data, pose, turn))[m.node];
    const out = new Float32Array((m.pos.length / 3) * 2);
    for (let v = 0, o = 0; v < m.pos.length; v += 3, o += 2) {
        const [x, y, z] = [m.pos[v], m.pos[v + 1], m.pos[v + 2]];
        out[o] = w[0] * x + w[1] * y + w[2] * z + w[3];
        out[o + 1] = -(w[4] * x + w[5] * y + w[6] * z + w[7]);
    }
    return out;
}

/** The fixed step {@link animEndSec} walks the controllers by, so an exit-time chain is followed one transition at a time. */
const END_STEP = 1 / 60;
const END_CAP_SEC = 120;

/** Infinite when a default state loops, the controllers never settle, or a mesh stays up: nothing on the client takes it down. */
export function animEndSec(data: AnimData): number {
    let end = 0;
    for (const a of data.animators) {
        const s = a.states[a.default];
        if (!s || s.clip == null) continue;
        if (s.loop) return Number.POSITIVE_INFINITY;
        end = Math.max(end, data.clips[s.clip]?.length ?? 0);
    }
    const p = new AnimPlayer(data);
    let steps = 0;
    while (!p.settled() || steps * END_STEP < end - 1e-9) {
        if (steps * END_STEP >= END_CAP_SEC) return Number.POSITIVE_INFINITY;
        p.advance(END_STEP);
        steps += 1;
    }
    end = Math.max(end, steps * END_STEP);
    if (data.meshes.length === 0) return end;
    if (steps === 0) p.advance(0);
    const pose = p.pose();
    for (let i = 0; i < data.meshes.length; i++) if (p.visible(pose, i) && meshShows(data.meshes[i], pose.meshes[i])) return Number.POSITIVE_INFINITY;
    return end;
}

function meshShows(m: AnimMesh, p: MeshPose): boolean {
    const color = (p.mat.color as number[] | undefined) ?? (m.mat.color as number[] | undefined) ?? [1, 1, 1, 1];
    if (!(color[3] > 0)) return false;
    const amount = (p.mat.amount as number | undefined) ?? (m.mat.amount as number | undefined);
    if (m.mat.diss != null && typeof amount === "number" && amount >= 1) {
        const border = (p.mat.border as number | undefined) ?? (m.mat.border as number | undefined) ?? 0.1;
        return 1 - amount + border * (1 - roundEven(amount + 0.5)) > 0;
    }
    return true;
}
