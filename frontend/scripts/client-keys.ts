import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { renderClientKeys } from "../src/lib/story/clientKeysSource";

const dir = resolve(import.meta.dirname, "../src/lib/story");
writeFileSync(join(dir, "clientKeys.ts"), renderClientKeys(JSON.parse(readFileSync(join(dir, "clientLiterals.json"), "utf8"))));
