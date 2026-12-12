import * as PIXI from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import FIX from "./effectCullLaw.fixture.json";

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

const WORK = await import("../../operators/detail/impl/components/dynillust/particles");
const { EffectStage } = await import("./effectStage");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Reg = { data: { systems: unknown[] }; emitters: AnyE[] };

const SIM_STEP = 1 / 60;
const f = Math.fround;
const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const fw = (w: number): number => new Float32Array(new Uint32Array([w]).buffer)[0];
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
const PLAIN = { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 };

function regs(): Reg[] {
    const w = window as unknown as { __psRegs?: Reg[] };
    return w.__psRegs ?? [];
}

async function loaded(systems: Sys[], view: unknown = true): Promise<{ update: (dt: number) => void; emitters: AnyE[]; shift: PIXI.Container }> {
    const data = { textureCount: 1, textures: ["0.png"], textureWrap: [0], textureSampler: [[1, 0, 0]], skeletonScale: 0.01, systems };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: Reg[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        if (!got) throw new Error("nothing loaded");
        const scene = new PIXI.Container();
        (scene as { storyView?: unknown }).storyView = view;
        scene.scale.set(0.37, 0.61);
        const shift = new PIXI.Container();
        scene.addChild(shift);
        shift.addChild(got.background, got.foreground);
        return { update: (dt) => got.update(dt), emitters: regs()[0]?.emitters ?? [], shift };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

/** A Local procedural system: a static 0.1-unit box at its origin, units of 100 px. */
const procedural = (extra: Sys = {}): Sys => ({
    name: "rig",
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 5,
    looping: true,
    maxParticles: 500,
    lifetime: { mode: "const", v: 100 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 60 }, bursts: [] },
    gravity: 0,
    pos: [0, 0],
    rot: 0,
    storyExact: true,
    storyNeeds: ["culling"],
    culling: { pause: false, life: 100, box: [-0.05, -0.05, -0.05, 0.05, 0.05, 0.05].map(f), frame: [100, 0, 0, 0, 100, 0, 0, 0, 100], at: [0, 0, 0], align: true },
    ...extra,
});

const clockOf = (e: AnyE): { culled: boolean; seen: boolean; box: number[][] | null } => e.cullClock;

describe("a stretched particle's tail in the particle box", () => {
    it("grows the box to every particle and its velocity tail, then by size, word for word with the engine on all 86 executed sets", () => {
        expect(FIX.stretched.length).toBe(86);
        for (const [n, row] of FIX.stretched.entries()) {
            const pts = row.pts.map(([x, y, z, vx, vy, vz, size]) => ({ x, y, z, v: [vx, vy, vz], size }));
            const [lo, hi] = WORK.cullLocalBox(pts, IDENTITY, [0, 0, 0], row.grow, [row.vs, row.ls, 1]);
            expect([...lo, ...hi].map(wf), `set ${n}`).toEqual(row.engine);
        }
    });

    it("reaches a stretched system's live particles and their tails in the box the culler tests after each step", async () => {
        const sys = procedural({
            culling: { pause: false, grow: [0, f(0.71)], life: 100, stretch: [0, 2], align: true },
            spawn3: { type: -1, lin: [100, 0, 0, 0, 100, 0, 0, 0, 100], unit: 100, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: [1, 1, 1], pos: [0, 0, 0], radius: 0, thickness: 0, arc: 360, boxThickness: [0, 0, 0], randomDir: 0, spherical: 0, randomPos: 0 },
            storyNeeds: ["culling", "spawn3"],
            emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 2 }] },
        });
        const { update, emitters } = await loaded([sys]);
        const e = emitters[0];
        update(SIM_STEP);
        const live = (e.pool as AnyE[]).filter((p) => p.sprite.visible);
        expect(live.length).toBe(2);
        live[0].vx = 150;
        live[1].vy = -90;
        update(SIM_STEP);
        const pts = live.map((p) => ({ x: p.x, y: p.y, z: p.z, v: [p.vx + (p.volX ?? 0), p.vy + (p.volY ?? 0), (p.vz ?? 0) + (p.volZ ?? 0)], size: p.size }));
        const inv = [0.01, 0, 0, 0, 0.01, 0, 0, 0, 0.01];
        expect(clockOf(e).box).toEqual(WORK.cullLocalBox(pts, inv, [0, 0, 0], [0, f(0.71)], [0, 2, 100]));
        expect(clockOf(e).box).not.toEqual(WORK.cullLocalBox(pts, inv, [0, 0, 0], [0, f(0.71)]));
    });

    it("takes the tail along the unit velocity from the twice refined estimate, and none at or below a squared speed of 1e-30", () => {
        const t = WORK.cullTail([1, 2, 3], [0, 0.5, 0], f(0.25), 0, 1);
        expect(t[0]).toBe(1);
        expect(t[2]).toBe(3);
        expect(Math.abs(t[1] - (2 - 0.25))).toBeLessThan(1e-6);
        expect(WORK.cullTail([1, 2, 3], [1e-16, 0, 0], 1, 0, 1)).toEqual([1, 2, 3]);
        expect(WORK.cullTail([1, 2, 3], [0, 4, 0], 0, 0.5, 0)).toEqual([1, 0, 3]);
        const [lo] = WORK.cullLocalBox([{ x: 0, y: 0, v: [0, 3, 0], size: 50 }], IDENTITY, [0, 0, 0], [0, 0], [0, 2, 100]);
        expect(lo[1]).toBeCloseTo(-1, 6);
    });
});

