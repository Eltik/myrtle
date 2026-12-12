import { describe, expect, it } from "vitest";
import type { BgEffect } from "#/lib/story/bgeffect";
import { bgPicture } from "#/lib/story/bgeffect.test.helpers";
import type { StoryCommand } from "#/types/generated/StoryCommand";
import type { StoryScript } from "#/types/generated/StoryScript";
import { createEngine, HANDLED_KINDS } from "./engine";

const RAIN = { url: "/spine/avg/effects/background/avg_rain_02/avg_rain_02[particles].json", stem: "avg_rain_02", fadeType: 0 };
const SNOW = { url: "/spine/avg/effects/background/avg_snow_01/avg_snow_01[particles].json", stem: "avg_snow_01", fadeType: null };

function script(commands: Array<Partial<StoryCommand> & { kind: string }>, effects: StoryScript["assets"]["effects"] | null = { $eb_rain: RAIN, $eb_snow: SNOW }): StoryScript {
    return {
        id: "t",
        name: "t",
        groupId: "g",
        wordCount: 0,
        commands: commands.map((c, i) => ({ args: {}, line: i + 1, ...c })) as StoryCommand[],
        assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, ...(effects ? { effects } : {}) },
    } as StoryScript;
}

const text = (t: string) => ({ kind: "text", text: t });
const bg = (args: Record<string, string>) => ({ kind: "bgeffect", args });
const wait = (time: string) => ({ kind: "delay", args: { time } });

/** The picture a halt's state draws once every callback still waiting has landed, by name. */
function settledPicture(fx: Record<string, BgEffect> | undefined): string[] {
    const named = new Map(Object.values(fx ?? {}).map((e) => [e.seq, e.name]));
    return [...bgPicture(fx ?? {}, Number.POSITIVE_INFINITY)]
        .filter(([, st]) => st.kind !== "dead")
        .map(([seq, st]) => `${named.get(seq)} ${st.kind}`)
        .sort();
}

const lastFx = (r: { timeline: { state: { bgEffects: Record<string, BgEffect> } }[] }) => r.timeline.at(-1)?.state.bgEffects ?? {};

