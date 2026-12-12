/** The rig's UGUI programs against the client's, evaluated from the client's GLES3 text in single precision (the fixture), each mirrored here operation by operation from the reader's own shader text, which the pins hold to that text. */
import { describe, expect, it } from "vitest";
import custom from "./uiDisturbCustom.fixture.json";
import { UI_ADVANCE_BLEND_FRAG, UI_ALPHA_BLEND_FRAG, UI_DEFAULT_FRAG, UI_DISTURB_CUSTOM_FRAG, UI_DISTURB_CUSTOM_VERT, UI_DISTURB_DISSOLVE_FRAG, UI_FX_COMMON_FRAG, UI_PROGRAM_VERT, UI_SKELETON_FRAG } from "./uiShaders";
import fixture from "./uiShaders.fixture.json";

const f = Math.fround;
const u8 = (b: number) => f(b / 255);
const sat = (x: number) => Math.min(1, Math.max(0, x));
const step = (edge: number, x: number) => (x < edge ? 0 : 1);
const words = (a: readonly number[]) => a.map((x) => (x === 0 ? 0 : x));
const ST = (s: readonly number[], u: number, v: number): [number, number] => [f(f(u * s[0]) + s[2]), f(f(v * s[1]) + s[3])];

function pins(src: string, lines: readonly string[]): void {
    for (const line of lines) expect(src, line).toContain(line);
}

/** `clipStep()`: `vec2 m = step(vRoot, uClip.zw) * step(uClip.xy, vRoot); return m.y * m.x;` */
function clipStep(x: number, y: number, c: readonly number[]): number {
    const m = [step(x, c[2]) * step(c[0], x), step(y, c[3]) * step(c[1], y)];
    return m[1] * m[0];
}

/** `UI_PROGRAM_VERT`'s `vClip`, then `clipRamp()` at that vertex. */
function clipRamp(x: number, y: number, c: readonly number[], k: number): { vClip: [number, number]; factor: number } {
    const r = c.map((v) => Math.min(Math.max(v, f(-2e10)), f(2e10)));
    const vClip: [number, number] = [f(f(f(x * 2) - r[0]) - r[2]), f(f(f(y * 2) - r[1]) - r[3])];
    const m = [sat(f(f(f(c[2] - c[0]) - Math.abs(vClip[0])) * k)), sat(f(f(f(c[3] - c[1]) - Math.abs(vClip[1])) * k))];
    return { vClip, factor: f(m[1] * m[0]) };
}

describe("the clip each program writes", () => {
    it("steps on both edges, greater or equal, for AlphaBlend, DisturbDissolve and SkeletonGraphic, on every fixture row", () => {
        pins(UI_ALPHA_BLEND_FRAG, ["vec2 m = step(vRoot, uClip.zw) * step(uClip.xy, vRoot);", "return m.y * m.x;", "float a = c.w * clipStep();"]);
        pins(UI_DISTURB_DISSOLVE_FRAG, ["* uMainI * clipStep();"]);
        pins(UI_SKELETON_FRAG, ["float k = clipStep();"]);
        for (const src of [UI_ALPHA_BLEND_FRAG, UI_DISTURB_DISSOLVE_FRAG, UI_SKELETON_FRAG]) expect(src).not.toContain("clipRamp()");
        for (const [x, y, x0, y0, x1, y1, want] of fixture.clipStep) expect(clipStep(x, y, [x0, y0, x1, y1]), `${[x, y, x0, y0, x1, y1]}`).toBe(want);
        expect(fixture.clipStep.filter((r) => r[6] === 1 && (r[0] === r[2] || r[0] === r[4])).length).toBeGreaterThan(5);
    });

    it("ramps UI/Default and UI-Fx-Common on the per-vertex term (2 pos - xy) - zw, the clip rect clamped to 2e10 there and not in the fragment", () => {
        pins(UI_PROGRAM_VERT, ["vec4 r = min(max(uClip, vec4(-2e+10)), vec4(2e+10));", "vClip = (aRoot * 2.0 - r.xy) - r.zw;"]);
        for (const src of [UI_DEFAULT_FRAG, UI_FX_COMMON_FRAG]) pins(src, ["vec2 m = clamp(((uClip.zw - uClip.xy) - abs(vClip)) * uClipK, 0.0, 1.0);", "return m.y * m.x;"]);
        for (const [x, y, x0, y0, x1, y1, k, tx, ty, want] of fixture.clipRamp) {
            const got = clipRamp(x, y, [x0, y0, x1, y1], k);
            expect(words([...got.vClip, got.factor]), `${[x, y, x0, y0, x1, y1, k]}`).toEqual(words([tx, ty, want]));
        }
        expect(fixture.clipRamp.filter((r) => r[9] > 0 && r[9] < 1).length).toBeGreaterThan(10);
    });
});

