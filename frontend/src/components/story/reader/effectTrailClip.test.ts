import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import DOCS from "./effectTrailClip.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

vi.mock("pixi.js", async (real) => {
    const PIXI = await real<typeof import("pixi.js")>();
    class Application {
        view = document.createElement("canvas");
        stage = new PIXI.Container();
        renderer = {
            resize: () => {},
            render: () => {},
            gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771 },
            state: {
                blendModes: [
                    [1, 771],
                    [1, 1],
                    [1, 1],
                ],
            },
        };
        destroy() {}
    }
    return { ...PIXI, Application };
});

const { EffectStage, trailClip } = await import("./effectStage");
const P = await import("#/components/operators/detail/impl/components/dynillust/particles");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

describe("a clip's colour on a particle renderer reaches its trail's material", () => {
    beforeEach(() => {
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        );
        vi.stubGlobal("requestAnimationFrame", () => 1);
        vi.stubGlobal("cancelAnimationFrame", () => {});
        vi.spyOn(Math, "random").mockReturnValue(0.5);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("writes the clip's value as it stands into a Ram trail, folded on an anchor program, and gives the trail its own colour back after", () => {
        const ram = { kind: "plainDisturb", mainColor: [0.2, 0.3, 0.4, 0], amount: 0.25 };
        const t: Parameters<typeof trailClip>[0] = { ram };
        trailClip(t, false, [0.5, 0.6, 0.7, 0.4]);
        expect(ram).toMatchObject({ mainColorCurve: [[0, 0.5, 0.6, 0.7, 0.4]] });
        trailClip(t, false, null);
        expect(ram).toMatchObject({ mainColorCurve: [[0, 0.2, 0.3, 0.4, 0]] });
        trailClip(t, true, [0.75]);
        expect(ram).toMatchObject({ amountCurve: [[0, 0.75]] });
        trailClip(t, true, null);
        expect(ram).toMatchObject({ amountCurve: [[0, 0.25]] });
        const anchor = { kind: "anchor", mainColor: [1, 1, 1, 1], mainColorACtrl: 0.5 };
        trailClip({ ram: anchor }, false, [0.4, 0.4, 0.4, 0.5]);
        const k = 1 + 0.5 * (0.5 - 1);
        expect(anchor).toMatchObject({ mainColorCurve: [[0, 0.4 * k, 0.4 * k, 0.4 * k, 0.5 * k]] });
    });

    it("doubles the clip's value into a plain story trail's tint, as the program folds its x2, and clears it after", () => {
        const t: Parameters<typeof trailClip>[0] = { tint: [1, 1, 1, 1] };
        trailClip(t, false, [0.5, 0.25, 0.5, 0.125]);
        expect(t.clipTint).toEqual([1, 0.5, 1, 0.25]);
        trailClip(t, false, null);
        expect(t.clipTint).toBeNull();
        const plainless: Parameters<typeof trailClip>[0] = {};
        trailClip(plainless, false, [0.5, 0.5, 0.5, 0.5]);
        expect(plainless.clipTint).toBeUndefined();
    });

    it("draws a plain story trail with the clip's tint while it writes and the material's after, through the real emitter", async () => {
        const sys = {
            blend: "additive",
            tex: 0,
            renderMode: "billboard",
            storyExact: true,
            stepAge: true,
            birthSpread: true,
            duration: 2,
            looping: true,
            maxParticles: 10,
            lifetime: { mode: "const", v: 1 },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 10 },
            pos: [0, 0],
            emission: { enabled: true, rate: { mode: "const", v: 10 }, bursts: [] },
            trail: { tex: 0, blend: "additive", ratio: 1, lifetime: 0.5, minVertexDistance: 0, tint: [1.2, 1, 0.8, 1] },
        };
        const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
        const loaded = await P.loadParticles("/x[particles].json", "/x[particles]/");
        const e = w.__psRegs[0]?.emitters[0] as AnyE;
        w.__PS_DEBUG = false;
        const u = () => e.trailRam.shader.uniforms;
        loaded?.update(1 / 60);
        expect([...u().uHdr]).toEqual([1.2, 1, 0.8, 1]);
        e.data.trail.clipTint = [0.4, 0.6, 1, 0.5];
        loaded?.update(1 / 60);
        expect([...u().uHdr]).toEqual([0.4, 0.6, 1, 0.5]);
        expect([...u().uVertexTint]).toEqual([0.2, 0.3, 0.5, 0.25]);
        e.data.trail.clipTint = null;
        loaded?.update(1 / 60);
        expect([...u().uHdr]).toEqual([1.2, 1, 0.8, 1]);
        expect([...u().uVertexTint]).toEqual([0.6, 0.5, 0.4, 0.5]);
        loaded?.destroy();
    });

    it("avg_061_glow_01: the loop clip's tint reaches the trails of lizi01 (2) and (3) on every step, as the head's does", async () => {
        const doc = DOCS.avg_061_glow_01;
        const text = JSON.stringify(doc);
        const blobs = new Map<string, Blob>();
        Object.assign(URL, {
            createObjectURL: (b: Blob) => {
                const u = `blob:trail/${blobs.size}`;
                blobs.set(u, b);
                return u;
            },
            revokeObjectURL: () => {},
        });
        vi.stubGlobal("fetch", async (u: string) => {
            const blob = blobs.get(String(u));
            if (blob) return new Response(await blob.text());
            return String(u).endsWith(".json") ? new Response(text) : new Response(new Blob([new Uint8Array([0])]));
        });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal(
            "Image",
            class {
                constructor() {
                    const img = Object.assign(document.createElement("canvas"), { width: 1, height: 1, crossOrigin: "", onload: null as (() => void) | null });
                    Object.defineProperty(img, "src", { set: () => setTimeout(() => img.onload?.(), 0) });
                    // biome-ignore lint/correctness/noConstructorReturn: PIXI takes a canvas where jsdom's image never loads
                    return img;
                }
            },
        );
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const stem = "avg_061_glow_01";
        const effect: BgEffect = { name: `$eb_${stem}`, url: `/spine/avg/effects/background/${stem}/${stem}[particles].json`, stem, layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
        stage.sync([effect]);
        type Inst = { ready?: boolean; rig: { player: { pose(): { systems: { sys: number[]; key: string; value: number[]; trail?: boolean }[] } } } | null };
        const inst = () => (stage as unknown as { instances: Map<number, Inst> }).instances.get(1);
        for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
        const at = stage as unknown as { last: number; tick(now: number): void; systemsAt(i: unknown): AnyE[] };
        at.last = 0;
        let seen = 0;
        for (let k = 1; k <= 40; k++) {
            at.tick((k * 1000) / 60);
            const it = inst();
            const systems = at.systemsAt(it);
            for (const i of [4, 6]) {
                const head = it?.rig?.player.pose().systems.find((p) => p.key === "_TintColor" && p.sys.includes(i));
                const trail = systems[i]?.trail;
                expect(head?.trail, `system ${i} frame ${k}`).toBe(true);
                expect(trail?.clipTint, `system ${i} frame ${k}`).toEqual(head?.value.map((v) => 2 * v));
                seen++;
            }
            await new Promise((r) => setTimeout(r, 0));
        }
        expect(seen).toBe(80);
        stage.destroy();
    }, 120_000);
});
