/** The scene camera's Grayscale / Colorinverse pass (`Torappu/PostEffect/Grayscale`) as an exact WebGL2 program: each source byte is recovered, resampled by a ruled bilinear filter to the intermediate the client blits through, run through the dumped fragment program in binary32 one rounded operation at a time, stored by the 8-bit law floor(fl(fl(255 x) + 0.5)) and copied back by the same filter. */

const f = Math.fround;
const wordBox = new Uint32Array(1);
const floatBox = new Float32Array(wordBox.buffer);

export const asFloat = (word: number): number => {
    wordBox[0] = word;
    return floatBox[0];
};

export const asWord = (x: number): number => {
    floatBox[0] = x;
    return wordBox[0];
};

/** The material's `_Params.xyz`, the Rec. 601 singles `SetGrayscaleToMaterial` sends. */
export const GRAY_WEIGHT_WORDS: readonly [number, number, number] = [0x3e991687, 0x3f1645a2, 0x3de978d5];

function over255(k: number): number {
    if (k === 0 || k === 255) return k === 0 ? 0 : 0x3f800000;
    let e = -1;
    while (k * 2 ** -e < 255) e--;
    const num = k * 2 ** (23 - e);
    const rem = num % 255;
    let q = (num - rem) / 255;
    if (2 * rem > 255) q++;
    if (q === 2 ** 24) {
        q /= 2;
        e++;
    }
    return (((e + 127) << 23) | (q - 2 ** 23)) >>> 0;
}

/** Byte k as the binary32 nearest k / 255, integer arithmetic only. It is what the reference reads for a stored byte, and it is never below k / 255, so written back it stores k whether the target rounds to nearest or truncates. */
export const DECODE_WORDS = Uint32Array.from({ length: 256 }, (_, k) => over255(k));

export const storeByte = (x: number): number => Math.floor(f(f(Math.min(1, Math.max(0, x)) * 255) + 0.5));

function threshold(k: number): number {
    let lo = 0;
    let hi = 0x3f800000;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (storeByte(asFloat(mid)) >= k) hi = mid;
        else lo = mid + 1;
    }
    return lo;
}

/** Entry k - 1 is the smallest binary32 that stores to byte k or above, so a byte is the count of entries at or below the value. */
export const THRESHOLD_WORDS = Uint32Array.from({ length: 255 }, (_, i) => threshold(i + 1));

export const DECODE = new Float32Array(DECODE_WORDS.buffer);
const THRESHOLD = new Float32Array(THRESHOLD_WORDS.buffer);

const glslWords = (words: Uint32Array): string => Array.from(words, (w) => `0x${w.toString(16).padStart(8, "0")}u`).join(", ");

