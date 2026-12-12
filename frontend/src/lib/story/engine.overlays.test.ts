import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import { type Key, STAMP_CLIP, STAMP_CLIP_END, sampleBaked, sampleCurve, stampFrom } from "./animtext";
import { SLOT_X } from "./canvas";
import { CHAOS_DEFAULT_FADE, chaosMix, EASE_SMOOTH_STEP, smoothStep } from "./displays";
import { EASE_OUT_CUBIC } from "./ease";
import { createEngine, HANDLED_KINDS, settled } from "./engine";
import type { SceneState } from "./scene";

function script(commands: Array<{ kind: string; args?: Record<string, string>; text?: string }>, assets: Partial<StoryScript["assets"]> = {}): StoryScript {
    return {
        id: "t",
        name: "t",
        groupId: "g",
        wordCount: 0,
        keyCase: "exact",
        commands: commands.map((c, i) => ({ kind: c.kind, args: c.args ?? {}, text: c.text, line: i + 1 })),
        assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, ...assets },
    };
}

const STAMP_ARGS = { block: "false", id: "at1", name: "group_location_stamp", pos: "-400,-200", style: "avg_both" };

describe("[animtext] location stamp", () => {
    const only = (r: { timeline: Array<{ state: { stamps?: Record<string, unknown> } }> }) => Object.values(r.timeline.at(-1)?.state.stamps ?? {}) as Array<{ main: string; age?: number; seq: number }>;

    it("splits <p=1>/<p=2> into the heavy and medium lines, places it at pos, and never holds the reader", () => {
        const s = script([{ kind: "animtext", args: STAMP_ARGS, text: "<p=1>Lungmen, {@nickname}'s office</><p=2>Summer, 1097</>" }, { kind: "delay", args: { time: "3" } }, { kind: "animtextclean" }, { kind: "text", text: "x" }]);
        const e = createEngine(s, { nickname: "Kal" });
        const r = e.step();
        const shown = r.timeline.find((f) => Object.keys(f.state.stamps ?? {}).length > 0);
        expect(Object.values(shown?.state.stamps ?? {})[0]).toMatchObject({ template: "group_location_stamp", x: -400, y: -200, main: "Lungmen, Kal's office", sub: "Summer, 1097", showMain: true, showSub: true });
        // `PlaybackPanel._ExecuteAnimText` logs it in the backlog.
        expect(r.logged).toEqual(["Lungmen, Kal's office Summer, 1097"]);
        expect(shown?.holdSec).toBe(3);
        expect(shown?.transitionSec).toBe(0);
        expect(r.clock.filter((c) => c.kind === "stamp")).toEqual([{ at: 0, kind: "stamp", seq: shown && Object.values(shown.state.stamps ?? {})[0].seq, sec: STAMP_CLIP_END }]);
        expect(e.unhandledKinds).toEqual({});
        expect(HANDLED_KINDS.has("animtext") && HANDLED_KINDS.has("animtextclean")).toBe(true);
    });

    it("[animtextclean] runs no executor (2.8.01 and 36.7.22, no Lua hotfix): the stamp plays its own 5 s clip on, and leaves the state once its age at a halt reaches the clip's end", () => {
        const s = script([
            { kind: "animtext", args: STAMP_ARGS, text: "<p=1>Rhodes Island</>" },
            { kind: "delay", args: { time: "3" } },
            { kind: "animtextclean" },
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "1.5" } },
            { kind: "text", text: "b" },
            { kind: "delay", args: { time: "1" } },
            { kind: "text", text: "c" },
            { kind: "text", text: "d" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        expect(only(e.step()).map((x) => [x.main, x.age])).toEqual([["Rhodes Island", 3]]);
        expect(only(e.step()).map((x) => x.age)).toEqual([4.5]);
        expect(only(e.step()).map((x) => x.age)).toEqual([5.5]);
        expect(only(e.step())).toEqual([]);
        expect(e.unhandledKinds).toEqual({});
    });

    it("the style clip decides the lines: avg_only_heavy keeps <p=1>, avg_only_medium keeps <p=2>, an unknown style keeps both", () => {
        const heavy = stampFrom({ ...STAMP_ARGS, style: "avg_only_heavy" }, "<p=1>A</><p=2>B</>", "D", 1);
        const medium = stampFrom({ ...STAMP_ARGS, style: "avg_only_medium" }, "<p=2>B</>", "D", 1);
        const unknown = stampFrom({ ...STAMP_ARGS, style: "nope" }, "<p=1>A</><p=2>B</>", "D", 1);
        expect(heavy).toMatchObject({ showMain: true, showSub: false });
        expect(medium).toMatchObject({ showMain: false, showSub: true, main: "" });
        expect(unknown).toMatchObject({ showMain: true, showSub: true });
        expect(stampFrom(STAMP_ARGS, "", "D", 1)).toBeNull();
    });

    it("a repeat id is another stamp beside the first; `[animtext(clear=true, id)]` cuts every stamp of that id at once, a bare clear cuts all", () => {
        const s = script([
            { kind: "animtext", args: STAMP_ARGS, text: "<p=1>One</>" },
            { kind: "animtext", args: { ...STAMP_ARGS, id: "at2" }, text: "<p=1>Two</>" },
            { kind: "animtext", args: STAMP_ARGS, text: "<p=1>Three</>" },
            { kind: "text", text: "a" },
            { kind: "animtext", args: { clear: "true", id: "at1", block: "true" } },
            { kind: "text", text: "b" },
            { kind: "animtext", args: { clear: "true" } },
            { kind: "text", text: "c" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        expect(only(e.step()).map((x) => x.main)).toEqual(["One", "Two", "Three"]);
        const b = e.step();
        expect(only(b).map((x) => x.main)).toEqual(["Two"]);
        expect(b.timeline.every((f) => f.holdSec === 0 && (f.blocking ? f.transitionSec : 0) === 0)).toBe(true);
        expect(only(e.step())).toEqual([]);
    });

    it("block=true finishes the command on the clip's OnComplete: the reader waits the 5 s clip", () => {
        const s = script([
            { kind: "animtext", args: { ...STAMP_ARGS, block: "true" }, text: "<p=1>One</>" },
            { kind: "text", text: "a" },
        ]);
        expect(createEngine(s, { nickname: "D" }).step().timeline[0].holdSec).toBe(STAMP_CLIP_END);
    });

    it("samples the prefab clip as Unity's Hermite curve: exact on keys, clamped outside, a step on an infinite tangent", () => {
        expect(sampleCurve(STAMP_CLIP.rootAlpha, 0)).toBe(0);
        expect(sampleCurve(STAMP_CLIP.rootAlpha, 0.33333)).toBe(1);
        expect(sampleCurve(STAMP_CLIP.rootAlpha, 2)).toBe(1);
        expect(sampleCurve(STAMP_CLIP.rootAlpha, 4.5)).toBeCloseTo(0.5, 6);
        expect(sampleCurve(STAMP_CLIP.rootAlpha, 9)).toBe(0);
        expect(sampleCurve(STAMP_CLIP.outerSize, 0.83333)).toBe(123);
        const step: Key[] = [
            [0, 0, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
            [1, 1, 0, 0],
        ];
        expect(sampleCurve(step, 0.99)).toBe(0);
        expect(sampleBaked(STAMP_CLIP.startRotZ, 1)).toBe(-47.2);
        expect(sampleBaked(STAMP_CLIP.startRotZ, 0)).toBe(0);
    });
});

describe("[avgdisplay(style=bg)]", () => {
    const assets = { backgrounds: { bg_black: "/bg_black.png" }, imageSizes: { bg_black: { w: 1024, h: 576, ppu: 80 } } } as unknown as Partial<StoryScript["assets"]>;

    it("tweens the holder from afrom to ato over duration, blocks on isblock, and a bare id disposes it", () => {
        const s = script(
            [
                { kind: "avgdisplay", args: { afrom: "0", ato: "0.3", duration: "1", id: "1", isblock: "true", layer: "1", name: "bg_black", slot: "bgover", style: "bg" } },
                { kind: "avgdisplay", args: { afrom: "0.3", ato: "0", block: "false", duration: "0.7", id: "1" } },
                { kind: "avgdisplay", args: { id: "1" } },
                { kind: "text", text: "x" },
            ],
            assets,
        );
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        expect(t[0].state.displays?.["1"]).toMatchObject({ name: "bg_black", slot: "bgover", layer: 1, alpha: 0, w: 1280, h: 720 });
        expect(t[1]).toMatchObject({ transitionSec: 1, blocking: true });
        expect(t[1].state.displays?.["1"].alpha).toBe(0.3);
        expect(t[3]).toMatchObject({ transitionSec: 0.7, blocking: false });
        expect(t[3].state.displays?.["1"].alpha).toBe(0);
        expect(t.at(-1)?.state.displays?.["1"]).toBeUndefined();
    });

    it("_ApplyFadeFeature: act20mini_st01 line 128 fades on OutQuad over its duration; a lone ato fades from 1, a lone afrom to 0, over 0.1 s; equal ends land at once", () => {
        const run = (...fades: Record<string, string>[]) => {
            const s = script([{ kind: "avgdisplay", args: { id: "1", layer: "1", name: "bg_black", slot: "bgover", style: "bg" } }, ...fades.map((args) => ({ kind: "avgdisplay", args: { id: "1", ...args } })), { kind: "text", text: "x" }], assets);
            return createEngine(s, { nickname: "D", animateRatio: 2 })
                .step()
                .timeline.map((f) => f.state.displays?.["1"]);
        };
        const line128 = createEngine(
            script(
                [
                    { kind: "avgdisplay", args: { afrom: "0", ato: "0.3", duration: "1", id: "1", isblock: "true", layer: "1", name: "bg_black", slot: "bgover", style: "bg" } },
                    { kind: "text", text: "x" },
                ],
                assets,
            ),
            { nickname: "D" },
        ).step().timeline;
        expect(line128[1].state.displays?.["1"]).toMatchObject({ alpha: 0.3, alphaSec: 1 });
        const lone = run({ ato: "0.5", duration: "1" });
        expect(lone[2]).toMatchObject({ alpha: 1, alphaSec: 0 });
        expect(lone[3]).toMatchObject({ alpha: 0.5, alphaSec: 2 });
        const quick = run({ afrom: "0.8" });
        expect(quick[2]?.alpha).toBe(0.8);
        expect(quick[3]).toMatchObject({ alpha: 0, alphaSec: 0.2 });
        expect(run({ afrom: "0.4", ato: "0.4", duration: "3" })[3]).toMatchObject({ alpha: 0.4, alphaSec: 0 });
        expect(run({ xto: "100", duration: "1" })[3]).toMatchObject({ alpha: 1, x: 100, alphaSec: 0 });
    });

    it("an unresolved picture is recorded, and animekv waits for prefabs the exporter does not produce", () => {
        const s = script([
            { kind: "avgdisplay", args: { id: "1", name: "bg_black", slot: "bgover", style: "bg" } },
            { kind: "avgdisplay", args: { id: "2", name: "act49side_02", slot: "charover", style: "animekv" } },
            { kind: "avgdisplay", args: { id: "2" } },
            { kind: "text", text: "x" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        expect(e.unresolvedAssets).toEqual([{ kind: "background", name: "bg_black" }]);
        expect(e.unhandledKinds).toEqual({ "avgdisplay:animekv": 1 });
    });
});

describe("[avgdisplay(style=bgeffect|effect)]", () => {
    const GLOW = { url: "/spine/avg/effects/background/avg_042_glow_02/avg_042_glow_02[particles].json", stem: "avg_042_glow_02" };
    const SLASH = { url: "/spine/avg/effects/fx/avg_064_slashscreen_01/avg_064_slashscreen_01[particles].json", stem: "avg_064_slashscreen_01" };
    const assets = { effects: { $eb_glow_l: GLOW, $e_hoshiguma_slashscreen: SLASH }, backgrounds: { bg_black: "/bg_black.png" } } as unknown as Partial<StoryScript["assets"]>;

    it("a kind-keyed asset map gives each style the prefab of its own folder, and nothing from the other one", () => {
        const fx = { effects: { "bgeffect:$x": GLOW, "effect:$y": SLASH }, backgrounds: {} } as unknown as Partial<StoryScript["assets"]>;
        const s = script(
            [
                { kind: "avgdisplay", args: { id: "1", name: "$x", slot: "bgover", style: "bgeffect" } },
                { kind: "avgdisplay", args: { id: "2", name: "$y", slot: "charover", style: "effect" } },
                { kind: "avgdisplay", args: { id: "3", name: "$x", slot: "cgover", style: "effect" } },
                { kind: "text", text: "a" },
            ],
            fx,
        );
        const e = createEngine(s, { nickname: "D" });
        const d = e.step().timeline.at(-1)?.state.displayFx;
        expect(d?.["1"]?.url).toBe(GLOW.url);
        expect(d?.["2"]?.url).toBe(SLASH.url);
        expect(d?.["3"]).toBeUndefined();
    });

    it("main_15-12_end line 285: the prefab stands in its slot at x,y, layer 1 by default, with no fade and no life of its own; a bare id disposes it in the same frame", () => {
        const s = script(
            [
                { kind: "avgdisplay", args: { id: "1", name: "$eb_glow_l", slot: "bgover", style: "bgeffect", x: "-425", y: "20" } },
                { kind: "text", text: "a" },
                { kind: "text", text: "b" },
                { kind: "avgdisplay", args: { id: "1" } },
                { kind: "text", text: "c" },
            ],
            assets,
        );
        const e = createEngine(s, { nickname: "D" });
        const a = e.step().timeline.at(-1)?.state.displayFx?.["1"];
        expect(a).toMatchObject({ name: "$eb_glow_l", url: GLOW.url, slot: "bgover", layer: 1, fadeIn: 0, anchor: { from: [-425, 20], to: [-425, 20], sec: 0 } });
        expect(a?.gone).toBeUndefined();
        expect(e.step().timeline.at(-1)?.state.displayFx?.["1"]).toMatchObject({ seq: a?.seq, held: true });
        expect(e.step().timeline.at(-1)?.state.displayFx).toBeUndefined();
        expect(e.unhandledKinds).toEqual({});
    });

    it("act44side_07_end line 645: an [effect] prefab with no x,y keeps the root's own place; the same prefab on the holder keeps playing; a picture on the id disposes it", () => {
        const s = script(
            [
                { kind: "avgdisplay", args: { id: "1", layer: "1", name: "$e_hoshiguma_slashscreen", slot: "bgover", style: "effect" } },
                { kind: "avgdisplay", args: { id: "1", layer: "2", name: "$e_hoshiguma_slashscreen", slot: "bgover", style: "effect", xfrom: "5", duration: "2", ease: "OutQuad", block: "true" } },
                { kind: "text", text: "a" },
                { kind: "avgdisplay", args: { id: "1", name: "bg_black", slot: "bgover", style: "bg" } },
                { kind: "text", text: "b" },
            ],
            assets,
        );
        const e = createEngine(s, { nickname: "D", animateRatio: 0.5 });
        const r = e.step();
        expect(r.timeline[0].state.displayFx?.["1"]?.anchor).toEqual({ from: [null, null], to: [null, null], sec: 0 });
        expect(r.timeline[1]).toMatchObject({ transitionSec: 1, blocking: true });
        expect(r.timeline[1].state.displayFx?.["1"]).toMatchObject({ seq: r.timeline[0].state.displayFx?.["1"]?.seq, layer: 2, anchor: { from: [5, null], to: [5, null], sec: 1, ease: "OutQuad" } });
        const b = e.step().timeline.at(-1)?.state;
        expect(b?.displayFx).toBeUndefined();
        expect(b?.displays?.["1"]?.name).toBe("bg_black");
    });

    it("the position feature ends on xto, else xfrom, else x; a tweened move and a turned root are not drawn, and a feature line on a shown effect takes it down", () => {
        const shown = (args: Record<string, string>, more: Record<string, string>[] = []) => {
            const lines = [{ id: "1", name: "$eb_glow_l", slot: "bgover", style: "bgeffect", ...args }, ...more].map((a) => ({ kind: "avgdisplay", args: a }));
            const e = createEngine(script([...lines, { kind: "text", text: "a" }], assets), { nickname: "D" });
            const fx = e.step().timeline.at(-1)?.state.displayFx?.["1"];
            return { fx, kinds: e.unhandledKinds };
        };
        expect(shown({ x: "3", xfrom: "5", y: "7", yto: "9" }).fx?.anchor).toEqual({ from: [5, 7], to: [5, 9], sec: 0 });
        expect(shown({ x: "3", xfrom: "5", xto: "8" }).fx?.anchor).toEqual({ from: [5, null], to: [8, null], sec: 0 });
        expect(shown({ y: "7", yfrom: "8" }).fx?.anchor).toEqual({ from: [null, 8], to: [null, 8], sec: 0 });
        expect(shown({ xfrom: "5", duration: "2" })).toMatchObject({ fx: { anchor: { from: [5, null], to: [5, null] } }, kinds: {} });
        expect(shown({ xfrom: "5", xto: "8", duration: "2" })).toEqual({ fx: undefined, kinds: { "avgdisplay:fxMove": 1 } });
        expect(shown({ y: "1", yto: "2", duration: "0.5" })).toEqual({ fx: undefined, kinds: { "avgdisplay:fxMove": 1 } });
        for (const key of ["rox", "roy", "roz"]) expect(shown({ x: "3", [key]: "30" })).toEqual({ fx: undefined, kinds: { "avgdisplay:fxTurn": 1 } });
        expect(shown({ x: "3", rox: "0", roz: "0" })).toMatchObject({ fx: { anchor: { from: [3, null] } }, kinds: {} });
        expect(shown({}, [{ id: "1", name: "$eb_glow_l", slot: "bgover", style: "bgeffect", roy: "90" }])).toEqual({ fx: undefined, kinds: { "avgdisplay:fxTurn": 1 } });
        expect(shown({}, [{ id: "1", x: "40" }])).toEqual({ fx: undefined, kinds: { "avgdisplay:fxFeature": 1 } });
        expect(shown({}, [{ id: "2", x: "40" }]).fx).toBeDefined();
    });

    it("`Display` reads the layer with a default of 1, and a slot's effect under a higher layer's picture or key visual is not drawn", () => {
        const bg = { ...assets, backgrounds: { bg_black: "/bg.png" }, uiPrefabs: { "animekv:kv_a": { url: "/kv.json" } } } as unknown as Partial<StoryScript["assets"]>;
        const run = (lines: Record<string, string>[]) => {
            const e = createEngine(script([...lines.map((a) => ({ kind: "avgdisplay", args: a })), { kind: "text", text: "a" }], bg), { nickname: "D" });
            const state = e.step().timeline.at(-1)?.state;
            return { fx: Object.keys(state?.displayFx ?? {}), pictures: Object.values(state?.displays ?? {}).map((d) => d.layer), kvs: Object.values(state?.kvs ?? {}).map((d) => d.layer), kinds: e.unhandledKinds };
        };
        const fx = (id: string, over: Record<string, string> = {}) => ({ id, name: "$eb_glow_l", slot: "bgover", style: "bgeffect", ...over });
        const pic = (id: string, over: Record<string, string> = {}) => ({ id, name: "bg_black", slot: "bgover", style: "bg", ...over });
        const kv = (id: string, over: Record<string, string> = {}) => ({ id, name: "kv_a", slot: "bgover", style: "animekv", ...over });
        expect(run([pic("p"), kv("k")])).toMatchObject({ pictures: [1], kvs: [1] });
        expect(run([pic("p", { layer: "3" }), kv("k", { layer: "2" })])).toMatchObject({ pictures: [3], kvs: [2] });
        expect(run([pic("p"), fx("f")])).toEqual({ fx: ["f"], pictures: [1], kvs: [], kinds: {} });
        expect(run([fx("f", { layer: "2" }), pic("p", { layer: "2" }), kv("k")])).toMatchObject({ fx: ["f"], kinds: {} });
        // A picture or key visual of a higher layer, shown before the effect or after it.
        expect(run([pic("p", { layer: "2" }), fx("f")])).toEqual({ fx: [], pictures: [2], kvs: [], kinds: { "avgdisplay:fxOrder": 1 } });
        expect(run([fx("f"), pic("p", { layer: "2" })])).toEqual({ fx: [], pictures: [2], kvs: [], kinds: { "avgdisplay:fxOrder": 1 } });
        expect(run([kv("k", { layer: "3" }), fx("f", { layer: "2" })])).toMatchObject({ fx: [], kinds: { "avgdisplay:fxOrder": 1 } });
        expect(run([fx("f", { layer: "2" }), fx("g", { layer: "3" }), kv("k", { layer: "3" })])).toMatchObject({ fx: ["g"], kinds: { "avgdisplay:fxOrder": 1 } });
        expect(run([pic("p", { layer: "5", slot: "charover" }), fx("f")])).toMatchObject({ fx: ["f"], kinds: {} });
        expect(run([fx("f"), kv("k", { layer: "5", slot: "cgover" })])).toMatchObject({ fx: ["f"], kinds: {} });
    });

    it("2.8.01 `_GenSlotFromAlias`: bgover, charover and cgover (or 1, 2, 3), case-sensitive; any other slot makes nothing of any style (main_16-11_end)", () => {
        const e = createEngine(
            script(
                [
                    { kind: "avgdisplay", args: { id: "1", name: "$eb_glow_l", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "2", name: "$eb_glow_l", slot: "cgover", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "3", name: "bg_black", slot: "cgover", style: "bg" } },
                    { kind: "avgdisplay", args: { id: "4", name: "act3mainss_01", slot: "cgover", style: "animekv" } },
                    { kind: "avgdisplay", args: { id: "5", name: "$eb_glow_l", slot: "Bgover", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "6", name: "$eb_glow_l", slot: " 2 ", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "7", name: "$eb_glow_l", slot: "3", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "8", name: "$eb_glow_l", slot: "0", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "9", name: "$eb_glow_l", slot: "4", style: "bgeffect" } },
                    { kind: "avgdisplay", args: { id: "10", name: "$eb_glow_l", slot: "CGover", style: "bgeffect" } },
                    { kind: "text", text: "x" },
                ],
                assets,
            ),
            { nickname: "D" },
        );
        const last = e.step().timeline.at(-1)?.state;
        expect(Object.fromEntries(Object.entries(last?.displayFx ?? {}).map(([k, v]) => [k, v.slot]))).toEqual({ "2": "cgover", "6": "charover", "7": "cgover" });
        expect(last?.displays?.["3"]).toMatchObject({ slot: "cgover", name: "bg_black" });
        expect(last?.kvs?.["4"]).toMatchObject({ slot: "cgover", name: "act3mainss_01" });
        expect(e.unhandledKinds).toEqual({ "avgdisplay:slot": 5, "avgdisplay:animekv": 1 });
    });

    it("2.8.01 `style=character` (`AVGDisplayableCharacterHolder`): the holder's slot takes the sprite over a raw 1 s, with the position and rotation features; counted until drawn", () => {
        const chars = { characters: { avg_npc_1: { bodyUrl: "/n.png" } }, backgrounds: { bg_black: "/bg_black.png" } } as unknown as Partial<StoryScript["assets"]>;
        const s = script(
            [
                { kind: "avgdisplay", args: { id: "c", name: "avg_npc_1", slot: "charover", style: "character", xfrom: "-100", xto: "100", y: "20", roz: "15", duration: "2", block: "true", layer: "2" } },
                { kind: "text", text: "a" },
                { kind: "avgdisplay", args: { id: "c", x: "50" } },
                { kind: "text", text: "b" },
                { kind: "avgdisplay", args: { id: "c", name: "bg_black", slot: "charover", style: "bg" } },
                { kind: "text", text: "c" },
            ],
            chars,
        );
        const e = createEngine(s, { nickname: "D", animateRatio: 0.5 });
        const a = e.step();
        expect(a.timeline[0]).toMatchObject({ transitionSec: 1, blocking: true });
        expect(a.timeline.at(-1)?.state.chars?.c).toMatchObject({ name: "avg_npc_1", slot: "charover", layer: 2, anchor: { from: [-100, 20], to: [100, 20], sec: 1 }, rotation: [0, 0, 15], fadeSec: 1 });
        expect(e.step().timeline.at(-1)?.state.chars?.c?.anchor).toMatchObject({ from: [50, null], to: [50, null] });
        const c = e.step().timeline.at(-1)?.state;
        expect(c?.chars).toBeUndefined();
        expect(c?.displays?.c?.name).toBe("bg_black");
        expect(e.unhandledKinds).toEqual({ "avgdisplay:character": 1 });
    });
});

describe("[spellsticker]", () => {
    const FIRE = { action: "show", alpha: "1", angle: "0", block: "true", id: "spell2", style: "fire", x: "-240", xscale: "1", y: "283", yscale: "1" };

    it("halts for a click like a sticker, with the incantation and its gloss as the line, and the clear takes it down", () => {
        const s = script([
            { kind: "spellsticker", args: FIRE, text: "<p=1>'Sound, return.'</><p=2>'Звук вернись.'</>" },
            { kind: "spellstickerclear", args: { block: "false" } },
            { kind: "text", text: "after" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const r = e.step();
        expect(r.halt).toMatchObject({ kind: "line", surface: "sticker", text: "'Sound, return.'\n'Звук вернись.'" });
        // The script writes y DOWN: fire's 283 lands on the prefab's own -283.9.
        expect(r.timeline.at(-1)?.state.spells?.spell2).toMatchObject({ style: "fire", main: "'Sound, return.'", sub: "'Звук вернись.'", x: -240, y: -283, scaleX: 1, alpha: 1 });
        const next = e.step();
        expect(next.halt).toMatchObject({ kind: "line", text: "after" });
        expect(next.timeline.at(-1)?.state.spells).toBeUndefined();
    });

    it("names its caster from the name-plate sticker the script raises beside it (`hidelog=true`, still up at the halt)", () => {
        // main_17-04_beg lines 796..798.
        const plate = { alignment: "left", block: "false", delay: "0.04", duration: "0.01", hidelog: "true", id: "st1", multi: "true", size: "31", text: "<color=#888888>Sirka</color>", width: "700", x: "240", y: "625" };
        const s = script([
            { kind: "sticker", args: plate },
            { kind: "spellsticker", args: FIRE, text: "<p=1>'Sound, return.'</><p=2>'Звук вернись.'</>" },
            { kind: "sticker", args: { id: "st1" } },
            { kind: "spellsticker", args: FIRE, text: "<p=1>'Silence.'</>" },
            { kind: "text", text: "after" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        // The plate is `block=false`: it stands without a tap and the spell is the first read.
        expect(e.step().halt).toMatchObject({ kind: "line", surface: "sticker", speaker: "Sirka", isNarration: false });
        // With the plate down there is no one to name: narration, as before.
        const bare = e.step().halt;
        expect(bare).toMatchObject({ kind: "line", isNarration: true });
        expect(bare.kind === "line" && bare.speaker).toBeFalsy();
    });

    it("stickers and spells share one container: draw order is creation order, a recycled sticker view keeps its old place", () => {
        const plate = (id: string, text: string) => ({ kind: "sticker", args: { id, block: "false", text, x: "0", y: "0" } });
        const s = script([plate("st1", "one"), plate("st2", "two"), { kind: "spellsticker", args: { ...FIRE, id: "spell1", block: "false" }, text: "<p=1>A</>" }, { kind: "sticker", args: { id: "st1" } }, plate("st3", "three"), plate("st4", "four"), { kind: "text", text: "after" }]);
        const e = createEngine(s, { nickname: "D" });
        let last = e.step();
        while (last.halt.kind !== "line" || last.halt.text !== "after") last = e.step();
        const end = last.timeline.at(-1)?.state;
        expect(end?.stickers?.st2?.obj).toBe(2);
        expect(end?.spells?.spell1?.obj).toBe(3);
        expect(end?.stickers?.st3?.obj).toBe(1);
        expect(end?.stickers?.st4?.obj).toBe(4);
    });

    it("a piece keeps its rich-text tags beside the plain text; a tagless piece carries none and an unfilled one keeps the last", () => {
        const s = script([
            { kind: "spellsticker", args: { ...FIRE, id: "spell1" }, text: "<p=1><color=#ff0000>Red</color> word</><p=2>plain</>" },
            { kind: "spellsticker", args: { ...FIRE, id: "spell1" }, text: "<p=2><i>sub</i></>" },
            { kind: "text", text: "after" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const first = e.step().timeline.at(-1)?.state.spells?.spell1;
        expect(first?.main).toBe("Red word");
        expect(first?.mainRich).toEqual([
            { kind: "color", color: "#ff0000", children: [{ kind: "text", value: "Red" }] },
            { kind: "text", value: " word" },
        ]);
        expect(first?.subRich).toBeUndefined();
        const second = e.step().timeline.at(-1)?.state.spells?.spell1;
        expect(second?.mainRich).toEqual(first?.mainRich);
        expect(second?.sub).toBe("sub");
        expect(second?.subRich).toEqual([{ kind: "inline", tag: "i", children: [{ kind: "text", value: "sub" }] }]);
    });

    it("six sami verses on one id are six reads, each replacing the last", () => {
        const verses = ["A", "B", "C", "D", "E", "F"];
        const s = script(verses.map((v) => ({ kind: "spellsticker", args: { ...FIRE, id: "spell1", style: "sami", x: "-130", y: "0", xscale: "1.3", yscale: "1.3" }, text: `<p=1>${v}</><p=2>${v.toLowerCase()}</>` })));
        const e = createEngine(s, { nickname: "D" });
        const seen: string[] = [];
        for (let r = e.step(); r.halt.kind !== "end"; r = e.step())
            seen.push(
                Object.values(r.timeline.at(-1)?.state.spells ?? {})
                    .map((x) => x.main)
                    .join(),
            );
        expect(seen).toEqual(verses);
    });
});

describe("[cameraeffect(effect=Chaos)]", () => {
    it("keep=true tweens the amount to 1 between the named profiles over fadetime, never blocking; a bare off keeps the pair and falls back over the prefab's 0.4 s", () => {
        const s = script([
            { kind: "cameraeffect", args: { effect: "Chaos", fadetime: "3", from: "chaos_none", keep: "true", to: "chaos_hard" } },
            { kind: "text", text: "a" },
            { kind: "cameraeffect", args: { effect: "Chaos", keep: "false" } },
            { kind: "cameraeffect", args: { amount: "0", block: "true", effect: "Chaos", fadetime: "0" } },
            { kind: "text", text: "b" },
        ]);
        const e = createEngine(s, { nickname: "D", animateRatio: 0.5 });
        const on = e.step().timeline;
        // The caller multiplies `fadetime` by `animateRatio` before `_EnableChaos`.
        expect(on[0].state.chaos).toMatchObject({ from: "chaos_none", to: "chaos_hard", amount: 1, fadeSec: 1.5 });
        expect(on[0]).toMatchObject({ transitionSec: 1.5, blocking: false });
        // The fade rides the state, so the line's frame after it still carries the same tween.
        expect(on[on.length - 1].state.chaos).toEqual(on[0].state.chaos);
        const off = e.step().timeline;
        expect(off[0].state.chaos).toMatchObject({ from: "chaos_none", to: "chaos_hard", amount: 0, fadeSec: CHAOS_DEFAULT_FADE * 0.5 });
        expect(off[0].state.chaos?.seq).toBeGreaterThan(on[0].state.chaos?.seq ?? 0);
        expect(off[1]).toMatchObject({ transitionSec: 0, blocking: false });
        expect(off[1].state.chaos?.fadeSec).toBe(0);
        expect(e.unhandledKinds).toEqual({});
    });

    it("a jump lands on the settled amount: goTo zeroes the fade it would otherwise replay", () => {
        const s = script([
            { kind: "cameraeffect", args: { effect: "Chaos", fadetime: "3", from: "chaos_none", keep: "true", to: "chaos_hard" } },
            { kind: "text", text: "a" },
            { kind: "text", text: "b" },
        ]);
        const g = createEngine(s, { nickname: "D" }).goTo(1, {});
        expect(g.timeline[0].state.chaos).toMatchObject({ amount: 1, fadeSec: 0 });
    });

    it("draws Lerp(from, to, amount) of the profiles, an unknown name being chaos_none", () => {
        const half = chaosMix({ from: "chaos_none", to: "chaos_normal", amount: 1, fadeSec: 0, seq: 1 }, 0.5);
        expect(half.weight).toBe(0.5);
        expect(half.blur).toBeCloseTo(0.542, 6);
        expect(half.center).toEqual([0.5, 0.55]);
        expect(chaosMix({ from: "x", to: "y", amount: 1, fadeSec: 0, seq: 1 }, 1).weight).toBe(0);
        expect(smoothStep(0.5)).toBe(0.5);
        expect(smoothStep(0.25)).toBeCloseTo(0.15625, 10);
    });
});

describe("client constants adopted", () => {
    const CHARS = { a: { bodyUrl: "/a.png" }, b: { bodyUrl: "/b.png" } };

    it("[character] without fadetime fades over 0.15 s, the literal `_ExecuteCharacter` passes to CalculateFadetime, and scales with the speed setting", () => {
        const s = script([{ kind: "character", args: { name: "a" } }, { kind: "character" }, { kind: "text", text: "x" }], { characters: CHARS });
        const t = createEngine(s, { nickname: "D", animateRatio: 2 }).step().timeline;
        expect(t[0].transitionSec).toBeCloseTo(0.3, 10);
        expect(t[1].transitionSec).toBeCloseTo(0.3, 10);
    });

    it("an up or down entrance starts a side slot from x 0 of the panel, `_GenPosition` adding the slot's own x only on left and right", () => {
        const s = script(
            [
                { kind: "character", args: { name: "a", name2: "b", enter: "down", enter2: "left", fadetime: "1" } },
                { kind: "text", text: "x" },
            ],
            { characters: CHARS },
        );
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        expect(t[0].state.slots.l).toMatchObject({ x: 0 - SLOT_X.l, y: -1072 });
        expect(t[0].state.slots.r).toMatchObject({ x: -1152, y: 0 });
        expect(t[1]).toMatchObject({ transitionSec: 1, ease: EASE_OUT_CUBIC });
        expect(t[1].state.slots.l).toMatchObject({ x: 0, y: 0 });
    });

    it("focusout keeps its scripted duration at any reader speed, on SmoothStep; skip still cuts it", () => {
        const cmds = [
            { kind: "focusout", args: { type: "bg", from: "0", to: "1", duration: "2", block: "true" } },
            { kind: "text", text: "x" },
        ];
        const fast = createEngine(script(cmds), { nickname: "D", animateRatio: 0.5 }).step().timeline;
        expect(fast[1]).toMatchObject({ transitionSec: 2, blocking: true, ease: EASE_SMOOTH_STEP });
        const skip = createEngine(script(cmds), { nickname: "D", animateRatio: 0 }).step().timeline;
        expect(skip[1].transitionSec).toBe(0);
    });

    it("guide and skip-marker commands are no-ops, not unhandled", () => {
        const kinds = ["skipnode", "skiptothis", "tutorial", "gotopage", "startbattle", "warp", "duration", "fadetime"];
        const e = createEngine(script([...kinds.map((kind) => ({ kind, args: { mode: "skip" } })), { kind: "text", text: "x" }]), { nickname: "D" });
        expect(e.step().halt).toMatchObject({ kind: "line", text: "x" });
        expect(e.unhandledKinds).toEqual({});
        for (const k of kinds) expect(HANDLED_KINDS.has(k)).toBe(true);
    });
});

describe("[spellsticker] lifetime (2.8.01 `AVGSpellStickerPanel`)", () => {
    const shown = (r: { timeline: Array<{ state: { spells?: Record<string, { hidden?: true; main: string }> } }> }) =>
        Object.entries(r.timeline.at(-1)?.state.spells ?? {})
            .filter(([, v]) => !v.hidden)
            .map(([k, v]) => `${k}:${v.main}`);

    it("the tap that finishes a blocking sticker hides it (kept, so a re-show keeps its transform); a non-blocking one stands until hidden or cleared", () => {
        const s = script([
            { kind: "spellsticker", args: { block: "true", id: "spell1", x: "-130", y: "40", xScale: "1.3", angle: "10", alpha: "0.5" }, text: "<p=1>A</><p=2>a</>" },
            { kind: "spellsticker", args: { id: "spell2", style: "fire", alpha: "2" }, text: "<p=1>B</>" },
            { kind: "text", text: "later" },
            { kind: "spellsticker", args: { id: "spell1", block: "true" }, text: "<p=1>C</>" },
            { kind: "spellsticker", args: { id: "spell2", action: "HIDE" } },
            { kind: "spellstickerclear" },
            { kind: "text", text: "end" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const first = e.step();
        expect(first.halt).toMatchObject({ kind: "line", surface: "sticker", text: "A\na", autoSec: 1.75 });
        expect(first.unlogged).toBe(true);
        // `style` defaults to sami; `y` is written down and lands negated.
        expect(first.timeline.at(-1)?.state.spells?.spell1).toMatchObject({ style: "sami", x: -130, y: -40, scaleX: 1.3, scaleY: 1, angle: 10, alpha: 0.5 });
        const later = e.step();
        expect(shown(later)).toEqual(["spell2:B"]);
        expect(later.timeline.at(-1)?.state.spells?.spell2?.alpha).toBe(1);
        expect(later.timeline.at(-1)?.state.spells?.spell1?.hidden).toBe(true);
        const again = e.step();
        // The reused sticker keeps every transform the command omits and the sub text no piece fills.
        expect(again.timeline.at(-1)?.state.spells?.spell1).toMatchObject({ main: "C", sub: "a", x: -130, y: -40, scaleX: 1.3, angle: 10, alpha: 0.5 });
        expect(shown(again)).toEqual(["spell1:C", "spell2:B"]);
        const end = e.step();
        expect(end.timeline.at(-1)?.state.spells).toBeUndefined();
        expect(e.unhandledKinds).toEqual({ "spellsticker:prefab": 3 });
    });

    it("a new style on a cached id orphans the old sticker (never destroyed, not cleared); an empty id or an unknown style shows nothing, and its block waits the base time (the clip length is zeroed first)", () => {
        const s = script([
            { kind: "spellsticker", args: { id: "s", style: "fire" }, text: "<p=1>F</>" },
            { kind: "spellsticker", args: { id: "s", style: "SAMI" }, text: "<p=1>S</>" },
            { kind: "spellsticker", args: { id: "", style: "sami", block: "true" }, text: "<p=1>X</>" },
            { kind: "spellsticker", args: { id: "t", style: "ice", block: "true" }, text: "<p=1>X</>" },
            { kind: "spellstickerclear", args: { block: "true" } },
            { kind: "text", text: "end" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const r = e.step();
        expect(shown(r).sort()).toEqual(["s:S", expect.stringMatching(/^~s#\d+:F$/)]);
        expect(r.halt).toMatchObject({ kind: "line", text: "", autoSec: 0 });
        const cleared = e.step();
        expect(shown(cleared)).toEqual([expect.stringMatching(/^~s#\d+:F$/)]);
        expect(cleared.halt).toMatchObject({ kind: "line", text: "", surface: "sticker" });
        expect(cleared.unlogged).toBe(true);
        expect(e.unhandledKinds).toMatchObject({ "spellsticker:noid": 1, "spellsticker:style": 1 });
    });

    it("`action=hide` hides at once and keeps the sticker cached; a blocking hide waits a tap with the base auto wait, not the last clip", () => {
        const s = script([
            { kind: "spellsticker", args: { id: "s", style: "fire" }, text: "<p=1>F</>" },
            { kind: "spellsticker", args: { id: "s", action: "hide", block: "true" } },
            { kind: "text", text: "end" },
        ]);
        const r = createEngine(s, { nickname: "D" }).step();
        expect(r.timeline.at(-1)?.state.spells?.s).toMatchObject({ main: "F", hidden: true });
        expect(r.halt).toMatchObject({ kind: "line", text: "", surface: "sticker", autoSec: 0 });
        expect(r.unlogged).toBe(true);
    });

    it("forward play and a jump land on the same spells", () => {
        const s = script([
            { kind: "spellsticker", args: { id: "spell1", block: "true" }, text: "<p=1>A</>" },
            { kind: "spellsticker", args: { id: "spell2", style: "fire" }, text: "<p=1>B</>" },
            { kind: "text", text: "one" },
            { kind: "text", text: "two" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const forward = [e.begin(), e.step(), e.step()].map((r) => settled(r.timeline.at(-1)?.state as SceneState).spells);
        const jumps = [0, 1, 2].map((h) => createEngine(s, { nickname: "D" }).goTo(h, {}).timeline[0].state.spells);
        expect(jumps).toEqual(forward);
    });
});
