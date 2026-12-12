// Raw-case (command, key, uses) census of one server's story corpus, the fixture `clientKeys.census.test.ts` reads:
// `bun scripts/client-key-census.ts <gamedata/story dir> <server> <resource version> <out.json>`.
// Lines parse as `AVGParser` reads them: the command name lowercased, every argument key in its written case.
import { execSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const COMMAND = /^\[\s*(?:(.*?)\((.*)\)|(?:([.|\w]*)|(.*)))\s*\]\s*(.*)/;

function splitArgs(s: string): string[] {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    let escaped = false;
    for (const c of s) {
        if (escaped) {
            cur += c;
            escaped = false;
            continue;
        }
        if (c === "\\" && quoted) {
            cur += c;
            escaped = true;
            continue;
        }
        if (c === '"') quoted = !quoted;
        if (c === "," && !quoted) {
            out.push(cur);
            cur = "";
            continue;
        }
        cur += c;
    }
    if (cur.trim() !== "") out.push(cur);
    return out;
}

export function censusOf(texts: Iterable<string>): Array<[string, string, number]> {
    const counts = new Map<string, number>();
    for (const text of texts)
        for (const raw of text.replace(/^﻿/, "").split("\n")) {
            const line = raw.trim();
            if (!line.startsWith("[")) continue;
            const m = COMMAND.exec(line);
            if (!m) continue;
            const name = (m[3] || m[1] || "dialog").toLowerCase();
            const args = m[2] ?? m[4];
            if (!args) continue;
            for (const piece of splitArgs(args)) {
                const key = (piece.includes("=") ? piece.slice(0, piece.indexOf("=")) : piece).trim();
                if (key === "") continue;
                const k = `${name}\u0000${key}`;
                counts.set(k, (counts.get(k) ?? 0) + 1);
            }
        }
    return [...counts]
        .map(([k, n]) => [...(k.split("\u0000") as [string, string]), n] as [string, string, number])
        .sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
}

function* walk(dir: string): Generator<string> {
    for (const name of readdirSync(dir).sort()) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) yield* walk(p);
        else if (name.endsWith(".txt")) yield readFileSync(p, "utf8");
    }
}

if (import.meta.main) {
    const [dir, server, resVersion, out] = process.argv.slice(2);
    if (!dir || !server || !resVersion || !out) {
        console.error("usage: bun scripts/client-key-census.ts <story dir> <server> <resource version> <out.json>");
        process.exit(2);
    }
    const rows = censusOf(walk(dir));
    const fixture = { source: `${server.toUpperCase()} gamedata/story raw-case census of argument keys`, server, resVersion, generated: new Date().toISOString().slice(0, 10), rows };
    writeFileSync(out, `${JSON.stringify(fixture)}\n`);
    execSync(`bunx biome format --write --no-errors-on-unmatched "${out}"`, { stdio: "ignore" });
    console.log(server, rows.length, rows.reduce((s, r) => s + r[2], 0));
}
