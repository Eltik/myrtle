import type { SkinPopularityResponse } from "#/types/generated/SkinPopularityResponse";
import type { Untyped } from "../../core/endpoint";
import { GET } from "../../core/endpoint";

interface IUidQuery {
    uid?: string;
}

export const skinsIndex = GET("/skins/index")
    .server()
    .returns<Untyped>();

export const skinPopularity = GET(
    "/skins/popularity",
).returns<SkinPopularityResponse>();

export const ownedSkins = GET("/user-skins", "optional")
    .query<IUidQuery>()
    .returns<Untyped>();
