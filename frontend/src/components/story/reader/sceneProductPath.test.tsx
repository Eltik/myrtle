/**
 * Every scene-camera layer kind through the props path the reader uses (a stage clock that lands, so every layer takes its
 * clocked branch) and the real scene renderer, with only the GL renderer, the network and the image decoder stubbed: each
 * kind must load on its own and end up as visible display objects in the one scene, with no size handed in by the test.
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import type { Container, Sprite } from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asset } from "#/components/operators/detail/impl/assets";
import type { Frame, SceneState } from "#/lib/story/scene";

const fake = vi.hoisted(() => {
    const state = { drawn: [] as Array<{ canvas: HTMLCanvasElement; source: unknown }>, contexts: 0 };
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string) {
        if (kind === "webgl2") {
            state.contexts += 1;
            return { isContextLost: () => false, getExtension: () => null };
        }
        if (kind === "webgl") return null;
        if (kind === "2d")
            return {
                globalCompositeOperation: "",
                fillStyle: "",
                fillRect: () => {},
                clearRect: () => {},
                getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4), width: w, height: h }),
                putImageData: () => {},
                createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                drawImage: (source: unknown) => state.drawn.push({ canvas: this, source }),
            };
        return null;
    } as unknown as HTMLCanvasElement["getContext"];
    /** A WebGL2 context that records every call, so the scene's own pass compiles and draws on it. */
    const gl2 = (calls: Array<[string, ...unknown[]]>) => {
        const C = (globalThis as unknown as { WebGL2RenderingContext: new () => object }).WebGL2RenderingContext;
        let ids = 0;
        return new Proxy(Object.create(C.prototype), {
            get: (_t, key) => {
                if (typeof key !== "string") return undefined;
                if (/^[A-Z_0-9]+$/.test(key)) return key;
                return (...args: unknown[]) => {
                    calls.push([key, ...args]);
                    if (/^create/.test(key)) return { [key]: ++ids };
                    if (key === "getUniformLocation") return args[1];
                    if (/^get(Shader|Program)Parameter$/.test(key)) return true;
                    return key === "isContextLost" ? false : undefined;
                };
            },
        });
    };
    class Renderer {
        static made: Renderer[] = [];
        view: HTMLCanvasElement;
        resolution: number;
        roots = new Set<unknown>();
        destroyed = false;
        CONTEXT_UID = 9;
        calls: Array<[string, ...unknown[]]> = [];
        gl = gl2(this.calls);
        constructor(o: { view: HTMLCanvasElement; resolution: number; width: number; height: number }) {
            this.view = o.view;
            this.resolution = o.resolution;
            this.resize(o.width, o.height);
            Renderer.made.push(this);
        }
        resize(w: number, h: number) {
            this.view.width = Math.round(w * this.resolution);
            this.view.height = Math.round(h * this.resolution);
        }
        reset() {}
        render(obj: unknown, o?: { renderTexture?: { baseTexture: { _glTextures: Record<number, unknown> } } }) {
            if (o?.renderTexture) {
                this.roots.add(obj);
                o.renderTexture.baseTexture._glTextures[this.CONTEXT_UID] = { texture: { target: true } };
            }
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
const { Stage } = await import("./Stage");
const { sceneOf } = await import("./sceneGraph");
const { sceneCounters } = await import("./sceneRenderer");
const { webglContexts } = await import("./effectStage");

const CANVAS = { w: 1280, h: 720 };
const layer = (url: string, adapt: "coverall" | "showall") => ({ name: url, url, x: 0, y: 0, xScale: 1, yScale: 1, adapt, widthMul: 1, heightMul: 1, rotate: 0 });
const SPRITE = { bodyUrl: "/a.png", faceUrl: "/f.png", facePos: { x: 10, y: 10, w: 8, h: 8 }, bodySize: { w: 64, h: 64 } };

const RAIN = {
    name: "drops",
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: true,
    maxParticles: 50,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 40 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 120 }, bursts: [] },
    gravity: 0,
    pos: [0, 0],
    rot: 0,
};
const PARTICLES = { textureCount: 1, textures: ["0.png"], textureWrap: [0], textureSampler: [[1, 0, 0]], skeletonScale: 0.01, systems: [RAIN], effect: {} };
const node = (extra: Record<string, unknown>) => ({ name: "n", parent: null, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [200, 100], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra });
const KV_DOC = { version: 1, name: "kv", reference: [1280, 720], textures: [], nodes: [node({ name: "root", sizeDelta: [1280, 720] }), node({ name: "a", parent: 0, graphic: { kind: "image", enabled: true, color: [1, 1, 1, 1], maskable: true, material: null } })], clips: [], entries: [], unhonoured: {} };

