import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { PostBlurParams } from "#/lib/story/bgeffect";
import {
    CHAOS_ASSET,
    CHAOS_PRESET_WORDS,
    type ChaosFrame,
    type ChaosMaterial,
    cameraFxFrame,
    chaosBlurXPixel,
    chaosBlurYPixel,
    chaosMaterial,
    chaosPixel,
    chaosTrig,
    type Four,
    type FxProgramName,
    fromFixed,
    HG_BLUR_STEPS,
    lerpFixed,
    NO_FX,
    pixelUv,
    planFx,
    postBoxPixel,
    postCopyPixel,
    postMixPixel,
    ringMask,
    type Sampler,
    sampleUv,
    smoothStepValue,
    texelOf,
    toFixed,
} from "./cameraFx";
import fixture from "./cameraFx.fixture.json";
import { FX_PROGRAMS } from "./cameraFxPrograms";
import { CAMERA_BLIT_FRAG, CORNER_TEXT, EXACT_SQRT, FX_SAMPLER_A, FX_SAMPLER_B, FX_VERT, fxFragment, opValues, rcp } from "./cameraFxShader";
import { asFloat, asWord, DECODE_WORDS, GRAY_COPY_FRAG, GRAY_PASS_FRAG, GRAY_PASS_SAMPLER, type Picture, storeSearch } from "./grayPass";

const f = Math.fround;
const word = (h: string) => Number.parseInt(h, 16);
const hexWord = (x: number) => asWord(x).toString(16).padStart(8, "0");
const NAMES = Object.keys(FX_PROGRAMS) as FxProgramName[];

function pic(hex: string, w: number, h: number): Picture {
    return { w, h, data: Uint8Array.from(Buffer.from(hex, "hex")) };
}

const asSampler =
    (p: Picture): Sampler =>
    (u, v) =>
        sampleUv(p, u, v);

const four = (v: ArrayLike<number>): { x: number; y: number; z: number; w: number } => ({ x: v[0], y: v[1], z: v[2], w: v[3] });

/** A program's statements as JavaScript: one rounded single operation per `B(...)`, so running the shipped text is running the dump. */
const single = (expr: string): string => expr.replace(/(?<![\w.])\d+\.\d+(?![\w.])/g, "f($&)");

function runText(name: FxProgramName, u: Record<string, number>, trig: readonly number[], texA: Sampler, texB: Sampler, ux: number, uy: number): Four {
    const spec = FX_PROGRAMS[name];
    const lines = spec.body.split("\n").map((l) => {
        let m = /^float (\w+) = B\((.*)\);$/.exec(l);
        if (m) return `const ${m[1]} = f(${single(m[2])});`;
        m = /^(?:float|bool) (\w+) = (.*);$/.exec(l);
        if (m) return `const ${m[1]} = ${m[2]};`;
        m = /^vec4 (\w+) = sample([AB])\(vec2\((.*)\)\);$/.exec(l);
        if (m) return `const ${m[1]} = four(sample${m[2]}(${m[3]}));`;
        throw new Error(`unreadable statement: ${l}`);
    });
    const names = Object.keys(u);
    const run = new Function("f", "four", "sqrt", "min", "max", "sampleA", "sampleB", "uTrig", "ux", "uy", ...names, `${lines.join("\n")}\nreturn [${spec.out.join(", ")}];`);
    return run(f, four, Math.sqrt, Math.min, Math.max, texA, texB, four(trig), ux, uy, ...names.map((n) => u[n])) as Four;
}

