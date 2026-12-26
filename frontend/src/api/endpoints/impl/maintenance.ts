import type { MaintenanceStatus } from "#/types/generated/MaintenanceStatus";
import { GET } from "../../core/endpoint";

export const status =
    GET("/maintenance").returns<MaintenanceStatus>();
