import type { Container, Mesh, Shader, Sprite } from "pixi.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Placed, UiDoc, UiMaterial, UiNode } from "#/lib/story/uiPrefab";
import LAW from "./uiPrefabParticles.lawWarm.fixture.json";
import SWITCH from "./uiPrefabParticles.switch.fixture.json";
import WARM from "./uiPrefabParticles.warm.fixture.json";
import type { NodeEmitters } from "./uiPrefabRig";

// The runtime paints `PIXI.Texture.WHITE` at load; jsdom has no 2D canvas backend.
HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { clipFrame, clipRamp, color32, emitterMatrix, emitterState, laneRow, lossyScale, NodeEmitters: Emitters, PROGRAM_READS, particleMaterialDrawable, materialDrawable, scaleDraws, sharedGroup, subtreeEnd, systemGates, systemTriangles, UiPrefabRig } = await import("./uiPrefabRig");
const { loadParticles } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { storyNeedCounters } = await import("./storyNeeds");
const { bakePair, jointAge, laneOrder, triAge, triOrder, uiWarmClock, uiWarmSteps } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { Point } = await import("pixi.js");

function meshSystem(name: string, rate = 10, max = 4) {
    return {
        name,
        blend: "normal",
        renderMode: "mesh",
        mesh: { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], uv: [0, 0, 1, 0, 0, 1], idx: [0, 1, 2] },
        tex: null,
        duration: 1,
        looping: true,
        maxParticles: max,
        lifetime: { mode: "const", v: 1 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: rate }, bursts: [] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
    };
}

const set = { textureCount: 0, textures: [], skeletonScale: 0.01, systems: [meshSystem("a"), meshSystem("b", 20, 8)] };

function serve(): { fetches: string[] } {
    const fetches: string[] = [];
    vi.stubGlobal("fetch", async (u: string) => {
        fetches.push(String(u));
        return new Response(JSON.stringify(set));
    });
    return { fetches };
}

afterEach(() => vi.unstubAllGlobals());

const live = (e: NodeEmitters) => e.running?.probe().map((p) => p.live) ?? null;

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

function placed(over: Partial<Placed> = {}): Placed {
    return { rect: { x: 0, y: 0, w: 0, h: 0 }, world: [1, 0, 0, 1, 0, 0], world3: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], visible: true, alpha: 1, clip: null, clipSoft: [0, 0], ...over };
}

describe("emitterMatrix", () => {
    it("takes the runtime's Y-down node px through the node and the view to stage pixels", () => {
        const toScreen = (x: number, y: number): [number, number] => [(x + 640) * 0.5, (360 - y) * 0.5];
        const [a, b, c, d, tx, ty] = emitterMatrix([2, 0, 0, 2, 100, 50], toScreen);
        // Runtime (10, -20) is node (10, 20) Y-up, root (120, 90), stage ((760) / 2, (270) / 2).
        expect(a * 10 + c * -20 + tx).toBeCloseTo(380);
        expect(b * 10 + d * -20 + ty).toBeCloseTo(135);
    });

    it("keeps a node's turn: a quarter turn sends runtime +x to stage up", () => {
        const toScreen = (x: number, y: number): [number, number] => [x, -y];
        const [a, b, , , tx, ty] = emitterMatrix([0, 1, -1, 0, 0, 0], toScreen);
        expect([a + tx, b + ty].map((v) => Math.round(v))).toEqual([0, -1]);
    });
});

describe("emitterState", () => {
    it("stops when the node is hidden, pauses when the scale test fails, and does not read the 2D plane's determinant", () => {
        expect(emitterState(placed({ visible: false }))).toBe("off");
        expect(emitterState(placed({ visible: false, alpha: 0 }))).toBe("off");
        expect(emitterState(placed({ visible: false }), false)).toBe("off");
        expect(emitterState(placed(), false)).toBe("paused");
        expect(emitterState(placed({ world: [0, 0, 0, 1, 5, 5] }))).toBe("on");
        expect(emitterState(placed({ world: [1e-7, 0, 0, 1e-7, 5, 5] }))).toBe("on");
    });

    it("pauses while the inherited alpha's magnitude is at most single-precision 1e-5, whatever its sign, and never on NaN", () => {
        const edge = Math.fround(1e-5);
        const up = new Float32Array(new Uint32Array([new Uint32Array(new Float32Array([edge]).buffer)[0] + 1]).buffer)[0];
        expect(up).toBeGreaterThan(edge);
        for (const alpha of [0, -0, edge, -edge, 1e-6, -1e-6, Number.MIN_VALUE, -Number.MIN_VALUE]) expect(emitterState(placed({ alpha })), `alpha ${alpha}`).toBe("paused");
        for (const alpha of [up, -up, 9.99999999e-6, 1e-4, 0.4, 1, 1.5, -0.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) expect(emitterState(placed({ alpha })), `alpha ${alpha}`).toBe("on");
    });
});

describe("the renderer's scale test", () => {
    const nan = Number.NaN;
    const inf = Number.POSITIVE_INFINITY;

    it("skips exactly where the client's product z x (x x y) of lossyScale times scale3D is zero or NaN in single precision", () => {
        const rows: [number[], number[], boolean][] = [
            [[1, 1, 1], [1, 1, 1], true],
            [[0, 1, 1], [1, 1, 1], false],
            [[1, 0, 1], [1, 1, 1], false],
            [[1, 1, 0], [1, 1, 1], false],
            [[1, 1, 1], [1, 1, 0], false],
            [[1, 1, 1], [0, 10, 10], false],
            [[nan, 1, 1], [1, 1, 1], false],
            [[1, 1, 1], [1, nan, 1], false],
            [[-0, 1, 1], [1, 1, 1], false],
            [[1e-20, 1e-20, 1], [1, 1, 1], true],
            [[1e-23, 1e-23, 1], [1, 1, 1], false],
            [[1e-23, 1e-23, 1e10], [1, 1, 1], false],
            [[1e10, 1e-23, 1e-23], [1, 1, 1], true],
            [[1e-15, 1e-15, 1e-15], [1, 1, 1], true],
            [[1e-7, 1, 1], [1, 1, 1], true],
            [[-1, 1, 1], [1, 1, 1], true],
            [[-1, -1, -1], [1, 1, 1], true],
            [[1, 1, 1], [-10, 10, 10], true],
            [[inf, 1, 0], [1, 1, 1], false],
            [[inf, 1, 1], [1, 1, 1], true],
            [[0.0078125, 0.0078125, 0.0078125], [1e-12, 1e-12, 1e-12], true],
        ];
        for (const [lossy, s3, draws] of rows) expect(scaleDraws(lossy, s3), `${lossy} x ${s3}`).toBe(draws);
    });

    it("takes the lossy scale as each axis's product of the chain's scales, nearest first and the canvas last, in single precision", () => {
        const doc = { nodes: [node("root", null, { scale: [1e20, 2, 1] }), node("mid", 0, { scale: [1e-20, 3, 1] }), node("uip", 1, { scale: [1e-30, 5, 0.5] })] } as unknown as UiDoc;
        const pose = doc.nodes.map((n) => ({ scale: [...n.scale] })) as unknown as Parameters<typeof lossyScale>[1];
        const f = Math.fround;
        const [x, y, z] = lossyScale(doc, pose, 2);
        expect(x).toBe(0);
        expect(1e-30 * 1e20 * 1e-20 * 0.01).toBeGreaterThan(0);
        expect(y).toBe(f(f(f(f(5) * 3) * 2) * f(0.01)));
        expect(z).toBe(f(f(0.5) * f(0.01)));
        pose[2].scale = [1, 1, 0];
        expect(lossyScale(doc, pose, 2)[2]).toBe(0);
        expect(scaleDraws(lossyScale(doc, pose, 2), [1, 1, 1])).toBe(false);
    });
});

describe("subtreeEnd", () => {
    it("is the last descendant of the node in draw order", () => {
        const doc = { nodes: [node("root", null), node("uip", 0), node("child", 1), node("grand", 2), node("sibling", 0)] } as unknown as UiDoc;
        expect(subtreeEnd(doc, 1)).toBe(3);
        expect(subtreeEnd(doc, 4)).toBe(4);
        expect(subtreeEnd(doc, 0)).toBe(4);
    });
});

describe("NodeEmitters through the particle runtime", () => {
    it("hands each depth-lane system the row of its own node, the parked set and the running one alike", async () => {
        const lane = { turn: [0, 0, 0], speed: { mode: "const", v: 0 } };
        const both = {
            ...set,
            systems: [
                { ...meshSystem("a"), uiNode: 3, uiLane: { ...lane } },
                { ...meshSystem("b"), uiNode: 4 },
            ],
        };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(both)));
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        if (!e) throw new Error("no emitters");
        e.laneRows((n) => [n, 90]);
        e.step("on", 0, false);
        const systems = e.running?.data.systems ?? [];
        expect(systems[0].uiLane?.row).toEqual([3, 90]);
        expect(systems[1].uiLane).toBeUndefined();
        e.laneRows((n) => (n === 3 ? null : [0, 0]));
        expect(systems[0].uiLane?.row).toBeNull();
    });

    it("steps a start by one frame after a zero step and a node that starts paused by the paused frame's delta, as the renderer's first frame does", async () => {
        const one = { ...set, systems: [{ ...meshSystem("a", 30, 64), emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 3 }] } }] };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(one)));
        const ref = await loadParticles("/k/r[particles].json", "/k/r[particles]/", "", null, false, new AbortController().signal, false);
        if (!ref) throw new Error("no reference");
        const want: number[] = [];
        for (let k = 0; k < 10; k++) {
            ref.update(1 / 60);
            want.push(ref.probe()[0].live);
        }
        expect(want[0]).toBe(3);
        expect(new Set(want).size).toBeGreaterThan(3);
        for (const paused of [false, true]) {
            const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
            if (!e) throw new Error("no emitters");
            if (paused) {
                e.step("paused", 3, false);
                expect(live(e)).toEqual([0]);
            }
            const got: number[] = [];
            for (let k = 0; k < 10; k++) {
                e.step("on", 3 + (k + (paused ? 1 : 0)) / 60, false);
                got.push(live(e)?.[0] ?? -1);
            }
            expect(got, paused ? "paused first" : "shown first").toEqual(want);
            await new Promise((r) => setTimeout(r, 0));
            e.step("on", 1, false);
            expect(live(e), "a run started again by an earlier clock").toEqual([want[0]]);
            e.destroy();
        }
        ref.destroy();
    });

    it("simulates in real time on the stage clock once shown", async () => {
        serve();
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        expect(e).not.toBeNull();
        if (!e) return;
        expect(e.running).toBeNull();
        e.step("on", 3, false);
        expect(live(e)).toEqual([0, 0]);
        e.step("on", 3.2, false);
        const a = live(e) ?? [];
        expect(a[0]).toBeGreaterThan(0);
        expect(a[1]).toBeGreaterThan(a[0]);
        e.step("on", 4.5, false);
        expect(live(e)).toEqual([4, 8]);
        e.destroy();
    });

    it("holds its particles while paused and does not replay the paused time", async () => {
        serve();
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        if (!e) throw new Error("not built");
        e.step("on", 0, false);
        e.step("on", 0.15, false);
        const before = live(e);
        e.step("paused", 50, false);
        expect(live(e)).toEqual(before);
        e.step("on", 50, false);
        expect(live(e)).toEqual(before);
        e.destroy();
    });

    it("clears when the node turns off and starts fresh when it comes back", async () => {
        const { fetches } = serve();
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        if (!e) throw new Error("not built");
        e.step("on", 0, false);
        e.step("on", 1, false);
        const first = e.running;
        e.step("off", 1.5, false);
        expect(e.running).toBeNull();
        await vi.waitFor(() => expect(fetches.length).toBe(2));
        await new Promise((r) => setTimeout(r, 0));
        e.step("on", 2, false);
        expect(e.running).not.toBe(first);
        expect(live(e)).toEqual([0, 0]);
        e.destroy();
    });

    it("restarts when the stage clock runs backwards (a new run)", async () => {
        serve();
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        if (!e) throw new Error("not built");
        e.step("on", 0, false);
        e.step("on", 2, false);
        await new Promise((r) => setTimeout(r, 0));
        e.step("on", 0.5, false);
        expect(live(e)).toEqual([0, 0]);
        e.destroy();
    });

    it("draws one settled frame under reduced motion", async () => {
        serve();
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        if (!e) throw new Error("not built");
        e.step("on", 0, true);
        expect(live(e)).toEqual([4, 8]);
        const settled = e.running?.probe().map((p) => p.x);
        e.step("on", 0, true);
        expect(e.running?.probe().map((p) => p.x)).toEqual(settled);
        e.destroy();
    });

    it("settles once: later held frames do not run the simulation again", async () => {
        serveData({ ...set, systems: [{ ...meshSystem("slow", 2, 100), looping: false, duration: 5, lifetime: { mode: "const", v: 10 } }] });
        const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
        if (!e) throw new Error("not built");
        e.step("on", 0, true);
        const first = live(e);
        e.step("on", 1, true);
        expect(live(e)).toEqual(first);
        e.destroy();
    });
});

