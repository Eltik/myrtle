import { describe, expect, it } from "vitest";
import type { Slope } from "./legacyAnimation";
import edges from "./legacyAnimation.edge.fixture.json";
import lives from "./legacyAnimation.life.fixture.json";
import plays from "./legacyAnimation.play.fixture.json";
import samples from "./legacyAnimation.sample.fixture.json";
import { ClipPlayer, entryTime, type NodePose, poseAt, sampleAnimation, sampleClip, type UiClip, type UiDoc, type UiNode, type UiTrack } from "./uiPrefab";

type RawKey = [number, number[], Slope[], Slope[]];
type Wrote = (number | number[] | null)[];
const ROT = 2;
const SCALE = 3;
const FLOAT = 5;
const BOOL = 6;
const ACTIVE = 7;
const PROPS: Record<number, string[]> = { [ROT]: ["rot.x", "rot.y", "rot.z", "rot.w"], [SCALE]: ["localScale.x", "localScale.y", "localScale.z"], [FLOAT]: ["alpha"], [BOOL]: ["enabled"], [ACTIVE]: ["active"] };
const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];

function node(name: string, parent: number | null): UiNode {
    return { name, parent, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [0, 0], anchoredPosition: [0, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1] };
}

/** One node per curve, driven by the property its bound type names. */
function rig(types: number[], curves: RawKey[][], clip: Omit<UiClip, "tracks" | "name">): { doc: UiDoc; clip: UiClip } {
    const tracks: UiTrack[] = types.flatMap((type, i) => (PROPS[type] ?? []).map((prop, d) => ({ node: i, prop, keys: curves[i].map((k) => [k[0], k[1][d], k[2][d], k[3][d]] as UiTrack["keys"][number]) })));
    const c: UiClip = { name: "c", ...clip, tracks };
    const nodes = types.map((_, i) => node(`n${i}`, i === 0 ? null : 0));
    return { doc: { version: 1, name: "fixture", reference: [1280, 720], textures: [], nodes, clips: [c], entries: [0], unhonoured: {} }, clip: c };
}

/** The pose's value for curve `i` in the shape the fixture records what the client wrote. */
function written(pose: NodePose[], type: number, i: number): number | number[] {
    const p = pose[i];
    if (type === ROT) return p.rot.map(bits);
    if (type === SCALE) return p.scale.map(bits);
    if (type === FLOAT) return [bits(p.alpha ?? Number.NaN)];
    return Number(type === BOOL ? p.enabled : p.active);
}

const expected = (v: number | number[]) => (Array.isArray(v) ? v.map(bits) : v);

