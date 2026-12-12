import type { ICone3d, ICurveKeys, MMScalar } from "#/components/operators/detail/impl/components/dynillust/particles";
import type { StoryCommand } from "#/types/generated/StoryCommand";
import type { StoryEffect } from "#/types/generated/StoryEffect";
import { bool, int, key, num } from "./args";
import { chainTurn, flipTurn, quatRows, scriptTurn } from "./transformLaw";

export interface BgEffect {
    name: string;
    url: string;
    stem: string;
    layer: number;
    /** Canvas px from the centre, y up. */
    x: number;
    y: number;
    seq: number;
    fadeIn: number;
    fadeShown?: boolean;
    fadeType?: number | null;
    image?: string | null;
    delay?: number;
    /** `delay` is `movedelay`, the tween's `SetDelay`. */
    move?: { to: [number, number]; sec: number; delay?: number };
    anchor?: { from: DisplayAxis; to: DisplayAxis; sec: number; ease?: string };
    gone?: { sec: number };
    shot?: EffectShot;
    /** `_ExcuteBgEffect` reads `flip` only, no rox/roy/roz. */
    turn?: [number, number, number];
    held?: boolean;
    elapsed?: number;
    /** `[bgeffect]`: when it was issued, in script seconds from its frame's start (from the step's in the engine). */
    at?: number;
    /** `at` with each halt passed counted as one frame, not as long as its callbacks need. */
    rz?: number;
    cuts?: BgCut[];
    /** A prefab the client has and the export lacks: it lands and draws nothing. */
    blank?: boolean;
}

/** A clear (`fade` 0) or a layered hide; `id` comes from the effect seq counter, so it orders with the issues. */
export interface BgCut {
    id: number;
    at: number;
    rz?: number;
    fade: number;
}

export type DisplayAxis = [number | null, number | null];

interface EffectShot {
    delay: number;
    duration: number | null;
    turn: [number, number, number];
    held?: boolean;
}

interface BgEffectStep {
    /** Raw, unscaled script seconds. */
    wait: number;
    unmodelled: string[];
    unresolved?: string;
}

export function effectFor(assets: Partial<Record<string, StoryEffect>> | undefined, kind: "bgeffect" | "effect" | "imgeffect", name: string): StoryEffect | undefined {
    if (!assets) return undefined;
    // A map keyed by kind has no bare fallback: the client would find nothing in the other folder.
    const keyed = Object.keys(assets).some((k) => /^(bgeffect|effect|imgeffect):/.test(k));
    return keyed ? assets[`${kind}:${name}`] : assets[name];
}

/** `_ClearAllBgEffect` runs `_TryRemoveBgEffectWithLayer(layer, 0)` for layers 0 to 4 only. */
const CLEARED_LAYERS = 5;

const HIDE_DONE_SEC = 10;

export const isBgIssue = (k: string, e: BgEffect): boolean => k !== IMG_EFFECT_KEY && !e.shot && e.at !== undefined;

export const landingOf = (e: Pick<BgEffect, "at" | "delay">): number => (e.at ?? 0) + (e.delay ?? 0);

const rzLanding = (e: BgEffect): number => (e.rz ?? e.at ?? 0) + (e.delay ?? 0);

export type BgStatus = { kind: "pending" } | { kind: "current"; since: number } | { kind: "orphan"; since: number; cut: number; fade: number } | { kind: "dead"; at: number };

/** `early`: its sequence was made before this moment's commands, so DOTween's Update runs it before them. */
interface BgLanding {
    seq: number;
    at: number;
    early: boolean;
}

const tick = (t: number) => Math.round(t * 1e6);

export function layerStatus(lands: readonly BgLanding[], cuts: readonly BgCut[], now: number, waiting = false): Map<number, BgStatus> {
    const events = [...cuts.map((c) => ({ at: tick(c.at), rank: 1, order: c.id, cut: c as BgCut | null, seq: -1, raw: c.at })), ...lands.map((l) => ({ at: tick(l.at), rank: l.early ? 0 : 2, order: l.seq, cut: null as BgCut | null, seq: l.seq, raw: l.at }))].sort(
        (a, b) => a.at - b.at || a.rank - b.rank || a.order - b.order,
    );
    const out = new Map<number, BgStatus>(lands.map((l) => [l.seq, { kind: "pending" }]));
    const end = tick(now);
    let current: number | null = null;
    for (const ev of events) {
        if (ev.at > end || (waiting && ev.rank === 2 && ev.at === end)) break;
        if (ev.cut) {
            if (current === null) continue;
            const was = out.get(current);
            const since = was?.kind === "current" ? was.since : ev.raw;
            out.set(current, ev.cut.fade > 0 ? { kind: "orphan", since, cut: ev.raw, fade: ev.cut.fade } : { kind: "dead", at: ev.raw });
            current = null;
            continue;
        }
        if (current !== null) out.set(current, { kind: "dead", at: ev.raw });
        current = ev.seq;
        out.set(ev.seq, { kind: "current", since: ev.raw });
    }
    return out;
}

export function issuesOn(effects: Record<string, BgEffect>, layer: number): [string, BgEffect][] {
    return Object.entries(effects).filter(([k, e]) => isBgIssue(k, e) && e.layer === layer);
}

export const landingsOf = (issues: readonly BgEffect[], at: (e: BgEffect) => number = landingOf): BgLanding[] => issues.map((e) => ({ seq: e.seq, at: at(e), early: (e.delay ?? 0) > 0 }));

function cutLayer(effects: Record<string, BgEffect>, layer: number, cut: BgCut): void {
    for (const [k, e] of issuesOn(effects, layer)) effects[k] = { ...e, cuts: [...(e.cuts ?? []), cut] };
}

