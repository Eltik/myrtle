import type { AdminStatsResponse } from "#/types/generated/AdminStatsResponse";
import type { StatsResponse } from "#/types/generated/StatsResponse";
import { GET } from "../../core/endpoint";

export const siteStats =
    GET("/stats").returns<StatsResponse>();

export const adminStats = GET(
    "/admin/stats",
    "required",
).returns<AdminStatsResponse>();
