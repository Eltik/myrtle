/**
 * The location stamp, spells, displayable pictures and the Chaos filter on
 * hand-built frames. jsdom resolves no `cqw`, so assertions read the declared
 * canvas lengths, which is where the prefab numbers land.
 */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { asset } from "#/components/operators/detail/impl/assets";
import type { AnimTextStamp } from "#/lib/story/animtext";
import { CPX } from "#/lib/story/canvas";
import { applyEvent, createSim, stepSim } from "#/lib/story/clockSim";
import { type Display, SPELL_CLIP, type Spell } from "#/lib/story/displays";
import { EASE_OUT_QUAD } from "#/lib/story/ease";
import type { Frame, SceneState } from "#/lib/story/scene";
import { Stage } from "./Stage";
import { spellReveal, spellTime } from "./StageOverlays";
import { cssEase, leafByte, SCENE_SEGMENTS, sceneOf } from "./sceneGraph";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

function frame(over: Partial<SceneState> = {}, transitionSec = 0): Frame {
    return { state: { blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: false, stickers: {}, effects: {}, focus: {}, interludes: {}, cgItems: {}, bgEffects: {}, ...over }, transitionSec, holdSec: 0, blocking: true };
}

const STAMP: AnimTextStamp = { template: "group_location_stamp", x: -400, y: -200, main: "Lungmen", sub: "Summer, 1097", showMain: true, showSub: true, seq: 1 };

describe("[animtext] stamp", () => {
    it("is centred on pos in canvas px (y up), 488.29 x 194.6, OVER the blocker (panel_displayable follows panel_blocker), with both lines and the prefab's own sprites", () => {
        const { container } = render(<Stage frame={frame({ stamps: { at1: STAMP } })} label="stage" />);
        const root = container.querySelector("[data-story-stamp]") as HTMLElement;
        expect(root.style.left).toBe(`calc(50% + calc(${-400 - 488.29 / 2} * ${CPX}))`);
        expect(root.style.top).toBe(`calc(50% - calc(${-200 + 194.6 / 2} * ${CPX}))`);
        expect(root.style.width).toBe(`calc(488.29 * ${CPX})`);
        expect((container.querySelector("[data-story-blocker]") as HTMLElement).compareDocumentPosition(root) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        const lines = [...root.querySelectorAll("[data-stamp-line]")].map((n) => [n.getAttribute("data-stamp-line"), n.textContent]);
        expect(lines).toEqual([
            ["main", "Lungmen"],
            ["sub", "Summer, 1097"],
        ]);
        const html = root.outerHTML;
        for (const f of ["frame_outer", "back_shadow", "frame_inner", "icon_back", "icon_comps", "icon_start", "back_gradient"]) expect(html).toContain(`/textures/avg/animatetext/group_location_stamp/${f}.png`);
    });

    it("a style that keeps one line drops the other from the layout", () => {
        const { container } = render(<Stage frame={frame({ stamps: { at1: { ...STAMP, showMain: false } } })} label="stage" />);
        expect([...container.querySelectorAll("[data-stamp-line]")].map((n) => n.getAttribute("data-stamp-line"))).toEqual(["sub"]);
    });

    it("runs no clock of its own: with no stage clock it stands at its settled pose, every entrance done", () => {
        const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
        const root = render(<Stage frame={frame({ stamps: { at1: STAMP } })} label="stage" />).container.querySelector("[data-story-stamp]") as HTMLElement;
        expect(root.style.opacity).toBe("1");
        expect((root.querySelector("[data-stamp-camps]") as HTMLElement).style.opacity).toBe("1");
        expect(raf).not.toHaveBeenCalled();
    });
});

describe("[spellsticker] reveal on the stage clock", () => {
    it("a show still ahead of the clock is hidden, a running one is in its window, a played one (or no clock) is whole", () => {
        const sim = createSim();
        expect(spellReveal(spellTime(sim, 1), SPELL_CLIP.sami.main)).toBe(0);
        applyEvent(sim, { at: 0, kind: "spellShow", seq: 1, sec: 1.75 }, 0);
        stepSim(sim, 600);
        expect(spellReveal(spellTime(sim, 1), SPELL_CLIP.sami.main)).toBeCloseTo((0.6 - 0.1667) / (1.2 - 0.1667), 6);
        stepSim(sim, 2000);
        expect(spellReveal(spellTime(sim, 1), SPELL_CLIP.sami.main)).toBe(1);
        expect(spellReveal(spellTime(null, 9), SPELL_CLIP.sami.main)).toBe(1);
    });

    it("hidden stickers are not drawn", () => {
        const s: Spell = { style: "sami", main: "A", sub: "a", x: 0, y: 0, scaleX: 1, scaleY: 1, angle: 0, alpha: 1, seq: 1, hidden: true };
        expect(render(<Stage frame={frame({ spells: { s } })} label="stage" />).container.querySelector("[data-story-spell]")).toBeNull();
    });
});

describe("[spellsticker]", () => {
    const SPELL: Spell = { style: "fire", main: "'Sound, return.'", sub: "'Звук вернись.'", x: -240, y: -283, scaleX: 1, scaleY: 1, angle: 0, alpha: 1, seq: 1 };

    it("falls back to plain text without its prefab: the template's pivot (0.077, 0.4) at x,y over the stickers, the gloss at the prefab's alpha", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("", { status: 404 })),
        );
        const { container } = render(<Stage frame={frame({ spells: { spell2: SPELL } })} label="stage" />);
        await vi.waitFor(() => expect(container.querySelector("[data-story-spell-line]")).not.toBeNull());
        vi.unstubAllGlobals();
        const el = container.querySelector("[data-story-spell]") as HTMLElement;
        expect(el.getAttribute("data-story-spell")).toBe("fire");
        expect(el.style.left).toBe(`calc(50% + calc(${-240 - 453 * 0.077} * ${CPX}))`);
        expect(el.style.top).toBe(`calc(50% - calc(${-283 + 118.27 * 0.6} * ${CPX}))`);
        expect(el.textContent).toBe("'Sound, return.''Звук вернись.'");
        const sub = el.lastElementChild?.firstElementChild as HTMLElement;
        expect(sub.style.opacity).toBe("0.561");
    });
});