describe("SampleAnimation on a doc clip against the client", () => {
    const rows = samples.rows as unknown as { mode: number; range: [number, number]; curves: { type: number; keys: RawKey[] }[]; reads: [number, number, Wrote][] }[];

    it("writes what the client writes for every float, switch, scale and rotation curve at every sampled time", () => {
        let values = 0;
        const modes = new Set<number>();
        for (const row of rows) {
            const types = row.curves.map((c) => c.type);
            const { doc, clip } = rig(
                types,
                row.curves.map((c) => c.keys),
                { length: row.range[1], wrap: row.mode },
            );
            modes.add(row.mode);
            for (const [t, , wrote] of row.reads) {
                const pose = poseAt(doc, clip, t);
                for (const [i, type] of types.entries()) {
                    expect(written(pose, type, i), `mode ${row.mode} t ${t} curve ${i}`).toEqual(expected(wrote[i] as number | number[]));
                    values += 1;
                }
            }
        }
        expect([rows.length, values]).toEqual([20, 1200]);
        expect([...modes].sort()).toEqual([0, 1, 2, 4, 8]);
    });

    it("a rotation shorter than the client's floor is written as the identity", () => {
        const tiny = rows.flatMap((row) => row.reads.map((r) => r[2][3] as number[])).filter((q) => q[0] === 0 && q[1] === 0 && q[2] === 0 && q[3] === 1);
        expect(tiny.length).toBeGreaterThan(10);
    });

    it("the entry tween samples at the single-precision product of the clip's length and its position", () => {
        const fr = Math.fround;
        expect(entryTime(46, 1)).toBe(46);
        expect(entryTime(12.300000190734863, 0.3)).toBe(fr(12.300000190734863 * fr(0.3)));
        const off = Array.from({ length: 200 }, (_, i) => (i + 1) / 201).filter((p) => entryTime(8.016666412353516, p) !== fr(8.016666412353516 * p));
        expect(off.length).toBeGreaterThan(20);
        const lengths = Array.from({ length: 60 }, (_, i) => (i + 1) / 7);
        for (const length of lengths) expect(entryTime(length, 0.3)).toBe(fr(fr(length) * fr(0.3)));
        expect(lengths.filter((length) => entryTime(length, 0.3) !== fr(length * fr(0.3))).length).toBeGreaterThan(0);
    });

    it("samples a looping clip at its length as its start, and a default one as its end", () => {
        const keys: UiTrack["keys"] = [
            [0, 3, 0, 0],
            [2, 7, 0, 0],
        ];
        const at = (wrap: number, t: number) => sampleAnimation({ name: "c", length: 2, wrap, tracks: [{ node: 0, prop: "alpha", keys }] }, t)[0].v;
        expect([at(2, 2), at(0, 2), at(2, 0), at(0, 5), at(2, 5)]).toEqual([3, 7, 3, 7, 5]);
        expect(sampleAnimation({ name: "c", length: 2, wrap: 0, play: 2, tracks: [{ node: 0, prop: "alpha", keys }] }, 2)[0].v).toBe(7);
    });

    it("a track keeps its cached key from one sample of the clip to the next, as the client's curve does", () => {
        const row = (edges.sequences as unknown as { keys: UiTrack["keys"]; reads: [number, number][] }[])[0];
        const clip: UiClip = { name: "c", length: 9, wrap: 0, tracks: [{ node: 0, prop: "alpha", keys: row.keys }] };
        expect(row.reads.map(([t]) => sampleAnimation(clip, t)[0].v)).toEqual(row.reads.map((r) => r[1]));
        expect(row.reads.map((r) => r[1])).not.toEqual(row.reads.map(([t]) => sampleAnimation({ ...clip }, t)[0].v));
    });

    it("SampleAnimation keeps the sign of a zero and a playing state loses it, in what the doc's writes carry", () => {
        const zero: UiTrack["keys"] = [[0, -0, 0, 0]];
        const tracks: UiTrack[] = [{ node: 0, prop: "alpha", keys: zero }, ...["x", "y", "z"].map((a) => ({ node: 0, prop: `rot.${a}`, keys: zero })), { node: 0, prop: "rot.w", keys: [[0, 1, 0, 0]] as UiTrack["keys"] }];
        const clip: UiClip = { name: "c", length: 1, wrap: 2, tracks };
        const signs = (w: ReturnType<typeof sampleClip>) => [Object.is(w[0].v, -0), Object.is(w[1].q?.[0], -0)];
        expect(signs(sampleAnimation(clip, 0))).toEqual([true, true]);
        const player = new ClipPlayer(clip);
        player.frame(0);
        expect(signs(player.writes)).toEqual([false, false]);
        const ended = new ClipPlayer({ ...clip, wrap: 0 }, true);
        ended.frame(0);
        ended.frame(5);
        expect([ended.state.ended, signs(ended.writes)]).toEqual([true, [true, true]]);
    });

    it("the four axes of a rotation step together, each scale axis on its own", () => {
        const axisKeys = (v0: number, v1: number, out: Slope): UiTrack["keys"] => [
            [0, v0, 0, out],
            [1, v1, 0, 0],
        ];
        const tracks: UiTrack[] = [
            { node: 0, prop: "rot.x", keys: axisKeys(0, 0, 0) },
            { node: 0, prop: "rot.y", keys: axisKeys(0, 0, 0) },
            { node: 0, prop: "rot.z", keys: axisKeys(0, 1, null) },
            { node: 0, prop: "rot.w", keys: axisKeys(1, 0, 0) },
            { node: 0, prop: "localScale.x", keys: axisKeys(1, 3, null) },
            { node: 0, prop: "localScale.y", keys: axisKeys(1, 3, 0) },
        ];
        const w = sampleClip({ name: "c", length: 1, wrap: 0, tracks }, 0.5, false);
        expect(w.find((x) => x.base === "rot")?.q).toEqual([0, 0, 0, 1]);
        expect(w.filter((x) => x.base === "localScale").map((x) => x.v)).toEqual([1, 2]);
    });
});

