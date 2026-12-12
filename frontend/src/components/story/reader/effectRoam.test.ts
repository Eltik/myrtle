import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import { type AnimData, worldMatrices } from "./effectAnim";
import DOCS from "./effectRoam.docs.fixture.json";
import FLAME from "./effectRoam.flameslash.fixture.json";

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

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Reg = { data: { systems: unknown[] }; emitters: AnyE[] };
type Birth = { born: number; roam: boolean };
type Row = { before: { acc: number; t: number; wait: number; at?: number[] }; at: number[] | null; v: number[] | null; births: Birth[] };

const f = Math.fround;
const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];

/** Each loaded copy keeps its emitters by system, each recording the births of the step since the last read. */
vi.mock("#/components/operators/detail/impl/components/dynillust/particles", async (real) => {
    const P = await real<typeof import("#/components/operators/detail/impl/components/dynillust/particles")>();
    return {
        ...P,
        loadParticles: async (...a: Parameters<typeof P.loadParticles>) => {
            const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: Reg[] };
            w.__PS_DEBUG = true;
            const got = await P.loadParticles(...a);
            const reg = got ? w.__psRegs?.find((r) => r.data === (got.data as unknown)) : undefined;
            if (got && reg) {
                const by = new Map<number, { e: AnyE; births: Birth[] }>();
                for (const e of reg.emitters) {
                    const k = reg.data.systems.indexOf(e.data);
                    if (k < 0) continue;
                    const slot = { e, births: [] as Birth[] };
                    const live = (): number => (Array.isArray(e.particles) ? e.particles.length : (e.pool?.length ?? 0) - (e.free?.length ?? 0));
                    const spawn = e.spawn.bind(e);
                    e.spawn = (...x: unknown[]) => {
                        const n0 = live();
                        const word = e.born;
                        const roam = e.lapping === true;
                        const r = spawn(...x);
                        if (live() > n0 && word !== undefined) slot.births.push({ born: wf(word), roam });
                        return r;
                    };
                    by.set(k, slot);
                }
                Object.assign(got, { by });
            }
            return got;
        },
    };
});

const { EffectStage } = await import("./effectStage");

type Copy = { data: { systems: AnyE[] }; by?: Map<number, { e: AnyE; births: Birth[] }> };
type Inst = { ready?: boolean; loaded: Copy | null; mainIdx: number[]; sets: { idx: number[]; live: Copy | null }[]; rig: { data: AnimData; player: { pose(): Parameters<typeof worldMatrices>[1] } } | null };

