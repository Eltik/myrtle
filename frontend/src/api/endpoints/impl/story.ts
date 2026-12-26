import type { StoryArchive } from "#/types/generated/StoryArchive";
import type { StoryArtGallery } from "#/types/generated/StoryArtGallery";
import type { StoryCommunity } from "#/types/generated/StoryCommunity";
import type { StoryGallery } from "#/types/generated/StoryGallery";
import type { StoryIllustrations } from "#/types/generated/StoryIllustrations";
import type { StoryIndex } from "#/types/generated/StoryIndex";
import type { StoryScript } from "#/types/generated/StoryScript";
import type { StorySpriteDetail } from "#/types/generated/StorySpriteDetail";
import type { StorySpriteIndex } from "#/types/generated/StorySpriteIndex";
import { GET } from "../../core/endpoint";

export const communityCounts = GET("/story/community")
    .server()
    .returns<StoryCommunity>();

export const index = GET("/story/index")
    .server()
    .returns<StoryIndex>();

export const illustrations = GET(
    "/story/group/{group_id}/illustrations",
)
    .server()
    .returns<StoryIllustrations>();

export const archive = GET(
    "/story/group/{group_id}/archive",
)
    .server()
    .returns<StoryArchive>();

export const sprites = GET("/story/sprites")
    .server()
    .returns<StorySpriteIndex>();

export const spriteDetail = GET("/story/sprites/{base}")
    .server()
    .returns<StorySpriteDetail>();

export const spriteVariantThumb = GET(
    "/story/sprites/{base}/thumb/{variant}",
)
    .server()
    .blob();

export const gallery = GET("/story/gallery")
    .server()
    .returns<StoryGallery>();

export const galleryPicture = GET(
    "/story/gallery/{id}/{size}",
)
    .server()
    .blob();

export const artGallery = GET("/story/art-gallery/{kind}")
    .server()
    .returns<StoryArtGallery>();

export const artPicture = GET(
    "/story/art-gallery/{kind}/{id}/{size}",
)
    .server()
    .blob();

export const detail = GET("/story/{story_id}")
    .server()
    .returns<StoryScript>();
