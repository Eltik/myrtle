import { describe, expect, it, vi } from "vitest";
import { canvasByte } from "#/lib/story/uiPrefab";
import { about, apply, batchAlpha, bodyParts, bounds, compose, cssEase, Eased, fitRect, flatten, IDENTITY, invert, leafByte, mul, plateDraw, registerSceneGraph, rotate, SCENE_SEGMENTS, type SceneBody, SceneGraph, type SceneNode, type ScenePlate, SHAKEN_SEGMENTS, scale, sceneOf, translate, urlsOf } from "./sceneGraph";

const plate = (over: Partial<ScenePlate> = {}): ScenePlate => ({ kind: "plate", key: "p", url: "/p.png", box: { x: 0, y: 0, w: 100, h: 50 }, alpha: 1, ...over });
const body = (over: Partial<SceneBody> = {}): SceneBody => ({ kind: "body", key: "b", box: { x: 0, y: 0, w: 1024, h: 1024 }, bodyUrl: "/b.png", faceUrl: "/f.png", face: { x: 512, y: 120, w: 51, h: 71 }, size: { w: 1024, h: 1024 }, alpha: 1, ...over });
const close = (got: readonly number[], want: readonly number[]) =>
    got.forEach((v, i) => {
        expect(v, `[${i}]`).toBeCloseTo(want[i], 12);
    });

describe("affine maps in canvas px, y down", () => {
    it("rotate is CSS's: clockwise on screen, so +x turns to +y", () => {
        close(apply(rotate(90), 1, 0), [0, 1]);
        close(apply(rotate(-90), 1, 0), [0, -1]);
        expect(rotate(0)).toBe(IDENTITY);
    });

    it("compose applies right to left, about keeps its origin fixed, and invert undoes a map", () => {
        close(apply(compose(translate(10, 0), scale(2)), 1, 1), [12, 2]);
        close(apply(compose(scale(2), translate(10, 0)), 1, 1), [22, 2]);
        const m = about(640, 360, compose(scale(1.3, 0.7), rotate(33)));
        close(apply(m, 640, 360), [640, 360]);
        close(mul(invert(m), m), IDENTITY);
        expect(invert([0, 0, 0, 0, 1, 1])).toBe(IDENTITY);
    });
});

describe("plates against their texture, as CSS object-fit draws them", () => {
    it("contain letterboxes inside the box, centred; fill keeps the box", () => {
        expect(fitRect({ x: 0, y: 0, w: 1280, h: 720 }, { w: 2048, h: 1024 }, "contain")).toEqual({ x: 0, y: 40, w: 1280, h: 640 });
        expect(fitRect({ x: 10, y: 20, w: 30, h: 40 }, { w: 5, h: 5 }, "fill")).toEqual({ x: 10, y: 20, w: 30, h: 40 });
        expect(fitRect({ x: 0, y: 0, w: 1280, h: 720 }, { w: 2048, h: 1024 }, "cover")).toEqual({ x: -80, y: 0, w: 1440, h: 720 });
    });

    it("cover keeps the box and crops the texture to it, centred", () => {
        const d = plateDraw(plate({ box: { x: 0, y: 0, w: 1280, h: 720 }, fit: "cover" }), { w: 720, h: 720 });
        expect(d?.rect).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
        close(d?.uv ?? [], [0, 0.21875, 1, 0.78125]);
    });

    it("a fit waits for the texture's size; a fill, a tile and a sized box do not", () => {
        expect(plateDraw(plate({ fit: "cover" }), undefined)).toBeNull();
        expect(plateDraw(plate({ fit: "contain" }), undefined)).toBeNull();
        expect(plateDraw(plate(), undefined)?.rect).toEqual({ x: 0, y: 0, w: 100, h: 50 });
        expect(plateDraw(plate({ fit: "cover", tile: { w: 10, h: 10 } }), undefined)?.uv).toEqual([0, 0, 1, 1]);
    });

    it("a plate with no box size is the texture's own size centred on its point", () => {
        expect(plateDraw(plate({ box: { cx: 5, cy: -5 } }), undefined)).toBeNull();
        expect(plateDraw(plate({ box: { cx: 5, cy: -5 } }), { w: 40, h: 20 })?.rect).toEqual({ x: -15, y: -15, w: 40, h: 20 });
    });
});