describe("NodeEmitters on the client's frame", () => {
    it("steps by a sixtieth of a second whatever rate the stage clock is read at", async () => {
        for (const hz of [30, 60, 144]) {
            serve();
            const e = await Emitters.load(1, "/k/p1[particles].json", new AbortController().signal);
            if (!e) throw new Error("no emitters");
            e.step("on", 0, false);
            const l = e.running;
            if (!l) throw new Error("not running");
            const steps: number[] = [];
            const update = l.update.bind(l);
            l.update = (dt, ...rest) => {
                steps.push(dt);
                update(dt, ...rest);
            };
            for (let k = 1; k <= hz; k++) e.step("on", k / hz, false);
            expect(steps.length, `${hz} Hz`).toBe(60);
            expect(new Set(steps), `${hz} Hz`).toEqual(new Set([1 / 60]));
            e.destroy();
        }
    });
});

describe("UiPrefabRig's camera", () => {
    it("marks its container with the canvas centre and the stage px of a canvas unit, where UIParticle's bake camera looks", async () => {
        serve();
        const doc = {
            version: 1,
            name: "kv",
            reference: [1280, 720],
            textures: [],
            nodes: [node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a", "b"] } })],
            clips: [],
            entries: [],
            unhonoured: {},
        } as unknown as UiDoc;
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        rig.pose(null, 0, { x: -640, y: -360, w: 1280, h: 720 }, (x, y) => [(x + 640) * 1.5 + 10, (360 - y) * 1.5], 0);
        expect((rig.container as { storyView?: unknown }).storyView).toEqual({ x: 970, y: 540, k: 1.5 });
        rig.destroy();
    });
});

describe("UiPrefabRig with a UIParticle", () => {
    it("seats the systems after the node's subtree and runs them only while the node is active", async () => {
        serve();
        const doc = {
            version: 1,
            name: "kv",
            reference: [1280, 720],
            textures: [],
            nodes: [node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a", "b"] } }), node("child", 1), node("after", 0)],
            clips: [
                {
                    name: "show",
                    length: 1,
                    wrap: 0,
                    tracks: [
                        {
                            node: 1,
                            prop: "active",
                            keys: [
                                [0, 0, null, null],
                                [0.5, 1, null, null],
                            ],
                        },
                    ],
                },
            ],
            entries: [0],
            unhonoured: {},
        } as unknown as UiDoc;
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        expect(rig.emitters.map((e) => e.node)).toEqual([1]);
        expect(rig.container.children).toEqual([rig.emitters[0].holder]);
        const view = { x: -640, y: -360, w: 1280, h: 720 };
        const toScreen = (x: number, y: number): [number, number] => [x + 640, 360 - y];
        rig.pose(0, 0.2, view, toScreen, 0);
        expect(rig.emitters[0].holder.visible).toBe(false);
        expect(rig.emitters[0].running).toBeNull();
        rig.pose(0, 0.6, view, toScreen, 1);
        rig.pose(0, 1, view, toScreen, 1.5);
        expect(rig.emitters[0].holder.visible).toBe(true);
        expect(live(rig.emitters[0])?.[0]).toBeGreaterThan(0);
        expect(rig.emitters[0].holder.position.x).toBeCloseTo(640);
        expect(rig.emitters[0].holder.position.y).toBeCloseTo(360);
        rig.destroy();
    });
});

const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const STAGE = (x: number, y: number): [number, number] => [x + 640, 360 - y];

function serveData(data: unknown): void {
    const blobs: Promise<string>[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b.text())}`, revokeObjectURL: () => {} }));
    vi.stubGlobal("fetch", async (u: string) => new Response(String(u).startsWith("blob:") ? await blobs[Number(String(u).slice(5)) - 1] : JSON.stringify(data)));
}

function kv(nodes: UiNode[], clips: unknown[] = []): UiDoc {
    return { version: 1, name: "kv", reference: [1280, 720], textures: [], nodes, clips, entries: clips.length ? [0] : [], unhonoured: {} } as unknown as UiDoc;
}

const switchOn = (node: number, at: number) => ({
    name: "show",
    length: 2,
    wrap: 0,
    tracks: [
        {
            node,
            prop: "active",
            keys: [
                [0, 0, null, null],
                [at, 1, null, null],
            ],
        },
    ],
});

describe("systemGates", () => {
    it("is the deepest switched or inactive node between a system and its UIParticle", () => {
        const doc = kv([node("root", null), node("uip", 0), node("group", 1, { active: false }), node("sys", 2), node("inner", 2), node("deep", 4), node("plain", 1), node("outside", 0)], [switchOn(4, 0.5)]);
        expect(systemGates(doc, 1, [3, 5, 6, 1, 7, undefined])).toEqual([2, 4, null, null, null, null]);
    });

    it("leaves gating above the UIParticle to the UIParticle's own state", () => {
        const doc = kv([node("root", null), node("shell", 0, { active: false }), node("uip", 1), node("sys", 2)], [switchOn(0, 0.5)]);
        expect(systemGates(doc, 2, [3, 2])).toEqual([null, null]);
    });
});

describe("clipRamp", () => {
    it("is the vertex program's 0.25 / (0.25 softness + half the view width over the device width)", () => {
        expect(clipRamp([0, 0], 1920)[0]).toBeCloseTo(0.25 / (6.4 / 1920), 9);
        expect(clipRamp([0, 0], 1280)[1]).toBeCloseTo(0.25 / (6.4 / 1280), 9);
        const [x, y] = clipRamp([8, 2], 1920);
        expect(x).toBeCloseTo(0.25 / (2 + 6.4 / 1920), 9);
        expect(y).toBeCloseTo(0.25 / (0.5 + 6.4 / 1920), 9);
    });
});

describe("clipFrame", () => {
    it("maps the root-space clip rect to stage pixels snapped to device pixels", () => {
        const toScreen = (x: number, y: number): [number, number] => [(x + 640) * 0.5, (360 - y) * 0.5];
        expect(clipFrame([-100.3, -50.2, 100.6, 50.9], toScreen, 2)).toEqual([270, 154.5, 100.5, 50.5]);
        expect(clipFrame([10, 10, -10, 20], toScreen, 1)).toEqual([0, 0, 0, 0]);
    });

    it("keeps a pixel whose centre lies on either edge, as the clip variant's two greater-or-equal tests do", () => {
        const id = (x: number, y: number): [number, number] => [x, y];
        expect(clipFrame([10.5, 3.5, 20.5, 7.5], id, 1)).toEqual([10, 3, 11, 5]);
        expect(clipFrame([5.25, 1.25, 9.75, 2.75], id, 2)).toEqual([5, 1, 5, 2]);
        expect(clipFrame([10.6, 3.4, 10.9, 3.45], id, 1)).toEqual([11, 3, 0, 0]);
    });
});

describe("UIParticle children a clip switches", () => {
    const data = {
        textureCount: 0,
        textures: [],
        skeletonScale: 0.01,
        systems: [
            { ...meshSystem("a"), uiNode: 3 },
            { ...meshSystem("b"), uiNode: 4 },
            { ...meshSystem("c"), uiNode: 3 },
        ],
    };
    const doc = () => kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a", "b", "c"] } }), node("fire", 1, { active: false }), node("flame", 2), node("ambient", 1)], [switchOn(2, 0.5)]);

    it("start fresh when the scrubbed clip switches their node on, stop when it goes off, and keep the UIParticle's list order", async () => {
        serveData(data);
        const rig = await UiPrefabRig.load(doc(), "/k", new AbortController().signal);
        expect(rig.emitters.map((e) => e.gate)).toEqual([2, null]);
        const holder = rig.emitters[0].holder;
        expect(rig.emitters[1].holder).toBe(holder);
        expect(rig.container.children).toEqual([holder]);
        rig.pose(0, 0.2, VIEW, STAGE, 0);
        rig.pose(0, 0.4, VIEW, STAGE, 1);
        expect(rig.emitters[0].running).toBeNull();
        expect(live(rig.emitters[1])?.[0]).toBeGreaterThan(0);
        rig.pose(0, 0.6, VIEW, STAGE, 1);
        expect(live(rig.emitters[0])).toEqual([0, 0]);
        rig.pose(0, 0.8, VIEW, STAGE, 1.5);
        expect(live(rig.emitters[0])?.[0]).toBeGreaterThan(0);
        holder.updateTransform();
        expect(holder.children.map((c) => c.zIndex)).toEqual([0, 1, 2]);
        rig.pose(0, 0.3, VIEW, STAGE, 2);
        expect(rig.emitters[0].running).toBeNull();
        expect(holder.children.map((c) => c.zIndex)).toEqual([1]);
        expect(live(rig.emitters[1])?.[0]).toBeGreaterThan(0);
        rig.destroy();
    });

    it("hide a paused node's shared holder whichever set writes it last, including one gated off", async () => {
        serveData({
            ...data,
            systems: [
                { ...meshSystem("b"), uiNode: 4 },
                { ...meshSystem("a"), uiNode: 3 },
            ],
        });
        const gated = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["b", "a"] } }), node("fire", 1, { active: false }), node("flame", 2), node("ambient", 1)], [switchOn(2, 0.5)]);
        const rig = await UiPrefabRig.load(gated, "/k", new AbortController().signal);
        expect(rig.emitters.map((e) => e.gate)).toEqual([null, 2]);
        const holder = rig.emitters[0].holder;
        const at = (clip: number, time: number, alpha: number) =>
            rig.pose(0, clip, VIEW, STAGE, time, false, (p) => {
                p[0].alpha = alpha;
            });
        at(0.2, 0, 1);
        expect(holder.visible).toBe(true);
        at(0.2, 0.1, 0);
        expect(holder.visible).toBe(false);
        at(0.6, 0.2, 0);
        expect(holder.visible).toBe(false);
        at(0.6, 0.3, 1);
        expect(holder.visible).toBe(true);
        rig.destroy();
    });

    it("give each set its own textures with their wrap and sampler", async () => {
        const blobs: Promise<string>[] = [];
        vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b.text())}`, revokeObjectURL: () => {} }));
        const textured = {
            ...data,
            textureCount: 3,
            textures: ["a.png", "b.png", "p.png"],
            textureWrap: [0, 1, 2],
            textureSampler: [
                [1, 0, 0],
                [1, 1, 1],
                [0, 2, 2],
            ],
            systems: data.systems.map((s, i) => ({ ...s, tex: [2, 1, 0][i] })),
        };
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => {
            if (String(u).endsWith(".png")) return new Response(new Blob([new Uint8Array([0])]));
            return new Response(String(u).startsWith("blob:") ? await blobs[Number(String(u).slice(5)) - 1] : JSON.stringify(textured));
        });
        const rig = await UiPrefabRig.load(doc(), "/k", new AbortController().signal);
        const sets = await Promise.all(blobs.map(async (b) => JSON.parse(await b)));
        expect(sets.map((s) => s.systems.map((y: { name: string }) => y.name))).toEqual([["a", "c"], ["b"]]);
        for (const s of sets)
            for (const y of s.systems) {
                const was = textured.systems.find((x) => x.name === y.name)?.tex as number;
                expect([s.textures[y.tex], s.textureWrap[y.tex], s.textureSampler[y.tex]]).toEqual([textured.textures[was], textured.textureWrap[was], textured.textureSampler[was]]);
            }
        expect(sets[0].textureSampler).toEqual([
            [0, 2, 2],
            [1, 0, 0],
        ]);
        rig.destroy();
    });

    it("load as one set when nothing below the UIParticle switches", async () => {
        serveData({ ...data, systems: data.systems.map((s) => ({ ...s, uiNode: 4 })) });
        const rig = await UiPrefabRig.load(doc(), "/k", new AbortController().signal);
        expect(rig.emitters.map((e) => e.gate)).toEqual([null]);
        rig.destroy();
    });
});

