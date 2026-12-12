/** The camera's Chaos and post-stack blur effects as exact WebGL2 programs and a binary32 model: the dumped fragment programs one rounded operation at a time (`FX_PROGRAMS`, from the dumps), the client's driving values (preset lerp on its Q32.32 fixed point, material constants, the Kawase steps), the ruled bilinear sampler at an arbitrary uv, and the pass chain with its client-order ping-pong through the RGBA8 intermediates. */
import type { PostBlurParams } from "#/lib/story/bgeffect";
import { FX_PROGRAMS, type FxProgramSpec } from "./cameraFxPrograms";
import { FOCUS_PROGRAMS } from "./focusPrograms";
import { asFloat, asWord, axisOf, bilinearAt, DECODE_WORDS, div32, EFFECT_MAX, effectSize, GRAY_WEIGHT_WORDS, type GrayPassParams, grayPassDown, type Picture, sampleWith, storeSearch } from "./grayPass";

const f = Math.fround;

export type Four = [number, number, number, number];
export type Sampler = (u: number, v: number) => Four;

export type FxProgramName = keyof typeof FX_PROGRAMS;
export type FocusProgramName = keyof typeof FOCUS_PROGRAMS;

const WEIGHTS = GRAY_WEIGHT_WORDS.map(asFloat);

/** `texture(_MainTex, uv)` on a stored picture: texel-centre position uv x size - 0.5 in binary32, weights from its fractional part, clamp to edge. */
export function sampleUv(pic: Picture, u: number, v: number): Four {
    return sampleWith(pic, axisOf(f(f(u * pic.w) - 0.5)), axisOf(f(f(v * pic.h) - 0.5)));
}

export const pixelUv = (i: number, size: number): number => f(f(i + 0.5) * f(1 / size));

const luma = (c: ArrayLike<number>): number => f(f(f(c[0] * WEIGHTS[0]) + f(c[1] * WEIGHTS[1])) + f(c[2] * WEIGHTS[2]));

export interface ChaosMaterial {
    chaosOffset: Four;
    chaosOffset2: Four;
    chaosAlpha: number;
    chaosAlpha2: number;
    phase: number;
    weight: number;
    blurSize: number;
    offsetIntensity: number;
    maskRadius: number;
    maskSmoothness: number;
    maskCenter: [number, number];
    addColor: Four;
    addColor2: Four;
}

const words = (...w: number[]): number[] => w.map(asFloat);

export const CHAOS_ASSET = {
    chaosOffset: words(0x3f800000, 0x3f800000, 0xbc23d70a, 0x3c23d70a) as Four,
    chaosOffset2: words(0x3f800000, 0x3f800000, 0x3ca3d70a, 0x3b03126f) as Four,
    chaosAlpha: asFloat(0x3e8bc6a8),
    chaosAlpha2: asFloat(0x3e3b645a),
    phase: asFloat(0x3e0f5c29),
} as const;

/** `AVGShaderProfile`'s chaos presets, the 15 serialized floats in `Convert2Param`'s order: weight, blurSize, colour 1, colour 2, offsetIntensity, maskCenter, maskRadius, maskSmoothness. */
const COLOUR_WORDS = [0, 0x3f0a3d71, 0x3e8a3d71, 0x3f800000, 0, 0x3e21cac1, 0x3f1c28f6, 0x3f800000];
export const CHAOS_PRESET_WORDS: Readonly<Record<string, readonly number[]>> = {
    chaos_none: [0, 0, ...COLOUR_WORDS, 0x3ecccccd, 0x3f000000, 0x3f000000, 0, 0],
    chaos_normal: [0x3f800000, 0x3f8ac083, ...COLOUR_WORDS, 0x3ecccccd, 0x3f000000, 0x3f19999a, 0x3c8b4396, 0x3f000000],
    chaos_hard: [0x3f800000, 0x3fc00000, ...COLOUR_WORDS, 0x3ecccccd, 0x3f000000, 0x3f19999a, 0, 0],
};

/** The client's fixed point: 32 fractional bits in an int64, `FP.op_Implicit(float)` is fcvtzs #32 (truncation), `FP.AsFloat` is scvtf then x 2^-32. */
export const toFixed = (x: number): bigint => BigInt.asIntN(64, BigInt(Math.trunc(f(x) * 4294967296)));
export const fromFixed = (v: bigint): number => f(f(Number(v)) * 2 ** -32);

