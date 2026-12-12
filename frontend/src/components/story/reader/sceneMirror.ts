/** Scene nodes as PixiJS display objects, reconciled by key: groups as containers with their matrix and filters, leaves as straight-alpha sprites, hosted trees in place and never owned. */
import type * as PIXI from "pixi.js";
import { type Affine, batchAlpha, bodyParts, faceUv, invert, leafByte, mul, type PlatePart, plateDraw, type Rect, type SceneFill, type SceneFilters, type SceneNode, type Size, tintBytes } from "./sceneGraph";

type Pixi = typeof PIXI;

/** Texture of a loaded url, null while it loads, false once it failed. */
export type TextureOf = (url: string) => PIXI.Texture | null | false;

export const RAMP_FRAG = `varying vec2 vTextureCoord;
uniform sampler2D uSampler;
uniform highp vec4 inputSize;
uniform highp vec4 outputFrame;
uniform highp mat3 uToBox;
uniform vec2 uRamp;
void main(void) {
    vec4 c = texture2D(uSampler, vTextureCoord);
    highp vec2 world = vTextureCoord * inputSize.xy + outputFrame.xy;
    highp float t = (uToBox * vec3(world, 1.0)).y;
    float k = clamp((t - uRamp.x) / (uRamp.y - uRamp.x), 0.0, 1.0);
    gl_FragColor = vec4(c.rgb * k, c.a);
}`;

/** World (CSS px) to the ramp box's fractions, column-major for `uToBox`: the box's own rows, whatever transform the slot carries. */
export function rampMatrix(world: Affine, box: { x: number; y: number; w: number; h: number }): Float32Array {
    const local = mul([1 / box.w, 0, 0, 1 / box.h, -box.x / box.w, -box.y / box.h], invert(world));
    return new Float32Array([local[0], local[1], 0, local[2], local[3], 0, local[4], local[5], 1]);
}

/** CSS `grayscale(a)` and `invert(a)` as a 5x4 colour matrix, the focus colour the DOM drew with. */
export function cssColorMatrix(kind: "grayscale" | "invert", amount: number): number[] {
    const a = Math.min(1, Math.max(0, amount));
    if (kind === "invert") {
        const s = 1 - 2 * a;
        return [s, 0, 0, 0, a, 0, s, 0, 0, a, 0, 0, s, 0, a, 0, 0, 0, 1, 0];
    }
    const k = 1 - a;
    return [0.2126 + 0.7874 * k, 0.7152 - 0.7152 * k, 0.0722 - 0.0722 * k, 0, 0, 0.2126 - 0.2126 * k, 0.7152 + 0.2848 * k, 0.0722 - 0.0722 * k, 0, 0, 0.2126 - 0.2126 * k, 0.7152 - 0.7152 * k, 0.0722 + 0.9278 * k, 0, 0, 0, 0, 0, 1, 0];
}

/** PixiJS's blur strength for a gaussian of `sigma` px: `passes` 5-tap passes of spacing strength / passes, variance 1.670026 s^2 each. */
export const blurStrength = (sigma: number, passes: number): number => sigma * Math.sqrt(passes / 1.670026);

export const BLUR_PASSES = 4;

interface Held {
    kind: SceneNode["kind"];
    obj: PIXI.Container;
    seen: number;
}

export interface MirrorLook {
    tint: number;
    blend: PIXI.BLEND_MODES;
    /** The batch plugin its plain sprites draw through. */
    plugin?: string;
    /** `SoftItem` leaves (post-display types 2, 4, 5: bodies and `soft` plates, the large background's panels and CG items) take `mat_ghost_front`: one quad through the rim program; `SolidItem` ones keep the back program's sprites. */
    rim?: boolean;
}

/** `mat_ghost_front`: `_RimScale` 3, `_RimLerp` 1 (keyword DISTORT). */
export const GHOST_RIM = { scale: 3, lerp: 1 } as const;

export const GHOST_RIM_VERT = `precision highp float;
attribute vec2 aVertexPosition;
attribute vec2 aTextureCoord;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform vec4 uDynST;
varying vec4 vUv;
void main(void) {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aVertexPosition, 1.0)).xy, 0.0, 1.0);
    vUv.zw = aTextureCoord * uDynST.xy + uDynST.zw;
    vUv.xy = aTextureCoord;
}`;