type Seated = { sprite: Sprite; pct?: number; inv?: number; zl?: number; vzl?: number };
type Registered = { seats?: { live: Seated[] }; pool: Seated[]; container: Container };
const BAKE_CORNERS = [
    [0, 1, 3],
    [1, 2, 3],
];
const DISSOLVE = "Torappu/UI/Disturb/DisturbDissolve-CustomDirection";
const PORTED_MATERIAL: UiMaterial = {
    name: "m",
    shader: DISSOLVE,
    blend: [5, 10],
    floats: Object.fromEntries(PROGRAM_READS[DISSOLVE].floats.map((k) => [k, 0])),
    colors: Object.fromEntries(PROGRAM_READS[DISSOLVE].colors.map((k) => [k, [1, 1, 1, 1]])),
    textures: Object.fromEntries(PROGRAM_READS[DISSOLVE].textures.map((k) => [k, { tex: null, st: [1, 1, 0, 0], default: "white" }])),
} as UiMaterial;

const ADVANCE = "Torappu/UI/BlendMode/AdvanceUnityBlend";
const ADVANCE_MATERIAL: UiMaterial = {
    name: "light",
    shader: ADVANCE,
    blend: [4, 1],
    floats: { _Opp: 0 },
    colors: { _Color: [0.5, 0.25, 1, 1] },
    textures: { _MainTex: { tex: null, st: [1, 1, 0, 0], default: "white" } },
} as UiMaterial;

/** Position, texcoord and colour of each corner of each triangle the mesh draws, in index order. */
function meshTriangles(mesh: Mesh<Shader>): number[][] {
    const idx = mesh.geometry.getIndex().data as unknown as Uint16Array;
    const verts = mesh.geometry.getBuffer("aVertexPosition").data as unknown as Float32Array;
    const out: number[][] = [];
    for (let t = 0; t < mesh.size / 3; t++) out.push([0, 1, 2].flatMap((j) => [...verts.slice(idx[3 * t + j] * 8, idx[3 * t + j] * 8 + 8)]));
    return out;
}

function ownTriangle(s: Sprite, corners: readonly number[], parent: Container, alpha: number): number[] {
    s.calculateVertices();
    const v = (s as unknown as { vertexData: Float32Array }).vertexData;
    const uvs = s.texture._uvs.uvsFloat32;
    const tint = s.tint as number;
    const rgba = [((tint >> 16) & 255) / 255, ((tint >> 8) & 255) / 255, (tint & 255) / 255, color32([color32([s.alpha])[0] * alpha])[0]];
    return corners.flatMap((k) => {
        const p = parent.worldTransform.applyInverse(new Point(v[2 * k], v[2 * k + 1]));
        return [p.x, p.y, uvs[2 * k], 1 - uvs[2 * k + 1], ...rgba].map(Math.fround);
    });
}

/** The bake's slots `2 x particle + half` drawn as each particle's own triangles. */
const bakeTriangles = (slots: readonly number[], live: readonly Seated[], parent: Container): number[][] => slots.map((s) => ownTriangle(live[s >> 1].sprite, BAKE_CORNERS[s & 1], parent, 1));

describe("a UIParticle under the pause law", () => {
    const edge = Math.fround(1e-5);
    const up = new Float32Array(new Uint32Array([new Uint32Array(new Float32Array([edge]).buffer)[0] + 1]).buffer)[0];

    async function drive() {
        serveData({ textureCount: 0, textures: [], skeletonScale: 0.01, systems: [meshSystem("a", 10, 64)] });
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a"] } })]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const at = (time: number, alpha: number) =>
            rig.pose(null, 0, VIEW, STAGE, time, false, (p) => {
                p[0].alpha = alpha;
            });
        return { rig, at };
    }

    const portedSystem = {
        name: "s",
        blend: "normal",
        renderMode: "billboard",
        tex: 0,
        duration: 5,
        looping: true,
        maxParticles: 200,
        lifetime: { mode: "const", v: 0.7 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "range", min: 20, max: 300 },
        startColor: { mode: "color", r: 1, g: 0.5, b: 0.2, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: 40 }, bursts: [{ t: 0, count: 20 }] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        uiNode: 3,
        uiSort: 0,
        arrayOrder: 0.3,
    };

    async function drivePorted(material: UiMaterial = PORTED_MATERIAL) {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [portedSystem] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"], materials: { 0: material } } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const at = (time: number, alpha: number) =>
            rig.pose(null, 0, VIEW, STAGE, time, false, (p) => {
                p[0].alpha = alpha;
            });
        return { rig, at };
    }

    const driveAdvance = () => drivePorted(ADVANCE_MATERIAL);
    const heads = [
        ["plain", drive],
        ["ported", drivePorted],
        ["advance", driveAdvance],
    ] as const;

    const drawn = (rig: Awaited<ReturnType<typeof UiPrefabRig.load>>): boolean[] => {
        const mesh = rig.emitters[0].running?.foreground.children.find((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined);
        return [rig.emitters[0].holder, ...(mesh ? [mesh] : [])].map((o) => o.worldVisible);
    };

    async function reference(make: typeof drive = drive): Promise<number[]> {
        const { rig, at } = await make();
        at(0, 1);
        at(0.125, 1);
        const out = [live(rig.emitters[0])?.[0] ?? -1];
        for (let i = 0; i < 14; i++) {
            at(0.25 + 0.125 * i, 1);
            out.push(live(rig.emitters[0])?.[0] ?? -1);
        }
        rig.destroy();
        return out;
    }

    it("draws a Disturb(CustomData) head through its own vertex and fragment programs on its material's values, the stage clock and its straight blend", async () => {
        const shader = "Torappu/UI/Disturb(CustomData)";
        const reads = PROGRAM_READS[shader];
        const material = {
            name: "smoke",
            shader,
            blend: [5, 10],
            floats: Object.fromEntries(reads.floats.map((k, i) => [k, 0.125 * (i + 1)])),
            colors: { _MainColor: [0.5, 0.5, 0.5, 1] },
            textures: Object.fromEntries(reads.textures.map((k, i) => [k, { tex: null, st: [1 + i, 2, 0.25 * i, 0], default: k === "_DisturbTex" ? "black" : "white" }])),
        } as UiMaterial;
        expect(particleMaterialDrawable(material)).toBe(true);
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [portedSystem] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"], materials: { 0: material } } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        rig.pose(null, 0, VIEW, STAGE, 0, false);
        rig.pose(null, 0, VIEW, STAGE, 1.25, false);
        const mesh = rig.emitters[0].running?.foreground.children.find((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined) as Mesh<Shader>;
        expect(mesh.visible).toBe(true);
        const program = mesh.shader.program as unknown as { vertexSrc: string; fragmentSrc: string };
        expect(program.vertexSrc).toContain("vMainDiss.xy = fract(uTime * uMainSpeed)");
        expect(program.fragmentSrc).toContain("evenRound(uAmount + 0.5)");
        const u = mesh.shader.uniforms;
        expect(u.uTime).toBe(1.25);
        expect([u.uMainSpeed, u.uDissSpeed, u.uDistSpeed]).toEqual([
            [0.125, 0.25],
            [0.375, 0.5],
            [0.625, 0.75],
        ]);
        expect([u.uOpacity, u.uDistDiss, u.uAmount, u.uBorder, u.uIntensity]).toEqual([0.875, 1, 1.125, 1.25, [1.375, 1.5]]);
        expect([u.uMainST, u.uDissST, u.uDistST, u.uWeightST]).toEqual([
            [1, 2, 0, 0],
            [2, 2, 0.25, 0],
            [3, 2, 0.5, 0],
            [4, 2, 0.75, 0],
        ]);
        expect(u.uMainColor).toEqual([0.5, 0.5, 0.5, 1]);
        expect(u.uDisturb === (await import("pixi.js")).Texture.EMPTY && u.uWeight === (await import("pixi.js")).Texture.WHITE).toBe(true);
        expect(mesh.blendMode).toBe((await import("pixi.js")).BLEND_MODES.NORMAL_NPM);
        rig.destroy();
    });

    it("draws an AdvanceUnityBlend head through its own fragment on the material's colour, under the screen blend the story renderers carry", async () => {
        expect(particleMaterialDrawable(ADVANCE_MATERIAL)).toBe(true);
        const { rig, at } = await driveAdvance();
        at(0, 1);
        at(1.25, 1);
        const mesh = rig.emitters[0].running?.foreground.children.find((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined) as Mesh<Shader>;
        expect(mesh.visible).toBe(true);
        const program = mesh.shader.program as unknown as { fragmentSrc: string };
        expect(program.fragmentSrc).toContain("gl_FragColor = texture2D(uMain, vUV) * vColor;");
        expect(mesh.shader.uniforms.uVertexColor).toEqual([0.5, 0.25, 1, 1]);
        const PIXI = await import("pixi.js");
        expect(mesh.blendMode).toBe(PIXI.BLEND_MODES.SCREEN_NPM);
        rig.destroy();
    });

    it("holds the emitters through a paused frame, with no births and the ages kept, and resumes from the same state", async () => {
        const want = await reference();
        expect(new Set(want).size).toBeGreaterThan(4);
        for (const g of [0, -0, edge, -edge, 1e-6, -1e-6]) {
            const { rig, at } = await drive();
            at(0, 1);
            at(0.125, 1);
            const running = rig.emitters[0].running;
            expect(live(rig.emitters[0])?.[0], `alpha ${g}`).toBe(want[0]);
            for (const t of [5, 20, 50]) {
                const placed = at(t, g);
                expect(emitterState(placed[1]), `alpha ${g}`).toBe("paused");
                expect(live(rig.emitters[0])?.[0], `alpha ${g} at ${t}`).toBe(want[0]);
            }
            const got: number[] = [want[0]];
            for (let i = 0; i < 14; i++) {
                at(50.125 + 0.125 * i, 1);
                got.push(live(rig.emitters[0])?.[0] ?? -1);
            }
            expect(rig.emitters[0].running, `alpha ${g}`).toBe(running);
            expect(got, `alpha ${g}`).toEqual(want);
            rig.destroy();
        }
    });

    it("keeps simulating just above the threshold, under a negative alpha of larger magnitude, an infinite one and NaN", async () => {
        const want = await reference();
        for (const g of [up, -up, -0.5, 1.5, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) {
            const { rig, at } = await drive();
            at(0, 1);
            at(0.125, 1);
            expect(emitterState(at(0.25, g)[1]), `alpha ${g}`).toBe("on");
            at(5, g);
            expect(live(rig.emitters[0])?.[0], `alpha ${g}`).toBeGreaterThan(want[0]);
            rig.destroy();
        }
    });

    for (const [kind, make] of heads) {
        it(`draws nothing of a ${kind} head on a paused frame, keeps its particles, and draws them again from the first frame after`, async () => {
            const want = await reference(make);
            for (const g of [0, -0, edge, -edge, 1e-6]) {
                const { rig, at } = await make();
                at(0, 1);
                at(0.125, 1);
                expect(drawn(rig), `${kind} alpha ${g} before`).toEqual(drawn(rig).map(() => true));
                expect(drawn(rig).length).toBe(kind === "plain" ? 1 : 2);
                const running = rig.emitters[0].running;
                for (const t of [5, 20]) {
                    at(t, g);
                    expect(drawn(rig), `${kind} alpha ${g} at ${t}`).toEqual(drawn(rig).map(() => false));
                    expect(live(rig.emitters[0])?.[0], `${kind} alpha ${g} at ${t}`).toBe(want[0]);
                }
                const got: number[] = [want[0]];
                for (let i = 0; i < 14; i++) {
                    at(20.125 + 0.125 * i, 1);
                    expect(drawn(rig).every(Boolean), `${kind} alpha ${g} frame ${i}`).toBe(true);
                    got.push(live(rig.emitters[0])?.[0] ?? -1);
                }
                expect(rig.emitters[0].running).toBe(running);
                expect(got, `${kind} alpha ${g}`).toEqual(want);
                rig.destroy();
            }
        });

        it(`skips a ${kind} head like the alpha skip at a zero x, y or z scale on its chain, a zero scale3D axis, NaN and an underflowing product, and resumes from the same state`, async () => {
            const want = await reference(make);
            const idx = kind === "plain" ? 1 : 2;
            const cases: [string, (p: Parameters<NonNullable<Parameters<Awaited<ReturnType<typeof make>>["rig"]["pose"]>[6]>>[0]) => void, [number, number, number] | null][] = [
                ["zero x", (p) => (p[idx].scale = [0, 1, 1]), null],
                ["zero y", (p) => (p[idx].scale = [1, 0, 1]), null],
                ["zero z", (p) => (p[idx].scale = [1, 1, 0]), null],
                ["zero z on the root", (p) => (p[0].scale = [1, 1, 0]), null],
                ["NaN", (p) => (p[idx].scale = [1, Number.NaN, 1]), null],
                ["underflow", (p) => (p[idx].scale = [1e-20, 1e-20, 1]), null],
                ["scale3D", () => {}, [1, 0, 1]],
            ];
            for (const [name, edit, s3] of cases) {
                const { rig, at } = await make();
                const uip = rig.doc.nodes[idx].particles;
                at(0, 1);
                at(0.125, 1);
                const running = rig.emitters[0].running;
                if (uip && s3) uip.scale3D = s3;
                for (const t of [5, 20]) {
                    rig.pose(null, 0, VIEW, STAGE, t, false, (p) => {
                        p[0].alpha = 1;
                        edit(p);
                    });
                    expect(drawn(rig), `${kind} ${name} at ${t}`).toEqual(drawn(rig).map(() => false));
                    expect(live(rig.emitters[0])?.[0], `${kind} ${name} at ${t}`).toBe(want[0]);
                }
                if (uip && s3) uip.scale3D = [1, 1, 1];
                const got: number[] = [want[0]];
                for (let i = 0; i < 14; i++) {
                    at(20.125 + 0.125 * i, 1);
                    expect(drawn(rig).every(Boolean), `${kind} ${name} frame ${i}`).toBe(true);
                    got.push(live(rig.emitters[0])?.[0] ?? -1);
                }
                expect(rig.emitters[0].running, `${kind} ${name}`).toBe(running);
                expect(got, `${kind} ${name}`).toEqual(want);
                rig.destroy();
            }
        });

        it(`keeps a ${kind} head simulating at a tiny scale whose single-precision product is not zero, a negative scale and a scale3D of ten`, async () => {
            const want = await reference(make);
            const idx = kind === "plain" ? 1 : 2;
            for (const [name, scale, s3] of [
                ["tiny", [1e-7, 1e-7, 1], [1, 1, 1]],
                ["just above underflow", [1e-19, 1e-19, 1], [1, 1, 1]],
                ["mirrored", [-1, 1, 1], [1, 1, 1]],
                ["scale3D ten", [1, 1, 1], [10, 10, 10]],
            ] as const) {
                const { rig, at } = await make();
                const uip = rig.doc.nodes[idx].particles;
                if (uip) uip.scale3D = [...s3];
                at(0, 1);
                at(0.125, 1);
                rig.pose(null, 0, VIEW, STAGE, 5, false, (p) => {
                    p[0].alpha = 1;
                    p[idx].scale = [...scale];
                });
                expect(rig.emitters[0].holder.visible, `${kind} ${name}`).toBe(true);
                expect(live(rig.emitters[0])?.[0], `${kind} ${name}`).toBeGreaterThan(want[0]);
                rig.destroy();
            }
        });

        it(`draws a ${kind} head at an inherited alpha of one half as before`, async () => {
            const { rig, at } = await make();
            at(0, 1);
            at(0.125, 0.5);
            expect(emitterState(at(0.25, 0.5)[kind === "plain" ? 1 : 2]), kind).toBe("on");
            expect(drawn(rig).every(Boolean), kind).toBe(true);
            rig.destroy();
        });
    }
});

describe("a world-space UIParticle under the pause law", () => {
    it("hides its holder on a frame the alpha or the scale test skips and shows it again after", async () => {
        serveData({ textureCount: 0, textures: [], skeletonScale: 0.01, systems: [{ ...meshSystem("w", 10, 64), simulationSpace: "world" }] });
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["w"] } })]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        expect(rig.emitters.length).toBe(1);
        expect(rig.emitters[0].world).toBe(true);
        const at = (time: number, alpha: number, z = 1) =>
            rig.pose(null, 0, VIEW, STAGE, time, false, (p) => {
                p[0].alpha = alpha;
                p[1].scale = [1, 1, z];
            });
        at(0, 1);
        at(0.5, 1);
        expect(rig.emitters[0].holder.visible).toBe(true);
        const before = live(rig.emitters[0])?.[0];
        expect(before).toBeGreaterThan(0);
        at(1, 0);
        expect(rig.emitters[0].holder.visible, "alpha skip").toBe(false);
        at(1.5, 1, 0);
        expect(rig.emitters[0].holder.visible, "scale skip").toBe(false);
        expect(live(rig.emitters[0])?.[0]).toBe(before);
        at(2, 1);
        expect(rig.emitters[0].holder.visible).toBe(true);
        rig.destroy();
    });
});