/** `MathUtil.Lerp(a, b, t)` on FP as the image computes it: a + (b - a) t from 32-bit halves, the low product shifted out. */
export function lerpFixed(a: bigint, b: bigint, t: bigint): bigint {
    const d = BigInt.asIntN(64, b - a);
    const tHi = t >> 32n;
    const dLo = d & 0xffffffffn;
    const dHi = d >> 32n;
    const mid = BigInt.asIntN(64, tHi * dLo + a);
    const hi = BigInt.asIntN(64, dHi * t + mid);
    const lo = BigInt.asUintN(64, (t & 0xffffffffn) * dLo);
    return BigInt.asIntN(64, hi + (lo >> 32n));
}

/** `AVGChaosMatParam.Lerp(amount, from, to)` then `ApplyToMat`: five fields through the fixed point, colours and the mask centre in binary32 at max(amount, 0). */
export function chaosMaterial(from: string, to: string, amount: number): ChaosMaterial {
    const a = CHAOS_PRESET_WORDS[from] ?? CHAOS_PRESET_WORDS.chaos_none;
    const b = CHAOS_PRESET_WORDS[to] ?? CHAOS_PRESET_WORDS.chaos_none;
    const raw = f(amount);
    const t = raw >= 0 ? Math.min(raw, 1) : 0;
    const tf = toFixed(t);
    const field = (i: number) => fromFixed(lerpFixed(toFixed(asFloat(a[i])), toFixed(asFloat(b[i])), tf));
    const k = Math.max(t, 0);
    const mix = (i: number) => {
        const x = asFloat(a[i]);
        return f(x + f(f(asFloat(b[i]) - x) * k));
    };
    return {
        ...CHAOS_ASSET,
        weight: field(0),
        blurSize: field(1),
        offsetIntensity: field(10),
        maskRadius: field(13),
        maskSmoothness: field(14),
        addColor: [mix(2), mix(3), mix(4), mix(5)],
        addColor2: [mix(6), mix(7), mix(8), mix(9)],
        maskCenter: [mix(11), mix(12)],
    };
}

/** `Mathf.SmoothStep(from, to, t)` in the order the image multiplies it, t clamped to [0, 1]: what the amount tween installed by `SmoothStep.Start` evaluates. */
export function smoothStepValue(from: number, to: number, t: number): number {
    const c = t >= 0 ? Math.min(f(t), 1) : 0;
    const w = f(f(c * 3) * c);
    const e = f(f(c * -2) * c);
    const s = f(w + f(c * e));
    return f(f(s * f(to)) + f(f(1 - s) * f(from)));
}

/** sin and cos of the stage clock `t` and of -(t + phase): the four values the program's four calls take, rounded to binary32 from double. */
export function chaosTrig(time: number, phase: number): [number, number, number, number] {
    const t = f(time);
    const tb = f(t + f(phase));
    return [f(Math.sin(t)), f(Math.cos(t)), f(Math.sin(-tb)), f(Math.cos(-tb))];
}

export interface ChaosFrame {
    material: ChaosMaterial;
    time: number;
}

/** The ring mask all three programs share: 0 inside the radius, a smoothstep to 1 over the smoothness (the dump's inverted-twice form). */
export function ringMask(ux: number, uy: number, center: readonly number[], radius: number, smooth: number): number {
    const dx = f(ux - center[0]);
    const dy = f(uy - center[1]);
    const len = f(Math.sqrt(f(f(dx * dx) + f(dy * dy))));
    const q = f(f(1 / smooth) * f(len - radius));
    const m = Math.min(Math.max(q, 0), 1);
    const s = f(f(m * -2) + 3);
    const v = f(f(-s * f(m * m)) + 1);
    return f(1 - Math.max(v, 0));
}

