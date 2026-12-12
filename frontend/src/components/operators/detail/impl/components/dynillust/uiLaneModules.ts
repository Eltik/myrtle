/** The particle modules a UI lane system runs each update, in single precision and in Unity's operation order: gravity, Velocity over Lifetime (linear, orbital, radial), Noise (High quality, shared strength), Limit Velocity over Lifetime (magnitude and constant drag), the circle shape, and the position step. */
const f = Math.fround;
const WORD_F = new Float32Array(1);
const WORD_U = new Uint32Array(WORD_F.buffer);

export const wordOf = (x: number): number => {
    WORD_F[0] = x;
    return WORD_U[0];
};

export const floatOf = (w: number): number => {
    WORD_U[0] = w >>> 0;
    return WORD_F[0];
};

const MAX = (a: number, b: number): number => (a >= b || Number.isNaN(a) ? a : b);
const DRAW_EPS = floatOf(0x34000001);

/** FRECPE on a single: the reciprocal estimate's 8-bit table. */
export function recipEstimate(x: number): number {
    const b = wordOf(x);
    const sign = b & 0x80000000;
    let exp = (b >>> 23) & 255;
    let frac = b & 0x7fffff;
    if (exp === 255) return frac === 0 ? floatOf(sign) : Number.NaN;
    if (exp === 0 && frac === 0) return floatOf(sign | 0x7f800000);
    if (exp === 0) {
        if ((frac & 0x400000) === 0) return floatOf(sign | 0x7f800000);
        [exp, frac] = [0, (frac << 1) & 0x7fffff];
    }
    const a = (256 + (frac >>> 15)) * 2 + 1;
    const r = Math.trunc((Math.trunc((1 << 19) / a) + 1) / 2);
    return floatOf(sign | ((253 - exp) << 23) | ((r & 255) << 15));
}

export const recipStep = (a: number, b: number): number => f(2 - a * b);

/** FRSQRTE on a single: +0 gives infinity, a negative NaN. */
export function rsqrtEstimate(x: number): number {
    const b = wordOf(x);
    const sign = b & 0x80000000;
    let exp = (b >>> 23) & 255;
    let frac = b & 0x7fffff;
    if (exp === 0 && frac === 0) return floatOf(sign | 0x7f800000);
    if (sign) return Number.NaN;
    if (exp === 255) return frac === 0 ? 0 : Number.NaN;
    if (exp === 0) {
        while ((frac & 0x400000) === 0) {
            frac <<= 1;
            exp -= 1;
        }
        frac = (frac << 1) & 0x7fffff;
    }
    let a = (exp & 1) === 0 ? 256 + (frac >>> 15) : 128 + (frac >>> 16);
    a = a < 256 ? a * 2 + 1 : (((a >> 1) << 1) + 1) << 1;
    let r = 512;
    while (a * (r + 1) * (r + 1) < 2 ** 28) r++;
    r = Math.trunc((r + 1) / 2);
    return floatOf((Math.trunc((380 - exp) / 2) << 23) | ((r & 255) << 15));
}

export const rsqrtStep = (a: number, b: number): number => f((3 - a * b) / 2);

/** The engine's 1/sqrt: the estimate and two refinement steps; the estimate itself at zero. */
export function rsqrtRefined(l2: number): number {
    const r0 = rsqrtEstimate(l2);
    const r1 = f(r0 * rsqrtStep(f(r0 * l2), r0));
    const r2 = f(r1 * rsqrtStep(f(r1 * l2), r1));
    return l2 === 0 ? r0 : r2;
}

/** The engine's 1/x: the estimate and two refinement steps; the estimate itself at zero. */
export function recipRefined(x: number): number {
    const r0 = recipEstimate(x);
    const r1 = f(r0 * recipStep(x, r0));
    const r2 = f(r1 * recipStep(x, r1));
    return x === 0 ? r0 : r2;
}

/** A module's per-particle draw in [0, 1]: one xorshift128 step from the particle's seed plus the module's constant. */
export function moduleDraw(seed: number, c: number): number {
    const s = (seed + c) >>> 0;
    const w = (Math.imul(s, 0x6ab51b9d) + 0x714acb3f) >>> 0;
    const t = (s ^ (s << 11)) >>> 0;
    const r = (t ^ (t >>> 8) ^ (w ^ (w >>> 19))) >>> 0;
    return f((r & 0x7fffff) * DRAW_EPS);
}

