/**
 * The story engine: a deterministic interpreter over `StoryScript.commands`.
 *
 * Pure TypeScript, no React. `step()` runs commands from the current index
 * until it HALTS at a text line, a decision, or the end, and returns the
 * frames the renderer plays in order (so a blocker fade to black, an image
 * swap and a fade back are three frames, not one final state) plus the audio
 * effects to fire. `goTo()` re-executes from command 0 with a choice map,
 * which is how Back and resume work: the engine has no undo, only replay.
 *
 * Scene semantics are READ out of the client binary and the shipped prefabs,
 * not inferred from the corpus: `docs/story-reader-il2cpp-scene.md`,
 * `docs/story-reader-il2cpp-characters.md` and `docs/story-reader-avg-prefab.md`.
 * Corpus counts (from `docs/story-reader.md`, section 2) say how much each rule
 * is worth, never what the rule is. Everything the engine does not model is
 * consumed without throwing and counted in `unhandledKinds`.
 *
 * WHAT THIS FILE OWNS is the walk and the halt contract: `Halt`, `Effect`,
 * `StepResult`, `Engine` and the command switch inside `build`. The vocabulary
 * that switch writes into lives in `scene.ts`, the readers that turn a wire
 * string into a number or a slot in `args.ts`, and the DOTween curve table in
 * `ease.ts`.
 *
 * The walk is one function on purpose: its 52 kinds share the walk state and closures.
 */
import type { StoryCommand } from "#/types/generated/StoryCommand";
import type { StoryScript } from "#/types/generated/StoryScript";
import type { VideoSources } from "#/types/generated/VideoSources";
import { STAMP_CLIP_END, stampFrom } from "./animtext";
import { adaptOf, bool, clientCommands, int, key, num, slotOf } from "./args";
import { applyBgEffect, applyEffect, applyImgEffect, type BgEffect, type DisplayAxis, dropRetired, effectFor, IMG_EFFECT_KEY, landedEffects, settleRetired } from "./bgeffect";
import { CANVAS_H, CANVAS_W, interludeMask, LEGACY_SLOT, SLOT_X } from "./canvas";
import { applyEvent, type ClockEvent, createSim, type Pose, type StickerPose, type StickerProp, type StickerStep, stepSim } from "./clockSim";
import { type AnimatedKv, CHAOS_DEFAULT_FADE, CHARACTER_DISPLAY_FADE, chaosFrom, type Display, type DisplaySlot, displayBlocks, displayTween, EASE_SMOOTH_STEP, kvEntryFrom, SPELL_CLIP_SEC, slotOfDisplay, spellCaster, spellHides, spellShown, spellStyleOf } from "./displays";
import { EASE_LINEAR, EASE_OUT_CUBIC, EASE_OUT_QUAD, easeCurve, easeOf } from "./ease";
import { clamp01 } from "./num";
import {
    blackRampOf,
    blockerSlides,
    type CgItem,
    type Curtain,
    type CutinStyle,
    characterId,
    cloneState,
    DOTWEEN_DEFAULT_EASE_NAME,
    type FocusOut,
    type Frame,
    type ImageLayer,
    type InterludePanel,
    initialState,
    layerFrom,
    mixRgba,
    nativeSizeOf,
    type Overlay,
    overlayFrom,
    type Rgba,
    type SceneState,
    type Slot,
    STICKER_DELAY_DEFAULT,
    STICKER_TAKEDOWN_SEC,
    SUBTITLE_ORIGIN_DELAY,
    typedLength,
} from "./scene";
import { axisScale, foreOf, isSlotEvent, rotateBy, slotSeedsOf } from "./slotSim";
import { spellDrawable } from "./spellSticker";
import { parseStoryText, plainStoryText, renderLine, substitute } from "./text";

/**
 * `camerashake` is `DOShakePosition`: strength `(xstrength 1.0, ystrength
 * 0.0)`, vibrato 10, randomness 90, fadeOut FALSE, and `stop=true` resets it.
 * It blocks only with `block=true` and a duration of 0 or more. An absent or negative duration is a TEN second shake with
 * `SetLoops(-1)`: it runs until the next shake or a stop. `seed` is the
 * command's line, so a replay shakes the same path.
 */
export interface CameraShake {
    kind: "cameraShake";
    stop: boolean;
    duration: number;
    loop: boolean;
    xStrength: number;
    yStrength: number;
    vibrato: number;
    randomness: number;
    fadeOut: boolean;
    seed: number;
}

export type Effect =
    /** `delay` is `AudioPlayOption.delay` (+0xc), raw seconds: the cue starts that late (`PlayDelayed`). */
    | { kind: "music"; intro?: string; loop?: string; volume: number; crossfade: number; delay: number }
    | { kind: "stopMusic"; fade: number }
    | { kind: "sound"; url: string; volume: number; loop: boolean; delay: number; channel?: string }
    | { kind: "stopSound"; channel?: string; fade: number }
    | { kind: "musicVolume"; volume: number; fade: number }
    | { kind: "sfxVolume"; volume: number; fade: number; channel?: string }
    | { kind: "theater"; on: boolean }
    | CameraShake;

const KEYS4 = ["x", "y", "xScale", "yScale"] as const;

const ENTER_OFFSET: Record<string, [number, number]> = { left: [-1152, 0], right: [1152, 0], up: [0, 1072], down: [0, -1072] };

const BLOCKER_DEFAULT_FADE = 0.4;
const CURTAIN_DEFAULT_FADE = 0.4;
const DIM_RGB = 0.5;
const DIALOG_FADE_SEC = 0.15;
/** Not a duration: it orders what follows a blocking command after the frame the runner yields there. */
const BATCH_YIELD_SEC = 1e-6;
const INTERLUDE_FADE_SEC = 3;
const ACTION_DEFAULT_FADE: Record<string, number> = { move: 0.5, jump: 0.5, shake: 0.5, zoom: 1, exit: 1 };

const CUTIN_DEFAULT_FADE = 0.4;

const CUTIN_STYLES: readonly CutinStyle[] = ["horiz_expand_center", "horiz_expand_left2right", "horiz_expand_right2left", "vert_expand_center"];

function cutinStyleOf(raw: string | undefined): CutinStyle {
    return CUTIN_STYLES.find((s) => s === raw) ?? "fade";
}

const EXIT_OFFSET: Record<Slot, [number, number]> = { l: [-952, 1352], m: [-1152, 1152], r: [-1352, 952] };

function pairOf(raw: string | undefined): [number, number] | undefined {
    if (raw === undefined) return undefined;
    const parts = raw.split(",").map((v) => num(v, Number.NaN));
    return parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1]) ? [parts[0], parts[1]] : undefined;
}

function randomOf(a: StoryCommand["args"]): number {
    const raw = (a.random ?? a.randomness ?? "").trim().toLowerCase();
    if (raw === "true") return 1;
    if (raw === "false") return 0;
    return num(raw, 10);
}

function tweenLanded<O extends Overlay>({ tweenEnd, ...o }: O): Omit<O, "tweenEnd"> {
    return tweenEnd ? { ...o, ...tweenEnd } : o;
}

/** What a landing draws of a step's last frame: every running tween at its end. */
export function settled(s: SceneState): SceneState {
    const { stickersGone: _faded, ...rest } = s;
    const stickers = Object.fromEntries(Object.entries(rest.stickers).map(([k, { type: _typed, ...o }]) => [k, tweenLanded(o)]));
    const subtitle = rest.subtitle ? (({ type: _typed, ...o }) => o)(rest.subtitle) : undefined;
    const curtains = rest.curtains ? Object.fromEntries(Object.entries(rest.curtains).map(([k, { from: _start, ...c }]) => [k, { ...c, fadeSec: 0, delaySec: 0 }])) : rest.curtains;
    if (rest.effects.grayscaleClear) {
        const { grayscaleClear: _pending, ...effects } = rest.effects;
        rest.effects = { ...effects, grayscale: 0 };
    }
    const interludes = Object.fromEntries(Object.entries(rest.interludes).map(([k, { fadeIn: _opening, ...p }]) => [k, p]));
    return rest.chaos ? { ...rest, stickers, subtitle, curtains, interludes, chaos: { ...rest.chaos, fadeSec: 0 } } : { ...rest, stickers, subtitle, curtains, interludes };
}

interface StickerTweenStep {
    prop: StickerProp;
    from: number[];
    to: number[];
    sec: number;
    join: boolean;
}

/** `AVGUtils.GenVec`: exactly two comma parts that both parse, else zero. */
function genVec(raw: string | undefined): number[] {
    const parts = (raw ?? "").split(",");
    const v = parts.map((p) => (p.trim() === "" ? Number.NaN : Number(p)));
    return parts.length === 2 && v.every(Number.isFinite) ? v : [0, 0];
}
export type LineSurface = "box" | "subtitle" | "sticker";

/**
 * A `video` halt carries the resolved sources and the command's own args, so
 * the player never has to look the clip up again. An UNRESOLVED reference is
 * not a halt at all: 13 of the 25 `res` values the EN scripts name have no
 * file, and the engine skips those and counts them as `video:missing` rather
 * than stopping the reader on a black rectangle.
 */
export type Halt =
    | { kind: "line"; speaker?: string; text: string; isNarration: boolean; surface: LineSurface; multiline?: MultilinePart; stickerWhole?: string; autoSec?: number; autoNever?: true }
    | { kind: "decision"; options: string[]; values: string[] }
    | { kind: "video"; res: string; sources: VideoSources; args: StoryCommand["args"] }
    | { kind: "end" };

interface MultilinePart {
    typedFrom: number;
    charDelay?: number;
    part: string;
}

export interface StepResult {
    halt: Halt;
    timeline: Frame[];
    effects: Effect[];
    effectTimes: number[];
    /** The renderer-clocked commands of this step in order, `at` in step seconds (`clockSim.ts`). */
    clock: ClockEvent[];
    /** Ordinal of this halt, 0-based. */
    haltIndex: number;
    /** Texts the backlog logs in this step besides the halt's own line: every sticker with text and no `hidelog` (`PlaybackPanel._ExecuteSticker`). */
    logged?: string[];
    unlogged?: boolean;
    /**
     * The script line (`StoryCommand.line`, 1-based in the file) of the command
     * that halted: the line a `?line=N` link names. Absent on the end.
     */
    line?: number;
}

export interface EngineOptions {
    nickname: string;
    /**
     * `AVGController.animateRatio`: the ONE number every duration is multiplied
     * by. Default 1. The game's skip is this ratio at zero, which is why
     * `NeedSkipAnimation` is `MathUtil.IsZero(scaledTime)` and nothing else.
     */
    animateRatio?: number;
    /**
     * The "Play cutscene videos" setting. Default on; an
     * explicit `false` is the OFF switch, so a missing option is never read as
     * off. With it off a `[Video]` is skipped and counted as `video:off`, and
     * the reader has exactly the halt count it had before cutscenes shipped.
     */
    videos?: boolean;
    /**
     * `legacyInterlude`: restore the pre-2026-09-29 interlude, one full-stage
     * image per channel that `switch=false` removes. Kill switch for the mask
     * reading; an explicit `true` is the only thing that turns it on.
     */
    legacyInterlude?: boolean;
}

/** A name a command referenced that the wire `assets` maps have no entry for. */
export interface UnresolvedAsset {
    kind: "background" | "image" | "character" | "music" | "sound" | "video" | "effect";
    name: string;
}

export interface Engine {
    step(choiceForPendingDecision?: string): StepResult;
    goTo(haltIndex: number, choices: Record<number, string>): StepResult;
    begin(): StepResult;
    readonly haltIndex: number;
    readonly totalHalts: number;
    readonly unhandledKinds: Record<string, number>;
    /**
     * Names with no entry in `assets`: 17 over the EN corpus (12 characters, 2
     * images, 2 music keys, 1 sound). Recording them is what stops the
     * renderer building a URL out of a name that has none, which would be a
     * request that 404s.
     */
    readonly unresolvedAssets: UnresolvedAsset[];
    /** The chosen value per decision ordinal so far. */
    readonly choices: Record<number, string>;
    readonly state: SceneState;
    readonly atEnd: boolean;
    /** The music the script last asked for (a `music` or `stopMusic` effect), so a replay can restore it. */
    readonly currentMusic: Effect | null;
    /**
     * The LOOPING sounds that are still running at the current halt, keyed by
     * channel, and the script's own level per channel. A replay fires only the
     * last step's effects, so without these a `goTo` (Back, resume, `?halt=`)
     * drops every ambience the script established earlier and keeps whatever
     * channel levels the previous walk happened to leave behind.
     */
    readonly currentSounds: Extract<Effect, { kind: "sound" }>[];
    readonly currentSfxLevels: Record<string, number>;
    readonly theater: boolean;
    readonly header: { key?: string; text: string } | null;
    /** The live `animateRatio`; a settings change retunes the engine without rebuilding it. */
    animateRatio: number;
}

// `animtextclean` is registered by no executor in 2.8.01 or 36.7.22, and no Lua hotfix adds it.
const NO_OP_KINDS = ["skipnode", "skiptothis", "tutorial", "gotopage", "startbattle", "warp", "duration", "fadetime", "animtextclean"];

/** The command kinds the engine models. `unhandledKinds` never lists one of these. */
export const HANDLED_KINDS: ReadonlySet<string> = new Set([
    "name",
    "text",
    "narration",
    "multiline",
    "dialog",
    "voicewithin",
    "sticker",
    "stickerclear",
    "subtitle",
    "decision",
    "predicate",
    "character",
    "charslot",
    "image",
    "imagerotate",
    "background",
    "blocker",
    "delay",
    "playmusic",
    "stopmusic",
    "musicvolume",
    "playsound",
    "stopsound",
    "soundvolume",
    "camerashake",
    "cameraeffect",
    "header",
    "imagetween",
    "backgroundtween",
    "largebgtween",
    "characteraction",
    "charactercutin",
    "curtain",
    "focusout",
    "largebg",
    "gridbg",
    "popupdialog",
    "interlude",
    "video",
    "cgitem",
    "hidecgitem",
    "showitem",
    "hideitem",
    "verticalbg",
    "theater",
    "timersticker",
    "timerclear",
    "stickertween",
    "focusparam",
    "title",
    "div",
    "bgeffect",
    "effect",
    "imgeffect",
    "animtext",
    "avgdisplay",
    "spellsticker",
    "spellstickerclear",
    "cgitemshake",
    ...NO_OP_KINDS,
]);

