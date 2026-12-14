use std::collections::HashMap;

use chrono::Utc;
use myrtle_app::services::quiz::silhouette_stats::{
    SilhouetteConfusion, Tally, Tiers, ease, split, summarize,
};
use myrtle_app::services::quiz::silhouettes::Roster;

fn tally(id: &str, kind: &str, plays: i64, named: i64, points: i64) -> Tally {
    Tally {
        id: id.into(),
        kind: kind.into(),
        plays,
        named,
        points,
        wrong: 0,
        hints: 0,
    }
}

fn roster(ids: &[(&str, i16)]) -> Roster {
    ids.iter().map(|&(id, s)| (id.to_owned(), s)).collect()
}

fn order(ease: &HashMap<String, f64>) -> Vec<String> {
    let mut ids: Vec<(&String, f64)> = ease.iter().map(|(id, &e)| (id, e)).collect();
    ids.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(b.0)));
    ids.into_iter().map(|(id, _)| id.clone()).collect()
}

#[test]
fn one_bad_round_weighs_less_than_a_long_record_of_misses() {
    let r = roster(&[("once", 6), ("often", 6), ("fine", 6)]);
    let tallies = [
        tally("once", "b", 1, 0, 0),
        tally("often", "b", 40, 10, 15),
        tally("fine", "b", 60, 60, 170),
    ];
    let e = ease(&tallies, &r);
    assert!(e["often"] < e["once"], "{e:?}");
    assert!(e["once"] < e["fine"], "{e:?}");
}

#[test]
fn an_operator_is_judged_against_the_art_it_was_shown() {
    let r = roster(&[("dressed", 6), ("plain", 6), ("x", 6), ("y", 6)]);
    // Outfits average 1 point and base art 3; "dressed" scored the outfit average, "plain" a
    // point under the base average, so "plain" is the harder operator despite more points.
    let tallies = [
        tally("dressed", "o", 30, 15, 30),
        tally("x", "o", 30, 15, 30),
        tally("plain", "b", 30, 30, 60),
        tally("y", "b", 30, 30, 120),
    ];
    let e = ease(&tallies, &r);
    assert!(e["plain"] < e["dressed"], "{e:?}");
    assert!((e["dressed"] - e["x"]).abs() < 1e-9);
}

#[test]
fn an_unplayed_operator_takes_its_rarity_record() {
    let r = roster(&[("new6", 6), ("old6", 6), ("new3", 3), ("old3", 3)]);
    let tallies = [
        tally("old6", "b", 50, 50, 150),
        tally("old3", "b", 50, 10, 20),
    ];
    let e = ease(&tallies, &r);
    assert!(e["new3"] < e["new6"], "{e:?}");
    assert_eq!(order(&e)[0], "old3");
}

#[test]
fn the_roster_splits_in_thirds_the_same_way_every_time_even_with_no_data() {
    let r: Roster = (0..10).map(|i| (format!("op{i:02}"), 6)).collect();
    let tiers = split(&ease(&[], &r));
    assert_eq!(
        (tiers.easy.len(), tiers.medium.len(), tiers.hard.len()),
        (4, 3, 3)
    );
    assert!(tiers.easy.contains("op00") && tiers.hard.contains("op09"));
    let again = split(&ease(&[], &r));
    assert_eq!(tiers.hard, again.hard);
    assert_eq!(tiers.get("medium"), Some(&tiers.medium));
    assert_eq!(tiers.get("all"), None);
    assert_eq!(tiers.of("op09"), "hard");
}

#[test]
fn the_summary_lists_the_hardest_first_with_the_names_most_given_instead() {
    let r = roster(&[
        ("a", 6),
        ("b", 6),
        ("c", 6),
        ("w", 5),
        ("x", 5),
        ("y", 5),
        ("z", 5),
    ]);
    let live = [
        tally("a", "b", 4, 4, 12),
        tally("b", "b", 4, 1, 3),
        tally("b", "o", 2, 0, 0),
        tally("gone", "b", 9, 0, 0),
    ];
    let mut tiers = Tiers::default();
    tiers.easy.insert("a".into());
    tiers.hard.insert("b".into());
    let confusions = HashMap::from([(
        "b".to_owned(),
        ["x", "y", "z", "w", "cn_only"]
            .iter()
            .zip([1, 3, 3, 2, 9])
            .map(|(id, times)| SilhouetteConfusion {
                id: (*id).to_owned(),
                times,
            })
            .collect(),
    )]);
    let s = summarize(&live, &r, &tiers, confusions, Utc::now());
    assert_eq!(
        s.rounds, 10,
        "an operator the server no longer lists is left out"
    );
    assert_eq!(
        s.kinds
            .iter()
            .map(|k| (k.kind.as_str(), k.plays))
            .collect::<Vec<_>>(),
        vec![("b", 8), ("o", 2)]
    );
    let ids: Vec<&str> = s.operators.iter().map(|o| o.id.as_str()).collect();
    assert_eq!(ids, vec!["b", "a"]);
    let b = &s.operators[0];
    assert_eq!((b.plays, b.named, b.tier.as_str()), (6, 1, "hard"));
    assert_eq!(
        b.mistaken_for
            .iter()
            .map(|c| c.id.as_str())
            .collect::<Vec<_>>(),
        vec!["y", "z", "w"],
        "a name this server doesn't have, from a with-CN run, is left out"
    );
}
