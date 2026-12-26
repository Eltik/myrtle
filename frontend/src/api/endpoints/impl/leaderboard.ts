import type { CrisisDistribution } from "#/types/generated/CrisisDistribution";
import type { LeaderboardMover } from "#/types/generated/LeaderboardMover";
import type { LeaderboardPage } from "#/types/generated/LeaderboardPage";
import type { PlayerStanding } from "#/types/generated/PlayerStanding";
import type { RoguelikeDistribution } from "#/types/generated/RoguelikeDistribution";
import type { ScoreHistoryPoint } from "#/types/generated/ScoreHistoryPoint";
import type { ServerShare } from "#/types/generated/ServerShare";
import { GET } from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";

interface ILeaderboardQuery extends IPageQuery {
    sort?: string;
    server?: string;
    movement_interval?: string;
    movement_only?: boolean;
    q?: string;
}

interface IMoversQuery {
    direction?: string;
    interval?: string;
    server?: string;
    limit?: number;
}

interface IDistributionQuery {
    top?: number;
}

interface IServerQuery {
    server?: string;
}

interface IStandingQuery {
    uid: string;
    server: string;
    window?: number;
    interval?: string;
}

interface IHistoryQuery {
    uid: string;
}

export const leaderboard = GET("/leaderboard")
    .query<ILeaderboardQuery>()
    .returns<LeaderboardPage>();

export const topMovers = GET("/leaderboard/movers")
    .query<IMoversQuery>()
    .returns<LeaderboardMover[]>();

export const distribution = GET("/leaderboard/distribution")
    .query<IDistributionQuery>()
    .returns<ServerShare[]>();

export const roguelikeDistribution = GET(
    "/leaderboard/distribution/roguelike",
    "optional",
)
    .query<IServerQuery>()
    .returns<RoguelikeDistribution>();

export const crisisDistribution = GET(
    "/leaderboard/distribution/crisis",
    "optional",
)
    .query<IServerQuery>()
    .returns<CrisisDistribution>();

export const standing = GET(
    "/leaderboard/standing",
    "optional",
)
    .query<IStandingQuery>()
    .returns<PlayerStanding>();

export const scoreHistory = GET(
    "/leaderboard/history",
    "optional",
)
    .query<IHistoryQuery>()
    .returns<ScoreHistoryPoint[]>();
