/**
 * The reader as the browser drives it: press Space, get the next line. The
 * engine's own tests walk all 122 halts of the tutorial without throwing, and
 * they still passed while the reader STALLED at halt 6, because the stall was
 * in the reveal handshake between `TextBox` and `StoryReader`, not in the
 * engine. This test presses through the fixture the way a reader does.
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import welcomeJson from "#/lib/story/__fixtures__/main_0_0_welcome_to_guide.json";
import { AUTO_WAIT_PER_CHAR, DEFAULT_SETTINGS } from "#/lib/story/settings";
import type { StoryScript } from "#/types/generated/StoryScript";
import { StoryReader } from "./StoryReader";
import { apply, type DrawnLeaf, sceneOf } from "./sceneGraph";

const welcome = welcomeJson as StoryScript;

vi.mock("@tanstack/react-router", () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a href="/stories">{children}</a>,
    useNavigate: () => () => undefined,
}));

/** Every element the reader scrolled into view, in order: the backlog test reads it. */
const scrolledTo: Element[] = [];

/** Every `setMusicDucked` the reader made, in order: the cutscene test reads it. */
const ducked: boolean[] = [];

/** Every `playSound` the reader made, with the fake clock's time: the timed-effects tests read it. */
const played: Array<{ url: string; at: number; loop: boolean }> = [];

/** Every `playMusic` request the reader made: the music-delay test reads it. */
const musicAsked: Array<{ loop?: string; delaySec?: number; crossfade: number }> = [];

// jsdom has no Web Audio and no fullscreen; the reader must not need them.
vi.mock("#/lib/story/audio", () => ({
    createStoryAudio: () => ({
        arm: () => false,
        armed: false,
        playMusic: (req: { loop?: string; delaySec?: number; crossfade: number }) => musicAsked.push(req),
        stopMusic: () => undefined,
        setCueVolume: () => undefined,
        playSound: (url: string, o: { loop?: boolean }) => played.push({ url, at: Date.now(), loop: o?.loop === true }),
        stopSounds: () => undefined,
        setSfxCueVolume: () => undefined,
        resetSfxLevels: () => undefined,
        snapshot: () => undefined,
        noteHalt: () => undefined,
        setMasterMusic: () => undefined,
        setMasterSfx: () => undefined,
        setMuted: () => undefined,
        setMusicDucked: (d: boolean) => ducked.push(d),
        dispose: () => undefined,
        lastFallback: false,
    }),
}));

function renderReader(script: StoryScript = welcome, props: Partial<React.ComponentProps<typeof StoryReader>> = {}) {
    return render(
        <I18nProvider locale="en" available={[]} messages={{}}>
            <StoryReader script={script} entry={null} groupName="Prologue" category="main" previous={null} next={null} {...props} />
        </I18nProvider>,
    );
}

/** A two-command script: one cutscene, then one line. */
const CLIP = { webmUrl: "/video/main_10/main_10_enter.webm", mp4Url: "/video/main_10/main_10_enter.mp4" };
function cutsceneScript(res = "video/main_10/main_10_enter.mp4"): StoryScript {
    return {
        id: "cut",
        name: "cut",
        groupId: "g",
        wordCount: 0,
        commands: [
            { kind: "video", args: { res }, line: 1 },
            { kind: "text", args: {}, text: "after the clip", line: 2 },
        ],
        assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: { [res]: CLIP } },
    };
}

/** Advance real-ish time: the frame timeline uses setTimeout, the reveal uses rAF. */
function tick(ms: number) {
    act(() => {
        vi.advanceTimersByTime(ms);
    });
}

function pressSpace() {
    act(() => {
        fireEvent.keyDown(window, { key: " " });
    });
}

function currentLine(): string {
    // The typed text only: the line also holds an invisible copy of the whole
    // line that reserves the box's height (`TextBox`).
    return screen.queryByTestId("story-line")?.querySelector("[data-story-line-revealed]")?.textContent ?? "";
}

/** Space does nothing on a decision, so a walk-through takes the first option. */
function takeFirstOptionIfOffered(): boolean {
    const option = document.querySelector("[data-story-option]");
    if (!(option instanceof HTMLElement)) return false;
    act(() => {
        fireEvent.click(option);
    });
    return true;
}

function haltLabel(): string {
    return screen.getByTestId("story-halt").textContent ?? "";
}

