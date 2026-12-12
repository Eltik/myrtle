import { describe, expect, it, vi } from "vitest";
import { ClipPlayer, type NodePose, type UiDoc, type UiGraphic, type UiMaterial, type UiNode } from "#/lib/story/uiPrefab";
import { storyNeedCounters } from "./storyNeeds";
import { color32, culledByClip, drawable, graphicNeed, laneRow, mainTextureOf, materialNeed, PROGRAM_READS, particleMaterialDrawable, programBlend, UiPrefabRig, uploadBottomUp } from "./uiPrefabRig";

const DISTURB_CUSTOM = "Torappu/UI/Disturb(CustomData)";
const ADVANCE = "Torappu/UI/BlendMode/AdvanceUnityBlend";

const { baseTextures, destroyed, skeletonDraws } = vi.hoisted(() => ({
    baseTextures: [] as { img: unknown; opts: { wrapMode: number; resourceOptions?: { createBitmap?: boolean } }; resource: { upload: () => boolean }; upload: () => boolean }[],
    destroyed: [] as string[],
    skeletonDraws: [] as { mesh: { visible: boolean }; page: unknown }[],
}));

vi.mock("./uiPrefabSkeleton", () => ({
    UiSkeletonDraw: {
        load: async (spec: unknown, _base: string, page: unknown) => {
            const draw = { spec, page, mesh: { visible: true }, clock: { seconds: 0, step: () => {} }, pose: () => {}, draw: () => {}, destroy: () => {} };
            skeletonDraws.push(draw);
            return draw;
        },
    },
}));

vi.mock("pixi.js", () => {
    class Buffer {
        _updateID = 0;
        constructor(readonly data: Float32Array) {}
        update() {
            this._updateID++;
        }
    }
    class Geometry {
        private readonly attrs = new Map<string, unknown>();
        addAttribute(name: string, b: unknown) {
            this.attrs.set(name, b);
            return this;
        }
        index: unknown;
        addIndex(i: unknown) {
            this.index = i;
            return this;
        }
        getBuffer(name: string) {
            return this.attrs.get(name);
        }
    }
    class Mesh {
        visible = true;
        blendMode = 0;
        constructor(
            readonly geometry: unknown,
            readonly shader: { uniforms: Record<string, unknown> },
        ) {}
    }
    class Container {
        children: unknown[] = [];
        addChild(c: unknown) {
            this.children.push(c);
        }
        destroy() {
            destroyed.push("container");
        }
    }
    class BaseTexture {
        readonly upload = () => true;
        readonly resource = { upload: this.upload };
        constructor(
            readonly img: unknown,
            readonly opts: { wrapMode: number },
        ) {
            baseTextures.push(this);
        }
        destroy() {
            destroyed.push("texture");
        }
    }
    class Texture {
        static WHITE = { white: true };
        static EMPTY = { empty: true };
        constructor(readonly baseTexture: unknown) {}
    }
    const Shader = { from: (vertexSrc: string, fragmentSrc: string, uniforms: Record<string, unknown>) => ({ uniforms, vertexSrc, fragmentSrc }) };
    return { Buffer, Geometry, Mesh, Container, Shader, Texture, BaseTexture, WRAP_MODES: { REPEAT: 0, CLAMP: 1, MIRRORED_REPEAT: 2 }, ALPHA_MODES: { NO_PREMULTIPLIED_ALPHA: 0 }, MIPMAP_MODES: { OFF: 0 }, BLEND_MODES: { NORMAL: 0, ADD: 1, NORMAL_NPM: 2, ADD_NPM: 3, SCREEN_NPM: 4 } };
});

/** A material on `shader` carrying every value its program reads. */
const mat = (shader: string, blend: [number, number] | null = [5, 10], keywords?: string[]): UiMaterial => {
    const reads = PROGRAM_READS[shader] ?? { floats: [], colors: [], textures: [] };
    return {
        name: "m",
        shader,
        blend,
        keywords,
        floats: Object.fromEntries(reads.floats.map((k) => [k, 0.5])),
        colors: Object.fromEntries(reads.colors.map((k) => [k, [1, 1, 1, 1]])),
        textures: Object.fromEntries(reads.textures.map((k) => [k, { tex: null, st: [1, 1, 0, 0], default: "white" }])),
    } as UiMaterial;
};
/** `mat`, with AdvanceUnityBlend's `_Opp` at Add: its other floats stand at 0.5, which no staged material holds. */
const advance = (shader: string, blend: [number, number] | null = [5, 10], keywords?: string[]): UiMaterial => {
    const m = mat(shader, blend, keywords);
    if (shader === ADVANCE) m.floats._Opp = 0;
    return m;
};
const img = (extra: Partial<UiGraphic> = {}): UiGraphic => ({ kind: "image", enabled: true, color: [1, 1, 1, 1], maskable: true, material: null, ...extra });
const sprite = (padding: [number, number, number, number] = [0, 0, 0, 0]) => ({ tex: 0, uv: [0, 0, 1, 1] as [number, number, number, number], size: [10, 10] as [number, number], padding, border: [2, 2, 2, 2] as [number, number, number, number], ppu: 100 });