describe("the scene box of a renderer box", () => {
    it("is the engine's for View, World and Facing alignment under an uneven scale, columns evened to the longest", () => {
        let uneven = 0;
        for (const [n, row] of FIX.dispatch.entries()) {
            const box = [row.box.slice(0, 3), row.box.slice(3, 6)];
            const [c, e] = WORK.cullWorldBox(box, row.lin, row.at, PLAIN, row.align, row.scale);
            const want = row.engine;
            for (let i = 0; i < 3; i++) {
                expect(Math.abs(c[i] - want[i]), `row ${n} centre`).toBeLessThanOrEqual(1e-4 * Math.max(1, Math.abs(want[i])));
                expect(Math.abs(e[i] - want[3 + i]), `row ${n} extent`).toBeLessThanOrEqual(1e-4 * Math.max(1, Math.abs(want[3 + i])));
            }
            expect(WORK.cullListed(c, e), `row ${n} listed`).toBe(WORK.cullListed(want.slice(0, 3), want.slice(3, 6)));
            if (!row.align) continue;
            const [, plain] = WORK.cullWorldBox(box, row.lin, row.at, PLAIN, false);
            if (plain.some((v, i) => Math.abs(v - want[3 + i]) > 1e-3 * Math.max(1, Math.abs(want[3 + i])))) uneven++;
        }
        expect(uneven).toBeGreaterThan(50);
    });
});

