import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import { CANVAS_H } from "./canvas";
import { kvEntryFrom } from "./displays";
import { createEngine, type Effect, type StepResult } from "./engine";
import { BLOCKER_STYLE_DEFAULT, blackRampOf, blockerSlides, characterId, color32, controllerCharMs, STICKER_TAKEDOWN_SEC, stickerCharMs, typedLength } from "./scene";
import { DEFAULT_SETTINGS, GAME_CPS } from "./settings";
import { parseStoryText } from "./text";

function script(commands: Array<{ kind: string; args?: Record<string, string>; text?: string }>, assets: Partial<StoryScript["assets"]> = {}): StoryScript {
    return {
        id: "t",
        name: "t",
        groupId: "g",
        wordCount: 0,
        keyCase: "exact",
        commands: commands.map((c, i) => ({ kind: c.kind, args: c.args ?? {}, text: c.text, line: i + 1 })),
        assets: {
            backgrounds: {},
            images: { blocker_movi: "/imgs/blocker_movi.png" },
            characters: { a: { bodyUrl: "/a.png" }, b: { bodyUrl: "/b.png" }, "c#1": { bodyUrl: "/c1.png" }, "c#2": { bodyUrl: "/c2.png" } },
            music: {},
            sounds: {},
            avatars: {},
            imageSizes: {},
            videos: {},
            ...assets,
        },
    };
}

const text = (t: string) => ({ kind: "text", text: t });

/** Every halt's last state walking forward, against the state `goTo` lands on. */
function forwardAndJump(s: StoryScript, pick: (st: ReturnType<typeof lastState>) => unknown, opts: { animateRatio?: number } = {}): Array<[unknown, unknown]> {
    const e = createEngine(s, { nickname: "D", ...opts });
    const out: Array<[unknown, unknown]> = [];
    let r = e.begin();
    for (let i = 0; r.halt.kind !== "end"; i++) {
        const jumped = createEngine(s, { nickname: "D", ...opts }).goTo(i, {});
        out.push([pick(lastState(r)), pick(lastState(jumped))]);
        r = e.step();
    }
    return out;
}

function lastState(r: { timeline: Array<{ state: unknown }> }) {
    return r.timeline.at(-1)?.state as import("./scene").SceneState;
}

