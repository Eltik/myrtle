/** The forms of the engine's particle update the wide stage law runs, word for word against the engine rows the references were checked on: Velocity and Force over Lifetime on curves and under each simulation-space pair, gravity's three modifier states, the noise dispatcher in every strength, quality and amount form, the size step, Limit Velocity on two curves, and the composed pre-step and step of whole systems. The fixtures are an even sample of each kind of row. */
import { describe, expect, it } from "vitest";
import { curveFlag, forceCurve, gravityForm, inheritBirth, inverseWords, mmValue, moduleMatrix, noiseGeneral, noiseKernel1, noiseKernel2, noiseSizeFactor, type StageBasis, type StageLawWide, scrollSpeedAt, stageBasis, stageWideStep, velocityCurve, type WideNoise, wideWorld, wordsBasis } from "./stageLawModules";
import CHAIN from "./stageLawModules.chain.fixture.json";
import FORMS from "./stageLawModules.forms.fixture.json";
import { curveSlow, floatOf as fl, type LaneCurve, limitParticle, moduleDraw, NOISE_POSITION_DRAW, noiseOffsets, noiseScroll, wordOf } from "./uiLaneModules";

const f = Math.fround;
const words = (v: readonly number[]): number[] => v.map(wordOf);
const floats = (v: readonly number[]): number[] => v.map(fl);
type State = Record<string, number[]>;
const basisOf = (st: State): StageBasis => ({ l2w: floats(st["0x3c"] ?? st["60"]), w2l: floats(st["0xcc"] ?? st["204"]), scale: floats(st["0x154"] ?? st["340"]) });

interface Axes {
    axes: LaneCurve[];
    dt: number;
    seed: number;
    pct: number;
}
interface Form1 extends Axes {
    anim_before: number[];
    anim_after: number[];
}
interface Form2 extends Axes {
    vel_before: number[];
    vel_after: number[];
}
type Form3 = Axes & { module: string; system_world: boolean; module_world: boolean; state: State; anim_before?: number[]; anim_after?: number[]; vel_before?: number[]; vel_after?: number[] };
interface Form7 {
    modifier: LaneCurve;
    system_world: boolean;
    state: State;
    clock: number;
    duration: number;
    dt: number;
    seed: number;
    vel_before: number[];
    vel_after: number[];
}
interface Form8 {
    magnitude: LaneCurve;
    dampen: number;
    dt: number;
    v: number[];
    a: number[];
    pct: number;
    seed: number;
    v_after: number[];
}
interface Form12 {
    amount: number;
    size3d: number;
    flag: number;
    inputs: Record<string, number>;
    size_after: number[];
}
interface FormN {
    noise: { freq: number; damping: boolean; octaves: number; scale: number; mul: number; quality: number; separate: boolean; strength: LaneCurve; strengthY: LaneCurve; strengthZ: LaneCurve; scroll: LaneCurve; posAmount: LaneCurve; rotAmount: [string, number] };
    ro_seed: number;
    flag: number;
    dt: number;
    clock: number;
    duration: number;
    scroll_before: number;
    scroll_after: number;
    seed: number;
    pct: number;
    pos: number[];
    anim_before: number[];
    rot_before: number;
    size_byte: boolean;
    lanes_after: Record<string, number>;
}
type ChainRow = [string, boolean, number, number, number, number, number, number, number, number, number[], number[], number[], number, number[], number[], number[], number];

function count<T>(name: string, rows: readonly T[], same: (r: T) => boolean, min: number): void {
    it(`${name}: ${rows.length} rows word for word`, () => {
        let equal = 0;
        for (const r of rows) if (same(r)) equal++;
        expect(rows.length).toBeGreaterThanOrEqual(min);
        expect(equal).toBe(rows.length);
    });
}
const rowsOf = <T>(rows: unknown): T[] => rows as T[];