/** `Torappu/PostEffect/Chaos`: two copies of the scene pushed along rotating offsets, each lifted to its colour where darker, laid over at the masked weight. */
export function chaosPixel(m: ChaosMaterial, trig: readonly number[], ux: number, uy: number, tex: Sampler): Four {
    const w = f(ringMask(ux, uy, m.maskCenter, m.maskRadius, m.maskSmoothness) * m.weight);
    const k1 = f(w * m.offsetIntensity);
    const k2 = f(w * m.chaosAlpha2);
    const o = m.chaosOffset;
    const o2 = m.chaosOffset2;
    const sx = f(ux * o[0]);
    const sy = f(uy * o[1]);
    const rot = (s: number, c: number, p: Four): [number, number] => [f(f(p[2] * c) - f(s * p[3])), f(f(p[3] * c) + f(s * p[2]))];
    const [ax, ay] = rot(trig[0], trig[1], o);
    const a = tex(f(f(ax * k1) + sx), f(f(ay * k1) + sy));
    const colA = luma(m.addColor) < luma(a) ? a : m.addColor;
    const a1 = f(w * m.chaosAlpha);
    const keep1 = f(f(-m.chaosAlpha * w) + 1);
    const keep2 = f(f(-m.chaosAlpha2 * w) + 1);
    const base = tex(ux, uy);
    const [bx, by] = rot(trig[2], trig[3], o2);
    const b = tex(f(f(bx * k1) + sx), f(f(by * k1) + sy));
    const colB = luma(m.addColor2) < luma(b) ? b : m.addColor2;
    const out = [0, 1, 2].map((i) => f(f(colB[i] * k2) + f(keep2 * f(f(colA[i] * a1) + f(keep1 * base[i])))));
    return [out[0], out[1], out[2], base[3]];
}

export interface ChaosBlurParams {
    blurSize: number;
    texel: readonly [number, number];
    maskCenter: readonly number[];
    maskRadius: number;
    maskSmoothness: number;
}

const GAUSS = [0.227026999, 0.194594607, 0.121621601, 0.0540539995, 0.0162160005].map(f);

/** The `GaussianBlur` _BLURMASK passes (x: variant 001, y: variant 003): nine taps at blur size x texel x the ring mask, summed in the dump's order. */
function chaosBlurPixel(axis: "x" | "y", p: ChaosBlurParams, ux: number, uy: number, tex: Sampler): Four {
    const m = ringMask(ux, uy, p.maskCenter, p.maskRadius, p.maskSmoothness);
    const sx = axis === "x" ? f(p.blurSize * f(1 * p.texel[0])) : f(f(p.blurSize * p.texel[0]) * 0);
    const sy = axis === "x" ? f(0 * f(p.blurSize * p.texel[1])) : f(f(1 * p.texel[1]) * p.blurSize);
    const unit = axis === "x" ? f(m * sx) : f(sy * m);
    const far = (k: number): [number, number] => (axis === "x" ? [f(unit * k), 0] : [0, f(unit * k)]);
    const back = (v: [number, number]): [number, number] => [f(-v[0]), f(-v[1])];
    const offsets: Array<[number, number]> = [[f(sx * m), f(sy * m)], [0, 0], [f(f(-sx) * m), f(f(-sy) * m)], far(2), back(far(2)), far(3), back(far(3)), far(4), back(far(4))];
    const weights = [GAUSS[1], GAUSS[0], GAUSS[1], GAUSS[2], GAUSS[2], GAUSS[3], GAUSS[3], GAUSS[4], GAUSS[4]];
    let acc: Four | null = null;
    offsets.forEach(([ox, oy], i) => {
        const c = tex(f(ox + ux), f(oy + uy));
        acc = [0, 1, 2, 3].map((k) => (acc ? f(f(c[k] * weights[i]) + acc[k]) : f(c[k] * weights[i]))) as Four;
    });
    return acc as unknown as Four;
}

export const chaosBlurXPixel = (p: ChaosBlurParams, ux: number, uy: number, tex: Sampler): Four => chaosBlurPixel("x", p, ux, uy, tex);
export const chaosBlurYPixel = (p: ChaosBlurParams, ux: number, uy: number, tex: Sampler): Four => chaosBlurPixel("y", p, ux, uy, tex);

export const postCopyPixel = (ux: number, uy: number, tex: Sampler): Four => {
    const c = tex(ux, uy);
    return [c[0], c[1], c[2], 1];
};

