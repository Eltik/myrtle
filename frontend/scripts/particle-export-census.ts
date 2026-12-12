// Census fixtures of the story particle export for `effectSubset.test.ts` and `storyNeedsCensus.test.ts`: `bun scripts/particle-export-census.ts <export dir holding spine/avg>`.
// particleExport.census.json holds every leaf key path of every `[particles].json` and the exporter's `textureIndexFields`; storyNeeds.census.json holds each need's systems and files and what else is held by name.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type DepthFrame, drawOrder, edgeHold, lawNeeds, OPAQUE_QUEUE_NEED, type OrderMesh, orderClasses, orderHolds, orderMembers, SORT_ENTRY_NEED } from "../src/components/story/reader/lawNeeds";

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

const OUT = join(import.meta.dirname, "../src/components/story/reader");
export const RUNTIME = join(import.meta.dirname, "../src/components/operators/detail/impl/components/dynillust/particles.ts");
const COLLAPSED = new Set(["anim", "effect"]);

function files(dir: string, suffix = "[particles].json", out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) files(p, suffix, out);
        else if (name.endsWith(suffix)) out.push(p);
    }
    return out;
}

function leaves(v: Json, path: string, out: Set<string>): void {
    if (Array.isArray(v)) {
        for (const x of v) leaves(x, `${path}[]`, out);
    } else if (v !== null && typeof v === "object") {
        for (const [k, x] of Object.entries(v)) leaves(x, path ? `${path}.${k}` : k, out);
    } else {
        const root = path.split(".")[0].split("[")[0];
        out.add(COLLAPSED.has(root) ? root : path);
    }
}

export function exportCensus(root: string): { files: number; paths: string[]; textureIndexFields: string[] } {
    const paths = new Set<string>();
    let declared: string[] | null = null;
    const all = files(join(root, "spine/avg"));
    if (!all.length) throw new Error(`no [particles].json under ${root}/spine/avg`);
    for (const f of all) {
        const d = JSON.parse(readFileSync(f, "utf8")) as { [k: string]: Json };
        leaves(d, "", paths);
        const fields = d.textureIndexFields as string[] | undefined;
        if (!fields) continue;
        if (declared && JSON.stringify(declared) !== JSON.stringify(fields)) throw new Error(`${f} declares other texture fields than the rest`);
        declared = fields;
    }
    if (!declared) throw new Error("no file declares textureIndexFields: export with the current unpacker");
    return { files: all.length, paths: [...paths].sort(), textureIndexFields: declared };
}

type Tally = Record<string, number>;
const count = (t: Tally, k: string): void => {
    t[k] = (t[k] ?? 0) + 1;
};

type Clocked = { effects: number; meshes: number; systems: number };

export function heldCensus(root: string): { meshes: Tally; renderers: Tally; uiPrefabs: Tally; uiNodes: Tally; animators: Tally; clocks: Record<string, Clocked> } {
    const held = { meshes: {} as Tally, renderers: {} as Tally, uiPrefabs: {} as Tally, uiNodes: {} as Tally, animators: {} as Tally, clocks: {} as Record<string, Clocked> };
    for (const f of files(join(root, "spine/avg"))) {
        const doc = JSON.parse(readFileSync(f, "utf8")) as { systems?: unknown[]; anim?: { meshes?: { held?: string }[]; held?: { need: string }[]; animators?: { held?: string }[]; clips?: { tracks: { held?: string }[] }[] } };
        const anim = doc.anim;
        for (const m of anim?.meshes ?? []) if (m.held !== undefined) count(held.meshes, m.held);
        for (const h of anim?.held ?? []) count(held.renderers, h.need);
        for (const a of anim?.animators ?? []) if (a.held !== undefined) count(held.animators, a.held);
        const name = (anim?.clips ?? []).flatMap((c) => c.tracks).find((t) => t.held !== undefined)?.held ?? (anim?.animators ?? []).find((a) => a.held !== undefined)?.held;
        if (name === undefined) continue;
        const c = (held.clocks[name] ??= { effects: 0, meshes: 0, systems: 0 });
        c.effects += 1;
        c.meshes += anim?.meshes?.length ?? 0;
        c.systems += doc.systems?.length ?? 0;
    }
    for (const f of files(join(root, "spine/avg"), "[ui].json")) {
        const doc = JSON.parse(readFileSync(f, "utf8")) as { held?: string; nodes?: { held?: string }[] };
        if (doc.held !== undefined) count(held.uiPrefabs, doc.held);
        for (const n of doc.nodes ?? []) if (n.held !== undefined) count(held.uiNodes, n.held);
    }
    return held;
}

