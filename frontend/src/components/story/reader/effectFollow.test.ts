import { describe, expect, it, vi } from "vitest";
import type { AnimData } from "./effectAnim";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { loadParticles } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { MeshRig } = await import("./effectMesh");
const { aimWorld, coneTurn, frameTurns, gateSplit, markWorldFollows, nodeFollow, nodeSpins, ramMainColor, subsetData, toggledNodes, turnFrames, worldAims } = await import("./effectStage");
const { aimCone, unityEuler } = await import("#/lib/story/bgeffect");

type Live = { x: number; y: number; vx: number; vy: number; age: number; rand: number; sprite: { visible: boolean } };
type Emit = { pool: Live[]; container: { position: { x: number; y: number } } };

/** `ctrl` (node 1) slides right at 300 px/s for a second, carrying the system's node 2 from x 100. */
const ANIM: AnimData = {
    textures: [],
    textureWrap: [],
    nodes: [
        { name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true },
        { name: "ctrl", parent: 0, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true },
        { name: "spark", parent: 1, pos: [100, 40, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true },
    ],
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
                            [1, 300],
                        ],
                        null,
                        null,
                    ],
                },
            ],
        },
    ],
    animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "slide", clip: 0, loop: false, speed: 1, transitions: [] }] }],
};

const system = (inheritVelocity: object | null, simulationSpace = "world") => ({
    name: "spark",
    blend: "additive",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: true,
    maxParticles: 100,
    lifetime: { mode: "const", v: 3 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] },
    simulationSpace,
    pos: [100, 40],
    rot: 0,
    followBone: "#2",
    followBoneRot: true,
    inheritVelocity,
});

