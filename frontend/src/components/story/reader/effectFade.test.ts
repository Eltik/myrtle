import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import type { AnimData } from "./effectAnim";
import MORE from "./effectFade.docs.fixture.json";
import FADE from "./effectFade.fixture.json";
import FIX from "./effectSwitch.fixture.json";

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

vi.mock("#/components/operators/detail/impl/components/dynillust/particles", async (real) => {
    const P = await real<typeof import("#/components/operators/detail/impl/components/dynillust/particles")>();
    return {
        ...P,
        loadParticles: async (...a: Parameters<typeof P.loadParticles>) => {
            const got = await P.loadParticles(...a);
            if (got) {
                const counted = Object.assign(got, { steps: 0 });
                const update = got.update.bind(got);
                got.update = ((dt: number, ...rest: unknown[]) => {
                    if (dt > 0) counted.steps += 1;
                    return (update as (...x: unknown[]) => unknown)(dt, ...rest);
                }) as typeof got.update;
            }
            return got;
        },
    };
});

const { EffectStage } = await import("./effectStage");
const { AnimPlayer } = await import("./effectAnim");

const f = Math.fround;

type Player = { stateName(i?: number): string; currentLength(i?: number): number; param(name: string): boolean };
type Inst = { ready?: boolean; rig?: { player: Player }; leaving: unknown; stranded: boolean; sets: { idx: number[]; live: { steps?: number } | null }[] };
type Live = { liveAt(inst: Inst): [number, { looping: boolean; duration: number }][] };
type Frame = { here: boolean; state: string; length: number; speed: number; looping: [number, boolean][]; steps: Map<number, number> };

