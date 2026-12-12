import { describe, expect, it } from "vitest";
import type { CharacterSprite } from "#/types/generated/CharacterSprite";
import { applyEvent, createSim, finishBlocking, stepSim } from "./clockSim";
import { axisScale, backOf, drawnOf, foreOf, rotateBy, type SlotEvent, slotSeedsOf } from "./slotSim";

const SPRITE = { bodyUrl: "/x.png", faceUrl: null } as unknown as CharacterSprite;
type Ev = SlotEvent extends infer E ? (E extends SlotEvent ? Omit<E, "slot"> : never) : never;
const ev = (e: Ev): SlotEvent => ({ slot: "m", ...e }) as SlotEvent;
const swap = (at: number, name: string, sec: number, extra: Partial<Extract<SlotEvent, { kind: "slotSet" }>> = {}) => ev({ at, kind: "slotSet", mode: "swap", name, sprite: SPRITE, rgb: 1, alphaFrom: 0, alphaTo: 1, sec, resetPos: false, blocking: false, ...extra });

function rng(seed: number) {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/**
 * `AVGCharacterSlot` frame by frame. FACT: swap and kills (`Set`, `_LoadImage`, `_GenBackImageTween`
 *), the back image hidden on its fade's completion, a bare clean resetting the slot when its OWN
 * tween completes or at once with no duration (`_DoCleanSlot`), a load copying the hub's rect onto
 * the image (`AssignLocalSettings`), a zero-length colour landing after the batch.
 * INFERENCE (DOTween): tweens write in creation order and read their start at the first update; the newer of two wins.
 */
function reference(events: SlotEvent[], endMs: number, frameMs = 10) {
    type T = { n: number; start: number; sec: number; writes: string; outQuad: boolean; from: { rgb: number; a: number } | null; to: { rgb: number; a: number }; hides: boolean; done: boolean };
    type P = { n: number; start: number; sec: number; from: { x: number; y: number } | null; to: { x: number; y: number }; done: boolean };
    type Z = { n: number; start: number; sec: number; from: number; to: number; done: boolean };
    type I = { on: boolean; name?: string; rgb: number; alpha: number; scale: number; tweens: (T & { resets?: boolean })[]; zooms: Z[] };
    const imgs: [I, I] = [
        { on: false, rgb: 1, alpha: 0, scale: 1, tweens: [], zooms: [] },
        { on: false, rgb: 1, alpha: 0, scale: 1, tweens: [], zooms: [] },
    ];
    const reset = () => {
        foreAt = 1 - foreAt;
        for (const img of imgs) {
            for (const w of img.tweens) w.done = true;
            Object.assign(img, { on: false, name: undefined, alpha: 0 });
        }
        x = 0;
        y = 0;
        for (const p of pos) p.done = true;
    };
    let foreAt = 0;
    let x = 0;
    let y = 0;
    const pos: P[] = [];
    let n = 0;
    let i = 0;
    let t = 0;
    const runJobs = (fresh: number) => {
        const jobs: Array<{ n: number; run: () => void }> = [];
        for (const img of imgs)
            for (const w of img.tweens)
                jobs.push({
                    n: w.n,
                    run: () => {
                        if (w.done || t < w.start) return;
                        w.from ??= { rgb: img.rgb, a: img.alpha };
                        const u = w.sec > 0 ? Math.min(1, (t - w.start) / (w.sec * 1000)) : 1;
                        const k = w.outQuad ? u * (2 - u) : u;
                        if (w.writes !== "a") img.rgb = w.from.rgb + (w.to.rgb - w.from.rgb) * k;
                        if (w.writes !== "rgb") img.alpha = w.from.a + (w.to.a - w.from.a) * k;
                        if (u >= 1) {
                            w.done = true;
                            if (w.hides && imgs[1 - foreAt] === img) img.on = false;
                            if (w.resets) reset();
                        }
                    },
                });
        for (const img of imgs)
            for (const z of img.zooms)
                jobs.push({
                    n: z.n,
                    run: () => {
                        if (z.done || t < z.start) return;
                        const u = z.sec > 0 ? Math.min(1, (t - z.start) / (z.sec * 1000)) : 1;
                        img.scale = z.from + (z.to - z.from) * u;
                        if (u >= 1) z.done = true;
                    },
                });
        for (const p of pos)
            jobs.push({
                n: p.n,
                run: () => {
                    if (p.done || t < p.start) return;
                    p.from ??= { x, y };
                    const u = Math.min(1, (t - p.start) / (p.sec * 1000));
                    const k = 1 - (1 - u) ** 3;
                    x = p.from.x + (p.to.x - p.from.x) * k;
                    y = p.from.y + (p.to.y - p.from.y) * k;
                    if (u >= 1) p.done = true;
                },
            });
        for (const j of jobs.sort((p, q) => p.n - q.n)) if (j.n > fresh) j.run();
    };
    // Commands run after the frame's update; the tweens they create first update when that instant is over, before the next frame's writes.
    let fresh = -1;
    let freshAt = 0;
    for (; t <= endMs; t += frameMs) {
        if (fresh >= 0) {
            const frameAt = t;
            t = freshAt;
            runJobs(fresh);
            t = frameAt;
            fresh = -1;
        }
        runJobs(0);
        const before = n;
        while (i < events.length && events[i].at * 1000 <= t) {
            const e = events[i++];
            if (e.kind === "slotSet" && e.reset && e.sec <= 0) reset();
            else if (e.kind === "slotZoom") {
                const fore = imgs[foreAt];
                fore.zooms.push({ n: ++n, start: t, sec: e.sec, from: fore.scale, to: e.scale, done: false });
            } else if (e.kind === "slotSet") {
                const old = imgs[foreAt];
                foreAt = 1 - foreAt;
                const fore = imgs[foreAt];
                for (const w of fore.tweens) w.done = true;
                fore.rgb = 1;
                if (e.mode === "swap") {
                    Object.assign(fore, { on: true, name: e.name, alpha: e.alphaFrom, scale: 1 });
                    fore.tweens.push({ n: ++n, start: t, sec: e.sec, writes: "rgba", outQuad: false, from: null, to: { rgb: e.rgb, a: e.alphaTo }, hides: false, done: false });
                } else {
                    Object.assign(fore, { on: false, name: undefined, alpha: 0 });
                    if (e.reset) fore.tweens.push({ n: ++n, start: t, sec: e.sec, writes: "a", outQuad: false, from: null, to: { rgb: 1, a: 0 }, hides: false, done: false, resets: true });
                }
                for (const w of old.tweens) w.done = true;
                old.tweens.push({ n: ++n, start: t, sec: e.sec, writes: "a", outQuad: false, from: null, to: { rgb: 1, a: 0 }, hides: true, done: false });
            } else if (e.kind === "slotColor") {
                const fore = imgs[foreAt];
                if (e.sec > 0) fore.tweens.push({ n: ++n, start: t, sec: e.sec, writes: "rgb", outQuad: true, from: null, to: { rgb: e.rgb, a: 0 }, hides: false, done: false });
                else fore.rgb = e.rgb;
            } else if (e.kind === "slotMove") {
                const to = e.mode === "rel" ? { x: x + (e.x ?? 0), y: y + (e.y ?? 0) } : { x: e.x ?? x, y: e.y ?? y };
                if (e.sec <= 0) [x, y] = [to.x, to.y];
                else pos.push({ n: ++n, start: t, sec: e.sec, from: null, to, done: false });
            }
        }
        if (n > before) [fresh, freshAt] = [before, t];
    }
    return { drawn: [imgs[1 - foreAt], imgs[foreAt]].filter((m) => m.on).map((m) => ({ name: m.name, rgb: m.rgb, alpha: m.alpha, scale: m.scale })), x, y };
}

describe("character slots against a frame-by-frame `AVGCharacterSlot` reference", () => {
    it("agrees on 300 random swap/clear/clean/colour/move/zoom sequences, mid-run and at the end", () => {
        for (let seed = 1; seed <= 300; seed++) {
            const r = rng(seed * 17);
            const events: SlotEvent[] = [];
            let at = 0;
            for (let k = 0; k < 7; k++) {
                at = Math.round((at + Math.round(r() * 6) * 0.1) * 10) / 10;
                const sec = r() < 0.2 ? 0 : Math.round(r() * 15) / 10;
                const pick = r();
                if (pick < 0.35) events.push(swap(at, ["a", "b", "c"][Math.floor(r() * 3)], sec, { alphaFrom: r() < 0.2 ? 1 : 0, rgb: r() < 0.5 ? 1 : 0.5 }));
                else if (pick < 0.45) events.push(ev({ at, kind: "slotSet", mode: "clear", rgb: 1, alphaFrom: 0, alphaTo: 0, sec, resetPos: false, blocking: false, ...(r() < 0.5 ? { reset: true } : {}) }));
                else if (pick < 0.55) events.push(ev({ at, kind: "slotZoom", px: 0.5, py: 0.5, scale: Math.round(r() * 20) / 10, sec, blocking: false }));
                else if (pick < 0.65) events.push(ev({ at, kind: "slotColor", rgb: r() < 0.5 ? 1 : 0.5, sec, blocking: false }));
                else events.push(ev({ at, kind: "slotMove", mode: r() < 0.6 ? "rel" : "abs", x: Math.round(r() * 200) - 100, y: Math.round(r() * 60), sec, blocking: false }));
            }
            for (const end of [400, 1300, 2700, 9000]) {
                const sim = createSim();
                for (const e of events) if (e.at * 1000 <= end) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, end);
                const ref = reference(events, end);
                const slot = sim.slots.slots.m;
                const got = slot ? drawnOf(slot).map((m) => ({ name: m.name, rgb: m.rgb, alpha: m.alpha, scale: m.scale })) : [];
                expect(
                    got.map((g) => g.name),
                    `seed ${seed} t ${end}`,
                ).toEqual(ref.drawn.map((g) => g.name));
                for (const [k, g] of got.entries()) {
                    expect(g.alpha, `seed ${seed} t ${end} alpha #${k}`).toBeCloseTo(ref.drawn[k].alpha, 6);
                    expect(g.rgb, `seed ${seed} t ${end} rgb #${k}`).toBeCloseTo(ref.drawn[k].rgb, 6);
                    expect(g.scale, `seed ${seed} t ${end} scale #${k}`).toBeCloseTo(ref.drawn[k].scale, 6);
                }
                expect(slot?.x ?? 0, `seed ${seed} t ${end} x`).toBeCloseTo(ref.x, 6);
                expect(slot?.y ?? 0, `seed ${seed} t ${end} y`).toBeCloseTo(ref.y, 6);
            }
        }
    });
});

