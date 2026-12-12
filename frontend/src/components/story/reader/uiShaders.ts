/** UGUI programs, ported from their GLES3 variants operation by operation; each writes what its client program writes. The rig uploads its textures bottom-up, Unity's row order, so its programs sample at the program's own texcoords. */

export const UI_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
attribute vec2 aRoot;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
varying vec2 vUV;
varying vec4 vColor;
varying vec2 vRoot;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
    vColor = aColor;
    vRoot = aRoot;
}
`;

/** The vertex stage of the rig's ported programs: the vertex colour times the program's vertex-stage colour (`_TintColor`, `_Color`, or white where the program reads the colour as it comes), and `UNITY_UI_CLIP_RECT`'s per-vertex term `(2 pos - clamp(xy)) - clamp(zw)`. */
export const UI_PROGRAM_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
attribute vec2 aRoot;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec4 uVertexColor;
uniform vec4 uClip;
varying vec2 vUV;
varying vec4 vColor;
varying vec2 vRoot;
varying vec2 vClip;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
    vColor = aColor * uVertexColor;
    vRoot = aRoot;
    vec4 r = min(max(uClip, vec4(-2e+10)), vec4(2e+10));
    vClip = (aRoot * 2.0 - r.xy) - r.zw;
}
`;

const HEAD = `
precision highp float;
varying vec2 vUV;
varying vec4 vColor;
varying vec2 vRoot;
uniform vec4 uClip;
uniform float uClipOn;
float clipStep() {
    if (uClipOn < 0.5) return 1.0;
    vec2 m = step(vRoot, uClip.zw) * step(uClip.xy, vRoot);
    return m.y * m.x;
}
`;

const RAMP = `
varying vec2 vClip;
uniform vec2 uClipK;
float clipRamp() {
    if (uClipOn < 0.5) return 1.0;
    vec2 m = clamp(((uClip.zw - uClip.xy) - abs(vClip)) * uClipK, 0.0, 1.0);
    return m.y * m.x;
}
`;

/** This client's built-in `UI/Default` (Blend One OneMinusSrcAlpha): the vertex alpha rounded to a byte, `colour x (tex + _TextureSampleAdd)`, premultiplied, the clip ramp on the alpha. The sample-add is zero for an RGBA texture; an Alpha8 sprite decodes to white RGB, which is the add. */
export const UI_DEFAULT_FRAG = `${HEAD}${RAMP}
uniform sampler2D uMain;
void main() {
    vec4 c = vec4(vColor.xyz, floor(vColor.w * 255.0 + 0.5) * 0.00392156886) * texture2D(uMain, vUV);
    float a = clipRamp() * c.w;
    gl_FragColor = clamp(vec4(c.xyz * a, a), 0.0, 1.0);
}
`;

