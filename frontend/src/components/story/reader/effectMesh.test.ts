import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import scrollRows from "#/components/operators/detail/impl/components/dynillust/particles.uvScroll.fixture.json";
import type { AnimData, AnimMesh } from "./effectAnim";

const baseTextures: { destroyed: boolean }[] = [];
const grabDraws: { once: boolean; shader: unknown }[] = [];
const grabAnswer = { ok: true };

vi.mock("#/components/operators/detail/impl/components/dynillust/grabPass", async (original) => ({
    ...(await original<typeof import("#/components/operators/detail/impl/components/dynillust/grabPass")>()),
    grabBeforeDraw: (_renderer: unknown, shader: unknown, once: boolean) => {
        grabDraws.push({ once, shader });
        return grabAnswer.ok;
    },
}));

vi.mock("pixi.js", () => {
    class BaseTexture {
        destroyed = false;
        buffer?: Uint8Array;
        constructor(
            _source?: unknown,
            readonly options?: Record<string, unknown>,
        ) {
            baseTextures.push(this);
        }
        static fromBuffer(buffer: Uint8Array) {
            return Object.assign(new BaseTexture(), { buffer });
        }
        destroy() {
            this.destroyed = true;
        }
    }
    class Texture {
        static WHITE = { baseTexture: new BaseTexture() };
        constructor(readonly baseTexture: unknown) {}
    }
    class Geometry {
        addAttribute() {
            return this;
        }
        addIndex() {
            return this;
        }
    }
    class Buffer {
        constructor(public data: Float32Array) {}
        update(data?: Float32Array) {
            if (data) this.data = data;
        }
    }
    class Mesh {
        worldAlpha = 1;
        visible = true;
        blendMode = 0;
        draws = 0;
        constructor(
            readonly geometry: unknown,
            readonly shader: { alpha?: number; uniforms: Record<string, unknown> },
        ) {}
        // Pixi v7's `_renderDefault` for a plain Shader: a JS property, no uniform.
        _render() {
            this.shader.alpha = this.worldAlpha;
            this.draws += 1;
        }
        destroy() {}
    }
    const Shader = { from: (vertex: string, fragment: string, uniforms: Record<string, unknown>) => ({ uniforms, fragment, vertex }) };
    return { BaseTexture, Texture, Geometry, Buffer, Mesh, Shader, WRAP_MODES: { REPEAT: 0, CLAMP: 1, MIRRORED_REPEAT: 2 }, ALPHA_MODES: { NO_PREMULTIPLIED_ALPHA: 0 }, MIPMAP_MODES: { OFF: 0 }, BLEND_MODES: { NORMAL: 0, ADD: 1 } };
});

vi.mock("#/components/operators/detail/impl/components/dynillust/sceneMesh", () => ({
    pooledTextureURL: (base: string, textures: string[], i: number) => `${base}/${textures[i]}`,
    DISSOLVE_EVEN_ON: true,
    ROUND_EVEN_GLSL: "",
}));

const images: { src: string; onload: (() => void) | null; onerror: (() => void) | null }[] = [];

function anim(mat: Record<string, number>, blend: [number, number] = [5, 10], program = "plain", more: Record<string, unknown> = {}): AnimData {
    const mesh = { node: 0, name: "quad", sort: 0, queue: null, enabled: true, family: "plain", program, blend, pos: [0, 0, 0, 1, 0, 0, 1, 1, 0], uv: [0, 0, 1, 0, 1, 1], idx: [0, 1, 2], mat: { color: [1, 1, 1, 1], ...mat }, ...more };
    return {
        textures: ["a.png", "b.png", "c.png"],
        textureWrap: [0, 0, 0],
        nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
        meshes: [mesh as AnimMesh],
        clips: [],
        animators: [],
    };
}

type Uniforms = Record<string, number[] & { baseTexture?: { buffer?: Uint8Array } }>;
const bits = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];

