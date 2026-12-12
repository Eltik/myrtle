import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { postBlurs } from "#/lib/story/bgeffect";
import type { Frame, SceneState } from "#/lib/story/scene";
import { Stage } from "./Stage";
import { SCENE_SEGMENTS, type SceneGraph, sceneOf } from "./sceneGraph";

const renderers = vi.hoisted(() => ({ made: [] as Array<{ graph: unknown; host: HTMLElement; destroyed: number }> }));
vi.mock("./sceneRenderer", () => ({
    SceneRenderer: class {
        entry: { graph: unknown; host: HTMLElement; destroyed: number };
        constructor(host: HTMLElement, graph: unknown) {
            this.entry = { graph, host, destroyed: 0 };
            renderers.made.push(this.entry);
        }
        destroy() {
            this.entry.destroyed += 1;
        }
    },
}));

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    renderers.made.length = 0;
    for (const owner of [...postBlurs.entries.keys()]) postBlurs.set(owner, null);
});

const sprite = { bodyUrl: "/a.png", faceUrl: "/f.png", facePos: { x: 1, y: 1, w: 2, h: 2 }, bodySize: { w: 4, h: 4 } };
const cg = (layer: number) => ({ key: `c${layer}`, name: "c", url: "/c.png", w: 10, h: 10, layer, seq: layer, x: 0, y: 0, scale: 1, alpha: 1, rotate: 0, tween: { p: 0, s: 0, a: 0, r: 0, pDelay: 0, sDelay: 0, aDelay: 0 }, ease: "linear" });

function frame(over: Partial<SceneState> = {}): Frame {
    const layer = (url: string) => ({ name: url, url, x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall" as const, widthMul: 1, heightMul: 1, rotate: 0 });
    return {
        state: {
            blocker: { a: 0, r: 0, g: 0, b: 0 },
            slots: { m: { sprite, name: "a", lit: true, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: 1 } },
            dialogVisible: false,
            stickers: {},
            effects: {},
            focus: { bg: 0.5 },
            interludes: {},
            cgItems: { a: cg(0), b: cg(3) },
            bgEffects: {},
            background: layer("/bg.png"),
            image: layer("/cg.png"),
            ...over,
        },
        transitionSec: 0.5,
        holdSec: 0,
        blocking: true,
    };
}

const contributors = (g: SceneGraph) => SCENE_SEGMENTS.reduce((n, s) => n + g.contributors(s), 0);

describe("the stage's scene target over its lifetime", () => {
    it("makes one renderer per stage when WebGL exists, keeps it across story changes, and lets go of everything on unmount", async () => {
        vi.stubGlobal("WebGL2RenderingContext", class {});
        const { container, rerender, unmount } = render(<Stage frame={frame()} label="stage" />);
        await act(async () => {});
        const graph = sceneOf(container) as SceneGraph;
        const box = container.querySelector("[data-story-canvas]") as HTMLElement;
        expect(renderers.made).toEqual([{ graph, host: box, destroyed: 0 }]);
        const top = container.querySelector('[data-story-scene="top"]');
        expect(graph.output()).toBe(top);
        expect(contributors(graph)).toBe(5);
        const heard = vi.fn();
        const off = graph.onChange(heard);
        rerender(<Stage frame={frame({ focus: { bg: 0.6 } })} label="stage" />);
        expect(heard).toHaveBeenCalled();
        off();
        rerender(<Stage frame={frame({ background: undefined, image: undefined, slots: {}, cgItems: {} })} label="stage" />);
        await act(async () => {});
        // Only the two pictures still fading out on their own clock remain.
        expect(graph.snapshot().map((l) => l.tags.layer)).toEqual(["background", "image"]);
        expect(graph.output()).toBe(top);
        expect(renderers.made).toHaveLength(1);
        unmount();
        expect(renderers.made[0].destroyed).toBe(1);
        expect(contributors(graph)).toBe(0);
        expect(graph.output()).toBeUndefined();
        expect(graph.listening()).toBe(0);
        expect(sceneOf(box)).toBeNull();
    });

    it("makes no renderer where there is no WebGL at all, and still draws the graph a renderer would read", () => {
        const { container } = render(<Stage frame={frame()} label="stage" />);
        expect(renderers.made).toHaveLength(0);
        expect(
            new Set(
                sceneOf(container)
                    ?.snapshot()
                    .map((l) => l.segment),
            ),
        ).toEqual(new Set(["bg", "char", "image", "cg-0", "cg-3"]));
    });

    it("a focus amount eases on the frame's transition and stops asking for frames once it rests", () => {
        let now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { container, rerender } = render(<Stage frame={frame({ focus: {} })} label="stage" />);
        const graph = sceneOf(container) as SceneGraph;
        rerender(<Stage frame={frame({ focus: { bg: 1 } })} label="stage" />);
        now = 250;
        expect(graph.build("bg", now).live).toBe(true);
        expect(graph.snapshot(now)[0].filters[0]?.focus?.amount).toBeGreaterThan(0);
        now = 600;
        expect(graph.build("bg", now).live).toBe(false);
        expect(graph.snapshot(now)[0].filters).toEqual([{ focus: { amount: 1, colour: 0, blur: true } }]);
    });
});

describe("the post-processing blur of the four rigs (the exact HGMobileBlur chain on the scene target)", () => {
    const filters = (c: HTMLElement) => {
        const box = c.querySelector("[data-story-canvas]") as HTMLElement;
        return [(box.firstElementChild as HTMLElement).style.filter, (c.querySelector("[data-story-cgitems]") as HTMLElement).style.filter];
    };
    const BLUR = { mix: 0.5, spread: 0.25, rest: 0.125, down: 4, iterations: 4 } as const;

    it("hands the newest rig's settings to the scene graph and leaves every CSS filter off the scene groups, the blocker and the UI", () => {
        const { container } = render(<Stage frame={frame()} label="stage" />);
        const graph = sceneOf(container) as SceneGraph;
        expect(graph.postBlur()).toBeNull();
        act(() => postBlurs.set({}, { ...BLUR, seq: 2 }));
        expect(graph.postBlur()).toEqual(BLUR);
        expect(filters(container)).toEqual(["", ""]);
        expect(container.querySelector("[data-story-post-blur]")).toBeNull();
        expect((container.querySelector("[data-story-blocker]") as HTMLElement).style.filter).toBe("");
        expect(container.querySelector("[data-story-ui-overlays]")?.getAttribute("style")).not.toContain("url(");
    });

    it("the newest rig wins, the colour stays in the graph beside it, and the settings go when the rigs do", () => {
        const owner = {};
        const { container } = render(<Stage frame={frame({ effects: { grayscale: 1 } })} label="stage" />);
        const graph = sceneOf(container) as SceneGraph;
        act(() => postBlurs.set(owner, { ...BLUR, seq: 1 }));
        act(() => postBlurs.set({}, { ...BLUR, mix: 1, seq: 3 }));
        expect(graph.postBlur()?.mix).toBe(1);
        expect(graph.colour()).toEqual({ amount: 1, inverse: 0 });
        for (const o of [...postBlurs.entries.keys()]) act(() => postBlurs.set(o, null));
        expect(graph.postBlur()).toBeNull();
        expect(filters(container)).toEqual(["", ""]);
    });

    it("lets go of the store when the stage unmounts", () => {
        const { unmount } = render(<Stage frame={frame()} label="stage" />);
        expect(postBlurs.listeners.size).toBe(1);
        unmount();
        expect(postBlurs.listeners.size).toBe(0);
    });
});
