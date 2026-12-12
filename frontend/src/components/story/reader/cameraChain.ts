/** The camera effects' pass chain on a WebGL2 context: `planFx` says which program draws into which RGBA8 buffer, this runs it with the hand-written bilinear sampling (no GPU filtering) and the barrier-wrapped binary32 programs of `cameraFx`. */
import { type BufferId, type CameraFx, type ChaosFrame, type FxOp, planFx } from "./cameraFx";
import { CAMERA_BLIT_FRAG, chaosTrigValues, FX_VERT, fxFragment, opValues } from "./cameraFxShader";
import { DECODE_WORDS, div32, GRAY_COPY_FRAG, GRAY_PASS_FRAG, GRAY_WEIGHT_WORDS, THRESHOLD_WORDS } from "./grayPass";

export interface CameraChain {
    /** Draws the effects over the target onto the default framebuffer; false, with nothing drawn, when a program of the plan does not compile on this context. */
    present(source: WebGLTexture, width: number, height: number, fx: CameraFx, flipY: boolean): boolean;
    dispose(): void;
}

type ProgramKey = "gray" | "copyOpaque" | "copyKeep" | "chaos" | "chaosX" | "chaosY" | "postCopy" | "postBox" | "postMix" | "focusDown" | "focusV" | "focusH" | "ghost";

const keyOf = (op: FxOp): ProgramKey => (op.kind === "copy" ? (op.opaque ? "copyOpaque" : "copyKeep") : op.kind);

const FRAGMENTS: Record<ProgramKey, () => string> = {
    gray: () => GRAY_PASS_FRAG,
    copyOpaque: () => GRAY_COPY_FRAG,
    copyKeep: () => CAMERA_BLIT_FRAG,
    chaos: () => fxFragment("chaos"),
    chaosX: () => fxFragment("chaosBlurX"),
    chaosY: () => fxFragment("chaosBlurY"),
    postCopy: () => fxFragment("postCopy"),
    postBox: () => fxFragment("postBox"),
    postMix: () => fxFragment("postMix"),
    focusDown: () => fxFragment("focusDown"),
    focusV: () => fxFragment("focusV"),
    focusH: () => fxFragment("focusH"),
    ghost: () => fxFragment("focusGhost"),
};

interface Compiled {
    program: WebGLProgram;
    at: (name: string) => WebGLUniformLocation | null;
}

interface Buffer {
    tex: WebGLTexture | null;
    fbo: WebGLFramebuffer | null;
    w: number;
    h: number;
}