/** `HGMobileBlur` pass 1: four taps at +-(texel x settings.y x settings.z x settings.w), a quarter each, summed in the dump's order. */
export function postBoxPixel(settings: readonly number[], texel: readonly [number, number], ux: number, uy: number, tex: Sampler): Four {
    const ox = f(f(f(texel[0] * settings[1]) * settings[2]) * settings[3]);
    const oy = f(f(f(texel[1] * settings[1]) * settings[2]) * settings[3]);
    const tap = (sx: number, sy: number): Four => tex(f(f(sx * ox) + ux), f(f(sy * oy) + uy));
    const q = (c: Four): Four => [f(c[0] * 0.25), f(c[1] * 0.25), f(c[2] * 0.25), f(c[3] * 0.25)];
    const add = (a: Four, b: Four): Four => [f(a[0] + b[0]), f(a[1] + b[1]), f(a[2] + b[2]), f(a[3] + b[3])];
    const a = q(tap(1, -1));
    const b = q(tap(-1, -1));
    const c = q(tap(-1, 1));
    const d = q(tap(1, 1));
    return add(d, add(c, add(b, a)));
}

/** The uber pass's HG_BLUR_MOBILE branch (variant 016, `_LumaInAlpha` 0): the scene plus x (blurred - scene), all four channels, no clamp. */
export function postMixPixel(mix: number, ux: number, uy: number, main: Sampler, blurred: Sampler): Four {
    const a = main(ux, uy);
    const b = blurred(ux, uy);
    return [0, 1, 2, 3].map((i) => f(f(mix * f(f(-a[i]) + b[i])) + a[i])) as Four;
}

/** `HGMobileBlurRenderer.Init`'s five-float step table, one per iteration (the last repeats); inferred: it is the only static float[5] of the metadata holding the Kawase sequence. */
export const HG_BLUR_STEPS: readonly number[] = [0.5, 1.5, 2.5, 2.5, 3.5].map(f);

export const FOCUS_MAX = [480, 480] as const;

export function fitSize(w: number, h: number, max: readonly [number, number] = EFFECT_MAX): [number, number] {
    const sx = Math.min(div32(max[0], w), 1);
    const sy = Math.min(div32(max[1], h), 1);
    const s = sx < sy ? sx : sy;
    return [Math.trunc(f(s * w) + 0.5), Math.trunc(f(s * h) + 0.5)];
}

export const focusSize = (w: number, h: number): [number, number] => fitSize(w, h, FOCUS_MAX);

const BLUR_TAPS = [
    [0.0205000006, 0],
    [0.0855000019, 0],
    [0.231999993, 0],
    [0.324000001, 1],
    [0.231999993, 0],
    [0.0855000019, 0],
    [0.0205000006, 0],
].map(([w, a]) => [f(w), a] as const);

export const BLUR_WEIGHT_VALUES: readonly number[] = [...new Set(BLUR_TAPS.map(([w]) => w))].sort((x, y) => x - y);

/** `MobileBlur` pass 0: four taps (+1, +1), (-0.5, -0.5), (+0.5, -0.5), (-0.5, +0.5) texels, summed in that order and scaled by a quarter. */
export function focusDownPixel(texel: readonly [number, number], ux: number, uy: number, tex: Sampler): Four {
    const xs = f(f(texel[0] * -0.5) + ux);
    const ys = f(f(texel[1] * -0.5) + uy);
    const t = [tex(f(ux + texel[0]), f(uy + texel[1])), tex(xs, ys), tex(f(f(texel[0] * 0.5) + ux), ys), tex(xs, f(f(texel[1] * 0.5) + uy))];
    return [0, 1, 2, 3].map((k) => f(f(f(f(t[0][k] + t[1][k]) + t[2][k]) + t[3][k]) * 0.25)) as Four;
}

