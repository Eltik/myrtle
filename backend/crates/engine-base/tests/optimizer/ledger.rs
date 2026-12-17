use super::*;

/// The deep-dive skill ledger: lines that sum to the room's total, with
/// coupled skills (Feud + Jaye's limit cut), pair riders, CC globals and
/// capacity lines all classified.
#[test]
fn skill_ledger_lines_sum_to_the_room_and_carry_dispositions() {
    use myrtle_engine_base::assignment::compute_current_assignment;
    let gd = load_game_data();
    let name_to_char = build_name_to_char(gd.operators());
    let (registry, drains) = build_registry(&gd.building().buffs, &name_to_char);
    let mut building = UserBuilding {
        drone_capacity: None,
        rooms: vec![room("cc", "CONTROL", 5), room("tp", "TRADING", 3)],
    };
    building.rooms[0].current_operators = vec!["char_4132_ascln".into()];
    building.rooms[1].current_operators = vec![
        "char_140_whitew".into(),
        "char_102_texas".into(),
        "char_272_strong".into(),
    ];
    let roster: Vec<OperatorBaseProfile> = [
        "char_4132_ascln",
        "char_140_whitew",
        "char_102_texas",
        "char_272_strong",
    ]
    .iter()
    .map(|id| profile(gd, id))
    .collect();
    let asn =
        compute_current_assignment(&roster, &building, gd.building(), &registry, &drains, None);
    let tp = asn
        .rooms
        .iter()
        .find(|r| r.room_type == "TRADING")
        .expect("trading room scored");
    let line = |op: &str, buff: &str| {
        tp.ledger
            .iter()
            .find(|l| l.operator_id == op && l.buff_id == buff)
            .unwrap_or_else(|| panic!("no ledger line for {op} {buff}"))
    };
    use myrtle_engine_base::scoring::skill_ledger::LineDisposition;
    // Texas' Feud fires with Lappland present. Its efficiency is also what
    // Jaye's Basic Needs cuts the limit by, so its share sits between what
    // the room loses without it (41) and its face +65.
    let feud = line("char_102_texas", "trade_ord_spd&cost_P[000]");
    assert_eq!(feud.disposition, LineDisposition::Contributes);
    assert!(
        (41.0 - 1e-6..=65.0 + 1e-6).contains(&feud.speed_pct),
        "Feud {}",
        feud.speed_pct
    );
    let jaye = line("char_272_strong", "trade_ord_limit_diff[000]");
    assert_eq!(jaye.disposition, LineDisposition::Contributes);
    let summed: f64 = tp.ledger.iter().map(|l| l.speed_pct).sum();
    assert!(
        (summed - tp.total_efficiency).abs() < 1e-6,
        "lines {summed} = room {}",
        tp.total_efficiency
    );
    // Lappland's Texas-gated +4 order limit is what Jaye's riders read: it
    // moves efficiency through him (4 x 4 = 16), not only capacity.
    let lapp = line("char_140_whitew", "trade_ord_limit&cost_P[001]");
    assert_eq!(lapp.disposition, LineDisposition::Contributes);
    assert!(
        (lapp.speed_pct - 16.0).abs() < 1e-6,
        "Hidden Purpose marginal {} = 4 x 4",
        lapp.speed_pct
    );
    // Ascalon's CC-wide +7% shows on the post as a Control-Center line.
    let cc_line = line("char_4132_ascln", "control_tra_spd[030]");
    assert!(cc_line.from_control_center);
    assert_eq!(cc_line.disposition, LineDisposition::Contributes);
    assert!((cc_line.speed_pct - 7.0).abs() < 1e-6);
}

