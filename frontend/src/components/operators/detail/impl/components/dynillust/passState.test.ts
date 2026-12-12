import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { applyPassState, type IPassState, passBlendRow, passMask, passOut } from "./passState";

const GL = {
    ZERO: 0,
    ONE: 1,
    DST_COLOR: 0x306,
    SRC_COLOR: 0x300,
    ONE_MINUS_DST_COLOR: 0x307,
    SRC_ALPHA: 0x302,
    ONE_MINUS_SRC_COLOR: 0x301,
    DST_ALPHA: 0x304,
    ONE_MINUS_DST_ALPHA: 0x305,
    SRC_ALPHA_SATURATE: 0x308,
    ONE_MINUS_SRC_ALPHA: 0x303,
    FUNC_ADD: 0x8006,
    FUNC_SUBTRACT: 0x800a,
    FUNC_REVERSE_SUBTRACT: 0x800b,
    MIN: 0x8007,
    MAX: 0x8008,
};
const SRC_ALPHA = 5;
const ONE_MINUS_SRC_ALPHA = 10;
const ONE = 1;

const pass = (over: Partial<IPassState> = {}): IPassState => ({ srcRGB: SRC_ALPHA, dstRGB: ONE_MINUS_SRC_ALPHA, srcA: SRC_ALPHA, dstA: ONE_MINUS_SRC_ALPHA, opRGB: 0, opA: 0, colorMask: 15, ...over });

interface Seen {
    rows: Record<string, number[] | undefined>;
    blendMode: number;
    mask: boolean[] | null;
}

function harness(glOver: Record<string, unknown> = {}) {
    const calls: string[] = [];
    let mask: boolean[] | null = null;
    const gl = {
        ...GL,
        colorMask: vi.fn((...m: boolean[]) => {
            mask = m;
            calls.push(`mask ${m.map(Number).join("")}`);
        }),
        ...glOver,
    };
    const modes: number[][] = Array.from({ length: 32 }, (_, i) => [i, i]);
    const renderer = { gl, batch: { flush: vi.fn(() => calls.push("flush")) }, state: { blendModes: modes, blendMode: 7 } };
    const seen: Seen[] = [];
    const container = new PIXI.Container();
    const child = new PIXI.Container();
    child.render = () => {
        calls.push("draw");
        seen.push({
            rows: { add: modes[PIXI.BLEND_MODES.ADD], addNpm: modes[PIXI.BLEND_MODES.ADD_NPM], normal: modes[PIXI.BLEND_MODES.NORMAL], normalNpm: modes[PIXI.BLEND_MODES.NORMAL_NPM] },
            blendMode: renderer.state.blendMode,
            mask,
        });
    };
    container.addChild(child);
    return { renderer: renderer as unknown as PIXI.Renderer, raw: renderer, container, seen, calls, gl, modes, original: modes.map((m) => m) };
}

