/** The spell sticker fonts of the script's server as page FontFaces with their serialized metrics, loaded once per page and only once a spell is on screen. */
import { asset } from "#/components/operators/detail/impl/assets";
import type { FontMetrics } from "#/lib/story/legacyText";

export interface SpellFont {
    family: string;
    metrics: FontMetrics;
}

export const SPELL_FONT_TIMEOUT_MS = 15000;

const cache = new Map<string, Promise<SpellFont | null>>();

export function fontSlug(name: string): string {
    return Array.from(name, (c) => (/[a-z0-9]/i.test(c) ? c.toLowerCase() : c === "-" ? "-" : `_${c.codePointAt(0)?.toString(16)}`)).join("");
}

/** The metrics sidecar and the face of a font file path (`/spine/avg/fonts/<server>/<slug>.<ext>`); a dev `?fontroot=` serves `<root>/<slug>.*` instead. */
function fontUrls(name: string, path: string): { metrics: string; dir: string } {
    const dev = import.meta.env.DEV && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("fontroot") : null;
    if (dev) return { metrics: `${dev.replace(/\/$/, "")}/${fontSlug(name)}.json`, dir: dev.replace(/\/$/, "") };
    const stem = path.replace(/\.[^./]+$/, "");
    return { metrics: asset(`${stem}.json`), dir: asset(path.slice(0, path.lastIndexOf("/"))) };
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
    return new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), ms);
        p.then(
            (v) => {
                clearTimeout(timer);
                resolve(v);
            },
            () => {
                clearTimeout(timer);
                resolve(null);
            },
        );
    });
}

async function loadOne(name: string, path: string, family: string): Promise<SpellFont | null> {
    if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) return null;
    const urls = fontUrls(name, path);
    const res = await fetch(urls.metrics);
    if (!res.ok) return null;
    const metrics = (await res.json()) as FontMetrics & { file: string };
    const face = new FontFace(family, `url("${urls.dir}/${metrics.file}")`);
    await face.load();
    document.fonts.add(face);
    return { family: face.family, metrics };
}

/** Each named font from the script's font files (`StoryAssets.fonts`), or `null` for the whole set when one is not served, fails or outlasts `timeoutMs`; a failure is not retried on this page. Faces are cached by file, so two servers' fonts of one name never share a face. */
export async function loadSpellFonts(names: readonly string[], files: Readonly<Record<string, string | undefined>> | null | undefined, timeoutMs = SPELL_FONT_TIMEOUT_MS): Promise<Map<string, SpellFont> | null> {
    if (!names.every((n) => files?.[n])) return null;
    const got = await Promise.all(
        names.map((n) => {
            const path = files?.[n] as string;
            let p = cache.get(path);
            if (!p) {
                p = withTimeout(loadOne(n, path, `spell-${fontSlug(path)}`), timeoutMs);
                cache.set(path, p);
            }
            return p;
        }),
    );
    if (got.some((f) => f === null)) return null;
    return new Map(names.map((n, i) => [n, got[i] as SpellFont]));
}

export function resetSpellFontCache(): void {
    cache.clear();
}
