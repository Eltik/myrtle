import { describe, expect, it } from "vitest";
import { type AwakeKind, awakeOrder, type DrawRecord, LARGEST_STEP, NODE_BLOCK, nodeQueue, SceneRenderers, SystemClock, swapRemove, transparentBefore } from "./sceneArray";
import rows from "./sceneArray.fixture.json";

const KIND: Record<string, AwakeKind> = { GameObject: "GameObject", Transform: "Transform", MeshFilter: "MeshFilter", ParticleSystem: "ParticleSystem", ParticleSystemRenderer: "Renderer", MeshRenderer: "Renderer", TrailRenderer: "Renderer", Animator: "Animator" };
const JOB_TYPE = 7;

describe("the scene's renderer list against the engine's own routines", () => {
    it("story timelines: the list and the active systems after every add, removal and frame end", () => {
        let events = 0;
        let left = 0;
        for (const h of rows.histories) {
            const model = new SceneRenderers<string>();
            h.events.forEach((e, i) => {
                const at = `${h.script} event ${i} (${e.op})`;
                if (e.op === "add") {
                    for (const id of e.ids ?? []) model.add(id, (e.systems ?? []).includes(id));
                } else if (e.op === "remove") {
                    for (const id of e.ids ?? []) model.remove(id);
                } else {
                    const done = new Set(e.done ?? []);
                    expect(
                        model.endUpdate((r) => done.has(r)),
                        at,
                    ).toEqual(e.left);
                    left += (e.left ?? []).length;
                }
                expect(model.scene, at).toEqual(e.scene);
                expect(model.active, at).toEqual(e.active);
                events++;
            });
        }
        expect([rows.histories.length, events, left]).toEqual([5, 92, 56]);
    });

    it("the end of a frame's particle update: who leaves, in which order, and both lists after", () => {
        let frames = 0;
        for (const r of rows.endUpdate) {
            const model = new SceneRenderers<string>();
            for (let i = 0; i < r.systems; i++) model.add(`s${i}`, true);
            for (const f of r.frames) {
                const done = new Set(f.done);
                expect(model.endUpdate((s) => done.has(s))).toEqual(f.left);
                expect([model.active, model.scene]).toEqual([f.active, f.scene]);
                frames++;
            }
        }
        expect(frames).toBe(20);
    });

    it("a finished system that is no longer in the scene leaves the active list and is not reported", () => {
        const model = new SceneRenderers<string>();
        for (const id of ["a", "b", "c"]) model.add(id, true);
        swapRemove(model.scene, "b");
        expect(model.endUpdate((r) => r !== "a")).toEqual(["c"]);
        expect([model.active, model.scene]).toEqual([["a"], ["a"]]);
    });

    it("an add appends once; a removal moves the last entry into the freed place", () => {
        const model = new SceneRenderers<string>();
        for (const id of ["a", "b", "c", "d"]) model.add(id, id !== "b");
        model.add("a", true);
        model.add("b");
        expect([model.scene, model.active]).toEqual([
            ["a", "b", "c", "d"],
            ["a", "c", "d"],
        ]);
        model.remove("a");
        expect([model.scene, model.active]).toEqual([
            ["d", "b", "c"],
            ["d", "c"],
        ]);
        model.remove("c");
        expect([model.scene, model.active]).toEqual([["d", "b"], ["d"]]);
        const list = ["x", "y"];
        expect([swapRemove(list, "z"), swapRemove(list, "y"), swapRemove(list, "x"), list]).toEqual([false, true, true, []]);
    });
});

describe("a clone's awake order", () => {
    it("queue by queue, then by the instance id of the prefab object, whatever the hierarchy order", () => {
        let renderers = 0;
        for (const r of rows.awake) {
            const objects = r.walk.map(([tag, type, id]) => ({ tag: tag as string, kind: KIND[type as string], id: id as number }));
            const got = awakeOrder(objects).map((o) => o.tag);
            expect(got).toEqual(r.awake);
            expect(got.filter((t) => /\.(psr|mr|tr2)$/.test(t))).toEqual(r.renderers);
            renderers += r.renderers.length;
        }
        expect([rows.awake.length, renderers]).toEqual([6, 19]);
    });

    it("a sorting group awakes after the animators", () => {
        const order = awakeOrder([
            { kind: "SortingGroup", id: 1 },
            { kind: "Animator", id: 9 },
            { kind: "Renderer", id: 5 },
            { kind: "Renderer", id: -4 },
        ]);
        expect(order.map((o) => `${o.kind}${o.id}`)).toEqual(["Renderer-4", "Renderer5", "Animator9", "SortingGroup1"]);
    });
});

