import type { Container, Sprite, Texture, TilingSprite } from "pixi.js";
import { describe, expect, it } from "vitest";
import { canvasByte } from "#/lib/story/uiPrefab";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const PIXI = await import("pixi.js");
const { SceneMirror, blurStrength, BLUR_PASSES, cssColorMatrix, rampMatrix, RAMP_FRAG } = await import("./sceneMirror");
const { compose, rotate, scale, translate } = await import("./sceneGraph");
type SceneNode = import("./sceneGraph").SceneNode;

function texture(w: number, h: number): Texture {
    const base = new PIXI.BaseTexture(null, { width: w, height: h, alphaMode: PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA });
    return new PIXI.Texture(base);
}

function mirror(textures: Record<string, Texture> = {}, sizes: Record<string, { w: number; h: number }> = {}) {
    const root = new PIXI.Container();
    new PIXI.Container().addChild(root);
    return new SceneMirror(
        PIXI,
        root,
        (url) => textures[url] ?? null,
        (url) => sizes[url],
        2,
    );
}

/** The vertex colour PixiJS's batch packs for a sprite: its tint and its world alpha as one ARGB word. */
const packed = (s: Sprite) => PIXI.Color.shared.setValue(s.tint).toPremultiplied(Math.min(s.worldAlpha, 1), s.texture.baseTexture.alphaMode > 0);
const sprites = (c: Container): Sprite[] => c.children.flatMap((k) => (k instanceof PIXI.Sprite ? [k as Sprite] : sprites(k as Container)));

