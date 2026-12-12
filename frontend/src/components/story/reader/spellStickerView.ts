/** One spell sticker prefab on its own Pixi canvas: the exported Images through the UI prefab rig, the two Texts laid out as the legacy generator does and drawn with the client fonts into textures, all under the prefab's stencil chain. */
import * as PIXI from "pixi.js";
import { CANVAS_H, CANVAS_W } from "#/lib/story/canvas";
import type { Spell } from "#/lib/story/displays";
import { baselines, covers, type Ink, ITALIC_SHEAR } from "#/lib/story/legacyText";
import type { SpellGroup } from "#/lib/story/spellLayout";
import { spellGroup } from "#/lib/story/spellLayout";
import { materialStencil, type SpellDoc, type SpellGroupPlan, type StencilState, spellBox, spellGroups, spellRuns, stencilAlphaClips, uiStencilState } from "#/lib/story/spellSticker";
import { ClipPlayer, type NodePose, type Placed } from "#/lib/story/uiPrefab";
import { additiveOverPage, claimContext } from "./effectStage";
import type { SpellFont } from "./spellFonts";
import { noteHeld } from "./storyNeeds";
import { joinSharing, UiPrefabRig } from "./uiPrefabRig";
import { UI_VERT } from "./uiShaders";

export function heldSticker(doc: SpellDoc): boolean {
    if (doc.held === undefined) return false;
    noteHeld(doc.held);
    joinSharing({}, doc.meshGroups ?? []);
    return true;
}

type SpellClock = () => number | null;

