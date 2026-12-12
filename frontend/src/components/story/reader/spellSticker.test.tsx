/** A spell sticker in the reader: its prefab, fonts and a prepared view load at reader mount, so the sticker is its prefab from its first frame; a late preload draws nothing until ready and joins the clip mid-way; a failed one is plain text, counted. */
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import type { Spell } from "#/lib/story/displays";
import { spellFallbackSink } from "#/lib/story/spellSticker";
import type { StoryScript } from "#/types/generated/StoryScript";
import { Spells, spellClipTime, spellDocUrl, spellDrawFallbacks } from "./StageOverlays";
import { StoryReader } from "./StoryReader";
import { resetSpellFontCache } from "./spellFonts";
import { SpellPreload, SpellPreloadContext } from "./spellPreload";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a href="/stories">{children}</a>,
    useNavigate: () => () => undefined,
}));

vi.mock("#/lib/story/audio", () => ({
    createStoryAudio: () =>
        new Proxy(
            { armed: false, lastFallback: false },
            {
                get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : () => undefined),
            },
        ),
}));

const views = { prepared: 0, destroyed: 0, attached: [] as { spell: Spell; t: number | null; plain: boolean }[], drawn: [] as (number | null)[], attachOk: true, updateOk: true, prepareMs: 0, scales: [] as (readonly [number, number])[], held: [] as string[] };
vi.mock("./spellStickerView", () => ({
    heldSticker: (doc: { held?: string }) => {
        if (doc.held === undefined) return false;
        views.held.push(doc.held);
        return true;
    },
    SpellStickerView: class {
        rootScale: readonly [number, number] = [1, 1];
        clipLength = 1.5167;
        prepare(scale: readonly [number, number]) {
            views.prepared += 1;
            views.scales.push(scale);
            this.rootScale = scale;
            return new Promise<boolean>((r) => setTimeout(() => r(true), views.prepareMs));
        }
        clock: (() => number | null) | null = null;
        attach(_host: HTMLElement, spell: Spell, clock: () => number | null) {
            views.attached.push({ spell, t: clock(), plain: document.querySelector("[data-story-spell-line]") !== null });
            this.clock = clock;
            views.drawn.push(clock());
            return views.attachOk;
        }
        frame() {
            if (this.clock) views.drawn.push(this.clock());
        }
        update() {
            return views.updateOk;
        }
        detach() {}
        destroy() {
            views.destroyed += 1;
        }
    },
}));

const DOC = { nodes: [{ name: "text_spell_main", text: { font: "NotoSansHans-Medium" } }], clips: [{ length: 1.5167 }] };
const METRICS = { name: "NotoSansHans-Medium", file: "notosanshans-medium.otf", size: 16, lineSpacing: 24, ascent: 14.08, descent: -1.92, fontNames: [], fallbackFonts: 2, roundAdvance: true, cmap: [[32, 0xffff]] };
const FONTS = { "NotoSansHans-Medium": "/spine/avg/fonts/en/notosanshans-medium.ttf" };

let docDelayMs = 0;
let docStatus = 200;
let docHeld: string | undefined;
let faceFails = false;
class StandInFace {
    constructor(readonly family: string) {}
    load() {
        return faceFails ? Promise.reject(new Error("no font")) : Promise.resolve(this);
    }
}

function spellScript(assets: Partial<StoryScript["assets"]> = { uiPrefabs: { "spellsticker:fire": "/spine/avg/spellsticker/sticker_fire_fx_spell" }, fonts: FONTS }, sticker: Record<string, string> = {}): StoryScript {
    return {
        id: "spell",
        name: "spell",
        groupId: "g",
        wordCount: 0,
        commands: [
            { kind: "spellsticker", args: { id: "spell1", style: "fire", block: "true", ...sticker }, text: "<p=1>Sound, return.</><p=2>Return</>", line: 1 },
            { kind: "text", args: {}, text: "after", line: 2 },
        ],
        assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, ...assets },
    };
}

