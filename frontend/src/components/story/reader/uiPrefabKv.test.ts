/** The animated kv `act3mainss_01` through the real rig: each rate-over-distance system's world place per frame under the kv's tweened root and the entry clip's scales, and the births over distance its first canvas frame and every later frame count. */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KvPlace, UiDoc } from "#/lib/story/uiPrefab";
import ENGINE from "./uiPrefabKv.engine.fixture.json";
import FIX from "./uiPrefabKv.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { UiPrefabRig, systemWorld, restRoot } = await import("./uiPrefabRig");
const { layoutUi, poseAt } = await import("#/lib/story/uiPrefab");

// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Sys = { name: string; uiNode: number; pos: number[]; rateOverDistance?: { v: number }; emitterUnit?: number; storyAt?: number[] | null; storySet?: number[] | null };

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
const f = Math.fround;
const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const STAGE = (x: number, y: number): [number, number] => [x + 640, 360 - y];
const DOC = FIX.doc as unknown as UiDoc;
const SETS = FIX.sets as unknown as Record<string, { systems: Sys[] }>;
const DT = f(1 / 60);
const ROOT = DOC.clips[0];

const placeOf = (frame: number[]): KvPlace => ({ pos: [fl(frame[0]), fl(frame[1]), 0], scale: [fl(frame[2]), fl(frame[2]), 1] });
const systems = (): Sys[] => Object.values(SETS).flatMap((s) => s.systems);
const sysOf = (node: number): Sys => systems().find((s) => s.uiNode === node) as Sys;
const worldOf = (u: (typeof FIX.uses)[number]) => u.world as unknown as Record<string, { uip: number; rows: number[][] }>;

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

type Watch = { births: number; roams: { before: number; after: number }[] };

