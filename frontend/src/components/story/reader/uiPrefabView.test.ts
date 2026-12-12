import { afterEach, describe, expect, it, vi } from "vitest";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { fxCounters } = await import("./effectStage");
const { storyNeedCounters } = await import("./storyNeeds");
const { holderMatrix, UiPrefabView } = await import("./uiPrefabView");
const { apply, SceneGraph } = await import("./sceneGraph");

afterEach(() => vi.unstubAllGlobals());

const node = (extra: Record<string, unknown>) => ({ name: "n", parent: null, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [100, 100], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra });
const DOC = {
    version: 1,
    name: "kv",
    reference: [1280, 720],
    textures: [],
    nodes: [node({ name: "root", pivot: [0.25, 0.5], sizeDelta: [1280, 720] }), node({ name: "a", parent: 0, graphic: { kind: "image", enabled: true, color: [1, 1, 1, 1], maskable: true, material: null } })],
    clips: [],
    entries: [],
    unhonoured: {},
};

describe("UiPrefabView.load", () => {
    it("draws nothing for a prefab the export holds whole, and counts it by name", async () => {
        const doc = { ...DOC, nodes: [], held: "uiPrefabSubset" };
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(doc)));
        const was = storyNeedCounters.byNeed.uiPrefabSubset ?? 0;
        const contexts = fxCounters.contexts;
        const graph = new SceneGraph();
        const view = new UiPrefabView({ graph, segment: "bgover", order: 1, key: "kv" }, () => ({ clip: null, t: 0 }));
        expect(await view.load("/kv/kv[ui].json")).toBe(false);
        expect(storyNeedCounters.byNeed.uiPrefabSubset).toBe(was + 1);
        expect(view.doc).toBeNull();
        expect([graph.contributors("bgover"), graph.framesWanted()]).toEqual([0, 0]);
        expect(fxCounters.contexts).toBe(contexts);
        view.destroy();
    });

    it("draws a loaded prefab as a hosted node of its slot's segment, posed on the scene's frame clock at the holder's place, with no context of its own; destroy lets everything go", async () => {
        vi.stubGlobal("fetch", async () => new Response(JSON.stringify(DOC)));
        const graph = new SceneGraph();
        const contexts = fxCounters.contexts;
        const place = { pos: [-200, 80, 0], scale: [1.2, 0.9, 1] };
        const view = new UiPrefabView({ graph, segment: "charover", order: 1.5, key: "kv:k" }, () => ({ clip: null, t: 0, place }));
        expect(await view.load("/kv/kv[ui].json")).toBe(true);
        const [leaf] = graph.snapshot(0);
        expect([leaf.segment, leaf.role, leaf.key]).toEqual(["charover", "hosted", "kv:k"]);
        const holder = leaf.object as import("pixi.js").Container;
        holder.transform.updateLocalTransform();
        const m = holder.transform.localTransform;
        expect([m.a, m.d, m.tx, m.ty]).toEqual(holderMatrix(place as never, [0.25, 0.5]).filter((_, i) => i === 0 || i === 3 || i === 4 || i === 5));
        expect(holder.children).toHaveLength(1);
        expect(graph.framesWanted()).toBe(1);
        const before = graph.build("charover", 0).nodes[0];
        graph.runFrame(16);
        expect(graph.build("charover", 0).nodes[0]).not.toEqual(before);
        expect(fxCounters.contexts).toBe(contexts);
        view.destroy();
        expect([graph.contributors("charover"), graph.framesWanted(), holder.destroyed]).toEqual([0, 0, true]);
        graph.contextRestored();
        expect(graph.framesWanted()).toBe(0);
    });
});

describe("the holder's place", () => {
    it("puts the holder's rect at the root's place, y up from the stage centre, scaled about the root's pivot", () => {
        const m = holderMatrix({ pos: [-200, 80, 0], scale: [1.2, 0.9, 1] }, [0.5, 0.5]);
        expect(apply(m, 640, 360)).toEqual([-200 + 640, -80 + 360]);
        expect(apply(m, 0, 0)).toEqual([-200 + 640 - 1.2 * 640, -80 + 360 - 0.9 * 360]);
        expect(apply(holderMatrix({ pos: [0, 0, 0], scale: [2, 2, 1] }, [0, 1]), 0, 0)).toEqual([0, 0]);
    });
});