describe("drawable", () => {
    it("takes Simple and Sliced Images and RawImages on the default material", () => {
        expect(drawable(img())).toBe(true);
        expect(drawable(img({ type: 1 }))).toBe(true);
        expect(drawable(img({ kind: "rawImage", type: 3 }))).toBe(true);
    });

    it("refuses Tiled and Filled, preserveAspect and a padded sliced sprite", () => {
        expect(drawable(img({ type: 2 }))).toBe(false);
        expect(drawable(img({ type: 3 }))).toBe(false);
        expect(drawable(img({ preserveAspect: true }))).toBe(false);
        expect(drawable(img({ type: 1, sprite: sprite([0, 0, 0.1, 0]) }))).toBe(false);
        expect(drawable(img({ type: 1, sprite: sprite() }))).toBe(true);
        expect(drawable(img({ type: 0, sprite: sprite([0.1, 0, 0, 0]) }))).toBe(true);
    });

    it("takes a ported shader on a reproducible blend only, UI/Default on its own pass only", () => {
        expect(drawable(img({ material: mat("Torappu/UI/UI-Fx-Common", [5, 1]) }))).toBe(true);
        expect(drawable(img({ material: mat("Torappu/UI/AlphaBlend", [1, 10]) }))).toBe(true);
        expect(drawable(img({ material: mat("Torappu/UI/AlphaBlend", [1, 1]) }))).toBe(true);
        expect(drawable(img({ material: mat("UI/Default", [1, 10]) }))).toBe(true);
        expect(drawable(img({ material: mat("UI/Default", [5, 10]) }))).toBe(false);
        expect(drawable(img({ material: mat("Torappu/UI/Unknown") }))).toBe(false);
        expect(drawable(img({ material: mat("UI/Default", null) }))).toBe(false);
        expect(drawable(img({ material: mat("UI/Default", [5, 6]) }))).toBe(false);
        expect(drawable(img({ material: mat("UI/Default", [4, 10]) }))).toBe(false);
        const tiled = mat("UI/Default", [1, 10]);
        tiled.textures._MainTex.st = [2, 1, 0, 0];
        expect(graphicNeed(img({ material: tiled }))).toBe("uiMaterial");
    });

    it("takes UNITY_UI_ALPHACLIP only on the shaders whose clip variant is ported", () => {
        expect(drawable(img({ material: mat("Torappu/UI/AlphaBlend", [5, 10], ["UNITY_UI_ALPHACLIP"]) }))).toBe(true);
        expect(drawable(img({ material: mat("Torappu/UI/Disturb/DisturbDissolve-CustomDirection", [5, 10], ["UNITY_UI_ALPHACLIP"]) }))).toBe(true);
        expect(drawable(img({ material: mat("UI/Default", [1, 10], ["UNITY_UI_ALPHACLIP"]) }))).toBe(false);
        expect(drawable(img({ material: mat("Torappu/UI/UI-Fx-Common", [5, 10], ["UNITY_UI_ALPHACLIP"]) }))).toBe(true);
        expect(drawable(img({ material: mat("UI/Default", [1, 10], ["OTHER"]) }))).toBe(true);
    });

    it("names every graphic it refuses: the export's own hold first, then the layout, then the material's need", () => {
        expect(graphicNeed(img())).toBeNull();
        expect(graphicNeed({ ...img({ type: 2 }), held: "uiImageTexture" } as UiGraphic)).toBe("uiImageTexture");
        expect(graphicNeed(img({ type: 3, material: mat("Torappu/UI/Unknown") }))).toBe("uiImageType");
        expect(graphicNeed(img({ preserveAspect: true }))).toBe("uiImageType");
        expect(graphicNeed(img({ material: mat("Torappu/UI/Unknown") }))).toBe("uiMaterial");
        expect(graphicNeed(img({ material: mat("UI/Default", [1, 10], ["UNITY_UI_ALPHACLIP"]) }))).toBe("uiMaterial");
    });

    it("refuses a material missing, or holding a non-number for, any value its program reads, the shader's default never stood in", () => {
        for (const [shader, reads] of Object.entries(PROGRAM_READS)) {
            const blend: [number, number] = shader === "UI/Default" ? [1, 10] : shader === ADVANCE ? [4, 1] : [5, 10];
            const need = (m: UiMaterial) => (shader === DISTURB_CUSTOM || shader === ADVANCE ? materialNeed(m) : graphicNeed(img({ material: m })));
            const mat = (sh: string, b: [number, number]) => advance(sh, b);
            expect(need(mat(shader, blend)), shader).toBeNull();
            for (const k of reads.floats) {
                for (const v of [undefined, Number.NaN, Number.POSITIVE_INFINITY, "0.5" as unknown as number, null as unknown as number]) {
                    const m = mat(shader, blend);
                    if (v === undefined) delete m.floats[k];
                    else m.floats[k] = v;
                    expect(need(m), `${shader} ${k} ${v}`).toBe("uiMaterialValue");
                }
            }
            for (const k of reads.colors) {
                const gone = mat(shader, blend);
                delete gone.colors[k];
                expect(need(gone), `${shader} ${k}`).toBe("uiMaterialValue");
                const short = mat(shader, blend);
                short.colors[k] = [1, 1, 1] as unknown as [number, number, number, number];
                expect(need(short), `${shader} ${k} rgb`).toBe("uiMaterialValue");
            }
            for (const k of reads.textures) {
                const gone = mat(shader, blend);
                delete gone.textures[k];
                expect(need(gone), `${shader} ${k}`).toBe("uiMaterialValue");
                const nan = mat(shader, blend);
                nan.textures[k].st = [1, Number.NaN, 0, 0];
                expect(need(nan), `${shader} ${k} st`).toBe("uiMaterialValue");
            }
        }
        expect(PROGRAM_READS["Torappu/UI/AlphaBlend"].colors).toEqual(["_TintColor"]);
        expect(PROGRAM_READS["Torappu/UI/Disturb/DisturbDissolve-CustomDirection"].floats).toContain("_MainIntensity");
        expect(PROGRAM_READS["Torappu/UI/UI-Fx-Common"].floats).toContain("_Dissolve1_Smoothness");
        expect(PROGRAM_READS[DISTURB_CUSTOM].textures).toEqual(["_MainTex", "_DissolveTex", "_DisturbTex", "_WeightTex"]);
    });

    it("draws Disturb(CustomData) on particle materials only, on a SrcAlpha source, without the alpha-clip keyword its program has no variant for", () => {
        expect(particleMaterialDrawable(mat(DISTURB_CUSTOM, [5, 10]))).toBe(true);
        expect(particleMaterialDrawable(mat(DISTURB_CUSTOM, [5, 1]))).toBe(true);
        expect(particleMaterialDrawable(mat(DISTURB_CUSTOM, [1, 10]))).toBe(false);
        expect(materialNeed(mat(DISTURB_CUSTOM, [5, 10], ["UNITY_UI_ALPHACLIP"]))).toBe("uiMaterial");
        expect(graphicNeed(img({ material: mat(DISTURB_CUSTOM, [5, 10]) }))).toBe("uiMaterial");
        expect(programBlend(mat(DISTURB_CUSTOM, [5, 10]))).toBe(2);
        expect(programBlend(mat(DISTURB_CUSTOM, [5, 1]))).toBe(3);
    });
});

