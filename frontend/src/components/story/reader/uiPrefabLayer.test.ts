/** The clock a key visual is posed by, and its place among its slot's contributions. */
import { describe, expect, it } from "vitest";
import type { Sim } from "#/lib/story/clockSim";
import type { AnimatedKv } from "#/lib/story/displays";
import { KV_OUT_QUAD, KV_STEP, KvMotion, KvTween } from "#/lib/story/uiPrefab";
import { displayOrder } from "./StageOverlays";
import { kvClock, kvOrder } from "./UiPrefabLayer";

describe("kvClock", () => {
    const fr = Math.fround;
    const kv = (entry?: AnimatedKv["entry"]): AnimatedKv => ({ id: "k", name: "n", slot: "bg" as AnimatedKv["slot"], layer: 0, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: 0, entry });
    const entry = { index: 1, from: 0, to: 0.7, sec: 2, ease: "Linear", seq: 5 };
    const length = 8.016666412353516;
    const sim = (seq: number, value: number) => ({ kvs: { k: { seq, value } }, instant: false }) as unknown as Sim;

    it("samples the entry clip at the single-precision product of its length and the tween's position, the landing position without a live tween", () => {
        const clock = (s: Sim | null) => kvClock(kv(entry), () => s, [null, 2], [1, 2, length])(0);
        expect(clock(sim(5, 0.3))).toMatchObject({ clip: 2, t: fr(fr(length) * fr(0.3)) });
        expect(clock(sim(4, 0.3)).t).toBe(fr(fr(length) * fr(0.7)));
        expect(clock(null).t).toBe(fr(fr(length) * fr(0.7)));
        expect(clock(sim(5, 0.3)).t).not.toBe(length * 0.3);
    });

    it("with the holder's motion reads the entry tween on its frame grid at the clock's now, the stored value once a skip cut it, and hands the root's place", () => {
        const motion = new KvMotion(1000, -200, 80, 1.2, 1.2);
        const tween: { start: number; sec: number; from: number; to: number; curve: (u: number) => number; blocking: boolean; done: boolean; cut?: true } = { start: 1000, sec: 2, from: 0, to: 0.7, curve: (u) => u, blocking: true, done: false };
        const s = { kvs: { k: { seq: 5, value: 0.3, tween } }, instant: false } as unknown as Sim;
        const clock = kvClock(kv(entry), () => s, [null, 2], [1, 2, length], motion);
        const law = new KvTween([0], [0.7], 2, KV_OUT_QUAD);
        for (let k = 1; k < 60; k++) law.update(KV_STEP);
        const at = clock(1000 + 60 * (1000 / 60));
        expect(at.t).toBe(fr(fr(length) * fr((law.update(KV_STEP) as number[])[0])));
        expect(at.place).toEqual({ pos: [-200, 80, 0], scale: [fr(1.2), fr(1.2), 1] });
        tween.cut = true;
        expect(clock(1000 + 60 * (1000 / 60)).t).toBe(fr(fr(length) * fr(0.3)));
    });

    it("poses no clip without an entry or without the clip the entry names", () => {
        expect(kvClock(kv(), () => null, [0], [3])(0)).toMatchObject({ clip: null, t: 0 });
        expect(kvClock(kv(entry), () => null, [0], [3])(0)).toMatchObject({ clip: null, t: 0 });
    });
});

describe("a slot's contributions", () => {
    it("draws its pictures, then its key visuals, then its display effects (order 2), each by layer and then arrival", () => {
        const orders = [displayOrder({ layer: 1, seq: 9 }), displayOrder({ layer: 2, seq: 3 }), kvOrder({ layer: 0, seq: 50 }), kvOrder({ layer: 1, seq: 2 }), kvOrder({ layer: 1, seq: 7 }), 2];
        expect([...orders].sort((a, b) => a - b)).toEqual(orders);
        expect(orders.slice(0, 2).every((o) => o >= 0 && o < 1)).toBe(true);
        expect(orders.slice(2, 5).every((o) => o > 1 && o < 2)).toBe(true);
    });
});
