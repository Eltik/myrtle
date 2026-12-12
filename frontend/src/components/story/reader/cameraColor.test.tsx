import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { Frame, SceneState } from "#/lib/story/scene";
import fixture from "./cameraColor.fixture.json";
import { Stage } from "./Stage";
import { sceneOf } from "./sceneGraph";
import { cameraColorMatrix, cameraColorValues, GRAY_WEIGHTS } from "./stageFx";

afterEach(cleanup);

const f = Math.fround;
const PROGRAM = [
    "u_xlat16_0.x = (-_Inverse) + 1.0;",
    "u_xlat16_1 = texture(_MainTex, vs_TEXCOORD0.xy);",
    "u_xlat16_0 = u_xlat16_0.xxxx * u_xlat16_1;",
    "u_xlat16_1 = (-u_xlat16_1) + vec4(1.0, 1.0, 1.0, 1.0);",
    "u_xlat16_0 = u_xlat16_1 * vec4(_Inverse) + u_xlat16_0;",
    "u_xlat16_2 = dot(u_xlat16_0.xyz, _Params.xyz);",
    "u_xlat16_1.xyz = (-u_xlat16_0.xyz) + vec3(u_xlat16_2);",
    "u_xlat16_1.w = 0.0;",
    "SV_Target0 = _Params.wwww * u_xlat16_1 + u_xlat16_0;",
];

const store = (x: number) => Math.floor(f(f(Math.min(1, Math.max(0, x)) * 255) + 0.5));
const word = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0].toString(16).padStart(8, "0");

/** The fragment program line by line in single precision, then the 8-bit target. */
function program(rgb: readonly number[], amount: number, inverse: number): number[] {
    const a = f(amount);
    const i = f(inverse);
    const keep = f(1 - i);
    const c = rgb.map((v) => {
        const t = f(v / 255);
        return f(f(f(1 - t) * i) + f(keep * t));
    });
    const g = f(f(f(c[0] * GRAY_WEIGHTS[0]) + f(c[1] * GRAY_WEIGHTS[1])) + f(c[2] * GRAY_WEIGHTS[2]));
    return c.map((x) => store(f(f(a * f(g - x)) + x)));
}

/** The colour matrix as a filter evaluates it, coefficients and arithmetic in single precision. */
function matrix(rgb: readonly number[], amount: number, inverse: number): number[] {
    const m = cameraColorMatrix(amount, inverse).map(f);
    const t = rgb.map((v) => f(v / 255));
    return [0, 1, 2].map((r) => store(f(f(f(f(m[r * 5] * t[0]) + f(m[r * 5 + 1] * t[1])) + f(m[r * 5 + 2] * t[2])) + m[r * 5 + 4])));
}

describe("the scene camera's Grayscale / Colorinverse pass (`Torappu/PostEffect/Grayscale`)", () => {
    it("follows the dumped fragment program, whose luminance weights are the Rec. 601 singles the material is sent", () => {
        expect(fixture.program).toEqual(PROGRAM);
        expect(GRAY_WEIGHTS.map(word)).toEqual(["3e991687", "3f1645a2", "3de978d5"]);
        expect(fixture.weights).toEqual(GRAY_WEIGHTS.map(word));
    });

    it("the single-precision mirror of the program gives the fixture's bytes exactly", () => {
        for (const c of fixture.cases) for (const row of c.rows) expect(program(row.slice(0, 3), c.amount, c.inverse), `${c.amount}/${c.inverse} ${row.slice(0, 3)}`).toEqual(row.slice(3));
    });

    it("the colour matrix is the program's own algebra: within one byte level of it, and equal on all but a few edge triples", () => {
        let off = 0;
        let total = 0;
        for (const c of fixture.cases) {
            for (const row of c.rows) {
                const got = matrix(row.slice(0, 3), c.amount, c.inverse);
                got.forEach((v, k) => {
                    expect(Math.abs(v - row[3 + k])).toBeLessThanOrEqual(1);
                    if (v !== row[3 + k]) off++;
                    total++;
                });
            }
        }
        expect(off / total).toBeLessThan(0.01);
    });

    it("is the identity at rest, the weights at full grey, a negation plus one at full inverse, and never touches alpha", () => {
        const [w0, w1, w2] = GRAY_WEIGHTS;
        expect(cameraColorMatrix(0, 0)).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
        expect(cameraColorMatrix(1, 0)).toEqual([w0, w1, w2, 0, 0, w0, w1, w2, 0, 0, w0, w1, w2, 0, 0, 0, 0, 0, 1, 0]);
        expect(cameraColorMatrix(0, 1)).toEqual([-1, -0, -0, 0, 1, -0, -1, -0, 0, 1, -0, -0, -1, 0, 1, 0, 0, 0, 1, 0]);
        expect(cameraColorMatrix(0.7, 1).slice(15)).toEqual([0, 0, 0, 1, 0]);
        expect(cameraColorMatrix(0.8, 0)[0]).toBe(f(0.8) * w0 + (1 - f(0.8)));
    });

    it("pure red goes to the client's grey 76, not the 54 of CSS grayscale(1)", () => {
        expect(program([255, 0, 0], 1, 0)).toEqual([76, 76, 76]);
        expect(matrix([255, 0, 0], 1, 0)).toEqual([76, 76, 76]);
        expect(Math.round(255 * 0.2126)).toBe(54);
    });
});

