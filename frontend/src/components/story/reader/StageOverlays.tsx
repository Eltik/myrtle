/** The displayable manager's stamps, spells and `[avgdisplay(style=bg)]` pictures. */
import type React from "react";
import { useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { asset } from "#/components/operators/detail/impl/assets";
import { type AnimTextStamp, STAMP_CLIP, STAMP_CLIP_END, STAMP_LAYOUT, STAMP_SETTLED, STAMP_SPRITES, sampleBaked, sampleCurve, stampSpriteUrl } from "#/lib/story/animtext";
import { CANVAS_H, CANVAS_W, cpx } from "#/lib/story/canvas";
import type { Sim } from "#/lib/story/clockSim";
import { type Display, type DisplaySlot, SPELL_CLIP, SPELL_LAYOUT, type Spell } from "#/lib/story/displays";
import { EASE_OUT_QUAD } from "#/lib/story/ease";
import { countSpellFallback } from "#/lib/story/spellSticker";
import { useEased, useSceneLayer } from "./SceneView";
import { about, CANVAS_RECT, scale } from "./sceneGraph";
import { SpellPreloadContext } from "./spellPreload";
import type { SpellStickerView } from "./spellStickerView";
import { ClockWritersContext, useClockWrite } from "./useStageClock";

export function prefersReducedMotion(): boolean {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** A RectTransform as CSS against its parent's centre: `x`,`y` is the pivot's place, y up. */
function place(x: number, y: number, w: number, h: number, px = 0.5, py = 0.5): React.CSSProperties {
    return { position: "absolute", left: `calc(50% + ${cpx(x - w * px)})`, top: `calc(50% - ${cpx(y + h * (1 - py))})`, width: cpx(w), height: cpx(h) };
}

/** A Sliced Image: Unity's border is (left, bottom, right, top) in sprite px, drawn at canvas scale. */
function sliced(url: string, border: readonly [number, number, number, number]): React.CSSProperties {
    const [l, b, r, t] = border;
    return { borderStyle: "solid", borderColor: "transparent", borderImageSource: `url("${url}")`, borderImageSlice: `${t} ${r} ${b} ${l} fill`, borderImageWidth: [t, r, b, l].map((n) => cpx(n)).join(" "), borderImageRepeat: "stretch" };
}

function sprite(template: string, file: string): string {
    return asset(stampSpriteUrl(template, file));
}

/** The furthest right the text column starts during the clip (its last key), so a fit holds for the whole animation. */
const TEXT_X_MAX = STAMP_CLIP.textX[STAMP_CLIP.textX.length - 1][1];

function Stamp({ stamp }: { stamp: AnimTextStamp }): React.ReactElement {
    const L = STAMP_LAYOUT;
    const root = useRef<HTMLDivElement>(null);
    const outer = useRef<HTMLDivElement>(null);
    const icon = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const back = useRef<HTMLDivElement>(null);
    const start = useRef<HTMLDivElement>(null);
    const camps = useRef<HTMLDivElement>(null);
    const text = useRef<HTMLDivElement>(null);
    const bricks = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];

    const draw = (t: number) => {
        const c = STAMP_CLIP;
        const set = (el: HTMLElement | null, s: Partial<CSSStyleDeclaration>) => {
            if (el) Object.assign(el.style, s);
        };
        set(root.current, { opacity: String(sampleCurve(c.rootAlpha, t)) });
        const so = sampleCurve(c.outerSize, t);
        set(outer.current, { ...(place(L.iconX, 0, so, so) as Partial<CSSStyleDeclaration>), opacity: String(sampleCurve(c.outerAlpha, t)) });
        set(icon.current, { opacity: String(sampleCurve(c.iconAlpha, t)) });
        const si = sampleCurve(c.innerSize, t);
        set(inner.current, place(0, 0, si, si) as Partial<CSSStyleDeclaration>);
        set(back.current, { scale: String(sampleCurve(c.backScale, t)) });
        set(start.current, { opacity: String(sampleCurve(c.startAlpha, t)), scale: String(sampleCurve(c.startScale, t)), rotate: `${-sampleBaked(c.startRotZ, t)}deg` });
        c.bricks.forEach((b, i) => {
            set(bricks[i].current, place(sampleCurve(b.x, t), sampleCurve(b.y, t), L.brick, L.brick) as Partial<CSSStyleDeclaration>);
        });
        set(camps.current, { opacity: String(sampleCurve(c.campsAlpha, t)), rotate: `${-sampleBaked(c.campsRotZ, t)}deg` });
        set(text.current, { left: `calc(50% + ${cpx(sampleCurve(c.textX, t))})` });
    };

    const writers = useContext(ClockWritersContext);
    // biome-ignore lint/correctness/useExhaustiveDependencies: with no stage clock the stamp stands at its settled pose.
    useLayoutEffect(() => {
        if (!writers) draw(STAMP_SETTLED);
    }, [writers]);
    useClockWrite(() => {
        const t = stampTime(writers?.sim(), stamp.seq);
        if (t === null) {
            if (root.current) root.current.style.opacity = "0";
        } else draw(t);
    });

    // The prefab's line grows with its text and has no limit; a long English place name would run off the canvas.
    useLayoutEffect(() => {
        const el = text.current;
        const box = root.current;
        if (!el || !box) return;
        el.style.removeProperty("--stamp-fit");
        const unit = box.getBoundingClientRect().width / L.root.w;
        const lines = el.querySelectorAll<HTMLElement>("[data-stamp-line]");
        const wide = Math.max(0, ...Array.from(lines, (n) => n.scrollWidth)) / (unit || 1);
        const room = CANVAS_W / 2 - L.gradient.right - (stamp.x + TEXT_X_MAX);
        if (unit > 0 && wide > room && room > 0) el.style.setProperty("--stamp-fit", (room / wide).toFixed(4));
    }, [stamp]);

    const lineCount = Number(stamp.showMain) + Number(stamp.showSub);
    return (
        <div ref={root} data-story-stamp={stamp.template} className="pointer-events-none" style={{ ...place(stamp.x, stamp.y, L.root.w, L.root.h), opacity: 0 }}>
            <div ref={outer} style={{ ...sliced(sprite(stamp.template, STAMP_SPRITES.outer.file), STAMP_SPRITES.outer.border), rotate: "-45deg" }} />
            <img src={sprite(stamp.template, STAMP_SPRITES.shadow.file)} alt="" draggable={false} className="max-w-none select-none" style={place(L.shadow.x, 0, L.shadow.w, L.shadow.h, 0, 0.5)} />
            <div ref={text} data-stamp-text style={{ position: "absolute", top: "50%", width: "max-content", height: cpx(L.text.h), translate: "0 -50%", display: "flex", flexDirection: "column", justifyContent: "center", gap: lineCount > 1 ? cpx(L.text.spacing) : 0 }}>
                <div style={{ position: "absolute", top: 0, bottom: 0, left: cpx(-L.gradient.left), right: cpx(-L.gradient.right), opacity: L.gradient.alpha, ...sliced(sprite(stamp.template, STAMP_SPRITES.gradient.file), STAMP_SPRITES.gradient.border) }} />
                {stamp.showMain ? (
                    <div data-stamp-line="main" className="relative flex items-end whitespace-nowrap text-white" style={{ height: cpx(L.main.h), fontSize: `calc(${cpx(L.main.size)} * var(--stamp-fit, 1))`, fontWeight: 900, lineHeight: 1 }}>
                        {stamp.main}
                    </div>
                ) : null}
                {stamp.showSub ? (
                    <div data-stamp-line="sub" className="relative flex items-start whitespace-nowrap text-white" style={{ height: cpx(L.sub.h), fontSize: `calc(${cpx(L.sub.size)} * var(--stamp-fit, 1))`, fontWeight: 500, lineHeight: 1 }}>
                        {stamp.sub}
                    </div>
                ) : null}
            </div>
            <div ref={icon} style={place(L.iconX, 0, L.icon, L.icon)}>
                <div ref={inner} style={{ ...sliced(sprite(stamp.template, STAMP_SPRITES.inner.file), STAMP_SPRITES.inner.border), opacity: L.innerAlpha, rotate: "-45deg" }} />
                <div ref={back} style={place(0, 0, L.back, L.back)}>
                    <img src={sprite(stamp.template, STAMP_SPRITES.back.file)} alt="" draggable={false} className="size-full max-w-none select-none" style={{ opacity: L.backAlpha, rotate: "-45deg" }} />
                </div>
                <div ref={start} style={place(0, 0, L.icon, L.icon)}>
                    {bricks.map((ref, i) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: the four bricks are fixed prefab children.
                        <div key={i} ref={ref} style={{ backgroundImage: `url("${sprite(stamp.template, STAMP_SPRITES.brick.file)}")`, backgroundSize: "100% 100%" }} />
                    ))}
                </div>
                <div ref={camps} data-stamp-camps style={{ ...place(0, 0, L.camps.w, L.camps.h), backgroundImage: `url("${sprite(stamp.template, STAMP_SPRITES.camps.file)}")`, backgroundSize: "100% 100%" }} />
            </div>
        </div>
    );
}

