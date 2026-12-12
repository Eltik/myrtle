/**
 * The commands that needed no exported Unity data: cg items, the shown item,
 * the tall column, theater, the timer, sticker tweens, multiline runs, and the
 * entrance and exit slides. Each rule names the client function it was read
 * from, so a failure here says which reading broke.
 */
import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import epilogueJson from "./__fixtures__/main_15_level_main_15-08_end.json";
import { EASE_LINEAR, EASE_OUT_CUBIC, EASE_OUT_QUAD, easeOf } from "./ease";
import { createEngine, HANDLED_KINDS, type StepResult, settled } from "./engine";
import type { SceneState } from "./scene";

const epilogue = epilogueJson as StoryScript;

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

const ITEMS = { cg_a: "/items/cg_a.png", cg_b: "/items/cg_b.png", photo: "/items/photo.png" };
const SIZES = { cg_a: { w: 411, h: 720, ppu: 100 }, photo: { w: 300, h: 200, ppu: 100 } };

function last(r: StepResult) {
    return r.timeline[r.timeline.length - 1].state;
}

describe("cgitem and hidecgitem (`AVGShowItemCgSlot`)", () => {
    it("the 15-08 epilogue lays both items over the scene and takes both down; nothing is unhandled", () => {
        const e = createEngine(epilogue, { nickname: "Doctor" });
        let shown: StepResult | undefined;
        let hidden: StepResult | undefined;
        for (let r = e.step(); r.halt.kind !== "end"; r = e.step()) {
            if (!shown && Object.keys(last(r).cgItems).length === 2) shown = r;
            if (shown && !hidden && Object.values(last(r).cgItems).every((i) => i.gone)) hidden = r;
        }
        expect(e.unhandledKinds).toEqual({});
        const items = shown ? last(shown).cgItems : {};
        // `pfrom -30,0` to `pto 0,0` over 120 s; `sfrom 1`/`sto 1.1` with no `sduration` LANDS on 1.1.
        expect(items.cgitem_60_i06_1).toMatchObject({ x: 0, y: 0, scale: 1.1, alpha: 1, layer: 2, w: 1280, h: 720, ease: EASE_OUT_QUAD });
        expect(items.cgitem_60_i06_1.tween.p).toBe(120);
        expect(items.cgitem_60_i06_2).toMatchObject({ x: -180, y: 0, scale: 1, layer: 1, w: 411 });
        expect(hidden).toBeDefined();
    });

    it("position needs BOTH ends, scale and alpha tween only when the ends differ, and the from-values are their own frame", () => {
        const s = script(
            [
                { kind: "cgitem", args: { image: "cg_a", pfrom: "-30,0", pto: "10,20", pduration: "2", sfrom: "0.5", sto: "1.2", sduration: "1", afrom: "0", ato: "1", aduration: "0.5", adelay: "0.25" } },
                { kind: "cgitem", args: { image: "cg_b", pto: "300,0", sfrom: "2", sto: "2" } },
                { kind: "text", text: "x" },
            ],
            { images: ITEMS, imageSizes: SIZES },
        );
        const r = createEngine(s, { nickname: "D", animateRatio: 2 }).step();
        expect(r.timeline[0].state.cgItems.cg_a).toMatchObject({ x: -30, y: 0, scale: 0.5, alpha: 0 });
        expect(r.timeline[0].transitionSec).toBe(0);
        const a = r.timeline[1].state.cgItems.cg_a;
        expect(a).toMatchObject({ x: 10, y: 20, scale: 1.2, alpha: 1 });
        // Each channel keeps its OWN duration and delay, in raw seconds: the ratio does not reach them.
        expect(a.tween).toEqual({ p: 2, s: 1, a: 0.5, r: 0, pDelay: 0, sDelay: 0, aDelay: 0.25 });
        // `block` is false unless given: the command does not hold the reader.
        expect(r.timeline[1].blocking).toBe(false);
        // `pto` alone does not place it, and equal scale ends keep the fresh panel's own 1.
        expect(last(r).cgItems.cg_b).toMatchObject({ x: 0, y: 0, scale: 1 });
    });

    it("an id joins the key as `image_id`, a second cgitem on a key is a FRESH panel, and layers sort by `layer` then arrival", () => {
        const s = script(
            [
                { kind: "cgitem", args: { image: "cg_a", layer: "3" } },
                { kind: "cgitem", args: { image: "cg_a", id: "two" } },
                { kind: "cgitem", args: { image: "cg_a", layer: "3" } },
                { kind: "text", text: "x" },
            ],
            { images: ITEMS },
        );
        const items = last(createEngine(s, { nickname: "D" }).step()).cgItems;
        expect(Object.keys(items).sort()).toEqual(["cg_a", "cg_a_two"]);
        expect(items.cg_a.seq).toBeGreaterThan(items.cg_a_two.seq);
        expect(items.cg_a_two.layer).toBe(1);
    });

    it("block waits for the longest moving channel, each after its own delay", () => {
        const s = script(
            [
                { kind: "cgitem", args: { image: "cg_a", pfrom: "0,0", pto: "50,0", pduration: "1", pdelay: "0.5", afrom: "0", ato: "1", aduration: "1.2", block: "true" } },
                { kind: "text", text: "x" },
            ],
            { images: ITEMS },
        );
        const f = createEngine(s, { nickname: "D" }).step().timeline[1];
        expect([f.transitionSec, f.blocking]).toEqual([1.5, true]);
    });

    it("rotation runs only when `rfrom` is not above 0 (its default is -1)", () => {
        const s = script(
            [
                { kind: "cgitem", args: { image: "cg_a", rfrom: "-10", rto: "15", rduration: "2" } },
                { kind: "cgitem", args: { image: "cg_b", rfrom: "5", rto: "15", rduration: "2" } },
                { kind: "text", text: "x" },
            ],
            { images: ITEMS },
        );
        const r = createEngine(s, { nickname: "D" }).step();
        expect(r.timeline[0].state.cgItems.cg_a.rotate).toBe(-10);
        expect(last(r).cgItems.cg_a).toMatchObject({ rotate: 15, tween: { r: 2 } });
        expect(last(r).cgItems.cg_b).toMatchObject({ rotate: 0, tween: { r: 0 } });
    });

    it("hidecgitem fades one key (or every key when bare) over fadetime, 0.13 s by default, and the key is free at once", () => {
        const s = script([{ kind: "cgitem", args: { image: "cg_a" } }, { kind: "cgitem", args: { image: "cg_b" } }, { kind: "hidecgitem", args: { image: "cg_a", fadetime: "2", block: "true" } }, { kind: "text", text: "1" }, { kind: "hidecgitem" }, { kind: "text", text: "2" }, { kind: "text", text: "3" }], {
            images: ITEMS,
        });
        const e = createEngine(s, { nickname: "D" });
        const one = e.step();
        const after = last(one).cgItems;
        expect(after.cg_a).toBeUndefined();
        const retired = Object.values(after).find((i) => i.key === "cg_a");
        expect(retired).toMatchObject({ gone: true, alpha: 0, tween: { a: 2 } });
        expect(one.timeline[one.timeline.length - 2]).toMatchObject({ transitionSec: 2, blocking: true });
        const two = last(e.step()).cgItems;
        // The retired cg_a has had its halt to fade and is gone; cg_b fades at the default 0.13 s.
        expect(Object.values(two).map((i) => [i.key, i.gone, i.tween.a])).toEqual([["cg_b", true, 0.13]]);
        expect(last(e.step()).cgItems).toEqual({});
    });

    it("a bare hidecgitem with `block` ends the batch without waiting on the fades; with no item up it does not block", () => {
        const run = (block: string, items = true) => {
            const lead = items ? [{ kind: "cgitem", args: { image: "cg_a" } }] : [];
            const s = script([...lead, { kind: "hidecgitem", args: { block, fadetime: "2" } }, { kind: "cgitem", args: { image: "cg_b" } }, { kind: "text", text: "x" }], { images: ITEMS });
            return createEngine(s, { nickname: "D" }).step().timeline;
        };
        const hideFrame = (t: ReturnType<typeof run>) => t.find((f) => Object.values(f.state.cgItems).some((i) => i.gone));
        const blocked = hideFrame(run("true"));
        expect(blocked).toMatchObject({ blocking: true, transitionSec: 0 });
        expect(blocked?.holdSec).toBeGreaterThan(0);
        expect(blocked?.holdSec).toBeLessThan(0.001);
        expect(Object.values(blocked?.state.cgItems ?? {}).some((i) => i.key === "cg_b")).toBe(false);
        expect(hideFrame(run("false"))?.blocking).toBe(false);
        expect(run("true", false).some((f) => f.blocking && f.holdSec > 0 && f.holdSec < 0.001)).toBe(false);
    });

    it("an unresolved item is listed once and draws nothing", () => {
        const e = createEngine(
            script([
                { kind: "cgitem", args: { image: "cgitem_61_i06" } },
                { kind: "text", text: "x" },
            ]),
            { nickname: "D" },
        );
        expect(last(e.step()).cgItems).toEqual({});
        expect(e.unresolvedAssets).toEqual([{ kind: "image", name: "cgitem_61_i06" }]);
    });
});

