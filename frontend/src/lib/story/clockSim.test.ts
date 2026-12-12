import { describe, expect, it } from "vitest";
import type { StoryScript } from "#/types/generated/StoryScript";
import { applyEvent, type ClockEvent, createSim, finishBlocking, objectsOf, type Pose, running, stepSim } from "./clockSim";
import { easeCurve } from "./ease";
import { createEngine } from "./engine";

const ZERO: Pose = { x: 0, y: 0, xScale: 1, yScale: 1 };

/** A frame-by-frame DOTween written from the client's own tween rules, kept apart from `clockSim.ts`. */
function reference(events: ClockEvent[], endMs: number, frameMs = 10): Pose | undefined {
    type T = { start: number; sec: number; ease?: string; from: Pose; to: Pose; done: boolean };
    let front: { url: string; pose: Pose; tweens: T[] } | null = null;
    let i = 0;
    const write = (t: number) => {
        if (!front) return;
        for (const w of front.tweens) {
            if (w.done) continue;
            const u = w.sec > 0 ? (t - w.start) / (w.sec * 1000) : 1;
            if (u >= 1) {
                front.pose = { ...w.to };
                w.done = true;
                continue;
            }
            const k = (easeCurve(w.ease ?? "linear") ?? ((p: number) => p))(u);
            front.pose = { x: w.from.x + (w.to.x - w.from.x) * k, y: w.from.y + (w.to.y - w.from.y) * k, xScale: w.from.xScale + (w.to.xScale - w.from.xScale) * k, yScale: w.from.yScale + (w.to.yScale - w.from.yScale) * k };
        }
    };
    // `DoExecuteCommands` is a coroutine, resumed after every Update, so a command reads what DOTween wrote this frame.
    for (let t = 0; t <= endMs; t += frameMs) {
        write(t);
        while (i < events.length && events[i].at * 1000 <= t) {
            const e = events[i++];
            if (e.kind === "show") front = { url: e.url, pose: { ...e.pose }, tweens: [] };
            else if (e.kind === "tween" && front) {
                const live = front.pose;
                const fill = (v: Partial<Pose>): Pose => ({ x: v.x ?? live.x, y: v.y ?? live.y, xScale: v.xScale ?? live.xScale, yScale: v.yScale ?? live.yScale });
                const from = fill(e.from);
                const to = fill(e.to);
                // A zero duration is `Complete` at once; otherwise the new tween writes its from-value this frame.
                front.pose = e.sec > 0 ? from : to;
                front.tweens.push({ start: t, sec: e.sec, ease: e.ease, from, to, done: e.sec <= 0 });
            }
        }
    }
    return front?.pose;
}

/** `_ExecuteImage` frame by frame: DOKill the back object, swap, one linear DOFade (new front 0 to 1, or the old front to 0 on a failed load), each OnComplete resetting the back. */
function fadeReference(events: ClockEvent[], endMs: number, frameMs = 10) {
    type F = { start: number; sec: number; from: number; to: number; done: boolean };
    type O = { url: string; alpha: number; fades: F[] };
    let front: O | null = null;
    let back: O | null = null;
    let i = 0;
    for (let t = 0; t <= endMs; t += frameMs) {
        const all: { o: O; f: F }[] = [front, back].flatMap((o: O | null) => (o ? o.fades.map((f) => ({ o, f })) : [])).sort((p, q) => p.f.start - q.f.start);
        for (const { o, f } of all) {
            if (f.done || (o !== front && o !== back)) continue;
            const u = (t - f.start) / (f.sec * 1000);
            if (u >= 1) {
                o.alpha = f.to;
                f.done = true;
                back = null;
            } else o.alpha = f.from + (f.to - f.from) * u;
        }
        while (i < events.length && events[i].at * 1000 <= t) {
            const e = events[i++];
            if (e.kind !== "show" && e.kind !== "hide") continue;
            back = front;
            front = e.kind === "show" ? { url: e.url, alpha: 0, fades: [] } : null;
            const o = front ?? back;
            const sec = e.sec ?? 0;
            const to = e.kind === "show" ? 1 : 0;
            if (!o) back = null;
            else if (sec <= 0) {
                o.alpha = to;
                back = null;
            } else o.fades.push({ start: t, sec, from: o.alpha, to, done: false });
        }
    }
    return [back, front].filter((o): o is O => o !== null).map((o) => ({ url: o.url, alpha: o.alpha }));
}