function build(script: StoryScript, options: EngineOptions, total: number): Engine {
    const commands = clientCommands(script.commands, script.keyCase);
    const nickname = options.nickname.trim() === "" ? "Doctor" : options.nickname;
    const legacyInterlude = options.legacyInterlude === true;
    let animateRatio = Number.isFinite(options.animateRatio) ? Math.max(0, options.animateRatio as number) : 1;
    const unhandledKinds: Record<string, number> = {};
    const unresolvedAssets: UnresolvedAsset[] = [];
    const unresolvedSeen = new Set<string>();
    let pc = 0;
    let state = initialState();
    let haltIndex = -1;
    let choices: Record<number, string> = {};
    let decisionOrdinal = -1;
    let pendingDecision: { values: string[] } | null = null;
    let skipping = false;
    let atEnd = false;
    let currentMusic: Effect | null = null;
    // Live loops keyed by channel; a loop with no channel cannot be addressed
    // by `[stopsound]` and is not replayable, so it is not tracked.
    let currentSounds = new Map<string, Extract<Effect, { kind: "sound" }>>();
    let sfxLevels: Record<string, number> = {};
    let actionSeq = 0;
    let swapSeq = 0;
    let layerSeq = 0;
    let effectSeq = 0;
    let multiline: string | null = null;
    let stickerSteps: Record<string, StickerTweenStep[]> = {};
    let containerObjects = 0;
    let stickerPool: number[] = [];
    let spellBlocking: string | null = null;
    let stampAge: Record<string, number> = {};
    let stampAt: Record<string, number> = {};
    let theater = false;
    let header: { key?: string; text: string } | null = null;
    let blockerTween: { halt: number; start: number; sec: number; from: Rgba; to: Rgba; haltAt?: number } | null = null;
    let blockerImageSeq = 0;
    let grayClear: { halt: number; at: number } | null = null;
    let lastDialog = initialState().dialogVisible;
    let lastInterludes: Record<string, string> = {};
    let slotSeqs: Partial<Record<Slot, { halt: number; created: number; end: number; attachedAt?: number }>> = {};

    /**
     * Every duration in the client is ONE multiply: `CalculateFadetime` loads
     * the argument, reads `AVGController.get_animateRatio` and returns the
     * product. A reverse scan of that getter returns eleven sites and not one
     * carries an `fmin`, an `fmax` or a constant comparison, so the 1.5 s
     * clamps this reader shipped were an invention.
     */
    const scaleSec = (raw: number): number => {
        if (!Number.isFinite(raw) || raw <= 0) return 0;
        return raw * animateRatio;
    };

    const rawSec = (raw: number): number => (animateRatio === 0 || !Number.isFinite(raw) ? 0 : Math.max(0, raw));
    const unhandled = (kind: string) => {
        unhandledKinds[kind] = (unhandledKinds[kind] ?? 0) + 1;
    };
    /** Record a name the wire maps do not carry, once per kind and name. */
    const unresolved = (kind: UnresolvedAsset["kind"], name: string) => {
        const seen = `${kind}:${name}`;
        if (unresolvedSeen.has(seen)) return;
        unresolvedSeen.add(seen);
        unresolvedAssets.push({ kind, name });
    };
    /**
     * A background or CG layer with its `native` rect attached. Only the
     * SKIPPED `screenadapt` arm reads a size, so a missing one is only a
     * defect there, and it is counted as `imageSize:missing` beside the
     * unhandled kinds rather than thrown.
     */
    const makeLayer = (a: StoryCommand["args"], name: string, url: string, previous?: ImageLayer): ImageLayer => {
        const native = nativeSizeOf(script.assets, key(name));
        if (!native && adaptOf(a.screenadapt) === "native") unhandled("imageSize:missing");
        return layerFrom(a, name, url, native, previous);
    };

    function reset() {
        pc = 0;
        state = initialState();
        haltIndex = -1;
        choices = {};
        decisionOrdinal = -1;
        pendingDecision = null;
        skipping = false;
        atEnd = false;
        currentMusic = null;
        currentSounds = new Map();
        sfxLevels = {};
        actionSeq = 0;
        swapSeq = 0;
        layerSeq = 0;
        effectSeq = 0;
        multiline = null;
        stickerSteps = {};
        containerObjects = 0;
        stickerPool = [];
        spellBlocking = null;
        stampAge = {};
        stampAt = {};
        theater = false;
        header = null;
        blockerTween = null;
        blockerImageSeq = 0;
        grayClear = null;
        slotSeqs = {};
        lastDialog = initialState().dialogVisible;
        lastInterludes = {};
    }

    function step(choice?: string): StepResult {
        const timeline: Frame[] = [];
        const effects: Effect[] = [];
        const effectTimes: number[] = [];
        const clockEvents: ClockEvent[] = [];
        const poseOfLayer = (l: ImageLayer | undefined) => (l ? { url: l.url, pose: { x: l.x, y: l.y, xScale: l.xScale, yScale: l.yScale } } : undefined);
        const layerSeed = { image: poseOfLayer(state.image), background: poseOfLayer(state.background) };
        const curtainSeed = () => Object.fromEntries(Object.entries(state.curtains ?? {}).map(([d, c]) => [d, { fill: c.fill, alpha: c.alpha, grad: c.grad, feather: c.feather === true }]));
        let curtainStart: ReturnType<typeof curtainSeed> | undefined;
        const slotSeed = () => slotSeedsOf(state);
        let slotStart: ReturnType<typeof slotSeed> | undefined;
        let grayStart: number | undefined;
        type Unclocked<E> = E extends ClockEvent ? Omit<E, "at"> : never;
        const slotEvent = (e: Unclocked<ClockEvent>) => clockEvents.push({ ...e, at: clock() } as ClockEvent);
        /** The slot's cached Sequence as `_GetCachedSlotSeq` hands it out; across halts a Sequence is taken as finished. */
        const seqOf = (k: Slot, end: boolean) => {
            const now = clock();
            let s = slotSeqs[k];
            const crossed = s !== undefined && s.halt !== haltIndex;
            const done = s !== undefined && s.attachedAt !== undefined && (s.attachedAt < s.end || s.attachedAt === s.created) && (crossed || (now >= s.end && now > s.created));
            if (!s || done) {
                s = { halt: haltIndex, created: now, end: now };
                slotSeqs[k] = s;
            }
            const seq = s;
            if (end && seq.attachedAt === undefined && seq.halt === haltIndex && (now < seq.end || now === seq.created)) seq.attachedAt = now;
            const accepted = seq.halt === haltIndex && seq.created === now;
            return {
                accepted,
                insert: (delay: number, sec: number) => {
                    if (accepted) seq.end = Math.max(seq.end, seq.created + delay + sec);
                },
                waitSec: () => (seq.halt === haltIndex ? Math.max(0, seq.end - now) : 0),
            };
        };
        const swapEvent = (target: "image" | "background", raw: number, block: boolean) => {
            const shown = poseOfLayer(state[target]);
            const sec = scaleSec(raw);
            const timing = { sec, blocking: block && sec > 0 };
            clockEvents.push(shown ? { at: clock(), kind: "show", target, ...shown, layer: { ...(state[target] as ImageLayer) }, ...timing } : { at: clock(), kind: "hide", target, ...timing });
        };
        const logged: string[] = [];
        let unlogged = false;
        const clock = () => timeline.reduce((s, f) => s + (f.blocking ? f.transitionSec : 0) + f.holdSec, 0);
        const pushEffect = effects.push.bind(effects);
        Object.defineProperty(effects, "push", {
            enumerable: false,
            value: (...items: Effect[]) => {
                const at = clock();
                for (const _ of items) effectTimes.push(at);
                return pushEffect(...items);
            },
        });
        // Push a snapshot of the state as a new frame. `sec` is RAW script
        // seconds; the ratio is applied here so no call site can forget it.
        const frame = (sec: number, blocking: boolean, ease?: string) => {
            if (state.dialogVisible !== lastDialog) clockEvents.push({ at: clock(), kind: "dialog", visible: state.dialogVisible, sec: animateRatio === 0 ? 0 : DIALOG_FADE_SEC });
            lastDialog = state.dialogVisible;
            for (const ch of new Set([...Object.keys(lastInterludes), ...Object.keys(state.interludes)])) {
                const panel = state.interludes[ch];
                const sig = panel ? JSON.stringify(panel) : "";
                if (sig === (lastInterludes[ch] ?? "")) continue;
                clockEvents.push({ at: clock(), kind: "interlude", channel: ch, panel: panel ? { ...panel } : null, sec: scaleSec(sec), blocking });
                if (panel) lastInterludes[ch] = sig;
                else delete lastInterludes[ch];
            }
            timeline.push({ state: cloneState(state), transitionSec: scaleSec(sec), holdSec: 0, blocking, ease });
        };
        const rawFrame = (sec: number, blocking: boolean, ease?: string) => {
            frame(sec, blocking, ease);
            timeline[timeline.length - 1].transitionSec = animateRatio === 0 || !Number.isFinite(sec) ? 0 : Math.max(0, sec);
        };
        /**
         * The pre-2026-09-29 interlude, kept VERBATIM behind
         * `legacyInterlude`: one full-stage image per channel slid from
         * `pfrom` to `pto`, removed by `clear` or `switch=false`.
         */
        const interludeLegacy = (a: StoryCommand["args"]) => {
            const channel = (a.channel ?? "1").trim();
            const duration = num(a.duration, 0);
            const blocking = bool(a.block, true);
            const closing = bool(a.clear, false) || a.switch?.trim().toLowerCase() === "false";
            if (closing) {
                delete state.interludes[channel];
                frame(duration, blocking);
                return;
            }
            const name = a.name?.trim();
            if (name === undefined || name === "") return;
            const url = script.assets.characters[key(name)]?.bodyUrl ?? script.assets.images[key(name)] ?? script.assets.backgrounds[key(name)];
            if (!url) {
                unresolved("image", name);
                return;
            }
            const legacyPanel = (x: number, y: number): InterludePanel => ({ maskId: "legacy", w: CANVAS_W, h: CANVAS_H, frameW: CANVAS_W, frameH: CANVAS_H, contentW: CANVAS_W, contentH: CANVAS_H, x: 0, y: 0, scaleX: 1, scaleY: 1, speaking: false, legacy: { url, name, x, y } });
            const [fx, fy] = (a.pfrom ?? "").split(",").map((v) => num(v, Number.NaN));
            const [tx, ty] = (a.pto ?? "").split(",").map((v) => num(v, Number.NaN));
            if (Number.isFinite(fx)) {
                state.interludes[channel] = legacyPanel(fx, Number.isFinite(fy) ? fy : 0);
                frame(0, true);
            }
            const prev = state.interludes[channel]?.legacy;
            state.interludes[channel] = legacyPanel(Number.isFinite(tx) ? tx : (prev?.x ?? 0), Number.isFinite(ty) ? ty : (prev?.y ?? 0));
            frame(duration, blocking);
        };
        // A command the client treats as blocking ends the batch: the runner yields while it is pending, so the tweens made so far first update before the next command.
        const endBatch = () => {
            if (timeline.length === 0) frame(0, true);
            const last = timeline[timeline.length - 1];
            if ((last.blocking ? last.transitionSec : 0) + last.holdSec === 0) last.holdSec += BATCH_YIELD_SEC;
        };
        const hold = (sec: number) => {
            if (timeline.length === 0) frame(0, true);
            const last = timeline[timeline.length - 1];
            last.holdSec += scaleSec(sec);
        };
        // A `keep=false` Grayscale clears when its tween completes (`<_ExecuteCameraEffect>b__0`): `CreateClearConfig` is amount 0 over 0 s.
        const dueGrayClear = () => {
            if (!grayClear || (grayClear.halt === haltIndex && clock() < grayClear.at)) return;
            grayClear = null;
            state.effects.grayscale = 0;
            delete state.effects.grayscaleClear;
            frame(0, true);
        };
        const finish = (halt: Halt): StepResult => {
            dueGrayClear();
            if (curtainStart && clockEvents.some((e) => e.kind === "curtain")) {
                const sim = createSim({ curtains: curtainStart });
                for (const e of clockEvents) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, Number.MAX_SAFE_INTEGER);
                for (const [d, c] of Object.entries(state.curtains ?? {})) {
                    const end = sim.curtains[Number(d)];
                    if (!end || (end.fill === c.fill && end.alpha === c.alpha) || !state.curtains) continue;
                    const { hiding: _closed, ...open } = c;
                    state.curtains = { ...state.curtains, [d]: { ...(end.fill > 0 ? open : c), fill: end.fill, alpha: end.alpha } };
                    frame(0, true);
                }
            }
            if (slotStart && clockEvents.some(isSlotEvent)) {
                const sim = createSim({ slots: slotStart });
                for (const e of clockEvents) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, Number.MAX_SAFE_INTEGER);
                const near = (p: number, q: number) => Math.abs(p - q) < 1e-6;
                for (const k of Object.keys(state.slots) as Slot[]) {
                    const st = state.slots[k];
                    const end = sim.slots.slots[k];
                    const f = end ? foreOf(end) : undefined;
                    if (!st || !end || !f?.enabled || f.name !== st.name) continue;
                    const next = { x: end.x, y: end.y, alpha: clamp01(f.alpha), lit: f.rgb > 0.75, scale: f.scale, pivotX: f.px, pivotY: f.py };
                    if (near(next.x, st.x) && near(next.y, st.y) && near(next.alpha, st.alpha) && next.lit === st.lit && near(next.scale, st.scale) && near(next.pivotX, st.pivotX) && near(next.pivotY, st.pivotY)) continue;
                    state.slots[k] = { ...st, ...next };
                    frame(0, true);
                }
                const offsets = Object.fromEntries(
                    (["l", "m", "r"] as Slot[]).flatMap((k) => {
                        const end = sim.slots.slots[k];
                        return !state.slots[k] && end && (end.x !== 0 || end.y !== 0) ? [[k, { x: end.x, y: end.y }]] : [];
                    }),
                );
                if (Object.keys(offsets).length > 0) state.slotOffsets = offsets;
                else delete state.slotOffsets;
            }
            if (grayStart !== undefined && clockEvents.some((e) => e.kind === "gray")) {
                // Grayscale tweens are never killed (`_ExecuteCameraEffect` has no DOKill), so an earlier fade that outlasts a later one ends the picture.
                const sim = createSim({ gray: grayStart });
                for (const e of clockEvents) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, Number.MAX_SAFE_INTEGER);
                const shown = state.effects.grayscaleClear ? 0 : (state.effects.grayscale ?? 0);
                if (Math.abs(sim.gray.value - shown) > 1e-6) {
                    const { grayscaleClear: _pending, ...effects } = state.effects;
                    state.effects = { ...effects, grayscale: sim.gray.value };
                    grayClear = null;
                    frame(0, true);
                }
            }
            const dead = (["l", "m", "r"] as Slot[]).filter((k) => slotSeqs[k] !== undefined && slotSeqs[k]?.attachedAt === undefined);
            if (dead.length > 0) state.slotSeqDead = dead;
            else delete state.slotSeqDead;
            const tweened = new Set(clockEvents.flatMap((e) => (e.kind === "tween" ? [e.target] : [])));
            if (tweened.size > 0) {
                const sim = createSim(layerSeed);
                for (const e of clockEvents) applyEvent(sim, e, e.at * 1000);
                stepSim(sim, Number.MAX_SAFE_INTEGER);
                for (const target of tweened) {
                    const layer = state[target];
                    const front = sim.layers[target].front;
                    if (!layer || !front || layer.url !== front.url || KEYS4.every((k) => layer[k] === front.pose[k])) continue;
                    state[target] = { ...layer, ...front.pose };
                    frame(0, true);
                }
            }
            // The halt itself shows or hides the box; the last frame must carry
            // that. A SUBTITLE OR STICKER HALT ALWAYS GETS ITS OWN FRAME: the
            // overlay is written to `state` by the command, and when frames were
            // already queued (a blocker fade, a delay) with the box hidden on both
            // sides, nothing re-captured the state, so the halt's last frame
            // predated the overlay and the reader showed a black stage with the
            // text only in the hidden box (act41side_st01 halt 0, 2026-10-01).
            const last = timeline[timeline.length - 1];
            const overlayHalt = halt.kind === "line" && halt.surface !== "box";
            const lastWaits = last !== undefined && (last.blocking ? last.transitionSec : 0) + last.holdSec > 0;
            if (last === undefined || last.state.dialogVisible !== state.dialogVisible || overlayHalt || lastWaits) frame(0, true);
            const ending = timeline[timeline.length - 1].state;
            if (state.shakeLoop) ending.shakeLoop = { ...state.shakeLoop };
            else delete ending.shakeLoop;
            if (state.stamps) {
                const now = clock();
                for (const k of Object.keys(state.stamps)) stampAge[k] = (stampAge[k] ?? 0) + now - (stampAt[k] ?? 0);
                state.stamps = Object.fromEntries(Object.entries(state.stamps).map(([k, s]) => [k, { ...s, age: stampAge[k] }]));
                ending.stamps = { ...state.stamps };
            }
            stampAt = {};
            if (blockerTween?.halt === haltIndex) blockerTween.haltAt = clock();
            if (halt.kind !== "end") haltIndex += 1;
            settleRetired(timeline, state.bgEffects);
            // `{@nickname}`, `{@nbs}` and literal `\n` are resolved here so the
            // backlog, the auto-play timer and the text box all read one string.
            const resolved: Halt = halt.kind === "line" ? { ...halt, text: substitute(halt.text, nickname), ...(halt.multiline ? { multiline: { ...halt.multiline, part: substitute(halt.multiline.part, nickname) } } : {}) } : halt;
            const line = halt.kind === "end" ? undefined : commands[pc - 1]?.line;
            return { halt: resolved, timeline, effects, effectTimes, clock: clockEvents, haltIndex, ...(line === undefined ? {} : { line }), ...(logged.length > 0 ? { logged } : {}), ...(unlogged ? { unlogged } : {}) };
        };
        const boxLine = (halt: Extract<Halt, { kind: "line" }>): StepResult => {
            multiline = null;
            return finish(halt);
        };

        dropRetired(state.bgEffects);
        if (atEnd) return finish({ kind: "end" });

        for (const [k, item] of Object.entries(state.cgItems)) if (item.gone) delete state.cgItems[k];
        if (state.timer?.gone) state.timer = undefined;
        const tapped = spellBlocking === null ? undefined : state.spells?.[spellBlocking];
        if (tapped && spellBlocking !== null) state.spells = { ...state.spells, [spellBlocking]: { ...tapped, hidden: true } };
        spellBlocking = null;
        if (state.stamps) {
            const kept = Object.entries(state.stamps).filter(([k]) => (stampAge[k] ?? 0) < STAMP_CLIP_END);
            stampAge = Object.fromEntries(kept.map(([k]) => [k, stampAge[k] ?? 0]));
            state.stamps = kept.length > 0 ? Object.fromEntries(kept) : undefined;
        }
        for (const k of Object.keys(state.slots) as Slot[]) {
            if (state.slots[k]?.delaySec !== undefined) delete state.slots[k]?.delaySec;
        }
        if (state.curtains) {
            const kept = Object.entries(state.curtains).filter(([, c]) => !c.hiding);
            state.curtains = kept.length > 0 ? Object.fromEntries(kept.map(([k, { from: _start, ...c }]) => [k, { ...c, delaySec: 0 }])) : undefined;
        }
        state.stickersGone = undefined;
        curtainStart = curtainSeed();
        slotStart = slotSeed();
        grayStart = state.effects.grayscaleClear ? 0 : (state.effects.grayscale ?? 0);
        for (const [k, o] of Object.entries(state.stickers)) if (o.tweenEnd) state.stickers[k] = tweenLanded(o);
        const current = state.stickerCurrent !== undefined ? state.stickers[state.stickerCurrent] : undefined;
        if (current?.type && state.stickerCurrent !== undefined) {
            const { type: _typed, ...whole } = current;
            state.stickers[state.stickerCurrent] = whole;
        }
        if (state.subtitle?.type) {
            const { type: _typed, ...whole } = state.subtitle;
            state.subtitle = whole;
        }
        if (state.displayFx) state.displayFx = Object.fromEntries(Object.entries(state.displayFx).map(([k, v]) => [k, v.held ? v : { ...v, held: true }]));
        if (state.cutins) {
            const kept = Object.entries(state.cutins).filter(([, c]) => !c.closing);
            state.cutins = kept.length > 0 ? Object.fromEntries(kept) : undefined;
        }

        if (pendingDecision) {
            const values = pendingDecision.values;
            const chosen = choice !== undefined && values.includes(choice) ? choice : values[0];
            choices[decisionOrdinal] = chosen;
            pendingDecision = null;
        }

        while (pc < commands.length) {
            dueGrayClear();
            const cmd = commands[pc];
            pc += 1;
            const a = cmd.args;
            const kind = cmd.kind;

            // Branching runs before the skip check: a predicate can end a skipped block.
            if (kind === "predicate") {
                const chosen = choices[decisionOrdinal];
                // A BARE `[Predicate]` RECONVERGES. `_ExecutePredicate` (0x4a89fcc)
                // splits `references` on `;` and stores the array, or stores NULL
                // when the argument is absent (0x4a8a0d0), which nulls the filter.
                // Reading the absent argument as `[""]` gated everything after it
                // until the next gate or decision: three EN scripts carry one
                // (main_01-03_beg line 41, main_05-10_beg line 558, st_05-01) and
                // up to 109 lines were never shown ("Sounds good." onward in 1-3).
                const raw = (a.references ?? "").trim();
                if (chosen === undefined || raw === "") {
                    skipping = false;
                } else {
                    const refs = raw.split(";").map((s) => s.trim());
                    skipping = !refs.includes(chosen);
                }
                continue;
            }
            if (kind === "decision") {
                skipping = false;
                const options = (a.options ?? "").split(";");
                const values = (a.values ?? "").split(";").map((s) => s.trim());
                if (values.length === 0 || (values.length === 1 && values[0] === "")) {
                    // A decision with no values cannot branch: skip it (0 in the two fixtures).
                    continue;
                }
                decisionOrdinal += 1;
                pendingDecision = { values };
                // A decision does NOT touch the box: `_ExecuteDecision` only
                // activates its own panel and the line stays under the options.
                return finish({ kind: "decision", options, values });
            }
            if (skipping) continue;

            switch (kind) {
                case "header":
                    header = { key: a.key, text: (cmd.text ?? "").trim() };
                    break;
                case "video": {
                    // The command names its clip by the path the CN bundles
                    // used (`video/act38side/PV01.mp4`); the wire is keyed by
                    // that same string, so no case folding happens here.
                    const res = (a.res ?? "").trim();
                    if (options.videos === false) {
                        unhandled("video:off");
                        break;
                    }
                    const sources = res === "" ? undefined : script.assets.videos?.[res];
                    if (!sources || (sources.webmUrl === undefined && sources.mp4Url === undefined)) {
                        unresolved("video", res);
                        unhandled("video:missing");
                        break;
                    }
                    // The clip covers the stage, so the box goes with it.
                    state.dialogVisible = false;
                    return finish({ kind: "video", res, sources, args: a });
                }
                case "name": {
                    state.dialogVisible = true;
                    const speaker = (a.name ?? "").trim();
                    // `[name=""]` (the tutorial's opening voice and every unattributed
                    // line) has no plate to draw, so it reads as narration.
                    return boxLine({ kind: "line", speaker: speaker === "" ? undefined : speaker, text: cmd.text ?? "", isNarration: speaker === "", surface: "box" });
                }
                case "multiline": {
                    const part = cmd.text ?? "";
                    if (part.trim() === "") {
                        state.dialogVisible = false;
                        frame(0, true);
                        break;
                    }
                    state.dialogVisible = true;
                    const before = multiline ?? "";
                    const text = before + part;
                    multiline = bool(a.end, false) ? null : text;
                    const delay = num(a.delay, Number.NaN);
                    const speaker = (a.name ?? "").trim();
                    const typedFrom = before === "" ? 0 : plainStoryText(renderLine(before, nickname)).length;
                    const run: MultilinePart = { typedFrom, part, ...(Number.isFinite(delay) ? { charDelay: delay } : {}) };
                    return finish({ kind: "line", speaker: speaker === "" ? undefined : speaker, text, isNarration: speaker === "", surface: "box", multiline: run });
                }
                case "text":
                case "narration":
                case "title":
                    if (kind === "title" && (cmd.text ?? "").trim() === "") break;
                    state.dialogVisible = true;
                    return boxLine({ kind: "line", text: cmd.text ?? "", isNarration: true, surface: "box" });
                case "div": {
                    const text = (cmd.text ?? "").trim();
                    if (a.style === undefined && text !== "") {
                        state.dialogVisible = true;
                        return boxLine({ kind: "line", text: cmd.text ?? "", isNarration: true, surface: "box" });
                    }
                    multiline = null;
                    state.dialogVisible = false;
                    frame(0, true);
                    break;
                }
                case "dialog": {
                    // The discriminator is the TEXT, not the arguments:
                    // `_ExecuteDialog` reads ONE field, the text, and calls
                    // `String.IsNullOrEmpty` on it. So `[dialog(fadetime=1)]`
                    // hides the box exactly like a bare one, and `fadetime` is
                    // never read.
                    const text = (cmd.text ?? "").trim();
                    if (text === "") {
                        state.dialogVisible = false;
                        frame(0, true);
                        break;
                    }
                    state.dialogVisible = true;
                    return boxLine({ kind: "line", text: cmd.text ?? "", isNarration: false, surface: "box" });
                }
                case "voicewithin": {
                    const text = (cmd.text ?? "").trim();
                    if (text === "") break;
                    state.dialogVisible = true;
                    return boxLine({ kind: "line", text: cmd.text ?? "", isNarration: false, surface: "box" });
                }
                case "subtitle": {
                    const text = a.text;
                    if (text === undefined || text === "") {
                        // Bare `[subtitle]` (2,454 uses) clears the overlay.
                        state.subtitle = undefined;
                        frame(0, true);
                        break;
                    }
                    const overlay = overlayFrom(a, text, nickname);
                    // The executor REJECTS the command outside the canvas.
                    if (overlay.x < 0 || overlay.x > CANVAS_W || overlay.y < 0 || overlay.y > CANVAS_H) {
                        unhandled("subtitle:offcanvas");
                        break;
                    }
                    layerSeq += 1;
                    state.subtitle = { ...overlay, type: { from: 0, delay: SUBTITLE_ORIGIN_DELAY, seq: layerSeq } };
                    if (bool(a.hidelog, false)) unlogged = true;
                    return finish({ kind: "line", text, isNarration: true, surface: "subtitle" });
                }
                case "sticker": {
                    const id = a.id ?? "st";
                    const text = a.text;
                    const logs = text !== undefined && text !== "" && !bool(a.hidelog, false);
                    const exists = state.stickers[id] !== undefined;
                    // `block` DEFAULTS by branch: true for a new id, false for a repeat.
                    const blocking = bool(a.block, !exists);
                    // `_HideSticker(id, duration)`: `TryFinishType`, then `HideSticker` fades over `duration > 0 ? duration: 0.15`, raw seconds.
                    const takeDown = () => {
                        const live = state.stickers[id];
                        const own = num(a.duration, 0);
                        if (live) {
                            const { type: _typed, ...rest } = live;
                            const whole = tweenLanded(rest);
                            const fadeSec = own > 0 ? own : STICKER_TAKEDOWN_SEC;
                            state.stickersGone = { ...state.stickersGone, [id]: { ...whole, fadeSec } };
                            clockEvents.push({ at: clock(), kind: "stickerOut", id, overlay: whole, sec: animateRatio === 0 ? 0 : fadeSec });
                            if (live.obj !== undefined) stickerPool.push(live.obj);
                        }
                        delete state.stickers[id];
                        delete stickerSteps[id];
                        if (state.stickerCurrent === id) state.stickerCurrent = undefined;
                    };
                    const typing = (from: number) => {
                        layerSeq += 1;
                        return { from, delay: num(a.delay, STICKER_DELAY_DEFAULT), seq: layerSeq };
                    };
                    if (text === undefined || text === "") {
                        takeDown();
                        frame(0, blocking);
                        break;
                    }
                    const halts = text !== undefined && text !== "" && (exists ? bool(a.multi, false) && bool(a.block, false) : bool(a.block, true));
                    if (logs && !halts) logged.push(substitute(text, nickname));
                    if (halts && !logs) unlogged = true;
                    if (exists && !bool(a.multi, false)) {
                        // An EXISTING id WITHOUT `multi` HIDES the sticker even
                        // when the command carries text. It does not halt: the
                        // repeat branch is non-blocking and there would be
                        // nothing on screen to read.
                        takeDown();
                        unhandled("sticker:repeatHides");
                        frame(0, blocking);
                        if (bool(a.block, false)) {
                            unlogged = true;
                            return finish({ kind: "line", text: "", isNarration: true, surface: "sticker" });
                        }
                        break;
                    }
                    const prev = state.stickers[id];
                    if (prev) {
                        // `multi=true` appends to the sticker with the same id.
                        // The multi branch only appends (`_AppendStickerText` -> `AVGTypeWriterText.AppendText`): no `_GenParam`, so the sticker's own delay types the new text.
                        prev.type = { ...typing(typedLength(parseStoryText(prev.text))), delay: prev.typeDelay ?? STICKER_DELAY_DEFAULT };
                        prev.text += substitute(text, nickname);
                        state.stickerCurrent = id;
                        if (!bool(a.block, false)) {
                            frame(0, false);
                            break;
                        }
                        // `_OnTypeWriterEnd` raises the auto click with `messageLength`, and `AppendText` concatenates into that message.
                        return finish({ kind: "line", text, isNarration: true, surface: "sticker", stickerWhole: prev.text });
                    }
                    const first = typing(0);
                    state.stickers[id] = { ...overlayFrom(a, text, nickname), typeDelay: first.delay, type: first, born: first.seq, obj: stickerPool.shift() ?? ++containerObjects };
                    state.stickerCurrent = id;
                    if (!bool(a.block, true)) {
                        frame(0, false);
                        break;
                    }
                    return finish({ kind: "line", text, isNarration: true, surface: "sticker" });
                }
                case "stickerclear":
                    for (const [id, o] of Object.entries(state.stickers)) {
                        const { type: _typed, ...rest } = o;
                        const whole = tweenLanded(rest);
                        state.stickersGone = { ...(state.stickersGone ?? {}), [id]: { ...whole, fadeSec: STICKER_TAKEDOWN_SEC } };
                        clockEvents.push({ at: clock(), kind: "stickerOut", id, overlay: whole, sec: animateRatio === 0 ? 0 : STICKER_TAKEDOWN_SEC });
                        if (o.obj !== undefined) stickerPool.push(o.obj);
                    }
                    state.stickers = {};
                    state.stickerCurrent = undefined;
                    state.timer = undefined;
                    stickerSteps = {};
                    frame(0, true);
                    if (bool(a.block, false)) {
                        unlogged = true;
                        return finish({ kind: "line", text: "", isNarration: true, surface: "sticker" });
                    }
                    break;
                case "stickertween": {
                    // `StickerPanel._ExecuteStickerTween`: each group present is pushed with this command's `join` and `isend`, and a push with `isend` builds the Sequence at once.
                    const id = a.id ?? "";
                    const sticker = id === "" ? undefined : state.stickers[id];
                    if (!sticker) break;
                    const isEnd = bool(a.isend, false);
                    const join = bool(a.join, false);
                    const f = (k: string, fallback: number) => num(a[k], fallback);
                    const groups: Array<Omit<StickerTweenStep, "join">> = [];
                    if (a.pto !== undefined) groups.push({ prop: "pos", from: genVec(a.pfrom), to: genVec(a.pto), sec: f("pduration", 0) });
                    if (Number.isFinite(f("rto", Number.NaN))) groups.push({ prop: "rotate", from: [f("rfrom", 0)], to: [f("rto", 0)], sec: f("rduration", 0) });
                    if (Number.isFinite(f("ato", Number.NaN))) groups.push({ prop: "alpha", from: [clamp01(f("afrom", 0))], to: [clamp01(f("ato", 0))], sec: f("aduration", 0) });
                    if (Number.isFinite(f("sto", Number.NaN))) groups.push({ prop: "scale", from: [f("sfrom", 0)], to: [f("sto", 0)], sec: f("sduration", 0) });
                    for (const g of groups) {
                        stickerSteps[id] = [...(stickerSteps[id] ?? []), { ...g, join }];
                        if (!isEnd) continue;
                        const steps = stickerSteps[id];
                        delete stickerSteps[id];
                        const live = state.stickers[id] ?? sticker;
                        const base: StickerPose = { x: live.x, y: live.y, rotate: live.rotate ?? 0, alpha: live.alpha ?? 1, scale: live.scale ?? 1 };
                        // The Sequence's `timeScale` is `animateRatio`, so a played second is `ratio` real ones' worth.
                        const played = (sec: number) => (animateRatio > 0 ? Math.max(0, sec) / animateRatio : 0);
                        let length = 0;
                        let lastInsert = 0;
                        const built: StickerStep[] = steps.map((s) => {
                            const sec = played(s.sec);
                            const start = s.join ? lastInsert : length;
                            if (!s.join) lastInsert = length;
                            length = Math.max(length, start + sec);
                            return { prop: s.prop, from: s.from, to: s.to, start, sec };
                        });
                        const put = (pose: StickerPose, prop: StickerProp, v: number[]) => {
                            if (prop === "pos") [pose.x, pose.y] = v;
                            else pose[prop] = v[0];
                        };
                        const tweenEnd = { ...(live.tweenEnd ?? base) };
                        const ends: Partial<Record<StickerProp, number>> = {};
                        for (const s of built) {
                            const end = s.start + s.sec;
                            if ((ends[s.prop] ?? Number.NEGATIVE_INFINITY) > end) continue;
                            ends[s.prop] = end;
                            put(tweenEnd, s.prop, s.to);
                        }
                        const shown = { ...base };
                        for (const s of built) put(shown, s.prop, s.from);
                        state.stickers[id] = { ...live, ...shown, tweenEnd };
                        clockEvents.push({ at: clock(), kind: "stickerSeq", id, born: live.born ?? 0, base, steps: built });
                        frame(0, true);
                    }
                    if (!(isEnd && bool(a.block, false))) break;
                    unlogged = true;
                    const cur = state.stickerCurrent !== undefined ? state.stickers[state.stickerCurrent] : undefined;
                    return finish({ kind: "line", text: "", isNarration: true, surface: "sticker", ...(cur?.type ? { stickerWhole: cur.text } : { autoNever: true as const }) });
                }
                case "timersticker": {
                    const d = num(a.duration, 1);
                    const time = Math.trunc(num(a.time, -1));
                    layerSeq += 1;
                    state.timer = { x: num(a.x, 0), y: num(a.y, 0), width: num(a.width, CANVAS_W), size: num(a.size, 24), alpha: clamp01(num(a.afrom, 0)), fadeSec: animateRatio === 0 ? 0 : d > 0 ? d : 0.13, seq: layerSeq, ...(time >= 0 ? { countdown: time } : {}) };
                    frame(0, true);
                    state.timer = { ...state.timer, alpha: clamp01(num(a.ato, 1)) };
                    frame(0, false);
                    break;
                }
                case "timerclear": {
                    if (!state.timer) break;
                    const d = num(a.duration, 0.13);
                    state.timer = d > 0 ? { ...state.timer, alpha: 0, fadeSec: animateRatio === 0 ? 0 : d, gone: true } : undefined;
                    frame(0, false);
                    break;
                }
                case "character": {
                    // Bare `[character]` (17,409 uses) clears both slots.
                    // `IsNullOrEmpty` decides presence, so `name=""` is absent.
                    const name1 = a.name?.trim() || undefined;
                    const name2 = a.name2?.trim() || undefined;
                    // `_ExecuteCharacter` defaults `fadetime` to the literal 0.15 (`ldr s0`) before `CalculateFadetime`.
                    const fade = num(a.fadetime, 0.15);
                    const blocking = bool(a.isblock, false);
                    for (const k of ["xscale", "yscale", "xscale2", "yscale2"]) if (a[k] !== undefined) unhandled(`character:${k}`);
                    const before = state.slots;
                    const fadeSec = scaleSec(fade);
                    state.slots = {};
                    const sets: Partial<Record<Slot, ClockEvent>> = {};
                    const clearRest = () => {
                        for (const k of ["l", "m", "r"] as Slot[]) if (!state.slots[k] && !sets[k]) slotEvent({ kind: "slotSet", slot: k, mode: "clear", rgb: 1, alphaFrom: 0, alphaTo: 0, sec: fadeSec, resetPos: true, blocking: false });
                    };
                    if (name1 === undefined && name2 === undefined) {
                        clearRest();
                        frame(fade, blocking);
                        if (blocking) endBatch();
                        break;
                    }
                    // `_ProcessSlotWithParam`: slot 1 and the middle light on an UNSIGNED `focus < 2`, so -1 is dark; slot 2 on `(focus | 2) == 2`.
                    const focus = int(a.focus, 0);
                    const lit1 = focus === 0 || focus === 1;
                    const lit2 = focus === 0 || focus === 2;
                    // `AVGCharacterSlot.Set`: the SAME name in the slot only tweens the focus colour and returns, so position, alpha, scale, ramp and image all stay; a name with the same id once `@`/`#` is stripped swaps with a zero fade (`fcsel`).
                    const put = (slot: Slot, name: string, lit: boolean, second: boolean) => {
                        const prev = before[slot];
                        if (prev && prev.name === name) {
                            state.slots[slot] = { ...prev, lit };
                            sets[slot] = { at: clock(), kind: "slotColor", slot, rgb: lit ? 1 : DIM_RGB, sec: fadeSec, blocking };
                            return;
                        }
                        const sprite = script.assets.characters[key(name)];
                        if (!sprite) {
                            unresolved("character", name);
                            return;
                        }
                        swapSeq += 1;
                        const black = second ? blackRampOf(a.blackstart2, a.blackend2) : blackRampOf(a.blackstart, a.blackend);
                        const cut = prev !== undefined && characterId(prev.name) === characterId(name);
                        state.slots[slot] = { sprite, name: key(name), lit, x: 0, y: 0, alpha: 1, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: swapSeq, ...(black ? { black } : {}), ...(cut ? { cut: true } : {}), ...(prev?.rot !== undefined ? { rot: prev.rot } : {}) };
                        sets[slot] = { at: clock(), kind: "slotSet", slot, mode: "swap", name: key(name), sprite, ...(black ? { black } : {}), rgb: lit ? 1 : DIM_RGB, alphaFrom: transType === 2 ? 1 : 0, alphaTo: 1, sec: cut ? 0 : fadeSec, resetPos: true, blocking };
                    };
                    const transType = Math.trunc(num(a.transtype, 0));
                    const entering: Array<[Slot, string | undefined]> = [];
                    if (name2 !== undefined) {
                        // MEASURED (`docs/story-reader-captures.md`, 2): with
                        // Amiya as `name` and Dobermann as `name2`, their ink
                        // centres are canvas x -175.3 and +228.3, so slot 1 is
                        // the LEFT figure at -200 and slot 2 the right at +200.
                        // `name2` alone still takes slot 2: slot 1 gets the empty name.
                        if (name1 !== undefined) put(LEGACY_SLOT[1], name1, lit1, false);
                        put(LEGACY_SLOT[2], name2, lit2, true);
                        entering.push([LEGACY_SLOT[1], a.enter], [LEGACY_SLOT[2], a.enter2]);
                    } else {
                        put("m", name1 as string, lit1, false);
                        entering.push(["m", a.enter]);
                    }
                    const sliding: Slot[] = [];
                    for (const [slot, dir] of entering) {
                        const word = (dir ?? "").trim().toLowerCase();
                        const off = ENTER_OFFSET[word];
                        const st = state.slots[slot];
                        const set = sets[slot];
                        if (!off || !st || fade <= 0) continue;
                        const instant = transType === 0;
                        state.slots[slot] = { ...st, x: word === "up" || word === "down" ? 0 - SLOT_X[slot] : off[0], y: off[1], ...(instant ? { cut: true } : {}) };
                        sliding.push(slot);
                        slotEvent({ kind: "slotMove", slot, mode: "abs", x: state.slots[slot]?.x ?? 0, y: off[1], sec: 0, blocking: false });
                        // `_ProcessDurationWithTransType`: transType 0 shows the sprite at once. INFERENCE: enter's `Set` keeps the offset, or no slide could be seen.
                        if (set?.kind === "slotSet") slotEvent({ ...set, sec: instant ? 0 : set.sec, resetPos: false });
                        else if (set) slotEvent(set);
                        delete sets[slot];
                        slotEvent({ kind: "slotMove", slot, mode: "abs", x: 0, y: 0, sec: fadeSec, blocking });
                    }
                    for (const e of Object.values(sets)) if (e) clockEvents.push(e);
                    clearRest();
                    if (sliding.length > 0) {
                        frame(0, true);
                        for (const slot of sliding) {
                            const st = state.slots[slot];
                            if (st) state.slots[slot] = { ...st, x: 0, y: 0 };
                        }
                        frame(fade, blocking, EASE_OUT_CUBIC);
                        if (blocking) endBatch();
                        break;
                    }
                    frame(fade, blocking);
                    if (blocking) endBatch();
                    break;
                }
                case "charslot": {
                    const slot = slotOf(a.slot);
                    const named = a.name === "" ? undefined : a.name;
                    const duration = num(a.duration, 0);
                    // `isblock` default false; a named slot also needs `end` (default true).
                    const blocking = bool(a.isblock, false) && (named === undefined || bool(a.end, true));
                    if (slot === undefined && a.slot !== undefined && a.slot.trim() !== "") {
                        // `n`, `all`, `0,0`: 5 uses in the corpus, logged and ignored.
                        unhandled(`charslot:slot=${a.slot}`);
                        break;
                    }
                    if (slot === undefined) {
                        // `_CleanSlotsWithTween`: a `SlotCleanChar` in each cached Sequence, `ClearSelfAndImageHolders` when it ends.
                        for (const k of ["l", "m", "r"] as Slot[]) {
                            seqOf(k, true).insert(0, scaleSec(duration));
                            slotEvent({ kind: "slotSeq", slot: k, end: true, blocking: bool(a.isblock, false) });
                            slotEvent({ kind: "slotSet", slot: k, mode: "clear", rgb: 1, alphaFrom: 1, alphaTo: 0, sec: scaleSec(duration), resetPos: false, seq: { delay: 0 }, blocking: bool(a.isblock, false), reset: true });
                        }
                        state.slots = {};
                        frame(duration, bool(a.isblock, false));
                        if (bool(a.isblock, false)) endBatch();
                        break;
                    }
                    if (bool(a.glitch ?? a.glich, false)) unhandled("charslot:glitch");
                    const csDelay = animateRatio === 0 ? 0 : Math.max(0, num(a.delay, 0));
                    const csSec = scaleSec(duration);
                    const placing = seqOf(slot, bool(a.end, true));
                    const inSeq = { delay: csDelay };
                    slotEvent({ kind: "slotSeq", slot, end: bool(a.end, true), blocking });
                    // `_ExecuteCharslot` puts the `all` literal into the focus
                    // array when `focus` is EMPTY, and `_ProcessFocusArray`
                    // clears all three flags before it sets the listed ones, so
                    // naming one slot actively DIMS the other two.
                    const f = (a.focus ?? "").trim().toLowerCase();
                    const lit = new Set<Slot>();
                    let all = false;
                    if (f === "" || f === "all" || f === "a") all = true;
                    else if (f !== "n" && f !== "none") {
                        for (const part of f.split(",")) {
                            const s = slotOf(part);
                            if (s) lit.add(s);
                        }
                    }
                    const rgbOf = (k: Slot) => (all || lit.has(k) ? 1 : DIM_RGB);
                    for (const k of ["l", "m", "r"] as Slot[]) if (state.slots[k]) slotEvent({ kind: "slotFocus", slot: k, rgb: rgbOf(k) });
                    const afromRaw = num(a.afrom, -1);
                    const atoRaw = num(a.ato, -1);
                    // `_UpdateSeqWithParam`: a named slot takes (0, 1) when EITHER of `afrom`/`ato` is below 0.
                    const [nameFrom, nameTo] = afromRaw < 0 || atoRaw < 0 ? [0, 1] : [clamp01(afromRaw), clamp01(atoRaw)];
                    let swapped = false;
                    if (named === "char_empty") {
                        slotEvent({ kind: "slotSet", slot, mode: "clear", name: "char_empty", rgb: 1, alphaFrom: 1, alphaTo: 0, sec: csSec, resetPos: false, seq: inSeq, blocking });
                        delete state.slots[slot];
                    } else if (named !== undefined) {
                        const sprite = script.assets.characters[key(named)];
                        if (!sprite) unresolved("character", named);
                        else {
                            const name = key(named);
                            const prev = state.slots[slot];
                            if (prev && prev.name === name) {
                                swapSeq += 1;
                                const { cut: _cut, leaving: _off, ...kept } = prev;
                                state.slots[slot] = { ...kept, sprite, scale: 1, pivotX: 0.5, pivotY: 0.5, swap: swapSeq };
                            } else {
                                // A DIFFERENT sprite: `_UpdateSeqWithParam` passes the position-reset flag as 0 (`mov w2, wzr`), so `localPosition` stays where the slot stood; only `localScale` goes to one before the crossfade.
                                swapSeq += 1;
                                const { axisX, axisY, rot } = prev ?? {};
                                state.slots[slot] = {
                                    sprite,
                                    name,
                                    lit: prev?.lit ?? true,
                                    x: prev?.x ?? 0,
                                    y: prev?.y ?? 0,
                                    alpha: prev?.alpha ?? 1,
                                    scale: 1,
                                    pivotX: 0.5,
                                    pivotY: 0.5,
                                    swap: swapSeq,
                                    ...(axisX !== undefined ? { axisX } : {}),
                                    ...(axisY !== undefined ? { axisY } : {}),
                                    ...(rot !== undefined ? { rot } : {}),
                                };
                            }
                            const st = state.slots[slot];
                            if (st) {
                                const black = blackRampOf(a.bstart, a.bend);
                                if (black) st.black = black;
                                else delete st.black;
                                swapped = true;
                                slotEvent({ kind: "slotSet", slot, mode: "swap", name, sprite, ...(black ? { black } : {}), rgb: rgbOf(slot), alphaFrom: nameFrom, alphaTo: nameTo, sec: csSec, resetPos: false, seq: inSeq, blocking });
                                slotEvent({ kind: "slotFocus", slot, rgb: rgbOf(slot) });
                            }
                        }
                    }
                    const target = slot !== undefined ? state.slots[slot] : undefined;
                    if (target) {
                        const pos = (raw: string | undefined): [number, number] => {
                            const p = (raw ?? "").split(",").map((v) => Number(v.trim()));
                            return p.length === 2 && p.every((v) => Number.isFinite(v)) && raw?.trim() !== "" ? [p[0], p[1]] : [1, 1];
                        };
                        const action = (a.action ?? "").trim();
                        const from = pos(a.posfrom);
                        const moves = action === "" && !(from[0] === 1 && from[1] === 1);
                        const afrom = swapped && afromRaw >= 0 ? nameFrom : afromRaw;
                        if (moves || afrom >= 0) {
                            if (moves) {
                                target.x = from[0];
                                target.y = from[1];
                            }
                            if (afrom >= 0) target.alpha = clamp01(afrom);
                            frame(0, true);
                        }
                        if (moves) {
                            const to = pos(a.posto);
                            target.x = to[0];
                            target.y = to[1];
                            slotEvent({ kind: "slotMove", slot, mode: "fromTo", fromX: from[0], fromY: from[1], x: to[0], y: to[1], sec: csSec, seq: inSeq, blocking });
                        }
                        // Without a name, `afrom`/`ato` of -1 leave the alpha unchanged (`SlotChangeAlpha` runs only for `afrom >= 0`).
                        const ato = swapped ? nameTo : atoRaw;
                        if (!swapped && afromRaw >= 0) slotEvent({ kind: "slotAlpha", slot, from: clamp01(afromRaw), to: atoRaw >= 0 ? clamp01(atoRaw) : clamp01(afromRaw), rgb: rgbOf(slot), sec: csSec, seq: inSeq, blocking });
                        if (ato >= 0) target.alpha = clamp01(ato);
                        if (action === "zoom") {
                            // `poszoom` is a NORMALIZED PIVOT and `CharZoom` rejects the command outside 0..1 on either axis.
                            const [px, py] = pos(a.poszoom);
                            if (!(px >= 0 && px <= 1 && py >= 0 && py <= 1)) {
                                unhandled("charslot:poszoomOutOfRange");
                            } else {
                                target.pivotX = px;
                                target.pivotY = py;
                                target.scale = num(a.scale, 1);
                                actionSeq += 1;
                                target.action = { kind: "zoom", power: 0, times: 0, randomness: 0, sec: scaleSec(duration), seq: actionSeq };
                                slotEvent({ kind: "slotZoom", slot, px, py, scale: target.scale, sec: csSec, seq: inSeq, blocking });
                            }
                        } else if (action === "jump" || action === "shake") {
                            if (action === "jump") {
                                const by = pos(a.posto);
                                target.x += by[0];
                                target.y += by[1];
                            }
                            actionSeq += 1;
                            target.action = { kind: action, power: num(a.power, 0), times: int(a.times, 0), randomness: randomOf(a), sec: scaleSec(duration), seq: actionSeq };
                            if (action === "jump") {
                                const by = pos(a.posto);
                                slotEvent({ kind: "slotJump", slot, x: by[0], y: by[1], power: target.action.power, times: target.action.times, sec: csSec, seq: inSeq, blocking });
                            } else slotEvent({ kind: "slotShake", slot, power: target.action.power, times: target.action.times, randomness: target.action.randomness, sec: csSec, seed: actionSeq, seq: inSeq, blocking });
                        } else if (action !== "") {
                            unhandled(`charslot:action=${action}`);
                        }
                    }
                    // 2.8.01 `_UpdateSeqWithParam`, after the action: `angle` (`CharRotate`), `x`/`y` (`SetCharPos`, the other axis kept), `xscale`/`yscale` (`SetCharAxisScale`, at once).
                    const given = (k: string) => {
                        const v = num(a[k], Number.NaN);
                        return Number.isFinite(v) ? v : null;
                    };
                    const angle = given("angle");
                    if (angle !== null) {
                        const inverse = bool(a.inverse, false);
                        const circles = int(a.circles, 0);
                        if (target) target.rot = csSec > 0 ? (target.rot ?? 0) + rotateBy(target.rot ?? 0, angle, inverse, circles) : angle;
                        slotEvent({ kind: "slotRotate", slot, angle, inverse, circles, sec: csSec, seq: inSeq, blocking });
                    }
                    const [px, py] = [given("x"), given("y")];
                    if (px !== null || py !== null) {
                        if (target) Object.assign(target, px !== null ? { x: px } : {}, py !== null ? { y: py } : {});
                        slotEvent({ kind: "slotMove", slot, mode: "abs", x: px, y: py, sec: csSec, seq: inSeq, blocking });
                    }
                    const [sx, sy] = [given("xscale"), given("yscale")];
                    if (sx !== null || sy !== null) {
                        if (target) Object.assign(target, sx !== null ? { axisX: axisScale(sx) } : {}, sy !== null ? { axisY: axisScale(sy) } : {});
                        slotEvent({ kind: "slotAxis", slot, x: sx, y: sy });
                    }
                    if (num(a.focusduration, 0) !== 0) unhandled("charslot:focusduration");
                    for (const k of Object.keys(state.slots) as Slot[]) {
                        const st = state.slots[k];
                        if (st) st.lit = all || lit.has(k);
                        if (st?.delaySec !== undefined) delete st.delaySec;
                    }
                    const delayed = slot !== undefined ? state.slots[slot] : undefined;
                    if (delayed && csDelay > 0 && placing.accepted) delayed.delaySec = csDelay;
                    placing.insert(csDelay, csSec);
                    frame(duration, blocking && placing.accepted);
                    if (blocking) timeline[timeline.length - 1].holdSec += placing.accepted ? (delayed && csDelay > 0 ? csDelay : 0) : placing.waitSec();
                    if (blocking) endBatch();
                    break;
                }
                case "image": {
                    const fade = num(a.fadetime, 0);
                    const blocking = bool(a.block, false);
                    const name = a.image;
                    if (name === undefined) {
                        state.image = undefined;
                    } else {
                        const url = script.assets.images[key(name)];
                        if (!url) unresolved("image", name);
                        state.image = url ? makeLayer(a, name, url) : undefined;
                    }
                    swapEvent("image", fade, blocking);
                    frame(fade, blocking);
                    break;
                }
                case "imagerotate": {
                    // 2.8.01 `_ExecuteImageRotate`: `CreateRotateTween`, the `[charslot] angle` turn (clockwise unless `inverse`, plus `circles`), Linear.
                    if (!state.image) {
                        unhandled("imagerotate:noimage");
                        break;
                    }
                    state.image.rotate += rotateBy(state.image.rotate, num(a.angle, 0), bool(a.inverse, false), int(a.circles, 0));
                    frame(num(a.fadetime, 0), bool(a.block, false), EASE_LINEAR);
                    break;
                }
                case "background": {
                    const fade = num(a.fadetime, 0);
                    const blocking = bool(a.block, false);
                    const name = a.image;
                    if (name === undefined) {
                        state.background = undefined;
                    } else {
                        const url = script.assets.backgrounds[key(name)];
                        if (!url) unresolved("background", name);
                        state.background = url ? makeLayer(a, name, url) : undefined;
                    }
                    swapEvent("background", fade, blocking);
                    frame(fade, blocking);
                    break;
                }
                case "blocker": {
                    // `fadetime` defaults to `this+0x58`, `_defaultFadetime` 0.4 (ctor and the serialized panel).
                    const fade = num(a.fadetime, BLOCKER_DEFAULT_FADE);
                    const blocking = bool(a.block, false) && scaleSec(fade) !== 0;
                    const now = clock();
                    const last = blockerTween;
                    const crossed = last !== null && last.halt !== haltIndex;
                    const running = last !== null && !crossed && now < last.start + last.sec;
                    const live = last && running ? mixRgba(last.from, last.to, easeCurve(DOTWEEN_DEFAULT_EASE_NAME)?.((now - last.start) / last.sec) ?? 1) : state.blocker;
                    const prior = { ...state.blocker, ...live };
                    // `_ResetBlockerImg` runs only in `_FinishCommand` on a COMPLETED fade to alpha 0; this command's `DOKill` cuts a running one, and a zero fade never finishes.
                    const ended = last !== null && (crossed ? (last.haltAt ?? Number.POSITIVE_INFINITY) >= last.start + last.sec : !running);
                    const finishedOut = last !== null && ended && last.sec > 0 && Math.abs(last.to.a) < 1e-6;
                    let image = finishedOut ? undefined : state.blocker.image;
                    if (image && !ended && crossed && last.sec > 0 && Math.abs(last.to.a) < 1e-6) image = { ...image, uncertain: true };
                    if (blockerSlides(a.style)) image = undefined;
                    else {
                        const name = a.image?.trim();
                        const url = name ? script.assets.images[key(name)] : undefined;
                        if (name && !url) unresolved("image", name);
                        if (name && url) image = { name: key(name), url, seq: ++blockerImageSeq };
                    }
                    const material = { slider: prior.slider === true, vertical: prior.vertical === true, mirror: prior.mirror === true };
                    if (scaleSec(fade) !== 0) {
                        material.slider = blockerSlides(a.style);
                        // `_GenTweenerWithParam`: `verticalslider` is the slide material with `ENABLE_VERTICAL` on.
                        material.vertical = a.style === "verticalslider";
                        material.mirror ||= bool(a.inverse, false);
                    }
                    const withMaterial = (c: { a: number; r: number; g: number; b: number }) => ({ ...c, ...(material.slider ? { slider: true } : {}), ...(material.vertical ? { vertical: true } : {}), ...(material.mirror ? { mirror: true } : {}), ...(image ? { image } : {}) });
                    const to = withMaterial({ a: num(a.a, 1), r: num(a.r, 0), g: num(a.g, 0), b: num(a.b, 0) });
                    if (a.afrom !== undefined || a.rfrom !== undefined || a.gfrom !== undefined || a.bfrom !== undefined) {
                        state.blocker = withMaterial({ a: num(a.afrom, prior.a), r: num(a.rfrom, prior.r), g: num(a.gfrom, prior.g), b: num(a.bfrom, prior.b) });
                        frame(0, true);
                    }
                    const fromColour = { a: state.blocker.a, r: state.blocker.r, g: state.blocker.g, b: state.blocker.b };
                    const given = (k: "afrom" | "rfrom" | "gfrom" | "bfrom") => (a[k] === undefined ? undefined : num(a[k], 0));
                    const explicit = Object.fromEntries(Object.entries({ a: given("afrom"), r: given("rfrom"), g: given("gfrom"), b: given("bfrom") }).filter(([, v]) => v !== undefined));
                    clockEvents.push({ at: clock(), kind: "blocker", from: explicit, to: { a: to.a, r: to.r, g: to.g, b: to.b }, sec: scaleSec(fade), blocking });
                    state.blocker = to;
                    blockerTween = { halt: haltIndex, start: clock(), sec: scaleSec(fade), from: fromColour, to: { a: to.a, r: to.r, g: to.g, b: to.b } };
                    frame(fade, blocking);
                    break;
                }
                case "delay":
                    hold(num(a.time, 0));
                    endBatch();
                    break;
                case "playmusic": {
                    const cue = a.key !== undefined ? script.assets.music[key(a.key)] : undefined;
                    const introCue = a.intro !== undefined ? script.assets.music[key(a.intro)] : undefined;
                    // The wire keys a cue by its LOOP name and hangs the intro
                    // url on the same cue, so an `intro=` key with no entry of
                    // its own is resolved whenever the loop cue carries one.
                    if (a.key !== undefined && !cue) unresolved("music", a.key);
                    if (a.intro !== undefined && !introCue && !cue?.intro) unresolved("music", a.intro);
                    if (cue || introCue) {
                        currentMusic = { kind: "music", intro: introCue?.intro ?? cue?.intro, loop: cue?.loop ?? introCue?.loop, volume: clamp01(num(a.volume, 1)), crossfade: num(a.crossfade, 0.4), delay: num(a.delay, 0) };
                        effects.push(currentMusic);
                    }
                    break;
                }
                case "stopmusic":
                    currentMusic = { kind: "stopMusic", fade: num(a.fadetime, 0) };
                    effects.push(currentMusic);
                    break;
                case "musicvolume":
                    effects.push({ kind: "musicVolume", volume: clamp01(num(a.volume, 1)), fade: num(a.fadetime, 0) });
                    break;
                case "playsound": {
                    const url = a.key !== undefined ? script.assets.sounds[key(a.key)] : undefined;
                    if (a.key !== undefined && url === undefined) unresolved("sound", a.key);
                    // Census over 48,144 EN `playsound` lines: key 48,138,
                    // volume 34,356, channel 6,318, loop 4,249 (true 3,251),
                    // delay 2,836, block 211, fadetime 45. `block` and
                    // `fadetime` are NOT modelled: a sound never gates the
                    // reader and the SFX bus has one ramp.
                    if (url) {
                        const e: Extract<Effect, { kind: "sound" }> = { kind: "sound", url, volume: clamp01(num(a.volume, 1)), loop: bool(a.loop, false), delay: num(a.delay, 0), channel: a.channel ?? a.key ?? "" };
                        effects.push(e);
                        // `channel` defaults to the raw `key`, so a channel-less sound has its own `avgsound_{key}` bus.
                        if (e.channel !== undefined) {
                            sfxLevels[e.channel] = e.volume;
                            if (e.loop) currentSounds.set(e.channel, e);
                            else currentSounds.delete(e.channel);
                        }
                    }
                    break;
                }
                case "stopsound":
                    // `channel` defaults to `key`, and the name is `avgsound_{channel}`: a bare stop ends only the default channel.
                    {
                        const ch = a.channel ?? a.key ?? "";
                        // 2,804 of the 2,937 EN `[stopsound]` carry a
                        // `fadetime`; a hard stop on all of them is a click.
                        effects.push({ kind: "stopSound", channel: ch, fade: animateRatio === 0 ? 0 : Math.max(0, num(a.fadetime, 0)) });
                        currentSounds.delete(ch);
                    }
                    break;
                case "soundvolume":
                    // Per CHANNEL: 1,650 of 1,651 name one, over 150 distinct
                    // channels. A global level was measured silencing every
                    // voice on act29side_level_act29side_10_beg, so the channel
                    // rides on the effect and the audio module keeps one level
                    // per channel.
                    {
                        const level = clamp01(num(a.volume, 1));
                        effects.push({ kind: "sfxVolume", volume: level, fade: num(a.fadetime, 0), channel: a.channel ?? "" });
                        if (a.channel !== undefined) sfxLevels[a.channel] = level;
                    }
                    break;
                case "camerashake": {
                    // `DOShakePosition(duration, strength (x,y,0), vibrato,
                    // randomness, snapping false, fadeOut false)`. A duration
                    // of -1, which is the default, is a TEN second lap looped
                    // until the next shake, and `stop=true` resets the shake.
                    const stop = bool(a.stop, false);
                    const raw = num(a.duration, -1);
                    // Returns `block` (default false,) and finishes on the shake's OnComplete, which a looping shake (`SetLoops(-1)`) never reaches: no script blocks on one.
                    const blocking = !stop && raw >= 0 && bool(a.block, false);
                    // `d < 0 ? 10: d` is taken after `CalculateFadetime`, so the ten-second lap is not scaled; the skip returns first.
                    const shakeSec = stop || animateRatio === 0 ? 0 : raw < 0 ? 10 : scaleSec(raw);
                    const shaking = { sec: shakeSec, xStrength: num(a.xstrength, 1), yStrength: num(a.ystrength, 0), vibrato: int(a.vibrato, 10), randomness: num(a.randomness, 90), fadeOut: bool(a.fadeout, false), seed: cmd.line ?? pc };
                    clockEvents.push({ at: clock(), kind: "shake", stop, loop: !stop && raw < 0, blocking, ...shaking });
                    if (!stop && raw < 0 && shakeSec > 0) state.shakeLoop = shaking;
                    else delete state.shakeLoop;
                    effects.push({
                        kind: "cameraShake",
                        stop,
                        duration: shakeSec,
                        loop: !stop && raw < 0,
                        xStrength: num(a.xstrength, 1),
                        yStrength: num(a.ystrength, 0),
                        vibrato: int(a.vibrato, 10),
                        randomness: num(a.randomness, 90),
                        fadeOut: bool(a.fadeout, false),
                        seed: cmd.line ?? pc,
                    });
                    if (blocking) frame(raw, true);
                    break;
                }
                case "cameraeffect": {
                    // `_ExecuteCameraEffect`: `fadetime` defaults to the serialized 0.4 (+0x60) times `animateRatio` for every effect; names compare case-sensitively.
                    const effect = a.effect ?? "";
                    const rawFade = a.fadetime === undefined ? CHAOS_DEFAULT_FADE : num(a.fadetime, 0);
                    if (effect === "Chaos") {
                        layerSeq += 1;
                        state.chaos = chaosFrom(a, state.chaos, scaleSec(rawFade), layerSeq);
                        frame(rawFade, false);
                        break;
                    }
                    if (effect === "Colorinverse") {
                        state.effects.colorInverse = bool(a.keep, false) ? 1 : 0;
                        frame(0, false);
                        break;
                    }
                    if (effect !== "Grayscale") {
                        unhandled(`cameraeffect:${effect}`);
                        break;
                    }
                    const init = num(a.initamount, -1);
                    if (init >= 0) {
                        state.effects.grayscale = clamp01(init);
                        frame(0, true);
                    }
                    state.effects.grayscale = clamp01(num(a.amount, 1));
                    const keep = bool(a.keep, false);
                    clockEvents.push({ at: clock(), kind: "gray", from: init >= 0 ? clamp01(init) : null, to: state.effects.grayscale, sec: scaleSec(rawFade), keep, blocking: bool(a.block, false) });
                    frame(rawFade, bool(a.block, false), DOTWEEN_DEFAULT_EASE_NAME);
                    const ends = clock() + (bool(a.block, false) ? 0 : scaleSec(rawFade));
                    const earlier = grayClear && grayClear.halt === haltIndex && grayClear.at > ends ? grayClear : null;
                    grayClear = earlier ?? (keep ? null : { halt: haltIndex, at: ends });
                    if (grayClear && !bool(a.block, false)) {
                        layerSeq += 1;
                        state.effects.grayscaleClear = { sec: scaleSec(rawFade), seq: layerSeq };
                        timeline[timeline.length - 1].state.effects.grayscaleClear = { ...state.effects.grayscaleClear };
                    } else delete state.effects.grayscaleClear;
                    break;
                }
                case "largebgtween": {
                    const p = state.panels;
                    if (!p) break;
                    const hasFrom = a.xfrom !== undefined || a.yfrom !== undefined || a.xscalefrom !== undefined || a.yscalefrom !== undefined;
                    if (hasFrom) {
                        state.panels = { ...p, x: num(a.xfrom, p.x), y: num(a.yfrom, p.y), xScale: num(a.xscalefrom, p.xScale ?? 1), yScale: num(a.yscalefrom, p.yScale ?? 1) };
                        frame(0, true);
                    }
                    const q = state.panels ?? p;
                    state.panels = { ...q, x: num(a.xto ?? a.x, q.x), y: num(a.yto ?? a.y, q.y), xScale: num(a.xscaleto ?? a.xscale, q.xScale ?? 1), yScale: num(a.yscaleto ?? a.yscale, q.yScale ?? 1) };
                    rawFrame(num(a.duration, 0), bool(a.block, false), easeOf(a.ease));
                    break;
                }
                case "imagetween":
                case "backgroundtween": {
                    // Both `*from` and `*to` default to the CURRENT value, so a
                    // tween naming only `xTo` FREEZES y and the scales instead
                    // of snapping them to zero or one.
                    const target = kind === "imagetween" ? "image" : "background";
                    const layer = state[target];
                    if (!layer) break;
                    const base = { x: layer.x, y: layer.y, xScale: layer.xScale, yScale: layer.yScale };
                    const ease = easeOf(a.ease);
                    const hasFrom = a.xfrom !== undefined || a.yfrom !== undefined || a.xscalefrom !== undefined || a.yscalefrom !== undefined;
                    if (hasFrom) {
                        layer.x = num(a.xfrom, layer.x);
                        layer.y = num(a.yfrom, layer.y);
                        layer.xScale = num(a.xscalefrom, layer.xScale);
                        layer.yScale = num(a.yscalefrom, layer.yScale);
                        frame(0, true);
                    }
                    const moved = state[target];
                    if (moved) {
                        moved.x = num(a.xto, base.x);
                        moved.y = num(a.yto, base.y);
                        moved.xScale = num(a.xscaleto, base.xScale);
                        moved.yScale = num(a.yscaleto, base.yScale);
                        const sec = Math.max(0, num(a.duration, 0));
                        const vec = (k: "x" | "y" | "xscale" | "yscale") => (a[k] === undefined || !Number.isFinite(Number(a[k])) ? undefined : Number(a[k]));
                        const pick = (end: "from" | "to"): Partial<Pose> => {
                            const v: Partial<Pose> = { x: vec(`x${end}` as "x"), y: vec(`y${end}` as "y"), xScale: vec(`xscale${end}` as "xscale"), yScale: vec(`yscale${end}` as "yscale") };
                            return Object.fromEntries(Object.entries(v).filter(([, n]) => n !== undefined));
                        };
                        // `SetLoops(loop ? -1: 1)`, Restart; `SetIgnoreTimeScale`, so raw seconds.
                        clockEvents.push({ at: clock(), kind: "tween", target, from: pick("from"), to: pick("to"), sec, ease: a.ease, loop: bool(a.loop, false), blocking: bool(a.block, false) });
                    }
                    rawFrame(num(a.duration, 0), bool(a.block, false), ease);
                    break;
                }
                case "characteraction": {
                    // `name` is the SLOT (right 2,347, left 2,303, middle
                    // 2,202, `lfte` 4, a typo for left), not a sprite; `type`
                    // is move 5,283, jump 1,367, shake 94, exit 89, zoom 27.
                    const raw = (a.name ?? "").trim().toLowerCase();
                    const slot = slotOf(raw === "lfte" ? "left" : raw);
                    if (slot === undefined) {
                        unhandled(`characteraction:name=${a.name ?? ""}`);
                        break;
                    }
                    const target = state.slots[slot];
                    if (!target) break;
                    const type = (a.type ?? "").trim().toLowerCase();
                    // Each `_ExecuteCharacter<Type>` reads `fadetime` alone: move, jump and shake default 0.5, zoom and exit 1.0.
                    let sec = num(a.fadetime, ACTION_DEFAULT_FADE[type] ?? 0);
                    const blocking = bool(a.isblock, false);
                    let ease: string | undefined;
                    switch (type) {
                        case "move":
                            // `MoveChar` is the RELATIVE one on this path:
                            // target = localPosition + (dx, dy).
                            target.x += num(a.xpos, 0);
                            target.y += num(a.ypos, 0);
                            slotEvent({ kind: "slotMove", slot, mode: "rel", x: num(a.xpos, 0), y: num(a.ypos, 0), sec: scaleSec(sec), blocking });
                            target.action = undefined;
                            ease = EASE_OUT_CUBIC;
                            break;
                        case "zoom": {
                            const px = num(a.xpos, 0.5);
                            const py = num(a.ypos, 0.5);
                            if (!(px >= 0 && px <= 1 && py >= 0 && py <= 1)) {
                                unhandled("characteraction:zoomPivotOutOfRange");
                                break;
                            }
                            target.pivotX = px;
                            target.pivotY = py;
                            target.scale = num(a.scale, 1);
                            target.action = undefined;
                            ease = EASE_LINEAR;
                            slotEvent({ kind: "slotZoom", slot, px, py, scale: target.scale, sec: scaleSec(sec), blocking });
                            break;
                        }
                        case "exit": {
                            // `_ExecuteCharacterExit`: `direction` defaults to "left", both `xpos` and `ypos` replace the position, and `SetCharPos` moves the slot; nothing clears it.
                            const off = EXIT_OFFSET[slot];
                            const dir = (a.direction ?? "left").trim().toLowerCase();
                            const given = a.xpos !== undefined && a.ypos !== undefined;
                            if (!given && dir !== "left" && dir !== "right") break;
                            target.x = given ? int(a.xpos, 0) : dir === "left" ? off[0] : off[1];
                            if (given) target.y = int(a.ypos, 0);
                            target.action = undefined;
                            target.leaving = true;
                            slotEvent({ kind: "slotMove", slot, mode: "abs", x: target.x, y: target.y, sec: scaleSec(sec), blocking });
                            frame(sec, blocking, EASE_OUT_CUBIC);
                            sec = 0;
                            break;
                        }
                        case "jump":
                        case "shake":
                            if (type === "jump") {
                                target.x += num(a.xpos, 0);
                                target.y += num(a.ypos, 0);
                            }
                            actionSeq += 1;
                            target.action = { kind: type, power: num(a.power, 10), times: int(a.times, 3), randomness: randomOf(a), sec: scaleSec(sec), seq: actionSeq };
                            ease = EASE_OUT_CUBIC;
                            if (type === "jump") slotEvent({ kind: "slotJump", slot, x: num(a.xpos, 0), y: num(a.ypos, 0), power: target.action.power, times: target.action.times, sec: scaleSec(sec), blocking });
                            else slotEvent({ kind: "slotShake", slot, power: target.action.power, times: target.action.times, randomness: target.action.randomness, sec: scaleSec(sec), seed: actionSeq, blocking });
                            break;
                        default:
                            unhandled(`characteraction:type=${a.type ?? ""}`);
                            break;
                    }
                    frame(sec, blocking, ease);
                    break;
                }
                case "charactercutin": {
                    // 611 of 1,007 carry a `name`; the rest are the CLOSE.
                    // `Show` sizes the plate from two ints and fades alpha 0
                    // to 1. There is no slide. THE OFFSET IS SCREEN-SIGNED:
                    // `offsetx=-300` is a strip LEFT of centre. The IL2CPP read
                    // saw `Show` negate both floats before `anchoredPosition`,
                    // and the first cut negated them too, which put the strip
                    // on the occupied side (st_05-01: Wei's call over Amiya in
                    // the right slot). The scripts decide it: of the EN cut-ins
                    // followed by a one-character `[character]`, a negative
                    // offset stands beside a RIGHT-slot character 64 times and
                    // a left-slot one 7, a positive offset beside a left-slot
                    // character 13 times and a right-slot one 0. Authors put
                    // the strip on the free side, and negative is left. The
                    // negation in `Show` lands on a transform whose parent
                    // flips it back; what is written is what the screen shows.
                    // One slot per `widgetid`: a name on a live slot is `SlotUpdate`, no name is `Hide`; the prefab's fade is 0.4 s.
                    const widget = (a.widgetid ?? "").trim();
                    if (widget === "") {
                        unhandled("charactercutin:nowidget");
                        break;
                    }
                    const sec = num(a.fadetime, CUTIN_DEFAULT_FADE);
                    const blocking = bool(a.block, false);
                    const live = state.cutins?.[widget];
                    if (a.name === undefined || a.name.trim() === "") {
                        if (!live || live.closing) break;
                        state.cutins = { ...state.cutins, [widget]: { ...live, closing: true } };
                        clockEvents.push({ at: clock(), kind: "cutinHide", widget, sec: scaleSec(sec), blocking });
                        frame(sec, blocking);
                        break;
                    }
                    const sprite = script.assets.characters[key(a.name)];
                    if (!sprite) {
                        unresolved("character", a.name);
                        break;
                    }
                    const name = key(a.name);
                    if (live && !live.closing) {
                        // `SlotUpdate` defaults every key to the slot's CURRENT value; the pov default is the current anchoredPosition (-pov), negated again, so a bare update flips it.
                        const from = live.name === name ? live.from : { sprite: live.sprite, name: live.name };
                        const place = { x: num(a.offsetx, live.x), y: num(a.offsety, live.y), width: a.width === undefined ? live.width : Math.trunc(num(a.width, live.width)), pov: [num(a.povx, -live.pov[0]), num(a.povy, -live.pov[1])] as [number, number], zoom: num(a.zoom, live.zoom) };
                        state.cutins = { ...state.cutins, [widget]: { ...live, ...place, sprite, name, ...(from ? { from } : {}) } };
                        clockEvents.push({ at: clock(), kind: "cutinUpdate", widget, cutin: state.cutins[widget], sec: scaleSec(sec), blocking });
                    } else {
                        const place = { x: num(a.offsetx, 0), y: num(a.offsety, 0), width: Math.trunc(num(a.width, 200)), height: CANVAS_H, pov: [num(a.povx, 0), num(a.povy, 0)] as [number, number], zoom: num(a.zoom, 1) };
                        layerSeq += 1;
                        state.cutins = { ...state.cutins, [widget]: { sprite, name, ...place, style: cutinStyleOf(a.fadestyle), seq: layerSeq } };
                        clockEvents.push({ at: clock(), kind: "cutinShow", widget, cutin: state.cutins[widget], sec: scaleSec(sec), blocking });
                    }
                    frame(sec, blocking);
                    break;
                }
                case "curtain": {
                    // `_ExecuteCurtain`: one curtain per `direction` (lookup); `r`/`g`/`b` and their `from` twins are read and discarded, `a`/`afrom` are its alpha.
                    const direction = Math.trunc(num(a.direction, -1));
                    const fade = num(a.fadetime, CURTAIN_DEFAULT_FADE);
                    const fadeSec = scaleSec(fade);
                    if (direction < 0) {
                        if (state.curtains) state.curtains = Object.fromEntries(Object.entries(state.curtains).map(([k, c]) => [k, { ...c, fill: 0, fadeSec, delaySec: 0, hiding: true }]));
                        clockEvents.push({ at: clock(), kind: "curtainClear", sec: fadeSec });
                        frame(fade, false);
                        break;
                    }
                    if (direction > 7) break;
                    const prev = state.curtains?.[direction];
                    const alphaTo = num(a.a, -1);
                    const alphaFrom = num(a.afrom, prev?.alpha ?? 1);
                    const grad = bool(a.grad, false);
                    const feather = grad || Math.abs(num(a.fillto, 0) - 1) > 1e-6;
                    const blocking = bool(a.block, false) && fadeSec !== 0;
                    const put = (c: Curtain) => {
                        state.curtains = { ...state.curtains, [direction]: c };
                    };
                    put({ direction, fill: clamp01(num(a.fillfrom, 1)), grad, feather, alpha: fadeSec !== 0 && alphaTo >= 0 ? alphaFrom : 1, fadeSec: 0, delaySec: 0 });
                    frame(0, true);
                    const delay = fadeSec === 0 || animateRatio === 0 ? 0 : Math.max(0, num(a.delay, 0));
                    const start = state.curtains?.[direction];
                    layerSeq += 1;
                    put({ direction, fill: clamp01(num(a.fillto, 0)), grad, feather, alpha: alphaTo >= 0 ? alphaTo : 1, fadeSec, delaySec: delay, ...(start && fadeSec > 0 ? { from: { fill: start.fill, alpha: start.alpha, seq: layerSeq } } : {}) });
                    clockEvents.push({ at: clock(), kind: "curtain", direction, fillFrom: clamp01(num(a.fillfrom, 1)), fillTo: clamp01(num(a.fillto, 0)), alphaFrom: a.afrom === undefined ? null : num(a.afrom, 1), alphaTo, grad, feather, sec: fadeSec, delay, blocking });
                    frame(fade, blocking);
                    if (blocking) timeline[timeline.length - 1].holdSec += delay;
                    break;
                }
                case "focusout": {
                    // `type` is bg 357, cg 78, char 54, cgitem 19, lbg 8. The
                    // 0..1 amount drives a BLUR (`GetBlitAlphaGhostMatPath`
                    // over a ping-pong downsample chain), not a darken.
                    // `_ExecuteFocusout`: `block` default false; `cgitem` takes `id` as the channel of the item it blurs.
                    const t = (a.type ?? "").trim().toLowerCase();
                    const field: Exclude<keyof FocusOut, "items"> | undefined = t === "char" ? "char" : t === "cg" ? "cg" : t === "bg" || t === "lbg" ? "bg" : undefined;
                    const id = key(a.id ?? "");
                    if (field === undefined && (t !== "cgitem" || id === "")) {
                        unhandled(`focusout:type=${t}`);
                        break;
                    }
                    const set = (amount: number) => {
                        if (field !== undefined) state.focus[field] = amount;
                        else state.focus.items = { ...state.focus.items, [id]: amount };
                    };
                    if (a.from !== undefined && num(a.from, -1) >= 0) {
                        set(clamp01(num(a.from, 0)));
                        frame(0, true);
                    }
                    set(clamp01(num(a.to, 0)));
                    const duration = num(a.duration, 0);
                    frame(duration, bool(a.block, false) && duration > 0, EASE_SMOOTH_STEP);
                    timeline[timeline.length - 1].transitionSec = animateRatio === 0 ? 0 : Math.max(0, duration);
                    break;
                }
                case "focusparam": {
                    const effect = (a.effect ?? "").trim().toLowerCase();
                    state.focusParam = { blur: bool(a.blur, true), ...(effect === "grayscale" || effect === "colorinverse" ? { effect } : {}) };
                    frame(0, true);
                    break;
                }
                case "largebg":
                case "gridbg": {
                    // Bare closes it: 69 of 138 largebg and 85 of 186 gridbg.
                    const group = a.imagegroup ?? a.cggroup;
                    const sec = num(a.fadetime, 0);
                    if (group === undefined || group.trim() === "") {
                        state.panels = undefined;
                        rawFrame(sec, bool(a.block, false) && sec > 0);
                        break;
                    }
                    const names = group
                        .split("/")
                        .map((n) => n.trim())
                        .filter((n) => n !== "");
                    const urls: string[] = [];
                    for (const n of names) {
                        const url = script.assets.backgrounds[key(n)] ?? script.assets.images[key(n)];
                        if (url) urls.push(url);
                        else unresolved("background", n);
                    }
                    if (urls.length !== names.length || urls.length === 0) break;
                    const widths = (a.solidwidth ?? "").split("/").map((w) => num(w, CANVAS_W));
                    while (widths.length < urls.length) widths.push(widths[widths.length - 1] ?? CANVAS_W);
                    const height = num((a.solidheight ?? "").split("/")[0], CANVAS_H);
                    state.panels = { urls, widths, height, rows: kind === "gridbg" ? 2 : 1, x: num(a.x, 0), y: num(a.y, 0), xScale: num(a.xscale, 1), yScale: num(a.yscale, 1) };
                    rawFrame(sec, bool(a.block, false));
                    break;
                }
                case "verticalbg": {
                    const fade = num(a.fadetime, 0);
                    const blocking = bool(a.block, false);
                    const cg = a.cggroup !== undefined && a.cggroup.trim() !== "";
                    const group = cg ? a.cggroup : a.imagegroup;
                    if (group === undefined || group.trim() === "") {
                        state.panels = undefined;
                        rawFrame(fade, blocking);
                        break;
                    }
                    const names = group
                        .split("/")
                        .map((n) => key(n))
                        .filter((n) => n !== "");
                    const urls: string[] = [];
                    for (const n of names) {
                        const url = cg ? (script.assets.images[n] ?? script.assets.backgrounds[n]) : (script.assets.backgrounds[n] ?? script.assets.images[n]);
                        if (url) urls.push(url);
                        else unresolved(cg ? "image" : "background", n);
                    }
                    if (urls.length !== names.length || urls.length === 0) break;
                    const size = (raw: string | undefined, fallback: number) => num((raw ?? "").replace(/,/g, "").trim(), fallback);
                    const heights = (a.solidheight ?? "").split("/").map((h) => size(h, CANVAS_H));
                    while (heights.length < urls.length) heights.push(heights[heights.length - 1] ?? CANVAS_H);
                    const width = size((a.solidwidth ?? "").split("/")[0], CANVAS_W);
                    state.panels = { urls, widths: [width], height: heights[0], rows: 1, x: num(a.x, 0), y: num(a.y, 0), xScale: num(a.xscale, 1), yScale: num(a.yscale, 1), column: { heights: heights.slice(0, urls.length) } };
                    rawFrame(fade, blocking);
                    break;
                }
                case "cgitem": {
                    const name = key(a.image ?? "");
                    if (name === "") {
                        unhandled("cgitem:noimage");
                        break;
                    }
                    const url = script.assets.images[name] ?? script.assets.backgrounds[name];
                    if (!url) {
                        unresolved("image", name);
                        break;
                    }
                    const id = (a.id ?? "").trim();
                    const itemKey = id === "" ? name : `${name}_${id}`;
                    const pd = num(a.pduration, 0);
                    const sd = num(a.sduration, 0);
                    const ad = num(a.aduration, 0);
                    const rd = num(a.rduration, 0);
                    const pfrom = pairOf(a.pfrom);
                    const pto = pairOf(a.pto);
                    const to: [number, number] = pfrom && pto ? pto : [0, 0];
                    const from: [number, number] = pfrom && pto && pd > 0 ? pfrom : to;
                    const sf = num(a.sfrom, 1);
                    const st = num(a.sto, 1);
                    const af = clamp01(num(a.afrom, 1));
                    const at = clamp01(num(a.ato, 1));
                    const rf = num(a.rfrom, -1);
                    const rt = num(a.rto, 0);
                    const turns = rf <= 0;
                    const native = nativeSizeOf(script.assets, name);
                    layerSeq += 1;
                    const base: Omit<CgItem, "x" | "y" | "scale" | "alpha" | "rotate"> = {
                        key: itemKey,
                        name,
                        url,
                        ...(native ? { w: native.w, h: native.h } : {}),
                        layer: num(a.layer, 1),
                        seq: layerSeq,
                        tween: { p: rawSec(pd), s: rawSec(sd), a: rawSec(ad), r: turns ? rawSec(rd) : 0, pDelay: rawSec(num(a.pdelay, 0)), sDelay: rawSec(num(a.sdelay, 0)), aDelay: rawSec(num(a.adelay, 0)) },
                        ease: EASE_OUT_QUAD,
                    };
                    for (const [k, item] of Object.entries(state.cgItems)) if (item.key === itemKey) delete state.cgItems[k];
                    const toScale = sf === st ? 1 : st;
                    const toAlpha = af === at ? 1 : at;
                    const toRot = turns ? rt : 0;
                    const fromScale = sf === st ? 1 : sd > 0 ? sf : st;
                    const fromAlpha = af === at ? 1 : ad > 0 ? af : at;
                    const fromRot = turns ? (rd > 0 ? rf : rt) : 0;
                    state.cgItems[itemKey] = { ...base, x: from[0], y: from[1], scale: fromScale, alpha: fromAlpha, rotate: fromRot };
                    frame(0, true);
                    state.cgItems[itemKey] = { ...base, x: to[0], y: to[1], scale: toScale, alpha: toAlpha, rotate: toRot };
                    const blocking = bool(a.block, false);
                    const tw = base.tween;
                    clockEvents.push({
                        at: clock(),
                        kind: "cgShow",
                        item: state.cgItems[itemKey],
                        from: { x: from[0], y: from[1], scale: fromScale, alpha: fromAlpha, rotate: fromRot },
                        tweens: { x: { sec: tw.p, delay: tw.pDelay }, y: { sec: tw.p, delay: tw.pDelay }, scale: { sec: tw.s, delay: tw.sDelay }, alpha: { sec: tw.a, delay: tw.aDelay }, rotate: { sec: tw.r, delay: 0 } },
                        blocking,
                    });
                    const waits = [from[0] !== to[0] || from[1] !== to[1] ? num(a.pdelay, 0) + pd : 0, fromScale !== toScale ? num(a.sdelay, 0) + sd : 0, fromAlpha !== toAlpha ? num(a.adelay, 0) + ad : 0, fromRot !== toRot ? rd : 0];
                    rawFrame(blocking ? Math.max(...waits) : 0, blocking);
                    if (blocking) endBatch();
                    break;
                }
                case "hidecgitem": {
                    const name = key(a.image ?? "");
                    const id = (a.id ?? "").trim();
                    const target = name !== "" || id !== "" ? (id !== "" ? `${name}_${id}` : name) : undefined;
                    const fade = num(a.fadetime, 0.13);
                    const keys = Object.keys(state.cgItems).filter((k) => !state.cgItems[k].gone && (target === undefined || k === target));
                    if (keys.length === 0) break;
                    for (const k of keys) {
                        const item = state.cgItems[k];
                        delete state.cgItems[k];
                        state.cgItems[`~${k}#${item.seq}`] = { ...item, alpha: 0, gone: true, ease: EASE_OUT_QUAD, tween: { ...item.tween, a: animateRatio === 0 ? 0 : Math.max(0, fade), aDelay: 0 } };
                    }
                    // Both branches return `block`; `_ClearAllItems` finishes the command at once, so a bare one only ends the batch.
                    const blocking = bool(a.block, false);
                    const waits = blocking && target !== undefined;
                    clockEvents.push({ at: clock(), kind: "cgHide", keys: target === undefined ? null : [target], sec: animateRatio === 0 ? 0 : Math.max(0, fade), blocking: waits });
                    rawFrame(waits ? fade : 0, blocking);
                    if (blocking) endBatch();
                    break;
                }
                case "cgitemshake": {
                    // `AVGCgItemPanel._ExecuteCgItemShake`: `[camerashake]`'s keys and defaults on the cg item `image` (+ `id`) names.
                    const name = key(a.image ?? "");
                    const id = (a.id ?? "").trim();
                    const itemKey = id === "" ? name : `${name}_${id}`;
                    const stop = bool(a.stop, false);
                    const targets = stop && name === "" ? Object.keys(state.cgItems) : state.cgItems[itemKey] && !state.cgItems[itemKey].gone ? [itemKey] : [];
                    if (targets.length === 0) {
                        unhandled(name === "" ? "cgitemshake:noimage" : "cgitemshake:notfound");
                        break;
                    }
                    const raw = num(a.duration, -1);
                    const sec = raw < 0 ? 10 : scaleSec(raw);
                    for (const k of targets) {
                        const { shake: _old, ...item } = state.cgItems[k];
                        state.cgItems[k] = stop || sec === 0 ? item : { ...item, shake: { sec, loop: raw < 0, xStrength: num(a.xstrength, 1), yStrength: num(a.ystrength, 0), vibrato: Math.max(1, int(a.vibrato, 10)), randomness: num(a.randomness, 90), fadeOut: bool(a.fadeout, false), seed: cmd.line ?? pc } };
                    }
                    if (!stop && sec > 0) unhandled("cgitemshake:render");
                    const blocking = !stop && raw >= 0 && sec > 0 && bool(a.block, false);
                    frame(blocking ? raw : 0, true);
                    break;
                }
                case "showitem": {
                    const name = key(a.image ?? "");
                    if (name === "") {
                        unhandled("showitem:noimage");
                        break;
                    }
                    if (bool(a.is_module, false)) {
                        unhandled("showitem:module");
                        break;
                    }
                    const url = script.assets.images[name] ?? script.assets.backgrounds[name];
                    if (!url) {
                        unresolved("image", name);
                        break;
                    }
                    const fade = Math.max(0, num(a.fadetime, 0.5));
                    // A slot in use hides first with the NEW command's dict (`Hide(dict, onEnd)`), so over its `fadetime`.
                    if (state.item) {
                        state.item = { ...state.item, alpha: 0 };
                        clockEvents.push({ at: clock(), kind: "itemHide", sec: animateRatio === 0 ? 0 : fade });
                        rawFrame(fade, true, EASE_OUT_QUAD);
                    }
                    const native = nativeSizeOf(script.assets, name);
                    layerSeq += 1;
                    state.item = { name, url, ...(native ? { w: native.w, h: native.h } : {}), x: num(a.offsetx, 0), y: num(a.offsety, 0), black: clamp01(num(a.black, 0.4)), alpha: 0, fade, seq: layerSeq };
                    frame(0, true);
                    state.item = { ...state.item, alpha: 1 };
                    clockEvents.push({ at: clock(), kind: "itemShow", item: state.item, sec: animateRatio === 0 ? 0 : fade });
                    rawFrame(fade, true, EASE_OUT_QUAD);
                    endBatch();
                    break;
                }
                case "hideitem": {
                    if (!state.item) break;
                    state.item = { ...state.item, alpha: 0 };
                    clockEvents.push({ at: clock(), kind: "itemHide", sec: animateRatio === 0 ? 0 : Math.max(0, num(a.fadetime, 0.5)) });
                    rawFrame(Math.max(0, num(a.fadetime, 0.5)), true, EASE_OUT_QUAD);
                    endBatch();
                    state.item = undefined;
                    frame(0, true);
                    break;
                }
                case "effect": {
                    if (Object.keys(a).length === 0) {
                        // 2.8.01 `_ExecuteEffect`: a command with no parameters runs `_ClearAllBattleEffects` (battle effects only, not `[bgeffect]` or `[imgeffect]`).
                        for (const k of Object.keys(state.bgEffects)) if (k.startsWith("!")) delete state.bgEffects[k];
                        frame(0, true);
                        break;
                    }
                    const r = applyEffect(state.bgEffects, a, script.assets.effects, () => ++effectSeq, animateRatio);
                    for (const u of r.unmodelled) unhandled(`effect:${u}`);
                    if (r.unresolved) unresolved("effect", r.unresolved);
                    frame(0, true);
                    break;
                }
                case "imgeffect": {
                    const r = applyImgEffect(state.bgEffects, a, script.assets.effects, script.assets.images, () => ++effectSeq);
                    const img = state.bgEffects[IMG_EFFECT_KEY];
                    if (img) state.bgEffects[IMG_EFFECT_KEY] = { ...img, x: num(a.x, 0), y: num(a.y, 0), imgLayer: int(a.layer, 1) };
                    for (const u of r.unmodelled) if (u !== "layer" && u !== "x" && u !== "y") unhandled(`imgeffect:${u}`);
                    if (r.unresolved) unresolved("effect", r.unresolved);
                    frame(0, true);
                    break;
                }
                case "bgeffect": {
                    const r = applyBgEffect(state.bgEffects, a, script.assets.effects, () => ++effectSeq, animateRatio, clock());
                    for (const u of r.unmodelled) unhandled(`bgeffect:${u}`);
                    if (r.unresolved) unresolved("effect", r.unresolved);
                    frame(r.wait, true);
                    break;
                }
                case "theater": {
                    theater = bool(a.mode, false);
                    effects.push({ kind: "theater", on: theater });
                    break;
                }
                case "popupdialog": {
                    // 1,590 of 1,591 carry a `dialoghead`; all 163 distinct
                    // values resolve to an operator avatar. NOT REACHABLE from
                    // the shipped library: every one of the 547 files that use
                    // it is a training or guide script and none is listed in
                    // `story_review_table`.
                    const head = a.dialoghead;
                    if (head === undefined || head.trim() === "") {
                        state.popupHead = undefined;
                        frame(0, true);
                        break;
                    }
                    // `avatars` is newer than the running backend can be, so a
                    // payload without it skips instead of throwing.
                    const url = script.assets.avatars?.[key(head)];
                    if (!url) {
                        unresolved("character", head);
                        break;
                    }
                    state.popupHead = { key: head, url, x: num(a.dialogx, Number.NaN) || undefined, y: num(a.dialogy, Number.NaN) || undefined };
                    frame(0, true);
                    break;
                }
                case "interlude": {
                    if (legacyInterlude) {
                        interludeLegacy(a);
                        break;
                    }
                    // A radio-call WINDOW, read in `scene.ts` (`InterludePanel`)
                    // and the prefab in `canvas.ts` (`INTERLUDE_MASKS`). The
                    // corpus agrees with the read before any capture: every one
                    // of the 354 EN element commands lands on a channel whose
                    // mask is open, and 200 bare `switch` commands (191 of them
                    // `false`) land on open masks too and are followed by more
                    // lines on the same window, so `switch=false` is not a close.
                    const channel = (a.channel ?? "1").trim();
                    const blocking = bool(a.block, false);
                    const pair = (raw: string | undefined): [number, number] | undefined => {
                        if (raw === undefined) return undefined;
                        const [x, y] = raw.split(",").map((v) => num(v, Number.NaN));
                        return Number.isFinite(x) ? [x, Number.isFinite(y) ? y : 0] : undefined;
                    };
                    const tsFrom = pair(a.tsfrom);
                    const tsTo = pair(a.tsto);
                    const tsSec = num(a.tsduration, 0);
                    const current = state.interludes[channel];
                    if (bool(a.clear, false)) {
                        const unset = a.channel === undefined || num(a.channel, 0) < 0;
                        const targets = unset ? Object.keys(state.interludes) : current ? [channel] : [];
                        if (targets.length === 0) {
                            frame(0, blocking);
                            break;
                        }
                        // The close tweens the window's scale (`tsfrom 1,1` to
                        // `tsto 0,1` in 44 of the 137) and then drops it.
                        if (tsTo && tsSec > 0) {
                            if (tsFrom) {
                                for (const ch of targets) state.interludes[ch] = { ...state.interludes[ch], scaleX: tsFrom[0], scaleY: tsFrom[1] };
                                frame(0, true);
                            }
                            for (const ch of targets) state.interludes[ch] = { ...state.interludes[ch], scaleX: tsTo[0], scaleY: tsTo[1] };
                            frame(tsSec, blocking);
                        }
                        for (const ch of targets) delete state.interludes[ch];
                        frame(0, blocking);
                        break;
                    }
                    let panel: InterludePanel | undefined = current;
                    let maskScaleFixed = false;
                    if (a.maskid !== undefined && a.maskid.trim() !== "") {
                        const maskId = a.maskid.trim();
                        const size = pair(a.size);
                        const rects = interludeMask(maskId, size ? { w: size[0], h: size[1] } : undefined);
                        const [ox, oy] = pair(a.offset) ?? [0, 0];
                        // `style` (`CutinParam` +0x28): 0 Scale tweens to `tsto`, 1 Fade sets scale 1 and fades in, 2 does both.
                        const style = Math.trunc(num(a.style, 0));
                        const [sx, sy] = style === 1 ? [1, 1] : (tsFrom ?? tsTo ?? [1, 1]);
                        layerSeq += 1;
                        panel = { maskId, ...rects, x: ox, y: oy, scaleX: sx, scaleY: sy, label: a.char?.trim() || undefined, speaking: bool(a.switch, false), ...(style === 1 || style === 2 ? { fadeIn: { sec: INTERLUDE_FADE_SEC, seq: layerSeq } } : {}), ...(style > 2 ? { style } : {}) };
                        if (style === 1) maskScaleFixed = true;
                    }
                    if (!panel) {
                        // No window to draw into. Never seen in EN (0 of 354).
                        unhandled("interlude:nomask");
                        break;
                    }
                    // Every update re-renders the deco with this command's `switch`, default false, whatever its `slot` (`UpdateCutinMask`).
                    panel = { ...panel, speaking: bool(a.switch, false) };
                    const charPos = pair(a.icharpos);
                    const charScale = pair(a.icharscale);
                    if (charPos || charScale) panel = { ...panel, dialogChar: { ...(charPos ? { pos: charPos } : {}), ...(charScale ? { scale: charScale } : {}) } };
                    const type = num(a.type, 0);
                    const name = a.name?.trim();
                    const pFrom = pair(a.pfrom);
                    const pTo = pair(a.pto);
                    const sFrom = pair(a.sfrom);
                    const sTo = pair(a.sto);
                    const aFrom = a.afrom === undefined ? undefined : clamp01(num(a.afrom, 1));
                    const aTo = a.ato === undefined ? undefined : clamp01(num(a.ato, 1));
                    let from: InterludePanel = panel;
                    let to: InterludePanel = panel;
                    if (type === 2 && name) {
                        const url = script.assets.backgrounds[key(name)] ?? script.assets.images[key(name)];
                        if (url) to = from = { ...panel, bg: { url, name: key(name) } };
                        else unresolved("background", name);
                    } else if (type === 3 || type === 1) {
                        const slotKey = type === 3 ? "character" : "image";
                        const prev = panel[slotKey];
                        let base: InterludePanel["character"] | InterludePanel["image"] | undefined = prev;
                        if (name) {
                            const [ox, oy] = pair(a.offset) ?? pFrom ?? [prev?.x ?? 0, prev?.y ?? 0];
                            const common = { name: key(name), x: ox, y: oy, scaleX: 1, scaleY: 1, alpha: 1 };
                            if (type === 3) {
                                const sprite = script.assets.characters[key(name)];
                                if (sprite) base = { ...common, sprite };
                                else unresolved("character", name);
                            } else {
                                const url = script.assets.images[key(name)] ?? script.assets.backgrounds[key(name)];
                                const native = nativeSizeOf(script.assets, key(name));
                                if (url) base = { ...common, url, w: native?.w, h: native?.h };
                                else unresolved("image", name);
                            }
                        }
                        if (base) {
                            const start = { ...base, x: pFrom?.[0] ?? base.x, y: pFrom?.[1] ?? base.y, scaleX: sFrom?.[0] ?? base.scaleX, scaleY: sFrom?.[1] ?? base.scaleY, alpha: aFrom ?? base.alpha };
                            const end = { ...start, x: pTo?.[0] ?? start.x, y: pTo?.[1] ?? start.y, scaleX: sTo?.[0] ?? start.scaleX, scaleY: sTo?.[1] ?? start.scaleY, alpha: aTo ?? start.alpha };
                            from = { ...panel, [slotKey]: start };
                            to = { ...panel, [slotKey]: end };
                        }
                    }
                    // One transition carries every channel that moves: the
                    // window's scale on `tsduration`, the element on
                    // `duration`, `aduration` and `sduration`. They are
                    // separate tweens in the client; a frame has one clock, so
                    // the longest one sets it (a TRADE, 0 of the 15-04/15-13
                    // commands set two different non-zero durations).
                    const sec = Math.max(tsSec, num(a.duration, 0), num(a.aduration, 0), num(a.sduration, 0));
                    if (tsFrom && tsTo && !maskScaleFixed) from = { ...from, scaleX: tsFrom[0], scaleY: tsFrom[1] };
                    if (tsTo && !maskScaleFixed) to = { ...to, scaleX: tsTo[0], scaleY: tsTo[1] };
                    if (from !== to || !current) {
                        state.interludes[channel] = from;
                        frame(0, true);
                    }
                    state.interludes[channel] = to;
                    frame(sec, blocking);
                    break;
                }
                case "animtext": {
                    const id = a.id ?? "";
                    if (bool(a.clear, false)) {
                        // `_ExecuteAnimatedTextClean`: destroys at once every stamp, or those whose id matches, and never blocks.
                        if (!state.stamps) break;
                        const kept = Object.entries(state.stamps).filter(([k]) => id !== "" && k.slice(0, k.lastIndexOf("#")) !== id);
                        for (const k of Object.keys(state.stamps)) if (!kept.some(([j]) => j === k)) delete stampAge[k];
                        state.stamps = kept.length > 0 ? Object.fromEntries(kept) : undefined;
                        frame(0, true);
                        break;
                    }
                    layerSeq += 1;
                    const stamp = stampFrom(a, cmd.text ?? "", nickname, layerSeq);
                    if (!stamp) break;
                    logged.push([stamp.main, stamp.sub].filter((t) => t !== "").join(" "));
                    // `_LoadDisplayable` makes a new stamp every time; one with the same id does not replace the last.
                    const k = `${id}#${stamp.seq}`;
                    state.stamps = { ...state.stamps, [k]: stamp };
                    stampAt[k] = clock();
                    clockEvents.push({ at: clock(), kind: "stamp", seq: stamp.seq, sec: STAMP_CLIP_END });
                    frame(0, true);
                    if (bool(a.block, false)) timeline[timeline.length - 1].holdSec += animateRatio === 0 ? 0 : STAMP_CLIP_END;
                    break;
                }
                case "avgdisplay": {
                    const id = (a.id ?? "").trim();
                    const style = (a.style ?? "").trim().toLowerCase();
                    const current = state.displays?.[id];
                    const sec = num(a.duration, 0);
                    const tweens = ["afrom", "ato", "x", "y", "xto", "yto", "scalex", "scaley", "scalexto", "scaleyto"].some((k) => a[k] !== undefined);
                    let base: Display | undefined = current;
                    const fx = state.displayFx?.[id];
                    const disposeFx = () => {
                        if (!state.displayFx?.[id]) return;
                        const kept = Object.entries(state.displayFx).filter(([k]) => k !== id);
                        state.displayFx = kept.length > 0 ? Object.fromEntries(kept) : undefined;
                    };
                    const kv = state.kvs?.[id];
                    const disposeKv = () => {
                        if (!kv || !state.kvs) return;
                        const kept = Object.entries(state.kvs).filter(([k]) => k !== id);
                        state.kvs = kept.length > 0 ? Object.fromEntries(kept) : undefined;
                    };
                    const char = state.chars?.[id];
                    const disposeChar = () => {
                        if (!char || !state.chars) return;
                        const kept = Object.entries(state.chars).filter(([k]) => k !== id);
                        state.chars = kept.length > 0 ? Object.fromEntries(kept) : undefined;
                    };
                    const axis = (...keys: Array<string | undefined>) => {
                        for (const k of keys) {
                            const v = num(k, Number.NaN);
                            if (Number.isFinite(v)) return v;
                        }
                        return null;
                    };
                    const anchorOf = () => ({ from: [axis(a.xfrom, a.x), axis(a.yfrom, a.y)] as DisplayAxis, to: [axis(a.xto, a.xfrom, a.x), axis(a.yto, a.yfrom, a.y)] as DisplayAxis, sec: scaleSec(sec), ...(a.ease ? { ease: a.ease } : {}) });
                    const entryKeys = a.entryfrom !== undefined || a.entryto !== undefined;
                    // `_GenSlotFromAlias`: bgover, charover and cgover; any other slot logs and generates nothing.
                    const slot = slotOfDisplay(a.slot);
                    const displayLayer = int(a.layer, 1); // `AVGDisplayableHolder.Display` reads an int, default 1
                    // A slot's content sorts by its layer's canvas order, and the stage draws a slot's effects over its pictures: an effect under a higher layer's picture is not drawn.
                    const dropFxUnder = (at: DisplaySlot, layer: number) => {
                        const under = (f: { slot: DisplaySlot; layer: number }) => f.slot === at && f.layer < layer;
                        const all = Object.entries(state.displayFx ?? {});
                        if (!all.some(([, f]) => under(f))) return;
                        unhandled("avgdisplay:fxOrder");
                        const kept = all.filter(([, f]) => !under(f));
                        state.displayFx = kept.length > 0 ? Object.fromEntries(kept) : undefined;
                    };
                    if (a.name !== undefined && !slot) {
                        unhandled("avgdisplay:slot");
                        break;
                    }
                    if (a.name !== undefined && style === "character") {
                        const sprite = script.assets.characters[key(a.name)];
                        if (!sprite || !slot) {
                            unresolved("character", a.name);
                            break;
                        }
                        if (current) state.displays = Object.fromEntries(Object.entries(state.displays ?? {}).filter(([k]) => k !== id));
                        disposeFx();
                        disposeKv();
                        layerSeq += 1;
                        unhandled("avgdisplay:character");
                        state.chars = { ...state.chars, [id]: { id, name: key(a.name), sprite, slot, layer: displayLayer, anchor: anchorOf(), rotation: [num(a.rox, 0), num(a.roy, 0), num(a.roz, 0)], fadeSec: rawSec(CHARACTER_DISPLAY_FADE), seq: layerSeq } };
                        frame(sec, displayBlocks(a, sec));
                        break;
                    }
                    if (a.name === undefined && char && tweens) {
                        state.chars = { ...state.chars, [id]: { ...char, anchor: anchorOf(), rotation: [num(a.rox, 0), num(a.roy, 0), num(a.roz, 0)] } };
                        frame(sec, displayBlocks(a, sec));
                        break;
                    }
                    if (a.name !== undefined) disposeChar();
                    if (a.name !== undefined ? style === "animekv" : kv !== undefined && (tweens || entryKeys)) {
                        const kvName = a.name !== undefined ? key(a.name) : (kv as AnimatedKv).name;
                        if (!script.assets.uiPrefabs?.[`animekv:${kvName}`]) unhandled("avgdisplay:animekv");
                        let holder: AnimatedKv;
                        // `_DisplayInternal` disposes a holder only when its slot or type differs; another name reloads its content in place.
                        if (a.name !== undefined && !(kv && kv.slot === (slot ?? "bgover"))) {
                            if (current) state.displays = Object.fromEntries(Object.entries(state.displays ?? {}).filter(([k]) => k !== id));
                            disposeFx();
                            layerSeq += 1;
                            holder = { id, name: key(a.name), slot: slot ?? "bgover", layer: displayLayer, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, seq: layerSeq };
                            dropFxUnder(holder.slot, holder.layer);
                        } else if (kv && kv.name !== kvName) {
                            const { entry: _old, ...kept } = kv;
                            holder = { ...kept, name: kvName };
                        } else holder = kv as AnimatedKv;
                        layerSeq += 1;
                        const fresh = kvEntryFrom(a, scaleSec, layerSeq);
                        const entry = fresh ?? holder.entry;
                        // `AVGDisplayableAnimatedKVHolder` (2.8.01) has no `IFadeFeature`: `afrom`/`ato` never reach it.
                        const { from, to } = displayTween({ ...a, afrom: undefined, ato: undefined }, { ...holder, ...(entry ? { entry } : {}) });
                        state.kvs = { ...state.kvs, [id]: from };
                        frame(0, true);
                        // The entry tween joins the holder's Sequence, which `_ExecuteAVGDisplayable` waits on only with `block`.
                        if (fresh) clockEvents.push({ at: clock(), kind: "kvEntry", id, seq: fresh.seq, from: fresh.from, to: fresh.to, sec: fresh.sec, ease: fresh.ease, blocking: displayBlocks(a, sec) });
                        state.kvs = { ...state.kvs, [id]: to };
                        frame(sec, displayBlocks(a, sec));
                        break;
                    }
                    disposeKv();
                    if (a.name === undefined) {
                        if (!tweens) {
                            if (current) state.displays = Object.fromEntries(Object.entries(state.displays ?? {}).filter(([k]) => k !== id));
                            disposeFx();
                            disposeChar();
                            if (current || fx || kv || char) frame(0, true);
                            break;
                        }
                        if (fx) {
                            unhandled("avgdisplay:fxFeature");
                            disposeFx();
                            frame(0, true);
                            break;
                        }
                    } else if (style === "bgeffect" || style === "effect") {
                        if (!slot) break;
                        const name = key(a.name);
                        const found = effectFor(script.assets.effects, style, name);
                        if (!found) {
                            unresolved("effect", name);
                            break;
                        }
                        if (current) state.displays = Object.fromEntries(Object.entries(state.displays ?? {}).filter(([k]) => k !== id));
                        const anchor = anchorOf();
                        const turns = [a.rox, a.roy, a.roz].some((v) => num(v, 0) !== 0);
                        if (turns || (anchor.sec > 0 && anchor.from.some((v, i) => v !== anchor.to[i]))) {
                            unhandled(turns ? "avgdisplay:fxTurn" : "avgdisplay:fxMove");
                            disposeFx();
                            frame(0, true);
                            break;
                        }
                        if ([...Object.values(state.displays ?? {}), ...Object.values(state.kvs ?? {})].some((d) => d.id !== id && d.slot === slot && d.layer > displayLayer)) {
                            unhandled("avgdisplay:fxOrder");
                            disposeFx();
                            frame(0, true);
                            break;
                        }
                        const same = fx && fx.name === name ? fx : undefined;
                        if (!same) effectSeq += 1;
                        const made: BgEffect = { name, url: found.url, stem: found.stem, layer: displayLayer, x: 0, y: 0, seq: same ? same.seq : effectSeq, fadeIn: 0, anchor, ...(same?.held ? { held: true } : {}) };
                        state.displayFx = { ...state.displayFx, [id]: { ...made, slot } };
                        frame(sec, displayBlocks(a, sec));
                        break;
                    } else if (style !== "bg") {
                        unhandled(`avgdisplay:${style}`);
                        break;
                    } else {
                        disposeFx();
                        const name = key(a.name);
                        const url = script.assets.backgrounds[name] ?? script.assets.images[name];
                        if (!url) {
                            unresolved("background", name);
                            break;
                        }
                        const native = nativeSizeOf(script.assets, name);
                        layerSeq += 1;
                        base = { id, name, url, slot: slot ?? "bgover", layer: displayLayer, x: 0, y: 0, scaleX: 1, scaleY: 1, alpha: 1, ...(native ? { w: native.w, h: native.h } : {}), seq: layerSeq };
                        dropFxUnder(base.slot, base.layer);
                    }
                    if (!base) break;
                    const { from, to, fadeSec } = displayTween(a, base);
                    const { alphaSec: _held, ...rest } = from;
                    state.displays = { ...state.displays, [id]: { ...rest, alphaSec: 0 } };
                    frame(0, true);
                    state.displays = { ...state.displays, [id]: { ...to, alphaSec: scaleSec(fadeSec) } };
                    frame(sec, displayBlocks(a, sec));
                    break;
                }
                case "spellsticker": {
                    const id = a.id ?? "";
                    if (id === "") {
                        unhandled("spellsticker:noid");
                        break;
                    }
                    const hides = spellHides(a);
                    const style = spellStyleOf(a.style);
                    const prev = state.spells?.[id];
                    let shown: string | undefined;
                    // Zeroed before every show or hide, so a hide or an unknown style waits the base time.
                    let spellClipSec = 0;
                    if (hides) {
                        if (prev && !prev.hidden) {
                            state.spells = { ...state.spells, [id]: { ...prev, hidden: true } };
                            frame(0, true);
                        }
                    } else if (!style) unhandled("spellsticker:style");
                    else {
                        layerSeq += 1;
                        const reused = prev?.style === style ? prev : undefined;
                        // `_GetOrCreateSticker` drops a cached sticker of another style from its maps without destroying it.
                        const orphan = prev && !reused ? { [`~${id}#${prev.seq}`]: prev } : {};
                        const spell = { ...spellShown(reused, style, a, cmd.text ?? "", nickname, layerSeq), obj: reused?.obj ?? ++containerObjects };
                        state.spells = { ...state.spells, ...orphan, [id]: spell };
                        spellClipSec = SPELL_CLIP_SEC[style];
                        clockEvents.push({ at: clock(), kind: "spellShow", seq: spell.seq, sec: spellClipSec });
                        if (!spellDrawable(script.assets, spell)) unhandled("spellsticker:prefab");
                        shown = [spell.main, spell.sub].filter((t) => t !== "").join("\n");
                        frame(0, true);
                    }
                    if (!bool(a.block, false)) break;
                    spellBlocking = hides ? null : id;
                    // `PlaybackPanel` registers no `spellsticker`; the auto click waits the last show clip's length, else `autoWaitBaseTime`.
                    unlogged = true;
                    const caster = spellCaster(commands, pc - 1, state.stickers, nickname);
                    return finish({ kind: "line", ...(caster ? { speaker: caster } : {}), text: shown ?? "", isNarration: caster === undefined, surface: "sticker", autoSec: spellClipSec });
                }
                case "spellstickerclear": {
                    // `_ClearAll` destroys every cached sticker at once; a style-orphaned one is no longer cached.
                    const kept = Object.entries(state.spells ?? {}).filter(([k]) => k.startsWith("~"));
                    if (state.spells && kept.length !== Object.keys(state.spells).length) {
                        state.spells = kept.length > 0 ? Object.fromEntries(kept) : undefined;
                        frame(0, true);
                    }
                    if (!bool(a.block, false)) break;
                    unlogged = true;
                    return finish({ kind: "line", text: "", isNarration: true, surface: "sticker" });
                }
                case "skipnode":
                case "skiptothis":
                case "tutorial":
                case "gotopage":
                case "startbattle":
                case "warp":
                case "duration":
                case "fadetime":
                case "animtextclean":
                    break;
                default:
                    unhandled(kind);
            }
        }
        atEnd = true;
        // The end card owns the stage; `OnReset` is what snaps the box hidden.
        state.dialogVisible = false;
        return finish({ kind: "end" });
    }

    function goTo(target: number, wanted: Record<number, string>): StepResult {
        reset();
        let result = step();
        while (result.halt.kind !== "end" && result.haltIndex < target) {
            const next = result.halt.kind === "decision" ? wanted[decisionOrdinal] : undefined;
            result = step(next);
        }
        // Replay lands on the target state; the renderer shows only the final frame.
        const bgEffects = landedEffects(result.timeline);
        const heldFx = (fx: SceneState["displayFx"]) => (fx ? { displayFx: Object.fromEntries(Object.entries(fx).map(([k, v]) => [k, { ...v, held: true }])) } : {});
        return { ...result, timeline: result.timeline.slice(-1).map((f) => ({ ...f, state: { ...settled(f.state), bgEffects, ...heldFx(f.state.displayFx) }, transitionSec: 0, holdSec: 0 })) };
    }

    const engine: Engine = {
        step,
        goTo,
        begin() {
            reset();
            return step();
        },
        get haltIndex() {
            return haltIndex;
        },
        get totalHalts() {
            return total;
        },
        get unhandledKinds() {
            return unhandledKinds;
        },
        get unresolvedAssets() {
            return unresolvedAssets;
        },
        get choices() {
            return choices;
        },
        get state() {
            return state;
        },
        get atEnd() {
            return atEnd;
        },
        get currentMusic() {
            return currentMusic;
        },
        get currentSounds() {
            return [...currentSounds.values()];
        },
        get currentSfxLevels() {
            return { ...sfxLevels };
        },
        get theater() {
            return theater;
        },
        get header() {
            return header;
        },
        get animateRatio() {
            return animateRatio;
        },
        set animateRatio(next: number) {
            animateRatio = Number.isFinite(next) ? Math.max(0, next) : 1;
        },
    };

    return engine;
}

/**
 * The public constructor: the engine plus `totalHalts`, the halt count on the
 * default-first-choice path, measured by a scratch engine that has no total
 * of its own (that is what stops the recursion).
 */
export function createEngine(script: StoryScript, options: EngineOptions): Engine {
    return build(script, options, countHalts(script, options.videos));
}

/**
 * Halts on the default-first-choice path. `videos` must be the SAME switch the
 * live engine was built with, or the total counts cutscenes the walk will
 * never reach and the scrubber's index space drifts from the engine's.
 */
export function countHalts(script: StoryScript, videos?: boolean): number {
    const probe = build(script, { nickname: "", videos }, 0);
    let n = 0;
    for (let r = probe.step(); r.halt.kind !== "end"; r = probe.step()) n += 1;
    return n;
}
