import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { blurParams, postBlurs, postWeightAt } from "#/lib/story/bgeffect";

const loads: Array<{ resolve: (v: unknown) => void }> = [];

vi.mock("pixi.js", () => {
    class Container {
        children: unknown[] = [];
        alpha = 1;
        sortableChildren = false;
        scale = { x: 1, set() {} };
        position = { x: 0, y: 0, set() {} };
        addChild(...c: unknown[]) {
            this.children.push(...c);
        }
        destroy() {}
    }
    class Application {
        view = document.createElement("canvas");
        stage = new Container();
        renderer = {
            resize: () => {},
            render: () => {},
            gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771 },
            state: {
                blendModes: [
                    [1, 771],
                    [1, 1],
                ],
            },
        };
        destroy() {}
    }
    return { Application, Container, Matrix: class {}, BLEND_MODES: { NORMAL: 0, ADD: 1, ADD_NPM: 18 } };
});

vi.mock("./effectMesh", () => ({ MeshRig: { load: async () => null } }));

vi.mock("#/components/operators/detail/impl/components/dynillust/particles", () => ({
    ensureAdditiveSpriteBoost: () => {},
    loadParticles: () => new Promise((resolve) => loads.push({ resolve })),
}));

const POST = { blur: { enabled: 1, blurDegree: 1, blurSpread: 1.3, resMode: 1 }, weight: 0.037, clip: { keys: [[0, 0.037] as [number, number], [3, 0.3] as [number, number], [4, 0.037] as [number, number]] } };
const RIG = { name: "$eb_dim_openeye", url: "/spine/avg/effects/background/avg_mohu/avg_mohu[particles].json", stem: "avg_mohu", layer: 1, x: 0, y: 0, seq: 4, fadeIn: 0 };
let frames: Array<(t: number) => void> = [];
const tick = (t: number) => {
    const f = frames;
    frames = [];
    for (const cb of f) cb(t);
};
const settle = async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve();
};

beforeEach(() => {
    loads.length = 0;
    frames = [];
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {}
        },
    );
    vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => frames.push(cb));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { post: POST } })));
    vi.spyOn(performance, "now").mockReturnValue(0);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("a band's post rig hands its blur to the stage", () => {
    it("publishes the rig's blur at its clip weight while it lives, and takes it back when the rig goes and when the band is destroyed", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([RIG]);
        loads[0].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        for (let ms = 100; ms <= 1500; ms += 100) tick(ms);
        const live = postBlurs.top();
        expect(live?.seq).toBe(4);
        // Somewhere on the clip's first rise: past its resting weight, short of the weight a second later.
        const [rest, later] = [0, 2.4].map((t) => blurParams(POST, postWeightAt(POST, t)) as { mix: number; rest: number });
        expect(live?.mix).toBeGreaterThan(rest.mix);
        expect(live?.mix).toBeLessThan(1);
        expect(live?.rest).toBeGreaterThanOrEqual(rest.rest);
        expect(live?.rest).toBeLessThan(later.rest);
        stage.sync([]);
        tick(1600);
        expect(postBlurs.top()).toBeNull();
        stage.sync([RIG]);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        loads.at(-1)?.resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        tick(1700);
        stage.destroy();
        expect(postBlurs.top()).toBeNull();
        expect(postBlurs.entries.size).toBe(0);
    });
});
