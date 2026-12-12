/** Each mesh program is its GLES3 pair, each texcoord formed per vertex and each product in the program's order; textures upload with straight alpha, as Unity samples them, and a v is read as fl(1 - v) on the top-down image. A slot with no texture reads its shader's default. */
import * as PIXI from "pixi.js";
import { type GrabKind, type GrabParams, grabBeforeDraw, grabMove, grabParams, grabShader, type IGrab, setGrabTime } from "#/components/operators/detail/impl/components/dynillust/grabPass";
import { applyPassState, passOut } from "#/components/operators/detail/impl/components/dynillust/passState";
import { pooledTextureURL } from "#/components/operators/detail/impl/components/dynillust/sceneMesh";
import { type AnimData, type AnimMesh, AnimPlayer, culledIndices, type Mat34, type NodeReshape, nodeReshape, nodeSpin, nodeTravel, type Pose, projectMesh, restPose, type Vec3, worldMatrices } from "./effectAnim";
import { type TrailPoint, trailLine, trailRibbon, trailStep } from "./effectTrail";
import { noteHeld } from "./storyNeeds";

const VERT_HEAD = `
precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aUV;
attribute vec4 aColor;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec4 uTint;
uniform vec4 uMainST;
uniform vec4 uDissST;
uniform vec4 uDiss2ST;
uniform vec4 uDistST;
uniform vec4 uDist2ST;
uniform vec4 uAuxST;
uniform float uRotOn;
uniform vec4 uRotMain;
uniform vec4 uRotDiss;
uniform vec4 uRotAux;
uniform vec4 uRotDist;
uniform vec2 uMainOff;
uniform vec2 uDissOff;
uniform vec2 uDistOff;
varying vec2 vUV;
varying vec2 vMain;
varying vec2 vDiss;
varying vec2 vDiss2;
varying vec2 vDist;
varying vec2 vDist2;
varying vec2 vAux;
varying vec4 vColor;
vec2 st(vec4 s) {
    return aUV * s.xy + s.zw;
}
vec2 turn(vec2 p, vec4 r) {
    vec2 c = p + vec2(-0.5, -0.5);
    vec2 q = vec2(dot(c, r.xz), dot(c, r.yw)) + vec2(0.5, 0.5);
    return uRotOn > 0.5 ? q : p;
}
void place() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUV = aUV;
}
`;

const VERT_MAIN = {
    tinted: "vMain = st(uMainST); vDiss = st(uDissST); vDiss2 = st(uDiss2ST); vColor = aColor * uTint;",
    dissolveCd: "vMain = uMainOff + st(uMainST); vDiss = uDissOff + st(uDissST); vColor = vec4(aColor.xyz * uTint.xyz, aColor.w);",
    ram: "vDiss = uDissOff + turn(st(uDissST), uRotDiss); vMain = uMainOff + turn(st(uMainST), uRotMain); vColor = aColor; vDist = uDistOff + turn(st(uDistST), uRotDist); vAux = turn(st(uAuxST), uRotAux);",
    anchor: "vDist = st(uDistST); vAux = st(uAuxST); vDist2 = st(uDist2ST); vColor = aColor;",
    origin: "vColor = aColor;",
} as const;

