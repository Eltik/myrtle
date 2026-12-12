import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import camera from "./cameraColor.fixture.json";
import resampled from "./cameraResample.fixture.json";
import {
    asFloat,
    asWord,
    bilinearAt,
    bilinearAxis,
    cameraEffectFrame,
    createGrayPass,
    DECODE_WORDS,
    div32,
    drawGrayPassFromPixi,
    effectSize,
    GRAY_COPY_FRAG,
    GRAY_PASS_BARRIER,
    GRAY_PASS_FRAG,
    GRAY_PASS_PROGRAM,
    GRAY_PASS_SAMPLER,
    GRAY_PASS_VERT,
    GRAY_WEIGHT_WORDS,
    type GrayPass,
    gateMaterial,
    grayPassDown,
    grayPassFrame,
    grayPassPixel,
    grayPassValues,
    MATERIAL_EQUALS,
    type Picture,
    storeByte,
    storeSearch,
    THRESHOLD_WORDS,
} from "./grayPass";
import fixture from "./grayPass.fixture.json";

afterEach(() => {
    vi.unstubAllGlobals();
});

const f = Math.fround;
const word = (h: string) => Number.parseInt(h, 16);
const hex = (w: number) => w.toString(16).padStart(8, "0");
const WEIGHTS = fixture.weights.map(word);
const REC709 = [0.2126, 0.7152, 0.0722].map((w) => asWord(f(w)));

const PASS = [
    "float keep = B(1.0 - uInverse);",
    "float w0 = uintBitsToFloat(uWeights.x);",
    "float w1 = uintBitsToFloat(uWeights.y);",
    "float w2 = uintBitsToFloat(uWeights.z);",
    ...[0, 1, 2, 3].flatMap((j) => [`float t${j} = t.${"xyzw"[j]};`, `float s${j} = B(keep * t${j});`, `float u${j} = B(1.0 - t${j});`, `float v${j} = B(u${j} * uInverse);`, `float c${j} = B(v${j} + s${j});`]),
    "float p0 = B(c0 * w0);",
    "float p1 = B(c1 * w1);",
    "float q = B(p0 + p1);",
    "float p2 = B(c2 * w2);",
    "float g = B(q + p2);",
    ...[0, 1, 2].flatMap((j) => [`float d${j} = B(g - c${j});`, `float e${j} = B(uAmount * d${j});`, `float x${j} = B(e${j} + c${j});`]),
    "return vec4(x0, x1, x2, c3);",
];

const FROM_CLIENT: [string, RegExp][] = [
    ["u_xlat16_0.x = (-_Inverse) + 1.0;", /^float keep = /],
    ["u_xlat16_1 = texture(_MainTex, vs_TEXCOORD0.xy);", /^float t\d = t\./],
    ["u_xlat16_0 = u_xlat16_0.xxxx * u_xlat16_1;", /^float s\d = B\(keep \* t\d\)/],
    ["u_xlat16_1 = (-u_xlat16_1) + vec4(1.0, 1.0, 1.0, 1.0);", /^float u\d = B\(1\.0 - t\d\)/],
    ["u_xlat16_0 = u_xlat16_1 * vec4(_Inverse) + u_xlat16_0;", /^float [vc]\d = B\((u\d \* uInverse|v\d \+ s\d)\)/],
    ["u_xlat16_2 = dot(u_xlat16_0.xyz, _Params.xyz);", /^float (w\d|p\d|q|g) = /],
    ["u_xlat16_1.xyz = (-u_xlat16_0.xyz) + vec3(u_xlat16_2);", /^float d\d = B\(g - c\d\)/],
    ["u_xlat16_1.w = 0.0;", /^return /],
    ["SV_Target0 = _Params.wwww * u_xlat16_1 + u_xlat16_0;", /^float [ex]\d = B\((uAmount \* d\d|e\d \+ c\d)\)/],
];

const programLines = (text: string) =>
    text
        .split("\n")
        .slice(1, -1)
        .map((l) => l.trim());

const refStore = (x: number) => Math.floor(f(f(Math.min(1, Math.max(0, x)) * 255) + 0.5));

/** The reference model: the dumped program in binary32, one rounding per operation, the dot left to right, then the ruled 8-bit law. */
function reference(rgb: readonly number[], amount: number, inverse: number, weights: readonly number[] = WEIGHTS, store = refStore): number[] {
    const a = f(amount);
    const i = f(inverse);
    const keep = f(1 - i);
    const w = weights.map(asFloat);
    const c = rgb.map((v) => {
        const t = f(v / 255);
        return f(f(f(1 - t) * i) + f(keep * t));
    });
    const g = f(f(f(c[0] * w[0]) + f(c[1] * w[1])) + f(c[2] * w[2]));
    return c.map((x) => store(f(f(a * f(g - x)) + x)));
}

/** The program's alpha, c'.w: kept at inverse 0, inverted at inverse 1. */
const referenceAlpha = (a: number, inverse: number) => {
    const t = f(a / 255);
    const i = f(inverse);
    return refStore(f(f(f(1 - t) * i) + f(f(1 - i) * t)));
};

const apply = (op: string) => (op === "+" ? (a: number, b: number) => a + b : op === "-" ? (a: number, b: number) => a - b : (a: number, b: number) => a * b);

