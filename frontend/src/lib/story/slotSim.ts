/** The three character slots as DOTween runs them (`AVGCharacterSlot`): a fore and a back image with colour/alpha
 * tweens, the `_offset` position, the `_shakeContainer` and the per-slot cached Sequence of `[charslot]`. */
import type { CharacterSprite } from "#/types/generated/CharacterSprite";
import type { BlackRamp, Slot } from "./scene";
import { jumpHeight, type ShakePath, shakeAt, shakePath } from "./tween";

const LINEAR = (u: number) => u;
const OUT_QUAD = (u: number) => u * (2 - u);
const OUT_CUBIC = (u: number) => 1 - (1 - u) ** 3;

export const SLOTS: readonly Slot[] = ["l", "m", "r"];

interface Look {
    rgb: number;
    a: number;
}

interface Timed {
    start: number;
    sec: number;
    blocking: boolean;
    done: boolean;
}

interface ImageTween extends Timed {
    writes: "rgba" | "rgb" | "a";
    ease: (u: number) => number;
    from: Look | null;
    to: Look;
    hidesBack: boolean;
    resetsSlot?: boolean;
}

interface ZoomTween extends Timed {
    from: { px: number; py: number; scale: number };
    to: { px: number; py: number; scale: number };
}

interface PosTween extends Timed {
    from: { x: number; y: number } | null;
    to: { x: number; y: number };
    jump?: { power: number; times: number };
}

interface ShakeTween extends Timed {
    path: ShakePath;
    origin: { x: number; y: number } | null;
}

interface RotTween extends Timed {
    by: number;
    from: number | null;
}

/** One of the slot's two Image objects; `_SwapImages` only trades which one is fore, so pivot, scale and zooms stay with it. */
export interface SlotImage {
    id: number;
    enabled: boolean;
    name?: string;
    sprite?: CharacterSprite;
    black?: BlackRamp;
    rgb: number;
    alpha: number;
    px: number;
    py: number;
    scale: number;
    tweens: ImageTween[];
    zooms: ZoomTween[];
}

interface SlotSeq {
    created: number;
    end: number;
    attachedAt?: number;
}

export interface SimSlot {
    a: SlotImage;
    b: SlotImage;
    foreIsA: boolean;
    x: number;
    y: number;
    pos: PosTween[];
    sx: number;
    sy: number;
    shakes: ShakeTween[];
    rot: number;
    rots: RotTween[];
    ax: number;
    ay: number;
    seq: SlotSeq | null;
    /** The time the tweens last wrote: a command's instant sets hold until the next update. */
    at: number;
}

/** Present on a `[charslot]` tween: it goes into the slot's cached Sequence at `delay` (`_UpdateSeqWithTween`). */
interface SeqInsert {
    delay: number;
}

type At<T> = T & { at: number; slot: Slot };

export type SlotEvent =
    | At<{ kind: "slotSeq"; end: boolean; blocking: boolean }>
    | At<{ kind: "slotSet"; mode: "swap" | "clear"; name?: string; sprite?: CharacterSprite; black?: BlackRamp; rgb: number; alphaFrom: number; alphaTo: number; sec: number; resetPos: boolean; seq?: SeqInsert; blocking: boolean; reset?: boolean }>
    | At<{ kind: "slotColor"; rgb: number; sec: number; blocking: boolean }>
    | At<{ kind: "slotFocus"; rgb: number }>
    | At<{ kind: "slotAlpha"; from: number; to: number; rgb: number; sec: number; seq?: SeqInsert; blocking: boolean }>
    | At<{ kind: "slotMove"; mode: "rel" | "abs" | "fromTo"; x: number | null; y: number | null; fromX?: number; fromY?: number; sec: number; seq?: SeqInsert; blocking: boolean }>
    | At<{ kind: "slotRotate"; angle: number; inverse: boolean; circles: number; sec: number; seq?: SeqInsert; blocking: boolean }>
    | At<{ kind: "slotAxis"; x: number | null; y: number | null }>
    | At<{ kind: "slotJump"; x: number; y: number; power: number; times: number; sec: number; seq?: SeqInsert; blocking: boolean }>
    | At<{ kind: "slotShake"; power: number; times: number; randomness: number; sec: number; seed: number; seq?: SeqInsert; blocking: boolean }>
    | At<{ kind: "slotZoom"; px: number; py: number; scale: number; sec: number; seq?: SeqInsert; blocking: boolean }>;

