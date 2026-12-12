/**
 * The AVG effect camera is orthographic size 3.6 over 720 canvas px, so one exported px is one canvas px.
 * A stage draws into the reader's scene target as one of its segments, or, with no scene, into a canvas of its own;
 * either lives only while an effect is drawn.
 */
import * as PIXI from "pixi.js";
import { GRAB_VERT, grabFragment } from "#/components/operators/detail/impl/components/dynillust/grabPass";
import { ensureAdditiveSpriteBoost, type FindBone, type ILoadedParticles, type IParticleSystemData, type IParticlesData, loadParticles, type RestBone, STORY_SHADERS, STORY_VAD_CELL, storyHdrSources } from "#/components/operators/detail/impl/components/dynillust/particles";
import {
    aimCone,
    type BgCut,
    type BgEffect,
    type BgStatus,
    blurParams,
    type CueCone,
    type CueSystem,
    clientOrder,
    type EdgeScene,
    type EffectPost,
    edgeRoom,
    effectOffset,
    effectOrders,
    effectTextureBase,
    type FadeInPlan,
    type FadeOutPlan,
    fadedInMaxParticles,
    fadedMaxParticles,
    fadeInPlan,
    fadeOutPlan,
    landingsOf,
    layerStatus,
    orderBand,
    orderEdge,
    orderRanks,
    postBlurs,
    postWeightAt,
    rootSystems,
    scalarMax,
    shotEndSec,
    turnRows,
    turnSystems,
    unityEuler,
} from "#/lib/story/bgeffect";
import { CANVAS_H, CANVAS_W } from "#/lib/story/canvas";
import { easeCurve } from "#/lib/story/ease";
import { countReaderUnhandled } from "#/lib/story/spellSticker";
import { type EngineWords, engineWords, type LocalTrs, scriptTurn } from "#/lib/story/transformLaw";
import { type AnimData, animEndSec, cueRoot, holdClipTracks, type NodeReshape, nodePlace, type Pose, systemTint } from "./effectAnim";
import { driveSystem } from "./effectDrive";
import { type MeshProgramName, MeshRig, meshProgram } from "./effectMesh";
import { type DrawKey, drawOrder, EDGE_CROSS_NEED, edgeHold, type MemberDepth, memberDepths } from "./lawNeeds";
import type { SceneGraph, SceneSegment } from "./sceneGraph";
import { markOrderHolds, needsUnprovided, noteHeld, orderHolds, runtimeStoryFeatures, silenceLoneKids, silenceUnprovided } from "./storyNeeds";
import { UI_ADVANCE_BLEND_FRAG, UI_ALPHA_BLEND_FRAG, UI_DEFAULT_FRAG, UI_DISTURB_CUSTOM_FRAG, UI_DISTURB_CUSTOM_VERT, UI_DISTURB_DISSOLVE_FRAG, UI_FX_COMMON_FRAG, UI_PROGRAM_VERT, UI_SKELETON_FRAG, UI_VERT } from "./uiShaders";

export { ensureAdditiveSpriteBoost };

/** `CameraFollow`'s orthographic size on the AVG effect camera. */
const AVG_ORTHO = 3.6;
/** Caps a live-out fade whatever a lifetime curve says. */
const LIVE_OUT_CAP_SEC = 10;
const GT_EPSILON = Math.fround(1e-5);
/** Reduced motion draws one frame this far into the simulation. */
const SETTLE_SEC = 2;
/** The client draws 60 frames a second and Unity simulates a frame in one step while it lasts no longer than the player's Maximum Particle Timestep (1/30 s), so every system steps by one such frame whatever the display's rate. */
export const SIM_STEP = 1 / 60;
const SETTLE_STEP = SIM_STEP;
const MAIN_ST = "_MainTex_ST";

interface EffectHeader {
    cameraOrthoSize?: number | null;
    effectDuration?: number | null;
    fadeType?: number | null;
    orders?: number[] | null; // of every renderer of the prefab
    post?: EffectPost | null;
    /** Already carried by the systems' positions. */
    roots?: { posPx?: [number, number] }[] | null;
}

type ShotSystem = Parameters<typeof shotEndSec>[0][number];

interface Leaving {
    plan: FadeOutPlan;
    t: number;
    limit: number;
    originals: number[];
    seen: boolean;
}

interface Instance {
    effect: BgEffect;
    root: PIXI.Container;
    loaded: ILoadedParticles | null;
    header: EffectHeader;
    abort: AbortController;
    age: number;
    leaving: Leaving | null;
    end: number;
    post: EffectPost | null;
    rig: MeshRig | null;
    tinted: Set<string> | null;
    follow: NodeFollow | null;
    spins: NodeSpins | null;
    ready: boolean;
    /** Drawn until a clear with no layer. */
    stranded: boolean;
    showing: Showing | null;
    showSped: boolean;
    /** A replay met it already issued: any slide has run out. */
    moveDone: boolean;
    systems: IParticleSystemData[];
    mainIdx: number[];
    sets: GateSet[];
    seats: Seat[];
    orderOf: (sort: number) => number;
    edgeOf: (sort: number) => boolean;
    depths: MemberDepth[]; // by export index, the systems first
    pose: [x: number, y: number, scale: number];
    sim: number;
    owed: number;
    aims: WorldAim[];
    frames: FrameTurn[];
    views: ViewQuad[];
    scrolls: Map<string, ScrollAt>;
    meshShares: MeshShare[];
}

type ScrollAt = { z: number; w: number };

/** The client keeps one managed copy of a material per scene load, so a showing starts where the earlier showings of the story left its offset: by material, each showing's offset in issue order. Cleared when the last stage goes, as a story is left. */
const sharedScrolls = new Map<string, { seq: number; at: ScrollAt }[]>();
let stagesLive = 0;

/** Where a showing of a shared material starts: where the last earlier showing left it, or the material's own offset for a replay (jump, resume, back step), which is never advanced by showings it skipped. */
export function scrollStart(key: string, seq: number, replay: boolean, own: readonly number[]): ScrollAt {
    const f = Math.fround;
    const list = replay ? [] : (sharedScrolls.get(key) ?? []).filter((e) => e.seq < seq);
    const last = list[list.length - 1]?.at;
    const at = last ? { z: last.z, w: last.w } : { z: f(own[2] ?? 0), w: f(own[3] ?? 0) };
    list.push({ seq, at });
    sharedScrolls.set(key, list);
    return at;
}

/** A material property a scroll moves, by material: `_DisturTex` (`distST` of the `anchor` and `origin` programs) is the one the systems' scrolls move, so it takes their key. */
export function meshScrollKey(material: string, program: string | undefined, st: string): string {
    return st === "distST" && (program === "anchor" || program === "origin") ? material : `${material}#${st}`;
}

type MeshShare = { at: ScrollAt; state: ScrollAt };
type ShareItem = { src: { materialKey?: unknown; program?: string; mat: Record<string, unknown> }; scrolls?: { s: { key: string; keep: boolean; shared?: boolean }; at: ScrollAt }[] };

/** The client's mesh scrollers on the scene's managed copy of a material read its offset when they wake and write it every update: each shared kept scroll starts where `scrollStart` puts the property, and the stage writes its state back to it after each step. */
export function shareMeshScrolls(items: readonly ShareItem[], scrolls: Map<string, ScrollAt>, seq: number, replay: boolean): MeshShare[] {
    const out: MeshShare[] = [];
    for (const it of items) {
        const material = it.src.materialKey;
        for (const sc of it.scrolls ?? []) {
            if (!sc.s.shared || !sc.s.keep || typeof material !== "string") continue;
            const key = meshScrollKey(material, it.src.program, sc.s.key);
            const own = it.src.mat[sc.s.key];
            const at = scrolls.get(key) ?? scrollStart(key, seq, replay, Array.isArray(own) ? (own as number[]) : []);
            scrolls.set(key, at);
            [sc.at.z, sc.at.w] = [at.z, at.w];
            out.push({ at, state: sc.at });
        }
    }
    return out;
}

export function carryMeshScrolls(shares: readonly MeshShare[]): void {
    for (const m of shares) [m.at.z, m.at.w] = [m.state.z, m.state.w];
}

export function sharedScrollCount(): number {
    return sharedScrolls.size;
}

export interface SeatKey extends DrawKey {
    at: number;
}

interface Seat {
    box: PIXI.Container; // on the scene with one drawn member in it, so the members of every effect sort together
    key: SeatKey;
    of: ILoadedParticles | null;
    edge: boolean; // its order meets a canvas its band is drawn across (`orderEdge`)
    held: string | null;
}

interface GateSet {
    idx: number[];
    nodes: number[];
    blob: string;
    live: ILoadedParticles | null;
    /** Built and never stepped, for the next switch on. */
    parked: ILoadedParticles | null;
    on: boolean;
    since: number;
    loading: boolean;
}

interface WorldAim {
    sys: { rot?: number; emitDir?: [number, number] | null; spawn3?: { lin: number[] } | null; foldFrame?: number[] | null };
    node: number;
    rot0: number;
    dir0: [number, number] | null;
    lin0: number[] | null;
    fold0: number[] | null;
}

interface Showing {
    plan: FadeInPlan;
    t: number;
    maxParticles: number[];
    emission: { looping: boolean; duration: number }[];
}

type Mat3 = Parameters<typeof aimCone>[2];

interface NodeSpins {
    turn: Mat3;
    cones: { sys: CueSystem; cone: CueCone; node: number; world: boolean }[];
}

const spinZ = (a: number): Mat3 => [
    [Math.cos(a), -Math.sin(a), 0],
    [Math.sin(a), Math.cos(a), 0],
    [0, 0, 1],
];

const mat3Mul = (a: Mat3, b: Mat3): Mat3 => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0][c] + r[1] * b[1][c] + r[2] * b[2][c])) as Mat3;

/** The container is the outer transform, so the node's turn is `Rz(flat) . Q` and the cone takes `Q`. */
export function coneTurn(r: Mat3, flat: number, turn: Mat3): Mat3 {
    return mat3Mul(mat3Mul(spinZ(-flat), r), turn);
}

/** `~w` marks a World system, whose container does not turn. */
const FOLLOW_KEY = /^#(\d+)(~w)?$/;
/** A turn about z alone keeps the load-time projection; one about x or y tips the cone as Unity draws it. */
export function nodeSpins(systems: readonly CueSystem[], anim: AnimData, turn: [number, number, number] | null): NodeSpins | null {
    const spun = new Set<number>();
    for (const c of anim.clips) for (const t of c.tracks) if ((t.prop === "rot" || t.prop === "euler") && t.node != null) spun.add(t.node);
    const under = (n: number | null): boolean => {
        for (let k = n; k != null; k = anim.nodes[k]?.parent ?? null) if (spun.has(k)) return true;
        return false;
    };
    const cones: NodeSpins["cones"] = [];
    for (const sys of systems) {
        const key = FOLLOW_KEY.exec((sys as { followBone?: string | null }).followBone ?? "");
        const cone = sys.cue?.cone;
        if (!key || !cone?.frame3 || !cone.disc3) continue;
        const node = Number(key[1]);
        if (under(node)) cones.push({ sys, cone, node, world: !!key[2] });
    }
    return cones.length ? { turn: unityEuler(turn ?? [0, 0, 0]), cones } : null;
}

