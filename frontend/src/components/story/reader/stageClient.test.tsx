import { inflateSync } from "node:zlib";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { asset } from "#/components/operators/detail/impl/assets";
import { cpx } from "#/lib/story/canvas";
import { EASE_OUT_QUAD } from "#/lib/story/ease";
import type { CameraShake } from "#/lib/story/engine";
import type { Frame, Overlay, SceneState, SlotState } from "#/lib/story/scene";
import { parseStoryText } from "#/lib/story/text";
import { shakeAt, shakePath } from "#/lib/story/tween";
import { MASK_SIZE, maskAlpha, paintSlide, SLIDE_MAT, sampleMask, slideAlpha, slideU, slideV, verticalSlideAlpha } from "./blockerSlide";
import { Stage } from "./Stage";
import { blockerFill, colourAt, OverlayText, truncateNodes, vertexColour } from "./StageLayers";
import { blackRampImage, blackRampRows, faceHole, greyColumnPng, RAMP_ROWS } from "./StageSprites";
import { apply, type DrawnLeaf, sceneOf } from "./sceneGraph";
import { DOTWEEN_DEFAULT_EASE, dotweenDefaultCurve } from "./stageFx";

afterEach(cleanup);

function state(over: Partial<SceneState> = {}): SceneState {
    return { blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: false, stickers: {}, effects: {}, focus: {}, interludes: {}, cgItems: {}, bgEffects: {}, ...over };
}

function frame(over: Partial<SceneState> = {}, transitionSec = 0): Frame {
    return { state: state(over), transitionSec, holdSec: 0, blocking: true };
}

const leaves = (root: Element): DrawnLeaf[] => sceneOf(root)?.snapshot() ?? [];

function slot(over: Partial<SlotState> = {}): SlotState {
    return { sprite: { bodyUrl: "/a.png" }, name: "a", lit: true, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: 1, ...over };
}

/** Decode a greyscale PNG made by `greyColumnPng`: one byte per row after the filter byte. */
function decodeColumn(png: Uint8Array): { width: number; rows: number[] } {
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    let at = 8;
    let width = 0;
    const idat: number[] = [];
    while (at < png.length) {
        const len = view.getUint32(at);
        const type = String.fromCharCode(...png.subarray(at + 4, at + 8));
        const data = png.subarray(at + 8, at + 8 + len);
        if (type === "IHDR") {
            width = view.getUint32(at + 8);
            expect([data[8], data[9]]).toEqual([8, 0]);
        }
        if (type === "IDAT") idat.push(...data);
        at += 12 + len;
    }
    const raw = inflateSync(Uint8Array.from(idat));
    const rows: number[] = [];
    for (let j = 0; j < raw.length; j += 2) {
        expect(raw[j]).toBe(0);
        rows.push(raw[j + 1]);
    }
    return { width, rows };
}

