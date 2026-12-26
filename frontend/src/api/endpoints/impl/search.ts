import type { SearchPage } from "#/types/generated/SearchPage";
import { GET } from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";

interface ISearchQuery extends IPageQuery {
    q?: string;
    sort?: string;
    dir?: string;
    has?: string;
    support?: string;
    all?: string;
}

export const search = GET("/search")
    .query<ISearchQuery>()
    .returns<SearchPage>();
