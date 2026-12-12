/** The React side of the WebGL scene target: the graph in context, the layers that feed it, the scene's outputs, and the lazily loaded renderer. */
import type React from "react";
import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";
import { cssEase, Eased, type SceneBuild, type SceneGraph, type SceneSegment } from "./sceneGraph";
import type { SceneRenderer } from "./sceneRenderer";

export const SceneContext = createContext<SceneGraph | null>(null);

/** Feeds `build` into `segment` at `order` for as long as the component is mounted; every commit asks for a new frame. */
export function useSceneLayer(segment: SceneSegment, order: number, build: SceneBuild): void {
    const graph = useContext(SceneContext);
    const latest = useRef(build);
    latest.current = build;
    useLayoutEffect(() => {
        if (!graph) return;
        return graph.add(segment, order, (now) => latest.current(now));
    }, [graph, segment, order]);
    useLayoutEffect(() => {
        graph?.invalidate();
    });
}

export function SceneCanvas({ label }: { label?: string }): React.ReactElement {
    const graph = useContext(SceneContext);
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!graph || !el) return;
        return graph.attach(el);
    }, [graph]);
    const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true };
    return <div ref={ref} data-story-scene="top" {...a11y} className="pointer-events-none absolute inset-0" />;
}

export function useEased(target: number, sec: number, ease: string | undefined): Eased {
    const eased = useRef<Eased | null>(null);
    if (!eased.current) eased.current = new Eased(target);
    const e = eased.current;
    useLayoutEffect(() => {
        e.set(target, sec, cssEase(ease), performance.now());
    });
    return e;
}

export function useMountedAt(): number {
    const at = useRef<number | null>(null);
    if (at.current === null) at.current = performance.now();
    return at.current;
}

export const fadeAt = (direction: "in" | "out", since: number, sec: number, now: number): number => {
    const u = sec > 0 ? Math.min(1, Math.max(0, (now - since) / (sec * 1000))) : 1;
    return direction === "in" ? u : 1 - u;
};

type RendererModule = typeof import("./sceneRenderer");

/** Loads the renderer once the stage mounts and keeps one per stage; a chunk that fails to load leaves the scene undrawn, as a missing context does. */
export function useSceneRenderer(graph: SceneGraph, box: React.RefObject<HTMLElement | null>): void {
    const renderer = useRef<SceneRenderer | null>(null);
    useEffect(() => {
        if (typeof WebGLRenderingContext === "undefined" && typeof WebGL2RenderingContext === "undefined") return;
        let live = true;
        import("./sceneRenderer")
            .then((m: RendererModule) => {
                const el = box.current;
                if (!live || !el) return;
                renderer.current = new m.SceneRenderer(el, graph);
            })
            .catch(() => {});
        return () => {
            live = false;
            renderer.current?.destroy();
            renderer.current = null;
        };
    }, [graph, box]);
}
