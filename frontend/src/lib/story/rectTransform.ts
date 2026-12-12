/** Unity's RectTransform in the client's single precision: the five stored vectors, the local position and rect they give inside the parent's rect, and the setters an animation writes through. */

const fr = Math.fround;
const STEPS = 10;
const word = new Int32Array(1);
const single = new Float32Array(word.buffer);

function bitsOf(v: number): number {
    single[0] = v;
    return word[0];
}

/** One component of the client's vector compare: within ten representable steps of each other, or equal across a change of sign. */
export function near(a: number, b: number): boolean {
    const ia = bitsOf(a);
    const ib = bitsOf(b);
    if ((ia ^ ib) < 0) return fr(a) === fr(b);
    const ma = ia < 0 ? (2 ** 31 - ia) | 0 : ia;
    const mb = ib < 0 ? (2 ** 31 - ib) | 0 : ib;
    return Math.abs((ma - mb) | 0) <= STEPS;
}

export type Vec2 = [number, number];
export type Box = readonly [x: number, y: number, w: number, h: number];
export type RectProp = "anchorMin" | "anchorMax" | "anchoredPosition" | "sizeDelta" | "pivot";
export const RECT_PROPS: readonly RectProp[] = ["anchorMin", "anchorMax", "anchoredPosition", "sizeDelta", "pivot"];

export interface RectFields {
    anchorMin: Vec2;
    anchorMax: Vec2;
    anchoredPosition: Vec2;
    sizeDelta: Vec2;
    pivot: Vec2;
}

export interface RectRest extends RectFields {
    parent: number | null;
    z: number;
    rot?: readonly number[];
    scale?: readonly number[];
}

export function anchorSpan(parent: Box, f: RectFields): [Vec2, Vec2] {
    const at = (anchor: Vec2, k: 0 | 1): number => fr(parent[k] + fr(parent[2 + k] * fr(anchor[k])));
    return [
        [at(f.anchorMin, 0), at(f.anchorMin, 1)],
        [at(f.anchorMax, 0), at(f.anchorMax, 1)],
    ];
}

export function localXY(parent: Box, f: RectFields): Vec2 {
    const [lo, hi] = anchorSpan(parent, f);
    const at = (k: 0 | 1): number => fr(fr(lo[k] + fr(f.anchoredPosition[k])) + fr(fr(hi[k] - lo[k]) * fr(f.pivot[k])));
    return [at(0), at(1)];
}

export function rectOf(parent: Box, f: RectFields): [number, number, number, number] {
    const [lo, hi] = anchorSpan(parent, f);
    const w = fr(fr(f.sizeDelta[0]) + fr(hi[0] - lo[0]));
    const h = fr(fr(f.sizeDelta[1]) + fr(hi[1] - lo[1]));
    return [-fr(w * fr(f.pivot[0])), -fr(h * fr(f.pivot[1])), w, h];
}

/** The anchored position that puts a node at local `xy`. */
export function anchoredAt(parent: Box, f: RectFields, xy: readonly number[]): Vec2 {
    const [lo, hi] = anchorSpan(parent, f);
    const at = (k: 0 | 1): number => fr(fr(xy[k]) - fr(lo[k] + fr(fr(hi[k] - lo[k]) * fr(f.pivot[k]))));
    return [at(0), at(1)];
}

interface Node extends RectFields {
    parent: number | null;
    below: number[];
    local: [number, number, number];
    rect: [number, number, number, number];
    moved: boolean;
    shifted: boolean;
    rot: number[];
    scale: number[];
}

const differ = (a: readonly number[], b: readonly number[]): boolean => a.some((v, k) => !(v === b[k]));

/** One prefab's RectTransforms as the client holds them from write to write, nodes in hierarchy order inside the rect `top`. A vector write within ten steps of what is stored is left out. A stored local position marks the node (`moved`) and everything under it (`shifted`); the next write under a marked node, and the pass that ends each frame, read a marked node's anchored position back from its local position. */
export class RectTransforms {
    private readonly nodes: Node[];
    private depth = 0;

