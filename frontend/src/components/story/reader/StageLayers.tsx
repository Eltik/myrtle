/**
 * THE SCENE BEHIND THE CHARACTERS: backgrounds, CG images, panel strips, CG
 * items, the shown item, cut-ins and interlude panels (drawn into the WebGL
 * scene target, the interlude name tags as DOM captions over it), and the
 * curtain wipe.
 *
 * Every rule here was READ out of the client, not inferred: `screenadapt` at
 * `_LoadImage`, the crossfade at `_SwapImages`, the curtain's direction table,
 * the interlude's masked panel. The measurement that fixed each one stays with
 * the component it fixed. `StageSprites.tsx` is the other half of the picture
 * and `Stage.tsx` is the frame both are drawn into.
 */
import type React from "react";
import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { asset } from "#/components/operators/detail/impl/assets";
import { CANVAS_H, CANVAS_W, cpx } from "#/lib/story/canvas";
import { interludeAt, interludeValues, type Sim, type SimCg, type SimCurtain, type SimCutin, type SimInterlude, type SimItem, type SimObject } from "#/lib/story/clockSim";
import { EASE_OUT_QUAD } from "#/lib/story/ease";
import { type Blocker, type CgItem, type Curtain, type Cutin, color32, type FocusParam, type ImageLayer, type InterludePanel, type Overlay, type PanelLayer, type ShownItem, stickerCharMs, type TimerOverlay, typedLength } from "#/lib/story/scene";
import { DEFAULT_SETTINGS } from "#/lib/story/settings";
import { drawnOf } from "#/lib/story/slotSim";
import { parseStoryText, type TextNode } from "#/lib/story/text";
import { cn } from "#/lib/utils";
import { paintSlide } from "./blockerSlide";
import { fadeAt, SceneContext, useEased, useMountedAt, useSceneLayer } from "./SceneView";
import { bodyNode, bodyPlate } from "./StageSprites";
import { type Affine, about, CANVAS_RECT, cgSegment, compose, cssEase, Eased, type Rect, rotate, type SceneFilters, type SceneFit, type SceneGroup, type SceneNode, type ScenePlate, type Size, scale, translate } from "./sceneGraph";
import { DOTWEEN_DEFAULT_EASE, dotweenDefaultCurve, epochKey, fade, focusFilters, useHeldSec, useOutgoing } from "./stageFx";
import { renderStoryNodes } from "./TextBox";
import { ClockWritersContext, useClockWrite } from "./useStageClock";

/**
 * `screenadapt` (`docs/story-reader-il2cpp-scene.md`, 4): `coverall` covers,
 * `showall` contains, `fill` stretches, and an absent or unrecognised value
 * skips the adapt block entirely. EN writes `coverall` 20,091 times and
 * `showall` 3,249 over 21,947 background and image commands that carry
 * arguments, so 1,856 of them (8.46%, 665 backgrounds and 1,191 images) take
 * the skipped arm.
 *
 * The skipped arm is MEASURED (`docs/story-reader-captures.md`, 1). Both
 * readings the reader carried are refuted: `bg_cher_1` is drawn 1500.7 x 843.5
 * canvas px before its script's 1.1, where the prefab's own 1280x720 rect and
 * `SetNativeSize` at ppu 80 both compute 1280x720, out by 17.2%. What fits is
 * the sprite's own texture at its own pixels-per-unit against a reference 100:
 * 1024 x 576 at ppu 68.25 is 1500.4 x 844.0, a 0.02% and 0.06% match. That
 * pair rides the wire as `StoryAssets.imageSizes` and reaches this component as
 * `layer.nativeW`/`nativeH`. With no size on the wire the rect falls back to
 * the prefab's 1280x720, which is what shipped, and the engine counts the name
 * as `imageSize:missing`.
 *
 * The two adapting arms run against the CANVAS rect, which is the 16:9 box, so
 * `coverall` covers that box and `showall` contains inside it, exactly as a
 * CanvasScaler at `matchWidthOrHeight` 0 makes them against the mask.
 */
export function layerNode(layer: ImageLayer, key: string, kind: "background" | "image", alpha: number, filters?: SceneFilters): SceneGroup {
    const url = asset(layer.url);
    const w = layer.nativeW ?? CANVAS_W;
    const h = layer.nativeH ?? CANVAS_H;
    const fit: SceneFit = layer.adapt === "coverall" ? "cover" : layer.adapt === "showall" ? "contain" : "fill";
    const plate: ScenePlate = tiles(layer)
        ? { kind: "plate", key: `${key}:tiles`, url, box: centred(w * layer.widthMul, h * layer.heightMul), tile: { w, h }, alpha, tag: { tiled: "true" } }
        : layer.adapt === "native"
          ? { kind: "plate", key: `${key}:native`, url, box: centred(w, h), alpha }
          : { kind: "plate", key: `${key}:${fit}`, url, box: CANVAS_RECT, fit, alpha };
    return { kind: "group", key, matrix: compose(translate(layer.x, -layer.y), about(CANVAS_W / 2, CANVAS_H / 2, plateTransform(layer))), ...(filters ? { filters } : {}), tag: { layer: kind, adapt: layer.adapt }, children: [plate] };
}

const centred = (w: number, h: number): Rect => ({ x: (CANVAS_W - w) / 2, y: (CANVAS_H - h) / 2, w, h });

const tiles = (layer: ImageLayer) => layer.tiled === true && layer.adapt === "native";

// `width`/`height` are MULTIPLIERS on the adapted size and `xScale`/`yScale` a separate localScale channel; both scale about the centre.
const plateTransform = (layer: ImageLayer): Affine => compose(scale(layer.xScale * (tiles(layer) ? 1 : layer.widthMul), layer.yScale * (tiles(layer) ? 1 : layer.heightMul)), rotate(layer.rotate));

function useSince(key: string | undefined, sec: number): { at: number; sec: number } {
    const r = useRef<{ key: string | undefined; at: number; sec: number } | null>(null);
    if (!r.current || r.current.key !== key) r.current = { key, at: performance.now(), sec };
    return r.current;
}

/**
 * A background or CG channel. A new `[Image]` fades IN over the still-opaque
 * old one, which is a sibling reorder plus one `DOFade`, not a crossfade; a
 * bare `[Image]` fades the current one OUT.
 */
