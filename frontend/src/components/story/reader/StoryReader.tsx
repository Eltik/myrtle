/**
 * THE READER SHELL: the state every surface over the stage reads, nothing that draws.
 *
 * Shared wiring lives here (settings document, audio module, player, skip state machine,
 * chrome idle timer, peek grace). Each rule lives in a pure sibling tested without a DOM:
 * `chrome.ts` (is the chrome up), `skip.ts` (what a skip press does next), `scrub.ts` (where a
 * fraction lands), `settings.ts` (what a stored document means). Drawing is in `ReaderToolbar`,
 * `Scrubber`, `ReaderCards`, `TextBox`, `Stage`, `Cutscene` and `useReaderHotkeys`. The measured
 * history behind those decisions is in `docs/story-reader.md` and the capture notes it links.
 */
import { Link, useNavigate } from "@tanstack/react-router";
import type React from "react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMediaQuery } from "#/hooks/use-media-query";
import { useT } from "#/lib/i18n";
import type { TypedT } from "#/lib/i18n/messages";
import { createStoryAudio, type StoryAudio } from "#/lib/story/audio";
import type { BookGroup } from "#/lib/story/book/book";
import { spellScales } from "#/lib/story/displays";
import type { CameraShake } from "#/lib/story/engine";
import { clamp01 } from "#/lib/story/num";
import { autoPlayDelaySec, type BoxPosition, DEFAULT_SETTINGS, resolveNickname, useStorySettings, type VolumeKey, withVolume } from "#/lib/story/settings";
import { parseStoryText, plainStoryText } from "#/lib/story/text";
import { cn } from "#/lib/utils";
import type { StoryCategory } from "#/types/generated/StoryCategory";
import type { StoryEntry } from "#/types/generated/StoryEntry";
import type { StoryScript } from "#/types/generated/StoryScript";
import type { messages as sharedMessages } from "../shared.messages";
import { BacklogDialog } from "./BacklogDialog";
import { Cutscene, VIDEO_FADE_MS } from "./Cutscene";
import { chromeIdleMs, chromeShown, nextPeek, nextScriptTheater, nextTheater, PEEK_GRACE_MS, peeksOn, revealHandleShown, revealsChrome, SCRIPT_THEATER_OFF, type ScriptTheater, syncScriptTheater, theaterConsumes, toggledAuto, waitHintAfterMs } from "./chrome";
import { loadCustomFont, registerCustomFont } from "./fonts";
import { DARK_FOCUS } from "./glass";
import { EndCard, TitleCard } from "./ReaderCards";
import { FAST_RATIO, ReaderToolbar, ToolbarHandle } from "./ReaderToolbar";
import type { messages } from "./reader.messages";
import { Scrubber } from "./Scrubber";
import { SettingsDialog } from "./SettingsDialog";
import { SkipDialog } from "./SkipDialog";
import { Stage } from "./Stage";
import { spellDocUrl } from "./StageOverlays";
import { nextShownLine, type ShownLine } from "./shownLine";
import { nextSkip, SKIP_CLOSED, type SkipEvent, type SkipState, skipAvailable, skipNodeLine } from "./skip";
import { useSpeakerTint } from "./speaker";
import { SpellPreload, SpellPreloadContext } from "./spellPreload";
import { TextBox } from "./TextBox";
import { useReaderHotkeys } from "./useReaderHotkeys";
import { useStoryPlayer } from "./useStoryPlayer";
import "./reader.css";

// Only mounted once opened, so the PDF and EPUB exporters stay out of the reader chunk.
const ExportSheet = lazy(() => import("../export/ExportSheet").then((m) => ({ default: m.ExportSheet })));

export interface IStoryReaderProps {
    script: StoryScript;
    entry: StoryEntry | null;
    groupName: string;
    /** The chapter the Export sheet draws its scopes from; null hides Export. */
    exportGroup?: BookGroup | null;
    category: StoryCategory;
    /** Neighbours within the same group, for the end card. */
    previous: StoryEntry | null;
    next: StoryEntry | null;
    initialHalt?: number;
    /** `?line=N`: open at the first halt at or past script line N. */
    initialLine?: number;
}

