import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => {
    const state = { gl: true, contexts: 0, drawn: [] as Array<{ canvas: HTMLCanvasElement; source: unknown; op: string }> };
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
        if (kind === "webgl2") {
            state.contexts += 1;
            return state.gl ? { fake: "webgl2" } : null;
        }
        if (kind === "webgl") return null;
        if (kind === "2d") {
            const ctx = { globalCompositeOperation: "source-over", fillStyle: "", fillRect: () => {}, getImageData: () => ({ data: new Uint8ClampedArray(4) }), putImageData: () => {}, drawImage: (source: unknown) => state.drawn.push({ canvas: this, source, op: ctx.globalCompositeOperation }) };
            return ctx;
        }
        return { fillStyle: "", fillRect: () => {} };
    } as unknown as HTMLCanvasElement["getContext"];
    class Renderer {
        static made: Renderer[] = [];
        view: HTMLCanvasElement;
        resolution: number;
        context: unknown;
        calls: Array<{ obj: unknown; target: unknown; kids: unknown[] }> = [];
        destroyed = false;
        CONTEXT_UID = 7;
        gl = { FRAMEBUFFER: 1, bindFramebuffer: () => {} };
        resets = 0;
        reset() {
            this.resets += 1;
        }
        constructor(o: { view: HTMLCanvasElement; resolution: number; width: number; height: number; context: unknown }) {
            this.view = o.view;
            this.resolution = o.resolution;
            this.context = o.context;
            this.resize(o.width, o.height);
            Renderer.made.push(this);
        }
        resize(w: number, h: number) {
            this.view.width = Math.round(w * this.resolution);
            this.view.height = Math.round(h * this.resolution);
        }
        render(obj: { children?: unknown[] }, o?: { renderTexture?: { baseTexture: { _glTextures: Record<number, unknown> } } }) {
            if (o?.renderTexture) o.renderTexture.baseTexture._glTextures[this.CONTEXT_UID] = { texture: "target storage" };
            this.calls.push({ obj, target: o?.renderTexture ?? null, kids: [...(obj.children ?? [])] });
        }
        destroy(removeView?: boolean) {
            this.destroyed = true;
            if (removeView) this.view.remove();
        }
    }
    return { state, Renderer };
});

vi.mock("pixi.js", async (original) => ({ ...(await original<typeof import("pixi.js")>()), Renderer: fake.Renderer }));

const PIXI = await import("pixi.js");
const { SceneGraph } = await import("./sceneGraph");
const { CAMERA_EFFECT_RESAMPLE, onOneContext, presentScene, SceneRenderer, sceneCounters, sceneShaderSources, STENCIL_WARNING } = await import("./sceneRenderer");
const { spellFallbackSink } = await import("#/lib/story/spellSticker");
const { grabCopy, grabHeld } = await import("#/components/operators/detail/impl/components/dynillust/grabPass");

type Bitmap = { width: number; height: number; close: ReturnType<typeof vi.fn> };
type Container = InstanceType<typeof PIXI.Container>;
const observers: Array<{ cb: () => void; disconnected: boolean }> = [];
const frames: Array<(now: number) => void> = [];
const flush = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
};

type Presented = [unknown, number, number, { amount: number; inverse: number } | null, boolean, boolean];
const fakePass = () => {
    const presents: Presented[] = [];
    const present = vi.fn((...a: Presented) => {
        presents.push(a);
        return a[3] ? "resampled" : "copy";
    });
    return { presents, draw: vi.fn(), present, dispose: vi.fn() };
};

function setup(opts: { claim?: ReturnType<typeof vi.fn>; failing?: string[]; noPass?: boolean } = {}) {
    const host = document.createElement("div");
    const size = { w: 640, h: 360 };
    Object.defineProperty(host, "clientWidth", { get: () => size.w });
    Object.defineProperty(host, "clientHeight", { get: () => size.h });
    const graph = new SceneGraph();
    const bitmaps: Bitmap[] = [];
    const loads: string[] = [];
    const release = vi.fn();
    const claim = opts.claim ?? vi.fn(() => release);
    const adopt = vi.fn();
    const loadBitmap = vi.fn(async (url: string) => {
        loads.push(url);
        if (opts.failing?.includes(url)) throw new Error("404");
        const b = Object.assign(new (globalThis as unknown as { ImageBitmap: new () => object }).ImageBitmap(), { width: 64, height: 32, close: vi.fn() });
        bitmaps.push(b);
        return b as unknown as ImageBitmap;
    });
    const passes: Array<ReturnType<typeof fakePass>> = [];
    const pass = () => {
        if (opts.noPass) return null;
        const p = fakePass();
        passes.push(p);
        return p as unknown as import("./grayPass").GrayPass;
    };
    const renderer = new SceneRenderer(host, graph, { claim, adopt, loadBitmap, resolution: () => 2, pass });
    const box = document.createElement("div");
    graph.attach(box);
    return { host, size, graph, renderer, box, bitmaps, loads, release, claim, adopt, passes };
}