export function Layer({ layer, sec, kind, focus, ease, param, objects }: { layer: ImageLayer | undefined; sec: number; kind: "background" | "image"; focus?: number; ease?: string; param?: FocusParam; objects?: SimObject[] }): null {
    const outgoing = useOutgoing(layer, layer?.url, sec);
    const amount = useEased(focus ?? 0, sec, ease);
    const incoming = useSince(layer?.url, sec);
    const leaving = useSince(outgoing?.id, sec);
    useSceneLayer(kind === "background" ? "bg" : "image", 0, (now) => {
        const filters = focusFilters(amount.at(now), param);
        let live = amount.moving(now);
        if (objects) {
            const front = objects.at(-1);
            const nodes = objects.flatMap((o) => {
                const own = o === front && layer?.url === o.url ? layer : o.layer;
                return own ? [layerNode({ ...own, ...o.pose }, `${kind}:${o.id}`, kind, o.alpha, filters)] : [];
            });
            return { nodes, live };
        }
        const nodes: SceneNode[] = [];
        if (outgoing) {
            const a = layer ? 1 : fadeAt("out", leaving.at, leaving.sec, now);
            live ||= a > 0 && !layer;
            nodes.push(layerNode(outgoing.item, `${kind}:out:${outgoing.id}`, kind, a, filters));
        }
        if (layer?.url) {
            const a = fadeAt("in", incoming.at, incoming.sec, now);
            live ||= a < 1;
            nodes.push(layerNode(layer, `${kind}:${layer.url}`, kind, a, filters));
        }
        return { nodes, live };
    });
    return null;
}

/** A panel group's offset and scale, the part its CSS transform transitions. */
export interface PanelPose {
    x: number;
    y: number;
    xScale: number;
    yScale: number;
}

/**
 * `largebg` and `gridbg`: 2 or 4 panels butted into one surface. `x` moves the
 * CONTAINER in the same canvas pixels as every other offset, so
 * `solidwidth="920/920"` is an 1840 px strip and `x=-720` pans it 720 px left.
 * The strip's own left edge starts at the canvas left edge, which is
 * `_InitPositionUpperLeft`; whether `largebg` runs that or the default init is
 * a 280 px AMBIGUITY the binary does not settle, and one capture of a
 * `solidwidth="920/920"` panel would.
 */
export function panelsNode(panels: PanelLayer, key: string, pose: PanelPose, alpha: number, filters?: SceneFilters): SceneGroup {
    const move = (ox: number, oy: number, left: number, top: number): Affine => compose(translate(left, top), about(ox, oy, compose(translate(pose.x, -pose.y), scale(pose.xScale, pose.yScale))));
    const cell = (url: string, i: number, box: Rect): ScenePlate => ({ kind: "plate", key: `${key}:${i}`, url: asset(url), box, fit: "cover", alpha, soft: true });
    if (panels.column) {
        const heights = panels.column.heights;
        const w = panels.widths[0] ?? CANVAS_W;
        const first = heights[0] ?? CANVAS_H;
        const two = first + (heights[1] ?? 0);
        let top = 0;
        const children = panels.urls.map((url, i) => {
            const h = heights[i] ?? CANVAS_H;
            const c = cell(url, i, { x: 0, y: top, w, h });
            top += h;
            return c;
        });
        return { kind: "group", key, matrix: move(w / 2, two / 2, (CANVAS_W - w) / 2, (CANVAS_H - first) / 2), ...(filters ? { filters } : {}), tag: { panels: "column" }, children };
    }
    const cols = panels.rows === 2 ? panels.urls.length / 2 : panels.urls.length;
    const totalW = panels.widths.slice(0, cols).reduce((a, b) => a + b, 0);
    const rowH = panels.height;
    const x = [0, 0];
    const children = panels.urls.map((url, i) => {
        const row = Math.floor(i / cols);
        const w = panels.widths[i] ?? totalW / cols;
        const c = cell(url, i, { x: x[row] ?? 0, y: row * rowH, w, h: rowH });
        x[row] = (x[row] ?? 0) + w;
        return c;
    });
    return { kind: "group", key, matrix: move(totalW / 2, (rowH * panels.rows) / 2, 0, 0), ...(filters ? { filters } : {}), tag: { panels: panels.rows === 2 ? "grid" : "strip" }, children };
}

export function Panels({ panels, sec, focus, ease, param }: { panels: PanelLayer | undefined; sec: number; focus?: number; ease?: string; param?: FocusParam }): React.ReactElement | null {
    const id = panels ? `${panels.column ? "column" : panels.rows}:${panels.urls.join("|")}` : undefined;
    const outgoing = useOutgoing(panels, id, sec);
    return (
        <>
            {outgoing ? <PanelGroup key={`out-${outgoing.id}`} id={`out-${outgoing.id}`} panels={outgoing.item} sec={sec} focus={focus} param={param} mode="out" /> : null}
            {panels && id ? <PanelGroup key={id} id={id} panels={panels} sec={sec} focus={focus} ease={ease} param={param} mode="in" /> : null}
        </>
    );
}

function PanelGroup({ id, panels, sec, focus, ease, param, mode }: { id: string; panels: PanelLayer; sec: number; focus?: number; ease?: string; param?: FocusParam; mode: "in" | "out" }): null {
    const fadeSec = useHeldSec(sec, mode);
    const since = useMountedAt();
    const pose = { x: useEased(panels.x, sec, ease), y: useEased(panels.y, sec, ease), xScale: useEased(panels.xScale ?? 1, sec, ease), yScale: useEased(panels.yScale ?? 1, sec, ease) };
    const amount = useEased(focus ?? 0, sec, ease);
    useSceneLayer("bg", mode === "out" ? 1 : 2, (now) => {
        const alpha = fadeAt(mode, since, fadeSec, now);
        const at = { x: pose.x.at(now), y: pose.y.at(now), xScale: pose.xScale.at(now), yScale: pose.yScale.at(now) };
        const live = Object.values(pose).some((e) => e.moving(now)) || amount.moving(now) || (mode === "in" ? alpha < 1 : alpha > 0);
        return { nodes: [panelsNode(panels, `panels:${id}`, at, alpha, focusFilters(amount.at(now), param))], live };
    });
    return null;
}

const SMOOTH_STEP = "cubic-bezier(0.333, 0, 0.667, 1)";

/** One CG item: centred at its offset (y up), at its own size or its texture's, turned and scaled about its centre. */
export function cgItemNode(item: CgItem, pose: { x: number; y: number; scale: number; rotate: number; alpha: number }, group: number, filters?: SceneFilters): SceneGroup {
    const w = item.w;
    const h = item.h;
    const plate: ScenePlate = { kind: "plate", key: `cg:${item.key}#${item.seq}:plate`, url: asset(item.url), box: w === undefined || h === undefined ? { cx: 0, cy: 0 } : { x: -w / 2, y: -h / 2, w, h }, alpha: pose.alpha, soft: true };
    return {
        kind: "group",
        key: `cg:${item.key}#${item.seq}`,
        matrix: compose(translate(CANVAS_W / 2 + pose.x, CANVAS_H / 2 - pose.y), rotate(-pose.rotate), scale(pose.scale)),
        group,
        ...(filters ? { filters } : {}),
        tag: { cgitem: item.key, layer: String(item.layer) },
        children: [plate],
    };
}

