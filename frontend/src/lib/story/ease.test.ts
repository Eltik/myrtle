import { describe, expect, it } from "vitest";
import { cssOf, EASE_LINEAR, EASE_ORDER, EASE_OUT_QUAD, easeCurve, easeOf } from "./ease";

describe("DOTween's Ease enum", () => {
    it("is all 36 members in declaration order, so a number names the same curve the client parses", () => {
        expect(EASE_ORDER).toHaveLength(36);
        expect(EASE_ORDER[0]).toBe("unset");
        expect(EASE_ORDER[1]).toBe("linear");
        expect(EASE_ORDER[6]).toBe("outquad");
        expect(EASE_ORDER[9]).toBe("outcubic");
        expect(EASE_ORDER[17]).toBe("inexpo");
        expect(EASE_ORDER[23]).toBe("inelastic");
        expect(EASE_ORDER[26]).toBe("inback");
        expect(EASE_ORDER[29]).toBe("inbounce");
        expect(EASE_ORDER[32]).toBe("flash");
        expect(EASE_ORDER[35]).toBe("inoutflash");
    });

    it("a number and its name are the same curve, in any case", () => {
        for (let i = 1; i < EASE_ORDER.length; i++) {
            const byNumber = easeCurve(String(i));
            const byName = easeCurve(EASE_ORDER[i].toUpperCase());
            expect(byNumber, EASE_ORDER[i]).toBeDefined();
            expect(byNumber?.(0.37)).toBeCloseTo(byName?.(0.37) ?? Number.NaN, 12);
        }
        expect(easeCurve("OutQuad")?.(0.5)).toBe(0.75);
    });

    it("every curve starts at 0 and ends at 1", () => {
        for (const name of EASE_ORDER) {
            const f = easeCurve(name);
            expect(f?.(0), name).toBeCloseTo(0, 6);
            expect(f?.(1), name).toBeCloseTo(1, 6);
        }
    });

    it("hits DOTween's published shapes at known points", () => {
        const at = (name: string, t: number) => easeCurve(name)?.(t) ?? Number.NaN;
        expect(at("incubic", 0.5)).toBeCloseTo(0.125, 12);
        expect(at("outcubic", 0.5)).toBeCloseTo(0.875, 12);
        expect(at("inoutquart", 0.25)).toBeCloseTo(0.03125, 12);
        expect(at("insine", 1 / 3)).toBeCloseTo(1 - Math.cos(Math.PI / 6), 12);
        expect(at("inexpo", 0.5)).toBeCloseTo(2 ** -5, 12);
        expect(at("outbounce", 1 / 2.75)).toBeCloseTo(1, 12);
        // Back overshoots BELOW zero with 1.70158 at its lowest, near t = 0.37.
        expect(at("inback", 0.37)).toBeLessThan(-0.09);
        // DOTween's InOutBack overshoots by 1.525 times as much.
        expect(Math.min(...Array.from({ length: 101 }, (_, i) => at("inoutback", i / 200)))).toBeLessThan(-0.09);
        // Elastic rings past 1 on the way out.
        expect(Math.max(...Array.from({ length: 101 }, (_, i) => at("outelastic", i / 100)))).toBeGreaterThan(1.1);
    });

    it("Unset is OutQuad (EaseManager's default arm), and the one-flash eases are the quadratics", () => {
        for (const t of [0.1, 0.5, 0.9]) {
            expect(easeCurve("0")?.(t)).toBeCloseTo(easeCurve("outquad")?.(t) ?? 0, 12);
            expect(easeCurve("outflash")?.(t)).toBeCloseTo(easeCurve("outquad")?.(t) ?? 0, 12);
            expect(easeCurve("inflash")?.(t)).toBeCloseTo(easeCurve("inquad")?.(t) ?? 0, 12);
            expect(easeCurve("flash")?.(t)).toBeCloseTo(t, 12);
        }
    });
});

describe("easeOf, the CSS a tween carries", () => {
    it("an absent or unparseable ease is Linear (`GetEnum<Ease>`'s default 1), unless the tween names its own default", () => {
        expect(easeOf(undefined)).toBe(EASE_LINEAR);
        expect(easeOf("")).toBe(EASE_LINEAR);
        expect(easeOf("Bouncy")).toBe(EASE_LINEAR);
        expect(easeOf("99")).toBe(EASE_LINEAR);
        expect(easeOf("constructor")).toBe(EASE_LINEAR);
        expect(easeOf(undefined, EASE_OUT_QUAD)).toBe(EASE_OUT_QUAD);
        expect(easeOf("1")).toBe("linear");
        expect(easeOf("6")).toBe(EASE_OUT_QUAD);
        expect(easeOf("OutQuad")).toBe(EASE_OUT_QUAD);
    });

    it("a non-linear curve is a sampled `linear()`, which carries back's overshoot", () => {
        const css = easeOf("InBack");
        expect(css.startsWith("linear(0, ")).toBe(true);
        expect(css.endsWith(", 1)")).toBe(true);
        expect(css).toMatch(/, -0\.\d+/);
        expect(cssOf((t) => t).split(",")).toHaveLength(49);
    });
});