/** A stable empty slot map, so a frameless render does not hand the tint hook a new object every time. */
const EMPTY_SLOTS = {};

export function StoryReader({ script, entry, groupName, exportGroup = null, category, previous, next, initialHalt, initialLine }: IStoryReaderProps): React.ReactElement {
    const t: TypedT<typeof messages> = useT("story");
    const tc: TypedT<typeof sharedMessages> = useT("story");
    const [settings, setSettings] = useStorySettings();
    const navigate = useNavigate();
    // An empty name field is "Doctor", resolved HERE rather than in storage, so
    // clearing it with the settings dialog open reads back on the next line.
    const nickname = resolveNickname(settings.nickname);
    // The chapter's neighbours in index order, already resolved by the route
    // for the end card. `[` and `]` and the two toolbar arrows are the same
    // navigation, so they read the same two entries and are dead at the ends.
    const goNeighbour = useCallback(
        (to: StoryEntry | null) => {
            if (to) void navigate({ to: "/stories/$storyId", params: { storyId: to.id } });
        },
        [navigate],
    );
    const audioRef = useRef<StoryAudio | null>(null);
    if (audioRef.current === null) audioRef.current = createStoryAudio();
    const audio = audioRef.current;

    // A shake carries its own parameters and never blocks, so it rides beside
    // the frame timeline rather than inside it; the sequence restarts it.
    const [shake, setShake] = useState<{ seq: number; params: CameraShake } | null>(null);
    const onShake = useCallback((params: CameraShake) => setShake((s) => ({ seq: (s?.seq ?? 0) + 1, params })), []);
    // SKIP: the synopsis sheet, and a jump to the end on confirm (`skip.ts`).
    const [skip, setSkip] = useState<SkipState>(SKIP_CLOSED);
    const animateRatio = settings.animateRatio;
    // Cutscenes are on unless the setting says otherwise; the check is against
    // an explicit `false`, so a missing stored value is never off.
    const videosOn = settings.playVideos !== false;
    const cutsceneLabel = t("reader.cutscene.label");
    const [autoPlay, setAutoPlay] = useState(false);
    const autoRef = useRef(autoPlay);
    autoRef.current = autoPlay;
    const scriptTheaterRef = useRef<ScriptTheater>(SCRIPT_THEATER_OFF);
    const [autoLocked, setAutoLocked] = useState(false);
    const onScriptTheater = useCallback((on: boolean, replay: boolean) => {
        const next = replay ? syncScriptTheater(scriptTheaterRef.current, on, autoRef.current) : nextScriptTheater(scriptTheaterRef.current, on, autoRef.current);
        scriptTheaterRef.current = next.state;
        autoRef.current = next.auto;
        setAutoPlay(next.auto);
        setAutoLocked(next.state.inside);
    }, []);
    const onAutoToggle = useCallback(() => setAutoPlay((v) => toggledAuto(scriptTheaterRef.current, v)), []);
    const spellPreload = useMemo(() => new SpellPreload(script.assets, spellDocUrl, spellScales(script.commands)), [script.assets, script.commands]);
    useEffect(() => {
        spellPreload.retain();
        return () => spellPreload.release();
    }, [spellPreload]);
    const player = useStoryPlayer({ script, storyId: script.id, nickname, audio, initialHalt, initialLine, animateRatio, videos: videosOn, cutsceneLabel, onShake, onTheater: onScriptTheater });
    const { phase, halt, frame, playing, haltIndex, totalHalts, backlog, revealKey, typeEpoch, advance, choose, back, start, resume, restart, savedHalt, haltSummaries, jumpTo, skipToEnd } = player;
    // One place every skip event goes through, so the button, `S` and the
    // sheet's two answers cannot disagree about what a press means.
    const onSkipEvent = useCallback(
        (e: SkipEvent) => {
            const { state, toEnd } = nextSkip(skip, e, phase);
            setSkip(state);
            if (toEnd) {
                audio.arm();
                skipToEnd();
            }
        },
        [audio, phase, skip, skipToEnd],
    );
    // The box is the SCENE's, not the halt's: a bare `[dialog]` hides it and
    // the next line shows it again, so while a step's frames play out the box
    // follows `dialogVisible` and only the halt's own frame brings it back.
    const boxVisible = frame?.state.dialogVisible ?? true;
    // What the box PRINTS lags the halt through a hide-and-cut (`shownLine.ts`):
    // the old line stays in the fading box and the new plate waits for the box
    // to return. A ref written during render, because a state-and-effect pair
    // would paint the flash for one frame first; the rule is idempotent, so a
    // strict-mode double render lands on the same line.
    const shownRef = useRef<ShownLine | null>(null);
    // Only a BOX line waits for the box. A sticker or subtitle line is drawn on
    // its own surface and the box stays hidden for it, so holding the old line
    // there held it forever: the reveal never completed and the reader could
    // not advance, go back or auto-play past a fullscreen line (15-4, 2026-09-27).
    const shown = halt?.kind === "line" ? nextShownLine(shownRef.current, halt, revealKey, boxVisible || halt.surface !== "box") : null;
    shownRef.current = shown;
    // The speaker's ink, read off the LIT sprite in the frame the stage is
    // showing. It is undefined unless the reader asked for it, so the default
    // reader never samples an image and the plate keeps its hashed hue.
    const speakerTint = useSpeakerTint({ speaker: shown?.speaker, slots: frame?.state.slots ?? EMPTY_SLOTS, settings, storyId: script.id });

    // Theater mode: the client's eye button. The text box, both pills and the
    // scrubber go; the scene stays; any tap or key hands them back.
    const [theater, setTheater] = useState(false);
    const [logOpen, setLogOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [exportOpen, setExportOpen] = useState(false);
    // The mute button's volume popover. It counts as a dialog: its sliders take
    // the arrow keys, which would otherwise turn the page under them.
    const [volumeOpen, setVolumeOpen] = useState(false);
    // Stable across a step, so the memoised volume control (a base-ui popover
    // that is dear to render) only re-renders when a volume or the mute
    // changes. Measured: rendering it on every halt made the reader test
    // steps 3x slower (0.9 s -> 4.6 s for the Doctor's-name walk).
    const onMute = useCallback(() => setSettings({ ...settings, muted: !settings.muted }), [settings, setSettings]);
    const onVolume = useCallback(
        (key: VolumeKey, v: number | readonly number[]) => {
            const nextSettings = withVolume(settings, key, v);
            if (nextSettings !== settings) setSettings(nextSettings);
        },
        [settings, setSettings],
    );
    const [fullscreen, setFullscreen] = useState(false);
    // The uploaded face is registered per MOUNT: a `FontFace` does not survive
    // a reload, so the bytes come back out of IndexedDB every time. Until it
    // resolves the box keeps the preset family, so a slow read never blanks a line.
    const [customFontLoaded, setCustomFontLoaded] = useState(false);
    // The idle wait with no pointer MOVEMENT. The ref mirrors the state so
    // a mousemove that changes nothing does not re-render the whole reader.
    const [idle, setIdle] = useState(false);
    const idleRef = useRef(false);
    const idleTimer = useRef(0);
    const [pointerOverChrome, setPointerOverChrome] = useState(false);
    // The handle is its own input: it PEEKS at a collapsed toolbar, which the
    // pills themselves must not do, or the chevron would have no visible effect
    // until the pointer left it. The peek is held over the UNION of the handle
    // and the pills it reveals, with `PEEK_GRACE_MS` of grace over the stage
    // between them, so reaching for a revealed pill does not drop the bar;
    // `chrome.ts` carries the measurement and the rule.
    const [pointerOverHandle, setPointerOverHandle] = useState(false);
    const peekTimer = useRef(0);
    const holdPeek = useCallback(() => {
        window.clearTimeout(peekTimer.current);
        setPointerOverHandle(nextPeek("enter"));
    }, []);
    const releasePeek = useCallback(() => {
        window.clearTimeout(peekTimer.current);
        peekTimer.current = window.setTimeout(() => setPointerOverHandle(nextPeek("expire")), PEEK_GRACE_MS);
    }, []);
    /** The handle's own enter and leave: a peek for a mouse, nothing for a touch (`peeksOn`). */
    const onHandleEnter = useCallback(
        (e: React.PointerEvent) => {
            if (peeksOn(e.pointerType)) holdPeek();
        },
        [holdPeek],
    );
    const onHandleLeave = useCallback(
        (e: React.PointerEvent) => {
            if (peeksOn(e.pointerType)) releasePeek();
        },
        [releasePeek],
    );
    const endPeek = useCallback(() => {
        window.clearTimeout(peekTimer.current);
        setPointerOverHandle(nextPeek("open"));
    }, []);
    useEffect(() => () => window.clearTimeout(peekTimer.current), []);
    const toolbarRef = useRef<HTMLDivElement>(null);
    // The reveal is tracked by the KEY of the line that finished, never a boolean:
    // a boolean has to be reset when the line changes, and that reset races the
    // child's notification in either order. Comparing keys cannot race.
    const [revealDoneKey, setRevealDoneKey] = useState(-1);
    // A viewport under 500 px tall is a phone in landscape: the reader covers the
    // site header instead of subtracting it, so the stage gets the whole viewport.
    const shortViewport = useMediaQuery("(max-height: 500px)");
    const revealDone = revealDoneKey === revealKey;
    const [completeSignal, setCompleteSignal] = useState(0);
    const rootRef = useRef<HTMLDivElement>(null);
    const dialogOpen = logOpen || settingsOpen || skip.open || volumeOpen || exportOpen;
    // Under 1024 px the pills are icon-only and every label is a tooltip.
    const compact = useMediaQuery("(max-width: 1023px)");

    // The chrome's auto-hide. `wake` restarts the idle wait and is called ONLY
    // by the inputs `revealsChrome` admits: reading is not one of them, so a
    // Space that turns the page leaves a faded bar faded. The DECISION is
    // `chromeShown`, which is pure and tested.
    const idleMs = chromeIdleMs(settings.toolbarIdleSec);
    const wake = useCallback(() => {
        if (idleRef.current) {
            idleRef.current = false;
            setIdle(false);
        }
        window.clearTimeout(idleTimer.current);
        idleTimer.current = window.setTimeout(() => {
            idleRef.current = true;
            setIdle(true);
        }, idleMs);
    }, [idleMs]);
    useEffect(() => {
        wake();
        return () => window.clearTimeout(idleTimer.current);
    }, [wake]);
    /** A pointer DOWN wakes the chrome only inside the top band, which is how a phone reveals it. */
    const onReaderPointerDown = useCallback(
        (e: React.PointerEvent<HTMLDivElement>) => {
            if (revealsChrome("pointerdown", e.clientY - e.currentTarget.getBoundingClientRect().top)) wake();
        },
        [wake],
    );
    const chromeOn = chromeShown({ theater, collapsed: settings.toolbarHidden, alwaysShow: !settings.autoHideToolbar, dialogOpen, pointerOverChrome, pointerOverHandle, phase, idle });
    const handleOn = revealHandleShown({ theater, collapsed: settings.toolbarHidden });
    /** `T` and the chevron: the one control that hides ONLY the toolbar, and it is remembered. */
    const toggleToolbar = useCallback(() => {
        wake();
        setSettings({ ...settings, toolbarHidden: !settings.toolbarHidden });
    }, [settings, setSettings, wake]);

    // Settings volumes reach the audio channels; everything stops on unmount and on route change.
    useEffect(() => {
        audio.setMasterMusic(settings.musicVolume);
        audio.setMasterSfx(settings.sfxVolume);
        audio.setMuted(settings.muted);
    }, [audio, settings.musicVolume, settings.sfxVolume, settings.muted]);
    useEffect(() => () => audio.dispose(), [audio]);

    // The BGM is held at silence for the length of a cutscene, because the
    // clip carries its own soundtrack and the two played over each other. It
    // is a DUCK and not a mute: the viewer's own mute stays where they left it,
    // and the bus comes back up when the halt changes or the reader unmounts.
    const cutscene = halt?.kind === "video" ? halt : null;
    useEffect(() => {
        if (!cutscene) return;
        audio.setMusicDucked(true);
        return () => audio.setMusicDucked(false);
    }, [audio, cutscene]);
    const [fadingCutscene, setFadingCutscene] = useState<typeof cutscene>(null);
    useEffect(() => {
        if (!fadingCutscene) return;
        const id = window.setTimeout(() => setFadingCutscene(null), VIDEO_FADE_MS);
        return () => window.clearTimeout(id);
    }, [fadingCutscene]);
    const onCutsceneEnded = useCallback(() => {
        setFadingCutscene(cutscene);
        advance();
    }, [advance, cutscene]);
    const shownCutscene = cutscene ?? fadingCutscene;

    useEffect(() => {
        if (settings.font !== "custom") {
            setCustomFontLoaded(false);
            return;
        }
        let live = true;
        void loadCustomFont().then(async (stored) => {
            const ok = stored ? await registerCustomFont(stored.data) : false;
            if (live) setCustomFontLoaded(ok);
        });
        return () => {
            live = false;
        };
    }, [settings.font]);

    const overlayHalt = halt?.kind === "line" && halt.surface !== "box";
    const overlayHaltRef = useRef(overlayHalt);
    overlayHaltRef.current = overlayHalt;
    const onRevealDone = useCallback((key: number) => {
        if (!overlayHaltRef.current) setRevealDoneKey(key);
    }, []);
    const onOverlayRevealDone = useCallback((key: number) => {
        if (overlayHaltRef.current) setRevealDoneKey(key);
    }, []);

    const [waitHint, setWaitHint] = useState(false);
    const hintAfter = playing && phase === "reading" ? waitHintAfterMs(player.waitSec) : null;
    // biome-ignore lint/correctness/useExhaustiveDependencies: each step (`revealKey`) starts its own clock.
    useEffect(() => {
        setWaitHint(false);
        if (hintAfter === null) return;
        const id = window.setTimeout(() => setWaitHint(true), hintAfter);
        return () => window.clearTimeout(id);
    }, [hintAfter, revealKey]);

    // Click on the stage: arm audio, then either skip the timeline, finish the reveal, or advance.
    // Clicks inside reader UI (toolbar, cards, options) carry `data-story-ui` and never advance.
    const onStageClick = useCallback(
        (e?: React.MouseEvent) => {
            if (e && e.target instanceof Element && e.target.closest("[data-story-ui]")) return;
            // Theater mode: a tap gives the UI back and does nothing else. The
            // rule is `theaterConsumes`, so the "does nothing else" is tested.
            if (theaterConsumes(theater, "activity")) {
                setTheater(false);
                return;
            }
            // Script theater mode: `OnClickPress` returns before anything; auto carries the story, and only a key or the clip's Skip passes a cutscene.
            if (scriptTheaterRef.current.inside && phase === "reading" && (e !== undefined || halt?.kind !== "video")) return;
            // `btn_click` is the only AVGButton; its `onClickAction` is `OnClickPress` (OnInit), which turns auto-play off on every tap outside theater mode.
            if (autoRef.current && !scriptTheaterRef.current.inside) {
                autoRef.current = false;
                setAutoPlay(false);
            }
            audio.arm();
            if (phase === "title") return start();
            if (phase === "resume") return resume();
            if (phase === "end") return;
            if (halt?.kind === "decision") return;
            if (playing) return advance();
            // A cutscene has no line to reveal, so the reveal gate below would
            // swallow every advance key for as long as the clip is on screen.
            if (halt?.kind === "video") return advance();
            if (!revealDone) {
                setCompleteSignal((n) => n + 1);
                return;
            }
            advance();
        },
        [advance, audio, halt, phase, playing, resume, revealDone, start, theater],
    );

    useEffect(() => {
        if (!autoPlay || phase !== "reading" || !revealDone || playing || halt?.kind !== "line" || halt.autoNever) return;
        // `RaiseAutoClick(messageLength)`: the typewriter's message is the translated text with its tags (`BeginText`).
        const chars = (halt.stickerWhole ?? halt.text).length;
        // Entering theater mode sets `AVGBtnAutoMode` 0, the normal speed (`_SetTheaterModeStatus`).
        const pace = scriptTheaterRef.current.inside ? { ...settings, minLineSec: DEFAULT_SETTINGS.minLineSec, autoPace: DEFAULT_SETTINGS.autoPace } : settings;
        const sec = halt.autoSec === undefined ? autoPlayDelaySec(chars, pace) : halt.autoSec > 0 ? halt.autoSec : autoPlayDelaySec(0, pace);
        const id = window.setTimeout(() => advance(), sec * 1000);
        return () => window.clearTimeout(id);
    }, [advance, autoPlay, halt, phase, playing, revealDone, settings]);

    useReaderHotkeys({
        dialogOpen,
        theater,
        onAdvance: onStageClick,
        onBack: back,
        onAutoPlay: onAutoToggle,
        onLog: () => setLogOpen(true),
        onTheaterToggle: () => setTheater((v) => nextTheater(v, "toggle")),
        onTheaterRestore: () => setTheater(false),
        onSkip: () => onSkipEvent("press"),
        onMute: () => setSettings({ ...settings, muted: !settings.muted }),
        onToggleToolbar: toggleToolbar,
        onFullscreen: () => toggleFullscreen(),
        onPrevious: () => goNeighbour(previous),
        onNext: () => goNeighbour(next),
        onPick:
            phase === "reading" && halt?.kind === "decision"
                ? (index: number) => {
                      const value = halt.values[index];
                      if (value === undefined || index >= halt.options.length) return;
                      audio.arm();
                      choose(value);
                  }
                : undefined,
    });

    const toggleFullscreen = () => {
        const el = rootRef.current;
        if (!el) return;
        if (document.fullscreenElement) void document.exitFullscreen();
        else void el.requestFullscreen?.();
    };
    useEffect(() => {
        const onChange = () => setFullscreen(document.fullscreenElement === rootRef.current && rootRef.current !== null);
        document.addEventListener("fullscreenchange", onChange);
        return () => document.removeEventListener("fullscreenchange", onChange);
    }, []);

    const onContextMenu = (e: React.MouseEvent) => {
        e.preventDefault();
        setTheater((v) => nextTheater(v, "toggle"));
    };

    const progress = totalHalts > 0 ? clamp01((haltIndex + 1) / totalHalts) : 0;
    const title = entry?.name ?? script.name;
    const cardMeta = useMemo(() => [groupName, entry?.code, entry?.avgTag].filter((s): s is string => Boolean(s)).join(" · "), [groupName, entry]);

    return (
        // `--story-avail` is the height the stage may fill: the viewport minus the
        // site header (`reader.css` follows the header's own 3.5rem/4rem breakpoint),
        // or the whole viewport in fullscreen and on a short viewport. The STAGE is
        // that tall and the FULL viewport width, always; the CANVAS inside it is the
        // largest 16:9 box, centred, which is what `fit_mode="BLACK_MASK"` makes
        // (`docs/story-reader-captures.md`, 0). The region outside that box is our
        // named trade, extended background by default and the client's black under
        // the "Letterbox like the game" setting.
        <div
            ref={rootRef}
            data-story-reader
            data-story-immersive={fullscreen || shortViewport ? "true" : "false"}
            className="relative flex h-[var(--story-avail)] w-full flex-col justify-center overflow-hidden bg-black text-white"
            // Any pointer movement anywhere in the reader, and any tap, wakes
            // the chrome. `onPointerDown` is what covers touch, where there is
            // no move before the tap. It sits on the ROOT and not on the stage
            // so a move that starts over the toolbar or a card counts too.
            onPointerMove={wake}
            onPointerDown={onReaderPointerDown}
        >
            {/* The halt ordinal, for tests and for the browser verification to read. */}
            <span hidden data-testid="story-halt" data-story-halt={haltIndex}>
                {haltIndex}
            </span>

            <div className="relative w-full">
                <SpellPreloadContext.Provider value={spellPreload}>
                    <Stage
                        frame={frame}
                        shake={shake}
                        fill={settings.letterbox ? "mask" : "extend"}
                        sceneEffects={settings.sceneEffects}
                        cps={settings.cps}
                        revealKey={revealKey}
                        typeEpoch={typeEpoch}
                        clock={player.clock}
                        completeSignal={completeSignal}
                        onRevealDone={onOverlayRevealDone}
                        onClick={onStageClick}
                        onContextMenu={onContextMenu}
                        label={t("reader.stage.label")}
                        className="h-[var(--story-avail)]"
                    >
                        {settings.progressBar ? (
                            <Scrubber
                                shown={chromeOn}
                                summaries={haltSummaries}
                                totalHalts={totalHalts}
                                progress={progress}
                                barRect={() => toolbarRef.current?.getBoundingClientRect()}
                                onPointerEnter={() => setPointerOverChrome(true)}
                                onPointerLeave={() => setPointerOverChrome(false)}
                                onJump={(target) => {
                                    audio.arm();
                                    jumpTo(target);
                                }}
                            />
                        ) : null}

                        <ReaderToolbar
                            compact={compact}
                            shown={chromeOn}
                            barRef={toolbarRef}
                            onPointerEnter={(e) => {
                                setPointerOverChrome(true);
                                if (settings.toolbarHidden) onHandleEnter(e);
                            }}
                            onPointerLeave={(e) => {
                                setPointerOverChrome(false);
                                onHandleLeave(e);
                            }}
                            backLink={<Link to="/stories" />}
                            hasPrevious={Boolean(previous)}
                            hasNext={Boolean(next)}
                            onPrevious={() => goNeighbour(previous)}
                            onNext={() => goNeighbour(next)}
                            onSettings={() => setSettingsOpen(true)}
                            onLog={() => setLogOpen(true)}
                            onExport={exportGroup ? () => setExportOpen(true) : undefined}
                            theater={theater}
                            onTheater={() => setTheater((v) => nextTheater(v, "toggle"))}
                            onHideToolbar={toggleToolbar}
                            autoPlay={autoPlay}
                            autoDisabled={autoLocked}
                            onAutoPlay={onAutoToggle}
                            animateRatio={settings.animateRatio}
                            onSpeed={() => setSettings({ ...settings, animateRatio: settings.animateRatio === FAST_RATIO ? 1 : FAST_RATIO })}
                            skipping={skip.open}
                            skipDisabled={!skipAvailable(phase)}
                            onSkip={() => onSkipEvent("press")}
                            fullscreen={fullscreen}
                            onFullscreen={toggleFullscreen}
                            muted={settings.muted}
                            onMute={onMute}
                            musicVolume={settings.musicVolume}
                            sfxVolume={settings.sfxVolume}
                            onVolume={onVolume}
                            volumeOpen={volumeOpen}
                            onVolumeOpenChange={setVolumeOpen}
                        />

                        {handleOn ? (
                            <ToolbarHandle
                                onPointerEnter={onHandleEnter}
                                onPointerLeave={onHandleLeave}
                                onClick={() => {
                                    endPeek();
                                    setSettings({ ...settings, toolbarHidden: false });
                                }}
                            />
                        ) : null}

                        {phase === "reading" && halt?.kind === "line" && shown ? (
                            <TextBox
                                speaker={shown.speaker}
                                text={shown.text}
                                isNarration={shown.isNarration}
                                revealKey={shown.revealKey}
                                armed={!playing}
                                settings={settings}
                                onRevealDone={onRevealDone}
                                completeSignal={completeSignal}
                                continueLabel={t("reader.line.continue")}
                                hidden={theater || halt.surface !== "box" || (!player.clock && !boxVisible)}
                                clockedFade={player.clock !== null}
                                dialogHidden={!boxVisible}
                                customFontLoaded={customFontLoaded}
                                speakerTint={speakerTint}
                                onPositionChange={(p: BoxPosition) => setSettings({ ...settings, boxX: p.x, boxY: p.y })}
                                dragLabel={t("reader.box.drag")}
                                typedFrom={shown.typedFrom}
                                charDelay={shown.charDelay}
                                multiline={shown.typedFrom !== undefined}
                            />
                        ) : null}

                        {phase === "reading" && halt?.kind === "decision" ? (
                            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 overflow-y-auto bg-black/35 px-4 py-6 sm:gap-2 sm:px-[10%]" data-story-ui>
                                {halt.options.map((opt, i) => (
                                    <button
                                        key={halt.values[i] ?? opt}
                                        type="button"
                                        data-story-option
                                        aria-keyshortcuts={i < 9 ? String(i + 1) : undefined}
                                        onClick={() => {
                                            audio.arm();
                                            choose(halt.values[i] ?? opt);
                                        }}
                                        className={cn("relative min-h-11 w-full max-w-xl rounded-lg border border-white/25 bg-black/70 px-11 py-3 text-center text-white/95 backdrop-blur-md transition-colors hover:border-white/60 hover:bg-white/10", DARK_FOCUS, "focus-visible:ring-2")}
                                        style={{ fontSize: `${settings.textSize / 100}rem` }}
                                    >
                                        {i < 9 ? (
                                            <span aria-hidden="true" data-story-option-key className="absolute start-3 top-1/2 -translate-y-1/2 rounded border border-white/25 px-1.5 font-mono text-[0.7em] text-white/60">
                                                {i + 1}
                                            </span>
                                        ) : null}
                                        {plainStoryText(parseStoryText(opt))}
                                    </button>
                                ))}
                            </div>
                        ) : null}

                        {waitHint && playing && !theater ? (
                            <p data-story-wait-hint className="story-bounce pointer-events-none absolute inset-x-0 bottom-[8%] z-10 text-center text-sm text-white/55 [text-shadow:0_1px_2px_rgba(0,0,0,.9)]">
                                {t("reader.wait.hint")}
                            </p>
                        ) : null}

                        {phase === "title" || phase === "resume" ? (
                            <TitleCard
                                meta={cardMeta}
                                title={title}
                                category={tc(`category.${category}`)}
                                savedHalt={phase === "resume" ? savedHalt : null}
                                totalHalts={totalHalts}
                                onResume={() => {
                                    audio.arm();
                                    resume();
                                }}
                                onStart={() => {
                                    audio.arm();
                                    start();
                                }}
                            />
                        ) : null}

                        {/* The clip's own volume control writes BACK: the reader's
                        Music slider and the player's are the same level, so a
                        viewer who turns a cutscene down finds the soundtrack
                        turned down after it. `simple` has no control to write
                        with, which is why the callback rides the same setting
                        that chose the layer. */}
                        {shownCutscene ? (
                            <Cutscene
                                key={shownCutscene.res}
                                sources={shownCutscene.sources}
                                label={cutsceneLabel}
                                skipLabel={t("reader.cutscene.skip")}
                                playLabel={t("reader.cutscene.play")}
                                onSkip={advance}
                                onEnded={onCutsceneEnded}
                                leaving={!cutscene}
                                fadeOutDelay={Math.max(0, Number(shownCutscene.args.fadeoutdelay ?? 0) || 0)}
                                volume={settings.musicVolume}
                                muted={settings.muted}
                                player={settings.cutscenePlayer}
                                onVolumeChange={(musicVolume, isMuted) => setSettings({ ...settings, musicVolume, muted: isMuted })}
                            />
                        ) : null}

                        {phase === "end" ? <EndCard title={title} previous={previous} next={next} onRestart={restart} /> : null}
                    </Stage>
                </SpellPreloadContext.Provider>
            </div>

            <BacklogDialog
                open={logOpen}
                onOpenChange={setLogOpen}
                entries={backlog}
                title={title}
                currentHaltIndex={haltIndex}
                onJump={(target) => {
                    audio.arm();
                    jumpTo(target);
                    setLogOpen(false);
                }}
            />
            <SettingsDialog
                open={settingsOpen}
                onOpenChange={setSettingsOpen}
                settings={settings}
                onChange={setSettings}
                onExport={
                    exportGroup
                        ? () => {
                              setSettingsOpen(false);
                              setExportOpen(true);
                          }
                        : undefined
                }
            />
            {exportGroup && exportOpen ? (
                <Suspense fallback={null}>
                    <ExportSheet open={exportOpen} onOpenChange={setExportOpen} group={exportGroup} storyId={script.id} />
                </Suspense>
            ) : null}
            <SkipDialog open={skip.open} onCancel={() => onSkipEvent("cancel")} onConfirm={() => onSkipEvent("confirm")} title={title} node={skipNodeLine(entry, groupName)} synopsis={script.synopsis} />
        </div>
    );
}
