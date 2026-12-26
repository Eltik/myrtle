import type { MusicIndex } from "#/types/generated/MusicIndex";
import type { MusicLibrary } from "#/types/generated/MusicLibrary";
import type { MusicListenerPage } from "#/types/generated/MusicListenerPage";
import type { MusicPlay } from "#/types/generated/MusicPlay";
import type { MusicPlayInput } from "#/types/generated/MusicPlayInput";
import type { MusicPlaylist } from "#/types/generated/MusicPlaylist";
import type { MusicPlaylistAdd } from "#/types/generated/MusicPlaylistAdd";
import type { MusicPlaylistCreate } from "#/types/generated/MusicPlaylistCreate";
import type { MusicPlaylistPatch } from "#/types/generated/MusicPlaylistPatch";
import type { MusicPlayUpdate } from "#/types/generated/MusicPlayUpdate";
import type { MusicStatInput } from "#/types/generated/MusicStatInput";
import type { MusicStatRecorded } from "#/types/generated/MusicStatRecorded";
import type { MusicStatsCatalog } from "#/types/generated/MusicStatsCatalog";
import type { MusicTopTracks } from "#/types/generated/MusicTopTracks";
import type { SirenAlbumDetail } from "#/types/generated/SirenAlbumDetail";
import type { SirenCatalog } from "#/types/generated/SirenCatalog";
import {
    DELETE,
    GET,
    PATCH,
    POST,
    PUT,
} from "../../core/endpoint";
import type { IPageQuery } from "../../core/params";

interface ITopTracksQuery {
    window: string;
    limit?: number;
}

interface IListenersQuery extends IPageQuery {
    window: string;
    sort: string;
}

export const gameIndex = GET("/gallery/music")
    .server()
    .returns<MusicIndex>();

export const sirenCatalog =
    GET("/music/siren").returns<SirenCatalog>();

export const sirenAlbum = GET(
    "/music/siren/albums/{cid}",
).returns<SirenAlbumDetail>();

export const sirenStream = GET(
    "/music/siren/songs/{cid}/stream",
).blob();

export const sirenLyrics = GET(
    "/music/siren/songs/{cid}/lyrics",
).text();

export const libraryGet = GET(
    "/music/library",
    "required",
).returns<MusicLibrary>();

export const like = PUT(
    "/music/likes/{track_id}",
    "required",
).empty();

export const unlike = DELETE(
    "/music/likes/{track_id}",
    "required",
).empty();

export const historyLog = POST("/music/history", "required")
    .body<MusicPlayInput>()
    .returns<MusicPlay>();

export const historyUpdate = PUT(
    "/music/history/{id}",
    "required",
)
    .body<MusicPlayUpdate>()
    .empty();

export const playlistCreate = POST(
    "/music/playlists",
    "required",
)
    .body<MusicPlaylistCreate>()
    .returns<MusicPlaylist>();

export const playlistPatch = PATCH(
    "/music/playlists/{id}",
    "required",
)
    .body<MusicPlaylistPatch>()
    .returns<MusicPlaylist>();

export const playlistDelete = DELETE(
    "/music/playlists/{id}",
    "required",
).empty();

export const playlistAddTracks = POST(
    "/music/playlists/{id}/tracks",
    "required",
)
    .body<MusicPlaylistAdd>()
    .returns<MusicPlaylist>();

export const playlistRemoveTrack = DELETE(
    "/music/playlists/{id}/tracks/{track_id}",
    "required",
).returns<MusicPlaylist>();

export const statsCatalog =
    GET("/music/stats").returns<MusicStatsCatalog>();

export const statsListen = POST(
    "/music/stats/listen",
    "optional",
)
    .body<MusicStatInput>()
    .returns<MusicStatRecorded>();

export const statsDownload = POST(
    "/music/stats/download",
    "optional",
)
    .body<MusicStatInput>()
    .returns<MusicStatRecorded>();

export const statsTopTracks = GET("/music/stats/top-tracks")
    .query<ITopTracksQuery>()
    .returns<MusicTopTracks>();

export const statsTopListeners = GET(
    "/music/stats/top-listeners",
)
    .query<IListenersQuery>()
    .returns<MusicListenerPage>();

export const statsTrackListeners = GET(
    "/music/stats/tracks/{track_id}/listeners",
)
    .query<IListenersQuery>()
    .returns<MusicListenerPage>();
