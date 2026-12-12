import * as PIXI from "pixi.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import LAWS from "./effectLaws.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

vi.mock("pixi.js", async (real) => {
    const P = await real<typeof import("pixi.js")>();
    class Application {
        view = document.createElement("canvas");
        stage = new P.Container();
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
    return { ...P, Application };
});

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Reg = { data: { systems: unknown[] }; emitters: AnyE[] };

const P = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { EffectStage, aimWorld, markWorldFollows, placeEmitters, rootWorld, sharedScrollCount, viewQuads, worldAims } = await import("./effectStage");

function media(): void {
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    vi.stubGlobal(
        "Image",
        class {
            constructor() {
                const img = Object.assign(document.createElement("canvas"), { width: 4, height: 4, crossOrigin: "", onload: null as (() => void) | null });
                Object.defineProperty(img, "src", { set: () => setTimeout(() => img.onload?.(), 0) });
                // biome-ignore lint/correctness/noConstructorReturn: PIXI takes a canvas where jsdom's image never loads
                return img;
            }
        },
    );
}

/** One export doc through the real loader, with its emitters by system. */
async function load(doc: unknown): Promise<{ loaded: Awaited<ReturnType<typeof P.loadParticles>>; emitters: AnyE[] }> {
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: Reg[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(doc)) : new Response(new Blob([new Uint8Array([0])]))));
    media();
    try {
        const loaded = await P.loadParticles("/x[particles].json", "/x[particles]/");
        return { loaded, emitters: w.__psRegs[0]?.emitters ?? [] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

beforeEach(() => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
});
afterEach(() => {
    vi.restoreAllMocks();
});

const quadTurns = (e: AnyE): number[] => {
    const pos = e.mesh.geometry.getBuffer("aVertexPosition").data as Float32Array;
    const out: number[] = [];
    for (let k = 0; k < e.particles.length; k++) out.push(Math.atan2(pos[k * 8 + 3] - pos[k * 8 + 1], pos[k * 8 + 2] - pos[k * 8]));
    return out;
};

describe("a World system with Local alignment under a turning node (avg_072_speech #9)", () => {
    it("turns every live quad by the node's turn now, not by the one it was born under", async () => {
        const doc = structuredClone(LAWS.speech) as AnyE;
        markWorldFollows(doc.systems);
        const { loaded, emitters } = await load(doc);
        const systems = (loaded?.data.systems ?? []) as Parameters<typeof worldAims>[0];
        const aims = worldAims(systems);
        expect(aims).toHaveLength(1);
        expect(aims[0].fold0).not.toBeNull();
        const rows = LAWS.turns as number[][];
        aimWorld(aims, () => rows[0][1]);
        loaded?.update(1 / 60);
        const first = quadTurns(emitters[0]);
        expect(first.length).toBeGreaterThan(0);
        for (let k = 1; k < 90; k++) {
            aimWorld(aims, () => rows[k][1]);
            loaded?.update(1 / 60);
        }
        const now = quadTurns(emitters[0]);
        const turned = rows[89][1] - rows[0][1];
        expect(Math.abs(turned)).toBeGreaterThan(0.01);
        for (const a of now) expect(Math.atan2(Math.sin(a - first[0]), Math.cos(a - first[0]))).toBeCloseTo(-turned, 5);
    });
});

describe("camera-facing quads of a Local system in a turned container (avg_nearl_trail)", () => {
    it("finds the View billboards of Local scaling that ride a node: the six under a turning node and the centre glow", () => {
        const picked = viewQuads(LAWS.nearlPick as unknown as Parameters<typeof viewQuads>[0]);
        const names = picked.map((v) => LAWS.nearlPick.indexOf(v.sys as unknown as (typeof LAWS.nearlPick)[number]));
        expect(names).toEqual([1, 2, 7, 8, 13, 14, 17]);
        expect(viewQuads([{ ...LAWS.nearlPick[2], scalingMode: 0 }] as unknown as Parameters<typeof viewQuads>[0])).toEqual([]);
    });

    it("keeps the container's turn off the quad and sizes it by the node's own width and height", async () => {
        const drawn = async (turn: number, scale: [number, number] | null): Promise<number[]> => {
            const doc = structuredClone(LAWS.nearl) as AnyE;
            const { loaded, emitters } = await load(doc);
            const sys = loaded?.data.systems[0] as AnyE;
            sys.viewScale = scale;
            const key = sys.followBone as string;
            const find = (k: string) => (k === key ? new PIXI.Matrix(Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), 0, 0) : null);
            const rest = new Map([[key, new PIXI.Matrix()]]);
            for (let k = 0; k < 30; k++) loaded?.update(1 / 60, find, rest);
            const e = emitters[0];
            expect(e.particles.length).toBeGreaterThan(0);
            const pos = e.mesh.geometry.getBuffer("aVertexPosition").data as Float32Array;
            e.container.transform.updateLocalTransform();
            const m = e.container.transform.localTransform;
            const edge = (j: number): number[] => {
                const [x, y] = [pos[j * 2] - pos[0], pos[j * 2 + 1] - pos[1]];
                return [m.a * x + m.c * y, m.b * x + m.d * y];
            };
            return [...edge(1), ...edge(3)];
        };
        const rest = await drawn(0, [1, 1]);
        const turned = await drawn(0.3, [1, 1]);
        turned.forEach((v, i) => {
            expect(v).toBeCloseTo(rest[i], 3);
        });
        const tall = await drawn(0.3, [1, 1.5]);
        expect(Math.hypot(tall[2], tall[3])).toBeCloseTo(1.5 * Math.hypot(rest[2], rest[3]), 3);
        expect(Math.hypot(tall[0], tall[1])).toBeCloseTo(Math.hypot(rest[0], rest[1]), 3);
        const old = await drawn(0.3, null);
        expect(Math.abs(Math.atan2(old[1], old[0]) - Math.atan2(rest[1], rest[0]))).toBeGreaterThan(0.29);
    });
});

