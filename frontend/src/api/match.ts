import type { AnyEndpoint } from "./core/endpoint";
import { parseServer } from "./core/server";

interface ICompiled {
    endpoint: AnyEndpoint;
    pattern: RegExp;
}

function compile(endpoint: AnyEndpoint): ICompiled {
    const source = endpoint.path
        .split(/(\{\*?[A-Za-z_][A-Za-z0-9_]*\})/)
        .map((part) => {
            if (part.startsWith("{*")) return ".+";
            if (part.startsWith("{")) return "[^/]+";
            return part.replace(
                /[.*+?^${}()|[\]\\]/g,
                "\\$&",
            );
        })
        .join("");
    return { endpoint, pattern: new RegExp(`^${source}$`) };
}

function placeholders(path: string): number {
    return path.split("{").length - 1;
}

export function createMatcher(
    table: readonly AnyEndpoint[],
) {
    const compiled = table
        .map(compile)
        .sort(
            (a, b) =>
                placeholders(a.endpoint.path) -
                placeholders(b.endpoint.path),
        );

    return (
        method: string,
        apiPath: string,
    ): AnyEndpoint | null => {
        if (!apiPath.startsWith("/api/")) return null;

        const rest = apiPath.slice("/api/".length);
        const slash = rest.indexOf("/");
        const first =
            slash === -1 ? rest : rest.slice(0, slash);
        const path = parseServer(first)
            ? `/${slash === -1 ? "" : rest.slice(slash + 1)}`
            : `/${rest}`;

        for (const { endpoint, pattern } of compiled) {
            if (
                endpoint.method === method &&
                pattern.test(path)
            )
                return endpoint;
        }
        return null;
    };
}
