/** The inherit chain of the six stage kids from their real parents (the re-export: three on the kid law, amiya bg_01 off any depth law): the parent particle's velocity through kidPlace into the kid's birth, then `ev`, against the Birth record (0x7d7ed4) and emit (0x7e4f0c) executed on each real parent's transform words. */
import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import FIX from "./particles.kidChain.fixture.json";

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
const { kidWordsPosed } = await import("../../../../../story/reader/effectStage");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
const W = new Float32Array(1);
const U = new Uint32Array(W.buffer);
const word = (x: number): number => {
    W[0] = x;
    return U[0];
};
const fl = (w: number): number => {
    U[0] = w;
    return W[0];
};
const words = (v: readonly number[]): number[] => v.map(word);
const cols = (r: (typeof FIX.rows)[number]): number[] => r.cols.flat().map(fl);
const kidWords = (file: string) => {
    const r = FIX.rows.find((q) => q.file === file) as (typeof FIX.rows)[number];
    return { l2w: cols(r), w2l: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [1, 1, 1] };
};

async function loadedPair(pair: (typeof FIX.pairs)[number], posed = false): Promise<{ update: (dt: number) => void; ems: AnyE[] }> {
    const systems = [posed && pair.parent.depth ? { ...pair.parent, storyKidWords: kidWords(pair.file) } : pair.parent, ...pair.kids];
    const data = { textureCount: 64, textures: Array.from({ length: 64 }, () => "0.png"), textureWrap: Array(64).fill(0), textureSampler: Array.from({ length: 64 }, () => [1, 0, 0]), skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        if (!got) throw new Error("nothing loaded");
        const scene = new PIXI.Container();
        (scene as { storyView?: unknown }).storyView = true;
        scene.addChild(got.background, got.foreground);
        return { update: (dt) => got.update(dt), ems: (w.__psRegs?.[0]?.emitters ?? []) as AnyE[] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

interface Birth {
    b: AnyE;
    unit: number;
    carried: number[][];
}

/** Every kid birth of the first `frames` steps, with each live parent particle's velocity plus animated velocity at that moment. */
async function births(pair: (typeof FIX.pairs)[number], frames: number, turn = 0, posed = false, ev?: number[]): Promise<{ got: Birth[]; parent: AnyE; kids: AnyE[] }> {
    const { update, ems } = await loadedPair(pair, posed);
    const parent = ems.find((e) => e.data.name === pair.parent.name && (e.kids?.length ?? 0) > 0) as AnyE;
    const got: Birth[] = [];
    const kids: AnyE[] = [];
    for (const k of parent.kids ?? []) {
        kids.push(k.e);
        if (turn) k.e.container.rotation = turn;
        const bear = k.e.bear.bind(k.e);
        k.e.bear = (b: AnyE) => {
            const live = ((parent.particles ?? parent.pool ?? []) as AnyE[]).filter((p) => p.kid);
            got.push({
                b: structuredClone(b),
                unit: k.d.depth?.unit ?? 1,
                carried: live.map((p) => [p.vx + (p.volX ?? 0), p.vy + (p.volY ?? 0)]),
            });
            if (ev) b.ev = ev;
            bear(b);
        };
    }
    for (let i = 0; i < frames; i++) update(1 / 60);
    return { got, parent, kids };
}

describe("the sub-emitter inherit chain of the six stage kids, from their real parents", () => {
    it("the engine hands every World kid the Birth record's command word unturned, on each real parent's transform words", () => {
        expect(FIX.rows.length).toBe(120);
        expect(new Set(FIX.rows.map((r) => `${r.file} ${r.parent}`)).size).toBe(4);
        for (const r of FIX.rows) expect(r.ev).toEqual(r.command);
        const turned = FIX.rows.filter((r) => r.cols.some((c, j) => c.some((q, i) => fl(q) !== (i === j ? fl(r.cols[0][0]) : 0))));
        expect(turned.length).toBeGreaterThanOrEqual(60);
    });

    it("kidCommand forms the engine's command word from the parent's velocity, animated velocity and transform words on every real row, which each World kid takes as its ev; the pixel rebuild through the exported lin misses most rows", () => {
        const units = new Set(FIX.pairs.flatMap((p) => p.kids.map((k) => (k as AnyE).depth.unit)));
        expect([...units]).toEqual([100]);
        let rebuilt = 0;
        for (const r of FIX.rows) {
            const [v, a] = [r.v.map(fl), r.a.map(fl)];
            const got = words(WORK.kidCommand(v, a, cols(r)));
            expect(got, `${r.file} ${r.parent}`).toEqual(r.command);
            expect(got).toEqual(r.ev);
            const lin = (FIX.pairs.find((p) => p.file === r.file)?.parent as AnyE).spawn3?.lin as number[] | undefined;
            const px = lin ? [0, 3, 6].map((i) => lin[i] * v[0] + lin[i + 1] * v[1] + lin[i + 2] * v[2] + (lin[i] * a[0] + lin[i + 1] * a[1] + lin[i + 2] * a[2])) : null;
            if (px && JSON.stringify(words(WORK.kidVelocity({ x: 0, y: 0, z: 0, v: px, step: 0, t: 0 }, 100))) === JSON.stringify(r.ev)) rebuilt++;
        }
        expect(rebuilt).toBe(16);
    });

    it("poses the chain words only for a Local Birth parent on the kid law whose children ride the law in World space", () => {
        const posed = FIX.pairs.map((p) => kidWordsPosed(p.parent as never, [p.parent, ...p.kids] as never));
        expect(posed).toEqual(FIX.pairs.map((p) => (p.parent as AnyE).depth?.law?.wide?.start != null));
        expect(posed.filter(Boolean).length).toBe(3);
        const p = FIX.pairs[0];
        expect(kidWordsPosed({ ...p.parent, simulationSpace: "world" } as never, [p.parent, ...p.kids] as never)).toBe(false);
        expect(kidWordsPosed(p.parent as never, [p.parent] as never)).toBe(false);
    });

    it("the kid's law body inherits the carried ev, not the pixel velocity", async () => {
        const pair = FIX.pairs.find((p) => p.file === "avg_071_arrow_01") as (typeof FIX.pairs)[number];
        const fast = async (ev?: number[]): Promise<number[]> => {
            const { kids } = await births(pair, 150, 0, true, ev);
            return kids.flatMap((k) => ((k.particles ?? k.pool ?? []) as AnyE[]).filter((p) => p.nzBody).map((p) => Math.abs(p.nzBody.v[0])));
        };
        const [own, pushed] = [await fast(), await fast([10000, 0, 0])];
        expect(own.length).toBeGreaterThan(0);
        expect(Math.max(...own)).toBeLessThan(100);
        // The draws are unseeded and the pushed top wanders from run to run, so the two sit either side of one line.
        expect(Math.max(...pushed)).toBeGreaterThan(100);
    }, 120_000);

    it("kidPlace hands each kid birth its parent particle's velocity plus animated velocity unturned, as both containers of every real pair stand at the identity", async () => {
        let n = 0;
        for (const pair of FIX.pairs) {
            const { got, parent, kids } = await births(pair, 150);
            for (const c of [parent.container, ...kids.map((k) => k.container)]) {
                c.transform.updateLocalTransform();
                const m = c.transform.localTransform;
                expect([m.a, m.b, m.c, m.d, m.tx, m.ty], pair.file).toEqual([1, 0, 0, 1, 0, 0]);
            }
            expect(got.length, pair.file).toBeGreaterThan(0);
            for (const g of got) {
                expect(
                    g.carried.some((v) => v[0] === g.b.v[0] && v[1] === g.b.v[1]),
                    `${pair.file} birth ${JSON.stringify(g.b.v)}`,
                ).toBe(true);
                expect(words(WORK.kidVelocity(g.b as never, g.unit))).toEqual(words(g.b.v.map((q: number) => q / g.unit)));
                n++;
            }
        }
        expect(n).toBeGreaterThanOrEqual(4);
    }, 120_000);

    it("would turn the word by a kid container's rotation, which no real pair carries: the X8 input stays dark only while the containers stand at the identity", async () => {
        const pair = FIX.pairs.find((p) => p.file === "avg_071_arrow_01") as (typeof FIX.pairs)[number];
        const { got } = await births(pair, 150, 0.5, true);
        const moving = got.filter((g) => g.b.v[0] !== 0 || g.b.v[1] !== 0);
        expect(moving.length).toBeGreaterThan(0);
        for (const g of moving) expect(g.carried.some((v) => v[0] === g.b.v[0] && v[1] === g.b.v[1])).toBe(false);
        for (const g of got) {
            expect(g.b.ev).toBeUndefined();
            expect(g.b.at).toBeUndefined();
        }
    }, 120_000);
});
