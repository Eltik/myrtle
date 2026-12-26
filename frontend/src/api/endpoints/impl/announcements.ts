import type { Announcement } from "#/types/generated/Announcement";
import type { AnnouncementList } from "#/types/generated/AnnouncementList";
import { GET } from "../../core/endpoint";
import type { Server } from "../../core/server";

interface IBoardQuery {
    server?: Server;
}

export const list = GET("/announcements")
    .query<IBoardQuery>()
    .returns<AnnouncementList>();
export const detail = GET("/announcements/{id}")
    .query<IBoardQuery>()
    .returns<Announcement>();