/** `now` is the step clock; the client reads no `block`, so nothing waits. */
export function applyBgEffect(effects: Record<string, BgEffect>, a: StoryCommand["args"], assets: Partial<Record<string, StoryEffect>> | undefined, nextSeq: () => number, ratio: number, now = 0): BgEffectStep {
    const unmodelled: string[] = [];
    const step = { wait: 0, unmodelled };
    // Every time is raw; only a layered hide's fade goes to 0 in quick play (`NeedSkipEffectFade`, AnimateRatio 0).
    const fadeRaw = Math.max(0, num(a.fadetime, 0));
    const name = key(a.name ?? "");
    const layer = a.layer === undefined || a.layer.trim() === "" ? -1 : int(a.layer, 0);

    if (name === "") {
        const reached = layer < 0 ? Array.from({ length: CLEARED_LAYERS }, (_, i) => i) : [layer];
        const hit = reached.filter((l) => issuesOn(effects, l).length > 0);
        if (hit.length) {
            const cut: BgCut = { id: nextSeq(), at: now, rz: now, fade: layer < 0 || ratio === 0 ? 0 : fadeRaw };
            for (const l of hit) cutLayer(effects, l, cut);
        }
        return step;
    }

    const found = effectFor(assets, "bgeffect", name);
    // The client cannot load it either and changes nothing.
    if (!found) return { ...step, unresolved: name };
    const delay = Math.max(0, num(a.delay, 0));
    const fadeShown = bool(a.fade, false);
    const move = cueMove(a, 0);
    const turn = cueTurn({ flip: a.flip });
    const inactive = fadeShown && found.fadeType === null;
    const seq = nextSeq();
    effects[`bg${seq}`] = {
        name,
        url: found.url,
        stem: found.stem,
        layer,
        x: num(a.x, 0),
        y: num(a.y, 0),
        seq,
        fadeIn: fadeShown ? fadeRaw : 0,
        ...(fadeShown ? { fadeShown } : {}),
        ...(found.fadeType !== undefined ? { fadeType: found.fadeType } : {}),
        ...(delay > 0 ? { delay } : {}),
        ...(move ? { move } : {}),
        ...(turn.some((t) => t !== 0) ? { turn } : {}),
        ...(found.missing || inactive ? { blank: true } : {}),
        at: now,
        rz: now,
    };
    return { ...step, ...(found.missing ? { unresolved: name } : {}) };
}

// Off the screen at `now` however long the reader took at each halt: on `rz` times, a floor on real time.
function surelyGone(e: BgEffect, issues: readonly BgEffect[], now: number): boolean {
    const land = rzLanding(e);
    if (land > now) return false;
    const cuts = e.cuts ?? [];
    const cutAt = (c: BgCut) => c.rz ?? c.at;
    const done = (c: BgCut) => {
        const plan = fadeOutPlan(e.fadeType ?? null, { sec: c.fade }, e.fadeShown === true);
        return now - cutAt(c) >= c.fade + HIDE_DONE_SEC && plan.kind !== "stay" && !(plan.kind === "liveOut" && plan.animator);
    };
    const after = cuts.filter((c) => cutAt(c) > land).sort((a, b) => a.id - b.id)[0];
    if (after && cuts.every((c) => !(c.fade > 0) || c.id > after.id || done(c))) return true;
    return issues.some((y) => {
        const yLand = rzLanding(y);
        return y.seq > e.seq && yLand <= now && land <= yLand && cuts.every((c) => !(c.fade > 0) || cutAt(c) > yLand || done(c));
    });
}

function dropGone(effects: Record<string, BgEffect>): void {
    const byLayer = new Map<number, BgEffect[]>();
    for (const [k, e] of Object.entries(effects)) if (isBgIssue(k, e)) byLayer.set(e.layer, [...(byLayer.get(e.layer) ?? []), e]);
    for (const [k, e] of Object.entries(effects)) if (isBgIssue(k, e) && surelyGone(e, byLayer.get(e.layer) ?? [], 0)) delete effects[k];
}

export function dropRetired(effects: Record<string, BgEffect>): void {
    dropGone(effects);
    for (const k of Object.keys(effects)) {
        const e = effects[k];
        if (e.shot) {
            if (!e.shot.held) effects[k] = { ...e, shot: { ...e.shot, held: true } };
        } else if (!e.held) effects[k] = { ...e, held: true };
    }
}

interface TimedFrame {
    state: { bgEffects: Record<string, BgEffect> };
    blocking: boolean;
    transitionSec: number;
    holdSec: number;
}

export const HALT_SEC = 1 / 60;

const shift = (e: BgEffect, at: number, rz: number): BgEffect => ({ ...e, at: (e.at ?? 0) - at, rz: (e.rz ?? e.at ?? 0) - rz, ...(e.cuts ? { cuts: e.cuts.map((c) => ({ ...c, at: c.at - at, rz: (c.rz ?? c.at) - rz })) } : {}) });

/** Frame-relative times for any stage built on a frame; in `live` a halt lasts until its callbacks land (`at`) and one frame (`rz`). */
export function settleRetired(frames: TimedFrame[], live: Record<string, BgEffect>): void {
    let start = 0;
    for (const f of frames) {
        const fx = { ...f.state.bgEffects };
        for (const [k, e] of Object.entries(fx)) if (isBgIssue(k, e)) fx[k] = shift(e, start, start);
        f.state = { ...f.state, bgEffects: fx };
        start += (f.blocking ? f.transitionSec : 0) + f.holdSec;
    }
    const last = frames.at(-1);
    if (last) dropGone(last.state.bgEffects);
    const waits = Object.entries(live)
        .filter(([k, e]) => isBgIssue(k, e))
        .map(([, e]) => landingOf(e) - start);
    const hold = Math.max(0, ...waits) + HALT_SEC;
    for (const [k, e] of Object.entries(live)) if (isBgIssue(k, e)) live[k] = shift(e, start + hold, start + HALT_SEC);
    dropGone(live);
}

export function landedEffects(frames: readonly TimedFrame[]): Record<string, BgEffect> {
    const last = frames.at(-1);
    if (!last) return {};
    const starts: number[] = [];
    let t = 0;
    for (const f of frames) {
        starts.push(t);
        t += (f.blocking ? f.transitionSec : 0) + f.holdSec;
    }
    const end = t;
    const out: Record<string, BgEffect> = {};
    for (const [k, e] of Object.entries(last.state.bgEffects)) {
        const old = e.shot ? e.shot.held : e.held;
        if (e.gone) {
            out[k] = e.held ? e : { ...e, held: true };
            continue;
        }
        if (old) {
            out[k] = e;
            continue;
        }
        const first = frames.findIndex((f) => f.state.bgEffects[k]?.seq === e.seq);
        const elapsed = end - starts[first < 0 ? starts.length - 1 : first];
        out[k] = e.shot ? { ...e, shot: { ...e.shot, held: true }, elapsed } : { ...e, held: true, elapsed };
    }
    return out;
}