function reader(script = spellScript(), strict = false) {
    const tree = (
        <I18nProvider locale="en" available={[]} messages={{}}>
            <StoryReader script={script} entry={null} groupName="g" category="main" previous={null} next={null} />
        </I18nProvider>
    );
    return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

async function wait(ms: number) {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
}

function showSticker() {
    act(() => {
        fireEvent.keyDown(window, { key: " " });
    });
}

const plainLine = () => document.querySelector("[data-story-spell-line]");
const prefabHost = (mode: string) => document.querySelector(`[data-story-spell-prefab="${mode}"]`);

beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    resetSpellFontCache();
    Object.assign(views, { prepared: 0, destroyed: 0, attached: [], drawn: [], attachOk: true, updateOk: true, prepareMs: 0, scales: [], held: [] });
    docDelayMs = 0;
    docStatus = 200;
    docHeld = undefined;
    faceFails = false;
    spellDrawFallbacks.count = 0;
    vi.stubGlobal("FontFace", StandInFace);
    Object.defineProperty(document, "fonts", { configurable: true, value: { add: vi.fn() } });
    vi.stubGlobal(
        "fetch",
        vi.fn(async (u: string) => {
            if (String(u).includes("/fonts/")) return Response.json(METRICS);
            if (String(u).includes("spellsticker")) {
                if (docDelayMs === Number.POSITIVE_INFINITY) return new Promise<Response>(() => {});
                await new Promise((r) => setTimeout(r, docDelayMs));
                return docStatus === 200 ? Response.json(docHeld === undefined ? DOC : { nodes: [], clips: [], held: docHeld }) : new Response("", { status: docStatus });
            }
            return new Response("", { status: 404 });
        }),
    );
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe("spell sticker in the reader", () => {
    it("preloads at reader mount, so a sticker shown after is its prefab from its first frame and never plain text", async () => {
        reader();
        await wait(50);
        expect(views.prepared).toBe(1);
        showSticker();
        expect(prefabHost("prefab")).not.toBeNull();
        expect(plainLine()).toBeNull();
        expect(views.attached).toHaveLength(1);
        expect(views.attached[0].plain).toBe(false);
        expect(views.drawn.find((t) => t !== null)).toBe(0);
        expect(spellDrawFallbacks.count).toBe(0);
        expect(spellFallbackSink.kinds).toEqual({});
    });

    it("draws a sticker at a root scale other than 1 from its first frame (main_17-09_end, 1.3)", async () => {
        reader(spellScript(undefined, { xscale: "1.3", yscale: "1.3" }));
        await wait(50);
        expect(views.scales).toEqual([[1.3, 1.3]]);
        showSticker();
        expect(prefabHost("prefab")).not.toBeNull();
        expect(views.drawn.find((t) => t !== null)).toBe(0);
        expect(spellDrawFallbacks.count).toBe(0);
    });

    it("draws nothing while a slow preload finishes, then joins the clip at the clock's time, never plain", async () => {
        docDelayMs = 250;
        reader();
        await wait(50);
        showSticker();
        expect(prefabHost("pending")).not.toBeNull();
        expect(plainLine()).toBeNull();
        expect(views.attached).toHaveLength(0);
        await wait(100);
        expect(plainLine()).toBeNull();
        expect(views.attached).toHaveLength(0);
        await wait(150);
        expect(prefabHost("prefab")).not.toBeNull();
        expect(views.attached).toHaveLength(1);
        expect(views.attached[0].t).toBeGreaterThan(0.15);
        expect(views.attached[0].t).toBeLessThan(0.3);
        expect(views.attached[0].plain).toBe(false);
        expect(spellDrawFallbacks.count).toBe(0);
    });

    it("falls back to plain text, counted, when the prefab is not served", async () => {
        docStatus = 404;
        reader();
        await wait(50);
        showSticker();
        await wait(10);
        expect(plainLine()?.textContent).toBe("Sound, return.");
        expect(prefabHost("prefab")).toBeNull();
        expect(spellDrawFallbacks.count).toBe(1);
        expect(spellFallbackSink.kinds).toEqual({ "spellsticker:prefab": 1 });
    });

    it("falls back to plain text, counted, and prepares no view when the export holds the prefab whole", async () => {
        docHeld = "uiClipWrap";
        reader();
        await wait(50);
        showSticker();
        await wait(10);
        expect(views.held).toEqual(["uiClipWrap"]);
        expect(views.prepared).toBe(0);
        expect(plainLine()?.textContent).toBe("Sound, return.");
        expect(prefabHost("prefab")).toBeNull();
        expect(spellDrawFallbacks.count).toBe(1);
        expect(spellFallbackSink.kinds).toEqual({ "spellsticker:prefab": 1 });
    });

    it("falls back to plain text, counted, when a font fails", async () => {
        faceFails = true;
        reader();
        await wait(50);
        showSticker();
        await wait(10);
        expect(plainLine()).not.toBeNull();
        expect(views.prepared).toBe(0);
        expect(spellFallbackSink.kinds).toEqual({ "spellsticker:prefab": 1 });
    });

    it("gives the preload 15 s from reader mount, not from the sticker, then counts the sticker plain", async () => {
        docDelayMs = Number.POSITIVE_INFINITY;
        reader();
        await wait(14_000);
        showSticker();
        await wait(500);
        expect(prefabHost("pending")).not.toBeNull();
        expect(plainLine()).toBeNull();
        await wait(600);
        expect(plainLine()).not.toBeNull();
        expect(spellFallbackSink.kinds).toEqual({ "spellsticker:prefab": 1 });
    });

    it("keeps the warmed view through a StrictMode double mount", async () => {
        reader(spellScript(), true);
        await wait(50);
        expect(views.prepared).toBe(1);
        expect(views.destroyed).toBe(0);
        showSticker();
        expect(prefabHost("prefab")).not.toBeNull();
        expect(views.destroyed).toBe(0);
        expect(plainLine()).toBeNull();
    });

    it("frees the warmed view once the reader is gone", async () => {
        const { unmount } = reader();
        await wait(50);
        unmount();
        await wait(1);
        expect(views.destroyed).toBe(1);
    });

    it("counts plain text and no fallback for a script with no prefab for the style (the engine counted it)", async () => {
        reader(spellScript({ fonts: FONTS }));
        await wait(50);
        showSticker();
        expect(plainLine()).not.toBeNull();
        expect(views.prepared).toBe(0);
        expect(spellDrawFallbacks.count).toBe(1);
    });

    it("falls back, counted, when the prepared view cannot lay out the text", async () => {
        views.attachOk = false;
        reader();
        await wait(50);
        showSticker();
        expect(plainLine()).not.toBeNull();
        expect(spellFallbackSink.kinds).toEqual({ "spellsticker:prefab": 1 });
    });
});

describe("the preload pool", () => {
    const SPELL: Spell = { style: "fire", main: "Sound, return.", sub: "Return", x: 0, y: 0, scaleX: 1, scaleY: 1, angle: 0, alpha: 1, seq: 4 };
    const assets = { uiPrefabs: { "spellsticker:fire": "/x" }, fonts: FONTS };

    it("warms a second view for a second sticker of the same style on screen at once, and keeps one idle after", async () => {
        const pool = new SpellPreload(assets, spellDocUrl);
        pool.retain();
        await wait(10);
        const { container } = render(
            <SpellPreloadContext.Provider value={pool}>
                <Spells spells={{ a: SPELL, b: { ...SPELL, seq: 5 } }} />
            </SpellPreloadContext.Provider>,
        );
        expect(container.querySelectorAll('[data-story-spell-prefab="prefab"]')).toHaveLength(1);
        await wait(10);
        expect(container.querySelectorAll('[data-story-spell-prefab="prefab"]')).toHaveLength(2);
        expect(views.prepared).toBe(2);
        cleanup();
        expect(views.destroyed).toBe(1);
        pool.release();
        await wait(1);
        expect(views.destroyed).toBe(2);
    });

    it("warms each root scale the script shows at mount and no other, so a scaled sticker is drawn at once", async () => {
        const pool = new SpellPreload(assets, spellDocUrl, new Map([["fire", [[1.3, 1.3]]]]));
        pool.retain();
        await wait(10);
        expect(views.scales).toEqual([[1.3, 1.3]]);
        const got = pool.acquire("fire", [1.3, 1.3]);
        expect("view" in got && got.view.rootScale).toEqual([1.3, 1.3]);
        if ("view" in got) pool.give(got.view);
        pool.release();
        await wait(1);
        expect(views.destroyed).toBe(1);
    });

    it("holds no view for a style the script never shows", async () => {
        const pool = new SpellPreload({ uiPrefabs: { "spellsticker:fire": "/x", "spellsticker:sami": "/y" }, fonts: FONTS }, spellDocUrl, new Map([["sami", [[1, 1]]]]));
        pool.retain();
        await wait(10);
        expect(views.prepared).toBe(1);
        expect("later" in pool.acquire("fire", [1, 1])).toBe(true);
    });

    it("prepares a view at an unforeseen root scale later, since its world particles are rated by it", async () => {
        const pool = new SpellPreload(assets, spellDocUrl);
        pool.retain();
        await wait(10);
        const got = pool.acquire("fire", [1.5, 1]);
        let v: { rootScale: readonly [number, number] } | null = null;
        if ("later" in got) void got.later.then((x) => (v = x));
        await wait(10);
        expect(v).toMatchObject({ rootScale: [1.5, 1] });
        expect(views.prepared).toBe(2);
    });

    it("keeps a late view that misses its timeout for the next sticker, and frees it with the reader", async () => {
        const pool = new SpellPreload(assets, spellDocUrl, null, 100);
        pool.retain();
        await wait(10);
        views.prepareMs = 300;
        const got = pool.acquire("fire", [2, 2]);
        let v: unknown = "pending";
        if ("later" in got) void got.later.then((x) => (v = x));
        await wait(150);
        expect(v).toBeNull();
        await wait(200);
        expect(views.prepared).toBe(2);
        expect(views.destroyed).toBe(0);
        expect("view" in pool.acquire("fire", [2, 2])).toBe(true);
        pool.release();
        await wait(1);
        expect(views.destroyed).toBe(1);
    });

    it("destroys a late view that lands after the reader has gone", async () => {
        const pool = new SpellPreload(assets, spellDocUrl, null, 100);
        pool.retain();
        await wait(10);
        views.prepareMs = 300;
        pool.acquire("fire", [2, 2]);
        await wait(150);
        pool.release();
        await wait(300);
        expect(views.prepared).toBe(2);
        expect(views.destroyed).toBe(2);
    });

    it("gives a view back unattached when its sticker unmounts while it warms", async () => {
        const pool = new SpellPreload(assets, spellDocUrl);
        pool.retain();
        await wait(10);
        views.prepareMs = 50;
        const { unmount } = render(
            <SpellPreloadContext.Provider value={pool}>
                <Spells spells={{ a: { ...SPELL, scaleX: 2 } }} />
            </SpellPreloadContext.Provider>,
        );
        unmount();
        await wait(60);
        expect(views.prepared).toBe(2);
        expect(views.attached).toHaveLength(0);
        expect("view" in pool.acquire("fire", [2, 1])).toBe(true);
    });

    it("attaches only the live mount's view when a StrictMode remount warms twice", async () => {
        const pool = new SpellPreload(assets, spellDocUrl);
        pool.retain();
        await wait(10);
        render(
            <StrictMode>
                <SpellPreloadContext.Provider value={pool}>
                    <Spells spells={{ a: { ...SPELL, scaleX: 2 } }} />
                </SpellPreloadContext.Provider>
            </StrictMode>,
        );
        await wait(10);
        expect(views.attached).toHaveLength(1);
        expect("view" in pool.acquire("fire", [2, 1])).toBe(true);
    });

    it("falls back to plain text, counted, and returns the view when an edit cannot be laid out", async () => {
        const pool = new SpellPreload(assets, spellDocUrl);
        pool.retain();
        await wait(10);
        const tree = (spell: Spell) => (
            <SpellPreloadContext.Provider value={pool}>
                <Spells spells={{ a: spell }} />
            </SpellPreloadContext.Provider>
        );
        const { container, rerender } = render(tree(SPELL));
        expect(container.querySelector('[data-story-spell-prefab="prefab"]')).not.toBeNull();
        const counted = spellFallbackSink.kinds?.["spellsticker:prefab"] ?? 0;
        views.updateOk = false;
        rerender(tree({ ...SPELL, main: "Too long" }));
        expect(container.querySelector("[data-story-spell-line]")).not.toBeNull();
        expect(spellFallbackSink.kinds?.["spellsticker:prefab"]).toBe(counted + 1);
        expect(spellDrawFallbacks.count).toBe(1);
        expect("view" in pool.acquire("fire", [1, 1])).toBe(true);
    });

    it("names the style's prefab and holds the clip at its end once played or under reduced motion", () => {
        expect(spellDocUrl("sami")).toMatch(/\/spine\/avg\/spellsticker\/sticker_sami_fx_spell\/sticker_sami_fx_spell\[ui\]\.json$/);
        expect(spellClipTime(Number.NEGATIVE_INFINITY, 1.75, false)).toBeNull();
        expect(spellClipTime(null, 1.75, false)).toBe(1.75);
        expect(spellClipTime(0.4, 1.75, true)).toBe(1.75);
        expect(spellClipTime(0.4, 1.75, false)).toBe(0.4);
        expect(spellClipTime(9, 1.75, false)).toBe(1.75);
    });
});