/** The reader's loop over the real runtime and rig: the rig first, then the systems with the node follow. */
async function play(inheritVelocity: object | null, frames: number, space = "world") {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [system(inheritVelocity, space)] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: Emit[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
    vi.unstubAllGlobals();
    w.__PS_DEBUG = false;
    const rig = await MeshRig.load(ANIM, "/x", null, new AbortController().signal);
    const follow = nodeFollow(loaded?.data.systems ?? [], rig);
    const e = w.__psRegs[0].emitters[0];
    const track: number[] = [];
    const screen = new Map<number, number[]>();
    for (let i = 0; i < frames; i++) {
        rig.update(1 / 30);
        loaded?.update(1 / 30, follow?.find, follow?.rest);
        track.push(e.container.position.x);
        for (const p of e.pool) if (p.sprite.visible) screen.set(p.rand, [...(screen.get(p.rand) ?? []), e.container.position.x + p.x]);
    }
    const live = e.pool.filter((p) => p.sprite.visible);
    loaded?.destroy();
    rig.destroy();
    return { follow, track, live, screen };
}

describe("a system riding an animated node", () => {
    it("travels with its node and keeps k times the node's velocity at birth, World particles left where they were born", async () => {
        const { follow, track, live } = await play({ mode: "initial", k: 0.5 }, 24);
        expect(follow).not.toBeNull();
        for (let i = 0; i < track.length; i++) expect(track[i]).toBeCloseTo(300 * ((i + 1) / 30), 3);
        const born = live.filter((p) => p.age < 0.5);
        expect(born.length).toBeGreaterThan(10);
        for (const p of born) {
            expect(p.vx).toBeCloseTo(150, 3);
            expect(p.vy).toBeCloseTo(0, 3);
        }
        const ages = live.map((p) => p.age);
        const oldest = live[ages.indexOf(Math.max(...ages))];
        const newest = live[ages.indexOf(Math.min(...ages))];
        expect(newest.x - oldest.x).toBeGreaterThan(100);
    });

    it("without inheritVelocity the particles still start at rest where the moving emitter was", async () => {
        const { live } = await play(null, 24);
        expect(live.length).toBeGreaterThan(10);
        for (const p of live) expect(Math.hypot(p.vx, p.vy)).toBe(0);
    });

    it("World particles hold their screen place as the node moves on; Local ones ride it", async () => {
        for (const [space, moves] of [
            ["world", false],
            ["local", true],
        ] as const) {
            const { screen } = await play(null, 24, space);
            const long = [...screen.values()].filter((xs) => xs.length >= 10);
            expect(long.length).toBeGreaterThan(5);
            for (const xs of long) {
                const drift = xs[xs.length - 1] - xs[0];
                if (moves) expect(drift).toBeCloseTo(300 * ((xs.length - 1) / 30), 3);
                else expect(Math.abs(drift)).toBeLessThan(1e-9);
            }
        }
    });

    it("a cone on a node its clip turns is aimed again each frame through that turn, after the cue's", async () => {
        const anim: AnimData = {
            ...ANIM,
            clips: [
                {
                    name: "swing",
                    length: 1,
                    loop: false,
                    tracks: [
                        {
                            node: 1,
                            prop: "euler",
                            keys: [
                                null,
                                null,
                                [
                                    [0, 0],
                                    [1, 90],
                                ],
                            ],
                        },
                    ],
                },
            ],
        };
        const frame: [[number, number, number], [number, number, number], [number, number, number]] = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ];
        const cone = { angleDeg: 30, frame3: frame, disc3: [frame[0], frame[1]] as [[number, number, number], [number, number, number]], radius: 10, offset3: [5, 0, 0] as [number, number, number] };
        const sys = {
            pos: [100, 40] as [number, number],
            startSpeed: { mode: "const" as const, v: 1 },
            startSize: { mode: "const" as const, v: 1 },
            followBone: "#2",
            cue: { pos3: [100, 40, 0] as [number, number, number], axes3: [frame[0], frame[1]] as [[number, number, number], [number, number, number]], dir3: null, localQuad: false, cone },
            shape: {} as { cone3d?: { axes: number[][]; origin: number[] } },
        };
        const still = { ...sys, followBone: "#0", cue: { ...sys.cue }, shape: {} as { cone3d?: unknown } };
        for (const turn of [null, [0, 180, 0] as [number, number, number]]) {
            const spins = nodeSpins([sys, still] as never, anim, turn);
            expect(spins?.cones.map((c) => c.node)).toEqual([2]);
            const rig = await MeshRig.load(anim, "/x", turn, new AbortController().signal);
            rig.update(0.5);
            const c = spins?.cones[0];
            const r = c ? rig.spin(c.node) : null;
            if (!c || !r || !spins) throw new Error("no spin");
            const t = spins.turn;
            aimCone(c.sys, c.cone, r.map((row) => [0, 1, 2].map((k) => row[0] * t[0][k] + row[1] * t[1][k] + row[2] * t[2][k])) as never);
            const want = { axes: [] as number[][], origin: [] as number[] };
            const ref = { ...sys, shape: {} as typeof sys.shape };
            const q = Math.PI / 4;
            const rz = [
                [Math.cos(q), -Math.sin(q), 0],
                [Math.sin(q), Math.cos(q), 0],
                [0, 0, 1],
            ];
            const full = unityEuler(turn ?? [0, 0, 0]);
            aimCone(ref as never, cone, full.map((row) => [0, 1, 2].map((k) => row[0] * rz[0][k] + row[1] * rz[1][k] + row[2] * rz[2][k])) as never);
            want.axes = ref.shape.cone3d?.axes ?? [];
            want.origin = ref.shape.cone3d?.origin ?? [];
            sys.shape.cone3d?.axes.flat().forEach((v, i) => {
                expect(v).toBeCloseTo(want.axes.flat()[i], 6);
            });
            sys.shape.cone3d?.origin.forEach((v, i) => {
                expect(v).toBeCloseTo(want.origin[i], 6);
            });
            rig.destroy();
        }
    });

    it("follows nothing unless every system names its node", () => {
        const flat = {
            turn: 0,
            linear: [
                [1, 0],
                [0, 1],
            ] as [[number, number], [number, number]],
        };
        const rig = { travel: () => [0, 0] as [number, number], reshape: () => flat };
        expect(nodeFollow([{ pos: [0, 0], followBone: "#1" }, { pos: [1, 1] }], rig)).toBeNull();
        expect(nodeFollow([{ pos: [0, 0], followBone: "Bone_01" }], rig)).toBeNull();
        expect(nodeFollow([], rig)).toBeNull();
        const f = nodeFollow([{ pos: [10, 20], followBone: "#4" }], { travel: (n) => (n === 4 ? [3, -5] : null), reshape: () => flat });
        expect(f?.rest.has("#4")).toBe(true);
        const m = f?.find("#4");
        expect([m?.tx, m?.ty]).toEqual([13, -15]);
        expect(f?.find("#5")).toBeNull();
    });
});

