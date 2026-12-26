import type { ContentAuditResponse } from "#/types/generated/ContentAuditResponse";
import { GET } from "../../core/endpoint";

interface IContentAuditQuery {
    limit?: number;
    before?: string;
    actor?: string;
    target_kind?: string;
    target_id?: string;
}

export const feed = GET("/admin/content-audit", "required")
    .query<IContentAuditQuery>()
    .returns<ContentAuditResponse>();
