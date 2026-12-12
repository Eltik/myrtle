import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
});

import { DECODE } from "#/components/story/reader/grayPass";
import { GrabMesh } from "./grabMesh";
import { GRAB_VERT, type GrabMap, type GrabParams, grabBeforeDraw, grabBeginFrame, grabCopy, grabCounters, grabFragment, grabFragmentBytes, grabHeld, grabMove, grabMoved, grabParams, grabRelease, mapSample, rcp32, setGrabTime, unityTime } from "./grabPass";

const f = Math.fround;

const picture = (w: number, h: number, bytes: (x: number, y: number, c: number) => number): GrabMap["pic"] => {
    const data = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) data[4 * (y * w + x) + c] = bytes(x, y, c);
    return { w, h, data };
};

const lcg = (seed: number) => {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 2 ** 32;
    };
};

describe("the reciprocal the program's inverse square root runs", () => {
    it("is the correctly rounded binary32 1 / x, the integer long division the GLSL runs", () => {
        const rnd = lcg(7);
        for (let i = 0; i < 4000; i++) {
            const x = f(2 ** (Math.floor(rnd() * 40) - 20) * (1 + rnd()));
            expect(rcp32(x), `1 / ${x}`).toBe(f(1 / x));
        }
        expect(rcp32(1)).toBe(1);
        expect(rcp32(2)).toBe(0.5);
        expect(rcp32(3)).toBe(f(1 / 3));
        expect(rcp32(f(0.1))).toBe(f(1 / f(0.1)));
        expect(rcp32(0)).toBe(Number.POSITIVE_INFINITY);
    });

    it("rounds a tie to even, as the exact quotient 1 / 3 shows at its last bit", () => {
        const third = rcp32(3);
        expect(Math.abs(third - 1 / 3)).toBeLessThanOrEqual(2 ** -26);
        expect(rcp32(f(third))).toBe(f(1 / f(third)));
    });
});

describe("the ruled bilinear filter by hand", () => {
    const two = picture(2, 2, (x, y, c) => (c === 3 ? 255 : 60 * (1 + x + 2 * y)));
    const m = (over: Partial<GrabMap> = {}): GrabMap => ({ pic: two, wrap: [1, 1], flip: false, ...over });

    it("reads a texel at its centre and the mean of four at the corner they share, summed in the spec's order", () => {
        const at = (u: number, v: number) => mapSample(m(), u, v);
        expect(at(0.25, 0.25)).toEqual([DECODE[60], DECODE[60], DECODE[60], DECODE[255]]);
        expect(at(0.75, 0.25)[0]).toBe(DECODE[120]);
        expect(at(0.25, 0.75)[0]).toBe(DECODE[180]);
        const mean = at(0.5, 0.5);
        const w = f(0.25);
        const sum = (c: number) => f(f(f(f(w * DECODE[c]) + f(w * DECODE[c])) + f(w * DECODE[c])) + f(w * DECODE[c]));
        expect(mean[3]).toBe(sum(255));
        expect(mean[0]).toBe(f(f(f(f(w * DECODE[60]) + f(w * DECODE[120])) + f(w * DECODE[180])) + f(w * DECODE[240])));
    });

    it("takes its weights from the fractional part of uv x size - 0.5, so a quarter past a centre is 3 : 1", () => {
        const wide = picture(4, 1, (x, _y, c) => (c === 3 ? 255 : x * 80));
        const v = mapSample({ pic: wide, wrap: [1, 1], flip: false }, 0.4375, 0.5);
        const [a, b] = [DECODE[80], DECODE[160]];
        expect(v[0]).toBe(f(f(f(f(f(0.75) * a) + f(f(0.25) * b)) + 0) + 0));
        expect(mapSample({ pic: wide, wrap: [1, 1], flip: false }, 0.375, 0.5)[0]).toBe(DECODE[80]);
    });

    it("wraps each axis as the texture says: repeat to the far side, clamp to the edge, mirror about it", () => {
        const four = picture(4, 1, (x, _y, c) => (c === 3 ? 255 : 10 + x * 50));
        const at = (wrap: [number, number], uv: number) => mapSample({ pic: four, wrap, flip: false }, uv, 0.5)[0];
        const texel = (i: number) => DECODE[10 + i * 50];
        expect(at([0, 1], -0.125)).toBe(texel(3));
        expect(at([1, 1], -0.125)).toBe(texel(0));
        expect(at([2, 1], -0.125)).toBe(texel(0));
        expect(at([0, 1], 1.125)).toBe(texel(0));
        expect(at([1, 1], 1.125)).toBe(texel(3));
        expect(at([2, 1], 1.125)).toBe(texel(3));
        expect(at([2, 1], 1.375)).toBe(texel(2));
        expect(at([0, 1], 1.375)).toBe(texel(1));
    });

    it("reads Unity's rows, bottom first, from the upload's top-first rows when flipped", () => {
        const col = picture(1, 3, (_x, y, c) => (c === 3 ? 255 : 30 * (y + 1)));
        expect(mapSample({ pic: col, wrap: [1, 1], flip: false }, 0.5, 1 / 6)[0]).toBe(DECODE[30]);
        expect(mapSample({ pic: col, wrap: [1, 1], flip: true }, 0.5, 1 / 6)[0]).toBe(DECODE[90]);
    });
});

