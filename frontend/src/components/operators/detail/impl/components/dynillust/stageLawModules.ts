/** The forms of the engine's particle update a stage system can carry beyond the first noise law, in single precision and in the engine's operation order: Velocity over Lifetime and Force over Lifetime on curves, the module matrix of a World simulation, noise strengths on constants, curves and separate axes, a scroll speed on a curve, the Medium and Low quality kernels, damping off, the size and rotation amounts, gravity's three forms, and Limit Velocity's magnitude on two curves. */
import {
    curveSlow,
    fade,
    floatOf,
    floorParts,
    type LaneBody,
    type LaneCurve,
    type LaneWorld,
    laneCurve,
    laneLifeTime,
    limitParticle,
    moduleDraw,
    NOISE_POSITION_DRAW,
    NOISE_STRENGTH_DRAW,
    noiseDamping,
    noiseKernel,
    noiseOctaves,
    noiseScroll,
    perm,
    polyAt,
    polyBuild,
    polyValid,
    seedDraws,
    slope,
    VELOCITY_DRAW,
} from "./uiLaneModules";

const f = Math.fround;
const MAX = (a: number, b: number): number => (a >= b || Number.isNaN(a) ? a : b);

export const FORCE_DRAW = 0x12460f3b;
export const WIDE_GRAVITY_DRAW = 0xe2b7c3c3;
const ROT_K = floatOf(0x3c0efa35);
const SQRT2 = floatOf(0x3fb504f3);
const DIAG = floatOf(0x3f3504f3);
const GRAVITY_Y = floatOf(0xc11cf5c3);
const GRAVITY_SKIP = f(1e-8);

const IDENTITY_FLAT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export type Mat3 = readonly (readonly number[])[];
export const IDENTITY3: Mat3 = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
];

/** The transform words a module reads, as floats in the state's layout: the local-to-world columns (+0x3c), their inverse (+0xcc), the lossy scale (+0x154). Column j of a matrix sits at 4j to 4j + 2. */
export interface StageBasis {
    l2w: readonly number[];
    w2l: readonly number[];
    scale: readonly number[];
}

export interface StageWords {
    l2w: readonly number[];
    w2l: readonly number[];
    scale: readonly number[];
    pos?: readonly number[];
    rot?: readonly number[];
    speed?: LaneCurve;
}

export function wordsBasis(w: StageWords): StageBasis {
    const lay = (m: readonly number[]): number[] => [0, 1, 2].flatMap((j) => [f(m[3 * j]), f(m[3 * j + 1]), f(m[3 * j + 2]), 0]).concat([0, 0, 0, 1]);
    return { l2w: lay(w.l2w), w2l: lay(w.w2l), scale: w.scale.map(f) };
}

/** A curve's own optimised flag: one curve with the polynomial form's keys, or two curves both with them; none for constants. */
export function curveFlag(m: LaneCurve): boolean {
    if (m[0] === "curve") return polyValid(m[2]);
    if (m[0] === "twocurves") return polyValid(m[2]) && polyValid(m[3]);
    return false;
}

/** A MinMaxCurve where the caller picks the evaluator: `opt` the polynomial form, else the full evaluator times the scalar. */
export function mmValue(m: LaneCurve, t: number, r: number, opt: boolean): number {
    if (m[0] === "const" || m[0] === "two") return laneCurve(m, t, r);
    const s = f(m[1]);
    const at = (k: readonly (readonly number[])[]): number => (opt ? polyAt(polyBuild(k, s), t) : f(curveSlow(k, t) * s));
    if (m[0] === "curve") return at(m[2]);
    const hi = at(m[2]);
    const lo = at(m[3]);
    return f(lo + f(r * f(hi - lo)));
}

/** The three axes of a Velocity or Force module at the module's time with the draws of its own generator: the polynomial form only when all three carry the flag. */
function axesValues(axes: readonly LaneCurve[], seed: number, pct: number, draw: number): number[] {
    const r = seedDraws((seed + draw) >>> 0, 3);
    const t = laneLifeTime(pct);
    const opt = axes.every(curveFlag);
    return [0, 1, 2].map((k) => mmValue(axes[k], t, r[k], opt));
}