describe("UI/Default", () => {
    it("rounds the vertex alpha to a byte, premultiplies and takes the clip on the alpha, word for word with the client's program", () => {
        pins(UI_DEFAULT_FRAG, ["vec4 c = vec4(vColor.xyz, floor(vColor.w * 255.0 + 0.5) * 0.00392156886) * texture2D(uMain, vUV);", "float a = clipRamp() * c.w;", "gl_FragColor = clamp(vec4(c.xyz * a, a), 0.0, 1.0);"]);
        let rounded = 0;
        for (const row of fixture.uiDefault) {
            const v = row.v.map(u8);
            const t = row.tex.map(u8);
            const va = f(f(Math.floor(f(f(v[3] * 255) + 0.5))) * f(0.00392156886));
            if (va !== v[3]) rounded++;
            const c = [f(v[0] * t[0]), f(v[1] * t[1]), f(v[2] * t[2]), f(va * t[3])];
            const a = f(row.clip * c[3]);
            expect(words([sat(f(c[0] * a)), sat(f(c[1] * a)), sat(f(c[2] * a)), sat(a)]), JSON.stringify(row)).toEqual(words(row.out));
        }
        expect(rounded).toBeGreaterThan(20);
    });
});

describe("Torappu/UI/AlphaBlend", () => {
    it("forms the vertex colour times _TintColor per vertex, doubles the texel product and discards under 1/1000 after the clip step", () => {
        pins(UI_PROGRAM_VERT, ["vColor = aColor * uVertexColor;"]);
        pins(UI_ALPHA_BLEND_FRAG, ["vec4 c = texture2D(uMain, vUV) * vColor;", "if (a - 0.001 < 0.0) discard;", "gl_FragColor = clamp(vec4(c.xyz + c.xyz, a), 0.0, 1.0);"]);
        for (const row of fixture.alphaBlend) {
            const vc = row.v.map((b, i) => f(u8(b) * row.tint[i]));
            const c = row.tex.map((b, i) => f(u8(b) * vc[i]));
            const a = f(c[3] * row.clip);
            expect(!(f(a - f(0.001)) < 0), JSON.stringify(row)).toBe(row.kept);
            if (row.kept) expect(words([sat(f(c[0] + c[0])), sat(f(c[1] + c[1])), sat(f(c[2] + c[2])), sat(a)]), JSON.stringify(row)).toEqual(words(row.out));
        }
    });
});

type DissolveRow = (typeof fixture.disturbDissolve)[number];

