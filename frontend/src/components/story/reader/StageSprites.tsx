/**
 * THE CHARACTERS ON STAGE: the body plate, the face swap inside it, the slot's
 * own transform, drawn into the scene's character segment.
 *
 * The three readers at the top (`facePlacement`, `bodyTextureSize`,
 * `bodyPlate`) are pure and defensive: the wire fields they read are newer than
 * the running backend can be, so an absent one falls back to the slot template
 * rather than throwing inside a render. `Body` stays a DOM drawing for the
 * character gallery.
 */

import type React from "react";
import { useId, useState } from "react";
import { asset } from "#/components/operators/detail/impl/assets";
import { BODY_PLATE, type BodyPlate, CANVAS_H, CANVAS_W, SLOT_X } from "#/lib/story/canvas";
import type { BlackRamp, FocusParam, Slot, SlotState } from "#/lib/story/scene";
import { drawnOf, foreOf, type SimSlot, type SlotSims } from "#/lib/story/slotSim";
import { useSceneLayer } from "./SceneView";
import { about, compose, rotate, type SceneGroup, type SceneNode, scale, translate } from "./sceneGraph";
import { fade, focusFilters, useHeldSec } from "./stageFx";

interface FacePlacement {
    x: number;
    y: number;
    w: number;
    h: number;
}

/**
 * A face patch. `facePos` is the patch's TOP-LEFT corner in BODY TEXTURE
 * pixels and `w`/`h` the on-body size the 128 px face texture is scaled into
 * (Haak: 512,120,51,71). Body texture pixels are NOT canvas pixels: the plate
 * is 1024 canvas px whatever the texture measures, so the fraction of the
 * plate is `facePos / bodySize` and Haak's 1024 body was right only by
 * coincidence. Read defensively: the running backend predates the binding and
 * sends no `facePos` at all, and the legacy hubs write the sentinels (-1,-1)
 * and (0,0).
 */
export function facePlacement(sprite: { faceUrl?: string; facePos?: unknown }): FacePlacement | null {
    if (!sprite.faceUrl) return null;
    const raw = sprite.facePos as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | undefined | null;
    if (!raw || typeof raw !== "object") return null;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN);
    const x = n(raw.x);
    const y = n(raw.y);
    const w = n(raw.w);
    const h = n(raw.h);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || !(w > 0) || !(h > 0)) return null;
    return { x, y, w, h };
}

/** The body TEXTURE's size in pixels, as the wire carries it. */
interface BodyTextureSize {
    w: number;
    h: number;
}

/** The body's and face's alpha-split texture URLs the wire carries (`alphaUrl`, `faceAlphaUrl`), each only as a non-empty string. */
export function alphaTextures(sprite: { alphaUrl?: unknown; faceAlphaUrl?: unknown }): { alphaUrl?: string; faceAlphaUrl?: string } {
    const url = (v: unknown): string | undefined => (typeof v === "string" && v.length > 0 ? asset(v) : undefined);
    const alphaUrl = url(sprite.alphaUrl);
    const faceAlphaUrl = url(sprite.faceAlphaUrl);
    return { ...(alphaUrl ? { alphaUrl } : {}), ...(faceAlphaUrl ? { faceAlphaUrl } : {}) };
}

export function bodyTextureSize(sprite: { bodySize?: unknown }): BodyTextureSize | null {
    const raw = sprite.bodySize as { w?: unknown; h?: unknown } | undefined | null;
    if (!raw || typeof raw !== "object") return null;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN);
    const w = n(raw.w);
    const h = n(raw.h);
    if (!(w > 0) || !(h > 0)) return null;
    return { w, h };
}

/**
 * The body PLATE: the rect the sprite is drawn into, canvas px, centred
 * `x`,`y` above the slot origin at the canvas bottom with y up.
 *
 * MEASURED (`docs/story-reader-captures.md`, 2 and 3): three characters in two
 * frames come out 1091.7, 958.9 and 1094.5 canvas px, which no shared template
 * can produce, and Amiya's 1091.7 matches her own bundle's root RectTransform
 * of 1090 to 0.16%. The character's OWN prefab rect wins. It rides the wire as
 * `CharacterSprite.plate` and is read DEFENSIVELY, because the running backend
 * predates the binding: without it the fallback is the slot template, 1024 at
 * (0,203).
 */