/** Unity's xorshift128 seeded from one word, `n` draws. */
export function seedDraws(seed: number, n: number): number[] {
    let x = seed >>> 0;
    let y = (Math.imul(x, 0x6c078965) + 1) >>> 0;
    let z = (Math.imul(y, 0x6c078965) + 1) >>> 0;
    let w = (Math.imul(z, 0x6c078965) + 1) >>> 0;
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
        const t = (x ^ (x << 11)) >>> 0;
        [x, y, z] = [y, z, w];
        w = (w ^ (w >>> 19) ^ t ^ (t >>> 8)) >>> 0;
        out.push(f((w & 0x7fffff) * DRAW_EPS));
    }
    return out;
}

/** A serialized key: time, value, in slope, out slope (weights unread). */
export type LaneKey = readonly number[];
export type LaneCurve = readonly ["const", number] | readonly ["two", number, number] | readonly ["curve", number, readonly LaneKey[]] | readonly ["twocurves", number, readonly LaneKey[], readonly LaneKey[]];

const INF = Number.POSITIVE_INFINITY;
const KEY_GAP = f(1e-4);
const KEY_FLAT = f(1e-9);
const KEY_END = f(0.99999);

const keyWords = (keys: readonly LaneKey[]): number[][] => keys.map((q) => [f(q[0]), f(q[1]), f(q[2]), f(q[3])]);

function keyCoeffs(a: readonly number[], b: readonly number[]): number[] {
    const dx = MAX(f(b[0] - a[0]), KEY_GAP);
    const dy = f(b[1] - a[1]);
    const inv = f(1 / dx);
    const m1 = f(a[3] * dx);
    const m2 = f(dx * b[2]);
    const three = f(dy + f(dy + dy));
    const c1n = f(f(f(three - m1) - m1) - m2);
    const c0n = f(f(f(m1 + m2) - dy) - dy);
    const inv2 = f(inv * inv);
    let c0 = f(inv * f(inv2 * c0n));
    let c1 = f(inv2 * c1n);
    let c2 = a[3];
    let c3 = a[1];
    if (a[3] === INF || b[2] === INF) [c0, c1, c2] = [0, 0, 0];
    else if (a[3] === -INF || b[2] === -INF) [c0, c1, c2, c3] = [0, 0, 0, b[1]];
    return [c0, c1, c2, c3];
}

/** The full curve evaluator, ends clamped. */
export function curveSlow(keys: readonly LaneKey[], time: number): number {
    const t = f(time);
    const k = keyWords(keys);
    const n = k.length;
    if (n === 0) return 0;
    if (n === 1) return k[0][1];
    if (t >= k[n - 1][0]) return k[n - 1][1];
    if (t < k[0][0]) return k[0][1];
    let i = 0;
    while (i + 2 < n && k[i + 1][0] <= t) i++;
    const c = keyCoeffs(k[i], k[i + 1]);
    const x = f(t - k[i][0]);
    return f(c[3] + f(x * f(c[2] + f(x * f(f(x * c[0]) + c[1])))));
}

export function polyValid(keys: readonly LaneKey[]): boolean {
    const k = keyWords(keys);
    const n = k.length;
    if (n > 3) return false;
    if (n >= 2) {
        const [a, b] = [k[n - 2], k[n - 1]];
        if (Math.abs(f(a[1] - b[1])) > KEY_FLAT && (a[3] === INF || b[2] === -INF || a[3] === -INF || b[2] === INF)) return false;
    }
    if (n < 2) return true;
    return Math.abs(k[0][0]) <= KEY_GAP && Math.abs(f(k[n - 1][0] + -1)) <= KEY_GAP;
}

export function polyBuild(keys: readonly LaneKey[], scalar: number): [number[], number[], number] {
    const k = keyWords(keys);
    const s = f(scalar);
    if (k.length === 0) return [[0, 0, 0, 0], [0, 0, 0, 0], 1];
    if (k.length === 1) {
        const v = f(k[0][1] * s);
        return [[0, 0, 0, v], [0, 0, 0, v], 1];
    }
    const a = keyCoeffs(k[0], k[1]);
    const [b, knee] = k.length === 2 ? [a, 1] : [keyCoeffs(k[1], k[2]), k[1][0]];
    return [a.map((c) => f(c * s)), b.map((c) => f(c * s)), knee];
}

