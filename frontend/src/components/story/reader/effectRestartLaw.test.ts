import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import MORE from "./effectFade.docs.fixture.json";
import FADE from "./effectFade.fixture.json";
import RESTART from "./effectRestart.fixture.json";
import LAW from "./effectRestartLaw.fixture.json";
import NEARL from "./effectSwitch.nearl.fixture.json";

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

type Em = { data: unknown; born?: number; spawn: (...a: unknown[]) => unknown; particles?: unknown[]; pool?: unknown[]; free?: unknown[] };
type Reg = { data: { systems: unknown[] }; emitters: Em[] };

const bits = (v: number): number => {
    const b = new DataView(new ArrayBuffer(4));
    b.setFloat32(0, v, true);
    return b.getUint32(0, true);
};

/** Each loaded copy gets `births`: per system of the copy, the birth words its emitter took since the last read. */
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
                const births = new Map<number, number[]>();
                for (const e of reg.emitters) {
                    const k = reg.data.systems.indexOf(e.data);
                    if (k < 0) continue;
                    const live = (): number => (Array.isArray(e.particles) ? e.particles.length : (e.pool?.length ?? 0) - (e.free?.length ?? 0));
                    const spawn = e.spawn.bind(e);
                    births.set(k, []);
                    e.spawn = (...x: unknown[]) => {
                        const n0 = live();
                        const word = e.born;
                        const r = spawn(...x);
                        if (live() > n0 && word !== undefined) births.get(k)?.push(bits(word));
                        return r;
                    };
                }
                Object.assign(got, { births });
            }
            return got;
        },
    };
});

const { EffectStage } = await import("./effectStage");

type Copy = { data: unknown; births?: Map<number, number[]> };
type Inst = { ready?: boolean; loaded: Copy | null; mainIdx: number[]; sets: { idx: number[]; live: Copy | null }[] };
type Seen = { copy: Copy | null; births: number[] };

/** A real effect with its released systems on the count law, one 60 Hz tick per frame, hidden with a fade of `hide.sec` after frame `hide.after`. Per frame and system, the copy that draws it and the birth words it took that frame. */
async function staged(doc: unknown, stem: string, frames: number, released: number[], hide?: { after: number; sec: number }): Promise<Map<number, Seen>[]> {
    const patched = structuredClone(doc) as { systems: { emitLaw?: boolean; storyNeeds?: string[] }[] };
    for (const i of released) {
        const s = patched.systems[i];
        s.emitLaw = true;
        s.storyNeeds = (s.storyNeeds ?? []).filter((n) => n !== "emitCount");
    }
    const text = JSON.stringify(patched);
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:law/${blobs.size}`;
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
    const out: Map<number, Seen>[] = [];
    for (let k = 1; k <= frames; k++) {
        if (hide && k === hide.after + 1) stage.sync([{ ...effect, gone: { sec: hide.sec } }]);
        clocked.tick((k * 1000) / 60);
        const it = inst();
        const row = new Map<number, Seen>();
        const read = (copy: Copy | null, idx: number[]) => {
            if (!copy) return;
            idx.forEach((at, j) => {
                const got = copy.births?.get(j) ?? [];
                row.set(at, { copy, births: got.splice(0) });
            });
        };
        if (it) {
            read(it.loaded, it.mainIdx);
            for (const s of it.sets) read(s.live, s.idx);
        }
        out.push(row);
        await new Promise((r) => setTimeout(r, 0));
    }
    stage.destroy();
    return out;
}

/** The frames a system is drawn by one copy, from its first frame: [first frame, frames drawn]. */
function runs(rows: Map<number, Seen>[], sys: number): [number, number][] {
    const out: [number, number][] = [];
    let last: Copy | null = null;
    rows.forEach((row, i) => {
        const copy = row.get(sys)?.copy ?? null;
        if (copy && copy !== last) out.push([i + 1, 0]);
        if (copy) out[out.length - 1][1] += 1;
        last = copy;
    });
    return out;
}

type Law = { released: number[]; frames: number; hide?: { after: number; sec: number }; runs: Record<string, [number, number][]>; engine: Record<string, number[][]> };
const laws = LAW.effects as unknown as Record<string, Law>;
const docs: Record<string, unknown> = { avg_nearl_trail: NEARL.doc, avg_072_speech: RESTART.speech, avg_056_wlfmster_01: MORE.avg_056_wlfmster_01 };

describe("a system a clip switches, counted on the engine's birth law", () => {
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

    it("takes the hide of avg_056_wlfmster_01 from the fade runs the engine settled", () => {
        const run = (FADE.runs as unknown as Record<string, { hide: number; duration: number; new: { destroy: number } }[]>).avg_056_wlfmster_01[0];
        expect(laws.avg_056_wlfmster_01.hide).toEqual({ after: run.hide, sec: run.duration });
        expect(laws.avg_056_wlfmster_01.frames).toBe(run.new.destroy + 1);
    });

    for (const [stem, law] of Object.entries(laws))
        it(`${stem}: every copy of a released system, fresh at load or played again by a switch, births the engine's words from its own first frame`, async () => {
            const rows = await staged(docs[stem], stem, law.frames, law.released, law.hide);
            for (const sys of law.released) {
                const got = runs(rows, sys);
                expect(got, `system ${sys} copies`).toEqual(law.runs[sys]);
                const engine = law.engine[sys];
                for (const [first, n] of got) for (let j = 0; j < n; j++) expect(rows[first - 1 + j].get(sys)?.births, `system ${sys} copy from ${first}, frame ${first + j}`).toEqual(engine[j]);
            }
        }, 240_000);
});
