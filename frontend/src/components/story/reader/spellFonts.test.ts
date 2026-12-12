import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fontSlug, loadSpellFonts, resetSpellFontCache } from "./spellFonts";

const METRICS = { name: "Stand-in", file: "stand-in.otf", size: 16, lineSpacing: 20, ascent: 14, descent: -2, fontNames: [], fallbackFonts: 0, roundAdvance: true, cmap: [[32, 126]] };

class FakeFace {
    static loads = 0;
    static fail = false;
    constructor(
        readonly family: string,
        readonly source: string,
    ) {}
    load(): Promise<FakeFace> {
        FakeFace.loads += 1;
        return FakeFace.fail ? Promise.reject(new Error("bad font")) : Promise.resolve(this);
    }
}

beforeEach(() => {
    resetSpellFontCache();
    FakeFace.loads = 0;
    FakeFace.fail = false;
    vi.stubGlobal("FontFace", FakeFace);
    Object.defineProperty(document, "fonts", { configurable: true, value: { add: vi.fn() } });
});

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("spell sticker fonts", () => {
    it("slugs a logical name the way the unpacker names its files", () => {
        expect(fontSlug("RoHMinSinkStd-UB")).toBe("rohminsinkstd-ub");
        expect(fontSlug("方正特雅宋_GBK")).toBe("_65b9_6b63_7279_96c5_5b8b_5fgbk");
    });

    it("loads each face once from the script's font file and its metrics sidecar, and caches it by file", async () => {
        const fetch = vi.fn(async () => Response.json(METRICS));
        vi.stubGlobal("fetch", fetch);
        const files = { "Stand-In": "/spine/avg/fonts/en/stand-in.otf" };
        const fonts = await loadSpellFonts(["Stand-In"], files);
        expect(fonts?.get("Stand-In")?.metrics).toEqual(METRICS);
        expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/\/spine\/avg\/fonts\/en\/stand-in\.json$/);
        expect(document.fonts.add).toHaveBeenCalledTimes(1);
        await loadSpellFonts(["Stand-In"], files);
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(FakeFace.loads).toBe(1);
    });

    it("keeps two servers' fonts of one logical name apart", async () => {
        const fetch = vi.fn(async () => Response.json(METRICS));
        vi.stubGlobal("fetch", fetch);
        const en = await loadSpellFonts(["方正特雅宋_GBK"], { 方正特雅宋_GBK: "/spine/avg/fonts/en/_65b9_6b63_7279_96c5_5b8b_5fgbk.ttf" });
        const jp = await loadSpellFonts(["方正特雅宋_GBK"], { 方正特雅宋_GBK: "/spine/avg/fonts/jp/_65b9_6b63_7279_96c5_5b8b_5fgbk.ttf" });
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(String((fetch.mock.calls[1] as unknown[])[0])).toMatch(/\/fonts\/jp\//);
        expect(en?.get("方正特雅宋_GBK")?.family).not.toBe(jp?.get("方正特雅宋_GBK")?.family);
    });

    it("gives up on the whole set when the script has no file for a name, a sidecar is missing or a face fails, without retrying", async () => {
        const fetch = vi.fn(async (u: string) => (String(u).includes("missing") ? new Response("", { status: 404 }) : Response.json(METRICS)));
        vi.stubGlobal("fetch", fetch);
        expect(await loadSpellFonts(["Stand-In"], undefined)).toBeNull();
        expect(await loadSpellFonts(["Stand-In", "Other"], { "Stand-In": "/spine/avg/fonts/kr/stand-in.otf" })).toBeNull();
        expect(fetch).not.toHaveBeenCalled();
        expect(await loadSpellFonts(["Stand-In", "Missing"], { "Stand-In": "/f/kr/stand-in.otf", Missing: "/f/kr/missing.otf" })).toBeNull();
        FakeFace.fail = true;
        expect(await loadSpellFonts(["Broken"], { Broken: "/f/kr/broken.otf" })).toBeNull();
        FakeFace.fail = false;
        expect(await loadSpellFonts(["Broken"], { Broken: "/f/kr/broken.otf" })).toBeNull();
    });

    it("times out a load that never settles", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(() => new Promise<Response>(() => {})),
        );
        expect(await loadSpellFonts(["Slow"], { Slow: "/f/en/slow.otf" }, 20)).toBeNull();
    });
});
