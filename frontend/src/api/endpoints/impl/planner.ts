import type { DeletePlansResponse } from "#/types/generated/DeletePlansResponse";
import type { OperatorPlanResponse } from "#/types/generated/OperatorPlanResponse";
import type { PlanGroup } from "#/types/generated/PlanGroup";
import type { PlannerResponse } from "#/types/generated/PlannerResponse";
import type { PlanPreset } from "#/types/generated/PlanPreset";
import type { StatusOk } from "#/types/generated/StatusOk";
import {
    DELETE,
    GET,
    POST,
    PUT,
    type Untyped,
} from "../../core/endpoint";

interface IListPlansQuery {
    active?: string;
    max_tier?: number;
    by_operator?: boolean;
}

interface IPublicPlansQuery {
    uid: string;
}

export const list = GET("/plans", "required")
    .query<IListPlansQuery>()
    .returns<PlannerResponse>();

export const listPublic = GET("/plans/public", "optional")
    .query<IPublicPlansQuery>()
    .returns<OperatorPlanResponse[]>();

export const deleteMany = POST("/plans/delete", "required")
    .body<Untyped>()
    .returns<DeletePlansResponse>();

export const upsert = POST(
    "/plan/{operator_id}",
    "required",
)
    .body<Untyped>()
    .returns<OperatorPlanResponse>();

export const deletePlan = DELETE(
    "/plan/{operator_id}",
    "required",
).returns<StatusOk>();

export const createGroup = POST("/plan/group", "required")
    .body<Untyped>()
    .returns<PlanGroup>();

export const updateGroup = PUT(
    "/plan/group/{group_name}",
    "required",
)
    .body<Untyped>()
    .returns<PlanGroup>();

export const deleteGroup = DELETE(
    "/plan/group/{group_name}",
    "required",
).returns<StatusOk>();

export const listPresets = GET(
    "/plan/presets",
    "required",
).returns<PlanPreset[]>();

export const upsertPreset = POST("/plan/preset", "required")
    .body<Untyped>()
    .returns<PlanPreset>();

export const deletePreset = DELETE(
    "/plan/preset/{preset_name}",
    "required",
).returns<StatusOk>();