interface NodeFollow {
    find: FindBone;
    rest: RestBone;
}

/** All systems or none, as the exporter writes them, so no system falls to the runtime's nearest-bone rule. */
export function nodeFollow(systems: readonly { pos: [number, number]; followBone?: string | null; scalingMode?: number }[], rig: { travel(node: number): [number, number] | null; reshape(node: number, mode: number): NodeReshape | null }): NodeFollow | null {
    const at = new Map<string, { pos: [number, number]; mode: number; node: number; world: boolean }>();
    for (const s of systems) {
        const key = s.followBone ?? "";
        const m = FOLLOW_KEY.exec(key);
        if (!m) return null;
        if (!at.has(key)) at.set(key, { pos: s.pos, mode: s.scalingMode ?? 0, node: Number(m[1]), world: !!m[2] });
    }
    if (at.size === 0) return null;
    const rest: RestBone = new Map([...at.keys()].map((k) => [k, new PIXI.Matrix()]));
    const find: FindBone = (key) => {
        const s = at.get(key);
        if (!s) return null;
        const node = s.node;
        const d = rig.travel(node);
        const shape = rig.reshape(node, s.mode);
        // A World system's container takes the node's scale without its turn; the turn reaches new particles through the data.
        const l = shape && s.world ? unturned(shape) : shape?.linear;
        if (!d || !l) return null;
        // The y-down container frame flips both off-diagonal terms of the y-up map.
        return new PIXI.Matrix(l[0][0], -l[1][0], -l[0][1], l[1][1], s.pos[0] + d[0], -(s.pos[1] + d[1]));
    };
    return { find, rest };
}

/** `rot(-turn) . linear`: a reshape with its in-plane turn taken off. */
function unturned(r: NodeReshape): NodeReshape["linear"] {
    const [c, s] = [Math.cos(r.turn), Math.sin(r.turn)];
    const l = r.linear;
    return [
        [c * l[0][0] + s * l[1][0], c * l[0][1] + s * l[1][1]],
        [-s * l[0][0] + c * l[1][0], -s * l[0][1] + c * l[1][1]],
    ];
}

type SysJson = IParticleSystemData & { node?: number; scalingMode?: number; entry?: number | null; renderQueue?: number; restActive?: boolean; followBoneRot?: boolean; playOnAwake?: boolean; anim?: unknown; spawn3?: { lin: number[] } | null };

export function placeEmitters(systems: readonly IParticleSystemData[], rig: Pick<MeshRig, "data" | "player">, turn: [number, number, number] | null, root: readonly number[] = [0, 0]): void {
    let pose: ReturnType<MeshRig["player"]["pose"]> | null = null;
    for (const s of systems) {
        if (s.depth?.law?.wide?.world) s.storyLawRoot = root;
        const node = (s as SysJson).node;
        if (node == null) continue;
        const posed = wordsPosed(s, rig.data, turn, node);
        const parent = kidWordsPosed(s, systems);
        if (!s.emitterUnit && !posed && !parent) continue;
        pose ??= rig.player.pose();
        if (s.emitterUnit) {
            const at = nodePlace(rig.data, pose, turn, node);
            s.storyAt = at && [at[0] + root[0], at[1] + root[1], at[2]];
        }
        if (posed) s.storyWords = nodeWords(rig.data, pose, turn, node, (s as SysJson).scalingMode ?? 0, root);
        if (parent) s.storyKidWords = nodeWords(rig.data, pose, turn, node, (s as SysJson).scalingMode ?? 0, root);
    }
}

/** A Local Birth parent on a kid law block whose children ride the law in World space: the Birth record turns its particles' velocity and place by the chain's words, posed each frame. */
export function kidWordsPosed(s: IParticleSystemData, systems: readonly IParticleSystemData[]): boolean {
    if (!s.storyExact || s.simulationSpace === "world" || s.depth?.law?.wide?.start == null || !s.subLinks?.length) return false;
    return s.subLinks.some((l) => systems.some((k) => k.subId === l.childId && !!k.depth?.law?.wide?.world));
}

/** Whether a wide-law system takes the transform routine's words from the stage's pose: one that inherits its emitter's velocity reads the world place each frame, and one whose prefab root the cue turns away from its own rotation has columns the export did not write. */
export function wordsPosed(s: IParticleSystemData, data: AnimData, turn: [number, number, number] | null, node: number): boolean {
    const wide = s.depth?.law?.wide;
    if (!wide) return false;
    if (wide.world && wide.inherit) return true;
    if (!turn) return false;
    let top = node;
    for (let n: number | null | undefined = node; n != null; n = data.nodes[n]?.parent) top = n;
    const rest = data.nodes[top]?.rot ?? [0, 0, 0, 1];
    return scriptTurn(turn).some((v, i) => !Object.is(v, Math.fround(rest[i])));
}

export function nodeWords(data: AnimData, pose: Pose, turn: [number, number, number] | null, node: number, scaling: number, root: readonly number[]): EngineWords | null {
    if (scaling !== 0 && scaling !== 1) return null;
    const chain: LocalTrs[] = [];
    for (let n: number | null | undefined = node; n != null; n = data.nodes[n]?.parent) {
        const t = pose.nodes[n];
        if (!t) return null;
        chain.push(t);
    }
    if (!chain.length) return null;
    const top = chain[chain.length - 1];
    chain[chain.length - 1] = { ...top, pos: [top.pos[0] + root[0], top.pos[1] + root[1], top.pos[2]] };
    return engineWords(chain, turn ? scriptTurn(turn) : null, scaling);
}

/** A World system keeps its particles where they were born while a cue slides the effect root: the root's place in the frame of the box holding its containers. */
export function rootWorld(systems: readonly IParticleSystemData[], pose: readonly number[]): void {
    for (const s of systems) if (s.simulationSpace === "world" || (s.trail as { worldSpace?: boolean } | null | undefined)?.worldSpace) s.storyRoot = [pose[0] / pose[2], pose[1] / pose[2]];
}

