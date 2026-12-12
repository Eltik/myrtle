import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

const head = (extra: Sys): Sys => ({
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 2,
    looping: true,
    maxParticles: 4,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: 0.6 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
    ...extra,
});
const exact = (extra: Sys = {}): Sys => head({ storyExact: true, exactST: true, mainST: [0.5, 0.5, 0.25, 0.25], ...extra });
const mesh = { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] };

async function bornAll(systems: Sys[], sampler: number[][], authored = true): Promise<AnyE[]> {
    const data = { textureCount: sampler.length, textures: sampler.map((_, i) => `${i}.png`), textureWrap: sampler.map((s) => s[1]), ...(authored ? { textureSampler: sampler } : {}), skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        loaded?.update(1 / 30);
        return w.__psRegs[0]?.emitters ?? [];
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}
const born = async (sys: Sys, sampler: number[][] = [[1, 0, 0]], authored = true): Promise<AnyE> => (await bornAll([sys], sampler, authored))[0] ?? {};

const WRAPS: [number, number][] = [
    [0, PIXI.WRAP_MODES.REPEAT],
    [1, PIXI.WRAP_MODES.CLAMP],
    [2, PIXI.WRAP_MODES.MIRRORED_REPEAT],
];

describe("the sampler state of a story head's base texture", () => {
    it("an exactST head's base takes the authored wrap, Repeat, Clamp or Mirror, with or without a sheet", async () => {
        for (const [unity, wrap] of WRAPS) {
            const plain = await born(exact(), [[1, unity, unity]]);
            expect(plain.texture.baseTexture.wrapMode, `wrap ${unity}`).toBe(wrap);
            const sheet = await born(exact({ sheet: { tilesX: 2, tilesY: 2 } }), [[1, unity, unity]]);
            expect(sheet.frames.length).toBe(4);
            for (const frame of sheet.frames) expect(frame.baseTexture.wrapMode, `sheet wrap ${unity}`).toBe(wrap);
            expect(sheet.frames[0].baseTexture).toBe(sheet.frames[3].baseTexture);
        }
    });

    it("two textures of one file keep their own wraps, a Repeat one beside a Mirror one", async () => {
        const [a, b] = await bornAll(
            [exact(), exact({ tex: 1 })],
            [
                [1, 0, 0],
                [1, 2, 2],
            ],
        );
        expect(a.texture.baseTexture.wrapMode).toBe(PIXI.WRAP_MODES.REPEAT);
        expect(b.texture.baseTexture.wrapMode).toBe(PIXI.WRAP_MODES.MIRRORED_REPEAT);
        expect(a.texture.baseTexture).not.toBe(b.texture.baseTexture);
        const [c, d] = await bornAll(
            [exact(), exact({ tex: 1 })],
            [
                [1, 1, 1],
                [1, 0, 0],
            ],
        );
        expect(c.texture.baseTexture.wrapMode).toBe(PIXI.WRAP_MODES.CLAMP);
        expect(d.texture.baseTexture.wrapMode).toBe(PIXI.WRAP_MODES.REPEAT);
    });

    it("the base has mipmaps off whatever the wrap, and a story mesh and a story stretched head share that state", async () => {
        const stretched = { renderMode: "stretch", stretchHead: true, stretch: { lengthScale: 2, velocityScale: 0, cameraVelocityScale: 0, unit: 100 } };
        for (const [unity] of WRAPS) {
            for (const sys of [exact(), exact(stretched), exact({ sheet: { tilesX: 2, tilesY: 2 } }), head({ storyExact: true, renderMode: "mesh", mesh })]) {
                const e = await born(sys, [[1, unity, unity]]);
                expect(e.texture.baseTexture.mipmap, `${sys.renderMode} ${unity}`).toBe(PIXI.MIPMAP_MODES.OFF);
            }
        }
    });

    it("the scale mode is nearest for a Point texture and linear for Bilinear and Trilinear", async () => {
        for (const [filter, mode] of [
            [0, PIXI.SCALE_MODES.NEAREST],
            [1, PIXI.SCALE_MODES.LINEAR],
            [2, PIXI.SCALE_MODES.LINEAR],
        ] as const) {
            const e = await born(exact(), [[filter, 0, 0]]);
            expect(e.texture.baseTexture.scaleMode, `filter ${filter}`).toBe(mode);
        }
    });

    it("an operator head's base keeps what the shared route gives, the default wrap, mipmap and scale mode, whatever the wrap and filter say", async () => {
        for (const [unity] of WRAPS) {
            for (const filter of [0, 1]) {
                for (const sys of [head({}), head({ renderMode: "mesh", mesh })]) {
                    for (const authored of [true, false]) {
                        const base = (await born(sys, [[filter, unity, unity]], authored)).texture.baseTexture;
                        const at = `${sys.renderMode} wrap ${unity} filter ${filter} ${authored}`;
                        expect(base.wrapMode, at).toBe(PIXI.WRAP_MODES.CLAMP);
                        expect(base.mipmap, at).toBe(PIXI.MIPMAP_MODES.POW2);
                        expect(base.scaleMode, at).toBe(PIXI.SCALE_MODES.LINEAR);
                    }
                }
            }
        }
    });
});

const tween = (more: Sys = {}): Sys => ({
    kind: "uvTween",
    mainTex: 0,
    mainST: [1, 1, 0, 0],
    ramTex: null,
    ramST: [1, 1, 0, 0],
    disturbTex: null,
    disturbST: [1, 1, 0, 0],
    weightTex: null,
    weightST: [1, 1, 0, 0],
    dissolveTex: 1,
    dissolveST: [1, 1, 0, 0],
    mainColor: [0.5, 0.5, 0.5, 0.5],
    mainColorCurve: null,
    opacity: 1,
    borderWidth: 1,
    amount: 0,
    intensityU: 0,
    intensityV: 0,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 1,
    mainSpeed: [0, 0],
    uvRot: [0, 0, 0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
    ...more,
});
const trailed = (ram: Sys, extra: Sys = {}): Sys => head({ storyExact: true, renderMode: "none", trail: { mode: "perParticle", blend: "additive", ratio: 1, lifetime: 1, minVertexDistance: 1, dieWithParticles: true, worldSpace: false, tex: null, ram }, ...extra });
const FRACT = "    if (uFractUV > 0.5) {\n        mUV = vec2(fract(mUV.x), 1.0 - fract(1.0 - mUV.y));\n        dsUV = vec2(fract(dsUV.x), 1.0 - fract(1.0 - dsUV.y));\n    }\n    mUV.y = clamp(mUV.y, uMainVLim.x, uMainVLim.y);";

describe("the uvTween slots of a story system", () => {
    it("a story head samples both slots through each texture's own wrap and takes the program's fract before the clamp-along-V test", async () => {
        for (const [unity, wrap] of WRAPS) {
            for (const [other, otherWrap] of WRAPS) {
                const e = await born(head({ storyExact: true, ram: tween() }), [
                    [1, unity, unity],
                    [1, other, other],
                ]);
                const u = e.mesh.shader.uniforms;
                expect(u.uMainTex.baseTexture.wrapMode, `main ${unity}`).toBe(wrap);
                expect(u.uDissolveTex.baseTexture.wrapMode, `dissolve ${other}`).toBe(otherWrap);
                expect(u.uFractUV).toBe(1);
                expect(e.mesh.shader.program.fragmentSrc as string).toContain(FRACT);
            }
        }
    });

    it("a story Ram head of another kind takes no fract", async () => {
        for (const kind of ["dissolve", "disturb", "anchor", "origin"]) {
            const e = await born(head({ storyExact: true, ram: tween({ kind }) }), [
                [1, 1, 1],
                [1, 1, 1],
            ]);
            expect(e.mesh.shader.uniforms.uFractUV, kind).toBe(0);
            expect(e.mesh.shader.uniforms.uMainTex.baseTexture.wrapMode, kind).toBe(PIXI.WRAP_MODES.CLAMP);
        }
    });

    it("a texture that clamps along V only keeps its half-texel V limit on a uvTween slot", async () => {
        const e = await born(head({ storyExact: true, ram: tween() }), [
            [1, 0, 1],
            [1, 0, 0],
        ]);
        expect([...e.mesh.shader.uniforms.uMainVLim]).toEqual([0.125, 0.875]);
        expect(e.mesh.shader.uniforms.uMainTex.baseTexture.wrapMode).toBe(PIXI.WRAP_MODES.REPEAT);
        expect(e.mesh.shader.uniforms.uDissolveVLim[0]).toBeLessThan(-1);
    });

    it("a headless system's head and another system's uvTween trail on one clamped texture leave it clamped in either order", async () => {
        for (const order of [0, 1]) {
            const both = [head({ storyExact: true, renderMode: "none", tex: 0 }), trailed(tween({ dissolveTex: null }))];
            const emitters = await bornAll(order ? both.reverse() : both, [[1, 1, 1]]);
            const trail = emitters.find((e) => e.trailRam)?.trailRam.shader.uniforms;
            expect(trail.uMainTex.baseTexture.wrapMode, `order ${order}`).toBe(PIXI.WRAP_MODES.CLAMP);
            expect(trail.uFractUV, `order ${order}`).toBe(1);
        }
    });

    it("an operator uvTween head still samples through a forced Repeat and keeps the program it had", async () => {
        for (const [unity] of WRAPS) {
            const e = await born(head({ ram: tween() }), [
                [1, unity, unity],
                [1, unity, unity],
            ]);
            const u = e.mesh.shader.uniforms;
            expect(u.uMainTex.baseTexture.wrapMode, `wrap ${unity}`).toBe(PIXI.WRAP_MODES.REPEAT);
            expect(u.uDissolveTex.baseTexture.wrapMode, `wrap ${unity}`).toBe(PIXI.WRAP_MODES.REPEAT);
            expect(u.uFractUV).toBeUndefined();
            expect(e.mesh.shader.program.fragmentSrc as string).not.toContain("uFractUV");
        }
    });
});
