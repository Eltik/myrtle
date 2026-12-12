/** A prefab's `SkeletonGraphic`: posed by the spine 3.8 runtime on the stage clock and meshed as spine-unity's `MeshGenerator` does, into the rig's own canvas. */
import * as PIXI from "pixi.js";
import { patchSpine38NoScaleUnderFlattenedParent } from "#/components/operators/detail/impl/components/chibi/noScaleFix";
import { patchSpine38PathConstraint } from "#/components/operators/detail/impl/components/chibi/pathConstraintFix";
import { type Affine, apply, canvasByte, type UiSkeleton } from "#/lib/story/uiPrefab";
import { type AtlasRegion, clipConvex, meshUVs, parseAtlas, skeletonUnit, triangulate, vertexColor32 } from "#/lib/story/uiSkeleton";
import { UI_SKELETON_FRAG, UI_VERT } from "./uiShaders";

type Runtime = typeof import("@pixi-spine/runtime-3.8");
type Skeleton = InstanceType<Runtime["Skeleton"]>;
type AnimationState = InstanceType<Runtime["AnimationState"]>;
type Slot = Skeleton["slots"][number];

let runtime: Promise<{ rt: Runtime; yDown: boolean }> | null = null;

function loadRuntime(): Promise<{ rt: Runtime; yDown: boolean }> {
    runtime ??= Promise.all([import("@pixi-spine/runtime-3.8"), import("pixi-spine")]).then(([rt, ps]) => ({ rt, yDown: ps.settings.yDown }));
    return runtime;
}

const QUAD = [0, 1, 2, 2, 3, 0];

/** Accumulated seconds a `SkeletonGraphic` has updated: Unity calls its `Update` only while the object is active in the hierarchy, and a clock that steps back starts it over. */
export class ActiveClock {
    seconds = 0;
    private last: number | null = null;

    step(active: boolean, time: number, held: boolean): boolean {
        const dt = this.last === null ? 0 : time - this.last;
        this.last = time;
        if (dt < 0) {
            this.seconds = 0;
            return true;
        }
        if (active && !held) this.seconds += dt;
        return false;
    }
}

export class UiSkeletonDraw {
    readonly mesh: PIXI.Mesh<PIXI.Shader>;
    readonly clock = new ActiveClock();
    private readonly geo = new PIXI.Geometry();
    private readonly pos = new PIXI.Buffer(new Float32Array(0) as unknown as PIXI.IArrayBuffer, false);
    private readonly uv = new PIXI.Buffer(new Float32Array(0) as unknown as PIXI.IArrayBuffer, false);
    private readonly col = new PIXI.Buffer(new Float32Array(0) as unknown as PIXI.IArrayBuffer, false);
    private readonly root = new PIXI.Buffer(new Float32Array(0) as unknown as PIXI.IArrayBuffer, false);
    private readonly index = new PIXI.Buffer(new Uint32Array(0) as unknown as PIXI.IArrayBuffer, true, true);
    private cap = 0;
    private icap = 0;
    private readonly state: AnimationState;
    private posed = 0;
    private readonly scratch = new Float32Array(4096);

    private constructor(
        readonly spec: UiSkeleton,
        private readonly rt: Runtime,
        private readonly yDown: boolean,
        private readonly skeleton: Skeleton,
        private readonly uvs: WeakMap<object, Float32Array>,
        page: PIXI.Texture,
    ) {
        this.state = this.freshState();
        this.geo.addAttribute("aVertexPosition", this.pos, 2);
        this.geo.addAttribute("aUV", this.uv, 2);
        this.geo.addAttribute("aColor", this.col, 4);
        this.geo.addAttribute("aRoot", this.root, 2);
        this.geo.addIndex(this.index);
        const shader = PIXI.Shader.from(UI_VERT, UI_SKELETON_FRAG, {
            uMain: page,
            uTint: spec.tint,
            uStraight: spec.straight ? 1 : 0,
            uCanvasGroup: spec.canvasGroup ? 1 : 0,
            uAlphaClip: spec.alphaClip ? 1 : 0,
            uClip: [0, 0, 0, 0],
            uClipK: [0, 0],
            uClipOn: 0,
            uSrcAlpha: 1,
        });
        this.mesh = new PIXI.Mesh(this.geo, shader);
        this.mesh.blendMode = PIXI.BLEND_MODES.NORMAL;
        this.mesh.visible = false;
    }