describe("from the visible renderers to the draw nodes", () => {
    it("one block: the job's nodes in scene order, then the main thread's; past a block with a gap the order is the device's", () => {
        let known = 0;
        let unknown = 0;
        for (const r of rows.queue) {
            const visible = r.lists.flatMap((l, li) => (li === 4 ? [] : l.map(([id, type, ready, pending]) => ({ id, jobType: type === JOB_TYPE, ready: ready === 1, pending: pending === 1 }))));
            const got = nodeQueue(visible);
            const clean = visible.every((v) => v.jobType && v.ready && !v.pending);
            if (visible.length > NODE_BLOCK && !clean) {
                expect(got).toBeNull();
                expect(r.blocks).toBeGreaterThan(1);
                unknown++;
            } else {
                expect(got?.map((v) => v.id)).toEqual(r.queue);
                known++;
            }
        }
        expect([known, unknown, NODE_BLOCK]).toEqual([11, 2, 128]);
    });

    it("a full block with a gap is still one block", () => {
        const visible = Array.from({ length: NODE_BLOCK }, (_, id) => ({ id, jobType: true, ready: id !== 3, pending: id === 5 }));
        expect(nodeQueue(visible)?.map((v) => v.id)).toEqual([...visible.filter((v) => v.ready && !v.pending).map((v) => v.id), 3]);
        expect(nodeQueue([...visible, { id: 999, jobType: true, ready: true, pending: false }])).toBeNull();
        expect(nodeQueue([{ id: 1, jobType: false, ready: true, pending: false }])?.map((v) => v.id)).toEqual([1]);
    });
});

describe("the transparent list's order", () => {
    it("the engine's sorted sequences, ties on every earlier key settled by the record index", () => {
        let ties = 0;
        for (const r of rows.sort) {
            const records: DrawRecord[] = r.records.map(([layering, queue, depth, group, shaderId, material], index) => ({ layering, queue, depth, group, shaderId, material, index }));
            const got = [...records].sort(transparentBefore);
            expect(got.map((x) => x.index)).toEqual(r.sorted);
            for (let i = 1; i < got.length; i++) if (transparentBefore({ ...got[i - 1], index: 0 }, { ...got[i], index: 0 }) === 0) ties++;
        }
        expect([rows.sort.length, ties]).toEqual([6, 9]);
    });

    it("each key decides only when the ones before it tie", () => {
        const base: DrawRecord = { layering: 5, queue: 3000, depth: -100, group: 7, shaderId: -4, material: 9, index: 2 };
        const keys: (keyof DrawRecord)[] = ["layering", "queue", "depth", "group", "shaderId", "material", "index"];
        keys.forEach((k, i) => {
            const later = Object.fromEntries(keys.slice(i + 1).map((n) => [n, base[n] - 1]));
            expect(transparentBefore(base, { ...base, ...later, [k]: base[k] + 1 }), k).toBeLessThan(0);
            expect(transparentBefore({ ...base, ...later, [k]: base[k] + 1 }, base), k).toBeGreaterThan(0);
        });
        expect(transparentBefore(base, { ...base })).toBe(0);
    });
});