export function polyAt([a, b, knee]: [number[], number[], number], time: number): number {
    const t = f(time);
    const u = f(t - knee);
    const lo = f(a[3] + f(t * f(a[2] + f(t * f(a[1] + f(t * a[0]))))));
    const hi = f(b[3] + f(u * f(b[2] + f(u * f(b[1] + f(u * b[0]))))));
    return Math.min(t, KEY_END) >= knee ? hi : lo;
}

/** A MinMaxCurve at the module's time `t` with the particle's draw `r`: the polynomial form where every curve allows it, else the full evaluator. */
export function laneCurve(m: LaneCurve, t: number, r: number): number {
    switch (m[0]) {
        case "const":
            return f(m[1]);
        case "two":
            return f(f(m[1]) + f(r * f(f(m[2]) - f(m[1]))));
        case "curve":
            return polyValid(m[2]) ? polyAt(polyBuild(m[2], m[1]), t) : f(curveSlow(m[2], t) * f(m[1]));
        case "twocurves": {
            const fast = polyValid(m[2]) && polyValid(m[3]);
            const hi = fast ? polyAt(polyBuild(m[2], m[1]), t) : f(curveSlow(m[2], t) * f(m[1]));
            const lo = fast ? polyAt(polyBuild(m[3], m[1]), t) : f(curveSlow(m[3], t) * f(m[1]));
            return f(lo + f(r * f(hi - lo)));
        }
    }
}

export const laneLifeTime = (pct: number): number => MAX(f(f(pct) * f(0.01)), 0);

const NOISE_PERM = [
    151, 160, 137, 91, 90, 15, 131, 13, 201, 95, 96, 53, 194, 233, 7, 225, 140, 36, 103, 30, 69, 142, 8, 99, 37, 240, 21, 10, 23, 190, 6, 148, 247, 120, 234, 75, 0, 26, 197, 62, 94, 252, 219, 203, 117, 35, 11, 32, 57, 177, 33, 88, 237, 149, 56, 87, 174, 20, 125, 136, 171, 168, 68, 175, 74, 165, 71, 134, 139, 48, 27,
    166, 77, 146, 158, 231, 83, 111, 229, 122, 60, 211, 133, 230, 220, 105, 92, 41, 55, 46, 245, 40, 244, 102, 143, 54, 65, 25, 63, 161, 1, 216, 80, 73, 209, 76, 132, 187, 208, 89, 18, 169, 200, 196, 135, 130, 116, 188, 159, 86, 164, 100, 109, 198, 173, 186, 3, 64, 52, 217, 226, 250, 124, 123, 5, 202, 38, 147, 118,
    126, 255, 82, 85, 212, 207, 206, 59, 227, 47, 16, 58, 17, 182, 189, 28, 42, 223, 183, 170, 213, 119, 248, 152, 2, 44, 154, 163, 70, 221, 153, 101, 155, 167, 43, 172, 9, 129, 22, 39, 253, 19, 98, 108, 110, 79, 113, 224, 232, 178, 185, 112, 104, 218, 246, 97, 228, 251, 34, 242, 193, 238, 210, 144, 12, 191, 179, 162,
    241, 81, 51, 145, 235, 249, 14, 239, 107, 49, 192, 214, 31, 181, 199, 106, 157, 184, 84, 204, 176, 115, 121, 50, 45, 127, 4, 150, 254, 138, 236, 205, 93, 222, 114, 67, 29, 24, 72, 243, 141, 128, 195, 78, 66, 215, 61, 156, 180,
];
const NOISE_GRAD = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 1, 1, 0, -1, 1, 0, 0, -1, 1, 0, -1, -1];
export const perm = (i: number): number => NOISE_PERM[i & 255];

/** The lattice cell and fraction as the engine floors: truncate, step down where that lies above. */
export function floorParts(q: number): [number, number] {
    const tr = Math.max(-2147483648, Math.min(2147483647, Math.trunc(q)));
    let v = f(tr);
    if (v > q) v = f(v - 1);
    return [v | 0, f(q - v)];
}

export const fade = (t: number): number => f(f(t * f(t * t)) * f(f(t * f(f(t * 6) + -15)) + 10));
export const slope = (t: number): number => f(f(t * f(t * 30)) * f(f(t * f(t + -2)) + 1));
const dot = (g: number, x: number, y: number, z: number): number => f(f(x * NOISE_GRAD[g]) + f(f(y * NOISE_GRAD[g + 1]) + f(z * NOISE_GRAD[g + 2])));

