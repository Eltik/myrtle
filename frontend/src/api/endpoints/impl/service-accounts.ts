import type { ServiceAccountsStatus } from "#/types/generated/ServiceAccountsStatus";
import { GET } from "../../core/endpoint";

export const status = GET(
    "/service-accounts",
).returns<ServiceAccountsStatus>();