describe("[bgeffect]", () => {
    it("is handled: it shows on its layer and a bare clear (act14mini_st03 line 40) destroys it", () => {
        expect(HANDLED_KINDS.has("bgeffect")).toBe(true);
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1" }), text("a"), bg({}), text("b"), text("c")]), { nickname: "D" });
        const a = e.step();
        expect(lastFx(a).bg1).toMatchObject({ stem: "avg_rain_02", layer: 1, seq: 1 });
        expect(settledPicture(lastFx(e.step()))).toEqual([]);
        expect(lastFx(e.step())).toEqual({});
        expect(e.unhandledKinds).toEqual({});
    });

    it("a layered fade (act19mini_st04 line 518) whose prefab's hide leaves it drawn outlives a clear with no layer, which walks the dictionary it left", () => {
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1" }), text("a"), bg({ fadetime: "3", layer: "1" }), text("b"), text("c"), bg({}), text("d")]), { nickname: "D" });
        e.step();
        expect(settledPicture(lastFx(e.step()))).toEqual(["$eb_rain orphan"]);
        e.step();
        expect(settledPicture(lastFx(e.step()))).toEqual(["$eb_rain orphan"]);
    });

    it("a faded effect whose prefab's hide ends it leaves the state once its hide has surely played out, so a replay never loads it", () => {
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1" }), text("a"), bg({ fadetime: "3", layer: "1" }), text("b"), wait("14"), text("c"), text("d")], { $eb_rain: { ...RAIN, fadeType: 3 } }), { nickname: "D" });
        e.step();
        expect(settledPicture(lastFx(e.step()))).toEqual(["$eb_rain orphan"]);
        e.step();
        expect(lastFx(e.step())).toEqual({});
    });

    it("main_16-11_end line 609: an [imgeffect] makes its prefab with the picture for its quads, survives a [bgeffect] clear-all, and a bare one destroys it at once", () => {
        const SCREEN = { url: "/spine/avg/effects/image/avg_066_screen_distortion/avg_066_screen_distortion[particles].json", stem: "avg_066_screen_distortion", fadeType: 0 };
        const sc = script([{ kind: "imgeffect", args: { name: "$ib_screendistortion", image: "66_i09" } }, text("a"), bg({}), text("b"), { kind: "imgeffect" }, text("c")], { $ib_screendistortion: SCREEN });
        sc.assets.images = { "66_i09": "/assets/avg/imgs/66_i09.png" };
        const e = createEngine(sc, { nickname: "D" });
        const shown = lastFx(e.step())["^img"];
        expect(shown).toMatchObject({ url: SCREEN.url, image: "/assets/avg/imgs/66_i09.png", layer: 0, x: 0, y: 0, fadeIn: 0 });
        expect(shown?.gone).toBeUndefined();
        expect(lastFx(e.step())["^img"]?.held).toBe(true);
        expect(lastFx(e.step())).toEqual({});
        expect(e.unhandledKinds.imgeffect).toBeUndefined();
    });

    it("an [imgeffect] picture that does not resolve still makes the prefab, counted; its layer is read by the engine", () => {
        const SCREEN = { url: "/u.json", stem: "s", fadeType: 0 };
        const e = createEngine(script([{ kind: "imgeffect", args: { name: "$ib_x", image: "nope", layer: "2" } }, text("a")], { $ib_x: SCREEN }), { nickname: "D" });
        expect(lastFx(e.step())["^img"]?.image).toBeNull();
        expect(e.unhandledKinds["imgeffect:image"]).toBe(1);
        expect(e.unhandledKinds["imgeffect:layer"]).toBeUndefined();
    });

    it("an [imgeffect] layer is an int, default 1, rounding half to even", () => {
        const SCREEN = { url: "/u.json", stem: "s", fadeType: 0 };
        const layerOf = (args: Record<string, string>) => (lastFx(createEngine(script([{ kind: "imgeffect", args: { name: "$ib_x", ...args } }, text("a")], { $ib_x: SCREEN }), { nickname: "D" }).step())["^img"] as { imgLayer?: number } | undefined)?.imgLayer;
        expect([layerOf({}), layerOf({ layer: "2.5" }), layerOf({ layer: "3.5" }), layerOf({ layer: "1.4" })]).toEqual([1, 2, 4, 1]);
    });

    it("an [avgdisplay] effect's layer is an int, default 1, rounding half to even (`AVGDisplayableHolder.Display`)", () => {
        const layerOf = (args: Record<string, string>) => {
            const e = createEngine(script([{ kind: "avgdisplay", args: { id: "1", name: "$e_spark", slot: "bgover", style: "effect", ...args } }, text("a")], { $e_spark: SPARK }), { nickname: "D" });
            return e.step().timeline.at(-1)?.state.displayFx?.["1"]?.layer;
        };
        expect([layerOf({}), layerOf({ layer: "2.5" }), layerOf({ layer: "3.5" }), layerOf({ layer: "1.6" })]).toEqual([1, 2, 4, 2]);
    });

    it("[glitchtween] (a charslot glitch material tween, drawn by nothing) is refused by name and changes no effect", () => {
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1" }), { kind: "glitchtween", args: { slot: "m", glitchto: "bluescreen_middle", duration: "0.5" } }, text("a")]), { nickname: "D" });
        expect(Object.keys(lastFx(e.step()))).toHaveLength(1);
        expect(e.unhandledKinds).toEqual({ glitchtween: 1 });
    });

    describe("the engine's picture, every halt passed lasting until its callbacks land (A on layer 1, B delay=2, a halt, then)", () => {
        const fx = { $a: { url: "/a.json", stem: "a", fadeType: 0 }, $b: { url: "/b.json", stem: "b", fadeType: 0 }, $c: { url: "/c.json", stem: "c", fadeType: 0 } };
        const setup = [bg({ name: "$a", layer: "1" }), text("0"), bg({ name: "$b", layer: "1", delay: "2" }), text("1")];
        const end = (then: Array<Partial<StoryCommand> & { kind: string }>) => {
            const e = createEngine(script([...setup, ...then, text("2"), text("3")], fx), { nickname: "D" });
            e.step();
            e.step();
            const at = e.step();
            return { at: settledPicture(lastFx(at)), later: settledPicture(lastFx(e.step())) };
        };

        it("a clear takes B, which landed during the halt", () => {
            expect(end([bg({})])).toEqual({ at: [], later: [] });
        });

        it("a second delayed replacement C replaces B, which landed during the halt", () => {
            expect(end([bg({ name: "$c", layer: "1", delay: "1" })])).toEqual({ at: ["$c current"], later: ["$c current"] });
        });

        it("a fadeType-0 layered hide orphans B", () => {
            expect(end([bg({ layer: "1", fadetime: "1" })])).toEqual({ at: ["$b orphan"], later: ["$b orphan"] });
        });
    });

    it("a callback due as a timed wait ends runs before the next command: DOTween's Update precedes the runner's coroutine", () => {
        for (const ratio of [1, 0.5]) {
            const e = createEngine(script([bg({ name: "$eb_rain", layer: "1", delay: "1" }), wait(String(1 / ratio)), bg({ layer: "1" }), text("x")]), { nickname: "D", animateRatio: ratio });
            expect(settledPicture(lastFx(e.step())), `ratio ${ratio}`).toEqual([]);
        }
    });

    it("forward play and a jump list the same issues at every halt, whatever waits, clears and replacements follow a delay", () => {
        const fx = { $a: { url: "/a.json", stem: "a", fadeType: 0 }, $b: { url: "/b.json", stem: "b", fadeType: 3 }, $c: { url: "/c.json", stem: "c", fadeType: 2 }, $d: { url: "/d.json", stem: "d", fadeType: 1 } };
        const variants: Record<string, Array<Partial<StoryCommand> & { kind: string }>> = {
            twoDelayedSameStep: [bg({ name: "$a", layer: "1" }), text("1"), bg({ name: "$b", layer: "1", delay: "2" }), bg({ name: "$c", layer: "1", delay: "3" }), text("2"), text("3"), text("4")],
            delayedThenClear: [bg({ name: "$a", layer: "1" }), text("1"), bg({ name: "$b", layer: "1", delay: "2" }), text("2"), bg({ layer: "1", fadetime: "1" }), text("3"), text("4")],
            delayedBlockingWait: [bg({ name: "$a", layer: "1" }), text("1"), bg({ name: "$b", layer: "1", delay: "2" }), wait("3"), text("2"), text("3")],
            replaceDelayedBeforeDue: [bg({ name: "$a", layer: "1" }), text("1"), bg({ name: "$b", layer: "1", delay: "5" }), text("2"), bg({ name: "$d", layer: "1", delay: "1" }), text("3"), text("4")],
            whitw2Line80: [text("0"), bg({ name: "$a", layer: "1", flip: "1" }), bg({ name: "$b", layer: "1", flip: "1", delay: "1" }), wait("0.5"), wait("4"), text("1"), text("2")],
            act38st04: [text("0"), bg({ name: "$a", layer: "1", flip: "1" }), bg({ name: "$b", layer: "1", flip: "1", delay: "1" }), wait("1"), text("1"), text("2")],
            act21side0972: [bg({ name: "$a", layer: "1" }), text("a"), bg({ delay: "1", flip: "1", layer: "1", name: "$b" }), wait("0.4"), text("b"), wait("2"), text("c")],
            clearAllDuringDelay: [bg({ name: "$a", layer: "1" }), text("1"), bg({ name: "$b", layer: "1", delay: "2" }), bg({}), text("2"), text("3")],
        };
        const show = (f: Record<string, BgEffect> | undefined) =>
            JSON.stringify(
                Object.entries(f ?? {})
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([k, v]) => [k, v.name, v.at, v.cuts]),
            );
        for (const [name, cmds] of Object.entries(variants)) {
            const sc = script(cmds, fx);
            const e = createEngine(sc, { nickname: "D" });
            let n = 0;
            for (let r = e.step(); r.halt.kind !== "end"; r = e.step(), n++) {
                expect(show(lastFx(createEngine(sc, { nickname: "D" }).goTo(n, {}))), `${name} halt ${n}`).toEqual(show(lastFx(r)));
            }
        }
        const e = createEngine(script(variants.whitw2Line80, fx), { nickname: "D" });
        e.step();
        expect(Object.keys(lastFx(e.step()))).toEqual(["bg2"]);
    });

    it("the halt's frame says how long ago each issue and cut happened, which is all a stage built there reads", () => {
        const s = script([bg({ name: "$eb_rain", layer: "1" }), text("a"), bg({ delay: "1", flip: "1", layer: "1", name: "$eb_snow" }), wait("0.4"), text("b"), wait("2"), text("c")]);
        const inside = lastFx(createEngine(s, { nickname: "D" }).goTo(1, {}));
        expect(inside.bg2.at).toBeCloseTo(-0.4, 9);
        expect(inside.bg2.delay).toBe(1);
        expect(settledPicture(inside)).toEqual(["$eb_snow current"]);
        expect(bgPicture(inside, 0).get(1)?.kind).toBe("current");
        expect(bgPicture(inside, 0.6).get(2)?.kind).toBe("current");
        expect(Object.keys(lastFx(createEngine(s, { nickname: "D" }).goTo(2, {})))).toEqual(["bg2"]);
    });

    it("the end of the script drops what is surely gone, as every other step does", () => {
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1" }), text("a"), bg({ name: "$eb_snow", layer: "1" })]), { nickname: "D" });
        e.step();
        expect(e.step().halt.kind).toBe("end");
        const end = e.step();
        expect(end.halt.kind).toBe("end");
        expect(Object.keys(lastFx(end))).toEqual(["bg2"]);
        expect(lastFx(end).bg2.held).toBe(true);
    });

    it("a blocking [bgeffect] never waits: the panel reads no `block`; a named fade fades in over its raw fadetime", () => {
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1", fade: "true", fadetime: "2", block: "true" }), bg({ layer: "1", fadetime: "1.5", block: "true" }), text("a")]), { nickname: "D", animateRatio: 2 });
        const r = e.step();
        expect(lastFx(r).bg1.fadeIn).toBe(2);
        expect(r.timeline.reduce((s, f) => s + (f.blocking ? f.transitionSec : 0) + f.holdSec, 0)).toBe(0);
    });

    it("an unexported effect or a backend without the map is unresolved, never a throw", () => {
        const e = createEngine(script([bg({ name: "$eb_dim_openeye", layer: "1" }), text("a")]), { nickname: "D" });
        expect(lastFx(e.step())).toEqual({});
        expect(e.unresolvedAssets).toEqual([{ kind: "effect", name: "$eb_dim_openeye" }]);
        const old = createEngine(script([bg({ name: "$eb_rain", layer: "1" }), text("a")], null), { nickname: "D" });
        expect(old.step().halt.kind).toBe("line");
        expect(old.unresolvedAssets).toEqual([{ kind: "effect", name: "$eb_rain" }]);
    });

    it("reports no sub-argument the client reads, nor `duration`, which it never reads", () => {
        const e = createEngine(script([bg({ name: "$eb_rain", layer: "1", flip: "1", movetime: "5", movedelay: "1", xto: "0", yto: "0", duration: "1" }), text("a")]), { nickname: "D" });
        e.step();
        expect(e.unhandledKinds).toEqual({});
    });

    it("act28side_st02 line 828: a move needs both ends; yto=-1 or xto=-1 is no move", () => {
        const move = (args: Record<string, string>) => lastFx(createEngine(script([bg({ layer: "1", movetime: "3", name: "$eb_rain", x: "-30", ...args }), text("a")]), { nickname: "D" }).step()).bg1?.move;
        expect(move({ xto: "0", yto: "0" })).toEqual({ to: [0, 0], sec: 3 });
        expect(move({ xto: "0", yto: "-1" })).toBeUndefined();
        expect(move({ xto: "-1", yto: "0" })).toBeUndefined();
    });

    it("act47side_08_end's avg_v068_dissolve_01 hidden over 1 s stays in the state long past the fade plus 10 s, where a fadeType 3 hide is let go", () => {
        const DIS = { url: "/spine/avg/effects/background/avg_v068_dissolve_01/avg_v068_dissolve_01[particles].json", stem: "avg_v068_dissolve_01", fadeType: 4 };
        const stays = (fadeType: number) => {
            const cmds = [bg({ name: "$eb_068cg_dissolve", layer: "1" }), text("a"), bg({ fade: "true", fadetime: "1", layer: "1" }), wait("2"), bg({ name: "$eb_rain", layer: "2" }), wait("2"), text("b"), wait("1")];
            for (let i = 0; i < 12; i++) cmds.push(text(`s${i}`), wait("1.5"));
            cmds.push(text("c"), bg({ layer: "1" }), text("d"));
            const e = createEngine(script(cmds, { $eb_068cg_dissolve: { ...DIS, fadeType }, $eb_rain: RAIN }), { nickname: "D" });
            const out: boolean[] = [];
            for (let k = 0; k < 16 && !e.atEnd; k++) out.push(Object.values(lastFx(e.step())).some((x) => x.stem === "avg_v068_dissolve_01"));
            return out;
        };
        const animator = stays(4);
        expect(animator.length).toBeGreaterThanOrEqual(15);
        expect(animator.every(Boolean)).toBe(true);
        const emission = stays(3);
        expect(emission.slice(0, 5).every(Boolean)).toBe(true);
        expect(emission.at(-1)).toBe(false);
    });
});

