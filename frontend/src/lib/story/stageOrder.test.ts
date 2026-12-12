import { describe, expect, it } from "vitest";
import { drawBefore } from "#/components/story/reader/lawNeeds";
import { CG_ITEM_CANVAS, canvasOrder, cgBand, clientOrder, type EdgeScene, EFFECT_CANVAS, edgeRoom, effectOrders, orderBand, orderEdge, orderRanks, SCENE_CANVAS, SLOT_CANVAS } from "./bgeffect";
import rows from "./stageOrder.fixture.json";

const fx = (layer: number) => ({ layer });
const display = (slot: keyof typeof SLOT_CANVAS, layer: number) => ({ layer, slot });

describe("the stage's sorting orders against the client's own routines", () => {
    it("the canvas table is the scene's: every id, name and serialized order, and no other", () => {
        expect(Object.fromEntries(rows.canvases.map((c) => [c.id, [c.name, c.serialized]]))).toEqual(SCENE_CANVAS);
        expect(rows.canvases).toHaveLength(14);
        expect([EFFECT_CANVAS, CG_ITEM_CANVAS, SLOT_CANVAS.bgover, SLOT_CANVAS.charover, SLOT_CANVAS.cgover].map((id) => SCENE_CANVAS[id][0])).toEqual(["EffectCanvas", "CgItemCanvas", "panel_bgoverlay", "panel_charoverlay", "panel_cgoverlay"]);
    });

    it("CalculateOrderOffset: 35 (canvas, layer) rows", () => {
        expect(rows.offsets).toHaveLength(35);
        for (const r of rows.offsets) expect(canvasOrder(r.id, r.layer), `canvas ${r.id} layer ${r.layer}`).toBe(r.order);
    });

    it("a CG item's slot canvas takes the CG item canvas's order for its layer and overrides sorting", () => {
        expect(rows.cg.map((r) => r.layer)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
        for (const r of rows.cg) expect([canvasOrder(CG_ITEM_CANVAS, r.layer), r.overrideSorting], `layer ${r.layer}`).toEqual([r.order, 1]);
    });

    it("_GetCanvas: slots 1, 2 and 3 are the three overlay canvases and every other slot has none", () => {
        const byNumber = [undefined, SLOT_CANVAS.bgover, SLOT_CANVAS.charover, SLOT_CANVAS.cgover];
        for (const r of rows.slots) expect(byNumber[r.slot] ?? 0, `slot ${r.slot}`).toBe(r.canvas);
        expect(rows.slots.filter((r) => r.canvas !== 0)).toHaveLength(3);
    });

    it("ShrinkSortingOrders: a renderer's order is the layer's base plus its rank among the prefab's distinct orders", () => {
        let compared = 0;
        for (const r of rows.shrink) {
            const rank = orderRanks(r.orders);
            r.orders.forEach((o, i) => {
                expect(rank(o)).toBe(r.ranks[i]);
                compared += 1;
            });
            const distinct = [...new Set(r.ranks)].sort((a, b) => a - b);
            for (const layer of [-1, 0, 1, 2, 5, 6, 13]) expect(effectOrders(fx(layer), r.orders)).toEqual(distinct.map((k) => 181 + 10 * (layer - 1) + k));
            for (const [slot, base] of [
                ["bgover", 10],
                ["charover", 70],
                ["cgover", 131],
            ] as const)
                for (const layer of [1, 2, 5]) expect(effectOrders(display(slot, layer), r.orders)).toEqual(distinct.map((k) => base + 10 * (layer - 1) + k));
        }
        expect(compared).toBe(rows.shrink.reduce((n, r) => n + r.orders.length, 0));
        expect(compared).toBeGreaterThan(1000);
    });

    it("a rank counts the renderers the export leaves out: the prefab's whole list of orders decides it", () => {
        expect(effectOrders(fx(1), [1, 2, 4], [0, 1, 2, 3, 4])).toEqual([182, 183, 185]);
        expect(effectOrders(fx(1), [1, 2, 4])).toEqual([181, 182, 183]);
        expect(effectOrders(fx(1), [7, 1], [1])).toEqual([181, 182]);
        expect(effectOrders({ layer: 0, image: null, imgLayer: 2 }, [3, 0, 3], [0, 1, 3])).toEqual([20, 23]);
        expect(orderRanks([5, 5, -1, 9])(9)).toBe(2);
    });

    it("the engine's transparent sort: the lower sorting order first, then the lower render queue", () => {
        let classes = 0;
        for (const r of rows.drawn) {
            const sorted = r.members.map(([sort, queue]) => ({ sort, queue })).sort(drawBefore);
            const seen: number[][] = [];
            for (const m of sorted) if (!seen.some(([s, q]) => s === m.sort && q === m.queue)) seen.push([m.sort, m.queue]);
            expect(seen).toEqual(r.drawn);
            classes += seen.length;
        }
        expect(rows.drawn).toHaveLength(180);
        expect(classes).toBeGreaterThan(500);
        expect(drawBefore({ sort: 3, queue: 3000 }, { sort: 3, queue: 3000 })).toBe(0);
        expect(Math.sign(drawBefore({ sort: 2, queue: 4000 }, { sort: 3, queue: 2000 }))).toBe(-1);
        expect(Math.sign(drawBefore({ sort: 3, queue: 3001 }, { sort: 3, queue: 3000 }))).toBe(1);
    });
});

describe("every band of the stage in one table", () => {
    // What is drawn, the canvas it sorts on, its layer, and the order the reader places it by.
    const TABLE: Array<[what: string, canvas: number, layer: number, order: number]> = [
        ["background", 3, 1, 1],
        ["wide background", 4, 1, 2],
        ["[avgdisplay] bgover layer 1", 5, 1, 10],
        ["[avgdisplay] bgover layer 5", 5, 5, 50],
        ["characters", 6, 1, 61],
        ["[avgdisplay] charover layer 1", 7, 1, 70],
        ["[avgdisplay] charover layer 5", 7, 5, 110],
        ["image", 8, 1, 121],
        ["shown item", 9, 1, 130],
        ["[avgdisplay] cgover layer 1 (key visuals with no layer)", 12, 1, 131],
        ["[bgeffect] with no layer (-1)", 13, -1, 161],
        ["CG item layer 0", 11, 0, 170],
        ["[avgdisplay] cgover layer 5", 12, 5, 171],
        ["[effect] with no layer (0)", 13, 0, 171],
        ["cut-ins", 10, 1, 180],
        ["CG item layer 1", 11, 1, 180],
        ["effect layer 1", 13, 1, 181],
        ["CG item layer 2", 11, 2, 190],
        ["effect layer 2", 13, 2, 191],
        ["CG item layer 3", 11, 3, 200],
        ["effect layer 3", 13, 3, 201],
        ["CG item layer 4", 11, 4, 210],
        ["effect layer 4", 13, 4, 211],
        ["CG item layer 5", 11, 5, 220],
        ["effect layer 5", 13, 5, 221],
        ["CG item layer 6", 11, 6, 230],
        ["effect layer 6", 13, 6, 231],
        ["effect layer 13", 13, 13, 301],
        ["cover", 14, 1, 352],
        ["video", 15, 1, 353],
    ];

    it("each row's order is its canvas's serialized order plus 10 a layer, ascending down the table", () => {
        for (const [what, canvas, layer, order] of TABLE) expect(canvasOrder(canvas, layer), what).toBe(order);
        expect(TABLE.map((r) => r[3])).toEqual([...TABLE.map((r) => r[3])].sort((a, b) => a - b));
        expect(new Set(TABLE.map((r) => r[1]))).toEqual(
            new Set(
                Object.keys(SCENE_CANVAS)
                    .map(Number)
                    .filter((id) => id !== 1),
            ),
        );
    });

    it("an effect's base order is its row's, and a display's effect sorts on its slot's canvas", () => {
        for (const [what, canvas, layer, order] of TABLE) {
            if (canvas === EFFECT_CANVAS) expect(clientOrder(fx(layer)), what).toBe(order);
            for (const slot of ["bgover", "charover", "cgover"] as const) if (canvas === SLOT_CANVAS[slot]) expect(clientOrder(display(slot, layer)), what).toBe(order);
        }
        expect(clientOrder(fx(1), 4)).toBe(185);
        expect(clientOrder(display("cgover", 2), 3)).toBe(144);
        expect(clientOrder({ layer: 9, image: null, imgLayer: 2, slot: "cgover" }, 3)).toBe(23);
    });

    it("each scene effect's band lies between the canvases around its order", () => {
        expect([-1, 0, 1, 2, 3, 4, 5, 6, 13].map((layer) => orderBand(clientOrder(fx(layer))))).toEqual(["low", "l0", "l1", "l2", "l3", "l4", "l5", "top", "top"]);
        expect([60, 61, 120, 121, 130, 131, 170, 171, 180, 181, 190, 191, 230, 231].map(orderBand)).toEqual(["char", "cg", "cg", "item", "item", "low", "low", "l0", "l0", "l1", "l1", "l2", "l5", "top"]);
        expect([-3, 0, 0.9, 1, 2.7, 5, 6, 7, 40].map(cgBand)).toEqual([0, 0, 0, 1, 2, 5, 6, 6, 6]);
    });

    it("what the stage draws over and under an effect's band at a moment, by the client's orders", () => {
        const quiet: EdgeScene = { cg: [], effects: [], cutins: 0, interludes: 0, slotContent: [] };
        const room = (e: Parameters<typeof edgeRoom>[0], over: Partial<EdgeScene> = {}) => {
            const r = edgeRoom(e, { ...quiet, ...over });
            return [r.floor, r.ceiling, r.ceilingCanvas];
        };
        const INF = Number.POSITIVE_INFINITY;
        expect(room(fx(1))).toEqual([130, INF, true]); // over the character, image and shown item panels
        expect(room(fx(1), { cg: [2] })).toEqual([130, 190, true]);
        expect(room(fx(1), { cg: [3, 2, 1, 0] })).toEqual([180, 190, true]);
        expect(room(fx(1), { cg: [9] })).toEqual([130, 260, true]); // the stage groups layers past 6 with 6, at layer 9's order
        expect(room(fx(1), { effects: [fx(1), fx(0), fx(2)] })).toEqual([130, 191, false]); // the same band interleaves; a lower one is drawn under
        expect(room(fx(1), { effects: [fx(2)], cg: [2] })).toEqual([130, 190, true]);
        expect(room(fx(1), { effects: [{ layer: 2 }, { layer: 1, image: "x.png", imgLayer: 30 }], cg: [3] })).toEqual([130, 191, false]);
        expect(room(fx(1), { cutins: 2, interludes: 1 })).toEqual([180, INF, true]); // both are under its band, and the cut-in canvas is on the order under its own
        expect(room(fx(0), { cutins: 1 })).toEqual([130, 180, true]);
        expect(room(fx(0), { cutins: 1, cg: [1] })).toEqual([130, 180, true]);
        expect(room(fx(0), { interludes: 1, cg: [1] })).toEqual([130, Number.NEGATIVE_INFINITY, false]);
        expect(room(fx(-1), { cg: [0] })).toEqual([130, 170, true]);
        expect(room(fx(-1), { effects: [fx(0)] })).toEqual([130, 171, false]);
        expect(room(fx(6), { cg: [7], effects: [fx(1)], cutins: 1 })).toEqual([240, INF, true]);
        expect(room(display("bgover", 2))).toEqual([Number.NEGATIVE_INFINITY, 61, true]); // under the character panel
        expect(
            room(display("bgover", 2), {
                slotContent: [
                    { slot: "bgover", layer: 2 },
                    { slot: "bgover", layer: 1 },
                    { slot: "charover", layer: 1 },
                ],
            }),
        ).toEqual([20, 61, true]);
        expect(room(display("charover", 1), { slotContent: [{ slot: "bgover", layer: 9 }], effects: [{ layer: 3, image: "x.png", imgLayer: 10 }] })).toEqual([90, 100, false]);
        expect(room(display("cgover", 1), { cg: [0], effects: [fx(-1)] })).toEqual([130, 161, false]);
        expect(room(display("cgover", 1), { cg: [-1], cutins: 1 })).toEqual([130, 160, true]);
    });

    it("a member is held where its order meets a canvas the band is drawn across", () => {
        expect([0, 1, 8, 9, 10, 16].map((rank) => orderEdge(fx(1), rank))).toEqual([false, false, false, true, true, true]);
        expect([-1, 0, 5].map((layer) => orderEdge(fx(layer), 9))).toEqual([true, true, true]);
        expect([6, 13].map((layer) => orderEdge(fx(layer), 16))).toEqual([false, false]);
        expect([0, 1, 9, 10, 11].map((rank) => orderEdge(display("bgover", 1), rank))).toEqual([true, false, false, true, true]);
        expect(orderEdge({ layer: 1, image: null }, 12)).toBe(false);
        for (const layer of [-1, 0, 1, 2, 3, 4, 5]) {
            const next = canvasOrder(CG_ITEM_CANVAS, layer + 1);
            expect([clientOrder(fx(layer), 8) < next, clientOrder(fx(layer), 9) === next]).toEqual([true, true]);
        }
        for (const slot of ["bgover", "charover", "cgover"] as const) {
            expect(clientOrder(display(slot, 2), 0)).toBe(canvasOrder(SLOT_CANVAS[slot], 2));
            expect(clientOrder(display(slot, 2), 10)).toBe(canvasOrder(SLOT_CANVAS[slot], 3));
        }
    });
});
