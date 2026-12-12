/**
 * One WebGL context per stage drawing every scene-camera segment: the segments render in order into one RGBA8 target the
 * canvas backing size, and one present puts it on the view, the scene's one canvas, through the camera colour pass.
 */
import * as PIXI from "pixi.js";
import { grabBeginFrame, grabCounters, grabHeld, grabRelease } from "#/components/operators/detail/impl/components/dynillust/grabPass";
import { CANVAS_W } from "#/lib/story/canvas";
import { countReaderUnhandled } from "#/lib/story/spellSticker";
import { type CameraChain, createCameraChain, drawCameraFxFromPixi } from "./cameraChain";
import { type CameraFx, chaosMaterial, type FocusFrame } from "./cameraFx";
import { CAMERA_BLIT_FRAG, FX_VERT, fxFragment } from "./cameraFxShader";
import { additiveOverPage, claimContext, effectProgramSources, ensureAdditiveSpriteBoost } from "./effectStage";
import { createGrayPass, drawGrayPassFromPixi, GRAY_COPY_FRAG, GRAY_PASS_FRAG, GRAY_PASS_VERT, type GrayPass, type GrayPassParams, type PresentKind } from "./grayPass";
import { type Affine, compose, type FocusPiece, focusOf, focusPieces, SCENE_SEGMENTS, type SceneGraph, type SceneLayerOutput, type SceneSegment, SHAKEN_SEGMENTS, scale, translate, urlsOf } from "./sceneGraph";
import { BLUR_PASSES, GHOST_RIM_FRAG, GHOST_RIM_VERT, type MirrorLook, RAMP_FRAG, SceneMirror } from "./sceneMirror";
import { cameraColorMatrix } from "./stageFx";

/** At the 2560x1440 reference the client runs camera effects through a 1920x1080 RGBA8 intermediate (`effectSize`, bilinear down, then up): "reference" models it, "none" would run the pass 1:1 on the scene target. */
export const CAMERA_EFFECT_RESAMPLE: "none" | "reference" = "reference";

export const sceneCounters = { renderers: 0, live: 0, losses: 0, unsupported: 0, textures: 0, frames: 0, presents: 0, passes: 0, chains: 0 };

type ContextClaim = (kind?: "band" | "overlay") => (() => void) | null;

export interface SceneRendererOptions {
    /** The shared context budget; the effect stage's when not given. */
    claim?: ContextClaim;
    /** Called on each new PixiJS renderer before it draws: the effect stage's blend table when not given. */
    adopt?: (renderer: PIXI.Renderer) => void;
    loadBitmap?: (url: string, signal: AbortSignal) => Promise<ImageBitmap | null>;
    resolution?: () => number;
    /** The camera colour pass on a new renderer; `createGrayPass` on its context when not given. */
    pass?: (renderer: PIXI.Renderer) => GrayPass | null;
    /** The Chaos and post-blur chain on a new renderer; `createCameraChain` on its context when not given. */
    chain?: (renderer: PIXI.Renderer) => CameraChain | null;
    /** Called once the scene is in the target and on the view: what a pixel check reads. */
    inspect?: (renderer: PIXI.Renderer, target: PIXI.RenderTexture) => void;
}

