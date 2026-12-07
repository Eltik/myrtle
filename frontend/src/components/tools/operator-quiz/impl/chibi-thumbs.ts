import * as PIXI from "pixi.js";
import { loadSpineWithEncodedURLs, poseBounds } from "#/components/operators/detail/impl/components/chibi/helpers";
import { resolveChibiView } from "#/components/operators/detail/impl/components/chibi/skin-data";
import type { IChibiCharacter } from "#/lib/api/chibis";
import { renderFramePng } from "#/lib/frame-png";
import { alphaCropBox } from "./crop";

/**
 * Still chibi sprites for the quiz grid. The site has no pre-rendered chibi images, only spine
 * sets, and 420 live skeletons on one page is 420 renderers' worth of work. So each sprite is
 * drawn ONCE on one shared offscreen renderer, at the first frame of its idle clip, and kept:
 * as an object URL for the session and in Cache Storage across visits, keyed by the spine path.
 * Every sprite is cropped to its body before it is stored, so all of them fill a cell alike.
 * Bump CACHE_NAME to drop every stored sprite.
 */

export type ArtServer = "en" | "cn";

const CACHE_NAME = "myrtle-quiz-chibi-v2";
/** Longest side of a stored sprite: a 56 px cell at 2x DPR. */
const SPRITE_PX = 112;
/** Longest side of the frame before cropping, so a body that is a small part of its pose bounds still has pixels to spare. */
const RAW_PX = 320;
/** Skeletons in flight at once; each holds its atlas pages until it is drawn. */
const CONCURRENCY = 3;
const IDLE_NAMES = ["Idle", "idle", "Relax", "Default", "default", "Stand"];

let renderer: PIXI.Renderer | null = null;

function sharedRenderer(): PIXI.Renderer {
    if (!renderer) renderer = new PIXI.Renderer({ width: 1, height: 1, backgroundAlpha: 0, antialias: true });
    return renderer;
}

function pickIdle(names: readonly string[]): string | null {
    for (const want of IDLE_NAMES) if (names.includes(want)) return want;
    return names.find((n) => /idle|relax|default|stand/i.test(n)) ?? names[0] ?? null;
}

function cacheKey(server: ArtServer, skel: string): string {
    return `${location.origin}/__quiz-chibi/${server}${skel.startsWith("/") ? "" : "/"}${skel}`;
}

async function readCached(key: string): Promise<Blob | null> {
    if (typeof caches === "undefined") return null;
    try {
        const hit = await (await caches.open(CACHE_NAME)).match(key);
        return hit ? await hit.blob() : null;
    } catch {
        return null;
    }
}

async function writeCached(key: string, blob: Blob): Promise<void> {
    if (typeof caches === "undefined") return;
    try {
        await (await caches.open(CACHE_NAME)).put(key, new Response(blob, { headers: { "content-type": "image/png" } }));
    } catch {
        // Storage full or blocked (private window): the sprite still shows this session.
    }
}

/** Crop a raw frame to its body (see alphaCropBox) and scale it so its longest side is SPRITE_PX. */
async function fitSprite(raw: Blob): Promise<Blob> {
    const bitmap = await createImageBitmap(raw);
    try {
        const src = document.createElement("canvas");
        src.width = bitmap.width;
        src.height = bitmap.height;
        const sctx = src.getContext("2d", { willReadFrequently: true });
        if (!sctx) return raw;
        sctx.drawImage(bitmap, 0, 0);
        const { data } = sctx.getImageData(0, 0, src.width, src.height);
        const alpha = new Uint8Array(src.width * src.height);
        for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
        const box = alphaCropBox(alpha, src.width, src.height);
        if (!box) throw new Error("empty frame");
        const scale = Math.min(1, SPRITE_PX / Math.max(box.width, box.height));
        const out = document.createElement("canvas");
        out.width = Math.max(1, Math.round(box.width * scale));
        out.height = Math.max(1, Math.round(box.height * scale));
        const octx = out.getContext("2d");
        if (!octx) return raw;
        octx.imageSmoothingQuality = "high";
        octx.drawImage(src, box.x, box.y, box.width, box.height, 0, 0, out.width, out.height);
        return await new Promise<Blob>((resolve, reject) => out.toBlob((b) => (b ? resolve(b) : reject(new Error("encode failed"))), "image/png"));
    } finally {
        bitmap.close();
    }
}

async function drawSprite(skel: string, atlas: string, server: ArtServer): Promise<Blob> {
    const spine = await loadSpineWithEncodedURLs(skel, atlas, server === "cn" ? "cn" : undefined);
    let raw: Blob;
    try {
        spine.autoUpdate = false;
        const clip = pickIdle(spine.spineData.animations.map((a) => a.name));
        if (clip) spine.state.setAnimation(0, clip, false);
        spine.update(0);
        const bounds = poseBounds(spine);
        if (!(bounds.width > 0 && bounds.height > 0)) throw new Error("empty pose");
        raw = await renderFramePng(sharedRenderer(), spine, bounds, RAW_PX / Math.max(bounds.width, bounds.height));
    } finally {
        spine.destroy({ children: true, texture: true, baseTexture: true });
    }
    return fitSprite(raw);
}

let running = 0;
const waiting: (() => void)[] = [];

function withSlot<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const start = () => {
            running++;
            task()
                .then(resolve, reject)
                .finally(() => {
                    running--;
                    waiting.shift()?.();
                });
        };
        if (running < CONCURRENCY) start();
        else waiting.push(start);
    });
}

const sprites = new Map<string, Promise<string | null>>();

/**
 * An object URL of the operator's default-skin chibi, or null when it has none or none could be
 * drawn. The reader's own asset tree goes first and the other second: a CN-only operator's spine
 * lives only in the CN tree.
 */
export function chibiSprite(chibi: IChibiCharacter, server: ArtServer): Promise<string | null> {
    const id = chibi.operatorCode;
    const known = sprites.get(id);
    if (known) return known;
    const files = resolveChibiView(chibi, "default", "front")?.files;
    const skel = files?.skel;
    const atlas = files?.atlas;
    if (!skel || !atlas) {
        const nothing = Promise.resolve(null);
        sprites.set(id, nothing);
        return nothing;
    }
    const trees: ArtServer[] = server === "cn" ? ["cn", "en"] : ["en", "cn"];
    const pending = (async () => {
        for (const tree of trees) {
            const key = cacheKey(tree, skel);
            const cached = await readCached(key);
            if (cached) return URL.createObjectURL(cached);
            try {
                const blob = await withSlot(() => drawSprite(skel, atlas, tree));
                void writeCached(key, blob);
                return URL.createObjectURL(blob);
            } catch {
                // Not in this tree, or it failed to draw: try the other one.
            }
        }
        return null;
    })();
    sprites.set(id, pending);
    return pending;
}
