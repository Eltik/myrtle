import type { LookbackBuild } from "#/types/generated/LookbackBuild";
import type { LookbackOverview } from "#/types/generated/LookbackOverview";
import { GET } from "../../core/endpoint";

interface ILookbackQuery {
    uid?: string;
}

export const overview = GET("/lookback", "optional")
    .query<ILookbackQuery>()
    .returns<LookbackOverview>();

export const current = GET("/lookback/current", "optional")
    .query<ILookbackQuery>()
    .returns<LookbackBuild>();

export const snapshot = GET(
    "/lookback/snapshots/{id}",
    "optional",
)
    .query<ILookbackQuery>()
    .returns<LookbackBuild>();