/** The slot seeds a settled state describes: its characters, the offsets of its empty slots, and dead Sequences. */
export function slotSeedsOf(st: { slots: Partial<Record<Slot, SlotStateLike>>; slotOffsets?: Partial<Record<Slot, { x: number; y: number }>>; slotSeqDead?: Slot[] } | undefined): Partial<Record<Slot, SlotSeed>> {
    const out: Partial<Record<Slot, SlotSeed>> = {};
    for (const k of SLOTS) {
        const s = st?.slots[k];
        const off = st?.slotOffsets?.[k];
        const seqDead = st?.slotSeqDead?.includes(k) ?? false;
        if (s) out[k] = { name: s.name, sprite: s.sprite, ...(s.black ? { black: s.black } : {}), lit: s.lit, alpha: s.alpha, x: s.x, y: s.y, scale: s.scale, pivotX: s.pivotX, pivotY: s.pivotY, seqDead, rot: s.rot ?? 0, axisX: s.axisX ?? 1, axisY: s.axisY ?? 1 };
        else if (off || seqDead) out[k] = { lit: true, alpha: 0, x: off?.x ?? 0, y: off?.y ?? 0, scale: 1, pivotX: 0.5, pivotY: 0.5, seqDead };
    }
    return out;
}

interface SlotStateLike {
    name: string;
    sprite: CharacterSprite;
    black?: BlackRamp;
    lit: boolean;
    alpha: number;
    x: number;
    y: number;
    scale: number;
    pivotX: number;
    pivotY: number;
    rot?: number;
    axisX?: number;
    axisY?: number;
}

export const isSlotEvent = (e: { kind: string }): e is SlotEvent => e.kind.startsWith("slot");

export interface SlotSeed {
    name?: string;
    sprite?: CharacterSprite;
    black?: BlackRamp;
    lit: boolean;
    alpha: number;
    x: number;
    y: number;
    scale: number;
    pivotX: number;
    pivotY: number;
    seqDead?: boolean;
    rot?: number;
    axisX?: number;
    axisY?: number;
}

export interface SlotSims {
    slots: Partial<Record<Slot, SimSlot>>;
    ids: number;
}

export function createSlots(seed: Partial<Record<Slot, SlotSeed>> = {}): SlotSims {
    const sims: SlotSims = { slots: {}, ids: 0 };
    for (const [k, s] of Object.entries(seed) as [Slot, SlotSeed][]) {
        const slot = emptySlot(sims);
        if (s.sprite && s.name) Object.assign(slot.a, { enabled: true, name: s.name, sprite: s.sprite, ...(s.black ? { black: s.black } : {}), rgb: s.lit ? 1 : 0.5, alpha: s.alpha, px: s.pivotX, py: s.pivotY, scale: s.scale });
        sims.slots[k] = { ...slot, x: s.x, y: s.y, rot: s.rot ?? 0, ax: s.axisX ?? 1, ay: s.axisY ?? 1, seq: s.seqDead ? { created: Number.NEGATIVE_INFINITY, end: Number.NEGATIVE_INFINITY } : null };
    }
    return sims;
}

const blankImage = (sims: SlotSims): SlotImage => ({ id: ++sims.ids, enabled: false, rgb: 1, alpha: 0, px: 0.5, py: 0.5, scale: 1, tweens: [], zooms: [] });
const emptySlot = (sims: SlotSims): SimSlot => ({ a: blankImage(sims), b: blankImage(sims), foreIsA: true, x: 0, y: 0, pos: [], sx: 0, sy: 0, shakes: [], rot: 0, rots: [], ax: 1, ay: 1, seq: null, at: Number.NEGATIVE_INFINITY });
export const foreOf = (s: SimSlot): SlotImage => (s.foreIsA ? s.a : s.b);
export const backOf = (s: SimSlot): SlotImage => (s.foreIsA ? s.b : s.a);
export const drawnOf = (s: SimSlot): SlotImage[] => [backOf(s), foreOf(s)].filter((i) => i.enabled && i.sprite !== undefined);
// Step times are sums of float seconds; a tween ending within this of a command counts as ended before it.
const EPS_MS = 1e-6;
const endOf = (t: Timed) => t.start + t.sec * 1000;
const progress = (t: Timed, now: number) => (t.sec > 0 && now < endOf(t) - EPS_MS ? Math.min(1, Math.max(0, (now - t.start) / (t.sec * 1000))) : 1);