function cueMove(a: StoryCommand["args"], madeAt: number): BgEffect["move"] {
    const xto = int(a.xto, -1);
    const yto = int(a.yto, -1);
    if (xto === -1 || yto === -1) return undefined;
    const delay = madeAt + Math.max(0, num(a.movedelay, 0));
    return { to: [xto, yto], sec: Math.max(0, num(a.movetime, 0)), ...(delay > 0 ? { delay } : {}) };
}

/** `_TryParseRotation`: `flip` reads `true` as 1. */
export function cueTurn(a: StoryCommand["args"]): [number, number, number] {
    const raw = (a.flip ?? "").trim();
    const flip = /^true$/i.test(raw) ? 1 : Number.parseInt(raw, 10) || 0;
    return flipTurn(num(a.rox, 0), num(a.roy, 0), num(a.roz, 0), flip);
}

export function applyEffect(effects: Record<string, BgEffect>, a: StoryCommand["args"], assets: Partial<Record<string, StoryEffect>> | undefined, nextSeq: () => number, _ratio: number): BgEffectStep {
    const unmodelled: string[] = [];
    const name = key(a.name ?? "");
    const found = name === "" ? undefined : effectFor(assets, "effect", name);
    if (!found) return { wait: 0, unmodelled, ...(name === "" ? {} : { unresolved: name }) };
    const layer = int(a.layer, 0);
    const delay = Math.max(0, num(a.delay, 0));
    // Moved only when `_TryGenEffect` returns the effect: an `AVGEffectItem` with a nonzero duration (every exported item has one).
    const move = found.fadeType === null ? undefined : cueMove(a, delay);
    // UNSETTLED: a full sorting tie with a [bgeffect] on its layer; Unity leaves the order undefined.
    if (Object.entries(effects).some(([k, e]) => isBgIssue(k, e) && e.layer === layer)) unmodelled.push("orderTie");
    const seq = nextSeq();
    effects[`!${seq}`] = {
        name,
        url: found.url,
        stem: found.stem,
        layer,
        x: num(a.x, 0),
        y: num(a.y, 0),
        seq,
        fadeIn: 0,
        ...(move ? { move } : {}),
        shot: { delay, duration: a.duration === undefined ? null : num(a.duration, 0), turn: cueTurn(a) },
    };
    return { wait: 0, unmodelled };
}

/** The client keeps one `[imgeffect]` (`AVGBattleEffectPanel`), outside the `[bgeffect]` clears. */
export const IMG_EFFECT_KEY = "^img";

/** `_ExcuteImageEffect` also reads `layer` (int, default 1) and `x`, `y`; the engine adds them. */
export function applyImgEffect(effects: Record<string, BgEffect>, a: StoryCommand["args"], assets: Partial<Record<string, StoryEffect>> | undefined, images: Partial<Record<string, string>> | undefined, nextSeq: () => number): BgEffectStep {
    const unmodelled = Object.keys(a).filter((k) => k !== "name" && k !== "image");
    delete effects[IMG_EFFECT_KEY];
    const name = key(a.name ?? "");
    if (name === "") return { wait: 0, unmodelled };
    const found = effectFor(assets, "imgeffect", name);
    if (!found) return { wait: 0, unmodelled, unresolved: name };
    const picture = (a.image ?? "").trim();
    const image = picture === "" ? null : (images?.[picture] ?? null);
    if (picture !== "" && image === null) unmodelled.push("image");
    effects[IMG_EFFECT_KEY] = { name, url: found.url, stem: found.stem, layer: 0, x: 0, y: 0, seq: nextSeq(), fadeIn: 0, image, ...(found.fadeType !== undefined ? { fadeType: found.fadeType } : {}) };
    return { wait: 0, unmodelled };
}

interface CueFrame {
    pos3: [number, number, number];
    axes3: [[number, number, number], [number, number, number]];
    dir3: [number, number, number] | null;
    localQuad: boolean;
    cone?: CueCone;
}

export interface CueCone {
    angleDeg: number;
    clamp?: MMScalar | null;
    frame3?: [Vec3, Vec3, Vec3];
    disc3?: [Vec3, Vec3];
    radius?: number;
    volume?: number;
    offset3?: Vec3;
    radiusThickness?: number;
    arcDeg?: number;
    randomDirection?: number;
    spherize?: number;
    /** Unity's arc mode: 0 Random, 1 Loop, 2 PingPong, 3 BurstSpread. */
    arcMode?: number;
    arcSpeed?: number;
    arcSpread?: number;
    scale3?: Vec3;
}

type CuePoint = { t: number; x: number; y: number; z?: number; k?: { ax: unknown[]; b: number[][] } };

export interface CuePush {
    x: number;
    y: number;
    space?: string;
    v3?: number[];
    curve?: CuePoint[];
    curveMin?: CuePoint[];
}

export const TURN_DEPTH_NEED = "turnDepth";

export function turnPush(v: CuePush, r: Mat3): CuePush | null {
    if (v.space !== "screen") return v;
    const tables = [v.curve, v.curveMin].filter((c): c is CuePoint[] => !!c);
    const whole = tables.every((c) => c.every((p) => p.z !== undefined) && (!c[0]?.k || c[0].k.b.length === 3));
    if (!v.v3 || v.v3.length !== 3 || !whole) return null;
    const point = (p: CuePoint): CuePoint => {
        const [x, y, z] = apply(r, [p.x, p.y, p.z ?? 0]);
        const k = p.k;
        return { ...p, x, y, z, ...(k ? { k: { ...k, b: [0, 1, 2].map((i) => turnRows(r, k.b.flat()).slice(i * 3, i * 3 + 3)) } } : {}) };
    };
    const w = apply(r, v.v3 as Vec3);
    return { ...v, x: w[0], y: w[1], v3: w, ...(v.curve ? { curve: v.curve.map(point) } : {}), ...(v.curveMin ? { curveMin: v.curveMin.map(point) } : {}) };
}

