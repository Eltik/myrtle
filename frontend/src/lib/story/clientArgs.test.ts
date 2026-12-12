import { describe, expect, it } from "vitest";
import { clientArgs, int } from "./args";
import { createEngine } from "./engine";

// Every mis-cased key in the EN corpus (208 commands) with the literal the
// client's executor reads instead: [command, written, client literal].
const CENSUS: Array<[string, string, string]> = [
    ["playsound", "Delay", "delay"],
    ["largebgtween", "xfrom", "xFrom"],
    ["imagetween", "yfrom", "yFrom"],
    ["imagetween", "xfrom", "xFrom"],
    ["delay", "TIME", "time"],
    ["backgroundtween", "yScaleto", "yScaleTo"],
    ["imagetween", "yTO", "yTo"],
    ["imagetween", "yto", "yTo"],
    ["imagetween", "yScaleto", "yScaleTo"],
    ["background", "xscale", "xScale"],
    ["cgitem", "aFrom", "afrom"],
    ["cgitem", "aTo", "ato"],
    ["backgroundtween", "xfrom", "xFrom"],
    ["backgroundtween", "yfrom", "yFrom"],
    ["largebgtween", "yfrom", "yFrom"],
    ["largebgtween", "xto", "xTo"],
    ["charslot", "Duration", "duration"],
    ["imagetween", "xTO", "xTo"],
    ["imagetween", "xto", "xTo"],
    ["imagetween", "xScaleto", "xScaleTo"],
    ["effect", "xTo", "xto"],
    ["charslot", "posTo", "posto"],
    ["backgroundtween", "xto", "xTo"],
    ["backgroundtween", "yto", "yTo"],
    ["background", "yscale", "yScale"],
];

describe("parameter keys are case-sensitive, as the client's Dictionary is", () => {
    it.each(CENSUS)("[%s] `%s=` is not the client's `%s`: dropped; the exact literal is read", (kind, written, literal) => {
        expect(clientArgs(kind, { [written]: "7" })).toEqual({});
        expect(clientArgs(kind, { [literal]: "7" })).toEqual({ [literal.toLowerCase()]: "7" });
    });

    it("an all-lowercase script (the old parser) still reads every key whose client literal is lowercase", () => {
        expect(clientArgs("playsound", { key: "$a", delay: "1", volume: "0.5" })).toEqual({ key: "$a", delay: "1", volume: "0.5" });
        expect(clientArgs("charactercutin", { widgetid: "1", name: "a" })).toEqual({ name: "a" });
        expect(clientArgs("sandboxv2", { Mode: "x" })).toEqual({ mode: "x" });
    });

    it("the engine sees the filtered keys: `[playsound Delay=1]` plays at once, `[delay TIME=2]` waits nothing", () => {
        const script = {
            id: "t",
            name: "t",
            groupId: "g",
            wordCount: 0,
            keyCase: "exact",
            commands: [
                { kind: "playsound", args: { key: "$a", Delay: "1" }, line: 1 },
                { kind: "delay", args: { TIME: "2" }, line: 2 },
                { kind: "text", args: {}, text: "x", line: 3 },
            ],
            assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: { $a: "/a.ogg" }, avatars: {}, imageSizes: {}, videos: {} },
        };
        const r = createEngine(script, { nickname: "D" }).step();
        expect(r.effects.find((e) => e.kind === "sound")).toMatchObject({ delay: 0 });
        // Only the frame the runner yields after a blocking command (`BATCH_YIELD_SEC`).
        expect(r.timeline.reduce((s, f) => s + f.holdSec, 0)).toBeLessThan(1e-5);
        // A payload without the mark (an old backend lowercased every key) is matched case-insensitively: `delay` is read.
        const old = {
            ...script,
            keyCase: undefined,
            commands: [
                { kind: "playsound", args: { key: "$a", delay: "1" }, line: 1 },
                { kind: "imagetween", args: { xfrom: "5", duration: "0" }, line: 2 },
                { kind: "text", args: {}, text: "x", line: 3 },
            ],
        };
        expect(
            createEngine(old, { nickname: "D" })
                .step()
                .effects.find((e) => e.kind === "sound"),
        ).toMatchObject({ delay: 1 });
    });

    it('without `keyCase: "exact"` every key is read whatever its case (old backend: xfrom stands for xFrom)', () => {
        expect(clientArgs("imagetween", { xfrom: "5", widgetid: "1" }, false)).toEqual({ xfrom: "5", widgetid: "1" });
        expect(clientArgs("charactercutin", { widgetid: "1" }, false)).toEqual({ widgetid: "1" });
    });
});

describe("an int read is Convert.ToInt32 on the JSON number", () => {
    it("rounds half to even, never truncates: the 127 fractional characteraction `times` and character `focus=0.6`", () => {
        expect(["0.2", "0.3", "0.5", "0.6", "0.8", "1.5", "2.5", "-2.5", "-0.6", "3"].map((v) => int(v, 9))).toEqual([0, 0, 0, 1, 1, 2, 2, -2, -1, 3]);
        expect([int(undefined, 3), int("", 3), int("x", 3)]).toEqual([3, 3, 3]);
    });

    it("the engine reads `times` and `focus` through it", () => {
        const sprite = { name: "a", bodyUrl: "/a.png", faceUrl: null, faceRect: null, alphaUrl: null, size: { w: 10, h: 10 }, pivot: { x: 0.5, y: 0.5 } };
        const r = createEngine(
            {
                id: "t",
                name: "t",
                groupId: "g",
                wordCount: 0,
                keyCase: "exact",
                commands: [
                    { kind: "charslot", args: { slot: "l", name: "a" }, line: 1 },
                    { kind: "characteraction", args: { name: "left", type: "shake", times: "0.8" }, line: 2 },
                    { kind: "text", text: "x", args: {}, line: 3 },
                ],
                assets: { backgrounds: {}, images: {}, characters: { a: sprite }, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} },
            } as never,
            { nickname: "D" },
        ).step();
        expect(r.timeline.find((f) => f.state.slots.l?.action)?.state.slots.l?.action?.times).toBe(1);
    });
});
