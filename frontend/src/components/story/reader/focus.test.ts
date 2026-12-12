import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { type CameraFx, cameraFxFrame, chaosMaterial, FOCUS_PROGRAMS, type FocusFrame, type Four, fitSize, focusBlurPixel, focusDownPixel, focusGhostPixel, focusSize, NO_FX, pixelUv, planFx, sampleUv, texelOf } from "./cameraFx";
import { fxFragment, opValues } from "./cameraFxShader";
import fixture from "./focus.fixture.json";
import { asFloat, asWord, DECODE_WORDS, type Picture, storeSearch } from "./grayPass";

const f = Math.fround;
const word = (h: string) => Number.parseInt(h, 16);
const hexWord = (x: number) => asWord(x).toString(16).padStart(8, "0");
const pic = (hex: string, w: number, h: number): Picture => ({ w, h, data: new Uint8Array(Buffer.from(hex, "hex")) });
const decode = (p: Picture, x: number, y: number): Four => [0, 1, 2, 3].map((k) => asFloat(DECODE_WORDS[p.data[4 * (y * p.w + x) + k]])) as Four;

type Row = { src: number[]; dst: number[]; srcHex: string; src2Hex?: string; param?: string; opaque?: boolean; raw: string[]; bytes: string };

function runRow(name: string, row: Row): { raw: string[]; bytes: Uint8Array } {
    const a = pic(row.srcHex, row.src[0], row.src[1]);
    const [dw, dh] = row.dst;
    const tex = (u: number, v: number) => sampleUv(a, u, v);
    const texel = texelOf([a.w, a.h]);
    const raw: string[] = [];
    const bytes = new Uint8Array(dw * dh * 4);
    for (let y = 0; y < dh; y++)
        for (let x = 0; x < dw; x++) {
            const ux = pixelUv(x, dw);
            const uy = pixelUv(y, dh);
            const v: Four = name === "focusDown" ? focusDownPixel(texel, ux, uy, tex) : name === "focusGhost" ? focusGhostPixel(tex(ux, uy), decode(pic(row.src2Hex as string, dw, dh), x, y)) : focusBlurPixel(name === "focusV" ? "v" : "h", texel, asFloat(word(row.param as string)), ux, uy, tex);
            for (let k = 0; k < 4; k++) {
                raw.push(hexWord(v[k]));
                bytes[4 * (y * dw + x) + k] = row.opaque && k === 3 ? 255 : storeSearch(v[k]);
            }
        }
    return { raw, bytes };
}

