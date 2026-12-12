/**
 * The stage's GEOMETRY, on hand-built frames. Every number here comes from the
 * shipped prefabs (`docs/story-reader-avg-prefab.md`) or the binary read
 * (`docs/story-reader-il2cpp-characters.md`). The wire now carries `facePos`
 * (14 of 21 characters on `main_15_level_main_15-08_end`), so the composite is
 * checkable in the browser too; it stays pinned here on hand-built sprites
 * because a test must not depend on which hubs a story happens to load.
 *
 * jsdom does not resolve `cqw` or `cqh`, so the DOM assertions read the
 * declared lengths rather than computed pixels: one canvas pixel IS
 * `min(0.078125cqw, 0.1388889cqh)` by construction. The layers drawn by the
 * scene target are read off its graph in canvas pixels (y down), which is the
 * geometry the renderer draws at every viewport.
 */
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { asset } from "#/components/operators/detail/impl/assets";
import { cpx } from "#/lib/story/canvas";
import { EASE_OUT_QUAD } from "#/lib/story/ease";
import type { CgItem, Frame, SceneState, SlotState } from "#/lib/story/scene";
import type { CharacterSprite } from "#/types/generated/CharacterSprite";
import { Stage } from "./Stage";
import { curtainFill, cutinReveal } from "./StageLayers";
import { apply, bounds, cssEase, type DrawnLeaf, leafByte, type Rect, SCENE_SEGMENTS, type SceneSegment, SHAKEN_SEGMENTS, sceneOf } from "./sceneGraph";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

type Sprite = CharacterSprite & { facePos?: { x: number; y: number; w: number; h: number }; bodySize?: { w: number; h: number }; plate?: { x: number; y: number; w: number; h: number } };

/** Haak's hub: `facePos = (512, 120)`, `faceSize = (51, 71)`, body 1024 square. */
const HAAK: Sprite = {
    bodyUrl: "/textures/avg/characters/avg_225_haak_1/avg_225_haak_1$1.png",
    faceUrl: "/textures/avg/characters/avg_225_haak_1/1$1.png",
    facePos: { x: 512, y: 120, w: 51, h: 71 },
    bodySize: { w: 1024, h: 1024 },
};

/**
 * Amiya's hub: `facePos = (570, 233)`, `faceSize = (117, 95)` on a 1280 px
 * body texture, drawn into the same 1024 canvas px plate as Haak's. The
 * fractions are 570/1280 and NOT 570/1024, which is the whole defect.
 */
const AMIYA: Sprite = {
    bodyUrl: "/textures/avg/characters/avg_1037_amiya3_1/avg_1037_amiya3_1$1.png",
    faceUrl: "/textures/avg/characters/avg_1037_amiya3_1/1$1.png",
    facePos: { x: 570, y: 233, w: 117, h: 95 },
    bodySize: { w: 1280, h: 1280 },
};

/** The legacy hub writes the sentinels: `FacePos (-1,-1)`, `FaceSize (0,0)`. */
const LEGACY: Sprite = {
    bodyUrl: "/textures/avg/characters/char_002_amiya_1/char_002_amiya_1.png",
    faceUrl: "/textures/avg/characters/char_002_amiya_1/char_002_amiya_5.png",
    facePos: { x: -1, y: -1, w: 0, h: 0 },
};

function slot(sprite: CharacterSprite, name: string, lit: boolean, over: Partial<SlotState> = {}): SlotState {
    return { sprite, name, lit, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: 1, ...over };
}

function state(over: Partial<SceneState> = {}): SceneState {
    return { blocker: { a: 0, r: 0, g: 0, b: 0 }, slots: {}, dialogVisible: false, stickers: {}, effects: {}, focus: {}, interludes: {}, cgItems: {}, bgEffects: {}, ...over };
}

function frame(over: Partial<SceneState> = {}, transitionSec = 0): Frame {
    return { state: state(over), transitionSec, holdSec: 0, blocking: true };
}

function renderStage(f: Frame): HTMLElement {
    const { container } = render(<Stage frame={f} label="stage" />);
    return container.querySelector("[data-story-stage]") as HTMLElement;
}

const leaves = (stage: Element): DrawnLeaf[] => sceneOf(stage)?.snapshot() ?? [];
const tagged = (stage: Element, key: string, value: string) => leaves(stage).filter((l) => l.tags[key] === value);

/** The union of every leaf a slot draws, in canvas px. */
function slotBounds(stage: Element, slot: string): Rect {
    const all = tagged(stage, "slot", slot).map(bounds);
    const x = Math.min(...all.map((b) => b.x));
    const y = Math.min(...all.map((b) => b.y));
    return { x, y, w: Math.max(...all.map((b) => b.x + b.w)) - x, h: Math.max(...all.map((b) => b.y + b.h)) - y };
}

/** A face leaf's rect as fractions of its 1024 px plate. */
const fractions = (face: DrawnLeaf, want: number[]) =>
    [face.rect.x, face.rect.y, face.rect.w, face.rect.h].forEach((v, i) => {
        expect(v / 1024).toBeCloseTo(want[i], 12);
    });

const near = (got: Rect, want: Rect) => {
    for (const k of ["x", "y", "w", "h"] as const) expect(got[k], k).toBeCloseTo(want[k], 6);
};

