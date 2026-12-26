import type { ExportResponse } from "#/types/generated/ExportResponse";
import type { GamedataOverride } from "#/types/generated/GamedataOverride";
import type { GameTextEntry } from "#/types/generated/GameTextEntry";
import type { GameTextExport } from "#/types/generated/GameTextExport";
import type { GameTextImportReport } from "#/types/generated/GameTextImportReport";
import type { GameTextImportRequest } from "#/types/generated/GameTextImportRequest";
import type { GameTextPage } from "#/types/generated/GameTextPage";
import type { GameTextProgress } from "#/types/generated/GameTextProgress";
import type { I18nManifest } from "#/types/generated/I18nManifest";
import type { ImportReport } from "#/types/generated/ImportReport";
import type { Locale } from "#/types/generated/Locale";
import type { LocaleProgress } from "#/types/generated/LocaleProgress";
import type { LocaleUsageResponse } from "#/types/generated/LocaleUsageResponse";
import type { StatusOk } from "#/types/generated/StatusOk";
import type { SyncResult } from "#/types/generated/SyncResult";
import type { TranslationAuditResponse } from "#/types/generated/TranslationAuditResponse";
import type { TranslationEntry } from "#/types/generated/TranslationEntry";
import type { TranslationGrant } from "#/types/generated/TranslationGrant";
import type { TranslationListResponse } from "#/types/generated/TranslationListResponse";
import type { UiMessageAuditEntry } from "#/types/generated/UiMessageAuditEntry";
import {
    GET,
    POST,
    PUT,
    type Untyped,
} from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";

interface IListMessagesQuery extends IPageQuery {
    locale: string;
    namespace?: string;
    search?: string;
    filter?: string;
}

interface IExportMessagesQuery {
    locale: string;
    namespace?: string;
    filter?: string;
}

interface IGameTextQuery extends IPageQuery {
    locale: string;
    kind?: string;
    filter?: string;
    search?: string;
}

interface IGameTextExportQuery {
    locale: string;
    filter?: string;
}

interface IAuditQuery {
    locale?: string;
    actor?: string;
    limit?: number;
    before?: string;
}

interface IEntryAuditQuery {
    locale: string;
    key: string;
}

interface IOverridesQuery {
    locale: string;
}

interface IGrantsQuery {
    locale?: string;
}

export const manifest = GET(
    "/i18n/manifest",
).returns<I18nManifest>();

export const recordLocale = POST("/i18n/locale", "required")
    .body<Untyped>()
    .returns<StatusOk>();

export const catalog = GET(
    "/i18n/{locale}/{namespace}/{hash}",
).returns<Record<string, string>>();

export const listLocales = GET(
    "/admin/i18n/locales",
    "required",
).returns<Locale[]>();

export const upsertLocale = PUT(
    "/admin/i18n/locales",
    "required",
)
    .body<Untyped>()
    .returns<Locale>();

export const writableLocales = GET(
    "/admin/i18n/writable-locales",
    "required",
).returns<string[]>();

export const listMessages = GET(
    "/admin/i18n/messages",
    "required",
)
    .query<IListMessagesQuery>()
    .returns<TranslationListResponse>();

export const updateMessage = PUT(
    "/admin/i18n/message",
    "required",
)
    .body<Untyped>()
    .returns<TranslationEntry>();

export const clearMessage = POST(
    "/admin/i18n/message/clear",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const exportMessages = GET(
    "/admin/i18n/export",
    "required",
)
    .query<IExportMessagesQuery>()
    .returns<ExportResponse>();

/** Reference `routes/i18n.rs` */
const IMPORT_LIMIT = 16 * 1024 * 1024;

export const importMessages = POST(
    "/admin/i18n/import",
    "required",
)
    .body<Untyped>()
    .returns<ImportReport>()
    .maxBody(IMPORT_LIMIT);

export const listGameText = GET(
    "/admin/i18n/gamedata",
    "required",
)
    .query<IGameTextQuery>()
    .returns<GameTextPage>();

export const updateGameText = PUT(
    "/admin/i18n/gamedata",
    "required",
)
    .body<Untyped>()
    .returns<GameTextEntry>();

export const clearGameText = POST(
    "/admin/i18n/gamedata/clear",
    "required",
)
    .body<Untyped>()
    .empty();

export const gameTextProgress = GET(
    "/admin/i18n/gamedata/progress",
    "required",
).returns<GameTextProgress[]>();

export const exportGameText = GET(
    "/admin/i18n/gamedata/export",
    "required",
)
    .query<IGameTextExportQuery>()
    .returns<GameTextExport>();

export const importGameText = POST(
    "/admin/i18n/gamedata/import",
    "required",
)
    .body<GameTextImportRequest>()
    .returns<GameTextImportReport>()
    .maxBody(IMPORT_LIMIT);

export const namespaces = GET(
    "/admin/i18n/namespaces",
    "required",
).returns<string[]>();

export const progress = GET(
    "/admin/i18n/progress",
    "required",
).returns<LocaleProgress[]>();

export const usage = GET(
    "/admin/i18n/usage",
    "required",
).returns<LocaleUsageResponse>();

export const auditLog = GET("/admin/i18n/audit", "required")
    .query<IAuditQuery>()
    .returns<TranslationAuditResponse>();

export const entryAuditLog = GET(
    "/admin/i18n/audit/entry",
    "required",
)
    .query<IEntryAuditQuery>()
    .returns<UiMessageAuditEntry[]>();

export const sync = POST("/admin/i18n/sync", "required")
    .body<Untyped>()
    .returns<SyncResult>();

export const listOverrides = GET(
    "/admin/i18n/overrides",
    "required",
)
    .query<IOverridesQuery>()
    .returns<GamedataOverride[]>();

export const putOverride = PUT(
    "/admin/i18n/overrides",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const deleteOverride = POST(
    "/admin/i18n/overrides/delete",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const listGrants = GET(
    "/admin/i18n/permissions",
    "required",
)
    .query<IGrantsQuery>()
    .returns<TranslationGrant[]>();

export const myGrants = GET(
    "/admin/i18n/permissions/me",
    "required",
).returns<TranslationGrant[]>();

export const grant = POST(
    "/admin/i18n/permissions",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const revoke = POST(
    "/admin/i18n/permissions/revoke",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();