describe("Cull Front mesh particles (avg_sand_tornado_01 fengbai1)", () => {
    const engineKept = (pos: Float32Array, idx: Uint16Array | Uint32Array, n: number): number[] => {
        const kept: number[] = [];
        for (let t = 0; t + 2 < n; t += 3) {
            const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((i) => [pos[i * 2], -pos[i * 2 + 1]]);
            const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
            if (area > 0) kept.push(t / 3);
        }
        return kept;
    };
    /** GL's own test in its window: counter-clockwise is front unless `clockwiseFrontFace`, and the back face is culled. */
    const glKept = (pos: Float32Array, idx: Uint16Array | Uint32Array, n: number, state: PIXI.State, flip: boolean): number[] => {
        const kept: number[] = [];
        for (let t = 0; t + 2 < n; t += 3) {
            const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]].map((i) => [pos[i * 2], flip ? -pos[i * 2 + 1] : pos[i * 2 + 1]]);
            const ccw = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) > 0;
            if (!state.culling || ccw !== state.clockwiseFrontFace) kept.push(t / 3);
        }
        return kept;
    };

    it("draws only the faces the client keeps, on the screen and in a target drawn without a y flip", async () => {
        const { loaded, emitters } = await load(LAWS.tornado);
        for (let k = 0; k < 160; k++) loaded?.update(1 / 60);
        const e = emitters[0];
        const pos = e.mesh.geometry.getBuffer("aVertexPosition").data as Float32Array;
        const idx = e.mesh.geometry.getIndex().data as Uint16Array;
        const n = e.particles.length * (idx.length / e.cap);
        expect(n).toBeGreaterThan(0);
        const want = engineKept(pos, idx, n);
        expect(want.length).toBeGreaterThan(0);
        expect(want.length).toBeLessThan(n / 3);
        for (const d of [-1, 1]) {
            e.mesh._render({ projection: { projectionMatrix: new PIXI.Matrix(1, 0, 0, d) }, batch: { flush() {} }, shader: { bind() {} }, state: { set() {} }, geometry: { bind() {}, draw() {} } });
            expect(e.mesh.state.culling).toBe(true);
            expect(glKept(pos, idx, n, e.mesh.state, d < 0)).toEqual(want);
        }
    });

    it("chooses the front face from the target's flip, and the other side for Cull Back", () => {
        const fake = { state: new PIXI.State(), _render: vi.fn() } as unknown as PIXI.DisplayObject & { state: PIXI.State; _render(r: unknown): void };
        P.cullSide(fake, 1);
        fake._render({ projection: { projectionMatrix: { d: -2 } } });
        expect(fake.state.clockwiseFrontFace).toBe(false);
        fake._render({ projection: { projectionMatrix: { d: 2 } } });
        expect(fake.state.clockwiseFrontFace).toBe(true);
        const back = { state: new PIXI.State(), _render: vi.fn() } as unknown as typeof fake;
        P.cullSide(back, 2);
        back._render({ projection: { projectionMatrix: { d: -2 } } });
        expect(back.state.clockwiseFrontFace).toBe(true);
        expect(P.storyCulls({ ...(LAWS.tornado.systems[0] as AnyE), storyExact: false } as Parameters<typeof P.storyCulls>[0])).toBe(false);
    });
});

