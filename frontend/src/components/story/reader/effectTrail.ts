/** Unity's `TrailRenderer` on the stage clock: a point joins when the node has moved past the minimum distance, the oldest leaves once the point after it has outlived the trail time, and the ribbon runs from the node through the points with width, colour and U read at the share of its length. */

export interface TrailBlock {
    minVertexDistance: number;
    emitting: boolean;
    width: number[][];
    colors: number[][];
    alphas: number[][];
    unit: number;
    /** The largest key of the width curve, which the builder's short-segment test measures against. */
    peak: number;
    /** Units from the camera's near plane to the effect plane: Unity pushes an orthographic camera's space back by the near distance before it faces the ribbon to the eye. */
    eye: number;
}

export interface TrailPoint {
    x: number;
    y: number;
    z: number;
    t: number;
    on: boolean;
}

export interface TrailRibbon {
    pos: Float32Array;
    uv: Float32Array;
    col: Float32Array;
    idx: Uint16Array;
}

export function trailStep(pts: TrailPoint[], at: readonly number[], now: number, life: number, minDistance: number, on: boolean): void {
    const head = pts[pts.length - 1];
    if (!head || (head.x - at[0]) ** 2 + (head.y - at[1]) ** 2 + (head.z - at[2]) ** 2 > minDistance * minDistance) pts.push({ x: at[0], y: at[1], z: at[2], t: now, on });
    while (pts.length >= 2 && pts[1].t + life < now) pts.shift();
    if (pts.length === 1 && pts[0].t + life < now) pts.shift();
}

/** The ribbon's points, the node first: the oldest is pulled toward its neighbour by how far it has outlived the trail time. */
export function trailLine(pts: readonly TrailPoint[], at: readonly number[], now: number, life: number, on: boolean): TrailPoint[] {
    if (!pts.length) return [];
    const line: TrailPoint[] = [{ x: at[0], y: at[1], z: at[2], t: now, on }];
    for (let i = pts.length - 1; i >= 0; i--) line.push(pts[i]);
    if (line.length >= 3) {
        const [old, next] = [pts[0], pts[1]];
        const k = Math.min(1, Math.max(0, (now - life - old.t) / Math.max(next.t - old.t, 1e-9)));
        line[line.length - 1] = { ...old, x: old.x + (next.x - old.x) * k, y: old.y + (next.y - old.y) * k, z: old.z + (next.z - old.z) * k };
    }
    return line;
}

export function trailTint(keys: readonly number[][], t: number, at: number): number {
    const f = Math.fround;
    const n = keys.length;
    let v = 1;
    if (n >= 2) {
        const time = (k: readonly number[]): number => Math.round(k[0] * 65535);
        const now = Math.min(Math.max(f(f(t) * 65535), time(keys[0])), time(keys[n - 1]));
        let i = 1;
        while (i < n - 1 && now > time(keys[i])) i++;
        const [a, b] = [keys[i - 1], keys[i]];
        const k = Math.min(f(f(now - time(a)) / Math.max(time(b) - time(a), f(1e-6))), 1);
        v = f(f(a[at]) + f(k * f(f(b[at]) - f(a[at]))));
    }
    return Math.trunc(f(f(Math.min(1, Math.max(0, v)) * 255) + 0.5)) / 255;
}

/** Unity's curve evaluation as the line builder calls it, in single precision: the last key at or before `t`, then a cubic in Horner form around that key's time. The ends hold their keys. A key is `[time, value, inSlope, outSlope]`. */
export function trailWidth(keys: readonly number[][], t: number): number {
    const f = Math.fround;
    const n = keys.length;
    if (n < 2) return keys[0]?.[1] ?? 0;
    const at = f(t);
    if (at >= keys[n - 1][0]) return keys[n - 1][1];
    if (at < keys[0][0]) return keys[0][1];
    let i = 0;
    while (i + 2 < n && keys[i + 1][0] <= at) i++;
    const [a, b] = [keys[i], keys[i + 1]];
    const dx = Math.max(f(b[0] - a[0]), f(1e-4));
    const dy = f(b[1] - a[1]);
    const inv = f(1 / dx);
    const [m1, m2] = [f(a[3] * dx), f(dx * b[2])];
    const c1 = f(f(f(f(dy + f(dy + dy)) - m1) - m1) - m2);
    const c0 = f(f(f(m1 + m2) - dy) - dy);
    const inv2 = f(inv * inv);
    const x = f(at - a[0]);
    return f(a[1] + f(x * f(a[3] + f(x * f(f(x * f(inv * f(inv2 * c0))) + f(inv2 * c1))))));
}

/** The reciprocal as Unity's builder takes it: the table estimate refined twice. */
export function trailRecip(d: number): number {
    const f = new Float32Array([d]);
    const w = new Uint32Array(f.buffer);
    const est = (Math.floor(524288 / ((256 + ((w[0] >>> 15) & 255)) * 2 + 1)) + 1) >> 1;
    w[0] = ((253 - ((w[0] >>> 23) & 255)) << 23) | ((est & 255) << 15);
    const step = (x: number): number => Math.fround(x * Math.fround(2 - d * x));
    return step(step(f[0]));
}

type V2 = [number, number];

function unit2(x: number, y: number): V2 {
    const l = Math.hypot(x, y);
    return l > 0 ? [x / l, y / l] : [Number.NaN, Number.NaN];
}

const SLOPE_MAX = 1e5;
const f32 = Math.fround;
const slope = (v: number) => Math.min(SLOPE_MAX, Math.max(-SLOPE_MAX, v));

