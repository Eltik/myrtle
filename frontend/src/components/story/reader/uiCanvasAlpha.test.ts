import type { Container, Mesh, Shader, Sprite } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canvasByte, inheritedAlpha, layoutUi, type NodePose, poseAt, type UiDoc, type UiMaterial, type UiNode } from "#/lib/story/uiPrefab";
import fixture from "./uiCanvasAlpha.fixture.json";
import walkFixture from "./uiVertexColour.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const PIXI = await import("pixi.js");
const { UiPrefabRig, PROGRAM_READS, batchByte, emitterState, holderAlpha } = await import("./uiPrefabRig");

afterEach(() => vi.unstubAllGlobals());

const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const STAGE = (x: number, y: number): [number, number] => [x + 640, 360 - y];
const KS = fixture.rig.k;
type Group = [number, boolean, boolean] | null;
const f32 = (bits: number): number => new Float32Array(new Uint32Array([bits]).buffer)[0];

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

/** A doc whose nodes nest from the outermost group (node 0) to the innermost (the last node), each group as the export writes it: an alpha only when enabled. */
function chainDoc(groups: readonly Group[]): UiDoc {
    const outer = [...groups].reverse();
    const nodes = outer.map((g, i) => node(`n${i}`, i === 0 ? null : i - 1, g?.[1] ? { alpha: g[0], ...(g[2] ? { ignoreParentGroups: true } : {}) } : {}));
    return { version: 1, name: "chain", reference: [1280, 720], textures: [], nodes, clips: [], entries: [], unhonoured: {} } as unknown as UiDoc;
}