/** Their `~w` key keeps the turn off their container; {@link worldAims} turns their emission instead. */
export function markWorldFollows(systems: SysJson[]): void {
    for (const s of systems) if (s.simulationSpace === "world" && s.followBoneRot && /^#\d+$/.test(s.followBone ?? "")) s.followBone = `${s.followBone}~w`;
}

export function worldAims(systems: readonly SysJson[]): WorldAim[] {
    const out: WorldAim[] = [];
    for (const sys of systems) {
        const m = FOLLOW_KEY.exec(sys.followBone ?? "");
        if (!m?.[2] || sys.shape?.cone3d) continue;
        const fold = (sys as { cue?: { localQuad?: boolean } | null }).cue?.localQuad && sys.foldFrame ? [...sys.foldFrame] : null;
        out.push({ sys, node: Number(m[1]), rot0: sys.rot ?? 0, dir0: sys.emitDir ? [sys.emitDir[0], sys.emitDir[1]] : null, lin0: sys.spawn3 ? [...sys.spawn3.lin] : null, fold0: fold });
    }
    return out;
}

interface FrameTurn {
    sys: SysJson;
    node: number;
    whole: boolean;
    lin0: number[] | null;
    frame0: number[] | null;
    scale0: number[] | null;
}

export function frameTurns(systems: readonly SysJson[]): FrameTurn[] {
    const out: FrameTurn[] = [];
    for (const sys of systems) {
        const m = FOLLOW_KEY.exec(sys.followBone ?? "");
        if (!m || !(sys as { storyNeeds?: string[] }).storyNeeds?.includes("frameTurned")) continue;
        const local = (sys as { scalingMode?: number }).scalingMode === 1;
        out.push({ sys, node: Number(m[1]), whole: !!m[2], lin0: sys.spawn3 ? [...sys.spawn3.lin] : null, frame0: sys.alignFrame && (sys as { alignLocal?: boolean }).alignLocal ? [...sys.alignFrame] : null, scale0: local && sys.alignScale ? [...sys.alignScale] : null });
    }
    return out;
}

/** A node's animated turn reaches the emission frame and a Local alignment frame every step; the container already carries its in-plane part. */
export function turnFrames(turns: readonly FrameTurn[], spinOf: (node: number) => Mat3 | null, flatOf: (node: number) => number | undefined, ownOf?: (node: number) => [readonly number[], readonly number[]] | null): void {
    for (const t of turns) {
        const own = t.scale0 ? ownOf?.(t.node) : null;
        if (own && t.scale0) t.sys.alignScale = frameScaleNow(t.scale0, own[0], own[1]);
        const r = spinOf(t.node);
        const flat = flatOf(t.node);
        if (!r || flat === undefined) continue;
        const q = t.whole ? r : mat3Mul(spinZ(-flat), r);
        if (t.lin0 && t.sys.spawn3) t.sys.spawn3.lin = turnRows(q, t.lin0);
        if (t.frame0) t.sys.alignFrame = turnRows(q, t.frame0);
    }
}

/** Unity sizes a quad by its node's own scale now, width by x and height by z, where the container carries the x and y ratios: the height row takes z over y, the depth row y. */
export function frameScaleNow(scale: readonly number[], now: readonly number[], rest: readonly number[]): number[] {
    const ratio = (j: number) => (Math.abs(rest[j] ?? 0) > 1e-9 ? (now[j] ?? 0) / rest[j] : 1);
    const y = ratio(1);
    return Math.abs(y) > 1e-9 ? [scale[0], scale[1] * y, (scale[2] * ratio(2)) / y] : [...scale];
}

export function aimWorld(aims: readonly WorldAim[], turnOf: (node: number) => number | undefined): void {
    for (const a of aims) {
        const t = turnOf(a.node) ?? 0;
        a.sys.rot = a.rot0 + (t * 180) / Math.PI;
        if (a.dir0) a.sys.emitDir = [a.dir0[0] * Math.cos(t) - a.dir0[1] * Math.sin(t), a.dir0[0] * Math.sin(t) + a.dir0[1] * Math.cos(t)];
        if (a.lin0 && a.sys.spawn3) a.sys.spawn3.lin = turnRows(spinZ(t), a.lin0);
        if (a.fold0) a.sys.foldFrame = turnRows(spinZ(t), a.fold0);
    }
}

interface ViewQuad {
    sys: SysJson;
    node: number;
}

/** Camera-facing quads of a Local system that rides a node: Unity draws them in the camera's frame, so the node's turn never reaches them, sized by the node's own scale (Local scaling). */
export function viewQuads(systems: readonly SysJson[]): ViewQuad[] {
    const out: ViewQuad[] = [];
    for (const sys of systems) {
        const m = FOLLOW_KEY.exec(sys.followBone ?? "");
        const q = sys as SysJson & { alignLocal?: boolean; scalingMode?: number; cue?: { localQuad?: boolean } | null };
        const turned = q.alignFrame || q.foldFrame || q.alignLocal || q.alignVelocity || q.cue?.localQuad || q.startRotation3 || q.rotOverLife3 || q.turn3D || q.uiNode !== undefined;
        if (!m || m[2] || q.simulationSpace === "world" || q.renderMode !== "billboard" || !q.stepAge || q.scalingMode !== 1 || turned) continue;
        out.push({ sys, node: Number(m[1]) });
    }
    return out;
}

export function viewScaleNow(now: readonly number[], rest: readonly number[]): [number, number] {
    const ratio = (j: number) => (Math.abs(rest[j] ?? 0) > 1e-9 ? (now[j] ?? 0) / rest[j] : 1);
    return [ratio(0), ratio(2)];
}

/** Only a track whose every key and stored segment holds exactly the rest value (1 or 0) switches nothing: a fade mixes it into that value again. Any other track may, so its node is gated. */
export function toggledNodes(anim: AnimData): Set<number> {
    const out = new Set<number>();
    for (const c of anim.clips)
        for (const t of c.tracks) {
            if (t.prop !== "active" || t.node == null) continue;
            const rest = anim.nodes[t.node]?.active ? 1 : 0;
            const keys = t.keys[0] ?? [];
            const segs = t.segs?.[0] ?? [];
            if (keys.some(([, v]) => v !== rest) || segs.some(([, c0, c1, c2, v]) => c0 !== 0 || c1 !== 0 || c2 !== 0 || v !== rest)) out.add(t.node);
        }
    return out;
}

interface GateSplit {
    main: number[];
    sets: { idx: number[]; nodes: number[] }[];
}

/** Unity stops and clears a system when its chain goes inactive and replays it when active again; the client activates the root itself. */
export function gateSplit(systems: readonly SysJson[], anim: AnimData | null): GateSplit | null {
    const toggled = anim ? toggledNodes(anim) : new Set<number>();
    const tracked = !!anim?.clips.some((c) => c.tracks.some((t) => t.prop === "active"));
    const main: number[] = [];
    const by = new Map<string, { idx: number[]; nodes: number[] }>();
    let gated = false;
    systems.forEach((s, i) => {
        // Activation plays a system only through playOnAwake; nothing in the client calls Play().
        if (s.playOnAwake === false) {
            gated = true;
            return;
        }
        const n = s.node;
        if (n == null || !anim?.nodes[n]) {
            if (s.restActive === false && !tracked) gated = true;
            else main.push(i);
            return;
        }
        const nodes: number[] = [];
        let off = false;
        for (let k: number | null = n; k != null && anim.nodes[k]?.parent != null; k = anim.nodes[k].parent) {
            if (toggled.has(k)) nodes.push(k);
            else if (!anim.nodes[k].active) off = true;
        }
        if (off || nodes.length) gated = true;
        if (off) return;
        if (!nodes.length) {
            main.push(i);
            return;
        }
        nodes.sort((a, b) => a - b);
        const key = nodes.join(",");
        const g = by.get(key) ?? { idx: [], nodes };
        g.idx.push(i);
        by.set(key, g);
    });
    return gated ? { main, sets: [...by.values()] } : null;
}

const RAM_TEX_KEYS = ["mainTex", "ramTex", "disturbTex", "weightTex", "dissolveTex", "dissolveTex2", "vertexDisturbTex", "vertexDisturbWeightTex"] as const;

/** Every field of a particle system that indexes the export's textures, as a key path. */
export const SYSTEM_TEXTURE_FIELDS: readonly (readonly string[])[] = [["tex"], ["trail", "tex"], ...RAM_TEX_KEYS.map((k) => ["ram", k]), ...RAM_TEX_KEYS.map((k) => ["trail", "ram", k]), ["vertexDissolve", "tex"], ["trail", "vertexDissolve", "tex"], ["grab", "disturTex"], ["grab", "maskTex"]];

export const PER_TEXTURE_ARRAYS = { textures: null, textureWrap: 0, textureSampler: null } as const;

export function apartData(data: IParticlesData, idx: readonly number[]): IParticlesData {
    const sub = subsetData(data, idx);
    silenceLoneKids(sub.systems);
    return sub;
}

export const SUBSET_DROPPED = ["anim", "effect"] as const;

/** Unused textures dropped so the runtime loads none of them. */
export function subsetData(data: IParticlesData, idx: readonly number[]): IParticlesData {
    const systems = idx.map((i) => structuredClone(data.systems[i]));
    const at = new Map(idx.map((i, k) => [i, k]));
    for (const s of systems) if (s.subEmitters) s.subEmitters = s.subEmitters.flatMap((e) => (at.has(e.sys) ? [{ ...e, sys: at.get(e.sys) as number }] : []));
    const rest: Record<string, unknown> = { ...data };
    for (const k of SUBSET_DROPPED) delete rest[k];
    if (!Array.isArray(data.textures)) return { ...rest, systems } as IParticlesData;
    const used: number[] = [];
    const map = new Map<number, number>();
    const remap = (v: unknown): unknown => {
        if (typeof v !== "number") return v ?? null;
        let j = map.get(v);
        if (j === undefined) {
            j = used.length;
            used.push(v);
            map.set(v, j);
        }
        return j;
    };
    for (const s of systems)
        for (const path of SYSTEM_TEXTURE_FIELDS) {
            let o: unknown = s;
            for (const k of path.slice(0, -1)) o = (o as Record<string, unknown> | null | undefined)?.[k];
            const leaf = path[path.length - 1];
            if (o && typeof o === "object" && (leaf in o || leaf === "tex")) (o as Record<string, unknown>)[leaf] = remap((o as Record<string, unknown>)[leaf]);
        }
    const out: Record<string, unknown> = { ...rest, systems, textureCount: used.length };
    for (const [k, missing] of Object.entries(PER_TEXTURE_ARRAYS)) {
        const arr = (data as unknown as Record<string, unknown[] | undefined>)[k];
        if (Array.isArray(arr)) out[k] = used.map((i) => arr[i] ?? missing);
    }
    return out as unknown as IParticlesData;
}

/** Every story renderer shares sorting layer 0, so the runtime's routes order nothing: each emitter's container with its system. */
export function unrouted(loaded: ILoadedParticles): [PIXI.DisplayObject, number][] {
    const drawn = [loaded.hazeBehind, loaded.background, ...loaded.backdropWashes, loaded.foreground].flatMap((l) => [...l.children]);
    if (!drawn.length) return [];
    const xs = drawn.map((c) => c.position.x);
    drawn.forEach((c, i) => {
        c.position.x = 1e9 + i;
    });
    const sysOf = new Map(loaded.probe().map((p) => [drawn[Math.round(p.x - 1e9)], p.sys]));
    drawn.forEach((c, i) => {
        c.position.x = xs[i];
    });
    return drawn.map((c) => [c, sysOf.get(c) ?? 0]);
}

function blobOf(data: unknown): string {
    return URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
}

function gateOn(set: { nodes: number[] }, active: (node: number) => boolean): boolean {
    return set.nodes.every(active);
}

type ColorKeys = [number, number, number, number, number][];
type TintedRam = { kind?: string; mainColor: number[]; mainColorACtrl?: number; mainColorCurve?: ColorKeys | null; amountCurve?: [number, number][] | null; amount?: number };
const simSteps = (sec: number): number => Math.max(0, Math.round(sec / SIM_STEP));

type TintedTrail = { tint?: number[] | null; clipTint?: number[] | null; ram?: TintedRam | null };
type TintedSystem = { tint?: number[] | null; colorCurve?: ColorKeys | null; ram?: TintedRam | null; storyST?: number[] | null; trail?: TintedTrail | null };

/** The clip writes the renderer's property sheet, which the trail's material reads as well: the value as it stands (absolute), and the trail material's own once no clip writes it. */
export function trailClip(t: TintedTrail, amount: boolean, value: readonly number[] | null): void {
    const r = t.ram;
    if (amount) {
        if (r && r.kind !== "dissolveCd") r.amountCurve = [[0, value ? (value[0] ?? 0) : (r.amount ?? 0)]];
    } else if (r) {
        const c = !value ? r.mainColor : r.mainColorACtrl !== undefined ? ramMainColor(r, value, value) : r.mainColor.map((_, k) => value[k] ?? 0);
        r.mainColorCurve = [[0, c[0], c[1], c[2], c[3]]];
    } else if (t.tint) t.clipTint = value ? value.map((v) => 2 * v) : null;
}

/** A Ram program's `_MainColor` under a clip. The anchor programs multiply the colour by `1 + _MainColorACtrl (a - 1)` of its own alpha, which the export folds into the resting colour, so the clip's value is folded the same way. */
export function ramMainColor(ram: TintedRam, rest: readonly number[], value: readonly number[]): number[] {
    if (ram.mainColorACtrl !== undefined) {
        const k = 1 + ram.mainColorACtrl * ((value[3] ?? 0) - 1);
        return ram.mainColor.map((_, c) => (value[c] ?? 0) * k);
    }
    return ram.mainColor.map((m, c) => ((rest[c] ?? 0) > 1e-6 ? (m * (value[c] ?? 0)) / rest[c] : (value[c] ?? 0)));
}

interface EffectStageOptions {
    resolveUrl: (path: string) => string;
    reducedMotion: boolean;
    /** The reader's scene: the stage draws as `segment`'s contribution at `order` and runs on its frame clock and context. */
    scene?: { graph: SceneGraph; segment: SceneSegment; order?: number };
}

export function cueRootTurn(e: Pick<BgEffect, "anchor" | "image" | "shot" | "turn">): [number, number, number] | null {
    if (e.image !== undefined) return null; // `_GenImgEffect` stores no rotation on the root
    return e.shot?.turn ?? e.turn ?? [0, 0, 0]; // `_GenEffect` and a display's rotation feature store the cue's turn there, the identity without one
}

/** Systems already sit at the prefab root's own place (`rootPx`); a null axis stays there. */
export function anchorOffset(anchor: NonNullable<BgEffect["anchor"]>, rootPx: readonly [number, number], t: number): [number, number] {
    const off = (v: number | null, i: number) => (v === null ? 0 : v - rootPx[i]);
    const from: [number, number] = [off(anchor.from[0], 0), off(anchor.from[1], 1)];
    const to: [number, number] = [off(anchor.to[0], 0), off(anchor.to[1], 1)];
    if (!(anchor.sec > 0)) return to;
    const k = (easeCurve(anchor.ease) ?? ((u: number) => u))(Math.min(1, Math.max(0, t / anchor.sec)));
    return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k];
}

const isIssue = (e: BgEffect): boolean => e.at !== undefined && !e.shot;

/** Counters a harness reads; nothing in the render path depends on them. */
export const fxCounters = { loads: 0, failures: 0, animatorFallbacks: 0, contexts: 0, meshFailures: 0, meshesBuilt: 0, bandSplits: 0, contextLosses: 0 };

/** Contexts the stage scene, spell stickers and any stage drawing on its own canvas hold at once: Chrome drops its oldest past 16, which would blank an older layer mid-scene. */
export const WEBGL_CONTEXT_BUDGET = 12;
/** Kept for the stage's scene target, which draws every effect band and scene-camera key visual; a sticker never takes it. */
export const EFFECT_BANDS = 1;
export const webglContexts = { live: 0, bands: 0, refused: 0 };

