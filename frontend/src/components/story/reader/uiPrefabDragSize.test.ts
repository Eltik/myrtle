/** act3mainss_01's two dust_2 systems through the real rig: a drag scaled by size reads each particle's size lane, the start size on its part step and the start size times Size over Lifetime's curve at the age the step before left. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UiDoc, UiNode } from "#/lib/story/uiPrefab";
import FIX from "./uiPrefabDragSize.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { UiPrefabRig } = await import("./uiPrefabRig");
const { lawStep } = await import("#/components/operators/detail/impl/components/dynillust/particles");
const { laneMove, lanePreStep, laneSized } = await import("#/components/operators/detail/impl/components/dynillust/uiLaneModules");
type LaneBody = import("#/components/operators/detail/impl/components/dynillust/uiLaneModules").LaneBody;
type LaneMods = import("#/components/operators/detail/impl/components/dynillust/uiLaneModules").LaneMods;

const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const STAGE = (x: number, y: number): [number, number] => [x + 640, 360 - y];
const f = Math.fround;
const W = new Float32Array(1);
const U = new Uint32Array(W.buffer);
const word = (x: number): number => {
    W[0] = x;
    return U[0];
};
const words = (v: readonly number[]): string => v.map(word).join();

type Lane = { p: number[]; v: number[]; a: number[]; seed: number; start?: number; size?: number };
type Particle = { sprite: { visible: boolean }; lane?: Lane; born?: number; pct?: number; zl?: number; size: number };
type Drawn = { pool: Particle[]; lawPiece?: number; update: (dt: number, ...rest: unknown[]) => void; spawn: (...a: unknown[]) => void; data: { uiLane: { mods: LaneMods }; depth: { pace: { v: number } } } };
type Seen = { body: LaneBody; born?: number };
type Replay = "lane" | "start" | "drawn";

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function node(name: string, parent: number | null, extra: Partial<UiNode> = {}): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra };
}

const doc = (name: string): UiDoc =>
    ({
        version: 1,
        name: "kv",
        reference: [1280, 720],
        textures: [],
        nodes: [node("root", null, { anchorMin: [0, 0], anchorMax: [1, 1] }), node("scene", 0), node("uip", 1, { particles: { file: "kv[ui]/p1[particles].json", systems: [name] } }), node("sys", 2)],
        clips: [],
        entries: [],
        unhonoured: {},
    }) as unknown as UiDoc;

const clone = (l: Lane): LaneBody => ({ p: [...l.p], v: [...l.v], a: [...l.a], seed: l.seed, start: l.start, size: l.size });

/** Runs one system `frames` frames on the rig and replays every lane particle's update from its state before it (or at its birth) with the word-exact kernels: `lane` the size lane as the runtime carries it, `start` the start size never rewritten, `drawn` the drawn size handed to the drag. Gives the particle-updates whose z, velocity and size lane the replay matches, and how many there were. */
async function run(system: (typeof FIX.systems)[number], frames: number, replay: Replay): Promise<{ equal: number; total: number; sized: number }> {
    let seed = 624_327_313;
    vi.spyOn(Math, "random").mockImplementation(() => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    });
    const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [system] });
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    const rig = await UiPrefabRig.load(doc(system.name), "/k", new AbortController().signal);
    w.__PS_DEBUG = false;
    let e: Drawn | null = null;
    let [equal, total, sized] = [0, 0, 0];
    const world = { scroll: 0, off: [0, 0, 0], w: [1, 0, 0, 0, 1, 0, 0, 0, 1] };
    for (let i = 0; i < frames; i++) {
        if (!e) {
            e = (w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Drawn | undefined) ?? null;
            if (e) {
                const em = e;
                const update = em.update.bind(em);
                const spawn = em.spawn.bind(em);
                let seen = new Map<Particle, Seen>();
                em.spawn = (...a: unknown[]) => {
                    const out = spawn(...a);
                    for (const p of em.pool) if (p.sprite.visible && p.lane && !seen.has(p) && p.born !== undefined) seen.set(p, { body: clone(p.lane), born: p.born });
                    return out;
                };
                em.update = (dt: number, ...rest: unknown[]) => {
                    seen = new Map(em.pool.filter((p) => p.sprite.visible && p.lane).map((p) => [p, { body: clone(p.lane as Lane) }]));
                    const whole = em.lawPiece ?? lawStep(f(f(dt) * 1));
                    update(dt, ...rest);
                    const mods = em.data.uiLane.mods;
                    const mod = f(em.data.depth.pace.v);
                    for (const [p, s] of seen) {
                        if (!p.sprite.visible || !p.lane) continue;
                        const fresh = s.born !== undefined;
                        const step = s.born ?? whole;
                        const b = s.body;
                        const born = !fresh || (b.start !== undefined && word(b.size ?? Number.NaN) === word(b.start));
                        if (replay === "start") b.size = b.start;
                        if (replay === "drawn") b.size = undefined;
                        lanePreStep(mods, b, world, p.pct ?? 0, step, mod, replay === "drawn" ? p.size : Number.NaN);
                        laneMove(b, mod, step, fresh);
                        if (replay === "lane") laneSized(mods, b, p.pct ?? 0);
                        const match = word(p.zl ?? Number.NaN) === word(b.p[2]) && words(p.lane.p) === words(b.p) && words(p.lane.v) === words(b.v) && born && (replay !== "lane" || word(p.lane.size ?? Number.NaN) === word(b.size ?? Number.NaN));
                        total++;
                        if (match) equal++;
                        if (p.lane.size !== p.lane.start) sized++;
                    }
                };
            }
        }
        rig.pose(null, 0, VIEW, STAGE, i / 60);
    }
    rig.destroy();
    return { equal, total, sized };
}

