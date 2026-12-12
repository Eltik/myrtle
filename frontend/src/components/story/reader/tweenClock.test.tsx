/**
 * A tween whose clock comes from its command holds across the later frames of
 * the same step. Each frame carries its OWN `transitionSec`; a renderer that
 * reads that live re-times a fade already running the moment a `[delay]` ends
 * and the next command commits (main_17-09_end, halt 237: the Chaos amount
 * jumped at 2.1 s of a 3 s fade).
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { smoothStep } from "#/lib/story/displays";
import type { Frame, SceneState } from "#/lib/story/scene";
import { Stage } from "./Stage";
import { sceneOf } from "./sceneGraph";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

function frame(over: Partial<SceneState> = {}, transitionSec = 0): Frame {
    return { state: { blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: false, stickers: {}, effects: {}, focus: {}, interludes: {}, cgItems: {}, bgEffects: {}, ...over }, transitionSec, holdSec: 0, blocking: false };
}

const layer = (url: string) => ({ name: url, url, x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall" as const, widthMul: 1, heightMul: 1, rotate: 0 });

describe("a tween clocked by its command holds across frames in the same step", () => {
    it("Chaos keeps its 3 s SmoothStep when a later frame commits at 2.1 s with its own 0 s", async () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const queue: FrameRequestCallback[] = [];
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
            queue.push(cb);
            return queue.length;
        });
        vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
        const pump = (at: number) => {
            now = at;
            const run = queue.splice(0);
            for (const cb of run) cb(at);
        };
        const alpha = (c: HTMLElement) => sceneOf(c)?.chaos()?.amount ?? 0;
        const chaos = { from: "chaos_none", to: "chaos_hard", amount: 1, fadeSec: 3, seq: 1 };
        const { container, rerender } = render(<Stage frame={frame({ chaos }, 3)} label="stage" />);
        await act(async () => {});
        pump(1000 + 2100);
        expect(alpha(container)).toBeCloseTo(smoothStep(2.1 / 3), 4);
        rerender(<Stage frame={frame({ chaos: { ...chaos } }, 0)} label="stage" />);
        await act(async () => {});
        pump(1000 + 2500);
        expect(alpha(container)).toBeCloseTo(smoothStep(2.5 / 3), 4);
        pump(1000 + 3100);
        expect(alpha(container)).toBe(1);
    });

    it("a new Chaos command restarts from where the amount stands", async () => {
        let now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const queue: FrameRequestCallback[] = [];
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
            queue.push(cb);
            return queue.length;
        });
        vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
        const pump = (at: number) => {
            now = at;
            for (const cb of queue.splice(0)) cb(at);
        };
        const alpha = (c: HTMLElement) => sceneOf(c)?.chaos()?.amount ?? 0;
        const { container, rerender } = render(<Stage frame={frame({ chaos: { from: "chaos_none", to: "chaos_hard", amount: 1, fadeSec: 2, seq: 1 } })} label="stage" />);
        await act(async () => {});
        pump(1000);
        expect(alpha(container)).toBeCloseTo(smoothStep(0.5), 4);
        rerender(<Stage frame={frame({ chaos: { from: "chaos_none", to: "chaos_hard", amount: 0, fadeSec: 4, seq: 2 } })} label="stage" />);
        await act(async () => {});
        pump(3000);
        expect(alpha(container)).toBeCloseTo(smoothStep(0.5) * (1 - smoothStep(0.5)), 4);
    });

    it("a fading-in background keeps its own duration when a later frame brings another", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { container, rerender } = render(<Stage frame={frame({ background: layer("/a.png") }, 1)} label="stage" />);
        const byte = () =>
            sceneOf(container)
                ?.snapshot()
                .find((l) => l.tags.layer === "background")?.byte;
        now = 1250;
        rerender(<Stage frame={frame({ background: layer("/a.png") }, 3)} label="stage" />);
        now = 1500;
        expect(byte()).toBe(128);
        rerender(<Stage frame={frame({ background: layer("/a.png") }, 0)} label="stage" />);
        now = 2000;
        expect(byte()).toBe(255);
    });

    it("a swapped CG's old plate leaves after the swap's fade though a later frame commits mid-fade", () => {
        vi.useFakeTimers();
        const { container, rerender } = render(<Stage frame={frame({ image: layer("/cg1.png") }, 1)} label="stage" />);
        rerender(<Stage frame={frame({ image: layer("/cg2.png") }, 1)} label="stage" />);
        const plates = () =>
            sceneOf(container)
                ?.snapshot()
                .filter((l) => l.tags.layer === "image").length;
        expect(plates()).toBe(2);
        act(() => {
            vi.advanceTimersByTime(400);
        });
        rerender(<Stage frame={frame({ image: layer("/cg2.png") }, 0)} label="stage" />);
        act(() => {
            vi.advanceTimersByTime(700);
        });
        expect(plates()).toBe(1);
    });
});

describe("memos keyed on an engine seq hold only inside their replay epoch (seqs restart on every replay)", () => {
    const pumpable = () => {
        let now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const queue: FrameRequestCallback[] = [];
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
            queue.push(cb);
            return queue.length;
        });
        vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
        return (at: number) => {
            now = at;
            for (const cb of queue.splice(0)) cb(at);
        };
    };

    it("Chaos: the same seq in a new epoch restarts the tween from the new state", async () => {
        const pump = pumpable();
        const alpha = (c: HTMLElement) => sceneOf(c)?.chaos()?.amount ?? 0;
        const on = { from: "chaos_none", to: "chaos_hard", amount: 1, fadeSec: 0, seq: 1 };
        const { container, rerender } = render(<Stage frame={frame({ chaos: on })} label="stage" typeEpoch={0} />);
        await act(async () => {});
        pump(100);
        expect(alpha(container)).toBe(1);
        rerender(<Stage frame={frame({ chaos: { ...on, amount: 0 } })} label="stage" typeEpoch={1} />);
        await act(async () => {});
        pump(200);
        expect(alpha(container)).toBeCloseTo(0, 4);
    });

    it("the blocker sprite a fade dropped in one epoch shows again when a replay lands with the same seq", async () => {
        const pump = pumpable();
        const img = { name: "blocker_movi", url: "/imgs/blocker_movi.png", seq: 1 };
        const sprite = (c: HTMLElement) => c.querySelector("img[data-story-blocker-image]");
        const { container, rerender } = render(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img } }, 0)} label="stage" typeEpoch={0} />);
        rerender(<Stage frame={frame({ blocker: { a: 0, r: 1, g: 1, b: 1, image: img } }, 1)} label="stage" typeEpoch={0} />);
        await act(async () => {});
        act(() => pump(1500));
        await act(async () => {});
        expect(sprite(container)).toBeNull();
        rerender(<Stage frame={frame({ blocker: { a: 1, r: 1, g: 1, b: 1, image: img } }, 0)} label="stage" typeEpoch={1} />);
        expect(sprite(container)).not.toBeNull();
    });
});
