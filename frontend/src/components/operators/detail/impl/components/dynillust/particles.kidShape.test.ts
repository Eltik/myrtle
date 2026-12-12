/** A World law kid's shape term in the engine's words: state +0x10c from the node's rotation words (0x7e14e8, 0x69e828), the matrix the emit 0x7e4f0c hands StartParticles (0x6a67c8, 0x6a63c4, 0x69c494, 0x69cb38), and the start place after the cone (0x81e204, 0x974de8) and the step back (0x7e5650), against those routines run whole on each real kid's own state words, 200 rows per kid; then the runtime's own kid spawns on the lattice draws. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import CHAIN from "./particles.kidChain.fixture.json";
import FIX from "./particles.kidShape.fixture.json";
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
type Kid = (typeof FIX.kids)[number];
const words = (v: readonly number[]): number[] => v.map(wordOf);
const fls = (v: readonly number[]): number[] => v.map(floatOf);
const columns = (m: readonly number[]): number[] => [0, 1, 2, 4, 5, 6, 8, 9, 10].map((k) => m[k]);
const wordsOf = (k: Kid) => ({ ...k.words, rot: fls(k.words.rot) });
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

function kidSystem(k: Kid, rot = true): AnyE {
    return {
        pos: [0, 0],
        spawn3: k.spawn3,
        depth: { unit: 100, z: 0, law: { seed: null, wide: { world: true, start: null, words: { ...wordsOf(k), ...(rot ? {} : { rot: undefined }) } } } },
    };
}

function bornAt(k: Kid, row: (typeof FIX.rows)[number], rot = true): number[] {
    const [, command, place, h, share, pace, draws] = row as [number, number[], number[], number, number, number, number[]];
    const d = kidSystem(k, rot);
    const p: AnyE = { x: 3, y: -4, z: 5, vx: 0, vy: 0, vz: 0 };
    const seat = { at: fls(place), back: WORK.kidBack(fls(command), floatOf(h), floatOf(share), floatOf(pace)), from: [0, 0, 0] };
    WORK.stageLawBorn(d as never, d.depth as never, p as never, fls(command), seat, fls(draws));
    return words(p.nzBody.p);
}

describe("a World law kid's start place, word for word", () => {
    it("state +0x10c is the node's rotation words normalised and turned to a 3x3: the five real kids and 200 executed rotations", () => {
        expect(FIX.kids.length).toBe(5);
        for (const k of FIX.kids) expect(words(WORK.kidTurn(fls(k.words.rot))), k.name).toEqual(k.turn);
        expect(FIX.turns.length).toBe(200);
        for (const [q, m] of FIX.turns) expect(words(WORK.kidTurn(fls(q)))).toEqual(m);
    });

    it("the matrix the emit hands StartParticles is the look frame times +0x10c, each column times the node's scale: 1,000 executed rows, 20 on the identity frame", () => {
        expect(FIX.rows.length).toBe(1000);
        let still = 0;
        for (const r of FIX.rows) {
            const k = FIX.kids[r[0] as number];
            const v = fls(r[1] as number[]);
            if (!WORK.kidLook(v, k.words.l2w)) still++;
            expect(words(WORK.kidCaller(v, wordsOf(k))), k.name).toEqual(columns(r[7] as number[]));
        }
        expect(still).toBe(20);
    });

    it("each column then takes one single-precision product with the node's scale word, as 0x69cb38 does (200 / 200 executed in bE5/py/kidfull.py)", () => {
        const scale = [1.7, -0.3, 2.5e-3];
        for (const r of FIX.rows.slice(0, 100)) {
            const k = FIX.kids[r[0] as number];
            const v = fls(r[1] as number[]);
            const one = WORK.kidCaller(v, wordsOf(k));
            const got = WORK.kidCaller(v, { ...wordsOf(k), scale });
            expect(words(got)).toEqual(words(one.map((q, n) => Math.fround(q * Math.fround(scale[Math.trunc(n / 3)])))));
        }
    });

    it("the start leaves the record's place plus the cone through that matrix, less the step back: 200 executed rows per kid", () => {
        const per = new Map<string, number>();
        for (const r of FIX.rows) {
            const k = FIX.kids[r[0] as number];
            expect(bornAt(k, r), `${k.name} #${k.index}`).toEqual(r[8]);
            per.set(`${k.name}#${k.index}`, (per.get(`${k.name}#${k.index}`) ?? 0) + 1);
        }
        expect([...per.values()]).toEqual([200, 200, 200, 200, 200]);
    });

    it("without the rotation words, or without the draws, the place keeps the pixel spawn's offset", () => {
        let off = 0;
        for (const r of FIX.rows.slice(0, 50)) {
            const k = FIX.kids[r[0] as number];
            off += Number(bornAt(k, r, false).join() !== (r[8] as number[]).join());
            const d = kidSystem(k);
            const p: AnyE = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
            const seat = { at: fls(r[2] as number[]), back: [0, 0, 0], from: [0, 0, 0] };
            WORK.stageLawBorn(d as never, d.depth as never, p as never, fls(r[1] as number[]), seat);
            expect(words(p.nzBody.p)).toEqual(words(seat.at));
        }
        expect(off).toBe(50);
    });
});

const parents = CHAIN.pairs.filter((p) => p.parent.depth);

describe("the runtime's kid spawns", () => {
    it("draw the cone on the lattice and stand each newborn at the shape term's place, in both emitters", async () => {
        const checked = [0, 0];
        for (const ram of [false, true]) {
            for (const pair of parents) {
                const kids = pair.kids.map((k) => {
                    const own = FIX.kids.find((f) => f.name === `${pair.file}/${k.name}`);
                    const depth = (k as AnyE).depth;
                    return { ...k, ...(ram ? { ram: RAM } : {}), depth: { ...depth, law: { ...depth.law, wide: { ...depth.law.wide, words: { ...depth.law.wide.words, rot: own && fls(own.words.rot) } } } } };
                });
                const u = 0.3719;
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
                    for (const k of parent.kids ?? []) {
                        const e = k.e as AnyE;
                        expect(Array.isArray(e.particles)).toBe(ram);
                        const sit = e.sit.bind(e);
                        e.sit = (b: AnyE) => {
                            const before = new Set(live(e));
                            sit(b);
                            if (!b.at) return;
                            const own = e.data.depth.law.wide.words;
                            const s = WORK.kidShapeAt(e.data.spawn3, { ...(e.data.storyWords ?? own), rot: own.rot }, b.ev, [draw, draw]);
                            const want = b.at.at.map((q: number, i: number) => Math.fround(Math.fround(q + s[i]) - b.at.back[i]));
                            for (const p of live(e).filter((q) => !before.has(q))) {
                                expect(words(p.nzBody.p)).toEqual(words(want));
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