/** Unity's 3D gradient noise at frequency `fq`: its two partial derivatives, each times `fq`. */
export function noiseKernel(a: number, b: number, c: number, fq: number): [number, number] {
    const [X0, ta] = floorParts(f(fq * a));
    const [Y0, tb] = floorParts(f(fq * b));
    const [Z0, tc] = floorParts(f(fq * c));
    const [X, Y, Z] = [X0 & 255, Y0 & 255, Z0 & 255];
    const A = perm(X) + Y;
    const B = perm(X + 1) + Y;
    const [AA, AB, BA, BB] = [perm(A) + Z, perm(A + 1) + Z, perm(B) + Z, perm(B + 1) + Z];
    const g000 = (perm(AA) & 15) * 3;
    const g100 = (perm(BA) & 15) * 3;
    const g010 = (perm(AB) & 15) * 3;
    const g110 = (perm(BB) & 15) * 3;
    const g001 = (perm(AA + 1) & 15) * 3;
    const g101 = (perm(BA + 1) & 15) * 3;
    const g011 = (perm(AB + 1) & 15) * 3;
    const g111 = (perm(BB + 1) & 15) * 3;
    const [ta1, tb1, tc1] = [f(ta + -1), f(tb + -1), f(tc + -1)];
    const n000 = dot(g000, ta, tb, tc);
    const n100 = dot(g100, ta1, tb, tc);
    const n010 = dot(g010, ta, tb1, tc);
    const n110 = dot(g110, ta1, tb1, tc);
    const n001 = dot(g001, ta, tb, tc1);
    const n101 = dot(g101, ta1, tb, tc1);
    const n011 = dot(g011, ta, tb1, tc1);
    const n111 = dot(g111, ta1, tb1, tc1);
    const [u, v, w] = [fade(ta), fade(tb), fade(tc)];
    const E = f(n000 + f(f(n110 - n010) - n100));
    const Fc = f(f(n100 + f(n010 + f(f(n001 + f(f(n111 - n011) - n101)) - n110))) - n000);
    const interp = (i: number): number => {
        const [a0, a1, a2, a3, a4, a5, a6, a7] = [g000, g100, g010, g110, g001, g101, g011, g111].map((g) => NOISE_GRAD[g + i]);
        const A_ = f(a0 + f(u * f(a1 - a0)));
        const B_ = f(f(a2 - a0) + f(u * f(a0 + f(f(a3 - a2) - a1))));
        const C_ = f(f(a4 - a0) + f(u * f(a0 + f(f(a5 - a4) - a1))));
        const D_ = f(f(a0 + f(f(a6 - a4) - a2)) + f(u * f(f(a1 + f(a2 + f(f(a4 + f(f(a7 - a6) - a5)) - a3))) - a0)));
        return f(f(A_ + f(v * B_)) + f(w * f(C_ + f(v * D_))));
    };
    const Qa = f(f(f(n100 - n000) + f(v * E)) + f(w * f(f(n000 + f(f(n101 - n001) - n100)) + f(v * Fc))));
    const Qb = f(f(f(n010 - n000) + f(u * E)) + f(w * f(f(n000 + f(f(n011 - n001) - n010)) + f(u * Fc))));
    return [f(fq * f(interp(0) + f(slope(ta) * Qa))), f(fq * f(interp(1) + f(slope(tb) * Qb)))];
}

/** The octave sum: the kernel at `fq`, `scale` times that and on, weights 1, `mul`, `mul` squared, each sum divided by the summed weights. */
export function noiseOctaves(a: number, b: number, c: number, fq: number, octaves: number, scale: number, mul: number): [number, number] {
    let [da, db] = noiseKernel(a, b, c, fq);
    let [amp, tot, fk] = [1, 1, fq];
    for (let k = 1; k < octaves; k++) {
        amp = f(f(mul) * amp);
        fk = f(f(scale) * fk);
        const [ka, kb] = noiseKernel(a, b, c, fk);
        da = f(da + f(amp * ka));
        db = f(db + f(amp * kb));
        tot = f(tot + amp);
    }
    return [f(da / tot), f(db / tot)];
}

export interface LaneNoise {
    frequency: number;
    damping: boolean;
    octaves: number;
    octaveScale: number;
    octaveMultiplier: number;
    strength: LaneCurve;
    positionAmount: LaneCurve;
    scrollSpeed: LaneCurve;
}

const NOISE_FLOOR = f(1e-6);
export const NOISE_STRENGTH_DRAW = 0x3edcba94;
export const NOISE_POSITION_DRAW = 0xb77ce39a;