export interface CueSystem {
    pos: [number, number];
    rot?: number;
    emitDir?: [number, number] | null;
    startSpeed: MMScalar;
    startSize: MMScalar;
    startSizeY?: MMScalar | null;
    startRotation?: MMScalar;
    velocityOverLife?: CuePush | null;
    forceOverLife?: CuePush | null;
    storyNeeds?: string[];
    velocityClamp?: { dampen?: number; magnitude: MMScalar } | null;
    shape?: { type?: string; angleDeg?: number; rotDeg?: number; scale?: [number, number]; posOffset?: [number, number]; radius?: number; radiusThickness?: number; arcDeg?: number; cone3d?: ICone3d } | null;
    cue?: CueFrame;
    spawn3?: { lin: number[] } | null;
    depth?: { z?: number } | null;
    alignFrame?: number[] | null;
    alignLocal?: boolean;
    stepAge?: boolean;
    foldFrame?: number[] | null;
    foldTurn?: number;
    trail?: { joints?: { inv?: number[] | null } | null } | null;
    node?: number | null; // its node among the effect's anim.nodes
    turnChain?: number[][] | null; // its transform chain, own first, root last: rotation (x, y, z, w) then scale
}

export interface CueNode {
    parent: number | null;
    rot: readonly number[];
    scale: readonly number[];
}

type Vec3 = [number, number, number];
type Mat3 = [Vec3, Vec3, Vec3];

function mat3Mul(a: Mat3, b: Mat3): Mat3 {
    return [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j])) as Mat3;
}

export function unityEuler([x, y, z]: Vec3): Mat3 {
    const r = Math.PI / 180;
    const [sx, cx, sy, cy, sz, cz] = [Math.sin(x * r), Math.cos(x * r), Math.sin(y * r), Math.cos(y * r), Math.sin(z * r), Math.cos(z * r)];
    const rx: Mat3 = [
        [1, 0, 0],
        [0, cx, -sx],
        [0, sx, cx],
    ];
    const ry: Mat3 = [
        [cy, 0, sy],
        [0, 1, 0],
        [-sy, 0, cy],
    ];
    const rz: Mat3 = [
        [cz, -sz, 0],
        [sz, cz, 0],
        [0, 0, 1],
    ];
    return mat3Mul(mat3Mul(ry, rx), rz);
}

function apply(m: Mat3, v: Vec3): Vec3 {
    return [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as Vec3;
}

export function mapPoints<T extends { v: number; k?: ICurveKeys }>(curve: T[], f: (v: number) => number): T[] {
    const [zero, gain] = [f(0), f(1) - f(0)];
    return curve.map((p) => (p.k ? { ...p, v: f(p.v), k: { ...p.k, m: p.k.m * gain, a: (p.k.a ?? 0) * gain + zero } } : { ...p, v: f(p.v) }));
}

function mapScalar(s: MMScalar, f: (v: number) => number): MMScalar {
    switch (s.mode) {
        case "const":
            return { mode: "const", v: f(s.v) };
        case "range":
            return { mode: "range", min: f(s.min), max: f(s.max) };
        case "curve":
            return { mode: "curve", curve: mapPoints(s.curve, f) };
        case "rangeCurve":
            return { mode: "rangeCurve", min: mapPoints(s.min, f), max: mapPoints(s.max, f) };
    }
}

function norm3(v: Vec3): Vec3 {
    const n = Math.hypot(v[0], v[1], v[2]);
    return n > 1e-12 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 0];
}

function blendDir(d: Vec3, to: Vec3, t: number): Vec3 {
    const b = norm3([d[0] + (to[0] - d[0]) * t, d[1] + (to[1] - d[1]) * t, d[2] + (to[2] - d[2]) * t]);
    return b[0] === 0 && b[1] === 0 && b[2] === 0 ? d : b;
}

const SHARE_RADIAL = 24;
const SHARE_AZIMUTH = 72;
const SHARE_LENGTH = 8;
const SHARE_RANDOM = 32;

/** Twin of the exporter's `cone_mean_share`: Unity clamps the 3D speed and the runtime the screen one, so a velocity limit is scaled by this. */
export function coneMeanShare(cone: CueCone, axes: [Vec3, Vec3]): number {
    const deg = Math.PI / 180;
    const inner = 1 - Math.min(1, Math.max(0, cone.radiusThickness ?? 1));
    const tilt = Math.min(90, Math.max(0, cone.angleDeg)) * deg;
    const [sa, ca] = [Math.sin(tilt), Math.cos(tilt)];
    const [radius, volume] = [cone.radius ?? 0, cone.volume ?? 0];
    const [spherize, random] = [cone.spherize ?? 0, cone.randomDirection ?? 0];
    const arc = (cone.arcDeg ?? 360) * deg;
    const golden = Math.PI * (3 - Math.sqrt(5));
    const randoms: Vec3[] =
        random > 0
            ? Array.from({ length: SHARE_RANDOM }, (_, k) => {
                  const z = 1 - (2 * (k + 0.5)) / SHARE_RANDOM;
                  const r = Math.sqrt(1 - z * z);
                  return [r * Math.cos(golden * k), r * Math.sin(golden * k), z] as Vec3;
              })
            : [[0, 0, 0]];
    const lengths = volume > 0 && spherize > 0 ? SHARE_LENGTH : 1;
    let [total, n] = [0, 0];
    for (let i = 0; i < SHARE_RADIAL; i++) {
        const f = Math.sqrt(inner * inner + ((1 - inner * inner) * (i + 0.5)) / SHARE_RADIAL);
        for (let j = 0; j < SHARE_AZIMUTH; j++) {
            const phi = (arc * (j + 0.5)) / SHARE_AZIMUTH;
            const [sp, cp] = [Math.sin(phi), Math.cos(phi)];
            let d0 = norm3([f * sa * cp, f * sa * sp, ca]);
            if (d0[0] === 0 && d0[1] === 0 && d0[2] === 0) d0 = [0, 0, 1];
            for (let l = 0; l < lengths; l++) {
                const h = volume > 0 ? (volume * (l + 0.5)) / lengths : 0;
                const k = h / (d0[2] > 1e-6 ? d0[2] : 1);
                let d = d0;
                if (spherize > 0) {
                    const p = norm3([radius * f * cp + d0[0] * k, radius * f * sp + d0[1] * k, d0[2] * k]);
                    d = blendDir(d0, p[0] === 0 && p[1] === 0 && p[2] === 0 ? d0 : p, spherize);
                }
                for (const r of randoms) {
                    const e = random > 0 ? blendDir(d, r, random) : d;
                    const row = (m: Vec3) => m[0] * e[0] + m[1] * e[1] + m[2] * e[2];
                    total += Math.hypot(row(axes[0]), row(axes[1]));
                    n += 1;
                }
            }
        }
    }
    return total / n;
}

