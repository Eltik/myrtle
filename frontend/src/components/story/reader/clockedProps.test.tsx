/**
 * Every timed property through the real reader under fake timers: a tap to the next halt, the wait skip and a landing,
 * sampling what the browser would DRAW. jsdom runs no CSS, so `Drawn` plays the reader's inline styles the way a browser
 * does: a transition starts from the drawn value with the duration set when the value changes, and a fade keyframe runs
 * from its mount on its live duration. Timing functions are taken as linear; the assertions only bound or end values.
 * The layers the WebGL scene target draws are read off its graph: the alpha byte each leaf is drawn with, now.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { Profiler } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "#/lib/i18n/context";
import type { StoryScript } from "#/types/generated/StoryScript";
import { StoryReader } from "./StoryReader";
import { apply, type DrawnLeaf, sceneOf } from "./sceneGraph";
import { type ClockWriters, useStageClock } from "./useStageClock";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ children }: { children?: React.ReactNode }) => <a href="/stories">{children}</a>,
    useNavigate: () => () => undefined,
}));

type KvClock = (now: number) => { clip: number | null; t: number; epoch?: unknown; held?: boolean };
const kvProbe: Record<string, KvClock> = {};
vi.mock("./uiPrefabView", () => ({
    UiPrefabView: class {
        doc = { entries: [0], clips: [{ length: 1 }] };
        constructor(private at: { key: string }) {}
        load() {
            return Promise.resolve(true);
        }
        setClock(c: KvClock) {
            kvProbe[this.at.key.split(":").at(-1) ?? ""] = c;
        }
        destroy() {}
    },
}));

vi.mock("#/lib/story/audio", () => ({
    createStoryAudio: () => ({
        arm: () => false,
        armed: false,
        playMusic: () => undefined,
        stopMusic: () => undefined,
        setCueVolume: () => undefined,
        playSound: () => undefined,
        stopSounds: () => undefined,
        setSfxCueVolume: () => undefined,
        resetSfxLevels: () => undefined,
        snapshot: () => undefined,
        noteHalt: () => undefined,
        setMasterMusic: () => undefined,
        setMasterSfx: () => undefined,
        setMuted: () => undefined,
        setMusicDucked: () => undefined,
        dispose: () => undefined,
        lastFallback: false,
    }),
}));

type Cmd = { kind: string; args?: Record<string, string>; text?: string };
const ASSETS: Partial<StoryScript["assets"]> = { images: { cg: "/cg.png", cg2: "/cg2.png" }, backgrounds: { bg: "/bg.png" }, characters: { a: { bodyUrl: "/a.png", faceUrl: null } as never, "a#2": { bodyUrl: "/a2.png", faceUrl: null } as never, b: { bodyUrl: "/b.png", faceUrl: null } as never } };

function tiny(commands: Cmd[]): StoryScript {
    return { id: "tiny", name: "tiny", groupId: "g", wordCount: 0, commands: commands.map((c, i) => ({ kind: c.kind, args: c.args ?? {}, text: c.text, line: i + 1 })), assets: { backgrounds: {}, images: {}, characters: {}, music: {}, sounds: {}, avatars: {}, imageSizes: {}, videos: {}, ...ASSETS } };
}

type Prop = "opacity" | "width" | "height";
const PROPS: Prop[] = ["opacity", "width", "height"];

interface Transition {
    target?: number;
    tr?: { from: number; to: number; start: number; dur: number; delay: number };
}

interface Track {
    props: Partial<Record<Prop, Transition>>;
    anim?: { name: string; start: number };
}

function timingOf(el: HTMLElement, which: "duration" | "delay", prop: string): number {
    const short = new RegExp(`(?:^|, )${prop} ([\\d.]+)s .*? ([\\d.]+)s(?:,|$)`).exec(el.style.transition);
    if (short) return Number(which === "delay" ? short[2] : short[1]);
    const list = which === "delay" ? el.style.transitionDelay : el.style.transitionDuration;
    const props = /transition-\[([^\]]+)\]/.exec(el.className)?.[1]?.split(",") ?? (/\btransition-opacity\b/.test(el.className) ? ["opacity"] : []);
    const at = props.indexOf(prop);
    if (at < 0) return 0;
    const parts = list.split(",").map((s) => Number.parseFloat(s) || 0);
    return parts.length === 0 ? 0 : parts[at % parts.length];
}

const styleValue = (el: HTMLElement, prop: Prop): number => {
    const raw = el.style[prop];
    if (raw === "") return prop === "opacity" ? 1 : Number.NaN;
    return raw.endsWith("%") ? Number.parseFloat(raw) / 100 : Number(raw);
};

function played(t: Transition | undefined, now: number): number {
    const tr = t?.tr;
    if (!tr) return t?.target ?? 1;
    const u = (now - tr.start - tr.delay * 1000) / (tr.dur * 1000);
    return u <= 0 ? tr.from : u >= 1 ? tr.to : tr.from + (tr.to - tr.from) * u;
}

const domChanges = new MutationObserver(() => {});

class Drawn {
    private tracks = new Map<Element, Track>();
    private fresh = true;

    sample(now: number): void {
        if (!domChanges.takeRecords().length && !this.fresh) return;
        this.fresh = false;
        for (const el of document.querySelectorAll<HTMLElement>("[data-story-stage] *")) {
            const t = this.tracks.get(el) ?? { props: {} };
            const name = el.style.animationName;
            if (name === "story-fade-in" || name === "story-fade-out") {
                if (t.anim?.name !== name) t.anim = { name, start: now };
            } else t.anim = undefined;
            for (const prop of PROPS) {
                const p = t.props[prop] ?? {};
                const target = styleValue(el, prop);
                if (p.target !== undefined && target !== p.target && !Number.isNaN(target)) {
                    const from = played(p, now);
                    const dur = timingOf(el, "duration", prop);
                    const delay = timingOf(el, "delay", prop);
                    p.tr = dur > 0 ? { from, to: target, start: now, dur, delay } : undefined;
                }
                p.target = target;
                t.props[prop] = p;
            }
            this.tracks.set(el, t);
        }
    }

    /** A size a browser draws for `el` now, as a fraction. */
    size(el: Element | null, prop: "width" | "height", now: number): number {
        return el ? played(this.tracks.get(el)?.props[prop], now) : Number.NaN;
    }

    /** The opacity a browser composites for `el`: its own and every ancestor's inside the stage. */
    opacity(el: Element | null, now: number): number {
        if (!el) return 0;
        let v = 1;
        for (let n: Element | null = el; n && (n as HTMLElement).dataset?.storyStage === undefined; n = n.parentElement) {
            const t = this.tracks.get(n);
            if (!t) continue;
            v *= played(t.props.opacity, now);
            if (t.anim) {
                const dur = Number.parseFloat((n as HTMLElement).style.animationDuration) || 0;
                const u = dur > 0 ? Math.min(1, Math.max(0, (now - t.anim.start) / (dur * 1000))) : 1;
                v *= t.anim.name === "story-fade-in" ? u : 1 - u;
            }
        }
        return v;
    }
}

let drawn: Drawn;

function advance(ms: number) {
    for (let left = ms; left > 0; left -= 16) {
        act(() => {
            vi.advanceTimersByTime(Math.min(16, left));
        });
        drawn.sample(Date.now());
    }
}

function press(key = " ") {
    act(() => {
        fireEvent.keyDown(window, { key });
    });
    drawn.sample(Date.now());
}

function read(commands: Cmd[]) {
    render(
        <I18nProvider locale="en" available={[]} messages={{}}>
            <StoryReader script={tiny(commands)} entry={null} groupName="Prologue" category="main" previous={null} next={null} />
        </I18nProvider>,
    );
    drawn.sample(Date.now());
    press();
    advance(48);
    press();
    advance(48);
}

/** Past the opening line onto the step under test, then into it by `ms`. */
function enter(ms: number) {
    press();
    advance(ms);
}

const leaves = (): DrawnLeaf[] => sceneOf(document.querySelector("[data-story-canvas]"))?.snapshot(Date.now()) ?? [];
const plates = (kind: "image" | "background") => leaves().filter((l) => l.tags.layer === kind);
const plateOf = (kind: "image" | "background", src: string) => plates(kind).find((p) => p.url.endsWith(src)) ?? null;
const shown = (kind: "image" | "background", src: string) => (plateOf(kind, src)?.byte ?? 0) / 255;
/** Bodies of one sprite drawn over each other: the most opaque is what shows. */
const sprite = (src: string) =>
    Math.max(
        0,
        ...leaves()
            .filter((l) => l.tags.slot !== undefined && l.url.endsWith(src))
            .map((l) => l.byte / 255),
    );
