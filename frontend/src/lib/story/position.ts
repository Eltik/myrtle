/** A saved position: `halt`/`reach` in the frozen legacy numbering (`legacyHalts.ts`), `line`/`reachLine` as script lines.
 * A line is trusted only while it agrees with its halt under either cutscene setting; writing stores both. */
import type { StoryScript } from "#/types/generated/StoryScript";
import { createEngine } from "./engine";
import { legacyHaltLines } from "./legacyHalts";
import type { StoryPosition } from "./progress";

export interface PathTables {
    legacy: readonly number[];
    current: readonly number[];
    otherLegacy?: readonly number[];
}

function currentHaltLines(script: StoryScript, nickname: string, videos: boolean | undefined, choices: Readonly<Record<number, string>>): number[] {
    const e = createEngine(script, { nickname, videos });
    const out: number[] = [];
    let ordinal = 0;
    let r = e.step();
    for (let guard = 0; r.halt.kind !== "end" && guard <= e.totalHalts + script.commands.length; guard++) {
        out.push(r.line ?? 0);
        if (r.halt.kind === "decision") {
            r = e.step(choices[ordinal]);
            ordinal += 1;
        } else r = e.step();
    }
    return out;
}

export function pathTables(script: StoryScript, nickname: string, videos: boolean | undefined, choices: Readonly<Record<number, string>>): PathTables {
    const legacy = legacyHaltLines(script, videos, choices);
    const other = legacyHaltLines(script, videos === false ? undefined : false, choices);
    const t: PathTables = { legacy, current: currentHaltLines(script, nickname, videos, choices) };
    return other.length === legacy.length ? t : { ...t, otherLegacy: other };
}

export function legacyHaltAt(legacy: readonly number[], line: number): number {
    let at = 0;
    for (let i = 0; i < legacy.length && legacy[i] <= line; i++) at = i;
    return at;
}

export function lineAgrees(legacy: readonly number[], halt: number, line: number): boolean {
    if (legacy.length === 0) return halt === 0;
    if (!(halt >= 0 && halt < legacy.length)) return false;
    const next = legacy[halt + 1];
    return (halt === 0 || legacy[halt] <= line) && (next === undefined || next > line);
}

/** The script line a stored halt names: its line when that agrees under either cutscene setting, else this device's legacy halt's own; past the last halt, past every line. */
export function storedLine(legacy: readonly number[], halt: number, line: number | undefined, otherLegacy?: readonly number[]): number {
    if (line !== undefined && (lineAgrees(legacy, halt, line) || (otherLegacy !== undefined && lineAgrees(otherLegacy, halt, line)))) return line;
    if (halt >= legacy.length) return Number.POSITIVE_INFINITY;
    return legacy[Math.max(0, halt)] ?? 0;
}

export function currentHaltAt(current: readonly number[], line: number): number {
    const at = current.findIndex((l) => l >= line);
    return at >= 0 ? at : Math.max(0, current.length - 1);
}

export function resolvePosition(t: PathTables, p: Pick<StoryPosition, "halt" | "reach" | "line" | "reachLine">): { halt: number; reach?: number } {
    const halt = currentHaltAt(t.current, storedLine(t.legacy, p.halt, p.line, t.otherLegacy));
    if (p.reach === undefined && p.reachLine === undefined) return { halt };
    const reach = currentHaltAt(t.current, storedLine(t.legacy, p.reach ?? p.halt, p.reachLine, t.otherLegacy));
    return reach > halt ? { halt, reach } : { halt };
}

interface StoredPoint {
    halt: number;
    line: number;
    reach?: number;
    reachLine?: number;
}

export function storePosition(t: PathTables, halt: number, reach?: number): StoredPoint {
    const line = t.current[halt] ?? t.current.at(-1) ?? 0;
    const out: StoredPoint = { halt: legacyHaltAt(t.legacy, line), line };
    if (reach === undefined || reach <= halt) return out;
    const reachLine = t.current[reach] ?? t.current.at(-1) ?? line;
    if (reachLine <= line) return out;
    const legacyReach = legacyHaltAt(t.legacy, reachLine);
    return { ...out, ...(legacyReach > out.halt ? { reach: legacyReach } : {}), reachLine };
}
