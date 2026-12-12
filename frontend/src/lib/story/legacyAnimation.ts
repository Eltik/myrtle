/** Unity's legacy `Animation` in the client's single precision: the clamped curve read with its cache, the wrap of a sampled time, an AnimationState's clock, and the values a sample writes. */

const fr = Math.fround;
const TINY = fr(1e-4);
const ROTATION_FLOOR = fr(1e-5);
const SETTER_FLOOR = fr(1e-30);
const ON = fr(0.001);

/** A tangent: a number, null for +infinity (a stepped key), "-inf" for -infinity. */
export type Slope = number | null | "-inf";
/** `weighted`, `inWeight` and `outWeight` come on every key of a curve that has a weighted one: the mode's bit 0 weights the in side, bit 1 the out side. */
export type CurveKey = readonly [time: number, value: number, inSlope: Slope, outSlope: Slope, weighted?: number, inWeight?: number, outWeight?: number];

export interface CurveCache {
    index: number;
}

export const freshCache = (): CurveCache => ({ index: -1 });

const slope = (s: Slope): number => (s === null ? Infinity : s === "-inf" ? -Infinity : fr(s));

function segment(keys: readonly CurveKey[], hint: number, t: number): [number, number] {
    const n = keys.length;
    if (hint !== -1 && fr(keys[hint][0]) === t) return [hint, Math.min(n - 1, hint + 1)];
    let lo = 0;
    for (let count = n; count > 0; ) {
        const half = count >> 1;
        if (fr(keys[lo + half][0]) > t) count = half;
        else {
            lo += half + 1;
            count -= half + 1;
        }
    }
    return [lo - 1, Math.min(n - 1, lo)];
}

function cubic(a: CurveKey, b: CurveKey): [number, number, number, number] {
    const out = slope(a[3]);
    const inn = slope(b[2]);
    if (out === Infinity || inn === Infinity) return [0, 0, 0, fr(a[1])];
    if (out === -Infinity || inn === -Infinity) return [0, 0, 0, fr(b[1])];
    const dx = Math.max(fr(fr(b[0]) - fr(a[0])), TINY);
    const dy = fr(fr(b[1]) - fr(a[1]));
    const inv = fr(1 / dx);
    const m1 = fr(out * dx);
    const m2 = fr(dx * inn);
    const c1 = fr(fr(fr(fr(3 * dy) - m1) - m1) - m2);
    const c0 = fr(fr(fr(m1 + m2) - dy) - dy);
    const inv2 = fr(inv * inv);
    return [fr(inv * fr(inv2 * c0)), fr(inv2 * c1), out, fr(a[1])];
}

const THIRD = fr(1 / 3);
const TURN = fr((2 * Math.PI) / 3);
const FLAT = fr(0.001);

function root3(v: number): number {
    return Math.exp(fr(Math.log(v)) / 3);
}

const signedRoot3 = (v: number): number => (v < 0 ? fr(-root3(fr(-v))) : fr(root3(v)));
const inside = (u: number): boolean => !(u < 0) && u <= 1;

/** The Bezier parameter of a weighted segment at normalised time `t`: the cubic `3 t' (1 - t')^2 w1 + 3 t'^2 (1 - t') w2c + t'^3 = t` solved in closed form, where `w1` is the out weight and `w2c` one minus the in weight. A root outside [0, 1] gives the nearer end. Its cube roots are `exp(log(v) / 3)`, the logarithm in single precision and the rest in double. */
export function bezierParameter(time: number, outWeight: number, inWeightRest: number): number {
    const t = fr(time);
    const a = fr(fr(outWeight) * 3);
    const b3 = fr(fr(inWeightRest) * 3);
    const A = fr(fr(a - b3) + 1);
    const B = fr(b3 + fr(fr(outWeight) * -6));
    const D = -t;
    const edge = t < 0.5 ? 0 : 1;
    if (Math.abs(A) > FLAT) {
        const a3 = fr(A * 3);
        const p = fr(-B / a3);
        const p2 = fr(p * p);
        const q = fr(fr(a / a3) - p2);
        const r = fr(fr(p * p2) + fr(fr(fr(a * B) - fr(a3 * D)) / fr(A * fr(A * 6))));
        const r2 = fr(r * r);
        const disc = fr(r2 + fr(q * fr(q * q)));
        if (!(disc < 0)) {
            const root = fr(Math.sqrt(disc));
            const u = fr(p + fr(signedRoot3(fr(r + root)) + signedRoot3(fr(r - root))));
            return u <= 1 && u >= 0 ? u : edge;
        }
        const theta = fr(Math.atan2(fr(Math.sqrt(-disc)), r));
        const m = fr(root3(fr(Math.sqrt(fr(r2 - disc)))));
        const reach = fr(m + m);
        const third = fr(theta / 3);
        for (const angle of [third, fr(third + TURN), fr(third - TURN)]) {
            const u = fr(p + fr(reach * fr(Math.cos(angle))));
            if (inside(u)) return u;
        }
        return edge;
    }
    if (Math.abs(B) > FLAT) {
        const root = fr(Math.sqrt(fr(fr(a * a) + fr(fr(B * -4) * D))));
        const span = fr(B + B);
        const low = fr(fr(-a - root) / span);
        if (inside(low)) return low;
        const high = fr(fr(root - a) / span);
        return inside(high) ? high : edge;
    }
    return Math.abs(a) > FLAT ? fr(t / a) : 0;
}