describe("a particle system's clock against the engine's step loop", () => {
    const f = Math.fround;

    it("the play time after every frame, the frame the stop byte is set on, and what is left after the last", () => {
        let frames = 0;
        const shape = [0, 0, 0, 0];
        for (const [n, r] of rows.clocks.entries()) {
            const clock = new SystemClock(r.duration, r.looping, r.delay);
            let stopAt: number | null = null;
            r.dts.forEach((dt, i) => {
                clock.frame(dt);
                expect(clock.t, `row ${n} frame ${i}`).toBe(r.t[i]);
                if (clock.stopped && stopAt === null) stopAt = i;
                frames++;
            });
            expect([stopAt, clock.delay, clock.owed, clock.loops], `row ${n}`).toEqual([r.stopAt, r.delayLeft, r.owed, r.loops]);
            shape[0] += Number(r.stopAt !== null);
            shape[1] += Number(r.looping && r.loops > 0);
            shape[2] += Number(r.delay > 0);
            shape[3] += Number(r.dts.some((dt) => dt > LARGEST_STEP));
        }
        expect([rows.clocks.length, frames, ...shape]).toEqual([16, 347, 11, 5, 7, 10]);
    });

    it("single frames from states a run of whole frames does not reach: time already owed, long frames, lengths under a step", () => {
        const shape = [0, 0, 0, 0];
        for (const [n, r] of rows.states.entries()) {
            const [owed, t, delay, stopped] = r.before;
            const clock = new SystemClock(r.duration, r.looping, delay);
            Object.assign(clock, { owed, t, stopped: !!stopped });
            clock.frame(r.dt);
            expect([clock.owed, clock.t, clock.delay, Number(clock.stopped), clock.loops], `state ${n}`).toEqual(r.after);
            shape[0] += Number(r.dt > 5);
            shape[1] += Number(r.after[4] > 1);
            shape[2] += Number(owed > 0);
            shape[3] += Number(delay > 0 && t > 0);
        }
        expect([rows.states.length, ...shape]).toEqual([49, 17, 18, 22, 13]);
    });

    it("a frame no longer than the largest step is one step; a longer one is cut into equal steps", () => {
        const one = new SystemClock(10, false);
        one.frame(LARGEST_STEP);
        expect(one.t).toBe(LARGEST_STEP);
        const two = new SystemClock(10, false);
        two.frame(0.05);
        expect(two.t).toBe(f(f(0.025) + f(0.025)));
        const three = new SystemClock(10, false);
        three.frame(0.09);
        const third = f(f(0.09) / 3);
        expect(three.t).toBe(f(f(third + third) + f(f(0.09) - f(third + third))));
    });

    it("a system that does not loop stops on the frame its time reaches the duration and is held there", () => {
        const clock = new SystemClock(0.5, false);
        const seen: boolean[] = [];
        for (let i = 0; i < 40; i++) {
            clock.frame(1 / 64);
            seen.push(clock.stopped);
        }
        expect(seen.indexOf(true)).toBe(31);
        expect(seen.slice(31).every(Boolean)).toBe(true);
        expect(clock.t).toBe(0.5);
        const over = new SystemClock(0.3, false);
        over.frame(0.125);
        over.frame(0.125);
        expect([over.stopped, over.t]).toEqual([false, 0.25]);
        over.frame(0.125);
        expect([over.stopped, over.t]).toEqual([true, f(0.3)]);
    });

    it("a looping system wraps by its duration, counts the loop and never stops", () => {
        const clock = new SystemClock(0.25, true);
        for (let i = 0; i < 5; i++) clock.frame(0.125);
        expect([clock.t, clock.loops, clock.stopped]).toEqual([0.125, 2, false]);
        const still = new SystemClock(0, true);
        still.frame(0.02);
        expect([still.t, still.loops, still.stopped]).toEqual([f(0.02), 0, false]);
    });

    it("the start delay runs down only while the play time stands at zero, and the time starts with what a step has left over it", () => {
        const left = f(f(0.03) - f(0.02));
        const clock = new SystemClock(1, false, 0.03);
        clock.frame(0.02);
        expect([clock.t, clock.delay]).toEqual([0, left]);
        clock.frame(0.02);
        expect([clock.t, clock.delay]).toEqual([f(f(0.02) - left), 0]);
        const late = new SystemClock(1, false, 0.5);
        late.t = 0.25;
        late.frame(0.02);
        expect([late.t, late.delay]).toEqual([0.25, 0.5]);
        const done = new SystemClock(0.01, false, 0.03);
        done.stopped = true;
        done.frame(0.02);
        expect(done.delay).toBe(f(0.03));
    });

    it("time under a millionth of a second waits for the next frame, which takes no more than its own step", () => {
        const clock = new SystemClock(1, false);
        clock.frame(5e-7);
        expect([clock.t, clock.owed]).toEqual([0, f(5e-7)]);
        clock.frame(5e-7);
        expect([clock.t, clock.owed]).toEqual([f(5e-7), f(f(f(5e-7) + f(5e-7)) - f(5e-7))]);
    });
});
