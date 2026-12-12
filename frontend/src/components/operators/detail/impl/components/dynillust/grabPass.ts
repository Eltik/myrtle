/** The story's `Disturb GrabPass` draws: the camera target as it stands when the draw is reached, sampled at the pixel a disturb map and a mask move. Three programs, as dumped from `[uc]shaders.ab` GLES3: "simple" (`texture(_DisturTex).xyw` scaled by `_Intensity`), "once" (`GrabPassOnce`: direction modes, a scrolled noise map, a mask, one grab per frame) and "l2d" (`Particles-L2D/Disturb/Disturb GrabPass`: the once fragment on a grab per draw, its centre moved by `_ParticleSystemPositionWS`). Each fragment statement is one barrier-wrapped binary32 operation, the maps and the grab are read through the ruled bilinear filter by hand, and the colour is stored by the 8-bit law, so the CPU model below matches the GPU word for word. */
import * as PIXI from "pixi.js";
import { asWord, CORNER_TEXT, DECODE, EXACT_SQRT, GRAY_PASS_BASE, storeSearch } from "#/components/story/reader/grayPass";

export type GrabKind = "simple" | "once" | "l2d";

/** A `grab` block as the story export writes it (`avg_effect.rs attach_grab`, `avg_mesh.rs grab_values`). */
export interface IGrab {
    kind: GrabKind;
    intensity: number;
    dirMode?: number;
    dir?: number[];
    center?: number[];
    posWS?: number[];
    dirUV?: number[];
    centerUV?: number[];
    invert?: number;
    mask?: number;
    maskIntensity?: number;
    polar?: number;
    polarRadius?: number;
    showMask?: number;
    showNoise?: number;
    maskSpeed?: number[];
    noiseSpeed?: number[];
    distST?: number[];
    maskST?: number[];
    /** px of one position unit of the system's own space. */
    unit?: number;
    disturTex?: number | null;
    maskTex?: number | null;
}

/** Every value a program reads, in the client's order of declaration. */
export interface GrabParams {
    kind: GrabKind;
    intensity: number;
    dirMode: number;
    dir: [number, number, number];
    center: [number, number, number];
    dirUV: [number, number];
    centerUV: [number, number];
    invert: number;
    mask: number;
    maskIntensity: number;
    polar: number;
    polarRadius: number;
    showMask: number;
    showNoise: number;
    maskSpeed: [number, number];
    noiseSpeed: [number, number];
    distST: [number, number, number, number];
    maskST: [number, number, number, number];
}

const f = Math.fround;
const num = (v: unknown, d: number): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const vec = <N extends number>(v: unknown, n: N, d: readonly number[]): number[] => Array.from({ length: n }, (_, i) => num(Array.isArray(v) ? v[i] : undefined, d[i] ?? 0));

/** A block with the shader's own defaults filled in (`once`, `l2d`: `_DirMode` 3, `_DisturbDirUV` (1, 1), `_DisturbCenterUV` (0.5, 0.5), `_MaskIntensity` 1, `_PolarRadius` 1); `l2d`'s centre is `_DisturbCenter + _ParticleSystemPositionWS` in single precision. */
export function grabParams(g: IGrab, distST?: readonly number[], maskST?: readonly number[]): GrabParams {
    const kind: GrabKind = g.kind === "once" || g.kind === "l2d" ? g.kind : "simple";
    const center = vec(g.center, 3, [0.5, 0.5, 1]);
    const ws = vec(g.posWS, 3, [0, 0, 0]);
    return {
        kind,
        intensity: f(num(g.intensity, 0)),
        dirMode: f(num(g.dirMode, 3)),
        dir: vec(g.dir, 3, [1, 1, 1]) as [number, number, number],
        center: (kind === "l2d" ? center.map((c, i) => f(f(c) + f(ws[i]))) : center) as [number, number, number],
        dirUV: vec(g.dirUV, 2, [1, 1]).map(f) as [number, number],
        centerUV: vec(g.centerUV, 2, [0.5, 0.5]).map(f) as [number, number],
        invert: f(num(g.invert, 0)),
        mask: f(num(g.mask, 0)),
        maskIntensity: f(num(g.maskIntensity, 1)),
        polar: f(num(g.polar, 0)),
        polarRadius: f(num(g.polarRadius, 1)),
        showMask: f(num(g.showMask, 0)),
        showNoise: f(num(g.showNoise, 0)),
        maskSpeed: vec(g.maskSpeed, 2, [0, 0]).map(f) as [number, number],
        noiseSpeed: vec(g.noiseSpeed, 2, [0, 0]).map(f) as [number, number],
        distST: vec(distST ?? g.distST, 4, [1, 1, 0, 0]).map(f) as [number, number, number, number],
        maskST: vec(maskST ?? g.maskST, 4, [1, 1, 0, 0]).map(f) as [number, number, number, number],
    };
}

