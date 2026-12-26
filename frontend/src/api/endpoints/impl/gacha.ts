import type { BannerPullStat } from "#/types/generated/BannerPullStat";
import type { FetchResult } from "#/types/generated/FetchResult";
import type { GachaEnhancedStats } from "#/types/generated/GachaEnhancedStats";
import type { GachaHistoryEnvelopeDto } from "#/types/generated/GachaHistoryEnvelopeDto";
import type { GachaRateDistribution } from "#/types/generated/GachaRateDistribution";
import type { GachaRecordEntryDto } from "#/types/generated/GachaRecordEntryDto";
import type { GachaRecordsDto } from "#/types/generated/GachaRecordsDto";
import type { GachaSettingsDto } from "#/types/generated/GachaSettingsDto";
import type { GachaStats } from "#/types/generated/GachaStats";
import type { GlobalGachaStats } from "#/types/generated/GlobalGachaStats";
import type { Untyped } from "../../core/endpoint";
import { GET, POST } from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";

interface IEnhancedStatsParams {
    topN?: number;
    includeTiming?: boolean;
}

interface IHistoryParams extends IPageQuery {
    rarity?: number;
    gachaType?: string;
    charId?: string;
    from?: number;
    to?: number;
    order?: string;
}

interface IPublicRecordsParams {
    uid: string;
    pools?: string;
}

export const fetch = POST(
    "/gacha/fetch",
    "required",
).returns<FetchResult>();

export const globalStats = GET(
    "/gacha/global-stats",
).returns<GlobalGachaStats>();

export const enhancedStats = GET("/gacha/stats/enhanced")
    .query<IEnhancedStatsParams>()
    .returns<GachaEnhancedStats>();

export const perBannerStats = GET(
    "/gacha/stats/per-banner",
).returns<BannerPullStat[]>();

export const rateDistribution = GET(
    "/gacha/stats/rate-distribution",
    "optional",
).returns<GachaRateDistribution>();

export const history = GET("/gacha/history", "required")
    .query<IHistoryParams>()
    .returns<GachaHistoryEnvelopeDto>();

export const historyByChar = GET(
    "/gacha/history/{char_id}",
    "required",
).returns<GachaRecordEntryDto[]>();

export const storedRecords = GET(
    "/gacha/stored-records",
    "required",
).returns<GachaRecordsDto>();

export const publicRecords = GET(
    "/gacha/public-records",
    "optional",
)
    .query<IPublicRecordsParams>()
    .returns<GachaRecordsDto>();

export const stats = GET(
    "/gacha/stats",
    "required",
).returns<GachaStats>();

export const getSettings = GET(
    "/gacha/settings",
    "required",
).returns<GachaSettingsDto>();

export const updateSettings = POST(
    "/gacha/settings",
    "required",
)
    .body<Untyped>()
    .returns<GachaSettingsDto>();