function frame(over: Partial<SceneState>): Frame {
    return { state: { blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: false, stickers: {}, effects: {}, focus: {}, interludes: {}, cgItems: {}, bgEffects: {}, ...over }, transitionSec: 0, holdSec: 0, blocking: true };
}

type Shown = { what: string; obj: Container };
/** Every visible, non-empty display object the renderer drew, with the url its bitmap came from (empty for a mesh or a plain texture). */
function drawn(): Shown[] {
    const out: Shown[] = [];
    const walk = (c: Container) => {
        if (!c.visible || c.alpha <= 0) return;
        const s = c as Sprite;
        const src = (s.texture?.baseTexture?.resource as { source?: { src?: string } } | undefined)?.source?.src;
        if (src) out.push({ what: src, obj: c });
        else if (c instanceof PIXI.Mesh || (c instanceof PIXI.Sprite && c.texture !== PIXI.Texture.EMPTY)) out.push({ what: "", obj: c });
        for (const k of c.children) walk(k as Container);
    };
    for (const r of fake.Renderer.made) for (const root of r.roots) walk(root as Container);
    return out;
}

const blobs = new Map<string, Blob>();

beforeEach(() => {
    fake.Renderer.made.length = 0;
    fake.state.drawn.length = 0;
    fake.state.contexts = 0;
    blobs.clear();
    vi.stubGlobal("WebGL2RenderingContext", class {});
    vi.stubGlobal("ImageBitmap", class {});
    vi.stubGlobal("fetch", async (url: string) => {
        const u = String(url);
        if (u.startsWith("blob:")) return new Response(blobs.get(u) ?? "");
        if (u.includes("/blur_rig/")) return new Response(JSON.stringify(BLUR_RIG));
        if (u.endsWith("[particles].json")) return new Response(JSON.stringify(PARTICLES));
        if (u.endsWith("[ui].json")) return new Response(JSON.stringify(KV_DOC));
        return new Response(u);
    });
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:${blobs.size}`;
            blobs.set(u, b);
            return u;
        },
        revokeObjectURL: () => {},
    });
    vi.stubGlobal("createImageBitmap", async (from: Blob | { src?: string }) => Object.assign(new (globalThis as unknown as { ImageBitmap: new () => object }).ImageBitmap(), { width: 64, height: 64, close: () => {}, src: from instanceof Blob ? await from.text() : from.src }));
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(CANVAS.w);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(CANVAS.h);
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Reflect.deleteProperty(URL, "createObjectURL");
    Reflect.deleteProperty(URL, "revokeObjectURL");
});

const landing = () => ({ seq: 1, startedAt: performance.now(), events: [], landing: true, fresh: false });
/** A post-only rig as the export writes one: no particle system, a blur whose clip falls from full weight to the 0.037 it rests at. */
const BLUR_RIG = {
    systems: [],
    effect: {
        post: {
            blur: { enabled: 1, blurDegree: 1, blurSpread: 1.3, resMode: 1, quality: 1 },
            clip: {
                keys: [
                    [0, 1],
                    [0.5, 0.037],
                ],
                length: 0.5,
            },
        },
    },
};
const BLUR_FX = { name: "$eb_dim", url: "/spine/avg/effects/background/blur_rig/blur_rig[particles].json", stem: "blur_rig", layer: 1, x: 0, y: 0, seq: 5, fadeIn: 0 };
const RAIN_FX = { name: "$eb_rain", url: "/spine/avg/effects/background/r/r[particles].json", stem: "r", layer: 1, x: 0, y: 0, seq: 3, fadeIn: 0 };
const KV = { id: "k", name: "kv", slot: "charover" as const, layer: 1, x: 640, y: 360, scaleX: 1, scaleY: 1, alpha: 1, seq: 4 };
const PICTURE = { id: "p", name: "pic", url: "/pic.png", slot: "bgover" as const, layer: 1, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: 5 };

/** The hosted trees in the drawn scene, by the key they are listed under. */
function hostedIn(root: Element): Map<string, Container> {
    return new Map((sceneOf(root)?.snapshot() ?? []).filter((l) => l.role === "hosted").map((l) => [l.key, l.object as Container]));
}

const inTree = (c: Container, top: Container): boolean => {
    for (let at: Container | null = c; at; at = at.parent) if (at === top) return true;
    return false;
};

describe("every scene-camera layer kind draws through the reader's own props path into the one scene", () => {
    it("background, picture, character (body and face) and a size-less CG item each load their texture and draw in their segment, shown in the one canvas", async () => {
        const cg = { key: "c", name: "c", url: "/c.png", layer: 1, seq: 1, x: 0, y: 0, scale: 1, alpha: 1, rotate: 0, tween: { p: 0, s: 0, a: 0, r: 0, pDelay: 0, sDelay: 0, aDelay: 0 }, ease: "linear" };
        const state = { background: layer("/bg.png", "coverall"), image: layer("/cg.png", "showall"), slots: { m: { sprite: SPRITE, name: "a", lit: true, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: 1 } }, cgItems: { c: cg } };
        const { container } = render(<Stage frame={frame(state)} clock={landing()} label="stage" />);
        const want = ["/bg.png", "/cg.png", "/a.png", "/f.png", "/c.png"].map((u) => asset(u));
        await waitFor(() => expect([...new Set(drawn().map((d) => d.what))].sort()).toEqual([...want].sort()), { timeout: 15_000 });
        const leaves = sceneOf(container)?.snapshot() ?? [];
        for (const [pick, segment] of [
            [(l: (typeof leaves)[number]) => l.tags.layer === "background", "bg"],
            [(l: (typeof leaves)[number]) => l.tags.layer === "image", "image"],
            [(l: (typeof leaves)[number]) => l.tags.slot === "m", "char"],
            [(l: (typeof leaves)[number]) => l.tags.cgitem === "c", "cg-1"],
        ] as const) {
            const found = leaves.filter(pick);
            expect(found.length, segment).toBeGreaterThan(0);
            for (const l of found) expect([l.segment, l.pending, l.byte > 0], segment).toEqual([segment, undefined, true]);
        }
        const [r] = fake.Renderer.made;
        expect(fake.Renderer.made).toHaveLength(1);
        expect(r.view.parentElement).toBe(container.querySelector('[data-story-scene="top"]'));
        expect(fake.state.drawn.filter((d) => d.canvas.hasAttribute("data-story-scene"))).toEqual([]);
        expect(fake.state.contexts).toBe(1);
    });

    it("a largebg strip loads its panels and draws them", async () => {
        const panels = { urls: ["/p1.png", "/p2.png"], widths: [920, 920], height: 720, rows: 1, x: -720, y: 0 };
        const { container } = render(<Stage frame={frame({ panels })} clock={landing()} label="stage" />);
        await waitFor(() => expect([...new Set(drawn().map((d) => d.what))].sort()).toEqual([asset("/p1.png"), asset("/p2.png")]), { timeout: 15_000 });
        expect((sceneOf(container)?.snapshot() ?? []).every((l) => l.segment === "bg" && !l.pending && l.byte === 255)).toBe(true);
    });

    it("an effect band, a key visual and a display picture draw as visible display objects between the layers around them, on the scene's one context", async () => {
        const state = { background: layer("/bg.png", "coverall"), displays: { p: PICTURE }, kvs: { k: KV }, bgEffects: { "3": RAIN_FX } };
        const { container } = render(<Stage frame={frame(state)} clock={landing()} label="stage" />);
        await waitFor(
            () => {
                const hosted = hostedIn(container);
                expect([...hosted.keys()].sort()).toEqual(["fx:fx-l1", "kv:k:kv"]);
                const shown = drawn();
                const under = (key: string) => shown.filter((d) => inTree(d.obj, hosted.get(key) as Container));
                expect(
                    under("fx:fx-l1").some((d) => d.obj instanceof PIXI.Sprite && d.obj.texture.baseTexture.valid),
                    "rain particles",
                ).toBe(true);
                expect(
                    under("kv:k:kv").some((d) => d.obj instanceof PIXI.Mesh),
                    "key visual mesh",
                ).toBe(true);
                expect(shown.map((d) => d.what)).toContain(asset("/pic.png"));
            },
            { timeout: 15_000 },
        );
        const order = (sceneOf(container)?.snapshot() ?? []).map((l) => (l.role === "hosted" ? l.key : (l.tags.display ?? l.tags.layer))).filter((k, i, all) => k !== all[i - 1]);
        expect(order).toEqual(["background", "pic", "kv:k:kv", "fx:fx-l1"]);
        expect(fake.Renderer.made).toHaveLength(1);
        expect(fake.state.contexts).toBe(1);
        expect(container.querySelectorAll("canvas")).toHaveLength(1);
    });

    it("the shown item, a cut-in and an interlude window load their textures and draw in the one scene, their name tag the only DOM over it", async () => {
        const RAIDIAN = { bodyUrl: "/r.png", bodySize: { w: 64, h: 64 }, plate: { x: 0, y: 0, w: 200, h: 200 } };
        const panel = { maskId: "m", w: 300, h: 300, frameW: 250, frameH: 250, contentW: 214, contentH: 214, x: 0, y: 0, scaleX: 1, scaleY: 1, label: "Raidian", speaking: false, bg: { name: "ib", url: "/ib.png" }, character: { name: "r", sprite: RAIDIAN, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1 } };
        const state = {
            background: layer("/bg.png", "coverall"),
            item: { name: "photo", url: "/item.png", x: 0, y: 0, black: 0.5, alpha: 1, fade: 0, seq: 1 },
            cutins: { "1": { sprite: { bodyUrl: "/cut.png" }, name: "c", x: -300, y: 0, width: 200, height: 720, pov: [0, 0] as [number, number], zoom: 1, style: "fade" as const, seq: 1 } },
            interludes: { "2": panel },
        };
        const { container } = render(<Stage frame={frame(state as Partial<SceneState>)} clock={landing()} label="stage" />);
        const want = ["/bg.png", "/item.png", "/cut.png", "/ib.png", "/r.png"].map((u) => asset(u));
        await waitFor(() => expect([...new Set(drawn().map((d) => d.what))].filter(Boolean).sort()).toEqual([...want].sort()), { timeout: 15_000 });
        // The black wash, the paper, its shadow, the window's back and frame are fills: textures with no bitmap behind them.
        expect(drawn().filter((d) => d.what === "").length).toBeGreaterThanOrEqual(5);
        const leaves = sceneOf(container)?.snapshot() ?? [];
        const segmentOf = (pick: (l: (typeof leaves)[number]) => boolean) => [...new Set(leaves.filter(pick).map((l) => l.segment))];
        expect([segmentOf((l) => l.tags.item !== undefined), segmentOf((l) => l.tags.cutin !== undefined), segmentOf((l) => l.tags.interlude !== undefined)]).toEqual([["item"], ["cutin"], ["cutin"]]);
        expect(leaves.filter((l) => l.tags.item !== undefined).map((l) => l.key)).toEqual(["item:black", "item:shadow:fill", "item:paper", "item:photo"]);
        expect(container.querySelectorAll("canvas")).toHaveLength(1);
        expect(container.querySelectorAll("[data-story-canvas] img")).toHaveLength(0);
        expect((container.querySelector("[data-story-captions]") as HTMLElement).textContent).toBe("Raidian");
    });

    it("the clock's Grayscale fade reaches the exact pass gated by the material's 1e-5 while the stage clock invalidates every frame, and the owners on the scene's frame clock keep stepping", async () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const queued = new Map<number, (t: number) => void>();
        let ids = 0;
        vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
            queued.set(++ids, cb);
            return ids;
        });
        vi.stubGlobal("cancelAnimationFrame", (id: number) => queued.delete(id));
        const flush = async () => {
            for (let i = 0; i < 8; i++) await Promise.resolve();
        };
        const frameAt = async (t: number) => {
            now = t;
            for (const id of [...queued.keys()]) {
                const cb = queued.get(id);
                if (!cb) continue;
                queued.delete(id);
                cb(t);
                await flush();
            }
        };
        const clock = { seq: 1, startedAt: now, events: [{ at: 0, kind: "gray" as const, from: 0, to: 1, sec: 2, keep: true, blocking: false }], landing: false, fresh: true };
        const { container } = render(<Stage frame={frame({ background: layer("/bg.png", "coverall"), bgEffects: { "3": RAIN_FX } })} clock={clock} label="stage" />);
        await waitFor(() => expect(hostedIn(container).size).toBe(1), { timeout: 15_000 });
        const graph = sceneOf(container);
        const steps: number[] = [];
        const runFrame = graph?.runFrame.bind(graph) as (t: number) => void;
        if (graph)
            graph.runFrame = (t: number) => {
                steps.push(t);
                runFrame(t);
            };
        for (let t = 1016; t <= 1016 + 16 * 40; t += 16) await frameAt(t);
        expect(steps.length).toBeGreaterThanOrEqual(35);
        const [r] = fake.Renderer.made;
        const amounts = r.calls.filter((c) => c[0] === "uniform1f" && c[1] === "uAmount").map((c) => c[2] as number);
        expect(amounts.length).toBeGreaterThan(10);
        const pushed = amounts.filter((a, i) => i === 0 || a !== amounts[i - 1]);
        for (let i = 1; i < pushed.length; i++) {
            expect(pushed[i]).toBeGreaterThan(pushed[i - 1]);
            expect(Math.fround(pushed[i] - pushed[i - 1])).toBeGreaterThan(1e-5);
        }
        expect(pushed.at(-1)).toBeGreaterThan(0.2);
        expect(pushed.at(-1)).toBeLessThan(1);
    });

    it("a post blur rig ramps on the scene's frame clock to its resting weight, drawn by the chain's mix pass with no CSS filter, and the settings go with the rig", async () => {
        vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => setTimeout(() => cb(performance.now()), 16));
        vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
        const state = { background: layer("/bg.png", "coverall") };
        const { container, rerender } = render(<Stage frame={frame({ ...state, bgEffects: { "5": BLUR_FX } })} clock={landing()} label="stage" />);
        const graph = sceneOf(container);
        const rest = Math.fround(Math.fround(0.037) / Math.fround(0.2));
        await waitFor(() => expect(graph?.postBlur()?.mix).toBe(rest), { timeout: 15_000 });
        await waitFor(() => expect(fake.Renderer.made[0]?.calls.some((c) => c[0] === "uniform1f" && c[1] === "uHGMobileBlurSettings_x" && c[2] === rest)).toBe(true), { timeout: 15_000 });
        const mixes = fake.Renderer.made[0].calls.filter((c) => c[0] === "uniform1f" && c[1] === "uHGMobileBlurSettings_x").map((c) => c[2] as number);
        const ramp = mixes.filter((v, i) => i === 0 || v !== mixes[i - 1]);
        expect(ramp[0]).toBe(1);
        expect(ramp.every((v, i) => i === 0 || v <= ramp[i - 1])).toBe(true);
        expect(ramp.at(-1)).toBe(rest);
        const gl = fake.Renderer.made[0].calls;
        expect(gl.filter((c) => c[0] === "viewport").some((c) => c[3] === 320 && c[4] === 180)).toBe(true);
        const groups = () => [...container.querySelectorAll<HTMLElement>("[data-story-canvas] > div")].slice(0, 2).map((g) => g.style.filter);
        expect(groups()).toEqual(["", ""]);
        expect(container.querySelector("[data-story-post-blur]")).toBeNull();
        rerender(<Stage frame={frame(state)} clock={landing()} label="stage" />);
        await waitFor(() => expect(graph?.postBlur()).toBeNull(), { timeout: 15_000 });
    });

    it("Chaos stands on the scene graph and is drawn by the chain on the scene's frame clock: its three programs, the turning clock, and the amount tween's frames", async () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const queued = new Map<number, (t: number) => void>();
        let ids = 0;
        vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
            queued.set(++ids, cb);
            return ids;
        });
        vi.stubGlobal("cancelAnimationFrame", (id: number) => queued.delete(id));
        const frameAt = async (t: number) => {
            now = t;
            for (const id of [...queued.keys()]) {
                const cb = queued.get(id);
                queued.delete(id);
                cb?.(t);
                for (let i = 0; i < 8; i++) await Promise.resolve();
            }
        };
        const chaos = { from: "chaos_none", to: "chaos_normal", amount: 1, fadeSec: 1, seq: 1 };
        const { container } = render(<Stage frame={frame({ background: layer("/bg.png", "coverall"), chaos })} clock={landing()} label="stage" />);
        await waitFor(() => expect(fake.Renderer.made[0]?.calls.some((c) => c[0] === "drawArrays")).toBe(true), { timeout: 15_000 });
        for (let t = 1016; t <= 1016 + 16 * 70; t += 16) await frameAt(t);
        const graph = sceneOf(container);
        expect(graph?.chaos()).toEqual({ from: "chaos_none", to: "chaos_normal", amount: 1, still: false });
        const calls = fake.Renderer.made[0].calls;
        const sources = calls.filter((c) => c[0] === "shaderSource").map((c) => String(c[2]));
        for (const needle of ["uChaosOffset_z", "uBlurSize", "uMainTex_TexelSize_x"])
            expect(
                sources.some((s) => s.includes(needle)),
                needle,
            ).toBe(true);
        const weights = calls.filter((c) => c[0] === "uniform1f" && c[1] === "uWeight").map((c) => c[2] as number);
        const rising = weights.filter((w, i) => i === 0 || w !== weights[i - 1]);
        expect(rising.length).toBeGreaterThan(5);
        expect(rising.every((w, i) => i === 0 || w > rising[i - 1])).toBe(true);
        expect(rising.at(-1)).toBe(1);
        const trig = calls.filter((c) => c[0] === "uniform4f" && c[1] === "uTrig").map((c) => c[2] as number);
        expect(new Set(trig).size).toBeGreaterThan(20);
        const seen = new Set(trig).size;
        for (let t = 1016 + 16 * 71; t <= 1016 + 16 * 90; t += 16) await frameAt(t);
        expect(new Set(calls.filter((c) => c[0] === "uniform4f" && c[1] === "uTrig").map((c) => c[2] as number)).size).toBeGreaterThan(seen + 10);
        expect(container.querySelector("[data-story-chaos]")).toBeNull();
        expect([...container.querySelectorAll<HTMLElement>("[data-story-canvas] > div")].slice(0, 2).map((g) => g.style.filter)).toEqual(["", ""]);
    });

    it("focusout through the real stage: the focused layer's ghost graphics are drawn after its segment with the decoded blend, and the camera chain runs the 480-fitted blur, the full-strength grey and the ghost blend", async () => {
        type Seen = { clear: boolean | undefined; ghosts: Array<{ blend: number; tint: number; alpha: number; visible: boolean }>; plain: number };
        const seen: Seen[] = [];
        const drawOriginal = fake.Renderer.prototype.render;
        vi.spyOn(fake.Renderer.prototype, "render").mockImplementation(function (this: InstanceType<typeof fake.Renderer>, obj: unknown, o?: { renderTexture?: { baseTexture: { _glTextures: Record<number, unknown> } }; clear?: boolean }) {
            if (o?.renderTexture) {
                const sprites: Sprite[] = [];
                const walk = (c: Container) => {
                    if (c instanceof PIXI.Sprite) sprites.push(c);
                    for (const k of c.children) walk(k as Container);
                };
                walk(obj as Container);
                const ghost = sprites.filter((x) => x.blendMode === PIXI.BLEND_MODES.SUBTRACT);
                if (ghost.length > 0) this.calls.push(["ghost draw"]);
                seen.push({ clear: o.clear, ghosts: ghost.map((x) => ({ blend: x.blendMode, tint: x.tint as number, alpha: x.alpha, visible: x.visible })), plain: sprites.length - ghost.length });
            }
            return drawOriginal.call(this, obj, o);
        } as typeof drawOriginal);
        render(<Stage frame={frame({ background: layer("/bg.png", "coverall"), focus: { bg: 0.5 }, focusParam: { blur: true, effect: "grayscale" } })} clock={landing()} label="stage" />);
        await waitFor(() => expect(seen.some((c) => c.ghosts.some((g) => g.visible))).toBe(true), { timeout: 15_000 });
        const withGhost = seen.filter((c) => c.ghosts.length > 0);
        expect(withGhost.length).toBeGreaterThan(0);
        const g = withGhost.at(-1) as Seen;
        expect(g.clear).toBe(false);
        expect(g.plain).toBe(0);
        expect(g.ghosts.every((x) => x.tint === 0 && x.blend === PIXI.BLEND_MODES.SUBTRACT)).toBe(true);
        const masks = (fake.Renderer.made.at(-1) as InstanceType<typeof fake.Renderer>).calls.filter((c) => c[0] === "colorMask").map((c) => c.slice(1).join());
        expect(masks).toContain("false,false,false,true");
        expect(masks.at(-1)).toBe("true,true,true,true");
        const order = (fake.Renderer.made.at(-1) as InstanceType<typeof fake.Renderer>).calls.map((c) => (c[0] === "colorMask" ? `mask ${c.slice(1).join()}` : String(c[0])));
        const at = order.indexOf("ghost draw");
        expect(at).toBeGreaterThan(0);
        expect(order.slice(0, at).lastIndexOf("mask false,false,false,true")).toBeGreaterThan(order.slice(0, at).lastIndexOf("mask true,true,true,true"));
        expect(order.indexOf("mask true,true,true,true", at)).toBeGreaterThan(at);
        expect(g.ghosts.find((x) => x.visible)?.alpha).toBeCloseTo(Math.round(0.5 * 255) / 255, 2);
        expect(seen.some((c) => c.clear === true && c.plain > 0 && c.ghosts.length === 0)).toBe(true);
        expect(seen.findIndex((c) => c.ghosts.length > 0)).toBeGreaterThan(seen.findIndex((c) => c.clear === true && c.plain > 0));
        await waitFor(() => expect(fake.Renderer.made.at(-1)?.calls.some((c) => c[0] === "drawArrays")).toBe(true), { timeout: 15_000 });
        const calls = (fake.Renderer.made.at(-1) as InstanceType<typeof fake.Renderer>).calls;
        const sources = calls.filter((c) => c[0] === "shaderSource").map((c) => String(c[2]));
        for (const needle of ["uParameter_x", "texelB(at.x, at.y)", "uTexel_y"])
            expect(
                sources.some((x) => x.includes(needle)),
                needle,
            ).toBe(true);
        expect(calls.filter((c) => c[0] === "uniform1f" && c[1] === "uParameter_x").every((c) => c[2] === 1)).toBe(true);
        const grey = calls.filter((c) => c[0] === "uniform1f" && (c[1] === "uAmount" || c[1] === "uInverse"));
        expect(grey.length).toBeGreaterThan(0);
        expect(grey.some((c) => c[1] === "uAmount" && c[2] === 1)).toBe(true);
    });

    it("mounting and unmounting a stage with an effect, a key visual and Grayscale at a 2560x1440 backing leaves nothing behind: one context while it lives, then every texture, target, pass program, intermediate, frame callback, listener and slot let go", async () => {
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(2560);
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(1440);
        const before = { textures: sceneCounters.textures, live: sceneCounters.live, contexts: webglContexts.live, ticker: PIXI.Ticker.shared.count, passes: sceneCounters.passes };
        const listeners = new Map<string, number>();
        const add = vi.spyOn(document, "addEventListener").mockImplementation(function (this: Document, type: string, ...rest: unknown[]) {
            listeners.set(type, (listeners.get(type) ?? 0) + 1);
            return EventTarget.prototype.addEventListener.call(this, type, ...(rest as [EventListener]));
        } as Document["addEventListener"]);
        const remove = vi.spyOn(document, "removeEventListener").mockImplementation(function (this: Document, type: string, ...rest: unknown[]) {
            listeners.set(type, (listeners.get(type) ?? 0) - 1);
            return EventTarget.prototype.removeEventListener.call(this, type, ...(rest as [EventListener]));
        } as Document["removeEventListener"]);
        const targets = vi.spyOn(PIXI.RenderTexture, "create");
        const bases = () => targets.mock.results.map((r) => (r.value as InstanceType<typeof PIXI.RenderTexture>).baseTexture);
        const state = { background: layer("/bg.png", "coverall"), kvs: { k: KV }, bgEffects: { "3": RAIN_FX }, effects: { grayscale: 1 } };
        const { container, unmount } = render(<Stage frame={frame(state)} clock={landing()} label="stage" />);
        await waitFor(() => expect([...hostedIn(container).keys()].sort()).toEqual(["fx:fx-l1", "kv:k:kv"]), { timeout: 15_000 });
        await waitFor(() => expect(drawn().some((d) => d.obj instanceof PIXI.Mesh)).toBe(true), { timeout: 15_000 });
        const graph = sceneOf(container);
        const hosted = [...hostedIn(container).values()];
        expect([fake.state.contexts, webglContexts.live - before.contexts, sceneCounters.live - before.live, sceneCounters.passes - before.passes]).toEqual([1, 1, 1, 1]);
        const gl = fake.Renderer.made[0].calls;
        expect(gl).toContainEqual(["texImage2D", "TEXTURE_2D", 0, "RGBA8", 1920, 1080, 0, "RGBA", "UNSIGNED_BYTE", null]);
        const count = (name: string) => gl.filter((c) => c[0] === name).length;
        expect(sceneCounters.textures - before.textures).toBe(1);
        expect(graph?.framesWanted()).toBeGreaterThan(0);
        const made = bases();
        expect(made).toHaveLength(1);
        unmount();
        expect(graph?.framesWanted()).toBe(0);
        expect(graph?.listening()).toBe(0);
        expect(hosted.every((h) => h.destroyed)).toBe(true);
        expect([sceneCounters.textures, sceneCounters.live, webglContexts.live, PIXI.Ticker.shared.count, sceneCounters.passes]).toEqual([before.textures, before.live, before.contexts, before.ticker, before.passes]);
        for (const [made, gone] of [
            ["createProgram", "deleteProgram"],
            ["createVertexArray", "deleteVertexArray"],
            ["createTexture", "deleteTexture"],
            ["createFramebuffer", "deleteFramebuffer"],
        ])
            expect([made, count(gone)]).toEqual([made, count(made)]);
        expect([count("createProgram"), count("createTexture")]).toEqual([2, 1]);
        expect(made.map((b) => b.destroyed)).toEqual([true]);
        expect(fake.Renderer.made.every((r) => r.destroyed)).toBe(true);
        expect([...listeners.entries()].filter(([, n]) => n !== 0)).toEqual([]);
        add.mockRestore();
        remove.mockRestore();
    });
});
