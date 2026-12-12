import { describe, expect, it } from "vitest";
import ROOT from "#/lib/story/effectRoot.fixture.json";
import WORLD from "#/lib/story/transformLaw.fixture.json";
import {
    type AnimData,
    AnimPlayer,
    animEndSec,
    clipEulerQuat,
    clipNorm,
    clipQuat,
    clipSeconds,
    clipTime,
    cueRoot,
    culledIndices,
    eulerQuat,
    fadeWeights,
    halfAngle,
    holdClipTracks,
    type Mat34,
    mixTracks,
    projectMesh,
    quatEuler,
    restPose,
    roundEven,
    sampleKeys,
    sampleSegs,
    systemTint,
    transitionFires,
    upFloat,
    type Vec3,
    worldMatrices,
} from "./effectAnim";
import BIND from "./effectAnim.bind.fixture.json";
import CLIP from "./effectAnim.clip.fixture.json";
import CLOCK from "./effectAnim.clock.fixture.json";
import MIXER from "./effectAnim.mixer.fixture.json";
import ROT from "./effectAnim.rot.fixture.json";

function signedZeros<T>(v: T): T {
    if (v === "-0") return -0 as T;
    if (Array.isArray(v)) return v.map(signedZeros) as T;
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, signedZeros(x)])) as T;
    return v;
}

function rig(over: Partial<AnimData> = {}): AnimData {
    return {
        textures: [],
        textureWrap: [],
        nodes: [
            { name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true },
            { name: "quad", parent: 0, pos: [10, 0, 0], rot: [0, 0, 0, 1], scale: [100, 50, 1], active: true },
        ],
        meshes: [{ node: 1, name: "quad", sort: 0, queue: null, enabled: true, family: "plain", blend: [5, 10], pos: [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3], mat: { main: 0, mainST: [1, 1, 0, 0], color: [0.5, 0.5, 0.5, 0.5] } }],
        clips: [
            {
                name: "start",
                length: 1,
                loop: false,
                tracks: [
                    {
                        node: 1,
                        prop: "euler",
                        keys: [
                            [[0, 0]],
                            [[0, 0]],
                            [
                                [0, 0],
                                [1, 90],
                            ],
                        ],
                    },
                    {
                        mesh: 0,
                        prop: "mat",
                        key: "color",
                        at: 3,
                        keys: [
                            [
                                [0, 0],
                                [0.5, 1],
                            ],
                        ],
                    },
                    {
                        node: 1,
                        prop: "active",
                        keys: [
                            [
                                [0, 1],
                                [0.75, 0],
                            ],
                        ],
                    },
                ],
            },
            {
                name: "end",
                length: 2,
                loop: false,
                tracks: [
                    {
                        mesh: 0,
                        prop: "mat",
                        key: "color",
                        at: 3,
                        keys: [
                            [
                                [0, 1],
                                [2, 0],
                            ],
                        ],
                    },
                ],
            },
        ],
        animators: [
            {
                node: 0,
                enabled: true,
                default: 0,
                params: [{ name: "End", type: 4, default: false }],
                any: [],
                states: [
                    { name: "start", clip: 0, loop: false, speed: 1, transitions: [{ to: 1, conds: [{ param: "End", mode: 1, threshold: 0 }], hasExit: false, exitTime: 0, duration: 0, fixed: true, offset: 0 }] },
                    { name: "end", clip: 1, loop: false, speed: 1, transitions: [] },
                ],
            },
        ],
        ...over,
    };
}

describe("sampleKeys", () => {
    it("joins keys straight and holds both ends", () => {
        const k: [number, number][] = [
            [0, 0],
            [1, 10],
        ];
        expect(sampleKeys(k, -1)).toBe(0);
        expect(sampleKeys(k, 0.25)).toBeCloseTo(2.5, 9);
        expect(sampleKeys(k, 3)).toBe(10);
    });
});

describe("sampleSegs", () => {
    const f = Math.fround;
    const segs = [
        [0, 1.7, -2.3, 0.9, 0.25],
        [0.4, -0.6, 1.1, 0.3, 0.71],
        [0.9, 0, 0, 0, 2],
    ];
    const cubic = (k: number[], t: number) => {
        const dt = f(f(t) - f(k[0]));
        return f(f(f(f(f(f(f(k[1]) * dt) + f(k[2])) * dt) + f(k[3])) * dt) + f(k[4]));
    };

    it("reads the cubic of the newest key at or before the time, in single precision", () => {
        for (const t of [0.05, 0.2, 0.39]) expect(sampleSegs(segs, t)).toBe(cubic(segs[0], t));
        for (const t of [0.41, 0.6, 0.89]) expect(sampleSegs(segs, t)).toBe(cubic(segs[1], t));
        expect(sampleSegs(segs, 0.95)).toBe(2);
        const exact = (k: number[], t: number) => ((k[1] * (t - k[0]) + k[2]) * (t - k[0]) + k[3]) * (t - k[0]) + k[4];
        expect([0.05, 0.2, 0.39, 0.41, 0.6].some((t) => sampleSegs(segs, t) !== exact(t < 0.4 ? segs[0] : segs[1], t))).toBe(true);
        expect(Math.abs(sampleSegs(segs, 0.2) - exact(segs[0], 0.2))).toBeLessThan(1e-6);
    });

    it("takes the seconds since the key in single precision", () => {
        const late = [
            [0, 0, 0, 0, 0],
            [0.1, 1.7, -2.3, 0.9, 0.25],
        ];
        let told = 0;
        for (let n = 1; n < 400; n++) {
            const t = 0.1 + n / 450;
            const got = sampleSegs(late, t);
            expect(got).toBe(cubic(late[1], t));
            const dt = f(t) - f(0.1);
            if (got !== f(f(f(f(f(f(f(1.7) * dt) + f(-2.3)) * dt) + f(0.9)) * dt) + f(0.25))) told++;
        }
        expect(told).toBeGreaterThan(0);
    });

    it("takes a key from its own time on, and the first key's value before it", () => {
        expect(sampleSegs(segs, 0.4)).toBe(f(0.71));
        expect(sampleSegs(segs, 0.9)).toBe(2);
        expect(sampleSegs(segs, f(0.4))).toBe(f(0.71));
        const before = 0.4 - 1e-4;
        expect(sampleSegs(segs, before)).toBe(cubic(segs[0], before));
        expect(sampleSegs(segs, before)).not.toBe(f(0.71));
        expect(sampleSegs(segs, 0)).toBe(0.25);
        expect(
            sampleSegs(
                [
                    [0.5, 9, 9, 9, 3],
                    [1, 0, 0, 0, 4],
                ],
                0.2,
            ),
        ).toBe(3);
        expect(sampleSegs([[0, 0, 0, 0, 0.75]], 0.3)).toBe(0.75);
    });

    it("differs from the straight line between the points the table was cut at", () => {
        const ease = [
            [0, -2, 3, 0, 0],
            [1, 0, 0, 0, 1],
        ];
        expect(sampleSegs(ease, 1 / 60)).toBeCloseTo(3 / 3600 - 2 / 216000, 9);
        expect(
            sampleKeys(
                [
                    [0, 0],
                    [1 / 30, 3 / 900 - 2 / 27000],
                    [1, 1],
                ] as [number, number][],
                1 / 60,
            ),
        ).toBeGreaterThan(sampleSegs(ease, 1 / 60) * 1.9);
    });
});

describe("the shaders' roundEven", () => {
    it("rounds a tie to the even neighbour, so a dissolve at amount 0 shows the whole mask", () => {
        expect(roundEven(0.5)).toBe(0);
        expect(roundEven(1.5)).toBe(2);
        expect(roundEven(0.51)).toBe(1);
        expect(roundEven(1.2)).toBe(1);
    });
});