describe("Torappu/UI/BlendMode/AdvanceUnityBlend", () => {
    it("draws on particle materials only, on OneMinusDstColor One only, with _Opp at Add, an untiled map and no keyword", () => {
        expect(materialNeed(advance(ADVANCE, [4, 1]))).toBeNull();
        expect(particleMaterialDrawable(advance(ADVANCE, [4, 1]))).toBe(true);
        for (const blend of [
            [5, 10],
            [5, 1],
            [1, 1],
            [1, 10],
            [4, 10],
            [0, 1],
        ] as [number, number][])
            expect(materialNeed(advance(ADVANCE, blend)), `${blend}`).toBe("uiMaterial");
        expect(materialNeed({ ...advance(ADVANCE, null) })).toBe("uiMaterial");
        for (const op of [1, 2, 3, 4]) {
            const m = advance(ADVANCE, [4, 1]);
            m.floats._Opp = op;
            expect(materialNeed(m), `_Opp ${op}`).toBe("uiMaterial");
        }
        const tiled = advance(ADVANCE, [4, 1]);
        tiled.textures._MainTex.st = [2, 1, 0, 0];
        expect(materialNeed(tiled)).toBe("uiMaterial");
        const moved = advance(ADVANCE, [4, 1]);
        moved.textures._MainTex.st = [1, 1, 0, 0.25];
        expect(materialNeed(moved)).toBe("uiMaterial");
        expect(materialNeed(advance(ADVANCE, [4, 1], ["UNITY_UI_ALPHACLIP"]))).toBe("uiMaterial");
        expect(graphicNeed(img({ material: advance(ADVANCE, [4, 1]) }))).toBe("uiMaterial");
    });

    it("blends as the screen mode, one table entry the story renderers carry, and no other program takes that pair", () => {
        expect(programBlend(advance(ADVANCE, [4, 1]))).toBe(4);
        expect(programBlend(mat("Torappu/UI/AlphaBlend", [1, 1]))).toBe(1);
        expect(PROGRAM_READS[ADVANCE]).toEqual({ floats: ["_Opp"], colors: ["_Color"], textures: ["_MainTex"] });
        expect(materialNeed(mat("Torappu/UI/UI-Fx-Common", [4, 1]))).toBe("uiMaterial");
        expect(materialNeed(mat("Torappu/UI/AlphaBlend", [4, 1]))).toBe("uiMaterial");
    });
});

