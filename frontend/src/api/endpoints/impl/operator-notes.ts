import type { GlobalAuditLogResponse } from "#/types/generated/GlobalAuditLogResponse";
import type { OperatorNote } from "#/types/generated/OperatorNote";
import type { OperatorNoteAuditEntry } from "#/types/generated/OperatorNoteAuditEntry";
import {
    GET,
    PUT,
    type Untyped,
} from "../../core/endpoint";

interface IGlobalAuditQuery {
    limit?: number;
    before?: string;
    actor?: string;
}

export const list = GET("/operator-notes").returns<
    OperatorNote[]
>();

export const one = GET(
    "/operator-notes/{operator_id}",
).returns<OperatorNote>();

export const auditLog = GET(
    "/operator-notes/{operator_id}/audit",
    "required",
).returns<OperatorNoteAuditEntry[]>();

export const globalAuditLog = GET(
    "/admin/operator-notes/audit",
    "required",
)
    .query<IGlobalAuditQuery>()
    .returns<GlobalAuditLogResponse>();

export const update = PUT(
    "/operator-notes/{operator_id}",
    "required",
)
    .body<Untyped>()
    .returns<OperatorNote>();