/** Where the vertex stage moves a vertex: by `_DisturbDir` in mode 1, away from `_DisturbCenter` by one unit otherwise (`pos + normalize(pos - center)`), all in the system's own space. */
export function grabMove(p: GrabParams, pos: readonly [number, number, number]): [number, number, number] {
    if (p.dirMode === 1) return [f(pos[0] + p.dir[0]), f(pos[1] + p.dir[1]), f(pos[2] + p.dir[2])];
    const d = [f(pos[0] - p.center[0]), f(pos[1] - p.center[1]), f(pos[2] - p.center[2])];
    const inv = rcp32(f(Math.sqrt(f(f(f(d[0] * d[0]) + f(d[1] * d[1])) + f(d[2] * d[2])))));
    return [f(f(d[0] * inv) + pos[0]), f(f(d[1] * inv) + pos[1]), f(f(d[2] * inv) + pos[2])];
}

/** The places a grab program moves vertices to, for vertices `at` (x, y pairs) of a mesh whose local frame `m` (a, b, c, d, tx, ty) places in the system's own space: px of its frame, Y down, `unit` px a unit, Y up. Written in the mesh's local frame, ready for the vertex stage's own transform. */
export function grabMoved(p: GrabParams, at: ArrayLike<number>, m: { a: number; b: number; c: number; d: number; tx: number; ty: number }, unit: number, out: Float32Array): void {
    const det = m.a * m.d - m.b * m.c || 1;
    for (let k = 0; k < at.length; k += 2) {
        const sx = m.a * at[k] + m.c * at[k + 1] + m.tx;
        const sy = m.b * at[k] + m.d * at[k + 1] + m.ty;
        const mv = grabMove(p, [sx / unit, -sy / unit, 0]);
        const px = mv[0] * unit - m.tx;
        const py = -mv[1] * unit - m.ty;
        out[k] = (m.d * px - m.c * py) / det;
        out[k + 1] = (-m.b * px + m.a * py) / det;
    }
}

/** 1 / x correctly rounded to binary32 for a positive normal x, by the integer long division the program runs. */
export function rcp32(x: number): number {
    if (x === 0) return Number.POSITIVE_INFINITY;
    const bits = asWord(x);
    const e = (bits >>> 23) & 255;
    if (e === 0 || e >= 230) return f(1 / x);
    const m = BigInt((bits & 0x7fffff) | 0x800000);
    let q = (1n << 47n) / m;
    const twice = 2n * ((1n << 47n) - q * m);
    if (twice > m || (twice === m && (q & 1n) === 1n)) q += 1n;
    return Number(q) * 2 ** (103 - e);
}

export const sqrt32 = (x: number): number => f(Math.sqrt(x));

const EXACT_RCP = `float exactRcp(float x) {
    uint bits = floatBitsToUint(x);
    uint e = (bits >> 23u) & 255u;
    if (x == 0.0) return uintBitsToFloat(0x7f800000u);
    if (e == 0u || e >= 230u) return 1.0 / x;
    uint m = (bits & 8388607u) | 8388608u;
    uint r = 1u;
    uint q = 0u;
    for (int i = 0; i < 48; i++) {
        if (i > 0) r <<= 1u;
        q <<= 1u;
        if (r >= m) {
            r -= m;
            q |= 1u;
        }
    }
    uint twice = r << 1u;
    if (twice > m || (twice == m && (q & 1u) == 1u)) q += 1u;
    return float(q) * uintBitsToFloat((230u - e) << 23u);
}
float exactInverseSqrt(float x) {
    return exactRcp(exactSqrt(x));
}`;

