import { GET, type Untyped } from "../../core/endpoint";
import type { ILangQuery } from "../../core/params";

export const getStatic = GET("/static/{resource}")
    .query<ILangQuery>()
    .server()
    .returns<Untyped>();