describe("a body with its face patch", () => {
    it("is four bands around the face rect and the face over them, with no overlap and no gap", () => {
        const parts = bodyParts(body(), { w: 1024, h: 1024 });
        expect(parts.map((p) => p.role)).toEqual(["body", "body", "body", "body", "face"]);
        const face = parts[4];
        expect(face.rect).toEqual({ x: 512, y: 120, w: 51, h: 71 });
        expect(face.url).toBe("/f.png");
        expect(parts.reduce((a, p) => a + p.rect.w * p.rect.h, 0)).toBe(1024 * 1024);
        for (const p of parts.slice(0, 4)) close([p.uv[0] * 1024, p.uv[1] * 1024, (p.uv[2] - p.uv[0]) * 1024, (p.uv[3] - p.uv[1]) * 1024], [p.rect.x, p.rect.y, p.rect.w, p.rect.h]);
    });

    it("divides x by the texture's width and y by its height", () => {
        const parts = bodyParts(body({ face: { x: 300, y: 300, w: 60, h: 30 } }), { w: 1200, h: 600 });
        close(Object.values(parts.at(-1)?.rect ?? {}), [256, 512, 51.2, 51.2]);
    });

    it("divides by the texture's own size, scaled into the plate's box", () => {
        const parts = bodyParts(body({ box: { x: 100, y: 0, w: 1024, h: 1024 }, face: { x: 570, y: 233, w: 117, h: 95 } }), { w: 1280, h: 1280 });
        close(Object.values(parts.at(-1)?.rect ?? {}), [100 + (570 / 1280) * 1024, (233 / 1280) * 1024, (117 / 1280) * 1024, (95 / 1280) * 1024]);
    });

    it("is the whole body without a face url, a face rect or a size; a face at the edge leaves no empty band", () => {
        for (const b of [body({ faceUrl: undefined }), body({ face: null })]) expect(bodyParts(b, { w: 1024, h: 1024 }).map((p) => p.uv)).toEqual([[0, 0, 1, 1]]);
        expect(bodyParts(body(), { w: 0, h: 0 })).toHaveLength(1);
        expect(bodyParts(body({ face: { x: 0, y: 0, w: 1024, h: 100 } }), { w: 1024, h: 1024 }).map((p) => p.role)).toEqual(["body", "face"]);
    });
});

describe("the alpha a leaf is drawn with", () => {
    it("is its Color32 alpha folded with the CanvasGroups above it by the UGUI store", () => {
        expect(leafByte(0.5, 1)).toBe(128);
        expect(leafByte(1, 0.5)).toBe(canvasByte(255, 0.5));
        expect(leafByte(0.5, 0.5)).toBe(64);
        expect(leafByte(0, 1)).toBe(0);
        expect(leafByte(2, 1)).toBe(255);
        // The colour alpha is a byte before the group folds in: 0.01 is 3/255, and half of it stores as 2, not 1.
        expect(leafByte(0.01, 0.5)).toBe(2);
        expect(canvasByte(255, 0.005)).toBe(1);
    });

    it("reaches PixiJS's batch as exactly that byte: it truncates alpha x 255 below 1", () => {
        const pixiByte = (a: number) => (a === 1 ? 255 : a === 0 ? 0 : Math.trunc(a * 255));
        for (let k = 0; k <= 255; k++) expect(pixiByte(batchAlpha(k)), String(k)).toBe(k);
        expect(pixiByte(128 / 255)).not.toBe(128 + 1);
    });
});