/** GLES's bilinear filter by hand over a map whose rows are Unity's (bottom first), upload-flipped when `flip`: the wrap by axis (0 Repeat, 1 Clamp, 2 Mirror), the position `uv x size - 0.5`, weights from its fractional part, the four products summed in the spec's order. */
const MAP_SAMPLER = `int wrapIndex(int i, int n, int mode) {
    if (mode == 1) return clamp(i, 0, n - 1);
    if (mode == 0) {
        int r = i % n;
        return r < 0 ? r + n : r;
    }
    int p = 2 * n;
    int r = i % p;
    if (r < 0) r += p;
    return r < n ? r : p - 1 - r;
}
vec4 mapTexel(sampler2D s, ivec2 size, ivec2 wrap, bool flip, int x, int y) {
    int xx = wrapIndex(x, size.x, wrap.x);
    int yy = wrapIndex(y, size.y, wrap.y);
    if (flip) yy = size.y - 1 - yy;
    uvec4 k = uvec4(round(texelFetch(s, ivec2(xx, yy), 0) * 255.0));
    return vec4(dec(k.x), dec(k.y), dec(k.z), dec(k.w));
}
vec4 mapSample(sampler2D s, ivec2 size, ivec2 wrap, bool flip, vec2 uv) {
    float px = B(uv.x * float(size.x));
    float py = B(uv.y * float(size.y));
    float sx = B(px - 0.5);
    float sy = B(py - 0.5);
    float ix = floor(sx);
    float iy = floor(sy);
    float fx = B(sx - ix);
    float fy = B(sy - iy);
    float gx = B(1.0 - fx);
    float gy = B(1.0 - fy);
    float w00 = B(gx * gy);
    float w10 = B(fx * gy);
    float w01 = B(gx * fy);
    float w11 = B(fx * fy);
    vec4 w = vec4(w00, w10, w01, w11);
    int x0 = int(ix);
    int y0 = int(iy);
    vec4 t00 = mapTexel(s, size, wrap, flip, x0, y0);
    vec4 t10 = mapTexel(s, size, wrap, flip, x0 + 1, y0);
    vec4 t01 = mapTexel(s, size, wrap, flip, x0, y0 + 1);
    vec4 t11 = mapTexel(s, size, wrap, flip, x0 + 1, y0 + 1);
    return vec4(corner(w, t00.x, t10.x, t01.x, t11.x), corner(w, t00.y, t10.y, t01.y, t11.y), corner(w, t00.z, t10.z, t01.z, t11.z), corner(w, t00.w, t10.w, t01.w, t11.w));
}`;

/** The dumped vertex stages' two outputs the fragment reads: `vs_TEXCOORD1` (the vertex's grab position, `clip.xy x 0.5 + clip.w x 0.5` over `clip.w`) and `vs_TEXCOORD3` (the same of the moved vertex), on this stage's orthographic clip space, `w` 1. `simple` forms `vs_TEXCOORD0` here, `once` in the fragment. The vertex colour is the mesh's own times the particle's tint and alpha. */
export const GRAB_VERT = `#version 300 es
precision highp float;
in vec2 aVertexPosition;
in vec2 aUV;
in vec4 aColor;
in vec2 aMoved;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec3 uTint;
uniform float uAlpha;
uniform vec4 uDistST;
uniform float uSimple;
out vec2 vTC0;
out vec4 vColor;
out vec4 vTC1;
out vec4 vTC3;
void main() {
    vec3 p = projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0);
    vec4 clip = vec4(p.xy, 0.0, 1.0);
    gl_Position = clip;
    vTC0 = uSimple > 0.5 ? aUV * uDistST.xy + uDistST.zw : aUV;
    vColor = vec4(aColor.rgb * uTint, aColor.a * uAlpha);
    vec3 h = clip.xyw * vec3(0.5, 0.5, 0.5);
    vTC1 = vec4(h.zz + h.xy, 0.0, clip.w);
    vec3 q = projectionMatrix * translationMatrix * vec3(aMoved, 1.0);
    vec4 moved = vec4(q.xy, 0.0, 1.0);
    vec3 g = moved.xyw * vec3(0.5, 0.5, 0.5);
    vTC3 = vec4(g.zz + g.xy, 0.0, moved.w);
}
`;

