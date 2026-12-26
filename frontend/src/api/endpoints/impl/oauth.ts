import type { AuthorizeCheck } from "#/types/generated/AuthorizeCheck";
import type { AuthorizeDecision } from "#/types/generated/AuthorizeDecision";
import type { AuthorizeDecisionInput } from "#/types/generated/AuthorizeDecisionInput";
import type { AuthorizeParams } from "#/types/generated/AuthorizeParams";
import type { OAuthApp } from "#/types/generated/OAuthApp";
import type { OAuthAppInput } from "#/types/generated/OAuthAppInput";
import type { OAuthAppWithSecret } from "#/types/generated/OAuthAppWithSecret";
import type { OAuthAuthorization } from "#/types/generated/OAuthAuthorization";
import type { Untyped } from "../../core/endpoint";
import {
    DELETE,
    GET,
    POST,
    PUT,
} from "../../core/endpoint";

export const list = GET("/oauth/apps", "required").returns<
    OAuthApp[]
>();

export const create = POST("/oauth/apps", "required")
    .body<OAuthAppInput>()
    .returns<OAuthAppWithSecret>();

export const update = PUT("/oauth/apps/{id}", "required")
    .body<OAuthAppInput>()
    .returns<OAuthApp>();

export const remove = DELETE(
    "/oauth/apps/{id}",
    "required",
).empty();

export const rotateSecret = POST(
    "/oauth/apps/{id}/secret",
    "required",
).returns<OAuthAppWithSecret>();

export const takeDown = DELETE(
    "/admin/oauth/apps/{id}",
    "required",
).empty();

export const check = GET("/oauth/authorize", "required")
    .query<AuthorizeParams>()
    .returns<AuthorizeCheck>();

export const decide = POST("/oauth/authorize", "required")
    .body<AuthorizeDecisionInput>()
    .returns<AuthorizeDecision>();

export const authorizations = GET(
    "/oauth/authorizations",
    "required",
).returns<OAuthAuthorization[]>();

export const withdraw = DELETE(
    "/oauth/authorizations/{app_id}",
    "required",
).empty();

export const token = POST("/oauth/token")
    .body<URLSearchParams>()
    .returns<Untyped>();

export const revoke = POST("/oauth/revoke")
    .body<URLSearchParams>()
    .empty();

export const userInfo = GET(
    "/oauth/userinfo",
).returns<Untyped>();