const FRAG_HEAD = `
precision highp float;
varying vec2 vUV;
varying vec2 vMain;
varying vec2 vDiss;
varying vec2 vDiss2;
varying vec2 vDist;
varying vec2 vDist2;
varying vec2 vAux;
varying vec4 vColor;
uniform sampler2D uMain;
uniform sampler2D uDiss;
uniform sampler2D uDiss2;
uniform sampler2D uDist;
uniform sampler2D uDist2;
uniform sampler2D uAux;
uniform vec4 uMainST;
uniform vec4 uDissST;
uniform vec4 uDistST;
uniform vec4 uColor;
uniform vec4 uCh;
uniform vec4 uMask;
uniform vec4 uOn;
uniform vec4 uTween;
uniform vec2 uIntensity;
uniform vec2 uAnchor;
uniform vec2 uIntensity2;
uniform vec2 uAnchor2;
uniform vec4 uRamK;
uniform float uSrcAlpha;
uniform float uPassOut;
uniform float uAlpha;
uniform vec2 uVLim;
float roundEven(float x) {
    float f = floor(x);
    float d = x - f;
    if (d > 0.5) return f + 1.0;
    if (d < 0.5) return f;
    return mod(f, 2.0) == 0.0 ? f : f + 1.0;
}
float edge(float d, float amount, float border) {
    float sw = (-roundEven(amount + 0.5)) + 1.0;
    return clamp((border * sw + (d + (-amount))) / border, 0.0, 1.0);
}
vec4 tex(sampler2D s, vec2 uv) {
    return texture2D(s, vec2(uv.x, 1.0 - uv.y));
}
vec4 texMain(vec2 uv) {
    return texture2D(uMain, vec2(uv.x, clamp(1.0 - uv.y, uVLim.x, uVLim.y)));
}
vec4 texel(vec4 t, float ch) {
    if (ch == 0.0) return t;
    return vec4(ch == 1.0 ? t.x : ch == 2.0 ? t.y : ch == 3.0 ? t.z : t.w);
}
float channel(vec4 t, float ch) {
    return ch == 0.0 ? t.x : ch == 1.0 ? t.y : ch == 2.0 ? t.z : t.w;
}
void finish(vec4 col) {
    vec3 rgb = clamp(col.rgb, 0.0, 1.0);
    float a = clamp(col.a, 0.0, 1.0) * uAlpha;
    gl_FragColor = vec4(uSrcAlpha > 0.5 ? (uPassOut > 0.5 ? rgb : rgb * a) : rgb * uAlpha, a);
}
`;

const FRAG_MAIN = {
    plain: `
    vec4 c = texel(texMain(vMain), uCh.x) * (vColor + vColor);
    finish(vec4(c.xyz, clamp(c.w, 0.0, 1.0)));`,
    dissolve: `
    float m = edge(tex(uDiss, vDiss).x, uMask.x, uMask.y);
    vec4 c = (vColor + vColor) * texMain(vMain);
    finish(vec4(c.xyz, clamp(m * c.w, 0.0, 1.0)));`,
    dissolveDouble: `
    float m1 = edge(tex(uDiss, vDiss).x, uMask.x, uMask.y);
    float m2 = edge(tex(uDiss2, vDiss2).x, uMask.z, uMask.w);
    float m = m2 * m1;
    vec4 c = (vColor + vColor) * texMain(vMain);
    finish(vec4(c.xyz, clamp(m * c.w, 0.0, 1.0)));`,
    dissolveTween: `
    vec4 u = fract(vec4(vDiss, vMain) + uTween.zwxy);
    float m = edge(tex(uDiss, u.xy).x, uMask.x, uMask.y);
    vec4 c = texMain(u.zw) * (vColor + vColor);
    finish(vec4(c.xyz, clamp(m * c.w, 0.0, 1.0)));`,
    dissolveCd: `
    float m = edge(channel(tex(uDiss, vDiss), uCh.z), uMask.x, uMask.y);
    vec4 t = texel(texMain(vMain), uCh.x);
    float a = t.w * uColor.w;
    vec3 c = t.xyz * vColor.xyz;
    a = a * vColor.w;
    a = dot(vec2(a), vec2(uRamK.z, uRamK.z));
    m = m * a + (-a);
    finish(vec4(c + c, clamp(uOn.y * m + a, 0.0, 1.0)));`,
    ram: `
    vec4 ramp = texel(tex(uAux, vAux), uCh.w);
    vec2 o = (0.0 + uIntensity) * channel(tex(uDist, vDist), uCh.y);
    vec2 mUV = o * vec2(uRamK.x) + vMain;
    vec2 dUV = vec2(uRamK.y) * o + vDiss;
    vec4 d = tex(uDiss, dUV);
    vec4 c = texel(texMain(mUV), uCh.x) * uColor;
    c = c * vColor;
    c = ramp * c;
    float a = dot(c.ww, vec2(uRamK.z));
    finish(vec4(c.xyz * vec3(2.0, 2.0, 2.0), clamp(edge(channel(d, uCh.z), 0.0 + uMask.x, uMask.y) * a, 0.0, 1.0)));`,
    ramUi: `
    float th = 0.0 + uMask.x;
    float d = tex(uDist, vDist).x;
    vec2 o = (0.0 + uIntensity) * d;
    vec4 main = texMain(d * (0.0 + uIntensity) + vMain) * uColor;
    float m = edge(tex(uDiss, vec2(uRamK.y) * o + vDiss).x, th, uMask.y);
    vec4 c = tex(uAux, vAux) * main;
    c = c * vColor;
    float a = clamp(m * (c.w * uRamK.z), 0.0, 1.0);
    if (a + -0.00100000005 < 0.0) discard;
    finish(vec4(c.xyz + c.xyz, a));`,
    disturb: `
    vec2 o = (0.0 + uIntensity) * channel(tex(uDist, vDist), uCh.y);
    vec2 w = tex(uAux, vAux).xy;
    vec2 mUV = o * w + vMain;
    vec2 dUV = vec2(uRamK.y) * (w * o) + vDiss;
    vec4 d = tex(uDiss, dUV);
    vec4 c = texel(texMain(mUV), uCh.x) * uColor;
    c = c * vColor;
    float a = dot(c.ww, vec2(uRamK.z));
    finish(vec4(c.xyz * vec3(2.0, 2.0, 2.0), clamp(edge(channel(d, uCh.z), 0.0 + uMask.x, uMask.y) * a, 0.0, 1.0)));`,
    anchor: `
    vec2 o1 = vec2(tex(uDist, uTween.zw + vDist).x) + (-uAnchor);
    vec2 o2 = uOn.y > 0.5 ? vec2(tex(uDist2, vDist2).x) + (-uAnchor2) : vec2(0.0);
    vec2 w = uOn.z > 0.5 ? tex(uAux, vAux).xy : vec2(1.0);
    if (uOn.z > 0.5) {
        o1 = w * o1;
        o2 = w * o2;
    }
    vec2 p = o1 * uIntensity + vUV;
    p = p + vec2(o2.x * uIntensity2.x, o2.y * uIntensity2.y);
    vec4 c = texMain(uTween.xy + (p * uMainST.xy + uMainST.zw)) * uColor;
    c = c * vColor;
    c = c + c;
    c = c * (uRamK.w * (uColor.w + -1.0) + 1.0);
    if (uOn.x > 0.5) c.w = clamp(c.w * edge(tex(uDiss, p * uDissST.xy + uDissST.zw).x, uMask.x, uMask.y), 0.0, 1.0);
    finish(c);`,
    origin: `
    float d = tex(uDist, vUV * uDistST.xy + uDistST.zw).x;
    vec2 o = vec2(d) * uIntensity + vUV;
    vec4 c = texMain(o * uMainST.xy + uMainST.zw) * uColor;
    c = c * vColor;
    c = c * uColor.wwww;
    finish(c + c);`,
} as const;

