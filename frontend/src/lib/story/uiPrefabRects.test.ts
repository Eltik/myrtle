import { describe, expect, it } from "vitest";
import { anchoredAt, type Box, localXY, rectOf } from "./rectTransform";
import prefabs from "./rectTransform.prefab.fixture.json";
import { ClipPlayer, layoutUi, poseAt, RectMemory, type UiClip, type UiDoc, type UiNode } from "./uiPrefab";

const bits = (v: number) => new Uint32Array(new Float32Array([v]).buffer)[0];
const steps = (v: number, n: number) => {
    const word = new Int32Array(new Float32Array([v]).buffer);
    word[0] += n;
    return new Float32Array(word.buffer)[0];
};
/** A JSON import loses the sign of a zero, so the fixture writes a negative one as "-0". */
function signed<T>(v: T): T {
    if (v === "-0") return -0 as T;
    if (Array.isArray(v)) return v.map(signed) as T;
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, signed(x)])) as T;
    return v;
}

const VIEW = { x: -640, y: -360, w: 1280, h: 720 };
const docOf = (nodes: UiNode[], clips: UiClip[]): UiDoc => ({ version: 1, name: "t", reference: [1280, 720], textures: [], nodes, clips, entries: [0], unhonoured: {} });
const node = (extra: Partial<UiNode> = {}): UiNode => ({ name: "n", parent: null, active: true, anchorMin: [0.5, 0.5], anchorMax: [0.5, 0.5], pivot: [0.5, 0.5], sizeDelta: [100, 50], anchoredPosition: [100, 0], scale: [1, 1, 1], rot: [0, 0, 0, 1], ...extra });
const xTrack = (keys: UiClip["tracks"][number]["keys"], name = "c", wrap = 1): UiClip => ({ name, length: 2, wrap, tracks: [{ node: 0, prop: "anchoredPosition.x", keys }] });

describe("a prefab's RectTransforms from frame to frame, against the client", () => {
    interface Row {
        prefab: string;
        clip: UiClip;
        nodes: UiNode[];
        view: number[];
        watch: number[];
        leftOut: number;
        frames: [number, number[][]][];
    }
    const rows = signed(prefabs.rows) as unknown as Row[];

    it("holds the client's anchored position, local position and rect of every watched node after every frame of three clips", () => {
        let values = 0;
        const lagging: Record<string, number> = {};
        for (const row of rows) {
            const doc = docOf(
                row.nodes.map((n) => ({ ...n, active: true })),
                [row.clip],
            );
            const memory = new RectMemory(doc);
            const alone = structuredClone(row.clip);
            let lag = 0;
            for (const [t, states] of row.frames) {
                const pose = memory.pose(row.clip, t, [], VIEW);
                const placed = layoutUi(doc, pose, VIEW);
                const sampled = poseAt(doc, alone, t);
                for (const [k, i] of row.watch.entries()) {
                    const up = doc.nodes[i].parent;
                    const frame = (up === null ? [VIEW.x, VIEW.y, VIEW.w, VIEW.h] : [placed[up].rect.x, placed[up].rect.y, placed[up].rect.w, placed[up].rect.h]) as unknown as Box;
                    const r = placed[i].rect;
                    const got = [...pose[i].anchoredPosition, ...localXY(frame, pose[i]), pose[i].z ?? doc.nodes[i].z ?? 0, r.x, r.y, r.w, r.h];
                    expect(got.map(bits), `${row.clip.name} at ${t} node ${doc.nodes[i].name}`).toEqual(states[k].map(bits));
                    values += got.length;
                    lag += Number(sampled[i].anchoredPosition.some((v, a) => bits(v) !== bits(states[k][a])));
                }
            }
            lagging[row.clip.name] = lag;
        }
        expect(values).toBe((200 * 2 + 300 + 400) * 9);
        expect(rows.map((r) => r.leftOut)).toEqual([0, 0, 400]);
        expect(lagging).toEqual({ act49side_avg_cg_show: 0, act49side_avg_cg_end4loop: 0, loop_kv_2: 400 });
    });

    it("the three nodes whose clips also carry m_LocalPosition.x and .y sit where their anchored position puts them", () => {
        const names = rows.flatMap((r) => r.watch.map((i) => r.nodes[i].name));
        expect(names).toEqual(["end_01", "end_02", "end_04", "hand"]);
        for (const row of rows.slice(0, 2)) expect(row.clip.tracks.map((t) => t.prop).filter((p) => p.startsWith("localPosition"))).toEqual(row.watch.map(() => "localPosition.z"));
    });
});

