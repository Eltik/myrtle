import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoryAudio } from "#/lib/story/audio";
import { pathTables, resolvePosition } from "#/lib/story/position";
import { emptyProgress, loadProgress, PROGRESS_KEY, saveProgress, withPosition } from "#/lib/story/progress";
import type { StoryScript } from "#/types/generated/StoryScript";
import { haltForLine } from "./scrub";
import { summarizeHalts, useStoryPlayer } from "./useStoryPlayer";

vi.mock("#/components/gallery/music/player/presence", () => ({ pauseSiteMusic: () => undefined, registerOtherMusic: () => () => undefined }));

const audio = new Proxy({}, { get: () => () => undefined }) as unknown as StoryAudio;

// Legacy halts: lines 1, 2, 3, 5, 6. Current halts: lines 1, 3, 4, 5, 6.
const SCRIPT: StoryScript = {
    id: "rs",
    name: "rs",
    groupId: "g",
    wordCount: 0,
    commands: [
        { kind: "name", args: { name: "A" }, text: "zero", line: 1 },
        { kind: "sticker", args: { alignment: "left", block: "false", id: "st1", multi: "true", size: "24", text: "Danger.", width: "700", x: "180", y: "260" }, line: 2 },
        { kind: "sticker", args: { id: "st2", text: "Read me.", x: "180", y: "300", width: "700", size: "24" }, line: 3 },
        { kind: "title", args: {}, text: "Chapter One", line: 4 },
        { kind: "name", args: { name: "A" }, text: "last", line: 5 },
        { kind: "name", args: { name: "A" }, text: "after", line: 6 },
    ],
    assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} },
};

// Legacy halts: lines 1, 3. Current halts: lines 1, 2 (the title), 3. Legacy total 2, current 3.
const TITLED: StoryScript = {
    id: "tt",
    name: "tt",
    groupId: "g",
    wordCount: 0,
    commands: [
        { kind: "name", args: { name: "A" }, text: "zero", line: 1 },
        { kind: "title", args: {}, text: "Chapter One", line: 2 },
        { kind: "name", args: { name: "A" }, text: "after", line: 3 },
    ],
    assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} },
};

// Legacy halts with cutscenes on: lines 1..5; off: 1, 3, 4, 5.
const FILMED: StoryScript = {
    id: "vv",
    name: "vv",
    groupId: "g",
    wordCount: 0,
    commands: [
        { kind: "name", args: { name: "A" }, text: "one", line: 1 },
        { kind: "video", args: { res: "v" }, line: 2 },
        { kind: "name", args: { name: "A" }, text: "three", line: 3 },
        { kind: "name", args: { name: "A" }, text: "four", line: 4 },
        { kind: "name", args: { name: "A" }, text: "five", line: 5 },
    ],
    assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: { v: { mp4Url: "/v.mp4" } } },
};

const textOf = (p: ReturnType<typeof useStoryPlayer>) => (p.halt?.kind === "line" ? p.halt.text : p.halt?.kind);
const mount = (initialHalt?: number, initialLine?: number, script: StoryScript = SCRIPT, videos?: boolean) => renderHook(() => useStoryPlayer({ script, storyId: script.id, nickname: "D", audio, initialHalt, initialLine, animateRatio: 1, videos, cutsceneLabel: "c" }));