export function bodyPlate(sprite: { plate?: unknown }): BodyPlate {
    const raw = sprite.plate as { x?: unknown; y?: unknown; w?: unknown; h?: unknown } | undefined | null;
    if (!raw || typeof raw !== "object") return BODY_PLATE;
    const n = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : Number.NaN);
    const x = n(raw.x);
    const y = n(raw.y);
    const w = n(raw.w);
    const h = n(raw.h);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(w > 0) || !(h > 0)) return BODY_PLATE;
    return { x, y, w, h };
}

export const RAMP_ROWS = 1024;

export function blackRampRows(ramp: BlackRamp, rows: number = RAMP_ROWS): Uint8Array {
    const out = new Uint8Array(rows);
    for (let j = 0; j < rows; j++) {
        const t = (j + 0.5) / rows;
        out[j] = Math.round(Math.min(1, Math.max(0, (t - ramp.start) / (ramp.end - ramp.start))) * 255);
    }
    return out;
}

const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();

function crc32(bytes: Uint8Array): number {
    let c = 0xffffffff;
    for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
}

export function greyColumnPng(rows: Uint8Array): Uint8Array {
    const raw = new Uint8Array(rows.length * 2);
    rows.forEach((v, j) => {
        raw[j * 2 + 1] = v;
    });
    let adlerA = 1;
    let adlerB = 0;
    for (const b of raw) {
        adlerA = (adlerA + b) % 65521;
        adlerB = (adlerB + adlerA) % 65521;
    }
    const blocks: number[] = [0x78, 0x01];
    for (let i = 0; i < raw.length || i === 0; i += 65535) {
        const part = raw.subarray(i, i + 65535);
        const last = i + 65535 >= raw.length ? 1 : 0;
        blocks.push(last, part.length & 0xff, part.length >>> 8, ~part.length & 0xff, (~part.length >>> 8) & 0xff, ...part);
    }
    blocks.push(adlerB >>> 8, adlerB & 0xff, adlerA >>> 8, adlerA & 0xff);
    const chunk = (type: string, data: Uint8Array | number[]): number[] => {
        const body = new Uint8Array([...type].map((ch) => ch.charCodeAt(0)).concat([...data]));
        const len = body.length - 4;
        const crc = crc32(body);
        return [len >>> 24, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff, ...body, crc >>> 24, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff];
    };
    const h = rows.length;
    const ihdr = [0, 0, 0, 1, h >>> 24, (h >>> 16) & 0xff, (h >>> 8) & 0xff, h & 0xff, 8, 0, 0, 0, 0];
    return new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...chunk("IHDR", ihdr), ...chunk("IDAT", blocks), ...chunk("IEND", [])]);
}

export function blackRampImage(ramp: BlackRamp): string {
    let bin = "";
    for (const b of greyColumnPng(blackRampRows(ramp))) bin += String.fromCharCode(b);
    return `data:image/png;base64,${btoa(bin)}`;
}

function BlackRampFilter({ id, ramp }: { id: string; ramp: BlackRamp }): React.ReactElement {
    return (
        <svg aria-hidden="true" width="0" height="0" className="absolute">
            <filter id={id} x="0" y="0" width="1" height="1" filterUnits="objectBoundingBox" colorInterpolationFilters="sRGB">
                <feImage href={blackRampImage(ramp)} preserveAspectRatio="none" result="ramp" />
                <feComposite in="SourceGraphic" in2="ramp" operator="arithmetic" k1="1" k2="0" k3="0" k4="0" />
            </filter>
        </svg>
    );
}

export function faceHole(face: FacePlacement, size: BodyTextureSize): string {
    const l = (face.x / size.w) * 100;
    const t = (face.y / size.h) * 100;
    const r = ((face.x + face.w) / size.w) * 100;
    const b = ((face.y + face.h) / size.h) * 100;
    return `polygon(evenodd, 0% 0%, 100% 0%, 100% 100%, 0% 100%, 0% 0%, ${l}% ${t}%, ${r}% ${t}%, ${r}% ${b}%, ${l}% ${b}%, ${l}% ${t}%)`;
}

/** The image attributes `Body` adds under `lazy`. */
const LAZY_IMAGE = { loading: "lazy", decoding: "async" } as const;