/** `UI_DISTURB_DISSOLVE_FRAG` with `vColor = aColor * _Color` from the vertex stage; the texel each fetch returns is the row's. */
function disturbDissolve(r: DissolveRow) {
    const g = r.f as Record<string, number>;
    const st = r.st as Record<string, number[]>;
    const s = r.s;
    const col = r.v.map((x, i) => f(x * r.color[i]));
    const [u, v] = r.uv;
    const m0 = ST(st._DissolveMask, u, v);
    const m = [f(m0[0] - 0.5), f(m0[1] - 0.5)];
    const rot = f(g._DissolveMaskRotate * f(0.0174532924));
    const sn = f(Math.sin(rot));
    const cs = f(Math.cos(rot));
    const dmask = [f(f(f(m[0] * cs) + f(m[1] * sn)) + 0.5), f(f(f(m[0] * -sn) + f(m[1] * cs)) + 0.5)];
    let k = f(s.s_dmask[1] * s.s_dmask[0]);
    const dt0 = ST(st._DisturbTex, u, v);
    const disturb = [f(f(r.time * g._DisturbUSpeed) + dt0[0]), f(f(r.time * g._DisturbVSpeed) + dt0[1])];
    let n = s.s_disturb[0];
    n = f(f(n - 0.5) + f(n - 0.5));
    const dd0 = ST(st._DissolveTex, u, v);
    let d = [f(f(f(n * g._DisturbIntensity) * f(0.100000001)) + dd0[0]), f(f(f(n * g._DisturbIntensity) * f(0.100000001)) + dd0[1])];
    d = [f(f(g._DisturbModeCtrl * f(u - d[0])) + d[0]), f(f(g._DisturbModeCtrl * f(v - d[1])) + d[1])];
    d = [f(f(r.time * g._DissolveSpeedU) + d[0]), f(f(r.time * g._DissolveSpeedV) + d[1])];
    k = sat(f(f(s.s_diss[1] * s.s_diss[0]) * k));
    const inv = [f(1 - col[0]), f(1 - col[1])];
    const soft = g._DissolveSoftness;
    const e = f(f(g._RgbCtrl * f(g._DissolveIntensity - inv[1])) + inv[1]);
    const edge = f(f(f(f(e * f(f(1.04999995) - soft)) + f(soft * 0.5)) * f(-1.04999995)) + f(0.549999952));
    k = f(f(f(f(edge * 2) + k) - soft) * f(1 / f(f(soft * -2) + 1)));
    k = sat(k);
    k = f(f(k * k) * f(f(k * -2) + 3));
    const gx = f(f(f(g._RgbCtrl * f(1 - inv[0])) + inv[0]) * g._DisturbIntensity);
    const pu = ST(st._ParticleTex, u, v);
    let p = [f(f(f(f(n * gx) * f(0.100000001)) + u) - pu[0]), f(f(f(f(n * gx) * f(0.100000001)) + v) - pu[1])];
    const dmaskTex = ST(st._DisturbMask, u, v);
    p = [f(f(s.s_dmaskTex[0] * p[0]) + pu[0]), f(f(s.s_dmaskTex[0] * p[1]) + pu[1])];
    const t = s.s_main.map((x, i) => f(x * s.s_particle[i]));
    const rgb = [0, 1, 2].map((i) => f(f(f(t[i] * f(f(g._RgbCtrl * f(col[i] - 1)) + 1)) * r.mainColor[i]) * g._MainIntensity));
    const a = f(f(f(k * f(f(t[3] * col[3]) * r.mainColor[3])) * g._MainIntensity) * r.clip);
    const kept = !(r.alphaClip > 0.5 && f(a - f(0.001)) < 0);
    return { coords: { dmask, disturb, diss: d, dmaskTex, main: p }, out: [...rgb, a].map(sat), kept };
}

describe("Torappu/UI/Disturb/DisturbDissolve-CustomDirection", () => {
    it("computes every texcoord it fetches at and writes the client's straight colour, word for word, on real material values", () => {
        pins(UI_DISTURB_DISSOLVE_FRAG, [
            "vec4 col = vColor;",
            "vec2 m = uv * uDMaskST.xy + uDMaskST.zw - 0.5;",
            "vec2 dm = texture2D(uDissMask, vec2(dot(m, vec2(c, s)), dot(m, vec2(-s, c))) + 0.5).xw;",
            "float n = texture2D(uDisturb, uTime * uDistSpeed + (uv * uDistST.xy + uDistST.zw)).x;",
            "vec2 d = vec2(n * uDistI) * 0.100000001 + (uv * uDissST.xy + uDissST.zw);",
            "d = uDistMode * (uv - d) + d;",
            "d = uTime * uDissSpeed + d;",
            "k = clamp(dt.y * dt.x * k, 0.0, 1.0);",
            "float edge = (e * (1.04999995 - uSoft) + uSoft * 0.5) * -1.04999995 + 0.549999952;",
            "k = (edge * 2.0 + k - uSoft) * (1.0 / (uSoft * -2.0 + 1.0));",
            "k = k * k * (k * -2.0 + 3.0);",
            "vec2 p = vec2(n * g) * 0.100000001 + uv - pu;",
            "p = texture2D(uDisturbMask, uv * uDistMaskST.xy + uDistMaskST.zw).x * p + pu;",
            "vec3 rgb = t.xyz * (uRgbCtrl * (col.xyz - 1.0) + 1.0) * uMainColor.xyz * uMainI;",
            "float a = k * (t.w * col.w * uMainColor.w) * uMainI * clipStep();",
            "gl_FragColor = clamp(vec4(rgb, a), 0.0, 1.0);",
        ]);
        expect(UI_DISTURB_DISSOLVE_FRAG).not.toContain("uColorV");
        let kept = 0;
        for (const row of fixture.disturbDissolve) {
            const got = disturbDissolve(row);
            expect(got.coords, JSON.stringify(row.uv)).toEqual(row.coords);
            expect(got.kept, JSON.stringify(row.uv)).toBe(row.kept);
            if (!row.kept) continue;
            kept++;
            expect(words(got.out), JSON.stringify(row.uv)).toEqual(words(row.out));
        }
        expect(kept).toBeGreaterThan(50);
    });
});