describe("stage geometry", () => {
    it("the canvas is the largest 16:9 box in the stage, and one canvas pixel is its width over 1280", () => {
        const stage = renderStage(frame());
        // `fit_mode="BLACK_MASK"` is the canvas, not an overlay: on the captured
        // 2340x1080 screen the non-black columns are 210..2129, a centred
        // 1920x1080 box, 1280 canvas px across it at 1.5 device px per canvas px.
        expect(stage.style.getPropertyValue("--story-cpx")).toBe("min(0.078125cqw, 0.1388889cqh)");
        const box = stage.querySelector("[data-story-canvas]") as HTMLElement;
        expect(box.style.width).toBe("calc(1280 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect(box.style.height).toBe("calc(720 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect([box.style.left, box.style.top, box.style.translate]).toEqual(["50%", "50%", "-50% -50%"]);
    });

    it("the scene, the blocker, the curtain and the overlays all live INSIDE the box; the reader's chrome does not", () => {
        const { container } = render(
            <Stage frame={frame({ curtains: { 0: { direction: 0, fill: 0.5, grad: false, alpha: 1, fadeSec: 0, delaySec: 0 } }, subtitle: { text: "sub", x: 0, y: 0, width: 1280, size: 24, alignment: "left" } })} label="stage">
                <div data-testid="chrome" />
            </Stage>,
        );
        const box = container.querySelector("[data-story-canvas]") as HTMLElement;
        for (const sel of ["[data-story-blocker]", "[data-story-curtain]"]) {
            expect(box.querySelector(sel), sel).not.toBeNull();
        }
        // The subtitle and stickers sit in a box of the SAME geometry drawn over the text box.
        const ui = container.querySelector("[data-story-ui-overlays]") as HTMLElement;
        expect(ui.querySelector('[data-story-overlay="subtitle"]')).not.toBeNull();
        expect([ui.style.width, ui.style.height, ui.style.left, ui.style.top]).toEqual([box.style.width, box.style.height, box.style.left, box.style.top]);
        // The toolbar and the text box are the reader's own chrome and keep
        // their stage-relative margins, so they sit outside the box.
        expect(box.querySelector('[data-testid="chrome"]')).toBeNull();
        expect(container.querySelector('[data-testid="chrome"]')).not.toBeNull();
    });

    it("the trade: extend redraws the background across the whole stage, the letterbox setting gives the client's black", () => {
        const bg = { name: "bg", url: "/bg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall" as const, widthMul: 1, heightMul: 1, rotate: 0 };
        const stage = renderStage(frame({ background: bg }));
        const fillImg = stage.querySelector("[data-story-extend-fill]") as HTMLImageElement;
        expect(fillImg.src).toContain("/bg.png");
        expect(fillImg.style.filter).toBe("blur(24px) brightness(0.45)");
        expect(fillImg.getAttribute("aria-hidden")).toBe("true");
        cleanup();
        const { container } = render(<Stage frame={frame({ background: bg })} label="stage" fill="mask" />);
        expect(container.querySelector("[data-story-extend-fill]")).toBeNull();
        cleanup();
        // Nothing behind the scene is nothing to continue: the stage stays black.
        expect(renderStage(frame()).querySelector("[data-story-extend-fill]")).toBeNull();
    });

    it("the extend fill continues the scene, so Grayscale and Colorinverse colour it with the scene camera", () => {
        const bg = { name: "bg", url: "/bg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall" as const, widthMul: 1, heightMul: 1, rotate: 0 };
        for (const effects of [{ grayscale: 1 }, { colorInverse: 1 }]) {
            const stage = renderStage(frame({ background: bg, effects }));
            const id = stage.querySelector("[data-story-camera-color] filter")?.id;
            expect((stage.querySelector("[data-story-extend-fill]") as HTMLElement).style.filter.replace(/"/g, "")).toBe(`blur(24px) brightness(0.45) url(#${id})`);
            cleanup();
        }
    });

    it("a body draws at its OWN wire plate, and falls back to the 1024-at-203 slot template", () => {
        // Measured: Amiya 1091.7 canvas px against her bundle's own root
        // RectTransform of 1090, Dobermann 958.9, `avg_npc_935_1` 1094.5, three
        // sizes in two frames that no shared template can produce.
        const AMIYA_PLATE: Sprite = { ...LEGACY, plate: { x: 0, y: 203, w: 1090, h: 1090 } };
        const DOBERM: Sprite = { ...LEGACY, plate: { x: 0, y: 203, w: 957, h: 957 } };
        const stage = renderStage(frame({ slots: { l: slot(AMIYA_PLATE, "amiya", true), r: slot(DOBERM, "doberm", true) } }));
        // The plate's bottom edge is `plate.y - plate.h/2` from the canvas bottom: 342 px below it.
        near(slotBounds(stage, "l"), { x: 440 - 545, y: 720 + 342 - 1090, w: 1090, h: 1090 });
        const right = slotBounds(stage, "r");
        expect([right.w, right.h]).toEqual([957, 957]);
        cleanup();
        // A backend with no `plate` takes the template.
        expect(slotBounds(renderStage(frame({ slots: { l: slot(LEGACY, "amiya", true) } })), "l").w).toBe(1024);
    });

    it("a plate offset moves the figure sideways inside its slot", () => {
        const shifted: Sprite = { ...LEGACY, plate: { x: -40, y: 250, w: 1094.5, h: 1094.5 } };
        const stage = renderStage(frame({ slots: { m: slot(shifted, "npc935", true) } }));
        const mid = slotBounds(stage, "m");
        expect(mid.x + mid.w / 2).toBeCloseTo(640 - 40, 9);
        expect(mid.w).toBe(1094.5);
        // 250 - 1094.5/2 = -297.25.
        expect(mid.y + mid.h).toBeCloseTo(720 + 297.25, 9);
    });

    it("a body is 1024 canvas px square at the slot's x, hung 309 px below the canvas bottom", () => {
        const stage = renderStage(frame({ slots: { l: slot(HAAK, "haak", true), r: slot(LEGACY, "amiya", false) } }));
        // `slot_left` sits at canvas x -200 and the body centre 203 px above the
        // slot origin, so the body's bottom edge is 309 px BELOW the canvas
        // bottom and the figure is cropped at the knees.
        near(slotBounds(stage, "l"), { x: 440 - 512, y: 720 + 309 - 1024, w: 1024, h: 1024 });
        const right = slotBounds(stage, "r");
        expect(right.x + right.w / 2).toBe(840);
    });

    it("the dim is an RGB multiply of 0.5 with alpha untouched, and the LIT slot draws last", () => {
        const stage = renderStage(frame({ slots: { l: slot(HAAK, "haak", false), r: slot(LEGACY, "amiya", true) } }));
        // `SetColorWithoutAlpha(0.5)` as a Color32 vertex colour: 128 on every channel, alpha kept.
        for (const l of tagged(stage, "lit", "false")) expect([l.tint, l.byte]).toEqual([[128, 128, 128], 255]);
        for (const l of tagged(stage, "lit", "true")) expect([l.tint, l.byte]).toEqual([[255, 255, 255], 255]);
        // `SetFocus` raises the focused slot with `SetAsLastSibling`.
        expect([...new Set(leaves(stage).map((l) => l.tags.lit))]).toEqual(["false", "true"]);
    });

    it("without a stage clock a slot stands at its frame's values: the multiply lands with the frame", () => {
        const { container, rerender } = render(<Stage frame={frame({ slots: { m: slot(HAAK, "haak", true) } }, 0.8)} label="stage" />);
        expect(tagged(container, "slot", "m")[0].tint).toEqual([255, 255, 255]);
        rerender(<Stage frame={frame({ slots: { m: slot(HAAK, "haak", false) } }, 0.8)} label="stage" />);
        expect(tagged(container, "slot", "m")[0].tint).toEqual([128, 128, 128]);
    });

    it("a face patch draws at its body-pixel rect on top of the body, and a sentinel hub draws none", () => {
        const stage = renderStage(frame({ slots: { m: slot(HAAK, "haak", true), l: slot(LEGACY, "amiya", true) } }));
        const haak = tagged(stage, "sprite", "haak");
        const face = haak.find((l) => l.role === "face") as DrawnLeaf;
        // Haak: x 512, y 120, w 51, h 71 against a 1024 body.
        expect([face.rect.x / 1024, face.rect.y / 1024, face.rect.w / 1024, face.rect.h / 1024]).toEqual([0.5, 0.1171875, 0.0498046875, 0.0693359375]);
        expect(face.url).toBe(asset("/textures/avg/characters/avg_225_haak_1/1$1.png"));
        expect(face.tags.face).toBe("haak");
        // The face is drawn AFTER the body, and the body leaves its rect empty (the even-odd hole).
        expect(haak.at(-1)).toBe(face);
        const inFace = (x: number, y: number) => x > face.rect.x && x < face.rect.x + face.rect.w && y > face.rect.y && y < face.rect.y + face.rect.h;
        const body = haak.filter((l) => l.role === "body");
        expect(body).toHaveLength(4);
        expect(body.some((b) => inFace(b.rect.x + b.rect.w / 2, b.rect.y + b.rect.h / 2))).toBe(false);
        expect(body.reduce((a, b) => a + b.rect.w * b.rect.h, 0)).toBeCloseTo(1024 * 1024 - face.rect.w * face.rect.h, 6);
        // (-1,-1) and (0,0) are the "no face patch" sentinels.
        expect(tagged(stage, "sprite", "amiya").map((l) => l.role)).toEqual(["body"]);
    });

    it("a 1280 px body divides by its OWN texture size, not by the 1024 canvas plate", () => {
        const stage = renderStage(frame({ slots: { m: slot(AMIYA, "amiya3", true) } }));
        const face = tagged(stage, "face", "amiya3").find((l) => l.role === "face") as DrawnLeaf;
        // 570/1280, 233/1280, 117/1280, 95/1280 of the 1024 px plate.
        fractions(face, [0.4453125, 0.18203125, 0.09140625, 0.07421875]);
        // The defect divided by 1024: 55.6640625%, 130 canvas px to the right.
        expect(face.rect.x / 1024).not.toBe(0.556640625);
    });

    it("with no bodySize on the wire the texture is measured off the loaded body texture, never assumed 1024", () => {
        const { bodySize: _drop, ...noSize } = AMIYA;
        const stage = renderStage(frame({ slots: { m: slot(noSize, "amiya3", true) } }));
        // Nothing is known about the texture yet, so no patch is placed and the body is whole.
        expect(tagged(stage, "sprite", "amiya3").map((l) => l.role)).toEqual(["body"]);
        sceneOf(stage)?.noteSize(asset(AMIYA.bodyUrl), 1280, 1280);
        fractions(tagged(stage, "sprite", "amiya3").find((l) => l.role === "face") as DrawnLeaf, [0.4453125, 0.18203125, 0.09140625, 0.07421875]);
    });

    it("a sprite with no facePos at all renders the body and nothing else: a legacy hub sends none", () => {
        const stage = renderStage(frame({ slots: { m: slot({ bodyUrl: "/b.png", faceUrl: "/f.png" }, "nofacepos", true) } }));
        expect(tagged(stage, "sprite", "nofacepos").map((l) => [l.role, l.url])).toEqual([["body", asset("/b.png")]]);
    });
});

describe("stage layers and overlays", () => {
    const layer = (over: Record<string, unknown> = {}) => ({ name: "bg", url: "/bg.png", x: 0, y: 0, xScale: 1, yScale: 1, adapt: "coverall" as const, widthMul: 1, heightMul: 1, rotate: 0, ...over });

    it("coverall covers (cropped to the canvas), showall contains and fill stretches", () => {
        const CANVAS = { x: 0, y: 0, w: 1280, h: 720 };
        for (const [adapt, rect, uv] of [
            // A 2:1 texture covering 16:9 keeps its full height and loses 1/18 of its width on each side.
            ["coverall", CANVAS, [1 / 18, 0, 17 / 18, 1]],
            ["showall", { x: 0, y: 40, w: 1280, h: 640 }, [0, 0, 1, 1]],
            ["fill", CANVAS, [0, 0, 1, 1]],
            // The skipped arm keeps the prefab's own 1280x720 rect, which the
            // Image stretches the sprite into: `preserveAspect` is off.
            ["native", CANVAS, [0, 0, 1, 1]],
        ] as const) {
            const stage = renderStage(frame({ background: layer({ adapt }) }));
            sceneOf(stage)?.noteSize(asset("/bg.png"), 2048, 1024);
            const [plate] = tagged(stage, "layer", "background");
            expect(plate.tags.adapt).toBe(adapt);
            near(plate.rect, rect);
            plate.uv.forEach((v, i) => {
                expect(v, `${adapt} uv ${i}`).toBeCloseTo(uv[i], 12);
            });
            cleanup();
        }
    });

    it("the skipped adapt arm draws the image at its own texture size over its own ppu", () => {
        // `bg_cher_1` is 1024x576 at ppu 68.25, so 1024*100/68.25 = 1500.4 and
        // 576*100/68.25 = 844.0 canvas px BEFORE the script's 1.1. The game
        // measured 1500.7 x 843.5; the prefab's 1280x720 rect the reader used
        // to draw is out by 17.2%.
        const w = (1024 * 100) / 68.25;
        const h = (576 * 100) / 68.25;
        expect([Number(w.toFixed(1)), Number(h.toFixed(1))]).toEqual([1500.4, 844.0]);
        const stage = renderStage(frame({ background: layer({ adapt: "native", nativeW: w, nativeH: h, xScale: 1.1, yScale: 1.1 }) }));
        const [plate] = tagged(stage, "layer", "background");
        // 1500.4 canvas px is 117.2% of the 1280 px box: the plate is WIDER than the canvas and stays so.
        near(plate.rect, { x: 640 - w / 2, y: 360 - h / 2, w, h });
        // The 1.1 stays a separate scale channel about the centre, not baked into the rect.
        expect([plate.world[0], plate.world[3]]).toEqual([1.1, 1.1]);
        expect(apply(plate.world, 640, 360)).toEqual([640, 360]);
        cleanup();
        // No size on the wire: the pre-capture 1280x720 rect, unchanged.
        near(tagged(renderStage(frame({ background: layer({ adapt: "native" }) })), "layer", "background")[0].rect, { x: 0, y: 0, w: 1280, h: 720 });
        cleanup();
        // The adapting arms fit the canvas box.
        const cover = renderStage(frame({ background: layer({ adapt: "coverall" }) }));
        sceneOf(cover)?.noteSize(asset("/bg.png"), 1280, 720);
        near(tagged(cover, "layer", "background")[0].rect, { x: 0, y: 0, w: 1280, h: 720 });
    });

    it("x and y are raw canvas pixels, y UP, and width/height multiply the adapted size", () => {
        const stage = renderStage(frame({ background: layer({ x: 120, y: 40, xScale: 1.1, widthMul: 1.2, rotate: -60 }) }));
        const [plate] = tagged(stage, "layer", "background");
        // The plate's centre moves 120 px right and 40 px UP.
        const [cx, cy] = apply(plate.world, 640, 360);
        expect(cx).toBeCloseTo(760, 9);
        expect(cy).toBeCloseTo(320, 9);
        // 1.1 localScale times a 1.2 width multiplier is one scale about the centre, after the turn: scale(1.32, 1) rotate(-60deg).
        const [a, b, c, d] = plate.world;
        const r = (-60 * Math.PI) / 180;
        for (const [got, want] of [
            [a, 1.32 * Math.cos(r)],
            [b, Math.sin(r)],
            [c, -1.32 * Math.sin(r)],
            [d, Math.cos(r)],
        ])
            expect(got).toBeCloseTo(want, 9);
    });

    it("a tiled native layer grows its rect by width/height and repeats the sprite at native size from the bottom-left; xScale still scales", () => {
        const stage = renderStage(frame({ background: layer({ adapt: "native", tiled: true, nativeW: 1024, nativeH: 576, widthMul: 1.02, heightMul: 1.02, xScale: 1.02, yScale: 1.02 }) }));
        const [plate] = tagged(stage, "layer", "background");
        expect([plate.world[0], plate.world[3]]).toEqual([1.02, 1.02]);
        expect(plate.tags.tiled).toBe("true");
        expect(plate.tile).toEqual({ w: 1024, h: 576 });
        expect(plate.rect.w).toBeCloseTo(1044.48, 9);
        expect(plate.rect.h).toBeCloseTo(587.52, 9);
    });

    it("a new image fades IN over the still-opaque old one, and a bare image fades the old one OUT", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { container, rerender } = render(<Stage frame={frame({ image: layer({ name: "cg1", url: "/cg1.png" }) }, 1)} label="stage" />);
        now = 5000;
        rerender(<Stage frame={frame({ image: layer({ name: "cg2", url: "/cg2.png" }) }, 1)} label="stage" />);
        now = 5250;
        const plates = tagged(container, "layer", "image");
        expect(plates.map((p) => p.url)).toEqual([asset("/cg1.png"), asset("/cg2.png")]);
        // The OLD plate holds at full alpha; the new one is a quarter into its 1 s linear fade over it.
        expect(plates.map((p) => p.byte)).toEqual([255, 64]);
        now = 5500;
        rerender(<Stage frame={frame({}, 1)} label="stage" />);
        now = 5750;
        const out = tagged(container, "layer", "image");
        expect(out.map((p) => p.url)).toEqual([asset("/cg2.png")]);
        expect(out[0].byte).toBe(191);
    });

    it("the blocker is an rgba of CLAMPED 0..1 channels, so a=1 r=g=b=1 is white", () => {
        const stage = renderStage(frame({ blocker: { a: 1, r: 1, g: 1, b: 1 } }));
        expect((stage.querySelector("[data-story-blocker]") as HTMLElement).style.backgroundColor).toBe("rgb(255, 255, 255)");
    });

    it("focusout sets the group's focus (the ghost alpha and the camera chain), not a display filter", () => {
        const stage = renderStage(frame({ background: layer(), focus: { bg: 1 } }));
        expect(tagged(stage, "layer", "background")[0].filters).toEqual([{ focus: { amount: 1, colour: 0, blur: true } }]);
    });

    it("overlay text renders its markup: <i> is an italic element, never the literal tag", () => {
        // act41side_st01's first subtitle is wrapped in <i>...</i> and printed the tags.
        const stage = renderStage(frame({ subtitle: { text: "<i>The red dragon</i> breathed", x: 300, y: 370, width: 700, size: 24, alignment: "center" } }));
        const node = stage.querySelector('[data-story-overlay="subtitle"]') as HTMLElement;
        expect(node.textContent).toBe("The red dragon breathed");
        expect(node.querySelector("i, em")?.textContent).toBe("The red dragon");
    });

    it("a subtitle is anchored top-left with y DOWNWARD, sized in canvas pixels", () => {
        const stage = renderStage(frame({ subtitle: { text: "sub", x: 300, y: 370, width: 700, size: 24, alignment: "center" } }));
        const node = stage.querySelector('[data-story-overlay="subtitle"]') as HTMLElement;
        expect(node.style.left).toBe("calc(300 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect(node.style.top).toBe("calc(370 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect(node.style.width).toBe("calc(700 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect(node.style.fontSize).toBe("calc(24 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect(node.style.textAlign).toBe("center");
    });

    it("curtain direction 6 grows from the LEFT edge and 2 from the RIGHT, measured", () => {
        // Measured across a single tap each: at 6 the visible columns run
        // 0..1919, 1472..1919, 1677..1919, 1813..1919, 1890..1919, so the black
        // grows from the left; at 2 they run 0..1584 down to 0..29.
        for (const [direction, edge, anchored] of [
            [6, "left", "0px"],
            [2, "right", ""],
        ] as const) {
            const stage = renderStage(frame({ curtains: { [direction]: { direction, fill: 0.5, grad: false, alpha: 1, fadeSec: 0, delaySec: 0 } } }));
            const node = stage.querySelector("[data-story-curtain]") as HTMLElement;
            expect(node.getAttribute("data-story-curtain")).toBe(edge);
            expect(node.style.left).toBe(anchored);
            cleanup();
        }
        // 0 = top and 4 = bottom stay the marked guess: the corpus only ever
        // issues them as a pair on one halt, so a capture cannot tell them apart.
        for (const [direction, edge] of [
            [0, "top"],
            [4, "bottom"],
        ] as const) {
            const stage = renderStage(frame({ curtains: { [direction]: { direction, fill: 0.5, grad: false, alpha: 1, fadeSec: 0, delaySec: 0 } } }));
            expect((stage.querySelector("[data-story-curtain]") as HTMLElement).getAttribute("data-story-curtain")).toBe(edge);
            cleanup();
        }
    });

    it("one curtain per direction: several stand at once, drawn in panel_curtains hierarchy order, each on its own clock and alpha", () => {
        const c = (direction: number, fill: number, alpha = 1) => ({ direction, fill, grad: false, alpha, fadeSec: 0.4, delaySec: 0.5 });
        const stage = renderStage(frame({ curtains: { 6: c(6, 0.2), 0: c(0, 0.3), 4: c(4, 0.3, 0.25), 2: c(2, 0.1) } }));
        const nodes = [...stage.querySelectorAll<HTMLElement>("[data-story-curtain]")];
        expect(nodes.map((n) => n.getAttribute("data-story-curtain-direction"))).toEqual(["0", "2", "4", "6"]);
        expect(nodes[2].style.opacity).toBe("0.25");
        expect([nodes[0].style.transitionDuration, nodes[0].style.transitionDelay]).toEqual(["0.4s", "0.5s"]);
    });

    it("curtain directions 2 and 6 scale WIDTH and every other one scales height", () => {
        for (const [direction, axis] of [
            [0, "height"],
            [2, "width"],
            [4, "height"],
            [6, "width"],
            [1, "height"],
            [5, "height"],
        ] as const) {
            const stage = renderStage(frame({ curtains: { [direction]: { direction, fill: 0.5, grad: false, alpha: 1, fadeSec: 0, delaySec: 0 } } }));
            const node = stage.querySelector("[data-story-curtain]") as HTMLElement;
            expect([node.style.width, node.style.height]).toEqual(axis === "width" ? ["50%", "100%"] : ["100%", "50%"]);
            cleanup();
        }
    });

    it("curtain feather: a 20 canvas-px inner band, a fade with `grad`, empty without; no feather is solid to the edge; corners stay solid", () => {
        const at = (direction: number, grad: boolean, feather: boolean) => {
            const stage = renderStage(frame({ curtains: { [direction]: { direction, fill: 0.5, grad, feather, alpha: 1, fadeSec: 0, delaySec: 0 } } }));
            const node = stage.querySelector("[data-story-curtain]") as HTMLElement;
            const out = [node.style.backgroundColor, node.style.backgroundImage];
            cleanup();
            return out;
        };
        const band = cpx(20);
        expect(at(6, true, true)).toEqual(["", `linear-gradient(to left, rgba(0,0,0,0) 0, #000 ${band}, #000 ${band})`]);
        expect(at(0, false, true)).toEqual(["", `linear-gradient(to top, rgba(0,0,0,0) 0, rgba(0,0,0,0) ${band}, #000 ${band})`]);
        expect(at(2, false, false)[0]).toBe("rgb(0, 0, 0)");
        expect(at(2, false, false)[1]).toBe("");
        expect(at(1, true, true)[0]).toBe("rgb(0, 0, 0)");
    });

    it("curtain feather ramp: alpha by canvas px from the inner edge is `Gradient-BlendVert`'s per-vertex lerp over the 20 px strip (1 at its outer side, 0 at the inner edge)", () => {
        // The CSS stops read back as a piecewise-linear alpha over px from the inner edge, the way a browser interpolates them.
        const alphaAt = (css: string, px: number) => {
            const stops = [...css.matchAll(/(rgba\(0,0,0,0\)|#000) (?:calc\((\d+) \* var\([^)]*\)\)\)|(\d+))/g)].map((m) => ({ a: m[1] === "#000" ? 1 : 0, at: Number(m[2] ?? m[3]) }));
            for (let i = 1; i < stops.length; i++) if (px <= stops[i].at) return stops[i].at === stops[i - 1].at ? stops[i].a : stops[i - 1].a + ((stops[i].a - stops[i - 1].a) * (px - stops[i - 1].at)) / (stops[i].at - stops[i - 1].at);
            return stops[stops.length - 1].a;
        };
        const fade = String(curtainFill("left", true, true).backgroundImage);
        expect([0, 5, 10, 19, 20, 400].map((px) => alphaAt(fade, px))).toEqual([0, 0.25, 0.5, 0.95, 1, 1]);
        const band = String(curtainFill("top", false, true).backgroundImage);
        expect([0, 10, 19.9, 20.1, 400].map((px) => alphaAt(band, px))).toEqual([0, 0, 0, 1, 1]);
    });

    it("a largebg strip moves in canvas pixels, not in fractions of its own width", () => {
        const stage = renderStage(frame({ panels: { urls: ["/p1.png", "/p2.png"], widths: [920, 920], height: 720, rows: 1, x: -720, y: 0 } }));
        for (const u of ["/p1.png", "/p2.png"]) sceneOf(stage)?.noteSize(asset(u), 920, 720);
        const cells = tagged(stage, "panels", "strip").map(bounds);
        expect(cells.map((c) => [c.x, c.w])).toEqual([
            [-720, 920],
            [200, 920],
        ]);
    });
});

describe("cg items, the shown item, the column and the timer", () => {
    const CPX = "var(--story-cpx, min(0.078125cqw, 0.1388889cqh))";
    const item = (over: Partial<CgItem> = {}): CgItem => ({ key: "cg_a", name: "cg_a", url: "/i/cg_a.png", w: 411, h: 720, layer: 1, seq: 1, x: -180, y: 20, scale: 1.1, alpha: 0.5, rotate: 15, tween: { p: 120, s: 0, a: 0.5, r: 2, pDelay: 0.25, sDelay: 0, aDelay: 0 }, ease: "linear", ...over });

    it("a cg item sits at its centre offset (y up) at its own size, turned and scaled about its centre, at its Color32 alpha", () => {
        const stage = renderStage(frame({ cgItems: { cg_a: item() } }));
        const [leaf] = tagged(stage, "cgitem", "cg_a");
        expect(leaf.rect).toEqual({ x: -205.5, y: -360, w: 411, h: 720 });
        expect(apply(leaf.world, 0, 0)).toEqual([640 - 180, 360 - 20]);
        const r = (-15 * Math.PI) / 180;
        for (const [got, want] of [
            [leaf.world[0], 1.1 * Math.cos(r)],
            [leaf.world[1], 1.1 * Math.sin(r)],
        ])
            expect(got).toBeCloseTo(want, 12);
        expect(leaf.byte).toBe(128);
    });

    it("cg items stack by layer, then by arrival, OUTSIDE the shaken scene and under the blocker", () => {
        const stage = renderStage(frame({ cgItems: { b: item({ key: "b", layer: 2, seq: 1 }), a: item({ key: "a", layer: 1, seq: 5 }), c: item({ key: "c", layer: 2, seq: 3 }) } }));
        const holder = stage.querySelector("[data-story-cgitems]") as HTMLElement;
        expect(leaves(stage).map((l) => [l.tags.cgitem, l.segment])).toEqual([
            ["a", "cg-1"],
            ["b", "cg-2"],
            ["c", "cg-2"],
        ]);
        const at = (s: SceneSegment) => SCENE_SEGMENTS.indexOf(s);
        expect([at("cg-1") < at("fx-l1"), at("fx-l1") < at("cg-2"), at("cg-2") < at("fx-l2"), SCENE_SEGMENTS.at(-1)]).toEqual([true, true, true, "fx-top"]);
        expect(leaves(stage).every((l) => !SHAKEN_SEGMENTS.has(l.segment))).toBe(true);
        expect(holder.lastElementChild?.hasAttribute("data-story-captions")).toBe(true);
        expect(holder.lastElementChild?.previousElementSibling?.getAttribute("data-story-scene")).toBe("top");
        expect(holder.compareDocumentPosition(stage.querySelector("[data-story-blocker]") as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(holder.closest("[data-story-canvas]")?.firstElementChild?.contains(holder)).toBe(false);
    });

    it("focusout type=cgitem sets the focus of only the item its id names, and focusparam picks the copy's colour", () => {
        const stage = renderStage(frame({ cgItems: { a: item({ key: "a" }), b: item({ key: "b" }) }, focus: { items: { a: 0.5 } }, focusParam: { blur: false, effect: "grayscale" } }));
        expect(tagged(stage, "cgitem", "a")[0].filters).toEqual([{ focus: { amount: 0.5, colour: 1, blur: false } }]);
        expect(tagged(stage, "cgitem", "b")[0].filters).toEqual([]);
    });

    it("a cg item's focus amount tweens on the frame's clock, SmoothStep (`_SetEffectAmount`)", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const { container, rerender } = render(<Stage frame={frame({ cgItems: { a: item({ key: "a" }) }, focus: { items: { a: 0 } } }, 8)} label="stage" />);
        rerender(<Stage frame={frame({ cgItems: { a: item({ key: "a" }) }, focus: { items: { a: 1 } } }, 8)} label="stage" />);
        const amount = () => tagged(container, "cgitem", "a")[0].filters[0]?.focus?.amount ?? 0;
        now = 3000;
        // cubic-bezier(0.333, 0, 0.667, 1) is slow at its ends and symmetric about the middle.
        expect(amount()).toBeGreaterThan(0);
        expect(amount()).toBeLessThan(0.25);
        now = 5000;
        expect(amount()).toBeCloseTo(0.5, 3);
        now = 9000;
        expect(amount()).toBe(1);
    });

    it("the shown item dims the stage at `black` and frames the photo 32 canvas px wider each side, all under the item's fade", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const photo = { name: "photo", url: "/i/p.png", w: 300, h: 200, x: 40, y: 0, black: 0.4, alpha: 1, fade: 0.5, seq: 1 };
        const { container, rerender } = render(<Stage frame={frame({ item: photo }, 0.5)} label="stage" />);
        const parts = () => Object.fromEntries(tagged(container, "item", "photo").map((l) => [l.key, l]));
        const p = parts();
        expect(Object.keys(p)).toEqual(["item:black", "item:shadow:fill", "item:paper", "item:photo"]);
        expect([p["item:black"].role, p["item:black"].tint, p["item:black"].rect, p["item:black"].byte]).toEqual(["fill", [0, 0, 0], { x: 0, y: 0, w: 1280, h: 720 }, leafByte(0.4, 1)]);
        expect([p["item:paper"].tint, p["item:paper"].rect]).toEqual([[0xe9, 0xe6, 0xdf], { x: 640 + 40 - 150 - 32, y: 360 - 100 - 32, w: 364, h: 264 }]);
        expect([p["item:photo"].url, p["item:photo"].rect, p["item:photo"].byte]).toEqual([asset("/i/p.png"), { x: 530, y: 260, w: 300, h: 200 }, 255]);
        expect(p["item:shadow:fill"].filters).toEqual([{ blur: 16 }]);
        expect(new Set(Object.values(p).map((l) => l.segment))).toEqual(new Set(["item"]));
        rerender(<Stage frame={frame({ item: { ...photo, alpha: 0 } }, 0.5)} label="stage" />);
        now = 1250;
        const mid = parts()["item:photo"].byte;
        expect(mid).toBeGreaterThan(0);
        expect(mid).toBeLessThan(255);
        now = 1600;
        expect(parts()["item:photo"].byte).toBe(0);
    });

    it("a shown item with no size on the wire draws its photo at the texture's own size once known, the paper with it", () => {
        const stage = renderStage(frame({ item: { name: "photo", url: "/i/p.png", x: 0, y: 0, black: 0, alpha: 1, fade: 0, seq: 1 } }));
        expect(tagged(stage, "item", "photo").map((l) => [l.key, l.pending ?? false])).toEqual([
            ["item:black", false],
            ["item:photo", true],
        ]);
        sceneOf(stage)?.noteSize(asset("/i/p.png"), 100, 50);
        const photo = tagged(stage, "item", "photo").find((l) => l.key === "item:photo") as DrawnLeaf;
        expect(photo.rect).toEqual({ x: 590, y: 335, w: 100, h: 50 });
        expect(tagged(stage, "item", "photo").find((l) => l.key === "item:paper")?.rect).toEqual({ x: 558, y: 303, w: 164, h: 114 });
    });

    it("the shown item (130) draws in the scene's item segment, under the layer-0 effect band (171) and the top band (231), shaken with panel_avg, all under the blocker", () => {
        const stage = renderStage(frame({ item: { name: "photo", url: "/i/p.png", w: 300, h: 200, x: 0, y: 0, black: 0.4, alpha: 1, fade: 0.5, seq: 1 } }));
        const at = (s: SceneSegment) => SCENE_SEGMENTS.indexOf(s);
        expect(at("fx-item") < at("item") && at("item") < at("cgover") && at("item") < at("fx-l0") && at("fx-l0") < at("fx-top")).toBe(true);
        expect(SHAKEN_SEGMENTS.has("item")).toBe(true);
        expect(stage.querySelector("[data-story-item]")).toBeNull();
        const top = stage.querySelector('[data-story-scene="top"]') as HTMLElement;
        expect(top.compareDocumentPosition(stage.querySelector("[data-story-blocker]") as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("[avgdisplay] effects draw in their slot's segment (AVGDisplayableEffectHolder): bgover under the cast, charover over it, cgover over the CG, each after the slot's pictures", async () => {
        const fx = (slot: "bgover" | "charover" | "cgover", seq: number) => ({ name: "$eb_glow_l", url: "/fx.json", stem: "avg_042_glow_02", layer: 1, x: 0, y: 0, seq, fadeIn: 0, anchor: { from: [-425, 20] as [number, number], to: [-425, 20] as [number, number], sec: 0 }, slot });
        const picture = { id: "p", name: "pic", url: "/pic.png", slot: "charover" as const, layer: 9, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: 9 };
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation((() => ({ fillStyle: "", fillRect: () => {} })) as never);
        vi.stubGlobal("fetch", () => new Promise(() => {}));
        const stage = renderStage(frame({ slots: { m: slot(HAAK, "haak", true) }, displays: { p: picture }, displayFx: { "1": fx("bgover", 1), "2": fx("charover", 2), "3": fx("cgover", 3) } }));
        expect(stage.querySelector('[data-story-scene="top"]')?.getAttribute("aria-label")).toBe("haak");
        const drawn = () =>
            leaves(stage)
                .map((l) => (l.role === "hosted" ? l.key : (l.tags.display ?? l.tags.slot)))
                .filter((k, i, all) => k !== all[i - 1]);
        await waitFor(() => expect(drawn()).toEqual(["fx:bgover", "m", "pic", "fx:charover", "fx:cgover"]), { timeout: 15_000 });
    });

    it("verticalbg is one column, its first panel centred at rest, scrolled UP by y and scaled about its first two panels", () => {
        const column = { urls: ["/p1.png", "/p2.png"], widths: [1280], height: 1454, rows: 1, x: 0, y: 920, column: { heights: [1454, 1117.5] } };
        const sized = (root: Element) => {
            sceneOf(root)?.noteSize(asset("/p1.png"), 1280, 1454);
            sceneOf(root)?.noteSize(asset("/p2.png"), 1280, 1117.5);
        };
        const stage = renderStage(frame({ panels: column }));
        sized(stage);
        // The first panel's top sits at (720 - 1454) / 2 = -367 at rest and the scroll moves it 920 px further up.
        expect(tagged(stage, "panels", "column").map(bounds)).toEqual([
            { x: 0, y: -367 - 920, w: 1280, h: 1454 },
            { x: 0, y: -367 - 920 + 1454, w: 1280, h: 1117.5 },
        ]);
        cleanup();
        // Scaled about the middle of the first two panels, 2571.5 / 2 below the column's top.
        const scaled = renderStage(frame({ panels: { ...column, y: 0, xScale: 2, yScale: 2 } }));
        sized(scaled);
        const [first] = tagged(scaled, "panels", "column").map(bounds);
        expect(first.y).toBeCloseTo(-367 + 2571.5 / 2 - 2 * (2571.5 / 2), 9);
        expect(first.h).toBe(2908);
    });

    it("the timer is a count-up clock at its top-left corner", () => {
        const stage = renderStage(frame({ timer: { x: 935, y: 80, width: 300, size: 45, alpha: 1, fadeSec: 1, seq: 1 } }));
        const clock = stage.querySelector("[data-story-timer]") as HTMLElement;
        expect(clock.textContent).toBe("00:00:00");
        expect([clock.style.left, clock.style.top, clock.style.fontSize]).toEqual([`calc(935 * ${CPX})`, `calc(80 * ${CPX})`, `calc(45 * ${CPX})`]);
    });
});

describe("a from-state paints before its to-state", () => {
    // Every tween is a zero-length FROM frame and then a TO frame one timer
    // later. Two style writes with no layout between them are one style
    // change, so a slot that mounts at its from-place and moves in the next
    // frame would never transition. The stage reads layout after every frame
    // it commits, which makes each from-state a real before-change style for
    // every layer at once (slots, panels, items, CGs, curtain, stickers).
    it("layout is read while a fresh subtitle still stands at its from-place", () => {
        const seen: string[] = [];
        const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
            const sub = this.closest("[data-story-stage]")?.querySelector('[data-story-overlay="subtitle"]') as HTMLElement | null;
            if (sub) seen.push(sub.style.left);
            return new DOMRect();
        });
        const sub = (x: number) => ({ text: "sub", x, y: 0, width: 400, size: 24, alignment: "left" as const });
        const { container, rerender } = render(<Stage frame={frame({ subtitle: sub(-500) })} label="stage" />);
        const fromLeft = (container.querySelector('[data-story-overlay="subtitle"]') as HTMLElement).style.left;
        rerender(<Stage frame={{ ...frame({ subtitle: sub(0) }), transitionSec: 1.5 }} label="stage" />);
        spy.mockRestore();
        expect(fromLeft).toContain("-500");
        expect(seen).toContain(fromLeft);
    });
});

describe("interlude window", () => {
    // 15-13_beg line 454: Raidian's square window at (-200,170) and her slot
    // origin at pto (-180,50). Plate (-50,150) 880 on her own hub.
    const RAIDIAN: Sprite = { bodyUrl: "/r/1$1.png", bodySize: { w: 1124, h: 1124 }, plate: { x: -50, y: 150, w: 880, h: 880 } };
    const panel = { maskId: "group_interclude_square_common", w: 300, h: 300, frameW: 250, frameH: 250, contentW: 214, contentH: 214, x: -200, y: 170, scaleX: 1, scaleY: 1, label: "Raidian", speaking: true, character: { name: "avg_npc_1730_1#1$1", sprite: RAIDIAN, x: -180, y: 50, scaleX: 1, scaleY: 1, alpha: 1 } };

    it("is a window in the scene's cutin segment at the offset, its content clipping the figure placed in CANVAS coordinates like a slot; the name tag is a DOM caption over the scene", () => {
        const stage = renderStage(frame({ interludes: { "3": panel } }));
        const parts = tagged(stage, "interlude", "3");
        expect(new Set(parts.map((l) => l.segment))).toEqual(new Set(["cutin"]));
        expect(parts[0].tags.speaking).toBe("true");
        const frameFill = parts.find((l) => l.key === "interlude:3:frame") as DrawnLeaf;
        // The window centre sits at (640 - 200, 360 - 170) = (440, 190).
        expect([frameFill.byte, bounds(frameFill)]).toEqual([leafByte(0.6, 1), { x: 315, y: 65, w: 250, h: 250 }]);
        const back = parts.find((l) => l.key === "interlude:3:back") as DrawnLeaf;
        expect([back.tint, back.to, bounds(back)]).toEqual([[0x3b, 0x40, 0x49], [0x12, 0x14, 0x18], { x: 333, y: 83, w: 214, h: 214 }]);
        const body = parts.find((l) => l.role === "body") as DrawnLeaf;
        // left = 214/2 + (-180) + (-50) - (-200) - 880/2 = -363 and top = 214/2 - (-360 + 50 + 150 - 170) - 880/2 = -3 inside the content rect at (333, 83).
        expect(bounds(body)).toEqual({ x: 333 - 363, y: 83 - 3, w: 880, h: 880 });
        expect(body.clip).toEqual({ x: 333, y: 83, w: 214, h: 214 });
        const caption = stage.querySelector('[data-story-captions] [data-story-interlude="3"]') as HTMLElement;
        expect(caption.style.left).toBe("calc(50% + calc(-200 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh))))");
        expect(caption.style.width).toBe("calc(250 * var(--story-cpx, min(0.078125cqw, 0.1388889cqh)))");
        expect(caption.textContent).toBe("Raidian");
        expect(caption.querySelector("img")).toBeNull();
    });

    it("cut-ins: one window per widget in show order in the cutin segment, the fadestyle wipe as a clip of the box on OutQuad, the hide playing it backwards, a SlotUpdate crossfading the face", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const outQuad = cssEase(EASE_OUT_QUAD);
        const cut = (name: string, seq: number, over: Partial<NonNullable<SceneState["cutins"]>[string]> = {}) => ({ sprite: { bodyUrl: `/${name}.png` }, name, x: -300, y: 0, width: 200, height: 720, pov: [0, 0] as [number, number], zoom: 1, style: "horiz_expand_center" as const, seq, ...over });
        const { container, rerender } = render(<Stage frame={frame({ cutins: { "2": cut("b", 2, { style: "fade" }), "1": cut("a", 1) } }, 0.5)} label="stage" />);
        const leafOf = (name: string) => leaves(container).filter((l) => l.tags.cutin === name);
        expect(leaves(container).map((l) => [l.tags.cutin, l.segment])).toEqual([
            ["a", "cutin"],
            ["b", "cutin"],
        ]);
        // The box is 200 x 720 centred at x = 640 - 300.
        const box = { x: 240, y: 0, w: 200, h: 720 };
        expect(leafOf("a")[0].clip).toEqual({ x: 340, y: 0, w: 0, h: 720 });
        expect([leafOf("b")[0].clip, leafOf("b")[0].byte]).toEqual([box, 0]);
        now = 1250;
        const r = outQuad(0.5);
        expect(leafOf("a")[0].clip?.w).toBeCloseTo(200 * r, 9);
        expect(leafOf("b")[0].byte).toBe(leafByte(1, Math.fround(r)));
        now = 2000;
        expect(leafOf("a")[0].clip).toEqual(box);
        rerender(<Stage frame={frame({ cutins: { "2": cut("b", 2, { style: "fade" }), "1": cut("a", 1, { closing: true }) } }, 0.4)} label="stage" />);
        expect(leafOf("a")[0].clip).toEqual(box);
        now = 2200;
        expect(leafOf("a")[0].clip?.w).toBeCloseTo(200 * outQuad(0.5), 9);
        rerender(<Stage frame={frame({ cutins: { "2": cut("c", 2, { style: "fade", from: { sprite: { bodyUrl: "/b.png" }, name: "b" } }) } }, 0.3)} label="stage" />);
        now = 2350;
        expect(leafOf("c").map((l) => [l.url.endsWith("/b.png"), l.byte])).toEqual([
            [true, leafByte(0.5, 1)],
            [false, leafByte(0.5, 1)],
        ]);
    });

    it("each fadestyle leaves its part of the box open at a reveal: the fade its alpha, the centre and edge wipes their insets", () => {
        const box = { x: 100, y: 50, w: 200, h: 400 };
        expect(cutinReveal("fade", 0.25, box)).toEqual({ clip: box, alpha: 0.25 });
        expect(cutinReveal("horiz_expand_center", 0.25, box)).toEqual({ clip: { x: 175, y: 50, w: 50, h: 400 }, alpha: 1 });
        expect(cutinReveal("horiz_expand_left2right", 0.25, box)).toEqual({ clip: { x: 100, y: 50, w: 50, h: 400 }, alpha: 1 });
        expect(cutinReveal("horiz_expand_right2left", 0.25, box)).toEqual({ clip: { x: 250, y: 50, w: 50, h: 400 }, alpha: 1 });
        expect(cutinReveal("vert_expand_center", 0.25, box)).toEqual({ clip: { x: 100, y: 200, w: 200, h: 100 }, alpha: 1 });
        for (const style of ["horiz_expand_center", "horiz_expand_left2right", "horiz_expand_right2left", "vert_expand_center"] as const) expect(cutinReveal(style, 1, box).clip).toEqual(box);
    });

    it("the legacy panel still draws the old full-stage image, contained, moved by its offset and faded in", () => {
        let now = 1000;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        const legacy = { ...panel, character: undefined, label: undefined, legacy: { url: "/a.png", name: "a", x: -250, y: 0 } };
        const stage = renderStage(frame({ interludes: { "2": legacy } }));
        sceneOf(stage)?.noteSize(asset("/a.png"), 640, 720);
        const [leaf] = tagged(stage, "interlude", "2");
        expect([leaf.segment, leaf.byte, apply(leaf.world, 0, 0), leaf.rect]).toEqual(["cutin", 0, [-250, 0], { x: 320, y: 0, w: 640, h: 720 }]);
        now = 1300;
        expect(tagged(stage, "interlude", "2")[0].byte).toBe(255);
        expect(stage.querySelector("[data-story-interlude] img, img[data-story-interlude]")).toBeNull();
    });
});
