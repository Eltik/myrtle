import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
    HTMLCanvasElement.prototype.getContext = ((kind: string) =>
        kind === "2d" ? { fillStyle: "", fillRect: () => {}, clearRect: () => {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(Math.max(1, w * h) * 4) }), drawImage: () => {} } : null) as unknown as HTMLCanvasElement["getContext"];
});

const PIXI = await import("pixi.js");
const { FOCUS_EPS, focusOf, focusPieces, ghostNodes, urlsOf } = await import("./sceneGraph");
const { GHOST_LOOK, ghostBlend, ghostFragment, withAlphaOnly } = await import("./sceneRenderer");
const { GHOST_RIM, GHOST_RIM_FRAG, rimQuad, SceneMirror } = await import("./sceneMirror");
const { cgItemNode, panelsNode } = await import("./StageLayers");
const { alphaTextures, bodyNode, clockedSlotNode } = await import("./StageSprites");
const { focusFilters } = await import("./stageFx");
type SceneNode = import("./sceneGraph").SceneNode;
type SceneGroup = import("./sceneGraph").SceneGroup;

const plate = (key: string): SceneNode => ({ kind: "plate", key, url: `/${key}.png`, box: { x: 0, y: 0, w: 10, h: 10 }, alpha: 1 });
const group = (key: string, children: SceneNode[], extra: Partial<SceneGroup> = {}): SceneGroup => ({ kind: "group", key, children, ...extra });
const focus = (amount: number, colour: 0 | 1 | 2 = 0, blur = true) => ({ focus: { amount, colour, blur } });

describe("a focus amount is a channel only above MathUtil.GT(amount, 0)", () => {
    it("takes 0x3727c5ac as the floor and gives the group a focus above it", () => {
        expect(FOCUS_EPS).toBe(new Float32Array(new Uint32Array([0x3727c5ac]).buffer)[0]);
        expect(focusFilters(0)).toBeUndefined();
        expect(focusFilters(FOCUS_EPS)).toBeUndefined();
        expect(focusFilters(0.000011)).toEqual(focus(0.000011));
        expect(focusFilters(undefined)).toBeUndefined();
    });

    it("maps the focus parameter: grayscale is 1, colorinverse 2, anything else 0; the blur flag defaults on", () => {
        expect(focusFilters(1, { blur: true, effect: "grayscale" })).toEqual(focus(1, 1));
        expect(focusFilters(1, { blur: false, effect: "colorinverse" })).toEqual(focus(1, 2, false));
        expect(focusFilters(1, { blur: false })).toEqual(focus(1, 0, false));
        expect(focusFilters(1)).toEqual(focus(1, 0, true));
    });
});

describe("the standing focus of a node list", () => {
    it("is the first group over the floor in draw order, whatever it nests in", () => {
        const a = focus(0.4, 1).focus;
        const nodes = [group("bg", [plate("a")], { filters: focus(0) }), group("outer", [group("inner", [plate("b")], { filters: { focus: a } })])];
        expect(focusOf(nodes)).toBe(a);
        expect(focusOf([group("x", [plate("c")])])).toBeNull();
        expect(focusOf([])).toBeNull();
    });
});