/** The CG items of one slot-canvas order, by layer then arrival; a focus change tweens on the frame's clock, SmoothStep (`_SetEffectAmount`). */
export function CgItems({ band, items, focus, param, sec = 0, live }: { band: number; items: Record<string, CgItem>; focus?: Record<string, number>; param?: FocusParam; sec?: number; live?: Record<string, SimCg> }): null {
    const amounts = useRef(new Map<string, Eased>());
    const rows = Object.values(items).sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    useLayoutEffect(() => {
        const now = performance.now();
        const keys = new Set(rows.map((r) => r.key));
        for (const k of amounts.current.keys()) if (!keys.has(k)) amounts.current.delete(k);
        for (const r of rows) {
            let e = amounts.current.get(r.key);
            if (!e) {
                e = new Eased(focus?.[r.key] ?? 0);
                amounts.current.set(r.key, e);
            }
            e.set(focus?.[r.key] ?? 0, sec, cssEase(SMOOTH_STEP), now);
        }
    });
    useSceneLayer(cgSegment(band), 0, (now) => {
        let moving = false;
        const nodes = rows.map((item) => {
            const e = amounts.current.get(item.key);
            moving ||= e?.moving(now) === true;
            const filters = focusFilters(e?.at(now) ?? focus?.[item.key], param);
            const l = live?.[item.key];
            return l ? cgItemNode(item, l.pose, l.group, filters) : cgItemNode(item, item, 1, filters);
        });
        return { nodes, live: moving };
    });
    return null;
}

const PAPER_PAD = 32;
const PAPER: [number, number, number] = [0xe9, 0xe6, 0xdf];

/** `panel_showItem`: the photo on its paper over a black wash, all under the item's fade. The paper and its drop shadow (8 px down, 32 px blur, in CSS px) are our tones; the photo waits for its size when the wire carries none. */
export function itemNode(item: ShownItem, alpha: number, size: Size | undefined, cssScale: number): SceneGroup {
    const w = item.w ?? size?.w;
    const h = item.h ?? size?.h;
    const cx = CANVAS_W / 2 + item.x;
    const cy = CANVAS_H / 2 - item.y;
    const url = asset(item.url);
    const children: SceneNode[] = [{ kind: "fill", key: "item:black", rect: CANVAS_RECT, rgb: [0, 0, 0], alpha: item.black }];
    if (w === undefined || h === undefined) children.push({ kind: "plate", key: "item:photo", url, box: { cx, cy }, alpha: 0 });
    else {
        const paper = { x: cx - w / 2 - PAPER_PAD, y: cy - h / 2 - PAPER_PAD, w: w + 2 * PAPER_PAD, h: h + 2 * PAPER_PAD };
        children.push(
            { kind: "group", key: "item:shadow", filters: { blur: 16 }, children: [{ kind: "fill", key: "item:shadow:fill", rect: { ...paper, y: paper.y + 8 / cssScale }, rgb: [0, 0, 0], alpha: 0.55 }] },
            { kind: "fill", key: "item:paper", rect: paper, rgb: PAPER, alpha: 1 },
            { kind: "plate", key: "item:photo", url, box: { x: cx - w / 2, y: cy - h / 2, w, h }, alpha: 1 },
        );
    }
    return { kind: "group", key: `item:${item.seq}`, group: alpha, tag: { item: item.name }, children };
}

export function ShownItemPhoto({ item, sec, ease, live }: { item: ShownItem; sec: number; ease?: string; live?: SimItem }): null {
    const graph = useContext(SceneContext);
    const fade = useEased(item.alpha, sec, ease);
    useSceneLayer("item", 0, (now) => {
        const alpha = live ? live.alpha : fade.at(now);
        return { nodes: [itemNode(item, alpha, graph?.sizeOf(asset(item.url)), graph?.cssScale ?? 1)], live: !live && fade.moving(now) };
    });
    return null;
}

function clock(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    return [Math.floor(s / 3600) % 24, Math.floor(s / 60) % 60, s % 60].map((v) => String(v).padStart(2, "0")).join(":");
}

export function TimerClock({ timer }: { timer: TimerOverlay }): React.ReactElement {
    const [start] = useState(() => Date.now());
    const [now, setNow] = useState(start);
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 200);
        return () => window.clearInterval(id);
    }, []);
    return (
        <div
            data-story-timer
            className="pointer-events-none absolute whitespace-nowrap font-medium text-white tabular-nums [text-shadow:0_1px_2px_rgba(0,0,0,.9)]"
            style={{ left: cpx(timer.x), top: cpx(timer.y), width: cpx(timer.width), fontSize: cpx(timer.size), lineHeight: 1.25, opacity: timer.alpha, transition: `opacity ${timer.fadeSec}s ${EASE_OUT_QUAD}` }}
        >
            {clock(timer.countdown !== undefined ? Math.max(0, timer.countdown - Math.floor((now - start) / 1000)) : (now - start) / 1000)}
        </div>
    );
}

/**
 * `charactercutin`: a WINDOW onto the character standing as they would on
 * stage. The mask is `width` wide (200 in every EN use) and `height` tall
 * (never written; the full canvas), centred at the offsets AS WRITTEN
 * (negative x is screen-left; the corpus test is in the engine), and it fades
 * alpha 0 to 1 with no slide. Inside it the body is drawn exactly as `Sprite`
 * draws a slot: the prefab's `cutin_charslot` anchors bottom-centre in the
 * mask at (0,0), so the plate sits centred on the strip with its bottom edge
 * `plate.y - plate.h/2` from the canvas bottom, the figure at stage scale
 * with its knees below the mask. Stretching the whole body into the strip
 * (`object-cover`) gave a small full-length figure where the game shows the
 * head and shoulders at the size of everyone else on stage.
 *
 * The show comes in by its `fadestyle` on OutQuad (a CanvasGroup fade or a
 * wipe from the centre or an edge) and the hide plays it backwards, which the
 * caller keys as a remount. A `SlotUpdate` crossfades the face linearly and
 * moves the plate from where it stands on OutQuad.
 */
/** The window a cut-in reveal `r` (0..1) leaves open in its box: the fade style's alpha, a centred or edge-anchored part of the box for the expand styles. */
export function cutinReveal(style: Cutin["style"], r: number, box: Rect): { clip: Rect; alpha: number } {
    if (style === "fade") return { clip: box, alpha: r };
    const shutW = (1 - r) * box.w;
    const shutH = (1 - r) * box.h;
    if (style === "horiz_expand_center") return { clip: { x: box.x + shutW / 2, y: box.y, w: box.w - shutW, h: box.h }, alpha: 1 };
    if (style === "horiz_expand_left2right") return { clip: { x: box.x, y: box.y, w: box.w - shutW, h: box.h }, alpha: 1 };
    if (style === "horiz_expand_right2left") return { clip: { x: box.x + shutW, y: box.y, w: box.w - shutW, h: box.h }, alpha: 1 };
    return { clip: { x: box.x, y: box.y + shutH / 2, w: box.w, h: box.h - shutH }, alpha: 1 };
}