const BG = { name: "bg", url: "/bg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall", widthMul: 1, heightMul: 1, rotate: 0 };

const scene = (effects: SceneState["effects"], more: Partial<SceneState> = {}): Frame => ({
    state: { background: BG, image: null, blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: true, stickers: {}, effects, focus: {}, interludes: {}, cgItems: {}, bgEffects: {}, ...more } as unknown as SceneState,
    transitionSec: 0,
    holdSec: 0,
    blocking: true,
});

const colourUrl = (container: HTMLElement) => `url(#${(container.querySelector("[data-story-camera-color] filter") as SVGFilterElement).id})`;
const filterOf = (el: Element | null) => ((el as HTMLElement | null)?.style.filter ?? "").replace(/"/g, "");

describe("the stage hands the camera colour to the scene's exact pass, and keeps the SVG matrix only where the scene canvas does not draw", () => {
    it("Grayscale and Colorinverse reach the scene graph as the material's values; the scene groups carry no colour filter, the fill outside the box and the interlude captions do, the UI nothing", () => {
        const { container } = render(<Stage frame={scene({ grayscale: 0.7, colorInverse: 1 })} label="stage" />);
        expect(sceneOf(container)?.colour()).toEqual({ amount: f(0.7), inverse: 1 });
        const svg = container.querySelector("[data-story-camera-color]") as SVGElement;
        expect((svg.querySelector("filter") as SVGFilterElement).getAttribute("color-interpolation-filters")).toBe("sRGB");
        expect(svg.querySelector("feColorMatrix")?.getAttribute("values")).toBe(cameraColorValues(0.7, 1));
        const want = colourUrl(container);
        const canvas = container.querySelector("[data-story-canvas]") as HTMLElement;
        for (const group of [canvas.firstElementChild, container.querySelector("[data-story-cgitems]")]) expect(filterOf(group)).not.toContain(want);
        expect(filterOf(container.querySelector("[data-story-extend-fill]"))).toBe(`blur(24px) brightness(0.45) ${want}`);
        expect(filterOf(container.querySelector("[data-story-captions]"))).toBe(want);
        expect(filterOf(container.querySelector("[data-story-blocker]"))).toBe("");
    });

    it("the scene is one canvas box, with no colour filter on it or above it inside the canvas, and the captions sit over it", () => {
        const items = Object.fromEntries([0, 3].map((layer) => [`c${layer}`, { key: `c${layer}`, name: "c", url: "/c.png", w: 10, h: 10, layer, seq: layer, x: 0, y: 0, scale: 1, alpha: 1, rotate: 0, tween: { p: 0, s: 0, a: 0, r: 0, pDelay: 0, sDelay: 0, aDelay: 0 }, ease: "linear" }]));
        const { container } = render(<Stage frame={scene({ grayscale: 1 }, { cgItems: items } as Partial<SceneState>)} label="stage" />);
        const outputs = [...container.querySelectorAll<HTMLElement>("[data-story-scene]")];
        expect(outputs.map((c) => c.dataset.storyScene)).toEqual(["top"]);
        expect(container.querySelectorAll("canvas")).toHaveLength(0);
        const want = colourUrl(container);
        for (let el: HTMLElement | null = outputs[0]; el && !el.hasAttribute("data-story-canvas"); el = el.parentElement) expect(filterOf(el)).not.toContain(want);
        expect(outputs[0].compareDocumentPosition(container.querySelector("[data-story-captions]") as Node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("either effect alone switches the colour on, in the scene graph and on the captions", () => {
        for (const effects of [{ grayscale: 0.3 }, { colorInverse: 1 }]) {
            const { container } = render(<Stage frame={scene(effects)} label="stage" />);
            expect(sceneOf(container)?.colour()).not.toBeNull();
            expect(filterOf(container.querySelector("[data-story-captions]"))).toContain("url(");
            cleanup();
        }
    });

    it("with neither effect the matrix is the identity, the scene's colour is off and nothing is filtered", () => {
        const { container } = render(<Stage frame={scene({})} label="stage" />);
        expect(container.querySelector("[data-story-camera-color] feColorMatrix")?.getAttribute("values")).toBe(cameraColorValues(0, 0));
        expect(sceneOf(container)?.colour()).toBeNull();
        expect(filterOf((container.querySelector("[data-story-canvas]") as HTMLElement).firstElementChild)).toBe("");
        expect(filterOf(container.querySelector("[data-story-captions]"))).toBe("");
        expect(filterOf(container.querySelector("[data-story-extend-fill]"))).toBe("blur(24px) brightness(0.45)");
    });
});