/** Compiles the shader's `program` text: every statement must be one barrier-wrapped binary operation on named values. */
function compileProgram(text: string): (rgba: readonly number[], amount: number, inverse: number) => number[] {
    type Step = (env: Map<string, number>, rgba: readonly number[]) => number[] | undefined;
    const val = (env: Map<string, number>, name: string) => {
        const v = env.get(name);
        if (v === undefined) throw new Error(`unknown operand ${name}`);
        return v;
    };
    const steps = programLines(text).map((line): Step => {
        const op = /^float (\w+) = B\((\w+|1\.0) ([-+*]) (\w+|1\.0)\);$/.exec(line);
        const input = /^float (\w+) = t\.([xyzw]);$/.exec(line);
        const weight = /^float (\w+) = uintBitsToFloat\(uWeights\.([xyz])\);$/.exec(line);
        const ret = /^return vec4\((\w+), (\w+), (\w+), (\w+)\);$/.exec(line);
        if (op) return (env) => void env.set(op[1], f(apply(op[3])(val(env, op[2]), val(env, op[4]))));
        if (input) return (env, rgba) => void env.set(input[1], asFloat(word(fixture.decodeWords[rgba["xyzw".indexOf(input[2])]])));
        if (weight) return (env) => void env.set(weight[1], asFloat(WEIGHTS["xyz".indexOf(weight[2])]));
        if (ret) return (env) => [ret[1], ret[2], ret[3], ret[4]].map((n) => refStore(val(env, n)));
        throw new Error(`not one rounded operation: ${line}`);
    });
    return (rgba, amount, inverse) => {
        const env = new Map<string, number>([
            ["uAmount", f(amount)],
            ["uInverse", f(inverse)],
            ["1.0", 1],
        ]);
        for (const step of steps) {
            const out = step(env, rgba);
            if (out) return out;
        }
        throw new Error("no return");
    };
}

const LEVELS = [0, 1, 2, 15, 16, 17, 63, 64, 85, 127, 128, 129, 170, 191, 192, 240, 254, 255];
const GRID = LEVELS.flatMap((r) => LEVELS.flatMap((g) => LEVELS.map((b) => [r, g, b])));

function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s;
    };
}

