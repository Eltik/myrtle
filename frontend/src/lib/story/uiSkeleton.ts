/** spine-unity 3.8 `SkeletonGraphic` maths the story reader reproduces: atlas regions, mesh UVs, vertex colours, clipping and placement. */
import { REFERENCE_PPU } from "./uiPrefab";

export interface AtlasRegion {
    name: string;
    u: number;
    v: number;
    u2: number;
    v2: number;
    rotate: boolean;
    degrees: number;
    width: number;
    height: number;
    originalWidth: number;
    originalHeight: number;
    offsetX: number;
    offsetY: number;
}

export interface Atlas {
    page: string;
    size: [number, number];
    regions: Map<string, AtlasRegion>;
}

/** A one-page spine 3.8 atlas (`Atlas.Load`); null when it has another page count or a region turned by other than a quarter turn. `rotate` is a 90 degree turn only, the one whose UV span swaps. */
export function parseAtlas(text: string): Atlas | null {
    const lines = text.split(/\r?\n/);
    let page: { name: string; size: [number, number] } | null = null;
    let pages = 0;
    const regions = new Map<string, AtlasRegion>();
    let cur: Partial<AtlasRegion> & { name: string; x?: number; y?: number; w?: number; h?: number; orig?: [number, number]; off?: [number, number] } = { name: "" };
    const flush = () => {
        if (!cur.name || !page || cur.x === undefined || cur.y === undefined || cur.w === undefined || cur.h === undefined) return;
        const [pw, ph] = page.size;
        const deg = cur.degrees ?? 0;
        const rot = deg === 90;
        const [ow, oh] = cur.orig ?? [cur.w, cur.h];
        const [ox, oy] = cur.off ?? [0, 0];
        regions.set(cur.name, {
            name: cur.name,
            u: cur.x / pw,
            v: cur.y / ph,
            u2: (cur.x + (rot ? cur.h : cur.w)) / pw,
            v2: (cur.y + (rot ? cur.w : cur.h)) / ph,
            rotate: rot,
            degrees: deg,
            width: Math.abs(cur.w),
            height: Math.abs(cur.h),
            originalWidth: ow,
            originalHeight: oh,
            offsetX: ox,
            offsetY: oy,
        });
    };
    const pair = (s: string): [number, number] => {
        const [a, b] = s.split(",").map((x) => Number(x.trim()));
        return [a, b];
    };
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim() === "") {
            flush();
            cur = { name: "" };
            page = null;
            continue;
        }
        const kv = line.match(/^\s*([a-z]+)\s*:\s*(.*)$/);
        if (!page) {
            if (kv) continue;
            pages++;
            const size = lines[i + 1]?.match(/^\s*size\s*:\s*(.*)$/);
            page = { name: line.trim(), size: size ? pair(size[1]) : [0, 0] };
            continue;
        }
        if (!kv) {
            flush();
            cur = { name: line.trim() };
            continue;
        }
        if (!cur.name) continue;
        const [, key, val] = kv;
        if (key === "rotate") {
            const deg = val === "true" ? 90 : val === "false" ? 0 : Number(val);
            if (![0, 90, 180, 270].includes(deg)) return null;
            cur.degrees = deg;
        } else if (key === "xy") [cur.x, cur.y] = pair(val);
        else if (key === "size") [cur.w, cur.h] = pair(val);
        else if (key === "orig") cur.orig = pair(val);
        else if (key === "offset") cur.off = pair(val);
    }
    flush();
    const first = lines.map((l) => l.trim()).find((l) => l !== "");
    const size = lines.find((l) => /^\s*size\s*:/.test(l));
    if (pages !== 1 || !first || !size) return null;
    return { page: first, size: pair(size.split(":")[1]), regions };
}

/** `MeshAttachment.UpdateUVs` (spine-csharp in the client, branching on `RegionDegrees` 90, 180 and 270): the region UVs spread over the page, whitespace-stripped regions restored. */
export function meshUVs(r: AtlasRegion, regionUVs: ArrayLike<number>): Float32Array {
    const out = new Float32Array(regionUVs.length);
    let u = r.u;
    let v = r.v;
    const turned = r.degrees === 90 || r.degrees === 270;
    const textureWidth = (turned && r.degrees === 90 ? r.height : r.width) / (r.u2 - r.u);
    const textureHeight = (turned && r.degrees === 90 ? r.width : r.height) / (r.v2 - r.v);
    const width = (turned ? r.originalHeight : r.originalWidth) / textureWidth;
    const height = (turned ? r.originalWidth : r.originalHeight) / textureHeight;
    if (r.degrees === 90) {
        u -= (r.originalHeight - r.offsetY - r.height) / textureWidth;
        v -= (r.originalWidth - r.offsetX - r.width) / textureHeight;
    } else if (r.degrees === 180) {
        u -= (r.originalWidth - r.offsetX - r.width) / textureWidth;
        v -= r.offsetY / textureHeight;
    } else if (r.degrees === 270) {
        u -= r.offsetY / textureWidth;
        v -= r.offsetX / textureHeight;
    } else {
        u -= r.offsetX / textureWidth;
        v -= (r.originalHeight - r.offsetY - r.height) / textureHeight;
    }
    for (let i = 0; i < regionUVs.length; i += 2) {
        const [x, y] = [regionUVs[i], regionUVs[i + 1]];
        const [a, b] = r.degrees === 90 ? [y, 1 - x] : r.degrees === 180 ? [1 - x, 1 - y] : r.degrees === 270 ? [1 - y, x] : [x, y];
        out[i] = u + a * width;
        out[i + 1] = v + b * height;
    }
    return out;
}