const cgLeaves = () => leaves().filter((l) => l.tags.cgitem !== undefined);
/** The shown item's photo, its texture's size noted first so the photo stands on its paper. */
const itemPhoto = (): DrawnLeaf | undefined => {
    const find = () => leaves().find((l) => l.key === "item:photo");
    const waiting = find();
    if (waiting?.pending) sceneOf(document.querySelector("[data-story-canvas]"))?.noteSize(waiting.url, 64, 64);
    return find();
};
const cutLeaves = () => leaves().filter((l) => l.tags.cutin !== undefined);

const curtainEl = (direction: number) => document.querySelector(`[data-story-curtain-direction="${direction}"]`);
const fill = (direction: number) => drawn.size(curtainEl(direction), "width", Date.now());

const reduce = () => vi.stubGlobal("matchMedia", (q: string) => ({ matches: q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));

beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers();
    vi.spyOn(performance, "now").mockImplementation(() => Date.now());
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => window.setTimeout(() => cb(performance.now()), 16) as unknown as number);
    vi.stubGlobal("cancelAnimationFrame", (id: number) => window.clearTimeout(id));
    if (!("getAnimations" in Element.prototype)) Object.defineProperty(Element.prototype, "getAnimations", { value: () => [], configurable: true });
    Object.defineProperty(Element.prototype, "scrollIntoView", { value() {}, configurable: true });
    drawn = new Drawn();
    domChanges.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
});

afterEach(() => {
    domChanges.disconnect();
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe("1. character slots on the renderer clock (`AVGCharacterSlot`)", () => {
    it("a tap to the next halt mid-fade leaves the sprite's fade on its own clock", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "a", fadetime: "2" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(300);
        press();
        advance(30);
        press();
        advance(670);
        expect(sprite("/a.png")).toBeGreaterThan(0.4);
        expect(sprite("/a.png")).toBeLessThan(0.6);
        advance(1100);
        expect(sprite("/a.png")).toBe(1);
    });

    it("a landing shows the sprite settled", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "a", fadetime: "4" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        expect(sprite("/a.png")).toBe(1);
    });

    it("a wait skip finishes a blocking sprite fade at once", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "a", fadetime: "8", isblock: "true" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(32);
        expect(sprite("/a.png")).toBe(1);
    });

    it("a sprite command the skipped wait had not reached fades over its own duration", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "5" } },
            { kind: "character", args: { name: "a", fadetime: "2", isblock: "true" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(1000);
        expect(sprite("/a.png")).toBeLessThan(0.7);
    });
});

