import { cleanup, render } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StoryAudio } from "#/lib/story/audio";
import type { Frame } from "#/lib/story/scene";
import type { StoryScript } from "#/types/generated/StoryScript";
import { skipFlush, useStoryPlayer, waitEndOf } from "./useStoryPlayer";

vi.mock("#/components/gallery/music/player/presence", () => ({ pauseSiteMusic: () => undefined, registerOtherMusic: () => () => undefined }));

const audio = new Proxy({}, { get: () => () => undefined }) as unknown as StoryAudio;

const SCRIPT: StoryScript = {
    id: "p",
    name: "p",
    groupId: "g",
    wordCount: 0,
    commands: [
        { kind: "text", args: {}, text: "one", line: 1 },
        { kind: "character", args: { name: "a", name2: "b", enter: "left", enter2: "right", fadetime: "0.05" }, line: 2 },
        { kind: "text", args: {}, text: "two", line: 3 },
    ],
    assets: { backgrounds: {}, images: {}, characters: { a: { bodyUrl: "/a.png" }, b: { bodyUrl: "/b.png" } }, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} },
};

function Probe({ seen, api }: { seen: Array<number | undefined>; api: { current: ReturnType<typeof useStoryPlayer> | null } }) {
    const p = useStoryPlayer({ script: SCRIPT, storyId: "p", nickname: "D", audio, animateRatio: 1, cutsceneLabel: "c" });
    api.current = p;
    const x = p.frame?.state.slots.l?.x;
    useEffect(() => {
        seen.push(x);
    });
    return null;
}

describe("the player", () => {
    afterEach(cleanup);

    it("commits the zero-length from-frame before the frame that tweens away from it", async () => {
        const seen: Array<number | undefined> = [];
        const api: { current: ReturnType<typeof useStoryPlayer> | null } = { current: null };
        render(<Probe seen={seen} api={api} />);
        api.current?.start();
        await new Promise((r) => setTimeout(r, 50));
        api.current?.advance();
        await new Promise((r) => setTimeout(r, 300));
        expect(seen).toContain(-1152);
        expect(seen[seen.length - 1]).toBe(0);
    });

    // The browser's order, forced: every due timer fires before React's own
    // render task gets its turn (`advanceTimersByTime` runs them back to back).
    it("still commits the from-frame when the timers outrun React's render task", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
            const seen: Array<number | undefined> = [];
            const api: { current: ReturnType<typeof useStoryPlayer> | null } = { current: null };
            render(<Probe seen={seen} api={api} />);
            const renderTask = () =>
                new Promise<void>((r) => {
                    const c = new MessageChannel();
                    c.port1.onmessage = () => r();
                    c.port2.postMessage(0);
                });
            api.current?.start();
            for (let i = 0; i < 5; i++) {
                vi.advanceTimersByTime(20);
                await renderTask();
            }
            api.current?.advance();
            for (let i = 0; i < 20; i++) {
                vi.advanceTimersByTime(20);
                await renderTask();
            }
            expect(seen).toContain(-1152);
            expect(seen[seen.length - 1]).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    describe("a wait skip leaves what playing the step through leaves once it settles", () => {
        const sound = (url: string, loop = false) => ({ kind: "sound" as const, url, volume: 1, loop, delay: 0, channel: url });
        const shake = (o: { loop?: boolean; stop?: boolean } = {}) => ({ kind: "cameraShake" as const, stop: o.stop ?? false, duration: 1, loop: o.loop ?? false, xStrength: 1, yStrength: 1, vibrato: 10, randomness: 90, fadeOut: false, seed: 1 });
        const label = (e: ReturnType<typeof skipFlush>[number]) => (e.kind === "sound" ? e.url : e.kind === "cameraShake" ? `shake:${e.loop ? "loop" : e.stop ? "stop" : "once"}` : e.kind);

        it("every music change, volume change, loop start and stop, and shake loop or stop applies, in order", () => {
            const out = skipFlush(
                [
                    { effect: { kind: "music", loop: "/m.ogg", volume: 1, crossfade: 0.4, delay: 0 }, at: 1 },
                    { effect: shake({ loop: true }), at: 1.5 },
                    { effect: { kind: "musicVolume", volume: 0.3, fade: 1 }, at: 2 },
                    { effect: sound("/rain.ogg", true), at: 2.5 },
                    { effect: { kind: "sfxVolume", volume: 0.5, fade: 0, channel: "/rain.ogg" }, at: 3 },
                    { effect: shake({ stop: true }), at: 3.5 },
                    { effect: { kind: "stopSound", channel: "/rain.ogg", fade: 1 }, at: 4 },
                    { effect: { kind: "stopMusic", fade: 2 }, at: 4.5 },
                    { effect: { kind: "theater", on: true }, at: 4.5 },
                ],
                9,
            );
            expect(out.map(label)).toEqual(["music", "shake:loop", "musicVolume", "/rain.ogg", "sfxVolume", "shake:stop", "stopSound", "stopMusic", "theater"]);
        });

        it("one-shot sounds, voice lines and one-shot shakes due inside the skipped waits are dropped, the first of them included", () => {
            const out = skipFlush(
                [
                    { effect: sound("/step.ogg"), at: 1 },
                    { effect: sound("/vo_amiya_1.ogg"), at: 2 },
                    { effect: shake(), at: 3 },
                ],
                4,
            );
            expect(out).toEqual([]);
        });

        it("one-shots due at or after the end of the last skipped wait play", () => {
            const out = skipFlush(
                [
                    { effect: sound("/inside.ogg"), at: 3.9 },
                    { effect: sound("/at.ogg"), at: 4 },
                    { effect: shake(), at: 4 },
                    { effect: sound("/after.ogg"), at: 4.5 },
                ],
                4,
            );
            expect(out.map(label)).toEqual(["/at.ogg", "shake:once", "/after.ogg"]);
        });

        it("the skipped waits end where the step's last frame starts", () => {
            const f = (transitionSec: number, holdSec: number, blocking: boolean) => ({ transitionSec, holdSec, blocking }) as unknown as Frame;
            expect(waitEndOf([f(1, 0.5, true), f(3, 0, false), f(0, 2, true), f(5, 5, true)])).toBe(3.5);
            expect(waitEndOf([f(5, 5, true)])).toBe(0);
        });
    });
});
