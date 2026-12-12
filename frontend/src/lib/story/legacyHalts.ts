/** The frozen halt numbering of the reader deployed before 2026-12-01 (619e162e9), which every saved position and `?halt=` link counts in.
 * A walk of that engine's halt rules alone, so no change to the reader can move it; `legacyHalts.test.ts` pins it. */
import type { StoryScript } from "#/types/generated/StoryScript";
import { bool, clientArgs, num } from "./args";
import { CANVAS_H, CANVAS_W } from "./canvas";

// That build's parser folded these misspelt names and lowercased every key, dropping none; the parser no longer does either.
const PRODUCTION_FOLDS: Readonly<Record<string, string>> = {
    palysound: "playsound",
    plysound: "playsound",
    delya: "delay",
    delau: "delay",
    delat: "delay",
    daley: "delay",
    dealy: "delay",
    dalay: "delay",
    delayt: "delay",
    delay9ti: "delay",
    stopmucis: "stopmusic",
    musicvolune: "musicvolume",
    dialo: "dialog",
    dialogs: "dialog",
    charslsot: "charslot",
    chaa: "character",
};

export function legacyHaltLines(script: StoryScript, videos: boolean | undefined, choices: Readonly<Record<number, string>>): number[] {
    const out: number[] = [];
    const stickers = new Set<string>();
    let skipping = false;
    let ordinal = -1;
    let chosen: string | undefined;
    for (const cmd of script.commands) {
        const kind = PRODUCTION_FOLDS[cmd.kind] ?? cmd.kind;
        const a = clientArgs(kind, cmd.args, false);
        if (kind === "predicate") {
            const raw = (a.references ?? "").trim();
            skipping =
                chosen === undefined || raw === ""
                    ? false
                    : !raw
                          .split(";")
                          .map((s) => s.trim())
                          .includes(chosen);
            continue;
        }
        if (kind === "decision") {
            skipping = false;
            const values = (a.values ?? "").split(";").map((s) => s.trim());
            if (values.length === 1 && values[0] === "") continue;
            ordinal += 1;
            const wanted = choices[ordinal];
            chosen = wanted !== undefined && values.includes(wanted) ? wanted : values[0];
            out.push(cmd.line);
            continue;
        }
        if (skipping) continue;
        const text = (cmd.text ?? "").trim();
        switch (kind) {
            case "video": {
                if (videos === false) break;
                const res = (a.res ?? "").trim();
                const sources = res === "" ? undefined : script.assets.videos?.[res];
                if (sources && (sources.webmUrl !== undefined || sources.mp4Url !== undefined)) out.push(cmd.line);
                break;
            }
            case "name":
            case "multiline":
            case "text":
            case "narration":
                out.push(cmd.line);
                break;
            case "dialog":
            case "voicewithin":
                if (text !== "") out.push(cmd.line);
                break;
            case "subtitle": {
                if (a.text === undefined) break;
                const x = num(a.x, 0);
                const y = num(a.y, 0);
                if (x >= 0 && x <= CANVAS_W && y >= 0 && y <= CANVAS_H) out.push(cmd.line);
                break;
            }
            case "sticker": {
                const id = a.id ?? "st";
                if (a.text === undefined || (stickers.has(id) && !bool(a.multi, false))) {
                    stickers.delete(id);
                    break;
                }
                stickers.add(id);
                out.push(cmd.line);
                break;
            }
            case "stickerclear":
                stickers.clear();
                break;
        }
    }
    return out;
}
