import type { IParticleSystemData, MMColor, MMScalar } from "#/components/operators/detail/impl/components/dynillust/particles";
import { chainRows, type LocalTrs, scriptTurn } from "#/lib/story/transformLaw";

export const VELOCITY_PLAIN_NEED = "velocityPlain";
export const PARTICLE_DRAWS_NEED = "particleDraws";
export const START_GRADIENTS_NEED = "startTwoGradients";
export const CULL_FACE_NEED = "cullFace";
export const SORT_ENTRY_NEED = "sortEntry";
export const EDGE_TIE_NEED = "edgeTie";
export const EDGE_CROSS_NEED = "edgeCross";
export const OPAQUE_QUEUE_NEED = "opaqueQueue";

export interface OrderMember {
    sort: number;
    queue: number;
    additive: boolean;
    drawn: boolean;
    entry: number | null;
    plane: string | null;
    depth: number | null;
    fudge: number;
    own: number | null;
    why?: string;
}

export interface MemberDepth {
    plane: string | null; // members on one plane have one depth on every screen
    own: number | null; // that plane's z under the effect's root: the depth falls as it grows, on every screen
    depth: number | null; // the engine's sort depth at CANVAS_SCALE
    fudge: number;
    why?: string; // what keeps the files from giving a depth
}

export interface DrawKey {
    sort: number;
    queue: number;
    depth?: number | null;
    made?: number;
    entry?: number | null;
    at?: number;
}

const LAST = Number.MAX_SAFE_INTEGER;
const f = Math.fround;

export function boxCentre(m: readonly number[], c: readonly number[]): [number, number, number] {
    const at = (r: number) => f(m[r * 4 + 3] + f(f(m[r * 4] * c[0]) + f(f(m[r * 4 + 1] * c[1]) + f(m[r * 4 + 2] * c[2]))));
    return [at(0), at(1), at(2)]; // a renderer's world bounds centre: its local box's centre through its world matrix (rows 3x4), every input a single
}

/** An orthographic camera's sort depth: the view's z row on the bounds centre, less the renderer's fudge. */
export function sortDepth(view: readonly number[], c: readonly number[], fudge: number): number {
    return f(f(f(f(f(view[0] * c[0]) + f(view[1] * c[1])) + f(view[2] * c[2])) + view[3]) - fudge);
}

export const CANVAS_SCALE = f(0.01); // the effect canvas's scale on the reference screen, 2560x1440, as the single the engine multiplies by

type Depthed = { depth?: number | null };

/** Whether the engine sorts the two one strict way on the reference screen: both have a depth and the two differ. */
export function apart(a: Depthed, b: Depthed): boolean {
    return a.depth != null && b.depth != null && (a.depth < b.depth || a.depth > b.depth);
}

const layer = (a: DrawKey, b: DrawKey): number => a.sort - b.sort || a.queue - b.queue;
const byEntry = (a: DrawKey, b: DrawKey): number => (a.made ?? 0) - (b.made ?? 0) || (a.entry ?? LAST) - (b.entry ?? LAST) || (a.at ?? 0) - (b.at ?? 0);

const deeper = (a: DrawKey, b: DrawKey): number => (apart(a, b) && (a.depth as number) - (b.depth as number)) || 0; // the smaller depth is the farther renderer, drawn first

export function drawBefore(a: DrawKey, b: DrawKey): number {
    return layer(a, b) || deeper(a, b) || byEntry(a, b); // where no depth settles the pair: the effect made first, then the renderer that enters a fresh clone's scene array first, each under the next
}

/** Every key's place in the draw. On one order and queue each next place goes to the earliest member in entry order, of those not yet placed, that no unplaced member is behind by a settled depth: every pair a depth settles keeps its depth order, and the rest keep entry order wherever that leaves room. A group where an entry pair gives way is listed in `cycles`. */
export function drawOrder(keys: readonly DrawKey[]): { places: number[]; cycles: number[][] } {
    const sorted = [...keys.keys()].sort((a, b) => layer(keys[a], keys[b]) || byEntry(keys[a], keys[b]));
    const places: number[] = [];
    const cycles: number[][] = [];
    for (let from = 0, to = 0; from < sorted.length; from = to) {
        while (to < sorted.length && layer(keys[sorted[from]], keys[sorted[to]]) === 0) to += 1;
        const group = sorted.slice(from, to);
        const left = [...group];
        const order: number[] = [];
        while (left.length) {
            const next = left.findIndex((k) => !left.some((o) => deeper(keys[o], keys[k]) < 0));
            order.push(...left.splice(next, 1));
        }
        if (order.some((k, i) => order.slice(i + 1).some((o) => group.indexOf(o) < group.indexOf(k) && !(deeper(keys[k], keys[o]) < 0)))) cycles.push(group);
        order.forEach((k, i) => {
            places[k] = from + i;
        });
    }
    return { places, cycles };
}

