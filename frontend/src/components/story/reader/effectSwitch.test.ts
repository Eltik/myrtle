import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import RESTART from "./effectRestart.fixture.json";
import FIX from "./effectSwitch.fixture.json";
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
const { mixTracks, switchOn } = await import("./effectAnim");

const f = Math.fround;
const word = (bits: number): number => new Float32Array(new Uint32Array([bits]).buffer)[0];

type Inst = { ready?: boolean; rig?: { player: { setBool(name: string, value: boolean): void } }; sets: { idx: number[]; live: { steps?: number } | null }[] };
type Live = { liveAt(inst: Inst): [number, unknown][] };

/** A real effect on the stage, one 60 Hz tick per frame; `flag` is set before frame `end`. Per frame, the systems drawn. */
async function drawn(doc: unknown, stem: string, frames: number, flag?: { name: string; end: number }): Promise<Set<number>[]> {
    return (await staged(doc, stem, frames, flag)).drawn;
}

/** Per frame, the systems drawn and, for each gated system drawn, how many frame steps its copy has taken. */
async function staged(doc: unknown, stem: string, frames: number, flag?: { name: string; end: number }): Promise<{ drawn: Set<number>[]; steps: Map<number, number>[] }> {
    const text = JSON.stringify(doc);
    const blobs = new Map<string, Blob>();
    Object.assign(URL, {
        createObjectURL: (b: Blob) => {
            const u = `blob:switch/${blobs.size}`;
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
    const out: Set<number>[] = [];
    const steps: Map<number, number>[] = [];
    for (let k = 1; k <= frames; k++) {
        if (flag && k === flag.end) inst()?.rig?.player.setBool(flag.name, true);
        clocked.tick((k * 1000) / 60);
        const it = inst();
        out.push(new Set(it ? (stage as unknown as Live).liveAt(it).map(([i]) => i) : []));
        steps.push(new Map((it?.sets ?? []).flatMap((s) => (s.live ? s.idx.map((i) => [i, s.live?.steps ?? 0] as [number, number]) : []))));
        await new Promise((r) => setTimeout(r, 0));
    }
    stage.destroy();
    return { drawn: out, steps };
}

describe("a clip's switch as the client writes it", () => {
    it("turns a node on only outside +-0.001, as the engine's SetActive takes the float list's value (NaN off, infinities on)", () => {
        expect(FIX.writes).toHaveLength(66);
        for (const [bits, , , after] of FIX.writes) expect(switchOn(word(bits)), bits.toString(16)).toBe(after === 1);
        expect(switchOn(f(0.001))).toBe(false);
        expect(switchOn(-f(0.001))).toBe(false);
        expect(switchOn(f(0.0011))).toBe(true);
        expect(switchOn(-0.5)).toBe(true);
    });

    it("writes a renderer's enabled byte by the same edge", () => {
        expect(FIX.enabled).toHaveLength(44);
        for (const [bits, , after] of FIX.enabled) expect(switchOn(word(bits)), bits.toString(16)).toBe(after === 1);
    });

    const clip = (v: number) => ({ name: "c", length: 1, loop: false, tracks: [{ node: 0, prop: "active" as const, keys: [[[0, v]] as [number, number][]], segs: [[[0, 0, 0, 0, v]]] }] });

    it("mixes a switch through a fade as a weighted sum: on until the leaving side's weight is 0.001 or less", () => {
        const at = (p: number) => {
            const got = mixTracks(
                [
                    [clip(1), 0, f(1 - p)],
                    [clip(0), 0, p],
                ],
                () => [0],
            );
            return got[0].v[0];
        };
        expect(at(f(0.5))).toBe(0.5);
        expect(switchOn(at(f(0.9)))).toBe(true);
        expect(switchOn(at(f(0.998)))).toBe(true);
        expect(switchOn(at(f(0.999)))).toBe(false);
        expect(at(f(0.25))).toBe(f(0.75));
    });

    it("reads a switch track that has keys and no stored segments stepped, holding each key until the next", () => {
        const keyed = {
            name: "k",
            length: 1,
            loop: false,
            tracks: [
                {
                    node: 0,
                    prop: "active" as const,
                    keys: [
                        [
                            [0, 1],
                            [1, 0],
                        ] as [number, number][],
                    ],
                },
            ],
        };
        const at = (t: number) => mixTracks([[keyed, t, 1]], () => [0])[0].v[0];
        expect(at(0.5)).toBe(1);
        expect(at(f(0.9995))).toBe(1);
        expect(switchOn(at(f(0.9995)))).toBe(true);
        expect(at(1)).toBe(0);
    });

    it("fills a side with no curve for the switch with the node's rest value", () => {
        const lone = (w: number, rest: number) => mixTracks([[clip(0), 0, w]], () => [rest])[0].v[0];
        expect(lone(f(0.4), 1)).toBe(f(f(1 - f(0.4)) * 1));
        expect(switchOn(lone(f(0.4), 1))).toBe(true);
        expect(switchOn(lone(f(0.9995), 1))).toBe(false);
        expect(lone(f(0.4), 0)).toBe(0);
        expect(mixTracks([[clip(-0.5), 0, 1]], () => [1])[0].v[0]).toBe(-0.5);
    });
});

describe("the two real effects whose switches fade, on the stage", () => {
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

    it("keeps avg_nearl_trail's two ray systems drawn while their nodes' 1 to 0 ramp stays over 0.001, off from the frame the 0 key is read", async () => {
        const got = await drawn(NEARL.doc, "avg_nearl_trail", NEARL.frames);
        for (const node of Object.values(NEARL.nodes)) {
            expect(node.off).toBe(200);
            expect(node.readerOff).toBe(1);
            for (const sys of node.systems) for (let k = 1; k <= NEARL.frames; k++) expect(got[k - 1].has(sys), `system ${sys} frame ${k}`).toBe(k < node.off);
        }
    }, 120_000);

    for (const run of FIX.slbell.runs)
        it(`law on a synthetic trigger (no story sets this controller's \`end\`): keeps avg_slbell_glow_01's node 4 systems drawn through its fade to the end clip until the leaving weight is 0.001, end set at frame ${run.end}`, async () => {
            const got = await drawn(FIX.slbell.doc, "avg_slbell_glow_01", run.frames, { name: "end", end: run.end });
            expect(FIX.slbell.systems).toHaveLength(8);
            expect(run.off - run.readerOff).toBe(34);
            for (const sys of FIX.slbell.systems) for (let k = 1; k <= run.frames; k++) expect(got[k - 1].has(sys), `system ${sys} frame ${k}`).toBe(k >= run.on && k < run.off);
            for (const sys of FIX.slbell.never)
                expect(
                    got.some((g) => g.has(sys)),
                    `system ${sys}`,
                ).toBe(false);
        }, 120_000);

    type Trigger = { stem: string; doc: unknown; frames: number; node: string; sys: number; off: number; on: number };
    const law = RESTART.law as unknown as Record<string, { edges: Record<string, [number, boolean][]>; systems: Record<string, number[]> }>;
    const trigger = (stem: string, doc: unknown, node: string): Trigger => {
        const edges = law[stem].edges[node];
        const off = edges.find(([, on]) => !on)?.[0] ?? 0;
        const on = edges.find(([k, v]) => v && k > off)?.[0] ?? 0;
        return { stem, doc, frames: on + 12, node, sys: law[stem].systems[node][0], off, on };
    };
    const triggers = [trigger("avg_nearl_trail", NEARL.doc, "19"), trigger("avg_nearl_trail", NEARL.doc, "15"), trigger("avg_nearl_trail", NEARL.doc, "21"), trigger("avg_072_speech", RESTART.speech, "3")];

    it("finds the four restart triggers where the law puts them", () => {
        expect(triggers.map((t) => [t.stem, t.sys, t.off, t.on])).toEqual([
            ["avg_nearl_trail", 1, 23, 182],
            ["avg_nearl_trail", 7, 23, 182],
            ["avg_nearl_trail", 9, 1, 184],
            ["avg_072_speech", 7, 1, 31],
        ]);
    });

    for (const t of triggers)
        it(`plays ${t.stem}'s system ${t.sys} again on the frame its node ${t.node} switches back on and steps it that frame, then once a frame`, async () => {
            const got = await staged(t.doc, t.stem, t.frames);
            expect(got.drawn[t.off - 1].has(t.sys), `frame ${t.off}`).toBe(false);
            expect(got.drawn[t.on - 2].has(t.sys), `frame ${t.on - 1}`).toBe(false);
            for (let k = t.on; k <= t.frames; k++) {
                expect(got.drawn[k - 1].has(t.sys), `frame ${k}`).toBe(true);
                expect(got.steps[k - 1].get(t.sys), `steps at frame ${k}`).toBe(k - t.on + 1);
            }
        }, 120_000);
});
