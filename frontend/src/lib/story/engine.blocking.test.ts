import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import { createEngine } from "./engine";

type Cmd = { kind: string; args?: Record<string, string>; text?: string };

function script(commands: Cmd[]): StoryScript {
    return {
        id: "t",
        name: "t",
        groupId: "g",
        wordCount: 0,
        keyCase: "exact",
        commands: commands.map((c, i) => ({ kind: c.kind, args: c.args ?? {}, text: c.text, line: i + 1 })),
        assets: { backgrounds: { bg: "/bg.png" }, images: { img: "/img.png" }, characters: { a: { bodyUrl: "/a.png" }, b: { bodyUrl: "/b.png" } }, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} },
    };
}

/** Whether the command's own transition holds the reader: the frames it adds after the setup commands. */
function blocks(setup: Cmd[], cmd: Cmd): boolean {
    const e = createEngine(script([...setup, { kind: "text", text: "set" }, cmd, { kind: "text", text: "x" }]), { nickname: "D" });
    e.step();
    return e.step().timeline.some((f) => f.blocking && f.transitionSec > 0);
}

/** [kind, setup, args, the key the client reads, the key it does NOT read]. Every default is false. */
const TABLE: Array<[string, Cmd[], Record<string, string>, "block" | "isblock", "block" | "isblock"]> = [
    ["character", [], { name: "a", fadetime: "1" }, "isblock", "block"],
    ["charslot", [], { slot: "l", name: "a", duration: "1" }, "isblock", "block"],
    ["characteraction", [{ kind: "character", args: { name: "a", fadetime: "0" } }], { name: "middle", type: "move", xpos: "10", duration: "1" }, "isblock", "block"],
    ["image", [], { image: "img", fadetime: "1" }, "block", "isblock"],
    ["background", [], { image: "bg", fadetime: "1" }, "block", "isblock"],
    ["imagerotate", [{ kind: "image", args: { image: "img" } }], { angle: "10", fadetime: "1" }, "block", "isblock"],
    ["imagetween", [{ kind: "image", args: { image: "img" } }], { xto: "10", duration: "1" }, "block", "isblock"],
    ["backgroundtween", [{ kind: "background", args: { image: "bg" } }], { xto: "10", duration: "1" }, "block", "isblock"],
    ["cameraeffect", [], { effect: "Grayscale", amount: "1", fadetime: "1" }, "block", "isblock"],
    ["camerashake", [], { duration: "0.5" }, "block", "isblock"],
    ["charactercutin", [], { widgetID: "1", name: "a", fadetime: "1" }, "block", "isblock"],
    ["curtain", [], { fillfrom: "0", fillto: "1", direction: "0", fadetime: "1" }, "block", "isblock"],
    ["blocker", [], { a: "1", fadetime: "1" }, "block", "isblock"],
];

describe("blocking flags are the client's", () => {
    for (const [kind, setup, args, key, other] of TABLE) {
        it(`[${kind}] blocks only on \`${key}\` (default false); \`${other}\` is not read`, () => {
            expect(blocks(setup, { kind, args })).toBe(false);
            expect(blocks(setup, { kind, args: { ...args, [key]: "true" } })).toBe(true);
            expect(blocks(setup, { kind, args: { ...args, [other]: "true" } })).toBe(false);
        });
    }

    it("[charslot] with `end=false` never blocks (`_ExecuteCharslot`)", () => {
        expect(blocks([], { kind: "charslot", args: { slot: "l", name: "a", duration: "1", isblock: "true", end: "false" } })).toBe(false);
    });

    it("[camerashake] blocks for its duration only when it ends: a looping shake never holds the reader", () => {
        const e = createEngine(
            script([
                { kind: "camerashake", args: { duration: "0.5", block: "true" } },
                { kind: "text", text: "x" },
            ]),
            { nickname: "D", animateRatio: 2 },
        );
        expect(e.step().timeline[0]).toMatchObject({ transitionSec: 1, blocking: true });
        expect(blocks([], { kind: "camerashake", args: { block: "true" } })).toBe(false);
        expect(blocks([], { kind: "camerashake", args: { duration: "0.5", block: "true", stop: "true" } })).toBe(false);
    });

    it("a jump lands where walking lands across blocking shakes and fades", () => {
        const s = script([
            { kind: "camerashake", args: { duration: "0.25", block: "true" } },
            { kind: "character", args: { name: "a", isblock: "true", fadetime: "0.5" } },
            { kind: "text", text: "one" },
            { kind: "image", args: { image: "img", fadetime: "1" } },
            { kind: "text", text: "two" },
        ]);
        const e = createEngine(s, { nickname: "D" });
        const forward = [e.begin(), e.step()].map((r) => r.timeline.at(-1)?.state);
        for (let i = 0; i < 2; i++) expect(createEngine(s, { nickname: "D" }).goTo(i, {}).timeline[0].state).toEqual(forward[i]);
    });
});