const TEXT_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec4 vColor;
varying vec2 vRoot;
uniform sampler2D uMain;
uniform vec4 uClip;
uniform float uClipOn;
uniform float uAlphaClip;
void main() {
    vec4 c = texture2D(uMain, vUV) * vColor;
    if (uClipOn > 0.5) {
        vec2 inside = step(uClip.xy, vRoot) * step(vRoot, uClip.zw);
        c *= inside.x * inside.y;
    }
    if (uAlphaClip > 0.5 && c.a - 0.001 < 0.0) discard;
    gl_FragColor = c;
}
`;

interface TextDraw {
    plan: SpellGroupPlan;
    font: SpellFont;
    layout: SpellGroup;
    canvas: HTMLCanvasElement;
    texture: PIXI.Texture;
    mesh: PIXI.Mesh<PIXI.Shader>;
    pos: PIXI.Buffer;
    root: PIXI.Buffer;
    col: PIXI.Buffer;
    key: string;
    box: [number, number, number, number];
}

const COMPARE: Record<number, number> = { 1: 0x0200, 2: 0x0201, 3: 0x0202, 4: 0x0203, 5: 0x0204, 6: 0x0205, 7: 0x0206, 8: 0x0207 };
const OPS = [0x1e00, 0, 0x1e01, 0x1e02, 0x1e03, 0x150a, 0x8507, 0x8508];

/** Wraps a display object's render in a stencil state; an alpha-only colour mask writes nothing, as the screen's alpha is never shown. */
function stenciled(obj: PIXI.DisplayObject, s: StencilState): void {
    const draw = obj.render.bind(obj);
    obj.render = (r: PIXI.Renderer) => {
        const gl = r.gl;
        r.batch.flush();
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(COMPARE[s.comp] ?? gl.ALWAYS, s.ref, s.read);
        gl.stencilOp(gl.KEEP, gl.KEEP, OPS[s.op] ?? gl.KEEP);
        gl.stencilMask(s.write);
        const m = s.colorMask & 14 ? s.colorMask : 0;
        gl.colorMask((m & 8) !== 0, (m & 4) !== 0, (m & 2) !== 0, (m & 1) !== 0);
        draw(r);
        r.batch.flush();
        gl.colorMask(true, true, true, true);
        gl.stencilMask(0xff);
        gl.disable(gl.STENCIL_TEST);
    };
}

/** `UIStencilCleaner` on a group: its stencil starts clear. */
class StencilClear extends PIXI.Container {
    override render(r: PIXI.Renderer): void {
        const gl = r.gl;
        r.batch.flush();
        gl.stencilMask(0xff);
        gl.clearStencil(0);
        gl.clear(gl.STENCIL_BUFFER_BIT);
    }
}

function rgba(c: readonly number[]): string {
    return `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${c[3]})`;
}

export class SpellStickerView {
    private app: PIXI.Application | null = null;
    private releaseContext: (() => void) | null = null;
    private rig: UiPrefabRig | null = null;
    private texts: TextDraw[] = [];
    private raf = 0;
    private resize: ResizeObserver | null = null;
    private readonly abort = new AbortController();
    private spell: Spell | null = null;
    private endedAt: number | null = null;
    private player: ClipPlayer | null = null;
    private host: HTMLElement | null = null;
    private clock: SpellClock = () => null;
    rootScale: readonly [number, number] = [1, 1];

    constructor(
        private readonly doc: SpellDoc,
        private readonly base: string,
        private readonly fonts: Map<string, SpellFont>,
    ) {}

    /** Device pixels per canvas unit the sticker is drawn at, so text rounds to the pixels this screen shows. */
    devicePx(): number {
        const r = this.app?.renderer;
        if (r) return r.width / CANVAS_W;
        return ((this.host?.clientWidth || CANVAS_W) / CANVAS_W) * Math.min(window.devicePixelRatio || 1, 2);
    }

    plan(spell: Spell): { plan: SpellGroupPlan; font: SpellFont; layout: SpellGroup }[] | null {
        const main = spellRuns(spell.main, spell.mainRich);
        const sub = spellRuns(spell.sub, spell.subRich);
        if (!main || !sub) return null;
        const plans = spellGroups(this.doc, [main, sub]);
        if (!plans) return null;
        const out: { plan: SpellGroupPlan; font: SpellFont; layout: SpellGroup }[] = [];
        for (const plan of plans) {
            const font = plan.node.font ? this.fonts.get(plan.node.font) : undefined;
            if (!font || plan.node.alignment % 3 !== 0) return null;
            if (!plan.runs.every((r) => /\s/.test(r.ch) || covers(font.metrics, r.ch))) return null;
            const layout = spellGroup(plan.doc, spellBox(plan, font.metrics, measurer(font.family), inker(font.family), this.devicePx()));
            if (layout.cls === "overflow") return null;
            out.push({ plan, font, layout });
        }
        return out;
    }

    /** The canvas, its context and the prefab's textures, before any sticker is shown; the rig's world-space particles are rated for `rootScale`. */
    async prepare(rootScale: readonly [number, number] = [1, 1]): Promise<boolean> {
        if (this.rig) return true;
        try {
            this.releaseContext = claimContext("overlay");
            if (!this.releaseContext) return false;
            this.app = new PIXI.Application({ width: CANVAS_W, height: CANVAS_H, backgroundAlpha: 0, antialias: false, autoStart: false, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2) });
            additiveOverPage(this.app.renderer);
            this.rig = await UiPrefabRig.load(this.doc, this.base, this.abort.signal, rootScale);
        } catch {
            this.destroy();
            return false;
        }
        if (this.abort.signal.aborted) return false;
        this.rootScale = [rootScale[0], rootScale[1]];
        for (const [i, n] of this.doc.nodes.entries()) {
            const m = this.rig.meshOf(i);
            const st = n.graphic?.material ? materialStencil(n.graphic.material.floats) : null;
            if (m && st) stenciled(m, st);
        }
        this.order();
        this.app.stage.addChild(this.rig.container);
        return true;
    }

    /** Shows `spell` in `host` at once, drawing its first frame before returning; `false` when its text cannot be laid out as the client does. */
    attach(host: HTMLElement, spell: Spell, clock: SpellClock): boolean {
        const app = this.app;
        if (!app || !this.rig || this.host) return false;
        this.host = host;
        app.renderer.resize(host.clientWidth || CANVAS_W, host.clientHeight || CANVAS_H);
        const planned = this.plan(spell);
        if (!planned) {
            this.host = null;
            return false;
        }
        this.spell = spell;
        this.clock = clock;
        this.endedAt = null;
        this.player = null;
        this.texts = planned.map((p) => this.textDraw(p.plan, p.font, p.layout));
        this.order();
        const view = app.view as HTMLCanvasElement;
        Object.assign(view.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
        host.appendChild(view);
        this.resize = new ResizeObserver(() => this.layout());
        this.resize.observe(host);
        this.layout();
        this.loop();
        return true;
    }

    /** Takes the canvas out of its host and drops the texts, keeping the context and textures for the next sticker of this style. */
    detach(): void {
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        this.resize?.disconnect();
        this.resize = null;
        for (const t of this.texts) t.texture.destroy(true);
        this.texts = [];
        this.order();
        (this.app?.view as HTMLCanvasElement | undefined)?.remove();
        this.host = null;
        this.spell = null;
        this.clock = () => null;
        this.player = null;
    }

    played(t: number): ClipPlayer | null {
        const clip = this.doc.clips[0];
        if (!clip) return null;
        this.player ??= new ClipPlayer(clip, true);
        this.player.frame(t, 0);
        return this.player;
    }

    get clipLength(): number {
        return this.doc.clips[0]?.length ?? 0;
    }

    update(spell: Spell): boolean {
        if (!this.rig) return false;
        const planned = this.plan(spell);
        if (!planned) return false;
        this.spell = spell;
        planned.forEach((p, i) => {
            const t = this.texts[i];
            if (!t) return;
            t.layout = p.layout;
            t.plan = p.plan;
            t.key = "";
        });
        return true;
    }

    setClock(clock: SpellClock): void {
        this.clock = clock;
    }

    private textDraw(plan: SpellGroupPlan, font: SpellFont, layout: SpellGroup): TextDraw {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const texture = PIXI.Texture.from(canvas, { mipmap: PIXI.MIPMAP_MODES.OFF });
        const geo = new PIXI.Geometry();
        const pos = new PIXI.Buffer(new Float32Array(8) as unknown as PIXI.IArrayBuffer, false);
        const root = new PIXI.Buffer(new Float32Array(8) as unknown as PIXI.IArrayBuffer, false);
        const col = new PIXI.Buffer(new Float32Array(16) as unknown as PIXI.IArrayBuffer, false);
        geo.addAttribute("aVertexPosition", pos, 2);
        geo.addAttribute("aUV", new Float32Array([0, 1, 0, 0, 1, 0, 1, 1]), 2);
        geo.addAttribute("aColor", col, 4);
        geo.addAttribute("aRoot", root, 2);
        geo.addIndex(new Uint16Array([0, 1, 2, 2, 3, 0]) as unknown as PIXI.IArrayBuffer);
        const node = this.doc.nodes[plan.text];
        const stencil = node.stencil ? uiStencilState(node.stencil) : null;
        const shader = PIXI.Shader.from(UI_VERT, TEXT_FRAG, { uMain: texture, uClip: [0, 0, 0, 0], uClipOn: 0, uAlphaClip: stencil && stencilAlphaClips(stencil) ? 1 : 0 });
        const mesh = new PIXI.Mesh(geo, shader);
        if (stencil) stenciled(mesh, stencil);
        return { plan, font, layout, canvas, texture, mesh, pos, root, col, key: "", box: [0, 0, 0, 0] };
    }

    private order(): void {
        const rig = this.rig;
        if (!rig) return;
        const items: { key: number; obj: PIXI.DisplayObject }[] = [...rig.drawKeys].map(([obj, key]) => ({ key, obj }));
        for (const t of this.texts) items.push({ key: t.plan.text, obj: t.mesh });
        for (const g of new Set(this.texts.map((t) => t.plan.group))) items.push({ key: g + 0.5, obj: new StencilClear() });
        rig.container.removeChildren();
        for (const it of items.sort((a, b) => a.key - b.key)) rig.container.addChild(it.obj);
    }

    private layout(): void {
        if (this.host) this.app?.renderer.resize(this.host.clientWidth || CANVAS_W, this.host.clientHeight || CANVAS_H);
        for (const t of this.texts) t.key = "";
        this.frame();
    }

    private readonly loop = () => {
        this.frame();
        this.raf = requestAnimationFrame(this.loop);
    };

    private adjust(spell: Spell): (pose: NodePose[]) => void {
        return (pose) => {
            const r = pose[0];
            r.anchoredPosition = [spell.x, spell.y];
            r.scale = [spell.scaleX, spell.scaleY, 1];
            const a = (spell.angle * Math.PI) / 360;
            r.rot = [0, 0, Math.sin(a), Math.cos(a)];
            r.alpha = spell.alpha;
            for (const t of this.texts) {
                const g = pose[t.plan.group];
                g.sizeDelta = [...t.layout.group];
                const p = pose[t.plan.text];
                p.anchorMin = [0, 1];
                p.anchorMax = [0, 1];
                p.sizeDelta = [...t.layout.text];
                p.anchoredPosition = [...t.layout.textPos];
            }
        };
    }

    frame(): void {
        const app = this.app;
        const rig = this.rig;
        const spell = this.spell;
        if (!app || !rig || !spell) return;
        const t = this.clock();
        rig.container.visible = t !== null;
        if (t === null) {
            app.renderer.render(app.stage);
            return;
        }
        const res = app.renderer.resolution;
        rig.resolution = res;
        const k = app.renderer.width / res / CANVAS_W;
        const ky = app.renderer.height / res / CANVAS_H;
        const toScreen = (x: number, y: number): [number, number] => [(x + CANVAS_W / 2) * k, (CANVAS_H / 2 - y) * ky];
        const placed = rig.pose(this.played(t), t, { x: -CANVAS_W / 2, y: -CANVAS_H / 2, w: CANVAS_W, h: CANVAS_H }, toScreen, this.fxTime(t), false, this.adjust(spell));
        for (const d of this.texts) this.placeText(d, placed[d.plan.text], toScreen, k * res, ky * res);
        app.renderer.render(app.stage);
    }

    fxTime(t: number): number {
        const length = this.clipLength;
        if (t < length) {
            this.endedAt = null;
            return t;
        }
        this.endedAt ??= performance.now();
        return length + (performance.now() - this.endedAt) / 1000;
    }

    private placeText(d: TextDraw, p: Placed, toScreen: (x: number, y: number) => [number, number], kx: number, ky: number): void {
        d.mesh.visible = p.visible && p.alpha > 0;
        if (!d.mesh.visible) return;
        const [a, b, c, e] = p.world;
        const sx = Math.hypot(a, b) * kx;
        const sy = Math.hypot(c, e) * ky;
        const key = `${sx.toFixed(3)}:${sy.toFixed(3)}`;
        if (key !== d.key) {
            this.paint(d, p, sx, sy);
            d.key = key;
        }
        const [x0, y0, x1, y1] = d.box;
        const pos = d.pos.data as unknown as Float32Array;
        const root = d.root.data as unknown as Float32Array;
        [
            [x0, y0],
            [x0, y1],
            [x1, y1],
            [x1, y0],
        ].forEach(([x, y], i) => {
            const w = [a * x + c * y + p.world[4], b * x + e * y + p.world[5]];
            const s = toScreen(w[0], w[1]);
            pos.set(s, i * 2);
            root.set(w, i * 2);
        });
        d.pos.update();
        d.root.update();
        const col = d.col.data as unknown as Float32Array;
        for (let i = 0; i < 4; i++) col.set([p.alpha, p.alpha, p.alpha, p.alpha], i * 4);
        d.col.update();
        const u = d.mesh.shader.uniforms;
        u.uClipOn = p.clip ? 1 : 0;
        if (p.clip) u.uClip = p.clip;
    }

    /** Draw the laid-out lines at `sx` x `sy` device pixels per text unit: each glyph at its rounded pen position on its baseline, sheared about it when italic, the line's left edge on the rect's left by glyph geometry. */
    private paint(d: TextDraw, p: Placed, sx: number, sy: number): void {
        const { layout, plan, font } = d;
        const size = layout.fitted.size;
        const italic = plan.node.style === 2 || plan.node.style === 3;
        const pad = size * 1.5;
        const r = p.rect;
        d.box = [r.x - pad, r.y - pad, r.x + r.w + pad, r.y + r.h + pad];
        const [bx0, by0, bx1, by1] = d.box;
        const cw = Math.min(4096, Math.max(1, Math.ceil((bx1 - bx0) * sx)));
        const ch = Math.min(4096, Math.max(1, Math.ceil((by1 - by0) * sy)));
        d.canvas.width = cw;
        d.canvas.height = ch;
        const ctx = d.canvas.getContext("2d");
        if (!ctx) return;
        ctx.clearRect(0, 0, cw, ch);
        ctx.font = `${size}px "${font.family}"`;
        ctx.textBaseline = "alphabetic";
        const shear = italic ? ITALIC_SHEAR : 0;
        const box = spellBox(plan, font.metrics, measurer(font.family), inker(font.family), this.devicePx());
        const widths = box.widthsAt(size);
        const ys = baselines(box, size, layout.fitted.lines, r.h, Math.floor(plan.node.alignment / 3));
        layout.fitted.lines.forEach((line, i) => {
            const first = plan.runs[line.start]?.ch ?? "";
            const m = ctx.measureText(first);
            const left = plan.node.alignByGeometry ? Math.min(-m.actualBoundingBoxLeft - shear * m.actualBoundingBoxDescent, -m.actualBoundingBoxLeft + shear * m.actualBoundingBoxAscent) : 0;
            let x = r.x - left;
            const gy = r.y + ys[i];
            for (let j = line.start; j < line.end; j++) {
                const run = plan.runs[j];
                ctx.fillStyle = run.color ?? rgba(plan.node.color);
                ctx.setTransform(sx, 0, -shear * sx, sy, (x - bx0) * sx, (by1 - gy) * sy);
                ctx.fillText(run.ch, 0, 0);
                x += widths[j];
            }
        });
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        d.texture.baseTexture.resource.resize(cw, ch);
        d.texture.baseTexture.update();
    }

    destroy(): void {
        this.abort.abort();
        cancelAnimationFrame(this.raf);
        this.resize?.disconnect();
        for (const t of this.texts) t.texture.destroy(true);
        this.texts = [];
        this.host = null;
        this.rig?.destroy();
        this.rig = null;
        this.app?.destroy(true);
        this.releaseContext?.();
        this.releaseContext = null;
        this.app = null;
    }
}

const measureCtx: { ctx: CanvasRenderingContext2D | null } = { ctx: null };
const metricsCache = new Map<string, TextMetrics | null>();

function measured(family: string, ch: string, px: number): TextMetrics | null {
    const key = `${family}\u0000${px}\u0000${ch}`;
    const hit = metricsCache.get(key);
    if (hit !== undefined) return hit;
    if (!measureCtx.ctx) measureCtx.ctx = document.createElement("canvas").getContext("2d");
    const ctx = measureCtx.ctx;
    if (!ctx) return null;
    ctx.font = `${px}px "${family}"`;
    const m = ctx.measureText(ch);
    metricsCache.set(key, m);
    return m;
}

export function measurer(family: string): (ch: string, px: number) => number {
    return (ch, px) => measured(family, ch, px)?.width ?? 0;
}

/** A glyph's upright ink box from the browser's rasteriser: the oblique shear moves ink sideways only. */
function inker(family: string): (ch: string, px: number) => Ink | null {
    return (ch, px) => {
        const m = measured(family, ch, px);
        if (!m) return null;
        const top = m.actualBoundingBoxAscent ?? 0;
        const bottom = -(m.actualBoundingBoxDescent ?? 0);
        return top > bottom ? { top, bottom } : null;
    };
}
