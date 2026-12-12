/** One UGUI prefab in the stage's scene: loads the doc, then poses it on the scene's frame clock as a hosted node of its slot's segment. */
import * as PIXI from "pixi.js";
import { CANVAS_H, CANVAS_W } from "#/lib/story/canvas";
import type { KvPlace, UiDoc } from "#/lib/story/uiPrefab";
import { type Affine, about, compose, type SceneGraph, type SceneSegment, scale, translate } from "./sceneGraph";
import { StageSeconds } from "./stageSeconds";
import { noteHeld } from "./storyNeeds";
import { joinSharing, leaveSharing, type UiDocWithWrap, UiPrefabRig } from "./uiPrefabRig";

/** Which clip to pose and where in it, read once per frame; `epoch` (the stage simulation) restarts the autoplay clock when it changes and `held` stops it; `place` is the root's place and scale the holder drew this frame. */
export type UiClock = (nowMs: number) => { clip: number | null; t: number; epoch?: unknown; held?: boolean; place?: KvPlace };

export interface UiPrefabAt {
    graph: SceneGraph;
    segment: SceneSegment;
    order: number;
    key: string;
}

/** The holder's place and scale in canvas px, y down: its 1280x720 rect's corner at the root's place (y up from the stage centre), scaled about the root's pivot. */
export function holderMatrix(place: KvPlace, pivot: readonly [number, number]): Affine {
    return compose(translate(place.pos[0], -place.pos[1]), about(pivot[0] * CANVAS_W, (1 - pivot[1]) * CANVAS_H, scale(place.scale[0], place.scale[1])));
}

/** Root space (y up, origin at the holder's centre) to the holder's canvas px. */
const toHolder = (x: number, y: number): [number, number] => [x + CANVAS_W / 2, CANVAS_H / 2 - y];

export class UiPrefabView {
    private rig: UiPrefabRig | null = null;
    private readonly holder = new PIXI.Container();
    private frameId = 0;
    private version = 0;
    private leave: (() => void) | null = null;
    private readonly abort = new AbortController();
    private readonly seconds = new StageSeconds();
    private readonly onVisibility = () => this.seconds.resume(performance.now());
    private readonly offContext: () => void;
    private heldGroups: number[] = [];
    private pivot: readonly [number, number] = [0.5, 0.5];
    doc: UiDoc | null = null;
    /** Mean milliseconds of a pose over the frames drawn so far. */
    readonly cost = { frames: 0, ms: 0 };

    constructor(
        private readonly at: UiPrefabAt,
        private clock: UiClock,
        private readonly still = false,
    ) {
        document.addEventListener("visibilitychange", this.onVisibility);
        this.offContext = at.graph.onContext({ lost: () => this.at.graph.cancelFrame(this.frameId), restored: () => this.resume() });
    }

    setClock(clock: UiClock): void {
        this.clock = clock;
        if (this.still) this.frame();
    }

    async load(url: string): Promise<boolean> {
        const res = await fetch(url, { signal: this.abort.signal }).catch(() => null);
        if (!res?.ok) return false;
        const doc = (await res.json().catch(() => null)) as UiDocWithWrap | null;
        if (!doc || this.abort.signal.aborted) return false;
        if (doc.held !== undefined) {
            noteHeld(doc.held);
            this.heldGroups = joinSharing(this, doc.meshGroups ?? []);
            return false;
        }
        const base = url.slice(0, url.lastIndexOf("/"));
        try {
            this.rig = await UiPrefabRig.load(doc, base, this.abort.signal);
        } catch {
            this.destroy();
            return false;
        }
        if (this.abort.signal.aborted) {
            this.rig.destroy();
            this.rig = null;
            return false;
        }
        this.doc = doc;
        const root = doc.nodes?.[0];
        if (root) this.pivot = [root.pivot[0], root.pivot[1]];
        this.holder.addChild(this.rig.container);
        this.leave = this.at.graph.add(this.at.segment, this.at.order, () => ({ nodes: [{ kind: "hosted", key: this.at.key, object: this.holder, version: this.version }] }));
        this.resume();
        return true;
    }

    /** A restored context re-uploads the rig's textures on its next draw; the pose carries on from the same clocks. */
    private resume(): void {
        if (!this.rig) return;
        if (this.still) this.frame();
        else this.loop();
    }

    private readonly loop = () => {
        this.frame();
        this.frameId = this.at.graph.requestFrame(this.loop);
    };

    /** Pose one frame now; `time` replaces the stage seconds for a still shot. */
    frame(now = performance.now(), time?: number): void {
        const rig = this.rig;
        if (!rig) return;
        const started = performance.now();
        const { clip, t, epoch, held, place } = this.clock(now);
        rig.resolution = this.at.graph.deviceScale;
        rig.pose(clip, t, { x: -CANVAS_W / 2, y: -CANVAS_H / 2, w: CANVAS_W, h: CANVAS_H }, toHolder, time ?? this.seconds.at(now, epoch, held), held ?? false, undefined, place);
        const m = place ? holderMatrix(place, this.pivot) : ([1, 0, 0, 1, 0, 0] as const);
        this.holder.transform.setFromMatrix(new PIXI.Matrix(m[0], m[1], m[2], m[3], m[4], m[5]));
        this.version += 1;
        this.at.graph.invalidate();
        this.cost.frames += 1;
        this.cost.ms += performance.now() - started;
    }

    destroy(): void {
        this.abort.abort();
        document.removeEventListener("visibilitychange", this.onVisibility);
        this.at.graph.cancelFrame(this.frameId);
        this.offContext();
        this.leave?.();
        this.leave = null;
        this.rig?.destroy();
        this.rig = null;
        leaveSharing(this, this.heldGroups);
        this.heldGroups = [];
        this.holder.destroy({ children: true });
    }
}
