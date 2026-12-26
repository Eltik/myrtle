import type { QuizLeaderboard } from "#/types/generated/QuizLeaderboard";
import type { QuizRun } from "#/types/generated/QuizRun";
import type { QuizRunPosted } from "#/types/generated/QuizRunPosted";
import type { QuizRunToken } from "#/types/generated/QuizRunToken";
import type { QuizStartRequest } from "#/types/generated/QuizStartRequest";
import type { QuizSubmitRequest } from "#/types/generated/QuizSubmitRequest";
import type { SilhouetteLeaderboard } from "#/types/generated/SilhouetteLeaderboard";
import type { SilhouetteRun } from "#/types/generated/SilhouetteRun";
import type { SilhouetteRunPosted } from "#/types/generated/SilhouetteRunPosted";
import type { SilhouetteRunToken } from "#/types/generated/SilhouetteRunToken";
import type { SilhouetteRunView } from "#/types/generated/SilhouetteRunView";
import type { SilhouetteStartRequest } from "#/types/generated/SilhouetteStartRequest";
import type { SilhouetteStats } from "#/types/generated/SilhouetteStats";
import type { SilhouetteSubmitRequest } from "#/types/generated/SilhouetteSubmitRequest";
import type { SilhouetteTiers } from "#/types/generated/SilhouetteTiers";
import { GET, POST } from "../../core/endpoint";

interface IQuizBoardQuery {
    pool: string;
    hints: boolean;
    limit?: number;
}

interface IMineQuery {
    limit?: number;
}

interface ISilhouetteBoardQuery {
    mode: string;
    art: string;
    pool: string;
    cn: boolean;
    sort?: string;
    limit?: number;
}

export const start = POST("/quiz/operators/start")
    .body<QuizStartRequest>()
    .returns<QuizRunToken>();

export const submit = POST(
    "/quiz/operators/runs",
    "required",
)
    .body<QuizSubmitRequest>()
    .returns<QuizRunPosted>();

export const mine = GET(
    "/quiz/operators/runs/mine",
    "required",
)
    .query<IMineQuery>()
    .server()
    .returns<QuizRun[]>();

export const leaderboard = GET(
    "/quiz/operators/leaderboard",
    "optional",
)
    .query<IQuizBoardQuery>()
    .server()
    .returns<QuizLeaderboard>();

export const silhouetteStart = POST(
    "/quiz/silhouettes/start",
)
    .body<SilhouetteStartRequest>()
    .returns<SilhouetteRunToken>();

export const silhouetteSubmit = POST(
    "/quiz/silhouettes/runs",
    "required",
)
    .body<SilhouetteSubmitRequest>()
    .returns<SilhouetteRunPosted>();

export const silhouetteMine = GET(
    "/quiz/silhouettes/runs/mine",
    "required",
)
    .query<IMineQuery>()
    .server()
    .returns<SilhouetteRun[]>();

export const silhouetteRun = GET(
    "/quiz/silhouettes/runs/{id}",
    "optional",
).returns<SilhouetteRunView>();

export const silhouetteLeaderboard = GET(
    "/quiz/silhouettes/leaderboard",
    "optional",
)
    .query<ISilhouetteBoardQuery>()
    .server()
    .returns<SilhouetteLeaderboard>();

export const silhouetteStats = GET(
    "/quiz/silhouettes/stats",
)
    .server()
    .returns<SilhouetteStats>();

export const silhouetteTiers = GET(
    "/quiz/silhouettes/tiers",
)
    .server()
    .returns<SilhouetteTiers>();