type Inst = { ready?: boolean; loaded: { data: { systems: AnyE[] } } | null; seats: { box: PIXI.Container }[] };

/** A real effect on the stage, ticked at 60 Hz; `frame` reads it after each tick. */
async function staged(stage: InstanceType<typeof EffectStage>, docs: Map<string, unknown>, effects: BgEffect[], frames: number, frame: (inst: Inst, k: number) => void): Promise<void> {
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:laws/${blobs.size}`;
            blobs.set(u, b);
            return u;
        },
        revokeObjectURL: () => {},
    });
    vi.stubGlobal("fetch", async (u: string) => {
        const blob = blobs.get(String(u));
        if (blob) return new Response(await blob.text());
        const doc = [...docs.entries()].find(([k]) => String(u).includes(k))?.[1];
        return doc ? new Response(JSON.stringify(doc)) : new Response(new Blob([new Uint8Array([0])]));
    });
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            disconnect() {}
        },
    );
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    media();
    const seq = effects[effects.length - 1].seq;
    stage.sync(effects);
    const inst = () => (stage as unknown as { instances: Map<number, Inst> }).instances.get(seq);
    for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
    const clocked = stage as unknown as { last: number; clock: number; tick(now: number): void };
    const t0 = clocked.clock * 1000;
    clocked.last = t0;
    for (let k = 1; k <= frames; k++) {
        clocked.tick(t0 + (k * 1000) / 60);
        const it = inst();
        if (it) frame(it, k);
    }
}

const effectOf = (stem: string, seq: number, more: Partial<BgEffect> = {}): BgEffect => ({ name: `$eb_${stem}`, url: `/spine/avg/effects/background/${stem}/${stem}[particles].json`, stem, layer: 1, x: 0, y: 0, seq, fadeIn: 0, ...more });

describe("heiqiu's scroll on the scene's one managed copy of its material (avg_cross_star_explosion_01)", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const docs = new Map([["avg_cross_star_explosion_01", LAWS.cross]]);
    const offset = (inst: Inst): number => inst.loaded?.data.systems[0].uvScroll.at.w as number;

    it("starts a later showing in the same story where the earlier one left the offset, and a replay from the material's own", async () => {
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        let first = 0;
        await staged(stage, docs, [effectOf("avg_cross_star_explosion_01", 1)], 30, (inst) => {
            first = offset(inst);
        });
        expect(first).toBeGreaterThan(0);
        stage.sync([]);
        let second: number | null = null;
        await staged(stage, docs, [effectOf("avg_cross_star_explosion_01", 2)], 1, (inst) => {
            second ??= offset(inst);
        });
        expect(second).toBe(first);
        stage.sync([]);
        let replay: number | null = null;
        await staged(stage, docs, [effectOf("avg_cross_star_explosion_01", 3, { held: true })], 1, (inst) => {
            replay ??= offset(inst);
        });
        stage.destroy();
        expect(sharedScrollCount()).toBe(0);
        const fresh = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        let alone: number | null = null;
        await staged(fresh, docs, [effectOf("avg_cross_star_explosion_01", 7, { held: true })], 1, (inst) => {
            alone ??= offset(inst);
        });
        fresh.destroy();
        expect(replay).toBe(alone);
        expect(replay).not.toBe(first);
    });
});

describe("a cue that slides an effect root (AVG_fireworks_01 at act40side_07_beg line 551)", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });
    const docs = new Map([["avg_fireworks_01", LAWS.fireworks]]);
    const spark = (LAWS.fireworks.systems as AnyE[]).findIndex((s) => s.name === "spark_bloom");

    /** Every live spark's place on the scene, by frame. */
    const sparks = async (move: BgEffect["move"]): Promise<number[][][]> => {
        const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: Reg[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const out: number[][][] = [];
        await staged(stage, docs, [effectOf("avg_fireworks_01", 1, { x: 80, y: -70, move })], 90, (inst) => {
            const sys = inst.loaded?.data.systems[spark];
            const e = w.__psRegs?.flatMap((r) => r.emitters).find((x) => x.data === sys);
            const c = e?.container as PIXI.Container | undefined;
            if (!e || !c?.parent) return void out.push([]);
            c.transform.updateLocalTransform();
            c.parent.transform.updateLocalTransform();
            out.push(
                (e.pool as AnyE[])
                    .filter((p) => p.sprite.visible)
                    .map((p) => {
                        const at = c.parent?.transform.localTransform.apply(c.transform.localTransform.apply(new PIXI.Point(p.x, -p.y))) ?? new PIXI.Point();
                        return [at.x, at.y];
                    }),
            );
        });
        stage.destroy();
        w.__PS_DEBUG = false;
        return out;
    };

    it("leaves the World sparks where they were born while the root slides, and counts the slide as the emitter's travel", async () => {
        const still = await sparks(undefined);
        const sliding = await sparks({ to: [-20, -70], sec: 25 });
        let compared = 0;
        for (let k = 1; k < still.length; k++) {
            if (still[k].length !== still[k - 1].length || sliding[k].length !== still[k].length) continue;
            still[k].forEach((p, i) => {
                const moved = [sliding[k][i][0] - sliding[k - 1][i][0], sliding[k][i][1] - sliding[k - 1][i][1]];
                const own = [p[0] - still[k - 1][i][0], p[1] - still[k - 1][i][1]];
                expect(moved[0]).toBeCloseTo(own[0], 6);
                expect(moved[1]).toBeCloseTo(own[1], 6);
                compared++;
            });
        }
        expect(compared).toBeGreaterThan(50);
    });

    it("places a reading emitter with the root's travel, and gives World systems the root in their box's frame", () => {
        const node = { parent: null, pos: [3, 4, 5], rot: [0, 0, 0, 1], scale: [1, 1, 1] };
        const rig = { data: { nodes: [node] }, player: { pose: () => ({ nodes: [node] }) } } as unknown as Parameters<typeof placeEmitters>[1];
        const systems = [{ emitterUnit: 100, node: 0 }, { node: 0 }] as unknown as Parameters<typeof placeEmitters>[0];
        placeEmitters(systems, rig, null, [20, -7]);
        expect(systems[0].storyAt).toEqual([23, -3, 5]);
        expect(systems[1].storyAt).toBeUndefined();
        const kinds = [{ simulationSpace: "world" }, { simulationSpace: "local" }, { simulationSpace: "local", trail: { worldSpace: true } }] as unknown as Parameters<typeof rootWorld>[0];
        rootWorld(kinds, [80, 70, 0.5]);
        expect(kinds.map((k) => k.storyRoot)).toEqual([[160, 140], undefined, [160, 140]]);
    });
});