interface CutinGeometry {
    x: number;
    y: number;
    width: number;
    height: number;
    zoom: number;
    povX: number;
    povY: number;
}

interface CutinFace {
    key: string;
    name: string;
    sprite: Cutin["sprite"];
    alpha: number;
}

/** A cut-in in the scene: its box centred at the offsets, clipped to what the reveal leaves open, zoomed about its point of view, each figure standing as a slot does with its knees below the box. */
export function cutinNode(cutin: Cutin, geo: CutinGeometry, reveal: number, faces: readonly CutinFace[]): SceneGroup {
    const box = { x: CANVAS_W / 2 + geo.x - geo.width / 2, y: CANVAS_H / 2 - geo.y - geo.height / 2, w: geo.width, h: geo.height };
    const { clip, alpha } = cutinReveal(cutin.style, reveal, box);
    const figures = faces.map((f): ScenePlate => {
        const plate = bodyPlate(f.sprite as { plate?: unknown });
        const bottom = plate.y - plate.h / 2 - geo.povY;
        return { kind: "plate", key: `cutin:${cutin.name}:${f.key}`, url: asset(f.sprite.bodyUrl), box: { x: box.x + box.w / 2 + plate.x - geo.povX - plate.w / 2, y: box.y + box.h - bottom - plate.h, w: plate.w, h: plate.h }, alpha: f.alpha, tag: { sprite: f.name } };
    });
    return {
        kind: "group",
        key: `cutin:${cutin.name}:${cutin.seq}`,
        group: alpha,
        clip,
        tag: { cutin: cutin.name, style: cutin.style },
        children: [{ kind: "group", key: `cutin:${cutin.name}:zoom`, matrix: about(box.x + box.w / 2 - geo.povX, box.y + box.h / 2 + geo.povY, scale(geo.zoom)), tag: { zoom: String(geo.zoom) }, children: figures }],
    };
}

const OUT_QUAD_CURVE = cssEase(EASE_OUT_QUAD);

export function CutinPlate({ cutin, sec, clocked }: { cutin: Cutin; sec: number; clocked?: SimCutin }): null {
    const fadeSec = Math.max(0, useHeldSec(sec, `${cutin.name}:${cutin.x}:${cutin.y}:${cutin.width}:${cutin.zoom}`));
    const [wipeSec] = useState(() => Math.max(0, sec));
    const since = useMountedAt();
    const swapped = useSince(`${cutin.from?.name ?? ""}>${cutin.name}`, fadeSec);
    const geo = { x: useEased(cutin.x, fadeSec, EASE_OUT_QUAD), y: useEased(cutin.y, fadeSec, EASE_OUT_QUAD), width: useEased(cutin.width, fadeSec, EASE_OUT_QUAD), height: useEased(cutin.height, fadeSec, EASE_OUT_QUAD), zoom: useEased(cutin.zoom, fadeSec, EASE_OUT_QUAD) };
    useSceneLayer("cutin", 1 + cutin.seq, (now) => {
        if (clocked) {
            const g = clocked.geo;
            const inner = clocked.face.slots.m;
            const faces = (inner ? drawnOf(inner) : []).flatMap((img) => (img.sprite ? [{ key: String(img.id), name: img.name ?? "", sprite: img.sprite as Cutin["sprite"], alpha: img.alpha }] : []));
            return { nodes: [cutinNode(cutin, g, clocked.reveal, faces)] };
        }
        const u = wipeSec > 0 ? Math.min(1, Math.max(0, (now - since) / (wipeSec * 1000))) : 1;
        const reveal = OUT_QUAD_CURVE(cutin.closing ? 1 - u : u);
        const faces: CutinFace[] = [];
        if (cutin.from && cutin.from.name !== cutin.name) faces.push({ key: `out:${cutin.from.name}`, name: cutin.from.name, sprite: cutin.from.sprite, alpha: fadeAt("out", swapped.at, swapped.sec, now) });
        faces.push({ key: `in:${cutin.name}`, name: cutin.name, sprite: cutin.sprite, alpha: cutin.from ? fadeAt("in", swapped.at, swapped.sec, now) : 1 });
        const at = { x: geo.x.at(now), y: geo.y.at(now), width: geo.width.at(now), height: geo.height.at(now), zoom: geo.zoom.at(now), povX: cutin.pov[0], povY: cutin.pov[1] };
        const moving = Object.values(geo).some((e) => e.moving(now)) || u < 1 || (cutin.from !== undefined && now - swapped.at < swapped.sec * 1000);
        return { nodes: [cutinNode(cutin, at, reveal, faces)], live: moving };
    });
    return null;
}

/**
 * `curtain`: a solid fill covering `fill` of the canvas from one edge. The
 * AXIS is read: `w8 = 1 << direction` against `tst w8, #0xbb` puts directions 2
 * and 6 on WIDTH and 0, 1, 3, 4, 5 and 7 on HEIGHT. The two WIDTH edges are
 * MEASURED (`docs/story-reader-captures.md`, 4): at `direction=6` the visible
 * columns inside the mask run 0..1919, 1472..1919, 1677..1919, 1813..1919,
 * 1890..1919, so black grows from the LEFT; at `direction=2` they run 0..1919,
 * 0..1584, 0..1259, 0..447, 0..106, 0..29, so black grows from the RIGHT. Both
 * match this table, so nothing moves.
 *
 * 0 = top and 4 = bottom stay the reader's compass guess: the corpus always
 * issues them as a PAIR on one halt (`main_14-17_end` lines 7 and 8,
 * `act33side_10_beg` lines 95 and 96), so a capture shows two bands and cannot
 * say which is which, and the guess is invisible unless their fill fractions
 * differ. EN uses 0 (338), 4 (332), 6 (178) and 2 (175), then 1/5/7/3 at
 * 6/5/2/2, so 13 uses ride on the odd fallbacks.
 */
const CURTAIN_EDGE: Record<number, "top" | "right" | "bottom" | "left"> = { 0: "top", 1: "top", 2: "right", 3: "bottom", 4: "bottom", 5: "bottom", 6: "left", 7: "top" };

/**
 * The edge curtains lay out `img` beside a 20 px `gradient` child anchored at the inner edge, whose alpha is a per-vertex
 * lerp (`Gradient-BlendVert` / `Gradient-Vertical-BlendVert`) from 1 on its outer side to 0 at the inner edge; the
 * LayoutGroup's 20 px inner padding keeps `img` off that band while the feather is on. `SetCurtainSize` activates the
 * gradient only with `grad`, so a feathered curtain without it leaves the band empty.
 */