export type MeshProgramName = keyof typeof FRAG_MAIN;

const VERT_OF: Record<MeshProgramName, keyof typeof VERT_MAIN> = {
    plain: "tinted",
    dissolve: "tinted",
    dissolveDouble: "tinted",
    dissolveTween: "tinted",
    dissolveCd: "dissolveCd",
    ram: "ram",
    ramUi: "ram",
    disturb: "ram",
    anchor: "anchor",
    origin: "origin",
};

/** The vertex and fragment text of one mesh program. */
export function meshProgram(name: MeshProgramName): { vert: string; frag: string } {
    return { vert: `${VERT_HEAD}void main() {\n    place();\n    ${VERT_MAIN[VERT_OF[name]]}\n}\n`, frag: `${FRAG_HEAD}void main() {${FRAG_MAIN[name]}\n}\n` };
}

/** A mesh the export names no ported program for. */
export const MESH_PROGRAM_NEED = "meshProgram";

const isProgram = (v: unknown): v is MeshProgramName => typeof v === "string" && Object.hasOwn(FRAG_MAIN, v);

/** A mesh on a grab program whose block the export wrote: it draws through `grabPass`, whatever `MeshProgramName` says. */
const grabOf = (m: MeshSource): IGrab | null => {
    const g = m.mat.grab as IGrab | undefined;
    return m.program === "grab" && g && (g.kind === "simple" || g.kind === "once" || g.kind === "l2d") ? g : null;
};