describe("the canvas state of each ported program", () => {
    it("blends a SrcAlpha source as straight colour, a One source as written, and the default material on UI/Default's One, OneMinusSrcAlpha", () => {
        expect(programBlend(null)).toBe(0);
        expect(programBlend(mat("Torappu/UI/AlphaBlend", [5, 1]))).toBe(3);
        expect(programBlend(mat("Torappu/UI/UI-Fx-Common", [5, 10]))).toBe(2);
        expect(programBlend(mat("Torappu/UI/Disturb/DisturbDissolve-CustomDirection", [1, 1]))).toBe(1);
        expect(programBlend(mat("Torappu/UI/AlphaBlend", [1, 10]))).toBe(0);
        expect(programBlend(mat("UI/Default", [1, 10]))).toBe(0);
    });

    it("draws an Image without a sprite from its material's bound _MainTex, else white, and one with a sprite from the sprite", () => {
        const main = mat("Torappu/UI/UI-Fx-Common", [5, 1]);
        main.textures._MainTex = { tex: 4, st: [1, 1, 0, 0], default: "white" };
        expect(mainTextureOf(img({ material: main }))).toBe(4);
        expect(mainTextureOf(img({ material: main, sprite: sprite() }))).toBe(0);
        expect(mainTextureOf(img({ kind: "rawImage", tex: 2, material: main }))).toBe(2);
        expect(mainTextureOf(img({ kind: "rawImage", tex: null, material: main }))).toBe(4);
        expect(mainTextureOf(img())).toBeNull();
    });

    it("uploads a texture bottom-up and leaves the context's unpack state as it found it, even when the upload throws", () => {
        const calls: [number, boolean][] = [];
        const gl = { UNPACK_FLIP_Y_WEBGL: 7, pixelStorei: (k: number, v: boolean) => calls.push([k, v]) };
        const seen: unknown[] = [];
        const resource = {
            upload(this: unknown, ...args: unknown[]) {
                seen.push(this, ...args);
                calls.push([-1, true]);
                return true;
            },
        };
        const bt = { resource } as unknown as Parameters<typeof uploadBottomUp>[0];
        uploadBottomUp(bt);
        const renderer = { gl };
        expect((resource as unknown as { upload: (...a: unknown[]) => boolean }).upload(renderer, bt, "glTexture")).toBe(true);
        expect(calls).toEqual([
            [7, true],
            [-1, true],
            [7, false],
        ]);
        expect(seen).toEqual([resource, renderer, bt, "glTexture"]);
        const failing = {
            upload: () => {
                throw new Error("lost context");
            },
        };
        uploadBottomUp({ resource: failing } as unknown as Parameters<typeof uploadBottomUp>[0]);
        calls.length = 0;
        expect(() => (failing as unknown as { upload: (...a: unknown[]) => boolean }).upload(renderer, bt, "g")).toThrow("lost context");
        expect(calls).toEqual([
            [7, true],
            [7, false],
        ]);
        expect(() => uploadBottomUp({} as Parameters<typeof uploadBottomUp>[0])).not.toThrow();
    });

    it("culls a graphic whose rect, boxed in root space, does not strictly overlap its clip rect", () => {
        const id: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
        const rect = { x: 0, y: 0, w: 10, h: 10 };
        expect(culledByClip(id, rect, [5, 5, 20, 20])).toBe(false);
        expect(culledByClip(id, rect, [10, 0, 20, 10])).toBe(true);
        expect(culledByClip(id, rect, [-10, -10, 0, 20])).toBe(true);
        expect(culledByClip(id, rect, [0, 10, 10, 30])).toBe(true);
        expect(culledByClip(id, rect, [9.999, 9.999, 20, 20])).toBe(false);
        expect(culledByClip(id, rect, [20, 20, 5, 5])).toBe(false);
        expect(culledByClip([0, 1, -1, 0, 100, 0], rect, [85, 5, 95, 9])).toBe(false);
        expect(culledByClip([0, 1, -1, 0, 100, 0], rect, [101, 0, 110, 10])).toBe(true);
    });
});

describe("color32", () => {
    it("rounds each channel to 1/255 after clamping", () => {
        expect(color32([0.5, 1.2, -0.1, 0.0019])).toEqual([128 / 255, 1, 0, 0]);
        expect(color32([0.002])).toEqual([1 / 255]);
    });
});

const node = (extra: Partial<UiNode>): UiNode => ({
    name: "n",
    parent: null,
    active: true,
    anchorMin: [0.5, 0.5],
    anchorMax: [0.5, 0.5],
    pivot: [0.5, 0.5],
    sizeDelta: [100, 100],
    anchoredPosition: [0, 0],
    scale: [1, 1, 1],
    rot: [0, 0, 0, 1],
    ...extra,
});

function doc(): UiDoc {
    return {
        version: 1,
        name: "t",
        reference: [1280, 720],
        textures: [],
        nodes: [
            node({ name: "root", sizeDelta: [400, 200], clip: { padding: [10, 0, 0, 0], softness: [0, 0] } }),
            node({ name: "a", parent: 0, anchoredPosition: [20, 10], sizeDelta: [40, 20], graphic: img({ color: [1, 0.5, 0.25, 0.5] }) }),
            node({ name: "b", parent: 0, sizeDelta: [10, 10], graphic: img({ maskable: false, material: mat("Torappu/UI/UI-Fx-Common", [5, 1]) }) }),
            node({ name: "c", parent: 0, alpha: 0, graphic: img() }),
            node({ name: "d", parent: 0, graphic: img({ type: 2 }) }),
        ],
        clips: [
            {
                name: "fade",
                length: 1,
                wrap: 0,
                tracks: [
                    {
                        node: 1,
                        prop: "color.a",
                        keys: [
                            [0, 0, 0, 1],
                            [1, 1, 1, 0],
                        ],
                    },
                ],
            },
        ],
        entries: [0],
        unhonoured: {},
    };
}

describe("laneRow", () => {
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const chain = { ...doc(), nodes: [node({ name: "root" }), node({ name: "scene", parent: 0 }), node({ name: "front", parent: 1 }), node({ name: "sys", parent: 2 })] };
    const pose = (at: Record<number, Partial<NodePose>>): NodePose[] =>
        chain.nodes.map((n, i) => ({ active: true, enabled: true, anchorMin: n.anchorMin, anchorMax: n.anchorMax, pivot: n.pivot, sizeDelta: n.sizeDelta, anchoredPosition: n.anchoredPosition, z: null, scale: [1, 1, 1], rot: [0, 0, 0, 1], alpha: null, color: null, ...at[i] }));
    const [ks, kf] = [1.0447144508361816, 1.0664985179901123];

    it("takes the chain's z scales from the frame's pose, nearest first, then the reference canvas, as the engine's matrices do", () => {
        expect(laneRow(chain, pose({}), 3)?.map(word)).toEqual([0x3c23d70a, 0x42b40000]);
        expect(laneRow(chain, pose({ 1: { scale: [1, 1, ks] }, 2: { scale: [1, 1, kf] } }), 3)?.map(word)).toEqual([0x3c368c5d, 0x42b40000]);
        expect(word(Math.fround(Math.fround(Math.fround(0.01) * ks) * kf))).toBe(0x3c368c5e);
        expect(laneRow(chain, pose({ 1: { scale: [1, 1, ks] }, 2: { scale: [1, 1, kf], z: 5 } }), 3)?.map(word)).toEqual([0x3c368c5d, 0x42b41abf]);
    });

    it("gives no row under a chain that turns the system's plane", () => {
        expect(laneRow(chain, pose({ 2: { rot: [Math.sin(0.05), 0, 0, Math.cos(0.05)] } }), 3)).toBeNull();
        expect(laneRow(chain, pose({ 2: { rot: [0, 0, Math.sin(0.4), Math.cos(0.4)] } }), 3)).not.toBeNull();
    });
});