/** `[animtext]` stamps; each one's clip runs on its own clock from the moment it mounts. */
export function Stamps({ stamps }: { stamps: Record<string, AnimTextStamp> | undefined }): React.ReactElement | null {
    if (!stamps) return null;
    const list = Object.values(stamps);
    if (list.length === 0) return null;
    return (
        <div data-story-stamps className="pointer-events-none absolute inset-0">
            {list.map((s) => (
                <Stamp key={s.seq} stamp={s} />
            ))}
        </div>
    );
}

/** Seconds into a spell's show clip on the stage clock: `null` once played (or with no clock), -Infinity while its show is still ahead. */
export function spellTime(sim: Sim | null | undefined, seq: number): number | null {
    if (!sim) return null;
    const c = sim.spells[seq];
    if (c) return Math.max(0, (sim.now - c.start) / 1000);
    return sim.spellsDone[seq] ? null : Number.NEGATIVE_INFINITY;
}

export function spellReveal(t: number | null, [from, to]: readonly [number, number]): number {
    return t === null ? 1 : Math.min(1, Math.max(0, (t - from) / (to - from)));
}

function stampTime(sim: Sim | null | undefined, seq: number): number | null {
    if (!sim) return STAMP_SETTLED;
    const c = sim.stamps[seq];
    if (!c) return null;
    return sim.instant ? STAMP_SETTLED : Math.min(STAMP_CLIP_END, Math.max(0, (sim.now - c.start) / 1000));
}