/** A real effect on the stage, one 60 Hz tick per frame, hidden with a fade of `sec` seconds after frame `after`. Per frame, what is up. */
async function hidden(doc: unknown, stem: string, frames: number, after: number, sec: number): Promise<{ rows: Frame[]; atHide: number }> {
    const text = JSON.stringify(doc);
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:fade/${blobs.size}`;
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
    const rows: Frame[] = [];
    let atHide = Number.NaN;
    for (let k = 1; k <= frames; k++) {
        if (k === after + 1) {
            atHide = inst()?.rig?.player.currentLength() ?? Number.NaN;
            stage.sync([{ ...effect, gone: { sec } }]);
        }
        clocked.tick((k * 1000) / 60);
        const it = inst();
        const player = it?.rig?.player;
        rows.push({
            here: !!it,
            state: player?.stateName() ?? "",
            length: player?.currentLength() ?? Number.NaN,
            speed: (player as unknown as { speedMul?: number } | undefined)?.speedMul ?? Number.NaN,
            looping: it ? (stage as unknown as Live).liveAt(it).map(([i, s]) => [i, s.looping] as [number, boolean]) : [],
            steps: new Map((it?.sets ?? []).flatMap((x) => (x.live ? x.idx.map((i) => [i, x.live?.steps ?? 0] as [number, number]) : []))),
        });
        await new Promise((r) => setTimeout(r, 0));
    }
    stage.destroy();
    return { rows, atHide };
}

type Run = { hide: number; duration: number; new: { length: number; speed: number; left: number; destroy: number | null; lastDrawn: number | null }; old: { speed: number; destroy: number | null } };
const runs = FADE.runs as unknown as Record<string, Run[]>;
const docs = { ...FADE.docs, ...MORE } as unknown as Record<string, { systems: { looping: boolean; node?: number }[] }>;
const states = (stem: string) => (FADE.controllers as unknown as Record<string, AnimData>)[stem].animators[0].states.map((s) => s.name);

describe("the clock a fade-out hands an Animator", () => {
    it("is the current state's length as the client's AnimatorStateInfo gives it, on every fadeType 4 controller after 1, 30, 120 and 300 frames", () => {
        const controllers = FADE.controllers as unknown as Record<string, Pick<AnimData, "animators" | "clips">>;
        expect(Object.keys(controllers)).toHaveLength(41);
        expect(FADE.lengths).toHaveLength(164);
        for (const row of FADE.lengths) {
            const c = controllers[row.effect];
            const player = new AnimPlayer({ textures: [], textureWrap: [], nodes: [], meshes: [], clips: c.clips, animators: c.animators } as AnimData);
            for (let k = 0; k < row.frames; k++) player.advance(1 / 60);
            expect(player.stateTime().state, `${row.effect} ${row.frames}`).toBe(row.state);
            expect(player.currentLength(), `${row.effect} ${row.frames}`).toBe(row.length);
        }
    });

    it("takes a zero-length clip's state as one second long and an empty state as one second over its rate", () => {
        const clip = (length: number) => ({ name: "c", length, loop: true, tracks: [] });
        const player = (length: number | null, speed: number) =>
            new AnimPlayer({
                textures: [],
                textureWrap: [],
                nodes: [],
                meshes: [],
                clips: length === null ? [] : [clip(length)],
                animators: [{ node: 0, enabled: true, default: 0, params: [], any: [], states: [{ name: "s", clip: length === null ? null : 0, loop: true, speed, transitions: [] }] }],
            } as AnimData);
        const stepped = (p: InstanceType<typeof AnimPlayer>) => {
            p.advance(1 / 60);
            return p.currentLength();
        };
        expect(new AnimPlayer({ textures: [], textureWrap: [], nodes: [], meshes: [], clips: [clip(2)], animators: [] } as AnimData).currentLength()).toBe(0);
        expect(stepped(player(0, 1))).toBe(1);
        expect(stepped(player(null, 1))).toBe(1);
        expect(stepped(player(2.5, -2))).toBe(f(2.5 / 2));
        expect(stepped(player(2, 0))).toBe(Number.POSITIVE_INFINITY);
    });

    it("stores the speed the engine stores: over 0 kept, infinity included, anything else 0", () => {
        const p = new AnimPlayer({ textures: [], textureWrap: [], nodes: [], meshes: [], clips: [], animators: [] } as AnimData);
        const speed = () => (p as unknown as { speedMul: number }).speedMul;
        p.setSpeed(2.5333333);
        expect(speed()).toBe(f(2.5333333));
        p.setSpeed(Number.POSITIVE_INFINITY);
        expect(speed()).toBe(Number.POSITIVE_INFINITY);
        for (const v of [0, -1, Number.NaN, -0]) {
            p.setSpeed(v);
            expect(speed(), String(v)).toBe(0);
        }
        p.setSpeed(3);
        p.setBool("End", true);
        expect(speed()).toBe(3);
    });
});

describe("a fadeType 4 effect hidden on the stage", () => {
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

    for (const stem of ["avg_061_church_01", "avg_056_rainy_01"]) {
        const run = runs[stem][0];
        it(`${stem}: speed is its current state's length over the fade, it plays on emitting into destroy and is gone the second frame after`, async () => {
            expect([run.hide, run.duration]).toEqual([30, 1]);
            const { rows, atHide } = await hidden(docs[stem], stem, (run.new.lastDrawn ?? 0) + 3, run.hide, run.duration);
            const names = states(stem);
            expect(atHide).toBe(run.new.length);
            expect(rows[run.hide].speed).toBe(f(run.new.length / run.duration));
            expect(rows[run.new.left - 2].state).toBe(names[0]);
            expect(rows[run.new.left - 1].state).not.toBe(names[0]);
            expect(rows[(run.new.destroy ?? 0) - 2].state).not.toBe("destroy");
            expect(rows[(run.new.destroy ?? 0) - 1].state).toBe("destroy");
            const last = run.new.lastDrawn ?? 0;
            for (let k = 1; k <= last; k++) expect(rows[k - 1].here, `frame ${k}`).toBe(true);
            expect(rows[last].here, `frame ${last + 1}`).toBe(false);
            const kept = (r: Frame) => r.looping.length > 0 && r.looping.every(([i, on]) => on === docs[stem].systems[i].looping);
            expect(kept(rows[run.hide + 5])).toBe(true);
            expect(kept(rows[last - 1])).toBe(true);
        }, 120_000);
    }

    it("avg_v068_dissolve_01: its zero-length loop clip counts one second, so the fade runs at 1 over the duration and leaves the loop when the engine does", async () => {
        const run = runs.avg_v068_dissolve_01[0];
        expect(run.new.length).toBe(1);
        expect(run.old.speed).toBe(f(4.833333492279053));
        const { rows, atHide } = await hidden(MORE.avg_v068_dissolve_01, "avg_v068_dissolve_01", run.new.left + 3, run.hide, run.duration);
        expect(atHide).toBe(1);
        expect(rows[run.hide].speed).toBe(f(1 / run.duration));
        const loop = states("avg_v068_dissolve_01")[0];
        expect(rows[run.new.left - 2].state).toBe(loop);
        expect(rows[run.new.left - 1].state).not.toBe(loop);
        expect(rows[run.new.left + 2].here).toBe(true);
    }, 120_000);

    it("avg_slbell_glow_01, whose controller has `end` and no `End`: no bool lands, the speed is still set, and the hide never takes it down", async () => {
        const doc = FIX.slbell.doc as { effect: { fadeType: number } };
        expect(doc.effect.fadeType).toBe(4);
        const { rows, atHide } = await hidden(doc, "avg_slbell_glow_01", 700, 20, 1);
        expect(atHide).toBeGreaterThan(0);
        expect(rows[20].speed).toBe(f(atHide / 1));
        expect(rows.every((r) => r.here)).toBe(true);
        expect(rows.at(-1)?.state).not.toBe("destroy");
    }, 240_000);

    it("avg_056_wlfmster_01: the systems switched back on the frame after destroy is entered are played and stepped that frame, drawn, then gone with the item", async () => {
        const run = runs.avg_056_wlfmster_01[0];
        const destroy = run.new.destroy ?? 0;
        const doc = MORE.avg_056_wlfmster_01 as { systems: { node?: number }[]; anim: { nodes: { parent?: number | null }[] } };
        const under = (n: number | undefined): boolean => n !== undefined && (n === 4 || under(doc.anim.nodes[n]?.parent ?? undefined));
        const back = doc.systems.flatMap((s, i) => (under(s.node) ? [i] : []));
        expect(back).toEqual([0, 2, 3]);
        const { rows } = await hidden(doc, "avg_056_wlfmster_01", destroy + 3, run.hide, run.duration);
        expect(rows[destroy - 1].state).toBe("destroy");
        for (const sys of back) {
            expect(rows[destroy - 1].steps.has(sys), `system ${sys} at ${destroy}`).toBe(false);
            expect(rows[destroy].steps.get(sys), `system ${sys} at ${destroy + 1}`).toBe(1);
        }
        expect(rows[destroy].here).toBe(true);
        expect(rows[destroy + 1].here).toBe(false);
    }, 120_000);
});