/**
 * The body texture with its face patch composited at `facePos`. Exported for
 * the character gallery, which draws every expression of a folder the way a
 * slot does. `lazy` defers both images until they near the viewport, for a grid
 * of hundreds; the stage never sets it, so its images load eagerly.
 */
export function Body({ state, sec, mode, lazy = false }: { state: Pick<SlotState, "sprite" | "name" | "black">; sec: number; mode: "in" | "hold" | "out"; lazy?: boolean }): React.ReactElement {
    const rampId = `story-black-${useId().replace(/:/g, "")}`;
    const face = facePlacement(state.sprite);
    const declared = bodyTextureSize(state.sprite);
    // A backend that predates `bodySize` sends none, so the texture is
    // measured off the <img> itself once it has decoded. The fallback is
    // NEVER 1024: that constant is the canvas PLATE, and reading it as the
    // texture put Amiya's patch 130 px right of and 50 px below her face on a
    // 1280 px body. Without a size there is no placement, so the patch waits
    // for the body rather than landing in the wrong place for a frame.
    const [measured, setMeasured] = useState<BodyTextureSize | null>(null);
    const size = declared ?? measured;
    const fadeSec = useHeldSec(sec, mode);
    // Both a ref and `onLoad`: a body already in the memory cache can finish
    // before React attaches the handler, and then only `complete` says so.
    const measure = (img: HTMLImageElement | null): void => {
        if (!img || declared || !(img.naturalWidth > 0) || !(img.naturalHeight > 0)) return;
        const next = { w: img.naturalWidth, h: img.naturalHeight };
        setMeasured((prev) => (prev && prev.w === next.w && prev.h === next.h ? prev : next));
    };
    const black = state.black;
    const hole = face && size && state.sprite.faceUrl ? faceHole(face, size) : undefined;
    return (
        <div className="absolute inset-0" style={{ ...(mode === "hold" ? {} : fade(mode, fadeSec)), ...(black ? { filter: `url(#${rampId})` } : {}) }} data-story-black={black ? `${black.start},${black.end}` : undefined}>
            {black ? <BlackRampFilter id={rampId} ramp={black} /> : null}
            <img ref={measure} onLoad={(e) => measure(e.currentTarget)} src={asset(state.sprite.bodyUrl)} alt={state.name} draggable={false} data-story-sprite={state.name} {...(lazy ? LAZY_IMAGE : undefined)} className="absolute inset-0 size-full select-none" style={hole ? { clipPath: hole } : undefined} />
            {face && size && state.sprite.faceUrl ? (
                <img
                    src={asset(state.sprite.faceUrl)}
                    alt=""
                    draggable={false}
                    data-story-face={state.name}
                    {...(lazy ? LAZY_IMAGE : undefined)}
                    className="absolute select-none"
                    style={{ left: `${(face.x / size.w) * 100}%`, top: `${(face.y / size.h) * 100}%`, width: `${(face.w / size.w) * 100}%`, height: `${(face.h / size.h) * 100}%` }}
                />
            ) : null}
        </div>
    );
}

const DIM = 0.5; // `SetColorWithoutAlpha` writes RGB 0.5 and leaves alpha: a Color32 128 on the vertex colour.

/** The slot's plate box in canvas px (y down): `plate.x` beside the slot's x, its bottom `plate.y - plate.h/2` above the canvas bottom. */
export function slotBox(slot: Slot, plate: BodyPlate, x: number, y: number): { x: number; y: number; w: number; h: number } {
    const centre = CANVAS_W / 2 + SLOT_X[slot] + x + plate.x;
    const bottom = y + plate.y - plate.h / 2;
    return { x: centre - plate.w / 2, y: CANVAS_H - bottom - plate.h, w: plate.w, h: plate.h };
}

export function bodyNode(key: string, sprite: SlotState["sprite"], name: string, w: number, h: number, alpha: number, tint: number, black: BlackRamp | undefined): SceneNode {
    const body: SceneNode = {
        kind: "body",
        key: `${key}:body`,
        box: { x: 0, y: 0, w, h },
        bodyUrl: asset(sprite.bodyUrl),
        ...(sprite.faceUrl ? { faceUrl: asset(sprite.faceUrl) } : {}),
        face: facePlacement(sprite),
        size: bodyTextureSize(sprite),
        ...alphaTextures(sprite),
        alpha,
        tint,
        tag: { sprite: name },
        faceTag: { face: name },
    };
    return black ? { kind: "group", key: `${key}:black`, filters: { ramp: { ...black, box: { x: 0, y: 0, w, h } } }, tag: { black: `${black.start},${black.end}` }, children: [body] } : body;
}