/** One line of a spell, fitted to its layout element's max width (best fit) and revealed left to right over its window of the show clip, on the stage clock. */
function SpellLine({ line, text, size, scale, maxW, window, italic, alpha, seq }: { line: "main" | "sub"; text: string; size: number; scale: readonly number[]; maxW: number; window: [number, number]; italic: boolean; alpha: number; seq: number }): React.ReactElement {
    const ref = useRef<HTMLDivElement>(null);
    const writers = useContext(ClockWritersContext);
    // biome-ignore lint/correctness/useExhaustiveDependencies: a new text is a new width to fit.
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.removeProperty("--spell-fit");
        const box = el.closest<HTMLElement>("[data-story-spell]");
        const unit = box ? box.getBoundingClientRect().width / SPELL_LAYOUT.root.w : 0;
        const wide = (el.scrollWidth * scale[0]) / (unit || 1);
        if (unit > 0 && wide > maxW) el.style.setProperty("--spell-fit", (maxW / wide).toFixed(4));
    }, [text, scale, maxW]);
    useClockWrite(() => {
        const el = ref.current;
        el?.style.setProperty("--spell-reveal", spellReveal(spellTime(writers?.sim(), seq), window).toFixed(4));
    });
    return (
        <div
            ref={ref}
            data-story-spell-line={line}
            className="whitespace-nowrap text-white [text-shadow:0_1px_2px_rgba(0,0,0,.9),0_0_12px_rgba(0,0,0,.6)]"
            style={{
                fontSize: `calc(${cpx(size)} * var(--spell-fit, 1))`,
                fontStyle: italic ? "italic" : "normal",
                fontWeight: 500,
                lineHeight: 1,
                opacity: alpha,
                transform: `scale(${scale[0]}, ${scale[1]})`,
                transformOrigin: "0 100%",
                maskImage: "linear-gradient(90deg, #000 40%, transparent 60%)",
                maskSize: "250% 100%",
                maskPosition: "calc((1 - var(--spell-reveal, 1)) * 100%) 0",
                maskRepeat: "no-repeat",
            }}
        >
            {text}
        </div>
    );
}

