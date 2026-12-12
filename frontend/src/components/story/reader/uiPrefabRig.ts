/** Draws a `[ui].json` prefab's Images as quads on a Pixi stage, posed from one clip at a given time. */
import * as PIXI from "pixi.js";
import { ensureAdditiveSpriteBoost, type FindBone, type ILoadedParticles, type IParticlesData, loadParticles, type MMScalar, mapCurve, type RestBone } from "#/components/operators/detail/impl/components/dynillust/particles";
import { laneInverse } from "#/components/operators/detail/impl/components/dynillust/uiLaneModules";
import { effectTextureBase } from "#/lib/story/bgeffect";
import { localXY } from "#/lib/story/rectTransform";
import { chainRows, type LocalTrs } from "#/lib/story/transformLaw";
import { type Affine, apply, ClipPlayer, canvasByte, graphicQuads, type KvPlace, layoutUi, type NodePose, type Placed, poseAt, type Rect, RectMemory, type UiDoc, type UiGraphic, type UiMaterial } from "#/lib/story/uiPrefab";
import { subsetData } from "./effectStage";
import { CANVAS_SCALE } from "./lawNeeds";
import { noteHeld, silenceUnprovided } from "./storyNeeds";
import { UiSkeletonDraw } from "./uiPrefabSkeleton";
import { UI_ADVANCE_BLEND_FRAG, UI_ALPHA_BLEND_FRAG, UI_DEFAULT_FRAG, UI_DISTURB_CUSTOM_FRAG, UI_DISTURB_CUSTOM_VERT, UI_DISTURB_DISSOLVE_FRAG, UI_FX_COMMON_FRAG, UI_PROGRAM_VERT } from "./uiShaders";

/** Reduced motion draws one frame this far into the simulation, as the effect stage does. */
const SETTLE_SEC = 2;
const STEP_SEC = 1 / 60;
/** A clock jump longer than this is not replayed in full. */
const CATCH_UP_SEC = 10;

export type EmitterState = "off" | "paused" | "on";

/** Pixi matrix taking the runtime's Y-down node px to stage pixels, through the node's root-space `world` and `toScreen`. */
export function emitterMatrix(world: Affine, toScreen: (x: number, y: number) => [number, number]): [number, number, number, number, number, number] {
    const [ox, oy] = toScreen(0, 0);
    const [ax, ay] = toScreen(1, 0);
    const [bx, by] = toScreen(0, 1);
    const ex = [ax - ox, ay - oy];
    const ey = [bx - ox, by - oy];
    const [a, b, c, d, tx, ty] = world;
    return [ex[0] * a + ey[0] * b, ex[1] * a + ey[1] * b, -(ex[0] * c + ey[0] * d), -(ex[1] * c + ey[1] * d), ox + ex[0] * tx + ey[0] * ty, oy + ex[1] * tx + ey[1] * ty];
}

const PAUSE_ALPHA = Math.fround(1e-5);

/** `UIParticleRenderer.UpdateMesh` skips the frame, simulation and emission with it, while the inherited alpha's magnitude is at most single-precision 1e-5 (NaN does not skip) or the lossy scale is degenerate; an inactive node stops. */
export function emitterState(p: Placed, scaled = true): EmitterState {
    if (!p.visible) return "off";
    return Math.abs(p.alpha) <= PAUSE_ALPHA || !scaled ? "paused" : "on";
}

export function lossyScale(doc: UiDoc, pose: readonly NodePose[], node: number): [number, number, number] {
    const f = Math.fround;
    const s: [number, number, number] = [1, 1, 1];
    for (let n: number | null = node; n !== null && doc.nodes[n]; n = doc.nodes[n].parent ?? null) {
        const sc = pose[n]?.scale ?? doc.nodes[n].scale;
        for (let k = 0; k < 3; k++) s[k] = f(s[k] * f(sc[k]));
    }
    return [f(s[0] * CANVAS_SCALE), f(s[1] * CANVAS_SCALE), f(s[2] * CANVAS_SCALE)];
}

export function scaleDraws(lossy: readonly number[], scale3D: readonly number[]): boolean {
    const f = Math.fround;
    const [x, y, z] = [0, 1, 2].map((k) => f(f(lossy[k]) * f(scale3D[k])));
    const p = f(z * f(x * y));
    return p > 0 || p < 0;
}

/** The index after which a node's subtree has drawn: the client parents a UIParticle's renderers last under it. */
export function subtreeEnd(doc: UiDoc, node: number): number {
    let end = node;
    for (let k = node + 1; k < doc.nodes.length; k++) {
        let up = doc.nodes[k].parent;
        while (up !== null && up !== node) up = doc.nodes[up]?.parent ?? null;
        if (up === node) end = k;
    }
    return end;
}

/** Each system's gate: the deepest node from its own up to (not including) the UIParticle that a clip switches or that starts inactive. Unity stops and clears a system whose chain goes inactive and replays it on awake when it comes back. */
export function systemGates(doc: UiDoc, uip: number, owners: readonly (number | undefined)[]): (number | null)[] {
    const switched = new Set<number>();
    for (const c of doc.clips) for (const t of c.tracks) if (t.prop === "active") switched.add(t.node);
    return owners.map((n) => {
        for (let k = n ?? null; k !== null && k !== uip; k = doc.nodes[k]?.parent ?? null) if (switched.has(k) || !doc.nodes[k]?.active) return k;
        return null;
    });
}

/** Snapped to device pixels as Unity's per-pixel `UnityGet2DClipping` keeps pixel centres, so the scissor's own rounding moves nothing. */
/** The client's camera spans 12.8 world units across the screen; `UnityGet2DClipping`'s pixel term is in those units while the clip rect is in canvas units. */
const VIEW_HALF_WIDTH = 6.4;

/** `vs_TEXCOORD2.zw` of the `UNITY_UI_CLIP_RECT` vertex programs: 0.25 / (0.25 softness + |w / (P x screen)|), screen in device pixels. */
export function clipRamp(soft: readonly [number, number], deviceWidth: number): [number, number] {
    const px = VIEW_HALF_WIDTH / Math.max(1, deviceWidth);
    return [0.25 / (0.25 * soft[0] + px), 0.25 / (0.25 * soft[1] + px)];
}

export function clipFrame(clip: readonly [number, number, number, number], toScreen: (x: number, y: number) => [number, number], resolution: number): [number, number, number, number] {
    if (clip[2] <= clip[0] || clip[3] <= clip[1]) return [0, 0, 0, 0];
    const [ax, ay] = toScreen(clip[0], clip[1]);
    const [bx, by] = toScreen(clip[2], clip[3]);
    const first = (v: number) => Math.ceil(v * resolution - 0.5) / resolution;
    const end = (v: number) => (Math.floor(v * resolution - 0.5) + 1) / resolution;
    const x0 = first(Math.min(ax, bx));
    const y0 = first(Math.min(ay, by));
    return [x0, y0, end(Math.max(ax, bx)) - x0, end(Math.max(ay, by)) - y0];
}

type UiSystem = IParticlesData["systems"][number] & { uiNode?: number };

const FOLLOW_BONE = "\u0000uiparticle";
let followRest: RestBone | null = null;
const restOfFollow = (): RestBone => (followRest ??= new Map([[FOLLOW_BONE, new PIXI.Matrix()]]));

export function followsInWorld(systems: readonly IParticlesData["systems"][number][]): boolean {
    return systems.length > 0 && systems.every((s) => s.simulationSpace === "world" && s.pos[0] === 0 && s.pos[1] === 0 && (s.rot ?? 0) === 0);
}

function scaled(m: MMScalar, k: number): MMScalar {
    if (m.mode === "const") return { mode: "const", v: m.v * k };
    if (m.mode === "range") return { mode: "range", min: m.min * k, max: m.max * k };
    const curve = (c: Extract<MMScalar, { mode: "curve" }>["curve"]) => mapCurve(c, (v) => v * k);
    return m.mode === "curve" ? { mode: "curve", curve: curve(m.curve) } : { mode: "rangeCurve", min: curve(m.min), max: curve(m.max) };
}

export const UI_WORLD_SCALE_NEED = "uiWorldScale";

/** `rateOverDistance` counts world units, 100 canvas units each; the export gives it per node px at one canvas unit per px. A counted system (`emitLaw` with `emitterUnit`) keeps it: its law reads the node's world place, not node px, and it steps births back in node px at `emitterUnit / k` a world unit. */
export function distanceRated(data: IParticlesData, k: number): IParticlesData {
    return {
        ...data,
        systems: data.systems.map((s) => {
            if (s.emitLaw && s.emitterUnit) return { ...s, emitterPx: s.emitterUnit / k, ...(s.uiWorldDepth && k !== 1 ? { storyNeeds: [...((s as { storyNeeds?: string[] }).storyNeeds ?? []), UI_WORLD_SCALE_NEED] } : {}) };
            return s.rateOverDistance ? { ...s, rateOverDistance: scaled(s.rateOverDistance, k) } : s;
        }),
    };
}

export function canvasUnitsPerPx(doc: UiDoc, node: number, rootScale: readonly [number, number] | null = null): number | null {
    let k = 1;
    for (let n: number | null = node; n !== null; n = doc.nodes[n]?.parent ?? null) {
        const sc = doc.nodes[n]?.scale ?? [1, 1, 1];
        const [sx, sy] = doc.nodes[n]?.parent === null && rootScale !== null ? rootScale : [sc[0], sc[1]];
        if (Math.abs(Math.abs(sx) - Math.abs(sy)) > 1e-9) return null;
        k *= Math.abs(sx);
    }
    return k;
}