describe("showitem and hideitem (`AVGShowItemPhotoSlot`)", () => {
    it("dims the stage at 0.4 and fades the photo in over 0.5 s on OutQuad, holding the reader for the fade", () => {
        const s = script(
            [
                { kind: "showitem", args: { image: "photo", offsetx: "40" } },
                { kind: "text", text: "x" },
            ],
            { images: ITEMS, imageSizes: SIZES },
        );
        const r = createEngine(s, { nickname: "D" }).step();
        expect(r.timeline[0].state.item).toMatchObject({ alpha: 0, black: 0.4, x: 40, y: 0, w: 300, h: 200 });
        expect(r.timeline[1]).toMatchObject({ transitionSec: 0.5, blocking: true, ease: EASE_OUT_QUAD });
        expect(r.timeline[1].state.item?.alpha).toBe(1);
    });

    it("a second showitem fades the first out over the NEW command's fadetime first (`Hide(dict)`); hideitem fades out and empties; with none up it does nothing", () => {
        const s = script([{ kind: "showitem", args: { image: "photo", fadetime: "1" } }, { kind: "showitem", args: { image: "cg_a", fadetime: "0.2" } }, { kind: "hideitem", args: { fadetime: "0.3" } }, { kind: "hideitem" }, { kind: "text", text: "x" }], { images: ITEMS });
        const r = createEngine(s, { nickname: "D" }).step();
        const rows = r.timeline.map((f) => [f.state.item?.name, f.state.item?.alpha, f.transitionSec]);
        expect(rows.slice(0, 7)).toEqual([
            ["photo", 0, 0],
            ["photo", 1, 1],
            ["photo", 0, 0.2],
            ["cg_a", 0, 0],
            ["cg_a", 1, 0.2],
            ["cg_a", 0, 0.3],
            [undefined, undefined, 0],
        ]);
        expect(r.timeline).toHaveLength(8);
    });

    it("a module's picture is counted, not guessed", () => {
        const e = createEngine(
            script([
                { kind: "showitem", args: { image: "uniequip_002_a", is_module: "true" } },
                { kind: "text", text: "x" },
            ]),
            { nickname: "D" },
        );
        e.step();
        expect(e.unhandledKinds).toEqual({ "showitem:module": 1 });
    });
});

