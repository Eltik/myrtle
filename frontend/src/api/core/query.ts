import {
    infiniteQueryOptions,
    mutationOptions,
    type QueryClient,
    type QueryKey,
    queryOptions,
} from "@tanstack/react-query";
import type { IAPIClient } from "./client";
import type {
    AnyEndpoint,
    IEndpoint,
    InputArgs,
    InputOf,
    Method,
    ResponseOf,
} from "./endpoint";
import {
    APIError,
    ContractError,
    TransportError,
} from "./errors";
import type { IPageQuery } from "./params";

type Empty = Record<never, never>;
type GetEndpoint = IEndpoint<
    "GET",
    string,
    unknown,
    unknown,
    unknown,
    boolean
> &
    AnyEndpoint;

interface IKeyInput {
    params?: object;
    query?: object;
    server?: string;
}

/**
 * `["api", path, server, params, query]`
 * Reference `keyOf(endpoint)`
 */
export function keyOf(
    endpoint: AnyEndpoint,
    input?: IKeyInput,
): QueryKey {
    if (!input) return ["api", endpoint.path];

    return [
        "api",
        endpoint.path,
        input.server ?? null,
        input.params ?? null,
        input.query ?? null,
    ];
}

export function shouldRetry(
    failureCount: number,
    error: unknown,
): boolean {
    if (failureCount >= 2) return false;
    if (error instanceof ContractError) return false;

    if (error instanceof TransportError) {
        return error.reason !== "aborted";
    }

    if (error instanceof APIError) {
        return (
            error.status >= 500 &&
            error.code !== "GAME_MAINTENANCE"
        );
    }
    return false;
}

export function retryPolicy(
    isServer: boolean,
): false | typeof shouldRetry {
    return isServer ? false : shouldRetry;
}

export interface IQueryMeta
    extends Record<string, unknown> {
    auth: AnyEndpoint["auth"];
}

export async function sessionChanged(
    queryClient: QueryClient,
): Promise<void> {
    const mutations = queryClient.getMutationCache();
    for (const mutation of mutations.getAll()) {
        if (mutation.state.status !== "pending")
            mutations.remove(mutation);
    }

    const personal = {
        predicate: (query: { meta?: unknown }) =>
            (query.meta as IQueryMeta | undefined)?.auth !==
            "none",
    };

    void queryClient.resetQueries(personal).catch(() => {});
    await Promise.all(
        [...(listeners.get(queryClient) ?? [])].map((run) =>
            run(),
        ),
    );
}

const listeners = new WeakMap<
    QueryClient,
    Set<() => unknown>
>();

export function onSessionChange(
    queryClient: QueryClient,
    listener: () => unknown,
): () => void {
    const set = listeners.get(queryClient) ?? new Set();
    listeners.set(queryClient, set);
    set.add(listener);
    return () => set.delete(listener);
}

type Paged = IEndpoint<
    "GET",
    string,
    IPageQuery,
    unknown,
    unknown,
    boolean
> &
    AnyEndpoint;

export interface IPageRows {
    rows: readonly unknown[];
    total: number;
}

type Invalidation = AnyEndpoint | QueryKey;

export interface IMutationConfig {
    invalidates?: readonly Invalidation[];
}

export function createQueries(client: IAPIClient) {
    const call = (
        endpoint: AnyEndpoint,
        input: unknown,
        signal?: AbortSignal,
    ) =>
        (
            client.request as (
                e: AnyEndpoint,
                i: unknown,
                o: { signal?: AbortSignal },
            ) => Promise<unknown>
        )(endpoint, input, signal ? { signal } : {});

    return {
        query<E extends GetEndpoint>(
            endpoint: E,
            ...args: InputArgs<E>
        ) {
            const input = args[0] as IKeyInput | undefined;
            return queryOptions({
                queryKey: keyOf(endpoint, input ?? {}),
                queryFn: ({ signal }) =>
                    call(
                        endpoint,
                        input,
                        signal,
                    ) as Promise<ResponseOf<E>>,
                meta: {
                    auth: endpoint.auth,
                } satisfies IQueryMeta,
                ...(endpoint.staleTime === undefined
                    ? {}
                    : { staleTime: endpoint.staleTime }),
            });
        },

        infinite<E extends Paged>(
            endpoint: E,
            rows: (page: ResponseOf<E>) => IPageRows,
            ...args: InputArgs<E>
        ) {
            const input = (args[0] ?? {}) as IKeyInput & {
                query?: IPageQuery;
            };
            return infiniteQueryOptions({
                queryKey: [
                    ...keyOf(endpoint, input),
                    "infinite",
                ],
                initialPageParam: input.query?.offset ?? 0,
                queryFn: ({ pageParam, signal }) =>
                    call(
                        endpoint,
                        {
                            ...input,
                            query: {
                                ...input.query,
                                offset: pageParam,
                            },
                        },
                        signal,
                    ) as Promise<ResponseOf<E>>,
                getNextPageParam: (
                    last: ResponseOf<E>,
                    _all,
                    lastOffset: number,
                ) => {
                    const page = rows(last);
                    const next =
                        lastOffset + page.rows.length;
                    return page.rows.length > 0 &&
                        next < page.total
                        ? next
                        : undefined;
                },
                meta: {
                    auth: endpoint.auth,
                } satisfies IQueryMeta,
                ...(endpoint.staleTime === undefined
                    ? {}
                    : { staleTime: endpoint.staleTime }),
            });
        },

        mutation<
            E extends IEndpoint<
                Exclude<Method, "GET">,
                string,
                unknown,
                unknown,
                unknown,
                boolean
            > &
                AnyEndpoint,
        >(endpoint: E, config: IMutationConfig = {}) {
            return mutationOptions<
                ResponseOf<E>,
                Error,
                Empty extends InputOf<E>
                    ? InputOf<E> | undefined
                    : InputOf<E>
            >({
                mutationKey: [
                    "api",
                    endpoint.method,
                    endpoint.path,
                ],
                mutationFn: async (input, context) => {
                    const data = (await call(
                        endpoint,
                        input ?? undefined,
                    )) as ResponseOf<E>;

                    if (endpoint.session) {
                        await sessionChanged(
                            context.client,
                        ).catch(() => {});
                    }
                    await invalidate(
                        context.client,
                        config.invalidates ?? [],
                    );
                    return data;
                },
            });
        },

        key: keyOf,
    };
}

export async function invalidate(
    queryClient: QueryClient,
    targets: readonly Invalidation[],
): Promise<void> {
    await Promise.all(
        targets.map((target) =>
            queryClient.invalidateQueries({
                queryKey: Array.isArray(target)
                    ? target
                    : keyOf(target as AnyEndpoint),
            }),
        ),
    );
}