describe("[avgdisplay(style=bg)]", () => {
    const D: Display = { id: "1", name: "bg_black", url: "/bg_black.png", slot: "bgover", layer: 1, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 0.3, seq: 1 };

    it("draws in its slot: bgover over the background and under the cast", () => {
        const sprite = { bodyUrl: "/a.png" };
        const { container } = render(
            <Stage
                frame={frame(
                    {
                        background: { name: "bg", url: "/bg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall", widthMul: 1, heightMul: 1, rotate: 0 },
                        slots: { m: { sprite, name: "a", lit: true, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: 1 } },
                        displays: { "1": D },
                    },
                    1,
                )}
                label="stage"
            />,
        );
        const drawn = sceneOf(container)?.snapshot() ?? [];
        const order = (pick: (l: (typeof drawn)[number]) => boolean) => drawn.findIndex(pick);
        const pic = drawn[order((l) => l.tags.display === "bg_black")];
        expect([pic.segment, pic.url, pic.byte, pic.rect]).toEqual(["bgover", asset("/bg_black.png"), leafByte(0.3, 1), { x: 0, y: 0, w: 1280, h: 720 }]);
        expect(order((l) => l.tags.layer === "background")).toBeLessThan(order((l) => l.tags.display === "bg_black"));
        expect(order((l) => l.tags.display === "bg_black")).toBeLessThan(order((l) => l.tags.slot === "m"));
        expect(SCENE_SEGMENTS.indexOf("bg") < SCENE_SEGMENTS.indexOf("bgover") && SCENE_SEGMENTS.indexOf("bgover") < SCENE_SEGMENTS.indexOf("char")).toBe(true);
        expect(container.querySelector("[data-story-display]")).toBeNull();
    });

    it("a fade runs on its own clock and OutQuad (_ApplyFadeFeature), the move on the frame's", () => {
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        const { container, rerender } = render(<Stage frame={frame({ displays: { "1": D } }, 1)} label="stage" />);
        rerender(<Stage frame={frame({ displays: { "1": { ...D, alpha: 0.9, alphaSec: 0.2, x: 100 } } }, 1)} label="stage" />);
        now.mockRestore();
        const at = (t: number) => (sceneOf(container)?.snapshot(t) ?? []).find((l) => l.tags.display === "bg_black");
        const x = (u: number) => 640 + 100 * cssEase("ease")(u) - 640;
        expect([at(1100)?.byte, at(1100)?.rect.x]).toEqual([leafByte(0.3 + 0.6 * cssEase(EASE_OUT_QUAD)(0.5), 1), x(0.1)]);
        expect([at(1200)?.byte, at(1200)?.rect.x]).toEqual([leafByte(0.9, 1), x(0.2)]);
        expect(at(2000)?.rect.x).toBe(100);
    });

    it("a sticker taken down fades out over its duration on OutQuad; the live one beside it arrives", () => {
        const o = { text: "Danger.", x: 180, y: 260, alignment: "left" as const, size: 24, width: 700 };
        const { container } = render(<Stage frame={frame({ stickers: { st2: o }, stickersGone: { st1: { ...o, fadeSec: 1 } } }, 0)} label="stage" />);
        const leaving = container.querySelector("[data-story-overlay-leaving]") as HTMLElement;
        expect(leaving.style.animationName).toBe("story-fade-out");
        expect(leaving.style.animationDuration).toBe("1s");
        expect(container.querySelectorAll('[data-story-overlay="sticker"]')).toHaveLength(2);
    });
});