describe("black ramp filter", () => {
    it("multiplies the body and its face by the ramp down the plate's own box, alpha kept", () => {
        const { container } = render(<Stage frame={frame({ slots: { m: slot({ black: { start: 0.2, end: 0.7 } }) } })} label="stage" />);
        const [body] = leaves(container);
        expect(body.tags.black).toBe("0.2,0.7");
        expect(body.tags.sprite).toBe("a");
        expect(body.filters).toEqual([{ ramp: { start: 0.2, end: 0.7, box: { x: 0, y: 0, w: 1024, h: 1024 } } }]);
    });

    it("the ramp image is a valid PNG column: k = clamp((t - start) / (end - start)) at each row centre, black on top", () => {
        const ramp = { start: 0.2, end: 0.7 };
        const uri = blackRampImage(ramp);
        expect(uri.startsWith("data:image/png;base64,")).toBe(true);
        const png = Uint8Array.from(atob(uri.slice("data:image/png;base64,".length)), (c) => c.charCodeAt(0));
        const { width, rows } = decodeColumn(png);
        expect(width).toBe(1);
        expect(rows.length).toBe(RAMP_ROWS);
        rows.forEach((v, j) => {
            const t = (j + 0.5) / RAMP_ROWS;
            expect(v).toBe(Math.round(Math.min(1, Math.max(0, (t - 0.2) / 0.5)) * 255));
        });
        expect(rows[0]).toBe(0);
        expect(rows[RAMP_ROWS - 1]).toBe(255);
        expect(rows[Math.floor(0.45 * RAMP_ROWS)]).toBeGreaterThan(120);
        expect(rows[Math.floor(0.45 * RAMP_ROWS)]).toBeLessThan(135);
        expect([...blackRampRows(ramp, 4)]).toEqual([0, 89, 217, 255]);
        expect(decodeColumn(greyColumnPng(Uint8Array.from([1, 2, 3]))).rows).toEqual([1, 2, 3]);
    });

    it("the face replaces the body inside its rect: the body is clipped out there by an even-odd hole", () => {
        expect(faceHole({ x: 512, y: 120, w: 51, h: 71 }, { w: 1024, h: 1024 })).toBe("polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, 50% 11.71875%, 54.98046875% 11.71875%, 54.98046875% 18.65234375%, 50% 18.65234375%, 50% 11.71875%)");
    });

    it("a body with a face patch is drawn with that hole; one without keeps its full rect", () => {
        const face = { bodyUrl: "/b.png", faceUrl: "/f.png", facePos: { x: 512, y: 120, w: 51, h: 71 }, bodySize: { w: 1024, h: 1024 } };
        const { container } = render(<Stage frame={frame({ slots: { m: slot({ sprite: face }), l: slot() } })} label="stage" />);
        const bodies = leaves(container).filter((l) => l.role === "body");
        const holed = bodies.filter((b) => b.url === asset("/b.png"));
        const whole = bodies.filter((b) => b.url === asset("/a.png"));
        expect(holed.map((b) => b.uv)).toEqual([
            [0, 0, 1, 0.1171875],
            [0, 120 / 1024 + 71 / 1024, 1, 1],
            [0, 0.1171875, 0.5, 120 / 1024 + 71 / 1024],
            [563 / 1024, 0.1171875, 1, 120 / 1024 + 71 / 1024],
        ]);
        expect(whole.map((b) => b.uv)).toEqual([[0, 0, 1, 1]]);
    });

    it("no ramp, no filter", () => {
        const { container } = render(<Stage frame={frame({ slots: { m: slot() } })} label="stage" />);
        expect(leaves(container).map((l) => [l.tags.black, l.filters])).toEqual([[undefined, []]]);
        expect([...container.querySelectorAll("filter")].filter((f) => !f.closest("[data-story-camera-color]") && !f.closest("[data-story-post-blur]"))).toHaveLength(0);
    });
});

