import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { pauseSiteMusic, registerOtherMusic } from "#/components/gallery/music/player/presence";
import { asset } from "#/components/operators/detail/impl/assets";
import type { StoryAudio } from "#/lib/story/audio";
import type { ClockEvent } from "#/lib/story/clockSim";
import { type CameraShake, createEngine, type Effect, type Engine, type Halt, type StepResult, type UnresolvedAsset } from "#/lib/story/engine";
import { legacyHaltLines } from "#/lib/story/legacyHalts";
import { currentHaltAt, type PathTables, pathTables, resolvePosition, storedLine, storePosition } from "#/lib/story/position";
import { loadProgress, type StoryPosition, saveProgress, withoutPosition, withPosition, withRead } from "#/lib/story/progress";
import type { Frame } from "#/lib/story/scene";
import { spellFallbackSink } from "#/lib/story/spellSticker";
import { plainStoryText, renderLine } from "#/lib/story/text";
import type { StoryScript } from "#/types/generated/StoryScript";
import { type BacklogEntry, reachOf, rebuiltTo, withChoice, withDecision, withHalt, withRows } from "./backlog";
import { waitHintAfterMs } from "./chrome";
import { firstWords, type HaltSummary, haltForLine } from "./scrub";

export type { BacklogEntry } from "./backlog";

export type Phase = "resume" | "title" | "reading" | "end";

interface Playback {
    frames: Frame[];
    index: number;
}

export interface StoryPlayer {
    phase: Phase;
    halt: Halt | null;
    /** The frame the renderer shows now. */
    frame: Frame | null;
    /** True while the step's timeline is still being played out. */
    playing: boolean;
    waitSec: number;
    haltIndex: number;
    totalHalts: number;
    /**
     * Every halt on the current choice path up to the furthest one reached,
     * which can be AHEAD of `haltIndex` after a Back or a jump (`backlog.ts`).
     */
    backlog: BacklogEntry[];
    unhandledKinds: Record<string, number>;
    /** Names the wire `assets` maps have no entry for: each one is a request NOT made. */
    unresolvedAssets: UnresolvedAsset[];
    /** Increments on every halt, so the text box restarts its reveal. */
    revealKey: number;
    /** Increments when the engine replays from line 0 (a jump, Back, a fresh start): overlay `type.seq` numbers restart then. */
    typeEpoch: number;
    /** The renderer-clocked commands of the step being played (`clockSim.ts`). */
    clock: StageClock | null;
    /** From the title or resume card: begin at line 0. */
    start(): void;
    /** From the resume card: replay to the saved halt. */
    resume(): void;
    restart(): void;
    advance(): void;
    choose(value: string): void;
    back(): void;
    /** The saved position offered by the resume card, when there is one. */
    savedHalt: number | null;
    /**
     * Every halt in the script, with the first words of its line: what the
     * scrubber's tooltip reads and what a backlog jump lands on. One probe
     * walk per script, memoised.
     */
    haltSummaries: HaltSummary[];
    /** Jump to a halt, replaying the scene from the start with `choices`. */
    jumpTo(target: number): void;
    /**
     * SKIP: straight to the end card, the story marked read, the audio left as
     * the end of the script leaves it. A decision not yet made takes its first
     * option, the same default `haltSummaries` walks.
     */
    skipToEnd(): void;
}

interface Options {
    script: StoryScript;
    storyId: string;
    nickname: string;
    audio: StoryAudio;
    /** `?halt=N` from the URL: replay straight to that halt. */
    initialHalt?: number;
    /**
     * `?line=N` from the URL: replay to the first halt whose script line is at
     * or past N ({@link haltForLine}). `initialHalt` wins when both are given.
     */
    initialLine?: number;
    /**
     * `AVGController.animateRatio`: every scene duration is multiplied by it.
     * A settings change retunes the live engine instead of rebuilding it, so
     * the reader keeps its place.
     */
    animateRatio: number;
    /**
     * The "Play cutscene videos" setting. Default on; only an
     * explicit `false` turns cutscenes off. It rebuilds the engine, because
     * the halt COUNT changes with it.
     */
    videos?: boolean;
    /** The cutscene label the log and the scrubber read. */
    cutsceneLabel: string;
    /** A `[camerashake]` reached the renderer. */
    onShake?: (shake: CameraShake) => void;
    /** A Grayscale tween reached the renderer. */
    onTheater?: (on: boolean, replay: boolean) => void;
}