describe("1b. character slot rules through the reader", () => {
    it("a crossfade fades the old character out from where it stands while the new one fades in, then the old one goes", () => {
        read([
            { kind: "character", args: { name: "a", fadetime: "0" } },
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "b", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(1000);
        expect(sprite("/a.png")).toBeGreaterThan(0.4);
        expect(sprite("/a.png")).toBeLessThan(0.6);
        expect(sprite("/b.png")).toBeGreaterThan(0.4);
        expect(sprite("/b.png")).toBeLessThan(0.6);
        advance(1100);
        expect(sprite("/a.png")).toBe(0);
        expect(sprite("/b.png")).toBe(1);
    });

    it("the same character with another face swaps at once (`dontFadeIfSameChar`)", () => {
        read([
            { kind: "character", args: { name: "a", fadetime: "0" } },
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "a#2", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(48);
        expect(sprite("/a2.png")).toBe(1);
        expect(sprite("/a.png")).toBe(0);
    });

    it("[charslot] delay: the old character starts fading at once, the new one waits", () => {
        read([
            { kind: "charslot", args: { slot: "m", name: "a" } },
            { kind: "text", text: "a" },
            { kind: "charslot", args: { slot: "m", name: "b", duration: "1", delay: "1" } },
            { kind: "text", text: "b" },
        ]);
        enter(500);
        expect(sprite("/a.png")).toBeGreaterThan(0.4);
        expect(sprite("/a.png")).toBeLessThan(0.6);
        expect(sprite("/b.png")).toBe(0);
        advance(1000);
        expect(sprite("/b.png")).toBeGreaterThan(0.4);
        expect(sprite("/b.png")).toBeLessThan(0.6);
    });

    it("a bare [charslot] and new characters in the same batch: both stay on stage, with or without a duration (`_DoCleanSlot`)", () => {
        for (const duration of ["0", "1"]) {
            cleanup();
            window.localStorage.clear();
            drawn = new Drawn();
            read([
                { kind: "charslot", args: { slot: "l", name: "a" } },
                { kind: "charslot", args: { slot: "r", name: "b" } },
                { kind: "text", text: "x" },
                { kind: "charslot", args: { duration } },
                { kind: "charslot", args: { slot: "l", name: "b", focus: "l", duration } },
                { kind: "charslot", args: { slot: "r", name: "a#2", focus: "l", duration } },
                { kind: "text", text: "y" },
            ]);
            enter(1500);
            expect([sprite("/b.png"), sprite("/a2.png")], `duration ${duration}`).toEqual([1, 1]);
        }
    });

    it("a blocking zero-length [charslot] ends the batch: its colour and alpha land before the next command", () => {
        read([
            { kind: "charslot", args: { slot: "l", name: "a", isblock: "true" } },
            { kind: "charslot", args: { slot: "r", name: "b", focus: "r", isblock: "true" } },
            { kind: "text", text: "x" },
        ]);
        advance(100);
        expect(leaves().find((l) => l.tags.slot === "l")?.tags.lit).toBe("false");
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        read([
            { kind: "charslot", args: { slot: "r", name: "b", afrom: "0", ato: "0", duration: "0", isblock: "true" } },
            { kind: "charslot", args: { slot: "r", afrom: "0", ato: "1" } },
            { kind: "text", text: "x" },
        ]);
        advance(100);
        expect(sprite("/b.png")).toBe(1);
    });

    it("reduced motion applies a sprite fade's end at once", () => {
        reduce();
        read([
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "a", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(48);
        expect(sprite("/a.png")).toBe(1);
    });
});

describe("2. image/background crossfade on the renderer clock (`_ExecuteImage`)", () => {
    it("a tap to the next halt mid-fade: the new picture keeps fading on its own clock", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "image", args: { image: "cg", fadetime: "2" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(300);
        press();
        advance(30);
        press();
        advance(670);
        expect(shown("image", "/cg.png")).toBeGreaterThan(0.4);
        expect(shown("image", "/cg.png")).toBeLessThan(0.6);
        advance(1100);
        expect(shown("image", "/cg.png")).toBe(1);
    });

    it("the replaced picture stays under the new one until the fade completes, then goes (`_SwapImages`, OnComplete reset)", () => {
        read([
            { kind: "image", args: { image: "cg" } },
            { kind: "text", text: "a" },
            { kind: "image", args: { image: "cg2", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(1000);
        expect(shown("image", "/cg.png")).toBe(1);
        expect(shown("image", "/cg2.png")).toBeGreaterThan(0.4);
        expect(shown("image", "/cg2.png")).toBeLessThan(0.6);
        advance(1100);
        expect(plateOf("image", "/cg.png")).toBeNull();
        expect(shown("image", "/cg2.png")).toBe(1);
    });

    it("a bare [image] fades the shown picture out from where it stands, then removes it", () => {
        read([
            { kind: "image", args: { image: "cg" } },
            { kind: "text", text: "a" },
            { kind: "image", args: { fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(1000);
        expect(shown("image", "/cg.png")).toBeGreaterThan(0.4);
        expect(shown("image", "/cg.png")).toBeLessThan(0.6);
        advance(1100);
        expect(plateOf("image", "/cg.png")).toBeNull();
    });

    it("a wait skip finishes the blocking fade it waited on and leaves a non-blocking one running", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "background", args: { image: "bg", fadetime: "8" } },
            { kind: "image", args: { image: "cg", fadetime: "8", block: "true" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(32);
        expect(shown("image", "/cg.png")).toBe(1);
        expect(shown("background", "/bg.png")).toBeGreaterThan(0.25);
        expect(shown("background", "/bg.png")).toBeLessThan(0.4);
        advance(2000);
        expect(shown("background", "/bg.png")).toBeGreaterThan(0.5);
        expect(shown("background", "/bg.png")).toBeLessThan(0.65);
    });

    it("a fade the skipped wait had not reached starts at the skip and runs its own duration", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "5" } },
            { kind: "image", args: { image: "cg", fadetime: "2", block: "true" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        expect(plateOf("image", "/cg.png")).toBeNull();
        press();
        advance(1000);
        expect(shown("image", "/cg.png")).toBeGreaterThan(0.4);
        expect(shown("image", "/cg.png")).toBeLessThan(0.6);
        advance(1100);
        expect(shown("image", "/cg.png")).toBe(1);
    });

    it("a landing by Back shows the settled picture alone", () => {
        read([
            { kind: "image", args: { image: "cg" } },
            { kind: "text", text: "a" },
            { kind: "image", args: { image: "cg2", fadetime: "4" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        expect(plateOf("image", "/cg.png")).toBeNull();
        expect(shown("image", "/cg2.png")).toBe(1);
    });

    it("reduced motion applies the crossfade's end at once", () => {
        reduce();
        read([
            { kind: "image", args: { image: "cg" } },
            { kind: "text", text: "a" },
            { kind: "image", args: { image: "cg2", fadetime: "4" } },
            { kind: "text", text: "b" },
        ]);
        enter(48);
        expect(plateOf("image", "/cg.png")).toBeNull();
        expect(shown("image", "/cg2.png")).toBe(1);
    });
});

describe("3. curtains on the renderer clock (`_ExecuteCurtain`)", () => {
    const curtain = (direction: number, extra: Record<string, string> = {}) => ({ kind: "curtain", args: { direction: String(direction), fillfrom: "0", fillto: "1", ...extra } });

    it("a tap to the next halt mid-wipe: the curtain keeps its own clock", () => {
        read([{ kind: "text", text: "a" }, curtain(6, { fadetime: "2" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        press();
        advance(30);
        press();
        advance(670);
        expect(fill(6)).toBeGreaterThan(0.4);
        expect(fill(6)).toBeLessThan(0.85);
        advance(1100);
        expect(fill(6)).toBe(1);
    });

    it("`delay` holds the from-size, then the wipe runs its fade", () => {
        read([{ kind: "text", text: "a" }, curtain(6, { fadetime: "1", delay: "1" }), { kind: "text", text: "b" }]);
        enter(500);
        expect(fill(6)).toBe(0);
        advance(1000);
        expect(fill(6)).toBeGreaterThan(0.3);
        expect(fill(6)).toBeLessThan(0.95);
        advance(600);
        expect(fill(6)).toBe(1);
    });

    it("a wait skip finishes the blocking wipe it waited on and leaves a non-blocking one running", () => {
        read([{ kind: "text", text: "a" }, curtain(2, { fadetime: "8" }), curtain(6, { fadetime: "8", block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(32);
        expect(fill(6)).toBe(1);
        expect(fill(2)).toBeGreaterThan(0.25);
        expect(fill(2)).toBeLessThan(0.65);
        advance(2000);
        expect(fill(2)).toBeGreaterThan(0.5);
        expect(fill(2)).toBeLessThan(0.95);
    });

    it("a wipe the skipped wait had not reached starts at the skip and runs its own duration", () => {
        read([{ kind: "text", text: "a" }, { kind: "delay", args: { time: "5" } }, curtain(6, { fadetime: "2", block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(1000);
        expect(fill(6)).toBeGreaterThan(0.3);
        expect(fill(6)).toBeLessThan(0.85);
        advance(1100);
        expect(fill(6)).toBe(1);
    });

    it("a landing by Back shows the settled curtain", () => {
        read([{ kind: "text", text: "a" }, curtain(6, { fadetime: "6" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        expect(fill(6)).toBe(1);
    });

    it("reduced motion applies the wipe's end at once", () => {
        reduce();
        read([{ kind: "text", text: "a" }, curtain(6, { fadetime: "4", delay: "1" }), { kind: "text", text: "b" }]);
        enter(48);
        expect(fill(6)).toBe(1);
    });
});

describe("4. [showitem]/[hideitem] on the renderer clock (`AVGShowItemPhotoSlot.Show/Hide`)", () => {
    const item = () => {
        const photo = itemPhoto();
        return photo ? photo.byte / 255 : null;
    };

    it("both always block, so no tap lands mid-fade: the next halt comes after the fade", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "showitem", args: { image: "cg", fadetime: "1" } },
            { kind: "text", text: "b" },
        ]);
        enter(500);
        expect(item()).toBeGreaterThan(0.5);
        expect(item()).toBeLessThan(0.95);
        press();
        advance(100);
        expect(item()).toBeLessThan(1);
        advance(500);
        expect(item()).toBe(1);
    });

    it("a wait skip finishes the item fade it waited on", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "showitem", args: { image: "cg", fadetime: "8" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(32);
        expect(item()).toBe(1);
    });

    it("a show the skipped wait had not reached fades in over its own time from the skip", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "5" } },
            { kind: "showitem", args: { image: "cg", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(1000);
        expect(item()).toBeGreaterThan(0.3);
        expect(item()).toBeLessThan(0.9);
        advance(1100);
        expect(item()).toBe(1);
    });

    it("a hide the skipped wait had not reached fades out over its own time, then the slot resets", () => {
        read([
            { kind: "showitem", args: { image: "cg", fadetime: "0" } },
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "5" } },
            { kind: "hideitem", args: { fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(1000);
        expect(item()).toBeGreaterThan(0.1);
        expect(item()).toBeLessThan(0.7);
        advance(1100);
        expect(item()).toBeNull();
    });

    it("a landing by Back shows the item settled", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "showitem", args: { image: "cg", fadetime: "1" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(1100);
        press();
        advance(30);
        press();
        advance(30);
        press("ArrowLeft");
        advance(48);
        expect(item()).toBe(1);
    });

    it("reduced motion applies the fade's end at once", () => {
        reduce();
        read([
            { kind: "text", text: "a" },
            { kind: "showitem", args: { image: "cg", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(48);
        expect(item()).toBe(1);
    });
});

describe("4b. [cgitem]/[hidecgitem] on the renderer clock (`AVGShowItemCgSlot`)", () => {
    const cg = () => (cgLeaves()[0]?.byte ?? 0) / 255;

    it("a tap to the next halt mid-fade leaves the item's fade on its own clock", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "2" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(300);
        press();
        advance(30);
        press();
        advance(670);
        expect(cg()).toBeGreaterThan(0.4);
        expect(cg()).toBeLessThan(0.85);
        advance(1100);
        expect(cg()).toBe(1);
    });

    it("a wait skip finishes a blocking item fade at once", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "8", block: "true" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(32);
        expect(cg()).toBe(1);
    });
});

describe("4c. [cgitem] rules through the reader", () => {
    const cgs = () => cgLeaves();
    const cg = () => (cgs()[0]?.byte ?? 0) / 255;

    it("a part the skipped wait had not reached starts at the skip", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "5" } },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "2", block: "true" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(1000);
        expect(cg()).toBeGreaterThan(0.5);
        expect(cg()).toBeLessThan(0.9);
        advance(1100);
        expect(cg()).toBe(1);
    });

    it("a repeat with the same key replaces the item at once, its fade starting again from the explicit from-value", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "2" } },
            { kind: "delay", args: { time: "1" } },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(1100);
        expect(cgs()).toHaveLength(1);
        expect(cg()).toBeLessThan(0.3);
    });

    it("[hidecgitem] fades from the live alpha over 0.13 s raw, then removes the item", () => {
        read([
            { kind: "cgitem", args: { image: "cg" } },
            { kind: "text", text: "a" },
            { kind: "hidecgitem", args: { image: "cg" } },
            { kind: "text", text: "b" },
        ]);
        enter(64);
        expect(cg()).toBeGreaterThan(0.05);
        expect(cg()).toBeLessThan(0.8);
        advance(200);
        expect(cgs()).toHaveLength(0);
    });

    it("a landing by Back shows the item settled; reduced motion applies the end at once", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "6" } },
            { kind: "text", text: "b" },
            { kind: "text", text: "c" },
        ]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        expect(cg()).toBe(1);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        reduce();
        read([
            { kind: "text", text: "a" },
            { kind: "cgitem", args: { image: "cg", afrom: "0", ato: "1", aduration: "6" } },
            { kind: "text", text: "b" },
        ]);
        enter(48);
        expect(cg()).toBe(1);
    });
});

describe("5. sticker take-down and [stickerclear] on the renderer clock (`HideSticker`)", () => {
    const gone = () => document.querySelector("[data-story-overlay-leaving]");
    const out = () => drawn.opacity(gone(), Date.now());
    const put = { kind: "sticker", args: { id: "s", text: "hello", block: "false" } };

    it("a tap to the next halt mid take-down leaves the fade running to its end", () => {
        read([put, { kind: "text", text: "a" }, { kind: "sticker", args: { id: "s", duration: "2" } }, { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        press();
        advance(30);
        press();
        advance(670);
        expect(out()).toBeGreaterThan(0.1);
        expect(out()).toBeLessThan(0.6);
        advance(1100);
        expect(gone()).toBeNull();
    });

    it("a take-down the skipped wait had not reached starts at the skip and runs its own duration", () => {
        read([put, { kind: "text", text: "a" }, { kind: "delay", args: { time: "5" } }, { kind: "sticker", args: { id: "s", duration: "2" } }, { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(1000);
        expect(out()).toBeGreaterThan(0.1);
        expect(out()).toBeLessThan(0.6);
        advance(1100);
        expect(gone()).toBeNull();
    });

    it("[stickerclear] fades each sticker out over 0.15 s; a landing and reduced motion show it gone", () => {
        read([put, { kind: "text", text: "a" }, { kind: "stickerclear" }, { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(64);
        expect(out()).toBeGreaterThan(0.05);
        expect(out()).toBeLessThan(0.9);
        advance(150);
        expect(gone()).toBeNull();
        press();
        advance(30);
        press();
        advance(30);
        press("ArrowLeft");
        advance(16);
        expect(gone()).toBeNull();
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        reduce();
        read([put, { kind: "text", text: "a" }, { kind: "stickerclear" }, { kind: "text", text: "b" }]);
        enter(16);
        expect(gone()).toBeNull();
    });
});

describe("6. [charactercutin] on the renderer clock (`AVGCharacterCutinSlot` Show/SlotUpdate/Hide)", () => {
    const plates = () => [...new Set(cutLeaves().map((l) => l.tags.cutin))];
    const shown = () => (cutLeaves()[0]?.byte ?? 0) / 255;
    // A fade-style window's clip is its whole box, centred at 640 + offsetx.
    const leftOf = () => {
        const clip = cutLeaves()[0]?.clip;
        return clip ? clip.x + clip.w / 2 - 640 : Number.NaN;
    };
    const cut = (extra: Record<string, string> = {}) => ({ kind: "charactercutin", args: { widgetid: "w", name: "a", fadetime: "2", ...extra } });

    it("a tap to the next halt mid-show leaves the fade on its own clock", () => {
        read([{ kind: "text", text: "a" }, cut(), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        press();
        advance(30);
        press();
        advance(670);
        expect(shown()).toBeGreaterThan(0.5);
        expect(shown()).toBeLessThan(0.9);
        advance(1100);
        expect(shown()).toBe(1);
    });

    it("a wait skip finishes a blocking show; a show the skip had not reached starts at the skip", () => {
        read([{ kind: "text", text: "a" }, cut({ fadetime: "8", block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(32);
        expect(shown()).toBe(1);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        read([{ kind: "text", text: "a" }, { kind: "delay", args: { time: "5" } }, cut({ block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(1000);
        expect(shown()).toBeGreaterThan(0.5);
        expect(shown()).toBeLessThan(0.9);
    });

    it("an update lerps from where the window stands; a hide fades from its live alpha and keeps fading across a tap", () => {
        read([cut({ fadetime: "0" }), { kind: "text", text: "a" }, cut({ offsetx: "100", fadetime: "2" }), { kind: "text", text: "b" }, { kind: "charactercutin", args: { widgetid: "w", fadetime: "2" } }, { kind: "text", text: "c" }, { kind: "text", text: "d" }]);
        enter(1000);
        expect(leftOf()).toBeGreaterThan(60);
        expect(leftOf()).toBeLessThan(90);
        advance(1100);
        expect(leftOf()).toBe(100);
        press();
        advance(30);
        press();
        advance(300);
        press();
        advance(30);
        press();
        advance(300);
        expect(plates()).toHaveLength(1);
        expect(shown()).toBeLessThan(0.9);
        advance(1500);
        expect(plates()).toHaveLength(0);
    });

    it("a landing by Back shows the window settled; reduced motion applies the show at once", () => {
        read([{ kind: "text", text: "a" }, cut({ fadetime: "6" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        expect(shown()).toBe(1);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        reduce();
        read([{ kind: "text", text: "a" }, cut({ fadetime: "6" }), { kind: "text", text: "b" }]);
        enter(48);
        expect(shown()).toBe(1);
    });
});

describe("7. dialog box on the renderer clock (`DialogPanel._SetHiddenInternal`)", () => {
    const alpha = () => Number((document.querySelector("[data-story-stage]") as HTMLElement).style.getPropertyValue("--story-dialog-alpha"));

    it("a hide cut short by a show: the show fades from the live alpha over the full 0.15 s", () => {
        read([{ kind: "text", text: "a" }, { kind: "dialog" }, { kind: "delay", args: { time: "0.07" } }, { kind: "text", text: "b" }]);
        enter(64);
        const mid = alpha();
        expect(mid).toBeGreaterThan(0.4);
        expect(mid).toBeLessThan(0.7);
        advance(80);
        expect(alpha()).toBeGreaterThan(mid);
        expect(alpha()).toBeLessThan(1);
        advance(100);
        expect(alpha()).toBe(1);
    });

    it("a box change the skipped wait had not reached starts its fade at the skip", () => {
        read([{ kind: "text", text: "a" }, { kind: "dialog" }, { kind: "delay", args: { time: "5" } }, { kind: "text", text: "b" }]);
        enter(2500);
        expect(alpha()).toBe(0);
        press();
        advance(80);
        expect(alpha()).toBeGreaterThan(0.3);
        expect(alpha()).toBeLessThan(0.7);
        advance(100);
        expect(alpha()).toBe(1);
    });

    it("a landing shows the box settled; reduced motion shows it at once", () => {
        read([{ kind: "text", text: "a" }, { kind: "dialog" }, { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        press();
        advance(30);
        press();
        advance(300);
        press("ArrowLeft");
        advance(16);
        expect(alpha()).toBe(1);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        reduce();
        read([{ kind: "text", text: "a" }, { kind: "dialog" }, { kind: "text", text: "b" }]);
        press();
        advance(16);
        expect(alpha()).toBe(1);
    });
});

describe("8. cameraeffect Chaos (the amount tween on the scene graph's frame clock, `useChaosFx`)", () => {
    const chaos = () => sceneOf(document.querySelector("[data-story-canvas]"))?.chaos()?.amount ?? 0;
    const CHAOS = (extra: Record<string, string> = {}) => ({ kind: "cameraeffect", args: { effect: "Chaos", to: "chaos_hard", keep: "true", fadetime: "4", ...extra } });

    it("proved safe: a tap to the next halt mid-fade keeps the fade on its clock to its end", () => {
        read([{ kind: "text", text: "a" }, CHAOS(), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(1000);
        const early = chaos();
        press();
        advance(30);
        press();
        advance(1000);
        expect(chaos()).toBeGreaterThan(early);
        const mid = chaos();
        advance(2200);
        expect(chaos()).toBeGreaterThan(mid);
        const end = chaos();
        advance(500);
        expect(chaos()).toBeCloseTo(end, 6);
    });

    it("proved safe: a wait skip leaves the non-blocking fade running (Chaos never blocks)", () => {
        read([{ kind: "text", text: "a" }, CHAOS({ fadetime: "8" }), { kind: "delay", args: { time: "5" } }, { kind: "text", text: "b" }]);
        enter(2500);
        const before = chaos();
        press();
        advance(32);
        expect(chaos()).toBeLessThan(before * 1.2 + 1e-3);
        advance(2000);
        expect(chaos()).toBeGreaterThan(before);
    });

    it("proved safe: a landing by Back shows the settled amount", () => {
        read([{ kind: "text", text: "a" }, CHAOS({ fadetime: "6" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(1000);
        const early = chaos();
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        const landed = chaos();
        advance(1000);
        expect(landed).toBeGreaterThan(early);
        expect(chaos()).toBeCloseTo(landed, 6);
    });

    it("reduced motion applies the fade's end at once", () => {
        reduce();
        read([{ kind: "text", text: "a" }, CHAOS(), { kind: "text", text: "b" }]);
        enter(48);
        const now = chaos();
        advance(1000);
        expect(chaos()).toBeCloseTo(now, 6);
    });
});

describe("9. camerashake on the renderer clock (`_ExecuteCameraShake`)", () => {
    const offset = () => (document.querySelector<HTMLElement>("[data-story-panel-avg]")?.style.translate ?? "") !== "";
    const SHAKE = (extra: Record<string, string> = {}) => ({ kind: "camerashake", args: { duration: "8", xstrength: "10", ystrength: "10", vibrato: "10", ...extra } });

    it("a tap to the next halt mid-shake leaves the shake running", () => {
        read([{ kind: "text", text: "a" }, SHAKE({ duration: "3" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        press();
        advance(30);
        press();
        advance(1000);
        expect(offset()).toBe(true);
        advance(2000);
        expect(offset()).toBe(false);
    });

    it("a wait skip finishes a blocking shake and resets the camera", () => {
        read([{ kind: "text", text: "a" }, SHAKE({ block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(100);
        expect(offset()).toBe(false);
    });

    it("a shake the skipped wait had not reached starts at the skip", () => {
        read([{ kind: "text", text: "a" }, { kind: "delay", args: { time: "5" } }, SHAKE({ duration: "2" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(500);
        expect(offset()).toBe(true);
    });

    it("a landing by Back shows the camera at rest; reduced motion never shakes", () => {
        read([{ kind: "text", text: "a" }, SHAKE({ duration: "6" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        expect(offset()).toBe(false);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        reduce();
        read([{ kind: "text", text: "a" }, SHAKE({ duration: "6" }), { kind: "text", text: "b" }]);
        enter(300);
        expect(offset()).toBe(false);
    });
});

describe("reduced motion after a landing", () => {
    it("a landing keeps reduced motion: the next crossfade applies its end at once", () => {
        reduce();
        read([
            { kind: "text", text: "a" },
            { kind: "text", text: "b" },
            { kind: "image", args: { image: "cg", fadetime: "4" } },
            { kind: "text", text: "c" },
        ]);
        enter(48);
        press("ArrowLeft");
        advance(48);
        press();
        advance(48);
        press();
        advance(48);
        expect(shown("image", "/cg.png")).toBe(1);
    });
});

describe("the clock writes the DOM, not React", () => {
    it("a running crossfade, a character fade and a curtain cause at most one React commit a second while their values move", () => {
        let commits = 0;
        render(
            <Profiler id="reader" onRender={() => commits++}>
                <I18nProvider locale="en" available={[]} messages={{}}>
                    <StoryReader
                        script={tiny([
                            { kind: "text", text: "a" },
                            { kind: "image", args: { image: "cg", fadetime: "4" } },
                            { kind: "character", args: { name: "a", fadetime: "4" } },
                            { kind: "curtain", args: { direction: "6", fillfrom: "0", fillto: "1", fadetime: "4" } },
                            { kind: "text", text: "b" },
                        ])}
                        entry={null}
                        groupName="Prologue"
                        category="main"
                        previous={null}
                        next={null}
                    />
                </I18nProvider>
            </Profiler>,
        );
        press();
        advance(48);
        press();
        advance(48);
        press();
        advance(400);
        const before = shown("image", "/cg.png");
        commits = 0;
        advance(1000);
        expect(commits).toBeLessThanOrEqual(1);
        expect(shown("image", "/cg.png")).toBeGreaterThan(before + 0.2);
        expect(sprite("/a.png")).toBeGreaterThan(0.25);
    });
});

/**
 * Every DOM writer, property by property, through the real reader: a value written by the clock must move while its tween
 * runs (not equal to its start or its end) and then rest. React does not re-render meanwhile, so a writer that skips a
 * property freezes it. The table must name every component that calls `useClockWrite`.
 */
describe("every clock DOM writer writes each of its properties over time", () => {
    type Read = (el: HTMLElement) => string;
    type Probe = Record<string, string>;
    const css =
        (prop: string): Read =>
        (el) =>
            el.style.getPropertyValue(prop);
    const q = (sel: string) => (): HTMLElement | null => document.querySelector<HTMLElement>(sel);
    const fixed = (v: number) => v.toFixed(4);
    const centre = (l: DrawnLeaf) => apply(l.world, l.rect.x + l.rect.w / 2, l.rect.y + l.rect.h / 2);
    /** A leaf's drawn pose as strings: where its centre lands, its world matrix, its alpha byte, its tint and its filters. */
    const pose = (l: DrawnLeaf | undefined): Probe | null => (l ? { x: fixed(centre(l)[0]), y: fixed(centre(l)[1]), matrix: l.world.map(fixed).join(","), byte: String(l.byte), tint: l.tint.join(","), filters: JSON.stringify(l.filters), clip: JSON.stringify(l.clip) } : null);
    const leafOf = (pick: (l: DrawnLeaf) => boolean) => (): Probe | null => pose(leaves().find(pick));
    const field =
        (k: string): Read =>
        (el) =>
            (el as unknown as Probe)[k] ?? "";
    const cg = { kind: "cgitem", args: { image: "cg", pfrom: "-100,0", pto: "100,50", pduration: "2", sfrom: "0.5", sto: "1.5", sduration: "2", afrom: "0", ato: "1", aduration: "2", rfrom: "0", rto: "90", rduration: "2" } };
    const rows: Array<{ component: string; name: string; before?: Cmd[]; commands: Cmd[]; el: () => HTMLElement | Probe | null; props: Record<string, Read>; scene?: true }> = [
        {
            component: "Layer",
            name: "picture crossfade and tween",
            commands: [
                { kind: "image", args: { image: "cg", fadetime: "2" } },
                { kind: "imagetween", args: { xTo: "400", yTo: "100", xScaleTo: "2", duration: "2" } },
            ],
            el: leafOf((l) => l.tags.layer === "image" && l.url.endsWith("/cg.png")),
            props: { x: field("x"), y: field("y"), matrix: field("matrix"), byte: field("byte") },
            scene: true,
        },
        { component: "CgItems", name: "cg item parts", commands: [cg], el: leafOf((l) => l.tags.cgitem !== undefined), props: { x: field("x"), y: field("y"), matrix: field("matrix"), byte: field("byte") }, scene: true },
        { component: "ShownItemPhoto", name: "photo item fade", commands: [{ kind: "showitem", args: { image: "cg", fadetime: "2" } }], el: () => pose(itemPhoto()), props: { byte: field("byte") }, scene: true },
        { component: "CurtainFill", name: "side curtain", commands: [{ kind: "curtain", args: { direction: "6", fillfrom: "0", fillto: "1", afrom: "0", a: "1", fadetime: "2" } }], el: q('[data-story-curtain-direction="6"]'), props: { width: css("width"), opacity: css("opacity") } },
        { component: "CurtainFill", name: "top curtain", commands: [{ kind: "curtain", args: { direction: "0", fillfrom: "0", fillto: "1", fadetime: "2" } }], el: q('[data-story-curtain-direction="0"]'), props: { height: css("height") } },
        { component: "CutinPlate", name: "cut-in fade show", commands: [{ kind: "charactercutin", args: { widgetid: "w", name: "a", fadetime: "2" } }], el: leafOf((l) => l.tags.cutin === "a"), props: { byte: field("byte") }, scene: true },
        { component: "CutinPlate", name: "cut-in expand show", commands: [{ kind: "charactercutin", args: { widgetid: "w", name: "a", fadetime: "2", fadestyle: "horiz_expand_center" } }], el: leafOf((l) => l.tags.cutin === "a"), props: { clip: field("clip") }, scene: true },
        {
            component: "CutinPlate",
            name: "cut-in update",
            commands: [
                { kind: "charactercutin", args: { widgetid: "w", name: "a", fadetime: "0" } },
                { kind: "charactercutin", args: { widgetid: "w", name: "a", offsetx: "100", offsety: "50", width: "300", zoom: "2", fadetime: "2" } },
            ],
            el: leafOf((l) => l.tags.cutin === "a"),
            props: { clip: field("clip"), matrix: field("matrix") },
            scene: true,
        },
        {
            component: "CutinPlate",
            name: "cut-in update crossfades the face in (`SlotUpdate` -> `Set3` with its fadetime)",
            commands: [
                { kind: "charactercutin", args: { widgetid: "w", name: "a", fadetime: "0" } },
                { kind: "charactercutin", args: { widgetid: "w", name: "b", fadetime: "2" } },
            ],
            el: leafOf((l) => l.tags.cutin !== undefined && l.url.endsWith("/b.png")),
            props: { byte: field("byte") },
            scene: true,
        },
        {
            component: "CutinPlate",
            name: "cut-in update fades the old face out",
            commands: [
                { kind: "charactercutin", args: { widgetid: "w", name: "a", fadetime: "0" } },
                { kind: "charactercutin", args: { widgetid: "w", name: "b", fadetime: "2" } },
            ],
            el: leafOf((l) => l.tags.cutin !== undefined && l.url.endsWith("/a.png")),
            props: { byte: field("byte") },
            scene: true,
        },
        {
            component: "InterludeWindow",
            name: "interlude name tag follows the window's opening scale",
            commands: [{ kind: "interlude", args: { channel: "1", maskid: "ui_cutin_mask_horizon", size: "300,300", char: "who", tsfrom: "0.2,1", tsto: "1,1", tsduration: "2" } }],
            el: q("[data-story-captions] [data-story-interlude]"),
            props: { transform: css("transform") },
        },
        {
            component: "InterludeWindow",
            name: "interlude window opening scale",
            commands: [{ kind: "interlude", args: { channel: "1", maskid: "ui_cutin_mask_horizon", size: "300,300", tsfrom: "0.2,1", tsto: "1,1", tsduration: "2" } }],
            el: leafOf((l) => l.key === "interlude:1:back"),
            props: { matrix: field("matrix") },
            scene: true,
        },
        {
            component: "InterludeWindow",
            name: "interlude image",
            commands: [
                { kind: "interlude", args: { channel: "1", maskid: "ui_cutin_mask_horizon", size: "300,300" } },
                { kind: "interlude", args: { channel: "1", type: "1", name: "cg", pfrom: "-100,0", pto: "100,0", afrom: "0", ato: "1", duration: "2" } },
            ],
            el: leafOf((l) => l.tags.interludeImage !== undefined),
            props: { x: field("x"), byte: field("byte") },
            scene: true,
        },
        {
            component: "InterludeWindow",
            name: "interlude character",
            commands: [
                { kind: "interlude", args: { channel: "1", maskid: "ui_cutin_mask_horizon", size: "300,300" } },
                { kind: "interlude", args: { channel: "1", type: "3", name: "a", pfrom: "-100,0", pto: "100,0", sfrom: "1,1", sto: "2,2", duration: "2" } },
            ],
            el: leafOf((l) => l.tags.interludeChar !== undefined),
            props: { x: field("x"), matrix: field("matrix") },
            scene: true,
        },
        { component: "OverlayText", name: "sticker take-down", before: [{ kind: "sticker", args: { id: "s", text: "hello", block: "false" } }], commands: [{ kind: "sticker", args: { id: "s", duration: "2" } }], el: q("[data-story-overlay-leaving]"), props: { opacity: css("opacity") } },
        { component: "BlockerLayer", name: "blocker colour", commands: [{ kind: "blocker", args: { a: "1", r: "0", g: "0", b: "0", fadetime: "2" } }], el: q("[data-story-blocker]"), props: { colour: css("background-color") } },
        { component: "Sprites", name: "sprite fade", commands: [{ kind: "character", args: { name: "a", fadetime: "2" } }], el: leafOf((l) => l.url.endsWith("/a.png")), props: { byte: field("byte") }, scene: true },
        {
            component: "Sprites",
            name: "sprite move",
            before: [{ kind: "character", args: { name: "a", fadetime: "0" } }],
            commands: [{ kind: "characteraction", args: { name: "middle", type: "move", xpos: "200", ypos: "100", fadetime: "2" } }],
            el: leafOf((l) => l.tags.slot === "m"),
            props: { x: field("x"), y: field("y") },
            scene: true,
        },
        {
            component: "Sprites",
            name: "sprite shake",
            before: [{ kind: "character", args: { name: "a", fadetime: "0" } }],
            commands: [{ kind: "characteraction", args: { name: "middle", type: "shake", power: "30", times: "10", fadetime: "2" } }],
            el: leafOf((l) => l.tags.slot === "m"),
            props: { x: field("x"), y: field("y") },
            scene: true,
        },
        {
            component: "Sprites",
            name: "sprite zoom",
            before: [{ kind: "character", args: { name: "a", fadetime: "0" } }],
            commands: [{ kind: "characteraction", args: { name: "middle", type: "zoom", xpos: "0.2", ypos: "0.8", scale: "2", fadetime: "2" } }],
            el: leafOf((l) => l.url.endsWith("/a.png")),
            props: { matrix: field("matrix") },
            scene: true,
        },
        { component: "Sprites", name: "sprite focus", before: [{ kind: "character", args: { name: "a", fadetime: "0" } }], commands: [{ kind: "character", args: { name: "a", focus: "-1", fadetime: "2" } }], el: leafOf((l) => l.url.endsWith("/a.png")), props: { tint: field("tint") }, scene: true },
        {
            component: "Stage",
            name: "grayscale",
            before: [cg],
            commands: [{ kind: "cameraeffect", args: { effect: "Grayscale", amount: "1", fadetime: "2", keep: "true" } }],
            el: q("[data-story-camera-color] feColorMatrix"),
            props: { matrix: (el) => el.getAttribute("values") ?? "" },
        },
        { component: "Stage", name: "camera shake", commands: [{ kind: "camerashake", args: { duration: "2", xstrength: "30", ystrength: "30" } }], el: q("[data-story-panel-avg]"), props: { translate: css("translate") } },
        {
            component: "Stage",
            name: "camera shake moves the panel_avg scene segments in canvas px",
            before: [{ kind: "character", args: { name: "a", fadetime: "0" } }],
            commands: [{ kind: "camerashake", args: { duration: "2", xstrength: "30", ystrength: "30" } }],
            el: leafOf((l) => l.tags.slot === "m"),
            props: { x: field("x"), y: field("y") },
            scene: true,
        },
        {
            component: "Sprites",
            name: "charslot angle: a linear turn on `_offset`, clockwise without `inverse`",
            before: [{ kind: "character", args: { name: "a", fadetime: "0" } }],
            commands: [{ kind: "charslot", args: { slot: "m", angle: "90", duration: "2" } }],
            el: leafOf((l) => l.tags.slot === "m"),
            props: { matrix: field("matrix") },
            scene: true,
        },
        {
            component: "OverlayText",
            name: "stickertween position and alpha, joined in one Sequence",
            before: [{ kind: "sticker", args: { id: "s", text: "hello", x: "100", y: "100", block: "false", delay: "0" } }],
            commands: [
                { kind: "stickertween", args: { id: "s", pfrom: "100,100", pto: "300,200", pduration: "2", join: "true" } },
                { kind: "stickertween", args: { id: "s", afrom: "0", ato: "1", aduration: "2", join: "true", isend: "true" } },
            ],
            el: q('[data-story-overlay="sticker"]:not([data-story-overlay-leaving])'),
            props: { left: css("left"), top: css("top"), alpha: (el) => (el.firstElementChild as HTMLElement | null)?.style.opacity ?? "" },
        },
        { component: "SpellLine", name: "spell sticker reveal over the show clip", commands: [{ kind: "spellsticker", args: { id: "s", style: "sami" }, text: "<p=1>Open your mouth</><p=2>opna munn</>" }], el: q('[data-story-spell-line="main"]'), props: { reveal: css("--spell-reveal") } },
        { component: "Stamp", name: "location stamp clip", commands: [{ kind: "animtext", args: { id: "at1", name: "group_location_stamp", pos: "0,0", style: "avg_both", block: "false" }, text: "<p=1>Lungmen</>" }], el: q("[data-stamp-camps]"), props: { opacity: css("opacity") } },
    ];

    it("names every component that registers a writer, and every scene layer the clock moves", () => {
        const dir = import.meta.dirname;
        const writers = new Set<string>();
        const scene = new Set<string>();
        for (const f of readdirSync(dir).filter((n) => n.endsWith(".tsx") && !n.includes(".test."))) {
            const src = readFileSync(join(dir, f), "utf8");
            for (const [re, into] of [
                [/useClockWrite\(/g, writers],
                [/useSceneLayer\(/g, scene],
            ] as const)
                for (const m of src.matchAll(re)) {
                    const head = src.slice(0, m.index);
                    const fn = [...head.matchAll(/function (\w+)\(/g)].at(-1)?.[1];
                    if (fn && fn !== "useClockWrite" && fn !== "useSceneLayer") into.add(fn);
                }
        }
        expect([...writers].sort()).toEqual([...new Set(rows.filter((r) => !r.scene).map((r) => r.component))].sort());
        // `PanelGroup`, `DisplayPicture` and `LegacyInterlude` move on the frame's transition, not on the clock (stage.test.tsx, stageOverlays.test.tsx).
        expect([...scene].filter((c) => c !== "PanelGroup" && c !== "DisplayPicture" && c !== "LegacyInterlude").sort()).toEqual([...new Set(rows.filter((r) => r.scene && r.component !== "Stage").map((r) => r.component))].sort());
    });

    for (const row of rows)
        it(`${row.component}: ${row.name}`, () => {
            read([...(row.before ?? []), { kind: "text", text: "a" }, ...row.commands, { kind: "text", text: "b" }]);
            enter(60);
            const sample = () => {
                const el = row.el() as HTMLElement | null;
                return Object.fromEntries(Object.entries(row.props).map(([k, r]) => [k, el ? r(el) : "(missing)"]));
            };
            const start = sample();
            advance(940);
            const mid = sample();
            advance(1500);
            const end = sample();
            advance(500);
            const rest = sample();
            for (const k of Object.keys(row.props)) {
                expect(mid[k], `${k} moves away from its start`).not.toBe(start[k]);
                expect(mid[k], `${k} is not yet at its end`).not.toBe(end[k]);
                expect(rest[k], `${k} rests`).toBe(end[k]);
            }
        });

    it("Stage: the dialog box alpha is written while it fades", () => {
        const alpha = () => (document.querySelector("[data-story-stage]") as HTMLElement).style.getPropertyValue("--story-dialog-alpha");
        read([{ kind: "text", text: "a" }, { kind: "dialog" }, { kind: "delay", args: { time: "1" } }, { kind: "text", text: "b" }]);
        enter(16);
        const start = alpha();
        advance(60);
        const mid = alpha();
        advance(200);
        expect(mid).not.toBe(start);
        expect(mid).not.toBe(alpha());
    });

    it("the lit flag and the dim colour follow a focus change both ways without a re-render, and clear when lit again", () => {
        read([
            { kind: "character", args: { name: "a", fadetime: "0" } },
            { kind: "text", text: "a" },
            { kind: "character", args: { name: "a", focus: "-1", fadetime: "0.5" } },
            { kind: "text", text: "b" },
            { kind: "character", args: { name: "a", focus: "1", fadetime: "0.5" } },
            { kind: "text", text: "c" },
        ]);
        const body = () => leaves().find((l) => l.tags.slot === "m");
        expect(body()?.tags.lit).toBe("true");
        enter(700);
        expect(body()?.tags.lit).toBe("false");
        expect(body()?.tint).toEqual([128, 128, 128]);
        press();
        advance(30);
        press();
        advance(700);
        expect(body()?.tags.lit).toBe("true");
        expect(body()?.tint).toEqual([255, 255, 255]);
    });
});

describe("clock writer registry", () => {
    it("a writer runs once when added and on every tick after, and never again once it unregisters", () => {
        const box: { writers?: ClockWriters } = {};
        function Probe() {
            box.writers = useStageClock({ seq: 1, startedAt: performance.now(), events: [{ at: 0, kind: "gray", from: 0, to: 1, sec: 2, keep: true, blocking: false }], landing: false, fresh: true }, undefined).writers;
            return null;
        }
        render(<Probe />);
        let calls = 0;
        const stop = box.writers?.add(() => calls++);
        expect(calls).toBe(1);
        advance(100);
        const ticked = calls;
        expect(ticked).toBeGreaterThan(1);
        stop?.();
        advance(500);
        expect(calls).toBe(ticked);
    });
});

describe("the wait skip, cases seen in the browser", () => {
    it("act15mini_st02 opening: the blocking blocker fade ends at the skip; the characters appear at once because their re-set has no duration", () => {
        read([
            { kind: "blocker", args: { a: "0", b: "0", block: "true", fadetime: "0", g: "0", r: "0" } },
            { kind: "blocker", args: { a: "1", b: "0", block: "true", fadetime: "2", g: "0", r: "0" } },
            { kind: "charslot" },
            { kind: "background", args: { image: "bg" } },
            { kind: "blocker", args: { a: "0", b: "0", block: "true", fadetime: "2", g: "0", r: "0" } },
            { kind: "delay", args: { time: "1" } },
            { kind: "charslot", args: { duration: "1", name: "a", slot: "l" } },
            { kind: "charslot", args: { duration: "1", isblock: "true", name: "b", slot: "r" } },
            { kind: "charslot", args: { focus: "n", name: "a", slot: "l" } },
            { kind: "charslot", args: { focus: "r", name: "b", slot: "r" } },
            { kind: "text", text: "x" },
        ]);
        advance(2300);
        press();
        advance(32);
        expect(document.querySelector<HTMLElement>("[data-story-blocker]")?.style.backgroundColor).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
        expect([sprite("/a.png"), sprite("/b.png")]).toEqual([1, 1]);
    });

    it("every wait after the skip point collapses too: a blocking fade there ends before the commands past it, a free fade keeps running", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "delay", args: { time: "5" } },
            { kind: "background", args: { image: "bg", fadetime: "4" } },
            { kind: "image", args: { image: "cg", fadetime: "4", block: "true" } },
            { kind: "image", args: { image: "cg2", fadetime: "2" } },
            { kind: "text", text: "b" },
        ]);
        enter(2500);
        press();
        advance(1000);
        expect(shown("image", "/cg.png")).toBe(1);
        expect(shown("image", "/cg2.png")).toBeGreaterThan(0.4);
        expect(shown("image", "/cg2.png")).toBeLessThan(0.6);
        expect(shown("background", "/bg.png")).toBeGreaterThan(0.2);
        expect(shown("background", "/bg.png")).toBeLessThan(0.35);
    });

    it("the last step: the end card shows at once over the closing fade, which keeps running, and Space does nothing", () => {
        read([{ kind: "text", text: "a" }, { kind: "dialog" }, { kind: "delay", args: { time: "1" } }, { kind: "blocker", args: { a: "1", r: "0", g: "0", b: "0", fadetime: "3", block: "true" } }]);
        enter(100);
        expect(document.querySelector('[data-story-card="end"]')).not.toBeNull();
        press();
        advance(1500);
        expect(document.querySelector('[data-story-card="end"]')).not.toBeNull();
        const mid = document.querySelector<HTMLElement>("[data-story-blocker]")?.style.backgroundColor;
        advance(3000);
        expect(document.querySelector<HTMLElement>("[data-story-blocker]")?.style.backgroundColor).not.toBe(mid);
    });
});

/**
 * Every way of landing on a line: the dialog line types again (production behaviour: `apply` bumps `revealKey` on every
 * step, replay or not), the first press completes it and the second advances. No press is ever swallowed.
 */
describe("landing entry points: no press is swallowed", () => {
    const LONG = "This is a fairly long line of dialogue that takes a while to type out on the screen for the reader.";
    const cmds: Cmd[] = [
        { kind: "text", text: "one" },
        { kind: "text", text: LONG },
        { kind: "text", text: "three" },
    ];
    const line = () => document.querySelector("[data-story-line-revealed]")?.textContent ?? "";
    const mount = (props: Partial<React.ComponentProps<typeof StoryReader>> = {}) =>
        render(
            <I18nProvider locale="en" available={[]} messages={{}}>
                <StoryReader script={tiny(cmds)} entry={null} groupName="Prologue" category="main" previous={null} next={null} {...props} />
            </I18nProvider>,
        );
    const landedOnLong = () => {
        advance(16);
        expect(LONG.startsWith(line())).toBe(true);
        expect(line().length).toBeLessThan(LONG.length);
        press();
        advance(16);
        expect(line()).toBe(LONG);
        press();
        advance(400);
        expect(line()).toBe("three");
    };
    const readToThree = () => {
        mount();
        press();
        advance(48);
        press();
        advance(48);
        press();
        advance(16);
        press();
        advance(16);
        press();
        advance(400);
        expect(line()).toBe("three");
    };

    it("a deep link by line (?line=)", () => {
        mount({ initialLine: 2 });
        landedOnLong();
    });

    it("a deep link by halt (?halt=)", () => {
        mount({ initialHalt: 1 });
        landedOnLong();
    });

    it("Back", () => {
        readToThree();
        press("ArrowLeft");
        landedOnLong();
    });

    it("a saved position, resumed from the resume card", () => {
        readToThree();
        press("ArrowLeft");
        advance(48);
        cleanup();
        drawn = new Drawn();
        mount();
        advance(48);
        press();
        landedOnLong();
    });

    it("a backlog jump", () => {
        readToThree();
        press("l");
        advance(48);
        const row = [...document.querySelectorAll<HTMLElement>("[data-story-backlog-row]")].find((r) => (r.textContent ?? "").includes("fairly long"));
        act(() => {
            row?.click();
        });
        landedOnLong();
    });

    it("Read again from the end card starts fresh: the first line types and one press completes it", () => {
        readToThree();
        press();
        advance(48);
        press();
        advance(48);
        const again = [...document.querySelectorAll<HTMLButtonElement>('[data-story-card="end"] button')][0];
        act(() => {
            again?.click();
        });
        advance(16);
        expect("one".startsWith(line())).toBe(true);
        const typed = line() === "one";
        press();
        advance(16);
        if (!typed) {
            expect(line()).toBe("one");
            press();
            advance(16);
        }
        expect(LONG.startsWith(line())).toBe(true);
    });
});

describe("a looping camera shake across landings (act15d0_01_end line 28)", () => {
    const cmds: Cmd[] = [
        { kind: "text", text: "a" },
        { kind: "camerashake", args: { xstrength: "30", ystrength: "30" } },
        { kind: "text", text: "b" },
        { kind: "text", text: "c" },
        { kind: "camerashake", args: { stop: "true" } },
        { kind: "text", text: "d" },
    ];
    const shakes = () => {
        let moved = false;
        for (let n = 0; n < 20; n++) {
            advance(16);
            if ((document.querySelector<HTMLElement>("[data-story-panel-avg]")?.style.translate ?? "") !== "") moved = true;
        }
        return moved;
    };
    const mount = (initialLine?: number) =>
        render(
            <I18nProvider locale="en" available={[]} messages={{}}>
                <StoryReader script={tiny(cmds)} entry={null} groupName="Prologue" category="main" previous={null} next={null} initialLine={initialLine} />
            </I18nProvider>,
        );

    it("Back inside the span keeps shaking", () => {
        read(cmds);
        expect(document.querySelector("[data-story-line-revealed]")?.textContent).toBe("b");
        expect(shakes()).toBe(true);
        press();
        advance(48);
        expect(document.querySelector("[data-story-line-revealed]")?.textContent).toBe("c");
        press("ArrowLeft");
        advance(200);
        expect(document.querySelector("[data-story-line-revealed]")?.textContent).toBe("b");
        expect(shakes()).toBe(true);
    });

    it("a deep link inside the span shakes; one after the `stop` does not", () => {
        mount(4);
        expect(shakes()).toBe(true);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        mount(6);
        expect(shakes()).toBe(false);
    });
});

describe("8b. [interlude] on the renderer clock (`CutinController.RunCutin`)", () => {
    const WIN = (extra: Record<string, string> = {}) => ({ kind: "interlude", args: { channel: "1", maskid: "ui_cutin_mask_horizon", size: "300,300", ...extra } });
    const MOVE = (extra: Record<string, string> = {}) => ({ kind: "interlude", args: { channel: "1", type: "1", name: "cg", pfrom: "-100,0", pto: "100,0", duration: "2", ...extra } });
    const part = (pick: (l: DrawnLeaf) => boolean) => leaves().find(pick);
    // The image's centre in the content rect's own px, from the content's top-left corner (the back fill's origin).
    const left = () => {
        const img = part((l) => l.tags.interludeImage !== undefined);
        const back = part((l) => l.key === "interlude:1:back");
        return img && back ? apply(img.world, 0, 0)[0] - apply(back.world, 0, 0)[0] : Number.NaN;
    };
    const windowAlpha = () => (part((l) => l.key === "interlude:1:back")?.byte ?? Number.NaN) / 255;

    it("style 1 opens with a 3 s fade (`DOFade(1, 3)`) that keeps its clock across a tap", () => {
        read([{ kind: "text", text: "a" }, WIN({ style: "1" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        press();
        advance(30);
        press();
        advance(1200);
        expect(windowAlpha()).toBeGreaterThan(0.5);
        expect(windowAlpha()).toBeLessThan(0.95);
        advance(1600);
        expect(windowAlpha()).toBe(1);
    });

    it("a wait skip finishes a blocking element move; one the skip had not reached runs its own time from the skip", () => {
        read([{ kind: "text", text: "a" }, WIN(), MOVE({ duration: "8", block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(32);
        expect(left()).toBeGreaterThan(200);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        read([{ kind: "text", text: "a" }, WIN(), { kind: "delay", args: { time: "5" } }, MOVE({ block: "true" }), { kind: "text", text: "b" }]);
        enter(2500);
        press();
        advance(1000);
        const mid = left();
        advance(1200);
        expect(left()).toBeGreaterThan(mid);
    });

    it("a landing shows the window settled; reduced motion moves at once", () => {
        read([{ kind: "text", text: "a" }, WIN(), MOVE({ duration: "6" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        const settled = left();
        advance(1000);
        expect(left()).toBe(settled);
        cleanup();
        window.localStorage.clear();
        drawn = new Drawn();
        reduce();
        read([{ kind: "text", text: "a" }, WIN(), MOVE({ duration: "6" }), { kind: "text", text: "b" }]);
        enter(48);
        const now = left();
        advance(1000);
        expect(left()).toBe(now);
    });
});

describe("[avgdisplay(style=animekv)] entry on the renderer clock (`PlayEntry` 2.8.01)", () => {
    const kv = (extra: Record<string, string>, name = "kv") => ({ kind: "avgdisplay", args: { id: name, name, slot: "cgover", style: "animekv", entryfrom: "0", entryto: "1", ...extra } });
    const scrub = (name = "kv") => kvProbe[name]?.(Date.now()).t ?? Number.NaN;
    const settle = async () => {
        await act(async () => {
            await Promise.resolve();
        });
    };

    beforeEach(() => {
        for (const k of Object.keys(kvProbe)) delete kvProbe[k];
    });

    it("a tap to the next halt mid-entry: the scrub keeps its own clock, eased OutQuad", async () => {
        read([{ kind: "text", text: "a" }, kv({ duration: "2" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(300);
        await settle();
        press();
        advance(700);
        expect(scrub()).toBeGreaterThan(0.7);
        expect(scrub()).toBeLessThan(0.85);
        advance(1100);
        expect(scrub()).toBe(1);
    });

    it("a wait skip finishes a blocking entry and leaves a non-blocking one running", async () => {
        read([{ kind: "text", text: "a" }, kv({ duration: "8" }, "free"), kv({ duration: "8", block: "true" }, "held"), { kind: "text", text: "b" }]);
        enter(2000);
        await settle();
        expect(scrub("held")).toBeGreaterThan(0.4);
        expect(scrub("held")).toBeLessThan(0.5);
        press();
        advance(32);
        expect(scrub("held")).toBe(1);
        expect(scrub("free")).toBeGreaterThan(0.4);
        expect(scrub("free")).toBeLessThan(0.5);
        advance(2000);
        expect(scrub("free")).toBeGreaterThan(0.7);
        expect(scrub("free")).toBeLessThan(0.8);
    });

    it("a non-blocking entry, then a skipped [delay]: the skip ends the delay only and the entry runs on", async () => {
        read([{ kind: "text", text: "a" }, kv({ duration: "8" }), { kind: "delay", args: { time: "8" } }, { kind: "text", text: "b" }]);
        enter(2000);
        await settle();
        expect(scrub()).toBeGreaterThan(0.4);
        expect(scrub()).toBeLessThan(0.5);
        press();
        advance(32);
        expect(scrub()).toBeGreaterThan(0.4);
        expect(scrub()).toBeLessThan(0.5);
        advance(2000);
        expect(scrub()).toBeGreaterThan(0.7);
        expect(scrub()).toBeLessThan(0.8);
    });

    it("the same shape with a background fade: the skipped [delay] leaves the fade running", () => {
        read([
            { kind: "text", text: "a" },
            { kind: "background", args: { image: "bg", fadetime: "8" } },
            { kind: "delay", args: { time: "8" } },
            { kind: "text", text: "b" },
        ]);
        enter(2000);
        press();
        advance(32);
        expect(shown("background", "/bg.png")).toBeGreaterThan(0.2);
        expect(shown("background", "/bg.png")).toBeLessThan(0.3);
        advance(2000);
        expect(shown("background", "/bg.png")).toBeGreaterThan(0.45);
        expect(shown("background", "/bg.png")).toBeLessThan(0.55);
    });

    it("a landing by Back shows the entry at its `to`", async () => {
        read([{ kind: "text", text: "a" }, kv({ duration: "6", entryto: "0.75" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(100);
        press();
        advance(30);
        press();
        advance(100);
        press("ArrowLeft");
        advance(48);
        await settle();
        expect(scrub()).toBe(0.75);
    });

    it("reduced motion applies the entry's end at once", async () => {
        reduce();
        read([{ kind: "text", text: "a" }, kv({ duration: "4" }), { kind: "text", text: "b" }]);
        enter(48);
        await settle();
        expect(scrub()).toBe(1);
        expect(kvProbe.kv?.(Date.now()).held).toBe(true);
    });

    it("autoplay runs on the stage simulation: a tap keeps its epoch, a landing by Back starts a new one", async () => {
        read([{ kind: "text", text: "a" }, kv({ duration: "6" }), { kind: "text", text: "b" }, { kind: "text", text: "c" }]);
        enter(100);
        await settle();
        const first = kvProbe.kv?.(Date.now());
        expect(first?.held).toBe(false);
        expect(first?.epoch).toBeDefined();
        press();
        advance(100);
        expect(kvProbe.kv?.(Date.now()).epoch).toBe(first?.epoch);
        press("ArrowLeft");
        advance(48);
        await settle();
        expect(kvProbe.kv?.(Date.now()).epoch).not.toBe(first?.epoch);
    });
});
