import type { DisconnectResult } from "#/types/generated/DisconnectResult";
import type { LoginResponse } from "#/types/generated/LoginResponse";
import type { StatusOk } from "#/types/generated/StatusOk";
import type { VerifySession } from "#/types/generated/VerifySession";
import type { Untyped } from "../../core/endpoint";
import { GET, POST } from "../../core/endpoint";

export const sendCode = POST("/login/send-code")
    .body<Untyped>()
    .returns<StatusOk>();

export const login = POST("/login")
    .body<Untyped>()
    .startsSession<LoginResponse>();

export const loginBilibili = POST("/login/bilibili")
    .body<Untyped>()
    .startsSession<LoginResponse>();

export const sendBilibiliSMS = POST(
    "/login/bilibili/send-code",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const loginBilibiliSMS = POST("/login/bilibili/sms")
    .body<Untyped>()
    .startsSession<LoginResponse>();

export const sendCodeCN = POST("/login/cn/send-code")
    .body<Untyped>()
    .returns<StatusOk>();

export const loginCN = POST("/login/cn")
    .body<Untyped>()
    .startsSession<LoginResponse>();

export const verify = GET(
    "/auth/verify",
    "required",
).returns<VerifySession>();

export const updateSettings = POST(
    "/auth/update-settings",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const disconnect = POST(
    "/auth/disconnect",
    "required",
).returns<DisconnectResult>();

export const deleteAccount = POST(
    "/auth/delete-account",
    "required",
)
    .returns<StatusOk>()
    .endsSession();

export const refresh = POST(
    "/refresh",
    "required",
).returns<Untyped>();
