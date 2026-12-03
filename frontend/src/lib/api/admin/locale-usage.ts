import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { backendFetch } from "#/lib/fetch";
import type { LocaleUsageResponse } from "#/types/generated/LocaleUsageResponse";
import { parseError } from "../_shared";
import { requireSiteToken } from "../_shared.server";

export type ILocaleUsageResponse = LocaleUsageResponse;

export const getLocaleUsageFn = createServerFn({ method: "GET" }).handler(async (): Promise<ILocaleUsageResponse> => {
    const token = requireSiteToken();
    const res = await backendFetch("/admin/i18n/usage", { bearerToken: token });
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as ILocaleUsageResponse;
});

export function localeUsageQueryOptions(enabled: boolean) {
    return queryOptions({
        queryKey: ["admin", "i18n", "usage"],
        queryFn: () => getLocaleUsageFn(),
        enabled,
        staleTime: 5 * 60 * 1000,
        gcTime: 60 * 60 * 1000,
    });
}
