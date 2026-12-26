import { GET, type Untyped } from "../../core/endpoint";

interface IFriendsQuery {
    limit?: number;
}

interface ISearchPlayersQuery {
    q: string;
    limit?: number;
}

export const getFriends = GET("/friends", "required")
    .query<IFriendsQuery>()
    .returns<Untyped>();

export const searchPlayers = GET(
    "/players/search",
    "required",
)
    .query<ISearchPlayersQuery>()
    .returns<Untyped>();
