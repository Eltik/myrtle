import { describe, expect, it } from "vitest";
import {
    aimCone,
    applyBgEffect,
    applyEffect,
    applyImgEffect,
    type BgEffect,
    bandEffects,
    blurParams,
    type CueCone,
    type CueSystem,
    clientOrder,
    coneMeanShare,
    cueTurn,
    dropRetired,
    type EffectPost,
    effectOffset,
    effectTextureBase,
    fadedInMaxParticles,
    fadedMaxParticles,
    fadeInPlan,
    fadeOutPlan,
    fxOffByQuery,
    HALT_SEC,
    IMG_EFFECT_KEY,
    landingOf,
    layerStatus,
    orderBand,
    postBlurs,
    postWeightAt,
    rootSystems,
    sampleSegs,
    scalarMax,
    settleRetired,
    shotEndSec,
    smoothStep,
    TURN_DEPTH_NEED,
    TURN_FOLD_NEED,
    TURN_TRAIL_NEED,
    turnedFrame,
    turnPush,
    turnRows,
    turnSystems,
    unityEuler,
} from "./bgeffect";
import { bgPicture } from "./bgeffect.test.helpers";
import { chainTurn, quatRows } from "./transformLaw";
import TRANSFORM from "./transformLaw.fixture.json";

const ASSETS = {
    $eb_rain: { url: "/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json", stem: "avg_rain_02", fadeType: null },
    $eb_snow: { url: "/spine/avg/effects/background/avg_snow_01/avg_snow_01[particles].json", stem: "avg_snow_01", fadeType: null },
};

function run(cmds: Record<string, string>[], ratio = 1) {
    const effects: Record<string, BgEffect> = {};
    let seq = 0;
    const steps = cmds.map((a) => applyBgEffect(effects, a, ASSETS, () => ++seq, ratio));
    return { effects, steps };
}

/** Each command at its step clock. */
function runAt(cmds: [number, Record<string, string>][], assets: typeof ASSETS = ASSETS) {
    const effects: Record<string, BgEffect> = {};
    let seq = 0;
    for (const [now, a] of cmds) applyBgEffect(effects, a, assets, () => ++seq, 1, now);
    return effects;
}

/** What the picture holds at `now`, by name and seq: drawn, hidden by a fade, or still waiting. */
function picture(effects: Record<string, BgEffect>, now: number): string[] {
    const named = new Map(Object.values(effects).map((e) => [e.seq, `${e.name}#${e.seq}`]));
    return [...bgPicture(effects, now)]
        .filter(([, st]) => st.kind !== "dead")
        .map(([seq, st]) => `${named.get(seq)} ${st.kind}`)
        .sort();
}

const issue = (effects: Record<string, BgEffect>, seq: number) => Object.values(effects).find((e) => e.seq === seq) as BgEffect;

describe("applyBgEffect", () => {
    it("keeps a named effect as its issue: layer, offset, and when it was issued", () => {
        const { effects, steps } = run([{ name: "$eb_rain", layer: "1", x: "200", y: "-67" }]);
        expect(effects.bg1).toMatchObject({ name: "$eb_rain", stem: "avg_rain_02", layer: 1, x: 200, y: -67, seq: 1, fadeIn: 0, at: 0 });
        expect(steps[0]).toEqual({ wait: 0, unmodelled: [] });
        expect(picture(effects, 0)).toEqual(["$eb_rain#1 current"]);
    });

    it("act14mini_st03 line 40 and act29side_07_beg line 102: a clear with no layer destroys every drawn effect at once, its fadetime ignored (_ClearAllBgEffect)", () => {
        const all = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "2" }],
            [0.1, {}],
        ]);
        expect(picture(all, 0.1)).toEqual([]);
        expect(issue(all, 1).cuts).toEqual([{ id: 3, at: 0.1, rz: 0.1, fade: 0 }]);
        const faded = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { layer: "2", name: "$eb_snow" }],
            [0.1, { layer: "2", fadetime: "1.5" }],
            [0.2, { fade: "true", fadetime: "1.5" }],
        ]);
        // A layered fade took the snow out of the panel's dictionary, the only thing the clear walks.
        expect(picture(faded, 1)).toEqual(["$eb_snow#2 orphan"]);
    });

    it("a clear walks layers 0 to 4 only, as does a negative layer: an effect on layer -1 or 5 and up outlives it", () => {
        for (const clear of [{}, { layer: "-1" }, { layer: "-3", fadetime: "2" }] as Record<string, string>[]) {
            const effects = runAt([
                [0, { name: "$eb_rain" }],
                [0, { name: "$eb_snow", layer: "5" }],
                [0, { name: "$eb_rain", layer: "4" }],
                [0.1, clear],
            ]);
            expect(picture(effects, 1)).toEqual(["$eb_rain#1 current", "$eb_snow#2 current"]);
        }
    });

    it("re-issuing the same effect restarts it: the callback removes the layer's effect before it generates (<_ExcuteBgEffect>b__0)", () => {
        const { effects } = run([
            { name: "$eb_rain", layer: "1" },
            { name: "$eb_rain", layer: "1", x: "10" },
        ]);
        expect(picture(effects, 0)).toEqual(["$eb_rain#2 current"]);
    });

    it("a second delayed replacement ends on whichever callback runs last, and the effect on screen goes when the first one runs", () => {
        const fx = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "1", delay: "2" }],
            [0.3, { name: "$eb_rain", layer: "1", delay: "1" }],
        ]);
        expect(picture(fx, 1.2)).toEqual(["$eb_rain#1 current", "$eb_rain#3 pending", "$eb_snow#2 pending"]);
        expect(picture(fx, 1.3)).toEqual(["$eb_rain#3 current", "$eb_snow#2 pending"]);
        expect(picture(fx, 2)).toEqual(["$eb_snow#2 current"]);
    });

    it("a clear or a layered hide reaches only the effect generated last; a callback still waiting lands later all the same", () => {
        const pending = [
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "1", delay: "2" }],
        ] as [number, Record<string, string>][];
        expect(picture(runAt([...pending, [0.5, {}]]), 2)).toEqual(["$eb_snow#2 current"]);
        expect(picture(runAt([...pending, [0.5, { layer: "1", fadetime: "1" }]]), 2)).toEqual(["$eb_rain#1 orphan", "$eb_snow#2 current"]);
        expect(picture(runAt([...pending, [2.5, {}]]), 3)).toEqual([]);
    });

    it("a callback due at a clear's moment runs after it: DOTween runs a sequence on its next update, even after a 0 interval", () => {
        expect(
            picture(
                runAt([
                    [0, { name: "$eb_rain", layer: "1" }],
                    [0, {}],
                ]),
                0,
            ),
        ).toEqual(["$eb_rain#1 current"]);
        expect(
            picture(
                runAt([
                    [0, { name: "$eb_rain", layer: "1" }],
                    [0.1, {}],
                ]),
                1,
            ),
        ).toEqual([]);
    });

    it("a prefab the client does not have changes nothing and is reported (the client returns before the sequence)", () => {
        const { effects, steps } = run([
            { name: "$eb_rain", layer: "1" },
            { name: "$eb_dim_openeye", layer: "1", delay: "1.5" },
        ]);
        expect(picture(effects, 5)).toEqual(["$eb_rain#1 current"]);
        expect(Object.keys(effects)).toEqual(["bg1"]);
        expect(steps[1].unresolved).toBe("$eb_dim_openeye");
        const later = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0.5, { name: "$eb_dim_openeye", layer: "1" }],
        ]);
        expect(later.bg1.cuts).toBeUndefined();
        expect(picture(later, 5)).toEqual(["$eb_rain#1 current"]);
    });

    it("fade=true on a prefab with no AVGEffectItem lands inactive: it replaces the layer's effect and draws nothing, unreported", () => {
        const effects = runAt([
            [0, { name: "$eb_snow", layer: "1" }],
            [0.1, { name: "$eb_rain", layer: "1", fade: "true", fadetime: "1" }],
        ]);
        expect(effects.bg2).toMatchObject({ blank: true, fadeShown: true });
        expect(picture(effects, 0.2)).toEqual(["$eb_rain#2 current"]);
        const typed = { ...ASSETS, $eb_rain: { ...ASSETS.$eb_rain, fadeType: 2 } } as unknown as typeof ASSETS;
        expect(runAt([[0, { name: "$eb_rain", layer: "1", fade: "true", fadetime: "1" }]], typed).bg1.blank).toBeUndefined();
        expect(run([{ name: "$eb_rain", layer: "1" }]).effects.bg1.blank).toBeUndefined();
        expect(run([{ name: "$eb_rain", layer: "1", fade: "true" }]).steps[0].unresolved).toBeUndefined();
    });

    it("reads layer as an int rounding half to even", () => {
        expect(["2.5", "3.5", "0.4"].map((layer) => run([{ name: "$eb_rain", layer }]).effects.bg1.layer)).toEqual([2, 4, 0]);
    });

    it("a prefab the client has but the export lacks still lands its callback: it replaces the layer's effect, draws nothing, and is reported", () => {
        const assets = { ...ASSETS, $eb_gone: { url: "", stem: "avg_gone_01", fadeType: null, missing: true } } as unknown as typeof ASSETS;
        const effects = runAt(
            [
                [0, { name: "$eb_rain", layer: "1" }],
                [0.1, { name: "$eb_gone", layer: "1", delay: "1" }],
            ],
            assets,
        );
        expect(effects.bg2).toMatchObject({ blank: true, url: "", delay: 1 });
        expect(picture(effects, 1.1)).toEqual(["$eb_gone#2 current"]);
        const steps: string[] = [];
        let seq = 0;
        steps.push(applyBgEffect({}, { name: "$eb_gone", layer: "1" }, assets, () => ++seq, 1).unresolved ?? "");
        expect(steps).toEqual(["$eb_gone"]);
    });

    it("act19mini_st06 line 777 and act19mini_st04 line 518: a layered clear hides only its layer, at once without a fadetime (_TryRemoveBgEffectWithLayer)", () => {
        const hid = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "2" }],
            [0.1, { layer: "1" }],
        ]);
        expect(picture(hid, 0.1)).toEqual(["$eb_snow#2 current"]);
        dropRetired(hid);
        expect(Object.keys(hid)).toEqual(["bg2"]);
        const faded = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "2" }],
            [0.1, { fadetime: "3", layer: "1" }],
        ]);
        expect(bgPicture(faded, 0.1).get(1)).toEqual({ kind: "orphan", since: 0, cut: 0.1, fade: 3 });
    });

    it("a named effect with no layer sits on layer -1 (GetOrDefault(-1))", () => {
        const { effects } = run([{ name: "$eb_rain" }]);
        expect(effects.bg1).toMatchObject({ layer: -1 });
    });

    it("main_14-09_end line 45 and act18mini_st03 line 649: only fade=true fades in (InitEffectShow); a fadetime alone appears at once", () => {
        const plain = run([{ fadetime: "2", layer: "0", name: "$eb_rain" }]);
        expect(plain.effects.bg1).toMatchObject({ fadeIn: 0 });
        expect(plain.effects.bg1.fadeShown).toBeUndefined();
        const shown = run([{ fade: "true", fadetime: "2", layer: "1", name: "$eb_rain" }], 0.5);
        expect(shown.effects.bg1).toMatchObject({ fadeIn: 2, fadeShown: true });
    });

    it("act21side_09_end line 672: delay postpones the creation and the old effect on the layer goes only then", () => {
        const effects = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "1", delay: "1" }],
        ]);
        expect(effects.bg2).toMatchObject({ name: "$eb_snow", delay: 1, at: 0 });
        expect(picture(effects, 0.99)).toEqual(["$eb_rain#1 current", "$eb_snow#2 pending"]);
        expect(picture(effects, 1)).toEqual(["$eb_snow#2 current"]);
    });

    it("act28side_st02 line 828: xto/yto with movetime slide the root, read as ints rounding half to even; -1 or a missing end drops the move; movedelay holds it (SetDelay)", () => {
        const { effects } = run([{ layer: "1", movetime: "3", name: "$eb_rain", x: "-30", xto: "0.9", yto: "-20.7" }], 2);
        expect(effects.bg1.move).toEqual({ to: [1, -21], sec: 3 });
        expect(run([{ layer: "1", movetime: "3", name: "$eb_rain", xto: "2.5", yto: "3.5" }]).effects.bg1.move).toEqual({ to: [2, 4], sec: 3 });
        expect(run([{ layer: "1", movetime: "3", name: "$eb_rain", xto: "-1", yto: "0" }]).effects.bg1.move).toBeUndefined();
        expect(run([{ layer: "1", movetime: "3", name: "$eb_rain", xto: "5" }]).effects.bg1.move).toBeUndefined();
        expect(run([{ layer: "1", movetime: "3", movedelay: "0.5", name: "$eb_rain", xto: "5", yto: "0" }]).effects.bg1.move).toEqual({ to: [5, 0], sec: 3, delay: 0.5 });
    });

    it("reads every time raw, as AVGBattleEffectPanel never reads animateRatio; quick play zeroes only a layered hide's fade; block never waits", () => {
        const { effects, steps } = run(
            [
                { name: "$eb_rain", layer: "1", fade: "true", fadetime: "2", block: "true" },
                { layer: "1", fadetime: "3", block: "true" },
                { name: "$eb_snow", layer: "2", delay: "1.5", xto: "1", yto: "2", movetime: "4" },
            ],
            0.5,
        );
        expect(effects.bg1).toMatchObject({ fadeIn: 2 });
        expect(effects.bg1.cuts).toEqual([{ id: 2, at: 0, rz: 0, fade: 3 }]);
        expect(effects.bg3).toMatchObject({ delay: 1.5, move: { sec: 4 } });
        expect(steps.map((s) => s.wait)).toEqual([0, 0, 0]);
        const quick = run(
            [
                { name: "$eb_rain", layer: "1", fade: "true", fadetime: "2" },
                { layer: "1", fadetime: "3", block: "true" },
            ],
            0,
        );
        expect(quick.effects.bg1).toMatchObject({ fadeIn: 2, cuts: [{ id: 2, at: 0, fade: 0 }] });
    });

    it("a clear with nothing on its layer records nothing", () => {
        const { effects, steps } = run([
            { name: "$eb_rain", layer: "2" },
            { layer: "1", fadetime: "2", block: "true" },
        ]);
        expect(effects.bg1.cuts).toBeUndefined();
        expect(steps[1].wait).toBe(0);
    });

    it("models every argument the client reads; `duration` it never reads", () => {
        const { steps } = run([{ name: "$eb_rain", layer: "1", flip: "1", movetime: "25", movedelay: "1", xto: "0", delay: "1", duration: "2" }]);
        expect(steps[0].unmodelled).toEqual([]);
    });

    it("flip turns a layered effect, which reads no rox/roy/roz", () => {
        const { effects } = run([
            { name: "$eb_rain", layer: "1", flip: "1", roz: "30" },
            { name: "$eb_snow", layer: "2" },
        ]);
        expect(effects.bg1.turn).toEqual([0, 180, 0]);
        expect(effects.bg2.turn).toBeUndefined();
    });

    it("each command takes the prefab of its own folder when the asset map keys it by kind (avg_fengsha_01 is two prefabs), with no bare fallback; an old bare map still resolves", () => {
        const assets = { $x: { url: "/bare.json", stem: "s", fadeType: null }, "bgeffect:$x": { url: "/background.json", stem: "s", fadeType: 0 }, "effect:$x": { url: "/fx.json", stem: "s", fadeType: null } };
        const effects: Record<string, BgEffect> = {};
        applyBgEffect(effects, { name: "$x", layer: "1" }, assets, () => 1, 1);
        applyEffect(effects, { name: "$x" }, assets, () => 2, 1);
        expect(effects.bg1.url).toBe("/background.json");
        expect(effects["!2"].url).toBe("/fx.json");
        applyImgEffect(effects, { name: "$x" }, assets, {}, () => 3);
        expect(effects[IMG_EFFECT_KEY]).toBeUndefined();
        const old: Record<string, BgEffect> = {};
        applyEffect(old, { name: "$x" }, { $x: assets.$x }, () => 4, 1);
        expect(old["!4"].url).toBe("/bare.json");
    });
});