describe("a clip played by its Animation against the client's frames", () => {
    type Run = { name: string; mode: number; stop: number; events: boolean; types: number[]; curves: RawKey[][]; frames: [number, number, Wrote | null][]; end: Wrote | null };
    const runs = plays.rows as unknown as Run[];

    function follow(run: Run, from: number): number {
        const { doc, clip } = rig(run.types, run.curves, { length: run.stop, wrap: run.mode, play: run.mode });
        const player = new ClipPlayer(clip, run.events);
        let last: Wrote = [];
        let compared = 0;
        for (const [k, [now, ended, wrote]] of run.frames.entries()) {
            if (ended) last = run.end ?? [];
            else if (wrote) last = wrote;
            if (k < from) continue;
            player.frame(now, run.frames[0][0]);
            const pose = poseAt(doc, null, 0, [player]);
            for (const [i, type] of run.types.entries()) {
                const want = last[i];
                if (want === undefined || want === null) continue;
                expect(written(pose, type, i), `${run.name} frame ${k} curve ${i}`).toEqual(expected(want));
                compared += 1;
            }
        }
        return compared;
    }

    it("leaves every property where the client's frames leave it, in each wrap mode and through the wrapper's end event", () => {
        const compared = runs.map((r) => follow(r, 0));
        expect([runs.length, compared.reduce((a, b) => a + b, 0)]).toEqual([7, 3606]);
        expect(runs.filter((r) => r.events && r.frames.some((f) => f[1] === 1)).length).toBe(2);
        expect(new Set(runs.map((r) => r.mode))).toEqual(new Set([0, 1, 2, 4, 8]));
    });

    it("a player first drawn after its clip started takes the whole wait as its first step", () => {
        for (const run of runs) expect(follow(run, 1)).toBeGreaterThan(200);
    });

    it("what a stopped clip wrote stays written, and a clock that runs back starts it over", () => {
        const keys: UiTrack["keys"] = [
            [0, 0, 1, 1],
            [2, 2, 1, 1],
        ];
        const clip: UiClip = { name: "c", length: 2, wrap: 0, tracks: [{ node: 0, prop: "alpha", keys }] };
        const doc: UiDoc = { version: 1, name: "d", reference: [1280, 720], textures: [], nodes: [node("r", null)], clips: [clip], entries: [], unhonoured: {} };
        const player = new ClipPlayer(clip, true);
        const alpha = (now: number, start?: number) => {
            player.frame(now, start);
            return poseAt(doc, null, 0, [player])[0].alpha;
        };
        expect(poseAt(doc, null, 0, [player])[0].alpha).toBeNull();
        expect([alpha(10), alpha(11), alpha(12.5), alpha(13), alpha(40)]).toEqual([0, 1, 2, 2, 2]);
        expect(player.state.enabled).toBe(false);
        expect([alpha(5), alpha(5.5)]).toEqual([0, 0.5]);
        expect(alpha(1, 0.5)).toBe(0.5);
    });

    it("the wrapper's end event sits at the clip's length; the Animation's own play has none, and a looping state runs through it", () => {
        const clip = (wrap: number, play = wrap): UiClip => ({ name: "c", length: 1, wrap, play, tracks: [] });
        const ends = (p: ClipPlayer) => {
            p.frame(0);
            p.frame(0.5);
            const early = p.state.ended;
            p.frame(1);
            return [early, p.state.ended];
        };
        expect([ends(new ClipPlayer(clip(0), true)), ends(new ClipPlayer(clip(0), false)), ends(new ClipPlayer(clip(2), true)), ends(new ClipPlayer(clip(4), true))]).toEqual([
            [false, true],
            [false, false],
            [false, false],
            [false, false],
        ]);
        expect(new ClipPlayer(clip(0, 2), true).state.mode).toBe(2);
        expect(new ClipPlayer({ name: "c", length: 1, wrap: 8, tracks: [] }).state.mode).toBe(8);
    });
});