export function claimContext(kind: "band" | "overlay" = "band"): (() => void) | null {
    const reserved = kind === "band" ? 0 : Math.max(0, EFFECT_BANDS - webglContexts.bands);
    if (webglContexts.live + reserved >= WEBGL_CONTEXT_BUDGET) {
        webglContexts.refused += 1;
        countReaderUnhandled(kind === "band" ? "webgl:band-refused" : "webgl:overlay-refused");
        return null;
    }
    webglContexts.live += 1;
    if (kind === "band") webglContexts.bands += 1;
    let held = true;
    return () => {
        if (!held) return;
        held = false;
        webglContexts.live -= 1;
        if (kind === "band") webglContexts.bands -= 1;
    };
}

type EffectData = IParticlesData & { effect?: EffectHeader; anim?: AnimData };

async function loadTurned(url: string, turn: [number, number, number], signal: AbortSignal): Promise<ILoadedParticles | null> {
    const base = effectTextureBase(url);
    if (turn.every((t) => t === 0)) return loadParticles(url, base, "", null, false, signal);
    let data: IParticlesData;
    try {
        const res = await fetch(url, { signal });
        if (!res.ok) return null;
        data = (await res.json()) as IParticlesData;
    } catch (e) {
        if (signal.aborted) throw e;
        return null;
    }
    turnSystems((data.systems ?? []) as unknown as CueSystem[], turn, (data as EffectData).anim?.nodes);
    return loadData(data, base, signal);
}

/** The runtime will not load an effect with no particle system; its header counts when it carries a post process or meshes. */
async function fetchHeader(url: string, signal: AbortSignal): Promise<{ header: EffectHeader; anim: AnimData | null } | null> {
    try {
        const res = await fetch(url, { signal });
        if (!res.ok) return null;
        const data = (await res.json()) as { effect?: EffectHeader; anim?: AnimData };
        const header = data.effect ?? {};
        return header.post || data.anim ? { header, anim: data.anim ?? null } : null;
    } catch {
        return null;
    }
}

async function loadData(data: IParticlesData, base: string, signal: AbortSignal): Promise<ILoadedParticles | null> {
    if (!data.systems.length) return null;
    const blob = blobOf(data);
    try {
        return await loadParticles(blob, base, "", null, false, signal);
    } finally {
        URL.revokeObjectURL(blob);
    }
}

function animClips(anim: AnimData | null | undefined): { length: number; endless: boolean }[] {
    if (!anim) return [];
    const end = animEndSec(anim);
    return [{ length: Number.isFinite(end) ? end : 0, endless: !Number.isFinite(end) }];
}

/** WebKit composites a canvas pixel of alpha 0 as empty even when it carries colour, so added light needs alpha above 0 under it. */
export function canvasAlphaFloor(userAgent: string): number {
    return /AppleWebKit\//.test(userAgent) && !/(Chrome|Chromium)\//.test(userAgent) ? 1 / 255 : 0;
}

/** PIXI's ADD also writes canvas alpha, which hides the page's scene behind it; Unity only adds colour. */
export function additiveOverPage(renderer: unknown, userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent): void {
    const r = renderer as { gl?: WebGLRenderingContext; state?: { blendModes?: number[][] }; background?: { alpha: number } };
    const modes = r.state?.blendModes;
    if (!r.gl || !modes) return;
    modes[PIXI.BLEND_MODES.ADD] = [r.gl.ONE, r.gl.ONE, r.gl.ZERO, r.gl.ONE];
    modes[PIXI.BLEND_MODES.ADD_NPM] = [r.gl.SRC_ALPHA, r.gl.ONE, r.gl.ZERO, r.gl.ONE];
    modes[PIXI.BLEND_MODES.SCREEN_NPM] = [r.gl.ONE_MINUS_DST_COLOR, r.gl.ONE, r.gl.ONE_MINUS_DST_COLOR, r.gl.ONE];
    const floor = canvasAlphaFloor(userAgent);
    if (floor && r.background) r.background.alpha = floor;
}

const MESH_PROGRAMS = ["plain", "dissolve", "dissolveDouble", "dissolveTween", "dissolveCd", "ram", "ramUi", "disturb", "anchor", "origin"] as const satisfies readonly MeshProgramName[];
const everyMeshProgram: [Exclude<MeshProgramName, (typeof MESH_PROGRAMS)[number]>] extends [never] ? true : never = true;
const BATCH_TEXTURES = 16;

/** Every program an effect band or a key visual can create on the scene's context, as written: the story particle families, the effect meshes and the UGUI programs. */
export function effectProgramSources(): Array<{ name: string; vertex: string; fragment: string; webgl2?: boolean }> {
    const S = STORY_SHADERS;
    const hdr = storyHdrSources();
    const batch = (name: string, vertex: string, template: string) => ({ name, vertex, fragment: template.replace(/%count%/gi, String(BATCH_TEXTURES)).replace(/%forloop%/gi, new PIXI.BatchShaderGenerator(vertex, template).generateSampleSrc(BATCH_TEXTURES)) });
    return [
        { name: "particles: trail", vertex: S.trailVert, fragment: S.trail },
        { name: "particles: mesh head", vertex: S.meshVert, fragment: S.mesh },
        { name: "particles: mesh head, straight", vertex: S.meshVert, fragment: S.meshStraight },
        { name: "particles: flipbook dissolve head", vertex: STORY_VAD_CELL.vert, fragment: STORY_VAD_CELL.frag },
        { name: "particles: ram", vertex: S.ramVert, fragment: S.ram },
        { name: "particles: ram disturb", vertex: S.ramVert, fragment: S.ramDisturb },
        batch("particles: hdr sprites", hdr.vertex, hdr.fragment),
        batch("particles: hdr sprites, straight", hdr.vertex, hdr.straight),
        batch("sprites", PIXI.BatchRenderer.defaultVertexSrc, PIXI.BatchRenderer.defaultFragmentTemplate),
        ...(everyMeshProgram ? MESH_PROGRAMS.map((n) => ({ name: `effect mesh: ${n}`, vertex: meshProgram(n).vert, fragment: meshProgram(n).frag })) : []),
        { name: "particles: grab simple", vertex: GRAB_VERT, fragment: grabFragment("simple"), webgl2: true },
        { name: "particles: grab once", vertex: GRAB_VERT, fragment: grabFragment("once"), webgl2: true },
        { name: "key visual: default", vertex: UI_PROGRAM_VERT, fragment: UI_DEFAULT_FRAG },
        { name: "key visual: alpha blend", vertex: UI_PROGRAM_VERT, fragment: UI_ALPHA_BLEND_FRAG },
        { name: "key visual: advance blend", vertex: UI_PROGRAM_VERT, fragment: UI_ADVANCE_BLEND_FRAG },
        { name: "key visual: disturb dissolve", vertex: UI_PROGRAM_VERT, fragment: UI_DISTURB_DISSOLVE_FRAG },
        { name: "key visual: fx common", vertex: UI_PROGRAM_VERT, fragment: UI_FX_COMMON_FRAG },
        { name: "key visual: disturb custom", vertex: UI_DISTURB_CUSTOM_VERT, fragment: UI_DISTURB_CUSTOM_FRAG },
        { name: "key visual: skeleton", vertex: UI_VERT, fragment: UI_SKELETON_FRAG },
    ];
}

interface SurfaceEvents {
    lost(): void;
    restored(): void;
    resized(): void;
}

/** Where a stage's seats are drawn: `open` gives the container whose origin is the canvas centre in canvas px, or null while nothing can draw. */
interface EffectSurface {
    open(): PIXI.Container | null;
    present(): void;
    close(): void;
    frame(cb: (now: number) => void): number;
    cancel(id: number): void;
    dispose(): void;
}

/** A stage with no scene: one PixiJS application on its own canvas in `host`, a slot of the context budget while it lives. */
class OwnCanvas implements EffectSurface {
    private app: PIXI.Application | null = null;
    private scene: PIXI.Container | null = null;
    private release: (() => void) | null = null;
    private resize: ResizeObserver | null = null;
    private unsupported = false;

    constructor(
        private readonly host: HTMLElement,
        private readonly on: SurfaceEvents,
    ) {}

    private readonly onLost = (ev: Event) => {
        // Without preventDefault the browser never gives the context back.
        ev.preventDefault();
        this.on.lost();
    };

    private readonly onRestored = () => this.on.restored();

    open(): PIXI.Container | null {
        if (this.scene) return this.scene;
        if (this.unsupported) return null;
        const release = claimContext();
        if (!release) return null;
        ensureAdditiveSpriteBoost();
        try {
            this.app = new PIXI.Application({
                width: this.host.clientWidth || CANVAS_W,
                height: this.host.clientHeight || CANVAS_H,
                backgroundAlpha: 0,
                antialias: false,
                autoStart: false,
                autoDensity: true,
                resolution: Math.min(window.devicePixelRatio || 1, 2),
            });
        } catch {
            release();
            this.unsupported = true;
            return null;
        }
        this.release = release;
        fxCounters.contexts += 1;
        additiveOverPage(this.app.renderer);
        const view = this.app.view as HTMLCanvasElement;
        view.style.position = "absolute";
        view.style.inset = "0";
        view.style.width = "100%";
        view.style.height = "100%";
        view.style.pointerEvents = "none";
        view.addEventListener("webglcontextlost", this.onLost);
        view.addEventListener("webglcontextrestored", this.onRestored);
        this.host.appendChild(view);
        this.scene = new PIXI.Container();
        this.app.stage.addChild(this.scene);
        this.layout();
        this.resize = new ResizeObserver(() => this.layout());
        this.resize.observe(this.host);
        return this.scene;
    }

    private layout(): void {
        const app = this.app;
        if (!app || !this.scene) return;
        const w = this.host.clientWidth || CANVAS_W;
        const h = this.host.clientHeight || CANVAS_H;
        app.renderer.resize(w, h);
        this.scene.scale.set(w / CANVAS_W, h / CANVAS_H);
        this.scene.position.set(w / 2, h / 2);
        this.on.resized();
    }

    present(): void {
        if (this.app) this.app.renderer.render(this.app.stage);
    }

    close(): void {
        // PIXI's destroy calls WEBGL_lose_context on purpose; its late event is not a loss of ours.
        const view = this.app?.view as HTMLCanvasElement | undefined;
        view?.removeEventListener("webglcontextlost", this.onLost);
        view?.removeEventListener("webglcontextrestored", this.onRestored);
        this.resize?.disconnect();
        this.resize = null;
        if (this.app) {
            this.app.destroy(true, { children: true, texture: true, baseTexture: true });
            this.release?.();
            this.release = null;
            this.app = null;
            this.scene = null;
        }
    }

    frame(cb: (now: number) => void): number {
        return requestAnimationFrame(cb);
    }

    cancel(id: number): void {
        cancelAnimationFrame(id);
    }

    dispose(): void {}
}

/** A stage in the reader's scene: its container is a hosted node of its segment, drawn by the scene's one context on the scene's frame clock; a loss of that context reaches the stage through the scene. */
class SceneSurface implements EffectSurface {
    private container: PIXI.Container | null = null;
    private leave: (() => void) | null = null;
    private version = 0;
    private readonly off: () => void;

