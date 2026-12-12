import { describe, expect, it } from "vitest";
import { KV_LINEAR, KV_OUT_QUAD, KV_STEP, KvClocked, KvMotion, KvTween, kvEase, kvFrames, kvWorld } from "./uiPrefab";
import FIX from "./uiPrefab.kvTween.fixture.json";

const W = new Float32Array(1);
const U = new Uint32Array(W.buffer);
const word = (x: number): number => {
    W[0] = x;
    return U[0];
};
const fl = (w: number): number => {
    U[0] = w;
    return W[0];
};
const f = Math.fround;

/** The kv's placement words per frame: the commands' frame sets them at once, every later frame updates the entry, the position and the scale tween in that order. */
function frames(u: (typeof FIX.uses)[number], entryEase = KV_OUT_QUAD): { pos: number[]; scale: number[]; entry: number; sample: number | null }[] {
    const [from, to, sec] = u.entry;
    const [[mx, my], ms, msec] = u.move as [[number, number], number, number];
    let pos = [f(u.pos[0]), f(u.pos[1]), 0];
    let scale = [f(u.scale), f(u.scale), 1];
    let entry = f(from);
    const clip = fl(u.clip);
    const te = new KvTween([entry], [to], sec, entryEase);
    const tp = new KvTween(pos, [mx, my, 0], msec, u.moveEase);
    const ts = new KvTween(scale, [ms, ms, 1], msec, u.moveEase);
    const out = [{ pos: pos.map(word), scale: scale.map(word), entry: word(entry), sample: word(f(clip * entry)) as number | null }];
    for (let k = 1; k < u.frames.length; k++) {
        let sample: number | null = null;
        const e = te.update(fl(u.dt));
        if (e) {
            entry = e[0];
            sample = word(f(clip * entry));
        }
        pos = tp.update(fl(u.dt)) ?? pos;
        scale = ts.update(fl(u.dt)) ?? scale;
        out.push({ pos: pos.map(word), scale: scale.map(word), entry: word(entry), sample });
    }
    return out;
}

const FRAME_MS = 1000 / 60;

/** The holder's motion read on the reader's millisecond clock: the first command's frame at its place (shown with no transition), the second command's move a few ms later on the same frame, then one read per frame. */
function clocked(u: (typeof FIX.uses)[number], origin = 1234.5, epoch: unknown = "live"): { pos: number[]; scale: number[]; entry: number; sample: number | null }[] {
    const [from, to, sec] = u.entry;
    const [[mx, my], ms, msec] = u.move as [[number, number], number, number];
    const m = new KvMotion(origin, 0, 0, 1, 1);
    m.place(u.pos[0], u.pos[1], u.scale, u.scale, 0, origin + 0.4, epoch);
    m.place(mx, my, ms, ms, msec, origin + 3.1, epoch);
    const record = { start: origin + 2.2, sec, from, to };
    const clip = fl(u.clip);
    return u.frames.map((_, k) => {
        const now = origin + k * FRAME_MS + 1;
        const p = m.at(now, epoch);
        const entry = m.entry(record, now);
        return { pos: p.pos.map(word), scale: p.scale.map(word), entry: word(entry), sample: word(f(clip * entry)) as number | null };
    });
}

