import type { IRenderingContext, Mesh, Shader, Sprite } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UiDoc, UiMaterial, UiNode } from "#/lib/story/uiPrefab";
import fixture from "./uiParticleHeads.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const PIXI = await import("pixi.js");
const { UiPrefabRig, programBlend } = await import("./uiPrefabRig");
const { UI_ALPHA_BLEND_FRAG, UI_PROGRAM_VERT } = await import("./uiShaders");
const { storyNeedCounters } = await import("./storyNeeds");
const { additiveOverPage } = await import("./effectStage");

afterEach(() => vi.unstubAllGlobals());

const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const STAGE = (x: number, y: number): [number, number] => [x + 640, 360 - y];
const TINT: [number, number, number, number] = [0.41099998354911804, 0.41099998354911804, 0.41099998354911804, 1];

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

function head(name: string, blend: string, storyNeeds: string[]) {
    return {
        name,
        blend,
        renderMode: "billboard",
        tex: 0,
        duration: 5,
        looping: true,
        maxParticles: 4,
        lifetime: { mode: "const", v: 50 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: 0.6 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        uiNode: 2,
        storyNeeds,
    };
}

function material(blend: [number, number]): UiMaterial {
    return { name: "glow", shader: "Torappu/UI/AlphaBlend", blend, floats: {}, colors: { _TintColor: TINT }, textures: { _MainTex: { tex: 0, st: [1, 1, 0, 0], default: "white" } }, keywords: [] } as UiMaterial;
}

async function rigWith(systems: unknown[], materials: Record<string, UiMaterial> = {}) {
    const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], textureWrap: [1], textureSampler: [[1, 1, 1]], skeletonScale: 0.01, systems });
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    const blobs: Promise<string>[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b.text())}`, revokeObjectURL: () => {} }));
    vi.stubGlobal("fetch", async (u: string) => {
        if (String(u).endsWith(".png")) return new Response(new Blob([new Uint8Array([0])]));
        return new Response(String(u).startsWith("blob:") ? await blobs[Number(String(u).slice(5)) - 1] : set);
    });
    vi.stubGlobal("Image", function Image() {
        const img = Object.assign(document.createElement("canvas"), { width: 4, height: 4 });
        Object.defineProperty(img, "src", { set: () => queueMicrotask(() => img.onload?.(new Event("load"))) });
        return img;
    });
    const doc = {
        version: 1,
        name: "kv",
        reference: [1280, 720],
        textures: ["h.png"],
        textureWrap: [[1, 1]],
        nodes: [node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: systems.map((s) => (s as { name: string }).name), materials } }), node("sys", 1)],
        clips: [],
        entries: [],
        unhonoured: {},
    } as unknown as UiDoc;
    const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
    for (let i = 0; i < 4; i++) rig.pose(null, 0, VIEW, STAGE, i / 60);
    return rig;
}

type Rig = Awaited<ReturnType<typeof rigWith>>;
const sprites = (rig: Rig): Sprite[][] => (rig.emitters[0].running?.foreground.children ?? []).flatMap((c) => ("children" in c && !(c as Mesh<Shader>).shader ? [(c as unknown as { children: unknown[] }).children.filter((k): k is Sprite => k instanceof PIXI.Sprite && k.visible)] : []));
const shaded = (rig: Rig): Mesh<Shader>[] => (rig.emitters[0].running?.foreground.children ?? []).filter((k) => (k as Mesh<Shader>).shader?.uniforms?.uVertexColor !== undefined) as Mesh<Shader>[];

/** The blend factors PIXI's state system writes for a mode, read through a context that names its constants, after the reader's stage override. */
function factors(mode: number): string[] {
    const gl = new Proxy({}, { get: (_, k) => (typeof k === "string" && /^[A-Z_]+$/.test(k) ? k : () => {}) }) as unknown as WebGLRenderingContext;
    const state = new PIXI.StateSystem();
    state.contextChange(gl as unknown as IRenderingContext);
    additiveOverPage({ gl, state }, "");
    return (state as unknown as { blendModes: string[][] }).blendModes[mode];
}

describe("a UI particle head on Torappu/UI/AlphaBlend", () => {
    it("draws a neutral-tint head as the plain sprite in its material's blend: SrcAlpha, One for _DstBlend One and SrcAlpha, OneMinusSrcAlpha for OneMinusSrcAlpha, over the straight texture", async () => {
        const rig = await rigWith([head("lit", "additive", ["stepAge", "uiHeadBlend"]), head("flat", "normal", ["stepAge", "uiHeadBlend"])]);
        const [lit, flat] = sprites(rig);
        expect(lit.length).toBe(3);
        expect(flat.length).toBe(3);
        for (const [list, mode, want] of [
            [lit, PIXI.BLEND_MODES.ADD, ["SRC_ALPHA", "ONE", "ZERO", "ONE"]],
            [flat, PIXI.BLEND_MODES.NORMAL, ["SRC_ALPHA", "ONE_MINUS_SRC_ALPHA", "ONE", "ONE_MINUS_SRC_ALPHA"]],
        ] as const) {
            for (const s of list) {
                expect(s.blendMode).toBe(mode);
                expect(s.texture.baseTexture.alphaMode).toBe(PIXI.ALPHA_MODES.NPM);
                expect(s.pluginName).toBe("batch");
                const drawn = PIXI.utils.premultiplyBlendMode[s.texture.baseTexture.alphaMode][s.blendMode];
                expect(factors(drawn)).toEqual(want);
                expect([((s.tint as number) >> 16) & 255, ((s.tint as number) >> 8) & 255, (s.tint as number) & 255, Math.round(s.alpha * 255)]).toEqual([204, 102, 51, 153]);
            }
        }
        expect(shaded(rig)).toEqual([]);
        rig.destroy();
    });

    it("draws a tinted head through the port of its program with its own tint in the vertex stage, writing the colour straight for the material's SrcAlpha blend", async () => {
        for (const [blend, mode, want] of [
            [[5, 1], PIXI.BLEND_MODES.ADD_NPM, ["SRC_ALPHA", "ONE", "ZERO", "ONE"]],
            [[5, 10], PIXI.BLEND_MODES.NORMAL_NPM, ["SRC_ALPHA", "ONE_MINUS_SRC_ALPHA", "ONE", "ONE_MINUS_SRC_ALPHA"]],
        ] as const) {
            const m = material([...blend]);
            const rig = await rigWith([{ ...head("glow", blend[1] === 1 ? "additive" : "normal", ["stepAge"]), displayTex: true }], { 0: m });
            const [mesh] = shaded(rig);
            expect(mesh.visible).toBe(true);
            expect(mesh.size).toBe(18);
            expect(mesh.blendMode).toBe(mode);
            expect(programBlend(m)).toBe(mode);
            expect(factors(mesh.blendMode)).toEqual(want);
            expect(mesh.shader.program.fragmentSrc).toContain("vec4 c = texture2D(uMain, vUV) * vColor;");
            expect(mesh.shader.program.vertexSrc).toContain("vColor = aColor * uVertexColor;");
            const u = mesh.shader.uniforms;
            expect([...u.uVertexColor]).toEqual(TINT);
            expect(u.uSrcAlpha).toBeUndefined();
            expect(u.uMain.baseTexture.alphaMode).toBe(PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA);
            expect(u.uMain.baseTexture.mipmap).toBe(PIXI.MIPMAP_MODES.OFF);
            const colour = [...(mesh.geometry.getBuffer("aVertexPosition").data as unknown as Float32Array).slice(4, 8)];
            expect(colour).toEqual([204, 102, 51, 153].map((b) => Math.fround(b / 255)));
            rig.destroy();
        }
    });

    it("blends every ported program's straight colour on its SrcAlpha source, a One source as written, and the default material on UI/Default's own premultiplied pass", () => {
        for (const shader of ["Torappu/UI/UI-Fx-Common", "Torappu/UI/Disturb/DisturbDissolve-CustomDirection", "Torappu/UI/AlphaBlend"]) {
            const m = { ...material([5, 1]), shader } as UiMaterial;
            expect(programBlend(m)).toBe(PIXI.BLEND_MODES.ADD_NPM);
            expect(programBlend({ ...m, blend: [5, 10] })).toBe(PIXI.BLEND_MODES.NORMAL_NPM);
            expect(programBlend({ ...m, blend: [1, 10] })).toBe(PIXI.BLEND_MODES.NORMAL);
            expect(programBlend({ ...m, blend: [1, 1] })).toBe(PIXI.BLEND_MODES.ADD);
        }
        expect(programBlend(null)).toBe(PIXI.BLEND_MODES.NORMAL);
        expect(factors(PIXI.BLEND_MODES.NORMAL)).toEqual(["ONE", "ONE_MINUS_SRC_ALPHA"]);
    });

    it("stores the client program's colour bytes on every fixture row, through the port and, at the neutral tint, through the plain batch", () => {
        expect(UI_PROGRAM_VERT).toContain("vColor = aColor * uVertexColor;");
        expect(UI_ALPHA_BLEND_FRAG).toContain("vec4 c = texture2D(uMain, vUV) * vColor;");
        expect(UI_ALPHA_BLEND_FRAG).toContain("float a = c.w * clipStep();");
        expect(UI_ALPHA_BLEND_FRAG).toContain("if (a - 0.001 < 0.0) discard;");
        expect(UI_ALPHA_BLEND_FRAG).toContain("gl_FragColor = clamp(vec4(c.xyz + c.xyz, a), 0.0, 1.0);");
        expect(PIXI.BatchRenderer.defaultFragmentTemplate).toContain("gl_FragColor = color * vColor;");
        const f = Math.fround;
        const u8 = (b: number) => f(b / 255);
        const unit = (v: number) => Math.min(1, Math.max(0, v));
        const store = (v: number) => Math.round(unit(v) * 255);
        const over = (src: number[], k: number, d: number[], add: boolean) => src.map((s, i) => f(f(s * k) + (add ? d[i] : f(d[i] * f(1 - k))))).map(store);
        let plain = 0;
        for (const row of fixture.rows) {
            const [tex, vc, d] = [row.tex.map(u8), row.vertex.map(u8), row.dst.map(u8)];
            const add = row.blend === "additive";
            const c = tex.map((x, i) => f(x * f(vc[i] * f(row.tint[i]))));
            const a = f(c[3] * 1);
            const port =
                f(a - f(0.001)) < 0
                    ? row.dst.slice(0, 3)
                    : over(
                          [0, 1, 2].map((i) => unit(f(c[i] + c[i]))),
                          unit(a),
                          d,
                          add,
                      );
            expect(port, JSON.stringify(row)).toEqual(row.rgb);
            if (row.tint.join() !== "0.5,0.5,0.5,1") continue;
            const out = tex.map((x, i) => f(x * f(vc[i] * 1)));
            expect(over(out.slice(0, 3), out[3], d, add), JSON.stringify(row)).toEqual(row.rgb);
            plain++;
        }
        expect(fixture.rows.length).toBe(200);
        expect(plain).toBe(40);
        expect(fixture.rows.filter((r) => !r.kept).length).toBe(60);
    });

    it("holds a head on another program, or a sprite-program head it does not draw exactly: no particle is drawn and the need is counted", async () => {
        for (const need of ["uiHeadProgram", "uiAlphaBlend"]) {
            const was = storyNeedCounters.byNeed[need] ?? 0;
            const rig = await rigWith([{ ...head("held", "normal", ["stepAge", need]), uiHeadProgram: "Torappu/UI/Disturb(CustomData)" }]);
            expect(storyNeedCounters.byNeed[need]).toBe(was + 1);
            expect(sprites(rig).flat()).toEqual([]);
            expect(rig.emitters[0].running?.probe().map((p) => p.live)).toEqual([0]);
            rig.destroy();
        }
    });
});
