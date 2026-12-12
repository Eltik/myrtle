import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { STAMP_CLIP_END } from "#/lib/story/animtext";
import { applyEvent, type ClockEvent, createSim, finishBlocking, kvSeedsOf, type LayerTarget, objectsOf, running, type Sim, type SimObject, stepSim } from "#/lib/story/clockSim";
import type { ImageLayer, SceneState } from "#/lib/story/scene";
import { drawnOf, type SlotSims, slotSeedsOf } from "#/lib/story/slotSim";
import type { StageClock } from "./useStoryPlayer";

interface StageClockView {
    gray: number | undefined;
    blocker: Sim["blocker"] | undefined;
    curtains: Sim["curtains"] | undefined;
    item: Sim["item"] | undefined;
    slots: SlotSims | undefined;
    cg: Sim["cg"] | undefined;
    camera: Sim["camera"] | undefined;
    stickersOut: Sim["stickersOut"] | undefined;
    cutins: Sim["cutins"] | undefined;
    interludes: Sim["interludes"] | undefined;
    dialog: number | undefined;
    objects: (target: LayerTarget) => SimObject[] | undefined;
    writers: ClockWriters;
}

/** Each frame's values go straight to the DOM through these; React re-renders only when the set of drawn things changes. */
export interface ClockWriters {
    add: (write: () => void) => () => void;
    sim: () => Sim | null;
}

export const ClockWritersContext = createContext<ClockWriters | null>(null);

/** Registers `write` to run after every clock tick (and once now); it reads the live simulation objects it was handed. */
export function useClockWrite(write: () => void, own?: ClockWriters): void {
    const context = useContext(ClockWritersContext);
    const writers = own ?? context;
    const latest = useRef(write);
    latest.current = write;
    useLayoutEffect(() => {
        if (!writers) return;
        return writers.add(() => latest.current());
    }, [writers]);
}

function signature(s: Sim): string {
    const bt = s.blocker.tween;
    return JSON.stringify([
        objectsOf(s, "image").map((o) => o.id),
        objectsOf(s, "background").map((o) => o.id),
        Object.entries(s.slots.slots).map(([k, v]) => [k, v ? drawnOf(v).map((i) => `${i.id}:${i.name}`) : []]),
        Object.entries(s.curtains).map(([k, c]) => `${k}:${c.grad}`),
        Object.entries(s.cg).map(([k, c]) => `${k}:${c.item.seq}`),
        Object.entries(s.cutins).map(([k, c]) => [k, c.face.slots.m ? drawnOf(c.face.slots.m).map((i) => `${i.id}:${i.name}`) : []]),
        Object.keys(s.stickersOut),
        Object.entries(s.interludes).map(([k, il]) => `${k}:${il.panel.fadeIn?.seq ?? ""}:${il.panel.maskId}:${il.panel.image?.url ?? ""}:${il.panel.character?.name ?? ""}:${il.panel.bg?.url ?? ""}`),
        s.item?.data.seq ?? null,
        bt ? [bt.start, bt.done, bt.cutFadeOut] : null,
    ]);
}

const reducedMotion = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const seedOf = (l: ImageLayer | undefined) => (l ? { url: l.url, pose: { x: l.x, y: l.y, xScale: l.xScale, yScale: l.yScale }, layer: l } : undefined);