const FRAG_HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uMaskTex;
uniform highp sampler2D uDisturTex;
uniform highp sampler2D uGrab;
uniform ivec2 uMaskSize;
uniform ivec2 uDisturSize;
uniform ivec2 uGrabSize;
uniform ivec2 uMaskWrap;
uniform ivec2 uDisturWrap;
uniform int uZero;
uniform float uTimeX;
uniform float uTimeY;
uniform float uIntensity;
uniform float uDirMode;
uniform vec2 uDirUV;
uniform vec2 uCenterUV;
uniform float uInvert;
uniform float uMask;
uniform float uMaskIntensity;
uniform float uPolar;
uniform float uPolarRadius;
uniform float uShowMask;
uniform float uShowNoise;
uniform vec2 uMaskSpeed;
uniform vec2 uNoiseSpeed;
uniform vec4 uMaskST;
uniform vec4 uDistST;
in vec2 vTC0;
in vec4 vColor;
in vec4 vTC1;
in vec4 vTC3;
out vec4 fragColor;
`;

const BARRIER_ZERO = GRAY_PASS_BASE.replace("int(uZero)", "uZero");

const emit = (v: string): string => `    fragColor = vec4(dec(store(${v}.x)), dec(store(${v}.y)), dec(store(${v}.z)), dec(store(${v}.w)));`;

const SIMPLE_MAIN = `void main() {
    vec4 t = mapSample(uDisturTex, uDisturSize, uDisturWrap, true, vTC0);
    vec2 a = vec2(B(t.w * t.x), B(t.w * t.y));
    a = vec2(B(a.x * uIntensity), B(a.y * uIntensity));
    vec2 s = vec2(B(vTC1.x / vTC1.w), B(vTC1.y / vTC1.w));
    vec2 uv = vec2(B(B(a.x * vColor.w) + s.x), B(B(a.y * vColor.w) + s.y));
    vec4 c = mapSample(uGrab, uGrabSize, ivec2(1, 1), false, uv);
${emit("c")}
}`;

const ONCE_MAIN = `void main() {
    float msk = 1.0;
    if (0.0 < uMask) {
        float m1;
        if (0.0 < uPolar) {
            vec2 d = vec2(B(vTC0.x + -0.5), B(vTC0.y + -0.5));
            float d2 = B(B(d.x * d.x) + B(d.y * d.y));
            float r = sqrt(d2);
            r = B(r + r);
            float ph = B(uTimeY * uMaskSpeed.x);
            float u = B(B(r * uPolarRadius) - ph);
            m1 = mapSample(uMaskTex, uMaskSize, uMaskWrap, true, vec2(B(u + uMaskST.z), B(u + uMaskST.w))).x;
        } else {
            vec2 sc = vec2(B(uTimeY * uMaskSpeed.x), B(uTimeY * uMaskSpeed.y));
            vec2 uvm = vec2(B(B(vTC0.x * uMaskST.x) - sc.x), B(B(vTC0.y * uMaskST.y) - sc.y));
            m1 = mapSample(uMaskTex, uMaskSize, uMaskWrap, true, vec2(B(uvm.x + uMaskST.z), B(uvm.y + uMaskST.w))).x;
        }
        float k = clamp(uMaskIntensity, 0.0, 1.0);
        float lo = B(m1 + -1.0);
        msk = B(B(k * lo) + 1.0);
        if (0.0 < uShowMask) {
            fragColor = vec4(dec(store(msk)), dec(store(msk)), dec(store(msk)), dec(store(1.0)));
            return;
        }
    }
    vec2 nuv = vec2(B(B(vTC0.x * uDistST.x) + uDistST.z), B(B(vTC0.y * uDistST.y) + uDistST.w));
    vec2 ns = vec2(B(uTimeX * uNoiseSpeed.x), B(uTimeX * uNoiseSpeed.y));
    ns = ns - floor(ns);
    nuv = vec2(B(ns.x + nuv.x), B(ns.y + nuv.y));
    vec4 nz = mapSample(uDisturTex, uDisturSize, uDisturWrap, true, nuv);
    if (0.0 < uShowNoise) {
        vec4 sn = vec4(B(msk * nz.x), B(msk * nz.y), B(msk * nz.z), B(msk * nz.w));
${emit("sn")}
        return;
    }
    vec2 s = vec2(B(vTC1.x / vTC1.w), B(vTC1.y / vTC1.w));
    vec2 mv = vec2(B(vTC3.x / vTC3.w), B(vTC3.y / vTC3.w));
    vec2 dm = vec2(B(mv.x - s.x), B(mv.y - s.y));
    vec2 dUV = vec2(B(uDirUV.x * -0.100000001), B(uDirUV.y * -0.100000001));
    bool is1 = uDirMode == 1.0;
    bool is2 = uDirMode == 2.0;
    bool is3 = uDirMode == 3.0;
    bool is4 = uDirMode == 4.0;
    float inv = B(B(uInvert * 2.0) + -1.0);
    vec2 cuv = vec2(B(vTC0.x - uCenterUV.x), B(vTC0.y - uCenterUV.y));
    float l2 = B(B(cuv.x * cuv.x) + B(cuv.y * cuv.y));
    float il = exactInverseSqrt(l2);
    vec2 n = vec2(B(il * cuv.x), B(il * cuv.y));
    n = vec2(B(inv * n.x), B(inv * n.y));
    n = vec2(B(n.x * 0.100000001), B(n.y * 0.100000001));
    vec2 pick = is4 ? n : vec2(1.0, 1.0);
    pick = is3 ? dUV : pick;
    vec2 dd = (is1 || is2) ? dm : pick;
    dd = vec2(B(dd.x * uIntensity), B(dd.y * uIntensity));
    dd = vec2(B(nz.x * dd.x), B(nz.x * dd.y));
    dd = vec2(B(msk * dd.x), B(msk * dd.y));
    vec2 uv = vec2(B(B(dd.x * vColor.x) + s.x), B(B(dd.y * vColor.x) + s.y));
    vec4 c = mapSample(uGrab, uGrabSize, ivec2(1, 1), false, uv);
${emit("c")}
}`;

const fragments = new Map<GrabKind, string>();

/** The fragment stage of a program, ES 3.00. */
export function grabFragment(program: GrabKind): string {
    const kind = program === "simple" ? "simple" : "once";
    let src = fragments.get(kind);
    if (!src) {
        src = `${FRAG_HEAD}${BARRIER_ZERO}
