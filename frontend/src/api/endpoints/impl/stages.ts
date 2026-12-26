import type { StageClearDto } from "#/types/generated/StageClearDto";
import type { Untyped } from "../../core/endpoint";
import { GET } from "../../core/endpoint";
import type { ILangQuery } from "../../core/params";

interface IStageClearsQuery {
    uid?: string;
}

export const stageDetail = GET("/stages/{stage_id}/detail")
    .query<ILangQuery>()
    .server()
    .returns<Untyped>();

export const stageClears = GET("/stage-clears", "optional")
    .query<IStageClearsQuery>()
    .returns<Record<string, StageClearDto>>();