export const velocityLin = (seed: number, pct: number, axes: readonly LaneCurve[]): number[] => axesValues(axes, seed, pct, VELOCITY_DRAW);
export const forceValues = (seed: number, pct: number, axes: readonly LaneCurve[]): number[] => axesValues(axes, seed, pct, FORCE_DRAW);

export const mat3Rows = (m: Mat3, v: readonly number[]): number[] => [0, 1, 2].map((i) => f(f(f(m[i][0]) * f(v[0])) + f(f(f(m[i][1]) * f(v[1])) + f(f(m[i][2]) * f(v[2])))));

const column = (words: readonly number[], j: number): number[] => [f(words[4 * j]), f(words[4 * j + 1]), f(words[4 * j + 2])];

/** The matrix a module turns its vector by: the identity when system and module share a space; a World system's Local module the local-to-world columns as they are; a Local system's World module the world-to-local columns times the scale; both World the scale's diagonal. */
export function moduleMatrix(systemWorld: boolean, moduleWorld: boolean, b: StageBasis): Mat3 {
    let cols: number[][];
    if (systemWorld !== moduleWorld) {
        cols = systemWorld ? [0, 1, 2].map((j) => column(b.l2w, j)) : [0, 1, 2].map((j) => column(b.w2l, j).map((c) => f(c * f(b.scale[j]))));
    } else if (systemWorld) {
        const s = b.scale.map(f);
        cols = [
            [s[0], 0, 0],
            [0, s[1], 0],
            [0, 0, s[2]],
        ];
    } else return IDENTITY3;
    return [0, 1, 2].map((i) => [0, 1, 2].map((j) => cols[j][i]));
}

/** Animated velocity after Velocity over Lifetime on the orbit-free path: the curves' value turned by the module matrix, added to what was there. */
export function velocityCurve(anim: readonly number[], seed: number, pct: number, axes: readonly LaneCurve[], m: Mat3 = IDENTITY3): number[] {
    const w = mat3Rows(m, velocityLin(seed, pct, axes));
    return [0, 1, 2].map((i) => f(f(anim[i]) + w[i]));
}

/** Velocity after Force over Lifetime: dt times the module's force turned by the module matrix, added to the velocity. */
export function forceCurve(v: readonly number[], seed: number, pct: number, dt: number, axes: readonly LaneCurve[], m: Mat3 = IDENTITY3): number[] {
    const w = mat3Rows(m, forceValues(seed, pct, axes));
    return [0, 1, 2].map((i) => f(f(v[i]) + f(f(dt) * w[i])));
}

export const worldToLocal = (b: StageBasis): Mat3 => [0, 1, 2].map((i) => [0, 1, 2].map((j) => f(b.w2l[4 * j + i])));

/** Velocity after the Initial module's gravity in a constant, curve or two-constant modifier state; a Local system turns the pull by the world-to-local matrix. */
export function gravityForm(v: readonly number[], seed: number, dt: number, mm: LaneCurve, clock: number, duration: number, systemWorld: boolean, b: StageBasis): number[] {
    if (mm[0] === "twocurves") throw new Error("two-curve gravity is not a form of the law");
    const top = mm[0] === "two" ? mm[2] : mm[1];
    const g = f(top) === 0 ? [0, 0, 0] : [0, GRAVITY_Y, 0];
    const w2l = systemWorld ? null : worldToLocal(b);
    const out = v.map((x) => f(x));
    if (mm[0] === "const" || mm[0] === "curve") {
        const sq = g.map((x) => f(f(0 - x) * f(0 - x)));
        if (!(f(f(sq[0] + sq[1]) + f(sq[2] + 0)) > GRAVITY_SKIP)) return out;
        const m = mm[0] === "const" ? f(mm[1]) : mmValue(mm, f(f(clock) / f(duration)), 1, curveFlag(mm));
        const h = f(m * f(dt));
        let w = g.map((x) => f(x * h));
        if (w2l) w = mat3Rows(w2l, w);
        return [0, 1, 2].map((k) => f(w[k] + out[k]));
    }
    let d = g.map((x) => f(f(dt) * x));
    if (w2l) d = mat3Rows(w2l, d);
    const m = f(f(mm[1]) + f(moduleDraw(seed, WIDE_GRAVITY_DRAW) * f(f(mm[2]) - f(mm[1]))));
    return [0, 1, 2].map((k) => f(f(d[k] * m) + out[k]));
}