    constructor(
        rest: readonly RectRest[],
        private readonly top: Box,
    ) {
        this.top = [fr(top[0]), fr(top[1]), fr(top[2]), fr(top[3])];
        this.nodes = rest.map((r) => ({
            parent: r.parent,
            below: [],
            anchorMin: [fr(r.anchorMin[0]), fr(r.anchorMin[1])],
            anchorMax: [fr(r.anchorMax[0]), fr(r.anchorMax[1])],
            anchoredPosition: [fr(r.anchoredPosition[0]), fr(r.anchoredPosition[1])],
            sizeDelta: [fr(r.sizeDelta[0]), fr(r.sizeDelta[1])],
            pivot: [fr(r.pivot[0]), fr(r.pivot[1])],
            local: [0, 0, fr(r.z)],
            rect: [0, 0, 0, 0],
            moved: false,
            shifted: false,
            rot: (r.rot ?? [0, 0, 0, 1]).map(fr),
            scale: (r.scale ?? [1, 1, 1]).map(fr),
        }));
        for (let i = this.nodes.length - 1; i > 0; i--) {
            const up = this.nodes[i].parent;
            if (up !== null) this.nodes[up].below.unshift(i, ...this.nodes[i].below);
        }
        this.nodes.forEach((_, i) => {
            this.update(i);
        });
        for (const n of this.nodes) n.moved = n.shifted = false;
    }

    fields(i: number): RectFields {
        return this.nodes[i];
    }

    local(i: number): readonly [number, number, number] {
        return this.nodes[i].local;
    }

    rect(i: number): Box {
        return this.nodes[i].rect;
    }

    scale(i: number): readonly number[] {
        return this.nodes[i].scale;
    }

    private frame(i: number): Box {
        const up = this.nodes[i].parent;
        return up === null ? this.top : this.nodes[up].rect;
    }

    private store(i: number, pos: [number, number, number]): void {
        const n = this.nodes[i];
        n.moved = n.shifted = true;
        for (const c of n.below) this.nodes[c].shifted = true;
        n.local = pos;
    }

    private update(i: number): void {
        const n = this.nodes[i];
        const [x, y] = localXY(this.frame(i), n);
        const pos: [number, number, number] = [x, y, n.local[2]];
        if (differ(n.local, pos)) this.store(i, pos);
        const rect = rectOf(this.frame(i), n);
        if (!differ(n.rect, rect)) return;
        n.rect = rect;
        for (const c of n.below) if (this.nodes[c].parent === i) this.update(c);
    }

    private reverse(i: number): void {
        const n = this.nodes[i];
        this.put(i, "anchoredPosition", anchoredAt(this.frame(i), n, n.local));
    }

    private settle(i: number): void {
        if (this.depth > 1) return;
        let from = i;
        for (let up = this.nodes[from].parent; up !== null && this.nodes[up].shifted; up = this.nodes[from].parent) from = up;
        for (const c of [from, ...this.nodes[from].below]) {
            const n = this.nodes[c];
            if (!n.shifted) continue;
            n.shifted = n.moved = false;
            this.reverse(c);
        }
    }

    private put(i: number, prop: RectProp, v: Vec2): void {
        this.depth++;
        this.settle(i);
        const n = this.nodes[i];
        if (!(near(n[prop][0], v[0]) && near(n[prop][1], v[1]))) {
            n[prop] = [fr(v[0]), fr(v[1])];
            this.update(i);
        }
        this.depth--;
    }

    /** `m_AnchoredPosition`, `m_AnchorMin`, `m_AnchorMax`, `m_SizeDelta` or `m_Pivot`, one axis. */
    set(i: number, prop: RectProp, axis: 0 | 1, v: number): void {
        if (prop === "anchoredPosition") {
            this.depth++;
            this.settle(i);
            this.depth--;
        }
        const next: Vec2 = [...this.nodes[i][prop]];
        next[axis] = fr(v);
        this.put(i, prop, next);
    }

    /** `m_LocalPosition.z`, stored as written. */
    setZ(i: number, v: number): void {
        const n = this.nodes[i];
        if (n.local[2] === fr(v)) return;
        this.store(i, [n.local[0], n.local[1], fr(v)]);
    }

    /** A rotation or scale as the Transform stored it: a changed one shifts everything under the node. */
    turn(i: number, kind: "rot" | "scale", v: readonly number[]): void {
        const n = this.nodes[i];
        if (differ(n[kind], v)) for (const c of n.below) this.nodes[c].shifted = true;
        n[kind] = [...v];
    }

    /** The pass that ends a frame: every node whose own local position was stored since the last one is read back from it. */
    flush(): void {
        const marked = this.nodes.flatMap((n, i) => (n.moved ? [i] : []));
        for (const n of this.nodes) n.moved = n.shifted = false;
        for (const i of marked) this.reverse(i);
    }
}