describe("blocker slide mask", () => {
    it("the mask is slide_left's alpha: opaque left, clear right, 128 square", () => {
        const m = maskAlpha();
        expect(m.length).toBe(MASK_SIZE * MASK_SIZE);
        expect([m[0], m[64], m[127]]).toEqual([254, 204, 0]);
        expect(sampleMask(-1, 0.5)).toBeCloseTo(sampleMask(0, 0.5), 12);
        expect(sampleMask(2, 0.5)).toBe(0);
    });

    it("sampling is bilinear on texel centres, rows top first, clamped", () => {
        const m = maskAlpha();
        const n = MASK_SIZE;
        const at = (r: number, c: number) => m[r * n + c] / 255;
        let rowVariant = 0;
        let colVariant = 0;
        for (let r = 0; r < n; r += 7) {
            for (let c = 20; c < 120; c += 3) {
                expect(sampleMask((c + 0.5) / n, (r + 0.5) / n)).toBeCloseTo(at(r, c), 12);
                if (at(r, c) !== at(n - 1 - r, c)) rowVariant += 1;
                if (at(r, c) !== at(r, c + 1)) {
                    colVariant += 1;
                    expect(sampleMask((c + 1) / n, (r + 0.5) / n)).toBeCloseTo((at(r, c) + at(r, c + 1)) / 2, 12);
                }
            }
        }
        expect(rowVariant).toBeGreaterThan(10);
        expect(colVariant).toBeGreaterThan(10);
    });

    it("u' is the shader's: k = clamp((A - 0.2) * 1.25), u' = (u - (k(End + Slide) - End)) / (k(Width - End) + End)", () => {
        expect(SLIDE_MAT).toEqual({ slide: 0.601, width: 0.787, end: 0.641, height: 1 });
        for (const [u, A] of [
            [0.3, 0.6],
            [0.9, 0.2],
            [0, 1],
            [0.5, 0.05],
        ]) {
            const k = Math.min(1, Math.max(0, (A - 0.2) * 1.25));
            expect(slideU(u, A)).toBeCloseTo((u - (k * (0.641 + 0.601) - 0.641)) / (k * (0.787 - 0.641) + 0.641), 12);
        }
    });

    it("alpha is clamp(mask + A): opaque at A = 1, clear at A = 0, a flat A below 0.2, a wipe opening left to right above it", () => {
        for (const u of [0, 0.3, 0.6, 0.99]) {
            expect(slideAlpha(u, 0.5, 1)).toBe(1);
            expect(slideAlpha(u, 0.5, 0)).toBe(0);
            expect(slideAlpha(u, 0.5, 0.1)).toBeCloseTo(0.1, 12);
        }
        expect(slideAlpha(0.05, 0.5, 0.6)).toBe(1);
        expect(slideAlpha(0.95, 0.5, 0.6)).toBeCloseTo(0.6, 12);
        expect(slideAlpha(0.95, 0.5, 0.6, true)).toBe(slideAlpha(0.05, 0.5, 0.6));
    });

    it("ENABLE_VERTICAL: v' = (v - (k (End + Slide) - End)) / (k (_Height - End) + End) with the 2.8.01 material's _Height = 1", () => {
        for (const [v, A] of [
            [0.3, 0.6],
            [0.9, 0.2],
            [0, 1],
            [0.5, 0.05],
            [0.7, 0.85],
        ]) {
            const k = Math.min(1, Math.max(0, (A - 0.2) * 1.25));
            expect(slideV(v, A)).toBeCloseTo((v - (k * (0.641 + 0.601) - 0.641)) / (k * (1 - 0.641) + 0.641), 12);
        }
        expect(slideV(0.5, 1)).toBeCloseTo(0.5 - 0.601, 12);
        expect(slideV(0.5, 0)).toBeCloseTo((0.5 + 0.641) / 0.641, 12);
    });

    it("ENABLE_VERTICAL samples the mask at (v', u): v comes from the screen row (bottom = 0, top with inverse), u picks the mask row", () => {
        const n = MASK_SIZE;
        const m = maskAlpha();
        const bilinear = (s: number, t: number) => {
            const fx = Math.min(n - 1, Math.max(0, s * n - 0.5));
            const fy = Math.min(n - 1, Math.max(0, (1 - t) * n - 0.5));
            const x0 = Math.floor(fx);
            const y0 = Math.floor(fy);
            const x1 = Math.min(n - 1, x0 + 1);
            const y1 = Math.min(n - 1, y0 + 1);
            const a = m[y0 * n + x0] + (m[y0 * n + x1] - m[y0 * n + x0]) * (fx - x0);
            const b = m[y1 * n + x0] + (m[y1 * n + x1] - m[y1 * n + x0]) * (fx - x0);
            return (a + (b - a) * (fy - y0)) / 255;
        };
        for (const [u, y, A] of [
            [0.2, 0.1, 0.5],
            [0.8, 0.6, 0.35],
            [0.5, 0.95, 0.7],
        ]) {
            const v = 1 - y;
            expect(verticalSlideAlpha(u, y, A)).toBeCloseTo(Math.min(1, bilinear(slideV(v, A), u) + A), 12);
            expect(verticalSlideAlpha(u, y, A, true)).toBeCloseTo(Math.min(1, bilinear(slideV(y, A), u) + A), 12);
        }
        for (const y of [0, 0.4, 0.99]) {
            expect(verticalSlideAlpha(0.3, y, 1)).toBe(1);
            expect(verticalSlideAlpha(0.3, y, 0)).toBe(0);
        }
        expect(verticalSlideAlpha(0.5, 0.95, 0.6)).toBe(1);
        expect(verticalSlideAlpha(0.5, 0.05, 0.6)).toBeCloseTo(0.6, 12);
        expect(verticalSlideAlpha(0.5, 0.05, 0.6, true)).toBe(verticalSlideAlpha(0.5, 0.95, 0.6));
    });

    it("a vertical paint runs the vertical alpha down the rows", () => {
        const data = new Uint8ClampedArray(4 * 1 * 2);
        paintSlide(data, 1, 2, { a: 0.6, r: 0, g: 0, b: 0 }, false, true);
        expect(data[3]).toBe(Math.round(verticalSlideAlpha(0.5, 0.25, 0.6) * 255));
        expect(data[7]).toBe(Math.round(verticalSlideAlpha(0.5, 0.75, 0.6) * 255));
        expect(data[3]).not.toBe(data[7]);
    });

    it("paints the image colour with the shader alpha at pixel CENTRES", () => {
        const data = new Uint8ClampedArray(4 * 2 * 1);
        paintSlide(data, 2, 1, { a: 0.3, r: 1, g: 0.5, b: 0 }, false);
        expect([data[0], data[1], data[2]]).toEqual([255, 128, 0]);
        const centre = Math.round(slideAlpha(0.25, 0.5, 0.3) * 255);
        const corner = Math.round(slideAlpha(0, 0.5, 0.3) * 255);
        expect(centre).not.toBe(corner);
        expect(data[3]).toBe(centre);
        expect(data[7]).toBe(Math.round(slideAlpha(0.75, 0.5, 0.3) * 255));
    });
});