describe("MeshRig", () => {
    beforeEach(() => {
        baseTextures.length = 0;
        images.length = 0;
        vi.stubGlobal(
            "Image",
            class {
                crossOrigin = "";
                onload: (() => void) | null = null;
                onerror: (() => void) | null = null;
                private s = "";
                get src() {
                    return this.s;
                }
                set src(v: string) {
                    this.s = v;
                    if (v) images.push(this);
                }
            },
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    it("draws each mesh at the alpha it inherits, additive and alpha-blended alike", async () => {
        const { MeshRig } = await import("./effectMesh");
        for (const blend of [
            [5, 10],
            [1, 1],
        ] as [number, number][]) {
            const rig = await MeshRig.load(anim({}, blend), "/fx", null, new AbortController().signal);
            const mesh = rig.items[0].mesh as unknown as { worldAlpha: number; _render(r: unknown): void; shader: { uniforms: Record<string, unknown> } };
            mesh.worldAlpha = 0.25;
            mesh._render({});
            expect(mesh.shader.uniforms.uAlpha).toBe(0.25);
            mesh.worldAlpha = 1;
            mesh._render({});
            expect(mesh.shader.uniforms.uAlpha).toBe(1);
        }
    });

    it("a mesh draws with its own exported pass: the straight output flag and a wrapped render, and nothing changes without one", async () => {
        const { MeshRig } = await import("./effectMesh");
        const pass = { srcRGB: 5, dstRGB: 1, srcA: 0, dstA: 10, opRGB: 0, opA: 0, colorMask: 15 };
        const load = async (more: Record<string, unknown>) => (await MeshRig.load(anim({}, [5, 1], "plain", more), "/fx", null, new AbortController().signal)).items[0].mesh as unknown as { render?: unknown; shader: { uniforms: Record<string, unknown> } };
        const withPass = await load({ pass });
        expect(withPass.shader.uniforms.uPassOut).toBe(1);
        expect(typeof withPass.render).toBe("function");
        const bare = await load({});
        expect(bare.shader.uniforms.uPassOut).toBe(0);
        expect(bare.render).toBeUndefined();
        expect((await load({ pass: { ...pass, srcRGB: 99 } })).shader.uniforms.uPassOut).toBe(0);
    });

    it("each mesh runs the program the export names, and only the UI Ram program discards", async () => {
        const { MeshRig, meshProgram } = await import("./effectMesh");
        for (const name of ["plain", "dissolve", "dissolveDouble", "dissolveTween", "dissolveCd", "ram", "ramUi", "disturb", "anchor", "origin"] as const) {
            const shader = (await MeshRig.load(anim({}, [5, 10], name), "/fx", null, new AbortController().signal)).items[0].mesh.shader as unknown as { fragment: string; vertex: string };
            expect(shader.fragment, name).toBe(meshProgram(name).frag);
            expect(shader.vertex, name).toBe(meshProgram(name).vert);
            expect(shader.fragment.includes("discard"), name).toBe(name === "ramUi");
        }
    });

    it("a mesh the export names no ported program for draws nothing and is counted by name", async () => {
        const { MeshRig } = await import("./effectMesh");
        const { storyNeedCounters } = await import("./storyNeeds");
        const before = storyNeedCounters.byNeed.meshProgram ?? 0;
        for (const program of ["", "grabPass"]) {
            const data = anim({}, [5, 10], program);
            if (!program) delete (data.meshes[0] as { program?: string }).program;
            const rig = await MeshRig.load(data, "/fx", null, new AbortController().signal);
            rig.update(0.1);
            expect(rig.items[0].mesh.visible).toBe(false);
        }
        expect((storyNeedCounters.byNeed.meshProgram ?? 0) - before).toBe(2);
    });

    it("a slot with no texture reads its shader's default: black for a disturb map and a Dissolve(CustomData) dissolve map, white for any other", async () => {
        const { MeshRig } = await import("./effectMesh");
        const black = async (program: string) => {
            const rig = await MeshRig.load(anim({ intensity: 0.4 }, [5, 10], program), "/fx", null, new AbortController().signal);
            const u = rig.items[0].mesh.shader.uniforms as unknown as Uniforms;
            return ["uMain", "uDiss", "uDiss2", "uDist", "uDist2", "uAux"].filter((k) => Array.from(u[k].baseTexture?.buffer ?? [1]).every((v) => v === 0));
        };
        expect(await black("plain")).toEqual([]);
        expect(await black("dissolveCd")).toEqual(["uDiss"]);
        expect(await black("ram")).toEqual(["uDist"]);
        expect(await black("anchor")).toEqual(["uDist", "uDist2"]);
        const rig = await MeshRig.load(anim({}, [5, 10], "origin"), "/fx", null, new AbortController().signal);
        const u = rig.items[0].mesh.shader.uniforms as unknown as Record<string, { baseTexture: { destroyed: boolean } }>;
        rig.destroy();
        expect(u.uDist.baseTexture.destroyed).toBe(true);
    });

    it("an anchor mesh turns on the weight, second disturb map and dissolve by what the export carries", async () => {
        const { MeshRig } = await import("./effectMesh");
        const on = async (mat: Record<string, unknown>) => {
            images.length = 0;
            const p = MeshRig.load(anim(mat as Record<string, number>, [5, 10], "anchor"), "/fx", null, new AbortController().signal);
            for (let i = 0; i < 4; i++) await Promise.resolve();
            for (const img of images) img.onload?.();
            return (await p).items[0].mesh.shader.uniforms.uOn as number[];
        };
        expect(await on({ weighted: true })).toEqual([0, 0, 1, 0]);
        expect(await on({ dist2: 1, diss: 2 })).toEqual([1, 1, 0, 0]);
        expect(await on({ dist2: null, diss: null })).toEqual([0, 0, 0, 0]);
        expect(await on({ useDiss: 1 })).toEqual([0, 0, 0, 0]);
    });

    it("a Dissolve(CustomData) mesh hands its _UseDissolveTex value to the program as written, and every tinted program its colour per vertex", async () => {
        const { MeshRig } = await import("./effectMesh");
        const u = async (program: string, mat: Record<string, unknown>) => {
            const rig = await MeshRig.load(anim(mat as Record<string, number>, [5, 10], program), "/fx", null, new AbortController().signal);
            rig.update(1 / 60);
            return rig.items[0].mesh.shader.uniforms;
        };
        expect(((await u("dissolveCd", { useDiss: 0.25 })).uOn as number[])[1]).toBe(0.25);
        const color = [0.25, 0.5, 0.75, 0.6];
        const plain = await u("plain", { color });
        expect(plain.uTint).toEqual(color);
        expect(plain.uColor).toEqual(color);
    });

    it("each texture keeps the wrap the export gives it, without mips", async () => {
        const { MeshRig } = await import("./effectMesh");
        const data = anim({ main: 0, diss: 1, dist: 2 }, [5, 10], "ram");
        data.textureWrap = [0, 1, 2];
        const p = MeshRig.load(data, "/fx", null, new AbortController().signal);
        for (let i = 0; i < 4 && images.length < 3; i++) await Promise.resolve();
        for (const img of images) img.onload?.();
        await p;
        const loaded = baseTextures.filter((b) => (b as { options?: Record<string, unknown> }).options) as unknown as { options: Record<string, unknown> }[];
        expect(loaded.map((b) => b.options.wrapMode).sort()).toEqual([0, 1, 2]);
        expect(loaded.every((b) => b.options.mipmap === 0)).toBe(true);
    });

    it("a mesh listing its material again past its one submesh draws once more for each, right after", async () => {
        const { MeshRig } = await import("./effectMesh");
        for (const [extra, draws] of [
            [undefined, 1],
            [1, 2],
            [2, 3],
        ] as const) {
            const rig = await MeshRig.load(anim({}, [5, 10], "plain", extra === undefined ? {} : { extraDraws: extra }), "/fx", null, new AbortController().signal);
            const mesh = rig.items[0].mesh as unknown as { draws: number; _render(r: unknown): void };
            mesh._render({});
            expect(mesh.draws).toBe(draws);
        }
    });

    it("a scroll behaviour writes the engine's offset into the tiling it names on every stage frame, the wake's value first", async () => {
        const { MeshRig } = await import("./effectMesh");
        for (const row of scrollRows.rows) {
            for (const [program, key, uniform] of [
                ["origin", "distST", "uDistST"],
                ["dissolve", "mainST", "uMainST"],
            ] as const) {
                const data = anim({ [key]: row.st } as unknown as Record<string, number>, [5, 10], program, { scroll: [{ key, ...row.block }] });
                const rig = await MeshRig.load(data, "/fx", null, new AbortController().signal);
                const u = rig.items[0].mesh.shader.uniforms;
                row.dts.forEach((dt, k) => {
                    rig.update(dt);
                    expect((u[uniform] as number[]).map(bits), `${row.name} ${key} frame ${k + 1}`).toEqual([bits(row.st[0]), bits(row.st[1]), ...row.zw[k]]);
                });
            }
        }
    });

    it("a program's _Time terms run on the rig's clock in single precision: the Ram programs' fract, Dissolve(CustomData)'s bare product, the UV tween bare and the anchor's fract", async () => {
        const { MeshRig, timeTerm } = await import("./effectMesh");
        const speed = [0.3, -0.2, 0.05, 1.7, -0.6, 0.1];
        const tween = [0.25, -0.5, 0.125, 3];
        for (const program of ["ram", "dissolveCd", "dissolveTween", "anchor", "plain"]) {
            const rig = await MeshRig.load(anim({ speed, tween } as unknown as Record<string, number>, [5, 10], program), "/fx", null, new AbortController().signal);
            const u = rig.items[0].mesh.shader.uniforms;
            let t = 0;
            for (const dt of [1 / 60, 1 / 60, 0.5, 13.25]) {
                rig.update(dt);
                t += dt;
                const fr = program === "ram";
                const sp = speed.map((s) => (program === "ram" || program === "dissolveCd" ? timeTerm(t, s, fr) : 0));
                expect([...(u.uMainOff as number[]), ...(u.uDissOff as number[]), ...(u.uDistOff as number[])], `${program} speed`).toEqual(sp);
                expect(u.uTween, `${program} tween`).toEqual(tween.map((s) => timeTerm(t, s, program === "anchor")));
            }
        }
    });

    it("a main texture that repeats along U and clamps along V keeps its V lookup inside the half texel", async () => {
        const { MeshRig, mainVLim } = await import("./effectMesh");
        const data = { textureWrap: [0, 0, 1], textureWrapV: [1, 0, 1] };
        expect(mainVLim(data, 0, 64)).toEqual([0.5 / 64, 1 - 0.5 / 64]);
        expect(mainVLim(data, 1, 64)).toEqual([-1e9, 1e9]);
        expect(mainVLim(data, 2, 64)).toEqual([-1e9, 1e9]);
        expect(mainVLim({ textureWrap: [0] }, 0, 64)).toEqual([-1e9, 1e9]);
        expect(mainVLim(data, null, 64)).toEqual([-1e9, 1e9]);
        expect(mainVLim(data, 0, 0)).toEqual([-1e9, 1e9]);
        const rig = await MeshRig.load(anim({}), "/fx", null, new AbortController().signal);
        expect(rig.items[0].mesh.shader.uniforms.uVLim).toEqual([-1e9, 1e9]);
    });

    it("each turned lookup gets FxUVRotation's (cos, -sin, sin, cos) in single precision, and the turn runs only where the behaviour switches the rotation flag on", async () => {
        const { MeshRig, rotMat } = await import("./effectMesh");
        const load = async (mat: Record<string, unknown>) => (await MeshRig.load(anim(mat as Record<string, number>, [5, 10], "ram"), "/fx", null, new AbortController().signal)).items[0].mesh.shader.uniforms as Record<string, number[] | number>;
        const u = await load({ uvRot: [90, 0, -45, 180], uvRotOn: true });
        expect(u.uRotOn).toBe(1);
        expect(u.uRotMain).toEqual(rotMat(90));
        expect(u.uRotDiss).toEqual(rotMat(0));
        expect(u.uRotAux).toEqual(rotMat(-45));
        expect(u.uRotDist).toEqual(rotMat(180));
        const f = Math.fround;
        const a = f(f(90) * f(Math.PI / 180));
        expect(u.uRotMain).toEqual([f(Math.cos(a)), -f(Math.sin(a)), f(Math.sin(a)), f(Math.cos(a))]);
        expect((u.uRotMain as number[])[0]).not.toBe(0);
        expect((await load({ uvRot: [90, 0, 0, 0] })).uRotOn).toBe(0);
    });

    it("an [imgeffect] picture fills the quads the prefab leaves to the script, and only those", async () => {
        const { MeshRig } = await import("./effectMesh");
        const data = anim({ mainFromCommand: 1 });
        (data.meshes[0].mat as Record<string, unknown>).mainFromCommand = true;
        data.meshes.push({ ...data.meshes[0], mat: { color: [1, 1, 1, 1] } });
        const p = MeshRig.load(data, "/fx", null, new AbortController().signal, "/cg/66_i09.png");
        for (let i = 0; i < 4 && images.length === 0; i++) await Promise.resolve();
        expect(images.map((i) => i.src)).toEqual(["/cg/66_i09.png"]);
        images[0].onload?.();
        const rig = await p;
        const base = (k: number) => (rig.items[k].mesh.shader.uniforms.uMain as { baseTexture: unknown }).baseTexture;
        expect(base(0)).toBe(baseTextures.at(-1));
        expect(base(1)).not.toBe(baseTextures.at(-1));
    });

    it("an [imgeffect] quad whose picture fails to load draws nothing, not white", async () => {
        const { MeshRig } = await import("./effectMesh");
        const data = anim({});
        (data.meshes[0].mat as Record<string, unknown>).mainFromCommand = true;
        const p = MeshRig.load(data, "/fx", null, new AbortController().signal, "/cg/missing.png");
        for (let i = 0; i < 4 && images.length === 0; i++) await Promise.resolve();
        images[0].onerror?.();
        const rig = await p;
        expect(rig.items[0].mesh.visible).toBe(false);
        rig.update(0.1);
        expect(rig.items[0].mesh.visible).toBe(false);
    });

    it("a mesh the export holds draws nothing, and one beside it draws", async () => {
        const { MeshRig } = await import("./effectMesh");
        const data = anim({});
        data.meshes.push({ ...data.meshes[0], name: "held", held: "materialTrack" });
        const rig = await MeshRig.load(data, "/fx", null, new AbortController().signal);
        rig.update(0.1);
        expect(rig.items.map((it) => it.mesh.visible)).toEqual([true, false]);
    });

    it("a mesh whose material culls a face draws only the triangles the cull leaves, and nothing when it leaves none", async () => {
        const { MeshRig } = await import("./effectMesh");
        const one = (cull: number | undefined, idx = [0, 1, 2], pos = [0, 0, 0, 1, 0, 0, 1, 1, 0]) => {
            const data = anim({});
            data.meshes[0] = { ...data.meshes[0], idx, pos, uv: pos.flatMap((_, i) => (i % 3 === 2 ? [] : [0])), ...(cull === undefined ? {} : { cull }) };
            return data;
        };
        const shown = async (data: AnimData, turn: [number, number, number] | null) => {
            const rig = await MeshRig.load(data, "/fx", turn, new AbortController().signal);
            rig.update(0.1);
            const it = rig.items[0];
            return [it.mesh.visible, it.faces ? Array.from(it.faces.data as unknown as Uint16Array) : null];
        };
        expect(await shown(one(undefined), null)).toEqual([true, null]);
        expect(await shown(one(0), [0, 180, 0])).toEqual([true, null]);
        expect((await shown(one(2), null))[0]).toBe(false);
        expect(await shown(one(2), [0, 180, 0])).toEqual([true, [0, 1, 2]]);
        expect(await shown(one(1), null)).toEqual([true, [0, 1, 2]]);
        expect((await shown(one(1), [0, 180, 0]))[0]).toBe(false);
        const both = [0, 1, 2, 0, 2, 3, 0, 3, 2];
        const square = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0];
        expect(await shown(one(2, both, square), null)).toEqual([true, [0, 3, 2]]);
        expect(await shown(one(1, both, square), null)).toEqual([true, [0, 1, 2, 0, 2, 3]]);
        expect(await shown(one(2, both, square), [180, 0, 0])).toEqual([true, [0, 1, 2, 0, 2, 3]]);
    });

    it("a trail mesh draws a ribbon behind its moving node, as wide as its multiplier, and nothing once every point has outlived the trail time", async () => {
        const { MeshRig } = await import("./effectMesh");
        const data = anim({ trailTime: 0.5, trailWidth: 0.1 });
        data.meshes[0] = { ...data.meshes[0], pos: [], uv: [], idx: [], trail: { minVertexDistance: 0, emitting: true, width: [[0, 1, 0, 0]], colors: [], alphas: [], unit: 100, peak: 1, eye: 99.7 } };
        const still: [number, number][] = [[0, 0]];
        data.clips = [
            {
                name: "go",
                length: 1,
                loop: false,
                tracks: [
                    {
                        node: 0,
                        prop: "pos",
                        keys: [
                            [
                                [0, 0],
                                [0.2, 60],
                            ],
                            still,
                            still,
                        ],
                    },
                ],
            },
        ];
        data.animators = [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "go", clip: 0, loop: false, speed: 1, transitions: [] }] }];
        const rig = await MeshRig.load(data, "/fx", null, new AbortController().signal);
        const it = rig.items[0];
        const xy = () => Array.from(it.positions.data as unknown as Float32Array).map((v) => Math.round(v * 1e3) / 1e3 + 0);
        expect(it.mesh.visible).toBe(false);
        rig.update(0.05);
        expect(it.mesh.visible).toBe(false);
        rig.update(0.05);
        expect(it.mesh.visible).toBe(true);
        expect(xy()).toEqual([30, -5, 30, 5, 30, -5, 30, 5, 15, -5, 15, 5]);
        rig.update(0.1);
        expect(xy()).toHaveLength(16);
        rig.update(0.6);
        expect(it.mesh.visible).toBe(false);
    });

    it("a held mesh and a held renderer are counted by the name that holds them", async () => {
        const { MeshRig } = await import("./effectMesh");
        const { storyNeedCounters } = await import("./storyNeeds");
        const data = anim({});
        data.meshes.push({ ...data.meshes[0], name: "garbled", held: "meshDecode" });
        data.held = [{ node: 0, name: "trail_1", class: "TrailRenderer", need: "trailRenderer" }];
        const before = { ...storyNeedCounters.byNeed };
        const rig = await MeshRig.load(data, "/fx", null, new AbortController().signal);
        expect(rig.items).toHaveLength(2);
        expect((storyNeedCounters.byNeed.meshDecode ?? 0) - (before.meshDecode ?? 0)).toBe(1);
        expect((storyNeedCounters.byNeed.trailRenderer ?? 0) - (before.trailRenderer ?? 0)).toBe(1);
    });

    it("a grab mesh draws through the grab program: the export's values and maps, the vertices its vertex stage moves, each map's own wrap, and the clock as _Time", async () => {
        const { MeshRig } = await import("./effectMesh");
        const { GRAB_VERT, grabFragment } = await import("#/components/operators/detail/impl/components/dynillust/grabPass");
        const { storyNeedCounters } = await import("./storyNeeds");
        const grab = { kind: "once", intensity: 0.1, dirMode: 1, dir: [0.5, 0, 0], mask: 1, noiseSpeed: [-30, -30, 0, 0] };
        const data = anim({ dist: 1, aux: 2, distST: [6, 5, 0, 0], auxST: [1, -1, 0, 0.04], grab } as unknown as Record<string, number>, [1, 0], "grab", { pass: { srcRGB: 1, dstRGB: 0, srcA: 1, dstA: 0, opRGB: 0, opA: 0, colorMask: 15 } });
        data.textureWrap = [0, 1, 2];
        const before = storyNeedCounters.byNeed.meshProgram ?? 0;
        const p = MeshRig.load(data, "/fx", null, new AbortController().signal);
        for (let i = 0; i < 4 && images.length < 2; i++) await Promise.resolve();
        for (const img of images) img.onload?.();
        const rig = await p;
        const it = rig.items[0];
        const shader = it.mesh.shader as unknown as { vertex: string; fragment: string; uniforms: Record<string, unknown> };
        expect([shader.vertex, shader.fragment]).toEqual([GRAB_VERT, grabFragment("once")]);
        expect(it.blank).toBe(false);
        expect((storyNeedCounters.byNeed.meshProgram ?? 0) - before).toBe(0);
        const u = shader.uniforms;
        expect([u.uIntensity, u.uDirMode, u.uMask, u.uNoiseSpeed, u.uDistST, u.uMaskST, u.uMaskWrap, u.uDisturWrap, u.uSimple]).toEqual([Math.fround(0.1), 1, 1, [-30, -30], [6, 5, 0, 0], [1, -1, 0, Math.fround(0.04)], [2, 2], [1, 1], 0]);
        rig.update(0.5);
        expect([...(it.grab?.moved.data as unknown as Float32Array)].map((v) => v + 0)).toEqual([0.5, 0, 1.5, 0, 1.5, -1]);
        expect([u.uTimeX, u.uTimeY, u.uDistST, u.uMaskST]).toEqual([Math.fround(0.5 / 20), 0.5, [6, 5, 0, 0], [1, -1, 0, 0.04]]);
        expect((it.mesh as unknown as { grab: string }).grab).toBe("once");
    });

    it("a grab mesh takes its copy of the target before every draw it makes, once a frame for GrabPassOnce, and draws nothing when there is no copy to sample", async () => {
        const { MeshRig } = await import("./effectMesh");
        const render = (mesh: unknown) => (mesh as { _render(r: unknown): void })._render({});
        const mat = (kind: string) => ({ grab: { kind, intensity: 0.04 } }) as unknown as Record<string, number>;
        grabDraws.length = 0;
        const simple = await MeshRig.load(anim(mat("simple"), [1, 0], "grab", { extraDraws: 1 }), "/fx", null, new AbortController().signal);
        const mesh = simple.items[0].mesh as unknown as { draws: number };
        render(mesh);
        expect([grabDraws.map((d) => d.once), mesh.draws]).toEqual([[false, false], 2]);
        const once = await MeshRig.load(anim(mat("once"), [1, 0], "grab"), "/fx", null, new AbortController().signal);
        render(once.items[0].mesh);
        expect(grabDraws.map((d) => d.once)).toEqual([false, false, true]);
        grabAnswer.ok = false;
        const before = mesh.draws;
        render(mesh);
        expect(mesh.draws).toBe(before);
        grabAnswer.ok = true;
        const plain = await MeshRig.load(anim({}, [5, 10], "plain"), "/fx", null, new AbortController().signal);
        const seen = grabDraws.length;
        render(plain.items[0].mesh);
        expect(grabDraws).toHaveLength(seen);
    });

    it("an L2D grab mesh runs the once program on a copy per draw, its vertices moved away from _DisturbCenter + _ParticleSystemPositionWS", async () => {
        const { MeshRig } = await import("./effectMesh");
        const { GRAB_VERT, grabFragment, grabMove, grabParams } = await import("#/components/operators/detail/impl/components/dynillust/grabPass");
        const grab = { kind: "l2d", intensity: 0.02, dirMode: 2, center: [0.5, 0, 0], posWS: [0.25, 0, 0] };
        const rig = await MeshRig.load(anim({ grab } as unknown as Record<string, number>, [1, 0], "grab", { extraDraws: 1 }), "/fx", null, new AbortController().signal);
        const it = rig.items[0];
        const shader = it.mesh.shader as unknown as { vertex: string; fragment: string; uniforms: Record<string, unknown> };
        expect([shader.vertex, shader.fragment, shader.uniforms.uSimple]).toEqual([GRAB_VERT, grabFragment("once"), 0]);
        rig.update(0.5);
        const third = grabMove(grabParams(grab as never), [1, 1, 0]);
        expect([...(it.grab?.moved.data as unknown as Float32Array)].map((v) => v + 0)).toEqual([-1, 0, 2, 0, Math.fround(third[0]), Math.fround(-third[1])]);
        expect([grabMove(grabParams({ ...grab, kind: "once" } as never), [0.625, 0, 0])[0], grabMove(grabParams(grab as never), [0.625, 0, 0])[0]]).toEqual([1.625, -0.375]);
        grabDraws.length = 0;
        (it.mesh as unknown as { _render(r: unknown): void })._render({});
        expect(grabDraws.map((d) => d.once)).toEqual([false, false]);
    });

    it("a grab mesh whose export wrote no block is a mesh with no ported program, and a held one draws nothing", async () => {
        const { MeshRig } = await import("./effectMesh");
        const { storyNeedCounters } = await import("./storyNeeds");
        const before = { ...storyNeedCounters.byNeed };
        const bare = await MeshRig.load(anim({}, [1, 0], "grab"), "/fx", null, new AbortController().signal);
        expect(bare.items[0].blank).toBe(true);
        expect((storyNeedCounters.byNeed.meshProgram ?? 0) - (before.meshProgram ?? 0)).toBe(1);
        const held = await MeshRig.load(anim({ grab: { kind: "simple", intensity: 0.04 } } as unknown as Record<string, number>, [1, 0], "grab", { held: "grabProgram" }), "/fx", null, new AbortController().signal);
        expect(held.items[0].blank).toBe(true);
        expect((storyNeedCounters.byNeed.grabProgram ?? 0) - (before.grabProgram ?? 0)).toBe(1);
    });

    it("a texture that fails frees the ones already loaded and ignores the ones still coming", async () => {
        const { MeshRig } = await import("./effectMesh");
        const white = baseTextures.length;
        const p = MeshRig.load(anim({ main: 0, diss: 1, aux: 2 }), "/fx", null, new AbortController().signal);
        const rejected = expect(p).rejects.toThrow("texture /fx/b.png");
        expect(images.map((i) => i.src)).toEqual(["/fx/a.png", "/fx/b.png", "/fx/c.png"]);
        images[0].onload?.();
        await Promise.resolve();
        expect(baseTextures).toHaveLength(white + 1);
        images[1].onerror?.();
        await rejected;
        expect(baseTextures[white].destroyed).toBe(true);
        images[2].onload?.();
        await Promise.resolve();
        await Promise.resolve();
        expect(baseTextures).toHaveLength(white + 1);
    });
});