describe("the exact Grayscale / Colorinverse pass (`Torappu/PostEffect/Grayscale`)", () => {
    it("writes the client's nine statements as single rounded binary32 operations in the program's order", () => {
        expect(programLines(GRAY_PASS_PROGRAM)).toEqual(PASS);
        expect(FROM_CLIENT.map(([line]) => line)).toEqual(camera.program);
        for (const line of PASS) expect(FROM_CLIENT.filter(([, re]) => re.test(line)).length, line).toBe(1);
        expect(GRAY_WEIGHT_WORDS.map(hex)).toEqual(fixture.weights);
        expect(camera.weights).toEqual(fixture.weights);
    });

    it("wraps every arithmetic result in the barrier, whose opaque zero keeps the compiler from fusing or reassociating", () => {
        for (const line of programLines(GRAY_PASS_PROGRAM)) {
            if (/[-+*]/.test(line)) expect(line).toMatch(/^float \w+ = B\((\w+|1\.0) [-+*] (\w+|1\.0)\);$/);
        }
        expect(GRAY_PASS_BARRIER).toBe("return intBitsToFloat(floatBitsToInt(x) + int(uZero));");
        expect(GRAY_PASS_FRAG).toContain(`float B(float x) {\n    ${GRAY_PASS_BARRIER}\n}`);
        expect(GRAY_PASS_FRAG).toContain("uniform uint uZero;");
        expect(GRAY_PASS_FRAG).toContain(GRAY_PASS_PROGRAM);
    });

    it("fetches each texel with a full-precision sampler, recovers its byte, and writes the stored byte's word, its alpha the program's except straight onto the opaque view", () => {
        const frag = GRAY_PASS_FRAG.split("\n");
        expect(frag.slice(0, 13)).toEqual([
            "#version 300 es",
            "precision highp float;",
            "precision highp int;",
            "uniform highp sampler2D uScene;",
            "uniform float uAmount;",
            "uniform float uInverse;",
            "uniform uvec3 uWeights;",
            "uniform uint uZero;",
            "uniform int uFlipHeight;",
            "uniform ivec2 uSourceSize;",
            "uniform vec2 uRatio;",
            "uniform int uOpaque;",
            "out vec4 fragColor;",
        ]);
        const tail = programLines(GRAY_PASS_FRAG.slice(GRAY_PASS_FRAG.indexOf("void main()")));
        expect(tail).toEqual(["vec4 x = program(bilinear(ivec2(gl_FragCoord.xy)));", "fragColor = vec4(dec(store(x.x)), dec(store(x.y)), dec(store(x.z)), uOpaque > 0 ? 1.0 : dec(store(x.w)));", "}"]);
        expect(programLines(GRAY_COPY_FRAG.slice(GRAY_COPY_FRAG.indexOf("void main()")))).toEqual(["vec4 v = bilinear(ivec2(gl_FragCoord.xy));", "fragColor = vec4(dec(store(v.x)), dec(store(v.y)), dec(store(v.z)), 1.0);", "}"]);
        const store = GRAY_PASS_FRAG.slice(GRAY_PASS_FRAG.indexOf("uint store("), GRAY_PASS_FRAG.indexOf("vec4 texel("));
        expect(programLines(store)).toEqual(["uint b = 0u;", "for (int s = 7; s >= 0; s--) {", "uint c = b | (1u << uint(s));", "if (x >= uintBitsToFloat(THR[c - 1u])) b = c;", "}", "return b;", "}"]);
        expect(GRAY_PASS_SAMPLER.split("\n").slice(1, 5)).toEqual(["    ivec2 at = clamp(ivec2(x, y), ivec2(0), uSourceSize - 1);", "    if (uFlipHeight > 0) at.y = uFlipHeight - 1 - at.y;", "    uvec4 k = uvec4(round(texelFetch(uScene, at, 0) * 255.0));", "    return vec4(dec(k.x), dec(k.y), dec(k.z), dec(k.w));"]);
        for (const frag of [GRAY_PASS_FRAG, GRAY_COPY_FRAG]) {
            expect(frag).toContain(GRAY_PASS_SAMPLER);
            for (const [name, words] of [
                ["DEC", DECODE_WORDS],
                ["THR", THRESHOLD_WORDS],
            ] as const) {
                const decl = new RegExp(`const uint ${name}\\[(\\d+)\\] = uint\\[\\d+\\]\\(([^)]*)\\);`).exec(frag);
                expect(decl?.[2].split(", ").map((w) => Number.parseInt(w.slice(2, -1), 16))).toEqual(Array.from(words));
                expect(Number(decl?.[1])).toBe(words.length);
            }
        }
    });

    it("the shader text, run statement by statement, gives the reference model's bytes, alpha included", () => {
        const run = compileProgram(GRAY_PASS_PROGRAM);
        for (const [amount, inverse] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
            [0.37, 0],
            [0.61, 1],
            [0.5, 0.25],
        ]) {
            for (const rgb of GRID) {
                const a = rgb[(rgb[0] + rgb[1]) % 3];
                expect(run([...rgb, a], amount, inverse), `${amount}/${inverse} ${rgb}`).toEqual([...reference(rgb, amount, inverse), referenceAlpha(a, inverse)]);
            }
        }
    });

    it("the binary32 mirror equals the reference model on a dense sample of inputs, fade amounts and inverse values", () => {
        const amounts = Array.from({ length: 101 }, (_, i) => i / 100);
        let checked = 0;
        for (const inverse of [0, 1]) {
            for (const amount of amounts) {
                for (const rgb of GRID) {
                    const want = reference(rgb, amount, inverse);
                    const got = grayPassPixel(rgb[0], rgb[1], rgb[2], { amount, inverse });
                    if (got[0] !== want[0] || got[1] !== want[1] || got[2] !== want[2]) expect(got, `${amount}/${inverse} ${rgb}`).toEqual(want);
                    checked++;
                }
            }
        }
        const next = seeded(20261210);
        for (let n = 0; n < 64; n++) {
            const amount = asFloat(next() % 0x3f800001);
            const inverse = n % 4 === 3 ? asFloat(next() % 0x3f800001) : n % 2;
            for (let m = 0; m < 2000; m++) {
                const v = next();
                const rgb = [v >>> 24, (v >>> 16) & 255, (v >>> 8) & 255];
                expect(grayPassPixel(rgb[0], rgb[1], rgb[2], { amount, inverse }), `${hex(asWord(amount))}/${inverse} ${rgb}`).toEqual(reference(rgb, amount, inverse));
                checked++;
            }
        }
        expect(checked).toBe(202 * GRID.length + 128000);
    });

    it("the mirror gives the dumped program's bytes in the camera colour fixture", () => {
        for (const c of camera.cases) for (const row of c.rows) expect(grayPassPixel(row[0], row[1], row[2], c), `${c.amount}/${c.inverse} ${row.slice(0, 3)}`).toEqual(row.slice(3));
    });

    it("gives the ruled store law's bytes where round-to-nearest of the exact 255 x gives others", () => {
        const nearest = (x: number) => Math.floor(Math.min(1, Math.max(0, x)) * 255 + 0.5);
        let rows = 0;
        for (const c of fixture.lawSensitive) {
            const p = { amount: asFloat(word(c.amountWord)), inverse: asFloat(word(c.inverseWord)) };
            for (const row of c.rows) {
                const rgb = row.slice(0, 3);
                expect(grayPassPixel(rgb[0], rgb[1], rgb[2], p), `${c.amountWord}/${c.inverseWord} ${rgb}`).toEqual(row.slice(3));
                expect(reference(rgb, p.amount, p.inverse, WEIGHTS, nearest)).not.toEqual(row.slice(3));
                rows++;
            }
        }
        expect(rows).toBe(18 * 120);
    });

    const everyDigest = process.env.GRAY_PASS_ALL_DIGESTS === "1";
    const digests = everyDigest ? fixture.digests : fixture.digests.filter((d) => ["3f800000", "3e1f49b3"].includes(d.amountWord));
    it.each(digests.map((d) => [d.amountWord, d.inverse, d.sha256]))("over all 2^24 inputs at amount 0x%s, inverse %i, the bytes hash to the reference digest", (amountWord, inverse, sha256) => {
        const out = grayPassFrame({ amount: asFloat(word(String(amountWord))), inverse: Number(inverse) }, new Uint8Array(3 << 24));
        expect(createHash("sha256").update(out).digest("hex")).toBe(sha256);
    });

    it("the whole-frame mirror is the per-pixel mirror on every triple of a channel grid", () => {
        const out = grayPassFrame({ amount: f(0.61), inverse: 1 }, new Uint8Array(3 << 24));
        for (const [r, g, b] of GRID) {
            const i = 3 * ((r << 16) | (g << 8) | b);
            expect([out[i], out[i + 1], out[i + 2]]).toEqual(grayPassPixel(r, g, b, { amount: 0.61, inverse: 1 }));
        }
    });

    it("is the identity at amount 0 with inverse off, and 255 - k at full inverse with no grey, on every input", () => {
        for (const [inverse, map] of [
            [0, (k: number) => k],
            [1, (k: number) => 255 - k],
        ] as const) {
            const out = grayPassFrame({ amount: 0, inverse }, new Uint8Array(3 << 24));
            let off = 0;
            for (let i = 0; i < 1 << 24; i++) {
                if (out[3 * i] !== map(i >> 16) || out[3 * i + 1] !== map((i >> 8) & 255) || out[3 * i + 2] !== map(i & 255)) off++;
            }
            expect(off).toBe(0);
        }
    });
});