/** `_ExecuteCurtain` frame by frame: live alpha read, from-size and alpha 1 at once, then a Sequence of `delay` and OutQuad tweens that nothing kills. */
function curtainReference(events: ClockEvent[], endMs: number, frameMs = 10) {
    type T = { prop: "fill" | "alpha"; start: number; sec: number; from: number; to: number; done: boolean };
    const cs: Record<number, { fill: number; alpha: number; tweens: T[] }> = {};
    const outQuad = easeCurve("OutQuad") ?? ((u: number) => u);
    let i = 0;
    for (let t = 0; t <= endMs; t += frameMs) {
        for (const c of Object.values(cs))
            for (const w of c.tweens) {
                if (w.done || t < w.start) continue;
                const u = (t - w.start) / (w.sec * 1000);
                c[w.prop] = u >= 1 ? w.to : w.from + (w.to - w.from) * outQuad(u);
                if (u >= 1) w.done = true;
            }
        while (i < events.length && events[i].at * 1000 <= t) {
            const e = events[i++];
            if (e.kind !== "curtain") continue;
            cs[e.direction] ??= { fill: 0, alpha: 1, tweens: [] };
            const c = cs[e.direction];
            const live = c.alpha;
            c.fill = e.fillFrom;
            c.alpha = 1;
            if (e.sec <= 0) {
                c.fill = e.fillTo;
                if (e.alphaTo >= 0) c.alpha = e.alphaTo;
                continue;
            }
            if (e.alphaTo >= 0) {
                c.alpha = e.alphaFrom ?? live;
                c.tweens.push({ prop: "alpha", start: t + e.delay * 1000, sec: e.sec, from: c.alpha, to: e.alphaTo, done: false });
            }
            c.tweens.push({ prop: "fill", start: t + e.delay * 1000, sec: e.sec, from: e.fillFrom, to: e.fillTo, done: false });
        }
    }
    return cs;
}