/** A disturb map and a `Dissolve(CustomData)` dissolve map default to black; every other slot to white. */
const BLACK_SLOTS: Record<MeshProgramName, readonly string[]> = {
    plain: [],
    dissolve: [],
    dissolveDouble: [],
    dissolveTween: [],
    dissolveCd: ["diss"],
    ram: ["dist"],
    ramUi: ["dist"],
    disturb: ["dist"],
    anchor: ["dist", "dist2"],
    origin: ["dist"],
};

/** A mesh as the export writes it: the client program it runs, the draws its extra materials add, and the offsets a scroll behaviour moves. */
export type MeshSource = AnimMesh & { program?: string; extraDraws?: number; scroll?: MeshScroll[] };

/** One map a scroll behaviour moves: `key` names the tiling it writes the offset of. */
export interface MeshScroll {
    key: string;
    speed: [number, number];
    fract: boolean;
    keep: boolean;
    stopAfter?: number | null;
}

export interface MeshScrollState {
    z: number;
    w: number;
    elapsed: number;
    frames: number;
}

export function meshScrollStart(s: MeshScroll, st: readonly number[]): MeshScrollState {
    const f = Math.fround;
    return { z: s.keep ? f(st[2] ?? 0) : 0, w: s.keep ? f(st[3] ?? 0) : 0, elapsed: 0, frames: 0 };
}

/** One stage frame of the behaviour in single precision: the effect's first frame draws the offset its wake left, each later frame adds 2 dt speed once. */
export function meshScrollFrame(s: MeshScroll, at: MeshScrollState, dt: number): void {
    const f = Math.fround;
    at.frames += 1;
    if (at.frames === 1) return;
    const step = f(dt);
    if (s.stopAfter != null) {
        if (at.elapsed > f(s.stopAfter)) return;
        at.elapsed = f(step + at.elapsed);
    }
    const [sx, sy] = [f(s.speed[0]), f(s.speed[1])];
    if (sx === 0 && sy === 0) return;
    let z = f(f(f(step * sx) * 2) + at.z);
    let w = f(f(f(step * sy) * 2) + at.w);
    if (s.fract) {
        z = f(z - Math.floor(z));
        w = f(w - Math.floor(w));
    }
    at.z = z;
    at.w = w;
}

/** A shader `_Time` term on the stage clock: the clock rounded once to single, then the program's single product, and its fract where the program takes one. */
export function timeTerm(clock: number, speed: number, fract: boolean): number {
    const p = Math.fround(Math.fround(clock) * Math.fround(speed));
    return fract ? Math.fround(p - Math.floor(p)) : p;
}

const WRAP = [PIXI.WRAP_MODES.REPEAT, PIXI.WRAP_MODES.CLAMP, PIXI.WRAP_MODES.MIRRORED_REPEAT];
const NO_V_LIM = [-1e9, 1e9];

/** A main texture that repeats along U and clamps along V: the V lookup held inside the half texel, the other axis left to the sampler. */
export function mainVLim(data: Pick<AnimData, "textureWrap" | "textureWrapV">, main: unknown, height: number): number[] {
    if (typeof main !== "number" || data.textureWrap[main] !== 0 || data.textureWrapV?.[main] !== 1 || !(height > 0)) return NO_V_LIM;
    return [0.5 / height, 1 - 0.5 / height];
}

function vec(v: unknown, n: number, d: number[]): number[] {
    if (Array.isArray(v)) return Array.from({ length: n }, (_, i) => (typeof v[i] === "number" ? v[i] : d[i]));
    if (typeof v === "number" && n === 1) return [v];
    return d;
}

function num(v: unknown, d: number): number {
    return typeof v === "number" && Number.isFinite(v) ? v : d;
}

const DEG2RAD = Math.fround(Math.PI / 180);

/** `FxUVRotation`'s `(cos, -sin, sin, cos)` of `sincosf(angle * Deg2Rad)` in single precision, read by the program as `dot(p, r.xz)`, `dot(p, r.yw)`. */
export function rotMat(deg: number): number[] {
    const a = Math.fround(Math.fround(deg) * DEG2RAD);
    const [c, s] = [Math.fround(Math.cos(a)), Math.fround(Math.sin(a))];
    return [c, -s, s, c];
}