export type PairClass = "entryOrder" | "depthOrder" | "depthEntry";

const alike = (m: OrderMember, n: OrderMember): boolean => m.own !== null && n.own !== null && m.fudge === n.fudge && m.entry !== null && n.entry !== null && m.entry !== n.entry && m.own > n.own === m.entry < n.entry; // the farther plane also enters first: by depth or, where a screen rounds the two into one, by entry, the draw is the same

/** How two drawn members of one order and queue are told apart: on one plane, by entry; by depth where the reference screen parts them or the entry order agrees with the depth; by entry else, the depth unsettled. */
export function pairClass(m: OrderMember, n: OrderMember): PairClass {
    if (m.plane !== null && n.plane === m.plane) return "entryOrder";
    return apart(m, n) || alike(m, n) ? "depthOrder" : "depthEntry";
}

const WEAKEST: readonly PairClass[] = ["depthEntry", "depthOrder", "entryOrder"];

export function orderClasses(members: readonly OrderMember[], held: readonly (string | null)[]): (PairClass | null)[] {
    const shown = members.map((m, i) => m.drawn && !held[i]);
    return members.map((m, i) => {
        const pairs = shown[i] && !m.additive ? members.filter((n, j) => j !== i && shown[j] && layer(m, n) === 0).map((n) => pairClass(m, n)) : [];
        return WEAKEST.find((c) => pairs.includes(c)) ?? null; // a blended member beside others that draw: the least settled of its pairs
    });
}

/** Of the drawn members that share an order and a queue only the blended ones are held: what is left only adds, and a sum has no order. `sortEntry` when the member and a partner draw in entry order and either has no entry rank. */
export function tieHolds(members: readonly OrderMember[]): (string | null)[] {
    return members.map((m, i) => {
        const others = m.drawn && !m.additive ? members.filter((n, j) => j !== i && n.drawn && layer(m, n) === 0) : [];
        return others.some((n) => !apart(m, n) && (m.entry === null || n.entry === null)) ? SORT_ENTRY_NEED : null;
    });
}

export interface OrderMesh {
    sort: number;
    queue?: number | null;
    blend: readonly number[];
    held?: string;
    entry?: number | null;
    node?: number;
    aabb?: readonly number[] | null; // the mesh's stored local box: centre, then extent
    trail?: unknown;
}

export interface DepthFrame {
    anim?: { nodes: readonly ({ parent: number | null } & Partial<LocalTrs>)[]; clips: readonly { tracks: readonly { node?: number | null; prop: string }[] }[] } | null;
    turn?: readonly number[] | null; // the cue's turn of the prefab's root, degrees about x, y, z
}

const ADDITIVE_SOURCE: readonly number[] = [1, 5]; // One, SrcAlpha: with destination One the draw only adds
const OPAQUE_LAST = 2500; // the engine puts a queue under 2501 in its opaque list, drawn before every blended renderer and sorted by other keys
const NODE_MOVES: readonly string[] = ["pos", "euler", "rot", "scale"];
const DEPTH_FIXED: readonly string[] = ["cam", "unit", "world", "z"];

const adds = (blend: readonly number[] | null | undefined): boolean | null => (blend ? ADDITIVE_SOURCE.includes(blend[0]) && blend[1] === 1 : null);
const rests = (v: MMScalar | null | undefined): boolean => !v || (v.mode === "const" && v.v === 0) || (v.mode === "range" && v.min === 0 && v.max === 0);

type OrderSystem = IParticleSystemData & {
    storyNeeds?: string[];
    sort?: number;
    renderQueue?: number;
    blendOps?: readonly number[] | null;
    entry?: number | null;
    node?: number;
    subEmitterOf?: unknown;
    shapeReach?: "point" | "plane";
    sortingFudge?: number;
    cue?: { pos3?: readonly number[] | null; axes3?: readonly (readonly number[])[] | null } | null;
};

const none = (why: string): MemberDepth => ({ plane: null, own: null, depth: null, fudge: 0, why });
const UNIT: LocalTrs = { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] };
const CANVAS_Z = 90; // the scene camera's z, -10, and the canvas's plane distance, 100
const VIEW_Z: readonly number[] = [0, 0, -1, -10]; // the z row of that camera's view
const CANVAS: LocalTrs = { pos: [0, 0, CANVAS_Z], rot: [0, 0, 0, 1], scale: [CANVAS_SCALE, CANVAS_SCALE, CANVAS_SCALE] }; // above an effect's root; the container and panel under it and the controller over it change nothing