export async function loadStraightBitmap(url: string, signal: AbortSignal): Promise<ImageBitmap | null> {
    const res = await fetch(url, { mode: "cors", signal });
    if (!res.ok) return null;
    return createImageBitmap(await res.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
}

/** Scene target to view, the one place the scene reaches it: the camera effects' pass chain when Chaos or the post blur stands, else the exact camera colour pass, an opaque copy while no effect runs; with no pass (WebGL1) a plain copy carrying the colour as the approximate matrix. */
export function presentScene(renderer: PIXI.Renderer, target: PIXI.RenderTexture, copy: PIXI.Sprite, colour: GrayPassParams | null, pass: GrayPass | null, fx?: { chain: CameraChain | null; chaos: CameraFx["chaos"]; post: CameraFx["post"]; focus?: FocusFrame | null }): PresentKind | "chain" | "plain" {
    if (fx?.chain && (fx.chaos || fx.post || fx.focus) && drawCameraFxFromPixi(renderer, target, fx.chain, { colour, chaos: fx.chaos, post: fx.post, focus: fx.focus })) return "chain";
    if (pass) {
        const kind = drawGrayPassFromPixi(renderer, target, pass, colour, CAMERA_EFFECT_RESAMPLE === "reference");
        if (kind) return kind;
    }
    copy.texture = target;
    if (colour) {
        const matrix = (copy.filters?.[0] as PIXI.ColorMatrixFilter | undefined) ?? new PIXI.ColorMatrixFilter();
        matrix.matrix = cameraColorMatrix(colour.amount, colour.inverse) as PIXI.ColorMatrix;
        copy.filters = [matrix];
    } else copy.filters = null;
    renderer.render(copy, { clear: true });
    return "plain";
}

interface TextureEntry {
    texture: PIXI.Texture | null;
    abort: AbortController;
    failed: boolean;
}

/** Every program the scene's context compiles: its own filters and pass, and the programs of the effect bands and key visuals it hosts. */
export function sceneShaderSources(): Array<{ name: string; vertex: string; fragment: string; webgl2: boolean }> {
    const blur = new PIXI.BlurFilter(1, BLUR_PASSES);
    const filters: Array<[string, PIXI.Filter]> = [
        ["black ramp", new PIXI.Filter(undefined, RAMP_FRAG)],
        ["shadow blur x", blur.blurXFilter],
        ["shadow blur y", blur.blurYFilter],
        ["camera colour matrix", new PIXI.ColorMatrixFilter()],
    ];
    const own = [
        ...filters.map(([name, f]) => ({ name, vertex: f.program.vertexSrc, fragment: f.program.fragmentSrc, webgl2: false })),
        { name: "camera colour pass", vertex: GRAY_PASS_VERT, fragment: GRAY_PASS_FRAG, webgl2: true },
        { name: "camera colour copy", vertex: GRAY_PASS_VERT, fragment: GRAY_COPY_FRAG, webgl2: true },
        { name: "camera hand-over copy", vertex: GRAY_PASS_VERT, fragment: CAMERA_BLIT_FRAG, webgl2: true },
        ...(["chaos", "chaosBlurX", "chaosBlurY", "postCopy", "postBox", "postMix", "focusDown", "focusV", "focusH", "focusGhost"] as const).map((n) => ({ name: `camera fx ${n}`, vertex: FX_VERT, fragment: fxFragment(n), webgl2: true })),
    ];
    const ghostVertex = PIXI.BatchRenderer.defaultVertexSrc;
    const ghostTemplate = ghostFragment();
    const ghostProgram = PIXI.Program.from(ghostVertex, ghostTemplate.replace(/%count%/gi, "16").replace(/%forloop%/gi, new PIXI.BatchShaderGenerator(ghostVertex, ghostTemplate).generateSampleSrc(16)));
    const ghost = { name: "ghost sprites", vertex: ghostProgram.vertexSrc, fragment: ghostProgram.fragmentSrc, webgl2: false };
    const rimProgram = PIXI.Program.from(GHOST_RIM_VERT, GHOST_RIM_FRAG);
    const rim = { name: "ghost rim", vertex: rimProgram.vertexSrc, fragment: rimProgram.fragmentSrc, webgl2: false };
    const hosted = effectProgramSources().map(({ name, vertex, fragment, webgl2 }) => {
        const p = PIXI.Program.from(vertex, fragment);
        return { name, vertex: p.vertexSrc, fragment: p.fragmentSrc, webgl2: webgl2 === true };
    });
    return [...own, ghost, rim, ...hosted];
}

export const STENCIL_WARNING = "Provided WebGL context does not have a stencil buffer, masks may not render correctly";

/** PixiJS's once-a-page precision probe gets `gl` instead of a context of its own; a mask draws into the target's own stencil, so the view's stencil warning is dropped. */
export function onOneContext<T>(gl: PIXI.IRenderingContext, make: () => T): T {
    const adapter = PIXI.settings.ADAPTER;
    const createCanvas = adapter.createCanvas;
    const warn = console.warn;
    adapter.createCanvas = (w, h) => {
        const c = createCanvas(w, h) as HTMLCanvasElement;
        const own = c.getContext.bind(c);
        c.getContext = ((kind: string, ...rest: unknown[]) => (/webgl/.test(kind) ? gl : (own as (k: string, ...r: unknown[]) => unknown)(kind, ...rest))) as typeof c.getContext;
        return c;
    };
    console.warn = (...args: unknown[]) => {
        if (args[0] !== STENCIL_WARNING) warn(...args);
    };
    try {
        new PIXI.Program();
        return make();
    } finally {
        adapter.createCanvas = createCanvas;
        console.warn = warn;
    }
}

const CONTEXT_ATTRIBUTES: WebGLContextAttributes = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false };
const VIEW_STYLE = { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" } as const;
const EMPTY = "empty";

/** The ghost graphic's state: `ColorMask` Alpha (the materials' `_ColorMask` 1), `Blend SrcAlpha OneMinusSrcAlpha, One One` and `BlendOp Add, RevSub`: the colour under it is untouched and the alpha loses a. Its sprites draw through the AlphaGhost program's discard. */
export const GHOST_LOOK: MirrorLook = { tint: 0x000000, blend: PIXI.BLEND_MODES.SUBTRACT, plugin: "storyGhostBatch", rim: true };

export const GHOST_DISCARD = "0.00999999978";

/** AlphaGhost's `if (texAlpha x clip - 0.01 < 0) discard`, the clip rect being open on these graphics. */
export function ghostFragment(): string {
    return PIXI.BatchRenderer.defaultFragmentTemplate.replace("gl_FragColor = color * vColor;", `if (color.a < ${GHOST_DISCARD}) discard;\n    gl_FragColor = color * vColor;`);
}

let ghostBatchReady = false;

/** Registers the ghost sprite batch; renderer plugins are built with the renderer, so it runs before the `Renderer` is constructed. */
export function ensureGhostBatch(): void {
    if (ghostBatchReady) return;
    ghostBatchReady = true;
    const fragment = ghostFragment();
    class GhostBatchRenderer extends PIXI.BatchRenderer {
        constructor(renderer: PIXI.Renderer) {
            super(renderer);
            this.shaderGenerator = new PIXI.BatchShaderGenerator(PIXI.BatchRenderer.defaultVertexSrc, fragment);
        }
    }
    PIXI.extensions.add({ name: GHOST_LOOK.plugin as string, type: PIXI.ExtensionType.RendererPlugin, ref: GhostBatchRenderer });
}

export function ghostBlend(renderer: unknown): void {
    const r = renderer as { gl?: WebGLRenderingContext; state?: { blendModes?: number[][] } };
    const modes = r.state?.blendModes;
    if (!r.gl || !modes) return;
    modes[PIXI.BLEND_MODES.SUBTRACT] = [r.gl.SRC_ALPHA, r.gl.ONE_MINUS_SRC_ALPHA, r.gl.ONE, r.gl.ONE, r.gl.FUNC_ADD, r.gl.FUNC_REVERSE_SUBTRACT];
}

interface MaskRenderer {
    gl: Pick<WebGLRenderingContext, "colorMask">;
    stencil?: { push: (...a: never[]) => unknown; pop: (...a: never[]) => unknown };
}

/** Runs `draw` with only alpha writable. PixiJS's stencil path hands its mask data's full colour mask back after every push and pop, so the alpha-only mask is asserted again after each. */
export function withAlphaOnly(renderer: MaskRenderer, draw: () => void): void {
    const { gl, stencil } = renderer;
    const assert = () => gl.colorMask(false, false, false, true);
    const own = stencil ? { push: stencil.push, pop: stencil.pop } : null;
    if (stencil && own) {
        for (const name of ["push", "pop"] as const) {
            const original = own[name];
            stencil[name] = function (this: unknown, ...args: never[]) {
                const out = original.apply(this, args);
                assert();
                return out;
            };
        }
    }
    assert();
    try {
        draw();
    } finally {
        if (stencil && own) {
            stencil.push = own.push;
            stencil.pop = own.pop;
        }
        gl.colorMask(true, true, true, true);
    }
}

const passOn = (renderer: PIXI.Renderer): GrayPass | null => createGrayPass(renderer.gl as WebGL2RenderingContext);
const chainOn = (renderer: PIXI.Renderer): CameraChain | null => createCameraChain(renderer.gl as WebGL2RenderingContext);

export class SceneRenderer {
    private renderer: PIXI.Renderer | null = null;
    private target: PIXI.RenderTexture | null = null;
    private copy: PIXI.Sprite | null = null;
    private pass: GrayPass | null = null;
    private passMissing = false;
    private chain: CameraChain | null = null;
    private chainMissing = false;
    private grabMissing = false;
    private fxNow = 0;
    private readonly stack = new PIXI.Container();
    private readonly mirrors = new Map<SceneSegment, SceneMirror>();
    private readonly pieces = new Map<string, { mirror: SceneMirror; ghost: SceneMirror | null }>();
    private readonly textures = new Map<string, TextureEntry>();
    private drawn: string | null = null;
    private release: (() => void) | null = null;
    private readonly claim: ContextClaim;
    private readonly adopt: (renderer: PIXI.Renderer) => void;
    private unsubscribe: () => void;
    private resize: ResizeObserver | null = null;
    private queued = false;
    private inFrame = false;
    private raf = 0;
    private lost = false;
    private unsupported = false;
    private destroyed = false;
    private cssW = 0;
    private cssH = 0;
    private res = 1;

    constructor(
        private readonly host: HTMLElement,
        private readonly graph: SceneGraph,
        private readonly opts: SceneRendererOptions = {},
    ) {
        this.claim = opts.claim ?? claimContext;
        this.adopt = opts.adopt ?? ((r) => additiveOverPage(r));
        this.unsubscribe = graph.onChange(() => this.schedule());
        this.resize = new ResizeObserver(() => this.layout());
        this.resize.observe(host);
        this.schedule();
    }

    private readonly onLost = (ev: Event) => {
        ev.preventDefault();
        sceneCounters.losses += 1;
        this.lost = true;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.graph.contextLost();
    };

    /** Everything on the GPU went with the context: the graph is the whole state, so the scene is rebuilt from it and the hosted trees from their owners. */
    private readonly onRestored = () => {
        if (!this.lost || this.destroyed) return;
        this.lost = false;
        this.teardown();
        this.graph.contextRestored();
        this.schedule();
    };

    private ensure(): boolean {
        if (this.renderer) return true;
        if (this.unsupported || this.lost) return false;
        const release = this.claim("band");
        if (!release) {
            this.unsupported = true;
            return false;
        }
        const view = document.createElement("canvas");
        const gl = (view.getContext("webgl2", CONTEXT_ATTRIBUTES) ?? view.getContext("webgl", CONTEXT_ATTRIBUTES)) as PIXI.IRenderingContext | null;
        try {
            if (!gl) throw new Error("no WebGL");
            this.measure();
            ensureAdditiveSpriteBoost();
            ensureGhostBatch();
            this.renderer = onOneContext(gl, () => new PIXI.Renderer({ view, context: gl, width: this.cssW, height: this.cssH, resolution: this.res, backgroundAlpha: 0, antialias: false, autoDensity: false }));
        } catch {
            release();
            this.unsupported = true;
            sceneCounters.unsupported += 1;
            countReaderUnhandled("webgl:scene-unsupported");
            return false;
        }
        this.adopt(this.renderer);
        ghostBlend(this.renderer);
        this.release = release;
        sceneCounters.renderers += 1;
        sceneCounters.live += 1;
        this.pass = (this.opts.pass ?? passOn)(this.renderer);
        if (this.pass) sceneCounters.passes += 1;
        else if (!this.passMissing) {
            this.passMissing = true;
            countReaderUnhandled("webgl:gray-pass-unsupported");
        }
        this.chain = (this.opts.chain ?? chainOn)(this.renderer);
        if (this.chain) sceneCounters.chains += 1;
        Object.assign(view.style, VIEW_STYLE);
        view.setAttribute("aria-hidden", "true");
        view.addEventListener("webglcontextlost", this.onLost);
        view.addEventListener("webglcontextrestored", this.onRestored);
        this.target = PIXI.RenderTexture.create({
            width: this.cssW,
            height: this.cssH,
            resolution: this.res,
            scaleMode: PIXI.SCALE_MODES.NEAREST,
            mipmap: PIXI.MIPMAP_MODES.OFF,
            multisample: PIXI.MSAA_QUALITY.NONE,
            format: PIXI.FORMATS.RGBA,
            type: PIXI.TYPES.UNSIGNED_BYTE,
            alphaMode: PIXI.ALPHA_MODES.PREMULTIPLIED_ALPHA,
        });
        this.copy = new PIXI.Sprite(this.target);
        return true;
    }

    private measure(): void {
        this.cssW = Math.max(1, this.host.clientWidth || CANVAS_W);
        this.cssH = Math.max(1, this.host.clientHeight || (this.cssW * 9) / 16);
        this.res = this.opts.resolution?.() ?? Math.min(window.devicePixelRatio || 1, 2);
        this.graph.setDeviceScale((this.res * this.cssW) / CANVAS_W, this.cssW / CANVAS_W);
    }

    private layout(): void {
        if (!this.renderer || !this.target) {
            this.schedule();
            return;
        }
        this.measure();
        this.renderer.resolution = this.res;
        this.renderer.resize(this.cssW, this.cssH);
        this.target.setResolution(this.res);
        this.target.resize(this.cssW, this.cssH);
        this.drawn = null;
        this.schedule();
    }

    private schedule(): void {
        if (this.queued || this.destroyed || this.inFrame) return;
        this.queued = true;
        queueMicrotask(() => {
            this.queued = false;
            this.render();
        });
    }

    /** The scene's one animation frame: the hosted owners step their clocks first, then every layer is pulled and drawn once. */
    private readonly frame = (now: number) => {
        this.raf = 0;
        if (this.destroyed || this.lost) return;
        this.inFrame = true;
        try {
            this.graph.runFrame(now);
        } finally {
            this.inFrame = false;
        }
        this.render();
    };

    private textureOf = (url: string): PIXI.Texture | null | false => {
        const have = this.textures.get(url);
        if (have) return have.failed ? false : have.texture;
        const abort = new AbortController();
        const entry: TextureEntry = { texture: null, abort, failed: false };
        this.textures.set(url, entry);
        const fail = () => {
            if (abort.signal.aborted || this.textures.get(url) !== entry) return;
            entry.failed = true;
            countReaderUnhandled("scene:texture-failed");
            this.drawn = null;
            this.schedule();
        };
        (this.opts.loadBitmap ?? loadStraightBitmap)(url, abort.signal)
            .then((bitmap) => {
                if (!bitmap) return fail();
                if (abort.signal.aborted || this.textures.get(url) !== entry) {
                    bitmap.close();
                    return;
                }
                const resource = new PIXI.ImageBitmapResource(bitmap, { alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA, ownsImageBitmap: true });
                // Owned by the base texture, so destroying it closes the bitmap too.
                resource.internal = true;
                const base = new PIXI.BaseTexture(resource, { alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA, mipmap: PIXI.MIPMAP_MODES.OFF, scaleMode: PIXI.SCALE_MODES.LINEAR, wrapMode: PIXI.WRAP_MODES.CLAMP });
                entry.texture = new PIXI.Texture(base);
                sceneCounters.textures += 1;
                this.graph.noteSize(url, bitmap.width, bitmap.height);
                this.drawn = null;
                this.schedule();
            })
            .catch(fail);
        return null;
    };

    private dropTexture(url: string): void {
        const e = this.textures.get(url);
        if (!e) return;
        e.abort.abort();
        if (e.texture) {
            e.texture.destroy(true);
            sceneCounters.textures -= 1;
        }
        this.textures.delete(url);
    }

    private rootOf(segment: SceneSegment): Affine {
        const k = this.cssW / CANVAS_W;
        const shake = SHAKEN_SEGMENTS.has(segment) ? this.graph.shake : [0, 0];
        return compose(scale(k), translate(shake[0], shake[1]));
    }

    render(): void {
        if (this.destroyed || this.lost) return;
        const now = performance.now();
        this.fxNow = now;
        const built = new Map(SCENE_SEGMENTS.map((s) => [s, this.graph.build(s, now)]));
        const used = new Set<string>();
        for (const b of built.values()) for (const u of urlsOf(b.nodes)) used.add(u);
        for (const url of [...this.textures.keys()]) if (!used.has(url)) this.dropTexture(url);
        let live = false;
        let draws = false;
        for (const [segment, b] of built) {
            live ||= b.live === true;
            if (b.nodes.length > 0) {
                draws = true;
                continue;
            }
            this.mirrors.get(segment)?.destroy();
            this.mirrors.delete(segment);
            this.dropPieces(segment);
        }
        const box = this.graph.output();
        if (box && draws && this.ensure()) {
            for (const b of built.values()) for (const url of urlsOf(b.nodes)) this.textureOf(url);
            const view = (this.renderer as PIXI.Renderer).view as HTMLCanvasElement;
            if (view.parentElement !== box) box.appendChild(view);
            const sig = this.signature(built);
            if (this.drawn !== sig) {
                this.draw(built);
                this.drawn = sig;
            }
        } else if (this.renderer) {
            const sig = `${EMPTY}${JSON.stringify([this.graph.colour(), this.fxKey()])}`;
            if (this.drawn !== sig) {
                this.draw(new Map());
                this.drawn = sig;
            }
        }
        live ||= this.graph.fxLive();
        // A draw between frames leaves the pending frame alone: cancelling it here let any per-frame invalidate starve the owners' clocks.
        if ((live || this.graph.framesWanted() > 0) && !this.lost && !this.unsupported && !this.raf) this.raf = requestAnimationFrame(this.frame);
    }

    private signature(built: ReadonlyMap<SceneSegment, SceneLayerOutput>): string {
        const view = this.renderer?.view;
        return JSON.stringify([SCENE_SEGMENTS.map((s) => [this.rootOf(s), built.get(s)?.nodes ?? []]), this.graph.sizeVersion, view?.width, view?.height, this.graph.colour(), this.fxKey()], (k, v) => (k === "object" ? undefined : v));
    }

    /** What the camera effects stand at: the chaos setting and the clock second it draws at, the post blur. */
    private fxKey(): unknown {
        const c = this.graph.chaos();
        return [c, c ? this.chaosTime(c) : null, this.graph.postBlur()];
    }

    private chaosTime(c: { still: boolean }): number {
        return c.still ? 0 : Math.fround(this.fxNow / 1000);
    }

    private cameraFx(focus: FocusFrame | null): CameraFx {
        const c = this.graph.chaos();
        return { colour: this.graph.colour(), chaos: c ? { material: chaosMaterial(c.from, c.to, c.amount), time: this.chaosTime(c) } : null, post: this.graph.postBlur(), focus };
    }

    private dropPieces(segment: SceneSegment | null, keep: ReadonlySet<string> = new Set()): void {
        for (const [key, held] of [...this.pieces]) {
            if (keep.has(key) || (segment !== null && !key.startsWith(`${segment}#`))) continue;
            held.mirror.destroy();
            held.ghost?.destroy();
            this.pieces.delete(key);
        }
    }

    private dropMirrors(): void {
        for (const m of this.mirrors.values()) m.destroy();
        this.mirrors.clear();
    }

    /** One piece of a segment and its ghost, drawn in the order the client draws them: the host, then its ghost, then the next item. */
    private drawPiece(renderer: PIXI.Renderer, target: PIXI.RenderTexture, key: string, piece: FocusPiece, root: Affine, clear: boolean): void {
        let held = this.pieces.get(key);
        if (!held) {
            held = { mirror: new SceneMirror(PIXI, new PIXI.Container(), this.textureOf, this.graph.sizeOf, this.res), ghost: null };
            this.pieces.set(key, held);
        }
        held.mirror.sync(piece.nodes, root);
        this.stack.removeChildren();
        this.stack.addChild(held.mirror.root);
        renderer.render(this.stack, { renderTexture: target, clear });
        this.stack.removeChildren();
        if (piece.ghost.length === 0) {
            held.ghost?.destroy();
            held.ghost = null;
            return;
        }
        held.ghost ??= new SceneMirror(PIXI, new PIXI.Container(), this.textureOf, this.graph.sizeOf, this.res, GHOST_LOOK);
        held.ghost.sync(piece.ghost, root);
        this.stack.addChild(held.ghost.root);
        withAlphaOnly(renderer, () => renderer.render(this.stack, { renderTexture: target, clear: false }));
        this.stack.removeChildren();
    }

    private draw(built: ReadonlyMap<SceneSegment, SceneLayerOutput>): void {
        const renderer = this.renderer as PIXI.Renderer;
        const target = this.target as PIXI.RenderTexture;
        grabBeginFrame(renderer);
        const grabSkipped = grabCounters.skipped;
        const drawn = SCENE_SEGMENTS.filter((s) => (built.get(s)?.nodes.length ?? 0) > 0);
        const wantFocus = focusOf(drawn.flatMap((s) => built.get(s)?.nodes ?? []));
        const focus = this.chain ? wantFocus : null;
        this.stack.removeChildren();
        if (focus) {
            const keep = new Set<string>();
            let first = true;
            for (const segment of drawn) {
                focusPieces(built.get(segment)?.nodes ?? []).forEach((piece, i) => {
                    const key = `${segment}#${i}`;
                    keep.add(key);
                    this.drawPiece(renderer, target, key, piece, this.rootOf(segment), first);
                    first = false;
                });
            }
            this.dropPieces(null, keep);
            this.dropMirrors();
        } else {
            this.dropPieces(null);
            const roots: PIXI.Container[] = [];
            for (const segment of drawn) {
                let mirror = this.mirrors.get(segment);
                if (!mirror) {
                    mirror = new SceneMirror(PIXI, new PIXI.Container(), this.textureOf, this.graph.sizeOf, this.res);
                    this.mirrors.set(segment, mirror);
                }
                mirror.sync(built.get(segment)?.nodes ?? [], this.rootOf(segment));
                roots.push(mirror.root);
            }
            if (roots.length > 0) this.stack.addChild(...roots);
            renderer.render(this.stack, { renderTexture: target, clear: true });
        }
        const fx = this.cameraFx(focus ? { colour: focus.colour, blur: focus.blur } : null);
        const kind = presentScene(renderer, target, this.copy as PIXI.Sprite, fx.colour, this.pass, { chain: this.chain, chaos: fx.chaos, post: fx.post, focus: fx.focus });
        if ((fx.chaos || fx.post || wantFocus) && kind !== "chain" && !this.chainMissing) {
            this.chainMissing = true;
            countReaderUnhandled("webgl:camera-fx-unsupported");
        }
        if (grabCounters.skipped > grabSkipped && !this.grabMissing) {
            this.grabMissing = true;
            countReaderUnhandled("webgl:grab-unsupported");
        }
        sceneCounters.presents += 1;
        this.opts.inspect?.(renderer, target);
        sceneCounters.frames += 1;
    }

    private teardown(): void {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.dropMirrors();
        this.dropPieces(null);
        this.stack.removeChildren();
        for (const url of [...this.textures.keys()]) this.dropTexture(url);
        this.drawn = null;
        const view = this.renderer?.view as HTMLCanvasElement | undefined;
        view?.removeEventListener("webglcontextlost", this.onLost);
        view?.removeEventListener("webglcontextrestored", this.onRestored);
        if (this.chain) {
            this.chain.dispose();
            this.chain = null;
            sceneCounters.chains -= 1;
        }
        if (this.pass) {
            this.pass.dispose();
            this.pass = null;
            sceneCounters.passes -= 1;
        }
        this.copy?.destroy();
        this.copy = null;
        this.target?.destroy(true);
        this.target = null;
        if (this.renderer) {
            grabRelease(this.renderer);
            this.renderer.destroy(true);
            this.renderer = null;
            sceneCounters.live -= 1;
        }
        this.release?.();
        this.release = null;
    }

    destroy(): void {
        if (this.destroyed) return;
        this.destroyed = true;
        this.unsubscribe();
        this.resize?.disconnect();
        this.resize = null;
        this.teardown();
        this.stack.destroy();
    }

    /** What the renderer holds right now, for the leak checks. */
    holding(): { textures: number; mirrors: number; renderer: boolean; context: boolean; pass: boolean; chain: boolean; grabs: number } {
        return { textures: this.textures.size, mirrors: this.mirrors.size + this.pieces.size, renderer: this.renderer !== null, context: this.release !== null, pass: this.pass !== null, chain: this.chain !== null, grabs: this.renderer ? grabHeld(this.renderer) : 0 };
    }
}