    constructor(
        private readonly at: NonNullable<EffectStageOptions["scene"]>,
        on: SurfaceEvents,
    ) {
        this.off = at.graph.onContext({ lost: () => on.lost(), restored: () => on.restored() });
    }

    open(): PIXI.Container | null {
        if (this.container) return this.container;
        const c = new PIXI.Container();
        c.position.set(CANVAS_W / 2, CANVAS_H / 2);
        this.container = c;
        this.leave = this.at.graph.add(this.at.segment, this.at.order ?? 0, () => ({ nodes: [{ kind: "hosted", key: `fx:${this.at.segment}`, object: c, version: this.version }] }));
        return c;
    }

    present(): void {
        this.version += 1;
        this.at.graph.invalidate();
    }

    close(): void {
        this.leave?.();
        this.leave = null;
        this.container?.destroy({ children: true });
        this.container = null;
    }

    frame(cb: (now: number) => void): number {
        return this.at.graph.requestFrame(cb);
    }

    cancel(id: number): void {
        this.at.graph.cancelFrame(id);
    }

    dispose(): void {
        this.off();
    }
}

export class EffectStage {
    private readonly surface: EffectSurface;
    private scene: PIXI.Container | null = null;
    private readonly instances = new Map<number, Instance>();
    /** Never fetched again, nor given a context to fail in. */
    private readonly failed = new Set<string>();
    /** Played out while the scene still lists them, with whether it last listed them held. */
    private readonly shotsDone = new Map<number, boolean>();
    /** Faded or destroyed while the scene still lists them. */
    private readonly departed = new Set<number>();
    private readonly probing = new Map<number, AbortController>();
    private readonly endOf = new Map<string, number>();
    private raf = 0;
    private last = 0;
    private destroyed = false;
    /** The scene as last synced, to rebuild from when the browser gives a lost context back. */
    private listed: readonly BgEffect[] = [];
    private lost = false;
    /** Seconds the stage has run: the real time `[bgeffect]` callbacks land on. */
    private clock = 0;
    /** Per `[bgeffect]` issue: when it lands on `clock`, and when it was first listed. */
    private readonly anchors = new Map<number, { url: string; land: number; seen: number }>();
    private readonly cutAt = new Map<number, number>();
    private nextLanding = Number.POSITIVE_INFINITY;
    /** A restored context's fades, by seq, to pick up where they were. */
    private readonly resuming = new Map<number, { leaving?: number; showing?: number }>();
    orderCycles = 0; // groups of seats on one order and queue where, in the last arrangement, an entry pair gave way to a depth
    private around: EdgeScene | null = null;

    constructor(
        private readonly host: HTMLElement,
        private readonly opts: EffectStageOptions,
    ) {
        const on: SurfaceEvents = { lost: () => this.onContextLost(), restored: () => this.onContextRestored(), resized: () => this.opts.reducedMotion && this.render() };
        this.surface = opts.scene ? new SceneSurface(opts.scene, on) : new OwnCanvas(host, on);
        document.addEventListener("visibilitychange", this.onVisibility);
        stagesLive += 1;
    }

    sync(effects: readonly BgEffect[]): void {
        if (this.destroyed) return;
        this.listed = effects;
        if (this.lost) return;
        this.anchor(effects);
        this.reconcile(this.resolve(effects, true), true);
    }

    /** `at` is relative to the frame being listed, so the first listing anchors each issue and cut on the clock. */
    private anchor(effects: readonly BgEffect[]): void {
        const issues = new Set<number>();
        const cuts = new Set<number>();
        for (const e of effects) {
            if (!isIssue(e)) continue;
            issues.add(e.seq);
            const a = this.anchors.get(e.seq);
            if (!a || a.url !== e.url) this.anchors.set(e.seq, { url: e.url, land: this.clock + (e.at ?? 0) + (e.delay ?? 0), seen: this.clock });
            for (const c of e.cuts ?? []) {
                cuts.add(c.id);
                if (!this.cutAt.has(c.id)) this.cutAt.set(c.id, this.clock + c.at);
            }
        }
        for (const seq of this.anchors.keys()) if (!issues.has(seq)) this.anchors.delete(seq);
        for (const id of this.cutAt.keys()) if (!cuts.has(id)) this.cutAt.delete(id);
    }

    /** `taking`: this moment's commands may still come, so callbacks made with them wait. */
    private resolve(effects: readonly BgEffect[], taking = false): BgEffect[] {
        const now = this.opts.reducedMotion ? Number.POSITIVE_INFINITY : this.clock;
        const byLayer = new Map<number, BgEffect[]>();
        for (const e of effects) if (isIssue(e)) byLayer.set(e.layer, [...(byLayer.get(e.layer) ?? []), e]);
        const status = new Map<number, BgStatus>();
        this.nextLanding = Number.POSITIVE_INFINITY;
        for (const issues of byLayer.values()) {
            const lands = landingsOf(issues, (e) => this.anchors.get(e.seq)?.land ?? 0);
            const cuts = new Map<number, BgCut>();
            for (const e of issues) for (const c of e.cuts ?? []) cuts.set(c.id, { ...c, at: this.cutAt.get(c.id) ?? 0 });
            for (const [seq, st] of layerStatus(lands, [...cuts.values()], now, taking)) status.set(seq, st);
            for (const l of lands) if (l.at > now || (taking && l.at === now)) this.nextLanding = Math.min(this.nextLanding, l.at);
        }
        const out: BgEffect[] = [];
        for (const e of effects) {
            if (!isIssue(e)) {
                out.push(e);
                continue;
            }
            const st = status.get(e.seq);
            const a = this.anchors.get(e.seq);
            if (!st || !a || st.kind === "dead" || e.blank) continue;
            const { at: _at, cuts: _cuts, delay: _delay, held: _held, elapsed: _elapsed, ...base } = e;
            const from = a.seen;
            const timing = a.land <= from ? { held: true, elapsed: from - a.land } : { delay: a.land - from };
            out.push(st.kind === "orphan" ? { ...base, ...timing, gone: { sec: st.fade } } : { ...base, ...timing });
        }
        return out;
    }

    private reconcile(effects: readonly BgEffect[], run: boolean): void {
        const seen = new Set<number>();
        for (const e of effects) {
            seen.add(e.seq);
            let inst = this.instances.get(e.seq);
            // A step back resets the seq counter, so a seq can name another effect, or one that was cleared later.
            if (inst && (inst.effect.url !== e.url || (inst.leaving && !e.gone))) {
                this.remove(e.seq);
                inst = undefined;
            }
            if (e.shot) {
                const held = e.shot.held === true;
                const done = this.shotsDone.get(e.seq);
                // Only a fresh issue lists a one-shot unheld after a step held it: a restart replaying the opening frame.
                if (done !== undefined && (held || !done)) {
                    this.shotsDone.set(e.seq, held);
                    continue;
                }
                this.shotsDone.delete(e.seq);
                if (inst) inst.effect = e;
                else if (!this.probing.has(e.seq) && !this.opts.reducedMotion) {
                    if (e.shot.held) this.probeHeld(e);
                    else this.add(e);
                }
                continue;
            }
            if (e.gone) {
                if (inst) {
                    inst.effect = e;
                    if (inst.ready && !inst.leaving && !inst.stranded) this.leave(inst);
                } else if ((e.held || this.resuming.has(e.seq)) && e.gone.sec > 0 && !this.departed.has(e.seq)) {
                    // A replay meets a hidden effect, which only its prefab says is still drawn.
                    this.add(e);
                }
                continue;
            }
            this.departed.delete(e.seq);
            if (inst) {
                inst.effect = e;
                this.place(inst);
            } else {
                this.add(e);
            }
        }
        for (const seq of [...this.instances.keys()]) if (!seen.has(seq)) this.remove(seq);
        for (const seq of this.departed) if (!seen.has(seq)) this.departed.delete(seq);
        for (const seq of this.shotsDone.keys()) if (!seen.has(seq)) this.shotsDone.delete(seq);
        for (const [seq, abort] of this.probing)
            if (!seen.has(seq)) {
                abort.abort();
                this.probing.delete(seq);
            }
        if (run) this.settleOrRun();
    }

    destroy(): void {
        if (!this.destroyed && --stagesLive === 0) sharedScrolls.clear();
        this.destroyed = true;
        for (const abort of this.probing.values()) abort.abort();
        this.probing.clear();
        document.removeEventListener("visibilitychange", this.onVisibility);
        for (const seq of [...this.instances.keys()]) this.remove(seq);
        this.teardown();
        this.surface.dispose();
    }

    private readonly onContextLost = () => {
        fxCounters.contextLosses += 1;
        this.lost = true;
        this.surface.cancel(this.raf);
        this.raf = 0;
    };

    /** Everything died with the context: rebuild from the scene and the stage clock, each fade where it was. */
    private readonly onContextRestored = () => {
        if (!this.lost || this.destroyed) return;
        this.lost = false;
        const ages = new Map([...this.instances].map(([seq, inst]) => [seq, inst.age]));
        this.resuming.clear();
        for (const a of this.anchors.values()) a.seen = this.clock;
        for (const [seq, inst] of this.instances) this.resuming.set(seq, { ...(inst.leaving ? { leaving: inst.leaving.t } : {}), ...(inst.showing ? { showing: inst.showing.t } : {}) });
        const listed = this.listed.map((e): BgEffect => {
            if (isIssue(e)) return e;
            const age = ages.get(e.seq);
            const ran = age === undefined ? {} : { elapsed: age };
            return e.shot ? { ...e, shot: { ...e.shot, held: true }, ...ran } : { ...e, held: true, ...ran };
        });
        for (const abort of this.probing.values()) abort.abort();
        this.probing.clear();
        for (const seq of [...this.instances.keys()]) this.remove(seq);
        this.shotsDone.clear();
        this.departed.clear();
        this.teardown();
        this.reconcile(this.resolve(listed), true);
    };

    private readonly onVisibility = () => {
        // A hidden tab stops the clock; coming back resumes from where it stopped instead of jumping.
        this.last = performance.now();
    };

    private ensureApp(): boolean {
        if (this.scene) return true;
        const scene = this.surface.open();
        if (!scene) return false;
        (scene as { storyView?: boolean }).storyView = true;
        scene.sortableChildren = true;
        this.scene = scene;
        return true;
    }

    private teardown(): void {
        if (this.host.dataset.storyFxLive) this.host.dataset.storyFxLive = "0";
        postBlurs.set(this, null);
        this.surface.cancel(this.raf);
        this.raf = 0;
        if (this.scene) {
            this.surface.close();
            this.scene = null;
        }
    }

