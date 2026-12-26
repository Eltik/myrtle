import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { AnyEndpoint, Auth } from "../core/endpoint";
import * as endpoints from "./index";

const API_SRC = join(
    import.meta.dirname,
    "../../../../backend/crates/api/src",
);

interface IRustRoute {
    method: string;
    path: string;
    auth: Auth;
    perServer: boolean;
    maxBody: number | undefined;
    where: string;
}

function rustFiles(dir: string): string[] {
    return readdirSync(dir, {
        withFileTypes: true,
    }).flatMap((entry) =>
        entry.isDirectory()
            ? rustFiles(join(dir, entry.name))
            : entry.name.endsWith(".rs")
              ? [join(dir, entry.name)]
              : [],
    );
}

/** `fn name(...) { ... }` in `source` (arguments and body), or null when the handler lives elsewhere. */
function handlerSource(
    source: string,
    name: string,
): string | null {
    const start = source.search(
        new RegExp(`fn ${name}\\s*[(<]`),
    );
    if (start === -1) return null;
    const open = source.indexOf(
        "{",
        source.indexOf(")", source.indexOf("(", start)),
    );
    let depth = 0;
    for (let i = open; i < source.length; i++) {
        if (source[i] === "{") depth++;
        if (source[i] === "}" && --depth === 0)
            return source.slice(start, i + 1);
    }
    return null;
}

/** A handler that reads the bearer itself (`bearer(&headers)`) takes a token without a `Caller`. */
function authOf(handler: string): Auth {
    const args = handler.slice(
        handler.indexOf("("),
        handler.indexOf("{"),
    );
    if (/\bMaybeCaller\b/.test(args)) return "optional";
    if (/\bCaller\b/.test(args)) return "required";
    if (/\bbearer\([^)]*\)\s*\.ok_or/.test(handler))
        return "required";
    if (/\bbearer\(/.test(handler)) return "optional";
    return "none";
}

/** `.layer(DefaultBodyLimit::max(N))` on one method router, with a `const N: usize = ...;` resolved. */
function bodyLimit(
    methodRouter: string,
    source: string,
): number | undefined {
    const limit =
        /DefaultBodyLimit::max\(\s*([^)]+?)\s*\)/.exec(
            methodRouter,
        )?.[1];
    if (!limit) return undefined;
    const value = /^[A-Z_][A-Z0-9_]*$/.test(limit)
        ? new RegExp(
              `const ${limit}\\s*:\\s*usize\\s*=\\s*([^;]+);`,
          ).exec(source)?.[1]
        : limit;
    if (!value || !/^[\d_\s*]+$/.test(value))
        throw new Error(`cannot read body limit ${limit}`);
    return value
        .replace(/_/g, "")
        .split("*")
        .reduce(
            (product, factor) =>
                product * Number(factor.trim()),
            1,
        );
}

/** Every `.route("path", get(h).post(h2))` the backend serves, with what its handler extracts. */
function backendRoutes(): IRustRoute[] {
    const files = [
        ...rustFiles(join(API_SRC, "routes")),
        join(API_SRC, "router.rs"),
    ];
    const sources = files.map((file) => ({
        file,
        source: readFileSync(file, "utf8"),
    }));
    const routes: IRustRoute[] = [];
    for (const { file, source } of sources) {
        for (
            let at = source.indexOf(".route(");
            at !== -1;
            at = source.indexOf(".route(", at + 1)
        ) {
            let depth = 0;
            let end = at + 6;
            do {
                if (source[end] === "(") depth++;
                if (source[end] === ")") depth--;
                end++;
            } while (depth > 0);
            const call = source.slice(at + 7, end - 1);
            const path = /^\s*"([^"]+)"/.exec(call);
            if (!path?.[1]) continue;
            const methods = [
                ...call.matchAll(
                    /\b(get|post|put|patch|delete)\s*\(\s*([\w:]+)/g,
                ),
            ];
            for (const [
                index,
                match,
            ] of methods.entries()) {
                const [, method, handler] = match;
                const own = call.slice(
                    match.index,
                    methods[index + 1]?.index ??
                        call.length,
                );
                const name =
                    (handler ?? "").split("::").pop() ?? "";
                const fn =
                    handlerSource(source, name) ??
                    sources
                        .map((other) =>
                            handlerSource(
                                other.source,
                                name,
                            ),
                        )
                        .find((found) => found !== null) ??
                    "";
                const args = fn.slice(
                    fn.indexOf("("),
                    fn.indexOf("{"),
                );
                routes.push({
                    method: (method ?? "").toUpperCase(),
                    path: path[1],
                    auth: authOf(fn),
                    perServer:
                        /\b(ServerSel|PrefixServer)\b/.test(
                            args,
                        ),
                    maxBody: bodyLimit(own, source),
                    where: `${file.slice(API_SRC.length + 1)} ${name}`,
                });
            }
        }
    }
    return routes;
}

function declared(): AnyEndpoint[] {
    return Object.values(endpoints).flatMap((module) =>
        Object.values(
            module as Record<string, unknown>,
        ).filter(
            (value): value is AnyEndpoint =>
                typeof value === "object" &&
                value !== null &&
                "method" in value,
        ),
    );
}

const id = (route: { method: string; path: string }) =>
    `${route.method} ${route.path}`;

describe("endpoint table vs backend/crates/api routes", () => {
    const rust = backendRoutes();
    const ours = declared();

    it("parses a plausible number of backend routes", () => {
        expect(rust.length).toBeGreaterThan(250);
    });

    it("declares every route the backend serves, and nothing it does not", () => {
        const served = new Set(rust.map(id));
        const mine = new Set(ours.map(id));
        expect(
            [...served]
                .filter((route) => !mine.has(route))
                .sort(),
        ).toEqual([]);
        expect(
            [...mine]
                .filter((route) => !served.has(route))
                .sort(),
        ).toEqual([]);
    });

    it("raises the body limit exactly where the backend does", () => {
        const byId = new Map(
            ours.map((endpoint) => [
                id(endpoint),
                endpoint,
            ]),
        );
        const wrong = rust
            .filter(
                (route) =>
                    byId.get(id(route))?.bodyLimit !==
                    route.maxBody,
            )
            .map(
                (route) =>
                    `${id(route)}: backend ${route.maxBody}, declared ${byId.get(id(route))?.bodyLimit}`,
            );
        expect(wrong).toEqual([]);
        expect(
            rust.filter(
                (route) => route.maxBody !== undefined,
            ).length,
        ).toBeGreaterThan(0);
    });

    it("declares each route once", () => {
        const seen = ours.map(id);
        expect(
            seen.filter(
                (route, index) =>
                    seen.indexOf(route) !== index,
            ),
        ).toEqual([]);
    });

    it("gives each endpoint the auth mode and server prefix its handler's extractors imply", () => {
        const byId = new Map(
            ours.map((endpoint) => [
                id(endpoint),
                endpoint,
            ]),
        );
        const wrong = rust.flatMap((route) => {
            const endpoint = byId.get(id(route));
            if (!endpoint) return [];
            const issues: string[] = [];
            if (endpoint.auth !== route.auth)
                issues.push(
                    `auth ${endpoint.auth}, handler says ${route.auth}`,
                );
            if (endpoint.perServer !== route.perServer)
                issues.push(
                    `server() ${endpoint.perServer}, handler says ${route.perServer}`,
                );
            return issues.map(
                (issue) =>
                    `${id(route)} (${route.where}): ${issue}`,
            );
        });
        expect(wrong).toEqual([]);
    });
});
