import { afterEach, describe, expect, it, vi } from "vitest";
import { type CameraChain, createCameraChain, drawCameraFxFromPixi } from "./cameraChain";
import { type CameraFx, chaosMaterial, chaosTrig, planFx } from "./cameraFx";
import { CAMERA_BLIT_FRAG, FX_VERT, fxFragment } from "./cameraFxShader";
import { DECODE_WORDS, GRAY_COPY_FRAG, GRAY_PASS_FRAG, GRAY_WEIGHT_WORDS, THRESHOLD_WORDS } from "./grayPass";

afterEach(() => {
    vi.unstubAllGlobals();
});

const f = Math.fround;
type Call = [string, ...unknown[]];

const PIXI_PROGRAM = { program: "the one PIXI last bound" };

function fakeGl(fail: "none" | "compile" | "link" = "none") {
    class Gl2 {}
    vi.stubGlobal("WebGL2RenderingContext", Gl2);
    const calls: Call[] = [];
    let ids = 0;
    const answers: Record<string, (...a: unknown[]) => unknown> = {
        createShader: () => ({ shader: ++ids }),
        createProgram: () => ({ program: ++ids }),
        createVertexArray: () => ({ vao: ++ids }),
        createTexture: () => ({ texture: ++ids }),
        createFramebuffer: () => ({ framebuffer: ++ids }),
        getShaderParameter: () => fail !== "compile",
        getProgramParameter: () => fail !== "link",
        getUniformLocation: (_p, name) => name,
        isContextLost: () => false,
        getParameter: (what) => (what === "CURRENT_PROGRAM" ? PIXI_PROGRAM : null),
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

const chaos = (amount = 0.6, time = 1.25) => ({ material: chaosMaterial("chaos_none", "chaos_normal", amount), time });
const POST = { mix: 1, spread: 0.5, rest: 0.5, down: 4 as const, iterations: 4 as const };
const SRC = { tex: "camera target" } as unknown as WebGLTexture;
const sources = (calls: Call[]) => calls.filter(([n]) => n === "shaderSource").map((c) => c[2]);
const draws = (calls: Call[]) => calls.flatMap((c, i) => (c[0] === "drawArrays" ? [i] : []));

/** The calls of each draw: from after the previous draw to its own. */
function perDraw(calls: Call[]): Call[][] {
    const out: Call[][] = [];
    let from = 0;
    for (const i of draws(calls)) {
        out.push(calls.slice(from, i + 1));
        from = i + 1;
    }
    return out;
}

const uniform = (group: Call[], kind: string, name: string) =>
    group
        .filter(([n, u]) => n === kind && u === name)
        .at(-1)
        ?.slice(2);
const viewport = (group: Call[]) =>
    group
        .filter(([n]) => n === "viewport")
        .at(-1)
        ?.slice(1);
const target = (group: Call[]) => group.filter(([n]) => n === "bindFramebuffer").at(-1)?.[2];

describe("creating the chain", () => {
    it("declines a context that is not WebGL2", () => {
        expect(createCameraChain({} as WebGL2RenderingContext)).toBeNull();
        class Gl2 {}
        vi.stubGlobal("WebGL2RenderingContext", Gl2);
        expect(createCameraChain({ isContextLost: () => false } as unknown as WebGL2RenderingContext)).toBeNull();
    });

    it("compiles nothing until an effect stands, then only the programs its plan draws", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        expect(sources(calls)).toEqual([]);
        expect(chain.present(SRC, 64, 36, { colour: null, chaos: chaos(), post: null }, true)).toBe(true);
        expect(sources(calls)).toEqual([FX_VERT, fxFragment("chaos"), FX_VERT, fxFragment("chaosBlurX"), FX_VERT, fxFragment("chaosBlurY")]);
        calls.length = 0;
        chain.present(SRC, 2560, 1440, { colour: null, chaos: chaos(), post: null }, true);
        expect(sources(calls)).toEqual([FX_VERT, GRAY_COPY_FRAG]);
        calls.length = 0;
        chain.present(SRC, 64, 36, { colour: { amount: 1, inverse: 0 }, chaos: chaos(), post: POST }, true);
        expect(sources(calls)).toEqual([FX_VERT, GRAY_PASS_FRAG, FX_VERT, fxFragment("postCopy"), FX_VERT, fxFragment("postBox"), FX_VERT, fxFragment("postMix")]);
        calls.length = 0;
        chain.present(SRC, 2560, 1440, { colour: { amount: 1, inverse: 0 }, chaos: null, post: POST }, true);
        expect(sources(calls)).toEqual([FX_VERT, CAMERA_BLIT_FRAG]);
    });

    it("returns false before drawing anything when a program of the plan will not compile or link", () => {
        for (const fail of ["compile", "link"] as const) {
            const { gl, calls } = fakeGl(fail);
            const chain = createCameraChain(gl) as CameraChain;
            expect(chain.present(SRC, 64, 36, { colour: null, chaos: chaos(), post: null }, true)).toBe(false);
            expect(draws(calls)).toEqual([]);
            const count = (name: string) => calls.filter(([n]) => n === name).length;
            expect(count("deleteShader")).toBe(count("createShader"));
            expect(count("deleteProgram")).toBe(count("createProgram"));
        }
    });
});

describe("drawing the chain", () => {
    it("chaos at a 2560x1440 backing: three blits through 1920x1080 intermediates, then the copy back opaque onto the view", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        const fx: CameraFx = { colour: null, chaos: chaos(), post: null };
        calls.length = 0;
        expect(chain.present(SRC, 2560, 1440, fx, true)).toBe(true);
        expect(calls.filter(([n]) => n === "texImage2D")).toEqual(Array.from({ length: 3 }, () => ["texImage2D", "TEXTURE_2D", 0, "RGBA8", 1920, 1080, 0, "RGBA", "UNSIGNED_BYTE", null]));
        const groups = perDraw(calls.slice(calls.findIndex(([n]) => n === "useProgram")));
        expect(groups).toHaveLength(4);
        const [first, blurX, blurY, copy] = groups;
        expect(viewport(first)).toEqual([0, 0, 1920, 1080]);
        expect(uniform(first, "uniform2i", "uSizeA")).toEqual([2560, 1440]);
        expect(uniform(first, "uniform1uiv", "DEC")).toEqual([DECODE_WORDS]);
        expect(uniform(first, "uniform1uiv", "THR")).toEqual([THRESHOLD_WORDS]);
        expect(uniform(first, "uniform1i", "uFlipA")).toEqual([1440]);
        expect(uniform(first, "uniform2f", "uInvDst")).toEqual([f(1 / 1920), f(1 / 1080)]);
        expect(uniform(first, "uniform4f", "uTrig")).toEqual(chaosTrig(1.25, chaos().material.phase));
        expect(uniform(first, "uniform1f", "uTime_y")).toEqual([1.25]);
        expect(uniform(first, "uniform1f", "uWeight")).toEqual([chaos().material.weight]);
        expect(uniform(first, "uniform1ui", "uZero")).toEqual([0]);
        expect(uniform(first, "uniform1i", "uOpaque")).toEqual([0]);
        expect([uniform(blurX, "uniform2i", "uSizeA"), uniform(blurX, "uniform1i", "uFlipA"), viewport(blurX)]).toEqual([[1920, 1080], [0], [0, 0, 1920, 1080]]);
        expect(uniform(blurX, "uniform1f", "uRcpMaskSmoothness")).toEqual([f(1 / chaos().material.maskSmoothness)]);
        expect([uniform(blurX, "uniform1f", "uMainTex_TexelSize_x"), uniform(blurX, "uniform1f", "uMainTex_TexelSize_y"), uniform(blurX, "uniform1f", "uBlurSize")]).toEqual([[f(1 / 1920)], [f(1 / 1080)], [chaos().material.blurSize]]);
        expect(target(blurY)).not.toBeNull();
        expect([target(copy), viewport(copy), uniform(copy, "uniform2f", "uRatio"), uniform(copy, "uniform1i", "uFlipHeight")]).toEqual([null, [0, 0, 2560, 1440], [0.75, 0.75], [0]]);
        expect(calls.filter(([n]) => n === "drawArrays")).toHaveLength(4);
    });

    it("at 1:1 the last chaos blit writes the view itself, opaque, and a second frame reuses its textures", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        const fx: CameraFx = { colour: null, chaos: chaos(), post: null };
        chain.present(SRC, 1280, 720, fx, true);
        calls.length = 0;
        chain.present(SRC, 1280, 720, { ...fx, chaos: chaos(0.6, 2) }, true);
        expect(calls.filter(([n]) => n === "texImage2D")).toEqual([]);
        const groups = perDraw(calls.slice(calls.findIndex(([n]) => n === "useProgram")));
        expect(groups).toHaveLength(3);
        expect([target(groups[2]), uniform(groups[2], "uniform1i", "uOpaque")]).toEqual([null, [1]]);
        expect(uniform(groups[0], "uniform4f", "uTrig")).toEqual(chaosTrig(2, chaos().material.phase));
    });

    it("the post stack at 2560x1440: the quarter-size targets, the Kawase step of each pass, the uber mix onto the view", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        calls.length = 0;
        chain.present(SRC, 2560, 1440, { colour: null, chaos: null, post: POST }, true);
        expect(calls.filter(([n]) => n === "texImage2D")).toEqual(Array.from({ length: 2 }, () => ["texImage2D", "TEXTURE_2D", 0, "RGBA8", 640, 360, 0, "RGBA", "UNSIGNED_BYTE", null]));
        const groups = perDraw(calls.slice(calls.findIndex(([n]) => n === "useProgram")));
        expect(groups).toHaveLength(6);
        expect(groups.map(viewport)).toEqual([
            [0, 0, 640, 360],
            [0, 0, 640, 360],
            [0, 0, 640, 360],
            [0, 0, 640, 360],
            [0, 0, 640, 360],
            [0, 0, 2560, 1440],
        ]);
        expect(groups.slice(1, 5).map((g) => uniform(g, "uniform1f", "uHGMobileBlurSettings_y"))).toEqual([[0.5], [1.5], [2.5], [2.5]]);
        expect(uniform(groups[1], "uniform1f", "uMainTex_TexelSize_x")).toEqual([f(1 / 640)]);
        expect(uniform(groups[1], "uniform1f", "uHGMobileBlurSettings_z")).toEqual([0.5]);
        const mix = groups[5];
        expect([uniform(mix, "uniform1f", "uHGMobileBlurSettings_x"), uniform(mix, "uniform2i", "uSizeA"), uniform(mix, "uniform2i", "uSizeB"), uniform(mix, "uniform1i", "uFlipA"), uniform(mix, "uniform1i", "uFlipB"), target(mix), uniform(mix, "uniform1i", "uOpaque")]).toEqual([
            [1],
            [2560, 1440],
            [640, 360],
            [1440],
            [0],
            null,
            [1],
        ]);
        expect(uniform(groups[0], "uniform1i", "uFlipA")).toEqual([1440]);
        expect(uniform(groups[1], "uniform1i", "uFlipA")).toEqual([0]);
    });

    it("grayscale with chaos and the post stack: the grey blit reads SCRN_DFT, writes the camera copy, which the post stack reads unflipped", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        const fx: CameraFx = { colour: { amount: 0.3, inverse: 1 }, chaos: chaos(), post: { ...POST, iterations: 1 } };
        calls.length = 0;
        chain.present(SRC, 2560, 1440, fx, true);
        const groups = perDraw(calls.slice(calls.findIndex(([n]) => n === "useProgram")));
        const plan = planFx(2560, 1440, fx);
        expect(groups).toHaveLength(plan.ops.length);
        const gray = groups[3];
        expect([uniform(gray, "uniform1f", "uAmount"), uniform(gray, "uniform1f", "uInverse"), uniform(gray, "uniform3ui", "uWeights"), uniform(gray, "uniform1i", "uOpaque"), viewport(gray)]).toEqual([[f(0.3)], [1], [...GRAY_WEIGHT_WORDS], [0], [0, 0, 2560, 1440]]);
        expect(uniform(gray, "uniform2f", "uRatio")).toEqual([0.75, 0.75]);
        const copyFrom = groups[4];
        expect(uniform(copyFrom, "uniform1i", "uFlipA")).toEqual([0]);
        expect(uniform(copyFrom, "uniform2i", "uSizeA")).toEqual([2560, 1440]);
        expect(uniform(groups.at(-1) as Call[], "uniform2i", "uSizeA")).toEqual([2560, 1440]);
        expect(uniform(groups.at(-1) as Call[], "uniform1i", "uFlipA")).toEqual([0]);
    });

    it("leaves the state for PIXI to rebuild and deletes everything it made on dispose", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        chain.present(SRC, 2560, 1440, { colour: { amount: 1, inverse: 0 }, chaos: chaos(), post: POST }, true);
        expect(calls.at(-1)).toEqual(["bindVertexArray", null]);
        expect(calls.filter(([n]) => n === "bindFramebuffer").at(-1)).toEqual(["bindFramebuffer", "FRAMEBUFFER", null]);
        for (const cap of ["BLEND", "SCISSOR_TEST", "DEPTH_TEST", "STENCIL_TEST", "DITHER", "SAMPLE_ALPHA_TO_COVERAGE"]) expect(calls).toContainEqual(["disable", cap]);
        chain.dispose();
        const count = (name: string) => calls.filter(([n]) => n === name).length;
        for (const [made, gone] of [
            ["createProgram", "deleteProgram"],
            ["createTexture", "deleteTexture"],
            ["createFramebuffer", "deleteFramebuffer"],
            ["createVertexArray", "deleteVertexArray"],
        ])
            expect([made, count(gone)]).toEqual([made, count(made)]);
    });
});