/** The frequency floored at 1e-6, and with damping its reciprocal by estimate and two steps. */
export function noiseDamping(frequency: number, damping: boolean): [number, number] {
    const fq = MAX(f(frequency), NOISE_FLOOR);
    return [fq, damping ? recipRefined(fq) : 1];
}

/** One particle's push into its animated velocity: the field offset (three system draws) times 100 plus its position, the three samples, their curl, times the strength, its damping and the position amount. */
export function noiseJob(pos: readonly number[], anim: readonly number[], off: readonly number[], scroll: number, n: Pick<LaneNoise, "frequency" | "damping" | "octaves" | "octaveScale" | "octaveMultiplier">, strength: number, amount: number): number[] {
    const [fq, damp] = noiseDamping(n.frequency, n.damping);
    const ds = f(damp * f(strength));
    const at = [0, 1, 2].map((i) => f(f(f(off[i]) * 100) + f(pos[i])));
    const far = f(at[0] + 100);
    const K = n.octaves <= 1 ? (a: number, b: number, c: number) => noiseKernel(a, b, c, fq) : (a: number, b: number, c: number) => noiseOctaves(a, b, c, fq, n.octaves, f(n.octaveScale), f(n.octaveMultiplier));
    const s = f(scroll);
    const s1 = K(at[2], at[1], f(s + at[0]));
    const s2 = K(far, at[2], f(s + at[1]));
    const s3 = K(at[1], far, f(s + at[2]));
    const curl = [f(s3[0] - s2[1]), f(s1[0] - s3[1]), f(s2[0] - s1[1])];
    return [0, 1, 2].map((i) => f(f(f(amount) * f(ds * curl[i])) + f(anim[i])));
}

export const noiseScroll = (scroll: number, dt: number, speed: number): number => f(f(scroll) + f(f(dt) * f(speed)));

export const noiseOffsets = (seed: number): number[] => seedDraws(seed, 3);

export function noiseParticle(n: LaneNoise, pos: readonly number[], anim: readonly number[], seed: number, pct: number, off: readonly number[], scroll: number): number[] {
    const t = laneLifeTime(pct);
    const st = laneCurve(n.strength, t, moduleDraw(seed, NOISE_STRENGTH_DRAW));
    const pa = laneCurve(n.positionAmount, t, moduleDraw(seed, NOISE_POSITION_DRAW));
    return noiseJob(pos, anim, off, scroll, n, st, pa);
}

/** The animated velocity a sub-step's pre-step leaves: zero, then Velocity over Lifetime's value, then the noise push with the scroll the step advanced. */
export function laneAnim(vmod: LaneVelocity | null, speed: number, n: LaneNoise, pos: readonly number[], seed: number, pct: number, dt: number, off: readonly number[], scroll: number): number[] {
    const at = pos.map((x) => f(x));
    const a = vmod ? velocityParticle(at, [0, 0, 0], seed, dt, speed, vmod) : [0, 0, 0];
    return noiseParticle(n, at, a, seed, f(pct), off, scroll);
}

export interface LaneLimit {
    magnitude: LaneCurve;
    dampen: number;
    drag: number;
    byArea: boolean;
    bySpeed: boolean;
    size?: LaneSize | null;
}

export interface LaneSize {
    start: LaneCurve;
    curve: LaneCurve | null;
}

export const LIMIT_DRAW = 0x13371337;
const LIMIT_UNIT = f(1e-30);
const LIMIT_STILL = f(1e-15);
const LIMIT_PI = f(Math.PI);

/** libm's powf, taken as correctly rounded: the double power rounded to single. */
export function powSingle(x: number, y: number): number {
    const [a, b] = [f(x), f(y)];
    if (b === 0 || a === 1) return 1;
    if (a === 0) return b > 0 ? 0 : INF;
    if (a < 0) return Number.NaN;
    return f(a ** b);
}

export const limitShare = (dampen: number, dt: number): number => f(1 - powSingle(f(1 - f(dampen)), f(Math.abs(f(dt)) * 30)));

const sum3 = (t: readonly number[]): number => f(f(t[0] * t[0]) + f(f(t[1] * t[1]) + f(t[2] * t[2])));