export const GRAY_PASS_VERT = `#version 300 es
precision highp float;
void main() {
    gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const GRAY_PASS_PROGRAM = `vec4 program(vec4 t) {
    float keep = B(1.0 - uInverse);
    float w0 = uintBitsToFloat(uWeights.x);
    float w1 = uintBitsToFloat(uWeights.y);
    float w2 = uintBitsToFloat(uWeights.z);
    float t0 = t.x;
    float s0 = B(keep * t0);
    float u0 = B(1.0 - t0);
    float v0 = B(u0 * uInverse);
    float c0 = B(v0 + s0);
    float t1 = t.y;
    float s1 = B(keep * t1);
    float u1 = B(1.0 - t1);
    float v1 = B(u1 * uInverse);
    float c1 = B(v1 + s1);
    float t2 = t.z;
    float s2 = B(keep * t2);
    float u2 = B(1.0 - t2);
    float v2 = B(u2 * uInverse);
    float c2 = B(v2 + s2);
    float t3 = t.w;
    float s3 = B(keep * t3);
    float u3 = B(1.0 - t3);
    float v3 = B(u3 * uInverse);
    float c3 = B(v3 + s3);
    float p0 = B(c0 * w0);
    float p1 = B(c1 * w1);
    float q = B(p0 + p1);
    float p2 = B(c2 * w2);
    float g = B(q + p2);
    float d0 = B(g - c0);
    float e0 = B(uAmount * d0);
    float x0 = B(e0 + c0);
    float d1 = B(g - c1);
    float e1 = B(uAmount * d1);
    float x1 = B(e1 + c1);
    float d2 = B(g - c2);
    float e2 = B(uAmount * d2);
    float x2 = B(e2 + c2);
    return vec4(x0, x1, x2, c3);
}`;

/** GLES's bilinear filter by hand (3.0 section 3.8.10): position (i + 0.5) x src/dst - 0.5 with the ratio one binary32 constant, weights from its fractional part, the four products summed in the spec's order, clamp to edge; every operation one rounded binary32. */
export const GRAY_PASS_SAMPLER = `vec4 texel(int x, int y) {
    ivec2 at = clamp(ivec2(x, y), ivec2(0), uSourceSize - 1);
    if (uFlipHeight > 0) at.y = uFlipHeight - 1 - at.y;
    uvec4 k = uvec4(round(texelFetch(uScene, at, 0) * 255.0));
    return vec4(dec(k.x), dec(k.y), dec(k.z), dec(k.w));
}
float corner(vec4 w, float p, float q, float r, float s) {
    float a = B(w.x * p);
    float b = B(w.y * q);
    float ab = B(a + b);
    float c = B(w.z * r);
    float abc = B(ab + c);
    float d = B(w.w * s);
    return B(abc + d);
}
vec4 bilinear(ivec2 at) {
    float ax = float(at.x);
    float ay = float(at.y);
    float cx = B(ax + 0.5);
    float cy = B(ay + 0.5);
    float rx = B(cx * uRatio.x);
    float ry = B(cy * uRatio.y);
    float sx = B(rx - 0.5);
    float sy = B(ry - 0.5);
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
    vec4 t00 = texel(x0, y0);
    vec4 t10 = texel(x0 + 1, y0);
    vec4 t01 = texel(x0, y0 + 1);
    vec4 t11 = texel(x0 + 1, y0 + 1);
    return vec4(corner(w, t00.x, t10.x, t01.x, t11.x), corner(w, t00.y, t10.y, t01.y, t11.y), corner(w, t00.z, t10.z, t01.z, t11.z), corner(w, t00.w, t10.w, t01.w, t11.w));
}`;

export const CORNER_TEXT = `float corner(vec4 w, float p, float q, float r, float s) {
    float a = B(w.x * p);
    float b = B(w.y * q);
    float ab = B(a + b);
    float c = B(w.z * r);
    float abc = B(ab + c);
    float d = B(w.w * s);
    return B(abc + d);
}`;

export const EXACT_SQRT = `uvec2 square48(uint c) {
    uint ch = c >> 12u;
    uint cl = c & 4095u;
    uint mid = 2u * ch * cl;
    uint raw = ((mid & 4095u) << 12u) + cl * cl;
    return uvec2(ch * ch + (mid >> 12u) + (raw >> 24u), raw & 16777215u);
}
bool above(uvec2 a, uvec2 b) {
    return a.x > b.x || (a.x == b.x && a.y > b.y);
}
float exactSqrt(float v) {
    uint bits = floatBitsToUint(v);
    uint e = (bits >> 23u) & 255u;
    if (e == 0u || e == 255u) return sqrt(v);
    uint m = (bits & 8388607u) | 8388608u;
    int ex = int(e) - 150;
    if ((ex & 1) != 0) {
        m <<= 1u;
        ex -= 1;
    }
    int k = m >= 16777216u ? 11 : 12;
    uvec2 r = k == 11 ? uvec2(m >> 2u, (m & 3u) << 22u) : uvec2(m, 0u);
    uint c = uint(sqrt(float(r.x) * 16777216.0 + float(r.y)));
    for (int i = 0; i < 3; i++) if (above(square48(c), r)) c -= 1u;
    for (int i = 0; i < 3; i++) if (!above(square48(c + 1u), r)) c += 1u;
    uvec2 s = square48(c);
    int d = int(r.x - s.x) * 16777216 + (int(r.y) - int(s.y));
    uint q = c + (d > int(c) ? 1u : 0u);
    return float(q) * uintBitsToFloat(uint(ex / 2 - k + 127) << 23u);
}`;

export const GRAY_PASS_BARRIER = "return intBitsToFloat(floatBitsToInt(x) + int(uZero));";

export const GRAY_PASS_BASE = `const uint DEC[256] = uint[256](${glslWords(DECODE_WORDS)});
const uint THR[255] = uint[255](${glslWords(THRESHOLD_WORDS)});
float B(float x) {
    ${GRAY_PASS_BARRIER}
}
float dec(uint k) {
    return uintBitsToFloat(DEC[k]);
}
uint store(float x) {
    uint b = 0u;
    for (int s = 7; s >= 0; s--) {
        uint c = b | (1u << uint(s));
        if (x >= uintBitsToFloat(THR[c - 1u])) b = c;
    }
    return b;
}`;

const GRAY_PASS_COMMON = `${GRAY_PASS_BASE}
${GRAY_PASS_SAMPLER}`;

/** The camera target resampled to the effect's size, through the program, stored; alpha is the program's c'.w (kept at inverse 0, inverted at inverse 1) unless it is drawn straight onto the opaque view. */
export const GRAY_PASS_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uScene;
uniform float uAmount;
uniform float uInverse;
uniform uvec3 uWeights;
uniform uint uZero;
uniform int uFlipHeight;
uniform ivec2 uSourceSize;
uniform vec2 uRatio;
uniform int uOpaque;
out vec4 fragColor;
${GRAY_PASS_COMMON}
${GRAY_PASS_PROGRAM}
void main() {
    vec4 x = program(bilinear(ivec2(gl_FragCoord.xy)));
    fragColor = vec4(dec(store(x.x)), dec(store(x.y)), dec(store(x.z)), uOpaque > 0 ? 1.0 : dec(store(x.w)));
}
`;

