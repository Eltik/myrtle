import type { BannersResponse } from "#/types/generated/BannersResponse";
import type { EventsResponse } from "#/types/generated/EventsResponse";
import type { LagResponse } from "#/types/generated/LagResponse";
import type { PutOverride } from "#/types/generated/PutOverride";
import type { PutReleasePlan } from "#/types/generated/PutReleasePlan";
import type { ReleaseOverride } from "#/types/generated/ReleaseOverride";
import type { ReleasePlan } from "#/types/generated/ReleasePlan";
import type { SkinsResponse } from "#/types/generated/SkinsResponse";
import type { StatusOk } from "#/types/generated/StatusOk";
import { DELETE, GET, PUT } from "../../core/endpoint";

export const events = GET(
    "/release/events",
).returns<EventsResponse>();

export const banners = GET(
    "/release/banners",
).returns<BannersResponse>();

export const skins = GET(
    "/release/skins",
).returns<SkinsResponse>();

export const lag =
    GET("/release/lag").returns<LagResponse>();

export const getPlan = GET(
    "/release/plan",
    "required",
).returns<ReleasePlan | null>();

export const putPlan = PUT("/release/plan", "required")
    .body<PutReleasePlan>()
    .returns<ReleasePlan>();

export const listOverrides = GET(
    "/release/overrides",
    "required",
).returns<ReleaseOverride[]>();

export const putOverride = PUT(
    "/release/overrides",
    "required",
)
    .body<PutOverride>()
    .returns<ReleaseOverride>();

export const deleteOverride = DELETE(
    "/release/overrides/{kind}/{cn_id}",
    "required",
).returns<StatusOk>();