/** The velocity after the magnitude limit: rewritten on every update as the unit of velocity plus animated velocity times the new speed, less the animated velocity. */
export function limitMagnitude(v: readonly number[], a: readonly number[], lim: number, share: number): number[] {
    const t = [0, 1, 2].map((i) => f(a[i] + v[i]));
    const l2 = sum3(t);
    const len = f(Math.sqrt(l2));
    const al = Math.abs(len);
    const nl = al > lim ? f(al + f(share * f(lim - al))) : al;
    const rs = rsqrtRefined(l2);
    const k = f(nl * (len > 0 ? 1 : 0));
    const big = l2 > LIMIT_UNIT;
    return [0, 1, 2].map((i) => f(f((big ? f(t[i] * rs) : 0) * k) - a[i]));
}

/** The constant drag: the speed lowered by dt times the drag (times pi (size/2)^2 and the squared speed where flagged), floored at zero. */
export function limitDrag(v: readonly number[], a: readonly number[], drag: number, dt: number, size: number, byArea: boolean, bySpeed: boolean): number[] {
    const t = [0, 1, 2].map((i) => f(a[i] + v[i]));
    const l2 = sum3(t);
    const h = f(f(size) * 0.5);
    const area = f(h * f(h * LIMIT_PI));
    let d = f(f(drag) * (byArea ? area : 1));
    d = f((bySpeed ? l2 : 1) * d);
    d = f(f(dt) * d);
    const len = f(Math.sqrt(l2));
    const sp = MAX(f(len - d), 0);
    const ok = len > LIMIT_STILL;
    return [0, 1, 2].map((i) => f(f((ok ? f(t[i] / len) : 0) * sp) - a[i]));
}

export function limitParticle(m: LaneLimit, v: readonly number[], a: readonly number[], seed: number, pct: number, dt: number, size: number): number[] {
    let out = v.map((x) => f(x));
    if (f(m.dampen) > 0) out = limitMagnitude(out, a, laneCurve(m.magnitude, laneLifeTime(pct), moduleDraw(seed, LIMIT_DRAW)), limitShare(m.dampen, dt));
    if (f(m.drag) !== 0) out = limitDrag(out, a, m.drag, dt, size, m.byArea, m.bySpeed);
    return out;
}

export const sizeLane = (startSize: number, curve: LaneCurve, pct: number): number => f(f(startSize) * laneCurve(curve, laneLifeTime(f(pct)), 0));

export const dragSize = (lane300In: number): number => f(lane300In);

export function limitSizePreStep(pos: readonly number[], vel: readonly number[], seed: number, pct: number, dt: number, speed: number, vmod: LaneVelocity, lmod: LaneLimit, lane300In: number): [number[], number[]] {
    const a = velocityParticle(
        pos.map((x) => f(x)),
        [0, 0, 0],
        seed,
        dt,
        speed,
        vmod,
    );
    const v = limitParticle(lmod, vel, a, seed, f(pct), dt, dragSize(lane300In));
    return [a, v];
}

export interface LaneVelocity {
    lin: readonly (readonly [number, number])[];
    orbital: readonly number[];
    offset: readonly number[];
    radial: number;
}

export const VELOCITY_DRAW = 0xe0fbd834;
const INV_TURN = floatOf(0x3e22f983);
const TURN_C = [floatOf(0x421ea0cd), floatOf(0xc2992322), floatOf(0x42a33422), floatOf(0xc2255ddc), floatOf(0x40c90fda)];
const TWO23 = 8388608;
const SPEED_FLOOR = floatOf(0x3089705f);

const turnRound = (a: number): number => {
    const s = a < 0 || Object.is(a, -0) ? -TWO23 : TWO23;
    return f(f(a + s) - s);
};

function turnPoly(w: number): number {
    const w2 = f(w * w);
    const w4 = f(w2 * w2);
    return f(w * f(f(f(w4 * w4) * TURN_C[0]) + f(f(f(w2 * TURN_C[3]) + TURN_C[4]) + f(w4 * f(f(w2 * TURN_C[1]) + TURN_C[2])))));
}

/** cos(2 pi a) and sin(2 pi a) of an angle in turns, through the engine's polynomial. */
export const turnCos = (a: number): number => turnPoly(f(0.25 - Math.abs(f(a - turnRound(a)))));
export const turnSin = (a: number): number => {
    const b = f(a + -0.25);
    return turnPoly(f(0.25 - Math.abs(f(b - turnRound(b)))));
};

const unitRow = (v: readonly number[], i: number): number => f(f((i === 0 ? 1 : 0) * v[0]) + f(f((i === 1 ? 1 : 0) * v[1]) + f((i === 2 ? 1 : 0) * v[2])));