function writeImage(img: SlotImage, t: ImageTween, u: number): void {
    const from = t.from ?? { rgb: img.rgb, a: img.alpha };
    const k = t.ease(u);
    if (t.writes !== "a") img.rgb = from.rgb + (t.to.rgb - from.rgb) * k;
    if (t.writes !== "rgb") img.alpha = from.a + (t.to.a - from.a) * k;
}

function finishImage(slot: SimSlot, img: SlotImage, t: ImageTween): void {
    writeImage(img, t, 1);
    t.done = true;
    // `<_GenBackImageTween>b__35_0` disables the back image when its fade completes.
    if (t.hidesBack && backOf(slot) === img) img.enabled = false;
    if (t.resetsSlot) resetSlot(slot);
}

function writePos(slot: SimSlot, t: PosTween, u: number): void {
    const from = t.from ?? { x: slot.x, y: slot.y };
    const k = OUT_CUBIC(u);
    slot.x = from.x + (t.to.x - from.x) * k;
    slot.y = from.y + (t.to.y - from.y) * k + (t.jump && u < 1 ? jumpHeight(u, t.jump.power, t.jump.times) : 0);
}

function writeShake(slot: SimSlot, t: ShakeTween, u: number): void {
    const o = t.origin ?? { x: slot.sx, y: slot.sy };
    const [dx, dy] = u >= 1 ? [0, 0] : shakeAt(t.path, t.sec * OUT_CUBIC(u));
    slot.sx = o.x + dx;
    slot.sy = o.y + dy;
}

function writeRot(slot: SimSlot, t: RotTween, u: number): void {
    slot.rot = (t.from ?? slot.rot) + t.by * u;
}

function writeZoom(img: SlotImage, t: ZoomTween, u: number): void {
    img.px = t.from.px + (t.to.px - t.from.px) * u;
    img.py = t.from.py + (t.to.py - t.from.py) * u;
    img.scale = t.from.scale + (t.to.scale - t.from.scale) * u;
}

/** Writes every tween of a slot at `now`: those that ended since write their end in end order, then the live ones in creation order. */
function writeSlot(slot: SimSlot, now: number): void {
    slot.at = now;
    const images = () => [slot.a, slot.b];
    type Job = { t: Timed; run: (u: number) => void; finish: () => void };
    const jobs: Job[] = [];
    for (const img of images()) {
        for (const t of img.tweens) jobs.push({ t, run: (u) => writeImage(img, t, u), finish: () => finishImage(slot, img, t) });
        for (const t of img.zooms) jobs.push({ t, run: (u) => writeZoom(img, t, u), finish: () => writeZoom(img, t, 1) });
    }
    for (const t of slot.pos) jobs.push({ t, run: (u) => writePos(slot, t, u), finish: () => writePos(slot, t, 1) });
    for (const t of slot.shakes) jobs.push({ t, run: (u) => writeShake(slot, t, u), finish: () => writeShake(slot, t, 1) });
    for (const t of slot.rots) jobs.push({ t, run: (u) => writeRot(slot, t, u), finish: () => writeRot(slot, t, 1) });
    const live = jobs.filter((j) => !j.t.done && now >= j.t.start);
    for (const j of live.filter((j) => now > endOf(j.t)).sort((p, q) => endOf(p.t) - endOf(q.t))) {
        if (j.t.done) continue;
        j.finish();
        j.t.done = true;
    }
    for (const j of live.sort((p, q) => p.t.start - q.t.start)) {
        if (j.t.done) continue;
        const u = progress(j.t, now);
        if (u >= 1) {
            j.finish();
            j.t.done = true;
        } else j.run(u);
    }
}