export function followMatrix(ref: Affine, now: Affine): PIXI.Matrix {
    const [a, b, c, d, tx, ty] = ref;
    const det = a * d - b * c;
    const i: Affine = [d / det, -b / det, -c / det, a / det, (c * ty - d * tx) / det, (b * tx - a * ty) / det];
    const m: Affine = [i[0] * now[0] + i[2] * now[1], i[1] * now[0] + i[3] * now[1], i[0] * now[2] + i[2] * now[3], i[1] * now[2] + i[3] * now[3], i[0] * now[4] + i[2] * now[5] + i[4], i[1] * now[4] + i[3] * now[5] + i[5]];
    return new PIXI.Matrix(m[0], -m[1], -m[2], m[3], m[4], -m[5]);
}

const LANE_CANVAS: LocalTrs = { pos: [0, 0, 90], rot: [0, 0, 0, 1], scale: [CANVAS_SCALE, CANVAS_SCALE, CANVAS_SCALE] };

export function laneRow(doc: UiDoc, pose: readonly NodePose[], node: number): number[] | null {
    const chain: LocalTrs[] = [];
    for (let n: number | null = node; n !== null && doc.nodes[n]; n = doc.nodes[n].parent ?? null) chain.push({ pos: [0, 0, pose[n]?.z ?? doc.nodes[n].z ?? 0], rot: pose[n]?.rot ?? doc.nodes[n].rot, scale: pose[n]?.scale ?? doc.nodes[n].scale });
    const m = chainRows([...chain, LANE_CANVAS]);
    return m[8] === 0 && m[9] === 0 ? [m[10], m[11]] : null;
}

const box = (r: Rect): [number, number, number, number] => [Math.fround(r.x), Math.fround(r.y), Math.fround(r.w), Math.fround(r.h)];

/** The root's place and scale when no holder places it: its own layout in the parent rect. */
export function restRoot(pose: readonly NodePose[], parent: Rect): KvPlace {
    const [x, y] = localXY(box(parent), pose[0]);
    return { pos: [x, y, pose[0].z ?? 0], scale: [...pose[0].scale] };
}

/** A UI system's world position: its offset under its UIParticle `uip`, then the chain from there up, the root at `root`, under the canvas; null unless its node is a child of the UIParticle (the offset is then its local position). */
export function systemWorld(doc: UiDoc, pose: readonly NodePose[], placed: readonly Placed[], uip: number, node: number, off: readonly number[], root: KvPlace): number[] | null {
    if (doc.nodes[node]?.parent !== uip) return null;
    const chain: LocalTrs[] = [{ pos: [off[0], off[1], pose[node]?.z ?? doc.nodes[node].z ?? 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }];
    for (let n: number | null = uip; n !== null && doc.nodes[n]; n = doc.nodes[n].parent ?? null) {
        const up = doc.nodes[n].parent;
        if (up === null) chain.push({ pos: root.pos, rot: pose[n].rot, scale: root.scale });
        else chain.push({ pos: [...localXY(box(placed[up].rect), pose[n]), pose[n].z ?? doc.nodes[n].z ?? 0], rot: pose[n].rot, scale: pose[n].scale });
    }
    const m = chainRows([...chain, LANE_CANVAS]);
    return [m[3], m[7], m[11]];
}

const compose = (p: Affine, q: Affine): Affine => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];

function invert(m: Affine): Affine {
    const [a, b, c, d, tx, ty] = m;
    const det = a * d - b * c;
    return [d / det, -b / det, -c / det, a / det, (c * ty - d * tx) / det, (b * tx - a * ty) / det];
}

/** A UI system's node for the stretched bake: its world matrix (column-major) from its offset under the UIParticle `uip` up the chain to the canvas, the root at `root`; its lossy scale (the scales up the chain, then the canvas'); and the 2D map from world x, y to the UIParticle's px, y down, in the rig's own root space. Null when the chain turns or the node is not the UIParticle's child. */
export function stretchFrame(doc: UiDoc, pose: readonly NodePose[], placed: readonly Placed[], uip: number, node: number, off: readonly number[], root: KvPlace): { l2w: number[]; lossy: number[]; toPx: number[] } | null {
    if (doc.nodes[node]?.parent !== uip) return null;
    const chain: LocalTrs[] = [{ pos: [off[0], off[1], pose[node]?.z ?? doc.nodes[node].z ?? 0], rot: pose[node].rot, scale: pose[node].scale }];
    for (let n: number | null = uip; n !== null && doc.nodes[n]; n = doc.nodes[n].parent ?? null) {
        const up = doc.nodes[n].parent;
        if (up === null) chain.push({ pos: root.pos, rot: pose[n].rot, scale: root.scale });
        else chain.push({ pos: [...localXY(box(placed[up].rect), pose[n]), pose[n].z ?? doc.nodes[n].z ?? 0], rot: pose[n].rot, scale: pose[n].scale });
    }
    if (chain.some((t) => t.rot[0] !== 0 || t.rot[1] !== 0 || t.rot[2] !== 0)) return null;
    const f = Math.fround;
    const m = chainRows([...chain, LANE_CANVAS]);
    const lossy = [0, 1, 2].map((k) => f(chain.reduce((s, t) => f(s * f(t.scale[k])), 1) * CANVAS_SCALE));
    const unplace: Affine = [100 / root.scale[0], 0, 0, 100 / root.scale[1], -root.pos[0] / root.scale[0], -root.pos[1] / root.scale[1]];
    const local = compose(invert(placed[uip].world), compose(placed[0].world, unplace));
    return { l2w: [m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, m[3], m[7], m[11], 1], lossy, toPx: [local[0], -local[1], local[2], -local[3], local[4], -local[5]] };
}

export function restActive(doc: UiDoc, node: number): boolean {
    for (let n: number | null = node; n !== null && doc.nodes[n]; n = doc.nodes[n].parent ?? null) if (!doc.nodes[n].active) return false;
    return true;
}

/** Whether a node's chain in the frame's pose turns nothing and its lossy scale under the canvas is exactly one on every axis: its local axes are then the bake camera's, unit for unit. */
export function cameraFrame(doc: UiDoc, pose: readonly NodePose[], node: number): boolean {
    for (let n: number | null = node; n !== null && doc.nodes[n]; n = doc.nodes[n].parent ?? null) {
        const r = pose[n]?.rot ?? doc.nodes[n].rot;
        if (r[0] !== 0 || r[1] !== 0 || r[2] !== 0) return false;
    }
    return lossyScale(doc, pose, node).every((s) => s === 1);
}

/** A run of systems the prefab draws through its own port of their material. */
export interface ShadedSpec {
    /** Systems with equal keys share one material and draw as one mesh when adjacent in the list. */
    key: string;
    shader: () => PIXI.Shader;
    blendMode: PIXI.BLEND_MODES;
}

/** Each built system's container, keyed by its index in the full set (`idx` maps a subset's index back), while the loader still holds them in `foreground`; null when the runtime seated any elsewhere. */
export function systemContainers(l: ILoadedParticles, idx: readonly number[] | null): Map<number, PIXI.Container> | null {
    const dropped = new Set(l.drops().map((d) => d.sys));
    const built = l.data.systems.map((_, i) => i).filter((i) => !dropped.has(i));
    const elsewhere = l.hazeBehind.children.length + l.background.children.length + l.backdropWashes.reduce((n, c) => n + c.children.length, 0);
    if (elsewhere !== 0 || l.foreground.children.length !== built.length) return null;
    return new Map(built.map((b, k) => [idx ? idx[b] : b, l.foreground.children[k] as PIXI.Container]));
}

const VERT_FLOATS = 8;
const VERT_BYTES = VERT_FLOATS * 4;

const QUAD_TRIANGLES = [new Uint16Array([0, 1, 2]), new Uint16Array([2, 3, 0])];
export const STRETCH_UV = [1, 1, 1, 0, 0, 0, 0, 1];

export interface SystemTriangle {
    sprite: PIXI.Sprite;
    corners: ArrayLike<number>;
}

/** The triangles a system's container draws, in order, as three of a sprite's corners in Pixi's vertex order. A UI system the bake sorts seats a triangle layer whose halves (each derived from its particle's sprite, its corners as indices) are in the bake's written order; any other draws its billboards whole in child order, cut on the 0-2 diagonal. */
export function systemTriangles(c: PIXI.Container): SystemTriangle[] {
    const layer = c.children.find((ch) => "halves" in ch) as (PIXI.Container & { halves: (PIXI.Sprite & { indices: Uint16Array })[] }) | undefined;
    if (layer) return layer.halves.map((h) => ({ sprite: Object.getPrototypeOf(h) as PIXI.Sprite, corners: h.indices }));
    return c.children.flatMap((ch) => (ch instanceof PIXI.Sprite ? QUAD_TRIANGLES.map((corners) => ({ sprite: ch, corners })) : []));
}

/** A run of more vertices than this takes 32-bit indices: a 16-bit index wraps. */
const MAX_SHORT_INDEX_VERTS = 65_535;

