import { GET, type Untyped } from "../../core/endpoint";

export const health = GET("/health").returns<Untyped>();