// `ClearSelfAndImageHolders`, the OnComplete of a bare clean's own `SlotCleanChar` tween: empty, back faded, `_offset` zeroed.
function resetSlot(slot: SimSlot): void {
    slot.foreIsA = !slot.foreIsA;
    for (const img of [slot.a, slot.b]) {
        for (const t of img.tweens) t.done = true;
        img.enabled = false;
        img.alpha = 0;
        img.name = undefined;
    }
    slot.x = 0;
    slot.y = 0;
    for (const t of slot.pos) t.done = true;
    // `_ResetLocationAndTween` also zeroes the rotation and the axis scale.
    slot.rot = 0;
    slot.ax = 1;
    slot.ay = 1;
    for (const t of slot.rots) t.done = true;
}

/** A tween's start value is read at its first update, so every start is reached in time order before `now` is written. */
export function stepSlots(sims: SlotSims, now: number): void {
    for (const slot of Object.values(sims.slots)) {
        if (!slot) continue;
        const pending = () => [
            ...[slot.a, slot.b].flatMap((img) => img.tweens.filter((t) => t.from === null && !t.done).map((t) => ({ t, capture: () => (t.from = { rgb: img.rgb, a: img.alpha }) }))),
            ...slot.pos.filter((t) => t.from === null && !t.done).map((t) => ({ t, capture: () => (t.from = { x: slot.x, y: slot.y }) })),
            ...slot.shakes.filter((t) => t.origin === null && !t.done).map((t) => ({ t, capture: () => (t.origin = { x: slot.sx, y: slot.sy }) })),
            ...slot.rots.filter((t) => t.from === null && !t.done).map((t) => ({ t, capture: () => (t.from = slot.rot) })),
        ];
        for (;;) {
            const next = pending()
                .filter((p) => p.t.start < now)
                .sort((p, q) => p.t.start - q.t.start)[0];
            if (!next) break;
            if (next.t.start > slot.at) writeSlot(slot, next.t.start);
            const same = pending().filter((p) => p.t.start === next.t.start);
            for (const p of same) p.capture();
            settleFresh(slot, next.t.start);
        }
        if (now > slot.at) writeSlot(slot, now);
        for (const img of [slot.a, slot.b]) {
            if (img.tweens.some((t) => t.done)) img.tweens = img.tweens.filter((t) => !t.done);
            if (img.zooms.some((t) => t.done)) img.zooms = img.zooms.filter((t) => !t.done);
        }
        if (slot.pos.some((t) => t.done)) slot.pos = slot.pos.filter((t) => !t.done);
        if (slot.shakes.some((t) => t.done)) slot.shakes = slot.shakes.filter((t) => !t.done);
        if (slot.rots.some((t) => t.done)) slot.rots = slot.rots.filter((t) => !t.done);
    }
}

// A zero-length DOColor still goes into the Sequence and first updates after the batch, whose focus sets are instant.
/** A tween's first update, once the instant that made it is over: a zero duration completes, without re-running the older tweens. */
function settleFresh(slot: SimSlot, now: number): void {
    const fresh: Array<{ t: Timed; finish: () => void }> = [];
    for (const img of [slot.a, slot.b]) for (const t of img.tweens) fresh.push({ t, finish: () => finishImage(slot, img, t) });
    for (const t of slot.pos) fresh.push({ t, finish: () => writePos(slot, t, 1) });
    for (const t of slot.shakes) fresh.push({ t, finish: () => writeShake(slot, t, 1) });
    for (const t of slot.rots) fresh.push({ t, finish: () => writeRot(slot, t, 1) });
    for (const f of fresh.filter((f) => !f.t.done && f.t.start === now && f.t.sec <= 0).sort((p, q) => p.t.start - q.t.start)) {
        f.finish();
        f.t.done = true;
    }
}

function slotOf(sims: SlotSims, k: Slot): SimSlot {
    const s = sims.slots[k] ?? emptySlot(sims);
    sims.slots[k] = s;
    return s;
}

