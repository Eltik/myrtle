#![allow(clippy::unwrap_used, clippy::expect_used)]
use myrtle_engine_release::types::{ShopGoodKind, SkinGroupArt};

#[test]
fn group_art_carries_a_nullable_banner_path() {
    let art = SkinGroupArt {
        skin_group_id: "2026#littlePony".into(),
        brand_id: "crossover".into(),
        brand_name: "Crossover".into(),
        kv_path: None,
        logo_path: None,
        banner_path: Some("/cn/skin-group-banner/2026#littlePony".into()),
    };
    let wire = serde_json::to_value(&art).unwrap();
    assert_eq!(wire["bannerPath"], "/cn/skin-group-banner/2026#littlePony");
    assert!(wire["kvPath"].is_null());
    let none = serde_json::to_value(SkinGroupArt {
        banner_path: None,
        ..art
    })
    .unwrap();
    assert!(none["bannerPath"].is_null());
    let mut cached = wire;
    cached.as_object_mut().unwrap().remove("bannerPath");
    let back: SkinGroupArt = serde_json::from_value(cached).unwrap();
    assert_eq!(
        back.banner_path, None,
        "a body cached before the field reads as none"
    );
}

#[test]
fn shop_goods_are_grouped_by_item_type() {
    let cases = [
        ("CHAR_SKIN", ShopGoodKind::Outfit),
        ("FURN", ShopGoodKind::Furniture),
        ("HOME_THEME", ShopGoodKind::Furniture),
        ("MATERIAL", ShopGoodKind::Material),
        ("GOLD", ShopGoodKind::Currency),
        ("DIAMOND_SHD", ShopGoodKind::Currency),
        ("AP_SUPPLY", ShopGoodKind::Currency),
        ("CARD_EXP", ShopGoodKind::Exp),
        ("TKT_RECRUIT", ShopGoodKind::Ticket),
        ("TKT_GACHA_10", ShopGoodKind::Ticket),
        ("TKT", ShopGoodKind::Other),
        ("DIAMOND", ShopGoodKind::Other),
        ("char_skin", ShopGoodKind::Other),
        ("", ShopGoodKind::Other),
    ];
    for (item_type, kind) in cases {
        assert_eq!(ShopGoodKind::of(item_type), kind, "{item_type}");
    }
}