type FxRow = (typeof fixture.fxCommon)[number];

/** `UI_FX_COMMON_FRAG`, the vertex colour as it comes; texcoords of the branches the row skips are formed all the same, for the comparison. */
function fxCommon(r: FxRow) {
    const g = r.f as Record<string, number>;
    const st = r.st as Record<string, number[]>;
    const s = r.s;
    const vc = r.v;
    const [u, v] = r.uv;
    const T = r.time;
    const dist = [f(f(f(u * st._Distortion_Tex[0]) + f(T * g._Distortion_SpeedU)) + st._Distortion_Tex[2]), f(f(f(v * st._Distortion_Tex[1]) + f(T * g._Distortion_SpeedV)) + st._Distortion_Tex[3])];
    let n = 0;
    let uvd = [u, v];
    if (g._Distortion > 0) {
        n = s.s_dist[0];
        n = g._Distortion_Dir === 1 ? f(f(n * 2) - 1) : n;
        n = f(f(g._RgbCtrl * f(f(n * vc[0]) - n)) + n);
        uvd = [f(f(g._Distortion_IntensityU * n) + u), f(f(g._Distortion_IntensityV * n) + v)];
    }
    const b0 = ST(st._BaseTex, uvd[0], uvd[1]);
    const b = [f(f(g._BaseTex_SpeedU * T) + b0[0]), f(f(g._BaseTex_SpeedV * T) + b0[1])];
    b[1] = g._ClampV > 0 ? sat(b[1]) : b[1];
    const m = s.s_main;
    const bt = s.s_base;
    const c = g._BaseTex_Channel === 1 ? [0, 0, 0, 0].map(() => f(m[0] * bt[0])) : m.map((x, i) => f(x * bt[i]));
    let a = f(c[3] * vc[3]);
    const dw = [f(f(g._Distortion_IntensityU * n) + u), f(f(g._Distortion_IntensityV * n) + v)];
    const slot = (key: "1" | "2", sample: number[], speed: number[], vcol: number) => {
        const src = g[`_Dissolve${key}_Distortion`] > 0 ? dw : [u, v];
        const s0 = ST(st[`_Dissolve${key}_Tex`], src[0], src[1]);
        const coord = [f(s0[0] + f(speed[0] * T)), f(s0[1] + f(speed[1] * T))];
        let k = f(sample[1] * sample[0]);
        k = f(f(g[`_Dissolve${key}_Invert`] * f(f(k * -2) + 1)) + k);
        const p = g[`_Dissolve${key}_Threshold`];
        const thr = f(f(g._RgbCtrl * f(f(f(vcol * 2) - 1) - p)) + p);
        k = sat(f(f(k - thr) * f(1 / g[`_Dissolve${key}_Smoothness`])));
        return { coord, k: f(f(k * k) * f(3 - f(2 * k))) };
    };
    const d1 = slot("1", s.s_d1, r.dspeed.slice(0, 2), vc[1]);
    const d2 = slot("2", s.s_d2, r.dspeed.slice(2), vc[2]);
    if (g._Dissolve > 0) a = f(f(a * d1.k) * d2.k);
    const mask = ST(st._Mask_Tex, u, v);
    if (g._Mask > 0) {
        const k = s.s_mask[0];
        a = f(f(f(g._Mask_Invert * f(f(k * -2) + 1)) + k) * a);
    }
    a = f(r.clip * a);
    const kept = !(r.alphaClip > 0.5 && f(a - f(0.001)) < 0);
    const vcc = [0, 1, 2].map((i) => f(f(g._RgbCtrl * f(1 - vc[i])) + vc[i]));
    const rgb = [0, 1, 2].map((i) => f(f(vcc[i] * f(c[i] * r.color[i])) * g._Intensity));
    return { coords: { dist, base: b, d1: d1.coord, d2: d2.coord, mask }, out: [...rgb, f(a * g._Intensity)].map(sat), kept };
}

