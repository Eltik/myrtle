import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listedFeatures, needsCensus, orderCensus, RUNTIME } from "../../../../scripts/particle-export-census";
import census from "./storyNeeds.census.json";

HTMLCanvasElement.prototype.getContext = (() => ({ fillStyle: "", fillRect: () => {} })) as unknown as HTMLCanvasElement["getContext"];
const { runtimeStoryFeatures } = await import("./storyNeeds");

const HELD: Record<string, number> = {};
const REGENERATE = "storyNeeds.census.json is generated from the export: bun scripts/particle-export-census.ts <export dir>";

describe("the story export's needs against the runtime's STORY_FEATURES", () => {
    it("holds exactly the needs the runtime does not list, by system count", () => {
        const listed = runtimeStoryFeatures();
        const held = Object.fromEntries(
            Object.entries(census.needs)
                .filter(([need]) => !listed.has(need))
                .map(([need, c]) => [need, c.systems]),
        );
        expect(held, REGENERATE).toEqual(HELD);
    });

    it("carries no UI head held for its program: AdvanceUnityBlend, the last one, draws through the prefab's port", () => {
        expect(Object.keys(census.needs)).not.toContain("uiHeadProgram");
        expect(JSON.stringify(census.held)).not.toContain("uiHeadProgram");
    });

    it("draws the three GrabPass systems the stage ports (the two programs: sound_wave_01's two and chen_jianqi's GrabPassOnce) and holds none for its blend or its program", () => {
        expect(census.needs.grabPass).toEqual({ systems: 3, effects: 2 });
        expect(Object.keys(census.needs)).not.toContain("grabPassHeld");
        expect(Object.keys(census.needs)).not.toContain("blendFactors");
    });

    it("holds by name one mesh, one renderer with no material and one UI prefab, and no UI node: the L2D GrabPass draws on the once fragment with its own grab per draw", () => {
        expect(census.held.meshes).toEqual({ blendFactors: 1 });
        expect(census.held.renderers).toEqual({ meshMaterial: 1 });
        expect(census.held.uiPrefabs).toEqual({ uiPrefabSubset: 1 });
        expect(census.held.uiNodes).toEqual({});
    });

    it("keeps no system on the old birth count: the spell stickers' three World canvas systems count on the law (their show runs in the Update step, so the first canvas pass sees the clip's first sample), and the fire dust sorts by its law bodies' world z", () => {
        expect(Object.keys(census.needs)).not.toContain("emitCount");
        expect(Object.keys(census.needs)).not.toContain("uiDepthModule");
        expect(census.needs.uiWorldDepth).toEqual({ systems: 1, effects: 1 });
    });

    it("holds no prefab for its controller: every one the export carries is one the reader's state machine follows", () => {
        expect(census.held.animators).toEqual({});
        expect(census.held.clocks).toEqual({});
    });

    it("carries the step's percent on every system, the stretch unit on every stretched one, and a mesh's own axes on fifteen", () => {
        const systems = Math.max(...Object.values(census.needs).map((c) => c.systems));
        expect(census.needs.stepAge.systems).toBe(systems);
        expect(census.needs.stretchEst.systems).toBe(census.needs.stretchHead.systems);
        expect(census.needs.sizeAxesMesh.systems).toBe(15);
        expect(Object.keys(census.needs)).not.toContain("forceJitter");
    });

    it("draws every need the runtime lists", () => {
        const listed = runtimeStoryFeatures();
        for (const need of [
            "stepAge",
            "grabPass",
            "stretchEst",
            "sizeAxesMesh",
            "arrayOrder",
            "uiLane",
            "uiColorPair",
            "uiSheetCell",
            "uiHeadBlend",
            "exactST",
            "curveKeys",
            "sizeAxes",
            "volAxes",
            "forceCurve",
            "ramTrail",
            "hdrTint",
            "dissolveXY",
            "trailOutlive",
            "trailUnitWidth",
            "trailColor",
            "trailSegmentUV",
            "vertexAlphaDissolve",
            "straightSample",
            "ramMeshColor",
            "customPayload",
            "meshChoice",
            "uv2Stream",
            "uvRotation",
            "storyPrewarm",
            "disturbV",
            "alignScale",
            "customData",
            "flipUV",
            "sheetRandom",
            "spawn3",
            "stretchHead",
            "turnAxis",
            "wrapV",
            "depth",
            "stretchRam",
            "velocityDrag",
            "velocityAlign",
            "frameTurned",
            "noiseKinds",
            "emitDraws",
            "shapeMesh",
            "flipRotation",
            "shapeMeshColor",
            "spawnArc",
            "mainSTTrack",
            "localSpun",
            "prewarmLife",
            "prewarmCoarse",
            "subEmitter",
            "trailSizeLifetime",
            "colorTwoGradients",
            "startColorRandom",
            "particleTrack",
            "sortDistance",
            "coneShapeScale",
            "uvScroll",
            "culling",
        ]) {
            expect(listed.has(need), need).toBe(true);
            expect(census.needs[need as keyof typeof census.needs]?.systems ?? 0, need).toBeGreaterThan(0);
        }
    });
});

