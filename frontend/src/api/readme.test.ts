import {
    type QueryClient,
    useInfiniteQuery,
    useMutation,
    useQuery,
} from "@tanstack/react-query";
import { describe, expectTypeOf, it } from "vitest";
import type { Announcement } from "#/types/generated/Announcement";
import type { LeaderboardPage } from "#/types/generated/LeaderboardPage";
import { api, endpoints } from "./index";

describe("README examples", () => {
    it("compile as written", () => {
        // compiled, never run: hooks need a component
        const examples = (
            id: string,
            context: { queryClient: QueryClient },
        ) => {
            const { data } = useQuery(
                api.query(endpoints.announcements.detail, {
                    params: { id },
                    query: { server: "en" },
                }),
            );
            expectTypeOf(data).toEqualTypeOf<
                Announcement | undefined
            >();
            const loader = () =>
                context.queryClient.query(
                    api.query(
                        endpoints.operators.ownership,
                        { server: "cn" },
                    ),
                );
            const board = useInfiniteQuery(
                api.infinite(
                    endpoints.leaderboard.leaderboard,
                    (page) => ({
                        rows: page.entries,
                        total: page.total,
                    }),
                    {
                        query: { limit: 50 },
                    },
                ),
            );
            expectTypeOf(board.data?.pages).toEqualTypeOf<
                LeaderboardPage[] | undefined
            >();
            const remove = useMutation(
                api.mutation(endpoints.planner.deletePlan, {
                    invalidates: [endpoints.planner.list],
                }),
            );
            remove.mutate({
                params: { operator_id: "char_002_amiya" },
            });
            return loader;
        };
        expectTypeOf(examples).toBeFunction();
    });
});