/** The copy back to the view (`_BuiltinBlit`): the same resample, stored, written opaque since nothing reads the target's alpha. At 1:1 it is the identity on every byte. */
export const GRAY_COPY_FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uScene;
uniform uint uZero;
uniform int uFlipHeight;
uniform ivec2 uSourceSize;
uniform vec2 uRatio;
out vec4 fragColor;
${GRAY_PASS_COMMON}
void main() {
    vec4 v = bilinear(ivec2(gl_FragCoord.xy));
    fragColor = vec4(dec(store(v.x)), dec(store(v.y)), dec(store(v.z)), 1.0);
}
`;

export interface GrayPassParams {
    amount: number;
    inverse: number;
}

export function storeSearch(x: number): number {
    let b = 0;
    for (let s = 7; s >= 0; s--) {
        const c = b | (1 << s);
        if (x >= THRESHOLD[c - 1]) b = c;
    }
    return b;
}

/** `program` in binary32 on four sampled values, statement by statement, each result stored: red, green, blue and the alpha c'.w. */
export function grayPassValues(t: readonly number[], p: GrayPassParams, weights: readonly number[] = GRAY_WEIGHT_WORDS): [number, number, number, number] {
    const amount = f(p.amount);
    const inverse = f(p.inverse);
    const keep = f(1 - inverse);
    const w0 = asFloat(weights[0]);
    const w1 = asFloat(weights[1]);
    const w2 = asFloat(weights[2]);
    const c0 = f(f(f(1 - t[0]) * inverse) + f(keep * t[0]));
    const c1 = f(f(f(1 - t[1]) * inverse) + f(keep * t[1]));
    const c2 = f(f(f(1 - t[2]) * inverse) + f(keep * t[2]));
    const c3 = f(f(f(1 - t[3]) * inverse) + f(keep * t[3]));
    const g = f(f(f(c0 * w0) + f(c1 * w1)) + f(c2 * w2));
    return [storeSearch(f(f(amount * f(g - c0)) + c0)), storeSearch(f(f(amount * f(g - c1)) + c1)), storeSearch(f(f(amount * f(g - c2)) + c2)), storeSearch(c3)];
}

/** `program` at 1:1 on one stored pixel, the colour bytes; `weights` defaults to the material's words. */
export function grayPassPixel(r: number, gr: number, bl: number, p: GrayPassParams, weights: readonly number[] = GRAY_WEIGHT_WORDS): [number, number, number] {
    const [x, y, z] = grayPassValues([DECODE[r], DECODE[gr], DECODE[bl], 1], p, weights);
    return [x, y, z];
}

/** Every input triple at once, laid out as the GPU check uploads them (index r << 16 | g << 8 | b, RGB interleaved): the per-pixel statements, with each value that depends on fewer than three channels computed once. */
export function grayPassFrame(p: GrayPassParams, out: Uint8Array, weights: readonly number[] = GRAY_WEIGHT_WORDS): Uint8Array {
    const amount = f(p.amount);
    const inverse = f(p.inverse);
    const keep = f(1 - inverse);
    const c = new Float32Array(256);
    const p0 = new Float32Array(256);
    const p1 = new Float32Array(256);
    const p2 = new Float32Array(256);
    for (let k = 0; k < 256; k++) {
        const t = DECODE[k];
        c[k] = f(f(f(1 - t) * inverse) + f(keep * t));
        p0[k] = f(c[k] * asFloat(weights[0]));
        p1[k] = f(c[k] * asFloat(weights[1]));
        p2[k] = f(c[k] * asFloat(weights[2]));
    }
    const q = new Float32Array(65536);
    for (let rg = 0; rg < 65536; rg++) q[rg] = f(p0[rg >> 8] + p1[rg & 255]);
    let o = 0;
    for (let rg = 0; rg < 65536; rg++) {
        const c0 = c[rg >> 8];
        const c1 = c[rg & 255];
        for (let b = 0; b < 256; b++) {
            const c2 = c[b];
            const g = f(q[rg] + p2[b]);
            out[o++] = storeSearch(f(f(amount * f(g - c0)) + c0));
            out[o++] = storeSearch(f(f(amount * f(g - c1)) + c1));
            out[o++] = storeSearch(f(f(amount * f(g - c2)) + c2));
        }
    }
    return out;
}

/** a / b for positive integers, correctly rounded to binary32 (what `fdiv s` gives), in exact integer arithmetic. */
export function div32(a: number, b: number): number {
    let e = 0;
    let num = BigInt(a);
    let den = BigInt(b);
    while (num < den << 23n) {
        num <<= 1n;
        e--;
    }
    while (num >= den << 24n) {
        den <<= 1n;
        e++;
    }
    let q = num / den;
    const twice = 2n * (num - q * den);
    if (twice > den || (twice === den && (q & 1n) === 1n)) q++;
    return Number(q) * 2 ** e;
}

/** `GraphicUtil.AdjustSizeToMaxSize(1920, 1280)`'s cap on the effect targets. */
export const EFFECT_MAX = [1920, 1280] as const;

/** The intermediate a camera effect blits through for a w x h camera target: the binary32 scale min(min(1920 / w, 1), min(1280 / h, 1)), each side `Float2Int` mode 0, (int)(double(scale x side) + 0.5). 1920x1080 at 2560x1440, 1:1 up to 1920x1280. */
export function effectSize(w: number, h: number): [number, number] {
    const sx = Math.min(div32(EFFECT_MAX[0], w), 1);
    const sy = Math.min(div32(EFFECT_MAX[1], h), 1);
    const s = sx < sy ? sx : sy;
    return [Math.trunc(f(s * w) + 0.5), Math.trunc(f(s * h) + 0.5)];
}

/** `MathUtil.Equals`' tolerance: `_ApplyAmountsToMaterial` sends an amount only when it is further than this from the last one sent. */
export const MATERIAL_EQUALS = asFloat(0x3727c5ac);

/** The amount the material holds once the effect is handed `value`; `held` starts at the client's -1. */
export function gateMaterial(held: number, value: number): number {
    const v = f(value);
    return f(Math.abs(v - held)) <= MATERIAL_EQUALS ? held : v;
}

/** One axis of the ruled bilinear filter at destination index i: the lower tap and both weights. */
export function axisOf(s: number): { at: number; frac: number; rest: number } {
    const at = Math.floor(s);
    const frac = f(s - at);
    return { at, frac, rest: f(1 - frac) };
}

export const bilinearAxis = (i: number, ratio: number): { at: number; frac: number; rest: number } => axisOf(f(f(f(i + 0.5) * ratio) - 0.5));

/** A w x h RGBA8 picture, rows from the bottom (GL order). */
export interface Picture {
    w: number;
    h: number;
    data: Uint8Array;
}

export type Axis = ReturnType<typeof axisOf>;

export function sampleWith(src: Picture, ax: Axis, ay: Axis): [number, number, number, number] {
    const w00 = f(ax.rest * ay.rest);
    const w10 = f(ax.frac * ay.rest);
    const w01 = f(ax.rest * ay.frac);
    const w11 = f(ax.frac * ay.frac);
    const x0 = Math.min(src.w - 1, Math.max(0, ax.at));
    const x1 = Math.min(src.w - 1, Math.max(0, ax.at + 1));
    const y0 = Math.min(src.h - 1, Math.max(0, ay.at));
    const y1 = Math.min(src.h - 1, Math.max(0, ay.at + 1));
    const d = src.data;
    const i00 = 4 * (y0 * src.w + x0);
    const i10 = 4 * (y0 * src.w + x1);
    const i01 = 4 * (y1 * src.w + x0);
    const i11 = 4 * (y1 * src.w + x1);
    const out: [number, number, number, number] = [0, 0, 0, 0];
    for (let c = 0; c < 4; c++) out[c] = f(f(f(f(w00 * DECODE[d[i00 + c]]) + f(w10 * DECODE[d[i10 + c]])) + f(w01 * DECODE[d[i01 + c]])) + f(w11 * DECODE[d[i11 + c]]));
    return out;
}

/** The four values the shader's `bilinear` samples at destination (x, y) of a resample to dw x dh, before any store. */
export function bilinearAt(src: Picture, dw: number, dh: number, x: number, y: number): [number, number, number, number] {
    return sampleWith(src, bilinearAxis(x, div32(src.w, dw)), bilinearAxis(y, div32(src.h, dh)));
}

function resample(src: Picture, dw: number, dh: number, each: (v: [number, number, number, number]) => readonly number[]): Picture {
    const cols = Array.from({ length: dw }, (_, x) => bilinearAxis(x, div32(src.w, dw)));
    const ry = div32(src.h, dh);
    const data = new Uint8Array(dw * dh * 4);
    for (let y = 0; y < dh; y++) {
        const ay = bilinearAxis(y, ry);
        for (let x = 0; x < dw; x++) {
            const o = each(sampleWith(src, cols[x], ay));
            const i = 4 * (y * dw + x);
            data[i] = o[0];
            data[i + 1] = o[1];
            data[i + 2] = o[2];
            data[i + 3] = o[3];
        }
    }
    return { w: dw, h: dh, data };
}

/** The effect blit: the camera target resampled to `effectSize` (or 1:1) through the program, as the intermediate stores it, alpha the program's. */
export function grayPassDown(src: Picture, p: GrayPassParams, size: readonly [number, number] = effectSize(src.w, src.h)): Picture {
    return resample(src, size[0], size[1], (v) => grayPassValues(v, p));
}

/** The copy back (`_BuiltinBlit`) to w x h, written opaque. */
export function grayCopyUp(src: Picture, w: number, h: number): Picture {
    return resample(src, w, h, (v) => [storeSearch(v[0]), storeSearch(v[1]), storeSearch(v[2]), 255]);
}

/** What the view shows for a camera target: an opaque copy with no effect running, else the effect blit then the copy back (the blit straight onto the view, opaque, when it runs 1:1). */
export function cameraEffectFrame(src: Picture, p: GrayPassParams | null, fitted = true): Picture {
    if (!p) return grayCopyUp(src, src.w, src.h);
    const mid = grayPassDown(src, p, fitted ? effectSize(src.w, src.h) : [src.w, src.h]);
    if (mid.w !== src.w || mid.h !== src.h) return grayCopyUp(mid, src.w, src.h);
    for (let i = 3; i < mid.data.length; i += 4) mid.data[i] = 255;
    return mid;
}

export type PresentKind = "copy" | "pass" | "resampled";

export interface GrayPass {
    /** Draws the pass 1:1 and opaque over the bound framebuffer at width x height; `flipY` reads source row height - 1 - y for target row y (a PIXI RenderTexture drawn to the screen). */
    draw(source: WebGLTexture, width: number, height: number, p: GrayPassParams, flipY: boolean): void;
    /** Presents a source onto the default framebuffer: an opaque copy with no colour, else the effect blit (through the fitted intermediate when `resample` and the source exceeds it) and the copy back. */
    present(source: WebGLTexture, width: number, height: number, p: GrayPassParams | null, flipY: boolean, resample: boolean): PresentKind;
    dispose(): void;
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
    const sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
    gl.deleteShader(sh);
    return null;
}

function link(gl: WebGL2RenderingContext, frag: string): WebGLProgram | null {
    const vs = compile(gl, gl.VERTEX_SHADER, GRAY_PASS_VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, frag);
    const prog = vs && fs ? gl.createProgram() : null;
    if (prog && vs && fs) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
    }
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    if (prog && !gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        gl.deleteProgram(prog);
        return null;
    }
    return prog;
}

type Locations = Record<"scene" | "zero" | "flip" | "size" | "ratio", WebGLUniformLocation | null>;

/** The pass on a WebGL2 context, or null where the context cannot run it (WebGL1, a lost context, a compile or link failure). */
export function createGrayPass(gl: WebGL2RenderingContext, frag: string = GRAY_PASS_FRAG): GrayPass | null {
    if (typeof WebGL2RenderingContext === "undefined" || !(gl instanceof WebGL2RenderingContext) || gl.isContextLost()) return null;
    const pass = link(gl, frag);
    const copy = pass ? link(gl, GRAY_COPY_FRAG) : null;
    const vao = gl.createVertexArray();
    if (!pass || !copy || !vao) {
        if (pass) gl.deleteProgram(pass);
        if (copy) gl.deleteProgram(copy);
        if (vao) gl.deleteVertexArray(vao);
        return null;
    }
    const where = (prog: WebGLProgram): Locations => ({ scene: gl.getUniformLocation(prog, "uScene"), zero: gl.getUniformLocation(prog, "uZero"), flip: gl.getUniformLocation(prog, "uFlipHeight"), size: gl.getUniformLocation(prog, "uSourceSize"), ratio: gl.getUniformLocation(prog, "uRatio") });
    const passAt = where(pass);
    const copyAt = where(copy);
    const own = { amount: gl.getUniformLocation(pass, "uAmount"), inverse: gl.getUniformLocation(pass, "uInverse"), weights: gl.getUniformLocation(pass, "uWeights"), opaque: gl.getUniformLocation(pass, "uOpaque") };
    let mid: { tex: WebGLTexture | null; fbo: WebGLFramebuffer | null; w: number; h: number } | null = null;
    const run = (prog: WebGLProgram, at: Locations, source: WebGLTexture | null, from: readonly [number, number], to: readonly [number, number], flipY: boolean, set: () => void) => {
        // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's useProgram, not a React hook.
        gl.useProgram(prog);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, source);
        gl.uniform1i(at.scene, 0);
        gl.uniform1ui(at.zero, 0);
        gl.uniform1i(at.flip, flipY ? from[1] : 0);
        gl.uniform2i(at.size, from[0], from[1]);
        gl.uniform2f(at.ratio, div32(from[0], to[0]), div32(from[1], to[1]));
        set();
        gl.viewport(0, 0, to[0], to[1]);
        for (const cap of [gl.BLEND, gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.DITHER, gl.RASTERIZER_DISCARD]) gl.disable(cap);
        gl.colorMask(true, true, true, true);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
    };
    const runPass = (source: WebGLTexture, from: readonly [number, number], to: readonly [number, number], p: GrayPassParams, flipY: boolean, opaque: boolean) =>
        run(pass, passAt, source, from, to, flipY, () => {
            gl.uniform1f(own.amount, f(p.amount));
            gl.uniform1f(own.inverse, f(p.inverse));
            gl.uniform3ui(own.weights, GRAY_WEIGHT_WORDS[0], GRAY_WEIGHT_WORDS[1], GRAY_WEIGHT_WORDS[2]);
            gl.uniform1i(own.opaque, opaque ? 1 : 0);
        });
    const intermediate = (w: number, h: number) => {
        if (!mid) mid = { tex: gl.createTexture(), fbo: gl.createFramebuffer(), w: 0, h: 0 };
        if (mid.w === w && mid.h === h) return mid;
        gl.bindTexture(gl.TEXTURE_2D, mid.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, mid.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mid.tex, 0);
        mid.w = w;
        mid.h = h;
        return mid;
    };
    return {
        draw(source, width, height, p, flipY) {
            runPass(source, [width, height], [width, height], p, flipY, true);
        },
        present(source, width, height, p, flipY, resample) {
            const view = [width, height] as const;
            if (!p) {
                run(copy, copyAt, source, view, view, flipY, () => {});
                return "copy";
            }
            const size = resample ? effectSize(width, height) : view;
            if (size[0] === width && size[1] === height) {
                runPass(source, view, view, p, flipY, true);
                return "pass";
            }
            const m = intermediate(size[0], size[1]);
            gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
            runPass(source, view, size, p, flipY, false);
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            run(copy, copyAt, m.tex, size, view, false, () => {});
            return "resampled";
        },
        dispose() {
            gl.deleteProgram(pass);
            gl.deleteProgram(copy);
            gl.deleteVertexArray(vao);
            if (mid) {
                gl.deleteFramebuffer(mid.fbo);
                gl.deleteTexture(mid.tex);
                mid = null;
            }
        },
    };
}

interface PixiRendererLike {
    gl: WebGL2RenderingContext | WebGLRenderingContext;
    CONTEXT_UID: number;
    reset(): unknown;
}

interface PixiRenderTextureLike {
    baseTexture: { realWidth: number; realHeight: number; _glTextures: Record<number, { texture: WebGLTexture } | undefined> };
}

/** Presents a rendered PIXI RenderTexture through the pass onto the renderer's canvas, then hands PIXI back a state it re-binds from scratch; false when the texture has no GL storage on this context yet. */
export function drawGrayPassFromPixi(renderer: PixiRendererLike, target: PixiRenderTextureLike, pass: GrayPass, p: GrayPassParams | null, resample = false): PresentKind | false {
    const base = target.baseTexture;
    const tex = base._glTextures[renderer.CONTEXT_UID]?.texture;
    if (!tex) return false;
    const gl = renderer.gl;
    const held = (gl.getParameter?.(gl.CURRENT_PROGRAM) ?? null) as WebGLProgram | null;
    const reselect = gl.useProgram?.bind(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const kind = pass.present(tex, base.realWidth, base.realHeight, p, true, resample);
    reselect?.(held);
    renderer.reset();
    return kind;
}
