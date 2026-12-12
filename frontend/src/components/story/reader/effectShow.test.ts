import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type BgEffect, fadeInPlan, fadeOutPlan } from "#/lib/story/bgeffect";
import type { AnimData } from "./effectAnim";
import FADE from "./effectFade.fixture.json";
import SHOW from "./effectShow.fixture.json";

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
const { AnimPlayer } = await import("./effectAnim");

const f = Math.fround;

type Player = { stateName(i?: number): string; currentLength(i?: number): number; stateTime(i?: number): { state: number; time: number } };
type Inst = { ready?: boolean; rig?: { player: Player } };
type Frame = { here: boolean; state: string; time: number; length: number; speed: number };
type Run = (typeof SHOW.runs)[number];

const docs = { ...SHOW.docs, ...FADE.docs } as unknown as Record<string, { effect: { fadeType: number } }>;
const run = (stem: string): Run => SHOW.runs.find((r) => r.stem === stem) as Run;
const engineTime = (r: Run, k: number) => r.times.find((t) => t.k === k)?.t;
const speedOf = (p: Player | undefined) => (p as unknown as { speedMul?: number } | undefined)?.speedMul ?? Number.NaN;

/** A real effect shown on the stage with `fadeIn` (live, or rebuilt as a replay `elapsed` seconds after it landed), one 60 Hz tick per frame, hidden with `sec` after frame `after`, its context lost and restored before frame `restore`. */
async function staged(stem: string, o: { fadeIn: number; frames: number; after?: number; sec?: number; elapsed?: number; restore?: number }): Promise<{ rows: Frame[]; atShow: number; atHide: number }> {
    const text = JSON.stringify(docs[stem]);
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:show/${blobs.size}`;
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
    const replay = o.elapsed === undefined ? {} : { held: true, elapsed: o.elapsed };
    const effect: BgEffect = { name: `$eb_${stem}`, url: `/spine/avg/effects/background/${stem}/${stem}[particles].json`, stem, layer: 1, x: 0, y: 0, seq: 1, fadeIn: o.fadeIn, fadeShown: true, ...replay };
    stage.sync([effect]);
    const inst = () => (stage as unknown as { instances: Map<number, Inst> }).instances.get(1);
    for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
    const atShow = speedOf(inst()?.rig?.player);
    const clocked = stage as unknown as { last: number; tick(now: number): void };
    clocked.last = 0;
    const rows: Frame[] = [];
    let atHide = Number.NaN;
    for (let k = 1; k <= o.frames; k++) {
        if (o.after !== undefined && k === o.after + 1) {
            atHide = inst()?.rig?.player.currentLength() ?? Number.NaN;
            stage.sync([{ ...effect, held: undefined, elapsed: undefined, gone: { sec: o.sec ?? 0 } }]);
        }
        if (k === o.restore) {
            const lost = stage as unknown as { lost: boolean; onContextRestored(): void };
            lost.lost = true;
            lost.onContextRestored();
            for (let i = 0; i < 400 && !inst()?.ready; i++) await new Promise((r) => setTimeout(r, 0));
        }
        clocked.tick((k * 1000) / 60);
        const p = inst()?.rig?.player;
        rows.push({ here: !!inst(), state: p?.stateName() ?? "", time: p?.stateTime().time ?? Number.NaN, length: p?.currentLength() ?? Number.NaN, speed: speedOf(p) });
        await new Promise((r) => setTimeout(r, 0));
    }
    stage.destroy();
    return { rows, atShow, atHide };
}

describe("AnimatorStateInfo.length before the controller's first update", () => {
    it("is what the controller's creation evaluates, at speed 1 and no time, on every fadeType 4 controller, not the zeroed memory", () => {
        const controllers = FADE.controllers as unknown as Record<string, Pick<AnimData, "animators" | "clips">>;
        expect(SHOW.lengths).toHaveLength(41);
        for (const row of SHOW.lengths) {
            const c = controllers[row.effect];
            const player = new AnimPlayer({ textures: [], textureWrap: [], nodes: [], meshes: [], clips: c.clips, animators: c.animators } as AnimData);
            expect(row.unevaluated, row.effect).toBe(0);
            expect(player.currentLength(), row.effect).toBe(row.length);
        }
        expect(SHOW.lengths.find((r) => r.effect === "avg_v068_flower_01")?.length).toBe(1);
        expect(SHOW.lengths.find((r) => r.effect === "avg_061_church_01")?.length).toBe(f(2.5333333));
    });

    it("gates a fade on MathUtil.GT's single-precision epsilon, the same for the fade-in and the hide", () => {
        const eps = f(1e-5);
        const above = eps + 2 ** -40;
        expect(f(above)).toBeGreaterThan(eps);
        for (const sec of [eps, 1e-5, 9e-6, 0, -1, Number.NaN]) {
            expect(fadeInPlan(4, sec).kind, String(sec)).toBe("none");
            expect(fadeOutPlan(4, { sec }, true).kind, String(sec)).toBe("cut");
            expect(fadeOutPlan(3, { sec }, true).kind, String(sec)).toBe("cut");
        }
        expect(fadeInPlan(4, f(above))).toEqual({ kind: "animator", sec: f(above) });
        expect(fadeOutPlan(4, { sec: f(above) }, true)).toEqual({ kind: "liveOut", animator: true, sec: f(above) });
        expect(fadeInPlan(4, 1.00001e-5).kind).toBe("animator");
        expect(f(1.0000000001e-5)).toBe(eps);
        expect(fadeInPlan(4, 1.0000000001e-5).kind).toBe("none");
        expect(fadeOutPlan(4, { sec: 1.0000000001e-5 }, true).kind).toBe("cut");
    });
});

describe("a fadeType 4 effect shown with a fade-in on the stage", () => {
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

    it("avg_v068_flower_01 shown over 4 s and hidden over 5 s: speed 0.25 at the show, kept past the fade-in, the hide reads 4 and sets 0.8, gone 3.1 s into the 5 s fade as the engine's destroy", async () => {
        const r = run("avg_v068_flower_01");
        expect([r.fadeIn, r.hide, r.sec, r.showSpeed, r.hideLength, r.hideSpeed]).toEqual([4, 120, 5, 0.25, 4, f(0.8)]);
        expect(docs.avg_v068_flower_01.effect.fadeType).toBe(4);
        const { rows, atShow, atHide } = await staged("avg_v068_flower_01", { fadeIn: 4, frames: (r.lastDrawn ?? 0) + 2, after: r.hide, sec: r.sec });
        expect(atShow).toBe(r.showSpeed);
        for (const k of [1, 2, 6, 30, 118, 120, 121, 123]) expect(rows[k - 1].time, `frame ${k}`).toBe(engineTime(r, k));
        expect(rows[r.hide - 1].speed).toBe(0.25);
        expect(atHide).toBe(r.hideLength);
        expect(rows[r.hide].speed).toBe(r.hideSpeed);
        expect(rows[(r.left ?? 0) - 2].state).toBe("AVG_V068_flower_01");
        expect(rows[(r.left ?? 0) - 1].state).not.toBe("AVG_V068_flower_01");
        expect(rows[(r.destroy ?? 0) - 2].state).not.toBe("destroy");
        expect(rows[(r.destroy ?? 0) - 1].state).toBe("destroy");
        expect(rows[(r.lastDrawn ?? 0) - 1].here).toBe(true);
        expect(rows[r.lastDrawn ?? 0].here).toBe(false);
    }, 240_000);

    it("avg_064_fireup_01 shown over 0.1 s runs at speed 10 frame by frame as the engine does, and the speed is not restored once the fade-in is over", async () => {
        const r = run("avg_064_fireup_01");
        const { rows, atShow } = await staged("avg_064_fireup_01", { fadeIn: 0.1, frames: 30 });
        expect(atShow).toBe(10);
        for (const k of [1, 2, 3, 6, 30]) expect(rows[k - 1].time, `frame ${k}`).toBe(engineTime(r, k));
        expect(rows.every((x) => x.speed === 10)).toBe(true);
    }, 120_000);

    it("avg_064_fireup_01 rebuilt as a replay three frames into its fade-in and again after it has the client's speed and controller time", async () => {
        const r = run("avg_064_fireup_01");
        const mid = await staged("avg_064_fireup_01", { fadeIn: 0.1, frames: 3, elapsed: 3 / 60 });
        expect(mid.atShow).toBe(10);
        expect(mid.rows.map((x) => x.time)).toEqual([4, 5, 6].map((k) => engineTime(r, k)));
        const after = await staged("avg_064_fireup_01", { fadeIn: 0.1, frames: 1, elapsed: 29 / 60 });
        expect(after.atShow).toBe(10);
        expect(after.rows[0].time).toBe(engineTime(r, 30));
        expect(after.rows[0].speed).toBe(10);
    }, 120_000);

    it("avg_061_church_01 shown over 0.3 s divides its length by the single-precision fade: 8.4444437, not 8.4444447", async () => {
        const { atShow } = await staged("avg_061_church_01", { fadeIn: 0.3, frames: 1 });
        expect(atShow).toBe(f(f(2.5333333) / f(0.3)));
        expect(atShow).not.toBe(f(f(2.5333333) / 0.3));
    }, 120_000);

    it("avg_064_fireup_01 whose context is lost and restored inside its fade-in keeps speed 10: the show sets the speed once per item", async () => {
        const { rows } = await staged("avg_064_fireup_01", { fadeIn: 0.1, frames: 4, restore: 3 });
        expect(rows.map((x) => x.speed)).toEqual([10, 10, 10, 10]);
    }, 120_000);

    it("avg_061_church_01, a normal clip, shown over 2 s: speed its clip length over the fade, frames and the later hide as the engine's", async () => {
        const r = run("avg_061_church_01");
        expect([r.showLength, r.showSpeed]).toEqual([f(2.5333333), f(f(2.5333333) / 2)]);
        const { rows, atShow, atHide } = await staged("avg_061_church_01", { fadeIn: 2, frames: (r.lastDrawn ?? 0) + 2, after: r.hide, sec: r.sec });
        expect(atShow).toBe(r.showSpeed);
        for (const k of [1, 6, 30, 58, 60, 61, 63]) expect(rows[k - 1].time, `frame ${k}`).toBe(engineTime(r, k));
        expect(atHide).toBe(r.hideLength);
        expect(rows[r.hide].speed).toBe(r.hideSpeed);
        expect(rows[(r.destroy ?? 0) - 1].state).toBe("destroy");
        expect(rows[(r.lastDrawn ?? 0) - 1].here).toBe(true);
        expect(rows[r.lastDrawn ?? 0].here).toBe(false);
    }, 240_000);
});