function oneShot(e: Effect): boolean {
    if (e.kind === "cameraShake") return !e.loop && !e.stop;
    return e.kind === "sound" && !e.loop;
}

/** A wait skip leaves what playing through would once settled: every state change in order, and only the one-shots due at or after `waitEnd`. */
export function skipFlush(pending: ReadonlyArray<{ effect: Effect; at: number }>, waitEnd: number): Effect[] {
    return pending.filter((p) => !oneShot(p.effect) || p.at >= waitEnd).map((p) => p.effect);
}

export function waitEndOf(frames: readonly Frame[]): number {
    return frames.slice(0, -1).reduce((s, f) => s + (f.blocking ? f.transitionSec : 0) + f.holdSec, 0);
}

/** The step's own log rows that are not its halt: non-halting stickers (`PlaybackPanel._ExecuteSticker`). */
function loggedRows(r: StepResult): BacklogEntry[] {
    return (r.logged ?? []).map((text) => ({ haltIndex: r.haltIndex, kind: "line" as const, text, isNarration: true }));
}

function loggedText(halt: Extract<Halt, { kind: "line" }>): string {
    return halt.multiline?.part ?? halt.text;
}

/** One step's clocked commands, the time it began playing, and whether it lands (settled) or starts afresh. */
export interface StageClock {
    seq: number;
    startedAt: number;
    events: ClockEvent[];
    landing: boolean;
    fresh: boolean;
    skippedAt?: number;
}

