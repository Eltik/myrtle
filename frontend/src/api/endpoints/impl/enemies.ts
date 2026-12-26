import type { CommunityEnemyAverageResponse } from "#/types/generated/CommunityEnemyAverageResponse";
import type { EncounteredEnemiesResponse } from "#/types/generated/EncounteredEnemiesResponse";
import { GET, type Untyped } from "../../core/endpoint";
import type { ILangQuery } from "../../core/params";

interface IUidQuery {
    uid?: string;
}

export const enemyDetail = GET("/enemies/{id}")
    .query<ILangQuery>()
    .server()
    .returns<Untyped>();

export const enemyStages = GET("/enemies/{id}/stages")
    .server()
    .returns<Untyped>();

export const encounteredEnemies = GET(
    "/encountered-enemies",
    "optional",
)
    .query<IUidQuery>()
    .returns<EncounteredEnemiesResponse>();

export const communityAverage = GET(
    "/encountered-enemies/community-average",
).returns<CommunityEnemyAverageResponse>();