/** `MobileBlur` passes 1 (vertical) and 2 (horizontal): seven taps from -3 steps, the step `_Parameter.x` texels, the position accumulated by addition as the loop does, alpha taken from the centre tap. */
export function focusBlurPixel(axis: "v" | "h", texel: readonly [number, number], param: number, ux: number, uy: number, tex: Sampler): Four {
    const p = f(param);
    const a = axis === "v" ? f(p * texel[0]) : f(1 * texel[0]);
    const b = axis === "v" ? f(1 * texel[1]) : f(p * texel[1]);
    const ox = axis === "v" ? f(0 * a) : f(p * a);
    const oy = axis === "v" ? f(p * b) : f(0 * b);
    let px = f(f(-ox * 3) + ux);
    let py = f(f(-oy * 3) + uy);
    const acc: Four = [0, 0, 0, 0];
    BLUR_TAPS.forEach(([w, wa], i) => {
        const c = tex(px, py);
        for (let k = 0; k < 4; k++) acc[k] = f(f(c[k] * (k === 3 ? wa : w)) + acc[k]);
        if (i < BLUR_TAPS.length - 1) {
            px = f(px + ox);
            py = f(py + oy);
        }
    });
    return acc;
}

/** `Blend-Blit` with the ghost material (src factor 8 OneMinusDstAlpha, dst factor 7 DstAlpha, alpha 0 and 1) over the stored destination: rgb = s (1 - d.a) + d d.a, alpha = d.a, each product and the sum rounded to binary32. */
export function focusGhostPixel(s: ArrayLike<number>, d: ArrayLike<number>): Four {
    const keep = f(1 - d[3]);
    const rgb = [0, 1, 2].map((k) => f(f(s[k] * keep) + f(d[k] * d[3])));
    return [rgb[0], rgb[1], rgb[2], f(f(s[3] * 0) + f(d[3] * 1))];
}

export type BufferId = "cam" | "camB" | "dft" | "s0" | "s1" | "r0" | "r1" | "d0" | "d1" | "d2" | "g0" | "view";

export interface FxOp {
    kind: "gray" | "copy" | "chaos" | "chaosX" | "chaosY" | "postCopy" | "postBox" | "postMix" | "focusDown" | "focusV" | "focusH" | "ghost";
    /** The grey material's own strength where the op is not the camera colour: the focus copy runs it at full strength. */
    colour?: GrayPassParams;
    src: BufferId;
    src2?: BufferId;
    dst: BufferId;
    /** Writes the view: alpha 1. */
    opaque: boolean;
    settings?: readonly number[];
}

export interface FocusFrame {
    colour: 0 | 1 | 2;
    blur: boolean;
}

export interface CameraFx {
    colour: GrayPassParams | null;
    chaos: ChaosFrame | null;
    post: PostBlurParams | null;
    focus?: FocusFrame | null;
}

export const NO_FX: CameraFx = { colour: null, chaos: null, post: null };

export interface FxPlan {
    ops: FxOp[];
    sizes: Record<BufferId, readonly [number, number]>;
}

export const postTargetSize = (w: number, h: number, down: number): [number, number] => [Math.max(1, Math.trunc(w / down)), Math.max(1, Math.trunc(h / down))];

/** The effect list in the client's order (chaos, grayscale), each Blit ping-ponging camera target / SCRN_DFT as `_RebuildCommandBuffer` does, then the post stack; every buffer an RGBA8 texture. */
export function planFx(w: number, h: number, fx: CameraFx, mid: readonly [number, number] = effectSize(w, h), ds: readonly [number, number] = focusSize(w, h)): FxPlan {
    const ops: FxOp[] = [];
    const post = fx.post;
    const camOut: BufferId = post ? "camB" : "view";
    const r = post ? postTargetSize(w, h, post.down) : ([1, 1] as const);
    const sizes: Record<BufferId, readonly [number, number]> = { cam: [w, h], camB: [w, h], view: [w, h], dft: mid, s0: mid, s1: mid, r0: r, r1: r, d0: ds, d1: ds, d2: ds, g0: [w, h] };
    const stages: Array<"focus" | "chaos" | "gray"> = [...(fx.focus ? (["focus"] as const) : []), ...(fx.chaos ? (["chaos"] as const) : []), ...(fx.colour ? (["gray"] as const) : [])];
    let cam: BufferId = "cam";
    let dftLast = false;
    stages.forEach((stage, i) => {
        const last = i === stages.length - 1;
        const even = i % 2 === 0;
        const src: BufferId = even ? cam : "dft";
        const elide = even && last && mid[0] === w && mid[1] === h;
        const wanted: BufferId = even && !elide ? "dft" : last ? camOut : "camB";
        const dst: BufferId = wanted === src ? "dft" : wanted;
        const opaque = dst === "view";
        if (stage === "focus") {
            sizes.g0 = sizes[dst];
            ops.push(...focusOps(fx.focus as FocusFrame, src, dst, opaque));
        } else if (stage === "gray") ops.push({ kind: "gray", src, dst, opaque });
        else {
            ops.push({ kind: "chaos", src, dst: "s0", opaque: false });
            ops.push({ kind: "chaosX", src: "s0", dst: "s1", opaque: false });
            ops.push({ kind: "chaosY", src: "s1", dst, opaque });
        }
        dftLast = dst === "dft";
        if (dst !== "dft") cam = dst;
    });
    if (dftLast) {
        ops.push({ kind: "copy", src: "dft", dst: camOut, opaque: camOut === "view" });
        cam = camOut;
    }
    if (post) {
        ops.push({ kind: "postCopy", src: cam, dst: "r0", opaque: false });
        let from: BufferId = "r0";
        if (post.rest > 0) {
            for (let i = 0; i < post.iterations; i++) {
                const to: BufferId = from === "r0" ? "r1" : "r0";
                ops.push({ kind: "postBox", src: from, dst: to, opaque: false, settings: [post.mix, HG_BLUR_STEPS[Math.min(i, 4)], post.spread, post.rest] });
                from = to;
            }
        }
        ops.push({ kind: "postMix", src: cam, src2: from, dst: "view", opaque: true, settings: [post.mix] });
    }
    return { ops, sizes };
}