/** Velocity over Lifetime in Local space on constant curves: the linear velocity (two constants an axis, three seeded draws), the orbit turned by dt x speed x orbital, the radial push, back to a velocity by the refined reciprocal of dt. */
export function velocityParticle(pos: readonly number[], anim: readonly number[], seed: number, dt: number, speed: number, m: LaneVelocity): number[] {
    const [h0, spd] = [f(dt), f(speed)];
    const r = seedDraws((seed + VELOCITY_DRAW) >>> 0, 3);
    const lin0 = m.lin.map(([lo, hi], k) => f(f(lo) + f(r[k] * f(f(hi) - f(lo)))));
    const lin = [0, 1, 2].map((i) => unitRow(lin0, i));
    const h = f(h0 * spd);
    const [oa, ob, oc] = m.orbital.map((o) => f(f(h * f(o)) * INV_TURN));
    const [Ca, Sa, Cb, Sb, Cc, Sc] = [turnCos(oa), turnSin(oa), turnCos(ob), turnSin(ob), turnCos(oc), turnSin(oc)];
    const q = [0, 1, 2].map((i) => f(f(f(f((i === 0 ? 1 : 0) * f(pos[0])) + f(f((i === 1 ? 1 : 0) * f(pos[1])) + f(f((i === 2 ? 1 : 0) * f(pos[2])) + 0)))) - f(m.offset[i])));
    const cbc = f(Cb * Cc);
    const rx = f(f(f(cbc + f(f(Sa * Sb) * Sc)) * q[0]) + f(f(f(f(Sb * f(Sa * Cc)) - f(Cb * Sc)) * q[1]) + f(f(Ca * Sb) * q[2])));
    const ry = f(f(f(Ca * Sc) * q[0]) + f(f(f(Ca * Cc) * q[1]) - f(Sa * q[2])));
    const rz = f(f(f(f(f(Cb * Sa) * Sc) - f(Cc * Sb)) * q[0]) + f(f(f(f(Sa * cbc) + f(Sb * Sc)) * q[1]) + f(f(Ca * Cb) * q[2])));
    const rr = [rx, ry, rz];
    const l2 = sum3(rr);
    const rs = rsqrtRefined(l2);
    const big = l2 > LIMIT_UNIT;
    const k = f(h * f(m.radial));
    const d0 = [0, 1, 2].map((i) => f(f(rr[i] + f(k * (big ? f(rr[i] * rs) : 0))) - q[i]));
    const d = [0, 1, 2].map((i) => unitRow(d0, i));
    const ok = Math.abs(spd) > SPEED_FLOOR;
    const g = d.map((v) => (ok ? f(v / spd) : 0));
    const inv = h0 > NOISE_FLOOR ? recipRefined(h0) : 0;
    return [0, 1, 2].map((i) => f(f(g[i] * inv) + f(f(anim[i]) + lin[i])));
}

export interface LaneGravity {
    g: readonly number[];
    modifier: readonly [number, number];
    scalar: number;
}

export const GRAVITY_DRAW = 0xe2b7c3c3;

/** Gravity's change of velocity before the modifier: dt x g through the inverse world matrix `w` (column-major 3x3) in Local space; nothing at all when the modifier's maximum is zero. */
export function gravityDelta(g: readonly number[], dt: number, w: readonly number[], scalar: number): number[] {
    const gw = f(scalar) === 0 ? [0, 0, 0] : g.map((v) => f(v));
    const gd = gw.map((v) => f(f(dt) * v));
    return [0, 1, 2].map((i) => f(f(gd[0] * w[i]) + f(f(gd[1] * w[3 + i]) + f(gd[2] * w[6 + i]))));
}

/** The inverse of a world matrix whose 3x3 is a uniform scale `a`, as the engine inverts it (cofactor times the reciprocal of the determinant), column-major with its signed zeros; none for a scale that is not uniform. */
export function laneInverse(lossy: readonly number[]): number[] | null {
    const a = f(lossy[0]);
    if (f(lossy[1]) !== a || f(lossy[2]) !== a) return null;
    const aa = f(a * a);
    const w = f(aa * f(1 / f(aa * a)));
    return [w, -0, 0, -0, w, -0, 0, -0, w];
}

export const gravityModifier = (seed: number, [lo, hi]: readonly [number, number]): number => f(f(lo) + f(moduleDraw(seed, GRAVITY_DRAW) * f(f(hi) - f(lo))));

export const gravityApply = (v: readonly number[], d: readonly number[], mod: number): number[] => [0, 1, 2].map((i) => f(f(d[i] * mod) + f(v[i])));