describe("blocker colour", () => {
    it("the tween runs DOTween's default ease (OutQuad) on the RAW channels from where it stood", () => {
        expect(DOTWEEN_DEFAULT_EASE).toBe(EASE_OUT_QUAD);
        expect(dotweenDefaultCurve(0.5)).toBeCloseTo(0.75, 12);
        const t = { from: { a: 0, r: 0, g: 0, b: 0 }, to: { a: 1, r: 1, g: 0, b: 0 }, start: 1000, sec: 2 };
        expect(colourAt(t, 2000)).toEqual({ a: 0.75, r: 0.75, g: 0, b: 0 });
        expect(colourAt(t, 9000)).toEqual(t.to);
        expect(colourAt({ ...t, sec: 0 }, 1000)).toEqual(t.to);
    });

    it("the drawn colour is the clamped Color32: a=1 r=255 is white until the very end of a fade to black", () => {
        expect(vertexColour({ a: 1, r: 255, g: 0.5, b: -3 })).toEqual({ a: 1, r: 1, g: 128 / 255, b: 0 });
        expect(blockerFill({ a: 1, r: 255, g: 0.5, b: -3 })).toBe("rgba(255, 128, 0, 1)");
        const t = { from: { a: 1, r: 255, g: 255, b: 255 }, to: { a: 1, r: 0, g: 0, b: 0 }, start: 0, sec: 1.5 };
        expect(blockerFill(colourAt(t, 1200))).toBe("rgba(255, 255, 255, 1)");
        expect(blockerFill(colourAt(t, 1500))).toBe("rgba(0, 0, 0, 1)");
    });

    describe("on the stage", () => {
        beforeEach(() => {
            vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
        });
        afterEach(() => {
            vi.restoreAllMocks();
            vi.useRealTimers();
        });

        it("paints every frame itself, holding a clamped white before it cuts to black", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 255, g: 255, b: 255 } }, 0)} label="stage" />);
            const fill = () => container.querySelector<HTMLElement>("[data-story-blocker]")?.style.backgroundColor;
            expect(fill()).toBe("rgb(255, 255, 255)");
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 0, g: 0, b: 0 } }, 1.5)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(fill()).toBe("rgb(255, 255, 255)");
            act(() => {
                vi.advanceTimersByTime(600);
            });
            expect(fill()).toBe("rgb(0, 0, 0)");
        });

        it("a blocker that starts while a non-blocking one is still fading starts from the LIVE colour", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 0, r: 0, g: 0, b: 0 } }, 0)} label="stage" />);
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 0, g: 0, b: 0 } }, 2)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            rerender(<Stage frame={frame({ blocker: { a: 0.2, r: 0, g: 0, b: 0 } }, 1)} label="stage" />);
            const alpha = Number(/rgba\(0, 0, 0, ([\d.]+)\)/.exec(container.querySelector<HTMLElement>("[data-story-blocker]")?.style.backgroundColor ?? "")?.[1]);
            // 1 s into a 2 s OutQuad fade: 0.75, not the old target 1.
            expect(alpha).toBeGreaterThan(0.7);
            expect(alpha).toBeLessThan(0.8);
        });

        it("reduced motion makes the blocker instant, like every other transition", () => {
            const mm = vi.spyOn(window, "matchMedia").mockImplementation((q: string) => ({ matches: q.includes("reduce"), media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList);
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 0, r: 0, g: 0, b: 0 } }, 0)} label="stage" />);
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 0, g: 0, b: 0 } }, 2)} label="stage" />);
            expect(container.querySelector<HTMLElement>("[data-story-blocker]")?.style.backgroundColor).toBe("rgb(0, 0, 0)");
            mm.mockRestore();
        });

        it("the slider draws on a canvas and hides the flat fill; the default material keeps the fill", () => {
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 0, g: 0, b: 0, slider: true, mirror: true } }, 1)} label="stage" />);
            expect(container.querySelector<HTMLElement>("[data-story-blocker-slide]")?.dataset.storyBlockerSlide).toBe("mirror");
            expect(container.querySelector<HTMLElement>("[data-story-blocker]")?.style.opacity).toBe("0");
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 0, g: 0, b: 0 } }, 1)} label="stage" />);
            expect(container.querySelector("[data-story-blocker-slide]")).toBeNull();
            expect(container.querySelector<HTMLElement>("[data-story-blocker]")?.style.opacity).toBe("");
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 0, g: 0, b: 0, slider: true, vertical: true, mirror: true } }, 1)} label="stage" />);
            expect(container.querySelector<HTMLElement>("[data-story-blocker-slide]")?.dataset.storyBlockerSlide).toBe("verticalmirror");
            expect(container.querySelector<HTMLElement>("[data-story-blocker]")?.style.opacity).toBe("0");
        });

        it("the image's alpha follows the tween frame by frame", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const image = { name: "blocker_movi", url: "/imgs/blocker_movi.png" };
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image } }, 0)} label="stage" />);
            rerender(<Stage frame={frame({ blocker: { a: 0, r: 1, g: 1, b: 1, image } }, 1)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(496);
            });
            const now = performance.now();
            const u = dotweenDefaultCurve(Math.min(1, now / 1000));
            const op = Number(container.querySelector<HTMLImageElement>("img[data-story-blocker-image]")?.style.opacity);
            expect(op).toBeGreaterThan(0.1);
            expect(op).toBeCloseTo(Math.round((1 - u) * 255) / 255, 1);
        });

        it("the slider paints the clamped, byte-rounded vertex colour", () => {
            let painted: Uint8ClampedArray | null = null;
            const fake = { createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }), putImageData: (img: { data: Uint8ClampedArray }) => (painted = img.data.slice()) };
            vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(fake as unknown as CanvasRenderingContext2D);
            const colour = { a: 0.3017, r: 255, g: 0.5, b: 0 };
            render(<Stage frame={frame({ blocker: { ...colour, slider: true } }, 0)} label="stage" />);
            const expected = new Uint8ClampedArray(320 * 180 * 4);
            paintSlide(expected, 320, 180, vertexColour(colour), false);
            const raw = new Uint8ClampedArray(320 * 180 * 4);
            paintSlide(raw, 320, 180, colour, false);
            expect(raw).not.toEqual(expected);
            expect(painted).toEqual(expected);
        });

        it("an `image` sprite replaces the white quad, its alpha the colour's and its RGB multiplied by it", () => {
            const { container } = render(<Stage frame={frame({ blocker: { a: 0.5, r: 1, g: 0.5, b: 0, image: { name: "blocker_movi", url: "/imgs/blocker_movi.png" } } }, 0)} label="stage" />);
            const img = container.querySelector<HTMLImageElement>("img[data-story-blocker-image]");
            expect(img?.getAttribute("src")).toContain("/imgs/blocker_movi.png");
            expect(img?.style.opacity).toBe(String(128 / 255));
            expect(container.querySelector<HTMLElement>("[data-story-blocker]")?.style.opacity).toBe("0");
            const matrix = container.querySelector("feColorMatrix");
            expect(img?.style.filter.replace(/"/g, "")).toBe(`url(#${matrix?.parentElement?.id})`);
            expect(matrix?.getAttribute("values")).toBe(`1 0 0 0 0 0 ${128 / 255} 0 0 0 0 0 0 0 0 0 0 0 1 0`);
        });

        it("a sprite that arrives with a fade-in is never opaque in the DOM before the tween (main_11-04_beg line 47)", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const img = { name: "blocker_movi", url: "/imgs/blocker_movi.png", seq: 1 };
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 0, r: 0, g: 0, b: 0 } }, 0)} label="stage" />);
            const seen: string[] = [];
            const watch = new MutationObserver(() => undefined);
            watch.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"], attributeOldValue: true });
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img } }, 1)} label="stage" />);
            for (const r of watch.takeRecords()) {
                if (r.type === "attributes" && (r.target as Element).matches("img[data-story-blocker-image]")) seen.push(r.oldValue ?? "");
                if (r.type === "childList") for (const n of r.addedNodes) if (n instanceof Element) for (const el of [n, ...n.querySelectorAll("img[data-story-blocker-image]")]) if (el.matches("img[data-story-blocker-image]")) seen.push((el as HTMLElement).style.cssText);
            }
            watch.disconnect();
            const sprite = container.querySelector<HTMLImageElement>("img[data-story-blocker-image]");
            expect(sprite?.style.opacity).toBe("0");
            expect(seen.some((v) => /opacity: 1(;|$)/.test(v))).toBe(false);
        });

        it("a sprite the engine could not settle (a fade to 0 crossing a halt) shows only if this renderer saw the fade cut; a jump landing drops it", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const img = { name: "blocker_movi", url: "/imgs/blocker_movi.png", seq: 1 };
            const sprite = (c: HTMLElement) => c.querySelector("img[data-story-blocker-image]");
            const landed = render(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: { ...img, uncertain: true } } }, 0)} label="stage" />);
            expect(sprite(landed.container)).toBeNull();
            landed.unmount();
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img } }, 0)} label="stage" />);
            rerender(<Stage frame={frame({ blocker: { a: 0, r: 1, g: 1, b: 1, image: img } }, 1)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(300);
            });
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: { ...img, uncertain: true } } }, 1)} label="stage" />);
            expect(sprite(container)).not.toBeNull();
        });

        it("a zero fade to alpha 0 never completes a tween, so the sprite stays", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const img = { name: "blocker_movi", url: "/imgs/blocker_movi.png", seq: 1 };
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img } }, 0)} label="stage" />);
            rerender(<Stage frame={frame({ blocker: { a: 0, r: 1, g: 1, b: 1, image: img } }, 0)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(500);
            });
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img } }, 0)} label="stage" />);
            expect(container.querySelector("img[data-story-blocker-image]")).not.toBeNull();
        });

        it("the sprite goes when a fade to alpha 0 completes, stays when a later blocker cuts the fade, and comes back on a reload", () => {
            vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
            const img = (seq: number) => ({ name: "blocker_movi", url: "/imgs/blocker_movi.png", seq });
            const sprite = (c: HTMLElement) => c.querySelector("img[data-story-blocker-image]");
            const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img(1) } }, 0)} label="stage" />);
            rerender(<Stage frame={frame({ blocker: { a: 0, r: 1, g: 1, b: 1, image: img(1) } }, 1)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(500);
            });
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img(1) } }, 1)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(1500);
            });
            expect(sprite(container)).not.toBeNull();
            rerender(<Stage frame={frame({ blocker: { a: 0, r: 1, g: 1, b: 1, image: img(1) } }, 1)} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(1500);
            });
            expect(sprite(container)).toBeNull();
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img(1) } }, 1)} label="stage" />);
            expect(sprite(container)).toBeNull();
            rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img(2) } }, 0)} label="stage" />);
            expect(sprite(container)).not.toBeNull();
        });
    });
});