describe("the UI prefabs' own clips through the client's Animation and its script wrapper", () => {
    type Val = number | "-0";
    type Vals = (Val[] | number | null)[];
    type Frame = [number, number, Vals | null, string | null, number];
    type Row = { name: string; kind: string; mode: number; wrap: number; stop: number; length?: number; events: boolean; types: number[]; curves: RawKey[][]; frames?: Frame[]; end?: Vals | null; samples?: [number, number, number, Vals][] };
    const rows = lives.rows as unknown as Row[];
    const want = (v: Val[] | number) => (Array.isArray(v) ? v.map((x) => bits(x === "-0" ? -0 : x)) : v);
    const built = (row: Row) => rig(row.types, row.curves, { length: row.stop, wrap: row.wrap, play: row.mode });

    /** Follows a row's frames with one player per show or activation, as the reader starts one; a hidden prefab is not compared. */
    function follow(row: Row): { frames: number; values: number; ends: number; bare: number; starts: number } {
        const { doc, clip } = built(row);
        const tally = { frames: 0, values: 0, ends: 0, bare: 0, starts: 0 };
        let player: ClipPlayer | null = null;
        let start = 0;
        let last: Vals = [];
        let was = 0;
        for (const [k, [now, ended, wrote, act, enabled]] of (row.frames ?? []).entries()) {
            if (act === "show" || act === "activate") {
                player = new ClipPlayer(clip, row.kind === "show");
                start = now;
                tally.starts += 1;
            } else if (act === "hide") player = null;
            if (ended) last = row.end ?? [];
            else if (wrote) last = wrote;
            if (!ended && !enabled && was && wrote) tally.bare += 1;
            was = enabled;
            if (!player) continue;
            player.frame(now, start);
            expect([Number(player.state.ended), Number(player.state.enabled)], `${row.name} frame ${k}`).toEqual([ended, enabled]);
            const pose = poseAt(doc, null, 0, [player]);
            for (const [i, type] of row.types.entries()) {
                const v = last[i];
                if (v === undefined || v === null) continue;
                expect(written(pose, type, i), `${row.name} frame ${k} curve ${i}`).toEqual(want(v));
                tally.values += 1;
            }
            tally.frames += 1;
            tally.ends += ended;
        }
        return tally;
    }

    const sum = (rs: Row[]) => rs.map(follow).reduce((a, b) => ({ frames: a.frames + b.frames, values: a.values + b.values, ends: a.ends + b.ends, bare: a.bare + b.bare, starts: a.starts + b.starts }));

    it("a sticker the panel shows starts at its clip's start that frame, ends on the wrapper's end sample or on a bare stop, and starts over when shown again", () => {
        const shows = rows.filter((r) => r.kind === "show");
        expect([shows.length, sum(shows)]).toEqual([4, { frames: 630, values: 12652, ends: 2, bare: 2, starts: 8 }]);
        expect(shows.every((r) => r.events && r.mode === 0)).toBe(true);
        for (const r of shows) expect((r.frames ?? [])[0].slice(1, 2).concat((r.frames ?? [])[0][4])).toEqual([0, 1]);
    });

    it("the frame a sticker is shown reads every curve at the clip's start, and the frame of its end event at the clip's length", () => {
        for (const row of rows.filter((r) => r.kind === "show")) {
            const { doc, clip } = built(row);
            const at = (t: number) => row.types.map((type, i) => written(poseAt(doc, clip, t), type, i));
            const first = (row.frames ?? [])[0][2] ?? [];
            expect(row.types.map((_, i) => want(first[i] as Val[] | number))).toEqual(at(0));
            if (row.end) expect(row.types.map((_, i) => want((row.end as Vals)[i] as Val[] | number))).toEqual(at(row.stop));
        }
    });

    it("an Animation that plays by itself starts on the frame it wakes, stands still while its object is off and starts over when it wakes again", () => {
        const autos = rows.filter((r) => r.kind === "auto");
        expect([autos.length, sum(autos)]).toEqual([4, { frames: 500, values: 2000, ends: 0, bare: 0, starts: 8 }]);
        for (const r of autos) {
            const fr = r.frames ?? [];
            const off = fr.findIndex((f) => f[3] === "hide");
            const on = fr.findIndex((f, k) => k > off && f[3] === "activate");
            expect(fr.slice(off, on).every((f) => f[2] === null && f[4] === 0)).toBe(true);
            expect(fr[on][2]).toEqual(fr[0][2]);
            expect(r.events).toBe(false);
        }
    });

    it("the animated KV's setter samples its clip at the single-precision product of length and position, in the clip's own wrap", () => {
        const entries = rows.filter((r) => r.kind === "entry");
        let values = 0;
        for (const row of entries) {
            const { doc, clip } = built(row);
            for (const [p, t, mode, wrote] of row.samples ?? []) {
                const time = entryTime(row.length ?? 0, p);
                expect([bits(time), mode], `${row.name} at ${p}`).toEqual([bits(t), row.wrap]);
                const pose = poseAt(doc, clip, time);
                for (const [i, type] of row.types.entries()) {
                    expect(written(pose, type, i), `${row.name} at ${p} curve ${i}`).toEqual(want(wrote[i] as Val[] | number));
                    values += 1;
                }
            }
        }
        expect([entries.length, entries.reduce((n, r) => n + (r.samples ?? []).length, 0), values]).toEqual([4, 64, 1008]);
        expect(new Set(entries.map((r) => r.wrap))).toEqual(new Set([0, 2]));
    });
});