describe("the halt: the engine lets each halt passed last until its callbacks land; dropping keeps what a fast reader may still see", () => {
    const frames = (fx: Record<string, BgEffect>, secs: number[]) => secs.map((s) => ({ state: { bgEffects: { ...fx } }, blocking: true, transitionSec: s, holdSec: 0 }));

    it("settleRetired makes each frame's times relative to that frame, and lands every callback still waiting before the next step", () => {
        const live = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0.5, { name: "$eb_snow", layer: "1", delay: "2" }],
        ]);
        const tl = frames(live, [0.5, 0.25]);
        settleRetired(tl, live);
        expect(tl[0].state.bgEffects.bg2.at).toBe(0.5);
        expect(tl[1].state.bgEffects.bg2.at).toBe(0);
        expect(landingOf(live.bg2)).toBeCloseTo(-HALT_SEC, 9);
        expect(live.bg2.rz).toBeCloseTo(0.5 - 0.75 - HALT_SEC, 9);
        expect(picture(live, 0)).toEqual(["$eb_snow#2 current"]);
        dropRetired(live);
        expect(Object.keys(live).sort()).toEqual(["bg1", "bg2"]);
        expect(live.bg1.held).toBe(true);
    });

    it("dropRetired lets an issue go once a later landing or a clear follows its own however fast the reader taps", () => {
        const replaced = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "1", delay: "1" }],
        ]);
        settleRetired(frames(replaced, [1]), replaced);
        dropRetired(replaced);
        expect(Object.keys(replaced)).toEqual(["bg2"]);
        // A fast reader may tap before the landing: the clear then reaches only the rain, and the snow lands after.
        const raced = runAt([
            [0, { name: "$eb_rain", layer: "1" }],
            [0, { name: "$eb_snow", layer: "1", delay: "2" }],
        ]);
        settleRetired(frames(raced, [0]), raced);
        dropRetired(raced);
        applyBgEffect(raced, {}, ASSETS, () => 9, 1, 0);
        expect(picture(raced, 0)).toEqual([]);
        settleRetired(frames(raced, [3]), raced);
        dropRetired(raced);
        expect(Object.keys(raced)).toEqual(["bg2"]);
    });

    it("dropRetired keeps an issue a hide may have left drawn, through a live-out's whole cap, lets one go once its hide surely played out and its prefab's hide ends it, and leaves an Animator hide to the stage", () => {
        const typed = (fadeType: number | null, fade = false) => {
            const effects = runAt(
                [
                    [0, { name: "$eb_rain", layer: "1", ...(fade ? { fade: "true", fadetime: "1" } : {}) }],
                    [0.1, { layer: "1", fadetime: "2" }],
                ],
                { ...ASSETS, $eb_rain: { ...ASSETS.$eb_rain, fadeType } } as unknown as typeof ASSETS,
            );
            const counts: number[] = [];
            for (const sec of [1, 5, 7]) {
                settleRetired(frames(effects, [sec]), effects);
                dropRetired(effects);
                counts.push(Object.keys(effects).length);
            }
            return counts;
        };
        expect(typed(3)).toEqual([1, 1, 0]);
        expect(typed(4)).toEqual([1, 1, 1]);
        expect(typed(2, true)).toEqual([1, 1, 0]);
        expect(typed(2)).toEqual([1, 1, 1]);
        expect(typed(0)).toEqual([1, 1, 1]);
        expect(typed(1)).toEqual([1, 1, 1]);
        expect(typed(null)).toEqual([1, 1, 0]);
    });

    it("dropRetired keeps a one-shot, marked held, so a replay to before its command drops it and one after it knows it is old", () => {
        const effects: Record<string, BgEffect> = {};
        applyEffect(effects, { name: "$e_spark" }, { $e_spark: { url: "/u", stem: "s", fadeType: null } }, () => 7, 1);
        expect(effects["!7"].shot?.held).toBeUndefined();
        const before = effects["!7"];
        dropRetired(effects);
        expect(effects["!7"].shot?.held).toBe(true);
        expect(before.shot?.held).toBeUndefined();
        const again = effects["!7"];
        dropRetired(effects);
        expect(effects["!7"]).toBe(again);
    });
});

