import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import type { StepResult } from "#/lib/story/engine";
import type { StoryScript } from "#/types/generated/StoryScript";
import type { AnimData, AnimMesh, AnimPlayer } from "./effectAnim";

const apps: { renderer: { state: { blendModes: number[][] } } }[] = [];
const loads: { url: string; signal: AbortSignal; resolve: (v: unknown) => void; reject: (e: unknown) => void; destroyed: boolean; counted: boolean }[] = [];
/** When set, the mocked rig load waits for it: a step can then land between the particles' load and the rig's. */
const rigHold: { wait: Promise<void> | null } = { wait: null };

vi.mock("pixi.js", () => {
    class Container {
        children: unknown[] = [];
        alpha = 1;
        zIndex = 0;
        sortableChildren = false;
        scale = {
            x: 1,
            set(k: number) {
                this.x = k;
            },
        };
        position = {
            x: 0,
            y: 0,
            set(x: number, y: number) {
                this.x = x;
                this.y = y;
            },
        };
        destroyed = false;
        addChild(...c: unknown[]) {
            this.children.push(...c);
        }
        destroy() {
            this.destroyed = true;
        }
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
        constructor() {
            apps.push(this);
        }
        destroy() {}
    }
    class Matrix {
        constructor(
            public a = 1,
            public b = 0,
            public c = 0,
            public d = 1,
            public tx = 0,
            public ty = 0,
        ) {}
    }
    return { Application, Container, Matrix, BLEND_MODES: { NORMAL: 0, ADD: 1, ADD_NPM: 18, SCREEN_NPM: 19 } };
});

vi.mock("#/components/operators/detail/impl/components/dynillust/particles", () => ({
    ensureAdditiveSpriteBoost: () => {},
    loadParticles: (url: string, _base: string, _a: string, _b: null, _c: boolean, signal: AbortSignal, counted = true) =>
        new Promise((resolve, reject) => {
            const entry = { url, signal, resolve, reject, destroyed: false, counted };
            loads.push(entry);
        }),
}));

const rigs: {
    data: AnimData;
    turn: [number, number, number] | null;
    destroyed: boolean;
    updates: number[];
    items: { src: AnimMesh; mesh: { zIndex: number; visible: boolean } }[];
    player: InstanceType<typeof AnimPlayer>;
    travel(i: number): [number, number] | null;
    spin(i: number): unknown;
    reshape(i: number, mode: number): unknown;
}[] = [];

vi.mock("./effectMesh", async () => {
    const { AnimPlayer: Player, nodeReshape, nodeSpin, nodeTravel, restPose, worldMatrices } = await vi.importActual<typeof import("./effectAnim")>("./effectAnim");
    return {
        MeshRig: {
            load: async (data: AnimData, _base: string, turn: [number, number, number] | null = null) => {
                if (rigHold.wait) await rigHold.wait;
                const player = new Player(data);
                const worlds = () => worldMatrices(data, player.pose(), turn);
                const rest = () => worldMatrices(data, restPose(data), turn);
                const rig = {
                    data,
                    turn,
                    destroyed: false,
                    updates: [] as number[],
                    items: data.meshes.map((src) => ({ src, mesh: { zIndex: 0, visible: true } })),
                    player,
                    update(dt: number) {
                        rig.updates.push(dt);
                        player.advance(dt);
                    },
                    travel: (i: number) => nodeTravel(worlds(), rest(), i),
                    spin: (i: number) => nodeSpin(worlds(), rest(), i),
                    reshape: (i: number, mode: number) => nodeReshape(worlds(), rest(), player.pose(), restPose(data), i, mode),
                    nodeActive: (i: number) => player.pose().nodes[i]?.active ?? true,
                    destroy() {
                        rig.destroyed = true;
                    },
                };
                rigs.push(rig);
                return rig;
            },
        },
    };
});

const RAIN = "/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json";
const SNOW = "/spine/avg/effects/background/avg_snow_01/avg_snow_01[particles].json";

function effect(seq: number, url = RAIN): BgEffect {
    return { name: "$eb_rain", url, stem: "avg_rain_02", layer: 1, x: 0, y: 0, seq, fadeIn: 0 };
}

const settle = async () => {
    for (let i = 0; i < 4; i++) await Promise.resolve();
};

type SeatBox = { zIndex: number; alpha: number; destroyed: boolean; children: unknown[]; scale: { x: number }; position: { x: number; y: number } };
type Seated = { root: SeatBox; seats: { box: SeatBox }[] };
const seatsOf = (stage: unknown) => [...(stage as { instances: Map<number, Seated> }).instances.values()].flatMap((i) => i.seats.map((x) => ({ box: x.box, root: i.root })));
/** The stage's draw: the member in every seat, lowest first. */
const seated = (stage: unknown) =>
    seatsOf(stage)
        .sort((a, b) => a.box.zIndex - b.box.zIndex)
        .map((x) => x.box.children[0]);
const names = (stage: unknown) => seated(stage).map((c) => (c as { name?: string }).name);
/** Of the seats listed earlier, whether each one that is gone was destroyed and each one kept was not. */
const swept = (stage: unknown, before: ReturnType<typeof seatsOf>) => {
    const kept = new Set(seatsOf(stage).map((x) => x.box));
    return { gone: before.filter((x) => !kept.has(x.box)).length, clean: before.every((x) => x.box.destroyed === !kept.has(x.box)) };
};

function loaded(entry: (typeof loads)[number], effectHeader: Record<string, unknown> = {}) {
    const C = class {
        children: unknown[] = [];
        addChild() {}
        destroy() {}
    };
    return {
        data: { systems: [{ looping: true, duration: 5, lifetime: 2, maxParticles: 100 }], effect: effectHeader },
        hazeBehind: new C(),
        background: new C(),
        backdropWashes: [],
        foreground: new C(),
        update: (_dt: number) => {},
        destroy: () => {
            entry.destroyed = true;
        },
    };
}

function emitting(entry: (typeof loads)[number], fx: { orders?: number[]; cameraOrthoSize?: number; systems: Record<string, unknown>[] }) {
    const { systems, ...header } = fx;
    const l = loaded(entry, header);
    const kids = systems.map((x, i) => ({ name: (x.name as string | undefined) ?? `s${i}`, zIndex: 0, position: { x: 0 } }));
    const empty = { children: [] };
    return Object.assign(l, {
        data: { systems: systems.map((x) => ({ ...l.data.systems[0], ...x })), effect: header },
        foreground: { children: kids },
        background: empty,
        hazeBehind: empty,
        backdropWashes: [],
        drops: () => [],
        probe: () => kids.map((c, i) => ({ sys: i, live: 0, x: c.position.x })),
    });
}

describe("EffectStage teardown", () => {
    beforeEach(() => {
        loads.length = 0;
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        );
        vi.stubGlobal("requestAnimationFrame", () => 1);
        vi.stubGlobal("cancelAnimationFrame", () => {});
    });
    afterEach(() => vi.unstubAllGlobals());

    it("destroys a loaded effect without aborting its settled signal", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        expect(loads).toHaveLength(1);
        loads[0].resolve(loaded(loads[0]));
        await Promise.resolve();
        await Promise.resolve();
        stage.sync([]);
        expect(loads[0].destroyed).toBe(true);
        expect(loads[0].signal.aborted).toBe(false);
        stage.destroy();
    });

    it("aborts an effect still loading when it is removed", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(2)]);
        stage.sync([]);
        expect(loads[0].signal.aborted).toBe(true);
        stage.destroy();
    });

    it("drops a load that resolves after its effect was removed", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(3)]);
        stage.sync([]);
        loads[0].resolve(loaded(loads[0]));
        await settle();
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("does not refetch an effect whose JSON came back empty or missing", async () => {
        const { EffectStage, fxCounters } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const contexts = fxCounters.contexts;
        stage.sync([effect(4)]);
        loads[0].resolve(null);
        await settle();
        stage.sync([effect(4)]);
        stage.sync([effect(4)]);
        expect(loads).toHaveLength(1);
        expect(fxCounters.contexts).toBe(contexts + 1);
        stage.destroy();
    });

    it("does not refetch an effect whose load rejected, and leaves no rejection unhandled", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(5)]);
        loads[0].reject(new Error("404"));
        await settle();
        stage.sync([effect(5)]);
        expect(loads).toHaveLength(1);
        stage.destroy();
    });

    it("revives an effect that was leaving when the scene shows it live again", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(6)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 3 }));
        await settle();
        stage.sync([{ ...effect(6), gone: { sec: 1 } }]);
        expect(loads[0].destroyed).toBe(false);
        stage.sync([effect(6)]);
        expect(loads[0].destroyed).toBe(true);
        expect(loads).toHaveLength(2);
        stage.destroy();
    });

    it("replaces an instance when a reset reuses its seq for another effect", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0]));
        await settle();
        stage.sync([effect(1, SNOW)]);
        expect(loads[0].destroyed).toBe(true);
        expect(loads.map((l) => l.url)).toEqual([RAIN, SNOW]);
        stage.destroy();
    });

    it("draws additive particles over the scene without darkening it", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const modes = apps[apps.length - 1].renderer.state.blendModes;
        expect(modes[1]).toEqual([1, 1, 0, 1]);
        expect(modes[0]).toEqual([1, 771]);
        stage.destroy();
    });
});

const SPARK = "/spine/avg/effects/fx/avg_daoguang_spark_01_mid/avg_daoguang_spark_01_mid[particles].json";

function shot(seq: number, over: Partial<NonNullable<BgEffect["shot"]>> = {}): BgEffect {
    return { name: "$e_spark", url: SPARK, stem: "avg_daoguang_spark_01_mid", layer: 0, x: 10, y: 20, seq, fadeIn: 0, shot: { delay: 0, duration: null, turn: [0, 0, 0], ...over } };
}

function oneShot(entry: (typeof loads)[number], effectDuration: number | null, updates: number[]) {
    const l = loaded(entry, { effectDuration });
    l.data.systems = [{ looping: false, duration: 1, lifetime: 0.5, maxParticles: 10 }];
    l.update = (dt: number) => {
        updates.push(dt);
    };
    return l;
}

