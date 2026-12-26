import type { EntitySummary } from "#/types/generated/EntitySummary";
import type { FavoriteState } from "#/types/generated/FavoriteState";
import type { GrantedTierList } from "#/types/generated/GrantedTierList";
import type { StatusOk } from "#/types/generated/StatusOk";
import type { Tier } from "#/types/generated/Tier";
import type { TierList } from "#/types/generated/TierList";
import type { TierListDetail } from "#/types/generated/TierListDetail";
import type { TierListFlair } from "#/types/generated/TierListFlair";
import type { TierListGrant } from "#/types/generated/TierListGrant";
import type { TierListPermission } from "#/types/generated/TierListPermission";
import type { TierListStats } from "#/types/generated/TierListStats";
import type { TierListVersion } from "#/types/generated/TierListVersion";
import type { TierPlacement } from "#/types/generated/TierPlacement";
import type { ViewRecorded } from "#/types/generated/ViewRecorded";
import type { VisibilityState } from "#/types/generated/VisibilityState";
import {
    DELETE,
    GET,
    PATCH,
    POST,
    PUT,
    type Untyped,
} from "../../core/endpoint";

interface IListDetailsQuery {
    limit?: number;
    author?: string;
}

interface IAllGrantsQuery {
    user_id?: string;
}

export const list =
    GET("/tier-lists").returns<TierList[]>();

export const listDetails = GET("/tier-lists/details")
    .query<IListDetailsQuery>()
    .server()
    .returns<TierListDetail[]>();

export const create = POST("/tier-lists", "required")
    .body<Untyped>()
    .returns<TierList>();

export const mine = GET(
    "/tier-lists/mine",
    "required",
).returns<TierList[]>();

export const favorites = GET(
    "/tier-lists/favorites",
    "required",
).returns<TierList[]>();

export const catalogue = GET("/tier-lists/catalogue/{kind}")
    .server()
    .returns<EntitySummary[]>();

export const one = GET("/tier-lists/{slug}")
    .server()
    .returns<TierListDetail>();

export const update = PUT("/tier-lists/{slug}", "required")
    .body<Untyped>()
    .returns<TierList>();

export const remove = DELETE(
    "/tier-lists/{slug}",
    "required",
).returns<StatusOk>();

export const createTier = POST(
    "/tier-lists/{slug}/tiers",
    "required",
)
    .body<Untyped>()
    .returns<Tier>();

export const updateTier = PUT(
    "/tier-lists/{slug}/tiers/{tier_id}",
    "required",
)
    .body<Untyped>()
    .returns<Tier>();

export const deleteTier = DELETE(
    "/tier-lists/{slug}/tiers/{tier_id}",
    "required",
).returns<StatusOk>();

export const addPlacement = POST(
    "/tier-lists/{slug}/placements",
    "required",
)
    .body<Untyped>()
    .returns<TierPlacement>();

export const setPlacementDescription = PATCH(
    "/tier-lists/{slug}/placements/{kind}/{id}",
    "required",
)
    .body<Untyped>()
    .returns<TierPlacement>();

export const removePlacement = DELETE(
    "/tier-lists/{slug}/placements/{kind}/{id}",
    "required",
).returns<StatusOk>();

export const movePlacement = POST(
    "/tier-lists/{slug}/placements/{kind}/{id}/move",
    "required",
)
    .body<Untyped>()
    .returns<TierPlacement>();

export const versions = GET("/tier-lists/{slug}/versions")
    .server()
    .returns<TierListVersion[]>();

export const publish = POST(
    "/tier-lists/{slug}/publish",
    "required",
)
    .body<Untyped>()
    .returns<TierListVersion>();

export const permissions = GET(
    "/tier-lists/{slug}/permissions",
    "required",
).returns<TierListPermission[]>();

export const grant = POST(
    "/tier-lists/{slug}/permissions",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const revoke = DELETE(
    "/tier-lists/{slug}/permissions/{user_id}/{permission}",
    "required",
).returns<StatusOk>();

export const allGrants = GET(
    "/admin/tier-lists/permissions",
    "required",
)
    .query<IAllGrantsQuery>()
    .returns<TierListGrant[]>();

export const recordView = POST(
    "/tier-lists/{slug}/view",
    "optional",
).returns<ViewRecorded>();

export const stats = GET(
    "/tier-lists/{slug}/stats",
).returns<TierListStats>();

export const favorite = GET(
    "/tier-lists/{slug}/favorite",
    "required",
).returns<FavoriteState>();

export const toggleFavorite = POST(
    "/tier-lists/{slug}/favorite",
    "required",
).returns<FavoriteState>();

export const setFlair = PUT(
    "/tier-lists/{slug}/flair",
    "required",
)
    .body<Untyped>()
    .returns<StatusOk>();

export const setVisibility = PUT(
    "/tier-lists/{slug}/visibility",
    "required",
)
    .body<Untyped>()
    .returns<VisibilityState>();

export const flairs = GET("/tier-list-flairs").returns<
    TierListFlair[]
>();

export const createFlair = POST(
    "/tier-list-flairs",
    "required",
)
    .body<Untyped>()
    .returns<TierListFlair>();

export const granted = GET(
    "/tier-lists/granted",
    "required",
).returns<GrantedTierList[]>();
