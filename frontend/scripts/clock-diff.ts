// Production-vs-branch differential: `bun scripts/clock-diff.ts <dir of parsed story JSON> [--counts]`.
// Plays every script through the production engine (`BASE`, read from git into a temp dir, never checked in) and through this
// tree's engine plus renderer clock, aligns halts by line and occurrence, and sorts every difference into a class of intended
// change below. Exit 1 on any unclassified difference or a class count outside its tolerance. After this branch lands, set
// BASE to the commit the comparison should be against (the last deployed one); the table then lists what that deploy changes.
import { execSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const BASE = "619e162e9fc804b8ec3da08c4117cad989e05d9c";
const HERE = resolve(import.meta.dirname, "..");

interface Class {
    name: string;
    /** The client fact behind the change. */
    routine: string;
    match: (key: string) => boolean;
    halts: number;
}

const k = (re: RegExp) => (key: string) => re.test(key);
// Expected halt counts over the EN corpus (1,952 files); tolerance is the larger of 3 halts and 0.5%.
const CLASSES: Class[] = [
    { name: "curtains: one per direction, several at once", routine: "_curtainWidgets lookup in _ExecuteCurtain", match: k(/^curtain$/), halts: 3790 },
    { name: "slot offset: a named [charslot], a char_empty slot, a running move or an exit keep it", routine: "_UpdateSeqWithParam; Set; exit", match: k(/^slot\.[lmr]\.pos$/), halts: 5148 },
    { name: "slot lighting: focus=-1 dims; same-frame charslot keeps a slot lit; a blocking one ends the batch", routine: "_ExecuteCharacter focus; _UpdateSeqWithParam, CharSlot.Set; _ExecuteCharSlot batch end", match: k(/^slot\.[lmr]\.lit$/), halts: 2970 },
    { name: "slot presence: name2 alone takes the right slot; exits stay off stage; a bare [charslot] clears at its tween's end", routine: "_ExecuteCharacter; _DoCleanSlot", match: k(/^slot\.[lmr]$/), halts: 1860 },
    { name: "slot alpha: a named [charslot] fades 0 to 1 when either alpha is below 0", routine: "_UpdateSeqWithParam", match: k(/^slot\.[lmr]\.alpha$/), halts: 154 },
    { name: "slot scale: loading an image copies the hub's rect", routine: "AssignLocalSettings", match: k(/^slot\.[lmr]\.scale$/), halts: 5 },
    { name: "[multiline] appends until end=true", routine: "AppendText; _ResetMultiline", match: k(/^text$/), halts: 866 },
    { name: "layer pose: largebg/gridbg, tween to-values default to the live pose, case-exact keys", routine: "_ExecuteImageTween", match: k(/^(background|image)\.pose$/), halts: 1006 },
    { name: "layer presence", routine: "_ExecuteImage", match: k(/^(background|image)$/), halts: 48 },
    { name: "Grayscale keep=false clears when its tween ends", routine: "<_ExecuteCameraEffect>b__0", match: k(/^gray$/), halts: 692 },
    { name: "ColorInverse keep=false leaves 0", routine: "_EnableColorInverse", match: k(/^inverse$/), halts: 371 },
    { name: "blocker colour kept raw (clamped when drawn)", routine: "color32 at render", match: k(/^blocker$/), halts: 434 },
    { name: "[verticalbg] drawn", routine: "LargeBackgroundPanel", match: k(/^panels$/), halts: 176 },
    { name: "cut-ins: one per widget id, several at once", routine: "_ExecuteCharacterCutin", match: k(/^cutin$/), halts: 93 },
    { name: "audio: channels per key, bare stop and volume reach the default channel only", routine: "_PlayAudio; StopSound", match: k(/^audio$/), halts: 32 },
    { name: "halts: non-halting stickers and spellsticker", routine: "_ExecuteSticker block defaults", match: k(/^halt(Lost|Extra)$/), halts: 132 },
    { name: "box, speaker, subtitle and sticker text", routine: "DialogPanel; SubtitlePanel; StickerPanel", match: k(/^(dialogVisible|speaker|subtitle|stickers)$/), halts: 0 },
    { name: "location stamps play their 5 s clip (halts it is not over by the step clock): [animtextclean] runs no executor", routine: "2.8.01 GetExecutors (no animtextclean), CN/EN Lua hotfixes; InitView", match: k(/^stamps$/), halts: 1039 },
    { name: "spell stickers: the tap hides only the blocking one", routine: "2.8.01 _OnClicked, _ClearAll", match: k(/^spells$/), halts: 0 },
];

interface Pin {
    file: string;
    at: string;
    key: string;
    before: string;
    after: string;
}

/** Three sites per class, with the exact settled value each engine shows; a cause-level change there fails whatever the counts. */
const PINS: Pin[] = [
    {"file": "act10mini_level_act10mini_st01.json", "at": "246#1", "key": "slot.m.lit", "before": "true", "after": "false"},
    {"file": "act10mini_level_act10mini_st01.json", "at": "375#1", "key": "slot.m.lit", "before": "true", "after": "false"},
    {"file": "act10mini_level_act10mini_st01.json", "at": "379#1", "key": "slot.m.lit", "before": "true", "after": "false"},
    {"file": "act10mini_level_act10mini_st01.json", "at": "749#1", "key": "slot.l.pos", "before": "0,0", "after": "-300,0"},
    {"file": "act10mini_level_act10mini_st02.json", "at": "296#1", "key": "slot.m.pos", "before": "0,0", "after": "-50,0"},
    {"file": "act11mini_level_act11mini_st01.json", "at": "365#1", "key": "slot.r.pos", "before": "0,0", "after": "-200,0"},
    {"file": "act10mini_level_act10mini_st02.json", "at": "794#1", "key": "text", "before": "Eep! What are you bonking me for?", "after": "I—I don't have much idea myself...Eep! What are you bonking me for?"},
    {"file": "act11mini_level_act11mini_st01.json", "at": "59#1", "key": "text", "before": "Hands to yourself, bitch! I don't have a temperature!", "after": "Huh?Hands to yourself, bitch! I don't have a temperature!"},
    {"file": "act11mini_level_act11mini_st01.json", "at": "232#1", "key": "text", "before": "HE PISSES ME OFF SO", "after": "HE PISSES ME OFF SOHE PISSES ME OFF SO"},
    {"file": "act12d0_level_act12d0_st02.json", "at": "124#1", "key": "background.pose", "before": "-720,0,1,1", "after": "0,0,1,1"},
    {"file": "act12d0_level_act12d0_st02.json", "at": "126#1", "key": "background.pose", "before": "-720,0,1,1", "after": "0,0,1,1"},
    {"file": "act12d0_level_act12d0_st02.json", "at": "128#1", "key": "background.pose", "before": "-720,0,1,1", "after": "0,0,1,1"},
    {"file": "act12side_level_act12side_03_beg.json", "at": "300#1", "key": "blocker", "before": "1:1,1,1", "after": "1:255,255,255"},
    {"file": "act12side_level_act12side_09_end.json", "at": "26#1", "key": "blocker", "before": "1:1,1,1", "after": "1:255,255,255"},
    {"file": "act14side_level_act14side_08_beg.json", "at": "345#1", "key": "blocker", "before": "0.2:1,1,1", "after": "0.2:255,255,255"},
    {"file": "act12side_level_act12side_09_beg.json", "at": "338#1", "key": "slot.m", "before": "avg_1013_spchen_1#6", "after": "-"},
    {"file": "act12side_level_act12side_09_beg.json", "at": "338#1", "key": "slot.r", "before": "-", "after": "avg_1013_spchen_1#6"},
    {"file": "act12side_level_act12side_09_beg.json", "at": "340#1", "key": "slot.m", "before": "avg_1013_spchen_1#6", "after": "-"},
    {"file": "act14mini_level_act14mini_st05.json", "at": "97#1", "key": "curtain", "before": "4:0.2", "after": "0:0.2+2:0.05+4:0.2+6:0.05"},
    {"file": "act14mini_level_act14mini_st05.json", "at": "99#1", "key": "curtain", "before": "4:0.2", "after": "0:0.2+2:0.05+4:0.2+6:0.05"},
    {"file": "act14mini_level_act14mini_st05.json", "at": "106#1", "key": "curtain", "before": "4:0.2", "after": "0:0.2+2:0.05+4:0.2+6:0.05"},
    {"file": "act15mini_level_act15mini_st05.json", "at": "810#1", "key": "image", "before": "/textures/avg/imgs/asp_40_0/40_i01.png", "after": "/textures/avg/imgs/asp_40_0/40_i05.png"},
    {"file": "act15mini_level_act15mini_st05.json", "at": "811#1", "key": "image", "before": "/textures/avg/imgs/asp_40_0/40_i01.png", "after": "/textures/avg/imgs/asp_40_0/40_i05.png"},
    {"file": "act15mini_level_act15mini_st05.json", "at": "812#1", "key": "image", "before": "/textures/avg/imgs/asp_40_0/40_i01.png", "after": "/textures/avg/imgs/asp_40_0/40_i05.png"},
    {"file": "act22side_level_act22side_08_beg.json", "at": "248#1", "key": "slot.m.alpha", "before": "0.8", "after": "1"},
    {"file": "act22side_level_act22side_08_beg.json", "at": "252#1", "key": "slot.m.alpha", "before": "0.8", "after": "1"},
    {"file": "act22side_level_act22side_08_beg.json", "at": "260#1", "key": "slot.m.alpha", "before": "0.8", "after": "1"},
    {"file": "act25side_level_act25side_01_beg.json", "at": "64#1", "key": "slot.m.scale", "before": "1.4", "after": "1"},
    {"file": "act25side_level_act25side_01_beg.json", "at": "67#1", "key": "slot.m.scale", "before": "1.4", "after": "1"},
    {"file": "act25side_level_act25side_01_beg.json", "at": "79#1", "key": "slot.m.scale", "before": "1.4", "after": "1"},
    {"file": "act26side_level_act26side_st01.json", "at": "22#1", "key": "haltLost", "before": "halt", "after": "-"},
    {"file": "act26side_level_act26side_st01.json", "at": "26#1", "key": "haltLost", "before": "halt", "after": "-"},
    {"file": "act26side_level_act26side_st01.json", "at": "30#1", "key": "haltLost", "before": "halt", "after": "-"},
    {"file": "act26side_level_act26side_st01.json", "at": "49#1", "key": "audio", "before": "music:/audio/audio/sound_beta_2/music/act15d0d0/m_avg_suspenseful/m_avg_suspenseful_intro.ogg|/audio/audio/sound_beta_2/music/act15d0d0/m_avg_suspenseful/m_avg_suspenseful_loop.ogg,stopSound:warn3", "after": "music:/audio/audio/sound_beta_2/music/act15d0d0/m_avg_suspenseful/m_avg_suspenseful_intro.ogg|/audio/audio/sound_beta_2/music/act15d0d0/m_avg_suspenseful/m_avg_suspenseful_loop.ogg,sound:/audio/audio/sound_beta_2/btl_snd_2/b_ui_alarmenter.ogg:loop,stopMusic,stopSound:warn3"},
    {"file": "act31side_level_act31side_08_beg.json", "at": "432#1", "key": "audio", "before": "", "after": "sound:/audio/audio/sound_beta_2/avg_se_11/d_avg_glass.ogg"},
    {"file": "act33side_level_act33side_01_beg.json", "at": "12#1", "key": "audio", "before": "", "after": "stopMusic"},
    {"file": "act30side_level_act30side_07_beg.json", "at": "253#1", "key": "panels", "before": "-", "after": "/textures/avg/bg/avg_bkg_h1_45_0/45_i13R1.png,/textures/avg/bg/avg_bkg_h1_45_0/45_i13R2.png"},
    {"file": "act30side_level_act30side_07_beg.json", "at": "254#1", "key": "panels", "before": "-", "after": "/textures/avg/bg/avg_bkg_h1_45_0/45_i13R1.png,/textures/avg/bg/avg_bkg_h1_45_0/45_i13R2.png"},
    {"file": "act30side_level_act30side_07_beg.json", "at": "255#1", "key": "panels", "before": "-", "after": "/textures/avg/bg/avg_bkg_h1_45_0/45_i13R1.png,/textures/avg/bg/avg_bkg_h1_45_0/45_i13R2.png"},
    {"file": "act33side_level_act33side_st02.json", "at": "78#1", "key": "cutin", "before": "avg_4132_ascln_1#1$1", "after": "avg_npc_1311_1#1$1+avg_4132_ascln_1#1$1"},
    {"file": "act33side_level_act33side_st02.json", "at": "79#1", "key": "cutin", "before": "avg_4132_ascln_1#1$1", "after": "avg_npc_1311_1#1$1+avg_4132_ascln_1#1$1"},
    {"file": "act33side_level_act33side_st02.json", "at": "80#1", "key": "cutin", "before": "avg_4132_ascln_1#1$1", "after": "avg_npc_1311_1#1$1+avg_4132_ascln_1#1$1"},
    {"file": "act42side_level_act42side_03_beg.json", "at": "291#1", "key": "inverse", "before": "1", "after": "0"},
    {"file": "act42side_level_act42side_03_beg.json", "at": "292#1", "key": "inverse", "before": "1", "after": "0"},
    {"file": "act42side_level_act42side_03_beg.json", "at": "295#1", "key": "inverse", "before": "1", "after": "0"},
    {"file": "act46side_level_act46side_08_end.json", "at": "74#1", "key": "gray", "before": "1", "after": "0"},
    {"file": "act46side_level_act46side_08_end.json", "at": "76#1", "key": "gray", "before": "1", "after": "0"},
    {"file": "act46side_level_act46side_08_end.json", "at": "82#1", "key": "gray", "before": "1", "after": "0"},
    {"file": "act18mini_level_act18mini_st04.json", "at": "403#1", "key": "stamps", "before": "-", "after": "Interior of the Shard, Londinium"},
    {"file": "act18mini_level_act18mini_st04.json", "at": "404#1", "key": "stamps", "before": "-", "after": "Interior of the Shard, Londinium"},
    {"file": "act37side_level_act37side_01_beg.json", "at": "513#1", "key": "stamps", "before": "-", "after": "Atop Londinium's Walls"},
];

function extractBase(): string {
    const dir = mkdtempSync(join(tmpdir(), "clock-diff-"));
    const repo = process.env.CLOCK_DIFF_REPO ?? execSync("git rev-parse --show-toplevel", { cwd: HERE, encoding: "utf8" }).trim();
    execSync(`git archive ${BASE} frontend/src frontend/tsconfig.json frontend/package.json | tar -x -C "${dir}"`, { cwd: repo, stdio: ["ignore", "ignore", "inherit"] });
    symlinkSync(join(HERE, "node_modules"), join(dir, "frontend", "node_modules"));
    return join(dir, "frontend", "src");
}

const corpus = process.argv[2];
if (!corpus) {
    console.error("usage: bun scripts/clock-diff.ts <dir> [--counts]");
    process.exit(2);
}
const OLD = extractBase();
const O = await import(`${OLD}/lib/story/engine.ts`);
const N = await import(join(HERE, "src/lib/story/engine.ts"));
const { createSim, applyEvent, stepSim } = await import(join(HERE, "src/lib/story/clockSim.ts"));
const { foreOf } = await import(join(HERE, "src/lib/story/slotSim.ts"));
const { bodyPlate } = await import(join(HERE, "src/components/story/reader/StageSprites.tsx"));
const { CANVAS_W, SLOT_X } = await import(join(HERE, "src/lib/story/canvas.ts"));

type Pic = Record<string, string>;
// biome-ignore lint/suspicious/noExplicitAny: both engines' results are compared structurally, across two versions of the types.
type Any = any;
const r2 = (v: number) => Math.round(v * 100) / 100;
const r0 = (v: number) => Math.round(v);
const IDLE = 3600000;

function audioSig(effects: Any[]): string {
    return effects
        .filter((e) => e.kind !== "theater" && e.kind !== "cameraShake")
        .map((e) => (e.kind === "music" ? `music:${e.intro ?? ""}|${e.loop ?? ""}` : e.kind === "sound" ? `sound:${e.url}${e.loop ? ":loop" : ""}` : e.kind === "stopSound" ? `stopSound:${e.channel ?? ""}` : e.kind))
        .sort()
        .join(",");
}

function common(r: Any, st: Any, p: Pic): Pic {
    p.subtitle = st.subtitle?.text ?? "-";
    p.stickers = Object.entries(st.stickers).map(([key, v]: Any) => `${key}=${v.text}`).sort().join("|") || "-";
    p.dialogVisible = `${st.dialogVisible}`;
    p.speaker = r.halt.kind === "line" ? (r.halt.speaker ?? "") : r.halt.kind;
    p.text = r.halt.kind === "line" ? r.halt.text : r.halt.kind === "decision" ? r.halt.options.join("/") : "";
    p.panels = st.panels ? st.panels.urls.join(",") : "-";
    p.stamps = (Object.values(st.stamps ?? {}) as Any[]).filter((s) => (s.age ?? 0) < 5).map((s) => s.main).join("|") || "-";
    p.spells = (Object.values(st.spells ?? {}) as Any[]).filter((s) => !s.hidden).map((s) => `${s.style}:${s.main}`).join("|") || "-";
    return p;
}

function oldPic(r: Any): Pic {
    const st = r.timeline.at(-1).state;
    const p: Pic = {};
    for (const s of ["l", "m", "r"]) {
        const v = st.slots[s];
        const on = v && v.alpha > 0.01;
        p[`slot.${s}`] = on ? v.name : "-";
        if (on) Object.assign(p, { [`slot.${s}.pos`]: `${r0(v.x)},${r0(v.y)}`, [`slot.${s}.scale`]: `${r2(v.scale)}`, [`slot.${s}.alpha`]: `${r2(v.alpha)}`, [`slot.${s}.lit`]: `${v.lit}` });
    }
    for (const t of ["background", "image"]) {
        const l = st[t];
        p[t] = l ? l.url : "-";
        if (l) p[`${t}.pose`] = `${r0(l.x)},${r0(l.y)},${r2(l.xScale)},${r2(l.yScale)}`;
    }
    const b = st.blocker;
    p.blocker = b.a > 0.001 ? `${r2(b.a)}:${r2(b.r)},${r2(b.g)},${r2(b.b)}` : "-";
    p.curtain = st.curtain && st.curtain.fill > 0 ? `${st.curtain.direction}:${r2(st.curtain.fill)}` : "-";
    p.gray = `${r2(st.effects.grayscale ?? 0)}`;
    p.inverse = `${r2(st.effects.colorInverse ?? 0)}`;
    p.cutin = st.cutin ? st.cutin.name : "-";
    return common(r, st, p);
}

function newPic(r: Any, sim: Any): Pic {
    const st = N.settled(r.timeline.at(-1).state);
    const p: Pic = {};
    for (const s of ["l", "m", "r"]) {
        const slot = sim.slots.slots[s];
        const fore = slot ? foreOf(slot) : undefined;
        let on = !!(fore?.enabled && fore.alpha > 0.01 && fore.sprite);
        if (on) {
            const plate = bodyPlate(fore.sprite);
            if (Math.abs(SLOT_X[s] + slot.x + plate.x) >= CANVAS_W / 2 + plate.w / 2) on = false;
        }
        p[`slot.${s}`] = on ? fore.name : "-";
        if (on) Object.assign(p, { [`slot.${s}.pos`]: `${r0(slot.x)},${r0(slot.y)}`, [`slot.${s}.scale`]: `${r2(fore.scale)}`, [`slot.${s}.alpha`]: `${r2(fore.alpha)}`, [`slot.${s}.lit`]: `${fore.rgb > 0.75}` });
    }
    for (const t of ["background", "image"]) {
        const front = sim.layers[t].front;
        const has = front && front.alpha > 0;
        p[t] = has ? front.url : "-";
        if (has) p[`${t}.pose`] = `${r0(front.pose.x)},${r0(front.pose.y)},${r2(front.pose.xScale)},${r2(front.pose.yScale)}`;
    }
    const b = sim.blocker.value;
    p.blocker = b.a > 0.001 ? `${r2(b.a)}:${r2(b.r)},${r2(b.g)},${r2(b.b)}` : "-";
    const cs = Object.entries(sim.curtains)
        .filter(([, c]: Any) => c.fill > 0 && c.alpha > 0)
        .map(([d, c]: Any) => `${d}:${r2(c.fill)}`);
    p.curtain = cs.length ? cs.join("+") : "-";
    p.gray = `${r2(sim.gray.value)}`;
    p.inverse = `${r2(st.effects.colorInverse ?? 0)}`;
    const cut = Object.values(st.cutins ?? {}).filter((c: Any) => !c.closing) as Any[];
    p.cutin = cut.length ? cut.map((c) => c.name).join("+") : "-";
    return common(r, st, p);
}

function play(engine: Any, withSim: boolean): Map<string, { pic: Pic; audio: string }> {
    const out = new Map<string, { pic: Pic; audio: string }>();
    const sim = withSim ? createSim({ dialog: false }) : null;
    const seen: Record<number, number> = {};
    let t = 0;
    let audio: Any[] = [];
    for (let r = engine.begin ? engine.begin() : engine.step(), g = 0; g < 100000; r = engine.step(), g++) {
        if (sim) {
            for (const e of r.clock) applyEvent(sim, e, t + e.at * 1000);
            t += IDLE;
            stepSim(sim, t);
        }
        audio.push(...(r.effects ?? []));
        if (r.halt.kind === "end") break;
        const line = r.line ?? -1;
        seen[line] = (seen[line] ?? 0) + 1;
        out.set(`${line}#${seen[line]}`, { pic: sim ? newPic(r, sim) : oldPic(r), audio: audioSig(audio) });
        audio = [];
    }
    return out;
}

const counts = new Map<string, { halts: number; examples: string[] }>();
/** Every difference by site, so the pinned examples can be checked value for value. */
const seen = new Map<string, { cls: string; before: string; after: string }>();
const site = (f: string, at: string, key: string) => `${f}|${at}|${key}`;
const firstSites = new Map<string, Pin[]>();
function record(f: string, at: string, key: string, before: string, after: string): void {
    const cls = classOf(key);
    note(cls, `${f} ${at} [${before.slice(0, 60)}] -> [${after.slice(0, 60)}]`);
    seen.set(site(f, at, key), { cls, before, after });
    const pins = firstSites.get(cls) ?? [];
    if (pins.length < 3) pins.push({ file: f, at, key, before, after });
    firstSites.set(cls, pins);
}
const note = (cls: string, example: string) => {
    const c = counts.get(cls) ?? { halts: 0, examples: [] };
    c.halts++;
    if (c.examples.length < 4) c.examples.push(example);
    counts.set(cls, c);
};
const classOf = (key: string) => CLASSES.find((c) => c.match(key))?.name ?? `UNCLASSIFIED ${key}`;
let aligned = 0;
for (const f of readdirSync(corpus).filter((n) => n.endsWith(".json")).sort()) {
    const script = JSON.parse(readFileSync(join(corpus, f), "utf8"));
    const before = play(O.createEngine(script, { nickname: "D" }), false);
    const after = play(N.createEngine(script, { nickname: "D" }), true);
    for (const [at, o] of before) {
        const n = after.get(at);
        if (!n) {
            record(f, at, "haltLost", "halt", "-");
            continue;
        }
        aligned++;
        const keys = new Set([...Object.keys(o.pic), ...Object.keys(n.pic)]);
        if (o.audio !== n.audio) keys.add("audio");
        for (const key of keys) {
            const a = key === "audio" ? o.audio : o.pic[key];
            const b = key === "audio" ? n.audio : n.pic[key];
            if (a === b || a === undefined || b === undefined) continue;
            record(f, at, key, String(a), String(b));
        }
    }
    for (const at of after.keys()) if (!before.has(at)) record(f, at, "haltExtra", "-", "halt");
}

let failed = false;
console.log(JSON.stringify({ base: BASE, aligned }));
for (const c of CLASSES) {
    const got = counts.get(c.name)?.halts ?? 0;
    const tolerance = Math.max(3, Math.ceil(c.halts * 0.005));
    const ok = process.argv.includes("--counts") || Math.abs(got - c.halts) <= tolerance;
    if (!ok) failed = true;
    console.log(`${ok ? "ok  " : "FAIL"} ${String(got).padStart(6)} (expected ${c.halts} +-${tolerance}) ${c.name} [${c.routine}]`);
    if (!ok || process.argv.includes("--counts")) for (const x of counts.get(c.name)?.examples ?? []) console.log("       ", x);
}
for (const [name, c] of counts)
    if (name.startsWith("UNCLASSIFIED")) {
        failed = true;
        console.log(`FAIL ${c.halts} ${name}`);
        for (const x of c.examples) console.log("       ", x);
    }
if (process.argv.includes("--pins")) console.log(JSON.stringify([...firstSites.values()].flat(), null, 1));
for (const pin of PINS) {
    const got = seen.get(site(pin.file, pin.at, pin.key));
    if (got && got.before === pin.before && got.after === pin.after) continue;
    failed = true;
    console.log(`FAIL pinned ${pin.file} ${pin.at} ${pin.key}: expected [${pin.before}] -> [${pin.after}], got ${got ? `[${got.before}] -> [${got.after}]` : "no difference"}`);
}
process.exit(failed ? 1 : 0);