const weightedSegment = (a: CurveKey, b: CurveKey): boolean => ((a[4] ?? 0) & 2) !== 0 || ((b[4] ?? 0) & 1) !== 0;

function bezier(a: CurveKey, b: CurveKey, t: number): number {
    const out = slope(a[3]);
    const inn = slope(b[2]);
    if (out === Infinity || inn === Infinity) return fr(a[1]);
    if (out === -Infinity || inn === -Infinity) return fr(b[1]);
    const dx = fr(fr(b[0]) - fr(a[0]));
    if (dx === 0) return fr(a[1]);
    const w1 = (a[4] ?? 0) & 2 ? fr(a[6] ?? THIRD) : THIRD;
    const w2 = (b[4] ?? 0) & 1 ? fr(b[5] ?? THIRD) : THIRD;
    const u = bezierParameter(fr(fr(t - fr(a[0])) / dx), w1, fr(1 - w2));
    const u2 = fr(u * u);
    const rest = fr(1 - u);
    const rest2 = fr(rest * rest);
    const p1 = fr(fr(a[1]) + fr(fr(dx * out) * w1));
    const p2 = fr(fr(b[1]) - fr(fr(dx * inn) * w2));
    const near = fr(fr(fr(a[1]) * fr(rest * rest2)) + fr(p1 * fr(fr(u * 3) * rest2)));
    return fr(fr(fr(b[1]) * fr(u * u2)) + fr(fr(p2 * fr(rest * fr(u2 * 3))) + near));
}

/** `AnimationCurve.EvaluateClamp`. `cache` is the key the curve's last read started from: a read on that key's own time stays on its segment, which with two keys at one time is not the segment a fresh read finds. */
export function readCurve(keys: readonly CurveKey[], cache: CurveCache, time: number): number {
    const t = fr(time);
    const n = keys.length;
    if (n === 0) return 0;
    if (n === 1) return fr(keys[0][1]);
    let from: number;
    let c: number[];
    if (fr(keys[n - 1][0]) < t) {
        cache.index = n - 1;
        from = fr(keys[n - 1][0]);
        c = [0, 0, 0, fr(keys[n - 1][1])];
    } else if (fr(keys[0][0]) > t) {
        cache.index = 0;
        from = fr(t - 1000);
        c = [0, 0, 0, fr(keys[0][1])];
    } else {
        const [l, r] = segment(keys, cache.index, t);
        cache.index = l;
        if (weightedSegment(keys[l], keys[r])) return bezier(keys[l], keys[r], t);
        from = fr(keys[l][0]);
        c = cubic(keys[l], keys[r]);
    }
    const x = fr(t - from);
    return fr(c[3] + fr(x * fr(c[2] + fr(x * fr(fr(x * c[0]) + c[1])))));
}

/** A quaternion curve steps as a whole: where any axis of a key's tangent is infinite the client holds all four, +infinity before -infinity. `axes` are the four axes' keys, key for key. */
export function jointSlopes(axes: readonly (readonly CurveKey[])[]): CurveKey[][] {
    const joint = (i: number, side: 2 | 3, own: Slope): Slope => {
        const all = axes.map((keys) => slope(keys[i][side]));
        return all.includes(Infinity) ? null : all.includes(-Infinity) ? "-inf" : own;
    };
    return axes.map((keys) => keys.map((k, i): CurveKey => [k[0], k[1], joint(i, 2, k[2]), joint(i, 3, k[3]), ...k.slice(4)] as unknown as CurveKey));
}