/** The runtime's live billboards of some systems, redrawn as one mesh through the prefab's material port: their sheet cells on a white texture carry Unity's texcoord0, their tint and alpha the vertex colour. */
export class ShadedGroup {
    readonly mesh: PIXI.Mesh<PIXI.Shader>;
    private readonly geo = new PIXI.Geometry();
    /** Position, texcoord and colour interleaved, so a frame uploads one buffer. */
    private readonly verts = new PIXI.Buffer(new Float32Array(0) as unknown as PIXI.IArrayBuffer, false);
    private readonly root = new PIXI.Buffer(new Float32Array(0) as unknown as PIXI.IArrayBuffer, false);
    private readonly index = new PIXI.Buffer(new Uint16Array(0) as unknown as PIXI.IArrayBuffer, false, true);
    private cap = 0;
    private readonly pt = new PIXI.Point();
    readonly key: string;

    constructor(spec: ShadedSpec) {
        this.key = `${spec.key}|${spec.blendMode}`;
        this.geo.addAttribute("aVertexPosition", this.verts, 2, false, PIXI.TYPES.FLOAT, VERT_BYTES, 0);
        this.geo.addAttribute("aUV", this.verts, 2, false, PIXI.TYPES.FLOAT, VERT_BYTES, 8);
        this.geo.addAttribute("aColor", this.verts, 4, false, PIXI.TYPES.FLOAT, VERT_BYTES, 16);
        this.geo.addAttribute("aRoot", this.root, 2);
        this.geo.addIndex(this.index);
        this.mesh = new PIXI.Mesh(this.geo, spec.shader());
        this.mesh.blendMode = spec.blendMode;
        this.mesh.visible = false;
    }

    private grow(n: number): void {
        if (n <= this.cap) return;
        let cap = Math.max(16, this.cap);
        while (cap < n) cap *= 2;
        this.cap = cap;
        this.verts.update(new Float32Array(cap * 4 * VERT_FLOATS) as unknown as PIXI.IArrayBuffer);
        this.root.update(new Float32Array(cap * 8) as unknown as PIXI.IArrayBuffer);
        this.index.update(new Uint16Array(cap * 6) as unknown as PIXI.IArrayBuffer);
    }

    /** The containers' visible billboards in their draw order, in the mesh parent's space; `alpha` is the inherited CanvasGroup alpha; the quads of containers in `along` are stretched, their Pixi corners the bake's B, C, D, A. Call after the transforms are current. */
    fill(containers: readonly PIXI.Container[], alpha: number, time: number, along: ReadonlySet<PIXI.Container> = new Set()): void {
        const parent = this.mesh.parent;
        if (!parent) return;
        const sprites: PIXI.Sprite[] = [];
        const seat = new Map<PIXI.Sprite, number>();
        const stretched = new Set<PIXI.Sprite>();
        const corners: number[] = [];
        for (const c of containers) {
            c.renderable = false;
            for (const t of systemTriangles(c)) {
                if (!t.sprite.visible || !t.sprite.renderable) continue;
                let q = seat.get(t.sprite);
                if (q === undefined) {
                    q = sprites.push(t.sprite) - 1;
                    seat.set(t.sprite, q);
                    if (along.has(c)) stretched.add(t.sprite);
                }
                for (let k = 0; k < 3; k++) corners.push(q * 4 + t.corners[k]);
            }
        }
        this.grow(Math.max(sprites.length, Math.ceil(corners.length / 6)));
        const wide = sprites.length * 4 > MAX_SHORT_INDEX_VERTS;
        if (this.index.data instanceof Uint32Array !== wide) {
            this.index.update((wide ? new Uint32Array(this.cap * 6) : new Uint16Array(this.cap * 6)) as unknown as PIXI.IArrayBuffer);
        }
        (this.index.data as unknown as Uint16Array | Uint32Array).set(corners);
        this.index.update();
        const out = this.verts.data as unknown as Float32Array;
        const inv = parent.worldTransform;
        sprites.forEach((s, q) => {
            s.calculateVertices();
            const v = (s as unknown as { vertexData: Float32Array }).vertexData;
            const uvs = s.texture._uvs.uvsFloat32;
            const bake = (s.texture as PIXI.Texture & { bakeUV?: Float32Array }).bakeUV;
            const tint = typeof s.tint === "number" ? s.tint : 0xffffff;
            const rgba = [((tint >> 16) & 255) / 255, ((tint >> 8) & 255) / 255, (tint & 255) / 255, canvasByte(color32Byte(s.alpha), alpha) / 255];
            const along = stretched.has(s);
            for (let k = 0; k < 4; k++) {
                inv.applyInverse(this.pt.set(v[2 * k], v[2 * k + 1]), this.pt);
                const o = (q * 4 + k) * VERT_FLOATS;
                out[o] = this.pt.x;
                out[o + 1] = this.pt.y;
                out[o + 2] = along ? STRETCH_UV[2 * k] : bake ? bake[2 * k] : uvs[2 * k];
                out[o + 3] = along ? STRETCH_UV[2 * k + 1] : bake ? bake[2 * k + 1] : 1 - uvs[2 * k + 1];
                out.set(rgba, o + 4);
            }
        });
        this.verts.update();
        this.mesh.size = corners.length;
        this.mesh.visible = corners.length > 0;
        this.mesh.shader.uniforms.uTime = time;
    }

    /** Drawn by the run's first mesh instead. */
    merged(containers: readonly PIXI.Container[]): void {
        for (const c of containers) c.renderable = false;
        this.mesh.visible = false;
    }

    destroy(): void {
        this.mesh.destroy();
        this.geo.destroy();
    }
}

export interface ShadedRun {
    group: ShadedGroup;
    containers: PIXI.Container[];
    alpha: number;
    along?: ReadonlySet<PIXI.Container>;
}

/** Fills each shaded run; runs that draw back to back under one parent with one material and alpha share the first run's mesh, quads in the same order, so the picture is that of separate draws. */
export function shadeRuns(runs: readonly ShadedRun[], time: number): void {
    const byParent = new Map<PIXI.Container | null, ShadedRun[]>();
    for (const r of runs) {
        const p = r.group.mesh.parent;
        byParent.set(p, [...(byParent.get(p) ?? []), r]);
    }
    for (const [parent, list] of byParent) {
        if (!parent) {
            for (const r of list) r.group.fill(r.containers, r.alpha, time, r.along);
            continue;
        }
        const at = new Map<PIXI.DisplayObject, ShadedRun>(list.map((r) => [r.group.mesh, r]));
        const quiet = new Set<PIXI.DisplayObject>(list.flatMap((r) => r.containers));
        let lead: ShadedRun | null = null;
        const flush = () => {
            lead?.group.fill(lead.containers, lead.alpha, time, lead.along);
            lead = null;
        };
        for (const ch of parent.children) {
            const r = at.get(ch);
            if (r && lead && lead.group.key === r.group.key && lead.alpha === r.alpha) {
                lead.containers = [...lead.containers, ...r.containers];
                lead.along = new Set([...(lead.along ?? []), ...(r.along ?? [])]);
                r.group.merged(r.containers);
            } else if (r) {
                flush();
                lead = { ...r };
            } else if (!quiet.has(ch) && ch.visible && ch.renderable) flush();
        }
        flush();
    }
}

/** One gate's share of a `UIParticle`'s systems: real time on the stage clock while shown, restarted when its gate comes back on. */
export class NodeEmitters {
    private live: ILoadedParticles | null = null;
    private last: number | null = null;
    private settled = false;
    private owed = 0;
    private hosted = false;
    private listed = false;
    private gone = false;
    private mounted: PIXI.DisplayObject[] = [];
    private readonly made = new Map<string, ShadedGroup>();
    private groups: { group: ShadedGroup; containers: PIXI.Container[]; along: ReadonlySet<PIXI.Container> }[] = [];

    private constructor(
        readonly node: number,
        private parked: ILoadedParticles | null,
        private readonly build: () => Promise<ILoadedParticles | null>,
        readonly holder: PIXI.Container,
        readonly gate: number | null = null,
        private readonly idx: readonly number[] | null = null,
        private readonly blob: string | null = null,
        private readonly shaded: ReadonlyMap<number, ShadedSpec> = new Map(),
        readonly world = false,
    ) {}

    private follow: PIXI.Matrix | null = null;
    private readonly findFollow: FindBone = (name) => (name === FOLLOW_BONE ? this.follow : null);

    static async load(node: number, url: string, signal: AbortSignal, shaded: ReadonlyMap<number, ShadedSpec> = new Map(), blobBase: string | null = null): Promise<NodeEmitters | null> {
        ensureAdditiveSpriteBoost();
        const build = () => loadParticles(url, blobBase ?? effectTextureBase(url), "", null, false, signal, false);
        const first = await build();
        if (!first && blobBase !== null) URL.revokeObjectURL(url);
        return first ? new NodeEmitters(node, first, build, new PIXI.Container(), null, null, blobBase === null ? null : url, shaded) : null;
    }

