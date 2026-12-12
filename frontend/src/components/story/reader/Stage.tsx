/**
 * THE FRAME THE SCENE IS DRAWN INTO: the 16:9 canvas box, what fills the stage
 * outside it, and the camera shake over the part of it the client moves.
 *
 * The stage spans the viewport edge to edge; the CANVAS inside it is the
 * largest 16:9 box, centred, which is what the client's `fit_mode="BLACK_MASK"`
 * makes (`docs/story-reader-captures.md`, 0). What goes outside that box is our
 * named trade: the background redrawn blurred by default, the client's black
 * under the "Letterbox like the game" setting.
 *
 * What is drawn INSIDE lives beside this file: `StageLayers.tsx` for the scene,
 * `StageSprites.tsx` for the characters, `stageFx.tsx` for the four effects
 * both use. The scene-camera layers draw through one WebGL scene target
 * (`sceneGraph.ts`, `sceneRenderer.ts`) shown in one canvas, the camera colour
 * applied by the exact pass on its way to the view.
 */
import type React from "react";
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { asset } from "#/components/operators/detail/impl/assets";
import { type BgEffect, bandEffects, cgBand, type EdgeScene } from "#/lib/story/bgeffect";
import { CANVAS_H, CANVAS_W, CPX_BOX, cpx } from "#/lib/story/canvas";
import type { DisplaySlot } from "#/lib/story/displays";
import type { CameraShake } from "#/lib/story/engine";
import type { FocusOut, Frame } from "#/lib/story/scene";
import { shakeAt, shakePath } from "#/lib/story/tween";
import { cn } from "#/lib/utils";
import { EffectLayer } from "./EffectLayer";
import { SceneCanvas, SceneContext, useSceneRenderer } from "./SceneView";
import { BlockerLayer, CgItems, CurtainFills, CutinPlate, InterludePanels, Layer, OverlayText, Panels, ShownItemPhoto, TimerClock } from "./StageLayers";
import { Displays, Spells, Stamps } from "./StageOverlays";
import { castLabel, Sprites } from "./StageSprites";
import { registerSceneGraph, SceneGraph } from "./sceneGraph";
import { CameraColor, cameraColorOn, cameraColorValues, dotweenDefaultCurve, fade, joinFilters } from "./stageFx";
import { UiPrefabLayer } from "./UiPrefabLayer";
import { useChaosFx, usePostBlurFx } from "./useCameraFx";
import { ClockWritersContext, useClockWrite, useStageClock } from "./useStageClock";
import type { StageClock } from "./useStoryPlayer";

/**
 * What fills the stage OUTSIDE the canvas box. `mask` is the client's own
 * black (the "Letterbox like the game" setting). `extend` is
 * OUR trade, the default: the current background is redrawn cover-scaled across
 * the whole stage, blurred and darkened, so a wide screen sees a continuation
 * of the scene instead of two bars. On a 16:9 stage the box is the stage and
 * the two are identical.
 */
export type StageFill = "extend" | "mask";

const EXTEND_FILTER = "blur(24px) brightness(0.45)";
const CG_STILL = { p: 0, s: 0, a: 0, r: 0, pDelay: 0, sDelay: 0, aDelay: 0 };
const CG_LAYERS = [1, 2, 3, 4, 5] as const;

export interface IStageProps {
    frame: Frame | null;
    /** The box the reader gives the stage. The CANVAS is the largest 16:9 rectangle inside it. Defaults to a 16:9 box. */
    className?: string;
    /** The live `[camerashake]`, with the sequence number that restarts it. */
    shake?: { seq: number; params: CameraShake } | null;
    clock?: StageClock | null;
    /** The "Letterbox like the game" setting: black outside the box, as the client draws it. */
    fill?: StageFill;
    sceneEffects?: boolean;
    cps?: number;
    revealKey?: number;
    typeEpoch?: number;
    completeSignal?: number;
    onRevealDone?: (revealKey: number) => void;
    children?: React.ReactNode;
    onClick?: (e: React.MouseEvent) => void;
    onContextMenu?: (e: React.MouseEvent) => void;
    label: string;
}

/**
 * The 4% overscale is not decoration: a 24 px blur samples past the plate's own
 * edges and would fade to transparent against the black stage without it.
 */
const extendFilter = (colour: string | undefined) => joinFilters(EXTEND_FILTER, colour) ?? EXTEND_FILTER;

