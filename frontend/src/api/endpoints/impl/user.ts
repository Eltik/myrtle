import type { AdminUsersPage } from "#/types/generated/AdminUsersPage";
import type { ShowcaseView } from "#/types/generated/ShowcaseView";
import type { StatusOk } from "#/types/generated/StatusOk";
import type { UserCheckin } from "#/types/generated/UserCheckin";
import type { UserProfile } from "#/types/generated/UserProfile";
import type { UserScore } from "#/types/generated/UserScore";
import {
    GET,
    PUT,
    type Untyped,
} from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";
import type { Server } from "../../core/server";

interface IRequiredUidQuery {
    uid: string;
}

interface IUserShowcaseQuery {
    uid: string;
}

interface IAdminUsersQuery extends IPageQuery {
    q?: string;
    role?: string;
    server?: Server;
}

export const getUser = GET("/get-user", "optional")
    .query<IRequiredUidQuery>()
    .returns<UserProfile>();

export const getUserShowcase = GET(
    "/get-user-showcase",
    "optional",
)
    .query<IUserShowcaseQuery>()
    .server()
    .returns<ShowcaseView>();

export const getUserScore = GET(
    "/get-user-score",
    "optional",
)
    .query<IRequiredUidQuery>()
    .returns<UserScore | null>();

export const getUserCheckin = GET(
    "/get-user-checkin",
    "optional",
)
    .query<IRequiredUidQuery>()
    .returns<UserCheckin | null>();

export const listUsers = GET("/admin/users", "required")
    .query<IAdminUsersQuery>()
    .returns<AdminUsersPage>();

export const setUserRole = PUT(
    "/admin/users/{user_id}/role",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();