describe("the ghost graphics of a node list", () => {
    it("keep the focused group's transform and clip, multiply its alpha by the amount and drop the filters", () => {
        const clip = { x: 0, y: 0, w: 5, h: 5 };
        const nodes = [group("bg", [plate("a"), group("deep", [plate("b")])], { matrix: [2, 0, 0, 2, 3, 4], group: 0.5, clip, filters: focus(0.5), tag: { layer: "background" } })];
        const [g] = ghostNodes(nodes) as SceneGroup[];
        expect(g.key).toBe("bg");
        expect(g.matrix).toEqual([2, 0, 0, 2, 3, 4]);
        expect(g.clip).toEqual(clip);
        expect(g.group).toBe(0.25);
        expect(g.filters).toBeUndefined();
        expect(g.tag).toEqual({ layer: "background" });
        expect(g.children.map((c) => c.key)).toEqual(["a", "deep"]);
        expect((g.children[1] as SceneGroup).children.map((c) => c.key)).toEqual(["b"]);
    });

    it("leave unfocused leaves and hosted trees out and keep a transform only where a ghost lives under it", () => {
        const nodes: SceneNode[] = [plate("loose"), { kind: "hosted", key: "h", object: {}, version: 1 }, group("quiet", [plate("q")]), group("outer", [group("on", [plate("x")], { filters: focus(1) }), plate("skip")], { matrix: [1, 0, 0, 1, 7, 0] })];
        const out = ghostNodes(nodes) as SceneGroup[];
        expect(out.map((n) => n.key)).toEqual(["outer"]);
        expect(out[0].matrix).toEqual([1, 0, 0, 1, 7, 0]);
        expect(out[0].children.map((c) => c.key)).toEqual(["on"]);
        expect(ghostNodes([group("none", [plate("a")], { filters: focus(0) })])).toEqual([]);
    });

    it("do not double a nested focus: only the outermost group's amount scales the alpha", () => {
        const [g] = ghostNodes([group("o", [group("i", [plate("a")], { filters: focus(0.5) })], { filters: focus(0.5) })]) as SceneGroup[];
        expect(g.group).toBe(0.5);
        expect((g.children[0] as SceneGroup).group).toBeUndefined();
    });
});

describe("the ghost graphic's blend state", () => {
    it("is SrcAlpha OneMinusSrcAlpha for colour, One One for alpha, with Add and ReverseSubtract, drawn as black ink", () => {
        const gl = { SRC_ALPHA: "sa", ONE_MINUS_SRC_ALPHA: "1-sa", ONE: "1", FUNC_ADD: "add", FUNC_REVERSE_SUBTRACT: "rsub" };
        const state = { blendModes: [] as unknown[][] };
        ghostBlend({ gl, state });
        expect(state.blendModes[PIXI.BLEND_MODES.SUBTRACT]).toEqual(["sa", "1-sa", "1", "1", "add", "rsub"]);
        expect(GHOST_LOOK).toEqual({ tint: 0, blend: PIXI.BLEND_MODES.SUBTRACT, plugin: "storyGhostBatch", rim: true });
        expect(() => ghostBlend({})).not.toThrow();
    });
});

describe("the ghost graphic's alpha discard", () => {
    it("drops a texel under 0.01 of alpha before the colour is written, as the AlphaGhost program does", () => {
        const plain = PIXI.BatchRenderer.defaultFragmentTemplate;
        const frag = ghostFragment();
        expect(frag).not.toBe(plain);
        expect(frag).toContain("if (color.a < 0.00999999978) discard;");
        expect(frag.indexOf("discard")).toBeLessThan(frag.indexOf("gl_FragColor = color * vColor;"));
        expect(frag.replace("if (color.a < 0.00999999978) discard;\n    ", "")).toBe(plain);
    });

    it("is the float the client compares against: 0.01 as binary32, so 2/255 is dropped and 3/255 stays", () => {
        expect(Math.fround(0.00999999978)).toBe(Math.fround(0.01));
        expect(2 / 255 < Math.fround(0.01)).toBe(true);
        expect(3 / 255 < Math.fround(0.01)).toBe(false);
    });

    it("sends the ghost mirror's plain sprites and fills through the ghost batch, and a normal mirror's through the stock one", () => {
        const nodes: SceneNode[] = [plate("a"), { kind: "fill", key: "f", rect: { x: 0, y: 0, w: 4, h: 4 }, rgb: [1, 2, 3], alpha: 1 } as SceneNode];
        const make = (look?: typeof GHOST_LOOK) => {
            const mirror = new SceneMirror(
                PIXI,
                new PIXI.Container(),
                () => PIXI.Texture.WHITE,
                () => ({ w: 10, h: 10 }),
                1,
                look,
            );
            mirror.sync(nodes, [1, 0, 0, 1, 0, 0]);
            return mirror.root.children.flatMap((h) => (h as import("pixi.js").Container).children).map((c) => (c as import("pixi.js").Sprite).pluginName);
        };
        expect(make(GHOST_LOOK)).toEqual(["storyGhostBatch", "storyGhostBatch"]);
        expect(make()).toEqual(["batch", "batch"]);
    });
});