describe("a UI lane drag scaled by size on the rig", () => {
    for (const system of FIX.systems) {
        it(`moves every ${system.name} particle's z, velocity and size lane each frame as the kernels do with the size lane read before the step and rewritten after it`, async () => {
            const got = await run(system, 90, "lane");
            expect(got.total).toBeGreaterThan(100);
            expect(got.sized).toBeGreaterThan(0);
            expect(got.equal).toBe(got.total);
        }, 60_000);

        it(`misses ${system.name}'s z with the size lane left at the start size or with the drawn size in px`, async () => {
            for (const replay of ["start", "drawn"] as const) {
                const got = await run(system, 90, replay);
                expect(got.total, replay).toBeGreaterThan(100);
                expect(got.equal, replay).toBeLessThan(got.total);
            }
        }, 60_000);
    }

    it("carries the lane's sizes in the system's own units: each start size inside the exported two constants, never the px size", async () => {
        const system = FIX.systems[0];
        const [lo, hi] = (system.uiLane.mods.limit.size.start as [string, number, number]).slice(1) as number[];
        let seed = 7;
        vi.spyOn(Math, "random").mockImplementation(() => {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 4294967296;
        });
        const set = JSON.stringify({ textureCount: 1, textures: ["p.png"], skeletonScale: 0.01, systems: [system] });
        vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
        vi.stubGlobal("fetch", async (u: string) => new Response(String(u).endsWith(".png") ? new Blob([new Uint8Array([0])]) : set));
        const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: unknown[] }[] };
        w.__PS_DEBUG = true;
        w.__psRegs = [];
        const rig = await UiPrefabRig.load(doc(system.name), "/k", new AbortController().signal);
        w.__PS_DEBUG = false;
        for (let i = 0; i < 30; i++) rig.pose(null, 0, VIEW, STAGE, i / 60);
        const e = w.__psRegs?.find((r) => r.data === rig.emitters[0].running?.data)?.emitters[0] as Drawn;
        const live = e.pool.filter((p) => p.sprite.visible && p.lane);
        expect(live.length).toBeGreaterThan(0);
        for (const p of live) {
            const start = p.lane?.start ?? Number.NaN;
            expect(start).toBe(f(start));
            expect(start).toBeGreaterThanOrEqual(f(lo));
            expect(start).toBeLessThanOrEqual(f(hi));
            expect(p.size).toBeGreaterThan(10 * hi);
        }
        rig.destroy();
    }, 60_000);
});