    /** The node's systems split by {@link systemGates}, sharing one holder in the UIParticle's list order. */
    static async loadGated(doc: UiDoc, node: number, url: string, signal: AbortSignal, shaded: ReadonlyMap<number, ShadedSpec> = new Map(), rootScale: readonly [number, number] | null = null): Promise<NodeEmitters[]> {
        const res = await fetch(url, { signal });
        if (!res.ok) return [];
        let data = (await res.json()) as IParticlesData;
        const world = followsInWorld(data.systems);
        if (data.systems.some((s) => s.simulationSpace === "world")) {
            const k = canvasUnitsPerPx(doc, node, rootScale);
            if (!world || k === null) {
                silenceUnprovided(data.systems);
                return [];
            }
            data = distanceRated(data, k);
        }
        const held = silenceUnprovided(data.systems) > 0;
        const gates = systemGates(
            doc,
            node,
            data.systems.map((s) => (s as UiSystem).uiNode),
        );
        if (!world && gates.every((g) => g === null)) {
            const one = await NodeEmitters.load(node, held ? URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" })) : url, signal, shaded, held ? effectTextureBase(url) : null);
            return one ? [one] : [];
        }
        ensureAdditiveSpriteBoost();
        const holder = new PIXI.Container();
        holder.sortableChildren = true;
        const sets = new Map<number | null, number[]>();
        for (const [i, g] of gates.entries()) sets.set(g, [...(sets.get(g) ?? []), i]);
        const base = effectTextureBase(url);
        const out: NodeEmitters[] = [];
        for (const [gate, idx] of sets) {
            const blob = URL.createObjectURL(new Blob([JSON.stringify(subsetData(data, idx))], { type: "application/json" }));
            const build = () => loadParticles(blob, base, "", null, false, signal, false);
            const first = await build();
            if (first) out.push(new NodeEmitters(node, first, build, holder, gate, idx, blob, shaded, world));
            else URL.revokeObjectURL(blob);
        }
        return out;
    }

    get running(): ILoadedParticles | null {
        return this.live;
    }

    /** Each system that reads its emitter's travel gets its world place this frame in px (`at`), and a set not yet started the place its UIParticle's Set stored (`set`). */
    places(at: (s: UiSystem) => number[] | null, set: (s: UiSystem) => number[] | null): void {
        for (const l of [this.live, this.parked])
            for (const s of (l?.data.systems ?? []) as UiSystem[]) {
                if (!s.emitterUnit || s.uiNode === undefined) continue;
                s.storyAt = at(s);
                if (l !== this.live) s.storySet = set(s);
            }
    }

    /** Each World law system sorted by world z gets the UIParticle frame its bodies are posed in this frame: px per world unit and the frame's world place (`world`, world units) in those px. */
    lawFrames(world: (s: UiSystem) => number[] | null): void {
        for (const l of [this.live, this.parked])
            for (const s of (l?.data.systems ?? []) as UiSystem[]) {
                if (!s.uiWorldDepth || s.uiNode === undefined) continue;
                const unit = s.emitterPx ?? s.emitterUnit;
                const w = unit === undefined ? null : world(s);
                s.storyLawUnit = w ? unit : undefined;
                s.storyLawRoot = w && unit !== undefined ? w.map((v) => v * unit) : null;
            }
    }

    laneRows(row: (node: number) => number[] | null): void {
        for (const l of [this.live, this.parked]) for (const s of l?.data.systems ?? []) if (s.uiLane && s.uiNode !== undefined) s.uiLane.row = row(s.uiNode);
    }

    /** Marks each stretched system whose node's chain is the bake's camera frame this frame, and hands a lane system its modules move (whose velocity lives in its particles, not in the container's frame) its node's matrices for the bake (`baked`); the others draw no quad and are counted held. */
    cameraFrames(framed: (node: number) => boolean, baked: (s: UiSystem) => UiSystem["uiStretch"] = () => null): void {
        for (const l of [this.live, this.parked])
            for (const [i, s] of (l?.data.systems ?? []).entries()) {
                if (s.renderMode !== "stretch" || s.uiNode === undefined) continue;
                if (s.uiLane?.mods) s.uiStretch = baked(s as UiSystem);
                s.uiCameraFrame = framed(s.uiNode) && !s.uiLane?.mods;
                if (s.uiCameraFrame || s.uiStretch || l !== this.live || this.unframed.has(i)) continue;
                this.unframed.add(i);
                noteHeld("uiStretchFrame");
            }
    }

    private readonly unframed = new Set<number>();

    laneInverses(lossy: (node: number) => readonly number[]): void {
        for (const l of [this.live, this.parked])
            for (const [i, s] of (l?.data.systems ?? []).entries()) {
                if (!s.uiLane?.mods?.gravity || s.uiNode === undefined) continue;
                s.uiLane.inverse = laneInverse(lossy(s.uiNode));
                if (s.uiLane.inverse || l !== this.live || this.unscaled.has(i)) continue;
                this.unscaled.add(i);
                noteHeld("uiLaneScale");
            }
    }

    private readonly unscaled = new Set<number>();

    /** `unit` is the node's world scale, which world-unit gravity divides by; `gated` says the set's own gate is off while `state` is the UIParticle's. */
    step(state: EmitterState, time: number, held: boolean, unit = 1, follow: PIXI.Matrix | null = null, gated = false): void {
        this.follow = follow;
        const hosted = this.hosted;
        this.hosted = state !== "off";
        if (state === "off" || gated) {
            this.stop();
            return;
        }
        if (!this.live) this.start(time, hosted && this.gate !== null);
        if (!this.live) return;
        this.live.setUnitScale(unit);
        if (state === "paused") {
            if (this.listed) this.advance(Math.min(time - (this.last ?? time), CATCH_UP_SEC), false);
            this.last = time;
            return;
        }
        if (held) {
            if (!this.settled) this.advance(SETTLE_SEC);
            this.settled = true;
            this.last = time;
            return;
        }
        if (time < (this.last ?? time)) {
            this.stop();
            this.start(time);
            if (!this.live) return;
        }
        this.advance(Math.min(time - (this.last ?? time), CATCH_UP_SEC));
        this.last = time;
    }

    /** Each client frame: the particle pass's own step while a replayed set is still on its list, then the renderer's Simulate, which takes it off; a frame the renderer skips (`canvas` false) has the first alone. */
    private advance(sec: number, canvas = true): void {
        const live = this.live;
        if (!live) return;
        const tick = () => (this.world ? live.update(STEP_SEC, this.findFollow, restOfFollow()) : live.update(STEP_SEC));
        this.owed += sec;
        for (; this.owed >= STEP_SEC * 0.75; this.owed -= STEP_SEC) {
            if (this.listed) tick();
            if (!canvas) continue;
            tick();
            this.listed = false;
        }
    }

    /** The renderer's first unskipped frame simulates zero, then that frame's own delta: one step on a start, the skipped frame's delta after a pause. A set its own gate plays again under a running UIParticle (`replay`) is neither cleared nor paused: Play keeps its pre-roll and puts it on the particle pass's list, which steps it before the renderer's Simulate. */
    private start(time: number, replay = false): void {
        const fresh = this.parked;
        if (!fresh) return;
        this.parked = null;
        this.live = fresh;
        this.last = time - STEP_SEC;
        this.owed = 0;
        this.settled = false;
        this.listed = replay;
        for (const s of fresh.data.systems) s.uiReplay = replay || undefined;
        this.mount(fresh);
        void this.build()
            .then((next) => {
                if (this.gone || this.parked) next?.destroy();
                else this.parked = next;
            })
            .catch(() => {});
    }

    private mount(l: ILoadedParticles): void {
        const all = [l.hazeBehind, l.background, ...l.backdropWashes, l.foreground];
        const idx = this.idx;
        const seats = systemContainers(l, idx);
        if (!idx) {
            this.holder.addChild(...all);
            this.mounted = all;
        } else if (seats) {
            this.mounted = [...seats.entries()].map(([i, c]) => {
                c.zIndex = i;
                this.holder.addChild(c);
                return c;
            });
        } else {
            const group = new PIXI.Container();
            group.addChild(...all);
            group.zIndex = Math.min(...idx);
            this.holder.addChild(group);
            this.mounted = [group];
        }
        this.seatShaded(seats, all, l);
    }

    /** Runs of shaded systems become meshes seated right after their first system; a set whose systems the runtime seated elsewhere draws none of them rather than its white stand-ins. */
    private seatShaded(seats: Map<number, PIXI.Container> | null, all: PIXI.Container[], l: ILoadedParticles): void {
        this.groups = [];
        const along = new Set<PIXI.Container>();
        for (const [i, c] of seats ?? []) if (l.data.systems[this.idx ? this.idx.indexOf(i) : i]?.renderMode === "stretch") along.add(c);
        if (this.shaded.size === 0) return;
        if (!seats) {
            const mine = (this.idx ?? [...this.shaded.keys()]).some((i) => this.shaded.has(i));
            if (mine) for (const c of all) c.renderable = false;
            return;
        }
        let run: { key: string; first: number; containers: PIXI.Container[] } | null = null;
        const close = () => {
            if (!run) return;
            const spec = this.shaded.get(run.first) as ShadedSpec;
            const sig = `${run.first}:${run.containers.length}`;
            const group = this.made.get(sig) ?? new ShadedGroup(spec);
            this.made.set(sig, group);
            const head = run.containers[0];
            const parent = head.parent;
            if (parent) {
                group.mesh.zIndex = head.zIndex;
                parent.addChildAt(group.mesh, parent.getChildIndex(head) + 1);
            }
            this.groups.push({ group, containers: run.containers, along });
            run = null;
        };
        for (const [i, c] of seats) {
            const spec = this.shaded.get(i);
            if (run && spec?.key !== run.key) close();
            if (!spec) continue;
            if (run) run.containers.push(c);
            else run = { key: spec.key, first: i, containers: [c] };
        }
        close();
    }

    private readonly faded = new Map<PIXI.Sprite, number>();

    unfade(): void {
        for (const [s, a] of this.faded) s.alpha = a;
        this.faded.clear();
    }

    fade(a: number): void {
        if (!this.live || a === 1) return;
        const quiet = new Set<PIXI.DisplayObject>(this.groups.flatMap((g) => g.containers));
        const walk = (c: PIXI.Container, world: number, own: number) => {
            for (const ch of c.children) {
                if (quiet.has(ch)) continue;
                if (ch instanceof PIXI.Sprite && ch.pluginName === "batch") {
                    if (!(world > 0)) continue;
                    this.faded.set(ch, ch.alpha);
                    ch.alpha = (canvasByte(batchByte(ch.alpha * own), a) + 0.5) / 255 / world;
                } else if (ch instanceof PIXI.Container) walk(ch, ch.alpha * world, ch.alpha * own);
            }
        };
        for (const m of this.mounted) if (m instanceof PIXI.Container && !quiet.has(m)) walk(m, worldAlphaOf(m), m.alpha);
    }

    get shading(): boolean {
        return this.live !== null && this.groups.length > 0;
    }

    /** The shaded runs to redraw from the particles just simulated. */
    get shadedRuns(): readonly { group: ShadedGroup; containers: PIXI.Container[]; along: ReadonlySet<PIXI.Container> }[] {
        return this.live ? this.groups : [];
    }

    private stop(): void {
        if (!this.live) return;
        this.faded.clear();
        for (const { group } of this.groups) group.mesh.parent?.removeChild(group.mesh);
        this.groups = [];
        for (const m of this.mounted) this.holder.removeChild(m);
        this.mounted = [];
        this.live.destroy();
        this.live = null;
        this.last = null;
    }

    destroy(): void {
        this.gone = true;
        this.stop();
        this.parked?.destroy();
        this.parked = null;
        for (const g of this.made.values()) g.destroy();
        if (this.blob) URL.revokeObjectURL(this.blob);
    }
}

/** `TextureWrapMode`: Repeat 0, Clamp 1, Mirror 2, MirrorOnce 3. */
const WRAP = [PIXI.WRAP_MODES.REPEAT, PIXI.WRAP_MODES.CLAMP, PIXI.WRAP_MODES.MIRRORED_REPEAT, PIXI.WRAP_MODES.CLAMP];

export interface UiDocWithWrap extends UiDoc {
    textureWrap?: [number, number][];
}

const DISTURB_CUSTOM = "Torappu/UI/Disturb(CustomData)";
const ADVANCE_BLEND = "Torappu/UI/BlendMode/AdvanceUnityBlend";
const PORTED = new Set(["UI/Default", "Torappu/UI/UI-Fx-Common", "Torappu/UI/AlphaBlend", "Torappu/UI/Disturb/DisturbDissolve-CustomDirection", DISTURB_CUSTOM, ADVANCE_BLEND]);
/** Ported for particle materials only: the export ports no graphic on them. */
const PARTICLE_ONLY = new Set([DISTURB_CUSTOM, ADVANCE_BLEND]);
/** Shaders whose `UNITY_UI_ALPHACLIP` variant is ported too. */
const ALPHA_CLIP = new Set(["Torappu/UI/AlphaBlend", "Torappu/UI/Disturb/DisturbDissolve-CustomDirection", "Torappu/UI/UI-Fx-Common"]);
/** `[src, dst]` pairs the canvas reproduces: src One or SrcAlpha, dst One or OneMinusSrcAlpha. */
const BLENDS = new Set(["1,1", "1,10", "5,1", "5,10"]);
/** `[OneMinusDstColor, One]`, the one blend AdvanceUnityBlend is ported on: it reads the colour already on the canvas, which the scene's target holds. */
const SCREEN_PASS = "4,1";
const blendsOf = (shader: string): ReadonlySet<string> => (shader === ADVANCE_BLEND ? new Set([SCREEN_PASS]) : BLENDS);
/** `UI/Default`'s pass: Blend One OneMinusSrcAlpha, its fragment premultiplying. */
const DEFAULT_PASS: readonly [number, number] = [1, 10];

/** The floats, colours and texture slots (their `_ST`) each ported program reads; a material missing one, or holding a value that is not a number, is not drawn. */
export const PROGRAM_READS: Readonly<Record<string, { floats: readonly string[]; colors: readonly string[]; textures: readonly string[] }>> = {
    "UI/Default": { floats: [], colors: ["_Color"], textures: ["_MainTex"] },
    "Torappu/UI/AlphaBlend": { floats: [], colors: ["_TintColor"], textures: [] },
    "Torappu/UI/UI-Fx-Common": {
        floats: [
            "_BaseTex_SpeedU",
            "_BaseTex_SpeedV",
            "_RgbCtrl",
            "_BaseTex_Channel",
            "_Intensity",
            "_ClampV",
            "_Distortion",
            "_Distortion_IntensityU",
            "_Distortion_IntensityV",
            "_Distortion_Dir",
            "_Distortion_SpeedU",
            "_Distortion_SpeedV",
            "_Dissolve",
            "_Dissolve1_Threshold",
            "_Dissolve1_Smoothness",
            "_Dissolve1_Invert",
            "_Dissolve1_Distortion",
            "_Dissolve2_Threshold",
            "_Dissolve2_Smoothness",
            "_Dissolve2_Invert",
            "_Dissolve2_Distortion",
            "_Mask",
            "_Mask_Invert",
        ],
        colors: ["_Color", "_Dissolve_Speed"],
        textures: ["_BaseTex", "_Distortion_Tex", "_Dissolve1_Tex", "_Dissolve2_Tex", "_Mask_Tex"],
    },
    "Torappu/UI/Disturb/DisturbDissolve-CustomDirection": {
        floats: ["_RgbCtrl", "_DisturbUSpeed", "_DisturbVSpeed", "_DisturbIntensity", "_DisturbModeCtrl", "_DissolveSoftness", "_DissolveMaskRotate", "_DissolveSpeedU", "_DissolveSpeedV", "_DissolveIntensity", "_MainIntensity"],
        colors: ["_Color", "_MainColor"],
        textures: ["_ParticleTex", "_DisturbTex", "_DisturbMask", "_DissolveMask", "_DissolveTex"],
    },
    [ADVANCE_BLEND]: { floats: ["_Opp"], colors: ["_Color"], textures: ["_MainTex"] },
    [DISTURB_CUSTOM]: {
        floats: ["_MainUSpeed", "_MainVSpeed", "_DissolveUSpeed", "_DissolveVSpeed", "_DisturbUSpeed", "_DisturbVSpeed", "_Opacity", "_DisturbInfluenceDissolveUV", "_Amount", "_BorderWidth", "_IntensityU", "_IntensityV"],
        colors: ["_MainColor"],
        textures: ["_MainTex", "_DissolveTex", "_DisturbTex", "_WeightTex"],
    },
};

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Why the reader cannot draw a material exactly (`null` when it can): a shader or blend it does not port, an alpha-clip variant it does not port, `UI/Default` off its own pass or tiled, or a value the program reads missing or not a number. */
export function materialNeed(m: UiMaterial): string | null {
    if (!PORTED.has(m.shader) || m.blend === null || !blendsOf(m.shader).has(m.blend.join(","))) return "uiMaterial";
    if ((m.keywords ?? []).includes("UNITY_UI_ALPHACLIP") && !ALPHA_CLIP.has(m.shader)) return "uiMaterial";
    const reads = PROGRAM_READS[m.shader];
    const complete = reads.floats.every((k) => isNumber(m.floats[k])) && reads.colors.every((k) => m.colors[k]?.length === 4 && m.colors[k].every(isNumber)) && reads.textures.every((k) => m.textures[k]?.st?.length === 4 && m.textures[k].st.every(isNumber));
    if (!complete) return "uiMaterialValue";
    if (m.shader === "UI/Default" && (m.blend.join(",") !== DEFAULT_PASS.join(",") || m.textures._MainTex.st.join(",") !== "1,1,0,0")) return "uiMaterial";
    if (m.shader === ADVANCE_BLEND && (m.floats._Opp !== 0 || m.textures._MainTex.st.join(",") !== "1,1,0,0")) return "uiMaterial";
    return null;
}

/** Why the reader cannot draw a graphic exactly (`null` when it can): what the export held it for, a Filled or Tiled Image, preserveAspect, a trimmed sliced sprite, or its material's need. */
export function graphicNeed(g: UiGraphic): string | null {
    const held = (g as UiGraphic & { held?: string }).held;
    if (held !== undefined) return held;
    if (g.kind === "image" && ((g.type ?? 0) > 1 || g.preserveAspect || (g.type === 1 && g.sprite?.padding.some((v) => v !== 0)))) return "uiImageType";
    if (g.material && PARTICLE_ONLY.has(g.material.shader)) return "uiMaterial";
    return g.material ? materialNeed(g.material) : null;
}

/** Graphics the reader can draw exactly: a Simple or Sliced Image (or RawImage) on the default material or a ported shader and blend, every value it reads present. */
export function drawable(g: UiGraphic): boolean {
    return graphicNeed(g) === null;
}

export function materialDrawable(m: UiMaterial): boolean {
    return materialNeed(m) === null;
}

export function particleMaterialDrawable(m: UiMaterial): boolean {
    return materialDrawable(m) && (m.blend?.[0] === 5 || m.blend?.join(",") === SCREEN_PASS);
}

/** Live owners per mesh-sharing group: every enabled UIParticle with a mode and a group registers with `UIParticleUpdater`, drawn or not. With two members it lets one simulate and hands the others its mesh, so from then on, until every member is gone, none is drawn. */
const SHARING = new Map<number, { owners: Set<object>; shared: boolean }>();

export function sharingGroup(n: UiDoc["nodes"][number]): number | null {
    const m = n.meshShare;
    return m && m[0] !== 0 && m[1] !== 0 ? m[1] : null;
}

export function sharedGroup(group: number): boolean {
    return SHARING.get(group)?.shared === true;
}

export function joinSharing(owner: object, groups: Iterable<number>): number[] {
    const joined = [...new Set(groups)];
    for (const g of joined) {
        const entry = SHARING.get(g) ?? { owners: new Set<object>(), shared: false };
        entry.owners.add(owner);
        entry.shared ||= entry.owners.size > 1;
        SHARING.set(g, entry);
    }
    return joined;
}

export function leaveSharing(owner: object, groups: readonly number[]): void {
    for (const g of groups) {
        const entry = SHARING.get(g);
        entry?.owners.delete(owner);
        if (entry?.owners.size === 0) SHARING.delete(g);
    }
}

/** One float channel as `Color32`: scaled by 255 in single precision, ties to even, clamped to a byte. */
export function color32Byte(c: number): number {
    const x = Math.fround(c);
    if (!(x >= 0)) return 0;
    const p = Math.fround(Math.min(x, 1) * 255);
    const i = Math.floor(p);
    if (p - i === 0.5) return i % 2 === 0 ? i : i + 1;
    return Math.floor(Math.fround(p + 0.5));
}

/** Unity's vertex stream carries `Color32`: each channel rounds to 1/255. */
export function color32(c: readonly number[]): number[] {
    return c.map((v) => color32Byte(v) / 255);
}

/** A holder's own alpha under an inherited alpha `g`: its plain sprites carry the byte through `fade`, so +infinity stays finite and a negative or NaN `g` draws nothing. */
export function holderAlpha(g: number): number {
    if (g === Number.POSITIVE_INFINITY) return 1;
    return g > 0 ? g : 0;
}

export function batchByte(alpha: number): number {
    return alpha >= 1 ? 255 : alpha > 0 ? Math.trunc(alpha * 255) : 0;
}

function worldAlphaOf(o: PIXI.DisplayObject | null): number {
    return o ? o.alpha * worldAlphaOf(o.parent) : 1;
}

/** Writes `v` at `i`; true when the stored float changed, i.e. when the buffer needs uploading again. */
function setF32(a: Float32Array, i: number, v: number): boolean {
    const was = a[i];
    a[i] = v;
    return !Object.is(a[i], was);
}

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`texture ${url}`));
        img.src = url;
    });
}