describe("UiPrefabRig.pose", async () => {
    const rig = await UiPrefabRig.load(doc(), "", new AbortController().signal);
    const meshes = rig.container.children as unknown as { visible: boolean; blendMode: number; shader: { uniforms: Record<string, unknown> }; geometry: { getBuffer: (n: string) => { data: Float32Array } } }[];
    const parent = { x: -640, y: -360, w: 1280, h: 720 };
    const toScreen = (x: number, y: number): [number, number] => [x + 640, 360 - y];

    it("builds one mesh per drawable graphic, additive for a dst One blend", () => {
        expect(meshes).toHaveLength(3);
        expect(meshes[0].blendMode).not.toBe(meshes[1].blendMode);
    });

    it("writes screen corners, root-space corners, Color32 colour with the clip alpha, the mask rect and the shader time", () => {
        rig.pose(0, 0.5, parent, toScreen, 2.5);
        const [a, b, c] = meshes;
        expect(Array.from(a.geometry.getBuffer("aVertexPosition").data)).toEqual([640, 360, 640, 340, 680, 340, 680, 360]);
        expect(Array.from(a.geometry.getBuffer("aRoot").data)).toEqual([0, 0, 0, 20, 40, 20, 40, 0]);
        const col = Array.from(a.geometry.getBuffer("aColor").data);
        expect(col.slice(0, 4)).toEqual([1, 128 / 255, 64 / 255, 128 / 255].map(Math.fround));
        expect(col.slice(12, 16)).toEqual(col.slice(0, 4));
        expect(a.shader.uniforms.uClipOn).toBe(1);
        expect(a.shader.uniforms.uClip).toEqual([-190, -100, 200, 100]);
        expect(b.shader.uniforms.uClipOn).toBe(0);
        expect(b.shader.uniforms.uTime).toBe(2.5);
        expect(c.visible).toBe(false);
        expect(a.visible).toBe(true);
    });

    it("uploads a graphic's buffers again only when a pose moves or recolours it", () => {
        const ids = () => ["aVertexPosition", "aRoot", "aColor"].map((k) => (meshes[0].geometry.getBuffer(k) as unknown as { _updateID: number })._updateID);
        rig.pose(0, 0.5, parent, toScreen, 2.5);
        const first = ids();
        rig.pose(0, 0.5, parent, toScreen, 3);
        expect(ids()).toEqual(first);
        const shifted = (x: number, y: number): [number, number] => {
            const [sx, sy] = toScreen(x, y);
            return [sx + 10, sy];
        };
        rig.pose(0, 0.5, parent, shifted, 3);
        const moved = ids();
        expect(moved.slice(0, 2).every((v, i) => v > first[i])).toBe(true);
        expect(moved[2]).toBe(first[2]);
        expect(Array.from(meshes[0].geometry.getBuffer("aVertexPosition").data as Float32Array).slice(0, 2)).toEqual([650, 360]);
        rig.pose(0, 0, parent, shifted, 3);
        expect(ids()[2]).toBeGreaterThan(moved[2]);
    });

    it("a graphic whose posed alpha is zero is hidden; the clip's colour track drives the alpha", () => {
        rig.pose(0, 0, parent, toScreen, 0);
        expect(meshes[0].visible).toBe(true);
        expect(Array.from(meshes[0].geometry.getBuffer("aColor").data)[3]).toBe(0);
        rig.pose(null, 0, parent, toScreen, 0);
        expect(Array.from(meshes[0].geometry.getBuffer("aColor").data)[3]).toBe(Math.fround(128 / 255));
    });
});