function rng(seed: number) {
    let a = seed;
    return () => {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function randomEvents(r: () => number): ClockEvent[] {
    const out: ClockEvent[] = [{ at: 0, kind: "show", target: "image", url: "/a.png", pose: { ...ZERO, x: Math.round(r() * 100) } }];
    let at = 0;
    for (let n = 0; n < 6; n++) {
        at = Math.round((at + Math.round(r() * 3) * 0.1) * 10) / 10;
        if (r() < 0.15) out.push({ at, kind: "show", target: "image", url: r() < 0.5 ? "/a.png" : "/b.png", pose: { ...ZERO, x: Math.round(r() * 200) } });
        else {
            const pick = (): Partial<Pose> => Object.fromEntries((["x", "y", "xScale"] as const).filter(() => r() < 0.5).map((k) => [k, Math.round(r() * 400) / (k === "xScale" ? 100 : 1)]));
            out.push({ at, kind: "tween", target: "image", from: r() < 0.3 ? pick() : {}, to: pick(), sec: Math.round(r() * 20) / 10, ease: r() < 0.5 ? undefined : "OutQuad", loop: false, blocking: false });
        }
    }
    return out;
}

describe("clockSim against a frame-by-frame DOTween reference", () => {
    it("agrees on 300 random command sequences, mid-run and at the end", () => {
        for (let seed = 1; seed <= 300; seed++) {
            const events = randomEvents(rng(seed));
            for (const end of [700, 1500, 6000]) {
                const sim = createSim();
                for (const e of events) if (e.at * 1000 <= end) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, end);
                const ref = reference(events, end);
                const got = sim.layers.image.front?.pose;
                for (const k of ["x", "y", "xScale", "yScale"] as const) expect(got?.[k], `seed ${seed} t ${end} ${k}`).toBeCloseTo(ref?.[k] ?? Number.NaN, 6);
            }
        }
    });

    it("crossfades agree with the frame-by-frame `_ExecuteImage` reference on 300 random show/hide sequences", () => {
        for (let seed = 1; seed <= 300; seed++) {
            const r = rng(seed * 13);
            const events: ClockEvent[] = [];
            let at = 0;
            for (let n = 0; n < 6; n++) {
                at = Math.round((at + Math.round(r() * 8) * 0.1) * 10) / 10;
                const sec = r() < 0.2 ? 0 : Math.round(r() * 15) / 10;
                events.push(r() < 0.25 ? { at, kind: "hide", target: "image", sec, blocking: false } : { at, kind: "show", target: "image", url: r() < 0.5 ? "/a.png" : "/b.png", pose: ZERO, sec, blocking: false });
            }
            for (const end of [500, 1500, 3000, 9000]) {
                const sim = createSim();
                for (const e of events) if (e.at * 1000 <= end) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, end);
                const got = objectsOf(sim, "image").map((o) => ({ url: o.url, alpha: o.alpha }));
                const ref = fadeReference(events, end);
                expect(
                    got.map((o) => o.url),
                    `seed ${seed} t ${end}`,
                ).toEqual(ref.map((o) => o.url));
                for (const [k, o] of got.entries()) expect(o.alpha, `seed ${seed} t ${end} #${k}`).toBeCloseTo(ref[k].alpha, 6);
            }
        }
    });

    it("a skipped wait completes a blocking crossfade (resetting the old picture) and leaves a non-blocking one running", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO }, background: { url: "/c.png", pose: ZERO } });
        applyEvent(sim, { at: 0, kind: "show", target: "image", url: "/b.png", pose: ZERO, sec: 4, blocking: true }, 0);
        applyEvent(sim, { at: 0, kind: "show", target: "background", url: "/d.png", pose: ZERO, sec: 4, blocking: false }, 0);
        finishBlocking(sim, 1000);
        expect(objectsOf(sim, "image").map((o) => [o.url, o.alpha])).toEqual([["/b.png", 1]]);
        expect(objectsOf(sim, "background").map((o) => o.url)).toEqual(["/c.png", "/d.png"]);
        expect(sim.layers.background.front?.alpha).toBeCloseTo(0.25, 6);
    });

    it("an [image] during a running fade: the earlier fade runs on underneath, and its end hides that picture mid-fade of the new one", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO } });
        applyEvent(sim, { at: 0, kind: "show", target: "image", url: "/b.png", pose: ZERO, sec: 2 }, 0);
        stepSim(sim, 500);
        expect(objectsOf(sim, "image").map((o) => [o.url, o.alpha])).toEqual([
            ["/a.png", 1],
            ["/b.png", 0.25],
        ]);
        applyEvent(sim, { at: 1, kind: "show", target: "image", url: "/c.png", pose: ZERO, sec: 2 }, 1000);
        stepSim(sim, 1500);
        expect(objectsOf(sim, "image").map((o) => [o.url, o.alpha])).toEqual([
            ["/b.png", 0.75],
            ["/c.png", 0.25],
        ]);
        stepSim(sim, 2000);
        expect(objectsOf(sim, "image").map((o) => [o.url, o.alpha])).toEqual([["/c.png", 0.5]]);
    });

    it("reduced motion swaps a picture at once", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO } }, true);
        applyEvent(sim, { at: 0, kind: "show", target: "image", url: "/b.png", pose: ZERO, sec: 4, blocking: false }, 0);
        expect(objectsOf(sim, "image").map((o) => [o.url, o.alpha])).toEqual([["/b.png", 1]]);
    });

    it("curtains agree with the frame-by-frame `_ExecuteCurtain` reference on 300 random sequences (repeats both run, newest writes last)", () => {
        for (let seed = 1; seed <= 300; seed++) {
            const r = rng(seed * 31);
            const events: ClockEvent[] = [];
            let at = 0;
            for (let n = 0; n < 6; n++) {
                at = Math.round((at + Math.round(r() * 6) * 0.1) * 10) / 10;
                const sec = r() < 0.15 ? 0 : Math.round(r() * 15) / 10;
                events.push({
                    at,
                    kind: "curtain",
                    direction: r() < 0.7 ? 6 : 2,
                    fillFrom: Math.round(r() * 10) / 10,
                    fillTo: Math.round(r() * 10) / 10,
                    alphaFrom: r() < 0.3 ? Math.round(r() * 10) / 10 : null,
                    alphaTo: r() < 0.5 ? Math.round(r() * 10) / 10 : -1,
                    grad: false,
                    sec,
                    delay: sec > 0 && r() < 0.3 ? Math.round(r() * 10) / 10 : 0,
                    blocking: false,
                });
            }
            for (const end of [400, 1200, 2500, 9000]) {
                const sim = createSim();
                for (const e of events) if (e.at * 1000 <= end) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, end);
                const ref = curtainReference(events, end);
                expect(Object.keys(sim.curtains).sort(), `seed ${seed} t ${end}`).toEqual(Object.keys(ref).sort());
                for (const [d, c] of Object.entries(ref)) {
                    expect(sim.curtains[Number(d)].fill, `seed ${seed} t ${end} fill ${d}`).toBeCloseTo(c.fill, 6);
                    expect(sim.curtains[Number(d)].alpha, `seed ${seed} t ${end} alpha ${d}`).toBeCloseTo(c.alpha, 6);
                }
            }
        }
    });

    it("a skipped wait finishes a blocking curtain, even inside its delay, and leaves a free one running; a clear shrinks every curtain from where it stands while a longer wipe still running takes over again (`HideCurtain`)", () => {
        const sim = createSim();
        const wipe = (direction: number, blocking: boolean, delay = 0): ClockEvent => ({ at: 0, kind: "curtain", direction, fillFrom: 0, fillTo: 1, alphaFrom: null, alphaTo: -1, grad: false, sec: 4, delay, blocking });
        applyEvent(sim, wipe(6, true, 2), 0);
        applyEvent(sim, wipe(2, false), 0);
        finishBlocking(sim, 1000);
        expect(sim.curtains[6].fill).toBe(1);
        expect(sim.curtains[2].fill).toBeCloseTo(1 - 0.75 ** 2, 6);
        applyEvent(sim, { at: 1, kind: "curtainClear", sec: 2 }, 1000);
        stepSim(sim, 6000);
        expect([sim.curtains[6].fill, sim.curtains[2].fill]).toEqual([0, 1]);
        applyEvent(sim, { at: 7, kind: "curtainClear", sec: 0 }, 7000);
        expect(Object.keys(sim.curtains)).toEqual([]);
    });

    it("the engine lands where the simulation ends, forward and by goTo, on random scripts", () => {
        for (let seed = 1; seed <= 120; seed++) {
            const r = rng(seed * 7);
            const cmds: StoryScript["commands"] = [{ kind: "image", args: { image: "a", x: String(Math.round(r() * 100)) }, line: 1 }];
            for (let n = 0; n < 5; n++) {
                const args: Record<string, string> = { duration: String(Math.round(r() * 20) / 10) };
                if (r() < 0.5) args.xTo = String(Math.round(r() * 400));
                if (r() < 0.5) args.yTo = String(Math.round(r() * 400));
                if (r() < 0.3) args.xFrom = String(Math.round(r() * 400));
                if (r() < 0.3) args.block = "true";
                cmds.push({ kind: "imagetween", args, line: cmds.length + 1 });
                if (r() < 0.4) cmds.push({ kind: "delay", args: { time: String(Math.round(r() * 10) / 10) }, line: cmds.length + 1 });
            }
            cmds.push({ kind: "text", args: {}, text: "x", line: cmds.length + 1 }, { kind: "text", args: {}, text: "y", line: cmds.length + 2 });
            const script = { id: "r", name: "r", groupId: "g", wordCount: 0, keyCase: "exact", commands: cmds, assets: { backgrounds: {}, images: { a: "/a.png" }, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} } } as unknown as StoryScript;
            const step = createEngine(script, { nickname: "D" }).step();
            const sim = createSim();
            for (const e of step.clock) applyEvent(sim, e, e.at * 1000);
            stepSim(sim, 1e9);
            const end = sim.layers.image.front?.pose;
            const forward = step.timeline.at(-1)?.state.image;
            const landed = createEngine(script, { nickname: "D" }).goTo(1, {}).timeline.at(-1)?.state.image;
            for (const k of ["x", "y", "xScale", "yScale"] as const) {
                expect(forward?.[k], `seed ${seed} forward ${k}`).toBeCloseTo(end?.[k] ?? Number.NaN, 6);
                expect(landed?.[k], `seed ${seed} goTo ${k}`).toBeCloseTo(end?.[k] ?? Number.NaN, 6);
            }
        }
    });

    it("curtains: the engine lands where the simulation ends, forward and by goTo, when an earlier wipe outlasts a later one", () => {
        for (let seed = 1; seed <= 120; seed++) {
            const r = rng(seed * 11);
            const cmds: StoryScript["commands"] = [];
            for (let n = 0; n < 5; n++) {
                const args: Record<string, string> = { direction: r() < 0.6 ? "6" : "2", fillfrom: String(Math.round(r() * 10) / 10), fillto: String(Math.round(r() * 10) / 10), fadetime: String(Math.round(r() * 20) / 10) };
                if (r() < 0.4) args.a = String(Math.round(r() * 10) / 10);
                if (r() < 0.2) args.delay = String(Math.round(r() * 10) / 10);
                cmds.push({ kind: "curtain", args: r() < 0.15 ? { direction: "-1", fadetime: args.fadetime } : args, line: cmds.length + 1 });
                if (r() < 0.3) cmds.push({ kind: "delay", args: { time: String(Math.round(r() * 10) / 10) }, line: cmds.length + 1 });
            }
            cmds.push({ kind: "text", args: {}, text: "x", line: cmds.length + 1 }, { kind: "text", args: {}, text: "y", line: cmds.length + 2 });
            const script = { id: "c", name: "c", groupId: "g", wordCount: 0, keyCase: "exact", commands: cmds, assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {} } } as unknown as StoryScript;
            const step = createEngine(script, { nickname: "D" }).step();
            const sim = createSim();
            for (const e of step.clock) applyEvent(sim, e, e.at * 1000);
            stepSim(sim, 1e9);
            const forward = step.timeline.at(-1)?.state.curtains ?? {};
            const landed = createEngine(script, { nickname: "D" }).goTo(1, {}).timeline.at(-1)?.state.curtains ?? {};
            for (const [d, c] of Object.entries(sim.curtains)) {
                expect(forward[Number(d)]?.fill, `seed ${seed} forward fill ${d}`).toBeCloseTo(c.fill, 6);
                expect(forward[Number(d)]?.alpha, `seed ${seed} forward alpha ${d}`).toBeCloseTo(c.alpha, 6);
                expect(landed[Number(d)]?.fill ?? 0, `seed ${seed} goTo fill ${d}`).toBeCloseTo(c.fill, 6);
            }
        }
    });

    it("cg item: parts run OutQuad from explicit from-values after their delays; a repeat key starts over; a hide fades the group from where it stands", () => {
        const item = { key: "cg", name: "cg", url: "/cg.png", layer: 1, seq: 1, x: 100, y: 0, scale: 1, alpha: 1, rotate: 0, tween: { p: 2, s: 0, a: 2, r: 0, pDelay: 0, sDelay: 0, aDelay: 1 }, ease: "" };
        const show = (at: number, seq: number): ClockEvent => ({ at, kind: "cgShow", item: { ...item, seq }, from: { x: 0, y: 0, scale: 1, alpha: 0, rotate: 0 }, tweens: { x: { sec: 2, delay: 0 }, alpha: { sec: 2, delay: 1 } }, blocking: false });
        const sim = createSim();
        applyEvent(sim, show(0, 1), 0);
        stepSim(sim, 1000);
        expect(sim.cg.cg.pose.x).toBeCloseTo(75, 6);
        expect(sim.cg.cg.pose.alpha).toBe(0);
        stepSim(sim, 2000);
        expect(sim.cg.cg.pose.alpha).toBeCloseTo(0.75, 6);
        applyEvent(sim, show(2, 2), 2000);
        expect(sim.cg.cg.pose).toMatchObject({ x: 0, alpha: 0 });
        stepSim(sim, 6000);
        applyEvent(sim, { at: 6, kind: "cgHide", keys: null, sec: 2, blocking: true }, 6000);
        stepSim(sim, 7000);
        expect(sim.cg.cg.group).toBeCloseTo(0.25, 6);
        finishBlocking(sim, 7100);
        expect(sim.cg.cg).toBeUndefined();
    });

    it("camera shake: a new shake completes a finite one (root back at 0) but only kills an infinite one, which keeps its offset; a skip completes a blocking one", () => {
        const shake = (at: number, extra: Partial<Extract<ClockEvent, { kind: "shake" }>> = {}): ClockEvent => ({ at, kind: "shake", stop: false, sec: 2, loop: false, xStrength: 10, yStrength: 10, vibrato: 10, randomness: 90, fadeOut: false, seed: 1, blocking: false, ...extra });
        const sim = createSim();
        applyEvent(sim, shake(0), 0);
        stepSim(sim, 330);
        expect(sim.camera.offset).not.toEqual([0, 0]);
        applyEvent(sim, shake(0.33, { sec: 0 }), 330);
        expect(sim.camera.offset).toEqual([0, 0]);
        applyEvent(sim, shake(1, { loop: true, sec: 10 }), 1000);
        stepSim(sim, 1330);
        const held = [...sim.camera.offset];
        applyEvent(sim, shake(1.33, { sec: 0 }), 1330);
        expect(sim.camera.offset).toEqual(held);
        applyEvent(sim, shake(2, { stop: true }), 2000);
        expect(sim.camera.offset).toEqual([0, 0]);
        applyEvent(sim, shake(3, { blocking: true }), 3000);
        stepSim(sim, 3300);
        finishBlocking(sim, 3300);
        expect(sim.camera).toEqual({ offset: [0, 0], shake: null });
    });

    it("sticker take-down fades OutQuad over its own duration and then goes", () => {
        const sim = createSim();
        applyEvent(sim, { at: 0, kind: "stickerOut", id: "s", overlay: { text: "x", x: 0, y: 0, width: 100, size: 24, alignment: "left" } as never, sec: 2 }, 0);
        stepSim(sim, 1000);
        expect(sim.stickersOut.s?.alpha).toBeCloseTo(0.25, 6);
        stepSim(sim, 2100);
        expect(sim.stickersOut.s).toBeUndefined();
    });

    it("interlude: each element property runs its own tween, so a fade over a running move leaves the move to finish (act47side_07_beg:282-285)", () => {
        const ch = { name: "a", sprite: { bodyUrl: "/a.png" }, x: -15, y: 0, scaleX: 1, scaleY: 1, alpha: 1 } as never as NonNullable<import("./scene").InterludePanel["character"]>;
        const base = { maskId: "m", w: 300, h: 300, frameW: 300, frameH: 300, contentW: 300, contentH: 300, x: 0, y: 0, scaleX: 1, scaleY: 1, speaking: false };
        const at = (x: number, alpha: number) => ({ ...base, character: { ...ch, x, alpha } });
        const sim = createSim();
        applyEvent(sim, { at: 0, kind: "interlude", channel: "2", panel: at(-15, 1), sec: 0, blocking: false }, 0);
        applyEvent(sim, { at: 0, kind: "interlude", channel: "2", panel: at(15, 1), sec: 5, blocking: false }, 0);
        applyEvent(sim, { at: 1.5, kind: "interlude", channel: "2", panel: at(15, 0), sec: 1, blocking: false }, 1500);
        stepSim(sim, 2600);
        expect(sim.interludes["2"].v.ca).toBe(0);
        expect(sim.interludes["2"].v.cx).toBeLessThan(15);
        stepSim(sim, 6000);
        expect([sim.interludes["2"].v.cx, sim.interludes["2"].v.ca]).toEqual([15, 0]);
    });

    it("photo item: Show sets 0 and DOFades to 1 OutQuad, Hide sets 1 and fades to 0 then resets; a skip completes; reduced motion is instant", () => {
        const item = { name: "cg", url: "/cg.png", x: 0, y: 0, black: 0.4, alpha: 1, fade: 2, seq: 1 };
        const sim = createSim();
        applyEvent(sim, { at: 0, kind: "itemShow", item, sec: 2 }, 0);
        expect(sim.item?.alpha).toBe(0);
        stepSim(sim, 1000);
        expect(sim.item?.alpha).toBeCloseTo(0.75, 6);
        stepSim(sim, 2000);
        expect(sim.item?.alpha).toBe(1);
        applyEvent(sim, { at: 3, kind: "itemHide", sec: 2 }, 3000);
        stepSim(sim, 4000);
        expect(sim.item?.alpha).toBeCloseTo(0.25, 6);
        finishBlocking(sim, 4500);
        expect(sim.item).toBeNull();
        const instant = createSim({}, true);
        applyEvent(instant, { at: 0, kind: "itemShow", item, sec: 2 }, 0);
        expect(instant.item?.alpha).toBe(1);
    });

    it("a tween naming only a from-value goes to the live pose (main_08-14_end:779)", () => {
        const sim = createSim({ image: { url: "/a.png", pose: { ...ZERO, x: 50 } } });
        applyEvent(sim, { at: 0, kind: "tween", target: "image", from: { x: 300 }, to: {}, sec: 1, loop: false, blocking: false }, 0);
        stepSim(sim, 2000);
        expect(sim.layers.image.front?.pose.x).toBe(50);
    });

    it("`loop=true` restarts from its from-value forever (`SetLoops(-1)`)", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO } });
        applyEvent(sim, { at: 0, kind: "tween", target: "image", from: {}, to: { x: 100 }, sec: 1, loop: true, blocking: false }, 0);
        stepSim(sim, 2500);
        expect(sim.layers.image.front?.pose.x).toBeCloseTo(50, 6);
    });

    it("a picture swap leaves the old object's tween running and the new one at its own pose", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO } });
        applyEvent(sim, { at: 0, kind: "tween", target: "image", from: {}, to: { x: 400 }, sec: 4, loop: false, blocking: false }, 0);
        applyEvent(sim, { at: 1, kind: "show", target: "image", url: "/b.png", pose: { ...ZERO, x: -30 }, sec: 2 }, 1000);
        stepSim(sim, 2000);
        expect(sim.layers.image.back?.pose.x).toBeCloseTo(200, 6);
        expect(sim.layers.image.front?.pose.x).toBe(-30);
    });

    it("a skipped wait finishes the blocking tweens and lets the rest run on", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO }, background: { url: "/b.png", pose: ZERO }, gray: 0 });
        applyEvent(sim, { at: 0, kind: "gray", from: null, to: 1, sec: 4, keep: true, blocking: true }, 0);
        applyEvent(sim, { at: 0, kind: "tween", target: "background", from: {}, to: { y: 80 }, sec: 4, loop: false, blocking: true }, 0);
        applyEvent(sim, { at: 0, kind: "tween", target: "image", from: {}, to: { x: 400 }, sec: 4, loop: false, blocking: false }, 0);
        finishBlocking(sim, 1000);
        expect(sim.gray.value).toBe(1);
        expect(sim.layers.background.front?.pose.y).toBe(80);
        expect(sim.layers.image.front?.pose.x).toBeCloseTo(100, 6);
    });

    it("reduced motion applies every tween's end at once", () => {
        const sim = createSim({ image: { url: "/a.png", pose: ZERO } }, true);
        applyEvent(sim, { at: 0, kind: "tween", target: "image", from: {}, to: { x: 400 }, sec: 4, loop: false, blocking: false }, 0);
        applyEvent(sim, { at: 0, kind: "gray", from: null, to: 1, sec: 4, keep: true, blocking: false }, 0);
        expect(sim.layers.image.front?.pose.x).toBe(400);
        expect(sim.gray.value).toBe(1);
    });

    it("blocker: one DOColor at a time from the live colour; a new command kills a running fade-out, which then never resets the sprite", () => {
        const sim = createSim({ blocker: { a: 1, r: 0, g: 0, b: 0 } });
        applyEvent(sim, { at: 0, kind: "blocker", from: {}, to: { a: 0, r: 0, g: 0, b: 0 }, sec: 2, blocking: false }, 0);
        stepSim(sim, 1000);
        expect(sim.blocker.value.a).toBeCloseTo(0.25, 6);
        applyEvent(sim, { at: 1, kind: "blocker", from: {}, to: { a: 1, r: 1, g: 1, b: 1 }, sec: 1, blocking: false }, 1000);
        expect(sim.blocker.tween?.cutFadeOut).toBe(true);
        expect(sim.blocker.tween?.from.a).toBeCloseTo(0.25, 6);
        stepSim(sim, 3000);
        expect(sim.blocker.value).toEqual({ a: 1, r: 1, g: 1, b: 1 });
        applyEvent(sim, { at: 3, kind: "blocker", from: { a: 0 }, to: { a: 0, r: 0, g: 0, b: 0 }, sec: 1, blocking: false }, 3000);
        expect(sim.blocker.tween?.cutFadeOut).toBe(false);
    });
});

