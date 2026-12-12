/** The spell sticker prefabs a script lists, fetched with their fonts and textures at reader mount and kept as one prepared view per style and root scale the script shows, so a shown sticker draws its prefab from its first frame as the client's synchronous load does. */
import { createContext } from "react";
import type { Spell, SpellStyle } from "#/lib/story/displays";
import { type SpellDoc, spellDrawable } from "#/lib/story/spellSticker";
import type { StoryAssets } from "#/types/generated/StoryAssets";
import { loadSpellFonts, SPELL_FONT_TIMEOUT_MS, type SpellFont } from "./spellFonts";
import type { SpellStickerView } from "./spellStickerView";

type ViewModule = typeof import("./spellStickerView");

interface Kit {
    mod: ViewModule;
    doc: SpellDoc;
    base: string;
    fonts: Map<string, SpellFont>;
}

type SpellAcquire = { view: SpellStickerView } | { later: Promise<SpellStickerView | null> } | { failed: true };

const PREFIX = "spellsticker:";

type Scale = readonly [number, number];

const sameScale = (a: Scale, b: Scale) => a[0] === b[0] && a[1] === b[1];

/** `p`, or null once `ms` pass; a value that lands after that goes to `late`. */
function withTimeout<T>(p: Promise<T>, ms: number, late?: (v: T) => void): Promise<T | null> {
    return new Promise((resolve) => {
        let out = false;
        const timer = setTimeout(() => {
            out = true;
            resolve(null);
        }, ms);
        p.then(
            (v) => {
                clearTimeout(timer);
                if (out) late?.(v);
                else resolve(v);
            },
            () => {
                clearTimeout(timer);
                resolve(null);
            },
        );
    });
}

export class SpellPreload {
    private readonly kits = new Map<SpellStyle, Promise<Kit | null>>();
    private readonly failed = new Set<SpellStyle>();
    private readonly idle = new Map<SpellStyle, SpellStickerView[]>();
    private readonly styleOf = new WeakMap<SpellStickerView, SpellStyle>();
    private holds = 0;
    private dropTimer: ReturnType<typeof setTimeout> | undefined;
    private disposed = false;

    /** `scales`: the root scales each style is shown at (`spellScales`); a style it leaves out is not warmed. Null warms every listed style at 1. */
    constructor(
        private readonly assets: Pick<StoryAssets, "uiPrefabs" | "fonts">,
        private readonly docUrl: (style: SpellStyle) => string,
        private readonly scales: ReadonlyMap<SpellStyle, readonly Scale[]> | null = null,
        private readonly timeoutMs = SPELL_FONT_TIMEOUT_MS,
    ) {}

    styles(): SpellStyle[] {
        return Object.keys(this.assets.uiPrefabs ?? {}).flatMap((k) => (k.startsWith(PREFIX) ? [k.slice(PREFIX.length) as SpellStyle] : []));
    }

    private warmScales(style: SpellStyle): readonly Scale[] {
        return this.scales ? (this.scales.get(style) ?? []) : [[1, 1]];
    }

    drawable(spell: Spell): boolean {
        return spellDrawable(this.assets, spell);
    }

    /** Held by a mounted reader; the last release frees the views a tick later, so a StrictMode remount keeps them. */
    retain(): void {
        this.holds += 1;
        clearTimeout(this.dropTimer);
        if (this.disposed) return;
        for (const style of this.styles()) if (this.warmScales(style).length > 0) this.start(style);
    }

    release(): void {
        this.holds = Math.max(0, this.holds - 1);
        if (this.holds > 0) return;
        clearTimeout(this.dropTimer);
        this.dropTimer = setTimeout(() => {
            if (this.holds === 0) this.dispose();
        }, 0);
    }

    /** The doc, fonts and one prepared view of `style` per scale it is shown at, all inside one timeout. */
    private start(style: SpellStyle): void {
        if (this.kits.has(style)) return;
        const ready = withTimeout(
            (async () => {
                const kit = await this.loadKit(style);
                if (!kit) return null;
                const views = await Promise.all(this.warmScales(style).map((scale) => this.warm(style, kit, scale)));
                for (const v of views) if (v) this.give(v);
                return views.every((v) => v) ? kit : null;
            })(),
            this.timeoutMs,
        );
        this.kits.set(style, ready);
        void ready.then((k) => {
            if (!k) this.failed.add(style);
        });
    }

    private async loadKit(style: SpellStyle): Promise<Kit | null> {
        const url = this.docUrl(style);
        const [mod, doc] = await Promise.all([import("./spellStickerView") as Promise<ViewModule>, fetch(url).then((r) => (r.ok ? (r.json() as Promise<SpellDoc>) : null))]);
        if (!doc) return null;
        if (mod.heldSticker(doc)) return null;
        const names = [...new Set(doc.nodes.flatMap((n) => (n.text?.font ? [n.text.font] : [])))];
        const fonts = await loadSpellFonts(names, this.assets.fonts, this.timeoutMs);
        return fonts ? { mod, doc, base: url.slice(0, url.lastIndexOf("/")), fonts } : null;
    }

    private async warm(style: SpellStyle, kit: Kit, scale: Scale): Promise<SpellStickerView | null> {
        if (this.disposed) return null;
        const v = new kit.mod.SpellStickerView(kit.doc, kit.base, kit.fonts);
        if (!(await v.prepare(scale)) || this.disposed) {
            v.destroy();
            return null;
        }
        this.styleOf.set(v, style);
        return v;
    }

    private take(style: SpellStyle, scale: Scale): SpellStickerView | null {
        const pool = this.idle.get(style) ?? [];
        const at = pool.findIndex((v) => sameScale(v.rootScale, scale));
        return at >= 0 ? pool.splice(at, 1)[0] : null;
    }

    /** A prepared view for a sticker of `style` at root scale `scale`: at once when one is idle, later while the preload or a second view warms, `failed` when the style cannot draw. */
    acquire(style: SpellStyle, scale: Scale): SpellAcquire {
        if (this.disposed) return { failed: true };
        this.start(style);
        const now = this.take(style, scale);
        if (now) return { view: now };
        if (this.failed.has(style)) return { failed: true };
        const kit = this.kits.get(style) as Promise<Kit | null>;
        const later = kit.then(async (k) => {
            if (!k || this.disposed) return null;
            return (
                this.take(style, scale) ??
                withTimeout(this.warm(style, k, scale), this.timeoutMs, (v) => {
                    if (v) this.give(v);
                })
            );
        });
        return { later };
    }

    /** A view back from its sticker: kept for the next one of its style, or freed when one like it is already idle or the reader has gone. */
    give(v: SpellStickerView): void {
        v.detach();
        const style = this.styleOf.get(v);
        const pool = style ? (this.idle.get(style) ?? []) : [];
        if (this.disposed || !style || pool.some((o) => sameScale(o.rootScale, v.rootScale))) {
            v.destroy();
            return;
        }
        pool.push(v);
        this.idle.set(style, pool);
    }

    dispose(): void {
        this.disposed = true;
        for (const pool of this.idle.values()) for (const v of pool) v.destroy();
        this.idle.clear();
    }
}

export const SpellPreloadContext = createContext<SpellPreload | null>(null);
