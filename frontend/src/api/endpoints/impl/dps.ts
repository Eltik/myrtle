import type { BatchRequest } from "#/types/generated/BatchRequest";
import type { BatchResponse } from "#/types/generated/BatchResponse";
import type { CalculateRequest } from "#/types/generated/CalculateRequest";
import type { DpsResult } from "#/types/generated/DpsResult";
import type { HpsBatchResponse } from "#/types/generated/HpsBatchResponse";
import type { HpsResult } from "#/types/generated/HpsResult";
import type { OperatorListEntry } from "#/types/generated/OperatorListEntry";
import type { RankRequest } from "#/types/generated/RankRequest";
import type { RankResponse } from "#/types/generated/RankResponse";
import type { RetentionResponse } from "#/types/generated/RetentionResponse";
import type { SupportersResponse } from "#/types/generated/SupportersResponse";
import { GET, POST } from "../../core/endpoint";

interface ISupportersQuery {
    promotion?: number;
    skillLevel?: number;
    potential?: number;
    moduleLevel?: number;
}

export const operators = GET("/dps/operators").returns<
    OperatorListEntry[]
>();

export const calculate = POST("/dps/calculate")
    .body<CalculateRequest>()
    .returns<DpsResult>();

export const healers = GET("/hps/operators").returns<
    OperatorListEntry[]
>();

export const calculateHps = POST("/hps/calculate")
    .body<CalculateRequest>()
    .returns<HpsResult>();

export const batch = POST("/dps/batch")
    .body<BatchRequest>()
    .returns<BatchResponse>();

export const batchHps = POST("/hps/batch")
    .body<BatchRequest>()
    .returns<HpsBatchResponse>();

export const rank = POST("/dps/rank")
    .body<RankRequest>()
    .returns<RankResponse>();

export const retention = GET(
    "/dps/retention",
).returns<RetentionResponse>();

export const supporters = GET("/dps/supporters")
    .query<ISupportersQuery>()
    .returns<SupportersResponse>();