describe("flattening a segment", () => {
    const tree: SceneNode[] = [
        {
            kind: "group",
            key: "g",
            matrix: translate(10, 20),
            group: 0.5,
            filters: { blur: 3 },
            tag: { slot: "m", lit: "true" },
            children: [{ kind: "group", key: "h", group: 0.5, matrix: scale(2), tag: { lit: "false" }, children: [plate({ alpha: 1, tint: 0.5 })] }],
        },
    ];

    it("folds group alphas in single precision, multiplies matrices down, collects filters, and lets the nearest tag win", () => {
        const [leaf] = flatten("char", tree, () => undefined);
        expect(leaf.byte).toBe(canvasByte(255, Math.fround(0.25)));
        expect(leaf.world).toEqual([2, 0, 0, 2, 10, 20]);
        expect(leaf.filters).toEqual([{ blur: 3 }]);
        expect(leaf.tags).toEqual({ slot: "m", lit: "false" });
        expect(leaf.tint).toEqual([128, 128, 128]);
        expect(bounds(leaf)).toEqual({ x: 10, y: 20, w: 200, h: 100 });
    });

    it("moves the panel_avg segments by the shake and leaves the CG item and effect segments where they are", () => {
        expect(flatten("bg", tree, () => undefined, [5, -3])[0].world.slice(4)).toEqual([15, 17]);
        expect(flatten("image", tree, () => undefined, [5, -3])[0].world.slice(4)).toEqual([15, 17]);
        expect(flatten("cgover", tree, () => undefined, [5, -3])[0].world.slice(4)).toEqual([15, 17]);
        expect(flatten("cg-0", tree, () => undefined, [5, -3])[0].world.slice(4)).toEqual([10, 20]);
        expect(flatten("fx-l0", tree, () => undefined, [5, -3])[0].world.slice(4)).toEqual([10, 20]);
    });

    it("lists a hosted tree as one leaf in place, with its owner's object, the matrix above it and no texture", () => {
        const object = { owned: "elsewhere" };
        const [leaf] = flatten("fx-char", [{ kind: "group", key: "g", matrix: translate(3, 4), tag: { fx: "b" }, children: [{ kind: "hosted", key: "h", object, version: 7 }] }], () => undefined);
        expect(leaf).toMatchObject({ segment: "fx-char", key: "h", role: "hosted", url: "", world: [1, 0, 0, 1, 3, 4], tags: { fx: "b" }, object });
        expect([...urlsOf([{ kind: "hosted", key: "h", object, version: 1 }])]).toEqual([]);
    });

    it("marks a plate that waits for its texture's size, and lists each drawn url once", () => {
        expect(flatten("bg", [plate({ fit: "cover" })], () => undefined)[0].pending).toBe(true);
        expect(flatten("bg", [plate({ fit: "cover" })], () => ({ w: 100, h: 50 }))[0].pending).toBeUndefined();
        expect([...urlsOf([...tree, body(), body({ key: "c", face: null, faceUrl: "/g.png" })])]).toEqual(["/p.png", "/b.png", "/f.png"]);
    });
});