describe("the vertex stage's moved position", () => {
    const base = (over: Record<string, unknown>): GrabParams => grabParams({ kind: "once", intensity: 1, ...over } as never);

    it("adds _DisturbDir in mode 1 and one unit away from _DisturbCenter in every other", () => {
        expect(grabMove(base({ dirMode: 1, dir: [0.5, -0.25, 1] }), [1, 2, 3])).toEqual([1.5, 1.75, 4]);
        const away = grabMove(base({ dirMode: 2, center: [0, 0, 0] }), [3, 4, 0]);
        expect(away[0]).toBeCloseTo(3 + 0.6, 6);
        expect(away[1]).toBeCloseTo(4 + 0.8, 6);
        const other = grabMove(base({ dirMode: 4, center: [1, 1, 0] }), [1, 3, 0]);
        expect(other[0]).toBeCloseTo(1, 6);
        expect(other[1]).toBeCloseTo(4, 6);
    });

    it("moves a mesh's vertices in the system's own space, Y up in units, and writes them back in the mesh's frame", () => {
        const p = base({ dirMode: 1, dir: [0.1, 0.2, 0] });
        const out = new Float32Array(4);
        grabMoved(p, [10, 20, 30, 40], { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 }, 100, out);
        expect([...out].map((v) => Math.round(v * 1e3) / 1e3 + 0)).toEqual([20, 0, 40, 20]);
        const turned = new Float32Array(2);
        grabMoved(p, [0, 0], { a: 0, b: 2, c: -2, d: 0, tx: 50, ty: 70 }, 100, turned);
        const [sx, sy] = [50, 70];
        const [mx, my] = [sx + 10, sy - 20];
        expect(turned[0]).toBeCloseTo((0 * (mx - 50) - -2 * (my - 70)) / 4, 4);
        expect(turned[1]).toBeCloseTo((-2 * (mx - 50) + 0 * (my - 70)) / 4, 4);
    });
});

