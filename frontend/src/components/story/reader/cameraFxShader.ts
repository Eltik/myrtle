/** The GLSL ES 3.00 sources of the camera-effect programs: the dumped statements (`FX_PROGRAMS`) in the barrier-wrapped binary32 form of `grayPass.ts`, a ruled bilinear `texture()` at an arbitrary uv, the 8-bit store, and the uniform values each program takes. */
import { BLUR_WEIGHT_VALUES, type ChaosFrame, type ChaosMaterial, chaosTrig, type FocusProgramName, type FxOp, type FxPlan, type FxProgramName, texelOf } from "./cameraFx";
import { FX_PROGRAMS, type FxProgramSpec } from "./cameraFxPrograms";
import { FOCUS_PROGRAMS } from "./focusPrograms";
import { CORNER_TEXT, EXACT_SQRT, GRAY_COPY_FRAG, GRAY_PASS_BASE, GRAY_PASS_VERT } from "./grayPass";

export { CORNER_TEXT, EXACT_SQRT };

export const FX_VERT = GRAY_PASS_VERT;

const PROGRAMS = { ...FX_PROGRAMS, ...FOCUS_PROGRAMS } as const satisfies Record<string, FxProgramSpec>;

const sampler = (n: "A" | "B"): string => `vec4 texel${n}(int x, int y) {
    ivec2 at = clamp(ivec2(x, y), ivec2(0), uSize${n} - 1);
    if (uFlip${n} > 0) at.y = uFlip${n} - 1 - at.y;
    uvec4 k = uvec4(round(texelFetch(uScene${n}, at, 0) * 255.0));
    return vec4(dec(k.x), dec(k.y), dec(k.z), dec(k.w));
}
vec4 sample${n}(vec2 uv) {
    float px = B(uv.x * float(uSize${n}.x));
    float py = B(uv.y * float(uSize${n}.y));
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
    vec4 t00 = texel${n}(x0, y0);
    vec4 t10 = texel${n}(x0 + 1, y0);
    vec4 t01 = texel${n}(x0, y0 + 1);
    vec4 t11 = texel${n}(x0 + 1, y0 + 1);
    return vec4(corner(w, t00.x, t10.x, t01.x, t11.x), corner(w, t00.y, t10.y, t01.y, t11.y), corner(w, t00.z, t10.z, t01.z, t11.z), corner(w, t00.w, t10.w, t01.w, t11.w));
}`;

const FX_BASE = GRAY_PASS_BASE.replace(/^const uint DEC\[256\][^\n]*\nconst uint THR\[255\][^\n]*\n/, "uniform uint DEC[256];\nuniform uint THR[255];\n");

export const FX_SAMPLER_A = sampler("A");
export const FX_SAMPLER_B = sampler("B");

/** Samples each program draws per pixel: its two textures A (and B), dst uv from the pixel centre, the 8-bit store with alpha 1 on the view. */
export function fxFragment(name: FxProgramName | FocusProgramName): string {
    const spec: FxProgramSpec = PROGRAMS[name];
    const trig = spec.body.includes("uTrig");
    const sqrtUsed = spec.body.includes("sqrt(");
    return `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uSceneA;
uniform ivec2 uSizeA;
uniform int uFlipA;
${spec.second ? "uniform highp sampler2D uSceneB;\nuniform ivec2 uSizeB;\nuniform int uFlipB;\n" : ""}uniform vec2 uInvDst;
uniform uint uZero;
uniform int uOpaque;
${trig ? "uniform vec4 uTrig;\n" : ""}${spec.uniforms.map((u) => `uniform float ${u};`).join("\n")}
out vec4 fragColor;
${FX_BASE}
${CORNER_TEXT}
${FX_SAMPLER_A}
${spec.second ? `${FX_SAMPLER_B}\n` : ""}${sqrtUsed ? `${EXACT_SQRT}\n#define sqrt exactSqrt\n` : ""}vec4 program(float ux, float uy) {
${spec.body}
    return vec4(${spec.out.join(", ")});
}
void main() {
    ivec2 at = ivec2(gl_FragCoord.xy);
    float cx = B(float(at.x) + 0.5);
    float cy = B(float(at.y) + 0.5);
    float ux = B(cx * uInvDst.x);
    float uy = B(cy * uInvDst.y);
    vec4 x = program(ux, uy);
    fragColor = vec4(dec(store(x.x)), dec(store(x.y)), dec(store(x.z)), uOpaque > 0 ? 1.0 : dec(store(x.w)));
}
`;
}

/** The `_BuiltinBlit` copy of `grayPass.ts` with the stored alpha kept: a hand-over between intermediates. */
export const CAMERA_BLIT_FRAG = GRAY_COPY_FRAG.replace("dec(store(v.z)), 1.0);", "dec(store(v.z)), dec(store(v.w)));");

type Values = Record<string, number>;

export const rcp = (x: number): number => Math.fround(1 / x);

const comps = (name: string, v: readonly number[]): Values => Object.fromEntries(v.map((x, i) => [`${name}_${"xyzw"[i]}`, x]));

export function chaosValues(frame: ChaosFrame): Values {
    const m: ChaosMaterial = frame.material;
    return {
        ...comps("uAddColor", m.addColor),
        ...comps("uAddColor2", m.addColor2),
        ...comps("uChaosOffset", m.chaosOffset),
        ...comps("uChaosOffset2", m.chaosOffset2),
        ...comps("uMaskCenter", m.maskCenter),
        uChaosAlpha: m.chaosAlpha,
        uChaosAlpha2: m.chaosAlpha2,
        uPhase: m.phase,
        uWeight: m.weight,
        uOffsetIntensity: m.offsetIntensity,
        uMaskRadius: m.maskRadius,
        uMaskSmoothness: m.maskSmoothness,
        uTime_y: Math.fround(frame.time),
    };
}

export const chaosTrigValues = (frame: ChaosFrame): [number, number, number, number] => chaosTrig(frame.time, frame.material.phase);

/** The uniforms of one op's fragment program by the dump's scalar names, from the plan's sizes and the standing effects. */
export function opValues(op: FxOp, plan: FxPlan, frame: ChaosFrame | null): Values {
    const texel = texelOf(plan.sizes[op.src]);
    const size = plan.sizes[op.src];
    const ts = comps("uMainTex_TexelSize", [texel[0], texel[1], size[0], size[1]]);
    const settings = op.settings ?? [];
    switch (op.kind) {
        case "chaos":
            return { ...chaosValues(frame as ChaosFrame), uRcpMaskSmoothness: rcp((frame as ChaosFrame).material.maskSmoothness) };
        case "chaosX":
        case "chaosY": {
            const m = (frame as ChaosFrame).material;
            return { ...ts, ...comps("uMaskCenter", m.maskCenter), uBlurSize: m.blurSize, uMaskRadius: m.maskRadius, uRcpMaskSmoothness: rcp(m.maskSmoothness) };
        }
        case "postBox":
            return { ...ts, ...comps("uHGMobileBlurSettings", settings) };
        case "postMix":
            return comps("uHGMobileBlurSettings", settings);
        case "focusDown":
            return comps("uTexel", texel);
        case "focusV":
        case "focusH":
            return { ...comps("uTexel", texel), uParameter_x: settings[0], ...Object.fromEntries(BLUR_WEIGHT_VALUES.map((w, i) => [`uW_${i}`, w])) };
        default:
            return {};
    }
}
