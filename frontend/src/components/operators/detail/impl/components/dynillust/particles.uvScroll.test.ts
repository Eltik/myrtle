import { describe, expect, it, vi } from "vitest";
import type { IUvScroll } from "./particles";
import rows from "./particles.uvScroll.fixture.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];

const WORK = await import("./particles");

type Sys = Record<string, unknown>;
// biome-ignore lint/suspicious/noExplicitAny: runtime internals are read structurally
type AnyE = Record<string, any>;
type Row = (typeof rows.rows)[number];

const bits = (v: number): number => new Uint32Array(new Float32Array([v]).buffer)[0];
const SIM_STEP = 1 / 60;

const origin = (st: number[], more: Sys = {}): Sys => ({
    kind: "origin",
    mainColorACtrl: 1,
    mainTex: 0,
    mainST: [1, 1, 0, 0],
    ramTex: null,
    ramST: [1, 1, 0, 0],
    disturbTex: 1,
    disturbST: st,
    weightTex: null,
    weightST: [1, 1, 0, 0],
    dissolveTex: null,
    dissolveST: [1, 1, 0, 0],
    mainColor: [1, 1, 1, 1],
    mainColorCurve: null,
    opacity: 1,
    borderWidth: 1,
    amount: 0,
    intensityU: 0.01,
    intensityV: -0.04,
    disturbInfluenceDissolveUV: 0,
    disturbInfluenceMainUV: 1,
    mainSpeed: [0, 0],
    uvRot: [0, 0, 0, 0],
    dissolveSpeed: [0, 0],
    disturbSpeed: [0, 0],
    vertexDisturbTex: null,
    vertexDisturbWeightTex: null,
    vertexDisturbIntensity: [0, 0, 0],
    vertexDisturbSpeed: [0, 0],
    ...more,
});
const system = (row: Pick<Row, "block" | "st">, extra: Sys = {}): Sys => ({
    blend: "normal",
    tex: 0,
    renderMode: "billboard",
    duration: 1,
    looping: true,
    maxParticles: 4,
    lifetime: { mode: "const", v: 5 },
    startSize: { mode: "const", v: 10 },
    startSpeed: { mode: "const", v: 0 },
    startColor: { mode: "color", r: 1, g: 1, b: 1, a: 1 },
    emission: { enabled: true, rate: { mode: "const", v: 0 }, bursts: [{ t: 0, count: 1 }] },
    pos: [0, 0],
    rot: 0,
    storyExact: true,
    storyNeeds: ["uvScroll"],
    ram: origin(row.st),
    uvScroll: row.block,
    ...extra,
});

async function loaded(systems: Sys[]): Promise<{ update: (dt: number) => void; emitters: AnyE[] }> {
    const data = {
        textureCount: 2,
        textures: ["0.png", "1.png"],
        textureWrap: [0, 0],
        textureSampler: [
            [1, 0, 0],
            [1, 0, 0],
        ],
        skeletonScale: 0.01,
        systems,
    };
    const w = window as unknown as { __PS_DEBUG?: boolean; __psRegs?: { emitters: AnyE[] }[] };
    w.__PS_DEBUG = true;
    w.__psRegs = [];
    vi.stubGlobal("fetch", async (u: string) => (String(u).endsWith(".json") ? new Response(JSON.stringify(data)) : new Response(new Blob([new Uint8Array([0])]))));
    vi.stubGlobal("createImageBitmap", async () => Object.assign(document.createElement("canvas"), { width: 4, height: 4 }));
    try {
        const got = await WORK.loadParticles("/x[particles].json", "/x[particles]/");
        if (!got) throw new Error("nothing loaded");
        return { update: (dt) => got.update(dt), emitters: w.__psRegs[0]?.emitters ?? [] };
    } finally {
        vi.unstubAllGlobals();
        w.__PS_DEBUG = false;
    }
}

