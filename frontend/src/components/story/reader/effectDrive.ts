/** A clip that animates a `ParticleSystem` property: the sampled value written into the system's exported fields before its step. */

import type { ParticleWrite } from "./effectAnim";

type Point = { t: number; v: number; k?: { m: number; a?: number } };
type Field = number | (number | Point)[] | null | undefined;
type Holder = Record<string, unknown>;
type Driven = object & { storyPose?: (warm: boolean) => void };

interface Entry {
    w: ParticleWrite;
    value: number;
    rest: number;
    opening: boolean;
}

const bases = new WeakMap<object, Map<string, Field>>();
const live = new WeakMap<object, Map<string, Entry>>();

function holderOf(root: object, path: string): [Holder, string] | null {
    const keys = path.split("/").slice(1);
    let at: unknown = root;
    for (const k of keys.slice(0, -1)) {
        if (at === null || typeof at !== "object") return null;
        at = (at as Holder)[k];
    }
    return at !== null && typeof at === "object" ? [at as Holder, keys[keys.length - 1]] : null;
}

const scaled = (base: Field, r: number): Field => (typeof base === "number" ? base * r : Array.isArray(base) ? base.map((x) => (typeof x === "number" ? x * r : x.k ? { ...x, v: x.v * r, k: { ...x.k, m: x.k.m * r, a: (x.k.a ?? 0) * r } } : { ...x, v: x.v * r })) : base);

function put(system: object, w: ParticleWrite, value: number): void {
    const at = holderOf(system, w.path);
    if (!at) return;
    const [holder, key] = at;
    if (w.k !== undefined) {
        holder[key] = value * w.k;
        return;
    }
    let own = bases.get(system);
    if (!own) {
        own = new Map();
        bases.set(system, own);
    }
    if (!own.has(w.path)) own.set(w.path, structuredClone(holder[key]) as Field);
    holder[key] = scaled(own.get(w.path), value / (w.by ?? 1));
}

/** Unity pre-rolls a system as it wakes, before its Animator has written anything: one that wakes with its prefab (`opening`) pre-rolls on the serialized value, `rest`. */
export function driveSystem(system: object, w: ParticleWrite, value: number, rest: number, opening: boolean): void {
    let own = live.get(system);
    if (!own) {
        const entries = new Map<string, Entry>();
        own = entries;
        live.set(system, entries);
        (system as Driven).storyPose = (warm) => {
            for (const e of entries.values()) put(system, e.w, warm && e.opening ? e.rest : e.value);
        };
    }
    own.set(w.path, { w, value, rest, opening });
    put(system, w, value);
}