describe("the block's defaults are the programs' own", () => {
    it("fills the `once` program's declared values, and only the intensity of `simple`", () => {
        const p = grabParams({ kind: "once", intensity: 0.25 });
        expect([p.dirMode, p.dirUV, p.centerUV, p.invert, p.mask, p.maskIntensity, p.polar, p.polarRadius, p.showMask, p.showNoise, p.maskSpeed, p.noiseSpeed, p.distST, p.maskST]).toEqual([3, [1, 1], [0.5, 0.5], 0, 0, 1, 0, 1, 0, 0, [0, 0], [0, 0], [1, 1, 0, 0], [1, 1, 0, 0]]);
        expect(grabParams({ kind: "simple", intensity: 0.04 }).kind).toBe("simple");
        expect(grabParams({ kind: "bogus" as never, intensity: 1 }).kind).toBe("simple");
        expect(grabParams({ kind: "once", intensity: 1, distST: [3, 1, 0, 0] }, [6, 5, 0, 0]).distST).toEqual([6, 5, 0, 0]);
    });

    it("gives the L2D program the once defaults and the centre _DisturbCenter + _ParticleSystemPositionWS, one single-precision add per lane; once ignores the position", () => {
        const l2d = grabParams({ kind: "l2d", intensity: 0.02, center: [0.1, 0.5, 1], posWS: [0.2, -0.5, 3] });
        expect([l2d.kind, l2d.dirMode, l2d.center]).toEqual(["l2d", 3, [f(f(0.1) + f(0.2)), 0, 4]]);
        expect(l2d.center[0]).not.toBe(0.1 + 0.2);
        expect(grabParams({ kind: "l2d", intensity: 0 }).center).toEqual([0.5, 0.5, 1]);
        expect(grabParams({ kind: "once", intensity: 0, center: [0.1, 0.5, 1], posWS: [0.2, -0.5, 3] } as never).center).toEqual([0.1, 0.5, 1]);
        expect(grabFragment("l2d")).toBe(grabFragment("once"));
    });

    it("keeps the clock as Unity's _Time: x is the clock over 20, y the clock, both single", () => {
        expect(unityTime(1.37)).toEqual({ x: f(f(1.37) / 20), y: f(1.37) });
    });
});

