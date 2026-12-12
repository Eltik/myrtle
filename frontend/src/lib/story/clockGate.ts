/** Plays a script forward through the engine and the renderer clock, a long pause at every halt, and lists every halt where
 * the clock's settled picture differs from the engine's state, which is what a landing (goTo) draws. */

import { bodyPlate } from "#/components/story/reader/StageSprites";
import type { StoryScript } from "#/types/generated/StoryScript";
import { CANVAS_W, SLOT_X } from "./canvas";
import { applyEvent, createSim, interludeValues, kvSeedsOf, stepSim } from "./clockSim";
import { createEngine, settled } from "./engine";
import { foreOf } from "./slotSim";

interface Disagreement {
    halt: number;
    line?: number;
    kind: string;
    detail: string;
}

// Long enough for the corpus's longest tween (120 s), so the halt shows every finished value.
const IDLE_MS = 3600000;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-3;

export function clockGate(script: StoryScript): Disagreement[] {
    const engine = createEngine(script, { nickname: "D" });
    const sim = createSim({ dialog: false });
    const out: Disagreement[] = [];
    let t = 0;
    for (let r = engine.begin(), guard = 0; guard < 100000; r = engine.step(), guard++) {
        for (const e of r.clock) applyEvent(sim, e, t + e.at * 1000);
        t += IDLE_MS;
        stepSim(sim, t);
        const st = settled(r.timeline[r.timeline.length - 1].state);
        const put = (kind: string, detail = "") => out.push({ halt: r.haltIndex, ...(r.line === undefined ? {} : { line: r.line }), kind, detail });
        for (const [k, s] of Object.entries(st.slots)) {
            if (!s) continue;
            const slot = sim.slots.slots[k as keyof typeof sim.slots.slots];
            const fore = slot ? foreOf(slot) : undefined;
            if (!slot || !fore?.enabled || fore.name !== s.name) {
                put("slotPresence", `${k}: ${fore?.enabled ? fore.name : "empty"} vs ${s.name}`);
                continue;
            }
            if (!near(slot.x, s.x) || !near(slot.y, s.y)) put("slotPosition", `${k}: ${slot.x},${slot.y} vs ${s.x},${s.y}`);
            if (!near(fore.alpha, s.alpha)) put("slotAlpha", `${k}: ${fore.alpha} vs ${s.alpha}`);
            if (fore.rgb > 0.75 !== s.lit) put("slotLit", `${k}: ${fore.rgb} vs ${s.lit}`);
            if (!near(fore.scale, s.scale) || !near(fore.px, s.pivotX) || !near(fore.py, s.pivotY)) put("slotScale", `${k}: ${fore.scale}@${fore.px},${fore.py} vs ${s.scale}@${s.pivotX},${s.pivotY}`);
        }
        for (const [k, slot] of Object.entries(sim.slots.slots)) {
            const fore = slot ? foreOf(slot) : undefined;
            // Allowed: a slot moved entirely off canvas draws nothing either way, whatever the engine state keeps for it.
            const onCanvas = slot && fore?.sprite ? Math.abs(SLOT_X[k as keyof typeof SLOT_X] + slot.x + bodyPlate(fore.sprite as { plate?: unknown }).x) < CANVAS_W / 2 + bodyPlate(fore.sprite as { plate?: unknown }).w / 2 : false;
            if (fore?.enabled && fore.alpha > 0.01 && onCanvas && !st.slots[k as keyof typeof st.slots]) put("slotPresence", `${k}: ${fore.name} vs empty`);
        }
        for (const target of ["image", "background"] as const) {
            const l = st[target];
            const front = sim.layers[target].front;
            if (!!l !== !!(front && front.alpha > 0)) put(`${target}Presence`);
            else if (l && front && (l.url !== front.url || !near(l.x, front.pose.x) || !near(l.y, front.pose.y) || !near(l.xScale, front.pose.xScale) || !near(l.yScale, front.pose.yScale))) put(`${target}Pose`, `${JSON.stringify(front.pose)} vs ${l.x},${l.y},${l.xScale},${l.yScale}`);
        }
        if (!near(st.effects.grayscale ?? 0, sim.gray.value)) put("gray", `${sim.gray.value} vs ${st.effects.grayscale ?? 0}`);
        for (const [ch, p] of Object.entries(st.interludes)) {
            if (p.legacy) continue;
            const il = sim.interludes[ch];
            const want = interludeValues(p);
            if (!il || Object.entries(want).some(([key, v]) => !near(il.v[key] ?? Number.NaN, v)) || il.fade < 0.999) put("interlude", ch);
        }
        for (const ch of Object.keys(sim.interludes)) if (!st.interludes[ch]) put("interlude", `${ch}: extra`);
        const shaking = sim.camera.shake?.loop ? sim.camera.shake.strength.join(",") : "no";
        const looped = st.shakeLoop ? `${st.shakeLoop.xStrength},${st.shakeLoop.yStrength}` : "no";
        if (shaking !== looped) put("cameraShake", `${shaking} vs ${looped}`);
        for (const [d, c] of Object.entries(st.curtains ?? {})) {
            const sc = sim.curtains[Number(d)];
            const shows = c.fill > 0 && c.alpha > 0;
            if (!sc) {
                if (shows) put("curtain", `${d}: missing`);
            } else if (!near(sc.fill, c.fill) || (c.fill > 0 && !near(sc.alpha, c.alpha))) put("curtain", `${d}: ${sc.fill},${sc.alpha} vs ${c.fill},${c.alpha}`);
        }
        for (const [id, want] of Object.entries(kvSeedsOf(st.kvs))) {
            const k = sim.kvs[id];
            if (!k || k.seq !== want.seq || !near(k.value, want.value)) put("kvEntry", `${id}: ${k ? `${k.seq}@${k.value}` : "missing"} vs ${want.seq}@${want.value}`);
        }
        if (!!st.item !== !!sim.item || (st.item && sim.item && (st.item.seq !== sim.item.data.seq || !near(sim.item.alpha, 1)))) put("item");
        const cgs = Object.values(st.cgItems).filter((c) => !c.gone);
        for (const c of cgs) {
            const sc = sim.cg[c.key];
            if (!sc || sc.item.seq !== c.seq || !near(sc.pose.x, c.x) || !near(sc.pose.y, c.y) || !near(sc.pose.scale, c.scale) || !near(sc.pose.alpha * sc.group, c.alpha)) put("cgItem", c.key);
        }
        if (Object.keys(sim.cg).length !== cgs.length) put("cgItem", "count");
        if (r.halt.kind === "end") break;
    }
    return out;
}
