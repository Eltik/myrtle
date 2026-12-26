import type { Grid } from "#/types/generated/Grid";
import type { GridInput } from "#/types/generated/GridInput";
import type { GridListResponse } from "#/types/generated/GridListResponse";
import type { GridSummary } from "#/types/generated/GridSummary";
import {
    DELETE,
    GET,
    POST,
    PUT,
} from "../../core/endpoint";

interface IListQuery {
    sort?: "recent" | "popular";
    q?: string;
    page?: number;
    per_page?: number;
}

export const list = GET("/grids")
    .query<IListQuery>()
    .server()
    .returns<GridListResponse>();

export const create = POST("/grids", "required")
    .server()
    .body<GridInput>()
    .returns<Grid>();

export const mine = GET("/grids/mine", "required")
    .server()
    .returns<GridSummary[]>();

export const one = GET("/grids/{slug}", "optional")
    .server()
    .returns<Grid>();

export const update = PUT("/grids/{slug}", "required")
    .server()
    .body<GridInput>()
    .returns<Grid>();

export const remove = DELETE(
    "/grids/{slug}",
    "required",
).empty();

export const fork = POST("/grids/{slug}/fork", "required")
    .server()
    .returns<Grid>();