const SPARK = { url: "/spine/avg/effects/fx/avg_daoguang_spark_01_mid/avg_daoguang_spark_01_mid[particles].json", stem: "avg_daoguang_spark_01_mid", fadeType: null };

describe("[effect]", () => {
    it("is handled: a one-shot appears from its command on, beside the layered effects, and is held in later steps", () => {
        expect(HANDLED_KINDS.has("effect")).toBe(true);
        const e = createEngine(script([{ kind: "bgeffect", args: { name: "$eb_rain", layer: "1" } }, { kind: "delay", args: { time: "0.5" } }, { kind: "effect", args: { name: "$e_spark", layer: "2", x: "100", delay: "0.2" } }, text("a"), text("b")], { $eb_rain: RAIN, $e_spark: SPARK }), { nickname: "D" });
        const a = e.step();
        const shots = a.timeline.map((f) => Object.keys(f.state.bgEffects).filter((k) => k.startsWith("!")));
        expect(shots.at(0)).toEqual([]);
        expect(shots.at(-1)).toEqual(["!2"]);
        expect(a.timeline.at(-1)?.state.bgEffects["!2"]).toMatchObject({ stem: "avg_daoguang_spark_01_mid", layer: 2, x: 100, shot: { delay: 0.2, turn: [0, 0, 0] } });
        expect(a.timeline.at(-1)?.state.bgEffects.bg1).toBeDefined();
        const b = e.step();
        expect(Object.keys(b.timeline.at(-1)?.state.bgEffects ?? {}).sort()).toEqual(["!2", "bg1"]);
        expect(b.timeline.at(-1)?.state.bgEffects["!2"].shot?.held).toBe(true);
        expect(e.unhandledKinds).toEqual({});
    });

    it("a bare `[effect]` clears every one-shot and leaves the layered effects", () => {
        const e = createEngine(script([{ kind: "bgeffect", args: { name: "$eb_rain", layer: "1" } }, { kind: "effect", args: { name: "$e_spark" } }, { kind: "effect", args: { name: "$e_spark", layer: "2" } }, text("a"), { kind: "effect", args: {} }, text("b")], { $eb_rain: RAIN, $e_spark: SPARK }), { nickname: "D" });
        expect(Object.keys(e.step().timeline.at(-1)?.state.bgEffects ?? {}).sort()).toEqual(["!2", "!3", "bg1"]);
        expect(Object.keys(e.step().timeline.at(-1)?.state.bgEffects ?? {})).toEqual(["bg1"]);
        expect(e.unhandledKinds).toEqual({});
    });

    it("a replay to before its command has no one-shot, one to a later step lands on the same held one as walking", () => {
        const s = script([text("a"), { kind: "effect", args: { name: "$e_spark" } }, text("b"), text("c")], { $e_spark: SPARK });
        const walked = createEngine(s, { nickname: "D" });
        const states = [walked.step(), walked.step(), walked.step()].map((r) => r.timeline.at(-1)?.state.bgEffects);
        expect(states[0]).toEqual({});
        for (const i of [0, 2]) expect(createEngine(s, { nickname: "D" }).goTo(i, {}).timeline.at(-1)?.state.bgEffects).toEqual(states[i]);
        expect(states[2]?.["!1"].shot?.held).toBe(true);
    });

    it("a replay landing on the step that issued it meets it as it stands at the halt: held, aged by the waits after its command", () => {
        const s = script([text("a"), { kind: "bgeffect", args: { name: "$eb_rain", layer: "1" } }, { kind: "delay", args: { time: "0.4" } }, { kind: "effect", args: { name: "$e_spark", delay: "0.1" } }, { kind: "delay", args: { time: "0.3" } }, { kind: "delay", args: { time: "0.2" } }, text("b")], {
            $eb_rain: RAIN,
            $e_spark: SPARK,
        });
        const landed = createEngine(s, { nickname: "D", animateRatio: 2 }).goTo(1, {}).timeline.at(-1)?.state.bgEffects ?? {};
        expect(landed["!2"].shot?.held).toBe(true);
        expect(landed["!2"].elapsed).toBeCloseTo(1, 9);
        expect(landed.bg1.held).toBe(true);
        expect(landed.bg1.at).toBeCloseTo(-1.8, 9);
        const walked = createEngine(s, { nickname: "D", animateRatio: 2 });
        walked.step();
        const live = walked.step().timeline.at(-1)?.state.bgEffects ?? {};
        expect(live["!2"].shot?.held).toBeUndefined();
        expect(live["!2"].elapsed).toBeUndefined();
    });

    it("an unexported prefab is unresolved and nothing is counted for its move", () => {
        const e = createEngine(script([{ kind: "effect", args: { name: "$e_slash_01_l", xto: "100", yto: "0" } }, text("a")], { $e_spark: SPARK }), { nickname: "D" });
        expect(e.step().timeline.at(-1)?.state.bgEffects).toEqual({});
        expect(e.unresolvedAssets).toEqual([{ kind: "effect", name: "$e_slash_01_l" }]);
        expect(e.unhandledKinds).toEqual({});
    });
});