describe("UIParticle mesh sharing", () => {
    async function load(meshShare?: [number, number]) {
        serveData({ textureCount: 0, textures: [], skeletonScale: 0.01, systems: [meshSystem("a", 10, 64)] });
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a"] }, ...(meshShare ? { meshShare } : {}) })]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const at = (time: number) => rig.pose(null, 0, VIEW, STAGE, time, false);
        return { rig, at };
    }

    async function quiet(meshShare: [number, number], held?: string) {
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { meshShare, ...(held ? { held } : {}) })]);
        return UiPrefabRig.load(doc, "/k", new AbortController().signal);
    }

    it("draws an Auto or Primary member alone in its group, and from a second live member on holds every member until all are gone", async () => {
        for (const mode of [1, 2]) {
            const a = await load([mode, -527973074]);
            a.at(0);
            a.at(0.5);
            expect(a.rig.emitters[0].holder.visible, `mode ${mode} alone`).toBe(true);
            expect(sharedGroup(-527973074)).toBe(false);
            const heldBefore = storyNeedCounters.byNeed.uiMeshSharing ?? 0;
            const b = await load([1, -527973074]);
            expect(sharedGroup(-527973074)).toBe(true);
            for (const r of [a, b]) {
                r.at(1);
                expect(r.rig.emitters[0].holder.visible, `mode ${mode} shared`).toBe(false);
                expect(r.rig.emitters[0].running, `mode ${mode} shared`).toBeNull();
            }
            expect(storyNeedCounters.byNeed.uiMeshSharing).toBe(heldBefore + 2);
            b.rig.destroy();
            a.at(2);
            expect(a.rig.emitters[0].holder.visible, `mode ${mode} after the other left`).toBe(false);
            a.rig.destroy();
            expect(sharedGroup(-527973074)).toBe(false);
            const c = await load([mode, -527973074]);
            c.at(3);
            c.at(3.5);
            expect(c.rig.emitters[0].holder.visible, `mode ${mode} alone again`).toBe(true);
            c.rig.destroy();
        }
        const d = await load([1, 9]);
        const e = await load([1, 9]);
        e.rig.destroy();
        d.at(0);
        d.at(0.5);
        expect(d.rig.emitters[0].holder.visible, "a member that overlapped another before its first frame").toBe(false);
        d.rig.destroy();
    });

    it("leaves a node out of sharing when its mode is None or its group is zero", async () => {
        for (const meshShare of [[0, 7], [1, 0], undefined] as ([number, number] | undefined)[]) {
            const a = await load(meshShare);
            const b = await load(meshShare);
            for (const r of [a, b]) {
                r.at(0);
                r.at(0.5);
                expect(r.rig.emitters[0].holder.visible, JSON.stringify(meshShare)).toBe(true);
            }
            a.rig.destroy();
            b.rig.destroy();
        }
    });

    it("holds a drawn sole member while another prefab's held or particle-less member of its group is live, and counts the hold", async () => {
        for (const [mode, held, group] of [
            [3, "uiMeshSharing", 31],
            [4, "uiMeshSharing", 32],
            [2, undefined, 33],
            [1, "uiScaleTurn", 34],
        ] as [number, string | undefined, number][]) {
            const a = await load([1, group]);
            a.at(0);
            a.at(0.5);
            expect(a.rig.emitters[0].holder.visible, `${mode} before`).toBe(true);
            const heldBefore = storyNeedCounters.byNeed.uiMeshSharing ?? 0;
            const other = await quiet([mode, group], held);
            expect(sharedGroup(group)).toBe(true);
            a.at(1);
            expect(a.rig.emitters[0].holder.visible, `${mode} beside it`).toBe(false);
            expect(a.rig.emitters[0].running, `${mode} beside it`).toBeNull();
            a.at(1.5);
            expect(storyNeedCounters.byNeed.uiMeshSharing, `${mode} counted once`).toBe(heldBefore + 1 + (held === "uiMeshSharing" ? 1 : 0));
            other.destroy();
            a.rig.destroy();
            expect(sharedGroup(group)).toBe(false);
        }
    });

    it("holds a drawn member while a held prefab's view or a held sticker joins its group, the view until it is gone, the sticker for good", async () => {
        const { UiPrefabView } = await import("./uiPrefabView");
        const { SceneGraph } = await import("./sceneGraph");
        const { heldSticker } = await import("./spellStickerView");
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ ...kv([]), held: "uiPrefabSubset", meshGroups: [41] })));
        const view = new UiPrefabView({ graph: new SceneGraph(), segment: "bgover", order: 1, key: "held" }, () => ({ clip: null, t: 0 }));
        expect(await view.load("/held[ui].json")).toBe(false);
        const a = await load([1, 41]);
        a.at(0);
        expect(a.rig.emitters[0].holder.visible).toBe(false);
        view.destroy();
        a.rig.destroy();
        expect(sharedGroup(41)).toBe(false);
        const b = await load([2, 41]);
        b.at(0);
        b.at(0.5);
        expect(b.rig.emitters[0].holder.visible, "alone once the view is gone").toBe(true);
        b.rig.destroy();
        expect(heldSticker({ ...kv([]), held: "uiClipWrap", meshGroups: [42] } as unknown as Parameters<typeof heldSticker>[0])).toBe(true);
        for (const t of [0, 1]) {
            const c = await load([1, 42]);
            c.at(t);
            expect(c.rig.emitters[0].holder.visible, `after the sticker, load ${t}`).toBe(false);
            c.rig.destroy();
        }
        expect(sharedGroup(42)).toBe(true);
    });
});

describe("a UIParticle's ported material", () => {
    it("refuses a src One blend for a particle material, as the export's port does, while a graphic may still take it", async () => {
        for (const blend of [
            [1, 1],
            [1, 10],
        ] as [number, number][]) {
            const m = { ...PORTED_MATERIAL, blend };
            expect(materialDrawable(m), `${blend}`).toBe(true);
            expect(particleMaterialDrawable(m), `${blend}`).toBe(false);
        }
        for (const blend of [
            [5, 1],
            [5, 10],
        ] as [number, number][])
            expect(particleMaterialDrawable({ ...PORTED_MATERIAL, blend }), `${blend}`).toBe(true);
        const sys = { ...meshSystem("s", 10, 64), renderMode: "billboard", tex: 0, uiNode: 3 };
        const data = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [sys] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : data));
        for (const [blend, shaded] of [
            [[5, 1], true],
            [[1, 1], false],
        ] as [[number, number], boolean][]) {
            const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"], materials: { 0: { ...PORTED_MATERIAL, blend } } } }), node("sys", 2)]);
            const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
            rig.pose(null, 0, VIEW, STAGE, 0, false);
            expect(rig.emitters[0].shading, `${blend}`).toBe(shaded);
            rig.destroy();
        }
    });
});