describe("the scene graph", () => {
    it("draws contributions by order, then by arrival, and drops one when it unregisters", () => {
        const g = new SceneGraph();
        const at = (key: string) => () => ({ nodes: [plate({ key })] });
        g.add("bg", 2, at("c"));
        const drop = g.add("bg", 1, at("b"));
        g.add("bg", 1, at("b2"));
        g.add("bg", 0, at("a"));
        expect(g.build("bg", 0).nodes.map((n) => n.key)).toEqual(["a", "b", "b2", "c"]);
        drop();
        expect(g.build("bg", 0).nodes.map((n) => n.key)).toEqual(["a", "b2", "c"]);
        expect(g.contributors("char")).toBe(0);
    });

    it("pulls each layer at the moment asked, and says when a value still moves", () => {
        const g = new SceneGraph();
        g.add("char", 0, (now) => ({ nodes: [plate({ alpha: now / 10 })], live: now < 10 }));
        expect(g.build("char", 5)).toMatchObject({ live: true, nodes: [{ alpha: 0.5 }] });
        expect(g.build("char", 10).live).toBe(false);
        expect(g.snapshot(5).map((l) => [l.segment, l.byte])).toEqual([["char", 128]]);
    });

    it("tells its listeners about every change once, and nothing for a repeated size, shake, scale or colour", () => {
        const g = new SceneGraph();
        const heard = vi.fn();
        const off = g.onChange(heard);
        const remove = g.add("bg", 0, () => ({ nodes: [] }));
        const box = document.createElement("div");
        const detach = g.attach(box);
        g.noteSize("/p.png", 4, 2);
        g.noteSize("/p.png", 4, 2);
        g.setShake(1, 2);
        g.setShake(1, 2);
        g.setDeviceScale(2, 1);
        g.setDeviceScale(2, 1);
        g.setColour(0.5, 0);
        g.setColour(0.5, 0);
        expect(heard).toHaveBeenCalledTimes(6);
        expect([g.sizeOf("/p.png"), g.sizeVersion, g.shake, g.output(), g.deviceScale, g.cssScale]).toEqual([{ w: 4, h: 2 }, 1, [1, 2], box, 2, 1]);
        detach();
        remove();
        expect(g.output()).toBeUndefined();
        off();
        expect(g.listening()).toBe(0);
    });

    it("holds the camera colour as the client's material does: a value moves it only past 1e-5, and the effect is off while both values are zero", () => {
        const g = new SceneGraph();
        expect(g.colour()).toBeNull();
        g.setColour(0, 0);
        expect(g.colour()).toBeNull();
        g.setColour(0.5, 0);
        expect(g.colour()).toEqual({ amount: 0.5, inverse: 0 });
        const heard = vi.fn();
        g.onChange(heard);
        g.setColour(0.500004, 0);
        expect([g.colour(), heard.mock.calls.length]).toEqual([{ amount: 0.5, inverse: 0 }, 0]);
        g.setColour(0.50002, 0);
        expect([g.colour(), heard.mock.calls.length]).toEqual([{ amount: Math.fround(0.50002), inverse: 0 }, 1]);
        g.setColour(0.000004, 0);
        expect(g.colour()).toEqual({ amount: Math.fround(0.000004), inverse: 0 });
        g.setColour(0, 0);
        expect(g.colour()).toBeNull();
        g.setColour(0, 1);
        expect(g.colour()).toEqual({ amount: Math.fround(0.000004), inverse: 1 });
        // The material starts at -1, so even a first value within 1e-5 of 0 is taken.
        const fresh = new SceneGraph();
        fresh.setColour(0.000004, 0);
        expect(fresh.colour()).toEqual({ amount: Math.fround(0.000004), inverse: 0 });
    });

    it("is found from any element of its stage, and forgotten when the stage lets it go", () => {
        const stage = document.createElement("section");
        const box = document.createElement("div");
        box.dataset.storyCanvas = "";
        const inner = document.createElement("canvas");
        box.append(inner);
        stage.append(box);
        const g = new SceneGraph();
        const off = registerSceneGraph(box, g);
        expect([sceneOf(stage), sceneOf(inner), sceneOf(box)]).toEqual([g, g, g]);
        off();
        expect(sceneOf(inner)).toBeNull();
        expect(sceneOf(null)).toBeNull();
    });
});

