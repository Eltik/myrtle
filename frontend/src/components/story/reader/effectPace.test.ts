import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import PACE from "./effectPace.fixture.json";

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

const { EffectStage } = await import("./effectStage");
const wf = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];

function seeded(seed: number): () => number {
    let s = seed >>> 0;
    return () => {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

type Emitter = { spawn: () => unknown; born: number; data: { name: string; simSpeed?: number; emitLaw?: boolean } };
type Inst = { ready?: boolean; rig?: { player: { setBool(name: string, value: boolean): void } } };

/** The rain effect played on the stage with its clip: per system, each frame's newborn step words and the speed its data holds after the frame. */
async function play(frames: number, end: number) {
    const text = JSON.stringify(PACE.doc);
    vi.spyOn(Math, "random").mockImplementation(seeded(150));
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(text) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 1, height: 1 }));
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: Emitter[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    const stage = new EffectStage(document.createElement("div"), { resolveUrl: (p) => p, reducedMotion: false });
    const effect: BgEffect = { name: "$eb_rain", url: "/spine/avg/effects/background/avg_v068_rain_01/avg_v068_rain_01[particles].json", stem: "avg_v068_rain_01", layer: 1, x: 0, y: 0, seq: 1, fadeIn: 0 };
    stage.sync([effect]);
    const inst = () => (stage as unknown as { instances: Map<number, Inst> }).instances.get(1);
    for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
    w.__PS_DEBUG = false;
    const ems = (w.__psRegs ?? []).flatMap((r) => r.emitters);
    const out = new Map(ems.map((e) => [e.data.name, { law: !!e.data.emitLaw, born: [] as string[], speed: [] as number[] }]));
    let frame = new Map<string, string[]>();
    for (const e of ems) {
        const spawn = e.spawn.bind(e);
        e.spawn = () => {
            frame.get(e.data.name)?.push(wf(e.born).toString(16).padStart(8, "0"));
            return spawn();
        };
    }
    const clocked = stage as unknown as { last: number; tick(now: number): void };
    clocked.last = 0;
    for (let f = 1; f <= frames; f++) {
        frame = new Map(ems.map((e) => [e.data.name, []]));
        if (end && f === end) inst()?.rig?.player.setBool("End", true);
        clocked.tick((f * 1000) / 60);
        for (const e of ems) {
            const row = out.get(e.data.name);
            row?.born.push((frame.get(e.data.name) ?? []).join(""));
            row?.speed.push(wf(e.data.simSpeed ?? 1));
        }
    }
    stage.destroy();
    return out;
}

describe("a clip that writes a counted system's simulation speed, on the stage", () => {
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
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    for (const run of PACE.runs)
        it(`gives the engine's births and newborn step words on every frame for the rain's six counted systems: ${run.frames} frames${run.end ? `, End set at frame ${run.end}` : ""}`, async () => {
            const got = await play(run.frames, run.end);
            const want = run.born as unknown as Record<string, [number, string][]>;
            expect([...got.keys()].sort()).toEqual(Object.keys(want).sort());
            let newborns = 0;
            for (const [name, rows] of Object.entries(want)) {
                const row = got.get(name);
                expect(row?.law, name).toBe(true);
                const at = new Map(rows.map(([i, words]) => [i, words]));
                for (let i = 0; i < run.frames; i++) expect(row?.born[i], `${name} frame ${i + 1}`).toBe(at.get(i) ?? "");
                newborns += rows.reduce((a, [, words]) => a + words.length / 8, 0);
                expect(new Set(row?.speed).size, name).toBeGreaterThan(30);
            }
            expect(newborns).toBeGreaterThan(900);
        }, 120_000);

    it("writes each frame the speed the engine's Animator samples from the clip, on the frames before the first transition", async () => {
        const got = await play(PACE.clip.length, 0);
        for (const [name, row] of got) for (let i = 0; i < PACE.clip.length; i++) expect(row.speed[i], `${name} frame ${i + 1}`).toBe(PACE.clip[i]);
    }, 120_000);
});