export function aimCone(s: CueSystem, cone: CueCone, r: Mat3): void {
    if (!cone.frame3 || !cone.disc3) return;
    const frame = cone.frame3.map((e) => apply(r, e));
    const disc = cone.disc3.map((e) => apply(r, e));
    const origin = apply(r, cone.offset3 ?? [0, 0, 0]);
    const axes: [Vec3, Vec3] = [
        [frame[0][0], frame[1][0], frame[2][0]],
        [frame[0][1], frame[1][1], frame[2][1]],
    ];
    const length = cone.volume ?? 0;
    s.shape = {
        ...s.shape,
        cone3d: {
            angleDeg: cone.angleDeg,
            radius: cone.radius ?? 0,
            radiusThickness: cone.radiusThickness ?? 1,
            arcDeg: cone.arcDeg ?? 360,
            length,
            emitFrom: length > 0 ? "volume" : "base",
            randomDirection: cone.randomDirection ?? 0,
            spherize: cone.spherize ?? 0,
            disc: [
                [disc[0][0], disc[1][0]],
                [disc[0][1], disc[1][1]],
            ],
            axes,
            origin: [origin[0], origin[1]],
            ...(cone.arcMode === 1 ? { arcMode: "loop" as const, arcSpeed: cone.arcSpeed ?? 1 } : cone.arcMode === 3 ? { arcMode: "burstSpread" as const } : {}),
            ...(cone.arcSpread && cone.arcSpread > 0 ? { arcSpread: cone.arcSpread } : {}),
            ...(cone.scale3 ? ({ scale3: cone.scale3 } as object) : {}),
        },
    };
    if (cone.clamp && s.velocityClamp) {
        const share = coneMeanShare(cone, axes);
        s.velocityClamp = { ...s.velocityClamp, magnitude: mapScalar(cone.clamp, (x) => x * share) };
    }
}

/** `r . m` for a row-major 3x3. */
export function turnRows(r: Mat3, m: number[]): number[] {
    return [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => r[i][0] * m[j] + r[i][1] * m[3 + j] + r[i][2] * m[6 + j]));
}

export const TURN_FOLD_NEED = "turnFold";
export const TURN_TRAIL_NEED = "turnTrail";
const FOLD_TURN_MIN = 1e-6;

function hold(s: CueSystem, need: string): void {
    if (!s.storyNeeds?.includes(need)) s.storyNeeds = [...(s.storyNeeds ?? []), need];
}

const CHAIN_FRAME_GAP = 1e-6;
const UNTURNED: readonly number[] = [0, 0, 0, 1];

/** The system's frame under the client's stored root rotation, in the engine's single-precision chain, or null: no chain is carried, or the chain's unturned frame is not the exported one (a scale folded into it, or another node). */
export function turnedFrame(s: CueSystem, root: readonly number[], nodes?: readonly CueNode[] | null): number[] | null {
    const frame = s.alignFrame ?? s.foldFrame;
    let chain: { rot: readonly number[]; scale: readonly number[] }[] | null = null;
    if (s.turnChain?.length) chain = s.turnChain.map((c) => ({ rot: c.slice(0, 4), scale: c.slice(4, 7) }));
    else if (nodes && s.node != null && nodes[s.node]) {
        chain = [];
        for (let n: number | null = s.node; n != null; n = nodes[n]?.parent ?? null) chain.push(nodes[n]);
    }
    if (!chain || frame?.length !== 9) return null;
    const rest = quatRows(chainTurn(chain, UNTURNED));
    if (rest.some((v, i) => !(Math.abs(v - frame[i]) <= CHAIN_FRAME_GAP))) return null;
    return quatRows(chainTurn(chain, root));
}

function unfoldQuad(s: CueSystem, r: Mat3, exact: number[] | null): boolean {
    const rest = s.startRotation ?? { mode: "const", v: 0 };
    if (!s.stepAge || s.foldFrame?.length !== 9 || (rest.mode !== "const" && rest.mode !== "range")) return false;
    const back = s.foldTurn !== undefined && Math.abs(s.foldTurn) > FOLD_TURN_MIN ? s.foldTurn : 0;
    if (back !== 0) s.startRotation = mapScalar(rest, (x) => x - back);
    s.alignFrame = exact ?? turnRows(r, s.foldFrame);
    s.alignLocal = true;
    s.foldFrame = null;
    s.foldTurn = undefined;
    return true;
}

const ROOT_GAP = 1e-6; // px; the bake's own rounding (under 1e-12 on the export) is no offset

export function rootSystems(systems: CueSystem[]): boolean {
    let moved = false; // `_GenEffect` and `_GenImgEffect` store the cue's (x, y, 0) on the instantiated root, in place of the position the prefab saved there
    for (const s of systems) {
        const at = s.cue?.pos3;
        if (!at || (Math.abs(s.pos[0] - at[0]) <= ROOT_GAP && Math.abs(s.pos[1] - at[1]) <= ROOT_GAP)) continue;
        s.pos = [at[0], at[1]];
        moved = true;
    }
    return moved;
}