/** `Torappu/UI/UI-Fx-Common` with its `UNITY_UI_CLIP_RECT` ramp (factor 1 off the clip) and `UNITY_UI_ALPHACLIP` variants; writes straight colour. */
export const UI_FX_COMMON_FRAG = `${HEAD}${RAMP}
uniform sampler2D uMain;
uniform sampler2D uBase;
uniform sampler2D uDistTex;
uniform sampler2D uD1;
uniform sampler2D uD2;
uniform sampler2D uMask;
uniform float uTime;
uniform vec4 uBaseST;
uniform vec2 uBaseSpeed;
uniform vec4 uColor;
uniform float uRgbCtrl;
uniform float uBaseCh;
uniform float uIntensity;
uniform float uClampV;
uniform float uDistortion;
uniform vec4 uDistST;
uniform vec2 uDistI;
uniform float uDistDir;
uniform vec2 uDistSpeed;
uniform float uDissolve;
uniform vec4 uD1ST;
uniform vec4 uD1P;
uniform vec4 uD2ST;
uniform vec4 uD2P;
uniform vec4 uDissSpeed;
uniform float uMaskOn;
uniform vec4 uMaskST;
uniform float uMaskInv;
uniform float uAlphaClip;
float dissolveMask(sampler2D s, vec2 uv, vec4 p, float vc) {
    vec2 m = texture2D(s, uv).xw;
    float k = m.y * m.x;
    k = p.z * (k * -2.0 + 1.0) + k;
    float thr = uRgbCtrl * ((vc * 2.0 - 1.0) - p.x) + p.x;
    k = clamp((k - thr) * (1.0 / p.y), 0.0, 1.0);
    return k * k * (3.0 - 2.0 * k);
}
void main() {
    vec2 uv = vUV;
    float n = 0.0;
    vec2 uvd = uv;
    if (uDistortion > 0.0) {
        n = texture2D(uDistTex, uv * uDistST.xy + uTime * uDistSpeed + uDistST.zw).x;
        n = uDistDir == 1.0 ? n * 2.0 - 1.0 : n;
        n = uRgbCtrl * (n * vColor.x - n) + n;
        uvd = uDistI * n + uv;
    }
    vec2 b = uBaseSpeed * uTime + (uvd * uBaseST.xy + uBaseST.zw);
    b.y = uClampV > 0.0 ? clamp(b.y, 0.0, 1.0) : b.y;
    vec4 m = texture2D(uMain, b);
    vec4 bt = texture2D(uBase, b);
    vec4 c = uBaseCh == 1.0 ? vec4(m.x * bt.x) : m * bt;
    float a = c.w * vColor.w;
    if (uDissolve > 0.0) {
        vec2 dw = uDistI * n + uv;
        vec2 u1 = (uD1P.w > 0.0 ? dw : uv) * uD1ST.xy + uD1ST.zw + uDissSpeed.xy * uTime;
        vec2 u2 = (uD2P.w > 0.0 ? dw : uv) * uD2ST.xy + uD2ST.zw + uDissSpeed.zw * uTime;
        a = a * dissolveMask(uD1, u1, uD1P, vColor.y) * dissolveMask(uD2, u2, uD2P, vColor.z);
    }
    if (uMaskOn > 0.0) {
        float k = texture2D(uMask, uv * uMaskST.xy + uMaskST.zw).w;
        a = (uMaskInv * (k * -2.0 + 1.0) + k) * a;
    }
    a = clipRamp() * a;
    if (uAlphaClip > 0.5 && a - 0.001 < 0.0) discard;
    vec3 vc = uRgbCtrl * (1.0 - vColor.xyz) + vColor.xyz;
    gl_FragColor = clamp(vec4(vc * (c.xyz * uColor.xyz) * uIntensity, a * uIntensity), 0.0, 1.0);
}
`;

/** `Torappu/UI/AlphaBlend`: the texel times the vertex colour (already times `_TintColor`), doubled, the clip step on the alpha; texels under 1/1000 alpha are discarded. Writes straight colour. */
export const UI_ALPHA_BLEND_FRAG = `${HEAD}
uniform sampler2D uMain;
void main() {
    vec4 c = texture2D(uMain, vUV) * vColor;
    float a = c.w * clipStep();
    if (a - 0.001 < 0.0) discard;
    gl_FragColor = clamp(vec4(c.xyz + c.xyz, a), 0.0, 1.0);
}
`;

/** `Torappu/UI/BlendMode/AdvanceUnityBlend`'s plain variant (the vertex colour already times `_Color`, `_TextureSampleAdd` zero): the texel times the colour, straight, no discard and no clip, under Blend OneMinusDstColor One, which never reads the alpha. */
export const UI_ADVANCE_BLEND_FRAG = `${HEAD}
uniform sampler2D uMain;
void main() {
    gl_FragColor = texture2D(uMain, vUV) * vColor;
}
`;