const shadedMesh = (rig: Awaited<ReturnType<typeof UiPrefabRig.load>>): Mesh<Shader> => rig.emitters[0].running?.foreground.children.find((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined) as Mesh<Shader>;

describe("UiPrefabRig with a depth-lane system", () => {
    const cone = { type: 4, lin: [100, 0, 0, 0, 100, 0, 0, 0, 1], unit: 100, rot: [0, 0.89, -0.46, 0, 0.46, 0.89, 1, 0, 0], scale: [1, 1, 1], pos: [0, 0, 0], radius: 0.61, thickness: 1, arc: 360, angle: 0, length: 5, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 };
    const lane = {
        name: "lane",
        blend: "normal",
        renderMode: "billboard",
        tex: null,
        duration: 5,
        looping: true,
        maxParticles: 50,
        lifetime: { mode: "const", v: 50 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 12 }] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        birthSpread: true,
        uiNode: 3,
        uiSort: 0,
        arrayOrder: 0.3,
        spawn3: cone,
        depth: { cam: 10000, unit: 100, world: false, pace: { mode: "const", v: 0.1 } },
        uiLane: { turn: [-62.74, -90, 0], speed: { mode: "range", min: 1, max: 0.4 } },
    };
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];

    it("hands the system the row of each frame's own pose and draws that frame in the lane's order under that row, not the row of the frame before or after", async () => {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [{ ...lane, tex: 0 }] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: Record<string, never>[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["lane"] } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        w.__PS_DEBUG = false;
        const frames: [number, number, number[] | null][] = [
            [1, 0, [0x3c23d70a, 0x42b40000]],
            [1, 0, [0x3c23d70a, 0x42b40000]],
            [1.0859894752502441, 0, [0x3c31edb3, 0x42b40000]],
            [1, 0, [0x3c23d70a, 0x42b40000]],
            [1.0447144508361816, 0, [0x3c2b2a80, 0x42b40000]],
            [1.0859894752502441, 0, [0x3c31edb3, 0x42b40000]],
            [1.0447144508361816, 5, null],
            [1.0664985179901123, 5, null],
            [1, 0, [0x3c23d70a, 0x42b40000]],
        ];
        const zs = [0.19099999964237213, -0.3991999924182892, 0.08129999786615372, 0.9714000225067139, 0.19009999930858612, -0.398499995470047, 0.08030000329017639, 0.970300018787384, 0.1914999932050705, -0.39989998936653137, 0.08060000091791153, 0.9700000286102295];
        type Lane = { zl: number; vzl: number; sprite: unknown };
        type Drawn = { seats: { live: Lane[] }; pool: { sprite: unknown }[]; container: { children: { halves?: { indices: number[] }[] }[] } };
        let e = null as unknown as Drawn;
        let first = -1;
        const rows: number[][] = [];
        const shown: number[][][] = [];
        for (const [i, [k, z, words]] of frames.entries()) {
            let seen: Parameters<typeof laneRow>[1] = [];
            rig.pose(null, 0, VIEW, STAGE, i / 60, false, (p) => {
                p[1].scale = [1, 1, k];
                p[3].z = z;
                seen = p;
            });
            const row = rig.emitters[0].running?.data.systems[0]?.uiLane?.row as number[];
            expect(row, `frame ${i}`).toEqual(laneRow(doc, seen, 3));
            if (words) expect(row.map(word)).toEqual(words);
            else expect(row[1]).not.toBe(90);
            rows.push(row);
            if (first < 0) {
                e = w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as unknown as Drawn;
                if (!e.seats) continue;
                expect(e.seats.live.length).toBe(12);
                for (const [j, p] of e.seats.live.entries()) [p.zl, p.vzl] = [zs[j], 0];
                first = i;
                continue;
            }
            expect(e.seats.live.map((p) => p.zl)).toEqual(zs);
            const halves = e.container.children.find((c) => "halves" in c)?.halves ?? [];
            shown.push(halves.map((h) => [e.pool.findIndex((p) => p.sprite === Object.getPrototypeOf(h)), h.indices[0] === 0 ? 0 : 1]));
        }
        const live = e.seats.live;
        const under = (row: number[]) => laneOrder(row, zs).map((k) => [e.pool.indexOf(live[k >> 1]), k & 1]);
        expect(first).toBe(0);
        expect(shown.length).toBe(frames.length - 1);
        expect(shown[0], "frame 1").toEqual(under(rows[1]));
        for (let i = 2; i < frames.length; i++) {
            const want = under(rows[i]);
            expect(shown[i - 1], `frame ${i}`).toEqual(want);
            expect(want, `frame ${i} against the frame before`).not.toEqual(under(rows[i - 1]));
            if (i + 1 < frames.length) expect(want, `frame ${i} against the frame after`).not.toEqual(under(rows[i + 1]));
        }
        expect(new Set(shown[1].map(([n]) => n)).size).toBe(12);
        rig.destroy();
    });

    it("draws a shaded lane system's triangles through the ported material in the lane's order under the row of the same frame, each with its own particle's corners", async () => {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [{ ...lane, tex: 0 }] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["lane"], materials: { 0: PORTED_MATERIAL } } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        w.__PS_DEBUG = false;
        const zs = [0.191, -0.3992, 0.0813, 0.9714, 0.1901, -0.3985, 0.0803, 0.9703, 0.1915, -0.3999, 0.0806, 0.97].map(Math.fround);
        let e: Registered | null = null;
        let before: number[] | null = null;
        let checked = 0;
        for (const [i, k] of [1, 1, 1.0859894752502441, 1, 1.0447144508361816, 1.0859894752502441, 1].entries()) {
            rig.pose(null, 0, VIEW, STAGE, i / 60, false, (p) => {
                p[1].scale = [1, 1, k];
            });
            const row = rig.emitters[0].running?.data.systems[0]?.uiLane?.row as number[];
            e ??= w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Registered;
            const live = e.seats?.live ?? [];
            if (before === null) {
                if (!live.length) continue;
                for (const [j, p] of live.entries()) [p.zl, p.vzl] = [zs[j], 0];
                before = row;
                continue;
            }
            const mesh = shadedMesh(rig);
            expect(e.container.renderable).toBe(false);
            expect(mesh.visible).toBe(true);
            expect(new Set(live.map((p) => ownTriangle(p.sprite, [0, 1, 2, 3], mesh.parent, 1).join())).size).toBe(12);
            const slots = laneOrder(row, zs);
            expect(meshTriangles(mesh), `frame ${i}`).toEqual(bakeTriangles(slots, live, mesh.parent));
            if (before && laneOrder(before, zs).join() !== slots.join()) {
                expect(meshTriangles(mesh), `frame ${i} against the row before`).not.toEqual(bakeTriangles(laneOrder(before, zs), live, mesh.parent));
                checked++;
            }
            before = row;
        }
        expect(checked).toBeGreaterThanOrEqual(4);
        rig.destroy();
    });
});

describe("a shaded UI system the bake sorts", () => {
    const sorted = (uiSort: number, more: Record<string, unknown> = {}) => ({
        name: "s",
        blend: "normal",
        renderMode: "billboard",
        tex: 0,
        duration: 5,
        looping: true,
        maxParticles: 200,
        lifetime: { mode: "const", v: 0.7 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "range", min: 20, max: 300 },
        startColor: { mode: "twoColors", min: { r: 1, g: 0, b: 0.2, a: 0.3 }, max: { r: 0, g: 1, b: 1, a: 1 } },
        emission: { enabled: true, rate: { mode: "const", v: 40 }, bursts: [{ t: 0, count: 20 }] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        uiNode: 3,
        uiSort,
        arrayOrder: 0.3,
        ...more,
    });
    const HIGH = {
        c: [
            [0, 1, 1, 1],
            [65535, 1, 1, 1],
        ],
        a: [
            [0, 0],
            [7710, 1],
            [40478, 1],
            [65535, 0],
        ],
    };
    const LOW = {
        c: [
            [0, 1, 1, 1],
            [65535, 1, 1, 1],
        ],
        a: [
            [0, 0],
            [28913, 1],
            [58211, 1],
            [65535, 0],
        ],
    };
    const WHITE = [
        { t: 0, r: 1, g: 1, b: 1, a: 1 },
        { t: 1, r: 1, g: 1, b: 1, a: 1 },
    ];

    async function run(uiSort: number, more: Record<string, unknown> = {}) {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [sorted(uiSort, more)] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"], materials: { 0: PORTED_MATERIAL } } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        w.__PS_DEBUG = false;
        let e: Registered | null = null;
        let differ = 0;
        let frames = 0;
        let uploads = -1;
        let paired = 0;
        let apart = 0;
        for (let i = 0; i < 90; i++) {
            rig.pose(null, 0, VIEW, STAGE, i / 60, false);
            e ??= w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Registered;
            const live = e.seats?.live ?? [];
            if (live.length < 2) continue;
            const mesh = shadedMesh(rig);
            const index = (mesh.geometry.getIndex() as unknown as { _updateID: number })._updateID;
            expect(index, `frame ${i}: the index buffer uploads again`).toBeGreaterThan(uploads);
            uploads = index;
            expect(e.container.renderable).toBe(false);
            expect(new Set(live.map((p) => ownTriangle(p.sprite, [0, 1, 2, 3], mesh.parent, 1).join())).size, `frame ${i}`).toBe(live.length);
            const slots = triOrder(
                uiSort,
                live.map((p) => triAge(p.pct ?? 0, p.inv ?? 1)),
            );
            const drawn = meshTriangles(mesh);
            expect(drawn, `frame ${i}`).toEqual(bakeTriangles(slots, live, mesh.parent));
            if (more.colorOverLife)
                slots.forEach((slot, q) => {
                    const p = live[slot >> 1] as Seated & { mix: number; startCol: Record<string, number> };
                    const t = jointAge(p.pct ?? 0, p.inv ?? 1);
                    const k = Math.floor(p.mix * 2 ** 23);
                    const want = bakePair(LOW, HIGH, t, k).map((v, c) => ((v + 1) * Math.round(p.startCol["rgba"[c]] * 255)) >> 8);
                    expect(
                        drawn[q].slice(4, 8).map((v) => Math.round(v * 255)),
                        `frame ${i} slot ${slot}`,
                    ).toEqual(want);
                    paired++;
                    apart += String(bakePair(LOW, HIGH, t, 0)) === String(bakePair(LOW, HIGH, t, 2 ** 23 - 1)) ? 0 : 1;
                });
            expect(
                systemTriangles(e.container).map((t) => [live.findIndex((p) => p.sprite === t.sprite), Array.from(t.corners)]),
                `frame ${i}: the runtime's own triangle layer`,
            ).toEqual(slots.map((s) => [s >> 1, BAKE_CORNERS[s & 1]]));
            const byPool = e.pool.filter((p) => p.sprite.visible).flatMap((p) => [p.sprite, p.sprite]);
            if (slots.some((s, k) => live[s >> 1].sprite !== byPool[k])) differ++;
            frames++;
        }
        rig.destroy();
        return { differ, frames, paired, apart };
    }

    it("tied on depth (no sort mode): draws its triangles in the sort's own order, not the pool's, each with its own particle's corners, texcoords and colour", async () => {
        const { differ, frames } = await run(0);
        expect(frames).toBeGreaterThan(60);
        expect(differ).toBeGreaterThan(60);
    });

    it("sorted by age, youngest first: draws its triangles in the bake's age order, not the pool's", async () => {
        const { differ, frames } = await run(2);
        expect(frames).toBeGreaterThan(60);
        expect(differ).toBeGreaterThan(60);
    });

    it("between two gradients: writes each particle's vertex colour as the bake's pair read at its own age and draw into its start colour", async () => {
        const { frames, paired, apart } = await run(0, { colorOverLife: { mode: "gradient", keys: HIGH, keysMin: LOW, stops: WHITE, stopsMin: WHITE, bakePair: true } });
        expect(frames).toBeGreaterThan(60);
        expect(paired).toBeGreaterThan(1000);
        expect(apart).toBeGreaterThan(500);
    });
});

describe("world-unit gravity under an animated scale", () => {
    async function fall(scale: number, world: boolean): Promise<number> {
        const sys = { ...meshSystem("g", 100, 1), lifetime: { mode: "const", v: 10 }, gravity: { mode: "const", v: 5 }, gravityWorld: world };
        serveData({ textureCount: 0, textures: [], skeletonScale: 0.01, systems: [sys] });
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], scale: [scale, scale, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["g"] } })]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const y = () => rig.emitters[0].holder.getBounds().y;
        rig.pose(null, 0, VIEW, STAGE, 0);
        rig.pose(null, 0, VIEW, STAGE, 0.5);
        const y0 = y();
        rig.pose(null, 0, VIEW, STAGE, 1.5);
        const d = y() - y0;
        rig.destroy();
        return d;
    }

    it("falls the same stage distance at the clip's 0.98 and 1.147 scales: gravity divides by the node's world scale", async () => {
        const low = await fall(0.98, true);
        const high = await fall(1.147, true);
        expect(low).toBeGreaterThan(0);
        expect(high / low).toBeCloseTo(1, 4);
        // 5 x 9.81 px/s^2 from rest at 0.5 s over the next second: v t + a t^2 / 2 = a.
        expect(low).toBeGreaterThan(5 * 9.81 * 0.95);
        expect(low).toBeLessThan(5 * 9.81 * 1.05);
    });

    it("scales with the node when the system is not marked world-unit", async () => {
        const low = await fall(0.98, false);
        const high = await fall(1.147, false);
        expect(high / low).toBeCloseTo(1.147 / 0.98, 6);
    });
});