describe("RectMemory", () => {
    const near = steps(100, 8);

    it("keeps the stored vector under a write within ten steps of it, where the memoryless pose takes the write", () => {
        const clip = xTrack([[0, near, 0, 0]]);
        const d = docOf([node()], [clip]);
        expect(poseAt(d, clip, 0)[0].anchoredPosition[0]).toBe(near);
        expect(new RectMemory(d).pose(clip, 0, [], VIEW)[0].anchoredPosition).toEqual([100, 0]);
    });

    it("carries what was stored from frame to frame, so a slow curve lands only once it is more than ten steps away", () => {
        const clip = xTrack([
            [0, 100, 0, 0],
            [1, steps(100, 30), 0, 0],
        ]);
        const d = docOf([node()], [clip]);
        const memory = new RectMemory(d);
        const seen = Array.from({ length: 61 }, (_, f) => memory.pose(clip, f / 60, [], VIEW)[0].anchoredPosition[0]);
        const moves = seen.filter((v, f) => f > 0 && v !== seen[f - 1]).length;
        expect(moves).toBe(2);
        expect(seen[60]).not.toBe(steps(100, 30));
        expect(Math.abs(bits(seen[60]) - bits(steps(100, 30)))).toBeLessThanOrEqual(10);
    });

    it("starts over from rest when the entry clip or the parent rect changes", () => {
        const a = xTrack([[0, near, 0, 0]], "a");
        const b = xTrack([[0, 300, 0, 0]], "b");
        const d = docOf([node()], [a, b]);
        const memory = new RectMemory(d);
        expect(memory.pose(b, 0, [], VIEW)[0].anchoredPosition[0]).toBe(300);
        expect(memory.pose(a, 0, [], VIEW)[0].anchoredPosition[0]).toBe(100);
        expect(memory.pose(null, 0, [], VIEW)[0].anchoredPosition[0]).toBe(100);
        const kept = new RectMemory(
            docOf(
                [node()],
                [
                    xTrack([
                        [0, 300, 0, 0],
                        [1, near, 0, 0],
                    ]),
                ],
            ),
        );
        const clip = xTrack([
            [0, 300, 0, 0],
            [1, near, null, null],
        ]);
        expect(kept.pose(clip, 0, [], VIEW)[0].anchoredPosition[0]).toBe(300);
        expect(kept.pose(clip, 1, [], VIEW)[0].anchoredPosition[0]).toBe(near);
        expect(kept.pose(clip, 1, [], { ...VIEW, w: 1000 })[0].anchoredPosition[0]).toBe(100);
    });

    it("takes a player's sample once, after the entry's, and starts over when the player starts its clip again", () => {
        const loop = xTrack(
            [
                [0, near, null, null],
                [1, 500, null, null],
            ],
            "loop",
            2,
        );
        const d = docOf([node()], [loop]);
        const memory = new RectMemory(d);
        const p = new ClipPlayer(loop);
        const x = () => memory.pose(null, 0, [p], VIEW)[0].anchoredPosition[0];
        p.frame(10);
        expect([p.plays, p.samples]).toEqual([1, 1]);
        expect(x()).toBe(100);
        p.frame(11);
        expect(x()).toBe(500);
        expect(x()).toBe(500);
        p.frame(5);
        expect([p.plays, p.samples]).toEqual([2, 3]);
        expect(x()).toBe(100);
        const once = new ClipPlayer(xTrack([[0, 7, 0, 0]], "once", 1));
        once.frame(0);
        once.frame(9);
        once.frame(10);
        expect(once.samples).toBe(2);
    });

    it("feeds a rotation and a scale before the float curves, and a z to the pose", () => {
        const clip: UiClip = {
            name: "c",
            length: 1,
            wrap: 1,
            tracks: [
                { node: 1, prop: "sizeDelta.x", keys: [[0, 7, 0, 0]] },
                { node: 1, prop: "localPosition.z", keys: [[0, 4, 0, 0]] },
                { node: 0, prop: "localScale.x", keys: [[0, 2, 0, 0]] },
            ],
        };
        const far = node({ parent: 0, anchorMin: [0.37, 0.5], anchorMax: [0.37, 0.5], anchoredPosition: [1e-3, 0] });
        const d = docOf([node({ sizeDelta: [1000.7, 50] }), far], [clip]);
        const pose = new RectMemory(d).pose(clip, 0, [], VIEW);
        expect(pose[1].z).toBe(4);
        expect(pose[1].sizeDelta[0]).toBe(7);
        expect(bits(pose[1].anchoredPosition[0])).not.toBe(bits(1e-3));
        const still = docOf([node({ sizeDelta: [1000.7, 50] }), far], [{ ...clip, tracks: clip.tracks.slice(0, 1) }]);
        expect(bits(new RectMemory(still).pose(still.clips[0], 0, [], VIEW)[1].anchoredPosition[0])).toBe(bits(1e-3));
    });
});

