import { GET } from "../../core/endpoint";

export const avatar = GET("/avatar/{id}").server().blob();

export const portrait = GET("/portrait/{id}")
    .server()
    .blob();

export const skillIcon = GET("/skill-icon/{id}")
    .server()
    .blob();

export const moduleIcon = GET("/module-icon/{id}")
    .server()
    .blob();

export const moduleBig = GET("/module-big/{id}")
    .server()
    .blob();

export const enemyIcon = GET("/enemy-icon/{id}")
    .server()
    .blob();

export const itemIcon = GET("/item-icon/{id}")
    .server()
    .blob();

export const medalIcon = GET("/medal-icon/{id}")
    .server()
    .blob();

export const charart = GET("/charart/{id}").server().blob();

export const skinPortrait = GET("/skin-portrait/{id}")
    .server()
    .blob();

export const bannerImage = GET("/banner-image/{pool_id}")
    .server()
    .blob();

export const eventImage = GET("/event-image/{act_id}")
    .server()
    .blob();

export const brandKv = GET("/brand-kv/{kv_id}")
    .server()
    .blob();

export const brandLogo = GET("/brand-logo/{brand_id}")
    .server()
    .blob();

export const skinGroupBanner = GET(
    "/skin-group-banner/{group_id}",
)
    .server()
    .blob();

interface IThumbQuery {
    format?: string;
}

export const storySpriteThumb = GET(
    "/story-sprite-thumb/{id}",
)
    .query<IThumbQuery>()
    .server()
    .blob();

export const generic = GET("/assets/{*path}")
    .server()
    .blob();