describe("a UIParticle under a RectMask2D", () => {
    it("cuts its holder to the clip rect in stage pixels", async () => {
        serve();
        const doc = kv([node("root", null, { sizeDelta: [400, 200], clip: { padding: [10, 0, 0, 0], softness: [0, 0] } }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a", "b"] } })]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        rig.pose(null, 0, VIEW, STAGE, 0);
        const mask = rig.emitters[0].holder.mask as { getLocalBounds(): { x: number; y: number; width: number; height: number } } | null;
        expect(mask).toBeTruthy();
        const b = mask?.getLocalBounds();
        expect([b?.x, b?.y, b?.width, b?.height]).toEqual([450, 260, 390, 200]);
        const drawn = (mask as unknown as { geometry: { dirty: number } }).geometry.dirty;
        rig.pose(null, 0, VIEW, STAGE, 0);
        expect((mask as unknown as { geometry: { dirty: number } }).geometry.dirty).toBe(drawn);
        rig.pose(null, 0, { ...VIEW, x: VIEW.x + 20 }, STAGE, 0);
        expect(rig.emitters[0].holder.mask).toBe(mask);
        expect(mask?.getLocalBounds().x).toBe(470);
        rig.destroy();
    });
});

describe("systems drawn through the prefab's material port", async () => {
    const PIXI = await import("pixi.js");
    const { ShadedGroup, shadeRuns, systemContainers } = await import("./uiPrefabRig");
    const { UI_DEFAULT_FRAG, UI_PROGRAM_VERT } = await import("./uiShaders");
    const spec = (key = "fx") => ({ key, shader: () => PIXI.Shader.from(UI_PROGRAM_VERT, UI_DEFAULT_FRAG, { uMain: PIXI.Texture.WHITE, uTime: 0 }), blendMode: PIXI.BLEND_MODES.ADD });
    const attr = (m: Mesh<Shader>, k: string) => {
        const a = m.geometry.getAttribute(k);
        const data = m.geometry.getBuffer(k).data as unknown as Float32Array;
        const stride = a.stride ? a.stride / 4 : a.size;
        const out: number[] = [];
        for (let i = a.start / 4; i + a.size <= data.length; i += stride) out.push(...data.slice(i, i + a.size));
        return out;
    };

    it("redraws the runtime's visible billboards in the mesh parent's space with Unity's texcoord0 and the vertex colour", () => {
        const base = new PIXI.BaseTexture(new PIXI.BufferResource(new Uint8Array(32 * 32 * 4).fill(255), { width: 32, height: 32 }));
        const cell = new PIXI.Texture(base, new PIXI.Rectangle(16, 0, 16, 16));
        const parent = new PIXI.Container();
        parent.position.set(100, 50);
        const sys = new PIXI.Container();
        const a = new PIXI.Sprite(cell);
        a.anchor.set(0.5);
        a.position.set(10, -20);
        a.scale.set(2);
        a.tint = 0xff8000;
        a.alpha = 0.5;
        const dead = new PIXI.Sprite(cell);
        dead.visible = false;
        sys.addChild(a, dead);
        const group = new ShadedGroup(spec());
        parent.addChild(sys, group.mesh);
        new PIXI.Container().addChild(parent);
        parent.updateTransform();
        group.fill([sys], 0.5, 3);
        expect(sys.renderable).toBe(false);
        expect(group.mesh.visible).toBe(true);
        expect(group.mesh.size).toBe(6);
        expect(group.mesh.blendMode).toBe(PIXI.BLEND_MODES.ADD);
        expect(attr(group.mesh, "aVertexPosition").slice(0, 8)).toEqual([-6, -36, 26, -36, 26, -4, -6, -4]);
        expect(attr(group.mesh, "aUV").slice(0, 8)).toEqual([0.5, 1, 1, 1, 1, 0.5, 0.5, 0.5]);
        const col = attr(group.mesh, "aColor").slice(0, 4);
        expect(col.slice(0, 3)).toEqual([1, 128 / 255, 0].map((v) => Math.fround(v)));
        expect(col[3]).toBeCloseTo(Math.round((128 / 255) * 0.5 * 255) / 255, 6);
        expect(group.mesh.shader.uniforms.uTime).toBe(3);
        const uploads = () => (group.mesh.geometry.getBuffer("aVertexPosition") as unknown as { _updateID: number })._updateID;
        const before = uploads();
        a.visible = false;
        group.fill([sys], 1, 4);
        expect(uploads()).toBe(before + 1);
        expect(group.mesh.visible).toBe(false);
        group.destroy();
    });

    it("hands the material port a bake cell's own texcoords, which a flip into the image's rows and back would round", () => {
        const base = new PIXI.BaseTexture(new PIXI.BufferResource(new Uint8Array(32 * 32 * 4).fill(255), { width: 32, height: 32 }));
        const words = new Float32Array([0.6666666865348816, 0.333333283662796, 1, 0.333333283662796, 1, -(2 ** -24), 0.6666666865348816, -(2 ** -24)]);
        const cell = Object.assign(new PIXI.Texture(base, new PIXI.Rectangle(16, 0, 16, 16)), { bakeUV: words });
        cell._uvs.uvsFloat32.set(words.map((v, i) => (i & 1 ? 1 - v : v)));
        const parent = new PIXI.Container();
        const sys = new PIXI.Container();
        sys.addChild(new PIXI.Sprite(cell), new PIXI.Sprite(new PIXI.Texture(base, new PIXI.Rectangle(16, 0, 16, 16))));
        const group = new ShadedGroup(spec());
        parent.addChild(sys, group.mesh);
        new PIXI.Container().addChild(parent);
        parent.updateTransform();
        group.fill([sys], 1, 0);
        const uv = attr(group.mesh, "aUV");
        const bits = (a: ArrayLike<number>) => Array.from(new Uint32Array(Float32Array.from(a).buffer));
        expect(bits(uv.slice(0, 8))).toEqual(bits(words));
        expect(uv.slice(8, 16)).toEqual([0.5, 1, 1, 1, 1, 0.5, 0.5, 0.5]);
        expect(bits(words.map((v) => 1 - Math.fround(1 - v)))).not.toEqual(bits(words));
        group.destroy();
    });

    it("draws back-to-back runs of one material and alpha as the first run's mesh, quads in draw order, and keeps any run a drawn sibling separates", () => {
        const parent = new PIXI.Container();
        new PIXI.Container().addChild(parent);
        const sprite = (x: number) => {
            const c = new PIXI.Container();
            const s = new PIXI.Sprite(PIXI.Texture.WHITE);
            s.position.set(x, 0);
            c.addChild(s);
            return c;
        };
        const runs = [spec("m"), spec("m"), spec("m"), spec("n")].map((sp, i) => ({ group: new ShadedGroup(sp), containers: [sprite(i * 100)], alpha: 1 }));
        const other = sprite(900);
        parent.addChild(runs[0].containers[0], runs[0].group.mesh, runs[1].containers[0], runs[1].group.mesh, other, runs[2].containers[0], runs[2].group.mesh, runs[3].containers[0], runs[3].group.mesh);
        parent.updateTransform();
        shadeRuns(runs, 2);
        expect(runs.map((r) => r.group.mesh.visible)).toEqual([true, false, true, true]);
        expect(runs[0].group.mesh.size).toBe(12);
        expect(
            attr(runs[0].group.mesh, "aVertexPosition")
                .slice(0, 16)
                .filter((_, i) => i % 8 === 0),
        ).toEqual([0, 100]);
        expect(runs.every((r) => !r.containers[0].renderable)).toBe(true);
        expect(other.renderable).toBe(true);
        other.renderable = false;
        shadeRuns(runs, 2);
        expect(runs.map((r) => r.group.mesh.visible)).toEqual([true, false, false, true]);
        expect(runs[0].group.mesh.size).toBe(18);
        other.renderable = true;
        shadeRuns(
            [runs[0], runs[1], runs[2], { ...runs[3], alpha: 1 }].map((r, i) => (i === 1 ? { ...r, alpha: 0.5 } : r)),
            2,
        );
        expect(runs.map((r) => r.group.mesh.visible)).toEqual([true, true, true, true]);
        for (const r of runs) r.group.destroy();
    });

    it("grows past its first capacity and draws every quad", () => {
        const parent = new PIXI.Container();
        const sys = new PIXI.Container();
        for (let i = 0; i < 40; i++) sys.addChild(new PIXI.Sprite(PIXI.Texture.WHITE));
        const group = new ShadedGroup(spec());
        parent.addChild(sys, group.mesh);
        new PIXI.Container().addChild(parent);
        parent.updateTransform();
        group.fill([sys], 1, 0);
        expect(group.mesh.size).toBe(240);
        expect(group.mesh.geometry.getIndex().data.length).toBeGreaterThanOrEqual(240);
        group.destroy();
    });

    describe("a run whose quads outnumber what a 16-bit index reaches", () => {
        const seated = (counts: readonly number[]) => {
            const parent = new PIXI.Container();
            const group = new ShadedGroup(spec());
            const systems = counts.map((n) => {
                const sys = new PIXI.Container();
                for (let i = 0; i < n; i++) sys.addChild(new PIXI.Sprite(PIXI.Texture.WHITE));
                return sys;
            });
            parent.addChild(...systems, group.mesh);
            new PIXI.Container().addChild(parent);
            parent.updateTransform();
            return { group, systems };
        };
        const indices = (g: InstanceType<typeof ShadedGroup>) => g.mesh.geometry.getIndex().data as unknown as Uint16Array | Uint32Array;
        const own = (q: number) => [0, 1, 2, 2, 3, 0].map((c) => q * 4 + c);

        it("addresses every particle's own four vertices across two systems of 9,000", () => {
            const { group, systems } = seated([9000, 9000]);
            group.fill(systems, 1, 0);
            const idx = indices(group);
            expect(idx).toBeInstanceOf(Uint32Array);
            expect(group.mesh.size).toBe(18000 * 6);
            for (let q = 0; q < 18000; q++) expect(Array.from(idx.subarray(q * 6, q * 6 + 6))).toEqual(own(q));
            group.destroy();
        });

        it("keeps the first system's triangles first and each system's own order, a sorted system's halves included", () => {
            const { group, systems } = seated([9000, 0]);
            const second = new PIXI.Container();
            const sprites = Array.from({ length: 9000 }, () => new PIXI.Sprite(PIXI.Texture.WHITE));
            const layer = new PIXI.Container() as Container & { halves: unknown[] };
            layer.halves = [];
            for (let j = 8999; j >= 0; j--) {
                for (const corners of [new Uint16Array([0, 1, 3]), new Uint16Array([1, 2, 3])]) layer.halves.push(Object.assign(Object.create(sprites[j]), { indices: corners }));
            }
            second.addChild(layer);
            systems[0].parent.addChild(second);
            group.fill([systems[0], second], 1, 0);
            const idx = indices(group);
            const expected: number[] = [];
            for (let q = 0; q < 9000; q++) expected.push(...own(q));
            for (let k = 0; k < 9000; k++) expected.push(...[0, 1, 3, 1, 2, 3].map((c) => (9000 + k) * 4 + c));
            expect(group.mesh.size).toBe(expected.length);
            expect(Array.from(idx.subarray(0, 6 * 9000))).toEqual(expected.slice(0, 6 * 9000));
            expect(idx.subarray(6 * 9000, expected.length)).toEqual(new Uint32Array(expected.slice(6 * 9000)));
            group.destroy();
        });

        it("stays 16-bit up to 16,383 quads and goes 32-bit from 16,384, and comes back to 16-bit when the run shrinks", () => {
            const small = seated([100]);
            small.group.fill(small.systems, 1, 0);
            expect(indices(small.group)).toBeInstanceOf(Uint16Array);
            small.group.destroy();
            const edge = seated([16383]);
            edge.group.fill(edge.systems, 1, 0);
            expect(indices(edge.group)).toBeInstanceOf(Uint16Array);
            expect(Array.from(indices(edge.group).subarray(16382 * 6, 16383 * 6))).toEqual(own(16382));
            edge.group.destroy();
            const over = seated([16384]);
            over.group.fill(over.systems, 1, 0);
            expect(indices(over.group)).toBeInstanceOf(Uint32Array);
            expect(Array.from(indices(over.group).subarray(16383 * 6, 16384 * 6))).toEqual(own(16383));
            for (const c of over.systems[0].children.slice(100)) c.visible = false;
            over.group.fill(over.systems, 1, 1);
            expect(indices(over.group)).toBeInstanceOf(Uint16Array);
            expect(over.group.mesh.size).toBe(600);
            expect(Array.from(indices(over.group).subarray(0, 600))).toEqual(Array.from({ length: 100 }, (_, q) => own(q)).flat());
            over.group.destroy();
        });
    });

    it("maps built systems to their containers and gives up when the runtime seated any elsewhere", () => {
        const fg = new PIXI.Container();
        const [c0, c2] = [new PIXI.Container(), new PIXI.Container()];
        fg.addChild(c0, c2);
        const l = { data: { systems: [{}, {}, {}] }, drops: () => [{ sys: 1, name: "x", reason: "r" }], hazeBehind: new PIXI.Container(), background: new PIXI.Container(), backdropWashes: [new PIXI.Container()], foreground: fg } as unknown as Parameters<typeof systemContainers>[0];
        expect([...(systemContainers(l, null) ?? [])]).toEqual([
            [0, c0],
            [2, c2],
        ]);
        expect([...(systemContainers(l, [4, 5, 7]) ?? [])].map(([k]) => k)).toEqual([4, 7]);
        l.background.addChild(new PIXI.Container());
        expect(systemContainers(l, null)).toBeNull();
    });

    it("seat one mesh per run of equal materials right after the run's first system and hide the runtime's stand-ins", async () => {
        serveData({ textureCount: 0, textures: [], skeletonScale: 0.01, systems: [meshSystem("a"), meshSystem("b"), meshSystem("c"), meshSystem("d")] });
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a", "b", "c", "d"] } })]);
        const shaded = new Map([
            [1, spec("m")],
            [2, spec("m")],
            [3, spec("n")],
        ]);
        const [e] = await Emitters.loadGated(doc, 1, "/k/p1.json", new AbortController().signal, shaded);
        new PIXI.Container().addChild(e.holder);
        e.step("on", 0, false);
        expect(e.shading).toBe(true);
        const kids = (e.running as NonNullable<typeof e.running>).foreground.children;
        const meshes = kids.filter((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined);
        expect(meshes.map((m) => kids.indexOf(m))).toEqual([2, 5]);
        e.holder.updateTransform();
        shadeRuns(
            e.shadedRuns.map((r) => ({ ...r, alpha: 1 })),
            1,
        );
        expect([0, 1, 3, 4].map((k) => kids[k].renderable)).toEqual([true, false, false, false]);
        e.step("off", 1, false);
        expect(meshes.every((m) => m.parent === null)).toBe(true);
        e.destroy();
    });

    it("draw none of a set whose systems the runtime seated outside the foreground rather than its white stand-ins", async () => {
        serveData({ textureCount: 0, textures: [], skeletonScale: 0.01, characterSort: 0, systems: [{ ...meshSystem("a"), sort: -5 }, meshSystem("b")] });
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["a", "b"] } })]);
        const [e] = await Emitters.loadGated(doc, 1, "/k/p1.json", new AbortController().signal, new Map([[1, spec()]]));
        e.step("on", 0, false);
        const l = e.running as NonNullable<typeof e.running>;
        expect(l.background.children.length).toBe(1);
        expect(e.shading).toBe(false);
        expect([l.hazeBehind, l.background, l.foreground, ...l.backdropWashes].every((c) => !c.renderable)).toBe(true);
        e.destroy();
    });
});