describe("the census of needs", () => {
    it("counts a hold only the reader's own rule shows beside the export's, once a system and once an effect", () => {
        const root = mkdtempSync(join(tmpdir(), "needs-census-"));
        try {
            const put = (stem: string, systems: unknown[]) => {
                mkdirSync(join(root, "spine/avg", stem), { recursive: true });
                writeFileSync(join(root, "spine/avg", stem, `${stem}[particles].json`), JSON.stringify({ systems }));
            };
            put("a", [
                { renderMode: "mesh", cull: 1, storyNeeds: ["stepAge", "stepAge"] },
                { renderMode: "billboard", cull: 2, storyNeeds: ["stepAge"] },
                { renderMode: "mesh", cull: 2 },
            ]);
            put("b", [{ renderMode: "billboard", storyNeeds: ["cullFace", "depth"] }]);
            expect(needsCensus(root)).toEqual({ cullFace: { systems: 3, effects: 2 }, depth: { systems: 1, effects: 1 }, stepAge: { systems: 2, effects: 1 } });
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("reads the runtime's feature list from its source as the runtime itself gives it", () => {
        const listed = listedFeatures(readFileSync(RUNTIME, "utf8"));
        expect([...listed].sort()).toEqual([...runtimeStoryFeatures()].sort());
        expect(listed.size).toBeGreaterThan(40);
        expect(listedFeatures('export const OTHER = ["a"];').size).toBe(0);
    });

    it("counts the order rules among the effect prefabs: members held for a missing entry rank whatever the cue, those drawn beside another by entry, by depth or with the depth unsettled and why, the groups where an entry pair gives way to a depth, and the members a display or a scene layer draws only while nothing sits on or across their order, with those on a canvas's own order a depth settles", () => {
        const root = mkdtempSync(join(tmpdir(), "order-census-"));
        try {
            const put = (dir: string, stem: string, doc: unknown) => {
                mkdirSync(join(root, "spine/avg", dir, stem), { recursive: true });
                writeFileSync(join(root, "spine/avg", dir, stem, `${stem}[particles].json`), JSON.stringify(doc));
            };
            const s = (sort: number, blend = "normal", more: Record<string, unknown> = {}) => ({ renderMode: "billboard", blend, sort, storyNeeds: ["stepAge"], entry: 1, ...more });
            put("effects/background", "a", {
                effect: { orders: [0, 1, 2] },
                systems: [s(1), s(1), s(1, "additive"), s(2)],
                anim: {
                    meshes: [
                        { sort: 2, blend: [5, 10], entry: 5 },
                        { sort: 0, blend: [1, 1] },
                    ],
                },
            });
            put("effects/fx", "b", { effect: { orders: [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, systems: [s(8), s(9), s(-1, "additive")] });
            put("effects/fx", "c", { effect: {}, systems: [s(4)] });
            put("effects/fx", "e", {
                effect: { orders: [0, 1, 2, 3] },
                systems: [s(1, "normal", { renderQueue: 2450 }), s(2, "additive", { blendOps: [5, 1] }), s(3, "additive", { blendOps: [5, 10], renderQueue: 3100 }), s(3, "normal", { blendOps: [2, 1] })],
                anim: { meshes: [{ sort: 1, blend: [5, 10], queue: 2000 }] },
            });
            put("animatedkv/x", "d", { systems: [s(1), s(1)] });
            const p = (sort: number, node: number, more: Record<string, unknown> = {}) => s(sort, "normal", { simulationSpace: "local", shape: { type: "none" }, startSpeed: { mode: "const", v: 0 }, shapeReach: "point", sortingFudge: 0, cue: { pos3: [0, 0, 0] }, entry: 1, node, ...more });
            put("effects/fx", "f", {
                effect: { orders: [1, 2, 3, 4] },
                systems: [p(1, 2), p(1, 2), p(2, 2), p(2, 2, { entry: undefined }), p(3, 1), p(3, 1), p(4, 2), p(4, 2, { renderMode: "none" })],
                anim: { nodes: [{ parent: null }, { parent: 0 }, { parent: null }], clips: [{ tracks: [{ node: 0, prop: "pos" }] }], meshes: [] }, // systems that stay at their origin: two on one depth, two with a rank missing, two under a moved node, one beside a system that draws nothing
            });
            put("effects/fx", "g", { effect: { orders: [0, 1] }, systems: [p(1, 0), p(1, 0, { cue: { pos3: [0, 0, 300] } }), p(1, 0, { cue: { pos3: [0, 0, 300] } })] }); // one depth apart from two on another
            const at = (parent: number | null, pos: number[], rot = [0, 0, 0, 1]) => ({ parent, pos, rot, scale: [1, 1, 1] });
            put("effects/fx", "h", {
                effect: { orders: [0, 1] },
                systems: [p(1, 1), p(1, 2), p(1, 0, { node: undefined })],
                anim: { nodes: [at(null, [0, 0, 50], [Math.SQRT1_2, 0, 0, Math.SQRT1_2]), at(0, [0, 0, 0]), at(0, [0, 0, 300])], clips: [], meshes: [] }, // a root the prefab tips and sets back, as the cue leaves it level at the origin: one system on it, one far behind, one the files give only a place
            });
            const far = { cue: { pos3: [0, 0, 300] } };
            const ring = (more: Record<string, unknown> = {}) => [p(1, 0, more), s(1, "normal", { entry: 2, ...more }), p(1, 0, { ...far, entry: 3, ...more })]; // the far one is behind the near one and enters after a system with no depth
            put("effects/fx", "i", { effect: { orders: [0, 1] }, systems: [p(1, 0, { renderMode: "none" }), ...ring(), s(1, "additive", { entry: 4 }), s(2, "normal", { entry: 9 })] });
            put("effects/fx", "j", { effect: { orders: [0, 1] }, systems: [...ring({ blend: "additive" }), ...ring({ blend: "additive", renderQueue: 3100 })] }); // two rings where every member only adds
            const near = (z: number, entry: number) => p(1, 0, { cue: { pos3: [0, 0, z] }, entry });
            put("effects/fx", "k", { effect: { orders: [0, 1] }, systems: [near(-50 * 2 ** -17, 1), near(0, 2), near(50 * 2 ** -17, 3), s(2), s(1, "normal", { renderQueue: 3100 })] }); // rounded onto one depth at the reference canvas scale, the farther entering later; a system with no depth on another order, and one on another queue
            put("effects/fx", "l", { effect: { orders: [0, 1] }, systems: ring().map((x, i) => (i === 2 ? { ...x, entry: undefined } : x)) }); // a ring with a rank missing beside the member with no depth: both held, so no ring is drawn
            put("effects/fx", "m", { effect: { orders: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }, systems: [p(0, 0, { cue: { pos3: [0, 0, -300] } }), p(9, 0, far), p(9, 0, { entry: 2 }), p(0, 0, { ...far, entry: 3 }), p(0, 0, { cue: { pos3: [0, 0, -150] }, entry: 4 }), s(9, "normal", { renderQueue: 2450 })] }); // on a canvas's own order: two before its plane, one behind it, one on it, one behind a picture; one held in the opaque list
            expect(orderCensus(root, new Set(["stepAge"]))).toEqual({
                sortEntry: { systems: 4, meshes: 0, effects: 2 },
                entryOrder: { systems: 2, meshes: 0, effects: 1 },
                depthOrder: { systems: 11, meshes: 0, effects: 3 },
                depthEntry: { systems: 11, meshes: 1, effects: 4 },
                depthEntryWhy: { besideNear: { systems: 3, meshes: 0 }, besideNone: { systems: 2, meshes: 0 }, box: { systems: 0, meshes: 1 }, movedNode: { systems: 2, meshes: 0 }, space: { systems: 4, meshes: 0 } },
                cycles: { systems: 3, meshes: 0, effects: 1, groups: 1, onlyAdd: 2 },
                displayEdge: { systems: 8, meshes: 1, effects: 5 },
                sceneEdge: { systems: 4, meshes: 0, effects: 2 },
                edgeOnCanvas: { scene: { systems: 3, meshes: 0, effects: 2 }, display: { systems: 7, meshes: 1, effects: 5 }, sceneSettled: 1, displaySettled: 2 },
                opaqueQueue: { systems: 2, meshes: 1, effects: 2 },
                noOrders: 1,
                factors: { systems: 3, nameDiffers: 1, queues: { "2450": 2, "3000": 45, "3100": 5 } },
            });
            expect(Object.keys(orderCensus(root, new Set(["stepAge"])).depthEntryWhy)).toEqual(["besideNear", "besideNone", "box", "movedNode", "space"]);
            const none = { systems: 0, meshes: 0, effects: 0 };
            expect(orderCensus(root, new Set())).toMatchObject({ sortEntry: none, entryOrder: none, depthOrder: none, depthEntry: none, depthEntryWhy: {}, cycles: { ...none, groups: 0, onlyAdd: 0 } });
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it("the export's order rules: nothing held for a depth, 135 effects with a member drawn in entry order because a depth is not settled, each by what leaves it unsettled, two groups in rings, every member with an entry rank, nothing in the opaque list, and every effect prefab carries its order list", () => {
        expect(census.order, REGENERATE).toEqual({
            sortEntry: { systems: 0, meshes: 0, effects: 0 },
            entryOrder: { systems: 78, meshes: 32, effects: 29 },
            depthOrder: { systems: 73, meshes: 47, effects: 23 },
            depthEntry: { systems: 465, meshes: 120, effects: 135 },
            depthEntryWhy: {
                besideNear: { systems: 7, meshes: 21 },
                besideNone: { systems: 66, meshes: 55 },
                gravity: { systems: 10, meshes: 0 },
                movedNode: { systems: 21, meshes: 42 },
                mover: { systems: 60, meshes: 0 },
                shape: { systems: 39, meshes: 0 },
                space: { systems: 36, meshes: 0 },
                startSpeed: { systems: 210, meshes: 0 },
                subEmitter: { systems: 2, meshes: 0 },
                tipped: { systems: 1, meshes: 0 },
                trail: { systems: 13, meshes: 2 },
            },
            cycles: { systems: 8, meshes: 13, effects: 2, groups: 2, onlyAdd: 2 },
            displayEdge: { systems: 85, meshes: 12, effects: 27 },
            sceneEdge: { systems: 49, meshes: 0, effects: 5 },
            edgeOnCanvas: { scene: { systems: 12, meshes: 0, effects: 5 }, display: { systems: 48, meshes: 12, effects: 26 }, sceneSettled: 1, displaySettled: 40 },
            opaqueQueue: { systems: 0, meshes: 0, effects: 0 },
            noOrders: 0,
            factors: { systems: 1800, nameDiffers: 0, queues: { "3000": 1805, "3100": 3 } },
        });
    });
});