/** The AlphaGhost DISTORT fragment in its own statement order: each tap takes the face texture where its face coordinate lies in the unit square, else the body's; four diagonal taps at `_RimScale` texels and the centre are summed, clamped, the texel discarded under 0.01, and the alpha lerped from the centre by `_RimLerp`. */
export const GHOST_RIM_FRAG = `precision highp float;
varying vec4 vUv;
uniform sampler2D uMain;
uniform sampler2D uDyn;
uniform vec2 uMainTexel;
uniform vec2 uDynTexel;
uniform float uRimScale;
uniform float uRimLerp;
uniform float uAlpha;
uniform float uUseAlpha;
float inUnit(vec2 p) {
    return (p.x >= 0.0 ? 1.0 : 0.0) * (p.y >= 0.0 ? 1.0 : 0.0) * (1.0 >= p.x ? 1.0 : 0.0) * (1.0 >= p.y ? 1.0 : 0.0);
}
float pick(vec4 t) {
    float v = (1.0 - uUseAlpha) * t.w;
    return t.x * uUseAlpha + v;
}
float tap(vec2 m, vec2 d) {
    float own = pick(texture2D(uMain, m));
    float dyn = pick(texture2D(uDyn, d));
    return inUnit(d) * (dyn - own) + own;
}
void main(void) {
    vec2 dm = uMainTexel * vec2(uRimScale);
    vec2 dd = uDynTexel * vec2(uRimScale);
    float sum = tap(dm + vUv.xy, dd + vUv.zw);
    sum = tap(dm * vec2(-1.0, 1.0) + vUv.xy, dd * vec2(-1.0, 1.0) + vUv.zw) + sum;
    sum = tap(dm * vec2(1.0, -1.0) + vUv.xy, dd * vec2(1.0, -1.0) + vUv.zw) + sum;
    sum = tap(-dm + vUv.xy, -dd + vUv.zw) + sum;
    float centre = tap(vUv.xy, vUv.zw);
    sum = clamp(sum + centre, 0.0, 1.0);
    if (sum - 0.00999999978 < 0.0) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, (uRimLerp * (sum - centre) + centre) * uAlpha);
}`;

/** What one soft leaf's front ghost reads as `SetTextures` (0x4a9c9e4) binds it: the alpha-split textures with `_UseAlphaTex` 1, else the colour ones with 0, and the face's scale and offset from the quad's uvs (offset -1 without a face, so no tap takes it). */
export interface RimQuad {
    rect: Rect;
    uv: readonly [number, number, number, number];
    main: string;
    dyn: string | null;
    dynST: readonly [number, number, number, number];
    useAlpha: 0 | 1;
}

export function rimQuad(n: Exclude<SceneNode, { kind: "group" | "hosted" | "fill" }>, sizeOf: (url: string) => Size | undefined): RimQuad | null {
    if (n.kind === "plate") {
        const d = plateDraw(n, sizeOf(n.url));
        return d ? { rect: d.rect, uv: d.uv, main: n.url, dyn: null, dynST: [0, 0, -1, -1], useAlpha: 0 } : null;
    }
    const useAlpha = n.alphaUrl ? 1 : 0;
    const main = n.alphaUrl ?? n.bodyUrl;
    const face = faceUv(n, n.size ?? sizeOf(n.bodyUrl) ?? { w: 0, h: 0 });
    const dyn = useAlpha ? n.faceAlphaUrl : n.faceUrl;
    if (!face || !n.faceUrl || !dyn) return { rect: n.box, uv: [0, 0, 1, 1], main, dyn: null, dynST: [0, 0, -1, -1], useAlpha };
    const [l, t, r, b] = face;
    return { rect: n.box, uv: [0, 0, 1, 1], main, dyn, dynST: [1 / (r - l), 1 / (b - t), -l / (r - l), -t / (b - t)], useAlpha };
}

const softLeaf = (n: Exclude<SceneNode, { kind: "group" | "hosted" | "fill" }>): boolean => n.kind === "body" || (n.soft === true && !n.tile);

export class SceneMirror {
    private readonly held = new Map<string, Held>();
    private pass = 0;
    private readonly blurs = new WeakMap<PIXI.Container, PIXI.Filter>();
    private readonly colors = new WeakMap<PIXI.Container, PIXI.Filter>();
    private readonly ramps = new WeakMap<PIXI.Container, PIXI.Filter>();
    private readonly hosted = new WeakSet<PIXI.DisplayObject>();
    private readonly masks = new WeakMap<PIXI.Container, PIXI.Graphics>();
    private readonly grades = new Map<string, PIXI.Texture>();

    constructor(
        private readonly P: Pixi,
        readonly root: PIXI.Container,
        private readonly textureOf: TextureOf,
        private readonly sizeOf: (url: string) => Size | undefined,
        private readonly resolution: number,
        private readonly look?: MirrorLook,
    ) {}

