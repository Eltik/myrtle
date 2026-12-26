import type { MaxLevelCostResponse } from "#/types/generated/MaxLevelCostResponse";
import { GET } from "../../core/endpoint";

interface IAccountParams {
    uid?: string;
    target?: "max" | "module";
}

export const maxLevelCost = GET(
    "/user/max-level-cost",
    "optional",
)
    .query<IAccountParams>()
    .returns<MaxLevelCostResponse>();