describe("[cameraeffect(effect=Chaos)]", () => {
    it("puts the effect on the scene graph while the amount is above 0, with no CSS filter on the scene, the CG items, the blocker or the stickers", () => {
        const { container } = render(
            <Stage
                frame={frame({ chaos: { from: "chaos_none", to: "chaos_hard", amount: 1, fadeSec: 0, seq: 1 }, cgItems: { a: { key: "a", name: "a", url: "/a.png", layer: 1, seq: 1, x: 0, y: 0, scale: 1, alpha: 1, rotate: 0, tween: { p: 0, s: 0, a: 0, r: 0, pDelay: 0, sDelay: 0, aDelay: 0 }, ease: "linear" } } }, 3)}
                label="stage"
            />,
        );
        expect(container.querySelector("[data-story-chaos]")).toBeNull();
        expect(sceneOf(container)?.chaos()).toEqual({ from: "chaos_none", to: "chaos_hard", amount: 1, still: false });
        const canvas = container.querySelector("[data-story-canvas]") as HTMLElement;
        expect((canvas.firstElementChild as HTMLElement).style.filter).toBe("");
        expect((container.querySelector("[data-story-cgitems]") as HTMLElement).style.filter).toBe("");
        expect((container.querySelector("[data-story-blocker]") as HTMLElement).style.filter).toBe("");
    });

    it("takes the effect off the scene graph once the amount has settled at 0, and reaches 1 on a fade's last frame", async () => {
        let now = 0;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const queue: FrameRequestCallback[] = [];
        vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => queue.push(cb));
        vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
        const pump = (at: number) => {
            now = at;
            for (const cb of queue.splice(0)) cb(at);
        };
        const on = { from: "chaos_none", to: "chaos_hard", amount: 1, fadeSec: 2, seq: 1 };
        const { container, rerender } = render(<Stage frame={frame({ chaos: on }, 0)} label="stage" />);
        await act(async () => {});
        pump(1000);
        expect(sceneOf(container)?.chaos()?.amount).toBeCloseTo(0.5, 4);
        pump(2500);
        expect(sceneOf(container)?.chaos()?.amount).toBe(1);
        rerender(<Stage frame={frame({ chaos: { ...on, amount: 0, fadeSec: 0.4, seq: 2 } }, 0)} label="stage" />);
        await act(async () => {});
        pump(2600);
        expect(sceneOf(container)?.chaos()).not.toBeNull();
        pump(3200);
        expect(sceneOf(container)?.chaos()).toBeNull();
    });
});