describe("the fragment against the dump, in doubles", () => {
    const fract = (x: number) => x - Math.floor(x);
    const rows = (m: GrabMap, u: number, v: number): number[] => {
        const w = m.pic.w;
        const h = m.pic.h;
        const wrap = (i: number, n: number, mode: number) => (mode === 1 ? Math.min(n - 1, Math.max(0, i)) : mode === 0 ? ((i % n) + n) % n : ((i % (2 * n)) + 2 * n) % (2 * n) < n ? ((i % (2 * n)) + 2 * n) % (2 * n) : 2 * n - 1 - (((i % (2 * n)) + 2 * n) % (2 * n)));
        const sx = u * w - 0.5;
        const sy = v * h - 0.5;
        const [ix, iy] = [Math.floor(sx), Math.floor(sy)];
        const [fx, fy] = [sx - ix, sy - iy];
        const t = (x: number, y: number, c: number) => {
            const yy = wrap(y, h, m.wrap[1]);
            return m.pic.data[4 * ((m.flip ? h - 1 - yy : yy) * w + wrap(x, w, m.wrap[0])) + c] / 255;
        };
        return [0, 1, 2, 3].map((c) => (1 - fx) * (1 - fy) * t(ix, iy, c) + fx * (1 - fy) * t(ix + 1, iy, c) + (1 - fx) * fy * t(ix, iy + 1, c) + fx * fy * t(ix + 1, iy + 1, c));
    };
    const reference = (p: GrabParams, v: { tc0: number[]; color: number[]; tc1: number[]; tc3: number[] }, io: { timeX: number; timeY: number; mask: GrabMap; noise: GrabMap; grab: GrabMap }): number[] => {
        const s = [v.tc1[0] / v.tc1[2], v.tc1[1] / v.tc1[2]];
        const bytes = (c: number[]) => c.map((x) => Math.floor(Math.min(1, Math.max(0, x)) * 255 + 0.5));
        if (p.kind === "simple") {
            const t = rows(io.noise, v.tc0[0], v.tc0[1]);
            const d = [t[3] * t[0] * p.intensity * v.color[3], t[3] * t[1] * p.intensity * v.color[3]];
            return bytes(rows(io.grab, s[0] + d[0], s[1] + d[1]));
        }
        let mask = 1;
        if (p.mask > 0) {
            const q =
                p.polar > 0
                    ? [Math.hypot(v.tc0[0] - 0.5, v.tc0[1] - 0.5) * 2 * p.polarRadius - io.timeY * p.maskSpeed[0] + p.maskST[2], Math.hypot(v.tc0[0] - 0.5, v.tc0[1] - 0.5) * 2 * p.polarRadius - io.timeY * p.maskSpeed[0] + p.maskST[3]]
                    : [v.tc0[0] * p.maskST[0] - io.timeY * p.maskSpeed[0] + p.maskST[2], v.tc0[1] * p.maskST[1] - io.timeY * p.maskSpeed[1] + p.maskST[3]];
            mask = Math.min(1, Math.max(0, p.maskIntensity)) * (rows(io.mask, q[0], q[1])[0] - 1) + 1;
            if (p.showMask > 0) return bytes([mask, mask, mask, 1]);
        }
        const nz = rows(io.noise, v.tc0[0] * p.distST[0] + p.distST[2] + fract(io.timeX * p.noiseSpeed[0]), v.tc0[1] * p.distST[1] + p.distST[3] + fract(io.timeX * p.noiseSpeed[1]));
        if (p.showNoise > 0) return bytes(nz.map((c) => mask * c));
        const moved = [v.tc3[0] / v.tc3[2] - s[0], v.tc3[1] / v.tc3[2] - s[1]];
        const c = [v.tc0[0] - p.centerUV[0], v.tc0[1] - p.centerUV[1]];
        const len = Math.hypot(c[0], c[1]);
        const toward = [(c[0] / len) * (p.invert * 2 - 1) * 0.1, (c[1] / len) * (p.invert * 2 - 1) * 0.1];
        const dir = p.dirMode === 1 || p.dirMode === 2 ? moved : p.dirMode === 3 ? [p.dirUV[0] * -0.1, p.dirUV[1] * -0.1] : p.dirMode === 4 ? toward : [1, 1];
        return bytes(rows(io.grab, s[0] + dir[0] * p.intensity * nz[0] * mask * v.color[0], s[1] + dir[1] * p.intensity * nz[0] * mask * v.color[0]));
    };

    it("agrees with the double-precision reading of the dump to a byte, for both programs, every direction mode and the mask paths", () => {
        const rnd = lcg(11);
        const noise = { pic: picture(8, 8, () => Math.floor(rnd() * 256)), wrap: [0, 0] as [number, number], flip: true };
        const mask = { pic: picture(6, 6, () => Math.floor(rnd() * 256)), wrap: [0, 1] as [number, number], flip: true };
        const grab = { pic: picture(32, 32, (x, y, c) => (c === 3 ? 230 : (x * 7 + y * 3 + c * 40) & 255)), wrap: [1, 1] as [number, number], flip: false };
        const specs: Record<string, unknown>[] = [
            { kind: "simple", intensity: 0.1 },
            { kind: "once", intensity: 0.3, dirMode: 4, mask: 1, maskIntensity: 0.7, noiseSpeed: [1.5, -2.5], distST: [3, 2, 0.1, 0.2], maskST: [1.5, 1, 0.2, 0.1], maskSpeed: [0.3, 0.2] },
            { kind: "once", intensity: 0.5, dirMode: 4, invert: 1 },
            { kind: "once", intensity: 1.5, dirMode: 3, dirUV: [1, 0.5] },
            { kind: "once", intensity: 0.6, dirMode: 1 },
            { kind: "once", intensity: 0.2, dirMode: 4, mask: 1, polar: 1, polarRadius: 1.05, maskSpeed: [0.7, 0] },
            { kind: "once", intensity: 0.2, dirMode: 4, mask: 1, showMask: 1 },
            { kind: "once", intensity: 0.2, dirMode: 4, mask: 1, showNoise: 1 },
        ];
        for (const spec of specs) {
            const p = grabParams(spec as never);
            let worst = 0;
            for (let i = 0; i < 300; i++) {
                const tc1: [number, number, number] = [0.2 + 0.6 * rnd(), 0.2 + 0.6 * rnd(), 1];
                const v = { tc0: [rnd(), rnd()] as [number, number], color: [0.5 + rnd() / 2, 1, 1, 0.5 + rnd() / 2] as [number, number, number, number], tc1, tc3: [tc1[0] + 0.05 * rnd(), tc1[1] - 0.05 * rnd(), 1] as [number, number, number] };
                const io = { timeX: unityTime(1.37).x, timeY: unityTime(1.37).y, mask, noise, grab };
                const got = grabFragmentBytes(p, v, io);
                const want = reference(p, v, io);
                for (let c = 0; c < 4; c++) worst = Math.max(worst, Math.abs(got[c] - want[c]));
            }
            expect(worst, JSON.stringify(spec)).toBeLessThanOrEqual(1);
        }
    });
});