describe("Velocity and Force over Lifetime on curves", () => {
    count("velocity, axes in curve states, the evaluator chosen for the module", rowsOf<Form1>(FORMS.form1), (r) => words(velocityCurve(floats(r.anim_before), r.seed, fl(r.pct), r.axes)).join() === r.anim_after.join(), 20);
    count("force writes the velocity from dt times its value", rowsOf<Form2>(FORMS.form2), (r) => words(forceCurve(floats(r.vel_before), r.seed, fl(r.pct), fl(r.dt), r.axes)).join() === r.vel_after.join(), 20);
    count(
        "the module matrix in every simulation-space pair",
        rowsOf<Form3>(FORMS.form3),
        (r) => {
            const m = moduleMatrix(r.system_world, r.module_world, basisOf(r.state));
            if (r.module === "velocity") return words(velocityCurve(floats(r.anim_before ?? []), r.seed, fl(r.pct), r.axes, m)).join() === r.anim_after?.join();
            return words(forceCurve(floats(r.vel_before ?? []), r.seed, fl(r.pct), fl(r.dt), r.axes, m)).join() === r.vel_after?.join();
        },
        60,
    );

    it("reads the optimised flag per curve and takes the polynomial form only where the caller says so", () => {
        const flat: LaneCurve = ["curve", 1, [[0, 0.5, 0, 0]]];
        const four: LaneCurve = [
            "curve",
            2,
            [
                [0, 0, 0, 0],
                [0.3, 1, 0, 0],
                [0.6, 0, 0, 0],
                [1, 1, 0, 0],
            ],
        ];
        expect(curveFlag(flat)).toBe(true);
        expect(curveFlag(four)).toBe(false);
        expect(curveFlag(["const", 1])).toBe(false);
        expect(curveFlag(["twocurves", 1, flat[2], four[2]])).toBe(false);
        expect(mmValue(four, 0.45, 0, false)).toBe(f(curveSlow(four[2], 0.45) * 2));
        expect(mmValue(flat, 0.45, 0, true)).toBe(0.5);
    });
});

describe("gravity", () => {
    count("constant, curve and two-constant modifiers in a Local and a World system", rowsOf<Form7>(FORMS.form7), (r) => words(gravityForm(floats(r.vel_before), r.seed, fl(r.dt), r.modifier, fl(r.clock), fl(r.duration), r.system_world, basisOf(r.state))).join() === r.vel_after.join(), 60);

    it("refuses a modifier on two curves, which no engine row ran", () => {
        const w2l = stageBasis([100, 0, 0, 0, 100, 0, 0, 0, 100]);
        expect(() => gravityForm([0, 0, 0], 1, 0.01, ["twocurves", 1, [[0, 1, 0, 0]], [[0, 0, 0, 0]]], 0, 1, false, w2l)).toThrow();
    });
});