describe("EffectStage one-shots", () => {
    let frames: ((t: number) => void)[] = [];
    const tick = (t: number) => {
        const f = frames;
        frames = [];
        for (const cb of f) cb(t);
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
        vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
            frames.push(cb);
            return frames.length;
        });
        vi.stubGlobal("cancelAnimationFrame", () => {});
        vi.spyOn(performance, "now").mockReturnValue(0);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("plays to its AVGEffectItem duration after its delay while the scene holds it, then frees itself", async () => {
        const { EffectStage } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        const updates: number[] = [];
        stage.sync([shot(1, { delay: 0.2 })]);
        loads[0].resolve(oneShot(loads[0], 1.1, updates));
        await settle();
        stage.sync([shot(1, { delay: 0.2, held: true })]);
        expect(loads[0].destroyed).toBe(false);
        for (let ms = 100; ms <= 1200; ms += 100) tick(ms);
        expect(updates.length).toBe(60);
        expect(new Set(updates)).toEqual(new Set([1 / 60]));
        expect(loads[0].destroyed).toBe(false);
        tick(1300);
        tick(1400);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("a one-shot with a move slides from its point once its delay has run and rests at the target", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const moving = { ...shot(1, { delay: 0.2 }), move: { to: [110, -30] as [number, number], sec: 0.5, delay: 0.2 } };
        stage.sync([moving]);
        loads[0].resolve(oneShot(loads[0], 2, []));
        await settle();
        const at = () => [...(stage as unknown as { instances: Map<number, { root: { position: { x: number; y: number } } }> }).instances.values()].map((i) => [i.root.position.x, i.root.position.y])[0];
        expect(at()).toEqual([10, -20]);
        tick(100);
        tick(200);
        expect(at()).toEqual([10, -20]);
        tick(450);
        const [x, y] = at();
        expect(x).toBeGreaterThan(10);
        expect(x).toBeLessThan(110);
        expect(y).toBeGreaterThan(-20);
        expect(y).toBeLessThan(30);
        for (let ms = 500; ms <= 1000; ms += 100) tick(ms);
        expect(at()).toEqual([110, 30]);
        stage.destroy();
    });

    it("without a duration it ends when its last particle can have died", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1)]);
        loads[0].resolve(oneShot(loads[0], 0, []));
        await settle();
        for (let ms = 100; ms <= 1400; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(false);
        tick(1500);
        tick(1600);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("is not replayed while its step still lists it, and is once the scene has dropped it", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1)]);
        loads[0].resolve(oneShot(loads[0], 0.15, []));
        await settle();
        for (let ms = 100; ms <= 300; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(true);
        stage.sync([shot(1)]);
        expect(loads).toHaveLength(1);
        stage.sync([]);
        stage.sync([shot(1)]);
        expect(loads).toHaveLength(2);
        stage.destroy();
    });

    it("a restart plays the opening one-shot again after it played out and later steps held it", async () => {
        const { createEngine } = await import("#/lib/story/engine");
        const script = {
            id: "t",
            name: "t",
            groupId: "g",
            wordCount: 0,
            commands: [
                { kind: "effect", args: { name: "$e_spark", layer: "0" }, line: 1 },
                { kind: "text", text: "a", args: {}, line: 2 },
                { kind: "text", text: "b", args: {}, line: 3 },
            ],
            assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, effects: { $e_spark: { url: SPARK, stem: "avg_daoguang_spark_01_mid" } } },
        } as unknown as StoryScript;
        const engine = createEngine(script, { nickname: "D" });
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const play = (r: StepResult) => {
            for (const f of r.timeline) stage.sync(Object.values(f.state.bgEffects));
        };
        play(engine.begin());
        expect(loads).toHaveLength(1);
        loads[0].resolve(oneShot(loads[0], 0.15, []));
        await settle();
        for (let ms = 100; ms <= 300; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(true);
        play(engine.step());
        play(engine.step());
        expect(loads).toHaveLength(1);
        play(engine.begin());
        expect(loads).toHaveLength(2);
        stage.destroy();
    });

    it("a held one-shot whose probe failed on the network or on its JSON is not fetched again", async () => {
        const fetched: string[] = [];
        vi.stubGlobal("fetch", async (url: string) => {
            fetched.push(url);
            if (url === SPARK) throw new TypeError("network");
            return new Response("<!doctype html>");
        });
        const RING = "/spine/avg/effects/fx/avg_043_start_01/avg_043_start_01[particles].json";
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const scene = [shot(1, { held: true }), { ...shot(2, { held: true }), url: RING }];
        for (let i = 0; i < 3; i++) {
            stage.sync(scene);
            await settle();
            await new Promise((r) => setTimeout(r, 0));
        }
        expect(fetched).toEqual([SPARK, RING]);
        expect(loads).toHaveLength(0);
        stage.destroy();
    });

    it("a looping one-shot with no duration goes the moment a step back drops it, and its frames stop", async () => {
        const { EffectStage } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1)]);
        const l = loaded(loads[0]);
        loads[0].resolve(l);
        await settle();
        for (let ms = 100; ms <= 5000; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(false);
        stage.sync([shot(1, { held: true })]);
        tick(5100);
        expect(loads[0].destroyed).toBe(false);
        stage.sync([]);
        expect(loads[0].destroyed).toBe(true);
        tick(5200);
        expect(frames).toHaveLength(0);
        stage.destroy();
    });

    it("a step back to the line that issued it keeps the one copy running, never a second", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1)]);
        loads[0].resolve(loaded(loads[0]));
        await settle();
        stage.sync([shot(1, { held: true })]);
        stage.sync([shot(1)]);
        stage.sync([shot(1, { held: true })]);
        expect(loads).toHaveLength(1);
        expect(loads[0].destroyed).toBe(false);
        stage.destroy();
    });

    it("a delayed one-shot dropped by a step back before its delay never fires", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const updates: number[] = [];
        stage.sync([shot(1, { delay: 1 })]);
        loads[0].resolve(oneShot(loads[0], 0, updates));
        await settle();
        tick(100);
        tick(500);
        stage.sync([]);
        for (let ms = 600; ms <= 2000; ms += 100) tick(ms);
        expect(updates).toEqual([]);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("a held one-shot met by a replay is drawn only if it would still be up, settled past its start", async () => {
        const endless = { systems: [{ looping: true, duration: 1, lifetime: 0.5 }], effect: {} };
        const finite = { systems: [{ looping: false, duration: 1, lifetime: 0.5 }], effect: {} };
        const fetched: string[] = [];
        vi.stubGlobal("fetch", async (url: string) => {
            fetched.push(url);
            return new Response(JSON.stringify(url === SPARK ? finite : endless));
        });
        const RING = "/spine/avg/effects/fx/avg_043_start_01/avg_043_start_01[particles].json";
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1, { held: true }), { ...shot(2, { held: true }), url: RING }]);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        expect(loads.map((l) => l.url)).toEqual([RING]);
        const updates: number[] = [];
        const l = loaded(loads[0]);
        l.data.systems = [{ looping: true, duration: 1, lifetime: 0.5, maxParticles: 10 }];
        l.update = (dt: number) => {
            updates.push(dt);
        };
        loads[0].resolve(l);
        await settle();
        expect(updates.reduce((a, b) => a + b, 0)).toBeCloseTo(1.5, 9);
        stage.sync([shot(1, { held: true }), { ...shot(2, { held: true }), url: RING }]);
        expect(fetched).toHaveLength(2);
        expect(loads).toHaveLength(1);
        stage.destroy();
    });

    it("a replay landing on the step that issued a one-shot draws it only while it is still up, from where it stands", async () => {
        const finite = { systems: [{ looping: false, duration: 1, lifetime: 0.5 }], effect: {} };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(finite)));
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([
            { ...shot(1, { held: true, delay: 0.2 }), elapsed: 1.8 },
            { ...shot(2, { held: true, delay: 0.2 }), elapsed: 0.7 },
        ]);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        expect(loads).toHaveLength(1);
        const updates: number[] = [];
        loads[0].resolve(oneShot(loads[0], 0, updates));
        await settle();
        expect(updates.reduce((a, b) => a + b, 0)).toBeCloseTo(0.5, 9);
        for (let ms = 100; ms <= 900; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(false);
        tick(1000);
        tick(1100);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("a replay landing on the step that issued a layered effect starts it at its age, not settled past a whole cycle", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), held: true, elapsed: 0.4 }]);
        const updates: number[] = [];
        const l = loaded(loads[0]);
        l.update = (dt: number) => {
            updates.push(dt);
        };
        loads[0].resolve(l);
        await settle();
        expect(updates.reduce((a, b) => a + b, 0)).toBeCloseTo(0.4, 9);
        stage.destroy();
    });

    it("a clip colouring a particle renderer's material reaches its systems as a whole-emitter colour, and lets go at rest", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: { tint?: number[]; colorCurve?: unknown }[] } };
        l.data.systems = [
            { looping: true, duration: 5, lifetime: 2, maxParticles: 100, ram: { mainColor: [0.5, 0.5, 0.5, 0.8] } },
            { sort: 1, looping: true, duration: 5, lifetime: 2, maxParticles: 100, tint: [2, 2, 2, 1] },
        ] as never;
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [
                {
                    name: "fade",
                    length: 1,
                    loop: false,
                    tracks: [
                        {
                            sys: [1],
                            prop: "mat",
                            key: "_TintColor",
                            at: 3,
                            rest: [1, 1, 1, 0.5],
                            keys: [
                                [
                                    [0, 0.5],
                                    [1, 0],
                                ],
                            ],
                        },
                        {
                            sys: [0],
                            prop: "mat",
                            key: "_MainColor",
                            at: 3,
                            rest: [0.5, 0.5, 0.5, 0.8],
                            keys: [
                                [
                                    [0, 0.8],
                                    [1, 0],
                                ],
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "fade", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(l);
        await settle();
        await settle();
        tick(100);
        tick(600);
        const sys = l.data.systems as { colorCurve?: number[][] | null; ram?: { mainColorCurve?: number[][] } }[];
        expect(sys[0].colorCurve ?? null).toBeNull();
        expect(sys[0].ram?.mainColorCurve?.[0][1]).toBeCloseTo(0.5, 9);
        expect(sys[0].ram?.mainColorCurve?.[0][4]).toBeCloseTo(0.64, 6);
        expect(sys[1].colorCurve?.[0][0]).toBe(0);
        expect(sys[1].colorCurve?.[0][1]).toBe(2);
        expect(sys[1].colorCurve?.[0][4]).toBeCloseTo(0.8, 6);
        stage.destroy();
    });

    it("steps every system by the client's frame, a sixtieth of a second, whatever the display's rate", async () => {
        const { EffectStage, SIM_STEP } = await import("./effectStage");
        expect(SIM_STEP).toBe(1 / 60);
        for (const hz of [30, 60, 75, 120, 144]) {
            loads.length = 0;
            frames = [];
            const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
            const updates: number[] = [];
            stage.sync([effect(1)]);
            loads[0].resolve(oneShot(loads[0], null, updates));
            await settle();
            await settle();
            const perFrame: number[] = [];
            for (let k = 1; k <= hz; k++) {
                const before = updates.length;
                tick((k * 1000) / hz);
                perFrame.push(updates.length - before);
            }
            expect(updates.length, `${hz} Hz`).toBe(60);
            expect(new Set(updates), `${hz} Hz`).toEqual(new Set([SIM_STEP]));
            if (hz === 60) expect(new Set(perFrame)).toEqual(new Set([1]));
            if (hz === 30) expect(new Set(perFrame)).toEqual(new Set([2]));
            stage.destroy();
        }
    });

    it("a clip's main tiling reaches a plain system as the tiling of that step", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        l.data.systems = [
            { looping: true, duration: 5, lifetime: 2, maxParticles: 100 },
            { sort: 1, looping: true, duration: 5, lifetime: 2, maxParticles: 100 },
        ];
        const tiling = {
            sys: [0],
            prop: "mat" as const,
            key: "_MainTex_ST",
            at: 0,
            rest: [1, 1, 0, 0],
            keys: [
                [
                    [0, 1],
                    [1, 0.2],
                ] as [number, number][],
            ],
        };
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [{ name: "show", length: 1, loop: false, tracks: [tiling] }],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "show", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        } as never;
        loads[0].resolve(l);
        await settle();
        await settle();
        const sys = l.data.systems as { storyST?: number[] | null }[];
        tick(100);
        tick(600);
        expect(sys[0].storyST?.[0]).toBeCloseTo(0.84, 6);
        expect(sys[0].storyST?.slice(1)).toEqual([1, 0, 0]);
        expect(sys[1].storyST).toBeUndefined();
        stage.destroy();
    });

    it("a clip that drives a particle property writes each step's value into the system before that step", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        l.data.systems = [
            { looping: true, duration: 5, lifetime: 2, maxParticles: 100, startSize: { mode: "range", min: 50, max: 70 } },
            { sort: 1, looping: true, duration: 5, lifetime: 2, maxParticles: 100 },
        ];
        const line = (a: number, b: number): [number, number][][] => [
            [
                [0, a],
                [1, b],
            ],
        ];
        const size = { sys: [0], prop: "ps" as const, key: "InitialModule.startSize.scalar", at: 0, rest: [0.7], to: [{ sys: 0, path: "/startSize/max", by: 0.7 }], keys: line(0.7, 7.7) };
        const speed = { sys: [1], prop: "ps" as const, key: "simulationSpeed", at: 0, rest: [1], to: [{ sys: 1, path: "/simSpeed", k: 1 }], keys: line(1, 0.1) };
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [{ name: "show", length: 1, loop: false, tracks: [size, speed] }],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "show", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        } as never;
        const sys = l.data.systems as { startSize?: { max: number }; simSpeed?: number; storyPose?: (warm: boolean) => void }[];
        const seen: [number, number][] = [];
        l.update = () => {
            seen.push([sys[0].startSize?.max ?? 0, sys[1].simSpeed ?? 1]);
        };
        loads[0].resolve(l);
        await settle();
        await settle();
        tick(100);
        tick(600);
        const [max, pace] = seen[seen.length - 1];
        expect(seen.length).toBeGreaterThan(1);
        expect(seen[0][0]).toBeCloseTo(70 * (1 + 10 / 60), 3);
        expect(max).toBeCloseTo(70 * (1 + (10 * seen.length) / 60), 3);
        expect(pace).toBeCloseTo(1 - (0.9 * seen.length) / 60, 6);
        sys[0].storyPose?.(true);
        expect(sys[0].startSize?.max).toBeCloseTo(max, 9);
        stage.destroy();
    });

    it("a clip's _Amount reaches the Ram threshold on the controller's own clock and lets go in a state that does not key it", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        l.data.systems = [
            { looping: true, duration: 5, lifetime: 2, maxParticles: 100, ram: { kind: "disturb", mainColor: [0.5, 0.5, 0.5, 0.5], amount: 0.01 } },
            { sort: 1, looping: true, duration: 5, lifetime: 2, maxParticles: 100, ram: { kind: "dissolveCd", mainColor: [1, 1, 1, 1], amount: 0 } },
        ];
        const amount = {
            sys: [0, 1],
            prop: "mat" as const,
            key: "_Amount",
            at: 0,
            rest: [0.01],
            keys: [
                [
                    [0, 1],
                    [1, 0.2],
                ] as [number, number][],
            ],
        };
        const transition = { to: 1, conds: [], duration: 0, exitTime: 1, hasExit: true, fixed: true, offset: 0 };
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [
                { name: "show", length: 1, loop: false, tracks: [amount] },
                { name: "end", length: 1, loop: false, tracks: [] },
            ],
            animators: [
                {
                    node: 0,
                    enabled: true,
                    default: 0,
                    params: [],
                    any: [],
                    states: [
                        { name: "show", clip: 0, loop: false, speed: 1, transitions: [transition] },
                        { name: "end", clip: 1, loop: false, speed: 1, transitions: [] },
                    ],
                },
            ],
        } as never;
        loads[0].resolve(l);
        await settle();
        await settle();
        const sys = l.data.systems as { ram: { amountCurve?: number[][] | null } }[];
        tick(100);
        tick(600);
        expect(sys[0].ram.amountCurve?.[0][1]).toBeCloseTo(0.84, 6);
        expect(sys[1].ram.amountCurve ?? null).toBeNull();
        for (let ms = 700; ms <= 1500; ms += 100) tick(ms);
        expect(sys[0].ram.amountCurve ?? null).toBeNull();
        stage.destroy();
    });

    it("a system on a node its clip moves rides it: each frame's runtime update gets the node's travel as the system's bone, after the clip has stepped", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const seen: [number, number, number, number, boolean][] = [];
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        l.data.systems = [
            { looping: true, duration: 5, lifetime: 2, maxParticles: 100, pos: [10, 20], followBone: "#2" },
            { sort: 1, looping: true, duration: 5, lifetime: 2, maxParticles: 100, pos: [-5, 0], followBone: "#3" },
        ];
        l.update = ((_dt: number, find?: (k: string) => { tx: number; ty: number } | null, rest?: Map<string, unknown>) => {
            const a = find?.("#2");
            const b = find?.("#3");
            seen.push([a?.tx ?? Number.NaN, a?.ty ?? Number.NaN, b?.tx ?? Number.NaN, b?.ty ?? Number.NaN, !!rest?.has("#2") && !!rest?.has("#3")]);
        }) as never;
        const node = (name: string, parent: number | null) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("ctrl", 0), node("spark", 1), node("still", 0)],
            meshes: [],
            clips: [
                {
                    name: "slide",
                    length: 1,
                    loop: false,
                    tracks: [
                        {
                            node: 1,
                            prop: "pos",
                            keys: [
                                [
                                    [0, 0],
                                    [1, 100],
                                ],
                                [
                                    [0, 0],
                                    [1, -50],
                                ],
                                null,
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "slide", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(l);
        await settle();
        await settle();
        // Distance emission and inherited velocity count from where the opening pose puts the emitter.
        expect(seen).toEqual([[10, -20, -5, -0, true]]);
        for (let ms = 100; ms <= 500; ms += 100) tick(ms);
        const [a, b] = [seen[seen.length - 7], seen[seen.length - 1]];
        expect(a[0]).toBeCloseTo(10 + 40, 4);
        expect(a[1]).toBeCloseTo(-(20 - 20), 4);
        expect(b[0]).toBeCloseTo(10 + 50, 4);
        expect(b[1]).toBeCloseTo(-(20 - 25), 4);
        expect(a[2]).toBe(-5);
        expect(a[3]).toBe(-0);
        expect(a[4] && b[4]).toBe(true);
        stage.destroy();
    });

    it("a one-shot with only a post process is freed at its clip's end", async () => {
        const post = {
            blur: { enabled: 1, blurDegree: 1 },
            clip: {
                keys: [
                    [0, 1],
                    [0.5, 0],
                ],
                length: 0.5,
                loop: false,
            },
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { post } })));
        const { EffectStage } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1)]);
        loads[0].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        tick(100);
        expect(host.dataset.storyFxLive).toBe("1");
        for (let ms = 200; ms <= 800; ms += 100) tick(ms);
        expect(frames).toHaveLength(0);
        expect(host.querySelector("[data-story-fx-blur]")).toBeNull();
        expect(host.dataset.storyFxLive).toBe("0");
        stage.destroy();
    });

    it("act22side_07_end line 133: a post rig at its resting weight stays live with its blur left to the scene's declared exception, and the stage stops asking for frames until the scene changes", async () => {
        const post = {
            blur: { enabled: 1, blurDegree: 1, blurSpread: 1.3, resMode: 1 },
            weight: 0.037,
            clip: {
                keys: [
                    [0, 0.037],
                    [0.5, 0.3],
                    [1, 0.037],
                ],
                length: 1,
                loop: false,
            },
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { post } })));
        const { EffectStage } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        for (let ms = 100; ms <= 900; ms += 100) tick(ms);
        expect(frames.length).toBeGreaterThan(0);
        for (let ms = 1000; ms <= 1300; ms += 100) tick(ms);
        expect(frames).toHaveLength(0);
        expect(host.querySelector("[data-story-fx-blur]")).toBeNull();
        expect(host.dataset.storyFxLive).toBe("1");
        stage.sync([effect(1), { ...effect(2, SNOW), layer: 2 }]);
        expect(frames.length).toBeGreaterThan(0);
        stage.destroy();
    });

    it("the context PIXI loses on purpose when an empty band tears down does not mark a later stage lost", async () => {
        const { EffectStage, fxCounters } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        const old = host.querySelector("canvas") as HTMLCanvasElement;
        stage.sync([]);
        const losses = fxCounters.contextLosses;
        old.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        expect(fxCounters.contextLosses).toBe(losses);
        stage.sync([{ ...effect(2, SNOW) }]);
        expect(loads.map((l) => l.url)).toEqual([RAIN, SNOW]);
        stage.destroy();
    });

    it("a post rig met by a replay after its step draws no blur of its own", async () => {
        const post = {
            blur: { enabled: 1, blurDegree: 1, blurSpread: 1.3, resMode: 1 },
            weight: 0.037,
            clip: {
                keys: [
                    [0, 0.037],
                    [3, 0.3],
                    [4, 0.2],
                ],
                length: 4,
                loop: false,
            },
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { post } })));
        const { EffectStage } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), held: true }]);
        loads[0].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        expect(host.querySelector("[data-story-fx-blur]")).toBeNull();
        stage.destroy();
    });

    it("an active track stops and clears the systems under the node it turns off, and a system off at rest is not stepped until a clip turns it on", async () => {
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return `blob:${blobs.length}`;
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const node = (name: string, parent: number | null, active = true) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active });
        const sys = (name: string, n: number, extra = {}) => ({ name, looping: true, duration: 5, lifetime: 2, maxParticles: 100, node: n, tex: null, ...extra });
        const first = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[]; textures?: string[]; textureCount?: number } };
        first.data.systems = [sys("still", 1), sys("star", 3), sys("ones", 4, { restActive: false }), sys("held", 5), sys("never", 6, { restActive: false })];
        first.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("still", 0), node("fixed", 0), node("star", 2), node("ones", 0, false), node("held", 0), node("never", 0, false)],
            meshes: [],
            clips: [
                {
                    name: "c",
                    length: 1,
                    loop: false,
                    tracks: [
                        {
                            node: 2,
                            prop: "active",
                            keys: [
                                [
                                    [0, 1],
                                    [0.505, 0],
                                ],
                            ],
                        },
                        {
                            node: 4,
                            prop: "active",
                            keys: [
                                [
                                    [0, 0],
                                    [0.295, 1],
                                ],
                            ],
                        },
                        {
                            node: 5,
                            prop: "active",
                            keys: [
                                [
                                    [0, 1],
                                    [1, 1],
                                ],
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(first);
        const steps: Record<string, number> = {};
        for (let k = 1; k <= 4; k++) {
            for (let i = 0; i < 6 && loads.length <= k; i++) await settle();
            const sent = JSON.parse(await blobs[Number(loads[k].url.slice(5)) - 1].text()) as { systems: { name: string }[] };
            const l = Object.assign(loaded(loads[k]), { drops: () => [], hazeBehind: { children: [] }, background: { children: [] }, foreground: { children: [] } });
            l.data.systems = sent.systems as never;
            const names = sent.systems.map((x) => x.name).join(",");
            l.update = ((dt: number) => {
                if (dt > 0) steps[names] = (steps[names] ?? 0) + 1;
            }) as never;
            loads[k].resolve(l);
        }
        for (let i = 0; i < 6; i++) await settle();
        expect(loads[0].destroyed).toBe(true);
        const names = await Promise.all(blobs.map(async (b) => (JSON.parse(await b.text()) as { systems: { name: string }[] }).systems.map((x) => x.name).join(",")));
        expect(names).toEqual(["still,held", "star", "ones"]);
        // A set on at rest is built twice, the copy drawn and a spare for its next switch on; a set off at rest once.
        expect(loads.slice(1).map((l) => l.url)).toEqual(["blob:1", "blob:2", "blob:2", "blob:3"]);
        for (let ms = 100; ms <= 200; ms += 100) tick(ms);
        expect(steps.ones).toBeUndefined();
        expect(steps.star).toBe(12);
        for (let ms = 300; ms <= 900; ms += 100) tick(ms);
        expect(steps.star).toBe(30);
        expect(loads[2].destroyed).toBe(true);
        expect(steps.ones).toBe(37);
        expect(steps["still,held"]).toBe(54);
        stage.destroy();
    });

    it("steps nothing before the load has settled, so the emitters never latch onto a missing follow", async () => {
        const { EffectStage } = await import("./effectStage");
        let release = () => {};
        rigHold.wait = new Promise((r) => {
            release = r;
        });
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        const seen: [number, boolean][] = [];
        l.data.systems = [{ looping: true, duration: 5, lifetime: 2, maxParticles: 100, pos: [0, 0], followBone: "#1" }];
        l.update = ((dt: number, find?: unknown) => {
            seen.push([dt, !!find]);
        }) as never;
        const node = (name: string, parent: number | null) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("ctrl", 0)],
            meshes: [],
            clips: [
                {
                    name: "c",
                    length: 1,
                    loop: false,
                    tracks: [
                        {
                            node: 1,
                            prop: "pos",
                            keys: [
                                [
                                    [0, 0],
                                    [1, 100],
                                ],
                                null,
                                null,
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(l);
        await settle();
        stage.sync([effect(1), effect(2, SNOW)]);
        for (let ms = 100; ms <= 300; ms += 100) tick(ms);
        expect(seen).toEqual([]);
        release();
        rigHold.wait = null;
        await settle();
        await settle();
        tick(400);
        expect(seen.length).toBeGreaterThan(0);
        expect(seen.every(([, f]) => f)).toBe(true);
        stage.destroy();
    });

    it.each([1, 0])("gated sets draw by order and queue (%i mesh among them), a set switched back on starts late by what it missed, and its World emission is turned by the stage", async (quads) => {
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return `blob:${blobs.length}`;
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), x: 30, y: -40 }]);
        const node = (name: string, parent: number | null) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
        const sys = (name: string, n: number, extra = {}) => ({ name, looping: true, duration: 5, lifetime: 2, maxParticles: 100, node: n, tex: null, pos: [0, 0], ...extra });
        const first = loaded(loads[0], { cameraOrthoSize: 7.2 }) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        const spark = { followBone: "#3", followBoneRot: true, simulationSpace: "world", rot: 0 };
        first.data.systems = [
            sys("a", 1, { followBone: "#1", followBoneRot: true }),
            sys("spark", 3, { ...spark, renderQueue: 3100 }),
            sys("under", 1, { followBone: "#1", followBoneRot: true, sort: -1 }),
            sys("b", 1, { followBone: "#1", followBoneRot: true, renderQueue: 3100 }),
            sys("glint", 3, { ...spark, renderQueue: 3100 }),
        ];
        first.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("still", 0), node("ctrl", 0), node("spark", 2)],
            meshes: quads ? [{ ...slashAnim().meshes[0], name: "quad" }] : [],
            clips: [
                {
                    name: "c",
                    length: 2,
                    loop: false,
                    tracks: [
                        {
                            node: 2,
                            prop: "active",
                            keys: [
                                [
                                    [0, 1],
                                    [0.3, 0],
                                    [0.6, 1],
                                ],
                            ],
                        },
                        {
                            node: 2,
                            prop: "euler",
                            keys: [
                                null,
                                null,
                                [
                                    [0, 0],
                                    [1, 90],
                                    [2, 180],
                                ],
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(first);
        const made: { names: string[]; l: ReturnType<typeof loaded> & { data: { systems: { name: string; rot?: number }[] } }; steps: number[] }[] = [];
        const answer = async (k: number) => {
            for (let i = 0; i < 8 && loads.length <= k; i++) await settle();
            const sent = JSON.parse(await blobs[Number(loads[k].url.slice(5)) - 1].text()) as { systems: { name: string }[] };
            const kids = sent.systems.map((x) => ({ name: x.name, zIndex: 0, dead: false, position: { x: 0 } }));
            // Pixi takes a destroyed emitter's container out of its parent; the mock marks it.
            const fg = {
                children: [...kids],
                sortableChildren: false,
                addChild(c: (typeof kids)[number]) {
                    fg.children.splice(fg.children.indexOf(c), 1);
                    fg.children.push(c);
                },
            };
            const probe = () => kids.map((c, i) => ({ sys: i, live: 0, x: c.position.x }));
            const l = Object.assign(loaded(loads[k]), { drops: () => [], probe, hazeBehind: { children: [] }, background: { children: [] }, foreground: fg });
            const entryAt = loads[k];
            l.destroy = () => {
                entryAt.destroyed = true;
                for (const c of kids) c.dead = true;
            };
            l.data.systems = sent.systems as never;
            const entry = { names: sent.systems.map((x) => x.name), l: l as never, steps: [] as number[] };
            l.update = ((dt: number) => {
                if (dt > 0) entry.steps.push(dt);
            }) as never;
            made.push(entry);
            loads[k].resolve(l);
        };
        await answer(1);
        await answer(2);
        await answer(3);
        for (let i = 0; i < 6; i++) await settle();
        const drawn = () => names(stage).map((n) => n ?? "quad");
        // `under` follows `a` in the export and is first by its order, with or without a mesh to seat; `b` sits between the two of the gated set by its export place.
        const want = ["under", "a", ...(quads ? ["quad"] : []), "spark", "b", "glint"];
        const sat = seatsOf(stage);
        const posed = () => seatsOf(stage).map((x) => [x.box.position.x, x.box.position.y, x.box.scale.x, x.box.alpha]);
        expect(drawn()).toEqual(want);
        expect(posed()).toEqual(Array(want.length).fill([30, 40, 0.5, 1]));
        tick(100);
        tick(200);
        expect(made[1].l.data.systems[0].rot).toBeCloseTo(18, 4);
        for (let ms = 300; ms <= 600; ms += 100) tick(ms);
        // Switched back on at 0.6 s: the spare plays, stepped from that frame on; the next spare is still loading.
        for (let ms = 700; ms <= 900; ms += 100) tick(ms);
        await answer(4);
        for (let i = 0; i < 6; i++) await settle();
        const late = made[2];
        expect(late.names).toEqual(["spark", "glint"]);
        expect(made[3].names).toEqual(["spark", "glint"]);
        expect(made[3].steps).toEqual([]);
        expect(late.steps.reduce((a, b) => a + b, 0)).toBeCloseTo(0.3 + 1 / 60, 6);
        // The set switched off left its seat; the one built again sits where it did, placed as its effect is.
        expect(seated(stage).some((c) => (c as { dead?: boolean }).dead)).toBe(false);
        expect(swept(stage, sat)).toEqual({ gone: 2, clean: true });
        expect(drawn()).toEqual(want);
        expect(posed()).toEqual(Array(want.length).fill([30, 40, 0.5, 1]));
        tick(1000);
        expect(late.l.data.systems[0].rot).toBeCloseTo(90, 3);
        stage.destroy();
    });

    it("a set switched back on before its next spare is built starts late by what it missed, the switch frame's own step counted", async () => {
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return `blob:${blobs.length}`;
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const node = (name: string, parent: number | null) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
        const sys = (name: string, n: number) => ({ name, looping: true, duration: 5, lifetime: 2, maxParticles: 100, node: n, tex: null, pos: [0, 0] });
        const first = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        first.data.systems = [sys("a", 1), sys("spark", 3)];
        const flips: [number, number][] = [
            [0, 1],
            [0.3, 0],
            [0.6, 1],
            [0.9, 0],
            [1.2, 1],
        ];
        first.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("still", 0), node("ctrl", 0), node("spark", 2)],
            meshes: [],
            clips: [{ name: "c", length: 2, loop: false, tracks: [{ node: 2, prop: "active", keys: [flips] }] }],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(first);
        const steps: number[][] = [];
        const answer = async (k: number) => {
            for (let i = 0; i < 8 && loads.length <= k; i++) await settle();
            const l = Object.assign(loaded(loads[k]), { drops: () => [], hazeBehind: { children: [] }, background: { children: [] }, foreground: { children: [] } });
            const mine: number[] = [];
            steps[k] = mine;
            l.update = ((dt: number) => {
                if (dt > 0) mine.push(dt);
            }) as never;
            loads[k].resolve(l);
            for (let i = 0; i < 6; i++) await settle();
        };
        await answer(1);
        await answer(2);
        await answer(3);
        for (let ms = 100; ms <= 1500; ms += 100) tick(ms);
        expect(loads).toHaveLength(5);
        // The spare built at load played at 0.6 s from its switch frame; the next one, asked for then, lands only now, 0.3 s after the switch at 1.2 s.
        expect(steps[3].reduce((a, b) => a + b, 0)).toBeCloseTo(0.3, 6);
        await answer(4);
        expect(steps[4].reduce((a, b) => a + b, 0)).toBeCloseTo(0.3 + 1 / 60, 6);
        stage.destroy();
    });

    it("ten off/on switches of a gated set add nothing to the never-emitted census", async () => {
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return `blob:${blobs.length}`;
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        const node = (name: string, parent: number | null) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
        const sys = (name: string, n: number) => ({ name, looping: true, duration: 5, lifetime: 2, maxParticles: 100, node: n, tex: null, pos: [0, 0] });
        const first = loaded(loads[0]) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        first.data.systems = [sys("a", 1), sys("spark", 3)];
        const flips: [number, number][] = Array.from({ length: 21 }, (_, i) => [i * 0.2, i % 2 ? 0 : 1]);
        first.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("still", 0), node("ctrl", 0), node("spark", 2)],
            meshes: [],
            clips: [{ name: "c", length: 5, loop: false, tracks: [{ node: 2, prop: "active", keys: [flips] }] }],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(first);
        let answered = 1;
        const answerAll = async () => {
            for (let i = 0; i < 8; i++) await settle();
            for (; answered < loads.length; answered++) {
                const l = Object.assign(loaded(loads[answered]), { drops: () => [], hazeBehind: { children: [] }, background: { children: [] }, foreground: { children: [] } });
                loads[answered].resolve(l);
                for (let i = 0; i < 8; i++) await settle();
            }
        };
        await answerAll();
        const census = () => loads.filter((l) => l.counted).length;
        const before = census();
        const setLoads = loads.length;
        for (let ms = 100; ms <= 4300; ms += 100) {
            tick(ms);
            await answerAll();
        }
        expect(loads.length - setLoads).toBeGreaterThanOrEqual(10);
        expect(census()).toBe(before);
        stage.destroy();
    });

    it("a fade-in gives each system back its own count when a set switches on and another off during it", async () => {
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return `blob:${blobs.length}`;
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), fadeIn: 1, fadeShown: true }]);
        const node = (name: string, parent: number | null, active = true) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active });
        const sys = (name: string, n: number, max: number, extra = {}) => ({ name, looping: true, duration: 5, lifetime: 2, maxParticles: max, node: n, tex: null, ...extra });
        const first = loaded(loads[0], { fadeType: 2 }) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        first.data.systems = [sys("main", 1, 10), sys("goes", 2, 20), sys("comes", 3, 30, { restActive: false })];
        first.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("main", 0), node("goes", 0), node("comes", 0, false)],
            meshes: [],
            clips: [
                {
                    name: "c",
                    length: 2,
                    loop: false,
                    tracks: [
                        {
                            node: 2,
                            prop: "active",
                            keys: [
                                [
                                    [0, 1],
                                    [0.3, 0],
                                ],
                            ],
                        },
                        {
                            node: 3,
                            prop: "active",
                            keys: [
                                [
                                    [0, 0],
                                    [0.5, 1],
                                ],
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(first);
        const sets: Record<string, { maxParticles: number }> = {};
        for (let k = 1; k <= 4; k++) {
            for (let i = 0; i < 8 && loads.length <= k; i++) await settle();
            const sent = JSON.parse(await blobs[Number(loads[k].url.slice(5)) - 1].text()) as { systems: { name: string; maxParticles: number }[] };
            const l = Object.assign(loaded(loads[k], { fadeType: 2 }), { drops: () => [], hazeBehind: { children: [] }, background: { children: [] }, foreground: { children: [] } });
            l.data.systems = sent.systems as never;
            for (const x of sent.systems) sets[x.name] = x as never;
            loads[k].resolve(l);
        }
        for (let i = 0; i < 6; i++) await settle();
        tick(100);
        expect(sets.main.maxParticles).toBeLessThan(10);
        for (let ms = 200; ms <= 500; ms += 100) tick(ms);
        // Switched on at 0.5 s, mid fade: its first frame is capped, not at its full 30.
        expect(sets.comes.maxParticles).toBeLessThan(30);
        // Its own 30, not the 10 of the system first in the export: half way through the fade.
        expect(sets.comes.maxParticles).toBeGreaterThan(10);
        for (let ms = 600; ms <= 1500; ms += 100) tick(ms);
        expect(sets.main.maxParticles).toBe(10);
        expect(sets.comes.maxParticles).toBe(30);
        stage.destroy();
    });

    it("a set that switches on during an emission-off fade-in keeps its emission off until the fade ends", async () => {
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return `blob:${blobs.length}`;
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), fadeIn: 1, fadeShown: true }]);
        const node = (name: string, parent: number | null, active = true) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active });
        const sys = (name: string, n: number, extra = {}) => ({ name, looping: true, duration: 5, lifetime: 2, maxParticles: 10, node: n, tex: null, ...extra });
        const first = loaded(loads[0], { fadeType: 3 }) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        first.data.systems = [sys("main", 1), sys("comes", 2, { restActive: false })];
        first.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("root", null), node("main", 0), node("comes", 0, false)],
            meshes: [],
            clips: [
                {
                    name: "c",
                    length: 2,
                    loop: false,
                    tracks: [
                        {
                            node: 2,
                            prop: "active",
                            keys: [
                                [
                                    [0, 0],
                                    [0.3, 1],
                                ],
                            ],
                        },
                    ],
                },
            ],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "c", clip: 0, loop: false, speed: 1, transitions: [] }] }],
        };
        loads[0].resolve(first);
        const sets: Record<string, { looping: boolean; duration: number }> = {};
        for (let k = 1; k <= 2; k++) {
            for (let i = 0; i < 8 && loads.length <= k; i++) await settle();
            const sent = JSON.parse(await blobs[Number(loads[k].url.slice(5)) - 1].text()) as { systems: { name: string; looping: boolean; duration: number }[] };
            const l = Object.assign(loaded(loads[k], { fadeType: 3 }), { drops: () => [], hazeBehind: { children: [] }, background: { children: [] }, foreground: { children: [] } });
            l.data.systems = sent.systems as never;
            for (const x of sent.systems) sets[x.name] = x;
            loads[k].resolve(l);
        }
        for (let i = 0; i < 6; i++) await settle();
        for (let ms = 100; ms <= 500; ms += 100) tick(ms);
        expect(sets.comes).toMatchObject({ looping: false, duration: 0 });
        for (let ms = 600; ms <= 1300; ms += 100) tick(ms);
        expect(sets.comes).toMatchObject({ looping: true, duration: 5 });
        stage.destroy();
    });

    it("loads a turned prefab from its JSON turned by the cue", async () => {
        const json = {
            systems: [
                {
                    pos: [100, 0],
                    rot: 0,
                    startSpeed: { mode: "const", v: 1 },
                    startSize: { mode: "const", v: 1 },
                    cue: {
                        pos3: [100, 0, 0],
                        axes3: [
                            [1, 0, 0],
                            [0, 1, 0],
                        ],
                        dir3: null,
                        localQuad: false,
                    },
                },
            ],
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(json)));
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return "blob:turned";
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1, { turn: [0, 0, 90] })]);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        expect(loads.map((l) => l.url)).toEqual(["blob:turned"]);
        const sent = JSON.parse(await blobs[0].text());
        expect(sent.systems[0].pos[0]).toBeCloseTo(0, 9);
        expect(sent.systems[0].pos[1]).toBeCloseTo(100, 9);
        stage.destroy();
    });

    it.each([
        ["x", 0],
        ["z", 2],
    ])("a cone on a node its clip turns about %s is projected again each frame through the part of the turn its container does not take, after the cue's turn, by the stage itself", async (_axis, comp) => {
        const frame: [number, number, number][] = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ];
        const cone = { angleDeg: 30, frame3: frame, disc3: [frame[0], frame[1]], radius: 10, offset3: [0, 0, 0] };
        const json = {
            systems: [{ pos: [100, 0], rot: 0, followBone: "#1", followBoneRot: true, startSpeed: { mode: "const", v: 1 }, startSize: { mode: "const", v: 1 }, shape: {}, cue: { pos3: [100, 0, 0], axes3: [frame[0], frame[1]], dir3: null, localQuad: false, cone } }],
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(json)));
        const blobs: Blob[] = [];
        vi.stubGlobal(
            "URL",
            Object.assign(URL, {
                createObjectURL: (b: Blob) => {
                    blobs.push(b);
                    return "blob:turned";
                },
                revokeObjectURL: () => {},
            }),
        );
        const { EffectStage } = await import("./effectStage");
        const { aimCone, unityEuler } = await vi.importActual<typeof import("#/lib/story/bgeffect")>("#/lib/story/bgeffect");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1, { turn: [0, 180, 0] })]);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        const l = loaded(loads[0]) as ReturnType<typeof loaded> & { data: Record<string, unknown> };
        const sent = JSON.parse(await blobs[0].text());
        const node = (name: string, parent: number | null, pos: [number, number, number]) => ({ name, parent, pos, rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
        l.data = {
            effect: {},
            systems: sent.systems,
            anim: {
                textures: [],
                textureWrap: [],
                nodes: [node("root", null, [0, 0, 0]), node("tip", 0, [100, 0, 0])],
                meshes: [],
                clips: [
                    {
                        name: "tip",
                        length: 1,
                        loop: false,
                        tracks: [
                            {
                                node: 1,
                                prop: "euler",
                                keys: [0, 1, 2].map((k) =>
                                    k === comp
                                        ? [
                                              [0, 0],
                                              [1, 90],
                                          ]
                                        : null,
                                ),
                            },
                        ],
                    },
                ],
                animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "tip", clip: 0, loop: false, speed: 1, transitions: [] }] }],
            },
        };
        loads[0].resolve(l);
        await settle();
        await settle();
        for (let ms = 100; ms <= 500; ms += 100) tick(ms);
        const got = sent.systems[0].shape.cone3d;
        const want = { ...json.systems[0], shape: {} as { cone3d?: { axes: number[][]; disc: number[][] } } };
        const a = Math.PI / 4;
        const rx =
            comp === 0
                ? [
                      [1, 0, 0],
                      [0, Math.cos(a), -Math.sin(a)],
                      [0, Math.sin(a), Math.cos(a)],
                  ]
                : [
                      [1, 0, 0],
                      [0, 1, 0],
                      [0, 0, 1],
                  ];
        const t = unityEuler([0, 180, 0]);
        aimCone(want as never, cone as never, t.map((row) => [0, 1, 2].map((k) => row[0] * rx[0][k] + row[1] * rx[1][k] + row[2] * rx[2][k])) as never);
        const w = want.shape.cone3d;
        expect(w).toBeDefined();
        [...(w?.axes.flat() ?? []), ...(w?.disc.flat() ?? [])].forEach((v, i) => {
            expect([...got.axes.flat(), ...got.disc.flat()][i]).toBeCloseTo(v, 6);
        });
        stage.destroy();
    });

    it("reduced motion shows no one-shot", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: true });
        stage.sync([shot(1)]);
        expect(loads).toHaveLength(0);
        stage.destroy();
    });

    it("an effect with no particle system but a post process lives, holds nothing for its blur because the scene's chain draws it, and goes with its cue", async () => {
        const post = {
            blur: { enabled: 1, blurDegree: 1, blurSpread: 1.3, resMode: 1 },
            weight: 0.037,
            clip: {
                keys: [
                    [0, 0.037],
                    [3, 0.3],
                    [4, 0.037],
                ],
            },
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { post } })));
        const { EffectStage, fxCounters } = await import("./effectStage");
        const { storyNeedCounters } = await import("./storyNeeds");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        const failures = fxCounters.failures;
        const held = storyNeedCounters.byNeed.postBlur ?? 0;
        stage.sync([effect(1)]);
        loads[0].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        expect(fxCounters.failures).toBe(failures);
        expect(storyNeedCounters.byNeed.postBlur ?? 0).toBe(held);
        for (let ms = 100; ms <= 3000; ms += 100) tick(ms);
        expect(host.dataset.storyFxLive).toBe("1");
        expect(host.querySelector("[data-story-fx-blur]")).toBeNull();
        stage.sync([]);
        expect(host.dataset.storyFxLive ?? "0").toBe("0");
        stage.destroy();
    });

    it("a prefab of meshes alone plays its Animator and goes at its AVGEffectItem duration", async () => {
        const anim = slashAnim();
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { effectDuration: 1 }, anim })));
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        rigs.length = 0;
        stage.sync([shot(1)]);
        loads[0].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        expect(rigs).toHaveLength(1);
        for (let ms = 100; ms <= 900; ms += 100) tick(ms);
        expect(rigs[0].updates.length).toBe(54);
        expect(rigs[0].destroyed).toBe(false);
        tick(1000);
        tick(1100);
        expect(rigs[0].destroyed).toBe(true);
        expect(frames).toHaveLength(0);
        stage.destroy();
    });

    it("interleaves the members of two effects on one layer: client order by rank, then queue, then the effect made first", async () => {
        const { EffectStage } = await import("./effectStage");
        const { storyNeedCounters } = await import("./storyNeeds");
        type Fx = Parameters<typeof emitting>[1];
        let rings = 0;
        const two = async (first: Fx, second: Fx, over: [Partial<BgEffect>, Partial<BgEffect>] = [{}, {}]) => {
            loads.length = 0;
            const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
            stage.sync([
                { ...effect(1), ...over[0] },
                { ...effect(2, SNOW), ...over[1] },
            ]);
            // The later effect's load settles first: the order made is the script's, not the loads'.
            loads[1].resolve(emitting(loads[1], second));
            await settle();
            const alone = names(stage);
            loads[0].resolve(emitting(loads[0], first));
            await settle();
            const both = names(stage);
            rings = stage.orderCycles;
            const before = seatsOf(stage);
            (stage as unknown as { remove(seq: number): void }).remove(1);
            const left = names(stage);
            const gone = swept(stage, before);
            stage.destroy();
            return { alone, both, left, gone };
        };
        const sys = (name: string, sort: number, more: Record<string, unknown> = {}) => ({ name, sort, ...more });
        const a: Fx = { orders: [0, 30, 40], systems: [sys("a40", 40), sys("a0", 0)] };
        const b: Fx = { orders: [0, 1, 2, 3], systems: [sys("b3", 3), sys("b1", 1), sys("b0", 0)] };
        expect(await two(a, b)).toEqual({ alone: ["b0", "b1", "b3"], both: ["a0", "b0", "b1", "a40", "b3"], left: ["b0", "b1", "b3"], gone: { gone: 2, clean: true } }); // the rank among the prefab's whole order list: a40 is third of its own, under b3
        expect((await two(b, a)).both).toEqual(["b0", "a0", "b1", "a40", "b3"]);
        expect((await two({ systems: [sys("x", 0, { renderQueue: 3100 })] }, { systems: [sys("y", 0)] })).both).toEqual(["y", "x"]);
        const deep = (name: string, z: number, more: Record<string, unknown> = {}) => sys(name, 0, { pos: [10, 20], cue: { pos3: [10, 20, z] }, shape: { type: "none" }, shapeReach: "point", sortingFudge: 0, simulationSpace: "local", startSpeed: { mode: "const", v: 0 }, ...more });
        expect((await two({ systems: [deep("near", 0)] }, { systems: [deep("far", 300)] })).both).toEqual(["far", "near"]); // the farther member first, though its effect was made later
        expect((await two({ systems: [deep("first", 300)] }, { systems: [deep("second", 300)] })).both).toEqual(["first", "second"]);
        expect((await two({ systems: [deep("plain", 300)] }, { systems: [deep("fudged", 0, { sortingFudge: 50 })] })).both).toEqual(["fudged", "plain"]); // a larger fudge is farther
        expect((await two({ systems: [deep("plain", 300)] }, { systems: [deep("fudged", 0, { sortingFudge: 5 })] })).both).toEqual(["fudged", "plain"]); // this fudge outweighs the place at every scale of the set
        expect((await two({ systems: [deep("plain", 300)] }, { systems: [deep("fudged", 0, { sortingFudge: 3 })] })).both).toEqual(["plain", "fudged"]); // one depth at every scale: the effect made first
        expect((await two({ systems: [deep("known", 0)] }, { systems: [sys("unknown", 0)] })).both).toEqual(["known", "unknown"]);
        expect((await two({ systems: [deep("a near", 0), deep("a far", 300)] }, { systems: [deep("b between", 150)] })).both).toEqual(["a far", "b between", "a near"]); // each member by its own depth
        expect((await two({ systems: [sys("x", 0, { entry: 9 })] }, { systems: [sys("y", 0, { entry: 1 })] })).both).toEqual(["x", "y"]);
        expect((await two({ systems: [deep("level", 0)] }, { systems: [deep("close", 50 * 2 ** -17)] })).both).toEqual(["level", "close"]); // level at three scales of the set, a step apart at two: the effect made first
        expect((await two({ systems: [deep("level", 0)] }, { systems: [deep("behind", 0.001)] })).both).toEqual(["behind", "level"]); // a step apart at every scale of the set: the depth
        expect((await two({ systems: [deep("level", 0)] }, { systems: [deep("pulled", 100, { sortingFudge: -1 })] })).both).toEqual(["level", "pulled"]); // its fudge cancels its place at every scale of the set
        expect(rings).toBe(0);
        const loose = (name: string, entry: number) => sys(name, 0, { entry });
        expect((await two({ systems: [deep("a near", 0, { entry: 0 })] }, { systems: [loose("b loose", 0), deep("b far", 300, { entry: 1 })] })).both).toEqual(["b loose", "b far", "a near"]); // far is behind near, near before loose, loose before far: the depth pair is kept and loose goes first
        expect(rings).toBe(1);
        expect((await two({ systems: [loose("x", 0)] }, { systems: [deep("b near", 0, { entry: 0 }), loose("b loose", 1), deep("b far", 300, { entry: 2 })] })).both).toEqual(["x", "b loose", "b far", "b near"]);
        expect(rings).toBe(1); // the count is of the last arrangement, not a sum
        expect((await two({ systems: [deep("a near", 0, { entry: 0 })] }, { systems: [deep("b far", 300, { entry: 1 }), loose("b loose", 2)] })).both).toEqual(["b far", "a near", "b loose"]);
        expect(rings).toBe(0);
        expect((await two(a, b, [{ image: "pic.png" }, { image: "pic.png" }])).both).toEqual(["a0", "b0", "b1", "b3", "a40"]); // `[imgeffect]` keeps the prefab's own orders
        expect((await two(a, b, [{ layer: 2 }, { layer: 1 }])).both).toEqual(["b0", "b1", "b3", "a0", "a40"]);
        // A one-shot made before a layer's effect is under it on one order and queue.
        loads.length = 0;
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([shot(1), { ...effect(2), layer: 0 }]);
        loads[1].resolve(emitting(loads[1], { systems: [sys("rain", 0)] }));
        loads[0].resolve(emitting(loads[0], { systems: [sys("spark", 0)] }));
        await settle();
        expect(names(stage)).toEqual(["spark", "rain"]);
        stage.destroy();
        expect(Object.keys(storyNeedCounters.byNeed)).not.toContain("layerShare");
    });

    it("draws a blended pair on one order, queue and depth, in the order the renderers enter the scene", async () => {
        const { EffectStage } = await import("./effectStage");
        const { storyNeedCounters } = await import("./storyNeeds");
        const held = { ...storyNeedCounters.byNeed };
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const point = (name: string, entry: number, more: Record<string, unknown> = {}) => ({ name, entry, pos: [10, 20], cue: { pos3: [10, 20, 0] }, shapeReach: "point", sortingFudge: 0, simulationSpace: "local", shape: { type: "none" }, startSpeed: { mode: "const", v: 0 }, ...more });
        stage.sync([{ ...effect(1), x: 30, y: -40, delay: 0.5 }]);
        const l = emitting(loads[0], { cameraOrthoSize: 7.2, systems: [point("late", 52), point("first", 8), point("mid", 15), point("over", 3, { sort: 1 })] });
        loads[0].resolve(l);
        await settle();
        // Nothing is held, so the load is not built again and every system emits as exported.
        expect(loads).toHaveLength(1);
        expect(storyNeedCounters.byNeed).toEqual(held);
        expect(names(stage)).toEqual(["first", "mid", "late", "over"]);
        const scene = (apps[apps.length - 1] as unknown as { stage: { children: { children: unknown[] }[] } }).stage.children[0];
        expect(new Set(scene.children)).toEqual(new Set(seatsOf(stage).map((x) => x.box)));
        // Every seat is placed and shown as its effect is: hidden through the delay, then drawn.
        const posed = () => seatsOf(stage).map((x) => [x.box.position.x, x.box.position.y, x.box.scale.x, x.box.alpha]);
        expect(posed()).toEqual(Array(4).fill([30, 40, 0.5, 0]));
        for (let ms = 100; ms <= 800; ms += 100) tick(ms);
        expect(posed()).toEqual(Array(4).fill([30, 40, 0.5, 1]));
        stage.destroy();
    });

    it("draws a blended member beside one whose depth the files do not settle, in entry order, and holds nothing for it", async () => {
        const { EffectStage } = await import("./effectStage");
        const { storyNeedCounters } = await import("./storyNeeds");
        const held = { ...storyNeedCounters.byNeed };
        const point = (name: string, entry: number, z = 0) => ({ name, entry, pos: [10, 20], cue: { pos3: [10, 20, z] }, shapeReach: "point", sortingFudge: 0, simulationSpace: "local", shape: { type: "none" }, startSpeed: { mode: "const", v: 0 } });
        const moving = (name: string, entry: number) => ({ ...point(name, entry), shapeReach: undefined, startSpeed: { mode: "const", v: 3 } });
        const drawn = async (systems: Record<string, unknown>[]) => {
            loads.length = 0;
            const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
            stage.sync([effect(1)]);
            loads[0].resolve(emitting(loads[0], { systems }));
            await settle();
            const out = { names: names(stage), loads: loads.length, rings: stage.orderCycles };
            stage.destroy();
            return out;
        };
        expect(await drawn([moving("late", 9), point("still", 4), moving("first", 1)])).toEqual({ names: ["first", "still", "late"], loads: 1, rings: 0 });
        expect(await drawn([point("near", 1), point("far", 2, 300), moving("last", 3)])).toEqual({ names: ["far", "near", "last"], loads: 1, rings: 0 });
        expect(await drawn([point("near", 1), moving("between", 2), point("far", 3, 300)])).toEqual({ names: ["between", "far", "near"], loads: 1, rings: 1 });
        expect(await drawn([point("near", 1), point("far", 3, 300)])).toEqual({ names: ["far", "near"], loads: 1, rings: 0 });
        expect(storyNeedCounters.byNeed).toEqual(held);
    });

    it("seats meshes between the emitters by sorting order, queue and entry rank", async () => {
        const anim = slashAnim();
        anim.meshes[0].sort = 2;
        anim.meshes[0].entry = 4;
        anim.meshes[0].blend = [5, 1]; // additive, as the emitter that shares its order and queue: no tie to hold
        anim.meshes[0].aabb = [0, 0, 100, 1, 1, 0];
        anim.meshes.push({ ...anim.meshes[0], sort: 9, entry: undefined });
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        rigs.length = 0;
        stage.sync([shot(1)]);
        const l = loaded(loads[0], {});
        const fg = {
            children: [
                { zIndex: 0, position: { x: 0 } },
                { zIndex: 0, position: { x: 0 } },
                { zIndex: 0, position: { x: 0 } },
                { zIndex: 0, position: { x: 0 } },
                { zIndex: 0, position: { x: 0 } },
                { zIndex: 0, position: { x: 0 } },
                { zIndex: 0, position: { x: 0 } },
            ] as { zIndex: number; position?: { x: number } }[],
            sortableChildren: false,
            addChild(c: { zIndex: number }) {
                const at = fg.children.indexOf(c);
                if (at >= 0) fg.children.splice(at, 1);
                fg.children.push(c);
            },
        };
        const emitters = [...fg.children];
        const empty = { children: [] };
        Object.assign(l, {
            data: {
                systems: [
                    { sort: 1, looping: false, duration: 1, lifetime: 1 },
                    { sort: 9, blendOps: [5, 1], looping: false, duration: 1, lifetime: 1 },
                    { sort: 2, renderQueue: 3100, looping: false, duration: 1, lifetime: 1 },
                    { sort: 2, blendOps: [5, 1], entry: 7, looping: false, duration: 1, lifetime: 1 },
                    { sort: 2, blendOps: [5, 1], entry: 1, looping: false, duration: 1, lifetime: 1 },
                    { sort: 9, blendOps: [5, 1], looping: false, duration: 1, lifetime: 1 },
                    { sort: 2, blendOps: [5, 1], renderQueue: 2600, entry: 99, looping: false, duration: 1, lifetime: 1 },
                ],
                effect: {},
                anim,
            },
            foreground: fg,
            background: empty,
            hazeBehind: empty,
            backdropWashes: [],
            drops: () => [],
            probe: () => emitters.map((c, i) => ({ sys: i, live: 0, x: c.position?.x ?? 0 })),
        });
        loads[0].resolve(l);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        const [a, b, late, after, before, tail, early] = emitters;
        // An earlier render queue first, the mesh between the two emitters of its own order and queue, then the later queue; with no entry rank, a mesh after every system.
        expect(seated(stage)).toEqual([a, early, before, rigs[0].items[0].mesh, after, late, b, tail, rigs[0].items[1].mesh]);
        const keys = [...(stage as unknown as { instances: Map<number, { seats: { key: { depth?: number | null; at: number } }[] }> }).instances.values()][0].seats.map((x) => [x.key.at, x.key.depth == null ? null : Math.round(x.key.depth * 1e6) / 1e6]); // a seat carries its member's depth, by export index, the meshes after the systems
        expect(keys.sort((p, q) => (p[0] as number) - (q[0] as number))).toEqual([
            [0, null],
            [1, null],
            [2, null],
            [3, null],
            [4, null],
            [5, null],
            [6, null],
            [7, -101],
            [8, -101],
        ]);
        stage.destroy();
    });

    const hideRig = async (shape: "destroy" | "noDestroy" | "noEnd") => {
        const anim = slashAnim();
        anim.clips.push({ name: "end", length: 2, loop: false, tracks: [] });
        anim.animators[0].params = shape === "noEnd" ? [{ name: "end", type: 4, default: false }] : [{ name: "End", type: 4, default: false }];
        anim.animators[0].states[0].loop = true;
        anim.animators[0].states[0].transitions = [{ to: 1, conds: [{ param: shape === "noEnd" ? "end" : "End", mode: 1, threshold: 0 }], hasExit: false, exitTime: 0, duration: 0, fixed: true, offset: 0 }];
        anim.animators[0].states.push({ name: "end", clip: 1, loop: false, speed: 1, transitions: shape === "noDestroy" ? [] : [{ to: 2, conds: [], hasExit: true, exitTime: 1, duration: 0, fixed: true, offset: 0 }] });
        if (shape !== "noDestroy") anim.animators[0].states.push({ name: "destroy", clip: null, loop: true, speed: 0, transitions: [], keeps: true });
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ systems: [], effect: { fadeType: 4, effectDuration: 3 }, anim })));
        const { EffectStage, fxCounters } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        rigs.length = 0;
        stage.sync([effect(1)]);
        loads[loads.length - 1].resolve(null);
        await settle();
        await new Promise((r) => setTimeout(r, 0));
        tick(100);
        return { stage, fxCounters, speed: () => (rigs[0].player as unknown as { speedMul: number }).speedMul };
    };

    it("fadeType 4 sets End with the speed of the current state's length over the fade, plays into destroy and leaves the second frame after", async () => {
        const { stage, fxCounters, speed } = await hideRig("destroy");
        const fallbacks = fxCounters.animatorFallbacks;
        expect(rigs[0].player.currentLength()).toBe(0.5);
        stage.sync([{ ...effect(1), gone: { sec: 2 } }]);
        expect(fxCounters.animatorFallbacks).toBe(fallbacks);
        expect(speed()).toBe(0.25);
        tick(200);
        expect(rigs[0].player.stateName()).toBe("end");
        let ms = 200;
        while (rigs[0].player.stateName() !== "destroy" && ms < 20_000) {
            ms += 100;
            tick(ms);
        }
        // The end clip's two seconds at a quarter speed: eight seconds after the hide.
        expect(ms).toBeGreaterThan(8_000);
        expect(ms).toBeLessThan(8_400);
        tick(ms + 100);
        expect(rigs[0].destroyed).toBe(false);
        tick(ms + 200);
        expect(rigs[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("fadeType 4 on a controller with no destroy state sets End and the speed and is never taken down by the hide", async () => {
        const { stage, fxCounters, speed } = await hideRig("noDestroy");
        const fallbacks = fxCounters.animatorFallbacks;
        stage.sync([{ ...effect(1), gone: { sec: 1 } }]);
        expect(fxCounters.animatorFallbacks).toBe(fallbacks);
        expect(speed()).toBe(0.5);
        for (let ms = 200; ms <= 15_000; ms += 100) tick(ms);
        expect(rigs[0].player.stateName()).toBe("end");
        expect(rigs[0].destroyed).toBe(false);
        stage.destroy();
    });

    it("fadeType 4 on a controller without End: the bool lands nowhere, the speed is still set and the hide never takes it down", async () => {
        const { stage, fxCounters, speed } = await hideRig("noEnd");
        const fallbacks = fxCounters.animatorFallbacks;
        stage.sync([{ ...effect(1), gone: { sec: 1 } }]);
        expect(fxCounters.animatorFallbacks).toBe(fallbacks + 1);
        expect(speed()).toBe(0.5);
        for (let ms = 200; ms <= 15_000; ms += 100) tick(ms);
        expect(rigs[0].player.stateName()).toBe("start");
        expect(rigs[0].destroyed).toBe(false);
        stage.destroy();
    });

    it("fadeType 4 with a fade at MathUtil.GT's epsilon or under is destroyed at once, End never set; over it the length is divided by the fade in single precision", async () => {
        const { stage, speed } = await hideRig("destroy");
        rigs[0].player.setSpeed(3);
        stage.sync([{ ...effect(1), gone: { sec: Math.fround(1e-5) } }]);
        expect(speed()).toBe(3);
        expect(rigs[0].player.param("End")).toBe(false);
        expect(rigs[0].destroyed).toBe(true);
        stage.destroy();
        const again = await hideRig("destroy");
        again.stage.sync([{ ...effect(1), gone: { sec: 1.0000001e-5 } }]);
        expect(again.speed()).toBe(Math.fround(0.5 / Math.fround(1.0000001e-5)));
        again.stage.destroy();
        const single = await hideRig("destroy");
        single.stage.sync([{ ...effect(1), gone: { sec: 1.1 } }]);
        expect(single.speed()).toBe(Math.fround(0.5 / Math.fround(1.1)));
        expect(single.speed()).not.toBe(Math.fround(0.5 / 1.1));
        single.stage.destroy();
    });
});

function slashAnim(): AnimData {
    return {
        textures: ["tex/a.png"],
        textureWrap: [0],
        nodes: [{ name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
        meshes: [{ node: 0, name: "quad", sort: 0, queue: null, enabled: true, family: "plain", blend: [5, 1], pos: [0, 0, 0, 1, 0, 0, 1, 1, 0], uv: [0, 0, 1, 0, 1, 1], idx: [0, 1, 2], mat: { main: 0, color: [1, 1, 1, 1] } }],
        clips: [{ name: "start", length: 0.5, loop: false, tracks: [] }],
        animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "start", clip: 0, loop: false, speed: 1, transitions: [] }] }],
    };
}