function f(m: UiMaterial, k: string): number {
    return m.floats[k];
}

function quadIndices(n: number): Uint16Array {
    const idx = new Uint16Array(n * 6);
    for (let q = 0; q < n; q++)
        idx.set(
            [0, 1, 2, 2, 3, 0].map((v) => v + q * 4),
            q * 6,
        );
    return idx;
}

type TexOf = (i: number | null | undefined, dflt?: string | null) => PIXI.Texture;

/** `Image.mainTexture` and `RawImage.mainTexture`: the sprite's texture (or the raw texture), else the material's bound `_MainTex`, else none (white). */
export function mainTextureOf(g: UiGraphic): number | null {
    const own = g.sprite ? g.sprite.tex : g.tex;
    return typeof own === "number" ? own : (g.material?.textures._MainTex?.tex ?? null);
}

/** The canvas blend of a ported program (the default material when `m` is null): a SrcAlpha source blends the straight colour its program writes; a One source, and `UI/Default`'s own pass, take the colour as written. */
export function programBlend(m: UiMaterial | null): PIXI.BLEND_MODES {
    const [src, dst] = m?.blend ?? DEFAULT_PASS;
    if (`${src},${dst}` === SCREEN_PASS) return PIXI.BLEND_MODES.SCREEN_NPM;
    if (src === 5) return dst === 1 ? PIXI.BLEND_MODES.ADD_NPM : PIXI.BLEND_MODES.NORMAL_NPM;
    return dst === 1 ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
}