describe("a segment cut into painter-order pieces", () => {
    const keys = (ns: SceneNode[]) => ns.map((n) => n.key);

    it("ends a piece at each focused group and gives it that group's ghost, so a later picture draws over the ghost", () => {
        const nodes = [plate("under"), group("item", [plate("a")], { filters: focus(0.5) }), plate("picture")];
        const pieces = focusPieces(nodes);
        expect(pieces.map((p) => keys(p.nodes))).toEqual([["under", "item"], ["picture"]]);
        expect(pieces[0].ghost.map((n) => n.key)).toEqual(["item"]);
        expect(pieces[1].ghost).toEqual([]);
    });

    it("keeps one piece, ghost last, when the focused group is the segment's last node: the old whole-segment order", () => {
        const nodes = [plate("a"), group("item", [plate("b")], { filters: focus(1) })];
        const pieces = focusPieces(nodes);
        expect(pieces).toHaveLength(1);
        expect(keys(pieces[0].nodes)).toEqual(["a", "item"]);
        expect(pieces[0].ghost.map((n) => n.key)).toEqual(["item"]);
    });

    it("returns the nodes as one piece with no ghost when nothing is focused", () => {
        const nodes = [plate("a"), group("g", [plate("b")])];
        expect(focusPieces(nodes)).toEqual([{ nodes, ghost: [] }]);
        expect(focusPieces([])).toEqual([]);
    });

    it("splits a plain wrapper around two focused groups, each piece keeping the wrapper's matrix and each ghost under it", () => {
        const wrap = group("wrap", [group("f1", [plate("a")], { filters: focus(0.5) }), plate("mid"), group("f2", [plate("b")], { filters: focus(0.25) }), plate("tail")], { matrix: [2, 0, 0, 2, 5, 6], group: 0.5 });
        const pieces = focusPieces([plate("first"), wrap]);
        expect(pieces).toHaveLength(3);
        expect(keys(pieces[0].nodes)).toEqual(["first", "wrap"]);
        const inner = (i: number) => (pieces[i].nodes.at(-1) as SceneGroup).children.map((c) => c.key);
        expect([inner(0), inner(1), inner(2)]).toEqual([["f1"], ["mid", "f2"], ["tail"]]);
        for (const i of [0, 1]) {
            const [g] = pieces[i].ghost as SceneGroup[];
            expect(g.key).toBe("wrap");
            expect(g.matrix).toEqual([2, 0, 0, 2, 5, 6]);
            expect(g.group).toBe(0.5);
            expect(g.filters).toBeUndefined();
        }
        expect(((pieces[1].ghost[0] as SceneGroup).children[0] as SceneGroup).group).toBe(0.25);
        expect(pieces[2].ghost).toEqual([]);
    });

    it("leaves a wrapper that carries a filter of its own whole, its ghost after it", () => {
        const wrap = group("wrap", [group("f", [plate("a")], { filters: focus(0.5) }), plate("tail")], { filters: { blur: 3 } });
        const pieces = focusPieces([wrap, plate("after")]);
        expect(pieces.map((p) => keys(p.nodes))).toEqual([["wrap"], ["after"]]);
        expect(pieces[0].ghost.map((n) => n.key)).toEqual(["wrap"]);
    });

    it("draws the ghosts of the pieces exactly where ghostNodes put them, as one whole, when the segment is read in order", () => {
        const nodes = [group("f1", [plate("a")], { filters: focus(0.5) }), plate("x"), group("f2", [plate("b")], { filters: focus(0.5) })];
        const all = focusPieces(nodes).flatMap((p) => p.ghost);
        expect(keys(all)).toEqual(keys(ghostNodes(nodes)));
    });

    it("hosts a ghost per Image of a cross-fading slot, so the client's order img1, ghost1, img2, ghost2 holds", () => {
        const image = (id: number, name: string) => ({ id, enabled: true, name, sprite: { bodyUrl: `/${name}.png` }, rgb: 1, alpha: 0.5, px: 0.5, py: 0.5, scale: 1, tweens: [], zooms: [] });
        const sim = { a: image(0, "old"), b: image(1, "new"), foreIsA: false, x: 0, y: 0, pos: [], sx: 0, sy: 0, shakes: [], rot: 0, rots: [], ax: 1, ay: 1, seq: null, at: 0 };
        const slot = clockedSlotNode("m", sim as never, 1) as SceneGroup;
        expect(slot.filters).toBeUndefined();
        const pieces = focusPieces([slot]);
        expect(pieces).toHaveLength(2);
        const leaf = (ns: SceneNode[]): string[] => ns.flatMap((n) => (n.kind === "group" ? leaf(n.children) : [n.key]));
        expect(pieces.map((p) => leaf(p.nodes))).toEqual([["slot:m:0:body"], ["slot:m:1:body"]]);
        expect(pieces.map((p) => leaf(p.ghost))).toEqual([["slot:m:0:body"], ["slot:m:1:body"]]);
        const amount = (ns: SceneNode[]): number | undefined => (ns[0]?.kind === "group" ? (ns[0].group ?? amount(ns[0].children)) : undefined);
        expect(pieces.map((p) => amount(p.ghost))).toEqual([1, 1]);
        expect(focusOf([slot])).toEqual(focus(1).focus);
        expect(focusPieces([clockedSlotNode("m", sim as never, 0) as SceneGroup])).toEqual([{ nodes: [clockedSlotNode("m", sim as never, 0)], ghost: [] }]);
    });
});