describe("EffectStage [bgeffect] HideEffect and InitEffectShow", () => {
    let frames: ((t: number) => void)[] = [];
    const tick = (t: number) => {
        const f = frames;
        frames = [];
        for (const cb of f) cb(t);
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
        vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
            frames.push(cb);
            return frames.length;
        });
        vi.stubGlobal("cancelAnimationFrame", () => {});
        vi.spyOn(performance, "now").mockReturnValue(0);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const hidden = (seq: number, sec: number, over: Partial<BgEffect> = {}): BgEffect => ({ ...effect(seq), ...over, gone: { sec } });

    it("a type 0 layered fade (act19mini_st04 line 518) leaves the effect drawn; the clear with no layer that drops it from the scene destroys it", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        stage.sync([hidden(1, 3)]);
        for (let ms = 100; ms <= 5000; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(false);
        stage.sync([{ ...hidden(1, 3), held: true }]);
        expect(loads[0].destroyed).toBe(false);
        stage.sync([]);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("a type 2 fade ramps maxParticles down only after a fade=true show; without one the effect stays", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 2 }));
        await settle();
        stage.sync([hidden(1, 1)]);
        for (let ms = 100; ms <= 2000; ms += 100) tick(ms);
        expect(loads[0].destroyed).toBe(false);
        stage.sync([effect(2, SNOW), { ...hidden(1, 1), held: true }]);
        loads[1].resolve(loaded(loads[1], { fadeType: 2 }));
        await settle();
        stage.sync([
            { ...effect(2, SNOW), fadeShown: true, gone: { sec: 1 } },
            { ...hidden(1, 1), held: true },
        ]);
        for (let ms = 2100; ms <= 3200; ms += 100) tick(ms);
        expect(loads[1].destroyed).toBe(true);
        expect(loads[0].destroyed).toBe(false);
        stage.destroy();
    });

    it("a layered clear with no fadetime destroys the effect at once, whatever its type", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        stage.sync([hidden(1, 0)]);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("a lost WebGL context stops the clock and keeps the scene; its return rebuilds the stage with each effect as it stands", async () => {
        const { EffectStage, fxCounters } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        for (let ms = 100; ms <= 500; ms += 100) tick(ms);
        const inst = () => (stage as unknown as { instances: Map<number, { age: number; effect: BgEffect }> }).instances;
        const age = inst().get(1)?.age ?? 0;
        expect(age).toBeGreaterThan(0);
        const view = host.querySelector("canvas") as HTMLCanvasElement;
        const losses = fxCounters.contextLosses;
        const lost = new Event("webglcontextlost", { cancelable: true });
        view.dispatchEvent(lost);
        expect(lost.defaultPrevented).toBe(true);
        expect(fxCounters.contextLosses).toBe(losses + 1);
        tick(600);
        expect(inst().get(1)?.age).toBe(age);
        stage.sync([effect(1), { ...effect(2, SNOW), layer: 2 }]);
        expect(loads).toHaveLength(1);
        view.dispatchEvent(new Event("webglcontextrestored"));
        expect(loads[0].destroyed).toBe(true);
        expect(loads.map((l) => l.url)).toEqual([RAIN, RAIN, SNOW]);
        expect(inst().get(1)?.effect).toMatchObject({ seq: 1, held: true, elapsed: age });
        expect(inst().get(2)?.effect).toMatchObject({ seq: 2, held: true });
        expect(inst().get(2)?.effect.elapsed).toBeUndefined();
        stage.destroy();
    });

    /** A `[bgeffect]` issue as the engine lists it: issued `at` seconds into its step (negative: before it). */
    const issue = (seq: number, url: string, over: Partial<BgEffect> = {}): BgEffect => ({ ...effect(seq, url), at: 0, ...over });
    const C = "/spine/avg/effects/background/avg_c/avg_c[particles].json";
    const drawn = (stage: unknown, seq: number) => (stage as { instances: Map<number, unknown> }).instances.has(seq);
    const shown = (stage: unknown, seq: number) => (stage as { instances: Map<number, { root: { alpha: number } }> }).instances.get(seq)?.root.alpha === 1;
    const run = (from: number, to: number) => {
        for (let ms = from; ms <= to; ms += 100) tick(ms);
    };
    /** A on layer 1, then B with delay=2, listed at 0 s; the reader taps at 0.3 s. */
    const issueAndTap = async (stage: { sync(e: BgEffect[]): void }) => {
        stage.sync([issue(1, RAIN)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        stage.sync([issue(1, RAIN), issue(2, SNOW, { delay: 2 })]);
        loads[1].resolve(loaded(loads[1], { fadeType: 0 }));
        await settle();
        run(100, 300);
    };
    const A = (cuts: BgEffect["cuts"] = []) => issue(1, RAIN, { at: -0.32, ...(cuts.length ? { cuts } : {}) });
    const B = (cuts: BgEffect["cuts"] = []) => issue(2, SNOW, { at: -0.32, delay: 2, ...(cuts.length ? { cuts } : {}) });

    it("a delayed effect (act21side_09_end line 672) is not drawn or stepped before its delay, and the one it replaces goes only then", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([issue(1, RAIN)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        stage.sync([issue(1, RAIN), issue(2, SNOW, { delay: 1 })]);
        const updates: number[] = [];
        const l = loaded(loads[1], { fadeType: 0 });
        l.update = (dt: number) => {
            updates.push(dt);
        };
        loads[1].resolve(l);
        await settle();
        run(100, 900);
        expect(updates).toEqual([]);
        expect(loads[0].destroyed).toBe(false);
        run(1000, 1200);
        expect(updates.length).toBeGreaterThan(0);
        expect(loads[0].destroyed).toBe(true);
        stage.destroy();
    });

    it("a clear after a tap inside the delay reaches only A; B's callback lands at 2 s all the same (client: B from 2 s on)", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        await issueAndTap(stage);
        const clear = [{ id: 3, at: 0, fade: 0 }];
        stage.sync([A(clear), B(clear)]);
        tick(400);
        expect(drawn(stage, 1)).toBe(false);
        run(500, 1900);
        expect(shown(stage, 2)).toBe(false);
        run(2000, 2500);
        expect(shown(stage, 2)).toBe(true);
        stage.destroy();
    });

    it("the same clear after a slow tap, past the landing, takes B: the picture follows the reader's own time", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        await issueAndTap(stage);
        run(400, 3000);
        expect(shown(stage, 2)).toBe(true);
        expect(drawn(stage, 1)).toBe(false);
        const clear = [{ id: 3, at: 0, fade: 0 }];
        stage.sync([A(clear), B(clear)]);
        expect(drawn(stage, 2)).toBe(false);
        stage.destroy();
    });

    it("a second delayed replacement C after the tap lands at 1.3 s over A, then B's callback replaces C at 2 s (client: ends on B)", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        await issueAndTap(stage);
        stage.sync([A(), B(), issue(3, C, { delay: 1 })]);
        loads[2].resolve(loaded(loads[2], { fadeType: 0 }));
        await settle();
        run(400, 1200);
        expect(drawn(stage, 1)).toBe(true);
        run(1300, 1500);
        expect(drawn(stage, 1)).toBe(false);
        expect(shown(stage, 3)).toBe(true);
        run(1600, 2200);
        expect(drawn(stage, 3)).toBe(false);
        expect(shown(stage, 2)).toBe(true);
        stage.destroy();
    });

    it("a fadeType-0 layered hide after the tap leaves A drawn out of the dictionary, and B lands beside it (client: both drawn)", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        await issueAndTap(stage);
        const hide = [{ id: 3, at: 0, fade: 1 }];
        stage.sync([A(hide), B(hide)]);
        run(400, 2500);
        expect(drawn(stage, 1)).toBe(true);
        expect(shown(stage, 2)).toBe(true);
        stage.destroy();
    });

    it("a jump onto the halt that issues a delayed replacement shows the old effect for the wait left and the new one only after it", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([issue(1, RAIN, { at: -5, held: true }), issue(2, SNOW, { at: -0.4, delay: 1, held: true })]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        loads[1].resolve(loaded(loads[1], { fadeType: 0 }));
        await settle();
        await settle();
        const inst = (seq: number) => (stage as unknown as { instances: Map<number, { root: { alpha: number } }> }).instances.get(seq);
        run(100, 500);
        expect(inst(1)).toBeDefined();
        expect(inst(2)?.root.alpha).toBe(0);
        run(600, 800);
        expect(inst(1)).toBeUndefined();
        expect(inst(2)?.root.alpha).toBe(1);
        stage.destroy();
    });

    it("a prefab the client has and the export lacks lands as nothing: it removes the effect it replaces, loads nothing and draws nothing", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([issue(1, RAIN)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        stage.sync([issue(1, RAIN), issue(2, "", { delay: 1, blank: true })]);
        run(100, 900);
        expect(drawn(stage, 1)).toBe(true);
        run(1000, 1200);
        expect(drawn(stage, 1)).toBe(false);
        expect(drawn(stage, 2)).toBe(false);
        expect(loads.map((l) => l.url)).toEqual([RAIN]);
        stage.destroy();
    });

    it("reduced motion runs no clock, so every callback has landed: the effect a delayed one replaces is never drawn", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: true });
        stage.sync([issue(1, RAIN), issue(2, SNOW, { delay: 2 })]);
        expect(loads.map((l) => l.url)).toEqual([SNOW]);
        stage.destroy();
    });

    it("a stage built after a callback landed does not load the effect it replaced", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([issue(1, RAIN, { at: -3 }), issue(2, SNOW, { at: -2, delay: 1 })]);
        expect(loads.map((l) => l.url)).toEqual([SNOW]);
        stage.destroy();
    });

    it("a restored context rebuilds each effect from the scene and the stage clock: a hide's fade picks up where it was, a callback lands on time", async () => {
        const { EffectStage } = await import("./effectStage");
        const host = document.createElement("div");
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false });
        const A2 = (cuts: BgEffect["cuts"] = []) => issue(1, RAIN, { fadeShown: true, ...(cuts.length ? { cuts } : {}) });
        stage.sync([A2()]);
        loads[0].resolve(loaded(loads[0], { fadeType: 2 }));
        await settle();
        run(100, 200);
        const hide = [{ id: 3, at: 0, fade: 2 }];
        stage.sync([A2(hide), issue(2, SNOW, { layer: 2, delay: 1.5 })]);
        loads[1].resolve(loaded(loads[1], { fadeType: 0 }));
        await settle();
        run(300, 700);
        type Inst = { leaving: { t: number } | null; root: { alpha: number } };
        const inst = (seq: number) => (stage as unknown as { instances: Map<number, Inst> }).instances.get(seq);
        const t = inst(1)?.leaving?.t ?? 0;
        expect(t).toBeGreaterThan(0.4);
        const view = host.querySelector("canvas") as HTMLCanvasElement;
        view.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
        view.dispatchEvent(new Event("webglcontextrestored"));
        expect(loads.map((l) => l.url)).toEqual([RAIN, SNOW, RAIN, SNOW]);
        loads[2].resolve(loaded(loads[2], { fadeType: 2 }));
        loads[3].resolve(loaded(loads[3], { fadeType: 0 }));
        await settle();
        await settle();
        expect(inst(1)?.leaving?.t).toBeCloseTo(t, 9);
        expect(inst(2)?.root.alpha).toBe(0);
        run(800, 1600);
        expect(inst(2)?.root.alpha).toBe(0);
        run(1700, 1900);
        expect(inst(2)?.root.alpha).toBe(1);
        stage.destroy();
    });

    it("a replay meeting a hidden effect draws it only when its prefab's hide left it drawn, and fetches a finished one once", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([hidden(1, 3, { held: true }), hidden(2, 3, { held: true, url: SNOW })]);
        expect(loads).toHaveLength(2);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        loads[1].resolve(loaded(loads[1], { fadeType: 3 }));
        await settle();
        expect(loads[0].destroyed).toBe(false);
        expect(loads[1].destroyed).toBe(true);
        stage.sync([hidden(1, 3, { held: true }), hidden(2, 3, { held: true, url: SNOW })]);
        expect(loads).toHaveLength(2);
        stage.destroy();
    });

    it("a fade=true show of a type 2 prefab (act18mini_st03 line 649) ramps maxParticles up from the cap's floor on SmoothStep", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), fadeIn: 2, fadeShown: true }]);
        const l = loaded(loads[0], { fadeType: 2 });
        loads[0].resolve(l);
        await settle();
        const sys = l.data.systems[0];
        expect(sys.maxParticles).toBe(1);
        for (let ms = 100; ms <= 1000; ms += 100) tick(ms);
        expect(sys.maxParticles).toBe(50);
        for (let ms = 1100; ms <= 2100; ms += 100) tick(ms);
        expect(sys.maxParticles).toBe(100);
        stage.destroy();
    });

    it("a fade=true show of a type 3 prefab holds emission off for the fade, then gives it back", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1), fadeIn: 1, fadeShown: true }]);
        const l = loaded(loads[0], { fadeType: 3 });
        loads[0].resolve(l);
        await settle();
        const sys = l.data.systems[0];
        expect(sys).toMatchObject({ looping: false, duration: 0 });
        for (let ms = 100; ms <= 1100; ms += 100) tick(ms);
        expect(sys).toMatchObject({ looping: true, duration: 5 });
        stage.destroy();
    });
});