describe("verticalbg and largebgtween (`LargeBackgroundPanel`)", () => {
    const BGS = { "38_g17_2": "/bg/2.png", "38_g17_1": "/bg/1.png" };

    it("builds a column at its own heights (thousands written with a comma) and largebgtween scrolls the PANEL, not the background", () => {
        const s = script(
            [
                { kind: "background", args: { image: "38_g17_2" } },
                { kind: "verticalbg", args: { imagegroup: "38_g17_2/38_g17_1", solidheight: "1,454/1,117.5", solidwidth: "1280", x: "0", y: "920" } },
                { kind: "largebgtween", args: { yFrom: "920", yTo: "0", duration: "60", block: "false", ease: "InQuart" } },
                { kind: "text", text: "x" },
            ],
            { backgrounds: BGS },
        );
        const r = createEngine(s, { nickname: "D" }).step();
        const tween = r.timeline[r.timeline.length - 2];
        expect(tween.state.panels).toMatchObject({ urls: ["/bg/2.png", "/bg/1.png"], widths: [1280], column: { heights: [1454, 1117.5] }, x: 0, y: 0, xScale: 1, yScale: 1 });
        expect(tween).toMatchObject({ transitionSec: 60, blocking: false, ease: easeOf("InQuart") });
        expect(tween.state.background).toMatchObject({ x: 0, y: 0 });
    });

    it("the bare form closes the column over its fadetime and blocks only with block=true; largebgtween defaults to Linear", () => {
        const s = script(
            [
                { kind: "largebg", args: { imagegroup: "38_g17_2/38_g17_1", solidwidth: "920/920" } },
                { kind: "largebgtween", args: { xTo: "-720", duration: "2" } },
                { kind: "verticalbg", args: { fadetime: "3" } },
                { kind: "largebgtween", args: { xTo: "0", duration: "2" } },
                { kind: "text", text: "x" },
            ],
            { backgrounds: BGS },
        );
        const r = createEngine(s, { nickname: "D" }).step();
        expect(r.timeline[1]).toMatchObject({ ease: EASE_LINEAR });
        expect(r.timeline[1].state.panels?.x).toBe(-720);
        expect(r.timeline[2]).toMatchObject({ transitionSec: 3, blocking: false });
        expect(r.timeline[2].state.panels).toBeUndefined();
        // With no panel up the client moves an empty panel: nothing is drawn or counted.
        expect(r.timeline).toHaveLength(4);
    });

    it("cggroup reads CG art first", () => {
        const s = script(
            [
                { kind: "verticalbg", args: { cggroup: "cg_a", solidheight: "720" } },
                { kind: "text", text: "x" },
            ],
            { images: ITEMS, backgrounds: { cg_a: "/bg/wrong.png" } },
        );
        expect(last(createEngine(s, { nickname: "D" }).step()).panels?.urls).toEqual(["/items/cg_a.png"]);
    });
});