/** The rig loaded on the fixture, every emitter of its first sets watched: its births over distance and the shared remainder around each count; `fresh` empties the remainder as the first canvas frame begins. */
async function rigged(fresh = false) {
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:kv/${blobs.size}`;
            blobs.set(u, b);
            return u;
        },
        revokeObjectURL: () => {},
    });
    vi.stubGlobal("fetch", async (u: string) => {
        const blob = blobs.get(String(u));
        if (blob) return new Response(await blob.text());
        const file = Object.keys(SETS).find((k) => String(u).endsWith(k));
        return file ? new Response(JSON.stringify(SETS[file])) : new Response(new Blob([new Uint8Array([0])]));
    });
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { data: unknown; emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    const rig = await UiPrefabRig.load(DOC, "/k", new AbortController().signal);
    w.__PS_DEBUG = false;
    const watch = new Map<number, Watch>();
    for (const r of w.__psRegs)
        for (const e of r.emitters) {
            const seen: Watch = { births: 0, roams: [] };
            watch.set(e.data.uiNode, seen);
            const spawn = e.spawn.bind(e);
            e.spawn = (...a: unknown[]) => {
                if (e.lapping) seen.births++;
                return spawn(...a);
            };
            const warm = e.lawWarm.bind(e);
            e.lawWarm = (...a: unknown[]) => {
                if (fresh) e.emitAcc = 0;
                return warm(...a);
            };
            const roam = e.roam.bind(e);
            e.roam = (...a: unknown[]) => {
                const before = e.emitAcc;
                const out = roam(...a);
                seen.roams.push({ before, after: e.emitAcc });
                return out;
            };
        }
    const live = (node: number): AnyE | undefined => {
        for (const n of rig.emitters) {
            const e = w.__psRegs?.find((r) => r.data === n.running?.data)?.emitters.find((x) => x.data.uiNode === node);
            if (e) return e;
        }
        return undefined;
    };
    return { rig, watch, live };
}

/** The distance law written out: the travel over the frame's time per axis, its 3D length times rate and step on the shared remainder. */
function counted(prev: number[], cur: number[], rod: number, acc: number): { v: number[]; n: number; b: number } {
    const v = [0, 1, 2].map((j) => f(f(cur[j] - prev[j]) / DT));
    const mag = f(Math.sqrt(f(f(f(v[0] * v[0]) + f(v[1] * v[1])) + f(v[2] * v[2]))));
    const sum = f(acc + f(f(rod * DT) * mag));
    const n = Math.trunc(sum);
    return { v, n, b: f(sum - n) };
}

describe("an animated kv's distance systems on the rig", () => {
    it("places every system in the world as the engine's transform routine does, on both story uses' 120 frames", () => {
        let equal = 0;
        let rows = 0;
        for (const u of FIX.uses) {
            u.frames.forEach((fr, i) => {
                const pose = poseAt(DOC, ROOT, fl(fr[3]));
                const placed = layoutUi(DOC, pose, VIEW);
                for (const [node, w] of Object.entries(worldOf(u))) {
                    const s = sysOf(Number(node));
                    const row = w.rows[i];
                    expect(row[0]).toBe(i + 1);
                    const got = systemWorld(DOC, pose, placed, w.uip, s.uiNode, s.pos, placeOf(fr));
                    rows++;
                    if (got?.map(word).join() === row.slice(2).join()) equal++;
                }
            });
        }
        expect(rows).toBe(3840);
        expect(equal).toBe(rows);
    });

    it("feeds each live system its world place every frame and keeps none for a system off its UIParticle's children", async () => {
        const s = sysOf(13);
        const pose = poseAt(DOC, ROOT, 0);
        const placed = layoutUi(DOC, pose, VIEW);
        expect(systemWorld(DOC, pose, placed, 24, s.uiNode, s.pos, restRoot(pose, VIEW))).toBeNull();
        for (const u of FIX.uses) {
            const { rig } = await rigged();
            let fed = 0;
            u.frames.forEach((fr, i) => {
                rig.pose(0, fl(fr[3]), VIEW, STAGE, i / 60, false, undefined, placeOf(fr));
                for (const e of rig.emitters)
                    for (const sys of (e.running?.data.systems ?? []) as Sys[]) {
                        if (!sys.emitterUnit) continue;
                        const row = worldOf(u)[String(sys.uiNode)].rows[i];
                        expect(row[1], `${u.use} frame ${i + 1} ${sys.name}`).toBe(1);
                        expect(
                            sys.storyAt?.map((v) => word(v / 100)),
                            `${u.use} frame ${i + 1} ${sys.name}`,
                        ).toEqual(row.slice(2));
                        fed++;
                    }
            });
            expect(fed).toBe(Object.values(worldOf(u)).filter((w) => w.rows[0][1] === 1).length * 120);
            rig.destroy();
        }
    }, 120_000);

    it("reproduces the engine's first canvas frame rows on an empty remainder: the place Set stored, the frame's place, the velocity over dt plus the duration, births 0 0 1 1 1 1 0 1 1 1 2 0 in 16-01 and none in 16-11", async () => {
        const got: Record<string, number[]> = {};
        for (const u of FIX.uses) {
            const { rig, watch, live } = await rigged(true);
            const rows = FIX.warm.filter((r) => r.use === u.use);
            const first = u.frames[0];
            expect(rows.every((r) => r.rootPos[0] === first[0] && r.rootPos[1] === first[1] && r.rootScale === first[2] && r.clip === first[3])).toBe(true);
            rig.pose(0, fl(first[3]), VIEW, STAGE, 0, false, undefined, placeOf(first));
            got[u.use] = [];
            for (const r of rows) {
                const tag = `${u.use} ${sysOf(r.uiNode).name} (${r.uiNode})`;
                const e = live(r.uiNode) as AnyE;
                const seen = watch.get(r.uiNode) as Watch;
                expect(
                    e.data.storySet.map((v: number) => word(v / 100)),
                    tag,
                ).toEqual(r.set);
                expect(
                    e.data.storyAt.map((v: number) => word(v / 100)),
                    tag,
                ).toEqual(r.P);
                expect(e.move.v.map(word), tag).toEqual(r.v);
                expect(
                    seen.roams.map((x) => [word(x.before), word(x.after)]),
                    tag,
                ).toEqual([[0, r.B]]);
                expect(seen.births, tag).toBe(r.n);
                got[u.use].push(seen.births);
            }
            rig.destroy();
        }
        expect(got).toEqual({ "level_main_16-01_beg": [0, 0, 1, 1, 1, 1, 0, 1, 1, 1, 2, 0], "level_main_16-11_end": [0, 0, 0, 0] });
    }, 120_000);

    it("counts the warm step's births over distance as the engine does, 1 1 2 2 2 2 1 2 2 2 3 1 in 16-01 and none in 16-11, on the remainder the pre-roll leaves, and every remainder, velocity and birth of the next five frames", async () => {
        const got: Record<string, number[]> = {};
        let carried = 0;
        for (const u of FIX.uses) {
            const { rig, watch, live } = await rigged();
            const rows = ENGINE.rows.filter((r) => r.use === u.use);
            expect(rows.map((r) => r.uiNode)).toEqual(FIX.warm.filter((r) => r.use === u.use).map((r) => r.uiNode));
            const births = new Map(rows.map((r) => [r.uiNode, 0]));
            got[u.use] = [];
            for (let i = 0; i < 6; i++) {
                const fr = u.frames[i];
                rig.pose(0, fl(fr[3]), VIEW, STAGE, i / 60, false, undefined, placeOf(fr));
                for (const r of rows) {
                    const tag = `${u.use} ${r.system} (${r.uiNode}) frame ${i + 1}`;
                    const seen = watch.get(r.uiNode) as Watch;
                    const e = live(r.uiNode) as AnyE;
                    const [before, v, n, after, acc] = r.frames[i] as [number, number[], number, number, number];
                    expect(seen.roams.length, tag).toBe(i + 1);
                    expect(word(seen.roams[i].before), tag).toBe(before);
                    expect(word(seen.roams[i].after), tag).toBe(after);
                    expect(e.move.v.map(word), tag).toEqual(v);
                    expect(seen.births - (births.get(r.uiNode) ?? 0), tag).toBe(n);
                    expect(word(e.emitAcc), tag).toBe(acc);
                    births.set(r.uiNode, seen.births);
                    if (i > 0) continue;
                    got[u.use].push(n);
                    if (before !== 0) carried++;
                }
            }
            rig.destroy();
        }
        expect(carried).toBe(16);
        expect(got).toEqual({ "level_main_16-01_beg": [1, 1, 2, 2, 2, 2, 1, 2, 2, 2, 3, 1], "level_main_16-11_end": [0, 0, 0, 0] });
    }, 120_000);

    it("counts every later frame's births over distance on the shared remainder from the frame's travel, the tweened root and the eased entry's scales", async () => {
        let frames = 0;
        for (const u of FIX.uses) {
            const { rig, watch, live } = await rigged();
            const nodes = FIX.warm.filter((r) => r.use === u.use).map((r) => r.uiNode);
            u.frames.forEach((fr, i) => {
                const before = new Map(nodes.map((n) => [n, watch.get(n)?.roams.length ?? 0]));
                rig.pose(0, fl(fr[3]), VIEW, STAGE, i / 60, false, undefined, placeOf(fr));
                if (i === 0) return;
                for (const n of nodes) {
                    const rows = worldOf(u)[String(n)].rows;
                    const s = sysOf(n);
                    const seen = watch.get(n) as Watch;
                    const roam = seen.roams[before.get(n) ?? 0];
                    const law = counted(rows[i - 1].slice(2).map(fl), rows[i].slice(2).map(fl), f((s.rateOverDistance?.v ?? 0) * 100), roam.before);
                    const tag = `${u.use} frame ${i + 1} ${s.name} (${n})`;
                    expect(seen.roams.length, tag).toBe((before.get(n) ?? 0) + 1);
                    expect((live(n) as AnyE).move.v.map(word), tag).toEqual(law.v.map(word));
                    expect(word(roam.after), tag).toBe(word(law.b));
                    expect(law.n, tag).toBe(0);
                    frames++;
                }
            });
            rig.destroy();
        }
        expect(frames).toBe(16 * 119);
    }, 300_000);
});