describe("timer sticker", () => {
    it("`time=9999` counts DOWN from 02:46:39 (CountDownTask), as every EN use writes it", () => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
        try {
            const timer = { x: 0, y: 0, width: 400, size: 24, alpha: 1, fadeSec: 0, seq: 1, countdown: 9999 };
            const { container } = render(<Stage frame={frame({ timer })} label="stage" />);
            expect(container.querySelector("[data-story-timer]")?.textContent).toBe("02:46:39");
            act(() => {
                vi.advanceTimersByTime(1200);
            });
            expect(container.querySelector("[data-story-timer]")?.textContent).toBe("02:46:38");
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("curtain slide-in", () => {
    it("a curtain whose from- and to-frames land in one task is first written at its from-size, then moves (DOM order)", () => {
        const c = { direction: 0, fill: 0.5, grad: false, alpha: 1, fadeSec: 0.4, delaySec: 0, from: { fill: 1, alpha: 1, seq: 3 } };
        const { container, rerender } = render(<Stage frame={frame({})} label="stage" />);
        const seen: string[] = [];
        const watch = new MutationObserver(() => undefined);
        watch.observe(container, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"], attributeOldValue: true });
        rerender(<Stage frame={frame({ curtains: { 0: c } })} label="stage" />);
        for (const r of watch.takeRecords()) {
            if (r.type === "childList") for (const n of r.addedNodes) if (n instanceof HTMLElement && n.matches("[data-story-curtain]")) seen.push(`mount ${n.style.height}`);
            if (r.type === "attributes" && (r.target as Element).matches("[data-story-curtain]")) seen.push(`was ${/height: ([^;]+)/.exec(r.oldValue ?? "")?.[1]}`);
        }
        watch.disconnect();
        const node = container.querySelector<HTMLElement>("[data-story-curtain]");
        expect(seen).toContain("was 100%");
        expect(node?.style.height).toBe("50%");
        expect(node?.style.transitionDuration).toBe("0.4s");
    });
});

describe("sticker taps", () => {
    it("becoming the tap target without a new tap does not complete a view, and losing it does not either", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const o: Overlay = { text: "Hello there", x: 0, y: 0, alignment: "left", size: 24, width: 1280, type: { from: 0, delay: 1, seq: 4 } };
            const shown = (c: HTMLElement) => c.querySelector('[data-story-overlay="sticker"] > div')?.textContent ?? "";
            const { container, rerender } = render(<OverlayText overlay={o} kind="sticker" completeSignal={5} tapTarget={false} />);
            rerender(<OverlayText overlay={o} kind="sticker" completeSignal={5} tapTarget />);
            expect(shown(container).length).toBeLessThan(3);
            rerender(<OverlayText overlay={o} kind="sticker" completeSignal={5} tapTarget={false} />);
            expect(shown(container).length).toBeLessThan(3);
            rerender(<OverlayText overlay={o} kind="sticker" completeSignal={6} tapTarget={false} />);
            expect(shown(container).length).toBeLessThan(3);
            rerender(<OverlayText overlay={o} kind="sticker" completeSignal={7} tapTarget />);
            expect(shown(container)).toBe("Hello there");
        } finally {
            vi.useRealTimers();
        }
    });

    it("a replay (new `epoch`) re-types a still-mounted overlay whose seq repeats", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const o: Overlay = { text: "Hello there", x: 0, y: 0, alignment: "left", size: 24, width: 1280, type: { from: 0, delay: 1, seq: 3 } };
            const shown = (c: HTMLElement) => c.querySelector('[data-story-overlay="sticker"] > div')?.textContent ?? "";
            const { container, rerender } = render(<OverlayText overlay={o} kind="sticker" completeSignal={0} epoch={0} />);
            rerender(<OverlayText overlay={o} kind="sticker" completeSignal={1} epoch={0} />);
            expect(shown(container)).toBe("Hello there");
            rerender(<OverlayText overlay={{ ...o, type: { ...o.type, seq: 3 } as Overlay["type"] }} kind="sticker" completeSignal={1} epoch={1} />);
            expect(shown(container).length).toBeLessThan(3);
        } finally {
            vi.useRealTimers();
        }
    });

    it("the tap completes only the current sticker (`m_currentSticker`); an older one keeps typing", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const st = (text: string, seq: number): Overlay => ({ text, x: 0, y: 0, alignment: "left", size: 24, width: 1280, type: { from: 0, delay: 1, seq } });
            const state = { stickers: { a: st("older text", 1), b: st("newer text", 2) }, stickerCurrent: "b" };
            const texts = (c: HTMLElement) => [...c.querySelectorAll('[data-story-overlay="sticker"] > div')].map((n) => n.textContent ?? "");
            const { container, rerender } = render(<Stage frame={frame(state)} label="stage" completeSignal={0} />);
            act(() => {
                vi.advanceTimersByTime(1100);
            });
            rerender(<Stage frame={frame(state)} label="stage" completeSignal={1} />);
            const [a, b] = texts(container);
            expect(b).toBe("newer text");
            expect(a.length).toBeLessThan(5);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("camera shake", () => {
    it("each lap runs on DOTween's default ease, in canvas px on panel_avg's DOM groups and scene segments alike", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const params: CameraShake = { kind: "cameraShake", stop: false, duration: 1, loop: false, xStrength: 20, yStrength: 10, vibrato: 10, randomness: 90, fadeOut: false, seed: 7 };
            const { container } = render(<Stage frame={frame({}, 0)} shake={{ seq: 1, params }} label="stage" />);
            act(() => {
                vi.advanceTimersByTime(496);
            });
            const scene = container.querySelector<HTMLElement>("[data-story-panel-avg]");
            const now = performance.now() / 1000;
            const path = shakePath({ seconds: 1, strength: [20, 10], vibrato: 10, randomness: 90, fadeOut: false, vector: true, seed: 7 });
            const [x, y] = shakeAt(path, dotweenDefaultCurve(now));
            expect(scene?.style.translate).toBe(`${cpx(x)} ${cpx(-y)}`);
            expect(sceneOf(container)?.shake).toEqual([x, -y]);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("sticker typewriter", () => {
    it("truncates markup by typed characters, keeping the tags around what is left", () => {
        const nodes = parseStoryText("ab<i>cd</i>ef");
        expect(truncateNodes(nodes, 3)).toEqual([
            { kind: "text", value: "ab" },
            { kind: "inline", tag: "i", children: [{ kind: "text", value: "c" }] },
        ]);
        expect(truncateNodes(nodes, 0)).toEqual([]);
        expect(truncateNodes(nodes, 99)).toEqual(nodes);
    });

    const sticker = (over: Partial<Overlay> = {}): Overlay => ({ text: "Hello", x: 0, y: 0, alignment: "left", size: 24, width: 1280, ...over });

    it("types from `from` at delay / 0.04 x the controller delay (1000 / cps); delay 0 shows it whole", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const { container, rerender } = render(<OverlayText overlay={sticker({ type: { from: 1, delay: 0.08, seq: 1 } })} kind="sticker" cps={40} />);
            const typed = () => container.querySelector<HTMLElement>("[data-story-overlay] > div");
            expect(typed()?.dataset.storyTyped).toBe("1");
            expect(typed()?.textContent).toBe("H");
            // 40 cps is a 25 ms controller delay, so 0.08 is 50 ms a character.
            act(() => {
                vi.advanceTimersByTime(120);
            });
            expect(typed()?.textContent).toBe("Hel");
            act(() => {
                vi.advanceTimersByTime(1000);
            });
            expect(typed()?.textContent).toBe("Hello");
            expect(typed()?.dataset.storyTyped).toBeUndefined();
            rerender(<OverlayText overlay={sticker({ text: "Hi", type: { from: 0, delay: 0, seq: 2 } })} kind="sticker" cps={40} />);
            act(() => {
                vi.advanceTimersByTime(20);
            });
            expect(typed()?.textContent).toBe("Hi");
            rerender(<OverlayText overlay={sticker({ type: { from: 3, delay: 1, seq: 3 } })} kind="sticker" cps={40} />);
            expect(typed()?.textContent).toBe("Hel");
            rerender(<OverlayText overlay={sticker({ type: { from: 0, delay: -1, seq: 4 } })} kind="sticker" cps={40} />);
            act(() => {
                vi.advanceTimersByTime(100);
            });
            expect(typed()?.textContent).toBe("He");
        } finally {
            vi.useRealTimers();
        }
    });

    it("the stage types the subtitle at the reader's own speed", () => {
        vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] });
        try {
            const sub = sticker({ text: "Hello world", type: { from: 0, delay: 0.04, seq: 1 } });
            const typedAt = (cps: number) => {
                const { container } = render(<Stage frame={frame({ subtitle: sub })} label="stage" cps={cps} />);
                act(() => {
                    vi.advanceTimersByTime(120);
                });
                const n = container.querySelector('[data-story-overlay="subtitle"] > div')?.textContent?.length ?? -1;
                cleanup();
                return n;
            };
            // 120 ms: two or three characters at the game's 40 ms, five or six at 20 ms (16 ms frames).
            expect(typedAt(25)).toBeLessThanOrEqual(3);
            expect(typedAt(50)).toBeGreaterThanOrEqual(5);
        } finally {
            vi.useRealTimers();
        }
    });

    it("no run, or a sticker on its way out, is shown whole; the take-down fades on DOTween's default ease", () => {
        const { container } = render(<OverlayText overlay={sticker()} kind="sticker" />);
        expect(container.textContent).toBe("Hello");
        cleanup();
        const out = render(<OverlayText overlay={sticker({ type: { from: 0, delay: 1, seq: 1 } })} kind="sticker" leavingSec={0.15} />);
        expect(out.container.textContent).toBe("Hello");
        expect(out.container.querySelector<HTMLElement>("[data-story-overlay]")?.style.animationTimingFunction).toBe(DOTWEEN_DEFAULT_EASE);
    });
});

describe("cut-in", () => {
    it("scales the slot child about its centre pivot, moved by minus pov, and tweens it on the plate's fade", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const cutin = { sprite: { bodyUrl: "/a.png" }, name: "a", x: -300, y: 0, width: 200, height: 720, pov: [10, -4] as [number, number], zoom: 1.5, style: "fade" as const, seq: 1 };
        const { container, rerender } = render(<Stage frame={frame({ cutins: { "1": cutin } }, 0.4)} label="stage" />);
        const figure = () =>
            sceneOf(container)
                ?.snapshot(now)
                .find((l) => l.tags.cutin === "a") as DrawnLeaf;
        // The box is 200 x 720 at x = 240; the zoom origin is its centre moved by (-povX, +povY) = (330, 356).
        const f = figure();
        expect(f.tags.zoom).toBe("1.5");
        expect(apply(f.world, 330, 356)).toEqual([330, 356]);
        expect(f.world[0]).toBe(1.5);
        // anchoredPosition (-povX, -povY): x left by 10, y down by -4 from the 1024-at-203 template, so the plate's bottom is 203 - 512 + 4 = -305 below the box's bottom.
        expect(f.rect).toEqual({ x: 240 + 100 - 10 - 512, y: 720 + 305 - 1024, w: 1024, h: 1024 });
        rerender(<Stage frame={frame({ cutins: { "1": { ...cutin, zoom: 1 } } }, 0.4)} label="stage" />);
        now = 1200;
        expect(figure().world[0]).toBeGreaterThan(1);
        expect(figure().world[0]).toBeLessThan(1.5);
        now = 1500;
        expect(figure().world[0]).toBe(1);
    });
});