export const scrollSpeedAt = (mm: LaneCurve, clock: number, duration: number): number => mmValue(mm, f(f(clock) / f(duration)), 1, curveFlag(mm));

export interface WideNoise {
    frequency: number;
    damping: boolean;
    octaves: number;
    octaveScale: number;
    octaveMultiplier: number;
    quality: number;
    separate: boolean;
    strength: LaneCurve;
    strengthY: LaneCurve;
    strengthZ: LaneCurve;
    scrollSpeed: LaneCurve;
    positionAmount: LaneCurve;
    rotation: number;
    size: number | null;
}

const noiseStrengthAt = (mm: LaneCurve, seed: number, pct: number): number => mmValue(mm, laneLifeTime(pct), moduleDraw(seed, NOISE_STRENGTH_DRAW), curveFlag(mm));

const G2: readonly (readonly [number, number])[] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [DIAG, DIAG],
    [-DIAG, DIAG],
    [DIAG, -DIAG],
    [-DIAG, -DIAG],
];

export function noiseKernel2(a: number, b: number, fq: number): [number, number] {
    const [X0, ta] = floorParts(f(f(a) * fq));
    const [Y0, tb] = floorParts(f(f(b) * fq));
    const [X, Y] = [X0 & 255, Y0 & 255];
    const g00 = G2[perm(perm(X) + Y) & 7];
    const g01 = G2[perm(perm(X) + Y + 1) & 7];
    const g10 = G2[perm(perm(X + 1) + Y) & 7];
    const g11 = G2[perm(perm(X + 1) + Y + 1) & 7];
    const [ta1, tb1] = [f(ta + -1), f(tb + -1)];
    const n00 = f(f(ta * g00[0]) + f(tb * g00[1]));
    const n10 = f(f(ta1 * g10[0]) + f(tb * g10[1]));
    const n01 = f(f(ta * g01[0]) + f(tb1 * g01[1]));
    const n11 = f(f(ta1 * g11[0]) + f(tb1 * g11[1]));
    const [u, w] = [fade(ta), fade(tb)];
    const E = f(n00 + f(f(n11 - n01) - n10));
    const at = (i: number): number => f(f(u * f(g10[i] - g00[i])) + f(g00[i] + f(w * f(f(g01[i] - g00[i]) + f(u * f(g00[i] + f(f(g11[i] - g01[i]) - g10[i])))))));
    const Qa = f(f(n10 - n00) + f(w * E));
    const Qb = f(f(n01 - n00) + f(u * E));
    const fs = f(fq * SQRT2);
    return [f(fs * f(at(0) + f(slope(ta) * Qa))), f(fs * f(f(slope(tb) * Qb) + at(1)))];
}

function curlMedium(at: readonly number[], far: number, scroll: number, fq: number): number[] {
    const A = noiseKernel2(at[1], f(scroll + far), fq);
    const B = noiseKernel2(far, f(scroll + at[2]), fq);
    const C = noiseKernel2(at[2], f(scroll + at[1]), fq);
    return [f(A[0] - B[1]), f(C[0] - A[1]), f(B[0] - C[1])];
}

const G1 = [1, -1];

export function noiseKernel1(c: number, fq: number): number {
    const [X0, t] = floorParts(f(f(c) * fq));
    const X = X0 & 255;
    const g0 = G1[perm(X) & 1];
    const g1 = G1[perm(X + 1) & 1];
    const n = f(f(f(t + -1) * g1) - f(t * g0));
    return f(f(fq + fq) * f(f(fade(t) * f(g1 - g0)) + f(g0 + f(slope(t) * n))));
}

const curlLow = (at: readonly number[], far: number, scroll: number, fq: number): number[] => [noiseKernel1(f(scroll + at[1]), fq), noiseKernel1(f(scroll + at[2]), fq), noiseKernel1(f(scroll + far), fq)];