/** `MeshGenerator` vertex colour as `Color32` bytes: with `pmaVertexColors` the alpha byte truncates first and premultiplies RGB, and an additive slot sends alpha 0 so the premultiplied blend adds it. */
export function vertexColor32(skeleton: readonly number[], slot: readonly number[], attachment: readonly number[], pma: boolean, additive: boolean): [number, number, number, number] {
    const f = Math.fround;
    const byte = (x: number) => (Number.isNaN(x) ? 0 : Math.trunc(Math.min(2147483647, Math.max(-2147483648, x))) & 255);
    const tint = (k: number) => f(f(f(skeleton[k]) * f(slot[k])) * f(attachment[k]));
    const a = byte(f(tint(3) * 255));
    if (!pma) return [byte(f(tint(0) * 255)), byte(f(tint(1) * 255)), byte(f(tint(2) * 255)), a];
    const rgb = [0, 1, 2].map((k) => byte(f(tint(k) * a))) as [number, number, number];
    return [...rgb, additive ? 0 : a];
}

/** UI units per skeleton unit: `SkeletonDataAsset.scale` at load, then `MeshGenerator.ScaleVertexData(canvas.referencePixelsPerUnit)` in `SkeletonGraphic.UpdateMeshSingleCanvasRenderer`. */
export function skeletonUnit(scale: number, ppu = REFERENCE_PPU): number {
    return scale * ppu;
}

function area2(p: ArrayLike<number>): number {
    let s = 0;
    const n = p.length / 2;
    for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        s += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1];
    }
    return s;
}

/** A simple polygon cut into counter-clockwise triangles by ear clipping, as flat `[x0, y0, x1, y1, x2, y2]` runs. */
export function triangulate(polygon: ArrayLike<number>): number[][] {
    const n = polygon.length / 2;
    const pts: [number, number][] = [];
    for (let i = 0; i < n; i++) pts.push([polygon[2 * i], polygon[2 * i + 1]]);
    if (area2(polygon) < 0) pts.reverse();
    const idx = pts.map((_, i) => i);
    const out: number[][] = [];
    const cross = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    let guard = 0;
    while (idx.length > 3 && guard++ < n * n) {
        let cut = false;
        for (let k = 0; k < idx.length; k++) {
            const a = pts[idx[(k + idx.length - 1) % idx.length]];
            const b = pts[idx[k]];
            const c = pts[idx[(k + 1) % idx.length]];
            if (cross(a, b, c) <= 0) continue;
            const inside = idx.some((q) => {
                const p = pts[q];
                if (p === a || p === b || p === c) return false;
                return cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
            });
            if (inside) continue;
            out.push([...a, ...b, ...c]);
            idx.splice(k, 1);
            cut = true;
            break;
        }
        if (!cut) break;
    }
    if (idx.length === 3) out.push([...pts[idx[0]], ...pts[idx[1]], ...pts[idx[2]]]);
    return out;
}

/** Sutherland-Hodgman: `poly` (x, y, u, v per vertex) cut by the counter-clockwise convex `clip`. */
export function clipConvex(poly: number[], clip: ArrayLike<number>): number[] {
    let out = poly;
    const m = clip.length / 2;
    for (let e = 0; e < m && out.length > 0; e++) {
        const ax = clip[2 * e];
        const ay = clip[2 * e + 1];
        const bx = clip[(2 * e + 2) % (2 * m)];
        const by = clip[(2 * e + 3) % (2 * m)];
        const side = (x: number, y: number) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
        const input = out;
        out = [];
        const n = input.length / 4;
        for (let i = 0; i < n; i++) {
            const p = input.slice(4 * i, 4 * i + 4);
            const q = input.slice(4 * ((i + 1) % n), 4 * ((i + 1) % n) + 4);
            const sp = side(p[0], p[1]);
            const sq = side(q[0], q[1]);
            if (sp >= 0) out.push(...p);
            if (sp >= 0 !== sq >= 0) {
                const t = sp / (sp - sq);
                out.push(...p.map((v, k) => v + (q[k] - v) * t));
            }
        }
    }
    return out;
}
