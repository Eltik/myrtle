import { describe, expect, it } from "vitest";
import { nextShownLine, type ShownLine } from "./shownLine";
import { perCharMs } from "./TextBox";

const narration = { text: "They give way when police or officials show up.", isNarration: true };
const police = { speaker: "Ursine Police", text: "Halt.", isNarration: false };

describe("nextShownLine", () => {
    it("prints the first line at once, box visible or not", () => {
        expect(nextShownLine(null, narration, 1, false)).toEqual({ ...narration, speaker: undefined, revealKey: 1 });
    });

    it("holds the old line while the box is hidden for the new halt (the hide-and-cut flash)", () => {
        const shown: ShownLine = { ...narration, revealKey: 1 };
        // The player is on the police line; the scene's first frame hides the box.
        expect(nextShownLine(shown, police, 2, false)).toBe(shown);
        // The box comes back with the halt's own frame: now the new line prints.
        expect(nextShownLine(shown, police, 2, true)).toEqual({ ...police, revealKey: 2 });
    });

    it("switches on the first frame when the box never hides (ordinary dialogue)", () => {
        const shown: ShownLine = { ...narration, revealKey: 1 };
        expect(nextShownLine(shown, police, 2, true)).toEqual({ ...police, revealKey: 2 });
    });

    it("latches on the reveal key: a later hidden frame in the same step keeps the new line", () => {
        const shown: ShownLine = { ...police, revealKey: 2 };
        expect(nextShownLine(shown, police, 2, false)).toBe(shown);
    });

    it("is idempotent within a render, so a strict-mode double render prints the same line", () => {
        const shown: ShownLine = { ...narration, revealKey: 1 };
        const once = nextShownLine(shown, police, 2, true);
        expect(nextShownLine(once, police, 2, true)).toBe(once);
    });

    it("a line on another surface switches at once: the caller passes the box as visible for it", () => {
        // A sticker or subtitle line never shows the box; the reader ORs
        // `surface !== "box"` into the flag, so the rule must switch on it.
        const shown: ShownLine = { ...narration, revealKey: 1 };
        const fullscreen = { text: "You have crossed the line.", isNarration: true };
        expect(nextShownLine(shown, fullscreen, 2, true)).toEqual({ ...fullscreen, speaker: undefined, revealKey: 2 });
    });

    it("a multiline part carries where its typing starts and its own speed to the box", () => {
        const part = { speaker: "Sciurus", text: "HE PISSES ME OFF SO MUCH!!", isNarration: false, multiline: { typedFrom: 20, charDelay: 0.2 } };
        expect(nextShownLine(null, part, 3, true)).toEqual({ speaker: "Sciurus", text: part.text, isNarration: false, revealKey: 3, typedFrom: 20, charDelay: 0.2 });
    });
});

describe("perCharMs", () => {
    it("is the reader's speed, scaled by a part's delay against the dialogue's 0.04 s, and 0 for an instant part", () => {
        expect(perCharMs(25)).toBe(40);
        expect(perCharMs(25, 0.04)).toBe(40);
        expect(perCharMs(25, 0.2)).toBe(200);
        expect(perCharMs(50, 0.01)).toBe(5);
        expect(perCharMs(25, 0)).toBe(0);
    });

    it("a multiline part with no `delay` takes the controller delay as its delay, so it scales twice off the default speed; below 0 it types at the raw 0.04", () => {
        expect(perCharMs(25, undefined, true)).toBeCloseTo(40, 9);
        expect(perCharMs(50, undefined, true)).toBeCloseTo(10, 9);
        expect(perCharMs(10, undefined, true)).toBeCloseTo(250, 9);
        expect(perCharMs(50)).toBeCloseTo(20, 9);
        expect(perCharMs(50, 0.2, true)).toBeCloseTo(100, 9);
        expect(perCharMs(50, -1, true)).toBeCloseTo(40, 9);
        expect(perCharMs(120, -1)).toBeCloseTo(40, 9);
    });
});