describe("black ramp on character sprites", () => {
    it("draws only when 0 <= start < end <= 1, judged on the material's float32 1 - x values", () => {
        expect(blackRampOf("0.2", "0.7")).toEqual({ start: 0.2, end: 0.7 });
        expect(blackRampOf(undefined, undefined)).toBeUndefined();
        expect(blackRampOf("0.7", "0.2")).toBeUndefined();
        expect(blackRampOf("0.5", "0.5")).toBeUndefined();
        expect(blackRampOf("-0.1", "0.5")).toBeUndefined();
        expect(blackRampOf("0.2", "1.2")).toBeUndefined();
        expect(blackRampOf("0", "1")).toEqual({ start: 0, end: 1 });
        // Distinct doubles, one float32: `_BlackStart == _BlackEnd` on the GPU, so nothing draws.
        expect(0.3 < 0.30000001).toBe(true);
        expect(blackRampOf("0.3", "0.30000001")).toBeUndefined();
    });

    it("[character] takes blackstart/blackend for name and blackstart2/blackend2 for name2; blackstart1 is never read", () => {
        const s = script([
            { kind: "character", args: { name: "a", blackstart: "0.2", blackend: "0.7" } },
            text("one"),
            { kind: "character", args: { name: "b", name2: "a", blackstart: "0.1", blackend: "0.6", blackstart2: "0.3", blackend2: "0.9" } },
            text("two"),
            { kind: "character", args: { name: "b", blackstart1: "0.2", blackend1: "0.7" } },
            text("three"),
            { kind: "character" },
            text("four"),
            { kind: "character", args: { name: "a", name2: "b", blackstart1: "0.2", blackend1: "0.7" } },
            text("five"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        expect(lastState(e.step()).slots.m?.black).toEqual({ start: 0.2, end: 0.7 });
        const two = lastState(e.step()).slots;
        expect(two.l?.black).toEqual({ start: 0.1, end: 0.6 });
        expect(two.r?.black).toEqual({ start: 0.3, end: 0.9 });
        expect(lastState(e.step()).slots.m?.black).toBeUndefined();
        e.step();
        const five = lastState(e.step()).slots;
        expect(five.l?.black).toBeUndefined();
        expect(five.r?.black).toBeUndefined();
    });

    it("[charslot] bstart/bend ride the sprite the command names; a nameless charslot keeps it, a named one without them clears it", () => {
        const s = script([{ kind: "charslot", args: { slot: "l", name: "a", bstart: "0.2", bend: "0.7" } }, text("one"), { kind: "charslot", args: { slot: "l", posto: "10,0", duration: "0.2" } }, text("two"), { kind: "charslot", args: { slot: "l", name: "a" } }, text("three")]);
        const e = createEngine(s, { nickname: "D" });
        expect(lastState(e.step()).slots.l?.black).toEqual({ start: 0.2, end: 0.7 });
        expect(lastState(e.step()).slots.l?.black).toEqual({ start: 0.2, end: 0.7 });
        expect(lastState(e.step()).slots.l?.black).toBeUndefined();
    });

    it("a jump lands on the same ramps as walking there", () => {
        const s = script([{ kind: "charslot", args: { slot: "l", name: "a", bstart: "0.2", bend: "0.7" } }, text("one"), { kind: "charslot", args: { slot: "l", focus: "l" } }, text("two"), { kind: "character", args: { name: "a", name2: "b", blackstart2: "0.3", blackend2: "0.9" } }, text("three")]);
        const pairs = forwardAndJump(s, (st) => Object.fromEntries(Object.entries(st.slots).map(([k, v]) => [k, v?.black])));
        // The third command names `a` in the slot that holds `a`: `Set` returns early and the ramp stays.
        expect(pairs.map(([f]) => f)).toEqual([{ l: { start: 0.2, end: 0.7 } }, { l: { start: 0.2, end: 0.7 } }, { l: { start: 0.2, end: 0.7 }, r: { start: 0.3, end: 0.9 } }]);
        for (const [f, j] of pairs) expect(j).toEqual(f);
    });
});

describe("[character] and AVGCharacterSlot.Set", () => {
    it("the SAME name in the slot only re-lights it: ramp, position, alpha and swap all stay", () => {
        const s = script([
            { kind: "character", args: { name: "a", blackstart: "0.2", blackend: "0.7" } },
            text("one"),
            { kind: "characteraction", args: { name: "middle", type: "move", xpos: "40", duration: "0.3" } },
            text("two"),
            { kind: "character", args: { name: "a", focus: "3", blackstart: "0.1", blackend: "0.9" } },
            text("three"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = lastState(e.step()).slots.m;
        const two = lastState(e.step()).slots.m;
        const three = lastState(e.step()).slots.m;
        expect(three?.black).toEqual({ start: 0.2, end: 0.7 });
        expect(three?.swap).toBe(one?.swap);
        expect(three?.x).toBe(two?.x);
        expect(three?.lit).toBe(false);
        expect(three?.cut).toBeUndefined();
    });

    it("the same id with another alias swaps as a cut; another id crossfades", () => {
        expect(characterId("avg_npc_330_1#1$1")).toBe("avg_npc_330_1");
        expect(characterId("a@b#2")).toBe("a");
        expect(characterId("char_002_amiya_1$2")).toBe("char_002_amiya_1$2");
        const s = script([{ kind: "character", args: { name: "c#1" } }, text("one"), { kind: "character", args: { name: "c#2" } }, text("two"), { kind: "character", args: { name: "a" } }, text("three")]);
        const e = createEngine(s, { nickname: "D" });
        const one = lastState(e.step()).slots.m;
        expect(one?.cut).toBeUndefined();
        const two = lastState(e.step()).slots.m;
        expect(two).toMatchObject({ name: "c#2", cut: true });
        expect(two?.swap).not.toBe(one?.swap);
        expect(lastState(e.step()).slots.m?.cut).toBeUndefined();
    });

    it("`name2` alone takes slot 2 with blackstart2, as `_ExecuteCharacter` sends slot 1 the empty name", () => {
        const s = script([{ kind: "character", args: { name2: "b", blackstart2: "0.3", blackend2: "0.9", focus: "2" } }, text("one")]);
        const slots = lastState(createEngine(s, { nickname: "D" }).step()).slots;
        expect(Object.keys(slots)).toEqual(["r"]);
        expect(slots.r).toMatchObject({ name: "b", lit: true, black: { start: 0.3, end: 0.9 } });
    });

    it("`enter` slides a same-name slot in again: the start is placed before `Set`", () => {
        const s = script([{ kind: "character", args: { name: "a" } }, text("one"), { kind: "character", args: { name: "a", enter: "left" } }, text("two")]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        const t = e.step().timeline;
        expect(t[0].state.slots.m?.x).toBe(-1152);
        expect(t[1].state.slots.m?.x).toBe(0);
    });

    it("an `enter` slide moves only the entering slot; a kept same-name slot stays where it was moved", () => {
        const s = script([{ kind: "character", args: { name: "a", name2: "b" } }, text("one"), { kind: "characteraction", args: { name: "left", type: "move", xpos: "40", duration: "0.3" } }, text("two"), { kind: "character", args: { name: "a", name2: "c#1", enter2: "right" } }, text("three")]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        e.step();
        const t = e.step().timeline;
        expect(t[0].state.slots.r?.x).toBe(1152);
        for (const f of t) expect(f.state.slots.l?.x).toBe(40);
        expect(t.at(-1)?.state.slots.r?.x).toBe(0);
    });

    it("[charslot] with the same name always swaps and crossfades, with localScale back to one", () => {
        const s = script([
            { kind: "charslot", args: { slot: "l", name: "a", bstart: "0.2", bend: "0.7" } },
            text("one"),
            { kind: "charslot", args: { slot: "l", name: "a", action: "zoom", poszoom: "0.5,0.5", scale: "1.4" } },
            text("two"),
            { kind: "charslot", args: { slot: "l", name: "a", bstart: "0.1", bend: "0.6", duration: "0.5" } },
            text("three"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = lastState(e.step()).slots.l;
        const two = lastState(e.step()).slots.l;
        const three = lastState(e.step()).slots.l;
        expect(two?.swap).not.toBe(one?.swap);
        expect(three?.swap).not.toBe(two?.swap);
        expect(two?.scale).toBe(1.4);
        expect(three).toMatchObject({ scale: 1, black: { start: 0.1, end: 0.6 } });
    });

    it("[charslot] different name: position stays, the zoom stays on the image it ran on, alpha and focus carry, the ramp is the command's", () => {
        const s = script([
            { kind: "charslot", args: { slot: "l", name: "a", posfrom: "0,0", posto: "30,-12", bstart: "0.2", bend: "0.7" } },
            text("one"),
            { kind: "charslot", args: { slot: "l", name: "a", action: "zoom", poszoom: "0.2,0.8", scale: "1.3" } },
            text("two"),
            { kind: "charslot", args: { slot: "l", name: "b", focus: "n" } },
            text("three"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        const two = lastState(e.step()).slots.l;
        const three = lastState(e.step()).slots.l;
        // The zoom ran on the image that is now the back one; `b` loads into the other, unzoomed image.
        expect(three).toMatchObject({ name: "b", x: 30, y: -12, scale: 1, pivotX: 0.5, pivotY: 0.5, alpha: two?.alpha, lit: false });
        expect(three?.black).toBeUndefined();
        expect(three?.swap).not.toBe(two?.swap);
        for (const [f, j] of forwardAndJump(s, (st) => st.slots)) expect(j).toEqual(f);
    });

    it("a jump lands on the same slots, swaps and cuts as walking there", () => {
        const s = script([{ kind: "character", args: { name: "c#1" } }, text("one"), { kind: "character", args: { name: "c#2", focus: "3" } }, text("two"), { kind: "character", args: { name: "c#2" } }, text("three")]);
        for (const [f, j] of forwardAndJump(s, (st) => st.slots)) expect(j).toEqual(f);
    });
});

describe("[blocker] handler defaults (`_ExecuteBlocker`)", () => {
    it("`block` defaults FALSE, `fadetime` to the panel's 0.4 scaled by the reader speed, and a zero fade never blocks", () => {
        const step = (args: Record<string, string>, ratio = 1) => createEngine(script([{ kind: "blocker", args }, text("x")]), { nickname: "D", animateRatio: ratio }).step().timeline[0];
        expect(step({ a: "1" })).toMatchObject({ transitionSec: 0.4, blocking: false });
        expect(step({ a: "1" }, 2)).toMatchObject({ transitionSec: 0.8 });
        expect(step({ a: "1", block: "true" })).toMatchObject({ blocking: true });
        expect(step({ a: "1", block: "true", fadetime: "0" })).toMatchObject({ transitionSec: 0, blocking: false });
    });

    it("channels are raw floats; the drawn vertex colour clamps and rounds each one to a byte", () => {
        const s = script([{ kind: "blocker", args: { a: "1", r: "255", g: "0.5", b: "-3", fadetime: "0" } }, text("x")]);
        expect(lastState(createEngine(s, { nickname: "D" }).step()).blocker).toEqual({ a: 1, r: 255, g: 0.5, b: -3 });
        expect([color32(255), color32(0.5), color32(-3), color32(0.999)]).toEqual([255, 128, 0, 255]);
    });

    it("`image` loads a sprite that later blockers keep fading, until a fade ends at alpha 0 or a slider drops it", () => {
        const s = script([
            { kind: "blocker", args: { a: "1", r: "1", g: "1", b: "1", image: "blocker_movi", fadetime: "1" } },
            text("one"),
            { kind: "blocker", args: { a: "0.5", fadetime: "1" } },
            text("two"),
            { kind: "blocker", args: { a: "0", fadetime: "1", block: "true" } },
            text("three"),
            { kind: "blocker", args: { a: "1", fadetime: "1" } },
            text("four"),
            { kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "0" } },
            text("five"),
            { kind: "blocker", args: { a: "1", image: "nope", fadetime: "0" } },
            text("six"),
            { kind: "blocker", args: { a: "1", style: "slider", image: "blocker_movi", fadetime: "1" } },
            text("seven"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const img = { name: "blocker_movi", url: "/imgs/blocker_movi.png" };
        expect(lastState(e.step()).blocker.image).toMatchObject(img);
        expect(lastState(e.step()).blocker.image).toMatchObject(img);
        expect(lastState(e.step()).blocker.image).toMatchObject(img);
        expect(lastState(e.step()).blocker.image).toBeUndefined();
        expect(lastState(e.step()).blocker.image).toMatchObject(img);
        expect(lastState(e.step()).blocker.image).toMatchObject(img);
        expect(lastState(e.step()).blocker.image).toBeUndefined();
        expect(e.unresolvedAssets).toEqual([{ kind: "image", name: "nope" }]);
    });

    it("the sprite survives a fade to 0 that the next blocker cuts short, and a zero-fade 0 (no `_FinishCommand`)", () => {
        const img = { name: "blocker_movi", url: "/imgs/blocker_movi.png" };
        const cut = script([{ kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "0" } }, { kind: "blocker", args: { a: "0", fadetime: "1" } }, { kind: "delay", args: { time: "0.5" } }, { kind: "blocker", args: { a: "1", fadetime: "1" } }, text("x")]);
        expect(lastState(createEngine(cut, { nickname: "D" }).step()).blocker.image).toMatchObject(img);
        const ran = script([{ kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "0" } }, { kind: "blocker", args: { a: "0", fadetime: "1" } }, { kind: "delay", args: { time: "1" } }, { kind: "blocker", args: { a: "1", fadetime: "1" } }, text("x")]);
        expect(lastState(createEngine(ran, { nickname: "D" }).step()).blocker.image).toBeUndefined();
        const instant = script([{ kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "0" } }, text("one"), { kind: "blocker", args: { a: "0", fadetime: "0" } }, text("two"), { kind: "blocker", args: { a: "1", fadetime: "1" } }, text("three")]);
        const e = createEngine(instant, { nickname: "D" });
        e.step();
        e.step();
        expect(lastState(e.step()).blocker.image).toMatchObject(img);
    });

    it("across a halt the next blocker's `*from` defaults to the previous TARGET: the engine has no reader clock, the renderer tweens from the live colour", () => {
        const e = createEngine(script([{ kind: "blocker", args: { a: "1", fadetime: "2" } }, text("one"), { kind: "blocker", args: { rfrom: "1", a: "0", fadetime: "1" } }, text("two")]), { nickname: "D" });
        e.step();
        expect(e.step().timeline[0].state.blocker).toMatchObject({ a: 1, r: 1 });
    });

    it("a fade to 0 still running at the halt is left to the reader's clock: the engine keeps the sprite and the renderer drops it on completion", () => {
        const s = script([{ kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "0" } }, { kind: "blocker", args: { a: "0", fadetime: "1" } }, text("one"), { kind: "blocker", args: { a: "1", fadetime: "1" } }, text("two")]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        expect(lastState(e.step()).blocker.image).toMatchObject({ name: "blocker_movi", seq: 1, uncertain: true });
        const done = script([{ kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "0" } }, { kind: "blocker", args: { a: "0", fadetime: "1" } }, { kind: "delay", args: { time: "1" } }, text("one"), { kind: "blocker", args: { a: "1", fadetime: "1" } }, text("two")]);
        const d = createEngine(done, { nickname: "D" });
        d.step();
        expect(lastState(d.step()).blocker.image).toBeUndefined();
    });

    it("`*from` defaults to the LIVE colour: a blocker started mid-fade reads the running tween (OutQuad)", () => {
        const s = script([
            { kind: "blocker", args: { a: "0.5", r: "1", fadetime: "0" } },
            { kind: "blocker", args: { rfrom: "0", a: "1", r: "1", fadetime: "1", block: "true" } },
            { kind: "blocker", args: { a: "0", fadetime: "0" } },
            { kind: "blocker", args: { a: "1", fadetime: "2" } },
            { kind: "delay", args: { time: "1" } },
            { kind: "blocker", args: { rfrom: "1", a: "0", r: "1", fadetime: "1" } },
            text("x"),
        ]);
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        // The partial from keeps the current a (0.5), not 0.
        expect(t[1].state.blocker).toMatchObject({ a: 0.5, r: 0 });
        // One second into a 2 s OutQuad fade 0 -> 1: a is 0.75.
        const mid = t.find((f) => f.state.blocker.r === 1 && f.transitionSec === 0 && f.state.blocker.a > 0.5 && f.state.blocker.a < 1);
        expect(mid?.state.blocker.a).toBeCloseTo(0.75, 9);
    });

    it("a jump lands on the same blocker as walking there", () => {
        const s = script([{ kind: "blocker", args: { a: "1", image: "blocker_movi", fadetime: "1" } }, text("one"), { kind: "blocker", args: { a: "0", fadetime: "1" } }, text("two"), { kind: "blocker", args: { a: "0.3" } }, text("three")]);
        for (const [f, j] of forwardAndJump(s, (st) => st.blocker)) expect(j).toEqual(f);
    });
});

describe("[blocker] slider material", () => {
    it('the style default is the client\'s misspelt "defualt", and only "slider" picks the slide mask', () => {
        expect(BLOCKER_STYLE_DEFAULT).toBe("defualt");
        expect(blockerSlides(undefined)).toBe(false);
        expect(blockerSlides("defualt")).toBe(false);
        expect(blockerSlides("Slider")).toBe(false);
        expect(blockerSlides("slider")).toBe(true);
    });

    it("a faded slider sets the material and the mirror; a zero fade keeps both; a later faded default clears the material but never the mirror", () => {
        const s = script([
            { kind: "blocker", args: { a: "1", fadetime: "1", style: "slider", inverse: "true" } },
            text("one"),
            { kind: "blocker", args: { a: "0.5", fadetime: "0" } },
            text("two"),
            { kind: "blocker", args: { a: "0", fadetime: "1" } },
            text("three"),
            { kind: "blocker", args: { a: "1", fadetime: "1", style: "slider", inverse: "false" } },
            text("four"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        expect(lastState(e.step()).blocker).toEqual({ a: 1, r: 0, g: 0, b: 0, slider: true, mirror: true });
        expect(lastState(e.step()).blocker).toEqual({ a: 0.5, r: 0, g: 0, b: 0, slider: true, mirror: true });
        expect(lastState(e.step()).blocker).toEqual({ a: 0, r: 0, g: 0, b: 0, mirror: true });
        expect(lastState(e.step()).blocker).toEqual({ a: 1, r: 0, g: 0, b: 0, slider: true, mirror: true });
    });

    it("the zero test is on the SCALED fade: an instant reader never sets the material", () => {
        const s = script([{ kind: "blocker", args: { a: "1", fadetime: "1", style: "slider", inverse: "true" } }, text("one")]);
        expect(lastState(createEngine(s, { nickname: "D", animateRatio: 0 }).step()).blocker).toEqual({ a: 1, r: 0, g: 0, b: 0 });
    });

    it("the from-frame carries the material it fades under", () => {
        const s = script([{ kind: "blocker", args: { afrom: "0", a: "1", fadetime: "1", style: "slider" } }, text("one")]);
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        expect(t[0].state.blocker).toEqual({ a: 0, r: 0, g: 0, b: 0, slider: true });
        expect(t[1].state.blocker).toEqual({ a: 1, r: 0, g: 0, b: 0, slider: true });
    });

    it("a jump lands on the same material as walking there", () => {
        const s = script([{ kind: "blocker", args: { a: "1", fadetime: "1", style: "slider", inverse: "true" } }, text("one"), { kind: "blocker", args: { a: "0", fadetime: "0" } }, text("two"), { kind: "blocker", args: { a: "0.3", fadetime: "0.5" } }, text("three")]);
        for (const [f, j] of forwardAndJump(s, (st) => st.blocker)) expect(j).toEqual(f);
    });
});

describe("[avgdisplay(style=animekv)]", () => {
    const scale = (x: number) => x * 2;
    it("the entry feature runs only with entryfrom or entryto; the missing end is 0 or 1; duration scaled; always OutQuad, whatever the command's ease", () => {
        expect(kvEntryFrom({ duration: "1" }, scale, 1)).toBeUndefined();
        expect(kvEntryFrom({ entryto: "0.5", duration: "1" }, scale, 1)).toEqual({ index: 0, from: 0, to: 0.5, sec: 2, ease: "OutQuad", seq: 1 });
        expect(kvEntryFrom({ entryfrom: "0.25" }, scale, 2)).toEqual({ index: 0, from: 0.25, to: 1, sec: 0, ease: "OutQuad", seq: 2 });
        expect(kvEntryFrom({ entryfrom: "0.5", entryto: "0.5", duration: "3" }, scale, 3)).toEqual({ index: 0, from: 0.5, to: 0.5, sec: 0, ease: "OutQuad", seq: 3 });
        expect(kvEntryFrom({ entryfrom: "0", entryto: "1", duration: "1", ease: "1" }, scale, 4)?.ease).toBe("OutQuad");
    });

    it("2.8.01 `entryindex` (Convert.ToInt32, default 0) picks the prefab's entry clip; the holder carries it for the renderer", () => {
        expect(kvEntryFrom({ entryto: "1", entryindex: "2" }, scale, 1)?.index).toBe(2);
        expect(kvEntryFrom({ entryto: "1", entryindex: "2.5" }, scale, 1)?.index).toBe(2);
        expect(kvEntryFrom({ entryto: "1", entryindex: "x" }, scale, 1)?.index).toBe(0);
        const s = script([{ kind: "avgdisplay", args: { id: "k", name: "act3mainss_01", slot: "cgover", style: "animekv", entryindex: "1", entryto: "1", duration: "2" } }, text("one")]);
        const e = createEngine(s, { nickname: "D" });
        expect(e.step().timeline.at(-1)?.state.kvs?.k).toMatchObject({ slot: "cgover", entry: { index: 1, from: 0, to: 1, sec: 2, ease: "OutQuad" } });
        expect(e.unhandledKinds).toEqual({ "avgdisplay:animekv": 1 });
    });

    it("the holder is tracked by id with its features, a bare id with entry keys re-scrubs it, a bare id with none disposes it", () => {
        const s = script([
            { kind: "avgdisplay", args: { id: "k", name: "act49side_02", slot: "charover", style: "animekv", scalex: "1.2", scaley: "1.2" } },
            text("one"),
            { kind: "avgdisplay", args: { id: "k", entryfrom: "0", entryto: "1", duration: "2" } },
            text("two"),
            { kind: "avgdisplay", args: { id: "k" } },
            text("three"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = lastState(e.step()).kvs?.k;
        expect(one).toMatchObject({ name: "act49side_02", slot: "charover", scaleX: 1.2, scaleY: 1.2 });
        expect(one?.entry).toBeUndefined();
        const two = e.step();
        expect(lastState(two).kvs?.k).toMatchObject({ scaleX: 1.2, entry: { from: 0, to: 1, sec: 2 } });
        expect(two.timeline.at(-1)?.transitionSec).toBe(2);
        expect(lastState(e.step()).kvs).toBeUndefined();
        expect(e.unhandledKinds["avgdisplay:animekv"]).toBe(2);
    });

    it("main_16-11_end 582/583: a same-name line on the live holder tweens it and keeps its entry; another slot makes a new holder, another name keeps the holder and its transform", () => {
        const show = { id: "k", name: "act3mainss_01", slot: "cgover", style: "animekv" };
        const s = script([
            { kind: "avgdisplay", args: { ...show, block: "false", duration: "5", entryfrom: "0.6", entryto: "0.8", scalex: "1.05", scaley: "1.05" } },
            { kind: "avgdisplay", args: { ...show, duration: "20", scalexto: "1", scaleyto: "1", xto: "0", yto: "0" } },
            text("one"),
            { kind: "avgdisplay", args: { ...show, slot: "bgover", duration: "1", xto: "5" } },
            text("two"),
            { kind: "avgdisplay", args: { ...show, slot: "bgover", name: "act3mainss_02", entryfrom: "0", entryto: "1", duration: "1" } },
            text("three"),
            { kind: "avgdisplay", args: { ...show, slot: "bgover", name: "act3mainss_01" } },
            text("four"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = e.step().timeline;
        const seq = one[0].state.kvs?.k?.seq;
        expect(one.at(-1)?.state.kvs?.k).toMatchObject({ scaleX: 1, scaleY: 1, seq, entry: { from: 0.6, to: 0.8, sec: 5 } });
        expect(one.some((f) => f.state.kvs?.k?.scaleX === 1.05)).toBe(true);
        const two = lastState(e.step()).kvs?.k;
        expect(two).toMatchObject({ slot: "bgover", x: 5 });
        expect(two?.entry).toBeUndefined();
        const three = lastState(e.step()).kvs?.k;
        expect(three).toMatchObject({ name: "act3mainss_02", slot: "bgover", x: 5, seq: two?.seq, entry: { from: 0, to: 1, sec: 1 } });
        const four = lastState(e.step()).kvs?.k;
        expect(four).toMatchObject({ name: "act3mainss_01", x: 5, seq: two?.seq });
        expect(four?.entry).toBeUndefined();
    });

    it("ignores `afrom`/`ato`: the kv holder has no fade feature, so its alpha stays 1", () => {
        const s = script([{ kind: "avgdisplay", args: { id: "k", name: "act49side_02", slot: "charover", style: "animekv", afrom: "0", ato: "0.5", duration: "1" } }, text("one")]);
        const tl = createEngine(s, { nickname: "D" }).step().timeline;
        expect(tl.every((f) => f.state.kvs?.k === undefined || f.state.kvs.k.alpha === 1)).toBe(true);
    });

    it("counts as unhandled only while the kv has no prefab asset, for the show and for a bare-id update", () => {
        const cmds: Array<{ kind: string; args?: Record<string, string>; text?: string }> = [{ kind: "avgdisplay", args: { id: "k", name: "act49side_02", slot: "charover", style: "animekv" } }, text("one"), { kind: "avgdisplay", args: { id: "k", entryto: "1", duration: "1" } }, text("two")];
        const run = (assets: Partial<StoryScript["assets"]>) => {
            const e = createEngine(script(cmds, assets), { nickname: "D" });
            e.step();
            e.step();
            return e.unhandledKinds["avgdisplay:animekv"];
        };
        expect(run({})).toBe(2);
        expect(run({ uiPrefabs: { "animekv:act49side_02": "/u.json" } })).toBeUndefined();
        expect(run({ uiPrefabs: { "animekv:other": "/u.json" } })).toBe(2);
    });

    it("a jump lands on the same holder as walking there", () => {
        const s = script([{ kind: "avgdisplay", args: { id: "k", name: "act49side_02", style: "animekv", entryfrom: "0.1", entryto: "0.9", duration: "1" } }, text("one"), text("two")]);
        for (const [f, j] of forwardAndJump(s, (st) => st.kvs)) expect(j).toEqual(f);
    });
});

describe("[subtitle] typewriter", () => {
    it("types at the controller's delay (`SubtitlePanel._SetTypeWriterDelay`), finished by the tap and shown whole on a jump", () => {
        const s = script([{ kind: "subtitle", args: { text: "Hello", x: "10", y: "10" } }, text("x")]);
        const e = createEngine(s, { nickname: "D" });
        const sub = lastState(e.step()).subtitle;
        expect(sub?.type).toMatchObject({ from: 0, delay: 0.04 });
        expect(stickerCharMs(GAME_CPS, sub?.type?.delay ?? -1)).toBeCloseTo(controllerCharMs(GAME_CPS), 9);
        expect(lastState(e.step()).subtitle?.type).toBeUndefined();
        expect(lastState(createEngine(s, { nickname: "D" }).goTo(0, {})).subtitle?.type).toBeUndefined();
    });

    it("ignores the subtitle's own `delay` (`_ExecuteSubtitle` reads three floats, none of them `delay`; 79 EN subtitles write one other than 0.04)", () => {
        for (const delay of ["0.5", "0.1", "0"]) {
            const s = script([{ kind: "subtitle", args: { text: "Hello", delay } }, text("x")]);
            expect(lastState(createEngine(s, { nickname: "D" }).step()).subtitle?.type?.delay).toBe(0.04);
        }
    });
});

describe("[sticker] delay and take-down", () => {
    it("types at `delay` (default 1, `_GenParam`) seconds a character, raw; a multi part types from what is already up", () => {
        const s = script([{ kind: "sticker", args: { id: "s", text: "Hello", block: "false" } }, { kind: "sticker", args: { id: "s", text: " <i>you</i>", multi: "true", delay: "0.04" } }, text("x")]);
        const t = createEngine(s, { nickname: "D", animateRatio: 2 }).step().timeline;
        expect(t[0].state.stickers.s.type).toMatchObject({ from: 0, delay: 1 });
        // A continuation never reaches `_GenParam`: it keeps the sticker's delay, even one it writes itself.
        expect(t[1].state.stickers.s.type).toMatchObject({ from: 5, delay: 1 });
        expect(t[1].state.stickers.s.type?.seq).not.toBe(t[0].state.stickers.s.type?.seq);
        expect(typedLength(parseStoryText("Hello <i>you</i>"))).toBe(9);
    });

    it("a `multi` continuation types at its sticker's delay: 0.04 s a character after a 0.04 sticker, with or without its own `delay` (1,639 EN continuations write none)", () => {
        const s = script([{ kind: "sticker", args: { id: "s", text: "Dear", delay: "0.04", block: "false" } }, { kind: "sticker", args: { id: "s", text: " Mr. K", multi: "true", block: "false" } }, { kind: "sticker", args: { id: "s", text: ",", multi: "true", delay: "0.5", block: "false" } }, text("x")]);
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        expect(t.map((f) => f.state.stickers.s?.type?.delay).slice(0, 3)).toEqual([0.04, 0.04, 0.04]);
    });

    const haltedParts = () => script([{ kind: "sticker", args: { id: "s", text: "Dear", delay: "0.04" } }, { kind: "sticker", args: { id: "s", text: " Mr.", multi: "true", block: "true" } }, { kind: "sticker", args: { id: "s", text: " K", multi: "true", block: "true", delay: "0.5" } }, text("x")]);
    const typedDelay = (r: { timeline: Array<{ state: unknown }> }) => lastState(r).stickers.s?.type?.delay;

    it("a continuation in a later step keeps the first render's delay across halts, ignoring its own `delay`", () => {
        const e = createEngine(haltedParts(), { nickname: "D" });
        expect([typedDelay(e.begin()), typedDelay(e.step()), typedDelay(e.step())]).toEqual([0.04, 0.04, 0.04]);
    });

    it("a continuation halt carries the sticker's whole text, the message `RaiseAutoClick` measures; a first render carries none", () => {
        const e = createEngine(haltedParts(), { nickname: "D" });
        const whole = (r: ReturnType<typeof e.step>) => (r.halt.kind === "line" ? r.halt.stickerWhole : "not a line");
        expect([whole(e.begin()), whole(e.step()), whole(e.step())]).toEqual([undefined, "Dear Mr.", "Dear Mr. K"]);
    });

    it("a tap that finishes the typing leaves the sticker's delay for a part after another line", () => {
        const s = script([{ kind: "sticker", args: { id: "s", text: "Dear", delay: "0.04" } }, text("between"), { kind: "sticker", args: { id: "s", text: " K", multi: "true", block: "true" } }, text("x")]);
        const e = createEngine(s, { nickname: "D" });
        e.begin();
        const tapped = lastState(e.step()).stickers.s;
        expect(tapped.type).toBeUndefined();
        expect(tapped.typeDelay).toBe(0.04);
        expect(typedDelay(e.step())).toBe(0.04);
    });

    it("Back or a jump onto a continuation halt keeps the delay for the parts after it, as walking does", () => {
        for (const target of [1, 2]) {
            const e = createEngine(haltedParts(), { nickname: "D" });
            expect(lastState(e.goTo(target, {})).stickers.s.typeDelay).toBe(0.04);
            if (target === 1) expect(typedDelay(e.step())).toBe(0.04);
        }
        for (const [f, j] of forwardAndJump(haltedParts(), (st) => st.stickers.s?.typeDelay)) expect(j).toEqual(f);
    });

    it("a `multi` sticker on a new id is a first render: its own `delay`, else `_GenParam`'s 1", () => {
        const s = script([{ kind: "sticker", args: { id: "n", text: "a", multi: "true", block: "false" } }, { kind: "sticker", args: { id: "m", text: "b", multi: "true", delay: "0.2", block: "false" } }, text("x")]);
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        expect(t[0].state.stickers.n.type?.delay).toBe(1);
        expect(t[1].state.stickers.m.type?.delay).toBe(0.2);
    });

    it("RenderSticker's rate: delay / originDelay 0.04 x the controller's 0.04, so `delay` is seconds a character at the default speed", () => {
        // The default text speed is the client's: 25 cps is `typeWriterDelay` 0.04 s.
        expect(GAME_CPS).toBe(25);
        expect(DEFAULT_SETTINGS.cps).toBe(GAME_CPS);
        expect(controllerCharMs(GAME_CPS)).toBeCloseTo(40, 9);
        expect(stickerCharMs(GAME_CPS, 1)).toBeCloseTo(1000, 9);
        expect(stickerCharMs(GAME_CPS, 0.04)).toBeCloseTo(40, 9);
        expect(stickerCharMs(50, 0.04)).toBeCloseTo(20, 9);
        expect(stickerCharMs(GAME_CPS, 0)).toBe(0);
        // `originDelay <= 0` ignores `delay` and types at the controller's speed.
        expect(stickerCharMs(GAME_CPS, 5, 0)).toBeCloseTo(40, 9);
    });

    it("a `delay` below 0 types at the raw originDelay, 40 ms a character at any text speed; 0 shows the text at once", () => {
        for (const cps of [10, GAME_CPS, 120]) {
            expect(stickerCharMs(cps, -1)).toBeCloseTo(40, 9);
            expect(stickerCharMs(cps, -0.001)).toBeCloseTo(40, 9);
            expect(stickerCharMs(cps, 0)).toBe(0);
        }
        const s = script([{ kind: "sticker", args: { id: "s", text: "Dear", delay: "-1", block: "false" } }, { kind: "sticker", args: { id: "s", text: " K", multi: "true", block: "false" } }, text("x")]);
        const t = createEngine(s, { nickname: "D" }).step().timeline;
        expect(t.map((f) => f.state.stickers.s?.type?.delay).slice(0, 2)).toEqual([-1, -1]);
    });

    it("the halt's tap finishes a sticker still typing", () => {
        const s = script([{ kind: "sticker", args: { id: "s", text: "Hello" } }, text("x")]);
        const e = createEngine(s, { nickname: "D" });
        expect(lastState(e.step()).stickers.s.type).toBeDefined();
        expect(lastState(e.step()).stickers.s.type).toBeUndefined();
    });

    it("a take-down fades over its own `duration` when > 0, else the code's 0.15 s, raw seconds", () => {
        expect(STICKER_TAKEDOWN_SEC).toBe(0.15);
        const s = script([
            { kind: "sticker", args: { id: "s", text: "a", block: "false", duration: "2" } },
            { kind: "sticker", args: { id: "s" } },
            { kind: "sticker", args: { id: "t", text: "b", block: "false" } },
            { kind: "sticker", args: { id: "t", duration: "0" } },
            { kind: "sticker", args: { id: "u", text: "c", block: "false" } },
            { kind: "sticker", args: { id: "u", duration: "1" } },
            text("x"),
        ]);
        const t = createEngine(s, { nickname: "D", animateRatio: 2 }).step().timeline;
        expect(t[1].state.stickersGone?.s.fadeSec).toBe(0.15);
        expect(t[3].state.stickersGone?.t.fadeSec).toBe(0.15);
        expect(t[5].state.stickersGone?.u.fadeSec).toBe(1);
        expect(t[5].state.stickersGone?.u.type).toBeUndefined();
    });

    it("a jump shows the sticker whole and otherwise equals walking there", () => {
        const s = script([{ kind: "sticker", args: { id: "s", text: "Hello", delay: "0.04" } }, text("x")]);
        for (const [f, j] of forwardAndJump(s, (st) => st.stickers)) {
            const { type, ...rest } = (f as Record<string, { type?: unknown }>).s ?? {};
            expect(j).toEqual(type === undefined ? f : { s: rest });
        }
    });
});

describe("[charactercutin] Show and SlotUpdate", () => {
    it("Show reads zoom (default 1), width (int, default 200) and never `height`", () => {
        const s = script([{ kind: "charactercutin", args: { widgetID: "1", name: "a", zoom: "1.5", povX: "10", povY: "-4", width: "300.7", height: "100" } }, text("one")]);
        expect(lastState(createEngine(s, { nickname: "D" }).step()).cutins?.["1"]).toMatchObject({ zoom: 1.5, pov: [10, -4], width: 300, height: CANVAS_H });
    });

    it("SlotUpdate keeps every absent key at its current value, and a bare one FLIPS the pov", () => {
        const s = script([
            { kind: "charactercutin", args: { widgetID: "1", name: "a", zoom: "1.5", povX: "10", povY: "-4", offsetx: "-300", offsety: "20", width: "240" } },
            text("one"),
            { kind: "charactercutin", args: { widgetID: "1", name: "b" } },
            text("two"),
            { kind: "charactercutin", args: { widgetID: "1", name: "b", povX: "3", zoom: "2" } },
            text("three"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        expect(lastState(e.step()).cutins?.["1"]).toMatchObject({ name: "b", x: -300, y: 20, width: 240, zoom: 1.5, pov: [-10, 4] });
        expect(lastState(e.step()).cutins?.["1"]).toMatchObject({ zoom: 2, pov: [3, -4] });
        for (const [f, j] of forwardAndJump(s, (st) => st.cutins)) expect(j).toEqual(f);
    });
});

describe("parameters the client reads and ignores", () => {
    const music = { $m: { loop: "/l.ogg" } };
    it("[playmusic]: crossfade 0.4 and delay 0 by default, delay raw (no reader speed), fadetime and block never read, never a frame", () => {
        const fx = (args: Record<string, string>, ratio = 1) => createEngine(script([{ kind: "playmusic", args: { key: "$m", ...args } }, text("x")], { music }), { nickname: "D", animateRatio: ratio }).step();
        expect(fx({}).effects[0]).toEqual({ kind: "music", intro: undefined, loop: "/l.ogg", volume: 1, crossfade: 0.4, delay: 0 });
        expect(fx({ crossfade: "1", delay: "0.5" }, 2).effects[0]).toMatchObject({ crossfade: 1, delay: 0.5 });
        expect(fx({ fadetime: "3", block: "true" }).effects).toEqual(fx({}).effects);
        expect(fx({ fadetime: "3", block: "true" }).timeline).toEqual(fx({}).timeline);
    });

    it("[playsound]: `delay` is raw seconds into `PlayDelayed`, never scaled by the reader speed", () => {
        const run = (ratio: number) => createEngine(script([{ kind: "playsound", args: { key: "$s", delay: "0.5" } }, text("x")], { sounds: { $s: "/s.ogg" } }), { nickname: "D", animateRatio: ratio }).step().effects[0];
        expect(run(1)).toMatchObject({ kind: "sound", delay: 0.5 });
        expect(run(2)).toMatchObject({ kind: "sound", delay: 0.5 });
    });

    it("[camerashake]: delay and fadetime change nothing, with or without a duration", () => {
        const fx = (args: Record<string, string>) => createEngine(script([{ kind: "camerashake", args }, text("x")]), { nickname: "D" }).step();
        for (const base of [{ duration: "0.5" }, {}] as Array<Record<string, string>>) {
            const plain = fx(base);
            const loaded = fx({ ...base, delay: "0.5", fadetime: "2" });
            expect(loaded.effects).toEqual(plain.effects);
            expect(loaded.effectTimes).toEqual(plain.effectTimes);
            expect(loaded.timeline).toEqual(plain.timeline);
        }
        expect((fx({ duration: "0.5" }).effects[0] as Extract<Effect, { kind: "cameraShake" }>).duration).toBe(0.5);
        expect(fx({ fadetime: "2" }).effects[0]).toMatchObject({ loop: true });
    });

    it("[bgeffect]: `duration` is never a fade", () => {
        const RAIN = { url: "/r.json", stem: "r", fadeType: 0 };
        const run = (args: Record<string, string>) => lastState(createEngine(script([{ kind: "bgeffect", args: { name: "$r", layer: "1", fade: "true", ...args } }, text("x")], { effects: { $r: RAIN } }), { nickname: "D" }).step()).bgEffects["1"];
        expect(run({ duration: "2" })?.fadeIn).toBe(run({})?.fadeIn);
    });

    it("[imgeffect]: layer (default 1) and x, y land on the effect and are not reported", () => {
        const SCREEN = { url: "/u.json", stem: "s", fadeType: 0 };
        const run = (args: Record<string, string>) => {
            const e = createEngine(script([{ kind: "imgeffect", args: { name: "$ib", ...args } }, text("x")], { effects: { $ib: SCREEN } }), { nickname: "D" });
            return { fx: lastState(e.step()).bgEffects["^img"], unhandled: e.unhandledKinds };
        };
        expect(run({}).fx).toMatchObject({ x: 0, y: 0, imgLayer: 1 });
        const set = run({ layer: "3", x: "12", y: "-4" });
        expect(set.fx).toMatchObject({ x: 12, y: -4, imgLayer: 3 });
        expect(set.unhandled).toEqual({});
    });
});

describe("[cameraeffect] `_ExecuteCameraEffect`", () => {
    const run = (args: Array<Record<string, string>>, animateRatio = 1) => createEngine(script([...args.map((a) => ({ kind: "cameraeffect", args: a })), text("x")]), { nickname: "D", animateRatio }).step().timeline;

    it("Colorinverse: keep=false turns it OFF, at once and never blocking (act51side_03_end 405..411)", () => {
        const t = run([{ effect: "Colorinverse", keep: "true" }, { effect: "Colorinverse", keep: "false" }, { effect: "Colorinverse", keep: "true" }, { effect: "Colorinverse" }]);
        expect(t.slice(0, 4).map((f) => [f.state.effects.colorInverse, f.transitionSec, f.blocking])).toEqual([
            [1, 0, false],
            [0, 0, false],
            [1, 0, false],
            [0, 0, false],
        ]);
    });

    it("Grayscale: no fadetime fades over the serialized 0.4 s times the reader speed, OutQuad; a negative initamount is the current amount", () => {
        const t = run(
            [
                { effect: "Grayscale", amount: "0.5", block: "true", keep: "true" },
                { effect: "Grayscale", initamount: "-1", amount: "1", fadetime: "1", keep: "true" },
            ],
            0.5,
        );
        expect(t[0]).toMatchObject({ transitionSec: 0.2, blocking: true, ease: "outquad" });
        expect(t[0].state.effects.grayscale).toBe(0.5);
        expect(t[1].state.effects.grayscale).toBe(1);
        expect(t[1]).toMatchObject({ transitionSec: 0.5, blocking: false });
    });

    it("Grayscale without keep snaps back to 0 when its tween completes (`_ClearEffect`), blocking or not; keep=true stays", () => {
        const blocking = run([{ effect: "Grayscale", amount: "1", fadetime: "1", block: "true" }]);
        expect(blocking.slice(0, 2).map((f) => [f.state.effects.grayscale, f.transitionSec])).toEqual([
            [1, 1],
            [0, 0],
        ]);
        const later = createEngine(script([{ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "1" } }, { kind: "delay", args: { time: "0.5" } }, { kind: "delay", args: { time: "0.6" } }, text("x")]), { nickname: "D" }).step().timeline;
        const at = (i: number) => later.slice(0, i + 1).reduce((s, f) => s + (f.blocking ? f.transitionSec : 0) + f.holdSec, 0);
        const cleared = later.findIndex((f) => f.state.effects.grayscale === 0);
        expect(cleared).toBeGreaterThan(0);
        expect(at(cleared - 1)).toBeGreaterThanOrEqual(1);
        const crossing = createEngine(script([{ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "5" } }, text("one"), text("two")]), { nickname: "D" });
        expect(crossing.step().timeline.at(-1)?.state.effects.grayscale).toBe(1);
        expect(crossing.step().timeline[0].state.effects.grayscale).toBe(0);
        // The pending clear rides the state for the renderer's clock; a landing shows it cleared.
        const pending = createEngine(script([{ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "5" } }, text("one"), text("two")]), { nickname: "D", animateRatio: 0.5 });
        const halt = pending.step().timeline.at(-1)?.state.effects;
        expect(halt).toMatchObject({ grayscale: 1, grayscaleClear: { sec: 2.5 } });
        expect(
            createEngine(script([{ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "5" } }, text("one"), text("two")]), { nickname: "D" })
                .goTo(0, {})
                .timeline.at(-1)?.state.effects,
        ).toEqual({ grayscale: 0 });
        expect(
            createEngine(script([{ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "1", block: "true" } }, text("x")]), { nickname: "D" })
                .goTo(0, {})
                .timeline.at(-1)?.state.effects.grayscale,
        ).toBe(0);
        expect(run([{ effect: "Grayscale", amount: "1", fadetime: "1", block: "true", keep: "true" }]).at(-1)?.state.effects.grayscale).toBe(1);
    });

    it("Chaos: the fade is scaled by the reader speed like every cameraeffect, and never blocks", () => {
        const t = run([{ effect: "Chaos", keep: "true", to: "chaos_hard", fadetime: "2", block: "true" }], 0.5);
        expect(t[0]).toMatchObject({ transitionSec: 1, blocking: false });
        expect(t[0].state.chaos).toMatchObject({ amount: 1, fadeSec: 1 });
    });

    it("Chaos is matched case-sensitively too", () => {
        const e = createEngine(script([{ kind: "cameraeffect", args: { effect: "chaos", keep: "true", fadetime: "1" } }, text("x")]), { nickname: "D" });
        expect(e.step().timeline.some((f) => f.state.chaos !== undefined)).toBe(false);
        expect(e.unhandledKinds).toEqual({ "cameraeffect:chaos": 1 });
    });

    it("effect names compare case-sensitively", () => {
        const e = createEngine(script([{ kind: "cameraeffect", args: { effect: "grayscale" } }, text("x")]), { nickname: "D" });
        expect(e.step().timeline[0].state.effects.grayscale).toBeUndefined();
        expect(e.unhandledKinds).toEqual({ "cameraeffect:grayscale": 1 });
    });
});

describe("default durations and which ones the reader speed reaches", () => {
    const at = (commands: Array<{ kind: string; args?: Record<string, string> }>, animateRatio = 0.5, assets: Partial<StoryScript["assets"]> = {}) => createEngine(script([...commands, text("x")], assets), { nickname: "D", animateRatio }).step();

    it("[charslot] a move needs `posfrom`; an action ignores `posfrom` and a jump's `posto` is an offset (story_jaksel_1_1 line 87)", () => {
        const slotAfter = (cmds: Array<Record<string, string>>) =>
            at(
                cmds.map((args) => ({ kind: "charslot", args })),
                1,
            ).timeline.at(-2)?.state.slots.l;
        expect(
            slotAfter([
                { slot: "l", name: "a" },
                { slot: "l", posto: "0|1" },
            ]),
        ).toMatchObject({ x: 0, y: 0 });
        expect(
            slotAfter([
                { slot: "l", name: "a", posfrom: "0,0", posto: "100,0" },
                { slot: "l", action: "jump", posfrom: "500,500", posto: "20,5", duration: "1" },
            ]),
        ).toMatchObject({ x: 120, y: 5 });
        expect(
            slotAfter([
                { slot: "l", name: "a", posfrom: "0,0", posto: "100,0" },
                { slot: "l", action: "jump", duration: "1" },
            ]),
        ).toMatchObject({ x: 101, y: 1 });
        expect(slotAfter([{ slot: "l", name: "a", posfrom: "3,4" }])).toMatchObject({ x: 1, y: 1 });
        const e = createEngine(script([{ kind: "charslot", args: { slot: "l", name: "a", action: "Jump", duration: "1" } }, text("x")]), { nickname: "D" });
        e.step();
        expect(e.unhandledKinds["charslot:action=Jump"]).toBe(1);
    });

    it("[charslot] `name=char_empty` clears the slot over `duration`; a slot-less command with a name or focus is the bare form (level_main_12-12_end line 373)", () => {
        const t = at(
            [
                { kind: "charslot", args: { slot: "l", name: "a" } },
                { kind: "charslot", args: { slot: "l", name: "char_empty", duration: "1" } },
            ],
            1,
        ).timeline;
        expect(t.at(-2)).toMatchObject({ transitionSec: 1 });
        expect(t.at(-2)?.state.slots.l).toBeUndefined();
        const bare = at(
            [
                { kind: "charslot", args: { slot: "l", name: "a" } },
                { kind: "charslot", args: { name: "a", focus: "l", duration: "1" } },
            ],
            1,
        ).timeline;
        expect(bare.at(-2)?.state.slots).toEqual({});
    });

    it("[character enter] the new sprite is there at once (transtype 0) and only slides; transtype 1 crossfades", () => {
        const slide = (extra: Record<string, string>) => at([{ kind: "character", args: { name: "a", enter: "left", fadetime: "1", ...extra } }], 1).timeline[0].state.slots.m;
        expect(slide({})).toMatchObject({ cut: true });
        expect(slide({ transtype: "1" })?.cut).toBeUndefined();
        const e = createEngine(script([{ kind: "charslot", args: { slot: "l", name: "a", glitch: "true", matname: "greenscreen_middle" } }, text("x")]), { nickname: "D" });
        e.step();
        expect(e.unhandledKinds["charslot:glitch"]).toBe(1);
    });

    it("[characteraction] jump lands at its position + (xpos, ypos) with power 10 and times 3 by default; zoom pivots on xpos/ypos (default 0.5) and never reads power (story_weedy_1_1 line 193)", () => {
        const run = (args: Record<string, string>) =>
            at(
                [
                    { kind: "character", args: { name: "a", fadetime: "0" } },
                    { kind: "characteraction", args: { name: "middle", ...args } },
                ],
                1,
            ).timeline.at(-2)?.state.slots.m;
        expect(run({ type: "jump", xpos: "600", ypos: "70" })).toMatchObject({ x: 600, y: 70, action: { kind: "jump", power: 10, times: 3 } });
        expect(run({ type: "shake" })?.action).toMatchObject({ kind: "shake", power: 10, times: 3, randomness: 10 });
        expect(run({ type: "shake", xpos: "50" })?.x).toBe(0);
        expect(run({ type: "zoom", xpos: "0.2", ypos: "0.8", scale: "1.5", power: "3" })).toMatchObject({ pivotX: 0.2, pivotY: 0.8, scale: 1.5 });
        expect(run({ type: "zoom", power: "3" })).toMatchObject({ pivotX: 0.5, pivotY: 0.5, scale: 1 });
    });

    it("[characteraction] reads `fadetime` alone: move, jump and shake default 0.5 s, zoom and exit 1 s, all scaled", () => {
        const secs = ["move", "jump", "shake", "zoom", "exit"].map((type) => {
            const r = at([
                { kind: "character", args: { name: "a", fadetime: "0" } },
                { kind: "characteraction", args: { name: "middle", type, duration: "9", time: "9", direction: "left" } },
            ]);
            return Math.max(...r.timeline.slice(1).map((f) => f.transitionSec));
        });
        expect(secs).toEqual([0.25, 0.25, 0.25, 0.5, 0.5]);
    });

    it("[curtain]: `fadetime` defaults to the panel's 0.4 s scaled, `fillfrom` to 1 every time, and a negative or missing direction hides without blocking", () => {
        const t = at([{ kind: "curtain", args: { direction: "0", fillto: "0.5", block: "true", duration: "9" } }]).timeline;
        expect(t[0].state.curtains?.[0]).toMatchObject({ direction: 0, fill: 1 });
        expect(t[1]).toMatchObject({ transitionSec: 0.2, blocking: true });
        expect(t[1].state.curtains?.[0]?.fill).toBe(0.5);
        const hide = at([
            { kind: "curtain", args: { direction: "0", fillto: "0.5", fadetime: "0" } },
            { kind: "curtain", args: { fadetime: "2", block: "true", fillto: "1" } },
        ]).timeline;
        const hid = hide.find((f) => f.state.curtains?.[0]?.hiding);
        expect(hid).toMatchObject({ transitionSec: 1, blocking: false });
        expect(hid?.state.curtains?.[0]).toMatchObject({ fill: 0, fadeSec: 1 });
    });

    it("[curtain] `delay` is the raw interval before both tweens: blocking waits delay + fade; non-blocking returns at once; a zero fade ignores it", () => {
        const t = at([{ kind: "curtain", args: { direction: "1", fillfrom: "0", fillto: "1", fadetime: "1", delay: "2", block: "true" } }]).timeline;
        expect(t.map((f) => [f.state.curtains?.[1]?.fill, f.state.curtains?.[1]?.delaySec, f.transitionSec, f.holdSec, f.blocking]).slice(0, 2)).toEqual([
            [0, 0, 0, 0, true],
            [1, 2, 0.5, 2, true],
        ]);
        const free = at([{ kind: "curtain", args: { direction: "1", fillto: "1", fadetime: "1", delay: "2" } }]).timeline;
        expect(free[1]).toMatchObject({ transitionSec: 0.5, holdSec: 0, blocking: false });
        expect(free[1].state.curtains?.[1]).toMatchObject({ delaySec: 2, fadeSec: 0.5 });
        const snap = at([{ kind: "curtain", args: { direction: "1", fadetime: "0", delay: "2", block: "true" } }]).timeline[1];
        expect(snap).toMatchObject({ blocking: false, holdSec: 0 });
        expect(snap.state.curtains?.[1]?.delaySec).toBe(0);
    });

    it("[curtain] keeps one curtain per direction; `a` is its alpha (from `afrom`, default the current alpha); `ato` is not read", () => {
        const t = at([
            { kind: "curtain", args: { direction: "0", fillto: "0.3", fadetime: "0" } },
            { kind: "curtain", args: { direction: "4", fillto: "0.3", fadetime: "0" } },
            { kind: "curtain", args: { direction: "0", fillfrom: "0.3", fillto: "0.3", a: "0", fadetime: "1", ato: "1" } },
        ]).timeline;
        const last = t.at(-2)?.state.curtains;
        expect(Object.keys(last ?? {})).toEqual(["0", "4"]);
        expect(last?.[0]).toMatchObject({ alpha: 0, fadeSec: 0.5 });
        const from = t.find((f) => f.state.curtains?.[0]?.alpha === 1 && f.state.curtains?.[0]?.fill === 0.3 && f.transitionSec === 0 && f.state.curtains?.[4]);
        expect(from).toBeDefined();
        const half = at([
            { kind: "curtain", args: { direction: "2", fillto: "1", a: "0.5", fadetime: "0" } },
            { kind: "curtain", args: { direction: "2", fillto: "1", a: "1", fadetime: "1" } },
        ]).timeline;
        // The second command's from-frame: alpha starts at the current 0.5 (`afrom` default), then tweens to 1.
        expect(half[2].state.curtains?.[2]).toMatchObject({ alpha: 0.5, fill: 1 });
        expect(half[3].state.curtains?.[2]).toMatchObject({ alpha: 1, fadeSec: 0.5 });
        const explicit = at([{ kind: "curtain", args: { direction: "2", fillto: "1", a: "1", afrom: "0.2", fadetime: "1" } }]).timeline;
        expect(explicit[0].state.curtains?.[2]?.alpha).toBe(0.2);
        expect(at([{ kind: "curtain", args: { direction: "9", fillto: "1" } }]).timeline.every((f) => f.state.curtains === undefined)).toBe(true);
    });

    it("[curtain] a jump lands with the curtains' own clocks at 0, and the next step drops a delay", () => {
        const s = script([{ kind: "curtain", args: { direction: "0", fillto: "0.5", fadetime: "2", delay: "1" } }, text("one"), text("two")]);
        const fwd = createEngine(s, { nickname: "D" });
        expect(lastState(fwd.step()).curtains?.[0]).toMatchObject({ fadeSec: 2, delaySec: 1 });
        expect(fwd.step().timeline[0].state.curtains?.[0]?.delaySec).toBe(0);
        expect(lastState(createEngine(s, { nickname: "D" }).goTo(0, {})).curtains?.[0]).toMatchObject({ fill: 0.5, fadeSec: 0, delaySec: 0 });
    });

    it("[curtain] forward and a jump land on the same curtains", () => {
        const s = script([{ kind: "curtain", args: { direction: "0", fillto: "0.3" } }, { kind: "curtain", args: { direction: "4", fillto: "0.3" } }, text("one"), { kind: "curtain", args: { direction: "2", fillto: "0.5" } }, text("two"), { kind: "curtain" }, text("three"), text("four")]);
        const pairs = forwardAndJump(s, (st) => Object.values((st as { curtains?: Record<number, { direction: number; fill: number; alpha: number; hiding?: boolean }> }).curtains ?? {}).map((c) => [c.direction, c.fill, c.alpha, c.hiding ?? false]));
        expect(pairs.length).toBe(4);
        for (const [f, j] of pairs) expect(j).toEqual(f);
        expect(pairs[1][0]).toEqual([
            [0, 0.3, 1, false],
            [2, 0.5, 1, false],
            [4, 0.3, 1, false],
        ]);
    });
    it("tweens and fades the client hands DOTween raw ignore the reader speed: imagetween, backgroundtween, largebgtween, largebg, gridbg, showitem, hideitem, hidecgitem, stopsound", () => {
        const assets = { backgrounds: { bg: "/bg.png", p1: "/p1.png" }, images: { cg: "/cg.png", photo: "/photo.png", blocker_movi: "/imgs/blocker_movi.png" } };
        expect(
            at(
                [
                    { kind: "image", args: { image: "cg", fadetime: "0" } },
                    { kind: "imagetween", args: { xTo: "10", duration: "2", block: "true" } },
                ],
                0.5,
                assets,
            ).timeline.at(-2)?.transitionSec,
        ).toBe(2);
        expect(
            at(
                [
                    { kind: "background", args: { image: "bg", fadetime: "0" } },
                    { kind: "backgroundtween", args: { xTo: "10", fadetime: "2", block: "true" } },
                ],
                0.5,
                assets,
            ).timeline.at(-2)?.transitionSec,
        ).toBe(0);
        expect(at([{ kind: "largebg", args: { imagegroup: "p1", fadetime: "2", block: "true" } }], 0.5, assets).timeline[0].transitionSec).toBe(2);
        expect(
            at(
                [
                    { kind: "largebg", args: { imagegroup: "p1", fadetime: "0" } },
                    { kind: "largebgtween", args: { xTo: "5", duration: "3", fadetime: "9" } },
                ],
                0.5,
                assets,
            ).timeline[1].transitionSec,
        ).toBe(3);
        expect(at([{ kind: "gridbg", args: { imagegroup: "p1", fadetime: "2" } }], 0.5, assets).timeline[0].transitionSec).toBe(2);
        const item = at(
            [
                { kind: "showitem", args: { image: "photo", fadetime: "1" } },
                { kind: "hideitem", args: { fadetime: "3" } },
            ],
            0.5,
            assets,
        ).timeline;
        expect(item.map((f) => f.transitionSec).filter((x) => x > 0)).toEqual([1, 3]);
        const cg = at(
            [
                { kind: "cgitem", args: { image: "cg" } },
                { kind: "hidecgitem", args: { image: "cg", fadetime: "2", duration: "9", block: "true" } },
            ],
            0.5,
            assets,
        ).timeline.at(-2);
        expect(cg).toMatchObject({ transitionSec: 2, blocking: true });
        expect(Object.values(cg?.state.cgItems ?? {}).find((i) => i.gone)?.tween.a).toBe(2);
        const stop = at([{ kind: "stopsound", args: { channel: "1", fadetime: "2" } }]).effects;
        expect(stop).toEqual([expect.objectContaining({ kind: "stopSound", fade: 2 })]);
    });

    it("[imagerotate] reads `fadetime` alone: `duration` is not a key it knows", () => {
        const assets = { images: { cg: "/cg.png", blocker_movi: "/imgs/blocker_movi.png" } };
        const t = at(
            [
                { kind: "image", args: { image: "cg", fadetime: "0" } },
                { kind: "imagerotate", args: { angle: "90", duration: "2", block: "true" } },
            ],
            1,
            assets,
        ).timeline;
        expect(t.every((f) => f.transitionSec === 0)).toBe(true);
    });

    it("[imagetween]/[backgroundtween] never swap the picture and never read `x`, `y`, `xscale` (main_04-09_beg line 101)", () => {
        const assets = { images: { avg_40_1: "/a.png", other: "/o.png", blocker_movi: "/imgs/blocker_movi.png" }, backgrounds: { bg: "/bg.png", bg2: "/bg2.png" } };
        const t = at(
            [
                { kind: "image", args: { image: "avg_40_1", fadetime: "0" } },
                { kind: "imagetween", args: { image: "other", x: "50", xscale: "2", xTo: "10", duration: "1" } },
            ],
            1,
            assets,
        ).timeline;
        expect(t.at(-2)?.state.image).toMatchObject({ name: "avg_40_1", x: 10, xScale: 1 });
        const b = at(
            [
                { kind: "background", args: { image: "bg", fadetime: "0" } },
                { kind: "backgroundtween", args: { image: "bg2", y: "40", yTo: "5", duration: "1" } },
            ],
            1,
            assets,
        ).timeline;
        expect(b.at(-2)?.state.background).toMatchObject({ name: "bg", y: 5 });
        const xOnly = at(
            [
                { kind: "image", args: { image: "avg_40_1", fadetime: "0" } },
                { kind: "imagetween", args: { x: "50", duration: "1" } },
            ],
            1,
            assets,
        ).timeline;
        expect(xOnly.at(-2)?.state.image?.x).toBe(0);
    });

    it("[showitem] over a shown item hides the old one over the NEW command's fadetime, then shows the new", () => {
        const assets = { images: { p1: "/p1.png", p2: "/p2.png", blocker_movi: "/imgs/blocker_movi.png" } };
        const t = at(
            [
                { kind: "showitem", args: { image: "p1", fadetime: "3" } },
                { kind: "showitem", args: { image: "p2", fadetime: "1" } },
            ],
            1,
            assets,
        ).timeline;
        const hide = t.filter((f) => f.state.item?.name === "p1" && f.state.item.alpha === 0).at(-1);
        expect(hide?.transitionSec).toBe(1);
    });

    it("[stopsound key=] stops that key's own bus over its raw fadetime; a bare one only the default bus", () => {
        const fx = (args: Record<string, string>) => createEngine(script([{ kind: "stopsound", args }, text("x")]), { nickname: "D" }).step().effects;
        expect(fx({ key: "$s", fadetime: "1.5" })).toContainEqual({ kind: "stopSound", channel: "$s", fade: 1.5 });
        expect(fx({ channel: "amb", key: "$s" })).toContainEqual({ kind: "stopSound", channel: "amb", fade: 0 });
        expect(fx({})).toContainEqual({ kind: "stopSound", channel: "", fade: 0 });
    });

    it("[soundvolume] with no channel targets the default `avgsound_` channel, never every voice", () => {
        const fx = createEngine(script([{ kind: "soundvolume", args: { volume: "0.4" } }, text("x")]), { nickname: "D" }).step().effects;
        expect(fx).toContainEqual({ kind: "sfxVolume", volume: 0.4, fade: 0, channel: "" });
    });

    it("[delay] reads `time` alone, scaled", () => {
        expect(at([{ kind: "delay", args: { time: "2" } }]).timeline[0].holdSec).toBe(1);
        expect(at([{ kind: "delay", args: { delay: "2" } }]).timeline.reduce((s, f) => s + f.holdSec, 0)).toBeLessThan(1e-5);
    });

    it("quick play (ratio 0) still cuts the raw ones", () => {
        const assets = { images: { cg: "/cg.png", blocker_movi: "/imgs/blocker_movi.png" } };
        const t = at(
            [
                { kind: "image", args: { image: "cg", fadetime: "0" } },
                { kind: "imagetween", args: { xTo: "10", duration: "2", block: "true" } },
            ],
            0,
            assets,
        ).timeline;
        expect(t.every((f) => f.transitionSec === 0)).toBe(true);
    });

    it("[charslot] `delay` is the raw insert point of the slot's tween: the tween waits, a blocking wait covers delay + duration (act23side_02_beg 553)", () => {
        const t = at([{ kind: "charslot", args: { slot: "r", name: "a", posfrom: "400,0", posto: "-100,0", duration: "2.5", delay: "0.5", isblock: "true" } }], 0.5).timeline;
        const last = t.find((f) => f.state.slots.r?.x === -100);
        expect(last).toMatchObject({ transitionSec: 1.25, holdSec: 0.5, blocking: true });
        expect(last?.state.slots.r?.delaySec).toBe(0.5);
        const two = createEngine(script([{ kind: "charslot", args: { slot: "r", name: "a", posto: "5,0", duration: "1", delay: "0.5" } }, text("one"), text("two")]), { nickname: "D" });
        two.step();
        expect(two.step().timeline[0].state.slots.r?.delaySec).toBeUndefined();
    });

    it("[stickerclear block=true] waits for the next tap: a halt with nothing to read; without block it runs on", () => {
        const e = createEngine(script([{ kind: "sticker", args: { id: "a", text: "x", block: "false" } }, { kind: "stickerclear", args: { block: "true" } }, text("after")]), { nickname: "D" });
        const one = e.step();
        expect(one.halt).toMatchObject({ kind: "line", text: "", surface: "sticker" });
        expect(one.unlogged).toBe(true);
        expect(one.timeline.at(-1)?.state.stickersGone?.a).toMatchObject({ fadeSec: STICKER_TAKEDOWN_SEC });
        expect(one.timeline.at(-1)?.state.stickers).toEqual({});
        expect(e.step().halt).toMatchObject({ text: "after" });
        expect(createEngine(script([{ kind: "stickerclear" }, text("after")]), { nickname: "D" }).step().halt).toMatchObject({ text: "after" });
    });

    it("the backlog logs every sticker with text unless `hidelog`, halting or not (`PlaybackPanel._ExecuteSticker`)", () => {
        const r = createEngine(script([{ kind: "sticker", args: { id: "a", text: "free one", block: "false" } }, { kind: "sticker", args: { id: "b", text: "quiet", block: "false", hidelog: "true" } }, { kind: "sticker", args: { id: "a", text: " more", multi: "true" } }, text("line")]), { nickname: "D" }).step();
        expect(r.logged).toEqual(["free one", " more"]);
        expect(r.unlogged).toBeUndefined();
        const hidden = createEngine(script([{ kind: "sticker", args: { id: "s", text: "secret", hidelog: "true" } }, text("x")]), { nickname: "D" }).step();
        expect(hidden).toMatchObject({ halt: { kind: "line", text: "secret" }, unlogged: true });
    });

    it("an empty [dialog] or [multiline] hides the box and keeps the open multiline run (act38side_st03 lines 88..92)", () => {
        const e = createEngine(script([{ kind: "multiline", args: { name: "A" }, text: "one " }, { kind: "dialog" }, { kind: "multiline", args: { name: "A" } }, { kind: "multiline", args: { name: "A", end: "true" }, text: "two" }]), { nickname: "D" });
        e.step();
        expect(e.step().halt).toMatchObject({ kind: "line", text: "one two" });
    });

    it('[subtitle text=""] hides the subtitle and does not halt', () => {
        const r = createEngine(script([{ kind: "subtitle", args: { text: "shown", x: "300", y: "300" } }, text("one"), { kind: "subtitle", args: { text: "" } }, text("two")]), { nickname: "D" });
        r.step();
        r.step();
        const two = r.step();
        expect(two.halt).toMatchObject({ text: "two" });
        expect(two.timeline.at(-1)?.state.subtitle).toBeUndefined();
    });

    it("the backlog also logs an animtext stamp, and a `hidelog` subtitle halt is left out (`PlaybackPanel`)", () => {
        const sub = createEngine(script([{ kind: "subtitle", args: { text: "quiet", x: "300", y: "300", hidelog: "true" } }, text("x")]), { nickname: "D" }).step();
        expect(sub).toMatchObject({ halt: { text: "quiet" }, unlogged: true });
    });

    it("an empty sticker text is no text: nothing to type, no halt on a blank sticker", () => {
        const r = createEngine(script([{ kind: "sticker", args: { id: "e", text: "" } }, text("after")]), { nickname: "D" }).step();
        expect(r.halt).toMatchObject({ kind: "line", text: "after" });
        expect(r.timeline.at(-1)?.state.stickers).toEqual({});
    });

    it("a tap finishes only `m_currentSticker`: an older non-blocking sticker keeps typing into the next halt", () => {
        const e = createEngine(script([{ kind: "sticker", args: { id: "a", text: "old one", block: "false" } }, { kind: "sticker", args: { id: "b", text: "new one", block: "false" } }, text("line"), text("next")]), { nickname: "D" });
        const one = e.step().timeline.at(-1)?.state;
        expect(one?.stickerCurrent).toBe("b");
        expect([one?.stickers.a.type, one?.stickers.b.type].every(Boolean)).toBe(true);
        const two = e.step().timeline[0].state;
        expect(two.stickers.a.type).toBeDefined();
        expect(two.stickers.b.type).toBeUndefined();
        const cleared = createEngine(script([{ kind: "sticker", args: { id: "a", text: "x", block: "false" } }, { kind: "sticker", args: { id: "a" } }, text("line")]), { nickname: "D" })
            .step()
            .timeline.at(-1)?.state;
        expect(cleared?.stickerCurrent).toBeUndefined();
    });

    it('[charslot name=""] is the bare command: every slot fades out, and `end` no longer gates the block', () => {
        const t = at(
            [
                { kind: "charslot", args: { slot: "m", name: "a" } },
                { kind: "charslot", args: { name: "", duration: "1", isblock: "true", end: "false" } },
            ],
            1,
        ).timeline;
        expect(t.at(-2)).toMatchObject({ transitionSec: 1, blocking: true });
        expect(t.at(-2)?.state.slots).toEqual({});
    });
});

describe("keys CN 2.8.01 added to existing commands", () => {
    const slotEvents = (r: StepResult) => r.clock.flatMap((e) => (e.kind === "slotRotate" || e.kind === "slotAxis" || (e.kind === "slotMove" && e.mode === "abs") ? [e] : []));

    it("[charslot] angle (CN act55side: `angle=-2.3, duration=0`), x/y and xscale (28 CN uses of `xscale=-1`) reach `_offset`; the state keeps them across a named swap", () => {
        const s = script([
            { kind: "charslot", args: { slot: "l", name: "a", xscale: "-1", duration: "0.5" } },
            { kind: "charslot", args: { slot: "l", angle: "-2.3", duration: "0" } },
            { kind: "charslot", args: { slot: "l", y: "-50" } },
            text("one"),
            { kind: "charslot", args: { slot: "l", name: "b", angle: "360", duration: "1.5", inverse: "true", circles: "1", isblock: "true" } },
            text("two"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = e.step();
        expect(slotEvents(one).map(({ at: _at, ...x }) => x)).toEqual([
            { kind: "slotAxis", slot: "l", x: -1, y: null },
            { kind: "slotRotate", slot: "l", angle: -2.3, inverse: false, circles: 0, sec: 0, seq: { delay: 0 }, blocking: false },
            { kind: "slotMove", slot: "l", mode: "abs", x: null, y: -50, sec: 0, seq: { delay: 0 }, blocking: false },
        ]);
        expect(one.timeline.at(-1)?.state.slots.l).toMatchObject({ name: "a", axisX: -1, rot: -2.3, x: 0, y: -50 });
        const two = e.step();
        expect(two.timeline.at(-1)?.state.slots.l).toMatchObject({ name: "b", axisX: -1, y: -50 });
        expect(two.timeline.at(-1)?.state.slots.l?.rot).toBeCloseTo(360, 9);
        expect(two.timeline.some((f) => f.blocking && f.transitionSec === 1.5)).toBe(true);
        expect(e.unhandledKinds).toEqual({});
    });

    it("[charslot] layer is read only for a custom slot, so the two CN uses on l/r change nothing; focusduration and [character] xscale* are counted", () => {
        const s = script([{ kind: "charslot", args: { slot: "r", name: "a", layer: "2", focus: "all", duration: "2" } }, { kind: "charslot", args: { slot: "r", focusduration: "0.5" } }, { kind: "character", args: { name: "a", xscale: "-1", yscale2: "2" } }, text("one")]);
        const e = createEngine(s, { nickname: "D" });
        e.step();
        expect(e.unhandledKinds).toEqual({ "charslot:focusduration": 1, "character:xscale": 1, "character:yscale2": 1 });
    });

    it("[imagerotate] (2.8.01 `CreateRotateTween`): from the live angle the clockwise way unless `inverse`, plus `circles`; a bare one turns back to 0 clockwise", () => {
        const s = script([
            { kind: "image", args: { image: "blocker_movi" } },
            { kind: "imagerotate", args: { angle: "-24", fadetime: "1" } },
            text("one"),
            { kind: "imagerotate", args: { angle: "0", fadetime: "20" } },
            text("two"),
            { kind: "imagerotate", args: { angle: "5", fadetime: "0.3", inverse: "true", circles: "1" } },
            text("three"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = e.step().timeline;
        expect(one.at(-1)?.state.image?.rotate).toBe(-24);
        expect(one.some((f) => f.transitionSec === 1 && f.state.image?.rotate === -24)).toBe(true);
        expect(e.step().timeline.at(-1)?.state.image?.rotate).toBeCloseTo(-360, 9);
        expect(e.step().timeline.at(-1)?.state.image?.rotate).toBeCloseTo(-360 + 365, 9);
    });

    it("[interlude] dialog template (style 3): the panel carries `style` and `icharpos`/`icharscale` for the renderer", () => {
        const s = script([
            { kind: "interlude", args: { maskid: "interlude_dialog_left", channel: "5", style: "3", type: "3", name: "x", icharpos: "-152.5,345.6", icharscale: "0.5,0.5", offset: "0,50" } },
            text("one"),
            { kind: "interlude", args: { channel: "5", type: "3", name: "x", icharpos: "80,120" } },
            text("two"),
        ]);
        const e = createEngine(s, { nickname: "D" });
        const one = e.step().timeline.at(-1)?.state.interludes["5"];
        expect(one).toMatchObject({ maskId: "interlude_dialog_left", style: 3, dialogChar: { pos: [-152.5, 345.6], scale: [0.5, 0.5] } });
        expect(e.step().timeline.at(-1)?.state.interludes["5"]?.dialogChar).toEqual({ pos: [80, 120] });
    });

    it("[curtain] feather (2.8.01 `SetEdgeFeatherEnabled(grad || !Similar(fillto, 1))`): on for `grad` or a partial `fillto`, off for a plain full cover", () => {
        const s = script([
            { kind: "curtain", args: { direction: "6", fillfrom: "0", fillto: "1", fadetime: "0" } },
            { kind: "curtain", args: { direction: "2", fillfrom: "0", fillto: "0.4", fadetime: "0" } },
            { kind: "curtain", args: { direction: "0", fillfrom: "0", fillto: "1", grad: "true", fadetime: "0" } },
            text("one"),
        ]);
        const end = createEngine(s, { nickname: "D" }).step().timeline.at(-1)?.state.curtains;
        expect([end?.[6]?.feather, end?.[2]?.feather, end?.[0]?.feather]).toEqual([false, true, true]);
    });

    it("[blocker style=verticalslider] (8 CN uses) is the slide material with ENABLE_VERTICAL; the next slider without it drops vertical", () => {
        const s = script([{ kind: "blocker", args: { a: "1", r: "0", g: "0", b: "0", style: "verticalslider", inverse: "true", fadetime: "0.5", block: "true" } }, text("one"), { kind: "blocker", args: { a: "0", style: "slider", fadetime: "0.5" } }, text("two")]);
        const e = createEngine(s, { nickname: "D" });
        expect(e.step().timeline.at(-1)?.state.blocker).toMatchObject({ a: 1, slider: true, vertical: true, mirror: true });
        const two = e.step().timeline.at(-1)?.state.blocker;
        expect(two).toMatchObject({ slider: true, mirror: true });
        expect(two?.vertical).toBeUndefined();
        expect(e.unhandledKinds).toEqual({});
        expect(blockerSlides("verticalslider")).toBe(true);
    });

    it("[cgitemshake] (0 uses) is `[camerashake]` on one cg item: -1 loops a 10 s lap until stop, a finite one blocks with block=true, a bare stop ends all", () => {
        const s = script(
            [
                { kind: "cgitem", args: { image: "cg", id: "1" } },
                { kind: "cgitem", args: { image: "cg2" } },
                { kind: "cgitemshake", args: { image: "cg", id: "1" } },
                { kind: "cgitemshake", args: { image: "cg2", duration: "2", block: "true", xstrength: "5" } },
                { kind: "cgitemshake", args: { image: "nope" } },
                text("one"),
                { kind: "cgitemshake", args: { stop: "true" } },
                text("two"),
            ],
            { images: { cg: "/cg.png", cg2: "/cg2.png" } },
        );
        const e = createEngine(s, { nickname: "D", animateRatio: 0.5 });
        const one = e.step();
        const items = one.timeline.at(-1)?.state.cgItems ?? {};
        expect(items.cg_1?.shake).toMatchObject({ sec: 10, loop: true, xStrength: 1, yStrength: 0, vibrato: 10, randomness: 90, fadeOut: false });
        expect(items.cg2?.shake).toMatchObject({ sec: 1, loop: false, xStrength: 5 });
        expect(one.timeline.some((f) => f.blocking && f.transitionSec === 1)).toBe(true);
        const two = e.step().timeline.at(-1)?.state.cgItems ?? {};
        expect(Object.values(two).map((c) => c.shake)).toEqual([undefined, undefined]);
        expect(e.unhandledKinds).toEqual({ "cgitemshake:notfound": 1, "cgitemshake:render": 2 });
    });
});