const WHITE: [number, number, number, number] = [1, 1, 1, 1];
const CLIP_OFF = { uClip: [0, 0, 0, 0], uClipK: [0, 0], uClipOn: 0 };

/** The program for a drawable material (the default material when `m` is null), sampling `main` as `_MainTex`. */
export function materialShader(m: UiMaterial | null, main: PIXI.Texture, texOf: TexOf): PIXI.Shader {
    const t = (k: string) => m?.textures[k];
    const st = (k: string) => t(k)?.st ?? [1, 1, 0, 0];
    const sampler = (k: string) => texOf(t(k)?.tex, t(k)?.default);
    if (!m || m.shader === "UI/Default") {
        return PIXI.Shader.from(UI_PROGRAM_VERT, UI_DEFAULT_FRAG, { uMain: main, uVertexColor: m?.colors._Color ?? WHITE, ...CLIP_OFF });
    } else if (m.shader === "Torappu/UI/AlphaBlend") {
        return PIXI.Shader.from(UI_PROGRAM_VERT, UI_ALPHA_BLEND_FRAG, { uMain: main, uVertexColor: m.colors._TintColor, ...CLIP_OFF });
    } else if (m.shader === ADVANCE_BLEND) {
        return PIXI.Shader.from(UI_PROGRAM_VERT, UI_ADVANCE_BLEND_FRAG, { uMain: main, uVertexColor: m.colors._Color, ...CLIP_OFF });
    } else if (m.shader === "Torappu/UI/Disturb/DisturbDissolve-CustomDirection") {
        return PIXI.Shader.from(UI_PROGRAM_VERT, UI_DISTURB_DISSOLVE_FRAG, {
            uMain: main,
            uDisturb: sampler("_DisturbTex"),
            uDisturbMask: sampler("_DisturbMask"),
            uParticle: sampler("_ParticleTex"),
            uDissMask: sampler("_DissolveMask"),
            uDissTex: sampler("_DissolveTex"),
            uTime: 0,
            uVertexColor: m.colors._Color,
            uRgbCtrl: f(m, "_RgbCtrl"),
            uPartST: st("_ParticleTex"),
            uDistSpeed: [f(m, "_DisturbUSpeed"), f(m, "_DisturbVSpeed")],
            uDistST: st("_DisturbTex"),
            uDistI: f(m, "_DisturbIntensity"),
            uDistMode: f(m, "_DisturbModeCtrl"),
            uDistMaskST: st("_DisturbMask"),
            uMainColor: m.colors._MainColor,
            uSoft: f(m, "_DissolveSoftness"),
            uDMaskST: st("_DissolveMask"),
            uDMaskRot: f(m, "_DissolveMaskRotate"),
            uDissSpeed: [f(m, "_DissolveSpeedU"), f(m, "_DissolveSpeedV")],
            uDissST: st("_DissolveTex"),
            uDissI: f(m, "_DissolveIntensity"),
            uMainI: f(m, "_MainIntensity"),
            uAlphaClip: (m.keywords ?? []).includes("UNITY_UI_ALPHACLIP") ? 1 : 0,
            ...CLIP_OFF,
        });
    } else if (m.shader === DISTURB_CUSTOM) {
        return PIXI.Shader.from(UI_DISTURB_CUSTOM_VERT, UI_DISTURB_CUSTOM_FRAG, {
            uMain: main,
            uWeight: sampler("_WeightTex"),
            uDisturb: sampler("_DisturbTex"),
            uDissTex: sampler("_DissolveTex"),
            uTime: 0,
            uMainST: st("_MainTex"),
            uMainSpeed: [f(m, "_MainUSpeed"), f(m, "_MainVSpeed")],
            uDissST: st("_DissolveTex"),
            uDissSpeed: [f(m, "_DissolveUSpeed"), f(m, "_DissolveVSpeed")],
            uDistST: st("_DisturbTex"),
            uDistSpeed: [f(m, "_DisturbUSpeed"), f(m, "_DisturbVSpeed")],
            uWeightST: st("_WeightTex"),
            uMainColor: m.colors._MainColor,
            uIntensity: [f(m, "_IntensityU"), f(m, "_IntensityV")],
            uDistDiss: f(m, "_DisturbInfluenceDissolveUV"),
            uAmount: f(m, "_Amount"),
            uBorder: f(m, "_BorderWidth"),
            uOpacity: f(m, "_Opacity"),
            ...CLIP_OFF,
        });
    } else {
        return PIXI.Shader.from(UI_PROGRAM_VERT, UI_FX_COMMON_FRAG, {
            uMain: main,
            uBase: sampler("_BaseTex"),
            uDistTex: sampler("_Distortion_Tex"),
            uD1: sampler("_Dissolve1_Tex"),
            uD2: sampler("_Dissolve2_Tex"),
            uMask: sampler("_Mask_Tex"),
            uTime: 0,
            uVertexColor: WHITE,
            uBaseST: st("_BaseTex"),
            uBaseSpeed: [f(m, "_BaseTex_SpeedU"), f(m, "_BaseTex_SpeedV")],
            uColor: m.colors._Color,
            uRgbCtrl: f(m, "_RgbCtrl"),
            uBaseCh: f(m, "_BaseTex_Channel"),
            uIntensity: f(m, "_Intensity"),
            uClampV: f(m, "_ClampV"),
            uDistortion: f(m, "_Distortion"),
            uDistST: st("_Distortion_Tex"),
            uDistI: [f(m, "_Distortion_IntensityU"), f(m, "_Distortion_IntensityV")],
            uDistDir: f(m, "_Distortion_Dir"),
            uDistSpeed: [f(m, "_Distortion_SpeedU"), f(m, "_Distortion_SpeedV")],
            uDissolve: f(m, "_Dissolve"),
            uD1ST: st("_Dissolve1_Tex"),
            uD1P: [f(m, "_Dissolve1_Threshold"), f(m, "_Dissolve1_Smoothness"), f(m, "_Dissolve1_Invert"), f(m, "_Dissolve1_Distortion")],
            uD2ST: st("_Dissolve2_Tex"),
            uD2P: [f(m, "_Dissolve2_Threshold"), f(m, "_Dissolve2_Smoothness"), f(m, "_Dissolve2_Invert"), f(m, "_Dissolve2_Distortion")],
            uDissSpeed: m.colors._Dissolve_Speed,
            uMaskOn: f(m, "_Mask"),
            uMaskST: st("_Mask_Tex"),
            uMaskInv: f(m, "_Mask_Invert"),
            uAlphaClip: (m.keywords ?? []).includes("UNITY_UI_ALPHACLIP") ? 1 : 0,
            ...CLIP_OFF,
        });
    }
}