/** A Sequence is reused until its OnComplete marked it played; once started it refuses inserts, which then play at once. */
function placed(slot: SimSlot, now: number, sec: number, seq: SeqInsert | undefined): number {
    const s = slot.seq;
    if (!seq || !s || s.created < now) return now;
    const start = s.created + seq.delay * 1000;
    s.end = Math.max(s.end, start + sec * 1000);
    return start;
}

const repeat360 = (v: number) => Math.min(360, Math.max(0, v - Math.floor(v / 360) * 360));

/** `AVGUtils.CreateRotateTween`: the signed shortest turn to `angle`, then forced counter-clockwise with `inverse` and clockwise without, plus `circles` whole turns, added on the local z (`LocalAxisAdd`). */
export function rotateBy(current: number, angle: number, inverse: boolean, circles: number): number {
    let d = repeat360(repeat360(angle) - repeat360(current));
    if (d > 180) d -= 360;
    const turns = circles * 360;
    return inverse ? (d >= 0 ? d : d + 360) + turns : (d <= 0 ? d : d - 360) - turns;
}

export const axisScale = (v: number): number => (v === 0 ? 1e-4 : v);

const played = (s: SlotSeq, now: number) => s.attachedAt !== undefined && (s.attachedAt < s.end || s.attachedAt === s.created) && now >= s.end && now > s.created;

export function applySlotEvent(sims: SlotSims, e: SlotEvent, now: number, instant: boolean): void {
    stepSlots(sims, now);
    const slot = slotOf(sims, e.slot);
    slot.at = Math.max(slot.at, now);
    const sec = instant ? 0 : "sec" in e ? e.sec : 0;
    const seq = "seq" in e && !instant ? e.seq : "seq" in e && e.seq ? { delay: 0 } : undefined;
    switch (e.kind) {
        case "slotSeq": {
            if (!slot.seq || played(slot.seq, now)) slot.seq = { created: now, end: now };
            if (e.end && slot.seq.attachedAt === undefined) slot.seq.attachedAt = now;
            break;
        }
        case "slotSet": {
            // `NeedSkipAnimation` runs a zero-length bare clean's `ClearSelfAndImageHolders` at once.
            if (e.reset && sec <= 0) {
                resetSlot(slot);
                break;
            }
            const old = foreOf(slot);
            if (e.mode === "swap" && e.resetPos && old.name !== "char_empty") {
                slot.x = 0;
                slot.y = 0;
            }
            if (e.mode === "swap" && e.resetPos) {
                slot.ax = 1;
                slot.ay = 1;
            }
            slot.foreIsA = !slot.foreIsA;
            // `_LoadImage` DOKills the incoming image's tweens, not the zoom, which has no target.
            const fore = foreOf(slot);
            for (const t of fore.tweens) t.done = true;
            fore.rgb = 1;
            fore.black = e.black;
            if (e.mode === "swap" && e.sprite && e.name) {
                // `_SetImage` copies the hub's rect onto the image (`AssignLocalSettings`), clearing an old zoom; a running CharZoom writes on.
                Object.assign(fore, { enabled: true, name: e.name, sprite: e.sprite, alpha: e.alphaFrom, px: 0.5, py: 0.5, scale: 1 });
                fore.tweens.push({ start: placed(slot, now, sec, seq), sec, writes: "rgba", ease: LINEAR, from: null, to: { rgb: e.rgb, a: e.alphaTo }, hidesBack: false, blocking: e.blocking, done: false });
            } else {
                // `SlotCleanChar` loads the `char_empty` key, which `Set` later checks; a failed load leaves none.
                Object.assign(fore, { enabled: false, name: e.name, alpha: 0 });
                if (e.reset) fore.tweens.push({ start: placed(slot, now, sec, seq), sec, writes: "a", ease: LINEAR, from: null, to: { rgb: 1, a: 0 }, hidesBack: false, resetsSlot: true, blocking: e.blocking, done: false });
            }
            for (const t of old.tweens) t.done = true;
            old.tweens.push({ start: now, sec, writes: "a", ease: LINEAR, from: null, to: { rgb: old.rgb, a: 0 }, hidesBack: true, blocking: false, done: false });
            break;
        }
        case "slotColor": {
            const img = foreOf(slot);
            if (sec > 0) img.tweens.push({ start: now, sec, writes: "rgb", ease: OUT_QUAD, from: null, to: { rgb: e.rgb, a: img.alpha }, hidesBack: false, blocking: e.blocking, done: false });
            else img.rgb = e.rgb;
            break;
        }
        case "slotFocus":
            foreOf(slot).rgb = e.rgb;
            break;
        case "slotAlpha": {
            const img = foreOf(slot);
            if (sec > 0) {
                img.alpha = e.from;
                img.tweens.push({ start: placed(slot, now, sec, seq), sec, writes: "rgba", ease: LINEAR, from: null, to: { rgb: e.rgb, a: e.to }, hidesBack: false, blocking: e.blocking, done: false });
            } else img.alpha = e.to;
            break;
        }
        case "slotMove": {
            const to = e.mode === "rel" ? { x: slot.x + (e.x ?? 0), y: slot.y + (e.y ?? 0) } : { x: e.x ?? slot.x, y: e.y ?? slot.y };
            if (sec <= 0) {
                slot.x = to.x;
                slot.y = to.y;
                break;
            }
            if (e.mode === "fromTo") {
                slot.x = e.fromX ?? slot.x;
                slot.y = e.fromY ?? slot.y;
            }
            slot.pos.push({ start: placed(slot, now, sec, seq), sec, from: null, to, blocking: e.blocking, done: false });
            break;
        }
        case "slotJump":
            slot.pos.push({ start: placed(slot, now, sec, seq), sec, from: null, to: { x: slot.x + e.x, y: slot.y + e.y }, jump: { power: e.power, times: e.times }, blocking: e.blocking, done: false });
            break;
        case "slotShake":
            if (sec > 0) slot.shakes.push({ start: placed(slot, now, sec, seq), sec, path: shakePath({ seconds: sec, strength: [e.power, e.power], vibrato: e.times, randomness: e.randomness, fadeOut: true, vector: false, seed: e.seed }), origin: null, blocking: e.blocking, done: false });
            break;
        case "slotZoom": {
            const img = foreOf(slot);
            const t: ZoomTween = { start: placed(slot, now, sec, seq), sec, from: { px: img.px, py: img.py, scale: img.scale }, to: { px: e.px, py: e.py, scale: e.scale }, blocking: e.blocking, done: false };
            img.zooms.push(t);
            break;
        }
        case "slotRotate":
            if (sec <= 0) slot.rot = e.angle;
            else slot.rots.push({ start: placed(slot, now, sec, seq), sec, by: rotateBy(slot.rot, e.angle, e.inverse, e.circles), from: null, blocking: e.blocking, done: false });
            break;
        case "slotAxis":
            if (e.x !== null) slot.ax = axisScale(e.x);
            if (e.y !== null) slot.ay = axisScale(e.y);
            break;
    }
    stepSlots(sims, now);
}

