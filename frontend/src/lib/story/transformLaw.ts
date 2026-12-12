/** Unity's transform chain in single precision, each product in the order the client's engine takes it. A chain runs from a transform to the prefab root, whose rotation is `root` when the client's `_GenEffect` has overwritten it. */

const f = Math.fround;

export type Quat = [number, number, number, number];
export type Triple = [number, number, number];
export type Rows34 = [number, number, number, number, number, number, number, number, number, number, number, number];

export interface LocalTrs {
    pos: readonly number[];
    rot: readonly number[];
    scale: readonly number[];
}

const DEG_RAD = f(0.01745329238474369);
const UNIT_MIN = f(1e-30);

export function flipTurn(rox: number, roy: number, roz: number, flip: number): Triple {
    const t: Triple = [f(rox), f(roy), f(roz)];
    if (flip === 1) t[1] = f(t[1] + 180);
    else if (flip === 2) t[0] = f(t[0] + 180);
    return t;
}

export function unitQuat(q: readonly number[]): Quat {
    const [x, y, z, w] = [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
    const d = f(f(f(x * x) + f(y * y)) + f(f(z * z) + f(w * w)));
    if (!(d > UNIT_MIN)) return [0, 0, 0, 1];
    const r = f(Math.sqrt(d));
    return [f(x / r), f(y / r), f(z / r), f(w / r)];
}

const halfTurn = (deg: number): [number, number] => {
    const h = f(f(f(deg) * DEG_RAD) * 0.5);
    return [f(Math.sin(h)), f(Math.cos(h))];
};

/** `Quaternion.Euler` as `_GenEffect` calls it (y, then x, then z, every product with its zero terms, which decide a zero's sign), then the store. The sine and cosine are the C library's, taken as correctly rounded. */
export function scriptTurn(deg: readonly number[]): Quat {
    const [[sx, cx], [sy, cy], [sz, cz]] = [halfTurn(deg[0]), halfTurn(deg[1]), halfTurn(deg[2])];
    const ax = f(f(sy * 0) + f(f(cx * 0) + f(sx * cy)));
    const ay = f(f(sx * 0) + f(f(cx * sy) + f(cy * 0)));
    const az = f(f(f(f(cx * 0) + f(cy * 0)) + 0) - f(sx * sy));
    const aw = f(f(f(cx * cy) - f(sx * 0)) - f(sy * 0));
    return unitQuat([f(f(f(sz * ay) + f(f(cz * ax) + f(aw * 0))) - f(az * 0)), f(f(f(az * 0) + f(f(cz * ay) + f(aw * 0))) - f(sz * ax)), f(f(f(ax * 0) + f(f(sz * aw) + f(cz * az))) - f(ay * 0)), f(f(f(f(cz * aw) - f(ax * 0)) - f(ay * 0)) - f(sz * az))]);
}

const negative = (v: number): boolean => v < 0 || Object.is(f(v), -0);

function parentTurn(p: readonly number[], c: Quat, scale: readonly number[]): Quat {
    const [px, py, pz, pw] = [f(p[0]), f(p[1]), f(p[2]), f(p[3])];
    const [nx, ny, nz] = [negative(scale[0]), negative(scale[1]), negative(scale[2])];
    const cx = ny !== nz ? -c[0] : c[0];
    const cy = nx !== nz ? -c[1] : c[1];
    const cz = nx !== ny ? -c[2] : c[2];
    const cw = c[3];
    return [-f(f(f(f(pz * cy) - f(py * cz)) - f(pw * cx)) - f(px * cw)), -f(f(f(f(px * cz) - f(pz * cx)) - f(pw * cy)) - f(py * cw)), -f(f(f(f(py * cx) - f(pw * cz)) - f(pz * cw)) - f(px * cy)), f(f(f(f(pw * cw) - f(px * cx)) - f(pz * cz)) - f(py * cy))];
}

/** A particle system's world rotation before its division by its length: its own, then each ancestor's times it (the child's mirrored by the signs of the parent's scale), nearest first. */
export function chainQuat(chain: readonly Pick<LocalTrs, "rot" | "scale">[], root?: readonly number[] | null): Quat {
    const last = chain.length - 1;
    const rot = (i: number) => (i === last && root ? root : chain[i].rot);
    const own = rot(0);
    let q: Quat = [f(own[0]), f(own[1]), f(own[2]), f(own[3])];
    for (let i = 1; i <= last; i++) q = parentTurn(rot(i), q, chain[i].scale);
    return q;
}

export const chainTurn = (chain: readonly Pick<LocalTrs, "rot" | "scale">[], root?: readonly number[] | null): Quat => unitQuat(chainQuat(chain, root));

export function quatRows(q: readonly number[]): number[] {
    const [x, y, z, w] = [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
    const [x2, y2, z2] = [f(2 * x), f(2 * y), f(2 * z)];
    const diag = (a: number, a2: number, b: number, b2: number) => f(f(f(a * -a2) + f(b * -b2)) + 1);
    const off = (a: number, a2: number, b: number, b2: number) => f(f(a * a2) + f(b * b2)) + 0; // the engine adds the identity's zero: never a negative zero
    return [diag(y, y2, z, z2), off(w, -z2, y, x2), off(z, x2, w, y2), off(x, y2, w, z2), diag(z, z2, x, x2), off(w, -x2, z, y2), off(w, -y2, x, z2), off(y, z2, w, x2), diag(x, x2, y, y2)];
}

function localRows(t: LocalTrs, rot: readonly number[]): Rows34 {
    const r = quatRows(rot);
    const [sx, sy, sz] = [f(t.scale[0]), f(t.scale[1]), f(t.scale[2])];
    return [f(r[0] * sx), f(r[1] * sy), f(r[2] * sz), f(t.pos[0]), f(r[3] * sx), f(r[4] * sy), f(r[5] * sz), f(t.pos[1]), f(r[6] * sx), f(r[7] * sy), f(r[8] * sz), f(t.pos[2])];
}

/** `Transform.localToWorldMatrix`, row-major 3x4: the transform's own matrix, then each ancestor's times it, nearest first. */
export function chainRows(chain: readonly LocalTrs[], root?: readonly number[] | null): Rows34 {
    const last = chain.length - 1;
    const rot = (i: number) => (i === last && root ? root : chain[i].rot);
    let m = localRows(chain[0], rot(0));
    for (let i = 1; i <= last; i++) {
        const p = localRows(chain[i], rot(i));
        const o = new Array<number>(12) as Rows34;
        for (let r = 0; r < 3; r++) {
            const [a, b, c] = [p[r * 4], p[r * 4 + 1], p[r * 4 + 2]];
            for (let j = 0; j < 4; j++) {
                const v = f(f(a * m[j]) + f(f(b * m[4 + j]) + f(c * m[8 + j])));
                o[r * 4 + j] = j === 3 ? f(p[r * 4 + 3] + v) : v;
            }
        }
        m = o;
    }
    return m;
}

export const STORY_CANVAS: LocalTrs = { pos: [0, 0, 90], rot: [0, 0, 0, 1], scale: [0.01, 0.01, 0.01] };

/** What the particle system's transform routine writes, as single words: the local-to-world columns and the world place, their inverse's columns and place, the scale triple. Columns are column-major, column j at 3j to 3j + 2. */
export interface EngineWords {
    l2w: number[];
    pos: number[];
    w2l: number[];
    wpos: number[];
    scale: number[];
}

/** `u + (R - 1) u` with the routine's own terms of a rotation: row i is `(u_i + a_i0 u_x) + (a_i1 u_y + a_i2 u_z)`. */
function turnPoint(q: readonly number[], u: readonly number[]): number[] {
    const [x, y, z, w] = [f(q[0]), f(q[1]), f(q[2]), f(q[3])];
    const [x2, y2, z2] = [f(2 * x), f(2 * y), f(2 * z)];
    const d = (a: number, b: number, c: number, e: number): number => f(f(a * b) - f(c * e));
    const a = [
        [d(y, -y2, z, z2), d(w, -z2, y, -x2), d(z, x2, w, -y2)],
        [d(x, y2, w, -z2), d(z, -z2, x, x2), d(w, -x2, z, -y2)],
        [d(w, -y2, x, -z2), d(y, z2, w, -x2), d(x, -x2, y, y2)],
    ];
    return [0, 1, 2].map((i) => f(f(u[i] + f(a[i][0] * u[0])) + f(f(a[i][1] * u[1]) + f(a[i][2] * u[2]))));
}

/** The inverse of `[cols | t]` as the engine takes it: cross products of the columns over a determinant summed third term last, every term times its reciprocal, the place last; all zero when the determinant's square, widened, is under 1e-25. */
export function engineInverse(cols: readonly number[], t: readonly number[]): [number[], number[]] {
    const [a, b, d] = [cols.slice(0, 3).map(f), cols.slice(3, 6).map(f), cols.slice(6, 9).map(f)];
    const e0 = f(f(f(a[0] * b[1]) * d[2]) - f(f(a[0] * b[2]) * d[1]));
    const e1 = f(f(f(a[1] * b[2]) * d[0]) - f(f(a[1] * b[0]) * d[2]));
    const e2 = f(f(f(a[2] * b[0]) * d[1]) - f(f(a[2] * b[1]) * d[0]));
    const det = f(e2 + f(e0 + e1));
    if (f(det * det) < 1e-25)
        return [
            [0, 0, 0, 0, 0, 0, 0, 0, 0],
            [0, 0, 0],
        ];
    const r = f(1 / det);
    const x = (p: number[], i: number, j: number, q: number[]): number => f(f(p[i] * q[j]) - f(p[j] * q[i]));
    const rows = [
        [f(x(b, 1, 2, d) * r), f(x(b, 0, 2, d) * -r), f(x(b, 0, 1, d) * r)],
        [-f(x(a, 1, 2, d) * r), -f(x(a, 0, 2, d) * -r), -f(x(a, 0, 1, d) * r)],
        [f(x(a, 1, 2, b) * r), f(x(a, 0, 2, b) * -r), f(x(a, 0, 1, b) * r)],
    ];
    const inv = [0, 1, 2].flatMap((j) => [rows[0][j], rows[1][j], rows[2][j]]);
    const tt = [0, 1, 2].map((i) => -f(f(inv[6 + i] * f(t[2])) + f(f(inv[i] * f(t[0])) + f(inv[3 + i] * f(t[1])))));
    return [inv, tt];
}

/** The particle system transform routine on a chain (own first, the prefab root last, its rotation `root` when given) under the story canvas, by scaling mode: Hierarchy (0) the world matrix and its lossy scale, Local (1) the world place and rotation with the system's own scale. */
export function engineWords(chain: readonly LocalTrs[], root: readonly number[] | null | undefined, scaling: number): EngineWords {
    const last = chain.length - 1;
    const nodes: LocalTrs[] = [...chain.map((t, i) => (i === last && root ? { ...t, rot: root } : t)), STORY_CANVAS];
    const q = chainQuat(nodes);
    let l2w: number[];
    let pos: number[];
    let scale: number[];
    if (scaling === 1) {
        const r = quatRows(q);
        const own = nodes[0].scale.map(f);
        l2w = [0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => f(own[j] * r[3 * i + j])));
        let u = nodes[0].pos.map(f);
        for (let k = 1; k < nodes.length; k++) {
            const s = nodes[k].scale.map(f);
            const turned = turnPoint(
                nodes[k].rot,
                [0, 1, 2].map((i) => f(u[i] * s[i])),
            );
            u = [0, 1, 2].map((i) => f(f(nodes[k].pos[i]) + turned[i]));
        }
        pos = u;
        scale = own;
    } else {
        const m = chainRows(nodes);
        l2w = [0, 1, 2].flatMap((j) => [m[j], m[4 + j], m[8 + j]]);
        pos = [m[3], m[7], m[11]];
        const r = quatRows([-q[0], -q[1], -q[2], q[3]]);
        scale = [0, 1, 2].map((j) => f(f(r[3 * j] * l2w[3 * j]) + f(f(r[3 * j + 1] * l2w[3 * j + 1]) + f(r[3 * j + 2] * l2w[3 * j + 2]))));
    }
    const [w2l, wpos] = engineInverse(l2w, pos);
    return { l2w, pos, w2l, wpos, scale };
}
