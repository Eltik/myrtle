/** The engine's last tie-break between two transparent renderers is the place each holds in the scene's renderer list. These are the list's own rules (a clone's objects awake queue by queue, then by the instance id of the prefab object each was copied from); nothing draws by them until every renderer's entry order is known. */

export type AwakeKind = "GameObject" | "Transform" | "MeshFilter" | "ParticleSystem" | "Renderer" | "Animator" | "SortingGroup";

const AWAKE_QUEUE: Record<AwakeKind, number> = { GameObject: 1, Transform: 2, MeshFilter: 14, ParticleSystem: 16, Renderer: 17, Animator: 18, SortingGroup: 19 };

export function awakeOrder<T extends { kind: AwakeKind; id: number }>(objects: readonly T[]): T[] {
    return [...objects].sort((a, b) => AWAKE_QUEUE[a.kind] - AWAKE_QUEUE[b.kind] || a.id - b.id);
}

export function swapRemove<T>(list: T[], item: T): boolean {
    const at = list.indexOf(item);
    if (at < 0) return false;
    const last = list.pop() as T;
    if (at < list.length) list[at] = last;
    return true;
}

export class SceneRenderers<T> {
    readonly scene: T[] = [];
    readonly active: T[] = [];

    add(renderer: T, system = false): void {
        if (!this.scene.includes(renderer)) this.scene.push(renderer);
        if (system && !this.active.includes(renderer)) this.active.push(renderer);
    }

    remove(renderer: T): void {
        swapRemove(this.active, renderer);
        swapRemove(this.scene, renderer);
    }

    endUpdate(done: (renderer: T) => boolean): T[] {
        const left: T[] = [];
        for (const r of [...this.active].reverse()) {
            if (!done(r)) continue; // the particle update ends walking the active systems from the last one down
            swapRemove(this.active, r);
            if (swapRemove(this.scene, r)) left.push(r);
        }
        return left;
    }
}

export interface VisibleRenderer {
    jobType: boolean;
    ready: boolean;
    pending: boolean;
}

export const NODE_BLOCK = 128;

/** Visible renderers in scene order become draw nodes: those a job can write first, then the ones left to the main thread. Past one block a gap is filled from the end by a block count the device decides, so that order is not known (null). */
export function nodeQueue<T extends VisibleRenderer>(visible: readonly T[]): T[] | null {
    const inJob = (r: T) => r.jobType && r.ready && !r.pending;
    if (visible.length > NODE_BLOCK && !visible.every(inJob)) return null;
    return [...visible.filter(inJob), ...visible.filter((r) => !inJob(r) && !r.pending)];
}

export interface DrawRecord {
    layering: number;
    queue: number;
    depth: number;
    group: number;
    shaderId: number;
    material: number;
    index: number;
}

export function transparentBefore(a: DrawRecord, b: DrawRecord): number {
    return a.layering - b.layering || a.queue - b.queue || a.depth - b.depth || a.group - b.group || a.shaderId - b.shaderId || a.material - b.material || a.index - b.index;
}

const f = Math.fround;

export const LARGEST_STEP = f(0.0333333);

/** One particle system's clock through the engine's step loop, in single precision: a frame is cut into equal steps no longer than the largest, and time owed past five seconds goes in coarse ones. `stopped` is the byte the end of a frame's update reads: set on the first step whose play time reaches the duration of a system that does not loop. */
export class SystemClock {
    owed = 0;
    t = 0;
    loops = 0;
    stopped = false;
    readonly duration: number;
    delay: number;

    constructor(
        duration: number,
        readonly looping: boolean,
        delay = 0,
    ) {
        this.duration = f(duration);
        this.delay = f(delay);
    }

    frame(dt: number): void {
        const d = f(dt);
        this.owed = f(this.owed + d);
        const cap = f(d / f(Math.ceil(f(d / LARGEST_STEP))));
        const atZero = this.t === 0;
        let step = cap;
        while (!(this.owed < f(1e-6))) {
            const coarse = this.owed > 10 ? 1 : this.owed > 5 ? f(0.2) : 0;
            if (coarse) step = step > coarse ? step : Math.min(this.duration, coarse);
            else step = this.owed < cap ? this.owed : cap;
            if (this.delay < step) this.advance(f(step - this.delay));
            if (!this.looping && this.t >= this.duration) this.stopped = true;
            if (!this.stopped && atZero && this.delay > 0) this.delay = Math.max(f(this.delay - step), 0);
            this.owed = f(this.owed - step);
        }
    }

    private advance(by: number): void {
        this.t = f(this.t + by);
        if (!this.looping) this.t = Math.min(this.t, this.duration);
        else if (this.duration > 0) for (; this.t >= this.duration; this.loops++) this.t = f(this.t - this.duration); // a looping system of no length would never leave the engine's loop
    }
}