describe("layerStatus", () => {
    it("a cut with a fade leaves the drawn effect as an orphan a later callback cannot reach; one without destroys it", () => {
        const st = layerStatus(
            [
                { seq: 1, at: 0, early: false },
                { seq: 3, at: 2, early: true },
            ],
            [{ id: 2, at: 1, fade: 0.5 }],
            5,
        );
        expect(st.get(1)).toEqual({ kind: "orphan", since: 0, cut: 1, fade: 0.5 });
        expect(st.get(3)).toEqual({ kind: "current", since: 2 });
        expect(layerStatus([{ seq: 1, at: 0, early: false }], [{ id: 2, at: 1, fade: 0 }], 5).get(1)).toEqual({ kind: "dead", at: 1 });
    });

    it("at one instant, DOTween's Update runs a sequence made earlier before the commands, and the commands before a sequence made with them", () => {
        const cut = [{ id: 9, at: 1 + 1e-9, fade: 0 }];
        expect(layerStatus([{ seq: 1, at: 1, early: true }], cut, 2).get(1)?.kind).toBe("dead");
        expect(layerStatus([{ seq: 1, at: 1, early: false }], cut, 2).get(1)?.kind).toBe("current");
        expect(layerStatus([{ seq: 1, at: 1, early: false }], [], 1, true).get(1)?.kind).toBe("pending");
        expect(layerStatus([{ seq: 1, at: 1, early: true }], [], 1, true).get(1)?.kind).toBe("current");
    });
});

describe("fades", () => {
    it("smoothStep is Unity's 3t^2 - 2t^3, clamped", () => {
        expect(smoothStep(-1)).toBe(0);
        expect(smoothStep(0.5)).toBe(0.5);
        expect(smoothStep(0.25)).toBeCloseTo(0.15625);
        expect(smoothStep(2)).toBe(1);
    });

    it("picks the leave by fadeType (HideEffect): 0 and 1 stay drawn, 2 stays unless shown with fade=true, a fade of 0 destroys at once", () => {
        expect(fadeOutPlan(0, { sec: 2 }, false)).toEqual({ kind: "stay" });
        expect(fadeOutPlan(1, { sec: 2 }, true)).toEqual({ kind: "stay" });
        expect(fadeOutPlan(2, { sec: 2 }, true)).toEqual({ kind: "maxParticles", sec: 2 });
        expect(fadeOutPlan(2, { sec: 2 }, false)).toEqual({ kind: "stay" });
        expect(fadeOutPlan(3, { sec: 1 }, false)).toEqual({ kind: "liveOut", animator: false, sec: 1 });
        expect(fadeOutPlan(4, { sec: 1 }, false)).toEqual({ kind: "liveOut", animator: true, sec: 1 });
        for (const t of [0, 1, 2, 3, 4]) expect(fadeOutPlan(t, { sec: 0 }, true)).toEqual({ kind: "cut" });
        expect(fadeOutPlan(null, { sec: 1 }, true)).toEqual({ kind: "cut" });
    });

    it("picks the show by fadeType (InitEffectShow): 2 ramps maxParticles up, 3 holds emission off, 4 times the Animator, 0 at once", () => {
        expect(fadeInPlan(2, 1.5)).toEqual({ kind: "maxParticles", sec: 1.5 });
        expect(fadeInPlan(3, 1.5)).toEqual({ kind: "emitOff", sec: 1.5 });
        expect(fadeInPlan(4, 1.5)).toEqual({ kind: "animator", sec: 1.5 });
        expect(fadeInPlan(0, 1.5)).toEqual({ kind: "none" });
        expect(fadeInPlan(2, 0)).toEqual({ kind: "none" });
        expect(fadedInMaxParticles(1000, 0, 2)).toBe(1);
        expect(fadedInMaxParticles(1000, 1, 2)).toBe(500);
        expect(fadedInMaxParticles(1000, 2, 2)).toBe(1000);
    });

    it("_EffectMove slides from the root's place to the target on OutQuad", () => {
        const e = { x: -30, y: 0, move: { to: [0, 10] as [number, number], sec: 2 } };
        expect(effectOffset(e, 0)).toEqual([-30, 0]);
        expect(effectOffset(e, 1)).toEqual([-7.5, 7.5]);
        expect(effectOffset(e, 5)).toEqual([0, 10]);
        expect(effectOffset({ x: 3, y: 4 }, 1)).toEqual([3, 4]);
        const held = { ...e, move: { ...e.move, delay: 1 } };
        expect(effectOffset(held, 1)).toEqual([-30, 0]);
        expect(effectOffset(held, 2)).toEqual([-7.5, 7.5]);
    });

    it("ramps maxParticles down on SmoothStep and never reaches 0", () => {
        expect(fadedMaxParticles(1000, 0, 2)).toBe(1000);
        expect(fadedMaxParticles(1000, 1, 2)).toBe(500);
        expect(fadedMaxParticles(1000, 2, 2)).toBe(1);
        expect(fadedMaxParticles(1000, 5, 0)).toBe(1);
    });
});

describe("urls and switches", () => {
    it("the texture base is the JSON's own [particles]/ directory", () => {
        expect(effectTextureBase("https://x/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json")).toBe("https://x/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles]/");
    });

    it("?fx=0 and only that turns effects off", () => {
        expect(fxOffByQuery("?fx=0")).toBe(true);
        expect(fxOffByQuery("?fx=1")).toBe(false);
        expect(fxOffByQuery("")).toBe(false);
    });
});

const FX = { $e_spark: { url: "/spine/avg/effects/fx/avg_daoguang_spark_01_mid/avg_daoguang_spark_01_mid[particles].json", stem: "avg_daoguang_spark_01_mid", fadeType: null } };

describe("applyEffect", () => {
    it("adds a one-shot at the cue's point, layer 0 unless given, turned by rox/roy/roz", () => {
        const effects: Record<string, BgEffect> = {};
        let seq = 0;
        const step = applyEffect(effects, { name: "$e_spark", x: "52.9", y: "20.5", rox: "-88.8", roy: "58.91", roz: "60", delay: "0.2" }, FX, () => ++seq, 2);
        expect(step).toEqual({ wait: 0, unmodelled: [] });
        expect(effects["!1"]).toMatchObject({ name: "$e_spark", stem: "avg_daoguang_spark_01_mid", layer: 0, x: 52.9, y: 20.5, seq: 1, fadeIn: 0, shot: { delay: 0.2, duration: null, turn: [Math.fround(-88.8), Math.fround(58.91), 60] } });
        applyEffect(effects, { name: "$e_spark", layer: "3" }, FX, () => ++seq, 1);
        expect(effects["!2"]).toMatchObject({ layer: 3, x: 0, y: 0, shot: { delay: 0, turn: [0, 0, 0] } });
    });

    it("counts a one-shot on a layer a [bgeffect] holds: their equal orders tie in an order Unity leaves undefined (41 corpus uses)", () => {
        const effects: Record<string, BgEffect> = {};
        let seq = 0;
        applyBgEffect(effects, { name: "$eb_rain", layer: "1" }, ASSETS, () => ++seq, 1);
        expect(applyEffect(effects, { name: "$e_spark", layer: "1" }, FX, () => ++seq, 1).unmodelled).toEqual(["orderTie"]);
        expect(applyEffect(effects, { name: "$e_spark", layer: "2" }, FX, () => ++seq, 1).unmodelled).toEqual([]);
    });

    it("flip=1 adds 180 to roy and flip=2 to rox; any other value turns nothing", () => {
        expect(cueTurn({ flip: "1", roy: "10" })).toEqual([0, 190, 0]);
        expect(cueTurn({ flip: "true" })).toEqual([0, 180, 0]);
        expect(cueTurn({ flip: "2", rox: "5" })).toEqual([185, 0, 0]);
        expect(cueTurn({ flip: "3", roz: "7" })).toEqual([0, 0, 7]);
    });

    it("reads the angles as the client's single-precision floats and adds the flip in single precision", () => {
        const f = Math.fround;
        expect(cueTurn({ rox: "107.3", roy: "-240.6", roz: "150.4" })).toEqual([f(107.3), f(-240.6), f(150.4)]);
        expect(cueTurn({ flip: "1", roy: "0.1" })).toEqual([0, f(f(0.1) + 180), 0]);
        expect(cueTurn({ flip: "1", roy: "0.1" })[1]).not.toBe(0.1 + 180);
        expect(cueTurn({ flip: "2", rox: "0.1" })).toEqual([f(f(0.1) + 180), 0, 0]);
    });

    it("a name with no export is reported and adds nothing", () => {
        const effects: Record<string, BgEffect> = {};
        const step = applyEffect(effects, { name: "$e_slash_01_l", xto: "100", movetime: "0.3" }, FX, () => 1, 1);
        expect(step).toEqual({ wait: 0, unmodelled: [], unresolved: "$e_slash_01_l" });
        expect(effects).toEqual({});
    });

    it("moves a one-shot like [bgeffect] when xto and yto are both set and the prefab has an AVGEffectItem; the tween starts at the spawn, after the cue's delay", () => {
        const timed = { $e_spark: { ...FX.$e_spark, fadeType: 1 } };
        const effects: Record<string, BgEffect> = {};
        let seq = 0;
        applyEffect(effects, { name: "$e_spark", x: "10", xto: "100", yto: "-40.5", movetime: "0.3", movedelay: "0.2", delay: "0.5" }, timed, () => ++seq, 1);
        expect(effects["!1"].move).toEqual({ to: [100, -40], sec: 0.3, delay: 0.7 });
        expect(effectOffset(effects["!1"], 0.7)).toEqual([10, 0]);
        expect(effectOffset(effects["!1"], 2)).toEqual([100, -40]);
        applyEffect(effects, { name: "$e_spark", xto: "100", yto: "-1", movetime: "0.3" }, timed, () => ++seq, 1);
        applyEffect(effects, { name: "$e_spark", xto: "100", movetime: "0.3" }, timed, () => ++seq, 1);
        expect([effects["!2"].move, effects["!3"].move]).toEqual([undefined, undefined]);
    });

    it("leaves a one-shot with no AVGEffectItem where it spawned: `_TryGenEffect` returns nothing to move", () => {
        const effects: Record<string, BgEffect> = {};
        applyEffect(effects, { name: "$e_spark", xto: "100", yto: "50", movetime: "0.3" }, FX, () => 1, 1);
        expect(effects["!1"].move).toBeUndefined();
    });

    it("reads layer as an int rounding half to even", () => {
        const effects: Record<string, BgEffect> = {};
        let seq = 0;
        applyEffect(effects, { name: "$e_spark", layer: "2.5" }, FX, () => ++seq, 1);
        applyEffect(effects, { name: "$e_spark", layer: "3.5" }, FX, () => ++seq, 1);
        applyEffect(effects, { name: "$e_spark", layer: "1.6" }, FX, () => ++seq, 1);
        expect([effects["!1"].layer, effects["!2"].layer, effects["!3"].layer]).toEqual([2, 4, 2]);
    });
});