function loadImage(url: string, signal: AbortSignal): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        const abort = () => {
            img.src = "";
            reject(new DOMException("aborted", "AbortError"));
        };
        signal.addEventListener("abort", abort, { once: true });
        img.onload = () => {
            signal.removeEventListener("abort", abort);
            resolve(img);
        };
        img.onerror = () => {
            signal.removeEventListener("abort", abort);
            reject(new Error(`texture ${url}`));
        };
        img.src = url;
    });
}

/** Pixi's default mesh path only sets `shader.alpha`, which this program never reads: feed it the inherited alpha as `uAlpha` each draw. Each material the renderer lists past its one submesh draws the submesh again, right after. */
class EffectMesh extends PIXI.Mesh<PIXI.Shader> {
    extraDraws = 0;
    /** A grab mesh: each draw is preceded by a copy of the target (a `once` program takes one per frame). */
    grab: GrabKind | null = null;
    protected override _render(renderer: PIXI.Renderer): void {
        this.shader.uniforms.uAlpha = this.worldAlpha;
        for (let k = 0; k <= this.extraDraws; k++) {
            if (this.grab && !grabBeforeDraw(renderer, this.shader, this.grab === "once")) return;
            super._render(renderer);
        }
    }
}

interface Built {
    mesh: PIXI.Mesh<PIXI.Shader>;
    positions: PIXI.Buffer;
    src: MeshSource;
    /** A quad the script textures whose picture did not load: the client leaves it unset, so nothing is drawn. */
    blank: boolean;
    trail?: { pts: TrailPoint[]; uv: PIXI.Buffer; col: PIXI.Buffer; idx: PIXI.Buffer; at: number };
    faces?: PIXI.Buffer; // the index buffer of a mesh whose material culls a face, rewritten each frame
    scrolls: { s: MeshScroll; at: MeshScrollState }[];
    grab?: { params: GrabParams; moved: PIXI.Buffer };
}

const ST_UNIFORM: Record<string, string> = { mainST: "uMainST", dissST: "uDissST", diss2ST: "uDiss2ST", distST: "uDistST", dist2ST: "uDist2ST", auxST: "uAuxST" };

/** The `_Time` speeds a program adds per vertex: whether it takes their fract (the `Ram`/`Disturb(CustomData)` programs) or adds the bare product (`Dissolve(CustomData)`). */
const SPEED_FRACT: Partial<Record<MeshProgramName, boolean>> = { ram: true, ramUi: true, disturb: true, dissolveCd: false };

export class MeshRig {
    readonly items: Built[] = [];
    readonly player: AnimPlayer;
    private time = 0;
    private readonly textures: PIXI.BaseTexture[] = [];
    private worlds: Mat34[] = [];
    private rest: Mat34[] | null = null;
    private pose: Pose | null = null;

    private constructor(
        readonly data: AnimData,
        private readonly turn: Vec3 | null,
    ) {
        this.player = new AnimPlayer(data);
    }