/** `ctrl` (node 1) turns about z from 0 to 90 degrees over a second, carrying its child `spark` (node 2) from (100, 40). */
const SWING: AnimData = {
    ...ANIM,
    clips: [
        {
            name: "swing",
            length: 1,
            loop: false,
            tracks: [
                {
                    node: 1,
                    prop: "euler",
                    keys: [
                        null,
                        null,
                        [
                            [0, 0],
                            [1, 90],
                        ],
                    ],
                },
            ],
        },
    ],
};

type Frame = { transform: { updateLocalTransform(): void; localTransform: { apply(p: { x: number; y: number }): { x: number; y: number } } } };

/** The swing through the real runtime and rig, 30 frames: each live particle's screen place (y up) per frame, the emitter's place and the newest particle's screen velocity at the end. */
async function swing(space: string) {
    const sys = { ...system(null, space), startSpeed: { mode: "const", v: 100 }, emitDir: [1, 0] };
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: { pool: Live[]; container: Frame }[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
    vi.unstubAllGlobals();
    w.__PS_DEBUG = false;
    const rig = await MeshRig.load(SWING, "/x", null, new AbortController().signal);
    const follow = nodeFollow(loaded?.data.systems ?? [], rig);
    const e = w.__psRegs[0].emitters[0];
    const toScreen = (x: number, y: number) => {
        e.container.transform.updateLocalTransform();
        const q = e.container.transform.localTransform.apply({ x, y: -y });
        return [q.x, -q.y];
    };
    const places = new Map<number, number[][]>();
    let emitter: number[] = [];
    let newest: number[] = [];
    for (let i = 0; i < 30; i++) {
        rig.update(1 / 30);
        loaded?.update(1 / 30, follow?.find, follow?.rest);
        for (const p of e.pool) if (p.sprite.visible) places.set(p.rand, [...(places.get(p.rand) ?? []), toScreen(p.x, p.y)]);
        emitter = toScreen(100, 40);
        const young = e.pool.filter((p) => p.sprite.visible).sort((a, b) => a.age - b.age)[0];
        const o = toScreen(0, 0);
        const v = toScreen(young.vx, young.vy);
        newest = [v[0] - o[0], v[1] - o[1]];
    }
    loaded?.destroy();
    rig.destroy();
    return { places, emitter, newest };
}

describe("a system under a node its clip turns", () => {
    it("sits where its own node is carried, leaves along the turned direction, and Local particles orbit while World ones keep their place and velocity", async () => {
        for (const space of ["world", "local"]) {
            const { places, emitter, newest } = await swing(space);
            expect(emitter[0]).toBeCloseTo(-40, 4);
            expect(emitter[1]).toBeCloseTo(100, 4);
            expect((Math.atan2(newest[1], newest[0]) * 180) / Math.PI).toBeCloseTo(90, 3);
            expect(Math.hypot(newest[0], newest[1])).toBeCloseTo(100, 4);
            const long = [...places.values()].filter((xs) => xs.length >= 10);
            expect(long.length).toBeGreaterThan(5);
            for (const xs of long) {
                const [a, m, b] = [xs[0], xs[Math.floor(xs.length / 2)], xs[xs.length - 1]];
                const bend = ((m[0] - a[0]) * (b[1] - a[1]) - (m[1] - a[1]) * (b[0] - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);
                const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
                if (space === "world") {
                    expect(Math.abs(bend)).toBeLessThan(1e-4);
                    expect(run).toBeCloseTo((100 * (xs.length - 1)) / 30, 4);
                } else expect(Math.abs(bend)).toBeGreaterThan(1);
            }
        }
    });
});

describe("an emitter that turns on its own node", () => {
    it("is not travelling, so an inheritVelocity system gives its particles nothing", async () => {
        const spin: AnimData = { ...SWING, clips: [{ ...SWING.clips[0], tracks: [{ ...SWING.clips[0].tracks[0], node: 2 }] }] };
        const sys = { ...system({ mode: "initial", k: 0.5 }), startSpeed: { mode: "const", v: 0 } };
        const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: { pool: Live[] }[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
        const rig = await MeshRig.load(spin, "/x", null, new AbortController().signal);
        const follow = nodeFollow(loaded?.data.systems ?? [], rig);
        for (let i = 0; i < 24; i++) {
            rig.update(1 / 30);
            loaded?.update(1 / 30, follow?.find, follow?.rest);
        }
        const live = w.__psRegs[0].emitters[0].pool.filter((p) => p.sprite.visible);
        expect(live.length).toBeGreaterThan(10);
        for (const p of live) expect(Math.hypot(p.vx, p.vy)).toBeLessThan(1e-6);
        loaded?.destroy();
        rig.destroy();
    });
});

describe("a system under a node its clip scales", () => {
    it("scales with it by its scalingMode: Hierarchy by the whole world scale, Local by its own node only, Shape not at all", async () => {
        const grow = [
            [0, 1],
            [1, 3],
        ] as [number, number][];
        const parent: AnimData = { ...ANIM, clips: [{ name: "grow", length: 1, loop: false, tracks: [{ node: 1, prop: "scale", keys: [grow, grow, null] }] }] };
        const own: AnimData = { ...ANIM, clips: [{ name: "grow", length: 1, loop: false, tracks: [{ node: 2, prop: "scale", keys: [grow, null, null] }] }] };
        const cases: [AnimData, number, number[]][] = [
            [parent, 0, [2, 2]],
            [parent, 1, [1, 1]],
            [parent, 2, [1, 1]],
            [own, 1, [2, 1]],
            [own, 2, [1, 1]],
        ];
        for (const [data, mode, want] of cases) {
            const rig = await MeshRig.load(data, "/x", null, new AbortController().signal);
            rig.update(0.5);
            const l = rig.reshape(2, mode)?.linear;
            expect([l?.[0][0], l?.[1][1]].map((v) => Number(v?.toFixed(9)))).toEqual(want);
            expect([l?.[0][1], l?.[1][0]].map((v) => Math.abs(v ?? 1))).toEqual([0, 0]);
            rig.destroy();
        }
    });
});

type Sprite = { visible: boolean; rotation: number; transform: { updateLocalTransform(): void; localTransform: { a: number; b: number } } };

describe("a World system under a node its clip turns", () => {
    it.each([
        [[1, 0], 90],
        [null, 180],
    ] as const)("draws its live particles at the screen orientation they had, while new ones leave along the turned direction (avg_072_speech ray; emitDir %j)", async (emitDir, wantDeg) => {
        const sys = { ...system(null, "world"), startSpeed: { mode: "const", v: 100 }, emitDir };
        const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
        markWorldFollows(data.systems as never);
        expect(data.systems[0].followBone).toBe("#2~w");
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: { pool: (Live & { sprite: Sprite })[]; container: Frame & { transform: { localTransform: { a: number; b: number; c: number; d: number } } } }[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
        const rig = await MeshRig.load(SWING, "/x", null, new AbortController().signal);
        const follow = nodeFollow(loaded?.data.systems ?? [], rig);
        const aims = worldAims((loaded?.data.systems ?? []) as never);
        expect(aims).toHaveLength(1);
        const e = w.__psRegs[0].emitters[0];
        const drawn = (p: { sprite: Sprite }) => {
            e.container.transform.updateLocalTransform();
            const m = e.container.transform.localTransform;
            return Math.atan2(m.b, m.a) + p.sprite.rotation;
        };
        const step = () => {
            rig.update(1 / 30);
            aimWorld(aims, (n) => rig.reshape(n, 2)?.turn);
            loaded?.update(1 / 30, follow?.find, follow?.rest);
        };
        step();
        const old = e.pool.find((p) => p.sprite.visible);
        if (!old) throw new Error("nothing born");
        const before = drawn(old);
        for (let i = 1; i < 30; i++) step();
        expect(old.sprite.visible).toBe(true);
        expect(drawn(old) - before).toBeCloseTo(0, 9);
        const young = e.pool.filter((p) => p.sprite.visible).sort((a, b) => a.age - b.age)[0];
        const m = e.container.transform.localTransform;
        const v = [m.a * young.vx + m.c * -young.vy, -(m.b * young.vx + m.d * -young.vy)];
        expect((((Math.atan2(v[1], v[0]) * 180) / Math.PI - wantDeg + 540) % 360) - 180).toBeCloseTo(0, 3);
        e.container.transform.updateLocalTransform();
        const at = e.container.transform.localTransform.apply({ x: 100, y: -40 });
        expect([at.x, -at.y].map((x) => Number(x.toFixed(4)))).toEqual([-40, 100]);
        loaded?.destroy();
        rig.destroy();
    });
});

describe("the follow's scalingMode", () => {
    it("reaches the follow's matrix: a Local system takes its own node's scale, not the parent's", () => {
        const flat = {
            turn: 0,
            linear: [
                [1, 0],
                [0, 1],
            ] as [[number, number], [number, number]],
        };
        const doubled = {
            turn: 0,
            linear: [
                [2, 0],
                [0, 2],
            ] as [[number, number], [number, number]],
        };
        const rig = { travel: () => [0, 0] as [number, number], reshape: (_n: number, mode: number) => (mode === 1 ? flat : doubled) };
        const local = nodeFollow([{ pos: [0, 0], followBone: "#1", scalingMode: 1 }], rig)?.find("#1");
        const hierarchy = nodeFollow([{ pos: [0, 0], followBone: "#1" }], rig)?.find("#1");
        expect(local?.a).toBe(1);
        expect(hierarchy?.a).toBe(2);
    });
});

describe("a cone on a node turned about two axes at once", () => {
    it("takes the node's turn with the container's in-plane part taken off before it, not after", () => {
        const R = (axis: 0 | 2, t: number) => {
            const [c, s] = [Math.cos(t), Math.sin(t)];
            return (
                axis === 2
                    ? [
                          [c, -s, 0],
                          [s, c, 0],
                          [0, 0, 1],
                      ]
                    : [
                          [1, 0, 0],
                          [0, c, -s],
                          [0, s, c],
                      ]
            ) as [[number, number, number], [number, number, number], [number, number, number]];
        };
        const mul = (a: number[][], b: number[][]) => a.map((r) => [0, 1, 2].map((c) => r[0] * b[0][c] + r[1] * b[1][c] + r[2] * b[2][c]));
        const r = mul(R(2, 1.2), R(0, 0.9)) as ReturnType<typeof R>;
        const flat = Math.atan2(r[1][0], r[0][0]);
        const I = R(2, 0);
        const q = coneTurn(r, flat, I);
        // The container turns q by flat in the plane, which must give the node's whole turn back.
        const back = mul(R(2, flat), q);
        back.flat().forEach((v, i) => {
            expect(v).toBeCloseTo(r.flat()[i], 12);
        });
    });
});

/** A story cone sweeping its arc once a second (Loop), on its own 1 s loop, ring radius 10 so each particle's spawn angle is its arc place. */
async function loopCone(over: Record<string, unknown>, steps: number[]) {
    const cone3d = {
        angleDeg: 0,
        radius: 10,
        radiusThickness: 0,
        arcDeg: 360,
        arcMode: "loop",
        arcSpeed: 1,
        length: 0,
        emitFrom: "base",
        randomDirection: 0,
        spherize: 0,
        disc: [
            [1, 0],
            [0, 1],
        ],
        axes: [
            [1, 0, 0],
            [0, 1, 0],
        ],
        origin: [0, 0],
    };
    const sys = { ...system(null, "local"), followBone: null, followBoneRot: false, duration: 1, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, shape: { type: "cone", cone3d }, ...over };
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [sys] };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: { pool: Live[] }[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
    vi.unstubAllGlobals();
    w.__PS_DEBUG = false;
    for (const dt of steps) loaded?.update(dt);
    const shares = w.__psRegs[0].emitters[0].pool
        .filter((p) => p.sprite.visible)
        .map((p) => {
            const a = Math.atan2(p.y - 40, p.x - 100) / (2 * Math.PI);
            return a - Math.floor(a);
        });
    loaded?.destroy();
    return shares;
}

describe("a Loop arc", () => {
    it("puts every particle of one burst at the arc place of the burst's time", async () => {
        const shares = await loopCone({ emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0.3, count: 4 }] } }, [0.1, 0.1, 0.1, 0.05]);
        expect(shares).toHaveLength(4);
        for (const u of shares) expect(u).toBeCloseTo(0.3, 9);
    });

    it("spreads the births of the frame that ends its start delay over the part of the frame after the delay, never wrapping to the loop's end", async () => {
        const shares = await loopCone({ delay: 0.25, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } }, [0.1, 0.1, 0.1]);
        expect(shares.length).toBeGreaterThan(0);
        for (const u of shares) expect(u).toBeLessThan(0.1);
    });
});