interface Source {
    tex: WebGLTexture | null;
    w: number;
    h: number;
    flip: number;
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
    const vs = compile(gl, gl.VERTEX_SHADER, FX_VERT);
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

/** The chain on a WebGL2 context, or null where the context cannot run it (WebGL1, a lost context, no vertex array). Programs compile on first use. */
export function createCameraChain(gl: WebGL2RenderingContext): CameraChain | null {
    if (typeof WebGL2RenderingContext === "undefined" || !(gl instanceof WebGL2RenderingContext) || gl.isContextLost()) return null;
    const vao = gl.createVertexArray();
    if (!vao) return null;
    const programs = new Map<ProgramKey, Compiled | null>();
    const buffers = new Map<BufferId, Buffer>();
    const get = (key: ProgramKey): Compiled | null => {
        if (programs.has(key)) return programs.get(key) ?? null;
        const program = link(gl, FRAGMENTS[key]());
        const compiled = program ? { program, at: (name: string) => gl.getUniformLocation(program, name) } : null;
        programs.set(key, compiled);
        return compiled;
    };
    const buffer = (id: BufferId, w: number, h: number): Buffer => {
        let b = buffers.get(id);
        if (!b) {
            b = { tex: gl.createTexture(), fbo: gl.createFramebuffer(), w: 0, h: 0 };
            buffers.set(id, b);
        }
        if (b.w === w && b.h === h) return b;
        gl.bindTexture(gl.TEXTURE_2D, b.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.tex, 0);
        b.w = w;
        b.h = h;
        return b;
    };
    const draw = (op: FxOp, c: Compiled, a: Source, b: Source | null, dst: Buffer | null, size: readonly [number, number], fx: CameraFx, values: Record<string, number>) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.fbo : null);
        gl.useProgram(c.program);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, a.tex);
        gl.uniform1ui(c.at("uZero"), 0);
        if (op.kind === "gray" || op.kind === "copy") {
            gl.uniform1i(c.at("uScene"), 0);
            gl.uniform1i(c.at("uFlipHeight"), a.flip);
            gl.uniform2i(c.at("uSourceSize"), a.w, a.h);
            gl.uniform2f(c.at("uRatio"), div32(a.w, size[0]), div32(a.h, size[1]));
            if (op.kind === "gray") {
                const p = (op.colour ?? fx.colour) as NonNullable<CameraFx["colour"]>;
                gl.uniform1f(c.at("uAmount"), Math.fround(p.amount));
                gl.uniform1f(c.at("uInverse"), Math.fround(p.inverse));
                gl.uniform3ui(c.at("uWeights"), GRAY_WEIGHT_WORDS[0], GRAY_WEIGHT_WORDS[1], GRAY_WEIGHT_WORDS[2]);
                gl.uniform1i(c.at("uOpaque"), op.opaque ? 1 : 0);
            }
        } else {
            gl.uniform1i(c.at("uSceneA"), 0);
            gl.uniform1uiv(c.at("DEC"), DECODE_WORDS);
            gl.uniform1uiv(c.at("THR"), THRESHOLD_WORDS);
            gl.uniform2i(c.at("uSizeA"), a.w, a.h);
            gl.uniform1i(c.at("uFlipA"), a.flip);
            if (b) {
                gl.activeTexture(gl.TEXTURE1);
                gl.bindTexture(gl.TEXTURE_2D, b.tex);
                gl.uniform1i(c.at("uSceneB"), 1);
                gl.uniform2i(c.at("uSizeB"), b.w, b.h);
                gl.uniform1i(c.at("uFlipB"), b.flip);
                gl.activeTexture(gl.TEXTURE0);
            }
            gl.uniform2f(c.at("uInvDst"), Math.fround(1 / size[0]), Math.fround(1 / size[1]));
            gl.uniform1i(c.at("uOpaque"), op.opaque ? 1 : 0);
            if (op.kind === "chaos") {
                const t = chaosTrigValues(fx.chaos as ChaosFrame);
                gl.uniform4f(c.at("uTrig"), t[0], t[1], t[2], t[3]);
            }
            for (const [name, v] of Object.entries(values)) {
                const loc = c.at(name);
                if (loc) gl.uniform1f(loc, v);
            }
        }
        gl.viewport(0, 0, size[0], size[1]);
        for (const cap of [gl.BLEND, gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.STENCIL_TEST, gl.CULL_FACE, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.DITHER, gl.RASTERIZER_DISCARD]) gl.disable(cap);
        gl.colorMask(true, true, true, true);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    return {
        present(source, width, height, fx, flipY) {
            const plan = planFx(width, height, fx);
            const ready = plan.ops.map((op) => get(keyOf(op)));
            if (ready.some((c) => c === null)) return false;
            const sources = new Map<BufferId, Source>([["cam", { tex: source, w: width, h: height, flip: flipY ? height : 0 }]]);
            plan.ops.forEach((op, i) => {
                const [dw, dh] = plan.sizes[op.dst];
                const dst = op.dst === "view" ? null : buffer(op.dst, dw, dh);
                const a = sources.get(op.src) as Source;
                const b = op.src2 ? (sources.get(op.src2) as Source) : null;
                draw(op, ready[i] as Compiled, a, b, dst, [dw, dh], fx, opValues(op, plan, fx.chaos));
                if (dst) sources.set(op.dst, { tex: dst.tex, w: dw, h: dh, flip: 0 });
            });
            gl.bindFramebuffer(gl.FRAMEBUFFER, null);
            gl.bindVertexArray(null);
            return true;
        },
        dispose() {
            for (const c of programs.values()) if (c) gl.deleteProgram(c.program);
            programs.clear();
            for (const b of buffers.values()) {
                gl.deleteFramebuffer(b.fbo);
                gl.deleteTexture(b.tex);
            }
            buffers.clear();
            gl.deleteVertexArray(vao);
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

/** Presents a rendered PIXI RenderTexture through the chain onto the renderer's canvas, then hands PIXI back a state it re-binds from scratch; false when nothing was drawn. */
export function drawCameraFxFromPixi(renderer: PixiRendererLike, target: PixiRenderTextureLike, chain: CameraChain, fx: CameraFx): boolean {
    const base = target.baseTexture;
    const tex = base._glTextures[renderer.CONTEXT_UID]?.texture;
    if (!tex) return false;
    const gl = renderer.gl;
    const held = (gl.getParameter?.(gl.CURRENT_PROGRAM) ?? null) as WebGLProgram | null;
    const reselect = gl.useProgram?.bind(gl);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const drawn = chain.present(tex, base.realWidth, base.realHeight, fx, true);
    reselect?.(held);
    renderer.reset();
    return drawn;
}