    sync(nodes: readonly SceneNode[], rootMatrix: Affine): void {
        this.pass += 1;
        setMatrix(this.P, this.root, rootMatrix);
        this.fill(this.root, nodes, 1, rootMatrix);
        for (const [key, h] of this.held)
            if (h.seen !== this.pass) {
                this.drop(h.obj);
                this.held.delete(key);
            }
    }

    private fill(parent: PIXI.Container, nodes: readonly SceneNode[], groups: number, world: Affine, mask: PIXI.Graphics | null = null): void {
        const kids: PIXI.DisplayObject[] = mask ? [mask] : [];
        for (const n of nodes) {
            if (n.kind === "hosted") {
                const own = n.object as PIXI.Container;
                this.hosted.add(own);
                kids.push(own);
                continue;
            }
            const obj = this.take(n);
            if (n.kind === "group") {
                const m = n.matrix ?? [1, 0, 0, 1, 0, 0];
                setMatrix(this.P, obj, m);
                const w = mul(world, m);
                this.filtersOf(obj, n.filters, w);
                this.fill(obj, n.children, n.group === undefined ? groups : Math.fround(groups * Math.fround(n.group)), w, this.clipOf(obj, n.clip));
            } else if (n.kind === "fill") this.paint(obj, n, groups);
            else this.leaves(obj, n, groups);
            kids.push(obj);
        }
        const same = parent.children.length === kids.length && kids.every((k, i) => parent.children[i] === k);
        if (!same) {
            parent.removeChildren();
            if (kids.length > 0) parent.addChild(...kids);
        }
    }

    /** A clipped group's mask: an axis-aligned rect, which PixiJS draws as a scissor (a stencil only under a turn). */
    private clipOf(obj: PIXI.Container, clip: Rect | undefined): PIXI.Graphics | null {
        let g = this.masks.get(obj);
        if (!clip) {
            if (g) {
                obj.mask = null;
                g.destroy();
                this.masks.delete(obj);
            }
            return null;
        }
        const key = `${clip.x},${clip.y},${clip.w},${clip.h}`;
        if (!g) {
            g = new this.P.Graphics();
            this.masks.set(obj, g);
        }
        if (g.name !== key) {
            g.clear().beginFill(0xffffff).drawRect(clip.x, clip.y, clip.w, clip.h).endFill();
            g.name = key;
        }
        if (obj.mask !== g) obj.mask = g;
        return g;
    }

    /** A fill: white scaled to its rect and tinted, or a two-texel column stretched between its texel centres for a grade. */
    private paint(holder: PIXI.Container, n: SceneFill, groups: number): void {
        let s = holder.children[0] as PIXI.Sprite | undefined;
        if (!s) {
            s = new this.P.Sprite(this.P.Texture.WHITE);
            holder.addChild(s);
        }
        s.texture = n.to ? this.grade(n.rgb, n.to) : this.P.Texture.WHITE;
        s.tint = this.look ? this.look.tint : n.to ? 0xffffff : (n.rgb[0] << 16) | (n.rgb[1] << 8) | n.rgb[2];
        s.position.set(n.rect.x, n.rect.y);
        s.width = n.rect.w;
        s.height = n.rect.h;
        s.alpha = batchAlpha(leafByte(n.alpha, groups));
        s.blendMode = this.look ? this.look.blend : this.P.BLEND_MODES.NORMAL;
        if (this.look?.plugin) s.pluginName = this.look.plugin;
    }

    private grade(top: readonly number[], bottom: readonly number[]): PIXI.Texture {
        const key = [...top, ...bottom].join(",");
        let t = this.grades.get(key);
        if (!t) {
            const base = this.P.BaseTexture.fromBuffer(new Uint8Array([top[0], top[1], top[2], 255, bottom[0], bottom[1], bottom[2], 255]), 1, 2, { scaleMode: this.P.SCALE_MODES.LINEAR, mipmap: this.P.MIPMAP_MODES.OFF, wrapMode: this.P.WRAP_MODES.CLAMP, alphaMode: this.P.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA });
            t = new this.P.Texture(base, new this.P.Rectangle(0, 0.5, 1, 1));
            this.grades.set(key, t);
        }
        return t;
    }

    private take(n: Exclude<SceneNode, { kind: "hosted" }>): PIXI.Container {
        const key = `${n.kind}:${n.key}`;
        let h = this.held.get(key);
        if (!h) {
            h = { kind: n.kind, obj: new this.P.Container(), seen: 0 };
            this.held.set(key, h);
        }
        h.seen = this.pass;
        return h.obj;
    }

