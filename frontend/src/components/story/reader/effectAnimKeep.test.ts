import { describe, expect, it } from "vitest";
import { type AnimData, AnimPlayer, animEndSec, type Keys, mixTracks, PoseMemory } from "./effectAnim";
import KEEP from "./effectAnim.keep.fixture.json";
import MOTION from "./effectAnim.motion.fixture.json";
import POSE from "./effectAnim.pose.fixture.json";
import TRIGGER from "./effectAnim.trigger.fixture.json";

const flat = (v: number): Keys => [[0, v]];

interface Curves {
    pos?: number[] | null;
    f0?: number | null;
    f1?: number | null;
    f2?: number | null;
    int?: number | null;
}

interface Rest {
    pos: number[];
    floats: number[];
    int: number;
}

const REST: Rest = { pos: [0, 0, 0], floats: [0, 0, 0], int: 1 };

function tracksOf(c: Curves) {
    return [...(c.pos ? [{ node: 1, prop: "pos" as const, keys: c.pos.map(flat) }] : []), ...[c.f0, c.f1, c.f2].flatMap((v, i) => (v == null ? [] : [{ mesh: 0, prop: "mat" as const, key: "v", at: i, keys: [flat(v)] }])), ...(c.int == null ? [] : [{ node: 2, prop: "active" as const, keys: [flat(c.int)] }])];
}

interface Setup {
    states: { length: number | null; keeps: boolean; speed: number; tracks?: Curves | null; transitions: { to: number; hasExit: boolean; exitTime: number; duration: number; offset: number; toSelf: boolean; conds: { param: string; mode: number }[] }[] }[];
    params: { name: string; type: number; default: boolean }[];
    default?: Rest;
}

/** A controller on node 0 whose clips hold a position (node 1), three material floats (mesh 0) and a switch (node 2) at constant values. */
function controller(setup: Setup): AnimData {
    const rest = setup.default ?? REST;
    const clips: AnimData["clips"] = [];
    const states = setup.states.map((s, i) => {
        const clip = s.length === null ? null : clips.push({ name: `c${i}`, length: s.length, loop: false, tracks: tracksOf(s.tracks ?? {}) }) - 1;
        return { name: `s${i}`, clip, loop: false, speed: s.speed, ...(s.keeps ? { keeps: true } : {}), transitions: s.transitions.map((t) => ({ ...t, fixed: true, conds: t.conds.map((c) => ({ ...c, threshold: 0 })) })) };
    });
    return {
        textures: [],
        textureWrap: [],
        nodes: [
            { name: "root", parent: null, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true },
            { name: "moved", parent: 0, pos: rest.pos as [number, number, number], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: true },
            { name: "switched", parent: 0, pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1], active: rest.int !== 0 },
        ],
        meshes: [{ node: 1, name: "quad", sort: 0, queue: null, enabled: true, family: "plain", blend: [5, 10], pos: [0, 0, 0, 1, 0, 0, 1, 1, 0], uv: [0, 0, 1, 0, 1, 1], idx: [0, 1, 2], mat: { v: [...rest.floats], color: [1, 1, 1, 1] } }],
        clips,
        animators: [{ node: 0, enabled: true, default: 0, params: setup.params, any: [], states }],
    };
}

function shown(p: AnimPlayer, rest: Rest) {
    const pose = p.pose();
    return { pos: pose.nodes[1].pos, floats: (pose.meshes[0].mat.v as number[] | undefined) ?? rest.floats, on: pose.nodes[2].active };
}

