import type { SavedSquad } from "#/types/generated/SavedSquad";
import type { SavedSquadInput } from "#/types/generated/SavedSquadInput";
import type { SquadAnalysis } from "#/types/generated/SquadAnalysis";
import type { SquadAnalyzeRequest } from "#/types/generated/SquadAnalyzeRequest";
import type { SquadRules } from "#/types/generated/SquadRules";
import type { SquadsResponse } from "#/types/generated/SquadsResponse";
import {
    DELETE,
    GET,
    POST,
    PUT,
} from "../../core/endpoint";

export const list = GET(
    "/squads",
    "required",
).returns<SquadsResponse>();

export const save = PUT("/squads/{slot}", "required")
    .server()
    .body<SavedSquadInput>()
    .returns<SavedSquad>();

export const remove = DELETE(
    "/squads/{slot}",
    "required",
).empty();

export const analyze = POST("/squads/analyze")
    .server()
    .body<SquadAnalyzeRequest>()
    .returns<SquadAnalysis>();

export const rules = GET("/squads/rules")
    .server()
    .returns<SquadRules>();
