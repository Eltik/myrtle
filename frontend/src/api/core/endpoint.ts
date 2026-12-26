import type { StandardSchemaV1 } from "@standard-schema/spec";
import type { Server } from "./server";

export type Method =
    "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type Auth = "none" | "optional" | "required";

export type ResponseKind =
    "json" | "text" | "blob" | "none";

export type SessionEffect = "start" | "end";

export type WithoutToken<R extends { token: string }> =
    Omit<R, "token">;

export type PathParams<P extends string> =
    P extends `${string}{${infer Name}}${infer Rest}`
        ? {
              [K in Name extends `*${infer Tail}`
                  ? Tail
                  : Name]: string | number;
          } & PathParams<Rest>
        : unknown;

declare const types: unique symbol;

export interface IEndpoint<
    M extends Method = Method,
    P extends string = string,
    Q = undefined,
    B = undefined,
    R = unknown,
    S extends boolean = boolean,
> {
    readonly method: M;
    readonly path: P;
    readonly auth: Auth;
    readonly response: ResponseKind;
    readonly perServer: S;
    readonly schema:
        | StandardSchemaV1<unknown, R>
        | undefined;
    /** Overrides QueryClient's default `staleTime` for this endpoint */
    readonly staleTime: number | undefined;
    /** Set on routes that create or destroy session */
    readonly session: SessionEffect | undefined;
    /** Route's body limit when raises axum's 2 MiB default (`DefaultBodyLimit::max`) */
    readonly bodyLimit: number | undefined;
    readonly [types]?: { query: Q; body: B; response: R };

    query<Q2 extends object>(): IEndpoint<
        M,
        P,
        Q2,
        B,
        R,
        S
    >;
    body<B2>(): IEndpoint<M, P, Q, B2, R, S>;
    returns<R2>(): IEndpoint<M, P, Q, B, R2, S>;
    /** Checks response at runtime */
    validate<Schema extends StandardSchemaV1>(
        schema: Schema,
    ): IEndpoint<
        M,
        P,
        Q,
        B,
        StandardSchemaV1.InferOutput<Schema>,
        S
    >;
    server(): IEndpoint<M, P, Q, B, R, true>;
    text(): IEndpoint<M, P, Q, B, string, S>;
    blob(): IEndpoint<M, P, Q, B, Blob, S>;
    empty(): IEndpoint<M, P, Q, B, void, S>;
    stale(ms: number): IEndpoint<M, P, Q, B, R, S>;
    startsSession<
        R2 extends { token: string },
    >(): IEndpoint<M, P, Q, B, WithoutToken<R2>, S>;
    maxBody(bytes: number): IEndpoint<M, P, Q, B, R, S>;
    endsSession(): IEndpoint<M, P, Q, B, R, S>;
}

export type Untyped = unknown;

// biome-ignore lint/suspicious/noExplicitAny: `any` for "an endpoint of any shape"
type AnyPart = any;
export type AnyEndpoint = IEndpoint<
    Method,
    string,
    AnyPart,
    AnyPart,
    AnyPart,
    boolean
>;

export type ResponseOf<E> =
    E extends IEndpoint<
        Method,
        string,
        infer _Q,
        infer _B,
        infer R,
        boolean
    >
        ? R
        : never;

type Empty = Record<never, never>;

type Slot<K extends string, T> = [T] extends [undefined]
    ? { [Key in K]?: never }
    : Empty extends T
      ? { [Key in K]?: T }
      : { [Key in K]: T };

type BodySlot<B> = [B] extends [undefined]
    ? { body?: never }
    : { body: B };

type ParamsSlot<P extends string> =
    PathParams<P> extends infer Params
        ? unknown extends Params
            ? { params?: never }
            : { params: { [K in keyof Params]: Params[K] } }
        : never;

export type InputOf<E> =
    E extends IEndpoint<
        Method,
        infer P,
        infer Q,
        infer B,
        infer _R,
        infer S
    >
        ? ParamsSlot<P> &
              Slot<"query", Q> &
              BodySlot<B> &
              (S extends true
                  ? { server?: Server }
                  : { server?: never })
        : never;

/** `[input]` when something is required, `[input?]` when nothing is. */
export type InputArgs<E> =
    Empty extends InputOf<E>
        ? [input?: InputOf<E>]
        : [input: InputOf<E>];

interface ISpec {
    method: Method;
    path: string;
    auth: Auth;
    response: ResponseKind;
    perServer: boolean;
    schema: StandardSchemaV1 | undefined;
    staleTime: number | undefined;
    session: SessionEffect | undefined;
    bodyLimit: number | undefined;
}

function build(spec: ISpec): AnyEndpoint {
    const next = (patch: Partial<ISpec>) =>
        build({ ...spec, ...patch });
    const typed = (
        patch: Partial<ISpec>,
        method: string,
    ) => {
        if (spec.session === "start")
            throw new TypeError(
                `${spec.path}: call .${method}() before .startsSession()`,
            );
        return next(patch);
    };
    return Object.freeze({
        ...spec,
        query: () => next({}),
        body: () => next({}),
        returns: () => typed({}, "returns"),
        validate: (schema: StandardSchemaV1) =>
            typed({ schema }, "validate"),
        server: () => next({ perServer: true }),
        text: () => typed({ response: "text" }, "text"),
        blob: () => typed({ response: "blob" }, "blob"),
        empty: () => typed({ response: "none" }, "empty"),
        stale: (staleTime: number) => next({ staleTime }),
        startsSession: () => next({ session: "start" }),
        endsSession: () => next({ session: "end" }),
        maxBody: (bodyLimit: number) => next({ bodyLimit }),
    }) as AnyEndpoint;
}

function make<M extends Method>(method: M) {
    return <P extends string>(
        path: P,
        auth: Auth = "none",
    ): IEndpoint<
        M,
        P,
        undefined,
        undefined,
        unknown,
        false
    > =>
        build({
            method,
            path,
            auth,
            response: "json",
            perServer: false,
            schema: undefined,
            staleTime: undefined,
            session: undefined,
            bodyLimit: undefined,
        }) as IEndpoint<
            M,
            P,
            undefined,
            undefined,
            unknown,
            false
        >;
}

export const PURE_BUILDERS = [
    "GET",
    "POST",
    "PUT",
    "PATCH",
    "DELETE",
] as const;

export const GET = make("GET");
export const POST = make("POST");
export const PUT = make("PUT");
export const PATCH = make("PATCH");
export const DELETE = make("DELETE");
