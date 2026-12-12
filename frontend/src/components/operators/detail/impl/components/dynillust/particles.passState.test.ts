import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

const PASS = { srcRGB: 5, dstRGB: 10, srcA: 1, dstA: 10, opRGB: 0, opA: 0, colorMask: 14 };
const MESH = { pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
const SYSTEM = {
    blend: "normal",
    tex: 0,
    renderMode: "mesh",
    mesh: MESH,
    duration: 2,
    looping: true,
    maxParticles: 8,
    lifetime: { mode: "const", v: 1 },
    startSize: { mode: "const", v: 20 },
    startSpeed: { mode: "const", v: 10 },
    emission: { enabled: true, rate: { mode: "const", v: 5 }, bursts: [] },
    pos: [0, 0],
    shape: { type: "circle", radius: 10, arcDeg: 360, radiusThickness: 1 },
};

type Shaded = PIXI.Container & { shader?: { uniforms: Record<string, unknown> }; children: Shaded[] };
const outs = (box: PIXI.Container): unknown[] => {
    const seen: unknown[] = [];
    const walk = (o: Shaded) => {
        if (o.shader && "uPassOut" in o.shader.uniforms) seen.push(o.shader.uniforms.uPassOut);
        o.children.forEach(walk);
    };
    walk(box as Shaded);
    return [...new Set(seen)];
};

async function containers(systems: object[]) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: { container: PIXI.Container }[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const loaded = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        for (let i = 0; i < 20; i++) loaded?.update(0.1);
        return (w.__psRegs[0]?.emitters ?? []).map((e) => e.container);
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

describe("a system's pass reaches its container on the story path only", () => {
    it("wraps a story system that carries a pass", async () => {
        const [box] = await containers([{ ...SYSTEM, storyExact: true, pass: PASS }]);
        expect(box).toBeDefined();
        expect(box.render).not.toBe(PIXI.Container.prototype.render);
    });

    it("leaves a story system with no pass, and an operator system with one, on the stock render", async () => {
        const [plain, operator] = await containers([
            { ...SYSTEM, storyExact: true },
            { ...SYSTEM, pass: PASS },
        ]);
        expect(plain.render).toBe(PIXI.Container.prototype.render);
        expect(operator.render).toBe(PIXI.Container.prototype.render);
    });
});

describe("a story program writes the client's straight colour and alpha only when its system's pass is applied", () => {
    it("flags the mesh program of a story system with a pass and no other", async () => {
        const [withPass, plain, operator] = await containers([
            { ...SYSTEM, storyExact: true, pass: PASS },
            { ...SYSTEM, storyExact: true },
            { ...SYSTEM, pass: PASS },
        ]);
        expect(outs(withPass)).toEqual([1]);
        expect(outs(plain)).toEqual([0]);
        expect(outs(operator)).toEqual([]);
    });

    it("leaves a pass the context cannot draw with on the premultiplied output", async () => {
        const [box] = await containers([{ ...SYSTEM, storyExact: true, pass: { ...PASS, srcRGB: 99 } }]);
        expect(outs(box)).toEqual([0]);
    });
});

describe("a trail draws with its own material's pass on the story path and the head's when it has none", () => {
    const TRAIL_PASS = { srcRGB: 1, dstRGB: 1, srcA: 0, dstA: 10, opRGB: 0, opA: 0, colorMask: 15 };
    const TRAIL = { blend: "additive", ratio: 1, lifetime: 1, minVertexDistance: 0.5, dieWithParticles: true, worldSpace: false, mode: "ribbon", tint: [1, 1, 1, 1], tex: 0 };
    const HEAD = { ...SYSTEM, renderMode: "billboard", mesh: undefined };
    const plainLayers = (box: PIXI.Container) => box.children.filter((c) => c.constructor === PIXI.Container) as PIXI.Container[];
    const wrapped = (c: PIXI.Container) => c.render !== PIXI.Container.prototype.render;
    const trailOuts = (box: PIXI.Container) => outs(plainLayers(box)[0]);

    it("wraps the trail layer with the trail pass and flags its program", async () => {
        const [box] = await containers([{ ...HEAD, storyExact: true, pass: PASS, trail: { ...TRAIL, pass: TRAIL_PASS } }]);
        expect(plainLayers(box)).toHaveLength(1);
        expect(wrapped(box)).toBe(true);
        expect(wrapped(plainLayers(box)[0])).toBe(true);
        expect(trailOuts(box)).toEqual([1]);
    });

    it("leaves the trail layer to the head's wrap when the trail has no pass of its own", async () => {
        const [box] = await containers([{ ...HEAD, storyExact: true, pass: PASS, trail: TRAIL }]);
        expect(wrapped(box)).toBe(true);
        expect(wrapped(plainLayers(box)[0])).toBe(false);
        expect(trailOuts(box)).toEqual([1]);
    });

    it("draws a trail pass on a system whose head carries none", async () => {
        const [box] = await containers([{ ...HEAD, storyExact: true, trail: { ...TRAIL, pass: TRAIL_PASS } }]);
        expect(wrapped(box)).toBe(false);
        expect(wrapped(plainLayers(box)[0])).toBe(true);
        expect(trailOuts(box)).toEqual([1]);
    });

    it("ignores a trail pass on an operator system and on a pass the context cannot draw", async () => {
        const [operator, undrawable] = await containers([
            { ...HEAD, trail: { ...TRAIL, pass: TRAIL_PASS } },
            { ...HEAD, storyExact: true, trail: { ...TRAIL, pass: { ...TRAIL_PASS, srcRGB: 99 } } },
        ]);
        expect(wrapped(plainLayers(operator)[0])).toBe(false);
        expect(trailOuts(operator)).toEqual([0]);
        expect(trailOuts(undrawable)).toEqual([0]);
    });
});