describe("character slot rules", () => {
    it("a second [character] mid-crossfade kills both tweens: the old fore fades from its live alpha, the new starts from 0", () => {
        const sim = createSim();
        applyEvent(sim, swap(0, "a", 0), 0);
        applyEvent(sim, swap(1, "b", 2), 1000);
        stepSim(sim, 2000);
        applyEvent(sim, swap(2, "c", 2), 2000);
        const slot = sim.slots.slots.m;
        if (!slot) throw new Error("no slot");
        expect(backOf(slot).name).toBe("b");
        expect(backOf(slot).alpha).toBeCloseTo(0.5, 6);
        expect(foreOf(slot).alpha).toBe(0);
        stepSim(sim, 3000);
        expect(backOf(slot).alpha).toBeCloseTo(0.25, 6);
        expect(foreOf(slot).alpha).toBeCloseTo(0.5, 6);
        stepSim(sim, 4100);
        expect(drawnOf(slot).map((m) => m.name)).toEqual(["c"]);
    });

    it("the same name with a new focus tweens the colour only, OutQuad from the live colour, without a kill", () => {
        const sim = createSim();
        applyEvent(sim, swap(0, "a", 0), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotColor", rgb: 0.5, sec: 2, blocking: false }), 0);
        stepSim(sim, 1000);
        expect(foreOf(sim.slots.slots.m as never).rgb).toBeCloseTo(1 - 0.5 * 0.75, 6);
    });

    it("move during move: the newer wins while both run, then the older takes over and ends at its own target", () => {
        const sim = createSim();
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "rel", x: 100, y: 0, sec: 4, blocking: false }), 0);
        stepSim(sim, 1000);
        const mid = sim.slots.slots.m?.x ?? 0;
        applyEvent(sim, ev({ at: 1, kind: "slotMove", mode: "rel", x: 300, y: 0, sec: 1, blocking: false }), 1000);
        stepSim(sim, 2000);
        expect(sim.slots.slots.m?.x).toBeCloseTo(mid + 300, 6);
        stepSim(sim, 5000);
        expect(sim.slots.slots.m?.x).toBeCloseTo(100, 6);
    });

    it("[charslot] delay: the new sprite waits in the Sequence, the old one starts fading at once", () => {
        const sim = createSim();
        applyEvent(sim, swap(0, "a", 0), 0);
        stepSim(sim, 100);
        applyEvent(sim, ev({ at: 1, kind: "slotSeq", end: true, blocking: false }), 1000);
        applyEvent(sim, swap(1, "b", 1, { seq: { delay: 1 } }), 1000);
        stepSim(sim, 1500);
        const slot = sim.slots.slots.m as never;
        expect(backOf(slot).alpha).toBeCloseTo(0.5, 6);
        expect(foreOf(slot).alpha).toBe(0);
        stepSim(sim, 2500);
        expect(foreOf(slot).alpha).toBeCloseTo(0.5, 6);
    });

    it("[charslot] while the slot's Sequence still runs: the insert is refused, so the tween plays at once with its delay ignored", () => {
        const sim = createSim();
        applyEvent(sim, ev({ at: 0, kind: "slotSeq", end: true, blocking: false }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "fromTo", fromX: 0, fromY: 0, x: 100, y: 0, sec: 4, seq: { delay: 0 }, blocking: false }), 0);
        applyEvent(sim, ev({ at: 1, kind: "slotSeq", end: true, blocking: false }), 1000);
        applyEvent(sim, ev({ at: 1, kind: "slotMove", mode: "fromTo", fromX: 0, fromY: 0, x: -100, y: 0, sec: 1, seq: { delay: 2 }, blocking: false }), 1000);
        stepSim(sim, 1500);
        expect(sim.slots.slots.m?.x).toBeLessThan(-50);
    });

    it("after an `end=false` charslot completes, every later one on that slot plays at once", () => {
        const sim = createSim();
        applyEvent(sim, ev({ at: 0, kind: "slotSeq", end: false, blocking: false }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "fromTo", fromX: 0, fromY: 0, x: 10, y: 0, sec: 0.5, seq: { delay: 0 }, blocking: false }), 0);
        stepSim(sim, 5000);
        applyEvent(sim, ev({ at: 5, kind: "slotSeq", end: true, blocking: false }), 5000);
        applyEvent(sim, ev({ at: 5, kind: "slotMove", mode: "fromTo", fromX: 0, fromY: 0, x: 100, y: 0, sec: 1, seq: { delay: 3 }, blocking: false }), 5000);
        stepSim(sim, 6000);
        expect(sim.slots.slots.m?.x).toBe(100);
    });

    it("a jump lands at the live position plus its offset, hopping on the way; a shake rides its own container and ends where it began", () => {
        const sim = createSim();
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "abs", x: 50, y: 0, sec: 0, blocking: false }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotJump", x: 100, y: 0, power: 40, times: 1, sec: 1, blocking: false }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotShake", power: 10, times: 10, randomness: 90, sec: 1, seed: 1, blocking: false }), 0);
        stepSim(sim, 250);
        const slot = sim.slots.slots.m as never as { x: number; y: number; sx: number; sy: number };
        expect(slot.y).toBeGreaterThan(10);
        expect(Math.hypot(slot.sx, slot.sy)).toBeGreaterThan(0);
        stepSim(sim, 1100);
        expect([slot.x, slot.y, slot.sx, slot.sy]).toEqual([150, 0, 0, 0]);
    });

    it("a zoom stays on the image it ran on until that image is loaded again, which copies the hub's rect (`AssignLocalSettings`)", () => {
        const sim = createSim();
        applyEvent(sim, swap(0, "a", 0), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotZoom", px: 0.2, py: 0.8, scale: 1.5, sec: 1, blocking: false }), 0);
        stepSim(sim, 2000);
        applyEvent(sim, swap(2, "b", 1), 2000);
        const slot = sim.slots.slots.m as never;
        expect(foreOf(slot).scale).toBe(1);
        expect(backOf(slot).scale).toBe(1.5);
        applyEvent(sim, swap(4, "c", 1), 4000);
        expect(foreOf(slot).scale).toBe(1);
    });

    it("a zero-length set followed by a command one frame later, as after a blocking one, agrees with the reference: the colour lands first", () => {
        const events: SlotEvent[] = [swap(0, "a", 0, { rgb: 1 }), ev({ at: 0.01, kind: "slotColor", rgb: 0.5, sec: 0, blocking: false })];
        const sim = createSim();
        for (const e of events) applyEvent(sim, e, e.at * 1000);
        stepSim(sim, 100);
        expect(foreOf(sim.slots.slots.m as never).rgb).toBe(0.5);
        expect(reference(events, 100).drawn[0].rgb).toBe(0.5);
    });

    it("a landing carries a Sequence left dead by `end=false`: the next charslot plays at once, delay ignored", () => {
        const sim = createSim({ slots: slotSeedsOf({ slots: {}, slotSeqDead: ["m"] }) });
        applyEvent(sim, ev({ at: 1, kind: "slotSeq", end: true, blocking: false }), 1000);
        applyEvent(sim, ev({ at: 1, kind: "slotMove", mode: "fromTo", fromX: 0, fromY: 0, x: 100, y: 0, sec: 1, seq: { delay: 3 }, blocking: false }), 1000);
        stepSim(sim, 2100);
        expect(sim.slots.slots.m?.x).toBe(100);
    });

    it("finished tweens are pruned: 3,000 swaps on one slot leave a handful", () => {
        const sim = createSim();
        for (let n = 0; n < 3000; n++) applyEvent(sim, swap(n, n % 2 ? "a" : "b", 0.2), n * 1000);
        stepSim(sim, 3001000);
        const slot = sim.slots.slots.m as never as { a: { tweens: unknown[] }; b: { tweens: unknown[] }; pos: unknown[] };
        expect(slot.a.tweens.length + slot.b.tweens.length + slot.pos.length).toBeLessThanOrEqual(2);
    });

    it("a skipped wait finishes a blocking crossfade and leaves a free move running; reduced motion is instant", () => {
        const sim = createSim();
        applyEvent(sim, swap(0, "a", 4, { blocking: true }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "rel", x: 100, y: 0, sec: 4, blocking: false }), 0);
        finishBlocking(sim, 1000);
        const slot = sim.slots.slots.m as never;
        expect(foreOf(slot).alpha).toBe(1);
        expect((slot as { x: number }).x).toBeLessThan(100);
        const instant = createSim({}, true);
        applyEvent(instant, swap(0, "a", 4), 0);
        stepSim(instant, 1);
        expect(foreOf(instant.slots.slots.m as never).alpha).toBe(1);
    });
});