describe("which systems an active track gates", () => {
    const node = (name: string, parent: number | null, active = true) => ({ name, parent, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active });
    /** wlfmster_03: `spark` (3) and its children `lz` (5) go off in the end clip, `spark_ones` (4) is off at rest and goes on, `snow` (6) holds 1 to 1, `dead` (7) is off and nothing turns it on. */
    const anim = (): AnimData => ({
        ...ANIM,
        nodes: [node("root", null), node("static_offset", 0), node("fixed", 1), node("spark", 2), node("spark_ones", 2, false), node("lz", 3), node("snow", 2), node("dead", 2, false)],
        clips: [
            {
                name: "end",
                length: 1,
                loop: false,
                tracks: [
                    {
                        node: 3,
                        prop: "active",
                        keys: [
                            [
                                [0, 1],
                                [1, 0],
                            ],
                        ],
                    },
                    { node: 4, prop: "active", keys: [[[0, 1]]] },
                    {
                        node: 6,
                        prop: "active",
                        keys: [
                            [
                                [0, 1],
                                [1, 1],
                            ],
                        ],
                    },
                    { node: 0, prop: "active", keys: [[[0, 0]]] },
                ],
            },
        ],
    });

    it("a track holding the rest value switches nothing, and the root is the client's", () => {
        expect([...toggledNodes(anim())].sort()).toEqual([0, 3, 4]);
        const split = gateSplit([{ node: 6 }, { node: 1 }] as never, anim());
        expect(split).toBeNull();
    });

    it("gates a node whose track can leave its rest value anywhere: a key off 1 or 0, a dip between rest keys, any curved segment", () => {
        const one = (node: number, keys: [number, number][], segs?: number[][]) => {
            const a = anim();
            a.clips[0].tracks = [{ node, prop: "active", keys: [keys], ...(segs ? { segs: [segs] } : {}) }];
            return toggledNodes(a).has(node);
        };
        const rest1: [number, number][] = [
            [0, 1],
            [1, 1],
        ];
        expect(one(6, rest1)).toBe(false);
        expect(
            one(6, rest1, [
                [0, 0, 0, 0, 1],
                [1, 0, 0, 0, 1],
            ]),
        ).toBe(false);
        expect(
            one(6, rest1, [
                [0, 0, -1, 1, 1],
                [1, 0, 0, 0, 1],
            ]),
        ).toBe(true);
        expect(
            one(6, rest1, [
                [0, 0, 0, -0.5, 1],
                [1, 0, 0, 0, 1],
            ]),
        ).toBe(true);
        expect(
            one(6, rest1, [
                [0, -0.5, 0, 0, 1],
                [1, 0, 0, 0, 1],
            ]),
        ).toBe(true);
        expect(
            one(6, rest1, [
                [0, 0, 0.5, 0, 1],
                [1, 0, 0, 0, 1],
            ]),
        ).toBe(true);
        expect(
            one(6, [
                [0, 1],
                [1, 0.7],
            ]),
        ).toBe(true);
        expect(one(6, [[0, -1]])).toBe(true);
        expect(one(4, [[0, 0]])).toBe(false);
        expect(one(4, [[0, 0.3]])).toBe(true);
        expect(one(4, [[0, 0]], [[0, 0, 0, 0, 0.0005]])).toBe(true);
    });

    it("groups systems by the switched nodes on their chain, keeps the rest together, and leaves out one held off for good", () => {
        const split = gateSplit([{ node: 3 }, { node: 5 }, { node: 4, restActive: false }, { node: 6 }, { node: 7, restActive: false }] as never, anim());
        expect(split).toEqual({
            main: [3],
            sets: [
                { idx: [0, 1], nodes: [3] },
                { idx: [2], nodes: [4] },
            ],
        });
    });

    it("a system with playOnAwake off never plays, gated or not", () => {
        expect(gateSplit([{ node: 1 }, { node: 3, playOnAwake: false }, { playOnAwake: false }] as never, anim())).toEqual({ main: [0], sets: [] });
    });

    it("without nodes, a system off at rest in a prefab whose clips switch nothing is never drawn", () => {
        expect(gateSplit([{}, { restActive: false }] as never, null)).toEqual({ main: [0], sets: [] });
        expect(gateSplit([{}, {}] as never, null)).toBeNull();
    });

    it("a set's export loads only the textures its systems sample, renumbered", () => {
        const data = {
            textureCount: 6,
            textures: ["a", "b", "c", "d", "e", "f"],
            textureWrap: [0, 1, 0, 2, 0, 1],
            skeletonScale: 0.01,
            systems: [{ tex: 1 }, { tex: 3, trail: { tex: 1 }, ram: { mainTex: 5, dissolveTex: null } }],
            anim: { nodes: [] },
        };
        const sub = subsetData(data as never, [1]) as unknown as typeof data;
        expect(sub.textures).toEqual(["d", "b", "f"]);
        expect(sub.textureWrap).toEqual([2, 1, 1]);
        expect(sub.textureCount).toBe(3);
        expect(sub.systems).toEqual([{ tex: 0, trail: { tex: 1 }, ram: { mainTex: 2, dissolveTex: null } }]);
        expect("anim" in sub).toBe(false);
        expect(data.systems[1].tex).toBe(3);
    });
});