function ExtendFill({ url, colour, fillRef }: { url: string; colour: string | undefined; fillRef: React.Ref<HTMLImageElement> }): React.ReactElement {
    return <img key={url} ref={fillRef} src={asset(url)} alt="" aria-hidden="true" draggable={false} data-story-extend-fill className="pointer-events-none absolute inset-0 size-full select-none object-cover" style={{ filter: extendFilter(colour), scale: "1.04", ...fade("in", 0.4) }} />;
}

/** `_ExecuteCameraShake` moves `SceneCanvas/panel_static_padding/panel_avg`, by (x, y) canvas px with y down: its scene segments and the DOM captions in it; the effect and CG item segments are its siblings and stay. */
function moveCamera(scene: HTMLElement, graph: SceneGraph, x: number, y: number): void {
    const translate = x !== 0 || y !== 0 ? `${cpx(x)} ${cpx(y)}` : "";
    for (const el of scene.querySelectorAll<HTMLElement>("[data-story-panel-avg]")) el.style.translate = translate;
    graph.setShake(x, y);
}

function useCameraShake(ref: React.RefObject<HTMLDivElement | null>, graph: SceneGraph, shake: { seq: number; params: CameraShake } | null | undefined): void {
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        const p = shake?.params;
        if (!p || p.stop || p.duration <= 0 || prefersReducedMotion()) {
            moveCamera(el, graph, 0, 0);
            return;
        }
        const path = shakePath({ seconds: p.duration, strength: [p.xStrength, p.yStrength], vibrato: p.vibrato, randomness: p.randomness, fadeOut: p.fadeOut, vector: true, seed: p.seed });
        const start = performance.now();
        let raf = 0;
        const tick = (now: number) => {
            const elapsed = (now - start) / 1000;
            if (!p.loop && elapsed >= p.duration) {
                moveCamera(el, graph, 0, 0);
                return;
            }
            const lap = p.loop ? elapsed % p.duration : elapsed;
            const [x, y] = shakeAt(path, p.duration * dotweenDefaultCurve(Math.min(1, lap / p.duration)));
            moveCamera(el, graph, x, -y);
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => {
            cancelAnimationFrame(raf);
            moveCamera(el, graph, 0, 0);
        };
    }, [ref, graph, shake]);
}

function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The stage, and the CANVAS inside it.
 *
 * `fit_mode="BLACK_MASK"` is on every story in the EN corpus, and it is not an
 * overlay on a full-width canvas, it IS the canvas
 * (`docs/story-reader-captures.md`, 0): on the captured 2340x1080 screen the
 * non-black columns are exactly 210 through 2129, a centred 1920x1080 box, and
 * the canvas is 1280x720 across it at 1.5 device px per canvas px. So the box
 * below is the largest 16:9 rectangle that fits the stage, centred, everything
 * the script places lives inside it, and one canvas pixel is that box's width
 * over 1280 rather than the stage's.
 *
 * The reader's own chrome, the toolbar and the text box, is `children` and
 * stays OUTSIDE the box against the stage, which is what keeps the text box's
 * stage-relative margins where they shipped.
 */