/** A real effect on the stage, one 60 Hz tick per frame: per frame and system, the emitter's state before the step, the place the stage wrote, its velocity after and the births of the step. */
async function staged(doc: unknown, stem: string, frames: number, watch: number[]): Promise<{ rows: Map<number, Row>[]; places: Map<number, number[] | null>[] }> {
    const text = JSON.stringify(doc);
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:roam/${blobs.size}`;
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
    const effect: BgEffect = { name: `$eb_${stem}`, url: `/spine/avg/effects/background/${stem}/${stem}[particles].json`, stem, layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
    stage.sync([effect]);
    const inst = () => (stage as unknown as { instances: Map<number, Inst> }).instances.get(1);
    for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
    const clocked = stage as unknown as { last: number; tick(now: number): void };
    clocked.last = 0;
    const slots = (): Map<number, { e: AnyE; births: Birth[] }> => {
        const it = inst();
        const out = new Map<number, { e: AnyE; births: Birth[] }>();
        const read = (copy: Copy | null, idx: number[]) => {
            idx.forEach((at, j) => {
                const slot = copy?.by?.get(j);
                if (slot) out.set(at, slot);
            });
        };
        if (it) {
            read(it.loaded, it.mainIdx);
            for (const s of it.sets) read(s.live, s.idx);
        }
        return out;
    };
    const rows: Map<number, Row>[] = [];
    const places: Map<number, number[] | null>[] = [];
    for (let k = 1; k <= frames; k++) {
        const before = new Map<number, Row["before"]>();
        for (const [i, s] of slots()) before.set(i, { acc: s.e.emitAcc, t: s.e.laneT, wait: s.e.lawWait, at: s.e.move?.at ? [...s.e.move.at] : undefined });
        clocked.tick((k * 1000) / 60);
        const row = new Map<number, Row>();
        for (const [i, s] of slots()) {
            const b = before.get(i);
            if (b) row.set(i, { before: b, at: s.e.data.storyAt ? [...s.e.data.storyAt] : null, v: s.e.move ? [...s.e.move.v] : null, births: s.births.splice(0) });
        }
        rows.push(row);
        const rig = inst()?.rig;
        const worlds = rig ? worldMatrices(rig.data, rig.player.pose(), null) : null;
        places.push(new Map(watch.map((i) => [i, worlds ? [3, 7, 11].map((j) => worlds[(doc as { systems: { node: number }[] }).systems[i].node][j]) : null])));
        await new Promise((r) => setTimeout(r, 0));
    }
    stage.destroy();
    return { rows, places };
}

/** The engine's distance count of one frame, from laws.txt: births, their part steps and the remainder left. */
function law(rod: number, s8: number, v: number[], acc: number): { words: number[]; left: number } {
    const mag = f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));
    const amount = f(f(Math.max(rod, 0) * s8) * mag);
    const sum = f(acc + amount);
    const n = Math.trunc(sum);
    const left = f(sum - n);
    const a = amount < f(1e-4) ? 1 : f(1 / amount);
    const words: number[] = [];
    for (let i = 0; i < n; i++) words.push(wf(f(s8 * Math.min(1, Math.max(f(1e-6), f(a * f(left + i)))))));
    return { words, left };
}

type Doc = { systems: { node: number; emitterUnit?: number; emitLaw?: boolean; looping: boolean; duration: number; rateOverDistance?: { v: number } | null; simSpeed?: number }[] };

/** Every watched system: the stage hands it its node's world place each step (z included), its velocity is the engine's of that place, and a released system's births over distance are the engine count's of that velocity. */
async function check(doc: Doc, stem: string, frames: number, watch: number[]): Promise<Record<number, number>> {
    const { rows, places } = await staged(doc, stem, frames, watch);
    const counted: Record<number, number> = {};
    for (const i of watch) {
        const sys = doc.systems[i];
        expect(sys.emitterUnit, `${stem} #${i} unit`).toBe(100);
        const unit = sys.emitterUnit ?? 100;
        const s8 = f(f(1 / 60) * f(sys.simSpeed ?? 1));
        let prev: number[] | null = null;
        let moved = 0;
        counted[i] = 0;
        rows.forEach((row, k) => {
            const r = row.get(i);
            if (!r) return;
            const tag = `${stem} #${i} frame ${k + 1}`;
            expect(r.at, tag).toEqual(places[k].get(i));
            if (!r.v) {
                expect(r.births, `${tag} before it plays`).toEqual([]);
                return;
            }
            if (!r.at) return;
            const cur = r.at.map((q) => f(q / unit));
            const v = prev && r.before.at ? cur.map((c, j) => f(f(c - (prev as number[])[j]) / f(1 / 60))) : [0, 0, 0];
            expect(r.v, tag).toEqual(v);
            prev = cur;
            if (v.some((q) => q !== 0)) moved++;
            if (!sys.emitLaw) return;
            const on = r.before.wait === 0 && (sys.looping || r.before.t < f(sys.duration)) && r.before.at !== undefined;
            const rod = f((sys.rateOverDistance?.v ?? 0) * unit);
            const want = on && rod > 0 ? law(rod, s8, v, r.before.acc).words : [];
            expect(
                r.births.filter((b) => b.roam).map((b) => b.born),
                tag,
            ).toEqual(want);
            counted[i] += want.length;
        });
        expect(moved, `${stem} #${i} moves`).toBeGreaterThan(0);
    }
    return counted;
}

describe("an emitter that reads its own velocity on the stage", () => {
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

    it("avg_064_flameslash_01: the six systems take their node's 3D travel, and the four released ones shed over it by the engine's count", async () => {
        const doc = FLAME.avg_064_flameslash_01 as unknown as Doc;
        expect([0, 4, 8, 10, 11, 13].map((i) => !!doc.systems[i].emitLaw)).toEqual([true, true, false, true, false, true]);
        const counted = await check(doc, "avg_064_flameslash_01", 90, [0, 4, 8, 10, 11, 13]);
        expect(counted[0] + counted[4] + counted[10] + counted[13]).toBeGreaterThan(0);
    }, 240_000);

    it("avg_070_daoguang_01 star_02 and smoke_lizi: released, their births over distance follow the engine's count", async () => {
        const dao = await check(DOCS.avg_070_daoguang_01 as unknown as Doc, "avg_070_daoguang_01", 90, [2, 4]);
        expect(dao[2] + dao[4]).toBeGreaterThan(0);
    }, 240_000);
});