function pingPong(t: number, s: number, e: number): number {
    const range = fr(e - s);
    const two = fr(range + range);
    const a = fr(t - s);
    const b = fr(fr(a - fr(two * Math.floor(fr(a / two)))) - range);
    return fr(s + fr(range - Math.abs(b)));
}

/** `WrapMode`: Default 0, Once 1, Loop 2, PingPong 4, ClampForever 8. The time `SampleAnimation` reads for `time` on a clip spanning `[start, stop]`. */
export function wrapTime(mode: number, time: number, start: number, stop: number): number {
    const t = fr(time);
    const s = fr(start);
    const e = fr(stop);
    const clamps = mode === 1 || mode === 8;
    if (e <= t) {
        if (clamps) return e;
    } else if (s > t) {
        if (clamps) return s;
    } else return t;
    if (mode === 4) return pingPong(t, s, e);
    if (mode !== 2) return t;
    const range = fr(e - s);
    const a = fr(t - s);
    return fr(s + fr(a - fr(range * Math.floor(fr(a / range)))));
}

/** A sampled value as written. `blend`: by a playing state, whose blend adds it to zero at the state's weight, which is 1 for a component's only state; without it, by `SampleAnimation`, as read. */
export function blended(v: number, blend: boolean): number {
    return blend ? fr(0 + fr(v)) : fr(v);
}

/** A sampled rotation as the Transform stores it: divided by its length (the identity when that is under 1e-5), then once more by the setter. */
export function storedRotation(q: readonly number[], blend: boolean): [number, number, number, number] {
    let [x, y, z, w] = q.map((c) => blended(c, blend));
    const length = fr(Math.sqrt(fr(fr(fr(fr(x * x) + fr(y * y)) + fr(z * z)) + fr(w * w))));
    if (length < ROTATION_FLOOR) [x, y, z, w] = [0, 0, 0, 1];
    else [x, y, z, w] = [fr(x / length), fr(y / length), fr(z / length), fr(w / length)];
    const dot = fr(fr(fr(x * x) + fr(y * y)) + fr(fr(z * z) + fr(w * w)));
    if (!(dot > SETTER_FLOOR)) return [0, 0, 0, 1];
    const root = fr(Math.sqrt(dot));
    return [fr(x / root), fr(y / root), fr(z / root), fr(w / root)];
}

export function isOn(v: number): boolean {
    return v > ON || v < -ON;
}

/** One AnimationState at speed 1 with no cross-fade, the only state of its component. `frame` is one frame at a global time and gives the clip time it samples, or null when it samples nothing. `end`: the time of the end event the client's wrapper puts on the clip, which fires in wrap mode 0; its script stops the state and samples the clip at its length, and `ended` is set on that frame. */
export class LegacyState {
    readonly start: number;
    readonly stop: number;
    weight = 0;
    time = 0;
    wrapped: number;
    enabled = false;
    ended = false;
    private last = 0;

    constructor(
        start: number,
        stop: number,
        readonly mode: number,
        private readonly end: number | null = null,
    ) {
        this.start = fr(start);
        this.stop = fr(stop);
        this.wrapped = wrapTime(mode, 0, this.start, this.stop);
    }

    halt(): void {
        this.enabled = false;
        this.time = 0;
        this.wrapped = wrapTime(this.mode, 0, this.start, this.stop);
    }

    play(now: number): void {
        this.halt();
        this.last = now;
        this.enabled = true;
        this.weight = 1;
    }

    frame(now: number): number | null {
        this.ended = false;
        if (!this.enabled) return null;
        const step = fr(now - this.last);
        this.last = now;
        if (step !== 0) {
            const old = this.wrapped;
            const [s, e] = [this.start, this.stop];
            this.time += step;
            const t = this.time;
            let w = fr(step + old);
            if (this.mode === 1 || this.mode === 8) w = t < s ? s : t > e ? e : fr(t);
            else if (this.mode === 2 && (w >= e || w < s)) w = fr(t - s - (e - s) * Math.floor((t - s) / (e - s)) + s);
            else if (this.mode === 4) w = pingPong(fr(t), s, e);
            if (this.mode === 0 && this.end !== null && fr(this.end) <= w) {
                this.halt();
                this.ended = true;
            }
            if (this.wrapped === old) this.wrapped = w;
        }
        if (!this.enabled || this.mode > 1 || !(fr(this.time - this.stop) > 0)) return this.enabled ? this.wrapped : null;
        const at = this.wrapped;
        this.weight = 0;
        this.halt();
        return at;
    }
}