describe("Torappu/UI/UI-Fx-Common", () => {
    it("takes the clip factor after the _Mask factor, computes every texcoord and writes the client's straight colour, word for word", () => {
        pins(UI_FX_COMMON_FRAG, [
            "n = texture2D(uDistTex, uv * uDistST.xy + uTime * uDistSpeed + uDistST.zw).x;",
            "n = uRgbCtrl * (n * vColor.x - n) + n;",
            "vec2 b = uBaseSpeed * uTime + (uvd * uBaseST.xy + uBaseST.zw);",
            "vec4 c = uBaseCh == 1.0 ? vec4(m.x * bt.x) : m * bt;",
            "vec2 u1 = (uD1P.w > 0.0 ? dw : uv) * uD1ST.xy + uD1ST.zw + uDissSpeed.xy * uTime;",
            "k = p.z * (k * -2.0 + 1.0) + k;",
            "float thr = uRgbCtrl * ((vc * 2.0 - 1.0) - p.x) + p.x;",
            "return k * k * (3.0 - 2.0 * k);",
            "a = (uMaskInv * (k * -2.0 + 1.0) + k) * a;\n    }\n    a = clipRamp() * a;",
            "if (uAlphaClip > 0.5 && a - 0.001 < 0.0) discard;",
            "vec3 vc = uRgbCtrl * (1.0 - vColor.xyz) + vColor.xyz;",
            "gl_FragColor = clamp(vec4(vc * (c.xyz * uColor.xyz) * uIntensity, a * uIntensity), 0.0, 1.0);",
        ]);
        let kept = 0;
        let masked = 0;
        for (const row of fixture.fxCommon) {
            const got = fxCommon(row);
            expect(got.coords, JSON.stringify(row.uv)).toEqual(row.coords);
            expect(got.kept, JSON.stringify(row.uv)).toBe(row.kept);
            if (!row.kept) continue;
            kept++;
            if (row.f._Mask > 0 && row.clip > 0 && row.clip < 1) masked++;
            expect(words(got.out), JSON.stringify(row.uv)).toEqual(words(row.out));
        }
        expect(kept).toBeGreaterThan(50);
        expect(masked).toBeGreaterThan(0);
    });
});

describe("the canvas blend of a straight program", () => {
    it("stores the client's bytes from the program's straight colour under [SrcAlpha, dst], the factor the canvas now blends with", () => {
        for (const row of fixture.blend) {
            const [r, g, b, a] = row.out;
            const d = row.dst.map(u8);
            const stored = [r, g, b].map((x, i) => Math.round(sat(f(f(x * a) + (row.additive ? d[i] : f(d[i] * f(1 - a))))) * 255));
            expect(stored, JSON.stringify(row)).toEqual(row.stored);
        }
        expect(fixture.blend.length).toBeGreaterThan(20);
    });
});

type CustomMaterial = (typeof custom.materials)[number];

