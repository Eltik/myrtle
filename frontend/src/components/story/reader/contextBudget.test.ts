import { describe, expect, it } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { claimContext, EFFECT_BANDS, WEBGL_CONTEXT_BUDGET, webglContexts } = await import("./effectStage");
const { spellFallbackSink } = await import("#/lib/story/spellSticker");

describe("the shared WebGL context budget", () => {
    it("refuses and counts the newest canvas once the budget is spent, and frees a slot on release, once", () => {
        const before = { ...webglContexts };
        const held = Array.from({ length: WEBGL_CONTEXT_BUDGET - webglContexts.live }, () => claimContext());
        expect(held.every((r) => r !== null)).toBe(true);
        expect(claimContext()).toBeNull();
        expect(webglContexts.refused - before.refused).toBe(1);
        held[0]?.();
        held[0]?.();
        expect(webglContexts.live).toBe(WEBGL_CONTEXT_BUDGET - 1);
        const again = claimContext();
        expect(again).not.toBeNull();
        again?.();
        for (const r of held) r?.();
        expect(webglContexts.live).toBe(before.live);
    });

    it("keeps the slot of the stage's scene, where every band and key visual draws: stickers that claim first never starve it, and each refusal reaches the unhandled summary", () => {
        spellFallbackSink.kinds = {};
        const overlays: ((() => void) | null)[] = [];
        for (let i = 0; i < WEBGL_CONTEXT_BUDGET; i++) overlays.push(claimContext("overlay"));
        expect(overlays.filter(Boolean)).toHaveLength(WEBGL_CONTEXT_BUDGET - EFFECT_BANDS);
        const bands = Array.from({ length: EFFECT_BANDS }, () => claimContext("band"));
        expect(bands.every((r) => r !== null)).toBe(true);
        expect(webglContexts.live).toBe(WEBGL_CONTEXT_BUDGET);
        expect(spellFallbackSink.kinds).toEqual({ "webgl:overlay-refused": EFFECT_BANDS });
        expect(claimContext("band")).toBeNull();
        expect(spellFallbackSink.kinds?.["webgl:band-refused"]).toBe(1);
        bands[0]?.();
        expect(claimContext("overlay")).toBeNull();
        for (const r of [...bands, ...overlays]) r?.();
        expect(webglContexts).toMatchObject({ live: 0, bands: 0 });
        spellFallbackSink.kinds = null;
    });
});