/** `Torappu/UI/Disturb/DisturbDissolve-CustomDirection` (the vertex colour already times `_Color`), with its `UNITY_UI_CLIP_RECT` step and `UNITY_UI_ALPHACLIP` variants; writes straight colour. */
export const UI_DISTURB_DISSOLVE_FRAG = `${HEAD}
uniform sampler2D uMain;
uniform sampler2D uDisturb;
uniform sampler2D uDisturbMask;
uniform sampler2D uParticle;
uniform sampler2D uDissMask;
uniform sampler2D uDissTex;
uniform float uTime;
uniform float uRgbCtrl;
uniform vec4 uPartST;
uniform vec2 uDistSpeed;
uniform vec4 uDistST;
uniform float uDistI;
uniform float uDistMode;
uniform vec4 uDistMaskST;
uniform vec4 uMainColor;
uniform float uSoft;
uniform vec4 uDMaskST;
uniform float uDMaskRot;
uniform vec2 uDissSpeed;
uniform vec4 uDissST;
uniform float uDissI;
uniform float uMainI;
uniform float uAlphaClip;
void main() {
    vec4 col = vColor;
    vec2 uv = vUV;
    vec2 m = uv * uDMaskST.xy + uDMaskST.zw - 0.5;
    float r = uDMaskRot * 0.0174532924;
    float s = sin(r);
    float c = cos(r);
    vec2 dm = texture2D(uDissMask, vec2(dot(m, vec2(c, s)), dot(m, vec2(-s, c))) + 0.5).xw;
    float k = dm.y * dm.x;
    float n = texture2D(uDisturb, uTime * uDistSpeed + (uv * uDistST.xy + uDistST.zw)).x;
    n = (n - 0.5) + (n - 0.5);
    vec2 d = vec2(n * uDistI) * 0.100000001 + (uv * uDissST.xy + uDissST.zw);
    d = uDistMode * (uv - d) + d;
    d = uTime * uDissSpeed + d;
    vec2 dt = texture2D(uDissTex, d).xw;
    k = clamp(dt.y * dt.x * k, 0.0, 1.0);
    vec2 inv = 1.0 - col.xy;
    float e = uRgbCtrl * (uDissI - inv.y) + inv.y;
    float edge = (e * (1.04999995 - uSoft) + uSoft * 0.5) * -1.04999995 + 0.549999952;
    k = (edge * 2.0 + k - uSoft) * (1.0 / (uSoft * -2.0 + 1.0));
    k = clamp(k, 0.0, 1.0);
    k = k * k * (k * -2.0 + 3.0);
    float g = (uRgbCtrl * (1.0 - inv.x) + inv.x) * uDistI;
    vec2 pu = uv * uPartST.xy + uPartST.zw;
    vec2 p = vec2(n * g) * 0.100000001 + uv - pu;
    p = texture2D(uDisturbMask, uv * uDistMaskST.xy + uDistMaskST.zw).x * p + pu;
    vec4 t = texture2D(uMain, p) * texture2D(uParticle, p);
    vec3 rgb = t.xyz * (uRgbCtrl * (col.xyz - 1.0) + 1.0) * uMainColor.xyz * uMainI;
    float a = k * (t.w * col.w * uMainColor.w) * uMainI * clipStep();
    if (uAlphaClip > 0.5 && a - 0.001 < 0.0) discard;
    gl_FragColor = clamp(vec4(rgb, a), 0.0, 1.0);
}
`;