describe("UiPrefabRig's own Animations", async () => {
    const drift: UiDoc = {
        ...doc(),
        clips: [
            ...doc().clips,
            {
                name: "drift",
                length: 4,
                wrap: 2,
                tracks: [
                    {
                        node: 1,
                        prop: "anchoredPosition.x",
                        keys: [
                            [0, 20, 10, 10],
                            [4, 60, 10, 10],
                        ],
                    },
                ],
            },
        ],
        autoplay: [{ node: 1, clip: 1 }],
    };
    const parent = { x: -640, y: -360, w: 1280, h: 720 };
    const toScreen = (x: number, y: number): [number, number] => [x + 640, 360 - y];
    const left = (rig: UiPrefabRig) => Array.from((rig.container.children[0] as unknown as { geometry: { getBuffer: (n: string) => { data: Float32Array } } }).geometry.getBuffer("aRoot").data)[0];

    it("plays each autoplaying clip from the first pose, on the clock it is handed, under the sampled entry", async () => {
        const rig = await UiPrefabRig.load(drift, "", new AbortController().signal);
        expect(rig.autoplay.map((p) => p.clip.name)).toEqual(["drift"]);
        const at = (time: number, clip: number | null = null) => {
            rig.pose(clip, 0.5, parent, toScreen, time);
            return left(rig);
        };
        expect([at(50), at(51), at(51), at(55.5)]).toEqual([0, 10, 10, 15]);
        expect(at(57, 0)).toBe(30);
        expect(Array.from((rig.container.children[0] as unknown as { geometry: { getBuffer: (n: string) => { data: Float32Array } } }).geometry.getBuffer("aColor").data)[3]).toBe(Math.fround(128 / 255));
    });

    it("starts them over when the clock runs back, and a doc with none has none", async () => {
        const rig = await UiPrefabRig.load(drift, "", new AbortController().signal);
        rig.pose(null, 0, parent, toScreen, 9);
        rig.pose(null, 0, parent, toScreen, 11);
        expect(left(rig)).toBe(20);
        rig.pose(null, 0, parent, toScreen, 3);
        expect(left(rig)).toBe(0);
        expect((await UiPrefabRig.load(doc(), "", new AbortController().signal)).autoplay).toEqual([]);
        expect((await UiPrefabRig.load({ ...drift, autoplay: [{ node: 1, clip: 7 }] }, "", new AbortController().signal)).autoplay).toEqual([]);
    });

    it("poses through the instance's RectTransforms, which leave out a write within ten steps of what they hold", async () => {
        const by = (v: number, n: number) => {
            const word = new Int32Array(new Float32Array([v]).buffer);
            word[0] += n;
            return new Float32Array(word.buffer)[0];
        };
        const keys: [number, number, null, null][] = [
            [0, by(20, 6), null, null],
            [1, by(20, 12), null, null],
        ];
        const nudge: UiDoc = { ...doc(), clips: [{ name: "nudge", length: 2, wrap: 1, tracks: [{ node: 1, prop: "anchoredPosition.x", keys }] }] };
        const rig = await UiPrefabRig.load(nudge, "", new AbortController().signal);
        rig.pose(0, 0, parent, toScreen, 0);
        expect(left(rig)).toBe(0);
        rig.pose(0, 1, parent, toScreen, 0);
        expect(left(rig)).toBe(Math.fround(by(20, 12) - 20));
        rig.pose(0, 0, parent, toScreen, 0);
        expect(left(rig)).toBe(Math.fround(by(20, 12) - 20));
        rig.pose(0, 0, { ...parent, h: 700 }, toScreen, 0);
        expect(left(rig)).toBe(0);
    });

    it("poses a clip some other clock plays from what its player last wrote", async () => {
        const rig = await UiPrefabRig.load(doc(), "", new AbortController().signal);
        const player = new ClipPlayer(doc().clips[0], true);
        const alpha = () => Array.from((rig.container.children[0] as unknown as { geometry: { getBuffer: (n: string) => { data: Float32Array } } }).geometry.getBuffer("aColor").data)[3];
        rig.pose(player, 0, parent, toScreen, 0);
        expect(alpha()).toBe(Math.fround(128 / 255));
        player.frame(0.25, 0);
        rig.pose(player, 0.25, parent, toScreen, 0);
        expect(alpha()).toBe(Math.fround(64 / 255));
    });
});

type Uniforms = Record<string, unknown>;
type Built = { blendMode: number; shader: { uniforms: Uniforms }; geometry: { index: Uint16Array; getBuffer: (n: string) => { data: Float32Array } | Float32Array } };

async function rigOf(nodes: UiNode[], extra: Partial<UiDoc> & { textureWrap?: [number, number][] } = {}) {
    const d: UiDoc = { version: 1, name: "t", reference: [1280, 720], textures: [], nodes, clips: [], entries: [], unhonoured: {}, ...extra };
    const rig = await UiPrefabRig.load(d, "/base", new AbortController().signal);
    return { rig, meshes: rig.container.children as unknown as Built[] };
}

describe("each graphic's program through the rig", () => {
    it("draws every ported program from the vertex stage that forms the colour and the clip term, the step programs stepping and the ramp programs ramping, under a RectMask2D", async () => {
        const programs: [string, UiMaterial | null, "step" | "ramp", number][] = [
            ["UI/Default", null, "ramp", 0],
            ["Torappu/UI/UI-Fx-Common", mat("Torappu/UI/UI-Fx-Common", [5, 1]), "ramp", 3],
            ["Torappu/UI/AlphaBlend", mat("Torappu/UI/AlphaBlend", [5, 10]), "step", 2],
            ["Torappu/UI/Disturb/DisturbDissolve-CustomDirection", mat("Torappu/UI/Disturb/DisturbDissolve-CustomDirection", [5, 1]), "step", 3],
        ];
        const root = node({ name: "mask", sizeDelta: [200, 100], clip: { padding: [0, 0, 0, 0], softness: [0, 0] } });
        const { rig, meshes } = await rigOf([root, ...programs.map(([, material]) => node({ parent: 0, sizeDelta: [400, 40], graphic: img({ material }) }))]);
        rig.pose(null, 0, { x: -640, y: -360, w: 1280, h: 720 }, (x, y) => [x + 640, 360 - y], 0);
        for (const [i, [shader, , form, blend]] of programs.entries()) {
            const s = meshes[i].shader as unknown as { uniforms: Uniforms; vertexSrc: string; fragmentSrc: string };
            expect(s.vertexSrc, shader).toContain("vClip = (aRoot * 2.0 - r.xy) - r.zw;");
            expect(s.fragmentSrc.includes("clipStep()") && !s.fragmentSrc.includes("clipRamp()"), shader).toBe(form === "step");
            expect(s.fragmentSrc.includes("clipRamp()"), shader).toBe(form === "ramp");
            expect(s.uniforms.uClipOn, shader).toBe(1);
            expect(s.uniforms.uClip, shader).toEqual([-100, -50, 100, 50]);
            expect(meshes[i].blendMode, shader).toBe(blend);
        }
    });
});