describe("the shipped programs are the dumped statements", () => {
    it("holds the statements the dump generated, program by program, with the dump's own uniforms and outputs", () => {
        expect(Object.keys(fixture.programs).sort()).toEqual([...NAMES].sort());
        for (const name of NAMES) {
            const want = fixture.programs[name];
            const have = FX_PROGRAMS[name];
            expect(have.body.split("\n"), name).toEqual(want.body);
            expect([...have.uniforms], name).toEqual(want.uniforms);
            expect([...have.out], name).toEqual(want.out);
        }
    });

    it("maps the dumps' statement counts: each dump statement is one or more single-operation lines", () => {
        const counts = Object.fromEntries(NAMES.map((n) => [n, [fixture.programs[n].dump.length, FX_PROGRAMS[n].body.split("\n").length]]));
        expect(counts).toEqual({ chaos: [47, 101], chaosBlurX: [48, 122], chaosBlurY: [44, 131], postCopy: [3, 1], postBox: [13, 60], postMix: [10, 14] });
        for (const n of NAMES) expect(fixture.programs[n].file).toMatch(/\.txt$/);
    });

    it("pins the dump's literals: the Rec. 601 luma, the nine Gaussian weights, the quarter and the ring mask's smoothstep", () => {
        const src = NAMES.map((n) => FX_PROGRAMS[n].body).join("\n");
        for (const lit of ["0.298999995", "0.587000012", "0.114", "0.227026999", "0.194594607", "0.121621601", "0.0540539995", "0.0162160005", "0.25", "-2.0", "3.0"]) expect(src, lit).toContain(lit);
        expect(FX_PROGRAMS.chaos.body).toContain("float t8 = uRcpMaskSmoothness;");
        expect(fixture.programs.chaos.dump.join("\n")).toContain("float(1.0) / _MaskSmoothness");
        expect(FX_PROGRAMS.postMix.body).not.toContain("0.212672904");
        expect(fixture.programs.postMix.dump.join("\n")).toContain("0.212672904");
    });

    it("every program's main takes the pixel centre's uv as a binary32 product with the reciprocal size, runs the program and stores all four channels", () => {
        for (const name of NAMES)
            expect(fxFragment(name)).toContain(
                "    ivec2 at = ivec2(gl_FragCoord.xy);\n    float cx = B(float(at.x) + 0.5);\n    float cy = B(float(at.y) + 0.5);\n    float ux = B(cx * uInvDst.x);\n    float uy = B(cy * uInvDst.y);\n    vec4 x = program(ux, uy);\n    fragColor = vec4(dec(store(x.x)), dec(store(x.y)), dec(store(x.z)), uOpaque > 0 ? 1.0 : dec(store(x.w)));",
            );
        expect(fxFragment("chaos")).toContain("    return vec4(t96, t97, t98, ts2.w);");
    });

    it("the 8-bit decode and store tables are uniform arrays in the effect programs, not constant arrays: a software driver compiled the constants 100 times slower", () => {
        for (const name of NAMES) {
            const frag = fxFragment(name);
            expect(frag).toContain("uniform uint DEC[256];\nuniform uint THR[255];");
            expect(frag).not.toContain("const uint DEC");
            expect(frag).toContain("float dec(uint k) {");
        }
        expect(GRAY_PASS_FRAG).toContain("const uint DEC[256]");
    });

    it("the divide and the square root do not trust the GPU: the reciprocal is a uniform, the root is the integer routine defined before the program", () => {
        for (const name of ["chaos", "chaosBlurX", "chaosBlurY"] as const) {
            expect(FX_PROGRAMS[name].body).not.toContain("/ uMask");
            expect(FX_PROGRAMS[name].body).toMatch(/float t\d+ = uRcpMaskSmoothness;/);
            expect(FX_PROGRAMS[name].uniforms).toContain("uRcpMaskSmoothness");
            const frag = fxFragment(name);
            expect(frag.indexOf(EXACT_SQRT)).toBeGreaterThan(0);
            expect(frag.indexOf("#define sqrt exactSqrt")).toBeGreaterThan(frag.indexOf(EXACT_SQRT));
            expect(frag.indexOf("#define sqrt exactSqrt")).toBeLessThan(frag.indexOf("vec4 program("));
        }
        expect(fxFragment("postBox")).not.toContain("exactSqrt");
        expect(EXACT_SQRT).toContain("above(square48(c), r)");
        expect(EXACT_SQRT).toContain("d > int(c)");
        expect(rcp(0.5)).toBe(2);
        expect(rcp(0)).toBe(Number.POSITIVE_INFINITY);
    });

    it("every arithmetic statement is one rounded binary32 operation", () => {
        const single = /^float t\d+ = B\((?:-?[\w.]+|\(-[\w.]+\)) [-+*/] (?:-?[\w.]+|\(-[\w.]+\))\);$|^float t\d+ = B\((?:sqrt\([\w.]+\)|max\([\w.]+, [\d.]+\)|min\(max\([\w.]+, 0\.0\), 1\.0\))\);$/;
        for (const name of NAMES)
            for (const l of FX_PROGRAMS[name].body.split("\n")) {
                if (/^float t\d+ = (?:uTrig\.\w|uRcpMaskSmoothness|t\d+ \? |.*\? )/.test(l) || /^(vec4|bool) /.test(l) || /^float t\d+ = \w+ \? /.test(l)) continue;
                expect(l, name).toMatch(single);
            }
    });

    it("declares every uniform its statements read, and compiles to highp throughout", () => {
        for (const name of NAMES) {
            const frag = fxFragment(name);
            for (const u of FX_PROGRAMS[name].uniforms) expect(frag, `${name} ${u}`).toContain(`uniform float ${u};`);
            const used = [...FX_PROGRAMS[name].body.matchAll(/\bu[A-Z]\w*/g)].map((m) => m[0]);
            for (const u of used) if (u !== "uTrig") expect(FX_PROGRAMS[name].uniforms, `${name} ${u}`).toContain(u);
            expect(frag).toContain("precision highp float;");
            expect(frag).toContain("precision highp int;");
            expect(frag).not.toMatch(/mediump|lowp/);
            expect(frag.startsWith("#version 300 es")).toBe(true);
        }
        expect(FX_PROGRAMS.chaos.body).toContain("uTrig.w");
        expect(fxFragment("chaos")).toContain("uniform vec4 uTrig;");
        expect(fxFragment("postMix")).toContain("uniform highp sampler2D uSceneB;");
        expect(fxFragment("postBox")).not.toContain("uSceneB");
        expect(FX_VERT).toContain("gl_VertexID");
    });

    it("the samplers are the gray pass's texel fetch and bilinear with the position taken from a uv, every operation barrier-wrapped", () => {
        const texel = GRAY_PASS_SAMPLER.slice(0, GRAY_PASS_SAMPLER.indexOf("float corner"));
        const renamed = texel
            .replace(/texel\(/, "texelA(")
            .replace(/uSourceSize/g, "uSizeA")
            .replace(/uFlipHeight/g, "uFlipA")
            .replace(/uScene/g, "uSceneA");
        expect(FX_SAMPLER_A.startsWith(renamed.trimEnd())).toBe(true);
        expect(FX_SAMPLER_B).toBe(
            FX_SAMPLER_A.replace(/\bA\b/g, "B")
                .replace(/sampleA/g, "sampleB")
                .replace(/texelA/g, "texelB")
                .replace(/uSizeA/g, "uSizeB")
                .replace(/uFlipA/g, "uFlipB")
                .replace(/uSceneA/g, "uSceneB"),
        );
        for (const l of FX_SAMPLER_A.split("\n").filter((x) => /^\s+float /.test(x))) expect(l).toMatch(/= (B\(.+\)|floor\(\w+\));$/);
        expect(FX_SAMPLER_A).toContain("float px = B(uv.x * float(uSizeA.x));");
        expect(FX_SAMPLER_A).toContain("float sx = B(px - 0.5);");
        expect(CAMERA_BLIT_FRAG).not.toBe(GRAY_COPY_FRAG);
        expect(CAMERA_BLIT_FRAG).toContain("dec(store(v.w))");
        expect(GRAY_COPY_FRAG).toContain("dec(store(v.z)), 1.0)");
    });
});

type Row = (typeof fixture.rows)[FxProgramName][number];

function rowPictures(row: Row) {
    const a = pic(row.srcHex, row.src[0], row.src[1]);
    const r2 = row as unknown as { src2?: number[]; src2Hex?: string };
    const b = r2.src2 && r2.src2Hex ? pic(r2.src2Hex, r2.src2[0], r2.src2[1]) : a;
    return { a, b };
}

const uniformsOf = (row: Row): Record<string, number> => {
    const u = Object.fromEntries(Object.entries(row.uniforms as Record<string, string>).map(([k, v]) => [k, asFloat(word(v))]));
    return u.uMaskSmoothness === undefined ? u : { ...u, uRcpMaskSmoothness: rcp(u.uMaskSmoothness) };
};

describe("the shipped statements, run one rounded operation at a time, equal the dump evaluated in numpy float32", () => {
    for (const name of NAMES)
        it(`${name}: every output word and stored byte of every pixel`, () => {
            const rows = fixture.rows[name] as Row[];
            expect(rows.length).toBeGreaterThan(0);
            let checked = 0;
            for (const row of rows) {
                const { a, b } = rowPictures(row);
                const u = uniformsOf(row);
                const [dw, dh] = row.dst;
                const bytes = Buffer.from(row.bytes, "hex");
                const time = u.uTime_y ?? 0;
                const trig = name === "chaos" ? chaosTrig(time, u.uPhase) : [0, 0, 0, 0];
                for (let y = 0; y < dh; y++)
                    for (let x = 0; x < dw; x++) {
                        const out = runText(name, u, trig, asSampler(a), asSampler(b), pixelUv(x, dw), pixelUv(y, dh));
                        for (let c = 0; c < 4; c++) {
                            const i = (y * dw + x) * 4 + c;
                            expect(hexWord(out[c]), `${name} ${x},${y},${c}`).toBe(row.raw[i]);
                            expect(storeSearch(out[c])).toBe(bytes[i]);
                            checked++;
                        }
                    }
            }
            expect(checked).toBeGreaterThan(100);
        });
});

function material(u: Record<string, number>): ChaosMaterial {
    return {
        chaosOffset: [u.uChaosOffset_x, u.uChaosOffset_y, u.uChaosOffset_z, u.uChaosOffset_w],
        chaosOffset2: [u.uChaosOffset2_x, u.uChaosOffset2_y, u.uChaosOffset2_z, u.uChaosOffset2_w],
        chaosAlpha: u.uChaosAlpha,
        chaosAlpha2: u.uChaosAlpha2,
        phase: u.uPhase,
        weight: u.uWeight,
        blurSize: 0,
        offsetIntensity: u.uOffsetIntensity,
        maskRadius: u.uMaskRadius,
        maskSmoothness: u.uMaskSmoothness,
        maskCenter: [u.uMaskCenter_x, u.uMaskCenter_y],
        addColor: [u.uAddColor_x, u.uAddColor_y, u.uAddColor_z, u.uAddColor_w ?? 1],
        addColor2: [u.uAddColor2_x, u.uAddColor2_y, u.uAddColor2_z, u.uAddColor2_w ?? 1],
    };
}

describe("the TypeScript mirror equals the same rows word for word", () => {
    const check = (name: FxProgramName, each: (row: Row, a: Picture, b: Picture, u: Record<string, number>, x: number, y: number) => Four) => {
        for (const row of fixture.rows[name] as Row[]) {
            const { a, b } = rowPictures(row);
            const u = uniformsOf(row);
            const [dw, dh] = row.dst;
            for (let y = 0; y < dh; y++)
                for (let x = 0; x < dw; x++) {
                    const out = each(row, a, b, u, x, y);
                    for (let c = 0; c < 4; c++) expect(hexWord(out[c]), `${name} ${x},${y},${c}`).toBe(row.raw[(y * dw + x) * 4 + c]);
                }
        }
    };
    it("chaos", () =>
        check("chaos", (row, a, _b, u, x, y) => {
            const [dw, dh] = row.dst;
            return chaosPixel(material(u), chaosTrig(u.uTime_y, u.uPhase), pixelUv(x, dw), pixelUv(y, dh), asSampler(a));
        }));
    for (const [name, px] of [
        ["chaosBlurX", chaosBlurXPixel],
        ["chaosBlurY", chaosBlurYPixel],
    ] as const)
        it(name, () =>
            check(name, (row, a, _b, u, x, y) => {
                const [dw, dh] = row.dst;
                return px({ blurSize: u.uBlurSize, texel: [u.uMainTex_TexelSize_x, u.uMainTex_TexelSize_y], maskCenter: [u.uMaskCenter_x, u.uMaskCenter_y], maskRadius: u.uMaskRadius, maskSmoothness: u.uMaskSmoothness }, pixelUv(x, dw), pixelUv(y, dh), asSampler(a));
            }),
        );
    it("postCopy", () => check("postCopy", (row, a, _b, _u, x, y) => postCopyPixel(pixelUv(x, row.dst[0]), pixelUv(y, row.dst[1]), asSampler(a))));
    it("postBox", () => check("postBox", (row, a, _b, u, x, y) => postBoxPixel([u.uHGMobileBlurSettings_x, u.uHGMobileBlurSettings_y, u.uHGMobileBlurSettings_z, u.uHGMobileBlurSettings_w], [u.uMainTex_TexelSize_x, u.uMainTex_TexelSize_y], pixelUv(x, row.dst[0]), pixelUv(y, row.dst[1]), asSampler(a))));
    it("postMix", () => check("postMix", (row, a, b, u, x, y) => postMixPixel(u.uHGMobileBlurSettings_x, pixelUv(x, row.dst[0]), pixelUv(y, row.dst[1]), asSampler(a), asSampler(b))));
});

describe("the driving values", () => {
    it("the presets are the profile's 15 floats in Convert2Param's order, and the material's constants are the asset's words", () => {
        expect(Object.keys(CHAOS_PRESET_WORDS)).toEqual(["chaos_none", "chaos_normal", "chaos_hard"]);
        for (const w of Object.values(CHAOS_PRESET_WORDS)) expect(w).toHaveLength(15);
        expect(CHAOS_PRESET_WORDS.chaos_normal.map(asFloat).map((x) => Number(x.toPrecision(6)))).toEqual([1, 1.084, 0, 0.54, 0.27, 1, 0, 0.158, 0.61, 1, 0.4, 0.5, 0.6, 0.017, 0.5]);
        expect(asWord(CHAOS_ASSET.chaosAlpha)).toBe(asWord(f(0.273)));
        expect(asWord(CHAOS_ASSET.chaosAlpha2)).toBe(asWord(f(0.183)));
        expect(asWord(CHAOS_ASSET.phase)).toBe(asWord(f(0.14)));
        expect(CHAOS_ASSET.chaosOffset.map(asWord)).toEqual([1, 1, -0.01, 0.01].map((x) => asWord(f(x))));
        expect(CHAOS_ASSET.chaosOffset2.map(asWord)).toEqual([1, 1, 0.02, 0.002].map((x) => asWord(f(x))));
        expect(HG_BLUR_STEPS).toEqual([0.5, 1.5, 2.5, 2.5, 3.5]);
    });

    it("the preset lerp (Q32.32 on the five scalars, binary32 on colours and centre) equals the python run of the image's arithmetic", () => {
        expect(fixture.lerp).toHaveLength(36);
        for (const row of fixture.lerp) {
            const m = chaosMaterial(row.from, row.to, asFloat(word(row.amount)));
            const have = { uWeight: m.weight, uBlurSize: m.blurSize, uOffsetIntensity: m.offsetIntensity, uMaskRadius: m.maskRadius, uMaskSmoothness: m.maskSmoothness, uAddColor_y: m.addColor[1], uAddColor2_z: m.addColor2[2], uMaskCenter_x: m.maskCenter[0], uMaskCenter_y: m.maskCenter[1] };
            expect(Object.fromEntries(Object.entries(have).map(([k, v]) => [k, hexWord(v)])), `${row.from}>${row.to} ${row.amount}`).toEqual(row.scalars);
        }
    });

    it("FP: float to Q32.32 truncates, back is the int64's nearest single, and the lerp keeps the low product's shifted-out half", () => {
        for (const row of fixture.fixed) {
            const x = asFloat(word(row.x));
            expect(toFixed(x).toString()).toBe(row.fixed);
            expect(hexWord(fromFixed(toFixed(x)))).toBe(row.back);
        }
        expect(lerpFixed(0n, 1n << 32n, 1n << 31n)).toBe(1n << 31n);
        expect(lerpFixed(5n << 32n, 5n << 32n, 123456789n)).toBe(5n << 32n);
        expect(lerpFixed(3n, 0n, (1n << 32n) - 1n)).toBe(0n);
    });

    it("the amount tween is Mathf.SmoothStep from the standing value to the target, clamped at both ends", () => {
        for (const row of fixture.smooth) expect(hexWord(smoothStepValue(asFloat(word(row.from)), asFloat(word(row.to)), asFloat(word(row.t)))), `${row.from} ${row.to} ${row.t}`).toBe(row.value);
        expect(smoothStepValue(0, 1, 0.5)).toBe(0.5);
        expect(smoothStepValue(0, 1, -3)).toBe(0);
        expect(smoothStepValue(0.25, 0.75, 9)).toBe(0.75);
    });

    it("sin and cos of the stage clock and of -(clock + phase), rounded to single", () => {
        for (const row of fixture.trig) {
            const t = asFloat(word(row.time));
            expect(chaosTrig(t, asFloat(word(row.phase))).map(hexWord), row.time).toEqual(row.values);
        }
    });

    it("the ring mask is 0 inside the radius and 1 past radius + smoothness", () => {
        expect(ringMask(0.5, 0.5, [0.5, 0.5], 0.2, 0.3)).toBe(0);
        expect(ringMask(1.2, 0.5, [0.5, 0.5], 0.2, 0.3)).toBe(1);
        expect(ringMask(0.85, 0.5, [0.5, 0.5], 0.2, 0.3)).toBeCloseTo(0.5, 6);
        expect(ringMask(0.1, 0.1, [0.5, 0.5], 0, 0)).toBe(1);
    });
});

describe("the plan: the client's order and its ping-pong through SCRN_DFT", () => {
    const base = { colour: { amount: 1, inverse: 0 }, chaos: {} as ChaosFrame, post: { mix: 1, spread: 1, rest: 1, down: 2, iterations: 4 } as PostBlurParams };
    const kinds = (fx: Partial<typeof base> | null, w = 16, h = 12, mid: [number, number] = [12, 9]) => planFx(w, h, { colour: fx?.colour ?? null, chaos: fx?.chaos ?? null, post: fx?.post ?? null }, mid).ops.map((o) => `${o.kind} ${o.src}>${o.dst}${o.opaque ? "!" : ""}`);

    it("chaos alone fills SCRN_DFT and copies back; at a 1:1 intermediate the copy is elided", () => {
        expect(kinds({ chaos: base.chaos })).toEqual(["chaos cam>s0", "chaosX s0>s1", "chaosY s1>dft", "copy dft>view!"]);
        expect(kinds({ chaos: base.chaos }, 16, 12, [16, 12])).toEqual(["chaos cam>s0", "chaosX s0>s1", "chaosY s1>view!"]);
    });

    it("chaos then grayscale: the grey blit reads SCRN_DFT and writes the camera target, which is the view", () => {
        expect(kinds({ chaos: base.chaos, colour: base.colour })).toEqual(["chaos cam>s0", "chaosX s0>s1", "chaosY s1>dft", "gray dft>view!"]);
        expect(kinds({ chaos: base.chaos, colour: base.colour }, 16, 12, [16, 12])).toEqual(["chaos cam>s0", "chaosX s0>s1", "chaosY s1>dft", "gray dft>view!"]);
    });

    it("grayscale alone is the exact pass's blit and copy back", () => {
        expect(kinds({ colour: base.colour })).toEqual(["gray cam>dft", "copy dft>view!"]);
        expect(kinds({ colour: base.colour }, 16, 12, [16, 12])).toEqual(["gray cam>view!"]);
    });

    it("the post stack follows the effects: copy to the quarter target, the box passes ping-pong, the uber mix writes the view", () => {
        expect(kinds({ post: base.post })).toEqual(["postCopy cam>r0", "postBox r0>r1", "postBox r1>r0", "postBox r0>r1", "postBox r1>r0", "postMix cam>view!"]);
        expect(kinds({ post: { ...base.post, iterations: 1 } })).toEqual(["postCopy cam>r0", "postBox r0>r1", "postMix cam>view!"]);
        expect(kinds({ post: { ...base.post, rest: 0 } })).toEqual(["postCopy cam>r0", "postMix cam>view!"]);
        expect(kinds({ colour: base.colour, post: base.post })).toEqual(["gray cam>dft", "copy dft>camB", "postCopy camB>r0", "postBox r0>r1", "postBox r1>r0", "postBox r0>r1", "postBox r1>r0", "postMix camB>view!"]);
        expect(kinds({ chaos: base.chaos, colour: base.colour, post: base.post }).slice(0, 4)).toEqual(["chaos cam>s0", "chaosX s0>s1", "chaosY s1>dft", "gray dft>camB"]);
    });

    it("sizes: the intermediate is the effect size, the post targets are the integer quotient", () => {
        const plan = planFx(2560, 1440, { ...NO_FX, post: { mix: 1, spread: 1, rest: 1, down: 4, iterations: 4 }, chaos: base.chaos });
        expect([plan.sizes.dft, plan.sizes.s0, plan.sizes.s1, plan.sizes.r0, plan.sizes.view]).toEqual([
            [1920, 1080],
            [1920, 1080],
            [1920, 1080],
            [640, 360],
            [2560, 1440],
        ]);
        expect(planFx(1281, 721, { ...NO_FX, post: { mix: 1, spread: 1, rest: 1, down: 2, iterations: 1 } }).sizes.r0).toEqual([640, 360]);
        expect(texelOf([3, 7])).toEqual([f(1 / 3), f(1 / 7)]);
    });
});

describe("the whole chain on pictures equals the python chain byte for byte", () => {
    for (const c of fixture.chains)
        it(c.name, () => {
            const cam = pic(c.camHex, c.cam[0], c.cam[1]);
            const chaosCase = c.chaosCase as [string, string, number, number] | null;
            const chaos = chaosCase ? { material: chaosMaterial(chaosCase[0], chaosCase[1], chaosCase[2]), time: chaosCase[3] } : null;
            if (chaos && c.chaos) for (const [k, v] of Object.entries(opValues({ kind: "chaos", src: "cam", dst: "s0", opaque: false }, planFx(cam.w, cam.h, { colour: null, chaos, post: null }, c.mid as [number, number]), chaos))) if (k in c.chaos) expect(hexWord(v), k).toBe((c.chaos as Record<string, string>)[k]);
            const gray = c.gray ? { amount: asFloat(word(c.gray[0])), inverse: asFloat(word(c.gray[1])) } : null;
            const post = c.post ? { mix: asFloat(word(c.post.mix as string)), spread: asFloat(word(c.post.spread as string)), rest: asFloat(word(c.post.rest as string)), down: c.post.down as 2 | 4, iterations: c.post.iterations as 1 | 4 } : null;
            const view = cameraFxFrame(cam, { colour: gray, chaos, post }, c.mid as [number, number]);
            expect(createHash("sha256").update(view.data).digest("hex")).toBe(c.sha256);
            expect(Buffer.from(view.data).toString("hex")).toBe(c.viewHex);
            expect(view.w * view.h * 4).toBe(view.data.length);
        });

    it("every chain ends opaque, and the effect changes the picture (the controls differ)", () => {
        for (const c of fixture.chains) {
            const bytes = Buffer.from(c.viewHex, "hex");
            for (let i = 3; i < bytes.length; i += 4) expect(bytes[i]).toBe(255);
            expect(c.viewHex).not.toBe(c.camHex);
        }
    });
});

/** The sampler's GLSL text as JavaScript: `corner` and `sampleA` statement by statement over a picture's stored bytes. */
function samplerFromText(p: Picture): Sampler {
    const decode = (k: number) => asFloat(DECODE_WORDS[k]);
    const texel = (x: number, y: number) => {
        const cx = Math.min(Math.max(x, 0), p.w - 1);
        const cy = Math.min(Math.max(y, 0), p.h - 1);
        const i = 4 * (cy * p.w + cx);
        return { x: decode(p.data[i]), y: decode(p.data[i + 1]), z: decode(p.data[i + 2]), w: decode(p.data[i + 3]) };
    };
    const body = (text: string, from: string): string[] => text.slice(text.indexOf(from)).split("\n").slice(1);
    const lines = (text: string, from: string) =>
        body(text, from)
            .slice(
                0,
                body(text, from).findIndex((l) => l.startsWith("}")),
            )
            .map((l) => l.trim())
            .map((l) => {
                let m = /^float (\w+) = B\((.*)\);$/.exec(l);
                if (m) return `const ${m[1]} = f(${m[2].replace(/float\(/g, "Number(")});`;
                m = /^float (\w+) = floor\((\w+)\);$/.exec(l);
                if (m) return `const ${m[1]} = Math.floor(${m[2]});`;
                m = /^vec4 w = vec4\((.*)\);$/.exec(l);
                if (m) return `const w = { x: w00, y: w10, z: w01, w: w11 };`;
                m = /^int (\w+) = int\((\w+)\);$/.exec(l);
                if (m) return `const ${m[1]} = Math.trunc(${m[2]});`;
                m = /^vec4 (\w+) = texelA\((.*)\);$/.exec(l);
                if (m) return `const ${m[1]} = texelA(${m[2]});`;
                m = /^return B\((.*)\);$/.exec(l);
                if (m) return `return f(${m[1]});`;
                m = /^return vec4\((.*)\);$/.exec(l);
                if (m) return `return [${m[1].replace(/corner\(w, /g, "corner(w, ")}];`;
                throw new Error(`unreadable sampler statement: ${l}`);
            });
    const corner = new Function("f", "w", "p", "q", "r", "s", lines(CORNER_TEXT, "float corner").join("\n")) as (f: (x: number) => number, w: unknown, p: number, q: number, r: number, s: number) => number;
    const run = new Function("f", "corner0", "texelA", "uv", "uSizeA", `const corner = (w, p, q, r, s) => corner0(f, w, p, q, r, s);\n${lines(FX_SAMPLER_A, "vec4 sampleA").join("\n")}`) as (
        f: (x: number) => number,
        c: typeof corner,
        t: typeof texel,
        uv: { x: number; y: number },
        size: { x: number; y: number },
    ) => Four;
    return (u, v) => run(f, corner, texel, { x: u, y: v }, { x: p.w, y: p.h });
}

describe("the GLSL sampler text, run statement by statement, is the ruled bilinear on stored bytes", () => {
    it("equals sampleUv on every tap position of two pictures, inside the picture and past its edges", () => {
        for (const [w, h, seed] of [
            [7, 5, 3],
            [4, 9, 4],
        ]) {
            const data = Uint8Array.from({ length: w * h * 4 }, (_, i) => (i * 97 + seed * 31 + ((i * i) % 13)) & 255);
            const p = { w, h, data };
            const text = samplerFromText(p);
            let n = 0;
            for (let iy = -4; iy <= 24; iy++)
                for (let ix = -4; ix <= 24; ix++) {
                    const u = f(ix / 17 + 0.013);
                    const v = f(iy / 19 - 0.007);
                    const a = text(u, v);
                    const b = sampleUv(p, u, v);
                    for (let c = 0; c < 4; c++) expect(asWord(a[c])).toBe(asWord(b[c]));
                    n++;
                }
            expect(n).toBe(29 * 29);
        }
    });
});