/** `Torappu/UI/Disturb(CustomData)`'s vertex stage, the same in all eight compiled variants: the colour as it comes, and per vertex each map's `uv x ST + offset` plus `fract(_Time.y x speed)`, `_WeightTex` unscrolled. `_HG_UV_ROTATION` is a script's (`FxUVRotation`) and reads 0 without one, so no map turns. */
export const UI_DISTURB_CUSTOM_VERT = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
attribute vec2 aRoot;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform float uTime;
uniform vec4 uMainST;
uniform vec2 uMainSpeed;
uniform vec4 uDissST;
uniform vec2 uDissSpeed;
uniform vec4 uDistST;
uniform vec2 uDistSpeed;
uniform vec4 uWeightST;
varying vec2 vUV;
varying vec4 vColor;
varying vec2 vRoot;
varying vec4 vMainDiss;
varying vec4 vWeightDist;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
    vColor = aColor;
    vRoot = aRoot;
    vMainDiss.xy = fract(uTime * uMainSpeed) + (aUV * uMainST.xy + uMainST.zw);
    vMainDiss.zw = fract(uTime * uDissSpeed) + (aUV * uDissST.xy + uDissST.zw);
    vWeightDist.zw = fract(uTime * uDistSpeed) + (aUV * uDistST.xy + uDistST.zw);
    vWeightDist.xy = aUV * uWeightST.xy + uWeightST.zw;
}
`;

/** `Torappu/UI/Disturb(CustomData)`: the weighted disturb offset into `_MainTex` and (by `_DisturbInfluenceDissolveUV`) `_DissolveTex`, the dissolve border step through `roundEven`, the colour doubled, discarding under 1/1000 in every variant; the custom-data terms are the zeros its vertex stage writes. Writes straight colour. */
export const UI_DISTURB_CUSTOM_FRAG = `${HEAD}
uniform sampler2D uMain;
uniform sampler2D uWeight;
uniform sampler2D uDisturb;
uniform sampler2D uDissTex;
uniform vec4 uMainColor;
uniform vec2 uIntensity;
uniform float uDistDiss;
uniform float uAmount;
uniform float uBorder;
uniform float uOpacity;
varying vec4 vMainDiss;
varying vec4 vWeightDist;
float evenRound(float x) {
    float i = floor(x);
    float r = x - i;
    return r > 0.5 ? i + 1.0 : r < 0.5 ? i : i + mod(i, 2.0);
}
void main() {
    vec2 d = uIntensity * texture2D(uDisturb, vWeightDist.zw).x;
    vec2 w = texture2D(uWeight, vWeightDist.xy).xy;
    vec2 dw = w * d;
    vec4 c = texture2D(uMain, d * w + vMainDiss.xy) * uMainColor * vColor;
    float s = texture2D(uDissTex, uDistDiss * dw + vMainDiss.zw).x;
    float k = clamp((uBorder * (1.0 - evenRound(uAmount + 0.5)) + (s - uAmount)) / uBorder, 0.0, 1.0);
    float a = clamp(k * (c.w * uOpacity), 0.0, 1.0);
    float m = clipStep();
    if (a * m - 0.001 < 0.0) discard;
    gl_FragColor = clamp(vec4(c.xyz + c.xyz, m * a), 0.0, 1.0);
}
`;

/** `Spine/SkeletonGraphic`'s four compiled variants (Blend One OneMinusSrcAlpha), each clipping by the hard `_ClipRect` step with no keyword: `_STRAIGHT_ALPHA_INPUT` premultiplies the sample, `_CANVAS_GROUP_COMPATIBLE` multiplies RGB by the vertex alpha once more, `UNITY_UI_ALPHACLIP` discards below 0.001; `_Color` is premultiplied into the vertex colour. Atlas UVs are top-down already. */
export const UI_SKELETON_FRAG = `${HEAD}
uniform sampler2D uMain;
uniform vec4 uTint;
uniform float uStraight;
uniform float uCanvasGroup;
uniform float uAlphaClip;
void main() {
    vec4 t = texture2D(uMain, vUV);
    if (uStraight > 0.5) t.rgb *= t.a;
    vec4 vc = vColor * vec4(uTint.rgb * uTint.a, uTint.a);
    vec4 c = t * vc;
    if (uCanvasGroup > 0.5) c.rgb *= vc.a;
    float k = clipStep();
    if (uAlphaClip > 0.5 && c.a * k - 0.001 < 0.0) discard;
    gl_FragColor = c * k;
}
`;