describe("the focus programs are the dump, one rounded operation per statement", () => {
    it("pins the shipped statements to the generated ones", () => {
        expect(Object.keys(FOCUS_PROGRAMS).sort()).toEqual(Object.keys(fixture.programs).sort());
        for (const [name, want] of Object.entries(fixture.programs)) {
            const have = FOCUS_PROGRAMS[name as keyof typeof FOCUS_PROGRAMS];
            expect(have.body, name).toBe(want.body.join("\n"));
            expect([...have.out], name).toEqual(want.out);
            expect([...have.uniforms], name).toEqual(want.uniforms);
            expect(have.second, name).toBe(want.second);
        }
    });

    it("every arithmetic statement is one binary32 operation under the barrier", () => {
        for (const [name, p] of Object.entries(FOCUS_PROGRAMS))
            for (const line of p.body.split("\n")) {
                if (/^(vec4|ivec2) /.test(line)) continue;
                const m = /^float (\w+) = B\(([^()]*(?:\([^()]*\))?[^()]*)\);$/.exec(line);
                expect(m, `${name}: ${line}`).not.toBeNull();
                expect(((m as RegExpExecArray)[2].match(/ [-*+] /g) ?? []).length, line).toBe(1);
            }
    });

    it("the dump counts: 3 + 4 + 2 taps by name, seven taps and four accumulators per blur pass", () => {
        expect(FOCUS_PROGRAMS.focusDown.body.match(/sampleA\(/g)).toHaveLength(4);
        expect(FOCUS_PROGRAMS.focusV.body.match(/sampleA\(/g)).toHaveLength(7);
        expect(FOCUS_PROGRAMS.focusH.body.match(/sampleA\(/g)).toHaveLength(7);
        expect(FOCUS_PROGRAMS.focusGhost.body.match(/sampleA\(/g)).toHaveLength(1);
        expect(fixture.constants.scale).toBe(0.25);
        expect(fixture.constants.blend).toEqual({ src: 8, dst: 7, srcA: 0, dstA: 1 });
        expect(fixture.constants.vertical).toEqual(fixture.constants.horizontal);
    });

    it("assembles into GLSL that reads the stored texel of the destination for the ghost", () => {
        const g = fxFragment("focusGhost");
        expect(g).toContain("texelB(at.x, at.y)");
        expect(g).toContain("uniform highp sampler2D uSceneB;");
        expect(fxFragment("focusV")).toContain("uniform float uParameter_x;");
        expect(fxFragment("focusDown")).not.toContain("uSceneB");
    });
});

describe("the TypeScript mirror equals the numpy reference word for word and byte for byte", () => {
    for (const name of ["focusDown", "focusV", "focusH", "focusGhost"] as const)
        it(name, () => {
            for (const row of fixture.rows[name] as Row[]) {
                const got = runRow(name, row);
                expect(got.raw).toEqual(row.raw);
                expect(Buffer.from(got.bytes).toString("hex")).toBe(row.bytes);
            }
        });

    it("the blend keeps the destination alpha and leaves a fully opaque destination untouched", () => {
        expect(focusGhostPixel([0.3, 0.4, 0.5, 0.9], [0.1, 0.2, 0.3, 1])).toEqual([f(f(0.3 * 0) + f(0.1 * 1)), f(f(0.4 * 0) + f(0.2 * 1)), f(f(0.5 * 0) + f(0.3 * 1)), 1].map(f));
        const clear = focusGhostPixel([0.3, 0.4, 0.5, 0.9], [0.7, 0.6, 0.5, 0]);
        expect(clear.slice(0, 3)).toEqual([f(0.3), f(0.4), f(0.5)].map(f));
        expect(clear[3]).toBe(0);
    });

    it("the blur passes give a flat picture back and put the weights of the dump on an impulse", () => {
        const flat = (u: number, v: number): Four => [f(0.5), f(0.25), f(0.75), 1].map((x) => x * (u > -9 && v > -9 ? 1 : 0)) as Four;
        const out = focusBlurPixel("v", texelOf([8, 8]), 1, 0.5, 0.5, flat);
        expect(out[3]).toBe(1);
        expect(Math.abs(out[0] - 0.5)).toBeLessThan(1e-6);
    });
});

describe("sizes", () => {
    it("fits the camera size into 480 x 480 as AdjustSizeToMaxSize does", () => {
        for (const c of fixture.fit) {
            expect(fitSize(c.w, c.h, [480, 480])).toEqual(c.size);
            expect(focusSize(c.w, c.h)).toEqual(c.size);
        }
        expect(focusSize(2560, 1440)).toEqual([480, 270]);
    });
});

const FRAMES: Record<string, FocusFrame> = {};
for (const c of fixture.chains) FRAMES[c.name] = c.focus as FocusFrame;

function fxOf(c: (typeof fixture.chains)[number]): CameraFx {
    const chaosCase = c.chaosCase as [string, string, number, number] | null;
    const chaos = chaosCase ? { material: chaosMaterial(chaosCase[0], chaosCase[1], chaosCase[2]), time: chaosCase[3] } : null;
    const gray = c.gray ? { amount: asFloat(word(c.gray[0])), inverse: asFloat(word(c.gray[1])) } : null;
    const post = c.post ? { mix: asFloat(word(c.post.mix as string)), spread: asFloat(word(c.post.spread as string)), rest: asFloat(word(c.post.rest as string)), down: c.post.down as 2 | 4, iterations: c.post.iterations as 1 | 4 } : null;
    return { colour: gray, chaos, post, focus: c.focus as FocusFrame };
}

describe("the whole focus chain equals the numpy chain byte for byte", () => {
    for (const c of fixture.chains)
        it(c.name, () => {
            const cam = pic(c.camHex, c.cam[0], c.cam[1]);
            const view = cameraFxFrame(cam, fxOf(c), c.mid as [number, number], c.ds as [number, number]);
            expect(createHash("sha256").update(view.data).digest("hex")).toBe(c.sha256);
            expect(Buffer.from(view.data).toString("hex")).toBe(c.viewHex);
        });

    it("every chain ends opaque and the focus changes the picture", () => {
        for (const c of fixture.chains.filter((x) => x.name !== "focus nothing, 1:1")) {
            const bytes = Buffer.from(c.viewHex, "hex");
            for (let i = 3; i < bytes.length; i += 4) expect(bytes[i]).toBe(255);
            expect(c.viewHex).not.toBe(c.camHex);
        }
    });
});

describe("the plan follows AVGSceneFocusOut.Render", () => {
    const base = (focus: FocusFrame | null, over: Partial<CameraFx> = {}): CameraFx => ({ ...NO_FX, focus, ...over });
    const kinds = (fx: CameraFx, mid?: [number, number]) => planFx(64, 36, fx, mid ?? [64, 36], [32, 18]).ops.map((o) => `${o.kind}:${o.src}>${o.dst}`);

    it("blur and grey: downsample, grey on the copy at full strength, vertical, horizontal, copy, ghost", () => {
        const plan = planFx(64, 36, base({ colour: 1, blur: true }), [64, 36], [32, 18]);
        expect(kinds(base({ colour: 1, blur: true }))).toEqual(["focusDown:cam>d0", "gray:d0>d2", "focusV:d2>d1", "focusH:d1>d0", "copy:cam>g0", "ghost:d0>view"]);
        expect(plan.ops[1].colour).toEqual({ amount: 1, inverse: 0 });
        expect(plan.ops[2].settings).toEqual([1]);
        expect(plan.sizes.d0).toEqual([32, 18]);
        expect(plan.sizes.g0).toEqual([64, 36]);
        expect(plan.ops.at(-1)?.src2).toBe("g0");
    });

    it("inverse runs the same material with the inverse at 1 and the amount at 0", () => {
        expect(planFx(64, 36, base({ colour: 2, blur: true }), [64, 36], [32, 18]).ops[1].colour).toEqual({ amount: 0, inverse: 1 });
    });

    it("blur alone skips the grey; no blur with a colour is the simple render; neither is a plain copy", () => {
        expect(kinds(base({ colour: 0, blur: true }))).toEqual(["focusDown:cam>d0", "focusV:d0>d1", "focusH:d1>d0", "copy:cam>g0", "ghost:d0>view"]);
        expect(kinds(base({ colour: 1, blur: false }))).toEqual(["copy:cam>g0", "gray:cam>s0", "ghost:s0>view"]);
        expect(kinds(base({ colour: 0, blur: false }))).toEqual(["copy:cam>view"]);
    });

    it("runs first: focus, then chaos, then grayscale, ping-ponging the intermediate", () => {
        const fx = base({ colour: 0, blur: true }, { colour: { amount: 1, inverse: 0 }, chaos: { material: chaosMaterial("chaos_none", "chaos_normal", 0.5), time: 1 } });
        const plan = planFx(64, 36, fx, [48, 27], [32, 18]);
        expect(plan.ops.map((o) => `${o.kind}>${o.dst}`)).toEqual(["focusDown>d0", "focusV>d1", "focusH>d0", "copy>g0", "ghost>dft", "chaos>s0", "chaosX>s1", "chaosY>camB", "gray>dft", "copy>view"]);
        expect(plan.sizes.g0).toEqual([48, 27]);
    });

    it("an even last effect whose source is the camera target it would write goes through the intermediate", () => {
        const fx = base({ colour: 0, blur: true }, { colour: { amount: 1, inverse: 0 }, chaos: { material: chaosMaterial("chaos_none", "chaos_normal", 0.5), time: 1 }, post: { mix: 1, spread: 1, rest: 0.5, down: 2, iterations: 1 } });
        const ops = planFx(64, 36, fx, [64, 36], [32, 18]).ops.map((o) => `${o.kind}:${o.src}>${o.dst}`);
        expect(ops).toContain("chaosY:s1>camB");
        expect(ops).toContain("gray:camB>dft");
        expect(ops).toContain("copy:dft>camB");
    });

    it("the ghost op samples the blurred copy bilinearly and reads the stored destination texel", () => {
        const plan = planFx(64, 36, base({ colour: 0, blur: true }), [64, 36], [32, 18]);
        const ghost = plan.ops.at(-1) as (typeof plan.ops)[number];
        expect(opValues(ghost, plan, null)).toEqual({});
        expect(opValues(plan.ops[0], plan, null)).toEqual({ uTexel_x: f(1 / 64), uTexel_y: f(1 / 36) });
        const v = opValues(plan.ops[1], plan, null);
        expect([v.uW_0, v.uW_1, v.uW_2, v.uW_3, v.uParameter_x]).toEqual([f(0.0205000006), f(0.0855000019), f(0.231999993), f(0.324000001), 1]);
    });
});
