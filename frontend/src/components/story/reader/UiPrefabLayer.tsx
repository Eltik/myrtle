/** `[avgdisplay(style=animekv)]` holders of one slot, each a UGUI prefab drawn in the stage's scene in its slot's segment; PixiJS loads only once one is shown. */
import type React from "react";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { asset } from "#/components/operators/detail/impl/assets";
import type { Sim } from "#/lib/story/clockSim";
import type { AnimatedKv, DisplaySlot } from "#/lib/story/displays";
import { entryTime, KvMotion } from "#/lib/story/uiPrefab";
import { SceneContext } from "./SceneView";
import type { SceneGraph } from "./sceneGraph";
import type { UiClock, UiPrefabView } from "./uiPrefabView";
import { ClockWritersContext } from "./useStageClock";

type ViewModule = typeof import("./uiPrefabView");

const UI_PREFAB_ROOT = "/spine/avg/animatedkv";

function animatedKvUrl(name: string): string {
    const root = import.meta.env.DEV && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("uiroot") : null;
    const rel = `/${name}/${name}[ui].json`;
    return root ? root.replace(/\/$/, "") + rel : asset(UI_PREFAB_ROOT + rel);
}

/** The entry clip and its time: `len` times the stage clock's scrub fraction for this entry, `to` without one (a landing); the rest pose without an entry. With the holder's `motion` the fraction is the entry tween's own value on the holder's frame grid at `now`, and the root's place comes with it. Autoplay runs on the same simulation: a new one restarts it, an instant (reduced motion) one holds it. */
export function kvClock(kv: AnimatedKv, sim: () => Sim | null | undefined, entries: readonly (number | null)[], lengths: readonly number[], motion?: KvMotion): UiClock {
    const e = kv.entry;
    const clip = e ? (entries[e.index] ?? null) : null;
    return (now) => {
        const s = sim() ?? undefined;
        const base = { epoch: s, held: s?.instant ?? false, ...(motion ? { place: motion.at(now, s ?? null) } : {}) };
        if (!e || clip === null) return { clip: null, t: 0, ...base };
        const live = s?.kvs[kv.id];
        const tw = live?.tween;
        const v = live && live.seq === e.seq ? (motion && tw && !tw.cut ? motion.entry(tw, now) : live.value) : e.to;
        return { clip, t: entryTime(lengths[clip] ?? 0, v), ...base };
    };
}

/** A kv's place among its slot's contributions: after the slot's pictures (0), before its display effects (2), by layer then arrival. */
export const kvOrder = (kv: Pick<AnimatedKv, "layer" | "seq">): number => 1 + (kv.layer + kv.seq * 1e-6) * 1e-3;

function Holder({ kv, mod, sec, graph }: { kv: AnimatedKv; mod: ViewModule; sec: number; graph: SceneGraph }): React.ReactElement {
    const view = useRef<UiPrefabView | null>(null);
    const writers = useContext(ClockWritersContext);
    const kvRef = useRef(kv);
    kvRef.current = kv;
    const motion = useRef<KvMotion | null>(null);
    motion.current ??= new KvMotion(performance.now(), kv.x, kv.y, kv.scaleX, kv.scaleY);
    const clockOf = (k: AnimatedKv): UiClock => {
        const doc = view.current?.doc;
        if (!doc) return () => ({ clip: null, t: 0 });
        return kvClock(
            k,
            () => writers?.sim(),
            doc.entries,
            doc.clips.map((c) => c.length),
            motion.current ?? undefined,
        );
    };
    const placeKey = `${kv.x},${kv.y},${kv.scaleX},${kv.scaleY}`;
    // biome-ignore lint/correctness/useExhaustiveDependencies: a command moves the root only when it changes the place; this render's `sec` is that command's duration.
    useLayoutEffect(() => {
        const m = motion.current;
        if (!m) return;
        const s = writers?.sim() ?? null;
        m.place(kv.x, kv.y, kv.scaleX, kv.scaleY, s?.instant ? 0 : sec, performance.now(), s);
        graph.invalidate();
    }, [placeKey]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a holder reloads only for a new prefab name.
    useEffect(() => {
        const v = new mod.UiPrefabView({ graph, segment: kv.slot, order: kvOrder(kv), key: `kv:${kv.id}:${kv.name}` }, () => ({ clip: null, t: 0 }));
        view.current = v;
        void v.load(animatedKvUrl(kv.name)).then((ok) => {
            if (ok) v.setClock(clockOf(kvRef.current));
        });
        return () => {
            v.destroy();
            view.current = null;
        };
    }, [mod, kv.name, graph]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new entry is a new scrub.
    useEffect(() => {
        view.current?.setClock(clockOf(kv));
    }, [kv.entry?.seq]);
    return <i data-story-kv={kv.name} />;
}

export function UiPrefabLayer({ kvs, slot, sec }: { kvs: Record<string, AnimatedKv> | undefined; slot: DisplaySlot; sec: number; ease?: string }): React.ReactElement | null {
    const graph = useContext(SceneContext);
    const list = Object.values(kvs ?? {})
        .filter((k) => k.slot === slot)
        .sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    const [mod, setMod] = useState<ViewModule | null>(null);
    const wanted = list.length > 0 && graph !== null;
    useEffect(() => {
        if (!wanted || mod) return;
        let live = true;
        import("./uiPrefabView")
            .then((m) => {
                if (live) setMod(m);
            })
            .catch(() => {});
        return () => {
            live = false;
        };
    }, [wanted, mod]);
    if (!wanted || !mod || !graph) return null;
    return (
        <div data-story-kvs={slot} aria-hidden="true" hidden>
            {list.map((k) => (
                <Holder key={`${k.id}:${k.name}`} kv={k} mod={mod} sec={sec} graph={graph} />
            ))}
        </div>
    );
}
