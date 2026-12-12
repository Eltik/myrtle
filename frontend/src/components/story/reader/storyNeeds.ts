import type { IParticleSystemData } from "#/components/operators/detail/impl/components/dynillust/particles";
import * as runtime from "#/components/operators/detail/impl/components/dynillust/particles";
import { lawNeeds, type OrderMesh } from "./lawNeeds";

export { CULL_FACE_NEED, EDGE_CROSS_NEED, EDGE_TIE_NEED, edgeHold, lawNeeds, memberDepths, OPAQUE_QUEUE_NEED, orderHolds, orderMembers, PARTICLE_DRAWS_NEED, SORT_ENTRY_NEED, START_GRADIENTS_NEED, VELOCITY_PLAIN_NEED } from "./lawNeeds";

type NeedySystem = IParticleSystemData & { storyNeeds?: string[]; subId?: number; subLinks?: { childId: number; probability: number }[] | null };

export const storyNeedCounters: { silenced: number; byNeed: Record<string, number> } = { silenced: 0, byNeed: {} };

export const SUB_PARENT_NEED = "subEmitterParent";

const needsOf = (s: NeedySystem): string[] => [...(s.storyNeeds ?? []), ...lawNeeds(s)];

export function noteHeld(need: string): void {
    storyNeedCounters.byNeed[need] = (storyNeedCounters.byNeed[need] ?? 0) + 1;
}

export function markOrderHolds(systems: IParticleSystemData[], meshes: OrderMesh[], holds: readonly (string | null)[]): void {
    holds.forEach((need, i) => {
        if (!need) return;
        if (i < systems.length) {
            const s = systems[i] as NeedySystem;
            s.storyNeeds = [...(s.storyNeeds ?? []), need]; // `silenceUnprovided` silences it
            return;
        }
        meshes[i - systems.length].held = need;
        noteHeld(need);
    });
}

export function runtimeStoryFeatures(): ReadonlySet<string> {
    let listed: unknown;
    try {
        listed = Reflect.get(runtime, "STORY_FEATURES");
    } catch {
        listed = undefined;
    }
    return new Set(Array.isArray(listed) ? (listed as string[]) : []);
}

function silence(s: NeedySystem): void {
    s.emission = { rate: { mode: "const", v: 0 }, bursts: [] };
    s.rateCurve = null;
    s.rateOverDistance = null;
    s.subEmitters = null;
    if (s.subLinks) s.subLinks = [];
}

const emits = (s: NeedySystem): boolean => !!s.rateCurve?.length || !!s.rateOverDistance || !!s.emission?.bursts?.length || !(s.emission?.rate?.mode === "const" && s.emission.rate.v === 0);

/** A sub-emitter that no system of its own set leads would play by itself, which Unity never lets it: it emits nothing, under `subEmitterParent`, and so do the children it leads. Run on every set of systems that is loaded apart. */
export function silenceLoneKids(systems: IParticleSystemData[]): number {
    const list = systems as NeedySystem[];
    let n = 0;
    for (let grew = true; grew; ) {
        grew = false;
        for (const s of list) {
            if (s.subId === undefined || !emits(s) || list.some((p) => p.subLinks?.some((l) => l.childId === s.subId))) continue;
            silence(s);
            noteHeld(SUB_PARENT_NEED);
            n++;
            grew = true;
        }
    }
    return n;
}

/** Systems whose `storyNeeds` the runtime does not all provide emit nothing, in place, so every system index stays valid. */
export function silenceUnprovided(systems: IParticleSystemData[], provided: ReadonlySet<string> = runtimeStoryFeatures()): number {
    const off = new Set<number>();
    for (const [i, s] of (systems as NeedySystem[]).entries()) {
        const missing = needsOf(s).filter((n) => !provided.has(n));
        if (!missing.length) continue;
        off.add(i);
        for (const n of missing) noteHeld(n);
    }
    for (const i of off) for (const e of systems[i].subEmitters ?? []) if (systems[e.sys]) off.add(e.sys);
    for (const i of off) silence(systems[i] as NeedySystem);
    if (off.size) for (const s of systems) if (s.subEmitters) s.subEmitters = s.subEmitters.filter((e) => !off.has(e.sys));
    const lone = silenceLoneKids(systems);
    storyNeedCounters.silenced += off.size + lone;
    return off.size + lone;
}

export function needsUnprovided(systems: readonly IParticleSystemData[], provided: ReadonlySet<string> = runtimeStoryFeatures()): boolean {
    return (systems as readonly NeedySystem[]).some((s) => needsOf(s).some((n) => !provided.has(n)));
}