describe("the noise dispatcher", () => {
    const wide = (n: FormN["noise"]): WideNoise => ({
        frequency: n.freq,
        damping: n.damping,
        octaves: n.octaves,
        octaveScale: n.scale,
        octaveMultiplier: n.mul,
        quality: n.quality,
        separate: n.separate,
        strength: n.strength,
        strengthY: n.strengthY,
        strengthZ: n.strengthZ,
        scrollSpeed: n.scroll,
        positionAmount: n.posAmount,
        rotation: n.rotAmount[1],
        size: null,
    });
    count(
        "every strength form, quality, damping state and amount: the scroll, the animated velocity, the rotation and the size push",
        rowsOf<FormN>(FORMS.formN),
        (r) => {
            const n = wide(r.noise);
            const scroll = r.flag & 1 ? noiseScroll(fl(r.scroll_before), fl(r.dt), scrollSpeedAt(n.scrollSpeed, fl(r.clock), fl(r.duration))) : fl(r.scroll_before);
            const out = noiseGeneral(n, floats(r.pos), floats(r.anim_before), r.seed, fl(r.pct), noiseOffsets(r.ro_seed), scroll, fl(r.dt));
            const want: Record<string, number> = { "0xc0": wordOf(out.anim[0]), "0xe0": wordOf(out.anim[1]), "0x100": wordOf(out.anim[2]) };
            if (out.rotation !== null) want["0x220"] = wordOf(f(out.rotation + f(fl(r.rot_before))));
            if (r.size_byte) for (let k = 0; k < 3; k++) want[`0x${(0x460 + 0x20 * k).toString(16)}`] = wordOf(out.push[k]);
            const keys = Object.keys(want).sort();
            return wordOf(scroll) === r.scroll_after && keys.join() === Object.keys(r.lanes_after).sort().join() && keys.every((k) => want[k] === r.lanes_after[k]);
        },
        200,
    );

    it("draws a two-constant or two-curve position amount from its own draw", () => {
        const base: WideNoise = { frequency: 0.7, damping: true, octaves: 1, octaveScale: 2, octaveMultiplier: 0.5, quality: 2, separate: false, strength: ["const", 1], strengthY: ["const", 0], strengthZ: ["const", 0], scrollSpeed: ["const", 0], positionAmount: ["const", 1], rotation: 0, size: null };
        const [pos, off] = [[0.25, -0.5, 0.75], noiseOffsets(3)];
        const one = noiseGeneral(base, pos, [0, 0, 0], 77, 10, off, 0, 0.01);
        const pa = f(0.5 + f(moduleDraw(77, NOISE_POSITION_DRAW) * f(1.5 - 0.5)));
        const two = noiseGeneral({ ...base, positionAmount: ["two", 0.5, 1.5] }, pos, [0, 0, 0], 77, 10, off, 0, 0.01);
        expect(words(two.anim)).toEqual(one.push.map((q) => wordOf(f(f(pa) * q) + 0)));
        expect(pa).not.toBe(1);
    });

    it("runs Medium and Low quality on their own kernels", () => {
        expect(noiseKernel2(0.5, 0.25, 1)).not.toEqual(noiseKernel2(0.25, 0.5, 1));
        expect(Number.isFinite(noiseKernel1(3.7, 0.4))).toBe(true);
    });

    count(
        "the size step multiplies the lane by one plus the push times half the amount, at least zero",
        rowsOf<Form12>(FORMS.form12),
        (r) => {
            const hex = (o: number): string => `0x${o.toString(16)}`;
            const want = [0, 1, 2].map((k) => {
                if (k > 0 && !r.size3d) return r.inputs[hex(0x300 + 0x20 * k)];
                const src = fl(r.flag & 1 ? r.inputs[hex(0x300 + 0x20 * k)] : r.inputs[hex(0x2a0 + 0x20 * k)]);
                return wordOf(f(src * noiseSizeFactor(fl(r.inputs[hex(0x460 + 0x20 * k)]), fl(r.amount))));
            });
            return want.join() === r.size_after.join();
        },
        20,
    );
});

describe("Limit Velocity on its magnitude path", () => {
    count("constant, two constants, curves and two curves", rowsOf<Form8>(FORMS.form8), (r) => words(limitParticle({ magnitude: r.magnitude, dampen: fl(r.dampen), drag: 0, byArea: false, bySpeed: false }, floats(r.v), floats(r.a), r.seed, fl(r.pct), fl(r.dt), 0)).join() === r.v_after.join(), 60);
});

interface Form9b {
    seed: number;
    multiplier: LaneCurve;
    ev: number[];
    vel_before: number[];
    vel_after: number[];
}

describe("Initial inherited velocity at birth", () => {
    count("the emitter's velocity word times one constant or two at the particle's own draw, added per axis", rowsOf<Form9b>(FORMS.form9b), (r) => words(inheritBirth(floats(r.vel_before), floats(r.ev), r.multiplier, r.seed)).join() === r.vel_after.join(), 100);
    it("refuses a multiplier on a curve, which no engine row ran", () => {
        expect(() => inheritBirth([0, 0, 0], [1, 1, 1], ["curve", 1, []], 3)).toThrow();
    });
});