    /** Load every texture the meshes sample and build them, or null when nothing is drawable; `picture` fills the quads an `[imgeffect]` textures (`mainFromCommand`). */
    static async load(data: AnimData, textureBase: string, turn: Vec3 | null, signal: AbortSignal, picture: string | null = null): Promise<MeshRig> {
        const rig = new MeshRig(data, turn);
        const white = PIXI.Texture.WHITE.baseTexture;
        const used = new Set<number>();
        for (const m of data.meshes) for (const k of ["main", "diss", "diss2", "dist", "dist2", "aux"]) if (typeof m.mat[k] === "number") used.add(m.mat[k] as number);
        const loaded = new Map<number, PIXI.BaseTexture>();
        let failed = false;
        try {
            await Promise.all(
                [...used].map(async (i) => {
                    const img = await loadImage(pooledTextureURL(textureBase, data.textures, i), signal);
                    if (failed) return;
                    const wrap = WRAP[data.textureWrap[i] ?? 0] ?? PIXI.WRAP_MODES.REPEAT;
                    const bt = new PIXI.BaseTexture(img, { alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA, wrapMode: wrap, mipmap: PIXI.MIPMAP_MODES.OFF });
                    loaded.set(i, bt);
                    rig.textures.push(bt);
                }),
            );
        } catch (e) {
            failed = true;
            rig.destroy();
            throw e;
        }
        const black = PIXI.BaseTexture.fromBuffer(new Uint8Array(4), 1, 1);
        rig.textures.push(black);
        let command: PIXI.BaseTexture | null = null;
        if (picture && data.meshes.some((m) => m.mat.mainFromCommand === true)) {
            const img = await loadImage(picture, signal).catch(() => null);
            if (img) {
                command = new PIXI.BaseTexture(img, { alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA, wrapMode: PIXI.WRAP_MODES.CLAMP, mipmap: PIXI.MIPMAP_MODES.OFF });
                rig.textures.push(command);
            }
        }
        const texOf = (v: unknown, unset: PIXI.BaseTexture = white) => new PIXI.Texture(typeof v === "number" ? (loaded.get(v) ?? unset) : unset);
        (data.meshes as MeshSource[]).forEach((m) => {
            const n = m.pos.length / 3;
            const geo = new PIXI.Geometry();
            const positions = new PIXI.Buffer(new Float32Array(n * 2) as unknown as PIXI.IArrayBuffer, false);
            geo.addAttribute("aVertexPosition", positions, 2);
            const fresh = (a: ArrayBufferView) => new PIXI.Buffer(a as unknown as PIXI.IArrayBuffer, !m.trail, false);
            const [uv, col] = [fresh(new Float32Array(m.uv)), fresh(new Float32Array(m.col ?? new Array(n * 4).fill(1)))];
            const culls = !m.trail && (m.cull === 1 || m.cull === 2);
            const idx = new PIXI.Buffer(new Uint16Array(m.idx) as unknown as PIXI.IArrayBuffer, !m.trail && !culls, true);
            geo.addAttribute("aUV", uv, 2);
            geo.addAttribute("aColor", col, 4);
            geo.addIndex(idx);
            const mat = m.mat;
            const grab = grabOf(m);
            if (grab) {
                const mapOf = (k: string): PIXI.Texture | null => (typeof mat[k] === "number" && loaded.has(mat[k] as number) ? new PIXI.Texture(loaded.get(mat[k] as number) as PIXI.BaseTexture) : null);
                const wrapOf = (k: string): [number, number] => {
                    const i = mat[k];
                    return typeof i === "number" ? [data.textureWrap[i] ?? 0, data.textureWrapV?.[i] ?? data.textureWrap[i] ?? 0] : [0, 0];
                };
                const params = grabParams(grab, vec(mat.distST, 4, [1, 1, 0, 0]), vec(mat.auxST, 4, [1, 1, 0, 0]));
                const shader = grabShader(params, { mask: mapOf("aux"), noise: mapOf("dist"), maskWrap: wrapOf("aux"), noiseWrap: wrapOf("dist") });
                const moved = new PIXI.Buffer(new Float32Array(n * 2) as unknown as PIXI.IArrayBuffer, false);
                geo.addAttribute("aMoved", moved, 2);
                const mesh = new EffectMesh(geo, shader);
                mesh.extraDraws = Math.max(0, Math.trunc(num(m.extraDraws, 0)));
                mesh.grab = grab.kind;
                mesh.blendMode = PIXI.BLEND_MODES.NORMAL;
                applyPassState(mesh, m.pass, "normal");
                rig.items.push({ mesh, positions, src: m, blank: m.held !== undefined, scrolls: [], grab: { params, moved }, ...(culls ? { faces: idx } : {}) });
                if (m.held !== undefined) noteHeld(m.held);
                return;
            }
            const name: MeshProgramName = isProgram(m.program) ? m.program : "plain";
            const unported = !isProgram(m.program) && m.held === undefined;
            const slot = (k: string) => texOf(mat[k], BLACK_SLOTS[name].includes(k) ? black : white);
            const rot = vec(mat.uvRot, 4, [0, 0, 0, 0]);
            const program = meshProgram(name);
            const shader = PIXI.Shader.from(program.vert, program.frag, {
                uMain: mat.mainFromCommand === true && command ? new PIXI.Texture(command) : texOf(mat.main),
                uDiss: slot("diss"),
                uDiss2: slot("diss2"),
                uDist: slot("dist"),
                uDist2: slot("dist2"),
                uAux: slot("aux"),
                uCh: [num(mat.mainCh, 0), num(mat.distCh, 0), num(mat.dissCh, 0), num(mat.auxCh, 0)],
                uOn: [name === "anchor" && mat.diss != null ? 1 : 0, name === "dissolveCd" ? num(mat.useDiss, 0) : name === "anchor" && mat.dist2 != null ? 1 : 0, mat.weighted === true ? 1 : 0, 0],
                uRamK: [num(mat.infMain, 1), num(mat.infDiss, 0), num(mat.opacity, 1), num(mat.colorACtrl, 0)],
                uRotOn: mat.uvRotOn === true ? 1 : 0,
                uRotMain: rotMat(rot[0]),
                uRotDiss: rotMat(rot[1]),
                uRotAux: rotMat(rot[2]),
                uRotDist: rotMat(rot[3]),
                uVLim: mat.mainFromCommand === true && command ? NO_V_LIM : mainVLim(data, mat.main, loaded.get(mat.main as number)?.height ?? 0),
                uSrcAlpha: m.blend[0] === 1 ? 0 : 1,
                uPassOut: passOut(m.pass),
                uAlpha: 1,
                uMainOff: [0, 0],
                uDissOff: [0, 0],
                uDistOff: [0, 0],
                uTween: [0, 0, 0, 0],
            });
            const mesh = new EffectMesh(geo, shader);
            mesh.extraDraws = Math.max(0, Math.trunc(num(m.extraDraws, 0)));
            mesh.blendMode = m.blend[1] === 1 ? PIXI.BLEND_MODES.ADD : PIXI.BLEND_MODES.NORMAL;
            applyPassState(mesh, m.pass, m.blend[1] === 1 ? "additive" : "normal");
            const scrolls = (m.scroll ?? []).filter((s) => s.key in ST_UNIFORM).map((s) => ({ s, at: meshScrollStart(s, vec(mat[s.key], 4, [1, 1, 0, 0])) }));
            rig.items.push({ mesh, positions, src: m, blank: m.held !== undefined || unported || (mat.mainFromCommand === true && !command), trail: m.trail ? { pts: [], uv, col, idx, at: -1 } : undefined, ...(culls ? { faces: idx } : {}), scrolls });
            if (m.held !== undefined) noteHeld(m.held);
            else if (unported) noteHeld(MESH_PROGRAM_NEED);
        });
        for (const h of data.held ?? []) noteHeld(h.need);
        rig.apply();
        return rig;
    }