describe("the segments", () => {
    it("orders the segments as the client sorts the scene camera: panel_avg layers, the shown item and the cut-ins, effect bands and CG item canvases interleaved, and shakes only panel_avg", () => {
        expect(SCENE_SEGMENTS.slice(0, 14)).toEqual(["bg", "bgover", "fx-char", "char", "charover", "fx-cg", "image", "fx-item", "item", "cgover", "fx-low", "cg-0", "fx-l0", "cutin"]);
        expect(SCENE_SEGMENTS.slice(14)).toEqual(["cg-1", "fx-l1", "cg-2", "fx-l2", "cg-3", "fx-l3", "cg-4", "fx-l4", "cg-5", "fx-l5", "cg-6", "fx-top"]);
        expect(SCENE_SEGMENTS.filter((s) => SHAKEN_SEGMENTS.has(s))).toEqual(["bg", "bgover", "char", "charover", "image", "item", "cgover", "cutin"]);
    });

    it("lists a fill with its colours and byte, and a clipped group's rect, met with the clips above it, on every leaf under it", () => {
        const nodes: SceneNode[] = [
            {
                kind: "group",
                key: "outer",
                matrix: translate(100, 50),
                clip: { x: 0, y: 0, w: 200, h: 100 },
                group: 0.5,
                children: [
                    { kind: "fill", key: "back", rect: { x: 0, y: 0, w: 300, h: 300 }, rgb: [59, 64, 73], to: [18, 20, 24], alpha: 1 },
                    { kind: "group", key: "inner", matrix: scale(2), clip: { x: 50, y: 10, w: 100, h: 100 }, children: [plate()] },
                ],
            },
        ];
        const [fill, leaf] = flatten("cutin", nodes, () => undefined, [3, 4]);
        expect([fill.role, fill.tint, fill.to, fill.byte, fill.clip]).toEqual(["fill", [59, 64, 73], [18, 20, 24], leafByte(1, 0.5), { x: 103, y: 54, w: 200, h: 100 }]);
        expect(leaf.clip).toEqual({ x: 203, y: 74, w: 100, h: 80 });
        expect(flatten("cg-1", [plate()], () => undefined)[0].clip).toBeUndefined();
    });
});

describe("the scene's frame clock and context", () => {
    it("runs each requested callback once at the next frame with its time, drops a cancelled one, and asks its listeners for that frame", () => {
        const g = new SceneGraph();
        const heard = vi.fn();
        g.onChange(heard);
        const ran: Array<[string, number]> = [];
        const a = g.requestFrame((now) => ran.push(["a", now]));
        const b = g.requestFrame((now) => ran.push(["b", now]));
        expect([a === b, g.framesWanted(), heard.mock.calls.length]).toEqual([false, 2, 2]);
        g.cancelFrame(b);
        g.runFrame(16);
        g.runFrame(32);
        expect(ran).toEqual([["a", 16]]);
        g.requestFrame((now) => {
            ran.push(["again", now]);
            g.requestFrame((later) => ran.push(["next", later]));
        });
        g.runFrame(48);
        expect([ran.slice(1), g.framesWanted()]).toEqual([[["again", 48]], 1]);
        g.runFrame(64);
        expect(ran.at(-1)).toEqual(["next", 64]);
    });

    it("tells every owner on it that the context went and came back, until an owner leaves", () => {
        const g = new SceneGraph();
        const seen: string[] = [];
        const off = g.onContext({ lost: () => seen.push("a lost"), restored: () => seen.push("a back") });
        g.onContext({ lost: () => seen.push("b lost"), restored: () => seen.push("b back") });
        g.contextLost();
        g.contextRestored();
        off();
        g.contextLost();
        expect(seen).toEqual(["a lost", "b lost", "a back", "b back", "b lost"]);
    });
});