/** `UI_DISTURB_CUSTOM_VERT` at one vertex: `fract(uTime * speed) + (aUV * ST.xy + ST.zw)` per map, `_WeightTex` unscrolled. */
function customVertex(m: CustomMaterial, uv: readonly number[], time: number): { tc0: number[]; tc2: number[] } {
    const g = m.f as Record<string, number>;
    const st = m.st as Record<string, number[]>;
    const fract = (x: number) => f(x - Math.floor(x));
    const map = (k: string, su: string | null, sv: string | null) => {
        const s = ST(st[k], uv[0], uv[1]);
        if (su === null || sv === null) return s;
        return [f(fract(f(time * g[su])) + s[0]), f(fract(f(time * g[sv])) + s[1])];
    };
    return { tc0: [...map("_MainTex", "_MainUSpeed", "_MainVSpeed"), ...map("_DissolveTex", "_DissolveUSpeed", "_DissolveVSpeed")], tc2: [...map("_WeightTex", null, null), ...map("_DisturbTex", "_DisturbUSpeed", "_DisturbVSpeed")] };
}

/** `evenRound`: `r > 0.5 ? i + 1.0 : r < 0.5 ? i : i + mod(i, 2.0)` on `i = floor(x)`, `r = x - i`. */
function evenRound(x: number): number {
    const i = Math.floor(x);
    const r = f(x - i);
    return r > 0.5 ? f(i + 1) : r < 0.5 ? i : f(i + (i - 2 * Math.floor(i / 2)));
}

/** `UI_DISTURB_CUSTOM_FRAG` on the varyings the vertex stage wrote; each fetch returns the row's texel bytes. */
function customFragment(m: CustomMaterial, tc0: readonly number[], tex: (typeof custom.fragment)[number]["tex"], col: readonly number[], clip: number) {
    const g = m.f as Record<string, number>;
    const n = u8(tex.disturb);
    const d = [f(g._IntensityU * n), f(g._IntensityV * n)];
    const w = tex.weight.map(u8);
    const dw = [f(w[0] * d[0]), f(w[1] * d[1])];
    const main = [f(f(d[0] * w[0]) + tc0[0]), f(f(d[1] * w[1]) + tc0[1])];
    const c = tex.main.map((b, i) => f(f(u8(b) * m.mainColor[i]) * u8(col[i])));
    const diss = [f(f(g._DisturbInfluenceDissolveUV * dw[0]) + tc0[2]), f(f(g._DisturbInfluenceDissolveUV * dw[1]) + tc0[3])];
    const s = u8(tex.diss);
    const k = sat(f(f(f(g._BorderWidth * f(1 - evenRound(f(g._Amount + 0.5)))) + f(s - g._Amount)) / g._BorderWidth));
    const a = sat(f(k * f(c[3] * g._Opacity)));
    const kept = !(f(f(a * clip) - f(0.001)) < 0);
    return { main, diss, k, kept, out: [sat(f(c[0] + c[0])), sat(f(c[1] + c[1])), sat(f(c[2] + c[2])), sat(f(clip * a))] };
}