    update(dt: number): void {
        this.time += dt;
        this.player.advance(dt);
        for (const it of this.items) for (const sc of it.scrolls) meshScrollFrame(sc.s, sc.at, dt);
        this.apply();
    }

    private apply(): void {
        const pose: Pose = this.player.pose();
        const worlds = worldMatrices(this.data, pose, this.turn);
        this.worlds = worlds;
        this.pose = pose;
        this.items.forEach((it, i) => {
            const on = !it.blank && this.player.visible(pose, i);
            it.mesh.visible = on;
            if (!on) return;
            const mat = { ...it.src.mat, ...pose.meshes[i].mat };
            if (it.trail && it.src.trail) {
                const w = worlds[it.src.node];
                const [at, life, block] = [[w[3], w[7], w[11]], num(mat.trailTime, 0), it.src.trail];
                if (this.time > it.trail.at) trailStep(it.trail.pts, at, this.time, life, block.minVertexDistance * block.unit, block.emitting);
                it.trail.at = this.time;
                const ribbon = trailRibbon(trailLine(it.trail.pts, at, this.time, life, block.emitting), block, num(mat.trailWidth, 1));
                it.mesh.visible = ribbon !== null;
                if (!ribbon) return;
                it.positions.update(ribbon.pos as unknown as PIXI.IArrayBuffer);
                it.trail.uv.update(ribbon.uv as unknown as PIXI.IArrayBuffer);
                it.trail.col.update(ribbon.col as unknown as PIXI.IArrayBuffer);
                it.trail.idx.update(ribbon.idx as unknown as PIXI.IArrayBuffer);
            } else {
                const xy = projectMesh(this.data, pose, i, this.turn, worlds);
                (it.positions.data as unknown as Float32Array).set(xy);
                it.positions.update();
                if (it.faces) {
                    const kept = culledIndices(it.src, xy, worlds[it.src.node]);
                    it.mesh.visible = kept.length > 0;
                    if (!kept.length) return;
                    it.faces.update(new Uint16Array(kept) as unknown as PIXI.IArrayBuffer);
                }
            }
            const u = it.mesh.shader.uniforms;
            if (it.grab) {
                this.moveGrab(it, worlds[it.src.node]);
                u.uDistST = vec(mat.distST, 4, [1, 1, 0, 0]);
                u.uMaskST = vec(mat.auxST, 4, [1, 1, 0, 0]);
                setGrabTime(it.mesh.shader, this.time);
                return;
            }
            const program = it.src.program as MeshProgramName;
            for (const [key, name] of Object.entries(ST_UNIFORM)) u[name] = vec(mat[key], 4, [1, 1, 0, 0]);
            for (const sc of it.scrolls) {
                const st = u[ST_UNIFORM[sc.s.key]] as number[];
                u[ST_UNIFORM[sc.s.key]] = [st[0], st[1], sc.at.z, sc.at.w];
            }
            u.uColor = vec(mat.color, 4, [0.5, 0.5, 0.5, 0.5]);
            u.uTint = u.uColor;
            u.uMask = [num(mat.amount, 0.5), num(mat.border, 0.1), num(mat.amount2, 0.5), num(mat.border2, 0.1)];
            u.uIntensity = vec(mat.intensity, 2, [0, 0]);
            u.uAnchor = vec(mat.anchor, 2, [0, 0]);
            u.uIntensity2 = vec(mat.intensity2, 2, [0, 0]);
            u.uAnchor2 = vec(mat.anchor2, 2, [0, 0]);
            const t = this.time;
            const tw = vec(mat.tween, 4, [0, 0, 0, 0]);
            u.uTween = tw.map((v) => timeTerm(t, v, program === "anchor"));
            const fract = SPEED_FRACT[program];
            const sp = vec(mat.speed, 6, [0, 0, 0, 0, 0, 0]).map((v) => (fract === undefined ? 0 : timeTerm(t, v, fract)));
            u.uMainOff = [sp[0], sp[1]];
            u.uDissOff = [sp[2], sp[3]];
            u.uDistOff = [sp[4], sp[5]];
            const k = u.uRamK as number[];
            k[3] = num(mat.colorACtrl, k[3]);
            k[2] = num(mat.opacity, k[2]);
        });
    }