    /** Null when the atlas is not one page of exactly the page texture's size, or a region it names is missing: such a skeleton is not drawn. */
    static async load(spec: UiSkeleton, base: string, page: PIXI.Texture, signal: AbortSignal): Promise<UiSkeletonDraw | null> {
        const [{ rt, yDown }, json, atlasText] = await Promise.all([loadRuntime(), fetch(`${base}/${spec.json}`, { signal }).then((r) => (r.ok ? r.text() : null)), fetch(`${base}/${spec.atlas}`, { signal }).then((r) => (r.ok ? r.text() : null))]);
        if (json === null || atlasText === null) return null;
        const atlas = parseAtlas(atlasText);
        if (!atlas || atlas.page !== spec.pageName || atlas.size[0] !== page.baseTexture.width || atlas.size[1] !== page.baseTexture.height) return null;
        const region = (path: string): AtlasRegion => {
            const r = atlas.regions.get(path);
            if (!r) throw new Error(`atlas region ${path}`);
            return r;
        };
        const loader = {
            newRegionAttachment: (_s: unknown, name: string, path: string) => {
                const a = new rt.RegionAttachment(name);
                a.setRegion(region(path) as never);
                return a;
            },
            newMeshAttachment: (_s: unknown, name: string, path: string) => {
                const a = new rt.MeshAttachment(name);
                a.region = region(path) as never;
                return a;
            },
            newBoundingBoxAttachment: (_s: unknown, name: string) => new rt.BoundingBoxAttachment(name),
            newPathAttachment: (_s: unknown, name: string) => new rt.PathAttachment(name),
            newPointAttachment: (_s: unknown, name: string) => new rt.PointAttachment(name),
            newClippingAttachment: (_s: unknown, name: string) => new rt.ClippingAttachment(name),
        };
        let data: InstanceType<Runtime["SkeletonData"]>;
        try {
            const reader = new rt.SkeletonJson(loader as never);
            reader.scale = 1;
            data = reader.readSkeletonData(JSON.parse(json));
        } catch {
            return null;
        }
        const uvs = new WeakMap<object, Float32Array>();
        for (const skin of data.skins) {
            for (const { attachment } of skin.getAttachments()) {
                if (attachment instanceof rt.RegionAttachment) attachment.updateOffset();
                else if (attachment instanceof rt.MeshAttachment) uvs.set(attachment, meshUVs(attachment.region as unknown as AtlasRegion, attachment.regionUVs));
            }
        }
        const skeleton = new rt.Skeleton(data);
        skeleton.scaleX = spec.flip[0] ? -1 : 1;
        skeleton.scaleY = spec.flip[1] ? -1 : 1;
        if (spec.skin) skeleton.setSkinByName(spec.skin);
        patchSpine38PathConstraint({ skeleton });
        patchSpine38NoScaleUnderFlattenedParent({ skeleton }, yDown);
        return new UiSkeletonDraw(spec, rt, yDown, skeleton, uvs, page);
    }

    private freshState(): AnimationState {
        const state = new this.rt.AnimationState(new this.rt.AnimationStateData(this.skeleton.data));
        const anim = this.spec.animation ? this.skeleton.data.findAnimation(this.spec.animation) : null;
        if (anim) state.setAnimationWith(0, anim, this.spec.loop);
        return state;
    }

    /** `SkeletonGraphic.Update(deltaTime)`: the state advances by `deltaTime * timeScale`, applies, and the bones update. */
    pose(seconds: number): void {
        const target = seconds * this.spec.timeScale;
        this.state.update(target - this.posed);
        this.posed = target;
        this.state.apply(this.skeleton);
        this.skeleton.updateWorldTransform();
    }

    private grow(verts: number, idx: number): void {
        if (verts > this.cap) {
            let cap = Math.max(256, this.cap);
            while (cap < verts) cap *= 2;
            this.cap = cap;
            for (const [b, w] of [
                [this.pos, 2],
                [this.uv, 2],
                [this.col, 4],
                [this.root, 2],
            ] as const) {
                const next = new Float32Array(cap * w);
                next.set(b.data as unknown as Float32Array);
                b.data = next as unknown as PIXI.ITypedArray;
            }
        }
        if (idx > this.icap) {
            let cap = Math.max(512, this.icap);
            while (cap < idx) cap *= 2;
            this.icap = cap;
            const next = new Uint32Array(cap);
            next.set(this.index.data as unknown as Uint32Array);
            this.index.data = next as unknown as PIXI.ITypedArray;
        }
    }

