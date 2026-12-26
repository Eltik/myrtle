/** `ErrorCode::as_str`
 * `backend/crates/api/src/error.rs`
 */
export type APIErrorCode =
    | "BAD_REQUEST"
    | "GAME_LOGIN_REQUIRED"
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "CONFLICT"
    | "VALIDATION_FAILED"
    | "RATE_LIMITED"
    | "INTERNAL_ERROR"
    | "SERVICE_UNAVAILABLE"
    | "GAME_MAINTENANCE"
    | "TIMEOUT";

const CODES: ReadonlySet<string> = new Set<APIErrorCode>([
    "BAD_REQUEST",
    "GAME_LOGIN_REQUIRED",
    "UNAUTHORIZED",
    "FORBIDDEN",
    "NOT_FOUND",
    "CONFLICT",
    "VALIDATION_FAILED",
    "RATE_LIMITED",
    "INTERNAL_ERROR",
    "SERVICE_UNAVAILABLE",
    "GAME_MAINTENANCE",
    "TIMEOUT",
]);

export interface IFieldError {
    field: string;
    message: string;
}

export interface IRequestInfo {
    method: string;
    path: string;
}

export class APIError extends Error {
    override readonly name = "APIError";
    readonly kind = "api" as const;

    constructor(
        readonly status: number,
        readonly code: APIErrorCode,
        message: string,
        readonly request: IRequestInfo,
        readonly details: readonly IFieldError[] = [],
        /** Set via `GAME_MAINTENANCE`. */
        readonly endsAt: number | null = null,
    ) {
        super(message);
    }
}

export class TransportError extends Error {
    override readonly name = "TransportError";
    readonly kind = "transport" as const;

    constructor(
        readonly reason: "network" | "timeout" | "aborted",
        readonly request: IRequestInfo,
        options?: { cause?: unknown },
    ) {
        super(
            `${request.method} ${request.path}: ${reason}`,
            options,
        );
    }
}

export class ContractError extends Error {
    override readonly name = "ContractError";
    readonly kind = "contract" as const;

    constructor(
        readonly request: IRequestInfo,
        readonly issues: readonly string[],
    ) {
        super(
            `${request.method} ${request.path} broke its contract: ${issues.join("; ")}`,
        );
    }
}

export type ClientError =
    APIError | TransportError | ContractError;

export function isAPIError(
    error: unknown,
    code?: APIErrorCode,
): error is APIError {
    return (
        error instanceof APIError &&
        (code === undefined || error.code === code)
    );
}

function codeForStatus(status: number): APIErrorCode {
    switch (status) {
        case 400:
            return "BAD_REQUEST";
        case 401:
            return "UNAUTHORIZED";
        case 403:
            return "FORBIDDEN";
        case 404:
            return "NOT_FOUND";
        case 409:
            return "CONFLICT";
        case 422:
            return "VALIDATION_FAILED";
        case 429:
            return "RATE_LIMITED";
        case 503:
            return "SERVICE_UNAVAILABLE";
        case 504:
            return "TIMEOUT";
        default:
            return "INTERNAL_ERROR";
    }
}

function isRecord(
    value: unknown,
): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function fieldErrors(value: unknown): IFieldError[] {
    if (!Array.isArray(value)) return [];
    return value.filter(
        (entry): entry is IFieldError =>
            isRecord(entry) &&
            typeof entry.field === "string" &&
            typeof entry.message === "string",
    );
}

export async function errorFromResponse(
    response: Response,
    request: IRequestInfo,
): Promise<APIError> {
    const fallback = codeForStatus(response.status);
    let body: unknown = null;
    try {
        body = JSON.parse(await response.text());
    } catch {
        // not JSON
    }
    const detail =
        isRecord(body) && isRecord(body.error)
            ? body.error
            : null;
    if (!detail) {
        return new APIError(
            response.status,
            fallback,
            `${request.method} ${request.path}: ${response.status}`,
            request,
        );
    }
    const code =
        typeof detail.code === "string" &&
        CODES.has(detail.code)
            ? (detail.code as APIErrorCode)
            : fallback;
    const message =
        typeof detail.message === "string"
            ? detail.message
            : `${response.status}`;
    const endsAt =
        typeof detail.ends_at === "number"
            ? detail.ends_at
            : null;
    return new APIError(
        response.status,
        code,
        message,
        request,
        fieldErrors(detail.details),
        endsAt,
    );
}
