import type {
    AnyEndpoint,
    InputOf,
    ResponseOf,
} from "./endpoint";
import {
    ContractError,
    errorFromResponse,
    type IRequestInfo,
    TransportError,
} from "./errors";
import type { Server } from "./server";

export interface ITarget {
    base: string;
    token?: string | null | undefined;
    headers?: HeadersInit | undefined;
    /** Overrides timeout for target. */
    timeoutMs?: number | undefined;
}

export interface IClientConfig {
    target(
        endpoint: AnyEndpoint,
    ): ITarget | Promise<ITarget>;
    publicBase?: () => string;
    fetch?: typeof fetch;
    timeoutMs?: number;
    /** `throw` fails call on schema mismatch, `report` hands error over and returns raw body */
    contract?: "throw" | "report";
    onContractViolation?: (error: ContractError) => void;
    onSessionEnded?: () => void;
}

export interface IRequestOptions {
    signal?: AbortSignal | undefined;
    headers?: HeadersInit | undefined;
    /** Overrides target token */
    token?: string | undefined;
}

type Empty = Record<never, never>;

export type CallArgs<E> =
    Empty extends InputOf<E>
        ? [input?: InputOf<E>, options?: IRequestOptions]
        : [input: InputOf<E>, options?: IRequestOptions];

export interface IAPIClient {
    request<E extends AnyEndpoint>(
        endpoint: E,
        ...args: CallArgs<E>
    ): Promise<ResponseOf<E>>;
    url<E extends AnyEndpoint>(
        endpoint: E,
        ...args: CallArgs<E>
    ): string;
}

interface ILooseInput {
    params?: Record<string, string | number>;
    query?: object;
    body?: unknown;
    server?: Server;
}

const PLACEHOLDER = /\{(\*?)([A-Za-z_][A-Za-z0-9_]*)\}/g;

function fillPath(
    path: string,
    params: Record<string, string | number> = {},
): string {
    return path.replace(
        PLACEHOLDER,
        (_, wildcard: string, name: string) => {
            const value = params[name];
            if (value === undefined) {
                throw new TypeError(
                    `${path}: missing path parameter "${name}"`,
                );
            }

            const text = String(value);
            if (text === "") {
                throw new TypeError(
                    `${path}: path parameter "${name}" is empty`,
                );
            }

            const segments = wildcard
                ? text.split("/")
                : [text];
            if (
                segments.some(
                    (segment) =>
                        segment === "." || segment === "..",
                )
            ) {
                throw new TypeError(
                    `${path}: path parameter "${name}" is a dot segment`,
                );
            }
            if (segments.includes("")) {
                throw new TypeError(
                    `${path}: path parameter "${name}" has an empty segment`,
                );
            }

            return wildcard
                ? text
                      .split("/")
                      .map(encodeURIComponent)
                      .join("/")
                : encodeURIComponent(text);
        },
    );
}

function queryValue(key: string, value: unknown): string {
    if (Array.isArray(value)) {
        return value
            .map((item) => queryValue(key, item))
            .join(",");
    }
    switch (typeof value) {
        case "string":
            return value;
        case "number":
        case "bigint":
        case "boolean":
            return String(value);
        default:
            throw new TypeError(
                `query parameter "${key}" is not a scalar or a list of scalars`,
            );
    }
}

function queryString(query: object | undefined): string {
    if (!query) return "";

    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
        if (value === undefined || value === null) continue;
        search.append(key, queryValue(key, value));
    }

    const text = search.toString();
    return text ? `?${text}` : "";
}

/** `/api[/server]/path?query` */
export function apiPath(
    endpoint: AnyEndpoint,
    input: ILooseInput = {},
): string {
    const server =
        endpoint.perServer && input.server
            ? `/${input.server}`
            : "";
    return `/api${server}${fillPath(endpoint.path, input.params)}${queryString(input.query)}`;
}

function encodeBody(body: unknown): {
    body: BodyInit | undefined;
    json: boolean;
} {
    if (body === undefined) {
        return { body: undefined, json: false };
    }
    if (
        body instanceof FormData ||
        body instanceof URLSearchParams ||
        body instanceof Blob
    ) {
        return { body, json: false };
    }
    return { body: JSON.stringify(body), json: true };
}