export function needsCensus(root: string): Record<string, { systems: number; effects: number }> {
    const needs: Record<string, { systems: number; effects: number }> = {};
    for (const f of files(join(root, "spine/avg"))) {
        const systems = (JSON.parse(readFileSync(f, "utf8")) as { systems?: ({ storyNeeds?: string[] } & Parameters<typeof lawNeeds>[0])[] }).systems ?? [];
        const here = new Set<string>();
        for (const s of systems)
            for (const n of new Set([...(s.storyNeeds ?? []), ...lawNeeds(s)])) {
                needs[n] ??= { systems: 0, effects: 0 };
                needs[n].systems += 1;
                here.add(n);
            }
        for (const n of here) needs[n].effects += 1;
    }
    return Object.fromEntries(Object.keys(needs).sort().map((k) => [k, needs[k]]));
}

export function listedFeatures(source: string): Set<string> {
    const body = /export const STORY_FEATURES[^=]*=\s*\[([\s\S]*?)\];/.exec(source)?.[1] ?? ""; // read as text: the runtime does not load outside a browser
    return new Set([...body.matchAll(/"([^"]+)"/g)].map((m) => m[1]));
}

type OrderCount = { systems: number; meshes: number; effects: number };
type OrderCensus = {
    sortEntry: OrderCount;
    entryOrder: OrderCount;
    depthOrder: OrderCount;
    depthEntry: OrderCount;
    depthEntryWhy: Record<string, { systems: number; meshes: number }>;
    cycles: OrderCount & { groups: number; onlyAdd: number };
    displayEdge: OrderCount;
    sceneEdge: OrderCount;
    edgeOnCanvas: { scene: OrderCount; display: OrderCount; sceneSettled: number; displaySettled: number };
    opaqueQueue: OrderCount;
    noOrders: number;
    factors: { systems: number; nameDiffers: number; queues: Record<string, number> };
};

/** What the reader's order rules do among the effect prefabs. Held: `sortEntry` members whatever the cue. Edge members, drawn only while nothing the stage shows sits on or across their order (`edgeHold`): those of a display (rank 0 or 10 and up) or of a scene effect under layer 6 (rank 9 and up), and in `edgeOnCanvas` those on a canvas's own order (a scene effect's rank 9, a display's rank 0) with how many a depth settles on the side the stage draws them (behind the CG item, over the picture). Drawn: each blended member beside another of its order and queue, under the least settled of its pairs (`entryOrder` on one plane, `depthOrder` by depth, `depthEntry` in entry order because a depth is not settled, with what leaves it unsettled in `depthEntryWhy`), and in `cycles` the groups where an entry pair gives way to a settled depth, with their blended members (`onlyAdd`: those with none, where the order shows nothing). `noOrders` counts the files whose header lacks the prefab's order list. */
export function orderCensus(root: string, provided: ReadonlySet<string>): OrderCensus {
    const count = (): OrderCount => ({ systems: 0, meshes: 0, effects: 0 });
    const out: OrderCensus = { sortEntry: count(), entryOrder: count(), depthOrder: count(), depthEntry: count(), depthEntryWhy: {}, cycles: { ...count(), groups: 0, onlyAdd: 0 }, displayEdge: count(), sceneEdge: count(), edgeOnCanvas: { scene: count(), display: count(), sceneSettled: 0, displaySettled: 0 }, opaqueQueue: count(), noOrders: 0, factors: { systems: 0, nameDiffers: 0, queues: {} } };
    for (const f of files(join(root, "spine/avg/effects"))) {
        const doc = JSON.parse(readFileSync(f, "utf8")) as { systems?: (Parameters<typeof lawNeeds>[0] & { sort?: number; renderQueue?: number; blendOps?: number[] | null })[]; effect?: { orders?: number[] | null }; anim?: NonNullable<DepthFrame["anim"]> & { meshes?: OrderMesh[] } };
        const systems = doc.systems ?? [];
        const meshes = doc.anim?.meshes ?? [];
        const frame: DepthFrame = { anim: doc.anim?.nodes ? { ...doc.anim, nodes: doc.anim.nodes.map((n) => (n.parent == null ? { ...n, pos: [0, 0, 0] } : n)) } : doc.anim, turn: [0, 0, 0] }; // a scene effect's root as `_GenEffect` leaves it
        if (!doc.effect?.orders) out.noOrders += 1;
        const ranked = [...new Set([...(doc.effect?.orders ?? []), ...systems.map((s) => s.sort ?? 0), ...meshes.map((m) => m.sort)])].sort((a, b) => a - b);
        const add = (to: OrderCount, hit: readonly boolean[]) => {
            to.systems += hit.slice(0, systems.length).filter(Boolean).length;
            to.meshes += hit.slice(systems.length).filter(Boolean).length;
            to.effects += hit.some(Boolean) ? 1 : 0;
        };
        const members = orderMembers(systems, meshes, provided, frame);
        const held = orderHolds(systems, meshes, provided, frame);
        const tally = (to: OrderCount, need: string) => add(
            to,
            held.map((h) => h === need),
        );
        tally(out.sortEntry, SORT_ENTRY_NEED);
        tally(out.opaqueQueue, OPAQUE_QUEUE_NEED);
        const edged = (edge: (rank: number) => boolean) => members.map((m, i) => m.drawn && !held[i] && edge(ranked.indexOf(m.sort)));
        add(out.displayEdge, edged((rank) => rank === 0 || rank >= 10));
        add(out.sceneEdge, edged((rank) => rank >= 9));
        const onCanvas = { scene: edged((rank) => rank === 9), display: edged((rank) => rank === 0) };
        add(out.edgeOnCanvas.scene, onCanvas.scene);
        add(out.edgeOnCanvas.display, onCanvas.display);
        members.forEach((m, i) => {
            const key = { sort: 0, queue: m.queue, depth: m.depth }; // on the canvas's own order, the room otherwise open
            if (onCanvas.scene[i] && !edgeHold(key, { floor: -1, ceiling: 0, ceilingCanvas: true })) out.edgeOnCanvas.sceneSettled += 1;
            if (onCanvas.display[i] && !edgeHold(key, { floor: 0, ceiling: 1, ceilingCanvas: true })) out.edgeOnCanvas.displaySettled += 1;
        });
        const classes = orderClasses(members, held);
        for (const name of ["entryOrder", "depthOrder", "depthEntry"] as const)
            add(
                out[name],
                classes.map((c) => c === name),
            );
        const shown = members.flatMap((m, i) => (m.drawn && !held[i] ? [i] : []));
        members.forEach((m, i) => {
            if (classes[i] !== "depthEntry") return;
            const blind = shown.some((j) => members[j].sort === m.sort && members[j].queue === m.queue && members[j].depth === null);
            const why = m.depth === null ? (m.why ?? "unknown") : blind ? "besideNone" : "besideNear";
            const at = (out.depthEntryWhy[why] ??= { systems: 0, meshes: 0 });
            at[i < systems.length ? "systems" : "meshes"] += 1;
        });
        const rings = drawOrder(shown.map((i) => members[i])).cycles.map((g) => g.map((k) => shown[k]));
        for (const g of rings) out.cycles[g.every((i) => members[i].additive) ? "onlyAdd" : "groups"] += 1;
        add(
            out.cycles,
            members.map((m, i) => !m.additive && rings.some((g) => g.includes(i))),
        );
        for (const s of systems) {
            const queue = String(s.renderQueue ?? 3000);
            out.factors.queues[queue] = (out.factors.queues[queue] ?? 0) + 1;
            if (!s.blendOps) continue;
            out.factors.systems += 1;
            if (([1, 5].includes(s.blendOps[0]) && s.blendOps[1] === 1) !== (s.blend === "additive")) out.factors.nameDiffers += 1; // the family name against the material's own factors
        }
    }
    out.depthEntryWhy = Object.fromEntries(Object.entries(out.depthEntryWhy).sort(([a], [b]) => a.localeCompare(b)));
    return out;
}

if (import.meta.main) {
    const [root] = process.argv.slice(2);
    if (!root) {
        console.error("usage: bun scripts/particle-export-census.ts <export dir holding spine/avg>");
        process.exit(2);
    }
    const c = exportCensus(root);
    const needs = needsCensus(root);
    const order = orderCensus(root, listedFeatures(readFileSync(RUNTIME, "utf8")));
    writeFileSync(join(OUT, "particleExport.census.json"), `${JSON.stringify({ paths: c.paths, textureIndexFields: c.textureIndexFields }, null, 4)}\n`);
    writeFileSync(join(OUT, "storyNeeds.census.json"), `${JSON.stringify({ needs, held: heldCensus(root), order }, null, 4)}\n`);
    console.log(`${c.files} files, ${c.paths.length} paths, ${Object.keys(needs).length} needs`);
}