describe("RectMemory on a node whose anchored position does not survive the trip through its local position", () => {
    const root = node({ sizeDelta: [1000.7, 50] });
    const far = node({ parent: 0, anchorMin: [0.37, 0.5], anchorMax: [0.37, 0.5], anchoredPosition: [1e-3, 0] });
    const track = (n: number, prop: string, v: number) => ({ node: n, prop, keys: [[0, v, 0, 0]] as UiClip["tracks"][number]["keys"] });
    const clipOf = (name: string, tracks: UiClip["tracks"], wrap = 1): UiClip => ({ name, length: 0.5, wrap, tracks });
    const kept = (pose: { anchoredPosition: number[] }[]) => bits(pose[1].anchoredPosition[0]) === bits(1e-3);

    it("reads it back in the frame's pass after a z write, and not after a write of the z it has or of a local x", () => {
        const run = (z: number | undefined, prop: string, v: number) => {
            const clip = clipOf("c", [track(1, prop, v)]);
            return kept(new RectMemory(docOf([root, { ...far, z }], [clip])).pose(clip, 0, [], VIEW));
        };
        expect(run(undefined, "localPosition.z", 4)).toBe(false);
        expect(run(4, "localPosition.z", 4)).toBe(true);
        expect(run(undefined, "localPosition.x", 4)).toBe(true);
    });

    it("counts a rotation as a move of everything under the node, and a scale of one axis against the node's whole scale at rest", () => {
        const sized = track(1, "sizeDelta.x", 7);
        const turn = ["x", "y", "z", "w"].map((axis, k) => track(0, `rot.${axis}`, [0, 0.6, 0, 0.8][k]));
        const turned = clipOf("turned", [sized, ...turn]);
        expect(kept(new RectMemory(docOf([root, far], [turned])).pose(turned, 0, [], VIEW))).toBe(false);
        const stretched = clipOf("stretched", [sized, track(0, "localScale.x", 2)]);
        expect(kept(new RectMemory(docOf([{ ...root, scale: [2, 2, 1] }, far], [stretched])).pose(stretched, 0, [], VIEW))).toBe(true);
        expect(kept(new RectMemory(docOf([{ ...root, scale: [2, 1, 1] }, far], [stretched])).pose(stretched, 0, [], VIEW))).toBe(true);
        expect(kept(new RectMemory(docOf([root, far], [stretched])).pose(stretched, 0, [], VIEW))).toBe(false);
    });

    it("lays the roots out in the parent rect it is handed, origin and all", () => {
        const alone = { ...far, parent: null };
        const clip = clipOf("c", [track(0, "localPosition.z", 4)]);
        const d = docOf([alone], [clip]);
        const box = [VIEW.x, VIEW.y, VIEW.w, VIEW.h] as unknown as Box;
        const back = anchoredAt(box, d.nodes[0], localXY(box, d.nodes[0]))[0];
        expect(bits(back)).not.toBe(bits(1e-3));
        expect(new RectMemory(d).pose(clip, 0, [], VIEW)[0].anchoredPosition[0]).toBe(back);
        const shifted = { ...VIEW, x: 3000 };
        expect(new RectMemory(d).pose(clip, 0, [], shifted)[0].anchoredPosition[0]).not.toBe(back);
    });

    it("writes the entry's sample before a player's, as the client's frame does", () => {
        const entry = clipOf("entry", [track(0, "localScale.x", 2)]);
        const played = clipOf("played", [track(1, "sizeDelta.x", 7)], 2);
        const d = docOf([root, far], [entry, played]);
        const p = new ClipPlayer(played);
        p.frame(0);
        expect(kept(new RectMemory(d).pose(entry, 0, [p], VIEW))).toBe(false);
    });

    it("reads a moved node back in that frame's pass, takes a player's last sample on the frame it stops, and nothing from it after", () => {
        const once = clipOf("once", [track(1, "anchoredPosition.x", 1e-3)], 0);
        const entry: UiClip = {
            name: "entry",
            length: 4,
            wrap: 1,
            tracks: [
                {
                    node: 0,
                    prop: "localScale.x",
                    keys: [
                        [0, 1, null, null],
                        [2, 3, null, null],
                    ],
                },
                track(1, "sizeDelta.x", 7),
            ],
        };
        const d = docOf([root, { ...far, anchoredPosition: [5, 0] }], [entry, once]);
        const memory = new RectMemory(d);
        const p = new ClipPlayer(once);
        const at = (now: number) => {
            p.frame(now);
            return memory.pose(entry, now, [p], VIEW);
        };
        expect(kept(at(0))).toBe(false);
        expect(kept(at(1))).toBe(true);
        expect(p.state.enabled).toBe(false);
        const back = at(2)[1].anchoredPosition[0];
        expect(bits(back)).not.toBe(bits(1e-3));
        expect(at(3)[1].anchoredPosition[0]).toBe(back);
    });
});

