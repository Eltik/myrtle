import {
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build, type Rolldown } from "vite";
import { afterAll, describe, expect, it } from "vitest";
import { PURE_BUILDERS } from "./core/endpoint";

const ENDPOINTS = join(import.meta.dirname, "endpoints");
const dir = mkdtempSync(join(tmpdir(), "treeshake-"));
const direct = join(dir, "direct.ts");
writeFileSync(
    direct,
    `import * as all from ${JSON.stringify(join(ENDPOINTS, "index.ts"))};\nexport const one = all.announcements.list;\n`,
);
// what a page writes: the barrel through the alias, with the client and the session code beside it
const app = join(dir, "app.ts");
writeFileSync(
    app,
    'import { api, endpoints } from "#/api";\nexport const one = api.query(endpoints.announcements.list);\n',
);
afterAll(() =>
    rmSync(dir, { recursive: true, force: true }),
);

/** Bundles a page that uses one endpoint, the way the app build does, and returns the code. */
async function bundle(
    pure: boolean,
    entry = direct,
): Promise<string> {
    const output = (await build({
        configFile: false,
        logLevel: "silent",
        resolve: {
            alias: [
                {
                    find: /^#\//,
                    replacement: `${join(import.meta.dirname, "..")}/`,
                },
            ],
        },
        build: {
            write: false,
            minify: true,
            lib: {
                entry,
                formats: ["es"],
                fileName: "entry",
            },
            rolldownOptions: {
                treeshake: pure
                    ? {
                          manualPureFunctions: [
                              ...PURE_BUILDERS,
                          ],
                      }
                    : {},
                // packages are not ours to count: only the repo's own code goes in
                external: (id) =>
                    !/^[./#]/.test(id) && !id.includes(":"),
            },
        },
    })) as Rolldown.RolldownOutput[];
    return output
        .flatMap((result) => result.output)
        .map((chunk) => ("code" in chunk ? chunk.code : ""))
        .join("\n");
}

const routes = (code: string) =>
    new Set(
        code.match(/["'`]\/[a-z][\w/{}*-]*["'`]/g) ?? [],
    );

describe("a page ships only the endpoints it uses", () => {
    it("keeps one endpoint out of 278 with the app's tree-shaking config", async () => {
        const code = await bundle(true);
        expect(code).toContain("/announcements");
        expect(routes(code).size).toBeLessThanOrEqual(2);
    }, 30_000);

    it("holds through `#/api`, the way pages import it", async () => {
        const code = await bundle(true, app);
        expect(code).toContain("/announcements");
        expect(routes(code).size).toBeLessThanOrEqual(6);
    }, 30_000);

    it("would ship the whole table without it, so the check above can fail", async () => {
        expect(
            routes(await bundle(false)).size,
        ).toBeGreaterThan(200);
        expect(
            routes(await bundle(false, app)).size,
        ).toBeGreaterThan(200);
    }, 30_000);

    it("finds the config in vite.config.ts", () => {
        expect(
            readFileSync(
                join(
                    import.meta.dirname,
                    "../../vite.config.ts",
                ),
                "utf8",
            ),
        ).toMatch(
            /manualPureFunctions:\s*\[\.\.\.PURE_BUILDERS\]/,
        );
    });

    it("sees every builder call by its own name: an alias would hide it from manualPureFunctions", () => {
        const aliased = readdirSync(join(ENDPOINTS, "impl"))
            .filter((file) => file.endsWith(".ts"))
            .filter((file) =>
                new RegExp(
                    `\\b(${PURE_BUILDERS.join("|")})\\s+as\\s+\\w+`,
                ).test(
                    readFileSync(
                        join(ENDPOINTS, "impl", file),
                        "utf8",
                    ),
                ),
            );
        expect(aliased).toEqual([]);
    });
});