describe("a story material's draw pass", () => {
    it("draws a normal system with exactly the pass's separate alpha factors, then gives the table back", () => {
        const h = harness();
        applyPassState(h.container, pass({ srcA: ONE, dstA: ONE_MINUS_SRC_ALPHA, opA: 2 }), "normal");
        h.container.render(h.renderer);
        const want = [GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.ONE, GL.ONE_MINUS_SRC_ALPHA, GL.FUNC_ADD, GL.FUNC_REVERSE_SUBTRACT];
        expect(h.seen).toHaveLength(1);
        expect(h.seen[0].rows.normal).toEqual(want);
        expect(h.seen[0].rows.normalNpm).toEqual(want);
        expect(h.seen[0].blendMode).toBe(-1);
        expect(h.seen[0].rows.add).toBe(h.original[PIXI.BLEND_MODES.ADD]);
        expect(h.modes[PIXI.BLEND_MODES.NORMAL]).toBe(h.original[PIXI.BLEND_MODES.NORMAL]);
        expect(h.modes[PIXI.BLEND_MODES.NORMAL_NPM]).toBe(h.original[PIXI.BLEND_MODES.NORMAL_NPM]);
        expect(h.raw.state.blendMode).toBe(-1);
    });

    it("keeps equal alpha factors equal, so a half-alpha particle writes alpha a x a + (1 - a) x dst", () => {
        const h = harness();
        applyPassState(h.container, pass(), "normal");
        h.container.render(h.renderer);
        expect(h.seen[0].rows.normalNpm).toEqual([GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.FUNC_ADD, GL.FUNC_ADD]);
    });

    it("draws the export's usual alpha law, factors (0, 10): the target's alpha under the particle is dst x (1 - src)", () => {
        const h = harness();
        applyPassState(h.container, pass({ srcA: 0, dstA: ONE_MINUS_SRC_ALPHA }), "normal");
        h.container.render(h.renderer);
        expect(h.seen[0].rows.normalNpm).toEqual([GL.SRC_ALPHA, GL.ONE_MINUS_SRC_ALPHA, GL.ZERO, GL.ONE_MINUS_SRC_ALPHA, GL.FUNC_ADD, GL.FUNC_ADD]);
    });

    it("an additive system takes the additive rows and leaves the normal ones alone", () => {
        const h = harness();
        applyPassState(h.container, pass({ srcRGB: ONE, dstRGB: ONE, srcA: 0, dstA: ONE }), "additive");
        h.container.render(h.renderer);
        const want = [GL.ONE, GL.ONE, GL.ZERO, GL.ONE, GL.FUNC_ADD, GL.FUNC_ADD];
        expect(h.seen[0].rows.add).toEqual(want);
        expect(h.seen[0].rows.addNpm).toEqual(want);
        expect(h.seen[0].rows.normal).toBe(h.original[PIXI.BLEND_MODES.NORMAL]);
    });

    it("writes only the channels the colour mask names, around the draw, and restores all four", () => {
        const h = harness();
        applyPassState(h.container, pass({ colorMask: 14 }), "normal");
        h.container.render(h.renderer);
        expect(h.seen[0].mask).toEqual([true, true, true, false]);
        expect(h.calls.indexOf("mask 1110")).toBeLessThan(h.calls.indexOf("draw"));
        expect(h.calls.at(-1)).toBe("mask 1111");
        expect(passMask(1)).toEqual([false, false, false, true]);
        expect(passMask(0)).toEqual([false, false, false, false]);
    });

    it("flushes the batch before the state changes and after the draw", () => {
        const h = harness();
        applyPassState(h.container, pass({ colorMask: 7 }), "normal");
        h.container.render(h.renderer);
        const draw = h.calls.indexOf("draw");
        expect(h.calls.slice(0, draw).includes("flush")).toBe(true);
        expect(h.calls.slice(draw).indexOf("flush")).toBeGreaterThan(-1);
        expect(h.calls.indexOf("flush")).toBeLessThan(h.calls.indexOf("mask 0111"));
    });

    it("gives the table and the mask back when the draw throws", () => {
        const h = harness();
        applyPassState(h.container, pass({ colorMask: 8 }), "normal");
        h.container.children[0].render = () => {
            throw new Error("boom");
        };
        expect(() => h.container.render(h.renderer)).toThrow("boom");
        expect(h.modes[PIXI.BLEND_MODES.NORMAL_NPM]).toBe(h.original[PIXI.BLEND_MODES.NORMAL_NPM]);
        expect(h.calls.at(-1)).toBe("mask 1111");
    });

    it("no pass leaves the container as it was, and touches no state", () => {
        const h = harness();
        const render = h.container.render;
        applyPassState(h.container, null, "normal");
        applyPassState(h.container, undefined, "additive");
        expect(h.container.render).toBe(render);
        h.container.render(h.renderer);
        expect(h.gl.colorMask).not.toHaveBeenCalled();
        expect(h.raw.state.blendMode).toBe(7);
        expect(h.seen[0].rows.normalNpm).toBe(h.original[PIXI.BLEND_MODES.NORMAL_NPM]);
    });

    it("a full mask and a member the context cannot draw with change nothing", () => {
        const h = harness({ MIN: undefined });
        applyPassState(h.container, pass({ opRGB: 3 }), "normal");
        h.container.render(h.renderer);
        expect(h.gl.colorMask).not.toHaveBeenCalled();
        expect(h.seen[0].rows.normalNpm).toBe(h.original[PIXI.BLEND_MODES.NORMAL_NPM]);
        expect(h.raw.state.blendMode).toBe(7);
    });

    it("maps every Unity factor and operation to its GL constant, and refuses an integer outside the enum", () => {
        const names = ["ZERO", "ONE", "DST_COLOR", "SRC_COLOR", "ONE_MINUS_DST_COLOR", "SRC_ALPHA", "ONE_MINUS_SRC_COLOR", "DST_ALPHA", "ONE_MINUS_DST_ALPHA", "SRC_ALPHA_SATURATE", "ONE_MINUS_SRC_ALPHA"] as const;
        for (const [i, n] of names.entries()) expect(passBlendRow(GL, pass({ srcRGB: i }))?.[0]).toBe(GL[n]);
        expect(passBlendRow(GL, pass({ opRGB: 1, opA: 4 }))?.slice(4)).toEqual([GL.FUNC_SUBTRACT, GL.MAX]);
        expect(passBlendRow(GL, pass({ srcRGB: 11 }))).toBeNull();
        expect(passBlendRow(GL, pass({ dstA: -1 }))).toBeNull();
        expect(passBlendRow(GL, pass({ opA: 5 }))).toBeNull();
        expect(passBlendRow(GL, pass({ srcRGB: 1.5 }))).toBeNull();
    });
});

describe("passOut", () => {
    it("is 1 for a pass whose factors and operations are all Unity enum values and 0 otherwise", () => {
        expect(passOut(pass())).toBe(1);
        expect(passOut(pass({ srcRGB: 0, dstRGB: 10, opRGB: 4, opA: 3 }))).toBe(1);
        expect(passOut(null)).toBe(0);
        expect(passOut(undefined)).toBe(0);
        for (const bad of [{ srcRGB: 11 }, { dstRGB: -1 }, { srcA: 1.5 }, { dstA: Number.NaN }, { opRGB: 5 }, { opA: -1 }]) expect(passOut(pass(bad)), JSON.stringify(bad)).toBe(0);
    });
});