describe("an effect whose prefab root sits off the origin", () => {
    const SPOT = "/spine/avg/effects/background/avg_spotlight_01/avg_spotlight_01[particles].json";
    const cue = (x: number, y: number) => ({
        pos3: [x, y, 0],
        axes3: [
            [1, 0, 0],
            [0, 1, 0],
        ],
        dir3: null,
        localQuad: false,
    });
    const node = (name: string, parent: number | null, x: number) => ({ name, parent, pos: [x, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true });
    const spot = (entry: (typeof loads)[number]) => {
        const l = loaded(entry) as ReturnType<typeof loaded> & { data: { anim?: AnimData; systems: unknown[] } };
        l.data.systems = [
            { name: "lizi_add", looping: true, duration: 5, lifetime: 2, maxParticles: 100, pos: [-187.99998474121097, 352], cue: cue(0, 352) },
            { name: "lizi", sort: 1, looping: true, duration: 5, lifetime: 2, maxParticles: 100, pos: [-179.99998474121094, 365], cue: cue(8, 365) },
        ];
        l.data.anim = {
            textures: [],
            textureWrap: [],
            nodes: [node("AVG_spotlight_01", null, -187.99998474121094), node("bian", 0, -113)],
            meshes: [],
            clips: [{ name: "idle", length: 1, loop: true, tracks: [] }],
            animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "idle", clip: 0, loop: true, speed: 1, transitions: [] }] }],
        };
        return l;
    };
    const blobs: Blob[] = [];
    beforeEach(() => {
        loads.length = 0;
        rigs.length = 0;
        blobs.length = 0;
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        );
        vi.stubGlobal("requestAnimationFrame", () => 1);
        vi.stubGlobal("cancelAnimationFrame", () => {});
        vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b)}`, revokeObjectURL: () => {} }));
    });
    afterEach(() => vi.unstubAllGlobals());

    it("members that share one order and queue with no entry rank are held on load: the blended systems silenced in the set built again, the blended mesh by name", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1, SPOT), layer: 6 }]);
        const l = spot(loads[0]);
        const more = { looping: true, duration: 5, lifetime: 2, maxParticles: 100, pos: [0, 0], cue: cue(0, 0) };
        l.data.systems.push({ ...more, name: "tied", sort: 1 }, { ...more, name: "glow", sort: 1, blend: "additive" }, { ...more, name: "alone", sort: 9 });
        const mesh = (sort: number, blend: [number, number]) => ({ node: 1, sort, queue: null, blend }) as unknown as AnimMesh;
        (l.data.anim as AnimData).meshes = [mesh(0, [5, 10]), mesh(7, [5, 10]), mesh(1, [5, 1])];
        loads[0].resolve(l);
        await settle();
        expect(loads).toHaveLength(2);
        const sent = JSON.parse(await blobs[0].text()) as { systems: { name: string; storyNeeds?: string[]; emission?: { rate: { v: number } } }[] };
        expect(sent.systems.map((x) => [x.name, x.storyNeeds ?? null, x.emission?.rate.v ?? null])).toEqual([
            ["lizi_add", ["sortEntry"], 0],
            ["lizi", ["sortEntry"], 0],
            ["tied", ["sortEntry"], 0],
            ["glow", null, null],
            ["alone", null, null],
        ]);
        // The load handed in is left as exported.
        expect((l.data.systems as { storyNeeds?: string[] }[]).map((x) => x.storyNeeds ?? null)).toEqual([null, null, null, null, null]);
        loads[1].resolve({ ...loaded(loads[1]), data: sent });
        await settle();
        expect(rigs[0].data.meshes.map((x) => x.held ?? null)).toEqual(["sortEntry", null, null]);
        stage.destroy();
    });

    it("draws a member whose order meets a canvas only while nothing the stage shows sits on or across its order", async () => {
        const { EffectStage } = await import("./effectStage");
        const { storyNeedCounters } = await import("./storyNeeds");
        const quiet = { cg: [], effects: [], cutins: 0, interludes: 0, slotContent: [] };
        const still = { shape: { type: "none" }, shapeReach: "point", sortingFudge: 0, simulationSpace: "local", startSpeed: { mode: "const", v: 0 } };
        const run = async (fx: Record<string, unknown>, systems: Record<string, unknown>[], scenes: Record<string, unknown>[], orders = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) => {
            loads.length = 0;
            const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
            stage.sync([{ ...effect(1), ...fx } as BgEffect]);
            loads[0].resolve(emitting(loads[0], { orders, systems }));
            await settle();
            const seen = (stage as unknown as { instances: Map<number, { seats: { box: { visible?: boolean }; held: string | null }[] }> }).instances.get(1)?.seats ?? [];
            const out: unknown[] = [[loads.length, seen.map((x) => x.held)]];
            for (const sc of scenes) {
                stage.edges({ ...quiet, ...sc } as never);
                out.push(seen.map((x) => (x.box.visible === false ? x.held : null)));
            }
            stage.destroy();
            return out;
        };
        const sorts = (...ranks: number[]) => ranks.map((sort, i) => ({ name: `r${sort}`, sort, entry: i + 1 }));
        const before = { ...storyNeedCounters.byNeed };
        // Loaded whole with nothing marked, and held as crossing until the stage says what is around it.
        expect(await run({ layer: 1 }, sorts(0, 8, 9, 11), [{}, { cg: [2] }, { cg: [2] }, { cg: [3] }, { effects: [{ layer: 2 }] }, { cg: [1, 0] }, {}])).toEqual([
            [1, [null, null, "edgeCross", "edgeCross"]],
            [null, null, null, null],
            [null, null, "edgeTie", "edgeCross"],
            [null, null, "edgeTie", "edgeCross"],
            [null, null, null, null],
            [null, null, null, "edgeCross"],
            [null, null, null, null],
            [null, null, null, null],
        ]);
        expect([(storyNeedCounters.byNeed.edgeCross ?? 0) - (before.edgeCross ?? 0), (storyNeedCounters.byNeed.edgeTie ?? 0) - (before.edgeTie ?? 0)]).toEqual([4, 1]);
        // On a CG item's own order: drawn when its depth puts it behind the item's plane, as the stage draws it.
        const far = { name: "far", sort: 9, entry: 7, ...still, pos: [10, 20], cue: { pos3: [10, 20, 300] } };
        const level = { name: "level", sort: 9, entry: 8, ...still, pos: [10, 20], cue: { pos3: [10, 20, 0] } };
        const near = { name: "near", sort: 9, entry: 9, ...still, pos: [10, 20], cue: { pos3: [10, 20, -300] } };
        expect((await run({ layer: 1 }, [far, level, near, { ...far, renderQueue: 3100 }], [{ cg: [2] }]))[1]).toEqual([null, "edgeTie", "edgeCross", "edgeTie"]);
        expect((await run({ layer: 0 }, [...sorts(9), far], [{ cutins: 1 }, { interludes: 1 }, {}])).slice(1)).toEqual([
            ["edgeTie", null],
            ["edgeCross", "edgeCross"],
            [null, null],
        ]);
        expect((await run({ layer: 6 }, sorts(0, 9, 11), [{ cg: [7] }]))[0]).toEqual([1, [null, null, null]]);
        expect((await run({ layer: 1 }, sorts(9, 20, 30), [], [0, 9, 20, 30]))[0]).toEqual([1, [null, null, null]]); // the edge is the rank, not the prefab's own order
        const display = { layer: 1, slot: "bgover", anchor: { from: [null, null], to: [null, null], sec: 0 } };
        expect(await run(display, [...sorts(0, 1, 9, 10), { ...near, sort: 0 }, { ...far, sort: 0 }], [{}, { slotContent: [{ slot: "bgover", layer: 1 }] }, { slotContent: [{ slot: "charover", layer: 1 }] }])).toEqual([
            [1, ["edgeCross", null, null, "edgeCross", "edgeCross", "edgeCross"]],
            [null, null, null, null, null, null],
            ["edgeTie", null, null, null, null, "edgeCross"],
            [null, null, null, null, null, null],
        ]);
    });

    it("reads a pair's depth under the cue: none when a clip moves the node over it, and the pair is drawn either way, also under a root the cue tips", async () => {
        const { EffectStage } = await import("./effectStage");
        const still = { sort: 1, shapeReach: "point", sortingFudge: 0, simulationSpace: "local", shape: { type: "none" }, startSpeed: { mode: "const", v: 0 } };
        const pair = (track?: Record<string, unknown>) => {
            const doc = spot({ url: "", signal: new AbortController().signal, resolve: () => {}, reject: () => {}, destroyed: false, counted: true } as unknown as (typeof loads)[number]).data;
            doc.systems = (doc.systems as Record<string, unknown>[]).map((x, i) => ({ ...x, ...still, entry: i, node: 1 })) as never;
            if (track) (doc.anim as AnimData).clips[0].tracks.push(track as never);
            return doc;
        };
        let depths: (number | null)[] = [];
        let whys: (string | null)[] = [];
        const needs = async (fx: Partial<BgEffect>, doc: ReturnType<typeof pair>) => {
            loads.length = 0;
            blobs.length = 0;
            vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => structuredClone(doc) }));
            const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
            stage.sync([{ ...effect(1, SPOT), ...fx }]);
            await settle();
            await settle();
            loads[0].resolve({ ...loaded(loads[0]), data: fx.turn ? JSON.parse(await blobs[0].text()) : structuredClone(doc) });
            await settle();
            const built = JSON.parse(await blobs[blobs.length - 1].text()) as { systems: { storyNeeds?: string[] }[] }; // a turned effect is fetched, turned and loaded from a blob, then built again only when something is held
            const inst = [...(stage as unknown as { instances: Map<number, { depths: { depth: number | null; why?: string }[] }> }).instances.values()][0];
            depths = inst.depths.map((d) => (d.depth === null ? null : Math.round(d.depth * 1e3) / 1e3));
            whys = inst.depths.map((d) => d.why ?? null);
            stage.destroy();
            return built.systems.map((x) => x.storyNeeds?.at(-1) ?? null);
        };
        expect(await needs({}, pair())).toEqual([null, null]);
        expect(
            await needs(
                {},
                pair({
                    node: 1,
                    prop: "pos",
                    keys: [
                        [
                            [0, -113],
                            [1, -113],
                        ],
                        null,
                        null,
                    ],
                }),
            ),
        ).toEqual([null, null]);
        expect([depths, whys]).toEqual([
            [null, null],
            ["movedNode", "movedNode"],
        ]);
        expect(await needs({ turn: [0, 0, 90] }, pair())).toEqual([null, null]);
        expect(whys).toEqual([null, null]);
        expect(await needs({ turn: [0, 180, 0] }, pair())).toEqual([null, null]); // two systems on one node keep one depth under any turn
        expect(await needs({ turn: [30, 0, 0] }, pair())).toEqual([null, null]);
        const split = pair(); // one system on the root and one on the node 113 units to its left: level until the cue turns the root about y
        (split.systems as unknown as { node: number }[])[0].node = 0;
        expect(await needs({}, split)).toEqual([null, null]);
        expect(depths).toEqual([-100, -100]);
        expect(await needs({ turn: [0, 30, 0] }, split)).toEqual([null, null]);
        expect(depths).toEqual([-100, -100.565]);
        expect(await needs({ turn: [0, 0.0001934213, 0] }, split)).toEqual([null, null]); // a hair's turn: the two places tie at three scales of the set and part at two, and the pair goes by entry
        expect(depths).toEqual([-100, -100]);
        const bare = pair();
        for (const x of bare.systems as unknown as { entry?: number }[]) x.entry = undefined;
        expect(await needs({ turn: [0, 0.0001934213, 0] }, bare)).toEqual(["sortEntry", "sortEntry"]);
        const splitBare = pair(); // the split pair with no entry rank: held while the turn leaves a scale of the set where the two tie
        (splitBare.systems as unknown as { node: number }[])[0].node = 0;
        for (const x of splitBare.systems as unknown as { entry?: number }[]) x.entry = undefined;
        expect(await needs({ turn: [0, 0.0001934213, 0] }, splitBare)).toEqual(["sortEntry", "sortEntry"]);
        expect(await needs({ turn: [0, 0.0005, 0] }, splitBare)).toEqual([null, null]); // a step apart at every scale of the set
        // The holds read the pair under the cue's turn too: with no entry rank it is held while level, and not once the turn parts the two for every screen.
        const apartByTurn = pair();
        (apartByTurn.systems as unknown as { node: number; entry?: number }[])[0].node = 0;
        for (const x of apartByTurn.systems as unknown as { entry?: number }[]) x.entry = undefined;
        expect(await needs({}, apartByTurn)).toEqual(["sortEntry", "sortEntry"]);
        expect(await needs({ turn: [0, 0, 90] }, apartByTurn)).toEqual(["sortEntry", "sortEntry"]);
        expect(await needs({ turn: [0, 30, 0] }, apartByTurn)).toEqual([null, null]);
        expect(depths).toEqual([-100, -100.565]);
    });

    it("a layered effect is built again with its systems at their root-relative places and its root at the cue's", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1, SPOT), x: -220 }]);
        loads[0].resolve(spot(loads[0]));
        await settle();
        expect(loads).toHaveLength(2);
        expect(loads[0].destroyed).toBe(true);
        expect(loads[1].url).toBe("blob:1");
        const sent = JSON.parse(await blobs[0].text()) as { systems: { pos: number[] }[] };
        expect(sent.systems.map((x) => x.pos)).toEqual([
            [0, 352],
            [8, 365],
        ]);
        loads[1].resolve(loaded(loads[1]));
        await settle();
        expect(rigs).toHaveLength(1);
        expect(rigs[0].data.nodes.map((n) => n.pos)).toEqual([
            [0, 0, 0],
            [-113, 0, 0],
        ]);
        stage.destroy();
    });

    it("a display's effect keeps the place the prefab gave its root: one load, nothing moved", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([{ ...effect(1, SPOT), anchor: { from: [null, null], to: [null, null], sec: 0 } }]);
        const l = spot(loads[0]);
        loads[0].resolve(l);
        await settle();
        expect(loads).toHaveLength(1);
        expect((l.data.systems as { pos: number[] }[])[0].pos).toEqual([-187.99998474121097, 352]);
        expect(rigs[0].data.nodes[0].pos[0]).toBe(-187.99998474121094);
        stage.destroy();
    });

    it("its root's rotation is the client's: the identity without a turn, for a display's effect too; a turned effect is rooted by its turn alone", async () => {
        const { EffectStage } = await import("./effectStage");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        stage.sync([effect(1, SPOT), { ...effect(2, SPOT), anchor: { from: [null, null], to: [null, null], sec: 0 } }]);
        loads[0].resolve(spot(loads[0]));
        loads[1].resolve(spot(loads[1]));
        await settle();
        loads[2].resolve(loaded(loads[2]));
        await settle();
        expect(rigs.map((r) => r.turn)).toEqual([
            [0, 0, 0],
            [0, 0, 0],
        ]);
        expect(rigs).toHaveLength(2);
        stage.destroy();
        loads.length = 0;
        rigs.length = 0;
        blobs.length = 0;
        const doc = spot({ url: "", signal: new AbortController().signal, resolve: () => {}, reject: () => {}, destroyed: false, counted: true } as unknown as (typeof loads)[number]).data;
        vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => structuredClone(doc) }));
        const turned = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        turned.sync([{ ...effect(3, SPOT), turn: [0, 180, 0] }]);
        await settle();
        await settle();
        expect(loads).toHaveLength(1);
        const sent = JSON.parse(await blobs[0].text()) as { systems: { pos: number[] }[]; anim: AnimData };
        expect(sent.systems[1].pos[0]).toBeCloseTo(-8, 4);
        expect(sent.systems[1].pos[1]).toBeCloseTo(365, 4);
        loads[0].resolve({ ...loaded(loads[0]), data: sent });
        await settle();
        expect(loads).toHaveLength(1);
        expect(loads[0].destroyed).toBe(false);
        expect(rigs.map((r) => r.turn)).toEqual([[0, 180, 0]]);
        expect(rigs[0].data.nodes[0].pos).toEqual([0, 0, 0]);
        turned.destroy();
    });

    it("cueRootTurn: the identity for a cue or a display without a turn, the cue's own, and none where the client stores none", async () => {
        const { cueRootTurn } = await import("./effectStage");
        expect(cueRootTurn({})).toEqual([0, 0, 0]);
        expect(cueRootTurn({ turn: [0, 180, 0] })).toEqual([0, 180, 0]);
        expect(cueRootTurn({ turn: [0, 180, 0], shot: { delay: 0, duration: null, turn: [10, 20, 30] } })).toEqual([10, 20, 30]);
        expect(cueRootTurn({ image: null })).toBeNull();
        expect(cueRootTurn({ ...effect(1), anchor: { from: [null, null], to: [null, null], sec: 0 } })).toEqual([0, 0, 0]);
        expect(cueRootTurn({ image: null, turn: [0, 180, 0] })).toBeNull();
    });
});

describe("anchorOffset", () => {
    it("act44side_08_beg line 90: spotlight_02 with no x,y keeps its root's own place (-188, 0); a given axis replaces it; a move eases from from to to", async () => {
        const { anchorOffset } = await import("./effectStage");
        expect(anchorOffset({ from: [null, null], to: [null, null], sec: 0 }, [-188, 0], 5)).toEqual([0, 0]);
        expect(anchorOffset({ from: [-425, 20], to: [-425, 20], sec: 0 }, [-188, 0], 5)).toEqual([-237, 20]);
        expect(anchorOffset({ from: [0, null], to: [100, null], sec: 2 }, [0, 0], 1)).toEqual([50, 0]);
        expect(anchorOffset({ from: [0, null], to: [100, null], sec: 2, ease: "OutQuad" }, [0, 0], 1)).toEqual([75, 0]);
        expect(anchorOffset({ from: [0, null], to: [100, null], sec: 2 }, [0, 0], 9)).toEqual([100, 0]);
    });
});

describe("additiveOverPage", () => {
    const SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
    const IOS_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1";
    const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
    const FIREFOX = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:120.0) Gecko/20100101 Firefox/120.0";
    const renderer = () => ({
        gl: { ONE: 1, ZERO: 0, SRC_ALPHA: 770, ONE_MINUS_DST_COLOR: 775 },
        state: {
            blendModes: [
                [1, 771],
                [1, 1],
            ],
        },
        background: { alpha: 0 },
    });

    it("adds colour only, and on WebKit (which drops a coloured pixel of alpha 0) keeps the canvas alpha one step above 0", async () => {
        const { additiveOverPage, canvasAlphaFloor } = await import("./effectStage");
        expect([SAFARI, IOS_CHROME, CHROME, FIREFOX, ""].map(canvasAlphaFloor)).toEqual([1 / 255, 1 / 255, 0, 0, 0]);
        for (const [ua, alpha] of [
            [SAFARI, 1 / 255],
            [CHROME, 0],
            [FIREFOX, 0],
        ] as const) {
            const r = renderer();
            additiveOverPage(r, ua);
            expect(r.state.blendModes[1]).toEqual([1, 1, 0, 1]);
            expect(r.state.blendModes[18]).toEqual([770, 1, 0, 1]);
            expect(r.state.blendModes[19]).toEqual([775, 1, 775, 1]);
            expect(r.background.alpha).toBe(alpha);
        }
    });
});

/**
 * The client's `[bgeffect]` rules, in real time. The runner runs a batch of
 * non-blocking commands in one frame of its coroutine; a wait or a halt ends a batch. A named command makes a
 * sequence firing `delay` later; sequences fire in DOTween's Update, which comes before the
 * coroutine phase, so one due by the end of a wait fires before the next batch, and one made in a batch fires
 * after it. They fire in due order, then creation order. The callback destroys the layer's entry
 * and generates its own; `_ClearAllBgEffect` destroys layers 0..4's entries; `_TryRemoveBgEffectWithLayer`
 * destroys one, or with a fade orphans it (fadeType 0 never ends).
 * `stopAt`: a stage rebuilt at that halt, every earlier halt read until its callbacks fired.
 */
function clientPicture(ops: Op[], reads: number[], stopAt?: number): string[] {
    type Due = { at: number; order: number; layer: number; name: string };
    const dict = new Map<number, string>();
    const orphans: string[] = [];
    const queue: Due[] = [];
    let now = 0;
    let order = 0;
    let halt = 0;
    const runDue = (until: number) => {
        queue.sort((x, y) => x.at - y.at || x.order - y.order);
        while (queue[0] && queue[0].at <= until + 1e-9) {
            const next = queue.shift() as Due;
            dict.set(next.layer, next.name);
        }
    };
    for (const op of ops) {
        if (op.kind === "wait" || op.kind === "halt") {
            if (op.kind === "halt" && halt === stopAt) break;
            const span = op.kind === "wait" ? op.sec : stopAt !== undefined ? 1e6 : reads[halt];
            if (op.kind === "halt") halt++;
            runDue(now + span);
            now += span;
            continue;
        }
        if (op.kind === "issue") queue.push({ at: now + op.delay, order: order++, layer: op.layer, name: op.name });
        else if (op.kind === "clear") for (let l = 0; l < 5; l++) dict.delete(l);
        else {
            const cur = dict.get(op.layer);
            if (cur !== undefined && op.fade > 0) orphans.push(`${cur}@${op.layer}`);
            dict.delete(op.layer);
        }
    }
    runDue(Number.POSITIVE_INFINITY);
    return [...[...dict].map(([l, n]) => `${n}@${l}`), ...orphans].sort();
}

type Op = { kind: "issue"; layer: number; name: string; delay: number } | { kind: "clear" } | { kind: "hide"; layer: number; fade: number } | { kind: "wait"; sec: number } | { kind: "halt" };

describe("[bgeffect] engine and stage against the client's rules, at any tap speed", () => {
    let frames: ((t: number) => void)[] = [];
    let ms = 0;
    const advance = (sec: number) => {
        const end = ms + sec * 1000;
        while (ms < end - 1e-6) {
            ms = Math.min(end, ms + 50);
            const f = frames;
            frames = [];
            for (const cb of f) cb(ms);
        }
    };
    beforeEach(() => {
        loads.length = 0;
        frames = [];
        ms = 0;
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                disconnect() {}
            },
        );
        vi.stubGlobal("requestAnimationFrame", (cb: (t: number) => void) => {
            frames.push(cb);
            return frames.length;
        });
        vi.stubGlobal("cancelAnimationFrame", () => {});
        vi.spyOn(performance, "now").mockImplementation(() => ms);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    const random = (seed: number) => () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
    };
    const pick = <T>(r: () => number, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];

    function scriptOf(ops: Op[]): StoryScript {
        const commands = ops.map((op, i) => {
            const line = i + 1;
            if (op.kind === "issue") return { kind: "bgeffect", line, args: { name: op.name, layer: String(op.layer), ...(op.delay ? { delay: String(op.delay) } : {}) } };
            if (op.kind === "clear") return { kind: "bgeffect", line, args: {} };
            if (op.kind === "hide") return { kind: "bgeffect", line, args: { layer: String(op.layer), ...(op.fade ? { fadetime: String(op.fade) } : {}) } };
            if (op.kind === "wait") return { kind: "delay", line, args: { time: String(op.sec) } };
            return { kind: "text", line, args: {}, text: `t${i}` };
        });
        const fx = Object.fromEntries(["$a", "$b", "$c"].map((n) => [`bgeffect:${n}`, { url: `/spine/avg/effects/background/${n.slice(1)}/${n.slice(1)}[particles].json`, stem: n.slice(1), fadeType: 0 }]));
        return { id: "p", name: "p", groupId: "g", wordCount: 0, commands, assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, effects: fx } } as unknown as StoryScript;
    }

    async function stagePicture(ops: Op[], reads: number[]): Promise<string[]> {
        const { EffectStage } = await import("./effectStage");
        const { createEngine } = await import("#/lib/story/engine");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const resolveLoads = async () => {
            for (const l of loads)
                if (!(l as { done?: boolean }).done) {
                    (l as { done?: boolean }).done = true;
                    l.resolve(loaded(l, { fadeType: 0 }));
                }
            await settle();
            await settle();
        };
        const engine = createEngine(scriptOf(ops), { nickname: "D" });
        let read = 0;
        for (let r = engine.step(), g = 0; g < 200; r = engine.step(), g++) {
            for (const f of r.timeline) {
                stage.sync(Object.values(f.state.bgEffects));
                await resolveLoads();
                advance((f.blocking ? f.transitionSec : 0) + f.holdSec);
            }
            if (r.halt.kind === "end") break;
            advance(reads[read++]);
        }
        advance(12);
        type Inst = { effect: BgEffect; root: { alpha: number } };
        const out = [...(stage as unknown as { instances: Map<number, Inst> }).instances.values()].filter((i) => i.root.alpha === 1).map((i) => `${i.effect.name}@${i.effect.layer}`);
        stage.destroy();
        return out.sort();
    }

    /** Back, a jump or a resume: a new stage meets the halt's frame and stays there. */
    async function rebuiltPicture(ops: Op[], at: number): Promise<string[]> {
        const { EffectStage } = await import("./effectStage");
        const { createEngine } = await import("#/lib/story/engine");
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const r = createEngine(scriptOf(ops), { nickname: "D" }).goTo(at, {});
        stage.sync(Object.values(r.timeline.at(-1)?.state.bgEffects ?? {}));
        for (const l of loads) l.resolve(loaded(l, { fadeType: 0 }));
        await settle();
        await settle();
        advance(12);
        type Inst = { effect: BgEffect; root: { alpha: number } };
        const out = [...(stage as unknown as { instances: Map<number, Inst> }).instances.values()].filter((i) => i.root.alpha === 1).map((i) => `${i.effect.name}@${i.effect.layer}`);
        stage.destroy();
        return out.sort();
    }

    it("a reader who lingers past a landing, then a clear: live and rebuilt both show the callback landed, then cut", async () => {
        const linger: Op[] = [{ kind: "issue", layer: 1, name: "$a", delay: 2 }, { kind: "halt" }, { kind: "clear" }, { kind: "halt" }];
        expect(await stagePicture(linger, [3, 1])).toEqual([]);
        expect(clientPicture(linger, [3, 1])).toEqual([]);
        loads.length = 0;
        expect(await rebuiltPicture(linger, 1)).toEqual([]);
        const replace: Op[] = [{ kind: "issue", layer: 1, name: "$a", delay: 0 }, { kind: "issue", layer: 1, name: "$b", delay: 2 }, { kind: "halt" }, { kind: "clear" }, { kind: "halt" }];
        loads.length = 0;
        expect(await rebuiltPicture(replace, 1)).toEqual([]);
        expect(clientPicture(replace, [], 1)).toEqual([]);
    });

    it("a tie behind a timed wait: the callback fires first and the clear takes it", async () => {
        const ops: Op[] = [{ kind: "issue", layer: 1, name: "$a", delay: 1 }, { kind: "wait", sec: 1 }, { kind: "clear" }, { kind: "halt" }];
        expect(clientPicture(ops, [1])).toEqual([]);
        expect(await stagePicture(ops, [1])).toEqual([]);
        loads.length = 0;
        expect(await rebuiltPicture(ops, 0)).toEqual([]);
    });

    it("a clear, a second delayed replacement or a hide after a tap inside a delay end as the client does, for a fast and a slow tap", async () => {
        const setup: Op[] = [{ kind: "issue", layer: 1, name: "$a", delay: 0 }, { kind: "halt" }, { kind: "issue", layer: 1, name: "$b", delay: 2 }, { kind: "halt" }];
        for (const then of [{ kind: "clear" }, { kind: "issue", layer: 1, name: "$c", delay: 1 }, { kind: "hide", layer: 1, fade: 1 }] as Op[]) {
            for (const tap of [0.3, 3]) {
                const ops = [...setup, then, { kind: "halt" } as Op];
                const reads = [1, tap, 1];
                expect(await stagePicture(ops, reads), `${then.kind} tap ${tap}`).toEqual(clientPicture(ops, reads));
            }
        }
        expect(clientPicture([...setup, { kind: "clear" }, { kind: "halt" }], [1, 0.3, 1])).toEqual(["$b@1"]);
        expect(clientPicture([...setup, { kind: "issue", layer: 1, name: "$c", delay: 1 }, { kind: "halt" }], [1, 0.3, 1])).toEqual(["$b@1"]);
        expect(clientPicture([...setup, { kind: "hide", layer: 1, fade: 1 }, { kind: "halt" }], [1, 0.3, 1])).toEqual(["$a@1", "$b@1"]);
    });

    it("random scripts and random reading times: the stage ends on the client's picture", async () => {
        for (let seed = 1; seed <= 3000; seed++) {
            const r = random(seed);
            const ops: Op[] = [];
            const n = 4 + Math.floor(r() * 8);
            for (let i = 0; i < n; i++) {
                const k = r();
                if (k < 0.4) ops.push({ kind: "issue", layer: pick(r, [1, 2]), name: pick(r, ["$a", "$b", "$c"]), delay: pick(r, [0, 0, 0.5, 1, 2]) });
                else if (k < 0.5) ops.push({ kind: "clear" });
                else if (k < 0.6) ops.push({ kind: "hide", layer: pick(r, [1, 2]), fade: pick(r, [0, 1]) });
                // Waits and reads add up to delays exactly, so ties are drawn often.
                else if (k < 0.75) ops.push({ kind: "wait", sec: pick(r, [0.5, 1, 1.5]) });
                else ops.push({ kind: "halt" });
            }
            ops.push({ kind: "halt" });
            const reads = ops.filter((o) => o.kind === "halt").map(() => pick(r, [0.05, 0.5, 1, 2, 3.07]));
            loads.length = 0;
            frames = [];
            ms = 0;
            expect(await stagePicture(ops, reads), `seed ${seed}: ${JSON.stringify(ops)} reads ${reads}`).toEqual(clientPicture(ops, reads));
            const halts = reads.length;
            const at = Math.floor(r() * halts);
            loads.length = 0;
            frames = [];
            ms = 0;
            expect(await rebuiltPicture(ops, at), `seed ${seed} rebuilt at halt ${at}: ${JSON.stringify(ops)}`).toEqual(clientPicture(ops, reads, at));
        }
    }, 120_000);
});

describe("a band in the stage's scene", () => {
    const now = { ms: 0 };
    beforeEach(() => {
        loads.length = 0;
        now.ms = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now.ms);
        vi.stubGlobal(
            "requestAnimationFrame",
            vi.fn(() => 1),
        );
        vi.stubGlobal("cancelAnimationFrame", () => {});
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
    const frameAt = (graph: { runFrame(t: number): void }, ms: number) => {
        now.ms = ms;
        graph.runFrame(ms);
    };

    it("draws as one hosted node of its segment while it holds an effect, steps on the scene's frame clock, and holds no context or canvas of its own", async () => {
        const { EffectStage, fxCounters, webglContexts } = await import("./effectStage");
        const { SceneGraph } = await import("./sceneGraph");
        const graph = new SceneGraph();
        const host = document.createElement("div");
        const contexts = { made: fxCounters.contexts, live: webglContexts.live, apps: apps.length };
        const stage = new EffectStage(host, { resolveUrl: (p) => p, reducedMotion: false, scene: { graph, segment: "fx-l1" } });
        expect(graph.contributors("fx-l1")).toBe(0);
        stage.sync([effect(1)]);
        const [leaf] = graph.snapshot(0);
        expect([leaf.segment, leaf.role, leaf.key]).toEqual(["fx-l1", "hosted", "fx:fx-l1"]);
        const scene = leaf.object as { storyView?: unknown; sortableChildren: boolean; position: { x: number; y: number }; destroyed: boolean };
        expect([scene.storyView, scene.sortableChildren, scene.position.x, scene.position.y]).toEqual([true, true, 640, 360]);
        loads[0].resolve(emitting(loads[0], { systems: [{ name: "rain" }] }));
        await settle();
        expect(graph.framesWanted()).toBe(1);
        expect(requestAnimationFrame).not.toHaveBeenCalled();
        const inst = () => (stage as unknown as { instances: Map<number, { age: number }> }).instances.get(1);
        const version = () => (graph.build("fx-l1", 0).nodes[0] as { version: number }).version;
        const v0 = version();
        frameAt(graph, 1050);
        frameAt(graph, 1100);
        expect(inst()?.age).toBeCloseTo(0.1, 9);
        expect(version()).toBeGreaterThan(v0);
        expect(graph.framesWanted()).toBe(1);
        expect([fxCounters.contexts, webglContexts.live, apps.length, host.querySelector("canvas")]).toEqual([contexts.made, contexts.live, contexts.apps, null]);
        expect(host.dataset.storyFxLive).toBe("1");
        stage.sync([]);
        expect([graph.contributors("fx-l1"), graph.framesWanted(), scene.destroyed, host.dataset.storyFxLive]).toEqual([0, 0, true, "0"]);
        stage.destroy();
        const losses = fxCounters.contextLosses;
        graph.contextLost();
        expect(fxCounters.contextLosses).toBe(losses);
    });

    it("a loss of the scene's context stops its clock, and the restore rebuilds each effect as it stands in a new hosted tree", async () => {
        const { EffectStage, fxCounters } = await import("./effectStage");
        const { SceneGraph } = await import("./sceneGraph");
        const graph = new SceneGraph();
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false, scene: { graph, segment: "fx-top" } });
        stage.sync([effect(1)]);
        loads[0].resolve(loaded(loads[0], { fadeType: 0 }));
        await settle();
        for (let ms = 1100; ms <= 1500; ms += 100) frameAt(graph, ms);
        const inst = () => (stage as unknown as { instances: Map<number, { age: number; effect: BgEffect }> }).instances;
        const age = inst().get(1)?.age ?? 0;
        expect(age).toBeGreaterThan(0);
        const before = graph.snapshot(0)[0].object as { destroyed: boolean };
        const losses = fxCounters.contextLosses;
        graph.contextLost();
        expect([fxCounters.contextLosses, graph.framesWanted()]).toEqual([losses + 1, 0]);
        frameAt(graph, 1600);
        expect(inst().get(1)?.age).toBe(age);
        graph.contextRestored();
        expect(loads[0].destroyed).toBe(true);
        expect(loads.map((l) => l.url)).toEqual([RAIN, RAIN]);
        expect(inst().get(1)?.effect).toMatchObject({ seq: 1, held: true, elapsed: age });
        const after = graph.snapshot(0)[0].object;
        expect([before.destroyed, after !== before, graph.contributors("fx-top")]).toEqual([true, true, 1]);
        stage.destroy();
        expect(graph.contributors("fx-top")).toBe(0);
    });
});