/** Unity's line builder in camera space, in world units: each segment's side vector faces the eye at its far point, short segments blend theirs, an interior point sits on the miter of its two segments and an end on its own segment's side. The miter is found in single precision as Unity finds it: beside a vertical segment its slope is clamped and the rounding reaches the picture. */
export function trailSides(P: readonly number[][], full: number): { off: V2[]; dist: number[] } {
    const n = P.length;
    const floor = n > 2 ? 1e-5 : 1e-30;
    const [dist, ratio, side]: [number[], number[], V2[]] = [[], [], []];
    let keep: number[] | null = null;
    for (let k = 0; k < n; k++) {
        const j = Math.max(k, 1);
        let d = [P[j - 1][0] - P[j][0], P[j - 1][1] - P[j][1], P[j - 1][2] - P[j][2]];
        const sq = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
        const len = Math.sqrt(sq);
        dist.push(k > 0 ? len : 0);
        ratio.push(len / full);
        if (sq < floor) {
            const next = j < n - 1 ? [P[j][0] - P[j + 1][0], P[j][1] - P[j + 1][1], P[j][2] - P[j + 1][2]] : d;
            if (next[0] * next[0] + next[1] * next[1] + next[2] * next[2] < floor) d = keep ?? [1, 0, 0];
            else keep = d = next;
        } else keep = d;
        const e = P[k].map((v) => (v < 0 || Object.is(v, -0) ? -1 : 1) * Math.max(Math.abs(v), 0.01));
        side.push(unit2(d[2] * e[1] - d[1] * e[2], d[0] * e[2] - d[2] * e[0]));
        if (k > 0 && len < full) {
            const w = Math.max(ratio[k] - 0.5, 0) * 2;
            const [a, b] = [side[k - 1], side[k]];
            const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            for (const [at, v] of [
                [k - 1, a],
                [k, b],
            ] as [number, V2][]) {
                const m = [mid[0] + (v[0] - mid[0]) * w, mid[1] + (v[1] - mid[1]) * w];
                if (m[0] * m[0] + m[1] * m[1] > 1e-30) side[at] = unit2(m[0], m[1]);
            }
        }
    }
    const off: V2[] = [];
    for (let i = 0; i < n; i++) {
        if (i === 0 || i === n - 1) {
            const s = side[Math.min(i + 1, n - 1)];
            off.push([-s[0], -s[1]]);
            continue;
        }
        const lim = Math.max(Math.min(Math.max(ratio[i - 1], 0), 1) * 3, 1);
        const [a, b] = [side[i].map(f32), side[i + 1].map(f32)];
        const [m1, m2] = [slope(f32(-a[0] / a[1])), slope(f32(b[0] / -b[1]))];
        let m: V2 = [-a[0], -a[1]];
        if (!(Math.abs(f32(m1 - m2)) < 1e-5)) {
            const [c1, c2] = [f32(-a[1] - f32(m1 * -a[0])), f32(-b[1] - f32(-b[0] * m2))];
            const x = f32(f32(c2 - c1) / f32(m1 - m2));
            const y = f32(c1 + f32(m1 * x));
            const fade = Math.min(1, ((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2) * 50, ((a[0] + b[0]) ** 2 + (a[1] + b[1]) ** 2) * 50);
            m = [f32(a[0] + x) * fade - a[0], f32(a[1] + y) * fade - a[1]];
        }
        const l = Math.hypot(m[0], m[1]);
        off.push(l > lim ? [(m[0] / l) * lim, (m[1] / l) * lim] : m);
    }
    return { off, dist };
}

function trailSpan(a: readonly number[], b: readonly number[]): number {
    const [x, y, z] = [f32(a[0] - b[0]), f32(a[1] - b[1]), f32(a[2] - b[2])];
    return f32(Math.sqrt(f32(f32(f32(x * x) + f32(y * y)) + f32(z * z))));
}

/** Two vertices a point, V = 1 on the left of the travel and V = 0 on the right, in stage px with y down; null when the line has no length. */
export function trailRibbon(line: readonly TrailPoint[], block: TrailBlock, widthMultiplier: number): TrailRibbon | null {
    const n = line.length;
    if (n < 2) return null;
    const u = block.unit;
    const P = line.map((p) => [f32(p.x / u), f32(p.y / u), f32(-(block.eye + p.z / u))]);
    const { off } = trailSides(P, 2 * block.peak * widthMultiplier);
    const dist = P.map((q, k) => (k ? trailSpan(P[k - 1], q) : 0));
    const total = dist.reduce((a, b) => f32(a + b), 0);
    if (!(total > 0)) return null;
    const per = trailRecip(Math.max(total, f32(1e-6)));
    const out: TrailRibbon = { pos: new Float32Array(n * 4), uv: new Float32Array(n * 4), col: new Float32Array(n * 8), idx: new Uint16Array((n - 1) * 6) };
    let along = 0;
    for (let i = 0; i < n; i++) {
        along = f32(along + dist[i]);
        const run = f32(per * along);
        const t = Math.min(1, Math.max(0, run));
        const half = (trailWidth(block.width, t) * widthMultiplier * (line[i].on ? 1 : 0)) / 2;
        const [ox, oy] = [off[i][0] * half, off[i][1] * half];
        out.pos.set([(P[i][0] + ox) * u, -(P[i][1] + oy) * u, (P[i][0] - ox) * u, -(P[i][1] - oy) * u], i * 4);
        out.uv.set([run, 1, run, 0], i * 4);
        const rgba = [trailTint(block.colors, t, 1), trailTint(block.colors, t, 2), trailTint(block.colors, t, 3), trailTint(block.alphas, t, 1)];
        out.col.set([...rgba, ...rgba], i * 8);
        if (i < n - 1) out.idx.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2], i * 6);
    }
    return out;
}