function sys(over: Partial<CueSystem> = {}): CueSystem {
    return {
        pos: [100, 0],
        rot: 0,
        startSpeed: { mode: "const", v: 50 },
        startSize: { mode: "const", v: 1300 },
        startSizeY: { mode: "const", v: 100 },
        startRotation: { mode: "const", v: 0 },
        cue: {
            pos3: [100, 0, 0],
            axes3: [
                [1, 0, 0],
                [0, 1, 0],
            ],
            dir3: null,
            localQuad: false,
        },
        ...over,
    };
}

const near = (v: number) => (x: number) => expect(x).toBeCloseTo(v, 6);
const apply3 = (m: number[][], v: number[]) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

describe("turnSystems", () => {
    it("an unturned cue leaves every system as exported", () => {
        const s = sys({
            emitDir: [0.6, 0.8],
            cue: {
                pos3: [100, 0, 0],
                axes3: [
                    [1, 0, 0],
                    [0, 1, 0],
                ],
                dir3: [0.6, 0.8, 0],
                localQuad: true,
            },
        });
        const before = structuredClone(s);
        turnSystems([s], [0, 0, 0]);
        expect(s).toEqual(before);
    });

    it("turns a 3D spawn's emitter matrix and a Local frame with the cue, and leaves a view frame alone", () => {
        const cue = {
            pos3: [0, 0, 0] as [number, number, number],
            axes3: [
                [1, 0, 0],
                [0, 1, 0],
            ] as [[number, number, number], [number, number, number]],
            dir3: null,
            localQuad: false,
        };
        const lin = [100, 0, 0, 0, 50, 0, 0, 0, 25];
        const frame = [1, 0, 0, 0, 1, 0, 0, 0, 1];
        const local = { ...sys({ cue }), spawn3: { lin, radius: 2 }, alignFrame: frame, alignLocal: true };
        const view = { ...sys({ cue }), alignFrame: frame };
        const deep = { ...sys({ cue: { ...cue, pos3: [0, 30, 40] as [number, number, number] } }), depth: { cam: 1000, z: 40 } };
        turnSystems([deep], [90, 0, 0]);
        near(30)(deep.depth.z);
        expect(deep.depth.cam).toBe(1000);
        turnSystems([local, view], [0, 0, 90]);
        const want = [0, -50, 0, 100, 0, 0, 0, 0, 25];
        local.spawn3.lin.forEach((v, i) => {
            near(want[i])(v);
        });
        expect(local.spawn3.radius).toBe(2);
        [0, -1, 0, 1, 0, 0, 0, 0, 1].forEach((v, i) => {
            near(v)(local.alignFrame[i]);
        });
        expect(view.alignFrame).toEqual(frame);
        const flipped = { ...sys({ cue }), spawn3: { lin } };
        turnSystems([flipped], [0, 180, 0]);
        [-100, 0, 0, 0, 50, 0, 0, 0, -25].forEach((v, i) => {
            near(v)(flipped.spawn3.lin[i]);
        });
    });

    it("roz turns position, emitter angle, emission direction and a local quad in the plane", () => {
        const s = sys({
            emitDir: [1, 0],
            cue: {
                pos3: [100, 0, 0],
                axes3: [
                    [1, 0, 0],
                    [0, 1, 0],
                ],
                dir3: [1, 0, 0],
                localQuad: true,
            },
        });
        turnSystems([s], [0, 0, 90]);
        near(0)(s.pos[0]);
        near(100)(s.pos[1]);
        near(90)(s.rot ?? 0);
        near(0)(s.emitDir?.[0] ?? 9);
        near(1)(s.emitDir?.[1] ?? 9);
        expect(s.startRotation).toEqual({ mode: "const", v: 90 });
        expect(s.startSize).toEqual({ mode: "const", v: 1300 });
    });

    it("carries a table's keys through the turn: the angle as an offset, a scale on the unit, the velocity's rows turned", () => {
        const k = {
            keys: [
                [0, 0.5, 0, 1],
                [1, 1, 0, 0],
            ],
            s: 2,
            m: 3,
        };
        const vk = {
            ax: [{ c: 1 }, { c: 0 }, { c: 0 }],
            b: [
                [10, 2, 0],
                [0, 5, 1],
                [4, 0, 7],
            ],
        };
        const s = sys({
            emitDir: [1, 0],
            startRotation: {
                mode: "curve",
                curve: [
                    { t: 0, v: 3, k },
                    { t: 1, v: 6 },
                ],
            },
            startSpeed: { mode: "rangeCurve", min: [{ t: 0, v: 3, k }], max: [{ t: 0, v: 6, k: { ...k, m: 6, a: 1 } }] },
            velocityOverLife: {
                x: 10,
                y: 0,
                space: "screen",
                v3: [10, 0, 4],
                curve: [
                    { t: 0, x: 10, y: 0, z: 4, k: vk },
                    { t: 1, x: 10, y: 0, z: 4 },
                ],
            },
            cue: {
                pos3: [100, 0, 0],
                axes3: [
                    [1, 0, 0],
                    [0, 1, 0],
                ],
                dir3: [2, 0, 0],
                localQuad: true,
            },
        });
        turnSystems([s], [60, 0, 0]);
        const speed = s.startSpeed as { min: { v: number; k?: typeof k }[]; max: { v: number; k?: { m: number; a?: number } }[] };
        expect(speed.min[0].k).toEqual({ ...k, m: 3, a: 0 });
        expect(speed.max[0].k).toEqual({ ...k, m: 6, a: 1 });
        const flat = sys({
            ...structuredClone(s),
            cue: {
                pos3: [100, 0, 0],
                axes3: [
                    [1, 0, 0],
                    [0, 1, 0],
                ],
                dir3: [0, 2, 0],
                localQuad: true,
            },
            emitDir: [0, 1],
        });
        turnSystems([flat], [60, 0, 0]);
        const half = (flat.startSpeed as typeof speed).max[0];
        near(3)(half.v);
        near(3)(half.k?.m ?? 0);
        near(0.5)(half.k?.a ?? 0);
        turnSystems([s], [0, 0, 90]);
        const rot = s.startRotation as { curve: { v: number; k?: { m: number; a?: number } }[] };
        expect(rot.curve.map((p) => p.v)).toEqual([93, 96]);
        expect(rot.curve[0].k).toEqual({ ...k, m: 3, a: 90 });
        expect(rot.curve[1].k).toBeUndefined();
        const turned = s.velocityOverLife?.curve?.[0];
        const [c, sn] = [Math.cos(Math.PI / 3), Math.sin(Math.PI / 3)];
        const tipped = (v: number[]) => [v[0], c * v[1] - sn * v[2], sn * v[1] + c * v[2]];
        const spun = (v: number[]) => [-v[1], v[0], v[2]];
        const col = (j: number) => spun(tipped([vk.b[0][j], vk.b[1][j], vk.b[2][j]]));
        [0, 1, 2].forEach((j) => {
            col(j).forEach((v, i) => {
                near(v)(turned?.k?.b[i][j] ?? 9);
            });
        });
        const at = spun(tipped([10, 0, 4]));
        near(at[0])(turned?.x ?? 9);
        near(at[1])(turned?.y ?? 9);
        near(at[2])(turned?.z ?? 9);
        at.forEach((v, i) => {
            near(v)(s.velocityOverLife?.v3?.[i] ?? 9);
        });
        near(at[0])(s.velocityOverLife?.x ?? 9);
        near(at[1])(s.velocityOverLife?.y ?? 9);
        expect(turned?.k?.ax).toBe(vk.ax);
        expect(s.velocityOverLife?.curve?.[1].k).toBeUndefined();
        near(at[2])(s.velocityOverLife?.curve?.[1].z ?? 9);
        expect(s.storyNeeds).toEqual([TURN_FOLD_NEED]);
    });

    it("a flip mirrors a Local velocity and force where a turn in the plane would spin them", () => {
        const s = sys({
            velocityOverLife: { x: 1480, y: 241, space: "screen", v3: [1480, 241, 300] },
            forceOverLife: { x: 0, y: -150, space: "screen", v3: [0, -150, 20] },
        });
        turnSystems([s], [0, 180, 0]);
        near(-1480)(s.velocityOverLife?.x ?? 9);
        near(241)(s.velocityOverLife?.y ?? 9);
        near(-300)(s.velocityOverLife?.v3?.[2] ?? 9);
        near(0)(s.forceOverLife?.x ?? 9);
        near(-150)(s.forceOverLife?.y ?? 9);
        near(-20)(s.forceOverLife?.v3?.[2] ?? 9);
        const over = sys({ forceOverLife: { x: 0, y: -150, space: "screen", v3: [0, -150, 20] } });
        turnSystems([over], [180, 0, 0]);
        near(150)(over.forceOverLife?.y ?? 9);
        expect(s.storyNeeds).toBeUndefined();
    });

    it("turns both ends of a ranged velocity and brings the depth of every point into view", () => {
        const rows = [
            [100, 0, 0],
            [0, 100, 0],
            [0, 0, 100],
        ];
        const k = (c: number[]) => ({ ax: c.map((v) => ({ c: v })), b: rows });
        const [hi, lo] = [k([0.45, 0.07, 0.6]), k([0, -0.63, 0.2])];
        const s = sys({
            velocityOverLife: {
                x: 45,
                y: 7,
                space: "screen",
                v3: [45, 7, 60],
                curve: [
                    { t: 0, x: 45, y: 7, z: 60, k: hi },
                    { t: 1, x: 45, y: 7, z: 60 },
                ],
                curveMin: [
                    { t: 0, x: 0, y: -63, z: 20, k: lo },
                    { t: 1, x: 0, y: -63, z: 20 },
                ],
            },
        });
        const turn: [number, number, number] = [-7, 79, 100];
        const r = unityEuler(turn);
        turnSystems([s], turn);
        const vol = s.velocityOverLife;
        for (const [side, from] of [
            ["curve", [45, 7, 60]],
            ["curveMin", [0, -63, 20]],
        ] as const) {
            const want = apply3(r, [...from]);
            for (const p of vol?.[side] ?? []) {
                near(want[0])(p.x);
                near(want[1])(p.y);
                near(want[2])(p.z ?? 9);
            }
            const kb = vol?.[side]?.[0].k?.b ?? [];
            [0, 1, 2].forEach((i) => {
                [0, 1, 2].forEach((j) => {
                    near(r[i][j] * 100)(kb[i][j]);
                });
            });
            expect(kb).toHaveLength(3);
        }
        expect(vol?.curveMin?.[0].k?.ax).toBe(lo.ax);
        expect(Math.abs((vol?.curveMin?.[0].y ?? 0) + 63)).toBeGreaterThan(10);
    });

    it("leaves a World velocity as it is and holds a Local one whose export carries no depth", () => {
        const world = sys({ velocityOverLife: { x: 30, y: 4, space: "world", v3: [30, 4, 9] } });
        turnSystems([world], [0, 180, 0]);
        expect(world.velocityOverLife).toEqual({ x: 30, y: 4, space: "world", v3: [30, 4, 9] });
        expect(world.storyNeeds).toBeUndefined();
        const rows2 = [
            [1, 0, 0],
            [0, 1, 0],
        ];
        const cases: CueSystem["velocityOverLife"][] = [
            { x: 30, y: 4, space: "screen" },
            { x: 30, y: 4, space: "screen", v3: [30, 4] },
            { x: 30, y: 4, space: "screen", v3: [30, 4, 9], curve: [{ t: 0, x: 30, y: 4 }] },
            { x: 30, y: 4, space: "screen", v3: [30, 4, 9], curveMin: [{ t: 0, x: 30, y: 4, z: 9, k: { ax: [], b: rows2 } }] },
        ];
        for (const v of cases) {
            const s = sys({ velocityOverLife: structuredClone(v), forceOverLife: structuredClone(v), storyNeeds: ["depth"] });
            turnSystems([s], [0, 180, 0]);
            expect(s.velocityOverLife).toEqual(v);
            expect(s.forceOverLife).toEqual(v);
            expect(s.storyNeeds).toEqual(["depth", TURN_DEPTH_NEED]);
        }
        const still = sys({ velocityOverLife: { x: 30, y: 4, space: "screen" } });
        turnSystems([still], [0, 0, 0]);
        expect(still.storyNeeds).toBeUndefined();
        expect(turnPush({ x: 1, y: 2, space: "screen", v3: [1, 2, 3] }, unityEuler([0, 0, 90]))).toEqual({ x: expect.closeTo(-2, 9), y: expect.closeTo(1, 9), space: "screen", v3: [expect.closeTo(-2, 9), expect.closeTo(1, 9), 3] });
        expect(turnPush({ x: 1, y: 2, space: "screen" }, unityEuler([0, 0, 90]))).toBeNull();
    });

    it("rox foreshortens a local quad's height and the speed of an axis it tips out of the screen", () => {
        const s = sys({
            pos: [0, 100],
            emitDir: [0, 1],
            cue: {
                pos3: [0, 100, 0],
                axes3: [
                    [1, 0, 0],
                    [0, 1, 0],
                ],
                dir3: [0, 1, 0],
                localQuad: true,
            },
        });
        turnSystems([s], [60, 0, 0]);
        near(50)(s.pos[1]);
        if (s.startSizeY?.mode !== "const" || s.startSpeed.mode !== "const") throw new Error("mode");
        near(50)(s.startSizeY.v);
        near(25)(s.startSpeed.v);
        near(1)(s.emitDir?.[1] ?? 9);
    });

    it("a view-facing billboard keeps its size and rotation; flip mirrors its position", () => {
        const s = sys();
        turnSystems([s], cueTurn({ flip: "1" }));
        near(-100)(s.pos[0]);
        expect(s.startSize).toEqual({ mode: "const", v: 1300 });
        expect(s.startRotation).toEqual({ mode: "const", v: 0 });
    });

    it("re-projects a cone under a cue turn: the canvas rows of its turned frame and disc, its offset, and a limit at its mean screen share", () => {
        type V = [number, number, number];
        const facing: [V, V, V] = [
            [1, 0, 0],
            [0, -1, 0],
            [0, 0, -1],
        ];
        const s = sys({
            emitDir: [0, 1],
            startSpeed: { mode: "range", min: 1000, max: 3000 },
            velocityClamp: { dampen: 0.2, magnitude: { mode: "const", v: 10 } },
            cue: {
                pos3: [100, 0, 0],
                axes3: [
                    [1, 0, 0],
                    [0, -1, 0],
                ],
                dir3: [0, 0, -1],
                localQuad: false,
                cone: { angleDeg: 45, clamp: { mode: "const", v: 10 }, frame3: facing, disc3: [facing[0], facing[1]], radius: 20, volume: 0, offset3: [10, 0, 0], radiusThickness: 1, arcDeg: 360, randomDirection: 0, spherize: 0 },
            },
        });
        const r = unityEuler([200, 300, 0]);
        turnSystems([s], [200, 300, 0]);
        const f = facing.map((e) => apply3(r, e));
        const c3 = s.shape?.cone3d;
        if (!c3) throw new Error("cone3d");
        for (const k of [0, 1]) {
            for (const j of [0, 1, 2]) near(f[j][k])(c3.axes[k][j]);
            for (const j of [0, 1]) near(f[j][k])(c3.disc[k][j]);
        }
        const o = apply3(r, [10, 0, 0]);
        near(o[0])(c3.origin[0]);
        near(o[1])(c3.origin[1]);
        expect(s.startSpeed).toEqual({ mode: "range", min: 1000, max: 3000 });
        expect(s.emitDir).toEqual([0, 1]);
        if (s.velocityClamp?.magnitude.mode !== "const") throw new Error("clamp");
        near(10 * coneMeanShare({ angleDeg: 45 }, c3.axes))(s.velocityClamp.magnitude.v);
        const p = apply3(r, [100, 0, 0]);
        near(p[0])(s.pos[0]);
    });

    it("coneMeanShare: down the axis tan(tilt) = f tan(angle), all the speed at 90 and a mean share of sqrt(2) - asinh(1) at 45", () => {
        const axes: [[number, number, number], [number, number, number]] = [
            [1, 0, 0],
            [0, 1, 0],
        ];
        expect(coneMeanShare({ angleDeg: 90 }, axes)).toBeCloseTo(1, 12);
        expect(Math.abs(coneMeanShare({ angleDeg: 45 }, axes) - (Math.SQRT2 - Math.asinh(1)))).toBeLessThan(1e-3);
    });

    it("aimCone agrees with the exporter's aim_cone through a cue turn (a flip, a three-axis turn, a stretched disc, volume cones)", () => {
        const cases: { name: string; cone: CueCone; turn: [number, number, number]; want: number[] }[] = [
            {
                name: "tilted_volume",
                cone: {
                    angleDeg: 45,
                    frame3: [
                        [0.8660254037844387, 0, -0.49999999999999994],
                        [0, 1, 0],
                        [0.49999999999999994, 0, 0.8660254037844387],
                    ],
                    disc3: [
                        [0.8660254037844387, 0, -0.49999999999999994],
                        [0, 1, 0],
                    ],
                    radius: 30,
                    volume: 120,
                    offset3: [3, -4, 5],
                    radiusThickness: 0.6,
                    arcDeg: 300,
                    randomDirection: 0.1,
                    spherize: 0.25,
                    clamp: { mode: "const", v: 10 },
                },
                turn: [10, 20, 30],
                want: [0.5620745541608096, -0.4184120444167326, 0.5132583548096867, 0.8528685319524433, 0.5620745541608096, -0.4184120444167326, 0.7134448518644854, 0.5132583548096867, 0.8528685319524433, 0.09581820507261665, 5.8882484278032035, -2.802503386626113, 6.797489625380115],
            },
            {
                name: "facing_flip",
                cone: {
                    angleDeg: 60,
                    frame3: [
                        [1, 0, 0],
                        [0, -1, 0],
                        [0, 0, -1],
                    ],
                    disc3: [
                        [1, 0, 0],
                        [0, -1, 0],
                    ],
                    radius: 100,
                    volume: 0,
                    offset3: [10, 0, 0],
                    radiusThickness: 1,
                    arcDeg: 360,
                    randomDirection: 0,
                    spherize: 0,
                    clamp: { mode: "const", v: 10 },
                },
                turn: [0, 180, 0],
                want: [-1.0, 0.0, 0.0, -1.0, -1.0, 0.0, -1.2246467991473532e-16, 0.0, -1.0, 0.0, -10.0, 0.0, 7.165879805406876],
            },
            {
                name: "inplane_80_three_axis",
                cone: {
                    angleDeg: 80,
                    frame3: [
                        [1, 0, 0],
                        [0, 0, 1],
                        [0, -1, 0],
                    ],
                    disc3: [
                        [1, 0, 0],
                        [0, 0, 1],
                    ],
                    radius: 30,
                    volume: 0,
                    offset3: [0, 2, -7],
                    radiusThickness: 1,
                    arcDeg: 360,
                    randomDirection: 0,
                    spherize: 0,
                    clamp: { mode: "const", v: 10 },
                },
                turn: [35, -60, 20],
                want: [0.29995404097012746, -0.7094064799162224, 0.2801664995932355, -0.573576436351046, 0.29995404097012746, -0.7094064799162224, 0.6377852456419523, 0.2801664995932355, -0.573576436351046, -0.7697511313200572, 3.690274868129652, 5.554537317097437, 7.008660917285633],
            },
            {
                name: "stretched_disc",
                cone: {
                    angleDeg: 30,
                    frame3: [
                        [1, 0, 0],
                        [0, 0.6, 0.8],
                        [0, -0.8, 0.6],
                    ],
                    disc3: [
                        [2, 0, 0],
                        [0, 0.3, 0.4],
                    ],
                    radius: 14,
                    volume: 0,
                    offset3: [0, 0, 0],
                    radiusThickness: 0,
                    arcDeg: 90,
                    randomDirection: 0,
                    spherize: 0,
                    clamp: { mode: "const", v: 10 },
                },
                turn: [200, 300, 0],
                want: [1.0000000000000002, 0.4143785123575566, 0.0, -0.14509972890550504, 0.5000000000000001, 0.8287570247151133, 0.2513201026288052, 0.0, -0.2901994578110101, 0.956966182624128, 0.0, 0.0, 9.790131997537125],
            },
            {
                name: "half_volume_unturned",
                cone: {
                    angleDeg: 25,
                    frame3: [
                        [1, 0, 0],
                        [0, 0, 1],
                        [0, -1, 0],
                    ],
                    disc3: [
                        [1, 0, 0],
                        [0, 0, 1],
                    ],
                    radius: 100,
                    volume: 500,
                    offset3: [3, -4, 0],
                    radiusThickness: 1,
                    arcDeg: 180,
                    randomDirection: 0,
                    spherize: 0.5,
                    clamp: { mode: "const", v: 10 },
                },
                turn: [0, 0, 0],
                want: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, -1.0, 3.0, -4.0, 9.443102412590653],
            },
            {
                name: "mirrored_volume",
                cone: {
                    angleDeg: 35,
                    frame3: [
                        [-0.8660254037844387, 0, 0.49999999999999994],
                        [0, 1, 0],
                        [0.49999999999999994, 0, 0.8660254037844387],
                    ],
                    disc3: [
                        [-0.8660254037844387, 0, 0.49999999999999994],
                        [0, 1.5, 0],
                    ],
                    radius: 20,
                    volume: 50,
                    offset3: [2, 3, -4],
                    radiusThickness: 0.5,
                    arcDeg: 270,
                    randomDirection: 0,
                    spherize: 0.3,
                    clamp: { mode: "const", v: 10 },
                },
                turn: [15, -40, 5],
                want: [-0.9587749049796479, -0.3487466642080539, -0.20231672232405462, 1.4433752803485875, -0.9587749049796479, -0.2324977761387026, -0.16338747097566875, -0.20231672232405462, 0.9622501868990583, -0.1820508766273288, 3.283306661114379, 4.090398706765996, 5.3833547156001496],
            },
        ];
        for (const c of cases) {
            const s: CueSystem = { pos: [0, 0], startSpeed: { mode: "const", v: 1 }, startSize: { mode: "const", v: 1 }, shape: {}, velocityClamp: { magnitude: { mode: "const", v: 10 } } };
            aimCone(s, c.cone, unityEuler(c.turn));
            const c3 = s.shape?.cone3d;
            if (!c3 || s.velocityClamp?.magnitude.mode !== "const") throw new Error(c.name);
            const got = [...c3.disc.flat(), ...c3.axes.flat(), ...c3.origin, s.velocityClamp.magnitude.v];
            expect(got).toHaveLength(13);
            for (let i = 0; i < got.length; i++) expect(Math.abs(got[i] - c.want[i]), `${c.name} ${i}`).toBeLessThan(1e-9);
        }
    });

    it("aimCone hands a scaled shape's scale to the 3D cone, and nothing for an unscaled one", () => {
        const frame: [[number, number, number], [number, number, number], [number, number, number]] = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ];
        const scaled = (scale3?: [number, number, number]) => {
            const s: CueSystem = { pos: [0, 0], startSpeed: { mode: "const", v: 1 }, startSize: { mode: "const", v: 1 }, shape: {} };
            aimCone(s, { angleDeg: 30, frame3: frame, disc3: [frame[0], frame[1]], radius: 10, scale3 }, unityEuler([0, 0, 40]));
            return (s.shape?.cone3d as { scale3?: number[] } | undefined)?.scale3;
        };
        expect(scaled([2, 2, 4])).toEqual([2, 2, 4]);
        expect(scaled()).toBeUndefined();
    });

    it("aimCone hands Loop, BurstSpread and a spread to the runtime and leaves Random and PingPong without an arc mode, as aim_cone does", () => {
        const frame: [[number, number, number], [number, number, number], [number, number, number]] = [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
        ];
        const modeOf = (arcMode: number, arcSpeed?: number, arcSpread = 0) => {
            const s: CueSystem = { pos: [0, 0], startSpeed: { mode: "const", v: 1 }, startSize: { mode: "const", v: 1 }, shape: {} };
            aimCone(s, { angleDeg: 30, frame3: frame, disc3: [frame[0], frame[1]], radius: 10, arcMode, arcSpeed, arcSpread }, unityEuler([0, 0, 0]));
            const c3 = s.shape?.cone3d;
            return [c3?.arcMode, c3?.arcSpeed, c3?.arcSpread];
        };
        expect(modeOf(1, 5)).toEqual(["loop", 5, undefined]);
        expect(modeOf(3, 5)).toEqual(["burstSpread", undefined, undefined]);
        expect(modeOf(0, 5)).toEqual([undefined, undefined, undefined]);
        expect(modeOf(2, 5)).toEqual([undefined, undefined, undefined]);
        expect(modeOf(0, 1, 0.1)).toEqual([undefined, undefined, 0.1]);
    });

    it("rootSystems moves a system to its root-relative place and says whether one moved", () => {
        const spot = sys({ pos: [-187.99998474121097, 352], cue: { ...sys().cue, pos3: [0, 352, 0] } } as Partial<CueSystem>);
        const still = sys();
        const bare = { ...sys({ pos: [5, 6] }), cue: undefined };
        expect(rootSystems([still, bare])).toBe(false);
        expect(rootSystems([still, spot, bare])).toBe(true);
        expect([spot.pos, still.pos, bare.pos]).toEqual([
            [0, 352],
            [100, 0],
            [5, 6],
        ]);
        const high = sys({ pos: [100, 7] });
        expect(rootSystems([high])).toBe(true);
        expect(high.pos).toEqual([100, 0]);
        const baked = sys({ pos: [100 + 2.27e-13, -1e-14] });
        expect(rootSystems([baked])).toBe(false);
        expect(baked.pos).toEqual([100 + 2.27e-13, -1e-14]);
        const [nearX, nearY] = [sys({ pos: [100.001, 0] }), sys({ pos: [100, -0.001] })];
        expect([rootSystems([nearX]), rootSystems([nearY])]).toEqual([true, true]);
        expect([nearX.pos, nearY.pos]).toEqual([
            [100, 0],
            [100, 0],
        ]);
    });

    it("a turned system sits at its turned root-relative place: the offset the prefab saved on its root is gone", () => {
        const s = sys({ pos: [300, 0] });
        turnSystems([s], cueTurn({ flip: "1" }));
        near(-100)(s.pos[0]);
        expect(s.pos[1]).toBe(0);
    });
});

