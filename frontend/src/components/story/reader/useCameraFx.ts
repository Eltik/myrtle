import { useEffect, useRef } from "react";
import { postBlurs } from "#/lib/story/bgeffect";
import type { Chaos } from "#/lib/story/displays";
import { smoothStepValue } from "./cameraFx";
import { prefersReducedMotion } from "./StageOverlays";
import type { SceneGraph } from "./sceneGraph";
import { epochKey } from "./stageFx";

/** `[cameraeffect effect=Chaos]`: the amount tween `SmoothStep.Start` installs (`Mathf.SmoothStep` from the standing amount to keep ? 1 : 0 over the fade) fed to the scene graph on its own animation frames; the effect is off once a fade-out reaches 0. */
export function useChaosFx(graph: SceneGraph, chaos: Chaos | undefined, epoch: number): void {
    const key = epochKey(epoch, chaos?.seq);
    const amount = useRef(0);
    // biome-ignore lint/correctness/useExhaustiveDependencies: the tween restarts only on a new command.
    useEffect(() => {
        if (!chaos) {
            amount.current = 0;
            graph.setChaos(null);
            return;
        }
        const still = prefersReducedMotion();
        const from = amount.current;
        const start = performance.now();
        let id = 0;
        const step = (now: number) => {
            const k = chaos.fadeSec > 0 && !still ? (now - start) / 1000 / chaos.fadeSec : 1;
            amount.current = k >= 1 ? chaos.amount : smoothStepValue(from, chaos.amount, k);
            graph.setChaos(amount.current <= 0 && k >= 1 ? null : { from: chaos.from, to: chaos.to, amount: amount.current, still });
            if (k < 1) id = requestAnimationFrame(step);
        };
        step(start);
        return () => cancelAnimationFrame(id);
    }, [key, chaos === undefined, graph]);
}

export function usePostBlurFx(graph: SceneGraph): void {
    useEffect(() => {
        const apply = () => graph.setPostBlur(postBlurs.top());
        apply();
        const off = postBlurs.subscribe(apply);
        return () => {
            off();
            graph.setPostBlur(null);
        };
    }, [graph]);
}