export function curtainFill(edge: "top" | "right" | "bottom" | "left", grad: boolean, feather: boolean): React.CSSProperties {
    if (!feather) return { backgroundColor: "#000" };
    return { backgroundImage: `linear-gradient(to ${edge}, rgba(0,0,0,0) 0, ${grad ? "#000" : "rgba(0,0,0,0)"} ${cpx(20)}, #000 ${cpx(20)})` };
}

/** The eight widgets in `panel_curtains` hierarchy order (top, topright, right, ..., topleft): a later direction draws over an earlier one. */
export function CurtainFills({ curtains: framed, clocked }: { curtains: Record<number, Curtain> | undefined; clocked?: Record<number, SimCurtain> }): React.ReactElement | null {
    const curtains: Record<number, Curtain> | undefined = clocked ? Object.fromEntries(Object.entries(clocked).map(([d, c]) => [d, { direction: Number(d), fill: c.fill, grad: c.grad, feather: c.feather, alpha: c.alpha, fadeSec: 0, delaySec: 0 }])) : framed;
    if (!curtains) return null;
    const rows = Object.values(curtains).sort((a, b) => a.direction - b.direction);
    return (
        <>
            {rows.map((c) => (
                <CurtainFill key={c.direction} curtain={c} live={clocked?.[c.direction]} />
            ))}
        </>
    );
}

export function CurtainFill({ curtain, live }: { curtain: Curtain; live?: SimCurtain }): React.ReactElement {
    const edge = CURTAIN_EDGE[curtain.direction] ?? "top";
    useClockWrite(() => {
        const el = ref.current;
        if (!el || !live) return;
        const pct = `${Math.round(live.fill * 100)}%`;
        if (edge === "top" || edge === "bottom") el.style.height = pct;
        else el.style.width = pct;
        el.style.opacity = String(live.alpha);
    });
    // Two-frame start: a command's from-state is painted (and its style flushed) before the target, even when the
    // from-frame and the to-frame land in one browser task, so the slide-in is never skipped.
    const ref = useRef<HTMLDivElement>(null);
    const [startedSeq, setStartedSeq] = useState<number | undefined>(undefined);
    const fromSeq = curtain.from?.seq;
    const holding = curtain.from !== undefined && startedSeq !== fromSeq;
    useLayoutEffect(() => {
        if (fromSeq === undefined || startedSeq === fromSeq) return;
        ref.current?.getBoundingClientRect();
        setStartedSeq(fromSeq);
    }, [fromSeq, startedSeq]);
    const shown = holding && curtain.from ? { ...curtain, fill: curtain.from.fill, alpha: curtain.from.alpha, fadeSec: 0, delaySec: 0 } : curtain;
    const pct = `${Math.round(shown.fill * 100)}%`;
    const vertical = edge === "top" || edge === "bottom";
    return (
        <div
            ref={ref}
            data-story-curtain={edge}
            data-story-curtain-direction={curtain.direction}
            className="pointer-events-none absolute transition-[width,height,opacity]"
            style={{
                [edge]: 0,
                width: vertical ? "100%" : pct,
                height: vertical ? pct : "100%",
                left: edge === "right" ? undefined : 0,
                top: edge === "bottom" ? undefined : 0,
                opacity: shown.alpha,
                // DOSizeDelta and DOFade with no SetEase: DOTween's default OutQuad.
                transitionDuration: `${shown.fadeSec}s`,
                transitionDelay: `${shown.delaySec}s`,
                transitionTimingFunction: DOTWEEN_DEFAULT_EASE,
                ...curtainFill(edge, curtain.grad, curtain.feather === true && curtain.direction % 2 === 0),
            }}
        />
    );
}

/**
 * `interlude`: the radio-call WINDOW (`InterludePanel` in `scene.ts` has the
 * read). The panel is a `frame` rect centred at the offset, scaled by the
 * window's `tsfrom`/`tsto` about its centre, with a dark back and a
 * `content` rect inside it that CLIPS the background and the figure. The
 * figure is placed in CANVAS coordinates, exactly as `Sprite` places a slot
 * (origin at the canvas bottom, the sprite's own plate above it), so the
 * window shows the part of the standing figure that falls inside it: in 15-13
 * Raidian's `pto -180,50` puts her face inside a square at `-200,170`.
 *
 * Not modelled, with what would settle each: the deco view (the wave that
 * `switch` toggles, `group_interclude_*_deco`) is exposed as
 * `data-story-speaking` only, because its placement against the window is a
 * separate prefab root the tree dump does not relate to the mask; the back and
 * gradient COLOURS are the prefab's `back_shadow` and `bg_defaul_gradient`
 * sprites, which were not exported, so the tones here are ours; the empty
 * window's `img_unknown` "UNKNOWN" plate is not drawn. One capture of a
 * two-way call (15-04 halt 211) decides all three.
 */
export function InterludePanels({ panels, sec, clocked }: { panels: Record<string, InterludePanel>; sec: number; clocked?: Record<string, SimInterlude> }): React.ReactElement | null {
    const legacy = Object.entries(panels).filter(([, p]) => p.legacy);
    const rows: Array<[string, InterludePanel, SimInterlude | undefined]> = clocked
        ? Object.entries(clocked).map(([ch, il]) => [ch, il.panel, il])
        : Object.entries(panels)
              .filter(([, p]) => !p.legacy)
              .map(([ch, p]) => [ch, p, undefined]);
    if (rows.length + legacy.length === 0) return null;
    return (
        <>
            {legacy.map(([channel, p]) => (p.legacy ? <LegacyInterlude key={channel} channel={channel} legacy={p.legacy} sec={sec} /> : null))}
            {rows.map(([channel, p, live]) => (
                <InterludeWindow key={`${channel}:${p.fadeIn?.seq ?? ""}`} channel={channel} panel={p} sec={sec} live={live} />
            ))}
        </>
    );
}

const windowSpot = (p: InterludePanel): React.CSSProperties => ({ left: `calc(50% + ${cpx(p.x)})`, top: `calc(50% - ${cpx(p.y)})`, transform: `translate(-50%, -50%) scale(${p.scaleX}, ${p.scaleY})` });
const BACK = { from: [0x3b, 0x40, 0x49], to: [0x12, 0x14, 0x18] } as const;