/** The two Texts of one spell sticker with a plain reveal; the exported show clip replaces this body, not `Spells`. */
function SpellBody({ spell }: { spell: Spell }): React.ReactElement {
    const L = SPELL_LAYOUT[spell.style];
    const clip = SPELL_CLIP[spell.style];
    return (
        <>
            <div style={{ position: "absolute", left: cpx(SPELL_LAYOUT.main.x), bottom: cpx(SPELL_LAYOUT.main.y), translate: "0 50%", width: "max-content" }}>
                <SpellLine line="main" text={spell.main} size={L.mainSize} scale={L.mainScale} maxW={SPELL_LAYOUT.main.maxW} window={clip.main} italic alpha={1} seq={spell.seq} />
            </div>
            <div style={{ position: "absolute", left: `calc(50% + ${cpx(L.subX)})`, top: `calc(50% - ${cpx(L.subY)})`, height: cpx(SPELL_LAYOUT.subH), translate: "0 -50%", width: "max-content", display: "flex", alignItems: "flex-end" }}>
                <SpellLine line="sub" text={spell.sub} size={L.subSize} scale={L.subScale} maxW={SPELL_LAYOUT.subMaxW} window={clip.sub} italic={spell.style === "sami"} alpha={SPELL_LAYOUT.subAlpha} seq={spell.seq} />
            </div>
        </>
    );
}

const SPELL_PREFAB_ROOT = "/spine/avg/spellsticker";

/** The `_spellStickerStyles` prefab of a style (`sticker_<style>_fx_spell`, 2.8.01 scene). */
export function spellDocUrl(style: Spell["style"]): string {
    const name = `sticker_${style}_fx_spell`;
    const root = import.meta.env.DEV && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("spellroot") : null;
    const rel = `/${name}/${name}[ui].json`;
    return root ? root.replace(/\/$/, "") + rel : asset(SPELL_PREFAB_ROOT + rel);
}

export const spellDrawFallbacks = { count: 0 };

/** Clip time for the prefab: the stage clock's, held at the end once played, with no clock or under reduced motion; `null` while the show is still ahead. */
export function spellClipTime(t: number | null, length: number, still: boolean): number | null {
    if (t === Number.NEGATIVE_INFINITY) return null;
    if (t === null || still) return length;
    return Math.min(t, length);
}

function PlainSpell({ spell }: { spell: Spell }): React.ReactElement {
    const R = SPELL_LAYOUT.root;
    return (
        <div data-story-spell={spell.style} style={{ ...place(spell.x, spell.y, R.w, R.h, R.pivotX, R.pivotY), opacity: spell.alpha, transformOrigin: `${R.pivotX * 100}% ${(1 - R.pivotY) * 100}%`, transform: `rotate(${-spell.angle}deg) scale(${spell.scaleX}, ${spell.scaleY})`, zIndex: spell.obj }}>
            <SpellBody spell={spell} />
        </div>
    );
}