describe("scene nodes as PixiJS display objects", () => {
    const tree = (alpha: number): SceneNode[] => [
        { kind: "group", key: "g", matrix: compose(translate(100, 50), rotate(90)), group: 0.5, children: [{ kind: "plate", key: "p", url: "/p.png", box: { x: 10, y: 20, w: 300, h: 200 }, alpha, tint: 0.5 }] },
        { kind: "plate", key: "q", url: "/q.png", box: { x: 0, y: 0, w: 1280, h: 720 }, alpha: 1 },
    ];

    it("keeps the node order, the group's matrix and the leaf's rect", () => {
        const m = mirror({ "/p.png": texture(600, 400), "/q.png": texture(64, 64) });
        m.sync(tree(1), scale(0.5));
        m.root.updateTransform();
        const [g, q] = m.root.children as Container[];
        const [p] = sprites(g);
        expect(sprites(q)[0].texture.baseTexture.width).toBe(64);
        expect([p.x, p.y, p.width, p.height]).toEqual([10, 20, 300, 200]);
        const wt = g.worldTransform;
        const want = compose(scale(0.5), translate(100, 50), rotate(90));
        [wt.a, wt.b, wt.c, wt.d, wt.tx, wt.ty].forEach((v, i) => {
            expect(v).toBeCloseTo(want[i], 12);
        });
    });

    it("draws each leaf with the UGUI byte and Color32 tint through the batch's own packing, blended straight", () => {
        const m = mirror({ "/p.png": texture(600, 400), "/q.png": texture(64, 64) });
        for (const alpha of [0, 0.2, 0.5, 0.731, 1]) {
            m.sync(tree(alpha), scale(1));
            m.root.updateTransform();
            const p = sprites(m.root)[0];
            const word = packed(p);
            expect(word >>> 24, `alpha ${alpha}`).toBe(canvasByte(Math.round(alpha * 255), 0.5));
            expect(word & 0xffffff).toBe(0x808080);
        }
        const p = sprites(m.root)[0];
        expect(PIXI.utils.premultiplyBlendMode[p.texture.baseTexture.alphaMode ? 1 : 0][p.blendMode]).toBe(PIXI.BLEND_MODES.NORMAL_NPM);
    });

    it("reuses the display objects of a node it keeps, destroys the ones it drops, and follows a reorder", () => {
        const m = mirror({ "/p.png": texture(600, 400), "/q.png": texture(64, 64) });
        m.sync(tree(1), scale(1));
        const [g, q] = m.root.children;
        m.sync([...tree(1)].reverse(), scale(1));
        expect(m.root.children).toEqual([q, g]);
        m.sync([tree(1)[1]], scale(1));
        expect(m.root.children).toEqual([q]);
        expect(g.destroyed).toBe(true);
        expect(m.size).toBe(1);
        m.destroy();
        expect([m.root.children.length, m.size, q.destroyed]).toEqual([0, 0, true]);
    });

    it("draws a hosted tree in place among the nodes, follows it into a group, and lets it go without destroying it", () => {
        const m = mirror({ "/q.png": texture(64, 64) });
        const own = new PIXI.Container();
        const kid = new PIXI.Sprite(texture(4, 4));
        own.addChild(kid);
        const plateQ: SceneNode = { kind: "plate", key: "q", url: "/q.png", box: { x: 0, y: 0, w: 1280, h: 720 }, alpha: 1 };
        m.sync([plateQ, { kind: "hosted", key: "fx", object: own, version: 1 }, { ...plateQ, key: "r" }], scale(1));
        expect(m.root.children.indexOf(own)).toBe(1);
        m.sync([{ kind: "group", key: "g", matrix: translate(5, 6), children: [{ kind: "hosted", key: "fx", object: own, version: 2 }] }], scale(1));
        expect(own.parent?.parent).toBe(m.root);
        m.sync([plateQ], scale(1));
        expect([own.destroyed, kid.destroyed, own.parent]).toEqual([false, false, null]);
        m.sync([{ kind: "group", key: "h", children: [{ kind: "hosted", key: "fx", object: own, version: 3 }] }], scale(1));
        m.destroy();
        expect([own.destroyed, kid.destroyed, own.parent, m.size]).toEqual([false, false, null, 0]);
    });

    it("draws nothing for a texture still loading, and crops the texture to a cover box or a body band", () => {
        const tex = texture(720, 720);
        const pending = mirror({}, {});
        pending.sync([{ kind: "plate", key: "p", url: "/p.png", box: { x: 0, y: 0, w: 100, h: 100 }, alpha: 1 }], scale(1));
        expect(sprites(pending.root)[0].visible).toBe(false);
        const cover = mirror({ "/p.png": tex }, { "/p.png": { w: 720, h: 720 } });
        cover.sync([{ kind: "plate", key: "p", url: "/p.png", box: { x: 0, y: 0, w: 1280, h: 720 }, fit: "cover", alpha: 1 }], scale(1));
        const f = sprites(cover.root)[0].texture.frame;
        expect([f.x, f.y, f.width, f.height]).toEqual([0, 157.5, 720, 405]);
        const bodies = mirror({ "/b.png": texture(1024, 1024), "/f.png": texture(128, 128) });
        bodies.sync([{ kind: "body", key: "b", box: { x: 0, y: 0, w: 512, h: 512 }, bodyUrl: "/b.png", faceUrl: "/f.png", face: { x: 512, y: 120, w: 51, h: 71 }, size: { w: 1024, h: 1024 }, alpha: 1 }], scale(1));
        const parts = sprites(bodies.root);
        expect(parts.map((s) => [s.texture.frame.x, s.texture.frame.y, s.texture.frame.width, s.texture.frame.height])).toEqual([
            [0, 0, 1024, 120],
            [0, 191, 1024, 833],
            [0, 120, 512, 71],
            [563, 120, 461, 71],
            [0, 0, 128, 128],
        ]);
        expect(parts.map((s) => [s.x, s.width])).toEqual([
            [0, 512],
            [0, 512],
            [0, 256],
            [281.5, 230.5],
            [256, 25.5],
        ]);
    });

    it("shows a character whole or not at all: no face over a body still loading; a face that failed leaves the body", () => {
        const node: SceneNode[] = [{ kind: "body", key: "b", box: { x: 0, y: 0, w: 512, h: 512 }, bodyUrl: "/b.png", faceUrl: "/f.png", face: { x: 512, y: 120, w: 51, h: 71 }, size: { w: 1024, h: 1024 }, alpha: 1 }];
        const state: Record<string, Texture | null | false> = { "/f.png": texture(128, 128), "/b.png": null };
        const root = new PIXI.Container();
        new PIXI.Container().addChild(root);
        const m = new SceneMirror(
            PIXI,
            root,
            (url) => state[url] ?? null,
            () => undefined,
            1,
        );
        m.sync(node, scale(1));
        expect(sprites(m.root).filter((s) => s.visible)).toHaveLength(0);
        state["/b.png"] = texture(1024, 1024);
        m.sync(node, scale(1));
        expect(sprites(m.root).filter((s) => s.visible)).toHaveLength(5);
        state["/f.png"] = false;
        m.sync(node, scale(1));
        expect(sprites(m.root).map((s) => s.visible)).toEqual([true, true, true, true, false]);
    });

    it("draws a fill as tinted white at its rect and a grade as a two-texel column between its texel centres, and clips a group by an axis-aligned mask it keeps and lets go", () => {
        const m = mirror();
        const nodes = (clip?: { x: number; y: number; w: number; h: number }): SceneNode[] => [
            {
                kind: "group",
                key: "win",
                ...(clip ? { clip } : {}),
                children: [
                    { kind: "fill", key: "frame", rect: { x: 1, y: 2, w: 30, h: 40 }, rgb: [10, 20, 30], alpha: 0.6 },
                    { kind: "fill", key: "back", rect: { x: 0, y: 0, w: 214, h: 214 }, rgb: [0x3b, 0x40, 0x49], to: [0x12, 0x14, 0x18], alpha: 1 },
                ],
            },
        ];
        m.sync(nodes({ x: 5, y: 6, w: 100, h: 50 }), scale(1));
        m.root.updateTransform();
        const win = m.root.children[0] as Container;
        const mask = win.mask as InstanceType<typeof PIXI.Graphics>;
        expect(mask).toBeInstanceOf(PIXI.Graphics);
        expect(win.children[0]).toBe(mask);
        expect(mask.isFastRect()).toBe(true);
        const r = mask.getLocalBounds();
        expect([r.x, r.y, r.width, r.height]).toEqual([5, 6, 100, 50]);
        const [frame, back] = sprites(win);
        expect([frame.texture, frame.tint, frame.x, frame.y, frame.width, frame.height]).toEqual([PIXI.Texture.WHITE, 0x0a141e, 1, 2, 30, 40]);
        expect(packed(frame) >>> 24).toBe(canvasByte(Math.round(0.6 * 255), 1));
        const grade = back.texture;
        expect([grade.baseTexture.width, grade.baseTexture.height, grade.frame.y, grade.frame.height, grade.baseTexture.scaleMode, grade.baseTexture.alphaMode]).toEqual([1, 2, 0.5, 1, PIXI.SCALE_MODES.LINEAR, PIXI.ALPHA_MODES.NO_PREMULTIPLIED_ALPHA]);
        expect(Array.from((grade.baseTexture.resource as unknown as { data: Uint8Array }).data)).toEqual([0x3b, 0x40, 0x49, 255, 0x12, 0x14, 0x18, 255]);
        const base = grade.baseTexture;
        m.sync(nodes(), scale(1));
        expect([win.mask, mask.destroyed, win.children.includes(mask)]).toEqual([null, true, false]);
        m.destroy();
        expect(base.destroyed).toBe(true);
    });

    it("repeats a tiled plate at its cell size from the bottom-left corner", () => {
        const m = mirror({ "/t.png": texture(256, 128) });
        m.sync([{ kind: "plate", key: "t", url: "/t.png", box: { x: 0, y: 0, w: 1044.48, h: 587.52 }, tile: { w: 1024, h: 576 }, alpha: 1 }], scale(1));
        const t = (m.root.children[0] as Container).children[0] as TilingSprite;
        expect(t).toBeInstanceOf(PIXI.TilingSprite);
        expect([t.width, t.height, t.tileScale.x, t.tileScale.y]).toEqual([1044.48, 587.52, 4, 4.5]);
        expect(t.tilePosition.y).toBeCloseTo(11.52, 9);
    });

    it("gives a group its focus blur, focus colour and black ramp, and takes them away", () => {
        const m = mirror();
        const g = (filters: object): SceneNode[] => [{ kind: "group", key: "g", filters, children: [] }];
        m.sync(g({ blur: 12, color: { kind: "grayscale", amount: 0.5 }, ramp: { start: 0.2, end: 0.7, box: { x: 0, y: 0, w: 100, h: 200 } } }), scale(1));
        const node = m.root.children[0] as Container;
        const [blur, color, ramp] = node.filters ?? [];
        expect(blur).toBeInstanceOf(PIXI.BlurFilter);
        expect((blur as InstanceType<typeof PIXI.BlurFilter>).blur).toBeCloseTo(blurStrength(12, BLUR_PASSES), 12);
        expect((color as InstanceType<typeof PIXI.ColorMatrixFilter>).matrix).toEqual(cssColorMatrix("grayscale", 0.5));
        expect([...(ramp.uniforms.uRamp as Float32Array)]).toEqual([Math.fround(0.2), Math.fround(0.7)]);
        expect(ramp.program.fragmentSrc).toContain("uToBox");
        m.sync(g({}), scale(1));
        expect(node.filters).toBeNull();
    });
});

