import type { RosterEntry } from "#/types/generated/RosterEntry";
import type { SupportUnit } from "#/types/generated/SupportUnit";
import { GET, type Untyped } from "../../core/endpoint";

interface IRosterQuery {
    uid?: string;
}

interface IBulkQuery {
    uids?: string;
}

export const getRoster = GET("/roster", "optional")
    .query<IRosterQuery>()
    .returns<RosterEntry[]>();

export const getOperator = GET(
    "/roster/{operator_id}",
    "optional",
)
    .query<IRosterQuery>()
    .returns<RosterEntry>();

export const getOperatorBulk = GET(
    "/roster/{operator_id}/bulk",
)
    .query<IBulkQuery>()
    .returns<Untyped>();

export const getSupports = GET(
    "/get-user-supports",
    "optional",
)
    .query<IRosterQuery>()
    .returns<SupportUnit[]>();