const plate = (alpha = 1, url = "/p.png") => ({ nodes: [{ kind: "plate" as const, key: "p", url, box: { x: 0, y: 0, w: 1280, h: 720 }, alpha }] });
const scenes = (r: InstanceType<typeof fake.Renderer>) => r.calls.filter((c) => c.target !== null);
/** The segment roots one draw put in the target, in order. */
const roots = (call: { kids: unknown[] }) => call.kids as Container[];

beforeEach(() => {
    fake.state.gl = true;
    fake.state.drawn.length = 0;
    fake.Renderer.made.length = 0;
    observers.length = 0;
    frames.length = 0;
    vi.stubGlobal("ImageBitmap", class {});
    vi.stubGlobal(
        "ResizeObserver",
        class {
            entry: { cb: () => void; disconnected: boolean };
            constructor(cb: () => void) {
                this.entry = { cb, disconnected: false };
                observers.push(this.entry);
            }
            observe() {}
            disconnect() {
                this.entry.disconnected = true;
            }
        },
    );
    vi.stubGlobal(
        "requestAnimationFrame",
        vi.fn((cb: (now: number) => void) => frames.push(cb)),
    );
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
});

afterEach(() => {
    vi.unstubAllGlobals();
    spellFallbackSink.kinds = null;
});