/** A fold in the screen plane goes back to Unity's product `turn . frame . particle turn` with its authored angle (the exporter added none under `FOLD_TURN_MIN`); any other fold holds under `turnFold` off z. A Local velocity or force turns in 3D or holds under `turnDepth`, a joint trail under `turnTrail` off z. */
export function turnSystems(systems: CueSystem[], turn: Vec3, nodes?: readonly CueNode[] | null): void {
    if (turn.every((t) => t === 0)) return;
    const r = unityEuler(turn);
    const root = scriptTurn(turn);
    const angle = (v: Vec3) => (Math.atan2(v[1], v[0]) * 180) / Math.PI;
    const offZ = turn[0] !== 0 || turn[1] !== 0;
    for (const s of systems) {
        const c = s.cue;
        if (!c) continue;
        const p = apply(r, c.pos3);
        s.pos = [p[0], p[1]];
        const [u, v] = c.axes3;
        const [u2, v2] = [apply(r, u), apply(r, v)];
        const lu = Math.hypot(u[0], u[1]);
        const du = lu > 1e-6 && Math.hypot(u2[0], u2[1]) > 1e-6 ? angle(u2) - angle(u) : 0;
        s.rot = (s.rot ?? 0) + du;
        const framed = !!s.alignFrame;
        const exact = c.localQuad || (framed && s.alignLocal) ? turnedFrame(s, root, nodes) : null;
        if (c.localQuad && !framed && !unfoldQuad(s, r, exact) && lu > 1e-6) {
            if (offZ) hold(s, TURN_FOLD_NEED);
            const lv = Math.hypot(v[0], v[1]);
            const fu = Math.hypot(u2[0], u2[1]) / lu;
            const fv = lv > 1e-6 ? Math.hypot(v2[0], v2[1]) / lv : 1;
            s.startRotation = mapScalar(s.startRotation ?? { mode: "const", v: 0 }, (x) => x + du);
            const sizeY = s.startSizeY ?? s.startSize;
            s.startSize = mapScalar(s.startSize, (x) => x * fu);
            s.startSizeY = mapScalar(sizeY, (x) => x * fv);
        }
        if (s.spawn3) s.spawn3 = { ...s.spawn3, lin: turnRows(r, s.spawn3.lin) };
        if (s.depth) s.depth = { ...s.depth, z: p[2] };
        if (framed && s.alignFrame && s.alignLocal) s.alignFrame = exact ?? turnRows(r, s.alignFrame);
        const joints = s.trail?.joints;
        const inv = joints?.inv;
        if (joints && inv) s.trail = { ...s.trail, joints: { ...joints, inv: [0, 1, 2].flatMap((i) => r.map((row) => inv[i * 3] * row[0] + inv[i * 3 + 1] * row[1] + inv[i * 3 + 2] * row[2])) } };
        if (joints && offZ) hold(s, TURN_TRAIL_NEED);
        const cone = c.cone;
        if (cone?.frame3 && cone.disc3) {
            aimCone(s, cone, r);
        } else if (s.emitDir && c.dir3) {
            const d = c.dir3;
            const d2 = apply(r, d);
            const [l, l2] = [Math.hypot(d[0], d[1]), Math.hypot(d2[0], d2[1])];
            if (l2 > 1e-6) s.emitDir = [d2[0] / l2, d2[1] / l2];
            if (l > 1e-6) s.startSpeed = mapScalar(s.startSpeed, (x) => (x * l2) / l);
        }
        for (const key of ["velocityOverLife", "forceOverLife"] as const) {
            const push = s[key];
            if (!push) continue;
            const turned = turnPush(push, r);
            if (turned) s[key] = turned;
            else hold(s, TURN_DEPTH_NEED);
        }
    }
}

export function scalarMax(s: MMScalar | number | undefined): number {
    if (typeof s === "number") return s;
    if (!s) return 0;
    switch (s.mode) {
        case "const":
            return s.v;
        case "range":
            return Math.max(s.min, s.max);
        case "curve":
            return Math.max(0, ...s.curve.map((p) => p.v));
        case "rangeCurve":
            return Math.max(0, ...s.max.map((p) => p.v), ...s.min.map((p) => p.v));
    }
}

/** `_TryGenEffect`: a nonzero `_effectDuration` wins unless the cue's `duration` is nonzero and different. */
export function shotEndSec(systems: readonly { looping: boolean; duration: number; delay?: number; simSpeed?: number; lifetime: MMScalar }[], effectDuration: number | null | undefined, cueDuration: number | null, post?: EffectPost | null, clips: readonly { length: number; endless: boolean }[] = []): number {
    const life = effectDuration ?? 0;
    const asked = cueDuration ?? 0;
    if (life !== 0) return asked !== 0 && asked !== life ? asked : life;
    if (systems.some((s) => s.looping)) return Number.POSITIVE_INFINITY;
    if (clips.some((c) => c.endless)) return Number.POSITIVE_INFINITY;
    let end = Math.max(0, ...systems.map((s) => (s.delay ?? 0) + (s.duration + scalarMax(s.lifetime)) / (s.simSpeed && s.simSpeed > 0 ? s.simSpeed : 1)), ...clips.map((c) => c.length));
    if (post) {
        const clip = post.clip;
        if (!clip || clip.loop === true || clip.loop === 1) return Number.POSITIVE_INFINITY;
        end = Math.max(end, clip.length ?? clip.keys.at(-1)?.[0] ?? 0);
    }
    return end;
}

export function smoothStep(t: number): number {
    const c = t <= 0 ? 0 : t >= 1 ? 1 : t;
    return c * c * (3 - 2 * c);
}

/** `HideEffect` by `fadeType`: 2 without `fade=true`'s cached counts throws and stays; 4 sets the Animator's `End` bool; 0 and 1 leave it drawn; no `AVGEffectItem` cuts. */
export type FadeOutPlan = { kind: "cut" } | { kind: "stay" } | { kind: "maxParticles"; sec: number } | { kind: "liveOut"; animator: boolean; sec: number };

export const fadeTimed = (sec: number): boolean => Math.fround(sec) > Math.fround(1e-5);

export function fadeOutPlan(fadeType: number | null | undefined, gone: NonNullable<BgEffect["gone"]>, fadeShown: boolean): FadeOutPlan {
    const sec = gone.sec;
    if (!fadeTimed(sec) || fadeType === null || fadeType === undefined) return { kind: "cut" };
    if (fadeType === 2) return fadeShown ? { kind: "maxParticles", sec } : { kind: "stay" };
    if (fadeType === 3) return { kind: "liveOut", animator: false, sec };
    if (fadeType === 4) return { kind: "liveOut", animator: true, sec };
    if (fadeType === 0 || fadeType === 1) return { kind: "stay" };
    return { kind: "cut" };
}