describe("a prewarm UI lane system's first frame", () => {
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const real = (w: number) => new Float32Array(new Uint32Array([w]).buffer)[0];
    type Warm = { pct: number; zl: number; inv: number };
    type Drawn = { seats?: { live: Warm[] }; laneT: number; emitAcc: number; cineTime: number };
    type Row = [number, number, number, number[][]];

    async function warm(c: (typeof WARM.cases)[number], over: Record<string, unknown> = {}) {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [{ ...WARM.system, ...c.over, ...over, name: "warm", tex: 0, uiNode: 3 }] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        vi.spyOn(Math, "random").mockReturnValue(c.random);
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["warm"] } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        w.__PS_DEBUG = false;
        const rows = (frames: number, paused = 0): Row[] => {
            const out: Row[] = [];
            let cine = 0;
            for (let i = 0; i < paused + frames; i++) {
                rig.pose(null, 0, VIEW, STAGE, i / 60, false, (p) => {
                    p[0].alpha = i < paused ? 0 : 1;
                });
                const e = w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Drawn;
                const live = e.seats?.live ?? [];
                if (i >= paused) {
                    out.push([word(e.laneT), word(e.emitAcc), live.length, live.map((p) => [word(p.pct), word(p.zl)]).sort((a, b) => a[0] - b[0] || a[1] - b[1])]);
                    cine += 1 / 60;
                } else expect(live.length, `paused frame ${i}`).toBe(0);
                expect(e.cineTime, `the real-time clock on frame ${i}`).toBe(cine);
                for (const p of live) expect(word(p.inv)).toBe(c.born[2]);
            }
            rig.destroy();
            vi.restoreAllMocks();
            return out;
        };
        return rows;
    }

    it("cuts the first unskipped frame's Simulate of dt plus the duration up to ten seconds as the frame loop does, on top of the pre-roll's leftover", () => {
        expect(WARM.steps.length).toBe(80);
        for (const [left, dt, d, runs] of WARM.steps as [number, number, number, number[][]][]) {
            const want = runs.flatMap(([w, n]) => Array<number>(n).fill(w));
            expect(uiWarmSteps(real(left), real(dt), real(d)).map(word), `left ${real(left)} dt ${real(dt)} duration ${real(d)}`).toEqual(want);
        }
        expect(uiWarmSteps(0, 1 / 60, 99).length).toBe(302);
        expect(uiWarmSteps(2 ** -18, 1 / 60, 5).length).toBe(152);
    });

    it("starts a pre-roll on the clock the engine sizes in single precision, where a clock in doubles misses", () => {
        let missed = 0;
        for (const [sec, d, clock] of WARM.clocks) {
            const [s, dur] = [real(sec), real(d)];
            expect(word(uiWarmClock(s, dur)), `pre-roll ${s} over ${dur}`).toBe(clock);
            if (word(Math.fround((Math.ceil(s / dur) * dur - s) % dur)) !== clock) missed++;
        }
        expect(WARM.clocks.length).toBe(240);
        expect(missed).toBe(40);
    });

    it("pre-rolls, clears and steps dt plus the duration up to ten seconds on the first unskipped frame, then one step a frame, as the engine does on the same draws", async () => {
        expect(WARM.cases.length).toBe(10);
        for (const c of WARM.cases) {
            const got = (await warm(c))(10);
            expect(got, c.name).toEqual(c.frames);
        }
        expect(WARM.cases.some((c) => (c.frames as Row[]).some((f) => f[2] > 100))).toBe(true);
    });

    it("waits for the first frame the alpha does not skip, then starts as the engine's first-frame branch does", async () => {
        for (const c of [WARM.cases[0], WARM.cases[5]]) {
            const got = (await warm(c))(10, 3);
            expect(got, c.name).toEqual(c.frames);
        }
    });

    it("keeps the pre-roll's particles and its old first frame without the mark, so only a marked system is cleared", async () => {
        const c = WARM.cases[0];
        const plain = (await warm(c, { uiWarm: undefined }))(1);
        const marked = c.frames[0] as Row;
        expect(plain[0][0]).not.toBe(marked[0]);
        expect(plain[0][3]).not.toEqual(marked[3]);
    });
});

describe("a counted prewarm UI system off the lane", () => {
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Part = { sprite: { visible: boolean }; pct?: number };
    type Drawn = { pool: Part[]; laneT: number; emitAcc: number; lawLeft: number; cineTime: number; time: number };
    type Row = [number, number, number, number, number[]];
    type Case = (typeof LAW.cases)[number];
    const SYSTEMS = LAW.systems as Record<string, Record<string, unknown>>;

    function system(c: Case, over: Record<string, unknown>) {
        const { drop, ...patch } = c.patch as Record<string, unknown> & { drop?: string[] };
        const s: Record<string, unknown> = { ...SYSTEMS[c.base], ...patch, ...over, name: "warm", tex: 0, uiNode: 3 };
        for (const k of drop ?? []) delete s[k];
        return s;
    }

    async function warm(c: Case, over: Record<string, unknown> = {}) {
        const sys = system(c, over);
        const d = sys.duration as number;
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [sys] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        vi.spyOn(Math, "random").mockReturnValue(0.5);
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["warm"] } }), node("sys", 2)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        w.__PS_DEBUG = false;
        return (frames: number, paused = 0): Row[] => {
            const out: Row[] = [];
            let cine = 0;
            for (let i = 0; i < paused + frames; i++) {
                rig.pose(null, 0, VIEW, STAGE, i / 60, false, (p) => {
                    p[0].alpha = i < paused ? 0 : 1;
                });
                const e = w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Drawn;
                const live = e.pool.filter((p) => p.sprite.visible);
                if (i >= paused) {
                    out.push([word(e.laneT), word(e.emitAcc), word(e.lawLeft), live.length, live.map((p) => word(p.pct ?? Number.NaN)).sort((a, b) => a - b)]);
                    const off = Math.abs((((e.time % d) + d) % d) - e.laneT);
                    expect(Math.min(off, d - off), `the system clock on frame ${i}`).toBeLessThan(1e-3);
                    cine += 1 / 60;
                } else expect(live.length, `paused frame ${i}`).toBe(0);
                expect(e.cineTime, `the real-time clock on frame ${i}`).toBe(cine);
            }
            rig.destroy();
            vi.restoreAllMocks();
            return out;
        };
    }

    it("pre-rolls, clears, then steps dt plus the duration up to ten seconds at the system's speed in the engine's steps, carrying the rest under 1e-6, and counts every frame on the engine's law", async () => {
        expect(LAW.cases.length).toBe(37);
        expect(Object.keys(SYSTEMS).length).toBe(14);
        for (const c of LAW.cases) {
            const got = (await warm(c))(10);
            expect(got, c.name).toEqual(c.frames);
        }
        const rows = LAW.cases.map((c) => c.frames as Row[]);
        expect(rows.some((f) => f.some((r) => r[2] !== 0))).toBe(true);
        expect(LAW.cases.some((c) => c.steps > 1000)).toBe(true);
        expect(LAW.cases.filter((c) => c.patch && "simSpeed" in c.patch).length).toBeGreaterThanOrEqual(4);
    });

    it("waits for the first frame the alpha does not skip, then starts as the engine's first frame does", async () => {
        for (const name of ["act3mainss_02 p51 smoke_left", "act3mainss_02 p5 blood_point1", "glitch_glow / duration 0.3, two bursts"]) {
            const c = LAW.cases.find((x) => x.name === name) as Case;
            expect((await warm(c))(10, 3), name).toEqual(c.frames);
        }
    });

    it("keeps the pre-roll's particles and another first frame without the start mark", async () => {
        let apart = 0;
        for (const c of LAW.cases.slice(0, 14)) {
            const got = (await warm(c, { uiWarm: undefined }))(1);
            if (JSON.stringify(got[0]) !== JSON.stringify(c.frames[0])) apart++;
        }
        expect(apart).toBe(14);
    });
});