/** Runs every renderer-clocked property on one simulation fed with each step's whole command list; a landing seeds it from the settled frame. */
export function useStageClock(clock: StageClock | null | undefined, state: SceneState | undefined): StageClockView {
    const sim = useRef<Sim | null>(null);
    const pending = useRef<{ e: ClockEvent; at: number }[]>([]);
    const seen = useRef<{ seq?: number; skip?: number }>({});
    const raf = useRef(0);
    const stateRef = useRef(state);
    stateRef.current = state;
    const [, setTick] = useState(0);
    const shape = useRef("");
    const writeSet = useRef(new Set<() => void>());
    const writers = useMemo<ClockWriters>(
        () => ({
            add: (write) => {
                writeSet.current.add(write);
                write();
                return () => writeSet.current.delete(write);
            },
            sim: () => sim.current,
        }),
        [],
    );

    const tick = useRef(() => {});
    tick.current = () => {
        const s = sim.current;
        if (!s) return;
        const now = performance.now();
        while (pending.current.length > 0 && pending.current[0].at <= now) {
            const { e, at } = pending.current.shift() as { e: ClockEvent; at: number };
            applyEvent(s, e, at);
        }
        stepSim(s, now);
        const sig = signature(s);
        if (sig !== shape.current) {
            shape.current = sig;
            setTick((t) => t + 1);
        }
        for (const write of writeSet.current) write();
        cancelAnimationFrame(raf.current);
        if (pending.current.length > 0 || running(s)) raf.current = requestAnimationFrame(() => tick.current());
    };

    useEffect(() => () => cancelAnimationFrame(raf.current), []);

    const seq = clock?.seq;
    // biome-ignore lint/correctness/useExhaustiveDependencies: a step is a new `seq`; the object is re-sent with every frame.
    useEffect(() => {
        if (!clock || clock.seq === seen.current.seq) return;
        seen.current = { seq: clock.seq, skip: clock.skippedAt };
        if (clock.landing || clock.fresh || !sim.current) {
            const st = stateRef.current;
            sim.current = clock.landing
                ? createSim(
                      {
                          image: seedOf(st?.image),
                          background: seedOf(st?.background),
                          gray: st?.effects.grayscale ?? 0,
                          blocker: st ? { a: st.blocker.a, r: st.blocker.r, g: st.blocker.g, b: st.blocker.b } : undefined,
                          curtains: st?.curtains,
                          kvs: kvSeedsOf(st?.kvs),
                          item: st?.item,
                          slots: slotSeedsOf(st),
                          cg: Object.values(st?.cgItems ?? {}).filter((c) => !c.gone),
                          cutins: Object.fromEntries(Object.entries(st?.cutins ?? {}).filter(([, c]) => !c.closing)),
                          dialog: st?.dialogVisible,
                          interludes: st?.interludes,
                          shake: st?.shakeLoop ? { ...st.shakeLoop, at: performance.now() } : undefined,
                          spells: Object.values(st?.spells ?? {}).map((s) => s.seq),
                          stamps: Object.fromEntries(
                              Object.values(st?.stamps ?? {})
                                  .filter((s) => (s.age ?? 0) < STAMP_CLIP_END)
                                  .map((s) => [s.seq, performance.now() - (s.age ?? 0) * 1000]),
                          ),
                      },
                      reducedMotion(),
                  )
                : createSim({ dialog: false }, reducedMotion());
            pending.current = [];
            shape.current = "";
        }
        for (const e of clock.events) pending.current.push({ e, at: clock.startedAt + e.at * 1000 });
        tick.current();
    }, [seq]);

    const skippedAt = clock?.skippedAt;
    useEffect(() => {
        const s = sim.current;
        if (skippedAt === undefined || skippedAt === seen.current.skip || !s) return;
        seen.current = { ...seen.current, skip: skippedAt };
        // Only what the skipped wait was holding on finishes; commands it had not reached yet start now and run their course.
        finishBlocking(s, skippedAt);
        // The skip collapses every later wait too, so a blocking tween made after the skip point is done before the commands past its wait.
        let group = pending.current[0]?.at;
        for (const { e, at } of pending.current) {
            if (at > group) finishBlocking(s, skippedAt);
            group = at;
            applyEvent(s, e, skippedAt);
        }
        pending.current = [];
        tick.current();
    }, [skippedAt]);

    const s = sim.current;
    return {
        gray: s ? s.gray.value : undefined,
        blocker: s ? s.blocker : undefined,
        curtains: s ? s.curtains : undefined,
        item: s ? s.item : undefined,
        slots: s ? s.slots : undefined,
        cg: s ? s.cg : undefined,
        camera: s ? s.camera : undefined,
        stickersOut: s ? s.stickersOut : undefined,
        cutins: s ? s.cutins : undefined,
        interludes: s ? s.interludes : undefined,
        dialog: s ? s.dialog.alpha : undefined,
        objects: (target) => (s ? objectsOf(s, target) : undefined),
        writers,
    };
}