export type FadeInPlan = { kind: "none" } | { kind: "maxParticles"; sec: number } | { kind: "emitOff"; sec: number } | { kind: "animator"; sec: number };

export function fadeInPlan(fadeType: number | null | undefined, fadeIn: number): FadeInPlan {
    if (!fadeTimed(fadeIn)) return { kind: "none" };
    if (fadeType === 2) return { kind: "maxParticles", sec: fadeIn };
    if (fadeType === 3) return { kind: "emitOff", sec: fadeIn };
    if (fadeType === 4) return { kind: "animator", sec: fadeIn };
    return { kind: "none" };
}

/** `_EffectMove` eases OutQuad, DOTween's default. */
export function effectOffset(e: Pick<BgEffect, "x" | "y" | "move">, t: number): [number, number] {
    const m = e.move;
    if (!m) return [e.x, e.y];
    const run = t - (m.delay ?? 0);
    const u = run <= 0 ? 0 : m.sec > 0 ? Math.min(1, run / m.sec) : 1;
    const k = 1 - (1 - u) * (1 - u);
    return [e.x + (m.to[0] - e.x) * k, e.y + (m.to[1] - e.y) * k];
}

/** Never 0, which the emitter reads as no cap. */
export function fadedMaxParticles(original: number, t: number, sec: number): number {
    if (!(original > 0)) return original;
    return Math.max(1, Math.round(original * (1 - smoothStep(sec > 0 ? t / sec : 1))));
}

export function fadedInMaxParticles(original: number, t: number, sec: number): number {
    if (!(original > 0)) return original;
    return Math.max(1, Math.round(original * smoothStep(sec > 0 ? t / sec : 1)));
}

export function effectTextureBase(jsonUrl: string): string {
    return jsonUrl.replace(/\[particles\]\.json(\?.*)?$/, "[particles]/");
}

export function fxOffByQuery(search: string): boolean {
    return new URLSearchParams(search).get("fx") === "0";
}

export interface EffectPost {
    blur: { enabled?: number | boolean; blurDegree?: number; blurSpread?: number; resMode?: number; quality?: number };
    weight?: number | null;
    clip?: { keys: [number, number][]; segs?: number[][]; held?: string | null; length?: number | null; loop?: boolean | number | null } | null;
}

/** A streamed clip curve at `t`, in single precision: the cubic `((c0 dt + c1) dt + c2) dt + value` of the newest key at or before `t`, in the seconds since that key; the first key's value before it. */
export function sampleSegs(segs: readonly number[][], t: number): number {
    const f = Math.fround;
    const at = f(t);
    let i = 0;
    while (i + 1 < segs.length && f(segs[i + 1][0]) <= at) i++;
    const [k, c0, c1, c2, v] = segs[i].map(f);
    const dt = f(at - k);
    return dt > 0 ? f(f(f(f(f(f(c0 * dt) + c1) * dt) + c2) * dt) + v) : v;
}

export function postWeightAt(post: EffectPost, t: number): number {
    if (post.clip?.held) return 0;
    if (post.clip?.segs?.length) return sampleSegs(post.clip.segs, Math.min(t, post.clip.length ?? t));
    const keys = post.clip?.keys ?? [];
    if (keys.length === 0) return post.weight ?? 0;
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

/** What `HGMobileBlurRenderer.Render` reads off the rig's settings at weight w: the uber mix (`_HGMobileBlurSettings.x`), the pass-1 spread and the step scale above the first 0.2 of degree, the 2x or 4x target divisor and the pass count, all binary32. The settings blend by weight in single precision, `f(a + f(f(b - a) * t))`. */
export interface PostBlurParams {
    mix: number;
    spread: number;
    rest: number;
    down: 2 | 4;
    iterations: 1 | 4;
}

export function blurParams(post: EffectPost, weight: number): PostBlurParams | null {
    const w = Math.min(1, Math.max(0, weight));
    if (!(w > 0)) return null;
    const b = post.blur;
    const f = Math.fround;
    const t = f(w);
    const lerp = (base: number, v: number | undefined) => (v === undefined ? f(base) : f(f(base) + f(f(f(v) - f(base)) * t)));
    const degree = lerp(0, b.blurDegree);
    if (!b.enabled || !(degree > 0)) return null;
    return {
        mix: degree > f(0.2) ? 1 : f(degree / f(0.2)),
        spread: lerp(0.2, b.blurSpread),
        rest: f(Math.max(f(degree + f(-0.2)), 0) / f(0.8)),
        down: (b.quality ?? 1) === 1 ? 4 : 2,
        iterations: b.resMode ? 4 : 1,
    };
}

export interface PostBlur extends PostBlurParams {
    seq: number;
}

/** The blur each effect band's post rigs stand at; the stage draws the newest one over the scene camera's layers. */
export const postBlurs = {
    entries: new Map<object, PostBlur>(),
    listeners: new Set<() => void>(),
    set(owner: object, blur: PostBlur | null): void {
        const was = this.entries.get(owner);
        if (!blur && !was) return;
        if (blur && was && was.mix === blur.mix && was.spread === blur.spread && was.rest === blur.rest && was.down === blur.down && was.iterations === blur.iterations && was.seq === blur.seq) return;
        if (blur) this.entries.set(owner, blur);
        else this.entries.delete(owner);
        for (const l of this.listeners) l();
    },
    top(): PostBlur | null {
        let top: PostBlur | null = null;
        for (const b of this.entries.values()) if (!top || b.seq > top.seq) top = b;
        return top;
    },
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    },
};