describe("a UI system its own gate switches back on under a running UIParticle", () => {
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Case = (typeof SWITCH.cases)[number];
    type Part = { sprite: { visible: boolean } };
    type Drawn = { pool: Part[]; laneT: number; emitAcc: number; lawLeft: number };

    function system(c: Case, over: Record<string, unknown> = {}) {
        return {
            name: "s",
            blend: "normal",
            renderMode: "billboard",
            tex: 0,
            duration: c.duration,
            looping: c.looping,
            maxParticles: c.cap,
            lifetime: { mode: "const", v: c.life },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 0 },
            startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
            emission: { enabled: true, rate: { mode: "const", v: c.rate }, bursts: [] },
            pos: [0, 0],
            rot: 0,
            storyExact: true,
            stepAge: true,
            emitLaw: true,
            uiNode: 3,
            ...(c.delay > 0 && !c.prewarm ? { emitDelay: [c.delay] } : {}),
            ...(c.prewarm ? { prewarm: true, prewarmSec: 2, uiWarm: true } : {}),
            ...over,
        };
    }

    /** Frames on the stage's sixtieths, the gate off for `off` frames and then on: each later frame's clock, accumulator, owed time and live count. */
    async function drive(sys: Record<string, unknown>, off: number, frames: number, gated = true, skipped: readonly number[] = []) {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [sys] });
        const blobs: Promise<string>[] = [];
        vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => `blob:${blobs.push(b.text())}`, revokeObjectURL: () => {} }));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : String(u).startsWith("blob:") ? await blobs[Number(String(u).slice(5)) - 1] : set));
        vi.spyOn(Math, "random").mockReturnValue(0.5);
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"] } }), node("fire", 1, { active: !gated }), node("sys", 2)], gated ? [switchOn(2, 0.5)] : []);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const out: number[][] = [];
        for (let i = 0; i < off + frames; i++) {
            rig.pose(gated ? 0 : null, i < off ? 0.1 : 0.6, VIEW, STAGE, i / 60, false, (p) => {
                p[0].alpha = skipped.includes(i - off) ? 0 : 1;
            });
            await new Promise((r) => setTimeout(r, 0));
            if (i < off) continue;
            const e = w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Drawn;
            out.push([word(e.laneT), word(e.emitAcc), word(e.lawLeft), e.pool.filter((p) => p.sprite.visible).length]);
        }
        w.__PS_DEBUG = false;
        rig.destroy();
        vi.restoreAllMocks();
        return out;
    }

    it("steps the switch frame twice, the particle pass's step and then the renderer's, and every later frame once, on the engine's clock, accumulator, owed time and count", async () => {
        expect(SWITCH.cases.length).toBe(7);
        for (const c of SWITCH.cases) expect(await drive(system(c), 3, 3), c.name).toEqual(c.frames);
    });

    it("spends a start delay inside the particle pass's step, and draws none for a prewarm system, whose Play pre-roll survives uncleared", async () => {
        const delayed = SWITCH.cases.filter((c) => c.delay > 0);
        expect(delayed.map((c) => [c.prewarm, c.delay])).toEqual([
            [false, 0.025],
            [false, 0.01],
            [true, 0.025],
        ]);
        for (const c of delayed) expect(await drive(system(c), 3, 3), c.name).toEqual(c.frames);
        const warm = SWITCH.cases.filter((c) => c.prewarm);
        expect(warm[0].frames).toEqual(warm[1].frames);
        expect(warm[0].frames[0][3]).toBe(12);
    });

    it("differs from a single step on the switch frame, which is what the reader drew before", async () => {
        for (const c of SWITCH.cases) {
            const single = await drive(system(c), 3, 1);
            expect(single[0][0], c.name).toBe(c.frames[0][0]);
            expect(c.native[0], c.name).not.toBe(c.frames[0][0]);
        }
    });

    it("keeps one step for a set whose gate is on when the UIParticle itself appears, whose Set clears and pauses it first", async () => {
        const c = SWITCH.cases[0];
        const first = await drive(system(c), 0, 1, false);
        expect(first[0][0]).toBe(word(Math.fround(1 / 60)));
        expect(first[0][0]).toBe(c.native[0]);
    });

    it("leaves a set the renderer skips on the particle pass's list, stepped once a frame until the renderer's first Simulate, which adds its own step", async () => {
        const c = SWITCH.cases[0];
        const ticks = [c.native[0], ...c.frames.map((f) => f[0])];
        expect((await drive(system(c), 3, 3, true, [0])).map((r) => r[0])).toEqual([ticks[0], ticks[2], ticks[3]]);
        expect((await drive(system(c), 3, 3, true, [0, 1])).map((r) => r[0])).toEqual([ticks[0], ticks[1], ticks[3]]);
        expect((await drive(system(c), 0, 3, false, [0])).map((r) => r[0])).toEqual([0, ticks[0], ticks[1]]);
    });

    it("replays only a set whose own gate came back while the UIParticle stayed on, not one shown again with its UIParticle", async () => {
        const c = SWITCH.cases[0];
        serveData({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [system(c)] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        const doc = kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("uip", 0, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"] } }), node("fire", 1, { active: false }), node("sys", 2)], [switchOn(2, 0.5)]);
        const rig = await UiPrefabRig.load(doc, "/k", new AbortController().signal);
        const replayed = () => rig.emitters[0].running?.data.systems[0].uiReplay;
        rig.pose(0, 0.1, VIEW, STAGE, 0);
        rig.pose(0, 0.6, VIEW, STAGE, 1 / 60);
        expect(replayed()).toBe(true);
        rig.pose(0, 0.1, VIEW, STAGE, 2 / 60);
        await new Promise((r) => setTimeout(r, 0));
        rig.pose(0, 0.6, VIEW, STAGE, 3 / 60, false, (p) => {
            p[1].active = false;
        });
        rig.pose(0, 0.6, VIEW, STAGE, 4 / 60);
        expect(replayed()).toBeUndefined();
        rig.destroy();
    });

    it("fires a burst in whichever of the switch frame's two steps its time falls in, as the burst test reads each step's span", async () => {
        const c = SWITCH.cases.find((x) => !x.looping) as Case;
        const burst = (t: number) => system(c, { emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t, count: 7 }] } });
        expect((await drive(burst(0), 3, 2)).map((r) => r[3])).toEqual([7, 7]);
        expect((await drive(burst(0.025), 3, 2)).map((r) => r[3])).toEqual([7, 7]);
        expect((await drive(burst(0.04), 3, 2)).map((r) => r[3])).toEqual([0, 7]);
    });
});

describe("a stretched UI system on the bake's camera frame", async () => {
    const { cameraFrame } = await import("./uiPrefabRig");
    const chain = (scale: [number, number, number], rot: [number, number, number, number] = [0, 0, 0, 1]) =>
        kv([node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1], alpha: 1 }), node("scene", 0, { scale, rot }), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: ["s"], materials: { 0: PORTED_MATERIAL } } }), node("sys", 2)]);
    const rest = (doc: UiDoc) => doc.nodes.map((n) => ({ active: n.active, enabled: true, anchorMin: n.anchorMin, anchorMax: n.anchorMax, pivot: n.pivot, sizeDelta: n.sizeDelta, anchoredPosition: n.anchoredPosition, z: null, scale: n.scale, rot: n.rot, alpha: null, color: null }));

    it("is the camera's frame exactly where nothing on the chain turns and the lossy scale under the canvas is one on every axis", () => {
        const doc = chain([100, 100, 100]);
        expect(cameraFrame(doc, rest(doc), 3)).toBe(true);
        expect(lossyScale(doc, rest(doc), 3)).toEqual([1, 1, 1]);
        for (const [scale, rot] of [
            [[1, 1, 1], undefined],
            [[100, 100, 100.0001], undefined],
            [[-100, 100, 100], undefined],
            [
                [100, 100, 100],
                [0, 0, 0.1, Math.sqrt(0.99)],
            ],
            [
                [100, 100, 100],
                [1e-9, 0, 0, 1],
            ],
        ] as [[number, number, number], [number, number, number, number] | undefined][]) {
            const d = chain(scale, rot);
            expect(cameraFrame(d, rest(d), 3), `${scale} ${rot}`).toBe(false);
        }
        const posed = rest(doc);
        posed[1] = { ...posed[1], scale: [100, 100, 100.5] };
        expect(cameraFrame(doc, posed, 3)).toBe(false);
    });

    const stretched = {
        name: "s",
        blend: "normal",
        renderMode: "stretch",
        stretchHead: true,
        stretch: { lengthScale: 1, velocityScale: 0.05, cameraVelocityScale: 0, unit: 100 },
        tex: 0,
        duration: 5,
        looping: true,
        maxParticles: 20,
        lifetime: { mode: "const", v: 2 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 200 },
        emitDir: [1, 0],
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] },
        pos: [0, 0],
        rot: 0,
        storyExact: true,
        stepAge: true,
        uiNode: 3,
    };

    async function shaded(scale: [number, number, number]) {
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [stretched] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const rig = await UiPrefabRig.load(chain(scale), "/k", new AbortController().signal);
        for (let i = 0; i < 4; i++) rig.pose(null, 0, VIEW, STAGE, i / 60);
        const mesh = rig.emitters[0].running?.foreground.children.find((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined) as Mesh<Shader> | undefined;
        return { rig, mesh };
    }

    it("draws a ported stretched head through its material with the bake's texcoord0 on B, C, D, A, tail first, and the quad the runtime laid", async () => {
        const { rig, mesh } = await shaded([100, 100, 100]);
        if (!mesh) throw new Error("no shaded mesh");
        const verts = mesh.geometry.getBuffer("aVertexPosition").data as unknown as Float32Array;
        expect(mesh.size).toBe(18);
        for (let q = 0; q < 3; q++) {
            const corner = (k: number) => Array.from(verts.slice((q * 4 + k) * 8, (q * 4 + k) * 8 + 4));
            for (let k = 0; k < 4; k++) expect(corner(k).slice(2), `quad ${q} corner ${k}`).toEqual([1, 1, 1, 0, 0, 0, 0, 1].slice(2 * k, 2 * k + 2));
            expect(corner(0)[0]).toBeLessThan(corner(3)[0]);
            expect(corner(1)[0]).toBeLessThan(corner(2)[0]);
            expect(corner(0)[1]).toBeCloseTo(corner(3)[1], 6);
            expect(corner(0)[1]).toBeGreaterThan(corner(1)[1]);
        }
        rig.destroy();
    });

    it("draws no quad off the camera's frame and counts the system held once, however many frames it stays there", async () => {
        const before = storyNeedCounters.byNeed.uiStretchFrame ?? 0;
        const { rig, mesh } = await shaded([1, 1, 1]);
        expect(rig.emitters[0].running?.data.systems[0].uiCameraFrame).toBe(false);
        expect(mesh?.size).toBe(18);
        const data = (mesh?.geometry.getBuffer("aVertexPosition").data ?? new Float32Array(0)) as unknown as Float32Array;
        for (let q = 0; q < (mesh?.size ?? 0) / 6; q++) for (const axis of [0, 1]) expect(new Set([0, 1, 2, 3].map((k) => data[(q * 4 + k) * 8 + axis])).size, `quad ${q}`).toBe(1);
        expect((storyNeedCounters.byNeed.uiStretchFrame ?? 0) - before).toBe(1);
        rig.destroy();
    });
    async function moved(scale: [number, number, number], burst = false, rot?: [number, number, number, number]) {
        const mods = { seed: null, velocity: null, noise: null, limit: null, gravity: { g: [0, -9.81, 0], modifier: [0, 0.2], scalar: 0.2 } };
        const spawn3 = { type: 4, lin: [100, 0, 0, 0, 100, 0, 0, 0, 1], unit: 100, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [1, 1, 1], pos: [0, 0, 0], radius: 0.1, thickness: 1, arc: 360, angle: 20, length: 5, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 };
        const sys = { ...stretched, spawn3, depth: { cam: 10000, unit: 100, world: false, pace: { mode: "const", v: 1 } }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: burst ? [{ t: 0, count: 3 }] : [] }, uiLane: { turn: [0, 0, 0], speed: { mode: "const", v: 2 }, mods } };
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [sys] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const rig = await UiPrefabRig.load(chain(scale, rot), "/k", new AbortController().signal);
        for (let i = 0; i < 3; i++) rig.pose(null, 0, VIEW, STAGE, i / 60);
        const mesh = rig.emitters[0].running?.foreground.children.find((k) => (k as Mesh<Shader>).shader?.uniforms?.uTime !== undefined) as Mesh<Shader> | undefined;
        return { rig, data: rig.emitters[0].running?.data.systems[0], mesh };
    }

    it("hands a stretched lane system its modules move the node's matrices for the bake each frame, off the camera's frame and not held, with gravity's inverse", async () => {
        const before = storyNeedCounters.byNeed.uiStretchFrame ?? 0;
        const { rig, data } = await moved([100, 100, 100]);
        expect(data?.uiCameraFrame).toBe(false);
        expect(data?.uiStretch?.lossy).toEqual([1, 1, 1]);
        expect(data?.uiStretch?.l2w.slice(12)).toEqual([0, 0, 90, 1]);
        expect((storyNeedCounters.byNeed.uiStretchFrame ?? 0) - before).toBe(0);
        expect(data?.uiLane?.inverse).toEqual([1, -0, 0, -0, 1, -0, 0, -0, 1]);
        rig.destroy();
    });

    it("draws a stretched lane particle's baked quad, B, C, D, A as a parallelogram along its travel, at a lossy scale that is not one", async () => {
        const { rig, data, mesh } = await moved([150, 150, 150], true);
        if (!mesh) throw new Error("no shaded mesh");
        expect(data?.uiStretch?.lossy).toEqual([1.5, 1.5, 1.5]);
        expect(mesh.size).toBe(18);
        const verts = mesh.geometry.getBuffer("aVertexPosition").data as unknown as Float32Array;
        for (let q = 0; q < 3; q++) {
            const corner = (k: number) => Array.from(verts.slice((q * 4 + k) * 8, (q * 4 + k) * 8 + 2));
            const [B, C, D, A] = [0, 1, 2, 3].map(corner);
            expect(Math.hypot(C[0] - B[0], C[1] - B[1]), `quad ${q} width`).toBeGreaterThan(0);
            expect(Math.hypot(A[0] - B[0], A[1] - B[1]), `quad ${q} length`).toBeGreaterThan(0);
            for (const axis of [0, 1]) expect(A[axis] + C[axis] - B[axis], `quad ${q} axis ${axis}`).toBeCloseTo(D[axis], 3);
        }
        rig.destroy();
    });

    it("keeps a turned chain's stretched lane system off the bake and counts it held once", async () => {
        const before = storyNeedCounters.byNeed.uiStretchFrame ?? 0;
        const { rig, data } = await moved([100, 100, 100], true, [0, 0, 0.1, Math.sqrt(0.99)]);
        expect(data?.uiStretch).toBeNull();
        expect((storyNeedCounters.byNeed.uiStretchFrame ?? 0) - before).toBe(1);
        rig.destroy();
    });

    it("gives a lane system gravity moves no inverse under a scale that is not uniform and counts it held once", async () => {
        const before = storyNeedCounters.byNeed.uiLaneScale ?? 0;
        const { rig, data } = await moved([100, 100, 50]);
        expect(data?.uiLane?.inverse).toBeNull();
        expect((storyNeedCounters.byNeed.uiLaneScale ?? 0) - before).toBe(1);
        rig.destroy();
    });
});