describe("shotEndSec", () => {
    const systems = [
        { looping: false, duration: 1, lifetime: { mode: "range" as const, min: 0.1, max: 0.8 } },
        { looping: false, duration: 0.1, delay: 0.5, lifetime: { mode: "const" as const, v: 0.6 }, simSpeed: 2 },
    ];

    it("an AVGEffectItem duration ends the effect, a different cue duration replaces it", () => {
        expect(shotEndSec(systems, 1.5, null)).toBe(1.5);
        expect(shotEndSec(systems, 1.5, 3)).toBe(3);
        expect(shotEndSec(systems, 1.5, 1.5)).toBe(1.5);
    });

    it("without one, or with a duration of 0, no timer is built and the cue's duration is ignored: it lasts until the last particle of the last system has died, and a loop never ends", () => {
        expect(shotEndSec(systems, 0, null)).toBeCloseTo(1.8, 9);
        expect(shotEndSec(systems, null, 4)).toBeCloseTo(1.8, 9);
        expect(shotEndSec(systems, 0, 4)).toBeCloseTo(1.8, 9);
        expect(shotEndSec([...systems, { looping: true, duration: 1, lifetime: { mode: "const" as const, v: 1 } }], 0, null)).toBe(Number.POSITIVE_INFINITY);
    });

    it("a post process clip lasts its length, a looping one never ends, and the AVGEffectItem rule still wins", () => {
        const post = {
            blur: {},
            clip: {
                keys: [
                    [0, 0],
                    [4, 1],
                ] as [number, number][],
                length: 4,
                loop: false,
            },
        };
        expect(shotEndSec([], null, null, post)).toBe(4);
        expect(shotEndSec(systems, null, null, post)).toBe(4);
        expect(shotEndSec([], null, null, { ...post, clip: { ...post.clip, loop: true } })).toBe(Number.POSITIVE_INFINITY);
        expect(shotEndSec([], 2, null, post)).toBe(2);
        expect(shotEndSec([], null, null, { blur: {}, weight: 0.5 })).toBe(Number.POSITIVE_INFINITY);
    });
});