/** `AVGSceneFocusOut.Render`: the downsample, the grey or inverse on the copy at full strength, the two blur passes, the plain copy of the source and the ghost blend of the blurred copy over it (`_SimpleColorRender` when the blur is off). */
function focusOps(focus: FocusFrame, src: BufferId, dst: BufferId, opaque: boolean): FxOp[] {
    const colour: GrayPassParams | undefined = focus.colour === 0 ? undefined : { amount: focus.colour === 1 ? 1 : 0, inverse: focus.colour === 2 ? 1 : 0 };
    if (focus.blur) {
        const ops: FxOp[] = [{ kind: "focusDown", src, dst: "d0", opaque: false }];
        if (colour) ops.push({ kind: "gray", src: "d0", dst: "d2", opaque: false, colour });
        ops.push({ kind: "focusV", src: colour ? "d2" : "d0", dst: "d1", opaque: false, settings: [1] }, { kind: "focusH", src: "d1", dst: "d0", opaque: false, settings: [1] }, { kind: "copy", src, dst: "g0", opaque: false }, { kind: "ghost", src: "d0", src2: "g0", dst, opaque });
        return ops;
    }
    if (colour)
        return [
            { kind: "copy", src, dst: "g0", opaque: false },
            { kind: "gray", src, dst: "s0", opaque: false, colour },
            { kind: "ghost", src: "s0", src2: "g0", dst, opaque },
        ];
    return [{ kind: "copy", src, dst, opaque }];
}

export const texelOf = (size: readonly [number, number]): [number, number] => [f(1 / size[0]), f(1 / size[1])];

function blitPicture(w: number, h: number, each: (ux: number, uy: number) => Four, opaque: boolean): Picture {
    const data = new Uint8Array(w * h * 4);
    const cols = Array.from({ length: w }, (_, x) => pixelUv(x, w));
    for (let y = 0; y < h; y++) {
        const uy = pixelUv(y, h);
        for (let x = 0; x < w; x++) {
            const v = each(cols[x], uy);
            const i = 4 * (y * w + x);
            data[i] = storeSearch(v[0]);
            data[i + 1] = storeSearch(v[1]);
            data[i + 2] = storeSearch(v[2]);
            data[i + 3] = opaque ? 255 : storeSearch(v[3]);
        }
    }
    return { w, h, data };
}