export function Stage({ frame, shake, children, onClick, onContextMenu, label, className, fill = "extend", sceneEffects = true, cps, revealKey, typeEpoch = 0, completeSignal, onRevealDone, clock }: IStageProps): React.ReactElement {
    const state = frame?.state;
    const [typed, setTyped] = useState<{ key: number; seqs: ReadonlySet<number> }>(() => ({ key: typeEpoch, seqs: new Set() }));
    const epochRef = useRef(typeEpoch);
    epochRef.current = typeEpoch;
    const onTyped = useCallback(
        (seq: number) =>
            setTyped((t) => {
                const key = epochRef.current;
                if (t.key !== key) return { key, seqs: new Set([seq]) };
                return t.seqs.has(seq) ? t : { key, seqs: new Set(t.seqs).add(seq) };
            }),
        [],
    );
    const typedNow = typed.key === typeEpoch ? typed.seqs : null;
    // `StickerPanel._OnClicked` finishes only `m_currentSticker`, and only its type end raises the auto click.
    const current = state?.stickerCurrent;
    const typing = [state?.subtitle?.type?.seq, current !== undefined ? state?.stickers[current]?.type?.seq : undefined].filter((q): q is number => q !== undefined && !typedNow?.has(q));
    const overlaysTyped = typing.length === 0;
    useEffect(() => {
        if (overlaysTyped && revealKey !== undefined) onRevealDone?.(revealKey);
    }, [overlaysTyped, revealKey, onRevealDone]);
    const sec = frame?.transitionSec ?? 0;
    const blocker = state?.blocker ?? { a: 0, r: 0, g: 0, b: 0 };
    const ease = frame?.ease;
    const focus: FocusOut = state?.focus ?? {};
    const param = state?.focusParam;
    const clocked = useStageClock(clock, state);
    const modelGray = clocked.gray;
    const grayscale = modelGray ?? state?.effects.grayscale;
    const invert = state?.effects.colorInverse;
    const uid = useId().replace(/:/g, "");
    const colorId = `story-camera-${uid}`;
    const colorRef = useRef<SVGFEColorMatrixElement>(null);
    const canvasRef = useRef<HTMLDivElement>(null);
    // The scene's own colour is the exact pass in the renderer; this SVG matrix greys only what the scene canvas cannot draw: the fill outside the box and the interlude name tags.
    const colourOf = (gray: number | undefined) => (cameraColorOn(gray, invert) ? `url(#${colorId})` : undefined);
    const fillRef = useRef<HTMLImageElement>(null);
    const captionRef = useRef<HTMLDivElement>(null);
    const [graph] = useState(() => new SceneGraph());
    useLayoutEffect(() => (canvasRef.current ? registerSceneGraph(canvasRef.current, graph) : undefined), [graph]);
    useSceneRenderer(graph, canvasRef);
    useChaosFx(graph, state?.chaos, typeEpoch);
    usePostBlurFx(graph);
    useLayoutEffect(() => graph.setColour(grayscale ?? 0, invert ?? 0), [graph, grayscale, invert]);
    useCameraShake(canvasRef, graph, clocked.camera ? null : shake);
    const sectionRef = useRef<HTMLElement>(null);
    useClockWrite(() => {
        const s = clocked.writers.sim();
        if (!s) return;
        const gray = s.gray.value;
        graph.setColour(gray, invert ?? 0);
        if (fillRef.current) fillRef.current.style.filter = extendFilter(colourOf(gray));
        if (captionRef.current) captionRef.current.style.filter = colourOf(gray) ?? "";
        colorRef.current?.setAttribute("values", cameraColorValues(gray, invert ?? 0));
        colorRef.current?.closest("svg")?.setAttribute("data-story-gray", String(gray));
        const [x, y] = s.camera.offset;
        if (canvasRef.current) moveCamera(canvasRef.current, graph, x, -y);
        sectionRef.current?.style.setProperty("--story-dialog-alpha", String(s.dialog.alpha));
        graph.invalidate();
    }, clocked.writers);
    // biome-ignore lint/correctness/useExhaustiveDependencies: the frame is the trigger; its value is not read.
    useLayoutEffect(() => {
        canvasRef.current?.getBoundingClientRect();
    }, [frame]);
    const cgItems = clocked.cg ? Object.fromEntries(Object.entries(clocked.cg).map(([k, c]) => [k, { ...c.item, ...c.pose, alpha: c.pose.alpha * c.group, tween: CG_STILL }])) : state?.cgItems;
    // One scene segment per slot-canvas order (`cgBand`), so each effect layer draws between the CG item layers around it.
    const cgGroup = (band: number) => {
        const rows = Object.entries(cgItems ?? {}).filter(([, c]) => cgBand(c.layer) === band);
        if (rows.length === 0) return null;
        return <CgItems band={band} items={Object.fromEntries(rows)} focus={focus.items} param={param} sec={sec} live={clocked.cg} />;
    };
    // The extend fill follows whatever the scene has behind it: a `largebg`
    // strip's first panel, else the background layer. With neither there is
    // nothing to continue and the stage stays black.
    const fillUrl = state?.panels?.urls[0] ?? state?.background?.url;
    const around: EdgeScene = {
        cg: Object.values(cgItems ?? {}).map((c) => c.layer),
        effects: [...Object.values(state?.bgEffects ?? {}).map(({ layer, image, imgLayer }) => ({ layer, image, imgLayer })), ...Object.values(state?.displayFx ?? {}).map(({ layer, slot }) => ({ layer, slot }))],
        cutins: Object.keys(clocked.cutins ?? state?.cutins ?? {}).length,
        interludes: Object.keys(state?.interludes ?? {}).length,
        slotContent: [...Object.values(state?.displays ?? {}), ...Object.values(state?.kvs ?? {})].map(({ slot, layer }) => ({ slot, layer })),
    };
    const displayFx = useMemo(() => {
        const out: Record<DisplaySlot, Record<string, BgEffect> | undefined> = { bgover: undefined, charover: undefined, cgover: undefined };
        for (const [id, fx] of Object.entries(state?.displayFx ?? {})) out[fx.slot] = { ...out[fx.slot], [id]: fx };
        return out;
    }, [state?.displayFx]);
    return (
        <SceneContext.Provider value={graph}>
            <ClockWritersContext.Provider value={clocked.writers}>
                {/* biome-ignore lint/a11y/useKeyWithClickEvents: the stage is a canvas-like surface; keyboard advance is the reader's window hotkeys (Space, Enter, ArrowRight). */}
                <section
                    ref={sectionRef}
                    aria-label={label}
                    onClick={onClick}
                    onContextMenu={onContextMenu}
                    className={cn("relative w-full select-none overflow-hidden bg-black outline-none [container-type:size]", className ?? "aspect-video")}
                    style={{ "--story-cpx": CPX_BOX, ...(clocked.dialog === undefined ? {} : { "--story-dialog-alpha": String(clocked.dialog) }) } as React.CSSProperties}
                    data-story-stage
                    data-story-fill={fill}
                >
                    {fill === "extend" && fillUrl ? <ExtendFill url={fillUrl} colour={colourOf(grayscale)} fillRef={fillRef} /> : null}
                    <div
                        ref={canvasRef}
                        data-story-canvas
                        className="absolute overflow-hidden"
                        // `calc(1280 * cpx)` and `calc(720 * cpx)` ARE the largest 16:9
                        // box, because `cpx` is `min(width/1280, height*16/9/1280)`.
                        style={{ left: "50%", top: "50%", translate: "-50% -50%", width: cpx(CANVAS_W), height: cpx(CANVAS_H) }}
                    >
                        <div data-story-scene-layers className="absolute inset-0">
                            {state?.panels ? null : <Layer layer={state?.background} sec={sec} kind="background" focus={focus.bg} ease={ease} param={param} objects={clocked.objects("background")} />}
                            <Panels panels={state?.panels} sec={sec} focus={focus.bg} ease={ease} param={param} />
                            <Displays displays={state?.displays} slot="bgover" sec={sec} ease={ease} />
                            <UiPrefabLayer kvs={state?.kvs} slot="bgover" sec={sec} ease={ease} />
                            <EffectLayer around={around} effects={displayFx.bgover} enabled={sceneEffects} band="bgover" segment="bgover" order={2} />
                            <EffectLayer around={around} effects={bandEffects(state?.bgEffects, "char")} enabled={sceneEffects} band="scene-char" segment="fx-char" />
                            <Sprites slots={state?.slots ?? {}} clocked={clocked.slots} focus={focus.char} param={param} />
                            <Displays displays={state?.displays} slot="charover" sec={sec} ease={ease} />
                            <UiPrefabLayer kvs={state?.kvs} slot="charover" sec={sec} ease={ease} />
                            <EffectLayer around={around} effects={displayFx.charover} enabled={sceneEffects} band="charover" segment="charover" order={2} />
                            <EffectLayer around={around} effects={bandEffects(state?.bgEffects, "cg")} enabled={sceneEffects} band="scene-cg" segment="fx-cg" />
                            <Layer layer={state?.image} sec={sec} kind="image" focus={focus.cg} ease={ease} param={param} objects={clocked.objects("image")} />
                            <EffectLayer around={around} effects={bandEffects(state?.bgEffects, "item")} enabled={sceneEffects} band="scene-item" segment="fx-item" />
                            {clocked.item !== undefined ? clocked.item && <ShownItemPhoto key={clocked.item.data.seq} item={{ ...clocked.item.data, alpha: clocked.item.alpha }} sec={0} live={clocked.item} /> : state?.item ? <ShownItemPhoto key={state.item.seq} item={state.item} sec={sec} ease={ease} /> : null}
                            <Displays displays={state?.displays} slot="cgover" sec={sec} ease={ease} />
                            <UiPrefabLayer kvs={state?.kvs} slot="cgover" sec={sec} ease={ease} />
                            <EffectLayer around={around} effects={displayFx.cgover} enabled={sceneEffects} band="cgover" segment="cgover" order={2} />
                            <EffectLayer around={around} effects={bandEffects(state?.bgEffects, "low")} enabled={sceneEffects} band="scene-low" segment="fx-low" />
                            {cgGroup(0)}
                            <EffectLayer around={around} effects={bandEffects(state?.bgEffects, "l0")} enabled={sceneEffects} band="scene-l0" segment="fx-l0" />
                            {clocked.cutins
                                ? Object.entries(clocked.cutins)
                                      .sort(([, a], [, b]) => a.cutin.seq - b.cutin.seq)
                                      .map(([key, c]) => <CutinPlate key={key} cutin={c.cutin} sec={sec} clocked={c} />)
                                : Object.entries(state?.cutins ?? {})
                                      .sort(([, a], [, b]) => a.seq - b.seq)
                                      .map(([widget, c]) => <CutinPlate key={`${widget}:${c.seq}:${c.closing ? "out" : "in"}`} cutin={c} sec={sec} />)}
                        </div>
                        <div data-story-cgitems className="pointer-events-none absolute inset-0">
                            {CG_LAYERS.map((k) => (
                                <Fragment key={k}>
                                    {cgGroup(k)}
                                    <EffectLayer around={around} effects={bandEffects(state?.bgEffects, `l${k}`)} enabled={sceneEffects} band={`scene-l${k}`} segment={`fx-l${k}`} />
                                </Fragment>
                            ))}
                            {cgGroup(6)}
                            <EffectLayer around={around} effects={bandEffects(state?.bgEffects, "top")} enabled={sceneEffects} band="scene-top" segment="fx-top" />
                            <SceneCanvas label={castLabel(state?.slots ?? {})} />
                            {/* The interlude windows draw in the scene's cutin segment; their name tags are text (exception (iv)), drawn here over the scene with the camera colour as the SVG matrix. */}
                            <div ref={captionRef} data-story-panel-avg data-story-captions className="pointer-events-none absolute inset-0" style={{ filter: colourOf(grayscale) }}>
                                {state ? <InterludePanels panels={state.interludes} sec={sec} clocked={clocked.interludes} /> : null}
                            </div>
                        </div>
                        <BlockerLayer blocker={blocker} sec={sec} epoch={typeEpoch} clocked={clocked.blocker} />
                        <Stamps stamps={state?.stamps} />
                        <CurtainFills curtains={state?.curtains} clocked={clocked.curtains} />
                        {state?.popupHead ? (
                            <img
                                key={state.popupHead.url}
                                src={asset(state.popupHead.url)}
                                alt=""
                                draggable={false}
                                data-story-popuphead={state.popupHead.key}
                                className="absolute size-[18%] select-none rounded-full object-cover ring-2 ring-white/70"
                                style={{ left: state.popupHead.x === undefined ? "6%" : cpx(state.popupHead.x), top: state.popupHead.y === undefined ? "62%" : cpx(state.popupHead.y), ...fade("in", 0.25) }}
                            />
                        ) : null}
                        <CameraColor id={colorId} amount={grayscale ?? 0} inverse={invert ?? 0} matrixRef={colorRef} />
                    </div>
                    {children}
                    {/* `panel_subtitle` and `panel_stickers` follow `panel_dialog` in `panel_avg`, so they draw
                over the text box (`children`, no z-index, earlier in the DOM) and under the decision layer (z-10). */}
                    <div data-story-ui-overlays className="pointer-events-none absolute overflow-hidden" style={{ left: "50%", top: "50%", translate: "-50% -50%", width: cpx(CANVAS_W), height: cpx(CANVAS_H) }}>
                        {state?.subtitle ? <OverlayText overlay={state.subtitle} kind="subtitle" cps={cps} completeSignal={completeSignal} onTyped={onTyped} epoch={typeEpoch} /> : null}
                        {clocked.stickersOut
                            ? Object.entries(clocked.stickersOut).map(([id, o]) => <OverlayText key={`gone:${id}`} overlay={o.overlay} kind="sticker" leavingSec={0} live={o} />)
                            : state
                              ? Object.entries(state.stickersGone ?? {}).map(([id, o]) => <OverlayText key={`gone:${id}`} overlay={o} kind="sticker" leavingSec={o.fadeSec} />)
                              : null}
                        {state ? Object.entries(state.stickers).map(([id, o]) => <OverlayText key={id} overlay={o} kind="sticker" sec={sec} cps={cps} completeSignal={completeSignal} tapTarget={id === current} onTyped={onTyped} epoch={typeEpoch} tweenId={id} />) : null}
                        {state?.timer ? <TimerClock key={state.timer.seq} timer={state.timer} /> : null}
                        <Spells spells={state?.spells} />
                    </div>
                </section>
            </ClockWritersContext.Provider>
        </SceneContext.Provider>
    );
}