/** The depth of a member under `chain` (its own transform first, the root last). `centre` is its local box's centre; null for a centre somewhere on its own xy plane, which has a depth only under a chain that keeps that plane facing the camera. */
export function chainDepth(chain: readonly LocalTrs[], centre: readonly number[] | null, fudge: number): MemberDepth {
    const own = chainRows(chain);
    const world = chainRows([...chain, CANVAS]);
    if (!centre && (world[8] !== 0 || world[9] !== 0)) return none("tipped");
    const at = boxCentre(world, centre ?? [0, 0, 0]);
    const level = at[2] === world[11]; // the centre adds nothing to z that the single-precision sum keeps: the depth is the transform's own
    return { plane: level ? `${own[11]}|${fudge}` : null, own: level ? own[11] : null, depth: sortDepth(VIEW_Z, at, fudge), fudge };
}

function chainOf(node: number | undefined, frame: DepthFrame): LocalTrs[] | null {
    const nodes = frame.anim?.nodes;
    const out: LocalTrs[] = [];
    for (let k: number | null | undefined = node; nodes && k != null; k = nodes[k]?.parent) {
        const { pos, rot, scale } = nodes[k] ?? {};
        if (!pos || !rot || !scale) return null;
        out.push({ pos, rot, scale });
    }
    if (out.length === 0) return null;
    if (frame.turn) out[out.length - 1] = { ...out[out.length - 1], rot: scriptTurn(frame.turn) }; // the client stores the cue's turn on the root
    return out;
}

const under = (node: number | undefined, moved: ReadonlySet<number> | null, frame: DepthFrame): boolean => {
    for (let k: number | null | undefined = node; moved && k != null; k = frame.anim?.nodes[k]?.parent) if (moved.has(k)) return true;
    return false;
};

const SYSTEM_WHY: readonly (readonly [string, (s: OrderSystem) => boolean])[] = [
    ["space", (s) => s.simulationSpace !== "local"],
    ["trail", (s) => !!s.trail],
    ["subEmitter", (s) => s.subEmitterOf != null],
    ["startSpeed", (s) => !rests(s.startSpeed)],
    ["gravity", (s) => !rests(s.gravity)],
    ["mover", (s) => !!(s.velocityOverLife || s.forceOverLife || s.noise || s.inheritVelocity) || Object.keys(s.depth ?? {}).some((k) => !DEPTH_FIXED.includes(k))],
    ["shape", (s) => !s.shapeReach],
];

/** A renderer's depth is the centre of its bounds. A Local system has one the files give when its particles never leave their emitter's xy plane: every particle on the origin (`point`), or on a flat shape (`plane`) under an untipped chain. */
function systemDepth(s: OrderSystem, moved: ReadonlySet<number> | null, frame: DepthFrame): MemberDepth {
    const at = s.cue?.pos3;
    const fudge = s.sortingFudge;
    const why = SYSTEM_WHY.find(([, is]) => is(s))?.[0];
    if (why) return none(why);
    if (!at || fudge == null) return none("unplaced");
    if ((moved && s.node === undefined) || under(s.node, moved, frame)) return none("movedNode");
    const centre = s.shapeReach === "point" ? [0, 0, 0] : null;
    const chain = chainOf(s.node, frame);
    if (chain) return chainDepth(chain, centre, fudge);
    const axes = s.cue?.axes3;
    if (frame.turn?.[0] || frame.turn?.[1]) return centre ? { plane: `tipped ${at.join(",")}|${fudge}`, own: null, depth: null, fudge, why: "tipped" } : none("tipped"); // no chain to turn: only two systems on one place are known to tie
    if (!centre && !(axes?.[0]?.[2] === 0 && axes[1]?.[2] === 0)) return none("tipped");
    return chainDepth([{ ...UNIT, pos: [0, 0, at[2]] }], centre, fudge);
}

function meshDepth(m: OrderMesh, moved: ReadonlySet<number> | null, frame: DepthFrame): MemberDepth {
    if (m.trail) return none("trail"); // a trail's box follows its points
    if (!m.aabb) return none("box");
    if (under(m.node, moved, frame)) return none("movedNode");
    const chain = chainOf(m.node, frame);
    return chain ? chainDepth(chain, m.aabb, 0) : none("chain"); // a mesh renderer's box is its mesh's stored one and it has no fudge
}

export function memberDepths(systems: readonly IParticleSystemData[], meshes: readonly OrderMesh[], frame: DepthFrame = {}): MemberDepth[] {
    const tracks = (frame.anim?.clips ?? []).flatMap((c) => c.tracks).filter((t) => t.node != null && NODE_MOVES.includes(t.prop));
    const moved = tracks.length ? new Set(tracks.map((t) => t.node as number)) : null; // a node a clip moves, turns or scales takes the depth of everything under it
    return [...(systems as readonly OrderSystem[]).map((s) => systemDepth(s, moved, frame)), ...meshes.map((m) => meshDepth(m, moved, frame))];
}