describe("the composed pre-step and step of whole systems", () => {
    const systems = CHAIN.systems as unknown as Record<string, { law: { wide: StageLawWide }; state: State }>;
    it("moves every sampled engine row word for word: scroll, animated velocity, velocity, position and rotation", () => {
        let equal = 0;
        const worlds = new Set<boolean>();
        for (const [name, world, roSeed, dt, clock, duration, scroll0, scroll1, seed, pct, pos, vel, anim, rot0, anim1, vel1, pos1, rot1] of CHAIN.rows as unknown as ChainRow[]) {
            const w = systems[name].law.wide;
            expect(w.world).toBe(world);
            worlds.add(world);
            const k = wideWorld(w, noiseOffsets(roSeed), fl(duration), basisOf(systems[name].state));
            k.clock = fl(clock);
            k.scroll = noiseScroll(fl(scroll0), fl(dt), scrollSpeedAt((w.noise as WideNoise).scrollSpeed, k.clock, k.duration));
            const b = { p: floats(pos), v: floats(vel), a: floats(anim), seed };
            const after = stageWideStep(w, b, k, fl(pct), fl(dt), false);
            const rot = after.rotation === null ? fl(rot0) : f(after.rotation + f(fl(rot0)));
            const same = wordOf(k.scroll) === scroll1 && words(b.a).join() === anim1.join() && words(b.v).join() === vel1.join() && words(b.p).join() === pos1.join() && wordOf(rot) === rot1;
            if (same) equal++;
        }
        expect(CHAIN.rows.length).toBeGreaterThanOrEqual(300);
        expect(equal).toBe(CHAIN.rows.length);
        expect(worlds).toEqual(new Set([true, false]));
    });

    it("inverts the engine's local-to-world words to its world-to-local words on all but a few of the sampled chains", () => {
        const all = Object.values(systems);
        const used = [0, 1, 2, 4, 5, 6, 8, 9, 10];
        const same = all.filter((q) => {
            const got = words(inverseWords(floats(q.state["60"])));
            return used.every((k) => got[k] === q.state["204"][k]);
        });
        expect(all.length).toBeGreaterThanOrEqual(80);
        expect(same.length / all.length).toBeGreaterThanOrEqual(0.8);
    });

    it("lays the transform routine's words, as the export carries them, in the state's columns, so every module matrix is the engine's", () => {
        const all = Object.values(systems);
        const cols = (w: readonly number[]): number[] => [0, 1, 2].flatMap((j) => w.slice(4 * j, 4 * j + 3));
        for (const q of all) {
            const st = basisOf(q.state);
            const b = wordsBasis({ l2w: cols(st.l2w), w2l: cols(st.w2l), scale: st.scale });
            expect(words(cols(b.l2w))).toEqual(words(cols(st.l2w)));
            expect(words(cols(b.w2l))).toEqual(words(cols(st.w2l)));
            for (const [sw, mw] of [
                [true, false],
                [false, true],
                [true, true],
                [false, false],
            ])
                expect(moduleMatrix(sw, mw, b).map(words)).toEqual(moduleMatrix(sw, mw, st).map(words));
        }
        expect(all.length).toBeGreaterThanOrEqual(80);
        expect(wordsBasis({ l2w: [1, 2, 3, 4, 5, 6, 7, 8, 9], w2l: [9, 8, 7, 6, 5, 4, 3, 2, 1], scale: [1, 2, 3] }).l2w).toEqual([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0, 0, 0, 0, 1]);
    });

    it("builds the transform words from the px axes: columns over the unit, their inverse by cofactors, the column lengths", () => {
        const b = stageBasis([0, -200, 0, 100, 0, 0, 0, 0, 50]);
        expect(b.l2w.slice(0, 3)).toEqual([0, 1, 0]);
        expect(b.l2w.slice(4, 7)).toEqual([-2, 0, 0]);
        expect(b.l2w.slice(8, 11)).toEqual([0, 0, 0.5]);
        const [c0, c1, c2] = [0, 4, 8].map((o) => b.w2l.slice(o, o + 3).map((x) => x + 0));
        expect([c0, c1, c2]).toEqual([
            [0, -0.5, 0],
            [1, 0, 0],
            [0, 0, 2],
        ]);
        expect(b.scale).toEqual([1, 2, 0.5]);
        expect(stageBasis([0, 0, 0, 0, 0, 0, 0, 0, 0]).w2l.slice(0, 3)).toEqual([0, 0, 0]);
    });
});