describe("the animated kv's placement tweens", () => {
    it("follows every engine frame of the story uses and the Linear stress run on the reader's frame clock: place, scale, entry value and clip time", () => {
        let equal = 0;
        let total = 0;
        for (const u of FIX.uses.filter((x) => x.moveEase === KV_LINEAR)) {
            const got = clocked(u);
            u.frames.forEach((x, i) => {
                total++;
                const { sample, ...rest } = got[i];
                const want = { ...x, sample: x.sample ?? got[i].sample };
                if (JSON.stringify({ ...rest, sample }) === JSON.stringify({ pos: want.pos, scale: want.scale, entry: want.entry, sample: want.sample })) equal++;
            });
        }
        expect(total).toBe(256);
        expect(equal).toBe(total);
    });

    it("counts no update on the commands' frame and one each 60th of a second after, from any clock reading", () => {
        expect(kvFrames(100, 100)).toBe(0);
        expect(kvFrames(100, 100 + FRAME_MS - 0.01)).toBe(0);
        expect(kvFrames(100, 100 + FRAME_MS)).toBe(1);
        expect(kvFrames(100, 100 + 120 * FRAME_MS)).toBe(120);
        expect(kvFrames(100, 50)).toBe(0);
        const c = new KvClocked(0, [0], [1], 1, KV_LINEAR);
        const late = c.at(30 * FRAME_MS)[0];
        expect(c.at(10 * FRAME_MS)[0]).toBe(new KvClocked(0, [0], [1], 1, KV_LINEAR).at(10 * FRAME_MS)[0]);
        expect(c.at(30 * FRAME_MS)[0]).toBe(late);
        expect(c.end).toEqual([1]);
    });

    it("sets the place at once for no duration or an unchanged place, tweens it Linear from the live value otherwise, and lands a tween made under another simulation at its end", () => {
        const m = new KvMotion(0, 0, 0, 1, 1);
        m.place(-200, 80, 1.2, 1.2, 0, 0, "a");
        expect(m.at(0, "a")).toEqual({ pos: [-200, 80, 0], scale: [f(1.2), f(1.2), 1] });
        m.place(-200, 80, 1.2, 1.2, 5, 1, "a");
        expect(m.at(5 * FRAME_MS, "a")).toEqual({ pos: [-200, 80, 0], scale: [f(1.2), f(1.2), 1] });
        m.place(0, 0, 0.9, 0.9, 0, 10, "a");
        expect(m.at(10, "a").pos).toEqual([0, 0, 0]);
        m.place(100, 0, 0.9, 0.9, 1, 20, "a");
        const law = new KvTween([0, 0, 0], [100, 0, 0], 1, KV_LINEAR);
        for (let k = 1; k < 30; k++) law.update(KV_STEP);
        expect(m.at(20 + 30 * FRAME_MS, "a").pos).toEqual(law.update(KV_STEP));
        expect(m.at(20 + 30 * FRAME_MS, "a").scale).toEqual([f(0.9), f(0.9), 1]);
        expect(m.at(20 + 30 * FRAME_MS, "b").pos).toEqual([100, 0, 0]);
        expect(m.at(20 + 2 * FRAME_MS, "b").pos).toEqual([100, 0, 0]);
        const live = clocked(FIX.uses[0]);
        expect(clocked(FIX.uses[0], 99, "x")).toEqual(live);
    });

    it("reproduces every engine frame of the two story uses and the stress runs: place, scale, entry value and clip time", () => {
        let equal = 0;
        let total = 0;
        for (const u of FIX.uses) {
            const got = frames(u);
            u.frames.forEach((x, i) => {
                total++;
                if (JSON.stringify(got[i]) === JSON.stringify(x)) equal++;
            });
        }
        expect(equal).toBe(total);
        expect(total).toBe(336);
    });

    it("eases the entry OutQuad: a linear entry misses the clip times", () => {
        let off = 0;
        for (const u of FIX.uses) {
            const got = frames(u, KV_LINEAR);
            u.frames.forEach((x, i) => {
                if (got[i].sample !== x.sample) off++;
            });
        }
        expect(off).toBeGreaterThan(200);
    });

    it("steps at 1/60 in single precision and lands on the end value when complete", () => {
        expect(KV_STEP).toBe(fl(0x3c888889));
        const t = new KvTween([0], [0.2], KV_STEP * 2, KV_LINEAR);
        t.update(KV_STEP);
        expect(t.update(KV_STEP)).toEqual([f(0.2)]);
        expect(t.done).toBe(true);
        expect(t.update(KV_STEP)).toBeNull();
        expect(kvEase(KV_OUT_QUAD, 1, 2)).toBe(0.75);
    });

    it("reproduces every system's world position under the kv, front_part and scene scales included", () => {
        let equal = 0;
        for (const r of FIX.world) {
            const got = kvWorld(r.slice(1, 4).map(fl), fl(r[4]), r[5] === -1 ? null : fl(r[5]), r.slice(6, 9).map(fl), r.slice(9, 12).map(fl));
            if (got.map(word).join() === r.slice(12, 15).join()) equal++;
        }
        expect(equal).toBe(FIX.world.length);
        expect(equal).toBe(3840);
        expect(FIX.world.some((r) => r[5] !== -1)).toBe(true);
    });
});