describe("the ghost's alpha-only colour mask", () => {
    function rig() {
        const calls: string[] = [];
        const gl = { colorMask: (...m: boolean[]) => calls.push(`mask ${m.map(Number).join("")}`) };
        const stencil = {
            push() {
                calls.push("push");
                gl.colorMask(true, true, true, true);
            },
            pop() {
                calls.push("pop");
                gl.colorMask(true, true, true, true);
            },
        };
        return { calls, gl, stencil };
    }

    it("asserts alpha only before the draw and gives all four back after", () => {
        const { calls, gl, stencil } = rig();
        withAlphaOnly({ gl, stencil }, () => calls.push("draw"));
        expect(calls).toEqual(["mask 0001", "draw", "mask 1111"]);
    });

    it("asserts it again after a stencil push and a stencil pop, which hand the full mask back, so the draw after a clip still writes alpha only", () => {
        const { calls, gl, stencil } = rig();
        const push = stencil.push;
        withAlphaOnly({ gl, stencil }, () => {
            stencil.push();
            calls.push("clipped draw");
            stencil.pop();
            calls.push("after clip");
        });
        expect(calls).toEqual(["mask 0001", "push", "mask 1111", "mask 0001", "clipped draw", "pop", "mask 1111", "mask 0001", "after clip", "mask 1111"]);
        expect(stencil.push).toBe(push);
    });

    it("gives the stencil methods and the full mask back when the draw throws", () => {
        const { calls, gl, stencil } = rig();
        const [push, pop] = [stencil.push, stencil.pop];
        expect(() =>
            withAlphaOnly({ gl, stencil }, () => {
                throw new Error("boom");
            }),
        ).toThrow("boom");
        expect(stencil.push).toBe(push);
        expect(stencil.pop).toBe(pop);
        expect(calls.at(-1)).toBe("mask 1111");
    });

    it("runs on a renderer with no stencil system", () => {
        const calls: string[] = [];
        withAlphaOnly({ gl: { colorMask: (...m: boolean[]) => calls.push(m.map(Number).join("")) } }, () => calls.push("draw"));
        expect(calls).toEqual(["0001", "draw", "1111"]);
    });
});

