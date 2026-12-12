import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import cn from "./__fixtures__/client_key_census_cn.json";
import en from "./__fixtures__/client_key_census_en.json";
import jp from "./__fixtures__/client_key_census_jp.json";
import { clientArgs, clientCommands } from "./args";
import { scriptOf } from "./book/fixtures";
import { sectionOf } from "./book/walk";
import { CLIENT_KEYS } from "./clientKeys";
import { type LiteralSource, renderClientKeys } from "./clientKeysSource";
import literals from "./clientLiterals.json";

describe("clientKeys.ts is generated", () => {
    it("is exactly what `scripts/client-keys.ts` renders from `clientLiterals.json`", () => {
        expect(renderClientKeys(literals as Record<string, LiteralSource[]>)).toBe(readFileSync(join(import.meta.dirname, "clientKeys.ts"), "utf8"));
    });

    it("every literal names the build and executor it was read from", () => {
        for (const [cmd, sources] of Object.entries(literals as Record<string, LiteralSource[]>))
            for (const s of sources) {
                expect(s.build, cmd).toMatch(/^(EN 36\.7\.22|CN 2\.8\.01)$/);
                expect(s.executor.length, cmd).toBeGreaterThan(0);
            }
    });
});

// KR's census is identical to JP's (and, on resource 26-11-23/26, to EN's). Regenerate with `scripts/client-key-census.ts`.
const SERVERS = { en, cn, jp } as unknown as Record<string, { resVersion: string; generated: string; rows: Array<[string, string, number]> }>;

const MAX_AGE_DAYS = 60;

// Commands the client table knows that a server's corpus does not use yet, while another server's does.
const ABSENT: Record<string, string[]> = { en: ["glitchtween", "stickertween"], jp: ["glitchtween", "stickertween"], cn: [] };

// A pair written this many times or more that the table drops must be named below with the literal the client reads.
const THRESHOLD = 2;

// Wrong-case keys the client's case-sensitive Dictionary never sees: [command, written, client literal].
const WRONG_CASE: Array<[string, string, string]> = [
    ["playsound", "Delay", "delay"],
    ["imagetween", "yfrom", "yFrom"],
    ["largebgtween", "xfrom", "xFrom"],
    ["imagetween", "xfrom", "xFrom"],
    ["backgroundtween", "yScaleto", "yScaleTo"],
    ["delay", "TIME", "time"],
    ["imagetween", "yTO", "yTo"],
    ["background", "xscale", "xScale"],
    ["backgroundtween", "xfrom", "xFrom"],
    ["backgroundtween", "yfrom", "yFrom"],
    ["cgitem", "aFrom", "afrom"],
    ["cgitem", "aTo", "ato"],
    ["imagetween", "yScaleto", "yScaleTo"],
    ["imagetween", "yto", "yTo"],
    ["largebgtween", "yfrom", "yFrom"],
    ["imagetween", "xto", "xTo"],
];

const kept = (kind: string, key: string, exact = true) => Object.keys(clientArgs(kind, { [key]: "1" }, exact)).length === 1;

describe("the client key table against the raw-case EN corpus census", () => {
    for (const [server, census] of Object.entries(SERVERS)) {
        it(`${server}: keeps every corpus pair whose key the client reads, and drops only the named wrong-case ones`, () => {
            const wrong = new Set(WRONG_CASE.map(([c, k]) => `${c} ${k}`));
            const unexpected: string[] = [];
            let checked = 0;
            for (const [kind, key, count] of census.rows) {
                const lits = (CLIENT_KEYS as Record<string, readonly string[]>)[kind];
                if (!lits?.some((l) => l.toLowerCase() === key.toLowerCase())) continue;
                checked += count;
                if (!kept(kind, key) && count >= THRESHOLD && !wrong.has(`${kind} ${key}`)) unexpected.push(`${kind} ${key} x${count}`);
            }
            expect(unexpected).toEqual([]);
            expect(checked).toBeGreaterThan(1_000_000);
        });
    }

    it(`each census names its resource version and is at most ${MAX_AGE_DAYS} days old`, () => {
        for (const [server, census] of Object.entries(SERVERS)) {
            expect(census.resVersion, server).toMatch(/^\d{2}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/);
            const age = (Date.now() - Date.parse(census.generated)) / 86_400_000;
            expect(age, `${server} census generated ${census.generated}`).toBeLessThanOrEqual(MAX_AGE_DAYS);
        }
    });

    it("every command the client table knows and some corpus uses is in every census, or named absent from it", () => {
        const known = new Set(Object.keys(CLIENT_KEYS));
        const used = (c: { rows: Array<[string, string, number]> }) => new Set(c.rows.map(([k]) => k).filter((k) => known.has(k)));
        const all = new Set(Object.values(SERVERS).flatMap((c) => [...used(c)]));
        for (const [server, census] of Object.entries(SERVERS)) expect([...all].filter((k) => !used(census).has(k)).sort(), server).toEqual(ABSENT[server]);
    });

    it("the CN census carries the 2.8.01 commands and keys its corpus uses", () => {
        const rows = new Map((cn as unknown as { rows: Array<[string, string, number]> }).rows.map(([k, key, n]) => [`${k} ${key}`, n]));
        expect([rows.get("stickertween id"), rows.get("spellsticker id"), rows.get("charslot xscale"), rows.get("charslot angle")]).toEqual([60, 17, 28, 8]);
    });

    it("the highest-traffic literals survive: character/charslot `name`, `focus`, `slot`, playsound `key`", () => {
        for (const [kind, key] of [
            ["character", "name"],
            ["character", "focus"],
            ["charslot", "name"],
            ["charslot", "slot"],
            ["playsound", "key"],
            ["background", "xScale"],
        ])
            expect(kept(kind, key), `${kind} ${key}`).toBe(true);
    });

    it("every named wrong-case key is dropped, its client literal is kept, and both are in the census", () => {
        const seen = new Set(Object.values(SERVERS).flatMap((c) => c.rows.map(([k, key]) => `${k} ${key}`)));
        for (const [kind, written, lit] of WRONG_CASE) {
            expect(seen.has(`${kind} ${written}`), `${kind} ${written}`).toBe(true);
            expect(kept(kind, written), `${kind} ${written}`).toBe(false);
            expect(kept(kind, lit), `${kind} ${lit}`).toBe(true);
            expect(kept(kind, written, false), `${kind} ${written} (no keyCase)`).toBe(true);
        }
    });
});

describe("keyCase reaches every reader", () => {
    const cmds = [{ kind: "playsound", args: { key: "$s", Delay: "1" }, line: 1 }];

    it('clientCommands drops a wrong-case key only when the payload says `keyCase: "exact"`', () => {
        expect(clientCommands(cmds, "exact")[0].args).toEqual({ key: "$s" });
        expect(clientCommands(cmds, undefined)[0].args).toEqual({ key: "$s", delay: "1" });
    });

    it("the book walk follows keyCase: `[decision Options=]` is not the client's `options`", () => {
        const cmd: [string, Record<string, string>] = ["decision", { Options: "A;B", Values: "1;2" }];
        const opts = { nickname: "Doctor", images: "cg+bg", branches: "all" } as const;
        const exact = sectionOf(scriptOf("s", [cmd]), null, opts);
        const old = sectionOf({ ...scriptOf("s", [cmd]), keyCase: undefined }, null, opts);
        expect(JSON.stringify(exact.blocks)).not.toContain('"A"');
        expect(JSON.stringify(old.blocks)).toContain("A");
    });
});