function system(name: string, k: number, port: boolean) {
    return {
        name,
        blend: "normal",
        renderMode: "billboard",
        tex: 0,
        duration: 5,
        looping: true,
        maxParticles: 4,
        lifetime: { mode: "const", v: 50 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", r: 0.8, g: 0.4, b: 0.2, a: k / 255 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        uiNode: 3,
        storyNeeds: port ? ["stepAge"] : ["stepAge", "uiHeadBlend"],
        ...(port ? { displayTex: true } : {}),
    };
}

function material(name: string): UiMaterial {
    return { name, shader: "Torappu/UI/AlphaBlend", blend: [5, 10], floats: {}, colors: { _TintColor: [0.411, 0.411, 0.411, 1] }, textures: { _MainTex: { tex: 0, st: [1, 1, 0, 0], default: "white" } }, keywords: [] } as UiMaterial;
}

function scrolling(name: string): UiMaterial {
    const reads = PROGRAM_READS["Torappu/UI/UI-Fx-Common"];
    const floats = { ...Object.fromEntries(reads.floats.map((k) => [k, 0])), _BaseTex_SpeedU: 0.3, _BaseTex_SpeedV: -0.6 };
    const colors = Object.fromEntries(reads.colors.map((k) => [k, [1, 1, 1, 1]]));
    const textures = Object.fromEntries(reads.textures.map((k) => [k, { tex: null, st: [1, 1, 0, 0], default: "white" }]));
    return { name, shader: "Torappu/UI/UI-Fx-Common", blend: [5, 10], floats, colors, textures, keywords: [] } as unknown as UiMaterial;
}

/** Root (outer group), mid (group), the UIParticle node (inner group) with a plain and a ported head per byte, and an Image per byte beside the systems' node. */
async function fadingRig(port: (name: string) => UiMaterial = material, ks: readonly number[] = KS, plainOnly = false) {
    const ported = plainOnly ? [] : ks;
    const systems = [...ks.map((k) => system(`plain${k}`, k, false)), ...ported.map((k) => system(`port${k}`, k, true))];
    const materials = Object.fromEntries(ported.map((k, i) => [String(ks.length + i), port(`port${k}`)]));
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
    const images = ported.map((k) => node(`img${k}`, 2, { graphic: { kind: "image", enabled: true, color: [1, 1, 1, k / 255], maskable: true, material: null } as UiNode["graphic"] }));
    const doc = {
        version: 1,
        name: "kv",
        reference: [1280, 720],
        textures: ["h.png"],
        textureWrap: [[1, 1]],
        nodes: [node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("mid", 0, { alpha: 1 }), node("uip", 1, { alpha: 1, particles: { file: "kv[ui]/p1[particles].json", systems: systems.map((s) => s.name), materials } }), node("sys", 2), ...images],
        clips: [],
        entries: [],
        unhonoured: {},
    } as unknown as UiDoc;
    const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
    const stage = new PIXI.Container();
    stage.addChild(rig.container);
    for (let i = 0; i < 4; i++) rig.pose(null, 0, VIEW, STAGE, i / 60);
    return { rig, stage };
}

type Rig = Awaited<ReturnType<typeof fadingRig>>["rig"];

/** The alpha byte PIXI's batch packs for a sprite: `Color.toPremultiplied(min(worldAlpha, 1), straight texture)`, its top byte. */
function batchStored(s: Sprite): number {
    const argb = PIXI.Color.shared.setValue((s as unknown as { _tintRGB: number })._tintRGB).toPremultiplied(Math.min(s.worldAlpha, 1), s.texture.baseTexture.alphaMode > 0);
    return argb >>> 24;
}

function plainBytes(rig: Rig, stage: Container, count = KS.length): number[] {
    stage.enableTempParent();
    stage.updateTransform();
    stage.disableTempParent(null as unknown as Container);
    const kids = (rig.emitters[0].running?.foreground.children ?? []).filter((c) => !(c as Mesh<Shader>).shader) as Container[];
    return kids.slice(0, count).map((c) => {
        const live = c.children.filter((k): k is Sprite => k instanceof PIXI.Sprite && k.visible);
        const bytes = new Set(live.map(batchStored));
        expect(live.length).toBe(3);
        expect(bytes.size).toBe(1);
        return [...bytes][0];
    });
}

function portBytes(rig: Rig): number[] {
    const meshes = (rig.emitters[0].running?.foreground.children ?? []).filter((k) => (k as Mesh<Shader>).shader?.uniforms?.uVertexColor !== undefined) as Mesh<Shader>[];
    expect(meshes.length).toBe(KS.length);
    return meshes.map((m) => {
        const data = m.geometry.getBuffer("aVertexPosition").data as unknown as Float32Array;
        const bytes = new Set<number>();
        for (let v = 0; v < (m.size / 6) * 4; v++) bytes.add(Math.round(data[v * 8 + 7] * 255));
        expect(bytes.size).toBe(1);
        return [...bytes][0];
    });
}

function graphicBytes(rig: Rig): number[] {
    return KS.map((_, i) => {
        const mesh = rig.meshOf(4 + i) as Mesh<Shader>;
        const col = mesh.geometry.getBuffer("aColor").data as unknown as Float32Array;
        return Math.round(col[3] * 255);
    });
}

describe("the inherited CanvasGroup alpha on a UI vertex, as the canvas' batch job writes it", () => {
    it("stores the engine's byte for every vertex alpha byte under each of the fixture's inherited alphas", () => {
        const { alphas, bytes } = fixture.vertex;
        expect(alphas.length).toBe(327);
        let split = 0;
        alphas.forEach((a, i) => {
            for (let k = 0; k < 256; k++) {
                expect(canvasByte(k, a), `k=${k} a=${a}`).toBe(bytes[i][k]);
                if (bytes[i][k] !== Math.round(Math.min(1, (k / 255) * a) * 255)) split++;
            }
        });
        expect(split).toBeGreaterThan(0);
    });

    it("forms the inherited alpha as the engine does: a single-precision product from the node's own group up, past disabled groups, ending at one that ignores its parents", () => {
        expect(fixture.chains.length).toBe(300);
        for (const row of fixture.chains) {
            const groups = row.groups as unknown as Group[];
            const doc = chainDoc(groups);
            const leaf = doc.nodes.length - 1;
            const pose = poseAt(doc, null, 0);
            expect(layoutUi(doc, pose, VIEW)[leaf].alpha, JSON.stringify(row)).toBe(row.inherited);
            expect(inheritedAlpha(doc, pose, leaf)).toBe(row.inherited);
        }
    });

    it("multiplies a group's alpha outside [0, 1] unclamped, as a clip stores it", () => {
        const doc = chainDoc([
            [0.5, true, false],
            [1, true, false],
        ]);
        const pose = poseAt(doc, null, 0) as NodePose[];
        pose[0].alpha = 1.5;
        pose[1].alpha = -0.25;
        expect(inheritedAlpha(doc, pose, 1)).toBe(-0.375);
        pose[1].alpha = 0.5;
        expect(inheritedAlpha(doc, pose, 1)).toBe(0.75);
    });

    it("writes the engine's byte through the plain batch, the port and a UI graphic under an inherited alpha above 1, and draws nothing at or below 0 while the systems keep simulating", async () => {
        const { rig, stage } = await fadingRig();
        const above = walkFixture.walk.filter((r) => r.chain.length === 1 && r.chain[0][0][1] === 1 && f32(r.chain[0][0][0] as number) > 1);
        expect(above.length).toBeGreaterThan(1);
        for (const row of above) {
            const g = f32(row.chain[0][0][0] as number);
            const placed = rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, (p) => {
                p[0].alpha = g;
            });
            expect(placed[3].alpha).toBe(g);
            const want = KS.map((k) => row.bytes[k]);
            expect(plainBytes(rig, stage), `G ${g}`).toEqual(want);
            expect(portBytes(rig), `G ${g}`).toEqual(want);
            expect(graphicBytes(rig), `G ${g}`).toEqual(want);
        }
        for (const g of [-0.5, Number.NaN]) {
            const placed = rig.pose(null, 0, VIEW, STAGE, 5 / 60, false, (p) => {
                p[0].alpha = g;
            });
            expect(emitterState(placed[2])).toBe("on");
            expect(rig.emitters[0].holder.alpha).toBe(0);
            expect(KS.every((_, i) => !rig.meshOf(4 + i)?.visible)).toBe(true);
        }
        rig.destroy();
    });

    it("stores canvasByte(k, G) through the plain batch for every vertex alpha byte under every kind of inherited alpha: above 1, overflowed, negative, zero, infinite and NaN", async () => {
        const ks = Array.from({ length: 256 }, (_, k) => k);
        const { rig, stage } = await fadingRig(material, ks, true);
        const huge = 3.4028234663852886e38;
        const gs = [0.5, 1, 1.75, -0.25, 0, -0, 1e-4, Math.fround(1.00000007e-5), 3, 1e30, huge, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN];
        for (const g of gs) {
            const placed = rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, (p) => {
                p[0].alpha = g;
            });
            expect(Object.is(placed[3].alpha, Math.fround(g)), `G ${g}`).toBe(true);
            expect(plainBytes(rig, stage, 256), `G ${g}`).toEqual(ks.map((k) => canvasByte(k, g)));
            const sprites = (rig.emitters[0].running?.foreground.children ?? []).flatMap((c) => (c as Container).children ?? []).filter((k): k is Sprite => k instanceof PIXI.Sprite);
            expect(
                sprites.every((s) => Number.isFinite(s.alpha)),
                `G ${g}: finite sprite alphas`,
            ).toBe(true);
        }
        rig.destroy();
    });

    it("keeps a holder's own alpha finite and never negative whatever the inherited alpha", () => {
        for (const [g, want] of [
            [0.5, 0.5],
            [1.75, 1.75],
            [1e30, 1e30],
            [Number.POSITIVE_INFINITY, 1],
            [Number.NEGATIVE_INFINITY, 0],
            [Number.NaN, 0],
            [-0.25, 0],
            [0, 0],
            [-0, 0],
        ] as const)
            expect(holderAlpha(g), `G ${g}`).toBe(want);
    });

    it("writes the engine's byte through the plain batch, the port and a UI graphic under one and under nested fractional groups, posing twice at one time without compounding", async () => {
        const { rig, stage } = await fadingRig();
        let seen = 0;
        for (const row of fixture.rig.rows) {
            const [inner, mid, outer] = row.groups;
            const set = (p: NodePose[]) => {
                p[0].alpha = outer;
                p[1].alpha = mid;
                p[2].alpha = inner;
            };
            rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, set);
            rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, set);
            const placed = rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, set);
            expect(placed[3].alpha, JSON.stringify(row)).toBe(row.inherited);
            expect(plainBytes(rig, stage), JSON.stringify(row)).toEqual(row.bytes);
            expect(portBytes(rig), JSON.stringify(row)).toEqual(row.bytes);
            expect(graphicBytes(rig), JSON.stringify(row)).toEqual(row.bytes);
            seen++;
        }
        expect(seen).toBe(43);
        rig.destroy();
    });

    it("hands the runtime its own sprite alphas back before it steps, draws nothing differently at an inherited alpha of 1 and stores alpha 0 at 0", async () => {
        const { rig, stage } = await fadingRig();
        const live = () => (rig.emitters[0].running?.foreground.children ?? []).flatMap((c) => (c as Container).children ?? []).filter((k): k is Sprite => k instanceof PIXI.Sprite && k.pluginName === "batch");
        const own = live().map((s) => s.alpha);
        expect(plainBytes(rig, stage)).toEqual(KS);
        rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, (p) => {
            p[2].alpha = 0.3;
        });
        expect(live().map((s) => s.alpha)).not.toEqual(own);
        rig.emitters[0].unfade();
        expect(live().map((s) => s.alpha)).toEqual(own);
        rig.pose(null, 0, VIEW, STAGE, 4 / 60);
        expect(live().map((s) => s.alpha)).toEqual(own);
        expect(plainBytes(rig, stage)).toEqual(KS);
        rig.pose(null, 0, VIEW, STAGE, 4 / 60, false, (p) => {
            p[1].alpha = 0;
        });
        expect(rig.emitters[0].holder.visible).toBe(false);
        expect(graphicBytes(rig).length).toBe(KS.length);
        expect(KS.every((_, i) => !rig.meshOf(4 + i)?.visible)).toBe(true);
        rig.destroy();
    });

    it("makes PIXI's batch store a byte B from the sprite alpha (B + 0.5) / 255 over any parent alpha, and stores trunc(alpha x 255) as its own byte", () => {
        for (const w of [1, 0.5, 0.3, 1e-3, Math.SQRT1_2]) {
            for (let b = 0; b < 256; b++) {
                const alpha = (b + 0.5) / 255 / w;
                const world = alpha * w;
                const stored = PIXI.Color.shared.setValue("white").toPremultiplied(Math.min(world, 1), false) >>> 24;
                expect(stored).toBe(b);
                expect(batchByte(world)).toBe(b);
            }
        }
        for (let b = 0; b < 256; b++) expect(batchByte(b / 255)).toBe(b);
    });
});