/** Uploads an image's rows bottom-up, the order Unity stores a texture in, so a program samples at its own texcoords. */
export function uploadBottomUp(bt: PIXI.BaseTexture): void {
    const res = bt.resource as unknown as { upload?: (r: PIXI.Renderer, b: PIXI.BaseTexture, g: PIXI.GLTexture) => boolean } | undefined;
    const upload = res?.upload?.bind(res);
    if (!res || !upload) return;
    res.upload = (r, b, g) => {
        const gl = r.gl;
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
        try {
            return upload(r, b, g);
        } finally {
            gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        }
    };
}

/** `MaskableGraphic.Cull`: a graphic whose rect, boxed in root space, does not strictly overlap its RectMask2D clip rect is not drawn. */
export function culledByClip(world: Affine, rect: Rect, clip: readonly [number, number, number, number]): boolean {
    const corners = [apply(world, rect.x, rect.y), apply(world, rect.x, rect.y + rect.h), apply(world, rect.x + rect.w, rect.y + rect.h), apply(world, rect.x + rect.w, rect.y)];
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    const [cx0, cx1] = [Math.min(clip[0], clip[2]), Math.max(clip[0], clip[2])];
    const [cy0, cy1] = [Math.min(clip[1], clip[3]), Math.max(clip[1], clip[3])];
    return !(cx1 > Math.min(...xs) && cx0 < Math.max(...xs) && cy1 > Math.min(...ys) && cy0 < Math.max(...ys));
}

interface Item {
    node: number;
    mesh: PIXI.Mesh<PIXI.Shader>;
    pos: PIXI.Buffer;
    col: PIXI.Buffer;
    root: PIXI.Buffer;
    graphic: UiGraphic;
    quads: number;
}

export class UiPrefabRig {
    readonly container = new PIXI.Container();
    private readonly items: Item[] = [];
    readonly skeletons: { node: number; draw: UiSkeletonDraw }[] = [];
    /** The node index each container child draws in order of. */
    readonly drawKeys = new Map<PIXI.DisplayObject, number>();
    readonly emitters: NodeEmitters[] = [];
    private readonly masks = new Map<PIXI.Container, { g: PIXI.Graphics; rect: string }>();
    private readonly worldRefs = new Map<PIXI.Container, Affine>();
    private readonly textures: PIXI.BaseTexture[] = [];
    /** Device pixels per stage pixel, for snapping RectMask2D scissors. */
    resolution = 1;
    readonly autoplay: ClipPlayer[];
    private readonly memory: RectMemory;
    private readonly groups: number[] = [];
    private readonly heldShared = new Set<number>();

    private constructor(readonly doc: UiDocWithWrap) {
        this.autoplay = (doc.autoplay ?? []).flatMap((a) => (doc.clips[a.clip] ? [new ClipPlayer(doc.clips[a.clip])] : []));
        this.memory = new RectMemory(doc);
    }

    /** `base` is the directory the doc's texture paths are relative to. */
    static async load(doc: UiDocWithWrap, base: string, signal: AbortSignal, rootScale: readonly [number, number] | null = null): Promise<UiPrefabRig> {
        const rig = new UiPrefabRig(doc);
        for (const n of doc.nodes) {
            if (n.held !== undefined) noteHeld(n.held);
            const need = n.graphic ? graphicNeed(n.graphic) : null;
            if (need !== null && need !== n.held) noteHeld(need);
        }
        const loaded = new Map<number, PIXI.BaseTexture>();
        const pages = new Map<number, PIXI.BaseTexture>();
        const used = new Set<number>();
        for (const n of doc.nodes) {
            const g = n.graphic;
            if (!g || !drawable(g)) continue;
            const main = mainTextureOf(g);
            if (main !== null) used.add(main);
            for (const env of Object.values(g.material?.textures ?? {})) if (typeof env.tex === "number") used.add(env.tex);
        }
        const shadedOf = (n: UiDoc["nodes"][number]) => new Map(Object.entries(n.particles?.materials ?? {}).flatMap(([k, m]) => (particleMaterialDrawable(m) ? [[Number(k), m] as const] : [])));
        for (const n of doc.nodes) for (const m of shadedOf(n).values()) for (const env of Object.values(m.textures)) if (typeof env.tex === "number") used.add(env.tex);
        const texOf: TexOf = (i, dflt = "white") => (typeof i === "number" && loaded.has(i) ? new PIXI.Texture(loaded.get(i) as PIXI.BaseTexture) : dflt === "black" ? PIXI.Texture.EMPTY : PIXI.Texture.WHITE);
        const specs = (n: UiDoc["nodes"][number]) => new Map([...shadedOf(n)].map(([k, m]) => [k, { key: JSON.stringify(m), shader: () => materialShader(m, texOf(m.textures._MainTex?.tex, m.textures._MainTex?.default), texOf), blendMode: programBlend(m) }]));
        const emitting = doc.nodes.flatMap((n, node) => (n.particles ? [{ node, url: `${base}/${n.particles.file}`, shaded: specs(n) }] : []));
        const pending = Promise.all(emitting.map(({ node, url, shaded }) => NodeEmitters.loadGated(doc, node, url, signal, shaded, rootScale).catch(() => [])));
        const upload = async (i: number, into: Map<number, PIXI.BaseTexture>, bottomUp: boolean) => {
            const img = await loadImage(`${base}/${doc.textures[i]}`, signal);
            const wrap = WRAP[doc.textureWrap?.[i]?.[0] ?? 1] ?? PIXI.WRAP_MODES.CLAMP;
            const bt = new PIXI.BaseTexture(img, { alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA, wrapMode: wrap, mipmap: PIXI.MIPMAP_MODES.OFF, resourceOptions: { createBitmap: false } });
            if (bottomUp) uploadBottomUp(bt);
            into.set(i, bt);
            rig.textures.push(bt);
        };
        const skeletonPages = new Set(doc.nodes.flatMap((n) => (n.skeleton ? [n.skeleton.page] : [])));
        await Promise.all([...[...used].map((i) => upload(i, loaded, true)), ...[...skeletonPages].map((i) => upload(i, pages, false))]);
        for (const e of await pending) rig.emitters.push(...e);
        for (const [node, n] of doc.nodes.entries()) {
            const page = n.skeleton ? pages.get(n.skeleton.page) : undefined;
            if (!n.skeleton || !page) continue;
            const draw = await UiSkeletonDraw.load(n.skeleton, base, new PIXI.Texture(page), signal);
            if (draw) rig.skeletons.push({ node, draw });
        }
        const holders = new Map(rig.emitters.map((e) => [e.holder, e.node]));
        const draws: { key: number; obj: PIXI.DisplayObject }[] = [...holders].map(([holder, node]) => ({ key: subtreeEnd(doc, node) + 0.5, obj: holder }));
        for (const { node, draw } of rig.skeletons) draws.push({ key: node, obj: draw.mesh });
        doc.nodes.forEach((n, node) => {
            const g = n.graphic;
            if (!g || !drawable(g)) return;
            const geo = new PIXI.Geometry();
            const shape = graphicQuads(g, { x: 0, y: 0, w: 1, h: 1 });
            const quads = shape.length;
            const pos = new PIXI.Buffer(new Float32Array(8 * quads) as unknown as PIXI.IArrayBuffer, false);
            const col = new PIXI.Buffer(new Float32Array(16 * quads) as unknown as PIXI.IArrayBuffer, false);
            const root = new PIXI.Buffer(new Float32Array(8 * quads) as unknown as PIXI.IArrayBuffer, false);
            const uvs = new Float32Array(8 * quads);
            for (const [q, { uv }] of shape.entries()) uvs.set([uv[0], uv[1], uv[0], uv[3], uv[2], uv[3], uv[2], uv[1]], q * 8);
            geo.addAttribute("aVertexPosition", pos, 2);
            geo.addAttribute("aUV", uvs, 2);
            geo.addAttribute("aColor", col, 4);
            geo.addAttribute("aRoot", root, 2);
            geo.addIndex(quadIndices(quads) as unknown as PIXI.IArrayBuffer);
            const m = g.material;
            const mesh = new PIXI.Mesh(geo, materialShader(m, texOf(mainTextureOf(g)), texOf));
            mesh.blendMode = programBlend(m);
            draws.push({ key: node, obj: mesh });
            rig.items.push({ node, mesh, pos, col, root, graphic: g, quads });
        });
        for (const d of draws.sort((p, q) => p.key - q.key)) {
            rig.container.addChild(d.obj);
            rig.drawKeys.set(d.obj, d.key);
        }
        const groups = doc.nodes.flatMap((n) => sharingGroup(n) ?? []);
        rig.groups.push(...joinSharing(rig, groups));
        return rig;
    }