describe("layoutUi in the client's single precision", () => {
    it("rounds every step of the rect arithmetic to a single, in the client's order", () => {
        const d = docOf([node({ anchorMin: [0.1, 0.3], anchorMax: [0.7, 0.9], anchoredPosition: [12.3, -4.5], sizeDelta: [33.3, 7.7], pivot: [0.3, 0.6] })], []);
        const p = layoutUi(d, poseAt(d, null, 0), VIEW)[0];
        const fr = Math.fround;
        const lo = fr(-640 + fr(1280 * fr(0.1)));
        const hi = fr(-640 + fr(1280 * fr(0.7)));
        const w = fr(fr(33.3) + fr(hi - lo));
        expect(p.rect.w).toBe(w);
        expect(p.rect.x).toBe(-fr(w * fr(0.3)));
        expect(p.world[4]).toBe(fr(fr(lo + fr(12.3)) + fr(fr(hi - lo) * fr(0.3))));
        expect(p.world[4]).not.toBe(-640 + 1280 * 0.1 + (1280 * 0.7 - 1280 * 0.1) * 0.3 + 12.3);
    });

    it("takes the rect the root sits in as singles", () => {
        const d = docOf([node({ anchorMin: [0.3, 0.3], anchorMax: [0.9, 0.9] })], []);
        const odd: Box = [0.3, 0.7, 333.3, 77.7];
        const single = odd.map(Math.fround) as unknown as Box;
        const got = layoutUi(d, poseAt(d, null, 0), { x: odd[0], y: odd[1], w: odd[2], h: odd[3] })[0].rect;
        expect([got.x, got.y, got.w, got.h]).toEqual(rectOf(single, d.nodes[0]));
        expect([got.x, got.y, got.w, got.h]).not.toEqual(rectOf(odd, d.nodes[0]));
    });
});