${CORNER_TEXT}
${EXACT_SQRT}
${EXACT_RCP}
#define sqrt exactSqrt
${MAP_SAMPLER}
${kind === "simple" ? SIMPLE_MAIN : ONCE_MAIN}
`;
        fragments.set(kind, src);
    }
    return src;
}

/** A RGBA8 picture the model samples: rows as uploaded (top first), `data` straight bytes. */
export interface GrabPicture {
    w: number;
    h: number;
    data: Uint8Array;
}

export interface GrabMap {
    pic: GrabPicture;
    wrap: [number, number];
    flip: boolean;
}

const wrapIndex = (i: number, n: number, mode: number): number => {
    if (mode === 1) return Math.min(n - 1, Math.max(0, i));
    if (mode === 0) return ((i % n) + n) % n;
    const p = 2 * n;
    const r = ((i % p) + p) % p;
    return r < n ? r : p - 1 - r;
};

function mapTexel(m: GrabMap, x: number, y: number): [number, number, number, number] {
    const xx = wrapIndex(x, m.pic.w, m.wrap[0]);
    let yy = wrapIndex(y, m.pic.h, m.wrap[1]);
    if (m.flip) yy = m.pic.h - 1 - yy;
    const o = 4 * (yy * m.pic.w + xx);
    const d = m.pic.data;
    return [DECODE[d[o]], DECODE[d[o + 1]], DECODE[d[o + 2]], DECODE[d[o + 3]]];
}

/** `mapSample` in binary32. */
export function mapSample(m: GrabMap, u: number, v: number): [number, number, number, number] {
    const px = f(u * m.pic.w);
    const py = f(v * m.pic.h);
    const sx = f(px - 0.5);
    const sy = f(py - 0.5);
    const ix = Math.floor(sx);
    const iy = Math.floor(sy);
    const fx = f(sx - ix);
    const fy = f(sy - iy);
    const gx = f(1 - fx);
    const gy = f(1 - fy);
    const w = [f(gx * gy), f(fx * gy), f(gx * fy), f(fx * fy)];
    const t = [mapTexel(m, ix, iy), mapTexel(m, ix + 1, iy), mapTexel(m, ix, iy + 1), mapTexel(m, ix + 1, iy + 1)];
    const at = (c: number): number => f(f(f(f(w[0] * t[0][c]) + f(w[1] * t[1][c])) + f(w[2] * t[2][c])) + f(w[3] * t[3][c]));
    return [at(0), at(1), at(2), at(3)];
}

/** What the vertex stage hands the fragment at one fragment: the interpolated `vs_TEXCOORD0`, the vertex colour, and `vs_TEXCOORD1` / `vs_TEXCOORD3` (x, y, w). */
export interface GrabVaryings {
    tc0: [number, number];
    color: [number, number, number, number];
    tc1: [number, number, number];
    tc3: [number, number, number];
}

export interface GrabFrameInputs {
    timeX: number;
    timeY: number;
    mask: GrabMap;
    noise: GrabMap;
    grab: GrabMap;
}

const fract = (x: number): number => f(x - Math.floor(x));

/** The client's fragment program in binary32 on one fragment, the colour bytes it stores (the dump's `texture(_GrabTexture)` through the grab copy). */
export function grabFragmentBytes(p: GrabParams, v: GrabVaryings, io: GrabFrameInputs): [number, number, number, number] {
    const out = (c: readonly number[]): [number, number, number, number] => [storeSearch(c[0]), storeSearch(c[1]), storeSearch(c[2]), storeSearch(c[3])];
    const s = [f(v.tc1[0] / v.tc1[2]), f(v.tc1[1] / v.tc1[2])];
    if (p.kind === "simple") {
        const t = mapSample(io.noise, v.tc0[0], v.tc0[1]);
        let a = [f(t[3] * t[0]), f(t[3] * t[1])];
        a = [f(a[0] * p.intensity), f(a[1] * p.intensity)];
        return out(mapSample(io.grab, f(f(a[0] * v.color[3]) + s[0]), f(f(a[1] * v.color[3]) + s[1])));
    }
    let msk = 1;
    if (0 < p.mask) {
        let m1: number;
        if (0 < p.polar) {
            const d = [f(v.tc0[0] - 0.5), f(v.tc0[1] - 0.5)];
            const d2 = f(f(d[0] * d[0]) + f(d[1] * d[1]));
            let r = sqrt32(d2);
            r = f(r + r);
            const ph = f(io.timeY * p.maskSpeed[0]);
            const u = f(f(r * p.polarRadius) - ph);
            m1 = mapSample(io.mask, f(u + p.maskST[2]), f(u + p.maskST[3]))[0];
        } else {
            const sc = [f(io.timeY * p.maskSpeed[0]), f(io.timeY * p.maskSpeed[1])];
            const uvm = [f(f(v.tc0[0] * p.maskST[0]) - sc[0]), f(f(v.tc0[1] * p.maskST[1]) - sc[1])];
            m1 = mapSample(io.mask, f(uvm[0] + p.maskST[2]), f(uvm[1] + p.maskST[3]))[0];
        }
        const k = Math.min(1, Math.max(0, p.maskIntensity));
        msk = f(f(k * f(m1 - 1)) + 1);
        if (0 < p.showMask) return out([msk, msk, msk, 1]);
    }
    const nuv = [f(f(v.tc0[0] * p.distST[0]) + p.distST[2]), f(f(v.tc0[1] * p.distST[1]) + p.distST[3])];
    const ns = [fract(f(io.timeX * p.noiseSpeed[0])), fract(f(io.timeX * p.noiseSpeed[1]))];
    const nz = mapSample(io.noise, f(ns[0] + nuv[0]), f(ns[1] + nuv[1]));
    if (0 < p.showNoise) return out(nz.map((c) => f(msk * c)));
    const mv = [f(v.tc3[0] / v.tc3[2]), f(v.tc3[1] / v.tc3[2])];
    const dm = [f(mv[0] - s[0]), f(mv[1] - s[1])];
    const tenth = f(0.100000001);
    const dUV = [f(p.dirUV[0] * -tenth), f(p.dirUV[1] * -tenth)];
    const inv = f(f(p.invert * 2) - 1);
    const cuv = [f(v.tc0[0] - p.centerUV[0]), f(v.tc0[1] - p.centerUV[1])];
    const l2 = f(f(cuv[0] * cuv[0]) + f(cuv[1] * cuv[1]));
    const il = rcp32(sqrt32(l2));
    let n = [f(il * cuv[0]), f(il * cuv[1])];
    n = [f(inv * n[0]), f(inv * n[1])];
    n = [f(n[0] * tenth), f(n[1] * tenth)];
    let pick = p.dirMode === 4 ? n : [1, 1];
    if (p.dirMode === 3) pick = dUV;
    let dd = p.dirMode === 1 || p.dirMode === 2 ? dm : pick;
    dd = [f(dd[0] * p.intensity), f(dd[1] * p.intensity)];
    dd = [f(nz[0] * dd[0]), f(nz[0] * dd[1])];
    dd = [f(msk * dd[0]), f(msk * dd[1])];
    return out(mapSample(io.grab, f(f(dd[0] * v.color[0]) + s[0]), f(f(dd[1] * v.color[0]) + s[1])));
}

/** `_Time` of the client: (t / 20, t, 2t, 3t) in single precision of the stage clock. */
export function unityTime(clock: number): { x: number; y: number } {
    const t = f(clock);
    return { x: f(t / 20), y: t };
}

interface GrabHold {
    texture: PIXI.RenderTexture;
    w: number;
    h: number;
}

/** `held` is `_GrabTexture`, taken per draw; `named` is GrabPassOnce's `_DisturbGrabTexture`, a texture of its own. */
interface GrabState {
    held: GrabHold | null;
    named: GrabHold | null;
    frame: number;
    once: number;
    explicit: boolean;
}

const states = new WeakMap<object, GrabState>();

function stateOf(renderer: PIXI.Renderer): GrabState {
    let s = states.get(renderer);
    if (!s) {
        s = { held: null, named: null, frame: 0, once: -1, explicit: false };
        states.set(renderer, s);
        (renderer.runners as unknown as { prerender?: { add(o: { prerender(): void }): void } } | undefined)?.prerender?.add({
            prerender() {
                const st = states.get(renderer);
                if (st && !st.explicit) st.frame += 1;
            },
        });
    }
    return s;
}

/** One camera frame begins: a `once` grab is taken again by its first draw. A host that never calls it takes a frame per `render`. */
export function grabBeginFrame(renderer: PIXI.Renderer): void {
    const s = stateOf(renderer);
    s.explicit = true;
    s.frame += 1;
    grabCounters.frames += 1;
}

export const grabCounters = { frames: 0, copies: 0, reused: 0, skipped: 0 };

interface Sized {
    width: number;
    height: number;
}

/** The target size in pixels, and the framebuffer the copy reads: the one bound now. */
function targetSize(renderer: PIXI.Renderer): { w: number; h: number } {
    const fb = (renderer.framebuffer as unknown as { current: Sized | null }).current;
    return fb ? { w: fb.width, h: fb.height } : { w: renderer.gl.drawingBufferWidth, h: renderer.gl.drawingBufferHeight };
}

/** Copies the target into the grab texture the draws sample (`copyTexSubImage2D`: the scissor and the colour mask leave it alone), once per frame for a `once` program, and hands back the texture; null on a WebGL1 context, which has no `texelFetch`. */
export function grabCopy(renderer: PIXI.Renderer, once: boolean): GrabHold | null {
    if ((renderer.context as unknown as { webGLVersion: number }).webGLVersion < 2) {
        grabCounters.skipped += 1;
        return null;
    }
    const s = stateOf(renderer);
    const slot = once ? "named" : "held";
    if (once && s.once === s.frame && s.named) {
        grabCounters.reused += 1;
        return s.named;
    }
    renderer.batch.flush();
    const { w, h } = targetSize(renderer);
    let hold = s[slot];
    if (!hold || hold.w !== w || hold.h !== h) {
        hold?.texture.destroy(true);
        const texture = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1, scaleMode: PIXI.SCALE_MODES.NEAREST, mipmap: PIXI.MIPMAP_MODES.OFF, multisample: PIXI.MSAA_QUALITY.NONE, format: PIXI.FORMATS.RGBA, type: PIXI.TYPES.UNSIGNED_BYTE, alphaMode: PIXI.ALPHA_MODES.PREMULTIPLIED_ALPHA });
        hold = { texture, w, h };
        s[slot] = hold;
    }
    const gl = renderer.gl;
    renderer.texture.bind(hold.texture.baseTexture, 0);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
    if (once) s.once = s.frame;
    grabCounters.copies += 1;
    return hold;
}

/** The grab textures a renderer holds. */
export function grabHeld(renderer: PIXI.Renderer): number {
    const s = states.get(renderer);
    return s ? Number(!!s.held) + Number(!!s.named) : 0;
}

/** Frees a renderer's grab textures as its scene is torn down; the next copy makes them again. */
export function grabRelease(renderer: PIXI.Renderer): void {
    const s = states.get(renderer);
    if (!s) return;
    s.held?.texture.destroy(true);
    s.named?.texture.destroy(true);
    s.held = s.named = null;
    s.once = -1;
}

/** The black a missing `_MaskTex` (and `simple`'s missing `_DisturTex`) reads: (0, 0, 0, 0). */
const pixels: { black: PIXI.Texture | null; white: PIXI.Texture | null } = { black: null, white: null };
const blackPixel = (): PIXI.Texture => (pixels.black ??= new PIXI.Texture(PIXI.BaseTexture.fromBuffer(new Uint8Array(4), 1, 1)));
const whitePixel = (): PIXI.Texture => (pixels.white ??= new PIXI.Texture(PIXI.BaseTexture.fromBuffer(new Uint8Array([255, 255, 255, 255]), 1, 1)));

export interface GrabTextures {
    mask: PIXI.Texture | null;
    noise: PIXI.Texture | null;
    maskWrap?: [number, number];
    noiseWrap?: [number, number];
}

const sizeOf = (t: PIXI.Texture): [number, number] => [t.baseTexture.realWidth, t.baseTexture.realHeight];

/** The shader of one draw: every uniform the program declares, the maps defaulted as the program declares them. */
export function grabShader(p: GrabParams, tex: GrabTextures): PIXI.Shader {
    const mask = tex.mask ?? blackPixel();
    const noise = tex.noise ?? (p.kind === "simple" ? blackPixel() : whitePixel());
    const grab = PIXI.Texture.WHITE;
    return PIXI.Shader.from(GRAB_VERT, grabFragment(p.kind), {
        uMaskTex: mask,
        uDisturTex: noise,
        uGrab: grab,
        uMaskSize: sizeOf(mask),
        uDisturSize: sizeOf(noise),
        uGrabSize: [1, 1],
        uMaskWrap: tex.maskWrap ?? [0, 0],
        uDisturWrap: tex.noiseWrap ?? [0, 0],
        uZero: 0,
        uTimeX: 0,
        uTimeY: 0,
        uIntensity: p.intensity,
        uDirMode: p.dirMode,
        uDirUV: p.dirUV,
        uCenterUV: p.centerUV,
        uInvert: p.invert,
        uMask: p.mask,
        uMaskIntensity: p.maskIntensity,
        uPolar: p.polar,
        uPolarRadius: p.polarRadius,
        uShowMask: p.showMask,
        uShowNoise: p.showNoise,
        uMaskSpeed: p.maskSpeed,
        uNoiseSpeed: p.noiseSpeed,
        uMaskST: p.maskST,
        uDistST: p.distST,
        uSimple: p.kind === "simple" ? 1 : 0,
        uTint: [1, 1, 1],
        uAlpha: 1,
    });
}

/** Called just before a grab draw: takes the copy and points the shader at it. False when there is nothing to draw with (a WebGL1 context). */
export function grabBeforeDraw(renderer: PIXI.Renderer, shader: PIXI.Shader, once: boolean): boolean {
    const held = grabCopy(renderer, once);
    if (!held) return false;
    shader.uniforms.uGrab = held.texture;
    shader.uniforms.uGrabSize = [held.w, held.h];
    return true;
}

export function setGrabTime(shader: PIXI.Shader, clock: number): void {
    const t = unityTime(clock);
    shader.uniforms.uTimeX = t.x;
    shader.uniforms.uTimeY = t.y;
}