/** One sticker through the reader's preloaded prefab view: drawn from its first frame when the preload is done, nothing until it is (then joining the clip at the clock's time), plain text when the style cannot draw. */
function SpellSticker({ spell }: { spell: Spell }): React.ReactElement | null {
    const host = useRef<HTMLDivElement>(null);
    const writers = useContext(ClockWritersContext);
    const preload = useContext(SpellPreloadContext);
    const spellRef = useRef(spell);
    spellRef.current = spell;
    const view = useRef<SpellStickerView | null>(null);
    const [mode, setMode] = useState<"pending" | "prefab" | "plain">("pending");
    // biome-ignore lint/correctness/useExhaustiveDependencies: a sticker takes a view once per show; later edits go through update.
    useLayoutEffect(() => {
        if (!preload || typeof FontFace === "undefined" || !preload.drawable(spellRef.current)) {
            spellDrawFallbacks.count += 1;
            setMode("plain");
            return;
        }
        let live = true;
        let unwrite: (() => void) | null = null;
        const fail = () => {
            if (!live) return;
            spellDrawFallbacks.count += 1;
            countSpellFallback();
            setMode("plain");
        };
        const show = (v: SpellStickerView | null) => {
            const el = host.current;
            if (!v) return fail();
            if (!live || !el) return preload.give(v);
            const length = v.clipLength;
            const clock = () => {
                const sim = writers?.sim();
                if (writers && !sim) return null;
                return spellClipTime(spellTime(sim, spellRef.current.seq), length, prefersReducedMotion() || (sim?.instant ?? false));
            };
            if (!v.attach(el, spellRef.current, clock)) {
                preload.give(v);
                return fail();
            }
            view.current = v;
            unwrite = writers?.add(() => v.frame()) ?? null;
            setMode("prefab");
        };
        const got = preload.acquire(spellRef.current.style, [spellRef.current.scaleX, spellRef.current.scaleY]);
        if ("view" in got) show(got.view);
        else if ("failed" in got) fail();
        else void got.later.then(show, () => show(null));
        return () => {
            live = false;
            unwrite?.();
            if (view.current) preload.give(view.current);
            view.current = null;
        };
    }, []);
    useEffect(() => {
        if (view.current && !view.current.update(spell)) {
            preload?.give(view.current);
            view.current = null;
            spellDrawFallbacks.count += 1;
            countSpellFallback();
            setMode("plain");
        }
    }, [spell, preload]);
    if (mode === "plain") return <PlainSpell spell={spell} />;
    return <div ref={host} data-story-spell={spell.style} data-story-spell-prefab={mode} aria-hidden="true" className="pointer-events-none absolute" style={{ left: `calc(50% - ${cpx(CANVAS_W / 2)})`, top: `calc(50% - ${cpx(CANVAS_H / 2)})`, width: cpx(CANVAS_W), height: cpx(CANVAS_H), zIndex: spell.obj }} />;
}

/** `[spellsticker]` in `panel_stickers`: each shown sticker drawn from its prefab (root at `(x, y)`, turned and scaled about its pivot, at its CanvasGroup alpha), or as plain text. */
export function Spells({ spells }: { spells: Record<string, Spell> | undefined }): React.ReactElement | null {
    const shown = Object.values(spells ?? {}).filter((s) => !s.hidden);
    if (shown.length === 0) return null;
    return (
        <div data-story-spells className="pointer-events-none absolute inset-0">
            {shown.map((s) => (
                <SpellSticker key={s.seq} spell={s} />
            ))}
        </div>
    );
}

export const displayOrder = (d: Pick<Display, "layer" | "seq">): number => (d.layer + d.seq * 1e-6) * 1e-3;

/** `[avgdisplay(style=bg)]` pictures in one slot, lowest `layer` first, in the slot's scene segment; alpha eases on its own duration (OutQuad) when it has one. Without a size on the wire the picture takes the 1280x720 reference rect. */
export function Displays({ displays, slot, sec, ease }: { displays: Record<string, Display> | undefined; slot: DisplaySlot; sec: number; ease?: string }): React.ReactElement | null {
    const list = Object.values(displays ?? {}).filter((d) => d.slot === slot);
    if (list.length === 0) return null;
    return (
        <>
            {list.map((d) => (
                <DisplayPicture key={d.seq} display={d} sec={sec} ease={ease} />
            ))}
        </>
    );
}

function DisplayPicture({ display: d, sec, ease }: { display: Display; sec: number; ease?: string }): null {
    const curve = ease ?? "ease";
    const pose = { x: useEased(d.x, sec, curve), y: useEased(d.y, sec, curve), sx: useEased(d.scaleX, sec, curve), sy: useEased(d.scaleY, sec, curve) };
    const alpha = useEased(d.alpha, d.alphaSec ?? sec, d.alphaSec === undefined ? curve : EASE_OUT_QUAD);
    useSceneLayer(d.slot, displayOrder(d), (now) => {
        const w = d.w ?? CANVAS_W;
        const h = d.h ?? CANVAS_H;
        const cx = CANVAS_RECT.w / 2 + pose.x.at(now);
        const cy = CANVAS_RECT.h / 2 - pose.y.at(now);
        const live = [...Object.values(pose), alpha].some((e) => e.moving(now));
        return {
            nodes: [{ kind: "group", key: `display:${d.seq}`, matrix: about(cx, cy, scale(pose.sx.at(now), pose.sy.at(now))), tag: { display: d.name }, children: [{ kind: "plate", key: `display:${d.seq}:plate`, url: asset(d.url), box: { x: cx - w / 2, y: cy - h / 2, w, h }, alpha: alpha.at(now) }] }],
            live,
        };
    });
    return null;
}