const flerp = (a: number, b: number, t: number): number => {
    const f = Math.fround;
    return f(f(a) + f(f(f(b) - f(a)) * f(t)));
};

const EYE: EffectPost = {
    blur: { enabled: 1, blurDegree: 1, blurSpread: 1.3, resMode: 1 },
    weight: 0.037,
    clip: {
        keys: [
            [0, 0.037],
            [3, 0.3],
            [4, 0.037],
        ],
        length: 4,
        loop: false,
    },
};

const BLUR = { spread: 0.5, rest: 0.25, down: 4, iterations: 4 } as const;

describe("the eye effects' post blur", () => {
    it("the weight follows the clip's keys and holds its last", () => {
        expect(postWeightAt(EYE, 0)).toBeCloseTo(0.037, 9);
        expect(postWeightAt(EYE, 1.5)).toBeCloseTo(0.1685, 9);
        expect(postWeightAt(EYE, 3)).toBeCloseTo(0.3, 9);
        expect(postWeightAt(EYE, 9)).toBeCloseTo(0.037, 9);
        expect(postWeightAt({ ...EYE, clip: null }, 2)).toBeCloseTo(0.037, 9);
    });

    it("reads the weight from the clip's stored cubic up to its length, and draws no blur for a clip it cannot read", () => {
        const segs = [
            [0, 0.5, -0.75, 0.25, 0.037],
            [2, 0.1, 0, 0, 0.3],
        ];
        const post = { blur: {}, weight: 9, clip: { keys: [[0, 0.037] as [number, number], [2, 0.3] as [number, number]], segs, length: 3 } };
        expect(postWeightAt(post, 1)).toBe(sampleSegs(segs, 1));
        expect(postWeightAt(post, 1)).not.toBeCloseTo(0.037 + (0.3 - 0.037) / 2, 3);
        expect(postWeightAt(post, 2.5)).toBe(sampleSegs(segs, 2.5));
        expect(postWeightAt(post, 7)).toBe(sampleSegs(segs, 3));
        expect(postWeightAt({ ...post, clip: { ...post.clip, length: null } }, 7)).toBe(sampleSegs(segs, 7));
        expect(postWeightAt({ ...post, clip: { ...post.clip, segs: [] } }, 1)).toBeCloseTo(0.037 + (0.3 - 0.037) / 2, 12);
        expect(postWeightAt({ ...post, clip: { keys: post.clip.keys, held: "clipDense" } }, 1)).toBe(0);
    });

    it("below a degree of 0.2 only mixes the downsampled copy in; above it the passes step along the Kawase table; an unset quality is 4x down", () => {
        const low = blurParams(EYE, 0.1);
        expect(low).toEqual({ mix: Math.fround(Math.fround(0.1 * 1) / Math.fround(0.2)), spread: flerp(0.2, 1.3, 0.1), rest: 0, down: 4, iterations: 4 });
        expect(blurParams({ ...EYE, blur: { ...EYE.blur, quality: 0 } }, 0.1)?.down).toBe(2);
        expect(blurParams({ ...EYE, blur: { ...EYE.blur, quality: 1 } }, 0.1)?.down).toBe(4);
        expect(blurParams({ ...EYE, blur: { ...EYE.blur, resMode: 0 } }, 0.1)?.iterations).toBe(1);
        const peak = blurParams(EYE, 0.3);
        expect(peak?.mix).toBe(1);
        expect(peak?.spread).toBe(flerp(0.2, 1.3, 0.3));
        expect(peak?.rest).toBe(Math.fround(Math.max(Math.fround(Math.fround(0.3) + Math.fround(-0.2)), 0) / Math.fround(0.8)));
    });

    it("blends the settings in single precision, as the client's post stack does", () => {
        const at = blurParams(EYE, 0.20007);
        expect(at?.spread).toBe(Math.fround(0.42007697));
        expect(at?.spread).not.toBe(Math.fround(0.2 + (1.3 - 0.2) * 0.20007));
        expect(at?.mix).toBe(1);
    });

    it("does nothing at weight 0, disabled, or with no degree", () => {
        expect(blurParams(EYE, 0)).toBeNull();
        expect(blurParams({ ...EYE, blur: { ...EYE.blur, enabled: 0 } }, 0.5)).toBeNull();
        expect(blurParams({ ...EYE, blur: { enabled: 1 } }, 0.5)).toBeNull();
    });

    it("the stage takes the newest rig's blur across bands, and a band that tears down takes its blur with it", () => {
        const heard: number[] = [];
        const off = postBlurs.subscribe(() => heard.push(postBlurs.top()?.seq ?? -1));
        const a = {};
        const b = {};
        postBlurs.set(a, { ...BLUR, mix: 1, seq: 3 });
        postBlurs.set(b, { ...BLUR, mix: 0.5, seq: 7 });
        postBlurs.set(b, { ...BLUR, mix: 0.5, seq: 7 });
        expect(postBlurs.top()).toEqual({ ...BLUR, mix: 0.5, seq: 7 });
        postBlurs.set(b, null);
        expect(postBlurs.top()?.seq).toBe(3);
        postBlurs.set(a, null);
        postBlurs.set(a, null);
        expect(postBlurs.top()).toBeNull();
        expect(heard).toEqual([3, 7, 3, -1]);
        off();
        expect(postBlurs.listeners.size).toBe(0);
    });
});