    private leaves(holder: PIXI.Container, n: Exclude<SceneNode, { kind: "group" | "hosted" | "fill" }>, groups: number): void {
        const byte = leafByte(n.alpha, groups);
        if (this.look?.rim && softLeaf(n)) {
            this.rim(holder, n, byte);
            return;
        }
        const [r, g, b] = tintBytes(n.tint);
        const parts: PlatePart[] = [];
        if (n.kind === "plate") {
            const d = plateDraw(n, this.sizeOf(n.url));
            if (d) parts.push({ url: n.url, rect: d.rect, uv: d.uv, role: "plate" });
        } else parts.push(...bodyParts(n, n.size ?? this.sizeOf(n.bodyUrl) ?? { w: 0, h: 0 }));
        const tile = n.kind === "plate" ? n.tile : undefined;
        const kids = holder.children as PIXI.Sprite[];
        while (kids.length > parts.length) kids[kids.length - 1].destroy();
        const bases = parts.map((p) => this.textureOf(p.url));
        const ready = n.kind !== "body" || bases.every((t) => t !== null);
        parts.forEach((p, i) => {
            const base = ready ? bases[i] : null;
            let s = kids[i];
            const wantTile = tile !== undefined;
            if (s && s instanceof this.P.TilingSprite !== wantTile) {
                s.destroy();
                s = undefined as unknown as PIXI.Sprite;
            }
            if (!s) {
                s = wantTile ? new this.P.TilingSprite(this.P.Texture.EMPTY, 1, 1) : new this.P.Sprite(this.P.Texture.EMPTY);
                holder.addChildAt(s, i);
            }
            const tex = base ? frameOf(this.P, base, p.uv) : null;
            s.texture = tex ?? this.P.Texture.EMPTY;
            s.visible = tex !== null;
            s.position.set(p.rect.x, p.rect.y);
            s.width = p.rect.w;
            s.height = p.rect.h;
            if (s instanceof this.P.TilingSprite && tile && tex) {
                s.tileScale.set(tile.w / tex.width, tile.h / tex.height);
                s.tilePosition.set(0, p.rect.h % tile.h);
            }
            s.alpha = batchAlpha(byte);
            s.tint = this.look ? this.look.tint : (r << 16) | (g << 8) | b;
            s.blendMode = this.look ? this.look.blend : this.P.BLEND_MODES.NORMAL;
            if (this.look?.plugin && !(s instanceof this.P.TilingSprite)) s.pluginName = this.look.plugin;
        });
    }

    /** A soft leaf's front ghost: one quad over the leaf through the rim program, its vertex alpha the leaf's byte. */
    private rim(holder: PIXI.Container, n: Exclude<SceneNode, { kind: "group" | "hosted" | "fill" }>, byte: number): void {
        const P = this.P;
        let mesh = holder.children[0] as PIXI.Mesh<PIXI.Shader> | undefined;
        if (!(mesh instanceof P.Mesh) || holder.children.length !== 1) {
            for (const k of [...holder.children]) k.destroy();
            const geometry = new P.Geometry()
                .addAttribute("aVertexPosition", new Float32Array(8), 2)
                .addAttribute("aTextureCoord", new Float32Array(8), 2)
                .addIndex(new Uint16Array([0, 1, 2, 0, 2, 3]) as unknown as PIXI.IArrayBuffer);
            const shader = P.Shader.from(GHOST_RIM_VERT, GHOST_RIM_FRAG, { uMain: P.Texture.EMPTY, uDyn: P.Texture.EMPTY, uMainTexel: new Float32Array(2), uDynTexel: new Float32Array(2), uDynST: new Float32Array(4), uRimScale: GHOST_RIM.scale, uRimLerp: GHOST_RIM.lerp, uAlpha: 0, uUseAlpha: 0 });
            mesh = new P.Mesh(geometry, shader as unknown as PIXI.MeshMaterial) as unknown as PIXI.Mesh<PIXI.Shader>;
            holder.addChild(mesh);
        }
        const q = rimQuad(n, this.sizeOf);
        const main = q ? this.textureOf(q.main) : null;
        const dyn = q?.dyn ? this.textureOf(q.dyn) : null;
        const ready = !!q && !!main && (!q.dyn || !!dyn);
        mesh.visible = ready;
        mesh.blendMode = (this.look as MirrorLook).blend;
        if (!ready || !q || !main) return;
        const { x, y, w, h } = q.rect;
        const [u0, v0, u1, v1] = q.uv;
        mesh.geometry.getBuffer("aVertexPosition").update(new Float32Array([x, y, x + w, y, x + w, y + h, x, y + h]) as unknown as PIXI.IArrayBuffer);
        mesh.geometry.getBuffer("aTextureCoord").update(new Float32Array([u0, v0, u1, v0, u1, v1, u0, v1]) as unknown as PIXI.IArrayBuffer);
        const texel = (t: PIXI.Texture): Float32Array => new Float32Array([1 / t.baseTexture.realWidth, 1 / t.baseTexture.realHeight]);
        const u = mesh.shader.uniforms;
        u.uMain = main;
        u.uDyn = dyn || P.Texture.EMPTY;
        u.uUseAlpha = q.useAlpha;
        u.uMainTexel = texel(main);
        u.uDynTexel = dyn ? texel(dyn) : new Float32Array(2);
        u.uDynST = new Float32Array(q.dynST);
        u.uAlpha = byte / 255;
    }