describe("Unity's cull and uncull frames on a procedural box", () => {
    it("keeps the engine's clock on every frame of the six executed cases: culled at the end of frame 1 unless listed, frame U's step skipped and caught up in its cull, Automatic and Pause losing the time", async () => {
        expect(FIX.clocks.length).toBe(6);
        for (const c of FIX.clocks) {
            const once = !c.looping;
            const sys = procedural({ looping: c.looping, duration: once ? f(0.1) : 5, culling: { ...(procedural().culling as Sys), pause: c.mode !== 1 } });
            const { update, emitters, shift } = await loaded([sys]);
            const e = emitters[0];
            const listed = (k: number) => k < c.off[0] || k >= c.off[1];
            c.clock.forEach((word: number, i: number) => {
                const k = i + 1;
                shift.position.x = listed(k) ? 0 : -3000;
                update(SIM_STEP);
                const want = fw(word);
                expect(Math.min(e.time, once ? f(0.1) : Number.POSITIVE_INFINITY), `${c.case} frame ${k} clock`).toBeCloseTo(want, 6);
                expect(clockOf(e).culled, `${c.case} frame ${k} culled`).toBe(c.culled[i] === 1);
            });
        }
    });

    it("never culls a system the scene lists from its first frame, and steps it exactly as one without the block", async () => {
        const runs: number[][] = [];
        for (const culling of [procedural().culling, null]) {
            const { update, emitters } = await loaded([procedural({ culling })]);
            const t: number[] = [];
            for (let k = 0; k < 120; k++) {
                update(SIM_STEP);
                t.push(emitters[0].time, emitters[0].liveCount());
                if (culling) expect(clockOf(emitters[0]).culled).toBe(false);
            }
            runs.push(t);
        }
        expect(runs[0]).toEqual(runs[1]);
    });

    it("places a procedural box at its exported origin, not at the place the reader draws the system from", async () => {
        const { update, emitters } = await loaded([procedural({ pos: [-5000, 0] })]);
        for (let k = 0; k < 10; k++) update(SIM_STEP);
        expect(clockOf(emitters[0]).culled).toBe(false);
        expect(emitters[0].time).toBeCloseTo(10 * SIM_STEP, 9);
    });

    it("an operator system, or a box off the story view, is never culled by a procedural box", async () => {
        for (const [sys, view] of [
            [procedural({ storyExact: false }), true],
            [procedural(), { x: 0, y: 0 }],
        ] as [Sys, unknown][]) {
            const { update, emitters, shift } = await loaded([sys], view);
            shift.position.x = -3000;
            for (let k = 0; k < 30; k++) update(SIM_STEP);
            expect(emitters[0].time).toBeCloseTo(30 * SIM_STEP, 9);
        }
    });
});

describe("the emitter velocity around Play", () => {
    const UNIT = 100;
    const mover = (v: (typeof FIX.velocity)[number]): Sys => ({
        ...procedural({ culling: v.culling ? { ...(procedural().culling as Sys), pause: false } : null }),
        simulationSpace: v.space === "World" ? "world" : "local",
        stepAge: true,
        birthSpread: true,
        emitLaw: true,
        emitterUnit: UNIT,
        maxParticles: 100000,
        emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [] },
        rateOverDistance: { mode: "const", v: v.rod / UNIT },
        ...(v.prewarm ? { prewarm: true, prewarmSec: 2 } : {}),
    });

    it("is nothing through the pre-roll and on the first frame after Play, and also on the second under a culling mode, whose first-frame uncull plays it again; then the engine's on each frame", async () => {
        expect(FIX.velocity.length).toBe(4);
        for (const v of FIX.velocity) {
            const { update, emitters } = await loaded([mover(v)]);
            const e = emitters[0];
            let roamed = 0;
            const spawn = e.spawn.bind(e);
            e.spawn = (...a: unknown[]) => {
                if (e.lapping) roamed++;
                return spawn(...a);
            };
            v.frames.forEach(([vel, births, cur]: (number[] | number)[], i: number) => {
                roamed = 0;
                e.data.storyAt = (cur as number[]).map((q) => q * UNIT);
                update(SIM_STEP);
                const tag = `${v.case} frame ${i + 1}`;
                expect((e.move?.v ?? [0, 0, 0]).map(wf), tag).toEqual(vel);
                expect(roamed, `${tag} births`).toBe(births);
            });
        }
    });

    it("is nothing on the frame after an uncull too, whose Play resets it, and the travel's again on the next", async () => {
        const v = FIX.velocity[3];
        const { update, emitters, shift } = await loaded([mover(v)]);
        const e = emitters[0];
        const got: number[] = [];
        for (let k = 1; k <= 7; k++) {
            shift.position.x = k < 4 ? -3000 : 0;
            e.data.storyAt = [10 * k, 0, 9000];
            update(SIM_STEP);
            got.push(wf((e.move?.v ?? [0])[0]));
        }
        expect(clockOf(e).culled).toBe(false);
        expect(got[4]).toBe(0);
        expect(got[5]).toBe(wf(f(f(f(0.6) - f(0.5)) / f(SIM_STEP))));
    });
});