describe("Torappu/UI/Disturb(CustomData)", () => {
    it("forms each map's texcoord per vertex as the client's vertex program does, word for word on the staged materials and around them", () => {
        pins(UI_DISTURB_CUSTOM_VERT, [
            "vColor = aColor;",
            "vRoot = aRoot;",
            "vMainDiss.xy = fract(uTime * uMainSpeed) + (aUV * uMainST.xy + uMainST.zw);",
            "vMainDiss.zw = fract(uTime * uDissSpeed) + (aUV * uDissST.xy + uDissST.zw);",
            "vWeightDist.zw = fract(uTime * uDistSpeed) + (aUV * uDistST.xy + uDistST.zw);",
            "vWeightDist.xy = aUV * uWeightST.xy + uWeightST.zw;",
        ]);
        expect(UI_DISTURB_CUSTOM_VERT).not.toContain("uVertexColor");
        for (const row of custom.vertex) {
            const got = customVertex(custom.materials[row.m], row.uv, row.time);
            expect(words([...got.tc0, ...got.tc2]), JSON.stringify(row)).toEqual(words([...row.tc0, ...row.tc2]));
        }
        expect(custom.vertex.filter((r) => r.time > 100).length).toBeGreaterThan(20);
    });

    it("disturbs both lookups by the weighted offset, steps the dissolve border through roundEven and writes the client's straight colour, discards included", () => {
        pins(UI_DISTURB_CUSTOM_FRAG, [
            "vec2 d = uIntensity * texture2D(uDisturb, vWeightDist.zw).x;",
            "vec2 w = texture2D(uWeight, vWeightDist.xy).xy;",
            "vec2 dw = w * d;",
            "vec4 c = texture2D(uMain, d * w + vMainDiss.xy) * uMainColor * vColor;",
            "float s = texture2D(uDissTex, uDistDiss * dw + vMainDiss.zw).x;",
            "float k = clamp((uBorder * (1.0 - evenRound(uAmount + 0.5)) + (s - uAmount)) / uBorder, 0.0, 1.0);",
            "float a = clamp(k * (c.w * uOpacity), 0.0, 1.0);",
            "if (a * m - 0.001 < 0.0) discard;",
            "gl_FragColor = clamp(vec4(c.xyz + c.xyz, m * a), 0.0, 1.0);",
            "return r > 0.5 ? i + 1.0 : r < 0.5 ? i : i + mod(i, 2.0);",
            "float i = floor(x);",
            "float r = x - i;",
            "float m = clipStep();",
        ]);
        let kept = 0;
        let border = 0;
        for (const row of custom.fragment) {
            const v = custom.vertex[row.v];
            const got = customFragment(custom.materials[row.m], v.tc0, row.tex, row.col, row.clip);
            const at = JSON.stringify({ m: row.m, v: row.v, tex: row.tex });
            expect(words([...got.main, ...got.diss, got.k]), at).toEqual(words([...row.main, ...row.diss, row.k]));
            expect(got.kept, at).toBe(row.kept);
            if (!row.kept) continue;
            kept++;
            if (row.k > 0 && row.k < 1) border++;
            expect(words(got.out), at).toEqual(words(row.out));
        }
        expect(kept).toBeGreaterThan(150);
        expect(border).toBeGreaterThan(40);
        expect(custom.materials.filter((m) => f(m.f._Amount + 0.5) % 1 === 0.5 || f(m.f._Amount + 0.5) % 1 === -0.5).length).toBeGreaterThan(3);
    });

    it("rounds a tie to the even integer and every other value to the nearest", () => {
        expect(words([0.5, 1.5, 2.5, -0.5, -1.5, 3, 0.4999999701976776, 0.5000000596046448, 1.4999998807907104].map(evenRound))).toEqual([0, 2, 2, 0, -2, 3, 0, 1, 1]);
    });
});

describe("Torappu/UI/BlendMode/AdvanceUnityBlend", () => {
    it("writes the texel times the vertex colour (already times _Color) straight, with no discard, no clamp and no clip, as the client's plain variant does", () => {
        pins(UI_PROGRAM_VERT, ["vColor = aColor * uVertexColor;"]);
        pins(UI_ADVANCE_BLEND_FRAG, ["gl_FragColor = texture2D(uMain, vUV) * vColor;"]);
        const body = UI_ADVANCE_BLEND_FRAG.slice(UI_ADVANCE_BLEND_FRAG.indexOf("void main()"));
        for (const word of ["discard", "clamp(", "clipStep", "clipRamp", "floor(", "uClip"]) expect(body, word).not.toContain(word);
        let rows = 0;
        let seed = 12345;
        const next = () => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 2 ** 32;
        };
        for (let i = 0; i < 400; i++) {
            const v = [0, 1, 2, 3].map(() => u8(Math.floor(next() * 256)));
            const col = [0, 1, 2, 3].map(() => f(next()));
            const tex = [0, 1, 2, 3].map(() => u8(Math.floor(next() * 256)));
            const vc = v.map((x, k) => f(x * col[k]));
            const client = tex.map((t, k) => f(f(t + 0) * vc[k]));
            const reader = tex.map((t, k) => f(t * f(v[k] * col[k])));
            expect(words(reader), `${i}`).toEqual(words(client));
            rows++;
        }
        expect(rows).toBe(400);
    });

    it("blends as src x (1 - dst) + dst, which holds the colour whatever the source alpha is", () => {
        const screen = (c: number, d: number) => f(f(c * f(1 - d)) + d);
        expect(screen(1, 0.25)).toBe(1);
        expect(screen(0, 0.25)).toBe(0.25);
        expect(screen(0.5, 0)).toBe(0.5);
        expect(screen(0.5, 1)).toBe(1);
        expect(screen(0.5, 0.5)).toBe(0.75);
    });
});