describe("handing the PIXI target to the chain", () => {
    it("binds the default framebuffer, presents the target's texture flipped, and resets PIXI; a target with no GL texture draws nothing", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        const reset = vi.fn();
        const texture = { tex: "base" } as unknown as WebGLTexture;
        const renderer = { gl, CONTEXT_UID: 7, reset };
        const target = { baseTexture: { realWidth: 64, realHeight: 36, _glTextures: { 7: { texture } } as Record<number, { texture: WebGLTexture }> } };
        calls.length = 0;
        expect(drawCameraFxFromPixi(renderer, target, chain, { colour: null, chaos: chaos(), post: null })).toBe(true);
        expect(calls.find(([n]) => n === "bindFramebuffer")).toEqual(["bindFramebuffer", "FRAMEBUFFER", null]);
        expect(calls).toContainEqual(["bindTexture", "TEXTURE_2D", texture]);
        expect(calls).toContainEqual(["uniform1i", "uFlipA", 36]);
        expect(reset).toHaveBeenCalledTimes(1);
        calls.length = 0;
        expect(drawCameraFxFromPixi(renderer, { baseTexture: { ...target.baseTexture, _glTextures: {} } }, chain, { colour: null, chaos: chaos(), post: null })).toBe(false);
        expect(draws(calls)).toEqual([]);
    });
});

