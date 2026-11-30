use myrtle_gamedata::assets::*;

// Ported from main: the index is now built from a path list, not a walk.
#[test]
fn item_icons_include_activity_common_assets_without_overriding_item_packs() {
    let paths: Vec<String> = [
        "textures/arts/ui_item_icons_0/MTL_SL_IRON3.png",
        "textures/arts/ui_item_icons_0/SHARED_ICON.png",
        "textures/activity/commonassets/act12side_token_key01.png",
        "textures/activity/commonassets/SHARED_ICON.png",
        "textures/ui/commonassets/not_an_item.png",
    ]
    .map(str::to_owned)
    .into();

    let idx = AssetIndex::from_paths(&paths);
    assert_eq!(
        idx.path(AssetKind::ItemIcon, "MTL_SL_IRON3"),
        Some("/textures/arts/ui_item_icons_0/MTL_SL_IRON3.png")
    );
    assert_eq!(
        idx.path(AssetKind::ItemIcon, "act12side_token_key01"),
        Some("/textures/activity/commonassets/act12side_token_key01.png")
    );
    assert_eq!(
        idx.path(AssetKind::ItemIcon, "SHARED_ICON"),
        Some("/textures/arts/ui_item_icons_0/SHARED_ICON.png")
    );
    assert_eq!(idx.path(AssetKind::ItemIcon, "not_an_item"), None);
}

#[test]
fn shop_banner_stems_follow_the_client_file_names() {
    let cases = [
        ("char_4080_lin@littlePony#1", Some("shop_lin_littlepony#1")),
        (
            "char_423_blemsh@littlePony#1",
            Some("shop_blemsh_littlepony#1"),
        ),
        ("char_4196_reckpr@yun#12", Some("shop_reckpr_yun#12")),
        ("char_1032_excu2@sanrio#2", Some("shop_excu2_sanrio#2")),
        (
            "char_4182_oblvns@avemujica#1",
            Some("shop_oblvns_avemujica#1"),
        ),
        (
            "char_164_nightm@unveiling#2",
            Some("shop_nightm_unveiling#2"),
        ),
        ("char_285_medic2#1", None),
        ("char_1012_skadi2#2", None),
        ("token_10020_ling_nian2@nian#1", None),
        ("char__x@y#1", None),
        ("char_x_lin@y#1", None),
        ("char_12_lin@", None),
        ("", None),
    ];
    for (skin_id, expected) in cases {
        assert_eq!(shop_banner_stem(skin_id).as_deref(), expected, "{skin_id}");
    }
}

#[test]
fn a_skin_group_key_is_flat_and_never_collides() {
    assert_eq!(skin_group_key("2026#littlePony"), "2026-23littlePony");
    assert_eq!(skin_group_key("2025#sale#4"), "2025-23sale-234");
    assert_eq!(skin_group_key("ILLUST_0"), "ILLUST_0");
    assert_eq!(skin_group_key("../x"), "-2e-2e-2fx");
    assert_ne!(skin_group_key("a#b"), skin_group_key("a-23b"));
}

#[test]
fn unpacked_shop_banners_index_by_lowercase_stem() {
    let paths: Vec<String> = [
        "textures/spritepack/ui_home_act_banner_shop_h2_0/shop_leto_sightseer#4.png",
        "textures/spritepack/ui_home_act_banner_shop_en_0/shop_Once_106.png",
        "textures/spritepack/ui_home_act_banner_gacha_h2_0/shop_lin_littlepony#1.png",
    ]
    .map(str::to_owned)
    .into();

    let idx = AssetIndex::from_paths(&paths);
    assert_eq!(
        idx.shop_banner_path("shop_leto_sightseer#4"),
        Some("/textures/spritepack/ui_home_act_banner_shop_h2_0/shop_leto_sightseer#4.png")
    );
    assert_eq!(
        idx.shop_banner_path("shop_once_106"),
        Some("/textures/spritepack/ui_home_act_banner_shop_en_0/shop_Once_106.png")
    );
    assert_eq!(idx.shop_banner_path("shop_lin_littlepony#1"), None);
    assert_eq!(idx.skin_group_banner_path("shop_leto_sightseer#4"), None);
}

#[test]
fn archived_shop_banners_index_by_skin_group() {
    let paths: Vec<String> = [
        "derived/release-art/shop/2026-23littlePony.png",
        "derived/release-art/shop/nested/2025-23mh.png",
        "derived/release-art/event/act1side.png",
    ]
    .map(str::to_owned)
    .into();

    let idx = AssetIndex::from_paths(&paths);
    assert_eq!(
        idx.skin_group_banner_path("2026#littlePony"),
        Some("/derived/release-art/shop/2026-23littlePony.png")
    );
    assert_eq!(idx.skin_group_banner_path("2025#mh"), None);
    assert_eq!(idx.skin_group_banner_path("act1side"), None);
    assert_eq!(
        idx.event_banner_path("act1side"),
        Some("/derived/release-art/event/act1side.png")
    );
}