export function runOp(op: FxOp, plan: FxPlan, fx: CameraFx, bufs: Partial<Record<BufferId, Picture>>): Picture {
    const [dw, dh] = plan.sizes[op.dst];
    const a = bufs[op.src] as Picture;
    const texA: Sampler = (u, v) => sampleUv(a, u, v);
    const chaos = fx.chaos;
    const mask = chaos ? { maskCenter: chaos.material.maskCenter, maskRadius: chaos.material.maskRadius, maskSmoothness: chaos.material.maskSmoothness, blurSize: chaos.material.blurSize } : null;
    switch (op.kind) {
        case "gray":
            return finishOpaque(grayPassDown(a, (op.colour ?? fx.colour) as GrayPassParams, [dw, dh]), op.opaque);
        case "focusDown": {
            const t = texelOf([a.w, a.h]);
            return blitPicture(dw, dh, (ux, uy) => focusDownPixel(t, ux, uy, texA), op.opaque);
        }
        case "focusV":
        case "focusH": {
            const t = texelOf([a.w, a.h]);
            const axis = op.kind === "focusV" ? "v" : "h";
            return blitPicture(dw, dh, (ux, uy) => focusBlurPixel(axis, t, (op.settings as readonly number[])[0], ux, uy, texA), op.opaque);
        }
        case "ghost": {
            const b = bufs[op.src2 as BufferId] as Picture;
            return blitPicture(dw, dh, (ux, uy) => focusGhostPixel(texA(ux, uy), decodeAt(b, ux, uy, dw, dh)), op.opaque);
        }
        case "copy":
            return finishOpaque(copyKeep(a, dw, dh), op.opaque);
        case "chaos": {
            const trig = chaosTrig((chaos as ChaosFrame).time, (chaos as ChaosFrame).material.phase);
            return blitPicture(dw, dh, (ux, uy) => chaosPixel((chaos as ChaosFrame).material, trig, ux, uy, texA), op.opaque);
        }
        case "chaosX":
        case "chaosY": {
            const p: ChaosBlurParams = { ...(mask as NonNullable<typeof mask>), texel: texelOf([a.w, a.h]) };
            const px = op.kind === "chaosX" ? chaosBlurXPixel : chaosBlurYPixel;
            return blitPicture(dw, dh, (ux, uy) => px(p, ux, uy, texA), op.opaque);
        }
        case "postCopy":
            return blitPicture(dw, dh, (ux, uy) => postCopyPixel(ux, uy, texA), op.opaque);
        case "postBox": {
            const t = texelOf([a.w, a.h]);
            const s = op.settings as readonly number[];
            return blitPicture(dw, dh, (ux, uy) => postBoxPixel(s, t, ux, uy, texA), op.opaque);
        }
        case "postMix": {
            const b = bufs[op.src2 as BufferId] as Picture;
            const s = op.settings as readonly number[];
            return blitPicture(dw, dh, (ux, uy) => postMixPixel(s[0], ux, uy, texA, (u, v) => sampleUv(b, u, v)), op.opaque);
        }
    }
}

const DECODE = Array.from(DECODE_WORDS, asFloat);

function decodeAt(b: Picture, ux: number, uy: number, dw: number, dh: number): Four {
    const x = Math.min(dw - 1, Math.max(0, Math.floor(f(ux * dw))));
    const y = Math.min(dh - 1, Math.max(0, Math.floor(f(uy * dh))));
    const i = 4 * (y * b.w + x);
    return [DECODE[b.data[i]], DECODE[b.data[i + 1]], DECODE[b.data[i + 2]], DECODE[b.data[i + 3]]];
}

function finishOpaque(p: Picture, opaque: boolean): Picture {
    if (opaque) for (let i = 3; i < p.data.length; i += 4) p.data[i] = 255;
    return p;
}

/** The ruled resample copy (`_BuiltinBlit`) with the stored alpha kept, as an intermediate hand-over does. */
function copyKeep(src: Picture, w: number, h: number): Picture {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const v = bilinearAt(src, w, h, x, y);
            for (let c = 0; c < 4; c++) data[4 * (y * w + x) + c] = storeSearch(v[c]);
        }
    return { w, h, data };
}

export function cameraFxFrame(src: Picture, fx: CameraFx, mid?: readonly [number, number], ds?: readonly [number, number]): Picture {
    const plan = planFx(src.w, src.h, fx, mid, ds);
    const bufs: Partial<Record<BufferId, Picture>> = { cam: src };
    for (const op of plan.ops) bufs[op.dst] = runOp(op, plan, fx, bufs);
    return bufs.view as Picture;
}

export function programText(spec: FxProgramSpec): string {
    return spec.body;
}

export { asWord, FOCUS_PROGRAMS, FX_PROGRAMS };