describe("giving PIXI back the program it last bound", () => {
    it("selects the program that was current before the chain, then resets, so PIXI's own uniform sync lands on its program", () => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        const reset = vi.fn(() => calls.push(["reset"]));
        const texture = { tex: "base" } as unknown as WebGLTexture;
        const target = { baseTexture: { realWidth: 64, realHeight: 36, _glTextures: { 7: { texture } } as Record<number, { texture: WebGLTexture }> } };
        calls.length = 0;
        drawCameraFxFromPixi({ gl, CONTEXT_UID: 7, reset }, target, chain, { colour: null, chaos: chaos(), post: null, focus: { colour: 0, blur: true } });
        const names = calls.map(([n]) => n);
        const get = names.indexOf("getParameter");
        const last = names.lastIndexOf("useProgram");
        expect(get).toBeGreaterThanOrEqual(0);
        expect(get).toBeLessThan(names.indexOf("useProgram"));
        expect(calls[last]).toEqual(["useProgram", PIXI_PROGRAM]);
        expect(calls.slice(names.indexOf("useProgram")).filter(([n, p]) => n === "useProgram" && p === null)).toEqual([]);
        expect(names.indexOf("reset")).toBeGreaterThan(last);
    });
});

describe("the focus-out chain on the context", () => {
    const present = (fx: CameraFx, w = 2560, h = 1440) => {
        const { gl, calls } = fakeGl();
        const chain = createCameraChain(gl) as CameraChain;
        expect(chain.present(SRC, w, h, fx, true)).toBe(true);
        return { calls, groups: perDraw(calls) };
    };

    it("draws the downsample into 480 x 270, the grey at full strength, both blur passes, the copy and the ghost blend, in the client's order", () => {
        const { groups } = present({ colour: null, chaos: null, post: null, focus: { colour: 1, blur: true } });
        expect(groups).toHaveLength(7);
        expect(groups.map(viewport)).toEqual([
            [0, 0, 480, 270],
            [0, 0, 480, 270],
            [0, 0, 480, 270],
            [0, 0, 480, 270],
            [0, 0, 1920, 1080],
            [0, 0, 1920, 1080],
            [0, 0, 2560, 1440],
        ]);
        expect(uniform(groups[0], "uniform1f", "uTexel_x")).toEqual([f(1 / 2560)]);
        expect(uniform(groups[0], "uniform1f", "uTexel_y")).toEqual([f(1 / 1440)]);
        expect(uniform(groups[1], "uniform1f", "uAmount")).toEqual([1]);
        expect(uniform(groups[1], "uniform1f", "uInverse")).toEqual([0]);
        expect(uniform(groups[2], "uniform1f", "uParameter_x")).toEqual([1]);
        expect(uniform(groups[2], "uniform1f", "uTexel_y")).toEqual([f(1 / 270)]);
        expect(uniform(groups[3], "uniform1f", "uTexel_x")).toEqual([f(1 / 480)]);
        expect(uniform(groups[5], "uniform1i", "uSceneB")).toEqual([1]);
        expect(uniform(groups[5], "uniform2i", "uSizeB")).toEqual([1920, 1080]);
        expect(uniform(groups[5], "uniform2i", "uSizeA")).toEqual([480, 270]);
    });

    it("the inverse runs the same grey program with the amount at 0 and the inverse at 1", () => {
        const { groups } = present({ colour: null, chaos: null, post: null, focus: { colour: 2, blur: true } });
        expect(uniform(groups[1], "uniform1f", "uAmount")).toEqual([0]);
        expect(uniform(groups[1], "uniform1f", "uInverse")).toEqual([1]);
    });

    it("compiles the four focus programs, each once, and runs focus before the camera grayscale", () => {
        const { calls, groups } = present({ colour: { amount: 0.5, inverse: 0 }, chaos: null, post: null, focus: { colour: 0, blur: true } });
        const src = sources(calls);
        for (const name of ["focusDown", "focusV", "focusH", "focusGhost"] as const) expect(src.filter((s) => s === fxFragment(name))).toHaveLength(1);
        expect(groups.length).toBeGreaterThan(5);
        expect(uniform(groups.at(-1) as Call[], "uniform1f", "uAmount")).toEqual([0.5]);
    });
});