/** A binary32 word's value as an exact fraction num / 2^150. */
const exact = (w: number): bigint => {
    const e = (w >>> 23) & 255;
    const m = BigInt(w & 0x7fffff);
    return e === 0 ? m << 1n : (m | 0x800000n) << BigInt(e);
};
const SCALE = 1n << 150n;

describe("the pass's tables", () => {
    it("decodes byte k to the binary32 nearest k / 255, which rounds back to k and stores back to k", () => {
        expect(Array.from(DECODE_WORDS, hex)).toEqual(fixture.decodeWords);
        for (let k = 0; k < 256; k++) {
            const w = DECODE_WORDS[k];
            const dist = (x: number) => {
                const d = 255n * exact(x) - BigInt(k) * SCALE;
                return d < 0n ? -d : d;
            };
            if (k > 0) expect(dist(w) <= dist(w - 1)).toBe(true);
            if (k < 255) expect(dist(w) < dist(w + 1)).toBe(true);
            expect(w).toBe(asWord(f(k / 255)));
            expect(Math.round(asFloat(w) * 255)).toBe(k);
            expect(storeByte(asFloat(w))).toBe(k);
        }
    });

    it("each threshold is the smallest binary32 storing to its byte, and counting thresholds is the store law", () => {
        expect(Array.from(THRESHOLD_WORDS, hex)).toEqual(fixture.thresholdWords);
        for (let k = 1; k < 256; k++) {
            const t = THRESHOLD_WORDS[k - 1];
            expect(refStore(asFloat(t))).toBeGreaterThanOrEqual(k);
            expect(refStore(asFloat(t - 1))).toBeLessThan(k);
        }
        const next = seeded(7);
        const thresholds = Array.from(THRESHOLD_WORDS, asFloat);
        const words = [...Array.from(THRESHOLD_WORDS).flatMap((t) => [t - 2, t - 1, t, t + 1, t + 2]), ...Array.from({ length: 50000 }, () => next() % 0x3f800001), 0, 0x3f800000];
        for (const w of words) {
            const x = asFloat(w);
            const got = [storeSearch(x), thresholds.filter((t) => t <= x).length];
            if (got[0] !== refStore(x) || got[1] !== refStore(x)) expect(got, hex(w)).toEqual([refStore(x), refStore(x)]);
        }
        expect([storeSearch(-0), storeSearch(-1e-30), storeSearch(asFloat(0x3f800001)), storeSearch(2)]).toEqual([0, 0, 255, 255]);
    });

    it("writes byte o back as its decode word, never below o / 255 and within 2^-14 of it, so nearest and truncating conversions both store o", () => {
        for (let o = 0; o < 256; o++) {
            const w = DECODE_WORDS[o];
            const over = 255n * exact(w) - BigInt(o) * SCALE;
            expect(over >= 0n, String(o)).toBe(true);
            expect(over < SCALE >> 14n).toBe(true);
            if (o > 0) expect(255n * exact(w - 1) < BigInt(o) * SCALE).toBe(true);
            const r = asFloat(w) * 255;
            expect([Math.floor(r), Math.round(r), Math.floor(f(r)), Math.round(f(r))]).toEqual([o, o, o, o]);
        }
    });
});

type Call = [string, ...unknown[]];

function fakeGl(fail: "none" | "compile" | "link" = "none") {
    class Gl2 {}
    vi.stubGlobal("WebGL2RenderingContext", Gl2);
    const calls: Call[] = [];
    const answers: Record<string, (...a: unknown[]) => unknown> = {
        createShader: () => ({}),
        createProgram: () => ({ program: true }),
        createVertexArray: () => ({ vao: true }),
        createTexture: () => ({ texture: "intermediate" }),
        createFramebuffer: () => ({ framebuffer: "intermediate" }),
        getShaderParameter: () => fail !== "compile",
        getProgramParameter: () => fail !== "link",
        getUniformLocation: (_p, name) => name,
        isContextLost: () => false,
    };
    const gl = new Proxy(new Gl2(), {
        get: (_t, key) => {
            if (typeof key !== "string") return undefined;
            if (/^[A-Z_0-9]+$/.test(key)) return key;
            return (...args: unknown[]) => {
                calls.push([key, ...args]);
                return answers[key]?.(...args);
            };
        },
    }) as unknown as WebGL2RenderingContext;
    return { gl, calls };
}

