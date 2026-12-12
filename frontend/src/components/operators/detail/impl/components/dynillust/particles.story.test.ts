import * as PIXI from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CueSystem, turnRows, turnSystems, unityEuler } from "../../../../../../lib/story/bgeffect";
import { trailSides } from "../../../../../story/reader/effectTrail";
import { GrabMesh } from "./grabMesh";
import { grabFragment, grabMoved, grabParams } from "./grabPass";
import ARR from "./particles.arrayOrder.fixture.json";
import CELLS from "./particles.bakeCells.fixture.json";
import PAIRED from "./particles.bakePair.fixture.json";
import SHEETED from "./particles.bakeSheet.fixture.json";
import BIRTH from "./particles.birthLane.fixture.json";
import BOX from "./particles.boxLane.fixture.json";
import KEYED from "./particles.curveKeys.fixture.json";
import LANE from "./particles.depthLane.fixture.json";
import PAIRS from "./particles.drawPairs.fixture.json";
import CURVES from "./particles.emitCurve.fixture.json";
import DELAYS from "./particles.emitDelay.fixture.json";
import EMITS from "./particles.emitLaw.fixture.json";
import PACES from "./particles.emitPace.fixture.json";
import REPEATS from "./particles.emitRepeat.fixture.json";
import WARMS from "./particles.emitWarm.fixture.json";
import TIES from "./particles.fixedTies.fixture.json";
import SPACES from "./particles.frameSpace.fixture.json";
import FRAMES from "./particles.frameTurn.fixture.json";
import GRADS from "./particles.gradTable.fixture.json";
import AXES from "./particles.meshAxes.fixture.json";
import MESHES from "./particles.meshBlock.fixture.json";
import KERNELS from "./particles.meshKernel.fixture.json";
import EDGES from "./particles.pivotEdge.fixture.json";
import TURNS from "./particles.quadTurn.fixture.json";
import RIBBONS from "./particles.ribbonOrder.fixture.json";
import SEAT from "./particles.seatFrame.fixture.json";
import SHEETS from "./particles.sheetLaw.fixture.json";
import SIZES from "./particles.sizeDraws.fixture.json";
import SQUARES from "./particles.squareQuad.fixture.json";
import STARTS from "./particles.startColour.fixture.json";
import STEP from "./particles.stepAge.fixture.json";
import STRETCH from "./particles.stretchEst.fixture.json";
import SIDES from "./particles.stretchSide.fixture.json";
import FIX from "./particles.trailJoints.fixture.json";
import LAW from "./particles.trailLaw.fixture.json";
import OWNED from "./particles.trailOwn.fixture.json";
import TRAILS from "./particles.trailPath.fixture.json";
import SINGLE from "./particles.trailSingle.fixture.json";
import DEPTH from "./particles.triDepth.fixture.json";
import TRI from "./particles.triSort.fixture.json";
import FOLDS from "./particles.turnFold.fixture.json";
import BAKED from "./particles.uiBake.fixture.json";
import STRETCHED from "./particles.uiStretch.fixture.json";
import { type LaneBody, type LaneMods, laneInverse, laneMove, lanePreStep, noiseOffsets, noiseScroll, shapeFinish } from "./uiLaneModules";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const RAM = {
    kind: "disturb",
    mainTex: 0,
    mainST: [1, 1, 0, 0],
    ramTex: null,
    ramST: [1, 1, 0, 0],
    disturbTex: null,
    disturbST: [1, 1, 0, 0],
    dissolveTex: null,
    dissolveST: [1, 1, 0, 0],
    mainColor: [1, 1, 1, 0.8],
    opacity: 1,
    borderWidth: 0.4,
    amount: 0.2,
    intensityU: 0,
    intensityV: 0,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 1,
    mainSpeed: [0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
};
const MESH = { pos: [-0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5, 0.5, 0, 0.8], uv: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 1], idx: [0, 1, 2, 0, 2, 3, 3, 2, 4] };
const base = {
    blend: "additive",
    tex: 0,
    renderMode: "mesh",
    mesh: MESH,
    duration: 2,
    looping: true,
    maxParticles: 30,
    storyExact: true,
    ram: RAM,
    lifetime: { mode: "range", min: 0.5, max: 1.5 },
    startSize: { mode: "range", min: 10, max: 30 },
    startSizeY: { mode: "range", min: 20, max: 40 },
    startSpeed: { mode: "range", min: 50, max: 150 },
    startRotation: { mode: "range", min: 0, max: 90 },
    rotOverLifeDegPerSec: { mode: "const", v: 40 },
    startColor: { mode: "twoColors", min: { r: 1, g: 0.5, b: 0.25, a: 0.8 }, max: { r: 0.2, g: 1, b: 0.7, a: 0.4 } },
    emission: { enabled: true, rate: { mode: "const", v: 25 }, bursts: [{ t: 0, count: 5 }] },
    pos: [12, -7],
    rot: 20,
    shape: { type: "circle", radius: 40, arcDeg: 360, radiusThickness: 1 },
};

type Sys = Record<string, unknown>;
type Mod = typeof WORK;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;

async function build(mod: Mod, systems: Sys[], image = [4, 4]) {
    const data = { textureCount: 1, textures: ["t.png"], skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: image[0], height: image[1] }));
    try {
        const loaded = await mod.loadParticles("/x[particles].json", "/x[particles]/");
        return { loaded, emitters: w.__psRegs[0]?.emitters ?? [] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const buf = (g: AnyE | undefined, name: string) => Array.from((g?.attributes?.[name] ? g.getBuffer(name).data : []) as Float32Array);
const placed = (s: AnyE) => {
    s.transform.updateLocalTransform();
    const m = s.transform.localTransform;
    return [m.a, m.b, m.c, m.d, m.tx, m.ty];
};

function snap(e: AnyE): unknown[] {
    const out: unknown[] = [e.constructor.name];
    for (const k of ["posData", "colData", "uvData", "customData", "custom2Data"]) if (e[k]) out.push([k, Array.from(e[k] as Float32Array)]);
    for (const p of e.particles ?? []) out.push([p.x, p.y, p.vx, p.vy, p.age, p.size, p.rot]);
    for (const p of e.pool ?? []) out.push([p.x, p.y, p.vx, p.vy, p.age, p.size, p.rot, p.sprite?.visible, p.sprite?.alpha, p.sprite?.tint, placed(p.sprite), buf(p.sprite?.geometry, "aVertexPosition"), buf(p.sprite?.geometry, "aColor")]);
    out.push(["children", (e.container?.children ?? []).map((c: AnyE) => c.constructor.name)]);
    if (e.mesh) out.push(["mesh", buf(e.mesh.geometry, "aColor").length, e.mesh.blendMode, e.mesh.shader?.program?.id]);
    return out;
}

function firstDiff(a: unknown, b: unknown, path = ""): string | null {
    if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return `${path} length ${a.length} vs ${b.length}`;
        for (let i = 0; i < a.length; i++) {
            const d = firstDiff(a[i], b[i], `${path}[${i}]`);
            if (d) return d;
        }
        return null;
    }
    return Object.is(a, b) ? null : `${path}: ${String(a)} vs ${String(b)}`;
}

async function run(mod: Mod, systems: Sys[], frames = 40) {
    const { loaded, emitters } = await build(mod, systems);
    const next = seeded(11);
    let draws = 0;
    const spy = vi.spyOn(Math, "random").mockImplementation(() => {
        draws++;
        return next();
    });
    const snaps: unknown[][] = [];
    const drawsAt: number[] = [];
    try {
        for (let i = 0; i < frames; i++) {
            loaded?.update(1 / 30 + (i % 3) * 0.004);
            snaps.push(emitters.map(snap));
            drawsAt.push(draws);
        }
    } finally {
        spy.mockRestore();
    }
    return { snaps, drawsAt, emitters };
}

function cmp(a: Awaited<ReturnType<typeof run>>, b: Awaited<ReturnType<typeof run>>): string | null {
    for (let f = 0; f < a.snaps.length; f++) {
        if (a.drawsAt[f] !== b.drawsAt[f]) return `frame ${f} draws ${a.drawsAt[f]} vs ${b.drawsAt[f]}`;
        const d = firstDiff(a.snaps[f], b.snaps[f]);
        if (d) return `frame ${f} ${d}`;
    }
    return null;
}

const without = (o: Sys, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));
const rad = (d: number) => (d * Math.PI) / 180;

/** Quaternion.Euler (Z, then X, then Y) as a quaternion, applied to a vector: independent of the runtime's matrix. */
function euler(x: number, y: number, z: number): (v: number[]) => number[] {
    const h = (a: number) => [Math.sin(rad(a) / 2), Math.cos(rad(a) / 2)];
    const [sx, cx] = h(x);
    const [sy, cy] = h(y);
    const [sz, cz] = h(z);
    const mul = (a: number[], b: number[]) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
    const q = mul(mul([0, sy, 0, cy], [sx, 0, 0, cx]), [0, 0, sz, cz]);
    return (v) => {
        const p = mul(mul(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
        return [p[0], p[1], p[2]];
    };
}
const apply = (f: number[], v: number[]) => [0, 1, 2].map((i) => f[i * 3] * v[0] + f[i * 3 + 1] * v[1] + f[i * 3 + 2] * v[2]);

const tape = (vals: number[]) => {
    let i = 0;
    return vi.spyOn(Math, "random").mockImplementation(() => vals[i++ % vals.length]);
};
const births = (e: AnyE): AnyE[] => (e.particles ?? e.pool.filter((p: AnyE) => p.sprite.visible)) as AnyE[];
const IDENT3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const S3 = { type: 0, lin: [100, 0, 0, 0, 50, 0, 0, 0, 100], unit: 100, rot: IDENT3, scale: [1, 1, 1], pos: [0, 0, 0], radius: 2, thickness: 1, arc: 360, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 };
const quad = {
    ...without(base, "ram", "mesh", "shape", "startSizeY", "rotOverLifeDegPerSec"),
    renderMode: "billboard",
    rot: 0,
    pos: [5, 9],
    startSpeed: { mode: "const", v: 80 },
    startRotation: { mode: "const", v: 0 },
    lifetime: { mode: "const", v: 50 },
    maxParticles: 500,
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 6 }] },
};
const ramQuad = { ...quad, ram: RAM };

describe("the story capabilities", () => {
    it("lists what it draws and leaves the held needs out", () => {
        for (const f of ["alignScale", "customData", "flipUV", "sheetRandom", "spawn3", "stretchHead", "turnAxis", "wrapV", "depth", "stretchRam", "velocityDrag", "velocityAlign", "frameTurned", "noiseKinds", "emitDraws", "velocityOrbit", "velocityPace", "shapeMesh", "flipRotation", "shapeMeshColor", "spawnArc"])
            expect(WORK.STORY_FEATURES).toContain(f);
        for (const f of ["mainSTTrack", "uiStretchDepth", "clampUneven", "localSpun", "prewarmLife", "prewarmCoarse", "subEmitter", "trailSizeLifetime", "colorTwoGradients", "startColorRandom", "particleTrack", "sortDistance", "coneShapeScale"]) expect(WORK.STORY_FEATURES).toContain(f);
        for (const f of [
            "maxSizeFramed",
            "spawnArcOther",
            "turnAxisShape",
            "stretchScale",
            "sheetMode",
            "wrapAxes",
            "flipOther",
            "minParticleSize",
            "shapeRandomPos",
            "coneRandomDir",
            "stretchDepth",
            "depthFlat",
            "depthShape",
            "noiseRemap",
            "noiseSize3",
            "orbitOther",
            "paceOther",
            "forceJitter",
            "depthClampAxes",
            "shapeMeshLoop",
            "shapeMeshOther",
            "pivotOther",
            "sortDistanceMesh",
            "coneShapeClamp",
            "particleTrackOther",
            "subEmitterTally",
            "trailSizeLive",
            "coneScale",
            "clipMirror",
            "reactivated",
            "materialTrack",
            "dissolveChannel",
            "dissolveBorderData",
            "burstCurve",
            "delayCurve",
            "localSpunFlat",
            "stretchTiling",
            "facingAlign",
            "curveKeyDrift",
            "curveWeighted",
            "curveKeyShape",
            "trailOwnTint",
        ])
            expect(WORK.STORY_FEATURES).not.toContain(f);
    });

    it("a story Ram program rounds the dissolve step half to even, any other keeps its source", async () => {
        const src = async (sys: Sys) => (await build(WORK, [sys])).emitters[0].shader.program.fragmentSrc as string;
        expect(await src(ramQuad)).toContain("float sw = 1.0 - roundEven(threshold + 0.5);");
        expect(await src(ramQuad)).toContain("float sw2 = 1.0 - roundEven(uAmount2 + 0.5);");
        expect(await src(without(ramQuad, "storyExact"))).toContain("float sw = 1.0 - floor(threshold + 1.0);");
        expect(await src(without(ramQuad, "storyExact"))).not.toContain("float sw = 1.0 - roundEven");
    });

    it("a system without storyExact ignores every new field", async () => {
        const plain = {
            ...without(ramQuad, "storyExact"),
            shape: { type: "sphere", radius: 40 },
            sheet: {
                tilesX: 2,
                tilesY: 2,
                cycles: 1,
                frameOverTime: [
                    { t: 0, v: 0.9 },
                    { t: 1, v: 0.9 },
                ],
            },
        };
        const extra = { customData: [null, null, null, null, { mode: "range", min: -1, max: 1 }, null, null, null], flip: [1, 1], alignScale: [2, 1, 1] };
        const a = await run(WORK, [plain]);
        const b = await run(WORK, [
            {
                ...plain,
                ...extra,
                sheet: {
                    ...plain.sheet,
                    frameMin: [
                        { t: 0, v: 0 },
                        { t: 1, v: 0 },
                    ],
                    startFrame: { mode: "range", min: 0, max: 1 },
                    row: "random",
                },
            },
        ]);
        expect(cmp(a, b)).toBeNull();
    });
});

describe("spawn3: Unity's shape draw in 3D through the emitter's matrix", () => {
    async function born(mod: Mod, sys: Sys, vals: number[]) {
        const { loaded, emitters } = await build(mod, [sys]);
        const spy = tape(vals);
        try {
            loaded?.update(1e-6);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0]);
    }

    it("a sphere lays its point by arc, height and Unity's quick cube root of the shell, and sends it out along that point", async () => {
        const vals = [0.125, 0.75, 0.4, 0.3, 0.3, 0.3, 0.3, 0.3];
        const [a, z] = [0.125 * 2 * Math.PI, 0.75 * 2 - 1];
        const q = Math.sqrt(1 - z * z);
        const d = [Math.cos(a) * q, Math.sin(a) * q, z];
        const f = 0.847890317440033;
        expect(Math.abs(f - Math.cbrt(1 - 0.4))).toBeGreaterThan(0.004);
        for (const sys of [quad, ramQuad]) {
            const shift = sys === ramQuad ? [0.5, ...vals] : vals;
            const [p] = await born(WORK, { ...sys, spawn3: S3, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } }, shift);
            expect(p.x - p.vx * p.age - 5).toBeCloseTo(100 * d[0] * f * 2, 6);
            expect(p.y - p.vy * p.age - 9).toBeCloseTo(50 * d[1] * f * 2, 6);
            expect(p.vx).toBeCloseTo(80 * d[0], 4);
            expect(p.vy).toBeCloseTo(40 * d[1], 4);
            expect(p.vz).toBeCloseTo(80 * d[2], 4);
        }
    });

    it("a hemisphere keeps the height above zero and the thickness sets the inner radius", async () => {
        const hemi = { ...S3, type: 2, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], thickness: 0 };
        const got = await born(WORK, { ...quad, spawn3: hemi, emission: { ...quad.emission, bursts: [{ t: 0, count: 40 }] } }, [0.11, 0.9, 0.5, 0.2, 0.7, 0.3, 0.61, 0.05, 0.83, 0.47, 0.29]);
        for (const p of got) {
            expect(p.vz).toBeGreaterThanOrEqual(0);
            const r3 = Math.hypot(p.x - 5, p.y - 9) / 100;
            const flat = Math.hypot(p.vx, p.vy) / 80;
            expect(r3).toBeCloseTo(2 * flat, 5);
        }
    });

    it("a box shell stays on the faces, a box edge on the edges, and the thickness pulls a pushed axis back", async () => {
        const vals = [0.13, 0.57, 0.91, 0.42, 0.77, 0.08, 0.66, 0.31, 0.95, 0.24, 0.5, 0.71, 0.02];
        const unitBox = { ...S3, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], scale: [4, 2, 1] };
        for (const [type, need] of [
            [15, 1],
            [16, 2],
        ] as const) {
            const { loaded, emitters } = await build(WORK, [{ ...quad, startSpeed: { mode: "const", v: 0 }, spawn3: { ...unitBox, type }, emission: { ...quad.emission, bursts: [{ t: 0, count: 60 }] } }]);
            const seq = seeded(type);
            const spy = vi.spyOn(Math, "random").mockImplementation(() => seq());
            loaded?.update(1e-6);
            spy.mockRestore();
            const xs = births(emitters[0]);
            expect(xs.length).toBe(60);
            for (const p of xs) {
                const on = [Math.abs(Math.abs(p.x - 5) - 200) < 1e-6, Math.abs(Math.abs(p.y - 9) - 100) < 1e-6].filter(Boolean).length;
                expect(Math.abs(p.x - 5)).toBeLessThanOrEqual(200 + 1e-6);
                expect(Math.abs(p.y - 9)).toBeLessThanOrEqual(100 + 1e-6);
                if (type === 16) expect(on).toBeGreaterThanOrEqual(1);
                expect(need).toBeGreaterThan(0);
            }
            if (type === 15) expect(xs.some((p) => Math.abs(Math.abs(p.x - 5) - 200) > 1 && Math.abs(Math.abs(p.y - 9) - 100) > 1)).toBe(true);
        }
        const [p] = await born(WORK, { ...quad, startSpeed: { mode: "const", v: 0 }, spawn3: { ...unitBox, type: 15, boxThickness: [0.5, 0, 0] }, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } }, [0.9, 0.3, 0.6, 0.1, 0.4, 0.5, 0.5, ...vals]);
        expect(p.x - 5).toBeCloseTo((1 * (1 - 0.4 * 0.5) - 0.5) * 400, 6);
        expect(p.y - 9).toBeCloseTo((0.3 * 1 - 0.5) * 200, 6);
    });

    it("carries the direction through the shape's turn and scale and a stretched emitter matrix, speed and all", async () => {
        const rz90 = [0, -1, 0, 1, 0, 0, 0, 0, 1];
        const circle = { ...S3, type: 10, lin: [100, 0, 0, 0, 12.5, 0, 0, 0, 100], unit: 56.25, rot: rz90, scale: [2, 1, 1], pos: [1, 0, 0], radius: 3, thickness: 0 };
        const [p] = await born(WORK, { ...quad, startSpeed: { mode: "const", v: 56.25 * 4 }, spawn3: circle, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } }, [0.125, 0.3, 0.3, 0.3, 0.3]);
        const a = 0.25 * Math.PI;
        const local = [Math.cos(a) * 3 * 2, Math.sin(a) * 3];
        const turned = [-local[1] + 1, local[0]];
        expect(p.x - p.vx * p.age - 5).toBeCloseTo(100 * turned[0], 6);
        expect(p.y - p.vy * p.age - 9).toBeCloseTo(12.5 * turned[1], 6);
        const way = [-Math.sin(a), 2 * Math.cos(a)];
        const n = Math.hypot(way[0], way[1]);
        expect(p.vx).toBeCloseTo((100 * way[0] * 4) / n, 4);
        expect(p.vy).toBeCloseTo((12.5 * way[1] * 4) / n, 4);
    });

    it("limits the whole 3D speed, depth included", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...quad, spawn3: { ...S3, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] }, velocityClamp: { dampen: 1, magnitude: { mode: "const", v: 10 } }, emission: { ...quad.emission, bursts: [{ t: 0, count: 8 }] } }]);
        const seq = seeded(5);
        const spy = vi.spyOn(Math, "random").mockImplementation(() => seq());
        loaded?.update(0.01);
        spy.mockRestore();
        for (const p of births(emitters[0])) expect(Math.hypot(p.vx, p.vy, p.vz)).toBeCloseTo(10, 6);
    });

    it("random direction, spherical direction and random position blend as the shape's finisher does", async () => {
        const box = { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], randomPos: 0.5 };
        const [p] = await born(WORK, { ...quad, startSpeed: { mode: "const", v: 0 }, spawn3: box, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } }, [0.5, 0.5, 0.5, 0.25, 0.5, 0.3, 0.3, 0.3]);
        expect(p.x - 5).toBeCloseTo(0, 6);
        expect(p.y - 9).toBeCloseTo(50, 6);
    });
});

describe("sheetRandom: one cell law per particle", () => {
    const sheet = {
        tilesX: 2,
        tilesY: 2,
        cycles: 1,
        frameOverTime: [
            { t: 0, v: 0.9999 },
            { t: 1, v: 0.9999 },
        ],
        frameMin: [
            { t: 0, v: 0 },
            { t: 1, v: 0 },
        ],
    };
    const cellOf = (p: AnyE) => (p.sprite.texture.frame.y / 2) * 2 + p.sprite.texture.frame.x / 2;

    it("a random frameOverTime spreads a burst over the cells, each particle keeping its own", async () => {
        const r = await run(WORK, [{ ...quad, sheet, shape: { type: "box", box: [10, 10] } }], 4);
        const ps = births(r.emitters[0]);
        const cells = ps.map(cellOf);
        expect(new Set(cells).size).toBeGreaterThan(1);
        for (const p of ps) expect(cellOf(p)).toBe(Math.floor(0.9999 * p.sheetPick[0] * 4));
    });

    it("adds the start frame before the wrap and keeps a Single Row sheet inside its random row", async () => {
        const r = await run(
            WORK,
            [
                {
                    ...quad,
                    sheet: {
                        tilesX: 2,
                        tilesY: 2,
                        cycles: 3,
                        frameOverTime: [
                            { t: 0, v: 0.25 },
                            { t: 1, v: 0.25 },
                        ],
                        startFrame: { mode: "const", v: 0.5 },
                    },
                    shape: { type: "box", box: [10, 10] },
                },
            ],
            2,
        );
        for (const p of births(r.emitters[0])) expect(cellOf(p)).toBe(1);
        const row = await run(
            WORK,
            [
                {
                    ...quad,
                    sheet: {
                        tilesX: 2,
                        tilesY: 2,
                        cycles: 1,
                        frameOverTime: [
                            { t: 0, v: 0.6 },
                            { t: 1, v: 0.6 },
                        ],
                        row: "random",
                    },
                    shape: { type: "box", box: [10, 10] },
                },
            ],
            2,
        );
        const ps = births(row.emitters[0]);
        for (const p of ps) expect(cellOf(p)).toBe(p.sheetPick[2] * 2 + 1);
        expect(new Set(ps.map((p) => p.sheetPick[2])).size).toBe(2);
    });

    it("a Ram quad's cell follows the same pick", async () => {
        const r = await run(WORK, [{ ...ramQuad, ram: { ...RAM, sheetRam: true }, sheet, shape: { type: "box", box: [10, 10] } }], 2);
        const e = r.emitters[0];
        e.particles.forEach((p: AnyE, q: number) => {
            const cell = Math.floor(0.9999 * p.sheetPick[0] * 4);
            const us = [0, 2, 4, 6].map((k) => e.uvData[q * 8 + k]);
            expect(Math.min(...us)).toBeCloseTo((cell % 2) / 2, 6);
        });
        expect(new Set(e.particles.map((p: AnyE) => Math.floor(0.9999 * p.sheetPick[0] * 4))).size).toBeGreaterThan(1);
    });
});

describe("customData: each slot read per particle", () => {
    it("draws a random-between slot once per particle, keeps a constant and a negative amount", async () => {
        const customData = [
            { mode: "const", v: 0.6 },
            null,
            { mode: "range", min: 0, max: 1 },
            null,
            { mode: "range", min: -0.3, max: -0.1 },
            { mode: "const", v: 0.25 },
            null,
            {
                mode: "curve",
                curve: [
                    { t: 0, v: 2 },
                    { t: 1, v: 4 },
                ],
            },
        ];
        const r = await run(
            WORK,
            [
                {
                    ...ramQuad,
                    customData,
                    ramDissolveCurve: [
                        { t: 0, v: 9 },
                        { t: 1, v: 9 },
                    ],
                    shape: { type: "box", box: [10, 10] },
                },
            ],
            3,
        );
        const e = r.emitters[0];
        expect(e.particles.length).toBe(6);
        e.particles.forEach((p: AnyE, q: number) => {
            const lf = p.age / p.life;
            for (let k = 0; k < 4; k++) {
                const c = Array.from(e.customData.subarray(q * 16 + k * 4, q * 16 + k * 4 + 4) as Float32Array);
                const c2 = Array.from(e.custom2Data.subarray(q * 16 + k * 4, q * 16 + k * 4 + 4) as Float32Array);
                expect(c[0]).toBeCloseTo(-0.3 + 0.2 * p.cdRand[4], 6);
                expect(c[0]).toBeLessThan(0);
                expect(c[1]).toBeCloseTo(0.25, 6);
                expect(c[2]).toBeCloseTo(p.cdRand[2], 6);
                expect(c[3]).toBe(0);
                expect(c2[0]).toBeCloseTo(0.6, 6);
                expect(c2[3]).toBeCloseTo(2 + 2 * lf, 5);
            }
        });
        expect(new Set(e.particles.map((p: AnyE) => p.cdRand[4])).size).toBe(6);
    });
});

describe("wrapV: a texture that repeats along U and clamps along V", () => {
    it("holds the main and dissolve V inside the half texel, and nothing else", async () => {
        const data = {
            textureCount: 2,
            textures: ["a.png", "b.png"],
            textureWrap: [0, 0],
            textureSampler: [
                [1, 0, 1],
                [1, 0, 0],
            ],
            skeletonScale: 0.01,
            systems: [
                { ...ramQuad, ram: { ...RAM, mainTex: 0, dissolveTex: 1 } },
                { ...ramQuad, ram: { ...RAM, mainTex: 1, dissolveTex: 0 } },
            ],
        };
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 8 }));
        try {
            await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        } finally {
            vi.unstubAllGlobals();
            w.__PS_DEBUG = false;
        }
        const [a, b] = w.__psRegs[0].emitters;
        expect(Array.from(a.shader.uniforms.uMainVLim)).toEqual([0.0625, 0.9375]);
        expect(Array.from(a.shader.uniforms.uDissolveVLim)).toEqual([-1e9, 1e9]);
        expect(Array.from(b.shader.uniforms.uDissolveVLim)).toEqual([0.0625, 0.9375]);
        expect(Array.from(b.shader.uniforms.uMainVLim)).toEqual([-1e9, 1e9]);
        expect(a.shader.program.fragmentSrc).toContain("mUV.y = clamp(mUV.y, uMainVLim.x, uMainVLim.y);");
    });
});

describe("flipUV: the renderer's flip mirrors the texture, not the quad", () => {
    it("reads every particle mirrored along U at a flip of 1, along V for the second share, and the quad stays put", async () => {
        const sys = {
            ...quad,
            shape: { type: "box", box: [10, 10] },
            sheet: {
                tilesX: 2,
                tilesY: 2,
                cycles: 1,
                frameOverTime: [
                    { t: 0, v: 0.3 },
                    { t: 1, v: 0.3 },
                ],
            },
        };
        const plain = await run(WORK, [sys], 2);
        const u = await run(WORK, [{ ...sys, flip: [1, 0] }], 2);
        const v = await run(WORK, [{ ...sys, flip: [0, 1] }], 2);
        const uv = (r: Awaited<ReturnType<typeof run>>) => births(r.emitters[0])[0].sprite.texture._uvs;
        const [p, a, b] = [uv(plain), uv(u), uv(v)];
        expect([a.x0, a.x1, a.x2, a.x3]).toEqual([p.x1, p.x0, p.x3, p.x2]);
        expect([a.y0, a.y1, a.y2, a.y3]).toEqual([p.y0, p.y1, p.y2, p.y3]);
        expect([b.y0, b.y1, b.y2, b.y3]).toEqual([p.y3, p.y2, p.y1, p.y0]);
        expect([b.x0, b.x1, b.x2, b.x3]).toEqual([p.x0, p.x1, p.x2, p.x3]);
        expect(placed(births(u.emitters[0])[0].sprite).slice(0, 4)).toEqual(placed(births(plain.emitters[0])[0].sprite).slice(0, 4));
    });
});

describe("stretchHead: Unity's stretched quad", () => {
    const stretched = { ...quad, renderMode: "stretch", stretchHead: true, stretch: { lengthScale: 3, velocityScale: 0.1, cameraVelocityScale: 0 }, startSize: { mode: "const", v: 10 }, startSpeed: { mode: "const", v: 50 }, emitDir: [0.6, 0.8], emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };

    it("puts the head edge on the particle and runs the tail back by lengthScale x size plus velocityScale x speed", async () => {
        const r = await run(WORK, [stretched], 1);
        const s = births(r.emitters[0])[0].sprite;
        expect([s.anchor.x, s.anchor.y]).toEqual([0.5, 1]);
        expect(s.rotation).toBeCloseTo(Math.atan2(-40, 30) - Math.PI / 2, 9);
        expect(s.scale.x * s.texture.width).toBeCloseTo(10, 9);
        expect(s.scale.y * s.texture.height).toBeCloseTo(3 * 10 + 0.1 * 50, 9);
    });

    it("moves the head by twice the pivot along the velocity and the quad by the pivot across", async () => {
        const r = await run(WORK, [{ ...stretched, pivot: [0.2, 0.5] }], 1);
        const s = births(r.emitters[0])[0].sprite;
        expect(s.anchor.x).toBeCloseTo(0.7, 9);
        expect(s.anchor.y).toBeCloseTo(1 - (2 * 0.5 * 10) / 35, 9);
    });

    it("lays a Ram quad the same way: U from the head on the particle to the tail, V toward the side", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...stretched, ram: RAM }]);
        loaded?.update(1e-6);
        const want = [9, -6, -12, 22, -20, 16, 1, -12];
        Array.from(emitters[0].posData.slice(0, 8) as Float32Array).forEach((v, i) => {
            expect(v).toBeCloseTo(want[i], 3);
        });
        const plain = await build(WORK, [{ ...without(stretched, "stretchHead"), ram: RAM }]);
        plain.loaded?.update(1e-6);
        expect(plain.emitters[0].posData[0]).toBeCloseTo(0, 3);
    });

    it("shears the quad of a particle moving in depth off the camera's axis, by cross(tail, head) seen from the camera", async () => {
        const sys = { ...without(stretched, "emitDir"), pos: [300, 0], depth: { cam: 1000, unit: 100, z: 0 }, spawn3: { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], rot: [1, 0, 0, 0, 0.6, 0.8, 0, -0.8, 0.6], scale: [0, 0, 1] } };
        const laid = async (seen: boolean) => {
            const { loaded, emitters } = await build(WORK, [sys]);
            if (seen) {
                let top: PIXI.Container = emitters[0].container;
                while (top.parent) top = top.parent;
                const view = new PIXI.Container();
                (view as { storyView?: boolean }).storyView = true;
                view.addChild(top);
            }
            loaded?.update(1e-6);
            return placed(births(emitters[0])[0].sprite);
        };
        const n = Math.hypot(9000, 40000);
        const want = [(-40000 / n) * 2.5, (9000 / n) * 2.5, 0, -7];
        (await laid(true)).slice(0, 4).forEach((v, i) => {
            expect(v).toBeCloseTo(want[i], 4);
        });
        const flat = await laid(false);
        [-2.5, 0, 0, -7].forEach((v, i) => {
            expect(flat[i]).toBeCloseTo(v, 4);
        });
    });

    it("draws nothing at rest, stretches a slow particle all the same, and foreshortens a velocity that leaves the screen", async () => {
        const still = await run(WORK, [{ ...stretched, startSpeed: { mode: "const", v: 0 } }], 1);
        expect(births(still.emitters[0])[0].sprite.scale.x).toBe(0);
        const slow = await run(WORK, [{ ...stretched, startSpeed: { mode: "const", v: 0.5 } }], 1);
        expect(births(slow.emitters[0])[0].sprite.scale.y * 4).toBeCloseTo(3 * 10 + 0.1 * 0.5, 9);
        const deep = await build(WORK, [{ ...without(stretched, "emitDir"), spawn3: { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], rot: [1, 0, 0, 0, 0.6, 0.8, 0, -0.8, 0.6], scale: [0, 0, 1] } }]);
        deep.loaded?.update(1e-6);
        const p = births(deep.emitters[0])[0];
        expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(40, 6);
        expect(Math.abs(p.vz)).toBeCloseTo(30, 6);
        expect(p.sprite.scale.y * p.sprite.texture.height).toBeCloseTo(40 * ((3 * 10) / 50 + 0.1), 6);
    });

    it("keeps the length when the size limit narrows the quad", async () => {
        const r = await run(WORK, [{ ...stretched, maxWorldSize: 4 }], 1);
        const s = births(r.emitters[0])[0].sprite;
        expect(s.scale.x * s.texture.width).toBeCloseTo(4, 9);
        expect(s.scale.y * s.texture.height).toBeCloseTo(35, 9);
    });
});

describe("alignScale and turnAxis: A . R . diag(scale) . diag(size)", () => {
    const rz90 = [0, -1, 0, 1, 0, 0, 0, 0, 1];
    const meshSys = {
        ...without(base, "ram", "rotOverLifeDegPerSec", "startSizeY"),
        rot: 0,
        startSize: { mode: "const", v: 10 },
        startRotation: { mode: "const", v: 90 },
        startSpeed: { mode: "const", v: 0 },
        shape: { type: "none" },
        lifetime: { mode: "const", v: 50 },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    };

    it("scales inside the particle's turn", async () => {
        for (const sys of [meshSys, { ...meshSys, ram: RAM }]) {
            const r = await run(WORK, [{ ...sys, alignFrame: rz90, alignScale: [2, 1, 1] }], 1);
            const e = r.emitters[0];
            const p = births(e)[0];
            const got = e.posData ? Array.from(e.posData.subarray(0, 4) as Float32Array) : buf(p.sprite.geometry, "aVertexPosition").slice(0, 4);
            const at = e.posData ? [p.x, -p.y] : [0, 0];
            const want = (v: number[]) => apply(rz90, euler(0, 0, 90)([v[0] * 2 * 10, v[1] * 10, 0]));
            const [v0, v1] = [want([-0.5, -0.5]), want([0.5, -0.5])];
            expect(got[0] - at[0]).toBeCloseTo(v0[0], 4);
            expect(-(got[1] - at[1])).toBeCloseTo(v0[1], 4);
            expect(got[2] - at[0]).toBeCloseTo(v1[0], 4);
            expect(-(got[3] - at[1])).toBeCloseTo(v1[1], 4);
            expect(Math.abs(v1[0] - v0[0])).toBeCloseTo(20, 4);
        }
    });

    it("turns a mesh particle about the axis its shape handed it", async () => {
        const box = { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], scale: [4, 4, 0], axis: true };
        const { loaded, emitters } = await build(WORK, [{ ...meshSys, startRotation: { mode: "const", v: 60 }, alignFrame: IDENT3, alignScale: [1, 1, 1], spawn3: box }]);
        const spy = tape([0.5, 0.25, 0.9, 0.3, 0.3, 0.3, 0.3, 0.3]);
        loaded?.update(1e-6);
        spy.mockRestore();
        const p = births(emitters[0])[0];
        const q = [(0.5 - 0.9) * 4, (0.5 - 0.25) * 4];
        const n = Math.hypot(q[0], q[1]);
        expect(p.axis[0]).toBeCloseTo(-q[1] / n, 9);
        expect(p.axis[1]).toBeCloseTo(q[0] / n, 9);
        const got = buf(p.sprite.geometry, "aVertexPosition").slice(0, 2);
        const [ax, ay] = p.axis;
        const v = [-0.5 * 10, -0.5 * 10, 0];
        const [c, s] = [Math.cos(rad(60)), Math.sin(rad(60))];
        const dot = ax * v[0] + ay * v[1];
        const cross = [ay * v[2] - 0 * v[1], 0 * v[0] - ax * v[2], ax * v[1] - ay * v[0]];
        const want = [v[0] * c + cross[0] * s + ax * dot * (1 - c), v[1] * c + cross[1] * s + ay * dot * (1 - c)];
        expect(got[0]).toBeCloseTo(want[0], 4);
        expect(-got[1]).toBeCloseTo(want[1], 4);
    });
});

describe("spawn3: cones, the arc's spread and Burst Spread", () => {
    const one = { ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
    async function born(sys: Sys, vals: number[]) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape(vals);
        try {
            loaded?.update(1e-6);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0]);
    }
    const CONE = { ...S3, type: 4, radius: 2, thickness: 0.5, angle: 30, length: 3 };

    it("a cone draws the arc, then the radius as sqrt(lerp(1, 1 - thickness, r)), and tilts the way out by that radius", async () => {
        const [a, f] = [0.125 * 2 * Math.PI, Math.sqrt(1 - 0.5 * 0.36)];
        const d = [Math.cos(a) * f * 0.5, Math.sin(a) * f * 0.5, Math.cos(rad(30))];
        const len = Math.hypot(...d);
        const [p] = await born({ ...one, spawn3: CONE }, [0.125, 0.36, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3]);
        expect(p.x - 5).toBeCloseTo(100 * Math.cos(a) * f * 2, 3);
        expect(p.y - 9).toBeCloseTo(50 * Math.sin(a) * f * 2, 3);
        expect(p.vx).toBeCloseTo((80 * d[0]) / len, 4);
        expect(p.vy).toBeCloseTo((40 * d[1]) / len, 4);
        expect(p.vz).toBeCloseTo((80 * d[2]) / len, 4);
    });

    it("a cone volume carries the point out along its way by a share of the length", async () => {
        const f = Math.sqrt(1 - 0.5 * 0.36);
        const d = [f * 0.5, 0, Math.cos(rad(30))];
        const len = Math.hypot(...d);
        const [p] = await born({ ...one, startSpeed: { mode: "const", v: 0 }, depth: { cam: 1000, unit: 100, z: 7 }, spawn3: { ...CONE, type: 8 } }, [0, 0.36, 0.5, 0.3, 0.3, 0.3, 0.3, 0.3]);
        expect(p.x - 5).toBeCloseTo(100 * (f * 2 + (d[0] / len) * 1.5), 6);
        expect(p.z).toBeCloseTo(7 + (100 * d[2] * 1.5) / len, 6);
    });

    it("a base cone bends its way toward a random point of the disc, not of the sphere", async () => {
        const f = Math.sqrt(1 - 0.5 * 0.36);
        const g = Math.sqrt(1 - 0.99 * 0.5);
        const d = [(f + (g * Math.cos(Math.PI / 2) - f) * 0.4) * 0.5, g * 0.4 * 0.5, Math.cos(rad(30))];
        const len = Math.hypot(...d);
        const [p] = await born({ ...one, spawn3: { ...CONE, randomDir: 0.4 } }, [0, 0.36, 0.25, 0.5, 0.3, 0.3, 0.3, 0.3]);
        expect(p.vx).toBeCloseTo((80 * d[0]) / len, 4);
        expect(p.vy).toBeCloseTo((40 * d[1]) / len, 4);
    });

    it("Burst Spread lays one burst evenly round the arc and a spread snaps a random arc to its steps", async () => {
        const ring = { ...S3, type: 10, thickness: 0, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] };
        const spread = await born({ ...quad, startSpeed: { mode: "const", v: 0 }, emission: { ...quad.emission, bursts: [{ t: 0, count: 4 }] }, spawn3: { ...ring, arcMode: 3 } }, [0.3]);
        const at = spread.map((p) => [Math.round(p.x - 5) + 0, Math.round(p.y - 9) + 0]);
        expect(at).toEqual([
            [200, 0],
            [0, 200],
            [-200, 0],
            [0, -200],
        ]);
        const [stepped] = await born({ ...one, startSpeed: { mode: "const", v: 0 }, spawn3: { ...ring, arcSpread: 0.25 } }, [0.6, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3]);
        expect(stepped.x - 5).toBeCloseTo(-200, 6);
        expect(stepped.y - 9).toBeCloseTo(0, 6);
    });
});

describe("depth: Unity's modules stepped along the camera's axis", () => {
    const lin = [100, 0, 0, 0, 0, 100, 0, 100, 0];
    const deep = (extra: Sys) => ({ ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] }, spawn3: { ...S3, type: 5, lin, scale: [0, 0, 0] }, ...extra });
    async function stepped(sys: Sys, dt = 0.1) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape([0.5]);
        try {
            loaded?.update(dt);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0])[0];
    }

    it("pushes by Force and Velocity over Lifetime per axis, a local one through the emitter's matrix and a World one by the unit", async () => {
        const p = await stepped(
            deep({
                depth: {
                    cam: 1000,
                    unit: 100,
                    z: 7,
                    vol: { world: false, axes: [{ mode: "const", v: 1 }, { mode: "range", min: 2, max: 4 }, null] },
                    force: { world: true, axes: [null, null, { mode: "const", v: 2 }] },
                },
            }),
        );
        expect(p.vx).toBeCloseTo(0, 9);
        expect([p.vy, p.vz]).toEqual([80, 20]);
        expect([p.volX, p.volY, p.volZ]).toEqual([100, 0, 300]);
        expect(p.x).toBeCloseTo(5 + 10, 9);
        expect(p.y).toBeCloseTo(9 + 8, 9);
        expect(p.z).toBeCloseTo(7 + 32, 9);
        const flat = await stepped(deep({}));
        expect([flat.vz, flat.z, flat.volZ]).toEqual([0, undefined, undefined]);
    });

    it("limits the particle's own velocity plus the pushes, by the share 1 - (1 - dampen)^(30 dt), and writes back its own", async () => {
        const p = await stepped(deep({ velocityClamp: { dampen: 0.5, magnitude: { mode: "const", v: 100 } }, depth: { cam: 1000, unit: 100, vol: { world: true, axes: [{ mode: "const", v: 3 }, null, { mode: "const", v: -1 }] } } }));
        const sp = Math.hypot(300, 80, -100);
        const to = (sp + (100 - sp) * (1 - 0.5 ** 3)) / sp;
        expect(p.vx).toBeCloseTo(300 * to - 300, 9);
        expect(p.vy).toBeCloseTo(80 * to, 9);
        expect(p.vz).toBeCloseTo(-100 * to + 100, 9);
        expect(p.x).toBeCloseTo(5 + 300 * to * 0.1, 9);
    });

    it("adds the curl of Unity's 3D gradient noise at the particle's place in the emitter's own space to the pushes", async () => {
        const noise = { strength: [{ mode: "const", v: 2 }], frequency: 0.37, scroll: null, damping: true };
        const p = await stepped(deep({ startSpeed: { mode: "const", v: 0 }, depth: { cam: 1000, unit: 100, noise } }), 1e-6);
        const k = (100 * 2) / Math.fround(0.37);
        expect(p.volX).toBeCloseTo(0.17343750223517418 * k, 6);
        expect(p.volZ).toBeCloseTo(0.23125000298023224 * k, 6);
        expect(p.volY).toBeCloseTo(0.6590625084936619 * k, 6);
        const still = await stepped(deep({ startSpeed: { mode: "const", v: 0 }, depth: { cam: 1000, unit: 100, noise: { ...noise, strength: [null] } } }), 1e-6);
        expect([still.volX, still.volY, still.volZ]).toEqual([0, 0, 0]);
    });
});

describe("velocityOrbit and velocityPace: an orbit about a centre and the speed modifier", () => {
    const lin = [100, 0, 0, 0, 100, 0, 0, 0, 100];
    const still = (depth: Sys) => ({
        ...quad,
        startSpeed: { mode: "const", v: 0 },
        emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] },
        spawn3: { ...S3, type: 5, lin, scale: [0, 0, 0] },
        depth: { cam: 10000, unit: 100, ...depth },
    });
    async function stepped(sys: Sys, dt = 0.1) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape([0.5]);
        try {
            loaded?.update(dt);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0])[0];
    }
    const about = (axis: number, a: number) => (v: number[]) => {
        const [i, j] = [(axis + 1) % 3, (axis + 2) % 3];
        const out = [...v];
        out[i] = v[i] * Math.cos(a) - v[j] * Math.sin(a);
        out[j] = v[i] * Math.sin(a) + v[j] * Math.cos(a);
        return out;
    };

    it("turns the particle about the centre by rate x dt, exactly, and hands the move to the pushes", async () => {
        const p = await stepped(still({ orbit: { rate: [0, 0, 2], centre: [1, 0, 0], radial: 0 } }));
        expect(p.x - 5).toBeCloseTo(100 * (1 - Math.cos(0.2)), 9);
        expect(p.y - 9).toBeCloseTo(-100 * Math.sin(0.2), 9);
        expect(p.volX).toBeCloseTo(1000 * (1 - Math.cos(0.2)), 8);
        expect([p.vx, p.vy, p.vz]).toEqual([0, 0, 0]);
    });

    it("turns about Z first, then X, then Y, and pushes outward along the turned arm by radial x dt", async () => {
        const [rate, centre, radial, dt] = [[0.3, 0.5, 0.7], [1, 2, 3], 0.4, 0.1];
        const rel = centre.map((v) => -v);
        const turned = about(1, rate[1] * dt)(about(0, rate[0] * dt)(about(2, rate[2] * dt)(rel)));
        const far = Math.hypot(...turned);
        const want = turned.map((v, i) => 100 * (v + (v / far) * radial * dt - rel[i]));
        const p = await stepped(still({ orbit: { rate, centre, radial } }), dt);
        expect(p.x - 5).toBeCloseTo(want[0], 8);
        expect(p.y - 9).toBeCloseTo(want[1], 8);
        expect(p.z).toBeCloseTo(want[2], 8);
        const wrong = about(2, rate[2] * dt)(about(0, rate[0] * dt)(about(1, rate[1] * dt)(rel)));
        expect(Math.abs(100 * (wrong[0] - rel[0]) - want[0])).toBeGreaterThan(0.1);
    });

    it("scales the whole step by the speed modifier and leaves the velocity alone", async () => {
        const push = { vol: { world: true, axes: [{ mode: "const", v: 3 }, null, null] } };
        const paced = await stepped(still({ ...push, pace: { mode: "const", v: 0.5 } }));
        expect(paced.x - 5).toBeCloseTo(15, 9);
        expect(paced.volX).toBe(300);
        const drawn = await stepped(still({ ...push, pace: { mode: "range", min: 0.2, max: 0.6 } }));
        expect(drawn.pace).toBe(0.5);
        expect(drawn.x - 5).toBeCloseTo(300 * 0.1 * 0.4, 9);
        const plain = await stepped(still(push));
        expect(plain.x - 5).toBeCloseTo(30, 9);
        expect(plain.pace).toBeUndefined();
    });

    it("turns an orbit by rate x dt x modifier", async () => {
        const p = await stepped(still({ orbit: { rate: [0, 0, 2], centre: [1, 0, 0], radial: 0 }, pace: { mode: "const", v: 0.5 } }));
        expect(p.x - 5).toBeCloseTo(100 * (1 - Math.cos(0.1)), 9);
        expect(p.y - 9).toBeCloseTo(-100 * Math.sin(0.1), 9);
        expect(p.volX).toBeCloseTo((100 * (1 - Math.cos(0.1))) / 0.05, 7);
    });
});

describe("shapeMesh: a Mesh shape placed at random", () => {
    const lin = [100, 0, 0, 0, 100, 0, 0, 0, 100];
    const points = [0, 0, 0, 2, 0, 0, 0, 1, 0, 2, 3, 0];
    const mesh = (extra: Sys) => ({ ...quad, startSpeed: { mode: "const", v: 0 }, spawn3: { ...S3, type: 6, lin, scale: [1, 2, 1], pos: [0.5, 0, 0], points, ...extra }, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } });
    async function born(sys: Sys, vals: number[]) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape(vals);
        try {
            loaded?.update(1e-6);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0])[0];
    }

    it("takes a vertex, each as likely, through the shape's frame", async () => {
        for (const [r, at] of [
            [0.1, [0, 0]],
            [0.3, [2, 0]],
            [0.6, [0, 1]],
            [0.99, [2, 3]],
        ] as [number, number[]][]) {
            const p = await born(mesh({}), [r, 0.5]);
            expect([p.x - 5, p.y - 9]).toEqual([100 * (at[0] + 0.5), 200 * at[1]]);
        }
    });

    it("takes a triangle by its share of the area and a point inside it", async () => {
        const triangles = [0, 1, 2, 1, 3, 2];
        const small = await born(mesh({ triangles }), [0.2, 0.25, 0.5, 0.5]);
        expect(small.x - 5).toBeCloseTo(100 * (2 * 0.25 + 0.5), 9);
        expect(small.y - 9).toBeCloseTo(200 * 0.5, 9);
        const big = await born(mesh({ triangles }), [0.3, 0.9, 0.6, 0.5]);
        const [u, v] = [1 - 0.9, 1 - 0.6];
        expect(big.x - 5).toBeCloseTo(100 * (2 + (2 - 2) * u + (0 - 2) * v + 0.5), 9);
        expect(big.y - 9).toBeCloseTo(200 * (0 + 3 * u + 1 * v), 9);
    });
});

describe("shapeMeshColor: the mesh's colours on the particle", () => {
    const lin = [100, 0, 0, 0, 100, 0, 0, 0, 100];
    const points = [0, 0, 0, 2, 0, 0, 0, 1, 0];
    const colors = [255, 128, 0, 255, 10, 200, 30, 128, 77, 77, 255, 64];
    const start = { r: 1, g: 0.5, b: 0.25, a: 0.8 };
    const tinted = (sys: Sys, extra: Sys) => ({
        ...sys,
        startSpeed: { mode: "const", v: 0 },
        startColor: { mode: "color", ...start },
        spawn3: { ...S3, type: 6, lin, points, ...extra },
        emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] },
    });
    async function colour(sys: Sys, vals: number[]) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape(vals);
        try {
            loaded?.update(1e-6);
        } finally {
            spy.mockRestore();
        }
        const p = births(emitters[0])[0];
        const c = (p.startCol ?? p.col) as { r: number; g: number; b: number; a: number };
        return [c.r, c.g, c.b, c.a].map((v) => v * 255);
    }
    const mul = (a: number, b: number) => {
        const m = a * b + 128;
        return (m + (m >> 8)) >> 8;
    };
    const bytes = [255, 128, 64, 204];

    it("multiplies the start colour by the spawn vertex's colour, byte by byte", async () => {
        for (const sys of [quad, ramQuad]) {
            for (const [r, v] of [
                [0.1, 0],
                [0.5, 1],
                [0.9, 2],
            ]) {
                const got = await colour(tinted(sys, { colors }), [r]);
                got.forEach((c, ch) => {
                    expect(c).toBeCloseTo(mul(bytes[ch], colors[v * 4 + ch]), 9);
                });
            }
        }
        expect(mul(128, 128)).toBe(64);
        expect(mul(204, 128)).toBe(102);
    });

    it("weighs the three corners of the spawn triangle in bytes and adds them", async () => {
        const got = await colour(tinted(quad, { colors, triangles: [0, 1, 2] }), [0.2, 0.25, 0.5, 0.5]);
        const share = [1 - 0.25 - 0.5, 0.25, 0.5].map((w) => Math.trunc(w * 255));
        expect(share).toEqual([63, 63, 127]);
        got.forEach((c, ch) => {
            const mesh = Math.min(255, mul(colors[ch], share[0]) + mul(colors[4 + ch], share[1]) + mul(colors[8 + ch], share[2]));
            expect(c).toBeCloseTo(mul(bytes[ch], mesh), 9);
        });
    });

    it("kills at once a particle the mesh leaves with no alpha", async () => {
        for (const sys of [quad, ramQuad]) {
            const clear = [255, 255, 255, 0, 255, 255, 255, 1, 255, 255, 255, 255];
            const { loaded, emitters } = await build(WORK, [tinted(sys, { colors: clear })]);
            const spy = tape([0.1]);
            try {
                loaded?.update(1e-6);
                expect(births(emitters[0])).toHaveLength(0);
                spy.mockImplementation(() => 0.5);
                emitters[0].firedBursts.clear();
                loaded?.update(1e-6);
                expect(births(emitters[0])).toHaveLength(1);
            } finally {
                spy.mockRestore();
            }
        }
    });

    it("leaves the start colour alone without mesh colours", async () => {
        const got = await colour(tinted(quad, {}), [0.5, 0.5]);
        expect(got.map((c) => c / 255)).toEqual([start.r, start.g, start.b, start.a]);
    });
});

describe("spawnArc: an arc that turns with its own clock", () => {
    const ring = { ...S3, type: 10, thickness: 0, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] };
    const turning = (extra: Sys, emission: Sys) => ({ ...quad, startSpeed: { mode: "const", v: 0 }, duration: 100, emission: { ...quad.emission, ...emission }, spawn3: { ...ring, arcMode: 1, arcSpeed: 0.5, ...extra } });
    const angle = (p: AnyE) => ((Math.atan2(p.y - 9, p.x - 5) * 180) / Math.PI + 360) % 360;
    async function stepped(sys: Sys, steps: number[]) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape([0.5]);
        const seen: number[][] = [];
        try {
            for (const dt of steps) {
                const before = births(emitters[0]).length;
                loaded?.update(dt);
                seen.push(births(emitters[0]).slice(before).map(angle));
            }
        } finally {
            spy.mockRestore();
        }
        return seen;
    }

    it("puts a burst's first particle where the clock stands after the step and the rest where it stood before", async () => {
        const one = (t: number) => ({ t, count: 1 });
        const seen = await stepped(turning({}, { bursts: [one(0), one(0.3), { t: 0.5, count: 3 }] }), [0.25, 0.125, 0.25]);
        expect(seen[0][0]).toBeCloseTo(360 * 0.5 * 0.25, 4);
        expect(seen[1][0]).toBeCloseTo(360 * 0.5 * 0.375, 4);
        expect(seen[2]).toHaveLength(3);
        expect(seen[2][0]).toBeCloseTo(360 * 0.5 * 0.625, 4);
        expect(seen[2][1]).toBeCloseTo(360 * 0.5 * 0.375, 4);
        expect(seen[2][2]).toBeCloseTo(360 * 0.5 * 0.375, 4);
    });

    it("spreads a step's births between the two by step x (offset + index), folds the angle into the arc and snaps it down to the spread", async () => {
        const rate = { rate: { mode: "const", v: 16 }, bursts: [] };
        const seen = await stepped(turning({}, rate), [0.25, 0.25]);
        const at = (now: number, before: number, t: number) => 360 * (before * t + now * (1 - t));
        expect(seen[1]).toHaveLength(4);
        seen[1].forEach((a, i) => {
            expect(a).toBeCloseTo(at(0.25, 0.125, i / 4), 4);
        });
        const folded = await stepped(turning({ arc: 90, arcSpeed: 0.9 }, rate), [0.25, 0.25]);
        folded[1].forEach((a, i) => {
            expect(a).toBeCloseTo(at(0.45, 0.225, i / 4) % 90, 4);
        });
        const snapped = await stepped(turning({ arcSpread: 0.125, arcSpeed: 0.52 }, rate), [0.25, 0.25]);
        expect(snapped[1].map((a) => Math.round(a))).toEqual([90, 45, 45, 45]);
    });

    it("keeps drawing the arc at random without a speed", async () => {
        const seen = await stepped({ ...turning({}, { bursts: [{ t: 0, count: 1 }] }), spawn3: { ...ring } }, [0.25]);
        expect(seen[0][0]).toBeCloseTo(180, 6);
    });
});

describe("flipRotation: particles turned the other way", () => {
    const spun = (sys: Sys, share: number | undefined) => ({
        ...sys,
        startRotation: { mode: "const", v: 30 },
        rotOverLifeDegPerSec: { mode: "const", v: 40 },
        startRotation3: { x: { mode: "const", v: 10 }, y: { mode: "const", v: 20 } },
        rotOverLife3: { x: 5, y: 7 },
        emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] },
        flipRotation: share,
    });
    async function turned(sys: Sys, value: number) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = vi.spyOn(Math, "random").mockImplementation(() => value);
        try {
            loaded?.update(1e-9);
            loaded?.update(0.5);
        } finally {
            spy.mockRestore();
        }
        const p = births(emitters[0])[0];
        return [p.rot, p.rx, p.ry];
    }

    it("negates the start rotation on all three axes and the spin of a particle whose draw falls under the share", async () => {
        for (const sys of [quad, { ...base, mesh: MESH }]) {
            const kept = await turned(spun(sys, 0.4), 0.6);
            const back = await turned(spun(sys, 0.4), 0.3);
            expect(kept[0]).toBeCloseTo(30 + 40 * 0.5, 6);
            expect(kept[1]).toBeCloseTo(10 + 5 * 0.5, 6);
            expect(kept[2]).toBeCloseTo(20 + 7 * 0.5, 6);
            expect(back.map((v) => -v)).toEqual(kept);
            expect(await turned(spun(sys, undefined), 0.3)).toEqual(kept);
        }
    });
});

describe("velocityDrag: the limit's drag", () => {
    const dragged = async (lim: Sys) => {
        const { loaded, emitters } = await build(WORK, [{ ...quad, startSize: { mode: "const", v: 10 }, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] }, velocityClamp: { dampen: 0, magnitude: { mode: "const", v: 0 }, ...lim } }]);
        loaded?.update(0.1);
        const p = births(emitters[0])[0];
        return Math.hypot(p.vx, p.vy);
    };

    it("takes drag x dt off the speed in the system's units, times the particle's area and its speed squared when asked", async () => {
        expect(await dragged({})).toBeCloseTo(80, 9);
        expect(await dragged({ drag: { mode: "const", v: 2 }, unit: 100 })).toBeCloseTo(80 - 2 * 0.1 * 100, 9);
        const area = Math.PI * 0.05 ** 2;
        expect(await dragged({ drag: { mode: "const", v: 2 }, unit: 100, dragSize: true })).toBeCloseTo(80 - 2 * area * 0.1 * 100, 9);
        expect(await dragged({ drag: { mode: "const", v: 2 }, unit: 100, dragSize: true, dragSpeed: true })).toBeCloseTo(80 - 2 * area * 0.64 * 0.1 * 100, 9);
        expect(await dragged({ drag: { mode: "const", v: 50 }, unit: 100 })).toBe(0);
    });
});

describe("velocityAlign: a billboard framed by its own velocity", () => {
    it("lays Z along the velocity, X across it in the screen plane and Y into the screen, then turns the quad in that frame", async () => {
        const sys = { ...quad, startSize: { mode: "const", v: 8 }, startSpeed: { mode: "const", v: 50 }, emitDir: [0.6, 0.8], alignFrame: IDENT3, startRotation3: { x: { mode: "const", v: 90 }, y: null }, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
        const laid = async (extra: Sys) => {
            const { loaded, emitters } = await build(WORK, [{ ...sys, ...extra }]);
            loaded?.update(1e-6);
            return placed(births(emitters[0])[0].sprite);
        };
        const along = await laid({ alignVelocity: true });
        [-0.8 * 2, -0.6 * 2, -0.6 * 2, 0.8 * 2].forEach((v, i) => {
            expect(along[i]).toBeCloseTo(v, 6);
        });
        const edge = await laid({});
        expect(edge[0]).toBeCloseTo(2, 6);
        expect(Math.hypot(edge[2], edge[3])).toBeCloseTo(0, 6);
    });
});

describe("spawn3: a single-sided edge and a shapeless emitter", () => {
    const one = { ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
    async function born(sys: Sys, vals: number[]) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape(vals);
        try {
            loaded?.update(1e-6);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0])[0];
    }

    it("an edge lays its point along x at 2 r R - R, stepped by the spread, and sends it out along +y", async () => {
        const p = await born({ ...one, spawn3: { ...S3, type: 12 } }, [0.25]);
        expect(p.x - p.vx * p.age - 5).toBeCloseTo(100 * (0.25 * 2 * 2 - 2), 6);
        expect(p.y - p.vy * p.age - 9).toBeCloseTo(0, 6);
        expect(p.vx).toBeCloseTo(0, 9);
        expect(p.vz).toBeCloseTo(0, 9);
        expect(p.vy).toBeCloseTo(40, 6);
        const stepped = await born({ ...one, spawn3: { ...S3, type: 12, radiusSpread: 0.25 } }, [0.6]);
        expect(stepped.x - 5).toBeCloseTo(100 * (Math.floor(0.6 * 4) * 0.5 * 2 - 2), 6);
    });

    it("no shape leaves the emitter's origin along its +Z, with no draw of its own", async () => {
        const spy = vi.spyOn(Math, "random");
        const draws = async (spawn3: Sys | undefined) => {
            const { loaded, emitters } = await build(WORK, [{ ...one, spawn3 }]);
            spy.mockClear();
            loaded?.update(1e-6);
            return [spy.mock.calls.length, births(emitters[0])[0]] as const;
        };
        try {
            const [n, p] = await draws({ ...S3, type: -1, lin: [100, 0, 30, 0, 50, 40, 0, 0, 120] });
            const [flat] = await draws({ ...S3, type: 5, scale: [0, 0, 0] });
            expect(flat - n).toBe(3);
            expect(p.x - p.vx * p.age).toBeCloseTo(5, 6);
            expect(p.y - p.vy * p.age).toBeCloseTo(9, 6);
            expect(p.vx).toBeCloseTo(0.3 * 80, 6);
            expect(p.vy).toBeCloseTo(0.4 * 80, 6);
            expect(p.vz).toBeCloseTo(1.2 * 80, 6);
        } finally {
            spy.mockRestore();
        }
    });
});

describe("noiseKinds: Unity's lower qualities, octaves and the noise's three amounts", () => {
    const lin = [100, 0, 0, 0, 0, 100, 0, 100, 0];
    const f = Math.fround(0.37);
    const k = (100 * 2) / f;
    const noisy = (noise: Sys, extra: Sys = {}) => ({
        ...quad,
        startSpeed: { mode: "const", v: 0 },
        startSize: { mode: "const", v: 8 },
        emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] },
        spawn3: { ...S3, type: 5, lin, scale: [0, 0, 0] },
        depth: { cam: 10000, unit: 100, noise: { strength: [{ mode: "const", v: 2 }], frequency: 0.37, scroll: null, damping: true, ...noise } },
        ...extra,
    });
    async function stepped(sys: Sys, dt = 1e-6) {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape([0.31]);
        try {
            loaded?.update(dt);
        } finally {
            spy.mockRestore();
        }
        return births(emitters[0])[0];
    }
    const pushed = (p: AnyE, curl: number[], scale = 1) => {
        expect(p.volX).toBeCloseTo(curl[0] * k * scale, 5);
        expect(p.volZ).toBeCloseTo(curl[1] * k * scale, 5);
        expect(p.volY).toBeCloseTo(curl[2] * k * scale, 5);
    };
    const WHOLE = [0.19477792984143996, 0.0885109275479764, 0.08547170826003223];

    it("samples the 2D kernel at Medium quality and the 1D one at Low", async () => {
        pushed(await stepped(noisy({})), WHOLE);
        pushed(await stepped(noisy({ quality: 1 })), [-0.9967839767559166, -0.6708981848756076, 0.9976704955994465]);
        pushed(await stepped(noisy({ quality: 0 })), [-0.16570063611271058, -0.16570063611271058, 0.6375288002613082]);
    });

    it("sums the octaves, each at octaveScale times the frequency and octaveMultiplier times the weight, over the weights", async () => {
        pushed(await stepped(noisy({ octaves: 2, octaveMultiplier: 0.5, octaveScale: 2 })), [-0.32838419543650055, 0.2727839797433977, 0.079452614258109]);
        pushed(await stepped(noisy({ quality: 1, octaves: 3, octaveMultiplier: 0.25, octaveScale: 3 })), [-0.6504158629392575, -0.7119455263185356, 0.9560691525665541]);
    });

    it("moves by the position amount, turns by the turn amount and sizes by the size amount, each on a random of its own", async () => {
        const moved = await stepped(noisy({ position: { mode: "const", v: 1.5 } }));
        pushed(moved, WHOLE, 1.5);
        expect(moved.dr).toHaveLength(12);
        expect((await stepped(noisy({}))).dr).toHaveLength(9);
        const curl = WHOLE.map((c) => (c * 2) / f);
        const turned = await stepped(noisy({ turn: { mode: "const", v: 20 }, turnSign: -1 }), 0.1);
        expect(turned.rot).toBeCloseTo(-20 * 0.1 * curl[2], 6);
        const mesh = await stepped(noisy({ turn: { mode: "range", min: 0, max: 40 } }, { startRotation3: { x: { mode: "const", v: 5 }, y: null } }), 0.1);
        expect(mesh.rot).toBeCloseTo(40 * 0.31 * 0.1 * curl[2], 6);
        expect(mesh.rx).toBeCloseTo(5 + 40 * 0.31 * 0.1 * curl[0], 6);
        expect(mesh.ry).toBeCloseTo(40 * 0.31 * 0.1 * curl[1], 6);
        const plain = placed((await stepped(noisy({}))).sprite);
        const sized = await stepped(noisy({ size: { mode: "const", v: 0.3 } }));
        expect(sized.nzSize).toBeCloseTo(1 + 0.3 * curl[0], 6);
        expect(placed(sized.sprite)[0] / plain[0]).toBeCloseTo(1 + 0.3 * curl[0], 6);
        expect((await stepped(noisy({ size: { mode: "const", v: -5 } }))).nzSize).toBe(0);
        const ram = async (noise: Sys) => {
            const { loaded, emitters } = await build(WORK, [noisy(noise, { ram: RAM })]);
            const spy = tape([0.31]);
            try {
                loaded?.update(1e-6);
            } finally {
                spy.mockRestore();
            }
            const q = emitters[0].posData as Float32Array;
            return Math.hypot(q[2] - q[0], q[3] - q[1]);
        };
        expect((await ram({ size: { mode: "const", v: 0.3 } })) / (await ram({}))).toBeCloseTo(1 + 0.3 * curl[0], 5);
    });
});

describe("depth: a Local limit under an uneven scale", () => {
    it("measures the speed in the emitter's own frame", async () => {
        const run = async (clamp: Sys) => {
            const sys = { ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] }, spawn3: { ...S3, type: -1, lin: [100, 0, 0, 0, 50, 0, 0, 0, 200] }, depth: { cam: 10000, unit: 100 }, velocityClamp: { dampen: 0.5, ...clamp } };
            const { loaded, emitters } = await build(WORK, [sys]);
            loaded?.update(0.1);
            return births(emitters[0])[0].vz as number;
        };
        const to = (sp: number, max: number) => (sp + (max - sp) * (1 - 0.5 ** 3)) / sp;
        expect(await run({ magnitude: { mode: "const", v: 100 } })).toBeCloseTo(160 * to(160, 100), 9);
        expect(await run({ magnitude: { mode: "const", v: 100 }, local: true, unit: 100 })).toBe(160);
        expect(await run({ magnitude: { mode: "const", v: 50 }, local: true, unit: 100 })).toBeCloseTo(160 * to(80, 50), 9);
    });
});

describe("emitDraws: what Unity draws anew at each play, firing and step", () => {
    const fired = async (sys: Sys, value: number, dt = 1e-6) => {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = vi.spyOn(Math, "random").mockImplementation(() => value);
        try {
            loaded?.update(dt);
        } finally {
            spy.mockRestore();
        }
        return emitters[0].spawnTried as number;
    };
    const bursting = (draws: number[][] | undefined, count: number) => ({ ...quad, duration: 1, looping: true, emission: { ...quad.emission, bursts: [{ t: 0, count, draws }] } });

    it("takes a burst's count as a whole number between its two ends, each as likely, and fires each part on its probability", async () => {
        for (const sys of [quad, ramQuad]) {
            const of = (draws: number[][] | undefined, count: number, value: number) => fired({ ...sys, ...bursting(draws, count), ram: (sys as Sys).ram }, value);
            expect(await of([[8, 12, 1]], 12, 0.6)).toBe(11);
            expect(await of([[8, 12, 1]], 12, 0.15)).toBe(8);
            expect(await of([[8, 12, 1]], 12, 0.999)).toBe(12);
            expect(await of([[8.7, 12.9, 1]], 12, 0.5)).toBe(10);
            expect(await of([[0, 1, 1]], 0, 0.4)).toBe(0);
            expect(await of([[0, 1, 1]], 0, 0.6)).toBe(1);
            expect(await of([[3, 3, 0.5]], 3, 0.4)).toBe(3);
            expect(await of([[3, 3, 0.5]], 3, 0.6)).toBe(0);
            expect(
                await of(
                    [
                        [2, 2, 1],
                        [4, 4, 0.5],
                    ],
                    6,
                    0.6,
                ),
            ).toBe(2);
            expect(await of(undefined, 6, 0.6)).toBe(6);
        }
    });

    it("fires a repeating burst once in a step that spans several of its repeats, and each burst on its own", async () => {
        const repeats = (src: number[] | undefined) => ({
            ...quad,
            duration: 10,
            looping: false,
            emission: {
                ...quad.emission,
                bursts: [
                    { t: 0, count: 3, parts: [1, 2], src: src && [0, 1] },
                    { t: 0.01, count: 1, src: src && [0] },
                    { t: 0.02, count: 1, src: src && [0] },
                    { t: 0.5, count: 1, src: src && [0] },
                ],
            },
        });
        const { loaded, emitters } = await build(WORK, [repeats([0])]);
        loaded?.update(0.1);
        expect(emitters[0].spawnTried).toBe(3);
        loaded?.update(0.5);
        expect(emitters[0].spawnTried).toBe(4);
        const every = await build(WORK, [repeats(undefined)]);
        every.loaded?.update(0.1);
        expect(every.emitters[0].spawnTried).toBe(5);
    });

    it("draws again at each cycle", async () => {
        const { loaded, emitters } = await build(WORK, [bursting([[0, 1, 1]], 0)]);
        const spy = vi.spyOn(Math, "random");
        try {
            const cycle = (value: number, dt: number) => {
                spy.mockImplementation(() => value);
                loaded?.update(dt);
                return emitters[0].spawnTried as number;
            };
            expect(cycle(0.6, 1e-6)).toBe(1);
            expect(cycle(0.4, 1)).toBe(1);
            expect(cycle(0.6, 1)).toBe(2);
        } finally {
            spy.mockRestore();
        }
    });

    it("draws the start delay between its two ends at the play, and none without a lower end", async () => {
        const waits = async (sys: Sys) => {
            const spy = vi.spyOn(Math, "random").mockImplementation(() => 0.25);
            try {
                const { emitters } = await build(WORK, [sys]);
                return emitters[0].time as number;
            } finally {
                spy.mockRestore();
            }
        };
        expect(await waits({ ...quad, delay: 0.5, delayMin: 0.1 })).toBeCloseTo(-0.2, 9);
        expect(await waits({ ...ramQuad, delay: 0.5, delayMin: 0.1 })).toBeCloseTo(-0.2, 9);
        expect(await waits({ ...quad, delay: 0.5 })).toBe(-0.5);
    });

    it("draws a rate between two constants at every step, where another runtime keeps the middle", async () => {
        const rated = (extra: Sys) => ({ ...quad, ...extra, emission: { enabled: true, rate: { mode: "range", min: 10, max: 30 }, bursts: [] } });
        expect(await fired(rated({}), 0.05, 0.1)).toBe(1);
        expect(await fired(rated({}), 0.9, 0.1)).toBe(2);
        expect(await fired(rated({ ram: RAM }), 0.05, 0.1)).toBe(1);
        expect(await fired(rated({ storyExact: false }), 0.05, 0.1)).toBe(2);
    });
});

describe("mainSTTrack: a clip's main tiling on a sprite", () => {
    const tiled = async (sys: Sys, st: number[] | null) => {
        const { loaded, emitters } = await build(WORK, [{ ...quad, startSize: { mode: "const", v: 40 }, ...sys }]);
        emitters[0].data.storyST = st;
        loaded?.update(1e-6);
        const s = births(emitters[0])[0].sprite as PIXI.Sprite;
        return { frame: [s.texture.frame.x, s.texture.frame.y, s.texture.frame.width, s.texture.frame.height], drawn: s.scale.x * s.texture.orig.width, texture: s.texture };
    };

    it("looks the texture up at uv x scale + offset, V from the bottom, and leaves the quad its size", async () => {
        const plain = await tiled({}, null);
        expect(plain.frame).toEqual([0, 0, 4, 4]);
        const moved = await tiled({}, [0.5, 0.25, 0.25, 0.5]);
        expect(moved.frame).toEqual([1, 1, 2, 1]);
        expect(moved.drawn).toBeCloseTo(plain.drawn, 12);
        expect([moved.texture.orig.width, moved.texture.orig.height]).toEqual([4, 4]);
    });

    it("tiles the sheet cell the particle shows", async () => {
        const sheet = {
            tilesX: 2,
            tilesY: 1,
            cycles: 1,
            frameOverTime: [
                { t: 0, v: 0.9999 },
                { t: 1, v: 0.9999 },
            ],
        };
        expect((await tiled({ sheet }, null)).frame).toEqual([2, 0, 2, 4]);
        expect((await tiled({ sheet }, [0.5, 1, 0, 0])).frame).toEqual([1, 0, 1, 4]);
    });
});

describe("uiStretchDepth: a camera axis off its view container's origin", () => {
    it("takes the axis from the marked place and scales the distance by the view's px per canvas px", async () => {
        const sys = {
            ...quad,
            renderMode: "stretch",
            stretchHead: true,
            stretch: { lengthScale: 3, velocityScale: 0.1, cameraVelocityScale: 0 },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 50 },
            pos: [300, 0],
            depth: { cam: 1000, unit: 100, z: 0 },
            spawn3: { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], rot: [1, 0, 0, 0, 0.6, 0.8, 0, -0.8, 0.6], scale: [0, 0, 1] },
        };
        const laid = async (mark: unknown, at: [number, number], zoom: number) => {
            const { loaded, emitters } = await build(WORK, [sys]);
            let top: PIXI.Container = emitters[0].container;
            while (top.parent) top = top.parent;
            top.position.set(...at);
            top.scale.set(zoom);
            const view = new PIXI.Container();
            (view as { storyView?: unknown }).storyView = mark;
            view.addChild(top);
            loaded?.update(1e-6);
            return placed(births(emitters[0])[0].sprite).slice(0, 4);
        };
        const centred = await laid(true, [0, 0], 1);
        const n = Math.hypot(9000, 40000);
        [(-40000 / n) * 2.5, (9000 / n) * 2.5, 0, -7].forEach((v, i) => {
            expect(centred[i]).toBeCloseTo(v, 4);
        });
        const moved = await laid({ x: 70, y: -20, k: 2 }, [70, -20], 2);
        moved.forEach((v, i) => {
            expect(v).toBeCloseTo(centred[i], 9);
        });
        const unmarked = await laid(true, [70, -20], 2);
        expect(Math.abs(unmarked[0] - centred[0])).toBeGreaterThan(1e-3);
    });
});

describe("clampUneven: a Local limit's drag under an uneven scale", () => {
    it("takes the drag off the speed measured in the emitter's own frame", async () => {
        const run = async (clamp: Sys) => {
            const sys = { ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] }, spawn3: { ...S3, type: -1, lin: [100, 0, 0, 0, 50, 0, 0, 0, 200] }, depth: { cam: 10000, unit: 100 }, velocityClamp: { dampen: 0, magnitude: { mode: "const", v: 0 }, drag: { mode: "const", v: 2 }, unit: 100, ...clamp } };
            const { loaded, emitters } = await build(WORK, [sys]);
            loaded?.update(0.1);
            return births(emitters[0])[0].vz as number;
        };
        expect(await run({})).toBeCloseTo((160 * (1.6 - 0.2)) / 1.6, 9);
        expect(await run({ local: true })).toBeCloseTo((160 * (0.8 - 0.2)) / 0.8, 9);
        expect(await run({ local: true, dragSpeed: true })).toBeCloseTo((160 * (0.8 - 0.2 * 0.64)) / 0.8, 9);
    });
});

describe("localSpun: a Local system's particles turn with its emitter", () => {
    it("carries each living particle's place and velocity through the new matrix over the old one before the step", async () => {
        const lin = [100, 0, 0, 0, 50, 0, 0, 0, 200];
        const turned = [0, 0, 200, 0, 50, 0, -100, 0, 0];
        const moved = async (spun: boolean) => {
            const sys = { ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] }, spawn3: { ...S3, type: -1, lin }, depth: { cam: 10000, unit: 100 }, ...(spun ? { localSpun: true } : {}) };
            const { loaded, emitters } = await build(WORK, [sys]);
            loaded?.update(0.1);
            const p = births(emitters[0])[0];
            const before = [p.x - 5, p.y - 9, p.z, p.vx, p.vy, p.vz];
            emitters[0].data.spawn3 = { ...emitters[0].data.spawn3, lin: turned };
            loaded?.update(0.1);
            return { before, now: [p.x - 5, p.y - 9, p.z, p.vx, p.vy, p.vz] };
        };
        const kept = await moved(false);
        expect(kept.before[5]).toBeCloseTo(160, 9);
        expect(kept.before[2]).toBeGreaterThan(1);
        expect(kept.now[2]).toBeCloseTo(kept.before[2] + 16, 9);
        const spun = await moved(true);
        [spun.before[2] + 16, 0, 0, 160, 0, 0].forEach((v, i) => {
            expect(spun.now[i]).toBeCloseTo(v, 9);
        });
    });
});

describe("prewarmLife: a looping system pre-rolls its longest lifetime in the engine's fixed steps", () => {
    const FIXED = Math.fround(0.0333333);
    const warm = { ...quad, looping: true, prewarm: true, duration: 2, lifetime: { mode: "const", v: 0.5 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
    const stepped = async (sys: Sys, frames = 1) => {
        const { loaded, emitters } = await build(WORK, [sys]);
        const e = emitters[0];
        const steps: number[] = [];
        const inner = e.update.bind(e);
        e.update = (dt: number, ...rest: unknown[]) => {
            steps.push(dt);
            return inner(dt, ...rest);
        };
        for (let i = 0; i < frames; i++) loaded?.update(1 / 60);
        return { e, steps };
    };

    it("rolls prewarmSec, not one duration, from the clock that lands on a loop start, and only when the field is there", async () => {
        const { e, steps } = await stepped({ ...warm, prewarmSec: 0.5 });
        expect(steps).toEqual([1 / 60, ...Array(15).fill(FIXED)]);
        expect(e.time).toBeCloseTo(1.5 + 15 * FIXED + 1 / 60, 9);
        expect(e.owed).toBeUndefined();
        const old = await stepped(warm);
        expect(old.steps).toHaveLength(61);
        expect(old.e.time).toBeCloseTo(1 / 60, 9);
    });

    it("hands the steps to a system at another simulation speed in its own seconds", async () => {
        const { steps } = await stepped({ ...warm, prewarmSec: 0.5, simSpeed: 2 });
        expect(steps.slice(1)).toEqual(Array(15).fill(FIXED / 2));
    });

    it("owes the lifetime over the simulation speed and times it again, in single precision: five seconds at 0.58 come out just over five and open with a fifth of a second", async () => {
        for (const more of [{}, { ram: RAM }]) {
            const slow = await stepped({ ...warm, ...more, duration: 3, lifetime: { mode: "const", v: 5 }, prewarmSec: 5, simSpeed: 0.58 });
            expect(!!slow.e.particles).toBe("ram" in more);
            expect(slow.steps[1]).toBe(Math.fround(0.2) / 0.58);
            expect(slow.steps.slice(2, 140).every((h) => h === FIXED / 0.58)).toBe(true);
            const even = await stepped({ ...warm, ...more, duration: 3, lifetime: { mode: "const", v: 5 }, prewarmSec: 5, simSpeed: 0.5 });
            expect(even.steps.slice(1, 140).every((h) => h === FIXED / 0.5)).toBe(true);
        }
    });

    it("steps what the fixed steps leave over after the first frame, in pieces no longer than that frame", async () => {
        const { e, steps } = await stepped({ ...warm, prewarmSec: 0.52 }, 2);
        const left = Math.fround(0.52) - 15 * FIXED;
        expect(steps.slice(0, 16)).toEqual([1 / 60, ...Array(15).fill(FIXED)]);
        expect(steps[16]).toBeCloseTo(1 / 60, 12);
        expect(steps[17]).toBeCloseTo(left - 1 / 60, 6);
        expect(steps.slice(18)).toEqual([1 / 60]);
        expect(e.owed).toBeUndefined();
        expect(e.time).toBeCloseTo(2 + 2 / 60, 5);
    });

    it("takes a second at a go while more than ten seconds are owed, keeps that step down to five, then the fixed step", async () => {
        const { steps } = await stepped({ ...warm, duration: 3, lifetime: { mode: "const", v: 12 }, prewarmSec: 12 });
        expect(steps.slice(1, 8)).toEqual(Array(7).fill(1));
        expect(steps.slice(8, 158).every((h) => h === FIXED)).toBe(true);
        expect(steps.length).toBeGreaterThanOrEqual(158);
        const short = await stepped({ ...warm, duration: 0.5, lifetime: { mode: "const", v: 7.1 }, prewarmSec: 7.1 });
        expect(short.steps.slice(1, 12)).toEqual(Array(11).fill(Math.fround(0.2)));
        expect(short.steps[12]).toBe(FIXED);
    });
});

const agesOf = (e: AnyE): number[] =>
    births(e)
        .map((p) => p.age as number)
        .sort((a, b) => a - b);

describe("a step's births stand across the step", () => {
    const stream = { ...quad, birthSpread: true, looping: true, duration: 5, emission: { enabled: true, rate: { mode: "const", v: 120 }, bursts: [] } };

    it("ages each continuous birth by (fraction + i) / amount of the step and moves it that long", async () => {
        const { loaded, emitters } = await build(WORK, [stream]);
        loaded?.update(1 / 32);
        const first = agesOf(emitters[0]);
        expect(first).toHaveLength(3);
        for (const [i, s] of [0.75, 1.75, 2.75].entries()) expect(first[i]).toBeCloseTo(s / 3.75 / 32, 12);
        for (const p of births(emitters[0])) expect(p.y - 9).toBeCloseTo(80 * p.age, 9);
        loaded?.update(1 / 64);
        const next = agesOf(emitters[0]);
        expect(next).toHaveLength(5);
        expect(next[0]).toBeCloseTo(0.625 / 1.875 / 64, 12);
        expect(next[1]).toBeCloseTo(1.625 / 1.875 / 64, 12);
        expect(next[2]).toBeCloseTo(first[0] + 1 / 64, 12);
    });

    it("puts a burst at the end of its step", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...quad, birthSpread: true }]);
        loaded?.update(0.1);
        const got = agesOf(emitters[0]);
        expect(got).toHaveLength(6);
        for (const a of got) expect(a).toBeCloseTo(1e-7, 15);
    });

    it("keeps a system without the field on the whole step", async () => {
        const { loaded, emitters } = await build(WORK, [without(stream, "birthSpread")]);
        loaded?.update(1 / 32);
        const got = agesOf(emitters[0]);
        expect(got.length).toBeGreaterThan(0);
        for (const a of got) expect(a).toBe(1 / 32);
    });

    it("stands a World emitter's births back along the path it moved in the step", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...stream, simulationSpace: "world" }]);
        loaded?.update(1 / 32);
        emitters[0].container.position.x += 32;
        loaded?.update(1 / 64);
        const fresh = births(emitters[0])
            .sort((a, b) => a.age - b.age)
            .slice(0, 2);
        expect(fresh[0].x).toBeCloseTo(5 - (32 * 0.625) / 1.875, 9);
        expect(fresh[1].x).toBeCloseTo(5 - (32 * 1.625) / 1.875, 9);
    });

    it("starts on the part of the step left after the delay", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...stream, delay: 1 / 64 }]);
        loaded?.update(1 / 32);
        const got = agesOf(emitters[0]);
        expect(got).toHaveLength(1);
        expect(got[0]).toBeCloseTo(0.875 / 1.875 / 64, 12);
    });

    it("reads a rate over distance curve on the system's clock", async () => {
        const rod = {
            mode: "curve",
            curve: [
                { t: 0, v: 0 },
                { t: 1, v: 1 },
            ],
        };
        const { loaded, emitters } = await build(WORK, [{ ...stream, simulationSpace: "world", distancePath: true, duration: 1, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: rod }]);
        loaded?.update(1 / 4);
        emitters[0].container.position.x += 16;
        loaded?.update(1 / 4);
        expect(births(emitters[0])).toHaveLength(8);
    });
});

describe("prewarmCoarse: a pre-roll's long steps spread their births too", () => {
    it("leaves no two births of a one-second step at one age", async () => {
        const warm = { ...quad, birthSpread: true, looping: true, prewarm: true, duration: 3, lifetime: { mode: "const", v: 12 }, prewarmSec: 12, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
        const { loaded, emitters } = await build(WORK, [warm]);
        loaded?.update(1 / 60);
        const got = agesOf(emitters[0]);
        expect(got.length).toBeGreaterThan(300);
        for (let i = 1; i < got.length; i++) {
            expect(got[i] - got[i - 1]).toBeGreaterThan(1 / 30 - 1e-4);
            expect(got[i] - got[i - 1]).toBeLessThan(1 / 30 + 1e-4);
        }
    });
});

describe("subEmitter: a Birth child emits from its parent's particles", () => {
    const once = (count: number) => ({ enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count }] });
    const rocket = { ...quad, birthSpread: true, looping: false, duration: 1, emission: once(1), subLinks: [{ childId: 7, probability: 1 }] };
    const spark = { ...quad, birthSpread: true, pos: [300, -40], looping: false, duration: 1, subId: 7, delay: 0.05, startSpeed: { mode: "const", v: 0 }, emission: once(3) };

    it("fires the child's burst its start delay after each particle's birth, at the particle's place, and never by itself", async () => {
        const { loaded, emitters } = await build(WORK, [rocket, spark]);
        for (let i = 0; i < 4; i++) {
            loaded?.update(1 / 64);
            expect(births(emitters[1])).toHaveLength(0);
        }
        loaded?.update(1 / 64);
        const got = births(emitters[1]);
        expect(got).toHaveLength(3);
        for (const p of got) {
            expect(p.x).toBeCloseTo(5, 9);
            expect(p.y).toBeCloseTo(9 + (80 * 4) / 64, 4);
            expect(p.age).toBeCloseTo(1 / 64, 6);
        }
        for (let i = 0; i < 80; i++) loaded?.update(1 / 64);
        expect(births(emitters[1])).toHaveLength(3);
    });

    it("settles every child of a particle with one emit draw", async () => {
        const links = [
            { childId: 7, probability: 0.75 },
            { childId: 8, probability: 0.5 },
        ];
        const { loaded, emitters } = await build(WORK, [{ ...rocket, subLinks: links }, spark, { ...spark, subId: 8 }]);
        loaded?.update(1 / 64);
        births(emitters[0])[0].kid.luck = 0.6;
        for (let i = 0; i < 6; i++) loaded?.update(1 / 64);
        expect(births(emitters[1])).toHaveLength(3);
        expect(births(emitters[2])).toHaveLength(0);
    });

    it("runs the child's rate over distance along the particle's path, each birth looking along the velocity", async () => {
        const trailing = {
            ...spark,
            delay: 0,
            rateOverDistance: { mode: "const", v: 0.5 },
            startSpeed: { mode: "const", v: 100 },
            emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
            spawn3: { ...S3, type: -1, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100] },
        };
        const { loaded, emitters } = await build(WORK, [rocket, trailing]);
        for (let i = 0; i < 16; i++) loaded?.update(1 / 64);
        const got = births(emitters[1]);
        expect(got).toHaveLength(9);
        for (const p of got) {
            expect(p.x).toBeCloseTo(5, 6);
            expect(p.vx).toBeCloseTo(0, 6);
            expect(p.vy).toBeCloseTo(100, 6);
            const along = (p.y - 100 * p.age - 9) / 2;
            expect(Math.abs(along - Math.round(along))).toBeLessThan(1e-6);
        }
    });

    it("steps the children through the parent's pre-roll", async () => {
        const fountain = { ...rocket, looping: true, prewarm: true, prewarmSec: 0.5, duration: 2, lifetime: { mode: "const", v: 0.5 }, emission: { enabled: true, rate: { mode: "const", v: 32 }, bursts: [] } };
        const { loaded, emitters } = await build(WORK, [fountain, { ...spark, delay: 0.25, emission: once(1) }]);
        loaded?.update(1 / 64);
        const got = agesOf(emitters[1]);
        expect(got.length).toBeGreaterThanOrEqual(7);
        expect(got.length).toBeLessThanOrEqual(9);
        expect(got[got.length - 1]).toBeGreaterThan(0.2);
    });

    it("bears nothing in a child while its parent still owes the child's subLife or more", async () => {
        const fixed = Math.fround(0.0333333);
        const owed: number[] = [];
        for (let left = Math.fround(0.5); left >= fixed; left = Math.fround(left - fixed)) owed.push(left);
        const fountain = { ...rocket, looping: true, prewarm: true, prewarmSec: 0.5, duration: 2, lifetime: { mode: "const", v: 0.5 }, emission: { enabled: true, rate: { mode: "const", v: 32 }, bursts: [] } };
        const kid = { ...spark, delay: 0.25, emission: once(1) };
        for (const parent of [fountain, { ...fountain, ram: RAM }]) {
            const stepsOf = async (subLife?: number): Promise<number[]> => {
                const { loaded, emitters } = await build(WORK, [parent, subLife === undefined ? kid : { ...kid, subLife }]);
                loaded?.update(1 / 64);
                return agesOf(emitters[1])
                    .map((age) => Math.round((age - 1 / 64) / fixed))
                    .filter((n) => n > 0)
                    .sort((a, b) => a - b);
            };
            const all = await stepsOf();
            expect(all).toEqual([1, 2, 3, 4, 5, 6, 7]);
            expect(await stepsOf(5)).toEqual(all);
            const kept = (cut: number): number[] => all.filter((n) => owed[owed.length - n] < cut);
            expect(kept(owed[12])).toEqual([1, 2]);
            expect(kept(owed[12] + 1e-9)).toEqual([1, 2, 3]);
            for (const cut of [owed[9], owed[12], owed[12] + 1e-9, fixed]) expect(await stepsOf(cut)).toEqual(kept(cut));
        }
    });

    it("keeps the pre-roll's leftover from the children, seats that frame's births before their step and counts the leftover into what the parent owes", async () => {
        const fixed = Math.fround(0.0333333);
        const fountain = { ...rocket, looping: true, prewarm: true, prewarmSec: 0.525, duration: 2, lifetime: { mode: "const", v: 0.5 }, emission: { enabled: true, rate: { mode: "const", v: 32 }, bursts: [] } };
        const kid = { ...spark, delay: 0.25, emission: once(1) };
        for (const parent of [fountain, { ...fountain, ram: RAM }]) {
            const { loaded, emitters } = await build(WORK, [parent, kid]);
            loaded?.update(1 / 128);
            const ages = agesOf(emitters[1]);
            const rolled = ages.filter((age) => age > 0.03).map((age) => (age - 1 / 128) / fixed);
            expect(rolled).toHaveLength(7);
            for (const n of rolled) expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-4);
            expect(ages.filter((age) => age <= 0.03)).toHaveLength(2);
            expect(emitters[1].waiting).toHaveLength(0);
            const young = async (subLife: number): Promise<number> => {
                const made = await build(WORK, [parent, { ...kid, subLife }]);
                made.loaded?.update(1 / 128);
                return agesOf(made.emitters[1]).length;
            };
            expect(await young(0.033)).toBe(2);
            expect(await young(0.03)).toBe(1);
            expect(await young(0.02)).toBe(1);
            expect(await young(0.002)).toBe(1);
            expect(await young(0.0015)).toBe(0);
            expect(await young(0.001)).toBe(0);
        }
    });
});

describe("rate over distance: counted ahead of the step, on a spacing of its own", () => {
    const shed = { ...quad, birthSpread: true, looping: true, duration: 5, simulationSpace: "world", emission: { enabled: true, rate: { mode: "const", v: 32 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.125 } };
    const rows = (e: AnyE): number[][] =>
        births(e)
            .map((p) => [p.age * 32, p.x, p.y])
            .sort((a, b) => Math.round(a[0] * 1e5) - Math.round(b[0] * 1e5) || a[1] - b[1]);

    it("gives the distance births their share of the step and then the whole step, the time births only their share", async () => {
        const { loaded, emitters } = await build(WORK, [shed]);
        loaded?.update(1 / 32);
        emitters[0].container.position.x += 16;
        loaded?.update(1 / 32);
        const got = rows(emitters[0]);
        expect(got.map((r) => r[0])).toHaveLength(4);
        expect(got[0][0]).toBeCloseTo(1e-6, 9);
        expect(got[1][0]).toBeCloseTo(1 + 1e-6, 9);
        expect(got[1][1]).toBeCloseTo(-11, 6);
        expect(got[2][0]).toBeCloseTo(1 + 1e-6, 9);
        expect(got[2][1]).toBeCloseTo(5, 3);
        expect(got[3][0]).toBeCloseTo(1.5, 9);
        expect(got[3][1]).toBeCloseTo(-3, 9);
        expect(got[3][2] - 9).toBeCloseTo((80 * 1.5) / 32, 9);
    });

    it("carries the distance count's remainder into the time count, each with its own spacing", async () => {
        const { loaded, emitters } = await build(WORK, [shed]);
        loaded?.update(1 / 32);
        emitters[0].container.position.x += 12;
        loaded?.update(1 / 32);
        const got = rows(emitters[0]);
        expect(got.map((r) => r[0])).toHaveLength(3);
        expect(got[0][0]).toBeCloseTo(0.5, 9);
        expect(got[1][0]).toBeCloseTo(1 + 1e-6, 9);
        expect(got[2][0]).toBeCloseTo(1 + 1 / 3, 9);
        expect(got[2][1]).toBeCloseTo(5 - 12 / 3, 9);
    });
});

describe("trailSizeLifetime: a trail vertex lives by the particle's size", () => {
    const trail = { mode: "perParticle", ratio: 1, lifetime: 0.5, minVertexDistance: 1, dieWithParticles: true, blend: "additive", sizeAffectsWidth: true, inheritParticleColor: true, textureMode: 0, widthOverTrail: 1 };
    const tailed = { ...quad, lifetime: { mode: "const", v: 4 }, trail };

    it("multiplies the trail lifetime by the start size in system units, and leaves it alone without the unit", async () => {
        const sized = await build(WORK, [{ ...tailed, trail: { ...trail, sizeLifetime: 100 } }]);
        sized.loaded?.update(0.01);
        const got = births(sized.emitters[0]);
        expect(got).toHaveLength(6);
        for (const p of got) expect(p.trailLife).toBeCloseTo((4 * 0.5 * p.size) / 100, 12);
        expect(new Set(got.map((p) => p.trailLife)).size).toBeGreaterThan(1);
        const plain = await build(WORK, [tailed]);
        plain.loaded?.update(0.01);
        for (const p of births(plain.emitters[0])) expect(p.trailLife).toBe(2);
    });

    it("draws a lifetime between two constants with a random of its own, not the particle's shared one", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...tailed, trail: { ...trail, lifetime: { mode: "range", min: 0, max: 1 } } }]);
        loaded?.update(0.01);
        const got = births(emitters[0]);
        expect(got).toHaveLength(6);
        for (const p of got) expect(p.trailLife / 4).toBeLessThan(1);
        expect(got.every((p) => Math.abs(p.trailLife / 4 - p.rand) > 1e-9)).toBe(true);
    });
});

describe("sort modes 1 and 4: the particle farthest along the camera's axis is drawn first", () => {
    const depths = [30, -5, 12, 0, 40, 7];

    it("orders a sprite system's particles by depth for Distance and Depth, and leaves birth order without the mode", async () => {
        for (const [mode, sorted] of [
            [1, true],
            [4, true],
            [undefined, false],
        ] as const) {
            const { loaded, emitters } = await build(WORK, [mode === undefined ? quad : { ...quad, sortMode: mode }]);
            loaded?.update(0.01);
            const live = births(emitters[0]);
            live.forEach((p, i) => {
                p.z = depths[i];
            });
            loaded?.update(0.01);
            const box = emitters[0].container;
            expect(box.sortableChildren).toBe(sorted);
            box.sortChildren();
            const drawn = box.children.map((s: AnyE) => live.find((p) => p.sprite === s)?.z).filter((z: number | undefined) => z !== undefined);
            expect(drawn).toEqual(sorted ? [40, 30, 12, 7, 0, -5] : depths);
        }
    });

    it("writes a Ram system's quads farthest first", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...ramQuad, sortMode: 1 }]);
        loaded?.update(0.01);
        const live = births(emitters[0]);
        live.forEach((p, i) => {
            p.z = depths[i];
            p.x = 1000 * depths[i];
        });
        loaded?.update(0.01);
        const pos = Array.from(emitters[0].posData as Float32Array);
        const per = pos.length / emitters[0].cap;
        const centres = live.map((_, q) => Math.round((pos[q * per] + pos[q * per + per / 2]) / 2000));
        expect(centres).toEqual([40, 30, 12, 7, 0, -5]);
    });
});

describe("colour draws: a Random Color start colour and Colour over Lifetime between two gradients", () => {
    const ramp = (from: number[], to: number[]) => [
        { t: 0, r: from[0], g: from[1], b: from[2], a: from[3] },
        { t: 1, r: to[0], g: to[1], b: to[2], a: to[3] },
    ];
    const white = { mode: "color", r: 1, g: 1, b: 1, a: 1 };

    it("reads the start gradient at each particle's own draw under the mark, and on the clock without it", async () => {
        const start = { mode: "gradient", stops: ramp([1, 0, 0, 1], [0, 0, 1, 1]) };
        const reds = async (c: Sys) => {
            const { loaded, emitters } = await build(WORK, [{ ...quad, startColor: c }]);
            loaded?.update(0.01);
            return births(emitters[0]).map((p) => p.startCol as { r: number; b: number });
        };
        const drawn = await reds({ ...start, pick: true });
        expect(new Set(drawn.map((c) => c.r.toFixed(9))).size).toBe(6);
        for (const c of drawn) expect(c.r + c.b).toBeCloseTo(1, 12);
        expect(new Set((await reds(start)).map((c) => c.r.toFixed(9))).size).toBe(1);
    });

    it("mixes the lower and the upper gradient by the particle's draw", async () => {
        const life = { mode: "gradient", stops: ramp([1, 1, 1, 1], [1, 1, 1, 1]), stopsMin: ramp([0, 0, 0, 1], [0, 0, 0, 1]) };
        const { loaded, emitters } = await build(WORK, [{ ...quad, blend: "normal", startColor: white, colorOverLife: life }]);
        loaded?.update(0.01);
        const got = births(emitters[0]);
        expect(got).toHaveLength(6);
        for (const p of got) expect((p.sprite.tint >> 16) & 255).toBe(Math.max(0, Math.min(255, Math.round(p.rand * 255))));
        expect(new Set(got.map((p) => p.sprite.tint)).size).toBeGreaterThan(1);
    });
});

describe("subEmitter: start values on the parent particle's clock, and a parent's later links", () => {
    const idle = { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] };
    const rocket = { ...quad, birthSpread: true, looping: false, duration: 1, lifetime: { mode: "const", v: 0.5 }, emission: { ...idle, bursts: [{ t: 0, count: 1 }] }, subLinks: [{ childId: 7, probability: 1 }] };
    const child = { ...quad, birthSpread: true, looping: false, duration: 2, subId: 7, startSpeed: { mode: "const", v: 0 }, emission: idle };
    const parentAge = (emitters: AnyE[]): number => births(emitters[0])[0]?.age ?? Number.NaN;

    it("reads a child's start curve at (parent age - delay) / parent lifetime, not on the child's own clock", async () => {
        const grown = {
            ...child,
            delay: 0.125,
            startSize: {
                mode: "curve",
                curve: [
                    { t: 0, v: 10 },
                    { t: 1, v: 110 },
                ],
            },
            emission: { ...idle, rate: { mode: "const", v: 64 } },
        };
        for (const sys of [grown, { ...grown, ram: RAM }]) {
            const { loaded, emitters } = await build(WORK, [rocket, sys]);
            const bornAt = new Map<AnyE, number>();
            for (let i = 0; i < 24; i++) {
                loaded?.update(1 / 64);
                for (const p of births(emitters[1])) if (!bornAt.has(p)) bornAt.set(p, parentAge(emitters));
            }
            expect(bornAt.size).toBeGreaterThan(10);
            for (const [p, age] of bornAt) expect(p.size).toBeCloseTo(10 + 100 * ((age - 0.125) / 0.5), 6);
        }
    });

    it("rebuilds the remainder of a link that carries subTally from the clock, and keeps a stored one without it", async () => {
        const steady = { ...child, emission: { ...idle, rate: { mode: "const", v: 40 } } };
        const links = [7, 8, 9].map((childId) => ({ childId, probability: 1 }));
        const steps = [1 / 64, 1 / 100, 1 / 64, 1 / 50, 1 / 64, 1 / 128, 1 / 64, 1 / 80];
        const { loaded, emitters } = await build(WORK, [{ ...rocket, subLinks: links }, steady, { ...steady, subId: 8 }, { ...steady, subId: 9, subTally: [40, 0] }]);
        loaded?.update(1e-6);
        let [stored, then, rebuilt] = [0, parentAge(emitters), 0];
        const seen: number[][] = [];
        for (const h of steps) {
            loaded?.update(h);
            const now = parentAge(emitters);
            const amount = 40 * (now - then);
            stored += amount;
            rebuilt += Math.floor(now * 40 - Math.floor(now * 40) + amount);
            then = now;
            expect(births(emitters[1])).toHaveLength(Math.floor(stored + 1e-9));
            expect(births(emitters[2])).toHaveLength(Math.floor(stored + 1e-9));
            expect(births(emitters[3])).toHaveLength(rebuilt);
            seen.push([Math.floor(stored + 1e-9), rebuilt]);
        }
        expect(seen.filter(([kept, anew]) => kept !== anew).length).toBeGreaterThan(2);
    });
});

describe("particleTrack: a clip-driven system pre-rolls on the values it woke with", () => {
    it("asks for them before the pre-roll and for the clip's after it, and steps the pre-roll at the speed it then has", async () => {
        const warm = { ...quad, looping: true, prewarm: true, prewarmSec: 0.5, duration: 2, lifetime: { mode: "const", v: 0.5 }, startSize: { mode: "const", v: 30 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
        for (const sys of [warm, { ...warm, ram: RAM }, { ...warm, emitLaw: true }, { ...warm, ram: RAM, emitLaw: true }]) {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0];
            const asked: boolean[] = [];
            e.data.storyPose = (waking: boolean) => {
                asked.push(waking);
                e.data.startSize = { mode: "const", v: waking ? 10 : 30 };
                e.data.simSpeed = waking ? 1 : 2;
            };
            const steps: number[] = [];
            const inner = e.update.bind(e);
            e.update = (dt: number, ...rest: unknown[]) => {
                steps.push(dt);
                return inner(dt, ...rest);
            };
            e.data.simSpeed = 2;
            loaded?.update(1 / 60);
            expect(asked).toEqual([true, false]);
            expect(steps.slice(1, 16)).toEqual(Array(15).fill(Math.fround(0.0333333)));
            expect(steps).toHaveLength("emitLaw" in sys ? 17 : 16);
            const sizes = births(e).map((p) => [p.size, p.age]);
            expect(sizes.filter(([size]) => size === 10).length).toBeGreaterThan(10);
            for (const [size, age] of sizes) expect(size === 10 || (size === 30 && age <= 1 / 30)).toBe(true);
        }
    });
});

describe("coneShapeScale: a flat cone under a scaled shape", () => {
    const cone3d = {
        angleDeg: 30,
        radius: 10,
        radiusThickness: 1,
        arcDeg: 360,
        length: 100,
        emitFrom: "volume",
        randomDirection: 0,
        spherize: 0,
        disc: [
            [1, 0],
            [0, 0.5],
        ],
        axes: [
            [1, 0, 0],
            [0, 1, 0],
        ],
        origin: [0, 0],
    };
    const one = { ...quad, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
    async function born(scale3?: number[]) {
        const { loaded, emitters } = await build(WORK, [{ ...one, shape: { type: "cone", radius: 10, arcDeg: 360, radiusThickness: 1, angleDeg: 30, cone3d: scale3 ? { ...cone3d, scale3 } : cone3d } }]);
        const spy = tape([0.25]);
        try {
            loaded?.update(1e-6);
        } finally {
            spy.mockRestore();
        }
        const p = births(emitters[0])[0];
        return { reach: Math.hypot(p.x - p.vx * p.age - 5, p.y - p.vy * p.age - 9), speed: Math.hypot(p.vx, p.vy) };
    }
    const tilt = Math.atan(0.5 * Math.tan(rad(30)));

    it("scales the point along the cone and the direction by the shape's scale, the direction normalised again", async () => {
        const p = await born([1, 0.5, 4]);
        const along = 25 * Math.tan(tilt);
        expect(p.reach).toBeCloseTo(2.5 + along * 0.5, 5);
        expect(p.speed).toBeCloseTo((80 * Math.sin(tilt) * 0.5) / Math.hypot(Math.sin(tilt) * 0.5, Math.cos(tilt) * 4), 5);
    });

    it("leaves a cone that carries no scale as it was", async () => {
        const p = await born();
        expect(p.reach).toBeCloseTo(2.5 + 25 * Math.tan(tilt), 5);
        expect(p.speed).toBeCloseTo(80 * Math.sin(tilt), 5);
    });
});

describe("rate over distance under a simulation speed", () => {
    const shed = { ...quad, birthSpread: true, looping: true, duration: 5, simulationSpace: "world", emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.125 } };
    async function shedOver(simSpeed: number) {
        const { loaded, emitters } = await build(WORK, [{ ...shed, simSpeed }]);
        loaded?.update(1 / 32);
        emitters[0].container.position.x += 16;
        loaded?.update(1 / 32);
        return births(emitters[0]).length;
    }

    it("counts rate x travel x speed: Unity measures the emitter's velocity over the frame and counts over the scaled step", async () => {
        expect(await shedOver(1)).toBe(2);
        expect(await shedOver(2)).toBe(4);
        expect(await shedOver(0.5)).toBe(1);
    });
});

describe("trailJoints: a particle trail is Unity's own strip", () => {
    type Fix = Record<string, never> & {
        kind: string;
        cam: number[];
        tex: number;
        now: number;
        life: number;
        size: number;
        width: number[];
        rand: number;
        inherit: number;
        own: number[];
        lifeCol: number[];
        trailCol: number[];
        head: number[];
        ring: number[][];
        strip: number[][];
        col: number[][];
        ribbons: number;
        full: number;
        parts: { x: number; y: number; z: number; size: number; age: number; life: number }[];
        strips: number[][][];
        min: number;
        frames: (number | boolean)[][];
        counts: number[];
    };
    const cases = FIX as unknown as Fix[];
    const J = { width: 100, size: 1, min: 0, cam: 10000, unit: 100 };
    const rgba = (c: number[]) => ({ r: c[0] / 255, g: c[1] / 255, b: c[2] / 255, a: c[3] / 255 });
    const wide = (w: number[], rand: number) => (w[0] === 0 ? w[2] : w[1] + rand * (w[2] - w[1]));
    const tintTrail = { mode: "ribbon", ribbonCount: 1, ratio: 1, lifetime: 1, minVertexDistance: 20, dieWithParticles: true, blend: "additive", sizeAffectsWidth: true, inheritParticleColor: false, textureMode: 0, tint: [1, 1, 1, 1], tex: 0 };
    const mover = { ...quad, lifetime: { mode: "const", v: 0.5 }, startSize: { mode: "const", v: 30 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] } };

    it("lists the feature and leaves the strip's unplayed switches held", () => {
        expect(WORK.STORY_FEATURES).toContain("trailJoints");
        for (const f of ["trailSize3D", "trailLighting", "ribbonSplit", "ribbonSortTies", "trailWorldOutlive", "trailTintState", "trailOwnState"]) expect(WORK.STORY_FEATURES).not.toContain(f);
    });

    it("puts both vertices of every point where the engine's trail job puts them, with its U", () => {
        let [worst, worstU, points] = [0, 0, 0];
        for (const c of cases.filter((c) => c.kind === "particle")) {
            const hist = [...c.ring].reverse().flatMap((q) => [q[0], q[1], q[3]]);
            const zs = [...c.ring].reverse().map((q) => q[2]);
            const n = WORK.jointLine(hist, zs, c.head, c.now, c.life);
            expect(n).toBe(c.ring.length + 1);
            const w = c.size * 100;
            expect(
                WORK.jointStrip(
                    n,
                    J,
                    [c.cam[0], c.cam[1], 10000],
                    2 * w,
                    c.tex,
                    () => wide(c.width, c.rand) * w * 0.5,
                    () => [1, 1, 1, 1],
                ),
            ).toBe(true);
            c.strip.forEach((v, k) => {
                for (let i = 0; i < 4; i++) worst = Math.max(worst, Math.abs(WORK.J.pos[k * 4 + i] - v[i]));
                worstU = Math.max(worstU, Math.abs(WORK.J.u[k] - v[4]) / Math.max(1, Math.abs(v[4])));
                points++;
            });
        }
        expect(points).toBe(106);
        expect(worst).toBeLessThan(0.02);
        expect(worstU).toBeLessThan(1e-4);
    });

    it("multiplies the colours in bytes as the engine does: (trail colour over life + 1) x particle colour >> 8, then (that + 1) x colour over trail >> 8", () => {
        for (const c of cases.filter((c) => c.kind === "particle")) {
            const trail = { inheritParticleColor: !!c.inherit, colorOverLifetime: { mode: "color", ...rgba(c.lifeCol) }, colorOverTrail: { mode: "color", ...rgba(c.trailCol) } };
            const got = WORK.jointTint(trail as never, 0.3, 0.5, rgba(c.own))(0.4).map((v) => Math.round(v * 255));
            expect(got).toEqual(c.col[0]);
        }
    });

    it("lays a point once an engine frame past the minimum distance in three dimensions, the first always, and drops the old ones as the engine's update does", () => {
        for (const c of cases.filter((c) => c.kind === "lay")) {
            const [hist, zs, last]: number[][] = [[], [], []];
            c.frames.forEach((f, i) => {
                const [x, y, z, age, dead] = f as [number, number, number, number, boolean];
                if (dead) WORK.jointLine(hist, zs, [x, y, z], age, c.life);
                else WORK.layJoint(hist, zs, last, x, y, z, age, c.min, 1 / 60, c.life);
                expect([i, zs.length]).toEqual([i, c.counts[i]]);
            });
        }
        const c = cases.filter((c) => c.kind === "lay")[1];
        const [hist, zs, last]: number[][] = [[], [], []];
        for (const f of c.frames.slice(0, 20)) WORK.layJoint(hist, zs, last, f[0] as number, f[1] as number, f[2] as number, f[3] as number, c.min, 1 / 60, 1e9);
        expect(zs.length).toBeGreaterThan(3);
        for (let i = 1; i < zs.length; i++) expect(Math.hypot(hist[i * 3] - hist[(i - 1) * 3], hist[i * 3 + 1] - hist[(i - 1) * 3 + 1], zs[i] - zs[i - 1])).toBeGreaterThan(c.min);
    });

    it("lays the frames a tick spans, each between the two ticks, at the engine's frame step", () => {
        const [hist, zs, last]: number[][] = [[], [], []];
        WORK.layJoint(hist, zs, last, 0, 0, 0, 0.01, 0, 0.003, 9);
        WORK.layJoint(hist, zs, last, 90, 0, 9, 0.019, 0, 0.003, 9);
        expect(zs.length).toBe(4);
        expect(hist[2]).toBeCloseTo(0.019, 9);
        expect(hist[0]).toBeCloseTo(90, 6);
        expect(hist[3]).toBeCloseTo(60, 6);
        expect(zs[2]).toBeCloseTo(3, 6);
        const [h2, z2, l2]: number[][] = [[], [], []];
        for (let i = 0; i < 8; i++) WORK.layJoint(h2, z2, l2, Math.min(i, 5) * 3.7, 0, 0, i / 60, 0, 1 / 60, 9);
        expect(z2.length).toBe(6);
    });

    it("measures the minimum distance in the points' own units through the px matrix", () => {
        const inv = [0.01, 0, 0, 0, 0.08, 0, 0, 0, 0.01];
        const [hist, zs, last]: number[][] = [[], [], []];
        WORK.layJoint(hist, zs, last, 0, 0, 0, 0, 1, 1, 99, inv);
        WORK.layJoint(hist, zs, last, 60, 0, 0, 1, 1, 1, 99, inv);
        expect(zs.length).toBe(1);
        WORK.layJoint(hist, zs, last, 60, 13, 0, 2, 1, 1, 99, inv);
        expect(zs.length).toBe(2);
        expect(hist.slice(0, 3)).toEqual([60, 13, 2]);
    });

    it("lays a point every engine frame of real time: a system at half speed lays twice as often on its own clock", async () => {
        const trail = { ...tintTrail, mode: "perParticle", lifetime: 8, minVertexDistance: 0, joints: J };
        const counts: number[] = [];
        for (const simSpeed of [1, 0.5]) {
            const { loaded, emitters } = await build(WORK, [{ ...mover, lifetime: { mode: "const", v: 6 }, simSpeed, trail }]);
            for (let i = 0; i < 40; i++) loaded?.update(1 / 60);
            counts.push(births(emitters[0])[0].histZ.length);
        }
        expect(Math.abs(counts[0] - 40)).toBeLessThanOrEqual(1);
        expect(Math.abs(counts[1] - 40)).toBeLessThanOrEqual(1);
    });

    it("threads a ribbon through the particles oldest first, equal ages in their own order, and matches the engine's strip", async () => {
        let [worst, points] = [0, 0];
        for (const c of cases.filter((c) => c.kind === "ribbon")) {
            const trail = { ...tintTrail, ribbonCount: c.ribbons, textureMode: c.tex, widthOverTrail: c.width[2], joints: { ...J, full: c.full } };
            const { emitters } = await build(WORK, [{ ...mover, trail }]);
            const ribbon = emitters[0].ribbon as AnyE;
            ribbon.joints(
                c.parts.map((p) => WORK.ribbonPoint({ x: p.x, y: p.y, age: p.age, life: p.life, rand: 0.5 }, p.z, p.size, { r: 1, g: 1, b: 1, a: 1 })),
                [c.cam[0], c.cam[1], 10000],
            );
            c.strips.forEach((strip, r) => {
                expect(ribbon.meshes[r].visible).toBe(strip.length >= 2);
                strip.forEach((v, k) => {
                    for (let i = 0; i < 4; i++) worst = Math.max(worst, Math.abs(ribbon.pos[r][k * 4 + i] - v[i]));
                    expect(ribbon.uv[r][k * 4]).toBeCloseTo(v[4], 3);
                    expect([ribbon.uv[r][k * 4 + 1], ribbon.uv[r][k * 4 + 3]]).toEqual([0, 1]);
                    points++;
                });
            });
        }
        expect(points).toBe(72);
        expect(worst).toBeLessThan(0.02);
    });

    it("shares its side and miter routine with the TrailRenderer port", () => {
        const next = seeded(86);
        for (let c = 0; c < 40; c++) {
            const P: number[][] = [];
            let at = [next() * 6 - 3, next() * 6 - 3, -100];
            for (let i = 0; i < 2 + Math.floor(next() * 10); i++) {
                at = [at[0] + (next() - 0.5) * (c % 3 ? 1 : 0.05), at[1] + (next() - 0.5), at[2] + (c % 2 ? next() - 0.5 : 0)];
                P.push(at);
            }
            expect(WORK.jointSides(P, 0.4)).toEqual(trailSides(P, 0.4));
        }
    });

    it("draws each live particle's rope from its own points, grows a rope past its first length, and keeps a rope without the field as it was", async () => {
        const trail = { ...tintTrail, mode: "perParticle", lifetime: 8, minVertexDistance: 0 };
        const joined = await build(WORK, [{ ...mover, lifetime: { mode: "const", v: 6 }, gravity: { mode: "const", v: 40 }, trail: { ...trail, joints: J } }]);
        const plain = await build(WORK, [{ ...mover, lifetime: { mode: "const", v: 6 }, trail }]);
        for (let i = 0; i < 150; i++) {
            joined.loaded?.update(1 / 60);
            plain.loaded?.update(1 / 60);
        }
        const p = births(joined.emitters[0])[0];
        expect(p.histZ.length).toBeGreaterThan(120);
        const pts = p.rope.geometry.points.length;
        expect(pts).toBeGreaterThan(p.histZ.length);
        const n = WORK.jointLine(p.hist, p.histZ, [p.x, p.y, p.z ?? 0], p.age, p.trailLife);
        expect(
            WORK.jointStrip(
                n,
                J,
                null,
                2 * 30 * 100,
                0,
                () => 1500,
                () => [1, 1, 1, 1],
            ),
        ).toBe(true);
        const v = buf(p.rope.geometry, "aVertexPosition");
        expect(v.length).toBe(pts * 4);
        for (let i = 0; i < n * 4; i++) expect(v[i]).toBeCloseTo(WORK.J.pos[i], 3);
        expect(v.slice(-4)).toEqual(v.slice((n - 1) * 4, n * 4));
        expect(buf(p.rope.geometry, "aUV").length).toBe(pts * 4);
        const q = births(plain.emitters[0])[0];
        expect(q.histZ).toBeUndefined();
        expect(q.rope.geometry.points.length).toBe(97);
    });

    it("measures a particle's short segments against twice its own width", async () => {
        const joints = { ...J, size: 30, min: 40 };
        const trail = { ...tintTrail, mode: "perParticle", lifetime: 8, minVertexDistance: 40, joints };
        const { loaded, emitters } = await build(WORK, [{ ...mover, lifetime: { mode: "const", v: 6 }, trail }]);
        loaded?.update(1 / 60);
        const p = births(emitters[0])[0];
        for (let i = 0; i < 100; i++) {
            [p.vx, p.vy] = [p.vx * Math.cos(0.02) - p.vy * Math.sin(0.02), p.vx * Math.sin(0.02) + p.vy * Math.cos(0.02)];
            loaded?.update(1 / 60);
        }
        const v = buf(p.rope.geometry, "aVertexPosition");
        const n = WORK.jointLine(p.hist, p.histZ, [p.x, p.y, p.z ?? 0], p.age, p.trailLife);
        expect(n).toBeGreaterThan(3);
        const strip = (full: number) => {
            WORK.jointStrip(
                n,
                joints,
                null,
                full,
                0,
                () => 50,
                () => [1, 1, 1, 1],
            );
            return Array.from(WORK.J.pos.slice(0, n * 4));
        };
        const [blended, plain] = [strip(200), strip(0)];
        expect(Math.max(...blended.map((x, i) => Math.abs(x - plain[i])))).toBeGreaterThan(0.5);
        blended.forEach((x, i) => {
            expect(v[i]).toBeCloseTo(x, 3);
        });
    });

    it("keeps a dead particle's rope with its head where the particle stopped until the last point has outlived, when the trail does not die with it", async () => {
        const trail = { ...tintTrail, mode: "perParticle", lifetime: 0.5, minVertexDistance: 5, dieWithParticles: false, joints: { ...J, min: 5 } };
        const { loaded, emitters } = await build(WORK, [{ ...mover, trail }]);
        const e = emitters[0];
        for (let i = 0; i < 29; i++) loaded?.update(1 / 60);
        const p = births(e)[0];
        const [x, y, rope] = [p.x, p.y, p.rope];
        loaded?.update(2 / 60);
        expect(e.afterTrails).toHaveLength(3);
        const after = e.afterTrails.find((o: AnyE) => o.rope === rope);
        expect(after.joint.head.slice(0, 2)).toEqual([x, y]);
        const laid = after.joint.zs.length;
        for (let i = 0; i < 10; i++) loaded?.update(1 / 60);
        expect(e.afterTrails).toHaveLength(3);
        expect(after.joint.zs.length).toBeLessThan(laid);
        const v = buf(rope.geometry, "aVertexPosition");
        expect((v[0] + v[2]) / 2).toBeCloseTo(x, 4);
        expect((v[1] + v[3]) / 2).toBeCloseTo(-y, 4);
        for (let i = 0; i < 12; i++) loaded?.update(1 / 60);
        expect(e.afterTrails).toHaveLength(0);
    });

    it("spends the same random draws with and without the field", async () => {
        const trail = { ...tintTrail, mode: "perParticle", minVertexDistance: 5 };
        const a = await run(WORK, [{ ...mover, looping: true, emission: { enabled: true, rate: { mode: "const", v: 20 }, bursts: [] }, trail }], 30);
        const b = await run(WORK, [{ ...mover, looping: true, emission: { enabled: true, rate: { mode: "const", v: 20 }, bursts: [] }, trail: { ...trail, joints: { ...J, min: 5 } } }], 30);
        expect(a.drawsAt).toEqual(b.drawsAt);
    });
});

describe("rate over distance under a simulation speed, through the Ram program", () => {
    const shed = { ...ramQuad, birthSpread: true, looping: true, duration: 5, simulationSpace: "world", emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] }, rateOverDistance: { mode: "const", v: 0.125 } };
    async function shedOver(simSpeed: number) {
        const { loaded, emitters } = await build(WORK, [{ ...shed, simSpeed }]);
        expect(emitters[0].particles).toBeDefined();
        loaded?.update(1 / 32);
        emitters[0].container.position.x += 16;
        loaded?.update(1 / 32);
        return births(emitters[0]).length;
    }

    it("counts rate x travel x speed in the Ram emitter too", async () => {
        expect(await shedOver(1)).toBe(2);
        expect(await shedOver(2)).toBe(4);
        expect(await shedOver(0.5)).toBe(1);
    });
});

describe("arrayOrder: Unity's particle array, its single-precision ages and its sorters", () => {
    const words = (k: number[]) => new Float32Array(new Uint32Array(k).buffer);
    const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);
    const twoBursts = (mode: number) => ({
        ...quad,
        sortMode: mode,
        arrayOrder: 0.3,
        emission: {
            enabled: true,
            rate: { mode: "const", v: 0 },
            bursts: [
                { t: 0, count: 5 },
                { t: 0.1, count: 6 },
            ],
        },
    });
    const drawn = (e: AnyE): number[] => {
        e.container.sortChildren();
        return e.container.children.map((s: AnyE) => e.pool.findIndex((p: AnyE) => p.sprite === s && s.visible)).filter((i: number) => i >= 0);
    };
    const quads = (e: AnyE, n: number): number[] => {
        const pos = Array.from(e.posData as Float32Array);
        const per = pos.length / e.cap;
        return range(n).map((q) => Math.round((pos[q * per] + pos[q * per + per / 2]) / 2000));
    };

    it("lists the feature and leaves the combinations no effect plays held", () => {
        expect(WORK.STORY_FEATURES).toContain("arrayOrder");
        for (const f of ["arrayChild", "arrayOutlive", "arrayRing"]) expect(WORK.STORY_FEATURES).not.toContain(f);
    });

    it("sorts as the engine's sorters do through the insertion, quicksort, median of nine and heap branches, equal keys included", () => {
        for (const c of ARR.sort) expect(WORK.unitySort(words(c.keys), c.keys.length, c.down)).toEqual(c.order);
        for (const c of ARR.ribbon) expect(WORK.unitySort(words(c.keys), c.keys.length, true)).toEqual(c.order);
        expect(ARR.sort.filter((c) => "heap" in c && c.heap).length).toBe(2);
        expect(ARR.sort.some((c) => c.keys.length > 65)).toBe(true);
    });

    it("kills as the engine's pass does: four at a time, a group's dead from its top down, each replaced by the last particle", () => {
        for (const c of ARR.kill) {
            const a = range(c.n);
            WORK.arrayKill(a, (i) => c.dead.includes(i));
            expect(a).toEqual(c.order);
        }
    });

    it("emits as the engine does: written from the next multiple of four, the last newborn moved down into the gap", () => {
        for (const c of ARR.emit) {
            const a = range(c.live);
            WORK.arrayEmit(a, range("cap" in c ? Math.max(0, Math.min(c.born, (c.cap as number) - c.live)) : c.born, 1000));
            expect(a).toEqual(c.order);
        }
        expect(ARR.emit.find((c) => c.live === 5 && c.born === 6 && !("cap" in c))?.order.slice(5)).toEqual([1003, 1004, 1005, 1000, 1001, 1002]);
    });

    it("stores the inverse lifetime as the estimate refined twice and ages by the engine's single-precision step", () => {
        for (const c of ARR.recip) expect(WORK.unityRecip(c.life)).toBe(c.inv);
        expect(ARR.recip.some((c) => c.inv !== Math.fround(1 / c.life))).toBe(true);
        for (const c of ARR.age) {
            const pct = c.inv.map(() => 0);
            c.dt.forEach((dt, f) => {
                c.inv.forEach((inv, i) => {
                    pct[i] = WORK.unityAge(pct[i], dt, inv);
                });
                expect(pct).toEqual(c.pct[f]);
            });
        }
        expect(WORK.unityAge(99.99, 1, 1)).toBe(100 + 2 ** -17);
        expect(WORK.unityAge(100 + 2 ** -17, 1, 1)).toBe(100 + 2 ** -17);
        expect(WORK.unityAge(150, 1, 1)).toBe(150);
    });

    it("keys Distance and Depth by the depth past the near plane and the two age modes by the remaining lifetime, bit for bit", () => {
        for (const c of ARR.depth) {
            const sys = { sortMode: 1, arrayOrder: c.near, depth: { cam: c.plane, unit: 1 } } as unknown as Parameters<typeof WORK.seatKey>[0];
            const keys = Float32Array.from(c.z, (z) => WORK.seatKey(sys, { z, life: 1 }));
            expect(Array.from(keys, bits)).toEqual(c.keys);
            expect(WORK.unitySort(keys, keys.length, true)).toEqual(c.order);
        }
        expect(ARR.depth.some((c) => c.keys.filter((k) => k === bits(-1e-6)).length === 3)).toBe(true);
        const wide = { sortMode: 1, arrayOrder: 0.3, depth: { cam: 30000, unit: 300 } } as unknown as Parameters<typeof WORK.seatKey>[0];
        expect(WORK.seatKey(wide, { z: 316, life: 1 })).toBe(-100.75332641601562);
        for (const c of ARR.byAge) {
            const sys = { sortMode: c.mode } as unknown as Parameters<typeof WORK.seatKey>[0];
            const keys = Float32Array.from(c.pct, (pct, i) => WORK.seatKey(sys, { pct, inv: c.inv[i], life: 1 }));
            expect(Array.from(keys, bits)).toEqual(c.keys);
            expect(WORK.unitySort(keys, keys.length, c.mode !== 3)).toEqual(c.order);
        }
    });

    it("draws the age modes by remaining lifetime with equal keys in array order, and by birth without the field", async () => {
        for (const [mode, want] of [
            [3, [0, 1, 2, 3, 4, 8, 9, 10, 5, 6, 7]],
            [2, [8, 9, 10, 5, 6, 7, 0, 1, 2, 3, 4]],
        ] as const) {
            const { loaded, emitters } = await build(WORK, [twoBursts(mode)]);
            for (let i = 0; i < 12; i++) loaded?.update(0.01);
            expect(drawn(emitters[0])).toEqual(want);
            let pct = 0;
            for (let i = 0; i < 12; i++) pct = WORK.unityAge(pct, 0.01, WORK.unityRecip(50));
            expect(emitters[0].pool[0].pct).toBe(pct);
        }
        const ram = await build(WORK, [{ ...twoBursts(2), ram: RAM }]);
        for (let i = 0; i < 12; i++) ram.loaded?.update(0.01);
        births(ram.emitters[0]).forEach((p, i) => {
            p.x = 1000 * i;
            p.vx = 0;
        });
        ram.loaded?.update(0.01);
        expect(quads(ram.emitters[0], 11)).toEqual([8, 9, 10, 5, 6, 7, 0, 1, 2, 3, 4]);
        const plain = await build(WORK, [without(twoBursts(3), "arrayOrder")]);
        for (let i = 0; i < 12; i++) plain.loaded?.update(0.01);
        expect(drawn(plain.emitters[0])).toEqual(range(11));
        expect(plain.emitters[0].pool[0].pct).toBeUndefined();
    });

    it("orders particles of unequal lifetimes by what each has left, youngest in front last", async () => {
        const lives = [3, 1, 2, 5, 4, 6];
        const { loaded, emitters } = await build(WORK, [{ ...quad, sortMode: 3, arrayOrder: 0.3 }]);
        loaded?.update(0.01);
        births(emitters[0]).forEach((p, i) => {
            p.inv = WORK.unityRecip(lives[i]);
        });
        loaded?.update(0.01);
        expect(drawn(emitters[0])).toEqual([1, 2, 0, 4, 3, 5]);
    });

    it("leaves a kill's swaps in the draw order of equal depths, in both emitter classes", async () => {
        const eight = { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 8 }] };
        const sprite = await build(WORK, [{ ...quad, sortMode: 1, arrayOrder: 0.3, emission: eight }]);
        sprite.loaded?.update(0.01);
        for (const i of [1, 2]) sprite.emitters[0].pool[i].pct = 100.5;
        sprite.loaded?.update(0.01);
        expect(drawn(sprite.emitters[0])).toEqual([0, 6, 7, 3, 4, 5]);
        const ram = await build(WORK, [{ ...ramQuad, sortMode: 1, arrayOrder: 0.3, emission: eight }]);
        ram.loaded?.update(0.01);
        births(ram.emitters[0]).forEach((p, i) => {
            p.x = 1000 * i;
            p.vx = 0;
            if (i === 1 || i === 2) p.pct = 100.5;
        });
        ram.loaded?.update(0.01);
        expect(quads(ram.emitters[0], 6)).toEqual([0, 6, 7, 3, 4, 5]);
    });

    it("kills a particle once its single-precision percent is over 100, which for some lifetimes on the 60 Hz grid is not the frame its age reaches its lifetime", async () => {
        const one = { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] };
        for (const sys of [quad, ramQuad]) {
            const frames = async (k: number, more: Sys) => {
                const { loaded, emitters } = await build(WORK, [{ ...sys, looping: false, duration: 5, lifetime: { mode: "const", v: k / 60 }, emission: one, ...more }]);
                const seen: number[] = [];
                for (let i = 0; i < 60; i++) {
                    loaded?.update(1 / 60);
                    for (const p of births(emitters[0])) seen.push(p.pct ?? -1);
                }
                return seen;
            };
            let apart = 0;
            for (let k = 6; k < 40; k++) {
                const seen = await frames(k, { sortMode: 3, arrayOrder: 0.3 });
                let [pct, want] = [seen[0], 1];
                for (;;) {
                    pct = WORK.unityAge(pct, 1 / 60, WORK.unityRecip(k / 60));
                    if (pct > 100) break;
                    want++;
                }
                expect([k, seen.length]).toEqual([k, want]);
                expect(seen[seen.length - 1]).toBeLessThanOrEqual(100);
                if ((await frames(k, { sortMode: 3 })).length !== want) apart++;
            }
            expect(apart).toBeGreaterThan(0);
        }
    });

    it("threads a ribbon by the engine's sorter over the array with the carried age as key", async () => {
        const trail = { mode: "ribbon", ribbonCount: 1, ratio: 1, lifetime: 1, minVertexDistance: 20, dieWithParticles: true, blend: "additive", sizeAffectsWidth: true, inheritParticleColor: false, textureMode: 0, tint: [1, 1, 1, 1], tex: 0, joints: { width: 100, size: 1, min: 0, cam: 10000, unit: 100, full: 0 } };
        const { emitters } = await build(WORK, [{ ...quad, trail }]);
        const ribbon = emitters[0].ribbon as AnyE;
        for (const c of ARR.ribbon) {
            const key = c.keys.map((k) => words([k])[0]);
            ribbon.joints(
                key.map((pct, i) => WORK.ribbonPoint({ x: 100 * i, y: 0, age: 1, life: 2, rand: 0.5, pct, inv: 1 }, 0, 1e-4, { r: 1, g: 1, b: 1, a: 1 })),
                [0, 0, 10000],
                true,
            );
            expect(range(c.keys.length).map((k) => Math.round(ribbon.pos[0][k * 4] / 100))).toEqual(c.order);
        }
        expect(WORK.ribbonPoint({ x: 0, y: 0, age: 1, life: 0.3, rand: 0, pct: 37.5, inv: WORK.unityRecip(0.3) }, 0, 1, { r: 1, g: 1, b: 1, a: 1 }).key).toBe(Math.fround(37.5 / WORK.unityRecip(0.3)));
    });

    it("spends the same random draws with and without the field", async () => {
        for (const sys of [quad, ramQuad]) {
            const looped = { ...sys, sortMode: 3, lifetime: { mode: "range", min: 0.2, max: 0.6 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
            const a = await run(WORK, [looped], 40);
            const b = await run(WORK, [{ ...looped, arrayOrder: 0.3 }], 40);
            expect(a.drawsAt).toEqual(b.drawsAt);
            expect(births(b.emitters[0]).length).toBe(births(a.emitters[0]).length);
            expect((b.emitters[0].seats as AnyE).live.length).toBe(births(b.emitters[0]).length);
        }
    });
});

describe("trailJoints: each point's own width and colour, and what the two emitters hand the strip", () => {
    type Band = { cam: number[]; tex: number; sizeWidth: number; scale: number; width: Sys; inherit: number; lifeKeys: Sys; bandKeys: Sys };
    type Strip = Band & { now: number; life: number; size: number; rand: number; own: number[]; lf: number; head: number[]; ring: number[][]; strip: number[][]; col: number[][] };
    type Part = { x: number; y: number; z: number; size: number; age: number; life: number; rand: number; own: number[] };
    type Ribbon = Band & { ribbons: number; full: number; parts: Part[]; strips: number[][][]; cols: number[][][] };
    type Lay = { step: number; min: number; life: number; straight: number; frames: number[][]; counts: number[]; rings: Record<string, number[][]> };
    const law = LAW as unknown as { strips: Strip[]; ribbons: Ribbon[]; lays: Lay[] };
    const SIZE = 137;
    const rgba = (c: number[]) => ({ r: c[0] / 255, g: c[1] / 255, b: c[2] / 255, a: c[3] / 255 });
    const bytes = (a: number[]) => a.map((x) => Math.round(x * 255));
    const trailOf = (c: Band, more: Sys = {}) => ({
        mode: "perParticle",
        ribbonCount: 1,
        ratio: 1,
        lifetime: 1,
        minVertexDistance: 0,
        dieWithParticles: true,
        blend: "additive",
        tint: [1, 1, 1, 1],
        tex: 0,
        sizeAffectsWidth: !!c.sizeWidth,
        widthOverTrail: c.width,
        inheritParticleColor: !!c.inherit,
        textureMode: c.tex,
        joints: { width: 100 * c.scale, size: SIZE, min: 0, cam: 10000, unit: 100, life: c.lifeKeys, band: c.bandKeys },
        ...more,
    });

    it("writes a rope the engine's vertices, V = 0 first: the oldest point drawn in no further than its neighbour, the width curve and both gradients read where each point stands", async () => {
        const { loaded, emitters } = await build(WORK, [{ ...quad, trail: trailOf(law.strips[0]) }]);
        loaded?.update(1 / 60);
        const rope = births(emitters[0])[0].rope;
        let [worst, worstU, points, young, flat] = [0, 0, 0, 0, 0];
        for (const c of law.strips) {
            const hist = [...c.ring].reverse().flatMap((q) => [q[0], q[1], q[3]]);
            const zs = [...c.ring].reverse().map((q) => q[2]);
            if (c.ring.length > 1 && c.now - c.life < c.ring[0][3]) young++;
            if (!c.sizeWidth) flat++;
            expect(WORK.jointRope(rope, trailOf(c) as never, [c.cam[0], c.cam[1], 10000], hist, zs, c.head, c.now, c.life, c.size * SIZE, c.rand, c.lf, rgba(c.own))).toBe(true);
            const [v, uv, col] = [buf(rope.geometry, "aVertexPosition"), buf(rope.geometry, "aUV"), buf(rope.geometry, "aColor")];
            c.strip.forEach((want, k) => {
                for (let i = 0; i < 4; i++) worst = Math.max(worst, Math.abs(v[k * 4 + i] - want[i]));
                worstU = Math.max(worstU, Math.abs(uv[k * 4] - want[4]) / Math.max(1, Math.abs(want[4])));
                expect([uv[k * 4 + 2], uv[k * 4 + 1], uv[k * 4 + 3]]).toEqual([uv[k * 4], 0, 1]);
                for (const side of [0, 1]) expect([k, bytes(col.slice((k * 2 + side) * 4, (k * 2 + side) * 4 + 4))]).toEqual([k, c.col[k]]);
                points++;
            });
        }
        expect([points, young, flat]).toEqual([158, 5, 6]);
        expect(worst).toBeLessThan(0.02);
        expect(worstU).toBeLessThan(1e-4);
    });

    it("threads particles of unequal lifetimes by their ages, each point at its own particle's width and colour", async () => {
        let [worst, worstU, points] = [0, 0, 0];
        for (const c of law.ribbons) {
            const trail = trailOf(c, { mode: "ribbon", ribbonCount: c.ribbons });
            const { emitters } = await build(WORK, [{ ...quad, trail: { ...trail, joints: { ...trail.joints, full: c.full } } }]);
            const ribbon = emitters[0].ribbon as AnyE;
            ribbon.joints(
                c.parts.map((p) => WORK.ribbonPoint({ x: p.x, y: p.y, age: p.age, life: p.life, rand: p.rand }, p.z, p.size * SIZE, rgba(p.own))),
                [c.cam[0], c.cam[1], 10000],
            );
            c.strips.forEach((strip, r) => {
                expect(ribbon.meshes[r].visible).toBe(strip.length >= 2);
                strip.forEach((want, k) => {
                    for (let i = 0; i < 4; i++) worst = Math.max(worst, Math.abs(ribbon.pos[r][k * 4 + i] - want[i]));
                    worstU = Math.max(worstU, Math.abs(ribbon.uv[r][k * 4] - want[4]) / Math.max(1, Math.abs(want[4])));
                    for (const side of [0, 1]) expect([r, k, bytes(Array.from(ribbon.col[r].slice((k * 2 + side) * 4, (k * 2 + side) * 4 + 4)))]).toEqual([r, k, c.cols[r][k]]);
                    points++;
                });
            });
        }
        expect(points).toBe(69);
        expect(worst).toBeLessThan(0.02);
        expect(worstU).toBeLessThan(1e-4);
    });

    it("stamps a frame inside a tick with its own time and place, so the points of a tick two frames long are the engine's", () => {
        const inv = [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01];
        let [worst, worstT, rings] = [0, 0, 0];
        for (const c of law.lays)
            for (const every of c.straight ? [1, 2] : [1]) {
                const [hist, zs, last]: number[][] = [[], [], []];
                c.frames.forEach((f, i) => {
                    if (i % every && i !== c.frames.length - 1) return;
                    WORK.layJoint(hist, zs, last, f[0], f[1], f[2], f[3], c.min, c.step, c.life, inv);
                    expect([every, i, zs.length]).toEqual([every, i, c.counts[i]]);
                    const ring = c.rings[String(i)];
                    if (!ring) return;
                    [...ring].reverse().forEach((q, k) => {
                        worst = Math.max(worst, Math.abs(hist[k * 3] - q[0]), Math.abs(hist[k * 3 + 1] - q[1]), Math.abs(zs[k] - q[2]));
                        worstT = Math.max(worstT, Math.abs(hist[k * 3 + 2] - q[3]));
                    });
                    rings++;
                });
            }
        expect(rings).toBeGreaterThan(40);
        expect(worst).toBeLessThan(1e-4);
        expect(worstT).toBeLessThan(1e-5);
    });

    it("updates the trail once for a pre-roll step, at the step's end", () => {
        const [hist, zs, last]: number[][] = [[], [], []];
        WORK.layJoint(hist, zs, last, 0, 0, 0, 0, 0, 1 / 60, 9);
        WORK.layJoint(hist, zs, last, 20, 0, 4, 0.1, 0, 1 / 60, 9, null, true);
        expect([zs.length, hist.slice(0, 3), zs[0]]).toEqual([2, [20, 0, 0.1], 4]);
        WORK.layJoint(hist, zs, last, 30, 0, 4, 0.1 + 1 / 60, 0, 1 / 60, 9);
        expect(zs.length).toBe(3);
    });

    it("reads a gradient's raw key tracks in single precision on the 16-bit time grid, and a constant as its own bytes", () => {
        const c = [
            [0, 0.25, 0.5, 1],
            [32768, 0.75, 0.5, 0],
            [65535, 1, 0, 0.5],
        ];
        expect(WORK.jointTrack(c, 0.25, 1)).toBe(Math.fround(0.25 + Math.fround(Math.fround(Math.fround(Math.fround(0.25) * 65535) / 32768) * 0.5)));
        expect(WORK.jointTrack(c, 2, 3)).toBe(0.5);
        expect(WORK.jointTrack(c, -1, 2)).toBe(0.5);
        expect(WORK.jointTrack([[100, 0.3, 0.3, 0.3]], 0.5, 1)).toBe(1);
        const fr = Math.fround;
        expect(
            WORK.jointTrack(
                [
                    [0, fr(0.762)],
                    [32768, fr(0.122)],
                    [65535, fr(0.103)],
                ],
                32768 / 65535,
                1,
            ),
        ).toBe(0.12199997901916504);
        expect(
            WORK.jointTrack(
                [
                    [0, fr(0.556)],
                    [65535, fr(0.453)],
                ],
                0.3,
                1,
            ),
        ).toBe(0.5250999927520752);
        const trail = { inheritParticleColor: false, joints: { life: { color: [0.8294117450714111, 0.25, 1.5, -1] }, band: null } };
        expect(WORK.jointTint(trail as never, 0.3, 0.5, { r: 1, g: 1, b: 1, a: 1 })(0.4).map((v) => Math.round(v * 255))).toEqual([212, 64, 255, 0]);
    });

    const J = { width: 100, size: 100, min: 0.05, inv: [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01], cam: 10000, unit: 100 };
    const line = (a: number, b: number, t: number) => a + (b - a) * t;
    const grow = (lf: number) => line(1, 0.2, lf);
    const taper = (t: number) => (t <= 0.5 ? line(1, 0.6, t / 0.5) : line(0.6, 0.1, (t - 0.5) / 0.5));
    const two = (a: number[], b: number[]) => ({
        mode: "gradient",
        stops: [
            { t: 0, r: a[0], g: a[1], b: a[2], a: a[3] },
            { t: 1, r: b[0], g: b[1], b: b[2], a: b[3] },
        ],
    });
    const byte = (v: number) => Math.trunc(Math.fround(Math.fround(Math.min(1, Math.max(0, v)) * 255) + 0.5));
    const tintOf = (lf: number, t: number) => {
        const own = [0.8, 0.6, 0.4, 0.9].map((v, i) => v * line(1, [0.3, 0.6, 0.9, 0.2][i], lf));
        const life = [1, 0.5, 0.25, 1].map((v, i) => line(v, [0.5, 1, 1, 0.5][i], lf));
        const band = [1, 1, 1, 1].map((v, i) => line(v, [0.2, 0.4, 0.6, 0][i], t));
        return [0, 1, 2, 3].map((i) => ((((((byte(life[i]) + 1) * byte(own[i])) >> 8) + 1) * byte(band[i])) >> 8) / 255);
    };
    const wired = (cls: string, mode: string, more: Sys = {}, trailMore: Sys = {}) => {
        const ram = cls === "ram" ? { ram: RAM } : {};
        const trail = {
            mode,
            ratio: 1,
            lifetime: 0.5,
            minVertexDistance: 5,
            dieWithParticles: true,
            blend: "additive",
            sizeAffectsWidth: true,
            inheritParticleColor: true,
            textureMode: 0,
            tex: 0,
            worldSpace: false,
            ribbonCount: 1,
            widthOverTrail: { mode: "curve", curve: [0, 0.5, 1].map((t) => ({ t, v: taper(t) })) },
            taper: true,
            colorOverTrail: two([1, 1, 1, 1], [0.2, 0.4, 0.6, 0]),
            colorOverLifetime: two([1, 0.5, 0.25, 1], [0.5, 1, 1, 0.5]),
            joints: J,
            ...(cls === "ram" ? ram : { tint: [1, 1, 1, 1] }),
            ...trailMore,
        };
        const flow = mode === "ribbon" ? { looping: true, duration: 5, emission: { enabled: true, rate: { mode: "const", v: 14 }, bursts: [] } } : { emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] } };
        return {
            ...quad,
            lifetime: { mode: "const", v: 1.2 },
            startSize: { mode: "const", v: 40 },
            startSpeed: { mode: "const", v: 300 },
            sizeOverLife: [0, 1].map((t) => ({ t, v: grow(t) })),
            maxWorldSize: 12,
            gravity: { mode: "const", v: 20 },
            startColor: { mode: "color", r: 0.8, g: 0.6, b: 0.4, a: 0.9 },
            colorOverLife: two([1, 1, 1, 1], [0.3, 0.6, 0.9, 0.2]),
            ...flow,
            ...ram,
            trail,
            ...more,
        };
    };
    const ropeOf = (cls: string, p: AnyE) => (cls === "ram" ? p.trail : { hist: p.hist, zs: p.histZ, life: p.trailLife, rope: p.rope });
    const want = (tr: AnyE, head: number[], now: number, size: number, lf: number, cam: number[] | null = null) => {
        const n = WORK.jointLine([...tr.hist], [...tr.zs], head, now, tr.life);
        const w = (size / J.size) * J.width;
        expect(
            WORK.jointStrip(
                n,
                J,
                cam,
                2 * w,
                0,
                (t) => taper(t) * w * 0.5,
                (t) => tintOf(lf, t),
            ),
        ).toBe(true);
        return { n, pos: Array.from(WORK.J.pos.slice(0, n * 4)), col: Array.from(WORK.J.col.slice(0, n * 4)) };
    };
    const same = (rope: AnyE, w: { n: number; pos: number[]; col: number[] }) => {
        const [v, col] = [buf(rope.geometry, "aVertexPosition"), buf(rope.geometry, "aColor")];
        for (let i = 0; i < w.n * 4; i++) expect([i, v[i]]).toEqual([i, expect.closeTo(w.pos[i], 2)]);
        for (let k = 0; k < w.n; k++) for (const side of [0, 1]) expect(bytes(col.slice((k * 2 + side) * 4, (k * 2 + side) * 4 + 4))).toEqual(bytes(w.col.slice(k * 4, k * 4 + 4)));
    };

    for (const cls of ["sprite", "ram"])
        it(`${cls}: lays each particle's points at the engine's frame step in the points' own units and hands the strip the particle's size now, its age and its colour now`, async () => {
            const { loaded, emitters } = await build(WORK, [wired(cls, "perParticle", { simSpeed: 0.5 })]);
            const e = emitters[0];
            expect(!!e.particles).toBe(cls === "ram");
            const seen = new Map<AnyE, number[][]>();
            for (let i = 0; i < 50; i++) {
                loaded?.update(1 / 60);
                for (const p of births(e)) seen.set(p, [...(seen.get(p) ?? []), [p.x, p.y, p.z ?? 0, p.age]]);
            }
            expect(births(e)).toHaveLength(3);
            for (const p of births(e)) {
                const tr = ropeOf(cls, p);
                const [hist, zs, last]: number[][] = [[], [], []];
                for (const f of seen.get(p) ?? []) WORK.layJoint(hist, zs, last, f[0], f[1], f[2], f[3], J.min, 0.5 / 60, tr.life, J.inv);
                expect(zs.length).toBeGreaterThan(3);
                expect(zs.length).toBeLessThan(40);
                expect(tr.hist).toEqual(hist);
                expect(tr.zs).toEqual(zs);
                const lf = p.age / p.life;
                same(tr.rope, want(tr, [p.x, p.y, p.z ?? 0], p.age, p.size * grow(lf), lf));
                expect(buf(tr.rope.geometry, "aUV").slice(0, 4)).toEqual([0, 0, 0, 1]);
            }
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: threads its ribbon through the particles at each one's size and colour now`, async () => {
            const { loaded, emitters } = await build(WORK, [wired(cls, "ribbon")]);
            for (let i = 0; i < 36; i++) loaded?.update(1 / 60);
            const live = [...births(emitters[0])].sort((a, b) => b.age - a.age);
            const n = live.length;
            expect(n).toBeGreaterThan(5);
            WORK.J.line.length = 0;
            for (const p of live) WORK.J.line.push(p.x, p.y, p.z ?? 0);
            const ws = live.map((p) => ((p.size * grow(p.age / p.life)) / J.size) * J.width);
            WORK.jointStrip(
                n,
                J,
                null,
                0,
                0,
                (t, k) => taper(t) * ws[k] * 0.5,
                (t, k) => tintOf(live[k].age / live[k].life, t),
            );
            const [pos, col] = [Array.from(WORK.J.pos.slice(0, n * 4)), Array.from(WORK.J.col.slice(0, n * 4))];
            const ribbon = emitters[0].ribbon as AnyE;
            expect(ribbon.meshes[0].visible).toBe(true);
            for (let i = 0; i < n * 4; i++) expect(ribbon.pos[0][i]).toBeCloseTo(pos[i], 2);
            for (let k = 0; k < n; k++) expect(bytes(Array.from(ribbon.col[0].slice(k * 8, k * 8 + 4)))).toEqual(bytes(col.slice(k * 4, k * 4 + 4)));
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: faces the strip to the story camera's axis in its container`, async () => {
            const { loaded, emitters } = await build(WORK, [wired(cls, "perParticle")]);
            const e = emitters[0];
            e.container.parent.storyView = { x: 900, y: -700, k: 1 };
            for (let i = 0; i < 20; i++) loaded?.update(1 / 60);
            const p = births(e)[0];
            const tr = ropeOf(cls, p);
            tr.zs.forEach((_: number, i: number) => {
                tr.zs[i] = 400 * i;
            });
            loaded?.update(0);
            e.container.transform.updateLocalTransform();
            const o = e.container.transform.localTransform.applyInverse(new PIXI.Point(900, -700));
            const lf = p.age / p.life;
            const [seenBy, flat] = [want(tr, [p.x, p.y, p.z ?? 0], p.age, p.size * grow(lf), lf, [o.x, o.y, 10000]), want(tr, [p.x, p.y, p.z ?? 0], p.age, p.size * grow(lf), lf)];
            expect(Math.max(...seenBy.pos.map((v, i) => Math.abs(v - flat.pos[i])))).toBeGreaterThan(0.5);
            same(tr.rope, seenBy);
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: holds a World trail's points where they were laid while its Local system moves`, async () => {
            const { loaded, emitters } = await build(WORK, [wired(cls, "perParticle", {}, { worldSpace: true })]);
            const e = emitters[0];
            for (let i = 0; i < 12; i++) loaded?.update(1 / 60);
            const tr = ropeOf(cls, births(e)[0]);
            const [x, t] = [tr.hist[0], tr.hist[2]];
            e.container.position.x += 16;
            loaded?.update(1 / 60);
            const at = tr.hist.findIndex((v: number, i: number) => i % 3 === 2 && v === t);
            expect(at).toBeGreaterThan(0);
            expect(tr.hist[at - 2]).toBeCloseTo(x - 16, 6);
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: a trail that outlives its particle goes on by the particle's own clock, at its last size, from where it stopped, with no point added`, async () => {
            const { loaded, emitters } = await build(WORK, [wired(cls, "perParticle", { lifetime: { mode: "const", v: 0.49 } }, { dieWithParticles: false, lifetime: 0.8 })]);
            const e = emitters[0];
            for (let i = 0; i < 29; i++) loaded?.update(1 / 60);
            const p = births(e)[0];
            const tr = ropeOf(cls, p);
            const [x, y, age, rope, newest] = [p.x, p.y, p.age, tr.rope, tr.hist.slice(0, 3)];
            expect(age).toBeCloseTo(29 / 60, 9);
            loaded?.update(1 / 60);
            expect(e.afterTrails).toHaveLength(3);
            const after = e.afterTrails.find((o: AnyE) => o.rope === rope);
            expect(after.age).toBeCloseTo(30 / 60, 9);
            expect(after.hist.slice(0, 3)).toEqual(newest);
            expect(after.hist.length).toBe(after.joint.zs.length * 3);
            same(rope, want({ hist: after.hist, zs: after.joint.zs, life: after.life }, [x, y, 0], after.age, 40 * grow(1), 1));
            for (let i = 0; i < 20; i++) loaded?.update(1 / 60);
            expect(after.age).toBeCloseTo(50 / 60, 9);
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: lays one point for each pre-roll step`, async () => {
            const { loaded, emitters } = await build(WORK, [wired(cls, "perParticle", { looping: true, duration: 1, prewarm: true, prewarmSec: 1.01, lifetime: { mode: "const", v: 5 } }, { lifetime: 1, minVertexDistance: 0, joints: { ...J, min: 0 } })]);
            loaded?.update(1 / 60);
            const tr = ropeOf(cls, births(emitters[0])[0]);
            const steps = tr.hist.filter((_: number, i: number) => i % 3 === 2);
            expect(steps.length).toBeGreaterThan(20);
            expect(steps.length).toBeLessThan(35);
            expect(steps[0] - steps[1]).toBeCloseTo(1.01 - 30 * 0.0333333, 4);
            expect(steps[1] - steps[2]).toBeCloseTo(1 / 60, 6);
            for (let i = 3; i < steps.length - 1; i++) expect(steps[i - 1] - steps[i]).toBeCloseTo(0.0333333, 5);
            loaded?.update(2 / 60);
            expect(tr.zs.length).toBe(steps.length + 2);
            const alone = (await build(WORK, [wired(cls, "perParticle", { looping: true, duration: 1, prewarm: true, prewarmSec: 1, lifetime: { mode: "const", v: 5 } }, { lifetime: 1, minVertexDistance: 0, joints: { ...J, min: 0 } })])).emitters[0];
            alone.update(1 / 60);
            const laid = ropeOf(cls, births(alone)[0]).zs.length;
            alone.update(2 / 60);
            expect(ropeOf(cls, births(alone)[0]).zs.length).toBe(laid + 2);
        });

    type Keys = { color?: number[]; c?: number[][]; a?: number[][]; lo?: number[]; pick?: boolean };
    const OWN = OWNED as unknown as {
        start: { keys: Keys; rand: number[]; rgba: number[][] }[];
        own: { inherit: number; module: boolean; pct: number; inv: number; start: number[]; life: Keys; own: Keys; t: number; rgba: number[] }[];
        age: { pct: number; inv: number; t: number; alpha: number; plain: number }[];
        fixed: { c: number[][]; a: number[][]; rand: number[]; rgba: number[][] }[];
    };
    const mulByte = (a: number, b: number) => ((a + 1) * b) >> 8;

    it("stores a start colour in the engine's bytes: a constant, two colours mixed at the particle's draw, a gradient read at it", () => {
        let n = 0;
        const kinds = new Set<string>();
        for (const c of OWN.start) {
            kinds.add(c.keys.pick ? "pick" : c.keys.lo ? "two" : "one");
            c.rand.forEach((u, i) => {
                expect(WORK.jointStart(c.keys, u)).toEqual(c.rgba[i]);
                n++;
            });
        }
        expect([...kinds].sort()).toEqual(["one", "pick", "two"]);
        expect(n).toBeGreaterThan(80);
    });

    it("reads a Fixed gradient as the engine does: the first key at or past the time, the last key past the end, a track of one key as 1", () => {
        let n = 0;
        for (const c of OWN.fixed) {
            c.rand.forEach((u, i) => {
                expect(WORK.jointStart({ c: c.c, a: c.a, pick: true, fixed: true }, u)).toEqual(c.rgba[i]);
                const trail = { inheritParticleColor: false, joints: { life: { c: c.c, a: c.a, fixed: true }, band: null } };
                expect(WORK.jointTint(trail as never, u, 0, [255, 255, 255, 255])(0).map((v) => Math.round(v * 255))).toEqual(c.rgba[i]);
                n++;
            });
        }
        expect(n).toBeGreaterThan(100);
        const k = [
            [100, 0.25],
            [200, 0.5],
            [300, 0.75],
        ];
        expect([WORK.jointStep(k, 0, 1), WORK.jointStep(k, 150 / 65535, 1), WORK.jointStep(k, 250 / 65535, 1), WORK.jointStep(k, 1, 1)]).toEqual([0.25, 0.5, 0.75, 0.75]);
        expect(WORK.jointStep([[100, 0.25]], 0, 1)).toBe(1);
        const tied = [
            [100, 0.25],
            [300, 0.5],
            [300, 0.75],
            [300, 1],
        ];
        expect([WORK.jointStep(tied, 300 / 65535, 1), WORK.jointStep(tied, 0.5, 1), WORK.jointStep(tied, 1, 1)]).toEqual([0.5, 0.5, 0.5]);
        for (const c of TIES) {
            const trail = { inheritParticleColor: false, joints: { life: { c: c.c, a: c.a, fixed: true }, band: null } };
            expect(WORK.jointTint(trail as never, c.pct / 100, 0, [255, 255, 255, 255])(0).map((v) => Math.round(v * 255))).toEqual(c.job);
        }
        expect(TIES).toHaveLength(40);
        const blended = OWN.fixed.flatMap((c) => c.rand.map((u, i) => String(WORK.jointStart({ c: c.c, a: c.a, pick: true }, u)) === String(c.rgba[i])));
        expect(blended.filter((same) => !same).length).toBeGreaterThan(40);
    });

    it("reads the lifetime gradients at the engine's time, the start lifetime less what remains over the start lifetime, where age over lifetime would give another byte", () => {
        for (const c of OWN.own) expect(WORK.jointAge(c.pct, c.inv)).toBe(c.t);
        const ramp = {
            c: [
                [0, 1, 1, 1],
                [65535, 1, 1, 1],
            ],
            a: [
                [0, 0],
                [65535, 1],
            ],
        };
        const trail = { inheritParticleColor: false, joints: { life: ramp, band: null } };
        const alpha = (t: number) => Math.round(WORK.jointTint(trail as never, t, 0, [255, 255, 255, 255])(0)[3] * 255);
        expect(OWN.age.length).toBeGreaterThan(20);
        for (const c of OWN.age) {
            expect(WORK.jointAge(c.pct, c.inv)).toBe(c.t);
            expect(alpha(WORK.jointAge(c.pct, c.inv))).toBe(c.alpha);
            expect(alpha(c.pct / 100)).toBe(c.plain);
            expect(c.alpha).not.toBe(c.plain);
        }
        expect(WORK.jointAge(100.00000762939453, 0.5)).toBeGreaterThanOrEqual(1);
        expect(WORK.jointAge(0, 2)).toBe(0);
    });

    it("multiplies Colour over Lifetime into the start colour in bytes, then the trail's colour over lifetime into that, as the engine's job does", () => {
        let [n, apart] = [0, 0];
        for (const c of OWN.own) {
            const joints = { life: c.life, band: null, own: { start: {}, life: c.module ? c.own : null } };
            const trail = { inheritParticleColor: !!c.inherit, joints };
            const float = { r: 0.5, g: 0.5, b: 0.5, a: 0.5 };
            const mine = WORK.jointMine(joints as never, c.start, c.t, float, float);
            expect(
                WORK.jointTint(trail as never, c.t, 0, mine)(0.3).map((v) => Math.round(v * 255)),
                JSON.stringify([c.inherit, c.module, c.pct]),
            ).toEqual(c.rgba);
            const life = [1, 2, 3].map((ch) => WORK.jointTrack(c.own.c ?? [], c.t, ch)).concat(WORK.jointTrack(c.own.a ?? [], c.t, 1));
            const product = { r: (c.start[0] / 255) * life[0], g: (c.start[1] / 255) * life[1], b: (c.start[2] / 255) * life[2], a: (c.start[3] / 255) * life[3] };
            if (c.inherit && c.module && String(WORK.jointTint(trail as never, c.t, 0, product)(0.3).map((v) => Math.round(v * 255))) !== String(c.rgba)) apart++;
            n++;
        }
        expect(n).toBe(48);
        expect(apart).toBeGreaterThan(10);
        expect(WORK.jointMine({ own: null } as never, [1, 2, 3, 4], 0.5, { r: 0.5, g: 1, b: 1, a: 1 }, { r: 0.5, g: 1, b: 1, a: 0.25 })).toEqual({ r: 0.25, g: 1, b: 1, a: 0.25 });
        expect(WORK.jointMine({ own: { start: {} } } as never, undefined, 0.5, { r: 0.5, g: 1, b: 1, a: 1 }, { r: 1, g: 1, b: 1, a: 1 })).toEqual({ r: 0.5, g: 1, b: 1, a: 1 });
    });

    const ownLife = {
        c: [
            [0, 1, 1, 1],
            [65535, 0.3, 0.6, 0.9],
        ],
        a: [
            [0, 1],
            [65535, 0.2],
        ],
    };
    const trailLife = {
        c: [
            [0, 1, 0.5, 0.25],
            [65535, 0.5, 1, 1],
        ],
        a: [
            [0, 1],
            [65535, 0.5],
        ],
    };
    const twoStart = { lo: [0.2, 0.9, 0.1, 0.5], color: [0.8, 0.3, 0.7, 1] };
    const twoColors = { mode: "twoColors", min: { r: 0.2, g: 0.9, b: 0.1, a: 0.5 }, max: { r: 0.8, g: 0.3, b: 0.7, a: 1 } };
    const owned = (cls: string, mode: string, own: Sys | null, more: Sys = {}) => wired(cls, mode, { startColor: twoColors, ...more }, { colorOverTrail: null, joints: { ...J, life: trailLife, band: { color: [1, 1, 1, 1] }, ...(own ? { own } : {}) } });
    const tracks = (k: Keys, t: number) => [1, 2, 3].map((ch) => byte(WORK.jointTrack(k.c ?? [], t, ch))).concat(byte(WORK.jointTrack(k.a ?? [], t, 1)));
    const drawOf = (p: AnyE) => ((p.startCol ?? p.col).r - 0.2) / 0.6;
    const inherited = (p: AnyE, module: boolean) => {
        const t = WORK.jointAge(p.pct, p.inv);
        const start = WORK.jointStart(twoStart, drawOf(p));
        const mine = module ? tracks(ownLife, t).map((g, i) => mulByte(g, start[i])) : start;
        return tracks(trailLife, t).map((g, i) => mulByte(g, mine[i]));
    };

    for (const cls of ["sprite", "ram"])
        it(`${cls}: keeps each particle's start colour in bytes at its own draw and hands the strip the byte product at the engine's time`, async () => {
            for (const module of [true, false]) {
                const { loaded, emitters } = await build(WORK, [owned(cls, "perParticle", { start: twoStart, life: module ? ownLife : null })]);
                for (let i = 0; i < 31; i++) loaded?.update(1 / 60);
                const live = births(emitters[0]);
                expect(live).toHaveLength(3);
                expect(new Set(live.map(drawOf)).size).toBe(3);
                for (const p of live) {
                    expect(p.pct).toBeGreaterThan(40);
                    p.pct *= 0.25;
                }
                loaded?.update(1e-6);
                for (const p of live) {
                    expect(p.inv).toBe(WORK.unityRecip(p.life));
                    expect(p.pct).toBeLessThan(12);
                    expect(p.own0).toEqual(WORK.jointStart(twoStart, drawOf(p)));
                    const col = buf(ropeOf(cls, p).rope.geometry, "aColor");
                    expect(bytes(col.slice(0, 4))).toEqual(inherited(p, module));
                    expect(bytes(col.slice(4, 8))).toEqual(inherited(p, module));
                }
            }
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: reads a Random Color start at the particle's own draw`, async () => {
            const picked = {
                c: [
                    [0, 1, 0, 0],
                    [16384, 0, 1, 0],
                    [32768, 0, 0, 1],
                    [49152, 1, 1, 0],
                    [65535, 0, 1, 1],
                ],
                a: [
                    [0, 1],
                    [65535, 1],
                ],
                pick: true,
            };
            const { loaded, emitters } = await build(WORK, [owned(cls, "perParticle", { start: picked, life: null })]);
            for (let i = 0; i < 31; i++) loaded?.update(1 / 60);
            const live = births(emitters[0]);
            expect(live).toHaveLength(3);
            for (const p of live) expect(p.own0).toEqual(WORK.jointStart(picked, drawOf(p)));
            expect(new Set(live.map((p) => String(p.own0))).size).toBeGreaterThan(1);
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: threads its ribbon with each particle's byte product at its own time`, async () => {
            const { loaded, emitters } = await build(WORK, [owned(cls, "ribbon", { start: twoStart, life: ownLife })]);
            for (let i = 0; i < 36; i++) loaded?.update(1 / 60);
            const live = [...births(emitters[0])].sort((a, b) => b.age - a.age);
            expect(live.length).toBeGreaterThan(5);
            for (const p of live) p.pct *= 0.25;
            loaded?.update(1e-6);
            const ribbon = emitters[0].ribbon as AnyE;
            expect(ribbon.meshes[0].visible).toBe(true);
            live.forEach((p, k) => {
                expect(bytes(Array.from(ribbon.col[0].slice(k * 8, k * 8 + 4)))).toEqual(inherited(p, true));
            });
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: a trail that outlives its particle keeps the byte product at the end of its life`, async () => {
            const sys = owned(cls, "perParticle", { start: twoStart, life: ownLife }, { lifetime: { mode: "const", v: 0.49 } }) as AnyE;
            sys.trail = { ...sys.trail, dieWithParticles: false, lifetime: 0.8 };
            const made = await build(WORK, [sys]);
            for (let i = 0; i < 29; i++) made.loaded?.update(1 / 60);
            const starts = new Map(births(made.emitters[0]).map((p) => [ropeOf(cls, p).rope, WORK.jointStart(twoStart, drawOf(p))]));
            made.loaded?.update(1 / 60);
            expect(made.emitters[0].afterTrails).toHaveLength(3);
            for (const after of made.emitters[0].afterTrails as AnyE[]) {
                const start = starts.get(after.rope) as number[];
                const mine = tracks(ownLife, 1).map((g, i) => mulByte(g, start[i]));
                expect(after.joint.own).toEqual(mine);
                expect(bytes(buf(after.rope.geometry, "aColor").slice(0, 4))).toEqual(tracks(trailLife, 1).map((g, i) => mulByte(g, mine[i])));
            }
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: spends the same random draws with and without the start colour's keys, and keeps the float product without them`, async () => {
            const tape = async (own: Sys | null) => {
                const rand = vi.spyOn(Math, "random").mockImplementation(seeded(89));
                try {
                    const { loaded, emitters } = await build(WORK, [owned(cls, "perParticle", own)]);
                    for (let i = 0; i < 31; i++) loaded?.update(1 / 60);
                    return { calls: rand.mock.calls.length, live: births(emitters[0]).map((p) => [p.x, p.y, p.age, (p.startCol ?? p.col).r, p.own0]), cols: births(emitters[0]).map((p) => bytes(buf(ropeOf(cls, p).rope.geometry, "aColor").slice(0, 4))), ps: births(emitters[0]) };
                } finally {
                    rand.mockRestore();
                }
            };
            const [a, b] = [await tape(null), await tape({ start: twoStart, life: ownLife })];
            expect(a.calls).toBe(b.calls);
            expect(a.live.map((r) => r.slice(0, 4))).toEqual(b.live.map((r) => r.slice(0, 4)));
            expect(a.live.every((r) => r[4] === undefined)).toBe(true);
            expect(b.live.every((r) => Array.isArray(r[4]))).toBe(true);
            a.ps.forEach((p, k) => {
                const lf = p.age / p.life;
                const c = (p.startCol ?? p.col) as Record<string, number>;
                const product = ["r", "g", "b", "a"].map((key, i) => byte(c[key] * line(1, [0.3, 0.6, 0.9, 0.2][i], lf)));
                expect(a.cols[k]).toEqual(tracks(trailLife, WORK.jointAge(p.pct, p.inv)).map((g, i) => mulByte(g, product[i])));
            });
            expect(String(a.cols)).not.toBe(String(b.cols));
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: a sub-emitter lays one trail point for each step of its parent's pre-roll, and a point an engine frame once the pre-roll is over`, async () => {
            const parent = {
                ...quad,
                ...(cls === "ram" ? { ram: RAM } : {}),
                birthSpread: true,
                looping: true,
                prewarm: true,
                prewarmSec: 0.5,
                duration: 2,
                lifetime: { mode: "const", v: 5 },
                startSpeed: { mode: "const", v: 0 },
                emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
                subLinks: [{ childId: 7, probability: 1 }],
            };
            const child = {
                ...wired(cls, "perParticle", { lifetime: { mode: "const", v: 5 }, simSpeed: 0.25 }, { lifetime: 1, minVertexDistance: 0, joints: { ...J, min: 0 } }),
                birthSpread: true,
                subId: 7,
                delay: 0,
                looping: false,
                duration: 1,
                emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
            };
            const { loaded, emitters } = await build(WORK, [parent, child]);
            loaded?.update(1 / 60);
            const kid = births(emitters[1]);
            expect(kid).toHaveLength(2);
            expect(emitters[1].once).toBe(false);
            const tr = ropeOf(cls, kid[0]);
            const stamps = tr.hist.filter((_: number, i: number) => i % 3 === 2);
            const gaps = stamps.slice(0, -1).map((t: number, i: number) => t - stamps[i + 1]);
            expect(gaps).toHaveLength(16);
            expect(gaps[0]).toBeCloseTo(0.25 / 60, 9);
            for (const g of gaps.slice(1)) expect(g).toBeCloseTo(0.25 * 0.0333333, 7);
            for (let i = 0; i < 2; i++) loaded?.update(2 / 60);
            expect(tr.zs.length).toBe(stamps.length + 4);
        });

    for (const cls of ["sprite", "ram"])
        it(`${cls}: threads a ribbon of 32 or more particles with equal ages in the order the engine's sorter leaves them`, async () => {
            for (const c of RIBBONS) {
                const n = c.keys.length;
                const burst = { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: n }] };
                const { loaded, emitters } = await build(WORK, [wired(cls, "ribbon", { arrayOrder: 0.3, maxParticles: 400, looping: false, duration: 5, emission: burst, lifetime: { mode: "const", v: 50 } })]);
                loaded?.update(1 / 60);
                const live = (emitters[0].seats as AnyE).live as AnyE[];
                expect(live).toHaveLength(n);
                live.forEach((p, i) => {
                    [p.pct, p.inv, p.x, p.y] = [c.keys[i], 1, 1000 * i, 0];
                });
                loaded?.update(1e-9);
                const ribbon = emitters[0].ribbon as AnyE;
                expect(ribbon.meshes[0].visible).toBe(true);
                const at = (k: number) => Math.round((ribbon.pos[0][k * 4] + ribbon.pos[0][k * 4 + 2]) / 2000);
                expect(Array.from({ length: n }, (_, k) => at(k))).toEqual(c.order);
                expect(c.keys.map((_, i) => i).sort((a, b) => c.keys[b] - c.keys[a])).not.toEqual(c.order);
            }
        });

    it("writes nothing for a rope whose line has no length", async () => {
        const { loaded, emitters } = await build(WORK, [wired("sprite", "perParticle", { startSpeed: { mode: "const", v: 0 }, gravity: { mode: "const", v: 0 } })]);
        for (let i = 0; i < 5; i++) loaded?.update(1 / 60);
        const v = buf(births(emitters[0])[0].rope.geometry, "aVertexPosition");
        expect(v.length).toBeGreaterThan(100);
        expect(v.every((x) => x === 0)).toBe(true);
    });
});

describe("arrayOrder: a Local system's depth key in its own frame", () => {
    type Key = { cols: number[][]; at: number[]; near: number; points: number[][]; keys: number[] };
    const word = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];

    it("builds the frame and sums three products as the engine's key builder does, bit for bit, through rotations and uneven scales", () => {
        let n = 0;
        for (const c of SEAT as unknown as Key[]) {
            const fr = WORK.seatFrame(c.cols, c.at, c.near);
            expect(fr).not.toBeNull();
            if (!fr) continue;
            c.points.forEach((p, i) => {
                expect([n, word(WORK.seatLocal(fr, p[0], p[1], p[2]))]).toEqual([n, c.keys[i]]);
                n++;
            });
        }
        expect(n).toBe(160);
        const none = [0, 1, 2].map(() => [0, 0, 0]);
        expect(WORK.seatFrame(none, [1, 2, 3], 0.3)).toEqual({ axis: [0, 0, 1], base: Math.fround(0.3) });
        expect(
            WORK.seatFrame(
                [
                    [1, 0, 0],
                    [2, 0, 0],
                    [0, 0, 1],
                ],
                [0, 0, -100],
                0.3,
            ),
        ).toBeNull();
    });

    for (const [cls, shape] of [
        ["sprite", quad],
        ["ram", ramQuad],
    ] as [string, Sys][])
        it(`${cls}: draws a turned Local system in the order of those keys, the camera off its origin`, async () => {
            const [c, s] = [Math.cos(0.9), Math.sin(0.9)];
            const lin = [100 * c, 0, 30 * s, 0, 60, 0, -100 * s, 0, 30 * c];
            const sys = { ...shape, sortMode: 1, arrayOrder: 0.3, spawn3: { ...S3, lin }, depth: { cam: 10000, z: 150, unit: 100 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 9 }] } };
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0];
            e.container.parent.storyView = { x: 500, y: 300, k: 1 };
            for (let i = 0; i < 6; i++) loaded?.update(1 / 60);
            const ps = e.seats.live as AnyE[];
            ps.forEach((p, i) => {
                [p.x, p.y, p.z] = [i * 211 - 800, 0, 150 + ((i * 5) % 9) * 40];
            });
            loaded?.update(0);
            e.container.transform.updateLocalTransform();
            const o = e.container.transform.localTransform.applyInverse(new PIXI.Point(500, 300));
            const fr = WORK.seatFrame(
                [0, 1, 2].map((j) => [lin[j] / 100, lin[3 + j] / 100, -lin[6 + j] / 100]),
                [-o.x / 100, o.y / 100, -(10000 + 150) / 100],
                0.3,
            ) as never;
            const det = lin[0] * lin[8] - lin[2] * lin[6];
            const local = (p: AnyE) => [(lin[8] * p.x - lin[2] * (p.z - 150)) / det, p.y / 60, (-lin[6] * p.x + lin[0] * (p.z - 150)) / det];
            const keys = Float32Array.from(ps, (p) => {
                const l = local(p);
                return WORK.seatLocal(fr, l[0], l[1], l[2]);
            });
            const of = WORK.seatFrameOf(sys as never, e.container) as AnyE;
            expect([of.axis, of.base, of.z]).toEqual([(fr as AnyE).axis, (fr as AnyE).base, 150]);
            expect(of.inv[2]).toBeCloseTo(-lin[2] / det, 12);
            ps.forEach((p, i) => {
                expect(WORK.seatLocal(of as never, p.x, p.y, p.z)).toBeCloseTo(keys[i], 3);
            });
            expect(WORK.seatFrameOf({ ...sys, depth: { ...sys.depth, world: true } } as never, e.container)).toBeNull();
            const order = WORK.unitySort(keys, keys.length, true).map((i) => ps[i]);
            const flat = [...ps].sort((a, b) => b.z - a.z);
            const drawn = (list: AnyE[]): number[] => {
                if (cls === "sprite") return list.map((p) => p.sprite.zIndex);
                const pos = Array.from(e.posData as Float32Array);
                const per = pos.length / e.cap;
                const xs = ps.map((_, q) => (pos[q * per] + pos[q * per + per / 2]) / 2);
                return list.map((p) => xs.findIndex((x) => Math.abs(x - p.x) < 60));
            };
            expect(drawn(order)).toEqual(ps.map((_, i) => i));
            expect(drawn(flat)).not.toEqual(ps.map((_, i) => i));
        });
});

describe("curveKeys: a story curve read from its keys by Unity's law", () => {
    type Keys = { keys: number[][]; s: number; m: number; a?: number; p?: boolean };
    const bits = (x: number) => new Uint32Array(new Float32Array([x]).buffer)[0];
    const keyed = (c: (typeof KEYED)[number], side: "hi" | "lo"): Keys => ({ keys: c[side] as number[][], s: c.s, m: 1, ...(c.p ? { p: true } : {}) });
    const flat = (v: number) => [
        { t: 0, v },
        { t: 1, v },
    ];
    const oneKey = (v: number, table = 999) => [
        { t: 0, v: table, k: { keys: [[0, v, 0, 0]], s: 1, m: 1, p: true } },
        { t: 1, v: table },
    ];

    it("gives the engine's bits on every executed read: both forms, stepped segments of either sign, one or two curves", () => {
        let reads = 0;
        for (const c of KEYED) {
            const hi = keyed(c, "hi");
            for (let i = 0; i < c.t.length; i++) {
                const got = c.state === 2 ? WORK.keysBetween(keyed(c, "lo"), hi, c.t[i], (c.rand as number[])[i]) : WORK.keysRaw(hi, c.t[i]);
                if (bits(got) !== bits(c.out[i])) throw new Error(`${c.name} at ${c.t[i]}: ${got} against the engine's ${c.out[i]}`);
                reads++;
            }
        }
        expect(reads).toBe(1542);
        expect(KEYED.filter((c) => c.p).length).toBe(12);
    });

    it("holds a stepped segment at its left key, or at its right key when the infinite slope is negative", () => {
        const up = {
            keys: [
                [0, 1, 0, 1e39],
                [0.5, 3, 1e39, 0],
                [1, 7, 0, 0],
            ],
            s: 2,
            m: 1,
        };
        const down = {
            keys: [
                [0, 1, 0, -1e39],
                [0.5, 3, -1e39, 0],
                [1, 7, 0, 0],
            ],
            s: 2,
            m: 1,
        };
        expect([0, 0.25, 0.499, 0.5].map((t) => WORK.keysRaw(up, t))).toEqual([2, 2, 2, 6]);
        expect([0, 0.25, 0.499, 0.5].map((t) => WORK.keysRaw(down, t))).toEqual([6, 6, 6, 6]);
        expect(WORK.keysRaw({ ...up, p: true }, 0.25)).toBe(2);
        expect(WORK.keysRaw({ ...down, p: true }, 0.25)).toBe(6);
    });

    it("takes the polynomial's second segment from the knee on, measured on the time held under 0.99999", () => {
        const k = {
            keys: [
                [0, 0, 0, 1e39],
                [0.25, 1, 1e39, 0],
                [1, 5, 0, 0],
            ],
            s: 1,
            m: 1,
            p: true,
        };
        expect(WORK.keysRaw(k, 0.25)).toBe(1);
        expect(WORK.keysRaw(k, 0.25 - 2 ** -25)).toBe(0);
        const late = { ...k, keys: [k.keys[0], [0.999995, 1, 1e39, 0], k.keys[2]] };
        expect(WORK.keysRaw(late, 1)).toBe(0);
        expect(WORK.keysRaw({ ...late, p: false }, 1)).toBe(5);
        const two = {
            keys: [
                [0, 0, 0, 2],
                [1, 1, 2, 0],
            ],
            s: 1,
            m: 1,
        };
        expect(WORK.keysRaw({ ...two, p: true }, 1)).toBe(1);
        expect(WORK.keysRaw(two, 1.5)).toBe(1);
        expect(WORK.keysRaw({ ...two, p: true }, 1.5)).not.toBe(1);
    });

    it("takes the time and the keys in single precision", () => {
        const edge = Math.fround(0.3);
        const k = {
            keys: [
                [0, 1, 0, 1e39],
                [edge, 5, 1e39, 0],
                [1, 5, 0, 0],
            ],
            s: 1,
            m: 1,
        };
        expect(WORK.keysRaw(k, edge - 1e-12)).toBe(5);
        expect(WORK.keysRaw(k, edge - 1e-7)).toBe(1);
        const loose = {
            keys: [
                [0, 0.1, 0, 0.7],
                [0.3, 0.9, 1.3, -0.4],
                [0.6, 0.2, 0.6, 0.1],
                [1, 0.5, 0, 0],
            ],
            s: 1.7,
            m: 1,
        };
        const exact = { ...loose, keys: loose.keys.map((r) => r.map(Math.fround)) };
        for (const t of [0.05, 0.2, 0.31, 0.45, 0.77, 0.93]) expect(WORK.keysRaw(loose, t)).toBe(WORK.keysRaw(exact, t));
    });

    it("draws a size and a sheet cell between two keyed curves by the single-precision mix", () => {
        const [lo, hi] = [
            {
                keys: [
                    [0, 0.1, 0, 0.3],
                    [1, 0.7, 0.2, 0],
                ],
                s: 1.3,
                m: 1,
            },
            {
                keys: [
                    [0, 0.9, 0, -0.5],
                    [1, 0.2, -0.1, 0],
                ],
                s: 1.3,
                m: 1,
            },
        ];
        const [low, high] = [[{ t: 0, v: 0, k: lo }], [{ t: 0, v: 0, k: hi }]];
        const want = WORK.keysBetween(lo, hi, 0.4, 0.37);
        expect(want).not.toBe(WORK.keysRaw(lo, 0.4) + (WORK.keysRaw(hi, 0.4) - WORK.keysRaw(lo, 0.4)) * 0.37);
        expect(WORK.storyGrow({ sizeOverLife: high, sizeOverLifeMin: low } as never, 0.4, 0.37)).toBe(want);
        const cells = 4096 * 4096;
        const cellOf = (x: number) => Math.min(cells - 1, Math.floor((x - Math.floor(x)) * cells));
        const [a, b] = [WORK.keysRaw(lo, 0.4), WORK.keysRaw(hi, 0.4)];
        let told = 0;
        for (let i = 1; i < 400; i++) {
            const r = i / 400;
            const mixed = WORK.keysBetween(lo, hi, 0.4, r);
            expect(WORK.storyCell({ tilesX: 4096, tilesY: 4096, frameOverTime: high, frameMin: low, cycles: 1 }, [r, 0, 0], 0.4)).toBe(cellOf(mixed));
            if (cellOf(a + (b - a) * r) !== cellOf(mixed)) told++;
        }
        expect(told).toBeGreaterThan(0);
        expect(WORK.storyGrow({ sizeOverLife: high } as never, 0.4, 0.37)).toBe(WORK.keysRaw(hi, 0.4));
    });

    it("folds the scalar into the polynomial's coefficients and multiplies it after the full evaluator", () => {
        const keys = [
            [0, 0.1, 0, 0.7],
            [0.3, 0.9, 1.3, -0.4],
            [1, 0.2, 0.6, 0],
        ];
        const f = Math.fround;
        const diff = [0.05, 0.11, 0.37, 0.61, 0.83, 0.97].filter((t) => WORK.keysRaw({ keys, s: 3.3, m: 1, p: true }, t) !== WORK.keysRaw({ keys, s: 3.3, m: 1 }, t));
        expect(diff.length).toBeGreaterThan(0);
        for (const t of [0.05, 0.37, 0.83]) expect(WORK.keysRaw({ keys, s: 3.3, m: 1 }, t)).toBe(f(WORK.keysRaw({ keys, s: 1, m: 1 }, t) * f(3.3)));
    });

    it("reads a keyed table through its keys, unit and offset, and an unkeyed one in straight lines as before", () => {
        const k = {
            keys: [
                [0, 0, 0, 3],
                [1, 1, 0, 0],
            ],
            s: 2,
            m: 100,
            a: 5,
        };
        const table = [
            { t: 0, v: 5, k },
            { t: 0.5, v: -40 },
            { t: 1, v: 205 },
        ];
        expect(WORK.sampleCurve(table, 0.5)).toBe(WORK.keysRaw(k, 0.5) * 100 + 5);
        expect(WORK.sampleCurve(table, 0.5)).not.toBe(-40);
        const plain = table.map(({ t, v }) => ({ t, v }));
        expect([0, 0.25, 0.5, 0.75, 1, 2].map((t) => WORK.sampleCurve(plain, t))).toEqual([5, -17.5, -40, 82.5, 205, 205]);
        expect(WORK.sampleCurve([], 0.3)).toBe(0);
    });

    it("draws between two keyed curves in single precision on the raw reads, and in doubles when their units differ", () => {
        const f = Math.fround;
        const [lo, hi] = [
            {
                keys: [
                    [0, 0.1, 0, 0.3],
                    [1, 0.7, 0.2, 0],
                ],
                s: 1.3,
                m: 50,
            },
            {
                keys: [
                    [0, 0.9, 0, -0.5],
                    [1, 0.2, -0.1, 0],
                ],
                s: 1.3,
                m: 50,
            },
        ];
        const s = { mode: "rangeCurve" as const, min: [{ t: 0, v: 0, k: lo }], max: [{ t: 0, v: 0, k: hi }] };
        const [a, b] = [WORK.keysRaw(lo, 0.4), WORK.keysRaw(hi, 0.4)];
        expect(WORK.sampleScalar(s, 0.37, 0.4)).toBe(f(a + f(f(0.37) * f(b - a))) * 50);
        const off = { ...s, min: [{ t: 0, v: 0, k: { ...lo, m: 25 } }] };
        expect(WORK.sampleScalar(off, 0.37, 0.4)).toBe(a * 25 + (b * 50 - a * 25) * 0.37);
        const half = {
            ...s,
            min: [
                { t: 0, v: 3 },
                { t: 1, v: 5 },
            ],
        };
        expect(WORK.sampleScalar(half, 0.5, 0.5)).toBe(4 + (WORK.keysRaw(hi, 0.5) * 50 - 4) * 0.5);
        expect(WORK.sampleScalar({ mode: "curve", curve: [{ t: 0, v: 9, k: hi }] }, 0, 0.4)).toBe(b * 50);
    });

    it("reads a velocity curve axis by axis from keys or constants and mixes them through its matrix", () => {
        const kx = {
            keys: [
                [0, 1, 0, -2],
                [1, 0, 0, 0],
            ],
            s: 3,
            m: 1,
        };
        const k = {
            ax: [kx, { c: 2 }, { c: -1 }],
            b: [
                [10, 0, 5],
                [0, -20, 1],
            ],
        };
        const curve = [
            { t: 0, x: 7, y: 7, k },
            { t: 1, x: 7, y: 7 },
        ];
        const x = WORK.keysRaw(kx, 0.3);
        expect(WORK.sampleVolCurve(curve, 0.3)).toEqual({ x: 10 * x - 5, y: -40 - 1 });
        expect(
            WORK.sampleVolCurve(
                [
                    { t: 0, x: 1, y: 2 },
                    { t: 1, x: 3, y: 6 },
                ],
                0.5,
            ),
        ).toEqual({ x: 2, y: 4 });
    });

    it("carries the keys through a scale and an offset of the table", () => {
        const k = {
            keys: [
                [0, 0.2, 0, 1],
                [1, 0.9, 0, 0],
            ],
            s: 1,
            m: 2,
            a: 1,
        };
        const table = [
            { t: 0, v: 1.4, k },
            { t: 1, v: 2.8 },
        ];
        const moved = WORK.mapCurve(table, (v) => v * 3 - 4);
        expect(moved.map((p) => p.v)).toEqual([1.4 * 3 - 4, 2.8 * 3 - 4]);
        expect(moved[0].k).toEqual({ ...k, m: 6, a: -1 });
        expect(moved[1].k).toBeUndefined();
        expect(WORK.sampleCurve(moved, 0.6)).toBe(WORK.keysRaw(k, 0.6) * 6 - 1);
        expect(table[0].k).toBe(k);
    });

    const FIELDS: [string, (curve: (v: number) => unknown, ram: boolean) => Sys][] = [
        ["sizeOverLife", (c) => ({ sizeOverLife: c(1.5) })],
        ["sizeOverLifeMin", (c) => ({ sizeOverLife: c(1.5), sizeOverLifeMin: c(1.5), storyNeeds: ["sizeRange"] })],
        ["lifetime", (c) => ({ lifetime: { mode: "curve", curve: c(1.25) } })],
        ["lifetime, two curves", (c) => ({ lifetime: { mode: "rangeCurve", min: c(1.25), max: c(1.25) } })],
        ["startSpeed", (c) => ({ startSpeed: { mode: "curve", curve: c(140) } })],
        ["startSize", (c) => ({ startSize: { mode: "curve", curve: c(22) }, startSizeY: { mode: "curve", curve: c(31) } })],
        ["startRotation", (c) => ({ startRotation: { mode: "curve", curve: c(33) } })],
        ["rotOverLifeDegPerSec", (c) => ({ rotOverLifeDegPerSec: { mode: "curve", curve: c(75) } })],
        ["emission.rate", (c) => ({ emission: { enabled: true, rate: { mode: "curve", curve: c(40) }, bursts: [] } })],
        ["emission.rate, two curves", (c) => ({ emission: { enabled: true, rate: { mode: "rangeCurve", min: c(40), max: c(40) }, bursts: [] } })],
        ["gravity", (c) => ({ gravity: { mode: "curve", curve: c(0.75) } })],
        ["velocityClamp", (c) => ({ velocityClamp: { magnitude: { mode: "curve", curve: c(60) }, dampen: 0.4, drag: { mode: "curve", curve: c(0.25) } }, storyNeeds: ["velocityDrag"] })],
        ["velocityClamp, two curves", (c) => ({ velocityClamp: { magnitude: { mode: "rangeCurve", min: c(60), max: c(60) }, dampen: 0.4 }, clampPerParticle: true })],
        ["velocityOverLife", (_c, _r) => ({})],
        ["sheet", (c) => ({ sheet: { tilesX: 4, tilesY: 2, frameOverTime: c(0.625), frameMin: c(0.625), cycles: 1 }, storyNeeds: ["sheetRandom"] })],
        ["noise", (c) => ({ noise: { strength: 30, strengthY: 30, frequency: 0.5, scrollSpeed: 1, strengthCurve: { mode: "curve", curve: c(30) }, strengthYCurve: { mode: "rangeCurve", min: c(30), max: c(30) } } })],
        ["trail", (c) => ({ trail: { mode: "particles", lifetime: 0.4, widthOverTrail: { mode: "curve", curve: c(0.5) }, taper: true, minVertexDistance: 0.1, sizeAffectsWidth: true, dieWithParticles: true, blend: "additive" } })],
        ["customData", (c, ram) => (ram ? { customData: [{ mode: "curve", curve: c(0.25) }, null, { mode: "rangeCurve", min: c(0.375), max: c(0.375) }, null, { mode: "curve", curve: c(0.125) }, null, null, null] } : {})],
        ["ramDissolveCurve", (c, ram) => (ram ? { ramDissolveCurve: c(0.25), ramDisturbIntensityCurve: c(0.625) } : {})],
        [
            "depth",
            (c) => ({
                spawn3: { ...S3, type: 5, lin: [100, 0, 0, 0, 0, 100, 0, 100, 0], scale: [0, 0, 0] },
                depth: {
                    cam: 1000,
                    unit: 100,
                    z: 7,
                    vol: { world: false, axes: [{ mode: "curve", curve: c(1) }, { mode: "rangeCurve", min: c(4), max: c(4) }, null] },
                    force: { world: true, axes: [null, { mode: "curve", curve: c(0.5) }, { mode: "rangeCurve", min: c(2), max: c(2) }] },
                    noise: { strength: [{ mode: "curve", curve: c(0.375) }], frequency: 0.5, scroll: { mode: "curve", curve: c(0.75) }, octaves: 1, octaveMultiplier: 0.5, octaveScale: 2, quality: 2, damping: true, position: { mode: "curve", curve: c(1) } },
                },
            }),
        ],
    ];
    const vol = (keyed: boolean, ranged = false) => {
        const point = { t: 0, x: keyed ? 999 : 30, y: keyed ? 999 : -12 };
        const k = {
            ax: [{ c: 0.3 }, { keys: [[0, 0.5, 0, 0]], s: 1, m: 1, p: true }, { c: 0 }],
            b: [
                [100, 0, 0],
                [0, -24, 0],
            ],
        };
        const low = {
            ax: [{ c: 0.1 }, { c: 0.25 }, { c: 0 }],
            b: [
                [100, 0, 0],
                [0, -24, 0],
            ],
        };
        return ranged
            ? {
                  velocityOverLife: { x: 30, y: -12, space: "screen", curve: [keyed ? { ...point, k } : point, { ...point, t: 1 }], curveMin: [keyed ? { t: 0, x: 999, y: 999, k: low } : { t: 0, x: 10, y: -6 }, { t: 1, x: keyed ? 999 : 10, y: keyed ? 999 : -6 }] },
                  storyNeeds: ["volRange"],
              }
            : { velocityOverLife: { x: 30, y: -12, space: "screen", curve: [keyed ? { ...point, k } : point, { ...point, t: 1 }] } };
    };

    for (const [name, field] of FIELDS)
        for (const ram of [false, true])
            it(`draws ${name} the same from one-key curves as from the flat tables of their values, ${ram ? "on a Ram system" : "on sprites"}`, async () => {
                const body = { ...(ram ? ramQuad : quad), lifetime: { mode: "const", v: 0.9 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 4 }] }, birthSpread: true, gravity: { mode: "const", v: 0.2 } };
                const [a, b] = name === "velocityOverLife" ? [vol(false), vol(true)] : [field(flat, ram), field(oneKey, ram)];
                if (Object.keys(a).length === 0) return;
                const [plain, keys] = [await run(WORK, [{ ...body, ...a }]), await run(WORK, [{ ...body, ...b }])];
                expect(cmp(plain, keys)).toBeNull();
                expect(plain.drawsAt[39]).toBeGreaterThan(0);
            });

    it("draws a ranged keyed velocity with two more numbers a particle than the flat tables' one", async () => {
        for (const ram of [false, true]) {
            const body = { ...(ram ? ramQuad : quad), lifetime: { mode: "const", v: 0.9 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 4 }] } };
            const [plain, keys] = [await run(WORK, [{ ...body, ...vol(false, true) }], 2), await run(WORK, [{ ...body, ...vol(true, true) }], 2)];
            expect(keys.drawsAt[0] - plain.drawsAt[0]).toBe(8);
            expect(keys.drawsAt[1] - plain.drawsAt[1]).toBe(8);
        }
    });

    it("reads past a one-key curve and past the last key in single precision, scalar included", () => {
        const f = Math.fround;
        const one = { keys: [[0, 0.3, 0, 0]], s: 1.7137, m: 1 };
        expect(WORK.keysRaw(one, 0.5)).toBe(f(f(0.3) * f(1.7137)));
        expect(WORK.keysRaw(one, 0.5)).not.toBe(f(0.3) * 1.7137);
        const four = {
            keys: [
                [0, 0.1, 0, 3],
                [0.2, 0.9, 0.5, -1],
                [0.6, 0.4, -2, 0.7],
                [1, 0.3, 0.3, 0],
            ],
            s: 1.7137,
            m: 1,
        };
        for (const at of [1, 1.5]) {
            expect(WORK.keysRaw(four, at)).toBe(f(f(0.3) * f(1.7137)));
            expect(WORK.keysRaw(four, at)).not.toBe(f(0.3) * f(1.7137));
        }
    });

    it("reads a keyed velocity table from its keys at both ends of the life too", () => {
        const rise = {
            keys: [
                [0, 0.25, 0, 0.5],
                [1, 0.75, 0.5, 0],
            ],
            s: 2,
            m: 1,
        };
        const k = {
            ax: [rise, { c: 3 }, { c: 0 }],
            b: [
                [10, 0, 0],
                [0, 1, 0],
                [0, 0, 1],
            ],
        };
        const curve = [
            { t: 0, x: 999, y: 999, k },
            { t: 1, x: -999, y: -999 },
        ];
        expect(WORK.sampleVolCurve(curve, 0)).toEqual({ x: 10 * WORK.keysRaw(rise, 0), y: 3 });
        expect(WORK.sampleVolCurve(curve, 1)).toEqual({ x: 10 * WORK.keysRaw(rise, 1), y: 3 });
        expect(WORK.sampleVolCurve(curve, 0).x).toBe(5);
        expect(WORK.sampleVolCurve(curve, 1).x).toBe(15);
    });

    it("lists the feature a keyed export needs", () => {
        expect(WORK.STORY_FEATURES).toContain("curveKeys");
    });
});

describe("a draw for each ranged Velocity or Force axis, the force's curve, and Size over Lifetime per axis", () => {
    const ROWS = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
    ];
    const consts = (v: number[]) => ({ ax: v.map((c) => ({ c })), b: ROWS });
    const table = (k: unknown) =>
        [
            { t: 0, x: 999, y: 999, k },
            { t: 1, x: 999, y: 999 },
        ] as never;
    const still = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 1 }, startSize: { mode: "const", v: 20 } };
    const f = Math.fround;

    async function walk(systems: Sys[], steps: number[], image?: number[]) {
        const { loaded, emitters } = await build(WORK, systems, image);
        const next = seeded(11);
        let draws = 0;
        const spy = vi.spyOn(Math, "random").mockImplementation(() => {
            draws++;
            return next();
        });
        const frames: AnyE[][] = [];
        try {
            for (const dt of steps) {
                loaded?.update(dt);
                frames.push(births(emitters[0]).map((p) => ({ ...p })));
            }
        } finally {
            spy.mockRestore();
        }
        return { frames, emitters, draws };
    }

    it("lists the three features", () => {
        for (const name of ["volAxes", "forceCurve", "sizeAxes"]) expect(WORK.STORY_FEATURES).toContain(name);
        for (const name of ["sizeAxesMode", "axisStates", "dragSizeAxes", "turnDepth", "clipDense", "clipKeyOrder", "clipKeyShape", "clipStart"]) expect(WORK.STORY_FEATURES).not.toContain(name);
    });

    it("mixes each axis by its own draw in single precision, then projects the three through the rows", () => {
        const b = [
            [10, 0, 5],
            [0, -20, 1],
            [3, 3, 3],
        ];
        const lo = {
            ax: [
                { c: 0.1 },
                {
                    keys: [
                        [0, 0.3, 0, 0.7],
                        [1, 0.9, 0.2, 0],
                    ],
                    s: 1.3,
                    m: 1,
                },
                { c: -0.4 },
            ],
            b,
        };
        const hi = {
            ax: [
                { c: 0.7 },
                {
                    keys: [
                        [0, 0.8, 0, -0.5],
                        [1, 0.1, -0.1, 0],
                    ],
                    s: 1.3,
                    m: 1,
                },
                { c: 0.9 },
            ],
            b,
        };
        const r = [0.37, 0.61, 0.13];
        const read = (q: { c?: number }, single: boolean) => ("c" in q ? (single ? f(q.c as number) : (q.c as number)) : WORK.keysRaw(q as never, 0.4));
        const mixed = (draws: number[], single: boolean) =>
            [0, 1, 2].map((i) => {
                const [a, z] = [read(lo.ax[i], single), read(hi.ax[i], single)];
                return single ? f(a + f(f(draws[i]) * f(z - a))) : a + draws[i] * (z - a);
            });
        const through = (v: number[]) => ({ x: b[0][0] * v[0] + b[0][1] * v[1] + b[0][2] * v[2], y: b[1][0] * v[0] + b[1][1] * v[1] + b[1][2] * v[2] });
        const got = WORK.axesBetween(table(lo), table(hi), 0.4, r);
        expect(got).toEqual(through(mixed(r, true)));
        expect(got).not.toEqual(through(mixed(r, false)));
        expect(got).not.toEqual(through(mixed([r[0], r[0], r[0]], true)));
        expect(got).not.toEqual(through(mixed([r[1], r[0], r[2]], true)));
        expect(WORK.axesBetween(table(hi), table(lo), 0.4, r)).not.toEqual(got);
        expect(WORK.axesBetween(table(lo), table(hi), 0.4, [0, 0, 0])).toEqual(through(mixed([0, 0, 0], true)));
        expect(WORK.axesBetween(table(lo), table(hi), 0.4, [1, 1])).toEqual(through(mixed([1, 1, 0], true)));
        const flat = (x: number, y: number) => [
            { t: 0, x, y },
            { t: 1, x, y },
        ];
        expect(WORK.axesBetween(flat(1, 2), flat(3, 6), 0.5, [0.25, 0.9, 0.9])).toEqual({ x: 1.5, y: 3 });
    });

    for (const ram of [false, true])
        it(`moves each particle of a ranged keyed velocity by its own three draws, ${ram ? "on a Ram system" : "on sprites"}`, async () => {
            const vol = { x: 100, y: 50, space: "screen", curve: table(consts([100, 50, 0])), curveMin: table(consts([-20, 10, 0])) };
            const { frames } = await walk([{ ...(ram ? ramQuad : quad), ...still, velocityOverLife: vol, storyNeeds: ["volRange", "volAxes"] }], [0.03, 0.05, 0.04]);
            expect(frames[2]).toHaveLength(6);
            frames[2].forEach((p, i) => {
                expect(p.volR).toHaveLength(3);
                expect(new Set(p.volR).size).toBe(3);
                expect(p.volR[0]).toBe(p.volRand);
                const before = frames[1][i];
                const dt = p.age - before.age;
                expect(dt).toBeCloseTo(0.04, 12);
                expect((p.x - before.x) / dt).toBeCloseTo(f(f(-20) + f(f(p.volR[0]) * f(120))), 9);
                expect((p.y - before.y) / dt).toBeCloseTo(f(f(10) + f(f(p.volR[1]) * f(40))), 9);
            });
            const spread = new Set(frames[2].map((p) => Math.round(((p.volR[1] - p.volR[0]) * 1e6) as number)));
            expect(spread.size).toBe(6);
        });

    for (const ram of [false, true])
        it(`pushes by the force curve read at the life each step starts from, ${ram ? "on a Ram system" : "on sprites"}`, async () => {
            const rise = {
                keys: [
                    [0, 0, 0, 100],
                    [1, 100, 100, 0],
                ],
                s: 1,
                m: 1,
            };
            const force = { x: 100, y: 20, space: "screen", curve: table({ ax: [rise, { c: 20 }, { c: 0 }], b: ROWS }) };
            const { frames } = await walk([{ ...(ram ? ramQuad : quad), ...still, forceOverLife: force, storyNeeds: ["forceCurve"] }], [0.03, 0.05, 0.04, 0.02]);
            for (let n = 1; n < frames.length; n++)
                frames[n].forEach((p, i) => {
                    const before = frames[n - 1][i];
                    const dt = p.age - before.age;
                    expect(p.forceR).toBeUndefined();
                    expect(p.vx - before.vx).toBeCloseTo(WORK.keysRaw(rise, before.age / p.life) * dt, 9);
                    expect(p.vy - before.vy).toBeCloseTo(20 * dt, 9);
                    expect(Math.abs(p.vx - before.vx - WORK.keysRaw(rise, p.age / p.life) * dt)).toBeGreaterThan(1e-3);
                    expect(p.x - before.x).toBeCloseTo(p.vx * dt, 9);
                });
        });

    for (const ram of [false, true])
        it(`draws three numbers for a ranged force and pushes each particle by its own, ${ram ? "on a Ram system" : "on sprites"}`, async () => {
            const body = { ...(ram ? ramQuad : quad), ...still };
            const force = { x: 50, y: 30, space: "screen", curve: table(consts([50, 30, 0])), curveMin: table(consts([-50, -10, 0])) };
            const [plain, ranged] = [await walk([{ ...body, forceOverLife: { x: 50, y: 30, space: "screen", curve: force.curve } }], [0.03, 0.05]), await walk([{ ...body, forceOverLife: force }], [0.03, 0.05])];
            expect(ranged.draws - plain.draws).toBe(18);
            ranged.frames[1].forEach((p, i) => {
                const before = ranged.frames[0][i];
                const dt = p.age - before.age;
                expect(p.forceR).toHaveLength(3);
                expect(new Set(p.forceR).size).toBe(3);
                expect((p.vx - before.vx) / dt).toBeCloseTo(f(f(-50) + f(f(p.forceR[0]) * f(100))), 8);
                expect((p.vy - before.vy) / dt).toBeCloseTo(f(f(-10) + f(f(p.forceR[1]) * f(40))), 8);
            });
            plain.frames[1].forEach((p, i) => {
                expect((p.vx - plain.frames[0][i].vx) / (p.age - plain.frames[0][i].age)).toBeCloseTo(50, 9);
            });
        });

    for (const ram of [false, true])
        it(`keeps a force without a curve as the one constant, ${ram ? "on a Ram system" : "on sprites"}`, async () => {
            const { frames, draws } = await walk([{ ...(ram ? ramQuad : quad), ...still, forceOverLife: { x: 7, y: -3, space: "screen" } }], [0.03, 0.05]);
            const bare = await walk([{ ...(ram ? ramQuad : quad), ...still }], [0.03, 0.05]);
            expect(draws).toBe(bare.draws);
            frames[1].forEach((p, i) => {
                const dt = p.age - frames[0][i].age;
                expect(p.vx - frames[0][i].vx).toBeCloseTo(7 * dt, 12);
                expect(p.vy - frames[0][i].vy).toBeCloseTo(-3 * dt, 12);
            });
        });

    const up = {
        keys: [
            [0, 0.5, 0, 1.5],
            [1, 2, 1.5, 0],
        ],
        s: 1,
        m: 1,
    };
    const yCurve = { y: { mode: "curve", curve: [{ t: 0, v: 999, k: up }] } };

    it("gives the sides under the size limit, the y side before it, and the shrink", () => {
        const d = { sizeAxes: yCurve } as never;
        const g = WORK.keysRaw(up, 0.4);
        expect(WORK.storySides(d, 20, 30, 0.4, 0.5, undefined)).toEqual([20, 30 * g, 30 * g, 1]);
        expect(WORK.storySides(d, 20, 30, 0.4, 0.5, 1.5)).toEqual([20, 30 * g * 1.5, 30 * g * 1.5, 1]);
        const capped = { sizeAxes: yCurve, maxWorldSize: 16.5 } as never;
        const k = 16.5 / (30 * g);
        expect(WORK.storySides(capped, 20, 30, 0.4, 0.5, undefined)).toEqual([20 * k, 30 * g * k, 30 * g, k]);
        expect(WORK.storySides(capped, -50, 30, 0.4, 0.5, undefined)).toEqual([-50 * (16.5 / 50), 30 * g * (16.5 / 50), 30 * g, 16.5 / 50]);
        expect(WORK.storySides({ sizeAxes: yCurve, maxWorldSize: 100 } as never, 20, 30, 0.4, 0.5, undefined)).toEqual([20, 30 * g, 30 * g, 1]);
        const range = { sizeAxes: { y: { mode: "range", min: 1, max: 3 } } } as never;
        expect(WORK.storySides(range, 20, 10, 0.4, 0.25, undefined)[1]).toBe(15);
        expect(WORK.storySides(range, 20, 10, 0.4, undefined, undefined)[1]).toBe(10);
        expect(WORK.storySides({ sizeAxes: yCurve, maxWorldSize: 5 } as never, 0, 0, 0.4, 0.5, undefined)).toEqual([0, 0, 0, 1]);
        expect(WORK.storySides({ sizeAxes: yCurve } as never, 20, 30, 0.4, 0.5, 0)).toEqual([20, 0, 0, 1]);
    });

    it("grows a billboard's height on the y curve while its width follows the x curve", async () => {
        const sys = { ...quad, ...still, sizeOverLife: [{ t: 0, v: 0.5 }], sizeAxes: yCurve, storyNeeds: ["sizeAxes"] };
        const plain = { ...quad, ...still, sizeOverLife: [{ t: 0, v: 0.5 }] };
        const [axes, one] = [await walk([sys], [0.03, 0.4]), await walk([plain], [0.03, 0.4])];
        expect(axes.draws).toBe(one.draws);
        axes.frames[1].forEach((p, i) => {
            const g = WORK.keysRaw(up, p.age / p.life);
            expect(p.szY).toBe(20 * g);
            expect(p.lenY).toBe(20 * g);
            expect(p.sprite.scale.x).toBe(one.frames[1][i].sprite.scale.x);
            expect(p.sprite.scale.y / p.sprite.scale.x).toBeCloseTo((20 * g) / 10, 9);
            expect(one.frames[1][i].szY).toBeUndefined();
            expect(one.frames[1][i].sprite.scale.y).toBe(one.frames[1][i].sprite.scale.x);
        });
    });

    it("sizes each side by its own extent of a texture that is not square", async () => {
        const { frames } = await walk([{ ...quad, ...still, sizeOverLife: [{ t: 0, v: 0.5 }], sizeAxes: yCurve }], [0.03, 0.4], [8, 4]);
        for (const p of frames[1]) {
            expect([p.sprite.texture.width, p.sprite.texture.height]).toEqual([8, 4]);
            expect(p.sprite.scale.x * 8).toBeCloseTo(10, 9);
            expect(p.sprite.scale.y * 4).toBeCloseTo(20 * WORK.keysRaw(up, p.age / p.life), 9);
        }
    });

    it("leaves a system stepped in depth to its own force, whatever the flat one says", async () => {
        const deep = {
            ...quad,
            ...still,
            spawn3: { ...S3, type: 5, lin: [100, 0, 0, 0, 0, 100, 0, 100, 0], scale: [0, 0, 0] },
            depth: { cam: 1000, unit: 100, z: 7 },
        };
        const force = { x: 900, y: 900, space: "screen", curve: table(consts([900, 900, 0])) };
        const [bare, pushed] = [await walk([deep], [0.03, 0.05]), await walk([{ ...deep, forceOverLife: force }], [0.03, 0.05])];
        expect(pushed.frames[1].length).toBe(6);
        pushed.frames[1].forEach((p, i) => {
            expect([p.x, p.y, p.vx, p.vy]).toEqual([bare.frames[1][i].x, bare.frames[1][i].y, bare.frames[1][i].vx, bare.frames[1][i].vy]);
        });
    });

    it("holds both sides to the size limit by the larger one and keeps the y side's own length", async () => {
        const sys = { ...quad, ...still, sizeAxes: yCurve, maxWorldSize: 30 };
        const { frames } = await walk([sys], [0.5, 0.4]);
        for (const p of frames[1]) {
            const y = 20 * WORK.keysRaw(up, p.age / p.life);
            expect(y).toBeGreaterThan(30);
            expect(p.szY).toBeCloseTo(30, 9);
            expect(p.lenY).toBe(y);
            expect(p.sprite.scale.y / p.sprite.scale.x).toBeCloseTo(y / 20, 9);
            expect(p.sprite.scale.y * p.sprite.texture.height).toBeCloseTo(30, 9);
        }
    });

    it("takes the y side's range at the one draw the x side takes", async () => {
        const low = [{ t: 0, v: 0.5 }];
        const high = [{ t: 0, v: 1.5 }];
        const range = { y: { mode: "range", min: 1, max: 3 } };
        const [none, yOnly, both, xOnly] = [
            await walk([{ ...quad, ...still }], [0.03]),
            await walk([{ ...quad, ...still, sizeAxes: range }], [0.03]),
            await walk([{ ...quad, ...still, sizeOverLife: high, sizeOverLifeMin: low, sizeAxes: range }], [0.03]),
            await walk([{ ...quad, ...still, sizeOverLife: high, sizeOverLifeMin: low }], [0.03]),
        ];
        expect(yOnly.draws - none.draws).toBe(6);
        expect(both.draws).toBe(xOnly.draws);
        for (const p of yOnly.frames[0]) expect(p.szY).toBe(20 * (1 + 2 * p.solRand));
        for (const p of both.frames[0]) {
            expect(p.szY).toBe(20 * (1 + 2 * p.solRand));
            expect(p.sprite.scale.x * p.sprite.texture.width).toBeCloseTo(20 * (0.5 + p.solRand), 9);
        }
        const curved = await walk([{ ...quad, ...still, sizeAxes: yCurve }], [0.03]);
        expect(curved.draws).toBe(none.draws);
        const pair = { y: { mode: "rangeCurve", min: [{ t: 0, v: 1 }], max: [{ t: 0, v: 3 }] } };
        for (const body of [quad, ramQuad]) {
            const count = async (extra: Sys) => (await walk([{ ...body, ...still, ...extra }], [0.03])).draws;
            const plain = await count({});
            expect((await count({ sizeAxes: range })) - plain).toBe(6);
            expect((await count({ sizeAxes: pair })) - plain).toBe(6);
            expect(await count({ sizeAxes: yCurve })).toBe(plain);
            expect(await count({ sizeOverLife: high, sizeOverLifeMin: low, sizeAxes: range })).toBe(await count({ sizeOverLife: high, sizeOverLifeMin: low }));
        }
    });

    it("stretches a quad's length by the y side and keeps its width on the x side", async () => {
        const body = { ...quad, ...still, startSpeed: { mode: "const", v: 80 }, renderMode: "stretch", stretchHead: true, stretch: { lengthScale: 2, velocityScale: 0, cameraVelocityScale: 0 } };
        const y = (v: number) => ({ y: { mode: "const", v } });
        const { emitters } = await walk([{ ...body, sizeAxes: y(1) }, { ...body, sizeAxes: y(3) }, body], [0.03, 0.05]);
        const shape = (e: AnyE) =>
            births(e).map((p) => {
                const m = placed(p.sprite);
                return [Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3])];
            });
        const [a, b, bare] = emitters.map(shape);
        expect(a.length).toBe(6);
        a.forEach(([wide, long], i) => {
            expect(b[i][0]).toBeCloseTo(wide, 12);
            expect(b[i][1] / long).toBeCloseTo(3, 9);
            expect(bare[i][1]).toBeCloseTo(long, 12);
        });
        for (const p of births(emitters[1])) expect(p.lenY).toBe(60);
    });

    it("draws a Ram quad's height from the y curve and a stretched one's length from the y side before the limit", async () => {
        const corners = (e: AnyE, i: number) => [0, 1, 2, 3].map((k) => [e.posData[i * 8 + k * 2], e.posData[i * 8 + k * 2 + 1]]);
        const side = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
        const flat = await walk([{ ...ramQuad, ...still, sizeOverLife: [{ t: 0, v: 0.5 }], sizeAxes: yCurve, maxWorldSize: 26 }], [0.5, 0.4]);
        births(flat.emitters[0]).forEach((p, i) => {
            const y = 20 * WORK.keysRaw(up, p.age / p.life);
            const k = Math.min(1, 26 / y);
            const c = corners(flat.emitters[0], i);
            expect(y).toBeGreaterThan(26);
            expect(side(c[0], c[1])).toBeCloseTo(10 * k, 4);
            expect(side(c[1], c[2])).toBeCloseTo(26, 4);
        });
        const wide = await walk([{ ...ramQuad, ...still, sizeOverLife: [{ t: 0, v: 0.5 }], sizeAxes: { y: { mode: "const", v: 0.2 } }, maxWorldSize: 8 }], [0.5]);
        births(wide.emitters[0]).forEach((_p, i) => {
            const c = corners(wide.emitters[0], i);
            expect(side(c[0], c[1])).toBeCloseTo(8, 4);
            expect(side(c[1], c[2])).toBeCloseTo(3.2, 4);
        });
        const tall = await walk([{ ...ramQuad, ...still, startSizeY: { mode: "const", v: 50 }, sizeAxes: { y: { mode: "const", v: 0.5 } } }], [0.5]);
        births(tall.emitters[0]).forEach((_p, i) => {
            const c = corners(tall.emitters[0], i);
            expect(side(c[0], c[1])).toBeCloseTo(20, 4);
            expect(side(c[1], c[2])).toBeCloseTo(25, 4);
        });
        const body = { ...ramQuad, ...still, startSpeed: { mode: "const", v: 80 }, renderMode: "stretch", stretchHead: true, stretch: { lengthScale: 2, velocityScale: 0, cameraVelocityScale: 0 }, maxWorldSize: 26, sizeAxes: yCurve };
        const long = await walk([body], [0.5, 0.4]);
        births(long.emitters[0]).forEach((p, i) => {
            const y = 20 * WORK.keysRaw(up, p.age / p.life);
            const c = corners(long.emitters[0], i);
            expect(side(c[0], c[1])).toBeCloseTo(2 * y, 3);
            expect(side(c[0], c[3])).toBeCloseTo(20 * (26 / y), 3);
        });
    });
});

describe("single precision at the start colour's draw and the pre-roll's speed floor", () => {
    it("rounds the draw to single precision before the mix of two start colours", () => {
        const k = { color: [0.9529411792755127, 0.6274510025978088, 0.0313725508749485, 1], lo: [0.15294118225574493, 0.9450980424880981, 0.07058823853731155, 1] };
        expect(WORK.jointStart(k as never, 0.5073528780002599)[0]).toBe(143);
        expect(WORK.jointStart(k as never, 0.9074076466510026)[1]).toBe(168);
        expect(WORK.jointStart(k as never, 0.95000005567689)[2]).toBe(9);
    });

    it("pre-rolls a system slower than 0.001 as if its speed were 0.001", () => {
        const f = Math.fround;
        const slow = WORK.storyWarmSteps(2, 5, 0.0005).owed[0];
        expect(slow).toBe(f(f(f(2) / f(0.001)) * f(0.0005)));
        expect(slow).toBeLessThan(1.5);
        expect(WORK.storyWarmSteps(2, 5, 0.002).owed[0]).toBe(f(f(f(2) / f(0.002)) * f(0.002)));
    });
});

describe("the percent a module reads, the stretched quad's speed estimate, a mesh's size per axis", () => {
    const ROWS = [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
    ];
    const LIN = {
        keys: [
            [0, 0, 1, 1],
            [1, 1, 1, 1],
        ],
        s: 1,
        m: 1,
        p: true,
    };
    const lin = () => [
        { t: 0, v: 0, k: LIN },
        { t: 1, v: 1 },
    ];
    const still = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: STEP.life }, startSize: { mode: "const", v: 20 } };
    const stepped = {
        ...still,
        stepAge: true,
        velocityOverLife: {
            x: 1,
            y: 0,
            space: "screen",
            curve: [
                { t: 0, x: 999, y: 999, k: { ax: [LIN, { c: 0 }, { c: 0 }], b: ROWS } },
                { t: 1, x: 999, y: 999 },
            ],
        },
        rotOverLifeDegPerSec: { mode: "curve", curve: lin() },
        sizeOverLife: lin(),
        customData: [null, null, null, null, { mode: "curve", curve: lin() }, null, null, null],
    };
    const corners = (e: AnyE, i: number) => [0, 1, 2, 3].map((k) => [e.posData[i * 8 + k * 2], e.posData[i * 8 + k * 2 + 1]]);
    const side = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const wide = (e: AnyE, p: AnyE, i: number) => (e.posData ? side(corners(e, i)[0], corners(e, i)[1]) : Math.hypot(placed(p.sprite)[0], placed(p.sprite)[1]) * 4);

    async function primed(sys: Sys) {
        const { loaded, emitters } = await build(WORK, [sys]);
        loaded?.update(1e-9);
        for (const p of births(emitters[0])) Object.assign(p, { age: 0, x: 0, y: 0, vx: 0, vy: 0, rot: 0 }, p.inv ? { pct: 0 } : {});
        return { loaded, e: emitters[0] as AnyE };
    }

    it("lists the three features and leaves the held ones out", () => {
        for (const name of ["stepAge", "stretchEst", "sizeAxesMesh"]) expect(WORK.STORY_FEATURES).toContain(name);
        for (const name of ["forceJitter", "sizeAxesShape", "clipDense"]) expect(WORK.STORY_FEATURES).not.toContain(name);
    });

    it("turns the carried percent into a life in single precision", () => {
        const f = Math.fround;
        expect(WORK.pctLife(37)).toBe(f(f(37) * f(0.01)));
        expect(WORK.pctLife(37)).not.toBe(0.37);
        expect(WORK.pctLife(2.11)).toBe(f(f(2.11) * f(0.01)));
        expect(WORK.pctLife(2.11)).not.toBe(f(f(2.11) * 0.01));
        expect(WORK.pctLife(2.11)).not.toBe(f(2.11) * f(0.01));
        expect(WORK.pctLife(undefined)).toBe(0);
        expect(WORK.pctLife(100.00001)).toBe(1);
    });

    it("reads velocity, rotation and custom data at the percent a step starts from and size at the one it ends on, as Unity's update does", async () => {
        expect(WORK.unityRecip(STEP.life)).toBe(STEP.inv);
        const keyed = stepped.velocityOverLife;
        const flat = [
            { t: 0, x: 0, y: 0 },
            { t: 1, x: 1, y: 0 },
        ];
        const pushes = [keyed, { ...keyed, curveMin: keyed.curve }, { ...keyed, curve: flat, curveMin: flat }];
        for (const sys of [ramQuad, quad]) {
            for (const velocityOverLife of pushes) {
                const { loaded, e } = await primed({ ...sys, ...stepped, velocityOverLife });
                let [x0, r0] = [0, 0];
                expect(births(e).length).toBe(6);
                for (const row of STEP.rows) {
                    loaded?.update(row.dt);
                    births(e).forEach((p, i) => {
                        expect(p.pct).toBe(row.after);
                        expect((p.x - x0) / row.dt).toBeCloseTo(row.velocity, 9);
                        expect(p.x).toBeCloseTo(row.x, 8);
                        expect((p.rot - r0) / row.dt).toBeCloseTo(-row.spin, 9);
                        expect(wide(e, p, i)).toBeCloseTo(20 * row.size, 4);
                        if (e.customData) expect(e.customData[i * 16]).toBe(row.custom);
                    });
                    expect(Math.abs(row.velocity - WORK.pctLife(row.after))).toBeGreaterThan(0.02);
                    [x0, r0] = [births(e)[0].x, births(e)[0].rot];
                }
            }
        }
    });

    it("turns a particle about x and y at the rate the step starts on", async () => {
        const rate = { mode: "curve", curve: lin() };
        for (const sys of [ramQuad, quad]) {
            const { loaded, e } = await primed({ ...sys, ...still, stepAge: true, rotOverLife3: { x: rate, y: rate } });
            let [x0, y0] = [births(e)[0].rx ?? 0, births(e)[0].ry ?? 0];
            for (const row of STEP.rows) {
                loaded?.update(row.dt);
                for (const p of births(e)) {
                    expect((p.rx - x0) / row.dt).toBeCloseTo(-row.spin, 9);
                    expect((p.ry - y0) / row.dt).toBeCloseTo(-row.spin, 9);
                }
                [x0, y0] = [births(e)[0].rx, births(e)[0].ry];
            }
        }
    });

    it("sizes a particle on the percent the step ended on, in single precision", async () => {
        for (const sys of [ramQuad, quad]) {
            const { loaded, e } = await primed({ ...sys, ...still, stepAge: true, sizeOverLife: lin() });
            let apart = 0;
            for (const row of STEP.rows) {
                loaded?.update(row.dt);
                births(e).forEach((p, i) => {
                    const half = 10 * WORK.sampleCurve(lin() as never, WORK.pctLife(row.after));
                    expect(p.pct).toBe(row.after);
                    if (e.posData) expect(e.posData[i * 8 + 2]).toBe(Math.fround(half));
                    else expect(placed(p.sprite)[0] * 4).toBe(2 * half);
                    if (10 * WORK.sampleCurve(lin() as never, p.age / p.life) !== half) apart++;
                });
            }
            expect(apart).toBeGreaterThan(0);
        }
    });

    it("keeps the age over the lifetime, read where each module read it before, for a system without the field", async () => {
        for (const sys of [ramQuad, quad]) {
            const plain = await primed({ ...sys, ...without(stepped, "stepAge") });
            let [x0, r0] = [0, 0];
            for (const row of STEP.rows) {
                plain.loaded?.update(row.dt);
                births(plain.e).forEach((p, i) => {
                    expect(p.pct).toBeUndefined();
                    expect(p.lf0).toBeUndefined();
                    expect((p.x - x0) / row.dt).toBeCloseTo(p.age / p.life, 7);
                    expect((p.rot - r0) / row.dt).toBeCloseTo(p.age / p.life, 7);
                    expect(wide(plain.e, p, i)).toBeCloseTo((20 * p.age) / p.life, 4);
                    if (plain.e.customData) expect(plain.e.customData[i * 16]).toBe(Math.fround(p.age / p.life));
                });
                [x0, r0] = [births(plain.e)[0].x, births(plain.e)[0].rot];
            }
        }
    });

    it("draws nothing more for the field: a stepped system takes the draws the plain one takes", async () => {
        for (const sys of [ramQuad, quad]) {
            const count = async (more: Sys) => {
                const { loaded } = await build(WORK, [{ ...sys, ...without(stepped, "stepAge"), ...more, emission: { enabled: true, rate: { mode: "const", v: 40 }, bursts: [{ t: 0, count: 5 }] } }]);
                const next = seeded(5);
                let draws = 0;
                const spy = vi.spyOn(Math, "random").mockImplementation(() => {
                    draws++;
                    return next();
                });
                try {
                    for (let i = 0; i < 30; i++) loaded?.update(1 / 60);
                } finally {
                    spy.mockRestore();
                }
                return draws;
            };
            const plain = await count({});
            expect(plain).toBeGreaterThan(20);
            expect(await count({ stepAge: true })).toBe(plain);
        }
    });

    it("kills a stepped particle on its percent, with no array order asked for", async () => {
        const one = { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] };
        for (const sys of [quad, ramQuad]) {
            const frames = async (k: number, more: Sys) => {
                const { loaded, emitters } = await build(WORK, [{ ...sys, looping: false, duration: 5, lifetime: { mode: "const", v: k / 60 }, emission: one, ...more }]);
                const seen: number[] = [];
                for (let i = 0; i < 60; i++) {
                    loaded?.update(1 / 60);
                    for (const p of births(emitters[0])) seen.push(p.pct ?? -1);
                }
                return seen;
            };
            let apart = 0;
            for (let k = 6; k < 40; k += 3) {
                const seen = await frames(k, { stepAge: true });
                let [pct, want] = [seen[0], 1];
                for (;;) {
                    pct = WORK.unityAge(pct, 1 / 60, WORK.unityRecip(k / 60));
                    if (pct > 100) break;
                    want++;
                }
                expect([k, seen.length]).toEqual([k, want]);
                expect(seen[0]).toBeGreaterThan(0);
                if ((await frames(k, {})).length !== want) apart++;
            }
            expect(apart).toBeGreaterThan(0);
        }
    });

    it("draws a living particle at 100 percent with no size, as Unity's builders do", async () => {
        for (const sys of [ramQuad, quad]) {
            for (const on of [true, false]) {
                const { loaded, e } = await primed({ ...sys, ...still, ...(on ? { stepAge: true } : {}) });
                births(e).forEach((p, i) => {
                    p.pct = [99.99, 100, 50][i % 3];
                    if (!on) p.inv = undefined;
                });
                loaded?.update(1e-9);
                expect(births(e).length).toBe(6);
                births(e).forEach((p, i) => {
                    expect(wide(e, p, i)).toBeCloseTo(on && i % 3 === 1 ? 0 : 20, 4);
                    if (!e.posData) expect(Math.hypot(placed(p.sprite)[2], placed(p.sprite)[3]) * 4).toBeCloseTo(on && i % 3 === 1 ? 0 : 20, 4);
                });
            }
        }
        const axes = await primed({ ...quad, ...still, stepAge: true, sizeAxes: { y: { mode: "const", v: 2 } } });
        births(axes.e)[1].pct = 100;
        axes.loaded?.update(1e-9);
        expect(births(axes.e).map((p) => p.szY)).toEqual([40, 0, 40, 40, 40, 40]);
        const tall = await primed({ ...ramQuad, ...still, stepAge: true });
        births(tall.e)[1].pct = 100;
        tall.loaded?.update(1e-9);
        expect([0, 1, 2].map((i) => side(corners(tall.e, i)[1], corners(tall.e, i)[2]))).toEqual([20, 0, 20]);

        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0, 0], z: [0, 0, 1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const frame = [1, 0, 0.5, 0, 1, 0.25, 0, 0, 1];
        const body = { ...without(base, "startSizeY", "rotOverLifeDegPerSec", "shape"), ...still, rot: 0, mesh, alignFrame: frame, startRotation: { mode: "const", v: 0 }, stepAge: true };
        for (const ram of [true, false]) {
            for (const sizeAxes of [{ y: { mode: "const", v: 2 }, z: { mode: "const", v: 3 } }, undefined]) {
                const { loaded, e } = await primed({ ...(ram ? body : without(body, "ram")), ...(sizeAxes ? { sizeAxes } : {}) });
                births(e)[1].pct = 100;
                loaded?.update(1e-9);
                const spans = births(e).map((p, i) => {
                    const v = ram ? Array.from(e.posData.slice(i * 8, i * 8 + 8) as Float32Array) : buf(p.sprite.geometry, "aVertexPosition");
                    return [0, 1, 2].map((j) => Math.hypot(v[2 * j] - v[6], v[2 * j + 1] - v[7]) > 1e-6);
                });
                expect(spans.slice(0, 3)).toEqual([
                    [true, true, true],
                    [false, false, false],
                    [true, true, true],
                ]);
            }
        }
    });

    it("estimates the stretched quad's inverse speed as Unity's builders do", () => {
        expect(STRETCH.length).toBeGreaterThan(40);
        for (const row of STRETCH) {
            const [x, y, z] = row.v;
            expect(WORK.stretchEst(x, y, z)).toBe(row.est);
            expect(WORK.stretchFactors(row, row.size, row.pivot, x, y, z)).toEqual([row.tail, row.axes ? row.lead : 0]);
        }
        expect(STRETCH.some((r) => r.est === 0 && r.v.some((c) => c !== 0))).toBe(true);
        expect(STRETCH.some((r) => r.axes && r.pivot !== 0 && r.lead !== 0)).toBe(true);
        expect(STRETCH.some((r) => !r.axes)).toBe(true);
        expect(WORK.stretchEst(3, 4, 0)).toBe(Math.fround(0.200097844004631));
        expect(WORK.stretchEst(3, 4, 0)).not.toBe(Math.fround(0.2));
        expect(WORK.stretchEst(0.6, 0, 0.8)).toBe(WORK.stretchEst(0.8, 0, 0.6));
        expect(WORK.stretchEst(1e-15, 0, 0)).toBe(0);
        expect(WORK.stretchEst(0, 0, 0)).toBe(0);
        expect(WORK.stretchEst(0, 2e-15, 0)).toBeGreaterThan(0);
        expect(WORK.stretchFactors({ lengthScale: 2, velocityScale: 0.5 }, 0.2, 0, 0, 0, 0)).toEqual([0.5, 0]);
    });

    it("lays a stretched quad by the estimate when the export names the unit, and by the exact speed without it", async () => {
        const body = { ...still, renderMode: "stretch", stretchHead: true, pivot: [0, 0.5] };
        const scales = { lengthScale: 2, velocityScale: 0.5, cameraVelocityScale: 0 };
        expect(WORK.stretchFactors(scales, 0.2, 0.5, 3, 4, 0)[0]).not.toBe(0.5 + 0.4 / 5);
        for (const [sys, vz] of [
            [ramQuad, 0],
            [quad, 0],
            [quad, 1200],
        ] as [Sys, number][]) {
            const [tail, lead] = WORK.stretchFactors(scales, 0.2, 0.5, 3, 4, vz / 100);
            const full = Math.hypot(500, vz);
            for (const unit of [100, undefined]) {
                const { loaded, e } = await primed({ ...sys, ...body, stretch: unit ? { ...scales, unit } : scales });
                for (const p of births(e)) Object.assign(p, { vx: 300, vy: 400 }, vz ? { vz } : {});
                loaded?.update(1e-9);
                const long = unit ? 500 * tail : 500 * ((2 * 20) / full + 0.5);
                const ahead = unit ? 500 * lead : (2 * 0.5 * 20 * 500) / full;
                expect(Math.abs(500 * tail - 500 * ((2 * 20) / full + 0.5))).toBeGreaterThan(0.01);
                births(e).forEach((p, i) => {
                    if (e.posData) {
                        const c = corners(e, i);
                        expect(side(c[0], c[1])).toBeCloseTo(long, 3);
                        const head = [(c[0][0] + c[3][0]) / 2 - p.x, (c[0][1] + c[3][1]) / 2 + p.y];
                        expect(Math.hypot(head[0], head[1])).toBeCloseTo(ahead, 3);
                    } else {
                        expect(Math.hypot(placed(p.sprite)[2], placed(p.sprite)[3]) * 4).toBeCloseTo(long, 6);
                        expect(p.sprite.anchor.y).toBeCloseTo(1 - ahead / long, 9);
                    }
                });
            }
        }
    });

    it("scales each axis of a mesh by its own size, the matrix Unity's mesh builders hand their kernel", async () => {
        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0, 0], z: [0, 0, 1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const body = { ...without(base, "startSizeY", "rotOverLifeDegPerSec", "shape"), ...still, rot: 0, mesh, startRotation: { mode: "const", v: 0 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 2 }] } };
        expect(AXES.length).toBe(4);
        expect(AXES.some((r) => Math.abs(r.unit[1]) > 0.1)).toBe(true);
        for (const ram of [true, false]) {
            for (const row of AXES) {
                const [sx, sy, sz] = row.size;
                const frame = [0, 1, 2].flatMap((i) => [0, 1, 2].map((j) => row.unit[4 * j + i]));
                const sys = { ...(ram ? body : without(body, "ram")), alignFrame: frame, startSize: { mode: "const", v: sx }, sizeAxes: { y: { mode: "const", v: sy / sx }, z: { mode: "const", v: sz / sx } } };
                const { emitters } = await build(WORK, [sys, { ...sys, sizeAxes: { y: { mode: "const", v: sy / sx } } }, without(sys, "sizeAxes")]);
                for (const e of emitters) e.update(1e-9);
                const at = (e: AnyE): number[][] => {
                    const p = births(e)[0];
                    const v = ram ? Array.from(e.posData.slice(0, 8) as Float32Array) : buf(p.sprite.geometry, "aVertexPosition");
                    return [0, 1, 2].map((j) => [v[2 * j] - v[6], -(v[2 * j + 1] - v[7])]);
                };
                expect(emitters[0].constructor.name).toBe(ram ? "RamEmitter" : "MeshEmitter");
                const [axes, flat, plain] = emitters.map(at);
                for (let j = 0; j < 3; j++) {
                    expect(axes[j][0]).toBeCloseTo(row.axes[4 * j], 5);
                    expect(axes[j][1]).toBeCloseTo(row.axes[4 * j + 1], 5);
                    expect(plain[j][0]).toBeCloseTo(row.plain[4 * j], 5);
                    expect(plain[j][1]).toBeCloseTo(row.plain[4 * j + 1], 5);
                }
                expect(flat[1]).toEqual(axes[1]);
                expect(flat[2]).toEqual(plain[2]);
                expect(flat[0]).toEqual(plain[0]);
            }
        }
    });

    it("takes a mesh's ranged y and z sizes at one draw", async () => {
        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0, 0], z: [0, 0, 1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const frame = [1, 0, 0.5, 0, 1, 0.25, 0, 0, 1];
        const body = { ...without(base, "startSizeY", "rotOverLifeDegPerSec", "shape"), ...still, rot: 0, mesh, alignFrame: frame, startRotation: { mode: "const", v: 0 } };
        for (const ram of [true, false]) {
            const sys = { ...(ram ? body : without(body, "ram")), sizeAxes: { y: { mode: "const", v: 1 }, z: { mode: "range", min: 1, max: 3 } } };
            const { loaded, emitters } = await build(WORK, [sys]);
            loaded?.update(1e-9);
            const e = emitters[0];
            expect(births(e).length).toBe(5);
            births(e).forEach((p, i) => {
                expect(p.solRand).toBeGreaterThanOrEqual(0);
                const v = ram ? Array.from(e.posData.slice(i * 8, i * 8 + 8) as Float32Array) : buf(p.sprite.geometry, "aVertexPosition");
                expect((v[4] - v[6]) / 0.5).toBeCloseTo(20 * (1 + 2 * p.solRand), 3);
                expect(v[2] - v[6]).toBeCloseTo(0, 5);
            });
            expect(new Set(births(e).map((p) => p.solRand)).size).toBe(5);
        }
    });
});

describe("the renderer's own reads", () => {
    const f = Math.fround;
    type Sheet = Parameters<typeof WORK.sheetLane>[0];
    type Pick = [number, number, number];
    const LANES = SHEETS.lanes as unknown as { sheet: Sheet; pick: Pick; pct: number; lane: number }[];
    const body = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 1 }, startSize: { mode: "const", v: 20 }, stepAge: true };
    const corners = (e: AnyE, i: number) => [0, 1, 2, 3].map((k) => [e.posData[i * 8 + k * 2], e.posData[i * 8 + k * 2 + 1]]);
    const flat = (v: number) => [
        { t: 0, v },
        { t: 1, v },
    ];
    const ramp = (to: number) => [
        {
            t: 0,
            v: 0,
            k: {
                keys: [
                    [0, 0, to, to],
                    [1, to, to, to],
                ],
                s: 1,
                m: 1,
                p: true,
            },
        },
        { t: 1, v: to },
    ];

    it("reads the sheet's value and its cell as Unity's update and tile routine do", () => {
        expect(LANES.length).toBeGreaterThan(50);
        for (const row of LANES) expect(WORK.sheetLane(row.sheet, row.pick, row.pct)).toBe(row.lane);
        for (const row of SHEETS.cells) expect(WORK.sheetCell({ tilesX: row.tiles[0], tilesY: row.tiles[1] }, row.lane)).toBe(row.cell);
        const kinds = new Set(LANES.map((r) => [r.sheet.frameOverTime?.[0].k ? (r.sheet.frameOverTime[0].k.p ? "poly" : "keys") : "flat", r.sheet.frameMin ? "two" : "one", r.sheet.startFrame?.mode ?? "none", r.sheet.row === undefined ? "sheet" : "row"].join(" ")));
        for (const kind of ["flat one const sheet", "flat one range sheet", "flat one range row", "flat two const sheet", "flat two const row", "flat two range sheet", "poly one const sheet", "keys one const sheet", "poly two range row", "poly one curve row", "flat one rangeCurve sheet", "keys two rangeCurve row"])
            expect(kinds).toContain(kind);
        expect(LANES.some((r) => r.sheet.row === "random" && r.pick[2] > 0)).toBe(true);
        expect(LANES.some((r) => r.pct === 100) && LANES.some((r) => r.pct === 0)).toBe(true);
        expect(SHEETS.cells.some((r) => r.cell === r.tiles[0] * r.tiles[1] - 1)).toBe(true);
    });

    it("turns a frame curve's time by the cycles, a constant frame's value beside a constant start, and nothing of a frame between two constants", () => {
        const curved: Sheet = { tilesX: 4, tilesY: 4, cycles: 2, frameOverTime: ramp(0.5) };
        expect(WORK.sheetLane(curved, [0, 0, 0], 60)).toBeCloseTo(0.1, 6);
        expect(WORK.sheetCell(curved, WORK.sheetLane(curved, [0, 0, 0], 60))).toBe(1);
        expect(WORK.storyCell(curved, [0, 0, 0], 0.6)).toBe(9);
        expect(WORK.sheetLane({ ...curved, cycles: 1 }, [0, 0, 0], 100)).toBe(0);
        expect(WORK.sheetLane({ ...curved, cycles: 1 }, [0, 0, 0], -5)).toBe(0);
        const between: Sheet = { tilesX: 2, tilesY: 2, cycles: 3, frameOverTime: flat(0.9), frameMin: flat(0.1) };
        expect(WORK.sheetLane(between, [0.5, 0, 0], 40)).toBe(f(f(0.1) + f(0.5 * f(f(0.9) - f(0.1)))));
        expect(WORK.sheetLane(between, [0.5, 0, 0], 40)).toBe(WORK.sheetLane({ ...between, cycles: 1 }, [0.5, 0, 0], 40));
        const fixed: Sheet = { tilesX: 2, tilesY: 2, cycles: 3, frameOverTime: flat(0.3) };
        expect(WORK.sheetLane(fixed, [0, 0, 0], 40)).toBe(f(f(0.3) * 3));
        expect(WORK.sheetLane({ ...fixed, startFrame: { mode: "const", v: 0.25 } }, [0, 0, 0], 40)).toBe(f(f(f(0.25) + f(f(0.3) * 3)) - 1));
        expect(WORK.sheetLane({ ...fixed, startFrame: { mode: "range", min: 0, max: 0.5 } }, [0, 0.5, 0], 40)).toBe(f(f(0.25) + f(0.3)));
        const rows: Sheet = { tilesX: 4, tilesY: 4, cycles: 1, frameOverTime: flat(0.5), row: 2 };
        expect(WORK.sheetLane(rows, [0, 0, 0], 10)).toBe(0.625);
        expect(WORK.sheetLane({ ...rows, row: "random" }, [0, 0, 3], 10)).toBe(0.875);
        expect(WORK.sheetLane({ ...rows, tilesX: 5, tilesY: 5, row: 1 }, [0, 0, 0], 10)).toBe(f(f(f(f(f(1 / 25) * 5) + 0) - 0) * 0.5));
        expect(WORK.sheetLane({ ...rows, tilesX: 5, tilesY: 5, row: "random" }, [0, 0, 1], 10)).toBeCloseTo(0.3, 6);
        expect(WORK.sheetLane({ ...rows, cycles: 3 }, [0, 0, 0], 10)).toBe(0.625);
        expect(WORK.sheetLane({ ...rows, row: 9 }, [0, 0, 0], 10)).toBe(0.875);
        expect(WORK.sheetLane({ ...rows, row: -3 }, [0, 0, 0], 10)).toBe(0.125);
        expect(WORK.sheetCell(rows, 0.625)).toBe(10);
        expect(WORK.sheetCell(rows, 1)).toBe(15);
        expect(WORK.sheetCell({ tilesX: 5, tilesY: 3 }, f(1 / 3))).toBe(Math.floor(f(15 * f(1 / 3))));
    });

    it("draws a story sheet by that value in both emitters, and by the older read without the field", async () => {
        const curved = { tilesX: 2, tilesY: 2, cycles: 2, frameOverTime: ramp(0.5) };
        const drawn = { ...curved, frameMin: ramp(0.25), startFrame: { mode: "range", min: 0, max: 1 } };
        for (const sheet of [curved, drawn]) {
            for (const sys of [quad, { ...ramQuad, ram: { ...RAM, sheetRam: true } }] as Sys[]) {
                for (const stepAge of [true, false]) {
                    const { loaded, emitters } = await build(WORK, [{ ...sys, ...body, stepAge, sheet }]);
                    loaded?.update(1e-9);
                    const e = emitters[0] as AnyE;
                    for (const p of births(e)) Object.assign(p, { pct: 60, age: 0.6 * p.life });
                    loaded?.update(1e-9);
                    expect(births(e).length).toBe(6);
                    births(e).forEach((p, q) => {
                        const now = WORK.sheetCell(sheet, WORK.sheetLane(sheet as Sheet, p.sheetPick ?? [0, 0, 0], p.pct));
                        const old = p.sheetPick ? WORK.storyCell(sheet as Sheet, p.sheetPick, p.age / p.life) : Math.floor(WORK.sampleCurve(sheet.frameOverTime, 0.6) * 2 * 4) % 4;
                        const cell = stepAge ? now : old;
                        if (!p.sheetPick) expect([now, old]).toEqual([0, 2]);
                        expect(!!p.sheetPick).toBe(sheet === drawn);
                        if (e.uvData) expect([0, 1].map((o) => Math.min(...[0, 2, 4, 6].map((k) => e.uvData[q * 8 + k + o])))).toEqual([(cell % 2) / 2, 1 - (Math.floor(cell / 2) + 1) / 2]);
                        else expect((p.sprite.texture.frame.y / 2) * 2 + p.sprite.texture.frame.x / 2).toBe(cell);
                    });
                }
            }
        }
    });

    it("spends the same random draws on a sheet with and without the field", async () => {
        const sheet = { tilesX: 2, tilesY: 2, cycles: 2, frameOverTime: flat(0.9), frameMin: flat(0), startFrame: { mode: "range", min: 0, max: 1 }, row: "random" };
        for (const sys of [quad, ramQuad]) {
            const looped = { ...sys, sheet, lifetime: { mode: "range", min: 0.2, max: 0.6 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
            const a = await run(WORK, [looped], 30);
            const b = await run(WORK, [{ ...looped, stepAge: true }], 30);
            expect(a.drawsAt).toEqual(b.drawsAt);
            expect(a.drawsAt[29]).toBeGreaterThan(60);
        }
    });

    it("takes a billboard's turn through Unity's own sine and cosine", async () => {
        expect(TURNS.length).toBeGreaterThan(80);
        for (const row of TURNS) expect(WORK.quadTurn(row.turn, row.three)).toEqual([row.cos, row.sin]);
        expect(TURNS.some((r) => r.three) && TURNS.some((r) => !r.three)).toBe(true);
        expect(TURNS.some((r) => r.cos !== f(Math.cos(r.turn))) && TURNS.some((r) => r.sin !== f(Math.sin(r.turn)))).toBe(true);
        expect(TURNS.some((r) => Math.abs(r.turn) > 100) && TURNS.some((r) => r.turn < 0)).toBe(true);
        expect(TURNS.some((r) => WORK.quadTurn(r.turn, !r.three)[1] !== r.sin)).toBe(true);
        for (const turned of [33, -127.5, 4000]) {
            for (const stepAge of [true, false]) {
                const { loaded, emitters } = await build(WORK, [{ ...ramQuad, ...body, stepAge, startRotation: { mode: "const", v: turned } }]);
                loaded?.update(1e-9);
                const e = emitters[0] as AnyE;
                const seen = WORK.quadTurn(-turned * (Math.PI / 180));
                const [c, s] = stepAge ? [seen[0], -seen[1]] : [Math.cos((turned * Math.PI) / 180), Math.sin((turned * Math.PI) / 180)];
                births(e).forEach((p, i) => {
                    expect(p.rot).toBe(turned);
                    const at = corners(e, i);
                    expect(at[1][0] - at[0][0]).toBeCloseTo(20 * c, 4);
                    expect(at[0][0]).toBe(f(p.x + -10 * c - -10 * -s));
                    expect(at[0][1]).toBe(f(-p.y + -10 * -s + -10 * c));
                    expect(at[2][0]).toBe(f(p.x + 10 * c - 10 * -s));
                });
                expect(births(e).length).toBe(6);
            }
        }
    });

    it("lays the stretched quad's side by Unity's cross product and refined estimate", async () => {
        expect(SIDES.length).toBeGreaterThan(50);
        for (const row of SIDES) expect(WORK.stretchSide(row.head, row.tail)).toEqual(row.side);
        expect(SIDES.some((r) => r.side[0] === 0 && r.side[1] === 0 && r.head.some((c, i) => c !== r.tail[i]))).toBe(true);
        expect(SIDES.some((r) => Math.hypot(r.side[0], r.side[1]) !== 1 && r.side[0] !== 0)).toBe(true);
        expect(WORK.stretchSide([0, 0, 1], [3e-16, 0, 1])).toEqual([0, 0]);
        const [sx, sy] = WORK.stretchSide([0, 0, 1], [-3, -4, 1]);
        expect(sx).toBeCloseTo(-0.8, 6);
        expect(sy).toBeCloseTo(0.6, 6);
        expect(WORK.stretchSide([0, 0, 1], [-3, -4, 1])).toEqual(WORK.stretchSide([0, 0, -1], [3, 4, -1]).map((v) => v));
        const scales = { lengthScale: 2, velocityScale: 0.5, cameraVelocityScale: 0 };
        const back = { lengthScale: -2, velocityScale: 0, cameraVelocityScale: 0 };
        for (const [sys, vz, laid] of [
            [ramQuad, 0, scales],
            [quad, 0, scales],
            [quad, 1200, scales],
            [ramQuad, -700, scales],
            [ramQuad, 0, back],
            [quad, 0, back],
        ] as [Sys, number, typeof scales][]) {
            const sides: number[][] = [];
            for (const unit of [100, undefined]) {
                const { loaded, emitters } = await build(WORK, [{ ...sys, ...body, renderMode: "stretch", stretchHead: true, pivot: [0, 0.5], stretch: unit ? { ...laid, unit } : laid }]);
                loaded?.update(1e-9);
                const e = emitters[0] as AnyE;
                for (const p of births(e)) Object.assign(p, { vx: 300, vy: 400 }, vz ? { vz } : {});
                loaded?.update(1e-9);
                const p = births(e)[0];
                const way = e.posData ? [corners(e, 0)[0][0] - corners(e, 0)[3][0], corners(e, 0)[0][1] - corners(e, 0)[3][1]] : placed(p.sprite).slice(0, 2);
                sides.push(way.map((c) => c / Math.hypot(way[0], way[1])));
            }
            expect(sides[0][0]).toBeCloseTo(sides[1][0], 5);
            expect(sides[0][1]).toBeCloseTo(sides[1][1], 5);
            expect(Math.abs(sides[0][0])).toBeCloseTo(0.8, 5);
        }
        for (const sys of [ramQuad, quad] as Sys[]) {
            for (const unit of [100, undefined]) {
                const { loaded, emitters } = await build(WORK, [{ ...sys, ...body, renderMode: "stretch", stretchHead: true, stretch: unit ? { ...scales, unit } : scales }]);
                loaded?.update(1e-9);
                const e = emitters[0] as AnyE;
                for (const p of births(e)) Object.assign(p, { vx: 3e-14, vy: 4e-14 });
                loaded?.update(1e-9);
                const wide = e.posData ? Math.hypot(corners(e, 0)[0][0] - corners(e, 0)[3][0], corners(e, 0)[0][1] - corners(e, 0)[3][1]) : Math.hypot(...placed(births(e)[0].sprite).slice(0, 2)) * 4;
                expect(wide).toBeCloseTo(unit ? 0 : 20, 6);
            }
        }
        const deep = { ...quad, ...body, renderMode: "stretch", stretchHead: true, startSpeed: { mode: "const", v: 50 }, pos: [300, 0], depth: { cam: 1000, unit: 100, z: 0 }, spawn3: { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], rot: [1, 0, 0, 0, 0.6, 0.8, 0, -0.8, 0.6], scale: [0, 0, 1] } };
        const seen: number[][] = [];
        for (const unit of [100, undefined]) {
            const { loaded, emitters } = await build(WORK, [{ ...deep, stretch: unit ? { ...scales, unit } : scales }]);
            let top: PIXI.Container = emitters[0].container;
            while (top.parent) top = top.parent;
            const view = new PIXI.Container();
            (view as { storyView?: boolean }).storyView = true;
            view.addChild(top);
            loaded?.update(1e-6);
            const m = placed(births(emitters[0])[0].sprite);
            seen.push([m[0] / Math.hypot(m[0], m[1]), m[1] / Math.hypot(m[0], m[1])]);
        }
        expect(seen[0][0]).toBeCloseTo(seen[1][0], 5);
        expect(seen[0][1]).toBeCloseTo(seen[1][1], 5);
        expect(Math.abs(seen[0][1])).toBeGreaterThan(0.1);
        expect(Math.abs(seen[0][0])).toBeGreaterThan(0.1);
    });

    it("reads a trail's size and colour over the particle's life on the carried percent", async () => {
        const joints = { width: 100, size: 1, min: 0, cam: 10000, unit: 100, full: 0 };
        const trail = { ratio: 1, lifetime: 1, minVertexDistance: 0, dieWithParticles: true, blend: "additive", sizeAffectsWidth: true, inheritParticleColor: false, textureMode: 0, tint: [1, 1, 1, 1], tex: 0, joints };
        for (const stepAge of [true, false]) {
            const sys = { ...ramQuad, ...body, stepAge, arrayOrder: 0.3, sizeOverLife: ramp(1), trail: { ...trail, mode: "ribbon", ribbonCount: 1 } };
            const { loaded, emitters } = await build(WORK, [sys, { ...sys, trail: { ...trail, mode: "perParticle" } }]);
            loaded?.update(1e-9);
            const [ribbon, each] = emitters as AnyE[];
            for (const e of emitters) for (const p of births(e)) Object.assign(p, { pct: 25, age: 0.9 * p.life });
            const seen = vi.spyOn(ribbon.ribbon, "joints");
            const grown = vi.spyOn(each, "trailGrow");
            loaded?.update(1e-9);
            const sizes = (seen.mock.calls[0][0] as AnyE[]).map((q) => q.size);
            expect(sizes.length).toBe(6);
            for (const size of sizes) expect(size).toBeCloseTo(20 * (stepAge ? 0.25 : 0.9), 4);
            expect(grown.mock.calls.length).toBeGreaterThan(0);
            for (const call of grown.mock.calls) expect(call[1]).toBeCloseTo(stepAge ? 0.25 : 0.9, 6);
            if (stepAge) for (const call of grown.mock.calls) expect(call[1]).toBe(WORK.pctLife((call[0] as AnyE).pct));
        }
    });
});

describe("the renderer's colour bytes and a sprite's turn", () => {
    type Keys = { c: number[][]; a: number[][]; fixed?: boolean };
    type Row = { keys: Keys; keysMin?: Keys; table: { t: number[]; c: number[][]; r: number[] }; reads: [number, number, number[], number[]][] };
    const ROWS = GRADS.rows as unknown as Row[];
    const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const rgba = (b: number[]) => ({ r: b[0] / 255, g: b[1] / 255, b: b[2] / 255, a: b[3] / 255 });
    const life = (row: Row, stops: unknown[] = []) => ({ mode: "gradient", stops, keys: row.keys, keysMin: row.keysMin }) as Parameters<typeof WORK.storyTint>[0];
    const body = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 1 }, startSize: { mode: "const", v: 20 } };
    const plain = ROWS.findIndex((r) => !r.keys.fixed && !r.keysMin && r.keys.a.length > 2 && r.reads.some((q) => q[3].some((v, i) => v !== 0 && v !== q[2][i])));
    const drawn = (e: AnyE, p: AnyE, i: number) => (e.colData ? Array.from(e.colData.slice(i * 16, i * 16 + 4) as Float32Array) : [(p.sprite.tint >> 16) / 255, ((p.sprite.tint >> 8) & 255) / 255, (p.sprite.tint & 255) / 255, p.sprite.alpha]);

    it("builds Colour over Lifetime's table as Unity does: merged key times, byte colours, refined reciprocals", () => {
        expect(ROWS.length).toBeGreaterThan(60);
        for (const row of ROWS) {
            const tb = WORK.gradTable(row.keys);
            expect(tb.t.map(bits)).toEqual(row.table.t);
            expect(tb.c).toEqual(row.table.c);
            expect(tb.r.map(bits)).toEqual(row.table.r);
        }
        expect(ROWS.some((r) => r.keys.fixed) && ROWS.some((r) => r.keysMin)).toBe(true);
        expect(ROWS.some((r) => r.table.t.some((t, i) => i > 0 && t - r.table.t[i - 1] === 1))).toBe(true);
        expect(ROWS.some((r) => r.keys.c[0][0] > 0 && r.keys.a[0][0] > 0)).toBe(true);
        expect(ROWS.some((r) => r.keys.c.some((k) => k.slice(1).some((v) => v > 1 || v < 0)))).toBe(true);
        expect(ROWS.some((r) => r.table.t.length > 9)).toBe(true);
        const keys = { c: [[0, 1, 1, 1]], a: [[0, 1]] };
        expect(WORK.gradTable(keys)).toBe(WORK.gradTable(keys));
        expect(WORK.gradTable({ c: [], a: [] }).t).toEqual([1]);
    });

    it("reads the table in bytes and multiplies the start colour in bytes, on every engine read", () => {
        let reads = 0;
        for (const row of ROWS)
            for (const [pct, u, start, out] of row.reads) {
                expect(WORK.storyTint(life(row), pct, u, rgba(start))).toEqual(out);
                reads++;
            }
        expect(reads).toBeGreaterThan(900);
        const all = ROWS.flatMap((r) => r.reads);
        expect(all.some((q) => q[0] === 0) && all.some((q) => q[0] === 100)).toBe(true);
        expect(all.some((q) => q[2].some((v, i) => v > 0 && v < 255 && q[3][i] > 0 && q[3][i] < v))).toBe(true);
    });

    it("holds what the law does not cover: other states, a drawn gradient, 13 or more key times, Fixed between two gradients", () => {
        const white = { r: 1, g: 1, b: 1, a: 1 };
        const two = { c: [[0, 1, 1, 1]], a: [[0, 1]] };
        expect(WORK.storyTint(null, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "color", r: 1, g: 1, b: 1, a: 1 }, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: two, pick: true }, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: two }, 50, 0, white)).toEqual([255, 255, 255, 255]);
        const wide = (n: number) => ({ c: [[0, 1, 1, 1]], a: Array.from({ length: n }, (_, i) => [1000 * (i + 1), i % 2]) });
        expect(WORK.gradTable(wide(11)).t.length).toBe(13);
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: wide(11) }, 50, 0, white)).not.toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: wide(12) }, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: two, keysMin: wide(12) }, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: two, keysMin: { ...two, fixed: true } }, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: { ...two, fixed: true }, keysMin: two }, 50, 0, white)).toBeNull();
        expect(WORK.storyTint({ mode: "gradient", stops: [], keys: two, keysMin: two }, 50, 0.5, white)).toEqual([255, 255, 255, 255]);
    });

    it("reads an export without the key tracks from its stops, every stop a key of both tracks", () => {
        const stops = [
            { t: 0, r: 1, g: 0.5, b: 0, a: 0 },
            { t: 0.25, r: 1, g: 0.5, b: 0, a: 1 },
            { t: 1, r: 0, g: 0.5, b: 1, a: 0 },
        ];
        const keys = { c: stops.map((s) => [Math.round(s.t * 65535), s.r, s.g, s.b]), a: stops.map((s) => [Math.round(s.t * 65535), s.a]) };
        const start = { r: 0.5, g: 1, b: 1, a: 0.75 };
        for (const pct of [0, 10, 25, 60, 99.5])
            for (const u of [0, 0.4]) {
                expect(WORK.storyTint({ mode: "gradient", stops }, pct, u, start)).toEqual(WORK.storyTint({ mode: "gradient", stops: [], keys }, pct, u, start));
                expect(WORK.storyTint({ mode: "gradient", stops: [], stopsMin: stops, keys }, pct, u, start)).toEqual(WORK.storyTint({ mode: "gradient", stops: [], keys, keysMin: keys }, pct, u, start));
            }
        expect(WORK.storyTint({ mode: "gradient", stops }, 10, 0, start)).toEqual([128, 128, 0, 76]);
        expect(WORK.storyTint({ mode: "gradient", stops, keys: { c: [[0, 1, 1, 1]], a: [[0, 1]] } }, 10, 0, start)).toEqual([128, 255, 255, 191]);
    });

    it("draws those bytes in both emitters under the step's age, and the float product without it", async () => {
        expect(plain).toBeGreaterThanOrEqual(0);
        for (const row of [ROWS[plain], ROWS.find((r) => r.keys.fixed), ROWS.find((r) => r.keysMin)] as Row[]) {
            const read = row.reads.find((q) => q[0] > 0 && q[0] < 100 && q[3].some((v, i) => v !== q[2][i])) ?? row.reads[0];
            const stops = [
                { t: 0, r: 1, g: 1, b: 1, a: 1 },
                { t: 1, r: 0.5, g: 0.25, b: 1, a: 0 },
            ];
            for (const sys of [quad, ramQuad] as Sys[]) {
                for (const stepAge of [true, false]) {
                    const startColor = { mode: "color", ...rgba(read[2]) };
                    const { loaded, emitters } = await build(WORK, [{ ...sys, ...body, stepAge, startColor, colorOverLife: life(row, stops) }]);
                    loaded?.update(1e-9);
                    const e = emitters[0] as AnyE;
                    for (const p of births(e)) {
                        expect(p.mix !== undefined).toBe(stepAge && !!row.keysMin);
                        Object.assign(p, { pct: read[0], rand: p.mix === undefined ? read[1] : 1 - read[1], age: 0.3 * p.life });
                        if (p.mix !== undefined) p.mix = read[1];
                    }
                    loaded?.update(1e-9);
                    expect(births(e).length).toBe(6);
                    births(e).forEach((p, i) => {
                        const got = drawn(e, p, i);
                        const want = stepAge ? read[3].map((v) => v / 255) : [1 - 0.3 * 0.5, 1 - 0.3 * 0.75, 1, 0.7].map((v, k) => v * (read[2][k] / 255));
                        for (let k = 0; k < 4; k++) {
                            if (stepAge && (e.colData || k === 3)) expect(got[k]).toBe(e.colData ? Math.fround(want[k]) : want[k]);
                            else if (stepAge) expect(Math.round(got[k] * 255)).toBe(read[3][k]);
                            else expect(got[k]).toBeCloseTo(want[k], k === 3 || e.colData ? 6 : 2);
                        }
                    });
                }
            }
        }
    });

    it("spends one more random draw a birth on the mix between two gradients under the field, and the same on one gradient", async () => {
        const row = ROWS.find((r) => r.keysMin) as Row;
        const stops = [
            { t: 0, r: 1, g: 1, b: 1, a: 1 },
            { t: 1, r: 0.5, g: 0.25, b: 1, a: 0 },
        ];
        for (const sys of [quad, ramQuad]) {
            const looped = { ...sys, colorOverLife: { ...life(row, stops), stopsMin: stops }, lifetime: { mode: "range", min: 0.2, max: 0.6 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [] } };
            const a = await run(WORK, [looped], 30);
            const b = await run(WORK, [{ ...looped, stepAge: true }], 30);
            const per = a.drawsAt[0];
            expect(b.drawsAt.map((n) => n * per)).toEqual(a.drawsAt.map((n) => n * (per + 1)));
            expect(a.drawsAt[29]).toBeGreaterThan(60);
            const single = { ...looped, colorOverLife: life(ROWS[plain], stops) };
            expect((await run(WORK, [{ ...single, stepAge: true }], 30)).drawsAt).toEqual((await run(WORK, [single], 30)).drawsAt);
        }
    });

    it("places a sprite billboard by Unity's cosine and sine of its turn, and by PIXI's own without the field", async () => {
        for (const turned of [33, -127.5, 4000]) {
            for (const stepAge of [true, false]) {
                const { loaded, emitters } = await build(WORK, [{ ...quad, ...body, stepAge, startSizeY: { mode: "const", v: 30 }, startRotation: { mode: "const", v: turned }, pivot: [0.25, -0.1] }]);
                loaded?.update(1e-9);
                const e = emitters[0] as AnyE;
                expect(births(e).length).toBe(6);
                const seen = WORK.quadTurn(-turned * (Math.PI / 180));
                const [c, s] = [seen[0], -seen[1]];
                const th = -turned * (Math.PI / 180);
                for (const p of births(e)) {
                    const sp = p.sprite;
                    const [k, ky] = [20 / 4, 30 / 4];
                    expect([sp.scale.x, sp.scale.y]).toEqual([k, ky]);
                    expect(sp.rotation).toBe(th);
                    const want = stepAge ? [c * k, -s * k, s * ky, c * ky, p.x, -p.y] : [Math.cos(th) * k, Math.sin(th) * k, -Math.sin(th) * ky, Math.cos(th) * ky, p.x, -p.y];
                    expect(placed(sp)).toEqual(want);
                    sp.updateTransform();
                    const w = sp.worldTransform;
                    const up = sp.parent.worldTransform;
                    expect(w.a).toBe(want[0] * up.a + want[1] * up.c);
                    expect(w.c).toBe(want[2] * up.a + want[3] * up.c);
                    sp.calculateVertices();
                    const [w0, h0] = [-sp.anchor.x * 4, -sp.anchor.y * 4];
                    expect(sp.vertexData[0]).toBe(Math.fround(w.a * w0 + w.c * h0 + w.tx));
                    expect(sp.vertexData[1]).toBe(Math.fround(w.d * h0 + w.b * w0 + w.ty));
                }
                if (stepAge) expect([c, s]).not.toEqual([Math.cos(-th), Math.sin(-th)]);
                const p = births(e)[0];
                p.rot += 10;
                loaded?.update(1e-9);
                const m = placed(p.sprite);
                if (stepAge) expect(m[0]).toBe(WORK.quadTurn(p.rot * (Math.PI / 180))[0] * 5);
                p.sprite.updateTransform();
                expect(p.sprite.worldTransform.a).toBe(m[0] * p.sprite.parent.worldTransform.a + m[1] * p.sprite.parent.worldTransform.c);
            }
        }
        const odd = [33, 47, 121, 200.5, 310, 77.7].find((d) => WORK.quadTurn(-d * (Math.PI / 180))[1] !== WORK.quadTurn(-d * (Math.PI / 180), true)[1]) as number;
        expect(odd).toBeGreaterThan(0);
        const deep = await build(WORK, [{ ...quad, ...body, stepAge: true, startRotation: { mode: "const", v: odd }, startRotation3: {} }]);
        deep.loaded?.update(1e-9);
        const turn3 = WORK.quadTurn(-odd * (Math.PI / 180), true);
        expect(placed(births(deep.emitters[0] as AnyE)[0].sprite).slice(0, 2)).toEqual([turn3[0] * 5, turn3[1] * 5]);
        const moved = await build(WORK, [{ ...quad, ...body, stepAge: true, startRotation: { mode: "const", v: 33 } }]);
        moved.loaded?.update(1e-9);
        const sp = births(moved.emitters[0] as AnyE)[0].sprite;
        sp.pivot.set(3, -2);
        moved.loaded?.update(1e-9);
        const m = placed(sp);
        expect([m[4], m[5]]).toEqual([sp.position.x - (3 * m[0] + -2 * m[2]), sp.position.y - (3 * m[1] + -2 * m[3])]);
    });
});

describe("a particle trail in single precision", () => {
    const f = Math.fround;
    const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const flt = (b: number) => new Float32Array(new Uint32Array([b]).buffer)[0];
    const same = (v: number, b: number) => (Number.isNaN(v) ? Number.isNaN(flt(b)) : bits(v) === b);
    const xf = (m: number[], p: number[]) => [0, 1, 2].map((i) => f(f(f(m[i] * p[0]) + f(m[4 + i] * p[1])) + f(f(m[8 + i] * p[2]) + m[12 + i])));
    const SIDES = SINGLE.sides as { P: number[][]; half: number; side: number[][]; miter: number[][]; dist: number[]; total: number }[];
    const STRIPS = SINGLE.strips as { cam: number[]; back: number[]; mode: number; shift: number; half: number; widths: number[]; head: number[]; dead: boolean; ring: number[][]; clock: number; life: number; verts: number[][] }[];
    const single = <T>(run: () => T): T => {
        WORK.J.single = true;
        try {
            return run();
        } finally {
            WORK.J.single = false;
        }
    };

    it("gives the side routine's arrays to the bit: sides, miters, distances and their sum", () => {
        expect(SIDES.length).toBeGreaterThan(50);
        for (const row of SIDES) {
            const s = WORK.jointSides32(row.P, row.half);
            expect(s.dist.map(bits)).toEqual(row.dist);
            expect(bits(s.total)).toBe(row.total);
            expect(s.side.length).toBe(row.side.length);
            expect(s.miter.length).toBe(row.miter.length);
            expect(s.side.map((q, i) => same(q[0], row.side[i][0]) && same(q[1], row.side[i][1]))).toEqual(row.side.map(() => true));
            expect(s.miter.map((q, i) => same(q[0], row.miter[i][0]) && same(q[1], row.miter[i][1]))).toEqual(row.miter.map(() => true));
        }
        expect(SIDES.some((r) => WORK.jointSides32(r.P, r.half).side.some((q) => Number.isNaN(q[0])))).toBe(true);
        expect(SIDES.some((r) => r.P.length === 2) && SIDES.some((r) => r.P.length > 9) && SIDES.some((r) => r.half === 0)).toBe(true);
        const far = SIDES.filter((r) => r.P.length > 3 && r.half > 0 && !r.side.flat().some((b) => Number.isNaN(flt(b))));
        const old = far.map((r) => WORK.jointSides(r.P, 2 * r.half));
        expect(far.some((r, i) => WORK.jointSides32(r.P, r.half).miter.some((m, k) => m[0] !== old[i].off[k + 1][0]))).toBe(true);
    });

    it("writes the trail job's vertices to the bit from a ring, its clock and the camera", () => {
        expect(STRIPS.length).toBeGreaterThan(50);
        let verts = 0;
        for (const row of STRIPS) {
            const ring = row.ring;
            const line = [row.dead ? ring[ring.length - 1].slice(0, 3) : row.head, ...ring.map((q) => q.slice(0, 3)).reverse()];
            const n = line.length;
            if (ring.length >= 2) {
                const k = WORK.jointPull(row.clock, row.life, ring[0][3], ring[1][3]);
                line[n - 1] = line[n - 1].map((v, c) => f(v + f(f(line[n - 2][c] - v) * k)));
            }
            const v = WORK.jointVerts(
                line.map((p) => xf(row.cam, p)),
                row.half,
                row.mode,
                (_, k) => row.widths[k],
                row.shift,
            );
            const got: number[][] = [];
            for (let k = 0; k < n; k++) {
                const [a, b] = [
                    [...xf(row.back, v.a[k]), v.u[k], 1],
                    [...xf(row.back, v.b[k]), v.u[k], 0],
                ];
                got.push(...(k ? [a] : [a, a]), ...(k < n - 1 ? [b] : [b, b]));
            }
            expect(got.length).toBe(row.verts.length);
            expect(got.map((g, i) => g.every((x, c) => same(x, row.verts[i][c])))).toEqual(got.map(() => true));
            verts += got.length;
        }
        expect(verts).toBeGreaterThan(500);
        for (const mode of [0, 1, 2, 3]) expect(STRIPS.some((r) => r.mode === mode)).toBe(true);
        expect(STRIPS.some((r) => r.shift !== 0) && STRIPS.some((r) => r.dead) && STRIPS.some((r) => r.ring.length === 1)).toBe(true);
        expect(STRIPS.some((r) => new Set(r.widths).size > 1)).toBe(true);
        expect(WORK.jointPull(2, 0.5, 1.25, 1.75)).toBe(0.5);
        expect(WORK.jointPull(2, 0.5, 1.75, 1.9)).toBe(0);
        expect(WORK.jointPull(2, 0.5, 1, 1.25)).toBe(1);
        expect(WORK.jointPull(2, 0.5, 1.5, 1.5)).toBeNaN();
    });

    it("lays a point and lets one go on the update's own single-precision tests", () => {
        const FAR = SINGLE.far as [number[], number[], number, boolean][];
        const GONE = SINGLE.expire as [number[], number, number, number][];
        expect(FAR.length).toBeGreaterThan(30);
        for (const [q, at, min, laid] of FAR) expect(WORK.jointFar(q, at, min)).toBe(laid);
        expect(FAR.some((r) => r[3]) && FAR.some((r) => !r[3] && r[2] > 0)).toBe(true);
        expect(WORK.jointFar([0, 0, 0], [0.1000000015, 0, 0], f(0.1))).toBe(false);
        expect(0.1000000015 ** 2 > f(0.1) ** 2).toBe(true);
        expect(WORK.jointFar([1, 2, 3], [1, 2, 3], 0)).toBe(false);
        for (const [times, now, life, kept] of GONE) {
            const hist = [...times].reverse().flatMap((t) => [0, 0, t]);
            const zs = times.map(() => 0);
            const n = single(() => WORK.jointLine(hist, zs, [0, 0, 0], now, life));
            expect(n ? n - 1 : 0).toBe(kept);
            expect(zs.length).toBe(kept);
        }
        expect(GONE.some((r) => r[3] < r[0].length) && GONE.some((r) => r[3] === 0) && GONE.some((r) => r[3] === r[0].length)).toBe(true);
        const lay = (on: boolean) => {
            const [hist, zs, last] = [[0, 0, 0], [0], [0, 0, 0, 0, 0.01]];
            const run = () => WORK.layJoint(hist, zs, last, 10.00000015, 0, 0, 0.01, f(0.1), 0.01, 5, [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01]);
            if (on) single(run);
            else run();
            return zs.length;
        };
        expect([lay(false), lay(true)]).toEqual([2, 1]);
        const pulled = (on: boolean) => {
            const run = () => WORK.jointLine([10, 0, 1.4, 0, 0, 1.2], [0, 0], [20, 0, 0], 1.7, 0.4);
            expect(on ? single(run) : run()).toBe(3);
            return WORK.J.line[6];
        };
        expect(pulled(true)).toBe(f(10 * WORK.jointPull(1.7, 0.4, 1.2, 1.4)));
        expect(pulled(false)).toBe(10 * ((1.7 - 0.4 - 1.2) / (1.4 - 1.2)));
        expect(pulled(true)).not.toBe(pulled(false));
        const [h2, z2, l2] = [[1000, 0, 0], [0], [1000, 0, 0, 0, 0.01]];
        single(() => WORK.layJoint(h2, z2, l2, 1010.00000015, 0, 0, 0.01, f(0.1), 0.01, 5, [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01]));
        expect(z2.length).toBe(2);
        const [hist, zs] = [
            [0, 0, 1.75, 0, 0, 1.25, 0, 0, f(1.2)],
            [0, 0, 0],
        ];
        expect(WORK.jointLine([...hist], [...zs], [0, 0, 0], 1.75 + 2e-8, 0.5)).toBe(3);
        expect(single(() => WORK.jointLine([...hist], [...zs], [0, 0, 0], 1.75 + 2e-8, 0.5))).toBe(4);
    });

    it("lays the strip through that law under the step's age: px in, camera units in single precision, px out", async () => {
        const j = { width: 100, size: 1, min: 0, cam: 10000, unit: 100, full: 0 };
        const line = [0, 0, 0, 37.5, 12.25, 3, 61, 80.5, -2, 140.75, 95, 0, 150, 240.5, 1];
        const half = (t: number, k: number) => 6 + 4 * t + k;
        const tint = (t: number) => [t, 1, 1, 1];
        const span = (cam: number[], unit: number, mode: number) => {
            const t = [f(-cam[0] / unit), f(cam[1] / unit), f(-cam[2] / unit)];
            const world = [0, 1, 2, 3, 4].map((k) => [line[k * 3] / unit, line[k * 3 + 1] / unit, line[k * 3 + 2] / unit]);
            return WORK.jointSpan(world, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, t[0], t[1], t[2], 1], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -1, 0, -t[0], -t[1], t[2], 1], 30 / unit / 2, mode, (u, k) => (2 * half(u, k)) / unit);
        };
        for (const mode of [0, 1, 2, 3]) {
            const laid = (on: boolean) => {
                WORK.J.line.splice(0, WORK.J.line.length, ...line);
                const ok = on ? single(() => WORK.jointStrip(5, j, null, 30, mode, half, tint)) : WORK.jointStrip(5, j, null, 30, mode, half, tint);
                expect(ok).toBe(true);
                return [Array.from(WORK.J.pos.slice(0, 20)), Array.from(WORK.J.u.slice(0, 5)), Array.from(WORK.J.col.slice(0, 20))];
            };
            const [old, now] = [laid(false), laid(true)];
            const v = span([0, 0, 10000], 100, mode);
            expect(now[0]).toEqual(v.b.flatMap((b, k) => [b[0] * 100, 0 - b[1] * 100, v.a[k][0] * 100, 0 - v.a[k][1] * 100]).map(f));
            const P = [0, 1, 2, 3, 4].map((k) => [f(line[k * 3] / 100), f(line[k * 3 + 1] / 100), f(-(10000 + line[k * 3 + 2]) / 100)]);
            const direct = WORK.jointVerts(P, 30 / 100 / 2, mode, (t, k) => (2 * half(t, k)) / 100);
            expect(Math.max(...now[0].map((x, i) => Math.abs(x - [direct.b[i >> 2][0] * 100, -direct.b[i >> 2][1] * 100, direct.a[i >> 2][0] * 100, -direct.a[i >> 2][1] * 100][i & 3])))).toBeLessThan(1e-3);
            expect(now[1]).toEqual(v.u);
            expect(now[2]).toEqual(v.t.flatMap((t) => [f(Math.min(1, Math.max(0, t))), 1, 1, 1]));
            expect(now[0]).not.toEqual(old[0]);
            expect(Math.max(...now[0].map((x, i) => Math.abs(x - old[0][i])))).toBeLessThan(2e-3);
            expect(Math.max(...now[1].map((u, i) => Math.abs(u - old[1][i])))).toBeLessThan(1e-5);
        }
        WORK.J.line.splice(0, WORK.J.line.length, 5, 5, 0, 5, 5, 0);
        expect(single(() => WORK.jointStrip(2, j, null, 30, 0, half, tint))).toBe(false);
        expect(single(() => WORK.jointStrip(2, j, null, 30, 2, half, tint))).toBe(true);
        const cam = [40, -25, 9000];
        WORK.J.line.splice(0, WORK.J.line.length, ...line);
        expect(single(() => WORK.jointStrip(5, j, cam, 30, 0, half, tint))).toBe(true);
        const unit = (9000 * 100) / 10000;
        const w = span(cam, unit, 0);
        expect(Array.from(WORK.J.pos.slice(0, 20))).toEqual(w.b.flatMap((b, k) => [b[0] * unit, -b[1] * unit, w.a[k][0] * unit, -w.a[k][1] * unit]).map(f));
        const Q = [0, 1, 2, 3, 4].map((k) => [f((line[k * 3] - 40) / unit), f((line[k * 3 + 1] - 25) / unit), f(-(9000 + line[k * 3 + 2]) / unit)]);
        const near = WORK.jointVerts(Q, 30 / unit / 2, 0, (t, k) => (2 * half(t, k)) / unit);
        const first = near.b.flatMap((b, k) => [b[0] * unit + 40, -25 - b[1] * unit, near.a[k][0] * unit + 40, -25 - near.a[k][1] * unit]).map(f);
        expect(Math.max(...first.map((x, i) => Math.abs(x - WORK.J.pos[i])))).toBeLessThan(1e-3);
        expect(first).not.toEqual(Array.from(WORK.J.pos.slice(0, 20)));
    });

    it("turns the law on in both emitters only for a system that carries the step's age, with the same random draws", async () => {
        const joints = { width: 100, size: 1, min: 0, cam: 10000, unit: 100, full: 0 };
        const trail = { ratio: 1, lifetime: 0.4, minVertexDistance: 0, dieWithParticles: true, blend: "additive", sizeAffectsWidth: true, inheritParticleColor: false, textureMode: 0, tint: [1, 1, 1, 1], tex: 0, joints };
        const loop = { lifetime: { mode: "range", min: 0.2, max: 0.6 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 4 }] } };
        for (const sys of [
            { ...ramQuad, ...loop, trail: { ...trail, mode: "perParticle" } },
            { ...quad, ...loop, trail: { ...trail, mode: "perParticle" } },
            { ...ramQuad, ...loop, arrayOrder: 0.3, trail: { ...trail, mode: "ribbon", ribbonCount: 1 } },
        ] as Sys[]) {
            const a = await run(WORK, [sys], 30);
            expect(WORK.J.single).toBe(false);
            const b = await run(WORK, [{ ...sys, stepAge: true }], 30);
            expect(WORK.J.single).toBe(true);
            expect(a.drawsAt).toEqual(b.drawsAt);
            expect(a.drawsAt[29]).toBeGreaterThan(60);
            const c = await run(WORK, [{ ...sys, stepAge: true }, sys], 3);
            expect(c.emitters.length).toBe(2);
            expect(WORK.J.single).toBe(false);
        }
        WORK.J.single = false;
    });
});

describe("a framed billboard, a mesh particle and a whole trail path in single precision", () => {
    const f = Math.fround;
    const DEG = Math.PI / 180;
    const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
    const flt = (b: number) => new Float32Array(new Uint32Array([b]).buffer)[0];
    type Row = { q: number[] | null; vel: number[] | null; unit: number[]; ang: number[]; three: boolean; plain: boolean; c: number[]; at: number[]; half: number[]; verts: number[][] };
    const ROWS = FRAMES.rows as Row[];
    const BLOCKS = MESHES.rows as { frame: number[]; unit: number[]; size: number[]; ang: number[]; axis: number[] | null; block: number[] }[];
    type Path = { cam: number[]; back: number[]; mode: number; shift: number; min: number; kind: string; clocks: number[][]; parts: { half: number; width: number; life: number; frames: { pos: number[]; verts: number[][] }[] }[] };
    const PATHS = TRAILS.paths as Path[];
    const SIGN = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
    ];
    const frame = (r: Row) => (r.vel ? (WORK.velocityTurn(r.vel) as number[]) : r.q ? WORK.quatFrame(r.q) : IDENT3).map((v, i) => f(f(r.unit[r.vel ? i % 3 : Math.floor(i / 3)]) * v));
    const built = (r: Row): number[][] => {
        const g = frame(r);
        if (r.plain) {
            const [d0, d1] = WORK.framePlain(g, r.ang[2], r.half[0]);
            return [d0, d1, d0.map((v) => -v), d1.map((v) => -v)].map((d) => d.map((v, i) => f(r.c[i] + v)));
        }
        const a = WORK.frameTurn(g, r.ang[0], r.ang[1], r.ang[2], r.three);
        return SIGN.map(([sx, sy]) => WORK.frameSpot(a, f(r.at[0] + sx * r.half[0]), f(r.at[1] + sy * r.half[1]), r.at[2]).map((v, i) => f(r.c[i] + v)));
    };
    const single = <T>(run: () => T): T => {
        WORK.J.single = true;
        try {
            return run();
        } finally {
            WORK.J.single = false;
        }
    };
    const tilt = [0.36, -0.48, 0.8, 0.8, 0.6, 0, -0.48, 0.64, 0.6];
    const still = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 5 }, startSize: { mode: "const", v: 20 } };
    const corners = (e: AnyE, i: number) => [0, 1, 2, 3].map((k) => [e.posData[i * 8 + k * 2], e.posData[i * 8 + k * 2 + 1]]);
    const LX = [-10, 10, 10, -10];
    const LY = [-10, -10, 10, 10];
    const CASES: [Sys, boolean, boolean][] = [
        [{ pivot: [0.25, -0.1] }, false, false],
        [{}, false, true],
        [{ alignScale: [1, 1, 1] }, false, true],
        [{ alignScale: [1.3, 0.8, 1.1] }, false, true],
        [{ alignScale: [1.3, 0.8, 1.1], uiNode: 3 }, false, false],
        [{ uiNode: 3 }, false, false],
        [{ uiNode: 3, startRotation3: { x: { mode: "const", v: 25 }, y: { mode: "const", v: -40 } } }, true, false],
        [{ startSizeY: { mode: "const", v: 20 } }, false, false],
        [{ startRotation3: { x: { mode: "const", v: 25 }, y: { mode: "const", v: -40 } } }, true, false],
    ];

    it("multiplies a billboard's frame and turn as Unity's builders do, to the bit of every engine vertex", () => {
        expect(ROWS.length).toBeGreaterThan(60);
        for (const r of ROWS) expect(built(r).map((v) => v.map(bits))).toEqual(r.verts);
        for (const three of [true, false]) for (const plain of [true, false]) expect(ROWS.some((r) => r.three === three && r.plain === (plain && !three) && !!r.q) && ROWS.some((r) => r.three === three && !r.q)).toBe(true);
        expect(ROWS.some((r) => r.at[2] !== 0 && r.three) && ROWS.some((r) => r.at[2] !== 0 && !r.three)).toBe(true);
        expect(ROWS.some((r) => Math.abs(r.ang[2]) > 100) && ROWS.some((r) => r.ang[1] === 1e-7)).toBe(true);
        expect(ROWS.filter((r) => r.vel && r.three).length).toBeGreaterThan(5);
        expect(WORK.velocityTurn([0, 0, 3])).toBeNull();
        expect(WORK.velocityTurn([0, 0, 0])).toBeNull();
        const along = WORK.velocityTurn([3, 4, 0]) as number[];
        expect([along[0], along[3], along[2], along[5], along[7]].map((v) => +v.toFixed(6))).toEqual([-0.8, 0.6, 0.6, 0.8, 1]);
    });

    it("takes every turn of a billboard the other way round, and a mesh's the way they are", () => {
        const [x, y, z] = [0.4, -0.7, 1.1];
        const a = WORK.frameTurn(IDENT3, x, y, z, true);
        const want = (v: number[]) => euler(-x / DEG, -y / DEG, -z / DEG)(v);
        for (let j = 0; j < 3; j++) {
            const col = want([j === 0 ? 1 : 0, j === 1 ? 1 : 0, j === 2 ? 1 : 0]);
            for (let i = 0; i < 3; i++) expect(a[i * 3 + j]).toBeCloseTo(col[i], 6);
        }
        const flat = WORK.frameTurn(IDENT3, 9, 9, z, false);
        expect([flat[0], flat[1], flat[3], flat[4]].map((v) => +v.toFixed(6))).toEqual([Math.cos(z), Math.sin(z), -Math.sin(z), Math.cos(z)].map((v) => +v.toFixed(6)));
        expect(flat.slice(6)).toEqual([0, 0, 1]);
        const m = WORK.meshBlock(IDENT3, [1, 1, 1], [1, 1, 1], WORK.turnQuat(x, y, z));
        for (let j = 0; j < 3; j++) {
            const col = euler(x / DEG, y / DEG, z / DEG)([j === 0 ? 1 : 0, j === 1 ? 1 : 0, j === 2 ? 1 : 0]);
            for (let i = 0; i < 3; i++) expect(m[i * 3 + j]).toBeCloseTo(col[i], 6);
        }
        const axis = WORK.meshBlock(IDENT3, [1, 1, 1], [1, 1, 1], WORK.axisQuat([0, 0, 1], z));
        const about = WORK.meshBlock(IDENT3, [1, 1, 1], [1, 1, 1], WORK.turnQuat(0, 0, z));
        expect(axis.map((v) => v + 0)).toEqual(about.map((v) => v + 0));
        for (let k = 1; k < 40; k++) expect(WORK.turnQuat(k * 0.1, k * -0.07, k * 0.013)).toEqual(WORK.turnQuat(f(k * 0.1), f(k * -0.07), f(k * 0.013)));
    });

    it("hands a mesh particle's kernel the engine's block: half-angle turns, the quaternion, its matrix, size and the frame", () => {
        expect(BLOCKS.length).toBeGreaterThan(40);
        for (const r of BLOCKS) {
            const q = r.axis ? WORK.axisQuat(r.axis, r.ang[2]) : WORK.turnQuat(r.ang[0], r.ang[1], r.ang[2]);
            const b = WORK.meshBlock(r.frame, r.unit, r.size, q);
            expect([0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => bits(b[i * 3 + j])))).toEqual(r.block);
        }
        expect(BLOCKS.some((r) => r.axis) && BLOCKS.some((r) => !r.axis)).toBe(true);
        expect(BLOCKS.some((r) => r.frame[1] !== 0) && BLOCKS.some((r) => r.frame[1] === 0 && r.frame[0] === 1)).toBe(true);
        expect(BLOCKS.some((r) => r.size[0] !== r.size[1]) && BLOCKS.some((r) => r.size[0] === r.size[2])).toBe(true);
    });

    it("lays a framed quad by that product under the step's age, and by the older one without", async () => {
        let told = false;
        let unplain = false;
        for (const [turned, extra, three, bare] of [33, 121, 310, 77.7].flatMap((turned) => CASES.map((c) => [turned, ...c])) as [number, Sys, boolean, boolean][]) {
            for (const stepAge of [true, false]) {
                const { loaded, emitters } = await build(WORK, [{ ...ramQuad, ...still, ...extra, alignFrame: tilt, stepAge, startRotation: { mode: "const", v: turned } }]);
                loaded?.update(1e-9);
                const e = emitters[0] as AnyE;
                expect(births(e).length).toBe(6);
                const pv = (extra.pivot ?? [0, 0]) as number[];
                const sc = (extra.alignScale ?? [1, 1, 1]) as number[];
                births(e).forEach((p, i) => {
                    const [rx, ry] = [p.rx ?? 0, p.ry ?? 0];
                    const ui = extra.uiNode !== undefined;
                    const g = ui ? tilt : WORK.frameScale(tilt, sc);
                    const a = ui ? WORK.bakeTurn(tilt, sc, rx * DEG, ry * DEG, -p.rot * DEG, three) : WORK.frameTurn(g, rx * DEG, ry * DEG, -p.rot * DEG, three);
                    const flat = WORK.framePlain(g, -p.rot * DEG, 10);
                    const old = (v: number[]) => apply(tilt, euler(rx, ry, p.rot)([v[0] * sc[0], v[1] * sc[1], 0]));
                    const at = corners(e, i);
                    for (let k = 0; k < 4; k++) {
                        const [lx, ly] = [LX[k] - pv[0] * 20, LY[k] + pv[1] * 20];
                        const spot = WORK.frameSpot(a, lx, -ly);
                        const o = bare ? flat[k & 1].map((v) => (k < 2 ? v : -v)) : spot;
                        if (stepAge) expect(at[k]).toEqual([f(p.x + o[0]), f(-p.y - o[1])]);
                        if (stepAge && bare) told ||= f(p.x + o[0]) !== f(p.x + spot[0]) || f(-p.y - o[1]) !== f(-p.y - spot[1]);
                        if (stepAge && ui && !extra.alignScale) unplain ||= f(p.x + (k < 2 ? 1 : -1) * flat[k & 1][0]) !== at[k][0];
                        const w = old([lx, -ly]);
                        const scaled = sc.some((v) => v !== 1);
                        if ((!three && !scaled) || !stepAge) expect(Math.hypot(at[k][0] - (p.x + w[0]), at[k][1] - (-p.y - w[1]))).toBeLessThan(1e-4);
                        else if (!three) expect(Math.hypot(at[k][0] - (p.x + w[0]), at[k][1] - (-p.y - w[1]))).toBeGreaterThan(0.1);
                    }
                    if (three) {
                        const w = apply(tilt, euler(-rx, -ry, p.rot)([LX[0], -LY[0], 0]));
                        const off = Math.hypot(at[0][0] - (p.x + w[0]), at[0][1] - (-p.y - w[1]));
                        expect(off < 1e-4).toBe(stepAge);
                    }
                });
            }
        }
        expect(told).toBe(true);
        expect(unplain).toBe(true);
        const moving = async (stepAge: boolean) => {
            const { loaded, emitters } = await build(WORK, [{ ...ramQuad, ...still, alignFrame: tilt, alignVelocity: true, stepAge, startSpeed: { mode: "const", v: 80 }, startRotation: { mode: "const", v: 33 } }]);
            const spy = tape([0.3, 0.7, 0.2, 0.9, 0.6]);
            loaded?.update(1e-9);
            spy.mockRestore();
            return corners(emitters[0] as AnyE, 0);
        };
        const along = await moving(true);
        expect(Number.isFinite(along[0][0])).toBe(true);
        expect(along).toEqual(await moving(false));
        for (const stepAge of [true, false]) {
            const { loaded, emitters } = await build(WORK, [
                {
                    ...ramQuad,
                    ...still,
                    alignFrame: IDENT3,
                    alignVelocity: true,
                    stepAge,
                    startSpeed: { mode: "const", v: 80 },
                    startRotation: { mode: "const", v: 33 },
                    startRotation3: { x: { mode: "const", v: 25 }, y: { mode: "const", v: -40 } },
                    pivot: [0.25, -0.1],
                    velocityOverLife: { x: 30, y: -12, space: "screen" },
                },
            ]);
            const spy = tape([0.3, 0.7, 0.2, 0.9, 0.6]);
            loaded?.update(1e-9);
            spy.mockRestore();
            const e = emitters[0] as AnyE;
            const p = births(e)[0];
            const g = WORK.velocityTurn([p.vx + p.volX, p.vy + p.volY, p.vz ?? 0]) as number[];
            const a = WORK.frameTurn(g, p.rx * DEG, p.ry * DEG, -p.rot * DEG, true);
            const at = corners(e, 0);
            const want = [0, 1, 2, 3].map((k) => WORK.frameSpot(a, LX[k] - 5, -(LY[k] - 2))).map((o) => [f(p.x + o[0]), f(-p.y - o[1])]);
            expect(Math.hypot(p.vx, p.vy)).toBeGreaterThan(1);
            if (stepAge) expect(at).toEqual(want);
            else expect(at).not.toEqual(want);
            expect([p.volX, p.volY]).toEqual([30, -12]);
        }
    });

    it("places a framed sprite by the same product, its matrix written whole", async () => {
        for (const extra of [{}, { alignScale: [1.3, 0.8, 1.1] }, { alignScale: [1.3, 0.8, 1.1], uiNode: 3 }, { startRotation3: { x: { mode: "const", v: 25 }, y: { mode: "const", v: -40 } } }] as Sys[]) {
            for (const stepAge of [true, false]) {
                const { loaded, emitters } = await build(WORK, [{ ...quad, ...still, ...extra, alignFrame: tilt, stepAge, startSizeY: { mode: "const", v: 30 }, startRotation: { mode: "const", v: 33 } }]);
                loaded?.update(1e-9);
                const sc = (extra.alignScale ?? [1, 1, 1]) as number[];
                for (const p of births(emitters[0] as AnyE)) {
                    const ui = extra.uiNode !== undefined;
                    const m = ui ? WORK.bakeTurn(tilt, sc, 0, 0, -p.rot * DEG, false) : WORK.frameTurn(WORK.frameScale(tilt, sc), (p.rx ?? 0) * DEG, (p.ry ?? 0) * DEG, -p.rot * DEG, !!extra.startRotation3);
                    const want = [m[0] * 5, -m[3] * 5, -m[1] * 7.5, m[4] * 7.5, p.x, -p.y];
                    const got = placed(p.sprite);
                    if (stepAge) expect(got).toEqual(want);
                    else if (!extra.startRotation3 && !extra.alignScale) {
                        expect(got).not.toEqual(want);
                        expect(Math.max(...got.map((v, k) => Math.abs(v - want[k])))).toBeLessThan(1e-4);
                    }
                    p.sprite.updateTransform();
                    const w = p.sprite.worldTransform;
                    const up = p.sprite.parent.worldTransform;
                    expect(w.a).toBe(got[0] * up.a + got[1] * up.c);
                }
            }
        }
    });

    it("draws a mesh particle through that block in both emitters under the step's age", async () => {
        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0.3, -0.7], z: [0, 0, 1, 0.45], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const sc = [1.5, 1, 0.75];
        const body = { ...without(base, "startSizeY", "rotOverLifeDegPerSec", "shape"), ...still, rot: 0, mesh, alignFrame: tilt, alignScale: sc, startRotation: { mode: "const", v: 30 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 2 }] } };
        for (const ram of [true, false]) {
            for (const extra of [{}, { startRotation3: { x: { mode: "const", v: 25 }, y: { mode: "const", v: -40 } } }, { sizeAxes: { y: { mode: "const", v: 0.5 }, z: { mode: "const", v: 2 } } }] as Sys[]) {
                for (const stepAge of [true, false]) {
                    const { emitters } = await build(WORK, [{ ...(ram ? body : without(body, "ram")), ...extra, stepAge }]);
                    const e = emitters[0] as AnyE;
                    e.update(1e-9);
                    expect(e.constructor.name).toBe(ram ? "RamEmitter" : "MeshEmitter");
                    const p = births(e)[0];
                    const v = ram ? Array.from(e.posData.slice(0, 8) as Float32Array) : buf(p.sprite.geometry, "aVertexPosition");
                    const at = ram ? [p.x, -p.y] : [0, 0];
                    const size = extra.sizeAxes ? [20, 10, 40] : [20, 20, 20];
                    const b = WORK.meshBlock(tilt, sc, size, WORK.turnQuat((p.rx ?? 0) * DEG, (p.ry ?? 0) * DEG, p.rot * DEG));
                    if (!stepAge) expect(ram ? Array.from(v.slice(0, 6)) : v.slice(0, 6)).not.toEqual([0, 1, 2].flatMap((j) => (ram ? [f(at[0] + b[j]), f(at[1] - b[3 + j])] : [b[j], -b[3 + j]])));
                    const o = WORK.meshSpot(b, 0.3, -0.7, 0.45);
                    if (stepAge) expect([v[6], v[7]]).toEqual(ram ? [f(at[0] + o[0]), f(at[1] - o[1])] : [o[0], -o[1]]);
                    for (let j = 0; j < 3; j++) {
                        const got = [v[2 * j] - at[0], v[2 * j + 1] - at[1]];
                        if (stepAge && !ram) expect(got).toEqual([b[j], -b[3 + j]]);
                        if (stepAge && ram) expect([v[2 * j], v[2 * j + 1]]).toEqual([f(at[0] + b[j]), f(at[1] - b[3 + j])]);
                        const old = apply(tilt, euler(p.rx ?? 0, p.ry ?? 0, p.rot)([0, 1, 2].map((c) => (c === j ? sc[j] * size[j] : 0))));
                        expect(Math.hypot(got[0] - old[0], got[1] + old[1])).toBeLessThan(2e-4);
                    }
                }
            }
        }
        const box = { ...S3, type: 5, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], scale: [4, 4, 0], axis: true };
        const { loaded, emitters } = await build(WORK, [{ ...without(body, "ram"), stepAge: true, startRotation: { mode: "const", v: 60 }, alignFrame: IDENT3, spawn3: box }]);
        const spy = tape([0.5, 0.25, 0.9, 0.3, 0.3, 0.3, 0.3, 0.3]);
        loaded?.update(1e-6);
        spy.mockRestore();
        const p = births(emitters[0])[0];
        expect(p.axis.length).toBe(3);
        const b = WORK.meshBlock(IDENT3, sc, [20, 20, 20], WORK.axisQuat(p.axis, p.rot * DEG));
        expect(buf(p.sprite.geometry, "aVertexPosition").slice(0, 4)).toEqual([b[0], -b[3], b[1], -b[4]]);
        expect(b[0]).not.toBe(WORK.meshBlock(IDENT3, sc, [20, 20, 20], WORK.turnQuat(0, 0, p.rot * DEG))[0]);
    });

    it("spends the same random draws on a framed system with and without the field", async () => {
        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0, 0], z: [0, 0, 1, 0], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const loop = { lifetime: { mode: "range", min: 0.2, max: 0.6 }, emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 4 }] }, alignFrame: tilt, startRotation3: { x: { mode: "range", min: 0, max: 90 }, y: { mode: "const", v: 10 } } };
        for (const sys of [
            { ...ramQuad, ...loop },
            { ...quad, ...loop },
            { ...without(base, "shape"), ...loop, mesh },
            { ...without(base, "shape", "ram"), ...loop, mesh },
        ] as Sys[]) {
            const a = await run(WORK, [sys], 20);
            const b = await run(WORK, [{ ...sys, stepAge: true }], 20);
            expect(a.drawsAt).toEqual(b.drawsAt);
            expect(a.drawsAt[19]).toBeGreaterThan(40);
        }
    });

    it("turns a plain billboard by the sine of the angle the builders see, the particle's own the other way round", async () => {
        const odd = [33, 47, 121, 200.5, 310, 77.7, 12.5, 5.25].filter((d) => -WORK.quadTurn(-d * DEG)[1] !== WORK.quadTurn(d * DEG)[1]);
        expect(odd.length).toBeGreaterThan(0);
        for (const turned of odd) {
            const [c, n] = WORK.quadTurn(-turned * DEG);
            const ram = await build(WORK, [{ ...ramQuad, ...still, stepAge: true, startRotation: { mode: "const", v: turned } }]);
            ram.loaded?.update(1e-9);
            const e = ram.emitters[0] as AnyE;
            const p = births(e)[0];
            expect(corners(e, 0)[0]).toEqual([f(p.x + -10 * c - -10 * n), f(-p.y + -10 * n + -10 * c)]);
            const flat = await build(WORK, [{ ...quad, ...still, stepAge: true, startRotation: { mode: "const", v: turned } }]);
            flat.loaded?.update(1e-9);
            expect(placed(births(flat.emitters[0] as AnyE)[0].sprite).slice(0, 4)).toEqual([c * 5, n * 5, -n * 5, c * 5]);
        }
    });

    it("runs whole trail paths through the update, the line and the job to the bit of the engine's vertices", () => {
        expect(PATHS.length).toBeGreaterThan(6);
        expect(new Set(PATHS.map((r) => r.mode)).size).toBeGreaterThan(1);
        let [verts, gone, held] = [0, 0, 0];
        for (const row of PATHS) {
            for (const part of row.parts) {
                const [hist, zs, last]: number[][] = [[], [], []];
                row.clocks.forEach(([dt, clock], i) => {
                    const { pos, verts: want } = part.frames[i];
                    const before = zs.length;
                    const n = single(() => {
                        WORK.layJoint(hist, zs, last, pos[0], pos[1], pos[2], clock, row.min, dt, part.life, null, true);
                        return WORK.jointLine(hist, zs, pos, clock, part.life);
                    });
                    gone += zs.length < before ? 1 : 0;
                    held += zs.length === before && before > 0 ? 1 : 0;
                    const got: number[][] = [];
                    if (n) {
                        const line = Array.from({ length: n }, (_, k) => WORK.J.line.slice(k * 3, k * 3 + 3));
                        const v = WORK.jointSpan(line, row.cam, row.back, part.half, row.mode, () => part.width, row.shift);
                        for (let k = 0; k < n; k++) {
                            const [a, b] = [
                                [...v.a[k], v.u[k], 1],
                                [...v.b[k], v.u[k], 0],
                            ];
                            got.push(...(k ? [a] : [a, a]), ...(k < n - 1 ? [b] : [b, b]));
                        }
                    }
                    expect(got.map((g) => g.map((x) => (Number.isNaN(x) ? -1 : bits(x))))).toEqual(want.map((g) => g.map((x) => (Number.isNaN(flt(x)) ? -1 : x))));
                    verts += got.length;
                });
            }
        }
        expect(verts).toBeGreaterThan(1500);
        expect(gone).toBeGreaterThan(5);
        expect(held).toBeGreaterThan(20);
        for (const kind of ["tie", "near", "walk"]) expect(PATHS.some((r) => r.kind === kind)).toBe(true);
        expect(PATHS.some((r) => r.shift !== 0) && PATHS.some((r) => r.min === 0) && PATHS.some((r) => r.cam[1] !== 0)).toBe(true);
    });

    it("carries a point through a matrix in Unity's order and keeps a laid point as it stands", () => {
        const m = [0.3, 0.1, 0.7, 0, -0.2, 0.9, 0.4, 0, 0.6, -0.5, 0.8, 0, 1.25, -2.5, 3.75, 1];
        const p = [5.3, 0.11, 2.7];
        expect(WORK.meshSpot(m, 0.37, 1.9, -4.2)).toEqual([0, 3, 6].map((i) => f(f(m[i] * f(0.37)) + f(f(m[i + 1] * f(1.9)) + f(m[i + 2] * f(-4.2))))));
        expect(WORK.meshSpot(m, 0.37, 1.9, -4.2)).not.toEqual([0, 3, 6].map((i) => f(m[i] * 0.37 + m[i + 1] * 1.9 + m[i + 2] * -4.2)));
        expect(WORK.meshSpot(m, 0.37, 1.9, -4.2)).not.toEqual([0, 3, 6].map((i) => f(f(f(m[i] * f(0.37)) + f(m[i + 1] * f(1.9))) + f(m[i + 2] * f(-4.2)))));
        const got = WORK.jointXf(m, p);
        expect(got).toEqual([0, 1, 2].map((i) => f(f(f(m[i] * p[0]) + f(m[4 + i] * p[1])) + f(f(m[8 + i] * p[2]) + m[12 + i]))));
        expect(got[0]).not.toBe(f(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]));
        expect(got[0]).not.toBe(f(f(f(f(m[0] * p[0]) + f(m[4] * p[1])) + f(m[8] * p[2])) + m[12]));
        const laid = (on: boolean) => {
            const [hist, zs, last] = [[12.3, 0, 0], [0], [12.3, 0, 0, 0, 0.01]];
            const go = () => WORK.layJoint(hist, zs, last, 0.4, 0, 0, 0.01, 0, 0.01, 5);
            if (on) single(go);
            else go();
            return hist[0];
        };
        expect(laid(true)).toBe(0.4);
        expect(laid(false)).toBe(12.3 + (0.4 - 12.3));
        expect(laid(false)).not.toBe(laid(true));
    });
});

describe("a particle's lanes and bytes at birth, the scale's place and the system's own space", () => {
    const f = Math.fround;
    const DEG = Math.PI / 180;
    const bits = (v: number) => new Uint32Array(new Float32Array([v + 0]).buffer)[0];
    const flt = (b: number) => new Float32Array(new Uint32Array([b]).buffer)[0];
    type Turn = { mode: string; v?: number; min?: number; max?: number };
    type Born = { name: string | null; three: boolean; share: number; turn: Record<string, Turn>; draws: Record<string, number[]>; sign: number[]; lanes: Record<string, number[]>; spin?: { axes: boolean; x: number; y: number; z: number }; frames?: { dt: number; lanes: Record<string, number[]> }[] };
    type Frame = { q: number[] | null; vel?: number[]; mat?: number[]; local?: boolean; scale: number[]; ang: number[]; three: boolean; plain: boolean; c: number[]; at: number[]; half: number[]; verts: number[][] };
    type Seven = { name: string; q: number[]; scale: number[]; turn: Record<string, Turn>; draws: number[]; sign: number; c: number[]; at: number[]; half: number[]; verts: number[][] };
    const BORN = BIRTH.rows as Born[];
    const SPACE = SPACES as unknown as { frames: Frame[]; seven: Seven[]; velocity: Frame[] };
    const START = STARTS.rows as { kind: string; colour: Sys; clock: number[]; draws: number[]; rgba: number[][] }[];
    const KERNEL = KERNELS as { spots: { block: number[]; at: number[]; out: number[] }[]; colours: { mesh: number[]; particle: number[]; out: number[] }[] };
    const SIGN = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
    ];
    const deg = (s: Turn, u: number): number => WORK.startLane(s as never, u) ?? (s.v as number);
    const lane = (s: Turn, u: number, sign: number, back = false): number => f((back ? -deg(s, u) : deg(s, u)) * DEG) * sign;
    const spots = (a: number[], r: { c: number[]; at: number[]; half: number[] }) => SIGN.map(([sx, sy]) => WORK.frameSpot(a, f(r.at[0] + sx * r.half[0]), f(r.at[1] + sy * r.half[1]), r.at[2]).map((v, i) => bits(f(r.c[i] + v))));
    const built = (r: Frame): number[][] => {
        const base = r.vel ? (WORK.velocityTurn(r.vel, r.mat) as number[]) : r.q ? WORK.quatFrame(r.q) : IDENT3;
        const g = WORK.frameScale(base, r.scale, !!r.vel);
        if (!r.plain) return spots(WORK.frameTurn(g, r.ang[0], r.ang[1], r.ang[2], r.three), r);
        const [d0, d1] = WORK.framePlain(g, r.ang[2], r.half[0]);
        return [d0, d1, d0.map((v) => -v), d1.map((v) => -v)].map((d) => d.map((v, i) => bits(f(r.c[i] + v))));
    };
    const tilt = [0.36, -0.48, 0.8, 0.8, 0.6, 0, -0.48, 0.64, 0.6];
    const still = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 5 }, startSize: { mode: "const", v: 20 } };
    const corners = (e: AnyE, i: number) => [0, 1, 2, 3].map((k) => [e.posData[i * 8 + k * 2], e.posData[i * 8 + k * 2 + 1]]);
    const LX = [-10, 10, 10, -10];
    const LY = [-10, -10, 10, 10];
    const born = async (sys: Sys, vals = [0.3]) => {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape(vals);
        loaded?.update(1e-9);
        const draws = spy.mock.calls.length;
        spy.mockRestore();
        return { e: emitters[0] as AnyE, draws };
    };

    it("stores a start rotation as Unity's initial module does: the authored angles, mixed in single precision, turned back for a flipped particle", () => {
        expect(BORN.filter((r) => r.name).length).toBe(7);
        let mixed = 0;
        for (const r of BORN) {
            for (let i = 0; i < 4; i++) {
                if (r.three) expect([bits(lane(r.turn.x, r.draws.x[i], r.sign[i])), bits(lane(r.turn.y, r.draws.y[i], r.sign[i]))]).toEqual([bits(flt(r.lanes.x[i])), bits(flt(r.lanes.y[i]))]);
                expect(bits(lane(r.turn.z, r.draws.z[i], r.sign[i], true))).toBe(bits(flt(r.lanes.z[i])));
                const s = r.turn.z;
                if (s.mode === "range") mixed += f(-((s.min as number) + r.draws.z[i] * ((s.max as number) - (s.min as number))) * DEG) * r.sign[i] !== flt(r.lanes.z[i]) ? 1 : 0;
            }
        }
        expect(mixed).toBeGreaterThan(3);
        expect(BORN.some((r) => r.sign.includes(-1)) && BORN.some((r) => r.share === 0 && r.sign.every((v) => v === 1))).toBe(true);
        expect(WORK.startLane({ mode: "const", v: 3 }, 0.5)).toBeNull();
        expect(WORK.startLane(undefined, 0.5)).toBeNull();
    });

    it("turns each lane by its own rate over a step, the same way round as the start", () => {
        const turned = BORN.filter((r) => r.spin && r.frames);
        expect(turned.length).toBeGreaterThan(10);
        for (const r of turned) {
            const spin = r.spin as NonNullable<Born["spin"]>;
            for (let i = 0; i < 4; i++) {
                let [x, y, z] = [r.three ? lane(r.turn.x, r.draws.x[i], r.sign[i]) : 0, r.three ? lane(r.turn.y, r.draws.y[i], r.sign[i]) : 0, lane(r.turn.z, r.draws.z[i], r.sign[i], true)];
                for (const step of r.frames ?? []) {
                    z += -spin.z * DEG * r.sign[i] * step.dt;
                    expect(Math.abs(z - flt(step.lanes.z[i]))).toBeLessThan(2e-5);
                    if (!spin.axes || !r.three) continue;
                    x += spin.x * DEG * r.sign[i] * step.dt;
                    y += spin.y * DEG * r.sign[i] * step.dt;
                    expect(Math.max(Math.abs(x - flt(step.lanes.x[i])), Math.abs(y - flt(step.lanes.y[i])))).toBeLessThan(2e-5);
                }
            }
        }
    });

    it("builds the seven leaning systems from their own start rotations, turns and scales, to the bit of every engine vertex", () => {
        expect(new Set(SPACE.seven.map((r) => r.name)).size).toBe(7);
        for (const r of SPACE.seven) {
            const g = WORK.frameScale(WORK.quatFrame(r.q), r.scale);
            const a = WORK.frameTurn(g, lane(r.turn.x, r.draws[0], r.sign), lane(r.turn.y, r.draws[1], r.sign), lane(r.turn.z, r.draws[2], r.sign, true), true);
            expect(spots(a, r)).toEqual(r.verts);
        }
        expect(SPACE.seven.some((r) => r.turn.y.mode === "range") && SPACE.seven.some((r) => r.scale.some((v) => v !== 1))).toBe(true);
    });

    it("scales a frame's rows by the transform's x, z and y before the turn, and a Velocity frame's columns", () => {
        expect(SPACE.frames.length).toBeGreaterThan(90);
        for (const r of SPACE.frames) expect(built(r)).toEqual(r.verts);
        expect(SPACE.frames.some((r) => r.plain) && SPACE.frames.some((r) => r.three && r.q) && SPACE.frames.some((r) => !r.three && !r.plain && !r.q)).toBe(true);
        expect(WORK.frameScale([1, 2, 3, 4, 5, 6, 7, 8, 9], [2, 3, 5])).toEqual([2, 4, 6, 20, 25, 30, 21, 24, 27]);
        expect(WORK.frameScale([1, 2, 3, 4, 5, 6, 7, 8, 9], [2, 3, 5], true)).toEqual([2, 6, 15, 8, 15, 30, 14, 24, 45]);
        expect(WORK.frameScale([0.3, 0, 0, 0, 0, 0, 0, 0, 0], [1.3, 1, 1])[0]).toBe(f(f(1.3) * f(0.3)));
        expect(f(f(1.3) * f(0.3))).not.toBe(f(1.3 * 0.3));
        const flat = SPACE.frames.filter((r) => r.three && r.ang[0] === 0 && r.ang[1] === 0);
        expect(flat.length).toBeGreaterThan(5);
        const other = flat.filter((r) => {
            const g = WORK.frameScale(r.q ? WORK.quatFrame(r.q) : IDENT3, r.scale);
            return JSON.stringify(spots(WORK.frameTurn(g, 0, 0, r.ang[2], false), r)) !== JSON.stringify(r.verts);
        });
        expect(other.length).toBeGreaterThan(0);
    });

    it("takes a Velocity frame's side in the simulation's own space and brings it out through the matrix", () => {
        expect(SPACE.velocity.length).toBeGreaterThan(40);
        let told = 0;
        for (const r of SPACE.velocity) {
            expect(built(r)).toEqual(r.verts);
            const m = r.mat as number[];
            const world = [0, 1, 2].map((i) => m[i] * (r.vel as number[])[0] + m[3 + i] * (r.vel as number[])[1] + m[6 + i] * (r.vel as number[])[2]);
            const g = WORK.velocityTurn(world);
            told += g && JSON.stringify(spots(WORK.frameTurn(WORK.frameScale(g, r.scale, true), r.ang[0], r.ang[1], r.ang[2], r.three), r)) !== JSON.stringify(r.verts) ? 1 : 0;
        }
        expect(told).toBeGreaterThan(30);
        expect(SPACE.velocity.filter((r) => r.local).length).toBeGreaterThan(20);
        expect(WORK.velocityTurn([3, 4, 0], [1, 0, 0, 0, 1, 0, 0, 0, 1])).toEqual(WORK.velocityTurn([3, 4, 0]));
    });

    it("reads a start colour in bytes: two colours mixed in single precision, a gradient at the draw or on the clock, Blend or Fixed", () => {
        const kinds: Record<string, number> = {};
        let coarse = 0;
        for (const r of START) {
            kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
            for (let i = 0; i < 4; i++) {
                const got = WORK.storyStart(r.colour as never, r.clock[i], r.draws[i]);
                if (r.kind === "0") expect(got).toBeNull();
                else expect(got).toEqual(r.rgba[i]);
                if (r.kind === "4" || r.kind === "4f") coarse += JSON.stringify(WORK.storyStart(r.colour as never, r.draws[i], r.clock[i])) !== JSON.stringify(r.rgba[i]) ? 1 : 0;
            }
        }
        expect(kinds).toEqual({ "0": 4, "1": 10, "2": 60, "4": 15, "4f": 10 });
        expect(coarse).toBeGreaterThan(40);
        const blent = START.filter((r) => r.kind === "4f").flatMap((r) => [0, 1, 2, 3].map((i) => JSON.stringify(WORK.storyStart({ ...r.colour, keys: { ...(r.colour.keys as Sys), fixed: false } } as never, 0, r.draws[i])) !== JSON.stringify(r.rgba[i])));
        expect(blent.filter(Boolean).length).toBeGreaterThan(10);
        expect(WORK.storyStart({ mode: "gradient", stops: [], stopsMin: [] }, 0, 0)).toBeNull();
        const stops = [
            { t: 0, r: 1, g: 0, b: 0, a: 1 },
            { t: 1, r: 0, g: 0, b: 1, a: 0 },
        ];
        expect(WORK.storyStart({ mode: "gradient", stops }, 0.5, 0.9)).toEqual([128, 0, 128, 128]);
        expect(WORK.storyStart({ mode: "gradient", stops, pick: true }, 0.5, 1)).toEqual([0, 0, 255, 0]);
    });

    it("gives both emitters those bytes and that mix under the step's age, with the same random draws", async () => {
        const turn = { startRotation: { mode: "range", min: -170.3, max: 211.7 }, startRotation3: { x: { mode: "range", min: 12.5, max: 77.1 }, y: { mode: "range", min: -91.7, max: 44.4 } } };
        const picked = {
            mode: "gradient",
            pick: true,
            stops: [
                { t: 0, r: 1, g: 0.2, b: 0, a: 1 },
                { t: 1, r: 0, g: 0.4, b: 1, a: 0.5 },
            ],
        };
        for (const kind of [ramQuad, quad]) {
            for (const colour of [base.startColor, picked, { ...picked, pick: false }, { mode: "color", r: 0.3, g: 0.6, b: 0.9, a: 0.7 }] as Sys[]) {
                const sys = { ...kind, ...still, ...turn, alignFrame: tilt, startColor: colour };
                const [a, b] = [await born({ ...sys, stepAge: true }), await born(sys)];
                expect(a.draws).toBe(b.draws);
                expect(a.draws).toBeGreaterThan(20);
                const [p, q] = [births(a.e)[0], births(b.e)[0]];
                expect(q.rot).toBe(-170.3 + (211.7 - -170.3) * 0.3);
                expect(p.rot).toBe(WORK.startLane(turn.startRotation as never, 0.3));
                expect(p.rot).not.toBe(q.rot);
                expect(p.rot).toBe(f(f(-170.3 * DEG) + f(f(0.3) * f(f(211.7 * DEG) - f(-170.3 * DEG)))) / DEG);
                expect(p.rot).not.toBe(f(f(-170.3 * DEG) + f(0.3 * f(f(211.7 * DEG) - f(-170.3 * DEG)))) / DEG);
                expect([p.rx, p.ry]).toEqual([WORK.startLane(turn.startRotation3.x as never, 0.3), WORK.startLane(turn.startRotation3.y as never, 0.3)]);
                expect([q.rx, q.ry]).toEqual([12.5 + (77.1 - 12.5) * 0.3, -91.7 + (44.4 - -91.7) * 0.3]);
                expect(p.ry).not.toBe(q.ry);
                const [got, old] = [p.startCol ?? p.col, q.startCol ?? q.col];
                const want = WORK.storyStart(colour as never, 0, 0.3);
                if (!want) expect(got).toEqual(old);
                else expect([got.r, got.g, got.b, got.a]).toEqual(want.map((v) => v / 255));
                if (colour.mode === "twoColors") expect(old.g).toBe(0.5 + (1 - 0.5) * 0.3);
                if (colour.mode === "twoColors") expect(got.g).not.toBe(old.g);
            }
        }
    });

    it("draws a Local system's Velocity quad through its own axes, and a World one's through the screen's", async () => {
        const axes3 = [
            [1, 0, 0],
            [0, 0.6, -0.8],
        ];
        const sc = [1.2, 0.9, 1.1];
        const sys = { ...ramQuad, ...still, alignFrame: IDENT3, alignVelocity: true, alignScale: sc, startSpeed: { mode: "const", v: 80 }, startRotation: { mode: "const", v: 33 }, startRotation3: { x: { mode: "const", v: 25 }, y: { mode: "const", v: -40 } }, velocityOverLife: { x: 30, y: -12, space: "screen" } };
        for (const [extra, own] of [
            [{ cue: { axes3 }, simulationSpace: "local" }, true],
            [{ cue: { axes3 }, simulationSpace: "world" }, false],
            [{ simulationSpace: "local" }, false],
        ] as [Sys, boolean][]) {
            const { e } = await born({ ...sys, ...extra, stepAge: true }, [0.3, 0.7, 0.2, 0.9, 0.6]);
            const p = births(e)[0];
            const v = [p.vx + p.volX, p.vy + p.volY, p.vz ?? 0];
            const [x, y] = axes3;
            const cols = [x, y, [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]];
            const local = cols.map((c, j) => (c[0] * v[0] + c[1] * v[1] + c[2] * v[2]) / sc[j]);
            const g = own
                ? WORK.velocityTurn(
                      local,
                      cols.flatMap((c, j) => c.map((k) => k * sc[j])),
                  )
                : WORK.velocityTurn(v);
            const a = WORK.frameTurn(WORK.frameScale(g as number[], sc, true), p.rx * DEG, p.ry * DEG, -p.rot * DEG, true);
            expect(corners(e, 0)).toEqual([0, 1, 2, 3].map((k) => WORK.frameSpot(a, LX[k], -LY[k])).map((o) => [f(p.x + o[0]), f(-p.y - o[1])]));
            if (own) expect(g).not.toEqual(WORK.velocityTurn(v));
        }
    });

    it("picks the builder without a pivot by Unity's test on the system, and takes a folded or a 3D-kept system through its frame", async () => {
        const sc = [1.3, 0.8, 1.1];
        const flat = (g: number[], rad: number) => {
            const [d0, d1] = WORK.framePlain(g, rad, 10);
            return [d0, d1, d0.map((v) => -v), d1.map((v) => -v)];
        };
        const at = (p: AnyE, o: number[]) => [f(p.x + o[0]), f(-p.y - o[1])];
        let told = 0;
        for (const [extra, plain] of [
            [{ pivot: [0.003, 0] }, true],
            [{ pivot: [0.0032, 0] }, false],
            [{ pivot: [0.002, 0.0025] }, false],
            [{ pivot: [0.002, 0.002] }, true],
            [{ startSizeY: { mode: "const", v: 20 } }, false],
            [{ sizeAxes: { y: { mode: "const", v: 1 } } }, false],
            [{ foldTurn: 40 }, true],
            [{ turn3D: true }, false],
        ] as [Sys, boolean][]) {
            const { e } = await born({ ...ramQuad, ...still, ...extra, alignFrame: tilt, alignScale: sc, stepAge: true, startRotation: { mode: "const", v: 121 } });
            const p = births(e)[0];
            const g = WORK.frameScale(tilt, sc);
            const pv = (extra.pivot ?? [0, 0]) as number[];
            const a = WORK.frameTurn(g, 0, 0, -121 * DEG, !!extra.turn3D);
            if (extra.turn3D) expect(a).not.toEqual(WORK.frameTurn(g, 0, 0, -121 * DEG, false));
            const pivoted = [0, 1, 2, 3].map((k) => WORK.frameSpot(a, LX[k] - pv[0] * 20, -(LY[k] + pv[1] * 20)));
            expect(corners(e, 0)).toEqual((plain ? flat(g, -121 * DEG) : pivoted).map((o) => at(p, o)));
            told += JSON.stringify(flat(g, -121 * DEG).map((o) => at(p, o))) !== JSON.stringify(pivoted.map((o) => at(p, o))) ? 1 : 0;
        }
        expect(told).toBeGreaterThan(3);
        const fold = [Math.cos(40 * DEG), -Math.sin(40 * DEG), 0, Math.sin(40 * DEG), Math.cos(40 * DEG), 0, 0, 0, 1];
        for (const [extra, want] of [
            [{ foldFrame: fold, foldTurn: 40, startRotation: { mode: "const", v: 15 } }, flat(fold, 25 * DEG)],
            [{ turn3D: true, startRotation: { mode: "const", v: 121 } }, [0, 1, 2, 3].map((k) => WORK.frameSpot(WORK.frameTurn(IDENT3, 0, 0, -121 * DEG, true), LX[k], -LY[k]))],
        ] as [Sys, number[][]][]) {
            const [a, b] = [await born({ ...ramQuad, ...still, ...extra, stepAge: true }), await born({ ...ramQuad, ...still, ...extra })];
            const [p, q] = [births(a.e)[0], births(b.e)[0]];
            expect(corners(a.e, 0)).toEqual(want.map((o) => at(p, o)));
            const old = corners(b.e, 0);
            expect(corners(a.e, 0)).not.toEqual(old);
            for (let k = 0; k < 4; k++) expect(Math.hypot(old[k][0] - at(q, want[k])[0], old[k][1] - at(q, want[k])[1])).toBeLessThan(1e-4);
            const [s, t] = [await born({ ...quad, ...still, ...extra, stepAge: true }), await born({ ...quad, ...still, ...extra })];
            const [sp, tp] = [births(s.e)[0], births(t.e)[0]];
            const m = extra.foldFrame ? WORK.frameTurn(fold, 0, 0, 25 * DEG, false) : WORK.frameTurn(IDENT3, 0, 0, -121 * DEG, true);
            expect(placed(sp.sprite)).toEqual([m[0] * 5, -m[3] * 5, -m[1] * 5, m[4] * 5, sp.x, -sp.y]);
            const was = placed(tp.sprite);
            expect(was).not.toEqual(placed(sp.sprite));
            expect(Math.max(...was.map((v, k) => Math.abs(v - placed(sp.sprite)[k])))).toBeLessThan(1e-4);
        }
        const loose = await born({ ...ramQuad, ...still, stepAge: true, startRotation: { mode: "const", v: 121 }, startRotation3: { x: { mode: "const", v: 0 }, y: { mode: "const", v: 0 } } });
        const lp = births(loose.e)[0];
        const [c3, n3] = WORK.quadTurn(-121 * DEG, true);
        expect(corners(loose.e, 0)).toEqual([0, 1, 2, 3].map((k) => [f(lp.x + (LX[k] * c3 - LY[k] * n3)), f(-lp.y + (LX[k] * n3 + LY[k] * c3))]));
        expect(WORK.quadTurn(-121 * DEG, true)).not.toEqual(WORK.quadTurn(-121 * DEG, false));
    });

    it("multiplies a mesh vertex as Unity's kernel does, its colour by the particle's in bytes", async () => {
        expect(KERNEL.spots.length).toBeGreaterThan(60);
        for (const r of KERNEL.spots) {
            const b = [0, 1, 2].flatMap((i) => [r.block[i], r.block[4 + i], r.block[8 + i]]);
            expect(WORK.meshSpot(b, r.at[0], r.at[1], r.at[2]).map((v, i) => bits(f(r.block[12 + i] + v)))).toEqual(r.out.map((v) => bits(flt(v))));
        }
        expect(KERNEL.colours.length).toBeGreaterThan(40);
        for (const r of KERNEL.colours) expect(r.mesh.map((m, i) => Math.round(WORK.meshShade(r.particle[i] / 255, m / 255) * 255))).toEqual(r.out);
        expect(KERNEL.colours.some((r) => r.mesh.some((m, i) => Math.round((m * r.particle[i]) / 255) !== r.out[i]))).toBe(true);
        const col = [1, 0.5, 0.25, 1, 0.2, 0.4, 0.6, 0.8, 1, 1, 1, 0.5, 0, 0.1, 0.9, 1].map((v) => Math.round(v * 255) / 255);
        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0.3, -0.7], z: [0, 0, 1, 0.45], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3], col };
        const tinted = { r: 0.3, g: 0.6, b: 0.9, a: 0.7 };
        const body = { ...without(base, "startSizeY", "rotOverLifeDegPerSec", "shape"), ...still, rot: 0, mesh, startColor: { mode: "color", ...tinted }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } };
        const [a, b] = [await born({ ...body, stepAge: true }), await born(body)];
        const own = [tinted.r, tinted.g, tinted.b, tinted.a];
        expect(Array.from(a.e.colData.slice(0, 16) as Float32Array)).toEqual(col.map((m, k) => f(WORK.meshShade(f(own[k % 4]), f(m)))));
        expect(Array.from(b.e.colData.slice(0, 16) as Float32Array)).toEqual(col.map((m, k) => f(f(own[k % 4]) * f(m))));
        expect(Array.from(a.e.colData.slice(0, 16) as Float32Array)).not.toEqual(Array.from(b.e.colData.slice(0, 16) as Float32Array));
        const other = col.map((v) => Math.round((1 - v) * 255) / 255);
        const several = { ...body, meshes: [mesh, { ...mesh, col: other }] };
        for (const draw of [0.2, 0.8]) {
            const [c, d] = [await born({ ...several, stepAge: true }, [draw]), await born(several, [draw])];
            const src = births(c.e)[0].meshIdx ? other : col;
            expect(births(c.e)[0].meshIdx).toBe(draw > 0.5 ? 1 : 0);
            expect(Array.from(c.e.colData.slice(0, 16) as Float32Array)).toEqual(src.map((m, k) => f(WORK.meshShade(f(own[k % 4]), f(m)))));
            expect(Array.from(d.e.colData.slice(0, 16) as Float32Array)).toEqual(src.map((m, k) => f(f(own[k % 4]) * f(m))));
        }
    });
});

describe("a UI prefab's billboard, turned by the client's own baker", () => {
    const r32 = Math.fround;
    const RAD = Math.PI / 180;
    const still = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 5 }, startSize: { mode: "const", v: 20 } };
    const ALL = [...BAKED.rows, ...BAKED.systems];
    const baked = (r: (typeof ALL)[number]) => WORK.bakeTurn(r.frame, r.scale, r.rot[0], r.rot[1], r.rot[2], r.three);

    it("multiplies frame, scale and turn in the baker's order, to the bit of every vertex it wrote", () => {
        expect(BAKED.rows.length).toBe(128);
        expect(BAKED.systems.length).toBeGreaterThan(100);
        let off = 0;
        for (const r of ALL) {
            const a = baked(r);
            off += a.filter((v, k) => v !== r.block[k]).length;
            const [hx, hy] = r.half;
            const at = [
                [-hx, hy],
                [hx, hy],
                [hx, -hy],
                [-hx, -hy],
            ];
            at.forEach(([x, y], k) => {
                off += WORK.frameSpot(a, x, y).filter((v, i) => v !== r.corners[k][i]).length;
            });
        }
        expect(off).toBe(0);
        for (const three of [true, false]) for (const flat of [true, false]) expect(BAKED.rows.some((r) => r.three === three && (r.scale[2] === 0) === flat)).toBe(true);
        expect(BAKED.rows.filter((r) => r.frame[1] !== 0 && r.scale[0] !== r.scale[1]).length).toBe(16);
        expect(BAKED.systems.filter((r) => r.scale[2] === 0 && r.three).length).toBeGreaterThan(5);
        expect(BAKED.systems.some((r) => r.scale[2] !== 0 && r.scale[2] !== r.scale[0])).toBe(true);
    });

    it("is the engine builders' picture where the scale is even, and another number", () => {
        let other = 0;
        for (const r of BAKED.rows.filter((q) => q.frame[2] === 0 && q.frame[6] === 0 && q.scale[0] === 1 && q.scale[1] === 1)) {
            const a = baked(r);
            const b = WORK.frameTurn(r.frame, r.rot[0], r.rot[1], r.rot[2], r.three);
            for (const k of [0, 1, 3, 4]) {
                expect(Math.abs(a[k] - b[k])).toBeLessThan(2e-6);
                other += a[k] === b[k] ? 0 : 1;
            }
        }
        expect(other).toBeGreaterThan(60);
    });

    it("scales after the turn, each axis of the turned corner by its own", () => {
        const [c, s] = [Math.cos(30 * RAD), Math.sin(30 * RAD)];
        const a = WORK.bakeTurn(IDENT3, [1, 0.5, 0], 0, 0, 30 * RAD, false);
        const want = [c, s, 0, -0.5 * s, 0.5 * c, 0, 0, 0, 0];
        a.forEach((v, k) => {
            expect(v).toBeCloseTo(want[k], 6);
        });
        const tumbled = WORK.bakeTurn(IDENT3, [1, 1, 0], 0.6, -0.9, 0.4, true);
        expect(WORK.frameSpot(tumbled, 50, 50).map((v) => +v.toFixed(2))).toEqual([28.97, 21.94, 0]);
        expect(WORK.bakeTurn(IDENT3, [1, 1, 1], 0.6, -0.9, 0.4, false)).toEqual(WORK.bakeTurn(IDENT3, [1, 1, 1], 0, 0, 0.4, false));
        expect(WORK.bakeTurn(IDENT3, [1, 1, 1], 0.6, -0.9, 0.4, true)).not.toEqual(WORK.bakeTurn(IDENT3, [1, 1, 1], 0, 0, 0.4, true));
    });

    it("turns an unframed UI billboard by the baker's cosine and sine in both emitters, and any other system by the builders'", async () => {
        const corner = (e: AnyE) => [e.posData[0], e.posData[1]];
        let parted = 0;
        for (const turned of [33, 121, 200.5, 310, 77.7]) {
            const [c, n] = WORK.bakeTurn(IDENT3, [1, 1, 1], 0, 0, -turned * RAD, false);
            const [c0, n0] = WORK.quadTurn(-turned * RAD);
            expect(Math.abs(c - c0) + Math.abs(n - n0)).toBeLessThan(2e-6);
            parted += c === c0 && n === n0 ? 0 : 1;
            for (const ui of [true, false]) {
                const [tc, tn] = ui ? [c, n] : [c0, n0];
                const ram = await build(WORK, [{ ...ramQuad, ...still, stepAge: true, ...(ui ? { uiNode: 2 } : {}), startRotation: { mode: "const", v: turned } }]);
                ram.loaded?.update(1e-9);
                const e = ram.emitters[0] as AnyE;
                const p = births(e)[0];
                expect(corner(e)).toEqual([r32(p.x + -10 * tc - -10 * tn), r32(-p.y + -10 * tn + -10 * tc)]);
                const flat = await build(WORK, [{ ...quad, ...still, stepAge: true, ...(ui ? { uiNode: 2 } : {}), startRotation: { mode: "const", v: turned } }]);
                flat.loaded?.update(1e-9);
                expect(placed(births(flat.emitters[0] as AnyE)[0].sprite).slice(0, 4)).toEqual([tc * 5, tn * 5, -tn * 5, tc * 5]);
            }
        }
        expect(parted).toBeGreaterThan(0);
    });
});

describe("a script's turn of a folded quad, draws of their own and the forms at their edges", () => {
    const f = Math.fround;
    const DEG = Math.PI / 180;
    const bits = (v: number) => new Uint32Array(new Float32Array([v + 0]).buffer)[0];
    type Scalar = { mode: string; v?: number; min?: number; max?: number };
    type Row = { name: string; turn: number[]; q: number[]; scale: number[]; ang: number[]; three: boolean; plain: boolean; c: number[]; at: number[]; half: number[]; verts: number[][]; uv: number[][] };
    type Fold = { name: string; turn: [number, number, number]; frame: number[]; back: number; rest: Scalar | null; q: number[]; lanes: number[] };
    const FOLD = FOLDS as unknown as { rows: Row[]; folds: Fold[] };
    const PAIR = PAIRS as unknown as { lo: number[]; hi: number[]; rows: { seed: number; axes: boolean; rate: (number | null)[]; spin: number; mix: number; wide: number; band: number }[] };
    const EDGE = EDGES as unknown as { threshold: number; rows: { pivot: number[]; three: boolean; kind: string; plain: boolean }[] };
    const SIGN = [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
    ];
    const LX = [-10, 10, 10, -10];
    const LY = [-10, -10, 10, 10];
    const still = { startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 5 }, startSize: { mode: "const", v: 20 } };
    const tilt = [0.36, -0.48, 0.8, 0.8, 0.6, 0, -0.48, 0.64, 0.6];
    const spots = (a: number[], r: Row) => SIGN.map(([sx, sy]) => WORK.frameSpot(a, f(r.at[0] + sx * r.half[0]), f(r.at[1] + sy * r.half[1]), r.at[2]).map((v, i) => bits(f(r.c[i] + v))));
    const built = (r: Row): number[][] => {
        const g = WORK.frameScale(WORK.quatFrame(r.q), r.scale);
        if (!r.plain) return spots(WORK.frameTurn(g, r.ang[0], r.ang[1], r.ang[2], r.three), r);
        const [d0, d1] = WORK.framePlain(g, r.ang[2], r.half[0]);
        return [d0, d1, d0.map((v) => -v), d1.map((v) => -v)].map((d) => d.map((v, i) => bits(f(r.c[i] + v))));
    };
    const flat = (g: number[], rad: number) => {
        const [d0, d1] = WORK.framePlain(g, rad, 10);
        return [d0, d1, d0.map((v) => -v), d1.map((v) => -v)];
    };
    const at = (p: AnyE, o: number[]) => [f(p.x + o[0]), f(-p.y - o[1])];
    const corners = (e: AnyE, i: number) => [0, 1, 2, 3].map((k) => [e.posData[i * 8 + k * 2], e.posData[i * 8 + k * 2 + 1]]);
    const cue = (frame: number[]) => ({
        pos3: [0, 0, 0],
        axes3: [
            [frame[0], frame[3], frame[6]],
            [frame[1], frame[4], frame[7]],
        ],
        dir3: null,
        localQuad: true,
    });
    const born = async (sys: Sys, vals = [0.3]) => {
        const { loaded, emitters } = await build(WORK, [sys]);
        const spy = tape(vals);
        loaded?.update(1e-9);
        const draws = spy.mock.calls.length;
        spy.mockRestore();
        return { loaded, e: emitters[0] as AnyE, draws };
    };

    it("builds every folded quad a script turns from the engine's turned frame, to the bit of every vertex", () => {
        expect(FOLD.rows.length).toBeGreaterThan(250);
        expect(new Set(FOLD.rows.map((r) => r.name)).size).toBe(32);
        for (const r of FOLD.rows) {
            expect(built(r)).toEqual(r.verts);
            expect(r.uv).toEqual([
                [0, 1],
                [1, 1],
                [1, 0],
                [0, 0],
            ]);
        }
        expect(FOLD.rows.some((r) => r.plain) && FOLD.rows.some((r) => !r.plain && r.at[0] !== 0) && FOLD.rows.some((r) => r.scale[0] !== r.scale[1])).toBe(true);
    });

    it("unfolds each of those systems under its turn: the lane the engine's to the bit, the frame its quaternion's within rounding", () => {
        expect(FOLD.folds.length).toBe(128);
        let [ranged, backed] = [0, 0];
        for (const fo of FOLD.folds) {
            const sys = { pos: [0, 0], ...still, ...(fo.rest ? { startRotation: fo.rest } : {}), stepAge: true, foldFrame: [...fo.frame], foldTurn: fo.back, cue: cue(fo.frame) } as unknown as CueSystem;
            turnSystems([sys], fo.turn);
            expect([sys.foldFrame, sys.foldTurn, sys.alignLocal, sys.storyNeeds]).toEqual([null, undefined, true, undefined]);
            const want = WORK.quatFrame(fo.q);
            (sys.alignFrame as number[]).forEach((v, i) => {
                expect(Math.abs(v - want[i])).toBeLessThan(2.5e-7);
            });
            const rest = (sys.startRotation ?? { mode: "const", v: 0 }) as Scalar;
            const ends = (rest.mode === "const" ? [rest.v] : [rest.min, rest.max]) as number[];
            const lanes = ends.map((d) => f(-d * DEG)).sort((a, b) => a - b);
            expect(lanes.map(bits)).toEqual((rest.mode === "const" ? [fo.lanes[0]] : [fo.lanes[0], fo.lanes[fo.lanes.length - 1]]).map(bits));
            ranged += rest.mode === "range" ? 1 : 0;
            backed += Math.abs(fo.back) > 1 ? 1 : 0;
        }
        expect(ranged).toBeGreaterThan(10);
        expect(backed).toBeGreaterThan(60);
    });

    it("draws the unfolded quad through both emitters as the turned frame's product, mirrored where the turn shows its back", async () => {
        const fold = [Math.cos(40 * DEG), -Math.sin(40 * DEG), 0, Math.sin(40 * DEG), Math.cos(40 * DEG), 0, 0, 0, 1];
        const cross = (c: number[][]) => (c[1][0] - c[0][0]) * (c[3][1] - c[0][1]) - (c[1][1] - c[0][1]) * (c[3][0] - c[0][0]);
        for (const pv of [null, [0.25, -0.1]]) {
            const folded = { ...still, stepAge: true, foldFrame: fold, foldTurn: 40, startRotation: { mode: "const", v: 15 }, cue: cue(fold), ...(pv ? { pivot: pv } : {}) };
            const rest = await born({ ...ramQuad, ...folded });
            for (const turn of [
                [0, 180, 0],
                [50, 80, 0],
                [0, 0, 70],
            ] as [number, number, number][]) {
                const turned = structuredClone({ ...ramQuad, ...folded }) as unknown as CueSystem;
                turnSystems([turned], turn);
                const g = turned.alignFrame as number[];
                expect(g).toEqual(turnRows(unityEuler(turn), fold));
                const a = WORK.frameTurn(g, 0, 0, 25 * DEG, false);
                const { e } = await born(turned as unknown as Sys);
                const p = births(e)[0];
                const want = pv ? [0, 1, 2, 3].map((k) => WORK.frameSpot(a, LX[k] - pv[0] * 20, -(LY[k] + pv[1] * 20))) : flat(g, 25 * DEG);
                expect(corners(e, 0)).toEqual(want.map((o) => at(p, o)));
                expect(Array.from(e.uvData.slice(0, 8) as Float32Array)).toEqual(Array.from(rest.e.uvData.slice(0, 8) as Float32Array));
                expect(Math.sign(cross(corners(e, 0)))).toBe(turn[1] === 180 ? -Math.sign(cross(corners(rest.e, 0))) : Math.sign(cross(corners(rest.e, 0))));
                const sprite = structuredClone({ ...quad, ...folded }) as unknown as CueSystem;
                turnSystems([sprite], turn);
                const s = await born(sprite as unknown as Sys);
                const sp = births(s.e)[0];
                const m = placed(sp.sprite);
                expect(m.slice(0, 4)).toEqual([a[0] * 5, -a[3] * 5, -a[1] * 5, a[4] * 5]);
                expect(Math.sign(m[0] * m[3] - m[1] * m[2])).toBe(turn[1] === 180 ? -1 : 1);
            }
        }
    });

    it("gives the colour mix a draw of its own: the engine's pair of draws for one particle, each where the engine spends it", async () => {
        expect(PAIR.rows.length).toBeGreaterThan(20);
        for (const r of PAIR.rows) {
            expect(Math.abs(r.spin - r.mix)).toBeGreaterThan(1e-4);
            expect(new Set([r.spin, r.mix, r.wide, r.band]).size).toBe(4);
            const share = r.rate.map((v, a) => (v === null ? null : (v - PAIR.lo[a]) / (PAIR.hi[a] - PAIR.lo[a])));
            if (r.axes) expect(Math.max(...share.map((s) => Math.abs((s as number) - r.spin)))).toBeLessThan(1e-5);
        }
        const keys = { c: [[0, 1, 1, 1]], a: [[0, 1]] };
        const keysMin = {
            c: [
                [0, 0, 0.5, 1],
                [65535, 1, 0, 0],
            ],
            a: [
                [0, 0.25],
                [65535, 1],
            ],
        };
        const colorOverLife = { mode: "gradient", stops: [], keys, keysMin };
        const spin = { mode: "range", min: -20, max: 30 };
        const rgba = (b: number[]) => [b[0] / 255, b[1] / 255, b[2] / 255, b[3] / 255];
        const shown = (e: AnyE, p: AnyE) => (e.colData ? Array.from(e.colData.slice(0, 4) as Float32Array) : [(p.sprite.tint >> 16) / 255, ((p.sprite.tint >> 8) & 255) / 255, (p.sprite.tint & 255) / 255, p.sprite.alpha]);
        for (const sys of [quad, ramQuad]) {
            const body = { ...sys, ...still, stepAge: true, startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 }, colorOverLife, rotOverLifeDegPerSec: spin, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } };
            const vals = Array.from({ length: 40 }, (_, i) => 0.011 + i * 0.023);
            const { loaded, e, draws } = await born(body, vals);
            const p = births(e)[0];
            expect(vals).toContain(p.mix);
            expect(vals).toContain(p.rand);
            expect(p.mix).not.toBe(p.rand);
            const byStops = await born({ ...body, colorOverLife: { mode: "gradient", stops: [{ t: 0, r: 1, g: 1, b: 1, a: 1 }], stopsMin: [{ t: 0, r: 0, g: 0, b: 0, a: 1 }] } }, vals);
            expect([vals.includes(births(byStops.e)[0].mix), byStops.draws]).toEqual([true, draws]);
            const one = await born({ ...body, colorOverLife: { mode: "gradient", stops: [], keys: keysMin } }, vals);
            expect([births(one.e)[0].mix, one.draws]).toEqual([undefined, draws - 1]);
            const off = await born({ ...body, stepAge: false }, vals);
            expect([births(off.e)[0].mix, off.draws]).toEqual([undefined, draws - 1]);
            const older = { mode: "gradient", stops: [{ t: 0, r: 1, g: 1, b: 1, a: 1 }], stopsMin: [{ t: 0, r: 0, g: 0.5, b: 0.25, a: 0.5 }], keys, keysMin: { ...keysMin, fixed: true } };
            const fallen = await born({ ...body, colorOverLife: older }, vals);
            const fp = births(fallen.e)[0];
            expect(WORK.storyTint(older as never, 40, 0.5, { r: 1, g: 1, b: 1, a: 1 })).toBeNull();
            const seen = [
                [0.2, 0.9],
                [0.7, 0.9],
                [0.2, 0.1],
            ].map(([rand, mix]) => {
                Object.assign(fp, { rand, mix, rot: 0 });
                fallen.loaded?.update(1e-9);
                return shown(fallen.e, fp);
            });
            expect(seen[0]).toEqual(seen[1]);
            expect(seen[0]).not.toEqual(seen[2]);
            for (const r of PAIR.rows.slice(0, 8)) {
                Object.assign(p, { rand: r.spin, mix: r.mix, pct: 40, rot: 0 });
                loaded?.update(0.25);
                expect(p.rot).toBeCloseTo((spin.min + r.spin * (spin.max - spin.min)) * 0.25, 9);
                const want = WORK.storyTint(colorOverLife as never, p.pct, r.mix, { r: 1, g: 1, b: 1, a: 1 }) as number[];
                expect(want).not.toEqual(WORK.storyTint(colorOverLife as never, p.pct, r.spin, { r: 1, g: 1, b: 1, a: 1 }));
                const got = shown(e, p);
                rgba(want).forEach((v, k) => {
                    if (e.colData || k === 3) expect(got[k]).toBe(e.colData ? f(v) : v);
                    else expect(Math.round(got[k] * 255)).toBe(want[k]);
                });
            }
        }
    });

    it("reads a start colour between two gradients the older way, whole and finite, with the draws it took before", async () => {
        const hi = [
            { t: 0, r: 1, g: 0.5, b: 0.25, a: 1 },
            { t: 1, r: 1, g: 0.5, b: 0.25, a: 1 },
        ];
        const lo = [
            { t: 0, r: 0, g: 0.25, b: 1, a: 0.5 },
            { t: 1, r: 0, g: 0.25, b: 1, a: 0.5 },
        ];
        expect(WORK.storyStart({ mode: "gradient", stops: hi, stopsMin: lo }, 0.2, 0.4)).toBeNull();
        expect(WORK.storyStart({ mode: "gradient", stops: hi, keysMin: { c: [[0, 0, 0, 0]], a: [[0, 0]] } }, 0.2, 0.4)).toBeNull();
        expect(WORK.storyStart({ mode: "gradient", stops: hi }, 0.2, 0.4)).toEqual([255, 128, 64, 255]);
        for (const sys of [quad, ramQuad]) {
            const body = { ...sys, ...still, startColor: { mode: "gradient", stops: hi, stopsMin: lo }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } };
            const vals = Array.from({ length: 40 }, (_, i) => 0.011 + i * 0.023);
            const [a, b, top] = [await born({ ...body, stepAge: true }, vals), await born(body, vals), await born({ ...body, stepAge: true, startColor: { mode: "gradient", stops: hi } }, vals)];
            const col = (e: AnyE) => {
                const p = births(e)[0];
                const c = p.col ?? p.startCol;
                return [c.r, c.g, c.b, c.a];
            };
            expect(col(a.e).every(Number.isFinite)).toBe(true);
            expect(col(a.e)).toEqual(col(b.e));
            expect(col(a.e)).not.toEqual(col(top.e));
            expect(a.draws).toBe(b.draws);
        }
    });

    it("takes the plain form at a pivot whose squared length is the threshold itself, as the dispatcher does", async () => {
        const flatRows = EDGE.rows.filter((r) => !r.three);
        expect(flatRows.map((r) => r.kind).sort()).toEqual(["equal", "equal", "equal", "over", "under"]);
        for (const r of flatRows) {
            const [x, y] = r.pivot.map(f);
            expect(f(f(x * x) + f(y * y)) === EDGE.threshold).toBe(r.kind === "equal");
            expect(r.plain).toBe(r.kind !== "over");
            const { e } = await born({ ...ramQuad, ...still, pivot: r.pivot, alignFrame: tilt, stepAge: true, startRotation: { mode: "const", v: 121 } });
            const p = births(e)[0];
            const a = WORK.frameTurn(tilt, 0, 0, -121 * DEG, false);
            const pivoted = [0, 1, 2, 3].map((k) => WORK.frameSpot(a, LX[k] - r.pivot[0] * 20, -(LY[k] + r.pivot[1] * 20)));
            expect(corners(e, 0)).toEqual((r.plain ? flat(tilt, -121 * DEG) : pivoted).map((o) => at(p, o)));
            expect(flat(tilt, -121 * DEG).map((o) => at(p, o))).not.toEqual(pivoted.map((o) => at(p, o)));
        }
    });

    it("keeps the unit basis for a billboard alone, and the mesh block off a Velocity frame", async () => {
        let told = 0;
        for (const turned of [121, 33, -77.5]) {
            const body = { ...ramQuad, ...still, renderMode: "stretch", stepAge: true, turn3D: true, pivot: [0.25, -0.1], startRotation: { mode: "const", v: turned } };
            const { e } = await born(body);
            const p = births(e)[0];
            const [c, n] = WORK.quadTurn(-turned * DEG, true);
            const [px, py] = [0.25 * 20, -0.1 * 20];
            const lx = LX.map((v) => v - px);
            const ly = LY.map((v) => v + py);
            expect(corners(e, 0)).toEqual([0, 1, 2, 3].map((k) => [f(p.x + (lx[k] * c - ly[k] * n)), f(-p.y + (lx[k] * n + ly[k] * c))]));
            const framed = WORK.frameTurn(IDENT3, 0, 0, -turned * DEG, true);
            told += JSON.stringify(corners(e, 0)) !== JSON.stringify([0, 1, 2, 3].map((k) => at(p, WORK.frameSpot(framed, lx[k], -ly[k])))) ? 1 : 0;
        }
        expect(told).toBeGreaterThan(0);
        const mesh = { pos: [1, 0, 0, 1, 0, 0, 0.3, -0.7], z: [0, 0, 1, 0.45], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3] };
        const body = {
            ...without(base, "startSizeY", "rotOverLifeDegPerSec", "shape"),
            ...still,
            startSpeed: { mode: "const", v: 80 },
            rot: 0,
            mesh,
            alignFrame: tilt,
            alignVelocity: true,
            startRotation: { mode: "const", v: 0 },
            stepAge: true,
            emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
        };
        const { e } = await born(body);
        const p = births(e)[0];
        const n = Math.hypot(p.vx, p.vy);
        const z = [p.vx / n, p.vy / n, 0];
        const x = [-z[1], z[0], 0];
        const t = [x[0], z[1] * x[2] - z[2] * x[1], z[0], x[1], z[2] * x[0] - z[0] * x[2], z[1]];
        const want = [0, 1, 2, 3].map((k) => {
            const [X, Y, Z] = [mesh.pos[k * 2] * 20, mesh.pos[k * 2 + 1] * 20, mesh.z[k] * 20];
            return [f(p.x + t[0] * X + t[1] * Y + t[2] * Z), f(-p.y - (t[3] * X + t[4] * Y + t[5] * Z))];
        });
        expect(corners(e, 0)).toEqual(want);
        const block = WORK.meshBlock(tilt, [1, 1, 1], [20, 20, 20], WORK.turnQuat(0, 0, 0));
        expect(want).not.toEqual([0, 1, 2, 3].map((k) => at(p, WORK.meshSpot(block, mesh.pos[k * 2], mesh.pos[k * 2 + 1], mesh.z[k]))));
    });

    it("shades the mesh emitter's vertex colours by the kernel's byte product under the step's age", async () => {
        const rows = (KERNELS as { colours: { mesh: number[]; particle: number[]; out: number[] }[] }).colours.filter((r) => r.mesh.some((m, i) => Math.round((m * r.particle[i]) / 255) !== r.out[i])).slice(0, 6);
        expect(rows.length).toBe(6);
        for (const r of rows) {
            const col = [0, 1, 2, 3].flatMap(() => r.mesh.map((m) => m / 255));
            const mesh = { pos: [1, 0, 0, 1, 0, 0, 0.3, -0.7], uv: [0, 0, 1, 0, 1, 1, 0, 1], idx: [0, 1, 2, 0, 2, 3], col };
            const [pr, pg, pb, pa] = r.particle.map((v) => v / 255);
            const body = { ...without(base, "ram", "startSizeY", "rotOverLifeDegPerSec", "shape"), ...still, rot: 0, mesh, startColor: { mode: "color", r: pr, g: pg, b: pb, a: pa }, startRotation: { mode: "const", v: 0 }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 2 }] } };
            const [a, b] = [await born({ ...body, stepAge: true }), await born(body)];
            expect([a.e.constructor.name, b.e.constructor.name]).toEqual(["MeshEmitter", "MeshEmitter"]);
            const [m0, m1] = births(a.e).map((p) => p.sprite);
            expect(buf(m0.geometry, "aColor")).toEqual([0, 1, 2, 3].flatMap(() => r.out.map((v) => f(v / 255))));
            expect(m0.geometry.getBuffer("aColor")).not.toBe(m1.geometry.getBuffer("aColor"));
            expect(m0.geometry.getBuffer("aUV")).toBe(m1.geometry.getBuffer("aUV"));
            expect(m0.geometry.getBuffer("aVertexPosition")).toBe(m1.geometry.getBuffer("aVertexPosition"));
            expect(buf(m0.geometry, "aVertexPosition")).toEqual([1, -0, 0, -1, 0, -0, 0.3, 0.7].map(f));
            expect([Array.from(m0.shader.uniforms.uTint as Float32Array), m0.shader.uniforms.uAlpha]).toEqual([[1, 1, 1], 1]);
            const [n0, n1] = births(b.e).map((p) => p.sprite);
            expect(n0.geometry).toBe(n1.geometry);
            expect(buf(n0.geometry, "aColor")).toEqual(col.map(f));
            expect(Array.from(n0.shader.uniforms.uTint as Float32Array)).toEqual([pr, pg, pb].map((v) => f(Math.round(v * 255) / 255)));
        }
    });

    it("compiles the Ram fragment shader of a system outside the story without the story variant's lines and uniforms", async () => {
        const [plainRam, story] = [await born({ ...ramQuad, ...still, storyExact: false }), await born({ ...ramQuad, ...still })];
        const src = (e: AnyE) => e.mesh.shader.program.fragmentSrc as string;
        expect(src(plainRam.e)).toContain("uniform float uDisturbInfluenceDissolveUV;");
        expect(src(plainRam.e)).toContain("vec3 rgb = col.rgb / (1.0 + uTonemap * max(col.rgb, 0.0));");
        expect(src(plainRam.e)).not.toContain("uClampRgb");
        expect("uClampRgb" in plainRam.e.mesh.shader.uniforms).toBe(false);
        expect(plainRam.e.mesh.shader.uniforms.uDisturbInfluenceDissolveUV).toBe(0);
        expect(src(story.e)).toContain("uniform vec2 uDisturbInfluenceDissolveUV;");
        expect(src(story.e)).toContain("vec3 rgb = uClampRgb > 0.5 ? clamp(uColorOrder < 0.5 ? col.rgb * vec3(2.0, 2.0, 2.0) : col.rgb, 0.0, 1.0) : col.rgb / (1.0 + uTonemap * max(col.rgb, 0.0));");
        expect(src(plainRam.e)).not.toContain("uColorOrder");
        expect([story.e.mesh.shader.uniforms.uClampRgb, story.e.mesh.shader.uniforms.uTonemap, story.e.mesh.shader.uniforms.uDisturbInfluenceDissolveUV]).toEqual([1, 0, [0, 0]]);
    });
});

describe("uiSort: a UI system's triangles in the order the client's bake writes them", () => {
    const num = (v: number | string): number => (v === "-0" ? -0 : v === "inf" ? Number.POSITIVE_INFINITY : v === "-inf" ? Number.NEGATIVE_INFINITY : Number(v));
    const single = (x: number, y: number): number => (x < y ? -1 : x > y ? 1 : 0);
    const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);
    const burst = (count: number) => ({ enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count }] });
    const ui = (mode: number, extra: Sys = {}): Sys => ({ ...quad, stepAge: true, storyExact: true, uiNode: 4, uiSort: mode, arrayOrder: 0.3, ...(mode ? { sortMode: mode } : {}), ...extra });
    const equal = (n: number): number[] => TRI.sorts.find((c) => c.kind === "equal" && c.n === n)?.order ?? [];
    const shot = (e: AnyE) => {
        const seen: { corners: number[]; sprite: AnyE; at: number[]; hdr: unknown }[] = [];
        const plugin = { render: (el: AnyE) => seen.push({ corners: Array.from(el.indices), sprite: Object.getPrototypeOf(el), at: Array.from(el.vertexData), hdr: el.storyHdr }) };
        const picked: unknown[] = [];
        const renderer = { batch: { setObjectRenderer: (p: unknown) => picked.push(p) }, plugins: { batch: plugin, storyHdrBatch: plugin, storyHdrStraightBatch: plugin } };
        e.container.enableTempParent();
        e.container.updateTransform();
        e.container.disableTempParent(null);
        e.container.render(renderer);
        return { seen, picked, plugin };
    };
    const drawn = (e: AnyE) => shot(e).seen.map((s) => [e.pool.findIndex((p: AnyE) => p.sprite === s.sprite), s.corners[0] === 0 ? 0 : 1]);
    let dice: { mockRestore(): void };
    beforeEach(() => {
        dice = vi.spyOn(Math, "random").mockImplementation(seeded(9903));
    });
    afterEach(() => dice.mockRestore());

    it("lists the feature and leaves a depth-keyed or stretched UI system held", () => {
        expect(WORK.STORY_FEATURES).toContain("uiSort");
        for (const f of ["uiDepthKey", "uiDepthStep", "uiDepthModule", "uiDepthTurn", "uiDepthTilt", "uiDepthChain", "uiDepthPivot", "uiSortDepth", "uiSortBake", "uiStretchBake", "uiVelocityBake"]) expect(WORK.STORY_FEATURES).not.toContain(f);
    });

    it("sorts as the client's array sort does through its insertion, partition and heap branches, equal keys included", () => {
        for (const c of TRI.sorts) {
            const z = "z" in c ? (c.z as (number | string)[]).map(num) : null;
            expect(WORK.triSort(c.n, z ? (x, y) => single(z[x], z[y]) : () => 0), `${c.kind} ${c.n}`).toEqual(c.order);
        }
        const still = TRI.sorts.filter((c) => c.kind === "equal" && c.order.every((v, i) => v === i)).map((c) => c.n);
        expect(still).toEqual(range(15, 2));
        expect(equal(17)).toEqual([0, 14, 13, 12, 11, 10, 9, 15, 8, 6, 5, 4, 3, 2, 1, 7, 16]);
        expect(TRI.sorts.filter((c) => c.kind === "killer").map((c) => c.n)).toEqual([64, 64, 100, 100, 200, 200, 400, 400, 64, 64, 100, 100, 150, 150, 257, 257, 300, 300]);
        expect([TRI.sorts.filter((c) => c.kind === "two").length, TRI.sorts.filter((c) => c.kind === "three").length]).toEqual([4, 27]);
        expect([TRI.sorts.length, Math.max(...TRI.sorts.map((c) => c.n))]).toEqual([418, 400]);
        expect(WORK.triSort(0, () => 0)).toEqual([]);
        expect(WORK.triSort(1, () => 0)).toEqual([0]);
    });

    it("keys an age mode by the lifetimes the engine hands the client, to the bit, and by 0 under a start lifetime of nothing", () => {
        for (const [pct, inv, alive] of TRI.ages) expect(Object.is(WORK.triAge(pct, inv), alive), `${pct} ${inv}`).toBe(true);
        const none = TRI.ages.filter((r) => r[1] >= 99999);
        expect(none.map((r) => r[2] === 0)).toEqual([true, false, true, true, true, false]);
        expect(TRI.noLife).toBe(Math.fround(1e-5));
        expect(TRI.ages.length).toBe(252);
        expect(new Set(TRI.ages.map((r) => r[2])).size).toBe(146);
    });

    it("writes each lifted system's tapes in the order the whole bake wrote them", () => {
        let triangles = 0;
        let moved = 0;
        for (const s of TRI.systems) {
            for (const t of s.tapes) {
                const ages = "pct" in t ? (t.pct as number[]).map((p, i) => WORK.triAge(p, (t.inv as number[])[i])) : new Array<number>(t.n).fill(0);
                expect(WORK.triOrder(s.mode, ages), `${s.prefab} ${s.name} ${t.n}`).toEqual(t.order);
                triangles += t.order.length;
                moved += t.order.some((v, i) => v !== i) ? 1 : 0;
            }
        }
        expect([TRI.systems.length, TRI.systems.filter((s) => s.mode === 3).length, TRI.systems.filter((s) => s.mode === 0).length]).toEqual([79, 6, 73]);
        expect(triangles).toBe(TRI.systems.reduce((n, s) => n + s.tapes.reduce((m, t) => m + 2 * t.n, 0), 0));
        expect(triangles).toBeGreaterThan(9000);
        expect(moved).toBeGreaterThan(150);
    });

    it("writes a Local system whose chain scales depth to nothing in the flat order, wherever its particles sit in depth", () => {
        let spread = 0;
        for (const s of DEPTH.squashed)
            for (const t of s.tapes) {
                expect(WORK.triOrder(0, new Array<number>(t.n).fill(0)), `${s.prefab} ${s.name} ${t.n}`).toEqual(t.order);
                spread += new Set(t.z).size === t.n ? 1 : 0;
            }
        expect([DEPTH.squashed.length, DEPTH.squashed.reduce((n, s) => n + s.tapes.length, 0)]).toEqual([21, 315]);
        expect(spread).toBeGreaterThan(100);
    });

    it("leaves held the systems whose keys split: the bake's order is the sort of its own keys and not the flat order", () => {
        let away = 0;
        for (const s of DEPTH.split)
            for (const t of s.tapes) {
                expect(
                    WORK.triSort(2 * t.n, (x, y) => single(t.keys[x], t.keys[y])),
                    `${s.prefab} ${s.name} ${t.n}`,
                ).toEqual(t.order);
                away += WORK.triOrder(0, new Array<number>(t.n).fill(0)).some((v, i) => v !== t.order[i]) ? 1 : 0;
            }
        expect([DEPTH.split.length, DEPTH.split.filter((s) => s.tilted).length]).toEqual([37, 15]);
        expect(away).toBeGreaterThan(120);
    });

    it("writes a system born at its emitter's depth in the flat order at every canvas scale of the reference", () => {
        for (const s of DEPTH.level)
            for (const t of s.tapes)
                for (const [scale, at] of Object.entries(t.scales)) {
                    expect(new Set(at.keys).size, `${s.prefab} ${s.name} ${t.n} ${scale}`).toBe(1);
                    expect(WORK.triOrder(0, new Array<number>(t.n).fill(0)), `${s.prefab} ${s.name} ${t.n} ${scale}`).toEqual(at.order);
                }
        expect(DEPTH.level.map((s) => `${s.prefab} ${s.name} ${s.space}`)).toEqual(["act3mainss_03 light_strike_red 0", "sticker_fire_fx_spell smoke 1", "sticker_sami_fx_spell smoke 1"]);
        expect(DEPTH.level.every((s) => s.tapes.length === 9 && s.tapes.every((t) => Object.keys(t.scales).length === 5))).toBe(true);
    });

    it("writes a system turned about z alone in the flat order at the reference scale: zero x and y lanes leave every corner at its particle's depth", () => {
        const orders = DEPTH.turned.orders as Record<string, number[]>;
        for (const [n, order] of Object.entries(orders)) expect(WORK.triOrder(0, new Array<number>(Number(n)).fill(0)), n).toEqual(order);
        for (const s of DEPTH.turned.systems) {
            expect(s.key, `${s.prefab} ${s.name}`).toBe(Math.fround(-100));
            expect(s.tapes.every((n) => orders[n] !== undefined)).toBe(true);
        }
        expect(Object.keys(orders).map(Number)).toEqual([2, 3, 5, 8, 9, 12, 13, 16, 17, 18, 26, 30, 33, 48, 64]);
        expect([DEPTH.turned.scale, DEPTH.turned.systems.length, DEPTH.turned.systems.reduce((n, s) => n + s.tapes.length, 0)]).toEqual(["3c23d70a", 13, 585]);
        expect(new Set(DEPTH.turned.systems.map((s) => s.name))).toEqual(new Set(["sand_1", "sand_2", "sand_3", "sand_4", "sand_5", "sand_6", "sand_7"]));
        const view = [1, 0, 0, 0, 1, 0, 0, 0, -1];
        const sc = [0.8, 0.8, 0.01];
        const side = (m: number[]): number[] => [m[0], m[1], m[3], m[4]];
        for (let k = 0; k < 64; k++) {
            const rz = (k - 31.5) * 0.37;
            const flat = WORK.bakeTurn(view, sc, 0, 0, rz, false);
            for (const lane of [0, -0])
                for (const three of [true, false]) {
                    const m = WORK.bakeTurn(view, sc, lane, -lane, rz, three);
                    expect([m[2], m[5]].map(Math.abs), `${rz} ${three}`).toEqual([0, 0]);
                    expect(side(m), `${rz}`).toEqual(side(flat));
                }
        }
        expect(Math.abs(WORK.bakeTurn(view, sc, 0.5, 0, 1, true)[5])).toBeGreaterThan(0);
    });

    it("leaves held a system whose keys can tie at one canvas scale of the reference and not at another: the bake writes the pair two ways", () => {
        for (const s of DEPTH.scaled)
            for (const t of s.tapes) {
                const orders = Object.entries(t.scales).map(([scale, at]) => {
                    expect(
                        WORK.triSort(2 * t.n, (x, y) => single(at.keys[x], at.keys[y])),
                        `${s.prefab} ${s.name} ${scale}`,
                    ).toEqual(at.order);
                    return at.order.join();
                });
                expect(new Set(orders).size, `${s.prefab} ${s.name}`).toBeGreaterThan(1);
                expect(Object.keys(t.scales).length).toBe(5);
            }
        expect([DEPTH.scaled.length, DEPTH.scaled.filter((s) => s.tilted).length]).toEqual([36, 12]);
    });

    it("orders an age mode's ties by particle and its other mode the other way", () => {
        const ages = [0.25, 0.75, 0.75, 0.5, 0.25, 0.75];
        const pairs = (ps: number[]) => ps.flatMap((p) => [2 * p, 2 * p + 1]);
        expect(WORK.triOrder(3, ages)).toEqual(pairs([1, 2, 5, 3, 0, 4]));
        expect(WORK.triOrder(2, ages)).toEqual(pairs([0, 4, 3, 1, 2, 5]));
        expect(WORK.triOrder(0, ages)).toEqual(range(12));
        expect(WORK.triOrder(1, new Array(9).fill(0))).toEqual(equal(18));
        const word = (v: number | string): number => (v === "nan" ? Number.NaN : num(v));
        for (const c of TRI.ageSorts) expect(WORK.triOrder(c.mode, (c.ages as (number | string)[]).map(word)), `${c.mode} ${c.ages.length}`).toEqual(c.order);
        expect(TRI.ageSorts.filter((c) => c.ages.includes("nan")).length).toBe(6);
        expect(TRI.ageSorts.map((c) => c.mode).sort()).toEqual([2, 2, 2, 2, 2, 3, 3, 3, 3, 3]);
    });

    it("draws the sprites of a UI system as triangles in that order, each through its own sprite", async () => {
        const { loaded, emitters } = await build(WORK, [ui(0, { emission: burst(10) })]);
        loaded?.update(0.01);
        const e = emitters[0] as AnyE;
        expect(births(e).length).toBe(10);
        const { seen, picked, plugin } = shot(e);
        expect(seen.map((s) => [e.pool.findIndex((p: AnyE) => p.sprite === s.sprite), s.corners[0] === 0 ? 0 : 1])).toEqual(equal(20).map((s) => [s >> 1, s & 1]));
        expect(equal(20).some((v, i) => v !== i)).toBe(true);
        for (const s of seen) {
            expect(s.corners).toEqual(s.corners[0] === 0 ? [0, 1, 3] : [1, 2, 3]);
            expect(s.at).toEqual(Array.from(s.sprite.vertexData));
            expect(s.at.every(Number.isFinite)).toBe(true);
        }
        expect(new Set(seen.map((s) => s.at.join())).size).toBe(10);
        expect(picked.every((p) => p === plugin)).toBe(true);
        expect(e.container.children.filter((c: AnyE) => c instanceof PIXI.Sprite).length).toBe(10);
        expect(e.container.children.filter((c: AnyE) => "halves" in c).length).toBe(1);
    });

    it("takes its own batch exactly when a start colour channel passes 1 + 1.5 / 255, the threshold the export holds a UI head's start colour at", async () => {
        const edge = 1 + 1.5 / 255;
        const above = new Float64Array(new BigUint64Array([new BigUint64Array(new Float64Array([edge]).buffer)[0] + 1n]).buffer)[0];
        expect(above).toBeGreaterThan(edge);
        const rgba = (v: number, k: number) => Object.fromEntries(["r", "g", "b", "a"].map((c, i) => [c, i === k ? v : 1]));
        for (const [v, plugin] of [
            [edge, "batch"],
            [above, "storyHdrBatch"],
        ] as const) {
            for (const [form, startColor] of [
                ["color", { mode: "color", ...rgba(v, 0) }],
                ["alpha", { mode: "color", ...rgba(v, 3) }],
                ["twoColors min", { mode: "twoColors", min: rgba(v, 1), max: rgba(1, 0) }],
                [
                    "gradient first",
                    {
                        mode: "gradient",
                        stops: [
                            { t: 0, ...rgba(v, 2) },
                            { t: 1, ...rgba(1, 0) },
                        ],
                    },
                ],
            ] as const) {
                const { loaded, emitters } = await build(WORK, [ui(0, { emission: burst(3), startColor })]);
                loaded?.update(0.01);
                expect((emitters[0] as AnyE).pool[0].sprite.pluginName, `${v} ${form}`).toBe(plugin);
            }
        }
    });

    it("follows the sprite's texture and place between frames, and its own batch for a colour past one", async () => {
        const { loaded, emitters } = await build(WORK, [ui(0, { emission: burst(3), tint: [2.5, 1, 1, 1] })]);
        loaded?.update(0.01);
        const e = emitters[0] as AnyE;
        const first = shot(e).seen;
        expect(first.length).toBe(6);
        expect(first.every((s) => s.hdr instanceof Float32Array)).toBe(true);
        expect(e.pool[0].sprite.pluginName).toBe("storyHdrBatch");
        loaded?.update(0.05);
        const next = shot(e).seen;
        expect(next.map((s) => s.at)).not.toEqual(first.map((s) => s.at));
        for (const s of next) expect(s.at).toEqual(Array.from(s.sprite.vertexData));
        const half = e.pool[0].tri[0];
        const other = new PIXI.Texture(e.pool[0].sprite.texture.baseTexture, new PIXI.Rectangle(0, 0, 2, 2));
        e.pool[0].sprite.texture = other;
        shot(e);
        expect(half.uvs).toBe(other._uvs.uvsFloat32);
        expect(Object.keys(half)).toEqual([]);
    });

    it("draws nothing from the sprites themselves, and nothing at all for a dead particle", async () => {
        const { loaded, emitters } = await build(WORK, [ui(0, { emission: burst(9) })]);
        loaded?.update(0.01);
        const e = emitters[0] as AnyE;
        const lone: unknown[] = [];
        for (const p of e.pool) p.sprite.render({ batch: { setObjectRenderer: () => lone.push(1) }, plugins: { batch: { render: () => lone.push(1) } } });
        expect(lone).toEqual([]);
        expect(drawn(e)).toEqual(equal(18).map((s) => [s >> 1, s & 1]));
        e.pool[1].pct = 100.5;
        loaded?.update(0.01);
        expect(births(e).length).toBe(8);
        expect(drawn(e)).toEqual(
            [0, 8, 2, 3, 4, 5, 6, 7].flatMap((p) => [
                [p, 0],
                [p, 1],
            ]),
        );
    });

    it("orders two particles of one percent by the bit their lifetimes leave in the age", async () => {
        expect(TRI.twins.length).toBe(8);
        for (const t of TRI.twins) {
            expect([WORK.triAge(t.pct, t.inv[0]), WORK.triAge(t.pct, t.inv[1])]).toEqual(t.alive);
            expect(t.alive[0]).not.toBe(t.alive[1]);
            const { loaded, emitters } = await build(WORK, [ui(3, { emission: burst(2) })]);
            loaded?.update(1e-9);
            const e = emitters[0] as AnyE;
            births(e).forEach((p, i) => {
                [p.pct, p.inv] = [t.pct, t.inv[i]];
            });
            loaded?.update(1e-12);
            expect(births(e).map((p) => p.pct)).toEqual([t.pct, t.pct]);
            const first = t.alive[0] > t.alive[1] ? 0 : 1;
            expect(drawn(e)).toEqual(
                [first, 1 - first].flatMap((p) => [
                    [p, 0],
                    [p, 1],
                ]),
            );
        }
        expect(TRI.twins.some((t) => t.alive[1] > t.alive[0])).toBe(true);
    });

    it("draws an age mode oldest first, a quad's pair together", async () => {
        const lives = [3, 1, 2, 5, 4, 6];
        const { loaded, emitters } = await build(WORK, [ui(3)]);
        loaded?.update(0.01);
        const e = emitters[0] as AnyE;
        births(e).forEach((p, i) => {
            p.inv = WORK.unityRecip(lives[i]);
        });
        loaded?.update(0.01);
        expect(drawn(e)).toEqual(
            [1, 2, 0, 4, 3, 5].flatMap((p) => [
                [p, 0],
                [p, 1],
            ]),
        );
    });

    it("leaves a system without the field, or without its node or its array, drawing its own sprites", async () => {
        for (const sys of [without(ui(0), "uiSort"), without(ui(0), "uiNode"), without(ui(0), "arrayOrder"), without(ui(3), "uiSort")]) {
            const { loaded, emitters } = await build(WORK, [{ ...sys, emission: burst(10) }]);
            loaded?.update(0.01);
            const e = emitters[0] as AnyE;
            expect(e.tris).toBeUndefined();
            expect(e.container.children.every((c: AnyE) => c instanceof PIXI.Sprite)).toBe(true);
            expect(e.pool.length).toBe(10);
            for (const p of e.pool) {
                expect(Object.hasOwn(p.sprite, "_render")).toBe(false);
                expect("tri" in p).toBe(false);
            }
            const { seen } = shot(e);
            expect(seen.map((s) => s.corners)).toEqual(range(10).map(() => [0, 1, 2, 0, 2, 3]));
        }
    });

    it("reads a UI particle's size at the age the engine takes from its lifetimes, and any other system's at the step's percent", async () => {
        const grow = [
            { t: 0, v: 1 },
            { t: 1, v: 1000 },
        ];
        const rows = TRI.ages.filter(([pct, inv]) => pct >= 32 && pct < 99 && inv <= 5 && WORK.jointAge(pct, inv) !== WORK.pctLife(pct));
        expect(rows.length).toBe(5);
        for (const node of [true, false]) {
            const { loaded, emitters } = await build(WORK, [{ ...(node ? ui(0) : without(ui(0), "uiNode", "uiSort")), sizeOverLife: grow, emission: burst(5) }]);
            loaded?.update(1e-9);
            const e = emitters[0] as AnyE;
            births(e).forEach((p, i) => {
                [p.pct, p.inv] = [rows[i][0], rows[i][1]];
            });
            const laid = vi.spyOn(e, "applyDisp");
            loaded?.update(1e-12);
            expect(laid.mock.calls.length).toBe(5);
            births(e).forEach((p, i) => {
                expect(p.pct).toBe(rows[i][0]);
                const [at, other] = [WORK.jointAge(p.pct, p.inv), WORK.pctLife(p.pct)];
                const call = laid.mock.calls.find((c) => c[1] === p) as unknown[];
                expect(call[2]).toBe(p.size * WORK.sampleCurve(grow, node ? at : other));
                expect(call[2]).not.toBe(p.size * WORK.sampleCurve(grow, node ? other : at));
            });
            laid.mockRestore();
        }
    });

    it("multiplies a UI particle's colour as the engine does for the client: the gradient's tracks at that age into the start colour's bytes", async () => {
        const OWN = (OWNED as unknown as { own: { inherit: number; module: boolean; pct: number; inv: number; start: number[]; life: Sys; own: Sys; t: number; rgba: number[] }[] }).own.filter((r) => r.module && r.inherit === 1 && r.pct >= 0.01);
        expect(OWN.length).toBeGreaterThan(20);
        const white = [
            { t: 0, r: 1, g: 1, b: 1, a: 1 },
            { t: 1, r: 1, g: 1, b: 1, a: 1 },
        ];
        const sys = (r: (typeof OWN)[number], node: boolean): Sys => ({ ...(node ? ui(0) : without(ui(0), "uiNode", "uiSort")), colorOverLife: { mode: "gradient", keys: r.own, stops: white }, emission: burst(1) });
        const bytes = (call: unknown[]) => [(call[3] as number) >> 16, ((call[3] as number) >> 8) & 255, (call[3] as number) & 255, Math.round((call[4] as number) * 255)];
        let apart = 0;
        for (const node of [true, false]) {
            const { loaded, emitters } = await build(
                WORK,
                OWN.map((r) => sys(r, node)),
            );
            loaded?.update(1e-9);
            OWN.forEach((r, i) => {
                const e = emitters[i] as AnyE;
                const p = births(e)[0];
                [p.pct, p.inv, p.startCol] = [r.pct, r.inv, { r: r.start[0] / 255, g: r.start[1] / 255, b: r.start[2] / 255, a: r.start[3] / 255 }];
                const laid = vi.spyOn(e, "applyDisp");
                e.update(1e-12);
                expect(p.pct).toBe(r.pct);
                const got = bytes(laid.mock.calls[0] as unknown[]);
                laid.mockRestore();
                const baked = WORK.jointMine({ own: { life: r.own } } as never, r.start, r.t, p.startCol, p.startCol) as number[];
                const trail = { inheritParticleColor: true, joints: { life: r.life, band: null } };
                expect(WORK.jointTint(trail as never, r.t, 0, baked)(0).map((v) => Math.round(v * 255))).toEqual(r.rgba);
                const lane = WORK.storyTint({ mode: "gradient", keys: r.own, stops: white } as never, r.pct, 0, p.startCol) ?? [];
                if (node) expect(got, `row ${i}`).toEqual(baked);
                else expect(got, `row ${i}`).toEqual(lane);
                apart += node && String(baked) !== String(lane) ? 1 : 0;
            });
        }
        expect(apart).toBeGreaterThan(5);
        const AGED = (OWNED as unknown as { age: { pct: number; inv: number; alpha: number; plain: number }[] }).age;
        const ramp = {
            c: [
                [0, 1, 1, 1],
                [65535, 1, 1, 1],
            ],
            a: [
                [0, 0],
                [65535, 1],
            ],
        };
        const faded = await build(
            WORK,
            AGED.map(() => ({ ...ui(0), colorOverLife: { mode: "gradient", keys: ramp, stops: white }, emission: burst(1) })),
        );
        faded.loaded?.update(1e-9);
        AGED.forEach((r, i) => {
            const e = faded.emitters[i] as AnyE;
            const p = births(e)[0];
            [p.pct, p.inv, p.startCol] = [r.pct, r.inv, { r: 1, g: 1, b: 1, a: 1 }];
            const laid = vi.spyOn(e, "applyDisp");
            e.update(1e-12);
            expect(p.pct).toBe(r.pct);
            expect(bytes(laid.mock.calls[0] as unknown[]), `aged row ${i}`).toEqual([255, 255, 255, r.alpha]);
            expect(r.alpha).not.toBe(r.plain);
            laid.mockRestore();
        });
        expect(AGED.length).toBe(24);
    });

    it("leaves a UI colour the bake draws for, and a system without the step's percent, to the path they had", async () => {
        const keys = {
            c: [
                [0, 1, 0.5, 0.25],
                [65535, 1, 0.5, 0.25],
            ],
            a: [
                [0, 0.5],
                [65535, 0.5],
            ],
        };
        const low = {
            c: [
                [0, 0.25, 0.5, 1],
                [65535, 0.25, 0.5, 1],
            ],
            a: [
                [0, 1],
                [65535, 1],
            ],
        };
        const stops = [{ t: 0, r: 1, g: 0.5, b: 0.25, a: 0.5 }];
        const lows = [{ t: 0, r: 0.25, g: 0.5, b: 1, a: 1 }];
        expect(WORK.STORY_FEATURES).not.toContain("uiColorDraw");
        const cases: [Sys, string[]][] = [
            [{ mode: "gradient", keys, stops, keysMin: low }, []],
            [{ mode: "gradient", keys, stops, stopsMin: lows }, []],
            [{ mode: "gradient", keys, stops, pick: true }, []],
            [{ mode: "gradient", stops }, []],
            [{ mode: "gradient", keys, stops }, ["stepAge"]],
        ];
        const grow = [
            { t: 0, v: 1 },
            { t: 1, v: 1000 },
        ];
        for (const [col, less] of cases) {
            const seen: unknown[][][] = [];
            for (const node of [true, false]) {
                dice.mockRestore();
                dice = tape([0.25]);
                const { loaded, emitters } = await build(WORK, [{ ...without(node ? ui(0) : without(ui(0), "uiNode", "uiSort"), ...less), startColor: { mode: "color", r: 0.3, g: 0.6, b: 0.9, a: 0.7 }, colorOverLife: col, sizeOverLife: grow, emission: burst(1) }]);
                const laid = vi.spyOn(emitters[0] as AnyE, "applyDisp");
                loaded?.update(1e-9);
                loaded?.update(0.25);
                seen.push(laid.mock.calls.map((c) => [c[2], c[3], c[4]]));
            }
            if (less.length) expect(seen[0], JSON.stringify(col)).toEqual(seen[1]);
            else
                expect(
                    seen[0].map((c) => c.slice(1)),
                    JSON.stringify(col),
                ).toEqual(seen[1].map((c) => c.slice(1)));
            expect(seen[0].length).toBe(2);
        }
        const one = await build(WORK, [{ ...ui(0), startColor: { mode: "color", r: 0.3, g: 0.6, b: 0.9, a: 0.7 }, colorOverLife: { mode: "gradient", keys, stops }, emission: burst(1) }]);
        const laid = vi.spyOn(one.emitters[0] as AnyE, "applyDisp");
        one.loaded?.update(1e-9);
        const mul = (a: number, b: number) => ((a + 1) * b) >> 8;
        expect([(laid.mock.calls[0][3] as number) >> 16, ((laid.mock.calls[0][3] as number) >> 8) & 255, (laid.mock.calls[0][3] as number) & 255, Math.round((laid.mock.calls[0][4] as number) * 255)]).toEqual([mul(255, 77), mul(128, 153), mul(64, 230), mul(128, 179)]);
    });
});

describe("uiColorPair: a UI colour between two gradients as the engine reads it for the client's bake", () => {
    type Keys = { c: number[][]; a: number[][] };
    type Row = { pct: number; inv: number; start: number[]; k: string; rgba: string };
    type Pair = { keys: Keys; keysMin: Keys; rows: Row[] };
    const F = PAIRED as unknown as { real: (Pair & { effect: string; part: string; name: string })[]; made: (Pair & { kind: string; merged: number })[]; edge: { keys: Keys; keysMin: Keys; rows: [number, number, string][] }; aged: { part: string; name: string; rows: [number, number, number[], number, string][] }[] };
    const hex = (s: string, w: number) => Array.from({ length: s.length / w }, (_, i) => Number.parseInt(s.slice(i * w, i * w + w), 16));
    const draws = (r: Row) => hex(r.k, 6).map((k, j) => ({ k, rgba: hex(r.rgba.slice(j * 8, j * 8 + 8), 2) }));
    const mul = (life: number[], start: number[]) => life.map((v, i) => ((v + 1) * start[i]) >> 8);
    const white = [
        { t: 0, r: 1, g: 1, b: 1, a: 1 },
        { t: 1, r: 1, g: 1, b: 1, a: 1 },
    ];
    const burst = (count: number) => ({ enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count }] });
    const pairSys = (keys: Keys, keysMin: Keys, extra: Sys = {}, colour: Sys = {}): Sys => ({
        ...quad,
        stepAge: true,
        storyExact: true,
        uiNode: 4,
        startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
        colorOverLife: { mode: "gradient", keys, keysMin, stops: white, stopsMin: white, bakePair: true, ...colour },
        emission: burst(1),
        ...extra,
    });
    const shown = (call: unknown[]) => [(call[3] as number) >> 16, ((call[3] as number) >> 8) & 255, (call[3] as number) & 255, Math.round((call[4] as number) * 255)];
    const onDraw = (k: number) => (k + 0.5) / 2 ** 23;
    let dice: { mockRestore(): void };
    beforeEach(() => {
        dice = vi.spyOn(Math, "random").mockImplementation(seeded(13001));
    });
    afterEach(() => dice.mockRestore());

    async function laid(sys: Sys, set: (p: AnyE) => void): Promise<number[]> {
        const { loaded, emitters } = await build(WORK, [sys]);
        loaded?.update(1e-9);
        const e = emitters[0] as AnyE;
        set(births(e)[0]);
        const spy = vi.spyOn(e, "applyDisp");
        e.update(1e-12);
        const got = shown(spy.mock.calls[0] as unknown[]);
        spy.mockRestore();
        return got;
    }

    it("lists the feature and still not the hold it replaces", () => {
        expect(WORK.STORY_FEATURES).toContain("uiColorPair");
        expect(WORK.STORY_FEATURES).not.toContain("uiColorDraw");
    });

    it("mixes the two gradients' bytes by the draw's 8-bit fraction into the start colour, byte for byte with the engine on the eleven held systems' own fields", () => {
        let n = 0;
        let swapped = 0;
        for (const s of F.real)
            for (const r of s.rows) {
                const t = WORK.jointAge(r.pct, r.inv);
                for (const { k, rgba } of draws(r)) {
                    expect(mul(WORK.bakePair(s.keysMin, s.keys, t, k), r.start), `${s.effect}/${s.part}/${s.name} ${r.pct} ${k}`).toEqual(rgba);
                    swapped += String(mul(WORK.bakePair(s.keys, s.keysMin, t, k), r.start)) === String(rgba) ? 0 : 1;
                    n++;
                }
            }
        expect(F.real.map((s) => `${s.effect}/${s.part}/${s.name}`)).toEqual([
            "act3mainss_01/p5/smoke_1",
            "act3mainss_01/p5/smoke_6",
            "act3mainss_01/p5/smoke_7",
            "act49side_01/p15/dot",
            "act49side_01/p15/dot_02",
            "act49side_01/p15/dot_03",
            "act49side_01/p35/dot",
            "act49side_01/p38/dot",
            "act49side_01/p38/dot_02",
            "act49side_01/p38/dot_03",
            "act49side_01/p9/dot",
        ]);
        expect(F.real.every((s) => s.rows.length === 64 && s.rows.every((r) => r.k.length === 32 * 6))).toBe(true);
        expect(n).toBe(22528);
        expect(swapped).toBe(18963);
    });

    it("matches the engine on made-up pairs: more than eight merged key times, alpha alone, keys at the ends only, equal gradients, ages before birth and past death", () => {
        let n = 0;
        for (const m of F.made)
            for (const r of m.rows) {
                const t = WORK.jointAge(r.pct, r.inv);
                for (const { k, rgba } of draws(r)) {
                    expect(mul(WORK.bakePair(m.keysMin, m.keys, t, k), r.start), `${m.kind} ${r.pct} ${k}`).toEqual(rgba);
                    if (m.kind === "equal") expect(WORK.bakePair(m.keysMin, m.keys, t, k)).toEqual(WORK.bakePair(m.keys, m.keys, t, 0));
                    n++;
                }
            }
        expect(n).toBe(11520);
        expect(["merged", "alpha", "ends", "equal", "random"].map((kind) => F.made.filter((m) => m.kind === kind).length)).toEqual([8, 8, 8, 8, 8]);
        expect(F.made.filter((m) => m.merged > 8).length).toBe(20);
        expect(F.made.filter((m) => m.kind === "ends").every((m) => [m.keys, m.keysMin].every((g) => [...g.c, ...g.a].every((key) => key[0] === 0 || key[0] === 65535)))).toBe(true);
        expect(F.made.every((m) => [-5, 0, 100, 104].every((pct, i) => m.rows[i].pct === pct))).toBe(true);
    });

    it("truncates the fraction as the engine does at every draw where it steps, from the first draw to the last", () => {
        for (const [t, k, w] of F.edge.rows) expect(WORK.bakePair(F.edge.keysMin, F.edge.keys, t, k), `${t} ${k}`).toEqual(hex(w, 2));
        expect(F.edge.rows.length).toBe(1788);
        expect([Math.min(...F.edge.rows.map((r) => r[1])), Math.max(...F.edge.rows.map((r) => r[1]))]).toEqual([0, 2 ** 23 - 1]);
        const lo = {
            c: [
                [0, 0, 0, 0],
                [65535, 0, 0, 0],
            ],
            a: [
                [0, 0],
                [65535, 0],
            ],
        };
        const hi = {
            c: [
                [0, 1, 1, 1],
                [65535, 1, 1, 1],
            ],
            a: [
                [0, 1],
                [65535, 1],
            ],
        };
        const at = (k: number) => WORK.bakePair(lo, hi, 0.5, k)[0];
        expect([0, 32896, 32897, 2 ** 23 - 2, 2 ** 23 - 1].map(at)).toEqual([0, 0, 1, 253, 254]);
    });

    it("draws each held system's colour through the real Emitter at the struct's age and the particle's own draw", async () => {
        let n = 0;
        for (const s of F.real) {
            const { loaded, emitters } = await build(
                WORK,
                s.rows.map(() => pairSys(s.keys, s.keysMin)),
            );
            loaded?.update(1e-9);
            s.rows.forEach((r, i) => {
                const e = emitters[i] as AnyE;
                const p = births(e)[0];
                if (r.pct < 0.01) return;
                for (const { k, rgba } of draws(r).filter((_, j) => j % 4 === i % 4)) {
                    [p.pct, p.inv, p.mix, p.startCol] = [r.pct, r.inv, onDraw(k), { r: r.start[0] / 255, g: r.start[1] / 255, b: r.start[2] / 255, a: r.start[3] / 255 }];
                    const spy = vi.spyOn(e, "applyDisp");
                    e.update(1e-12);
                    expect(p.pct).toBe(r.pct);
                    expect(shown(spy.mock.calls[0] as unknown[]), `${s.name} ${r.pct} ${k}`).toEqual(rgba);
                    spy.mockRestore();
                    n++;
                }
            });
        }
        expect(n).toBe(11 * 63 * 8);
        let aged = 0;
        for (const [i, a] of F.aged.entries()) {
            const s = F.real[i];
            expect(a.name).toBe(s.name);
            const { loaded, emitters } = await build(
                WORK,
                a.rows.map(() => pairSys(s.keys, s.keysMin)),
            );
            loaded?.update(1e-9);
            a.rows.forEach(([pct, inv, start, k, rgba], j) => {
                const e = emitters[j] as AnyE;
                const p = births(e)[0];
                [p.pct, p.inv, p.mix, p.startCol] = [pct, inv, onDraw(k), { r: start[0] / 255, g: start[1] / 255, b: start[2] / 255, a: start[3] / 255 }];
                const spy = vi.spyOn(e, "applyDisp");
                e.update(1e-12);
                expect(shown(spy.mock.calls[0] as unknown[]), `${a.name} ${pct}`).toEqual(hex(rgba, 2));
                expect(mul(WORK.bakePair(s.keysMin, s.keys, WORK.pctLife(pct), k), start)).not.toEqual(hex(rgba, 2));
                spy.mockRestore();
                aged++;
            });
        }
        expect(aged).toBe(24);
        const black = {
            c: [
                [0, 0, 0, 0],
                [65535, 0, 0, 0],
            ],
            a: [
                [0, 0],
                [65535, 0],
            ],
        };
        const bright = {
            c: [
                [0, 1, 1, 1],
                [65535, 1, 1, 1],
            ],
            a: [
                [0, 1],
                [65535, 1],
            ],
        };
        const edges: number[] = [];
        for (const k of [0, 32896, 32897, 2 ** 23 - 2, 2 ** 23 - 1]) {
            const got = await laid(pairSys(bright, black), (p) => {
                [p.mix, p.startCol] = [onDraw(k), { r: 1, g: 1, b: 1, a: 1 }];
            });
            edges.push(got[0]);
        }
        expect(edges).toEqual([0, 0, 1, 253, 254]);
    });

    it("takes the draw the particle already made at birth: the same Math.random calls in the same order with and without the pair read", async () => {
        const s = F.real[3];
        const flow = { emission: { enabled: true, rate: { mode: "const", v: 30 }, bursts: [{ t: 0, count: 6 }] } };
        const marked = await run(WORK, [pairSys(s.keys, s.keysMin, flow)], 30);
        const plain = await run(WORK, [pairSys(s.keys, s.keysMin, flow, { bakePair: undefined })], 30);
        expect(marked.drawsAt).toEqual(plain.drawsAt);
        expect(marked.drawsAt[29]).toBeGreaterThan(30);
        const mixes = (r: typeof marked) => (r.emitters[0] as AnyE).pool.map((p: AnyE) => p.mix);
        expect(mixes(marked)).toEqual(mixes(plain));
        expect(mixes(marked).filter((v: unknown) => typeof v === "number").length).toBeGreaterThan(6);
        expect(cmp(marked, plain)).not.toBeNull();
    });

    it("leaves the pair to the path it had without the export's mark, under a Fixed track or off the UI node, and reads it where the mark is", async () => {
        const s = F.real[3];
        let apart = 0;
        for (const [r, k] of [20, 60].flatMap((i) => [0, 1 << 20, 3 << 21, 2 ** 23 - 1].map((k) => [s.rows[i], k] as const))) {
            const set = (draw: number) => (p: AnyE) => {
                [p.pct, p.inv, p.mix, p.startCol] = [r.pct, r.inv, onDraw(draw), { r: 1, g: 1, b: 1, a: 1 }];
            };
            const plain = await laid(pairSys(s.keys, s.keysMin, {}, { bakePair: undefined }), set(k));
            expect(await laid(pairSys(s.keys, s.keysMin, {}, { bakePair: false }), set(k))).toEqual(plain);
            for (const colour of [{ keys: { ...s.keys, fixed: true } }, { keysMin: { ...s.keysMin, fixed: true } }] as Sys[]) {
                const unmarked = await laid(pairSys(s.keys, s.keysMin, {}, { ...colour, bakePair: undefined }), set(k));
                expect(await laid(pairSys(s.keys, s.keysMin, {}, colour), set(k)), JSON.stringify(colour)).toEqual(unmarked);
            }
            const off = await laid(without(pairSys(s.keys, s.keysMin), "uiNode"), set(k));
            expect(off).toEqual(await laid(without(pairSys(s.keys, s.keysMin, {}, { bakePair: undefined }), "uiNode"), set(k)));
            const want = mul(WORK.bakePair(s.keysMin, s.keys, WORK.jointAge(r.pct, r.inv), k), [255, 255, 255, 255]);
            expect(await laid(pairSys(s.keys, s.keysMin), set(k))).toEqual(want);
            apart += String(want) === String(plain) ? 0 : 1;
        }
        expect(apart).toBeGreaterThan(1);
    });
});

describe("3D Start Size: each axis takes a draw of its own", () => {
    const sized = { ...quad, startSize: { mode: "range", min: 100, max: 200 }, startSizeY: { mode: "range", min: 1000, max: 2000 } };
    const kinds: [string, Sys][] = [
        ["sprites", sized],
        ["a Ram system", { ...sized, ram: RAM }],
    ];
    const shares = (p: AnyE): number[] => [(p.size - 100) / 100, ((p.sizeY ?? p.aspectY * p.size) - 1000) / 1000];
    const born = async (sys: Sys, seed: number) => {
        const rand = vi.spyOn(Math, "random").mockImplementation(seeded(seed));
        const { loaded, emitters } = await build(WORK, [sys]);
        const from = rand.mock.calls.length;
        loaded?.update(0.01);
        const out = { live: births(emitters[0]), draws: rand.mock.calls.length - from };
        rand.mockRestore();
        return out;
    };

    it("the engine's start routine gives every axis another share of its range, on every particle of the fixture", () => {
        expect(SIZES.rows).toHaveLength(32);
        for (const r of SIZES.rows) {
            const f = Math.fround;
            r.lanes.forEach((v, a) => {
                const [lo, hi] = SIZES.ranges[a];
                expect(f(v), `seed ${r.seed} axis ${a}`).toBe(f(f(lo) + f(f(r.share[a]) * f(hi - lo))));
            });
            const [x, y, z] = r.share;
            expect(Math.min(Math.abs(x - y), Math.abs(x - z), Math.abs(y - z)), `seed ${r.seed}`).toBeGreaterThan(1e-4);
        }
    });

    for (const [name, sys] of kinds) {
        it(`${name}: draws the y size apart from the x size under the field, and on the x draw without it`, async () => {
            const apart = (await born({ ...sys, stepAge: true, startSize3: true }, 41)).live.map(shares);
            expect(apart).toHaveLength(6);
            for (const [x, y] of apart) {
                expect(x).toBeGreaterThanOrEqual(0);
                expect(y).toBeGreaterThanOrEqual(0);
                expect(Math.abs(x - y)).toBeGreaterThan(1e-6);
            }
            for (const without of [{ ...sys, stepAge: true }, { ...sys, startSize3: true }, sys]) {
                for (const [x, y] of (await born(without, 41)).live.map(shares)) expect(y).toBeCloseTo(x, 9);
            }
        });

        it(`${name}: spends one more draw a birth for each further axis under the field, and none without it`, async () => {
            const deep = { ...sys, startSizeZ: { mode: "range", min: 1, max: 2 } };
            const count = async (s: Sys) => (await born(s, 7)).draws;
            const [plain, stepped] = [await count(sys), await count({ ...sys, stepAge: true })];
            expect(await count({ ...sys, startSize3: true })).toBe(plain);
            expect((await count({ ...sys, stepAge: true, startSize3: true })) - stepped).toBe(6);
            expect((await count({ ...deep, stepAge: true, startSize3: true })) - (await count({ ...deep, stepAge: true }))).toBe(12);
            expect(await count({ ...deep, startSize3: true })).toBe(await count(deep));
        });

        it(`${name}: keeps every particle as it was without the field`, async () => {
            const state = (live: AnyE[]) => live.map((p) => [p.x, p.y, p.vx, p.vy, p.size, p.sizeY ?? p.aspectY, p.rot, p.life, p.rand]);
            const [a, b] = [await born({ ...sys, stepAge: true }, 23), await born({ ...sys, stepAge: true, startSize3: false }, 23)];
            expect(state(b.live)).toEqual(state(a.live));
            expect(b.draws).toBe(a.draws);
        });
    }
});

describe("a billboard is its size on both sides, whatever the shape of its texture cell", () => {
    const one = { ...quad, pos: [0, 0], startSpeed: { mode: "const", v: 0 }, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
    const tall = { tilesX: 2, tilesY: 1, cycles: 1 };
    const corners = (s: AnyE): number[][] => {
        const m = placed(s);
        const [w, h] = [s.texture.orig.width, s.texture.orig.height];
        return [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
        ].map(([u, v]) => {
            const [x, y] = [(u - s.anchor.x) * w, (v - s.anchor.y) * h];
            return [m[0] * x + m[2] * y, m[1] * x + m[3] * y];
        });
    };
    const laid = async (sys: Sys, image: number[]) => {
        const { loaded, emitters } = await build(WORK, [sys], image);
        loaded?.update(1e-6);
        const s = births(emitters[0])[0].sprite;
        const got = { quad: corners(s), cell: [s.texture.orig.width, s.texture.orig.height] };
        loaded?.destroy();
        return got;
    };
    const byPlace = (q: number[][]) => [...q].sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    it("draws the engine's own corners on a cell twice as tall as it is wide", async () => {
        expect(SQUARES.rows).toHaveLength(64);
        for (const row of SQUARES.rows) {
            expect(row.size[1]).not.toBe(row.size[0]);
            const got = await laid({ ...one, startSize: { mode: "const", v: row.size[0] * 100 }, sheet: tall }, [8, 8]);
            expect(got.cell).toEqual([4, 8]);
            const want = byPlace(row.quad.map(([x, y]) => [x * 100, -y * 100]));
            byPlace(got.quad).forEach((c, i) => {
                expect(Object.is(c[0] + 0, want[i][0] + 0)).toBe(true);
                expect(Object.is(c[1] + 0, want[i][1] + 0)).toBe(true);
            });
        }
    });

    it("lays the same quad on a wide texture, a cropped one, a turned particle, an aligned frame and a stepped spin as on a square one", async () => {
        const size = { startSize: { mode: "const", v: 37.5 } };
        const cases: [string, Sys, number[], number[]][] = [
            ["wide", { ...one, ...size }, [16, 4], [16, 4]],
            ["sheet rows", { ...one, ...size, sheet: { tilesX: 1, tilesY: 4, cycles: 1 } }, [8, 8], [8, 2]],
            ["tiling crop", { ...one, ...size, mainST: [1, 0.5, 0, 0.25] }, [8, 8], [8, 4]],
            ["turned", { ...one, ...size, startRotation: { mode: "const", v: 30 }, sheet: tall }, [8, 8], [4, 8]],
            ["stepped", { ...one, ...size, stepAge: true, startRotation: { mode: "const", v: 30 }, sheet: tall }, [8, 8], [4, 8]],
            ["aligned", { ...one, ...size, alignFrame: [0.6, -0.8, 0, 0.8, 0.6, 0, 0, 0, 1], alignScale: [2, 0.5, 1], sheet: tall }, [8, 8], [4, 8]],
            ["pivot", { ...one, ...size, pivot: [0.25, -0.5], sheet: tall }, [8, 8], [4, 8]],
        ];
        for (const [name, sys, image, cell] of cases) {
            const got = await laid(sys, image);
            const even = await laid(without(sys, "sheet", "mainST"), [4, 4]);
            expect(got.cell, name).toEqual(cell);
            expect(even.cell, name).toEqual([4, 4]);
            expect(got.quad, name).toEqual(even.quad);
        }
        const odd = await laid({ ...one, ...size }, [6, 10]);
        const even = await laid({ ...one, ...size }, [4, 4]);
        odd.quad.flat().forEach((v, i) => {
            expect(v).toBeCloseTo(even.quad.flat()[i], 12);
        });
    });

    it("keeps a y size on its own side and the cell's shape off both", async () => {
        const sys = { ...one, startSize: { mode: "const", v: 40 }, startSizeY: { mode: "const", v: 10 }, sheet: tall };
        const got = await laid(sys, [8, 8]);
        expect(byPlace(got.quad)).toEqual([
            [-20, -5],
            [-20, 5],
            [20, -5],
            [20, 5],
        ]);
    });

    it("leaves a system without the story field on its cell's shape", async () => {
        const got = await laid({ ...without(one, "storyExact"), startSize: { mode: "const", v: 40 }, sheet: tall }, [8, 8]);
        expect(byPlace(got.quad)).toEqual([
            [-20, -40],
            [-20, 40],
            [20, -40],
            [20, 40],
        ]);
    });

    it("lays a stretched quad by its authored scales on a cell of any shape", async () => {
        const sys = { ...one, renderMode: "stretch", stretchHead: true, stretch: { lengthScale: 3, velocityScale: 0.1, cameraVelocityScale: 0 }, startSize: { mode: "const", v: 10 }, startSpeed: { mode: "const", v: 50 }, emitDir: [0.6, 0.8], pivot: [0.2, 0.25] };
        const unit = { ...sys, stretch: { ...sys.stretch, unit: 100 } };
        for (const body of [sys, unit]) {
            const even = await laid(body, [4, 4]);
            for (const image of [
                [8, 2],
                [2, 8],
                [16, 4],
            ]) {
                const got = await laid(body, image);
                expect(got.cell).toEqual(image);
                got.quad.flat().forEach((v, i) => {
                    expect(v).toBeCloseTo(even.quad.flat()[i], 11);
                });
            }
            const sides = byPlace(even.quad);
            expect(Math.hypot(sides[0][0] - sides[1][0], sides[0][1] - sides[1][1])).toBeGreaterThan(9);
        }
        const plain = await laid(sys, [2, 8]);
        const [a, b, , d] = plain.quad;
        expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeCloseTo(10, 9);
        expect(Math.hypot(d[0] - a[0], d[1] - a[1])).toBeCloseTo(3 * 10 + 0.1 * 50, 9);
    });
});

describe("the UI bake's sheet frame", () => {
    const f = Math.fround;
    type Sheet = Parameters<typeof WORK.bakeLane>[0];
    const flat = (v: number) => [
        { t: 0, v },
        { t: 1, v },
    ];
    const sheetOf = (b: (typeof SHEETED.blocks)[number]): Sheet => {
        const frame = b.frame as { mode: string; v?: number; min?: number; max?: number };
        return {
            tilesX: b.tiles[0],
            tilesY: b.tiles[1],
            cycles: b.cycles,
            frameOverTime: flat((frame.mode === "const" ? frame.v : frame.max) as number),
            ...(frame.mode === "const" ? {} : { frameMin: flat(frame.min as number) }),
            startFrame: b.start as Sheet["startFrame"],
        };
    };
    const whole = (n: number) => (Math.log2(n) | 0) === Math.log2(n);

    it("reads start plus frame times the whole cycles, less its whole part, on the bake's own draws", () => {
        expect(SHEETED.blocks.length).toBeGreaterThan(40);
        expect(SHEETED.blocks.filter((b) => b.real > 0).reduce((n, b) => n + b.real, 0)).toBe(73);
        let rows = 0;
        for (const b of SHEETED.blocks) {
            const sheet = sheetOf(b);
            for (const q of b.particles) {
                const lane = WORK.bakeLane(sheet, [q.draws[0], q.draws[1], 0]);
                expect(lane).toBe(q.value);
                expect(f(f(b.tiles[0] * b.tiles[1]) * (lane as number))).toBe(q.index);
                rows++;
            }
        }
        expect(rows).toBeGreaterThan(600);
        expect(SHEETED.blocks.some((b) => b.cycles > 1 && b.frame.mode === "range")).toBe(true);
        expect(SHEETED.blocks.some((b) => b.frame.mode === "const" && b.start.mode === "const")).toBe(true);
    });

    it("draws the cell the bake's UVs cover", async () => {
        let cells = 0;
        for (const b of SHEETED.blocks) {
            const [tx, ty] = b.tiles;
            const sheet = sheetOf(b);
            const sys = { ...quad, uiNode: 0, stepAge: true, sheet, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
            const { loaded, emitters } = await build(WORK, [sys], [tx * 8, ty * 8]);
            const frames = emitters[0].frames as PIXI.Texture[];
            expect(frames).toHaveLength(tx * ty);
            for (const q of b.particles) {
                const cell = WORK.sheetCell(sheet, WORK.bakeLane(sheet, [q.draws[0], q.draws[1], 0]) as number);
                expect(cell).toBe(Math.min(tx * ty - 1, Math.max(0, Math.floor(q.index))));
                const us = [0, 2, 4, 6].map((k) => q.uv[k]);
                const vs = [1, 3, 5, 7].map((k) => q.uv[k]);
                const t = frames[cell];
                const want = [t.frame.x / (tx * 8), (t.frame.x + t.frame.width) / (tx * 8), 1 - (t.frame.y + t.frame.height) / (ty * 8), 1 - t.frame.y / (ty * 8)];
                const got = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
                if (whole(tx) && whole(ty)) expect(got).toEqual(want.map(f));
                else
                    got.forEach((v, i) => {
                        expect(v).toBeCloseTo(want[i], 6);
                    });
                cells++;
            }
            loaded?.destroy();
        }
        expect(cells).toBeGreaterThan(600);
    });

    it("counts whole cycles only, and mixes each pair by its draw held to 0..1", () => {
        const sheet: Sheet = { tilesX: 4, tilesY: 4, cycles: 2.75, frameOverTime: flat(0.3), frameMin: flat(0.1), startFrame: { mode: "range", min: 0.2, max: 0.6 } };
        const mix = (lo: number, hi: number, t: number) => f(f(lo) + f(f(t) * f(f(hi) - f(lo))));
        const want = (a: number, b: number) => {
            const v = f(mix(0.2, 0.6, b) + f(mix(0.1, 0.3, a) * 2));
            return f(v - Math.trunc(v));
        };
        expect(WORK.bakeLane(sheet, [0.25, 0.75, 0])).toBe(want(0.25, 0.75));
        expect(WORK.bakeLane(sheet, [1.5, -2, 0])).toBe(want(1, 0));
        expect(WORK.bakeLane({ ...sheet, cycles: undefined }, [0.25, 0.75, 0])).toBe(f(mix(0.2, 0.6, 0.75) + mix(0.1, 0.3, 0.25)));
        expect(WORK.bakeLane({ ...sheet, startFrame: null }, [0.25, 0.75, 0])).toBe(f(mix(0.1, 0.3, 0.25) * 2));
    });

    it("hands a curve, a row and a sheet without a frame back to the lane law", () => {
        const sheet: Sheet = { tilesX: 2, tilesY: 2, cycles: 1, frameOverTime: flat(0.3), startFrame: { mode: "const", v: 0.2 } };
        expect(WORK.bakeLane(sheet, [0, 0, 0])).toBe(f(f(0.2) + f(0.3)));
        expect(WORK.bakeLane({ ...sheet, row: 1 }, [0, 0, 0])).toBeNull();
        expect(WORK.bakeLane({ ...sheet, frameOverTime: null }, [0, 0, 0])).toBeNull();
        expect(WORK.bakeLane({ ...sheet, startFrame: { mode: "curve", curve: flat(0.2) } }, [0, 0, 0])).toBeNull();
        const keyed = [
            { t: 0, v: 0, k: { keys: [[0, 0, 1, 1]], s: 1, m: 1, p: true } },
            { t: 1, v: 1 },
        ];
        expect(WORK.bakeLane({ ...sheet, frameOverTime: keyed } as Sheet, [0, 0, 0])).toBeNull();
    });

    it("picks a UI particle's cell by the bake's value and any other system's by the lane's", async () => {
        const sheet: Sheet = { tilesX: 4, tilesY: 4, cycles: 3, frameOverTime: flat(0.3), frameMin: flat(0.1), startFrame: { mode: "const", v: 0.05 } };
        const sys = { ...quad, stepAge: true, sheet, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
        const shown = async (s: Sys) => {
            const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
            try {
                const { loaded, emitters } = await build(WORK, [s], [32, 32]);
                loaded?.update(1e-6);
                const t = births(emitters[0])[0].sprite.texture;
                loaded?.destroy();
                return (t.frame.y / 8) * 4 + t.frame.x / 8;
            } finally {
                spy.mockRestore();
            }
        };
        expect(await shown({ ...sys, uiNode: 0 })).toBe(WORK.sheetCell(sheet, WORK.bakeLane(sheet, [0.5, 0.5, 0]) as number));
        expect(await shown(sys)).toBe(WORK.sheetCell(sheet, WORK.sheetLane(sheet, [0.5, 0.5, 0], 0)));
        expect(await shown({ ...sys, uiNode: 0 })).not.toBe(await shown(sys));
    });

    it("picks a Ram system's cell the same way", async () => {
        const sheet: Sheet = { tilesX: 4, tilesY: 4, cycles: 3, frameOverTime: flat(0.3), frameMin: flat(0.1), startFrame: { mode: "const", v: 0.05 } };
        const sys = { ...ramQuad, ram: { ...RAM, sheetRam: true }, stepAge: true, sheet, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
        const shown = async (s: Sys) => {
            const spy = vi.spyOn(Math, "random").mockReturnValue(0.5);
            try {
                const { loaded, emitters } = await build(WORK, [s], [32, 32]);
                loaded?.update(1e-6);
                const uv = Array.from(emitters[0].uvData.slice(0, 8) as Float32Array);
                loaded?.destroy();
                return (3 - Math.round(Math.min(...uv.filter((_, i) => i % 2 === 1)) * 4)) * 4 + Math.round(Math.min(...uv.filter((_, i) => i % 2 === 0)) * 4);
            } finally {
                spy.mockRestore();
            }
        };
        const [ui, plain] = [await shown({ ...sys, uiNode: 0 }), await shown(sys)];
        expect(ui).toBe(WORK.sheetCell(sheet, WORK.bakeLane(sheet, [0.5, 0.5, 0]) as number));
        expect(plain).toBe(WORK.sheetCell(sheet, WORK.sheetLane(sheet, [0.5, 0.5, 0], 0)));
        expect(ui).not.toBe(plain);
    });
});

describe("uiSheetCell: a UI particle's sheet cell and texcoords as the client's bake computes them", () => {
    const f = Math.fround;
    type Sheet = Parameters<typeof WORK.bakeLane>[0];
    type Mm = { mode: string; v?: number; min?: number; max?: number };
    type Block = { tiles: number[]; row: boolean; frame: unknown; start: unknown; cycles: number };
    const flat = (v: number) => [
        { t: 0, v },
        { t: 1, v },
    ];
    const sheetOf = (b: Block): Sheet => {
        const frame = b.frame as Mm;
        return {
            tilesX: b.tiles[0],
            tilesY: b.tiles[1],
            cycles: b.cycles,
            frameOverTime: flat((frame.mode === "const" ? frame.v : frame.max) as number),
            ...(frame.mode === "const" ? {} : { frameMin: flat(frame.min as number) }),
            startFrame: b.start as Sheet["startFrame"],
            ...(b.row ? { row: "random" as const } : {}),
            bakeCells: true,
        };
    };
    const bits = (a: ArrayLike<number>) => Array.from(new Uint32Array(Float32Array.from(a).buffer));
    const png = (uv: readonly number[]) => uv.map((v, i) => (i & 1 ? 1 - v : v));
    const outside = (tx: number, ty: number, index: number) => {
        const row = Math.floor(f(f(1 / tx) * index));
        const col = Math.floor(index) - row * tx;
        return col < 0 || col >= tx || row >= ty;
    };
    const sysOf = (s: Block, count: number, extra: Sys = {}) => ({ ...quad, uiNode: 0, stepAge: true, lifetime: { mode: "const", v: 1 }, sheet: sheetOf(s), emission: { ...quad.emission, bursts: [{ t: 0, count }] }, ...extra });

    it("reads the value and frame index of a whole sheet and of a random row on the bake's own three draws", () => {
        let rows = 0;
        for (const b of [...CELLS.real, ...CELLS.made] as unknown as (Block & { rows: number[][] })[]) {
            const sheet = sheetOf(b);
            const n = b.tiles[0] * b.tiles[1];
            for (const [r1, r2, r3, value, index] of b.rows) {
                const lane = WORK.bakeLane(sheet, [r2, r1, r3]) as number;
                expect(bits([lane]), `${b.tiles} ${b.cycles} ${r1} ${r2} ${r3}`).toEqual(bits([value]));
                expect(bits([f(f(n) * lane)])).toEqual(bits([index]));
                rows++;
            }
        }
        expect(rows).toBe(1536 + 1296);
        expect(CELLS.real.filter((s) => s.row).length).toBe(7);
        expect(CELLS.made.filter((b) => b.row).length).toBe(76);
        expect([...new Set(CELLS.made.map((b) => b.cycles))].sort((a, b) => a - b)).toEqual([0, 0.5, 1, 2.5, 3, 5, 15.99, 16]);
    });

    it("lays the bake's texcoords word for word from the frame index, outside the sheet too", () => {
        let rows = 0;
        let off = 0;
        for (const s of CELLS.real)
            for (const r of s.rows) {
                expect(bits(WORK.bakeCellUV(s.tiles[0], s.tiles[1], r[4])), `${s.name} ${r[4]}`).toEqual(bits(s.cells[r[5]]));
                rows++;
            }
        for (const b of CELLS.made)
            for (const r of b.rows.filter((x) => x.length === 13)) {
                expect(bits(WORK.bakeCellUV(b.tiles[0], b.tiles[1], r[4])), `${b.tiles} ${r[4]}`).toEqual(bits(r.slice(5)));
                rows++;
            }
        for (const [tx, ty, index, ...uv] of CELLS.animate) {
            expect(bits(WORK.bakeCellUV(tx, ty, index)), `${tx}x${ty} ${index}`).toEqual(bits(uv));
            off += Number(outside(tx, ty, index));
            rows++;
        }
        expect(rows).toBe(1536 + 912 + 2177);
        expect(off).toBe(1153);
        expect(CELLS.animate.filter((r) => r[3] < 0).length).toBe(385);
        expect(new Set(CELLS.animate.map(([tx, ty]) => `${tx}x${ty}`)).size).toBe(256);
        expect(CELLS.real.every((s) => s.rows.every((r) => !outside(s.tiles[0], s.tiles[1], r[4])))).toBe(true);
    });

    it("draws each live particle of the held systems with the bake's texcoords through the real Emitter, from birth to the last step before death", async () => {
        let checked = 0;
        for (const s of CELLS.real) {
            const rows = s.rows.filter((_, i) => i % 8 === 0);
            const image = s.tiles[0] === 3 ? [200, 200] : [128, 64];
            const { loaded, emitters } = await build(WORK, [sysOf(s, rows.length)], image);
            loaded?.update(1e-9);
            const live = births(emitters[0]);
            expect(live).toHaveLength(rows.length);
            live.forEach((p, i) => {
                p.sheetPick = [rows[i][1], rows[i][0], rows[i][2]];
            });
            const seen = live.map(() => 0);
            for (let k = 0; k <= 60; k++) {
                loaded?.update(k === 0 ? 1e-9 : 1 / 60);
                live.forEach((p, i) => {
                    if (!p.sprite.visible || p.age >= p.life) return;
                    const t = p.sprite.texture as PIXI.Texture & { bakeUV?: Float32Array };
                    const want = s.cells[rows[i][5]];
                    expect(bits(t._uvs.uvsFloat32), `${s.name} frame ${k}`).toEqual(bits(png(want)));
                    p.sprite.calculateVertices();
                    expect(bits(p.sprite.uvs)).toEqual(bits(png(want)));
                    expect(bits(t.bakeUV ?? [])).toEqual(bits(want));
                    seen[i]++;
                    checked++;
                });
            }
            expect(seen, s.name).toEqual(seen.map(() => 60));
            loaded?.destroy();
        }
        expect(checked).toBe(12 * 16 * 60);
    });

    it("takes a random row's draw in the call that drew the whole row, so every other draw keeps its place", async () => {
        const dust = CELLS.real.find((s) => s.row && s.tiles[1] === 3) as unknown as Block;
        const run = async (marked: boolean) => {
            const sys = sysOf(dust, 8, { lifetime: { mode: "const", v: 0.3 }, emission: { ...quad.emission, rate: { mode: "const", v: 40 }, bursts: [{ t: 0, count: 8 }] } });
            if (!marked) sys.sheet = without(sys.sheet as Sys, "bakeCells") as Sheet;
            const spy = vi.spyOn(Math, "random").mockImplementation(seeded(133));
            try {
                const { loaded, emitters } = await build(WORK, [sys], [30, 30]);
                const calls: number[] = [];
                const picks: number[][] = [];
                for (let k = 0; k < 30; k++) {
                    const before = spy.mock.calls.length;
                    loaded?.update(1 / 60);
                    calls.push(spy.mock.calls.length - before);
                    for (const p of births(emitters[0])) if (!picks.includes(p.sheetPick)) picks.push(p.sheetPick);
                }
                loaded?.destroy();
                return { calls, picks };
            } finally {
                spy.mockRestore();
            }
        };
        const [marked, plain] = [await run(true), await run(false)];
        expect(marked.calls).toEqual(plain.calls);
        expect(marked.calls.reduce((a, b) => a + b, 0)).toBeGreaterThan(30);
        expect(marked.picks.length).toBe(plain.picks.length);
        expect(marked.picks.map((p) => p.slice(0, 2))).toEqual(plain.picks.map((p) => p.slice(0, 2)));
        expect(plain.picks.every((p) => Number.isInteger(p[2]) && p[2] >= 0 && p[2] < 3)).toBe(true);
        expect(marked.picks.some((p) => !Number.isInteger(p[2]))).toBe(true);
        expect(marked.picks.map((p) => Math.min(2, Math.floor(p[2] * 3)))).toEqual(plain.picks.map((p) => p[2]));
    });

    it("keeps a sheet without the mark, or outside a UI node, on the cell frames it had, and leaves a custom row or a frame curve to the lane law", async () => {
        const glass = CELLS.real[0] as unknown as Block & { cells: number[][]; rows: number[][] };
        const r = glass.rows.find((x) => x[5] !== 0) as number[];
        const shown = async (s: Sys) => {
            const { loaded, emitters } = await build(WORK, [s], [200, 200]);
            loaded?.update(1e-9);
            const p = births(emitters[0])[0];
            p.sheetPick = [r[1], r[0], r[2]];
            loaded?.update(1e-9);
            const t = p.sprite.texture as PIXI.Texture & { bakeUV?: Float32Array };
            const own = (emitters[0].frames as PIXI.Texture[]).includes(t);
            loaded?.destroy();
            return { t, own };
        };
        const marked = await shown(sysOf(glass, 1));
        expect(marked.own).toBe(false);
        expect(bits(marked.t._uvs.uvsFloat32)).toEqual(bits(png(glass.cells[r[5]])));
        const sheet = sheetOf(glass);
        const plain = await shown(sysOf(glass, 1, { sheet: without(sheet as Sys, "bakeCells") }));
        expect(plain.own).toBe(true);
        expect(plain.t.bakeUV).toBeUndefined();
        expect(plain.t.frame.width).toBe(66);
        expect(bits(plain.t._uvs.uvsFloat32)).not.toEqual(bits(png(glass.cells[r[5]])));
        const free = await shown(without(sysOf(glass, 1), "uiNode"));
        expect(free.own).toBe(true);
        expect(free.t.bakeUV).toBeUndefined();
        expect(WORK.bakeLane({ ...sheet, row: 1 }, [r[1], r[0], r[2]])).toBeNull();
        expect(WORK.bakeLane({ ...sheet, row: "random", bakeCells: undefined }, [r[1], r[0], r[2]])).toBeNull();
        const keyed = [
            { t: 0, v: 0, k: { keys: [[0, 0, 1, 1]], s: 1, m: 1, p: true } },
            { t: 1, v: 1 },
        ];
        expect(WORK.bakeLane({ ...sheet, frameOverTime: keyed } as Sheet, [r[1], r[0], r[2]])).toBeNull();
    });

    it("takes the frame index and the row draw in single precision and holds a random row's fraction to 0..1, where the bake does", async () => {
        let rows = 0;
        for (const b of CELLS.edge as unknown as (Block & { rows: number[][] })[]) {
            const sheet = sheetOf(b);
            for (const [r1, r2, r3, value, index, ...uv] of b.rows) {
                expect(bits([WORK.bakeLane(sheet, [r2, r1, r3]) as number]), `${b.tiles} ${r1} ${r2} ${r3}`).toEqual(bits([value]));
                expect(bits(WORK.bakeCellUV(b.tiles[0], b.tiles[1], index))).toEqual(bits(uv));
                rows++;
            }
        }
        expect(rows).toBe(80);
        const negative = CELLS.edge.filter((b) => (b.start as Mm).v === -0.25);
        expect(negative.filter((b) => b.row).every((b) => b.rows.every((r) => r[3] >= 0))).toBe(true);
        expect(negative.filter((b) => !b.row).some((b) => b.rows.some((r) => r[3] < 0))).toBe(true);
        let drawn = 0;
        for (const b of CELLS.edge.filter((x) => ((x.start as Mm).v ?? 0) > 0)) {
            const [tx, ty] = b.tiles;
            const v = (b.start as Mm).v as number;
            expect(b.rows[0][4]).not.toBe(v * tx * ty);
            const { loaded, emitters } = await build(WORK, [sysOf(b, 1)], [tx * 10, ty * 10]);
            loaded?.update(1e-9);
            const t = births(emitters[0])[0].sprite.texture as PIXI.Texture & { bakeUV?: Float32Array };
            expect(bits(t.bakeUV ?? []), `${tx}x${ty} ${v}`).toEqual(bits(b.rows[0].slice(5)));
            expect(bits(WORK.bakeCellUV(tx, ty, v * tx * ty))).not.toEqual(bits(b.rows[0].slice(5)));
            loaded?.destroy();
            drawn++;
        }
        expect(drawn).toBe(6);
        const dust = sheetOf(CELLS.real.find((s) => s.row && s.tiles[1] === 3) as unknown as Block);
        const r = 0.3333333243333333;
        expect(Math.floor(Math.fround(r * 3))).toBe(1);
        expect(WORK.bakeLane({ ...dust, startFrame: { mode: "const", v: 0 }, frameMin: null, frameOverTime: flat(0) }, [0, 0, r])).toBe(0);
    });

    it("puts a random row drawn at 1.0, the top of the engine's lattice, past the sheet's last row as the bake does, and rounds the draw times the rows to single", () => {
        let rows = 0;
        let top = 0;
        let up = 0;
        for (const b of CELLS.top as unknown as (Block & { name: string; rows: number[][] })[]) {
            const sheet = sheetOf(b);
            const n = b.tiles[0] * b.tiles[1];
            for (const [r1, r2, r3, value, index, ...uv] of b.rows) {
                const lane = WORK.bakeLane(sheet, [r2, r1, r3]) as number;
                expect(bits([lane]), `${b.name} ${r1} ${r2} ${r3}`).toEqual(bits([value]));
                expect(bits([f(f(n) * lane)])).toEqual(bits([index]));
                expect(bits(WORK.bakeCellUV(b.tiles[0], b.tiles[1], index)), `${b.name} ${index}`).toEqual(bits(uv));
                if (r3 === 1) {
                    expect(Math.floor(f(f(1 / b.tiles[0]) * index)), b.name).toBeGreaterThanOrEqual(b.tiles[1]);
                    top++;
                }
                up += Number(Math.floor(f(r3) * b.tiles[1]) < Math.floor(f(f(r3) * b.tiles[1])));
                rows++;
            }
        }
        expect([rows, top, up]).toEqual([126, 44, 16]);
        expect(f(1 - 2 ** -52)).toBe(1);
        expect(f(1 - 2 ** -25)).toBe(1);
        expect(f(1 - 2 ** -24)).toBeLessThan(1);
    });

    it("draws a row draw that rounds to 1.0 past the sheet through the real Emitter, at the largest value Math.random returns", async () => {
        const most = 1 - 2 ** -52;
        let drawn = 0;
        for (const b of (CELLS.top as unknown as (Block & { name: string; rows: number[][] })[]).filter((x) => (x.frame as Mm).mode === "const" && (x.start as Mm).mode === "const")) {
            const want = (b.rows.find((r) => r[2] === 1) as number[]).slice(5);
            const spy = vi.spyOn(Math, "random").mockReturnValue(most);
            try {
                const { loaded, emitters } = await build(WORK, [sysOf(b, 1)], [b.tiles[0] * 10, b.tiles[1] * 10]);
                loaded?.update(1e-9);
                const p = births(emitters[0])[0];
                expect(p.sheetPick[2]).toBe(most);
                const t = p.sprite.texture as PIXI.Texture & { bakeUV?: Float32Array };
                expect(bits(t.bakeUV ?? []), b.name).toEqual(bits(want));
                expect(bits(t._uvs.uvsFloat32), b.name).toEqual(bits(png(want)));
                expect(want[5], b.name).toBeLessThan(0);
                t.frame = t.frame.clone();
                expect(bits(t._uvs.uvsFloat32), `${b.name} with its frame set again`).toEqual(bits(png(want)));
                loaded?.destroy();
                drawn++;
            } finally {
                spy.mockRestore();
            }
        }
        expect(drawn).toBe(5);
    });

    it("sizes a marked particle's quad as one cell of the sheet, the quad the unmarked system's cell sprite has", async () => {
        const blocks = [CELLS.real[0], CELLS.real.find((x) => x.row && x.tiles[0] === 4)] as unknown as Block[];
        for (const s of blocks) {
            const image = s.tiles[0] === 3 ? [200, 200] : [128, 64];
            const quadOf = async (sheet: Sheet) => {
                const spy = vi.spyOn(Math, "random").mockImplementation(seeded(134));
                try {
                    const { loaded, emitters } = await build(WORK, [sysOf(s, 4, { sheet })], image);
                    loaded?.update(1e-9);
                    loaded?.update(1 / 60);
                    const quads = births(emitters[0]).map((p) => {
                        p.sprite.calculateVertices();
                        const t = p.sprite.texture;
                        return { size: [p.sprite.width, p.sprite.height, p.sprite.scale.x, p.sprite.scale.y], frame: [t.frame.width, t.frame.height, t.orig.width, t.orig.height], v: Array.from(p.sprite.vertexData) };
                    });
                    loaded?.destroy();
                    return quads;
                } finally {
                    spy.mockRestore();
                }
            };
            const sheet = sheetOf(s);
            const [marked, plain] = [await quadOf(sheet), await quadOf(without(sheet as Sys, "bakeCells") as Sheet)];
            expect(marked).toHaveLength(4);
            expect(marked).toEqual(plain);
            const cell = [Math.floor(image[0] / s.tiles[0]), Math.floor(image[1] / s.tiles[1])];
            expect(marked.map((q) => q.frame)).toEqual(marked.map(() => [...cell, ...cell]));
        }
    });

    it("stores each texcoord's v as the single-precision 1 - v, at most half a unit in the last place of the stored word from 1 - v", () => {
        const odd = (r: number[]) => r.filter((_, i) => i & 1);
        const vs: number[] = [];
        for (const s of CELLS.real) for (const c of s.cells) vs.push(...odd(c));
        for (const b of CELLS.made) for (const r of b.rows.filter((x) => x.length === 13)) vs.push(...odd(r.slice(5)));
        for (const r of CELLS.animate) vs.push(...odd(r.slice(3)));
        for (const b of [...CELLS.edge, ...CELLS.top]) for (const r of b.rows) vs.push(...odd(r.slice(5)));
        const up = (x: number) => {
            const w = new Float32Array([x]);
            new Uint32Array(w.buffer)[0]++;
            return w[0];
        };
        let worst = 0;
        let inexact = 0;
        for (const v of vs) {
            const stored = Float32Array.from(png([0, v]))[1];
            expect(stored).toBe(f(1 - v));
            const err = Math.abs(stored - (1 - v));
            expect(err, `${v}`).toBeLessThanOrEqual((up(Math.abs(stored)) - Math.abs(stored)) / 2);
            worst = Math.max(worst, err);
            inexact += Number(err > 0);
        }
        expect([vs.length, inexact]).toEqual([13592, 3710]);
        expect(worst).toBe(2 ** -24);
        expect(f(1 + 2 ** -24)).toBe(1);
        expect(vs).toContain(-(2 ** -24));
    });
});

describe("a start frame between two constants is mixed once", () => {
    const flat = (v: number) => [
        { t: 0, v },
        { t: 1, v },
    ];
    const sheet: Parameters<typeof WORK.sheetLane>[0] = { tilesX: 2, tilesY: 2, cycles: 1, frameOverTime: flat(0), startFrame: { mode: "range", min: 0.5, max: 0.99 } };
    const sys = { ...quad, sheet, emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] } };
    const cellOf = async (s: Sys, draw: number) => {
        const spy = vi.spyOn(Math, "random").mockReturnValue(draw);
        try {
            const { loaded, emitters } = await build(WORK, [s], [16, 16]);
            loaded?.update(1e-6);
            const p = births(emitters[0])[0];
            const t = p.sprite.texture;
            loaded?.destroy();
            return [(t.frame.y / 8) * 2 + t.frame.x / 8, p.sheetPick[1]];
        } finally {
            spy.mockRestore();
        }
    };

    it("hands the lane law the draw, not the mixed start", async () => {
        const [cell, pick] = await cellOf({ ...sys, stepAge: true }, 0.5);
        expect(pick).toBe(0.5);
        expect(cell).toBe(WORK.sheetCell(sheet, WORK.sheetLane(sheet, [0, 0.5, 0], 0)));
        expect(cell).toBe(2);
    });

    it("keeps the mixed start where the older cell law reads it", async () => {
        const [, pick] = await cellOf(sys, 0.5);
        expect(pick).toBeCloseTo(0.745, 12);
        const [, bare] = await cellOf({ ...sys, stepAge: true, sheet: { ...sheet, frameOverTime: null } }, 0.5);
        expect(bare).toBeCloseTo(0.745, 12);
    });
});

describe("uiLane: a UI system's particle depth and triangle order as the engine takes them", () => {
    type Spawn = Parameters<typeof WORK.laneBirth>[0];
    type Shape = { spawn: Spawn; turn: number[]; p: [number[], number, number][] };
    const L = LANE as unknown as {
        spawn: (Shape & { name: string })[];
        stress: Shape[];
        speed: [number, number, number, number, number, number][];
        birth: [number, number, number, number, number][];
        step: { state: number; min: number; max: number; lane: boolean; u: number; z0: number[]; vz: number[]; frames: [number, number[], number[]][] }[];
        bake: { sys: string; variant: string; kind: string; row: number[]; z: number[]; keys?: number[]; written: number[] }[];
        scaled: (Shape & { name: string; cls: string; m: number; fixed: [number, number] })[];
        share: { dur: number; rate: number; cap: number; t0: number; acc: number; kind: string; steps: number | number[]; n: number; born: [number, number[]][] | number[]; bursts?: number[]; owed?: number; end?: number[]; first?: { steps: number[]; born: number[]; end: number[] } }[];
        zeros: { sys: string; spawn: Omit<Spawn, "scale">; turn: number[]; scale: number[]; p: [number[], number, number][] }[];
        settle: { kind: string; dur: number; rate: number; cap: number; t0: number; owed: number; dt: number; left: number; warm: number; warmborn: number; steps: number[]; born: number[]; end: number[] }[];
    };
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    const same = (v: number, w: number): boolean => wf(v) === w || (v === 0 && fw(w) === 0);
    const mm = (state: number, min: number, max: number): Parameters<typeof WORK.laneMinMax>[0] => (state === 3 ? { mode: "range", min, max } : { mode: "const", v: max });
    const fed = (draws: number[]): number[] =>
        draws.map((w) => {
            const n = Math.round(fw(w) / 1.1920930376163597e-7);
            return ((Math.fround(n * 1.1920930376163597e-7) === fw(w) ? n : n - 1) + 0.5) / 8388608;
        });

    it("lists the feature and keeps the unported shapes held", () => {
        expect(WORK.STORY_FEATURES).toContain("uiLane");
        for (const f of ["uiDepthStep", "uiDepthShape", "uiDepthModule"]) expect(WORK.STORY_FEATURES).not.toContain(f);
    });

    it("gives a cone's and a cone volume's birth z and velocity z on the engine's own draws, word for word", () => {
        let n = 0;
        for (const s of [...L.spawn, ...L.stress]) {
            const m = WORK.laneRows(s.turn, s.spawn.scale);
            for (const [draws, z, dz] of s.p) {
                const [gz, gdz] = WORK.laneBirth(s.spawn, m, draws.map(fw));
                expect(same(gz, z) && wf(gdz) === dz, `${s.spawn.type} ${draws}`).toBe(true);
                n++;
            }
        }
        expect(n).toBe(552 + 384 + 96);
        expect(L.stress.some((t) => t.p.some(([, , dz]) => dz === 0x3f800000))).toBe(true);
        expect(L.spawn.filter((s) => s.spawn.type === 8).length).toBe(11);
    });

    it("takes the shape's draws in the engine's order and count when the story spawn hands them over", () => {
        for (const s of L.spawn)
            for (const [draws, z] of s.p.slice(0, 6)) {
                const feed = fed(draws);
                let calls = 0;
                const spy = vi.spyOn(Math, "random").mockImplementation(() => feed[calls++ % feed.length]);
                const drew: number[] = [];
                WORK.storySpawn(s.spawn, undefined, undefined, drew);
                spy.mockRestore();
                expect(calls, s.name).toBe(draws.length);
                expect(drew.map(wf)).toEqual(draws);
                expect(same(WORK.laneBirth(s.spawn, WORK.laneRows(s.turn, s.spawn.scale), drew)[0], z)).toBe(true);
            }
    });

    it("multiplies the unit z by the start speed the engine draws, between two constants or one", () => {
        for (const [state, min, max, u, dz, vz] of L.speed) expect(wf(Math.fround(WORK.laneMinMax(mm(state, min, max), fw(u)) * fw(dz)))).toBe(vz);
        expect(new Set(L.speed.map((r) => r[0]))).toEqual(new Set([0, 3]));
    });

    it("moves a newborn by (v + o) x (mod x dt) and every later step by ((v + o) x mod) x dt", () => {
        let parted = 0;
        for (const [z, v, mod, dt, out] of L.birth) {
            expect(same(WORK.laneStep(fw(z), fw(v), fw(mod), fw(dt), true), out)).toBe(true);
            parted += Number(!same(WORK.laneStep(fw(z), fw(v), fw(mod), fw(dt), false), out));
        }
        expect(parted).toBeGreaterThan(5);
        let steps = 0;
        let fresh = 0;
        for (const t of L.step) {
            const z = t.z0.map(fw);
            for (const [dt, mods, out] of t.frames)
                for (let i = 0; i < 4; i++) {
                    if (t.state === 3) expect(wf(WORK.laneMinMax(mm(3, t.min, t.max), fw(t.u)))).toBe(mods[i]);
                    const mod = t.lane ? fw(mods[i]) : 1;
                    expect(same(WORK.laneStep(z[i], fw(t.vz[i]), mod, fw(dt), false), out[i])).toBe(true);
                    fresh += Number(!same(WORK.laneStep(z[i], fw(t.vz[i]), mod, fw(dt), true), out[i]));
                    z[i] = fw(out[i]);
                    steps++;
                }
        }
        expect(steps).toBe(10 * 40 * 4);
        expect(fresh).toBeGreaterThan(5);
    });

    it("writes the engine's triangle order from the engine's z, ties and sort thresholds included", () => {
        const kinds = new Set<string>();
        let tied = 0;
        for (const t of L.bake) {
            const row = t.row.map(fw);
            const zs = t.z.map(fw);
            if (t.keys) expect(zs.map((z) => wf(WORK.laneKey(row, z)))).toEqual(t.keys);
            expect(WORK.laneOrder(row, zs), `${t.sys} ${t.variant} ${t.kind} ${zs.length}`).toEqual(t.written);
            kinds.add(`${t.kind} ${zs.length > 8 ? "sorted" : "inserted"}`);
            tied += Number(new Set(zs.map((z) => WORK.laneKey(row, z))).size < zs.length);
        }
        expect(kinds.size).toBe(7);
        expect(L.bake.filter((t) => t.kind === "apart").length).toBe(18);
        expect(tied).toBeGreaterThan(100);
        expect(new Set(L.bake.map((t) => t.sys)).size).toBe(23);
    });

    it("gives the birth z and velocity z word for word under shape scales that are not one, negative and zero ones included", () => {
        let n = 0;
        let flipped = 0;
        for (const s of L.scaled) {
            const m = WORK.laneRows(s.turn, s.spawn.scale);
            const d = WORK.laneDraw((s.m + 0.5) / 8388608);
            for (const [draws, z, dz] of [...s.p, [[d, d, d].map(wf), ...s.fixed] as [number[], number, number]]) {
                const [gz, gdz] = WORK.laneBirth(s.spawn, m, draws.map(fw));
                expect([wf(gz), wf(gdz)], `${s.name} ${s.cls} ${draws}`).toEqual([z, dz]);
                n++;
            }
            if (s.spawn.scale[2] < 0) flipped += s.p.filter(([, , dz]) => dz === 0).length;
        }
        expect(n).toBe(230 * 4);
        expect(new Set(L.scaled.map((s) => s.cls)).size).toBe(10);
        expect(flipped).toBeGreaterThan(0);
    });

    it("keeps the sign of a zero velocity z as the engine does under +0 and -0 shape scales and quarter turns", () => {
        let n = 0;
        let negative = 0;
        for (const s of L.zeros) {
            const [turn, scale] = [s.turn.map(fw), s.scale.map(fw)];
            const m = WORK.laneRows(turn, scale);
            for (const [draws, z, dz] of s.p) {
                const [gz, gdz] = WORK.laneBirth({ ...s.spawn, scale } as Spawn, m, draws.map(fw));
                expect([wf(gz), wf(gdz)], `${s.sys} ${s.turn} ${s.scale} ${draws}`).toEqual([z, dz]);
                n++;
                negative += Number(dz === 0x80000000);
            }
        }
        expect(n).toBe(581);
        expect(negative).toBeGreaterThan(150);
        expect(L.zeros.filter((s) => s.scale.includes(0x80000000)).length).toBeGreaterThan(300);
        expect(new Set(L.zeros.map((s) => s.spawn.type))).toEqual(new Set([4, 8]));
    });

    const shareSteps = (t: (typeof L.share)[number]): number[] => (Array.isArray(t.steps) ? t.steps.map(fw) : Array<number>(t.n).fill(fw(t.steps)));

    it("counts a step's births and gives each newborn its part of the step as the engine's emission does, frame by frame", () => {
        let born = 0;
        let doubled = 0;
        let multi = 0;
        for (const t of L.share.filter((s) => s.kind !== "warm")) {
            const want = new Map(t.born as [number, number[]][]);
            let [clock, acc, alive] = [fw(t.t0), fw(t.acc), 0];
            for (const [i, step] of shareSteps(t).entries()) {
                const [to, sum, amount, a] = WORK.laneCount(clock, acc, step, fw(t.dur), fw(t.rate));
                const n = Math.trunc(sum);
                [clock, acc] = [to, Math.fround(sum - n)];
                const room = Math.max(t.cap - alive, 0);
                const ours = Array.from({ length: Math.min(n, room) }, (_, k) => wf(WORK.laneShare(a, acc, k, step)));
                const got = want.get(i) ?? [];
                expect(got.slice(0, ours.length), `${i}`).toEqual(ours);
                for (const w of got.slice(ours.length)) expect(w).toBe(wf(WORK.laneShare(0, 0, 0, step)));
                if (!t.bursts) expect(got.length).toBe(ours.length);
                alive += got.length;
                born += got.length;
                multi += Number(got.length > 1);
                if (t.kind === "60" || t.kind === "30") doubled += ours.filter((w, k) => wf(Math.min(1, Math.max(1e-6, (1 / amount) * (acc + k))) * (t.kind === "30" ? 1 / 30 : 1 / 60)) !== w).length;
            }
        }
        expect(born).toBe(5625);
        expect(multi).toBeGreaterThan(500);
        expect(doubled).toBeGreaterThan(100);
    });

    it("runs a pre-roll's births on the engine's fixed steps and leaves its clock, spacing and accumulator words", () => {
        const warm = L.share.filter((s) => s.kind === "warm");
        expect(warm.length).toBe(10);
        for (const t of warm) {
            const { steps } = WORK.storyWarmSteps(fw(t.owed as number), fw(t.dur));
            expect(steps).toEqual(shareSteps(t));
            let [clock, acc, a, alive] = [fw(t.t0), 0, 0, 0];
            const got: number[] = [];
            for (const step of steps) {
                const [to, sum, , sp] = WORK.laneCount(clock, acc, step, fw(t.dur), fw(t.rate));
                const n = Math.trunc(sum);
                [clock, acc, a] = [to, Math.fround(sum - n), sp];
                for (let k = 0; k < Math.min(n, t.cap - alive); k++) got.push(wf(WORK.laneShare(a, acc, k, step)));
                alive = Math.min(t.cap, alive + n);
            }
            expect(got).toEqual(t.born);
            expect([clock, a, acc].map(wf)).toEqual(t.end);
        }
    });

    const cone = { type: 4, lin: [100, 0, 0, 0, 100, 0, 0, 0, 1], unit: 100, rot: [0, 0.89, -0.46, 0, 0.46, 0.89, 1, 0, 0], scale: [1, 1, 1], pos: [0, 0, 0], radius: 0.61, thickness: 1, arc: 360, angle: 0, length: 5, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 };
    const lane = (row: number[] | null): Sys => ({
        ...quad,
        stepAge: true,
        storyExact: true,
        birthSpread: true,
        uiNode: 4,
        uiSort: 0,
        arrayOrder: 0.3,
        lifetime: { mode: "const", v: 5 },
        spawn3: cone,
        depth: { cam: 10000, unit: 100, world: false, pace: { mode: "range", min: 0.2, max: 0.05 } },
        uiLane: { turn: [-17, -90, 0], speed: { mode: "const", v: 1 }, row },
    });

    it("births a newborn and gives it its part step on the draws the engine would hand its routines", async () => {
        const d = WORK.laneDraw(0.2238);
        const dice = vi.spyOn(Math, "random").mockReturnValue(0.2238);
        try {
            const speed = { mode: "range" as const, min: 1, max: 0.4 };
            const point = { ...cone, radius: 0 };
            const { loaded, emitters } = await build(WORK, [{ ...lane([0.01, 90]), spawn3: point, uiLane: { turn: [10, 20, 30], speed, row: [0.01, 90] }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 3 }] } }]);
            loaded?.update(1 / 60);
            const [z0, dz] = WORK.laneBirth(point, WORK.laneRows([10, 20, 30], point.scale), [d, d]);
            const vz = Math.fround(WORK.laneMinMax(speed, d) * dz);
            expect(vz).not.toBe(Math.fround(WORK.laneMinMax(speed, 0.2238) * dz));
            expect(vz).not.toBe(WORK.laneMinMax(speed, d) * dz);
            const mod = WORK.laneMinMax({ mode: "range", min: 0.2, max: 0.05 }, d);
            const burst = WORK.laneShare(0, 0, 0, 1 / 60);
            const part = WORK.laneStep(z0, vz, mod, burst, true);
            const live: AnyE[] = (emitters[0] as AnyE).seats.live;
            expect(live.length).toBe(3);
            for (const p of live) expect([p.vzl, p.zl, p.age]).toEqual([vz, part, burst]);
        } finally {
            dice.mockRestore();
        }
    });

    it("steps every later frame by the modifier of the particle heading its group of four", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1181));
        try {
            const sys = { ...lane([0.01, 90]), uiLane: { turn: [0, 0, 0], speed: { mode: "range", min: 1, max: 0.4 }, row: [0.01, 90] } };
            const { loaded, emitters } = await build(WORK, [{ ...sys, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 11 }] } }]);
            const e = emitters[0] as AnyE;
            loaded?.update(1 / 60);
            let led = 0;
            for (let k = 0; k < 5; k++) {
                const before = new Map<AnyE, number>(e.seats.live.map((p: AnyE) => [p, p.zl]));
                loaded?.update(1 / 60);
                for (const p of e.seats.live as AnyE[]) {
                    const mod = WORK.laneMinMax({ mode: "range", min: 0.2, max: 0.05 }, WORK.laneDraw(p.paceLead));
                    expect(p.zl).toBe(WORK.laneStep(before.get(p) as number, p.vzl, mod, 1 / 60, false));
                    led += Number(p.paceLead !== p.pace);
                }
            }
            expect(led).toBeGreaterThan(20);
        } finally {
            dice.mockRestore();
        }
    });

    it("groups a two-constant speed modifier by four: newborns by their place in the emission, the rest by the particle array", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(118));
        try {
            const { loaded, emitters } = await build(WORK, [
                {
                    ...lane([0.01, 90]),
                    emission: {
                        enabled: true,
                        rate: { mode: "const", v: 0 },
                        bursts: [
                            { t: 0, count: 3 },
                            { t: 0.05, count: 5 },
                        ],
                    },
                },
            ]);
            const e = emitters[0] as AnyE;
            loaded?.update(0.02);
            const first: AnyE[] = [...e.seats.live];
            expect(first.length).toBe(3);
            for (const p of first) expect(p.paceLead).toBe(first[0].pace);
            loaded?.update(0.04);
            const live: AnyE[] = e.seats.live;
            const fresh = live.filter((p) => !first.includes(p));
            expect(live.length).toBe(8);
            expect(live.slice(0, 3)).toEqual(first);
            const emitted = [...fresh.slice(1), fresh[0]];
            for (const [j, p] of emitted.entries()) expect(p.paceLead).toBe(emitted[j & ~3].pace);
            loaded?.update(0.01);
            for (const [i, p] of live.entries()) expect(p.paceLead).toBe(live[i & ~3].pace);
            expect(fresh[0].paceLead).toBe(first[0].pace);
        } finally {
            dice.mockRestore();
        }
    });

    it("draws by the lane's keys under the reader's row, nothing without one, and keeps its draws to the count without the lane", async () => {
        const run = async (s: Sys) => {
            let calls = 0;
            const rnd = seeded(1180);
            const dice = vi.spyOn(Math, "random").mockImplementation(() => {
                calls++;
                return rnd();
            });
            try {
                const { loaded, emitters } = await build(WORK, [{ ...s, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 20 }] } }]);
                for (let k = 0; k < 6; k++) loaded?.update(1 / 60);
                return { e: emitters[0] as AnyE, calls };
            } finally {
                dice.mockRestore();
            }
        };
        const row = [Math.fround(0.01 * 1.0859894752502441), 90];
        const keyed = await run(lane(row));
        const live: AnyE[] = keyed.e.seats.live;
        expect(live.length).toBe(20);
        expect(live.every((p) => Number.isFinite(p.zl) && p.zl === Math.fround(p.zl))).toBe(true);
        const want = WORK.laneOrder(
            row,
            live.map((p) => p.zl),
        ).map((k) => [keyed.e.pool.indexOf(live[k >> 1]), k & 1]);
        const shown = keyed.e.container.children.find((c: AnyE) => "halves" in c);
        expect(shown.halves.length).toBe(40);
        expect(shown.halves.map((h: AnyE) => [keyed.e.pool.findIndex((p: AnyE) => p.sprite === Object.getPrototypeOf(h)), h.indices[0] === 0 ? 0 : 1])).toEqual(want);
        expect(new Set(live.map((p) => WORK.laneKey(row, p.zl))).size).toBeGreaterThan(1);
        const blind = await run(lane(null));
        expect(blind.e.container.children.find((c: AnyE) => "halves" in c).halves).toEqual([]);
        const plain = await run(without(lane(row), "uiLane"));
        expect(plain.e.seats.live.every((p: AnyE) => p.zl === undefined && p.paceLead === undefined)).toBe(true);
        expect(plain.calls).toBe(keyed.calls);
    });

    it("births a lane particle through the emitter under the shape's own scale, on the engine's words", async () => {
        const firsts = [L.scaled[0].name, (L.scaled.find((s) => s.spawn.type === 8) as (typeof L.scaled)[number]).name];
        const picks = L.scaled.filter((s) => firsts.includes(s.name));
        let moved = 0;
        for (const s of picks) {
            const u = (s.m + 0.5) / 8388608;
            const dice = vi.spyOn(Math, "random").mockReturnValue(u);
            try {
                const row = [0.01, 90];
                const { loaded, emitters } = await build(WORK, [{ ...lane(row), spawn3: { ...cone, ...s.spawn }, uiLane: { turn: s.turn, speed: { mode: "const", v: 1 }, row }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 2 }] } }]);
                loaded?.update(1 / 60);
                const [z, dz] = s.fixed.map(fw);
                const mod = WORK.laneMinMax({ mode: "range", min: 0.2, max: 0.05 }, WORK.laneDraw(u));
                const live: AnyE[] = (emitters[0] as AnyE).seats.live;
                expect(live.length).toBe(2);
                for (const p of live) expect([wf(p.vzl), wf(p.zl)], `${s.name} ${s.cls}`).toEqual([wf(dz), wf(WORK.laneStep(z, dz, mod, WORK.laneShare(0, 0, 0, 1 / 60), true))]);
                const d = WORK.laneDraw(u);
                moved += Number(
                    WORK.laneBirth({ ...cone, ...s.spawn }, WORK.laneRows(s.turn, [1, 1, 1]), [d, d, d])
                        .map(wf)
                        .join() !== [z, dz].map(wf).join(),
                );
            } finally {
                dice.mockRestore();
            }
        }
        expect(picks.length).toBe(20);
        expect(moved).toBeGreaterThan(15);
    });

    it("hands each newborn the engine's part of the step from the emitter's own clock and accumulator", async () => {
        const runs = L.share.filter((s) => s.kind === "emitter");
        let checked = 0;
        let multi = 0;
        for (const t of runs) {
            const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1190));
            try {
                const { loaded, emitters } = await build(WORK, [{ ...lane([0.01, 90]), duration: fw(t.dur), maxParticles: 1000, lifetime: { mode: "const", v: 50 }, emission: { enabled: true, rate: { mode: "const", v: fw(t.rate) }, bursts: [] } }]);
                const e = emitters[0] as AnyE;
                const seen = new Set<AnyE>();
                const want = new Map(t.born as [number, number[]][]);
                for (let i = 0; i < t.n; i++) {
                    loaded?.update(1 / 60);
                    const fresh = (e.pool as AnyE[]).filter((p) => p.sprite.visible && !seen.has(p));
                    for (const p of fresh) seen.add(p);
                    expect(
                        fresh.map((p) => wf(p.age)),
                        `${fw(t.rate)} ${i}`,
                    ).toEqual(want.get(i) ?? []);
                    checked += fresh.length;
                    multi += Number(fresh.length > 1);
                }
            } finally {
                dice.mockRestore();
            }
        }
        expect(runs.length).toBe(7);
        expect(checked).toBe(runs.reduce((n, t) => n + (t.born as [number, number[]][]).reduce((m, [, b]) => m + b.length, 0), 0));
        expect(multi).toBeGreaterThan(200);
    });

    it("leaves a pre-rolled lane system's clock and accumulator where the engine's first frame after the pre-roll leaves them", async () => {
        const start = (sec: number, dur: number) => Math.fround((Math.ceil(sec / dur) * dur - sec) % dur);
        const warm = L.share.filter((s) => s.kind === "warm" && start(fw(s.owed as number), fw(s.dur)) === fw(s.t0));
        expect(warm.length).toBeGreaterThan(7);
        let leftover = 0;
        for (const t of warm) {
            const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1191));
            try {
                const sys = { ...lane([0.01, 90]), duration: fw(t.dur), prewarm: true, prewarmSec: fw(t.owed as number), maxParticles: t.cap, lifetime: { mode: "const", v: 50 }, emission: { enabled: true, rate: { mode: "const", v: fw(t.rate) }, bursts: [] } };
                const { loaded, emitters } = await build(WORK, [sys]);
                loaded?.update(1 / 60);
                const e = emitters[0] as AnyE;
                const first = t.first as { steps: number[]; born: number[]; end: number[] };
                leftover += Number(first.steps.length === 2);
                expect([wf(e.laneT), wf(e.emitAcc)]).toEqual([first.end[0], first.end[2]]);
                expect((e.pool as AnyE[]).filter((p) => p.sprite.visible).length).toBe((t.born as number[]).length + first.born.length);
            } finally {
                dice.mockRestore();
            }
        }
        expect(leftover).toBeGreaterThan(6);
    });

    it("steps the first frame after a pre-roll by the engine's words: the frame, then the leftover rounded through the frame, a frame step at a time down to 1e-6", async () => {
        const kinds: Record<string, number> = {};
        let doubled = 0;
        for (const t of L.settle) {
            const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1201));
            try {
                const sys = { ...lane([0.01, 90]), duration: fw(t.dur), prewarm: true, prewarmSec: fw(t.owed), maxParticles: t.cap, lifetime: { mode: "const", v: 50 }, emission: { enabled: true, rate: { mode: "const", v: fw(t.rate) }, bursts: [] } };
                const { loaded, emitters } = await build(WORK, [sys]);
                const e = emitters[0] as AnyE;
                const update = e.update.bind(e);
                const steps: number[] = [];
                let depth = 0;
                e.update = (dt: number, ...rest: unknown[]) => {
                    if (depth === 0) steps.push(dt);
                    depth++;
                    try {
                        return update(dt, ...rest);
                    } finally {
                        depth--;
                    }
                };
                const dt = t.kind === "floor" ? fw(t.dt) : t.kind === "fine" ? 1 / 240 : 1 / 60;
                expect(wf(dt)).toBe(t.dt);
                loaded?.update(dt);
                expect(steps.map(wf), `${t.kind} ${t.owed}`).toEqual(t.steps);
                expect([wf(e.laneT), wf(e.emitAcc)], `${t.kind} ${t.owed}`).toEqual([t.end[0], t.end[2]]);
                expect((e.pool as AnyE[]).filter((p) => p.sprite.visible).length).toBe(t.warmborn + t.born.length);
                kinds[t.kind] = (kinds[t.kind] ?? 0) + 1;
                doubled += Number(wf(Math.fround(Math.fround(fw(t.left) + dt) - dt)) !== t.steps[1]);
            } finally {
                dice.mockRestore();
            }
        }
        expect(kinds).toEqual({ real: 4, clock: 8, twice: 6, floor: 2, fine: 4 });
        expect(doubled).toBeGreaterThan(10);
        expect(L.settle.filter((t) => t.kind === "twice").every((t) => t.steps.length === 3)).toBe(true);
        expect(L.settle.filter((t) => t.kind === "floor").every((t) => t.left === 0x358637bd && t.steps.length === 2)).toBe(true);
        expect(L.settle.filter((t) => t.kind === "fine").every((t) => t.steps.length > 3)).toBe(true);
    });

    const LIFE = LANE as unknown as { life: number[][]; death: number[][]; floor: number[][] };
    const lifeSpec = (r: number[]) => mm(r[0], fw(r[1]), fw(r[2]));
    const onDraw = (k: number): number => (k + 0.5) / 8388608;
    const lifeAlt = (r: number[]) => {
        const f = Math.fround;
        const [lo, hi, u] = [fw(r[1]), fw(r[2]), WORK.laneDraw(onDraw(r[3]))];
        const two = r[0] === 3;
        return {
            doubled: two ? f(lo + (hi - lo) * u) : hi,
            swapped: two ? f(f(f(1 - u) * lo) + f(u * hi)) : hi,
            raw: WORK.laneMinMax(lifeSpec(r), onDraw(r[3])),
            coarse: Math.max(1e-4, WORK.laneMinMax(lifeSpec(r), u)),
        };
    };

    it("gives a lane particle the inverse lifetime the engine's start routine stores, from its lattice draw and floored at 1e-5", () => {
        const apart = { doubled: 0, swapped: 0, raw: 0, coarse: 0 };
        for (const r of LIFE.life) {
            const life = WORK.laneLife(lifeSpec(r), onDraw(r[3]));
            expect([wf(life), wf(WORK.unityRecip(life))], `${r}`).toEqual([r[4], r[5]]);
            for (const [k, v] of Object.entries(lifeAlt(r))) apart[k as keyof typeof apart] += Number(wf(WORK.unityRecip(v)) !== r[5]);
        }
        expect(LIFE.life.length).toBe(928);
        expect(LIFE.life.filter((r) => fw(r[4]) < 1e-4).length).toBe(158);
        expect(apart).toEqual({ doubled: 95, swapped: 176, raw: 244, coarse: 154 });
    });

    it("births a lane particle through the emitter with the engine's lifetime words on its own draw, a double lerp, the other association, a raw draw and a coarse floor each missing", async () => {
        const counted = { doubled: 0, swapped: 0, raw: 0, coarse: 0 };
        const picks = LIFE.life.filter((r) => {
            const alt = lifeAlt(r);
            const off = Object.entries(alt).filter(([k, v]) => wf(WORK.unityRecip(v)) !== r[5] && counted[k as keyof typeof counted] < 12);
            for (const [k] of off) counted[k as keyof typeof counted]++;
            return off.length > 0 || r[0] === 0;
        });
        let floored = 0;
        for (const r of picks) {
            const dice = vi.spyOn(Math, "random").mockReturnValue(onDraw(r[3]));
            try {
                const { loaded, emitters } = await build(WORK, [{ ...lane([0.01, 90]), lifetime: lifeSpec(r), emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } }]);
                loaded?.update(1 / 60);
                const born = ((emitters[0] as AnyE).pool as AnyE[]).filter((p) => p.inv !== undefined);
                expect(born.length).toBe(1);
                expect([wf(born[0].life), wf(born[0].inv)], `${r}`).toEqual([r[4], r[5]]);
                floored += Number(r[0] === 0 && fw(r[2]) < fw(r[4]));
            } finally {
                dice.mockRestore();
            }
        }
        expect(counted).toEqual({ doubled: 12, swapped: 12, raw: 12, coarse: 12 });
        expect(floored).toBeGreaterThan(5);
    });

    it("draws a lane particle's lifetime from the Math.random call the system takes for it without the lane", async () => {
        const life = { mode: "range" as const, min: 0.5, max: 2 };
        const run = async (s: Sys) => {
            const rnd = seeded(1223);
            const seq: number[] = [];
            const dice = vi.spyOn(Math, "random").mockImplementation(() => seq[seq.push(rnd()) - 1]);
            try {
                const { loaded, emitters } = await build(WORK, [{ ...s, lifetime: life, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } }]);
                loaded?.update(1 / 60);
                const [p] = ((emitters[0] as AnyE).pool as AnyE[]).filter((q) => q.inv !== undefined);
                return { p, seq };
            } finally {
                dice.mockRestore();
            }
        };
        const plain = await run(without(lane([0.01, 90]), "uiLane"));
        const laned = await run(lane([0.01, 90]));
        const at = plain.seq.flatMap((u, i) => (Math.max(1e-4, 0.5 + 1.5 * u) === plain.p.life ? [i] : []));
        const drawn = laned.seq.flatMap((u, i) => (WORK.laneLife(life, u) === laned.p.life ? [i] : []));
        expect(at.length).toBe(1);
        expect(drawn).toEqual(at);
        expect(laned.seq.length).toBe(plain.seq.length);
    });

    it("kills a lane particle on the step the engine kills it, where a lerp in doubles or the earlier lifetime law moves the death", async () => {
        let moved = 0;
        for (const [min, max, k, inv, death] of LIFE.death) {
            const dice = vi.spyOn(Math, "random").mockReturnValue(onDraw(k));
            try {
                const { loaded, emitters } = await build(WORK, [{ ...lane([0.01, 90]), duration: 10, lifetime: { mode: "range", min: fw(min), max: fw(max) }, emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] } }]);
                loaded?.update(1 / 60);
                const [p] = ((emitters[0] as AnyE).pool as AnyE[]).filter((q) => q.inv !== undefined);
                expect(wf(p.inv)).toBe(inv);
                let steps = 0;
                for (; p.sprite.visible && steps < 400; steps++) loaded?.update(1 / 60);
                expect(steps, `${min} ${max} ${k}`).toBe(death);
                const raw = Math.fround(Math.max(1e-4, fw(min) + (fw(max) - fw(min)) * onDraw(k)));
                const u = WORK.laneDraw(onDraw(k));
                const doubled = Math.fround(fw(min) + (fw(max) - fw(min)) * u);
                const ages = (life: number) => {
                    const step = WORK.unityRecip(life);
                    let pct = WORK.unityAge(0, WORK.laneShare(0, 0, 0, 1 / 60), step);
                    let n = 0;
                    for (; pct <= 100 && n < 4000; n++) pct = WORK.unityAge(pct, 1 / 60, step);
                    return n;
                };
                expect(ages(WORK.laneLife({ mode: "range", min: fw(min), max: fw(max) }, onDraw(k)))).toBe(death);
                moved += Number(ages(raw) !== death || ages(doubled) !== death);
            } finally {
                dice.mockRestore();
            }
        }
        expect(LIFE.death.length).toBe(47);
        expect(moved).toBeGreaterThan(20);
    });

    it("kills a lane newborn in its birth step when its part of the step passes a lifetime under 1e-4, and draws nothing of it", async () => {
        const fates = { died: 0, lived: 0 };
        for (const [rate, share, life, inv, pct, dies] of LIFE.floor) {
            const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1221));
            try {
                const emission = rate ? { enabled: true, rate: { mode: "const", v: fw(rate) }, bursts: [] } : { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] };
                const { loaded, emitters } = await build(WORK, [{ ...lane([0.01, 90]), duration: 3, maxParticles: 1000, lifetime: { mode: "const", v: fw(life) }, emission }]);
                const e = emitters[0] as AnyE;
                loaded?.update(1 / 60);
                const born = (e.pool as AnyE[]).filter((p) => p.inv !== undefined);
                expect(born.length).toBe(1);
                const [p] = born;
                expect([wf(p.age), wf(p.inv), wf(p.pct)], `${fw(life)} ${share}`).toEqual([share, inv, pct]);
                expect([p.sprite.visible, e.seats.live.includes(p)]).toEqual([!dies, !dies]);
                expect(e.container.children.find((c: AnyE) => "halves" in c).halves.length).toBe(dies ? 0 : 2);
                fates[dies ? "died" : "lived"]++;
            } finally {
                dice.mockRestore();
            }
        }
        expect(fates).toEqual({ died: 14, lived: 16 });
        expect(LIFE.floor.filter(([, share, life, , , dies]) => dies && WORK.unityAge(0, fw(share), WORK.unityRecip(Math.max(1e-4, fw(life)))) <= 100).length).toBe(5);
    });

    it("steps the survivors of a frame with deaths by the modifier of the head of their group in the array before the deaths, the next frame by the array the deaths leave", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1222));
        try {
            const pace = { mode: "range" as const, min: 0.2, max: 0.05 };
            const { loaded, emitters } = await build(WORK, [{ ...lane([0.01, 90]), emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 11 }] } }]);
            const e = emitters[0] as AnyE;
            loaded?.update(1 / 60);
            const before: AnyE[] = [...e.seats.live];
            expect(before.length).toBe(11);
            for (const [i, p] of before.entries()) p.vzl = Math.fround(0.3 + 0.01 * i);
            const dead = new Set([before[1], before[4], before[10]]);
            for (const p of dead) p.pct = 99.99999;
            const z0 = new Map(before.map((p) => [p, p.zl]));
            loaded?.update(1 / 60);
            const after: AnyE[] = [...e.seats.live];
            const kept = [...before];
            WORK.arrayKill(kept, (p) => dead.has(p));
            expect(after).toEqual(kept);
            let own = 0;
            for (const p of after) {
                const head = before[before.indexOf(p) & ~3];
                expect(p.zl).toBe(WORK.laneStep(z0.get(p), p.vzl, WORK.laneMinMax(pace, WORK.laneDraw(head.pace)), 1 / 60, false));
                own += Number(p.zl !== WORK.laneStep(z0.get(p), p.vzl, WORK.laneMinMax(pace, WORK.laneDraw(p.pace)), 1 / 60, false));
            }
            expect(own).toBeGreaterThan(3);
            expect(after.some((p) => dead.has(before[before.indexOf(p) & ~3]))).toBe(true);
            const z1 = new Map(after.map((p) => [p, p.zl]));
            loaded?.update(1 / 60);
            for (const [j, p] of after.entries()) expect(p.zl).toBe(WORK.laneStep(z1.get(p), p.vzl, WORK.laneMinMax(pace, WORK.laneDraw(after[j & ~3].pace)), 1 / 60, false));
            expect(after.some((p, j) => after[j & ~3] !== before[before.indexOf(p) & ~3])).toBe(true);
        } finally {
            dice.mockRestore();
        }
    });
});

describe("emitLaw: a story system's births counted on the engine's own clock", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Run = (typeof EMITS.runs)[number];
    const plain = (t: Pick<Run, "dur" | "looping" | "speed" | "rate" | "bursts" | "burst">, mark = true): Sys => ({
        blend: "additive",
        tex: 0,
        renderMode: "billboard",
        storyExact: true,
        stepAge: true,
        birthSpread: true,
        ...(mark ? { emitLaw: true } : {}),
        duration: fw(t.dur),
        looping: t.looping,
        maxParticles: 100000,
        simSpeed: fw(t.speed),
        lifetime: { mode: "const", v: 0.1 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        pos: [0, 0],
        emission: { enabled: true, rate: { mode: "const", v: fw(t.rate) }, bursts: t.bursts.map((b) => ({ t: fw(b), count: t.burst })) },
    });
    /** Each frame's newborns as the dt word the emitter hands each one. */
    async function births(sys: Sys, dts: number[]): Promise<number[][]> {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1431));
        try {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0] as AnyE;
            let frame: number[] = [];
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                frame.push(wf(e.born));
                return spawn();
            };
            const out: number[][] = [];
            for (const dt of dts) {
                frame = [];
                loaded?.update(dt);
                out.push(frame);
            }
            return out;
        } finally {
            dice.mockRestore();
        }
    }
    const want = (t: Run, i: number): number[] => (t.born as [number, number[]][]).find(([k]) => k === i)?.[1] ?? [];

    it("counts each frame's births and hands each newborn the engine's part of the step, through the real emitter", async () => {
        let newborns = 0;
        const kinds = new Set<string>();
        for (const t of EMITS.runs.filter((r) => r.kind !== "coarse step")) {
            const got = await births(plain(t), Array<number>(t.n).fill(t.dt));
            for (let i = 0; i < t.n; i++) expect(got[i], `${t.name} frame ${i + 1}`).toEqual(want(t, i));
            newborns += got.flat().length;
            kinds.add(t.kind);
        }
        expect(newborns).toBeGreaterThan(5000);
        expect([...kinds].sort()).toEqual(["adversarial", "burst edges", "bursts at 0 looping", "bursts at 0 one-shot", "constant looping stage", "constant looping ui", "constant one-shot", "real long", "simulation speed", "timed bursts looping", "timed bursts one-shot"]);
    }, 300_000);

    it("moves a birth by a frame without the mark: the double accumulator on three real systems run for a minute", async () => {
        const named = EMITS.runs.filter((t) => t.kind === "real long");
        expect(named.map((t) => t.name).sort()).toEqual(["p24#0:glass_01", "p32#0:glow", "p7#0:fire_flame at its middle draw"]);
        const first: Record<string, number> = {};
        for (const t of named) {
            const got = await births(plain(t, false), Array<number>(t.n).fill(t.dt));
            first[t.name] = got.findIndex((b, i) => b.length !== want(t, i).length) + 1;
        }
        expect(first).toEqual({ "p24#0:glass_01": 18, "p32#0:glow": 60, "p7#0:fire_flame at its middle draw": 480 });
    }, 120_000);

    it("stops a one-shot system for good on the step that brings its clock to the duration, however small the steps after it", async () => {
        const t = { dur: wf(0.1), looping: false, speed: wf(1), rate: wf(60), bursts: [wf(0.099)], burst: 2 };
        const dts = [...Array<number>(6).fill(1 / 60), ...Array<number>(10).fill(0.01)];
        for (const sys of [plain(t), { ...plain(t), renderMode: "mesh", mesh: MESH, ram: RAM }]) {
            const got = await births(sys, dts);
            expect(got.slice(0, 6).map((b) => b.length)).toEqual([1, 1, 1, 1, 0, 0]);
            expect(got.slice(5).flat()).toEqual([]);
        }
    });

    it("draws a rate between two constants as the engine's count does: one 23-bit draw, in single precision", () => {
        let checked = 0;
        for (const [lo, hi, m, rate] of EMITS.draws) {
            if (!(fw(hi) > 0) && fw(lo) > 0) continue;
            expect(wf(Math.max(0, WORK.laneMinMax({ mode: "range", min: fw(lo), max: fw(hi) }, WORK.laneDraw((m + 0.5) / 8388608)))), `${lo} ${hi} ${m}`).toBe(rate);
            checked++;
        }
        expect(checked).toBeGreaterThan(20);
    });

    it("counts a two-constant rate from the step's own draw through the emitter", async () => {
        const sys = { ...plain({ dur: wf(5), looping: true, speed: wf(1), rate: 0, bursts: [], burst: 0 }), emission: { enabled: true, rate: { mode: "range", min: 7, max: 1000 }, bursts: [] } };
        const u = 0.37;
        const dice = vi.spyOn(Math, "random").mockReturnValue(u);
        try {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0] as AnyE;
            let n = 0;
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                n++;
                return spawn();
            };
            const rate = WORK.laneMinMax({ mode: "range", min: 7, max: 1000 }, WORK.laneDraw(u));
            let [t, acc] = [0, 0];
            for (let i = 0; i < 900; i++) {
                n = 0;
                loaded?.update(1 / 60);
                const c = WORK.laneCount(t, acc, Math.fround(1 / 60), 5, rate);
                const k = Math.trunc(c[1]);
                [t, acc] = [c[0], Math.fround(c[1] - k)];
                expect(n, `frame ${i + 1}`).toBe(k);
            }
            expect([wf(e.laneT), wf(e.emitAcc)]).toEqual([wf(t), wf(acc)]);
        } finally {
            dice.mockRestore();
        }
    });

    it("starts a marked prewarm system on the engine's pre-roll clock and leaves the engine's words after its first frame", async () => {
        const L = LANE as unknown as { share: { dur: number; rate: number; cap: number; t0: number; kind: string; owed?: number; born: number[]; first?: { born: number[]; end: number[] } }[] };
        const warm = L.share.filter((s) => s.kind === "warm" && WORK.uiWarmClock(fw(s.owed as number), fw(s.dur)) === fw(s.t0));
        expect(warm.length).toBeGreaterThan(7);
        for (const t of warm) {
            const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1432));
            try {
                const sys = { ...plain({ dur: t.dur, looping: true, speed: wf(1), rate: t.rate, bursts: [], burst: 0 }), prewarm: true, prewarmSec: fw(t.owed as number), maxParticles: t.cap, lifetime: { mode: "const", v: 50 } };
                const { loaded, emitters } = await build(WORK, [sys]);
                loaded?.update(1 / 60);
                const e = emitters[0] as AnyE;
                const first = t.first as { born: number[]; end: number[] };
                expect([wf(e.laneT), wf(e.emitAcc)], `${t.dur} ${t.rate}`).toEqual([first.end[0], first.end[2]]);
                expect((e.pool as AnyE[]).filter((p) => p.sprite.visible).length).toBe(t.born.length + first.born.length);
            } finally {
                dice.mockRestore();
            }
        }
    });

    it("counts a mesh system's births on the same clock through the shader emitter", async () => {
        let newborns = 0;
        for (const t of EMITS.runs.filter((r) => (r.kind !== "adversarial" || r.burst > 0) && r.kind !== "coarse step")) {
            const got = await births({ ...plain(t), renderMode: "mesh", mesh: MESH, ram: RAM }, Array<number>(Math.min(t.n, 900)).fill(t.dt));
            expect((await build(WORK, [{ ...plain(t), renderMode: "mesh", mesh: MESH, ram: RAM }])).emitters[0]?.constructor.name).toBe("RamEmitter");
            for (let i = 0; i < got.length; i++) expect(got[i], `${t.name} frame ${i + 1}`).toEqual(want(t, i));
            newborns += got.flat().length;
        }
        expect(newborns).toBeGreaterThan(1500);
    }, 300_000);

    it("wakes a system its activator delays on its frame and gives that frame the whole step", async () => {
        const t = EMITS.runs.find((r) => r.name === "p24#0:glass_01") as Run;
        const got = await births({ ...plain(t), delay: 5 / 60 + 1e-9 }, Array<number>(240).fill(1 / 60));
        expect(got.slice(0, 5).flat()).toEqual([]);
        for (let i = 5; i < 240; i++) expect(got[i], `frame ${i + 1}`).toEqual(want(t, i - 5));
    });

    it("starts a pre-roll on the engine's single-precision clock where the double clock lands elsewhere", async () => {
        const f = Math.fround;
        const pairs: [number, number][] = [];
        for (const dur of [0.3, 0.7, 1.1, 1.3, 2.2, 3.3, 4.4, 0.45, 0.65])
            for (const sec of [0.2, 0.33, 0.9, 1.7, 2.9, 5.3, 7.1, 9.9, 11.3, 0.61]) {
                const double = f((Math.ceil(f(sec) / f(dur)) * f(dur) - f(sec)) % f(dur));
                if (WORK.uiWarmClock(f(sec), f(dur)) !== double) pairs.push([f(sec), f(dur)]);
            }
        expect(pairs.length).toBeGreaterThan(3);
        pairs.push([f(11.3), f(0.3)], [f(6), f(0.1)], [f(10.7), f(0.65)]);
        for (const [sec, dur] of pairs) {
            const rate = f(13);
            let [t, acc] = [WORK.uiWarmClock(sec, dur), 0];
            const take = (h: number) => {
                const c = WORK.laneCount(t, acc, h, dur, rate);
                [t, acc] = [c[0], f(c[1] - Math.trunc(c[1]))];
            };
            const warm = WORK.storyWarmSteps(sec, dur, 1);
            for (const h of warm.steps) take(h);
            const step = f(1 / 60);
            take(step);
            for (let owed = f(f(f(warm.left) + step) - step); owed >= f(1e-6); owed = f(owed - step)) take(owed < step ? owed : step);
            const sys = { ...plain({ dur: wf(dur), looping: true, speed: wf(1), rate: wf(rate), bursts: [], burst: 0 }), prewarm: true, prewarmSec: sec };
            for (const one of [sys, { ...sys, renderMode: "mesh", mesh: MESH, ram: RAM }]) {
                const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1433));
                try {
                    const { loaded, emitters } = await build(WORK, [one]);
                    loaded?.update(1 / 60);
                    const e = emitters[0] as AnyE;
                    expect([wf(e.laneT), wf(e.emitAcc)], `${sec} ${dur} ${e.constructor.name}`).toEqual([wf(t), wf(acc)]);
                } finally {
                    dice.mockRestore();
                }
            }
        }
    });

    it("leaves a system without the mark on the runtime's own count", async () => {
        const t = EMITS.runs.find((r) => r.name === "p32#0:glow") as Run;
        const [marked, unmarked] = [await births(plain(t), Array<number>(120).fill(1 / 60)), await births(plain(t, false), Array<number>(120).fill(1 / 60))];
        expect([marked[59].length, marked[60].length]).toEqual([0, 1]);
        expect([unmarked[59].length, unmarked[60].length]).toEqual([1, 0]);
    });
});

describe("emitDelay: a start delay counted down on the system's own single-precision clock", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Run = (typeof DELAYS.runs)[number];
    const waited = (t: Run, opts: { mark?: boolean; field?: boolean; wake?: number; ends?: number[] } = {}): Sys => {
        const { mark = true, field = true, wake = 0 } = opts;
        const ends = opts.ends ?? t.emitDelay;
        const speed = fw(t.speed);
        return {
            blend: "additive",
            tex: 0,
            renderMode: "billboard",
            storyExact: true,
            stepAge: true,
            birthSpread: true,
            ...(mark ? { emitLaw: true } : {}),
            ...(field ? { emitDelay: ends } : {}),
            delay: wake + Math.max(...ends) / (speed === 1 ? 1 : speed),
            ...(ends.length > 1 ? { delayMin: wake + Math.min(...ends) / (speed === 1 ? 1 : speed) } : {}),
            duration: fw(t.dur),
            looping: t.looping,
            maxParticles: 100000,
            ...(speed === 1 ? {} : { simSpeed: speed }),
            lifetime: { mode: "const", v: 0.1 },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 0 },
            pos: [0, 0],
            emission: { enabled: true, rate: { mode: "const", v: fw(t.rate) }, bursts: t.bursts.map((b) => ({ t: fw(b), count: t.burst })) },
        };
    };
    async function births(sys: Sys, dts: number[], dice: () => number = seeded(1441)): Promise<{ frames: number[][]; e: AnyE }> {
        const spy = vi.spyOn(Math, "random").mockImplementation(dice);
        try {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0] as AnyE;
            let frame: number[] = [];
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                frame.push(wf(e.born));
                return spawn();
            };
            const frames: number[][] = [];
            for (const dt of dts) {
                frame = [];
                loaded?.update(dt);
                frames.push(frame);
            }
            return { frames, e };
        } finally {
            spy.mockRestore();
        }
    }
    const want = (t: Run, i: number): number[] => (t.born as [number, number[]][]).find(([k]) => k === i)?.[1] ?? [];
    const constant = (t: Run): number[] => [fw(t.word)];

    it("waits out a start delay and hands the frame it ends in only the part of the step left, frame by frame through the real emitter", async () => {
        let newborns = 0;
        const kinds = new Set<string>();
        for (const t of DELAYS.runs) {
            const { frames } = await births(waited(t, { ends: constant(t) }), Array<number>(t.n).fill(t.dt));
            for (let i = 0; i < t.n; i++) expect(frames[i], `${t.name} frame ${i + 1}`).toEqual(want(t, i));
            newborns += frames.flat().length;
            kinds.add(t.kind);
        }
        expect(newborns).toBeGreaterThan(4000);
        expect([...kinds].sort()).toEqual(["adversarial delay", "adversarial delay, speed", "real delayed", "real delayed, long", "two-constant delay"]);
        expect(DELAYS.runs.filter((t) => t.kind === "real delayed, long" && t.n >= 600).length).toBe(3);
    }, 300_000);

    it("draws a delay between two constants as Play does: one 23-bit draw from the first constant toward the second, in single precision", async () => {
        for (const [lo, hi, m, word] of DELAYS.draws) expect(wf(WORK.laneMinMax({ mode: "range", min: fw(lo), max: fw(hi) }, WORK.laneDraw((m + 0.5) / 8388608))), `${lo} ${hi} ${m}`).toBe(word);
        expect(DELAYS.draws.length).toBeGreaterThan(200);
        const two = DELAYS.runs.filter((r) => "lattice" in r) as (Run & { lattice: number })[];
        expect(two.length).toBe(5);
        for (const t of two) {
            expect(t.emitDelay.length).toBe(2);
            const u = (t.lattice + 0.5) / 8388608;
            for (const sys of [waited(t), { ...waited(t), renderMode: "mesh", mesh: MESH, ram: RAM }]) {
                const { frames, e } = await births(sys, Array<number>(t.n).fill(t.dt), () => u);
                for (let i = 0; i < t.n; i++) expect(frames[i], `${t.name} ${e.constructor.name} frame ${i + 1}`).toEqual(want(t, i));
            }
            const spy = vi.spyOn(Math, "random").mockReturnValue(u);
            try {
                const { emitters } = await build(WORK, [waited(t)]);
                expect(wf((emitters[0] as AnyE).lawWait), t.name).toBe(t.word);
            } finally {
                spy.mockRestore();
            }
        }
    });

    it("lets the activator wake the system on its own frame and counts the start delay down from that frame's step", async () => {
        for (const t of DELAYS.runs.filter((r) => r.kind === "real delayed" && r.first !== null && r.first < 120).slice(0, 6)) {
            const { frames } = await births(waited(t, { ends: constant(t), wake: 5 / 60 + 1e-9 }), Array<number>(t.n).fill(t.dt));
            expect(frames.slice(0, 5).flat(), t.name).toEqual([]);
            for (let i = 5; i < t.n; i++) expect(frames[i], `${t.name} frame ${i + 1}`).toEqual(want(t, i - 5));
        }
    }, 120_000);

    it("waits the same through the shader emitter", async () => {
        let newborns = 0;
        for (const t of DELAYS.runs.filter((r) => r.kind !== "real delayed, long")) {
            const sys = { ...waited(t, { ends: constant(t) }), renderMode: "mesh", mesh: MESH, ram: RAM };
            const { frames, e } = await births(sys, Array<number>(t.n).fill(t.dt));
            expect(e.constructor.name).toBe("RamEmitter");
            for (let i = 0; i < t.n; i++) expect(frames[i], `${t.name} frame ${i + 1}`).toEqual(want(t, i));
            newborns += frames.flat().length;
        }
        expect(newborns).toBeGreaterThan(3000);
    }, 300_000);

    it("births at another frame or with another step when the delay is folded into the reader's own wait", async () => {
        let moved = 0;
        for (const t of DELAYS.runs) {
            const { frames } = await births(waited(t, { ends: constant(t), field: false }), Array<number>(t.n).fill(t.dt));
            if (frames.some((b, i) => JSON.stringify(b) !== JSON.stringify(want(t, i)))) moved++;
        }
        expect(moved).toBeGreaterThan(DELAYS.runs.length / 2);
    }, 300_000);

    it("draws nothing on the step a delay equal to it ends on: the engine counts no births and takes no rate draw there", async () => {
        const t = DELAYS.runs.find((r) => r.kind === "real delayed, long") as Run;
        const step = Math.fround(1 / 60);
        for (const mesh of [false, true]) {
            const base = { ...waited(t, { ends: [step] }), emission: { enabled: true, rate: { mode: "range", min: 30, max: 90 }, bursts: [] } };
            const sys = mesh ? { ...base, renderMode: "mesh", mesh: MESH, ram: RAM } : base;
            const dice = vi.spyOn(Math, "random").mockImplementation(seeded(1442));
            try {
                const { loaded, emitters } = await build(WORK, [sys]);
                const e = emitters[0] as AnyE;
                const before = dice.mock.calls.length;
                loaded?.update(step);
                expect(dice.mock.calls.length - before, e.constructor.name).toBe(0);
                expect(wf(e.lawWait)).toBe(0);
                loaded?.update(step);
                expect(dice.mock.calls.length - before).toBeGreaterThan(0);
            } finally {
                dice.mockRestore();
            }
        }
    });

    it("leaves a system without the mark on the reader's own wait whether or not the field is there", async () => {
        for (const t of DELAYS.runs.slice(0, 12)) {
            const dts = Array<number>(Math.min(t.n, 600)).fill(t.dt);
            const [a, b] = [await births(waited(t, { mark: false }), dts), await births(waited(t, { mark: false, field: false }), dts)];
            expect(a.frames, t.name).toEqual(b.frames);
            expect(a.e.time, t.name).toBe(b.e.time);
            expect(a.e.lawWait).toBe(0);
        }
    }, 120_000);
});

describe("emitWarm: a pre-roll of any length at any speed, and frames cut into the engine's steps", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Run = (typeof WARMS.runs)[number];
    const hex = (s: string): number[] => Array.from({ length: s.length / 8 }, (_, i) => Number.parseInt(s.slice(8 * i, 8 * i + 8), 16));
    const fnv = (ws: number[]): number => {
        let h = 2166136261;
        for (const w of ws) for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((w >>> (8 * k)) & 0xff), 16777619) >>> 0;
        return h;
    };
    const warmed = (t: Run, opts: { mark?: boolean; mesh?: boolean } = {}): Sys => ({
        blend: "additive",
        tex: 0,
        renderMode: opts.mesh ? "mesh" : "billboard",
        ...(opts.mesh ? { mesh: MESH, ram: RAM } : {}),
        storyExact: true,
        stepAge: true,
        birthSpread: true,
        ...(opts.mark === false ? {} : { emitLaw: true }),
        ...("sec" in t ? { prewarm: true, prewarmSec: fw(t.sec as number) } : {}),
        duration: fw(t.dur),
        looping: t.looping,
        maxParticles: 100000,
        ...(fw(t.speed) === 1 ? {} : { simSpeed: fw(t.speed) }),
        lifetime: { mode: "const", v: 0.1 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 0 },
        pos: [0, 0],
        emission: { enabled: true, rate: { mode: "const", v: fw(t.rate) }, bursts: t.bursts.map((b) => ({ t: fw(b), count: t.burst })) },
    });
    async function births(sys: Sys, dts: number[]): Promise<{ frames: number[][]; e: AnyE }> {
        const spy = vi.spyOn(Math, "random").mockImplementation(seeded(1451));
        try {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0] as AnyE;
            let frame: number[] = [];
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                frame.push(wf(e.born));
                return spawn();
            };
            const frames: number[][] = [];
            for (const dt of dts) {
                frame = [];
                loaded?.update(dt);
                frames.push(frame);
            }
            return { frames, e };
        } finally {
            spy.mockRestore();
        }
    }
    const want = (t: Run, i: number): number[] => hex((t.born as [number, string][]).find(([k]) => k === i)?.[1] ?? "");
    /** The frames of a run, the pre-roll's newborns split off the first one; true when every frame is the engine's. */
    function matches(t: Run, frames: number[][], label: string, strict = true): boolean {
        const pre = "warm" in t ? (t.warm as number[]) : [0, fnv([])];
        const first = frames[0] ?? [];
        const rows = [first.slice(pre[0]), ...frames.slice(1)];
        const same = [first.length >= pre[0] && fnv(first.slice(0, pre[0])) === pre[1], ...rows.map((b, i) => JSON.stringify(b) === JSON.stringify(want(t, i)))];
        if (strict) {
            expect([first.length >= pre[0], fnv(first.slice(0, pre[0]))], `${label} pre-roll`).toEqual([true, pre[1]]);
            for (let i = 0; i < t.n; i++) expect(rows[i], `${label} frame ${i + 1}`).toEqual(want(t, i));
        }
        return same.every(Boolean);
    }
    const sweep = async (kinds: string[], newbornsAtLeast: number, mesh = false) => {
        let newborns = 0;
        const runs = WARMS.runs.filter((t) => kinds.includes(t.kind));
        for (const t of runs) {
            const { frames, e } = await births(warmed(t, { mesh }), Array<number>(mesh ? Math.min(t.n, 240) : t.n).fill(t.dt));
            expect(e.constructor.name).toBe(mesh ? "RamEmitter" : "Emitter");
            matches({ ...t, n: frames.length }, frames, `${t.name} ${e.constructor.name}`);
            newborns += frames.flat().length;
        }
        expect(newborns).toBeGreaterThan(newbornsAtLeast);
        return runs;
    };

    it("cuts a frame into the engine's equal steps under its largest step, as the frame wrapper hands them to the loop", () => {
        for (const [flags, dt, speed, step, owed] of WARMS.wrap as (number | null)[][]) {
            const unit = Math.fround(fw(dt as number) * fw(speed as number));
            expect(wf(unit), `${flags} ${dt} ${speed}`).toBe(owed);
            expect(wf(WORK.lawStep(unit)), `${flags} ${dt} ${speed}`).toBe(step);
        }
        expect(WARMS.wrap.length).toBe(144);
    });

    it("pre-rolls in the engine's coarse and fixed steps for any length and speed, leaving the engine's remainder", () => {
        let coarse = 0;
        for (const t of WARMS.runs.filter((r) => "sec" in r)) {
            const warm = WORK.storyWarmSteps(fw(t.sec as number), fw(t.dur), fw(t.speed));
            expect([warm.steps.length, warm.steps.filter((h: number) => h !== Math.fround(0.0333333)).length, wf(warm.left)], t.name).toEqual([t.steps, t.coarse, t.left]);
            coarse += t.coarse as number;
        }
        expect(coarse).toBeGreaterThan(5000);
    });

    it("counts a long pre-roll's births and every later frame's through the real emitter: real systems past twelve seconds", async () => {
        const runs = await sweep(["real prewarm, long"], 150);
        expect(runs.filter((t) => t.n >= 600).length).toBeGreaterThanOrEqual(3);
        expect(Math.max(...runs.map((t) => fw(t.sec as number)))).toBe(30);
    }, 300_000);

    it("counts a pre-roll at another speed and every later frame's through the real emitter: real systems", async () => {
        const runs = await sweep(["real prewarm, speed"], 4000);
        expect(runs.filter((t) => t.n >= 600).length).toBeGreaterThanOrEqual(3);
        expect(new Set(runs.map((t) => fw(t.speed) > 2)).size).toBe(2);
    }, 300_000);

    it("counts every step of frames a speed above two cuts in pieces through the real emitter: real stage and canvas systems", async () => {
        const runs = await sweep(["real speed"], 9000);
        expect(runs.filter((t) => t.n >= 600 && t.ui).length).toBeGreaterThanOrEqual(3);
        expect(runs.filter((t) => t.n >= 600 && !t.ui).length).toBeGreaterThanOrEqual(3);
    }, 300_000);

    it("counts adversarial pre-roll lengths of 12.5, 30, 99, 250 and 300 s, at the speed floor and at speeds from 0.02 to 10", async () => {
        const runs = await sweep(["adversarial pre-roll", "adversarial pre-roll, speed", "floor speed pre-roll"], 2500);
        const secs = new Set(runs.map((t) => fw(t.sec as number)));
        for (const s of [12.5, 30, 99, 250, 300]) expect(secs.has(s), `${s}`).toBe(true);
        const speeds = new Set(runs.map((t) => fw(t.speed)));
        for (const s of [0.15, 0.5, 1.5, 2, 3.7, 10]) expect(speeds.has(Math.fround(s)), `${s}`).toBe(true);
    }, 300_000);

    it("counts adversarial speeds and frame times, the remainder under 1e-6 carried to the next frame", async () => {
        const runs = await sweep(["adversarial speed"], 10000);
        const speeds = new Set(runs.map((t) => fw(t.speed)));
        for (const s of [0.15, 0.5, 1.5, 2, 3.7, 10]) expect(speeds.has(Math.fround(s)), `${s}`).toBe(true);
    }, 300_000);

    it("counts the same through the shader emitter", async () => {
        await sweep(["real prewarm, long", "real prewarm, speed", "real speed", "adversarial speed"], 9000, true);
    }, 300_000);

    it("keeps the system's own double clock to one frame of system time when a frame is cut into steps", async () => {
        for (const t of WARMS.runs.filter((r) => r.kind === "real speed" && fw(r.speed) > 2).slice(0, 4)) {
            for (const mesh of [false, true]) {
                const { e } = await births(warmed(t, { mesh }), Array<number>(600).fill(1 / 60));
                expect(e.time / (10 * fw(t.speed)), `${t.name} ${e.constructor.name}`).toBeCloseTo(1, 4);
            }
        }
    });

    it("births elsewhere without the mark: the runtime's own pre-roll and one step a frame", async () => {
        let moved = 0;
        const runs = WARMS.runs.filter((t) => t.kind.startsWith("real"));
        for (const t of runs) {
            const { frames } = await births(warmed(t, { mark: false }), Array<number>(Math.min(t.n, 240)).fill(t.dt));
            if (!matches({ ...t, n: frames.length }, frames, t.name, false)) moved++;
        }
        expect(moved).toBeGreaterThan(runs.length / 2);
    }, 300_000);
});

describe("emitCurve: a rate read off its curve as the engine's count reads it", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Run = (typeof CURVES.runs)[number];
    type Keys = { keys: number[][]; s: number; m: number; p?: boolean };
    const hex = (s: string): number[] => Array.from({ length: s.length / 8 }, (_, i) => Number.parseInt(s.slice(8 * i, 8 * i + 8), 16));
    const fnv = (ws: number[]): number => {
        let h = 2166136261;
        for (const w of ws) for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((w >>> (8 * k)) & 0xff), 16777619) >>> 0;
        return h;
    };
    const curved = (t: Run, opts: { mark?: boolean; mesh?: boolean } = {}): Sys => {
        const speed = fw(t.speed);
        const delay = fw(t.delay);
        return {
            blend: "additive",
            tex: 0,
            renderMode: opts.mesh ? "mesh" : "billboard",
            ...(opts.mesh ? { mesh: MESH, ram: RAM } : {}),
            storyExact: true,
            stepAge: true,
            birthSpread: true,
            ...(opts.mark === false ? {} : { emitLaw: true }),
            ...(delay > 0 ? { emitDelay: [delay], delay: delay / speed } : {}),
            ...("sec" in t ? { prewarm: true, prewarmSec: fw(t.sec as number) } : {}),
            duration: fw(t.dur),
            looping: t.looping,
            maxParticles: 100000,
            ...(speed === 1 ? {} : { simSpeed: speed }),
            lifetime: { mode: "const", v: 0.1 },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 0 },
            pos: [0, 0],
            emission: {
                enabled: true,
                rate: {
                    mode: "curve",
                    curve: [
                        { t: 0, v: WORK.keysRaw(t.keys as Keys, 0), k: t.keys },
                        { t: 1, v: WORK.keysRaw(t.keys as Keys, 1) },
                    ],
                },
                bursts: t.bursts.map((b) => ({ t: fw(b), count: t.burst })),
            },
        };
    };
    async function births(sys: Sys, dts: number[]): Promise<{ frames: number[][]; e: AnyE }> {
        const spy = vi.spyOn(Math, "random").mockImplementation(seeded(1452));
        try {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0] as AnyE;
            let frame: number[] = [];
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                frame.push(wf(e.born));
                return spawn();
            };
            const frames: number[][] = [];
            for (const dt of dts) {
                frame = [];
                loaded?.update(dt);
                frames.push(frame);
            }
            return { frames, e };
        } finally {
            spy.mockRestore();
        }
    }
    const want = (t: Run, i: number): number[] => hex((t.born as [number, string][]).find(([k]) => k === i)?.[1] ?? "");
    function matches(t: Run, frames: number[][], label: string, strict = true): boolean {
        const pre = "warm" in t ? (t.warm as number[]) : [0, fnv([])];
        const first = frames[0] ?? [];
        const rows = [first.slice(pre[0]), ...frames.slice(1)];
        if (strict) {
            expect([first.length >= pre[0], fnv(first.slice(0, pre[0]))], `${label} pre-roll`).toEqual([true, pre[1]]);
            for (let i = 0; i < frames.length; i++) expect(rows[i], `${label} frame ${i + 1}`).toEqual(want(t, i));
        }
        return first.length >= pre[0] && fnv(first.slice(0, pre[0])) === pre[1] && rows.every((b, i) => JSON.stringify(b) === JSON.stringify(want(t, i)));
    }

    it("owes a step's births at the curve's value at the new clock over the duration, at 1 for the span before a wrap, never below 0 and none while the scalar is not above 0", () => {
        const f = Math.fround;
        const u = fw(CURVES.u);
        const kinds = new Set<string>();
        let steps = 0;
        for (const [ci, state, flag, pb, cb, db, count, accw, amountw] of CURVES.direct as number[][]) {
            const c = CURVES.curves[ci] as { name: string; keys: number[][]; s: number; p?: boolean };
            const hi: Keys = { keys: c.keys, s: c.s, m: 1, p: !!flag };
            if (c.name.startsWith("real")) expect(!!c.p, c.name).toBe(!!flag);
            const lo: Keys = { ...hi, keys: c.keys.map((q) => [q[0], q[1] * 0.4 - 0.3, q[2] * 0.4, q[3] * 0.4]) };
            const at =
                state === 1
                    ? WORK.curveRate(hi)
                    : (x: number): number => {
                          if (!(f(c.s) > 0)) return 0;
                          const [a, b] = [WORK.keysRaw(lo, x), WORK.keysRaw(hi, x)];
                          const v = f(a + f(u * f(b - a)));
                          return v > 0 ? v : 0;
                      };
            const [prev, cur, dur] = [fw(pb), fw(cb), fw(db)];
            const amount = WORK.curveAmount(Math.max(prev, 0), Math.max(cur, 0), dur, at);
            const acc = f(amount + 0.25);
            expect([wf(amount), Math.trunc(acc), wf(f(acc - Math.trunc(acc)))], `${c.name} state ${state} ${prev} ${cur} ${dur}`).toEqual([amountw, count, accw]);
            kinds.add(`${flag ? "polynomial" : "full evaluator"} ${state} ${cur < prev ? "wrap" : "no wrap"}`);
            const whole = [
                [0.3, 0.5],
                [0, 1],
                [0.45, 0.45],
            ].find(([t0, d0]) => f(Math.min(f(t0), f(d0)) + f(1e-6)) === prev && f(d0) === dur);
            if (whole) {
                expect(wf(WORK.curveCount(f(whole[0]), 0.25, dur, dur, at)[2]), `${c.name} a step as long as the duration`).toBe(amountw);
                steps++;
            }
        }
        expect(steps).toBe(130 * 2 * 3);
        expect(kinds.size).toBe(8);
        expect(CURVES.direct.length).toBe(4160);
    });

    it("counts each frame's births on a real curve rate and hands each newborn the engine's part of the step, through the real emitter", async () => {
        let newborns = 0;
        for (const t of CURVES.runs) {
            const { frames, e } = await births(curved(t), Array<number>(t.n).fill(t.dt));
            expect(e.constructor.name).toBe("Emitter");
            matches(t, frames, t.name);
            newborns += frames.flat().length;
        }
        expect(newborns).toBeGreaterThan(9000);
        expect(CURVES.runs.filter((t) => t.n >= 600).length).toBe(104);
        expect(new Set(CURVES.runs.map((t) => [t.flag, "sec" in t, fw(t.delay) > 0, t.looping].join())).size).toBeGreaterThan(5);
    }, 300_000);

    it("counts the same through the shader emitter", async () => {
        for (const t of CURVES.runs.filter((_, i) => i % 3 === 0)) {
            const { frames, e } = await births(curved(t, { mesh: true }), Array<number>(Math.min(t.n, 300)).fill(t.dt));
            expect(e.constructor.name).toBe("RamEmitter");
            matches({ ...t, n: frames.length }, frames, `${t.name} RamEmitter`);
        }
    }, 300_000);

    it("births elsewhere without the mark: the runtime's own sampled rate", async () => {
        let moved = 0;
        for (const t of CURVES.runs) {
            const { frames } = await births(curved(t, { mark: false }), Array<number>(240).fill(t.dt));
            if (!matches({ ...t, n: frames.length }, frames, t.name, false)) moved++;
        }
        expect(moved).toBeGreaterThan(CURVES.runs.length / 2);
    }, 300_000);
});

describe("emitRepeat: a burst that repeats fired on the engine's own repeat clock, and burst counts truncated", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Run = (typeof REPEATS.runs)[number];
    const hex = (s: string): number[] => Array.from({ length: s.length / 8 }, (_, i) => Number.parseInt(s.slice(8 * i, 8 * i + 8), 16));
    const fnv = (ws: number[]): number => {
        let h = 2166136261;
        for (const w of ws) for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((w >>> (8 * k)) & 0xff), 16777619) >>> 0;
        return h;
    };
    /** The burst list the exporter writes: every repeat inside the duration at its own time, times within 1e-9 merged, each part naming its burst when one repeats. */
    const unrolled = (t: Run) => {
        const dur = fw(t.dur);
        const at: { t: number; parts: number[]; src: number[] }[] = [];
        t.bursts.forEach(([b, n, cycles, gap], src) => {
            const [t0, g] = [fw(b), fw(gap)];
            const times = cycles > 0 ? cycles : g > 1e-6 ? Math.floor((dur - t0) / g) + 1 : 1;
            for (let k = 0; k < Math.min(Math.max(times, 1), 1000); k++) {
                const time = t0 + k * g;
                if (k > 0 && time > dur + 1e-9) break;
                const e = at.find((x) => Math.abs(x.t - time) < 1e-9);
                if (e) {
                    e.parts.push(Math.trunc(fw(n)));
                    e.src.push(src);
                } else at.push({ t: time, parts: [Math.trunc(fw(n))], src: [src] });
            }
        });
        const repeats = t.bursts.some((b) => b[2] !== 1);
        return at.map((e) => ({ t: e.t, count: e.parts.reduce((a, b) => a + b, 0), ...(e.parts.length > 1 ? { parts: e.parts } : {}), ...(repeats ? { src: e.src } : {}) }));
    };
    const repeated = (t: Run, opts: { mark?: boolean; mesh?: boolean; field?: boolean } = {}): Sys => {
        const speed = fw(t.speed);
        const delay = fw(t.delay);
        const field = opts.mark !== false && opts.field !== false && t.bursts.some((b) => b[2] !== 1);
        return {
            blend: "additive",
            tex: 0,
            renderMode: opts.mesh ? "mesh" : "billboard",
            ...(opts.mesh ? { mesh: MESH, ram: RAM } : {}),
            storyExact: true,
            stepAge: true,
            birthSpread: true,
            ...(opts.mark === false ? {} : { emitLaw: true }),
            ...(field ? { emitRepeat: t.bursts.map(([b, , cycles, gap]) => [fw(b), cycles, fw(gap)]) } : {}),
            ...(delay > 0 ? { emitDelay: [delay], delay: delay / speed } : {}),
            ...("sec" in t ? { prewarm: true, prewarmSec: fw(t.sec as number) } : {}),
            duration: fw(t.dur),
            looping: t.looping,
            maxParticles: 100000,
            ...(speed === 1 ? {} : { simSpeed: speed }),
            lifetime: { mode: "const", v: 0.1 },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 0 },
            pos: [0, 0],
            emission: { enabled: true, rate: "min" in t ? { mode: "range", min: fw(t.min as number), max: fw(t.rate) } : { mode: "const", v: fw(t.rate) }, bursts: unrolled(t) },
        };
    };
    async function births(sys: Sys, dts: number[]): Promise<{ frames: number[][]; e: AnyE }> {
        const spy = vi.spyOn(Math, "random").mockImplementation(seeded(1461));
        try {
            const { loaded, emitters } = await build(WORK, [sys]);
            const e = emitters[0] as AnyE;
            let frame: number[] = [];
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                frame.push(wf(e.born));
                return spawn();
            };
            const frames: number[][] = [];
            for (const dt of dts) {
                frame = [];
                loaded?.update(dt);
                frames.push(frame);
            }
            return { frames, e };
        } finally {
            spy.mockRestore();
        }
    }
    const born = new Map(
        REPEATS.runs.map((t) => [
            t,
            new Map(
                t.born
                    .split(" ")
                    .filter(Boolean)
                    .map((s) => [Number(s.split(":")[0]), hex(s.split(":")[1])]),
            ),
        ]),
    );
    const want = (t: Run, i: number): number[] => born.get(t)?.get(i) ?? [];
    function matches(t: Run, frames: number[][], label: string, strict = true): boolean {
        const pre = "warm" in t ? (t.warm as number[]) : [0, fnv([])];
        const first = frames[0] ?? [];
        const rows = [first.slice(pre[0]), ...frames.slice(1)];
        if (strict) {
            expect([first.length >= pre[0], fnv(first.slice(0, pre[0]))], `${label} pre-roll`).toEqual([true, pre[1]]);
            for (let i = 0; i < frames.length; i++) expect(rows[i], `${label} frame ${i + 1}`).toEqual(want(t, i));
        }
        return first.length >= pre[0] && fnv(first.slice(0, pre[0])) === pre[1] && rows.every((b, i) => JSON.stringify(b) === JSON.stringify(want(t, i)));
    }
    const sweep = async (kinds: string[], newbornsAtLeast: number, mesh = false) => {
        let newborns = 0;
        const runs = REPEATS.runs.filter((t) => kinds.includes(t.kind));
        for (const t of runs) {
            const { frames, e } = await births(repeated(t, { mesh }), Array<number>(mesh ? Math.min(t.n, 240) : t.n).fill(t.dt));
            expect(e.constructor.name).toBe(mesh ? "RamEmitter" : "Emitter");
            matches(t, frames, `${t.name} ${e.constructor.name}`);
            newborns += frames.flat().length;
        }
        expect(newborns).toBeGreaterThan(newbornsAtLeast);
        return runs;
    };

    it("fires a burst at its time, then once in a step whose clock passes its next repeat below the last cycle, and across a loop wrap only at its time: the engine's count routine on its own", () => {
        let [wraps, fired] = [0, 0];
        for (const row of REPEATS.rows as unknown as (number | number[])[][]) {
            const [p0, c0, d0, got] = row as number[];
            const [p, c, dur] = [Math.max(fw(p0), 0), Math.max(fw(c0), 0), fw(d0)];
            const total = (row.slice(4) as number[][]).reduce((a, [b, cycles, gap], j) => a + (WORK.repeatFires(p, c, dur, [fw(b), cycles, fw(gap)]) ? 2 ** j : 0), 0);
            expect(total, JSON.stringify(row)).toBe(got);
            wraps += c < p ? 1 : 0;
            fired += got > 0 ? 1 : 0;
        }
        expect(REPEATS.rows.length).toBe(3000);
        expect(wraps).toBeGreaterThan(250);
        expect(fired).toBeGreaterThan(1000);
    });

    it("counts each frame's births through the real emitter: real systems whose bursts repeat or whose counts the engine truncates", async () => {
        const runs = await sweep(["real", "real, fl(1/60)"], 2000);
        expect(runs.filter((t) => t.n >= 600).length).toBeGreaterThanOrEqual(3);
        expect(new Set(runs.map((t) => t.looping)).size).toBe(2);
        expect(runs.some((t) => t.bursts.some((b) => fw(b[1]) % 1 !== 0))).toBe(true);
    }, 300_000);

    it("counts adversarial repeats: cycles 0, 2 and 5 at intervals under, at and over a step, looping, one-shot, delayed, at speeds that cut frames and after a pre-roll", async () => {
        const runs = await sweep(["adversarial repeat"], 3000);
        expect(new Set(runs.map((t) => t.bursts[0][2]))).toEqual(new Set([0, 2, 5]));
        expect(new Set(runs.map((t) => t.bursts[0][3])).size).toBe(4);
        expect([runs.some((t) => fw(t.speed) === 3), runs.some((t) => fw(t.delay) > 0), runs.some((t) => "sec" in t), runs.some((t) => !t.looping)]).toEqual([true, true, true, true]);
    }, 300_000);

    it("counts the edges: a burst at the duration, repeats past it, a clock wrapping to exactly 0, a thousand cycles, fractional counts", async () => {
        const runs = await sweep(["adversarial edge"], 3000);
        expect(runs.length).toBe(14);
    }, 300_000);

    it("counts the same through the shader emitter", async () => {
        await sweep(["real", "adversarial repeat", "adversarial edge"], 4000, true);
    }, 300_000);

    it("counts nothing from a rate between two constants while the second is not above 0, whatever the first: a real system and adversarial ones", async () => {
        const runs = await sweep(["range bound"], 150);
        expect(runs.length).toBe(9);
        expect(runs.filter((t) => "min" in t && fw(t.min as number) > 0 && !(fw(t.rate) > 0)).length).toBe(9);
    }, 300_000);

    it("fires elsewhere without the repeat clock, each unrolled repeat taken on the step's span", async () => {
        let moved = 0;
        const runs = REPEATS.runs.filter((t) => t.bursts.some((b) => b[2] !== 1));
        for (const t of runs) {
            const { frames } = await births(repeated(t, { field: false }), Array<number>(t.n).fill(t.dt));
            if (!matches(t, frames, t.name, false)) moved++;
        }
        expect(moved).toBeGreaterThan(runs.length / 5);
    }, 300_000);
});

describe("emitPace: a simulation speed that changes between frames, stepped as the engine's frame wrapper steps it", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    type Run = (typeof PACES.runs)[number];
    const paced = (t: Run, mesh: boolean): Sys => {
        const s0 = fw(t.speeds[0]);
        return {
            blend: "additive",
            tex: 0,
            renderMode: mesh ? "mesh" : "billboard",
            ...(mesh ? { mesh: MESH, ram: RAM } : {}),
            storyExact: true,
            stepAge: true,
            birthSpread: true,
            emitLaw: true,
            duration: Math.fround(t.dur),
            looping: t.looping,
            maxParticles: 100000,
            simSpeed: s0,
            ...(t.delay > 0 ? { emitDelay: [Math.fround(t.delay)], delay: Math.fround(t.delay) / s0 } : {}),
            lifetime: { mode: "const", v: 0.1 },
            startSize: { mode: "const", v: 10 },
            startSpeed: { mode: "const", v: 0 },
            pos: [0, 0],
            emission: { enabled: true, rate: { mode: "const", v: Math.fround(t.rate) }, bursts: t.bursts.map((b) => ({ t: Math.fround(b), count: t.burst })) },
        };
    };
    /** Each frame's newborn step words, the frame's speed written into the system before its step as the stage's clip driver writes it. */
    async function frames(t: Run, mesh: boolean): Promise<{ got: string[]; e: AnyE }> {
        const spy = vi.spyOn(Math, "random").mockImplementation(seeded(1501));
        try {
            const { loaded, emitters } = await build(WORK, [paced(t, mesh)]);
            const e = emitters[0] as AnyE;
            let frame: string[] = [];
            const spawn = e.spawn.bind(e);
            e.spawn = () => {
                frame.push(wf(e.born).toString(16).padStart(8, "0"));
                return spawn();
            };
            const got: string[] = [];
            for (const w of t.speeds) {
                frame = [];
                e.data.simSpeed = fw(w);
                loaded?.update(t.dt);
                got.push(frame.join(""));
            }
            return { got, e };
        } finally {
            spy.mockRestore();
        }
    }
    const sweep = async (mesh: boolean) => {
        let newborns = 0;
        for (const t of PACES.runs) {
            const { got, e } = await frames(t, mesh);
            expect(e.constructor.name).toBe(mesh ? "RamEmitter" : "Emitter");
            const want = new Map((t.born as [string, number][]).map(([w, i]) => [i, w]));
            for (let i = 0; i < got.length; i++) expect(got[i], `${t.name} frame ${i + 1}`).toBe(want.get(i) ?? "");
            newborns += got.join("").length / 8;
        }
        expect(newborns).toBeGreaterThan(3900);
    };

    it("cuts each frame by its own speed: the engine's step and owed word on every wrapper row that steps", () => {
        for (const [dt, owed, speed, step, after] of PACES.wrap) {
            const unit = Math.fround(fw(dt) * fw(speed));
            expect(wf(WORK.lawStep(unit)), `${dt} ${owed} ${speed}`).toBe(step);
            expect(wf(Math.fround(fw(owed) + unit)), `${dt} ${owed} ${speed}`).toBe(after);
        }
        expect(PACES.wrap.length).toBe(204);
    });

    it("counts every frame's births through the real emitter while the speed changes every frame, its remainder carried in system seconds", async () => {
        await sweep(false);
        const names = PACES.runs.map((t) => t.name);
        for (const n of ["across the cut", "ramp down and hold", "start delay under a changing speed", "one-shot under a changing speed", "bursts under a changing speed", "owed time carried across frames at speeds from 6e-4 to 10"]) expect(names).toContain(n);
    }, 300_000);

    it("counts the same through the shader emitter", async () => {
        await sweep(true);
    }, 300_000);

    it("steps a remainder of exactly 1e-6 and carries only what is left under it", async () => {
        const floor = Math.fround(1e-6);
        for (const mesh of [false, true]) {
            const { emitters } = await build(WORK, [paced(PACES.runs[0], mesh)]);
            const e = emitters[0] as AnyE;
            e.data.simSpeed = 2 ** -15;
            e.owed = floor;
            e.settle(2 ** -6);
            expect(e.lawLeft, e.constructor.name).toBe(Math.fround(floor - 2 ** -21));
        }
    });

    it("counts differently when the speed is held at the first frame's value, so the per-frame write is what the count follows", async () => {
        let moved = 0;
        for (const t of PACES.runs) {
            const still = { ...t, speeds: t.speeds.map(() => t.speeds[0]) };
            const { got } = await frames(still, false);
            const want = new Map((t.born as [string, number][]).map(([w, i]) => [i, w]));
            if (got.some((g, i) => g !== (want.get(i) ?? ""))) moved++;
        }
        expect(moved).toBeGreaterThan(PACES.runs.length / 2);
    }, 300_000);
});

describe("uiLane on a box: a UI box system's particle depth and triangle order as the engine takes them", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    const draw = (n: number): number => WORK.laneDraw((n + 0.5) / 8388608);
    const row = [0.01, 90];
    const dust = {
        ...quad,
        blend: "normal",
        stepAge: true,
        storyExact: true,
        uiNode: 7,
        uiSort: 0,
        arrayOrder: 0.3,
        lifetime: { mode: "const", v: 5 },
        startSpeed: { mode: "const", v: 0 },
        shape: { type: "box", unityType: 5, box: [483.6000251770019, 174.0000057220459], scale: [8.06, 2.9], posOffset: [0, 0], rotDeg: 0, radius: 60, arcDeg: 360, radiusThickness: 1 },
        uiLane: { turn: [0, 0, 0], speed: { mode: "const", v: 1 }, row, box: { scale: [8.06, 2.9, 1], pos: [0, 0, 0] } },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 20 }] },
    };

    it("gives a box's birth z and velocity z on the engine's own draws, word for word, under turns, signed and zero scales and placements", () => {
        let own = 0;
        let off = 0;
        for (const r of BOX.box) {
            const m = WORK.laneRows(r.rot.map(fw), r.scale.map(fw));
            const [z, dz] = WORK.laneBox(m, r.pos.map(fw), r.draws.map(draw));
            expect([wf(z), wf(dz)], `${r.rot} ${r.scale} ${r.pos} ${r.draws}`).toEqual([r.position[2], r.direction[2]]);
            own += Number(r.own);
            const half = r.draws.map((n) => Math.fround(0.5 - draw(n)));
            off += Number(wf(Math.fround(Math.fround(half[2] * m[8]) + fw(r.pos[2]))) !== r.position[2]);
        }
        expect(BOX.box.length).toBe(768);
        expect(own).toBe(448);
        expect(off).toBeGreaterThan(100);
        expect(BOX.box.some((r) => r.scale.some((w) => w === wf(-0)) || fw(r.scale[2]) < 0)).toBe(true);
    });

    it("lays a box particle out on three lane draws, x and y from the first two, and gives it the box's z and speed along it", async () => {
        const u = 0.3141;
        const d = WORK.laneDraw(u);
        let calls = 0;
        const dice = vi.spyOn(Math, "random").mockImplementation(() => {
            calls++;
            return u;
        });
        try {
            const { loaded, emitters } = await build(WORK, [dust]);
            loaded?.update(1 / 60);
            const boxed = calls;
            const live: AnyE[] = (emitters[0] as AnyE).seats.live;
            expect(live.length).toBe(20);
            const [z, dz] = WORK.laneBox(WORK.laneRows([0, 0, 0], [8.06, 2.9, 1]), [0, 0, 0], [d, d, d]);
            const part = WORK.laneStep(z, dz, 1, WORK.laneShare(0, 0, 0, 1 / 60), true);
            for (const p of live) expect([p.vzl, p.zl]).toEqual([dz, part]);
            expect(live[0].x).toBeCloseTo(5 + (0.5 - d) * 483.6000251770019, 9);
            expect(live[0].y).toBeCloseTo(9 + (0.5 - d) * 174.0000057220459, 9);
            calls = 0;
            const plain = await build(WORK, [without(dust, "uiLane")]);
            plain.loaded?.update(1 / 60);
            expect(boxed - calls).toBe(20);
        } finally {
            dice.mockRestore();
        }
    });

    it("takes x, y and z from the box's three draws in that order", async () => {
        const next = seeded(9031);
        const seq: number[] = [];
        const dice = vi.spyOn(Math, "random").mockImplementation(() => seq[seq.push(next()) - 1]);
        try {
            const { loaded, emitters } = await build(WORK, [dust]);
            loaded?.update(1 / 60);
            const live: AnyE[] = (emitters[0] as AnyE).seats.live;
            const rows = WORK.laneRows([0, 0, 0], [8.06, 2.9, 1]);
            const born = WORK.laneShare(0, 0, 0, 1 / 60);
            const d = seq.map(WORK.laneDraw);
            for (const p of live) {
                const at = d.findIndex((_, i) => i + 2 < d.length && p.x === 5 + (0.5 - d[i]) * 483.6000251770019 && p.y === 9 + (0.5 - d[i + 1]) * 174.0000057220459);
                expect(at, `particle at ${p.x}, ${p.y}`).toBeGreaterThanOrEqual(0);
                const [z, dz] = WORK.laneBox(rows, [0, 0, 0], d.slice(at, at + 3));
                expect(p.zl).toBe(WORK.laneStep(z, dz, 1, born, true));
            }
            expect(new Set(live.map((p) => p.zl)).size).toBe(live.length);
        } finally {
            dice.mockRestore();
        }
    });

    it("draws a box system's triangles in the lane's order under the frame's row", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(5021));
        try {
            const { loaded, emitters } = await build(WORK, [dust]);
            loaded?.update(1 / 60);
            loaded?.update(1 / 60);
            const e = emitters[0] as AnyE;
            const live: AnyE[] = e.seats.live;
            expect(new Set(live.map((p) => WORK.laneKey(row, p.zl))).size).toBeGreaterThan(10);
            const want = WORK.laneOrder(
                row,
                live.map((p) => p.zl),
            ).map((k) => [e.pool.indexOf(live[k >> 1]), k & 1]);
            const shown = e.container.children.find((c: AnyE) => "halves" in c);
            expect(shown.halves.map((h: AnyE) => [e.pool.findIndex((p: AnyE) => p.sprite === Object.getPrototypeOf(h)), h.indices[0] === 0 ? 0 : 1])).toEqual(want);
        } finally {
            dice.mockRestore();
        }
    });

    it("keeps a box that is not on the lane on its old layout, x from its first draw and no depth", async () => {
        const u = 0.8125;
        const dice = vi.spyOn(Math, "random").mockReturnValue(u);
        try {
            const { loaded, emitters } = await build(WORK, [without(dust, "uiLane")]);
            loaded?.update(1 / 60);
            const live = (emitters[0] as AnyE).seats.live as AnyE[];
            expect(live.every((p) => p.zl === undefined)).toBe(true);
            expect(live[0].x).toBe(5 + (u - 0.5) * 483.6000251770019);
        } finally {
            dice.mockRestore();
        }
    });
});

describe("uiStretchBake: the UI bake's stretched quad", () => {
    const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
    const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
    const rows = STRETCHED.stretch;

    it("writes every corner word the engine hands its vertex writer, pivoted or not, under the node's turns and a lossy scale off one", () => {
        for (const r of rows) {
            const got = WORK.uiStretchQuad(r.P.map(fw), r.V.map(fw), r.k.map(fw), r.pivoted === 1, r.cam.map(fw), r.l2c.map(fw), r.w2c.map(fw), r.c2w.map(fw), r.side.map(fw));
            expect(got.map(wf), `${r.system} ${r.P}`).toEqual(r.vertices);
        }
        expect(rows.length).toBe(360);
        expect(rows.filter((r) => r.pivoted === 1).length).toBe(180);
        expect(rows.some((r) => r.c2w.join() !== r.side.join())).toBe(true);
        expect(wf(Math.fround(1e-5))).toBe(STRETCHED.eps);
    });

    it("lays texcoord0 (0, 1), (1, 1), (1, 0), (0, 0) on A, B, C, D on every quad", () => {
        for (const r of rows) expect(r.uv0.map(fw)).toEqual([0, 1, 1, 1, 1, 0, 0, 0]);
    });

    it("takes the length's inverse by an exact square root and the side by a division, where the stage's estimate misses", () => {
        let apart = 0;
        for (const r of rows) {
            const d = r.V.map((w, i) => fw(w) * (i === 2 ? -1 : 1));
            const [k] = WORK.uiStretchFactors({ lengthScale: fw(r.k[2]), velocityScale: fw(r.k[1]) }, fw(r.k[0]), 0, d[0], d[1], d[2]);
            const [e] = WORK.stretchFactors({ lengthScale: fw(r.k[2]), velocityScale: fw(r.k[1]) }, fw(r.k[0]), 0, d[0], d[1], d[2]);
            apart += Number(wf(k) !== wf(e));
        }
        expect(apart).toBeGreaterThan(300);
        expect(WORK.uiStretchInv([0, 0, 0])).toBe(0);
        expect(WORK.uiStretchInv([0, 0, 9e-6])).toBe(0);
        expect(WORK.uiStretchInv([0, 0, 2e-5])).toBe(Math.fround(1 / Math.fround(2e-5)));
        expect(WORK.uiStretchSide([0, 0, 1], [0, 0, 2])).toEqual([0, 0]);
    });

    const ui = {
        ...quad,
        renderMode: "stretch",
        stretchHead: true,
        stepAge: true,
        uiNode: 3,
        stretch: { lengthScale: 3, velocityScale: 0.1, cameraVelocityScale: 0, unit: 100 },
        startSize: { mode: "const", v: 10 },
        startSpeed: { mode: "const", v: 37.3 },
        emitDir: [0.28, 0.96],
        emission: { ...quad.emission, bursts: [{ t: 0, count: 1 }] },
    };

    it("draws a UI system's stretched quad on the bake's laws while the reader marks its frame the camera's, and no quad otherwise", async () => {
        const laid = async (over: Record<string, unknown>) => {
            const r = await run(WORK, [{ ...ui, ...over }], 1);
            const p = births(r.emitters[0])[0];
            p.sprite.transform.updateLocalTransform();
            const m = p.sprite.transform.localTransform;
            return { got: [m.a, m.b, m.c, m.d], v: [p.vx, -p.vy, 0] };
        };
        const st = ui.stretch;
        const want = (v: number[], factors: typeof WORK.uiStretchFactors, sides: typeof WORK.uiStretchSide): number[] => {
            const u = v.map((c) => c / 100);
            const [tail] = factors(st, 0.1, 0, u[0], u[1], u[2]);
            const h = [0, 0, 1];
            const side = sides(
                h,
                h.map((c, i) => Math.fround(c - Math.fround(Math.fround(u[i]) * tail))),
            );
            const flat = Math.hypot(v[0], v[1]);
            const along = (flat * tail) / 4;
            const t = new PIXI.Transform();
            t.setFromMatrix(new PIXI.Matrix(-side[0] * 2.5, -side[1] * 2.5, (v[0] / flat) * along, (v[1] / flat) * along));
            t.updateLocalTransform();
            const m = t.localTransform;
            return [m.a, m.b, m.c, m.d];
        };
        const framed = await laid({ uiCameraFrame: true });
        expect(framed.got).toEqual(want(framed.v, WORK.uiStretchFactors, WORK.uiStretchSide));
        expect(framed.got).not.toEqual(want(framed.v, WORK.stretchFactors, WORK.stretchSide));
        expect(framed.got).not.toEqual(want(framed.v, WORK.stretchFactors, WORK.uiStretchSide));
        const u = framed.v.map((c) => c / 100);
        expect(wf(WORK.uiStretchFactors(st, 0.1, 0, u[0], u[1], u[2])[0])).not.toBe(wf(WORK.stretchFactors(st, 0.1, 0, u[0], u[1], u[2])[0]));
        expect((await laid({})).got).toEqual([0, 0, 0, 0]);
        expect((await laid({ uiCameraFrame: false })).got).toEqual([0, 0, 0, 0]);
        const stage = await laid({ uiNode: undefined });
        expect(stage.got).toEqual(want(stage.v, WORK.stretchFactors, WORK.stretchSide));
    });
});

describe("uiLane with modules: a UI system's particles moved in all three axes by gravity, velocity, noise and limit velocity", () => {
    const noise = { frequency: 0.35, damping: true, octaves: 1, octaveScale: 2, octaveMultiplier: 0.5, strength: ["const", 0.4], positionAmount: ["const", 1], scrollSpeed: ["const", 0.2] };
    const row = [0.01, 90];
    const spawn3 = { type: 5, lin: [60, 0, 0, 0, 60, 0, 0, 0, 1], unit: 60, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [17.67, 5.69, 1], pos: [0, 0, 0], radius: 1, thickness: 1, arc: 360, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 };
    const mods = {
        seed: 3947422588,
        gravity: null,
        limit: null,
        velocity: {
            lin: [
                [-3, -1],
                [0.26, 0.6],
                [0, 0],
            ],
            orbital: [0, 0, 0],
            offset: [0, 0, 0],
            radial: 0,
        },
        noise,
    };
    const moved = {
        ...quad,
        blend: "normal",
        stepAge: true,
        storyExact: true,
        uiNode: 7,
        uiSort: 0,
        arrayOrder: 0.3,
        lifetime: { mode: "const", v: 5 },
        startSpeed: { mode: "const", v: 60 },
        spawn3,
        depth: { cam: 10000, unit: 100, pace: { mode: "const", v: 1.5 } },
        uiLane: { turn: [0, 0, 0], speed: { mode: "const", v: 1 }, row, box: { scale: [17.67, 5.69, 1], pos: [0, 0, 0] }, mods },
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 12 }] },
    };
    const pulled = { ...moved, uiLane: { ...moved.uiLane, mods: { ...mods, gravity: { g: [0, -9.81, 0], modifier: [0.02, 0.05], scalar: 0.05 }, limit: { magnitude: ["two", 0, 1], dampen: 0.4, drag: 0, byArea: true, bySpeed: true } } } };
    const words = (v: readonly number[]): number[] => Array.from(new Uint32Array(new Float32Array(v).buffer));
    const copy = (b: LaneBody): LaneBody => ({ p: [...b.p], v: [...b.v], a: [...b.a], seed: b.seed });

    it.each([0.3141, 0.7183, 0.1234, 0.9001])("gives a newborn the shape's point and the start speed along its direction, then its part step through the modules (draw %f)", async (u) => {
        const d = WORK.laneDraw(u);
        const dice = vi.spyOn(Math, "random").mockReturnValue(u);
        try {
            const { loaded, emitters } = await build(WORK, [moved]);
            loaded?.update(1 / 60);
            const e = emitters[0] as AnyE;
            const live: AnyE[] = e.seats.live;
            expect(live.length).toBe(12);
            const rows = WORK.laneRows([0, 0, 0], [17.67, 5.69, 1]);
            const c = [d, d, d].map((v) => Math.fround(Math.fround(Math.fround(1 - v) * 0.5) - Math.fround(v * 0.5)));
            const [at, dir] = shapeFinish(c, [0, 0, 1], rows, [0, 0, 0]);
            const share = WORK.laneShare(0, 0, 0, 1 / 60);
            expect(e.laneState.scroll).toBe(noiseScroll(0, 1 / 60, 0.2));
            for (const p of live) {
                const b: LaneBody = { p: at, v: dir.map((v) => Math.fround(v)), a: [0, 0, 0], seed: Math.floor(u * 4294967296) >>> 0 };
                lanePreStep(mods as unknown as LaneMods, b, { scroll: e.laneState.scroll, off: noiseOffsets(3947422588), w: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, p.pct, share, 1.5, p.size);
                laneMove(b, 1.5, share, true);
                expect(words(p.lane.p)).toEqual(words(b.p));
                expect(words(p.lane.v)).toEqual(words(b.v));
                expect(p.zl).toBe(b.p[2]);
                expect(p.x).toBe(5 + (60 * b.p[0] + 0 * b.p[1] + 0 * b.p[2]));
                expect(p.y).toBe(9 + (0 * b.p[0] + 60 * b.p[1] + 0 * b.p[2]));
            }
        } finally {
            dice.mockRestore();
        }
    });

    it("advances the scroll once a step, then runs each particle's modules and its step in the engine's order", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(4021));
        try {
            const { loaded, emitters } = await build(WORK, [pulled]);
            const e = emitters[0] as AnyE;
            const inverse = laneInverse([0.98, 0.98, 0.98]) as number[];
            e.data.uiLane.inverse = inverse;
            loaded?.update(1 / 60);
            loaded?.update(1 / 60);
            const live: AnyE[] = e.seats.live;
            const before = new Map(live.map((p) => [p, copy(p.lane)]));
            const scroll = noiseScroll(e.laneState.scroll, 1 / 60, 0.2);
            loaded?.update(1 / 60);
            expect(e.laneState.scroll).toBe(scroll);
            let moved3 = 0;
            for (const p of e.seats.live as AnyE[]) {
                const b = before.get(p);
                if (!b) continue;
                lanePreStep(pulled.uiLane.mods as unknown as LaneMods, b, { scroll, off: noiseOffsets(3947422588), w: inverse }, p.pct, 1 / 60, 1.5, p.size);
                laneMove(b, 1.5, 1 / 60, false);
                expect(words(p.lane.p)).toEqual(words(b.p));
                expect(words(p.lane.v)).toEqual(words(b.v));
                expect(words(p.lane.a)).toEqual(words(b.a));
                expect([p.x, p.y, p.zl]).toEqual([5 + (60 * b.p[0] + 0 * b.p[1] + 0 * b.p[2]), 9 + (0 * b.p[0] + 60 * b.p[1] + 0 * b.p[2]), b.p[2]]);
                moved3 += Number(b.a[2] !== 0);
            }
            expect(moved3).toBe(12);
            expect(e.container.renderable).toBe(true);
        } finally {
            dice.mockRestore();
        }
    });

    it("misses the engine's step with gravity's inverse left out or the modules after the move", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(4022));
        try {
            const { loaded, emitters } = await build(WORK, [pulled]);
            const e = emitters[0] as AnyE;
            e.data.uiLane.inverse = laneInverse([0.98, 0.98, 0.98]);
            loaded?.update(1 / 60);
            const before = new Map((e.seats.live as AnyE[]).map((p) => [p, copy(p.lane)]));
            const scroll = noiseScroll(e.laneState.scroll, 1 / 60, 0.2);
            loaded?.update(1 / 60);
            let off = 0;
            for (const p of e.seats.live as AnyE[]) {
                const b = before.get(p);
                if (!b) continue;
                const late = copy(b);
                laneMove(late, 1.5, 1 / 60, false);
                lanePreStep(pulled.uiLane.mods as unknown as LaneMods, late, { scroll, off: noiseOffsets(3947422588), w: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, p.pct, 1 / 60, 1.5, p.size);
                off += Number(words(late.p).join() !== words(p.lane.p).join());
            }
            expect(off).toBe(12);
        } finally {
            dice.mockRestore();
        }
    });

    it("steps a newborn of the rate its share of the frame through the modules as a part step", async () => {
        const u = 0.4321;
        const d = WORK.laneDraw(u);
        const dice = vi.spyOn(Math, "random").mockReturnValue(u);
        try {
            const rated = { ...moved, emission: { enabled: true, rate: { mode: "const", v: 600 }, bursts: [] } };
            const { loaded, emitters } = await build(WORK, [rated]);
            loaded?.update(1 / 60);
            const e = emitters[0] as AnyE;
            const live: AnyE[] = e.seats.live;
            const lane = WORK.laneCount(0, 0, Math.fround(1 / 60), 2, 600);
            expect(live.length).toBe(Math.floor(lane[1]));
            const c = [d, d, d].map((v) => Math.fround(Math.fround(Math.fround(1 - v) * 0.5) - Math.fround(v * 0.5)));
            const [at, dir] = shapeFinish(c, [0, 0, 1], WORK.laneRows([0, 0, 0], [17.67, 5.69, 1]), [0, 0, 0]);
            live.forEach((p, k) => {
                const share = WORK.laneShare(lane[3], lane[1] - Math.floor(lane[1]), k, 1 / 60);
                const b: LaneBody = { p: at, v: [...dir], a: [0, 0, 0], seed: Math.floor(u * 4294967296) >>> 0 };
                lanePreStep(mods as unknown as LaneMods, b, { scroll: e.laneState.scroll, off: noiseOffsets(3947422588), w: [1, 0, 0, 0, 1, 0, 0, 0, 1] }, p.pct, share, 1.5, p.size);
                laneMove(b, 1.5, share, true);
                expect(words(p.lane.p), `newborn ${k}`).toEqual(words(b.p));
            });
            expect(new Set(live.map((p) => p.lane.p[0])).size).toBeGreaterThan(1);
        } finally {
            dice.mockRestore();
        }
    });

    it("counts a lane system the count law counts on the law's own draw of a two-constant rate", async () => {
        const u = 0.6031;
        const dice = vi.spyOn(Math, "random").mockReturnValue(u);
        try {
            const counted = { ...moved, emitLaw: true, emission: { enabled: true, rate: { mode: "range", min: 2, max: 3e6 }, bursts: [] } };
            const { loaded, emitters } = await build(WORK, [counted]);
            loaded?.update(1 / 60);
            const e = emitters[0] as AnyE;
            const want = WORK.emitCount(0, 0, Math.fround(1 / 60), 2, WORK.laneMinMax(counted.emission.rate as Parameters<typeof WORK.laneMinMax>[0], WORK.laneDraw(u)));
            expect([e.laneT, e.emitAcc]).toEqual([want[0], want[1] - Math.floor(want[1])]);
            expect(want[1]).toBeGreaterThan(1000);
        } finally {
            dice.mockRestore();
        }
    });

    it("draws nothing for a system gravity moves while the reader gives it no inverse", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(4023));
        try {
            const { loaded, emitters } = await build(WORK, [pulled]);
            loaded?.update(1 / 60);
            expect((emitters[0] as AnyE).container.renderable).toBe(false);
        } finally {
            dice.mockRestore();
        }
    });

    it("draws a lane system's triangles in the lane's order of its moved depths", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(5023));
        try {
            const { loaded, emitters } = await build(WORK, [moved]);
            for (let k = 0; k < 4; k++) loaded?.update(1 / 60);
            const e = emitters[0] as AnyE;
            const live: AnyE[] = e.seats.live;
            expect(live.every((p) => p.zl === p.lane.p[2])).toBe(true);
            expect(new Set(live.map((p) => WORK.laneKey(row, p.zl))).size).toBeGreaterThan(8);
            const want = WORK.laneOrder(
                row,
                live.map((p) => p.zl),
            ).map((k) => [e.pool.indexOf(live[k >> 1]), k & 1]);
            const shown = e.container.children.find((c: AnyE) => "halves" in c);
            expect(shown.halves.map((h: AnyE) => [e.pool.findIndex((p: AnyE) => p.sprite === Object.getPrototypeOf(h)), h.indices[0] === 0 ? 0 : 1])).toEqual(want);
        } finally {
            dice.mockRestore();
        }
    });

    it("keeps a lane system without modules on its old step, with no body", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(5024));
        try {
            const plain = {
                ...moved,
                spawn3: null,
                depth: undefined,
                shape: { type: "box", unityType: 5, box: [483.6, 174], scale: [8.06, 2.9], posOffset: [0, 0], rotDeg: 0, radius: 60, arcDeg: 360, radiusThickness: 1 },
                uiLane: { turn: [0, 0, 0], speed: { mode: "const", v: 1 }, row, box: { scale: [8.06, 2.9, 1], pos: [0, 0, 0] } },
            };
            const { loaded, emitters } = await build(WORK, [plain]);
            loaded?.update(1 / 60);
            const live: AnyE[] = (emitters[0] as AnyE).seats.live;
            expect(live.length).toBe(12);
            expect(live.every((p) => p.lane === undefined && p.zl !== undefined)).toBe(true);
        } finally {
            dice.mockRestore();
        }
    });
});

describe("a Disturb GrabPass head", () => {
    const BLOCK = {
        kind: "once",
        intensity: 0.1,
        dirMode: 1,
        dir: [0.5, 0, 0],
        center: [0.5, 0.5, 1],
        dirUV: [1, 1],
        centerUV: [0.5, 0.5],
        invert: 0,
        mask: 0,
        maskIntensity: 1,
        polar: 0,
        polarRadius: 1,
        showMask: 0,
        showNoise: 0,
        maskSpeed: [0, 0, 0, 0],
        noiseSpeed: [-30, -30, 0, 0],
        distST: [6, 5, 0, 0],
        maskST: [1, 1, 0, 0],
        unit: 100,
        disturTex: 0,
        maskTex: null,
    };
    const grabbed = { ...without(base, "ram", "shape", "startSizeY", "rotOverLifeDegPerSec"), tex: null, blend: "normal", grab: BLOCK, startSpeed: { mode: "const", v: 0 }, lifetime: { mode: "const", v: 50 }, pass: { srcRGB: 1, dstRGB: 0, srcA: 1, dstA: 0, opRGB: 0, opA: 0, colorMask: 15 }, shape: { type: "none" } };

    it("is a feature the runtime lists, and a system the export held for its program is still left out", async () => {
        const { silenceUnprovided } = await import("../../../../../story/reader/storyNeeds");
        expect(WORK.STORY_FEATURES).toContain("grabPass");
        const listed = { emission: { rate: { mode: "const", v: 5 }, bursts: [] }, storyNeeds: ["grabPass"] };
        const held = { emission: { rate: { mode: "const", v: 5 }, bursts: [] }, storyNeeds: ["grabPassHeld"] };
        expect(silenceUnprovided([listed, held] as never)).toBe(1);
        expect((listed as { emission: { rate: { v: number } } }).emission.rate.v).toBe(5);
        expect((held as { emission: { rate: { v: number } } }).emission.rate.v).toBe(0);
    });

    it("draws each particle as a mesh of the grab program, the vertices its vertex stage moves written beside its own", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(31));
        try {
            const { loaded, emitters } = await build(WORK, [grabbed]);
            expect(emitters).toHaveLength(1);
            expect(emitters[0].constructor.name).toBe("MeshEmitter");
            loaded?.update(1 / 30);
            loaded?.update(1 / 30);
            const live = births(emitters[0]);
            expect(live.length).toBeGreaterThan(0);
            const params = grabParams(BLOCK as never);
            for (const part of live) {
                const mesh = part.sprite as AnyE;
                expect(mesh).toBeInstanceOf(GrabMesh);
                expect(mesh.grabOnce).toBe(true);
                expect(mesh.shader.program.fragmentSrc).toBe(grabFragment("once").trim());
                expect([mesh.shader.uniforms.uIntensity, mesh.shader.uniforms.uDistST, mesh.shader.uniforms.uSimple]).toEqual([Math.fround(0.1), [6, 5, 0, 0], 0]);
                mesh.transform.updateLocalTransform();
                const want = new Float32Array(buf(mesh.geometry, "aVertexPosition").length);
                grabMoved(params, buf(mesh.geometry, "aVertexPosition"), mesh.transform.localTransform, 100, want);
                const got = buf(mesh.geometry, "aMoved");
                expect(got).toHaveLength(want.length);
                for (const [i, v] of got.entries()) expect(v).toBeCloseTo(want[i], 3);
                expect(got).not.toEqual(buf(mesh.geometry, "aVertexPosition"));
                expect(mesh.shader.uniforms.uTimeY).toBeGreaterThan(0);
                expect(mesh.shader.uniforms.uTimeX).toBe(Math.fround(mesh.shader.uniforms.uTimeY / 20));
            }
        } finally {
            dice.mockRestore();
        }
    });

    it("moves a vertex by _DisturbDir in the system's own units, Y up, however the particle is placed", async () => {
        const dice = vi.spyOn(Math, "random").mockImplementation(seeded(32));
        try {
            const { loaded, emitters } = await build(WORK, [{ ...grabbed, grab: { ...BLOCK, dir: [0.25, 0.5, 0], unit: 50 } }]);
            loaded?.update(1 / 30);
            const part = births(emitters[0])[0];
            const mesh = part.sprite as AnyE;
            mesh.transform.updateLocalTransform();
            const m = mesh.transform.localTransform;
            const at = buf(mesh.geometry, "aVertexPosition");
            const to = buf(mesh.geometry, "aMoved");
            const world = (x: number, y: number) => [m.a * x + m.c * y + m.tx, m.b * x + m.d * y + m.ty];
            const [p0, p1] = [world(at[0], at[1]), world(to[0], to[1])];
            expect(p1[0] - p0[0]).toBeCloseTo(0.25 * 50, 2);
            expect(p1[1] - p0[1]).toBeCloseTo(-0.5 * 50, 2);
        } finally {
            dice.mockRestore();
        }
    });
});