describe("AnimPlayer", () => {
    it("plays the default state's clip over the rest pose, holding its last frame", () => {
        const p = new AnimPlayer(rig());
        p.advance(0.25);
        let pose = p.pose();
        expect((pose.meshes[0].mat.color as number[])[3]).toBeCloseTo(0.5, 9);
        expect((pose.meshes[0].mat.color as number[])[0]).toBe(0.5);
        expect(pose.nodes[1].active).toBe(true);
        p.advance(0.75);
        pose = p.pose();
        expect(pose.nodes[1].active).toBe(false);
        expect((pose.meshes[0].mat.color as number[])[3]).toBe(1);
        const q = eulerQuat([0, 0, 90]);
        pose.nodes[1].rot.forEach((v, i) => {
            expect(v).toBeCloseTo(q[i], 6);
        });
    });

    it("a bool parameter takes its transition, and a speed scales the state it lands in", () => {
        const p = new AnimPlayer(rig());
        p.advance(0.5);
        p.setBool("End", true, 4);
        p.advance(0.25);
        expect((p.pose().meshes[0].mat.color as number[])[3]).toBe(1);
        expect(p.stateName()).toBe("end");
        p.advance(0.25);
        expect((p.pose().meshes[0].mat.color as number[])[3]).toBe(0.5);
        expect(p.settled()).toBe(false);
        p.advance(0.25);
        expect(p.settled()).toBe(true);
    });

    it("the GameObject's active curve hides the mesh below it", () => {
        const p = new AnimPlayer(rig());
        p.advance(0.8);
        expect(p.visible(p.pose(), 0)).toBe(false);
    });

    it("an active key on the clip's last frame, written past its unrounded length, holds once the clip has played (guiji_01's fixed)", () => {
        const data = rig();
        data.clips[0].length = 0.5666666626930237;
        data.clips[0].tracks[2].keys = [
            [
                [0, 1],
                [0.566667, 0],
            ],
        ];
        const p = new AnimPlayer(data);
        p.advance(0.7);
        expect(p.pose().nodes[1].active).toBe(false);
    });

    it("a particle material track poses its systems' colour over the material's own, only while its clip plays", () => {
        const data = rig();
        data.clips[0].tracks.push({
            sys: [1, 2],
            prop: "mat",
            key: "_TintColor",
            at: 3,
            rest: [1, 0.5, 0.25, 0.6],
            keys: [
                [
                    [0, 0.6],
                    [1, 0],
                ],
            ],
        });
        const p = new AnimPlayer(data);
        p.advance(0.5);
        const s = p.pose().systems;
        expect(s).toHaveLength(1);
        expect(s[0].sys).toEqual([1, 2]);
        expect(s[0].rest).toEqual([1, 0.5, 0.25, 0.6]);
        expect(s[0].value[0]).toBe(1);
        expect(s[0].value[3]).toBeCloseTo(0.3, 9);
        p.setBool("End", true);
        p.advance(0.01);
        expect(p.pose().systems).toEqual([]);
    });

    it("a particle property track poses its value with the fields it writes, and its serialized value once the clip is left", () => {
        const data = rig();
        const to = [{ sys: 1, path: "/startSize/max", by: 0.7 }];
        data.clips[0].tracks.push({
            sys: [1],
            prop: "ps",
            key: "InitialModule.startSize.scalar",
            at: 0,
            rest: [0.7],
            to,
            keys: [
                [
                    [0, 0.2],
                    [1, 12],
                ],
            ],
        });
        const p = new AnimPlayer(data);
        p.advance(0.5);
        const s = p.pose().systems;
        expect(s).toHaveLength(1);
        expect(s[0].to).toEqual(to);
        expect(s[0].rest).toEqual([0.7]);
        expect(s[0].value[0]).toBeCloseTo(6.1, 9);
    });

    it("a cross-fade against a state with no clip holds an euler track at the node's own turn", () => {
        const data = rig({
            nodes: [{ name: "n", parent: null, pos: [0, 0, 0], rot: eulerQuat([0, 0, 90]), scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [
                {
                    name: "end",
                    length: 2,
                    loop: false,
                    tracks: [
                        {
                            node: 0,
                            prop: "euler",
                            keys: [
                                null,
                                null,
                                [
                                    [0, 90],
                                    [2, 90],
                                ],
                            ],
                        },
                    ],
                },
            ],
        });
        data.animators[0].states = [
            { name: "idle", clip: null, loop: false, speed: 1, transitions: [{ to: 1, conds: [{ param: "End", mode: 1, threshold: 0 }], hasExit: false, exitTime: 0, duration: 1, fixed: true, offset: 0 }] },
            { name: "end", clip: 0, loop: false, speed: 1, transitions: [] },
        ];
        const player = new AnimPlayer(data);
        player.setBool("End", true);
        for (const dt of [0.01, 0.25, 0.25, 0.5]) {
            player.advance(dt);
            expect(player.pose().nodes[0].rot[2]).toBeCloseTo(Math.SQRT1_2, 5);
        }
    });

    it("quatEuler undoes eulerQuat", () => {
        for (const e of [
            [20, -50, 300 - 360],
            [0, 0, 90],
            [-35, 120, 10],
        ] as [number, number, number][])
            quatEuler(eulerQuat(e)).forEach((v, i) => {
                expect(v).toBeCloseTo(e[i], 6);
            });
    });

    it("a rot track keyed at the far sign of the rest quaternion blends without passing through zero", () => {
        const data = rig({
            nodes: [{ name: "n", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [
                {
                    name: "end",
                    length: 2,
                    loop: false,
                    tracks: [
                        {
                            node: 0,
                            prop: "rot",
                            keys: [
                                null,
                                null,
                                null,
                                [
                                    [0, -1],
                                    [2, -1],
                                ],
                            ],
                        },
                    ],
                },
            ],
        });
        data.animators[0].states = [
            { name: "idle", clip: null, loop: false, speed: 1, transitions: [{ to: 1, conds: [{ param: "End", mode: 1, threshold: 0 }], hasExit: false, exitTime: 0, duration: 1, fixed: true, offset: 0 }] },
            { name: "end", clip: 0, loop: false, speed: 1, transitions: [] },
        ];
        const player = new AnimPlayer(data);
        player.setBool("End", true);
        player.advance(0.5);
        expect(Math.abs(player.pose().nodes[0].rot[3])).toBeCloseTo(1, 6);
    });

    it("a cross-fade out of a state with no clip blends the clip against the rest pose, never toward zero", () => {
        const data = rig({
            nodes: [{ name: "n", parent: null, pos: [100, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true }],
            meshes: [],
            clips: [
                {
                    name: "end",
                    length: 2,
                    loop: false,
                    tracks: [
                        {
                            node: 0,
                            prop: "pos",
                            keys: [
                                [
                                    [0, 100],
                                    [2, 100],
                                ],
                                null,
                                null,
                            ],
                        },
                    ],
                },
            ],
        });
        data.animators[0].states = [
            { name: "idle", clip: null, loop: false, speed: 1, transitions: [{ to: 1, conds: [{ param: "End", mode: 1, threshold: 0 }], hasExit: false, exitTime: 0, duration: 1, fixed: true, offset: 0 }] },
            { name: "end", clip: 0, loop: false, speed: 1, transitions: [] },
        ];
        const p = new AnimPlayer(data);
        p.advance(0.1);
        expect(p.pose().nodes[0].pos[0]).toBe(100);
        p.setBool("End", true);
        for (const dt of [0.01, 0.25, 0.25, 0.6]) {
            p.advance(dt);
            const n = p.pose().nodes[0];
            expect(n.pos[0]).toBeCloseTo(100, 9);
            expect(n.scale).toEqual([1, 1, 1]);
        }
    });
});

describe("clip curves as the clip stores them", () => {
    const track = (segs: (number[][] | null)[] | undefined, prop: "pos" | "active" = "pos") => ({
        node: 1,
        prop,
        keys:
            prop === "active"
                ? [
                      [
                          [0, 1],
                          [0.5, 0],
                      ] as [number, number][],
                  ]
                : [
                      [
                          [0, 10],
                          [1, 20],
                      ] as [number, number][],
                      null,
                      [[0, 0]] as [number, number][],
                  ],
        ...(segs ? { segs } : {}),
    });
    const play = (t: ReturnType<typeof track>, at: number) => {
        const data = rig({ clips: [{ name: "start", length: 1, loop: false, tracks: [t] }] });
        const p = new AnimPlayer(data);
        p.advance(at);
        return p.pose().nodes[1];
    };

    it("poses a track from its stored cubic where the export carries it, channel by channel", () => {
        const segs = [
            [
                [0, 40, -60, 30, 10],
                [1, 0, 0, 0, 20],
            ],
            null,
            null,
        ];
        expect(play(track(undefined), 0.5).pos[0]).toBe(15);
        expect(play(track(segs), 0.5).pos[0]).toBe(sampleSegs(segs[0] as number[][], 0.5));
        expect(play(track(segs), 0.5).pos[0]).toBe(15);
        expect(play(track(segs), 0.25).pos[0]).toBe(sampleSegs(segs[0] as number[][], 0.25));
        expect(play(track(segs), 0.25).pos[0]).not.toBe(12.5);
        expect(play(track(segs), 0.25).pos[2]).toBe(0);
        expect(play(track([[], null, null]), 0.25).pos[0]).toBe(12.5);
    });

    it("reads a switch off the clip's own curve as a float, on outside +-0.001", () => {
        const on = [
            [
                [0, 0, 0, 0, 0],
                [0.5, 0, 0, 0, 1],
            ],
        ];
        expect(play(track(on, "active"), 0.25).active).toBe(false);
        expect(play(track(on, "active"), 0.75).active).toBe(true);
        const ramp = [
            [
                [0, 0, 0, 1.5, 0],
                [1, 0, 0, 0, 1],
            ],
        ];
        expect(play(track(ramp, "active"), 0.5).active).toBe(true);
        expect(play(track(ramp, "active"), 0.0006).active).toBe(false);
        expect(play(track(ramp, "active"), 0.001).active).toBe(true);
        expect(play(track(undefined, "active"), 0.25).active).toBe(true);
    });

    it("writes a renderer's enabled curve by the same edge", () => {
        const enabled = (v: number) => {
            const p = new AnimPlayer(rig({ clips: [{ name: "start", length: 1, loop: false, tracks: [{ mesh: 0, prop: "enabled", keys: [[[0, v]]], segs: [[[0, 0, 0, 0, v]]] }] }] }));
            p.advance(0.25);
            return p.pose().meshes[0].enabled;
        };
        expect(enabled(0.5)).toBe(true);
        expect(enabled(-0.5)).toBe(true);
        expect(enabled(0.0005)).toBe(false);
        expect(enabled(0)).toBe(false);
    });

    it("a held track holds every mesh and system of its effect under its name", () => {
        const data = rig({ clips: [{ name: "start", length: 1, loop: false, tracks: [track(undefined), { ...track(undefined), held: "clipDense" }, { ...track(undefined), held: "clipStart" }] }] });
        const systems: { storyNeeds?: string[] }[] = [{}, { storyNeeds: ["depth"] }, { storyNeeds: ["clipDense"] }];
        expect(holdClipTracks(data, systems)).toBe("clipDense");
        expect(data.meshes.map((m) => m.held)).toEqual(["clipDense"]);
        expect(systems.map((s) => s.storyNeeds)).toEqual([["clipDense"], ["depth", "clipDense"], ["clipDense"]]);
        const kept = rig();
        kept.meshes[0].held = "meshShader";
        kept.clips[0].tracks[0].held = "clipKeyOrder";
        expect(holdClipTracks(kept)).toBe("clipKeyOrder");
        expect(kept.meshes[0].held).toBe("meshShader");
        const free = rig();
        const loose: { storyNeeds?: string[] }[] = [{}];
        expect(holdClipTracks(free, loose)).toBeNull();
        expect(free.meshes[0].held).toBeUndefined();
        expect(loose[0].storyNeeds).toBeUndefined();
    });
});

describe("systemTint", () => {
    it("scales what the runtime draws at rest by the clip's share of the material's value, the shader's x2 where the material is 0", () => {
        expect(systemTint([1, 0.5, 0.25, 0.6], [1, 0.5, 0.25, 0.3], null)).toEqual([1, 1, 1, 0.5]);
        expect(systemTint([1, 0.5, 0.25, 0.6], [1, 0.5, 0.25, 0.3], [2, 1, 0.5, 1])).toEqual([2, 1, 0.5, 0.5]);
        expect(systemTint([0.5, 0.5, 0.5, 0], [0.5, 0.5, 0.5, 0.4], null)).toEqual([1, 1, 1, 0.8]);
    });
});

describe("projectMesh", () => {
    it("transforms mesh vertices through the node chain to px, y down", () => {
        const p = new AnimPlayer(rig({ clips: [], animators: [] }));
        const xy = projectMesh(rig(), p.pose(), 0, null);
        expect(Array.from(xy.slice(0, 2))).toEqual([-40, 25]);
        expect(Array.from(xy.slice(4, 6))).toEqual([60, -25]);
    });

    it("applies the cue's turn about the root before anything else", () => {
        const p = new AnimPlayer(rig({ clips: [], animators: [] }));
        const xy = projectMesh(rig(), p.pose(), 0, [0, 0, 90]);
        expect(xy[0]).toBeCloseTo(25, 4);
        expect(xy[1]).toBeCloseTo(40, 4);
    });
});

describe("worldMatrices", () => {
    const FX = signedZeros(WORLD) as unknown as { worlds: { name: string; nodes: number[][]; turn: number[] | null; mats: number[][] }[] };
    const dataOf = (nodes: number[][]): AnimData => ({
        textures: [],
        textureWrap: [],
        meshes: [],
        clips: [],
        animators: [],
        nodes: nodes.map((n, i) => ({ name: `n${i}`, parent: n[10] < 0 ? null : n[10], pos: n.slice(0, 3) as Vec3, rot: n.slice(3, 7) as [number, number, number, number], scale: n.slice(7, 10) as Vec3, active: true })),
    });

    it("gives the engine's localToWorldMatrix of every node, at rest, mid-clip and under a script's turn, word for word", () => {
        let words = 0;
        let turned = 0;
        for (const w of FX.worlds) {
            const data = dataOf(w.nodes);
            const got = worldMatrices(data, restPose(data), w.turn as Vec3 | null);
            if (w.turn) turned += 1;
            got.forEach((m, i) => {
                m.forEach((v, k) => {
                    if (!Object.is(v, w.mats[i][k])) throw new Error(`${w.name} node ${i} entry ${k}: ${v} against ${w.mats[i][k]}`);
                    words += 1;
                });
            });
        }
        expect(words).toBe(5412);
        expect(turned).toBe(12);
    });

    it("puts a script's turn in place of the root's own rotation, as the client's store does", () => {
        const data = dataOf([
            [0, 0, 0, 0, 0, 0.3826834323650898, 0.9238795325112867, 1, 1, 1, -1],
            [10, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0],
        ]);
        const plain = dataOf([
            [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, -1],
            [10, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0],
        ]);
        expect(worldMatrices(data, restPose(data), [0, 180, 0])).toEqual(worldMatrices(plain, restPose(plain), [0, 180, 0]));
        expect(worldMatrices(data, restPose(data), null)[1][3]).toBeCloseTo(10 * Math.SQRT1_2, 5);
        expect(worldMatrices(data, restPose(data), [0, 0, 0])).toEqual(worldMatrices(plain, restPose(plain), null));
        expect(worldMatrices(data, restPose(data), [0, 0, 0])[1][3]).toBe(10);
    });
});

describe("culledIndices", () => {
    const quad = { idx: [0, 1, 2, 0, 2, 3] };
    const flat: Mat34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
    /** A quad in the order Unity's billboard builder writes it: top left, top right, bottom right, bottom left; px, y down. */
    const front = [-1, -1, 1, -1, 1, 1, -1, 1];
    const back = [1, -1, -1, -1, -1, 1, 1, 1];

    it("leaves a mesh without a cull as it is, whichever face it shows", () => {
        expect(culledIndices(quad, front, flat)).toBe(quad.idx);
        expect(culledIndices({ ...quad, cull: 0 }, back, flat)).toBe(quad.idx);
    });

    it("Cull Back keeps the triangles that run clockwise on screen and drops the others; Cull Front the reverse", () => {
        expect(culledIndices({ ...quad, cull: 2 }, front, flat)).toEqual(quad.idx);
        expect(culledIndices({ ...quad, cull: 2 }, back, flat)).toEqual([]);
        expect(culledIndices({ ...quad, cull: 1 }, front, flat)).toEqual([]);
        expect(culledIndices({ ...quad, cull: 1 }, back, flat)).toEqual(quad.idx);
    });

    it("takes each triangle by its own face, and none that stands edge on", () => {
        const bent = [-1, -1, 1, -1, 1, 1, 3, 1];
        expect(culledIndices({ ...quad, cull: 2 }, bent, flat)).toEqual([0, 1, 2]);
        expect(culledIndices({ ...quad, cull: 1 }, bent, flat)).toEqual([0, 2, 3]);
        const edge = [-1, 0, 1, 0, 2, 0, 3, 0];
        expect(culledIndices({ ...quad, cull: 2 }, edge, flat)).toEqual([]);
        expect(culledIndices({ ...quad, cull: 1 }, edge, flat)).toEqual([]);
    });

    it("draws nothing of a culling mesh under a mirroring world matrix, and all of one that culls nothing", () => {
        const mirror: Mat34 = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
        const twice: Mat34 = [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0];
        for (const cull of [1, 2]) for (const xy of [front, back]) expect(culledIndices({ ...quad, cull }, xy, mirror)).toEqual([]);
        expect(culledIndices(quad, back, mirror)).toBe(quad.idx);
        expect(culledIndices({ ...quad, cull: 2 }, front, twice)).toEqual(quad.idx);
        expect(culledIndices({ ...quad, cull: 1 }, back, twice)).toEqual(quad.idx);
        const pressed: Mat34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0];
        expect(culledIndices({ ...quad, cull: 2 }, front, pressed)).toEqual(quad.idx);
        expect(culledIndices({ ...quad, cull: 2 }, back, pressed)).toEqual([]);
    });

    it("drops a Cull Back quad a script's flip turns to its back, through the same matrices the mesh is drawn with", () => {
        const data = rig({ clips: [], animators: [] });
        const mesh = { ...data.meshes[0], idx: [0, 2, 1, 0, 3, 2], cull: 2 };
        const one = { ...data, meshes: [mesh] };
        const pose = restPose(one);
        const shown = (turn: Vec3 | null) => culledIndices(mesh, projectMesh(one, pose, 0, turn), worldMatrices(one, pose, turn)[1]).length;
        expect(shown(null)).toBe(6);
        expect(shown([0, 180, 0])).toBe(0);
        expect(shown([180, 0, 0])).toBe(0);
        expect(shown([0, 0, 180])).toBe(6);
    });
});

describe("animEndSec", () => {
    it("a clip that leaves its mesh drawn never ends; one that hides or clears it ends at its length", () => {
        expect(animEndSec(rig())).toBe(1);
        const shown = rig();
        shown.clips[0].tracks = shown.clips[0].tracks.filter((t) => t.prop !== "active");
        expect(animEndSec(shown)).toBe(Number.POSITIVE_INFINITY);
        const looping = rig();
        looping.animators[0].states[0].loop = true;
        expect(animEndSec(looping)).toBe(Number.POSITIVE_INFINITY);
    });

    it("follows an exit-time chain through every state, not just the first transition", () => {
        const data = rig();
        const hide = { node: 1, prop: "active" as const, keys: [[[0, 0]] as [number, number][]] };
        data.clips = [
            { name: "a", length: 1, loop: false, tracks: [] },
            { name: "b", length: 1, loop: false, tracks: [] },
            { name: "c", length: 0.5, loop: false, tracks: [hide] },
        ];
        const exit = (to: number) => ({ to, conds: [], hasExit: true, exitTime: 1, duration: 0, fixed: true, offset: 0 });
        data.animators[0].states = [
            { name: "a", clip: 0, loop: false, speed: 1, transitions: [exit(1)] },
            { name: "b", clip: 1, loop: false, speed: 1, transitions: [exit(2)] },
            { name: "c", clip: 2, loop: false, speed: 1, transitions: [] },
        ];
        const end = animEndSec(data);
        expect(end).toBeGreaterThanOrEqual(2.5);
        expect(end).toBeLessThan(2.6);
        data.clips[2].tracks = [];
        data.clips[1].tracks = [hide];
        expect(animEndSec(data)).toBe(Number.POSITIVE_INFINITY);
    });
});

describe("a delay activator's object", () => {
    it("stays off until its delay has passed: the controller on it takes the whole frame that woke it and its meshes draw then", () => {
        const data = rig();
        data.nodes[0] = { ...data.nodes[0], wake: 0.5 };
        const p = new AnimPlayer(data);
        expect(p.visible(p.pose(), 0)).toBe(false);
        expect(p.pose().nodes[0].active).toBe(false);
        p.advance(0.4);
        expect(p.visible(p.pose(), 0)).toBe(false);
        expect(quatEuler(p.pose().nodes[1].rot)[2]).toBeCloseTo(0, 9);
        expect(p.settled()).toBe(false);
        p.advance(0.35);
        expect(p.visible(p.pose(), 0)).toBe(true);
        expect(quatEuler(p.pose().nodes[1].rot)[2]).toBeCloseTo(90 * 0.35, 4);
        expect(animEndSec({ ...data, meshes: [] })).toBeCloseTo(1.5, 1);
    });

    it("sleeps through the step that lands on its delay and takes the whole of the next", () => {
        for (const frames of [479, 77, 119, 11, 59, 20]) {
            const data = rig();
            data.nodes[0] = { ...data.nodes[0], wake: frames / 60 };
            const p = new AnimPlayer(data);
            for (let i = 0; i < frames; i++) p.advance(1 / 60);
            expect(p.visible(p.pose(), 0)).toBe(false);
            p.advance(1 / 60);
            expect(p.visible(p.pose(), 0)).toBe(true);
            expect(quatEuler(p.pose().nodes[1].rot)[2]).toBeCloseTo(90 / 60, 4);
        }
        const data = rig();
        data.nodes[1] = { ...data.nodes[1], rot: [0, 0, Math.sin(Math.PI / 8), Math.cos(Math.PI / 8)] };
        const p = new AnimPlayer(data);
        expect(p.visible(p.pose(), 0)).toBe(false);
        expect(quatEuler(p.pose().nodes[1].rot)[2]).toBeCloseTo(45, 4);
        p.advance(1 / 60);
        expect(p.visible(p.pose(), 0)).toBe(true);
        expect(quatEuler(p.pose().nodes[1].rot)[2]).toBeCloseTo(90 / 60, 4);
    });

    it("adds to the delays above it, and leaves a controller above it running", () => {
        const data = rig();
        data.nodes[1] = { ...data.nodes[1], wake: 0.25 };
        const p = new AnimPlayer(data);
        p.advance(0.2);
        expect(p.visible(p.pose(), 0)).toBe(false);
        expect(quatEuler(p.pose().nodes[1].rot)[2]).toBeCloseTo(90 * 0.2, 4);
        p.advance(0.1);
        expect(p.visible(p.pose(), 0)).toBe(true);
        const nested = rig();
        nested.nodes[0] = { ...nested.nodes[0], wake: 0.2 };
        nested.nodes[1] = { ...nested.nodes[1], wake: 0.25 };
        const q = new AnimPlayer(nested);
        q.advance(0.3);
        expect(q.pose().nodes[1].active).toBe(false);
        q.advance(0.2);
        expect(q.pose().nodes[1].active).toBe(true);
    });
});

describe("sampleSegs against Unity's streamed sampler", () => {
    const segs = (curve: number) => (CLIP.blocks as [number, number[][]][]).flatMap(([time, keys]) => keys.filter((k) => k[0] === curve).map((k) => [time, k[1], k[2], k[3], k[4]]));

    it("reads every curve that starts with the clip as the sampler does, at a key's own time and between keys", () => {
        expect(CLIP.rows.length).toBe(16);
        let reads = 0;
        for (let c = 0; c < CLIP.curves - 1; c++) {
            expect(segs(c)[0][0]).toBe(0);
            for (const row of CLIP.rows) {
                expect(Math.fround(sampleSegs(segs(c), row.t))).toBe(row.out[c]);
                reads++;
            }
        }
        expect(reads).toBe(80);
        const times = new Set(CLIP.blocks.map((b) => b[0]));
        expect(CLIP.rows.filter((r) => times.has(r.t)).length).toBeGreaterThan(5);
    });

    it("rounds a time and the keys' numbers to single precision before it reads", () => {
        const nine = (c: number) => segs(c).map((row) => row.map((x) => Number(x.toPrecision(9))));
        let [reads, written] = [0, 0];
        for (let c = 0; c < CLIP.curves - 1; c++) {
            written += nine(c)
                .flat()
                .filter((x, i) => x !== segs(c).flat()[i]).length;
            for (const row of CLIP.rows) {
                expect(Math.fround(sampleSegs(nine(c), row.t))).toBe(row.out[c]);
                reads++;
            }
        }
        expect(reads).toBe(80);
        expect(written).toBeGreaterThan(40);
        const key = CLIP.blocks[1][0] as number;
        const at = CLIP.rows.find((r) => r.t === key);
        expect(key - 1e-12).toBeLessThan(key);
        for (let c = 0; c < CLIP.curves - 1; c++) expect(Math.fround(sampleSegs(segs(c), key - 1e-12))).toBe(at?.out[c]);
        expect(segs(0).some((row) => row[0] === key)).toBe(true);
    });

    it("reads a curve whose first key comes later as the sampler does from that key on", () => {
        const late = segs(CLIP.curves - 1);
        expect(late[0][0]).toBeGreaterThan(0);
        const from = CLIP.rows.filter((r) => r.t >= late[0][0]);
        expect(from.length).toBeGreaterThan(8);
        for (const row of from) expect(Math.fround(sampleSegs(late, row.t))).toBe(row.out[CLIP.curves - 1]);
    });
});

describe("the controller's clock on the client's numbers", () => {
    const f = Math.fround;
    const node = { name: "n", parent: null, pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number], active: true };
    type Step = { to: number; hasExit: boolean; exitTime: number; duration: number; offset: number; fixed: boolean; conds: { param: string; mode: number; threshold: number }[] };
    const machine = (states: { speed: number; length: number | null; transitions: Step[] }[], params: string[] = []): AnimData => {
        const clips = states.filter((s) => s.length !== null).map((s, i) => ({ name: `c${i}`, length: s.length as number, loop: false, tracks: [] }));
        let at = 0;
        return {
            textures: [],
            textureWrap: [],
            nodes: [node],
            meshes: [],
            clips,
            animators: [
                {
                    node: 0,
                    enabled: true,
                    default: 0,
                    params: params.map((name) => ({ name, type: 4, default: false })),
                    any: [],
                    states: states.map((s, i) => ({ name: `s${i}`, clip: s.length === null ? null : at++, loop: false, speed: s.speed, transitions: s.transitions })),
                },
            ],
        };
    };

    it("stores a double as the single at or above it", () => {
        expect(upFloat(0.7)).toBe(0.699999988079071 + 2 ** -24);
        expect(upFloat(0.7)).toBeGreaterThan(0.7);
        expect(upFloat(-0.7)).toBe(f(-0.7));
        expect(upFloat(0.1)).toBe(f(0.1));
        expect(upFloat(0.5)).toBe(0.5);
        expect(upFloat(1e-50)).toBe(2 ** -149);
        expect(upFloat(0)).toBe(0);
        expect(upFloat(3.4028235e38)).toBe(f(3.4028235e38));
        expect(upFloat(-1e-50)).toBe(-0);
        expect(upFloat(-1.0000001)).toBe(-1);
        expect(upFloat(Number.NaN)).toBeNaN();
    });

    it("hands a clip its seconds, reads its time back from them, and samples where the client does", () => {
        expect(CLOCK.handover.length).toBeGreaterThan(20);
        for (const [length, time, seconds] of CLOCK.handover) expect(clipSeconds(length, time)).toBe(seconds);
        expect(CLOCK.clip).toHaveLength(60);
        let moved = 0;
        for (const [start, stop, loop, cycle, rate, time, seconds, norm, at, backwards] of CLOCK.clip) {
            const speed = backwards === 1 && rate === 0 ? -0 : rate;
            expect(speed < 0 || Object.is(speed, -0)).toBe(backwards === 1);
            const length = f(f(stop) - f(start));
            expect(clipSeconds(length, time)).toBe(seconds);
            expect(clipNorm(seconds, length)).toBe(norm);
            expect(clipTime(norm, start, stop, cycle, loop === 1, speed)).toBe(at);
            if (norm !== time) moved += 1;
        }
        expect(moved).toBeGreaterThan(5);
        expect(clipNorm(1, 0)).toBe(0);
        expect(clipNorm(0.35, 0.7)).toBe(0.5 + 2 ** -24);
        expect(clipTime(1.25, 0, 2, 0, true, 1)).toBe(0.5);
        expect(clipTime(1.25, 0, 2, 0, false, 1)).toBe(2);
        expect(clipTime(1.25, 0, 2, 0.5, true, 1)).toBe(1.5);
        expect(clipTime(0.25, 0, 2, 0, true, -1)).toBe(1.5);
        expect(clipTime(0.25, 0, 2, 0, true, -0)).toBe(1.5);
        expect(clipTime(0.25, 1, 3, 0, false, 1)).toBe(1.5);
        expect(clipTime(-0.25, 0, 2, 0, true, 1)).toBe(1.5);
        expect(clipTime(-0.25, 0, 2, 0, false, 1)).toBe(0);
    });

    it("runs the state machine frame for frame as the client does", () => {
        const runs = Object.entries(CLOCK.machine);
        expect(runs.map(([name]) => name)).toEqual(["exitFade", "cuts", "offset", "notFixed", "awkward", "empty"]);
        for (const [name, run] of runs) {
            const p = new AnimPlayer(machine(run.states, run.params));
            let fades = 0;
            run.rows.forEach(([dt, state, active, time, nextTime, progress, w0, w1], i) => {
                for (const e of run.events) if (e.frame === i) for (const one of e.set) p.setBool(one.param, one.value);
                p.advance(dt);
                const got = p.stateTime();
                const where = `${name} frame ${i}`;
                expect(got.state, where).toBe(state);
                expect(got.next !== null, where).toBe(active === 1);
                expect(got.time, where).toBe(time);
                if (active === 1) expect(got.nextTime, where).toBe(nextTime);
                expect(got.progress, where).toBe(progress);
                expect([got.weights[0], got.weights[1] ?? 0], where).toEqual([w0, w1]);
                if (w0 > 0 && w1 > 0) fades += 1;
            });
            if (name !== "cuts" && name !== "empty") expect(fades, name).toBeGreaterThan(5);
            if (name === "cuts") expect(fades).toBe(0);
            if (name === "awkward") expect(run.rows.filter((r, i) => i > 0 && r[1] !== run.rows[i - 1][1]).length).toBeGreaterThan(1);
            else expect(p.stateTime().state, name).toBeGreaterThan(0);
        }
    });

    it("rounds the step, the speeds and the fade to single precision before it uses them", () => {
        const states = [
            { speed: 0.3, length: 0.7, transitions: [{ to: 1, hasExit: true, exitTime: 0.6, duration: 0.3, offset: 0.1, fixed: true, conds: [] }] },
            { speed: 1, length: 1.3, transitions: [] },
        ];
        const p = new AnimPlayer(machine(states));
        p.setSpeed(1.1);
        const speed = f(1.1);
        const rate = f(speed * f(0.3));
        const span = f(f(0.7) / rate);
        let [time, next, progress] = [0, 0, 0];
        let fired = -1;
        for (let i = 0; i < 200 && (fired < 0 || progress < 1); i++) {
            p.advance(1 / 60 + i * 1e-5);
            const dt = f(1 / 60 + i * 1e-5);
            const prev = time;
            time = f(f(f(rate * dt) / f(0.7)) + time);
            if (fired < 0 && prev < f(0.6) && time >= f(0.6)) {
                fired = i;
                const over = f(time - f(0.6));
                progress = f(f(f(0 + f(over * span)) / f(0.3)) + 0);
                next = f(f(0.1) + f(f(over * span) / f(f(1.3) / speed)));
            } else if (fired >= 0) {
                progress = f(f(f(f(dt * speed) / 1) / f(0.3)) + progress);
                next = f(f(f(speed * dt) / f(1.3)) + next);
            }
            const got = p.stateTime();
            if (fired >= 0 && progress < 1) expect([got.time, got.nextTime, got.progress], `frame ${i}`).toEqual([time, next, progress]);
            else if (fired < 0) expect(got.time, `frame ${i}`).toBe(time);
        }
        expect(fired).toBeGreaterThan(40);
        expect(p.stateTime().state).toBe(1);
    });

    it("takes a first step that is the rounded rate times the rounded step over the rounded length", () => {
        for (let i = 0; i < 200; i++) {
            const p = new AnimPlayer(machine([{ speed: 0.3, length: 0.7, transitions: [] }]));
            p.setSpeed(1.1 + i * 1e-3);
            p.advance(1 / 60 + i * 1e-5);
            expect(p.stateTime().time, `step ${i}`).toBe(f(f(f(f(1.1 + i * 1e-3) * f(0.3)) * f(1 / 60 + i * 1e-5)) / f(0.7)));
        }
    });

    it("multiplies the rate by the Animator's speed in single precision, and takes a state's speed without its sign", () => {
        const one = [{ speed: -1, length: 0.7, transitions: [] }];
        const p = new AnimPlayer(machine(one));
        p.setSpeed(1.5);
        p.advance(0.1);
        expect(p.stateTime().time).toBe(f(f(f(1.5) * f(0.1)) / f(0.7)));
        const still = new AnimPlayer(machine([{ speed: 0, length: 1, transitions: [] }]));
        still.advance(0.5);
        expect(still.stateTime().time).toBe(0);
        const empty = new AnimPlayer(machine([{ speed: 1, length: null, transitions: [] }]));
        empty.advance(0.25);
        expect(empty.stateTime().time).toBe(0.25);
    });

    it("tests an exit time on the whole cycles the step crosses, and a condition alone fires at once", () => {
        const exit = (exitTime: number, conds: Step["conds"] = []): Step => ({ to: 1, hasExit: true, exitTime, duration: 0, offset: 0, fixed: true, conds });
        const no = () => false;
        expect(transitionFires(exit(0.75), 0.5, 0.75, no)).toEqual([true, 0]);
        expect(transitionFires(exit(0.75), 0.75, 0.875, no)[0]).toBe(false);
        expect(transitionFires(exit(0.75), 0.5, 0.875, no)).toEqual([true, 0.125]);
        expect(transitionFires(exit(0.75), 1.5, 1.875, no)).toEqual([true, 0.125]);
        expect(transitionFires(exit(0.25), 0.875, 1.5, no)).toEqual([true, 0.25]);
        expect(transitionFires(exit(1), 0.875, 1.125, no)).toEqual([true, 0.125]);
        expect(transitionFires(exit(1), 1.875, 2.125, no)).toEqual([true, 0.125]);
        expect(transitionFires(exit(1.0000001), 1.875, 2.125, no)[0]).toBe(false);
        expect(transitionFires(exit(1.5), 1.25, 1.75, no)).toEqual([true, 0.25]);
        expect(transitionFires(exit(1.5), 2.25, 2.75, no)[0]).toBe(false);
        expect(transitionFires(exit(1.5), 1.25, 1.5, no)).toEqual([true, 0]);
        expect(transitionFires(exit(1.5), 1.5, 1.75, no)[0]).toBe(false);
        expect(transitionFires(exit(0.25), 0.125, 1.375, no)).toEqual([true, 1.125]);
        expect(transitionFires(exit(0), 0, 0.5, no)[0]).toBe(false);
        expect(transitionFires(exit(0), 0.5, 1.25, no)).toEqual([true, 0.25]);
        const cond = [{ param: "End", mode: 1, threshold: 0 }];
        expect(transitionFires(exit(0.75, cond), 0.5, 0.875, no)).toEqual([false, 0.125]);
        expect(transitionFires(exit(0.75, cond), 0.5, 0.875, () => true)).toEqual([true, 0.125]);
        expect(transitionFires({ ...exit(0, cond), hasExit: false }, 0.1, 0.1, () => true)).toEqual([true, 0]);
        expect(transitionFires({ ...exit(0, [{ param: "End", mode: 2, threshold: 0 }]), hasExit: false }, 0.1, 0.2, () => true)[0]).toBe(false);
        expect(transitionFires({ ...exit(0), hasExit: false }, 0.1, 0.2, () => true)[0]).toBe(false);
    });

    it("gives a fade's two sides the weights the client's mixer is set to", () => {
        expect(fadeWeights(0.25, true, true)).toEqual([0.75, 0.25]);
        expect(fadeWeights(f(0.1), true, true)).toEqual([f(1 - f(0.1)), f(0.1)]);
        expect(fadeWeights(1.5, true, true)).toEqual([0, 1]);
        expect(fadeWeights(-1, true, true)).toEqual([1, 0]);
        expect(fadeWeights(0.25, true, false)).toEqual([1, 0]);
        expect(fadeWeights(0.25, false, true)).toEqual([0, 1]);
        expect(fadeWeights(0.25, false, false)).toEqual([0.75, 0.25]);
    });

    it("refuses a transition back into the state it leaves unless the transition allows it", () => {
        const loop = (toSelf: boolean) => {
            const data = machine([{ speed: 1, length: 1, transitions: [{ to: 0, hasExit: true, exitTime: 0.5, duration: 0, offset: 0, fixed: true, conds: [] }] }]);
            if (toSelf) data.animators[0].states[0].transitions[0].toSelf = true;
            const p = new AnimPlayer(data);
            p.advance(0.75);
            return p.stateTime().time;
        };
        expect(loop(false)).toBe(0.75);
        expect(loop(true)).toBe(0.25);
    });

    it("holds a prefab whose controller the export names", () => {
        const data = machine([{ speed: 1, length: 1, transitions: [] }]);
        expect(holdClipTracks(data)).toBeNull();
        data.animators[0].held = "ctrlTrigger";
        const systems: { storyNeeds?: string[] }[] = [{}];
        data.meshes = [{ ...rig().meshes[0] }];
        expect(holdClipTracks(data, systems)).toBe("ctrlTrigger");
        expect(data.meshes[0].held).toBe("ctrlTrigger");
        expect(systems[0].storyNeeds).toEqual(["ctrlTrigger"]);
    });

    it("counts a clip as played out within its last rounding steps, and not while an exit still waits", () => {
        const p = new AnimPlayer(machine([{ speed: 1, length: 1, transitions: [] }]));
        for (let i = 0; i < 59; i++) p.advance(1 / 60);
        expect(p.settled()).toBe(false);
        p.advance(1 / 60);
        expect(p.stateTime().time).toBeLessThan(1);
        expect(p.settled()).toBe(true);
        const waits = new AnimPlayer(
            machine([
                { speed: 1, length: 1, transitions: [{ to: 1, hasExit: true, exitTime: 1.5, duration: 0, offset: 0, fixed: true, conds: [] }] },
                { speed: 1, length: 1, transitions: [] },
            ]),
        );
        waits.advance(1.25);
        expect(waits.settled()).toBe(false);
    });
});

describe("the client's mixer and its writes", () => {
    const f = Math.fround;
    const flat = (v: number) => ({ keys: [[[0, v]] as [number, number][]], segs: [[[0, 0, 0, 0, v]]] });
    type Side = { pos: number[]; floats: number[]; ints: number[]; has: { pos: number; floats: number[]; ints: number } };
    const clipOf = (side: Side) => ({
        name: "c",
        length: 1,
        loop: false,
        tracks: [...(side.has.pos ? [{ node: 1, prop: "pos" as const, keys: side.pos.map((v) => flat(v).keys[0]), segs: side.pos.map((v) => flat(v).segs[0]) }] : []), ...side.floats.flatMap((v, i) => (side.has.floats[i] ? [{ mesh: 0, prop: "mat" as const, key: "pair", at: i, ...flat(v) }] : []))],
    });

    it("sums each value over the inputs that carry it, fills the rest up to 1, and lets one whole input through", () => {
        expect(MIXER).toHaveLength(48);
        let through = 0;
        let filled = 0;
        for (const row of MIXER) {
            const parts = row.inputs.map((side, i): [ReturnType<typeof clipOf>, number, number] => [clipOf(side), 0, row.weights[i]]);
            const rest = (t: { prop: string }) => (t.prop === "pos" ? [...row.rest.pos] : [...row.rest.floats]);
            const got = mixTracks(parts, rest);
            const of = (prop: string) => got.find((g) => g.t.prop === prop);
            expect(of("pos") !== undefined && of("pos")?.has[0] === true).toBe(row.out.has.pos === 1);
            if (row.out.has.pos) expect(of("pos")?.v).toEqual(row.out.pos);
            row.out.has.floats.forEach((h, i) => {
                expect(of("mat")?.has[i] === true).toBe(h === 1);
                if (h) expect(of("mat")?.v[i]).toBe(row.out.floats[i]);
                else if (of("mat")) expect(of("mat")?.v[i]).toBe(row.rest.floats[i]);
            });
            const live = row.weights.filter((w) => w > 0);
            if (live.length === 1 && live[0] === 1) through += 1;
            else if (live.reduce((a, b) => a + b, 0) < 0.99) filled += 1;
        }
        expect(through).toBeGreaterThan(5);
        expect(filled).toBeGreaterThan(5);
    });

    it("mixes a lone input under weight 1 with the rest value instead of passing it through, a switch included", () => {
        const side = (v: number): Side => ({ pos: [v, v, v], floats: [v, v], ints: [1], has: { pos: 1, floats: [1, 1], ints: 1 } });
        const switched = (c: ReturnType<typeof clipOf>) => ({ ...c, tracks: [...c.tracks, { node: 1, prop: "active" as const, ...flat(1) }] });
        const got = mixTracks(
            [
                [switched(clipOf(side(10))), 0, f(0.3)],
                [switched(clipOf(side(20))), 0, 0],
            ],
            (t) => (t.prop === "active" ? [0] : [1, 1, 1]),
        );
        const want = f(f(10 * f(0.3)) + f(f(1 - f(0.3)) * 1));
        expect(want).toBeCloseTo(3.7, 6);
        expect(got.find((g) => g.t.prop === "mat")?.v).toEqual([want, want, 1]);
        expect(got.find((g) => g.t.prop === "pos")?.v).toEqual([want, want, want]);
        expect(got.find((g) => g.t.prop === "active")?.v).toEqual([f(f(1 * f(0.3)) + f(f(1 - f(0.3)) * 0))]);
    });

    it("passes a clip whole through a fade into a state with none, then leaves the rest pose", () => {
        const data = rig();
        data.clips = [{ name: "on", length: 1, loop: false, tracks: [{ mesh: 0, prop: "mat", key: "color", at: 3, ...flat(0.25) }] }];
        data.animators[0].params = [];
        data.animators[0].states = [
            { name: "on", clip: 0, loop: false, speed: 1, transitions: [{ to: 1, conds: [], hasExit: true, exitTime: 0.5, duration: 0.5, fixed: true, offset: 0 }] },
            { name: "off", clip: null, loop: false, speed: 1, transitions: [] },
        ];
        const p = new AnimPlayer(data);
        const alpha = () => (p.pose().meshes[0].mat.color as number[] | undefined)?.[3];
        p.advance(0.5);
        expect(p.stateTime().next).toBe(1);
        expect(alpha()).toBe(0.25);
        p.advance(0.25);
        expect(p.stateTime().progress).toBe(0.5);
        expect(p.stateTime().weights).toEqual([1, 0]);
        expect(alpha()).toBe(0.25);
        p.advance(0.25);
        expect(p.stateName()).toBe("off");
        p.advance(0.25);
        expect(alpha()).toBeUndefined();
    });

    it("cross-fades two clips by the mixer's sums, a track only one side has against its rest value", () => {
        const data = rig();
        data.meshes[0].mat = { ...data.meshes[0].mat, color: [0.5, 0.5, 0.5, 0.125] };
        data.clips = [
            { name: "a", length: 1, loop: false, tracks: [{ mesh: 0, prop: "mat", key: "color", at: 3, ...flat(0.3) }] },
            {
                name: "b",
                length: 1,
                loop: false,
                tracks: [
                    { mesh: 0, prop: "mat", key: "color", at: 3, ...flat(0.9) },
                    { mesh: 0, prop: "mat", key: "color", at: 0, ...flat(0.7) },
                ],
            },
        ];
        data.animators[0].params = [];
        data.animators[0].states = [
            { name: "a", clip: 0, loop: false, speed: 1, transitions: [{ to: 1, conds: [], hasExit: true, exitTime: 0.5, duration: 0.5, fixed: true, offset: 0 }] },
            { name: "b", clip: 1, loop: false, speed: 1, transitions: [] },
        ];
        const p = new AnimPlayer(data);
        p.advance(0.5);
        p.advance(0.1);
        const prog = p.stateTime().progress;
        expect(prog).toBe(f(f(f(0.1) / 1) / 0.5));
        const [w0, w1] = [f(1 - prog), prog];
        const color = p.pose().meshes[0].mat.color as number[];
        const sum = f(f(0 + w0) + w1);
        const both = f(f(0 + f(f(0.3) * w0)) + f(f(0.9) * w1));
        expect(color[3]).toBe(sum < 1 ? f(both + f(f(1 - sum) * f(0.125))) : both);
        expect(color[0]).toBe(f(f(f(0.7) * w1) + f(f(1 - f(0 + w1)) * 0.5)));
        expect(color[1]).toBe(0.5);
    });

    it("starts a transition's target at its offset plus what the source overshot, the frame it fires", () => {
        const data = rig();
        data.clips = [
            { name: "a", length: 0.5, loop: false, tracks: [] },
            { name: "b", length: 2, loop: false, tracks: [{ mesh: 0, prop: "mat", key: "color", at: 3, keys: [[[0, 0]]], segs: [[[0, 0, 0, 1, 0]]] }] },
        ];
        data.animators[0].params = [];
        data.animators[0].states = [
            { name: "a", clip: 0, loop: false, speed: 1, transitions: [{ to: 1, conds: [], hasExit: true, exitTime: 0.5, duration: 0, fixed: true, offset: 0.25 }] },
            { name: "b", clip: 1, loop: false, speed: 1, transitions: [] },
        ];
        const p = new AnimPlayer(data);
        p.advance(0.375);
        const at = f(0.25 + f(f(f(0.75 - 0.5) * 0.5) / 2));
        expect(p.stateTime()).toMatchObject({ state: 1, next: null, time: at });
        expect((p.pose().meshes[0].mat.color as number[])[3]).toBe(clipTime(clipNorm(clipSeconds(2, at), 2), 0, 2, 0, false, 1));
    });

    it("loops on the clip's own flag and cycle offset, and plays backwards under a negative state speed", () => {
        const data = rig();
        const ramp = { mesh: 0, prop: "mat" as const, key: "color", at: 3, keys: [[[0, 0]] as [number, number][]], segs: [[[0, 0, 0, 1, 0]]] };
        data.clips = [{ name: "a", length: 0.7, loop: true, cycle: 0.25, tracks: [ramp] }];
        data.animators[0].params = [];
        data.animators[0].states = [{ name: "a", clip: 0, loop: false, speed: 1, transitions: [] }];
        const p = new AnimPlayer(data);
        for (let i = 0; i < 50; i++) p.advance(1 / 30);
        const time = p.stateTime().time;
        expect(time).toBeGreaterThan(2);
        const norm = clipNorm(clipSeconds(0.7, time), 0.7);
        expect((p.pose().meshes[0].mat.color as number[])[3]).toBe(clipTime(norm, 0, 0.7, 0.25, true, 1));
        data.clips[0].loop = false;
        const still = new AnimPlayer(data);
        still.advance(0);
        expect((still.pose().meshes[0].mat.color as number[])[3]).toBe(0);
        data.animators[0].states[0].speed = -1;
        const back = new AnimPlayer(data);
        back.advance(0.175);
        expect((back.pose().meshes[0].mat.color as number[])[3]).toBe(clipTime(clipNorm(clipSeconds(0.7, back.stateTime().time), 0.7), 0, 0.7, 0.25, false, -1));
        expect((back.pose().meshes[0].mat.color as number[])[3]).toBeGreaterThan(0.5);
    });

    it("turns an Euler curve into a rotation by the client's own sine and cosine, and divides a rotation curve by its length", () => {
        expect(ROT.euler.length).toBeGreaterThan(20);
        for (const [x, y, z, ...q] of ROT.euler) expect(clipEulerQuat([x, y, z])).toEqual(q);
        expect(ROT.quat.length).toBeGreaterThan(20);
        for (const [x, y, z, w, ...q] of ROT.quat) expect(clipQuat([x, y, z, w])).toEqual(q);
        expect(clipQuat([0, 0, 0, 0])).toEqual([0, 0, 0, 1]);
        expect(halfAngle(0)[1]).toBe(0);
        expect(halfAngle(180)[0]).not.toBe(Math.cos(Math.PI / 2));
        const exact = eulerQuat([10, 20, 30]);
        clipEulerQuat([10, 20, 30]).forEach((v, i) => {
            expect(Math.abs(v - exact[i])).toBeLessThan(2e-6);
        });
        const data = rig();
        data.clips = [{ name: "a", length: 1, loop: false, tracks: [{ node: 1, prop: "euler", keys: [10, 20, 30].map((v) => flat(v).keys[0]), segs: [10, 20, 30].map((v) => flat(v).segs[0]) }] }];
        data.animators[0].params = [];
        data.animators[0].states = [{ name: "a", clip: 0, loop: false, speed: 1, transitions: [] }];
        const posed = () => {
            const p = new AnimPlayer(data);
            p.advance(0);
            return p.pose().nodes[1].rot;
        };
        expect(posed()).toEqual(clipQuat(clipEulerQuat([10, 20, 30])));
        expect(posed()).not.toEqual(clipEulerQuat([10, 20, 30]));
        data.clips[0].tracks = [{ node: 1, prop: "rot", keys: [0, 0, 3, 4].map((v) => flat(v).keys[0]), segs: [0, 0, 3, 4].map((v) => flat(v).segs[0]) }];
        expect(posed()).toEqual([0, 0, f(3 / 5), f(4 / 5)]);
        data.clips[0].tracks = [{ node: 1, prop: "rot", keys: [0, 0, 1, 2].map((v) => flat(v).keys[0]), segs: [0, 0, 1, 2].map((v) => flat(v).segs[0]) }];
        expect(posed()).toEqual(clipQuat(clipQuat([0, 0, 1, 2])));
        expect(posed()).not.toEqual(clipQuat([0, 0, 1, 2]));
    });
});

describe("an effect's root as the client places it", () => {
    type Trs = { pos: number[]; rot: number[]; scale: number[] };
    const dataOf = (nodes: (Trs & { parent: number | null })[]): AnimData => ({
        textures: [],
        textureWrap: [],
        meshes: [],
        clips: [],
        animators: [],
        nodes: nodes.map((n, i) => ({ name: `n${i}`, parent: n.parent, pos: [...n.pos] as Vec3, rot: [...n.rot] as [number, number, number, number], scale: [...n.scale] as Vec3, active: true })),
    });
    const f = Math.fround;
    // The stage adds the cue's (x, y); the engine adds it last in the same single-precision sum.
    const differ = (got: Mat34, want: number[], x: number, y: number) => got.filter((v, k) => !Object.is(k === 3 ? f(v + x) : k === 7 ? f(v + y) : v, want[k])).length;

    it("puts every prefab root where the client's own code leaves it: the cue's place and turn, the prefab's scale", () => {
        let [words, bad, moved, turnedOwn] = [0, 0, 0, 0];
        for (const r of ROOT.roots) {
            const data = dataOf([
                { ...r.own, parent: null },
                { ...r.child, parent: 0 },
            ]);
            cueRoot(data);
            const got = worldMatrices(data, restPose(data), r.turn as Vec3);
            bad += differ(got[0], r.rootRows, r.x, r.y) + differ(got[1], r.childRows, r.x, r.y);
            words += 24;
            if (r.own.pos.some((v) => v !== 0)) moved += 1;
            if (r.own.rot.some((v, k) => Math.abs(v) !== (k === 3 ? 1 : 0))) turnedOwn += 1;
            expect(r.placed.pos).toEqual([f(r.x), f(r.y), 0]);
            expect(r.placed.scale).toEqual(r.own.scale);
        }
        expect(bad).toBe(0);
        expect([ROOT.roots.length, words, moved, turnedOwn]).toEqual([148, 3552, 124, 16]);
    });

    it("draws the real hierarchies of the effects whose root the prefab moved or turned at the cue's place", () => {
        let [words, bad] = [0, 0];
        for (const h of ROOT.hier) {
            const data = dataOf(h.nodes);
            cueRoot(data);
            const got = worldMatrices(data, restPose(data), h.turn as Vec3);
            h.worlds.forEach((w, i) => {
                bad += differ(got[i], w, h.x, h.y);
                words += 12;
            });
        }
        expect(bad).toBe(0);
        expect([ROOT.hier.length, words]).toEqual([17, 2292]);
        const spot = ROOT.hier.find((h) => h.stem === "avg_spotlight_01" && h.x === -220);
        expect(spot?.nodes[0].pos[0]).toBeCloseTo(-188, 4);
        expect(spot?.worlds[0][3]).toBe(-220);
    });

    it("only a root leaves its place, and a root no cue stores a turn on keeps its own rotation", () => {
        const data = dataOf([
            { pos: [-188, 4, 2], rot: [0, 0, 0.3826834323650898, 0.9238795325112867], scale: [2, 2, 2], parent: null },
            { pos: [8, 365, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], parent: 0 },
        ]);
        cueRoot(data);
        expect(data.nodes.map((n) => n.pos)).toEqual([
            [0, 0, 0],
            [8, 365, 0],
        ]);
        expect(data.nodes[0].scale).toEqual([2, 2, 2]);
        expect(worldMatrices(data, restPose(data), null)[0][1]).toBeCloseTo(-2 * Math.SQRT1_2, 6);
        expect(worldMatrices(data, restPose(data), [0, 0, 0])[0].slice(0, 3)).toEqual([2, 0, 0]);
    });

    it("an image effect's root takes the cue's place and keeps the prefab's rotation (engine rows with a scale of one)", () => {
        let rows = 0;
        for (const r of ROOT.img) {
            expect(r.placed.pos).toEqual([f(r.x), f(r.y), 0]);
            expect(r.placed.scale).toEqual([1, 1, 1]);
            expect(r.placed.rot).toEqual(r.own.rot);
            if (r.own.scale.some((v) => v !== 1)) continue;
            const data = dataOf([{ ...r.own, parent: null }]);
            const placed = dataOf([{ ...r.placed, pos: [0, 0, 0], parent: null }]);
            cueRoot(data);
            expect(worldMatrices(data, restPose(data), null)).toEqual(worldMatrices(placed, restPose(placed), null));
            rows += 1;
        }
        expect([ROOT.img.length, rows]).toEqual([24, 22]);
    });
});

describe("the Animator's bind-time defaults and its transform write, on the engine's numbers", () => {
    const f = Math.fround;
    const ROWS = BIND.rows as unknown as { stem: string; anim: AnimData; binds: [number, string][]; defaults: number[][]; frames: { pos: number[]; rot: number[]; scale: number[] }[][] }[];
    const made = (r: (typeof ROWS)[number]): AnimData => {
        const data = structuredClone(r.anim);
        cueRoot(data);
        return data;
    };
    // The client's store leaves the identity on a root no cue turns; the reader puts it there in `worldMatrices`.
    const words = (data: AnimData, n: { pos: number[]; rot: number[]; scale: number[] }, i: number): number[] => [...n.pos, ...(data.nodes[i].parent == null ? [0, 0, 0, 1] : n.rot), ...n.scale].map((v) => f(v));

    it("the defaults the bind collects are the hierarchy's own values, the root's as the client stored them: the reader's rest", () => {
        let count = 0;
        for (const r of ROWS) {
            const data = made(r);
            const rest = new AnimPlayer(data).pose();
            r.binds.forEach(([node, prop], i) => {
                const n = rest.nodes[node];
                const mine = prop === "pos" ? n.pos : prop === "scale" ? n.scale : data.nodes[node].parent == null ? [0, 0, 0, 1] : n.rot;
                expect(mine.map((v) => f(v))).toEqual(r.defaults[i]);
                count += mine.length;
            });
        }
        expect([ROWS.length, count]).toEqual([5, 87]);
        const steam = ROWS.find((r) => r.stem === "avg_057_steam");
        expect(steam?.binds[0]).toEqual([0, "pos"]);
        expect(steam?.defaults[0]).toEqual([0, 0, 0]);
    });

    it("the first frames' pose is what the engine's write leaves in every transform, bound or not, a rotation divided by its length", () => {
        let [count, bad, turned] = [0, 0, 0];
        for (const r of ROWS) {
            const data = made(r);
            const p = new AnimPlayer(data);
            for (const wrote of r.frames) {
                p.advance(f(1 / 60));
                const pose = p.pose();
                wrote.forEach((w, i) => {
                    const got = words(data, pose.nodes[i], i);
                    const want = [...w.pos, ...w.rot, ...w.scale];
                    bad += got.filter((v, k) => !Object.is(v, want[k])).length;
                    count += 10;
                    if (r.binds.some(([node, prop]) => node === i && prop === "euler")) turned += 1;
                });
            }
        }
        expect(bad).toBe(0);
        expect([count, turned]).toEqual([2920, 12]);
    });

    it("a state with write defaults off and no clip, entered at the bind, draws the collected defaults", () => {
        for (const r of ROWS) {
            const data = made(r);
            const a = data.animators[0];
            a.states = [{ name: "pose", clip: null, keeps: true, loop: true, speed: 1, transitions: [] }, ...a.states.map((s) => ({ ...s, transitions: [] }))];
            a.default = 0;
            const p = new AnimPlayer(data);
            p.advance(f(1 / 60));
            const pose = p.pose();
            r.binds.forEach(([node, prop], i) => {
                const n = pose.nodes[node];
                const mine = prop === "pos" ? n.pos : prop === "scale" ? n.scale : data.nodes[node].parent == null ? [0, 0, 0, 1] : n.rot;
                expect(mine.map((v) => f(v))).toEqual(r.defaults[i]);
            });
        }
    });
});