describe("the scene renderer", () => {
    it("renders the scene into an RGBA8 target the canvas backing size, presents it through the pass as an opaque copy at rest, and shows the view itself as the scene's one canvas", async () => {
        const s = setup();
        s.graph.add("bg", 0, () => plate());
        await flush();
        const [r] = fake.Renderer.made;
        expect(r.context).toEqual({ fake: "webgl2" });
        expect(s.adopt).toHaveBeenCalledWith(r);
        expect([r.view.width, r.view.height]).toEqual([1280, 720]);
        const scene = r.calls.at(-1) as (typeof r.calls)[number];
        const target = scene.target as InstanceType<typeof PIXI.RenderTexture>;
        const base = target.baseTexture;
        expect([base.realWidth, base.realHeight, base.format, base.type, base.scaleMode, base.mipmap, base.alphaMode, base.framebuffer.multisample]).toEqual([
            1280,
            720,
            PIXI.FORMATS.RGBA,
            PIXI.TYPES.UNSIGNED_BYTE,
            PIXI.SCALE_MODES.NEAREST,
            PIXI.MIPMAP_MODES.OFF,
            PIXI.ALPHA_MODES.PREMULTIPLIED_ALPHA,
            PIXI.MSAA_QUALITY.NONE,
        ]);
        expect(s.passes[0].presents.at(-1)).toEqual(["target storage", 1280, 720, null, true, true]);
        expect(r.resets).toBeGreaterThan(0);
        expect([r.view.parentElement, r.view.style.position, r.view.style.pointerEvents]).toEqual([s.box, "absolute", "none"]);
        expect(fake.state.drawn).toEqual([]);
        // The segment root maps canvas px onto the 640 css px box.
        const [root] = roots(scene);
        root.transform.updateLocalTransform();
        expect([root.transform.localTransform.a, root.transform.localTransform.d]).toEqual([0.5, 0.5]);
        expect(s.bitmaps).toHaveLength(1);
        expect(s.graph.sizeOf("/p.png")).toEqual({ w: 64, h: 32 });
        expect(s.graph.deviceScale).toBe(1);
        s.renderer.destroy();
        expect(r.view.parentElement).toBeNull();
    });

    it("draws the scene again only when what it draws changes, and keeps pulling frames while a value moves", async () => {
        const s = setup();
        let alpha = 1;
        let live = false;
        s.graph.add("bg", 0, () => ({ ...plate(alpha), live }));
        await flush();
        const [r] = fake.Renderer.made;
        const settled = r.calls.length;
        const presented = s.passes[0].presents.length;
        s.graph.invalidate();
        await flush();
        expect(r.calls.length).toBe(settled);
        alpha = 0.5;
        s.graph.invalidate();
        await flush();
        expect(r.calls.length).toBe(settled + 1);
        expect(s.passes[0].presents).toHaveLength(presented + 1);
        live = true;
        alpha = 0.4;
        s.graph.invalidate();
        await flush();
        expect(requestAnimationFrame).toHaveBeenCalled();
        s.renderer.destroy();
    });

    it("begins a grab frame for each draw of the scene, so a GrabPassOnce draw copies the target once per scene draw", async () => {
        const { grabCounters } = await import("#/components/operators/detail/impl/components/dynillust/grabPass");
        const s = setup();
        let alpha = 1;
        s.graph.add("bg", 0, () => plate(alpha));
        await flush();
        const before = grabCounters.frames;
        alpha = 0.5;
        s.graph.invalidate();
        await flush();
        expect(grabCounters.frames).toBe(before + 1);
        s.graph.invalidate();
        await flush();
        expect(grabCounters.frames).toBe(before + 1);
        s.renderer.destroy();
    });

    it("draws every segment into the one target in the client's order, and moves only the panel_avg ones by the shake", async () => {
        const s = setup();
        s.graph.add("cg-1", 0, () => plate(1, "/c.png"));
        s.graph.add("fx-char", 0, () => plate(1, "/fx.png"));
        s.graph.add("bg", 0, () => plate());
        s.graph.add("char", 0, () => plate(1, "/a.png"));
        s.graph.setShake(10, -4);
        await flush();
        const [r] = fake.Renderer.made;
        const last = scenes(r).at(-1) as { kids: unknown[] };
        const drawn = roots(last).map((root) => {
            root.transform.updateLocalTransform();
            return [root.transform.localTransform.tx, root.transform.localTransform.ty];
        });
        expect(drawn).toEqual([
            [5, -2],
            [0, 0],
            [5, -2],
            [0, 0],
        ]);
        expect(scenes(r).every((c) => c.target === scenes(r)[0].target)).toBe(true);
        s.renderer.destroy();
    });

    it("hands the pass the colour the material holds: an amount reaches it only when it moves by more than 1e-5, and each move is one more draw", async () => {
        const s = setup();
        s.graph.add("bg", 0, () => plate());
        await flush();
        const [r] = fake.Renderer.made;
        const from = s.passes[0].presents.length;
        const sent = () => s.passes[0].presents.slice(from).map((p) => p[3]);
        const draws = () => scenes(r).length;
        const before = draws();
        s.graph.setColour(0.5, 0);
        await flush();
        s.graph.setColour(0.500004, 0);
        await flush();
        s.graph.setColour(0.50002, 0);
        await flush();
        s.graph.setColour(0.500021, 0);
        await flush();
        s.graph.setColour(0, 0);
        await flush();
        s.graph.setColour(0, 1);
        await flush();
        expect(sent()).toEqual([{ amount: 0.5, inverse: 0 }, { amount: Math.fround(0.50002), inverse: 0 }, null, { amount: 0, inverse: 1 }]);
        expect(draws() - before).toBe(4);
        s.renderer.destroy();
    });

    it("draws the colour of an empty scene too, once per colour", async () => {
        const s = setup();
        const off = s.graph.add("bg", 0, () => plate());
        await flush();
        off();
        await flush();
        s.graph.setColour(0, 1);
        await flush();
        s.graph.invalidate();
        await flush();
        const [r] = fake.Renderer.made;
        expect(roots(scenes(r).at(-1) as { kids: unknown[] })).toEqual([]);
        expect(s.passes[0].presents.slice(-2).map((p) => p[3])).toEqual([null, { amount: 0, inverse: 1 }]);
        s.renderer.destroy();
    });

    it("counts once a context that cannot run the pass, and still draws, the colour then through the approximate matrix", async () => {
        spellFallbackSink.kinds = {};
        const s = setup({ noPass: true });
        s.graph.add("bg", 0, () => plate());
        s.graph.setColour(1, 0);
        await flush();
        s.graph.invalidate();
        await flush();
        expect(spellFallbackSink.kinds).toEqual({ "webgl:gray-pass-unsupported": 1 });
        const [r] = fake.Renderer.made;
        const copy = r.calls.at(-1)?.obj as InstanceType<typeof PIXI.Sprite>;
        expect(copy.texture).toBe(scenes(r).at(-1)?.target);
        expect(copy.filters?.[0]).toBeInstanceOf(PIXI.ColorMatrixFilter);
        s.renderer.destroy();
    });

    it("draws a hosted tree in its segment between the ones around it, redraws when its version moves, and never destroys it", async () => {
        const s = setup();
        const own = new PIXI.Container();
        own.addChild(new PIXI.Container());
        let version = 1;
        s.graph.add("bg", 0, () => plate());
        const leave = s.graph.add("fx-char", 0, () => ({ nodes: [{ kind: "hosted" as const, key: "fx", object: own, version }] }));
        s.graph.add("char", 0, () => plate(1, "/a.png"));
        await flush();
        const [r] = fake.Renderer.made;
        const first = scenes(r).at(-1) as { kids: unknown[] };
        expect(roots(first)[1].children).toEqual([own]);
        const n = r.calls.length;
        s.graph.invalidate();
        await flush();
        expect(r.calls.length).toBe(n);
        version = 2;
        s.graph.invalidate();
        await flush();
        expect(r.calls.length).toBe(n + 1);
        leave();
        await flush();
        expect([own.destroyed, own.parent, own.children.length]).toEqual([false, null, 1]);
        s.graph.add("fx-char", 0, () => ({ nodes: [{ kind: "hosted" as const, key: "fx", object: own, version }] }));
        await flush();
        s.renderer.destroy();
        expect([own.destroyed, own.parent]).toEqual([false, null]);
    });

    it("is the scene's one frame clock: at its animation frame the owners step first, with the frame's time, and the scene is drawn once after", async () => {
        const s = setup();
        let version = 0;
        let pulls = 0;
        s.graph.add("fx-l1", 0, () => {
            pulls += 1;
            return { nodes: [{ kind: "hosted" as const, key: "fx", object: new PIXI.Container(), version }] };
        });
        await flush();
        const [r] = fake.Renderer.made;
        const steps: number[] = [];
        const step = (now: number) => {
            steps.push(now);
            version += 1;
            s.graph.invalidate();
            s.graph.requestFrame(step);
        };
        s.graph.requestFrame(step);
        await flush();
        const before = r.calls.length;
        const pulled = pulls;
        const tick = frames.at(-1) as (now: number) => void;
        tick(1000);
        await flush();
        expect(steps).toEqual([1000]);
        expect([r.calls.length - before, pulls - pulled]).toEqual([1, 1]);
        expect(s.graph.framesWanted()).toBe(1);
        (frames.at(-1) as (now: number) => void)(1016);
        expect(steps).toEqual([1000, 1016]);
        s.renderer.destroy();
    });

    it("keeps the frame clock running while another loop invalidates the scene every animation frame", async () => {
        // The browser's own queue: a cancelled callback never runs, one asked for during a frame runs in the next, microtasks drain after each callback.
        const queued = new Map<number, (now: number) => void>();
        let ids = 0;
        vi.stubGlobal(
            "requestAnimationFrame",
            vi.fn((cb: (now: number) => void) => {
                queued.set(++ids, cb);
                return ids;
            }),
        );
        vi.stubGlobal(
            "cancelAnimationFrame",
            vi.fn((id: number) => queued.delete(id)),
        );
        const frame = async (now: number) => {
            for (const id of [...queued.keys()]) {
                const cb = queued.get(id);
                if (!cb) continue;
                queued.delete(id);
                cb(now);
                await flush();
            }
        };
        const s = setup();
        const stageClock = () => {
            s.graph.invalidate();
            requestAnimationFrame(stageClock);
        };
        requestAnimationFrame(stageClock);
        s.graph.add("fx-l1", 0, () => ({ nodes: [{ kind: "hosted" as const, key: "fx", object: new PIXI.Container(), version: 0 }] }));
        await flush();
        const steps: number[] = [];
        const step = (now: number) => {
            steps.push(now);
            s.graph.requestFrame(step);
        };
        s.graph.requestFrame(step);
        await flush();
        for (const now of [1000, 1016, 1033, 1050]) await frame(now);
        expect(steps).toEqual([1000, 1016, 1033, 1050]);
        s.renderer.destroy();
    });

    it("loads the texture of a plate that waits for its size (a cover fit, a size-less item) and then draws it", async () => {
        const s = setup();
        s.graph.add("bg", 0, () => ({
            nodes: [
                { kind: "plate", key: "cover", url: "/cover.png", box: { x: 0, y: 0, w: 1280, h: 720 }, fit: "cover", alpha: 1 },
                { kind: "plate", key: "item", url: "/item.png", box: { cx: 640, cy: 360 }, alpha: 1 },
            ],
        }));
        await flush();
        expect(s.loads.sort()).toEqual(["/cover.png", "/item.png"]);
        expect([s.graph.sizeOf("/cover.png"), s.graph.sizeOf("/item.png")]).toEqual([
            { w: 64, h: 32 },
            { w: 64, h: 32 },
        ]);
        const [r] = fake.Renderer.made;
        const [root] = roots(scenes(r).at(-1) as { kids: unknown[] });
        const shown = (root.children as Container[]).flatMap((c) => c.children as InstanceType<typeof PIXI.Sprite>[]).filter((sp) => sp.visible && sp.texture.baseTexture.valid);
        expect(shown).toHaveLength(2);
        s.renderer.destroy();
    });

    it("counts a texture that fails once and settles it, so a character whose face failed still shows its body", async () => {
        spellFallbackSink.kinds = {};
        const s = setup({ failing: ["/f.png"] });
        s.graph.add("bg", 0, () => ({ nodes: [{ kind: "body", key: "b", box: { x: 0, y: 0, w: 512, h: 512 }, bodyUrl: "/b.png", faceUrl: "/f.png", face: { x: 8, y: 8, w: 8, h: 8 }, size: { w: 64, h: 64 }, alpha: 1 }] }));
        await flush();
        s.graph.invalidate();
        await flush();
        expect(spellFallbackSink.kinds).toEqual({ "scene:texture-failed": 1 });
        const [r] = fake.Renderer.made;
        const [root] = roots(scenes(r).at(-1) as { kids: unknown[] });
        const parts = (root.children[0] as Container).children as InstanceType<typeof PIXI.Sprite>[];
        expect(parts.map((p) => p.visible)).toEqual([true, true, true, true, false]);
        s.renderer.destroy();
    });

    it("makes one WebGL context for its whole life, however often it draws or resizes", async () => {
        const s = setup();
        let alpha = 1;
        s.graph.add("bg", 0, () => plate(alpha));
        await flush();
        const before = fake.state.contexts;
        for (let i = 0; i < 5; i++) {
            alpha -= 0.1;
            s.graph.invalidate();
            for (const o of observers) o.cb();
            await flush();
        }
        expect(fake.state.contexts).toBe(before);
        expect(fake.Renderer.made).toHaveLength(1);
        s.renderer.destroy();
    });

    it("hands PixiJS's precision probe the scene's own context and drops only the stencil warning, restoring both after", () => {
        const gl = { probe: true } as unknown as import("pixi.js").IRenderingContext;
        const adapter = PIXI.settings.ADAPTER;
        const createCanvas = adapter.createCanvas;
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const seen: unknown[] = [];
        const made = onOneContext(gl, () => {
            const probe = adapter.createCanvas(1, 1) as HTMLCanvasElement;
            seen.push(probe.getContext("webgl2"), probe.getContext("webgl"), (probe.getContext("2d") as unknown) === gl);
            console.warn(STENCIL_WARNING);
            console.warn("something else");
            return 7;
        });
        expect(made).toBe(7);
        expect(seen).toEqual([gl, gl, false]);
        expect(warn.mock.calls).toEqual([["something else"]]);
        expect(adapter.createCanvas).toBe(createCanvas);
        expect(console.warn).toBe(warn);
        warn.mockRestore();
    });

    it("lets go of a texture the scene stops drawing, bitmap included, and clears the view once when nothing is left", async () => {
        const s = setup();
        const off = s.graph.add("bg", 0, () => plate());
        await flush();
        expect(s.renderer.holding().textures).toBe(1);
        const live = sceneCounters.textures;
        off();
        await flush();
        expect(s.renderer.holding()).toMatchObject({ textures: 0, mirrors: 0 });
        expect(sceneCounters.textures).toBe(live - 1);
        expect(s.bitmaps[0].close).toHaveBeenCalledTimes(1);
        const [r] = fake.Renderer.made;
        expect(roots(scenes(r).at(-1) as { kids: unknown[] })).toEqual([]);
        const n = r.calls.length;
        s.graph.invalidate();
        await flush();
        expect(r.calls.length).toBe(n);
        s.renderer.destroy();
    });

    it("stops drawing on a lost context, tells the scene's owners, and rebuilds the whole scene from the graph once it is given back", async () => {
        const s = setup();
        const heard: string[] = [];
        s.graph.onContext({ lost: () => heard.push("lost"), restored: () => heard.push(`back:${fake.Renderer.made[0].destroyed}`) });
        s.graph.add("bg", 0, () => plate());
        await flush();
        const [first] = fake.Renderer.made;
        const losses = sceneCounters.losses;
        const lost = new Event("webglcontextlost", { cancelable: true });
        first.view.dispatchEvent(lost);
        expect(lost.defaultPrevented).toBe(true);
        expect(sceneCounters.losses).toBe(losses + 1);
        const calls = first.calls.length;
        s.graph.setShake(3, 3);
        await flush();
        expect(first.calls.length).toBe(calls);
        first.view.dispatchEvent(new Event("webglcontextrestored"));
        await flush();
        expect(heard).toEqual(["lost", "back:true"]);
        expect(first.destroyed).toBe(true);
        expect(s.release).toHaveBeenCalledTimes(1);
        expect(fake.Renderer.made).toHaveLength(2);
        expect(fake.Renderer.made[1].view.parentElement).toBe(s.box);
        expect(s.loads).toEqual(["/p.png", "/p.png"]);
        expect(s.bitmaps[0].close).toHaveBeenCalledTimes(1);
        expect(fake.Renderer.made[1].calls.length).toBeGreaterThan(0);
        expect(s.passes.map((p) => p.dispose.mock.calls.length)).toEqual([1, 0]);
        expect(s.passes[1].presents.length).toBeGreaterThan(0);
        s.renderer.destroy();
    });

    it("holds one slot of the context budget and gives everything back on destroy: context, pass, textures, listeners, observer", async () => {
        const s = setup();
        s.graph.add("bg", 0, () => plate());
        await flush();
        expect(s.claim).toHaveBeenCalledWith("band");
        const live = sceneCounters.live;
        const passes = sceneCounters.passes;
        expect(s.renderer.holding().pass).toBe(true);
        const [r] = fake.Renderer.made;
        Object.assign(r, { framebuffer: { current: { width: 4, height: 4 } }, batch: { flush: () => {} }, texture: { bind: () => {} }, gl: { ...r.gl, TEXTURE_2D: 3553, copyTexSubImage2D: () => {} }, context: { webGLVersion: 2 } });
        const grab = grabCopy(r as never, true)?.texture.baseTexture;
        expect(s.renderer.holding().grabs).toBe(1);
        s.renderer.destroy();
        s.renderer.destroy();
        expect([grab?.destroyed, grabHeld(r as never)]).toEqual([true, 0]);
        expect(s.release).toHaveBeenCalledTimes(1);
        expect(sceneCounters.live).toBe(live - 1);
        expect(sceneCounters.passes).toBe(passes - 1);
        expect(s.passes[0].dispose).toHaveBeenCalledTimes(1);
        expect(s.renderer.holding()).toEqual({ textures: 0, mirrors: 0, renderer: false, context: false, pass: false, chain: false, grabs: 0 });
        expect(fake.Renderer.made[0].destroyed).toBe(true);
        expect(s.graph.listening()).toBe(0);
        expect(observers.every((o) => o.disconnected)).toBe(true);
        s.graph.invalidate();
        await flush();
        expect(fake.Renderer.made).toHaveLength(1);
    });

    it("shares the context budget: it takes the one slot kept for the stage's scene while it lives", async () => {
        const { webglContexts, claimContext } = await import("./effectStage");
        const before = { ...webglContexts };
        const s = setup({ claim: vi.fn(claimContext) });
        s.graph.add("bg", 0, () => plate());
        await flush();
        expect(webglContexts).toMatchObject({ live: before.live + 1, bands: before.bands + 1 });
        s.renderer.destroy();
        expect(webglContexts).toMatchObject({ live: before.live, bands: before.bands });
    });

    it("draws nothing and counts it once when no WebGL context can be had, or the budget refuses one", async () => {
        spellFallbackSink.kinds = {};
        fake.state.gl = false;
        const a = setup();
        a.graph.add("bg", 0, () => plate());
        await flush();
        a.graph.invalidate();
        await flush();
        expect(fake.Renderer.made).toHaveLength(0);
        expect(a.release).toHaveBeenCalledTimes(1);
        expect(spellFallbackSink.kinds).toEqual({ "webgl:scene-unsupported": 1 });
        expect(a.box.children).toHaveLength(0);
        a.renderer.destroy();
        fake.state.gl = true;
        const refuse = vi.fn(() => null);
        const b = setup({ claim: refuse });
        b.graph.add("bg", 0, () => plate());
        await flush();
        b.graph.invalidate();
        await flush();
        expect(refuse).toHaveBeenCalledTimes(1);
        expect(fake.Renderer.made).toHaveLength(0);
        b.renderer.destroy();
    });

    it("follows the box: a resize re-sizes the renderer, the target and the device scale owners snap to", async () => {
        const s = setup();
        s.graph.add("bg", 0, () => plate());
        await flush();
        s.size.w = 1280;
        s.size.h = 720;
        for (const o of observers) o.cb();
        await flush();
        const [r] = fake.Renderer.made;
        const scene = scenes(r).at(-1);
        expect([r.view.width, (scene?.target as InstanceType<typeof PIXI.RenderTexture>).baseTexture.realWidth, s.graph.deviceScale]).toEqual([2560, 2560, 2]);
        s.renderer.destroy();
    });

    it("lists every program its context compiles: its own filters and pass, and the effect bands' and key visuals' programs", () => {
        const names = sceneShaderSources().map((p) => p.name);
        expect(names.slice(0, 6)).toEqual(["black ramp", "shadow blur x", "shadow blur y", "camera colour matrix", "camera colour pass", "camera colour copy"]);
        for (const n of [
            "camera fx focusDown",
            "camera fx focusV",
            "camera fx focusH",
            "camera fx focusGhost",
            "particles: trail",
            "particles: ram disturb",
            "particles: grab simple",
            "particles: grab once",
            "particles: hdr sprites, straight",
            "sprites",
            "effect mesh: origin",
            "key visual: advance blend",
            "key visual: skeleton",
        ])
            expect(names, n).toContain(n);
        expect(new Set(names).size).toBe(names.length);
        const grabs = sceneShaderSources().filter((p) => p.name.startsWith("particles: grab"));
        expect(grabs.map((p) => [p.name, p.webgl2])).toEqual([
            ["particles: grab simple", true],
            ["particles: grab once", true],
        ]);
    });
});

