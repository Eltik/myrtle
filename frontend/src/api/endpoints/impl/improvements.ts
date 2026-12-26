import type { ImprovementsResponse } from "#/types/generated/ImprovementsResponse";
import { GET } from "../../core/endpoint";

interface IImprovementsParams {
    uid?: string;
}

export const getUserImprovements = GET(
    "/user/improvements",
    "optional",
)
    .query<IImprovementsParams>()
    .returns<ImprovementsResponse>();
