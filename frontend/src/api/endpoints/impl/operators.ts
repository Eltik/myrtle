import type { OperatorBuildStatsResponse } from "#/types/generated/OperatorBuildStatsResponse";
import type { OperatorCnChanges } from "#/types/generated/OperatorCnChanges";
import type { OperatorOwnershipResponse } from "#/types/generated/OperatorOwnershipResponse";
import type { RecruitmentData } from "#/types/generated/RecruitmentData";
import type { SkinData } from "#/types/generated/SkinData";
import type { Voices } from "#/types/generated/Voices";
import { GET, type Untyped } from "../../core/endpoint";

interface IGameDataQuery {
    lang?: string;
}

export const index = GET("/operators/index")
    .query<IGameDataQuery>()
    .server()
    .returns<Untyped>();

export const ownership = GET("/operators/ownership")
    .server()
    .returns<OperatorOwnershipResponse>();

export const recruitment = GET("/operators/recruitment")
    .server()
    .returns<RecruitmentData>();

export const roster = GET("/operators/roster")
    .query<IGameDataQuery>()
    .server()
    .returns<Untyped>();

export const cnChanges = GET("/operators/cn-changes")
    .server()
    .returns<OperatorCnChanges[]>();

export const detail = GET("/operators/{id}")
    .query<IGameDataQuery>()
    .server()
    .returns<Untyped>();

export const buildStats = GET("/operators/{id}/build-stats")
    .server()
    .returns<OperatorBuildStatsResponse>();

export const upcoming = GET("/upcoming")
    .server()
    .returns<Untyped>();

export const voicesDetail = GET("/voices/{id}")
    .server()
    .returns<Voices>();

export const skinsDetail = GET("/skins/{id}")
    .server()
    .returns<SkinData>();