/** The effect canvas' matrix of an emitter's container up to the story view, as the culler reads it. */
function chain(c: PIXI.Container): { a: number; b: number; c: number; d: number; tx: number; ty: number } {
    const m = new PIXI.Matrix();
    for (let at: PIXI.Container | null = c; at && !(at as { storyView?: unknown }).storyView; at = at.parent) {
        at.transform.updateLocalTransform();
        m.prepend(at.transform.localTransform);
    }
    return m;
}

async function onStage(doc: unknown, stem: string, frames: number, read: (k: number, by: Map<number, AnyE>) => void): Promise<void> {
    const text = JSON.stringify(doc);
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:cull/${blobs.size}`;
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
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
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
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: Reg[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
    try {
        const effect: BgEffect = { name: `$eb_${stem}`, url: `/spine/avg/effects/background/${stem}/${stem}[particles].json`, stem, layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
        stage.sync([effect]);
        type Copy = { data: unknown } | null;
        const inst = () => (stage as unknown as { instances: Map<number, { ready?: boolean; loaded: Copy; mainIdx: number[]; sets: { idx: number[]; live: Copy }[] }> }).instances.get(1);
        for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
        const clocked = stage as unknown as { last: number; tick(now: number): void };
        clocked.last = 0;
        for (let k = 1; k <= frames; k++) {
            clocked.tick((k * 1000) / 60);
            const by = new Map<number, AnyE>();
            const take = (copy: Copy, idx: number[]) => {
                const reg = regs().find((r) => copy && r.data === copy.data);
                for (const e of reg?.emitters ?? []) {
                    const j = reg?.data.systems.indexOf(e.data) ?? -1;
                    if (j >= 0 && idx[j] !== undefined) by.set(idx[j], e);
                }
            };
            const it = inst();
            if (it) {
                take(it.loaded, it.mainIdx);
                for (const set of it.sets) take(set.live, set.idx);
            }
            read(k, by);
            await new Promise((r) => setTimeout(r, 0));
        }
    } finally {
        stage.destroy();
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

type Listing = [boolean, number[], number[]][];

describe("avg_nearl_trail on the stage", () => {
    const nearl = FIX.nearl as unknown as { doc: { systems: AnyE[] }; listing: Record<string, Listing> };
    const watched = Object.keys(nearl.listing).map(Number);
    /** The stage poses the effect's clip one frame on from the engine reference's first frame (its clip at 0): reader frame k stands where the reference's frame k + 1 does. */
    const LEAD = 1;

    it("lists each culling system when the engine lists it at the same clip time, its box where the engine's scene box is", async () => {
        expect(watched.length).toBe(14);
        let checked = 0;
        await onStage(nearl.doc, "avg_nearl_trail", 11, (k, by) => {
            for (const i of watched) {
                const e = by.get(i);
                const rows = nearl.listing[i];
                const [listed, centre, extent] = rows[Math.min(k + LEAD, rows.length) - 1];
                expect(e, `#${i} loaded`).toBeTruthy();
                const k1 = clockOf(e as AnyE);
                const cu = (e as AnyE).data.culling;
                expect(k1?.box, `#${i} box`).toBeTruthy();
                const [c, x] = WORK.cullWorldBox(k1.box as number[][], cu.frame, cu.at, chain((e as AnyE).container), cu.align, cu.scale);
                for (let a = 0; a < 3; a++) expect(Math.abs(c[a] - centre[a]), `#${i} frame ${k} centre ${a}`).toBeLessThan(2e-3);
                for (let a = 0; a < 2; a++) expect(Math.abs(x[a] - extent[a]), `#${i} frame ${k} extent ${a}`).toBeLessThan(2e-3);
                expect(WORK.cullListed(c, x), `#${i} frame ${k} listed`).toBe(listed);
                if (k1.culled) expect(listed, `#${i} frame ${k} culled while listed`).toBe(false);
                else expect(k1.seen, `#${i} frame ${k} seen`).toBe(listed);
                checked++;
            }
        });
        expect(checked).toBe(14 * 11);
    }, 60_000);

    it("culls center and glow from the end of frame 1 until their box is listed, the rays and circle two frames longer, each caught up on its uncull frame in the pre-roll's steps with no time lost", async () => {
        const back: Record<number, number> = { 1: 5 - LEAD, 7: 5 - LEAD, 2: 7 - LEAD, 8: 7 - LEAD, 13: 7 - LEAD, 14: 7 - LEAD, 17: 7 - LEAD };
        const times = new Map<number, number[]>();
        const culled = new Map<number, boolean[]>();
        await onStage(nearl.doc, "avg_nearl_trail", 9, (_k, by) => {
            for (const i of Object.keys(back).map(Number)) {
                const e = by.get(i) as AnyE;
                (times.get(i) ?? times.set(i, []).get(i))?.push(e.time);
                (culled.get(i) ?? culled.set(i, []).get(i))?.push(clockOf(e).culled);
            }
        });
        for (const [key, u] of Object.entries(back)) {
            const i = Number(key);
            const t = times.get(i) as number[];
            const c = culled.get(i) as boolean[];
            expect(c.map((v, k) => (v ? k + 1 : 0)).filter(Boolean), `#${i} culled frames`).toEqual(Array.from({ length: u - 1 }, (_, k) => k + 1));
            for (let k = 2; k < u; k++) expect(t[k - 1], `#${i} frame ${k} frozen`).toBe(t[0]);
            const warm = WORK.storyWarmSteps(f((u - 1) * SIM_STEP), nearl.doc.systems[i].duration, 1);
            expect(warm.steps.length, `#${i} catch-up steps`).toBe(Math.floor(((u - 1) * SIM_STEP) / f(0.0333333) + 1e-9));
            expect(t[u - 1] - t[0], `#${i} catch-up at ${u}`).toBeCloseTo(
                warm.steps.reduce((s, h) => s + h, 0),
                6,
            );
            expect(t[u] - t[u - 1], `#${i} frame ${u + 1}`).toBeCloseTo(SIM_STEP + warm.left, 6);
            expect(t[u] - t[0], `#${i} no time lost by frame ${u + 1}`).toBeCloseTo(u * SIM_STEP, 6);
        }
    }, 60_000);

    it("steps every system the scene lists from its first frame exactly as without its culling block", async () => {
        const bare = JSON.parse(JSON.stringify(nearl.doc)) as { systems: AnyE[] };
        for (const s of bare.systems) s.culling = null;
        const seen = watched.filter((i) => nearl.listing[i].every(([listed]) => listed));
        expect(seen.length).toBe(7);
        const runs: number[][] = [];
        for (const doc of [nearl.doc, bare]) {
            const row: number[] = [];
            await onStage(doc, "avg_nearl_trail", 60, (_k, by) => {
                for (const i of seen) row.push((by.get(i) as AnyE).time, (by.get(i) as AnyE).liveCount());
            });
            runs.push(row);
        }
        expect(runs[0].length).toBe(7 * 60 * 2);
        expect(runs[0]).toEqual(runs[1]);
    }, 60_000);
});

describe("avg_042_glow_03 on the stage", () => {
    it("culls guangyun_small at the end of its first frame for good: its box stays right of the reference view", async () => {
        const g = FIX.glow03 as unknown as { doc: { systems: AnyE[] }; listing: Listing };
        const i = g.doc.systems.findIndex((s) => s.name === "guangyun_small");
        expect(g.listing.every(([listed]) => !listed)).toBe(true);
        let first = 0;
        await onStage(g.doc, "avg_042_glow_03", 12, (k, by) => {
            const e = by.get(i) as AnyE;
            if (k === 1) first = e.time;
            expect(clockOf(e).culled, `frame ${k}`).toBe(true);
            expect(e.time, `frame ${k}`).toBe(first);
        });
    }, 60_000);
});
