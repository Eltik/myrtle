import { GET, type Untyped } from "../../core/endpoint";

export const getLevelMap = GET("/level/{stage_id}")
    .server()
    .returns<Untyped>();