    private add(effect: BgEffect): void {
        const url = this.opts.resolveUrl(effect.url);
        if (this.failed.has(url) || !this.ensureApp() || !this.scene) return;
        const root = new PIXI.Container();
        const inst: Instance = {
            effect,
            root,
            loaded: null,
            header: {},
            abort: new AbortController(),
            age: 0,
            leaving: null,
            end: Number.POSITIVE_INFINITY,
            post: null,
            rig: null,
            tinted: null,
            follow: null,
            spins: null,
            ready: false,
            stranded: false,
            showing: null,
            showSped: false,
            moveDone: false,
            systems: [],
            mainIdx: [],
            sets: [],
            seats: [],
            orderOf: (sort) => sort,
            edgeOf: () => false,
            depths: [],
            pose: [0, 0, 1],
            sim: 0,
            owed: 0,
            aims: [],
            frames: [],
            views: [],
            scrolls: new Map(),
            meshShares: [],
        };
        this.instances.set(effect.seq, inst);
        this.place(inst);
        root.alpha = effect.shot || effect.delay ? 0 : 1;
        fxCounters.loads += 1;
        this.load(inst, url).catch(() => {
            if (this.instances.get(effect.seq) === inst) this.fail(effect.seq, url);
        });
    }

    private async load(inst: Instance, url: string): Promise<void> {
        const { effect, root } = inst;
        const signal = inst.abort.signal;
        const live = () => this.instances.get(effect.seq) === inst;
        const cued = !effect.anchor;
        const turn = cueRootTurn(effect);
        const turned = !!turn?.some((t) => t !== 0);
        let loaded = await (turn && turned ? loadTurned(url, turn, signal) : loadParticles(url, effectTextureBase(url), "", null, false, signal));
        if (!live()) {
            loaded?.destroy();
            return;
        }
        let anim: AnimData | null = null;
        let data: EffectData | null = null;
        if (loaded) {
            data = loaded.data as EffectData;
            inst.header = data.effect ?? {};
            anim = data.anim ?? null;
        } else {
            const found = await fetchHeader(url, signal);
            if (!live()) return;
            if (!found) {
                this.fail(effect.seq, url);
                return;
            }
            inst.header = found.header;
            anim = found.anim;
        }
        if (anim && cued) cueRoot(anim);
        if (anim) holdClipTracks(anim, data?.systems as { storyNeeds?: string[] }[] | undefined);
        const base = effectTextureBase(url);
        const split = data ? gateSplit(data.systems as SysJson[], anim) : null;
        const world = !!data?.systems.some((x) => (x as SysJson).simulationSpace === "world" && (x as SysJson).followBoneRot);
        const rank = orderRanks([...(inst.header.orders ?? []), ...(data?.systems ?? []).map((x) => x.sort ?? 0), ...(anim?.meshes ?? []).map((m) => m.sort)]);
        const ordered = orderHolds(data?.systems ?? [], anim?.meshes ?? [], runtimeStoryFeatures(), { anim, turn });
        inst.edgeOf = (sort) => orderEdge(effect, rank(sort));
        inst.depths = memberDepths(data?.systems ?? [], anim?.meshes ?? [], { anim, turn });
        const own = data?.systems.length ?? 0;
        inst.orderOf = (sort) => clientOrder(effect, effect.image !== undefined ? sort : rank(sort));
        const unprovided = !!data && (ordered.slice(0, own).some(Boolean) || needsUnprovided(data.systems));
        const rooted = cued && !turned && !!data && rootSystems(data.systems as unknown as CueSystem[]); // a turned effect is rooted by its turn
        if (anim) markOrderHolds([], anim.meshes, ordered.slice(own));
        if (data && loaded && (split || world || unprovided || rooted)) {
            // The single load was never stepped, so its systems are still as exported.
            data = structuredClone({ ...data, anim: undefined }) as EffectData;
            loaded.destroy();
            markOrderHolds(data.systems, [], ordered.slice(0, own));
            silenceUnprovided(data.systems);
            markWorldFollows(data.systems as SysJson[]);
            loaded = await loadData(split ? apartData(data, split.main) : data, base, signal);
            if (!live()) {
                loaded?.destroy();
                return;
            }
        }
        inst.systems = data?.systems ?? [];
        inst.mainIdx = split ? split.main : inst.systems.map((_, i) => i);
        inst.loaded = loaded;
        if (split && data) {
            const restOn = (n: number) => anim?.nodes[n]?.active !== false;
            for (const g of split.sets) {
                const blob = blobOf(apartData(data, g.idx));
                const set: GateSet = { ...g, blob, live: null, parked: null, on: gateOn(g, restOn), since: 0, loading: false };
                inst.sets.push(set);
                const got = await loadParticles(blob, base, "", null, false, signal);
                const spare = set.on && got ? await loadParticles(blob, base, "", null, false, signal) : null;
                if (!live()) {
                    got?.destroy();
                    spare?.destroy();
                    return;
                }
                if (set.on) {
                    set.live = got;
                    set.parked = spare;
                } else set.parked = got;
            }
        }
        inst.post = inst.header.post ?? null;
        if (anim && anim.meshes.length + anim.animators.length > 0) {
            try {
                const rig = await MeshRig.load(anim, effectTextureBase(url), turn, signal, effect.image ? this.opts.resolveUrl(effect.image) : null);
                if (!live()) {
                    rig.destroy();
                    return;
                }
                inst.rig = rig;
                const particles = loaded || inst.sets.length;
                if (particles && anim.clips.some((c) => c.tracks.some((t) => t.sys))) inst.tinted = new Set();
                if (particles) inst.follow = nodeFollow(inst.systems, rig);
                fxCounters.meshesBuilt += rig.items.length;
            } catch {
                if (!live()) return;
                fxCounters.meshFailures += 1;
            }
        }
        if (!loaded && !inst.sets.length && !inst.post && !inst.rig?.items.length) {
            this.fail(effect.seq, url);
            return;
        }
        const systems = inst.systems;
        if (effect.shot) inst.end = shotEndSec(systems, inst.header.effectDuration, effect.shot.duration, inst.post, animClips(anim));
        if (inst.rig) {
            inst.meshShares = shareMeshScrolls(inst.rig.items, inst.scrolls, inst.effect.seq, !inst.ready && this.isHeld(inst.effect));
            if (inst.meshShares.length) (inst.rig as unknown as { apply(): void }).apply(); // its first pose took the asset's offsets
        }
        if (loaded) this.mount(inst, loaded, inst.mainIdx);
        for (const set of inst.sets) if (set.live) this.mount(inst, set.live, set.idx);
        this.restage(inst);
        this.place(inst);
        if (inst.follow) for (const l of this.liveSets(inst)) l.update(0, inst.follow.find, inst.follow.rest);
        inst.rig?.items.forEach((it, i) => {
            this.sit(inst, it.mesh, it.src, inst.systems.length + i, null);
        });
        this.arrange();
        inst.ready = true;
        // One canvas per band: a prefab whose orders straddle a band edge is drawn whole in its lowest one.
        const orders = effectOrders(inst.effect, [...inst.systems.map((s) => s.sort ?? 0), ...(inst.rig?.items.map((i) => i.src.sort) ?? [])], inst.header.orders ?? undefined);
        if (orders.length > 1 && orderBand(orders[0]) !== orderBand(orders[orders.length - 1])) fxCounters.bandSplits += 1;
        const now = inst.effect;
        const resume = this.resuming.get(effect.seq);
        this.resuming.delete(effect.seq);
        if (now.gone && now.held && !resume) {
            if (fadeOutPlan(inst.header.fadeType, now.gone, now.fadeShown === true).kind !== "stay") {
                this.depart(effect.seq);
                this.settleOrRun();
                return;
            }
            inst.stranded = true;
        }
        const held = this.isHeld(now);
        inst.moveDone = held && now.elapsed === undefined;
        this.place(inst);
        if (this.opts.reducedMotion) {
            for (let t = 0; t < SETTLE_SEC; t += SETTLE_STEP) {
                this.advance(inst, SETTLE_STEP);
            }
            root.alpha = 1;
            inst.moveDone = true;
            this.place(inst);
        } else if (held) {
            const full = this.settleSpan(inst, systems, anim);
            const span = now.elapsed === undefined ? full : Math.min(full, now.elapsed);
            const sim = span - (now.shot?.delay ?? now.delay ?? 0);
            if (sim > 0) this.showAnimator(inst);
            this.paced(inst, sim);
            inst.age = span;
            root.alpha = sim <= 0 ? 0 : 1;
            this.place(inst);
        } else if (!now.shot && !now.delay) {
            this.show(inst);
        }
        if (now.gone && (!now.held || resume)) this.leave(inst);
        if (resume?.showing !== undefined && !inst.showing && !now.gone) this.show(inst);
        if (resume?.leaving !== undefined && inst.leaving) inst.leaving.t = resume.leaving;
        if (resume?.showing !== undefined && inst.showing) inst.showing.t = resume.showing;
        this.render();
        this.settleOrRun();
    }

    private sit(inst: Instance, child: PIXI.DisplayObject, m: { sort?: number; queue?: number | null; entry?: number | null }, at: number, of: ILoadedParticles | null): void {
        const box = new PIXI.Container();
        box.addChild(child);
        box.scale.set(inst.pose[2]);
        box.position.set(inst.pose[0], inst.pose[1]);
        const { depth } = inst.depths[at] ?? {};
        inst.seats.push({ box, of, key: { sort: inst.orderOf(m.sort ?? 0), queue: m.queue ?? 3000, depth, made: inst.effect.seq, entry: m.entry, at }, edge: inst.edgeOf(m.sort ?? 0), held: null });
        this.scene?.addChild(box);
    }

    private mount(inst: Instance, loaded: ILoadedParticles, idx: readonly number[]): void {
        for (const s of loaded.data.systems) {
            const u = s.uvScroll;
            const key = (s as { materialKey?: string }).materialKey;
            if (!u?.shared || !u.keep || !key) continue;
            const at = inst.scrolls.get(key) ?? scrollStart(key, inst.effect.seq, !inst.ready && this.isHeld(inst.effect), s.ram?.disturbST ?? []);
            inst.scrolls.set(key, at);
            u.at = at;
        }
        for (const [c, k] of unrouted(loaded)) {
            const s = inst.systems[idx[k]] as SysJson | undefined;
            this.sit(inst, c, { sort: s?.sort, queue: s?.renderQueue, entry: s?.entry }, idx[k], loaded);
        }
    }

    private unseat(inst: Instance, of: ILoadedParticles | null): void {
        for (const s of inst.seats) if (s.of === of) s.box.destroy();
        inst.seats = inst.seats.filter((s) => s.of !== of);
    }

    /** The scene draws its seats by the client's keys, whichever effect each belongs to. */
    private arrange(): void {
        const seats = [...this.instances.values()].flatMap((i) => i.seats);
        const { places, cycles } = drawOrder(seats.map((s) => s.key));
        this.orderCycles = cycles.length;
        places.forEach((z, k) => {
            seats[k].box.zIndex = z;
        });
        this.edgeSeats();
    }

    edges(scene: EdgeScene): void {
        this.around = scene;
        if (this.edgeSeats()) this.render();
    }

    /** An edge member is drawn only while its band's place on the stage gives it the client's order against what is shown around it. */
    private edgeSeats(): boolean {
        let changed = false;
        for (const inst of this.instances.values()) {
            const room = this.around && edgeRoom(inst.effect, this.around);
            for (const s of inst.seats) {
                if (!s.edge) continue;
                const held = room ? edgeHold(s.key, room) : EDGE_CROSS_NEED;
                if (held && held !== s.held) noteHeld(held);
                changed ||= held !== s.held;
                s.held = held;
                s.box.visible = held === null;
            }
        }
        return changed;
    }