describe("drawing the pass", () => {
    it("declines a context that is not WebGL2, so the caller keeps its no-WebGL path", () => {
        expect(createGrayPass({} as WebGL2RenderingContext)).toBeNull();
        class Gl2 {}
        vi.stubGlobal("WebGL2RenderingContext", Gl2);
        expect(createGrayPass({ isContextLost: () => false } as unknown as WebGL2RenderingContext)).toBeNull();
    });

    it("returns null when a program does not compile or link, deleting everything it made", () => {
        for (const fail of ["compile", "link"] as const) {
            const { gl, calls } = fakeGl(fail);
            expect(createGrayPass(gl)).toBeNull();
            const count = (name: string) => calls.filter(([n]) => n === name).length;
            expect(count("deleteVertexArray")).toBe(count("createVertexArray"));
            expect(count("deleteProgram")).toBe(count("createProgram"));
            expect(count("deleteShader")).toBe(count("createShader"));
        }
    });

    it("compiles the pass and the copy, and draws one fullscreen triangle with exact uniforms and every byte-touching stage off", () => {
        const { gl, calls } = fakeGl();
        const pass = createGrayPass(gl) as GrayPass;
        expect(calls.filter(([n]) => n === "shaderSource").map((c) => c[2])).toEqual([GRAY_PASS_VERT, GRAY_PASS_FRAG, GRAY_PASS_VERT, GRAY_COPY_FRAG]);
        calls.length = 0;
        const tex = { tex: 1 } as unknown as WebGLTexture;
        pass.draw(tex, 1280, 720, { amount: 0.3, inverse: 1 }, true);
        expect(calls).toContainEqual(["bindTexture", "TEXTURE_2D", tex]);
        expect(calls).toContainEqual(["uniform1f", "uAmount", f(0.3)]);
        expect(calls).toContainEqual(["uniform1f", "uInverse", 1]);
        expect(calls).toContainEqual(["uniform3ui", "uWeights", ...WEIGHTS]);
        expect(calls).toContainEqual(["uniform1ui", "uZero", 0]);
        expect(calls).toContainEqual(["uniform1i", "uFlipHeight", 720]);
        expect(calls).toContainEqual(["uniform2i", "uSourceSize", 1280, 720]);
        expect(calls).toContainEqual(["uniform2f", "uRatio", 1, 1]);
        expect(calls).toContainEqual(["uniform1i", "uOpaque", 1]);
        expect(calls).toContainEqual(["viewport", 0, 0, 1280, 720]);
        expect(calls).toContainEqual(["colorMask", true, true, true, true]);
        for (const cap of ["BLEND", "SCISSOR_TEST", "DEPTH_TEST", "STENCIL_TEST", "DITHER", "SAMPLE_ALPHA_TO_COVERAGE"]) expect(calls).toContainEqual(["disable", cap]);
        const last = Math.max(...calls.map(([n], i) => (/^(uniform|viewport|disable|colorMask|bindTexture|useProgram)/.test(n) ? i : -1)));
        expect(calls.findIndex(([n]) => n === "drawArrays")).toBeGreaterThan(last);
        expect(calls.filter(([n]) => n === "drawArrays")).toEqual([["drawArrays", "TRIANGLES", 0, 3]]);
        calls.length = 0;
        pass.draw(tex, 64, 32, { amount: 1, inverse: 0 }, false);
        expect(calls).toContainEqual(["uniform1i", "uFlipHeight", 0]);
    });

    it("presents through the 1920x1080 intermediate at a 2560x1440 target: the effect blit into it with the program's alpha, then the copy back opaque onto the view", () => {
        const { gl, calls } = fakeGl();
        const pass = createGrayPass(gl) as GrayPass;
        const tex = { tex: 1 } as unknown as WebGLTexture;
        calls.length = 0;
        expect(pass.present(tex, 2560, 1440, { amount: 1, inverse: 0 }, true, true)).toBe("resampled");
        expect(calls).toContainEqual(["texImage2D", "TEXTURE_2D", 0, "RGBA8", 1920, 1080, 0, "RGBA", "UNSIGNED_BYTE", null]);
        const draws = calls.flatMap((c, i) => (c[0] === "drawArrays" ? [i] : []));
        expect(draws).toHaveLength(2);
        const first = calls.slice(0, draws[0]);
        const second = calls.slice(draws[0], draws[1]);
        expect(first.filter(([n]) => n === "bindFramebuffer").at(-1)).toEqual(["bindFramebuffer", "FRAMEBUFFER", { framebuffer: "intermediate" }]);
        expect(first).toContainEqual(["uniform2f", "uRatio", f(2560 / 1920), f(1440 / 1080)]);
        expect(first).toContainEqual(["uniform1i", "uOpaque", 0]);
        expect(first).toContainEqual(["viewport", 0, 0, 1920, 1080]);
        expect(second).toContainEqual(["bindFramebuffer", "FRAMEBUFFER", null]);
        expect(second).toContainEqual(["bindTexture", "TEXTURE_2D", { texture: "intermediate" }]);
        expect(second).toContainEqual(["uniform2f", "uRatio", 0.75, 0.75]);
        expect(second).toContainEqual(["uniform1i", "uFlipHeight", 0]);
        expect(second).toContainEqual(["viewport", 0, 0, 2560, 1440]);
        calls.length = 0;
        expect(pass.present(tex, 2560, 1440, { amount: 0.5, inverse: 0 }, true, true)).toBe("resampled");
        expect(calls.filter(([n]) => n === "texImage2D")).toEqual([]);
        calls.length = 0;
        expect(pass.present(tex, 1280, 720, { amount: 1, inverse: 0 }, true, true)).toBe("pass");
        expect(calls.filter(([n]) => n === "drawArrays")).toHaveLength(1);
        expect(calls).toContainEqual(["uniform1i", "uOpaque", 1]);
        expect(pass.present(tex, 2560, 1440, { amount: 1, inverse: 0 }, true, false)).toBe("pass");
        calls.length = 0;
        expect(pass.present(tex, 2560, 1440, null, true, true)).toBe("copy");
        expect(calls.filter(([n]) => n === "drawArrays")).toHaveLength(1);
        expect(calls).toContainEqual(["uniform2f", "uRatio", 1, 1]);
        expect(calls.some(([n]) => n === "uniform1f")).toBe(false);
        calls.length = 0;
        pass.dispose();
        expect(calls.map(([n]) => n).sort()).toEqual(["deleteFramebuffer", "deleteProgram", "deleteProgram", "deleteTexture", "deleteVertexArray"]);
    });

    it("the vertex program's three vertices cover the whole clip square", () => {
        expect(GRAY_PASS_VERT).toContain("gl_Position = vec4(float((gl_VertexID << 1) & 2) * 2.0 - 1.0, float(gl_VertexID & 2) * 2.0 - 1.0, 0.0, 1.0);");
        const v = [0, 1, 2].map((id) => [((id << 1) & 2) * 2 - 1, (id & 2) * 2 - 1]);
        expect(v).toEqual([
            [-1, -1],
            [3, -1],
            [-1, 3],
        ]);
    });

    it("presents a rendered PIXI render texture onto the canvas flipped, then makes PIXI re-bind its state", () => {
        const drawn: unknown[][] = [];
        const pass: GrayPass = {
            draw: () => {},
            present: (...a) => {
                drawn.push(a);
                return "resampled";
            },
            dispose: () => {},
        };
        const bound: unknown[][] = [];
        let resets = 0;
        const renderer = { gl: { FRAMEBUFFER: 7, bindFramebuffer: (...a: unknown[]) => void bound.push(a) } as unknown as WebGL2RenderingContext, CONTEXT_UID: 3, reset: () => resets++ };
        const tex = {} as WebGLTexture;
        const rt = { baseTexture: { realWidth: 2560, realHeight: 1440, _glTextures: { 3: { texture: tex } } } };
        expect(drawGrayPassFromPixi(renderer, rt, pass, { amount: 1, inverse: 0 }, true)).toBe("resampled");
        expect(bound).toEqual([[7, null]]);
        expect(drawn).toEqual([[tex, 2560, 1440, { amount: 1, inverse: 0 }, true, true]]);
        expect(resets).toBe(1);
        expect(drawGrayPassFromPixi(renderer, { baseTexture: { realWidth: 1, realHeight: 1, _glTextures: {} } }, pass, { amount: 1, inverse: 0 })).toBe(false);
        expect(drawn.length).toBe(1);
    });

    it("a control with Rec. 709 weights differs from the pass, so the weight words are load-bearing", () => {
        const p = { amount: 1, inverse: 0 };
        const off = GRID.filter((rgb) => grayPassPixel(rgb[0], rgb[1], rgb[2], p, REC709)[0] !== grayPassPixel(rgb[0], rgb[1], rgb[2], p)[0]).length;
        expect(off / GRID.length).toBeGreaterThan(0.5);
        expect(grayPassPixel(255, 0, 0, p)).toEqual([76, 76, 76]);
        expect(grayPassPixel(255, 0, 0, p, REC709)).toEqual([54, 54, 54]);
    });
});