/** An interlude window in the scene: the frame's dark back, then the content rect clipping its background, image and figure, all scaled about the window centre and faded together. The tones are ours (the prefab's sprites are not exported). */
export function interludeNode(channel: string, p: InterludePanel, fade: number): SceneGroup {
    const cw = p.contentW;
    const ch = p.contentH;
    const content: SceneNode[] = [{ kind: "fill", key: `interlude:${channel}:back`, rect: { x: 0, y: 0, w: cw, h: ch }, rgb: BACK.from, to: BACK.to, alpha: 1 }];
    if (p.bg) content.push({ kind: "plate", key: `interlude:${channel}:bg`, url: asset(p.bg.url), box: { x: 0, y: 0, w: cw, h: ch }, fit: "cover", alpha: 1, tag: { interludeBg: p.bg.name } });
    const img = p.image;
    if (img) {
        const w = img.w ?? CANVAS_W;
        const h = img.h ?? CANVAS_H;
        content.push({
            kind: "group",
            key: `interlude:${channel}:image`,
            matrix: compose(translate(cw / 2 + img.x - p.x, ch / 2 - (img.y - p.y)), scale(img.scaleX, img.scaleY)),
            tag: { interludeImage: img.name },
            children: [{ kind: "plate", key: `interlude:${channel}:image:plate`, url: asset(img.url), box: { x: -w / 2, y: -h / 2, w, h }, alpha: img.alpha }],
        });
    }
    const who = p.character;
    if (who) {
        const plate = bodyPlate(who.sprite as { plate?: unknown });
        const left = cw / 2 + who.x + plate.x - p.x - plate.w / 2;
        const top = ch / 2 - (-CANVAS_H / 2 + who.y + plate.y - p.y) - plate.h / 2;
        content.push({
            kind: "group",
            key: `interlude:${channel}:char`,
            matrix: compose(translate(left, top), about(plate.w / 2, plate.h / 2, scale(who.scaleX, who.scaleY))),
            tag: { interludeChar: who.name },
            children: [bodyNode(`interlude:${channel}:${who.name}`, who.sprite, who.name, plate.w, plate.h, who.alpha, 1, undefined)],
        });
    }
    const framed = p.frameW !== cw || p.frameH !== ch;
    return {
        kind: "group",
        key: `interlude:${channel}`,
        matrix: compose(translate(CANVAS_W / 2 + p.x, CANVAS_H / 2 - p.y), scale(p.scaleX, p.scaleY)),
        group: fade,
        tag: { interlude: channel, mask: p.maskId, speaking: p.speaking ? "true" : "false" },
        children: [
            ...(framed ? [{ kind: "fill" as const, key: `interlude:${channel}:frame`, rect: { x: -p.frameW / 2, y: -p.frameH / 2, w: p.frameW, h: p.frameH }, rgb: [0, 0, 0] as const, alpha: 0.6 }] : []),
            { kind: "group", key: `interlude:${channel}:content`, matrix: translate(-cw / 2, -ch / 2), clip: { x: 0, y: 0, w: cw, h: ch }, children: content },
        ],
    };
}

function LegacyInterlude({ channel, legacy, sec }: { channel: string; legacy: NonNullable<InterludePanel["legacy"]>; sec: number }): null {
    const fadeSec = Math.max(0.2, useHeldSec(sec, legacy.url));
    const since = useMountedAt();
    const move = Math.max(0.2, sec);
    const x = useEased(legacy.x, move, "ease-out");
    const y = useEased(legacy.y, move, "ease-out");
    useSceneLayer("cutin", 0, (now) => {
        const alpha = fadeAt("in", since, fadeSec, now);
        const node: SceneGroup = { kind: "group", key: `interlude:${channel}:legacy`, matrix: translate(x.at(now), -y.at(now)), group: alpha, tag: { interlude: channel }, children: [{ kind: "plate", key: `interlude:${channel}:legacy:plate`, url: asset(legacy.url), box: CANVAS_RECT, fit: "contain", alpha: 1 }] };
        return { nodes: [node], live: alpha < 1 || x.moving(now) || y.moving(now) };
    });
    return null;
}

/** The numbers of a window without a stage clock, each on the CSS transition the DOM window ran (`ease-out` over the frame's seconds). */
function useEasedValues(values: Record<string, number>, sec: number): { at: (now: number) => Record<string, number>; moving: (now: number) => boolean } {
    const eased = useRef(new Map<string, Eased>());
    for (const [k, v] of Object.entries(values)) if (!eased.current.has(k)) eased.current.set(k, new Eased(v));
    useLayoutEffect(() => {
        const now = performance.now();
        for (const [k, v] of Object.entries(values)) eased.current.get(k)?.set(v, sec, cssEase("ease-out"), now);
    });
    return { at: (now) => Object.fromEntries([...eased.current].map(([k, e]) => [k, e.at(now)])), moving: (now) => [...eased.current.values()].some((e) => e.moving(now)) };
}

/** The window's pictures go into the scene; its name tag stays a DOM caption over the scene, placed, scaled and faded with the window. */
function InterludeWindow({ channel, panel: framedPanel, sec, live }: { channel: string; panel: InterludePanel; sec: number; live?: SimInterlude }): React.ReactElement | null {
    const p = live ? interludeAt(framedPanel, live.v) : framedPanel;
    const since = useMountedAt();
    const values = useEasedValues(interludeValues(framedPanel), sec);
    const windowRef = useRef<HTMLDivElement>(null);
    const fadeIn = framedPanel.fadeIn;
    const fadeAtNow = (now: number) => (fadeIn && fadeIn.sec > 0 ? OUT_QUAD_CURVE(Math.min(1, Math.max(0, (now - since) / (fadeIn.sec * 1000)))) : 1);
    useSceneLayer("cutin", 0.5, (now) => {
        if (live) return { nodes: [interludeNode(channel, interludeAt(live.panel, live.v), live.fade)] };
        const fade = fadeAtNow(now);
        return { nodes: [interludeNode(channel, interludeAt(framedPanel, values.at(now)), fade)], live: fade < 1 || values.moving(now) };
    });
    useClockWrite(() => {
        if (!live || !windowRef.current) return;
        Object.assign(windowRef.current.style, windowSpot(interludeAt(live.panel, live.v)), { opacity: String(live.fade) });
    });
    if (!p.label) return null;
    return (
        <div
            ref={windowRef}
            data-story-interlude={channel}
            className={cn("pointer-events-none absolute", !live && "transition-transform ease-out")}
            style={{
                ...windowSpot(p),
                width: cpx(p.frameW),
                height: cpx(p.frameH),
                ...(live ? { opacity: live.fade } : { transitionDuration: `${sec}s`, ...(fadeIn ? { ...fade("in", fadeIn.sec), animationTimingFunction: EASE_OUT_QUAD } : {}) }),
            }}
        >
            {/* `group_name`: anchored (-145.3, -85.19) from the 300 px root's centre with pivot (0, 0.5), 23 px tall, the lower-left of the square. */}
            <div
                data-story-interlude-label
                className="absolute whitespace-nowrap bg-black/80 px-[0.4em] font-medium text-white"
                style={{ left: `calc(50% + ${cpx(-145.3 * (p.w / 300))})`, top: `calc(50% + ${cpx(85.19 * (p.h / 300))})`, height: cpx(23), lineHeight: cpx(23), fontSize: cpx(15), transform: "translateY(-50%)" }}
            >
                {p.label}
            </div>
        </div>
    );
}

type Rgba = { a: number; r: number; g: number; b: number };

interface ColourTween {
    from: Rgba;
    to: Rgba;
    start: number;
    sec: number;
}