    private show(inst: Instance): void {
        const plan = fadeInPlan(inst.header.fadeType, inst.effect.fadeIn);
        if (plan.kind === "none") return;
        // Held by export index: a gated set switching mid-fade must not shift what each system gets back.
        const showing: Showing = { plan, t: 0, maxParticles: inst.systems.map((s) => s.maxParticles), emission: inst.systems.map((s) => ({ looping: s.looping, duration: s.duration })) };
        if (plan.kind === "maxParticles") {
            for (const [i, s] of this.liveAt(inst)) s.maxParticles = fadedInMaxParticles(showing.maxParticles[i], 0, plan.sec);
        } else if (plan.kind === "emitOff") {
            for (const [, s] of this.liveAt(inst)) {
                s.looping = false;
                s.duration = 0;
            }
        } else this.showAnimator(inst);
        inst.showing = showing;
    }

    private showAnimator(inst: Instance): void {
        const plan = fadeInPlan(inst.header.fadeType, inst.effect.fadeIn);
        const player = inst.rig?.data.animators.length ? inst.rig.player : null;
        if (plan.kind !== "animator" || !player || inst.showSped) return;
        inst.showSped = true;
        if (Math.fround(plan.sec) > GT_EPSILON) player.setSpeed(Math.fround(player.currentLength() / Math.fround(plan.sec)));
    }

    private showStep(inst: Instance, dt: number): void {
        const showing = inst.showing;
        if (!showing) return;
        const plan = showing.plan;
        const sec = plan.kind === "none" ? 0 : plan.sec;
        showing.t += dt;
        const done = showing.t >= sec;
        if (done) {
            this.endShow(inst);
            return;
        }
        if (plan.kind !== "maxParticles") return;
        for (const [i, s] of this.liveAt(inst)) s.maxParticles = fadedInMaxParticles(showing.maxParticles[i], showing.t, sec);
    }

    private endShow(inst: Instance): void {
        const showing = inst.showing;
        if (!showing) return;
        inst.showing = null;
        for (const [i, s] of this.liveAt(inst)) {
            if (showing.plan.kind === "maxParticles") s.maxParticles = showing.maxParticles[i];
            if (showing.plan.kind === "emitOff") {
                s.looping = showing.emission[i].looping;
                s.duration = showing.emission[i].duration;
            }
        }
    }

    /** Drawn only if it would still be up. */
    private probeHeld(effect: BgEffect): void {
        const shot = effect.shot;
        if (!shot) return;
        const url = this.opts.resolveUrl(effect.url);
        if (this.failed.has(url)) return;
        const key = `${url}|${shot.duration ?? ""}`;
        const over = (end: number) => Number.isFinite(end) && (effect.elapsed === undefined || effect.elapsed >= shot.delay + end);
        const known = this.endOf.get(key);
        if (known !== undefined) {
            if (over(known)) this.shotsDone.set(effect.seq, true);
            else this.add(effect);
            return;
        }
        const abort = new AbortController();
        this.probing.set(effect.seq, abort);
        fetch(url, { signal: abort.signal })
            .then((res) => (res.ok ? (res.json() as Promise<{ systems?: ShotSystem[]; effect?: EffectHeader; anim?: AnimData }>) : null))
            .then((data) => {
                if (this.probing.get(effect.seq) !== abort) return;
                this.probing.delete(effect.seq);
                const end = data ? shotEndSec(data.systems ?? [], data.effect?.effectDuration, shot.duration, data.effect?.post, animClips(data.anim)) : 0;
                this.endOf.set(key, end);
                if (over(end)) this.shotsDone.set(effect.seq, true);
                else this.add(effect);
                this.settleOrRun();
            })
            .catch(() => {
                if (this.probing.get(effect.seq) !== abort) return;
                this.probing.delete(effect.seq);
                fxCounters.failures += 1;
                this.failed.add(url);
            });
    }

    private isHeld(effect: BgEffect): boolean {
        return effect.shot ? effect.shot.held === true : effect.held === true;
    }

    /** One cycle of the longest system so a loop is full, the post clip so a blur stands at its end, the meshes' default clips played through. */
    private settleSpan(inst: Instance, systems: readonly ShotSystem[], anim: AnimData | null = null): number {
        const cycle = Math.max(0, ...systems.map((s) => (s.delay ?? 0) + (s.duration + scalarMax(s.lifetime)) / (s.simSpeed && s.simSpeed > 0 ? s.simSpeed : 1)));
        const clip = inst.post?.clip;
        const post = clip && clip.loop !== true && clip.loop !== 1 ? (clip.length ?? clip.keys.at(-1)?.[0] ?? 0) : 0;
        const meshes = Math.max(
            0,
            ...(anim?.animators ?? []).map((a) => {
                const st = a.states[a.default];
                const c = st?.clip != null ? anim?.clips[st.clip] : null;
                return c && !st.loop ? c.length : 0;
            }),
        );
        const lead = inst.effect.shot ? inst.effect.shot.delay : (inst.effect.delay ?? 0);
        return lead + Math.max(Math.min(LIVE_OUT_CAP_SEC, cycle), post, Math.min(LIVE_OUT_CAP_SEC, meshes));
    }

    private paced(inst: Instance, dt: number): void {
        inst.owed += dt;
        for (; inst.owed >= SIM_STEP * 0.75; inst.owed -= SIM_STEP) this.advance(inst, SIM_STEP);
    }

    /** Controllers first, so the systems they colour draw this frame's colour. */
    private advance(inst: Instance, dt: number): void {
        inst.rig?.update(dt);
        carryMeshScrolls(inst.meshShares);
        inst.sim += dt;
        if (inst.sets.length && inst.rig) this.gate(inst, inst.rig, dt);
        const posed = inst.tinted && inst.rig && (inst.loaded || inst.sets.length) ? inst.rig.player.pose().systems : null;
        if (posed?.some((p) => p.to)) {
            const systems = this.systemsAt(inst);
            for (const p of posed) for (const w of p.to ?? []) if (systems[w.sys]) driveSystem(systems[w.sys], w, p.value[0] ?? p.rest[0], p.rest[0], inst.sim === dt);
        }
        for (const c of inst.spins?.cones ?? []) {
            const r = inst.rig?.spin(c.node);
            const flat = inst.rig?.reshape(c.node, 2)?.turn;
            if (r && flat !== undefined && inst.spins) aimCone(c.sys, c.cone, c.world ? mat3Mul(r, inst.spins.turn) : coneTurn(r, flat, inst.spins.turn));
        }
        const rig = inst.rig;
        if (rig && inst.aims.length) aimWorld(inst.aims, (n) => rig.reshape(n, 2)?.turn);
        if (rig && inst.frames.length) {
            let pose: ReturnType<MeshRig["player"]["pose"]> | null = null;
            turnFrames(
                inst.frames,
                (n) => rig.spin(n),
                (n) => rig.reshape(n, 2)?.turn,
                (n) => {
                    pose ??= rig.player.pose();
                    const [now, rest] = [pose.nodes[n]?.scale, rig.data.nodes[n]?.scale];
                    return now && rest ? [now, rest] : null;
                },
            );
        }
        if (rig && inst.views.length) {
            const pose = rig.player.pose();
            for (const v of inst.views) {
                const [now, rest] = [pose.nodes[v.node]?.scale, rig.data.nodes[v.node]?.scale];
                v.sys.viewScale = now && rest ? viewScaleNow(now, rest) : null;
            }
        }
        if (inst.tinted && posed) {
            const systems = this.systemsAt(inst) as unknown as TintedSystem[];
            const now = new Set<string>();
            for (const p of posed) {
                if (p.to) continue;
                const amount = p.key === "_Amount";
                for (const i of p.sys) {
                    const s = systems[i];
                    if (!s) continue;
                    if (p.key === MAIN_ST) {
                        s.storyST = p.value;
                        continue;
                    }
                    if (amount) {
                        if (s.ram && s.ram.kind !== "dissolveCd") s.ram.amountCurve = [[0, p.value[0] ?? p.rest[0] ?? 0]];
                    } else if (s.ram) {
                        // A Ram program draws its `_MainColor` as a uniform of its own, not through the emitter colour.
                        s.ram.mainColorCurve = [[0, ...ramMainColor(s.ram, p.rest, p.value)] as ColorKeys[number]];
                    } else s.colorCurve = [[0, ...systemTint(p.rest, p.value, s.tint)]];
                    now.add(`${i}|${amount ? 1 : 0}`);
                    if (p.trail && s.trail) {
                        trailClip(s.trail, amount, p.value);
                        now.add(`${i}|${amount ? 1 : 0}|1`);
                    }
                }
            }
            for (const k of inst.tinted) {
                const [i, amount, trail] = k.split("|").map(Number);
                const s = systems[i];
                if (now.has(k) || !s) continue;
                if (trail) {
                    if (s.trail) trailClip(s.trail, amount === 1, null);
                    continue;
                }
                if (amount) {
                    if (s.ram) s.ram.amountCurve = null;
                } else if (s.ram) s.ram.mainColorCurve = null;
                else s.colorCurve = null;
            }
            inst.tinted = now;
        }
        if (rig) placeEmitters(this.liveSystems(inst), rig, cueRootTurn(inst.effect), [inst.pose[0] / inst.pose[2], -inst.pose[1] / inst.pose[2]]);
        for (const l of this.liveSets(inst)) l.update(dt, inst.follow?.find, inst.follow?.rest);
    }

    private gate(inst: Instance, rig: MeshRig, dt: number): void {
        for (const set of inst.sets) {
            const on = gateOn(set, (n) => rig.nodeActive(n));
            if (on === set.on) continue;
            set.on = on;
            if (!on) {
                set.live?.destroy();
                this.unseat(inst, set.live);
                set.live = null;
                this.prepare(inst, set);
                continue;
            }
            set.since = inst.sim - dt;
            if (set.parked) {
                this.activate(inst, set, set.parked);
                set.parked = null;
            }
            this.prepare(inst, set);
        }
    }

    /** One that switched on meanwhile starts late by the time it missed. */
    private prepare(inst: Instance, set: GateSet): void {
        if (set.loading || set.parked) return;
        set.loading = true;
        const base = effectTextureBase(this.opts.resolveUrl(inst.effect.url));
        loadParticles(set.blob, base, "", null, false, inst.abort.signal, false)
            .then((got) => {
                set.loading = false;
                if (!got) return;
                if (this.instances.get(inst.effect.seq) !== inst) {
                    got.destroy();
                    return;
                }
                if (set.on && !set.live) {
                    this.activate(inst, got, set);
                    for (let k = simSteps(inst.sim - set.since); k > 0; k--) got.update(SIM_STEP, inst.follow?.find, inst.follow?.rest);
                    this.prepare(inst, set);
                } else set.parked = got;
            })
            .catch(() => {
                set.loading = false;
            });
    }