describe("2.8.01 `[charslot]` angle, x/y and axis scale on `_offset`", () => {
    it("`CreateRotateTween`: the signed shortest turn, forced clockwise without `inverse` and counter-clockwise with it, plus whole circles", () => {
        expect(rotateBy(0, 90, false, 0)).toBe(-270);
        expect(rotateBy(0, 90, true, 0)).toBe(90);
        expect(rotateBy(0, -2.3, false, 0)).toBeCloseTo(-2.3, 6);
        expect(rotateBy(0, -2.3, true, 0)).toBeCloseTo(357.7, 6);
        expect(rotateBy(0, 360, true, 1)).toBe(360);
        expect(rotateBy(0, 360, false, 1)).toBe(-360);
        expect(rotateBy(720 + 10, 10, false, 2)).toBe(-720);
        expect(axisScale(0)).toBe(1e-4);
        expect(axisScale(-1)).toBe(-1);
    });

    it("a timed angle is a linear turn in the slot's Sequence at its delay; zero duration sets the angle at once", () => {
        const sim = createSim();
        applyEvent(sim, ev({ at: 0, kind: "slotSeq", end: true, blocking: false }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotRotate", angle: 90, inverse: true, circles: 1, sec: 2, seq: { delay: 1 }, blocking: false }), 0);
        stepSim(sim, 1000);
        expect(sim.slots.slots.m?.rot).toBe(0);
        stepSim(sim, 2000);
        expect(sim.slots.slots.m?.rot).toBeCloseTo(225, 6);
        stepSim(sim, 3500);
        expect(sim.slots.slots.m?.rot).toBe(450);
        applyEvent(sim, ev({ at: 4, kind: "slotRotate", angle: -7.4, inverse: false, circles: 0, sec: 0, blocking: false }), 4000);
        expect(sim.slots.slots.m?.rot).toBe(-7.4);
    });

    it("x/y keep the axis not given (`SetCharPos` reads the live `_offset`); axis scale is instant, and a [character] swap or a clean resets it", () => {
        const sim = createSim();
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "abs", x: 40, y: null, sec: 0, blocking: false }), 0);
        applyEvent(sim, ev({ at: 0, kind: "slotMove", mode: "abs", x: null, y: -50, sec: 0, blocking: false }), 0);
        expect([sim.slots.slots.m?.x, sim.slots.slots.m?.y]).toEqual([40, -50]);
        applyEvent(sim, ev({ at: 0, kind: "slotAxis", x: -1, y: null }), 0);
        expect([sim.slots.slots.m?.ax, sim.slots.slots.m?.ay]).toEqual([-1, 1]);
        applyEvent(sim, swap(1, "a", 0, { resetPos: false }), 1000);
        expect(sim.slots.slots.m?.ax).toBe(-1);
        applyEvent(sim, swap(2, "b", 0, { resetPos: true }), 2000);
        expect(sim.slots.slots.m?.ax).toBe(1);
        applyEvent(sim, ev({ at: 3, kind: "slotAxis", x: 2, y: 0 }), 3000);
        applyEvent(sim, ev({ at: 3, kind: "slotRotate", angle: 30, inverse: false, circles: 0, sec: 0, blocking: false }), 3000);
        applyEvent(sim, ev({ at: 3, kind: "slotSet", mode: "clear", rgb: 1, alphaFrom: 1, alphaTo: 0, sec: 0, resetPos: false, blocking: false, reset: true }), 3000);
        expect([sim.slots.slots.m?.ax, sim.slots.slots.m?.ay, sim.slots.slots.m?.rot]).toEqual([1, 1, 0]);
    });
});