describe("CSS timing functions as curves", () => {
    it("linear, the reader's sampled linear(), keywords and cubic-bezier", () => {
        expect(cssEase("linear")(0.3)).toBe(0.3);
        const stops = cssEase("linear(0, 0.5, 1)");
        expect([stops(0), stops(0.25), stops(0.5), stops(1), stops(2)]).toEqual([0, 0.25, 0.5, 1, 1]);
        const smooth = cssEase("cubic-bezier(0.333, 0, 0.667, 1)");
        expect(smooth(0.5)).toBeCloseTo(0.5, 6);
        expect(smooth(0.25)).toBeLessThan(0.25);
        expect([cssEase(undefined)(0), cssEase("ease")(1), cssEase("ease-out")(0.5) > 0.5]).toEqual([0, 1, true]);
        expect(cssEase("steps(4)")(0.3)).toBe(0.3);
    });
});

describe("a value eased like a CSS transition", () => {
    it("starts each new target from where it stands, snaps with no duration, and rests at its target", () => {
        const e = new Eased(0);
        e.set(10, 1, (u) => u, 1000);
        expect(e.at(1500)).toBe(5);
        expect(e.moving(1500)).toBe(true);
        e.set(0, 1, (u) => u, 1500);
        expect(e.at(1500)).toBe(5);
        expect(e.at(2000)).toBe(2.5);
        expect(e.at(3000)).toBe(0);
        expect(e.moving(3000)).toBe(false);
        e.set(7, 0, (u) => u, 3000);
        expect([e.at(3000), e.target]).toEqual([7, 7]);
        e.set(7, 5, (u) => u, 4000);
        expect(e.at(4000)).toBe(7);
    });
});

describe("the camera effects the graph holds", () => {
    it("the Chaos material takes an amount only past 1e-5, a changed preset at once, and Chaos is off on null; it keeps redrawing while it stands", () => {
        const g = new SceneGraph();
        const heard = vi.fn();
        g.onChange(heard);
        expect([g.chaos(), g.fxLive()]).toEqual([null, false]);
        g.setChaos({ from: "chaos_none", to: "chaos_normal", amount: 0.5 });
        expect(g.chaos()).toEqual({ from: "chaos_none", to: "chaos_normal", amount: 0.5, still: false });
        expect(g.fxLive()).toBe(true);
        const calls = heard.mock.calls.length;
        g.setChaos({ from: "chaos_none", to: "chaos_normal", amount: 0.500004 });
        expect(g.chaos()?.amount).toBe(0.5);
        expect(heard.mock.calls.length).toBe(calls);
        g.setChaos({ from: "chaos_none", to: "chaos_normal", amount: 0.50002 });
        expect(g.chaos()?.amount).toBe(Math.fround(0.50002));
        g.setChaos({ from: "chaos_none", to: "chaos_hard", amount: 0.50002 });
        expect(g.chaos()?.to).toBe("chaos_hard");
        g.setChaos({ from: "chaos_none", to: "chaos_hard", amount: 0.50002, still: true });
        expect(g.chaos()?.still).toBe(true);
        g.setChaos(null);
        expect([g.chaos(), g.fxLive()]).toEqual([null, false]);
        const after = heard.mock.calls.length;
        g.setChaos(null);
        expect(heard.mock.calls.length).toBe(after);
        g.setChaos({ from: "chaos_none", to: "chaos_normal", amount: 0.50003 });
        expect(g.chaos()?.amount).toBe(Math.fround(0.50002));
    });

    it("the post blur settings are copied, equal ones are no change, and none is null", () => {
        const g = new SceneGraph();
        const heard = vi.fn();
        g.onChange(heard);
        const p = { mix: 1, spread: 0.5, rest: 0.25, down: 4 as const, iterations: 4 as const };
        g.setPostBlur(p);
        expect(g.postBlur()).toEqual(p);
        expect(g.postBlur()).not.toBe(p);
        g.setPostBlur({ ...p });
        expect(heard).toHaveBeenCalledTimes(1);
        g.setPostBlur({ ...p, down: 2 });
        expect(heard).toHaveBeenCalledTimes(2);
        g.setPostBlur(null);
        expect(g.postBlur()).toBeNull();
        g.setPostBlur(null);
        expect(heard).toHaveBeenCalledTimes(3);
    });
});