describe("UiPrefabRig.load", () => {
    it("counts a node the export holds, by its name", async () => {
        const was = storyNeedCounters.byNeed.uiTrack ?? 0;
        await rigOf([node({}), node({ omit: true, held: "uiTrack" })]);
        expect(storyNeedCounters.byNeed.uiTrack).toBe(was + 1);
    });

    it("hands each program its material's own values, the vertex-stage colour as the program forms it, and draws on the program's blend", async () => {
        const ab = mat("Torappu/UI/AlphaBlend", [1, 10]);
        ab.colors._TintColor = [0.411, 0.411, 0.411, 1];
        const dd = mat("Torappu/UI/Disturb/DisturbDissolve-CustomDirection", [5, 10], ["UNITY_UI_ALPHACLIP"]);
        dd.colors._Color = [0.2, 0.4, 0.6, 0.8];
        dd.floats._MainIntensity = 1.5;
        const fx = mat("Torappu/UI/UI-Fx-Common", [5, 1]);
        Object.assign(fx.floats, { _Intensity: 3, _Dissolve1_Smoothness: 0.25 });
        Object.assign(fx.colors, { _Color: [0.1, 0.2, 0.3, 0.4], _Dissolve_Speed: [1, 2, 3, 4] });
        const { meshes } = await rigOf([node({ graphic: img({ material: ab }) }), node({ graphic: img({ material: dd }) }), node({ graphic: img({ material: fx }) }), node({ graphic: img() })]);
        const [abU, ddU, fxU, defU] = meshes.map((m) => m.shader.uniforms);
        expect(abU.uVertexColor).toEqual([0.411, 0.411, 0.411, 1]);
        expect(ddU).toMatchObject({ uVertexColor: [0.2, 0.4, 0.6, 0.8], uMainColor: [1, 1, 1, 1], uMainI: 1.5, uAlphaClip: 1, uPartST: [1, 1, 0, 0], uDistI: 0.5 });
        expect(fxU).toMatchObject({ uVertexColor: [1, 1, 1, 1], uColor: [0.1, 0.2, 0.3, 0.4], uIntensity: 3, uDissSpeed: [1, 2, 3, 4], uAlphaClip: 0 });
        expect((fxU.uD1P as number[])[1]).toBe(0.25);
        expect((fxU.uD2P as number[])[1]).toBe(0.5);
        expect(defU.uVertexColor).toEqual([1, 1, 1, 1]);
        for (const u of [abU, ddU, fxU, defU]) expect(u.uSrcAlpha).toBeUndefined();
        expect(meshes.map((m) => m.blendMode)).toEqual([0, 2, 3, 0]);
    });

    it("draws no graphic it cannot draw exactly and counts each by its name", async () => {
        const count = (need: string) => storyNeedCounters.byNeed[need] ?? 0;
        const before = ["uiImageType", "uiMaterialValue", "uiMaterial", "uiImageTexture"].map(count);
        const partial = mat("Torappu/UI/UI-Fx-Common", [5, 1]);
        delete partial.floats._Intensity;
        const { meshes } = await rigOf([node({ graphic: img({ type: 2 }) }), node({ graphic: img({ material: partial }) }), node({ graphic: img({ material: mat("Torappu/UI/Unknown") }) }), node({ held: "uiImageTexture", graphic: { ...img(), held: "uiImageTexture" } as UiGraphic }), node({ graphic: img() })]);
        expect(meshes).toHaveLength(1);
        expect(["uiImageType", "uiMaterialValue", "uiMaterial", "uiImageTexture"].map(count)).toEqual(before.map((n) => n + 1));
    });

    it("a sliced Image is nine quads: UVs per quad corner, indices offset by four per quad, corners written per quad", async () => {
        const sp = {
            tex: 0,
            uv: [0, 0, 1, 1] as [number, number, number, number],
            inner: [0.25, 0.25, 0.75, 0.75] as [number, number, number, number],
            size: [100, 100] as [number, number],
            padding: [0, 0, 0, 0] as [number, number, number, number],
            border: [10, 10, 10, 10] as [number, number, number, number],
            ppu: 100,
        };
        stubImage();
        const { rig, meshes } = await rigOf([node({ sizeDelta: [100, 100], graphic: img({ type: 1, sprite: sp }) })], { textures: ["a.png"], textureWrap: [[0, 0]] });
        const g = meshes[0].geometry;
        expect(Array.from(g.index.slice(6, 12))).toEqual([4, 5, 6, 6, 7, 4]);
        expect(Array.from(g.getBuffer("aUV") as Float32Array).slice(8, 16)).toEqual([0, 0.25, 0, 0.75, 0.25, 0.75, 0.25, 0.25]);
        rig.pose(null, 0, { x: -640, y: -360, w: 1280, h: 720 }, (x, y) => [x, y], 0);
        const pos = Array.from((g.getBuffer("aVertexPosition") as { data: Float32Array }).data);
        expect(pos.slice(8, 16)).toEqual([-50, -40, -50, 40, -40, 40, -40, -40]);
        expect(pos.slice(64, 72)).toEqual([40, 40, 40, 50, 50, 50, 50, 40]);
        const col = Array.from((g.getBuffer("aColor") as { data: Float32Array }).data);
        expect(col.slice(140, 144)).toEqual([1, 1, 1, 1]);
        expect(baseTextures.at(-1)?.opts.wrapMode).toBe(0);
        rig.destroy();
        expect(destroyed).toEqual(["container", "texture"]);
    });

    it("an unset texture wrap clamps; the CanvasGroup alpha scales the vertex alpha", async () => {
        stubImage();
        const sp = { tex: 0, uv: [0, 0, 1, 1] as [number, number, number, number], size: [10, 10] as [number, number], padding: [0, 0, 0, 0] as [number, number, number, number], border: [0, 0, 0, 0] as [number, number, number, number], ppu: 100 };
        const { rig, meshes } = await rigOf([node({ alpha: 0.5, graphic: img({ sprite: sp }) })], { textures: ["a.png"] });
        expect(baseTextures.at(-1)?.opts.wrapMode).toBe(1);
        rig.pose(null, 0, { x: -640, y: -360, w: 1280, h: 720 }, (x, y) => [x, y], 0);
        expect(Array.from((meshes[0].geometry.getBuffer("aColor") as { data: Float32Array }).data)[3]).toBe(Math.fround(128 / 255));
        expect((meshes[0].shader.uniforms.uMain as { baseTexture: unknown }).baseTexture).toBe(baseTextures.at(-1));
    });

    it("writes a graphic's colour as the client's Color32: 0.3 is byte 76 in every channel, and an animated channel above 1 is 255", async () => {
        stubImage();
        const sp = { tex: 0, uv: [0, 0, 1, 1] as [number, number, number, number], size: [10, 10] as [number, number], padding: [0, 0, 0, 0] as [number, number, number, number], border: [0, 0, 0, 0] as [number, number, number, number], ppu: 100 };
        const third = Math.fround(0.3);
        const { rig, meshes } = await rigOf([node({ graphic: img({ sprite: sp, color: [third, third, third, third] }) })], { textures: ["a.png"] });
        const view = { x: -640, y: -360, w: 1280, h: 720 };
        rig.pose(null, 0, view, (x, y) => [x, y], 0);
        const colour = () => Array.from((meshes[0].geometry.getBuffer("aColor") as { data: Float32Array }).data).slice(0, 4);
        expect(colour()).toEqual([76, 76, 76, 76].map((b) => Math.fround(b / 255)));
        rig.pose(
            null,
            0,
            view,
            (x, y) => [x, y],
            0,
            false,
            (p) => {
                p[0].color = [1.5, third, -0.5, 1];
            },
        );
        expect(colour()).toEqual([255, 76, 0, 255].map((b) => Math.fround(b / 255)));
    });
});