    meshOf(node: number): PIXI.Mesh<PIXI.Shader> | undefined {
        return this.items.find((i) => i.node === node)?.mesh;
    }

    /** The place each UIParticle's Set stored, by system node: kept from the frame the UIParticle came on until it goes off. */
    private readonly setPlaces = new Map<number, { rest: boolean; at: Map<number, number[] | null> }>();
    private posed = false;

    /** Pose the prefab from `clip` at `t` seconds inside `parent` (root space, Y up, origin at the canvas centre); `toScreen` maps root space to stage pixels; `adjust` edits the sampled pose before layout (what a layout group or the caller drives); `root` is the root's place and scale the holder draws, which the systems' world places ride on. */
    pose(clip: number | ClipPlayer | null, t: number, parent: Rect, toScreen: (x: number, y: number) => [number, number], time: number, held = false, adjust?: (pose: NodePose[]) => void, root?: KvPlace): Placed[] {
        for (const p of this.autoplay) p.frame(time);
        const played = typeof clip === "object" && clip !== null ? [...this.autoplay, clip] : this.autoplay;
        const pose = this.memory.pose(typeof clip === "number" ? (this.doc.clips[clip] ?? null) : null, t, played, parent);
        adjust?.(pose);
        const placed = layoutUi(this.doc, pose, parent);
        const deviceWidth = Math.abs(toScreen(parent.x + parent.w, 0)[0] - toScreen(parent.x, 0)[0]) * this.resolution;
        for (const it of this.items) {
            const p = placed[it.node];
            const np = pose[it.node];
            const on = p.visible && np.enabled && p.alpha > 0;
            it.mesh.visible = on;
            if (!on) continue;
            const pos = it.pos.data as unknown as Float32Array;
            const root = it.root.data as unknown as Float32Array;
            let moved = false;
            graphicQuads(it.graphic, p.rect).forEach(({ pos: [x0, y0, x1, y1] }, q) => {
                const corners = [apply(p.world, x0, y0), apply(p.world, x0, y1), apply(p.world, x1, y1), apply(p.world, x1, y0)];
                corners.forEach(([x, y], k) => {
                    const [sx, sy] = toScreen(x, y);
                    const o = (q * 4 + k) * 2;
                    moved = setF32(pos, o, sx) || moved;
                    moved = setF32(pos, o + 1, sy) || moved;
                    moved = setF32(root, o, x) || moved;
                    moved = setF32(root, o + 1, y) || moved;
                });
            });
            if (moved) {
                it.pos.update();
                it.root.update();
            }
            const c32 = (np.color ?? it.graphic.color).map(color32Byte);
            const rgba = [c32[0] / 255, c32[1] / 255, c32[2] / 255, canvasByte(c32[3], p.alpha) / 255];
            const col = it.col.data as unknown as Float32Array;
            let tinted = false;
            for (let k = 0; k < 4 * it.quads; k++) for (let c = 0; c < 4; c++) tinted = setF32(col, k * 4 + c, rgba[c]) || tinted;
            if (tinted) it.col.update();
            const u = it.mesh.shader.uniforms;
            const clipped = p.clip !== null && it.graphic.maskable;
            u.uClipOn = clipped ? 1 : 0;
            if (clipped && p.clip) {
                u.uClip = p.clip;
                u.uClipK = clipRamp(p.clipSoft, deviceWidth);
            }
            if ("uTime" in u) u.uTime = time;
        }
        for (const { node, draw } of this.skeletons) {
            const p = placed[node];
            const np = pose[node];
            draw.clock.step(p.visible, time, held);
            const culled = draw.spec.maskable && p.clip !== null && culledByClip(p.world, p.rect, p.clip);
            const on = p.visible && np.enabled && p.alpha > 0 && !culled;
            draw.mesh.visible = on;
            if (!on) continue;
            draw.pose(draw.clock.seconds);
            draw.draw(p.world, toScreen, np.color ?? draw.spec.color, p.alpha, p.clip, clipRamp(p.clipSoft, deviceWidth));
        }
        const fresh = new Set<PIXI.Container>();
        const runs: ShadedRun[] = [];
        const [cx, cy] = toScreen(0, 0);
        // UIParticle bakes with the root canvas' camera, which looks down the canvas centre.
        (this.container as { storyView?: unknown }).storyView = { x: cx, y: cy, k: Math.hypot(toScreen(1, 0)[0] - cx, toScreen(1, 0)[1] - cy) };
        const first = !this.posed;
        this.posed = true;
        const here = root ?? restRoot(pose, parent);
        let saved: { pose: NodePose[]; placed: Placed[]; root: KvPlace } | null = null;
        const savedPose = () => {
            if (!saved) {
                const rp = poseAt(this.doc, null, 0);
                saved = { pose: rp, placed: layoutUi(this.doc, rp, parent), root: restRoot(rp, parent) };
            }
            return saved;
        };
        const px = (w: number[] | null, s: UiSystem) => (w ? w.map((v) => v * (s.emitterUnit ?? 1)) : null);
        for (const e of this.emitters) {
            const p = placed[e.node];
            const group = sharingGroup(this.doc.nodes[e.node]);
            if (group !== null && sharedGroup(group) && !this.heldShared.has(e.node)) {
                this.heldShared.add(e.node);
                noteHeld("uiMeshSharing");
            }
            const state = this.heldShared.has(e.node) ? "off" : emitterState(p, scaleDraws(lossyScale(this.doc, pose, e.node), this.doc.nodes[e.node].particles?.scale3D ?? [1, 1, 1]));
            const [a, b, c, d] = p.world;
            if (state === "off") this.worldRefs.delete(e.holder);
            else if (e.world && !this.worldRefs.has(e.holder)) this.worldRefs.set(e.holder, [...p.world]);
            const ref = e.world ? (this.worldRefs.get(e.holder) ?? null) : null;
            if (state !== "off") e.holder.transform.setFromMatrix(new PIXI.Matrix(...emitterMatrix(ref ?? p.world, toScreen)));
            if (!p.visible) this.setPlaces.delete(e.node);
            else {
                const kept = this.setPlaces.get(e.node) ?? { rest: first && restActive(this.doc, e.node), at: new Map<number, number[] | null>() };
                this.setPlaces.set(e.node, kept);
                e.places(
                    (s) => px(systemWorld(this.doc, pose, placed, e.node, s.uiNode as number, s.pos, here), s),
                    (s) => {
                        const n = s.uiNode as number;
                        if (!kept.at.has(n)) {
                            const r = kept.rest ? savedPose() : { pose, placed, root: here };
                            kept.at.set(n, systemWorld(this.doc, r.pose, r.placed, e.node, n, s.pos, r.root));
                        }
                        return px(kept.at.get(n) ?? null, s);
                    },
                );
                e.lawFrames((s) => systemWorld(this.doc, pose, placed, e.node, s.uiNode as number, s.pos, here));
            }
            if (state !== "off") e.laneRows((n) => laneRow(this.doc, pose, n));
            if (state !== "off")
                e.cameraFrames(
                    (n) => cameraFrame(this.doc, pose, n),
                    (s) => stretchFrame(this.doc, pose, placed, e.node, s.uiNode as number, s.pos, here),
                );
            if (state !== "off") e.laneInverses((n) => lossyScale(this.doc, pose, n));
            e.unfade();
            e.step(state, time, held, Math.sqrt(Math.abs(a * d - b * c)), ref ? followMatrix(ref, p.world) : null, e.gate !== null && !placed[e.gate].visible);
            e.holder.visible = state === "on";
            if (state !== "on") continue;
            e.holder.alpha = holderAlpha(p.alpha);
            e.fade(p.alpha);
            this.clipHolder(e.holder, p.clip, toScreen);
            if (!e.shading || !e.holder.parent) continue;
            if (!fresh.has(e.holder)) e.holder.updateTransform();
            fresh.add(e.holder);
            for (const r of e.shadedRuns) runs.push({ ...r, alpha: p.alpha });
        }
        shadeRuns(runs, time);
        return placed;
    }

    /** A UIParticle under a RectMask2D draws through UI-clip shaders, which `_ClipRect` cuts per pixel; a holder's rect is its scissor. */
    private clipHolder(holder: PIXI.Container, clip: Placed["clip"], toScreen: (x: number, y: number) => [number, number]): void {
        let m = this.masks.get(holder);
        if (!clip) {
            if (m) holder.mask = null;
            return;
        }
        if (!m) {
            m = { g: new PIXI.Graphics(), rect: "" };
            this.masks.set(holder, m);
            this.container.addChild(m.g);
        }
        const frame = clipFrame(clip, toScreen, this.resolution);
        const rect = frame.join(",");
        if (rect !== m.rect) {
            m.g
                .clear()
                .beginFill(0xffffff)
                .drawRect(...frame)
                .endFill();
            m.rect = rect;
        }
        holder.mask = m.g;
    }

    destroy(): void {
        leaveSharing(this, this.groups);
        for (const e of this.emitters) e.destroy();
        for (const { draw } of this.skeletons) draw.destroy();
        this.container.destroy({ children: true });
        for (const t of this.textures) t.destroy();
    }
}