export function useStoryPlayer({ script, storyId, nickname, audio, initialHalt, initialLine, animateRatio, videos, cutsceneLabel, onShake, onTheater }: Options): StoryPlayer {
    // The ratio is a LIVE property, not a build argument: rebuilding the engine
    // on a settings change would reset the reader to command 0.
    const ratioRef = useRef(animateRatio);
    const engine = useMemo<Engine>(() => createEngine(script, { nickname, animateRatio: ratioRef.current, videos }), [script, nickname, videos]);
    spellFallbackSink.kinds = engine.unhandledKinds;
    useEffect(() => {
        engine.animateRatio = animateRatio;
        ratioRef.current = animateRatio;
    }, [engine, animateRatio]);
    const shakeRef = useRef(onShake);
    shakeRef.current = onShake;
    const [clock, setClock] = useState<StageClock | null>(null);
    const freshRef = useRef(false);
    const theaterRef = useRef(onTheater);
    theaterRef.current = onTheater;
    const [halt, setHalt] = useState<Halt | null>(null);
    const [playback, setPlayback] = useState<Playback>({ frames: [], index: 0 });
    const [haltIndex, setHaltIndex] = useState(-1);
    const [backlog, setBacklog] = useState<BacklogEntry[]>([]);
    const [revealKey, setRevealKey] = useState(0);
    const [typeEpoch, setTypeEpoch] = useState(0);
    // `saved` is localStorage, which the server cannot read. Reading it in the
    // first render would make the server send the title card and the client the resume
    // card: a hydration mismatch on every title screen. Both render the title card
    // and the resume offer arrives after mount.
    const [saved, setSaved] = useState<ResumePoint | null>(null);
    const tablesOf = useMemo(() => {
        const cache = new Map<string, PathTables>();
        return (choices: Record<number, string>): PathTables => {
            const k = JSON.stringify(choices);
            let t = cache.get(k);
            if (!t) {
                t = pathTables(script, nickname, videos, choices);
                cache.set(k, t);
            }
            return t;
        };
    }, [script, nickname, videos]);
    const legacyTotal = useMemo(() => legacyHaltLines(script, videos, {}).length, [script, videos]);
    const [phase, setPhase] = useState<Phase>(initialHalt !== undefined || initialLine !== undefined ? "reading" : "title");
    const timer = useRef<number | null>(null);
    const backlogRef = useRef<BacklogEntry[]>([]);
    // The choices of the path the LOG is on, out to its reach. `engine.choices`
    // is only the path up to the current halt, because `goTo` resets it, so a
    // jump back to 16 would forget an option taken at 50 and a jump forward to
    // 85 would walk the first option instead.
    const pathChoicesRef = useRef<Record<number, string>>({});

    const clearTimer = useCallback(() => {
        if (timer.current !== null) {
            window.clearTimeout(timer.current);
            timer.current = null;
        }
    }, []);

    const playFrames = useCallback(
        (frames: Frame[]) => {
            clearTimer();
            setPlayback({ frames, index: 0 });
        },
        [clearTimer],
    );

    useEffect(() => {
        const { frames, index } = playback;
        if (index >= frames.length - 1) return;
        const f = frames[index];
        const wait = (f.blocking ? f.transitionSec : 0) + f.holdSec;
        const id = window.setTimeout(() => setPlayback((p) => (p.frames === frames && p.index === index ? { frames, index: index + 1 } : p)), wait * 1000);
        timer.current = id;
        return () => {
            window.clearTimeout(id);
            if (timer.current === id) timer.current = null;
        };
    }, [playback]);

    const skippableRef = useRef(false);
    const stepFrames = playback.frames;
    useEffect(() => {
        skippableRef.current = false;
        const frames = stepFrames;
        const after = frames.length > 1 ? waitHintAfterMs(frames.slice(0, -1).reduce((sum, f) => sum + (f.blocking ? f.transitionSec : 0) + f.holdSec, 0)) : null;
        if (after === null) return;
        const id = window.setTimeout(() => {
            skippableRef.current = true;
        }, after);
        return () => window.clearTimeout(id);
    }, [stepFrames]);

    // Engine urls are assets-root-relative (`/audio/audio/sound_beta_2/...`);
    // `asset()` is what puts them on the backend under `/api/assets` (or on the
    // object store). Without it every cue 404s against the dev server's own origin.
    const playMusicEffect = useCallback(
        (e: { intro?: string; loop?: string; volume: number; crossfade: number; delay?: number }) => {
            // The story's own music pauses the site's music player rather than sounding over it.
            pauseSiteMusic();
            audio.playMusic({ intro: e.intro ? asset(e.intro) : undefined, loop: e.loop ? asset(e.loop) : undefined, volume: e.volume, crossfade: e.crossfade, delaySec: e.delay ?? 0 });
        },
        [audio],
    );

    // The music player starting stops the scene's music, as a cue starting pauses the player.
    // The script's next cue brings music back.
    useEffect(() => registerOtherMusic(() => audio.stopMusic(0.5)), [audio]);

    const pendingRef = useRef<Array<{ effect: Effect; at: number; timer: number }>>([]);

    const fire = useCallback(
        (effects: Effect[]) => {
            for (const e of effects) {
                switch (e.kind) {
                    case "music":
                        playMusicEffect(e);
                        break;
                    case "stopMusic":
                        audio.stopMusic(e.fade);
                        break;
                    case "musicVolume":
                        audio.setCueVolume(e.volume, e.fade);
                        break;
                    case "sound":
                        audio.playSound(asset(e.url), { volume: e.volume, loop: e.loop, delaySec: e.delay, channel: e.channel });
                        break;
                    case "stopSound":
                        audio.stopSounds(e.channel, e.fade);
                        break;
                    case "sfxVolume":
                        audio.setSfxCueVolume(e.channel, e.volume, e.fade);
                        break;
                    case "cameraShake":
                        shakeRef.current?.(e);
                        break;
                    case "theater":
                        theaterRef.current?.(e.on, false);
                        break;
                }
            }
        },
        [audio, playMusicEffect],
    );

    const settlePending = useCallback(
        (flush: boolean, waitEnd = 0) => {
            const pending = pendingRef.current;
            pendingRef.current = [];
            for (const p of pending) window.clearTimeout(p.timer);
            if (flush) fire(skipFlush(pending, waitEnd));
        },
        [fire],
    );

    const fireTimed = useCallback(
        (effects: Effect[], times: readonly number[]) => {
            settlePending(true);
            const now: Effect[] = [];
            effects.forEach((effect, i) => {
                const at = times[i] ?? 0;
                if (!(at > 0)) {
                    now.push(effect);
                    return;
                }
                const entry = { effect, at, timer: 0 };
                entry.timer = window.setTimeout(() => {
                    pendingRef.current = pendingRef.current.filter((p) => p !== entry);
                    fire([effect]);
                }, at * 1000);
                pendingRef.current.push(entry);
            });
            fire(now);
        },
        [fire, settlePending],
    );

    const persist = useCallback(
        (result: StepResult, log: readonly BacklogEntry[]) => {
            let p = loadProgress();
            if (result.halt.kind === "end") {
                p = withRead(withoutPosition(p, storyId), storyId);
                p.last = storyId;
            } else {
                // The path's choices, not the engine's: they reach past the
                // halt when the log does, and `reach` is only meaningful on them.
                // `halt`, `reach` and `total` stay in the legacy numbering older
                // clients read; the lines are what this one resumes on.
                const reach = reachOf(log, result.haltIndex);
                const choices = { ...engine.choices, ...pathChoicesRef.current };
                p = withPosition(p, storyId, { ...storePosition(tablesOf(choices), result.haltIndex, reach > result.haltIndex ? reach : undefined), total: legacyTotal, choices });
            }
            saveProgress(p);
        },
        [engine, legacyTotal, storyId, tablesOf],
    );

    const apply = useCallback(
        (result: StepResult, replay: boolean) => {
            startedRef.current = true;
            audio.noteHalt(result.haltIndex);
            setHalt(result.halt);
            setHaltIndex(result.haltIndex);
            setRevealKey((k) => k + 1);
            if (replay) setTypeEpoch((k) => k + 1);
            const fresh = freshRef.current;
            freshRef.current = false;
            setClock((c) => ({ seq: (c?.seq ?? 0) + 1, startedAt: performance.now(), events: replay ? [] : result.clock, landing: replay, fresh }));
            playFrames(result.timeline);
            if (replay) {
                settlePending(false);
                // A replay carries only its last step's effects, so the AUDIO
                // STATE is re-derived from the engine: the music it last asked
                // for, the script's own per-channel levels, and every loop that
                // is still running at this halt. Without the last two a Back
                // would drop the ambience for good and carry the previous walk's
                // channel levels into the new one.
                const music = engine.currentMusic;
                if (music?.kind === "music") playMusicEffect({ ...music, crossfade: 0.5, delay: 0 });
                else audio.stopMusic(0.5);
                audio.stopSounds();
                audio.resetSfxLevels();
                for (const s of engine.currentSounds) audio.playSound(asset(s.url), { volume: s.volume, loop: s.loop, delaySec: 0, channel: s.channel });
                for (const [channel, level] of Object.entries(engine.currentSfxLevels)) audio.setSfxCueVolume(channel, level, 0);
                theaterRef.current?.(engine.theater, true);
            } else {
                fireTimed(result.effects, result.effectTimes);
            }
            // The END halt logs nothing and keeps what is logged; every other
            // halt goes through the reach rule in `backlog.ts`.
            let log = backlogRef.current;
            const extras = loggedRows(result);
            if (result.halt.kind === "line" && !result.unlogged) log = withHalt(log, { haltIndex: result.haltIndex, kind: "line", speaker: result.halt.speaker, text: loggedText(result.halt), isNarration: result.halt.isNarration }, extras);
            else if (result.halt.kind === "line") log = withRows(log, result.haltIndex, extras);
            else if (result.halt.kind === "video") log = withHalt(log, { haltIndex: result.haltIndex, kind: "cutscene", text: cutsceneLabel, isNarration: false }, extras);
            else if (result.halt.kind === "decision") log = [...withDecision(log, result.haltIndex), ...extras];
            backlogRef.current = log;
            setBacklog(log);
            setPhase(result.halt.kind === "end" ? "end" : "reading");
            persist(result, log);
        },
        [audio, cutsceneLabel, engine, fireTimed, persist, playFrames, playMusicEffect, settlePending],
    );

    /**
     * The log a fresh walk of the path writes, out to `limit`. A decision logs
     * its choice only when `choices` RECORDS one, so a decision the reader is
     * sitting on unanswered is not logged with a default it never picked; the
     * walk itself goes on with the first option, as `goTo` does.
     */
    const walkLog = useCallback(
        (limit: number, choices: Record<number, string>): BacklogEntry[] => {
            const log: BacklogEntry[] = [];
            const probe = createEngine(script, { nickname, videos });
            let r = probe.step();
            for (let guard = 0; r.halt.kind !== "end" && r.haltIndex <= limit && guard <= probe.totalHalts + limit + 1; guard++) {
                log.push(...loggedRows(r));
                if (r.halt.kind === "line" && !r.unlogged) log.push({ haltIndex: r.haltIndex, kind: "line", speaker: r.halt.speaker, text: loggedText(r.halt), isNarration: r.halt.isNarration });
                if (r.halt.kind === "video") log.push({ haltIndex: r.haltIndex, kind: "cutscene", text: cutsceneLabel, isNarration: false });
                if (r.halt.kind === "decision") {
                    const recorded = choices[Object.keys(probe.choices).length];
                    const chosen = recorded !== undefined && r.halt.values.includes(recorded) ? recorded : r.halt.values[0];
                    if (recorded !== undefined) {
                        const at = r.halt.values.indexOf(chosen);
                        log.push({ haltIndex: r.haltIndex, kind: "choice", text: r.halt.options[at >= 0 ? at : 0] ?? chosen, isNarration: false, value: chosen });
                    }
                    r = probe.step(chosen);
                } else {
                    r = probe.step();
                }
            }
            return log;
        },
        [cutsceneLabel, nickname, script, videos],
    );

    // A replay rebuilds the backlog from the halts it passes through, and
    // keeps the rows AHEAD of the target when the reader's log walked the same
    // path (`rebuiltTo`). `walkTo` is how far the probe goes: the target for a
    // jump, and the saved reach for a resume, which starts from an empty log.
    const replayTo = useCallback(
        (target: number, choices: Record<number, string>, walkTo: number = target) => {
            pathChoicesRef.current = { ...choices };
            const result = engine.goTo(target, choices);
            backlogRef.current = rebuiltTo(walkLog(Math.max(target, walkTo), choices), backlogRef.current, target);
            apply(result, true);
        },
        [apply, engine, walkLog],
    );

    // A fresh read: the log and the path start empty, so the reach resets.
    const start = useCallback(() => {
        backlogRef.current = [];
        pathChoicesRef.current = {};
        setTypeEpoch((k) => k + 1);
        freshRef.current = true;
        apply(engine.begin(), false);
    }, [apply, engine]);

    const resume = useCallback(() => {
        if (!saved) return start();
        replayTo(saved.halt, saved.choices, saved.reach);
    }, [replayTo, saved, start]);

    const restart = useCallback(() => {
        settlePending(false);
        audio.stopMusic(0.3);
        audio.stopSounds();
        audio.resetSfxLevels();
        theaterRef.current?.(false, true);
        start();
    }, [audio, settlePending, start]);

    const advance = useCallback(() => {
        if (phase !== "reading" || halt === null) return;
        if (playback.index < playback.frames.length - 1) {
            if (!skippableRef.current) return;
            clearTimer();
            settlePending(true, waitEndOf(playback.frames));
            setClock((c) => (c ? { ...c, skippedAt: performance.now() } : c));
            setPlayback((p) => ({ frames: p.frames, index: p.frames.length - 1 }));
            return;
        }
        if (halt.kind === "decision") return;
        apply(engine.step(), false);
    }, [apply, clearTimer, engine, halt, phase, playback, settlePending]);

    const choose = useCallback(
        (value: string) => {
            if (halt?.kind !== "decision") return;
            const at = halt.values.indexOf(value);
            const chosen = at >= 0 ? value : (halt.values[0] ?? value);
            // A different option than the path recorded is a new path: every
            // choice after this one belongs to the old branch and goes with it.
            const ordinal = Object.keys(engine.choices).length;
            if (pathChoicesRef.current[ordinal] !== chosen) {
                const kept: Record<number, string> = {};
                for (const [k, v] of Object.entries(pathChoicesRef.current)) if (Number(k) < ordinal) kept[Number(k)] = v;
                pathChoicesRef.current = { ...kept, [ordinal]: chosen };
            }
            backlogRef.current = withChoice(backlogRef.current, { haltIndex, kind: "choice", text: halt.options[at >= 0 ? at : 0] ?? value, isNarration: false, value: chosen });
            apply(engine.step(value), false);
        },
        [apply, engine, halt, haltIndex],
    );

    // The scrubber's, the backlog jumps' and `?line=`'s halts, see `summarizeHalts`.
    const haltSummaries = useMemo<HaltSummary[]>(() => summarizeHalts(script, nickname, videos, cutsceneLabel), [script, nickname, videos, cutsceneLabel]);

    const jumpTo = useCallback(
        (target: number) => {
            if (target < 0) return;
            replayTo(target, { ...engine.choices, ...pathChoicesRef.current });
        },
        [engine, replayTo],
    );

    const back = useCallback(() => {
        if (haltIndex <= 0 || phase === "title" || phase === "resume") return;
        replayTo(haltIndex - 1, { ...engine.choices, ...pathChoicesRef.current });
    }, [engine, haltIndex, phase, replayTo]);

    // One `goTo` past every halt lands on the end. It is a REPLAY, so the audio
    // is re-derived from the engine: the music the script last asked for (or
    // silence, when it stopped it) and every loop still running at the end,
    // which is the state the last step leaves when the end is reached by reading.
    const skipToEnd = useCallback(() => {
        if (phase !== "reading") return;
        apply(engine.goTo(Number.MAX_SAFE_INTEGER, { ...engine.choices, ...pathChoicesRef.current }), true);
    }, [apply, engine, phase]);

    // After mount, offer to resume where this story was left. Guarded on the
    // title phase and on nothing having been read yet, so it can never pull a
    // reader that is already going back to a card.
    const startedRef = useRef(false);
    const initialHaltRef = useRef(initialHalt);
    const initialLineRef = useRef(initialLine);
    const numbering = {
        position: (p: StoryPosition): ResumePoint => ({ ...resolvePosition(tablesOf(p.choices), p), choices: p.choices }),
        halt: (choices: Record<number, string>, halt: number) => {
            const t = tablesOf(choices);
            return currentHaltAt(t.current, storedLine(t.legacy, halt, undefined));
        },
    };
    const numberingRef = useRef(numbering);
    numberingRef.current = numbering;
    useEffect(() => {
        if (initialHaltRef.current !== undefined || initialLineRef.current !== undefined) return;
        const stored = loadProgress().pos[storyId];
        if (!stored) return;
        const point = numberingRef.current.position(stored);
        if (point.halt <= 0) return;
        setSaved(point);
        if (!startedRef.current) setPhase((current) => (current === "title" ? "resume" : current));
    }, [storyId]);

    // `?halt=N` (or `?line=N`, resolved through the probe's summaries): replay
    // straight there, once per story (the reader remounts per story id).
    const replayRef = useRef(replayTo);
    replayRef.current = replayTo;
    const summariesRef = useRef(haltSummaries);
    summariesRef.current = haltSummaries;
    useEffect(() => {
        const line = initialLineRef.current;
        const stored = loadProgress().pos[storyId];
        const p = stored ? numberingRef.current.position(stored) : undefined;
        const halt = initialHaltRef.current;
        const target = halt !== undefined ? (stored && p && stored.halt === halt ? p.halt : numberingRef.current.halt(p?.choices ?? {}, halt)) : line !== undefined ? haltForLine(summariesRef.current, line) : undefined;
        if (target === undefined) return;
        replayRef.current(Math.max(0, target), p?.choices ?? {}, p?.reach);
    }, [storyId]);

    useEffect(
        () => () => {
            clearTimer();
            settlePending(false);
        },
        [clearTimer, settlePending],
    );

    // Dev instrument: a browser run reads what the engine did instead of
    // inferring it from the DOM. Removed on unmount so a stale engine cannot
    // answer for the next story.
    useEffect(() => {
        if (!import.meta.env.DEV || typeof window === "undefined") return;
        const w = window as unknown as { __storyEngine?: () => unknown };
        w.__storyEngine = () => ({ storyId, haltIndex: engine.haltIndex, totalHalts: engine.totalHalts, animateRatio: engine.animateRatio, unhandledKinds: { ...engine.unhandledKinds }, unresolvedAssets: [...engine.unresolvedAssets] });
        return () => {
            w.__storyEngine = undefined;
        };
    }, [engine, storyId]);

    return {
        phase,
        halt,
        frame: playback.frames[playback.index] ?? null,
        playing: playback.index < playback.frames.length - 1,
        waitSec: playback.frames.slice(0, -1).reduce((sum, f) => sum + (f.blocking ? f.transitionSec : 0) + f.holdSec, 0),
        haltIndex,
        totalHalts: engine.totalHalts,
        backlog,
        unhandledKinds: engine.unhandledKinds,
        unresolvedAssets: engine.unresolvedAssets,
        revealKey,
        typeEpoch,
        clock,
        start,
        resume,
        restart,
        advance,
        choose,
        back,
        savedHalt: saved?.halt ?? null,
        haltSummaries,
        jumpTo,
        skipToEnd,
    };
}

