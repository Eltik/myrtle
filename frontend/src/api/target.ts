import { BFF_BASE, bffCallBudgetMs } from "./bff";
import type { ITarget } from "./core/client";
import type { AnyEndpoint } from "./core/endpoint";

export const SERVER_TIMEOUT_MS = 10_000;

export type Side =
    | {
          side: "server";
          backendURL: string;
          token: string | undefined;
          clientIp: string | undefined;
      }
    | {
          side: "browser";
          publicURL: string;
          signedIn: boolean;
      };

export function resolveTarget(
    endpoint: AnyEndpoint,
    side: Side,
): ITarget {
    if (side.side === "server") {
        if (endpoint.session) {
            throw new TypeError(
                `${endpoint.path}: session routes are called from the browser`,
            );
        }

        const token =
            endpoint.auth === "none" ? null : side.token;
        const headers: Record<string, string> = {
            "accept-encoding": "identity",
        };
        if (side.clientIp) {
            headers["x-forwarded-for"] = side.clientIp;
        }

        return {
            base: side.backendURL,
            token,
            headers,
            timeoutMs: SERVER_TIMEOUT_MS,
        };
    }

    const needsSession =
        endpoint.session !== undefined ||
        endpoint.auth === "required" ||
        (endpoint.auth === "optional" && side.signedIn);
    return needsSession
        ? {
              base: BFF_BASE,
              timeoutMs: bffCallBudgetMs(
                  endpoint.method,
                  endpoint.bodyLimit,
              ),
          }
        : { base: side.publicURL };
}
