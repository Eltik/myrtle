//! Pool alignment over the real EN and CN tables. Skips without both extracts.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use myrtle_engine_release::{
    align::align_pools,
    estimate::{DEFAULT_HALF_LIFE, DEFAULT_WINDOW, activity_pairs},
};
use myrtle_gamedata::model::GameModel;
use myrtle_testkit::fixtures::model;
use myrtle_types::Server;

fn both() -> Option<(&'static GameModel, &'static GameModel)> {
    let pair = model(Server::CN).zip(model(Server::EN));
    if pair.is_none() {
        eprintln!("assets/output/en or cn absent, skipping");
    }
    pair
}

fn has_pool(g: &GameModel, id: &str) -> bool {
    g.gacha
        .gacha_pool_client
        .iter()
        .any(|p| p.gacha_pool_id == id)
}

#[test]
fn orienteering_beside_vector_breakthrough_two_pairs_with_its_en_run() {
    let Some((cn, en)) = both() else {
        return;
    };
    if !has_pool(cn, "SPECIAL_70_0_3") || !has_pool(en, "SPECIAL_EN_40_0_6") {
        eprintln!("extracts predate the VB#2 Orienteering pools, skipping");
        return;
    }
    let pairs = activity_pairs(cn, en);
    let m = align_pools(cn, en, &pairs, DEFAULT_WINDOW, DEFAULT_HALF_LIFE);
    assert_eq!(m["SPECIAL_70_0_3"].en_pool_id, "SPECIAL_EN_40_0_6");
    assert_eq!(m["SPECIAL_65_0_5"].en_pool_id, "SPECIAL_EN_38_0_5");
    // anchored by the New Year sign-in alone, so it rides the fallback pass
    assert_eq!(m["ATTAIN_57_0_4"].en_pool_id, "ATTAIN_EN_34_0_5");
}