describe("presenting the scene target", () => {
    const target = (stored: boolean) => {
        const t = PIXI.RenderTexture.create({ width: 4, height: 2, resolution: 1 });
        if (stored) (t.baseTexture as unknown as { _glTextures: Record<number, { texture: string }> })._glTextures[1] = { texture: "tex" };
        return t;
    };
    const renderer = () => ({ CONTEXT_UID: 1, gl: { FRAMEBUFFER: 1, bindFramebuffer: vi.fn() }, reset: vi.fn(), render: vi.fn() });

    it("hands the pass the colour or null and the client's resample, flipped; with no pass, or no GL storage yet, copies with the colour as the approximate matrix", () => {
        expect(CAMERA_EFFECT_RESAMPLE).toBe("reference");
        const copy = new PIXI.Sprite();
        const pass = fakePass();
        const r = renderer();
        expect(presentScene(r as never, target(true), copy, null, pass as never)).toBe("copy");
        expect(presentScene(r as never, target(true), copy, { amount: 0.5, inverse: 0 }, pass as never)).toBe("resampled");
        expect(pass.presents).toEqual([
            ["tex", 4, 2, null, true, true],
            ["tex", 4, 2, { amount: 0.5, inverse: 0 }, true, true],
        ]);
        expect([r.render.mock.calls.length, r.reset.mock.calls.length]).toEqual([0, 2]);
        expect(presentScene(r as never, target(true), copy, { amount: 0, inverse: 1 }, null)).toBe("plain");
        expect(r.render).toHaveBeenCalledWith(copy, { clear: true });
        expect((copy.filters?.[0] as InstanceType<typeof PIXI.ColorMatrixFilter>).matrix.slice(0, 5).map((v) => v + 0)).toEqual([-1, 0, 0, 0, 1]);
        expect(presentScene(r as never, target(false), copy, null, pass as never)).toBe("plain");
        expect(copy.filters).toBeNull();
        expect(pass.presents).toHaveLength(2);
    });
});