/// Non-stacking family attribution: with two "+7% all Trading Posts" globals
/// in the Control Center, exactly ONE line claims the +7 and the duplicate
/// reads "covered", and the CC row's lines sum to the crew's global total.
/// (Pure ablation marginals are tie-blind: removing either copy changes
/// nothing, so nobody would claim the value.)
#[test]
fn ledger_attributes_nonstacking_families_to_one_winner() {
    use myrtle_engine_base::assignment::compute_current_assignment;
    use myrtle_engine_base::scoring::skill_ledger::LineDisposition;
    let gd = load_game_data();
    let name_to_char = build_name_to_char(gd.operators());
    let (registry, drains) = build_registry(&gd.building().buffs, &name_to_char);
    let mut building = UserBuilding {
        drone_capacity: None,
        rooms: vec![room("cc", "CONTROL", 5), room("tp", "TRADING", 3)],
    };
    building.rooms[0].current_operators = vec!["char_4132_ascln".into(), "char_308_swire".into()];
    building.rooms[1].current_operators = vec!["char_103_angel".into()];
    let roster: Vec<OperatorBaseProfile> = ["char_4132_ascln", "char_308_swire", "char_103_angel"]
        .iter()
        .map(|id| profile(gd, id))
        .collect();
    let asn =
        compute_current_assignment(&roster, &building, gd.building(), &registry, &drains, None);
    let cc = asn
        .rooms
        .iter()
        .find(|r| r.room_type == "CONTROL")
        .expect("cc scored");
    let trading_lines: Vec<_> = cc
        .ledger
        .iter()
        .filter(|l| l.speed_pct > 0.0 || l.disposition == LineDisposition::Covered)
        .collect();
    let winners = trading_lines
        .iter()
        .filter(|l| l.disposition == LineDisposition::Contributes)
        .count();
    let covered = trading_lines
        .iter()
        .filter(|l| l.disposition == LineDisposition::Covered)
        .count();
    assert_eq!(winners, 1, "exactly one +7 claims the family");
    assert_eq!(covered, 1, "the duplicate reads covered");
    let line_sum: f64 = cc.ledger.iter().map(|l| l.speed_pct).sum();
    assert!(
        (line_sum - cc.total_efficiency).abs() < 1e-6,
        "CC lines ({line_sum}) sum to the row total ({})",
        cc.total_efficiency
    );
    // And the trading post sees exactly one +7 [CC] line, one covered.
    let tp = asn.rooms.iter().find(|r| r.room_type == "TRADING").unwrap();
    let cc_lines: Vec<_> = tp.ledger.iter().filter(|l| l.from_control_center).collect();
    assert_eq!(
        cc_lines
            .iter()
            .filter(|l| l.disposition == LineDisposition::Contributes)
            .count(),
        1
    );
    assert_eq!(
        cc_lines
            .iter()
            .filter(|l| l.disposition == LineDisposition::Covered)
            .count(),
        1
    );
}

/// Dump-driven diagnostic: the planner's plain-optimal path AND the rotation
/// on a captured base, printing Control-Center / trading crews and where
/// Delphine-class conditionals land.
/// Run: `BASE_REPRO_DIR=<dir> BASE_REPRO_UID=<uid> cargo test -- planner_probe --ignored --nocapture`
#[test]
#[ignore = "needs a captured user dump (BASE_REPRO_DIR)"]
fn ledger_probe() {
    use myrtle_engine_base::assignment::compute_current_assignment;
    let gd = load_game_data();
    let dir = std::env::var("BASE_REPRO_DIR").expect("BASE_REPRO_DIR");
    let uid = std::env::var("BASE_REPRO_UID").expect("BASE_REPRO_UID");
    let read = |what: &str| -> serde_json::Value {
        let path = format!("{dir}/{what}_{uid}.json");
        serde_json::from_str(
            &std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {path}: {e}")),
        )
        .expect("valid json")
    };
    let building = UserBuilding::from_json(&read("building"));
    let roster: Vec<RosterEntry> = serde_json::from_value(read("roster")).expect("roster rows");
    let profiles: Vec<OperatorBaseProfile> = roster
        .iter()
        .filter_map(|entry| {
            let bc = gd.building().chars.get(&entry.operator_id)?;
            let static_op = gd.operators().get(&entry.operator_id);
            let faction_tags = static_op
                .map(|op| faction_tags_with_glossary(gd, &entry.operator_id, op))
                .unwrap_or_default();
            let rarity = static_op.map_or(0, |o| o.rarity.to_star_int());
            Some(OperatorBaseProfile::build(
                entry,
                bc,
                faction_tags,
                rarity,
                gd.building(),
                false,
            ))
        })
        .collect();
    let name_to_char = build_name_to_char(gd.operators());
    let (registry, drains) = build_registry(&gd.building().buffs, &name_to_char);
    let asn = compute_current_assignment(
        &profiles,
        &building,
        gd.building(),
        &registry,
        &drains,
        None,
    );
    for r in &asn.rooms {
        if let Some(f) = &r.fill {
            println!(
                "FILL {} {} {:?} cap {} fill {:.1}h",
                r.slot_id,
                r.room_type,
                r.formula_type.as_deref().unwrap_or("-"),
                f.capacity,
                f.fill_hours
            );
        }
        if r.room_type != "TRADING" && r.room_type != "CONTROL" {
            continue;
        }
        println!(
            "== {} {} eff {:.1} value {:.1}",
            r.slot_id, r.room_type, r.total_efficiency, r.order_value
        );
        for l in &r.ledger {
            println!(
                "   {:22} {:32} speed {:+7.2} value {:+6.2} {:?}{}",
                l.operator_id,
                l.buff_id,
                l.speed_pct,
                l.value_pct,
                l.disposition,
                if l.from_control_center { "  [CC]" } else { "" }
            );
        }
    }
}