    /** The vertices a grab mesh's program moves, on the same projection as the vertices themselves. */
    private moveGrab(it: Built, w: Mat34): void {
        const g = it.grab as NonNullable<Built["grab"]>;
        const pos = it.src.pos;
        const out = g.moved.data as unknown as Float32Array;
        for (let v = 0, o = 0; v < pos.length; v += 3, o += 2) {
            const [x, y, z] = grabMove(g.params, [pos[v], pos[v + 1], pos[v + 2]]);
            out[o] = w[0] * x + w[1] * y + w[2] * z + w[3];
            out[o + 1] = -(w[4] * x + w[5] * y + w[6] * z + w[7]);
        }
        g.moved.update();
    }

    /** Whether node `i` is active in the pose last applied (its own flag, not its ancestors'). */
    nodeActive(i: number): boolean {
        return this.pose?.nodes[i]?.active ?? this.data.nodes[i]?.active ?? true;
    }

    /** How far node `i` stands from its rest place in the pose last applied, px, y up. */
    travel(i: number): [number, number] | null {
        this.rest ??= worldMatrices(this.data, restPose(this.data), this.turn);
        return nodeTravel(this.worlds, this.rest, i);
    }

    /** How far node `i` has turned from its rest place in the pose last applied ({@link nodeSpin}). */
    spin(i: number): [Vec3, Vec3, Vec3] | null {
        this.rest ??= worldMatrices(this.data, restPose(this.data), this.turn);
        return nodeSpin(this.worlds, this.rest, i);
    }

    /** Node `i`'s in-plane turn and scale since rest in the pose last applied ({@link nodeReshape}). */
    reshape(i: number, mode: number): NodeReshape | null {
        this.rest ??= worldMatrices(this.data, restPose(this.data), this.turn);
        return this.pose ? nodeReshape(this.worlds, this.rest, this.pose, restPose(this.data), i, mode) : null;
    }

    destroy(): void {
        for (const it of this.items) it.mesh.destroy({ children: true });
        for (const bt of this.textures) bt.destroy();
        this.items.length = 0;
        this.textures.length = 0;
    }
}