describe("client draw order of scene effects", () => {
    it.each([
        ["[effect] with no layer (default 0)", { layer: 0 }, 171, "l0"],
        ["[effect]/[bgeffect] layer 1, over the cut-ins", { layer: 1 }, 181, "l1"],
        ["layer 5", { layer: 5 }, 221, "l5"],
        ["layer 6, over every CG item layer", { layer: 6 }, 231, "top"],
        ["layer 13", { layer: 13 }, 301, "top"],
        ["[bgeffect] named with no layer (-1)", { layer: -1 }, 161, "low"],
        ["[imgeffect] default layer 1", { layer: 0, image: "/cg.png", imgLayer: 1 }, 10, "char"],
        ["[imgeffect] layer 7", { layer: 0, image: null, imgLayer: 7 }, 70, "cg"],
    ] as const)("%s", (_, e, order, band) => {
        expect(clientOrder(e)).toBe(order);
        expect(orderBand(order)).toBe(band);
    });

    it("splits the scene's effects by band", () => {
        const e = (layer: number, extra = {}) => ({ name: "x", url: "/x", stem: "x", layer, x: 0, y: 0, seq: layer, fadeIn: 0, ...extra });
        const fx = { "1": e(1), "!7": e(7), "^img": e(0, { image: "/p.png" }) };
        expect(Object.keys(bandEffects(fx, "l1") ?? {})).toEqual(["1"]);
        expect(Object.keys(bandEffects(fx, "top") ?? {})).toEqual(["!7"]);
        expect(Object.keys(bandEffects(fx, "char") ?? {})).toEqual(["^img"]);
        expect(bandEffects(fx, "item")).toBeUndefined();
    });

    it("[bgeffect] duration is never read by the client, so it is not reported", () => {
        const effects: Record<string, BgEffect> = {};
        const step = applyBgEffect(effects, { name: "$eb_rain", layer: "1", duration: "3" }, ASSETS, () => 1, 1);
        expect(step.unmodelled).not.toContain("duration");
    });
});