describe("resuming across the two numberings", () => {
    beforeEach(() => window.localStorage.removeItem(PROGRESS_KEY));
    afterEach(cleanup);

    it("an old position on the sticker that no longer halts resumes on the halt that shows it, and the save keeps the legacy halt with the line", () => {
        saveProgress(withPosition(emptyProgress(), "rs", { halt: 1, total: 5, choices: {} }));
        expect(resolvePosition(pathTables(SCRIPT, "D", undefined, {}), { halt: 1 })).toEqual({ halt: 1 });
        const { result } = mount();
        expect(result.current.savedHalt).toBe(1);
        act(() => result.current.resume());
        expect(textOf(result.current)).toBe("Read me.");
        expect(loadProgress().pos.rs).toMatchObject({ halt: 2, line: 3, total: 5 });
    });

    it("the library's Continue link (?halt=<saved legacy halt>) lands on the saved line, a halt the legacy engine never had, with the reach intact", () => {
        saveProgress(withPosition(emptyProgress(), "rs", { halt: 2, line: 4, reach: 4, reachLine: 6, total: 5, choices: {} }));
        const { result } = mount(2);
        expect(textOf(result.current)).toBe("Chapter One");
        expect(result.current.backlog.map((b) => b.text)).toContain("after");
        expect(loadProgress().pos.rs).toMatchObject({ halt: 2, line: 4, reach: 4, reachLine: 6 });
    });

    it("a shared ?halt= link counts in the legacy numbering, not this engine's", () => {
        expect(textOf(mount(3).result.current)).toBe("last");
        cleanup();
        // Legacy halt 2 is line 3; this engine's halt 2 is the title on line 4.
        expect(textOf(mount(2).result.current)).toBe("Read me.");
        cleanup();
        expect(textOf(mount(1, undefined, TITLED).result.current)).toBe("after");
    });

    it("?halt=0 beside a line an old client left behind opens on the first line", () => {
        saveProgress(withPosition(emptyProgress(), "rs", { halt: 0, line: 4, total: 5, choices: {} }));
        expect(textOf(mount(0).result.current)).toBe("zero");
    });

    it("the saved total counts legacy halts, which old clients and the library's 'line N of M' read", () => {
        const { result } = mount(undefined, undefined, TITLED);
        expect(result.current.totalHalts).toBe(3);
        act(() => result.current.start());
        expect(loadProgress().pos.tt).toMatchObject({ halt: 0, line: 1, total: 2 });
    });

    it("Continue on legacy halt 0 (?halt=0) opens on the saved line; From start (?line=1) opens at the top", () => {
        const { result } = mount(undefined, undefined, TITLED);
        act(() => result.current.start());
        act(() => result.current.advance());
        expect(textOf(result.current)).toBe("Chapter One");
        const pos = loadProgress().pos.tt;
        expect(pos).toMatchObject({ halt: 0, line: 2, total: 2 });
        cleanup();
        expect(textOf(mount(pos.halt, undefined, TITLED).result.current)).toBe("Chapter One");
        cleanup();
        expect(textOf(mount(undefined, 1, TITLED).result.current)).toBe("zero");
        expect(loadProgress().pos.tt).toMatchObject({ halt: 0, line: 1 });
    });

    it("an old client that moved the reader on wins over the line it left behind", () => {
        saveProgress(withPosition(emptyProgress(), "rs", { halt: 3, line: 4, total: 5, choices: {} }));
        const { result } = mount();
        act(() => result.current.resume());
        expect(textOf(result.current)).toBe("last");
    });

    it("a line saved with cutscenes on resumes on that line with them off, and back, without drifting", () => {
        saveProgress(withPosition(emptyProgress(), "vv", { halt: 3, line: 4, total: 5, choices: {} }));
        const off = mount(undefined, undefined, FILMED, false);
        act(() => off.result.current.resume());
        expect(textOf(off.result.current)).toBe("four");
        // Written in this device's numbering, as the deployed build would have.
        expect(loadProgress().pos.vv).toMatchObject({ halt: 2, line: 4, total: 4 });
        cleanup();
        const on = mount(undefined, undefined, FILMED);
        act(() => on.result.current.resume());
        expect(textOf(on.result.current)).toBe("four");
        expect(loadProgress().pos.vv).toMatchObject({ halt: 3, line: 4, total: 5 });
    });

    it("a saved cutscene resumes on the next line with cutscenes off, never before it", () => {
        saveProgress(withPosition(emptyProgress(), "vv", { halt: 1, line: 2, total: 5, choices: {} }));
        const { result } = mount(undefined, undefined, FILMED, false);
        act(() => result.current.resume());
        expect(textOf(result.current)).toBe("three");
    });

    it("?line= names a script line and needs no numbering", () => {
        const summaries = summarizeHalts(SCRIPT, "D", undefined, "c");
        expect(haltForLine(summaries, 2)).toBe(1);
        expect(haltForLine(summaries, 4)).toBe(2);
    });
});
