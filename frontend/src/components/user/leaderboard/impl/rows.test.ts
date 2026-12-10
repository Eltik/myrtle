import { describe, expect, it } from "vitest";
import type { ILeaderboardEntry } from "#/lib/api/user";
import { rowFromScore } from "./rows";

const entry = (over: Partial<ILeaderboardEntry>): ILeaderboardEntry => ({
    id: "id",
    uid: "1",
    nickname: "a",
    nick_number: null,
    level: 120,
    avatar_id: null,
    secretary: null,
    secretary_skin_id: null,
    server: "EN",
    total_score: 0.9,
    grade: "S",
    operator_score: 0.5,
    stage_score: null,
    roguelike_score: null,
    sandbox_score: 1,
    medal_score: null,
    base_score: null,
    skin_score: null,
    rank_global: 76,
    rank_server: 50,
    rank: 1,
    rank_delta: 3,
    ...over,
});
const never = () => false;

describe("rowFromScore", () => {
    it("ranks by the sorted column and hides total-rank movement off the total sort", () => {
        expect(rowFromScore(entry({}), "sandbox_score", never)).toMatchObject({ rank: 1, delta: null, value: 1 });
    });

    it("keeps the movement on the total sort", () => {
        expect(rowFromScore(entry({ rank: 76 }), "total_score", never)).toMatchObject({ rank: 76, delta: 3, value: 0.9 });
    });

    it("never shows the total rank as a category rank when the backend sends none", () => {
        expect(rowFromScore(entry({ rank: null }), "sandbox_score", never).rank).toBeNull();
        expect(rowFromScore(entry({ rank: null }), "total_score", never).rank).toBe(76);
    });
});