describe("StoryReader", () => {
    beforeEach(() => {
        window.localStorage.clear();
        ducked.length = 0;
        played.length = 0;
        vi.useFakeTimers();
        // jsdom has no rAF loop under fake timers; drive it off the timer queue.
        vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16) as unknown as number);
        vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
        // jsdom has no Web Animations; the dialogs' scroll area asks for them.
        if (!("getAnimations" in Element.prototype)) Object.defineProperty(Element.prototype, "getAnimations", { value: () => [], configurable: true });
        // Nor scrollIntoView; the backlog's anchor scroll is recorded instead.
        scrolledTo.length = 0;
        Object.defineProperty(Element.prototype, "scrollIntoView", {
            value(this: Element) {
                scrolledTo.push(this);
            },
            configurable: true,
        });
    });
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("advances 30 halts on Space: two presses per line, never stalling", () => {
        renderReader();
        // The title card: the first press starts the story.
        pressSpace();
        tick(50);
        expect(haltLabel()).toBe("0");

        // Each line takes at most two presses: one to finish the reveal, one to
        // advance. 90 presses is a generous budget for 30 halts; the stall made
        // halt 6 absorb every press after it.
        let presses = 0;
        while (Number(haltLabel()) < 29 && presses < 90) {
            if (!takeFirstOptionIfOffered()) pressSpace();
            tick(1600);
            presses += 1;
        }
        expect(Number(haltLabel())).toBeGreaterThanOrEqual(29);
    }, 30_000);

    it("crosses the halt 6 to 7 boundary that stalled: [dialog] then [delay] then a shorter line", () => {
        renderReader();
        pressSpace();
        tick(50);
        for (let i = 0; i < 20 && Number(haltLabel()) < 6; i++) {
            pressSpace();
            tick(1600);
        }
        expect(haltLabel()).toBe("6");
        expect(currentLine()).toContain("She still needs you.");
        // Two presses: complete the reveal, then advance across the 1 s delay.
        pressSpace();
        tick(1600);
        pressSpace();
        tick(1600);
        expect(haltLabel()).toBe("7");
        expect(currentLine()).toContain("December 23rd");
    });

    it("renders an empty speaker line as narration with no speaker plate", () => {
        renderReader();
        pressSpace();
        tick(1600);
        // Halt 0 of the tutorial is `[name=""] Ah, it's you.`: no name, so narration.
        expect(currentLine()).toContain("Ah, it's you.");
        expect(screen.queryByTestId("story-speaker")).toBeNull();
        expect(screen.getByTestId("story-line").getAttribute("data-narration")).toBe("true");
        // `_ExecuteDialog` draws it as ordinary dialog with an empty name: no italic, no dimmed colour.
        expect(screen.getByTestId("story-line").className).not.toMatch(/italic|text-white\/85/);
    });

    it("substitutes the Doctor's name from settings", () => {
        window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ v: 1, nickname: "Verifier", cps: 400 }));
        const line = welcome.commands.find((c) => c.text?.includes("{@nickname}"));
        expect(line?.text).toBe("...Dr. {@nickname}.");
        renderReader({ ...welcome, commands: [line as StoryScript["commands"][number]] });
        pressSpace();
        tick(1600);
        expect(currentLine()).toBe("...Dr. Verifier.");
    });

    it("a cutscene halt draws the video layer, ducks the music, and Skip advances past it", () => {
        // The bare element is what this case is about, so it is CHOSEN rather than assumed: the
        // default is the full player, a lazy module that draws no element of ours, and `simple`
        // is its kill switch.
        window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ cutscenePlayer: "simple" }));
        renderReader(cutsceneScript());
        // The title card: the first press starts the story on the cutscene.
        pressSpace();
        tick(50);
        expect(haltLabel()).toBe("0");

        const layer = document.querySelector("[data-story-cutscene]");
        expect(layer).not.toBeNull();
        const video = layer?.querySelector("video");
        expect(video).not.toBeNull();
        // WebM is offered FIRST, mp4 second, and both are served through /api/assets.
        const sources = Array.from(layer?.querySelectorAll("source") ?? []).map((el) => [el.getAttribute("type"), el.getAttribute("src")]);
        expect(sources[0][0]).toBe("video/webm");
        expect(sources[0][1]).toContain("/api/assets/video/main_10/main_10_enter.webm");
        expect(sources[1][0]).toBe("video/mp4");
        expect(layer?.getAttribute("data-story-cutscene-player")).toBe("simple");
        expect(video?.hasAttribute("controls")).toBe(false);
        expect(video?.getAttribute("preload")).toBe("auto");
        // The BGM bus is held down for the length of the clip.
        expect(ducked[ducked.length - 1]).toBe(true);

        const skip = document.querySelector("[data-story-cutscene-skip]");
        expect(skip).not.toBeNull();
        act(() => {
            fireEvent.click(skip as Element);
        });
        tick(1600);
        expect(haltLabel()).toBe("1");
        expect(currentLine()).toContain("after the clip");
        expect(document.querySelector("[data-story-cutscene]")).toBeNull();
        // And the duck is released when the halt moves off the clip.
        expect(ducked[ducked.length - 1]).toBe(false);
    });

    it("Skip shows the story summary, and confirming lands on the end card with the story marked read", () => {
        renderReader({ ...welcome, synopsis: "The Doctor wakes.\nAmiya is there." });
        pressSpace();
        tick(1600);
        for (let i = 0; i < 6; i++) {
            if (!takeFirstOptionIfOffered()) pressSpace();
            tick(1600);
        }
        const before = Number(haltLabel());
        expect(before).toBeGreaterThan(0);
        act(() => {
            fireEvent.keyDown(window, { key: "s" });
        });
        const sheet = document.querySelector("[data-story-synopsis]");
        expect(sheet?.textContent).toContain("The Doctor wakes.");
        expect(sheet?.querySelectorAll("p")).toHaveLength(2);
        // Nothing moved while the sheet is up: no stepping behind it.
        tick(3000);
        expect(Number(haltLabel())).toBe(before);
        act(() => {
            fireEvent.click(document.querySelector("[data-story-skip-confirm]") as Element);
        });
        tick(50);
        expect(document.querySelector('[data-story-card="end"]')).not.toBeNull();
        const saved = JSON.parse(window.localStorage.getItem("myrtle.story.progress") ?? "{}");
        expect(saved.read[welcome.id]).toBeGreaterThan(1);
        expect(saved.pos[welcome.id]).toBeUndefined();
    });

    it("Skip on a story with no summary says so in one line and still skips", () => {
        renderReader();
        pressSpace();
        tick(1600);
        act(() => {
            fireEvent.keyDown(window, { key: "s" });
        });
        expect(document.querySelector("[data-story-synopsis-none]")).not.toBeNull();
        act(() => {
            fireEvent.click(document.querySelector("[data-story-skip-confirm]") as Element);
        });
        tick(50);
        expect(document.querySelector('[data-story-card="end"]')).not.toBeNull();
    });

    it("the log keeps the rows past a jump back, and the saved position carries the reach", () => {
        renderReader();
        pressSpace();
        tick(1600);
        while (Number(haltLabel()) < 12) {
            if (!takeFirstOptionIfOffered()) pressSpace();
            tick(1600);
        }
        const reach = Number(haltLabel());
        for (let i = 0; i < 5; i++) {
            act(() => {
                fireEvent.keyDown(window, { key: "ArrowLeft" });
            });
            tick(50);
        }
        const at = Number(haltLabel());
        expect(at).toBe(reach - 5);
        const saved = JSON.parse(window.localStorage.getItem("myrtle.story.progress") ?? "{}");
        expect(saved.pos[welcome.id].halt).toBe(at);
        expect(saved.pos[welcome.id].reach).toBe(reach);
        act(() => {
            fireEvent.keyDown(window, { key: "l" });
        });
        tick(50);
        const ahead = [...document.querySelectorAll('[data-story-backlog-row][data-story-ahead="true"]')].map((el) => Number(el.getAttribute("data-story-halt-index")));
        expect(ahead.length).toBeGreaterThan(0);
        expect(Math.max(...ahead)).toBe(reach);
        const current = document.querySelector('[data-story-backlog-row][data-story-current="true"]');
        expect(current?.getAttribute("data-story-halt-index")).toBe(String(at));
        // Opening scrolled to the CURRENT row, not the top of the story.
        tick(50);
        expect(scrolledTo.at(-1)?.querySelector("[data-story-backlog-row]")).toBe(current);

        // A reload: the resume rebuilds the log out to the saved reach.
        cleanup();
        renderReader();
        tick(50);
        pressSpace();
        tick(50);
        expect(Number(haltLabel())).toBe(at);
        act(() => {
            fireEvent.keyDown(window, { key: "l" });
        });
        tick(50);
        const resumed = [...document.querySelectorAll('[data-story-backlog-row][data-story-ahead="true"]')].map((el) => Number(el.getAttribute("data-story-halt-index")));
        expect(resumed).toEqual(ahead);
    });

    it("a sound after a [delay] in the same step is heard at its place, not when the step starts", () => {
        renderReader(
            tiny(
                [
                    { kind: "text", text: "one" },
                    { kind: "blocker", args: { a: "1", fadetime: "1", block: "true" } },
                    { kind: "delay", args: { time: "1" } },
                    { kind: "playsound", args: { key: "$boom" } },
                    { kind: "blocker", args: { a: "0", fadetime: "1", block: "true" } },
                    { kind: "text", text: "two" },
                ],
                { sounds: { $boom: "/boom.ogg" } },
            ),
        );
        pressSpace();
        tick(2000);
        pressSpace();
        const start = Date.now();
        tick(1500);
        expect(played).toHaveLength(0);
        tick(700);
        expect(played).toHaveLength(1);
        expect(played[0].at - start).toBeGreaterThanOrEqual(2000);
        expect(played[0].at - start).toBeLessThan(2100);
    });

    const stickerText = () => document.querySelector('[data-story-overlay="sticker"] > div')?.textContent ?? "";
    const stickerScript = () =>
        tiny([
            { kind: "sticker", args: { id: "s", text: "Hello" } },
            { kind: "text", text: "after" },
        ]);

    it("a typing sticker: the first tap completes the VISIBLE text (`TryFinishType`), the second advances", () => {
        renderReader(stickerScript());
        pressSpace();
        tick(100);
        const at = haltLabel();
        expect(stickerText().length).toBeLessThan(5);
        pressSpace();
        tick(20);
        expect(stickerText()).toBe("Hello");
        expect(haltLabel()).toBe(at);
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
    });

    it("auto-play waits for the sticker's visible typing (1 s a character), then 1.5 s + 0.03 s a character (`RaiseAutoClick`)", () => {
        renderReader(stickerScript());
        pressSpace();
        tick(50);
        const at = haltLabel();
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        expect(autoPressed()).toBe(true);
        // Five characters at 1 s, then 1.5 + 0.15 s: the advance lands near 6.65 s. Small steps, so each effect commits on time.
        for (let i = 0; i < 63; i++) tick(100);
        expect(haltLabel()).toBe(at);
        expect(stickerText()).toBe("Hello");
        for (let i = 0; i < 6; i++) tick(100);
        expect(haltLabel()).not.toBe(at);
    });

    const spellLine = () => document.querySelector<HTMLElement>('[data-story-spell-line="main"]');
    const reveal = () => Number(spellLine()?.style.getPropertyValue("--spell-reveal"));
    const spellScript = (style: string) =>
        tiny([
            { kind: "spellsticker", args: { id: "spell1", style, block: "true" }, text: "<p=1>Open your mouth</><p=2>opna munn</>" },
            { kind: "text", text: "after" },
        ]);

    it("[spellsticker block=true] (2.8.01): no typewriter, the text dissolves in over the show clip on the stage clock, and the tap that advances hides it", () => {
        renderReader(spellScript("sami"));
        pressSpace();
        tick(50);
        const at = haltLabel();
        expect(spellLine()?.textContent).toBe("Open your mouth");
        expect(reveal()).toBe(0);
        tick(650);
        expect(reveal()).toBeGreaterThan(0);
        expect(reveal()).toBeLessThan(1);
        tick(700);
        expect(reveal()).toBe(1);
        pressSpace();
        tick(50);
        expect(haltLabel()).not.toBe(at);
        expect(spellLine()).toBeNull();
    });

    for (const [style, sec] of [
        ["sami", 1.75],
        ["fire", 1.5167],
    ] as const)
        it(`auto-play leaves a ${style} spell sticker after its clip, ${sec} s, at any pace (\`RaiseAutoClick(float)\` waits exactly that)`, () => {
            window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ v: 1, minLineSec: 5, autoPace: 3 }));
            renderReader(spellScript(style));
            pressSpace();
            tick(50);
            const at = haltLabel();
            act(() => {
                fireEvent.keyDown(window, { key: "a" });
            });
            tick(sec * 1000 - 60);
            expect(haltLabel()).toBe(at);
            tick(120);
            expect(haltLabel()).not.toBe(at);
        });

    it("a blocking [stickertween] waits for a tap: with no sticker typing it raises no auto click, so auto-play holds", () => {
        renderReader(
            tiny([
                { kind: "sticker", args: { id: "s", text: "Hi", delay: "0" } },
                { kind: "stickertween", args: { id: "s", afrom: "0", ato: "1", aduration: "1", isend: "true", block: "true" } },
                { kind: "text", text: "after" },
            ]),
        );
        pressSpace();
        tick(50);
        pressSpace();
        tick(50);
        const at = haltLabel();
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        for (let i = 0; i < 100; i++) tick(100);
        expect(haltLabel()).toBe(at);
        expect(document.querySelector('[data-story-overlay="sticker"]')).not.toBeNull();
        pressSpace();
        tick(50);
        expect(haltLabel()).not.toBe(at);
    });

    it("a location stamp plays its 5 s clip over [animtextclean] (a no-op) and across the halt; a Back onto that halt lands it at its age", () => {
        const stamp = () => document.querySelector<HTMLElement>("[data-story-stamp]");
        renderReader(tiny([{ kind: "animtext", args: { id: "at1", name: "group_location_stamp", pos: "0,0", style: "avg_both", block: "false" }, text: "<p=1>Lungmen</>" }, { kind: "delay", args: { time: "3" } }, { kind: "animtextclean" }, { kind: "text", text: "a" }, { kind: "text", text: "b" }]));
        pressSpace();
        for (let i = 0; i < 31; i++) tick(100);
        const at = haltLabel();
        expect(Number(stamp()?.style.opacity)).toBe(1);
        for (let i = 0; i < 15; i++) tick(100);
        expect(Number(stamp()?.style.opacity)).toBeGreaterThan(0.2);
        expect(Number(stamp()?.style.opacity)).toBeLessThan(0.8);
        for (let i = 0; i < 6; i++) tick(100);
        expect(Number(stamp()?.style.opacity)).toBe(0);
        pressSpace();
        tick(400);
        pressSpace();
        tick(50);
        expect(haltLabel()).not.toBe(at);
        act(() => {
            fireEvent.keyDown(window, { key: "ArrowLeft" });
        });
        tick(50);
        expect(haltLabel()).toBe(at);
        expect(Number(stamp()?.style.opacity)).toBe(1);
        for (let i = 0; i < 25; i++) tick(100);
        expect(Number(stamp()?.style.opacity)).toBe(0);
    });

    it("a jump back to a sticker line lands with it typed: one tap advances", () => {
        renderReader(stickerScript());
        pressSpace();
        tick(100);
        const at = haltLabel();
        pressSpace();
        tick(20);
        pressSpace();
        tick(300);
        act(() => {
            fireEvent.keyDown(window, { key: "ArrowLeft" });
        });
        tick(300);
        expect(haltLabel()).toBe(at);
        expect(stickerText()).toBe("Hello");
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
    });

    const replayScript = (text: string) =>
        tiny([
            { kind: "text", text: "zero" },
            { kind: "sticker", args: { id: "s", text } },
            { kind: "text", text: "after" },
        ]);
    const readToEndThenBackTwice = () => {
        pressSpace();
        tick(50);
        for (let i = 0; i < 8; i++) {
            pressSpace();
            tick(i % 2 ? 2000 : 30);
        }
        for (let i = 0; i < 2; i++) {
            act(() => {
                fireEvent.keyDown(window, { key: "ArrowLeft" });
            });
            tick(300);
        }
    };

    it("after Back, a replayed sticker types again: the first tap completes it, the second advances (sequence numbers restart on a replay)", () => {
        renderReader(replayScript("Hello"));
        readToEndThenBackTwice();
        expect(currentLine()).toBe("zero");
        pressSpace();
        tick(30);
        const at = haltLabel();
        expect(stickerText().length).toBeLessThan(5);
        pressSpace();
        tick(30);
        expect(stickerText()).toBe("Hello");
        expect(haltLabel()).toBe(at);
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
    });

    it("after Back, auto-play waits out a replayed sticker's typing", () => {
        renderReader(replayScript("x".repeat(100)));
        readToEndThenBackTwice();
        pressSpace();
        tick(30);
        const at = haltLabel();
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        for (let i = 0; i < 100; i++) tick(100);
        expect(haltLabel()).toBe(at);
        expect(stickerText().length).toBeLessThan(100);
    });

    it("an older non-blocking sticker still typing does not hold the current sticker's halt (only `m_currentSticker` counts)", () => {
        renderReader(
            tiny([
                { kind: "sticker", args: { id: "old", text: "x".repeat(80), block: "false" } },
                { kind: "sticker", args: { id: "s", text: "Hi" } },
                { kind: "text", text: "after" },
            ]),
        );
        pressSpace();
        tick(100);
        const at = haltLabel();
        pressSpace();
        tick(30);
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
    });

    it("an older sticker keeps typing when a newer one becomes current after earlier taps (PROBE6)", () => {
        renderReader(
            tiny([
                { kind: "text", text: "zero" },
                { kind: "sticker", args: { id: "old", text: "y".repeat(40), block: "false" } },
                { kind: "sticker", args: { id: "s", text: "Hi" } },
                { kind: "text", text: "after" },
            ]),
        );
        pressSpace();
        tick(50);
        pressSpace();
        tick(30);
        pressSpace();
        tick(30);
        const all = [...document.querySelectorAll('[data-story-overlay="sticker"] > div')].map((n) => n.textContent ?? "");
        expect(all).toHaveLength(2);
        expect(all[0].length).toBeLessThan(40);
    });

    const subtitleText = () => document.querySelector('[data-story-overlay="subtitle"] > div')?.textContent ?? "";
    const subtitleScript = () =>
        tiny([
            { kind: "text", text: "zero" },
            { kind: "subtitle", args: { text: "A subtitle line", x: "300", y: "320", width: "700" } },
            { kind: "text", text: "after" },
        ]);

    it("a typing subtitle: the first tap completes it, the second advances", () => {
        renderReader(subtitleScript());
        pressSpace();
        tick(50);
        pressSpace();
        tick(30);
        pressSpace();
        tick(30);
        const at = haltLabel();
        expect(subtitleText().length).toBeLessThan(15);
        pressSpace();
        tick(30);
        expect(subtitleText()).toBe("A subtitle line");
        expect(haltLabel()).toBe(at);
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
    });

    it("a Back that lands on a subtitle halt shows it settled: complete, and one tap advances", () => {
        renderReader(subtitleScript());
        pressSpace();
        tick(50);
        for (let i = 0; i < 6; i++) {
            pressSpace();
            tick(300);
        }
        const end = haltLabel();
        act(() => {
            fireEvent.keyDown(window, { key: "ArrowLeft" });
        });
        tick(10);
        expect(haltLabel()).not.toBe(end);
        expect(subtitleText()).toBe("A subtitle line");
        const at = haltLabel();
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
    });

    it("auto-play waits out a subtitle's typing (0.04 s a character at 25 cps), then 1.5 s + 0.03 s a character", () => {
        renderReader(subtitleScript());
        pressSpace();
        tick(50);
        pressSpace();
        tick(30);
        pressSpace();
        tick(30);
        const at = haltLabel();
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        // 15 characters at 0.04 s = 0.6 s typing, then 1.5 + 0.45 s.
        for (let i = 0; i < 24; i++) tick(100);
        expect(haltLabel()).toBe(at);
        for (let i = 0; i < 6; i++) tick(100);
        expect(haltLabel()).not.toBe(at);
    });

    it("auto-play counts a line's rich-text tags: `RaiseAutoClick` gets the raw message length", () => {
        vi.spyOn(performance, "now").mockImplementation(() => Date.now());
        const tagged = "<color=#ff0000><i>Hi</i></color>";
        renderReader(
            tiny([
                { kind: "text", text: "x" },
                { kind: "text", text: tagged },
                { kind: "text", text: "end" },
            ]),
        );
        pressSpace();
        tick(50);
        press("a");
        for (let i = 0; i < 100 && currentLine() !== "Hi"; i++) tick(50);
        const at = haltLabel();
        let held = 0;
        while (haltLabel() === at && held < 10_000) {
            tick(50);
            held += 50;
        }
        const expected = (DEFAULT_SETTINGS.minLineSec + AUTO_WAIT_PER_CHAR * tagged.length) * 1000;
        expect(held).toBeGreaterThan(expected - 100);
        expect(held).toBeLessThan(expected + 400);
    });

    it("an empty sticker and a blocking [stickerclear] never strand the reader: one tap moves on", () => {
        renderReader(
            tiny([
                { kind: "sticker", args: { id: "e", text: "" } },
                { kind: "text", text: "one" },
                { kind: "stickerclear", args: { block: "true" } },
                { kind: "text", text: "two" },
            ]),
        );
        pressSpace();
        tick(50);
        pressSpace();
        tick(30);
        expect(currentLine()).toBe("one");
        pressSpace();
        tick(300);
        const at = haltLabel();
        pressSpace();
        tick(300);
        expect(haltLabel()).not.toBe(at);
        expect(currentLine()).toBe("two");
    });

    it("a keep=false Grayscale replayed after Back or Read again shows grey again, and a tap mid-fade lets it run to its end (Q15, Q10)", () => {
        const filter = () => (Number(document.querySelector("[data-story-camera-color]")?.getAttribute("data-story-gray") ?? 0) > 0 ? "grayscale" : "");
        renderReader(
            tiny([
                { kind: "text", text: "zero" },
                { kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "4" } },
                { kind: "text", text: "one" },
                { kind: "text", text: "two" },
            ]),
        );
        pressSpace();
        tick(50);
        pressSpace();
        tick(30);
        pressSpace();
        tick(1000);
        expect(filter()).toContain("grayscale");
        // A tap 1 s into the 4 s fade moves on; the fade keeps running.
        pressSpace();
        tick(30);
        pressSpace();
        tick(500);
        expect(filter()).toContain("grayscale");
        tick(3000);
        expect(filter()).not.toContain("grayscale");
        act(() => {
            fireEvent.keyDown(window, { key: "ArrowLeft" });
        });
        tick(300);
        act(() => {
            fireEvent.keyDown(window, { key: "ArrowLeft" });
        });
        tick(300);
        expect(currentLine()).toBe("zero");
        pressSpace();
        tick(500);
        expect(filter()).toContain("grayscale");
    });

    it("the backlog logs a non-halting sticker's text and leaves out a `hidelog` sticker halt (`PlaybackPanel._ExecuteSticker`)", () => {
        renderReader(
            tiny([
                { kind: "sticker", args: { id: "a", text: "free sticker", block: "false" } },
                { kind: "text", text: "one" },
                { kind: "sticker", args: { id: "b", text: "hidden sticker", hidelog: "true" } },
                { kind: "text", text: "two" },
            ]),
        );
        pressSpace();
        tick(50);
        for (let i = 0; i < 6; i++) {
            pressSpace();
            tick(300);
        }
        act(() => {
            fireEvent.keyDown(window, { key: "l" });
        });
        const rows = [...document.querySelectorAll("[data-story-backlog-row]")].map((el) => el.textContent ?? "");
        expect(rows.some((t) => t.includes("free sticker"))).toBe(true);
        expect(rows.some((t) => t.includes("hidden sticker"))).toBe(false);
        expect(rows.some((t) => t.includes("two"))).toBe(true);
    });

    it("the dialog box shows and hides over 0.15 s Linear (`panel_dialog` `_hideDuration`, `_hideEase` 1)", () => {
        vi.spyOn(performance, "now").mockImplementation(() => Date.now());
        renderReader(tiny([{ kind: "text", text: "one" }, { kind: "dialog" }, { kind: "delay", args: { time: "1" } }, { kind: "text", text: "two" }]));
        const alpha = () => Number((document.querySelector("[data-story-stage]") as HTMLElement).style.getPropertyValue("--story-dialog-alpha"));
        pressSpace();
        tick(80);
        expect(alpha()).toBeGreaterThan(0.35);
        expect(alpha()).toBeLessThan(0.65);
        tick(100);
        expect(alpha()).toBe(1);
        pressSpace();
        tick(80);
        expect(alpha()).toBeGreaterThan(0.35);
        expect(alpha()).toBeLessThan(0.65);
        tick(100);
        expect(alpha()).toBe(0);
        expect((document.querySelector("[data-story-textbox]") as HTMLElement).style.opacity).toBe("var(--story-dialog-alpha, 1)");
    });

    it("under reduced motion the tap still completes the sticker before it advances", () => {
        const mm = vi.spyOn(window, "matchMedia").mockImplementation((q: string) => ({ matches: q.includes("reduce"), media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false }) as MediaQueryList);
        try {
            renderReader(stickerScript());
            pressSpace();
            tick(100);
            const at = haltLabel();
            pressSpace();
            tick(20);
            expect(stickerText()).toBe("Hello");
            expect(haltLabel()).toBe(at);
        } finally {
            mm.mockRestore();
        }
    });

    it("[playmusic] hands its raw `delay` to the audio layer", () => {
        musicAsked.length = 0;
        renderReader(
            tiny(
                [
                    { kind: "playmusic", args: { key: "$m", delay: "0.5" } },
                    { kind: "text", text: "one" },
                    { kind: "text", text: "two" },
                ],
                { music: { $m: { loop: "/m.ogg" } } },
            ),
        );
        pressSpace();
        tick(100);
        expect(musicAsked.at(-1)).toMatchObject({ delaySec: 0.5, crossfade: 0.4 });
    });

    it("a blocking wait past 2 s shows the continue hint, and a short one never does", () => {
        renderReader(tiny([{ kind: "text", text: "one" }, { kind: "dialog" }, { kind: "delay", args: { time: "1.5" } }, { kind: "text", text: "two" }, { kind: "dialog" }, { kind: "blocker", args: { a: "1", fadetime: "1", block: "true" } }, { kind: "delay", args: { time: "40" } }, { kind: "text", text: "three" }]));
        pressSpace();
        tick(2000);
        pressSpace();
        tick(1400);
        expect(document.querySelector("[data-story-wait-hint]")).toBeNull();
        tick(2000);
        expect(document.querySelector("[data-story-wait-hint]")).toBeNull();
        expect(haltLabel()).toBe("1");
        tick(1000);
        pressSpace();
        tick(1900);
        expect(document.querySelector("[data-story-wait-hint]")).toBeNull();
        tick(200);
        expect(document.querySelector("[data-story-wait-hint]")?.textContent).toBe("Click or press Space to continue");
        pressSpace();
        tick(50);
        expect(document.querySelector("[data-story-wait-hint]")).toBeNull();
        expect(haltLabel()).toBe("2");
    });

    it("a tap during a blocking wait is ignored until the continue hint is up (ForceCommandEnd has no body)", () => {
        renderReader(tiny([{ kind: "text", text: "one" }, { kind: "dialog" }, { kind: "blocker", args: { a: "1", fadetime: "1", block: "true" } }, { kind: "text", text: "two" }]));
        pressSpace();
        tick(2000);
        for (let i = 0; i < 3; i++) {
            tick(100);
            pressSpace();
        }
        expect(haltLabel()).toBe("1");
        expect(document.querySelector("[data-story-line-revealed]")?.textContent).toBe("one");
    });

    it("skipping the timeline once the hint is up drops the one-shot inside the skipped waits, starts the loop and the music, and plays the one-shot due as the waits end", () => {
        musicAsked.length = 0;
        renderReader(
            tiny(
                [
                    { kind: "text", text: "one" },
                    { kind: "blocker", args: { a: "1", fadetime: "3", block: "true" } },
                    { kind: "playsound", args: { key: "$boom" } },
                    { kind: "playsound", args: { key: "$rain", loop: "true", channel: "amb" } },
                    { kind: "playmusic", args: { key: "$theme" } },
                    { kind: "blocker", args: { a: "0", fadetime: "2", block: "true" } },
                    { kind: "playsound", args: { key: "$door" } },
                    { kind: "text", text: "two" },
                ],
                { sounds: { $boom: "/boom.ogg", $rain: "/rain.ogg", $door: "/door.ogg" }, music: { $theme: { loop: "/theme.ogg" } } },
            ),
        );
        pressSpace();
        tick(2000);
        pressSpace();
        tick(2100);
        pressSpace();
        tick(5000);
        expect(played.map((p) => [p.url.split("/").pop(), p.loop])).toEqual([
            ["rain.ogg", true],
            ["door.ogg", false],
        ]);
        expect(musicAsked.map((m) => m.loop?.split("/").pop())).toEqual(["theme.ogg"]);
    });

    it("number keys 1..9 pick the option at that place on a decision, and do nothing elsewhere", () => {
        renderReader(
            tiny([
                { kind: "text", text: "before" },
                { kind: "decision", args: { options: "First;Second;Third", values: "1;2;3" } },
                { kind: "predicate", args: { references: "1" } },
                { kind: "text", text: "took one" },
                { kind: "predicate", args: { references: "3" } },
                { kind: "text", text: "took three" },
            ]),
        );
        pressSpace();
        tick(50);
        press("3");
        expect(haltLabel()).toBe("0");
        pressSpace();
        tick(2000);
        pressSpace();
        tick(50);
        expect(document.querySelectorAll("[data-story-option-key]")).toHaveLength(3);
        press("9");
        expect(document.querySelector("[data-story-option]")).not.toBeNull();
        press("3");
        tick(2000);
        expect(currentLine()).toContain("took three");
    });

    it("a tap turns auto-play off (`OnClickPress` -> `set_autoPlayMode(0)`), the toggle turns it back on, and inside a [theater] span a tap leaves it on", () => {
        renderReader(
            tiny([
                { kind: "text", text: "one" },
                { kind: "text", text: "two" },
                { kind: "text", text: "three" },
                { kind: "theater", args: { mode: "true" } },
                { kind: "text", text: "four" },
                { kind: "text", text: "five" },
            ]),
        );
        pressSpace();
        tick(50);
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        expect(autoPressed()).toBe(true);
        pressSpace();
        tick(50);
        expect(autoPressed()).toBe(false);
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        expect(autoPressed()).toBe(true);
        for (let i = 0; i < 100 && currentLine() !== "four"; i++) tick(100);
        expect(currentLine()).toBe("four");
        const at = haltLabel();
        pressSpace();
        tick(50);
        expect(autoPressed()).toBe(true);
        // In theater mode the tap does nothing at all: auto carries the story (`OnClickPress` returns).
        expect(haltLabel()).toBe(at);
    });

    it("auto mode through halted `multi` sticker parts (main_13-02_end:332): each halt types at the first part's 0.04 s a character and waits on the whole sticker's length", () => {
        vi.spyOn(performance, "now").mockImplementation(() => Date.now());
        const parts = ["A".repeat(100), `\n${"B".repeat(80)}`, `\n${"C".repeat(40)}`];
        renderReader(
            tiny([
                { kind: "blocker", args: { a: "0.6", r: "0", g: "0", b: "0", fadetime: "0.7", block: "true" } },
                { kind: "sticker", args: { id: "st1", multi: "true", block: "true", delay: "0.04", alignment: "left", size: "24", width: "700", x: "300", y: "270", text: parts[0] } },
                { kind: "sticker", args: { id: "st1", multi: "true", block: "true", text: parts[1] } },
                { kind: "sticker", args: { id: "st1", multi: "true", block: "true", text: parts[2] } },
                { kind: "sticker", args: { id: "st1" } },
                { kind: "text", text: "after" },
            ]),
        );
        pressSpace();
        tick(50);
        press("a");
        const dwell: number[] = [];
        let at = haltLabel();
        let since = 0;
        for (let t = 0; t < 60_000 && dwell.length < 3; t += 50) {
            tick(50);
            since += 50;
            if (haltLabel() !== at) {
                dwell.push(since / 1000);
                at = haltLabel();
                since = 0;
            }
        }
        let whole = 0;
        const expected = parts.map((p) => {
            whole += p.length;
            return p.length * 0.04 + DEFAULT_SETTINGS.minLineSec + AUTO_WAIT_PER_CHAR * whole;
        });
        expect(dwell).toHaveLength(3);
        for (const [i, sec] of dwell.entries()) {
            if (i === 0) continue;
            expect(sec).toBeGreaterThan(expected[i] - 0.3);
            expect(sec).toBeLessThan(expected[i] + 0.6);
        }
    });

    it("Read again from the end re-types the first sticker: its tap completes before it advances (a fresh start restarts sequence numbers)", () => {
        renderReader(stickerScript());
        pressSpace();
        tick(100);
        pressSpace();
        tick(20);
        pressSpace();
        tick(300);
        for (let i = 0; i < 6 && !screen.queryByText("Read again"); i++) {
            pressSpace();
            tick(300);
        }
        act(() => {
            fireEvent.click(screen.getByText("Read again"));
        });
        tick(100);
        const at = haltLabel();
        expect(stickerText().length).toBeLessThan(5);
        pressSpace();
        tick(20);
        expect(stickerText()).toBe("Hello");
        expect(haltLabel()).toBe(at);
    });

    describe("a picture's tween runs from the pose its own command set (`_ExecuteImageTween`)", () => {
        const ASSETS = { images: { cg: "/cg.png", cg2: "/cg2.png" }, backgrounds: { bg: "/bg.png" } };
        const scenePlates = (kind?: "image" | "background") => (sceneOf(document.querySelector("[data-story-canvas]"))?.snapshot() ?? []).filter((l) => (kind ? l.tags.layer === kind : l.tags.layer !== undefined));
        const offsetOf = (l: DrawnLeaf | undefined) => (l ? [apply(l.world, 640, 360)[0] - 640, 360 - apply(l.world, 640, 360)[1]] : [Number.NaN, Number.NaN]);
        const plateX = (kind: "image" | "background") => offsetOf(scenePlates(kind).at(-1))[0];
        const run = (commands: Array<{ kind: string; args?: Record<string, string>; text?: string }>, kind: "image" | "background" = "image") => {
            vi.spyOn(performance, "now").mockImplementation(() => Date.now());
            renderReader(tiny(commands, ASSETS));
            pressSpace();
            tick(50);
            return () => plateX(kind);
        };

        it("an [image] and its tween in one step: the picture starts at its own x and is halfway at half the duration", () => {
            const x = run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg", x: "40" } },
                { kind: "imagetween", args: { xTo: "440", duration: "4" } },
                { kind: "text", text: "b" },
            ]);
            pressSpace();
            tick(100);
            expect(x()).toBeLessThan(100);
            tick(1900);
            expect(x()).toBeGreaterThan(200);
            expect(x()).toBeLessThan(300);
            tick(2500);
            expect(x()).toBeCloseTo(440, 0);
        });

        it("a few commands apart, and a background, behave the same", () => {
            const x = run([{ kind: "text", text: "a" }, { kind: "background", args: { image: "bg" } }, { kind: "playsound", args: { key: "$none" } }, { kind: "stopsound" }, { kind: "backgroundtween", args: { xTo: "400", duration: "4" } }, { kind: "text", text: "b" }], "background");
            pressSpace();
            tick(2000);
            expect(x()).toBeGreaterThan(150);
            expect(x()).toBeLessThan(250);
        });

        it("with a halt between the picture and its tween", () => {
            const x = run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg" } },
                { kind: "text", text: "b" },
                { kind: "imagetween", args: { xTo: "400", duration: "4" } },
                { kind: "text", text: "c" },
            ]);
            pressSpace();
            tick(1500);
            pressSpace();
            tick(300);
            pressSpace();
            tick(2000);
            expect(x()).toBeGreaterThan(150);
            expect(x()).toBeLessThan(300);
        });

        const gray = () => Number(document.querySelector("[data-story-camera-color]")?.getAttribute("data-story-gray") ?? 0);
        const plateY = () => offsetOf(scenePlates("image").at(-1))[1];
        const GRAY = (extra: Record<string, string> = {}) => ({ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "4", keep: "true", ...extra } });

        it("the first Grayscale fade runs from the live amount, whether it opens its step or follows a delay (`_TweenGrayscaleAmount`)", () => {
            run([{ kind: "text", text: "a" }, GRAY(), { kind: "text", text: "b" }]);
            pressSpace();
            tick(2000);
            expect(gray()).toBeGreaterThan(0.6);
            expect(gray()).toBeLessThan(0.9);
            cleanup();
            window.localStorage.clear();
            run([{ kind: "text", text: "a" }, { kind: "delay", args: { time: "1" } }, GRAY(), { kind: "text", text: "b" }]);
            pressSpace();
            tick(1000);
            expect(gray()).toBe(0);
            tick(2000);
            expect(gray()).toBeGreaterThan(0.6);
            expect(gray()).toBeLessThan(0.9);
        });

        it("a Grayscale fade in the very first step starts from 0, not from the frame's target", () => {
            window.localStorage.clear();
            vi.spyOn(performance, "now").mockImplementation(() => Date.now());
            renderReader(tiny([GRAY(), { kind: "text", text: "a" }], ASSETS));
            pressSpace();
            tick(1000);
            expect(gray()).toBeGreaterThan(0.2);
            expect(gray()).toBeLessThan(0.6);
        });

        it("Back lands on the settled Grayscale amount and the next fade starts from it", () => {
            run([{ kind: "text", text: "a" }, GRAY(), { kind: "text", text: "b" }, GRAY({ amount: "0" }), { kind: "text", text: "c" }]);
            pressSpace();
            tick(5000);
            pressSpace();
            tick(300);
            pressSpace();
            tick(300);
            press("ArrowLeft");
            tick(100);
            expect(gray()).toBe(1);
            pressSpace();
            tick(300);
            pressSpace();
            tick(2000);
            expect(gray()).toBeGreaterThan(0.1);
            expect(gray()).toBeLessThan(0.4);
        });

        it("a re-shown picture stands at its own args, not a stale tween pose (`_ExecuteImage`)", () => {
            const x = run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg" } },
                { kind: "imagetween", args: { xTo: "400", duration: "1" } },
                { kind: "text", text: "b" },
                { kind: "image", args: { image: "cg", x: "100" } },
                { kind: "text", text: "c" },
                { kind: "image" },
                { kind: "image", args: { image: "cg" } },
                { kind: "text", text: "d" },
            ]);
            pressSpace();
            tick(1500);
            expect(x()).toBeCloseTo(400, 0);
            pressSpace();
            tick(300);
            pressSpace();
            tick(1000);
            expect(x()).toBe(100);
            pressSpace();
            tick(300);
            pressSpace();
            tick(1000);
            expect(x()).toBe(0);
        });

        it("two image tweens in one step both run; the newer freezes x at its live value (`to` defaults live)", () => {
            const x = run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg" } },
                { kind: "imagetween", args: { xTo: "200", duration: "2" } },
                { kind: "imagetween", args: { yTo: "100", duration: "2" } },
                { kind: "text", text: "b" },
            ]);
            pressSpace();
            tick(1000);
            expect(x()).toBe(0);
            expect(plateY()).toBeCloseTo(50, 0);
            tick(1500);
            expect(x()).toBe(0);
            expect(plateY()).toBeCloseTo(100, 0);
        });

        it("the replaced picture keeps moving during the crossfade (the DOKills hit the incoming object)", () => {
            run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg" } },
                { kind: "imagetween", args: { xTo: "400", duration: "4" } },
                { kind: "delay", args: { time: "1" } },
                { kind: "image", args: { image: "cg2", fadetime: "2" } },
                { kind: "text", text: "b" },
            ]);
            pressSpace();
            const outX = () => {
                return offsetOf(scenePlates("image").find((p) => p.url.endsWith("/cg.png")))[0];
            };
            const plates = () => scenePlates("image").map((p) => p.url);
            for (let n = 0; n < 100 && plates().length < 2; n++) tick(20);
            expect(plates()).toEqual(["/api/assets/cg.png", "/api/assets/cg2.png"]);
            const early = outX();
            tick(300);
            expect(outX()).toBeGreaterThan(early + 20);
        });

        it("an image tween with a from-value and no to-value goes back to the live pose (main_08-14_end:779)", () => {
            const x = run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg", x: "50" } },
                { kind: "imagetween", args: { xFrom: "300", duration: "1" } },
                { kind: "text", text: "b" },
            ]);
            pressSpace();
            tick(500);
            expect(x()).toBeGreaterThan(150);
            expect(x()).toBeLessThan(200);
            tick(1000);
            expect(x()).toBe(50);
        });

        it("reduced motion applies every clocked tween's end at once", () => {
            vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
            const x = run([{ kind: "text", text: "a" }, { kind: "image", args: { image: "cg" } }, { kind: "imagetween", args: { xTo: "400", duration: "4" } }, GRAY(), { kind: "text", text: "b" }]);
            pressSpace();
            tick(50);
            expect(x()).toBe(400);
            expect(gray()).toBe(1);
        });

        it("skipping a long wait finishes what it waited on and leaves the other tweens running", () => {
            const x = run([{ kind: "text", text: "a" }, { kind: "image", args: { image: "cg" } }, { kind: "imagetween", args: { xTo: "400", duration: "8" } }, GRAY({ fadetime: "8", block: "true" }), { kind: "text", text: "b" }]);
            pressSpace();
            tick(2500);
            pressSpace();
            tick(50);
            expect(gray()).toBe(1);
            expect(x()).toBeGreaterThan(100);
            expect(x()).toBeLessThan(150);
            tick(2000);
            expect(x()).toBeGreaterThan(200);
        });

        it("rapid taps across a blocker image fade (main_11-04_beg:47): the image fades in from 0 after the wait skip, never mounts opaque", () => {
            window.localStorage.clear();
            vi.spyOn(performance, "now").mockImplementation(() => Date.now());
            renderReader(
                tiny(
                    [
                        { kind: "text", text: "a" },
                        { kind: "delay", args: { time: "1" } },
                        { kind: "blocker", args: { a: "0", r: "0", g: "0", b: "0", fadetime: "0", block: "true" } },
                        { kind: "delay", args: { time: "3" } },
                        { kind: "blocker", args: { a: "1", r: "1", g: "1", b: "1", block: "true", image: "blocker_movi", fadetime: "1" } },
                        { kind: "delay", args: { time: "1" } },
                        { kind: "text", text: "b" },
                    ],
                    { images: { blocker_movi: "/blocker_movi.png" } },
                ),
            );
            pressSpace();
            tick(50);
            const img = () => document.querySelector<HTMLImageElement>("[data-story-blocker-image]");
            let first: number | undefined;
            for (let n = 0; n < 60 && first === undefined; n++) {
                pressSpace();
                tick(150);
                if (img()) first = Number(img()?.style.opacity);
            }
            expect(first).toBeDefined();
            expect(first).toBeLessThan(0.9);
            tick(1200);
            expect(Number(img()?.style.opacity)).toBe(1);
        });

        it("a new picture later in the same step stops the tween on the old one and stands at its own pose", () => {
            const x = run([
                { kind: "text", text: "a" },
                { kind: "image", args: { image: "cg" } },
                { kind: "imagetween", args: { xTo: "400", duration: "4" } },
                { kind: "image", args: { image: "cg2", x: "-30" } },
                { kind: "text", text: "b" },
            ]);
            pressSpace();
            const shown = () => scenePlates().map((p) => p.url);
            for (let i = 0; i < 100 && shown().join() !== "/api/assets/cg2.png"; i++) tick(100);
            expect(shown()).toEqual(["/api/assets/cg2.png"]);
            expect(x()).toBe(-30);
        });
    });

    it("a [theater] span turns auto-play on and puts it back off after", () => {
        renderReader(
            tiny([
                { kind: "text", text: "one" },
                { kind: "theater", args: { mode: "true" } },
                { kind: "text", text: "two" },
                { kind: "theater", args: { mode: "false" } },
                { kind: "text", text: "three" },
            ]),
        );
        pressSpace();
        tick(50);
        expect(autoPressed()).toBe(false);
        pressSpace();
        tick(2000);
        pressSpace();
        tick(300);
        expect(currentLine()).toBe("two");
        expect(autoPressed()).toBe(true);
        // Auto-play carries the reader on to "three", where the span has closed.
        for (let i = 0; i < 100 && haltLabel() !== "2"; i++) tick(100);
        tick(1000);
        expect(haltLabel()).toBe("2");
        expect(currentLine()).toBe("three");
        expect(autoPressed()).toBe(false);
    });

    it("Space passes a cutscene inside a [theater] span (act49side_11_beg:205): taps are ignored there, the cutscene's own skip is not", () => {
        window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ cutscenePlayer: "simple" }));
        const base = cutsceneScript();
        renderReader({ ...base, commands: [{ kind: "theater", args: { mode: "true" }, line: 1 }, ...base.commands.map((c) => ({ ...c, line: c.line + 1 }))] });
        pressSpace();
        tick(50);
        expect(haltLabel()).toBe("0");
        pressSpace();
        tick(300);
        expect(haltLabel()).toBe("1");
    });

    it("a stage tap inside a [theater] span does not pass its cutscene; Enter and the cutscene's Skip control do", () => {
        window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ cutscenePlayer: "simple" }));
        const base = cutsceneScript();
        const theaterCut = () => ({ ...base, commands: [{ kind: "theater", args: { mode: "true" }, line: 1 }, ...base.commands.map((c) => ({ ...c, line: c.line + 1 }))] });
        const tapStage = () => {
            act(() => {
                fireEvent.click(document.querySelector("[data-story-stage]") as HTMLElement);
            });
            tick(300);
        };
        for (const pass of ["Enter", "skip"]) {
            renderReader(theaterCut());
            pressSpace();
            tick(50);
            expect(document.querySelector("[data-story-cutscene-skip]")).not.toBeNull();
            tapStage();
            tapStage();
            expect(haltLabel()).toBe("0");
            if (pass === "Enter") press("Enter");
            else
                act(() => {
                    fireEvent.click(document.querySelector("[data-story-cutscene-skip]") as HTMLElement);
                });
            tick(300);
            expect(haltLabel()).toBe("1");
            cleanup();
            window.localStorage.clear();
            window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ cutscenePlayer: "simple" }));
        }
    });

    it("inside a [theater] span neither `a` nor the auto button turns auto off (the client hides `_autoBtn`), so the story never stalls; after the span auto is back off and the toggle works", () => {
        renderReader(
            tiny([
                { kind: "text", text: "one" },
                { kind: "theater", args: { mode: "true" } },
                { kind: "text", text: "two" },
                { kind: "text", text: "three" },
                { kind: "theater", args: { mode: "false" } },
                { kind: "text", text: "four" },
            ]),
        );
        pressSpace();
        tick(50);
        pressSpace();
        tick(2000);
        pressSpace();
        tick(300);
        expect(currentLine()).toBe("two");
        expect(autoPressed()).toBe(true);
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        expect(autoPressed()).toBe(true);
        const button = document.querySelector<HTMLButtonElement>('[data-story-nav="auto"]');
        expect(button?.disabled).toBe(true);
        act(() => {
            button?.click();
        });
        expect(autoPressed()).toBe(true);
        for (let i = 0; i < 200 && currentLine() !== "four"; i++) tick(100);
        expect(currentLine()).toBe("four");
        expect(autoPressed()).toBe(false);
        expect(document.querySelector<HTMLButtonElement>('[data-story-nav="auto"]')?.disabled).toBe(false);
        act(() => {
            fireEvent.keyDown(window, { key: "a" });
        });
        expect(autoPressed()).toBe(true);
    });

    it("Read again drops the old ending's cues it had not reached and closes a theater span the ending left open", () => {
        renderReader(
            tiny(
                [
                    { kind: "text", text: "one" },
                    { kind: "theater", args: { mode: "true" } },
                    { kind: "text", text: "two" },
                    { kind: "delay", args: { time: "3" } },
                    { kind: "playsound", args: { key: "$rain", loop: "true", channel: "amb" } },
                ],
                { sounds: { $rain: "/rain.ogg" } },
            ),
        );
        pressSpace();
        tick(2000);
        pressSpace();
        tick(300);
        expect(autoPressed()).toBe(true);
        for (let i = 0; i < 100 && !screen.queryByText("Read again"); i++) tick(100);
        const again = screen.getByText("Read again");
        expect(played).toHaveLength(0);
        act(() => {
            fireEvent.click(again);
        });
        tick(5000);
        expect(played.map((p) => p.url.split("/").pop())).not.toContain("rain.ogg");
        expect(autoPressed()).toBe(false);
        expect(haltLabel()).toBe("0");
    });

    it("a multiline part with no `delay` at 50 cps types at 10 ms a character (the controller delay squared over 0.04), not the line's 20", () => {
        vi.spyOn(performance, "now").mockImplementation(() => Date.now());
        window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ cps: 50 }));
        renderReader(
            tiny([
                { kind: "multiline", args: {}, text: "ab" },
                { kind: "multiline", args: { end: "true" }, text: "cdefghijklmnopqrstuv" },
            ]),
        );
        pressSpace();
        tick(1000);
        expect(currentLine()).toBe("ab");
        pressSpace();
        tick(260);
        expect(currentLine()).toBe("abcdefghijklmnopqrstuv");
    });

    it("a multiline part keeps the text before it on screen and types only the new part", () => {
        renderReader(
            tiny([
                { kind: "multiline", args: { name: "Sciurus" }, text: "HE PISSES ME OFF SO " },
                { kind: "multiline", args: { name: "Sciurus", end: "true" }, text: "MUCH!!" },
            ]),
        );
        pressSpace();
        tick(3000);
        expect(currentLine()).toBe("HE PISSES ME OFF SO ");
        pressSpace();
        tick(50);
        // The first frame of the new halt already shows the earlier part whole.
        expect(currentLine().startsWith("HE PISSES ME OFF SO ")).toBe(true);
        tick(3000);
        expect(currentLine()).toBe("HE PISSES ME OFF SO MUCH!!");
        // The log records the part, not the whole box again.
        act(() => {
            fireEvent.keyDown(window, { key: "h" });
        });
        const rows = [...document.querySelectorAll("[data-story-backlog-row]")].map((r) => r.textContent ?? "");
        expect(rows.some((r) => r.includes("MUCH!!") && !r.includes("PISSES"))).toBe(true);
    });

    it("a clip that plays to its end fades out while the next line comes up; the picture fades in only once it can play", () => {
        window.localStorage.setItem("myrtle.story.settings", JSON.stringify({ cutscenePlayer: "simple" }));
        renderReader(cutsceneScript());
        pressSpace();
        tick(50);
        const shown = () => document.querySelector("[data-story-cutscene-shown]")?.getAttribute("data-story-cutscene-shown");
        expect(shown()).toBe("false");
        const video = document.querySelector("[data-story-cutscene] video") as HTMLVideoElement;
        act(() => {
            fireEvent.loadedData(video);
        });
        expect(shown()).toBe("true");
        act(() => {
            fireEvent.ended(video);
        });
        tick(50);
        expect(haltLabel()).toBe("1");
        // Still mounted, fading, and no longer catching taps or offering Skip.
        expect(shown()).toBe("false");
        expect(document.querySelector("[data-story-cutscene]")?.hasAttribute("data-story-ui")).toBe(false);
        expect(document.querySelector("[data-story-cutscene-skip]")).toBeNull();
        tick(300);
        expect(document.querySelector("[data-story-cutscene]")).toBeNull();
    });
});

/** A hand-built script of plain commands, numbered from line 1. */
function tiny(commands: Array<{ kind: string; args?: Record<string, string>; text?: string }>, assets: Partial<StoryScript["assets"]> = {}): StoryScript {
    return {
        id: "tiny",
        name: "tiny",
        groupId: "g",
        wordCount: 0,
        commands: commands.map((c, i) => ({ kind: c.kind, args: c.args ?? {}, text: c.text, line: i + 1 })),
        assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, ...assets },
    };
}

function press(key: string) {
    act(() => {
        fireEvent.keyDown(window, { key });
    });
}

/** The toolbar's Auto pill, read off its pressed state. */
function autoPressed(): boolean {
    const pill = [...document.querySelectorAll("button[aria-pressed]")].find((b) => /auto/i.test(`${b.textContent ?? ""} ${b.getAttribute("aria-label") ?? ""}`));
    return pill?.getAttribute("aria-pressed") === "true";
}
