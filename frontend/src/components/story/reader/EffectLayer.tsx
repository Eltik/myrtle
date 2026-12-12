/** PixiJS is imported only once a scene asks for an effect; inside a stage the effects draw as a segment of its scene. */
import type React from "react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { asset } from "#/components/operators/detail/impl/assets";
import { type BgEffect, type EdgeScene, fxOffByQuery } from "#/lib/story/bgeffect";
import type { EffectStage } from "./effectStage";
import { SceneContext } from "./SceneView";
import type { SceneSegment } from "./sceneGraph";

type StageModule = typeof import("./effectStage");

function resolver(): (path: string) => string {
    const root = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("fxroot") : null;
    if (!root) return (path) => asset(path);
    const base = root.replace(/\/$/, "");
    return (path) => base + path.replace(/^\/spine\/avg\/effects/, "");
}

function prefersReducedMotion(): boolean {
    return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function EffectLayer({ effects, enabled, band, around, segment, order = 0 }: { effects: Record<string, BgEffect> | undefined; enabled: boolean; band?: string; around?: EdgeScene; segment?: SceneSegment; order?: number }): React.ReactElement | null {
    const graph = useContext(SceneContext);
    const host = useRef<HTMLDivElement>(null);
    const stage = useRef<EffectStage | null>(null);
    const [mod, setMod] = useState<StageModule | null>(null);
    // Read after hydration, so the server and the first client render agree.
    const [queryOff, setQueryOff] = useState(false);
    useEffect(() => setQueryOff(fxOffByQuery(window.location.search)), []);
    const on = enabled && !queryOff;
    const list = useMemo(() => Object.values(effects ?? {}), [effects]);
    const listRef = useRef(list);
    listRef.current = list;
    const aroundKey = around ? JSON.stringify(around) : "";
    const aroundRef = useRef(around);
    aroundRef.current = around;
    const wanted = on && list.length > 0;

    useEffect(() => {
        if (!wanted || mod) return;
        let live = true;
        import("./effectStage")
            .then((m) => {
                if (live) setMod(m);
            })
            .catch(() => {});
        return () => {
            live = false;
        };
    }, [wanted, mod]);

    useEffect(() => {
        const el = host.current;
        if (!mod || !on || !el) return;
        const s = new mod.EffectStage(el, { resolveUrl: resolver(), reducedMotion: prefersReducedMotion(), ...(graph && segment ? { scene: { graph, segment, order } } : {}) });
        stage.current = s;
        s.sync(listRef.current);
        if (aroundRef.current) s.edges(aroundRef.current);
        return () => {
            s.destroy();
            stage.current = null;
        };
    }, [mod, on, graph, segment, order]);

    useEffect(() => {
        stage.current?.sync(on ? list : []);
    }, [list, on]);

    useEffect(() => {
        if (aroundKey && aroundRef.current) stage.current?.edges(aroundRef.current); // by the scene's content, not the object made each render
    }, [aroundKey]);

    if (!on) return null;
    return <div ref={host} data-story-fx={band ?? ""} aria-hidden="true" className="pointer-events-none absolute inset-0" />;
}
