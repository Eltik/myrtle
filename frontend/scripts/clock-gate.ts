// Full-corpus run of `clockGate`: `bun scripts/clock-gate.ts <dir of parsed story JSON>`; exits 1 on any disagreement.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clockGate } from "../src/lib/story/clockGate";

const dir = process.argv[2];
if (!dir) {
    console.error("usage: bun scripts/clock-gate.ts <dir>");
    process.exit(2);
}
const kinds: Record<string, { halts: number; files: Set<string>; examples: string[] }> = {};
let halts = 0;
let files = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    files++;
    const found = clockGate(JSON.parse(readFileSync(join(dir, f), "utf8")));
    for (const d of found) {
        halts++;
        const k = (kinds[d.kind] ??= { halts: 0, files: new Set(), examples: [] });
        k.halts++;
        k.files.add(f);
        if (k.examples.length < 5) k.examples.push(`${f} halt ${d.halt} line ${d.line ?? "-"}: ${d.detail}`);
    }
}
console.log(JSON.stringify({ files, disagreements: halts, kinds: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, { halts: v.halts, files: v.files.size }])) }));
for (const [k, v] of Object.entries(kinds)) for (const x of v.examples) console.log(k, "|", x);
process.exit(halts === 0 ? 0 : 1);