describe("[stickertween] Sequences (2.8.01 `SequenceBuilder` + `AVGTweenFactory`)", () => {
    const base = { x: 100, y: 100, rotate: 0, alpha: 1, scale: 1 };
    const seq = (steps: Extract<ClockEvent, { kind: "stickerSeq" }>["steps"], at = 0, born = 1): ClockEvent => ({ at, kind: "stickerSeq", id: "s", born, base, steps });

    it("writes every from at build; a nested tween reads its start value when the Sequence reaches it, on OutQuad", () => {
        const sim = createSim();
        applyEvent(
            sim,
            seq([
                { prop: "pos", from: [0, 0], to: [200, 100], start: 0, sec: 1 },
                { prop: "pos", from: [0, 0], to: [300, 100], start: 2, sec: 0.5 },
            ]),
            0,
        );
        expect(sim.stickers.s.pose).toMatchObject({ x: 0, y: 0 });
        stepSim(sim, 500);
        expect(sim.stickers.s.pose.x).toBeCloseTo(200 * 0.75, 6);
        stepSim(sim, 2000);
        expect(sim.stickers.s.pose).toMatchObject({ x: 200, y: 100 });
        stepSim(sim, 2250);
        expect(sim.stickers.s.pose.x).toBeCloseTo(200 + 100 * 0.75, 6);
        stepSim(sim, 3000);
        expect(sim.stickers.s.pose).toMatchObject({ x: 300, y: 100 });
        expect(sim.stickers.s.tweens).toEqual([]);
    });

    it("a later Sequence kills nothing: the older one writes first each update, so the newer reads its start from it and writes last; a re-rendered sticker (another `born`) starts from its own base", () => {
        const sim = createSim();
        applyEvent(sim, seq([{ prop: "alpha", from: [0], to: [1], start: 0, sec: 2 }]), 0);
        applyEvent(sim, seq([{ prop: "alpha", from: [1], to: [0.5], start: 0, sec: 1 }], 0.5), 500);
        stepSim(sim, 1000);
        expect(sim.stickers.s.pose.alpha).toBeCloseTo(0.4375 + (0.5 - 0.4375) * 0.75, 6);
        stepSim(sim, 1600);
        expect(sim.stickers.s.pose.alpha).toBeCloseTo(0.96, 6);
        applyEvent(sim, seq([{ prop: "scale", from: [0], to: [2], start: 0, sec: 1 }], 3, 2), 3000);
        expect(sim.stickers.s.pose).toEqual({ ...base, scale: 0 });
    });

    it("turns the short way (`RotateMode.Fast`), and a take-down leaves with the tweened pose", () => {
        const sim = createSim();
        applyEvent(sim, seq([{ prop: "rotate", from: [350], to: [10], start: 0, sec: 1 }]), 0);
        stepSim(sim, 400);
        expect(sim.stickers.s.pose.rotate).toBeCloseTo(350 + 20 * 0.64, 6);
        applyEvent(sim, { at: 0.4, kind: "stickerOut", id: "s", overlay: { text: "x", x: 100, y: 100, alignment: "left", size: 24, width: 100, born: 1 }, sec: 0.15 }, 400);
        expect(sim.stickers.s).toBeUndefined();
        expect(sim.stickersOut.s.overlay.rotate).toBeCloseTo(362.8, 6);
    });

    it("reduced motion lands each group at once", () => {
        const sim = createSim({}, true);
        applyEvent(sim, seq([{ prop: "pos", from: [0, 0], to: [5, 6], start: 0, sec: 1 }]), 0);
        expect(sim.stickers.s.pose).toMatchObject({ x: 5, y: 6 });
    });
});