describe("a ported UI program's _Time.y", () => {
    it("is the stage clock in seconds: the uniform the program reads where the client reads _Time.y advances by exactly the clock's step", async () => {
        const { UI_FX_COMMON_FRAG } = await import("./uiShaders");
        for (const use of ["uv * uDistST.xy + uTime * uDistSpeed", "uBaseSpeed * uTime +", "uDissSpeed.xy * uTime", "uDissSpeed.zw * uTime"]) expect(UI_FX_COMMON_FRAG).toContain(use);
        const { rig } = await fadingRig(scrolling);
        const meshes = () => (rig.emitters[0].running?.foreground.children ?? []).filter((k) => (k as Mesh<Shader>).shader?.uniforms?.uBaseSpeed !== undefined) as Mesh<Shader>[];
        expect(meshes().length).toBe(KS.length);
        let last: number | null = null;
        for (const t of [5 / 60, 6 / 60, 0.25, 1.75, 1.75 + 1 / 60, 30.5]) {
            rig.pose(null, 0, VIEW, STAGE, t);
            for (const m of meshes()) expect(m.shader.uniforms.uTime).toBe(t);
            if (last !== null) expect(meshes()[0].shader.uniforms.uTime - last).toBe(t - last);
            last = t;
        }
        rig.destroy();
    });
});