describe("the filter laws", () => {
    it("a blur strength gives the asked gaussian: passes x 5 taps of spacing strength / passes, weights 0.153388 / 0.221461 / 0.250301", () => {
        const w = [0.153388, 0.221461, 0.250301, 0.221461, 0.153388];
        const s = blurStrength(9, BLUR_PASSES) / BLUR_PASSES;
        const variance = BLUR_PASSES * w.reduce((a, wk, k) => a + wk * ((k - 2) * s) ** 2, 0);
        expect(Math.sqrt(variance)).toBeCloseTo(9, 4);
    });

    it("the colour matrices are CSS's grayscale() and invert()", () => {
        const g = cssColorMatrix("grayscale", 1);
        expect(g.slice(0, 3)).toEqual([0.2126, 0.7152, 0.0722]);
        expect(cssColorMatrix("grayscale", 0).slice(0, 15)).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0]);
        expect(cssColorMatrix("invert", 1).slice(0, 5)).toEqual([-1, 0, 0, 0, 1]);
        expect(cssColorMatrix("invert", 0.25).slice(0, 5)).toEqual([0.5, 0, 0, 0, 0.25]);
    });

    it("the ramp reads its box's own rows under any turn or zoom: the box's top is 0 and its bottom 1", () => {
        const world = compose(translate(300, 40), rotate(30), scale(1.5));
        const box = { x: 10, y: 20, w: 100, h: 200 };
        const m = rampMatrix(world, box);
        const t = (x: number, y: number) => {
            const wx = world[0] * x + world[2] * y + world[4];
            const wy = world[1] * x + world[3] * y + world[5];
            return m[1] * wx + m[4] * wy + m[7];
        };
        expect(t(10, 20)).toBeCloseTo(0, 7);
        expect(t(110, 220)).toBeCloseTo(1, 7);
        expect(t(60, 120)).toBeCloseTo(0.5, 7);
        expect(RAMP_FRAG).toContain("gl_FragColor = vec4(c.rgb * k, c.a)");
    });
});