/** The fixture's test picture: rows from the bottom, alpha mostly opaque with some partial values. */
function pattern(w: number, h: number): Picture {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
            const i = 4 * (y * w + x);
            for (let c = 0; c < 3; c++) data[i + c] = (x * 131 + y * 197 + c * 61 + Math.floor((x * y * 7) / 32) + ((x ^ (y * 3)) & 15) * 9) & 255;
            const pa = (x * 29 + y * 53 + Math.floor((x * y) / 16)) & 255;
            data[i + 3] = pa < 96 ? pa : 255;
        }
    return { w, h, data };
}

const sha = (p: Picture) => createHash("sha256").update(p.data).digest("hex");
type Row = (number | string)[];
const rowWords = (row: Row) => (row.slice(2, 6) as string[]).map(word);
const rowBytes = (row: Row) => row.slice(6) as number[];

/** Runs the shader's `corner` and `bilinear` text: one rounded operation, conversion, floor or texel fetch per statement. */
function compileSampler(text: string): (src: Picture, ratio: [number, number], at: [number, number]) => number[] {
    const fn = (name: string) => programLines(`${text.slice(text.indexOf(`${name}(`)).split("\n}")[0]}\n}`);
    const corner = fn("float corner");
    const body = fn("vec4 bilinear");
    const op = /^(?:float (\w+) = |return )B\(([\w.]+|0\.5|1\.0) ([-+*]) ([\w.]+|0\.5|1\.0)\);$/;
    const decode = (k: number) => asFloat(DECODE_WORDS[k]);
    return (src, ratio, at) => {
        const env = new Map<string, number | number[]>([
            ["0.5", 0.5],
            ["1.0", 1],
            ["uRatio.x", ratio[0]],
            ["uRatio.y", ratio[1]],
            ["at.x", at[0]],
            ["at.y", at[1]],
        ]);
        const num = (e: Map<string, number | number[]>, name: string) => {
            const dot = /^(\w+)\.([xyzw])$/.exec(name);
            const v = dot && Array.isArray(e.get(dot[1])) ? (e.get(dot[1]) as number[])["xyzw".indexOf(dot[2])] : e.get(name);
            if (typeof v !== "number") throw new Error(`unknown operand ${name}`);
            return v;
        };
        const runCorner = (w: number[], p: number, q: number, r: number, s: number) => {
            const e = new Map<string, number | number[]>([
                ["w", w],
                ["p", p],
                ["q", q],
                ["r", r],
                ["s", s],
            ]);
            for (const line of corner) {
                const m = op.exec(line);
                if (line === "}") break;
                if (!m) throw new Error(`not one rounded operation: ${line}`);
                const v = f(apply(m[3])(num(e, m[2]), num(e, m[4])));
                if (!m[1]) return v;
                e.set(m[1], v);
            }
            throw new Error("no return");
        };
        const texel = (x: number, y: number) => {
            const cx = Math.min(src.w - 1, Math.max(0, x));
            const cy = Math.min(src.h - 1, Math.max(0, y));
            return [0, 1, 2, 3].map((c) => decode(src.data[4 * (cy * src.w + cx) + c]));
        };
        const forms: Array<[RegExp, (m: RegExpExecArray) => void]> = [
            [/^float (\w+) = B\(([\w.]+|0\.5|1\.0) ([-+*]) ([\w.]+|0\.5|1\.0)\);$/, (m) => env.set(m[1], f(apply(m[3])(num(env, m[2]), num(env, m[4]))))],
            [/^float (\w+) = float\(([\w.]+)\);$/, (m) => env.set(m[1], num(env, m[2]))],
            [/^float (\w+) = floor\((\w+)\);$/, (m) => env.set(m[1], Math.floor(num(env, m[2])))],
            [/^int (\w+) = int\((\w+)\);$/, (m) => env.set(m[1], num(env, m[2]))],
            [
                /^vec4 w = vec4\((\w+), (\w+), (\w+), (\w+)\);$/,
                (m) =>
                    env.set(
                        "w",
                        [m[1], m[2], m[3], m[4]].map((n) => num(env, n)),
                    ),
            ],
            [/^vec4 (\w+) = texel\((\w+)( \+ 1)?, (\w+)( \+ 1)?\);$/, (m) => env.set(m[1], texel(num(env, m[2]) + (m[3] ? 1 : 0), num(env, m[4]) + (m[5] ? 1 : 0)))],
        ];
        for (const line of body) {
            if (line.startsWith("return vec4(corner(")) {
                const calls = [...line.matchAll(/corner\(w, (\w+)\.([xyzw]), (\w+)\.\2, (\w+)\.\2, (\w+)\.\2\)/g)];
                if (calls.length !== 4 || calls.some((c, j) => c[2] !== "xyzw"[j])) throw new Error(`unexpected return: ${line}`);
                return calls.map((c) => runCorner(env.get("w") as number[], ...([c[1], c[3], c[4], c[5]].map((n) => num(env, `${n}.${c[2]}`)) as [number, number, number, number])));
            }
            const form = forms.find(([re]) => re.test(line));
            if (!form) throw new Error(`not one rounded operation: ${line}`);
            form[1](form[0].exec(line) as RegExpExecArray);
        }
        throw new Error("no return");
    };
}

describe("the camera effect's resample through the client's intermediate", () => {
    it("fits the intermediate into 1920x1280 by the client's binary32 rule: 1920x1080 at the 2560x1440 reference, 1:1 up to 1920x1280", () => {
        for (const [w, h, ew, eh] of resampled.sizes) expect(effectSize(w, h), `${w}x${h}`).toEqual([ew, eh]);
        expect(effectSize(2560, 1440)).toEqual([1920, 1080]);
        for (const [w, h] of [
            [1920, 1080],
            [1280, 720],
            [1920, 1280],
            [640, 360],
        ])
            expect(effectSize(w, h)).toEqual([w, h]);
        expect(resampled.sizes.length).toBe(214);
    });

    it("divides in exact integer arithmetic to the binary32 nearest the quotient", () => {
        const next = seeded(11);
        for (let n = 0; n < 4000; n++) {
            const a = 1 + (next() % 6000);
            const b = 1 + (next() % 6000);
            const q = div32(a, b);
            expect(q, `${a}/${b}`).toBe(f(q));
            const w = asWord(q);
            const off = (x: number) => {
                const d = BigInt(b) * exact(x) - BigInt(a) * SCALE;
                return d < 0n ? -d : d;
            };
            expect(off(w) <= off(w - 1) && off(w) <= off(w + 1), `${a}/${b}`).toBe(true);
        }
        expect([div32(2560, 1920), div32(1920, 2560), div32(1, 3)]).toEqual([f(4 / 3), 0.75, f(1 / 3)]);
    });

    it("the shader's sampler text, run statement by statement, gives the mirror's values on every pixel of small resamples", () => {
        const floatLines = GRAY_PASS_SAMPLER.split("\n")
            .map((l) => l.trim())
            .filter((l) => /^(float \w+ =|return B\()/.test(l) && / [-+*] /.test(l));
        expect(floatLines).toHaveLength(21);
        for (const line of floatLines) expect(line).toMatch(/^(float \w+ = |return )B\(([\w.]+|0\.5|1\.0) [-+*] ([\w.]+|0\.5|1\.0)\);$/);
        const run = compileSampler(GRAY_PASS_SAMPLER);
        for (const p of resampled.pairs) {
            const src = pattern(p.from[0], p.from[1]);
            const ratio: [number, number] = [div32(p.from[0], p.to[0]), div32(p.from[1], p.to[1])];
            for (const row of p.rows as Row[]) {
                const at: [number, number] = [row[0] as number, row[1] as number];
                expect(run(src, ratio, at).map(asWord), `${p.from}->${p.to} ${at}`).toEqual(rowWords(row));
            }
        }
    });

    it("the mirror's filter gives the Python reference's binary32 words and stored bytes, word for word, on every pixel of small resamples", () => {
        let rows = 0;
        for (const p of resampled.pairs) {
            const src = pattern(p.from[0], p.from[1]);
            for (const row of p.rows as Row[]) {
                const v = bilinearAt(src, p.to[0], p.to[1], row[0] as number, row[1] as number);
                expect(v.map(asWord), `${p.from}->${p.to} ${row.slice(0, 2)}`).toEqual(rowWords(row));
                expect(v.map(storeSearch)).toEqual(rowBytes(row));
                rows++;
            }
        }
        expect(rows).toBe(resampled.pairs.reduce((n, p) => n + p.to[0] * p.to[1], 0));
    });

    it("at every backing size the effect blit samples the Python reference's words and stores its bytes, and the copy back does too", () => {
        for (const c of resampled.cases) {
            const src = pattern(c.w, c.h);
            const p = { amount: asFloat(word(c.amountWord)), inverse: c.inverse };
            expect(effectSize(c.w, c.h)).toEqual(c.mid);
            const [mw, mh] = c.mid;
            for (const row of c.midRows as Row[]) {
                const v = bilinearAt(src, mw, mh, row[0] as number, row[1] as number);
                expect(v.map(asWord), `${c.w}x${c.h} ${c.amountWord} mid ${row.slice(0, 2)}`).toEqual(rowWords(row));
                expect(grayPassValues(v, p)).toEqual(rowBytes(row));
            }
            if (!c.viewRows) continue;
            const mid: Picture = { w: mw, h: mh, data: new Uint8Array(mw * mh * 4) };
            for (const row of c.viewRows as Row[]) {
                const near = (i: number, ratio: number, n: number) => {
                    const { at } = bilinearAxis(i, ratio);
                    return [at, at + 1].map((k) => Math.min(n - 1, Math.max(0, k)));
                };
                for (const ty of near(row[1] as number, div32(mh, c.h), mh)) for (const tx of near(row[0] as number, div32(mw, c.w), mw)) mid.data.set(grayPassValues(bilinearAt(src, mw, mh, tx, ty), p), 4 * (ty * mw + tx));
                const v = bilinearAt(mid, c.w, c.h, row[0] as number, row[1] as number);
                expect(v.map(asWord), `${c.w}x${c.h} ${c.amountWord} view ${row.slice(0, 2)}`).toEqual(rowWords(row));
                expect([...v.slice(0, 3).map(storeSearch), 255]).toEqual(rowBytes(row));
            }
        }
        expect(resampled.cases.filter((c) => c.viewRows).map((c) => `${c.w}x${c.h}`)).toEqual(["2560x1440", "2560x1440", "2560x1440", "2000x1500", "2000x1500", "2000x1500", "2400x1080", "2400x1080", "2400x1080"]);
    });

    const everyFrame = process.env.CAMERA_RESAMPLE_ALL === "1";
    const frames = resampled.cases.filter((c) => everyFrame || (c.amountWord === "3f800000" && [2560, 1280, 2000].includes(c.w)));
    it.each(frames.map((c) => [c.w, c.h, c.amountWord, c.inverse, c]))(
        "a %ix%i target at amount 0x%s, inverse %i: the whole intermediate and the whole view hash to the reference digests",
        (_w, _h, _a, _i, c) => {
            const cs = c as (typeof resampled.cases)[number];
            const src = pattern(cs.w, cs.h);
            expect(sha(src)).toBe(cs.sourceSha);
            const p = { amount: asFloat(word(cs.amountWord)), inverse: cs.inverse };
            expect(sha(grayPassDown(src, p))).toBe(cs.midSha);
            expect(sha(cameraEffectFrame(src, p))).toBe(cs.viewSha);
        },
        120000,
    );

    it("is the identity at 1:1: the copy keeps every colour byte, and the blit at amount 0 keeps the alpha at inverse 0 and inverts it at inverse 1", () => {
        const src = pattern(97, 61);
        const copy = cameraEffectFrame(src, null);
        const kept = grayPassDown(src, { amount: 0, inverse: 0 }, [97, 61]);
        const inverted = grayPassDown(src, { amount: 0, inverse: 1 }, [97, 61]);
        for (let i = 0; i < src.data.length; i++) {
            const alpha = i % 4 === 3;
            expect(copy.data[i]).toBe(alpha ? 255 : src.data[i]);
            expect(kept.data[i]).toBe(src.data[i]);
            expect(inverted.data[i]).toBe(255 - src.data[i]);
        }
        const full = cameraEffectFrame(src, { amount: 1, inverse: 0 });
        expect(Array.from(full.data.filter((_, i) => i % 4 === 3)).every((a) => a === 255)).toBe(true);
    });

    it("the material takes a new amount only when it moves by more than the client's 1e-5, starting from -1", () => {
        expect(asWord(MATERIAL_EQUALS)).toBe(0x3727c5ac);
        let held = -1;
        for (const [value, want] of resampled.gate) {
            held = gateMaterial(held, asFloat(word(value)));
            expect(hex(asWord(held)), value).toBe(want);
        }
        expect(gateMaterial(0, MATERIAL_EQUALS)).toBe(0);
        expect(gateMaterial(0, asFloat(0x3727c5ad))).toBe(asFloat(0x3727c5ad));
        expect(gateMaterial(-1, 0)).toBe(0);
        // 1.5 x 2^-41 against the word after the tolerance: the exact difference is 2^-42 past it, the single-precision one is it.
        expect(gateMaterial(asFloat(0x2b400000), asFloat(0x3727c5ad))).toBe(asFloat(0x2b400000));
        expect(gateMaterial(0, f(0.000011))).toBe(f(0.000011));
    });
});
