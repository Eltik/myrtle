/** A World law kid's start velocity in the engine's words: the direction the shape dispatcher (0x974de8) leaves in the velocity lanes and the start speed routine's (0x7ea58c) product, against StartParticles (0x7e5650) run whole on each real kid's own state words with its start speed written, 40 rows per kid; then the runtime's own kid spawns. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import CHAIN from "./particles.kidChain.fixture.json";
import SHAPE from "./particles.kidShape.fixture.json";
import FIX from "./particles.kidVelocity.fixture.json";
import { floatOf, wordOf } from "./uiLaneModules";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

vi.mock("pixi.js", async (real) => {
    const P = await real<typeof import("pixi.js")>();
    class Application {
        view = document.createElement("canvas");
        stage = new P.Container();
        renderer = { resize: () => {}, render: () => {}, gl: { ONE: 1, ZERO: 0, ONE_MINUS_SRC_ALPHA: 771 }, state: { blendModes: [] } };
        destroy() {}
    }
    return { ...P, Application };
});

const WORK = await import("./particles");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Kid = (typeof SHAPE.kids)[number];
type Row = [number, number[], number[], number[], number | null, number[], number[]];
const words = (v: readonly number[]): number[] => v.map(wordOf);
const fls = (v: readonly number[]): number[] => v.map(floatOf);
const EPS = 1.1920930376163597e-7;
const ROWS = FIX.rows as Row[];
const wordsOf = (k: Kid) => ({ ...k.words, rot: fls(k.words.rot) });
const laneOf = (sp: number[]): [string, ...number[]] => (sp[0] === 3 ? ["two", floatOf(sp[1]), floatOf(sp[2])] : ["const", floatOf(sp[2])]);
const drawOf = (r: Row): number => (r[4] === null ? 0.5 : Math.fround(r[4] * EPS));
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
    mainColor: [1, 1, 1, 1],
    opacity: 1,
    borderWidth: 0,
    amount: 0,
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

function kidSystem(k: Kid, speed?: [string, ...number[]]): AnyE {
    return {
        pos: [0, 0],
        spawn3: k.spawn3,
        depth: { unit: 100, z: 0, law: { seed: null, wide: { world: true, start: null, words: { ...wordsOf(k), ...(speed ? { speed } : {}) } } } },
    };
}

function bornV(r: Row, speed = true, draw: number | null = drawOf(r)): number[] {
    const su = draw ?? undefined;
    const k = SHAPE.kids[r[0]];
    const d = kidSystem(k, speed ? laneOf(r[3]) : undefined);
    const p: AnyE = { x: 3, y: -4, z: 5, vx: 30, vy: -40, vz: 50 };
    const seat = { at: [0, 0, 0], back: [0, 0, 0], from: [0, 0, 0] };
    WORK.stageLawBorn(d as never, d.depth as never, p as never, fls(r[1]), seat, fls(r[2]), su);
    return words(p.nzBody.v);
}

describe("a World law kid's start velocity, word for word", () => {
    it("the direction is the cone's unit direction through the shape rows, made unit, then the handed 3x3 with no third unit: 204 executed rows (every fifth of 1,000, and the 4 where a single unit differs)", () => {
        expect(ROWS.length).toBe(204);
        for (const r of ROWS) {
            const k = SHAPE.kids[r[0]];
            expect(words(WORK.kidWay(k.spawn3 as never, wordsOf(k), fls(r[1]), fls(r[2]))), `${k.name} #${k.index}`).toEqual(r[5]);
        }
    });

    it("the velocity is the start speed word times each lane, a constant or two constants on the 23-bit draw: 204 executed rows, both states on every kid", () => {
        const per = new Map<string, Set<number>>();
        for (const r of ROWS) {
            const k = SHAPE.kids[r[0]];
            expect(bornV(r), `${k.name} #${k.index} ${r[3]}`).toEqual(r[6]);
            per.set(`${k.name}#${k.index}`, (per.get(`${k.name}#${k.index}`) ?? new Set()).add(r[3][0]));
        }
        expect([...per.values()].map((s) => [...s].sort())).toEqual(Array(5).fill([0, 3]));
    });

    it("without the speed word or the draw the velocity keeps the pixel spawn's, in world units", () => {
        for (const r of ROWS.slice(0, 20)) {
            expect(bornV(r, false)).toEqual(words([0.3, -0.4, 0.5]));
            expect(bornV(r, true, null)).toEqual(words([0.3, -0.4, 0.5]));
        }
    });
});

const parents = CHAIN.pairs.filter((p) => p.parent.depth);

describe("the runtime's kid spawns", () => {
    it("start each shaped kid at the speed word times the dispatcher's direction, on the spawn's own lattice draws, in both emitters", async () => {
        const checked = [0, 0];
        const speed: [string, ...number[]] = ["two", 0, Math.fround(0.2)];
        for (const ram of [false, true]) {
            for (const pair of parents) {
                const kids = pair.kids.map((k) => {
                    const own = SHAPE.kids.find((f) => f.name === `${pair.file}/${k.name}`);
                    const depth = (k as AnyE).depth;
                    return { ...k, ...(ram ? { ram: RAM } : {}), depth: { ...depth, law: { ...depth.law, wide: { ...depth.law.wide, inherit: null, words: { ...depth.law.wide.words, rot: own && fls(own.words.rot), speed } } } } };
                });
                const u = 0.6180339887;
                const spy = vi.spyOn(Math, "random").mockImplementation(() => u);
                const data = { textureCount: 64, textures: Array.from({ length: 64 }, () => "0.png"), textureWrap: Array(64).fill(0), textureSampler: Array.from({ length: 64 }, () => [1, 0, 0]), skeletonScale: 0.01, systems: [pair.parent, ...kids] };
                const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
                w.__PS_DEBUG = true;
                w.__psRegs = [];
                vi.stubGlobal("fetch", async (x: string) => (String(x).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
                vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
                try {
                    const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
                    vi.unstubAllGlobals();
                    if (!got) throw new Error("nothing loaded");
                    const scene = new PIXI.Container();
                    (scene as { storyView?: unknown }).storyView = true;
                    scene.addChild(got.background, got.foreground);
                    const parent = ((w.__psRegs?.[0]?.emitters ?? []) as AnyE[]).find((e) => e.data.name === pair.parent.name && (e.kids?.length ?? 0) > 0) as AnyE;
                    const live = (e: AnyE): AnyE[] => (e.particles ?? (e.pool as AnyE[]).filter((p) => p.sprite.visible)).filter((p: AnyE) => p.nzBody);
                    const draw = WORK.laneDraw(u);
                    const s = WORK.laneMinMax({ mode: "range", min: 0, max: Math.fround(0.2) }, draw);
                    for (const k of parent.kids ?? []) {
                        const e = k.e as AnyE;
                        const sit = e.sit.bind(e);
                        e.sit = (b: AnyE) => {
                            const before = new Set(live(e));
                            sit(b);
                            if (!b.at) return;
                            const own = e.data.depth.law.wide.words;
                            const want = WORK.kidWay(e.data.spawn3, { ...(e.data.storyWords ?? own), rot: own.rot }, b.ev, [draw, draw]).map((c) => Math.fround(s * c));
                            for (const p of live(e).filter((q) => !before.has(q))) {
                                expect(words(p.nzBody.v)).toEqual(words(want));
                                checked[Number(ram)]++;
                            }
                        };
                    }
                    for (let frame = 0; frame < 60; frame++) got.update(1 / 60);
                } finally {
                    spy.mockRestore();
                    vi.unstubAllGlobals();
                    w.__PS_DEBUG = false;
                }
            }
        }
        expect(Math.min(...checked)).toBeGreaterThan(20);
    }, 120_000);
});