export function orderMembers(systems: readonly IParticleSystemData[], meshes: readonly OrderMesh[], provided: ReadonlySet<string>, frame: DepthFrame = {}): OrderMember[] {
    const depths = memberDepths(systems, meshes, frame);
    return [
        ...(systems as readonly OrderSystem[]).map((s, i) => ({
            sort: s.sort ?? 0,
            queue: s.renderQueue ?? 3000,
            additive: adds(s.blendOps) ?? s.blend === "additive", // the material's own factors where the export has them
            drawn: (s.renderMode !== "none" || !!s.trail) && [...(s.storyNeeds ?? []), ...lawNeeds(s)].every((n) => provided.has(n)),
            entry: s.entry ?? null,
            ...depths[i],
        })),
        ...meshes.map((m, i) => ({ sort: m.sort, queue: m.queue ?? 3000, additive: adds(m.blend) === true, drawn: m.held === undefined, entry: m.entry ?? null, ...depths[systems.length + i] })),
    ];
}

export function orderHolds(systems: readonly IParticleSystemData[], meshes: readonly OrderMesh[], provided: ReadonlySet<string>, frame: DepthFrame = {}): (string | null)[] {
    const members = orderMembers(systems, meshes, provided, frame);
    const tied = tieHolds(members); // systems first, then meshes; a member another need holds draws nothing and ties with nothing
    return members.map((m, i) => (m.drawn && m.queue <= OPAQUE_LAST ? OPAQUE_QUEUE_NEED : tied[i]));
}

const PLANE_DEPTH = VIEW_Z[2] * CANVAS_Z + VIEW_Z[3]; // a flat canvas of the story camera: its batch's box centre sits on the plane, fudge 0
const PLANE: Depthed = { depth: PLANE_DEPTH };
const CANVAS_QUEUE = 3000; // the client sorts a canvas batch as a renderer: its sorting canvas's order, its material's queue, its box centre's depth

export function edgeHold(m: DrawKey, room: { floor: number; ceiling: number; ceilingCanvas: boolean }): string | null {
    const side = m.queue === CANVAS_QUEUE && apart(m, PLANE) ? Math.sign((m.depth as number) - PLANE_DEPTH) : 0; // -1: drawn before a canvas on its order, 1: after
    if (m.sort > room.ceiling || m.sort < room.floor) return EDGE_CROSS_NEED;
    if (m.sort === room.ceiling && !(room.ceilingCanvas && side < 0)) return room.ceilingCanvas && side === 0 ? EDGE_TIE_NEED : EDGE_CROSS_NEED;
    if (m.sort === room.floor && side <= 0) return side === 0 ? EDGE_TIE_NEED : EDGE_CROSS_NEED;
    return null;
}

const ranged = (s: unknown): boolean => ["range", "rangeCurve"].includes((s as { mode?: string } | null | undefined)?.mode ?? "");
const mixed = (c: MMColor | null | undefined, keys?: { lo?: unknown; pick?: boolean } | null): boolean => (c?.mode === "gradient" && !!(c.stopsMin || c.keysMin)) || c?.mode === "twoColors" || !!keys?.lo || !!keys?.pick;

/** Holds only the system's own fields show: a Velocity billboard that would take the plain builder, engine draws the runtime's one draw would tie or part, and a start colour between two gradients. */
export function lawNeeds(s: IParticleSystemData): string[] {
    const out: string[] = [];
    if (s.alignVelocity && s.renderMode === "billboard" && !(s.startRotation3 || s.rotOverLife3 || s.turn3D)) out.push(VELOCITY_PLAIN_NEED);
    const t = s.trail;
    const spin = ranged(s.rotOverLifeDegPerSec) || ranged(s.rotOverLife3?.x) || ranged(s.rotOverLife3?.y);
    const trailLife = mixed(t?.colorOverLifetime, t?.joints?.life);
    const tied = [spin, ranged(t?.widthOverTrail), trailLife, mixed(t?.colorOverTrail, t?.joints?.band)].filter(Boolean).length;
    if (tied > 1 || (t && mixed(s.colorOverLife))) out.push(PARTICLE_DRAWS_NEED); // any trail under a two-gradient particle colour
    if (s.startColor?.mode === "gradient" && (s.startColor.stopsMin || s.startColor.keysMin)) out.push(START_GRADIENTS_NEED);
    const quad = s as IParticleSystemData & { alignLocal?: boolean; cue?: { localQuad?: boolean } | null };
    const faces = s.renderMode === "billboard" && !(s.alignFrame || quad.alignLocal || s.alignVelocity || s.foldFrame || quad.cue?.localQuad || s.startRotation3 || s.rotOverLife3 || s.turn3D);
    if (s.cull === 1 || (s.cull === 2 && !faces)) out.push(CULL_FACE_NEED); // a culled face, except Cull Back on a billboard that always faces the camera
    return out;
}