describe("a controller whose states keep their pose, on the client's numbers", () => {
    it("writes what the client writes, frame for frame, through clips, fades, cuts and the kept pose", () => {
        const runs = Object.entries(KEEP);
        expect(runs.length).toBe(8);
        let kept = 0;
        let fades = 0;
        for (const [name, run] of runs) {
            const setup = run.setup as unknown as Setup & { events: [number, [string, boolean][]][]; default: Rest };
            const p = new AnimPlayer(controller(setup));
            expect(run.rows.length, name).toBeGreaterThanOrEqual(100);
            run.rows.forEach((row, i) => {
                for (const [frame, sets] of setup.events) if (frame === i) for (const [param, value] of sets) p.setBool(param, value);
                p.advance(row.dt);
                const where = `${name} frame ${i}`;
                const got = shown(p, setup.default);
                expect(got.pos, where).toEqual(row.out.pos);
                expect(got.floats, where).toEqual(row.out.floats);
                expect(p.stateTime().state, where).toBe(row.state);
                expect(p.stateTime().next, where).toBe(row.next);
                const state = setup.states[row.state];
                if (row.next === null && state.keeps && row.has.floats.some((h, k) => h && state.tracks?.[`f${k}` as "f0"] == null && row.out.floats[k] !== setup.default.floats[k])) kept += 1;
                if (row.weights[0] > 0 && row.weights[1] > 0) fades += 1;
            });
        }
        expect(kept).toBeGreaterThan(150);
        expect(fades).toBeGreaterThan(60);
    });

    it("keeps a value at where it was last put, not at where the object stood, once a clip with write defaults on has let it fall back", () => {
        const run = KEEP["defaults on then off: the left slot comes back"];
        const setup = run.setup as unknown as Setup & { default: Rest };
        const first = setup.states[0].tracks?.f0 as number;
        const rows = run.rows.map((r) => ({ state: r.state, next: r.next, f0: r.out.floats[0] }));
        expect(rows.some((r) => r.state === 1 && r.next === null && r.f0 === setup.default.floats[0])).toBe(true);
        const back = rows.filter((r) => r.state === 2 && r.next === null);
        expect(back.length).toBeGreaterThan(5);
        expect(back[0].f0).toBe(first);
        const p = new AnimPlayer(controller(setup));
        const seen: number[] = [];
        for (const r of run.rows) {
            p.advance(r.dt);
            seen.push(shown(p, setup.default).floats[0]);
        }
        expect(seen).toEqual(rows.map((r) => r.f0));
    });

    it("runs the state machine with a pose standing in for a clip, and asks for the pose when the last state updated has none", () => {
        const runs = Object.entries(MOTION);
        expect(runs.length).toBe(8);
        let asked = 0;
        let frozen = 0;
        for (const [name, run] of runs) {
            const setup = run.setup as unknown as Setup & { events: [number, [string, boolean][]][] };
            const p = new AnimPlayer(controller(setup));
            run.rows.forEach((row, i) => {
                for (const [frame, sets] of setup.events) if (frame === i) for (const [param, value] of sets) p.setBool(param, value);
                p.advance(row.dt);
                const got = p.stateTime();
                const where = `${name} frame ${i}`;
                expect(got.state, where).toBe(row.cur);
                expect(got.next, where).toBe(row.next);
                expect(got.time, where).toBe(row.time);
                if (row.next !== null) expect(got.nextTime, where).toBe(row.nextTime);
                expect([got.weights[0], got.weights[1] ?? 0], where).toEqual(row.weights);
                expect(got.posed.map(Number), where).toEqual(row.poseRead);
                expect(got.refreshed, where).toBe(row.refresh === 1);
                if (row.refresh === 1) asked += 1;
                if (row.poseRead[0] === 1 && row.refresh === 0) frozen += 1;
            });
        }
        expect(asked).toBeGreaterThan(200);
        expect(frozen).toBeGreaterThan(10);
    });
});