describe("the ghost material each item takes: SoftItem the front rim, SolidItem the back", () => {
    const leaves = (n: SceneNode): SceneNode[] => (n.kind === "group" ? n.children.flatMap(leaves) : [n]);
    const body = (face: boolean): SceneNode => ({ kind: "body", key: "c", box: { x: 10, y: 20, w: 200, h: 400 }, bodyUrl: "/b.png", ...(face ? { faceUrl: "/f.png", face: { x: 50, y: 100, w: 25, h: 50 } } : {}), alpha: 1 }) as SceneNode;

    it("marks the large background's panels (type 2) and the CG items (type 4) soft, and leaves the background and image plates (types 1, 3) solid", () => {
        const panels = panelsNode({ urls: ["a", "b"], widths: [920, 920], height: 720, rows: 1, x: 0, y: 0 }, "p", { x: 0, y: 0, xScale: 1, yScale: 1 }, 1);
        expect(leaves(panels).map((n) => (n as { soft?: true }).soft)).toEqual([true, true]);
        const item = cgItemNode({ key: "k", name: "n", url: "u", w: 100, h: 50, layer: 0, seq: 1, x: 0, y: 0, scale: 1, alpha: 1, rotate: 0 } as never, { x: 0, y: 0, scale: 1, rotate: 0, alpha: 1 }, 1);
        expect(leaves(item).map((n) => (n as { soft?: true }).soft)).toEqual([true]);
        expect((plate("bg") as { soft?: true }).soft).toBeUndefined();
    });

    it("reads a body's face texture through its rect as the front program's dynamic texture, and nothing without a face", () => {
        const size = () => ({ w: 100, h: 200 });
        expect(rimQuad(body(true) as never, size)).toEqual({ rect: { x: 10, y: 20, w: 200, h: 400 }, uv: [0, 0, 1, 1], main: "/b.png", dyn: "/f.png", dynST: [4, 4, -2, -2], useAlpha: 0 });
        expect(rimQuad(body(false) as never, size)?.dynST).toEqual([0, 0, -1, -1]);
        const cover = { kind: "plate", key: "p", url: "/p.png", box: { x: 0, y: 0, w: 100, h: 100 }, fit: "cover", alpha: 1, soft: true } as SceneNode;
        expect(rimQuad(cover as never, () => ({ w: 200, h: 100 }))).toEqual({ rect: { x: 0, y: 0, w: 100, h: 100 }, uv: [0.25, 0, 0.75, 1], main: "/p.png", dyn: null, dynST: [0, 0, -1, -1], useAlpha: 0 });
    });

    it("draws a soft leaf as one quad through the rim program with mat_ghost_front's scale 3 and lerp 1, its texel sizes and its alpha byte, and a solid or tiled one through the back program's sprites", () => {
        const tex = (w: number, h: number) => new PIXI.Texture(new PIXI.BaseTexture(new PIXI.BufferResource(new Uint8Array(w * h * 4), { width: w, height: h })));
        const textures: Record<string, import("pixi.js").Texture> = { "/b.png": tex(100, 200), "/f.png": tex(25, 50), "/p.png": tex(10, 10) };
        const soft = { kind: "plate", key: "s", url: "/p.png", box: { x: 0, y: 0, w: 10, h: 10 }, alpha: 0.5, soft: true } as SceneNode;
        const tiled = { ...soft, key: "t", tile: { w: 5, h: 5 } } as SceneNode;
        const solid = { kind: "plate", key: "o", url: "/p.png", box: { x: 0, y: 0, w: 10, h: 10 }, alpha: 1 } as SceneNode;
        const run = (look?: typeof GHOST_LOOK) => {
            const mirror = new SceneMirror(
                PIXI,
                new PIXI.Container(),
                (u) => textures[u] ?? null,
                (u) => (textures[u] ? { w: textures[u].width, h: textures[u].height } : undefined),
                1,
                look,
            );
            mirror.sync([body(true), soft, tiled, solid], [1, 0, 0, 1, 0, 0]);
            return mirror.root.children.map((h) => (h as import("pixi.js").Container).children);
        };
        const [b, s, t, o] = run(GHOST_LOOK);
        expect(GHOST_RIM).toEqual({ scale: 3, lerp: 1 });
        for (const kids of [b, s]) {
            expect(kids.length).toBe(1);
            expect(kids[0]).toBeInstanceOf(PIXI.Mesh);
            expect((kids[0] as import("pixi.js").Mesh).blendMode).toBe(PIXI.BLEND_MODES.SUBTRACT);
        }
        const bu = (b[0] as import("pixi.js").Mesh).shader.uniforms;
        expect([bu.uRimScale, bu.uRimLerp, bu.uAlpha]).toEqual([3, 1, 1]);
        expect([...bu.uMainTexel]).toEqual([Math.fround(1 / 100), Math.fround(1 / 200)]);
        expect([...bu.uDynTexel]).toEqual([Math.fround(1 / 25), Math.fround(1 / 50)]);
        expect([...bu.uDynST]).toEqual([4, 4, -2, -2]);
        expect(Array.from((b[0] as import("pixi.js").Mesh).geometry.getBuffer("aVertexPosition").data as unknown as Float32Array)).toEqual([10, 20, 210, 20, 210, 420, 10, 420]);
        const su = (s[0] as import("pixi.js").Mesh).shader.uniforms;
        expect(su.uAlpha).toBe(128 / 255);
        expect([...su.uDynST]).toEqual([0, 0, -1, -1]);
        expect(t.every((k) => !(k instanceof PIXI.Mesh))).toBe(true);
        expect(o.map((k) => (k as import("pixi.js").Sprite).pluginName)).toEqual(["storyGhostBatch"]);
        expect(
            run()
                .flat()
                .some((k) => k instanceof PIXI.Mesh),
        ).toBe(false);
    });

    it("samples the alpha-split textures as SetTextures binds them: the body's alpha as the main texture and the face's alpha as the dynamic one, each stepped by its own size, with _UseAlphaTex 1", () => {
        const tex = (w: number, h: number) => new PIXI.Texture(new PIXI.BaseTexture(new PIXI.BufferResource(new Uint8Array(w * h * 4), { width: w, height: h })));
        const textures: Record<string, import("pixi.js").Texture> = { "/b.png": tex(1280, 720), "/f.png": tex(25, 50), "/a.png": tex(1024, 576), "/fa.png": tex(16, 32) };
        const run = (n: SceneNode) => {
            const mirror = new SceneMirror(
                PIXI,
                new PIXI.Container(),
                (u) => textures[u] ?? null,
                (u) => (textures[u] ? { w: textures[u].width, h: textures[u].height } : undefined),
                1,
                GHOST_LOOK,
            );
            mirror.sync([n], [1, 0, 0, 1, 0, 0]);
            const u = ((mirror.root.children[0] as import("pixi.js").Container).children[0] as import("pixi.js").Mesh).shader.uniforms;
            return { main: u.uMain, dyn: u.uDyn, use: u.uUseAlpha, mainStep: [...u.uMainTexel], dynStep: [...u.uDynTexel], st: [...u.uDynST] };
        };
        const split = { ...body(true), alphaUrl: "/a.png", faceAlphaUrl: "/fa.png" } as SceneNode;
        expect(rimQuad(split as never, () => ({ w: 1280, h: 720 }))).toMatchObject({ main: "/a.png", dyn: "/fa.png", useAlpha: 1 });
        const got = run(split);
        expect([got.main, got.dyn, got.use]).toEqual([textures["/a.png"], textures["/fa.png"], 1]);
        expect(got.mainStep).toEqual([Math.fround(1 / 1024), Math.fround(1 / 576)]);
        expect(got.dynStep).toEqual([Math.fround(1 / 16), Math.fround(1 / 32)]);
        const noFaceAlpha = run({ ...body(true), alphaUrl: "/a.png" } as SceneNode);
        expect([noFaceAlpha.main, noFaceAlpha.use, noFaceAlpha.st]).toEqual([textures["/a.png"], 1, [0, 0, -1, -1]]);
        const plain = run(body(true));
        expect([plain.main, plain.dyn, plain.use, plain.mainStep]).toEqual([textures["/b.png"], textures["/f.png"], 0, [Math.fround(1 / 1280), Math.fround(1 / 720)]]);
        expect(urlsOf([split])).toEqual(new Set(["/b.png", "/f.png", "/a.png", "/fa.png"]));
        expect(urlsOf([{ ...body(false), faceAlphaUrl: "/fa.png" } as SceneNode])).toEqual(new Set(["/b.png"]));
    });

    it("reads the red channel with _UseAlphaTex 1 and the alpha channel with 0, as the dumped (1 - use) * w then x * use + that", () => {
        expect(GHOST_RIM_FRAG).toContain("float v = (1.0 - uUseAlpha) * t.w;\n    return t.x * uUseAlpha + v;");
        expect(GHOST_RIM_FRAG).toContain("float own = pick(texture2D(uMain, m));");
        expect(GHOST_RIM_FRAG).toContain("float dyn = pick(texture2D(uDyn, d));");
        const pick = (t: number[], use: number) => {
            const v = Math.fround(Math.fround(1 - use) * t[3]);
            return Math.fround(Math.fround(t[0] * use) + v);
        };
        for (const t of [
            [0.25, 0.5, 0.75, 1],
            [0.8, 0.8, 0.8, 1],
            [0, 0, 0, 0.4],
        ]) {
            expect(pick(t, 1)).toBe(Math.fround(t[0]));
            expect(pick(t, 0)).toBe(Math.fround(t[3]));
        }
    });

    it("reads the wire's alpha texture URLs defensively and carries them onto the slot's body node", () => {
        expect(alphaTextures({})).toEqual({});
        for (const bad of [undefined, null, "", 5, ["/a.png"], { url: "/a.png" }]) expect(alphaTextures({ alphaUrl: bad, faceAlphaUrl: bad })).toEqual({});
        const node = bodyNode("k", { bodyUrl: "/b.png", faceUrl: "/f.png", alphaUrl: "/b[alpha].png", faceAlphaUrl: "/1$[alpha].png" } as never, "n", 200, 400, 1, 0xffffff, undefined) as { bodyUrl: string; alphaUrl?: string; faceAlphaUrl?: string };
        expect(node.alphaUrl).toBe(node.bodyUrl.replace("/b.png", "/b[alpha].png"));
        expect(node.faceAlphaUrl).toBe(node.bodyUrl.replace("/b.png", "/1$[alpha].png"));
        const bare = bodyNode("k", { bodyUrl: "/b.png" } as never, "n", 200, 400, 1, 0xffffff, undefined);
        expect("alphaUrl" in bare || "faceAlphaUrl" in bare).toBe(false);
    });

    it("runs the dumped DISTORT fragment's statements in their order: four diagonal taps then the centre, face where the face coordinate is in the unit square, clamp, the 0.01 discard on the sum, then the lerp from the centre", () => {
        const main = GHOST_RIM_FRAG.slice(GHOST_RIM_FRAG.indexOf("void main"));
        const order = [
            "tap(dm + vUv.xy, dd + vUv.zw)",
            "tap(dm * vec2(-1.0, 1.0) + vUv.xy, dd * vec2(-1.0, 1.0) + vUv.zw) + sum",
            "tap(dm * vec2(1.0, -1.0) + vUv.xy, dd * vec2(1.0, -1.0) + vUv.zw) + sum",
            "tap(-dm + vUv.xy, -dd + vUv.zw) + sum",
            "tap(vUv.xy, vUv.zw)",
            "clamp(sum + centre, 0.0, 1.0)",
            "sum - 0.00999999978 < 0.0",
            "uRimLerp * (sum - centre) + centre",
        ];
        const at = order.map((s) => main.indexOf(s));
        expect(at.every((i) => i >= 0)).toBe(true);
        expect([...at].sort((x, y) => x - y)).toEqual(at);
        expect(GHOST_RIM_FRAG).toContain("return inUnit(d) * (dyn - own) + own;");
    });
});
