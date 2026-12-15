import { queryOptions } from "@tanstack/react-query";
import { createServerFn } from "@tanstack/react-start";
import { backendFetch } from "#/lib/fetch";
import type { GameTextEntry } from "#/types/generated/GameTextEntry";
import type { GameTextExport } from "#/types/generated/GameTextExport";
import type { GameTextImportReport } from "#/types/generated/GameTextImportReport";
import type { GameTextPage } from "#/types/generated/GameTextPage";
import type { GameTextProgress } from "#/types/generated/GameTextProgress";
import { parseError } from "../_shared";
import { requireSiteToken } from "../_shared.server";
import type { ITranslationFieldError } from "./translations";
import type { GameTextFilter, GameTextKind } from "./types";

export interface IListGameTextInput {
    locale: string;
    kind?: GameTextKind;
    filter?: GameTextFilter;
    search?: string;
    limit?: number;
    offset?: number;
}

export interface IUpdateGameTextInput {
    locale: string;
    sourceHash: string;
    value: string;
}

export interface IClearGameTextInput {
    locale: string;
    sourceHash: string;
}

/** As `ITranslationSaveResult`: a token mismatch (422) comes back as a value so its details reach the field. */
export type IGameTextSaveResult = { ok: true; entry: GameTextEntry } | { ok: false; message: string; details: ITranslationFieldError[] };

interface IValidationErrorBody {
    error?: {
        message?: string;
        details?: ITranslationFieldError[];
    };
}

export const listGameTextFn = createServerFn({ method: "GET" })
    .inputValidator((data: IListGameTextInput) => data)
    .handler(async ({ data }): Promise<GameTextPage> => {
        const token = requireSiteToken();
        const params = new URLSearchParams({ locale: data.locale });
        if (data.kind) params.set("kind", data.kind);
        if (data.filter) params.set("filter", data.filter);
        if (data.search) params.set("search", data.search);
        if (data.limit !== undefined) params.set("limit", String(data.limit));
        if (data.offset !== undefined) params.set("offset", String(data.offset));
        const res = await backendFetch(`/admin/i18n/gamedata?${params.toString()}`, { bearerToken: token });
        if (!res.ok) throw await parseError(res);
        return (await res.json()) as GameTextPage;
    });

export const updateGameTextFn = createServerFn({ method: "POST" })
    .inputValidator((data: IUpdateGameTextInput) => data)
    .handler(async ({ data }): Promise<IGameTextSaveResult> => {
        const token = requireSiteToken();
        const res = await backendFetch("/admin/i18n/gamedata", {
            method: "PUT",
            bearerToken: token,
            body: JSON.stringify({ locale: data.locale, source_hash: data.sourceHash, value: data.value }),
        });
        if (res.status === 422) {
            const body = (await res.json().catch(() => null)) as IValidationErrorBody | null;
            const message = body?.error?.message ?? "The translation failed validation.";
            const details = body?.error?.details ?? [];
            return { ok: false, message, details: details.length > 0 ? details : [{ field: "value", message }] };
        }
        if (!res.ok) throw await parseError(res);
        return { ok: true, entry: (await res.json()) as GameTextEntry };
    });

/** `POST /admin/i18n/gamedata/clear`, which answers 204. */
export const clearGameTextFn = createServerFn({ method: "POST" })
    .inputValidator((data: IClearGameTextInput) => data)
    .handler(async ({ data }): Promise<null> => {
        const token = requireSiteToken();
        const res = await backendFetch("/admin/i18n/gamedata/clear", {
            method: "POST",
            bearerToken: token,
            body: JSON.stringify({ locale: data.locale, source_hash: data.sourceHash }),
        });
        if (!res.ok) throw await parseError(res);
        return null;
    });

export interface IExportGameTextInput {
    locale: string;
    scope: "todo" | "all";
}

export const exportGameTextFn = createServerFn({ method: "GET" })
    .inputValidator((data: IExportGameTextInput) => data)
    .handler(async ({ data }): Promise<GameTextExport> => {
        const token = requireSiteToken();
        const params = new URLSearchParams({ locale: data.locale, filter: data.scope });
        const res = await backendFetch(`/admin/i18n/gamedata/export?${params.toString()}`, { bearerToken: token });
        if (!res.ok) throw await parseError(res);
        return (await res.json()) as GameTextExport;
    });

export interface IImportGameTextInput {
    locale: string;
    /** Source hash to translation. */
    entries: Record<string, string>;
    overwrite: boolean;
    dryRun: boolean;
}

export const importGameTextFn = createServerFn({ method: "POST" })
    .inputValidator((data: IImportGameTextInput) => data)
    .handler(async ({ data }): Promise<GameTextImportReport> => {
        const token = requireSiteToken();
        const res = await backendFetch("/admin/i18n/gamedata/import", {
            method: "POST",
            bearerToken: token,
            body: JSON.stringify({ locale: data.locale, entries: data.entries, overwrite: data.overwrite, dry_run: data.dryRun }),
        });
        if (!res.ok) throw await parseError(res);
        return (await res.json()) as GameTextImportReport;
    });

export const getGameTextProgressFn = createServerFn({ method: "GET" }).handler(async (): Promise<GameTextProgress[]> => {
    const token = requireSiteToken();
    const res = await backendFetch("/admin/i18n/gamedata/progress", { bearerToken: token });
    if (!res.ok) throw await parseError(res);
    return (await res.json()) as GameTextProgress[];
});

export function gameTextProgressQueryOptions(authed: boolean) {
    return queryOptions({
        queryKey: ["admin", "i18n", "gamedata", "progress", authed ? "auth" : "anon"],
        queryFn: () => getGameTextProgressFn(),
        enabled: authed,
        staleTime: 30 * 1000,
        gcTime: 5 * 60 * 1000,
        // A backend without game text answers 404; the cards then just leave the line out.
        retry: false,
    });
}