describe("a cue's turn of a folded Local quad and of a joint trail", () => {
    const DEG = Math.PI / 180;
    const frame = [Math.cos(30 * DEG), -Math.sin(30 * DEG), 0, Math.sin(30 * DEG), Math.cos(30 * DEG), 0, 0, 0, 1];
    const cue = {
        pos3: [100, 0, 0],
        axes3: [
            [frame[0], frame[3], 0],
            [frame[1], frame[4], 0],
        ],
        dir3: null,
        localQuad: true,
    } as CueSystem["cue"];
    const folded = (over: Partial<CueSystem> = {}): CueSystem => ({ pos: [100, 0], startSpeed: { mode: "const", v: 0 }, startSize: { mode: "const", v: 1300 }, startSizeY: { mode: "const", v: 100 }, startRotation: { mode: "const", v: 42 }, stepAge: true, foldFrame: [...frame], foldTurn: 30, cue, ...over });

    it("unfolds a fold in the screen plane under any turn: the frame turned, the authored angle, the sizes as they were", () => {
        for (const turn of [
            [50, 80, 0],
            [0, 180, 0],
            [0, 0, 70],
            [107.3, -240.6, 150.4],
        ] as [number, number, number][]) {
            const s = folded();
            turnSystems([s], turn);
            expect(s.alignFrame).toEqual(turnRows(unityEuler(turn), frame));
            expect([s.alignLocal, s.foldFrame, s.foldTurn, s.storyNeeds]).toEqual([true, null, undefined, undefined]);
            expect(s.startRotation).toEqual({ mode: "const", v: 42 - 30 });
            expect([s.startSize, s.startSizeY]).toEqual([
                { mode: "const", v: 1300 },
                { mode: "const", v: 100 },
            ]);
        }
        const flipped = folded();
        turnSystems([flipped], [0, 180, 0]);
        const g = flipped.alignFrame as number[];
        expect(g[0] * g[4] - g[1] * g[3]).toBeLessThan(0);
        const ranged = folded({ startRotation: { mode: "range", min: 30, max: -330 } });
        turnSystems([ranged], [20, 0, -40]);
        expect(ranged.startRotation).toEqual({ mode: "range", min: 0, max: -360 });
        const bare = folded({ startRotation: undefined, foldTurn: 5e-7 });
        turnSystems([bare], [20, 0, -40]);
        expect([bare.startRotation, bare.alignFrame]).toEqual([undefined, turnRows(unityEuler([20, 0, -40]), frame)]);
        const unset = folded({ startRotation: undefined });
        turnSystems([unset], [20, 0, -40]);
        expect(unset.startRotation).toEqual({ mode: "const", v: -30 });
    });

    it("holds a fold it cannot unfold under a turn off z, and keeps the in-plane rule about z alone", () => {
        const curve: CueSystem["startRotation"] = { mode: "curve", curve: [{ t: 0, v: 42 }] };
        for (const over of [{ foldFrame: null }, { stepAge: false }, { startRotation: curve }, { foldFrame: frame.slice(0, 4) }] as Partial<CueSystem>[]) {
            const s = folded(over);
            turnSystems([s], [50, 80, 0]);
            expect(s.storyNeeds).toEqual([TURN_FOLD_NEED]);
            expect(s.alignFrame).toBeUndefined();
            const tipped = folded(over);
            turnSystems([tipped], [0, 40, 0]);
            expect(tipped.storyNeeds).toEqual([TURN_FOLD_NEED]);
            const flat = folded(over);
            turnSystems([flat], [0, 0, 70]);
            expect(flat.storyNeeds).toBeUndefined();
            expect(flat.alignFrame).toBeUndefined();
            expect(scalarMax(flat.startRotation)).toBeCloseTo(112, 9);
            expect(flat.startSize).toEqual({ mode: "const", v: 1300 });
        }
        const twice = folded({ foldFrame: null, storyNeeds: [TURN_FOLD_NEED] });
        turnSystems([twice], [50, 80, 0]);
        expect(twice.storyNeeds).toEqual([TURN_FOLD_NEED]);
        const framed = folded({ foldFrame: null, alignFrame: [...frame], alignLocal: true });
        turnSystems([framed], [50, 80, 0]);
        expect([framed.storyNeeds, framed.alignFrame, framed.startRotation]).toEqual([undefined, turnRows(unityEuler([50, 80, 0]), frame), { mode: "const", v: 42 }]);
        const view = folded({ alignFrame: [...frame] });
        turnSystems([view], [50, 80, 0]);
        expect([view.alignFrame, view.foldFrame, view.storyNeeds]).toEqual([frame, frame, undefined]);
    });

    it("turns a joint trail's way back to the system's units, and holds the trail under a turn off z", () => {
        const inv = [-0.004, 0, -0.009, 0.03, 0.07, -0.014, 0.008, -0.004, -0.0038];
        const trail = (over: Partial<CueSystem> = {}): CueSystem => ({ pos: [100, 0], startSpeed: { mode: "const", v: 0 }, startSize: { mode: "const", v: 10 }, cue: { ...cue, localQuad: false } as CueSystem["cue"], trail: { joints: { inv: [...inv] } }, depth: { z: 0 }, ...over });
        for (const turn of [
            [0, 0, 60],
            [30, 0, 60],
            [0, 180, 0],
        ] as [number, number, number][]) {
            const s = trail();
            turnSystems([s], turn);
            const r = unityEuler(turn);
            const got = s.trail?.joints?.inv as number[];
            const d = [3, -4, 5];
            const turned = [0, 1, 2].map((i) => r[i][0] * d[0] + r[i][1] * d[1] + r[i][2] * d[2]);
            const back = (m: number[], v: number[]) => [0, 3, 6].map((o) => m[o] * v[0] + m[o + 1] * v[1] + m[o + 2] * v[2]);
            back(got, turned).forEach((v, i) => {
                expect(v).toBeCloseTo(back(inv, d)[i], 12);
            });
            expect(got).not.toEqual(inv);
            expect(s.storyNeeds).toEqual(turn[2] === 60 && turn[0] === 0 ? undefined : [TURN_TRAIL_NEED]);
            const flat = trail({ depth: null });
            turnSystems([flat], turn);
            expect(flat.storyNeeds).toEqual(s.storyNeeds);
        }
        const none = trail({ trail: { joints: { inv: null } }, depth: null });
        turnSystems([none], [30, 0, 60]);
        expect([none.trail?.joints?.inv, none.storyNeeds]).toEqual([null, [TURN_TRAIL_NEED]]);
        const tipped = trail();
        turnSystems([tipped], [0, 40, 0]);
        expect(tipped.storyNeeds).toEqual([TURN_TRAIL_NEED]);
        const plain = trail({ trail: null, depth: null });
        turnSystems([plain], [30, 0, 60]);
        expect(plain.storyNeeds).toBeUndefined();
    });
});

describe("a turned frame in the engine's chain", () => {
    interface Use {
        kind: string;
        name: string;
        turn: number;
        chain: number[][];
        q: number[];
    }
    const zeros = <T>(v: T): T => (v === "-0" ? (-0 as T) : Array.isArray(v) ? (v.map(zeros) as T) : v && typeof v === "object" ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, zeros(x)])) as T) : v);
    const FXT = zeros(TRANSFORM) as unknown as { turns: { turn: number[]; root: number[] }[]; chains: Use[] };
    const links = (u: Use) => u.chain.map((c) => ({ rot: c.slice(0, 4), scale: c.slice(4, 7) }));
    const restFrame = (u: Use) => quatRows(chainTurn(links(u), [0, 0, 0, 1]));
    const quad = (u: Use, over: Partial<CueSystem> = {}): CueSystem => {
        const g = restFrame(u);
        return {
            pos: [0, 0],
            startSpeed: { mode: "const", v: 0 },
            startSize: { mode: "const", v: 100 },
            startRotation: { mode: "const", v: 10 },
            stepAge: true,
            foldFrame: g,
            foldTurn: 0,
            cue: {
                pos3: [0, 0, 0],
                axes3: [
                    [g[0], g[3], g[6]],
                    [g[1], g[4], g[7]],
                ],
                dir3: null,
                localQuad: true,
            },
            ...over,
        } as CueSystem;
    };
    const turnOf = (u: Use) => FXT.turns[u.turn].turn as [number, number, number];

    it("unfolds every fold a script turns onto the engine's frame, entry for entry, when the system carries its chain", () => {
        let entries = 0;
        for (const u of FXT.chains.filter((c) => c.kind === "fold")) {
            const s = quad(u, { turnChain: u.chain });
            turnSystems([s], turnOf(u));
            const want = quatRows(u.q);
            (s.alignFrame as number[]).forEach((v, i) => {
                if (!Object.is(v, want[i])) throw new Error(`${u.name} entry ${i}: ${v} against ${want[i]}`);
                entries += 1;
            });
            expect(s.alignLocal).toBe(true);
        }
        expect(entries).toBe(1152);
    });

    it("turns a framed Local system onto the engine's frame the same way", () => {
        let entries = 0;
        for (const u of FXT.chains.filter((c) => c.kind === "framed")) {
            const s = quad(u, { turnChain: u.chain, foldFrame: null, foldTurn: undefined, alignFrame: restFrame(u), alignLocal: true });
            (s.cue as { localQuad: boolean }).localQuad = false;
            turnSystems([s], turnOf(u));
            expect(s.alignFrame).toEqual(quatRows(u.q));
            entries += 9;
        }
        expect(entries).toBe(180);
    });

    it("walks the effect's own nodes when the system names its node, to the same frame", () => {
        const u = FXT.chains.find((c) => c.kind === "fold" && c.chain.length === 4) as Use;
        const nodes = [...u.chain].reverse().map((c, i) => ({ parent: i === 0 ? null : i - 1, rot: c.slice(0, 4), scale: c.slice(4, 7) }));
        const other = { parent: 0, rot: [0.5, 0.5, 0.5, 0.5], scale: [1, 1, 1] };
        const s = quad(u, { node: nodes.length - 1 });
        turnSystems([s], turnOf(u), [...nodes, other]);
        expect(s.alignFrame).toEqual(quatRows(u.q));
        expect(turnedFrame(quad(u, { node: nodes.length }), FXT.turns[u.turn].root, [...nodes, other])).toBeNull();
        expect(turnedFrame(quad(u, { node: 9 }), FXT.turns[u.turn].root, nodes)).toBeNull();
    });

    it("keeps the older product where no chain is carried, or the chain is not the exported frame's", () => {
        const u = FXT.chains.find((c) => c.kind === "fold" && c.chain.length > 2 && FXT.turns[c.turn].turn[1] !== 0) as Use;
        const turn = turnOf(u);
        const bare = quad(u);
        turnSystems([bare], turn);
        expect(bare.alignFrame).toEqual(turnRows(unityEuler(turn), restFrame(u)));
        const off = restFrame(u).map((v, i) => (i === 0 ? v + 2e-6 : v));
        const other = quad(u, { turnChain: u.chain, foldFrame: off });
        turnSystems([other], turn);
        expect(other.alignFrame).toEqual(turnRows(unityEuler(turn), off));
        const near = restFrame(u).map((v, i) => (i === 0 ? v + 5e-7 : v));
        const close = quad(u, { turnChain: u.chain, foldFrame: near });
        turnSystems([close], turn);
        expect(close.alignFrame).toEqual(quatRows(u.q));
        expect(turnedFrame({ ...quad(u, { turnChain: u.chain }), foldFrame: null }, FXT.turns[u.turn].root)).toBeNull();
    });

    it("takes the root's rotation from the script: a chain whose root is turned in the prefab gives the same frame", () => {
        const u = FXT.chains.find((c) => c.kind === "fold" && c.chain.length > 2) as Use;
        const spun = u.chain.map((c, i) => (i === u.chain.length - 1 ? [0, 0, 1e-8, 1, ...c.slice(4)] : c));
        const s = quad(u, { turnChain: spun });
        turnSystems([s], turnOf(u));
        expect(s.alignFrame).toEqual(quatRows(u.q));
    });
});