describe("the programs' text", () => {
    it("is one vertex stage and two fragment stages whose statements are the dump's, each operation barrier-wrapped", () => {
        const simple = grabFragment("simple");
        const once = grabFragment("once");
        expect(simple).toContain("vec4 t = mapSample(uDisturTex, uDisturSize, uDisturWrap, true, vTC0);");
        expect(simple).toContain("vec2 a = vec2(B(t.w * t.x), B(t.w * t.y));");
        expect(simple).toContain("vec2 uv = vec2(B(B(a.x * vColor.w) + s.x), B(B(a.y * vColor.w) + s.y));");
        expect(once).toContain("vec2 dUV = vec2(B(uDirUV.x * -0.100000001), B(uDirUV.y * -0.100000001));");
        expect(once).toContain("float inv = B(B(uInvert * 2.0) + -1.0);");
        expect(once).toContain("float il = exactInverseSqrt(l2);");
        expect(once).toContain("vec2 uv = vec2(B(B(dd.x * vColor.x) + s.x), B(B(dd.y * vColor.x) + s.y));");
        expect(once.indexOf("#define sqrt exactSqrt")).toBeGreaterThan(once.indexOf("uvec2 square48"));
        for (const src of [simple, once]) {
            expect(src.startsWith("#version 300 es")).toBe(true);
            expect(src).toContain("texelFetch(s, ivec2(xx, yy), 0)");
            expect(src).not.toMatch(/texture\(/);
            expect(src).toContain("mapSample(uGrab, uGrabSize, ivec2(1, 1), false, uv)");
        }
        expect(GRAB_VERT).toContain("vTC1 = vec4(h.zz + h.xy, 0.0, clip.w);");
        expect(GRAB_VERT).toContain("vTC3 = vec4(g.zz + g.xy, 0.0, moved.w);");
        expect(GRAB_VERT).toContain("vColor = vec4(aColor.rgb * uTint, aColor.a * uAlpha);");
    });
});

describe("the copy of the target a grab draw samples", () => {
    const fake = (version = 2, size = { width: 64, height: 32 }) => {
        const calls: string[] = [];
        const framebuffer = { current: size as { width: number; height: number } | null };
        const gl = {
            TEXTURE_2D: 3553,
            drawingBufferWidth: 100,
            drawingBufferHeight: 50,
            copyTexSubImage2D: (...a: number[]) => calls.push(`copy ${a.join(",")}`),
        };
        const prerender: { prerender(): void }[] = [];
        const renderer = { context: { webGLVersion: version }, framebuffer, gl, batch: { flush: () => calls.push("flush") }, texture: { bind: (_b: unknown, unit: number) => calls.push(`bind ${unit}`) }, runners: { prerender: { add: (o: { prerender(): void }) => prerender.push(o) } } };
        return { renderer: renderer as unknown as PIXI.Renderer, calls, framebuffer, prerender };
    };

    it("is taken before the draw and read from the framebuffer bound now, at its own size, the scissor and mask of the draw leaving it whole", () => {
        const r = fake();
        const held = grabCopy(r.renderer, false);
        expect(held && [held.w, held.h]).toEqual([64, 32]);
        expect(r.calls).toEqual(["flush", "bind 0", "copy 3553,0,0,0,0,0,64,32"]);
        r.framebuffer.current = null;
        const screen = grabCopy(r.renderer, false);
        expect(screen && [screen.w, screen.h]).toEqual([100, 50]);
        expect(screen?.texture).not.toBe(held?.texture);
    });

    it("is taken again for each draw of a plain GrabPass and once a frame for GrabPassOnce, a frame being a camera frame the scene begins", () => {
        const r = fake();
        const before = { ...grabCounters };
        grabBeginFrame(r.renderer);
        grabCopy(r.renderer, true);
        grabCopy(r.renderer, true);
        grabCopy(r.renderer, false);
        grabCopy(r.renderer, false);
        expect(r.calls.filter((c) => c.startsWith("copy"))).toHaveLength(3);
        grabBeginFrame(r.renderer);
        grabCopy(r.renderer, true);
        grabCopy(r.renderer, true);
        expect(r.calls.filter((c) => c.startsWith("copy"))).toHaveLength(4);
        expect([grabCounters.copies - before.copies, grabCounters.reused - before.reused]).toEqual([4, 2]);
    });

    it("counts a frame per render for a host that never begins one", () => {
        const r = fake();
        grabCopy(r.renderer, true);
        for (const o of r.prerender) o.prerender();
        grabCopy(r.renderer, true);
        for (const o of r.prerender) o.prerender();
        grabBeginFrame(r.renderer);
        for (const o of r.prerender) o.prerender();
        grabCopy(r.renderer, true);
        grabCopy(r.renderer, true);
        expect(r.calls.filter((c) => c.startsWith("copy"))).toHaveLength(3);
    });

    it("draws nothing on a WebGL1 context, which has no texelFetch", () => {
        const r = fake(1);
        const before = grabCounters.skipped;
        expect(grabCopy(r.renderer, false)).toBeNull();
        expect(r.calls).toEqual([]);
        expect(grabCounters.skipped).toBe(before + 1);
    });

    it("keeps GrabPassOnce's named texture apart from the per-draw one: a plain copy between two once draws leaves what the second reuses", () => {
        const r = fake();
        grabBeginFrame(r.renderer);
        const first = grabCopy(r.renderer, true);
        const plain = grabCopy(r.renderer, false);
        r.framebuffer.current = { width: 128, height: 64 };
        const again = grabCopy(r.renderer, true);
        expect(again).toBe(first);
        expect(plain?.texture).not.toBe(first?.texture);
        expect(first?.texture.baseTexture.destroyed).toBe(false);
        expect(grabHeld(r.renderer)).toBe(2);
    });

    it("frees both textures when the scene lets its renderer go, and makes them again on the next copy", () => {
        const r = fake();
        const plain = grabCopy(r.renderer, false);
        const named = grabCopy(r.renderer, true);
        const bases = [plain?.texture.baseTexture, named?.texture.baseTexture];
        grabRelease(r.renderer);
        expect([...bases.map((b) => b?.destroyed), grabHeld(r.renderer)]).toEqual([true, true, 0]);
        const next = grabCopy(r.renderer, true);
        expect(next?.texture).not.toBe(named?.texture);
        expect(grabHeld(r.renderer)).toBe(1);
        grabRelease(r.renderer);
        grabRelease(fake().renderer);
    });

    it("is made again at the size of a resized target", () => {
        const r = fake();
        const small = grabCopy(r.renderer, false);
        r.framebuffer.current = { width: 128, height: 64 };
        const big = grabCopy(r.renderer, false);
        expect([big?.w, big?.h]).toEqual([128, 64]);
        expect(big?.texture).not.toBe(small?.texture);
    });

    it("hands the draw its copy and size, and a GrabMesh takes it before the mesh draws", () => {
        const r = fake();
        const shader = PIXI.Shader.from(GRAB_VERT, grabFragment("simple"), { uGrab: PIXI.Texture.WHITE, uGrabSize: [1, 1] });
        expect(grabBeforeDraw(r.renderer, shader, false)).toBe(true);
        expect(shader.uniforms.uGrabSize).toEqual([64, 32]);
        const order: string[] = [];
        const draw = vi.spyOn(PIXI.Mesh.prototype as unknown as { _render(r: unknown): void }, "_render").mockImplementation(() => order.push("draw"));
        const mesh = new GrabMesh(new PIXI.Geometry(), shader, false);
        r.calls.length = 0;
        (mesh as unknown as { _render(r: PIXI.Renderer): void })._render(r.renderer);
        expect(r.calls.at(-1)).toBe("copy 3553,0,0,0,0,0,64,32");
        expect(order).toEqual(["draw"]);
        const gl1 = fake(1);
        order.length = 0;
        (mesh as unknown as { _render(r: PIXI.Renderer): void })._render(gl1.renderer);
        expect(order).toEqual([]);
        draw.mockRestore();
    });

    it("feeds the program the clock as _Time", () => {
        const shader = PIXI.Shader.from(GRAB_VERT, grabFragment("once"), { uTimeX: 0, uTimeY: 0 });
        setGrabTime(shader, 1.37);
        expect([shader.uniforms.uTimeX, shader.uniforms.uTimeY]).toEqual([f(f(1.37) / 20), f(1.37)]);
    });
});