/** A skipped wait: the slot tweens it was holding on finish now; the others run on. */
export function finishBlockingSlots(sims: SlotSims, now: number): void {
    stepSlots(sims, now);
    for (const slot of Object.values(sims.slots)) {
        if (!slot) continue;
        for (const img of [slot.a, slot.b]) {
            for (const t of img.tweens) if (!t.done && t.blocking) finishImage(slot, img, t);
            for (const t of img.zooms)
                if (!t.done && t.blocking) {
                    writeZoom(img, t, 1);
                    t.done = true;
                }
        }
        for (const t of slot.pos)
            if (!t.done && t.blocking) {
                writePos(slot, t, 1);
                t.done = true;
            }
        for (const t of slot.shakes)
            if (!t.done && t.blocking) {
                writeShake(slot, t, 1);
                t.done = true;
            }
        for (const t of slot.rots)
            if (!t.done && t.blocking) {
                writeRot(slot, t, 1);
                t.done = true;
            }
    }
    stepSlots(sims, now);
}

export function slotsRunning(sims: SlotSims): boolean {
    return Object.values(sims.slots).some((s) => s !== undefined && (s.pos.some((t) => !t.done) || s.shakes.some((t) => !t.done) || s.rots.some((t) => !t.done) || [s.a, s.b].some((i) => i.tweens.some((t) => !t.done) || i.zooms.some((t) => !t.done))));
}