export function colourAt(t: ColourTween, now: number): Rgba {
    const u = dotweenDefaultCurve(t.sec > 0 ? Math.min(1, Math.max(0, (now - t.start) / (t.sec * 1000))) : 1);
    const mix = (a: number, b: number) => a + (b - a) * u;
    return { a: mix(t.from.a, t.to.a), r: mix(t.from.r, t.to.r), g: mix(t.from.g, t.to.g), b: mix(t.from.b, t.to.b) };
}

export function vertexColour(c: Rgba): Rgba {
    return { a: color32(c.a) / 255, r: color32(c.r) / 255, g: color32(c.g) / 255, b: color32(c.b) / 255 };
}

export function blockerFill(c: Rgba): string {
    const v = vertexColour(c);
    return `rgba(${v.r * 255}, ${v.g * 255}, ${v.b * 255}, ${v.a})`;
}

const SLIDE_W = 320;
const SLIDE_H = 180;

export function BlockerLayer({ blocker, sec, epoch = 0, clocked }: { blocker: Blocker; sec: number; epoch?: number; clocked?: Sim["blocker"] }): React.ReactElement {
    const fillRef = useRef<HTMLDivElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const imageRef = useRef<HTMLImageElement>(null);
    const tintRef = useRef<SVGFEColorMatrixElement>(null);
    const tween = useRef<ColourTween | null>(null);
    const secRef = useRef(sec);
    secRef.current = sec;
    const tintId = `story-blocker-tint-${useId().replace(/:/g, "")}`;
    const { a, r, g, b } = blocker;
    const slider = blocker.slider === true;
    const vertical = blocker.vertical === true;
    const mirror = blocker.mirror === true;
    // `_FinishCommand` resets the sprite when a fade to alpha 0 COMPLETES; a later blocker's `DOKill` cuts it first.
    const [droppedSeq, setDroppedSeq] = useState<string | undefined>(undefined);
    const [cutSeq, setCutSeq] = useState<string | undefined>(undefined);
    const imageSeq = epochKey(epoch, blocker.image ? (blocker.image.seq ?? -1) : undefined);
    const latest = clocked?.tween;
    const dropped = clocked ? latest?.done === true && latest.sec > 0 && Math.abs(latest.to.a) < 1e-6 : imageSeq === droppedSeq;
    const cut = clocked ? latest?.cutFadeOut === true : cutSeq === imageSeq;
    const imageUrl = slider || dropped || (blocker.image?.uncertain === true && !cut) ? undefined : blocker.image?.url;
    const imageSeqRef = useRef(imageSeq);
    imageSeqRef.current = imageSeq;
    const cv = clocked?.value;
    useClockWrite(() => {
        const cv = clocked?.value;
        if (!cv) return;
        const ctx = slider ? canvasRef.current?.getContext("2d") : null;
        if (ctx) {
            const pixels = ctx.createImageData(SLIDE_W, SLIDE_H);
            paintSlide(pixels.data, SLIDE_W, SLIDE_H, vertexColour(cv), mirror, vertical);
            ctx.putImageData(pixels, 0, 0);
        } else if (imageUrl) {
            const v = vertexColour(cv);
            if (imageRef.current) imageRef.current.style.opacity = String(v.a);
            tintRef.current?.setAttribute("values", `${v.r} 0 0 0 0 0 ${v.g} 0 0 0 0 0 ${v.b} 0 0 0 0 0 1 0`);
        } else if (fillRef.current) fillRef.current.style.backgroundColor = blockerFill(cv);
    });
    const onClock = clocked !== undefined;
    useLayoutEffect(() => {
        if (onClock) return;
        const now = performance.now();
        const prev = tween.current;
        const to = { a, r, g, b };
        const instant = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
        if (!prev || prev.to.a !== a || prev.to.r !== r || prev.to.g !== g || prev.to.b !== b) {
            if (prev && prev.sec > 0 && Math.abs(prev.to.a) < 1e-6 && now - prev.start < prev.sec * 1000 && imageSeqRef.current !== undefined) setCutSeq(imageSeqRef.current);
            tween.current = { from: prev ? colourAt(prev, now) : to, to, start: now, sec: instant ? 0 : Math.max(0, secRef.current) };
        }
        const ctx = slider ? canvasRef.current?.getContext("2d") : null;
        const pixels = ctx ? ctx.createImageData(SLIDE_W, SLIDE_H) : null;
        let raf = 0;
        const draw = (t: number) => {
            const tw = tween.current as ColourTween;
            const c = colourAt(tw, t);
            if (ctx && pixels) {
                paintSlide(pixels.data, SLIDE_W, SLIDE_H, vertexColour(c), mirror, vertical);
                ctx.putImageData(pixels, 0, 0);
            } else if (imageUrl) {
                const v = vertexColour(c);
                if (imageRef.current) imageRef.current.style.opacity = String(v.a);
                tintRef.current?.setAttribute("values", `${v.r} 0 0 0 0 0 ${v.g} 0 0 0 0 0 ${v.b} 0 0 0 0 0 1 0`);
            } else if (fillRef.current) fillRef.current.style.backgroundColor = blockerFill(c);
            if (t - tw.start < tw.sec * 1000) raf = requestAnimationFrame(draw);
            else if (tw.sec > 0 && Math.abs(tw.to.a) < 1e-6 && imageSeqRef.current !== undefined) setDroppedSeq(imageSeqRef.current);
        };
        draw(now);
        return () => cancelAnimationFrame(raf);
    }, [a, r, g, b, slider, vertical, mirror, imageUrl, onClock]);
    const hideFill = slider || imageUrl !== undefined;
    // Mount at the colour the running tween stands at, never the target: a sprite that appears with a fade-in must not start opaque.
    const live = cv ?? (tween.current ? colourAt(tween.current, performance.now()) : blocker);
    return (
        <>
            <div ref={fillRef} data-story-blocker className="pointer-events-none absolute inset-0" style={{ backgroundColor: blockerFill(live), ...(hideFill ? { opacity: 0 } : {}) }} />
            {imageUrl ? (
                <>
                    <svg aria-hidden="true" width="0" height="0" className="absolute">
                        <filter id={tintId} colorInterpolationFilters="sRGB">
                            <feColorMatrix ref={tintRef} type="matrix" values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 1 0" />
                        </filter>
                    </svg>
                    <img ref={imageRef} src={asset(imageUrl)} alt="" draggable={false} data-story-blocker-image={blocker.image?.name} className="pointer-events-none absolute inset-0 size-full select-none" style={{ filter: `url(#${tintId})`, opacity: vertexColour(live).a }} />
                </>
            ) : null}
            {slider ? <canvas ref={canvasRef} width={SLIDE_W} height={SLIDE_H} data-story-blocker-slide={`${vertical ? "vertical" : ""}${mirror ? "mirror" : ""}`} className="pointer-events-none absolute inset-0 size-full" /> : null}
        </>
    );
}