describe("a World system with a 3D spawn under a turning node", () => {
    it("turns its emitter matrix in the plane with the node, from the matrix it was exported with", () => {
        const lin = [100, 0, 0, 0, 50, 0, 7, 8, 9];
        const systems = [{ followBone: "#3~w", rot: 10, emitDir: null, spawn3: { lin: [...lin] } }];
        const aims = worldAims(systems as never);
        expect(aims).toHaveLength(1);
        aimWorld(aims, () => Math.PI / 2);
        const got = systems[0].spawn3.lin;
        [0, -50, 0, 100, 0, 0, 7, 8, 9].forEach((v, i) => {
            expect(got[i]).toBeCloseTo(v, 9);
        });
        aimWorld(aims, () => 0);
        systems[0].spawn3.lin.forEach((v, i) => {
            expect(v).toBeCloseTo(lin[i], 9);
        });
        expect(systems[0].rot).toBe(10);
    });
});

describe("systems whose frame an animated node turns out of the plane", () => {
    const tipped = [
        [1, 0, 0],
        [0, 0, -1],
        [0, 1, 0],
    ] as [[number, number, number], [number, number, number], [number, number, number]];

    it("turn their emitter matrix and a Local alignment frame by the node's whole turn, less the part their container carries", () => {
        const lin = [100, 0, 0, 0, 50, 0, 0, 0, 25];
        const frame = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        const systems = [
            { followBone: "#3~w", storyNeeds: ["frameTurned"], spawn3: { lin: [...lin] } },
            { followBone: "#4", storyNeeds: ["frameTurned"], alignFrame: [...frame], alignLocal: true },
            { followBone: "#4", storyNeeds: ["frameTurned"], alignFrame: [...frame] },
            { followBone: "#4", storyNeeds: ["alignFrame"], alignFrame: [...frame], alignLocal: true },
        ];
        const turns = frameTurns(systems as never);
        expect(turns.map((t) => [t.node, t.whole])).toEqual([
            [3, true],
            [4, false],
            [4, false],
        ]);
        turnFrames(
            turns,
            () => tipped,
            () => Math.PI / 2,
        );
        [100, 0, 0, 0, 0, -25, 0, 50, 0].forEach((v, i) => {
            expect(systems[0].spawn3?.lin[i]).toBeCloseTo(v, 9);
        });
        [0, 0, -1, -1, 0, 0, 0, 1, 0].forEach((v, i) => {
            expect(systems[1].alignFrame?.[i]).toBeCloseTo(v, 9);
        });
        expect(systems[2].alignFrame).toEqual(frame);
        expect(systems[3].alignFrame).toEqual(frame);
    });

    it("keep the exported frame while the rig has no pose for the node", () => {
        const systems = [{ followBone: "#3~w", storyNeeds: ["frameTurned"], spawn3: { lin: [1, 2, 3, 4, 5, 6, 7, 8, 9] } }];
        turnFrames(
            frameTurns(systems as never),
            () => null,
            () => 0,
        );
        expect(systems[0].spawn3.lin).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    });
});

