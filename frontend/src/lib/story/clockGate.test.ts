/**
 * The corpus gate on a checked-in subset: forward play through the engine and the renderer clock must settle, at every
 * halt, on the picture a landing draws. The subset holds the scripts where that once failed (bare `[charslot]` clears,
 * reused zoomed images, offsets kept by a clear, an exit left off canvas, a grayscale fade outlasting a later one);
 * `bun scripts/clock-gate.ts <dir>` runs the whole corpus.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import { clockGate } from "./clockGate";
import { applyEvent, createSim, stepSim } from "./clockSim";
import { createEngine } from "./engine";
import { drawnOf, foreOf } from "./slotSim";

const dir = join(import.meta.dirname, "__fixtures__");
const files = [...readdirSync(join(dir, "gate")).map((f) => join("gate", f)), "main_0_0_welcome_to_guide.json", "main_15_level_main_15-08_end.json"];

describe("forward play settles where a landing does, at every halt", () => {
    for (const f of files)
        it(f, () => {
            const script = JSON.parse(readFileSync(join(dir, f), "utf8")) as StoryScript;
            expect(clockGate(script)).toEqual([]);
        });
});

describe("kv entries in the settled comparison", () => {
    const script = (commands: Array<{ kind: string; args?: Record<string, string>; text?: string }>) =>
        ({ id: "g", name: "g", groupId: "g", wordCount: 0, keyCase: "exact", commands: commands.map((c, i) => ({ args: {}, ...c, line: i + 1 })), assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} } }) as unknown as StoryScript;
    const kv = (args: Record<string, string>) => ({ kind: "avgdisplay", args: { id: "k", ...args } });

    it("a scrub, a re-scrub and a holder replaced mid-entry all settle on the landing's `to`", () => {
        const s = script([
            kv({ name: "kv", slot: "cgover", style: "animekv", entryfrom: "0", entryto: "0.6", duration: "3" }),
            { kind: "text", text: "a" },
            kv({ entryfrom: "0.6", entryto: "0.2", duration: "1", block: "true" }),
            { kind: "text", text: "b" },
            kv({ name: "kv2", slot: "cgover", style: "animekv", entryto: "1", duration: "5" }),
            kv({ entryfrom: "0.1", entryto: "0.3" }),
            { kind: "text", text: "c" },
        ]);
        expect(clockGate(s)).toEqual([]);
    });

    it("the engine hands the clock each new entry: from, to, scaled seconds, ease and whether the command waits on it", () => {
        const s = script([kv({ name: "kv", slot: "cgover", style: "animekv", entryto: "0.5", duration: "2" }), { kind: "text", text: "a" }]);
        const r = createEngine(s, { nickname: "D" }).begin();
        expect(r.clock.filter((e) => e.kind === "kvEntry")).toMatchObject([{ id: "k", from: 0, to: 0.5, sec: 2, ease: "OutQuad", blocking: false }]);
    });
});

/** Engine decisions the gate cannot judge, because the engine's own end-of-step pass runs the same simulation. */
describe("slot commands the gate shares with the engine", () => {
    const SPRITES = { a: { bodyUrl: "/a.png" }, b: { bodyUrl: "/b.png" }, "a#2": { bodyUrl: "/a2.png" }, char_empty: { bodyUrl: "/empty.png" } };
    const play = (commands: Array<{ kind: string; args?: Record<string, string>; text?: string }>) => {
        const script = { id: "g", name: "g", groupId: "g", wordCount: 0, keyCase: "exact", commands: commands.map((c, i) => ({ args: {}, ...c, line: i + 1 })), assets: { backgrounds: {}, images: {}, characters: SPRITES, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} } } as unknown as StoryScript;
        const engine = createEngine(script, { nickname: "D" });
        const sim = createSim({ dialog: false });
        let t = 0;
        let last = engine.begin();
        for (let r = last, g = 0; g < 100; r = engine.step(), g++) {
            for (const e of r.clock) applyEvent(sim, e, t + e.at * 1000);
            t += 600000;
            stepSim(sim, t);
            last = r;
            if (r.halt.kind === "end") break;
        }
        return { sim, last };
    };
    const drawn = (sim: ReturnType<typeof createSim>, k: "l" | "m" | "r") => {
        const s = sim.slots.slots[k];
        return s ? drawnOf(s).map((i) => i.name) : [];
    };

    it("a bare [charslot] clears every slot at once when it has no duration, so a named one in the same batch stays (`_DoCleanSlot`)", () => {
        for (const duration of ["0", "1"]) {
            const { sim } = play([
                { kind: "charslot", args: { slot: "l", name: "a" } },
                { kind: "charslot", args: { slot: "r", name: "b" } },
                { kind: "text", text: "x" },
                { kind: "charslot", args: { duration } },
                { kind: "charslot", args: { slot: "l", name: "b", focus: "l", duration } },
                { kind: "charslot", args: { slot: "r", name: "a#2", focus: "l", duration } },
                { kind: "text", text: "y" },
            ]);
            expect([drawn(sim, "l"), drawn(sim, "r")], `duration ${duration}`).toEqual([["b"], ["a#2"]]);
        }
    });

    it("a bare [charslot] zeroes the offset of a slot a [character] emptied", () => {
        const { sim } = play([{ kind: "charslot", args: { slot: "l", name: "a", posfrom: "0,0", posto: "100,0" } }, { kind: "text", text: "x" }, { kind: "character" }, { kind: "text", text: "y" }, { kind: "charslot" }, { kind: "charslot", args: { slot: "l", name: "b" } }, { kind: "text", text: "z" }]);
        expect(sim.slots.slots.l?.x).toBe(0);
        const later = play([
            { kind: "charslot", args: { slot: "l", name: "a", posfrom: "0,0", posto: "100,0" } },
            { kind: "text", text: "x" },
            { kind: "charslot", args: { duration: "1" } },
            { kind: "text", text: "y" },
            { kind: "charslot", args: { slot: "l", name: "b" } },
            { kind: "text", text: "z" },
        ]);
        expect(later.sim.slots.slots.l?.x).toBe(0);
    });

    it("a blocking zero-length [charslot] ends the batch, so a later focus dims its slot and a later alpha holds", () => {
        const dim = play([
            { kind: "charslot", args: { slot: "l", name: "a", isblock: "true" } },
            { kind: "charslot", args: { slot: "r", name: "b", focus: "r", isblock: "true" } },
            { kind: "text", text: "x" },
        ]);
        expect(dim.sim.slots.slots.l ? foreOf(dim.sim.slots.slots.l).rgb : 1).toBe(0.5);
        const shown = play([
            { kind: "charslot", args: { slot: "r", name: "b", afrom: "0", ato: "0", duration: "0", isblock: "true" } },
            { kind: "charslot", args: { slot: "r", afrom: "0", ato: "1" } },
            { kind: "text", text: "x" },
        ]);
        expect(shown.sim.slots.slots.r ? foreOf(shown.sim.slots.slots.r).alpha : 0).toBe(1);
    });

    it("[character] onto a slot showing `char_empty` keeps the slot's offset; onto any other it goes home (`Set`)", () => {
        const kept = play([
            { kind: "charslot", args: { slot: "m", name: "a", posfrom: "0,0", posto: "100,0" } },
            { kind: "charslot", args: { slot: "m", name: "char_empty" } },
            { kind: "text", text: "x" },
            { kind: "character", args: { name: "b" } },
            { kind: "text", text: "y" },
        ]);
        expect(kept.sim.slots.slots.m?.x).toBe(100);
        const home = play([
            { kind: "charslot", args: { slot: "m", name: "a", posfrom: "0,0", posto: "100,0" } },
            { kind: "text", text: "x" },
            { kind: "character", args: { name: "b" } },
            { kind: "text", text: "y" },
        ]);
        expect(home.sim.slots.slots.m?.x).toBe(0);
    });

    it("an `end=false` charslot leaves its slot's Sequence dead in the state, so a landing carries it", () => {
        const { last } = play([
            { kind: "charslot", args: { slot: "m", name: "a", end: "false" } },
            { kind: "text", text: "x" },
            { kind: "text", text: "y" },
        ]);
        expect(last.timeline.at(-1)?.state.slotSeqDead).toEqual(["m"]);
    });

    it("[character] clears a slot whose character walked off, which the client still holds", () => {
        const { sim } = play([
            { kind: "character", args: { name: "a", name2: "b" } },
            { kind: "text", text: "x" },
            { kind: "characteraction", args: { name: "right", type: "exit", direction: "right" } },
            { kind: "text", text: "y" },
            { kind: "character", args: { name: "a" } },
            { kind: "text", text: "z" },
        ]);
        expect(drawn(sim, "r")).toEqual([]);
    });
});