function curlHigh(at: readonly number[], far: number, scroll: number, fq: number, n: WideNoise): number[] {
    const K = n.octaves <= 1 ? (a: number, b: number, c: number) => noiseKernel(a, b, c, fq) : (a: number, b: number, c: number) => noiseOctaves(a, b, c, fq, n.octaves, f(n.octaveScale), f(n.octaveMultiplier));
    const s1 = K(at[2], at[1], f(scroll + at[0]));
    const s2 = K(far, at[2], f(scroll + at[1]));
    const s3 = K(at[1], far, f(scroll + at[2]));
    return [f(s3[0] - s2[1]), f(s1[0] - s3[1]), f(s2[0] - s1[1])];
}

export interface NoisePush {
    anim: number[];
    push: number[];
    rotation: number | null;
}

/** One particle through the noise dispatcher: strength per axis (one draw shared, or three of one generator), the position amount, the field at the offset times 100 plus the place, the curl by quality, the push into the animated velocity, and with a rotation amount the rotation's own step. */
export function noiseGeneral(n: WideNoise, pos: readonly number[], anim: readonly number[], seed: number, pct: number, off: readonly number[], scroll: number, dt: number): NoisePush {
    const t = laneLifeTime(pct);
    let st: number[];
    if (n.separate) {
        const r = seedDraws((seed + NOISE_STRENGTH_DRAW) >>> 0, 3);
        const axes = [n.strength, n.strengthY, n.strengthZ];
        st = axes.map((c, k) => mmValue(c, t, r[k], curveFlag(c)));
    } else {
        const one = noiseStrengthAt(n.strength, seed, pct);
        st = [one, one, one];
    }
    const pa = mmValue(n.positionAmount, t, moduleDraw(seed, NOISE_POSITION_DRAW), curveFlag(n.positionAmount));
    const [fq, damp] = noiseDamping(n.frequency, n.damping);
    const at = [0, 1, 2].map((i) => f(f(f(off[i]) * 100) + f(pos[i])));
    const far = f(at[0] + 100);
    const s = f(scroll);
    const curl = n.quality === 2 ? curlHigh(at, far, s, fq, n) : n.quality === 1 ? curlMedium(at, far, s, fq) : curlLow(at, far, s, fq);
    const push = [0, 1, 2].map((k) => f(f(damp * st[k]) * curl[k]));
    const out = [0, 1, 2].map((k) => f(f(f(pa) * push[k]) + f(anim[k])));
    const rotation = n.rotation !== 0 ? f(f(f(f(dt) * ROT_K) * f(n.rotation)) * push[2]) : null;
    return { anim: out, push, rotation };
}

/** The factor the size lane is multiplied by after a step: one plus the push times half the amount, at least zero. */
export const noiseSizeFactor = (push: number, amount: number): number => MAX(f(f(f(push) * f(f(amount) * 0.5)) + 1), 0);

export interface WideLimit {
    magnitude: LaneCurve;
    dampen: number;
}

export interface StageLawWide {
    world: boolean;
    basis: readonly number[];
    words?: StageWords | null;
    gravity: LaneCurve | null;
    velocity: readonly LaneCurve[] | null;
    force: readonly LaneCurve[] | null;
    noise: WideNoise | null;
    limit: WideLimit | null;
    inherit?: LaneCurve | null;
    start?: number | null;
}

export const INHERIT_DRAW = 0x0033e627;

/** A World newborn's velocity after Initial inherited velocity, once its start speed is in: the emitter's velocity word times the multiplier (one constant, or two at the particle's own draw), added per axis. */
export function inheritBirth(v: readonly number[], ev: readonly number[], m: LaneCurve, seed: number): number[] {
    if (m[0] !== "const" && m[0] !== "two") throw new Error("an inherit multiplier on a curve is not a form of the law");
    const k = m[0] === "const" ? f(m[1]) : f(f(m[1]) + f(moduleDraw(seed, INHERIT_DRAW) * f(f(m[2]) - f(m[1]))));
    return [0, 1, 2].map((i) => f(f(f(ev[i]) * k) + f(v[i])));
}

export interface WideWorld extends LaneWorld {
    clock: number;
    duration: number;
    basis: StageBasis;
    matrix: Mat3;
    posed?: StageWords;
}