    private filtersOf(obj: PIXI.Container, f: SceneFilters | undefined, world: Affine): void {
        const out: PIXI.Filter[] = [];
        if (f?.blur && f.blur > 0) {
            let blur = this.blurs.get(obj) as PIXI.BlurFilter | undefined;
            if (!blur) {
                blur = new this.P.BlurFilter(0, BLUR_PASSES, this.resolution);
                this.blurs.set(obj, blur);
            }
            blur.blur = blurStrength(f.blur, BLUR_PASSES);
            out.push(blur);
        }
        if (f?.color && f.color.amount > 0) {
            let color = this.colors.get(obj) as PIXI.ColorMatrixFilter | undefined;
            if (!color) {
                color = new this.P.ColorMatrixFilter();
                color.resolution = this.resolution;
                this.colors.set(obj, color);
            }
            color.matrix = cssColorMatrix(f.color.kind, f.color.amount) as PIXI.ColorMatrix;
            out.push(color);
        }
        if (f?.ramp) {
            let ramp = this.ramps.get(obj);
            if (!ramp) {
                ramp = new this.P.Filter(undefined, RAMP_FRAG, { uToBox: new Float32Array(9), uRamp: new Float32Array(2) });
                ramp.resolution = this.resolution;
                this.ramps.set(obj, ramp);
            }
            ramp.uniforms.uToBox = rampMatrix(world, f.ramp.box);
            ramp.uniforms.uRamp = new Float32Array([f.ramp.start, f.ramp.end]);
            out.push(ramp);
        }
        const now = obj.filters ?? [];
        if (now.length !== out.length || now.some((x, i) => x !== out[i])) obj.filters = out.length > 0 ? out : null;
    }

    /** A holder goes with its own children; a hosted tree under it is only let go, its owner destroys it. */
    private drop(obj: PIXI.Container): void {
        this.unhost(obj);
        obj.destroy({ children: true });
    }

    private unhost(obj: PIXI.Container): void {
        for (const c of [...obj.children]) {
            if (this.hosted.has(c)) obj.removeChild(c);
            else this.unhost(c as PIXI.Container);
        }
    }

    destroy(): void {
        this.unhost(this.root);
        for (const h of this.held.values()) this.drop(h.obj);
        this.held.clear();
        this.root.removeChildren();
        for (const t of this.grades.values()) t.destroy(true);
        this.grades.clear();
    }

    get size(): number {
        return this.held.size;
    }
}

function setMatrix(P: Pixi, obj: PIXI.Container, m: Affine): void {
    obj.transform.setFromMatrix(new P.Matrix(m[0], m[1], m[2], m[3], m[4], m[5]));
}

const frames = new WeakMap<PIXI.Texture, Map<string, PIXI.Texture>>();

function frameOf(P: Pixi, base: PIXI.Texture, uv: readonly number[]): PIXI.Texture {
    if (uv[0] === 0 && uv[1] === 0 && uv[2] === 1 && uv[3] === 1) return base;
    const key = uv.join(",");
    let byKey = frames.get(base);
    if (!byKey) {
        byKey = new Map();
        frames.set(base, byKey);
    }
    let t = byKey.get(key);
    if (!t) {
        const w = base.width;
        const h = base.height;
        t = new P.Texture(base.baseTexture, new P.Rectangle(uv[0] * w, uv[1] * h, (uv[2] - uv[0]) * w, (uv[3] - uv[1]) * h));
        byKey.set(key, t);
    }
    return t;
}