#[test]
#[ignore]
fn ledger_probe_registry_peek() {
    let gd = load_game_data();
    let name_to_char = build_name_to_char(gd.operators());
    let (registry, _) = build_registry(&gd.building().buffs, &name_to_char);
    for id in ["trade_ord_limit&cost_P[001]", "trade_ord_limit&cost_P[000]"] {
        println!("{id} => {:?}", registry.get(id));
    }
}

/// A counter and the skills it counts each show their own share: Mizuki's
/// +15 beside three +25 Standardizations, 90 in all (in-game +0.9, reported
/// 2026-12-17), never +15 beside three +30s.
#[test]
fn counted_skills_and_their_counter_do_not_both_claim_the_bonus() {
    use myrtle_engine_base::assignment::compute_current_assignment;
    use myrtle_engine_base::types::RoomAssignment;
    let gd = load_game_data();
    let (registry, drains) =
        build_registry(&gd.building().buffs, &build_name_to_char(gd.operators()));
    let stationed = |room_type: &str, formula: Option<&str>, crew: &[&str], dorm: &[&str]| {
        let mut rooms = vec![room("r", room_type, 3), room("d", "DORMITORY", 5)];
        rooms[0].current_operators = crew.iter().map(|s| (*s).to_string()).collect();
        rooms[0].current_formula = formula.map(str::to_string);
        rooms[1].current_operators = dorm.iter().map(|s| (*s).to_string()).collect();
        let building = UserBuilding {
            drone_capacity: None,
            rooms,
        };
        let roster: Vec<_> = crew.iter().chain(dorm).map(|id| profile(gd, id)).collect();
        compute_current_assignment(&roster, &building, gd.building(), &registry, &drains, None)
            .rooms
            .into_iter()
            .find(|r| r.slot_id == "r")
            .expect("the room is scored")
    };
    let speed = |r: &RoomAssignment, op: &str, buff: &str| {
        r.ledger
            .iter()
            .find(|l| l.operator_id == op && l.buff_id == buff)
            .unwrap_or_else(|| panic!("no line for {op} {buff}"))
            .speed_pct
    };
    let sums = |r: &RoomAssignment| {
        let summed: f64 = r.ledger.iter().map(|l| l.speed_pct).sum();
        assert!(
            (summed - r.total_efficiency).abs() < 1e-6,
            "lines {summed} = room {}",
            r.total_efficiency
        );
    };

    const MIZUKI: &str = "char_437_mizuki";
    let mf = stationed(
        "MANUFACTURE",
        Some("F_GOLD"),
        &[MIZUKI, "char_235_jesica", "char_240_wyvern"],
        &[],
    );
    assert!((mf.total_efficiency - 90.0).abs() < 1e-6);
    assert!((speed(&mf, MIZUKI, "manu_skill_spd1[000]") - 15.0).abs() < 1e-6);
    for op in [MIZUKI, "char_235_jesica", "char_240_wyvern"] {
        assert!((speed(&mf, op, "manu_prod_spd[010]") - 25.0).abs() < 1e-6);
    }
    sums(&mf);

    // Chilchuck 30 + 5 Monster Meals from Senshi's level-5 dorm, Snowsant
    // mirroring all 35 (in-game +70%): not Chilchuck +60.
    const CHILCHUCK: &str = "char_4144_chilc";
    const SNOWSANT: &str = "char_383_snsant";
    let tp = stationed(
        "TRADING",
        None,
        &[CHILCHUCK, SNOWSANT],
        &["char_4143_sensi"],
    );
    assert!((tp.total_efficiency - 70.0).abs() < 1e-6);
    assert!((speed(&tp, CHILCHUCK, "trade_ord_spd&limit[036]") - 30.0).abs() < 1e-6);
    assert!((speed(&tp, CHILCHUCK, "trade_ord_spd_bd[100]") - 5.0).abs() < 1e-6);
    assert!((speed(&tp, SNOWSANT, "trade_ord_spd_variable2[001]") - 35.0).abs() < 1e-6);
    sums(&tp);

    // Minimalist's robots pay once, on the skill that spends them.
    const MINIMALIST: &str = "char_4054_malist";
    let mf = stationed("MANUFACTURE", Some("F_EXP"), &[MINIMALIST], &[]);
    let design = mf
        .ledger
        .iter()
        .find(|l| l.buff_id == "manu_constrLv[000]")
        .expect("Graphic Design line");
    assert!(design.speed_pct.abs() < 1e-6 && design.note.is_some());
    assert!(speed(&mf, MINIMALIST, "manu_prod_spd_bd[110]") > 0.0);
    sums(&mf);
}