describe("a distance emitter on a node its clip moves from the first frame (avg_dust_01)", () => {
    it("counts the travel of its first frame, from the clip's opening pose, once the stage records where it stands", async () => {
        const sys = { ...system(null, "world"), emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.1 } };
        const count = async (record: boolean) => {
            const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems: [structuredClone(sys)] };
            const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: { pool: Live[] }[] }[] };
            w.__PS_DEBUG = true;
            w.__psRegs = [];
            vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
            vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
            const loaded = await loadParticles("/x[particles].json", "/x[particles]/");
            vi.unstubAllGlobals();
            w.__PS_DEBUG = false;
            const rig = await MeshRig.load(ANIM, "/x", null, new AbortController().signal);
            const follow = nodeFollow(loaded?.data.systems ?? [], rig);
            if (record) loaded?.update(0, follow?.find, follow?.rest);
            rig.update(0.1);
            loaded?.update(0.1, follow?.find, follow?.rest);
            const n = w.__psRegs[0].emitters[0].pool.filter((p) => p.sprite.visible).length;
            loaded?.destroy();
            rig.destroy();
            return n;
        };
        // 30 px in the first 0.1 s at 0.1 per px.
        expect(await count(false)).toBe(0);
        expect(await count(true)).toBe(3);
    });
});