const drawn = (e: AnyE): number[] => [...(e.shader.uniforms.uDisturbST as number[])];

describe("the story scroll behaviour on the disturb map", () => {
    it("the law alone gives the engine's offset frame for frame on every executed row, the wake's value on the first frame", () => {
        for (const row of rows.rows) {
            const block = row.block as IUvScroll;
            const at = WORK.uvScrollStart(block, row.st);
            row.dts.forEach((dt, k) => {
                WORK.uvScrollFrame(block, at, dt);
                expect([bits(at.z), bits(at.w)], `${row.name} frame ${k + 1}`).toEqual(row.zw[k]);
            });
        }
    });

    it("through the loader each stage frame writes the engine's offset into the disturb tiling and keeps its scale", async () => {
        for (const row of rows.rows) {
            const { update, emitters } = await loaded([system(row)]);
            const e = emitters[0];
            expect(e?.constructor.name, row.name).toBe("RamEmitter");
            row.dts.forEach((dt, k) => {
                update(dt);
                const st = drawn(e);
                expect(st.map(bits), `${row.name} frame ${k + 1}`).toEqual([bits(row.st[0]), bits(row.st[1]), ...row.zw[k]]);
            });
        }
    });

    it("at the stage's own step the first frame draws the material's offset and each later frame adds 2 dt speed once", async () => {
        const row = { block: { speed: [0.4, 0], fract: true, keep: true, stopAfter: null }, st: [1, 1.5, 0.25, 0.5] };
        const { update, emitters } = await loaded([system(row)]);
        const f = Math.fround;
        let z = f(0.25);
        for (let k = 1; k <= 200; k++) {
            update(SIM_STEP);
            if (k > 1) z = f(f(f(f(SIM_STEP) * f(0.4)) * 2) + z);
            z = f(z - Math.floor(z));
            expect(drawn(emitters[0]).map(bits), `frame ${k}`).toEqual([1, 1.5, z, 0.5].map(bits));
        }
        expect(z).toBeGreaterThan(0);
    });

    it("an operator system, or a story system without the block, keeps the material's tiling array untouched", async () => {
        const row = { block: { speed: [0.4, 0.2], fract: false, keep: true, stopAfter: null }, st: [1, 1, 0.25, 0.5] };
        for (const extra of [{ storyExact: false, storyNeeds: [] }, { uvScroll: null }, { uvScroll: undefined }]) {
            const { update, emitters } = await loaded([system(row, extra)]);
            const before = emitters[0].shader.uniforms.uDisturbST;
            for (let k = 0; k < 5; k++) update(SIM_STEP);
            expect(emitters[0].shader.uniforms.uDisturbST, JSON.stringify(extra)).toBe(before);
            expect(drawn(emitters[0])).toEqual([1, 1, 0.25, 0.5]);
        }
    });

    it("a tween that does not repeat stops once its elapsed time has passed the tween time, and a start of zero is used without keep", () => {
        const block = { speed: [0.5, -0.25] as [number, number], fract: false, keep: false, stopAfter: 0.04 };
        const at = WORK.uvScrollStart(block, [1, 1, 0.75, 0.75]);
        expect([at.z, at.w]).toEqual([0, 0]);
        const seen: number[] = [];
        for (let k = 0; k < 8; k++) {
            WORK.uvScrollFrame(block, at, SIM_STEP);
            seen.push(at.z);
        }
        const step = Math.fround(Math.fround(Math.fround(SIM_STEP) * 0.5) * 2);
        expect(seen.filter((v, i) => i > 0 && v !== seen[i - 1]).length).toBe(3);
        expect(seen[7]).toBe(Math.fround(Math.fround(Math.fround(step + 0) + step) + step));
    });

    it("lists the scroll as a feature the runtime draws", () => {
        expect(WORK.STORY_FEATURES).toContain("uvScroll");
        expect(WORK.STORY_FEATURES).not.toContain("uvScrollScript");
    });
});