describe("theater (`AVGController._SetTheaterModeStatus`)", () => {
    it("mode=true and mode=false are effects, and the engine remembers the span for a replay", () => {
        const s = script([
            { kind: "theater", args: { mode: "true" } },
            { kind: "text", text: "1" },
            { kind: "theater", args: { mode: "false" } },
            { kind: "text", text: "2" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        expect(e.step().effects).toEqual([{ kind: "theater", on: true }]);
        expect(e.theater).toBe(true);
        expect(e.step().effects).toEqual([{ kind: "theater", on: false }]);
        expect(e.theater).toBe(false);
        e.goTo(0, {});
        expect(e.theater).toBe(true);
    });
});

describe("timersticker and timerclear (`AVGTimerView`)", () => {
    it("fades the clock in from afrom 0 to ato 1 over 1 s, and timerclear fades it out over its duration", () => {
        const s = script([
            { kind: "timersticker", args: { size: "45", time: "9999", width: "300", x: "935", y: "80" } },
            { kind: "text", text: "1" },
            { kind: "timerclear", args: { afrom: "1", ato: "0", duration: "2" } },
            { kind: "text", text: "2" },
            { kind: "text", text: "3" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = e.step();
        expect(one.timeline[0].state.timer).toMatchObject({ x: 935, y: 80, width: 300, size: 45, alpha: 0, fadeSec: 1 });
        expect(last(one).timer?.alpha).toBe(1);
        expect(last(e.step()).timer).toMatchObject({ alpha: 0, fadeSec: 2, gone: true });
        expect(e.step().timeline.every((f) => f.state.timer === undefined)).toBe(true);
    });

    it("a zero-duration clear removes the clock at once, and stickerclear takes it down too", () => {
        const s = script([{ kind: "timersticker" }, { kind: "timerclear", args: { duration: "0" } }, { kind: "timersticker" }, { kind: "stickerclear" }, { kind: "text", text: "x" }]);
        const r = createEngine(s, { nickname: "D" }).step();
        expect(r.timeline.map((f) => f.state.timer?.alpha)).toEqual([0, 1, undefined, 0, 1, undefined, undefined]);
    });
});

describe("stickertween (2.8.01 `StickerPanel._ExecuteStickerTween`)", () => {
    const seqOf = (r: StepResult) => r.clock.flatMap((e) => (e.kind === "stickerSeq" ? [e] : []));

    it("queues groups until isend, builds one Sequence (Append, Join at the last insert), lands on each property's last end, and with block waits for a tap that has no auto click", () => {
        const s = script([
            { kind: "sticker", args: { id: "s1", text: "hello", x: "100", y: "100" } },
            { kind: "stickertween", args: { id: "s1", pfrom: "0,0", pto: "200,100", pduration: "1" } },
            { kind: "stickertween", args: { id: "s1", afrom: "1", ato: "0.5", aduration: "2", join: "true" } },
            { kind: "stickertween", args: { id: "s1", pto: "300,100", pduration: "0.5", isend: "true", block: "true" } },
            { kind: "text", text: "x" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        const r = e.step();
        const [built] = seqOf(r);
        // A missing `pfrom` is `GenVec(null)`, Vector2.zero.
        expect(built.steps).toEqual([
            { prop: "pos", from: [0, 0], to: [200, 100], start: 0, sec: 1 },
            { prop: "alpha", from: [1], to: [0.5], start: 0, sec: 2 },
            { prop: "pos", from: [0, 0], to: [300, 100], start: 2, sec: 0.5 },
        ]);
        expect(built.base).toEqual({ x: 100, y: 100, rotate: 0, alpha: 1, scale: 1 });
        // The frame holds what the build wrote; a landing (and the next step) takes each property's last end.
        expect(r.timeline.at(-1)?.state.stickers.s1).toMatchObject({ x: 0, y: 0, alpha: 1, tweenEnd: { x: 300, y: 100, alpha: 0.5, rotate: 0, scale: 1 } });
        expect(settled(r.timeline.at(-1)?.state as SceneState).stickers.s1).toMatchObject({ x: 300, y: 100, alpha: 0.5, rotate: 0, scale: 1 });
        expect(r.halt).toMatchObject({ kind: "line", text: "", surface: "sticker", autoNever: true });
        expect(r.unlogged).toBe(true);
        expect(e.step().halt).toMatchObject({ kind: "line", text: "x" });
    });

    it("each group of an isend command builds its own Sequence, so they start together; durations play at timeScale = animateRatio; a missing sticker does nothing and never blocks", () => {
        const s = script([
            { kind: "sticker", args: { id: "s1", text: "hi", block: "false" } },
            { kind: "stickertween", args: { id: "s1", pto: "10,20", pduration: "1", rto: "90", rduration: "1", ato: "0", aduration: "1", sto: "2", sduration: "1", isend: "true" } },
            { kind: "stickertween", args: { id: "nope", ato: "0", isend: "true", block: "true" } },
            { kind: "text", text: "x" },
        ]);
        const r = createEngine(s, { nickname: "D", animateRatio: 2 }).step();
        const built = seqOf(r);
        const queued = script([
            { kind: "sticker", args: { id: "s1", text: "hi", block: "false" } },
            { kind: "stickertween", args: { id: "s1", ato: "0", block: "true" } },
            { kind: "text", text: "x" },
        ]);
        expect(createEngine(queued, { nickname: "D" }).step().halt).toMatchObject({ kind: "line", text: "x" });
        expect(built.map((b) => b.steps.map((x) => [x.prop, x.start, x.sec]))).toEqual([[["pos", 0, 0.5]], [["rotate", 0, 0.5]], [["alpha", 0, 0.5]], [["scale", 0, 0.5]]]);
        // `sfrom`, `rfrom` and `afrom` default to 0, written at build.
        expect(built.map((b) => b.steps[0].from)).toEqual([[0, 0], [0], [0], [0]]);
        expect(r.halt).toMatchObject({ kind: "line", text: "x" });
        expect(r.timeline.at(-1)?.state.stickers.s1?.tweenEnd).toEqual({ x: 10, y: 20, rotate: 90, alpha: 0, scale: 2 });
    });

    it("a blocking tween over a sticker still typing waits for its type end, like a sticker halt", () => {
        const s = script([
            { kind: "sticker", args: { id: "s1", multi: "true", text: "typing", block: "false", delay: "0.04" } },
            { kind: "stickertween", args: { id: "s1", afrom: "0", ato: "1", aduration: "1", join: "true", isend: "true", block: "true" } },
            { kind: "text", text: "x" },
        ]);
        expect(createEngine(s, { nickname: "D" }).step().halt).toMatchObject({ kind: "line", text: "", stickerWhole: "typing" });
    });
});

describe("multiline (`DialogPanel._ExecuteMultiline`)", () => {
    it("each part types after the text before it at its own delay; end=true closes the run", () => {
        const s = script([
            { kind: "multiline", args: { name: "Sciurus" }, text: "HE PISSES ME OFF SO " },
            { kind: "multiline", args: { name: "Sciurus", delay: "0.2" }, text: "{@nickname} " },
            { kind: "multiline", args: { name: "Sciurus", end: "true" }, text: "MUCH!!" },
            { kind: "multiline", args: { name: "Sciurus" }, text: "Next." },
        ]);
        const e = createEngine(s, { nickname: "Kal" });
        const lines = [e.step(), e.step(), e.step(), e.step()].map((r) => (r.halt.kind === "line" ? r.halt : null));
        expect(lines[0]).toMatchObject({ speaker: "Sciurus", text: "HE PISSES ME OFF SO ", multiline: { typedFrom: 0, part: "HE PISSES ME OFF SO " } });
        expect(lines[1]).toMatchObject({ text: "HE PISSES ME OFF SO Kal ", multiline: { typedFrom: 20, charDelay: 0.2, part: "Kal " } });
        expect(lines[2]).toMatchObject({ text: "HE PISSES ME OFF SO Kal MUCH!!", multiline: { typedFrom: 24, part: "MUCH!!" } });
        expect(lines[3]).toMatchObject({ text: "Next.", multiline: { typedFrom: 0 } });
    });

    it("a dialogue line ends a run the script left open, and an empty part hides the box", () => {
        const s = script([
            { kind: "multiline", args: { name: "Susie" }, text: "I don't know..." },
            { kind: "multiline", args: { name: "Susie" }, text: "Eep!" },
            { kind: "name", args: { name: "Haze" }, text: "Silly kit." },
            { kind: "multiline", args: { name: "Susie" }, text: "Hey!" },
            { kind: "multiline", text: "" },
            { kind: "text", text: "after" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const texts: string[] = [];
        const hidden: boolean[] = [];
        for (let r = e.step(); r.halt.kind !== "end"; r = e.step()) {
            if (r.halt.kind === "line") texts.push(r.halt.text);
            hidden.push(r.timeline.some((f) => !f.state.dialogVisible));
        }
        expect(texts).toEqual(["I don't know...", "I don't know...Eep!", "Silly kit.", "Hey!", "after"]);
        expect(hidden[4]).toBe(true);
    });
});

describe("staging slides and actions", () => {
    const CHARS = { a: { bodyUrl: "/a.png" }, b: { bodyUrl: "/b.png" } };

    it("[character] enter slides each named figure in from `_GenPosition`'s off-stage point over the fade, OutCubic", () => {
        const s = script(
            [
                { kind: "character", args: { name: "a", name2: "b", enter: "left", enter2: "right", fadetime: "1.5" } },
                { kind: "character", args: { name: "a", enter: "up", fadetime: "1" } },
                { kind: "character", args: { name: "a", enter: "left" } },
                { kind: "text", text: "x" },
            ],
            { characters: CHARS },
        );
        const r = createEngine(s, { nickname: "D" }).step();
        expect(r.timeline[0].state.slots.l).toMatchObject({ x: -1152, y: 0 });
        expect(r.timeline[0].state.slots.r).toMatchObject({ x: 1152, y: 0 });
        expect(r.timeline[1]).toMatchObject({ transitionSec: 1.5, ease: EASE_OUT_CUBIC });
        expect(r.timeline[1].state.slots.l).toMatchObject({ x: 0, y: 0 });
        expect(r.timeline[2].state.slots.m).toMatchObject({ x: 0, y: 1072 });
        // No `fadetime` is the client's 0.15 s default, and the slide rides it.
        expect(r.timeline[4].state.slots.m).toMatchObject({ x: -1152, y: 0 });
        expect(r.timeline[5]).toMatchObject({ transitionSec: 0.15, ease: EASE_OUT_CUBIC });
    });

    it("characteraction exit with a direction walks off to `_GenExitPosition` and stays there: nothing empties the slot", () => {
        const s = script(
            [
                { kind: "charslot", args: { slot: "l", name: "a" } },
                { kind: "charslot", args: { slot: "r", name: "b" } },
                { kind: "characteraction", args: { name: "left", type: "exit", direction: "left", fadetime: "1" } },
                { kind: "characteraction", args: { name: "right", type: "exit", direction: "left", fadetime: "0.7", block: "false" } },
                { kind: "text", text: "x" },
            ],
            { characters: CHARS },
        );
        const e = createEngine(s, { nickname: "D" });
        const r = e.step();
        const t = r.timeline;
        expect(t[2].state.slots.l).toMatchObject({ x: -952, leaving: true });
        expect(t[2]).toMatchObject({ transitionSec: 1, ease: EASE_OUT_CUBIC });
        // A non-blocking walk-off must not be cut by a removal frame right
        // behind it: the figure stays, off stage, until the step is read.
        expect(t[4].state.slots.r).toMatchObject({ x: -1352, leaving: true });
        expect(t[4]).toMatchObject({ transitionSec: 0.7, blocking: false });
        expect(t.slice(1).every((f) => f.state.slots.r !== undefined)).toBe(true);
        expect(e.step().timeline.at(-1)?.state.slots).toMatchObject({ l: { x: -952 }, r: { x: -1352 } });
    });

    it("a [charslot] on a slot walking off keeps its `_offset`: nothing kills the exit move, which ends last", () => {
        const s = script(
            [
                { kind: "charslot", args: { slot: "l", name: "a", posto: "50,0" } },
                { kind: "characteraction", args: { name: "left", type: "exit", direction: "left", fadetime: "1", block: "false" } },
                { kind: "charslot", args: { slot: "l", name: "a" } },
                { kind: "characteraction", args: { name: "left", type: "move", xpos: "10", fadetime: "0.5" } },
                { kind: "text", text: "x" },
            ],
            { characters: CHARS },
        );
        const slot = last(createEngine(s, { nickname: "D" }).step()).slots.l;
        expect(slot).toMatchObject({ x: -952, y: 0 });
        expect(slot?.leaving).toBeUndefined();
    });

    it("every effect carries the timeline offset it was issued at, so a shake after a delay fires after it", () => {
        const s = script(
            [
                { kind: "camerashake", args: { duration: "0.5" } },
                { kind: "blocker", args: { a: "1", fadetime: "1", block: "true" } },
                { kind: "delay", args: { time: "2" } },
                { kind: "camerashake", args: { duration: "0.5" } },
                { kind: "playsound", args: { key: "$s" } },
                { kind: "blocker", args: { a: "0", fadetime: "1", block: "false" } },
                { kind: "delay", args: { time: "1.5" } },
                { kind: "camerashake", args: { duration: "0.5" } },
                { kind: "text", text: "x" },
            ],
            { sounds: { $s: "/s.ogg" } },
        );
        const r = createEngine(s, { nickname: "D", animateRatio: 2 }).step();
        expect(r.effects.map((x) => x.kind)).toEqual(["cameraShake", "cameraShake", "sound", "cameraShake"]);
        // The ratio scales the clock the offsets are read on, like every duration.
        expect(r.effectTimes).toEqual([0, 6, 6, 9]);
    });

    it("a charslot shake reads `random` as the client's int: true 1, false 0, a number as written, absent 10", () => {
        const rand = (args: Record<string, string>) => {
            const s = script(
                [
                    { kind: "charslot", args: { slot: "m", name: "a", action: "shake", power: "10", times: "20", duration: "0.5", ...args } },
                    { kind: "text", text: "x" },
                ],
                { characters: CHARS },
            );
            return last(createEngine(s, { nickname: "D" }).step()).slots.m?.action?.randomness;
        };
        expect([rand({ random: "true" }), rand({ random: "false" }), rand({ random: "30" }), rand({})]).toEqual([1, 0, 30, 10]);
    });
});

describe("header, title and div", () => {
    it("the header's text and key are surfaced, and it draws nothing", () => {
        const e = createEngine(
            script([
                { kind: "header", args: { key: "title_test" }, text: "第七关（前）" },
                { kind: "text", text: "x" },
            ]),
            { nickname: "D" },
        );
        expect(e.header).toBeNull();
        expect(e.step().timeline).toHaveLength(1);
        expect(e.header).toEqual({ key: "title_test", text: "第七关（前）" });
    });

    it("title prints its text as narration; a bare div prints, a styled div closes the box", () => {
        const s = script([
            { kind: "title", text: "Interview: Logos" },
            { kind: "div", text: "Part.01" },
            { kind: "div", args: { style: "line" }, text: "unread" },
            { kind: "text", text: "after" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const halts = [e.step(), e.step(), e.step()];
        expect(halts.map((h) => (h.halt.kind === "line" ? [h.halt.text, h.halt.isNarration] : null))).toEqual([
            ["Interview: Logos", true],
            ["Part.01", true],
            ["after", true],
        ]);
        expect(halts[2].timeline[0].state.dialogVisible).toBe(false);
    });
});

describe("what still needs exported data", () => {
    it("is consumed without throwing and counted as unhandled", () => {
        const kinds = ["glitchtween", "obtain", "optionbranch"];
        const e = createEngine(script([...kinds.map((kind) => ({ kind, args: { name: "$x" } })), { kind: "avgdisplay", args: { id: "1", name: "act49side_02", slot: "charover", style: "animekv" } }, { kind: "text", text: "x" }]), { nickname: "D" });
        expect(e.step().halt).toMatchObject({ kind: "line", text: "x" });
        for (const k of kinds) {
            expect(HANDLED_KINDS.has(k)).toBe(false);
            expect(e.unhandledKinds[k]).toBe(1);
        }
        expect(e.unhandledKinds["avgdisplay:animekv"]).toBe(1);
    });
});