describe("clips on the stage clock: spell sticker reveals and location stamps", () => {
    it("a reveal runs for its clip and is then marked played; under reduced motion it is played at once", () => {
        const sim = createSim();
        applyEvent(sim, { at: 0, kind: "spellShow", seq: 7, sec: 1.75 }, 0);
        stepSim(sim, 1700);
        expect(sim.spells[7]).toEqual({ start: 0, sec: 1.75 });
        expect(running(sim)).toBe(true);
        stepSim(sim, 1750);
        expect(sim.spells[7]).toBeUndefined();
        expect(sim.spellsDone[7]).toBe(true);
        const still = createSim({}, true);
        applyEvent(still, { at: 0, kind: "spellShow", seq: 8, sec: 1.75 }, 0);
        expect(still.spellsDone[8]).toBe(true);
    });

    it("a stamp lives its 5 s clip; a landing seeds it at its age", () => {
        const sim = createSim({ stamps: { 3: -3000 } });
        stepSim(sim, 1);
        expect(sim.stamps[3]).toEqual({ start: -3000, sec: 5 });
        stepSim(sim, 2000);
        expect(sim.stamps[3]).toBeUndefined();
        expect(createSim({ spells: [4] }).spellsDone).toEqual({ 4: true });
    });
});

describe("the animated kv's entry tween", () => {
    it("runs DOTween's default OutQuad from the entry's start to its end", () => {
        const sim = createSim();
        applyEvent(sim, { at: 0, kind: "kvEntry", id: "k", seq: 1, from: 0.2, to: 0.6, sec: 2, ease: "OutQuad", blocking: false }, 0);
        stepSim(sim, 1000);
        expect(sim.kvs.k.value).toBeCloseTo(0.2 + 0.4 * 0.75, 12);
        stepSim(sim, 2000);
        expect(sim.kvs.k.value).toBe(0.6);
    });

    it("marks a blocking entry a skip finished as cut, and one that ran out as not", () => {
        const sim = createSim();
        applyEvent(sim, { at: 0, kind: "kvEntry", id: "held", seq: 1, from: 0, to: 1, sec: 2, ease: "OutQuad", blocking: true }, 0);
        applyEvent(sim, { at: 0, kind: "kvEntry", id: "free", seq: 2, from: 0, to: 1, sec: 0.5, ease: "OutQuad", blocking: false }, 0);
        stepSim(sim, 600);
        finishBlocking(sim, 700);
        expect(sim.kvs.held.tween).toMatchObject({ done: true, cut: true });
        expect(sim.kvs.held.value).toBe(1);
        expect(sim.kvs.free.tween?.done).toBe(true);
        expect(sim.kvs.free.tween?.cut).toBeUndefined();
    });
});
