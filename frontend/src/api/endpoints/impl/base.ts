import type { AccountFactsReq } from "#/types/generated/AccountFactsReq";
import type { CatalogResponse } from "#/types/generated/CatalogResponse";
import type { EvaluateResponse } from "#/types/generated/EvaluateResponse";
import type { LayoutResponse } from "#/types/generated/LayoutResponse";
import type { OptimizeResponse } from "#/types/generated/OptimizeResponse";
import type { RotationRequest } from "#/types/generated/RotationRequest";
import type { RotationResponse } from "#/types/generated/RotationResponse";
import {
    GET,
    POST,
    PUT,
    type Untyped,
} from "../../core/endpoint";

interface IPlannerParams {
    uid?: string;
}

export const getCatalog =
    GET("/base/catalog").returns<CatalogResponse>();

export const getLayout = GET("/base/layout", "optional")
    .query<IPlannerParams>()
    .returns<LayoutResponse>();

export const evaluateLayout = POST(
    "/base/evaluate",
    "optional",
)
    .query<IPlannerParams>()
    .body<Untyped>()
    .returns<EvaluateResponse>();

export const optimizeLayout = POST(
    "/base/optimize",
    "optional",
)
    .query<IPlannerParams>()
    .body<Untyped>()
    .returns<OptimizeResponse>();

export const rotationPlan = POST(
    "/base/rotation",
    "optional",
)
    .query<IPlannerParams>()
    .body<RotationRequest>()
    .returns<RotationResponse>();

export const putFacts = PUT("/base/facts", "required")
    .body<AccountFactsReq>()
    .returns<AccountFactsReq>();