describe("the kept values and the mixer, on the client's numbers", () => {
    const SLOT = ["f0", "f1", "f2"] as const;

    it("carries a kept value for a side with write defaults off, a pose for one with no clip, and keeps what each frame marks", () => {
        const runs = Object.entries(POSE);
        expect(runs.length).toBe(12);
        let rowsSeen = 0;
        for (const [name, run] of runs) {
            const rest = run.setup.default;
            const restOf = (t: { node?: number; prop: string }) => (t.prop === "pos" ? [...rest.pos] : t.prop === "active" ? [rest.int] : [...rest.floats]);
            const curves = (state: (typeof run.setup.states)[number], s: number[]): Curves => (state.empty ? {} : { pos: state.pos ? s.slice(0, 3) : null, f0: state.floats[0] ? s[3] : null, f1: state.floats[1] ? s[4] : null, f2: state.floats[2] ? s[5] : null });
            const clip = (c: Curves) => ({ name: "", length: 1, loop: false, tracks: tracksOf(c) });
            const memory = new PoseMemory([clip({ pos: [0, 0, 0], f0: 0, f1: 0, f2: 0, int: 0 })], restOf);
            run.rows.forEach((row, i) => {
                const sides = [row.cur, row.next] as (number | null)[];
                sides.forEach((si, side) => {
                    if (si !== null && row.poseOn[side]) memory.mark(side as 0 | 1);
                });
                if (row.refresh) memory.refresh();
                const parts = sides.flatMap((si, side) => {
                    if (si === null) return [];
                    const state = run.setup.states[si];
                    const fill = state.keeps ? (state.empty ? memory.shots[side].fill : memory.held()) : undefined;
                    return [[clip(curves(state, row.samples[side])), 0, row.weights[side], fill] as const];
                });
                const mixed = mixTracks(parts, restOf);
                memory.keep(mixed);
                const find = (prop: string) => mixed.find((m) => m.t.prop === prop);
                const where = `${name} frame ${i}`;
                expect(find("pos")?.has[0] ?? false, where).toBe(row.has.pos === 1);
                expect(find("pos")?.v ?? rest.pos, where).toEqual(row.out.pos);
                expect(
                    SLOT.map((_, k) => (find("mat")?.has[k] ? 1 : 0)),
                    where,
                ).toEqual(row.has.floats);
                expect(find("mat")?.v ?? rest.floats, where).toEqual(row.out.floats);
                rowsSeen += 1;
            });
        }
        expect(rowsSeen).toBe(170);
    });

    it("leaves a pose that is not read again where it was taken, while the kept values move on", () => {
        const rest = [1, 2, 3];
        const restOf = () => [...rest];
        const clip = (v: number) => ({ name: "", length: 1, loop: false, tracks: tracksOf({ f0: v }) });
        const memory = new PoseMemory([clip(0)], restOf);
        memory.keep(mixTracks([[clip(7), 0, 1]], restOf));
        memory.mark(0);
        memory.refresh();
        expect(memory.shots[0].stale).toBe(false);
        expect(memory.shots[0].fill.get("|0||mat|v")?.v).toEqual([7, 2, 3]);
        expect(memory.shots[0].fill.get("|0||mat|v")?.has).toEqual([true]);
        memory.keep(mixTracks([[clip(9), 0, 1]], restOf));
        memory.refresh();
        expect(memory.shots[0].fill.get("|0||mat|v")?.v[0]).toBe(7);
        memory.mark(0);
        expect(memory.shots[0].fill.get("|0||mat|v")?.v[0]).toBe(7);
        expect(memory.held().get("|0||mat|v")?.v[0]).toBe(9);
        memory.swap();
        expect(memory.shots[1].fill.get("|0||mat|v")?.v[0]).toBe(7);
        expect(memory.shots[1].stale).toBe(true);
        expect(memory.shots[0].stale).toBe(false);
        memory.refresh();
        expect(memory.shots[1].fill.get("|0||mat|v")?.v[0]).toBe(9);
        expect(memory.shots[0].fill.size).toBe(0);
    });

    it("binds only the slots a clip has keys for, and keeps only the slots a frame marks", () => {
        const restOf = () => [1, 2, 3];
        const t = { node: 1, prop: "pos" as const, keys: [flat(4), null, []] };
        const memory = new PoseMemory([{ name: "", length: 1, loop: false, tracks: [t] }], restOf);
        const held = memory.held().get("1|||pos|");
        expect(held?.has).toEqual([true]);
        expect(held?.v).toEqual([1, 2, 3]);
        memory.keep([{ t, v: [5, 6, 7], has: [false, true] }]);
        expect(memory.held().get("1|||pos|")?.v).toEqual([1, 6, 3]);
        memory.mark(1);
        memory.refresh();
        expect(memory.shots[1].fill.get("1|||pos|")?.has[0]).toBeFalsy();
        expect(memory.shots[1].fill.get("1|||pos|")?.has[1]).toBe(true);
        memory.keep([{ t: { node: 9, prop: "pos" as const, keys: [flat(0)] }, v: [8], has: [true] }]);
        expect(memory.held().size).toBe(1);
    });

    it("a slot the side's own clip animates is not filled twice, and a fill slot nothing ever set is not carried", () => {
        const restOf = () => [1, 2, 3];
        const own = { name: "", length: 1, loop: false, tracks: tracksOf({ f0: 5 }) };
        const t = own.tracks[0];
        const fill = new Map([["|0||mat|v", { t, v: [50, 60, 70], has: [true, true, false] }]]);
        const [whole] = mixTracks([[own, 0, 1, fill]], restOf);
        expect(whole.v).toEqual([5, 60, 3]);
        expect(whole.has).toEqual([true, true]);
        const [half] = mixTracks(
            [
                [own, 0, 0.5, fill],
                [own, 0, 0.5],
            ],
            restOf,
        );
        expect(half.v).toEqual([5, 31, 3]);
    });
});