export interface LaneCircle {
    radius: number;
    thickness: number;
    arc: number;
}

const CIRCLE_DEG = floatOf(0x3c8efa35);
const CIRCLE_INNER = floatOf(0x3c23d70a);

/** A circle shape's point before the shape's rows: the angle from the first draw over the arc, the radius from the second between the inner edge and the radius; the direction is the point. */
export function circleLocal(c: LaneCircle, r: readonly number[]): number[] {
    const [R, T] = [f(c.radius), f(c.thickness)];
    const span = f(f(c.arc) * CIRCLE_DEG);
    const inner = MAX(f(R - f(R * T)), CIRCLE_INNER);
    const a = f(f(span * r[0]) * INV_TURN);
    const rad = f(f(inner * r[1]) + f(R * f(1 - r[1])));
    return [f(rad * turnCos(a)), f(rad * turnSin(a)), 0];
}

const SHAPE_UNIT = f(1e-30);

const shapeUnit = (d: readonly number[]): number[] => {
    const l2 = sum3(d);
    const k = rsqrtRefined(l2);
    return l2 > SHAPE_UNIT ? d.map((v) => f(v * k)) : [0, 0, 1];
};

const callerIdentity = (u: readonly number[]): number[] => [0, 1, 2].map((i) => f(f(f(u[0]) * (i === 0 ? 1 : 0)) + f(f(f(u[1]) * (i === 1 ? 1 : 0)) + f(f(u[2]) * (i === 2 ? 1 : 0)))));

/** A shape's point and direction through its rows `m` (row-major) and position, the direction to a unit before and after, then the caller's identity product on both. */
export function shapeFinish(p: readonly number[], d: readonly number[], m: readonly number[], pos: readonly number[]): [number[], number[]] {
    const u = shapeUnit(d);
    const w = [0, 1, 2].map((i) => f(f(u[0] * m[3 * i]) + f(f(u[1] * m[3 * i + 1]) + f(u[2] * m[3 * i + 2]))));
    const at = [0, 1, 2].map((i) => f(f(p[0] * m[3 * i]) + f(f(p[1] * m[3 * i + 1]) + f(f(p[2] * m[3 * i + 2]) + f(pos[i])))));
    return [callerIdentity(at), callerIdentity(shapeUnit(w))];
}

export interface LaneMods {
    gravity?: LaneGravity | null;
    velocity?: LaneVelocity | null;
    noise?: LaneNoise | null;
    limit?: LaneLimit | null;
    circle?: LaneCircle | null;
    seed?: number | null;
}

export interface LaneBody {
    p: number[];
    v: number[];
    a: number[];
    seed: number;
    start?: number;
    size?: number;
}

export interface LaneWorld {
    scroll: number;
    off: number[];
    w: readonly number[];
}

/** One update's modules on a particle before its step, in the engine's order: the Initial module's gravity and the animated velocity cleared, Velocity over Lifetime, Noise, Limit Velocity. */
export function lanePreStep(m: LaneMods, b: LaneBody, s: LaneWorld, pct: number, dt: number, speed: number, size: number): void {
    if (m.gravity) b.v = gravityApply(b.v, gravityDelta(m.gravity.g, dt, s.w, m.gravity.scalar), gravityModifier(b.seed, m.gravity.modifier));
    b.a = [0, 0, 0];
    if (m.velocity) b.a = velocityParticle(b.p, b.a, b.seed, dt, speed, m.velocity);
    if (m.noise) b.a = noiseParticle(m.noise, b.p, b.a, b.seed, pct, s.off, s.scroll);
    if (m.limit) b.v = limitParticle(m.limit, b.v, b.a, b.seed, pct, dt, dragSize(b.size ?? size));
}

export function laneSized(m: LaneMods, b: LaneBody, pct: number): void {
    const size = m.limit?.size;
    if (size?.curve && b.start !== undefined) b.size = sizeLane(b.start, size.curve, pct);
}

/** The step: a newborn's part step moves `(v + a) x (mod x dt)`, every later one `((v + a) x mod) x dt`. */
export function laneMove(b: LaneBody, mod: number, dt: number, fresh: boolean): void {
    b.p = b.p.map((x, i) => {
        const va = f(b.a[i] + b.v[i]);
        return f(x + (fresh ? f(va * f(f(mod) * f(dt))) : f(f(va * f(mod)) * f(dt))));
    });
}