/** The inverse of a local-to-world matrix (columns at 4j to 4j + 2) in single precision: each term of the adjugate, the determinant from the third row of the matrix and the adjugate's third column, the terms times its reciprocal. Equal to the engine's words on 262 of the 276 chains of x7. */
export function inverseWords(l2w: readonly number[]): number[] {
    const n = l2w.map(f);
    const nn = (a: number, b: number, c: number, d: number): number => f(f(n[a] * n[b]) - f(n[c] * n[d]));
    const adj: Record<number, number> = {
        0: nn(5, 10, 9, 6),
        1: f(-nn(1, 10, 9, 2)),
        2: nn(1, 6, 5, 2),
        4: f(-nn(4, 10, 8, 6)),
        5: nn(0, 10, 8, 2),
        6: f(-nn(0, 6, 4, 2)),
        8: nn(4, 9, 8, 5),
        9: f(-nn(0, 9, 8, 1)),
        10: nn(0, 5, 4, 1),
    };
    const det = f(f(f(n[2] * adj[8]) + f(n[6] * adj[9])) + f(n[10] * adj[10]));
    const out = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    if (det === 0 || !Number.isFinite(det)) return out;
    const r = f(1 / det);
    for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) out[k] = f(adj[k] * r);
    return out;
}

/** The transform words of a system whose local-to-world 3x3 has the px columns `axes` (row-major, an entry per px per unit): the columns over the px a unit spans, their inverse, and the column lengths for the scale. */
export function stageBasis(axes: readonly number[], pxPerUnit = 100): StageBasis {
    const m = [0, 1, 2].map((i) => [0, 1, 2].map((j) => f(axes[3 * i + j] / pxPerUnit)));
    const l2w = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) l2w[4 * j + i] = m[i][j];
    const scale = [0, 1, 2].map((j) => f(Math.hypot(m[0][j], m[1][j], m[2][j])));
    return { l2w, w2l: inverseWords(l2w), scale };
}

export function wideWorld(w: StageLawWide, off: number[], duration: number, basis: StageBasis = stageBasis(w.basis)): WideWorld {
    return { scroll: 0, off, w: IDENTITY_FLAT, clock: 0, duration, basis, matrix: moduleMatrix(w.world, false, basis) };
}

export interface WideAfter {
    rotation: number | null;
    sizeFactor: number | null;
}

/** One update of a wide-law particle in the engine's order, `pct` the percent the step starts from: gravity into the velocity and the animated velocity cleared, Velocity over Lifetime, the noise push, Force into the velocity, Limit Velocity from velocity plus animated velocity, then the step. */
export function stageWideStep(w: StageLawWide, b: LaneBody, s: WideWorld, pct: number, dt: number, fresh: boolean): WideAfter {
    if (w.gravity) b.v = gravityForm(b.v, b.seed, dt, w.gravity, s.clock, s.duration, w.world, s.basis);
    b.a = [0, 0, 0];
    if (w.velocity) b.a = velocityCurve(b.a, b.seed, pct, w.velocity, s.matrix);
    const n = w.noise ? noiseGeneral(w.noise, b.p, b.a, b.seed, pct, s.off, s.scroll, dt) : null;
    if (n) b.a = n.anim;
    if (w.force) b.v = forceCurve(b.v, b.seed, pct, dt, w.force, s.matrix);
    if (w.limit) b.v = limitParticle({ magnitude: w.limit.magnitude, dampen: w.limit.dampen, drag: 0, byArea: false, bySpeed: false }, b.v, b.a, b.seed, pct, dt, 0);
    b.p = b.p.map((x, i) => {
        const va = f(b.a[i] + b.v[i]);
        return f(x + (fresh ? f(va * f(f(1) * f(dt))) : f(f(va * f(1)) * f(dt))));
    });
    return { rotation: n?.rotation ?? null, sizeFactor: !n || w.noise?.size == null ? null : noiseSizeFactor(n.push[0], w.noise.size) };
}

export const wideScrollTick = (w: StageLawWide, k: WideWorld, dt: number, live: boolean): void => {
    if (live && w.noise) k.scroll = noiseScroll(k.scroll, dt, scrollSpeedAt(w.noise.scrollSpeed, k.clock, k.duration));
};