function transportReason(
    error: unknown,
    signal: AbortSignal | undefined,
): "timeout" | "aborted" | "network" {
    if (signal?.aborted) return "aborted";
    if (
        error instanceof DOMException &&
        error.name === "TimeoutError"
    )
        return "timeout";
    if (
        error instanceof DOMException &&
        error.name === "AbortError"
    )
        return "aborted";
    return "network";
}

async function readBody(
    response: Response,
    endpoint: AnyEndpoint,
    request: IRequestInfo,
): Promise<unknown> {
    if (
        endpoint.response === "none" ||
        response.status === 204
    ) {
        await response.body?.cancel();
        return undefined;
    }
    if (endpoint.response === "text") {
        return response.text();
    }
    if (endpoint.response === "blob") {
        return response.blob();
    }

    const text = await response.text();
    try {
        return JSON.parse(text);
    } catch {
        throw new ContractError(request, [
            `expected JSON, got ${response.headers.get("content-type") ?? "no type"}`,
        ]);
    }
}

export function createClient(
    config: IClientConfig,
): IAPIClient {
    const fetchImpl =
        config.fetch ?? globalThis.fetch.bind(globalThis);
    const timeoutMs = config.timeoutMs ?? 40_000;
    const contract = config.contract ?? "throw";

    async function validate(
        endpoint: AnyEndpoint,
        data: unknown,
        request: IRequestInfo,
    ): Promise<unknown> {
        if (!endpoint.schema) return data;
        const result =
            await endpoint.schema["~standard"].validate(
                data,
            );
        if (!result.issues) return result.value;

        const error = new ContractError(
            request,
            result.issues.map((issue) => {
                const where = issue.path
                    ?.map((part) =>
                        typeof part === "object"
                            ? part.key
                            : part,
                    )
                    .join(".");
                return `${where || "(root)"}: ${issue.message}`;
            }),
        );
        config.onContractViolation?.(error);
        if (contract === "throw") throw error;

        return data;
    }

    async function request(
        endpoint: AnyEndpoint,
        input?: ILooseInput,
        options: IRequestOptions = {},
    ) {
        const path = apiPath(endpoint, input);
        const info: IRequestInfo = {
            method: endpoint.method,
            path,
        };
        const target = await config.target(endpoint);
        const token =
            endpoint.auth === "none"
                ? null
                : (options.token ?? target.token);
        const { body, json } = encodeBody(input?.body);

        const headers = new Headers(target.headers);
        if (json) {
            headers.set("content-type", "application/json");
        }
        if (token) {
            headers.set("authorization", `Bearer ${token}`);
        }
        for (const [key, value] of new Headers(
            options.headers,
        )) {
            headers.set(key, value);
        }

        const deadline = new AbortController();
        const timer = setTimeout(
            () =>
                deadline.abort(
                    new DOMException(
                        "no answer in time",
                        "TimeoutError",
                    ),
                ),
            target.timeoutMs ?? timeoutMs,
        );
        const signal = options.signal
            ? AbortSignal.any([
                  options.signal,
                  deadline.signal,
              ])
            : deadline.signal;

        try {
            const response = await fetchImpl(
                `${target.base}${path}`,
                {
                    method: endpoint.method,
                    headers,
                    body: body ?? null,
                    signal,
                },
            );
            clearTimeout(timer);
            if (
                response.headers.get("x-session-ended") ===
                "1"
            ) {
                config.onSessionEnded?.();
            }
            if (!response.ok) {
                throw await errorFromResponse(
                    response,
                    info,
                );
            }

            return await validate(
                endpoint,
                await readBody(response, endpoint, info),
                info,
            );
        } catch (error) {
            if (error instanceof Error && "kind" in error) {
                throw error;
            }
            throw new TransportError(
                transportReason(error, options.signal),
                info,
                { cause: error },
            );
        } finally {
            clearTimeout(timer);
        }
    }

    return {
        request: (endpoint, ...args) =>
            request(
                endpoint,
                args[0] as ILooseInput,
                args[1],
            ) as never,
        url: (endpoint, ...args) => {
            if (
                endpoint.method !== "GET" ||
                endpoint.auth !== "none"
            ) {
                throw new TypeError(
                    `${endpoint.method} ${endpoint.path}: url() is for public GET endpoints`,
                );
            }

            return `${config.publicBase?.() ?? ""}${apiPath(endpoint, args[0] as ILooseInput)}`;
        },
    };
}