describe("the rig's textures and skeletons", () => {
    const skeleton = {
        json: "s.json",
        atlas: "s.atlas",
        page: 1,
        pageName: "p",
        scale: 1,
        animation: "idle",
        loop: true,
        timeScale: 1,
        skin: "default",
        flip: [false, false],
        color: [1, 1, 1, 1],
        enabled: true,
        maskable: true,
        pma: false,
        clipping: false,
        straight: true,
        canvasGroup: true,
        alphaClip: true,
        tint: [1, 1, 1, 1],
    } as unknown as UiNode["skeleton"];
    const view = { x: -640, y: -360, w: 1280, h: 720 };
    const toScreen = (x: number, y: number): [number, number] => [x + 640, 360 - y];

    it("uploads image and material textures bottom-up and a skeleton's atlas page top-down, never through an image bitmap", async () => {
        stubImage();
        const before = baseTextures.length;
        await rigOf([node({ graphic: img({ sprite: sprite() }) }), node({ skeleton })], { textures: ["a.png", "page.png"] });
        const made = baseTextures.slice(before);
        expect(made).toHaveLength(2);
        const page = (skeletonDraws.at(-1)?.page as { baseTexture: (typeof made)[number] }).baseTexture;
        const image = made.find((b) => b !== page);
        expect(page.resource.upload).toBe(page.upload);
        expect(image?.resource.upload).not.toBe(image?.upload);
        for (const b of made) expect(b.opts.resourceOptions?.createBitmap).toBe(false);
    });

    it("hides a maskable skeleton whose rect stops strictly overlapping its RectMask2D's clip rect, its clock still stepping", async () => {
        stubImage();
        const steps: boolean[] = [];
        const root = node({ name: "mask", sizeDelta: [200, 100], clip: { padding: [0, 0, 0, 0], softness: [0, 0] } });
        const { rig } = await rigOf([root, node({ parent: 0, sizeDelta: [50, 50], skeleton }), node({ parent: 0, sizeDelta: [50, 50], skeleton: { ...skeleton, maskable: false } as UiNode["skeleton"] })], { textures: ["unused.png", "page.png"] });
        const [held, free] = skeletonDraws.slice(-2) as unknown as { mesh: { visible: boolean }; clock: { step: (on: boolean) => void } }[];
        held.clock.step = (on) => steps.push(on);
        const at = (x: number) => {
            rig.pose(null, 0, view, toScreen, 0, false, (p) => {
                p[1].anchoredPosition = [x, 0];
                p[2].anchoredPosition = [x, 0];
            });
            return [held.mesh.visible, free.mesh.visible];
        };
        expect(at(0)).toEqual([true, true]);
        expect(at(125)).toEqual([false, true]);
        expect(at(124.5)).toEqual([true, true]);
        expect(at(-125)).toEqual([false, true]);
        expect(steps).toEqual([true, true, true, true]);
    });
});

function stubImage(): void {
    vi.stubGlobal(
        "Image",
        class {
            crossOrigin = "";
            onload: (() => void) | null = null;
            onerror: (() => void) | null = null;
            set src(_v: string) {
                queueMicrotask(() => this.onload?.());
            }
        },
    );
}