export const SCENE_CANVAS: Readonly<Record<number, readonly [name: string, order: number]>> = {
    1: ["SceneCanvas", 0], // by the id the client's order routines look up; the order is the Canvas component's serialized one
    3: ["panel_background", 1],
    4: ["panel_large_background", 2],
    5: ["panel_bgoverlay", 10],
    6: ["panel_character", 61],
    7: ["panel_charoverlay", 70],
    8: ["panel_image", 121],
    9: ["panel_showItem", 130],
    10: ["panel_character_cutin", 180],
    11: ["CgItemCanvas", 180],
    12: ["panel_cgoverlay", 131],
    13: ["EffectCanvas", 181],
    14: ["CoverCanvas", 352],
    15: ["VideoCanvas", 353],
};
export const EFFECT_CANVAS = 13;
export const CG_ITEM_CANVAS = 11;
export const SLOT_CANVAS = { bgover: 5, charover: 7, cgover: 12 } as const; // `AVGDisplayableHolder._GetCanvas`

export function canvasOrder(id: number, layer: number): number {
    return SCENE_CANVAS[id][1] + 10 * (layer - 1); // `CalculateOrderOffset`
}

type FxBand = "char" | "cg" | "item" | "low" | "l0" | "l1" | "l2" | "l3" | "l4" | "l5" | "top";
export type OrderedEffect = Pick<BgEffect, "layer" | "image"> & { imgLayer?: number; slot?: keyof typeof SLOT_CANVAS };

/** `ShrinkSortingOrders`: the layer's order on the effect canvas (a display's on its slot's canvas) plus the renderer's rank; `[imgeffect]` adds 10 x layer to the prefab's order. */
export function clientOrder(e: OrderedEffect, own = 0): number {
    if (e.image !== undefined) return 10 * (e.imgLayer ?? 1) + own;
    return canvasOrder(e.slot ? SLOT_CANVAS[e.slot] : EFFECT_CANVAS, e.layer) + own;
}

export function orderRanks(all: readonly number[]): (sort: number) => number {
    const ranked = [...new Set(all)].sort((a, b) => a - b); // every renderer of the prefab counts, switched-off ones included
    return (sort) => ranked.indexOf(sort);
}

export function effectOrders(e: OrderedEffect, sorts: readonly number[], all: readonly number[] = sorts): number[] {
    const distinct = [...new Set(sorts)].sort((a, b) => a - b);
    const rank = orderRanks([...all, ...sorts]);
    return distinct.map((s) => clientOrder(e, e.image !== undefined ? s : rank(s)));
}

/** A member whose order meets a canvas its band is drawn across: a display's own layer canvas (rank 0) or the next layer's (rank 10), a scene effect's next CG item layer (rank 9). */
export function orderEdge(e: OrderedEffect, rank: number): boolean {
    if (e.image !== undefined) return false;
    if (e.slot) return rank === 0 || rank >= 10;
    return e.layer < 6 && rank >= 9;
}

/** What is on the stage at a moment besides the effects' members, as far as the effect bands' order goes. */
export interface EdgeScene {
    cg: readonly number[]; // CG item layers
    effects: readonly OrderedEffect[];
    cutins: number;
    interludes: number;
    slotContent: readonly { slot: keyof typeof SLOT_CANVAS; layer: number }[]; // pictures and key visuals
}

export interface EdgeRoom {
    floor: number; // the highest order of a canvas the stage draws under the band
    ceiling: number; // the lowest order of what it draws over the band
    ceilingCanvas: boolean; // only canvases sit on that order
}

const DOM_BANDS = ["bgover", "char", "charover", "cg", "item", "cgover", "low", "l0", "l1", "l2", "l3", "l4", "l5", "top"]; // `Stage.tsx`, bottom to top
const between = (band: string): number => DOM_BANDS.indexOf(band) - 0.5;
const PANELS: readonly (readonly [id: number, at: number])[] = [
    [6, between("charover")],
    [8, between("item")],
    [9, between("cgover")],
];
const bandAt = (e: OrderedEffect): number => DOM_BANDS.indexOf(e.slot ?? orderBand(clientOrder(e)));
const cgAt = (layer: number): number => between(cgBand(layer) < 6 ? `l${cgBand(layer)}` : "top");

export function edgeRoom(e: OrderedEffect, scene: EdgeScene): EdgeRoom {
    const at = bandAt(e);
    type Row = [order: number, canvas: boolean, at: number];
    const rows: Row[] = [
        ...scene.cg.map((l): Row => [canvasOrder(CG_ITEM_CANVAS, l), true, cgAt(l)]),
        ...scene.slotContent.map((d): Row => [canvasOrder(SLOT_CANVAS[d.slot], d.layer), true, between(d.slot)]),
        ...PANELS.map(([id, place]): Row => [canvasOrder(id, 1), true, place]), // the character, image and shown item panels, whatever they hold
        ...(scene.cutins > 0 ? [[canvasOrder(10, 1), true, between("l1")] as Row] : []),
        ...(scene.interludes > 0 ? [[Number.NEGATIVE_INFINITY, false, between("l1")] as Row] : []), // no canvas order known
        ...scene.effects.map((o): Row => [clientOrder(o), false, bandAt(o)]), // an effect's lowest order: its members sit at it or above
    ];
    const over = rows.filter((r) => r[2] > at);
    const ceiling = Math.min(...over.map((r) => r[0]));
    return { floor: Math.max(...rows.filter((r) => r[2] < at && r[1]).map((r) => r[0])), ceiling, ceilingCanvas: over.every((r) => r[0] !== ceiling || r[1]) };
}

/** The DOM band an order falls in: under the characters (61), the CG (121), the shown item (130), the cut-ins (180), or over them. */
export function orderBand(order: number): FxBand {
    if (order < 61) return "char";
    if (order < 121) return "cg";
    if (order < 131) return "item";
    if (order < 171) return "low"; // under a CG item of layer 0 (170)
    if (order < 231) return `l${Math.floor((order - 171) / 10)}` as FxBand;
    return "top";
}

export function cgBand(layer: number): number {
    return Math.min(6, Math.max(0, Math.trunc(layer))); // `_OverrideLayer`: the slot canvas sits at 180 + 10 x (layer - 1)
}

export function bandEffects(fx: Record<string, BgEffect> | undefined, band: FxBand): Record<string, BgEffect> | undefined {
    if (!fx) return undefined;
    const out = Object.fromEntries(Object.entries(fx).filter(([, e]) => orderBand(clientOrder(e)) === band));
    return Object.keys(out).length ? out : undefined;
}
