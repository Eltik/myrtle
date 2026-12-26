import type { ChibiData } from "#/types/generated/ChibiData";
import { GET } from "../../core/endpoint";

export const chibiDetail = GET("/chibis/{operator_id}")
    .server()
    .returns<ChibiData>();
