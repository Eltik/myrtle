/** DOTween's `Shake` (camera: vector strength; slot: float strength with fade-out) and `DOLocalJump` as pure functions;
 * the seed is the command's line instead of `UnityEngine.Random`, so a replay shakes the same way. */

export type Rng = () => number;

export function rngOf(seed: number): Rng {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

interface ShakeOptions {
    seconds: number;
    strength: [number, number];
    vibrato: number;
    randomness: number;
    fadeOut: boolean;
    vector: boolean;
    seed: number;
}

export interface ShakePath {
    legs: number[];
    points: Array<[number, number]>;
}

/** `(int)(vibrato * duration)` computed in single precision, as the client does: 30 x 0.3 is 9 there, not 9.000000000000002 or 8. */
export function shakeLegCount(vibrato: number, seconds: number): number {
    return Math.max(2, Math.trunc(Math.fround(Math.fround(vibrato) * Math.fround(seconds))));
}

export function shakePath(o: ShakeOptions): ShakePath {
    const rand = rngOf(o.seed);
    const range = (lo: number, hi: number) => lo + rand() * (hi - lo);
    const n = shakeLegCount(o.vibrato, o.seconds);
    let strength: [number, number] = [o.strength[0], o.strength[1]];
    let mag = o.vector ? Math.hypot(strength[0], strength[1]) : Math.abs(strength[0]);
    const decay = mag / n;
    const raw: number[] = [];
    for (let i = 0; i < n; i++) raw.push(o.fadeOut ? (o.seconds * (i + 1)) / n : o.seconds / n);
    const sum = raw.reduce((a, b) => a + b, 0);
    const legs = raw.map((l) => (sum > 0 ? (l * o.seconds) / sum : 0));
    const deg = Math.PI / 180;
    const points: Array<[number, number]> = [];
    let ang = range(0, 360);
    for (let i = 0; i < n; i++) {
        if (i === n - 1) {
            points.push([0, 0]);
            break;
        }
        if (i > 0) ang = ang - 180 + range(-o.randomness, o.randomness);
        if (o.vector) {
            const turn = range(-o.randomness, o.randomness) * deg;
            const fx = mag * Math.cos(ang * deg);
            const fy = mag * Math.sin(ang * deg);
            const v = [fx * Math.cos(turn), fy, -fx * Math.sin(turn)];
            const clamp = (c: number, max: number) => {
                const len = Math.hypot(v[0], v[1], v[2]);
                return len > Math.abs(max) && len > 0 ? (c / len) * Math.abs(max) : c;
            };
            const cx = clamp(v[0], strength[0]);
            const cy = clamp(v[1], strength[1]);
            const len = Math.hypot(cx, cy, clamp(v[2], 0));
            points.push(len > 1e-5 ? [(cx / len) * mag, (cy / len) * mag] : [0, 0]);
        } else {
            points.push([mag * Math.cos(ang * deg), mag * Math.sin(ang * deg)]);
        }
        if (o.fadeOut) mag -= decay;
        if (o.vector) {
            const len = Math.hypot(strength[0], strength[1]);
            if (len > Math.abs(mag) && len > 0) strength = [(strength[0] / len) * mag, (strength[1] / len) * mag];
        }
    }
    return { legs, points };
}

export function shakeAt(path: ShakePath, t: number, origin: [number, number] = [0, 0]): [number, number] {
    let from = origin;
    let start = 0;
    for (let i = 0; i < path.legs.length; i++) {
        const leg = path.legs[i];
        const to = path.points[i];
        if (t < start + leg) {
            const k = leg > 0 ? (t - start) / leg : 1;
            return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
        }
        start += leg;
        from = to;
    }
    return path.points[path.points.length - 1] ?? origin;
}

const outQuad = (t: number) => t * (2 - t);
const outCubic = (t: number) => 1 - (1 - t) ** 3;

/** `times` OutQuad hops of `power` px, the whole sequence eased OutCubic (`CharJump` ease 9); under one hop is one. */
export function jumpHeight(t: number, power: number, times: number): number {
    const hops = Math.max(1, Math.trunc(times));
    const p = outCubic(Math.min(1, Math.max(0, t))) * hops * 2;
    const half = Math.min(hops * 2 - 1, Math.floor(p));
    const s = Math.min(1, p - half);
    return power * outQuad(half % 2 === 1 ? 1 - s : s);
}