describe("triggers, on the client's numbers", () => {
    it("SetBool lands on a bool or a trigger and on nothing else", () => {
        expect(TRIGGER.setBool.length).toBe(8);
        for (const row of TRIGGER.setBool) {
            const p = new AnimPlayer(controller({ states: [{ length: null, keeps: false, speed: 1, transitions: [] }], params: [{ name: "x", type: row.type, default: !row.value }] }));
            p.setBool("x", row.value);
            expect(p.param("x"), JSON.stringify(row)).toBe(row.stored === 1);
            expect(row.code === 1).toBe(row.type === 4 || row.type === 9);
            p.setBool("y", true);
            expect(p.param("y")).toBe(false);
        }
    });

    it("drops a trigger at the end of the frame a transition testing it was taken, and at no other time", () => {
        const runs = Object.entries(TRIGGER).filter(([name]) => name !== "setBool") as unknown as [string, { setup: Setup & { events: [number, [string, boolean][]][] }; rows: { dt: number; cur: number; next: number | null; time: number; nextTime: number; weights: number[]; bools: number[] }[] }][];
        expect(runs.map(([name]) => name)).toEqual([
            "trigger set, taken on exit, there and back",
            "trigger true from the start",
            "trigger set while its transition is refused (to self)",
            "trigger tested with IfNot is left alone",
            "two transitions on one trigger, first wins",
            "trigger set during a fade waits for it to end",
        ]);
        let drops = 0;
        for (const [name, run] of runs) {
            const p = new AnimPlayer(controller(run.setup));
            run.rows.forEach((row, i) => {
                for (const [frame, sets] of run.setup.events) if (frame === i) for (const [param, value] of sets) p.setBool(param, value);
                const before = run.setup.params.map((q) => Number(p.param(q.name)));
                p.advance(row.dt);
                const got = p.stateTime();
                const where = `${name} frame ${i}`;
                expect(got.state, where).toBe(row.cur);
                expect(got.next, where).toBe(row.next);
                expect(got.time, where).toBe(row.time);
                expect([got.weights[0], got.weights[1] ?? 0], where).toEqual(row.weights);
                expect(
                    run.setup.params.map((q) => Number(p.param(q.name))),
                    where,
                ).toEqual(row.bools);
                if (row.bools.some((b, k) => b < before[k])) drops += 1;
            });
        }
        expect(drops).toBe(6);
    });
});

describe("the first frame", () => {
    const one = (): AnimData => controller({ states: [{ length: 1, keeps: false, speed: 1, tracks: { f0: 4, int: 0 }, transitions: [] }], params: [] });

    it("draws nothing and has written nothing before the controller's first frame", () => {
        const p = new AnimPlayer(one());
        const pose = p.pose();
        expect(pose.meshes[0].mat.v).toBeUndefined();
        expect(pose.nodes[2].active).toBe(true);
        expect(p.visible(pose, 0)).toBe(false);
        p.advance(1 / 60);
        expect(p.pose().meshes[0].mat.v).toEqual([4, 0, 0]);
        expect(p.pose().nodes[2].active).toBe(false);
        expect(p.visible(p.pose(), 0)).toBe(true);
        expect(p.stateTime().time).toBe(Math.fround(1 / 60));
    });

    it("a frame of no length evaluates the state where it stands", () => {
        const p = new AnimPlayer(one());
        p.advance(0);
        expect(p.stateTime().time).toBe(0);
        expect(p.pose().meshes[0].mat.v).toEqual([4, 0, 0]);
        expect(p.visible(p.pose(), 0)).toBe(true);
    });

    it("hands back values that are not the ones it keeps", () => {
        const p = new AnimPlayer(one());
        p.advance(1 / 60);
        (p.pose().meshes[0].mat.v as number[])[0] = 99;
        expect(p.pose().meshes[0].mat.v).toEqual([4, 0, 0]);
    });

    it("a prefab with a mesh and no clip still counts as drawn for good", () => {
        const still = controller({ states: [{ length: null, keeps: false, speed: 1, transitions: [] }], params: [] });
        expect(animEndSec(still)).toBe(Number.POSITIVE_INFINITY);
        expect(animEndSec({ ...still, animators: [] })).toBe(Number.POSITIVE_INFINITY);
        expect(animEndSec({ ...still, meshes: [] })).toBe(0);
    });

    it("a controller that wakes late takes the whole of the frame that woke it", () => {
        const data = one();
        data.nodes[0] = { ...data.nodes[0], wake: 0.5 };
        const p = new AnimPlayer(data);
        p.advance(0.4);
        expect(p.stateTime().time).toBe(0);
        expect(p.pose().meshes[0].mat.v).toBeUndefined();
        p.advance(0.35);
        expect(p.stateTime().time).toBe(Math.fround(0.35));
        expect(p.pose().meshes[0].mat.v).toEqual([4, 0, 0]);
    });
});