export function truncateNodes(nodes: readonly TextNode[], n: number): TextNode[] {
    const out: TextNode[] = [];
    let left = n;
    for (const node of nodes) {
        if (left <= 0) break;
        if (node.kind === "text") {
            const value = node.value.slice(0, left);
            left -= value.length;
            out.push({ kind: "text", value });
        } else {
            const before = typedLength(node.children);
            out.push({ ...node, children: truncateNodes(node.children, left) });
            left -= Math.min(before, left);
        }
    }
    return out;
}

function useTypedCount(type: Overlay["type"], total: number, cps: number, completeSignal = 0, onDone?: (seq: number) => void, epoch = 0, tapTarget = true): number {
    const [shown, setShown] = useState<{ seq: number; epoch: number; n: number }>({ seq: type?.seq ?? -1, epoch, n: type ? type.from : total });
    const seq = type?.seq ?? -1;
    const from = type ? Math.min(type.from, total) : total;
    const delay = type?.delay ?? 0;
    const n = !type ? total : shown.seq === seq && shown.epoch === epoch ? Math.min(total, Math.max(shown.n, from)) : from;
    const done = n >= total;
    // `_OnClicked` on a typing overlay runs `TryFinishType`: the tap completes the text.
    // A tap is the counter moving; it completes this view only if the view is the tap's target at that moment.
    const signalAt = useRef(completeSignal);
    const targetRef = useRef(tapTarget);
    targetRef.current = tapTarget;
    useEffect(() => {
        if (completeSignal === signalAt.current) return;
        signalAt.current = completeSignal;
        if (seq >= 0 && targetRef.current) setShown({ seq, epoch, n: total });
    }, [completeSignal, seq, total, epoch]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a replayed step (`epoch`) reports again.
    useEffect(() => {
        if (seq >= 0 && done) onDone?.(seq);
    }, [seq, done, onDone, epoch]);
    useEffect(() => {
        if (seq < 0 || done) return;
        const perChar = stickerCharMs(cps, delay);
        if (!(perChar > 0)) {
            setShown({ seq, epoch, n: total });
            return;
        }
        let last = performance.now();
        let acc = 0;
        let raf = 0;
        const tick = (now: number) => {
            acc += now - last;
            last = now;
            const chars = Math.floor(acc / perChar);
            if (chars > 0) {
                acc -= chars * perChar;
                setShown((s) => ({ seq, epoch, n: Math.min(total, Math.max(s.seq === seq && s.epoch === epoch ? s.n : 0, from) + chars) }));
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [seq, from, delay, total, cps, done, epoch]);
    return n;
}

export function stickerTransform(rotate: number, scale: number): string | undefined {
    return rotate === 0 && scale === 1 ? undefined : `rotate(${-rotate}deg) scale(${scale})`;
}

export function OverlayText({
    overlay,
    kind,
    sec = 0,
    leavingSec,
    live,
    cps = DEFAULT_SETTINGS.cps,
    completeSignal,
    tapTarget,
    onTyped,
    epoch,
    tweenId,
}: {
    overlay: Overlay;
    kind: "subtitle" | "sticker";
    sec?: number;
    leavingSec?: number;
    live?: { alpha: number };
    cps?: number;
    completeSignal?: number;
    tapTarget?: boolean;
    onTyped?: (seq: number) => void;
    epoch?: number;
    tweenId?: string;
}): React.ReactElement {
    const nodes = useMemo(() => parseStoryText(overlay.text), [overlay.text]);
    const total = useMemo(() => typedLength(nodes), [nodes]);
    const typed = useTypedCount(leavingSec === undefined ? overlay.type : undefined, total, cps, completeSignal, onTyped, epoch, tapTarget);
    const outer = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const writers = useContext(ClockWritersContext);
    const tweened = () => {
        const s = tweenId === undefined ? undefined : writers?.sim()?.stickers[tweenId];
        return s && s.born === overlay.born ? s.pose : undefined;
    };
    const pose = tweened() ?? { x: overlay.x, y: overlay.y, rotate: overlay.rotate ?? 0, alpha: overlay.alpha ?? 1, scale: overlay.scale ?? 1 };
    useClockWrite(() => {
        if (outer.current && live) outer.current.style.opacity = String(live.alpha);
        const p = tweened();
        if (!p || !outer.current || !inner.current) return;
        Object.assign(outer.current.style, { left: cpx(p.x), top: cpx(p.y), transform: stickerTransform(p.rotate, p.scale) ?? "" });
        inner.current.style.opacity = String(p.alpha);
    });
    const motion: React.CSSProperties = live ? { opacity: live.alpha } : leavingSec === undefined ? fade("in", 0.25) : { animationName: "story-fade-out", animationDuration: `${leavingSec}s`, animationTimingFunction: DOTWEEN_DEFAULT_EASE, animationFillMode: "both" };
    return (
        <div
            ref={outer}
            data-story-overlay={kind}
            data-story-overlay-leaving={leavingSec === undefined ? undefined : ""}
            className={cn("absolute whitespace-pre-wrap text-white/95 [text-shadow:0_1px_2px_rgba(0,0,0,.9),0_0_12px_rgba(0,0,0,.6)]", kind === "subtitle" && "font-medium")}
            // LINE HEIGHT IS 1.25 OF THE SIZE, read off the scripts rather than
            // chosen: `act51side_st01` stacks three 800 px stickers at size 24 on
            // a 120 px stride (y 150, 270, 390) and its first block is 233
            // characters, four lines in the game, so a line box is 30 px. The
            // `leading-relaxed` this carried (1.625, 39 px) made the block 156 px
            // and drew it over the sticker below.
            style={{
                left: cpx(pose.x),
                top: cpx(pose.y),
                width: cpx(overlay.width),
                fontSize: cpx(overlay.size),
                lineHeight: 1.25,
                textAlign: overlay.alignment,
                transition: `left ${sec}s ${DOTWEEN_DEFAULT_EASE}, top ${sec}s ${DOTWEEN_DEFAULT_EASE}`,
                transformOrigin: "0 0",
                transform: stickerTransform(pose.rotate, pose.scale),
                zIndex: overlay.obj,
                ...motion,
            }}
        >
            {/* Overlay text carries the same markup as a line: `<i>` on 487
                stickers and subtitles, `<color>` on 142 (act41side_st01 printed
                the tags). The nickname is already substituted by the engine.
                A `stickertween` alpha sits on its own box, because the arrival
                fade's fill would otherwise hold the opacity at 1. */}
            <div ref={inner} style={{ opacity: pose.alpha, transition: `opacity ${sec}s ${DOTWEEN_DEFAULT_EASE}` }} data-story-typed={typed < total ? typed : undefined}>
                {renderStoryNodes(typed < total ? truncateNodes(nodes, typed) : nodes)}
            </div>
        </div>
    );
}