    /** Meshes the posed skeleton at the node: skeleton units scaled by {@link skeletonUnit} about the RectTransform pivot, through `world` to root space and `toScreen` to stage pixels. `color` is the graphic colour (the skeleton colour), `alpha` the inherited CanvasGroup alpha. */
    draw(world: Affine, toScreen: (x: number, y: number) => [number, number], color: readonly number[], alpha: number, clip: [number, number, number, number] | null, clipK: [number, number] = [0, 0]): void {
        const rt = this.rt;
        const k = skeletonUnit(this.spec.scale);
        const ky = this.yDown ? -k : k;
        const sk = [color[0], color[1], color[2], color[3]];
        let nv = 0;
        let ni = 0;
        let clipping: { pieces: number[][]; end: unknown } | null = null;
        const emit = (x: number, y: number, u: number, v: number, c: readonly number[]) => {
            const [rx, ry] = apply(world, x, y);
            const [sx, sy] = toScreen(rx, ry);
            this.grow(nv + 1, ni);
            const pos = this.pos.data as unknown as Float32Array;
            const uv = this.uv.data as unknown as Float32Array;
            const col = this.col.data as unknown as Float32Array;
            const root = this.root.data as unknown as Float32Array;
            pos[2 * nv] = sx;
            pos[2 * nv + 1] = sy;
            uv[2 * nv] = u;
            uv[2 * nv + 1] = v;
            root[2 * nv] = rx;
            root[2 * nv + 1] = ry;
            col.set(c, 4 * nv);
            return nv++;
        };
        const tri = (a: number, b: number, c: number) => {
            this.grow(nv, ni + 3);
            const idx = this.index.data as unknown as Uint32Array;
            idx[ni++] = a;
            idx[ni++] = b;
            idx[ni++] = c;
        };
        const local = (w: Float32Array, n: number) => {
            for (let i = 0; i < n; i += 2) {
                w[i] *= k;
                w[i + 1] *= ky;
            }
        };
        const endClip = (slot: Slot) => {
            if (clipping && clipping.end === slot.data) clipping = null;
        };
        for (const slot of this.skeleton.drawOrder) {
            if (!slot.bone.active) {
                endClip(slot);
                continue;
            }
            const att = slot.getAttachment();
            if (att instanceof rt.ClippingAttachment) {
                if (this.spec.clipping && !clipping) {
                    const poly = new Float32Array(att.worldVerticesLength);
                    att.computeWorldVertices(slot, 0, att.worldVerticesLength, poly, 0, 2);
                    local(poly, poly.length);
                    clipping = { pieces: triangulate(poly), end: att.endSlot };
                }
                continue;
            }
            let n: number;
            let uvs: ArrayLike<number>;
            let tris: ArrayLike<number>;
            let ac: { r: number; g: number; b: number; a: number };
            const w = this.scratch;
            if (att instanceof rt.RegionAttachment) {
                att.computeWorldVertices(slot.bone, w, 0, 2);
                n = 8;
                uvs = att.uvs;
                tris = QUAD;
                ac = att.color;
            } else if (att instanceof rt.MeshAttachment && att.worldVerticesLength <= w.length) {
                n = att.worldVerticesLength;
                att.computeWorldVertices(slot, 0, n, w, 0, 2);
                uvs = this.uvs.get(att) ?? new Float32Array(n);
                tris = att.triangles;
                ac = att.color;
            } else {
                endClip(slot);
                continue;
            }
            local(w, n);
            const sc = slot.color;
            const c32 = vertexColor32(sk, [sc.r, sc.g, sc.b, sc.a], [ac.r, ac.g, ac.b, ac.a], this.spec.pma, slot.data.blendMode === PIXI.BLEND_MODES.ADD);
            const c = [c32[0] / 255, c32[1] / 255, c32[2] / 255, canvasByte(c32[3], alpha) / 255];
            const pieces: number[][] | null = (clipping as { pieces: number[][] } | null)?.pieces ?? null;
            if (!pieces) {
                const first = nv;
                for (let i = 0; i < n / 2; i++) emit(w[2 * i], w[2 * i + 1], uvs[2 * i], uvs[2 * i + 1], c);
                for (let i = 0; i < tris.length; i += 3) tri(first + tris[i], first + tris[i + 1], first + tris[i + 2]);
            } else {
                for (let i = 0; i < tris.length; i += 3) {
                    const t = [tris[i], tris[i + 1], tris[i + 2]];
                    const poly = t.flatMap((j) => [w[2 * j], w[2 * j + 1], uvs[2 * j], uvs[2 * j + 1]]);
                    const xs = [poly[0], poly[4], poly[8]];
                    const ys = [poly[1], poly[5], poly[9]];
                    for (const piece of pieces) {
                        if (Math.max(piece[0], piece[2], piece[4]) < Math.min(...xs) || Math.min(piece[0], piece[2], piece[4]) > Math.max(...xs) || Math.max(piece[1], piece[3], piece[5]) < Math.min(...ys) || Math.min(piece[1], piece[3], piece[5]) > Math.max(...ys)) continue;
                        const out = clipConvex(poly, piece);
                        const m = out.length / 4;
                        if (m < 3) continue;
                        const first = nv;
                        for (let j = 0; j < m; j++) emit(out[4 * j], out[4 * j + 1], out[4 * j + 2], out[4 * j + 3], c);
                        for (let j = 1; j < m - 1; j++) tri(first, first + j, first + j + 1);
                    }
                }
            }
            endClip(slot);
        }
        this.pos.update();
        this.uv.update();
        this.col.update();
        this.root.update();
        this.index.update();
        this.mesh.size = ni;
        const u = this.mesh.shader.uniforms;
        u.uClipOn = clip && this.spec.maskable ? 1 : 0;
        if (clip) {
            u.uClip = clip;
            u.uClipK = clipK;
        }
    }

    destroy(): void {
        this.mesh.destroy();
        this.geo.destroy();
    }
}