interface ResumePoint {
    halt: number;
    reach?: number;
    choices: Record<number, string>;
}

/**
 * One probe walk of the script, for the scrubber, the backlog jumps and
 * `?line=`. A decision takes its FIRST option, which is the same default
 * `replayTo` uses when a walk reaches a decision the reader has not answered,
 * so the two agree on every halt ordinal. Exported for the `?line=` test.
 */
export function summarizeHalts(script: StoryScript, nickname: string, videos: boolean | undefined, cutsceneLabel: string): HaltSummary[] {
    const out: HaltSummary[] = [];
    const probe = createEngine(script, { nickname, videos });
    let r = probe.step();
    // `totalHalts` is the ceiling the engine already counts; the guard is a
    // belt on a walk that a malformed predicate could otherwise not end.
    const plain = (text: string) => plainStoryText(renderLine(text, nickname));
    for (let guard = 0; r.halt.kind !== "end" && guard <= probe.totalHalts + 1; guard++) {
        if (r.halt.kind === "line") out.push({ haltIndex: r.haltIndex, kind: "line", speaker: r.halt.speaker, preview: firstWords(plain(loggedText(r.halt)), 60), line: r.line });
        if (r.halt.kind === "video") out.push({ haltIndex: r.haltIndex, kind: "video", preview: cutsceneLabel, line: r.line });
        if (r.halt.kind === "decision") {
            out.push({ haltIndex: r.haltIndex, kind: "decision", preview: firstWords(plain(r.halt.options[0] ?? "")), line: r.line });
            r = probe.step(r.halt.values[0]);
        } else {
            r = probe.step();
        }
    }
    return out;
}