/** A slot from the frame alone (no stage clock): it stands at the frame's values. */
export function slotNode(slot: Slot, state: SlotState, focus?: number, param?: FocusParam): SceneGroup {
    const plate = bodyPlate(state.sprite as { plate?: unknown });
    const box = slotBox(slot, plate, state.x, state.y);
    return {
        kind: "group",
        key: `slot:${slot}`,
        matrix: compose(translate(box.x, box.y), about(state.pivotX * box.w, (1 - state.pivotY) * box.h, scale(state.scale))),
        filters: focusFilters(focus, param),
        tag: { slot, lit: state.lit ? "true" : "false" },
        children: [bodyNode(`slot:${slot}:${state.swap}`, state.sprite, state.name, box.w, box.h, state.alpha, state.lit ? 1 : DIM, state.black)],
    };
}

/** A slot on the renderer clock: `_offset` places and turns it about the slot origin, `_shakeContainer` shakes it, each Image carries its own alpha, colour, zoom and focus host (each holder binds its own post-display item, 0x4aad970, whose ghost is that Image's child, 0x4a9dcb4). */
export function clockedSlotNode(slot: Slot, sim: SimSlot, focus?: number, param?: FocusParam): SceneGroup | null {
    const images = drawnOf(sim);
    const lead = images.at(-1);
    if (!lead?.sprite) return null;
    const plate = bodyPlate(lead.sprite as { plate?: unknown });
    const box = slotBox(slot, plate, sim.x, sim.y);
    const fore = foreOf(sim);
    const filters = focusFilters(focus, param);
    return {
        kind: "group",
        key: `slot:${slot}`,
        matrix: compose(translate(box.x, box.y), about(box.w / 2 - plate.x, box.h / 2 + plate.y, compose(rotate(-sim.rot), scale(sim.ax, sim.ay)))),
        tag: { slot, lit: fore.enabled && fore.rgb >= 1 ? "true" : "false" },
        children: [
            {
                kind: "group",
                key: `slot:${slot}:shake`,
                matrix: translate(sim.sx, -sim.sy),
                children: images.flatMap((img): SceneNode[] =>
                    img.sprite && img.name ? [{ kind: "group", key: `slot:${slot}:${img.id}`, matrix: about(img.px * box.w, (1 - img.py) * box.h, scale(img.scale)), ...(filters ? { filters } : {}), children: [bodyNode(`slot:${slot}:${img.id}`, img.sprite, img.name, box.w, box.h, img.alpha, img.rgb, img.black)] }] : [],
                ),
            },
        ],
    };
}

/** The cast in the scene's character segment, the lit slot last (`SetAsLastSibling`). */
export function Sprites({ slots, clocked, focus, param }: { slots: Partial<Record<Slot, SlotState>>; clocked?: SlotSims; focus?: number; param?: FocusParam }): null {
    useSceneLayer("char", 0, () => {
        const lit = (slot: Slot) => Number(slots[slot]?.lit ?? false);
        if (clocked) {
            const rows = (Object.entries(clocked.slots) as Array<[Slot, SimSlot | undefined]>).sort((a, b) => lit(a[0]) - lit(b[0]));
            return { nodes: rows.flatMap(([slot, s]) => (s ? [clockedSlotNode(slot, s, focus, param)].filter((n): n is SceneGroup => n !== null) : [])) };
        }
        const rows = (Object.entries(slots) as Array<[Slot, SlotState | undefined]>).filter((r): r is [Slot, SlotState] => r[1] !== undefined).sort((a, b) => lit(a[0]) - lit(b[0]));
        return { nodes: rows.map(([slot, s]) => slotNode(slot, s, focus, param)) };
    });
    return null;
}

/** What the cast canvas says to a screen reader: the names on stage. */
export function castLabel(slots: Partial<Record<Slot, SlotState>>): string | undefined {
    const names = (Object.values(slots) as Array<SlotState | undefined>).filter((s): s is SlotState => s !== undefined).map((s) => s.name);
    return names.length > 0 ? names.join(", ") : undefined;
}