describe("a Ram program's `_MainColor` under a clip", () => {
    it("an anchor program's colour is folded by its own animated alpha, as the resting colour was (avg_v068_rain_01)", () => {
        const origin = { kind: "origin", mainColor: [0, 0, 0, 0], mainColorACtrl: 1 };
        expect(ramMainColor(origin, [0.5, 0.5, 0.5, 0], [0.5, 0.5, 0.5, 1])).toEqual([0.5, 0.5, 0.5, 1]);
        expect(ramMainColor(origin, [0.5, 0.5, 0.5, 0], [0.5, 0.25, 1, 0.5])).toEqual([0.25, 0.125, 0.5, 0.25]);
        const anchor = { kind: "anchor", mainColor: [0.8, 0.8, 0.8, 0.4], mainColorACtrl: 0.5 };
        expect(ramMainColor(anchor, [1, 1, 1, 0.5], [1, 0.5, 0, 0.2])).toEqual([0.6, 0.3, 0, 0.2 * 0.6]);
        expect(ramMainColor({ ...anchor, mainColorACtrl: 0 }, [1, 1, 1, 0.5], [1, 0.5, 0, 0.2])).toEqual([1, 0.5, 0, 0.2]);
    });

    it("any other program keeps the clip's share of its resting colour, or the value where it rests at 0", () => {
        const plain = { kind: "disturb", mainColor: [0.5, 0.5, 0.5, 0.5] };
        expect(ramMainColor(plain, [0.5, 0.5, 0.5, 0.5], [0.25, 0.5, 1, 0])).toEqual([0.25, 0.5, 1, 0]);
        expect(ramMainColor({ kind: "disturb", mainColor: [1, 1, 1, 0] }, [1, 1, 1, 0], [1, 1, 1, 0.7])).toEqual([1, 1, 1, 0.7]);
    });
});
