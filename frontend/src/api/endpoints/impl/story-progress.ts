import type { StoryProgressDocument } from "#/types/generated/StoryProgressDocument";
import type { StoryProgressResponse } from "#/types/generated/StoryProgressResponse";
import { GET, POST, PUT } from "../../core/endpoint";

export const fetch = GET(
    "/user/story-progress",
    "required",
).returns<StoryProgressResponse>();

export const store = PUT("/user/story-progress", "required")
    .body<StoryProgressDocument>()
    .returns<StoryProgressResponse>();

export const importProgress = POST(
    "/user/story-progress/import",
    "required",
).returns<StoryProgressResponse>();