    private activate(inst: Instance, a: GateSet | ILoadedParticles, b: GateSet | ILoadedParticles): void {
        const set = ("idx" in a ? a : b) as GateSet;
        const got = ("idx" in a ? b : a) as ILoadedParticles;
        set.live = got;
        this.mount(inst, got, set.idx);
        // An Animator fade (type 4) only sets `End`: what its clip switches on plays.
        if ((inst.leaving?.plan.kind === "liveOut" && !inst.leaving.plan.animator) || inst.showing?.plan.kind === "emitOff")
            for (const s of got.data.systems) {
                s.looping = false;
                s.duration = 0;
            }
        const sh = inst.showing;
        // Capped before its first step: the fade's own step ran earlier in this frame.
        if (sh?.plan.kind === "maxParticles") for (const [k, s] of got.data.systems.entries()) s.maxParticles = fadedInMaxParticles(sh.maxParticles[set.idx[k]], sh.t, sh.plan.sec);
        if (inst.follow) got.update(0, inst.follow.find, inst.follow.rest);
        this.restage(inst);
        this.arrange();
    }

    private liveSets(inst: Instance): ILoadedParticles[] {
        const out: ILoadedParticles[] = inst.loaded ? [inst.loaded] : [];
        for (const set of inst.sets) if (set.live) out.push(set.live);
        return out;
    }

    private liveSystems(inst: Instance): IParticleSystemData[] {
        return this.liveSets(inst).flatMap((l) => l.data.systems);
    }

    private liveAt(inst: Instance): [number, IParticleSystemData][] {
        const out: [number, IParticleSystemData][] = [];
        if (inst.loaded) for (const [k, s] of inst.loaded.data.systems.entries()) out.push([inst.mainIdx[k], s]);
        for (const set of inst.sets) if (set.live) for (const [k, s] of set.live.data.systems.entries()) out.push([set.idx[k], s]);
        return out;
    }

    private systemsAt(inst: Instance): IParticleSystemData[] {
        const out = [...inst.systems];
        if (inst.loaded)
            inst.mainIdx.forEach((at, k) => {
                const s = inst.loaded?.data.systems[k];
                if (s) out[at] = s;
            });
        for (const set of inst.sets)
            if (set.live)
                set.idx.forEach((at, k) => {
                    const s = set.live?.data.systems[k];
                    if (s) out[at] = s;
                });
        return out;
    }

    private restage(inst: Instance): void {
        const live = this.liveSystems(inst);
        const anim = inst.rig?.data ?? null;
        inst.spins = inst.follow && anim ? nodeSpins(live as unknown as CueSystem[], anim, cueRootTurn(inst.effect)) : null;
        inst.aims = inst.follow ? worldAims(live as SysJson[]) : [];
        inst.frames = inst.follow ? frameTurns(live as SysJson[]) : [];
        inst.views = inst.follow ? viewQuads(live as SysJson[]) : [];
    }

    private fail(seq: number, url: string): void {
        fxCounters.failures += 1;
        this.failed.add(url);
        this.remove(seq);
        this.settleOrRun();
    }

    private place(inst: Instance): void {
        const { root, effect, header } = inst;
        const ortho = header.cameraOrthoSize && header.cameraOrthoSize > 0 ? header.cameraOrthoSize : AVG_ORTHO;
        const [x, y] = effect.anchor ? anchorOffset(effect.anchor, header.roots?.[0]?.posPx ?? [0, 0], inst.moveDone ? Number.POSITIVE_INFINITY : inst.age) : effectOffset(effect, inst.moveDone ? Number.POSITIVE_INFINITY : inst.age - (effect.delay ?? 0));
        inst.pose = [x, -y, AVG_ORTHO / ortho];
        for (const c of [root, ...inst.seats.map((s) => s.box)]) {
            c.scale.set(inst.pose[2]);
            c.position.set(x, -y);
        }
        rootWorld(this.liveSystems(inst), inst.pose);
    }

    private leave(inst: Instance): void {
        const gone = inst.effect.gone;
        if (!gone) return;
        const plan = fadeOutPlan(inst.header.fadeType, gone, inst.effect.fadeShown === true);
        if (plan.kind === "stay") {
            inst.stranded = true;
            return;
        }
        this.endShow(inst);
        if (plan.kind === "cut" || this.opts.reducedMotion) {
            this.depart(inst.effect.seq);
            return;
        }
        if (plan.kind === "liveOut" && plan.animator) {
            this.hideAnimator(inst, plan);
            return;
        }
        const systems = this.liveSystems(inst);
        if (!inst.loaded && !inst.sets.length) {
            this.depart(inst.effect.seq);
            return;
        }
        if (plan.kind === "liveOut") {
            // Emission off: the runtime reads both live each frame, and neither is read again once a particle is spawned.
            for (const s of systems) {
                s.looping = false;
                s.duration = 0;
            }
            const limit = Math.min(LIVE_OUT_CAP_SEC, Math.max(0, ...systems.map((s) => scalarMax(s.lifetime))));
            inst.leaving = { plan, t: 0, limit, originals: [], seen: false };
            return;
        }
        inst.leaving = { plan, t: 0, limit: plan.sec, originals: inst.systems.map((s) => s.maxParticles), seen: false };
    }

    /** `_ProcessAnimatorHide`: `SetBool("End")`, the speed from the current state's length when the fade is over `MathUtil.GT`'s epsilon, then a wait for `destroy`; emission is left alone. */
    private hideAnimator(inst: Instance, plan: Extract<FadeOutPlan, { kind: "liveOut" }>): void {
        const player = inst.rig?.data.animators.length ? inst.rig.player : null;
        if (!player || !player.hasParam("End")) fxCounters.animatorFallbacks += 1;
        if (!player) {
            inst.stranded = true;
            return;
        }
        const length = player.currentLength();
        player.setBool("End", true);
        if (Math.fround(plan.sec) > GT_EPSILON) player.setSpeed(Math.fround(length / Math.fround(plan.sec)));
        if (!player.hasState("destroy")) {
            inst.stranded = true;
            return;
        }
        inst.leaving = { plan, t: 0, limit: Number.POSITIVE_INFINITY, originals: [], seen: false };
    }

    private depart(seq: number): void {
        this.remove(seq);
        this.departed.add(seq);
    }

    private remove(seq: number): void {
        const inst = this.instances.get(seq);
        if (!inst) return;
        this.instances.delete(seq);
        // Aborting a settled load would leave a DOMException, holding this stage in its stack, on the signal the emitters close over.
        if (inst.loaded) inst.loaded.destroy();
        else if (!inst.rig && !inst.sets.length) inst.abort.abort();
        for (const set of inst.sets) {
            set.live?.destroy();
            set.parked?.destroy();
            set.live = set.parked = null;
            URL.revokeObjectURL(set.blob);
        }
        inst.rig?.destroy();
        for (const s of inst.seats) s.box.destroy();
        inst.root.destroy({ children: true });
    }

    private settleOrRun(): void {
        if (this.instances.size === 0) {
            this.teardown();
            return;
        }
        if (this.opts.reducedMotion) {
            this.render();
            return;
        }
        if (!this.raf && !this.lost) {
            this.last = performance.now();
            this.raf = this.surface.frame(this.tick);
        }
    }

    private readonly tick = (now: number) => {
        this.raf = 0;
        if (!this.scene || this.lost) return;
        const dt = Math.min((now - this.last) / 1000, 0.1);
        this.last = now;
        this.clock += dt;
        if (this.clock >= this.nextLanding) this.reconcile(this.resolve(this.listed), false);
        for (const [seq, inst] of [...this.instances]) {
            const loaded = inst.loaded ?? inst.sets[0]?.live ?? inst.sets[0]?.parked ?? null;
            const rig = inst.rig;
            // A step before the load settles would latch the emitters onto no follow for good.
            if (!inst.ready) continue;
            if (!loaded && !inst.post && !rig) continue;
            inst.age += dt;
            const shot = inst.effect.shot;
            if (shot) {
                const t = inst.age - shot.delay;
                if (t <= 0) continue;
                if (t >= inst.end) {
                    this.remove(seq);
                    this.shotsDone.set(seq, shot.held === true);
                    continue;
                }
                inst.root.alpha = 1;
                if (inst.effect.move) this.place(inst);
                this.paced(inst, Math.min(dt, t));
                continue;
            }
            if (!loaded && !rig) continue;
            const t = inst.age - (inst.effect.delay ?? 0);
            if (t <= 0) continue;
            if (inst.root.alpha === 0) {
                inst.root.alpha = 1;
                this.show(inst);
            }
            if ((inst.effect.move || inst.effect.anchor) && !inst.moveDone) this.place(inst);
            this.showStep(inst, Math.min(dt, t));
            const leaving = inst.leaving;
            if (leaving) {
                leaving.t += dt;
                if (leaving.plan.kind === "liveOut" && leaving.plan.animator) {
                    // The wait is checked after the scripts' Update and before the Animator; the next Update destroys the item before that frame draws.
                    if (leaving.seen) {
                        this.depart(seq);
                        continue;
                    }
                    leaving.seen = rig?.player.stateName() === "destroy";
                } else if (leaving.t >= leaving.limit || leaving.t >= LIVE_OUT_CAP_SEC) {
                    this.depart(seq);
                    continue;
                }
                if (leaving.plan.kind === "maxParticles" && loaded) {
                    const systems = this.systemsAt(inst);
                    for (let i = 0; i < systems.length; i++) systems[i].maxParticles = fadedMaxParticles(leaving.originals[i], leaving.t, leaving.limit);
                }
            }
            this.paced(inst, Math.min(dt, t));
        }
        if (this.instances.size === 0) {
            this.teardown();
            return;
        }
        this.render();
        // A held pose (a closed eye's blur at its resting weight) needs no frames until the scene changes.
        if (this.nextLanding === Number.POSITIVE_INFINITY && [...this.instances.values()].every((i) => this.still(i))) return;
        this.raf = this.surface.frame(this.tick);
    };

    private still(inst: Instance): boolean {
        if (!inst.ready || inst.leaving || inst.showing || inst.effect.shot || inst.loaded || inst.sets.length) return false;
        if ((inst.effect.move || inst.effect.anchor) && !inst.moveDone) return false;
        if (inst.rig && !inst.rig.player.settled()) return false;
        const clip = inst.post?.clip;
        return !clip || (!clip.loop && inst.age >= (clip.length ?? clip.keys.at(-1)?.[0] ?? 0));
    }

    private render(): void {
        if (!this.scene) return;
        this.host.dataset.storyFxLive = String(this.instances.size);
        for (const inst of this.instances.values()) for (const s of inst.seats) s.box.alpha = inst.root.alpha;
        this.blur();
        this.surface.present();
    }

    /** The newest post rig's blur, for the stage to draw over the scene camera's layers; reduced motion holds the clip's start. */
    private blur(): void {
        let top: Instance | null = null;
        for (const inst of this.instances.values()) if (inst.post && (!top || inst.effect.seq > top.effect.seq)) top = inst;
        const t = top ? top.age - (top.effect.shot?.delay ?? 0) : 0;
        const b = top?.post && t >= 0 ? blurParams(top.post, postWeightAt(top.post, this.opts.reducedMotion ? 0 : t)) : null;
        postBlurs.set(this, b && top ? { ...b, seq: top.effect.seq } : null);
    }
}
